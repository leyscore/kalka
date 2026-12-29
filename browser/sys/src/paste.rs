// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The clipboard. A page may write in it when the person asks, and is only given what is there when they paste: `kalka.js`
//! hands that over with [`pasted`] before the app hears of the keys.
use crate::page;
use kalka_ui::Clipboard;
use std::cell::RefCell;
use std::path::PathBuf;

#[derive(Default)]
struct There {
    words: Option<String>,
    html: Option<String>,
    picture: Option<(u32, u32, Vec<u8>)>,
}
thread_local! {
    static THERE: RefCell<There> = RefCell::default();
}

/// What the person pastes, from the page.
pub fn pasted(words: Option<String>, html: Option<String>, picture: Option<(u32, u32, Vec<u8>)>) {
    THERE.set(There { words, html, picture })
}

#[derive(Default)]
pub struct Board;
impl Board {
    pub fn new() -> Board {
        Board
    }
}
impl Clipboard for Board {
    fn read(&mut self) -> Option<String> {
        THERE.with_borrow(|t| t.words.clone())
    }
    fn html(&mut self) -> Option<String> {
        THERE.with_borrow(|t| t.html.clone())
    }
    fn picture(&mut self) -> Option<(u32, u32, Vec<u8>)> {
        THERE.with_borrow(|t| t.picture.clone())
    }
    fn write(&mut self, s: &str) {
        page::copy(s);
        pasted(Some(s.into()), None, None)
    }
}

pub fn copy_files(_: &[PathBuf]) -> bool {
    false
}
pub fn copy_picture(w: u32, h: u32, pixels: Vec<u8>) -> bool {
    page::copy_picture(w, h, &pixels);
    true
}
