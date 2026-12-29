// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components that code draws. The code is kept on the component; its parameters are the properties, and
//! an instance is drawn again from the code with its own values. Here is what such a component is, and how
//! a drawing goes on the layers there are: who runs the code is given to [`crate::watch_with`].
//!
//! Each layer drawn keeps the place of the code it comes from, under [`KEY`]: that is how an instance
//! finds its layers again, and what was changed in them, when other values draw more of them or fewer.
use crate::fields::{self, SHOWS, TEXT};
use crate::keeper::{Keeper, Todo, set_words};
use crate::overrides;
use crate::property::{self, ASSIGNED, Drives, Property, PropertyKind, REFERENCES};
use crate::slot;
use crate::tree::{component_around, component_of, is_component, is_instance, kalka_id, link, linked};
use kalka_doc::{Doc, Id, NONE, Name, name};
use kalka_style::props::{self, Members};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub(crate) const CODE: &str = "componentCode";
/// The components that the code names, by the ids they had: a new name does not lose them.
const USES: &str = "componentCodeUses";
/// The drawings of the icons that the code can ask for.
const ICONS: &str = "componentCodeIcons";
/// On a layer that code drew: where in it.
pub(crate) const KEY: &str = "codeKey";
/// On an instance that code drew: the values it gives, and which of its looks it says.
pub(crate) const GIVEN: &str = "codeGiven";
pub(crate) const SAYS: &str = "codeSays";

/// One layer that code draws.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sketch {
    pub tag: String,
    /// Where in the code it comes from; empty for the outermost.
    pub key: String,
    pub attrs: Vec<(Name, String)>,
    pub fields: Members,
    pub holds: Holds,
    /// For an instance: its component, and the values it is given by the ids of their properties.
    pub of: Option<Id>,
    pub given: Vec<(String, String)>,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Holds {
    Layers(Vec<Sketch>),
    Words(String),
    /// The `<svg>` itself, written out.
    Drawing(String),
}
impl Default for Holds {
    fn default() -> Holds {
        Holds::Layers(vec![])
    }
}
/// A component to draw.
pub struct Asked<'a> {
    pub code: &'a str,
    /// The values that are not left to the code, by the names of the properties.
    pub given: &'a [(Property, String)],
    /// The component with a name.
    pub find: &'a dyn Fn(&str) -> Option<Id>,
    pub icons: Members,
}
/// Runs the code of a component.
pub type Draw = fn(&Doc, &Asked) -> Result<Sketch, String>;

/// What someone changed by hand on the layers of a coded component, as code.
pub struct Taken {
    pub code: String,
    pub all: Vec<Property>,
    pub uses: Vec<(String, Id)>,
    pub icons: Members,
    /// Where in the new code each layer comes from.
    pub keys: Vec<(Id, String)>,
    /// The values given to instances that the code says from now on.
    pub said: Vec<(Id, String)>,
    /// The instances whose own look the code says from now on.
    pub looks: Vec<Id>,
}
/// Writes the layers of a component as they are now back in its code, as far as code can say it.
pub type Take = fn(&mut Doc, Id, &Asked) -> Option<Taken>;
/// What runs the code of components.
#[derive(Clone, Copy)]
pub struct Runs {
    pub draw: Draw,
    pub take: Take,
}

/// The style a layer of the component itself has when nothing was changed by hand.
pub fn drawn_style(d: &Doc, id: Id, s: &Sketch) -> String {
    let says = s.attrs.iter().find(|a| a.0 == name::STYLE).map_or("", |a| a.1.as_str());
    if s.of.is_some() {
        // Its own code or its component says the rest: only what was changed on it by hand can be another.
        let (now, me) = (d.attr(id, name::STYLE), kalka_id(d, id));
        let noted: Vec<String> = overrides::overrides(d, id).into_iter().filter(|o| o.node == me).map(|o| o.field).collect();
        let is_noted = |p: &str| !noted.is_empty() && fields::of_css(p).iter().any(|f| noted.iter().any(|n| n == f));
        let base = linked(d, id).map(|c| d.attr(c, name::STYLE)).unwrap_or("");
        let usual = fields::merge(base, says, |p| fields::is_place(p) || kalka_doc::decls(says).any(|x| x.0 == p));
        return fields::merge(now, &usual, |p| fields::is_place(p) || is_noted(p));
    }
    fields::merge(says, d.attr(id, name::STYLE), |p| s.key.is_empty() && fields::is_place(p))
}
/// The members a layer keeps beside its CSS that code can say.
pub fn drawn_fields(m: &Members) -> Members {
    m.iter().filter(|(k, _)| !fields::is_ours(k) && *k != KEY && *k != SHOWS).map(|(k, v)| (k.clone(), v.clone())).collect()
}
pub fn same_style(a: &str, b: &str) -> bool {
    fields::differing(a, b).is_empty()
}
/// The layers of a coded component by the places of the code they come from.
pub fn places(d: &Doc, component: Id) -> HashMap<String, Id> {
    keyed(d, component)
}

