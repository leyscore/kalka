// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Its `ref`s, as instances of its components. They go in by rounds: first the instances, then the slots
//! some of them fill, then what each changes, which may bring new ones.
use crate::css::{Around, Css};
use crate::fresh::is_step;
use crate::{DEEPEST, MOST_LAYERS, Pen, REF, each, word};
use kalka_doc::{Doc, Id, Kind, NONE, Name, decls, name};
use kalka_parts::{SlotRules, can_be_slot, clear_slot, insert_instance, is_component, make_slot, set_slot_rules, source_of, swap};
use kalka_style::icon::{ICON, redraw};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub struct Use {
    node: Value,
    /// Where it stands, then its instance.
    at: Option<Id>,
}
impl Use {
    pub fn new(n: &Value) -> Use {
        Use { node: n.clone(), at: None }
    }
}

impl Pen {
    /// Finds where the `ref`s of a layer just put in stand.
    pub fn know_uses(&mut self, top: Id) {
        let mark = Name::of(REF);
        for id in self.d.walk(top).collect::<Vec<_>>() {
            if let Some(u) = self.d.node(id).attr(mark).and_then(|i| i.parse::<usize>().ok()) {
                self.d.remove_attr(id, mark);
                if let Some(u) = self.uses.get_mut(u) {
                    u.at = Some(id)
                }
            }
        }
    }

    pub fn fill(&mut self) {
        let mut from = 0;
        while from < self.uses.len() && self.layers < MOST_LAYERS {
            let to = self.uses.len();
            let mut round = Round { todo: (from..to).filter_map(|i| Some((self.uses[i].at?, i))).collect(), ..Round::default() };
            self.d.begin("Open");
            for i in from..to {
                self.place(i, &mut round, 0)
            }
            self.d.commit();
            self.d.begin("Open");
            self.make_slots(&round.done);
            self.d.commit();
            self.d.begin("Open");
            for i in round.done {
                self.change_all(i)
            }
            self.d.commit();
            from = to
        }
    }

    /// Puts the instance where a `ref` stands, those its component holds first.
    fn place(&mut self, i: usize, round: &mut Round, depth: usize) {
        let Some(at) = self.uses[i].at.filter(|at| round.todo.remove(at).is_some()) else { return };
        self.uses[i].at = None;
        let Some(c) = self.d.by_kalka_id(word(&self.uses[i].node, "ref")).filter(|c| is_component(&self.d, *c)) else { return };
        if depth > DEEPEST || self.layers >= MOST_LAYERS {
            return;
        }
        if round.ready.insert(c) {
            for k in self.d.walk(c).collect::<Vec<_>>() {
                if let Some(j) = round.todo.get(&k) {
                    self.place(*j, round, depth + 1)
                }
            }
        }
        let (Some(parent), next) = (self.d.parent(at), self.d.next(at)) else { return };
        // One that shows itself is left empty.
        let Some(new) = insert_instance(&mut self.d, c, parent, next.unwrap_or(NONE)) else { return };
        self.layers += self.d.walk(new).count();
        let (x, y) = self.d.place(at);
        let its: Vec<(Name, String)> = self.d.node(at).attrs().iter().map(|a| (a.name, a.value.to_string())).collect();
        self.d.remove(at);
        self.d.remove_attr(at, name::KALKA_ID);
        for (n, v) in &its {
            if *n != name::STYLE && (*n != name::KALKA_NAME || !word(&self.uses[i].node, "name").is_empty()) {
                self.d.set_attr(new, *n, v)
            }
        }
        if self.d.node(parent).kind() == Kind::Body {
            self.d.set_place(new, x, y)
        }
        self.uses[i].at = Some(new);
        round.done.push(i)
    }

    /// Makes slots of the frames that components offer to fill, with the components they are for.
    pub fn declare_slots(&mut self, all: &[(String, Vec<String>)]) {
        self.d.begin("Open");
        for (id, preferred) in all {
            let Some(at) = self.d.by_kalka_id(id).filter(|i| can_be_slot(&self.d, *i)) else { continue };
            let Some(owner) = self.d.up(at).find(|i| is_component(&self.d, *i)) else { continue };
            if let Some(p) = make_slot(&mut self.d, at) {
                set_slot_rules(&mut self.d, owner, &p, &SlotRules { preferred: preferred.clone(), ..SlotRules::default() })
            }
        }
        self.d.commit()
    }
    /// Makes slots of the frames that instances give other layers to.
    fn make_slots(&mut self, done: &[usize]) {
        for i in done {
            let Some(at) = self.uses[*i].at else { continue };
            let filled: Vec<String> = self.changes(*i).filter(|c| c.1["children"].is_array() && word(c.1, "type").is_empty()).map(|c| c.0.clone()).collect();
            for path in filled {
                let mut frame = copy_at(&self.d, at, &path);
                // The layer of the component itself, however many copies away.
                for _ in 0..DEEPEST {
                    frame = frame.map(|f| source_of(&self.d, f).unwrap_or(f))
                }
                if let Some(f) = frame.filter(|f| can_be_slot(&self.d, *f)) {
                    make_slot(&mut self.d, f);
                }
            }
        }
    }
    fn changes(&self, i: usize) -> impl Iterator<Item = (&String, &Value)> {
        self.uses[i].node["descendants"].as_object().into_iter().flatten()
    }

