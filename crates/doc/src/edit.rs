// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The only way to change a document: each function records how to go back, and says what changed.
//!
//! `begin` and `commit` make several changes one step of undo. A change made outside them is a step of
//! its own. A drag begins on the press, changes the document on every move, and commits on the
//! release: undo then takes back the whole drag.
use crate::model::{Attr, Doc, Id, Kind, NONE, Node, Page, Sheet};
use crate::name::{self, Name};
use crate::style::set_decl;
use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::sync::Arc;

/// What a change did, for a view to follow without reading the document again.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Change {
    /// An attribute of the node; its style is one, its tag is the one named `NOTHING`.
    Attr(Id, Name),
    Text(Id),
    Inserted { node: Id, parent: Id },
    Removed { node: Id, parent: Id },
    /// An artboard moved on the canvas; nothing in it changed.
    Placed(Id),
    Pages,
    /// One of the texts kept beside the pages: `Doc::text_file`.
    TextFile,
    /// Stylesheets changed, or too much to tell: start again.
    All,
}

/// How far a view has followed.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Default)]
pub struct Cursor(u64);

#[derive(Clone, Debug)]
pub(crate) enum Op {
    Attr { node: Id, name: Name, old: Option<Arc<str>>, new: Option<Arc<str>> },
    Text { node: Id, old: Arc<str>, new: Arc<str> },
    /// `before` as it was then.
    Insert { node: Id, parent: Id, before: Id },
    Remove { node: Id, parent: Id, before: Id },
    Place { node: Id, old: (f32, f32), new: (f32, f32) },
    Tag { node: Id, old: Name, new: Name },
    Pages { old: Vec<Page>, new: Vec<Page> },
    Sheet { at: usize, old: Arc<str>, new: Arc<str> },
    TextFile { name: String, old: Arc<str>, new: Arc<str> },
}

impl Op {
    fn is_nothing(&self) -> bool {
        match self {
            Op::Attr { old, new, .. } => old == new,
            Op::Text { old, new, .. } => old == new,
            Op::Place { old, new, .. } => old == new,
            _ => false,
        }
    }
}

#[derive(Default)]
pub(crate) struct Step {
    label: String,
    pub(crate) ops: Vec<Op>,
    /// Whose it is, for `commit_as`; 0 for anyone.
    by: u64,
}

impl Step {
    /// More operations; one that sets again what the last ones set only changes where it ends.
    fn add(&mut self, more: Vec<Op>) {
        for op in more {
            // A text that grows a word at a time is the usual one.
            let same = slot_of(&op).and_then(|s| self.ops.iter_mut().rev().take(64).find(|o| slot_of(o) == Some(s)));
            match (op, same) {
                (Op::Text { new, .. }, Some(Op::Text { new: last, .. })) => *last = new,
                (Op::Attr { new, .. }, Some(Op::Attr { new: last, .. })) => *last = new,
                (op, _) => self.ops.push(op),
            }
        }
    }
}

/// What of a node an operation sets, for the next one that sets it again.
type Slot = (Id, u8, Name);
/// Keeps what follows from the document in step with it: a star is drawn again when its box grows. The
/// last word says that the step ends: a gesture still counts from where things were when it began.
pub type Tend = fn(&mut Doc, &[Change], bool);

#[derive(Default)]
pub(crate) struct History {
    tend: Option<Tend>,
    tended: Cursor,
    past: Vec<Step>,
    future: Vec<Step>,
    pub(crate) open: Option<Step>,
    /// Where the open step sets each thing.
    slots: HashMap<Slot, usize>,
    /// Goes up with each step begun.
    pub(crate) number: u64,
    /// When the open step began.
    pub(crate) began: Cursor,
    log: Vec<Change>,
    log_base: u64,
    /// Where the log last lost what it had.
    lost: u64,
    /// `past.len()` when the file was last saved; `None` once that place is gone.
    saved: Option<usize>,
    /// What other people did, while it is being done: no step holds it.
    pub(crate) others: Option<Vec<Op>>,
}

impl History {
    pub(crate) fn all_ops(&mut self) -> impl Iterator<Item = &mut Op> {
        self.past.iter_mut().chain(&mut self.future).chain(&mut self.open).flat_map(|s| &mut s.ops)
    }
}

impl History {
    /// Drops what the open step did to nodes that were never in a page.
    pub(crate) fn forget(&mut self, gone: &[Id]) {
        let Some(s) = &mut self.open else { return };
        let gone: std::collections::HashSet<Id> = gone.iter().copied().collect();
        s.ops.retain(|o| match o {
            Op::Insert { node, parent, .. } | Op::Remove { node, parent, .. } => !gone.contains(node) && !gone.contains(parent),
            Op::Attr { node, .. } | Op::Text { node, .. } | Op::Place { node, .. } | Op::Tag { node, .. } => !gone.contains(node),
            _ => true,
        });
        self.slots = s.ops.iter().enumerate().filter_map(|(i, o)| Some((slot_of(o)?, i))).collect()
    }
}

const LOG_LIMIT: usize = 65_536;

impl Doc {
    // ---- following