pub fn code_of(d: &Doc, component: Id) -> Option<String> {
    crate::tree::word(d, component, CODE).map(|c| c.into_owned())
}
pub fn is_coded(d: &Doc, component: Id) -> bool {
    is_component(d, component) && d.attr(component, name::KALKA_PROPS).contains("\"componentCode\"")
}
/// The coded component a layer is part of, itself included: it says what is there, but for what is in a slot.
pub fn coded_around(d: &Doc, id: Id) -> Option<Id> {
    let c = component_around(d, id).filter(|c| is_coded(d, *c))?;
    (!d.up(id).skip(1).take_while(|i| *i != c).any(|i| slot::slot_of(d, i).is_some())).then_some(c)
}
/// Says of the layers of a component, and of their copies in its instances, where in its code they come from
/// from now on. `ids` are its properties, by the ids they had and those they get.
pub fn adopt(d: &mut Doc, component: Id, keys: &[(Id, String)], ids: &[(String, String)]) {
    let mut links = crate::links::Links::default();
    links.follow(d);
    let me = kalka_id(d, component).to_string();
    for (id, key) in keys.iter().filter(|k| k.0 != component) {
        let mut todo = links.copies(d, kalka_id(d, *id));
        let mut seen = HashSet::new();
        while let Some(k) = todo.pop() {
            if seen.insert(k) {
                todo.extend(links.copies(d, kalka_id(d, k)));
                if !is_instance(d, k) && link(d, k).as_deref() == Some(kalka_id(d, *id)) {
                    props::set(d, k, [(SHOWS, Some(Value::from(format!("{me}/{key}"))))])
                }
                props::set(d, k, [(KEY, Some(Value::from(key.as_str())))])
            }
        }
        props::set(d, *id, [(KEY, Some(Value::from(key.as_str())))])
    }
    let mut todo = links.instances(d, component);
    let mut seen = HashSet::new();
    while let Some(i) = todo.pop() {
        if !seen.insert(i) {
            continue;
        }
        todo.extend(links.instances(d, i));
        if let Some(Value::Object(all)) = props::member(d, i, ASSIGNED) {
            let all: Members = all.into_iter().map(|(k, v)| (ids.iter().find(|x| x.0 == k).map_or(k, |x| x.1.clone()), v)).collect();
            props::set(d, i, [(ASSIGNED, Some(Value::Object(all)))])
        }
    }
}
/// Gives a component its code and the properties that the code has. `None` leaves its layers as they are.
pub fn put_code(d: &mut Doc, component: Id, code: Option<&str>, all: &[Property], uses: &[(String, Id)], icons: Members) {
    crate::step(d, if code.is_some() { "Change component code" } else { "Remove component code" }, |d| {
        let uses: Members = uses.iter().map(|(n, c)| (n.clone(), Value::from(kalka_id(d, *c)))).collect();
        let some = |m: Members| (!m.is_empty()).then_some(Value::Object(m));
        if code.is_none() {
            for k in d.walk(component).skip(1).collect::<Vec<_>>() {
                if d.is_layer(k) && !is_instance_inside(d, k, component) {
                    settle(d, k)
                }
            }
        }
        if code.is_some() && !is_coded(d, component) {
            // The code has its own layers, but for those it was written from.
            for k in d.children(component).filter(|k| crate::tree::word(d, *k, KEY).is_none()).collect::<Vec<_>>() {
                d.remove(k)
            }
        }
        property::put_defined(d, component, all);
        props::set(d, component, [(CODE, code.map(Value::from)), (USES, code.and_then(|_| some(uses))), (ICONS, code.and_then(|_| some(icons)))])
    })
}
fn is_instance_inside(d: &Doc, id: Id, top: Id) -> bool {
    d.up(id).skip(1).take_while(|i| *i != top).any(|i| is_instance(d, i))
}

