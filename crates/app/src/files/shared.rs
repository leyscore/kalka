// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The documents of the Kalka server the person is signed in to, and those of the team's storage. The app
//! works on a copy it keeps in its own folder, as on any document: it opens without a network, and a save
//! never waits. What is saved there then goes to its place, now or once it answers again. Nobody's work is
//! replaced without a question.
use crate::bell::Tone;
use super::desk::{self, Opened};
use super::{News, say};
use crate::server::Place;
use crate::settings::storage::{self, Store, is_one};
use crate::{Command, Kalka, home, people, settings, t};
use kalka_files::{Added, Folder};
use kalka_net::{Bucket, Document, Net, Over, Refused};
use kalka_prefs::{Account, Copied};
use kalka_ui::{Press, Ui};
use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;
use kalka_here::Instant;
use std::time::Duration;

/// How often the server and the storage are asked what others did.
const LOOK: Duration = Duration::from_secs(60);
/// How long the window waits, as it closes, for what is on its way.
const LAST: Duration = Duration::from_secs(5);
/// The copies kept of documents that are not open.
const COPIES: usize = 24;

#[derive(Clone, Debug)]
pub enum Msg {
    /// Sends this copy again.
    Send(PathBuf),
    /// Someone else changed the document: theirs stays among its versions, and mine takes its place.
    Mine,
    /// Mine becomes a document of its own.
    Both,
    Later,
}

/// Where a document is shared.
#[derive(Clone)]
pub(crate) enum There {
    Server(Place),
    Storage(Store),
}
impl There {
    pub fn url(&self) -> &str {
        match self {
            There::Server(p) => &p.url,
            There::Storage(s) => &s.url,
        }
    }
}
/// The words for a document of this place, on a server or in a storage.
fn of_it(url: &str, server: &'static str, storage: &'static str) -> &'static str {
    t(if is_one(url) { storage } else { server })
}

#[derive(Default)]
pub struct Shared {
    /// Where the copies are.
    folder: Option<PathBuf>,
    coming: Vec<Coming>,
    going: Option<Going>,
    /// Copies that could not go. They wait for their next save, or for the next look at the server.
    held: Vec<PathBuf>,
    /// Copies that closed before their file went. Their rooms have all that is in them.
    left: Vec<PathBuf>,
    asks: Option<Question>,
    /// When the server was last looked at, and the storage.
    looked: [Option<Instant>; 2],
}
impl Shared {
    pub fn keep_in(&mut self, folder: PathBuf) {
        self.folder = Some(folder)
    }
    pub fn is_asking(&self) -> bool {
        self.asks.is_some()
    }
}

struct Coming {
    id: String,
    name: String,
    url: String,
    /// It is read again for the tab it is in, not opened.
    again: bool,
    told: Receiver<Result<Came, Refused>>,
}
enum Came {
    /// It was written beside its place, or its copy is still good.
    Here { path: PathBuf, new: Option<PathBuf>, saved: i64 },
    /// It has no place there to be saved over: the person may only look at it, or it is no file of ours.
    Look(desk::Read),
}

struct Going {
    path: PathBuf,
    url: String,
    /// It was saved again meanwhile.
    again: bool,
    /// The person waits for it.
    asked: bool,
    told: Receiver<Result<(String, i64), Kept>>,
}
/// Why a copy stayed here.
enum Kept {
    Changed,
    Gone,
    Refused(Refused),
}
impl From<Refused> for Kept {
    fn from(r: Refused) -> Kept {
        if matches!(r, Refused::NotThere) { Kept::Gone } else { Kept::Refused(r) }
    }
}
#[derive(Clone)]
enum Way {
    /// Not over what someone else did.
    Careful,
    /// Over it. It is kept under this name.
    Over(&'static str),
    /// As a new document of this name.
    New(String),
    /// From its room: it holds what everyone there did.
    Live,
}
struct Question {
    path: PathBuf,
    url: String,
    gone: bool,
}

/// Whether this member may change this document.
pub(crate) fn may_edit(a: &kalka_prefs::Account, d: &Document) -> bool {
    match &*a.role {
        "admin" => true,
        "editor" => !d.to_look || d.by == a.id,
        _ => false,
    }
}

/// A name of a document as one of a file.
fn file_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '-' } else { c }).take(80).collect();
    let s = s.trim_matches(|c: char| c == '.' || c.is_whitespace());
    format!("{}.kalka", if s.is_empty() { "Untitled" } else { s })
}

