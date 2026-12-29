// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The versions of a document: those Kalka keeps on this computer while it is edited, and those of its
//! folder in Git. Going back to one keeps what there is first.
//!
//! - `panel`: the lists, and the line that names a version. `compare`: what a version differs by, and what
//!   is taken from it. `git`: the repository of the document, its branches, and where it is published.
use crate::bell::Tone;
use super::Pick;
use crate::home::shelf::Shelf;
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, Tab, t, when};
use kalka_doc::Doc;
use kalka_files::{Added, Bad, Copy, Folder};
use kalka_gfx::Gpu;
use kalka_ui::Cx;
use kalka_versions::{Kept, KeptKind, KeptVersion};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError};

pub(crate) mod compare;
mod git;
pub(crate) mod panel;

/// Edits rest this long before a version is kept, and one is kept this often at most, in seconds.
const REST: f64 = 30.0;
const OFTEN: f64 = 600.0;
/// A heavier version is not read only to draw its picture, in bytes.
const LIGHT: u64 = 8 << 20;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Which {
    /// Of this computer, by its id.
    Kept(String),
    /// Of the repository, by its hash.
    Commit(String),
    Branch(String),
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// What is typed to name the version of now.
    Name(String),
    Save,
    /// Compares a version with what there is.
    Look(Which, String),
    /// Opens it as a document of its own.
    Open(Which, String),
    Rename(String),
    RenameNot,
    Renamed(String, String),
    Forget(String),
    Compare(compare::Msg),
    Git(git::Msg),
}

/// How an open document stands with its versions.
struct Stand {
    key: String,
    /// As it was opened, until it is changed: what it was then is a version too.
    first: Option<Copy>,
    /// The `rev` of the last version, the last one seen, and when that came.
    kept: u64,
    seen: u64,
    at: f64,
    /// When the last version was kept.
    last: Option<f64>,
}

/// A version just read.
struct Loaded {
    doc: Doc,
    folder: Folder,
    /// Its pictures and fonts that the document on screen lacks.
    added: Added,
    /// For a branch: what it and this document both come from.
    base: Option<Doc>,
}
type Told<T> = Receiver<Result<T, String>>;

#[derive(Clone, Copy, PartialEq)]
enum Goal {
    Compare,
    Open,
}

/// What is being read, its name, what for, and the tab that asked.
type Opening = (Which, String, Goal, u64, Told<Box<Loaded>>);

#[derive(Default)]
pub(super) struct State {
    shelf: Option<Arc<Kept>>,
    stands: HashMap<u64, Stand>,
    /// The document the list is of, and the versions of this computer.
    key: String,
    list: Vec<KeptVersion>,
    /// Their pictures, and what was asked last.
    pictures: Shelf,
    seen: Vec<PathBuf>,
    listing: Vec<Told<Vec<KeptVersion>>>,
    opening: Option<Opening>,
    review: Option<compare::Review>,
    name: String,
    /// The version being renamed.
    renaming: Option<String>,
    /// The field that names one is to have the keyboard, from its next drawing; how many times it was asked.
    asked: bool,
    focus: bool,
    turn: u32,
    git: git::State,
}
impl State {
    pub fn remember(&mut self, folder: &Path) {
        let shelf = Arc::new(Kept::new(folder.join("versions")));
        self.shelf = Some(shelf.clone());
        kalka_here::thread::spawn(move || shelf.tidy());
    }
}

fn key_of(tab: &Tab) -> String {
    match &tab.path {
        Some(p) => p.to_string_lossy().into_owned(),
        None => {
            static RUN: std::sync::OnceLock<u128> = std::sync::OnceLock::new();
            let run = RUN.get_or_init(|| kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_nanos()));
            format!("new:{run}:{}", tab.care.id)
        }
    }
}
fn told(b: Bad) -> String {
    crate::words::told(&b.0).to_string()
}

