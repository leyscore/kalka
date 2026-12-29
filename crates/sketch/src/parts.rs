// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Instances of symbols, with what each changes of its symbol's layers, and where layers lead when clicked.
use crate::css::{Body, Up, frame, hold_end, place};
use crate::layout::laid;
use crate::{DEEPEST, MARK, MOST_LAYERS, Sketch, shape};
use kalka_doc::{Doc, Id, NONE, Name, decls, name};
use kalka_foreign::{Css, items, num, on, put, word};
use kalka_parts::{insert_instance, is_component, source_of, swap};
use kalka_proto::links::add_flow;
use kalka_proto::model::write as write_reactions;
use kalka_proto::{Action, Do, Move, On, Reaction, Transition, Way};
use serde_json::Value;
use std::collections::BTreeMap;

pub struct Use<'f> {
    pub node: &'f Value,
    /// Where it stands, until its instance takes its place.
    pub at: Option<Id>,
    /// The symbol it is in.
    inside: &'f str,
}

/// The sides an instance leaves to its symbol: those as long as what is inside.
fn hug_of(master: &Value) -> [bool; 2] {
    laid(master).map_or([false; 2], |l| l.hug)
}
fn size(n: &Value) -> [f64; 2] {
    let [_, _, w, h] = frame(n);
    [w, h]
}
fn is_other(a: [f64; 2], b: [f64; 2], hug: [bool; 2]) -> bool {
    (0..2).any(|i| !hug[i] && (a[i] - b[i]).abs() > 0.5)
}

impl<'f> Sketch<'f> {
    /// Finds the symbols, and those whose layers follow the size of an instance.
    pub fn know_symbols(&mut self, tops: impl Iterator<Item = &'f Value>) {
        let mut todo: Vec<(&Value, &str)> = tops.map(|n| (n, "")).collect();
        let (mut uses, mut by_id) = (vec![], std::collections::HashMap::new());
        while let Some((n, mut inside)) = todo.pop() {
            match word(n, "_class") {
                "symbolMaster" => {
                    inside = word(n, "symbolID");
                    self.symbols.entry(inside).or_insert(n);
                }
                "symbolInstance" => {
                    by_id.insert(word(n, "do_objectID"), n);
                    uses.push((n, inside))
                }
                _ => {}
            }
            todo.extend(items(&n["layers"]).iter().map(|k| (k, inside)))
        }
        for (n, _) in &uses {
            let shows = std::iter::once((word(n, "symbolID"), *n));
            let swaps = items(&n["overrideValues"]).iter().filter_map(|o| {
                let (path, what) = word(o, "overrideName").split_once('_')?;
                let at = by_id.get(path.rsplit('/').next()?)?;
                (what == "symbolID").then_some((o["value"].as_str()?, *at))
            });
            for (symbol, at) in shows.chain(swaps) {
                if let Some(m) = self.symbols.get(symbol)
                    && is_other(size(at), size(m), hug_of(m))
                {
                    self.resized.insert(symbol);
                }
            }
        }
        // What is in one of those is resized with it.
        loop {
            let before = self.resized.len();
            for (n, inside) in &uses {
                let free = num(&n["resizingConstraint"], 63.0) as i64;
                if self.resized.contains(inside) && free & 0b10010 != 0 {
                    self.resized.insert(word(n, "symbolID"));
                }
            }
            if self.resized.len() == before {
                break;
            }
        }
    }

    /// Writes the place of an instance: it goes there once its symbol is ready.
    pub fn write_use(&mut self, n: &'f Value, up: Up, out: &mut String) {
        self.head(n, "div", "", out);
        let mut css = Css::default();
        let hug = self.symbols.get(word(n, "symbolID")).map_or([false; 2], |m| {
            let (hug, own, its) = (hug_of(m), size(n), size(m));
            [0, 1].map(|i| hug[i] || !up.grows && (own[i] - its[i]).abs() < 0.01)
        });
        place(n, up, hug, false, &mut css);
        if let Some(m) = self.symbols.get(word(n, "symbolID")) {
            hold_end(n, m, hug_of(m), up, &mut css)
        }
        self.effects(&n["style"], Body::Drawing, vec![], &mut css);
        put(out, "style", &css.0);
        out.push_str("></div>");
        self.uses.push(Use { node: n, at: None, inside: self.inside })
    }

