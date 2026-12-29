// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the app remembers between two launches, in its own folder and never in a document:
//!
//! - `settings.json`, the person's [`Prefs`];
//! - `diary.jsonl`, the [`Diary`] of technical events;
//! - `usage.jsonl`, what the AI [`Usage`] was.
//!
//! Everything is read once, before the window opens, and written by a thread of its own. Several windows
//! are several processes: each writes only the settings it changed, over what the others wrote since.
//! No key or password goes here.
//!
//! ```
//! use kalka_prefs::{Own, Theme};
//!
//! let mut own = Own::nowhere();
//! assert!(own.prefs.snap_objects);
//! own.prefs.set(|p| p.theme = Theme::Light);
//! assert_eq!(own.prefs.theme, Theme::Light);
//! ```

mod diary;
mod disk;
mod former;
mod kept;
mod links;
mod models;
mod prefs;
mod skills;
mod store;
mod usage;

pub use diary::{Diary, Event};
pub use disk::Disk;
pub use former::{Former, FormerVersion, FormerWork, SealedKey};
pub use kept::Kept;
pub use links::{Auth, BUILDERS, LIBRARIES, Library, Link, Shop, ShopKind, TOOLS, Website, command_words, link_address, variables_of};
pub use models::{Header, MAKERS, Maker, Offered, Served, Speech, base_of};
pub use prefs::{Access, Account, Animations, Automatic, Card, Copied, Edge, Fate, Outline, OwnWeb, Phone, Pictures, Prefs, Preview, Reasoning, Recent, Stand, Theme, Web, When, WithAi};
pub use skills::{OURS, OwnSkill, Skill, slug};
pub use store::Store;
pub use usage::{Day, Reply, Usage};

use std::path::PathBuf;
use std::sync::Arc;

/// Everything the app keeps for itself.
pub struct Own {
    pub prefs: Store,
    pub diary: Diary,
    pub usage: Usage,
    pub disk: Disk,
}

/// What was changed last is written, even while a thread that reads the photo still holds the folder.
impl Drop for Own {
    fn drop(&mut self) {
        self.disk.finish()
    }
}

impl Own {
    /// Reads the folder; `now` is the time in seconds. `wake` is called when something could not be
    /// written, for [`Disk::problem`] to be read.
    pub fn open(folder: PathBuf, now: i64, wake: Arc<dyn Fn() + Send + Sync>) -> Own {
        Own::with(Disk::new(folder, wake), now)
    }
    /// For tests: nothing is read or written.
    pub fn nowhere() -> Own {
        Own::with(Disk::nowhere(), 0)
    }
    fn with(disk: Disk, now: i64) -> Own {
        let prefs = Store::open(disk.clone());
        let diary = Diary::open(disk.clone(), prefs.events_kept as usize);
        Own { prefs, diary, usage: Usage::open(disk.clone(), now), disk }
    }
    /// Notes something technical, when the person lets the app do so. Never what they asked an agent, a
    /// design, a file's name or a key.
    pub fn log(&mut self, e: Event) {
        if self.prefs.keep_events {
            self.diary.add(e)
        }
    }
    /// Counts a reply of an agent, when the person lets the app do so.
    pub fn count(&mut self, r: Reply) {
        if self.prefs.keep_usage {
            self.usage.add(r)
        }
    }
}
