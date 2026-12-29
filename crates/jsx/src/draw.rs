// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Puts a drawing in a document. Layers the code was written from are changed in place, and only in what
//! the code changed: what design JSX cannot say about them stays as it was.
use crate::parts::{Parts, Roles};
use crate::{Bound, Css, Drawing, Flow, Layer, icon_name};
use kalka_doc::{Doc, Id, Kind, NONE, name};
use kalka_style::{Said, flow, props};
use std::collections::{HashMap, HashSet};

/// A drawing and the node that each of its layers is; `None` for one that could not be made.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Drawn {
    pub drawing: Drawing,
    pub nodes: Vec<Option<Id>>,
}
/// Where new layers go: in what, and before which of its layers, `NONE` for the end. `x` and `y` are for an
/// artboard whose code says none.
#[derive(Clone, Copy, Debug)]
pub struct Spot {
    pub parent: Id,
    pub before: Id,
    pub x: f32,
    pub y: f32,
}
/// How far each new artboard past the first stands from the one before it.
const CASCADE: f32 = 24.0;

/// Draws `to` where `from` stands, or as new layers at `spot` when `from` is empty. What a control asks for
/// and does not get comes back in words, with where the code asks. The caller opens and closes the step.
pub fn draw(d: &mut Doc, parts: &dyn Parts, from: &Drawn, to: Drawing, mut spot: Spot) -> (Drawn, Option<(String, usize)>) {
    let old: Vec<Id> = from.drawing.roots.iter().filter_map(|r| from.nodes[*r]).filter(|id| d.parent(*id).is_some()).collect();
    if let Some(last) = old.last() {
        spot.parent = d.parent(*last).expect("only those with one are kept");
        spot.before = d.next(*last).unwrap_or(NONE)
    }
    let mut w = Drawer { d, parts, from, nodes: vec![None; to.layers.len()], around: vec![None; to.layers.len()], to, why: None };
    for (i, l) in w.to.layers.iter().enumerate() {
        l.kids.iter().for_each(|k| w.around[*k] = Some(i))
    }
    let roots = w.to.roots.clone();
    let pairs = w.pair(&from.drawing.roots, &roots);
    // A place to come back to, while everything around may go.
    let mut last: Option<Id> = None;
    let mut shift = 0.0;
    for me in roots {
        let id = match pairs.get(&me) {
            Some(was) => w.change(*was, me),
            None => w.make(me),
        };
        let Some(id) = id else { continue };
        let l = &w.to.layers[me];
        let (x, y) = (l.x, l.y);
        if let Some(was) = pairs.get(&me).map(|p| &from.drawing.layers[*p]) {
            // It moves only when the code changed its place among the others.
            if let Some(after) = last.filter(|a| comes_before(w.d, id, *a)) {
                let next = w.d.next(after).unwrap_or(NONE);
                w.d.move_to(id, spot.parent, next);
            }
            if (x, y) != (was.x, was.y) {
                if w.d.is_artboard(id) {
                    let now = w.d.place(id);
                    w.d.set_place(id, x.unwrap_or(now.0), y.unwrap_or(now.1))
                } else if around(w.d, id) == Flow::None {
                    let px = |v: Option<f32>| kalka_doc::px_text(v.unwrap_or(0.0));
                    props::restyle(w.d, id, &[("position", "absolute".to_string()), ("left", px(x)), ("top", px(y))])
                }
            }
        } else {
            let next = last.map_or(spot.before, |l| w.d.next(l).unwrap_or(NONE));
            let parent = last.and_then(|l| w.d.parent(l)).unwrap_or(spot.parent);
            w.d.insert(id, parent, next);
            if w.d.is_artboard(id) {
                w.d.set_place(id, x.unwrap_or(spot.x + shift), y.unwrap_or(spot.y + shift));
                shift += CASCADE
            }
        }
        last = Some(id)
    }
    for r in &from.drawing.roots {
        if let Some(id) = from.nodes[*r].filter(|_| !pairs.values().any(|p| p == r)) {
            w.d.remove(id)
        }
    }
    (Drawn { drawing: w.to, nodes: w.nodes }, w.why)
}