fn read(name: &str, file: Option<Vec<u8>>) -> desk::Read {
    match file {
        Some(b) => desk::read(&format!("{name}.kalka"), b),
        // Nobody drew in it yet.
        None => Ok(Opened::new((kalka_files::blank(), Folder::default(), Added::new()))),
    }
}

/// What to do on the thread that waits for the answer.
fn fetch(there: &There, id: &str, name: &str, to: Option<PathBuf>, had: Option<Copied>, me: &Account) -> Result<Came, Refused> {
    let net = Net::new();
    let had = had.filter(|c| kalka_here::exists(&Path::new(&c.path)));
    let same = |saved: i64| had.as_ref().filter(|c| c.saved == saved).map(|c| Came::Here { path: c.path.clone().into(), new: None, saved });
    let (to, file, saved) = match there {
        There::Server(p) => {
            let server = p.open().map_err(|_| Refused::Ended)?;
            let d = server.document(&net, id)?.ok_or(Refused::NotThere)?;
            let Some(to) = to.filter(|_| may_edit(me, &d)) else {
                return Ok(Came::Look(read(name, server.file(&net, id)?)));
            };
            if let Some(c) = same(d.saved) {
                return Ok(c);
            }
            (to, server.file(&net, id)?, d.saved)
        }
        There::Storage(s) => {
            let b = s.open()?;
            if had.is_some()
                && let Some(c) = same(b.mark(&net, id)?)
            {
                return Ok(c);
            }
            let (file, mark) = b.file(&net, id)?.ok_or(Refused::NotThere)?;
            let kind = id.rsplit_once('.').map_or("", |i| i.1);
            match to {
                Some(to) if kind == "kalka" => (to, Some(file), mark),
                _ => return Ok(Came::Look(desk::read(&format!("{name}.{kind}"), file))),
            }
        }
    };
    let new = to.with_extension("coming");
    let bad = |_: std::io::Error| Refused::Failed;
    kalka_here::fs::create_dir_all(to.parent().unwrap_or(&to)).map_err(bad)?;
    match file {
        // What is no document of ours never becomes one that saves over it.
        Some(b) if kalka_files::is_zip(&b) => kalka_here::fs::write(&new, b).map_err(bad)?,
        Some(_) => return Err(Refused::Failed),
        None => {
            let blank = kalka_files::Copier::default().copy(&kalka_files::blank());
            let first = to.with_extension("first.kalka");
            Folder::default().save_as(&blank, &Added::new(), &first).map_err(|_| Refused::Failed)?;
            kalka_here::fs::rename(first, &new).map_err(bad)?
        }
    }
    Ok(Came::Here { path: to, new: Some(new), saved })
}

fn send(there: &There, c: &Copied, way: Way) -> Result<(String, i64), Kept> {
    let net = Net::new();
    let file = kalka_here::fs::read(&c.path).map_err(|_| Refused::Failed)?;
    let server = match there {
        There::Server(p) => p.open().map_err(|_| Refused::Ended)?,
        There::Storage(s) => return store(&s.open()?, &net, c, file, way),
    };
    let id = match way {
        Way::New(name) => server.create(&net, &name)?.id,
        Way::Live => return Ok((c.id.clone(), server.put_live(&net, &c.id, file)?)),
        Way::Careful | Way::Over(_) => {
            let d = server.document(&net, &c.id)?.ok_or(Kept::Gone)?;
            match way {
                Way::Over(name) if d.saved > 0 => server.keep(&net, &c.id, name)?,
                Way::Careful if !d.is_as_of(c.saved) => return Err(Kept::Changed),
                _ => {}
            }
            c.id.clone()
        }
    };
    let saved = server.put(&net, &id, file)?;
    Ok((id, saved))
}

fn store(b: &Bucket, net: &Net, c: &Copied, file: Vec<u8>, way: Way) -> Result<(String, i64), Kept> {
    let (id, name, over) = match way {
        Way::New(name) => (Bucket::new_id()?, name, Over::Only(0)),
        Way::Careful => (c.id.clone(), name_of(Path::new(&c.path)), Over::Only(c.saved)),
        Way::Over(_) | Way::Live => (c.id.clone(), name_of(Path::new(&c.path)), Over::Anything),
    };
    match b.put(net, &id, &name, file, over)? {
        Some(mark) => Ok((id, mark)),
        None if b.mark(net, &id)? == 0 => Err(Kept::Gone),
        None => Err(Kept::Changed),
    }
}
/// What a copy is called: its file is named after the document.
fn name_of(path: &Path) -> String {
    path.file_stem().unwrap_or_default().to_string_lossy().into_owned()
}

