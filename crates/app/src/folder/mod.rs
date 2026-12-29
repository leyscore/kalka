// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Folder panel: the files of the folder the document is saved in, or of the one a save would write, with what
//! Git says of them. A file opens in the canvas's place: words as code, a note as it reads, a picture.
mod note;
mod page;
mod read;
mod tree;

use crate::bell::Tone;
use crate::layout::Spots;
use crate::rail::Panel;
use crate::{Command, Kalka, code, t};
use kalka_files::NotSaved;
use kalka_gfx::Gpu;
use kalka_jsx::Language;
use kalka_ui::{Cx, Key, Mods, Picture};
use kalka_versions::Mark;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, TryRecvError};
pub use page::{instead, spot, view};

#[derive(Clone, Debug)]
pub enum Msg {
    Refresh,
    Toggle(String),
    Open(String),
    /// Begins a note, with these words, and shows it to be written.
    New(String, String),
    Close,
    /// A note as it reads, or as it is written.
    Preview(bool),
    Code(code::Msg),
    Copy,
    Save,
    SaveAsFolder,
    Link(String),
}

/// The file in the canvas's place.
struct Open {
    /// The document it is of.
    tab: u64,
    path: String,
    /// On the disk; none for what a save would write.
    whole: Option<PathBuf>,
    /// What the file says.
    saved: String,
    note: Option<Vec<note::Block>>,
    preview: bool,
    has_words: bool,
    code: code::State,
    picture: Option<(Picture, (u32, u32))>,
}
impl Open {
    /// The person may write in it: it is a note, on the disk.
    fn writes(&self) -> bool {
        self.whole.is_some() && self.has_words && tree::is_note(&self.path)
    }
    fn is_changed(&self) -> bool {
        self.writes() && self.code.text() != self.saved
    }
    fn language(&self) -> Option<Language> {
        match tree::ending(&self.path).as_str() {
            "html" | "htm" | "svg" | "xml" => Some(Language::Html),
            "css" => Some(Language::Css),
            "js" | "mjs" | "ts" | "tsx" | "jsx" | "json" => Some(Language::Jsx),
            _ => None,
        }
    }
}

/// How writing a note went, and what the file says when another app wrote it meanwhile.
type Written = (Result<(), NotSaved>, Option<String>);

/// What came from another thread, once.
struct Coming<T>(Option<Receiver<T>>);
impl<T> Default for Coming<T> {
    fn default() -> Self {
        Coming(None)
    }
}
impl<T> Coming<T> {
    fn take(&mut self) -> Option<T> {
        match self.0.as_ref()?.try_recv() {
            Ok(v) => {
                self.0 = None;
                Some(v)
            }
            Err(TryRecvError::Empty) => None,
            Err(TryRecvError::Disconnected) => {
                self.0 = None;
                None
            }
        }
    }
}

pub struct State {
    /// What the files were listed for: another document, or another place, lists them again.
    of: Option<(u64, u64)>,
    files: Vec<String>,
    marks: BTreeMap<String, Mark>,
    rows: Vec<tree::Row>,
    shut: HashSet<String>,
    /// The document is a folder on this computer.
    on_disk: bool,
    was_saving: bool,
    problem: Option<String>,
    listing: Coming<Result<Vec<String>, String>>,
    marking: Coming<BTreeMap<String, Mark>>,
    /// The file being read, of this document.
    asked: Option<(u64, String)>,
    /// It was just begun: it is shown to be written.
    begun: bool,
    reading: Coming<Result<read::Read, String>>,
    writing: Coming<Written>,
    /// What is being written, and where.
    written: (PathBuf, String),
    open: Option<Open>,
    pixels: Option<read::Pixels>,
    /// What was written in notes and not saved: it is there when one comes back.
    pub(crate) drafts: HashMap<PathBuf, String>,
    gone: Vec<Picture>,
}
impl Default for State {
    fn default() -> State {
        State {
            of: None,
            files: vec![],
            marks: BTreeMap::new(),
            rows: vec![],
            // Pictures are many, and seldom what one looks for.
            shut: HashSet::from(["assets".into()]),
            on_disk: false,
            was_saving: false,
            problem: None,
            listing: Coming::default(),
            marking: Coming::default(),
            asked: None,
            begun: false,
            reading: Coming::default(),
            writing: Coming::default(),
            written: Default::default(),
            open: None,
            pixels: None,
            drafts: HashMap::new(),
            gone: vec![],
        }
    }
}
impl State {
    fn lay(&mut self) {
        self.rows = tree::rows(&self.files, &self.marks, &self.shut)
    }
    /// What is written and not saved stays aside.
    fn keep(&mut self) {
        let Some(o) = &self.open else { return };
        let Some(at) = o.whole.clone().filter(|_| o.writes()) else { return };
        if o.is_changed() { drop(self.drafts.insert(at, o.code.text().into())) } else { drop(self.drafts.remove(&at)) }
    }
    /// Those of this folder leave with its tab.
    pub(crate) fn drafts_in(&mut self, folder: &std::path::Path) -> Vec<(PathBuf, String)> {
        self.keep();
        self.drafts.extract_if(|at, _| at.starts_with(folder)).collect()
    }
    fn close(&mut self) {
        self.keep();
        self.gone.extend(self.open.take().and_then(|o| o.picture).map(|p| p.0));
        self.pixels = None;
        self.asked = None;
        self.reading = Coming::default()
    }
    /// Gives the card the picture that came, and takes back those that are over.
    pub fn give(&mut self, gpu: &mut Gpu) {
        self.gone.drain(..).for_each(|p| gpu.free(p));
        if let Some(p) = self.pixels.take()
            && let Some(o) = &mut self.open
        {
            o.picture = gpu.add(p.size.0, p.size.1, &p.bytes).map(|i| (i, p.size))
        }
    }
}

