// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The repository of the document: what changed since its last version, its branches, where it is
//! published. Git runs on another thread; the window never waits for it.
use crate::bell::Tone;
use super::super::Pick;
use super::super::bits::*;
use super::{Which, panel};
use crate::words::say;
use crate::{Kalka, Tab, t};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Field, Float, Icon, Item, Key, Mods, bx, txt};
use kalka_versions::{Git, Repo, is_remote, letter, message};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, TryRecvError};

/// How often the repository is looked at while the panel shows it, in seconds.
const LOOK: f64 = 5.0;

/// Something to ask of git.
#[derive(Clone, PartialEq, Debug)]
pub enum Deed {
    Begin,
    /// Keeps a version of the document, under this name.
    Record(String),
    /// The branch was brought into the document.
    Merged(String),
    Open(String),
    New(String),
    Drop(String),
    Connect(String),
    /// Who signs the versions.
    Sign(String, String),
    Get,
    Publish,
}
impl Deed {
    /// It reads or writes the files of the document: they must be as the canvas is.
    fn needs_save(&self) -> bool {
        !matches!(self, Deed::Connect(_) | Deed::Sign(..) | Deed::Publish | Deed::Drop(_))
    }
    fn is_web(&self) -> bool {
        matches!(self, Deed::Get | Deed::Publish)
    }
    /// The files are not the same after it.
    fn moves(&self) -> bool {
        matches!(self, Deed::Open(_) | Deed::Get)
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Do(Deed),
    /// What is typed: an address, a branch, who signs.
    Address(String),
    Branch(String),
    Who(String),
    Mail(String),
    /// Shows the field that names a branch, or hides it.
    Naming(bool),
}

#[derive(Default)]
pub struct State {
    /// Where the document is, and git.
    path: Option<PathBuf>,
    program: Option<PathBuf>,
    looked: bool,
    finding: Option<Receiver<Option<PathBuf>>>,
    /// The folder is in a repository.
    is_there: bool,
    pub(super) repo: Option<Repo>,
    reading: Option<Receiver<Result<Option<Repo>, String>>>,
    at: f64,
    /// What git is doing, for which tab.
    doing: Option<(Deed, u64, super::Told<()>)>,
    /// The agents it names, given back to the document when it could not.
    named: Vec<String>,
    /// What waits for the document to be saved.
    waits: Option<(Deed, u64)>,
    address: String,
    branch: String,
    naming: bool,
    who: String,
    mail: String,
}
impl State {
    fn is_busy(&self) -> bool {
        self.doing.is_some() || self.waits.is_some()
    }
}

fn is_ours(t: &Tab) -> Option<PathBuf> {
    t.path.clone()
}

impl Kalka {
    /// Git, for the document on screen.
    pub(super) fn git(&self) -> Option<Git> {
        let g = &self.parts.versions.git;
        Some(Git::new(g.program.clone()?, g.path.as_deref()?))
    }

    /// Before each frame.
    pub(super) fn follow_git(&mut self, cx: &mut Cx) {
        let path = is_ours(self.now());
        let g = &mut self.parts.versions.git;
        if g.path != path {
            // What git does for another document goes on.
            *g = State { path, program: g.program.take(), looked: g.looked, finding: g.finding.take(), doing: g.doing.take(), named: std::mem::take(&mut g.named), ..State::default() }
        }
        self.settle();
        if !self.shows_versions() {
            return;
        }
        let now = cx.time();
        let g = &mut self.parts.versions.git;
        if !g.looked {
            g.looked = true;
            let found = self.apart(|| kalka_sys::programs::find("git"));
            self.parts.versions.git.finding = Some(found)
        }
        let g = &mut self.parts.versions.git;
        if let Some(r) = g.finding.as_ref().and_then(|f| f.try_recv().ok()) {
            (g.program, g.finding) = (r, None)
        }
        if let Some(r) = &g.reading {
            match r.try_recv() {
                Ok(r) => {
                    g.reading = None;
                    match r {
                        Ok(r) => {
                            g.is_there = r.is_some();
                            g.repo = r
                        }
                        // Said once, by what the panel shows without a repository.
                        Err(e) => {
                            if g.repo.take().is_some() || !g.is_there {
                                self.say_so(Tone::Wrong, e)
                            }
                            self.parts.versions.git.is_there = true
                        }
                    }
                }
                Err(TryRecvError::Disconnected) => g.reading = None,
                Err(TryRecvError::Empty) => {}
            }
        }
        let g = &self.parts.versions.git;
        if g.path.is_none() || g.program.is_none() || g.reading.is_some() || g.is_busy() {
            return;
        }
        if g.at > 0.0 && now - g.at < LOOK {
            return cx.again_in((LOOK - (now - g.at)) as f32 + 0.01);
        }
        let Some(git) = self.git() else { return };
        let read = self.apart(move || git.read().map_err(|e| crate::words::told(&e.0).to_string()));
        let g = &mut self.parts.versions.git;
        (g.reading, g.at) = (Some(read), now.max(0.001));
        cx.again_in(LOOK as f32)
    }

