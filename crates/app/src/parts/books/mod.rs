// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The libraries: the versions of this computer, and what a document takes from them. Files are read and written on other threads.
//!
//! - `panel`: their lines and their updates, in the panel of the assets. `publish`: the form that makes a version.
//! - `review`: an instance beside what an update makes of it. `team`: those of the shared storage.
use crate::bell::Tone;
use super::{Piece, Pick};
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, t};
use kalka_canvas::{STACK, Wake};
use kalka_doc::{Doc, Id};
use kalka_files::Added;
use kalka_parts::library::{self, Info, Shelf, Version, What};
use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

pub(super) mod panel;
mod lend;
mod publish;
pub(super) mod review;
mod team;

/// The library the app came with once. What documents took from it is theirs and still works; nobody can bring
/// it back, so nothing says it is missing.
pub(super) const RETIRED: &str = "kalka-fresh";

#[derive(Clone, Debug)]
pub enum Msg {
    /// Lists what the updates change, or not any more.
    Unfold(bool),
    /// Offers the components of a library, or not any more.
    Toggle(String),
    /// Before the others.
    Prefer(String),
    /// Only what is on this page.
    ThisPage(bool),
    /// One component, by its place in the list.
    Update(usize),
    /// All of a library.
    UpdateLibrary(String),
    UpdateAll,
    Review(usize),
    Look(review::Msg),
    /// Opens the form.
    Form,
    Fill(publish::Msg),
    /// Puts a library in the storage of the team.
    Share(String),
    /// Looks for new versions, here and in that storage.
    Again,
}
fn say_it(m: Msg) -> crate::Msg {
    super::bits::msg(super::Msg::Book(m))
}

/// A version, read.
pub struct Book {
    pub key: u64,
    pub version: Version,
    /// The same, for the threads that draw.
    pub pictures: Arc<Added>,
}
/// Its library and its version.
type Name = (String, String);
fn name_of(library: &str, version: &str) -> Name {
    (library.into(), version.into())
}

enum Answer {
    Listed(Vec<Vec<Info>>),
    Read(Name, Option<Box<Version>>),
    /// Of the document with this number.
    Kept(u64, Box<Version>, bool),
    Seen(team::Seen),
    Sent(team::Sent),
}

/// A component that a newer version changes, with its instances.
#[derive(Clone)]
struct Outdated {
    library: String,
    key: String,
    name: String,
    /// The component they show now.
    now: Id,
    instances: Vec<Id>,
}

#[derive(Default)]
pub struct Books {
    folder: Option<PathBuf>,
    /// The versions of each library, the newest first. `None` before they are read.
    shelf: Option<Vec<Vec<Info>>>,
    /// `None` for one being read, or that cannot be.
    open: HashMap<Name, Option<Book>>,
    lost: HashSet<Name>,
    answers: Option<(Sender<Answer>, Receiver<Answer>)>,
    listing: bool,
    /// What waits for a version to be read.
    waits: Vec<Msg>,
    /// Whether what the updates change is listed.
    unfolded: bool,
    /// The panel was on screen at the last frame.
    open_panel: bool,
    this_page: bool,
    outdated: Vec<Outdated>,
    /// What `outdated` was made of.
    seen: Option<(u64, u64, usize)>,
    /// Goes up when a version or the list comes.
    turn: usize,
    form: publish::Form,
    review: Option<review::Review>,
    team: team::Team,
    /// The documents whose updates were announced.
    told: HashSet<u64>,
}

impl Books {
    /// Where the libraries are, in the app's own folder.
    pub fn remember(&mut self, folder: &std::path::Path) {
        self.folder = Some(folder.join("libraries"));
        self.shelf = None
    }
    /// Libraries came by another way.
    pub fn look_again(&mut self) {
        self.shelf = None;
        self.lost.clear();
        self.open.retain(|_, b| b.is_some())
    }
    pub fn get(&self, key: u64) -> Option<&Book> {
        self.open.values().flatten().find(|b| b.key == key)
    }
    pub fn book(&self, library: &str, version: &str) -> Option<&Book> {
        self.open.get(&name_of(library, version))?.as_ref()
    }
    pub fn is_lost(&self, library: &str, version: &str) -> bool {
        self.lost.contains(&name_of(library, version))
    }
    /// The last version of each library.
    fn latest(&self) -> impl Iterator<Item = &Info> {
        self.shelf.iter().flatten().filter_map(|v| v.first())
    }
    fn latest_of(&self, library: &str) -> Option<&Info> {
        self.latest().find(|i| i.library == library)
    }
    /// How many libraries of a document have a newer version.
    pub fn newer(&self, d: &Doc) -> usize {
        library::used(d).iter().filter(|u| u.on && self.latest_of(&u.library).is_some_and(|i| i.id != u.version)).count()
    }

