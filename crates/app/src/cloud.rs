// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Kalka in the page of a Kalka Cloud: the person is signed in to a workspace, which is a server, before the app opens.
//! The page has no disk to keep: documents are those of the workspace, and each new one goes there by itself. What the
//! page does around the app is in `browser/app/page/cloud.js`.
use crate::bell::Tone;
use crate::{Kalka, Msg, Tab, home};
use kalka_net::{Net, Refused};
use kalka_prefs::{Account, Served, WithAi};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, TryRecvError};
use std::sync::{Arc, Mutex, PoisonError};

mod sites;
pub(crate) use sites::Closed;

static CLOUD: AtomicBool = AtomicBool::new(false);
/// Kalka AI can be asked.
static AGENTS: AtomicBool = AtomicBool::new(false);
/// The Cloud asks the sites for the page, and keeps what opens them.
static BUILD: AtomicBool = AtomicBool::new(false);
/// What the page answered to [`Tells::SignIn`].
static CAME: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// The app is the page of a Kalka Cloud.
pub fn in_cloud() -> bool {
    kalka_here::BROWSER && CLOUD.load(Ordering::Relaxed)
}
/// Nobody can be asked to draw: a page has no program of the computer and keeps no key, only the AI of the workspace.
pub(crate) fn no_agents() -> bool {
    kalka_here::BROWSER && !AGENTS.load(Ordering::Relaxed)
}
/// Build opens sites: a page needs a Cloud to ask them, and the plan of the workspace.
pub(crate) fn has_build() -> bool {
    !kalka_here::BROWSER || BUILD.load(Ordering::Relaxed)
}
/// It is a page to try the app in, without anyone's documents.
pub(crate) fn is_demo() -> bool {
    kalka_here::BROWSER && !in_cloud()
}

/// What the page is told, each time it changes.
#[derive(Clone, Debug, PartialEq)]
pub enum Tells {
    /// Something is not in the workspace yet: closing the page would lose it.
    Unsaved(bool),
    /// The document in front, by its id there and its name.
    Shows(Option<(String, String)>),
    /// The session ended. The page opens another, and gives it with [`signed_in`].
    SignIn,
    /// The page of the Cloud with the person's workspaces, people and plan.
    Console,
}

pub(crate) struct State {
    pub tells: Arc<dyn Fn(Tells)>,
    unsaved: bool,
    shows: Option<(String, String)>,
    asked: bool,
    then: Option<Msg>,
    /// Documents on their way to the workspace, by their tabs.
    making: Vec<(u64, String, Receiver<Result<String, Refused>>)>,
    /// Those it did not take, with what they were then.
    refused: Vec<(u64, u64)>,
    pub(crate) sites: sites::Sites,
}
impl Default for State {
    fn default() -> State {
        State { tells: Arc::new(|_| {}), unsaved: false, shows: None, asked: false, then: None, making: vec![], refused: vec![], sites: Default::default() }
    }
}

/// A session of the workspace: `{ url, token, server, user: { id, name, email, role } }`.
fn session(v: &Value) -> Option<(Account, String)> {
    let of = |v: &Value| v.as_str().unwrap_or_default().to_string();
    let u = &v["user"];
    let a = Account { url: of(&v["url"]), server: of(&v["server"]), id: of(&u["id"]), name: of(&u["name"]), email: of(&u["email"]), role: of(&u["role"]), ..Account::default() };
    let token = of(&v["token"]);
    (!a.url.is_empty() && !token.is_empty()).then_some((a, token))
}
/// The names of the models of Kalka AI in the settings begin so.
const KALKA_AI: &str = "kalka/";
pub(crate) fn is_kalka_ai(id: &str) -> bool {
    id.starts_with(KALKA_AI)
}
/// `anthropic/claude-sonnet-5.5` is Claude Sonnet 5.5.
fn called(model: &str) -> String {
    let short = model.rsplit('/').next().unwrap_or(model);
    let words = short.split('-').map(|w| if w.len() < 4 && w != "pro" { w.to_uppercase() } else { w[..1].to_uppercase() + &w[1..] });
    words.collect::<Vec<_>>().join(" ")
}
/// The link of a document of the workspace: `https://…/w/<workspace>` is where the workspace is.
pub(crate) fn link(account: &str, document: &str) -> Option<String> {
    let (site, workspace) = account.split_once("/w/").filter(|_| in_cloud())?;
    Some(format!("{site}/#w={workspace}&open={document}"))
}
/// The page has a new session for the person, or an empty one: they have to sign in first.
pub fn signed_in(session: String) {
    CAME.lock().unwrap_or_else(PoisonError::into_inner).push(session)
}