    pub(crate) fn note(&mut self, c: Change) {
        self.rev += 1;
        let h = &mut self.history;
        if h.log.len() >= LOG_LIMIT {
            // The older half only: who reads it at each frame, as the canvas does, misses nothing.
            let gone = h.log.len() / 2;
            h.log.drain(..gone);
            h.log_base += gone as u64;
            h.lost = h.log_base
        }
        h.log.push(c);
        let mut at = match c {
            Change::Attr(n, _) | Change::Text(n) => n,
            Change::Inserted { parent, .. } | Change::Removed { parent, .. } => parent,
            Change::Placed(_) | Change::Pages | Change::TextFile | Change::All => return,
        };
        while at != NONE {
            let n = &mut self.nodes[at as usize];
            n.rev = n.rev.wrapping_add(1);
            at = n.parent
        }
    }
    /// Now: give it to `changes_since` later.
    pub fn cursor(&self) -> Cursor {
        Cursor(self.history.log_base + self.history.log.len() as u64)
    }
    /// What changed since, oldest first: `[All]` when it was too long ago.
    pub fn changes_since(&self, c: Cursor) -> &[Change] {
        const ALL: &[Change] = &[Change::All];
        if c.0 < self.history.log_base {
            return ALL;
        }
        self.history.log.get((c.0 - self.history.log_base) as usize..).unwrap_or(ALL)
    }

    /// Whether `changes_since` tells every change to the pages: `All` is then only about stylesheets.
    pub fn knows_since(&self, c: Cursor) -> bool {
        c.0 > self.history.lost
    }

    // ---- steps

    /// Starts a step. Everything until `commit` is undone at once.
    pub fn begin(&mut self, label: &str) {
        if self.history.others.is_some() {
            return;
        }
        self.commit();
        self.history.slots.clear();
        self.history.number += 1;
        self.history.began = self.cursor();
        self.history.tended = self.cursor();
        self.history.open = Some(Step { label: label.into(), ops: vec![], by: 0 })
    }
    /// Has this called with what a step changed, before it ends and whenever `tend` is.
    pub fn tend_with(&mut self, f: Tend) {
        self.history.tend = Some(f)
    }
    /// In a drag, after each move.
    pub fn tend(&mut self) {
        let all = self.changes_since(self.history.tended).to_vec();
        self.tend_to(&all, false)
    }
    fn tend_to(&mut self, all: &[Change], ends: bool) {
        let Some(f) = self.history.tend.filter(|_| self.is_editing()) else { return };
        // Too many to have been kept: the step has them all.
        let whole = if all.contains(&Change::All) { self.touched() } else { vec![] };
        let all = if whole.is_empty() { all } else { &whole };
        if !all.is_empty() {
            f(self, all, ends);
            self.history.tended = self.cursor()
        }
    }
    /// What the open step changed, each thing once.
    fn touched(&self) -> Vec<Change> {
        let of = |op: &Op| {
            Some(match *op {
                Op::Attr { node, name, .. } => Change::Attr(node, name),
                Op::Tag { node, .. } => Change::Attr(node, name::NOTHING),
                Op::Text { node, .. } => Change::Text(node),
                Op::Insert { node, parent, .. } => Change::Inserted { node, parent },
                Op::Remove { node, parent, .. } => Change::Removed { node, parent },
                _ => return None,
            })
        };
        self.history.open.iter().flat_map(|s| &s.ops).filter_map(of).collect()
    }
    pub fn is_editing(&self) -> bool {
        self.history.open.is_some()
    }
    /// Ends the step; one that did nothing leaves no trace.
    pub fn commit(&mut self) {
        self.commit_as(0)
    }
    /// Ends the step as more of the last one of `by`, even under steps that others ended so since: designs
    /// written side by side, a piece of each at a time, are one step each. What `by` changes must be in
    /// layers of its own. `0` is nobody.
    pub fn commit_as(&mut self, by: u64) {
        if self.history.others.is_some() {
            return;
        }
        let all = self.touched();
        self.tend_to(&all, true);
        self.follow_to_the_end();
        // A copy that keeps a size of its own has its star drawn at that size.
        let all = self.changes_since(self.history.tended).to_vec();
        self.tend_to(&all, true);
        self.close(by)
    }
    /// Ends the step without having anything follow it: for a state that was whole when it was kept.
    pub fn commit_as_is(&mut self) {
        self.close(0)
    }
    fn close(&mut self, by: u64) {
        let Some(mut s) = self.history.open.take() else { return };
        // A drag that comes back to where it began.
        s.ops.retain(|o| !o.is_nothing());
        if s.ops.is_empty() {
            return;
        }
        s.by = by;
        let h = &mut self.history;
        // Where its last step is, when all since can be taken back without it.
        let last = if by == 0 { None } else { h.past.iter().enumerate().rev().take_while(|p| p.1.by != 0).find(|p| p.1.by == by).map(|p| p.0) };
        // A stylesheet is kept whole by each step that changes it: those stay in their order.
        let last = last.filter(|l| l + 1 == h.past.len() || !s.ops.iter().any(|o| matches!(o, Op::Sheet { .. } | Op::TextFile { .. } | Op::Pages { .. })));
        if h.saved.is_some_and(|n| n > last.unwrap_or(h.past.len())) {
            h.saved = None
        }
        match last {
            Some(l) => h.past[l].add(s.ops),
            None => h.past.push(s),
        }
        h.future.clear()
    }
    /// Takes back all that `by` did when nothing came since, and leaves no trace of it.
    pub fn take_back(&mut self, by: u64) -> bool {
        self.commit();
        let h = &mut self.history;
        if by == 0 || h.past.last().is_none_or(|s| s.by != by) {
            return false;
        }
        let n = h.past.iter().rev().take_while(|s| s.by == by).count();
        let gone = h.past.split_off(h.past.len() - n);
        if h.saved.is_some_and(|s| s > h.past.len()) {
            h.saved = None
        }
        for op in gone.iter().rev().flat_map(|s| s.ops.iter().rev()) {
            self.apply(op, false)
        }
        true
    }
    /// Ends the step and puts everything back.
    pub fn cancel(&mut self) {
        let Some(s) = self.history.open.take() else { return };
        for op in s.ops.iter().rev() {
            self.apply(op, false)
        }
    }
    /// A step that changes nothing here: it stands for what was done elsewhere at this time.
    pub fn mark(&mut self, label: &str) {
        self.commit();
        let h = &mut self.history;
        if h.saved.is_some_and(|n| n > h.past.len()) {
            h.saved = None
        }
        h.past.push(Step { label: label.into(), ops: vec![], by: 0 });
        h.future.clear()
    }
    /// How many steps there are to take back, for `reopen`.
    pub fn steps(&self) -> usize {
        self.history.past.len()
    }
    /// What the last step is called.
    pub fn last_label(&self) -> Option<&str> {
        self.history.past.last().map(|s| s.label.as_str())
    }
    /// What the step to do again is called.
    pub fn next_label(&self) -> Option<&str> {
        self.history.future.last().map(|s| s.label.as_str())
    }
    /// Makes one open step again of all those since there were `steps`: words typed one after the other,
    /// once they are all there.
    pub fn reopen(&mut self, steps: usize) {
        self.commit();
        let h = &mut self.history;
        if steps >= h.past.len() {
            return;
        }
        if h.saved.is_some_and(|n| n > steps) {
            h.saved = None
        }
        let mut all = h.past.split_off(steps).into_iter();
        h.open = all.next().map(|mut first| {
            first.ops.extend(all.flat_map(|s| s.ops));
            first
        })
    }
    /// Whose the last step is, as `commit_as` was told; 0 for anyone.
    pub fn last_by(&self) -> u64 {
        self.history.past.last().map_or(0, |s| s.by)
    }
    pub fn can_undo(&self) -> bool {
        !self.history.past.is_empty()
    }
    pub fn can_redo(&self) -> bool {
        !self.history.future.is_empty()
    }
    /// Takes back the last step; gives its name.
    pub fn undo(&mut self) -> Option<String> {
        self.commit();
        let s = self.history.past.pop()?;
        for op in s.ops.iter().rev() {
            self.apply(op, false)
        }
        let label = s.label.clone();
        self.history.future.push(s);
        Some(label)
    }
    pub fn redo(&mut self) -> Option<String> {
        self.commit();
        let s = self.history.future.pop()?;
        for op in &s.ops {
            self.apply(op, true)
        }
        let label = s.label.clone();
        self.history.past.push(s);
        Some(label)
    }
    /// The file holds the document as it is.
    pub fn mark_saved(&mut self) {
        self.commit();
        self.history.saved = Some(self.history.past.len())
    }
    /// The save did not work after all, or the document comes from a copy of unsaved work.
    pub fn mark_unsaved(&mut self) {
        self.history.saved = None
    }
    pub fn is_saved(&self) -> bool {
        self.history.saved == Some(self.history.past.len()) && self.history.open.as_ref().is_none_or(|s| s.ops.is_empty())
    }
    /// Forgets every step: a file just read.
    pub fn start_history(&mut self) {
        self.history = History { number: self.history.number, saved: Some(0), log_base: self.history.log_base + self.history.log.len() as u64, lost: self.history.log_base + self.history.log.len() as u64, ..History::default() };
        self.shared = Default::default();
        self.note(Change::All)
    }

