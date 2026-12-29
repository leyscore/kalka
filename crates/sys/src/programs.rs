// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The programs of the person's computer that the app works with, such as an agent of the command line.
use std::path::{Path, PathBuf};

/// Where a program is. An app opened from the Dock or the Start menu has a shorter `PATH` than a terminal:
/// the folders where such programs are usually installed are looked in too. It reads the disk: not on the
/// window's thread.
pub fn find(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    // An empty or relative folder of `PATH` would run what a document's folder holds.
    std::env::split_paths(&path).chain(usual()).filter(|f| f.is_absolute()).find_map(|f| within(&f, name))
}
fn within(folder: &Path, name: &str) -> Option<PathBuf> {
    let ends: &[&str] = if cfg!(windows) { &[".exe", ".cmd"] } else { &[""] };
    ends.iter().map(|e| folder.join(format!("{name}{e}"))).find(|p| runs(p))
}
fn runs(p: &Path) -> bool {
    let Ok(m) = p.metadata() else { return false };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        m.is_file() && m.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    m.is_file()
}
fn usual() -> Vec<PathBuf> {
    let var = |n: &str| std::env::var_os(n).filter(|v| !v.is_empty()).map(PathBuf::from);
    let mut all = vec![];
    if let Some(home) = var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
        all.extend([".local/bin", ".claude/local", ".bun/bin", ".volta/bin", ".npm-global/bin", ".cargo/bin"].map(|f| home.join(f)));
        // Each version of Node has its programs.
        if let Ok(versions) = std::fs::read_dir(home.join(".nvm/versions/node")) {
            all.extend(versions.flatten().map(|v| v.path().join("bin")))
        }
    }
    if cfg!(windows) {
        all.extend(var("APPDATA").map(|a| a.join("npm")))
    } else {
        all.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from))
    }
    all
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn a_program_is_a_file_that_runs() {
        assert!(find("sh").is_some_and(|p| p.is_absolute()));
        assert_eq!(find("no-such-program-anywhere"), None);
        assert_eq!(within(Path::new("/etc"), "passwd"), None);
        assert_eq!(within(Path::new("/"), "etc"), None);
    }
}
