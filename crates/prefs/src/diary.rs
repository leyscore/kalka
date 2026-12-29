// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::disk::Disk;
use crate::kept::{Kept, kept};
use serde_json::{Map, Value, json};
use std::collections::VecDeque;

const FILE: &str = "diary.jsonl";

kept! {
    /// Something technical that happened.
    pub struct Event {
        /// In seconds.
        pub at: i64 = 0,
        /// The part of the app: `App`, `AI`, `Files`…
        pub kind: String = String::new(),
        pub label: String = String::new(),
        pub detail: String = String::new(),
        /// An error or a warning.
        pub bad: bool = false,
    }
}

/// What happened in the app, for finding what went wrong. It stays on this computer.
pub struct Diary {
    list: VecDeque<Event>,
    most: usize,
    bytes: usize,
    disk: Disk,
}

impl Diary {
    pub(crate) fn open(disk: Disk, most: usize) -> Diary {
        let all = disk.read(FILE).unwrap_or_default();
        let list: VecDeque<Event> = read_lines(&all).collect();
        let mut d = Diary { list, most, bytes: all.len(), disk };
        if d.list.len() > most {
            d.keep(most)
        }
        d
    }
    /// The oldest first.
    pub fn list(&self) -> &VecDeque<Event> {
        &self.list
    }
    /// What it weighs on the disk.
    pub fn bytes(&self) -> usize {
        self.bytes
    }
    pub(crate) fn add(&mut self, e: Event) {
        let line = e.write().to_string();
        self.bytes += line.len() + 1;
        self.disk.append(FILE, line);
        self.list.push_back(e);
        // The file is made shorter once in a while, not at each event.
        if self.list.len() >= self.most + self.most / 4 + 1 {
            self.keep(self.most)
        }
    }
    /// Keeps the last `most` events, from now on.
    pub fn keep(&mut self, most: usize) {
        self.most = most;
        self.list.drain(..self.list.len().saturating_sub(most));
        let all: String = self.list.iter().map(|e| format!("{}\n", e.write())).collect();
        self.bytes = all.len();
        self.disk.write(FILE, all.into_bytes())
    }
    pub fn clear(&mut self) {
        self.list.clear();
        self.bytes = 0;
        self.disk.remove(FILE)
    }
    /// The diary as a file for whoever helps.
    pub fn export(&self, version: &str) -> String {
        let v = json!({ "app": format!("Kalka {version}"), "system": std::env::consts::OS, "machine": std::env::consts::ARCH, "events": self.list.iter().map(Event::write).collect::<Vec<_>>() });
        format!("{v:#}\n")
    }
}

/// A line cut short by a crash is passed over.
pub(crate) fn read_lines<T: Kept>(b: &[u8]) -> impl Iterator<Item = T> {
    b.split(|c| *c == b'\n').filter_map(|l| T::read(&serde_json::from_slice(l).ok()?))
}
