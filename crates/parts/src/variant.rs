// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Sets of variants: components side by side that differ by the values of a few properties. A
//! variant's name spells its values, as in `State=On, Size=Large`.
use crate::property::{self, Property, PropertyKind, defined, put_defined};
use crate::step;
use crate::tree::{instance_of, set_of, variants};
use kalka_doc::{Doc, Id, name};
use kalka_style::props;
use serde_json::Value;
use std::collections::BTreeMap;

pub type Values = BTreeMap<String, String>;
const VALUES: &str = "componentPropertyValues";

/// What a variant is worth for each variant property, by the property's name.
pub fn variant_values(d: &Doc, component: Id) -> Values {
    match props::member(d, component, VALUES) {
        Some(Value::Object(m)) => m.iter().filter_map(|(k, v)| Some((k.clone(), property::plain(v)?))).collect(),
        _ => Values::new(),
    }
}

/// The variant like a component but for one property. When none is exactly that, the one with this
/// value that has the most in common.
pub fn variant_like(d: &Doc, component: Id, name: &str, value: &str) -> Option<Id> {
    let now = variant_values(d, component);
    if now.get(name).is_some_and(|v| v == value) {
        return Some(component);
    }
    let mut best: Option<(usize, Id)> = None;
    for k in variants(d, set_of(d, component)?) {
        let its = variant_values(d, k);
        if its.get(name).is_none_or(|v| v != value) {
            continue;
        }
        let same = now.iter().filter(|(n, v)| *n != name && its.get(*n) == Some(v)).count();
        if best.is_none_or(|b| same > b.0) {
            best = Some((same, k))
        }
    }
    best.map(|b| b.1)
}

/// What came of a change to the values of variants.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Revalued {
    Yes,
    No,
    /// Two variants would have been alike.
    Clash,
}

/// What a set defines and what each of its variants is worth. Read it, change it, save it: one step.
pub struct Set {
    pub props: Vec<Property>,
    pub variants: Vec<(Id, Values)>,
    was: Vec<Property>,
}

impl Set {
    pub fn of(d: &Doc, set: Id) -> Set {
        let props = defined(d, set);
        Set { was: props.clone(), props, variants: variants(d, set).into_iter().map(|k| (k, variant_values(d, k))).collect() }
    }
    pub fn save(&self, d: &mut Doc, set: Id, label: &str) {
        step(d, label, |d| {
            if self.props != self.was {
                put_defined(d, set, &self.props)
            }
            for (k, v) in &self.variants {
                if *v != variant_values(d, *k) {
                    let m: props::Members = v.iter().map(|(k, v)| (k.clone(), v.clone().into())).collect();
                    props::set(d, *k, [(VALUES, (!m.is_empty()).then_some(Value::Object(m)))])
                }
                let name = self.name_of(v);
                // A variant of a set without variant properties keeps its name.
                if !name.is_empty() && d.attr(*k, name::KALKA_NAME) != name {
                    d.set_attr(*k, name::KALKA_NAME, &name)
                }
            }
        })
    }
    fn name_of(&self, v: &Values) -> String {
        let one = |p: &Property| format!("{}={}", p.name, v.get(&p.name).map_or("", |s| s));
        self.props.iter().filter(|p| p.kind == PropertyKind::Variant).map(one).collect::<Vec<_>>().join(", ")
    }
    fn at(&self, id: &str) -> Option<usize> {
        self.props.iter().position(|p| p.id == id && p.kind == PropertyKind::Variant)
    }

    /// The values a property offers: those of its list, then those only a variant has.
    pub fn values(&self, id: &str) -> Vec<String> {
        let Some(p) = self.at(id).map(|i| &self.props[i]) else { return vec![] };
        let mut out = p.options.clone();
        for v in self.variants.iter().filter_map(|v| v.1.get(&p.name)) {
            if !v.is_empty() && !out.contains(v) {
                out.push(v.clone())
            }
        }
        out
    }
    /// Its default stays when it is among them.
    fn offer(&mut self, id: &str, values: Vec<String>) {
        if let Some(i) = self.at(id) {
            let p = &mut self.props[i];
            if !values.contains(&p.default) {
                p.default = values.first().cloned().unwrap_or_default()
            }
            p.options = values
        }
    }
    pub(crate) fn rename(&mut self, id: &str, name: &str) {
        let Some(i) = self.at(id) else { return };
        let was = std::mem::replace(&mut self.props[i].name, name.into());
        for (_, v) in &mut self.variants {
            let its = v.remove(&was).unwrap_or_default();
            v.insert(name.into(), its);
        }
    }

