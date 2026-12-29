// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The same layers at every width: one added, moved, grouped or taken away on one screen is so on the
//! others, where it keeps what it says of itself there.
use crate::pass::ASSIGNED;
use crate::{SOURCE, is_in, pass, screens, source};
use kalka_doc::{Before, Did, Doc, Id, NONE, name};
use kalka_parts::{is_closed, is_component, is_filled, is_instance, slots_in};
use kalka_style::{props, value};
use std::collections::{HashMap, HashSet};

/// A screen at its widths, and which layer is which.
pub struct Group {
    first: Id,
    /// From the widest, `first` included.
    screens: Vec<Id>,
    /// By the screen it is on and the layer of the first one it is.
    twins: HashMap<(Id, Id), Id>,
    sources: HashMap<Id, Id>,
    /// Layers that name one another of their screen names already.
    doubles: Vec<Id>,
}

/// A copy to put on another screen. A component stays the only one: its copy is a frame.
pub fn copy(d: &mut Doc, id: Id) -> Id {
    name_layers(d, id);
    let new = d.copy(id);
    for k in d.walk(new).filter(|k| is_component(d, *k)).collect::<Vec<_>>() {
        d.remove_attr(k, name::KALKA_TYPE);
        props::set(d, k, ["componentPropertyDefinitions", "componentPropertyValues", "componentKey"].map(|m| (m, None)))
    }
    new
}
/// Gives an id to a layer and those in it that have none: another width can only name what has one.
pub fn name_layers(d: &mut Doc, id: Id) {
    let mut todo = vec![id];
    while let Some(k) = todo.pop() {
        d.lasting_id(k);
        if !pass::is_value(d, k) {
            todo.extend(d.layers(k))
        }
    }
}
/// The same, without the layers in it: only what draws the layer itself.
fn alone(d: &mut Doc, id: Id) -> Id {
    let new = copy(d, id);
    for k in d.layers(new).collect::<Vec<_>>() {
        d.remove(k)
    }
    new
}
/// Has a layer, and those in it, name the ones that those of `from` are: `from` was just copied. `tell` is
/// given each with the layer of the first screen it is.
pub fn pair(d: &mut Doc, new: Id, from: Id, first: Id, tell: &mut dyn FnMut(Id, Id)) {
    let of = if is_in(d, from, first) { Some(from) } else { source(d, from, first) };
    if let Some(of) = of {
        name_source(d, new, of);
        tell(new, of)
    }
    if pass::is_value(d, from) {
        return;
    }
    for (a, b) in d.layers(new).zip(d.layers(from)).collect::<Vec<_>>() {
        pair(d, a, b, first, tell)
    }
}
fn name_source(d: &mut Doc, id: Id, of: Id) {
    let of = d.lasting_id(of);
    props::set(d, id, [(SOURCE, Some(of.into()))])
}
/// Makes a layer, and those in it, nobody's copy.
fn leave(d: &mut Doc, id: Id) {
    for k in d.walk(id).filter(|k| d.attr(*k, name::KALKA_PROPS).contains(SOURCE)).collect::<Vec<_>>() {
        props::set(d, k, [(SOURCE, None)])
    }
}

/// Whether the layers in one are not its own to say.
fn is_whole(d: &Doc, id: Id) -> bool {
    pass::is_value(d, id) || is_closed(d, id)
}
/// Whether a layer is a part of the instance that `like` is a part of, not something put in its slots.
fn is_part(d: &Doc, id: Id, like: Id) -> bool {
    d.parent(id).is_some_and(|p| is_closed(d, p)) && d.up(like).any(|i| is_instance(d, i) && d.is_inside(id, i))
}
fn filled_slots(d: &Doc, instance: Id) -> Vec<Id> {
    if !is_instance(d, instance) {
        return vec![];
    }
    slots_in(d, instance).into_iter().map(|s| s.0).filter(|f| is_filled(d, *f)).collect()
}
fn layers(d: &Doc, id: Id) -> Vec<Id> {
    d.layers(id).collect()
}
/// Puts a layer so that it is the `i`th of a parent's.
fn put(d: &mut Doc, id: Id, parent: Id, i: usize) {
    let before = d.layers(parent).filter(|k| *k != id).nth(i).unwrap_or(NONE);
    if d.parent(id).is_none() { d.insert(id, parent, before) } else { let _ = d.move_to(id, parent, before); }
}
fn stands_free(d: &Doc, id: Id) -> bool {
    matches!(d.style(id, "position"), "absolute" | "fixed")
}
/// Where the corner of a layer is in its artboard, by what is written.
fn corner(d: &Doc, id: Id) -> [f32; 2] {
    let mut at = [0.0; 2];
    for k in d.up(id).take_while(|k| !d.is_artboard(*k)) {
        for (a, p) in at.iter_mut().zip(["left", "top"]) {
            *a += value::px(d.style(k, p)).unwrap_or(0.0)
        }
    }
    at
}
/// Moves a layer as `like`, which it is at another width, was moved. One that stands free stays where it
/// is seen, unless it already took its new place from `like`.
fn go(d: &mut Doc, id: Id, parent: Id, i: usize, like: Id, follows: bool) {
    let Some(from) = d.parent(id) else { return };
    if is_in(d, parent, id) || is_closed(d, parent) || is_closed(d, from) {
        return;
    }
    let (a, b) = (corner(d, from), corner(d, parent));
    put(d, id, parent, i);
    if from != parent && stands_free(d, id) {
        for (k, p) in ["left", "top"].into_iter().enumerate() {
            if let Some(v) = value::px(d.style(id, p)).filter(|_| a[k] != b[k] && !(follows && d.style(id, p) == d.style(like, p))) {
                d.set_style(id, p, &value::to_px(v + a[k] - b[k]))
            }
        }
    }
}

