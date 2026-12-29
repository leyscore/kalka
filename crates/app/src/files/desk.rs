// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The thread that reads and writes documents. The window hands it work and is woken for the answer; in
//! between, it looks from time to time whether another app changed an open document.
use crate::design::iconify::Iconify;
use crate::t;
use kalka_canvas::Wake;
use kalka_doc::Doc;
use kalka_files::{Added, Bad, Copier, Copy, Folder, Left, NotSaved, Rescue};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, RwLock, Weak};
use kalka_here::thread::JoinHandle;
use kalka_here::line::{Nothing, Turn, next};
use kalka_here::{BROWSER, Instant};
use std::time::Duration;

/// How often the disk is looked at, and how long a change must stand still there before it is told.
const LOOK: Duration = Duration::from_secs(2);
const SETTLE: Duration = Duration::from_millis(500);

/// The files a document uses, from its place or added since it was opened. The canvas reads them on
/// its own threads.
#[derive(Default)]
pub struct Files {
    pub(super) folder: RwLock<Option<Folder>>,
    added: RwLock<Added>,
}
impl Files {
    pub fn new(folder: Option<Folder>, added: Added) -> Files {
        Files { folder: RwLock::new(folder), added: RwLock::new(added) }
    }
    pub fn read(&self, file: &str) -> Option<Vec<u8>> {
        if let Some(b) = self.added.read().ok()?.get(file) {
            return Some(b.to_vec());
        }
        // Not under the lock: a save on a slow disk must not hold the canvas.
        let f = self.place()?;
        f.read(file)
    }
    /// The same for what draws pages: a picture stays on the disk, and is read again when it is drawn.
    pub fn data(self: &std::sync::Arc<Self>, file: &str) -> Option<kalka_canvas::Data> {
        if let Some(b) = self.added.read().ok()?.get(file) {
            return Some(kalka_canvas::Data::new(b.clone()));
        }
        let f = self.place()?;
        if let Some((mark, len)) = f.mark(file) {
            // Asked of the document's place each time: a save writes the archive anew, its files elsewhere in it.
            let (all, file) = (self.clone(), file.to_string());
            return Some(kalka_canvas::Data::lazy(mark, len, move |n| all.place()?.start(&file, n)));
        }
        f.on_disk(file).and_then(kalka_canvas::Data::file).or_else(|| Some(f.read(file)?.into()))
    }
    /// Whether there is such a file, without reading it.
    pub fn has(&self, file: &str) -> bool {
        self.added.read().is_ok_and(|a| a.contains_key(file)) || self.place().is_some_and(|f| f.has(file))
    }
    /// Lets go of a file added for a moment.
    pub fn forget(&self, file: &str) {
        if let Ok(mut a) = self.added.write() {
            a.remove(file);
        }
    }
    /// The files right inside a folder of the document, as it is on the disk.
    pub fn names_in(&self, folder: &str) -> Vec<String> {
        self.place().map(|f| f.names_in(folder)).unwrap_or_default()
    }
    /// Adds a file that `save` will write with the document.
    pub fn add(&self, file: &str, bytes: &[u8]) {
        if let Ok(mut a) = self.added.write() {
            a.insert(file.into(), bytes.into());
        }
    }
    pub(crate) fn place(&self) -> Option<Folder> {
        self.folder.read().ok()?.clone()
    }
    pub(crate) fn added(&self) -> Added {
        self.added.read().map(|a| a.clone()).unwrap_or_default()
    }
    /// What was written is read from its place from now on.
    pub(super) fn moved(&self, to: Folder, written: &[String], were: &Added) {
        if let Ok(mut f) = self.folder.write() {
            *f = Some(to)
        }
        if let Ok(mut a) = self.added.write() {
            for w in written {
                if a.get(w).zip(were.get(w)).is_some_and(|(a, b)| Arc::ptr_eq(a, b)) {
                    a.remove(w);
                }
            }
        }
    }
}

