// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Makes a layer say what a new version of its HTML says, changing only what differs: layers that stay
//! keep their identity, so the selection, comments and undo hold.
use kalka_doc::{Doc, Id, Kind, NONE, decls, name};
use kalka_style as style;
use std::collections::{HashMap, HashSet};

struct Patch {
    /// A layer of the new version, and the one of the document it is.
    same: HashMap<Id, Id>,
    kept: HashSet<Id>,
}

/// `new` comes from `Doc::read_loose(…, inside: Some(old))`.
pub fn patch(d: &mut Doc, old: Id, new: Id) -> Result<(), String> {
    let was: Vec<Id> = d.walk(old).collect();
    let by_id: HashMap<String, Id> = was.iter().skip(1).filter(|i| d.is_layer(**i)).map(|i| (crate::id_of(d, *i), *i)).collect();
    let mut p = Patch { same: HashMap::from([(new, old)]), kept: HashSet::from([old]) };
    for n in d.walk(new).skip(1).collect::<Vec<_>>() {
        if let Some(o) = by_id.get(d.attr(n, name::KALKA_ID)) {
            p.same.insert(n, *o);
            p.kept.insert(*o);
        }
    }
    p.by_name(d, &was, new);
    p.layer(d, old, new)?;
    for i in was {
        if !p.kept.contains(&i) && d.parent(i).is_some_and(|above| p.kept.contains(&above)) {
            d.remove(i)
        }
    }
    Ok(())
}

/// The same for one that only had more written at its end: its layers are the same in the same order.
pub fn grow(d: &mut Doc, old: Id, new: Id) -> Result<(), String> {
    let was: Vec<Id> = d.walk(old).collect();
    let mut p = Patch { same: HashMap::new(), kept: HashSet::new() };
    let mut todo = vec![(old, new)];
    while let Some((o, n)) = todo.pop() {
        p.same.insert(n, o);
        p.kept.insert(o);
        let is = |d: &Doc, i: &Id| d.node(*i).kind() == Kind::Element;
        todo.extend(d.children(o).filter(|i| is(d, i)).zip(d.children(n).filter(|i| is(d, i))).take_while(|(a, b)| d.node(*a).tag() == d.node(*b).tag()))
    }
    p.layer(d, old, new)?;
    for i in was {
        if !p.kept.contains(&i) && d.parent(i).is_some_and(|above| p.kept.contains(&above)) {
            d.remove(i)
        }
    }
    Ok(())
}

