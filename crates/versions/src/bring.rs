// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Taking what differs from one state to the other.
use crate::facts::{Comparison, Fact, What, bare, fit};
use crate::pair::Pairs;
use crate::rules::rules;
use kalka_doc::{Doc, Id, NONE, Page, decls, name, set_decl};
use kalka_parts::library::relink;
use kalka_parts::variables::Variables;
use kalka_parts::{component_of, instance_of, instances_around, is_closed, is_instance, overrides, set_overrides, swap};
use kalka_style::props;
use std::collections::{HashMap, HashSet};

/// The member of an instance's props that lists what it changed.
const LIST: &str = "instanceOverrides";
/// The one that names what a copy copies.
const SHOWS: &str = "componentId";

/// Brings facts of a comparison, by their places, into the first state, `d`, in one step of undo. With
/// `None` it brings all, those that no line shows included, and `d` is then as `to` is. Otherwise the
/// instances follow the components that change. The files it shows are the caller's to bring.
///
/// Gives how many facts found no place, or `None` when `d` changed since it was compared.
pub fn bring(d: &mut Doc, to: &Doc, c: &Comparison, picked: Option<&[usize]>, label: &str) -> Option<usize> {
    if d.rev() != c.rev || d.is_editing() {
        return None;
    }
    let mut some: Vec<usize> = picked.map_or_else(|| (0..c.facts.len()).collect(), |p| p.iter().copied().filter(|i| *i < c.facts.len()).collect());
    some.sort();
    some.dedup();
    let mut all = Bring { to, pairs: &c.pairs, new: HashMap::new(), ids: HashMap::new(), whole: picked.is_none(), left: 0 };
    let facts: Vec<&Fact> = some.iter().map(|i| &c.facts[*i]).collect();
    d.begin(label);
    if all.whole {
        all.texts(d, &facts);
        all.tree(d, &facts);
        all.fields(d, &facts);
        d.commit_as_is()
    } else {
        all.shared(d, &facts);
        all.ids(d, &c.facts);
        let whole: HashSet<Id> = facts.iter().filter(|f| f.what == What::Prop(SHOWS.into()) && is_instance(to, f.b)).map(|f| f.b).collect();
        let facts: Vec<&Fact> = facts.into_iter().filter(|f| f.b == NONE || !to.up(f.b).any(|i| whole.contains(&i))).collect();
        all.tree(d, &facts);
        let plain: Vec<&Fact> = facts.iter().copied().filter(|f| f.b != NONE && instances_around(to, f.b) == 0).collect();
        all.fields(d, &plain);
        all.instances(d, &whole);
        d.follow();
        // Components before what copies them: a copy that took the change from its own has nothing to say.
        let deep = facts.iter().map(|f| if f.b == NONE { 0 } else { instances_around(to, f.b) }).max().unwrap_or(0);
        for k in 1..=deep {
            let now: Vec<&Fact> = facts.iter().copied().filter(|f| f.b != NONE && instances_around(to, f.b) == k).collect();
            all.fields(d, &now);
            d.follow()
        }
        all.own(d, &facts, &c.facts);
        d.commit()
    }
    Some(all.left)
}

struct Bring<'a> {
    to: &'a Doc,
    pairs: &'a Pairs,
    /// What was made here for layers of the other state.
    new: HashMap<Id, Id>,
    /// Ids that were taken here, with those given in their place.
    ids: HashMap<String, String>,
    whole: bool,
    /// How many found no place.
    left: usize,
}

