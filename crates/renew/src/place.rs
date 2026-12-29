// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the app is on this computer, and the room beside it where the next one waits.
use crate::{Why, is_newer};
use kalka_files::Index;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

/// The room, hidden. In it: `new` with the next app, `ready` that says its version once it is whole, `old` with the
/// one that was replaced, until the next start.
const ROOM: &str = ".kalka-update";
const READY: &str = "ready";

#[derive(Clone, Debug, PartialEq)]
pub enum Place {
    /// The app of a Mac, a folder that goes whole.
    Bundle(PathBuf),
    /// A folder with the program and those beside it, where other files may be.
    Folder(PathBuf),
    /// One file that holds all, an AppImage.
    Image(PathBuf),
}

/// The AppImage this app runs from. One that only started it, a terminal say, is not it.
pub(crate) fn image() -> Option<PathBuf> {
    let (file, inside) = (PathBuf::from(std::env::var_os("APPIMAGE")?), PathBuf::from(std::env::var_os("APPDIR")?));
    (file.is_file() && std::env::current_exe().ok()?.starts_with(inside.canonicalize().ok()?)).then_some(file)
}

pub(crate) struct Room {
    at: PathBuf,
    /// Held while something is fetched: another window waits its turn.
    _lock: File,
}

impl Place {
    /// Of the app that runs. None when it cannot be replaced there: the system runs a copy of it, or it was never put
    /// anywhere.
    pub fn of_this_app() -> Option<Place> {
        if let Some(f) = image() {
            return Some(Place::Image(f));
        }
        Place::around(&std::env::current_exe().ok()?.canonicalize().ok()?, cfg!(target_os = "macos"))
    }
    fn around(program: &Path, mac: bool) -> Option<Place> {
        let folder = program.parent()?;
        if !mac {
            return Some(Place::Folder(folder.into()));
        }
        // A Mac runs an app straight from a download out of a copy nobody can write in.
        if program.components().any(|c| c.as_os_str() == "AppTranslocation") {
            return None;
        }
        program.ancestors().find(|a| a.extension().is_some_and(|e| e == "app")).map(|a| Place::Bundle(a.into()))
    }
    fn beside(&self) -> Option<PathBuf> {
        match self {
            Place::Bundle(a) | Place::Image(a) => a.parent().map(|p| p.join(ROOM)),
            Place::Folder(f) => Some(f.join(ROOM)),
        }
    }
    pub(crate) fn room(&self) -> Result<Room, Why> {
        let at = self.beside().ok_or(Why::Locked)?;
        fs::create_dir_all(&at).map_err(|_| Why::Locked)?;
        let lock = File::create(at.join("lock")).map_err(|_| Why::Locked)?;
        // A program started at this instant holds a copy of it until it has begun.
        for left in (0..5).rev() {
            match lock.try_lock() {
                Ok(()) => break,
                Err(_) if left == 0 => return Err(Why::Busy),
                Err(_) => kalka_here::thread::sleep(std::time::Duration::from_millis(50)),
            }
        }
        Ok(Room { at, _lock: lock })
    }
    /// The version that waits, whole, to be put in place.
    pub fn waits(&self) -> Option<String> {
        let v = fs::read_to_string(self.beside()?.join(READY)).ok()?;
        is_newer(&v, "0.0.0").then_some(v)
    }
    /// At a start: takes away what the last change left, and a version that is no longer newer than this one. Gives the
    /// one that waits.
    pub fn tidy(&self, now: &str) -> Option<String> {
        let at = self.beside().filter(|r| r.is_dir())?;
        let room = self.room().ok()?;
        let _ = fs::remove_dir_all(at.join("old"));
        if let Some(v) = self.waits().filter(|v| is_newer(v, now)) {
            return Some(v);
        }
        drop(room);
        let _ = fs::remove_dir_all(at);
        None
    }

    /// Puts the version that waits in the place of this one, which goes on running until it ends. When something
    /// refuses, all is as it was.
    pub fn put(&self) -> Result<(), Why> {
        let room = self.room()?;
        // Another window did it.
        if self.waits().is_none() {
            return Ok(());
        }
        let (new, old) = (room.at.join("new"), room.at.join("old"));
        // Those of a change before this one: on Windows they stay while a window still runs them.
        let old = (0..100).map(|n| old.join(n.to_string())).find(|o| !o.exists()).ok_or(Why::Locked)?;
        fs::create_dir_all(&old)?;
        let moves: Vec<(PathBuf, PathBuf, PathBuf)> = match self {
            Place::Bundle(a) | Place::Image(a) => vec![(new.join("app"), a.clone(), old.join("app"))],
            Place::Folder(f) => {
                let mut all: Vec<_> = files_of(&new)?.into_iter().map(|n| (new.join(&n), f.join(&n), old.join(&n))).collect();
                // The app itself at the end: cut before it, the one that starts is the old one.
                all.sort_by_key(|m| m.0.file_stem().is_some_and(|s| s == "kalka"));
                all
            }
        };
        let mut done = vec![];
        for (from, to, aside) in moves {
            if let Err(e) = change(&from, &to, &aside) {
                for (from, to, aside) in done.into_iter().rev() {
                    back(from, to, aside)
                }
                return Err(e.into());
            }
            done.push((from, to, aside))
        }
        let _ = fs::remove_file(room.at.join(READY));
        Ok(())
    }

