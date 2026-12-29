// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The versions Kalka keeps on this computer while a document is edited: a folder for each document,
//! named after where it is saved, with a `.kalka` and a note for each version.
use kalka_doc::Doc;
use kalka_files::{Added, Bad, Copy, Folder, sha1_hex};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum KeptKind {
    /// Kept while the document was edited.
    Auto,
    Named,
    /// What there was before a version was brought back.
    Before,
}
impl KeptKind {
    const ALL: [(KeptKind, &str); 3] = [(KeptKind::Auto, "auto"), (KeptKind::Named, "named"), (KeptKind::Before, "restore")];
    fn word(self) -> &'static str {
        Self::ALL.iter().find(|k| k.0 == self).map_or("auto", |k| k.1)
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct KeptVersion {
    pub id: String,
    /// Seconds since 1970.
    pub at: u64,
    pub kind: KeptKind,
    /// The name given to it.
    pub name: String,
    pub bytes: u64,
}

/// A document keeps no more than this: those nobody named go first, the oldest before the others.
const MOST: usize = 50;
const MOST_BYTES: u64 = 1 << 30;

/// The versions of a document never saved are kept this long, for when the app stopped by accident.
const LOST: std::time::Duration = std::time::Duration::from_secs(30 * 86_400);

/// Where versions are kept. A document goes by a key: its path, or `new:` and a word of the app's own while
/// it has none.
pub struct Kept {
    base: PathBuf,
}

impl Kept {
    pub fn new(base: impl Into<PathBuf>) -> Kept {
        Kept { base: base.into() }
    }
    fn dir(&self, key: &str) -> PathBuf {
        let of = sha1_hex(key.as_bytes());
        self.base.join(if key.starts_with("new:") { format!("new-{of}") } else { of })
    }
    /// Forgets what no document goes by any more: those never saved, a month later.
    pub fn tidy(&self) {
        for e in kalka_here::fs::read_dir(&self.base).into_iter().flatten().flatten() {
            let old = e.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|a| a > LOST));
            if old && e.file_name().to_string_lossy().starts_with("new-") {
                let _ = kalka_here::fs::remove_dir_all(e.path());
            }
        }
    }
    /// Forgets a document closed without ever being saved.
    pub fn drop_new(&self, key: &str) {
        if key.starts_with("new:") {
            let _ = kalka_here::fs::remove_dir_all(self.dir(key));
        }
    }

    /// The versions of a document, the newest first.
    pub fn of(&self, key: &str) -> Vec<KeptVersion> {
        let dir = self.dir(key);
        let mut all: Vec<KeptVersion> = kalka_here::fs::read_dir(&dir).into_iter().flatten().flatten().filter_map(|e| read_note(&e.path())).collect();
        all.sort_by(|a, b| b.id.cmp(&a.id));
        all
    }

    /// Keeps a document as it is now. `from` is its place, whose files the version needs too. A version
    /// that says the same as the last one is not kept twice: `None`, and a name given then goes to the last.
    pub fn keep(&self, key: &str, kind: KeptKind, name: &str, from: &Folder, copy: &Copy, added: &Added) -> Result<Option<KeptVersion>, Bad> {
        let bad = |e: std::io::Error| Bad(format!("This version could not be kept: {e}"));
        let dir = self.dir(key);
        kalka_here::fs::create_dir_all(&dir).map_err(bad)?;
        let now = kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).unwrap_or_default();
        let all = self.of(key);
        let id = format!("{:020}", now.as_nanos().max(all.first().and_then(|v| v.id.parse::<u128>().ok()).map_or(0, |v| v + 1)));
        let new = dir.join(format!("{id}.new.kalka"));
        let _ = kalka_here::fs::remove_file(&new);
        from.save_as(copy, added, &new)?;
        let bytes = kalka_here::fs::read(&new).map_err(bad)?;
        let print = sha1_hex(&bytes);
        let one = KeptVersion { id: id.clone(), at: now.as_secs(), kind, name: name.trim().into(), bytes: bytes.len() as u64 };
        if let Some(last) = all.first().filter(|l| print_of(&dir, &l.id).as_deref() == Some(&print)) {
            let _ = kalka_here::fs::remove_file(&new);
            if kind == KeptKind::Named {
                write_note(&dir, &KeptVersion { id: last.id.clone(), bytes: last.bytes, ..one }, &print).map_err(bad)?
            }
            return Ok(None);
        }
        kalka_here::fs::rename(&new, dir.join(format!("{id}.kalka"))).map_err(bad)?;
        write_note(&dir, &one, &print).map_err(bad)?;
        for v in stale(&self.of(key)) {
            self.forget(key, &v)
        }
        Ok(Some(one))
    }

    /// Reads a version, to look at, to compare or to bring back.
    pub fn open(&self, key: &str, id: &str) -> Result<(Doc, Folder), Bad> {
        if !is_id(id) {
            return Err(Bad("This is not a version.".into()));
        }
        kalka_files::open(&self.dir(key).join(format!("{id}.kalka")))
    }
    /// Where a version is, to draw it.
    pub fn place(&self, key: &str, id: &str) -> PathBuf {
        self.dir(key).join(format!("{id}.kalka"))
    }
    pub fn rename(&self, key: &str, id: &str, name: &str) -> std::io::Result<()> {
        let dir = self.dir(key);
        let Some((v, print)) = self.of(key).into_iter().find(|v| v.id == id).and_then(|v| Some((v, print_of(&dir, id)?))) else { return Ok(()) };
        let kind = if name.trim().is_empty() { KeptKind::Auto } else { KeptKind::Named };
        write_note(&dir, &KeptVersion { kind, name: name.trim().into(), ..v }, &print)
    }
    pub fn forget(&self, key: &str, id: &str) {
        if is_id(id) {
            for end in ["json", "kalka"] {
                let _ = kalka_here::fs::remove_file(self.dir(key).join(format!("{id}.{end}")));
            }
        }
    }
    /// A document saved for the first time, or elsewhere: its versions go with it.
    pub fn carry(&self, from: &str, to: &str) {
        let (old, new) = (self.dir(from), self.dir(to));
        if old == new || !kalka_here::is_dir(&old) || kalka_here::fs::create_dir_all(&new).is_err() {
            return;
        }
        for e in kalka_here::fs::read_dir(&old).into_iter().flatten().flatten() {
            let _ = kalka_here::fs::rename(e.path(), new.join(e.file_name()));
        }
        let _ = kalka_here::fs::remove_dir(old);
    }
}