impl Group {
    pub fn new(d: &Doc, first: Id, before: &Before) -> Group {
        let mut g = Group { first, screens: screens(d, first), twins: HashMap::new(), sources: HashMap::new(), doubles: vec![] };
        for s in g.screens[1..].to_vec() {
            for k in d.walk(s) {
                let Some(of) = source(d, k, first) else { continue };
                match g.twins.get(&(s, of)).copied() {
                    // One that was just put there is a copy of the other.
                    Some(old) if before.is_inside(d, old, s) || !before.is_inside(d, k, s) => g.doubles.push(k),
                    old => {
                        g.doubles.extend(old);
                        g.sources.extend([(k, of)]);
                        g.twins.insert((s, of), k);
                    }
                }
            }
        }
        for k in &g.doubles {
            g.sources.remove(k);
        }
        g
    }
    fn know(&mut self, screen: Id, id: Id, of: Id) {
        self.twins.insert((screen, of), id);
        self.sources.insert(id, of);
    }
    /// The layer of the first screen that one of another is, while it is there.
    fn source(&self, d: &Doc, id: Id) -> Option<Id> {
        self.sources.get(&id).copied().filter(|s| is_in(d, *s, self.first))
    }
    fn twin(&self, d: &Doc, source: Id, screen: Id) -> Option<Id> {
        self.twins.get(&(screen, source)).copied().filter(|k| is_in(d, *k, screen))
    }
    /// The same layer one width down, or the same piece of a drawing.
    pub fn narrower(&self, d: &Doc, id: Id) -> Option<Id> {
        let top = d.artboard_of(id)?;
        let next = *self.screens.get(self.screens.iter().position(|s| *s == top)? + 1)?;
        let source = if top == self.first { Some(id) } else { self.source(d, id) };
        if let Some(k) = source.and_then(|s| self.twin(d, s, next)) {
            return Some(k);
        }
        if d.has_attr(id, name::KALKA_ID) {
            return None;
        }
        let up = d.parent(id)?;
        let i = d.children(up).position(|k| k == id)?;
        d.children(self.narrower(d, up)?).nth(i).filter(|k| d.node(*k).tag_name() == d.node(id).tag_name())
    }

    /// Layers that came with a name that is not theirs any more: pasted, or carried from screen to screen.
    pub fn settle_arrivals(&mut self, d: &mut Doc, did: &[Did], before: &Before) {
        for k in std::mem::take(&mut self.doubles) {
            props::set(d, k, [(SOURCE, None)])
        }
        for x in did {
            let Did::Inserted { node, parent } = *x else { continue };
            if d.parent(node) != Some(parent) || before.is_inside(d, node, parent) {
                continue;
            }
            if is_in(d, node, self.first) {
                leave(d, node)
            } else {
                // It may have gone into what it was at another width, a layer of its own from now on.
                let own = d.attr(node, name::KALKA_ID).to_string();
                let up = d.up(parent).find(|p| crate::named(d, *p).is_some_and(|s| s == own));
                if let Some(up) = up {
                    props::set(d, up, [(SOURCE, None)])
                }
            }
        }
    }