impl Kalka {
    fn shows_versions(&self) -> bool {
        self.panel == Some(crate::rail::Panel::History)
    }

    /// Before each frame: keeps a version when one is due, and brings the panel up to date.
    pub(crate) fn follow_versions(&mut self, gpu: &mut Gpu, cx: &mut Cx) {
        self.parts.versions.focus = std::mem::take(&mut self.parts.versions.asked);
        let Some(shelf) = self.parts.versions.shelf.clone() else { return };
        // A document closed without ever being saved leaves nothing.
        let open: Vec<u64> = self.tabs.iter().map(|t| t.care.id).collect();
        let gone: Vec<Stand> = self.parts.versions.stands.extract_if(|id, _| !open.contains(id)).map(|s| s.1).collect();
        for s in gone.into_iter().filter(|s| s.key.starts_with("new:")) {
            let shelf = shelf.clone();
            let _ = self.beside_saves(move || shelf.drop_new(&s.key));
        }
        let now = cx.time();
        let (tab, v) = (&mut self.tabs[self.tab], &mut self.parts.versions);
        let (id, rev, key) = (tab.care.id, tab.edit.doc.rev(), key_of(tab));
        if !v.stands.contains_key(&id) {
            // One that is empty is no version to go back to.
            let any = tab.edit.doc.pages().iter().any(|p| tab.edit.doc.layers(p.body).next().is_some());
            let first = any.then(|| self.copy_now());
            self.parts.versions.stands.insert(id, Stand { key: key.clone(), first, kept: rev, seen: rev, at: now, last: None });
        }
        let v = &mut self.parts.versions;
        let Some(s) = v.stands.get_mut(&id) else { return };
        let mut again = false;
        if s.key != key {
            // Saved for the first time, or elsewhere: its versions go with it.
            let (from, to) = (std::mem::replace(&mut s.key, key.clone()), key.clone());
            if from.starts_with("new:") {
                let shelf = shelf.clone();
                let _ = self.beside_saves(move || shelf.carry(&from, &to));
                again = true
            }
        }
        let v = &mut self.parts.versions;
        let Some(s) = v.stands.get_mut(&id) else { return };
        if s.seen != rev {
            (s.seen, s.at) = (rev, now);
            if let Some(first) = s.first.take() {
                self.keep_version(KeptKind::Auto, "", Some(first))
            }
        }
        let tab = &self.tabs[self.tab];
        let busy = tab.edit.doc.is_editing() || tab.edit.typing().is_some();
        let Some(s) = self.parts.versions.stands.get_mut(&id) else { return };
        if s.kept != rev {
            let due = (s.at + REST).max(s.last.map_or(0.0, |l| l + OFTEN));
            if due > now {
                cx.again_in((due - now) as f32 + 0.01)
            } else if busy {
                cx.again_in(1.0)
            } else {
                (s.kept, s.last) = (rev, Some(now));
                self.keep_version(KeptKind::Auto, "", None)
            }
        }
        let v = &mut self.parts.versions;
        if v.key != key || again {
            (v.key, v.list, v.renaming) = (key, vec![], None);
            self.list_versions()
        }
        self.take_versions();
        self.follow_git(cx);
        self.follow_pictures(gpu);
        compare::follow(self, gpu)
    }
    /// Asks for the pictures of the versions, the newest first, while the panel shows.
    fn follow_pictures(&mut self, gpu: &mut Gpu) {
        let (shows, wake) = (self.shows_versions(), self.waker());
        let v = &mut self.parts.versions;
        v.pictures.give(gpu);
        let Some(shelf) = v.shelf.as_ref().filter(|_| shows) else { return };
        let place = |x: &KeptVersion| shelf.place(&v.key, &x.id);
        let lines = v.list.iter().filter(|x| x.bytes < LIGHT);
        let now: Vec<PathBuf> = lines.map(place).collect();
        if now != v.seen {
            let all: Vec<PathBuf> = v.list.iter().map(place).collect();
            v.pictures.only(gpu, &all);
            v.pictures.want(now.clone(), wake);
            v.seen = now
        }
    }

