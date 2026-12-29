// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Documents and the disk: opening, saving by hand or by itself, copies of unsaved work, and what other
//! apps change meanwhile. The disk is only touched by the thread of `desk`.
mod desk;
mod shared;
#[cfg(test)]
mod tests;
mod web;

pub use desk::Files;
pub(crate) use desk::{any_file, figma};
pub(crate) use shared::{There, may_edit};
pub use web::Msg as Web;
pub(crate) use web::{is_asked as is_web_asked, view as web_view};

use crate::cloud::{in_cloud, is_demo};
use crate::bell::{self, Pill, Tone};
use crate::{Kalka, Tab, t};
use desk::{Answer, Desk, Job};
use kalka_canvas::{Camera, Wake};
use kalka_edit::Editor;
use kalka_files::{Copier, Left, NotSaved};
use kalka_sys::{Ask, Dialogs};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Icon, Press, Ui, bx, title, txt};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use kalka_here::Instant;
use std::time::Duration;

#[derive(Clone, Debug)]
pub enum Msg {
    /// The person read the news, or leaves a dialog without a choice.
    Read,
    Leave,
    /// What earlier runs left is for another time.
    LeaveLeft,
    /// Each in a tab.
    Open(Vec<PathBuf>),
    /// Reads the document again, whatever was done to it here.
    Reload,
    CloseAnyway,
    SaveAndClose,
    /// Of what an earlier run left, by its place in the list.
    Restore(usize),
    Discard(usize),
    KeepAfterAll(usize),
    /// A page by its address, or HTML.
    Web(Web),
    /// A document of the server.
    Shared(shared::Msg),
}

/// How long things wait. Tests are less patient.
#[derive(Clone, Copy)]
struct Pace {
    /// A document saves itself this long after its last edit.
    rest: Duration,
    /// A copy of unsaved work is made this long after the last edit, and at most that long after the first.
    quiet: Duration,
    longest: Duration,
}

/// What a window asks the person of one of its tabs.
pub(crate) type Asked = Option<Dialog>;

pub(crate) struct State {
    desk: Desk,
    dialogs: Dialogs,
    asked: Vec<(u64, For)>,
    asks: u64,
    /// Copies of unsaved work are kept.
    rescue: bool,
    left: Vec<(Left, bool)>,
    /// Documents closed without ever being saved, which Home shows.
    pub drafts: Vec<Left>,
    /// Those that were just put away, and when the last was: they are told together.
    put: (Vec<String>, Option<kalka_here::Instant>),
    dialog: Option<Dialog>,
    web: web::Web,
    shared: shared::Shared,
    news: Option<News>,
    /// Documents being read.
    opening: usize,
    /// Those of them an agent works in: nobody is taken there.
    quiet: Vec<PathBuf>,
    /// Those closed that were asked again: they come back on the page they were at.
    back: Vec<Shut>,
    pace: Pace,
}

/// A document whose tab closed.
pub(crate) struct Shut {
    /// Its own place, or its copy among the drafts.
    at: PathBuf,
    draft: bool,
    page: String,
    camera: Camera,
}
impl Shut {
    fn of(t: &Tab, at: PathBuf, draft: bool) -> Shut {
        Shut { at, draft, page: t.edit.doc.pages()[t.edit.page].id.clone(), camera: t.edit.camera }
    }
}

/// The endings of the pictures an AI can look at.
pub(crate) const PICTURES: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];

/// What a file dialog was opened for. Tabs move and close meanwhile: they are known by their number.
#[derive(Clone, Copy, PartialEq, Debug)]
enum For {
    Open,
    /// Pictures for what is asked on Home.
    Attach,
    /// Pictures a drawing starts from.
    Examples,
    /// Rows to fill a list with.
    Data,
    Save(u64),
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Dialog {
    /// A tab to close has unsaved changes.
    Close(u64),
    Revert(u64),
}

struct News {
    tab: u64,
    words: String,
    /// `Asks` has a button that takes the version of the disk.
    tone: Tone,
}

/// How a tab stands with the disk.
pub(crate) struct Care {
    /// The tab's number: no other tab ever has it.
    pub id: u64,
    /// It saves itself.
    pub auto: bool,
    /// Another app changed the document while edits here were unsaved: only the person may replace it.
    pub(crate) held: bool,
    /// The last save by itself did not work.
    pub(crate) failing: bool,
    pub copier: Copier,
    /// An agent opened it, and the person did not ask for it to save itself.
    lent: bool,
    /// The `rev` last seen, when it came, and since when no copy has the edits.
    rev: u64,
    at: Instant,
    since: Option<Instant>,
    /// The `rev` a save by itself last tried, and the one the copy of unsaved work holds.
    tried: u64,
    kept: Option<u64>,
    pub saving: bool,
    watched: bool,
    /// The document as it was when it was asked to be read again.
    reloading: Option<u64>,
    /// Closes once it is saved.
    closing: bool,
    /// It came from the storage, in a format that is not written: it is saved there as a new file.
    stored: bool,
}

impl Care {
    pub fn new() -> Care {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Care { id, auto: false, held: false, failing: false, copier: Copier::default(), lent: false, rev: 0, at: Instant::now(), since: None, tried: 0, kept: None, saving: false, watched: false, reloading: None, closing: false, stored: false }
    }
}

impl State {
    /// What stands over the canvas until it is read, for `bell::under`.
    pub fn said(&self) -> Option<(&str, Option<&'static str>, bool)> {
        self.news.as_ref().map(|n| (n.words.as_str(), (n.tone == Tone::Asks).then(|| t("Reload from disk")), true))
    }
    pub fn new(wake: Wake) -> State {
        let pace = Pace { rest: Duration::from_secs(3), quiet: Duration::from_secs(1), longest: Duration::from_secs(10) };
        State { desk: Desk::new(wake.clone()), dialogs: Dialogs::new(wake), asked: vec![], asks: 0, rescue: false, left: vec![], drafts: vec![], put: Default::default(), dialog: None, web: Default::default(), shared: Default::default(), news: None, opening: 0, quiet: vec![], back: vec![], pace }
    }
    fn ask(&mut self, what: For, a: Ask) {
        self.asks += 1;
        self.asked.push((self.asks, what));
        self.dialogs.ask(self.asks, a)
    }
    /// Keeps copies of unsaved work in this folder from now on, and offers what is there.
    pub fn rescue_in(&mut self, base: PathBuf) {
        self.rescue = true;
        self.shared.keep_in(base.with_file_name("server"));
        self.desk.ask(Job::Rescue(base))
    }
    pub fn asked_here(&mut self) -> &mut Asked {
        &mut self.dialog
    }
    /// A dialog waits for an answer: shortcuts do nothing.
    pub fn is_asking(&self) -> bool {
        self.dialog.is_some() || self.shared.is_asking()
    }
}

impl Kalka {
    fn tab_of(&self, id: u64) -> Option<usize> {
        self.tabs.iter().position(|t| t.care.id == id)
    }