    /// Puts all the instances in, those inside symbols first.
    pub fn fill(&mut self) {
        let mut within: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for (i, u) in self.uses.iter().enumerate() {
            within.entry(u.inside).or_default().push(i)
        }
        for i in 0..self.uses.len() {
            self.fill_one(i, &within, 0)
        }
    }
    fn fill_one(&mut self, i: usize, within: &BTreeMap<&str, Vec<usize>>, depth: usize) {
        let Some(at) = self.uses[i].at.take() else { return };
        let n = self.uses[i].node;
        // A symbol the file does not have stays an empty box.
        let Some(master) = self.symbols.get(word(n, "symbolID")).copied() else { return };
        for j in within.get(word(n, "symbolID")).into_iter().flatten() {
            if depth < DEEPEST {
                self.fill_one(*j, within, depth + 1)
            }
        }
        let Some(component) = self.boards.get(word(master, "do_objectID")).copied() else { return };
        if self.layers >= MOST_LAYERS {
            return;
        }
        // Each is a step of its own: those that follow it are to be right before the next copies them.
        self.d.begin("Open");
        if let Some(new) = self.put_instance(at, component) {
            self.origin.insert(new, n);
            self.lead(n, new);
            self.d.commit();
            self.d.begin("Open");
            self.change(n, new)
        }
        self.d.commit()
    }
    fn put_instance(&mut self, at: Id, component: Id) -> Option<Id> {
        let (parent, next) = (self.d.parent(at)?, self.d.next(at));
        let new = insert_instance(&mut self.d, component, parent, next.unwrap_or(NONE))?;
        self.layers += self.d.walk(new).count();
        let (x, y) = self.d.place(at);
        let its: Vec<(Name, String)> = self.d.node(at).attrs().iter().map(|a| (a.name, a.value.to_string())).collect();
        self.d.remove(at);
        self.d.remove_attr(at, name::KALKA_ID);
        for (n, v) in &its {
            if *n == name::STYLE {
                let all: Vec<(&str, &str)> = decls(v).collect();
                self.d.set_styles(new, &all)
            } else {
                self.d.set_attr(new, *n, v)
            }
        }
        if self.d.node(parent).kind() == kalka_doc::Kind::Body {
            self.d.set_place(new, x, y)
        }
        Some(new)
    }

    /// Applies what an instance changes: first the symbols shown in it, from the outside in, then the rest.
    fn change(&mut self, n: &Value, at: Id) {
        let mut all: BTreeMap<(usize, &str), Vec<(&str, &Value)>> = BTreeMap::new();
        for o in items(&n["overrideValues"]) {
            if let Some((path, what)) = word(o, "overrideName").split_once('_') {
                all.entry((path.split('/').count(), path)).or_default().push((what, &o["value"]))
            }
        }
        for ((_, path), list) in &all {
            for (_, to) in list.iter().filter(|c| c.0 == "symbolID") {
                if let Some(k) = self.copy_at(at, path) {
                    self.show_other(k, to.as_str().unwrap_or(""))
                }
            }
        }
        for ((_, path), list) in &all {
            if let Some(k) = self.copy_at(at, path) {
                self.change_one(k, list)
            }
        }
    }
    fn show_other(&mut self, at: Id, symbol: &str) {
        if symbol.is_empty() {
            return self.d.set_attr(at, name::HIDDEN, "");
        }
        let Some(m) = self.symbols.get(symbol).copied() else { return };
        let Some(c) = self.boards.get(word(m, "do_objectID")).copied().filter(|c| is_component(&self.d, *c)) else { return };
        let was = ["width", "height"].map(|s| self.d.style(at, s).to_string());
        if swap(&mut self.d, at, c) {
            // It stays as large as it was, but for what its words make it.
            for (i, side) in ["width", "height"].into_iter().enumerate() {
                if !hug_of(m)[i] && !was[i].is_empty() && self.d.style(at, side) != was[i] {
                    self.d.set_styles(at, &[(side, &was[i])])
                }
            }
        }
    }

