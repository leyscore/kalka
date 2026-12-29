// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Keeps instances true to their components, at the end of every step.
//!
//! First what the step's author did is read: an edit in an instance becomes a change of its own, a
//! layer deleted there is hidden instead, one that leaves it is freed. Then each layer that changed
//! hands the change to its copies, those to theirs, and so on. Only what changed is looked at, so an
//! edit costs what its copies cost, whatever the size of the document.
use crate::fields::{self, Fields, TEXT, VISIBLE};
use crate::instance::{can_show, free, is_piece, name_layer, new_copy, swap_with};
use crate::links::Links;
use crate::overrides::{self, LIST, Override};
use crate::property::{self, ASSIGNED, REFERENCES};
use crate::slot;
use crate::tree::{component_of, has_id, holder, instance_around, instance_of, is_closed, is_component, is_instance, kalka_id, link, linked, stands_for, uses};
use kalka_doc::{Change, Cursor, Did, Doc, Id, NONE, Name, name};
use kalka_style::props;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Arc;

/// Has the instances of a document follow their components from now on. For every document opened.
pub fn watch(d: &mut Doc) {
    follow_with(d, None)
}
/// The same where the code of components can be run: `run` does.
pub fn watch_with(d: &mut Doc, run: crate::code::Runs) {
    follow_with(d, Some(run))
}
fn follow_with(d: &mut Doc, run: Option<crate::code::Runs>) {
    d.set_follower(Box::new(Keeper { code: crate::code::Coded { run, ..Default::default() }, ..Keeper::default() }));
    d.set_dress(crate::variables::shown_sheets)
}

/// What a layer has to hand to its copies.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Todo {
    Attr(Id, Name),
    Tag(Id),
    /// What it holds.
    Inside(Id),
    /// Not handed on: this copy has to read all it copies again.
    Whole(Id),
    /// A component that code draws, or an instance of one.
    Draw(Id),
}

/// How many layers a step may make: a document of a stranger could ask for ones without end.
const MOST: usize = 500_000;

type Kept = HashMap<String, Vec<String>>;

#[derive(Default)]
pub(crate) struct Keeper {
    pub(crate) links: Links,
    /// How far the author's edits were read.
    at: Cursor,
    step: u64,
    /// What this wrote in the step, so that it is not taken for the author's.
    given: HashMap<(Id, Name), Option<Arc<str>>>,
    ours: HashSet<Id>,
    made: usize,
    /// Whether an instance may be given layers: not one that a file has show the component it is in.
    sound: HashMap<Id, bool>,
    /// The changes instances list, read once.
    lists: HashMap<Id, (Arc<str>, Arc<Kept>)>,
    queue: VecDeque<Todo>,
    queued: HashSet<Todo>,
    /// Instances whose values have to be put on their layers.
    fill: HashSet<Id>,
    /// Instances that a value asks to show another component.
    swaps: Vec<(Id, Id)>,
    /// Copies taken out, by the instance they were in and what they copy: they may have moved.
    gone: HashMap<(Id, String), Id>,
    /// The layers the author took away in the step, and from where.
    left: HashSet<(Id, Id)>,
    styles: crate::styles::Follow,
    pub(crate) code: crate::code::Coded,
}

impl kalka_doc::Follower for Keeper {
    fn follow(&mut self, d: &mut Doc) {
        self.styles.run(d);
        self.run(d);
        self.styles.done(d)
    }
}

impl Keeper {
    fn run(&mut self, d: &mut Doc) {
        let start = d.cursor();
        self.links.follow(d);
        let (step, began) = d.step();
        if step != self.step {
            self.step = step;
            self.made = 0;
            self.given.clear();
            self.ours.clear();
            self.gone.clear();
            self.left.clear();
            self.sound.clear();
            self.lists.clear();
            self.code.touched.clear();
            self.code.recoded.clear();
            self.code.forget()
        }
        if !self.links.is_empty() || self.links.any_coded() {
            let did = self.new_edits(d, began);
            for x in did {
                self.read(d, x)
            }
            // Some of it took links away.
            self.links.follow(d);
            self.settle(d)
        }
        self.links.is_at(d);
        for c in d.changes_since(start.max(began)) {
            if let Change::Attr(i, n) = *c {
                self.given.insert((i, n), d.node(i).attrs().iter().find(|a| a.name == n).map(|a| a.value.clone()));
            }
        }
        self.at = d.cursor();
        while let Some((instance, to)) = self.swaps.pop() {
            swap_with(d, instance, to, &mut |d| self.run(d));
            self.run(d)
        }
    }