    /// Goes on with what waited for a save, and takes what git answered.
    fn settle(&mut self) {
        if let Some((deed, id)) = &self.parts.versions.git.waits
            && let Some(i) = self.tabs.iter().position(|t| t.care.id == *id)
            && !self.is_writing(i)
        {
            let (deed, id, saved) = (deed.clone(), *id, self.tabs[i].edit.doc.is_saved());
            self.parts.versions.git.waits = None;
            // A save that failed was told already.
            if saved {
                self.ask_git(deed, id)
            }
        }
        let g = &mut self.parts.versions.git;
        let Some((_, _, r)) = &g.doing else { return };
        let r = match r.try_recv() {
            Ok(r) => r,
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => Err(t("Git stopped before its end.").into()),
        };
        let Some((deed, id, _)) = g.doing.take() else { return };
        g.at = 0.0;
        let named = std::mem::take(&mut g.named);
        match r {
            Err(e) => {
                if let Some(t) = self.tabs.iter_mut().find(|t| t.care.id == id) {
                    // A name that came again meanwhile is written once.
                    t.hands.splice(0..0, named);
                }
                self.say_so(Tone::Wrong, e)
            }
            Ok(()) => {
                let v = &mut self.parts.versions;
                match &deed {
                    Deed::Record(_) => v.name.clear(),
                    Deed::New(_) => (v.git.branch, v.git.naming) = (String::new(), false),
                    Deed::Connect(_) => v.git.address.clear(),
                    Deed::Merged(b) => self.say_so(Tone::Done, say("“{0}” is merged", &[b])),
                    Deed::Publish => self.say_so(Tone::Done, t("Published").into()),
                    _ => {}
                }
                if deed.moves()
                    && let Some(i) = self.tabs.iter().position(|t| t.care.id == id)
                {
                    self.reload(i)
                }
            }
        }
    }

    fn ask_git(&mut self, deed: Deed, id: u64) {
        let Some(git) = self.git().filter(|_| self.now().care.id == id) else { return };
        let does = deed.clone();
        let named = if matches!(deed, Deed::Record(_) | Deed::Merged(_)) { std::mem::take(&mut self.now_mut().hands) } else { vec![] };
        let agents = named.clone();
        let web = deed.is_web();
        let work = move || {
            let signed = |words: &str| message(words, &agents.iter().map(|a| &**a).collect::<Vec<_>>());
            match &does {
                Deed::Begin => git.begin(),
                Deed::Record(name) => git.record(&signed(name)),
                Deed::Merged(b) => git.merged(b, &signed(&format!("Merge {b}"))),
                Deed::Open(b) => git.open_branch(b),
                Deed::New(b) => git.begin_branch(b),
                Deed::Drop(b) => git.drop_branch(b),
                Deed::Connect(a) => git.connect(a),
                Deed::Sign(who, mail) => git.sign(who, mail),
                Deed::Get => git.pull(),
                Deed::Publish => git.push(),
            }
            .map_err(|e| crate::words::told(&e.0).to_string())
        };
        // The web may take minutes: the saves do not wait for it.
        let told = if web { self.apart(work) } else { self.beside_saves(work) };
        let g = &mut self.parts.versions.git;
        (g.doing, g.named) = (Some((deed, id, told)), named)
    }
}

/// Asks something of git, once the document is saved when that matters.
pub(super) fn act(k: &mut Kalka, deed: Deed) {
    k.pop = None;
    if k.parts.versions.git.is_busy() {
        return;
    }
    let id = k.now().care.id;
    k.now_mut().edit.end_typing();
    if deed.needs_save() && !k.now().edit.doc.is_saved() {
        k.parts.versions.git.waits = Some((deed, id));
        if !k.is_writing(k.tab) {
            k.save(false)
        }
        return;
    }
    k.ask_git(deed, id)
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    let g = &mut k.parts.versions.git;
    match m {
        Msg::Address(s) => g.address = s,
        Msg::Branch(s) => g.branch = s,
        Msg::Who(s) => g.who = s,
        Msg::Mail(s) => g.mail = s,
        Msg::Naming(on) => {
            g.naming = on;
            k.pop = None
        }
        Msg::Do(Deed::New(b)) if b.trim().is_empty() => {}
        Msg::Do(d) => act(k, d),
    }
}

// ---- in the panel

fn msg(m: Msg) -> crate::Msg {
    panel::msg(super::Msg::Git(m))
}
fn act_it(d: Deed) -> crate::Msg {
    msg(Msg::Do(d))
}

/// A field on a line, and the button that does something of what is typed.
fn typed(ui: &mut U, key: &'static str, value: &str, hint: &'static str, to: fn(String) -> Msg, enter: Option<crate::Msg>) {
    ui.row(key, bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        let f = ui.field("v", value, Field::new(txt(13.0)).hint(t(hint)).at(bx().fill())).on_text(move |s| msg(to(s)));
        if let Some(m) = enter {
            f.on_key(Key::Enter, Mods::NONE, m);
        }
    });
}