impl Bring<'_> {
    /// The node here that one of the other state is, if it still is in a page.
    fn here(&self, d: &Doc, b: Id) -> Option<Id> {
        self.new.get(&b).copied().or_else(|| self.pairs.from(b)).filter(|i| d.page_of(*i).is_some())
    }

    // ---- texts

    fn texts(&mut self, d: &mut Doc, facts: &[&Fact]) {
        for f in facts {
            match &f.what {
                What::Sheet(s) => {
                    let css = self.to.sheets().iter().find(|x| x.file == *s).map(|x| x.css.clone()).unwrap_or_default();
                    d.set_sheet(s, &css)
                }
                What::Text(t) => d.set_text_file(t, &self.to.text_file(t)),
                _ => {}
            }
        }
    }

    /// The variables and rules asked for, among those there are.
    fn shared(&mut self, d: &mut Doc, facts: &[&Fact]) {
        let (mut mine, theirs) = (Variables::of(d), Variables::of(self.to));
        let mut some = false;
        for f in facts {
            match &f.what {
                What::Collection(id) => {
                    some = true;
                    let at = mine.collections.iter().position(|c| c.id == *id);
                    match (at, theirs.collections.iter().find(|c| c.id == *id)) {
                        (Some(i), Some(n)) => {
                            let old = &mine.collections[i];
                            let mut c = bare(n);
                            c.variables = old.variables.iter().map(|v| fit(old, v, n)).collect();
                            c.shown = n.default_mode;
                            mine.collections[i] = c
                        }
                        (None, Some(n)) => mine.collections.push(bare(n)),
                        (Some(i), None) => drop(mine.collections.remove(i)),
                        (None, None) => {}
                    }
                }
                What::Variable(id) => {
                    some = true;
                    let old = mine.find(id);
                    let Some((k, i)) = theirs.find(id) else {
                        mine.remove(&[id.as_str()]);
                        continue;
                    };
                    let from = &theirs.collections[k];
                    let Some(at) = mine.collections.iter().position(|c| c.id == from.id) else {
                        // Its collection was not asked for.
                        self.left += 1;
                        continue;
                    };
                    let v = fit(from, &from.variables[i], &mine.collections[at]);
                    if let Some((c, j)) = old.filter(|o| o.0 == at) {
                        mine.collections[c].variables[j] = v
                    } else {
                        if let Some((c, j)) = old {
                            mine.collections[c].variables.remove(j);
                        }
                        // After the one it follows there.
                        let all = &mut mine.collections[at].variables;
                        let place = from.variables[..i].iter().rev().find_map(|p| all.iter().position(|v| v.id == p.id)).map_or(0, |p| p + 1);
                        all.insert(place, v)
                    }
                }
                What::Rule(file, name, nth) => self.rule(d, file, name, *nth),
                _ => {}
            }
        }
        if some && !mine.save(d, "") {
            self.left += 1
        }
    }

    fn rule(&self, d: &mut Doc, file: &str, name: &str, nth: usize) {
        let of = |d: &Doc| d.sheets().iter().find(|s| s.file == file).map(|s| s.css.to_string()).unwrap_or_default();
        let (old, new) = (of(d), of(self.to));
        let (mine, theirs) = (rules(&old), rules(&new));
        let find = |all: &[crate::rules::Rule]| all.iter().position(|r| r.0 == name && r.1 == nth);
        let text = find(&theirs).map(|i| new[theirs[i].2.clone()].to_string());
        let css = match (find(&mine), text) {
            (Some(i), Some(t)) => format!("{}{t}{}", &old[..mine[i].2.start], &old[mine[i].2.end..]),
            (Some(i), None) => format!("{}{}", &old[..mine[i].2.start], old[mine[i].2.end..].trim_start()),
            (None, Some(t)) => {
                // After the one it follows there: the last of two rules wins.
                let at = find(&theirs).unwrap_or(0);
                let after = theirs[..at].iter().rev().find_map(|p| mine.iter().find(|m| m.0 == p.0 && m.1 == p.1)).map_or(0, |m| m.2.end);
                let (a, b) = old.split_at(after);
                format!("{a}{}{t}\n{}", if a.is_empty() { "" } else { "\n" }, b.trim_start())
            }
            (None, None) => return,
        };
        d.set_sheet(file, &css)
    }

    // ---- the tree

    fn tree(&mut self, d: &mut Doc, facts: &[&Fact]) {
        let has = |w: What| facts.iter().filter(move |f| f.what == w);
        for f in has(What::PageAdd) {
            self.page(d, f.b);
        }
        // Each goes after the one before it, which is in its place by then.
        let come: HashSet<Id> = facts.iter().filter(|f| matches!(f.what, What::Add | What::Under)).map(|f| f.b).collect();
        let order: Vec<Id> = if come.is_empty() { vec![] } else { self.to.pages().iter().flat_map(|p| self.to.walk(p.body)).filter(|n| come.contains(n)).collect() };
        let mut made = vec![];
        for b in order {
            let Some(up) = self.to.parent(b) else { continue };
            let known = self.here(d, b);
            // An instance is given its layers by its component.
            if !self.whole && is_closed(self.to, up) {
                if known.is_none() && !self.to.is_text_layer(up) {
                    self.left += 1
                }
                if !self.to.is_text_layer(up) {
                    continue;
                }
            }
            let parent = if self.to.pages().iter().any(|p| p.body == up) { Some(self.page(d, up)) } else { self.here(d, up) };
            let Some(parent) = parent else {
                self.left += 1;
                continue;
            };
            let after = std::iter::successors(self.to.prev(b), |i| self.to.prev(*i)).find_map(|p| self.here(d, p).filter(|i| d.parent(*i) == Some(parent)));
            let before = match after {
                Some(a) => d.next(a),
                None if self.whole => d.children(parent).next(),
                // Between layers that stay, it goes before the one it comes before there.
                None => std::iter::successors(self.to.next(b), |i| self.to.next(*i)).find_map(|n| self.here(d, n).filter(|i| d.parent(*i) == Some(parent))),
            };
            let id = match known {
                Some(i) => {
                    let before = if before == Some(i) { d.next(i) } else { before };
                    if !d.move_to(i, parent, before.unwrap_or(NONE)) {
                        self.left += 1
                    }
                    i
                }
                None => {
                    let i = self.copy(d, b, &mut made);
                    d.insert(i, parent, before.unwrap_or(NONE));
                    i
                }
            };
            if self.to.is_artboard(b) && d.is_artboard(id) {
                let (x, y) = self.to.place(b);
                d.set_place(id, x, y)
            }
        }
        self.name_again(d, &made);
        for f in has(What::Remove) {
            if d.parent(f.a).is_some_and(|p| self.whole || !is_closed(d, p) || d.is_text_layer(p)) {
                d.remove(f.a)
            }
        }
        for f in has(What::PageRemove) {
            let mut all = d.pages().to_vec();
            all.retain(|p| p.body != f.a);
            if all.iter().any(|p| !p.internal) { d.set_pages("", all) } else { self.left += 1 }
        }
        if has(What::PageOrder).next().is_some() || self.whole {
            let place = |p: &Page| self.pairs.to(p.body).or_else(|| self.new.iter().find(|n| *n.1 == p.body).map(|n| *n.0)).and_then(|b| self.to.pages().iter().position(|x| x.body == b));
            let mut all = d.pages().to_vec();
            all.sort_by_key(|p| place(p).unwrap_or(usize::MAX));
            d.set_pages("", all)
        }
    }

    /// The body here for a page of the other state, made when there is none.
    fn page(&mut self, d: &mut Doc, body: Id) -> Id {
        if let Some(i) = self.here(d, body) {
            return i;
        }
        let new = d.copy_from(self.to, body, &|_| true, &mut |_, _| {});
        self.new.insert(body, new);
        let at = self.to.pages().iter().position(|p| p.body == body).unwrap_or(0);
        let mut page = Page { body: new, ..self.to.pages()[at].clone() };
        let mut all = d.pages().to_vec();
        if all.iter().any(|p| p.id == page.id) {
            page.id = d.fresh_id()
        }
        // The page that goes may have its file.
        let gone = |p: &Page| self.whole && self.pairs.to(p.body).is_none() && !self.new.values().any(|n| *n == p.body);
        while all.iter().any(|p| p.file == page.file && !gone(p)) {
            page.file = page.file.replace(".html", "-2.html")
        }
        let after = self.to.pages()[..at].iter().rev().find_map(|p| self.here(d, p.body)).and_then(|b| all.iter().position(|p| p.body == b));
        all.insert(after.map_or(0, |i| i + 1), page);
        d.set_pages("", all);
        new
    }

    /// A copy of a layer of the other state with what came with it.
    fn copy(&mut self, d: &mut Doc, b: Id, made: &mut Vec<Id>) -> Id {
        let (to, pairs) = (self.to, self.pairs);
        let mut put = vec![];
        let id = d.copy_from(to, b, &|i| pairs.from(i).is_some(), &mut |from, new| put.push((from, new)));
        for (from, new) in put {
            let (old, now) = (to.attr(from, name::KALKA_ID), d.attr(new, name::KALKA_ID));
            if old != now {
                self.ids.insert(old.into(), now.into());
            }
            self.new.insert(from, new);
            made.push(new)
        }
        id
    }
    fn name_again(&self, d: &mut Doc, made: &[Id]) {
        if !self.ids.is_empty() {
            for i in made {
                relink(d, *i, &self.ids)
            }
        }
    }

    // ---- what layers say

    fn fields<'f>(&mut self, d: &mut Doc, facts: &[&'f Fact]) {
        let mut styles: HashMap<Id, Vec<&'f str>> = HashMap::new();
        let mut order = vec![];
        for f in facts {
            if f.b == NONE || matches!(f.what, What::Add | What::Under | What::PageAdd | What::PageOrder) {
                continue;
            }
            let Some(id) = self.here(d, f.b) else {
                self.left += 1;
                continue;
            };
            match &f.what {
                What::Style(p) => {
                    if !styles.contains_key(&f.b) {
                        order.push((id, f.b))
                    }
                    styles.entry(f.b).or_default().push(p)
                }
                What::Attr(n) => match self.to.node(f.b).attr(*n) {
                    Some(v) => d.set_attr(id, *n, v),
                    None => d.remove_attr(id, *n),
                },
                What::Prop(k) if self.whole || k != LIST => {
                    let v = props::member(self.to, f.b, k);
                    if props::member(d, id, k) != v {
                        props::set(d, id, [(k.as_str(), v)])
                    }
                }
                What::Words => d.set_text(id, self.to.node(f.b).text()),
                What::Tag => d.set_tag(id, self.to.node(f.b).tag()),
                What::Place => {
                    let (x, y) = self.to.place(f.b);
                    d.set_place(id, x, y)
                }
                What::PageName | What::PageRest => {
                    let mut all = d.pages().to_vec();
                    let p = self.to.pages().iter().find(|p| p.body == f.b);
                    if let (Some(p), Some(i)) = (p, all.iter().position(|p| p.body == id)) {
                        if f.what == What::PageName {
                            all[i].name = p.name.clone()
                        } else {
                            (all[i].head, all[i].internal) = (p.head.clone(), p.internal);
                            if all.iter().all(|x| x.file != p.file) || self.whole {
                                all[i].file = p.file.clone()
                            }
                        }
                        d.set_pages("", all)
                    }
                }
                _ => {}
            }
        }
        for (id, b) in order {
            let mut css = d.attr(id, name::STYLE).to_string();
            for p in &styles[&b] {
                css = set_decl(&css, p, self.to.style(b, p))
            }
            // The same declarations go in the order the other state has: a later one covers those before it.
            let theirs = self.to.attr(b, name::STYLE);
            let sorted = |s: &str| {
                let mut all: Vec<(String, String)> = decls(s).map(|p| (p.0.into(), p.1.into())).collect();
                all.sort();
                all
            };
            d.set_css(id, if sorted(&css) == sorted(theirs) { theirs } else { &css })
        }
        // The whole of the props too, in the order they are written.
        if self.whole {
            for f in facts.iter().filter(|f| matches!(f.what, What::Prop(_))) {
                if let Some(id) = self.here(d, f.b) {
                    match self.to.node(f.b).attr(name::KALKA_PROPS) {
                        Some(v) => d.set_attr(id, name::KALKA_PROPS, v),
                        None => d.remove_attr(id, name::KALKA_PROPS),
                    }
                }
            }
        }
    }

    // ---- instances

    /// Layers that had no id take the one they have there: what copies them names it.
    fn ids(&self, d: &mut Doc, every: &[Fact]) {
        for f in every.iter().filter(|f| f.what == What::Attr(name::KALKA_ID)) {
            let new = self.to.attr(f.b, name::KALKA_ID);
            if !d.has_attr(f.a, name::KALKA_ID) && d.by_kalka_id(new).is_none() {
                d.set_attr(f.a, name::KALKA_ID, new)
            }
        }
    }

    /// Instances that show another component come whole, by their ids in the other state.
    fn instances(&mut self, d: &mut Doc, whole: &HashSet<Id>) {
        let mut made = vec![];
        let mut order: Vec<Id> = whole.iter().copied().collect();
        order.sort_by_key(|b| (instances_around(self.to, *b), *b));
        for b in order {
            if self.new.contains_key(&b) {
                // It came with one around it.
                continue;
            }
            let Some((id, parent)) = self.here(d, b).filter(|i| is_instance(d, *i)).and_then(|i| Some((i, d.parent(i)?))) else {
                self.left += 1;
                continue;
            };
            if is_closed(d, parent) {
                let component = component_of(self.to, b).and_then(|c| self.here(d, c));
                if !component.is_some_and(|c| swap(d, id, c)) {
                    self.left += 1
                }
                continue;
            }
            let before = d.next(id);
            d.remove(id);
            let mut put = vec![];
            let new = d.copy_from(self.to, b, &|_| false, &mut |a, b| put.push((a, b)));
            for (a, b) in put {
                self.new.insert(a, b);
                made.push(b)
            }
            d.insert(new, parent, before.unwrap_or(NONE))
        }
        self.name_again(d, &made)
    }

    /// A layer of an instance that took all that differed is no longer told as changed where it was not
    /// there.
    fn own(&mut self, d: &mut Doc, facts: &[&Fact], every: &[Fact]) {
        let is_field = |f: &Fact| f.b != NONE && !matches!(&f.what, What::Add | What::Under | What::Place) && f.what != What::Prop(LIST.into());
        let mut count: HashMap<Id, [usize; 2]> = HashMap::new();
        for f in facts.iter().filter(|f| is_field(f)) {
            count.entry(f.b).or_default()[0] += 1
        }
        for f in every.iter().filter(|f| is_field(f)) {
            if let Some(c) = count.get_mut(&f.b) {
                c[1] += 1
            }
        }
        for (b, [took, all]) in count {
            // The words of a text are nodes of their own.
            let b = if self.to.is_layer(b) { b } else { self.to.parent(b).unwrap_or(b) };
            let (Some(theirs), Some(id)) = (instance_of(self.to, b), self.here(d, b)) else { continue };
            let Some(mine) = instance_of(d, id).filter(|_| took == all) else { continue };
            let (node, was) = (d.attr(id, name::KALKA_ID).to_string(), self.to.attr(b, name::KALKA_ID));
            let kept: Vec<String> = overrides(self.to, theirs).into_iter().filter(|o| o.node == was).map(|o| o.field).collect();
            let mut list = overrides(d, mine);
            let n = list.len();
            list.retain(|o| o.node != node || kept.contains(&o.field));
            if list.len() != n {
                set_overrides(d, mine, &list)
            }
        }
    }
}
