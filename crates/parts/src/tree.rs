// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What layers are to components, read from the document.
use crate::fields::{SHOWS, STANDS_FOR};
use crate::overrides::overrides;
use crate::property::{self, PropertyKind};
use crate::slot;
use kalka_doc::{Doc, Id, name};
use kalka_style::props;
use serde_json::Value;

/// How far instances of instances are followed: a file could say they go round.
/// Where a component keeps what one should know to use it.
pub(crate) const NOTE: &str = "symbolDescription";
pub(crate) const DEEP: usize = 32;

/// `component`, `instance`, `component-set`, or another type a layer has; `""` for none.
pub fn type_of(d: &Doc, id: Id) -> &str {
    d.attr(id, name::KALKA_TYPE)
}
pub fn is_component(d: &Doc, id: Id) -> bool {
    type_of(d, id) == "component"
}
pub fn is_instance(d: &Doc, id: Id) -> bool {
    type_of(d, id) == "instance"
}
pub fn is_set(d: &Doc, id: Id) -> bool {
    type_of(d, id) == "component-set"
}

pub(crate) fn kalka_id(d: &Doc, id: Id) -> &str {
    d.attr(id, name::KALKA_ID)
}
/// A string among a layer's props, without reading them all when it can be told at a glance.
pub(crate) fn word<'a>(d: &'a Doc, id: Id, key: &str) -> Option<std::borrow::Cow<'a, str>> {
    let s = d.attr(id, name::KALKA_PROPS);
    // `{"componentId":"x"}` is all that most copies say.
    if let Some(v) = s.strip_prefix("{\"").and_then(|s| s.strip_prefix(key)).and_then(|s| s.strip_prefix("\":\"")).and_then(|s| s.split_once('"')).filter(|p| !p.0.contains('\\')) {
        return Some(v.0.into());
    }
    match props::member(d, id, key)? {
        Value::String(s) => Some(s.into()),
        _ => None,
    }
}
/// The id of the layer this one copies.
pub(crate) fn link(d: &Doc, id: Id) -> Option<std::borrow::Cow<'_, str>> {
    word(d, id, SHOWS)
}
pub(crate) fn linked(d: &Doc, id: Id) -> Option<Id> {
    d.by_kalka_id(&link(d, id)?)
}

/// The nearest instance that decides about a layer, itself included: none for what an instance holds
/// of its own in a slot.
pub fn instance_of(d: &Doc, id: Id) -> Option<Id> {
    let mut at = id;
    while !is_instance(d, at) {
        at = d.parent(at)?;
        if slot::is_filled(d, at) {
            return None;
        }
    }
    Some(at)
}
/// The instance a layer is in, itself left out.
pub(crate) fn instance_around(d: &Doc, id: Id) -> Option<Id> {
    let p = d.parent(id)?;
    if slot::is_filled(d, p) { None } else { instance_of(d, p) }
}
/// How many instances a layer is in, one in another, itself included.
pub fn instances_around(d: &Doc, id: Id) -> usize {
    d.up(id).filter(|i| is_instance(d, *i)).count()
}
/// Whether layers may not come and go in a layer: an instance shows what its component holds, but for
/// its slots, and code says what is in a component that it draws.
pub fn is_closed(d: &Doc, id: Id) -> bool {
    match instance_of(d, id) {
        Some(_) => slot::around(d, id).is_none(),
        None => slot::slot_of(d, id).is_none() && crate::code::coded_around(d, id).is_some(),
    }
}

/// The component an instance shows in the end, through those it copies. Not there when it was deleted.
pub fn component_of(d: &Doc, instance: Id) -> Option<Id> {
    let mut at = instance;
    for _ in 0..DEEP {
        at = linked(d, at)?;
        if is_component(d, at) {
            return Some(at);
        }
    }
    None
}
/// The component a layer is in, itself included.
pub fn component_around(d: &Doc, id: Id) -> Option<Id> {
    d.up(id).find(|i| is_component(d, *i))
}

fn on_pages(d: &Doc) -> impl Iterator<Item = Id> + '_ {
    d.pages().iter().flat_map(|p| d.walk(p.body))
}
/// Every component of the document, page after page. It reads all layers: [`crate::Links`] knows them.
pub fn components(d: &Doc) -> Vec<Id> {
    on_pages(d).filter(|i| is_component(d, *i)).collect()
}
/// The instances that copy a component directly. It reads all layers too.
pub fn instances(d: &Doc, component: Id) -> Vec<Id> {
    let id = kalka_id(d, component);
    on_pages(d).filter(|i| is_instance(d, *i) && link(d, *i).is_some_and(|l| l == id)).collect()
}
/// The components one can use, a set standing for its variants, but for those a library brought.
pub fn own_components(d: &Doc) -> Vec<Id> {
    on_pages(d).filter(|i| matches!(type_of(d, *i), "component" | "component-set") && set_of(d, *i).is_none() && !is_borrowed(d, *i)).collect()
}
/// Whether a library brought the component in, and decides what it is.
pub fn is_borrowed(d: &Doc, id: Id) -> bool {
    props::member(d, id, "librarySource").is_some_and(|v| v.get("readOnly") == Some(&Value::Bool(true)))
}