pub(super) enum Job {
    /// Keeps copies of unsaved work there, and tells what earlier runs left.
    Rescue(PathBuf),
    Open(PathBuf),
    /// Tells when another app changes this document.
    Watch(u64, Weak<Files>),
    /// In its place, or somewhere else.
    Save { tab: u64, files: Arc<Files>, copy: Copy, to: Option<PathBuf>, force: bool },
    Reload { tab: u64, path: PathBuf },
    /// `talks`: what was said with agents, of a document that has no place to find it again by.
    Keep { tab: u64, name: String, files: Arc<Files>, copy: Copy, talks: Option<Vec<u8>> },
    Forget(u64),
    Restore(Left),
    Discard(Left),
    /// Keeps a document that has no place among the drafts, as it is at this `rev`.
    PutAway { tab: u64, rev: u64, name: String, files: Arc<Files>, copy: Copy, talks: Option<Vec<u8>> },
    /// Tells what drafts there are.
    Drafts,
    OpenDraft(Left),
    /// The copy has this name.
    CopyDraft(Left, String),
    /// Tells `Done` once everything before it is.
    Mark,
    /// Other work that must not meet a save halfway. It tells by itself what came of it.
    Do(Box<dyn FnOnce() + Send>),
}

/// A document just read, with what its place lacks.
pub(super) struct Opened {
    pub doc: Doc,
    pub folder: Folder,
    pub added: Added,
    /// It already went through the document: the first copy is long on a large one, and would be made
    /// while the person works.
    pub copier: Copier,
    /// What there is to say of how it came.
    pub told: Option<Told>,
}
impl Opened {
    pub fn new((doc, folder, added): (Doc, Folder, Added)) -> Box<Opened> {
        let mut copier = Copier::default();
        copier.copy(&doc);
        Box::new(Opened { doc, folder, added, copier, told: None })
    }
}
pub(super) enum Told {
    Design(Design),
    /// Of the Paper app: the artboards and the pictures that did not come.
    Paper { left: usize, missing: usize },
}
pub(super) struct Design {
    pub artboards: usize,
    pub missing: usize,
    pub still: Vec<String>,
}
pub(super) type Read = Result<Box<Opened>, Bad>;

