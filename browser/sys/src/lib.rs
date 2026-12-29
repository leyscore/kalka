// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What stands for `kalka-sys` in a browser. What a page can do goes through the few functions of `kalka.js` (see
//! [`page`]); the rest answers as a computer that has none of it.
mod dialogs;
pub mod former;
pub mod keys;
pub mod mic;
pub mod page;
mod paste;
pub mod sound;
pub mod speech;

pub use dialogs::{Ask, Dialogs, GIVEN, picked};
pub use paste::{Board, copy_files, copy_picture, pasted};

use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The folder of the app: it is only a name, on a disk that is in memory.
pub fn own_folder() -> Option<PathBuf> {
    Some("/kalka".into())
}
pub fn font_folders() -> Vec<PathBuf> {
    vec![]
}
pub fn open_page(address: &str) -> bool {
    if !(address.starts_with("https://") || address.starts_with("http://")) || address.chars().any(|c| c.is_control() || c == '"') {
        return false;
    }
    page::visit(address)
}
pub fn open_film(_: &Path) -> bool {
    false
}
pub fn computer_name() -> String {
    String::new()
}
pub fn say(words: &str) {
    page::fails(words)
}
pub fn copy_for_pages(_: &str, words: &str) -> bool {
    page::copy(words);
    true
}
pub fn copied_by_page(_: &str) -> Option<String> {
    None
}
/// The language of the browser, as `fr-FR`.
pub fn language() -> String {
    page::language()
}
pub fn wants_calm() -> bool {
    page::wants_calm()
}
pub fn clock_offset() -> i64 {
    clock_offset_at(kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64))
}
pub fn clock_offset_at(at: i64) -> i64 {
    // Minutes the universal clock is ahead of the local one.
    let ahead = js_sys::Date::new(&(at as f64 * 1000.0).into()).get_timezone_offset();
    if ahead.is_nan() { 0 } else { -(ahead * 60.0) as i64 }
}

pub mod programs {
    //! No program of the computer can be reached.
    use std::path::PathBuf;
    pub fn find(_: &str) -> Option<PathBuf> {
        None
    }
}

/// The words of the app's own menu, on a Mac.
pub struct Own {
    pub about: String,
    pub services: String,
    pub hide: String,
    pub hide_others: String,
    pub show_all: String,
    pub quit: String,
}
#[derive(Clone, Debug)]
pub enum Entry {
    Do { number: u32, words: String },
    Line,
    Menu { words: String, entries: Vec<Entry> },
}
/// The app draws its menu itself.
pub struct MenuBar;
impl MenuBar {
    pub fn new(_: &str, _: &Own, _: &[Entry], _: Arc<dyn Fn() + Send + Sync>) -> Option<MenuBar> {
        None
    }
    pub fn chosen(&self) -> Vec<u32> {
        vec![]
    }
}
