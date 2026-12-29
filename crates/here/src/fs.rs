// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A disk in memory, for a page of a browser: what the app asks of `std::fs`, under the same names. It has no links and
//! no rights. What is written under [`GIVEN`] is for the person: the page takes it with [`given`].
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::io::{self, Error, ErrorKind, Read, Result, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

pub use super::GIVEN;

#[derive(Clone)]
struct Kept {
    bytes: Arc<Mutex<Vec<u8>>>,
    /// Milliseconds since 1970.
    changed: Arc<Mutex<u64>>,
}
#[derive(Clone)]
enum Node {
    Dir,
    File(Kept),
}
#[derive(Default)]
struct Disk {
    all: BTreeMap<PathBuf, Node>,
    given: Vec<PathBuf>,
}
static DISK: Mutex<Option<Disk>> = Mutex::new(None);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}
fn disk<T>(f: impl FnOnce(&mut Disk) -> T) -> T {
    f(lock(&DISK).get_or_insert_default())
}
fn now() -> u64 {
    crate::SystemTime::now().duration_since(crate::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}
fn none() -> Error {
    ErrorKind::NotFound.into()
}
/// From the root, without `.` nor `..`.
fn flat(p: &Path) -> PathBuf {
    let mut out = PathBuf::from("/");
    for c in p.components() {
        match c {
            Component::Normal(n) => out.push(n),
            Component::ParentDir => _ = out.pop(),
            _ => {}
        }
    }
    out
}
impl Disk {
    fn node(&self, p: &Path) -> Option<Node> {
        if p == Path::new("/") || p == Path::new(GIVEN) { Some(Node::Dir) } else { self.all.get(p).cloned() }
    }
    fn is_dir(&self, p: &Path) -> bool {
        matches!(self.node(p), Some(Node::Dir))
    }
    /// What is under a folder, itself left out.
    fn under(&self, p: &Path) -> Vec<PathBuf> {
        self.all.range(p.to_path_buf()..).map(|a| a.0).skip_while(|a| *a == p).take_while(|a| a.starts_with(p)).cloned().collect()
    }
    fn wrote(&mut self, p: &Path) {
        if p.starts_with(GIVEN) && !self.given.iter().any(|g| g == p) {
            self.given.push(p.into())
        }
    }
}

/// What was saved for the person since the last time: the name of each file, and what is in it. They leave the disk's list
/// of news, not the disk: the app may write in them again.
pub fn given() -> Vec<(String, Vec<u8>)> {
    let all = disk(|d| std::mem::take(&mut d.given));
    // One written beside its place, then moved to it, is gone from there.
    all.into_iter().filter_map(|p| Some((p.file_name()?.to_string_lossy().into_owned(), read(&p).ok()?))).collect()
}

#[derive(Clone, Debug)]
pub struct Metadata {
    dir: bool,
    len: u64,
    changed: u64,
}
impl Metadata {
    pub fn is_dir(&self) -> bool {
        self.dir
    }
    pub fn is_file(&self) -> bool {
        !self.dir
    }
    pub fn is_symlink(&self) -> bool {
        false
    }
    #[allow(clippy::len_without_is_empty)]
    pub fn len(&self) -> u64 {
        self.len
    }
    pub fn modified(&self) -> Result<SystemTime> {
        Ok(SystemTime::UNIX_EPOCH + Duration::from_millis(self.changed))
    }
    pub fn file_type(&self) -> Metadata {
        self.clone()
    }
}
pub type FileType = Metadata;

pub fn metadata(p: impl AsRef<Path>) -> Result<Metadata> {
    match disk(|d| d.node(&flat(p.as_ref()))).ok_or_else(none)? {
        Node::Dir => Ok(Metadata { dir: true, len: 0, changed: 0 }),
        Node::File(k) => Ok(Metadata { dir: false, len: lock(&k.bytes).len() as u64, changed: *lock(&k.changed) }),
    }
}
pub fn symlink_metadata(p: impl AsRef<Path>) -> Result<Metadata> {
    metadata(p)
}
pub fn canonicalize(p: impl AsRef<Path>) -> Result<PathBuf> {
    let p = flat(p.as_ref());
    metadata(&p).map(|_| p)
}
pub fn exists(p: impl AsRef<Path>) -> Result<bool> {
    Ok(metadata(p).is_ok())
}

pub fn read(p: impl AsRef<Path>) -> Result<Vec<u8>> {
    match disk(|d| d.node(&flat(p.as_ref()))).ok_or_else(none)? {
        Node::Dir => Err(ErrorKind::IsADirectory.into()),
        Node::File(k) => Ok(lock(&k.bytes).clone()),
    }
}
pub fn read_to_string(p: impl AsRef<Path>) -> Result<String> {
    String::from_utf8(read(p)?).map_err(|_| ErrorKind::InvalidData.into())
}
pub fn write(p: impl AsRef<Path>, bytes: impl AsRef<[u8]>) -> Result<()> {
    File::create(p)?.write_all(bytes.as_ref())
}
pub fn copy(from: impl AsRef<Path>, to: impl AsRef<Path>) -> Result<u64> {
    let b = read(from)?;
    write(to, &b).map(|()| b.len() as u64)
}
pub fn rename(from: impl AsRef<Path>, to: impl AsRef<Path>) -> Result<()> {
    let (from, to) = (flat(from.as_ref()), flat(to.as_ref()));
    disk(|d| {
        if !to.parent().is_some_and(|p| d.is_dir(p)) {
            return Err(none());
        }
        let node = d.all.remove(&from).ok_or_else(none)?;
        let file = matches!(node, Node::File(_));
        for p in d.under(&from) {
            if let (Some(n), Ok(rest)) = (d.all.remove(&p), p.strip_prefix(&from)) {
                d.all.insert(to.join(rest), n);
            }
        }
        d.all.insert(to.clone(), node);
        if file {
            d.wrote(&to)
        }
        Ok(())
    })
}
pub fn remove_file(p: impl AsRef<Path>) -> Result<()> {
    let p = flat(p.as_ref());
    disk(|d| match d.all.get(&p) {
        Some(Node::File(_)) => Ok(_ = d.all.remove(&p)),
        Some(Node::Dir) => Err(ErrorKind::IsADirectory.into()),
        None => Err(none()),
    })
}
pub fn remove_dir(p: impl AsRef<Path>) -> Result<()> {
    let p = flat(p.as_ref());
    disk(|d| {
        if !d.under(&p).is_empty() {
            return Err(ErrorKind::DirectoryNotEmpty.into());
        }
        d.all.remove(&p).map(drop).ok_or_else(none)
    })
}
pub fn remove_dir_all(p: impl AsRef<Path>) -> Result<()> {
    let p = flat(p.as_ref());
    disk(|d| {
        for u in d.under(&p) {
            d.all.remove(&u);
        }
        d.all.remove(&p).map(drop).ok_or_else(none)
    })
}
pub fn create_dir(p: impl AsRef<Path>) -> Result<()> {
    DirBuilder::new().create(p)
}
pub fn create_dir_all(p: impl AsRef<Path>) -> Result<()> {
    DirBuilder::new().recursive(true).create(p)
}

#[derive(Default)]
pub struct DirBuilder(bool);
impl DirBuilder {
    pub fn new() -> DirBuilder {
        DirBuilder(false)
    }
    pub fn recursive(&mut self, all: bool) -> &mut DirBuilder {
        self.0 = all;
        self
    }
    pub fn create(&self, p: impl AsRef<Path>) -> Result<()> {
        let p = flat(p.as_ref());
        disk(|d| {
            if !self.0 {
                if d.node(&p).is_some() {
                    return Err(ErrorKind::AlreadyExists.into());
                }
                if !p.parent().is_some_and(|p| d.is_dir(p)) {
                    return Err(none());
                }
            }
            for a in p.ancestors() {
                match d.node(a) {
                    None => _ = d.all.insert(a.into(), Node::Dir),
                    Some(Node::File(_)) => return Err(ErrorKind::NotADirectory.into()),
                    Some(Node::Dir) => {}
                }
            }
            Ok(())
        })
    }
}

#[derive(Clone, Debug)]
pub struct DirEntry(PathBuf);
impl DirEntry {
    pub fn path(&self) -> PathBuf {
        self.0.clone()
    }
    pub fn file_name(&self) -> OsString {
        self.0.file_name().unwrap_or_default().into()
    }
    pub fn metadata(&self) -> Result<Metadata> {
        metadata(&self.0)
    }
    pub fn file_type(&self) -> Result<FileType> {
        metadata(&self.0)
    }
}
pub type ReadDir = std::vec::IntoIter<Result<DirEntry>>;
pub fn read_dir(p: impl AsRef<Path>) -> Result<ReadDir> {
    let p = flat(p.as_ref());
    disk(|d| match d.node(&p) {
        Some(Node::Dir) => Ok(d.under(&p).into_iter().filter(|u| u.parent() == Some(&*p)).map(|u| Ok(DirEntry(u))).collect::<Vec<_>>().into_iter()),
        Some(Node::File(_)) => Err(ErrorKind::NotADirectory.into()),
        None => Err(none()),
    })
}

#[derive(Clone, Debug, Default)]
pub struct OpenOptions {
    write: bool,
    append: bool,
    truncate: bool,
    create: bool,
    new: bool,
}
impl OpenOptions {
    pub fn new() -> OpenOptions {
        OpenOptions::default()
    }
    pub fn read(&mut self, _: bool) -> &mut Self {
        self
    }
    pub fn write(&mut self, y: bool) -> &mut Self {
        self.write = y;
        self
    }
    pub fn append(&mut self, y: bool) -> &mut Self {
        self.append = y;
        self
    }
    pub fn truncate(&mut self, y: bool) -> &mut Self {
        self.truncate = y;
        self
    }
    pub fn create(&mut self, y: bool) -> &mut Self {
        self.create = y;
        self
    }
    pub fn create_new(&mut self, y: bool) -> &mut Self {
        self.new = y;
        self
    }
    pub fn open(&self, p: impl AsRef<Path>) -> Result<File> {
        let p = flat(p.as_ref());
        let kept = disk(|d| match d.node(&p) {
            Some(_) if self.new => Err(ErrorKind::AlreadyExists.into()),
            Some(Node::Dir) => Err(ErrorKind::IsADirectory.into()),
            Some(Node::File(k)) => Ok(k),
            None if !(self.create || self.new) => Err(none()),
            None if !p.parent().is_some_and(|p| d.is_dir(p)) => Err(none()),
            None => {
                let k = Kept { bytes: Arc::default(), changed: Arc::new(Mutex::new(now())) };
                d.all.insert(p.clone(), Node::File(k.clone()));
                Ok(k)
            }
        })?;
        let writes = self.write || self.append;
        if self.truncate && writes {
            lock(&kept.bytes).clear();
            *lock(&kept.changed) = now()
        }
        Ok(File { path: p, kept, at: Mutex::new(0), writes, append: self.append })
    }
}

pub struct File {
    path: PathBuf,
    kept: Kept,
    at: Mutex<u64>,
    writes: bool,
    append: bool,
}
impl File {
    pub fn open(p: impl AsRef<Path>) -> Result<File> {
        OpenOptions::new().open(p)
    }
    pub fn create(p: impl AsRef<Path>) -> Result<File> {
        OpenOptions::new().write(true).create(true).truncate(true).open(p)
    }
    pub fn create_new(p: impl AsRef<Path>) -> Result<File> {
        OpenOptions::new().write(true).create_new(true).open(p)
    }
    pub fn options() -> OpenOptions {
        OpenOptions::new()
    }
    pub fn metadata(&self) -> Result<Metadata> {
        Ok(Metadata { dir: false, len: lock(&self.kept.bytes).len() as u64, changed: *lock(&self.kept.changed) })
    }
    pub fn set_len(&self, n: u64) -> Result<()> {
        lock(&self.kept.bytes).resize(n as usize, 0);
        Ok(())
    }
    pub fn sync_all(&self) -> Result<()> {
        Ok(())
    }
    pub fn sync_data(&self) -> Result<()> {
        Ok(())
    }
    // Nobody else is there to share it with.
    pub fn lock(&self) -> Result<()> {
        Ok(())
    }
    pub fn try_lock_shared(&self) -> std::result::Result<(), std::fs::TryLockError> {
        Ok(())
    }
    pub fn try_lock(&self) -> std::result::Result<(), std::fs::TryLockError> {
        Ok(())
    }
}
impl Drop for File {
    fn drop(&mut self) {
        if self.writes {
            disk(|d| d.wrote(&self.path))
        }
    }
}
impl Read for &File {
    fn read(&mut self, out: &mut [u8]) -> Result<usize> {
        let (all, mut at) = (lock(&self.kept.bytes), lock(&self.at));
        let rest = all.get(*at as usize..).unwrap_or_default();
        let n = rest.len().min(out.len());
        out[..n].copy_from_slice(&rest[..n]);
        *at += n as u64;
        Ok(n)
    }
}
impl Write for &File {
    fn write(&mut self, new: &[u8]) -> Result<usize> {
        if !self.writes {
            return Err(ErrorKind::PermissionDenied.into());
        }
        let (mut all, mut at) = (lock(&self.kept.bytes), lock(&self.at));
        let from = if self.append { all.len() } else { *at as usize };
        let to = from + new.len();
        if all.len() < to {
            all.resize(to, 0)
        }
        all[from..to].copy_from_slice(new);
        *at = to as u64;
        *lock(&self.kept.changed) = now();
        Ok(new.len())
    }
    fn flush(&mut self) -> Result<()> {
        Ok(())
    }
}
impl Seek for &File {
    fn seek(&mut self, to: SeekFrom) -> Result<u64> {
        let (len, mut at) = (lock(&self.kept.bytes).len() as u64, lock(&self.at));
        let new = match to {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::End(n) => len.checked_add_signed(n),
            SeekFrom::Current(n) => at.checked_add_signed(n),
        };
        *at = new.ok_or(io::Error::from(ErrorKind::InvalidInput))?;
        Ok(*at)
    }
}
impl Read for File {
    fn read(&mut self, out: &mut [u8]) -> Result<usize> {
        (&*self).read(out)
    }
}
impl Write for File {
    fn write(&mut self, new: &[u8]) -> Result<usize> {
        (&*self).write(new)
    }
    fn flush(&mut self) -> Result<()> {
        Ok(())
    }
}
impl Seek for File {
    fn seek(&mut self, to: SeekFrom) -> Result<u64> {
        (&*self).seek(to)
    }
}