pub(super) enum Answer {
    Opened(PathBuf, Read),
    Saved { tab: u64, to: Result<PathBuf, NotSaved> },
    /// A `.fig` was written, of the document as it was at this `rev`.
    Figma { tab: u64, rev: u64, to: PathBuf, done: Result<(), Bad> },
    Changed(u64),
    Reloaded(u64, Read),
    /// `false` when the copy could not be made.
    Kept(u64, bool),
    Left(Vec<Left>),
    Restored(Left, Read),
    /// Where its copy is; `None` when it could not be written.
    PutAway { tab: u64, rev: u64, done: Option<PathBuf> },
    Drafts(Vec<Left>),
    /// What the web gave for this number, or why not.
    Came(u64, Result<Box<Opened>, &'static str>),
    Done,
}

pub(super) struct Desk {
    jobs: Option<Sender<Job>>,
    answers: Receiver<Answer>,
    tell: Sender<Answer>,
    wake: Wake,
    thread: Option<JoinHandle<()>>,
}

impl Desk {
    pub fn new(wake: Wake) -> Desk {
        let ((jobs, todo), (tell, answers)) = (channel(), channel());
        let w = Worker { rescue: None, watched: vec![], tell: tell.clone(), wake: wake.clone() };
        let thread = kalka_here::line::turns(kalka_here::thread::Builder::new().name("files".into()), move || w.run(todo)).ok();
        Desk { jobs: Some(jobs), answers, tell, wake, thread }
    }
    pub fn ask(&self, j: Job) {
        if let Some(s) = &self.jobs {
            let _ = s.send(j);
        }
    }
    /// Work that waits for something else than the disk, on a thread of its own.
    pub fn aside(&self, work: impl FnOnce() -> Answer + Send + 'static) {
        let (tell, wake) = (self.tell.clone(), self.wake.clone());
        let _ = kalka_here::thread::Builder::new().name("aside".into()).stack_size(kalka_canvas::STACK).spawn(move || {
            if tell.send(work()).is_ok() {
                wake()
            }
        });
    }
    pub fn answers(&self) -> Vec<Answer> {
        self.answers.try_iter().collect()
    }
    /// Waits until everything asked for is done, as the app closes.
    pub fn finish(&self) -> Vec<Answer> {
        self.ask(Job::Mark);
        let mut out = vec![];
        while let Ok(a) = kalka_here::line::answer(&self.answers) {
            if matches!(a, Answer::Done) {
                break;
            }
            out.push(a)
        }
        out
    }
}
impl Drop for Desk {
    /// A save that began ends.
    fn drop(&mut self) {
        self.jobs = None;
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

struct Watched {
    tab: u64,
    files: Weak<Files>,
    /// A change just seen, which may not be over.
    fresh: u64,
    /// The one that was told.
    told: u64,
}

struct Worker {
    rescue: Option<Rescue>,
    watched: Vec<Watched>,
    tell: Sender<Answer>,
    wake: Wake,
}

impl Worker {
    fn run(mut self, todo: Receiver<Job>) -> impl FnMut() -> Turn {
        let mut look = Instant::now() + LOOK;
        move || {
            // Nobody else writes on the disk of a page.
            let job = if self.watched.is_empty() || BROWSER {
                match next(&todo) {
                    Err(Nothing::Yet) => return Turn::Idle,
                    j => j.map_err(|_| RecvTimeoutError::Disconnected),
                }
            } else { 
                todo.recv_timeout(look.saturating_duration_since(Instant::now()))
            };
            match job {
                Ok(Job::Watch(tab, files)) => {
                    self.watched.push(Watched { tab, files, fresh: 0, told: 0 });
                    look = Instant::now() + LOOK
                }
                Ok(j) => {
                    // A file nobody thought of must not end the thread that saves the others.
                    let failed = failure(&j);
                    if let Some(a) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.work(j))).unwrap_or(failed) {
                        self.say(a)
                    }
                }
                Err(RecvTimeoutError::Timeout) => {
                    let from = Instant::now();
                    let more = self.look_outside();
                    // A slow disk is asked less often.
                    look = Instant::now() + if more { SETTLE } else { LOOK.max(from.elapsed() * 20) }
                }
                Err(RecvTimeoutError::Disconnected) => {
                    if let Some(r) = self.rescue.take() {
                        r.end()
                    }
                    return Turn::Over;
                }
            }
            Turn::Did
        }
    }
    fn say(&self, a: Answer) {
        if self.tell.send(a).is_ok() {
            (self.wake)()
        }
    }