    /// Adds a variant property under a free name, that every variant has as `Default`. Gives its id.
    pub fn add_property(&mut self, d: &mut Doc) -> String {
        let name = (1..).map(|n| format!("Property {n}")).find(|n| self.props.iter().all(|p| p.name != *n)).unwrap_or_default();
        let mut p = Property::new(d, PropertyKind::Variant, &name, "Default");
        p.options = vec!["Default".into()];
        let id = p.id.clone();
        self.props.push(p);
        for (_, v) in &mut self.variants {
            v.insert(name.clone(), "Default".into());
        }
        id
    }
    /// Offers a value no variant has yet.
    pub fn add_value(&mut self, id: &str, typed: &str) -> bool {
        let (value, mut all) = (typed.trim(), self.values(id));
        if value.is_empty() || self.at(id).is_none() || all.iter().any(|v| v == value) {
            return false;
        }
        all.push(value.into());
        self.offer(id, all);
        true
    }
    pub fn rename_value(&mut self, id: &str, from: &str, typed: &str) -> bool {
        let (to, mut all) = (typed.trim(), self.values(id));
        let (Some(p), Some(i)) = (self.at(id), all.iter().position(|v| v == from)) else { return false };
        if to.is_empty() || all.iter().any(|v| v == to) {
            return false;
        }
        all[i] = to.into();
        if self.props[p].default == from {
            self.props[p].default = to.into()
        }
        self.replace(p, from, to);
        self.offer(id, all);
        true
    }
    fn replace(&mut self, p: usize, from: &str, to: &str) {
        for (_, v) in &mut self.variants {
            if let Some(v) = v.get_mut(&self.props[p].name).filter(|v| *v == from) {
                *v = to.into()
            }
        }
    }
    /// Puts a property's values in another order; the first is its default.
    pub fn move_value(&mut self, id: &str, from: usize, to: usize) -> bool {
        let mut all = self.values(id);
        let Some(p) = self.at(id).filter(|_| from < all.len() && to < all.len() && from != to) else { return false };
        let v = all.remove(from);
        all.insert(to, v);
        self.props[p].default = all[0].clone();
        self.offer(id, all);
        true
    }
    /// Removes a value. The variants that have it take `heir`; without one, or when two variants would
    /// then be alike, nothing changes.
    pub fn remove_value(&mut self, id: &str, value: &str, heir: Option<&str>) -> Revalued {
        let mut all = self.values(id);
        let Some(p) = self.at(id).filter(|_| all.len() > 1 && all.iter().any(|v| v == value)) else { return Revalued::No };
        all.retain(|v| v != value);
        let name = &self.props[p].name;
        if self.variants.iter().any(|v| v.1.get(name).is_some_and(|v| v == value)) {
            let Some(heir) = heir.filter(|h| all.iter().any(|v| v == h)) else { return Revalued::No };
            let before = self.variants.clone();
            self.replace(p, value, heir);
            if self.alike().len() > alike(&before).len() {
                self.variants = before;
                return Revalued::Clash;
            }
        }
        self.offer(id, all);
        Revalued::Yes
    }
    /// Changes what one variant is worth, unless another is already so. A value that no variant has any
    /// more leaves the property.
    pub fn set_value(&mut self, variant: Id, id: &str, typed: &str) -> Revalued {
        let value = typed.trim();
        let (Some(p), Some(k)) = (self.at(id), self.variants.iter().position(|v| v.0 == variant)) else { return Revalued::No };
        if value.is_empty() {
            return Revalued::No;
        }
        let name = self.props[p].name.clone();
        let mut all = self.values(id);
        let mut new = self.variants[k].1.clone();
        let was = new.insert(name.clone(), value.into()).unwrap_or_default();
        if was == value {
            return Revalued::Yes;
        }
        if self.variants.iter().any(|v| v.1 == new) {
            return Revalued::Clash;
        }
        self.variants[k].1 = new;
        if !all.iter().any(|v| v == value) {
            all.push(value.into())
        }
        if self.variants.iter().all(|v| v.1.get(&name) != Some(&was)) {
            all.retain(|v| *v != was)
        }
        self.offer(id, all);
        Revalued::Yes
    }
    /// The variants that share all their values, in groups.
    pub fn alike(&self) -> Vec<Vec<Id>> {
        alike(&self.variants)
    }