/// A property that code has. Its id follows its name, so that instances keep their values when the code changes.
pub fn code_property(kind: PropertyKind, name: &str, default: &str, options: Vec<String>) -> Property {
    Property { id: format!("code:{name}"), kind, name: name.into(), default: default.into(), options, rest: Members::new() }
}

/// A layer that leaves the code: what the code gave it is its own from now on.
pub(crate) fn settle(d: &mut Doc, id: Id) {
    if !d.attr(id, name::KALKA_PROPS).contains("\"code") {
        return;
    }
    let mut m = props::read(d, id);
    let (given, says) = (m.remove(GIVEN), m.remove(SAYS));
    m.remove(KEY);
    if let Some(Value::Object(mut all)) = given {
        if let Some(Value::Object(own)) = m.remove(ASSIGNED) {
            all.extend(own)
        }
        m.insert(ASSIGNED.into(), Value::Object(all));
    }
    if m.is_empty() { d.remove_attr(id, name::KALKA_PROPS) } else { d.set_attr(id, name::KALKA_PROPS, &props::text(m)) }
    if let Some(Value::Array(says)) = says {
        let mut list = overrides::overrides(d, id);
        let me = kalka_id(d, id).to_string();
        for f in says.iter().filter_map(Value::as_str) {
            overrides::add(&mut list, &me, f, Value::Bool(true));
        }
        crate::keeper::put_list(d, id, &list)
    }
}

/// The layers that code drew in an instance or in a component, by their keys. What instances and slots hold is theirs.
fn keyed(d: &Doc, top: Id) -> HashMap<String, Id> {
    let mut out = HashMap::from([(String::new(), top)]);
    let mut todo: Vec<Id> = d.layers(top).collect();
    while let Some(k) = todo.pop() {
        if let Some(key) = crate::tree::word(d, k, KEY) {
            out.entry(key.into_owned()).or_insert(k);
        }
        if !is_instance(d, k) && slot::slot_of(d, k).is_none() {
            todo.extend(d.layers(k))
        }
    }
    out
}

/// What was drawn with some values in this step.
type Drawn = HashMap<(Id, Vec<(String, String)>), Option<Arc<Sketch>>>;
#[derive(Default)]
pub(crate) struct Coded {
    pub run: Option<Runs>,
    /// The components whose layers someone changed in this step, and those whose code was.
    pub touched: HashSet<Id>,
    pub recoded: HashSet<Id>,
    pub drawn: Drawn,
    pub names: Option<HashMap<String, Id>>,
}
impl Coded {
    pub fn forget(&mut self) {
        self.drawn.clear();
        self.names = None
    }
}

/// A layer being drawn: those it copies, from the component's own to the nearest, then itself.
struct Chain {
    before: Vec<HashMap<String, Id>>,
    own: HashMap<String, Id>,
    component: Id,
    instance: Option<Id>,
}
impl Chain {
    fn sources(&self, key: &str) -> Vec<Id> {
        self.before.iter().filter_map(|k| k.get(key).copied()).collect()
    }
}

impl Keeper {
    /// The coded component or the instance of one that decides about a layer.
    pub(crate) fn coded(&self, d: &Doc, id: Id) -> Option<Id> {
        self.code.run?;
        if !self.links.any_coded() {
            return None;
        }
        match crate::tree::instance_of(d, id) {
            Some(i) => component_of(d, i).is_some_and(|c| is_coded(d, c)).then_some(i),
            None => coded_around(d, id),
        }
    }