fn is_id(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit())
}

/// The versions there are too many of, given all of them, the newest first.
fn stale(all: &[KeptVersion]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let (mut left, mut bytes) = (all.len(), all.iter().map(|v| v.bytes).sum::<u64>());
    for named in [false, true] {
        for v in all.iter().skip(1).rev().filter(|v| (v.kind == KeptKind::Named) == named) {
            // What someone named never goes for its weight.
            if left > MOST || !named && bytes > MOST_BYTES {
                (left, bytes) = (left - 1, bytes - v.bytes);
                out.push(v.id.clone())
            }
        }
    }
    out
}

fn write_note(dir: &Path, v: &KeptVersion, print: &str) -> std::io::Result<()> {
    let note = json!({ "at": v.at, "kind": v.kind.word(), "name": v.name, "bytes": v.bytes, "print": print });
    let new = dir.join(format!("{}.part", v.id));
    kalka_here::fs::write(&new, note.to_string())?;
    kalka_here::fs::rename(new, dir.join(format!("{}.json", v.id)))
}
fn note(dir: &Path, id: &str) -> Option<Value> {
    serde_json::from_slice(&kalka_here::fs::read(dir.join(format!("{id}.json"))).ok()?).ok()
}
fn print_of(dir: &Path, id: &str) -> Option<String> {
    Some(note(dir, id)?.get("print")?.as_str()?.into())
}
fn read_note(at: &Path) -> Option<KeptVersion> {
    let id = at.file_name()?.to_str()?.strip_suffix(".json").filter(|i| is_id(i))?;
    let v = note(at.parent()?, id)?;
    if !kalka_here::is_file(at.with_extension("kalka")) {
        return None;
    }
    let kind = v.get("kind").and_then(Value::as_str).unwrap_or("");
    Some(KeptVersion {
        id: id.into(),
        at: v.get("at")?.as_u64()?,
        kind: KeptKind::ALL.iter().find(|k| k.1 == kind).map_or(KeptKind::Auto, |k| k.0),
        name: v.get("name").and_then(Value::as_str).unwrap_or("").into(),
        bytes: v.get("bytes").and_then(Value::as_u64).unwrap_or(0),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_oldest_nobody_named_go_first() {
        let v = |i: u64, kind, bytes| KeptVersion { id: i.to_string(), at: i, kind, name: String::new(), bytes };
        let mut all: Vec<_> = (0..52).rev().map(|i| v(i, KeptKind::Auto, 1)).collect();
        assert_eq!(stale(&all), ["0", "1"]);
        all[51].kind = KeptKind::Named;
        assert_eq!(stale(&all), ["1", "2"]);
        assert_eq!(stale(&[v(3, KeptKind::Auto, MOST_BYTES), v(2, KeptKind::Named, 9), v(1, KeptKind::Auto, 9)]), ["1"]);
        assert!(stale(&[v(3, KeptKind::Auto, MOST_BYTES + 1)]).is_empty());
        let named: Vec<_> = (0..51).rev().map(|i| v(i, KeptKind::Named, 1)).collect();
        assert_eq!(stale(&named), ["0"]);
    }
}
