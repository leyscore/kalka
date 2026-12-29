// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Instances. A file has no layers for one: it names a component and says what it changes, by the ids
//! that lead there, a step each time another instance is entered. The layers written are the
//! component's, changed on the way. What an outer instance says wins over an inner one, and what Figma
//! measured wins over all, field by field.
use crate::kiwi::{Guid, Key, Val, key};
use crate::paint::{kind, opacity, shows};
use crate::css::Color;
use crate::record::{Fields, Fig, Slot};
use serde_json::{Value, json};
use std::rc::Rc;

/// Values for a layer inside an instance. `level` is the instance that asks, 0 the outermost.
#[derive(Clone)]
struct Claim {
    path: Rc<[Guid]>,
    /// How many of its steps are behind.
    done: usize,
    slots: Rc<[Slot]>,
    level: usize,
}
impl Claim {
    fn rest(&self) -> &[Guid] {
        &self.path[self.done..]
    }
}

/// Claims, those that win last, and where to find those that begin at a layer.
#[derive(Default)]
struct Claims {
    list: Vec<Claim>,
    by_layer: Vec<(Guid, u32)>,
}
impl Claims {
    fn ready(&mut self) {
        self.by_layer = self.list.iter().enumerate().map(|(i, c)| (c.rest()[0], i as u32)).collect();
        self.by_layer.sort_unstable()
    }
    /// Those for a layer or what is in it, by its id or the other name it answers to.
    fn of(&self, id: Guid, other: Guid) -> impl Iterator<Item = &Claim> {
        let of = |id: Guid| {
            let from = self.by_layer.partition_point(|x| x.0 < id);
            let n = self.by_layer[from..].partition_point(|x| x.0 == id);
            &self.by_layer[from..from + n]
        };
        let mut all: Vec<u32> = of(id).iter().map(|x| x.1).collect();
        if other.is() && other != id {
            all.extend(of(other).iter().map(|x| x.1));
            all.sort_unstable()
        }
        all.into_iter().map(|i| &self.list[i as usize])
    }
    /// Takes in those around that go through an instance, a step further.
    fn pass(&mut self, around: &Claims, id: Guid, other: Guid) {
        self.list.extend(around.of(id, other).filter(|c| c.rest().len() > 1).map(|c| Claim { done: c.done + 1, ..c.clone() }))
    }
}

/// A value given to a component's property: a `ComponentPropValue`, or the data of a variable.
#[derive(Clone, Copy)]
struct Given<'a> {
    of: Guid,
    value: Val<'a>,
    level: usize,
}

/// The instances around the layer being written; empty outside of any.
#[derive(Default)]
pub struct Scope<'a> {
    claims: Claims,
    /// Figma's own sizes and outlines for the layers of an instance.
    measured: Claims,
    given: Vec<Given<'a>>,
    /// The records of the instances around, outermost first.
    pub path: Vec<Guid>,
    /// Their components, to find one that shows itself.
    trail: Vec<Guid>,
}

/// What an instance changes of a layer, as Kalka notes it.
pub struct Changed {
    pub level: usize,
    pub field: &'static str,
    pub value: Value,
}

/// What an instance never takes from its component: where the component itself stands, and what it offers.
const OWN: [Key; 20] = [
    key::r#type,
    key::guid,
    key::phase,
    key::parentIndex,
    key::transform,
    key::stackPositioning,
    key::stackChildPrimaryGrow,
    key::stackChildAlignSelf,
    key::horizontalConstraint,
    key::verticalConstraint,
    key::componentPropDefs,
    key::componentPropRefs,
    key::overrideKey,
    key::symbolData,
    key::gridRowAnchor,
    key::gridColumnAnchor,
    key::gridRowSpan,
    key::gridColumnSpan,
    key::variantPropSpecs,
    key::locked,
];

impl Fields<'_> {
    /// The component an instance shows.
    pub fn component(self) -> Guid {
        let swap = self.get(key::overriddenSymbolID).guid();
        if swap.is() { swap } else { self.get(key::symbolData).get(key::symbolID).guid() }
    }
}