    fn work(&mut self, j: Job) -> Option<Answer> {
        Some(match j {
            Job::Rescue(base) => {
                self.rescue = Rescue::start(&base).ok();
                self.tell_drafts();
                let left = self.rescue.as_ref()?.left();
                (!left.is_empty()).then_some(Answer::Left(left))?
            }
            Job::Open(p) => {
                let r = open(&p);
                Answer::Opened(p, r)
            }
            Job::Reload { tab, path } => Answer::Reloaded(tab, open(&path)),
            Job::Watch(..) => return None,
            Job::Save { tab, files, copy, to, force } => {
                let (from, added) = (files.place().unwrap_or_default(), files.added());
                let done = match &to {
                    Some(to) => from.save_as(&copy, &added, to).map_err(NotSaved::Bad),
                    None => from.save(&copy, &added, force),
                };
                let to = done.map(|(f, written)| {
                    let path = f.path.clone();
                    files.moved(f, &written, &added);
                    path
                });
                Answer::Saved { tab, to }
            }
            Job::Keep { tab, name, files, copy, talks } => {
                let from = files.place();
                let done = self.rescue.as_ref().is_some_and(|r| r.keep(tab, &name, from.as_ref(), &copy, &files.added()).is_ok());
                if let (true, Some(r), Some(talks)) = (done, &self.rescue, &talks) {
                    r.keep_talks(tab, talks)
                }
                Answer::Kept(tab, done)
            }
            Job::Forget(tab) => {
                self.rescue.as_ref()?.forget(tab);
                return None;
            }
            Job::Restore(l) => {
                let r = self.rescue.as_ref()?.restore(&l).map(Opened::new);
                Answer::Restored(l, r)
            }
            Job::Discard(l) => {
                self.rescue.as_ref()?.discard(&l);
                return None;
            }
            Job::PutAway { tab, rev, name, files, copy, talks } => {
                let done = self.rescue.as_ref().and_then(|r| r.put_away(&name, &copy, &files.added()).ok());
                if let (Some(to), Some(r), Some(talks)) = (&done, &self.rescue, &talks) {
                    r.say(to, talks)
                }
                self.tell_drafts();
                Answer::PutAway { tab, rev, done }
            }
            Job::Drafts => {
                self.tell_drafts();
                return None;
            }
            Job::OpenDraft(l) => {
                let r = self.rescue.as_ref()?;
                let taken = r.take_draft(&l);
                let read = taken.as_ref().map(|l| r.restore(l).map(Opened::new));
                if let (Some(l), Some(Err(_))) = (&taken, &read) {
                    r.put_back(l)
                }
                self.tell_drafts();
                Answer::Restored(taken?, read?)
            }
            Job::CopyDraft(l, name) => {
                let r = self.rescue.as_ref()?;
                if let Ok((d, _, added)) = r.restore(&l) {
                    let _ = r.put_away(&name, &Copier::default().copy(&d), &added);
                }
                self.tell_drafts();
                return None;
            }
            Job::Mark => Answer::Done,
            Job::Do(f) => {
                f();
                return None;
            }
        })
    }

    fn tell_drafts(&self) {
        if let Some(r) = &self.rescue {
            self.say(Answer::Drafts(r.drafts()))
        }
    }