    fn apply(&mut self, op: &Op, forward: bool) {
        match op {
            Op::Attr { node, name, old, new } => self.write_attr(*node, *name, if forward { new.clone() } else { old.clone() }),
            Op::Text { node, old, new } => {
                self.nodes[*node as usize].text = Some(if forward { new.clone() } else { old.clone() });
                self.note(Change::Text(*node))
            }
            Op::Insert { node, parent, before } | Op::Remove { node, parent, before } => {
                // Other people may have moved this node, or those around it, since the step was made.
                let is_there = self.nodes[*node as usize].parent != NONE;
                if matches!(op, Op::Insert { .. }) == forward {
                    if is_there || node == parent || self.is_inside(*parent, *node) {
                        return;
                    }
                    let before = if *before != NONE && self.nodes[*before as usize].parent == *parent { *before } else { NONE };
                    self.link(*node, *parent, before);
                    self.know_again(*node);
                    self.note(Change::Inserted { node: *node, parent: *parent })
                } else if is_there {
                    let parent = self.nodes[*node as usize].parent;
                    self.unlink(*node);
                    self.note(Change::Removed { node: *node, parent })
                }
            }
            Op::Place { node, old, new } => {
                self.places.insert(*node, if forward { *new } else { *old });
                self.note(Change::Placed(*node))
            }
            Op::Tag { node, old, new } => {
                self.nodes[*node as usize].tag = if forward { *new } else { *old };
                self.note(Change::Attr(*node, name::NOTHING))
            }
            Op::Pages { old, new } => {
                self.pages = if forward { new.clone() } else { old.clone() };
                self.note(Change::Pages)
            }
            Op::Sheet { at, old, new } => {
                self.sheets[*at].css = if forward { new.clone() } else { old.clone() };
                self.sheets_changed();
                self.note(Change::All)
            }
            Op::TextFile { name, old, new } => {
                self.text_files.insert(name.clone(), if forward { new.clone() } else { old.clone() });
                self.sheets_changed();
                self.note(Change::TextFile)
            }
        }
    }
    /// A deleted component made again took the ids of the one that comes back.
    fn know_again(&mut self, id: Id) {
        let own = self.nodes[id as usize].attr(name::KALKA_ID);
        if own.is_some_and(|o| self.by_id.get(o) != Some(&id)) {
            for n in self.walk(id).collect::<Vec<_>>() {
                self.know(n)
            }
        }
    }
    fn write_attr(&mut self, id: Id, name: Name, value: Option<Arc<str>>) {
        let n = &mut self.nodes[id as usize];
        let at = n.attrs.iter().position(|a| a.name == name);
        match (at, value) {
            (Some(i), Some(v)) => n.attrs[i].value = v,
            (Some(i), None) => {
                let mut all = std::mem::take(&mut n.attrs).into_vec();
                all.remove(i);
                n.attrs = all.into()
            }
            (None, Some(value)) => {
                let mut all = std::mem::take(&mut n.attrs).into_vec();
                all.push(Attr { name, value });
                n.attrs = all.into()
            }
            (None, None) => {}
        }
        if name == name::KALKA_ID {
            self.know(id)
        }
        self.note(Change::Attr(id, name))
    }