impl Kalka {
    /// The place of this address, while the person can go there.
    pub(crate) fn there(&self, url: &str) -> Option<There> {
        let all = [self.server().map(There::Server), self.storage().map(There::Storage)];
        all.into_iter().flatten().find(|p| p.url() == url)
    }
    pub(crate) fn copy_of(&self, path: &Path) -> Option<&Copied> {
        self.own.prefs.copied.iter().find(|c| Path::new(&c.path) == path)
    }
    pub(crate) fn change_copied(&mut self, path: &Path, f: impl FnOnce(&mut Copied)) {
        self.own.prefs.set(|p| {
            if let Some(c) = p.copied.iter_mut().find(|c| Path::new(&c.path) == path) {
                f(c)
            }
        })
    }
    fn tab_at(&self, path: &Path) -> Option<usize> {
        self.tabs.iter().position(|t| t.path.as_deref() == Some(path))
    }

    /// Opens a document of the server the person is signed in to, or of the storage.
    pub(crate) fn open_shared(&mut self, place: There, id: String, name: String) {
        let had = self.own.prefs.copied.iter().find(|c| c.id == id && c.url == place.url()).cloned();
        if let Some(c) = &had {
            let path = PathBuf::from(&c.path);
            // Who may only look never made what waits here: another account of this computer did, and sends it later.
            let looks = !is_one(&c.url) && self.own.prefs.account.role == "viewer";
            // What did not go yet is worth more than what the server has: sending it asks what to do.
            if c.waits && !looks || self.tab_at(&path).is_some() {
                return self.open_here(&path);
            }
        }
        if !self.files.shared.coming.iter().any(|c| c.id == id && !c.again) {
            self.files.opening += 1;
            self.bring(place, id, name, had, false)
        }
    }
    /// Where the copy of a document goes.
    fn place_of_copy(&self, url: &str, id: &str, name: &str) -> Option<PathBuf> {
        let of = self.files.shared.folder.as_ref()?.join(&kalka_files::sha1_hex(url.as_bytes())[..12]);
        let free = |p: &PathBuf| self.copy_of(p).is_none_or(|c| c.id == id && c.url == url);
        // The place may be the one of a copy that became another document.
        (1..).map(|n| of.join(if n == 1 { id.to_string() } else { format!("{id}-{n}") }).join(file_name(name))).find(free)
    }
    fn bring(&mut self, place: There, id: String, name: String, had: Option<Copied>, again: bool) {
        let url = place.url().to_string();
        let to = match &had {
            Some(c) if again => Some(c.path.clone().into()),
            _ => self.place_of_copy(&url, &id, &name),
        };
        let me = self.own.prefs.account.clone();
        let (of, called) = (id.clone(), name.clone());
        let told = self.apart(move || fetch(&place, &of, &called, to, had, &me));
        self.files.shared.coming.push(Coming { id, name, url, again, told })
    }

