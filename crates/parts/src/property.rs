// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Component properties: what an instance lets one set without looking inside it. A component, or the
//! set its variants are in, defines them. Layers of the component say which property drives their
//! words, whether they show, or which component they show; an instance gives the values.
use crate::instance::{can_show, swap};
use crate::slot;
use crate::step;
use crate::tree::{component_around, component_of, instance_around, instance_of, is_component, is_instance, is_set, kalka_id, linked, nested_instances, set_of, source_of, variants};
use crate::variant;
use kalka_doc::{Doc, Id, name};
use kalka_style::props::{self, Members};
use serde_json::{Value, json};

pub(crate) const DEFINED: &str = "componentPropertyDefinitions";
pub(crate) const REFERENCES: &str = "componentPropertyReferences";
pub(crate) const ASSIGNED: &str = "componentPropertyAssignments";
const EXPOSED: &str = "isExposedInstance";

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum PropertyKind {
    Text,
    Boolean,
    Swap,
    Variant,
    Slot,
    Number,
    Color,
    /// One of a few words.
    Choice,
    /// One this app keeps without using it.
    Other(String),
}
impl PropertyKind {
    fn word(&self) -> &str {
        match self {
            PropertyKind::Text => "TEXT",
            PropertyKind::Boolean => "BOOLEAN",
            PropertyKind::Swap => "INSTANCE_SWAP",
            PropertyKind::Variant => "VARIANT",
            PropertyKind::Slot => "SLOT",
            PropertyKind::Number => "NUMBER",
            PropertyKind::Color => "COLOR",
            PropertyKind::Choice => "CHOICE",
            PropertyKind::Other(s) => s,
        }
    }
    fn of(s: &str) -> PropertyKind {
        let known = [PropertyKind::Text, PropertyKind::Boolean, PropertyKind::Swap, PropertyKind::Variant, PropertyKind::Slot, PropertyKind::Number, PropertyKind::Color, PropertyKind::Choice];
        known.into_iter().find(|k| k.word() == s).unwrap_or_else(|| PropertyKind::Other(s.into()))
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Property {
    pub id: String,
    pub kind: PropertyKind,
    pub name: String,
    /// Words, `true` or `false`, or the id of a component.
    pub default: String,
    /// The values a variant property offers.
    pub options: Vec<String>,
    /// All that the file says of it.
    pub(crate) rest: Members,
}
impl Property {
    pub(crate) fn new(d: &mut Doc, kind: PropertyKind, name: &str, default: &str) -> Property {
        Property { id: fresh_property(d), kind, name: name.into(), default: default.into(), options: vec![], rest: Members::new() }
    }
    /// The components a swap property offers first, by their ids.
    pub fn preferred(&self) -> Vec<String> {
        self.rest.get("preferredValues").and_then(Value::as_array).into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect()
    }
}

/// What of a layer a property decides.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Drives {
    Text,
    Visible,
    Swap,
    /// What the layer holds: it is a slot.
    Slot,
}
impl Drives {
    pub(crate) fn word(self) -> &'static str {
        match self {
            Drives::Text => "TEXT",
            Drives::Visible => "VISIBLE",
            Drives::Swap => "INSTANCE_SWAP",
            Drives::Slot => "SLOT_CONTENT",
        }
    }
    fn of(s: &str) -> Option<Drives> {
        [Drives::Text, Drives::Visible, Drives::Swap, Drives::Slot].into_iter().find(|d| d.word() == s)
    }
    fn kind(self) -> PropertyKind {
        match self {
            Drives::Text => PropertyKind::Text,
            Drives::Visible => PropertyKind::Boolean,
            Drives::Swap => PropertyKind::Swap,
            Drives::Slot => PropertyKind::Slot,
        }
    }
}

/// A value as words: files hold `"true"`, and some hold `true`.
pub(crate) fn plain(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        Value::Bool(_) | Value::Number(_) => Some(v.to_string()),
        _ => None,
    }
}

/// The properties a component or a set defines itself.
pub fn defined(d: &Doc, id: Id) -> Vec<Property> {
    let Some(Value::Array(all)) = props::member(d, id, DEFINED) else { return vec![] };
    let one = |v: Value| {
        let Value::Object(rest) = v else { return None };
        let word = |k: &str| rest.get(k).and_then(plain).unwrap_or_default();
        let options = rest.get("variantOptions").and_then(Value::as_array).into_iter().flatten().filter_map(plain).collect();
        Some(Property { id: word("id"), kind: PropertyKind::of(&word("type")), name: word("name"), default: word("defaultValue"), options, rest })
    };
    all.into_iter().filter_map(one).collect()
}