    /// Does a change, records it, and closes the step it had to open.
    fn record(&mut self, label: &str, op: Op) {
        if self.history.others.is_some() {
            self.apply(&op, true);
            return self.history.others.as_mut().expect("others are at work").push(op);
        }
        let own = self.history.open.is_none();
        if own {
            self.begin(label)
        }
        self.apply(&op, true);
        let h = &mut self.history;
        let ops = &mut h.open.as_mut().expect("a step is open").ops;
        // A drag sets the same attribute a hundred times: only where it started and ended counts.
        let before = slot_of(&op).and_then(|s| match h.slots.entry(s) {
            Entry::Occupied(e) => Some(*e.get()),
            Entry::Vacant(e) => {
                e.insert(ops.len());
                None
            }
        });
        match (op, before.map(|i| &mut ops[i])) {
            (Op::Attr { new, .. }, Some(Op::Attr { new: last, .. })) => *last = new,
            (Op::Place { new, .. }, Some(Op::Place { new: last, .. })) => *last = new,
            (Op::Text { new, .. }, Some(Op::Text { new: last, .. })) => *last = new,
            (op, _) => ops.push(op),
        }
        if own {
            self.commit()
        }
    }

    // ---- changes

    pub fn set_attr(&mut self, id: Id, name: Name, value: &str) {
        let old = self.nodes[id as usize].attrs.iter().find(|a| a.name == name).map(|a| a.value.clone());
        if old.as_deref() != Some(value) {
            self.record("Edit", Op::Attr { node: id, name, old, new: Some(value.into()) })
        }
    }
    /// Its `data-kalka-id`, given now when it has none, and not a step: something outside the history, a
    /// comment, holds on to it.
    pub fn lasting_id(&mut self, id: Id) -> String {
        let has = self.attr(id, name::KALKA_ID);
        if !has.is_empty() {
            return has.into();
        }
        let new = self.fresh_id();
        self.write_attr(id, name::KALKA_ID, Some(new.as_str().into()));
        self.mark_unsaved();
        new
    }
    pub fn remove_attr(&mut self, id: Id, name: Name) {
        let old = self.nodes[id as usize].attrs.iter().find(|a| a.name == name).map(|a| a.value.clone());
        if old.is_some() {
            self.record("Edit", Op::Attr { node: id, name, old, new: None })
        }
    }
    /// Sets a declaration of the node's own style; removes it with `""`.
    pub fn set_style(&mut self, id: Id, name: &str, value: &str) {
        if self.style(id, name) == value && !crate::style::is_hidden(self.attr(id, name::STYLE), name) {
            return;
        }
        let to = set_decl(self.attr(id, name::STYLE), name, value);
        if to.is_empty() { self.remove_attr(id, name::STYLE) } else { self.set_attr(id, name::STYLE, &to) }
    }
    /// Sets several declarations at once; `""` removes one.
    pub fn set_styles<S: AsRef<str>>(&mut self, id: Id, all: &[(&str, S)]) {
        let mut to = self.attr(id, name::STYLE).to_string();
        for (n, v) in all {
            if crate::decls(&to).filter(|d| d.0 == *n).last().map_or("", |d| d.1) != v.as_ref() || crate::style::is_hidden(&to, n) {
                to = set_decl(&to, n, v.as_ref())
            }
        }
        self.set_css(id, &to)
    }
    /// Replaces the whole style of a node.
    pub fn set_css(&mut self, id: Id, css: &str) {
        if css.is_empty() { self.remove_attr(id, name::STYLE) } else { self.set_attr(id, name::STYLE, css) }
    }
    /// Changes the words of a `Text` node.
    pub fn set_text(&mut self, id: Id, text: &str) {
        let n = &self.nodes[id as usize];
        debug_assert!(matches!(n.kind, Kind::Text | Kind::Raw));
        if n.text() != text {
            let old = n.text.clone().unwrap_or_default();
            self.record("Edit text", Op::Text { node: id, old, new: text.into() })
        }
    }
    /// Other words in a text layer. Where only a part of them changes and one node says it, the others keep
    /// theirs and their look: the cents of a price stay small. Else all take the look of the first ones.
    pub fn set_words(&mut self, id: Id, words: &str) {
        let all: Vec<Id> = self.walk(id).filter(|i| self.nodes[*i as usize].kind == Kind::Text).collect();
        if all.is_empty() {
            let t = self.create_text(words);
            return self.insert(t, id, NONE);
        }
        let old: String = all.iter().map(|t| self.nodes[*t as usize].text()).collect();
        let (from, to) = (old.len() - old.trim_start().len(), old.trim_end().len());
        let said = old.get(from..to).unwrap_or_default();
        let head: usize = said.chars().zip(words.chars()).take_while(|(a, b)| a == b).map(|c| c.0.len_utf8()).sum();
        let tail: usize = said[head..].chars().rev().zip(words[head..].chars().rev()).take_while(|(a, b)| a == b).map(|c| c.0.len_utf8()).sum();
        let (a, b) = (from + head, to.max(from) - tail);
        let mut at = 0;
        for t in &all {
            let text = self.nodes[*t as usize].text();
            if !text.is_empty() && at <= a && b <= at + text.len() && (a < at + text.len() || b == old.len() || a == b) {
                let new = format!("{}{}{}", &text[..a - at], &words[head..words.len() - tail], &text[b - at..]);
                return self.set_text(*t, &new);
            }
            at += text.len()
        }
        let first = all.iter().position(|t| !self.nodes[*t as usize].text().trim().is_empty()).unwrap_or(0);
        for (i, t) in all.iter().enumerate() {
            self.set_text(*t, if i == first { words } else { "" })
        }
    }
    pub fn set_tag(&mut self, id: Id, tag: &str) {
        let (old, new) = (self.nodes[id as usize].tag, Name::of(tag));
        if old != new {
            self.record("Edit", Op::Tag { node: id, old, new })
        }
    }
    /// A new element, nowhere yet: `insert` puts it in a page.
    pub fn create(&mut self, tag: &str) -> Id {
        let id = self.push_node(Node::new(Kind::Element, Name::of(tag)));
        let kalka = self.fresh_id();
        self.nodes[id as usize].attrs = Box::new([Attr { name: name::KALKA_ID, value: kalka.into() }]);
        self.know(id);
        id
    }
    pub fn create_text(&mut self, text: &str) -> Id {
        let id = self.push_node(Node::new(Kind::Text, name::NOTHING));
        self.nodes[id as usize].text = Some(text.into());
        id
    }
    /// Markup kept as written, such as a `<style>`, nowhere yet.
    pub fn create_raw(&mut self, markup: &str) -> Id {
        let id = self.push_node(Node::new(Kind::Raw, name::NOTHING));
        self.nodes[id as usize].text = Some(markup.into());
        id
    }
    /// Puts a node that is nowhere in `parent`, before one of its children or at the end with `NONE`.
    pub fn insert(&mut self, id: Id, parent: Id, before: Id) {
        assert!(self.nodes[id as usize].parent == NONE && id != parent && !self.is_inside(parent, id), "a node has one place");
        self.record("Add", Op::Insert { node: id, parent, before })
    }
    /// Takes a node out of its page.
    pub fn remove(&mut self, id: Id) {
        let n = &self.nodes[id as usize];
        if n.parent != NONE {
            let (parent, before) = (n.parent, n.next);
            self.record("Delete", Op::Remove { node: id, parent, before })
        }
    }
    /// Moves a node in the tree. `false` when it would go in itself.
    pub fn move_to(&mut self, id: Id, parent: Id, before: Id) -> bool {
        if id == parent || self.is_inside(parent, id) || before == id {
            return before == id;
        }
        if self.nodes[id as usize].parent == parent && self.nodes[id as usize].next == before {
            return true;
        }
        let own = self.history.open.is_none();
        if own {
            self.begin("Move")
        }
        self.remove(id);
        self.insert(id, parent, before);
        if own {
            self.commit()
        }
        true
    }
    /// Moves an artboard on the canvas.
    pub fn set_place(&mut self, id: Id, x: f32, y: f32) {
        let old = self.place(id);
        if old != (x, y) {
            self.record("Move", Op::Place { node: id, old, new: (x, y) })
        }
    }
    /// A copy of a node and all it holds, with ids of its own, nowhere yet.
    pub fn copy(&mut self, id: Id) -> Id {
        let mut ids = vec![];
        let new = self.copy_with(id, &mut |d, from, attrs| {
            if let (Some(old), Some(a)) = (d.node(from).attr(name::KALKA_ID), attrs.iter().find(|a| a.name == name::KALKA_ID)) {
                ids.push((format!("\"{old}\""), format!("\"{}\"", a.value)))
            }
        });
        self.rename_in_props(new, &ids.into_iter().collect());
        new
    }
    /// Has the props of a node and all it holds follow the ids its layers were given, both with their quotes.
    pub(crate) fn rename_in_props(&mut self, top: Id, ids: &HashMap<String, String>) {
        for n in self.walk(top).collect::<Vec<_>>() {
            // Rules that see one layer by its id see its copy.
            let node = &mut self.nodes[n as usize];
            if let Some(css) = node.text.as_deref().filter(|t| node.kind == Kind::Raw && t.contains(MARK)) {
                node.text = Some(with_marks(css, ids).into())
            }
            for a in self.nodes[n as usize].attrs.iter_mut().filter(|a| a.name == name::KALKA_PROPS) {
                // What an instance changed is listed by the ids of its layers.
                if let Some(i) = a.value.find("\"instanceOverrides\":") {
                    a.value = format!("{}{}", &a.value[..i], with_ids(&a.value[i..], ids)).into()
                }
                if let Some(to) = with_source(&a.value, ids) {
                    a.value = to.into()
                }
            }
        }
    }
    /// A copy whose attributes `edit` may change: it is given the node each comes from, and what it will
    /// have, with its own id already.
    pub fn copy_with(&mut self, id: Id, edit: &mut dyn FnMut(&Doc, Id, &mut Vec<Attr>)) -> Id {
        let from = &self.nodes[id as usize];
        let mut attrs = from.attrs.to_vec();
        let to = Node { attrs: Box::new([]), parent: NONE, first: NONE, last: NONE, prev: NONE, next: NONE, rev: 0, ..from.clone() };
        if let Some(a) = attrs.iter_mut().find(|a| a.name == name::KALKA_ID) {
            a.value = self.fresh_id().into()
        }
        edit(self, id, &mut attrs);
        let new = self.push_node(to);
        self.nodes[new as usize].attrs = attrs.into();
        self.know(new);
        let children: Vec<Id> = self.children(id).collect();
        for c in children {
            let k = self.copy_with(c, edit);
            self.link(k, new, NONE)
        }
        new
    }