/// The set a component is a variant of.
pub fn set_of(d: &Doc, component: Id) -> Option<Id> {
    d.parent(component).filter(|p| is_set(d, *p))
}
/// The variants of a set, in its order.
pub fn variants(d: &Doc, set: Id) -> Vec<Id> {
    d.layers(set).filter(|k| is_component(d, *k)).collect()
}
/// The component one gets from a tile: a set's variant with the default values, else its first.
pub fn default_variant(d: &Doc, id: Id) -> Option<Id> {
    if is_component(d, id) {
        return Some(id);
    }
    let asked: Vec<_> = property::defined(d, id).into_iter().filter(|p| p.kind == PropertyKind::Variant).collect();
    let all = variants(d, id);
    let is_default = |k: &Id| {
        let its = crate::variant::variant_values(d, *k);
        asked.iter().all(|p| its.get(&p.name) == Some(&p.default))
    };
    all.iter().copied().find(is_default).or(all.first().copied())
}
/// What a component is called: a variant goes by its set's name.
pub fn component_name(d: &Doc, component: Id) -> String {
    d.layer_name(set_of(d, component).unwrap_or(component))
}

/// The instances a layer holds, not those inside them.
pub fn nested_instances(d: &Doc, id: Id) -> Vec<Id> {
    let mut out = vec![];
    let mut todo: Vec<Id> = d.layers(id).collect();
    todo.reverse();
    while let Some(k) = todo.pop() {
        if is_instance(d, k) {
            out.push(k)
        } else {
            let n = todo.len();
            todo.extend(d.layers(k));
            todo[n..].reverse()
        }
    }
    out
}

/// Whether showing `inside` shows `component`, however deep: put in it, it would never end.
pub(crate) fn uses(d: &Doc, inside: Id, component: Id) -> bool {
    let mut seen = std::collections::HashSet::new();
    let mut todo = vec![inside];
    while let Some(top) = todo.pop() {
        for k in d.walk(top) {
            if k == component {
                return true;
            }
            if is_instance(d, k)
                && let Some(c) = component_of(d, k)
                && seen.insert(c)
            {
                todo.push(c)
            }
        }
    }
    false
}

/// Whether a layer may go in another: not in itself, not in an instance but for its slots, and not
/// where a component would end up inside itself.
pub fn fits(d: &Doc, id: Id, parent: Id) -> bool {
    parent != id && !d.is_inside(parent, id) && !is_closed(d, parent) && d.up(parent).all(|p| !is_component(d, p) || !uses(d, id, p))
}

/// The id of the layer of the component a copy stands for, whatever it shows instead.
pub(crate) fn stands_for<'a>(d: &'a Doc, copy: Id) -> Option<std::borrow::Cow<'a, str>> {
    let own = link(d, copy)?;
    if is_instance(d, copy) {
        let id = kalka_id(d, copy);
        let mut at = instance_around(d, copy);
        while let Some(i) = at {
            if d.attr(i, name::KALKA_PROPS).contains(STANDS_FOR)
                && let Some(Value::String(s)) = overrides(d, i).into_iter().find(|o| o.node == id && o.field == STANDS_FOR).map(|o| o.value)
            {
                return Some(s.into());
            }
            at = instance_around(d, i)
        }
    }
    Some(own)
}
/// The layer a copy stands for in the component of the instance around it.
pub fn source_of(d: &Doc, copy: Id) -> Option<Id> {
    d.by_kalka_id(&stands_for(d, copy)?)
}

/// The names that lead from an instance to a layer in it, as its component calls them.
pub(crate) fn path_in(d: &Doc, id: Id, instance: Id) -> Option<Vec<String>> {
    let mut out: Vec<String> = d.up(id).take_while(|i| *i != instance).map(|i| name_in_component(d, i)).collect();
    out.reverse();
    d.up(id).any(|i| i == instance).then_some(out)
}
fn name_in_component(d: &Doc, id: Id) -> String {
    d.layer_name(linked(d, id).unwrap_or(id))
}
pub(crate) fn at_path(d: &Doc, instance: Id, path: &[String]) -> Option<Id> {
    path.iter().try_fold(instance, |at, n| d.layers(at).find(|k| name_in_component(d, *k) == *n))
}

/// The nearest layer with an id at a node or above it: what the pieces of a drawing or the words of a
/// text belong to.
pub(crate) fn holder(d: &Doc, id: Id) -> Option<Id> {
    d.up(id).find(|i| d.is_layer(*i) && d.has_attr(*i, name::KALKA_ID))
}
/// Whether a node is a layer that instances copy one by one.
pub(crate) fn has_id(d: &Doc, id: Id) -> bool {
    d.is_layer(id) && !kalka_id(d, id).is_empty()
}

/// What one should know to use a component.
pub fn note(d: &Doc, component: Id) -> String {
    word(d, component, NOTE).unwrap_or_default().into_owned()
}
pub fn set_note(d: &mut Doc, component: Id, text: &str) {
    let to = text.trim();
    if to != note(d, component) {
        crate::step(d, "Describe component", |d| props::set(d, component, [(NOTE, (!to.is_empty()).then(|| to.into()))]))
    }
}