    /// Opens a document, or shows it when it is already open.
    pub fn open(&mut self, path: &Path) {
        // Two ways to write one place are one document.
        let path = std::path::absolute(path).unwrap_or(path.into());
        if let Some(i) = self.tabs.iter().position(|t| t.path.as_deref() == Some(&path)) {
            return self.show_tab(i);
        }
        if let Some(c) = self.copy_of(&path).cloned()
            && let Some(there) = self.there(&c.url)
        {
            // The server may have a newer one. Signed out, there is the copy.
            return self.open_shared(there, c.id, path.file_stem().unwrap_or_default().to_string_lossy().into_owned());
        }
        self.open_here(&path)
    }
    /// The same, for a copy of a document of the server too.
    fn open_here(&mut self, path: &Path) {
        if let Some(i) = self.tabs.iter().position(|t| t.path.as_deref() == Some(path)) {
            return self.show_tab(i);
        }
        self.files.opening += 1;
        self.files.desk.ask(Job::Open(path.into()))
    }
    /// Opens a document for an agent, without changing what is on screen.
    pub(crate) fn open_quietly(&mut self, path: &Path) {
        if self.tabs.iter().any(|t| t.path.as_deref() == Some(path)) || self.files.quiet.iter().any(|p| p == path) {
            return;
        }
        self.files.quiet.push(path.into());
        self.files.opening += 1;
        self.files.desk.ask(Job::Open(path.into()))
    }
    /// A new document for an agent, at a place where there is none.
    pub(crate) fn new_quietly(&mut self, path: PathBuf) -> std::sync::Weak<Files> {
        let i = self.add_quietly(Tab::new(kalka_files::blank(), None));
        self.tabs[i].care.auto = true;
        self.write(i, Some(path), false);
        Arc::downgrade(&self.tabs[i].files)
    }
    pub(crate) fn add_quietly(&mut self, mut tab: Tab) -> usize {
        tab.window = self.window();
        // The first tab does not take the place of Home.
        if self.is_home() {
            self.home.stay()
        }
        self.tabs.push(tab);
        self.tabs.len() - 1
    }
    /// The agent is done: its work is on the disk, whatever the person does next.
    pub(crate) fn keep_quiet_work(&mut self, i: usize) {
        let care = &mut self.tabs[i].care;
        if !care.auto && !care.lent {
            return;
        }
        if std::mem::take(&mut care.lent) {
            care.auto = false
        }
        let t = &self.tabs[i];
        if t.path.is_some() && !t.care.saving && !t.care.held && !t.edit.doc.is_saved() {
            self.write(i, None, false)
        }
    }
    /// Whether documents are still being read.
    pub fn is_opening(&self) -> bool {
        self.files.opening > 0
    }
    /// Whether documents are still being written.
    pub fn is_saving(&self) -> bool {
        self.tabs.iter().any(|t| t.care.saving)
    }
    pub(crate) fn ask_open(&mut self, folder: bool) {
        let kinds = if folder { vec![] } else { vec![(t("Documents").into(), desk::KINDS.iter().map(|k| k.to_string()).collect())] };
        self.files.ask(For::Open, Ask { title: if folder { t("Open a folder") } else { t("Open a document") }.into(), folder, kinds, many: true, ..Ask::default() })
    }
    pub(crate) fn ask_design(&mut self) {
        self.files.ask(For::Open, Ask { title: t("Import a Claude Design project").into(), kinds: vec![(t("Claude Design export (.zip)").into(), vec!["zip".into()])], ..Ask::default() })
    }
    pub(crate) fn ask_pictures(&mut self) {
        let kinds = vec![(t("Pictures").into(), PICTURES.iter().map(|k| k.to_string()).collect())];
        self.files.ask(For::Attach, Ask { title: t("Add pictures").into(), kinds, many: true, ..Ask::default() })
    }
    pub(crate) fn ask_examples(&mut self) {
        let kinds = vec![(t("Pictures").into(), ["png", "jpg", "jpeg", "webp", "gif"].map(String::from).to_vec())];
        self.files.ask(For::Examples, Ask { title: t("Example images").into(), kinds, many: true, ..Ask::default() })
    }
    pub(crate) fn ask_data(&mut self) {
        let kinds = vec![(t("Data").into(), ["csv", "tsv", "json", "txt"].map(String::from).to_vec())];
        self.files.ask(For::Data, Ask { title: t("Open a file of data").into(), kinds, ..Ask::default() })
    }
    pub(crate) fn save(&mut self, elsewhere: bool) {
        let i = self.tab;
        if !elsewhere && in_cloud() && !self.is_there(i) {
            return self.to_workspace(i);
        }
        if !elsewhere && self.tabs[i].path.is_none() && self.tabs[i].care.stored {
            return self.save_to_storage();
        }
        if elsewhere || self.tabs[i].path.is_none() {
            let name = format!("{}.kalka", self.tabs[i].name());
            let ask = Ask { title: t("Save as a .kalka file, a Figma .fig file, or as a folder without either").into(), save_as: Some(name), ..Ask::default() };
            return self.files.ask(For::Save(self.tabs[i].care.id), ask);
        }
        if is_demo() {
            // The file is that of the person, whom the page can only give another: each save is one.
            let to = PathBuf::from(kalka_here::GIVEN).join(self.tabs[i].path.as_deref().map(file_name).unwrap_or_default());
            return self.write(i, Some(to), true);
        }
        // Once told that another app changed it, saving again replaces that version.
        let force = self.tabs[i].care.held;
        self.write(i, None, force)
    }
    /// Writes the document of a tab where it is, for an agent.
    pub(crate) fn save_at(&mut self, i: usize) {
        self.write(i, None, false)
    }
    /// The document on screen once more, in a tab of its own that is saved nowhere yet.
    pub(crate) fn duplicate_file(&mut self) {
        let t = self.now_mut();
        t.edit.stop();
        let mut doc = t.edit.doc.apart();
        doc.name = say("{0} copy", &[&t.name()]);
        doc.mark_unsaved();
        let files = Files::new(t.files.place(), t.files.added());
        let (page, camera) = (t.edit.page, t.edit.camera);
        let mut new = Tab::new(doc, None);
        new.files = std::sync::Arc::new(files);
        (new.edit.page, new.edit.camera) = (page, camera);
        self.add(new)
    }
    /// Asks where, with a name that makes a folder.
    pub(crate) fn save_as_folder(&mut self) {
        let ask = Ask { title: t("Save as a folder").into(), save_as: Some(self.now().name()), ..Ask::default() };
        self.files.ask(For::Save(self.now().care.id), ask)
    }
    /// The document on screen as a save would take it, for another thread.
    pub(crate) fn copy_now(&mut self) -> kalka_files::Copy {
        let t = self.now_mut();
        t.care.copier.copy(&t.edit.doc)
    }
    fn write(&mut self, i: usize, to: Option<PathBuf>, force: bool) {
        let Tab { edit, care, files, .. } = &mut self.tabs[i];
        edit.stop();
        care.tried = edit.doc.rev();
        care.saving = true;
        let copy = care.copier.copy(&edit.doc);
        // What is done from here on is not in the file; `saved` takes it back when the save fails.
        edit.doc.mark_saved();
        self.files.desk.ask(Job::Save { tab: care.id, files: files.clone(), copy, to, force })
    }
    /// A copy for Figma: the document stays where it is.
    fn write_figma(&mut self, i: usize, to: PathBuf) {
        let name = self.tabs[i].name();
        let Tab { edit, care, files, .. } = &mut self.tabs[i];
        edit.stop();
        let (tab, rev, files, copy) = (care.id, edit.doc.rev(), files.clone(), care.copier.copy(&edit.doc));
        self.files.news = Some(News { tab, words: say(t("Writing “{0}” for Figma…"), &[&file_name(&to)]), tone: Tone::Hint });
        self.files.desk.aside(move || {
            let done = desk::figma(&name, &files, &copy, &to);
            desk::Answer::Figma { tab, rev, to, done }
        })
    }
    fn figma_written(&mut self, id: u64, rev: u64, to: &Path, done: Result<(), kalka_files::Bad>) {
        let Some(i) = self.tab_of(id) else { return };
        let closing = std::mem::take(&mut self.tabs[i].care.closing);
        let file = file_name(to);
        let words = match done {
            Ok(()) => {
                let tab = &mut self.tabs[i];
                // The file has Kalka's own pages too: a document that is nowhere else loses nothing by closing.
                if tab.path.is_none() && tab.edit.doc.rev() == rev {
                    tab.edit.doc.mark_saved();
                    if closing {
                        return self.drop_tab(i);
                    }
                }
                self.files.news = None;
                return self.say_and_keep(Tone::Done, say(t("“{0}” is ready for Figma."), &[&file]));
            }
            Err(e) => {
                self.log("Files", "A .fig could not be written", "", true);
                say(t("Could not write “{0}”: {1}"), &[&file, &crate::words::why(&e.0)])
            }
        };
        self.files.news = Some(News { tab: id, words, tone: Tone::Wrong })
    }
    fn saved(&mut self, id: u64, to: Result<PathBuf, NotSaved>) {
        let Some(i) = self.tab_of(id) else { return };
        let tab = &mut self.tabs[i];
        tab.care.saving = false;
        let closing = std::mem::take(&mut tab.care.closing);
        match to {
            // A copy handed to the person: the document stays in the workspace.
            Ok(path) if in_cloud() && path.starts_with(kalka_here::GIVEN) => tab.edit.doc.mark_unsaved(),
            Ok(path) => {
                if tab.path.as_ref() != Some(&path) {
                    if let (true, Some(p)) = (kalka_here::BROWSER, &tab.path) {
                        // It is the same document, which only went to what the page gives.
                        let p = p.to_string_lossy();
                        self.own.prefs.set(|s| s.recent.retain(|r| r.path != p))
                    }
                    self.own.prefs.opened(&path.to_string_lossy(), crate::state::now())
                }
                tab.path = Some(path.clone());
                (tab.care.held, tab.care.failing) = (false, false);
                self.watch(i);
                if self.files.news.as_ref().is_some_and(|n| n.tab == id) {
                    self.files.news = None
                }
                // While its room is there to say how it goes.
                self.saved_shared(&path);
                if closing && self.tabs[i].edit.doc.is_saved() {
                    self.drop_tab(i)
                }
            }
            Err(e) => {
                tab.edit.doc.mark_unsaved();
                match e {
                    NotSaved::Changed => self.tell_changed(i),
                    NotSaved::Bad(e) => {
                        self.log("Files", "A document could not be saved", "", true);
                        // Said once, not at every try.
                        if !std::mem::replace(&mut self.tabs[i].care.failing, true) || !self.tabs[i].care.auto {
                            let words = say(t("Could not save “{0}”: {1}. Your latest changes are not in the file yet."), &[&self.tabs[i].name(), crate::words::why(&e.0).trim_end_matches(['.', '。'])]);
                            self.files.news = Some(News { tab: id, words, tone: Tone::Wrong })
                        }
                    }
                }
            }
        }
    }