    /// Reads the list again, after what was asked of the disk before.
    fn list_versions(&mut self) {
        let v = &self.parts.versions;
        let (Some(shelf), key) = (v.shelf.clone(), v.key.clone()) else { return };
        let told = self.beside_saves(move || Ok(shelf.of(&key)));
        self.parts.versions.listing.push(told)
    }
    /// Keeps the document on screen as it is now, or as it was in this copy.
    fn keep_version(&mut self, kind: KeptKind, name: &str, copy: Option<Copy>) {
        let Some(shelf) = self.parts.versions.shelf.clone() else { return };
        let copy = copy.unwrap_or_else(|| self.copy_now());
        let (files, key, name) = (self.now().files.clone(), key_of(self.now()), name.to_string());
        let told = self.beside_saves(move || {
            let from = files.place().unwrap_or_default();
            shelf.keep(&key, kind, &name, &from, &copy, &files.added()).map_err(told)?;
            Ok(shelf.of(&key))
        });
        self.parts.versions.listing.push(told)
    }

    /// Takes what the disk answered.
    fn take_versions(&mut self) {
        let v = &mut self.parts.versions;
        let mut said = None;
        v.listing.retain(|l| match l.try_recv() {
            Ok(Ok(all)) => {
                v.list = all;
                false
            }
            Ok(Err(e)) => {
                said = Some(e);
                false
            }
            Err(e) => e == TryRecvError::Empty,
        });
        if let Some((_, _, _, _, from)) = &v.opening {
            let came = match from.try_recv() {
                Ok(r) => Some(r),
                Err(TryRecvError::Empty) => None,
                Err(TryRecvError::Disconnected) => Some(Err(t("This version could not be read.").into())),
            };
            if let Some(r) = came
                && let Some((which, name, goal, tab, _)) = v.opening.take()
            {
                match r {
                    Err(e) => said = Some(e),
                    // The person went to another document meanwhile.
                    Ok(_) if self.now().care.id != tab => {}
                    Ok(l) if goal == Goal::Compare => compare::open(self, which, name, *l),
                    Ok(l) => self.open_version(&name, *l),
                }
            }
        }
        if let Some(why) = said {
            self.say_so(Tone::Wrong, why)
        }
    }

    fn read_version(&mut self, which: Which, name: String, goal: Goal) {
        let tab = self.now();
        let (id, files) = (tab.care.id, tab.files.clone());
        // Alone, it needs all its pictures.
        let has = move |f: &str| goal == Goal::Compare && files.has(f);
        let told = match &which {
            Which::Kept(v) => {
                let (Some(shelf), key, v) = (self.parts.versions.shelf.clone(), key_of(tab), v.clone()) else { return };
                self.beside_saves(move || {
                    let (doc, folder) = shelf.open(&key, &v).map_err(told)?;
                    let names = ["assets", "fonts"].iter().flat_map(|d| folder.names_in(d).into_iter().map(move |n| format!("{d}/{n}")));
                    let added = names.filter(|n| !has(n)).filter_map(|n| Some((n.clone(), folder.read(&n)?.into()))).collect();
                    Ok(Box::new(Loaded { doc, folder, added, base: None }))
                })
            }
            Which::Commit(at) | Which::Branch(at) => {
                let Some(git) = self.git() else { return };
                let (at, branch) = (at.clone(), matches!(which, Which::Branch(_)));
                self.apart(move || {
                    let bad = |e: kalka_versions::GitError| crate::words::told(&e.0).to_string();
                    let base = if branch { Some(git.open(&git.shared(&at).map_err(bad)?, &|_| true).map_err(bad)?.0) } else { None };
                    let (doc, folder, mut added) = git.open(&at, &has).map_err(bad)?;
                    added.retain(|f, _| (f.starts_with("assets/") || f.starts_with("fonts/")) && !has(f));
                    Ok(Box::new(Loaded { doc, folder, added, base }))
                })
            }
        };
        self.parts.versions.opening = Some((which, name, goal, id, told))
    }
    /// A version as a document of its own, that has no place yet.
    fn open_version(&mut self, name: &str, l: Loaded) {
        let mut doc = l.doc;
        doc.name = format!("{}, {name}", self.now().name());
        let mut tab = Tab::new(doc, None);
        tab.files = Arc::new(crate::files::Files::new(Some(l.folder), l.added));
        self.add(tab)
    }
}