    /// Whether a change may still be going on.
    fn look_outside(&mut self) -> bool {
        let mut more = false;
        let mut told = vec![];
        self.watched.retain_mut(|w| {
            let Some(files) = w.files.upgrade() else { return false };
            let now = files.place().and_then(|f| f.changed()).unwrap_or(0);
            if now == 0 {
                w.told = 0
            } else if now != w.told && now == w.fresh {
                w.told = now;
                told.push(w.tab)
            } else if now != w.told {
                more = true
            }
            w.fresh = now;
            true
        });
        for tab in told {
            self.say(Answer::Changed(tab))
        }
        more
    }
}

/// The endings of the files that open.
pub(super) const KINDS: &[&str] = &["kalka", "fig", "pen", "penpot", "sketch", "xd", "zip", "html", "htm", "svg", "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico"];

/// Any file that opens, away from the window: an own document has its place, the others none.
pub(crate) fn any_file(p: &Path) -> Result<(Doc, Folder, Added), Bad> {
    open(p).map(|o| (o.doc, o.folder, o.added))
}
/// Why a file cannot be read, in our words.
fn why(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::NotFound => t("It was moved or deleted.").into(),
        std::io::ErrorKind::PermissionDenied => t("This computer does not let Kalka read it.").into(),
        _ => e.to_string(),
    }
}
fn open(p: &Path) -> Read {
    if let Err(e) = kalka_here::fs::metadata(p) {
        return Err(Bad(why(&e)));
    }
    let end = p.extension().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
    let web = |d: Result<_, kalka_web::Why>| d.map(Opened::new).map_err(|w| Bad(w.to_string()));
    // Anything but ours becomes a new document: the file stays as it is.
    match &*end {
        _ if end == "zip" || p.to_string_lossy().ends_with(".dc.html") || kalka_here::is_dir(&p) && !kalka_here::exists(&p.join("project.json")) && kalka_web::is_design(p) => design(p),
        // A page and what is beside it.
        _ if kalka_here::is_dir(&p) && !kalka_here::exists(&p.join("project.json")) && !kalka_here::exists(&p.join("package.json")) && kalka_here::is_file(&p.join("index.html")) => web(kalka_web::from_file(&p.join("index.html"))),
        _ if kalka_here::is_dir(&p) || end == "kalka" || !KINDS.contains(&&*end) => kalka_files::open(p).map(|(d, f)| Opened::new((d, f, Added::new()))),
        // With what is beside it.
        "html" | "htm" => web(kalka_web::from_file(p)),
        "pen" => kalka_pen::from_file(p, &|i| Iconify::default().all(i)).map(Opened::new),
        _ => read(&p.file_name().unwrap_or_default().to_string_lossy(), kalka_here::fs::read(p).map_err(|e| Bad(why(&e)))?),
    }
}
/// Writes a document as a `.fig`, beside the thread of the saves: all its pages are laid out for it.
pub(crate) fn figma(name: &str, files: &Files, copy: &Copy, to: &Path) -> Result<(), Bad> {
    let from = files.place().unwrap_or_default();
    let write = || {
        let raw = from.project();
        let bytes = kalka_fig::write(&copy.open(name, &from)?, None, &|f| if f == kalka_files::PROJECT { raw.clone() } else { files.read(f) })?;
        kalka_files::write_file(to, &bytes)
    };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(write)).unwrap_or_else(|_| Err(Bad("Kalka could not write this file.".into())))
}
/// A project of Claude Design.
fn design(p: &Path) -> Read {
    let d = kalka_web::from_design(p, kalka_live::program().as_deref()).map_err(|w| Bad(w.to_string()))?;
    let mut o = Opened::new(d.document);
    o.told = Some(Told::Design(Design { artboards: d.artboards, missing: d.missing, still: d.still }));
    Ok(o)
}
/// A document out of a file that is all there, by its name.
pub(super) fn read(name: &str, bytes: Vec<u8>) -> Read {
    let title = name.rsplit_once('.').map_or(name, |n| n.0);
    if kalka_web::is_picture(name) {
        return kalka_web::from_picture(name, bytes).map(Opened::new).map_err(|w| Bad(w.to_string()));
    }
    match &*name[title.len()..].to_ascii_lowercase() {
        ".kalka" => kalka_files::from_bytes(title, &bytes),
        // Without the pictures that were beside it.
        ".pen" => kalka_pen::read(title, &bytes, &|_| None, &|i| Iconify::default().all(i)),
        ".penpot" => kalka_penpot::read(title, &bytes),
        ".xd" => kalka_xd::read(title, &bytes),
        ".sketch" => kalka_sketch::read(title, &bytes),
        _ => kalka_fig::read(title, &bytes),
    }
    .map(Opened::new)
}

/// What to answer when the work itself broke.
fn failure(j: &Job) -> Option<Answer> {
    let why = || Bad("Kalka could not read this file.".into());
    Some(match j {
        Job::Open(p) => Answer::Opened(p.clone(), Err(why())),
        Job::Reload { tab, .. } => Answer::Reloaded(*tab, Err(why())),
        Job::Save { tab, .. } => Answer::Saved { tab: *tab, to: Err(NotSaved::Bad(Bad("The document could not be written.".into()))) },
        Job::Keep { tab, .. } => Answer::Kept(*tab, false),
        Job::PutAway { tab, rev, .. } => Answer::PutAway { tab: *tab, rev: *rev, done: None },
        Job::OpenDraft(l) => Answer::Restored(l.clone(), Err(why())),
        Job::Restore(l) => Answer::Restored(l.clone(), Err(why())),
        Job::Mark => Answer::Done,
        Job::Rescue(_) | Job::Watch(..) | Job::Forget(_) | Job::Discard(_) | Job::Drafts | Job::CopyDraft(..) | Job::Do(_) => return None,
    })
}
