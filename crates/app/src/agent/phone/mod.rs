// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The person's phone: it follows their agents, writes to them and looks at what they draw, through the Kalka server
//! the person is signed in to. Off until they switch it on, and each phone is let in by a yes on this computer. What
//! it asks is a path under `/remote/v1/`: `read` says how things stand, `asked` does what it wants, `pictures` draws
//! for it. No place of a file goes out, but in what an agent asks a right for, and full access is never given here.
mod asked;
mod pictures;
mod read;

pub(crate) use pictures::jpeg;

use super::chat::kind_of;
use crate::{Kalka, person, state, t};
use base64::Engine;
use kalka_chat::Picture;
use kalka_net::{Phone, Reply, Wanted};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Press, Ui, bx, txt};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet, VecDeque};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use kalka_here::Instant;
use std::time::Duration;

/// Something that is waited for is looked at again no sooner than this.
const LOOK: Duration = Duration::from_millis(200);
/// How long a change is waited for, and an answer that waits for nothing.
const WAIT: u64 = 25;
const PATIENCE: Duration = Duration::from_secs(50);
/// Answers kept for a phone that asks the same thing twice, for want of having heard the first.
const KEPT: usize = 200;
/// Phones that ask to come in at the same time, and pictures that go with a message.
const STRANGERS: usize = 3;
const PICTURES: usize = 8;

/// What the line may let through, for its threads.
#[derive(Default)]
pub(crate) struct Gate {
    pub agents: AtomicBool,
    phones: Mutex<HashSet<String>>,
}
/// Something a phone asked, on its way to the window.
struct Asked {
    by: Phone,
    is_get: bool,
    /// After `/remote/v1/`.
    path: String,
    /// It wants to know once there is something newer than this.
    after: Option<u64>,
    /// How wide a picture is to be.
    wide: u32,
    body: Value,
    pictures: Vec<Picture>,
    to: Sender<Reply>,
    until: Instant,
}
/// Asked once, though it may have come twice.
struct Once {
    key: String,
    said: Option<Reply>,
    to: Vec<Sender<Reply>>,
}
/// Goes on once something came.
enum Later {
    /// A document that opens, for a new conversation.
    Opens(PathBuf, Box<Asked>),
    Said(Receiver<Reply>),
}

pub(crate) struct State {
    door: (Sender<Asked>, Receiver<Asked>),
    pub(super) gate: Arc<Gate>,
    /// Unlike that of any other launch.
    run: String,
    count: u64,
    /// What was told of each thing last, and when.
    told: HashMap<String, (u64, u64)>,
    held: Vec<Asked>,
    looked: Option<Instant>,
    once: VecDeque<Once>,
    later: Vec<(String, Later)>,
    /// Those that ask to come in, the first one on screen, and those that were told no.
    strangers: Vec<Phone>,
    refused: HashSet<Phone>,
    documents: Vec<read::Known>,
    pictures: pictures::State,
}
impl Default for State {
    fn default() -> State {
        State { door: channel(), gate: Arc::default(), run: person::fresh().0, count: 0, told: HashMap::new(), held: vec![], looked: None, once: VecDeque::new(), later: vec![], strangers: vec![], refused: HashSet::new(), documents: vec![], pictures: pictures::State::default() }
    }
}
/// The way from the line's threads to the window.
#[derive(Clone)]
pub(super) struct Way {
    to: Sender<Asked>,
    gate: Arc<Gate>,
    wake: kalka_canvas::Wake,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Turn(bool),
    /// The first one that asks is let in, or not.
    Allow,
    Refuse,
    Forget(String),
}