    /// Starts the app that is there now.
    pub fn open(&self) -> io::Result<()> {
        let mut c = match self {
            Place::Bundle(app) => {
                let mut c = std::process::Command::new("/usr/bin/open");
                c.arg("-n").arg(app);
                c
            }
            Place::Image(f) => std::process::Command::new(f),
            Place::Folder(f) => std::process::Command::new(f.join(if cfg!(windows) { "kalka.exe" } else { "kalka" })),
        };
        c.stdin(std::process::Stdio::null()).spawn().map(|_| ())
    }
}

/// `to` goes aside, and `from` takes its place; `to` is back if that fails.
fn change(from: &Path, to: &Path, aside: &Path) -> io::Result<()> {
    let was = to.symlink_metadata().is_ok();
    for f in [to, aside] {
        if let Some(p) = f.parent() {
            fs::create_dir_all(p)?
        }
    }
    if was {
        fs::rename(to, aside)?
    }
    fs::rename(from, to).inspect_err(|_| {
        if was {
            let _ = fs::rename(aside, to);
        }
    })
}
fn back(from: PathBuf, to: PathBuf, aside: PathBuf) {
    let _ = fs::rename(&to, from);
    if aside.symlink_metadata().is_ok() {
        let _ = fs::rename(aside, to);
    }
}
/// The files under a folder, by their path in it.
fn files_of(folder: &Path) -> io::Result<Vec<PathBuf>> {
    let (mut all, mut left) = (vec![], vec![PathBuf::new()]);
    while let Some(f) = left.pop() {
        for e in fs::read_dir(folder.join(&f))? {
            let (e, name) = e.map(|e| (e.file_type(), f.join(e.file_name())))?;
            if e?.is_dir() { left.push(name) } else { all.push(name) }
        }
    }
    Ok(all)
}

/// Programs begin so, on a Mac and on Linux, and scripts. An archive of ours does not say which files may run.
fn runs(b: &[u8]) -> bool {
    [&b"#!"[..], &[0x7f, b'E', b'L', b'F'], &[0xcf, 0xfa, 0xed, 0xfe], &[0xca, 0xfe, 0xba, 0xbe]].iter().any(|m| b.starts_with(m))
}

impl Room {
    /// What an update that was cut left.
    pub(crate) fn empty(&self) -> io::Result<()> {
        let _ = fs::remove_file(self.at.join(READY));
        let _ = fs::remove_file(self.at.join("package"));
        match fs::remove_dir_all(self.at.join("new")) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }
    pub(crate) fn package(&self) -> io::Result<File> {
        File::options().read(true).write(true).create(true).truncate(true).open(self.at.join("package"))
    }
    /// A package that is the app itself.
    pub(crate) fn keep(&self, package: &mut File, version: &str) -> Result<(), Why> {
        let mut first = [0; 4];
        if package.read_exact(&mut first).is_err() || !runs(&first) {
            return Err(Why::Seal);
        }
        #[cfg(unix)]
        package.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o755))?;
        package.sync_all()?;
        fs::create_dir_all(self.at.join("new"))?;
        fs::rename(self.at.join("package"), self.at.join("new/app"))?;
        fs::write(self.at.join(READY), version)?;
        Ok(())
    }
    pub(crate) fn unpack(&self, package: &mut File, version: &str) -> Result<(), Why> {
        let new = self.at.join("new");
        let mut all = Index::open(package).map_err(|_| Why::Seal)?;
        let bundle = all.names().any(|n| n.ends_with("Contents/Info.plist"));
        let (to, mark) = if bundle { (new.join("app"), "Contents/Info.plist") } else { (new.clone(), if cfg!(windows) { "kalka.exe" } else { "kalka" }) };
        all.enter(mark);
        if !all.has(mark) {
            return Err(Why::Seal);
        }
        let names: Vec<String> = all.names().map(String::from).collect();
        for n in names {
            let bytes = all.read(package, &n).ok_or(Why::Seal)?;
            let at = to.join(&n);
            if let Some(p) = at.parent() {
                fs::create_dir_all(p)?
            }
            let mut f = File::create(&at)?;
            f.write_all(&bytes)?;
            #[cfg(unix)]
            f.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(if runs(&bytes) { 0o755 } else { 0o644 }))?;
            #[cfg(not(unix))]
            let _ = runs;
            // On the disk before it is said to be whole.
            f.sync_all()?
        }
        if bundle && cfg!(target_os = "macos") && !is_whole(&to) {
            return Err(Why::Seal);
        }
        let _ = fs::remove_file(self.at.join("package"));
        fs::write(self.at.join(READY), version)?;
        Ok(())
    }
}

/// The signature of a Mac's app holds: else the system would refuse to open it, once the old one is gone.
fn is_whole(app: &Path) -> bool {
    std::process::Command::new("/usr/bin/codesign").args(["--verify", "--deep", "--strict"]).arg(app).output().is_ok_and(|o| o.status.success())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn where_the_app_is() {
        let of = |p: &str| Place::around(Path::new(p), true);
        assert_eq!(of("/Applications/Kalka.app/Contents/MacOS/kalka"), Some(Place::Bundle("/Applications/Kalka.app".into())));
        assert_eq!(of("/private/var/folders/x/T/AppTranslocation/1-2/d/Kalka.app/Contents/MacOS/kalka"), None);
        assert_eq!(of("/Users/a/target/release/kalka"), None);
        assert_eq!(Place::around(Path::new("/home/a/Kalka/kalka"), false), Some(Place::Folder("/home/a/Kalka".into())))
    }
}