    /// Another app wrote the document.
    fn changed_outside(&mut self, id: u64) {
        let Some(i) = self.tab_of(id) else { return };
        // Our own save may still be on its way: if it came first, it says so itself.
        if self.tabs[i].care.saving {
            return;
        }
        if self.tabs[i].edit.doc.is_saved() { self.reload(i) } else { self.tell_changed(i) }
    }
    fn tell_changed(&mut self, i: usize) {
        self.tabs[i].care.held = true;
        let words = say(t("“{0}” was changed by another app. Your unsaved edits are kept; saving replaces that version."), &[&self.tabs[i].name()]);
        self.files.news = Some(News { tab: self.tabs[i].care.id, words, tone: Tone::Asks })
    }
    /// Does this in turn with the saves, then wakes the window to read what came of it.
    pub(crate) fn beside_saves<T: Send + 'static>(&self, f: impl FnOnce() -> T + Send + 'static) -> std::sync::mpsc::Receiver<T> {
        let (tell, told) = std::sync::mpsc::channel();
        let wake = self.waker();
        self.files.desk.ask(Job::Do(Box::new(move || {
            let _ = tell.send(f());
            wake()
        })));
        told
    }
    /// A save of this tab is on its way.
    pub(crate) fn is_writing(&self, i: usize) -> bool {
        self.tabs[i].care.saving
    }
    pub(crate) fn reload(&mut self, i: usize) {
        let t = &mut self.tabs[i];
        let Some(path) = t.path.clone() else { return };
        t.care.reloading = Some(t.edit.doc.rev());
        self.files.desk.ask(Job::Reload { tab: t.care.id, path })
    }
    fn reloaded(&mut self, id: u64, read: desk::Read) {
        let Some(i) = self.tab_of(id) else { return };
        let rev = self.tabs[i].care.reloading.take();
        let desk::Opened { doc, folder, added, copier, .. } = match read {
            Ok(r) => *r,
            Err(e) => return self.could_not_open(&self.tabs[i].name(), &e.0),
        };
        if rev != Some(self.tabs[i].edit.doc.rev()) {
            // Edited while it was read.
            return self.tell_changed(i);
        }
        self.replace_doc(i, doc);
        let old = &mut self.tabs[i];
        old.files = Arc::new(Files::new(Some(folder), added));
        old.care = Care { id, auto: old.care.auto, kept: old.care.kept, copier, ..Care::new() };
        self.watch(i);
        self.files.news = self.files.news.take().filter(|n| n.tab != id)
    }
    /// Another state of the document takes its place in the tab.
    pub(crate) fn replace_doc(&mut self, i: usize, mut doc: kalka_doc::Doc) {
        let old = &mut self.tabs[i];
        // On the same page, at the same place, with the same layers chosen.
        let e = &old.edit;
        let page = e.doc.pages().get(e.page).and_then(|p| doc.pages().iter().position(|q| q.id == p.id));
        let picked: Vec<String> = e.picked().iter().map(|k| e.doc.attr(*k, kalka_doc::name::KALKA_ID).to_string()).collect();
        let picked: Vec<_> = picked.iter().filter_map(|k| doc.by_kalka_id(k)).collect();
        kalka_jsx::watch(&mut doc);
        let mut edit = Editor::new(doc);
        if let Some(p) = page {
            edit.go_to_page(p);
            edit.camera = old.edit.camera;
            edit.pick(picked)
        }
        self.stage.gone.extend(old.panes.follow(&old.edit.doc, &edit.doc));
        old.edit = edit;
        old.left = Default::default();
        self.stage.gone.extend(old.canvas.take())
    }
    fn could_not_open(&mut self, name: &str, why: &str) {
        self.log("Files", "A document could not be opened", "", true);
        self.files.news = Some(News { tab: 0, words: say(t("Could not open “{0}”: {1}"), &[name, &crate::words::why(why)]), tone: Tone::Wrong })
    }
    fn watch(&mut self, i: usize) {
        if std::mem::replace(&mut self.tabs[i].care.watched, true) {
            return;
        }
        self.files.desk.ask(Job::Watch(self.tabs[i].care.id, Arc::downgrade(&self.tabs[i].files)))
    }