/// Whether a node stands before another of the same parent.
fn comes_before(d: &Doc, a: Id, b: Id) -> bool {
    let mut at = d.next(a);
    while let Some(i) = at {
        if i == b {
            return true;
        }
        at = d.next(i)
    }
    false
}

/// How the frame around a layer lays it out, for code that starts at that layer.
pub fn around(d: &Doc, id: Id) -> Flow {
    match d.parent(id) {
        Some(p) if !flow::floats(Said::of(d), id) => inside(d, p),
        _ => Flow::None,
    }
}
/// How a layer lays out what it holds; `Flow::None` for the page.
pub fn inside(d: &Doc, id: Id) -> Flow {
    if !d.is_layer(id) {
        return Flow::None;
    }
    match flow::flow(Said::of(d), id) {
        flow::Flow::Free => Flow::None,
        flow::Flow::Row => Flow::Row,
        flow::Flow::Column => Flow::Column,
        flow::Flow::Grid => Flow::Grid,
    }
}

/// The drawings of the icons that are in the layers already: they need no fetching.
pub fn icons_in(d: &Doc, ids: impl IntoIterator<Item = Id>) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    for id in ids {
        for i in d.walk(id).filter(|i| d.is_layer(*i)) {
            let icon = d.attr(i, icon_name());
            if !icon.is_empty() && out.iter().all(|o| o.0 != icon) {
                out.push((icon.into(), d.outer_html(i)))
            }
        }
    }
    out
}
/// The components that code uses and that neither the document nor the code before them has, with where it asks.
pub fn missing(d: &Doc, parts: &dyn Parts, to: &Drawing) -> Vec<(String, usize)> {
    let makes = |i: usize, of: &str| to.layers[..i].iter().any(|c| c.makes(of));
    to.layers.iter().enumerate().filter(|(i, l)| l.kind == "instance" && !makes(*i, &l.of) && parts.component(d, &l.of).is_none()).map(|(_, l)| (l.of.clone(), l.at)).collect()
}

impl Layer {
    fn makes(&self, component: &str) -> bool {
        matches!(self.kind, "component" | "component-set") && self.name == component
    }
}

struct Drawer<'a> {
    d: &'a mut Doc,
    parts: &'a dyn Parts,
    from: &'a Drawn,
    to: Drawing,
    nodes: Vec<Option<Id>>,
    /// The layer that each layer is in.
    around: Vec<Option<usize>>,
    why: Option<(String, usize)>,
}

