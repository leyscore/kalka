// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_ui::Clipboard;

/// The computer's clipboard. Without one, in a session with no screen, words stay in the app.
#[derive(Default)]
pub struct Board {
    system: Option<arboard::Clipboard>,
    kept: String,
}

impl Board {
    pub fn new() -> Board {
        Board { system: arboard::Clipboard::new().ok(), kept: String::new() }
    }
}

impl Clipboard for Board {
    fn read(&mut self) -> Option<String> {
        match &mut self.system {
            Some(s) => s.get_text().ok(),
            None => Some(self.kept.clone()),
        }
    }
    fn files(&mut self) -> Vec<std::path::PathBuf> {
        self.system.as_mut().and_then(|s| s.get().file_list().ok()).unwrap_or_default()
    }
    fn html(&mut self) -> Option<String> {
        self.system.as_mut()?.get().html().ok()
    }
    fn picture(&mut self) -> Option<(u32, u32, Vec<u8>)> {
        let p = self.system.as_mut()?.get_image().ok()?;
        Some((p.width as u32, p.height as u32, p.bytes.into_owned()))
    }
    fn write(&mut self, s: &str) {
        if self.system.as_mut().is_none_or(|b| b.set_text(s).is_err()) {
            self.kept = s.into()
        }
    }
}

/// Puts files in the clipboard: a folder or a message takes them from there. From any thread. `false` where the
/// system takes none.
pub fn copy_files(all: &[std::path::PathBuf]) -> bool {
    arboard::Clipboard::new().is_ok_and(|mut b| b.set().file_list(all).is_ok())
}

/// Puts a picture in the clipboard, four bytes a pixel, the colours apart from the alpha. It takes a while when
/// it is large: from any thread. `false` where the system takes none.
pub fn copy_picture(w: u32, h: u32, pixels: Vec<u8>) -> bool {
    let p = arboard::ImageData { width: w as usize, height: h as usize, bytes: pixels.into() };
    arboard::Clipboard::new().is_ok_and(|mut b| b.set_image(p).is_ok())
}