impl<'a> Scope<'a> {
    /// Whether a component is one of those being shown.
    pub fn shows(&self, component: Guid) -> bool {
        self.trail.contains(&component)
    }
    fn given(&self, of: Guid) -> Option<Given<'a>> {
        self.given.iter().rfind(|g| g.of == of).copied()
    }

    /// The scope of an instance's layers. `s` is the instance as it shows, `id` its record's.
    pub fn enter(&self, f: &'a Fig, s: Fields<'a>, id: Guid, component: u32) -> Scope<'a> {
        let level = self.path.len();
        let mut out = Scope { path: self.path.clone(), trail: self.trail.clone(), ..Scope::default() };
        out.path.push(id);
        out.trail.push(f.recs[component as usize].id);
        // What the component offers has a value to begin with. A variant's are its set's.
        let set = f.find(f.recs[component as usize].parent);
        for r in set.into_iter().chain([component]) {
            let first = f.fields(r).get(key::componentPropDefs).items().map(|d| Given { of: d.get(key::id).guid(), value: d.get(key::initialValue), level });
            out.given.extend(first.filter(|g| g.value.is()))
        }
        for a in s.every(key::componentPropAssignments).flat_map(Val::items) {
            let var = a.get(key::varValue);
            let mut value = var.or(|| a.get(key::value));
            // The value of a property of the instance around.
            let from = var.get(key::value).get(key::propRefValue).get(key::defId).guid();
            if from.is() && let Some(g) = self.given(from) {
                value = g.value
            }
            if value.is() {
                out.given.push(Given { of: a.get(key::defID).guid(), value, level })
            }
        }
        out.claims.list = f.claims(s.get(key::symbolData).get(key::symbolOverrides), level);
        out.measured.list = f.claims(s.get(key::derivedSymbolData), level);
        let other = f.other_name(id);
        out.claims.pass(&self.claims, id, other);
        out.measured.pass(&self.measured, id, other);
        out.claims.ready();
        out.measured.ready();
        out
    }

    /// What the instances around make of a layer, and what they change of it.
    pub fn change(&self, f: &'a Fig, id: Guid, base: Fields) -> (Vec<Slot>, Vec<Changed>) {
        let (mut slots, mut out) = (base.slots.to_vec(), vec![]);
        for r in base.get(key::componentPropRefs).items() {
            if r.get(key::isDeleted).yes(false) {
                continue;
            }
            let Some(g) = self.given(r.get(key::defID).guid()) else { continue };
            let new = g.value.get(key::value);
            let (field, value) = match r.get(key::componentPropNodeField).word() {
                "VISIBLE" => (key::visible, g.value.get(key::boolValue).or(|| new.get(key::boolValue))),
                "TEXT_DATA" => (key::textData, g.value.get(key::textValue).or(|| new.get(key::textDataValue))),
                "OVERRIDDEN_SYMBOL_ID" => (key::overriddenSymbolID, g.value.get(key::guidValue).or(|| new.get(key::symbolIdValue).get(key::guid))),
                _ => continue,
            };
            if let Some(s) = f.slot(field, value) {
                slots.push(s);
                f.note(&[s], field, g.level, &mut out)
            }
        }
        let other = base.get(key::overrideKey).guid();
        for c in self.claims.of(id, other).filter(|c| c.rest().len() == 1) {
            slots.extend_from_slice(&c.slots);
            for field in [key::textData, key::visible, key::fillPaints, key::overriddenSymbolID] {
                f.note(&c.slots, field, c.level, &mut out)
            }
        }
        for c in self.measured.of(id, other).filter(|c| c.rest().len() == 1) {
            slots.extend_from_slice(&c.slots)
        }
        (slots, out)
    }
}

impl Fig {
    pub fn fields_of<'a>(&'a self, slots: &'a [Slot]) -> Fields<'a> {
        Fields { f: self, slots }
    }
    /// The other name a layer answers to, kept when it is copied or published.
    fn other_name(&self, id: Guid) -> Guid {
        self.find(id).map_or(Guid::default(), |r| self.fields(r).get(key::overrideKey).guid())
    }

    /// An instance's own fields over its component's.
    pub fn over_component(&self, component: u32, s: &[Slot]) -> Vec<Slot> {
        let own = OWN.map(|k| self.k.field_of(self.node, k));
        let mut out: Vec<Slot> = self.fields(component).slots.iter().filter(|x| !own.contains(&x.field)).copied().collect();
        out.extend_from_slice(s);
        out
    }

    fn claims(&self, list: Val, level: usize) -> Vec<Claim> {
        let of = |x: Val| {
            let path: Rc<[Guid]> = x.get(key::guidPath).get(key::guids).items().map(Val::guid).collect();
            (!path.is_empty()).then(|| Claim { path, done: 0, slots: self.with_styles(self.slots_of(x)).into(), level })
        };
        list.items().filter_map(of).collect()
    }

    /// A claim may name a shared style and leave out what the style says.
    fn with_styles(&self, mut slots: Vec<Slot>) -> Vec<Slot> {
        const TEXT: [Key; 6] = [key::fontName, key::fontSize, key::lineHeight, key::letterSpacing, key::textDecoration, key::textCase];
        let one = |link, from, to| (link, from, to);
        let all = [
            one(key::styleIdForFill, key::fillPaints, key::fillPaints),
            one(key::styleIdForStrokeFill, key::fillPaints, key::strokePaints),
            one(key::styleIdForEffect, key::effects, key::effects),
        ];
        for (link, from, to) in all.into_iter().chain(TEXT.map(|k| one(key::styleIdForText, k, k))) {
            let s = self.fields_of(&slots);
            if s.get(to).is() {
                continue;
            }
            let Some(style) = Some(s.get(link).get(key::guid).guid()).filter(|g| g.is()).and_then(|g| self.find(g)) else { continue };
            slots.extend(self.slot(to, self.fields(style).get(from)))
        }
        slots
    }

    /// Notes a change the way the official app keeps it, so that editing the component leaves it alone.
    fn note(&self, slots: &[Slot], what: Key, level: usize, out: &mut Vec<Changed>) {
        let v = self.fields_of(slots).get(what);
        if !v.is() {
            return;
        }
        let (field, value) = match what {
            key::textData => ("text", json!(v.get(key::characters).text())),
            key::visible => ("visible", json!(v.yes(true))),
            key::fillPaints => match solid_json(v) {
                Some(x) => ("fills", x),
                None => return,
            },
            _ => ("componentId", json!(v.guid().to_string())),
        };
        match out.iter_mut().find(|c| c.level == level && c.field == field) {
            Some(c) => c.value = value,
            None => out.push(Changed { level, field, value }),
        }
    }
}

/// Solid fills as the official app writes them, none when one is not solid.
fn solid_json(list: Val) -> Option<Value> {
    list.items().map(|p| (kind(p) == "SOLID").then(|| json!({ "type": "SOLID", "color": Color::of(p.get(key::color)).json(), "opacity": opacity(p), "visible": shows(p) }))).collect()
}