    /// Puts a document that was read in a tab; an untouched new one gives its place.
    fn opened(&mut self, name: String, read: desk::Read) {
        let desk::Opened { doc, folder, added, copier, told } = match read {
            Ok(r) => *r,
            Err(e) => return self.could_not_open(&name, &e.0),
        };
        let mut tab = Tab::new(doc, Some(folder));
        tab.care.copier = copier;
        if let Some(p) = &tab.path {
            self.own.prefs.opened(&p.to_string_lossy(), crate::state::now())
        }
        if !added.is_empty() {
            tab.files = Arc::new(Files::new(tab.files.folder.write().ok().and_then(|mut f| f.take()), added))
        }
        let here: Vec<usize> = self.here().take(2).collect();
        if let [i] = here[..]
            && !crate::agent::has_talks(self, i)
            && let only = &mut self.tabs[i]
            && only.path.is_none()
            && only.site.is_none()
            && only.edit.doc.is_saved()
            && !only.edit.doc.can_undo()
            && !only.edit.doc.can_redo()
        {
            self.stage.gone.extend(only.canvases());
            self.tabs.remove(i);
        }
        self.add(tab);
        self.watch(self.tab);
        let mut all = vec![];
        let missing = match told {
            Some(desk::Told::Design(d)) => {
                all.push(say(t("Imported the Claude Design project, artboards: {0}."), &[&d.artboards.to_string()]));
                if !d.still.is_empty() {
                    all.push(say(t("The scripts of {0} did not run, so they show their usual content."), &[&d.still.join(", ")]))
                }
                d.missing
            }
            Some(desk::Told::Paper { left, missing }) => {
                if left > 0 {
                    all.push(say(t("Artboards that Paper did not give: {0}."), &[&left.to_string()]))
                }
                missing
            }
            None => 0,
        };
        if missing > 0 {
            all.push(say(t("Images or fonts that did not come: {0}."), &[&missing.to_string()]))
        }
        if !all.is_empty() {
            self.say_and_keep(Tone::Done, all.join(" "))
        }
    }