pub(crate) fn put_defined(d: &mut Doc, id: Id, all: &[Property]) {
    let one = |p: &Property| {
        let mut m = p.rest.clone();
        for (k, v) in [("id", &*p.id), ("type", p.kind.word()), ("name", &p.name), ("defaultValue", &p.default)] {
            if m.get(k).and_then(plain).as_deref() != Some(v) {
                m.insert(k.into(), v.into());
            }
        }
        if matches!(p.kind, PropertyKind::Variant | PropertyKind::Choice) {
            m.insert("variantOptions".into(), json!(p.options));
        }
        Value::Object(m)
    };
    props::set(d, id, [(DEFINED, (!all.is_empty()).then(|| all.iter().map(one).collect::<Vec<_>>().into()))])
}

/// The properties one may set on an instance of a component: its set's first, then its own.
pub fn properties(d: &Doc, component: Id) -> Vec<Property> {
    let mut out = set_of(d, component).map_or(vec![], |s| defined(d, s));
    out.extend(defined(d, component));
    out
}
/// Where a component's properties are defined: in its set, when it is a variant.
fn owner_of(d: &Doc, component: Id) -> Id {
    set_of(d, component).unwrap_or(component)
}

fn fresh_property(d: &mut Doc) -> String {
    use std::hash::{BuildHasher, RandomState};
    loop {
        let id = format!("prop:{:08x}", RandomState::new().hash_one(d.len()) as u32);
        if (0..d.len() as Id).all(|i| !d.attr(i, name::KALKA_PROPS).contains(&id)) {
            return id;
        }
    }
}

/// Defines a property. Gives its id.
pub fn add_property(d: &mut Doc, owner: Id, kind: PropertyKind, name: &str, default: &str) -> String {
    let p = Property::new(d, kind, name, default);
    let id = p.id.clone();
    let mut all = defined(d, owner);
    all.push(p);
    step(d, "Add property", |d| put_defined(d, owner, &all));
    id
}

/// Whether instances would show another property under this name beside this one.
fn is_taken(d: &Doc, owner: Id, id: &str, name: &str) -> bool {
    let mut all = properties(d, owner);
    if is_set(d, owner) {
        for k in variants(d, owner) {
            all.extend(defined(d, k))
        }
    }
    all.iter().any(|p| p.id != id && p.name == name)
}
/// `stem`, or the first of `stem 2`, `stem 3` that no property has.
pub fn free_name(d: &Doc, owner: Id, stem: &str) -> String {
    if !is_taken(d, owner, "", stem) {
        return stem.into();
    }
    (2..).map(|n| format!("{stem} {n}")).find(|n| !is_taken(d, owner, "", n)).unwrap_or_default()
}

/// Renames a property of any kind; the variants of a set keep their values under the new name.
pub fn rename_property(d: &mut Doc, owner: Id, id: &str, typed: &str) -> bool {
    let name = typed.trim();
    let mut all = defined(d, owner);
    let Some(p) = all.iter_mut().find(|p| p.id == id) else { return false };
    if name.is_empty() || is_taken(d, owner, id, name) {
        return false;
    }
    if p.kind == PropertyKind::Variant {
        let mut s = variant::Set::of(d, owner);
        s.rename(id, name);
        s.save(d, owner, "Rename property")
    } else if p.name != name {
        p.name = name.into();
        step(d, "Rename property", |d| put_defined(d, owner, &all))
    }
    true
}

/// Gives a property the place `to` in the list; the names of variants follow.
pub fn move_property(d: &mut Doc, owner: Id, id: &str, to: usize) {
    let mut s = variant::Set::of(d, owner);
    let Some(i) = s.props.iter().position(|p| p.id == id).filter(|i| *i != to && to < s.props.len()) else { return };
    let p = s.props.remove(i);
    s.props.insert(to, p);
    s.save(d, owner, "Reorder properties")
}

