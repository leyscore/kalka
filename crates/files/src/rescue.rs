// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Copies of unsaved work, in the app's own folder, for after a crash. Each run of the app has a folder
//! there that it locks: one nobody holds any more was left by a run that did not end well.
//!
//! Drafts are there too, in a folder of their own: documents the person closed without ever saving them.
use crate::place::Added;
use crate::{Bad, Copy, Folder, bad};
use kalka_doc::Doc;
use serde_json::{Value, json};
use kalka_here::fs::File;
use std::path::{Path, PathBuf};
use kalka_here::{SystemTime, UNIX_EPOCH};

pub struct Rescue {
    base: PathBuf,
    /// This run's own.
    dir: PathBuf,
    _lock: File,
}

/// Unsaved work an earlier run left.
#[derive(Clone, Debug, PartialEq)]
pub struct Left {
    pub name: String,
    /// Where the document is saved, if it ever was.
    pub path: Option<PathBuf>,
    /// Seconds since 1970.
    pub at: u64,
    pub bytes: u64,
    /// Its copy, a folder.
    pub copy: PathBuf,
}

const LOCK: &str = "lock";

fn note_of(copy: &Path) -> PathBuf {
    copy.with_extension("json")
}
/// What was said with agents about a document that has no place, beside its copy.
fn talks_of(copy: &Path) -> PathBuf {
    copy.with_extension("talks")
}

impl Rescue {
    /// Starts a run's folder in `base`, made when it is not there.
    pub fn start(base: &Path) -> std::io::Result<Rescue> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
        let dir = base.join(format!("{}-{}", now.as_nanos(), kalka_here::run_number()));
        kalka_here::fs::create_dir_all(&dir)?;
        let lock = File::create(dir.join(LOCK))?;
        lock.lock()?;
        Ok(Rescue { base: base.into(), dir, _lock: lock })
    }

    /// What runs that ended badly left, the last changed first.
    pub fn left(&self) -> Vec<Left> {
        let mut out = vec![];
        for run in kalka_here::fs::read_dir(&self.base).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| kalka_here::is_dir(&p) && *p != self.dir && *p != self.drafts_folder()) {
            // Another run of the app, still open.
            if File::open(run.join(LOCK)).is_ok_and(|f| f.try_lock_shared().is_err()) {
                continue;
            }
            let copies: Vec<Left> = kalka_here::fs::read_dir(&run).into_iter().flatten().flatten().filter_map(|e| read_note(&e.path())).collect();
            if copies.is_empty() {
                let _ = kalka_here::fs::remove_dir_all(&run);
            }
            out.extend(copies)
        }
        out.sort_by_key(|l| std::cmp::Reverse(l.at));
        out
    }

    /// Keeps a document as it is now, over its last copy. `from` is where it is saved, if it is.
    pub fn keep(&self, number: u64, name: &str, from: Option<&Folder>, copy: &Copy, added: &Added) -> Result<(), Bad> {
        write_copy(&self.dir.join(number.to_string()), name, from, copy, added)
    }

    /// Keeps what was said about the document with this number beside its copy.
    pub fn keep_talks(&self, number: u64, talks: &[u8]) {
        self.say(&self.dir.join(number.to_string()), talks)
    }
    /// The same for a copy that `put_away` gave. Not worth losing the document for: nothing is told.
    pub fn say(&self, copy: &Path, talks: &[u8]) {
        if copy.starts_with(&self.base) && kalka_here::fs::write(talks_of(copy).with_extension("talks.new"), talks).is_ok() {
            let _ = kalka_here::fs::rename(talks_of(copy).with_extension("talks.new"), talks_of(copy));
        }
    }
    /// What was said about a document that left a copy.
    pub fn talks(l: &Left) -> Option<Vec<u8>> {
        kalka_here::fs::read(talks_of(&l.copy)).ok()
    }

    /// The document is saved, or closed.
    pub fn forget(&self, number: u64) {
        drop_copy(&self.dir.join(number.to_string()))
    }
    /// Throws away what an earlier run left.
    pub fn discard(&self, l: &Left) {
        if l.copy.starts_with(&self.base) {
            drop_copy(&l.copy)
        }
    }

    fn drafts_folder(&self) -> PathBuf {
        self.base.join(DRAFTS)
    }
    /// The documents closed without a place, the last one first.
    pub fn drafts(&self) -> Vec<Left> {
        let mut all: Vec<Left> = kalka_here::fs::read_dir(self.drafts_folder()).into_iter().flatten().flatten().filter_map(|e| read_note(&e.path())).collect();
        all.sort_by_key(|l| std::cmp::Reverse(l.at));
        all
    }
    /// Keeps a document that has no place, until the person opens it again or throws it away. Gives where.
    pub fn put_away(&self, name: &str, copy: &Copy, added: &Added) -> Result<PathBuf, Bad> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
        let to = self.drafts_folder().join(format!("{}-{}", now.as_nanos(), kalka_here::run_number()));
        kalka_here::fs::create_dir_all(self.drafts_folder()).map_err(|e| Bad(e.to_string()))?;
        let done = write_copy(&to, name, None, copy, added);
        if done.is_err() {
            drop_copy(&to)
        }
        done.map(|_| to)
    }
    /// Makes a draft this run's own, for no other window to open it too. `None` when one just did.
    pub fn take_draft(&self, l: &Left) -> Option<Left> {
        let to = self.dir.join(format!("draft-{}", l.copy.file_name()?.to_string_lossy()));
        if !l.copy.starts_with(self.drafts_folder()) || !move_copy(&l.copy, &to) {
            return None;
        }
        Some(Left { copy: to, ..l.clone() })
    }
    /// It could not be opened: it stays a draft.
    pub fn put_back(&self, l: &Left) {
        if let Some(n) = l.copy.file_name().and_then(|n| n.to_str()?.strip_prefix("draft-")) {
            move_copy(&l.copy, &self.drafts_folder().join(n));
        }
    }

    /// Opens a copy as the document was: unsaved, with its place, and the files the place lacks.
    pub fn restore(&self, l: &Left) -> Result<(Doc, Folder, Added), Bad> {
        let (mut d, copy) = crate::open(&l.copy)?;
        d.name = l.name.clone();
        d.mark_unsaved();
        let Ok(Value::Object(note)) = serde_json::from_slice(&kalka_here::fs::read(note_of(&l.copy)).unwrap_or_default()) else { return bad("This document could not be brought back.") };
        let mut added = Added::new();
        for file in copy.all() {
            if !copy.pages.contains(&file) && file != crate::PROJECT && file != crate::VARIABLES && d.sheets().iter().all(|s| s.file != file) && let Some(b) = copy.read(&file) {
                added.insert(file, b.into());
            }
        }
        let folder = l.path.as_ref().and_then(|p| Folder::look(p).ok()).map(|mut f| {
            f.raw = copy.raw.clone();
            f.pages = note.get("pages").and_then(Value::as_array).into_iter().flatten().filter_map(|p| p.as_str().map(String::from)).collect();
            // As the document was read: what others changed there since is noticed.
            if let Some(seen) = note.get("seen").and_then(Value::as_str).and_then(|s| s.parse().ok()) {
                f.seen = seen
            }
            f
        });
        // What `project.json` said is kept even when the document has no place, or lost it.
        Ok((d, folder.unwrap_or(Folder { raw: copy.raw, ..Folder::default() }), added))
    }

    /// The app closes. Work that is still not saved stays, for the next run to offer.
    pub fn end(self) {
        let dir = self.dir.clone();
        drop(self);
        if kalka_here::fs::read_dir(&dir).into_iter().flatten().flatten().all(|e| read_note(&e.path()).is_none()) {
            let _ = kalka_here::fs::remove_dir_all(dir);
        }
    }
}

