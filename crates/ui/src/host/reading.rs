// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Words that are only read, chosen as on a page: from one text to another of the same box, then copied.
use super::Host;
use crate::field::word_around;
use crate::input::{Key, Mods};
use crate::tree::{Dir, Hand, NONE, What};
use std::collections::HashMap;

/// A text, and a byte of it.
type Spot = (u64, usize);

/// What is chosen, in the box of this name.
#[derive(Clone, Copy, PartialEq)]
pub(crate) struct Reading {
    of: u64,
    from: Spot,
    to: Spot,
}

/// The part that is chosen of each text, and all of it as it is copied.
#[derive(Default)]
pub(crate) struct Lit {
    pub parts: HashMap<u64, (usize, usize)>,
    pub words: String,
}

impl<M: Clone + 'static> Host<M> {
    /// The box whose words are read there, unless a control is in the way.
    pub(super) fn read_at(&self, i: u32) -> Option<u32> {
        for i in self.tree.chain(i) {
            if self.tree.hands(i).any(|h| matches!(h, Hand::Reads)) {
                return Some(i);
            }
            if self.is_apart(i) {
                return None;
            }
        }
        None
    }
    /// Its words are those of a control, or float over the others.
    fn is_apart(&self, i: u32) -> bool {
        let n = &self.tree.nodes[i as usize];
        n.bx.float.is_some() || matches!(n.what, What::Field(_)) || self.tree.hands(i).any(|h| matches!(h, Hand::Click(_) | Hand::Pointer(_) | Hand::Drag(_)))
    }
    /// The texts of a box, in the order they are read.
    fn texts(&self, of: u32) -> Vec<u32> {
        let (mut all, mut i) = (vec![], of + 1);
        while i < self.tree.nodes[of as usize].end {
            let n = &self.tree.nodes[i as usize];
            if self.is_apart(i) {
                i = n.end;
                continue;
            }
            if matches!(&n.what, What::Text { rows, .. } if !rows.is_empty()) {
                all.push(i)
            }
            i += 1
        }
        all
    }
    /// The place nearest to the pointer: in the text at its height, else at the end of the one above.
    fn spot(&self, of: u32) -> Option<Spot> {
        let (x, y) = self.core.at;
        let far = |i: &u32| {
            let r = self.tree.nodes[*i as usize].rect;
            ((r.y - y).max(y - r.bottom()).max(0.0), (r.x - x).max(x - r.right()).max(0.0))
        };
        let i = self.texts(of).into_iter().min_by(|a, b| {
            let (a, b) = (far(a), far(b));
            a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1))
        })?;
        let n = &self.tree.nodes[i as usize];
        let What::Text { style, text, rows } = &n.what else { return None };
        let at = if y < n.rect.y {
            0
        } else if y >= n.rect.bottom() {
            text.len()
        } else {
            let row = &rows[(((y - n.rect.y) / style.line_height()) as usize).min(rows.len() - 1)];
            (row.start + row.words.byte_at(x - n.rect.x - style.start(n.rect.w, row.words.width))).min(row.end)
        };
        Some((n.id, text.floor_char_boundary(at)))
    }
    /// The pointer is on words that can be chosen.
    pub(super) fn is_on_words(&self) -> bool {
        let (x, y) = self.core.at;
        let Some(of) = self.read_at(self.tree.hit(x, y)) else { return false };
        self.texts(of).into_iter().any(|i| {
            let n = &self.tree.nodes[i as usize];
            n.rect.holds(x, y) && n.sight.holds(x, y)
        })
    }

    /// A press in such a box: once puts one end there, twice takes the word, three times the paragraph.
    pub(super) fn read_from(&mut self, of: u32, clicks: u8) {
        let Some(at) = self.spot(of) else { return };
        let id = self.tree.nodes[of as usize].id;
        let (from, to) = match clicks {
            1 if self.core.mods.shift => (self.core.reading.filter(|r| r.of == id).map_or(at, |r| r.from), at),
            1 => (at, at),
            _ => {
                let text = self.tree.find(at.0).map_or("", |i| self.text(i));
                let (a, b) = if clicks == 2 { word_around(text, at.1) } else { (0, text.len()) };
                ((at.0, a), (at.0, b))
            }
        };
        self.core.reading = Some(Reading { of: id, from, to });
        self.light()
    }
    /// The other end goes where the pointer is.
    pub(super) fn read_to(&mut self) {
        let Some(r) = self.core.reading else { return };
        let to = self.tree.find(r.of).and_then(|of| self.spot(of));
        self.core.reading = Some(Reading { to: to.unwrap_or(r.to), ..r });
        self.light()
    }
    /// A right press takes the word under it, unless it is on what is chosen.
    pub(super) fn read_right(&mut self, of: u32) {
        let Some((id, at)) = self.spot(of).filter(|_| self.is_on_words()) else { return };
        if self.core.lit.parts.get(&id).is_none_or(|p| at < p.0 || at > p.1) {
            self.read_from(of, 2)
        }
    }
    fn text(&self, i: u32) -> &str {
        if let What::Text { text, .. } = &self.tree.nodes[i as usize].what { text } else { "" }
    }

    /// Finds again what is chosen: the texts may have grown or moved since. Nothing is once one end is gone.
    pub(super) fn light(&mut self) {
        let Some(r) = self.core.reading else {
            if !self.core.lit.parts.is_empty() {
                self.core.lit = Lit::default()
            }
            return;
        };
        let mut lit = Lit::default();
        let all = self.tree.find(r.of).map_or(vec![], |of| self.texts(of));
        let find = |s: Spot| all.iter().position(|i| self.tree.nodes[*i as usize].id == s.0).map(|i| (i, s.1));
        if let (Some(a), Some(b)) = (find(r.from), find(r.to)) {
            let (a, b) = (a.min(b), a.max(b));
            let mut last = None;
            for (n, i) in all.iter().enumerate().take(b.0 + 1).skip(a.0) {
                let text = self.text(*i);
                let from = text.floor_char_boundary(if n == a.0 { a.1 } else { 0 });
                let to = text.floor_char_boundary(if n == b.0 { b.1 } else { text.len() });
                if from >= to {
                    continue;
                }
                if let Some(l) = last.replace(*i) {
                    lit.words.push_str(self.between(l, *i))
                }
                lit.words.push_str(&text[from..to]);
                lit.parts.insert(self.tree.nodes[*i as usize].id, (from, to));
            }
        } else {
            self.core.reading = None
        }
        self.core.lit = lit
    }
    /// What parts two texts once copied: those side by side stay on a line, the lines of a list follow each
    /// other, paragraphs are apart.
    fn between(&self, a: u32, b: u32) -> &'static str {
        let (p, q) = (&self.tree.nodes[a as usize], &self.tree.nodes[b as usize]);
        let in_row = |n: u32| n != NONE && matches!(self.tree.nodes[n as usize].what, What::Box(Dir::Row));
        if q.rect.y < p.rect.bottom() - 1.0 && q.rect.x >= p.rect.right() {
            " "
        } else if in_row(p.parent) && in_row(q.parent) {
            "\n"
        } else {
            "\n\n"
        }
    }

    /// The keys of a page that is read: copy, all, and none.
    pub(super) fn read_key(&mut self, key: Key, mods: Mods) -> bool {
        let Some(r) = self.core.reading else { return false };
        let some = !self.core.lit.words.is_empty();
        match key {
            Key::Char('c') if mods == Mods::CMD && some => self.core.clipboard.write(&self.core.lit.words),
            Key::Char('a') if mods == Mods::CMD => {
                let all = self.tree.find(r.of).map_or(vec![], |of| self.texts(of));
                let (Some(a), Some(b)) = (all.first(), all.last()) else { return false };
                let id = |i: u32| self.tree.nodes[i as usize].id;
                self.core.reading = Some(Reading { from: (id(*a), 0), to: (id(*b), self.text(*b).len()), ..r });
                self.light()
            }
            Key::Esc if mods == Mods::NONE && some => self.stop_reading(),
            _ => return false,
        }
        true
    }
    pub(super) fn stop_reading(&mut self) {
        self.core.reading = None;
        self.light()
    }
}
