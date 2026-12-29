// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What follows the edits of a step before it ends, and does more in the same step: the instances of a
//! component that changed. One undo takes back both, and nobody who edits has to think of it.
use crate::edit::{Cursor, Op};
use crate::model::{Doc, Id};
use crate::name::Name;
use std::sync::Arc;

pub trait Follower: Send {
    /// A step is open, and something in it changed since the last time. What it does is part of the step.
    fn follow(&mut self, d: &mut Doc);
}

/// Something the open step did.
#[derive(Clone, Debug)]
pub enum Did {
    /// `old` is what the attribute was when the step began, `new` what it is now.
    Attr { node: Id, name: Name, old: Option<Arc<str>>, new: Option<Arc<str>> },
    Text(Id),
    Tag(Id),
    Inserted { node: Id, parent: Id },
    /// `before` was the next node then.
    Removed { node: Id, parent: Id, before: Id },
}

impl Doc {
    pub fn set_follower(&mut self, f: Box<dyn Follower>) {
        self.follower = Some(f)
    }
    /// Has this follow after the other, when a step ends and never in the middle of a drag. What it does,
    /// the first one follows too.
    pub fn set_last_follower(&mut self, f: Box<dyn Follower>) {
        self.last = Some(f)
    }
    /// Does something the last follower has no part in.
    pub fn without_last(&mut self, f: impl FnOnce(&mut Doc)) {
        self.commit();
        let last = self.last.take();
        f(self);
        self.commit();
        self.last = last
    }
    pub(crate) fn follow_to_the_end(&mut self) {
        self.follow();
        if self.history.open.as_ref().is_none_or(|s| s.ops.is_empty()) {
            return;
        }
        let Some(mut f) = self.last.take() else { return };
        // The two may answer each other, never for long.
        for _ in 0..4 {
            f.follow(self);
            let at = self.cursor();
            self.follow();
            if self.cursor() == at {
                break;
            }
        }
        self.last = Some(f)
    }
    /// Has what follows the edits do so now, as `commit` does: for a drag, on each move.
    pub fn follow(&mut self) {
        if self.history.open.as_ref().is_none_or(|s| s.ops.is_empty()) {
            return;
        }
        // Not there while it works: what it edits does not call it again.
        if let Some(mut f) = self.follower.take() {
            f.follow(self);
            self.follower = Some(f)
        }
    }
    /// What the open step did to the nodes `of` says yes to, in order.
    pub fn did(&self, mut of: impl FnMut(Id) -> bool) -> Vec<Did> {
        let ops = self.history.open.as_ref().map_or(&[][..], |s| &s.ops);
        let one = |op: &Op| {
            Some(match op {
                Op::Attr { node, name, old, new } => Did::Attr { node: *node, name: *name, old: old.clone(), new: new.clone() },
                Op::Text { node, .. } => Did::Text(*node),
                Op::Tag { node, .. } => Did::Tag(*node),
                Op::Insert { node, parent, .. } => Did::Inserted { node: *node, parent: *parent },
                Op::Remove { node, parent, before } => Did::Removed { node: *node, parent: *parent, before: *before },
                _ => return None,
            })
        };
        let on = |op: &Op| match op {
            Op::Attr { node, .. } | Op::Text { node, .. } | Op::Tag { node, .. } | Op::Insert { node, .. } | Op::Remove { node, .. } => Some(*node),
            _ => None,
        };
        ops.iter().filter(|op| on(op).is_some_and(&mut of)).filter_map(one).collect()
    }
    /// The open step: its number, never used twice, and when it began.
    pub fn step(&self) -> (u64, Cursor) {
        (self.history.number, self.history.began)
    }
}