/// What can be asked while a file hides the canvas: nothing that changes the layers nobody sees.
pub fn stands(c: Command) -> bool {
    use Command::*;
    matches!(c, New | NewWindow | Open | OpenFolder | OpenStorage | Save | SaveAs | SaveToStorage | CloseTab | Reopen | TabToWindow | Settings | Speak(_) | Theme(_) | Show(_) | Docs | Bare | Wide | Play | PlayApart | ResetWidths | About | Palette | Keys | AutoSave)
}

/// A key while a file is in the canvas's place. `false` leaves it to the commands.
pub fn key(k: &mut Kalka, key: Key, _: Mods) -> bool {
    if key == Key::Esc && k.pop.is_none() && k.is_reading() {
        k.folder.close();
        return true;
    }
    false
}

impl Kalka {
    fn shows_folder(&self) -> bool {
        !self.is_home() && self.panel == Some(Panel::Folder) && !self.bare && !self.settings.is_open() && !self.tabs.is_empty()
    }
    /// A file has the canvas's place.
    pub(crate) fn is_reading(&self) -> bool {
        self.shows_folder() && self.folder.open.as_ref().is_some_and(|o| o.tab == self.now().care.id)
    }
    /// The note on screen has words that are not saved.
    pub(crate) fn has_note_to_save(&self) -> bool {
        self.is_reading() && self.folder.open.as_ref().is_some_and(Open::is_changed)
    }

