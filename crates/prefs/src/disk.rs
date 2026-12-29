// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The thread that writes. The window never waits for a disk.
use serde_json::{Map, Value};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex};
use kalka_here::thread::JoinHandle;

enum Job {
    /// Changes these values of a JSON file, and leaves the others as they are now.
    Merge(&'static str, Map<String, Value>),
    Append(&'static str, String),
    Write(&'static str, Vec<u8>),
    Remove(&'static str),
    Done(Sender<()>),
}

/// The app's own folder. Clones share the thread; the last one to go waits for it to finish.
#[derive(Clone)]
pub struct Disk(Option<Arc<Shared>>);

struct Shared {
    folder: PathBuf,
    jobs: Option<Sender<Job>>,
    thread: Option<JoinHandle<()>>,
    problem: Arc<Mutex<Option<String>>>,
}

impl Drop for Shared {
    fn drop(&mut self) {
        self.jobs = None;
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

impl Disk {
    pub(crate) fn nowhere() -> Disk {
        Disk(None)
    }
    pub(crate) fn new(folder: PathBuf, wake: Arc<dyn Fn() + Send + Sync>) -> Disk {
        let (jobs, todo) = channel();
        let problem = Arc::new(Mutex::new(None));
        let (at, tell) = (folder.clone(), problem.clone());
        let thread = kalka_here::line::each(kalka_here::thread::Builder::new().name("own folder".into()), todo, move || move |j, _: &_| work(&at, j, &tell, &*wake)).ok();
        Disk(Some(Arc::new(Shared { folder, jobs: Some(jobs), thread, problem })))
    }

    /// Where it is, for a file too large to go through [`Disk::write`]. None in tests that write nothing.
    pub fn place(&self) -> Option<&Path> {
        self.0.as_ref().map(|s| s.folder.as_path())
    }
    pub fn read(&self, file: &str) -> Option<Vec<u8>> {
        kalka_here::fs::read(self.0.as_ref()?.folder.join(file)).ok()
    }
    /// Writes a whole file, soon.
    pub fn write(&self, file: &'static str, bytes: Vec<u8>) {
        self.job(Job::Write(file, bytes))
    }
    pub fn remove(&self, file: &'static str) {
        self.job(Job::Remove(file))
    }
    pub(crate) fn merge(&self, file: &'static str, changes: Map<String, Value>) {
        self.job(Job::Merge(file, changes))
    }
    pub(crate) fn append(&self, file: &'static str, line: String) {
        self.job(Job::Append(file, line))
    }
    /// Puts aside a file that cannot be read, rather than writing over it.
    pub(crate) fn set_aside(&self, file: &str) {
        if let Some(s) = &self.0 {
            let _ = kalka_here::fs::rename(s.folder.join(file), s.folder.join(format!("{file}.broken")));
        }
    }
    fn job(&self, j: Job) {
        if let Some(tx) = self.0.as_ref().and_then(|s| s.jobs.as_ref()) {
            let _ = tx.send(j);
        }
    }
    /// Waits until everything asked so far is written.
    pub fn finish(&self) {
        let (tx, rx) = channel();
        self.job(Job::Done(tx));
        let _ = kalka_here::line::answer(&rx);
    }
    /// Why something could not be written, once.
    pub fn problem(&self) -> Option<String> {
        self.0.as_ref()?.problem.lock().ok()?.take()
    }
}

fn work(folder: &Path, j: Job, problem: &Mutex<Option<String>>, wake: &dyn Fn()) -> bool {
    {
        let done = match j {
            Job::Done(tx) => {
                let _ = tx.send(());
                return true;
            }
            Job::Merge(f, m) => merge(folder, f, m),
            Job::Append(f, line) => append(folder, f, &line),
            Job::Write(f, b) => ready(folder).and_then(|()| replace(&folder.join(f), &b)),
            Job::Remove(f) => match kalka_here::fs::remove_file(folder.join(f)) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
                _ => Ok(()),
            },
        };
        if let Err(e) = done {
            if let Ok(mut p) = problem.lock() {
                *p = Some(e.to_string())
            }
            wake()
        }
    }
    true
}

/// The folder is there, and for this person alone.
fn ready(folder: &Path) -> std::io::Result<()> {
    let mut b = kalka_here::fs::DirBuilder::new();
    b.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut b, 0o700);
    b.create(folder)
}

/// The file is the old one or the new one, never half of it, whatever happens meanwhile.
fn replace(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let new = path.with_extension(format!("{}.new", kalka_here::run_number()));
    let written = kalka_here::fs::File::create(&new).and_then(|mut f| f.write_all(bytes).and_then(|()| f.sync_all())).and_then(|()| kalka_here::fs::rename(&new, path));
    if written.is_err() {
        let _ = kalka_here::fs::remove_file(&new);
    }
    written
}

fn merge(folder: &Path, file: &str, changes: Map<String, Value>) -> std::io::Result<()> {
    ready(folder)?;
    // One window at a time reads and writes. Dropping the file opens the lock, a crash too.
    let lock = kalka_here::fs::File::create(folder.join(format!("{file}.lock")))?;
    lock.lock()?;
    let path = folder.join(file);
    let mut all = match kalka_here::fs::read(&path) {
        Ok(b) => serde_json::from_slice::<Map<String, Value>>(&b).unwrap_or_default(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Map::new(),
        // Nothing is written over settings that are there and cannot be read now.
        Err(e) => return Err(e),
    };
    all.extend(changes);
    let mut out = serde_json::to_vec_pretty(&all)?;
    out.push(b'\n');
    replace(&path, &out)
}

fn append(folder: &Path, file: &str, line: &str) -> std::io::Result<()> {
    ready(folder)?;
    // In one write: lines of two windows do not mix.
    kalka_here::fs::OpenOptions::new().create(true).append(true).open(folder.join(file))?.write_all(format!("{line}\n").as_bytes())
}
