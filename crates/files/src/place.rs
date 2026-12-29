// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document's place on the disk, a folder or a `.kalka` file: reading in it, and writing the whole
//! without ever leaving half of it.
use crate::copy::Copy;
use crate::zip::{Index, Writer};
use crate::{Bad, PROJECT, Raw, bad, ends_with, is_page, safe};
use kalka_doc::in_form_of;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use kalka_here::fs::File;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::{BufWriter, Result as Io, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Bytes the document has and its place not yet, by file.
pub type Added = HashMap<String, Arc<[u8]>>;

/// Where an open document is. The default one is nowhere yet.
#[derive(Clone, Debug, Default)]
pub struct Folder {
    pub path: PathBuf,
    /// `project.json` as it was read or written.
    pub(crate) raw: Raw,
    /// For a `.kalka` file: what it holds.
    pub(crate) index: Option<Index>,
    /// The files of the pages there: one the document has no more goes with the next save.
    pub(crate) pages: BTreeSet<String>,
    /// How the place looked when it was last read or written here.
    pub(crate) seen: u64,
    /// The files of pages someone wrote in a form of their own, as they are there: a save keeps it.
    pub(crate) forms: BTreeMap<String, Arc<str>>,
}

/// What a folder's save may touch, and what a copy of the document takes along. The rest, a README or
/// code beside the pages, is someone else's.
const OURS: &[&str] = &["pages", "design-system", "assets", "fonts"];

/// Why a save did not happen.
#[derive(Clone, Debug, PartialEq)]
pub enum NotSaved {
    /// Another app changed the document there since it was read.
    Changed,
    Bad(Bad),
}
impl From<Bad> for NotSaved {
    fn from(b: Bad) -> NotSaved {
        NotSaved::Bad(b)
    }
}

impl Folder {
    /// A place there is, not read yet.
    pub fn look(path: &Path) -> Result<Folder, Bad> {
        let mut f = Folder { path: path.into(), ..Folder::default() };
        // Before anything is read: a change made meanwhile is then noticed.
        f.seen = f.stamp();
        if !kalka_here::is_dir(&path) {
            let mut file = File::open(path).map_err(|e| Bad(format!("This document could not be opened: {e}")))?;
            let mut index = Index::open(&mut file)?;
            index.enter(PROJECT);
            f.index = Some(index)
        }
        Ok(f)
    }

    /// How the place looked when it was last read or written here: another number once it changed.
    pub fn seen(&self) -> u64 {
        self.seen
    }

    /// It was never written: the document came from another format, or is new.
    pub fn is_nowhere(&self) -> bool {
        self.path.as_os_str().is_empty()
    }

    /// The bytes of a file pages name, such as `assets/logo.png`. Nothing outside the document.
    pub fn read(&self, file: &str) -> Option<Vec<u8>> {
        let p = safe(file).filter(|_| !self.is_nowhere())?;
        if let Some(i) = &self.index {
            return i.read(&mut File::open(&self.path).ok()?, file);
        }
        kalka_here::fs::read(self.inside(p)?).ok()
    }
    /// Where a file is on the disk, for one that is not in an archive: it can be read again instead of kept.
    pub fn on_disk(&self, file: &str) -> Option<PathBuf> {
        let p = safe(file).filter(|_| !self.is_nowhere() && self.index.is_none())?;
        self.inside(p).filter(|p| kalka_here::is_file(&p))
    }
    /// For a file in an archive: a name no other content has, and how long it is.
    pub fn mark(&self, file: &str) -> Option<(String, u64)> {
        let (len, sum) = self.index.as_ref()?.mark(file)?;
        Some((format!("{}\n{file}\n{sum:08x}", self.path.display()), len))
    }
    /// The first `n` bytes of a file, or more.
    pub fn start(&self, file: &str, n: usize) -> Option<Vec<u8>> {
        match &self.index {
            Some(i) if !self.is_nowhere() => i.start(&mut File::open(&self.path).ok()?, file, n),
            _ => self.read(file),
        }
    }
    /// Whether the document has this file, without reading it.
    pub fn has(&self, file: &str) -> bool {
        safe(file).filter(|_| !self.is_nowhere()).is_some_and(|p| match &self.index {
            Some(i) => i.names().any(|n| n == file),
            None => self.inside(p).is_some_and(|p| kalka_here::is_file(&p)),
        })
    }
    /// A link in the folder could still lead out of it.
    fn inside(&self, p: impl AsRef<Path>) -> Option<PathBuf> {
        let (to, root) = (kalka_here::fs::canonicalize(&self.path.join(p)).ok()?, kalka_here::fs::canonicalize(&self.path).ok()?);
        to.starts_with(root).then_some(to)
    }

    /// The files right inside a folder of the document, by their names.
    pub fn names_in(&self, folder: &str) -> Vec<String> {
        let mut all: Vec<String> = match &self.index {
            Some(i) => i.names().filter_map(|n| n.strip_prefix(folder)?.strip_prefix('/')).filter(|n| !n.is_empty() && !n.contains('/')).map(String::from).collect(),
            None => {
                let Some(p) = safe(folder) else { return vec![] };
                let entries = kalka_here::fs::read_dir(self.path.join(p)).into_iter().flatten().flatten();
                entries.filter(|e| e.file_type().is_ok_and(|t| t.is_file())).filter_map(|e| e.file_name().into_string().ok()).collect()
            }
        };
        all.sort();
        all
    }

    /// The files of a folder and those of the folders in it, by their names from there.
    pub fn names_under(&self, folder: &str) -> Vec<String> {
        let mut all = self.names_in(folder);
        match &self.index {
            Some(i) => all.extend(i.names().filter_map(|n| n.strip_prefix(folder)?.strip_prefix('/')).filter(|n| n.contains('/') && !n.ends_with('/')).map(String::from)),
            None => {
                let Some(p) = safe(folder) else { return vec![] };
                let entries = kalka_here::fs::read_dir(self.path.join(p)).into_iter().flatten().flatten();
                for f in entries.filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).filter_map(|e| e.file_name().into_string().ok()) {
                    all.extend(self.names_in(&format!("{folder}/{f}")).into_iter().map(|n| format!("{f}/{n}")))
                }
            }
        }
        all.sort();
        all
    }

    fn must_read(&self, file: &str) -> Io<Vec<u8>> {
        self.read(file).ok_or_else(|| std::io::Error::other(format!("{file} could not be read")))
    }

    /// The files right in one of its folders, in order.
    pub(crate) fn list(&self, top: &str) -> Vec<String> {
        if self.is_nowhere() {
            return vec![];
        }
        let start = format!("{top}/");
        let mut out: Vec<String> = match &self.index {
            Some(i) => i.names().filter(|n| n.strip_prefix(&start).is_some_and(|r| !r.contains('/'))).map(String::from).collect(),
            None => kalka_here::fs::read_dir(self.path.join(top)).into_iter().flatten().flatten().filter_map(|e| Some(start.clone() + e.file_name().to_str()?)).collect(),
        };
        out.sort();
        out
    }
    /// Every file of the document there.
    pub(crate) fn all(&self) -> Vec<String> {
        if let Some(i) = &self.index {
            return i.names().map(String::from).collect();
        }
        let mut out = vec![];
        self.walk(&mut |file, _| out.push(file));
        out
    }
    /// Each file of a folder that is ours, with what the disk says of it. Links are not followed.
    fn walk(&self, f: &mut impl FnMut(String, kalka_here::fs::Metadata)) {
        if self.is_nowhere() {
            return;
        }
        let mut todo: Vec<String> = OURS.iter().map(|s| s.to_string()).collect();
        while let Some(at) = todo.pop() {
            for e in kalka_here::fs::read_dir(self.path.join(&at)).into_iter().flatten().flatten() {
                let (Some(name), Ok(m)) = (e.file_name().to_str().map(String::from), e.metadata()) else { continue };
                // What a save is writing, and what systems leave around.
                if name.starts_with('.') || name.ends_with(NEW) {
                    continue;
                }
                let file = format!("{at}/{name}");
                if m.is_dir() { todo.push(file) } else if m.is_file() { f(file, m) }
            }
        }
        for file in [PROJECT, crate::STYLES] {
            if let Ok(m) = kalka_here::fs::symlink_metadata(self.path.join(file)).and_then(|m| if m.is_file() { Ok(m) } else { Err(std::io::Error::other("a link")) }) {
                f(file.into(), m)
            }
        }
    }

    /// How the place looks now, 0 when there is nothing. It only asks for sizes and times.
    pub(crate) fn stamp(&self) -> u64 {
        fn of(name: &str, m: &kalka_here::fs::Metadata) -> u64 {
            let mut h = DefaultHasher::new();
            (name, m.len(), m.modified().ok()).hash(&mut h);
            h.finish() | 1
        }
        match kalka_here::fs::metadata(&self.path) {
            Ok(m) if m.is_file() => of("", &m),
            Ok(_) => {
                // In whatever order the disk lists them.
                let mut sum = 0u64;
                self.walk(&mut |file, m| sum = sum.wrapping_add(of(&file, &m)));
                sum
            }
            Err(_) => 0,
        }
    }
    /// The look of the place when another app changed it since this one read or wrote it. A place that
    /// is gone, a disk taken out, is no change.
    pub fn changed(&self) -> Option<u64> {
        let now = self.stamp();
        (now != 0 && self.seen != 0 && now != self.seen).then_some(now)
    }

    /// Writes the document in its place. `added` is what it has and the place not yet; gives the place
    /// as it is now, and which of those files were written.
    pub fn save(&self, copy: &Copy, added: &Added, force: bool) -> Result<(Folder, Vec<String>), NotSaved> {
        if !force && self.changed().is_some() {
            return Err(NotSaved::Changed);
        }
        Ok(self.write(copy, added, &self.path, true)?)
    }

    /// Writes the document somewhere else, with everything it uses: a `.kalka` file when the name says
    /// so, else a folder.
    pub fn save_as(&self, copy: &Copy, added: &Added, to: &Path) -> Result<(Folder, Vec<String>), Bad> {
        if kalka_here::is_dir(&to) && to != self.path && !kalka_here::exists(&to.join(PROJECT)) && kalka_here::fs::read_dir(to).is_ok_and(|mut d| d.next().is_some()) {
            return bad("This folder already holds other files. Choose a new one for the document.");
        }
        self.write(copy, added, to, true)
    }

    /// Its `project.json` as it was read, `None` for a document that had none.
    pub fn project(&self) -> Option<Vec<u8>> {
        (!self.raw.is_empty()).then(|| serde_json::to_vec(&self.raw).ok())?
    }
    /// The files a copy is written as, but for what it shows: pages, stylesheets and `project.json`.
    pub fn texts(&self, copy: &Copy) -> Result<BTreeMap<String, Vec<u8>>, Bad> {
        self.written(copy, &copy.project(&self.raw))
    }
    fn written(&self, copy: &Copy, raw: &Raw) -> Result<BTreeMap<String, Vec<u8>>, Bad> {
        let mut texts: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        for p in &copy.pages {
            let mut html = p.parts.concat();
            if let Some(form) = self.forms.get(&p.file).and_then(|old| in_form_of(old, &html)) {
                html = form
            }
            if !is_page(&p.file) || texts.insert(p.file.clone(), html.into_bytes()).is_some() {
                return bad(format!("{} is not a place for a page.", p.file));
            }
        }
        for (file, css) in &copy.sheets {
            if safe(file).is_none() {
                return bad(format!("{file} is not a place in the document."));
            }
            texts.insert(file.clone(), css.as_bytes().into());
        }
        if !copy.texts[0].is_empty() {
            texts.insert(crate::VARIABLES.into(), copy.texts[0].as_bytes().into());
        }
        texts.insert(PROJECT.into(), (serde_json::to_string_pretty(raw).map_err(|e| Bad(e.to_string()))? + "\n").into_bytes());
        Ok(texts)
    }
    /// Writes one of the notes a person keeps for agents in a document's folder, in `instructions`: no save of the
    /// document touches those. `was` is what the note said when it was read; one that says something else
    /// by now is left alone.
    pub fn write_note(&self, file: &str, was: &str, text: &str) -> Result<(), NotSaved> {
        let ok = safe(file).filter(|_| file.starts_with("instructions/") && self.index.is_none() && !self.is_nowhere());
        let Some(at) = ok.and_then(|p| self.inside(p)).filter(|p| kalka_here::is_file(&p)) else { return Ok(bad(format!("{file} is not a note of this document."))?) };
        let write = || {
            if kalka_here::fs::read(&at)? != was.as_bytes() {
                return Ok(false);
            }
            let new = beside(&at);
            let mut f = fresh(&new)?;
            f.write_all(text.as_bytes())?;
            f.sync_all()?;
            kalka_here::fs::rename(new, &at).map(|_| true)
        };
        match write() {
            Ok(true) => Ok(()),
            Ok(false) => Err(NotSaved::Changed),
            Err(e) => Ok(bad(format!("{file} could not be written: {e}"))?),
        }
    }
    /// Whether notes can be written beside the document: it is a folder, not one file.
    pub fn takes_notes(&self) -> bool {
        self.index.is_none() && !self.is_nowhere()
    }
    /// Begins a note in `instructions`. One that is there is left as it is.
    pub fn new_note(&self, file: &str, text: &str) -> Result<(), Bad> {
        let Some(p) = safe(file).filter(|_| file.starts_with("instructions/") && self.takes_notes()) else { return bad(format!("{file} is not a note of this document.")) };
        let at = self.path.join(p);
        let write = || {
            stays_in(&kalka_here::fs::canonicalize(&self.path)?, &at)?;
            kalka_here::fs::create_dir_all(at.parent().unwrap_or(&self.path))?;
            match File::options().write(true).create_new(true).open(&at) {
                Ok(mut f) => f.write_all(text.as_bytes()),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
                Err(e) => Err(e),
            }
        };
        write().or_else(|e| bad(format!("{file} could not be written: {e}")))
    }
    /// `rest` takes along the files the document already had.
    pub(crate) fn write(&self, copy: &Copy, added: &Added, to: &Path, rest: bool) -> Result<(Folder, Vec<String>), Bad> {
        let raw = copy.project(&self.raw);
        let texts = self.written(copy, &raw)?;
        let styles = added.iter().filter(|(f, _)| f.starts_with("fonts/") && f.ends_with(".css")).filter_map(|(_, b)| std::str::from_utf8(b).ok());
        let fonts = copy.sheets.iter().filter(|(f, _)| f == crate::FONTS).map(|(_, css)| &**css);
        let shown = copy.shown(styles.chain(fonts));
        // A font goes with its licence.
        let is_shown = |name: &str| name == "LICENSE.txt" || shown.contains(name) || name.split_once('.').is_some_and(|n| shown.contains(n.0));
        let used: BTreeMap<&str, &[u8]> = added
            .iter()
            .filter(|(f, _)| safe(f).is_some() && !texts.contains_key(*f))
            // A picture put in and taken out again leaves nothing.
            .filter(|(f, _)| !(f.starts_with("assets/") || f.starts_with("fonts/")) || f.rsplit('/').next().is_some_and(is_shown))
            .map(|(f, b)| (f.as_str(), &**b))
            .collect();
        let forms = self.forms.keys().filter_map(|f| Some((f.clone(), std::str::from_utf8(texts.get(f)?).ok()?.into()))).collect();
        let mut out = Folder { path: to.into(), raw, index: None, pages: copy.pages.iter().map(|p| p.file.clone()).collect(), seen: 0, forms };
        let here = to == self.path;
        let archive = !kalka_here::is_dir(&to) && (ends_with(to, "kalka") || here && self.index.is_some());
        let rest: Vec<String> = if rest && (archive || !here) { self.all().into_iter().filter(|f| !texts.contains_key(f) && !used.contains_key(f.as_str()) && !self.pages.contains(f)).collect() } else { vec![] };
        let done = if archive { self.write_archive(to, &texts, &used, &rest).map(|i| out.index = Some(i)) } else { self.write_folder(to, &texts, &used, &rest) };
        if let Err(e) = done {
            // The person said to replace it, but a folder cannot take the place of a file.
            return bad(if !archive && to.is_file() { "Another file has this name already.".into() } else { unwritten(&e) });
        }
        out.seen = out.stamp();
        Ok((out, used.into_keys().map(String::from).collect()))
    }

    fn write_archive(&self, to: &Path, texts: &BTreeMap<String, Vec<u8>>, used: &BTreeMap<&str, &[u8]>, rest: &[String]) -> Io<Index> {
        if let Some(dir) = to.parent() {
            kalka_here::fs::create_dir_all(dir)?
        }
        // An archive we come from gives its files as they are.
        let mut old = self.index.as_ref().and_then(|i| Some((i, File::open(&self.path).ok()?)));
        let new = beside(to);
        let made = (|| {
            let mut w = Writer::new(BufWriter::new(fresh(&new)?));
            // In one order, whichever place they come from: the same document gives the same archive.
            let mut all: BTreeMap<&str, Option<&[u8]>> = rest.iter().map(|f| (f.as_str(), None)).collect();
            all.extend(texts.iter().map(|(f, b)| (f.as_str(), Some(b.as_slice()))));
            all.extend(used.iter().map(|(f, b)| (*f, Some(*b))));
            for (file, bytes) in all {
                let copied = match &mut old {
                    Some((i, r)) if bytes.is_none_or(|b| Writer::<File>::is_same(i, file, b)) => w.copy(file, i, r)?,
                    _ => false,
                };
                match bytes {
                    _ if copied => {}
                    Some(b) => w.add(file, b)?,
                    None => w.add(file, &self.must_read(file)?)?,
                }
            }
            let (w, index) = w.end()?;
            w.into_inner()?.sync_all()?;
            Ok(index)
        })();
        drop(old);
        let done = made.and_then(|i| kalka_here::fs::rename(&new, to).map(|_| i));
        if done.is_err() {
            let _ = kalka_here::fs::remove_file(&new);
        }
        done
    }

    /// Every file is written beside the old one before the first takes its place: a full disk changes
    /// nothing, and a crash leaves whole files.
    fn write_folder(&self, to: &Path, texts: &BTreeMap<String, Vec<u8>>, used: &BTreeMap<&str, &[u8]>, rest: &[String]) -> Io<()> {
        kalka_here::fs::create_dir_all(to)?;
        let root = kalka_here::fs::canonicalize(&to)?;
        let mut news: Vec<PathBuf> = vec![];
        let mut put = |file: &str, bytes: &[u8]| -> Io<()> {
            let at = to.join(file);
            // Read again only what has the same size.
            if kalka_here::fs::symlink_metadata(&at).is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64) && kalka_here::fs::read(&at).is_ok_and(|b| b == bytes) {
                return Ok(());
            }
            stays_in(&root, &at)?;
            if let Some(dir) = at.parent() {
                kalka_here::fs::create_dir_all(dir)?
            }
            let mut f = fresh(&beside(&at))?;
            news.push(at);
            f.write_all(bytes)?;
            f.sync_data()
        };
        let mut all = || -> Io<()> {
            for (file, bytes) in used {
                put(file, bytes)?
            }
            for file in rest {
                put(file, &self.must_read(file)?)?
            }
            for (file, bytes) in texts {
                if file != PROJECT {
                    put(file, bytes)?
                }
            }
            // Last, as it names the others.
            put(PROJECT, &texts[PROJECT])
        };
        let made = all();
        if let Err(e) = made.and_then(|_| news.iter().try_for_each(|at| kalka_here::fs::rename(beside(at), at))) {
            for at in &news {
                let _ = kalka_here::fs::remove_file(beside(at));
            }
            return Err(e);
        }
        // Pages the document has no more: left there, they would open again.
        let gone: Vec<String> = if to == self.path { self.pages.iter().cloned().collect() } else { Folder { path: to.into(), ..Folder::default() }.list("pages") };
        for file in gone.iter().filter(|f| is_page(f) && !texts.contains_key(*f)) {
            let at = to.join(file);
            if stays_in(&root, &at).is_ok() {
                let _ = kalka_here::fs::remove_file(at);
            }
        }
        Ok(())
    }
}