    fn opened_quietly(&mut self, path: &Path, read: desk::Read) {
        let Ok(r) = read else { return crate::agent::daily::not_opened(self, path) };
        // The person may have opened it meanwhile.
        if self.tabs.iter().any(|t| t.path.as_deref() == Some(path)) {
            return;
        }
        let desk::Opened { doc, folder, added, copier, .. } = *r;
        let mut tab = Tab::new(doc, Some(folder));
        // What is not written back where it came from is not for them.
        if tab.path.as_deref() != Some(path) {
            return crate::agent::daily::not_opened(self, path);
        }
        if !added.is_empty() {
            tab.files = Arc::new(Files::new(tab.files.folder.write().ok().and_then(|mut f| f.take()), added))
        }
        (tab.care.copier, tab.care.auto, tab.care.lent) = (copier, true, true);
        let i = self.add_quietly(tab);
        self.watch(i)
    }

    // ---- closing

    /// Closes a tab, after asking when it would lose something.
    pub(crate) fn close_tab(&mut self, i: usize, cx: &mut Cx) {
        let t = &mut self.tabs[i];
        t.edit.stop();
        if t.site.is_some() && !crate::build::is_unsent(t) {
            self.drop_tab(i)
        } else if t.site.is_some() {
            self.show_tab(i);
            self.asks(Dialog::Close(self.tabs[i].care.id), i);
            cx.blur()
        } else if t.edit.doc.is_saved() && !t.care.saving {
            // What was said about a document that has no place would go with it.
            if self.is_draft(i) && crate::agent::has_talks(self, i) { self.put_away(i) } else { self.drop_tab(i) }
        } else if t.care.saving || t.care.saves_itself(t.path.is_some()) {
            t.care.closing = true;
            if !t.care.saving {
                self.write(i, None, false)
            }
        } else if self.is_draft(i) {
            self.put_away(i)
        } else {
            self.show_tab(i);
            self.asks(Dialog::Close(self.tabs[i].care.id), i);
            cx.blur()
        }
    }
    /// It was never saved, and is kept on Home when it closes. Not when the person turned the copies off.
    fn is_draft(&self, i: usize) -> bool {
        self.files.rescue && self.own.prefs.keep_unsaved && self.tabs[i].path.is_none()
    }
    fn put_away(&mut self, i: usize) {
        let (name, talks) = (self.tabs[i].name(), crate::agent::talks(self, i));
        let Tab { edit, care, files, .. } = &mut self.tabs[i];
        let copy = care.copier.copy(&edit.doc);
        self.files.desk.ask(Job::PutAway { tab: care.id, rev: edit.doc.rev(), name, files: files.clone(), copy, talks })
    }
    /// The tab stays until its draft is written, and when it was edited meanwhile.
    fn was_put_away(&mut self, id: u64, rev: u64, done: Option<PathBuf>) {
        let Some(i) = self.tab_of(id) else { return };
        let Some(copy) = done else {
            self.show_tab(i);
            return self.asks(Dialog::Close(id), i);
        };
        if self.tabs[i].edit.doc.rev() == rev {
            let (names, last) = &mut self.files.put;
            if last.is_none_or(|l| l.elapsed() > Duration::from_secs(4)) {
                names.clear()
            }
            names.push(self.tabs[i].name());
            *last = Some(kalka_here::Instant::now());
            let words = match &names[..] {
                [one] => say(t("“{0}” is kept on Home, as a draft."), &[one]),
                all => say(t("Kept on Home, as drafts: {0}."), &[&all.join(", ")]),
            };
            self.say_so(Tone::Done, words);
            let shut = Shut::of(&self.tabs[i], copy, true);
            self.drop_tab(i);
            self.shut.push(shut)
        }
    }
    /// Looks again for drafts: another window may have made some.
    pub(crate) fn look_for_drafts(&self) {
        if self.files.rescue {
            self.files.desk.ask(Job::Drafts)
        }
    }
    /// How many documents were closed without ever being saved.
    pub fn drafts(&self) -> usize {
        self.files.drafts.len()
    }
    pub(crate) fn open_draft(&mut self, copy: &Path) {
        if let Some(i) = self.files.drafts.iter().position(|l| l.copy == copy) {
            let l = self.files.drafts.remove(i);
            self.files.desk.ask(Job::OpenDraft(l))
        }
    }
    pub(crate) fn copy_draft(&mut self, copy: &Path) {
        if let Some(l) = self.files.drafts.iter().find(|l| l.copy == copy) {
            self.files.desk.ask(Job::CopyDraft(l.clone(), say(t("{0} copy"), &[&l.name])))
        }
    }
    pub(crate) fn discard(&self, l: Left) {
        self.files.desk.ask(Job::Discard(l))
    }
    /// Opens the last document that was closed, on the page it was at.
    pub(crate) fn reopen(&mut self) {
        while let Some(s) = self.shut.pop() {
            if !s.draft {
                self.open(&s.at);
                if !self.is_opening() {
                    return;
                }
            } else if self.files.drafts.iter().any(|l| l.copy == s.at) {
                self.open_draft(&s.at)
            } else {
                // The draft was opened or thrown away on Home.
                continue;
            }
            self.files.back.push(s);
            return;
        }
    }
    /// The tab that just came is one asked by `reopen`: it shows what it did when it closed.
    fn shows_again(&mut self, is: impl Fn(&Shut) -> bool) {
        let Some(s) = self.files.back.iter().position(is).map(|i| self.files.back.remove(i)) else { return };
        let t = self.now_mut();
        if let Some(p) = t.edit.doc.pages().iter().position(|p| p.id == s.page) {
            t.show_page(p);
            t.edit.camera = s.camera;
            t.placed = Some(Camera { zoom: 0.0, ..s.camera })
        }
    }
    pub(crate) fn drop_tab(&mut self, i: usize) {
        let w = self.tabs[i].window;
        if w != self.window() {
            return self.in_window(w, |k| k.drop_tab(i));
        }
        crate::agent::leave(self, i);
        self.give_way(i);
        let mut t = self.tabs.remove(i);
        self.stage.gone.extend(t.canvases());
        if let Some(r) = t.room.take()
            && r.close(&t.files, &t.edit.doc, t.path.as_deref(), None)
            && let Some(p) = &t.path
        {
            self.left_room(p)
        }
        if let Some(p) = &t.path {
            self.shut.push(Shut::of(&t, p.clone(), false))
        }
        if t.care.kept.is_some() {
            self.files.desk.ask(Job::Forget(t.care.id))
        }
        // The copy it was brought back from has had its time.
        if let Some(l) = t.from.take() {
            self.files.desk.ask(Job::Discard(l))
        }
        self.files.news = self.files.news.take().filter(|n| n.tab != t.care.id);
        if self.tab > i || self.tab == self.tabs.len() {
            self.tab = self.tab.saturating_sub(1)
        }
        if self.here().next().is_none() && !self.leave_window() {
            self.go_home()
        }
    }