    fn change_one(&mut self, at: Id, list: &[(&str, &Value)]) {
        let Some(n) = self.source(at) else { return };
        let mut to = n.clone();
        for (what, value) in list {
            match *what {
                "layerStyle" | "textStyle" => {
                    let Some(style) = value.as_str().and_then(|s| self.styles.get(s)).copied() else { continue };
                    to["style"] = style.clone();
                    to["sharedStyleID"] = (*value).clone();
                    let letters = &style["textStyle"]["encodedAttributes"];
                    if letters.is_object() {
                        for a in field(&mut to["attributedString"], "attributes").as_array_mut().into_iter().flatten() {
                            *field(a, "attributes") = letters.clone()
                        }
                        // The height of its lines was that of the letters it had.
                        *field(&mut to["frame"], "height") = 0.into()
                    }
                }
                "image" => {
                    if word(n, "_class") == "bitmap" {
                        to["image"] = (*value).clone()
                    } else if let Some(f) = field(&mut to["style"], "fills").as_array_mut().and_then(|f| f.iter_mut().rfind(|f| num(&f["fillType"], 0.0) == 4.0)) {
                        f["image"] = (*value).clone()
                    }
                }
                "isVisible" => {
                    if value.as_bool() == Some(false) || value.as_i64() == Some(0) {
                        self.d.set_attr(at, name::HIDDEN, "")
                    } else {
                        self.d.remove_attr(at, name::HIDDEN)
                    }
                }
                "flowDestination" => {
                    *field(&mut to["flow"], "destinationArtboardID") = (*value).clone();
                    self.lead(&to, at)
                }
                _ => {}
            }
        }
        if matches!(word(n, "_class"), "text" | "bitmap") || shape::is_shape(word(n, "_class")) {
            self.redraw(at, n, &to);
            if to["sharedStyleID"] != n["sharedStyleID"] {
                self.share(&to, at)
            }
        }
        if let Some(s) = list.iter().find(|c| c.0 == "stringValue").and_then(|c| c.1.as_str())
            && self.d.is_text_layer(at)
        {
            self.say(at, s)
        }
    }
    /// Changes the words of a text, written as its first letters are.
    fn say(&mut self, at: Id, s: &str) {
        let s = s.replace("\r\n", "\n").replace(['\r', '\u{2028}', '\u{2029}'], "\n");
        let kids: Vec<Id> = self.d.children(at).collect();
        if let [one] = kids[..]
            && !self.d.is_layer(one)
        {
            return self.d.set_text(one, &s);
        }
        for k in kids {
            self.d.remove(k)
        }
        let new = self.d.create_text(&s);
        self.d.insert(new, at, NONE)
    }

    /// Gives a copy what `to` is drawn with and `from`, the layer it copies, is not.
    fn redraw(&mut self, at: Id, from: &Value, to: &Value) {
        if from == to {
            return;
        }
        let [a, b] = [from, to].map(|n| {
            let svg = self.d.node(at).tag() == "svg";
            let tag = if word(n, "_class") == "text" { "span" } else if svg { "svg" } else if self.is_picture(n) { "img" } else { "div" };
            let mut html = format!("<{tag}");
            self.write_leaf(n, Up::PAGE, &mut html);
            self.d.read_layers(&html).first().copied()
        });
        let (Some(a), Some(b)) = (a, b) else { return };
        if self.d.node(a).tag() == self.d.node(at).tag() && self.d.node(b).tag() == self.d.node(at).tag() {
            take(&mut self.d, a, b, at);
            let text = word(from, "_class") == "text";
            let [old, new, now] = [a, b, at].map(|i| self.d.children(i).collect::<Vec<_>>());
            if text {
                // The words are the copy's own.
            } else if old.len() == new.len() && old.len() == now.len() && (0..new.len()).all(|i| same_shape(&self.d, old[i], new[i]) && same_shape(&self.d, new[i], now[i])) {
                let [old, new, now] = [a, b, at].map(|i| self.d.walk(i).skip(1).collect::<Vec<_>>());
                for i in 0..new.len() {
                    take(&mut self.d, old[i], new[i], now[i])
                }
            } else {
                for k in now {
                    self.d.remove(k)
                }
                for k in new {
                    let copy = self.d.copy(k);
                    self.d.insert(copy, at, NONE)
                }
            }
        }
        for i in [a, b] {
            self.d.remove(i)
        }
    }