    fn new_edits(&self, d: &Doc, began: Cursor) -> Vec<Did> {
        let changes = d.changes_since(self.at.max(began));
        if changes.contains(&Change::All) {
            // Too many to tell. What this did itself is left out.
            let mut did = d.did(|_| true);
            did.retain(|x| match x {
                Did::Inserted { node, .. } | Did::Text(node) => !self.ours.contains(node),
                Did::Removed { node, parent, .. } => !self.ours.contains(node) && !self.left.contains(&(*node, *parent)),
                _ => true,
            });
            return did;
        }
        let mut touched = HashSet::new();
        // What this put in and took out earlier in the step is told again with the rest of a node.
        let mut moved = HashSet::new();
        for c in changes {
            match *c {
                Change::Attr(i, _) => drop(touched.insert(i)),
                Change::Text(i) | Change::Inserted { node: i, .. } | Change::Removed { node: i, .. } => {
                    touched.insert(i);
                    moved.insert(i);
                }
                _ => {}
            }
        }
        if touched.is_empty() {
            return vec![];
        }
        let mut did = d.did(|i| touched.contains(&i));
        did.retain(|x| match x {
            Did::Inserted { node, .. } | Did::Removed { node, .. } | Did::Text(node) => moved.contains(node),
            _ => true,
        });
        did
    }

    pub(crate) fn push(&mut self, t: Todo) {
        if self.queued.insert(t) {
            self.queue.push_back(t)
        }
    }

    /// Whether the step may make more layers.
    pub(crate) fn room(&self) -> bool {
        self.made <= MOST
    }
    pub(crate) fn count(&mut self, layers: usize) {
        self.made += layers
    }
    /// Notes what this did itself.
    pub(crate) fn did(&mut self, id: Id) {
        self.ours.insert(id);
    }
    pub(crate) fn wrote(&mut self, d: &Doc, id: Id, n: Name) {
        self.given.insert((id, n), d.node(id).attr(n).map(|_| arc_of(d, id, n)));
    }
    pub(crate) fn new_copy_of(&mut self, d: &mut Doc, source: Id) -> Id {
        let k = new_copy(d, source);
        self.links.read_all(d, k);
        k
    }

    // ---- what the author did

    fn read(&mut self, d: &mut Doc, did: Did) {
        match did {
            Did::Attr { node, name, old, new } => {
                let base = self.given.insert((node, name), new.clone()).unwrap_or(old);
                if base != new && d.page_of(node).is_some() {
                    if !d.has_attr(node, name::KALKA_ID) && is_piece(d, node) {
                        // A piece of a drawing or of words has no copy of its own to go to.
                        if let Some(h) = holder(d, node).filter(|h| !(is_drawn(d, *h) && is_line(name))) {
                            self.words_edited(d, h)
                        }
                        return;
                    }
                    self.attr_edited(d, node, name, base.as_deref().unwrap_or(""), new.as_deref().unwrap_or(""));
                    self.push(Todo::Attr(node, name))
                }
            }
            Did::Tag(node) => self.push(Todo::Tag(node)),
            Did::Text(node) => {
                if let Some(h) = holder(d, node) {
                    self.words_edited(d, h)
                }
            }
            Did::Inserted { node, parent } => {
                if d.parent(node) == Some(parent) && d.page_of(node).is_some() {
                    self.arrived(d, node, parent)
                }
            }
            Did::Removed { node, parent, before } => {
                self.left.insert((node, parent));
                if d.page_of(parent).is_some() {
                    self.left(d, node, parent, before)
                }
            }
        }
    }