fn said(status: u16, v: Value) -> Reply {
    Reply { status, headers: vec![("content-type".into(), "application/json".into()), ("cache-control".into(), "no-store".into())], body: v.to_string(), coded: false }
}
/// `code` never changes, `words` are for the person.
fn wrong(status: u16, code: &str, words: impl AsRef<str>) -> Reply {
    said(status, json!({ "error": code, "message": words.as_ref() }))
}
fn gone() -> Reply {
    wrong(404, "gone", t("This is no longer there."))
}
fn unclear() -> Reply {
    wrong(400, "unclear", t("Kalka did not understand what this phone asked."))
}
fn not_allowed() -> Reply {
    wrong(403, "not_allowed", t("Say yes to this phone in Kalka, on your computer."))
}

// ---- on the threads of the line

/// Answers what a phone asked. Nothing but waiting is done here, and reading what came with it.
pub(super) fn reply(way: &Way, w: Wanted) -> Reply {
    let Some(by) = w.phone else { return not_allowed() };
    let (path, query) = w.path.split_once('?').unwrap_or((&w.path, ""));
    let Some(path) = path.strip_prefix("/remote/v1/").filter(|p| p.len() < 200 && !p.contains("..")) else { return gone() };
    let of = |name: &str| query.split('&').find_map(|q| q.strip_prefix(name)?.strip_prefix('=')?.parse::<u64>().ok());
    let is_get = w.method == "GET";
    let after = of("after").filter(|_| is_get);
    let patience = after.map_or(PATIENCE, |_| Duration::from_secs(of("wait").unwrap_or(0).min(WAIT)));
    let is_in = way.gate.phones.lock().unwrap_or_else(PoisonError::into_inner).contains(&by.id);
    // From one that is not let in, nothing is read.
    let mut body: Value = if is_get || !is_in { Value::Null } else { serde_json::from_str(&w.body).unwrap_or_default() };
    let mut pictures = vec![];
    if let Value::Array(all) = body["pictures"].take() {
        for p in all.iter().take(PICTURES) {
            let file = p["data"].as_str().and_then(|d| base64::engine::general_purpose::STANDARD.decode(d).ok());
            let Some(bytes) = file.and_then(crate::home::pictures::fitted) else { return wrong(400, "picture", t("This picture is damaged or too large.")) };
            pictures.extend(kind_of(&bytes).map(|kind| Picture { kind, bytes }))
        }
    }
    let (to, answer) = channel();
    let wide = of("w").unwrap_or(800).clamp(16, 1600) as u32;
    let a = Asked { by, is_get, path: path.into(), after, wide, body, pictures, to, until: Instant::now() + patience };
    if way.to.send(a).is_err() {
        return wrong(503, "busy", t("Kalka is busy. Try again in a moment."));
    }
    (way.wake)();
    match answer.recv_timeout(patience) {
        Ok(r) => r,
        Err(_) if after.is_some() => Reply { status: 204, ..Reply::default() },
        Err(_) => wrong(503, "busy", t("Kalka is busy. Try again in a moment.")),
    }
}

// ---- in the window

pub(super) fn way(k: &Kalka) -> Way {
    let s = &k.agents.phone;
    Way { to: s.door.0.clone(), gate: s.gate.clone(), wake: k.waker() }
}
/// It has a question on screen, and hears no key behind it.
pub(crate) fn is_asking(k: &Kalka) -> bool {
    !k.agents.phone.strangers.is_empty()
}

pub(crate) fn update(k: &mut Kalka, m: Msg) {
    if kalka_here::BROWSER {
        return;
    }
    let s = &mut k.agents.phone;
    match m {
        Msg::Turn(on) => {
            s.refused.clear();
            s.strangers.clear();
            k.own.prefs.set(|p| {
                p.remote_phone = on;
                if p.device.is_empty() {
                    p.device = person::fresh().0 + &person::fresh().0
                }
            })
        }
        Msg::Allow if !s.strangers.is_empty() => {
            let p = s.strangers.remove(0);
            k.own.prefs.set(|x| {
                x.phones.retain(|y| y.id != p.id);
                x.phones.push(kalka_prefs::Phone { id: p.id, name: p.name, at: state::now() })
            })
        }
        Msg::Refuse if !s.strangers.is_empty() => {
            let p = s.strangers.remove(0);
            s.refused.insert(p);
        }
        Msg::Allow | Msg::Refuse => {}
        Msg::Forget(id) => k.own.prefs.set(|p| p.phones.retain(|x| x.id != id)),
    }
}