impl Patch {
    /// An agent that writes a screen again seldom repeats ids: a name only one layer has says it as well,
    /// within the same layer.
    fn by_name(&mut self, d: &Doc, was: &[Id], new: Id) {
        fn names<'a>(d: &'a Doc, all: impl Iterator<Item = Id>) -> HashMap<&'a str, Option<Id>> {
            let mut out = HashMap::new();
            for i in all {
                let n = d.attr(i, name::KALKA_NAME);
                if !n.is_empty() {
                    out.entry(n).and_modify(|o| *o = None).or_insert(Some(i));
                }
            }
            out
        }
        let (old, now) = (names(d, was.iter().skip(1).copied()), names(d, d.walk(new).skip(1)));
        for n in d.walk(new).skip(1) {
            let said = d.attr(n, name::KALKA_NAME);
            let (Some(Some(o)), Some(Some(_))) = (old.get(said), now.get(said)) else { continue };
            if self.same.contains_key(&n) || self.kept.contains(o) || d.node(*o).tag() != d.node(n).tag() {
                continue;
            }
            // Else a layer could be asked to go inside one it holds.
            let above = d.up(n).find_map(|u| self.same.get(&u));
            if above.is_some_and(|a| d.up(*o).any(|u| u == *a)) {
                self.same.insert(n, *o);
                self.kept.insert(*o);
            }
        }
    }

    fn layer(&mut self, d: &mut Doc, old: Id, new: Id) -> Result<(), String> {
        attrs(d, old, new);
        let mut words: Vec<Id> = d.children(old).filter(|i| d.node(*i).kind() != Kind::Element).collect();
        words.reverse();
        let mut at = d.children(old).next();
        for n in d.children(new).collect::<Vec<_>>() {
            let here = match (d.node(n).kind(), self.same.get(&n)) {
                (Kind::Element, Some(o)) => Some(*o),
                (Kind::Element, None) => None,
                (k, _) => match words.last().copied().filter(|w| d.node(*w).kind() == k) {
                    Some(w) => {
                        words.pop();
                        let text = d.node(n).text().to_string();
                        d.set_text(w, &text);
                        Some(w)
                    }
                    None => None,
                },
            };
            // What will go is passed over: the others are then in their place already.
            while let Some(a) = at.filter(|a| Some(*a) != here && !self.kept.contains(a) && !(d.node(*a).kind() != Kind::Element && words.contains(a))) {
                at = d.next(a)
            }
            match here {
                Some(o) => {
                    self.kept.insert(o);
                    if at == Some(o) {
                        at = d.next(o)
                    } else if !d.move_to(o, old, at.unwrap_or(NONE)) {
                        return Err("A layer cannot go inside one it holds. Take it out first.".into());
                    }
                    if d.is_layer(o) {
                        self.layer(d, o, n)?
                    }
                }
                None => self.add(d, n, old, at.unwrap_or(NONE))?,
            }
        }
        Ok(())
    }

    /// Puts in something new, which may hold layers that were there.
    fn add(&mut self, d: &mut Doc, n: Id, parent: Id, before: Id) -> Result<(), String> {
        let mut held = vec![];
        let mut i = Some(n);
        // The highest ones only: what they hold comes with them.
        while let Some(at) = i {
            let inner = if self.same.contains_key(&at) {
                held.push((at, d.parent(at).expect("it is in the new one"), d.next(at).unwrap_or(NONE)));
                None
            } else {
                d.children(at).next()
            };
            i = inner.or_else(|| d.up(at).take_while(|u| *u != n).find_map(|u| d.next(u)))
        }
        for (copy, ..) in &held {
            d.loosen(*copy)
        }
        d.loosen(n);
        d.insert(n, parent, before);
        self.kept.extend(d.walk(n).collect::<Vec<_>>());
        for (copy, parent, next) in held.into_iter().rev() {
            // The one after may be a copy too, gone since: its layer is in its place.
            let next = self.same.get(&next).copied().unwrap_or(next);
            let o = self.same[&copy];
            if !d.move_to(o, parent, next) {
                return Err("A layer cannot go inside one it holds. Take it out first.".into());
            }
            self.layer(d, o, copy)?
        }
        Ok(())
    }
}

fn attrs(d: &mut Doc, old: Id, new: Id) {
    let tag = d.node(new).tag();
    d.set_tag(old, tag);
    restyle(d, old, new);
    let to: Vec<_> = d.node(new).attrs().to_vec();
    let from: Vec<_> = d.node(old).attrs().iter().map(|a| a.name).collect();
    // Its id is its own, and agents are not shown its properties.
    let ours = |n| n == name::KALKA_ID || n == name::KALKA_PROPS || n == name::STYLE;
    for n in from {
        if !ours(n) && to.iter().all(|a| a.name != n) {
            d.remove_attr(old, n)
        }
    }
    for a in to.iter().filter(|a| !ours(a.name)) {
        d.set_attr(old, a.name, &a.value)
    }
}