    // ---- the disk

    fn aside(&mut self, wake: &Wake, work: impl FnOnce() -> Answer + Send + 'static) {
        let tell = self.answers.get_or_insert_with(channel).0.clone();
        let wake = wake.clone();
        let _ = kalka_here::thread::Builder::new().name("libraries".into()).stack_size(STACK).spawn(move || {
            if tell.send(work()).is_ok() {
                wake()
            }
        });
    }
    /// Reads the list again: another window may have published.
    fn list(&mut self, wake: &Wake) {
        if std::mem::replace(&mut self.listing, true) {
            return;
        }
        let folder = self.folder.clone();
        self.aside(wake, move || Answer::Listed(folder.map(|f| Shelf::new(f).libraries()).unwrap_or_default()))
    }
    /// Reads a version, once.
    fn want(&mut self, library: &str, version: &str, wake: &Wake) {
        let name = name_of(library, version);
        if self.open.contains_key(&name) {
            return;
        }
        self.open.insert(name.clone(), None);
        let folder = self.folder.clone();
        self.aside(wake, move || {
            let v = folder.and_then(|f| Shelf::new(f).get(&name.0, &name.1).ok());
            // A file does not decide which library it is.
            let v = v.filter(|v| v.info.library == name.0 && v.info.id == name.1);
            Answer::Read(name, v.map(Box::new))
        })
    }
    fn hold(&mut self, version: Version) {
        let name = name_of(&version.info.library, &version.info.id);
        let mut h = DefaultHasher::new();
        name.hash(&mut h);
        self.lost.remove(&name);
        self.open.insert(name, Some(Book { key: h.finish().max(1), pictures: Arc::new(version.pictures.clone()), version }));
    }

    fn find_outdated(&mut self, d: &Doc, tab: u64) {
        let seen = Some((tab, d.rev(), self.turn));
        if self.seen == seen {
            return;
        }
        self.seen = seen;
        let mut out: Vec<Outdated> = vec![];
        for b in library::borrowed_uses(d) {
            let Some(new) = self.latest_of(&b.from.library).filter(|i| i.id != b.from.version) else { continue };
            let Some(a) = new.asset(&b.from.key) else { continue };
            let old = self.shelf.iter().flatten().flatten().find(|i| i.library == b.from.library && i.id == b.from.version);
            if old.and_then(|i| i.asset(&a.key)).is_some_and(|o| o.hash == a.hash) {
                continue;
            }
            match out.iter_mut().find(|o| (&o.library, &o.key) == (&b.from.library, &a.key)) {
                Some(o) => o.instances.extend(b.instances),
                None => {
                    let Some(now) = b.instances.first().and_then(|i| kalka_parts::component_of(d, *i)) else { continue };
                    out.push(Outdated { library: b.from.library, key: a.key.clone(), name: a.name.clone(), now, instances: b.instances })
                }
            }
        }
        self.outdated = out
    }
    /// Nothing while the list is still of another document.
    fn outdated_in(&self, k: &Kalka) -> &[Outdated] {
        if self.seen.is_some_and(|s| s.0 == k.now().care.id) { &self.outdated } else { &[] }
    }
    /// What the panel lists: a place in `outdated`, and the instances shown.
    fn listed<'a>(&'a self, k: &'a Kalka) -> impl Iterator<Item = (usize, &'a Outdated, Vec<Id>)> {
        let (d, page) = (&k.now().edit.doc, k.now().edit.page);
        self.outdated_in(k).iter().enumerate().filter_map(move |(i, o)| {
            let all: Vec<Id> = o.instances.iter().copied().filter(|x| !self.this_page || d.page_of(*x) == Some(page)).collect();
            (!all.is_empty()).then_some((i, o, all))
        })
    }
}

fn shown(k: &Kalka, p: Pick) -> bool {
    k.pop == Some(Pop::Parts(p))
}

