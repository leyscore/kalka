// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Mac's menu bar, at the top of the screen. The other systems have none: the app draws its menu.
//!
//! Its lines say their keys but do not take them: the window gets every key, and one table of
//! shortcuts serves the three systems.

use std::sync::Arc;

/// The words of the app's own menu, which the system only knows in the language of the Mac.
pub struct Own {
    pub about: String,
    pub services: String,
    pub hide: String,
    pub hide_others: String,
    pub show_all: String,
    pub quit: String,
}

/// A line of the menu bar.
#[derive(Clone, Debug)]
pub enum Entry {
    /// What is said when it is chosen, and its words.
    Do { number: u32, words: String },
    Line,
    Menu { words: String, entries: Vec<Entry> },
}

#[cfg(target_os = "macos")]
pub use mac::MenuBar;

#[cfg(not(target_os = "macos"))]
pub struct MenuBar;
#[cfg(not(target_os = "macos"))]
impl MenuBar {
    pub fn new(_: &str, _: &Own, _: &[Entry], _: Arc<dyn Fn() + Send + Sync>) -> Option<MenuBar> {
        None
    }
    pub fn chosen(&self) -> Vec<u32> {
        vec![]
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{Arc, Entry, Own};
    use std::sync::mpsc::{Receiver, channel};
    use muda::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};

    pub struct MenuBar {
        #[allow(dead_code, reason = "the bar lives as long as this")]
        bar: Menu,
        chosen: Receiver<u32>,
    }

    impl MenuBar {
        /// Puts the menus in the bar, after the app's own. `wake` is called when a line is chosen: the window hears
        /// nothing of it otherwise, and the line would wait for the next thing that happens there.
        pub fn new(app: &str, words: &Own, menus: &[Entry], wake: Arc<dyn Fn() + Send + Sync>) -> Option<MenuBar> {
            let bar = Menu::new();
            let own = Submenu::new(app, true);
            own.append_items(&[
                &PredefinedMenuItem::about(Some(&words.about), None),
                &PredefinedMenuItem::separator(),
                &PredefinedMenuItem::services(Some(&words.services)),
                &PredefinedMenuItem::separator(),
                &PredefinedMenuItem::hide(Some(&words.hide)),
                &PredefinedMenuItem::hide_others(Some(&words.hide_others)),
                &PredefinedMenuItem::show_all(Some(&words.show_all)),
                &PredefinedMenuItem::separator(),
                &PredefinedMenuItem::quit(Some(&words.quit)),
            ])
            .ok()?;
            bar.append(&own).ok()?;
            for m in menus {
                if let Entry::Menu { words, entries } = m {
                    bar.append(&filled(words, entries)?).ok()?
                }
            }
            bar.init_for_nsapp();
            let (say, chosen) = channel();
            MenuEvent::set_event_handler(Some(Arc::new(move |e: MenuEvent| {
                if let Ok(n) = e.id.0.parse() {
                    // The bar was made anew since: nobody to tell.
                    let _ = say.send(n);
                    wake()
                }
            })));
            Some(MenuBar { bar, chosen })
        }
        /// The lines chosen since the last time.
        pub fn chosen(&self) -> Vec<u32> {
            self.chosen.try_iter().collect()
        }
    }

    fn filled(words: &str, entries: &[Entry]) -> Option<Submenu> {
        let menu = Submenu::new(words, true);
        for e in entries {
            match e {
                Entry::Line => menu.append(&PredefinedMenuItem::separator()),
                Entry::Do { number, words } => menu.append(&MenuItem::with_id(number.to_string(), words, true, None)),
                Entry::Menu { words, entries } => menu.append(&filled(words, entries)?),
            }
            .ok()?
        }
        Some(menu)
    }
}