    /// Has the variant properties be those the variants have values for, keeping the ones there were.
    fn define(&mut self, d: &mut Doc, order: &[String]) {
        let mut old = std::mem::take(&mut self.props);
        let (mut new, rest): (Vec<_>, Vec<_>) = (vec![], old.extract_if(.., |p| p.kind != PropertyKind::Variant).collect());
        for name in order {
            let mut p = match old.iter().position(|p| p.name == *name) {
                Some(i) => old.remove(i),
                None => Property::new(d, PropertyKind::Variant, name, ""),
            };
            p.options.clear();
            for v in self.variants.iter().filter_map(|v| v.1.get(name)) {
                if !p.options.contains(v) {
                    p.options.push(v.clone())
                }
            }
            p.default = p.options.first().cloned().unwrap_or_default();
            new.push(p)
        }
        new.extend(rest);
        self.props = new
    }
}

fn alike(all: &[(Id, Values)]) -> Vec<Vec<Id>> {
    let mut by: BTreeMap<&Values, Vec<Id>> = BTreeMap::new();
    for (k, v) in all {
        by.entry(v).or_default().push(*k)
    }
    by.into_values().filter(|g| g.len() > 1).collect()
}

/// Makes a layer that holds components their set of variants. Their names say the properties:
/// `State=On, Size=Large`, or `Button/Primary/Large`, or anything else for a single one.
pub fn combine(d: &mut Doc, set: Id) -> bool {
    let all = variants(d, set);
    if all.len() < 2 || instance_of(d, set).is_some() || !d.is_layer(set) {
        return false;
    }
    let names: Vec<String> = all.iter().map(|c| d.layer_name(*c)).collect();
    let title = names[0].split('/').next().unwrap_or("").trim().to_string();
    let spelled = names.iter().all(|n| n.split(',').all(|p| p.contains('=')));
    let parted = !spelled && names.iter().all(|n| n.split_once('/').is_some_and(|p| p.0.trim() == title));
    let mut order: Vec<String> = vec![];
    let mut given = vec![];
    for n in &names {
        let pairs: Vec<(String, String)> = if spelled {
            n.split(',').filter_map(|p| p.split_once('=')).map(|(k, v)| (k.trim().into(), v.trim().into())).collect()
        } else if parted {
            n.split('/').skip(1).enumerate().map(|(i, v)| (format!("Property {}", i + 1), v.trim().into())).collect()
        } else {
            vec![("Property 1".into(), n.clone())]
        };
        for (k, _) in &pairs {
            if !order.contains(k) {
                order.push(k.clone())
            }
        }
        given.push(pairs.into_iter().collect::<Values>())
    }
    // Two variants never answer to the same values: the later one gets a number.
    for i in 0..given.len() {
        let key = order[0].clone();
        let first = given[i].get(&key).cloned().unwrap_or_default();
        let mut n = 2;
        while given[..i].contains(&given[i]) {
            given[i].insert(key.clone(), format!("{first} {n}"));
            n += 1
        }
    }
    step(d, "Combine as variants", |d| {
        d.set_attr(set, name::KALKA_TYPE, "component-set");
        if !spelled {
            d.set_attr(set, name::KALKA_NAME, if parted { &title } else { &names[0] })
        }
        let mut s = Set::of(d, set);
        s.variants = all.into_iter().zip(given).collect();
        s.define(d, &order);
        s.save(d, set, "Combine as variants")
    });
    true
}

/// Makes a layer that holds one component the set of its variants: it takes the component's name and
/// properties, and the component is worth `Property 1=Default`.
pub fn start_set(d: &mut Doc, set: Id, component: Id) {
    step(d, "Add variant", |d| {
        let name = d.layer_name(component);
        let title = name.split('/').next().unwrap_or("").trim();
        d.set_attr(set, name::KALKA_NAME, if title.is_empty() { "Component Set" } else { title });
        d.set_attr(set, name::KALKA_TYPE, "component-set");
        let had = defined(d, component);
        put_defined(d, component, &[]);
        let mut s = Set::of(d, set);
        s.add_property(d);
        s.props.extend(had);
        s.save(d, set, "Add variant");
        crate::control::hand_over(d, component, set)
    })
}

/// Gives a copy of a variant a value of its own, `Variant2` or the next that is free, for the first
/// property of its set.
pub fn name_new_variant(d: &mut Doc, set: Id, copy: Id) {
    let mut s = Set::of(d, set);
    let Some(p) = s.props.iter().find(|p| p.kind == PropertyKind::Variant).map(|p| p.id.clone()) else { return };
    let all = s.values(&p);
    let free = (2..).map(|n| format!("Variant{n}")).find(|n| !all.contains(n)).unwrap_or_default();
    s.set_value(copy, &p, &free);
    s.save(d, set, "Add variant")
}