    fn everywhere(&self, d: &Doc, id: Id) -> Vec<Id> {
        let source = self.source(d, id).unwrap_or(id);
        self.screens[1..].iter().filter_map(|s| self.twin(d, source, *s)).chain([source]).collect()
    }
    /// An instance made plain layers on one screen, or a slot given back to its component, is so on all.
    pub fn instances(&self, d: &mut Doc, did: &[Did]) {
        let given = |s: &Option<std::sync::Arc<str>>| {
            let m = s.as_deref().filter(|s| s.contains(ASSIGNED)).and_then(|s| serde_json::from_str::<props::Members>(s).ok());
            m.and_then(|mut m| m.remove(ASSIGNED)).and_then(|v| v.as_object().cloned()).unwrap_or_default()
        };
        for x in did {
            if let Did::Attr { node, name: name::KALKA_TYPE, old: Some(old), .. } = x
                && **old == *"instance"
                && !is_instance(d, *node)
            {
                for i in self.everywhere(d, *node) {
                    kalka_parts::detach(d, i);
                }
            }
            let Did::Attr { node, name: name::KALKA_PROPS, old, new } = x else { continue };
            let now = given(new);
            for p in given(old).into_iter().map(|g| g.0).filter(|p| !now.contains_key(p)) {
                for i in self.everywhere(d, *node) {
                    for (f, _) in slots_in(d, i).into_iter().filter(|s| s.1 == p) {
                        kalka_parts::reset_slot(d, f);
                    }
                }
            }
        }
    }

    pub fn same_layers(&mut self, d: &mut Doc, did: &[Did]) {
        let moved: HashSet<Id> = did.iter().filter_map(|x| if let Did::Inserted { node, .. } = x { Some(*node) } else { None }).filter(|k| d.is_layer(*k)).collect();
        let narrow = self.screens[1..].to_vec();
        for s in &narrow {
            self.bring_up(d, *s, *s, &moved, false)
        }
        for x in did {
            // What is taken from one screen goes from all.
            let Did::Removed { node, parent, .. } = *x else { continue };
            if is_closed(d, parent) || is_in(d, parent, self.first) {
                continue;
            }
            let source = source(d, node, self.first);
            if let Some(top) = d.artboard_of(node) {
                if self.screens.contains(&top) {
                    continue;
                }
                leave(d, node)
            }
            if let Some(s) = source.filter(|s| *s != self.first && !d.parent(*s).is_some_and(|p| is_closed(d, p))) {
                d.remove(s)
            }
        }
        for s in &narrow {
            self.align(d, self.first, *s, *s);
            self.drop_strays(d, *s)
        }
    }

    /// Whether the twin of a layer can go where that one is. One that was taken out of an instance cannot
    /// take its twins along: they stay what the component has there, and it is a new layer.
    fn is_free(&mut self, d: &mut Doc, named: Id, twin: Id) -> bool {
        let free = !d.parent(twin).is_some_and(|p| is_closed(d, p));
        if !free {
            self.forget(d, named)
        }
        free
    }
    fn forget(&mut self, d: &mut Doc, id: Id) {
        props::set(d, id, [(SOURCE, None)]);
        if let (Some(of), Some(screen)) = (self.sources.remove(&id), d.artboard_of(id)) {
            self.twins.remove(&(screen, of));
        }
    }
    fn holds_known(&self, d: &Doc, id: Id) -> bool {
        !is_whole(d, id) && d.layers(id).any(|k| self.source(d, k).is_some() || self.holds_known(d, k))
    }
    /// Gives the first screen the layers that only this one has, and moves its own as they were here.
    /// `all`: even those that were here before.
    fn bring_up(&mut self, d: &mut Doc, at: Id, screen: Id, moved: &HashSet<Id>, all: bool) {
        if is_whole(d, at) {
            for f in filled_slots(d, at) {
                // What fills a slot fills it everywhere.
                let home = self.source(d, f).filter(|h| !is_filled(d, *h));
                let fresh = home.is_some_and(|h| kalka_parts::clear_slot(d, h));
                self.bring_up(d, f, screen, moved, fresh)
            }
            return;
        }
        let Some(home) = (if at == screen { Some(self.first) } else { self.source(d, at) }).filter(|h| !is_whole(d, *h)) else { return };
        for (i, k) in layers(d, at).into_iter().enumerate() {
            let was = self.source(d, k);
            let own = was.filter(|s| self.is_free(d, k, *s));
            if was.is_some() && own.is_none() {
                // A slot taken out with what fills it: the wide screen's slot keeps its own.
                for x in d.walk(k).skip(1).filter(|x| self.sources.contains_key(x)).collect::<Vec<_>>() {
                    self.forget(d, x)
                }
            }
            match own {
                Some(s) => {
                    if moved.contains(&k) && !moved.contains(&s) && (d.parent(s) != Some(home) || d.layers(home).nth(i) != Some(s)) {
                        let other = d.parent(s) != Some(home);
                        go(d, s, home, i, k, false);
                        if other && (d.style(s, "position") != d.style(k, "position")) {
                            // It has no place of its own in a layout, or has one from now on.
                            let css = ["position", "left", "top", "right", "bottom"].map(|p| (p, d.style(k, p).to_string()));
                            d.set_styles(s, &css)
                        }
                    }
                }
                None if moved.contains(&k) || all => {
                    // Around layers that all have, it goes around those everywhere.
                    let around = self.holds_known(d, k);
                    let made = if around { alone(d, k) } else { copy(d, k) };
                    put(d, made, home, i);
                    if around {
                        name_source(d, k, made);
                        self.know(screen, k, made)
                    } else {
                        leave(d, k);
                        let first = self.first;
                        pair(d, k, made, first, &mut |k, of| self.know(screen, k, of))
                    }
                }
                None => continue,
            }
            self.bring_up(d, k, screen, moved, false)
        }
    }