    fn attr_edited(&mut self, d: &mut Doc, id: Id, n: Name, old: &str, new: &str) {
        if n == name::KALKA_PROPS && is_instance(d, id) {
            let part = |s: &str| {
                let mut m: props::Members = serde_json::from_str(s).unwrap_or_default();
                [fields::SHOWS, LIST, ASSIGNED].map(|k| m.remove(k))
            };
            if part(old) != part(new) {
                self.push(Todo::Whole(id))
            }
        }
        if n == name::KALKA_PROPS && is_component(d, id) && self.code.run.is_some() && differs(old, new, crate::code::CODE) {
            self.code.forget();
            self.code.recoded.insert(id);
            if crate::code::is_coded(d, id) {
                self.push(Todo::Draw(id))
            } else {
                for i in self.links.instances(d, id) {
                    self.push(Todo::Whole(i))
                }
            }
        }
        if !self.links.is_copy(id) || instance_of(d, id).is_none() {
            return;
        }
        // One that code put in an instance has a name and a place that the code says.
        let of_component = linked(d, id).is_some_and(|s| is_component(d, s)) && !(d.attr(id, name::KALKA_PROPS).contains(crate::code::KEY) && instance_around(d, id).is_some());
        let changed: Fields = match n {
            name::KALKA_ID | name::KALKA_TYPE => vec![],
            name::STYLE => fields::differing(old, new).into_iter().filter(|p| !of_component || !fields::is_place(p)).flat_map(fields::of_css).collect(),
            name::KALKA_PROPS => {
                let [a, b]: [props::Members; 2] = [old, new].map(|s| serde_json::from_str(s).unwrap_or_default());
                let all = a.keys().chain(b.keys().filter(|k| !a.contains_key(*k)));
                all.filter(|k| !fields::is_ours(k) && a.get(*k) != b.get(*k)).map(|k| k.clone().into()).collect()
            }
            // Its name and whether it shows are an instance's own.
            name::KALKA_NAME | name::HIDDEN | name::KALKA_LOCKED if of_component => vec![],
            n => vec![fields::of_attr(n)],
        };
        self.keep(d, id, &changed);
        if n == name::HIDDEN {
            property::learn(d, id, property::Drives::Visible)
        }
    }

    fn words_edited(&mut self, d: &mut Doc, id: Id) {
        if self.links.is_copy(id) && instance_of(d, id).is_some() {
            self.keep(d, id, &[TEXT.into()]);
            property::learn(d, id, property::Drives::Text)
        }
        self.push(Todo::Inside(id))
    }

    fn arrived(&mut self, d: &mut Doc, id: Id, parent: Id) {
        let Some(h) = holder(d, parent) else {
            // Right on a page.
            self.free_loose(d, id);
            return;
        };
        if !has_id(d, id) {
            self.words_edited(d, h);
            return;
        }
        for i in slot::claim(d, parent) {
            self.push(Todo::Whole(i))
        }
        self.push(Todo::Inside(h));
        if is_closed(d, parent) {
            if let Some(c) = self.coded(d, parent) {
                self.push(Todo::Draw(c))
            }
            if let Some(i) = instance_of(d, parent) {
                self.push(Todo::Whole(i));
                return;
            }
        }
        // A component would show itself: what shows it there becomes plain layers.
        for c in d.up(parent).filter(|p| is_component(d, *p)).collect::<Vec<_>>() {
            for i in d.walk(id).filter(|i| is_instance(d, *i)).collect::<Vec<_>>() {
                if is_instance(d, i) && component_of(d, i).is_some_and(|k| uses(d, k, c)) {
                    crate::instance::detach(d, i);
                }
            }
        }
        // A frame copied beside the slot it was is no second slot.
        for k in d.walk(id).filter(|k| slot::slot_of(d, *k).is_some()).collect::<Vec<_>>() {
            if instance_of(d, k).is_none() && slot::is_double(d, k) {
                property::drive(d, k, property::Drives::Slot, None)
            }
        }
        self.free_loose(d, id)
    }

    /// A layer that came to a place of its own copies nothing any more, but for the instances in it,
    /// which copy their components directly.
    fn free_loose(&mut self, d: &mut Doc, top: Id) {
        let mut todo = vec![top];
        while let Some(id) = todo.pop() {
            if self.links.is_copy(id) {
                free(d, id)
            }
            if is_component(d, id) {
                // It may have been away: its instances followed nothing then.
                for i in self.links.copies(d, kalka_id(d, id)) {
                    self.push(Todo::Whole(i))
                }
            }
            if is_instance(d, id) { self.push(Todo::Whole(id)) } else { todo.extend(d.layers(id)) }
        }
        self.links.read_all(d, top)
    }

