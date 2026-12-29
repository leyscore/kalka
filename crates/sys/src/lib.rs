// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The only crate that knows which system it runs on. The rest of the app asks it for a file dialog,
//! the clipboard or the menu bar, and never sees which one answered.
mod browser;
mod dialogs;
mod fonts;
pub mod former;
pub mod keys;
mod menu;
pub mod mic;
mod paste;
pub mod programs;
pub mod sound;
pub mod speech;
mod system;

pub use browser::{copied_by_page, copy_for_pages};
pub use fonts::font_folders;
pub use dialogs::{Ask, Dialogs};
pub use menu::{Entry, MenuBar, Own};
pub use paste::{Board, copy_files, copy_picture};
pub use system::{clock_offset, clock_offset_at, language, wants_calm};

/// Opens an address in the person's browser. Only pages of the web: a document must not be able to
/// start a program.
pub fn open_page(address: &str) -> bool {
    if !(address.starts_with("https://") || address.starts_with("http://")) || address.chars().any(|c| c.is_control() || c == '"') {
        return false;
    }
    opener().arg(address).spawn().is_ok()
}
/// Opens a film that was just made in the program the person watches films with. Nothing else than a film: a system
/// starts a program as it opens a picture.
pub fn open_film(file: &std::path::Path) -> bool {
    let is_film = file.extension().and_then(|e| e.to_str()).is_some_and(|e| ["mp4", "webm", "gif"].contains(&&*e.to_ascii_lowercase()));
    is_film && file.is_absolute() && file.is_file() && opener().arg(file).spawn().is_ok()
}
fn opener() -> std::process::Command {
    if cfg!(target_os = "macos") {
        std::process::Command::new("open")
    } else if cfg!(windows) {
        let mut c = std::process::Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    } else {
        std::process::Command::new("xdg-open")
    }
}

/// What the person's network calls this computer. Empty when it has no name.
pub fn computer_name() -> String {
    #[cfg(unix)]
    let name = {
        let mut b = [0u8; 256];
        // SAFETY: it writes at most the length it is given, one less than there is, so that a nought ends it.
        let ok = unsafe { libc::gethostname(b.as_mut_ptr().cast(), b.len() - 1) } == 0;
        let n = b.iter().position(|c| *c == 0).unwrap_or(0);
        String::from_utf8_lossy(&b[..if ok { n } else { 0 }]).into_owned()
    };
    #[cfg(not(unix))]
    let name = std::env::var("COMPUTERNAME").unwrap_or_default();
    let name = name.split('.').next().unwrap_or_default();
    name.chars().filter(|c| !c.is_control()).take(60).collect()
}

/// Says something in a box of the system, for when there is no window of ours. Comes back once it is closed.
pub fn say(words: &str) {
    // On Linux it would ask a service that may not be there: the terminal has the words already.
    if cfg!(any(windows, target_os = "macos")) {
        rfd::MessageDialog::new().set_level(rfd::MessageLevel::Error).set_title("Kalka").set_description(words).show();
    }
}

/// The app's own folder for what it keeps between two launches.
pub fn own_folder() -> Option<std::path::PathBuf> {
    let var = |n: &str| std::env::var_os(n).filter(|v| !v.is_empty()).map(std::path::PathBuf::from);
    if let Some(p) = var("KALKA_HOME") {
        return Some(p);
    }
    Some(if cfg!(target_os = "macos") {
        var("HOME")?.join("Library/Application Support/kalka-rust")
    } else if cfg!(windows) {
        var("APPDATA")?.join("kalka-rust")
    } else {
        var("XDG_CONFIG_HOME").or_else(|| Some(var("HOME")?.join(".config")))?.join("kalka-rust")
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_pages_are_opened() {
        for a in ["file:///etc/passwd", "javascript:1", "calc.exe", "https://a\" & calc", "https://a\nb", ""] {
            assert!(!super::open_page(a), "{a}")
        }
    }
    #[test]
    fn only_films_are_opened() {
        let here = std::env::current_exe().unwrap();
        for f in [here.as_path(), "a.mp4".as_ref(), "/nowhere/a.mp4".as_ref()] {
            assert!(!super::open_film(f), "{f:?}")
        }
    }
}