    /// The window closes: what saves itself is saved, what has no place becomes a draft, and copies are kept
    /// of the rest, which the app offers when it next opens. `false` when something would be lost.
    pub(crate) fn finish(&mut self) -> bool {
        self.empty_bin();
        for i in 0..self.tabs.len() {
            let t = &mut self.tabs[i];
            t.edit.stop();
            if t.site.is_none() && !t.edit.doc.is_saved() && t.care.saves_itself(t.path.is_some()) {
                self.write(i, None, false)
            }
        }
        for a in self.files.desk.finish() {
            self.take(a)
        }
        self.drop_left();
        for i in 0..self.tabs.len() {
            let said = || self.is_draft(i) && crate::agent::has_talks(self, i);
            if self.tabs[i].site.is_some() || self.tabs[i].edit.doc.is_saved() && !said() {
            } else if self.is_draft(i) {
                self.put_away(i)
            } else if self.tabs[i].care.kept != Some(self.tabs[i].edit.doc.rev()) {
                self.keep(i)
            }
        }
        for a in self.files.desk.finish() {
            self.take(a)
        }
        self.finish_shared();
        crate::people::room::finish(self);
        let lost = self.tabs.iter().position(|t| if t.site.is_some() { crate::build::is_unsent(t) } else { !t.edit.doc.is_saved() && t.care.kept != Some(t.edit.doc.rev()) });
        if let Some(i) = lost {
            self.show_tab(i);
            self.asks(Dialog::Close(self.tabs[i].care.id), i)
        }
        lost.is_none()
    }

    // ---- by itself

    fn keep(&mut self, i: usize) {
        let (name, talks) = (self.tabs[i].name(), self.tabs[i].path.is_none().then(|| crate::agent::talks(self, i)).flatten());
        let Tab { edit, care, files, .. } = &mut self.tabs[i];
        care.kept = Some(edit.doc.rev());
        care.since = None;
        let copy = care.copier.copy(&edit.doc);
        self.files.desk.ask(Job::Keep { tab: care.id, name, files: files.clone(), copy, talks })
    }

    /// Saves and copies what is due. Gives the seconds until something else is.
    pub(crate) fn tend_files(&mut self) -> Option<f32> {
        let now = Instant::now();
        let pace = self.files.pace;
        let mut next: Option<Instant> = self.tend_shared().map(|s| now + Duration::from_secs_f32(s));
        for i in 0..self.tabs.len() {
            let there = !in_cloud() || self.is_there(i);
            let t = &mut self.tabs[i];
            let (doc, care) = (&t.edit.doc, &mut t.care);
            // What was done to a site goes to the site, never to a file.
            if care.saving || t.site.is_some() {
                continue;
            }
            if doc.is_saved() {
                care.since = None;
                if care.kept.take().is_some() {
                    self.files.desk.ask(Job::Forget(care.id))
                }
                continue;
            }
            if care.rev != doc.rev() {
                (care.rev, care.at) = (doc.rev(), now)
            }
            let mut wait = |due: Instant| {
                // In the middle of a gesture, just after it.
                let due = if doc.is_editing() { due.max(now + pace.quiet / 4) } else { due };
                if due > now {
                    next = Some(next.map_or(due, |n| n.min(due)))
                }
                due <= now
            };
            if care.saves_itself(t.path.is_some() && there) {
                if care.tried != doc.rev() && wait(care.at + pace.rest) {
                    self.write(i, None, false)
                }
            } else if !self.own.prefs.keep_unsaved {
                // The person turned the copies off: none stays.
                if care.kept.take().is_some() {
                    self.files.desk.ask(Job::Forget(care.id))
                }
            } else if self.files.rescue && care.kept != Some(doc.rev()) {
                let since = *care.since.get_or_insert(now);
                if wait((care.at + pace.quiet).min(since + pace.longest)) {
                    self.keep(i)
                }
            }
        }
        next.map(|n| n.saturating_duration_since(now).as_secs_f32() + 0.001)
    }