    /// A copy of a node of another document, nowhere yet, without what `leave` says yes to. A layer keeps
    /// its id when nothing here has it. `made` is told each node with the one it comes from.
    pub fn copy_from(&mut self, from: &Doc, id: Id, leave: &dyn Fn(Id) -> bool, made: &mut dyn FnMut(Id, Id)) -> Id {
        let n = &from.nodes[id as usize];
        let new = self.push_node(Node { attrs: Box::new([]), parent: NONE, first: NONE, last: NONE, prev: NONE, next: NONE, rev: 0, ..n.clone() });
        let mut attrs = n.attrs.to_vec();
        if let Some(a) = attrs.iter_mut().find(|a| a.name == name::KALKA_ID)
            && self.by_kalka_id(&a.value).is_some()
        {
            a.value = self.fresh_id().into()
        }
        self.nodes[new as usize].attrs = attrs.into();
        self.know(new);
        made(id, new);
        for c in from.children(id).filter(|c| !leave(*c)) {
            let k = self.copy_from(from, c, leave, made);
            self.link(k, new, NONE)
        }
        new
    }

    // ---- pages and stylesheets

    pub fn set_pages(&mut self, label: &str, pages: Vec<Page>) {
        if pages != self.pages {
            let old = self.pages.clone();
            self.record(label, Op::Pages { old, new: pages })
        }
    }
    /// An empty page at the end; gives its place.
    pub fn add_page(&mut self, name: &str) -> usize {
        let body = self.push_node(Node::new(Kind::Body, name::BODY));
        let file = (self.pages.len() + 1..).map(|n| format!("pages/page-{n}.html")).find(|f| self.pages.iter().all(|p| p.file != *f)).expect("numbers go on");
        let id = self.fresh_id();
        let head = self.pages.first().map(|p| p.head.clone()).unwrap_or_default();
        let mut all = self.pages.clone();
        all.push(Page { id, name: name.into(), file, body, head, internal: false });
        self.set_pages("Add page", all);
        self.pages.len() - 1
    }
    /// Changes a stylesheet of the document, or adds it.
    pub fn set_sheet(&mut self, file: &str, css: &str) {
        let at = match self.sheets.iter().position(|s| s.file == file) {
            Some(i) => i,
            None => {
                self.sheets.push(Sheet { file: file.into(), css: "".into() });
                self.sheets.len() - 1
            }
        };
        if &*self.sheets[at].css != css {
            let old = self.sheets[at].css.clone();
            self.record("Edit styles", Op::Sheet { at, old, new: css.into() })
        }
    }
    /// Changes a text kept beside the pages.
    pub fn set_text_file(&mut self, name: &str, text: &str) {
        let old: Arc<str> = self.text_files.get(name).cloned().unwrap_or_default();
        if &*old != text {
            self.record("Edit", Op::TextFile { name: name.into(), old, new: text.into() })
        }
    }
    /// A text just read, without a step.
    pub fn read_text_file(&mut self, name: &str, text: &str) {
        self.text_files.insert(name.into(), text.into());
        self.sheets_changed();
        self.note(Change::TextFile)
    }
    /// A document just read: its stylesheets, without a step.
    pub fn read_sheet(&mut self, file: &str, css: &str) {
        self.sheets_changed();
        self.sheets.push(Sheet { file: file.into(), css: css.into() })
    }
    /// A page just read, without a step.
    pub fn read_in_page(&mut self, page: Page) {
        self.pages.push(page)
    }
    pub fn read_place(&mut self, id: Id, x: f32, y: f32) {
        self.places.insert(id, (x, y));
    }
}