/// Before each frame, after all that agents did.
pub(super) fn follow(k: &mut Kalka, cx: &mut Cx) {
    let mut s = std::mem::take(&mut k.agents.phone.held);
    let mut is_new = false;
    while let Ok(a) = k.agents.phone.door.1.try_recv() {
        s.push(a);
        is_new = true
    }
    let p = &k.own.prefs;
    {
        let mut all = k.agents.phone.gate.phones.lock().unwrap_or_else(PoisonError::into_inner);
        let is_same = if p.remote_phone { all.len() == p.phones.len() && p.phones.iter().all(|x| all.contains(&x.id)) } else { all.is_empty() };
        if !is_same {
            *all = p.phones.iter().filter(|_| p.remote_phone).map(|x| x.id.clone()).collect()
        }
    }
    if s.is_empty() && k.agents.phone.later.is_empty() {
        return;
    }
    // What reads the app needs all of it, but for this.
    let mut me = std::mem::take(&mut k.agents.phone);
    me.held = s;
    me.serve(k, is_new, cx);
    k.agents.phone = me
}
impl State {
    fn serve(&mut self, k: &mut Kalka, is_new: bool, cx: &mut Cx) {
        self.go_on(k);
        let since = self.looked.map_or(LOOK, |l| l.elapsed());
        if !is_new && since < LOOK {
            return cx.again_in((LOOK - since).as_secs_f32());
        }
        self.looked = Some(Instant::now());
        self.pictures.tend();
        self.pictures.leave(k);
        for a in std::mem::take(&mut self.held) {
            if let Some(no) = self.refuses(k, &a.by) {
                let _ = a.to.send(no);
            } else if !a.is_get {
                self.do_once(k, a)
            } else if let Some(name) = a.path.strip_prefix("image/") {
                pictures::send(k, self, name, a.wide, a.to)
            } else if let Some(r) = self.tell(k, &a.path, a.after) {
                let _ = a.to.send(r);
            } else if a.until > Instant::now() {
                self.held.push(a)
            }
        }
        if self.pictures.is_late && !self.held.is_empty() {
            cx.again_in(LOOK.as_secs_f32())
        }
    }
    /// Why this phone gets nothing. One that is new is shown to the person.
    fn refuses(&mut self, k: &Kalka, by: &Phone) -> Option<Reply> {
        let p = &k.own.prefs;
        if p.remote_phone && p.phones.iter().any(|x| x.id == by.id) {
            return None;
        }
        if self.refused.contains(by) {
            return Some(wrong(403, "refused", t("This phone was turned away on your computer.")));
        }
        if p.remote_phone && !by.code.is_empty() {
            if let Some(x) = self.strangers.iter_mut().find(|x| x.id == by.id) {
                x.clone_from(by)
            } else if self.strangers.len() < STRANGERS {
                self.strangers.push(by.clone())
            }
        }
        Some(not_allowed())
    }
    /// How something stands, unless the phone knows it already.
    fn tell(&mut self, k: &Kalka, path: &str, after: Option<u64>) -> Option<Reply> {
        let Some(read::Told { mut what, rest }) = read::look(k, self, path) else { return Some(gone()) };
        let mut h = DefaultHasher::new();
        what.to_string().hash(&mut h);
        let sum = h.finish();
        let rev = match self.told.get(path) {
            Some((s, rev)) if *s == sum => *rev,
            _ => {
                self.count += 1;
                self.told.insert(path.into(), (sum, self.count));
                self.count
            }
        };
        if after.is_some_and(|a| a >= rev) {
            return None;
        }
        what["rev"] = rev.into();
        for (name, v) in rest {
            what[name] = v
        }
        Some(said(200, what))
    }
    fn do_once(&mut self, k: &mut Kalka, a: Asked) {
        let Some(key) = a.body["key"].as_str().filter(|w| (1..=100).contains(&w.len())).map(|w| format!("{} {w}", a.by.id)) else {
            let _ = a.to.send(unclear());
            return;
        };
        if let Some(o) = self.once.iter_mut().find(|o| o.key == key) {
            match &o.said {
                Some(r) => _ = a.to.send(r.clone()),
                None => o.to.push(a.to),
            }
            return;
        }
        self.once.push_back(Once { key: key.clone(), said: None, to: vec![a.to.clone()] });
        if self.once.len() > KEPT {
            self.once.pop_front();
        }
        match asked::act(k, self, a) {
            asked::Did::Now(r) => self.ends(&key, r),
            asked::Did::Later(l) => self.later.push((key, l)),
        }
    }
    fn ends(&mut self, key: &str, r: Reply) {
        if let Some(o) = self.once.iter_mut().find(|o| o.key == key) {
            o.to.drain(..).for_each(|to| _ = to.send(r.clone()));
            o.said = Some(r)
        }
    }
    fn go_on(&mut self, k: &mut Kalka) {
        for (key, l) in std::mem::take(&mut self.later) {
            match l {
                Later::Said(r) => match r.try_recv() {
                    Ok(r) => self.ends(&key, r),
                    Err(std::sync::mpsc::TryRecvError::Empty) => self.later.push((key, Later::Said(r))),
                    Err(_) => self.ends(&key, wrong(500, "failed", t("Kalka is busy. Try again in a moment."))),
                },
                Later::Opens(path, a) => {
                    let p = &k.own.prefs;
                    if !p.remote_phone || !p.phones.iter().any(|x| x.id == a.by.id) {
                        // Sent away while its document opened.
                        self.ends(&key, not_allowed())
                    } else if k.tabs.iter().any(|t| t.path.as_deref() == Some(&*path)) {
                        match asked::act(k, self, *a) {
                            asked::Did::Now(r) => self.ends(&key, r),
                            asked::Did::Later(l) => self.later.push((key, l)),
                        }
                    } else if k.is_opening() {
                        self.later.push((key, Later::Opens(path, a)))
                    } else {
                        self.ends(&key, wrong(409, "not_opened", t("Its document could not be opened.")))
                    }
                }
            }
        }
    }
}