const DRAFTS: &str = "drafts";

fn write_copy(to: &Path, name: &str, from: Option<&Folder>, copy: &Copy, added: &Added) -> Result<(), Bad> {
    let nowhere = Folder::default();
    let from = from.filter(|f| !f.is_nowhere()).ok_or(from.unwrap_or(&nowhere));
    // The files its own place has stay there: only what changed is copied.
    from.unwrap_or_else(|f| f).write(copy, added, to, false)?;
    let at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let bytes: usize = copy.pages.iter().flat_map(|p| &p.parts).map(|s| s.len()).sum::<usize>() + added.values().map(|b| b.len()).sum::<usize>();
    let note = json!({
        "name": name,
        "path": from.ok().map(|f| f.path.to_string_lossy()),
        "at": at,
        "bytes": bytes,
        "seen": from.ok().map(|f| f.seen.to_string()),
        "pages": from.ok().map(|f| f.pages.iter().cloned().collect::<Vec<_>>()),
    });
    let write = || {
        let new = to.with_extension("new");
        kalka_here::fs::write(&new, note.to_string())?;
        kalka_here::fs::rename(new, note_of(to))
    };
    write().map_err(|e: std::io::Error| Bad(e.to_string()))
}

fn read_note(at: &Path) -> Option<Left> {
    if !crate::ends_with(at, "json") {
        return None;
    }
    let copy = at.with_extension("");
    let v: Value = serde_json::from_slice(&kalka_here::fs::read(at).ok()?).ok()?;
    Some(Left {
        name: v.get("name")?.as_str()?.into(),
        path: v.get("path").and_then(Value::as_str).map(PathBuf::from),
        at: v.get("at")?.as_u64()?,
        bytes: v.get("bytes").and_then(Value::as_u64).unwrap_or(0),
        copy: kalka_here::is_dir(&copy).then_some(copy)?,
    })
}

/// The note goes last: a copy without one is nobody's.
fn move_copy(from: &Path, to: &Path) -> bool {
    if kalka_here::fs::rename(from, to).is_err() {
        return false;
    }
    let done = kalka_here::fs::rename(note_of(from), note_of(to)).is_ok();
    if done {
        let _ = kalka_here::fs::rename(talks_of(from), talks_of(to));
    } else {
        let _ = kalka_here::fs::rename(to, from);
    }
    done
}

fn drop_copy(copy: &Path) {
    let _ = kalka_here::fs::remove_file(note_of(copy));
    let _ = kalka_here::fs::remove_file(talks_of(copy));
    let _ = kalka_here::fs::remove_dir_all(copy);
}