    /// Has a layer of a screen hold what the first one's holds, in the same order.
    fn align(&mut self, d: &mut Doc, source: Id, to: Id, screen: Id) {
        if pass::is_value(d, source) || pass::is_value(d, to) {
            return;
        }
        if is_closed(d, source) || is_closed(d, to) {
            self.align_instance(d, source, to, screen);
            return;
        }
        let mut there = layers(d, to);
        for (i, k) in layers(d, source).into_iter().enumerate() {
            let c = match self.twin(d, k, screen).filter(|c| self.is_free(d, *c, *c)) {
                Some(c) => {
                    if there.get(i) != Some(&c) {
                        go(d, c, to, i, k, true);
                        there = layers(d, to)
                    }
                    c
                }
                None => {
                    let around = !is_whole(d, k) && d.walk(k).skip(1).any(|x| self.twin(d, x, screen).is_some());
                    let c = if around { alone(d, k) } else { copy(d, k) };
                    if around {
                        name_source(d, c, k);
                        self.know(screen, c, k)
                    } else {
                        let first = self.first;
                        pair(d, c, k, first, &mut |c, of| self.know(screen, c, of))
                    }
                    put(d, c, to, i);
                    there = layers(d, to);
                    c
                }
            };
            if d.parent(c) == Some(to) {
                self.align(d, k, c, screen)
            }
        }
    }
    /// The layers of an instance are its component's, but for what it puts in slots.
    fn align_instance(&mut self, d: &mut Doc, source: Id, to: Id, screen: Id) {
        if !is_instance(d, source) || !is_instance(d, to) {
            return;
        }
        self.pair_instance(d, source, to, screen);
        let theirs = slots_in(d, to);
        for (from, p) in slots_in(d, source) {
            let Some(to) = theirs.iter().find(|s| s.1 == p).map(|s| s.0) else { continue };
            if is_filled(d, from) {
                if !is_filled(d, to) {
                    kalka_parts::clear_slot(d, to);
                }
                self.align(d, from, to, screen)
            }
        }
    }
    /// A component that was given a layer gave it to its instance at each width: they are the same one.
    fn pair_instance(&mut self, d: &mut Doc, source: Id, to: Id, screen: Id) {
        for (a, b) in d.layers(source).zip(d.layers(to)).collect::<Vec<_>>() {
            if kalka_parts::source_of(d, a) != kalka_parts::source_of(d, b) {
                return;
            }
            // One whose own was taken out of the instance stands for the one the component put back there.
            let own = self.source(d, b);
            if self.twin(d, a, screen).is_none() && own.is_none_or(|o| !is_part(d, o, a)) {
                if let Some(o) = own {
                    self.twins.remove(&(screen, o));
                }
                name_source(d, b, a);
                self.know(screen, b, a)
            }
            if !pass::is_value(d, a) && !is_filled(d, a) && !is_filled(d, b) {
                self.pair_instance(d, a, b, screen)
            }
        }
    }

    /// Takes away the layers whose own of the first screen is gone.
    fn drop_strays(&self, d: &mut Doc, at: Id) {
        if is_whole(d, at) {
            for f in filled_slots(d, at) {
                self.drop_strays(d, f)
            }
            return;
        }
        for k in layers(d, at) {
            if crate::named(d, k).is_some() && source(d, k, self.first).is_none() { d.remove(k) } else { self.drop_strays(d, k) }
        }
    }
}