/// Deletes a property, with the links to it and the values given to it.
pub fn drop_property(d: &mut Doc, owner: Id, id: &str) {
    let mut s = variant::Set::of(d, owner);
    let Some(i) = s.props.iter().position(|p| p.id == id) else { return };
    let p = s.props.remove(i);
    step(d, "Delete property", |d| {
        if p.kind == PropertyKind::Variant {
            for (_, v) in &mut s.variants {
                v.remove(&p.name);
            }
        }
        // Everywhere: a component of the set may hold instances of another.
        let named: Vec<Id> = (0..d.len() as Id).filter(|i| d.attr(*i, name::KALKA_PROPS).contains(id) && d.page_of(*i).is_some()).collect();
        for &n in &named {
            for (frame, p) in slot::slots_in(d, n) {
                if p == id && slot::is_filled(d, frame) {
                    slot::give_back(d, frame)
                }
            }
        }
        for n in named {
            if props::member(d, n, ASSIGNED).is_some_and(|v| v.get(id).is_some()) {
                slot::assign(d, n, id, None)
            }
            if instance_around(d, n).is_none() {
                for (what, of) in references(d, n) {
                    if of == id {
                        refer(d, n, what, None)
                    }
                }
            }
        }
        s.save(d, owner, "Delete property")
    })
}

// ---- which layers a property drives

/// The properties that drive a layer, each with what of it.
pub(crate) fn references(d: &Doc, id: Id) -> Vec<(Drives, String)> {
    let Some(Value::Array(all)) = props::member(d, id, REFERENCES) else { return vec![] };
    all.iter().filter_map(|r| Some((Drives::of(r.get("field")?.as_str()?)?, r.get("propertyId")?.as_str()?.to_string()))).collect()
}
pub fn driven_by(d: &Doc, id: Id, what: Drives) -> Option<String> {
    references(d, id).into_iter().find(|r| r.0 == what).map(|r| r.1)
}
/// The layers of a component, or of a set's variants, that a property drives. What is in an instance
/// follows the instance's own component.
pub fn driven(d: &Doc, owner: Id, property: &str) -> Vec<(Id, Drives)> {
    let mut out = vec![];
    let mut todo: Vec<Id> = d.layers(owner).collect();
    todo.reverse();
    while let Some(k) = todo.pop() {
        out.extend(references(d, k).into_iter().filter(|r| r.1 == property).map(|r| (k, r.0)));
        if !is_instance(d, k) {
            let n = todo.len();
            todo.extend(d.layers(k));
            todo[n..].reverse()
        }
    }
    out
}

fn refer(d: &mut Doc, id: Id, what: Drives, property: Option<&str>) {
    let mut all = match props::member(d, id, REFERENCES) {
        Some(Value::Array(all)) => all,
        _ => vec![],
    };
    all.retain(|r| r.get("field").and_then(Value::as_str) != Some(what.word()));
    if let Some(p) = property {
        all.push(json!({ "field": what.word(), "propertyId": p }))
    }
    props::set(d, id, [(REFERENCES, (!all.is_empty()).then_some(Value::Array(all)))])
}
/// Has a property decide something of a layer, which shows its default from then on. `None` lets the
/// layer go.
pub fn drive(d: &mut Doc, id: Id, what: Drives, property: Option<&str>) {
    let label = if property.is_some() { "Link component property" } else { "Detach component property" };
    step(d, label, |d| {
        refer(d, id, what, property);
        let known = component_around(d, id).map_or(vec![], |c| properties(d, c));
        if let Some(p) = known.iter().find(|p| Some(&*p.id) == property) {
            show(d, id, what, &p.default)
        }
    })
}

/// What a layer shows now of what a property may decide.
pub(crate) fn shown(d: &Doc, id: Id, what: Drives) -> String {
    match what {
        Drives::Text => d.text_of(id),
        Drives::Visible => (!d.has_attr(id, name::HIDDEN)).to_string(),
        Drives::Swap => component_of(d, id).map_or(String::new(), |c| kalka_id(d, c).into()),
        Drives::Slot => String::new(),
    }
}
fn show(d: &mut Doc, id: Id, what: Drives, value: &str) {
    if shown(d, id, what) == value {
        return;
    }
    match what {
        Drives::Text => drop(crate::keeper::set_words(d, id, value)),
        Drives::Visible if value == "false" => d.set_attr(id, name::HIDDEN, ""),
        Drives::Visible => d.remove_attr(id, name::HIDDEN),
        Drives::Swap => {
            if let Some(c) = d.by_kalka_id(value) {
                swap(d, id, c);
            }
        }
        Drives::Slot => {}
    }
}