/// What the name of a file being written ends with.
const NEW: &str = ".new";
/// Writes a file of another format: whole, or not at all.
pub fn write_file(to: &Path, bytes: &[u8]) -> Result<(), Bad> {
    let new = beside(to);
    let made = (|| {
        let mut f = fresh(&new)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        kalka_here::fs::rename(&new, to)
    })();
    if made.is_err() {
        let _ = kalka_here::fs::remove_file(&new);
    }
    made.map_err(|e| Bad(unwritten(&e)))
}
/// Why a file could not be written, in words a person knows.
fn unwritten(e: &std::io::Error) -> String {
    use std::io::ErrorKind::*;
    match e.kind() {
        NotFound | NotADirectory => "This folder does not exist.".into(),
        PermissionDenied | ReadOnlyFilesystem => "This computer does not let Kalka write there.".into(),
        StorageFull | QuotaExceeded => "The disk is full.".into(),
        _ => e.to_string(),
    }
}
fn beside(at: &Path) -> PathBuf {
    let mut s = at.to_path_buf().into_os_string();
    s.push(NEW);
    s.into()
}
/// A new file, never one a link there leads to.
fn fresh(at: &Path) -> Io<File> {
    if let Err(e) = kalka_here::fs::remove_file(at) && e.kind() != std::io::ErrorKind::NotFound {
        return Err(e);
    }
    File::options().write(true).create_new(true).open(at)
}
/// A folder from elsewhere may hold a link that leads out of it.
fn stays_in(root: &Path, at: &Path) -> Io<()> {
    let there = at.ancestors().skip(1).find_map(|p| kalka_here::fs::canonicalize(&p).ok());
    if there.is_some_and(|p| p.starts_with(root)) { Ok(()) } else { Err(std::io::Error::other("a link leads out of the document's folder")) }
}