    fn change_all(&mut self, i: usize) {
        let Some(at) = self.uses[i].at else { return };
        let node = std::mem::take(&mut self.uses[i].node);
        self.change_from(at, &node)
    }
    /// Applies all a `ref` says to its instance.
    fn change_from(&mut self, at: Id, node: &Value) {
        let around = self.around(self.d.parent(at));
        let css = self.css_of(node, "ref", around).0;
        self.restyle(at, &css, |_| true);
        for (path, to) in node["descendants"].as_object().into_iter().flatten() {
            match copy_at(&self.d, at, path) {
                Some(k) if word(to, "type").is_empty() => self.change(k, to),
                Some(k) => self.show_other(k, to),
                None if !path.contains('/') && !word(to, "type").is_empty() => self.put_in(at, std::slice::from_ref(to)),
                None => {}
            }
        }
        if let Some(kids) = node["children"].as_array() {
            self.put_in(at, kids)
        }
    }
    fn put_in(&mut self, parent: Id, nodes: &[Value]) {
        let around = self.around(Some(parent));
        self.add(nodes, parent, around)
    }
    /// Has an instance inside another show the component that one asks for in its place.
    fn show_other(&mut self, at: Id, to: &Value) {
        if let Some(c) = self.d.by_kalka_id(word(to, "ref")).filter(|c| is_component(&self.d, *c))
            && swap(&mut self.d, at, c)
        {
            self.change_from(at, to)
        }
    }

    /// Applies what a `ref` changes in a layer of its instance.
    fn change(&mut self, at: Id, to: &Value) {
        let (text, drawn) = (self.d.is_text_layer(at), self.d.node(at).tag() == "svg");
        let around = self.around(self.d.parent(at));
        let css = self.css_of(to, if text { "text" } else { "ref" }, around).0;
        // Its place, when it does not say it, is the component's.
        let kept = |name: &str| match name {
            "left" => !to["x"].is_null(),
            "top" => !to["y"].is_null(),
            "position" | "flex-shrink" => false,
            _ => !drawn || !["background", "outline", "border"].iter().any(|s| name.starts_with(s)),
        };
        self.restyle(at, &css, kept);
        if drawn && self.d.has_attr(at, *ICON) {
            if !to["fill"].is_null() {
                let mut css = Css::default();
                self.ink(&to["fill"], &mut css);
                self.restyle(at, &css.0, |_| true)
            }
            if let Some((name, svg)) = self.icon(to).map(|(n, s)| (n.clone(), s.clone())) {
                redraw(&mut self.d, at, &name, &svg);
            }
        } else if drawn && !to["fill"].is_null() {
            let ink = self.flat(&to["fill"]);
            for k in self.d.layers(at).collect::<Vec<_>>() {
                self.d.set_attr(k, Name::of("fill"), &ink)
            }
        }
        if !word(to, "iconFontFamily").is_empty() {
            self.d.set_styles(at, &[("font-family", &crate::css::family_css(word(to, "iconFontFamily")))])
        }
        if text && let Some(s) = to["content"].as_str().or(to["iconFontName"].as_str()) {
            let s = self.said(s).into_owned();
            let runs: Vec<Id> = self.d.children(at).collect();
            match runs[..] {
                [one] if !self.d.is_layer(one) => self.d.set_text(one, &s),
                _ => {
                    for k in runs {
                        self.d.remove(k)
                    }
                    let new = self.d.create_text(&s);
                    self.d.insert(new, at, NONE)
                }
            }
        }
        if !word(to, "name").is_empty() {
            self.d.set_attr(at, name::KALKA_NAME, word(to, "name"))
        }
        match self.plain(&to["enabled"]).as_bool() {
            Some(true) => self.d.remove_attr(at, name::HIDDEN),
            Some(false) => self.d.set_attr(at, name::HIDDEN, ""),
            None => {}
        }
        for (name, mode) in self.modes_of(to) {
            self.d.set_attr(at, Name::of(&name), &mode)
        }
        if to["children"].is_array() && clear_slot(&mut self.d, at) {
            self.put_in(at, each(&to["children"]))
        }
    }
    fn restyle(&mut self, at: Id, css: &str, kept: impl Fn(&str) -> bool) {
        let all: Vec<(&str, &str)> = decls(css).filter(|d| kept(d.0)).collect();
        if !all.is_empty() {
            self.d.set_styles(at, &all)
        }
    }

    /// How a layer already there lays out what it holds.
    fn around(&self, id: Option<Id>) -> Around {
        let Some(id) = id.filter(|i| self.d.node(*i).kind() != Kind::Body) else { return Around::Page };
        let fills = self.d.style(id, "flex-grow") == "1" || self.d.style(id, "align-self") == "stretch";
        let hugs = |side| !fills && matches!(self.d.style(id, side), "" | "fit-content");
        match (self.d.style(id, "display"), self.d.style(id, "flex-direction")) {
            ("flex", "column") => Around::Column { hugs: hugs("height") },
            ("flex", _) => Around::Row { hugs: hugs("width") },
            _ => Around::Free,
        }
    }
}

#[derive(Default)]
struct Round {
    /// The `ref`s that still stand there, by their layer.
    todo: HashMap<Id, usize>,
    /// The components that hold none any more.
    ready: HashSet<Id>,
    /// In the order they were filled: what a component holds before what shows it.
    done: Vec<usize>,
}

/// The layer of an instance that a path leads to: the ids its component has for it, a step more for each
/// instance on the way.
fn copy_at(d: &Doc, instance: Id, path: &str) -> Option<Id> {
    path.split('/').try_fold(instance, |at, step| d.walk(at).skip(1).find(|k| d.is_layer(*k) && stands_for(d, *k, step)))
}
/// Whether a layer copies the one with this id, however many copies away.
fn stands_for(d: &Doc, id: Id, kalka_id: &str) -> bool {
    std::iter::successors(Some(id), |i| source_of(d, *i)).take(DEEPEST).any(|i| is_step(d.attr(i, name::KALKA_ID), kalka_id))
}