    fn left(&mut self, d: &mut Doc, id: Id, parent: Id, before: Id) {
        let Some(h) = holder(d, parent) else { return };
        if !has_id(d, id) {
            self.words_edited(d, h);
            return;
        }
        for i in slot::claim(d, parent) {
            self.push(Todo::Whole(i))
        }
        self.push(Todo::Inside(h));
        if !is_closed(d, parent) {
            return;
        }
        if instance_of(d, parent).is_none() {
            // The code of the component has it still.
            return;
        }
        // The component decides what there is in its instances: a layer deleted in one is hidden.
        if d.parent(id).is_none() && self.links.is_copy(id) && linked(d, id).is_some() {
            let before = if before != NONE && d.parent(before) == Some(parent) { before } else { NONE };
            d.insert(id, parent, before);
            self.ours.insert(id);
            self.write(d, id, name::HIDDEN, Some(""));
            self.keep(d, id, &[VISIBLE.into()]);
            property::learn(d, id, property::Drives::Visible)
        }
        if let Some(i) = instance_of(d, parent) {
            self.push(Todo::Whole(i))
        }
    }

    /// Notes fields of a layer in an instance as the instance's own.
    fn keep(&mut self, d: &mut Doc, id: Id, fields: &[std::borrow::Cow<'static, str>]) {
        let (false, Some(owner)) = (fields.is_empty(), instance_of(d, id)) else { return };
        let mut list = overrides::overrides(d, owner);
        let node = kalka_id(d, id).to_string();
        let mut new = false;
        for f in fields {
            new |= overrides::add(&mut list, &node, f, Value::Bool(true))
        }
        if new {
            put_list(d, owner, &list)
        }
    }

    // ---- handing it on

    fn settle(&mut self, d: &mut Doc) {
        loop {
            while let Some(t) = self.queue.pop_front() {
                self.queued.remove(&t);
                self.hand_on(d, t)
            }
            let fill: Vec<Id> = self.fill.drain().collect();
            for i in fill {
                self.put_values(d, i)
            }
            if self.queue.is_empty() {
                return;
            }
        }
    }

    fn hand_on(&mut self, d: &mut Doc, t: Todo) {
        let id = match t {
            Todo::Draw(id) => return self.draw(d, id),
            Todo::Whole(copy) => {
                if d.page_of(copy).is_some()
                    && let Some(source) = linked(d, copy)
                {
                    self.whole(d, source, copy)
                }
                return;
            }
            Todo::Attr(id, _) | Todo::Tag(id) | Todo::Inside(id) => id,
        };
        if kalka_id(d, id).is_empty() || d.page_of(id).is_none() {
            return;
        }
        if self.code.run.is_some()
            && is_instance(d, id)
            && let Some(top) = d.parent(id).and_then(|p| crate::code::coded_around(d, p)).filter(|c| crate::tree::instance_around(d, *c).is_none())
        {
            self.code.touched.insert(top);
            self.push(Todo::Draw(top))
        }
        if let Some(top) = self.coded(d, id) {
            // Code says what is there: it is drawn again, and so are those that copy it.
            if is_component(d, top) {
                self.code.touched.insert(top);
            }
            return self.push(Todo::Draw(top));
        }
        for copy in self.links.copies(d, kalka_id(d, id)) {
            match t {
                Todo::Attr(_, n) => self.attr(d, id, copy, n),
                Todo::Tag(_) => self.tag(d, id, copy),
                _ => self.inside(d, id, copy, false),
            }
        }
        if let Todo::Attr(_, n @ (name::STYLE | name::HIDDEN)) = t {
            for k in self.links.stand_ins(d, kalka_id(d, id)) {
                self.stand(d, id, k, n)
            }
        }
    }

    /// Writes an attribute of a copy, which hands it on in turn.
    fn write(&mut self, d: &mut Doc, id: Id, n: Name, value: Option<&str>) {
        if d.node(id).attr(n) == value {
            return;
        }
        match value {
            Some(v) => d.set_attr(id, n, v),
            None => d.remove_attr(id, n),
        }
        self.given.insert((id, n), value.map(|_| arc_of(d, id, n)));
        if n == name::KALKA_PROPS || n == name::KALKA_TYPE {
            self.links.read(d, id)
        }
        self.push(Todo::Attr(id, n))
    }

    /// The fields of a copy that the instances around it changed.
    pub(crate) fn kept(&mut self, d: &Doc, copy: Id) -> Vec<String> {
        self.kept_in(d, copy, true)
    }
    /// `coded` takes in what the code around an instance says of its look.
    pub(crate) fn kept_in(&mut self, d: &Doc, copy: Id, coded: bool) -> Vec<String> {
        let id = kalka_id(d, copy);
        let mut out = vec![];
        if coded
            && d.attr(copy, name::KALKA_PROPS).contains(crate::code::SAYS)
            && let Some(Value::Array(says)) = props::member(d, copy, crate::code::SAYS)
        {
            out.extend(says.iter().filter_map(|s| s.as_str().map(String::from)))
        }
        let mut at = if is_instance(d, copy) { Some(copy) } else { instance_around(d, copy) };
        while let Some(i) = at {
            if d.attr(i, name::KALKA_PROPS).contains(LIST) {
                let now = arc_of(d, i, name::KALKA_PROPS);
                let known = self.lists.get(&i).filter(|l| Arc::ptr_eq(&l.0, &now)).map(|l| l.1.clone());
                let list = known.unwrap_or_else(|| {
                    let mut all = Kept::new();
                    for o in overrides::overrides(d, i) {
                        all.entry(o.node).or_default().push(o.field)
                    }
                    let all = Arc::new(all);
                    self.lists.insert(i, (now, all.clone()));
                    all
                });
                out.extend(list.get(id).into_iter().flatten().cloned())
            }
            at = instance_around(d, i)
        }
        out
    }

    fn tag(&mut self, d: &mut Doc, source: Id, copy: Id) {
        if d.node(copy).tag_name() != d.node(source).tag_name() {
            d.set_tag(copy, d.node(source).tag());
            self.push(Todo::Tag(copy))
        }
    }

    /// Has a copy take an attribute of what it copies, but for what is its own.
    fn attr(&mut self, d: &mut Doc, source: Id, copy: Id, n: Name) {
        // An instance has its own place, name and state on the page.
        let root = is_component(d, source);
        if n == name::KALKA_ID || root && matches!(n, name::KALKA_TYPE | name::KALKA_NAME | name::HIDDEN | name::KALKA_LOCKED) {
            return;
        }
        let from = d.node(source).attr(n);
        if from == d.node(copy).attr(n) && n != name::KALKA_PROPS {
            return;
        }
        let from = from.map(String::from);
        if n == name::KALKA_TYPE {
            let to = from.as_deref().map(|t| if t == "component" { "instance" } else { t });
            self.retype(d, copy, to);
            return;
        }
        let kept = self.kept(d, copy);
        let is_kept = |f: &str| kept.iter().any(|k| k == f);
        let own = |p: &str| if root && fields::is_place(p) { true } else { !kept.is_empty() && fields::of_css(p).iter().all(|f| is_kept(f)) };
        match n {
            name::STYLE => {
                let to = fields::merge(from.as_deref().unwrap_or(""), d.attr(copy, name::STYLE), own);
                self.write(d, copy, n, (!to.is_empty()).then_some(&to))
            }
            name::KALKA_PROPS => {
                let (from, mut to) = (props::read(d, source), props::read(d, copy));
                let before = to.clone();
                let names: Vec<String> = from.keys().chain(to.keys().filter(|k| !from.contains_key(*k))).filter(|k| !fields::is_ours(k) && !is_kept(k)).cloned().collect();
                // What a component inside another is tied to is told by the one around it, not by its own component.
                for k in names.into_iter().chain((!root).then(|| REFERENCES.to_string())) {
                    match from.get(&k) {
                        Some(v) => to.insert(k, v.clone()),
                        None => to.remove(&k),
                    };
                }
                // CSS the official app keeps as it was typed.
                let css = |m: &props::Members, own_ones: bool| m.get("style").and_then(Value::as_object).into_iter().flatten().filter(|p| own(p.0) == own_ones).map(|(k, v)| (k.clone(), v.clone())).collect::<Vec<_>>();
                let css: props::Members = css(&from, false).into_iter().chain(css(&before, true)).collect();
                if css.is_empty() { to.remove("style") } else { to.insert("style".into(), Value::Object(css)) };
                if to == before {
                    return;
                }
                if to.get(REFERENCES) != before.get(REFERENCES)
                    && let Some(i) = instance_around(d, copy)
                {
                    self.fill.insert(i);
                }
                let s = props::text(to.clone());
                self.write(d, copy, n, (!to.is_empty()).then_some(&s))
            }
            _ => {
                if !is_kept(&fields::of_attr(n)) {
                    self.write(d, copy, n, from.as_deref())
                }
            }
        }
    }

    fn retype(&mut self, d: &mut Doc, copy: Id, to: Option<&str>) {
        if is_instance(d, copy) && to != Some("instance") {
            // The instance around lists its changes from now on.
            let mine = overrides::overrides(d, copy);
            put_list(d, copy, &[]);
            self.write(d, copy, name::KALKA_TYPE, to);
            if let Some(i) = instance_around(d, copy) {
                let mut list = overrides::overrides(d, i);
                for o in mine {
                    overrides::add(&mut list, &o.node, &o.field, o.value);
                }
                put_list(d, i, &list)
            }
        } else {
            self.write(d, copy, name::KALKA_TYPE, to)
        }
    }

    /// An instance that shows another component still stands where the one it replaces does.
    fn stand(&mut self, d: &mut Doc, source: Id, copy: Id, n: Name) {
        let kept = self.kept(d, copy);
        let is_kept = |f: &str| kept.iter().any(|k| k == f);
        if n == name::HIDDEN {
            if !is_kept(VISIBLE) {
                let v = d.node(source).attr(n).map(String::from);
                self.write(d, copy, n, v.as_deref())
            }
            return;
        }
        let place = fields::without(d.attr(source, name::STYLE), |p| !fields::is_place(p));
        let to = fields::merge(&place, d.attr(copy, name::STYLE), |p| !fields::is_place(p) || fields::of_css(p).iter().all(|f| is_kept(f)));
        self.write(d, copy, name::STYLE, (!to.is_empty()).then_some(&to))
    }

    /// Has a copy, and all it holds, read what it copies again.
    fn whole(&mut self, d: &mut Doc, source: Id, copy: Id) {
        if self.code.run.is_some() && is_instance(d, copy) && component_of(d, copy).is_some_and(|c| crate::code::is_coded(d, c)) {
            if let Some(s) = instance_around(d, copy).and_then(|_| stands_for(d, copy)).and_then(|s| d.by_kalka_id(&s)).filter(|s| !is_component(d, *s)) {
                self.stand(d, s, copy, name::STYLE);
                self.stand(d, s, copy, name::HIDDEN)
            }
            return self.push(Todo::Draw(copy));
        }
        self.tag(d, source, copy);
        let names: HashSet<Name> = [source, copy].iter().flat_map(|i| d.node(*i).attrs()).map(|a| a.name).collect();
        for n in names {
            self.attr(d, source, copy, n)
        }
        if is_instance(d, copy) {
            self.fill.insert(copy);
            if let Some(s) = stands_for(d, copy).and_then(|s| d.by_kalka_id(&s)).filter(|s| *s != source) {
                self.stand(d, s, copy, name::STYLE);
                self.stand(d, s, copy, name::HIDDEN)
            }
        }
        self.inside(d, source, copy, true)
    }

    /// Has a piece without an id be as the one it copies; `sized` when its lines are for its own size.
    /// Says whether it was not.
    fn redo(&mut self, d: &mut Doc, source: Id, copy: Id, sized: bool) -> bool {
        let mut changed = false;
        if d.node(copy).text() != d.node(source).text() {
            let t = d.node(source).text().to_string();
            d.set_text(copy, &t);
            self.ours.insert(copy);
            changed = true
        }
        let names: Vec<Name> = d.node(source).attrs().iter().chain(d.node(copy).attrs()).map(|a| a.name).filter(|n| !(sized && is_line(*n))).collect();
        for n in names {
            let to = d.node(source).attr(n).map(String::from);
            if d.node(copy).attr(n) != to.as_deref() {
                match &to {
                    Some(v) => d.set_attr(copy, n, v),
                    None => d.remove_attr(copy, n),
                }
                self.given.insert((copy, n), to.map(|_| arc_of(d, copy, n)));
                changed = true
            }
        }
        for (s, k) in d.children(source).zip(d.children(copy)).collect::<Vec<_>>() {
            changed |= self.redo(d, s, k, sized)
        }
        changed
    }

    /// Has a copy hold what its source holds. `deep` goes on in what it held already.
    pub(crate) fn inside(&mut self, d: &mut Doc, source: Id, copy: Id, deep: bool) {
        if source == copy || d.is_inside(copy, source) || d.is_inside(source, copy) || self.made > MOST {
            return;
        }
        if slot::is_filled(d, copy) || self.kept(d, copy).iter().any(|f| f == TEXT) {
            return;
        }
        let instance = instance_of(d, copy);
        if let Some(i) = instance
            && !*self.sound.entry(i).or_insert_with(|| component_of(d, i).is_none_or(|c| can_show(d, i, c)))
        {
            return;
        }
        let old: Vec<Id> = d.children(copy).collect();
        let by: HashMap<String, Id> = old.iter().filter(|k| has_id(d, **k)).filter_map(|k| Some((stands_for(d, *k)?.into_owned(), *k))).collect();
        // Words and drawings have no ids: they go by their order.
        let mut runs = old.iter().copied().filter(|k| !has_id(d, *k)).collect::<Vec<_>>().into_iter();
        let mut changed = false;
        let mut want = vec![];
        let mut deeper = vec![];
        for s in d.children(source).collect::<Vec<_>>() {
            name_layer(d, s);
            if has_id(d, s) {
                let sid = kalka_id(d, s).to_string();
                if let Some(k) = by.get(&sid) {
                    want.push(*k);
                    deeper.push((s, *k));
                    continue;
                }
                let moved = instance.and_then(|i| self.moved(d, i, &sid));
                if let Some(k) = moved {
                    deeper.push((s, k))
                }
                want.push(moved.unwrap_or_else(|| self.copy(d, s, instance, &mut deeper)))
            } else {
                match runs.next() {
                    Some(r) if is_alike(d, s, r) => {
                        changed |= self.redo(d, s, r, is_drawn(d, copy) && d.attr(copy, Name::of("viewBox")) != d.attr(source, Name::of("viewBox")));
                        want.push(r)
                    }
                    _ => want.push(self.copy(d, s, None, &mut deeper)),
                }
            }
        }
        let wanted: HashSet<Id> = want.iter().copied().collect();
        for k in old.iter().filter(|k| !wanted.contains(k)) {
            if d.parent(*k) != Some(copy) {
                // It went into a new layer.
                continue;
            }
            if has_id(d, *k) && !self.links.is_copy(*k) {
                // Someone put it there by hand.
                want.push(*k);
                continue;
            }
            if let (Some(i), Some(s)) = (instance, stands_for(d, *k)) {
                self.gone.insert((i, s.into_owned()), *k);
            }
            d.remove(*k);
            self.ours.insert(*k);
            changed = true
        }
        let mut at = d.children(copy).next();
        for k in want {
            if at == Some(k) {
                at = d.next(k);
                continue;
            }
            if d.parent(k).is_none() { d.insert(k, copy, at.unwrap_or(NONE)) } else { let _ = d.move_to(k, copy, at.unwrap_or(NONE)); }
            self.ours.insert(k);
            changed = true
        }
        if changed {
            self.push(Todo::Inside(copy));
            self.fill.extend(instance)
        }
        if deep {
            for (s, k) in deeper {
                if link(d, k).is_some_and(|l| l == kalka_id(d, s)) {
                    self.whole(d, s, k)
                } else {
                    self.stand(d, s, k, name::STYLE);
                    self.stand(d, s, k, name::HIDDEN)
                }
            }
        }
    }

    /// The copy an instance has of a layer that changed parents in the component.
    fn moved(&mut self, d: &Doc, instance: Id, source: &str) -> Option<Id> {
        if let Some(k) = self.gone.remove(&(instance, source.to_string())).filter(|k| d.parent(*k).is_none()) {
            return Some(k);
        }
        let its = |k: &Id| instance_around(d, *k) == Some(instance);
        self.links.copies(d, source).into_iter().find(its).or_else(|| self.links.stand_ins(d, source).into_iter().find(its))
    }

    /// A new copy of a layer. What an instance has already of what it holds goes into it, and is told in
    /// `moved` with what it copies.
    fn copy(&mut self, d: &mut Doc, source: Id, instance: Option<Id>, moved: &mut Vec<(Id, Id)>) -> Id {
        let k = new_copy(d, source);
        if let Some(i) = instance {
            let mut todo: Vec<Id> = d.layers(k).collect();
            while let Some(x) = todo.pop() {
                let from = link(d, x).map(|l| l.into_owned());
                match from.and_then(|s| Some((d.by_kalka_id(&s)?, self.moved(d, i, &s)?))) {
                    Some((s, had)) => {
                        let up = d.parent(x).unwrap_or(k);
                        if d.parent(had).is_some() {
                            d.remove(had)
                        }
                        d.insert(had, up, x);
                        d.remove(x);
                        self.ours.extend([had, x]);
                        moved.push((s, had))
                    }
                    None => todo.extend(d.layers(x)),
                }
            }
        }
        self.made += d.walk(k).count();
        self.links.read_all(d, k);
        k
    }

    // ---- values

    /// Puts what an instance gives its properties on the layers they drive.
    fn put_values(&mut self, d: &mut Doc, instance: Id) {
        let given = [crate::code::GIVEN, ASSIGNED].into_iter().filter_map(|k| if let Some(Value::Object(m)) = props::member(d, instance, k) { Some(m) } else { None }).reduce(|mut a, b| {
            a.extend(b);
            a
        });
        let Some(given) = given else { return };
        if d.page_of(instance).is_none() {
            return;
        }
        let mut todo: Vec<Id> = d.layers(instance).collect();
        while let Some(k) = todo.pop() {
            for (what, property) in property::references(d, k) {
                let Some(v) = given.get(&property).and_then(property::plain) else { continue };
                match what {
                    property::Drives::Text => {
                        if d.text_of(k) != v {
                            for x in set_words(d, k, &v) {
                                self.ours.insert(x);
                            }
                            self.push(Todo::Inside(k))
                        }
                        self.keep(d, k, &[TEXT.into()])
                    }
                    property::Drives::Visible => {
                        self.write(d, k, name::HIDDEN, (v == "false").then_some(""));
                        self.keep(d, k, &[VISIBLE.into()])
                    }
                    property::Drives::Swap => {
                        if let Some(c) = d.by_kalka_id(&v).filter(|c| component_of(d, k) != Some(*c)) {
                            self.swaps.push((k, c))
                        }
                    }
                    property::Drives::Slot => {}
                }
            }
            // An instance inside has properties of its own.
            if !is_instance(d, k) && !slot::is_filled(d, k) {
                todo.extend(d.layers(k))
            }
        }
    }
}

/// A polygon or a star, whose lines are drawn again for the size it has.
fn is_drawn(d: &Doc, id: Id) -> bool {
    d.node(id).tag() == "svg" && d.attr(id, name::KALKA_PROPS).contains("pointCount")
}
fn is_line(n: Name) -> bool {
    n == Name::of("points") || n == Name::of("d")
}
/// Whether a member of two props says something else.
fn differs(old: &str, new: &str, key: &str) -> bool {
    let part = |s: &str| serde_json::from_str::<props::Members>(s).unwrap_or_default().remove(key);
    part(old) != part(new)
}
/// Whether two pieces without ids are made of the same nodes.
fn is_alike(d: &Doc, a: Id, b: Id) -> bool {
    let mut two = (d.children(a), d.children(b));
    d.node(a).kind() == d.node(b).kind() && d.node(a).tag_name() == d.node(b).tag_name() && loop {
        match (two.0.next(), two.1.next()) {
            (None, None) => break true,
            (Some(a), Some(b)) if is_alike(d, a, b) => {}
            _ => break false,
        }
    }
}

fn arc_of(d: &Doc, id: Id, n: Name) -> Arc<str> {
    d.node(id).attrs().iter().find(|a| a.name == n).map(|a| a.value.clone()).unwrap_or_default()
}

pub(crate) fn put_list(d: &mut Doc, instance: Id, list: &[Override]) {
    let v = overrides::written(list, kalka_id(d, instance));
    props::set(d, instance, [(LIST, v)])
}

/// Makes a text of a layer's words, in place of all it holds. Gives the nodes it touched.
pub(crate) fn set_words(d: &mut Doc, id: Id, words: &str) -> Vec<Id> {
    let old: Vec<Id> = d.children(id).collect();
    let run = old.iter().copied().find(|k| d.node(*k).kind() == kalka_doc::Kind::Text);
    let mut touched = old.clone();
    for k in old.iter().filter(|k| Some(**k) != run) {
        d.remove(*k)
    }
    match run {
        Some(r) => d.set_text(r, words),
        None => {
            let r = d.create_text(words);
            d.insert(r, id, NONE);
            touched.push(r)
        }
    }
    touched
}