    /// Hands `f` the code of a component, with all it can ask for.
    fn ask<T>(&mut self, d: &Doc, component: Id, given: &[(Property, String)], f: impl FnOnce(&Doc, &Asked) -> T) -> Option<T> {
        let code = code_of(d, component)?;
        let names = self.code.names.take().unwrap_or_else(|| {
            let mut out = HashMap::new();
            for c in self.links.components(d) {
                for n in [crate::tree::component_name(d, c), d.layer_name(c)] {
                    out.entry(n).or_insert(c);
                }
            }
            out
        });
        let uses = props::member(d, component, USES);
        let known = |n: &str| uses.as_ref()?.get(n)?.as_str().and_then(|i| d.by_kalka_id(i)).filter(|c| is_component(d, *c));
        let find = |n: &str| known(n).or_else(|| names.get(n).copied()).and_then(|c| crate::tree::default_variant(d, crate::tree::set_of(d, c).unwrap_or(c)));
        let icons = match props::member(d, component, ICONS) {
            Some(Value::Object(m)) => m,
            _ => Members::new(),
        };
        let out = f(d, &Asked { code: &code, given, find: &find, icons });
        self.code.names = Some(names);
        Some(out)
    }
    /// Has the code of a component say what someone changed on its layers.
    fn take(&mut self, d: &mut Doc, c: Id) {
        let Some(run) = self.code.run else { return };
        // The document is written while the code is asked: what the code can name is looked up before.
        let Some(code) = code_of(d, c) else { return };
        let uses = props::member(d, c, USES);
        let mut names = HashMap::new();
        for k in self.links.components(d) {
            let Some(to) = crate::tree::default_variant(d, crate::tree::set_of(d, k).unwrap_or(k)) else { continue };
            for n in [crate::tree::component_name(d, k), d.layer_name(k)] {
                names.entry(n).or_insert(to);
            }
        }
        for (n, i) in uses.iter().filter_map(Value::as_object).flatten() {
            if let Some(to) = i.as_str().and_then(|i| d.by_kalka_id(i)).filter(|k| is_component(d, *k)) {
                names.insert(n.clone(), to);
            }
        }
        let icons = match props::member(d, c, ICONS) {
            Some(Value::Object(m)) => m,
            _ => Members::new(),
        };
        let taken = (run.take)(d, c, &Asked { code: &code, given: &[], find: &|n| names.get(n).copied(), icons });
        // The looks were tried on the layers, and are as they were.
        for id in d.walk(c).collect::<Vec<_>>() {
            self.wrote(d, id, name::STYLE)
        }
        let Some(t) = taken else { return };
        for (id, p) in t.said {
            let mut m = props::read(d, id);
            if let Some(Value::Object(all)) = m.get_mut(ASSIGNED) {
                all.remove(&p);
                if all.is_empty() {
                    m.remove(ASSIGNED);
                }
            }
            d.set_attr(id, name::KALKA_PROPS, &props::text(m));
            self.wrote(d, id, name::KALKA_PROPS)
        }
        for id in t.looks {
            let me = kalka_id(d, id).to_string();
            let mut list = overrides::overrides(d, id);
            list.retain(|o| o.node != me);
            crate::keeper::put_list(d, id, &list);
            self.wrote(d, id, name::KALKA_PROPS)
        }
        // Its copies come from the same place as before, whatever that is called now.
        let me = kalka_id(d, c).to_string();
        let mut moved: Vec<(Id, Option<String>, String)> = vec![];
        for (id, key) in t.keys.into_iter().filter(|k| k.0 != c) {
            let was = crate::tree::word(d, id, KEY).map(|k| k.into_owned());
            if was.as_ref() == Some(&key) {
                continue;
            }
            let link = was.map(|k| format!("{me}/{k}"));
            let mut todo = self.links.copies(d, kalka_id(d, id));
            todo.extend(link.iter().flat_map(|l| self.links.copies(d, l)));
            let mut seen = HashSet::new();
            while let Some(k) = todo.pop().filter(|_| seen.len() < 100_000) {
                if seen.insert(k) {
                    let of = crate::tree::link(d, k).filter(|l| link.as_deref() == Some(&**l)).map(|_| format!("{me}/{key}"));
                    todo.extend(self.links.copies(d, kalka_id(d, k)));
                    moved.push((k, of, key.clone()))
                }
            }
            moved.push((id, None, key))
        }
        for (id, of, key) in moved {
            props::set(d, id, [(KEY, Some(Value::from(key)))]);
            if let Some(of) = of {
                props::set(d, id, [(SHOWS, Some(Value::from(of)))])
            }
            self.wrote(d, id, name::KALKA_PROPS);
            self.links.read(d, id)
        }
        self.links.read_all(d, c);
        put_code(d, c, Some(&t.code), &t.all, &t.uses, t.icons);
        self.wrote(d, c, name::KALKA_PROPS);
        self.code.forget()
    }