/// A piece of JSON with the strings that are old ids replaced by the new ones.
fn with_ids(json: &str, ids: &HashMap<String, String>) -> String {
    let mut out = String::with_capacity(json.len());
    let mut rest = json;
    while let Some(i) = rest.find('"') {
        let end = rest[i + 1..].bytes().scan(false, |esc, c| Some(if std::mem::take(esc) { false } else { *esc = c == b'\\'; c == b'"' })).position(|q| q);
        let Some(end) = end.map(|e| i + 1 + e + 1) else { break };
        out.push_str(&rest[..i]);
        out.push_str(ids.get(&rest[i..end]).map_or(&rest[i..end], |s| s));
        rest = &rest[end..]
    }
    out.push_str(rest);
    out
}

const MARK: &str = "[data-kalka-id=\"";
/// A `<style>` whose rules go by the ids layers have now.
fn with_marks(css: &str, ids: &HashMap<String, String>) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(i) = rest.find(MARK).map(|i| i + MARK.len() - 1) {
        let Some(end) = rest[i + 1..].find('"').map(|e| i + e + 2) else { break };
        out.push_str(&rest[..i]);
        out.push_str(ids.get(&rest[i..end]).map_or(&rest[i..end], |s| s));
        rest = &rest[end..]
    }
    out + rest
}

