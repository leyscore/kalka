// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Which layer of a state is which of the other.
use kalka_doc::{Doc, Id, NONE, name};
use std::collections::{HashMap, HashSet};

/// The nodes of two states that are the same one: by their ids, and those without one by where they are
/// and what they hold.
pub(crate) struct Pairs {
    /// By the ids of the first state, and by those of the second; `NONE` for one the other lacks.
    to: Vec<Id>,
    from: Vec<Id>,
}

impl Pairs {
    pub fn to(&self, a: Id) -> Option<Id> {
        self.to.get(a as usize).copied().filter(|i| *i != NONE)
    }
    pub fn from(&self, b: Id) -> Option<Id> {
        self.from.get(b as usize).copied().filter(|i| *i != NONE)
    }
    fn put(&mut self, a: Id, b: Id) {
        self.to[a as usize] = b;
        self.from[b as usize] = a
    }

    /// `apart` holds ids that both states gave to layers of their own.
    pub fn of(a: &Doc, b: &Doc, apart: &HashSet<String>) -> Pairs {
        let size = |d: &Doc| d.pages().iter().flat_map(|p| d.walk(p.body)).max().map_or(0, |m| m as usize + 1);
        let mut out = Pairs { to: vec![NONE; size(a)], from: vec![NONE; size(b)] };
        let mut known: HashMap<&str, Vec<Id>> = HashMap::new();
        for n in a.pages().iter().flat_map(|p| a.walk(p.body)) {
            let k = a.attr(n, name::KALKA_ID);
            if !k.is_empty() && !apart.contains(k) {
                known.entry(k).or_default().push(n)
            }
        }
        let twin: HashMap<&str, Id> = a.pages().iter().map(|p| (p.id.as_str(), p.body)).collect();
        for p in b.pages() {
            if let Some(body) = twin.get(p.id.as_str()).filter(|t| out.to(**t).is_none()) {
                out.put(*body, p.body)
            }
        }
        for p in b.pages() {
            for n in b.walk(p.body) {
                let up = out.from(n);
                for k in b.children(n) {
                    let Some(all) = known.get(b.attr(k, name::KALKA_ID)) else { continue };
                    // A file written by hand may use an id twice: the one in the same place first.
                    let free = |i: &&Id| out.to(**i).is_none();
                    let same = all.iter().filter(free).find(|i| up.is_some() && a.parent(**i) == up);
                    if let Some(i) = same.or_else(|| all.iter().find(free)).copied() {
                        out.put(i, k)
                    }
                }
                if let Some(up) = up {
                    out.align(a, up, b, n)
                }
            }
        }
        out
    }

    /// Pairs what has no id in two layers that are the same: what is equal, then what is alike, both in
    /// order.
    fn align(&mut self, a: &Doc, up: Id, b: &Doc, down: Id) {
        let id = |d: &Doc, i: Id| d.attr(i, name::KALKA_ID).to_string();
        // One whose id the other state has somewhere is not for here.
        let left: Vec<Id> = a.children(up).filter(|i| self.to(*i).is_none() && (id(a, *i).is_empty() || b.by_kalka_id(&id(a, *i)).is_none())).collect();
        let right: Vec<Id> = b.children(down).filter(|i| self.from(*i).is_none()).collect();
        if left.is_empty() || right.is_empty() {
            return;
        }
        let html = |d: &Doc, all: &[Id]| -> Vec<String> { all.iter().map(|i| if d.is_layer(*i) { d.outer_html(*i) } else { d.node(*i).text().to_string() }).collect() };
        let (x, y) = (html(a, &left), html(b, &right));
        let may = |i: usize, k: usize| {
            let (l, r) = (a.node(left[i]), b.node(right[k]));
            l.kind() == r.kind() && l.tag_name() == r.tag_name() && (id(a, left[i]).is_empty() || id(b, right[k]).is_empty())
        };
        let mut k = 0;
        let mut last = 0;
        // Each equal one after the last pair; what stands between two pairs goes by its order.
        for i in 0..=x.len() {
            let next = if i == x.len() { Some(y.len()) } else { (k..y.len()).find(|j| y[*j] == x[i] && may(i, *j)) };
            let Some(j) = next else { continue };
            let mut free = k;
            for (l, node) in left.iter().enumerate().take(i).skip(last) {
                if let Some(r) = (free..j).find(|r| may(l, *r)) {
                    self.put(*node, right[r]);
                    free = r + 1
                }
            }
            if i < x.len() {
                self.put(left[i], right[j])
            }
            (last, k) = (i + 1, j + 1)
        }
    }
}