impl Kalka {
    /// Before each frame: what the disk gave, and what the panel and the windows need of it.
    pub(super) fn follow_books(&mut self, gpu: &mut kalka_gfx::Gpu) {
        let came: Vec<Answer> = self.parts.books.answers.iter().flat_map(|a| a.1.try_iter()).collect();
        let any = !came.is_empty();
        for a in came {
            let b = &mut self.parts.books;
            b.turn += 1;
            match a {
                Answer::Listed(all) => (b.shelf, b.listing) = (Some(all), false),
                Answer::Read(_, Some(v)) => b.hold(*v),
                Answer::Read(name, None) => drop(b.lost.insert(name)),
                Answer::Kept(tab, v, ok) => publish::kept(self, tab, v, ok),
                Answer::Seen(s) => team::seen(self, s),
                Answer::Sent(s) => team::sent(self, s),
            }
        }
        if any {
            for m in std::mem::take(&mut self.parts.books.waits) {
                update(self, m)
            }
        }
        let panel = self.panel == Some(crate::rail::Panel::Assets) && !self.is_home();
        // Another window, or someone of the team, may have published since.
        if panel != std::mem::replace(&mut self.parts.books.open_panel, panel) && panel {
            look_again(self)
        }
        let window = panel || [Pick::Publish, Pick::Review].into_iter().any(|p| shown(self, p));
        let (tab, wake) = (&self.tabs[self.tab], self.wake.clone());
        let d = &tab.edit.doc;
        let used = library::used(d);
        if !shown(self, Pick::Review) && let Some(r) = self.parts.books.review.take() {
            r.free(gpu)
        }
        if used.is_empty() && !window {
            return;
        }
        let b = &mut self.parts.books;
        let first = b.shelf.is_none() && !b.listing;
        if first {
            b.list(&wake)
        }
        for u in used.iter().filter(|u| u.on) {
            b.want(&u.library, &u.version, &wake)
        }
        if window {
            b.find_outdated(d, tab.care.id);
        }
        if first {
            team::look(self)
        }
        publish::follow(self);
        review::follow(self, gpu);
        self.announce()
    }

    /// Says once for each document that its libraries have updates.
    fn announce(&mut self) {
        let tab = &self.tabs[self.tab];
        // The panel says it already.
        if self.parts.books.open_panel || self.pop.is_some() || self.notice.is_some() || self.parts.books.told.contains(&tab.care.id) || self.parts.books.newer(&tab.edit.doc) == 0 {
            return;
        }
        self.parts.books.told.insert(tab.care.id);
        self.say_and_keep(Tone::Hint, t("A library this document uses has a new version. Update it in the assets.").into())
    }
}

/// A component of a library, with the document that holds it.
pub(super) fn piece(k: &Kalka, p: Piece) -> Option<(&Doc, Id)> {
    match p {
        Piece::Own(id) => Some((&k.now().edit.doc, id)),
        Piece::Lent(b, id) => Some((&k.parts.books.get(b)?.version.doc, id)),
    }
}
/// The document has the component once this is done, within a step.
pub(super) fn bring(d: &mut Doc, files: &crate::files::Files, b: &Book, id: Id) -> Option<Id> {
    let key = b.version.info.assets.iter().find(|a| b.version.doc.by_kalka_id(&a.source) == Some(id))?.key.clone();
    let new = library::borrow(d, &b.version, &key)?;
    add_pictures(files, &b.version);
    Some(new)
}
/// A picture is named after what is in it: one that is there is the same.
fn add_pictures(files: &crate::files::Files, v: &Version) {
    for (f, bytes) in v.pictures.iter().filter(|p| !files.has(p.0)) {
        files.add(f, bytes)
    }
}

/// Reads the lists again, of this computer and of the team.
pub(super) fn look_again(k: &mut Kalka) {
    let wake = k.wake.clone();
    k.parts.books.list(&wake);
    team::look(k)
}