    /// The layer of the file that a copy comes from, however many copies away.
    fn source(&self, id: Id) -> Option<&'f Value> {
        std::iter::successors(Some(id), |i| source_of(&self.d, *i)).take(DEEPEST).find_map(|i| self.origin.get(&i)).copied()
    }
    /// The layer of an instance that a path leads to: the ids its symbol has for it, a step more for each
    /// instance on the way.
    fn copy_at(&self, instance: Id, path: &str) -> Option<Id> {
        let is = |id: Id, step: &str| std::iter::successors(Some(id), |i| source_of(&self.d, *i)).take(DEEPEST).filter_map(|i| self.origin.get(&i)).any(|n| word(n, "do_objectID") == step);
        path.split('/').try_fold(instance, |at, step| self.d.walk(at).skip(1).find(|k| self.d.is_layer(*k) && is(*k, step)))
    }

    // ---- where layers lead

    /// Has a click on a layer lead where the file says.
    pub fn lead(&mut self, n: &Value, at: Id) {
        let flow = &n["flow"];
        let to = word(flow, "destinationArtboardID");
        let mut action = match to {
            "" => return,
            "back" => Action::new(Do::Back),
            _ => {
                let Some(id) = self.boards.get(to).map(|b| self.d.attr(*b, name::KALKA_ID).to_string()) else { return };
                Action::to(Do::Navigate, &id)
            }
        };
        let way = match num(&flow["animationType"], 0.0) as i64 {
            1 => Some(Way::Right),
            2 => Some(Way::Left),
            3 => Some(Way::Top),
            4 => Some(Way::Bottom),
            _ => None,
        };
        action.transition = way.map(|way| Transition { kind: Move::SlideIn, way, ..Transition::default() });
        action.keep_scroll = on(flow, "maintainScrollPosition", false);
        write_reactions(&mut self.d, at, &[Reaction::new(On::Click, vec![action])])
    }
    /// The artboards a prototype starts at.
    pub fn start_flows(&mut self) {
        for page in 0..self.d.pages().len() {
            for k in self.d.layers(self.d.pages()[page].body).collect::<Vec<_>>() {
                if self.origin.get(&k).is_some_and(|n| on(n, "isFlowHome", false)) {
                    add_flow(&mut self.d, page, k)
                }
            }
        }
    }
}

/// A field to change, whatever the file has in the place of what holds it.
fn field<'v>(v: &'v mut Value, key: &str) -> &'v mut Value {
    if !v.is_object() {
        *v = Value::Object(Default::default())
    }
    &mut v[key]
}
/// Whether two nodes hold the same tags in the same order.
fn same_shape(d: &Doc, a: Id, b: Id) -> bool {
    d.walk(a).map(|i| d.node(i).tag()).eq(d.walk(b).map(|i| d.node(i).tag()))
}
/// Gives a node the attributes and the declarations that `new` has and `old` has not.
fn take(d: &mut Doc, old: Id, new: Id, at: Id) {
    let of = |d: &Doc, i: Id| -> Vec<(Name, String)> { d.node(i).attrs().iter().map(|a| (a.name, a.value.to_string())).collect() };
    let (was, is) = (of(d, old), of(d, new));
    let skipped = |n: Name| n == name::KALKA_ID || n == name::STYLE || n == Name::of(MARK);
    for (n, v) in is.iter().filter(|x| !skipped(x.0) && !was.contains(x)) {
        d.set_attr(at, *n, v)
    }
    for (n, _) in was.iter().filter(|x| !skipped(x.0) && is.iter().all(|y| y.0 != x.0)) {
        d.remove_attr(at, *n)
    }
    let (was, is) = (d.attr(old, name::STYLE).to_string(), d.attr(new, name::STYLE).to_string());
    let gone = decls(&was).filter(|x| decls(&is).all(|y| y.0 != x.0)).map(|x| (x.0, ""));
    let css: Vec<(&str, &str)> = decls(&is).filter(|x| decls(&was).all(|y| y != *x)).chain(gone).collect();
    if !css.is_empty() {
        d.set_styles(at, &css)
    }
}