/// How the panel calls a version of this computer.
fn name_of(v: &KeptVersion) -> String {
    match v.kind {
        KeptKind::Named => v.name.clone(),
        KeptKind::Auto => t("Kept by itself").into(),
        KeptKind::Before => t("Before going back").into(),
    }
}

/// Opens the panel, ready to name a version.
pub(super) fn ask_name(k: &mut Kalka) {
    k.panel = Some(crate::rail::Panel::History);
    (k.parts.versions.asked, k.parts.versions.turn) = (true, k.parts.versions.turn + 1)
}

pub(super) fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let v = &mut k.parts.versions;
    match m {
        Msg::Name(s) => v.name = s,
        Msg::Save => {
            let name = v.name.trim().to_string();
            if !name.is_empty() {
                cx.blur();
                if v.git.repo.is_some() {
                    return git::act(k, git::Deed::Record(name));
                }
                v.name.clear();
                k.now_mut().edit.end_typing();
                let (id, rev) = (k.now().care.id, k.now().edit.doc.rev());
                if let Some(s) = k.parts.versions.stands.get_mut(&id) {
                    (s.kept, s.last, s.first) = (rev, Some(cx.time()), None)
                }
                k.keep_version(KeptKind::Named, &name, None)
            }
        }
        Msg::Look(w, name) => {
            k.pop = None;
            k.now_mut().edit.end_typing();
            k.read_version(w, name, Goal::Compare)
        }
        Msg::Open(w, name) => {
            k.pop = None;
            k.read_version(w, name, Goal::Open)
        }
        Msg::Rename(id) => {
            k.pop = None;
            k.parts.versions.renaming = Some(id)
        }
        Msg::RenameNot => v.renaming = None,
        Msg::Renamed(id, to) => {
            v.renaming = None;
            let Some(one) = v.list.iter_mut().find(|x| x.id == id) else { return };
            if one.name == to.trim() {
                return;
            }
            one.name = to.trim().into();
            one.kind = if one.name.is_empty() { KeptKind::Auto } else { KeptKind::Named };
            let (Some(shelf), key) = (v.shelf.clone(), v.key.clone()) else { return };
            let _ = k.beside_saves(move || shelf.rename(&key, &id, &to));
            k.list_versions()
        }
        Msg::Forget(id) => {
            k.pop = None;
            let v = &mut k.parts.versions;
            v.list.retain(|x| x.id != id);
            let (Some(shelf), key) = (v.shelf.clone(), v.key.clone()) else { return };
            let _ = k.beside_saves(move || shelf.forget(&key, &id));
            k.list_versions()
        }
        Msg::Compare(m) => compare::update(k, m),
        Msg::Git(m) => git::update(k, m),
    }
}

fn is_comparing(k: &Kalka) -> bool {
    k.pop == Some(Pop::Parts(Pick::Compare))
}
/// When a version was made, for its line: how long ago, then the day.
fn since(at: i64) -> String {
    when::ago(at)
}
/// One like `Dec 25, 14:05` that has no name goes by its time.
fn called(name: &str, at: i64) -> String {
    if name.is_empty() { say("Version of {0}", &[&when::moment(at)]) } else { name.into() }
}
