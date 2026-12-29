// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Slots: frames of a component that its instances may fill with layers of their own. The frame names a
//! property of the component, and an instance that gives this property a value, whatever it is, owns
//! what its copy of the frame holds: those layers follow nothing any more.
use crate::instance::{insert_instance, pass_down, release};
use crate::keeper::put_list;
use crate::property::{self, ASSIGNED, Drives, Property, PropertyKind};
use crate::tree::{component_around, component_of, instance_of, is_instance, kalka_id, set_of, type_of};
use kalka_doc::{Doc, Id, NONE, name};
use kalka_style::props;
use serde_json::{Value, json};

/// The property a frame is the slot of.
pub fn slot_of(d: &Doc, id: Id) -> Option<String> {
    if !d.attr(id, name::KALKA_PROPS).contains(Drives::Slot.word()) {
        return None;
    }
    property::driven_by(d, id, Drives::Slot)
}
/// Whether another frame of the component is the same slot already.
pub(crate) fn is_double(d: &Doc, frame: Id) -> bool {
    let (Some(p), Some(c)) = (slot_of(d, frame), component_around(d, frame)) else { return false };
    property::driven(d, c, &p).iter().any(|x| x.0 != frame)
}
/// The nearest instance above a layer, whoever owns what is between.
fn instance_above(d: &Doc, id: Id) -> Option<Id> {
    d.up(id).skip(1).find(|i| is_instance(d, *i))
}

/// Whether what a slot holds is the instance's own.
pub fn is_filled(d: &Doc, frame: Id) -> bool {
    let Some(p) = slot_of(d, frame) else { return false };
    instance_above(d, frame).is_some_and(|i| props::member(d, i, ASSIGNED).is_some_and(|v| v.get(&p).is_some()))
}

/// The slot of an instance that a layer is, or is in before any other instance.
pub(crate) fn around(d: &Doc, id: Id) -> Option<Id> {
    let frame = d.up(id).take_while(|i| !is_instance(d, *i)).find(|i| slot_of(d, *i).is_some())?;
    instance_above(d, frame).map(|_| frame)
}

/// The slots of an instance or of a component, each with its property, but for those of instances in it.
pub fn slots_in(d: &Doc, id: Id) -> Vec<(Id, String)> {
    let mut out = vec![];
    let mut todo: Vec<Id> = d.layers(id).collect();
    todo.reverse();
    while let Some(k) = todo.pop() {
        if let Some(p) = slot_of(d, k) {
            out.push((k, p))
        }
        // A slot may be in another, as long as that one shows what the component has there.
        if !is_instance(d, k) && !is_filled(d, k) {
            let n = todo.len();
            todo.extend(d.layers(k));
            todo[n..].reverse()
        }
    }
    out
}

pub(crate) fn assign(d: &mut Doc, instance: Id, property: &str, value: Option<Value>) {
    let mut given = match props::member(d, instance, ASSIGNED) {
        Some(Value::Object(m)) => m,
        _ => Default::default(),
    };
    match value {
        Some(v) => given.insert(property.into(), v),
        None => given.remove(property),
    };
    props::set(d, instance, [(ASSIGNED, (!given.is_empty()).then_some(Value::Object(given)))])
}

/// Makes what the slot around a place holds the instance's own: a layer came or went there. Gives the
/// instances in it, which copy something else from now on.
pub(crate) fn claim(d: &mut Doc, place: Id) -> Vec<Id> {
    let Some(frame) = around(d, place).filter(|f| !is_filled(d, *f)) else { return vec![] };
    let (Some(instance), Some(p)) = (instance_above(d, frame), slot_of(d, frame)) else { return vec![] };
    // What the instance changed of an instance in the slot goes with that one. The rest shows already.
    let left = pass_down(d, instance, frame);
    put_list(d, instance, &left);
    for k in d.layers(frame).collect::<Vec<_>>() {
        release(d, k)
    }
    assign(d, instance, &p, Some(json!("")));
    crate::tree::nested_instances(d, frame)
}

/// Takes everything out of a slot, and leaves it empty.
pub fn clear_slot(d: &mut Doc, frame: Id) -> bool {
    if around(d, frame) != Some(frame) {
        return false;
    }
    crate::step(d, "Delete slot contents", |d| {
        let _ = claim(d, frame);
        empty(d, frame)
    });
    true
}
pub(crate) fn empty(d: &mut Doc, frame: Id) {
    for k in d.children(frame).collect::<Vec<_>>() {
        d.remove(k)
    }
}

/// Has a slot show what the component has there again.
pub fn reset_slot(d: &mut Doc, frame: Id) -> bool {
    if around(d, frame) != Some(frame) || !is_filled(d, frame) {
        return false;
    }
    crate::step(d, "Reset slot", |d| give_back(d, frame));
    true
}
/// Leaves a slot to the component, which fills it when the step ends.
pub(crate) fn give_back(d: &mut Doc, frame: Id) {
    let (Some(i), Some(p)) = (instance_above(d, frame), slot_of(d, frame)) else { return };
    empty(d, frame);
    // While the slot is still the instance's: later, it would be made so again.
    d.follow();
    assign(d, i, &p, None)
}

/// Puts an instance of a component last in a slot.
pub fn fill_slot(d: &mut Doc, frame: Id, component: Id) -> Option<Id> {
    if around(d, frame) != Some(frame) {
        return None;
    }
    crate::step(d, "Add instance", |d| insert_instance(d, component, frame, NONE))
}

/// The component of an instance, or its set, that defines a property.
pub(crate) fn definer(d: &Doc, instance: Id, property: &str) -> Option<(Id, Property)> {
    let c = component_of(d, instance)?;
    [Some(c), set_of(d, c)].into_iter().flatten().find_map(|o| Some((o, property::defined(d, o).into_iter().find(|p| p.id == property)?)))
}