pub(super) fn count(n: usize) -> String {
    if n == 1 { t("1 component").into() } else { say("{0} components", &[&n.to_string()]) }
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    // A line of a menu was chosen.
    if matches!(k.pop, Some(Pop::Parts(Pick::Libraries | Pick::Library(_)))) {
        k.pop = None
    }
    match m {
        Msg::Unfold(on) => {
            // What is not seen does not hold an update back.
            (k.parts.books.unfolded, k.parts.books.this_page) = (on, false)
        }
        Msg::Toggle(id) => {
            k.parts.shut.remove(&panel::key(&id));
            let d = &mut k.tabs[k.tab].edit.doc;
            match library::used(d).into_iter().find(|u| u.library == id) {
                Some(u) if u.on => library::use_library(d, &id, &u.version, false),
                _ => {
                    let Some(i) = k.parts.books.latest_of(&id) else { return };
                    library::use_library(d, &id, &i.id, true)
                }
            }
        }
        Msg::Prefer(id) => k.own.prefs.set(|p| {
            let was = p.libraries_first.first() == Some(&id);
            p.libraries_first.retain(|x| *x != id);
            if !was {
                p.libraries_first.insert(0, id)
            }
        }),
        Msg::ThisPage(on) => k.parts.books.this_page = on,
        Msg::Update(i) => {
            let Some(o) = k.parts.books.listed(k).find(|x| x.0 == i).map(|x| Outdated { instances: x.2, ..x.1.clone() }) else { return };
            let label = say("Update {0}", &[&o.name]);
            bring_up(k, vec![o], vec![], &label, Msg::Update(i))
        }
        Msg::UpdateLibrary(id) => {
            let all = k.parts.books.outdated.iter().filter(|o| o.library == id).cloned().collect();
            bring_up(k, all, vec![id.clone()], "Update library", Msg::UpdateLibrary(id))
        }
        Msg::UpdateAll => {
            let all: Vec<Outdated> = k.parts.books.listed(k).map(|x| Outdated { instances: x.2, ..x.1.clone() }).collect();
            let libraries = if k.parts.books.this_page { vec![] } else { k.parts.books.behind(&k.now().edit.doc) };
            bring_up(k, all, libraries, "Update libraries", Msg::UpdateAll)
        }
        Msg::Review(i) => review::open(k, i),
        Msg::Look(m) => review::update(k, m),
        Msg::Form => publish::open(k),
        Msg::Fill(m) => publish::update(k, m),
        Msg::Share(id) => team::send(k, &id),
        Msg::Again => look_again(k),
    }
}

impl Books {
    /// The libraries in use that have a newer version.
    fn behind(&self, d: &Doc) -> Vec<String> {
        library::used(d).into_iter().filter(|u| u.on && self.latest_of(&u.library).is_some_and(|i| i.id != u.version)).map(|u| u.library).collect()
    }
}

/// Moves instances to the last version of their components, and libraries to theirs, in one step. `again`
/// is asked once more when a version has to be read first.
fn bring_up(k: &mut Kalka, all: Vec<Outdated>, mut libraries: Vec<String>, label: &str, again: Msg) {
    for o in &all {
        if !libraries.contains(&o.library) {
            libraries.push(o.library.clone())
        }
    }
    let wake = k.wake.clone();
    let b = &mut k.parts.books;
    let versions: Vec<Name> = libraries.iter().filter_map(|l| b.latest_of(l).map(|i| (l.clone(), i.id.clone()))).collect();
    if versions.iter().any(|(l, v)| b.is_lost(l, v)) {
        k.say_so(Tone::Wrong, t("This library could not be read.").into());
        return;
    }
    let mut ready = true;
    for (l, v) in &versions {
        b.want(l, v, &wake);
        ready &= b.book(l, v).is_some()
    }
    if !ready {
        b.waits.push(again);
        return;
    }
    let tab = &mut k.tabs[k.tab];
    let d = &mut tab.edit.doc;
    d.begin(label);
    let mut n = 0;
    for (l, v) in &versions {
        let Some(book) = b.book(l, v) else { continue };
        for o in all.iter().filter(|o| o.library == *l) {
            if let Some(to) = library::borrow(d, &book.version, &o.key) {
                add_pictures(&tab.files, &book.version);
                n += library::move_instances(d, &o.instances, to)
            }
        }
        if library::used(d).iter().any(|u| u.library == *l) {
            library::use_library(d, l, &book.version.info.id, true)
        }
    }
    library::tidy(d);
    d.commit();
    k.say_so(Tone::Done, if n == 1 { t("1 instance is up to date").into() } else { say("{0} instances are up to date", &[&n.to_string()]) })
}

fn word_of(w: What) -> &'static str {
    match w {
        What::Added => t("New"),
        What::Modified => t("Changed"),
        What::Renamed => t("Renamed"),
        What::Removed => t("Removed"),
    }
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut super::bits::U<'a>) {
    match k.pop {
        Some(Pop::Parts(Pick::Publish)) => publish::view(k, ui),
        Some(Pop::Parts(Pick::Review)) => review::view(k, ui),
        _ => {}
    }
}