/// What the document has of git, under the line that names a version.
pub(super) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let g = &k.parts.versions.git;
    let Some(r) = &g.repo else { return };
    ui.hline();
    ui.col("git", bx().fill_w().gap(8.0).pads(16.0, 10.0, 16.0, 12.0), |ui| {
        ui.row("branch", bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
            ui.stack("choice", bx().fill_w().h(28.0), |ui| {
                let now = if r.branch.is_empty() { t("On no branch") } else { &r.branch };
                ui.choice("v", now, open(k, Pick::Branches));
                if is_open(k, Pick::Branches) {
                    ui.menu("menu", Float::Under(4.0), 200.0, branches(r), CLOSE)
                }
            });
            if g.is_busy() {
                ui.text(t("One moment…"), txt(12.0).color(INK_FAINT));
            } else if !r.remote.is_empty() {
                small(ui, Icon::ArrowDown, "Get the versions of others", act_it(Deed::Get));
                let to = if r.is_published { r.ahead } else { r.log.len() };
                if to > 0 {
                    ui.text_button("publish", &say("Publish {0}", &[&to]), false, act_it(Deed::Publish));
                }
            }
        });
        if g.naming {
            ui.row("naming", bx().fill_w().gap(6.0), |ui| {
                typed(ui, "branch", &g.branch, "Name of the branch", Msg::Branch, Some(act_it(Deed::New(g.branch.clone()))));
                small(ui, Icon::Tick, "Create", act_it(Deed::New(g.branch.clone())));
                small(ui, Icon::Close, "Cancel", msg(Msg::Naming(false)));
            });
        }
        if r.behind > 0 {
            note(ui, &say("Versions of others to get: {0}", &[&r.behind]))
        }
        if r.name.is_empty() || r.mail.is_empty() {
            note(ui, t("Versions are signed: say who you are."));
            typed(ui, "who", &g.who, "Your name", Msg::Who, None);
            let go = act_it(Deed::Sign(g.who.clone(), g.mail.clone()));
            typed(ui, "mail", &g.mail, "Your e-mail", Msg::Mail, Some(go.clone()));
            ui.text_button("sign", t("Sign versions"), false, go);
        }
        if r.remote.is_empty() && !r.log.is_empty() {
            ui.row("connect", bx().fill_w().gap(6.0).mid(), |ui| {
                let go = act_it(Deed::Connect(g.address.clone()));
                typed(ui, "address", &g.address, "Address of a repository, to publish", Msg::Address, Some(go.clone()));
                if is_remote(&g.address) {
                    small(ui, Icon::Tick, "Connect", go)
                }
            });
        }
        if !r.files.is_empty() {
            let more = r.files.len().saturating_sub(5);
            for (f, m) in r.files.iter().take(5) {
                ui.row(("file", f), bx().fill_w().h(20.0).mid().gap(8.0), |ui| {
                    ui.text(f.rsplit('/').next().unwrap_or(f).to_string(), txt(12.0).color(INK_MUTED).fill());
                    ui.text(letter(*m), txt(12.0).medium().color(INK_FAINT));
                });
            }
            if more > 0 {
                note(ui, &say("and {0} more", &[&more]))
            }
        }
    });
}

fn branches(r: &Repo) -> Vec<Item<crate::Msg>> {
    let mut v: Vec<Item<crate::Msg>> = r.branches.iter().map(|b| Item::new(b, act_it(Deed::Open(b.clone()))).tick(*b == r.branch)).collect();
    let others: Vec<&String> = r.branches.iter().filter(|b| **b != r.branch).collect();
    v.push(Item::LINE);
    v.push(Item::new(t("New branch…"), msg(Msg::Naming(true))).icon(Icon::Plus));
    if !others.is_empty() {
        v.push(Item::sub(t("Merge into this one"), others.iter().map(|b| Item::new(*b, panel::msg(super::Msg::Look(Which::Branch(b.to_string()), b.to_string())))).collect()).icon(Icon::Branch));
        v.push(Item::sub(t("Delete a branch"), others.iter().map(|b| Item::new(*b, act_it(Deed::Drop(b.to_string())))).collect()).icon(Icon::Trash))
    }
    v
}

/// What the foot of the panel says of git for a document that is not in a repository.
pub(super) fn offer(k: &Kalka, ui: &mut U) {
    let g = &k.parts.versions.git;
    if kalka_here::BROWSER || g.repo.is_some() || g.is_there {
        return;
    }
    let words = if k.now().path.is_none() {
        "Save this document to keep its versions with Git too, in its folder."
    } else if g.program.is_none() {
        if g.finding.is_some() || !g.looked {
            return;
        }
        "With Git on this computer, versions can also stay with the document, have branches, and be published."
    } else {
        "Versions can also stay with the document, in Git: with branches, and published to GitHub or anywhere else."
    };
    ui.hline();
    ui.col("offer", bx().fill_w().gap(10.0).pads(16.0, 12.0, 16.0, 14.0), |ui| {
        note(ui, t(words));
        if k.now().path.is_some() && g.program.is_some() {
            ui.text_button("begin", t("Use Git for this document"), false, act_it(Deed::Begin));
        }
    });
}
