// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::diary::read_lines;
use crate::disk::Disk;
use crate::kept::{Kept, kept};
use serde_json::{Map, Value};

const FILE: &str = "usage.jsonl";
/// No page looks further back.
const DAYS_KEPT: i64 = 90;
pub(crate) const DAY: i64 = 86_400;

kept! {
    /// What one reply of an agent used.
    pub struct Reply {
        /// In seconds.
        pub at: i64 = 0,
        pub agent: String = String::new(),
        /// Read and written.
        pub tokens: i64 = 0,
        /// Those read from the cache, among them.
        pub cached: i64 = 0,
        /// In dollars; negative when the agent does not say.
        pub cost: f32 = -1.0,
    }
}

/// A sum of replies.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Day {
    pub replies: i64,
    pub tokens: i64,
    pub cached: i64,
    /// Of the replies whose cost is known.
    pub cost: Option<f32>,
}
impl Day {
    fn add(&mut self, r: &Reply) {
        self.replies += 1;
        self.tokens += r.tokens;
        self.cached += r.cached;
        if r.cost >= 0.0 {
            self.cost = Some(self.cost.unwrap_or(0.0) + r.cost)
        }
    }
}

/// What the AI used on this computer.
pub struct Usage {
    replies: Vec<Reply>,
    disk: Disk,
}

impl Usage {
    pub(crate) fn open(disk: Disk, now: i64) -> Usage {
        let mut replies: Vec<Reply> = read_lines(&disk.read(FILE).unwrap_or_default()).collect();
        let before = replies.len();
        replies.retain(|r| r.at > now - DAYS_KEPT * DAY);
        if replies.len() < before {
            let all: String = replies.iter().map(|r| format!("{}\n", r.write())).collect();
            disk.write(FILE, all.into_bytes())
        }
        Usage { replies, disk }
    }
    pub(crate) fn add(&mut self, r: Reply) {
        self.disk.append(FILE, r.write().to_string());
        self.replies.push(r)
    }
    pub fn clear(&mut self) {
        self.replies.clear();
        self.disk.remove(FILE)
    }
    /// The last `days` days, today last. `offset` is how many seconds local time is ahead of `now`'s.
    pub fn days(&self, days: usize, now: i64, offset: i64) -> Vec<Day> {
        let mut out = vec![Day::default(); days];
        for (r, back) in self.since(days, now, offset) {
            out[days - 1 - back].add(r)
        }
        out
    }
    /// The same days by agent, the one that used most first.
    pub fn agents(&self, days: usize, now: i64, offset: i64) -> Vec<(&str, Day)> {
        let mut out: Vec<(&str, Day)> = vec![];
        for (r, _) in self.since(days, now, offset) {
            let i = out.iter().position(|a| a.0 == r.agent).unwrap_or_else(|| {
                out.push((&r.agent, Day::default()));
                out.len() - 1
            });
            out[i].1.add(r)
        }
        out.sort_by_key(|a| std::cmp::Reverse(a.1.tokens));
        out
    }
    fn since(&self, days: usize, now: i64, offset: i64) -> impl Iterator<Item = (&Reply, usize)> {
        let day = move |at: i64| (at + offset).div_euclid(DAY);
        // A clock set back must not lose replies: those of tomorrow are today's.
        self.replies.iter().map(move |r| (r, (day(now) - day(r.at)).max(0) as usize)).filter(move |r| r.1 < days)
    }
}