/// The same for a layer of a screen drawn for another width: copied without the one it follows, it follows
/// none. `None` when it says nothing of it.
fn with_source(json: &str, ids: &HashMap<String, String>) -> Option<String> {
    const SOURCE: &str = "\"responsiveSource\":";
    let from = json.find(SOURCE)?;
    let at = from + SOURCE.len();
    let end = at + 1 + json[at..].strip_prefix('"')?.find('"')? + 1;
    if let Some(to) = ids.get(&json[at..end]) {
        return Some(format!("{}{to}{}", &json[..at], &json[end..]));
    }
    let (start, rest) = (&json[..from], &json[end..]);
    Some(match rest.strip_prefix(',') {
        Some(rest) => format!("{start}{rest}"),
        None => format!("{}{rest}", start.strip_suffix(',').unwrap_or(start)),
    })
}

fn slot_of(op: &Op) -> Option<Slot> {
    match op {
        Op::Attr { node, name, .. } => Some((*node, 0, *name)),
        Op::Place { node, .. } => Some((*node, 1, name::NOTHING)),
        Op::Text { node, .. } => Some((*node, 2, name::NOTHING)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc() -> (Doc, Id, Id) {
        let mut d = Doc::new();
        d.add_page("Page 1");
        let body = d.pages[0].body;
        d.read_nodes("<div style=\"left: 1px\"><p>One</p><p>Two</p></div>", body);
        d.start_history();
        let a = d.children(body).next().unwrap();
        (d, body, a)
    }

    #[test]
    fn some_nodes_in_the_order_of_the_document() {
        let (mut d, body, a) = doc();
        d.read_nodes("<section><i><b></b></i><u></u></section><s></s>", body);
        let all: Vec<Id> = d.walk(body).skip(1).collect();
        let mut some: Vec<Id> = all.iter().copied().step_by(2).collect();
        let right = some.clone();
        some.reverse();
        assert_eq!(d.in_order(body, &some), right);
        assert_eq!(d.in_order(body, &all), all);
        // One taken out, or of another page, is not there.
        d.remove(a);
        assert!(d.in_order(body, &[a]).is_empty())
    }

    #[test]
    fn a_drag_is_one_step() {
        let (mut d, _, a) = doc();
        let from = d.cursor();
        d.begin("Move");
        for x in 0..100 {
            d.set_style(a, "left", &format!("{x}px"))
        }
        d.commit();
        assert_eq!(d.style(a, "left"), "99px");
        assert_eq!(d.changes_since(from).len(), 100);
        assert_eq!(d.history.past.last().unwrap().ops.len(), 1);
        assert_eq!(d.undo().as_deref(), Some("Move"));
        assert_eq!(d.style(a, "left"), "1px");
        d.redo();
        assert_eq!(d.style(a, "left"), "99px");
    }

    #[test]
    fn designs_written_side_by_side_are_a_step_each() {
        let (mut d, body, a) = doc();
        let before = d.outer_html(body);
        let mut roots = vec![];
        let mut words = vec![];
        for by in [1, 2] {
            d.begin("Write HTML");
            let r = d.create("div");
            d.insert(r, body, NONE);
            let t = d.create_text("");
            d.insert(t, r, NONE);
            d.commit_as(by);
            roots.push(r);
            words.push(t)
        }
        d.mark_saved();
        for n in 0..20 {
            for by in [1, 2] {
                d.begin("Write HTML");
                d.set_text(words[by - 1], &format!("{n}"));
                let p = d.create("p");
                d.insert(p, roots[by - 1], NONE);
                d.commit_as(by as u64)
            }
        }
        assert!(d.steps() == 2 && !d.is_saved());
        let after = d.outer_html(body);
        d.undo();
        assert!(d.page_of(roots[1]).is_none() && d.children(roots[0]).count() == 21);
        d.undo();
        assert_eq!(d.outer_html(body), before);
        d.redo();
        d.redo();
        assert_eq!(d.outer_html(body), after);
        // The person's own is not passed over.
        d.set_style(a, "left", "5px");
        d.begin("Write HTML");
        d.set_text(words[0], "more");
        d.commit_as(1);
        assert_eq!(d.steps(), 4);
        assert!(!d.take_back(2) && d.take_back(1));
        assert_eq!((d.steps(), d.node(words[0]).text()), (3, "19"));
        assert!(!d.can_redo());
    }

    #[test]
    fn what_is_scrapped_makes_room() {
        let (mut d, _, _) = doc();
        let n = d.len();
        for _ in 0..5 {
            let l = d.read_loose("<div><p data-kalka-id='x'>a</p></div>", None, &mut |_, _| true);
            assert!(d.by_id.contains_key("x"));
            d.scrap(l);
            assert!(!d.by_id.contains_key("x"))
        }
        assert_eq!(d.len(), n + 4);
    }

    #[test]
    fn moving_and_undoing_leaves_the_tree_as_it_was() {
        let (mut d, body, a) = doc();
        let html = d.outer_html(a);
        let [one, two] = d.children(a).collect::<Vec<_>>()[..] else { panic!() };
        assert!(!d.move_to(a, one, NONE));
        d.move_to(two, a, one);
        assert_eq!(d.children(a).collect::<Vec<_>>(), [two, one]);
        assert_eq!(d.children_back(a).collect::<Vec<_>>(), [one, two]);
        d.move_to(one, body, a);
        d.remove(a);
        assert_eq!(d.children(body).collect::<Vec<_>>(), [one]);
        assert_eq!(d.page_of(two), None);
        for _ in 0..3 {
            d.undo();
        }
        assert_eq!(d.outer_html(a), html);
        assert!(!d.can_undo());
        assert!(d.is_saved());
    }

    #[test]
    fn a_copy_has_ids_of_its_own() {
        let (mut d, body, _) = doc();
        let k = d.create("div");
        d.insert(k, body, NONE);
        let c = d.copy(k);
        d.insert(c, body, NONE);
        assert_ne!(d.attr(k, name::KALKA_ID), d.attr(c, name::KALKA_ID));
        assert_eq!(d.by_kalka_id(d.attr(c, name::KALKA_ID)), Some(c));
    }

    #[test]
    fn cancel_puts_everything_back() {
        let (mut d, body, a) = doc();
        d.begin("Draw");
        let k = d.create("div");
        d.insert(k, body, a);
        d.set_style(a, "left", "");
        d.cancel();
        assert_eq!((d.children(body).count(), d.style(a, "left"), d.can_undo()), (1, "1px", false));
    }

    #[test]
    fn a_view_too_far_behind_starts_again() {
        let (mut d, _, a) = doc();
        let from = d.cursor();
        for x in 0..LOG_LIMIT {
            d.set_style(a, "left", &format!("{x}px"))
        }
        assert_eq!((d.changes_since(from)[0], d.knows_since(from)), (Change::All, false));
        let now = d.cursor();
        assert!(d.knows_since(now));
        d.set_place(a, 5.0, 6.0);
        assert_eq!(d.changes_since(now), [Change::Placed(a)]);
    }

    /// Writes each colour set on the first layer on the second.
    struct Mirror(Id, Id);
    impl crate::Follower for Mirror {
        fn follow(&mut self, d: &mut Doc) {
            for x in d.did(|n| n == self.0) {
                if let crate::Did::Attr { new: Some(v), .. } = x {
                    d.set_attr(self.1, name::STYLE, &v)
                }
            }
        }
    }

    #[test]
    fn what_follows_an_edit_is_undone_with_it() {
        let (mut d, _, a) = doc();
        let [one, two] = d.children(a).collect::<Vec<_>>()[..] else { panic!() };
        d.set_follower(Box::new(Mirror(one, two)));
        d.set_style(one, "color", "red");
        assert_eq!(d.style(two, "color"), "red");
        d.begin("Drag");
        d.set_style(one, "color", "blue");
        d.follow();
        assert_eq!(d.style(two, "color"), "blue");
        d.cancel();
        assert_eq!(d.style(two, "color"), "red");
        d.undo();
        assert_eq!((d.style(one, "color"), d.style(two, "color")), ("", ""));
        d.redo();
        assert_eq!(d.style(two, "color"), "red");
    }

    #[test]
    fn a_drag_of_many_layers_keeps_one_change_each() {
        let (mut d, body, _) = doc();
        let all: Vec<Id> = (0..200)
            .map(|_| {
                let k = d.create("div");
                d.insert(k, body, NONE);
                k
            })
            .collect();
        d.begin("Move");
        for x in 0..50 {
            for k in &all {
                d.set_place(*k, x as f32, 0.0)
            }
        }
        d.commit();
        assert_eq!(d.history.past.last().unwrap().ops.len(), 199 + 1);
    }

    #[test]
    fn a_copied_instance_lists_its_own_layers() {
        let mut d = Doc::new();
        d.add_page("Page 1");
        let body = d.pages[0].body;
        d.read_nodes(r#"<div data-kalka-id="i" data-kalka-props='{"componentId":"t","instanceOverrides":{"descendants":{"$$map":[["t",{"$$map":[["text","a\"t"]]}]]}}}'><p data-kalka-id="t">x</p></div>"#, body);
        let i = d.by_kalka_id("i").unwrap();
        let c = d.copy(i);
        let t = d.attr(d.children(c).next().unwrap(), name::KALKA_ID).to_string();
        let said = d.attr(c, name::KALKA_PROPS);
        assert!(said.starts_with(r#"{"componentId":"t","#) && said.contains(&format!(r#"[["{t}",{{"$$map":[["text","a\"t"]]"#)), "{said}");
    }

    #[test]
    fn a_text_beside_the_pages_is_undone() {
        let (mut d, ..) = doc();
        d.read_text_file("a.json", "1");
        d.set_text_file("a.json", "2");
        assert_eq!(&*d.text_file("a.json"), "2");
        d.undo();
        assert_eq!((&*d.text_file("a.json"), &*d.text_file("b.json")), ("1", ""));
    }
}
