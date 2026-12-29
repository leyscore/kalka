// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a copy has heard, in a few bytes: from each person, up to when. What someone says comes in order, so
//! that two copies find what one of them misses without telling each other all they have.
use crate::{Change, Stamp};
use std::collections::BTreeMap;

#[derive(Clone, Default, PartialEq, Eq, Debug)]
pub struct UpTo(BTreeMap<u32, u64>);

impl UpTo {
    pub fn hear(&mut self, all: &[Change]) {
        for c in all {
            let at = self.0.entry(c.stamp.by).or_default();
            *at = (*at).max(c.stamp.at)
        }
    }
    /// This copy was told all that another has. What was said over since is not told again, and is heard too.
    pub fn join(&mut self, other: &UpTo) {
        for (by, at) in &other.0 {
            let mine = self.0.entry(*by).or_default();
            *mine = (*mine).max(*at)
        }
    }
    /// The same for what one person said.
    pub fn join_one(&mut self, other: &UpTo, by: u32) {
        if let Some(at) = other.0.get(&by) {
            self.0.insert(by, *at);
        }
    }
    pub fn has(&self, s: Stamp) -> bool {
        self.0.get(&s.by).is_some_and(|at| s.at <= *at)
    }
    /// Whether another misses something of this, but for what `mine` said, who tells it.
    pub fn is_past(&self, other: &UpTo, mine: u32) -> bool {
        self.0.iter().any(|(by, at)| *by != mine && !other.has(Stamp { at: *at, by: *by }))
    }
    pub fn bytes(&self) -> Vec<u8> {
        self.0.iter().flat_map(|(by, at)| [&by.to_be_bytes()[..], &at.to_be_bytes()].concat()).collect()
    }
    pub fn read(b: &[u8]) -> Option<UpTo> {
        let one = |c: &[u8]| Some((u32::from_be_bytes(c[..4].try_into().ok()?), u64::from_be_bytes(c[4..].try_into().ok()?)));
        b.len().is_multiple_of(12).then(|| b.chunks(12).map(one).collect::<Option<_>>().map(UpTo))?
    }
}