    /// Takes what other threads answered.
    pub(crate) fn files_woken(&mut self) {
        for (n, paths) in self.files.dialogs.answers() {
            let Some(k) = self.files.asked.iter().position(|a| a.0 == n) else { continue };
            match self.files.asked.remove(k).1 {
                For::Attach => crate::home::attach(self, paths),
                For::Examples => crate::draw::examples::add(self, paths),
                For::Data => {
                    if let Some(p) = paths.into_iter().next() {
                        crate::fill::file(self, p)
                    }
                }
                For::Open => paths.iter().for_each(|p| self.open(p)),
                For::Save(id) => {
                    if let (Some(i), Some(p)) = (self.tab_of(id), paths.first()) {
                        if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("fig")) {
                            self.write_figma(i, p.clone());
                            continue;
                        }
                        // A place already open here is the same document: saving over it needs no more care.
                        self.write(i, Some(p.clone()), true)
                    } else if let Some(i) = self.tab_of(id) {
                        self.tabs[i].care.closing = false
                    }
                }
            }
        }
        for a in self.files.desk.answers() {
            self.take(a)
        }
        self.shared_woken()
    }
    fn take(&mut self, a: Answer) {
        match a {
            Answer::Opened(p, read) => {
                self.files.opening -= 1;
                if let Some(i) = self.files.quiet.iter().position(|q| *q == p) {
                    self.files.quiet.remove(i);
                    return self.opened_quietly(&p, read);
                }
                if read.is_err() && !kalka_here::exists(&p) {
                    // Home does not offer again what is gone.
                    self.own.prefs.set(|s| s.recent.retain(|r| std::path::Path::new(&r.path) != p))
                }
                if read.is_err() && kalka_here::is_file(&p.join("package.json")) && !kalka_here::exists(&p.join("project.json")) {
                    return self.open_site_folder(&p);
                }
                (self.came)(read.is_ok());
                self.opened(p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), read);
                if !self.tabs.is_empty() && self.now().path.as_ref() == Some(&p) {
                    self.shows_again(|s| !s.draft && s.at == p)
                }
                self.files.back.retain(|s| s.draft || s.at != p)
            }
            Answer::Saved { tab, to } => self.saved(tab, to),
            Answer::Figma { tab, rev, to, done } => self.figma_written(tab, rev, &to, done),
            Answer::Changed(tab) => self.changed_outside(tab),
            Answer::Reloaded(tab, read) => self.reloaded(tab, read),
            Answer::Kept(tab, true) => {
                // Without its own copy, the one it was brought back from is still needed.
                if let Some(i) = self.tab_of(tab)
                    && let Some(l) = self.tabs[i].from.take()
                {
                    self.files.desk.ask(Job::Discard(l))
                }
            }
            Answer::Kept(tab, false) => {
                if let Some(i) = self.tab_of(tab) {
                    // Asked again at the next change.
                    self.tabs[i].care.kept = None;
                    self.tabs[i].care.since = None
                }
            }
            Answer::Left(l) => {
                self.files.left = l.into_iter().map(|l| (l, false)).collect();
                // Home shows them. Elsewhere, the person is told where they are.
                if self.is_home() {
                    self.home.see_home()
                } else {
                    self.notice = Some(t("Kalka found unsaved work. It is on Home.").into())
                }
            }
            Answer::Restored(l, read) => {
                if read.is_err() {
                    self.files.news = Some(News { tab: 0, words: t("This document couldn’t be brought back.").into(), tone: Tone::Wrong });
                    self.files.left.push((l, false));
                    return;
                }
                self.opened(l.name.clone(), read);
                // It was moved to be this window's own, under a name that ends as before.
                let is = |s: &Shut| s.draft && s.at.file_name().zip(l.copy.file_name()).is_some_and(|(a, b)| b.to_string_lossy().ends_with(&*a.to_string_lossy()));
                self.shows_again(is);
                if l.path.is_none() && let Some(talks) = kalka_files::Rescue::talks(&l) {
                    crate::agent::bring_talks(self, self.tab, &talks)
                }
                self.now_mut().from = Some(l);
            }
            Answer::PutAway { tab, rev, done } => self.was_put_away(tab, rev, done),
            Answer::Drafts(all) => {
                self.files.drafts = all;
                if self.is_home() {
                    self.fill_shelf()
                }
            }
            Answer::Came(n, read) => self.came(n, read),
            Answer::Done => {}
        }
    }
    /// A question about this tab, whose picture comes with it.
    fn asks(&mut self, d: Dialog, tab: usize) {
        self.files.dialog = Some(d);
        if let Some(p) = self.tabs.get(tab).and_then(|t| t.path.clone()) {
            self.picture_of(p)
        }
    }
    /// Those that were discarded go for good: the person went on with something else. What was not decided is offered
    /// again next time.
    pub(crate) fn drop_left(&mut self) {
        let (gone, stay) = std::mem::take(&mut self.files.left).into_iter().partition(|l| l.1);
        self.files.left = stay;
        for (l, _) in gone {
            self.files.desk.ask(Job::Discard(l))
        }
    }
}

impl Care {
    /// Its edits reach its file without anyone asking.
    fn saves_itself(&self, somewhere: bool) -> bool {
        !is_demo() && (self.auto || in_cloud()) && somewhere && !self.held && !self.failing
    }
}

fn file_name(p: &Path) -> String {
    p.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// Words with what goes in their `{0}`, `{1}`.
fn say(words: &str, with: &[&str]) -> String {
    let mut out = String::new();
    let mut rest = words;
    while let Some(i) = rest.find('{') {
        out.push_str(&rest[..i]);
        let n = rest[i + 1..].split('}').next().and_then(|n| n.parse::<usize>().ok()).and_then(|n| with.get(n));
        match n {
            Some(w) => {
                out.push_str(w);
                rest = &rest[i + 3..]
            }
            None => {
                out.push('{');
                rest = &rest[i + 1..]
            }
        }
    }
    out + rest
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        // What is typed there keeps the keyboard.
        Msg::Web(m) => return web::update(k, m, cx),
        Msg::Open(all) => all.iter().for_each(|p| k.open(p)),
        Msg::Shared(m) => return shared::update(k, m),
        Msg::Read => k.files.news = None,
        Msg::Leave => (k.files.dialog, k.closes) = (None, vec![]),
        Msg::LeaveLeft => {
            k.drop_left();
            k.files.left.clear()
        }
        Msg::Reload => {
            let of = k.files.news.take().map(|n| n.tab).or(match k.files.dialog {
                Some(Dialog::Revert(id)) => Some(id),
                _ => None,
            });
            k.files.dialog = None;
            if let Some(i) = of.and_then(|id| k.tab_of(id)) {
                k.tabs[i].edit.stop();
                k.reload(i)
            }
        }
        Msg::CloseAnyway | Msg::SaveAndClose => {
            let Some(Dialog::Close(id)) = k.files.dialog.take() else { return };
            let Some(i) = k.tab_of(id) else { return };
            if matches!(m, Msg::CloseAnyway) {
                return k.drop_tab(i);
            }
            k.show_tab(i);
            if k.tabs[i].site.is_some() {
                k.closes.clear();
                return crate::build::update(k, crate::build::Msg::Review(true));
            }
            k.tabs[i].care.closing = true;
            k.save(false)
        }
        Msg::Restore(i) if i < k.files.left.len() => {
            let (l, _) = k.files.left.remove(i);
            k.files.desk.ask(Job::Restore(l))
        }
        Msg::Discard(i) | Msg::KeepAfterAll(i) => {
            if let Some(l) = k.files.left.get_mut(i) {
                l.1 = matches!(m, Msg::Discard(_))
            }
        }
        Msg::Restore(_) => {}
    }
    cx.blur()
}

