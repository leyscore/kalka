// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::disk::Disk;
use crate::kept::Kept;
use crate::prefs::{Prefs, Recent};
use serde_json::{Map, Value};
use std::ops::Deref;

const FILE: &str = "settings.json";
/// The most documents remembered.
const RECENT: usize = 24;

/// The person's settings. Read them as fields; change them with [`Store::set`], which saves.
pub struct Store {
    now: Prefs,
    disk: Disk,
}

impl Deref for Store {
    type Target = Prefs;
    fn deref(&self) -> &Prefs {
        &self.now
    }
}

/// The settings that are not as they were, as they are written.
fn changes(was: &Prefs, now: &Prefs) -> Map<String, Value> {
    match (now.write(), was.write()) {
        (Value::Object(now), Value::Object(was)) => now.into_iter().filter(|(k, v)| was.get(k) != Some(v)).collect(),
        _ => Map::new(),
    }
}

impl Store {
    pub(crate) fn open(disk: Disk) -> Store {
        let now = match disk.read(FILE).map(|b| serde_json::from_slice::<Map<String, Value>>(&b)) {
            Some(Ok(m)) => Prefs::from_map(&m),
            Some(Err(_)) => {
                disk.set_aside(FILE);
                Prefs::default()
            }
            None => Prefs::default(),
        };
        Store { now, disk }
    }
    /// Changes settings. Only those that changed are written, over what other windows wrote.
    pub fn set(&mut self, f: impl FnOnce(&mut Prefs)) {
        let was = self.now.clone();
        f(&mut self.now);
        let m = changes(&was, &self.now);
        if !m.is_empty() {
            self.disk.merge(FILE, m)
        }
    }
    /// Puts a document at the head of the recent ones.
    pub fn opened(&mut self, path: &str, now: i64) {
        self.set(|p| {
            p.recent.retain(|r| r.path != path);
            p.recent.insert(0, Recent { path: path.into(), at: now });
            p.recent.truncate(RECENT)
        })
    }
}