/// Whether a frame of a component can become a slot.
pub fn can_be_slot(d: &Doc, id: Id) -> bool {
    d.is_layer(id)
        && matches!(type_of(d, id), "" | "frame")
        && !d.is_text_layer(id)
        && !kalka_doc::is_void(d.node(id).tag())
        && d.node(id).tag() != "svg"
        && instance_of(d, id).is_none()
        && slot_of(d, id).is_none()
        && component_around(d, id).is_some_and(|c| c != id)
}

/// Makes a frame of a component a slot, under a new property that takes its name. Gives the property.
pub fn make_slot(d: &mut Doc, id: Id) -> Option<String> {
    let c = component_around(d, id).filter(|_| can_be_slot(d, id))?;
    let owner = set_of(d, c).unwrap_or(c);
    let stem = d.layer_name(id);
    let stem = if stem.trim().is_empty() { "Slot" } else { stem.trim() };
    let name = property::free_name(d, owner, stem);
    Some(crate::step(d, "Create slot", |d| {
        let p = property::add_property(d, owner, PropertyKind::Slot, &name, "");
        set_slot_rules(d, owner, &p, &SlotRules::default());
        property::drive(d, id, Drives::Slot, Some(&p));
        p
    }))
}

/// What a slot takes.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct SlotRules {
    /// How many layers; 0 where nothing limits it.
    pub least: u32,
    pub most: u32,
    /// The components it offers first, by their ids.
    pub preferred: Vec<String>,
    pub preferred_only: bool,
}
const SETTINGS: &str = "slotSettings";
const PREFERRED: &str = "preferredValues";

pub fn slot_rules(p: &Property) -> SlotRules {
    let s = p.rest.get(SETTINGS);
    let n = |k: &str| s.and_then(|s| s.get(k)).and_then(Value::as_u64).unwrap_or(0) as u32;
    SlotRules {
        least: n("minChildren"),
        most: n("maxChildren"),
        preferred: p.rest.get(PREFERRED).and_then(Value::as_array).into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect(),
        preferred_only: s.and_then(|s| s.get("allowPreferredValuesOnly")) == Some(&Value::Bool(true)),
    }
}
pub fn set_slot_rules(d: &mut Doc, owner: Id, property: &str, r: &SlotRules) {
    let mut all = property::defined(d, owner);
    let Some(p) = all.iter_mut().find(|p| p.id == property) else { return };
    let mut s = match p.rest.remove(SETTINGS) {
        Some(Value::Object(m)) => m,
        _ => Default::default(),
    };
    for k in ["displayEmptyByDefault", "stretchChildOnInsert"] {
        s.entry(k).or_insert(json!(false));
    }
    s.insert("allowPreferredValuesOnly".into(), json!(r.preferred_only));
    for (k, n) in [("minChildren", r.least), ("maxChildren", r.most)] {
        if n > 0 { s.insert(k.into(), json!(n)) } else { s.remove(k) };
    }
    p.rest.insert(SETTINGS.into(), Value::Object(s));
    p.rest.insert(PREFERRED.into(), json!(r.preferred));
    crate::step(d, "Edit slot", |d| property::put_defined(d, owner, &all))
}

/// The layers a slot refuses: when it only takes the components it prefers, all but their instances.
pub fn refused_in(d: &Doc, frame: Id) -> Vec<Id> {
    let rules = slot_of(d, frame).and_then(|p| definer(d, instance_above(d, frame)?, &p)).map(|p| slot_rules(&p.1));
    let Some(rules) = rules.filter(|r| r.preferred_only) else { return vec![] };
    let liked = |k: &Id| is_instance(d, *k) && component_of(d, *k).is_some_and(|c| rules.preferred.iter().any(|p| p == kalka_id(d, c)));
    d.layers(frame).filter(|k| !liked(k)).collect()
}

/// The layers a filled slot holds, with what leads to it: put back in the slot of the same name when an
/// instance shows another component.
pub(crate) struct Parked {
    path: Vec<String>,
    name: String,
    layers: Vec<Id>,
}

pub(crate) fn park(d: &mut Doc, instance: Id) -> Vec<Parked> {
    let mut out = vec![];
    let held: Vec<Id> = d.walk(instance).filter(|i| is_instance(d, *i) && (*i == instance || crate::tree::instance_around(d, *i).is_some())).collect();
    for i in held {
        for (frame, p) in slots_in(d, i) {
            if !is_filled(d, frame) {
                continue;
            }
            let name = definer(d, i, &p).map(|p| p.1.name);
            if let (Some(name), Some(path)) = (name, crate::tree::path_in(d, i, instance)) {
                out.push(Parked { path, name, layers: d.children(frame).collect() })
            }
        }
    }
    out
}
/// Those that fit no slot are gone.
pub(crate) fn unpark(d: &mut Doc, instance: Id, all: Vec<Parked>) {
    for p in all {
        let Some(owner) = crate::tree::at_path(d, instance, &p.path).filter(|o| is_instance(d, *o)) else { continue };
        let slot = slots_in(d, owner).into_iter().find(|s| definer(d, owner, &s.1).is_some_and(|x| x.1.name == p.name));
        let Some((frame, property)) = slot.filter(|s| !is_filled(d, s.0)) else { continue };
        assign(d, owner, &property, Some(json!("")));
        empty(d, frame);
        for k in p.layers {
            // They still sit in the frame that went.
            if d.page_of(k).is_none() {
                if d.parent(k).is_some() {
                    d.remove(k)
                }
                d.insert(k, frame, NONE)
            }
        }
    }
}