// ---- on screen

/// Asks whether a phone may come in. Enter says nothing: the person may be in the middle of a word.
pub(crate) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    const W: f32 = 360.0;
    let Some(p) = k.agents.phone.strangers.first() else { return };
    let on = |m| crate::Msg::Phone(m);
    ui.dialog_held("a phone", W, on(Msg::Refuse), true, |ui| {
        ui.col("in", bx().fill_w().gap(6.0).pads(20.0, 20.0, 20.0, 20.0), |ui| {
            ui.text(t("Allow this phone?"), txt(16.0).face(kalka_ui::Face::Display).line(22.0).wrap().fill());
            ui.text(p.name.as_str(), txt(14.0).medium().line(20.0).fill());
            ui.text(t("It will follow your agents and write to them. Say yes only if it is yours and shows this code."), txt(13.0).color(INK_MUTED).line(19.0).wrap().fill());
            ui.row("code", bx().fill_w().h(64.0).center().gap(14.0).round(10.0).bg(FIELD), |ui| {
                ui.text(p.code.chars().flat_map(|c| [c, ' ']).collect::<String>().trim(), txt(28.0).medium().line(34.0));
            });
            ui.space(8.0);
            ui.foot(W - 40.0, vec![Press::new(t("Do not allow"), on(Msg::Refuse)), Press::new(t("Allow"), on(Msg::Allow)).strong()])
        });
    })
}