    fn came_shared(&mut self, c: Coming, came: Result<Came, Refused>) {
        if !c.again {
            self.files.opening -= 1
        }
        match came {
            Ok(Came::Look(read)) if !c.again && is_one(&c.url) => {
                let good = read.is_ok();
                self.opened(c.name, read);
                if good {
                    self.now_mut().care.stored = true;
                    self.notice = Some(t("This is a file of the official app. Saving it makes a new one beside it in the storage.").into())
                }
            }
            Ok(Came::Look(read)) if !c.again => {
                let place = self.server().filter(|p| p.url == c.url && read.is_ok());
                self.opened(c.name, read);
                if let Some(p) = place {
                    self.enter(self.tab, p, c.id)
                }
                self.notice = Some(t("You can only look at this file, and comment on it.").into())
            }
            Ok(Came::Look(_)) => {}
            Ok(Came::Here { path, new, saved }) => {
                if let Some(new) = new {
                    // Saved here since it was asked for: what the person did comes first.
                    let busy = self.copy_of(&path).is_some_and(|c| c.waits) || self.tab_at(&path).is_some_and(|i| self.tabs[i].care.saving || !self.tabs[i].edit.doc.is_saved());
                    if busy || kalka_here::fs::rename(&new, &path).is_err() {
                        let _ = kalka_here::fs::remove_file(new);
                        return;
                    }
                }
                let had = self.own.prefs.copied.iter().find(|o| o.id == c.id && o.url == c.url).cloned().unwrap_or_default();
                let now = Copied { path: path.to_string_lossy().into_owned(), url: c.url.clone(), id: c.id.clone(), saved, waits: false, ..had };
                let mut out = vec![];
                let open: Vec<PathBuf> = self.tabs.iter().filter_map(|t| t.path.clone()).collect();
                self.own.prefs.set(|p| {
                    let mut others = 0;
                    p.copied.retain(|o| {
                        let same = o.id == now.id && o.url == now.url;
                        others += 1;
                        let keep = !same && (o.waits || others < COPIES || open.iter().any(|p| Path::new(&o.path) == p));
                        if !keep && o.path != now.path {
                            out.push(PathBuf::from(&o.path))
                        }
                        keep
                    });
                    p.recent.retain(|r| !out.iter().any(|o| Path::new(&r.path) == o));
                    p.copied.insert(0, now)
                });
                // Their work is on the server.
                kalka_here::thread::spawn(move || {
                    for o in out {
                        let _ = kalka_here::fs::remove_file(&o);
                        let _ = o.parent().map(kalka_here::fs::remove_dir);
                    }
                });
                if !c.again {
                    self.open_here(&path)
                }
            }
            Err(_) if c.again => {}
            Err(Refused::Ended) => self.over(&c.url, Some(crate::Msg::Home(if is_one(&c.url) { home::Msg::OpenStored(c.id, c.name) } else { home::Msg::OpenShared(c.id, c.name) }))),
            Err(Refused::NotThere) => {
                self.say_so(Tone::Wrong, say(of_it(&c.url, "“{0}” is no longer on the server.", "“{0}” is no longer in the storage."), &[&c.name]));
                home::look_at(self, &c.url)
            }
            Err(e) => {
                let copy = self.own.prefs.copied.iter().find(|o| o.id == c.id && o.url == c.url).map(|o| PathBuf::from(&o.path)).filter(|p| kalka_here::exists(&p));
                match copy {
                    Some(p) if matches!(e, Refused::Net(_)) => {
                        self.open_here(&p);
                        let words = of_it(
                            &c.url,
                            "The server doesn’t answer. This is the copy kept on this computer; what you save goes once it answers again.",
                            "The storage doesn’t answer. This is the copy kept on this computer; what you save goes once it answers again.",
                        );
                        self.say_and_keep(Tone::Hint, words.into())
                    }
                    _ => self.could_not_open(&c.name, &why(&c.url, e)),
                }
            }
        }
    }

    /// The way there is closed: the person opens it again, and what waited is done.
    fn over(&mut self, url: &str, then: Option<crate::Msg>) {
        if is_one(url) {
            self.storage_over();
            if then.is_some() {
                storage::open(self, then)
            }
        } else {
            self.session_over(url);
            if then.is_some() {
                settings::server::open(self, then)
            }
        }
    }

    /// Gives the document on screen a place in the storage, where it is saved from now on.
    pub(crate) fn save_to_storage(&mut self) {
        let Some(s) = self.storage() else { return storage::open(self, Some(crate::Msg::Do(Command::SaveToStorage))) };
        let i = self.tab;
        if self.tabs[i].path.as_ref().and_then(|p| self.copy_of(p)).is_some_and(|c| c.url == s.url) {
            return self.save(false);
        }
        let name = self.tabs[i].name();
        let to = Bucket::new_id().ok().and_then(|id| Some((self.place_of_copy(&s.url, &id, &name)?, id)));
        let Some((path, id)) = to else { return };
        let now = Copied { path: path.to_string_lossy().into_owned(), url: s.url, id, ..Copied::default() };
        self.own.prefs.set(|p| p.copied.insert(0, now));
        self.write(i, Some(path), false)
    }

    /// The same with a document of the server that was just made for this tab, and has no file yet. `false`
    /// when there is no place for its copy.
    pub(crate) fn save_as_shared(&mut self, i: usize, url: String, id: String) -> bool {
        let Some(path) = self.place_of_copy(&url, &id, &self.tabs[i].name()) else { return false };
        let now = Copied { path: path.to_string_lossy().into_owned(), url, id, ..Copied::default() };
        self.own.prefs.set(|p| p.copied.insert(0, now));
        self.write(i, Some(path), false);
        true
    }