fn restyle(d: &mut Doc, old: Id, new: Id) {
    let (from, to) = (d.attr(old, name::STYLE).to_string(), d.attr(new, name::STYLE).to_string());
    if from == to {
        return;
    }
    if d.has_attr(old, name::KALKA_PROPS) {
        // The layer also says its look in its properties: they follow what changed.
        let gone = decls(&from).filter(|f| decls(&to).all(|t| t.0 != f.0)).map(|f| (f.0, ""));
        let set = decls(&to).filter(|t| !decls(&from).any(|f| f == *t));
        let css: Vec<(&str, &str)> = gone.chain(set).collect();
        style::props::restyle(d, old, &css)
    }
    if to.is_empty() { d.remove_attr(old, name::STYLE) } else { d.set_attr(old, name::STYLE, &to) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(html: &str) -> (Doc, Id) {
        let mut d = Doc::new();
        let page = d.add_page("P");
        let body = d.pages()[page].body;
        d.read_nodes(html, body);
        d.start_history();
        let a = d.layers(body).next().unwrap();
        (d, a)
    }
    /// Changes `a` to `html`; gives it as it then is, ids taken out, and checks that undo puts all back.
    fn to(d: &mut Doc, a: Id, html: &str) -> String {
        let before = d.outer_html(a);
        let new = d.read_loose(html, Some(a), &mut |_, _| true);
        let new = d.children(new).next().unwrap();
        d.begin("x");
        patch(d, a, new).unwrap();
        d.commit();
        let after = d.outer_html(a);
        d.undo();
        assert_eq!(d.outer_html(a), before);
        d.redo();
        assert_eq!(d.outer_html(a), after);
        flat(&after)
    }
    fn flat(html: &str) -> String {
        let mut out = String::new();
        for part in html.split(" data-kalka-id=\"") {
            out.push_str(if out.is_empty() { part } else { part.split_once('"').unwrap().1 })
        }
        out.lines().map(str::trim).collect()
    }
    fn at(d: &Doc, k: &str) -> Id {
        d.by_kalka_id(k).unwrap()
    }

    #[test]
    fn layers_that_stay_are_the_same() {
        let (mut d, a) = doc("<div data-kalka-id='a'><p data-kalka-id='b'>One</p><p data-kalka-id='c'>Two</p><p data-kalka-id='d'>Three</p></div>");
        let (b, c) = (at(&d, "b"), at(&d, "c"));
        let n = "<section data-kalka-id='a' class='x'><p data-kalka-id='c'>2</p><i>new</i><p data-kalka-id='b' style='color: red'>One</p></section>";
        assert_eq!(to(&mut d, a, n), "<section class=\"x\"><p>2</p><i>new</i><p style=\"color: red\">One</p></section>");
        assert_eq!((at(&d, "b"), at(&d, "c"), d.by_kalka_id("d")), (b, c, None));
    }

    #[test]
    fn a_small_change_is_a_small_step() {
        let many: String = (0..50).map(|i| format!("<p data-kalka-id='p{i}'>x</p>")).collect();
        let (mut d, a) = doc(&format!("<div data-kalka-id='a'>{many}</div>"));
        let new = d.read_loose(&format!("<div data-kalka-id='a'>{}</div>", many.replace("<p data-kalka-id='p7'>x</p>", "").replace("'p9'>x", "'p9'>y")), Some(a), &mut |_, _| true);
        let new = d.children(new).next().unwrap();
        let from = d.cursor();
        patch(&mut d, a, new).unwrap();
        assert_eq!(d.changes_since(from).len(), 2);
    }

    #[test]
    fn layers_can_be_wrapped_and_unwrapped() {
        let (mut d, a) = doc("<div data-kalka-id='a'><p data-kalka-id='b'>1</p><p data-kalka-id='c'>2</p></div>");
        let b = at(&d, "b");
        assert_eq!(to(&mut d, a, "<div data-kalka-id='a'><ul><li><p data-kalka-id='b'>1</p><p data-kalka-id='c'>3</p></li></ul></div>"), "<div><ul><li><p>1</p><p>3</p></li></ul></div>");
        assert_eq!(at(&d, "b"), b);
        assert_eq!(to(&mut d, a, "<div data-kalka-id='a'>go <p data-kalka-id='c'>3</p> and <p data-kalka-id='b'>1</p></div>"), "<div>go <p>3</p> and <p>1</p></div>");
        assert_eq!(at(&d, "b"), b);
        let c = d.outer_html(a);
        let new = d.read_loose("<div data-kalka-id='a'><p data-kalka-id='c'><p data-kalka-id='b'>1</p></p></div>", Some(a), &mut |_, _| true);
        let new = d.children(new).next().unwrap();
        d.begin("x");
        let _ = patch(&mut d, a, new);
        d.cancel();
        assert_eq!(d.outer_html(a), c);
    }
}