    fn sketch(&mut self, d: &Doc, component: Id, top: Id) -> Option<Arc<Sketch>> {
        let draw = self.code.run?.draw;
        let given: Vec<(Property, String)> = if top == component { vec![] } else { property::defined(d, component).into_iter().filter_map(|p| Some((property::given_to(d, top, &p)?, p))).map(|(v, p)| (p, v)).collect() };
        let key = (component, given.iter().map(|(p, v)| (p.id.clone(), v.clone())).collect::<Vec<_>>());
        if let Some(s) = self.code.drawn.get(&key) {
            return s.clone();
        }
        let made = self.ask(d, component, &given, |d, a| draw(d, a).ok()).flatten().map(Arc::new);
        self.code.drawn.insert(key, made.clone());
        made
    }

    /// Draws a coded component, or an instance of one, as its code says now.
    pub(crate) fn draw(&mut self, d: &mut Doc, top: Id) {
        let component = if is_component(d, top) { Some(top) } else { component_of(d, top) };
        let Some(component) = component.filter(|c| d.page_of(top).is_some() && is_coded(d, *c)) else { return };
        // Code that fails with these values leaves what was there.
        if !self.room() {
            return;
        }
        if top == component && self.code.touched.remove(&top) && !self.code.recoded.contains(&top) {
            self.take(d, top)
        }
        if let Some(s) = self.sketch(d, component, top) {
            let mut before = vec![];
            let mut at = top;
            for _ in 0..crate::tree::DEEP {
                if at == component {
                    break;
                }
                let Some(to) = linked(d, at) else { break };
                before.push(keyed(d, to));
                at = to
            }
            before.reverse();
            let chain = Chain { before, own: keyed(d, top), component, instance: (top != component).then_some(top) };
            self.lay(d, &s, top, &chain)
        }
        for c in self.links.copies(d, kalka_id(d, top)) {
            if is_instance(d, c) {
                self.push(Todo::Draw(c))
            }
        }
    }

    /// Writes an attribute that code decides: its copies are drawn, they do not take it.
    fn quiet(&mut self, d: &mut Doc, id: Id, n: Name, value: Option<&str>) -> bool {
        if d.node(id).attr(n) == value {
            return false;
        }
        match value {
            Some(v) => d.set_attr(id, n, v),
            None => d.remove_attr(id, n),
        }
        self.wrote(d, id, n);
        true
    }