    /// This document was just saved: when it is a copy of the server's, it goes there.
    pub(super) fn saved_shared(&mut self, path: &Path) {
        if self.copy_of(path).is_none() {
            return;
        }
        // Whoever changed something in a room sends its file; the others have the same.
        let room = self.room_at(path).map(|r| r.mine);
        if room == Some(false) {
            return self.change_copied(path, |c| c.waits = false);
        }
        if room.is_none() {
            // Changed without the room since.
            self.files.shared.left.retain(|p| p != path)
        }
        self.change_copied(path, |c| c.waits = true);
        self.files.shared.held.retain(|p| p != path);
        if let Some(g) = &mut self.files.shared.going
            && g.path == path
        {
            (g.again, g.asked) = (true, true);
            return;
        }
        self.send_next(Some(path))
    }
    /// The document of this copy closed, and its room has all of it.
    pub(super) fn left_room(&mut self, path: &Path) {
        if self.copy_of(path).is_some_and(|c| c.waits) && !self.files.shared.left.iter().any(|p| p == path) {
            self.files.shared.left.push(path.into())
        }
    }
    /// What is in this copy came by its room: its file goes over the one of the others, who have the same.
    pub(crate) fn is_of_room(&self, path: &Path) -> bool {
        self.room_at(path).is_some() || self.files.shared.left.iter().any(|p| p == path)
    }
    /// One at a time. `asked`: the person waits for this one.
    fn send_next(&mut self, asked: Option<&Path>) {
        let s = &self.files.shared;
        if s.going.is_some() {
            return;
        }
        // What a room did not get yet goes there first, not over what the others did.
        let held = |p: &str| s.held.iter().any(|h| h == Path::new(p)) || people::room::is_behind(self, Path::new(p));
        let waits: Vec<Copied> = self.own.prefs.copied.iter().filter(|c| c.waits && !held(&c.path)).cloned().collect();
        let of = |c: &&Copied| asked.is_none_or(|a| a == Path::new(&c.path));
        let first = waits.iter().filter(of).chain(&waits).find_map(|c| Some((c, self.there(&c.url)?)));
        if let Some((c, place)) = first {
            let way = if self.is_of_room(Path::new(&c.path)) { Way::Live } else { Way::Careful };
            return self.go(place, c.clone(), way, asked.is_some());
        }
        let Some(c) = waits.iter().find(|c| asked.is_some() && of(c)) else { return };
        let stored = is_one(&c.url);
        if stored && self.has_storage() || !stored && self.server().is_some() {
            self.tell_waits(c, of_it(&c.url, "You are signed in to another server.", "It belongs to another storage than the one set in the settings.").into())
        } else {
            self.over(&c.url, Some(again(&c.path)))
        }
    }
    fn go(&mut self, place: There, c: Copied, way: Way, asked: bool) {
        let (path, url) = (PathBuf::from(&c.path), place.url().to_string());
        if matches!(way, Way::Live) {
            self.room_sends(&path)
        }
        let told = self.apart(move || send(&place, &c, way));
        self.files.shared.going = Some(Going { path, url, again: false, asked, told })
    }
    fn tell_waits(&mut self, c: &Copied, why: String) {
        let words = of_it(&c.url, "“{0}” is saved on this computer, not on the server yet. {1}", "“{0}” is saved on this computer, not in the storage yet. {1}");
        self.files.news = Some(News { tab: 0, words: say(words, &[&name_of(Path::new(&c.path)), &why]), tone: Tone::Hint })
    }