/// Asks before the edits since the last save go away.
pub(crate) fn ask_revert(k: &mut Kalka) {
    k.asks(Dialog::Revert(k.now().care.id), k.tab)
}

// ---- on screen

/// `820 KB`, `1.2 MB`: a decimal only where it says something.
fn size_words(bytes: u64) -> String {
    let (mut n, mut unit) = (bytes as f64 / 1024.0, "KB");
    for u in ["MB", "GB"] {
        if n >= 1024.0 {
            (n, unit) = (n / 1024.0, u)
        }
    }
    if unit != "KB" && n < 10.0 { format!("{n:.1} {unit}") } else { format!("{} {unit}", n.ceil()) }
}

fn m(m: Msg) -> crate::Msg {
    crate::Msg::Files(m)
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    news(k, ui);
    shared::view(k, ui);
    let name = |id: u64| k.tab_of(id).map(|i| k.tabs[i].name()).unwrap_or_default();
    match k.files.dialog {
        None => {}
        Some(Dialog::Close(id)) => {
            if k.tab_of(id).is_some_and(|i| k.tabs[i].site.is_some()) {
                let answers = vec![Press::new(t("Close without sending"), m(Msg::CloseAnyway)).aside(), Press::new(t("Review them"), m(Msg::SaveAndClose)).strong()];
                return ui.question("ask", &say(t("Close {0}?"), &[&name(id)]), t("What you changed was not sent to the site, and will be lost."), m(Msg::Leave), |ui| folder(k, ui, id), answers);
            }
            let answers = vec![
                Press::new(t("Close without saving"), m(Msg::CloseAnyway)).aside(),
                Press::new(t("Save"), m(Msg::SaveAndClose)).strong(),
            ];
            ui.question("ask", &say(t("Close {0}?"), &[&name(id)]), t("Its last changes are not saved."), m(Msg::Leave), |ui| folder(k, ui, id), answers)
        }
        Some(Dialog::Revert(id)) => {
            let answers = vec![Press::new(t("Cancel"), m(Msg::Leave)), Press::new(t("Revert to saved"), m(Msg::Reload)).danger()];
            ui.question("ask", &say(t("Revert {0}?"), &[&name(id)]), t("Every change since the last save is lost."), m(Msg::Leave), |ui| folder(k, ui, id), answers)
        }
    }
}

/// What earlier runs left, on Home until the person says what becomes of it.
pub(crate) fn left(k: &Kalka, ui: &mut Ui<crate::Msg>, wide: f32) {
    if k.files.left.is_empty() {
        return;
    }
    ui.col("left", bx().w(wide).gap(2.0).pads(0.0, 0.0, 0.0, 32.0), |ui| {
        ui.row("head", bx().fill_w().mid().pads(0.0, 0.0, 6.0, 6.0), |ui| {
            ui.text(t("Recover unsaved work"), title().fill()).tip(t("Some documents were still open when Kalka last closed."), "");
            ui.icon_button("close", Icon::Close, 28.0, false, m(Msg::LeaveLeft)).tip(t("Not now"), "");
        });
        for (i, (l, gone)) in k.files.left.iter().enumerate() {
            one_left(ui, i, l, *gone)
        }
    });
}
fn one_left(ui: &mut Ui<crate::Msg>, i: usize, l: &Left, gone: bool) {
    ui.row(("one", i), bx().fill_w().h(52.0).mid().gap(12.0).pads(10.0, 0.0, 8.0, 0.0).round(8.0).hover(FIELD), |ui| {
        ui.icon(Icon::Clock, 16.0, if gone { INK_OFF } else { INK_MUTED });
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(l.name.clone(), txt(14.0).medium().line(19.0).color(if gone { INK_OFF } else { INK }).fill());
            ui.text(if gone { t("Discarded").to_string() } else { format!("{}, {}", crate::when::ago(l.at as i64), size_words(l.bytes)) }, txt(13.0).line(18.0).color(INK_MUTED).fill());
        });
        if gone {
            ui.press("undo", Press::new(t("Undo"), m(Msg::KeepAfterAll(i))));
        } else {
            ui.press("drop", Press::new(t("Discard"), m(Msg::Discard(i))));
            ui.press("ok", Press::new(t("Restore"), m(Msg::Restore(i))));
        }
    });
}

/// The document of this tab, in its folder.
fn folder(k: &Kalka, ui: &mut Ui<crate::Msg>, tab: u64) {
    crate::home::asked(k, ui, k.tab_of(tab).and_then(|i| k.tabs[i].path.as_deref()))
}

/// Stays until it is read: the person may be elsewhere.
fn news(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let n = k.files.news.as_ref().filter(|n| k.tab_of(n.tab).map_or(k.is_ahead(), |i| k.tabs[i].window == k.window()));
    let a = bell::enters(ui, "news", n.is_some());
    let (mid, top, room) = bell::place(k, ui.window());
    let top = top + bell::under(k, ui, "news", &[bell::now(k)]);
    let Some(n) = n else { return };
    let drawn = ui.comes(("news-mark", &n.words), 0.8);
    let act = (n.tone == Tone::Asks).then(|| (t("Reload from disk"), m(Msg::Reload)));
    bell::pill(ui, (mid, top, room), Pill { key: "news", words: &n.words, tone: n.tone, a, drawn, turn: 0, act, close: Some(m(Msg::Read)) })
        // A press here is not one on the canvas under it.
        .on_pointer(|_| None);
}
