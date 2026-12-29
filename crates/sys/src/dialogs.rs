// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

/// What a dialog asks.
#[derive(Clone, Debug, Default)]
pub struct Ask {
    pub title: String,
    /// What the files end with, and in words: `("Kalka", ["kalka", "fig"])`.
    pub kinds: Vec<(String, Vec<String>)>,
    /// Folders rather than files.
    pub folder: bool,
    pub many: bool,
    /// The name proposed for a file to write.
    pub save_as: Option<String>,
}

/// Shows dialogs without stopping the window: each answer comes back with the number it was asked
/// under.
pub struct Dialogs {
    tell: Sender<(u64, Vec<PathBuf>)>,
    done: Receiver<(u64, Vec<PathBuf>)>,
    wake: Arc<dyn Fn() + Send + Sync>,
}

impl Dialogs {
    pub fn new(wake: Arc<dyn Fn() + Send + Sync>) -> Dialogs {
        let (tell, done) = channel();
        Dialogs { tell, done, wake }
    }
    /// Has to be called from the window's thread: a Mac opens panels nowhere else.
    pub fn ask(&self, number: u64, a: Ask) {
        // Whoever plays a story has no dialog to click in: the next line of this file is what they pick, an empty
        // one gives up.
        #[cfg(debug_assertions)]
        if let Some(f) = std::env::var_os("KALKA_PICKS") {
            let all = std::fs::read_to_string(&f).unwrap_or_default();
            let (one, rest) = all.split_once('\n').unwrap_or((&all, ""));
            eprintln!("dialog: {a:?}, answered {one:?}");
            let _ = std::fs::write(&f, rest);
            let _ = self.tell.send((number, one.split('|').filter(|p| !p.is_empty()).map(PathBuf::from).collect()));
            return (self.wake)();
        }
        let mut d = rfd::AsyncFileDialog::new().set_title(&a.title);
        for (words, ends) in &a.kinds {
            d = d.add_filter(words, ends)
        }
        let (tell, wake) = (self.tell.clone(), self.wake.clone());
        type Shown = std::pin::Pin<Box<dyn Future<Output = Vec<rfd::FileHandle>> + Send>>;
        let shown: Shown = if let Some(name) = a.save_as {
            let f = d.set_file_name(name).save_file();
            Box::pin(async { f.await.into_iter().collect() })
        } else {
            match (a.folder, a.many) {
                (true, false) => {
                    let f = d.pick_folder();
                    Box::pin(async { f.await.into_iter().collect() })
                }
                (true, true) => {
                    let f = d.pick_folders();
                    Box::pin(async { f.await.unwrap_or_default() })
                }
                (false, false) => {
                    let f = d.pick_file();
                    Box::pin(async { f.await.into_iter().collect() })
                }
                (false, true) => {
                    let f = d.pick_files();
                    Box::pin(async { f.await.unwrap_or_default() })
                }
            }
        };
        kalka_here::thread::spawn(move || {
            let paths = pollster::block_on(shown).iter().map(|h| h.path().to_owned()).collect();
            if tell.send((number, paths)).is_ok() {
                wake()
            }
        });
    }
    /// The answers that came; no path when the person gave up.
    pub fn answers(&self) -> Vec<(u64, Vec<PathBuf>)> {
        self.done.try_iter().collect()
    }
}