    fn went(&mut self, g: Going, sent: Result<(String, i64), Kept>) {
        match sent {
            Ok((id, saved)) => {
                let new = self.copy_of(&g.path).is_some_and(|c| c.id != id);
                self.change_copied(&g.path, |c| (c.id, c.saved, c.waits) = (id, saved, g.again));
                if !g.again {
                    self.files.shared.left.retain(|p| *p != g.path)
                }
                self.room_sent(&g.path);
                if new {
                    let words = of_it(&g.url, "Your version of “{0}” is a file of its own on the server.", "Your version of “{0}” is a file of its own in the storage.");
                    self.say_and_keep(Tone::Hint, say(words, &[&name_of(&g.path)]));
                }
                home::look_at(self, &g.url);
            }
            Err(k) => {
                self.files.shared.held.push(g.path.clone());
                match k {
                    Kept::Changed | Kept::Gone => self.files.shared.asks = Some(Question { path: g.path.clone(), url: g.url, gone: matches!(k, Kept::Gone) }),
                    Kept::Refused(Refused::Ended) => self.over(&g.url, g.asked.then(|| again(&g.path.to_string_lossy()))),
                    Kept::Refused(e) if g.asked => {
                        let why = match e {
                            Refused::NotAllowed if !is_one(&g.url) => t("You can no longer change this file there.").into(),
                            Refused::Net(_) => of_it(&g.url, "It goes there once the server answers again.", "It goes there once the storage answers again.").into(),
                            e => why(&g.url, e),
                        };
                        if let Some(c) = self.copy_of(&g.path).cloned() {
                            self.tell_waits(&c, why)
                        }
                    }
                    Kept::Refused(_) => {}
                }
            }
        }
        self.send_next(None)
    }

    pub(super) fn shared_woken(&mut self) {
        let mut done = vec![];
        let mut i = 0;
        while i < self.files.shared.coming.len() {
            match self.files.shared.coming[i].told.try_recv() {
                Err(std::sync::mpsc::TryRecvError::Empty) => i += 1,
                told => done.push((self.files.shared.coming.remove(i), told.unwrap_or(Err(Refused::Failed)))),
            }
        }
        for (c, came) in done {
            self.came_shared(c, came)
        }
        self.take_sent(Duration::ZERO);
    }
    fn take_sent(&mut self, most: Duration) {
        use std::sync::mpsc::RecvTimeoutError::{Disconnected, Timeout};
        // A page cannot wait, nor read the clock the way it does.
        let told = |g: &Going| if most.is_zero() { g.told.try_recv().map_err(|e| if matches!(e, std::sync::mpsc::TryRecvError::Empty) { Timeout } else { Disconnected }) } else { g.told.recv_timeout(most) };
        let told = match self.files.shared.going.as_ref().map(told) {
            None | Some(Err(Timeout)) => return,
            // The thread broke.
            Some(told) => told.unwrap_or(Err(Kept::Refused(Refused::Failed))),
        };
        if let Some(g) = self.files.shared.going.take() {
            self.went(g, told)
        }
    }
    /// The window closes: what is on its way gets a moment. The rest goes when the app next opens.
    pub(super) fn finish_shared(&mut self) {
        let until = Instant::now() + LAST;
        while self.files.shared.going.is_some() && Instant::now() < until {
            self.take_sent(until.saturating_duration_since(Instant::now()))
        }
    }

    /// Asks the server and the storage from time to time what others did, while it matters. Gives the seconds until the
    /// next time.
    pub(super) fn tend_shared(&mut self) -> Option<f32> {
        let mut next: Option<Duration> = None;
        for url in [self.server().map(|p| p.url), self.storage().map(|s| s.url)].into_iter().flatten() {
            let mine = |c: &&Copied| c.url == url;
            if !home::shows(self, &url) && !self.own.prefs.copied.iter().filter(mine).any(|c| c.waits || self.tab_at(Path::new(&c.path)).is_some()) {
                continue;
            }
            let since = self.files.shared.looked[usize::from(is_one(&url))].map_or(LOOK, |l| l.elapsed());
            if since >= LOOK {
                home::look_at(self, &url)
            }
            let left = if since >= LOOK { LOOK } else { LOOK - since };
            next = Some(next.map_or(left, |n| n.min(left)))
        }
        next.map(|n| n.as_secs_f32() + 0.001)
    }
    /// The place of this address is being asked.
    pub(crate) fn looked_at(&mut self, url: &str) {
        self.files.shared.looked[usize::from(is_one(url))] = Some(Instant::now())
    }
    /// The place of this address answered with the ids of its documents, each with what stands for its
    /// content: what waits goes, and what others changed comes in.
    pub(crate) fn follow(&mut self, url: &str, all: &[(&str, i64)]) {
        let Some(place) = self.there(url) else { return };
        let asked = self.files.shared.asks.as_ref().map(|q| q.path.clone());
        let own: Vec<PathBuf> = self.own.prefs.copied.iter().filter(|c| c.url == url).map(|c| PathBuf::from(&c.path)).collect();
        self.files.shared.held.retain(|p| Some(p) == asked.as_ref() || !own.contains(p));
        self.send_next(None);
        let behind: Vec<Copied> = self
            .own
            .prefs
            .copied
            .iter()
            .filter(|c| c.url == url && !c.waits && all.iter().any(|(id, now)| *id == c.id && if is_one(url) { *now != c.saved } else { *now > c.saved }))
            // A room says it by itself.
            .filter(|c| self.room_at(Path::new(&c.path)).is_none())
            .filter(|c| self.tab_at(Path::new(&c.path)).is_some_and(|i| self.tabs[i].edit.doc.is_saved() && !self.tabs[i].care.saving))
            .filter(|c| !self.files.shared.coming.iter().any(|o| o.id == c.id))
            .cloned()
            .collect();
        for c in behind {
            let name = name_of(Path::new(&c.path));
            self.bring(place.clone(), c.id.clone(), name, Some(c), true)
        }
    }
}