impl Drawer<'_> {
    /// Which layer of the old drawing each new one was: the same kind and name first, then the same kind.
    fn pair(&self, old: &[usize], new: &[usize]) -> HashMap<usize, usize> {
        let mut out = HashMap::new();
        for exact in [true, false] {
            let key = |l: &Layer| (l.tag.clone(), l.kind, l.of.clone(), if exact { l.name.clone() } else { String::new() });
            let taken: HashSet<usize> = out.values().copied().collect();
            let mut free: HashMap<_, Vec<usize>> = HashMap::new();
            for o in old.iter().rev().filter(|o| !taken.contains(o) && self.from.nodes[**o].is_some()) {
                free.entry(key(&self.from.drawing.layers[*o])).or_default().push(*o)
            }
            for n in new {
                if !out.contains_key(n)
                    && let Some(o) = free.get_mut(&key(&self.to.layers[*n])).and_then(Vec::pop)
                {
                    out.insert(*n, o);
                }
            }
        }
        out
    }

    /// Makes the node of an old layer say what a new one says; the node it is now.
    fn change(&mut self, was: usize, me: usize) -> Option<Id> {
        let from = self.from;
        let id = from.nodes[was]?;
        let (a, b) = (&from.drawing.layers[was], self.to.layers[me].clone());
        let loose = self.d.node(id).kind() == Kind::Text;
        // A text with a box is two elements and one node.
        let half = |l: &Layer, all: &Drawing| l.kids.len() == 1 && all.layers[l.kids[0]].is_text();
        let boxed = a.kids.len() == 1 && from.nodes[a.kids[0]] == Some(id);
        let redrawn = a.tag == "svg" && (a.icon != b.icon || a.icon.is_empty() && a.words != b.words);
        // Words that stand loose have no attributes to change: other words are another layer.
        if loose && (&a.words, &a.css) != (&b.words, &b.css) || boxed && !half(&b, &self.to) || redrawn || a.given != b.given {
            let Some(new) = self.make(me) else {
                self.nodes[me] = Some(id);
                return Some(id);
            };
            let (parent, place) = (self.d.parent(id)?, self.d.place(id));
            self.d.insert(new, parent, id);
            if self.d.is_artboard(new) {
                self.d.set_place(new, place.0, place.1)
            }
            self.d.remove(id);
            return Some(new);
        }
        self.nodes[me] = Some(id);
        if loose {
            return Some(id);
        }
        let marks = [(a.name != b.name, name::KALKA_NAME, Some(&*b.name).filter(|n| !n.is_empty())), (a.hidden != b.hidden, name::HIDDEN, b.hidden.then_some("")), (a.locked != b.locked, name::KALKA_LOCKED, b.locked.then_some("true"))];
        for (changed, name, to) in marks {
            match to {
                Some(v) if changed => self.d.set_attr(id, name, v),
                None if changed => self.d.remove_attr(id, name),
                _ => {}
            }
        }
        let gone = a.fields.iter().filter(|f| b.fields.iter().all(|x| x.0 != f.0)).map(|f| (f.0, None));
        let new = b.fields.iter().filter(|f| !a.fields.contains(f)).map(|f| (f.0, Some(f.1.clone())));
        let fields: Vec<_> = gone.chain(new).collect();
        if !fields.is_empty() {
            props::set(self.d, id, fields)
        }
        self.look(id, a, &b);
        if boxed {
            let (p, q) = (&from.drawing.layers[a.kids[0]], self.to.layers[b.kids[0]].clone());
            self.nodes[b.kids[0]] = Some(id);
            self.look(id, p, &q);
            if p.words != q.words {
                say_words(self.d, id, &q.words)
            }
            return Some(id);
        }
        if a.tag != "svg" && a.words != b.words {
            say_words(self.d, id, &b.words)
        }
        if a.tag == "svg" || b.is_text() || b.kind == "instance" {
            return Some(id);
        }
        self.hold(id, &a.kids, &b.kids);
        let variants = |of: &Drawing, kids: &[usize]| -> Vec<String> { kids.iter().map(|k| &of.layers[*k]).filter(|l| l.kind == "component").map(|l| l.name.clone()).collect() };
        let renamed = b.kind == "component-set" && variants(&from.drawing, &a.kids) != variants(&self.to, &b.kids);
        if renamed {
            self.parts.name_variants(self.d, id)
        }
        if renamed || a.control != b.control || b.control.is_some() && self.roles(me) != from_roles(from, was) {
            self.wire(me)
        }
        Some(id)
    }
    /// Has a frame hold the new layers, in their order. What is not a layer keeps its place among them.
    fn hold(&mut self, id: Id, old: &[usize], new: &[usize]) {
        let pairs = self.pair(old, new);
        let kept: HashSet<usize> = pairs.values().copied().collect();
        for o in old.iter().filter(|o| !kept.contains(o)) {
            if let Some(n) = self.from.nodes[*o] {
                self.d.remove(n)
            }
        }
        let mut last: Option<Id> = None;
        for k in new {
            let made = match pairs.get(k) {
                Some(was) => self.change(*was, *k),
                None => self.make(*k),
            };
            let Some(n) = made else { continue };
            // The first thing after the last one that shows.
            let mut next = match last {
                Some(l) => self.d.next(l),
                None => self.d.children(id).next(),
            };
            while let Some(i) = next.filter(|i| *i != n && (self.d.node(*i).kind() == Kind::Raw || self.d.node(*i).kind() == Kind::Text && self.d.node(*i).text().trim().is_empty())) {
                next = self.d.next(i)
            }
            if self.d.parent(n).is_none() {
                self.d.insert(n, id, next.unwrap_or(NONE))
            } else if next != Some(n) {
                self.d.move_to(n, id, next.unwrap_or(NONE));
            }
            last = Some(n)
        }
    }
    /// Changes the style of a layer by what is different between two states of its code.
    fn look(&mut self, id: Id, a: &Layer, b: &Layer) {
        let mut css: Vec<(&'static str, String)> = vec![];
        if a.css != b.css {
            for (n, _) in a.css.0.iter().filter(|x| !b.css.has(x.0)) {
                css.push((n, String::new()));
                css.extend(others(n).iter().map(|o| (*o, String::new())))
            }
            let mut new: Vec<&(&'static str, String)> = b.css.0.iter().filter(|x| !a.css.0.contains(x)).collect();
            let of_a_line = |n: &str| matches!(n, "border-width" | "border-style" | "border-color");
            // Three properties make one border: when one is new, all are said.
            if new.iter().any(|x| of_a_line(x.0)) {
                new.extend(b.css.0.iter().filter(|x| of_a_line(x.0) && a.css.0.contains(x)))
            }
            for (n, v) in new {
                css.extend(others(n).iter().filter(|o| !b.css.has(o)).map(|o| (*o, String::new())));
                // Last, so that it wins over what it replaces.
                css.retain(|x| x.0 != *n);
                css.push((n, v.clone()))
            }
        }
        css.extend(tied(&a.bound, &b.bound, a.css != b.css));
        if css.is_empty() {
            return;
        }
        let before: Vec<&'static str> = a.css.0.iter().map(|x| x.0).filter(|n| !b.css.has(n)).collect();
        props::restyle(self.d, id, &css);
        // A class may still say what the code no longer does.
        for n in before {
            if !self.d.look(id, n).is_empty() && self.d.style(id, n).is_empty() {
                self.d.set_style(id, n, "unset")
            }
        }
    }

    /// New nodes for a layer and all in it, nowhere yet.
    fn make(&mut self, me: usize) -> Option<Id> {
        let l = self.to.layers[me].clone();
        let id = if l.tag == "svg" {
            self.d.read_layers(&l.words).into_iter().next()?
        } else if l.kind == "instance" {
            // One that this code makes is not in the document yet.
            let here = self.to.layers[..me].iter().position(|c| c.makes(&l.of)).and_then(|i| {
                let c = if self.to.layers[i].kind == "component" { i } else { *self.to.layers[i].kids.first()? };
                self.nodes[c]
            });
            let of = here.or_else(|| self.parts.component(self.d, &l.of))?;
            self.parts.instance(self.d, of, &l.given)?
        } else {
            self.d.create(&l.tag)
        };
        self.nodes[me] = Some(id);
        // One copied from an icon of the page comes without its place and its name.
        if !l.icon.is_empty() {
            for n in [name::STYLE, name::CLASS, name::HIDDEN, name::KALKA_NAME, name::KALKA_LOCKED, name::KALKA_PROPS] {
                self.d.remove_attr(id, n)
            }
            self.d.set_attr(id, icon_name(), &l.icon)
        }
        let marks = [(name::KALKA_NAME, &*l.name), (name::KALKA_TYPE, if matches!(l.kind, "instance" | "line") { "" } else { l.kind }), (name::KALKA_LOCKED, if l.locked { "true" } else { "" })];
        for (n, v) in marks.into_iter().filter(|m| !m.1.is_empty()) {
            self.d.set_attr(id, n, v)
        }
        if l.kind == "line" {
            self.d.set_attr(id, name::KALKA_TYPE, "line")
        }
        if l.hidden {
            self.d.set_attr(id, name::HIDDEN, "")
        }
        if !l.fields.is_empty() {
            props::set(self.d, id, l.fields.iter().map(|f| (f.0, Some(f.1.clone()))))
        }
        let mut css = l.css.clone();
        if l.is_text() {
            // Browsers give these a margin of their own.
            if l.tag != "span" {
                css.say("margin", "0")
            }
            if !css.has("font-size") && self.around[me].is_none() {
                css.say("font-size", "16px")
            }
            if !css.has("font-family") {
                css.say("font-family", "Inter")
            }
        }
        // The frame around says it for all.
        let starts = |l: &Layer| l.css.get("align-items") == "flex-start";
        if self.around[me].is_some_and(|p| starts(&self.to.layers[p])) && css.get("align-self") == "flex-start" {
            css.drop(&["align-self"])
        }
        let Css(mut css) = css;
        for b in &l.bound {
            css.retain(|x| x.0 != b.css);
            css.push((b.css, b.to.clone()))
        }
        self.d.set_styles(id, &css);
        if l.tag == "svg" {
            return Some(id);
        }
        if !l.words.is_empty() {
            say_words(self.d, id, &l.words)
        }
        for k in &l.kids {
            if let Some(n) = self.make(*k) {
                self.d.insert(n, id, NONE)
            }
        }
        if l.kind == "component-set" {
            self.parts.name_variants(self.d, id)
        }
        self.wire(me);
        Some(id)
    }

    // ---- controls

    /// The layers that play a role in a control, and those that show a value of it.
    fn roles(&self, me: usize) -> (Roles, Roles) {
        roles_in(&self.to, &self.nodes, me)
    }
    /// Gives a component drawn as a control its behaviour.
    fn wire(&mut self, me: usize) {
        let (Some(id), Some(spec)) = (self.nodes[me], self.to.layers[me].control.clone()) else { return };
        let (slots, texts) = self.roles(me);
        if let Err(why) = self.parts.build_control(self.d, id, &spec, &slots, &texts) {
            self.why.get_or_insert((why, self.to.layers[me].at));
        }
    }
}
fn from_roles(from: &Drawn, was: usize) -> (Roles, Roles) {
    roles_in(&from.drawing, &from.nodes, was)
}
fn roles_in(of: &Drawing, nodes: &[Option<Id>], me: usize) -> (Roles, Roles) {
    let (mut slots, mut texts) = (vec![], vec![]);
    let mut left: Vec<usize> = of.layers[me].kids.iter().rev().copied().collect();
    while let Some(k) = left.pop() {
        let l = &of.layers[k];
        // What is in a control of its own plays its roles there.
        let Some(n) = nodes[k].filter(|_| l.control.is_none()) else { continue };
        if !l.slot.is_empty() {
            slots.push((l.slot, n))
        }
        if !l.shows.is_empty() {
            texts.push((l.shows, n))
        }
        left.extend(l.kids.iter().rev())
    }
    (slots, texts)
}

/// Gives a text its words, and leaves the node they are in when there is only one.
fn say_words(d: &mut Doc, id: Id, words: &str) {
    let kids: Vec<Id> = d.children(id).collect();
    if let [one] = kids[..]
        && d.node(one).kind() == Kind::Text
        && !words.is_empty()
    {
        return d.set_text(one, words);
    }
    for k in kids {
        d.remove(k)
    }
    if !words.is_empty() {
        let t = d.create_text(words);
        d.insert(t, id, NONE)
    }
}

/// The declarations that have a layer follow the variables its code ties it to now. `touched` says whether
/// its other CSS was just written again. A value the code changed beside `bind` stands.
fn tied(a: &[Bound], b: &[Bound], touched: bool) -> Vec<(&'static str, String)> {
    let mut out: Vec<(&'static str, String)> = a.iter().filter(|x| b.iter().all(|y| y.css != x.css)).map(|x| (x.css, x.plain.clone())).collect();
    for y in b {
        match a.iter().find(|x| x.css == y.css && x.to == y.to) {
            Some(x) if x.plain != y.plain => out.push((y.css, y.plain.clone())),
            Some(_) if !touched => {}
            _ => out.push((y.css, y.to.clone())),
        }
    }
    out
}

/// What else sets the same as a property that design JSX writes, and has to go for it to be seen.
fn others(name: &str) -> &'static [&'static str] {
    match name {
        "background" => &["background-color", "background-image", "background-size", "background-position", "background-repeat"],
        "padding" => &["padding-top", "padding-right", "padding-bottom", "padding-left", "padding-block", "padding-inline"],
        "border" | "border-width" | "border-style" | "border-color" => &[
            "border", "border-width", "border-style", "border-color", "border-top", "border-right", "border-bottom", "border-left", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style",
            "border-bottom-style", "border-left-style", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
        ],
        "border-radius" => &["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"],
        "gap" => &["row-gap", "column-gap"],
        "flex" => &["flex-grow", "flex-shrink", "flex-basis"],
        "overflow" => &["overflow-x", "overflow-y"],
        "text-decoration" => &["text-decoration-line"],
        "transform" => &["rotate"],
        "grid-column" => &["grid-column-start", "grid-column-end"],
        "grid-row" => &["grid-row-start", "grid-row-end"],
        _ => &[],
    }
}