    /// Before each frame: the list follows the document, and the file on screen its width.
    pub(crate) fn follow_folder(&mut self, cx: &Cx) {
        if !self.shows_folder() {
            if self.folder.of.take().is_some() {
                self.folder.close()
            }
            return;
        }
        // Another document has other files; one that was just saved has new ones.
        let t = self.now();
        let mut h = DefaultHasher::new();
        t.path.hash(&mut h);
        t.edit.doc.pages().iter().for_each(|p| p.file.hash(&mut h));
        let of = (t.care.id, h.finish());
        let saving = self.is_saving();
        let saved = std::mem::replace(&mut self.folder.was_saving, saving) && !saving;
        if self.folder.open.as_ref().is_some_and(|o| o.tab != of.0) || self.folder.asked.as_ref().is_some_and(|a| a.0 != of.0) {
            self.folder.close()
        }
        if self.folder.of != Some(of) || saved {
            if self.folder.of.is_some_and(|o| o.0 != of.0) {
                (self.folder.files, self.folder.marks) = Default::default();
                self.folder.lay()
            }
            self.folder.of = Some(of);
            self.list_files()
        }
        self.take_files();
        let wide = page::spot(self, &Spots::of(self, cx.window())).w;
        if let Some(o) = &mut self.folder.open {
            let l = o.language();
            o.code.lay_out(wide, l)
        }
    }
    fn list_files(&mut self) {
        let dir = self.now().path.clone().filter(|p| kalka_here::is_dir(&p));
        self.folder.on_disk = dir.is_some();
        match dir {
            Some(d) => {
                let same = d.clone();
                self.folder.listing = Coming(Some(self.apart(move || read::list(&d))));
                self.folder.marking = Coming(Some(self.apart(move || read::marks(&same))))
            }
            None => {
                self.folder.marks.clear();
                let copy = self.copy_now();
                let files = self.now().files.clone();
                self.folder.listing = Coming(Some(self.apart(move || read::list_unsaved(&files.place().unwrap_or_default(), &copy, files.added().into_keys()))))
            }
        }
    }
    fn begin_note(&mut self, path: String, text: String) {
        let Some(place) = self.now().files.place() else { return };
        (self.folder.problem, self.folder.begun) = (None, true);
        self.folder.asked = Some((self.now().care.id, path.clone()));
        self.folder.reading = Coming(Some(self.apart(move || {
            place.new_note(&path, &text).map_err(|e| e.to_string())?;
            read::read(&read::From::Disk(place), &path)
        })));
    }
    fn open_file(&mut self, path: String) {
        (self.folder.problem, self.folder.begun) = (None, false);
        let files = self.now().files.clone();
        let place = files.place().unwrap_or_default();
        let from = if self.folder.on_disk { read::From::Disk(place) } else { read::From::Copy(place, self.copy_now(), files.clone()) };
        self.folder.asked = Some((self.now().care.id, path.clone()));
        self.folder.reading = Coming(Some(self.apart(move || read::read(&from, &path))))
    }
    fn take_files(&mut self) {
        let s = &mut self.folder;
        if let Some(l) = s.listing.take() {
            match l {
                Ok(l) => (s.files, s.problem) = (l, None),
                Err(e) => s.problem = Some(crate::words::why(&e)),
            }
            s.lay()
        }
        if let Some(m) = s.marking.take() {
            s.marks = m;
            s.lay()
        }
        if let Some(r) = s.reading.take()
            && let Some((tab, path)) = s.asked.take()
        {
            match r {
                Ok(r) => {
                    self.show_file(tab, path, r);
                    if std::mem::take(&mut self.folder.begun) {
                        if let Some(o) = &mut self.folder.open {
                            o.preview = false
                        }
                        self.list_files()
                    }
                }
                Err(e) => s.problem = Some(crate::words::why(&e)),
            }
        }
        if let Some(w) = self.folder.writing.take() {
            self.note_written(w)
        }
    }
    fn show_file(&mut self, tab: u64, path: String, r: read::Read) {
        // Read again, it keeps what was chosen.
        let was = self.folder.open.as_ref().filter(|o| o.path == path).map(|o| o.preview);
        self.folder.close();
        let whole = self.now().path.as_ref().filter(|_| self.folder.on_disk).map(|p| p.join(&path));
        let saved = r.text.clone().unwrap_or_default();
        let mut o = Open {
            tab,
            preview: was.map_or(r.note.is_some(), |w| w && r.note.is_some()),
            path,
            whole,
            note: r.note,
            has_words: r.text.is_some(),
            code: code::State::default(),
            picture: None,
            saved,
        };
        o.code.hold(o.saved.clone());
        if let Some(d) = o.whole.as_ref().filter(|_| o.writes()).and_then(|w| self.folder.drafts.get(w)) {
            o.note = Some(note::read(d));
            o.code.hold(d.clone());
        }
        self.folder.pixels = r.picture;
        self.folder.open = Some(o)
    }
    pub(crate) fn save_note(&mut self) {
        let Some(o) = self.folder.open.as_ref().filter(|o| o.is_changed()) else { return };
        let Some(whole) = o.whole.clone() else { return };
        // One at a time: what is typed meanwhile waits for the next.
        if self.folder.writing.0.is_some() {
            return;
        }
        let (path, was, text) = (o.path.clone(), o.saved.clone(), o.code.text().to_string());
        self.folder.written = (whole, text.clone());
        let Some(place) = self.now().files.place() else { return };
        self.folder.writing = Coming(Some(self.apart(move || {
            let w = place.write_note(&path, &was, &text);
            let theirs = (w == Err(NotSaved::Changed)).then(|| place.read(&path)).flatten();
            (w, theirs.and_then(|b| String::from_utf8(b).ok()))
        })))
    }
    fn note_written(&mut self, (w, theirs): Written) {
        let (at, text) = std::mem::take(&mut self.folder.written);
        match w {
            Ok(()) => {
                if self.folder.drafts.get(&at) == Some(&text) {
                    self.folder.drafts.remove(&at);
                }
                if let Some(o) = self.folder.open.as_mut().filter(|o| o.whole.as_ref() == Some(&at)) {
                    o.saved = text
                }
                // Git sees it otherwise now.
                self.list_files()
            }
            Err(NotSaved::Changed) => {
                // Told once, the person may replace it.
                if let Some((o, now)) = self.folder.open.as_mut().filter(|o| o.whole.as_ref() == Some(&at)).zip(theirs) {
                    o.saved = now
                }
                self.say_so(Tone::Wrong, t("Another app changed this file. Your words are not saved yet; saving again replaces that version.").into())
            }
            Err(NotSaved::Bad(e)) => self.say_so(Tone::Wrong, e.0),
        }
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Refresh => {
            k.list_files();
            if let Some(p) = k.folder.open.as_ref().filter(|o| !o.is_changed()).map(|o| o.path.clone()) {
                k.open_file(p)
            }
        }
        Msg::Toggle(p) => {
            if !k.folder.shut.remove(&p) {
                k.folder.shut.insert(p);
            }
            k.folder.lay()
        }
        Msg::Open(p) => {
            cx.blur();
            k.open_file(p)
        }
        Msg::New(p, words) => {
            cx.blur();
            k.begin_note(p, words)
        }
        Msg::Close => {
            cx.blur();
            k.folder.close()
        }
        Msg::SaveAsFolder => k.save_as_folder(),
        Msg::Save => k.save_note(),
        Msg::Link(l) => {
            (k.browse)(&l);
        }
        m => {
            let Some(o) = &mut k.folder.open else { return };
            match m {
                Msg::Preview(on) => {
                    // What was just written shows.
                    if on && !o.preview {
                        o.note = Some(note::read(o.code.text()))
                    }
                    o.preview = on
                }
                Msg::Copy => cx.copy(o.code.text()),
                Msg::Code(m) => {
                    let way = if o.writes() { code::Way::Write } else { code::Way::Read };
                    code::act(&mut o.code, m, way, cx)
                }
                _ => {}
            }
        }
    }
}