/// Defines a property from what a layer of a component is now, and has it drive that layer.
pub fn expose(d: &mut Doc, id: Id, what: Drives, name: &str) -> Option<String> {
    let owner = owner_of(d, component_around(d, id).filter(|c| *c != id && instance_around(d, id).is_none())?);
    if what == Drives::Swap && !is_instance(d, id) {
        return None;
    }
    let now = shown(d, id, what);
    Some(step(d, "Add property", |d| {
        let p = add_property(d, owner, what.kind(), name, &now);
        drive(d, id, what, Some(&p));
        p
    }))
}

/// What a property is worth until an instance says otherwise; the layers it drives show it.
pub fn set_default(d: &mut Doc, owner: Id, id: &str, value: &str) -> bool {
    let mut all = defined(d, owner);
    let Some(p) = all.iter_mut().find(|p| p.id == id) else { return false };
    let on = driven(d, owner, id);
    if p.kind == PropertyKind::Swap {
        let Some(c) = d.by_kalka_id(value) else { return false };
        if on.iter().any(|x| !can_show(d, x.0, c)) {
            return false;
        }
    }
    p.default = value.into();
    step(d, "Change property default", |d| {
        put_defined(d, owner, &all);
        for (node, what) in on {
            show(d, node, what, value)
        }
    });
    true
}

// ---- what instances give them

/// What a property is worth for an instance: its own value, that of the instance it copies, or the
/// default.
pub fn value_of(d: &Doc, instance: Id, p: &Property) -> String {
    if p.kind == PropertyKind::Variant {
        return component_of(d, instance).and_then(|c| variant::variant_values(d, c).remove(&p.name)).unwrap_or_else(|| p.default.clone());
    }
    given_to(d, instance, p).unwrap_or_else(|| p.default.clone())
}
/// The value an instance gives a property, or that the code around it or the instance it copies does.
pub fn given_to(d: &Doc, instance: Id, p: &Property) -> Option<String> {
    let mut at = instance;
    for _ in 0..crate::tree::DEEP {
        for k in [ASSIGNED, crate::code::GIVEN] {
            if d.attr(at, name::KALKA_PROPS).contains(k)
                && let Some(v) = props::member(d, at, k).as_ref().and_then(|v| v.get(&p.id)).and_then(plain)
            {
                return Some(v);
            }
        }
        at = linked(d, at).filter(|s| is_instance(d, *s))?
    }
    None
}

/// Gives a property of an instance a value. False when nothing can show it.
pub fn set_property(d: &mut Doc, instance: Id, id: &str, value: &str) -> bool {
    let Some(c) = component_of(d, instance).filter(|_| is_instance(d, instance)) else { return false };
    let Some(p) = properties(d, c).into_iter().find(|p| p.id == id) else { return false };
    match p.kind {
        PropertyKind::Variant => return variant::variant_like(d, c, &p.name, value).is_some_and(|to| to == c || swap(d, instance, to)),
        PropertyKind::Swap if !d.by_kalka_id(value).is_some_and(|to| is_component(d, to)) => return false,
        PropertyKind::Slot | PropertyKind::Other(_) => return false,
        _ => {}
    }
    step(d, "Set property", |d| slot::assign(d, instance, id, Some(value.into())));
    true
}

/// After an edit of a layer in an instance: the property that drives it is worth that now.
pub(crate) fn learn(d: &mut Doc, id: Id, what: Drives) {
    let Some(p) = driven_by(d, id, what) else { return };
    let owner = if is_instance(d, id) { instance_around(d, id) } else { instance_of(d, id) };
    if let Some(i) = owner {
        let now = shown(d, id, what);
        slot::assign(d, i, &p, Some(now.into()))
    }
}

// ---- instances in a component

/// Whether the instances of the component around offer the properties of this nested instance.
pub fn is_exposed(d: &Doc, nested: Id) -> bool {
    let mut at = nested;
    for _ in 0..crate::tree::DEEP {
        if instance_around(d, at).is_none() {
            return props::member(d, at, EXPOSED) == Some(Value::Bool(true));
        }
        match source_of(d, at) {
            Some(s) => at = s,
            None => break,
        }
    }
    false
}
pub fn expose_instance(d: &mut Doc, nested: Id, on: bool) {
    let label = if on { "Expose nested instance" } else { "Hide nested instance" };
    step(d, label, |d| props::set(d, nested, [(EXPOSED, on.then_some(Value::Bool(true)))]))
}
/// Whether a nested instance has anything to offer.
pub fn can_expose(d: &Doc, nested: Id) -> bool {
    component_of(d, nested).is_some_and(|c| !properties(d, c).is_empty() || nested_instances(d, c).iter().any(|k| is_exposed(d, *k)))
}