fn why(url: &str, e: Refused) -> String {
    if is_one(url) { storage::why(e) } else { settings::server::why(e) }
}
/// Sends this copy, once there is a way to go.
fn again(path: &str) -> crate::Msg {
    crate::Msg::Files(super::Msg::Shared(Msg::Send(path.into())))
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Send(p) => {
            k.files.shared.held.retain(|h| *h != p);
            k.send_next(Some(&p))
        }
        Msg::Later => k.files.shared.asks = None,
        Msg::Mine | Msg::Both => {
            let Some(q) = k.files.shared.asks.take() else { return };
            let Some(c) = k.copy_of(&q.path).cloned() else { return };
            let Some(place) = k.there(&c.url) else { return };
            let name = name_of(&q.path);
            let way = match m {
                Msg::Both if q.gone => Way::New(name),
                Msg::Both => Way::New(say(t("{0} copy"), &[&name])),
                _ => Way::Over(t("Before it was replaced")),
            };
            k.files.shared.held.retain(|h| *h != q.path);
            // Another one is on its way: it waits its turn, and asks again.
            if k.files.shared.going.is_some() {
                k.files.shared.asks = Some(q);
                return;
            }
            k.go(place, c, way, true)
        }
    }
}

pub(super) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(q) = &k.files.shared.asks else { return };
    let on = |m: Msg| crate::Msg::Files(super::Msg::Shared(m));
    let name = name_of(&q.path);
    let (title, words) = if q.gone {
        let title = of_it(&q.url, "“{0}” is no longer on the server", "“{0}” is no longer in the storage");
        (say(title, &[&name]), of_it(&q.url, "Someone moved it to the trash or erased it. What you saved is still on this computer.", "Someone erased it. What you saved is still on this computer."))
    } else {
        let server = "What you saved is on this computer, and theirs is on the server. If yours replaces it, theirs stays among the versions of the file.";
        let storage = "What you saved is on this computer, and theirs is in the storage. If yours replaces it, theirs is lost for good.";
        (say(t("Someone else changed “{0}”"), &[&name]), of_it(&q.url, server, storage))
    };
    let mut answers = vec![Press::new(t("Later"), on(Msg::Later)).aside()];
    if q.gone {
        answers.push(Press::new(t("Put mine back there"), on(Msg::Both)).strong());
    } else {
        answers.push(Press::new(t("Replace theirs"), on(Msg::Mine)));
        answers.push(Press::new(t("Keep both"), on(Msg::Both)).strong());
    }
    ui.question("shared", &title, words, on(Msg::Later), |ui| crate::home::asked(k, ui, Some(&q.path)), answers)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_of_the_server_makes_one_of_a_file() {
        for (name, file) in [("Quay", "Quay.kalka"), ("a/b\\c: d", "a-b-c- d.kalka"), ("../..", "-.kalka"), (" . ", "Untitled.kalka"), ("Été 2026", "Été 2026.kalka")] {
            assert_eq!(file_name(name), file)
        }
    }
    #[test]
    fn a_file_shared_to_look_at_is_changed_by_who_made_it_and_administrators() {
        let a = |role: &str| kalka_prefs::Account { id: "me".into(), role: role.into(), ..Default::default() };
        let d = |by: &str, to_look| Document { by: by.into(), to_look, ..Default::default() };
        assert!(may_edit(&a("editor"), &d("you", false)) && may_edit(&a("editor"), &d("me", true)) && may_edit(&a("admin"), &d("you", true)));
        assert!(!may_edit(&a("editor"), &d("you", true)) && !may_edit(&a("viewer"), &d("me", false)))
    }
}