    fn lay(&mut self, d: &mut Doc, s: &Sketch, id: Id, chain: &Chain) {
        let root = s.key.is_empty();
        let sources = chain.sources(&s.key);
        if d.node(id).tag() != s.tag && s.of.is_none() {
            d.set_tag(id, &s.tag)
        }
        // What each of those it copies changed, and what it changed itself.
        let theirs: Vec<(Id, Vec<String>)> = sources.iter().map(|x| (*x, self.kept(d, *x))).collect();
        let mine: Vec<String> = if chain.instance.is_some() { self.kept_in(d, id, root) } else { vec![] };
        let has = |l: &[String], f: &str| l.iter().any(|k| k == f);
        let has_css = |l: &[String], p: &str| !l.is_empty() && fields::of_css(p).iter().all(|f| has(l, f));
        let says = |n: Name| s.attrs.iter().find(|a| a.0 == n).map(|a| a.1.as_str());

        // Its style.
        let mut css = says(name::STYLE).unwrap_or("").to_string();
        for (x, k) in &theirs {
            css = fields::merge(&css, d.attr(*x, name::STYLE), |p| has_css(k, p) && !(root && fields::is_place(p)))
        }
        let of = s.of.filter(|_| !has(&mine, SHOWS));
        if s.of.is_some() {
            // An instance looks as its component, but for what the code says of it.
            css = fields::merge(&css, d.attr(id, name::STYLE), |p| has_css(&mine, p));
            let said: Vec<String> = kalka_doc::decls(says(name::STYLE).unwrap_or("")).map(|x| x.0.to_string()).collect();
            let base = linked(d, id).map(|c| d.attr(c, name::STYLE)).unwrap_or("");
            css = fields::merge(base, &css, |p| fields::is_place(p) || said.iter().any(|x| x == p) || has_css(&mine, p))
        } else {
            css = fields::merge(&css, d.attr(id, name::STYLE), |p| root && fields::is_place(p) || has_css(&mine, p))
        }
        self.quiet(d, id, name::STYLE, (!css.is_empty()).then_some(&css));

        // Its other attributes.
        let mut names: Vec<Name> = s.attrs.iter().map(|a| a.0).chain(d.node(id).attrs().iter().map(|a| a.name)).collect();
        names.extend(theirs.iter().flat_map(|(x, k)| d.node(*x).attrs().iter().map(|a| a.name).filter(|n| has(k, &fields::of_attr(*n))).collect::<Vec<_>>()));
        names.sort_unstable();
        names.dedup();
        for n in names {
            let own = matches!(n, name::KALKA_ID | name::KALKA_PROPS | name::STYLE) || (root || s.of.is_some()) && n == name::KALKA_TYPE || root && matches!(n, name::KALKA_NAME | name::HIDDEN | name::KALKA_LOCKED);
            // Without a name of its own in the code, an instance has its component's.
            if own || has(&mine, &fields::of_attr(n)) || s.of.is_some() && says(n).is_none() && n != name::HIDDEN {
                continue;
            }
            let to = match theirs.iter().rev().find(|(_, k)| has(k, &fields::of_attr(n))) {
                Some((x, _)) => d.node(*x).attr(n).map(String::from),
                None => says(n).map(String::from),
            };
            self.quiet(d, id, n, to.as_deref());
        }
        self.lay_fields(d, s, id, chain, &sources, &theirs, &mine);
        if of.is_some() {
            return;
        }

        // What it holds.
        let is_said = s.fields.get(REFERENCES).is_some_and(|r| r.to_string().contains(Drives::Text.word()));
        match &s.holds {
            Holds::Words(w) => {
                let edited = |l: &[String]| !is_said && has(l, TEXT);
                if edited(&mine) {
                    return;
                }
                let w = theirs.iter().rev().find(|(_, k)| edited(k)).map(|(x, _)| d.text_of(*x)).unwrap_or(w.clone());
                let one = d.children(id).count() == 1;
                if !one && !w.is_empty() || d.text_of(id) != w {
                    for x in set_words(d, id, &w) {
                        self.did(x)
                    }
                }
            }
            Holds::Drawing(svg) => {
                let Some(new) = d.read_layers(svg).into_iter().next() else { return };
                let inner = |d: &Doc, id: Id| d.children(id).map(|k| d.outer_html(k)).collect::<String>();
                if inner(d, new) != inner(d, id) {
                    for k in d.children(id).collect::<Vec<_>>() {
                        d.remove(k);
                        self.did(k)
                    }
                    for k in d.children(new).collect::<Vec<_>>() {
                        d.loosen(k);
                        d.insert(k, id, NONE);
                        self.did(k)
                    }
                }
                d.scrap(new)
            }
            Holds::Layers(kids) => {
                if s.fields.contains_key(REFERENCES) {
                    // A slot: the nearest that filled it, or what the component has there.
                    if chain.instance.is_some() && !slot::is_filled(d, id) {
                        let from = sources.iter().rev().find(|x| slot::is_filled(d, **x)).or(sources.first()).copied();
                        if let Some(x) = from {
                            self.inside(d, x, id, true)
                        }
                    }
                    return;
                }
                self.lay_kids(d, kids, id, chain)
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn lay_fields(&mut self, d: &mut Doc, s: &Sketch, id: Id, chain: &Chain, sources: &[Id], theirs: &[(Id, Vec<String>)], mine: &[String]) {
        let was = props::read(d, id);
        let kept = |f: &str| mine.iter().any(|k| k == f);
        let root = s.key.is_empty();
        // What the code around an instance gives it is not this code's.
        let drawn: &[&str] = if root { &[REFERENCES, "style"] } else { &[REFERENCES, "style", GIVEN, SAYS] };
        let mut to: Members = was.iter().filter(|(k, _)| kept(k) || *k == SHOWS || *k == KEY || fields::is_ours(k) && !drawn.contains(&k.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect();
        for (k, v) in s.fields.iter().filter(|(k, _)| !kept(k)) {
            to.insert(k.clone(), v.clone());
        }
        for (x, k) in theirs {
            for (f, v) in props::read(d, *x).into_iter().filter(|(f, _)| k.contains(f) && !fields::is_ours(f) && !kept(f)) {
                to.insert(f, v);
            }
        }
        // Its own code says how it looks with its values.
        let mut again = s.of.is_some_and(|c| is_coded(d, c));
        if !root {
            to.insert(KEY.into(), s.key.clone().into());
            let near = sources.last().copied();
            if let Some(c) = s.of {
                let c = kalka_id(d, c).to_string();
                // The same instance in what this copies was changed there, perhaps.
                let near = near.filter(|n| is_instance(d, *n) && component_of(d, *n).is_some_and(|x| kalka_id(d, x) == c));
                if !kept(SHOWS) {
                    let from = near.map_or(c, |n| kalka_id(d, n).to_string());
                    again |= was.get(SHOWS).and_then(Value::as_str) != Some(&from);
                    to.insert(SHOWS.into(), from.into());
                }
                let mut given: Members = s.given.iter().map(|(k, v)| (k.clone(), v.clone().into())).collect();
                if let Some(Value::Object(old)) = was.get(GIVEN) {
                    // What the code no longer gives goes back to what the component says.
                    let all = s.of.map(|c| property::properties(d, c)).unwrap_or_default();
                    for p in all.iter().filter(|p| old.contains_key(&p.id)) {
                        given.entry(p.id.clone()).or_insert_with(|| p.default.clone().into());
                    }
                }
                again |= was.get(GIVEN).and_then(Value::as_object).map_or(!given.is_empty(), |o| *o != given);
                if !given.is_empty() {
                    to.insert(GIVEN.into(), Value::Object(given));
                }
                let mut says: Vec<String> = s.attrs.iter().filter(|a| a.0 == name::STYLE).flat_map(|a| kalka_doc::decls(&a.1).filter(|p| !fields::is_place(p.0)).flat_map(|p| fields::of_css(p.0)).map(|f| f.into_owned()).collect::<Vec<_>>()).collect();
                says.sort();
                says.dedup();
                if !says.is_empty() {
                    to.insert(SAYS.into(), says.into());
                }
            } else if chain.instance.is_some() {
                let from = near.map_or_else(|| format!("{}/{}", kalka_id(d, chain.component), s.key), |n| kalka_id(d, n).to_string());
                to.insert(SHOWS.into(), from.into());
            } else {
                to.remove(SHOWS);
            }
        }
        if to != was {
            let text = props::text(to.clone());
            self.quiet(d, id, name::KALKA_PROPS, (!to.is_empty()).then_some(&text));
            self.links.read(d, id)
        }
        if again {
            self.push(Todo::Whole(id))
        }
    }

    fn lay_kids(&mut self, d: &mut Doc, kids: &[Sketch], id: Id, chain: &Chain) {
        let old: Vec<Id> = d.children(id).collect();
        let mut want = vec![];
        for s in kids {
            // One whose place now has something else is made anew.
            let had = chain.own.get(&s.key).copied().filter(|k| is_instance(d, *k) == s.of.is_some() && (d.node(*k).tag() == "svg") == (s.tag == "svg"));
            let k = match had {
                Some(k) => k,
                None => {
                    let k = match s.of {
                        Some(c) => {
                            // A component does not end up inside itself.
                            if c == chain.component || d.up(id).any(|u| u == c || is_instance(d, u) && component_of(d, u) == Some(c)) || !self.room() {
                                continue;
                            }
                            let near = chain.sources(&s.key).pop().filter(|n| is_instance(d, *n) && component_of(d, *n) == Some(c));
                            let Some(k) = (match near {
                                Some(n) => Some(self.new_copy_of(d, n)),
                                None => crate::instance::make_instance(d, c),
                            }) else { continue };
                            self.links.read_all(d, k);
                            k
                        }
                        None => {
                            let k = d.create(&s.tag);
                            let own = d.fresh_id();
                            self.quiet(d, k, name::KALKA_ID, Some(&own));
                            k
                        }
                    };
                    self.count(d.walk(k).count());
                    k
                }
            };
            want.push((s, k))
        }
        let wanted: HashSet<Id> = want.iter().map(|w| w.1).collect();
        for k in old {
            // What someone put there by hand is not the code's to take away.
            let ours = !d.is_layer(k) || crate::tree::word(d, k, KEY).is_some() || link(d, k).is_some();
            if !wanted.contains(&k) && ours {
                d.remove(k);
                self.did(k)
            }
        }
        let mut at = d.children(id).next();
        for (_, k) in &want {
            if at == Some(*k) {
                at = d.next(*k);
                continue;
            }
            if d.parent(*k).is_none() { d.insert(*k, id, at.unwrap_or(NONE)) } else { let _ = d.move_to(*k, id, at.unwrap_or(NONE)); }
            self.did(*k)
        }
        for (s, k) in want {
            self.lay(d, s, k, chain)
        }
    }
}