impl Kalka {
    /// To call before the first frame. `how` is a session, with what to `open` in it: the id of a document, or `new` with
    /// a `name` and a `frame`, its two sizes; and the `settings` this browser kept.
    pub fn start_in_cloud(&mut self, how: &str, tells: Arc<dyn Fn(Tells)>) {
        let v: Value = serde_json::from_str(how).unwrap_or_default();
        CLOUD.store(true, Ordering::Relaxed);
        self.cloud.tells = tells;
        // What this browser kept of another time is about files that are not there any more.
        self.own.prefs.set(|p| {
            (p.recent, p.copied, p.keys, p.websites) = Default::default();
            p.account = Account::default()
        });
        self.take_session(&v);
        if v["fresh"] == true && !self.own.prefs.account.id.is_empty() {
            self.own.prefs.set(|p| (p.seed, p.color) = crate::person::of_account(&p.account.id))
        }
        self.take_models(&v["ai"]);
        self.take_sites(&v["build"]);
        let open = v["open"].as_str().unwrap_or_default();
        if open == "new" {
            let mut d = kalka_files::blank();
            let side = |i: usize| v["frame"][i].as_f64().filter(|s| (1.0..=10_000.0).contains(s)).map(|s| s as f32);
            let name = v["name"].as_str().filter(|n| !n.is_empty());
            let first = side(0).zip(side(1)).map(|(w, h)| kalka_files::add_artboard(&mut d, 0, name.unwrap_or("Frame"), (0.0, 0.0, w, h)));
            d.start_history();
            self.add(Tab::new(d, None));
            if let Some(id) = first {
                self.now_mut().edit.pick([id])
            }
            self.to_workspace(self.tab);
            // What the person wrote in the Cloud's own page.
            if let Some(words) = v["prompt"].as_str().filter(|w| !w.is_empty() && !no_agents()) {
                self.ask_agent(words.into(), vec![])
            }
        } else if !open.is_empty() && let Some(p) = self.server() {
            self.open_shared(crate::files::There::Server(p), open.into(), v["name"].as_str().unwrap_or_default().into())
        }
    }
    /// Kalka AI: `{ url, models }`, when the workspace has it and this person may ask it. What it is asked goes by the
    /// session of the page, and is paid in credits of the workspace.
    fn take_models(&mut self, v: &Value) {
        let url = v["url"].as_str().unwrap_or_default();
        let models: Vec<&str> = v["models"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        let on = !url.is_empty() && !models.is_empty() && kalka_here::can_wait();
        AGENTS.store(on, Ordering::Relaxed);
        self.own.prefs.set(|p| {
            if on && p.with_ai == WithAi::Without {
                p.with_ai = WithAi::Balanced
            }
            p.served = models.iter().filter(|_| on).map(|m| Served { id: format!("{KALKA_AI}{m}"), name: called(m), address: url.into(), model: m.to_string(), sees: true, ..Served::default() }).collect();
            let ids: Vec<String> = p.served.iter().map(|s| format!("key:{}", s.id)).collect();
            if !ids.contains(&p.design_model) {
                // The one in the middle: neither the fastest nor the dearest.
                p.design_model = ids.get(ids.len() / 2).cloned().unwrap_or_default()
            }
        })
    }
    fn take_session(&mut self, v: &Value) -> bool {
        let Some((a, token)) = session(v) else { return false };
        let _ = self.secrets.write(&a.key_name(), Some(&token));
        self.own.prefs.set(|p| {
            p.keys.retain(|k| *k != a.key_name());
            p.keys.push(a.key_name());
            p.account = a
        });
        true
    }
    /// The session ended: the page opens another, then this is done.
    pub(crate) fn sign_in_again(&mut self, then: Option<Msg>) {
        self.cloud.then = then.or(self.cloud.then.take());
        if !std::mem::replace(&mut self.cloud.asked, true) {
            (self.cloud.tells)(Tells::SignIn)
        }
    }

    /// The document of this tab is one of the workspace.
    pub(crate) fn is_there(&self, i: usize) -> bool {
        self.tabs[i].path.as_ref().is_some_and(|p| self.copy_of(p).is_some())
    }
    /// Gives the document of a tab a place in the workspace, where it is saved from now on.
    pub(crate) fn to_workspace(&mut self, i: usize) {
        let id = self.tabs[i].care.id;
        if self.cloud.making.iter().any(|m| m.0 == id) {
            return;
        }
        let Some(place) = self.server() else { return self.sign_in_again(None) };
        let (name, url) = (self.tabs[i].name(), place.url.clone());
        let told = self.apart(move || Ok(place.open().map_err(|_| Refused::Ended)?.create(&Net::new(), &name)?.id));
        self.cloud.making.push((id, url, told))
    }

    /// At each frame.
    pub(crate) fn tend_cloud(&mut self) {
        if !in_cloud() {
            return;
        }
        if self.server().is_none() {
            self.sign_in_again(None)
        }
        if self.own.prefs.account.role != "viewer" {
            for i in 0..self.tabs.len() {
                let t = &self.tabs[i];
                let (id, rev) = (t.care.id, t.edit.doc.rev());
                let begun = !t.edit.doc.is_saved() && !t.edit.is_busy() && !t.edit.doc.is_editing();
                if begun && t.room.is_none() && t.site.is_none() && !t.care.saving && !self.is_there(i) && !self.cloud.refused.contains(&(id, rev)) {
                    self.to_workspace(i)
                }
            }
        }
        let sites = self.tend_sites();
        let waits = |i: usize| {
            let t = &self.tabs[i];
            let looks = t.room.as_ref().is_some_and(|r| r.looks);
            let late = t.room.as_ref().is_some_and(|r| r.is_live() && !r.has_arrived());
            !looks && (late || !t.edit.doc.is_saved() || t.care.saving || t.path.as_ref().and_then(|p| self.copy_of(p)).is_some_and(|c| c.waits))
        };
        let unsaved = sites || !self.cloud.making.is_empty() || (0..self.tabs.len()).any(waits) || self.own.prefs.copied.iter().any(|c| c.waits);
        if unsaved != self.cloud.unsaved {
            self.cloud.unsaved = unsaved;
            (self.cloud.tells)(Tells::Unsaved(unsaved))
        }
        let front = self.tabs.get(self.tab).filter(|_| !self.is_home());
        let shows = front.and_then(|t| {
            let id = t.room.as_ref().map(|r| r.id.clone()).filter(|i| !i.is_empty()).or_else(|| Some(self.copy_of(t.path.as_ref()?)?.id.clone()))?;
            Some((id, t.name()))
        });
        if shows != self.cloud.shows {
            self.cloud.shows = shows.clone();
            (self.cloud.tells)(Tells::Shows(shows))
        }
    }
    /// What came since. Gives what waited for a session.
    pub(crate) fn cloud_woken(&mut self) -> Option<Msg> {
        if !in_cloud() {
            return None;
        }
        let mut then = None;
        for s in std::mem::take(&mut *CAME.lock().unwrap_or_else(PoisonError::into_inner)) {
            if s.is_empty() {
                // Another tab is where the person signs in: what they were doing stays in this one.
                let to = Msg::Home(home::Msg::Console);
                self.say_and_lead(Tone::Wrong, crate::t("Your session on this server ended. Sign in again.").into(), to);
                continue;
            }
            if self.take_session(&serde_json::from_str(&s).unwrap_or_default()) {
                self.cloud.asked = false;
                then = self.cloud.then.take();
                home::look_at(self, &self.own.prefs.account.url.clone())
            }
        }
        let mut done = vec![];
        self.cloud.making.retain(|(tab, url, told)| match told.try_recv() {
            Err(TryRecvError::Empty) => true,
            made => {
                done.push((*tab, url.clone(), made.unwrap_or(Err(Refused::Failed))));
                false
            }
        });
        for (tab, url, made) in done {
            let i = self.tabs.iter().position(|t| t.care.id == tab);
            match made {
                Ok(id) => {
                    if let Some(i) = i {
                        self.save_as_shared(i, url, id);
                    }
                }
                Err(Refused::Ended) => self.session_over(&url),
                Err(e) => {
                    // Asked again at its next change.
                    if let Some(i) = i {
                        self.cloud.refused.retain(|r| r.0 != tab);
                        self.cloud.refused.push((tab, self.tabs[i].edit.doc.rev()))
                    }
                    self.say_and_keep(Tone::Wrong, crate::settings::server::why(e))
                }
            }
        }
        then
    }
}
