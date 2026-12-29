// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components that work as controls: a switch, a slider, tabs. A component, or the set its variants are
//! in, says which kind of control it is and which of its properties play the roles of that kind. It is
//! all there is to keep: the layers follow the properties, and the instances follow the component.
use crate::property::{Drives, Property, PropertyKind, add_property, defined, drive, driven, driven_by, free_name};
use crate::slot::{SlotRules, make_slot, set_slot_rules};
use crate::step;
use crate::tree::{component_of, is_component, is_instance, is_set, set_of, variants};
use crate::variant::Set;
use kalka_doc::{Doc, Id, NONE, name, px_text};
use kalka_style::props::{self, Members};
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// What can play a role.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Takes {
    /// A property that is on or off, or a variant property with a value for each.
    Flag,
    /// A text property.
    Words,
    /// A slot, whose frame is a part of the control.
    Part,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Role {
    pub id: &'static str,
    pub takes: Takes,
    /// Whether the control is of no use without it.
    pub needed: bool,
}
const fn must(id: &'static str, takes: Takes) -> Role {
    Role { id, takes, needed: true }
}
const fn may(id: &'static str, takes: Takes) -> Role {
    Role { id, takes, needed: false }
}
const OFF: Role = may("disabled", Takes::Flag);
const ON: Role = must("value", Takes::Flag);
const TYPED: Role = must("value", Takes::Words);
const ITEMS: Role = must("items", Takes::Part);

/// A kind of control, by the name files know it by.
#[derive(PartialEq, Eq, Debug)]
pub struct Kind {
    pub id: &'static str,
    pub roles: &'static [Role],
    /// Whether it holds a number that goes from one end to another.
    pub counts: bool,
}
const fn kind(id: &'static str, roles: &'static [Role]) -> Kind {
    Kind { id, roles, counts: false }
}
const fn counter(id: &'static str, roles: &'static [Role]) -> Kind {
    Kind { id, roles, counts: true }
}
/// In the order to offer them.
pub static CONTROL_KINDS: [Kind; 15] = [
    kind("button", &[OFF]),
    kind("toggle", &[ON, OFF]),
    kind("switch", &[ON, OFF, may("thumb", Takes::Part)]),
    kind("checkbox", &[ON, OFF, may("indicator", Takes::Part)]),
    kind("radio", &[ON, OFF, may("indicator", Takes::Part)]),
    kind("radioGroup", &[OFF, ITEMS]),
    kind("toggleGroup", &[OFF, ITEMS]),
    kind("textField", &[TYPED, may("filled", Takes::Flag), OFF]),
    kind("textarea", &[TYPED, may("filled", Takes::Flag), OFF]),
    counter("numberField", &[must("text", Takes::Words), OFF, may("increment", Takes::Part), may("decrement", Takes::Part)]),
    counter("slider", &[OFF, must("track", Takes::Part), may("range", Takes::Part), must("thumb", Takes::Part)]),
    counter("progress", &[must("track", Takes::Part), must("indicator", Takes::Part)]),
    kind("tabs", &[must("list", Takes::Part), may("panels", Takes::Part)]),
    kind("collapsible", &[may("open", Takes::Flag), OFF, must("trigger", Takes::Part), must("content", Takes::Part)]),
    kind("accordion", &[OFF, ITEMS]),
];
impl Kind {
    pub fn of(id: &str) -> Option<&'static Kind> {
        CONTROL_KINDS.iter().find(|k| k.id == id)
    }
    pub fn role(&self, id: &str) -> Option<Role> {
        self.roles.iter().find(|r| r.id == id).copied()
    }
}

/// How a control looks while one uses it, and what people call a variant drawn for it.
pub const LOOKS: [(&str, &[&str]); 5] = [
    ("rest", &["default", "rest", "idle", "normal", "enabled"]),
    ("hover", &["hover", "hovered", "hovering"]),
    ("pressed", &["pressed", "pressing", "press", "active", "down"]),
    ("focus", &["focus", "focused", "focus visible", "focus-visible"]),
    ("disabled", &["disabled", "inactive"]),
];
const YES: [&str; 8] = ["on", "true", "yes", "checked", "pressed", "open", "selected", "active"];
const NO: [&str; 8] = ["off", "false", "no", "unchecked", "closed", "default", "unselected", "inactive"];

/// The property that plays a role; of a variant property, its values for on and off as well.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Tie {
    pub property: String,
    pub on: String,
    pub off: String,
}
/// The variant property that says how the control looks, with its value for each of `LOOKS`.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Looks {
    pub property: String,
    pub values: BTreeMap<&'static str, String>,
}
/// The numbers a control goes through, and the one it starts with.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Range {
    pub min: f64,
    pub max: f64,
    pub step: f64,
    pub start: f64,
}
impl Default for Range {
    fn default() -> Range {
        Range { min: 0.0, max: 100.0, step: 1.0, start: 50.0 }
    }
}
impl Range {
    pub fn works(&self) -> bool {
        self.min < self.max && self.step > 0.0
    }
    /// What is not said stays as in `self`.
    fn read(self, v: &Value) -> Range {
        let n = |k: &str, other: f64| v.get(k).and_then(Value::as_f64).unwrap_or(other);
        Range { min: n("min", self.min), max: n("max", self.max), step: n("step", self.step), start: n("default", self.start) }
    }
    fn write(&self) -> Value {
        // Whole numbers without a point, as every other file has them.
        let n = |n: f64| {
            if n.fract() == 0.0 && n.abs() < 1e15 { json!(n as i64) } else { json!(n) }
        };
        json!({ "min": n(self.min), "max": n(self.max), "step": n(self.step), "default": n(self.start) })
    }
}

/// How a component behaves. Read it, change it, save it: one step.
#[derive(Clone, PartialEq, Debug)]
pub struct Control {
    pub kind: &'static Kind,
    pub range: Range,
    pub looks: Option<Looks>,
    ties: BTreeMap<&'static str, Tie>,
}

impl Control {
    /// A field of a page written in HTML: it takes words as a text field does, and nothing says how.
    pub fn of_html(lines: bool) -> Control {
        Control { kind: Kind::of(if lines { "textarea" } else { "textField" }).expect("a known kind"), range: Range::default(), looks: None, ties: BTreeMap::new() }
    }
}

const KEY: &str = "behaviour";
const NOTES: &str = "pluginData";
fn is_note(v: &Value) -> bool {
    v["pluginId"] == "kalka" && v["key"] == KEY
}
/// The member that holds the roles of a sort.
fn list_of(t: Takes) -> &'static str {
    match t {
        Takes::Flag => "booleans",
        Takes::Words => "texts",
        Takes::Part => "parts",
    }
}

/// The layer that says how a component behaves: its set, when it is a variant.
pub fn control_owner(d: &Doc, id: Id) -> Option<Id> {
    if is_set(d, id) { Some(id) } else { is_component(d, id).then(|| set_of(d, id).unwrap_or(id)) }
}
/// How what an instance shows behaves.
pub fn control_shown(d: &Doc, instance: Id) -> Option<Control> {
    if !is_instance(d, instance) {
        return None;
    }
    Control::of(d, control_owner(d, component_of(d, instance)?)?)
}
/// Takes from a component what makes it a control. Its properties and its slots stay.
pub fn remove_control(d: &mut Doc, owner: Id) {
    step(d, "Remove behaviour", |d| keep(d, owner, None))
}

fn kept(d: &Doc, owner: Id) -> Option<String> {
    let Value::Array(all) = props::member(d, owner, NOTES)? else {
        return None;
    };
    Some(all.iter().find(|v| is_note(v))?.get("value")?.as_str()?.to_string())
}
fn keep(d: &mut Doc, owner: Id, text: Option<String>) {
    if kept(d, owner) == text {
        return;
    }
    let mut all = match props::member(d, owner, NOTES) {
        Some(Value::Array(a)) => a,
        _ => vec![],
    };
    all.retain(|v| !is_note(v));
    if let Some(t) = text {
        all.push(json!({ "pluginId": "kalka", "key": KEY, "value": t }))
    }
    props::set(d, owner, [(NOTES, (!all.is_empty()).then_some(Value::Array(all)))])
}
/// What a component said of how it behaves is said by the set it is now in.
pub(crate) fn hand_over(d: &mut Doc, component: Id, set: Id) {
    let said = kept(d, component);
    if said.is_some() {
        keep(d, component, None);
        keep(d, set, said)
    }
}

/// The properties that can play a role in a component, or in the variants of a set, each variant property
/// with the values there are.
pub fn control_properties(d: &Doc, owner: Id) -> Vec<Property> {
    let mut out = defined(d, owner);
    if is_set(d, owner) {
        let set = Set::of(d, owner);
        for p in out.iter_mut().filter(|p| p.kind == PropertyKind::Variant) {
            p.options = set.values(&p.id)
        }
        for v in &set.variants {
            for p in defined(d, v.0) {
                if out.iter().all(|o| o.id != p.id) {
                    out.push(p)
                }
            }
        }
    }
    out
}
impl Takes {
    pub fn fits(self, p: &Property) -> bool {
        match self {
            Takes::Flag => matches!(p.kind, PropertyKind::Boolean | PropertyKind::Variant),
            Takes::Words => p.kind == PropertyKind::Text,
            Takes::Part => p.kind == PropertyKind::Slot,
        }
    }
}

fn called(options: &[String], words: &[&str]) -> Option<String> {
    options.iter().find(|o| words.contains(&o.trim().to_lowercase().as_str())).cloned()
}

impl Control {
    /// One that nothing plays a role in yet.
    pub fn new(kind: &'static Kind) -> Control {
        Control { kind, range: Range::default(), looks: None, ties: BTreeMap::new() }
    }
    /// The one a component or a set has, if it is of a kind known here.
    pub fn of(d: &Doc, owner: Id) -> Option<Control> {
        let said: Value = serde_json::from_str(&kept(d, owner)?).ok()?;
        let word = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        let mut out = Control::new(Kind::of(&word(&said, "kind"))?);
        for r in out.kind.roles {
            let v = &said[list_of(r.takes)][r.id];
            let property = v.as_str().map_or_else(|| word(v, "propertyId"), String::from);
            if !property.is_empty() {
                out.ties.insert(r.id, Tie { property, on: word(v, "on"), off: word(v, "off") });
            }
        }
        out.range = Some(Range::default().read(&said["numbers"]["value"])).filter(Range::works).unwrap_or_default();
        let looks = &said["states"];
        if !word(looks, "propertyId").is_empty() {
            let values = LOOKS.iter().map(|l| (l.0, word(looks, l.0))).filter(|l| !l.1.is_empty()).collect();
            out.looks = Some(Looks { property: word(looks, "propertyId"), values })
        }
        Some(out)
    }
    pub fn save(&self, d: &mut Doc, owner: Id) {
        let mut out = Members::from_iter([("kind".into(), json!(self.kind.id))]);
        for list in ["booleans", "texts", "numbers", "parts"] {
            out.insert(list.into(), json!({}));
        }
        for r in self.kind.roles {
            let Some(t) = self.ties.get(r.id) else {
                continue;
            };
            let mut one = json!({ "propertyId": t.property });
            for (k, v) in [("on", &t.on), ("off", &t.off)] {
                if !v.is_empty() {
                    one[k] = json!(v)
                }
            }
            out[list_of(r.takes)][r.id] = if r.takes == Takes::Part { json!(t.property) } else { one }
        }
        if self.kind.counts {
            out["numbers"]["value"] = self.range.write()
        }
        if let Some(l) = &self.looks {
            let mut one = json!(l.values);
            one["propertyId"] = json!(l.property);
            out.insert("states".into(), one);
        }
        let label = if kept(d, owner).is_some() { "Edit behaviour" } else { "Add behaviour" };
        step(d, label, |d| keep(d, owner, Some(props::text(out))))
    }

    pub fn tied(&self, role: &str) -> Option<&Tie> {
        self.ties.get(role)
    }
    /// Has a property play a role. The values of a variant property are told by what they are called.
    /// False when it cannot.
    pub fn tie(&mut self, role: &str, p: &Property) -> bool {
        let Some(r) = self.kind.role(role).filter(|r| r.takes.fits(p)) else {
            return false;
        };
        let mut t = Tie { property: p.id.clone(), ..Tie::default() };
        if p.kind == PropertyKind::Variant {
            // Of one value that is known, the other is any other.
            let no = called(&p.options, &NO);
            t.on = called(&p.options, &YES).or_else(|| p.options.iter().find(|o| Some(*o) != no.as_ref()).or(p.options.first()).cloned()).unwrap_or_default();
            t.off = no.filter(|o| *o != t.on).or_else(|| p.options.iter().find(|o| **o != t.on).cloned()).unwrap_or_default()
        }
        if r.takes == Takes::Part {
            // A frame is one part of a control.
            self.ties.retain(|_, t| t.property != p.id)
        }
        self.ties.insert(r.id, t);
        true
    }
    pub fn untie(&mut self, role: &str) {
        self.ties.remove(role);
    }
    /// Which values of the variant property that plays a role mean on and off.
    pub fn set_on_off(&mut self, role: &str, on: &str, off: &str) {
        if let Some(t) = self.ties.get_mut(role) {
            (t.on, t.off) = (on.into(), off.into())
        }
    }
    /// Has a variant property say how the control looks; its values are told by what they are called.
    pub fn follow_looks(&mut self, p: &Property) -> bool {
        if p.kind != PropertyKind::Variant {
            return false;
        }
        let values = LOOKS.iter().filter_map(|l| Some((l.0, called(&p.options, l.1)?))).collect();
        self.looks = Some(Looks { property: p.id.clone(), values });
        true
    }

    /// The roles without which it does not work and that nothing plays, or nothing any more; `states` when
    /// the property of its looks is gone.
    pub fn lacks(&self, d: &Doc, owner: Id) -> Vec<&'static str> {
        let all = control_properties(d, owner);
        let has = |id: &str, fits: &dyn Fn(&Property) -> bool| all.iter().any(|p| p.id == id && fits(p));
        let played = |r: &&Role| self.tied(r.id).is_some_and(|t| has(&t.property, &|p| r.takes.fits(p)));
        let mut out: Vec<_> = self.kind.roles.iter().filter(|r| r.needed && !played(r)).map(|r| r.id).collect();
        if self.looks.as_ref().is_some_and(|l| !has(&l.property, &|p| p.kind == PropertyKind::Variant)) {
            out.push("states")
        }
        out
    }
    /// The layers that play a role: the frames of its slot, or the texts that show its words. A set has
    /// some in each variant.
    pub fn layers(&self, d: &Doc, owner: Id, role: &str) -> Vec<Id> {
        let what = match self.kind.role(role).map(|r| r.takes) {
            Some(Takes::Part) => Drives::Slot,
            Some(Takes::Words) => Drives::Text,
            _ => return vec![],
        };
        self.tied(role).map_or(vec![], |t| driven(d, owner, &t.property).into_iter().filter(|x| x.1 == what).map(|x| x.0).collect())
    }

    /// As people and agents write one, with the names of properties. What plays no role any more is left
    /// out.
    pub fn spec(&self, d: &Doc, owner: Id) -> Value {
        let all = control_properties(d, owner);
        let name = |id: &str| all.iter().find(|p| p.id == id).map(|p| json!(p.name));
        let (mut values, mut parts) = (Members::new(), Members::new());
        for r in self.kind.roles {
            let Some((t, n)) = self.tied(r.id).and_then(|t| Some((t, name(&t.property)?))) else {
                continue;
            };
            match r.takes {
                Takes::Part => parts.insert(r.id.into(), n),
                _ if t.on.is_empty() && t.off.is_empty() => values.insert(r.id.into(), n),
                _ => values.insert(r.id.into(), json!({ "property": n, "on": t.on, "off": t.off })),
            };
        }
        let mut out = json!({ "kind": self.kind.id });
        for (k, m) in [("values", values), ("parts", parts)] {
            if !m.is_empty() {
                out[k] = m.into()
            }
        }
        if self.kind.counts {
            out["numbers"] = json!({ "value": self.range.write() })
        }
        if let Some((l, n)) = self.looks.as_ref().and_then(|l| Some((l, name(&l.property)?))) {
            out["states"] = json!(l.values);
            out["states"]["property"] = n
        }
        out
    }
    /// Reads what `spec` writes. A property may stand as its name alone. An error says what there is.
    pub fn read(d: &Doc, owner: Id, spec: &Value) -> Result<Control, String> {
        let kind = spec["kind"].as_str().unwrap_or("");
        let known = || quoted(CONTROL_KINDS.iter().map(|k| k.id));
        let mut out = Control::new(Kind::of(kind).ok_or_else(|| format!("No control is a \"{kind}\". There are {}.", known()))?);
        let all = control_properties(d, owner);
        let find = |role: &str, v: &Value, fits: &dyn Fn(&Property) -> bool| {
            let name = v.as_str().or(v["property"].as_str()).unwrap_or("");
            all.iter().find(|p| fits(p) && p.name == name).ok_or_else(|| {
                let there = quoted(all.iter().filter(|p| fits(p)).map(|p| &*p.name));
                format!("\"{role}\" of a {kind} is \"{name}\", which is no property for it. {}", if there.is_empty() { "The component has none.".into() } else { format!("There are {there}.") })
            })
        };
        for (list, parts) in [("values", false), ("parts", true)] {
            for (id, v) in spec[list].as_object().into_iter().flatten() {
                let roles = || out.kind.roles.iter().filter(|r| (r.takes == Takes::Part) == parts);
                let Some(r) = roles().find(|r| r.id == id).copied() else {
                    return Err(format!("A {kind} has no \"{id}\" among its {list}. It has {}.", quoted(roles().map(|r| r.id))));
                };
                let p = find(id, v, &|p| r.takes.fits(p))?;
                if parts && out.ties.values().any(|t| t.property == p.id) {
                    return Err(format!("The slot \"{}\" is two parts of the {kind}.", p.name));
                }
                out.tie(id, p);
                if p.kind == PropertyKind::Variant && v.is_object() {
                    let t = out.ties[r.id].clone();
                    let [on, off] = [("on", t.on), ("off", t.off)].map(|(k, guess)| v[k].as_str().map_or(guess, String::from));
                    if let Some(no) = [&on, &off].into_iter().find(|o| !o.is_empty() && !p.options.contains(o)) {
                        return Err(format!("\"{}\" is never \"{no}\". It can be {}.", p.name, quoted(p.options.iter().map(|o| &**o))));
                    }
                    out.set_on_off(id, &on, &off)
                }
            }
        }
        if let Some(numbers) = spec["numbers"].as_object().filter(|n| !n.is_empty()) {
            if !out.kind.counts || numbers.keys().any(|k| k != "value") {
                return Err(format!("A {kind} has no such number."));
            }
            out.range = out.range.read(&numbers["value"]);
            if !out.range.works() {
                return Err(format!("A {kind} needs a \"max\" above its \"min\", and a \"step\" above 0."));
            }
        }
        let looks = &spec["states"];
        if !looks.is_null() {
            out.follow_looks(find("states", looks, &|p| p.kind == PropertyKind::Variant)?);
            for (l, _) in LOOKS {
                if let (Some(v), Some(to)) = (looks[l].as_str(), &mut out.looks) {
                    to.values.insert(l, v.into());
                }
            }
        }
        Ok(out)
    }
}
fn quoted<'a>(all: impl Iterator<Item = &'a str>) -> String {
    all.map(|s| format!("\"{s}\"")).collect::<Vec<_>>().join(", ")
}

/// Makes a component or a set behave as `spec` says, with the layers that play its roles: the frame of a
/// part, or the text that shows a value. A set has one of each in every variant. Each role keeps its
/// property, or takes the one its layers follow, or gets a new one.
pub fn build_control(d: &mut Doc, owner: Id, spec: &Value, layers: &[(&str, Id)]) -> Result<(), String> {
    step(d, "Edit behaviour", |d| {
        let was = Control::of(d, owner);
        let kind = Kind::of(spec["kind"].as_str().unwrap_or(""));
        let mut played: Vec<(&str, String)> = vec![];
        for &(role, layer) in layers {
            let Some(what) = kind.and_then(|k| k.role(role)).map(|r| if r.takes == Takes::Part { Drives::Slot } else { Drives::Text }) else {
                continue;
            };
            let now = driven_by(d, layer, what);
            if let Some((_, p)) = played.iter().find(|p| p.0 == role) {
                if now.as_ref() != Some(p) {
                    drive(d, layer, what, Some(p))
                }
                continue;
            }
            let had = was.as_ref().and_then(|w| w.tied(role)).map(|t| t.property.clone());
            let had = had.filter(|h| control_properties(d, owner).iter().any(|p| p.id == *h));
            let p = match had.or(now.clone()) {
                Some(p) => p,
                None if what == Drives::Slot => make_slot(d, layer).ok_or_else(|| format!("The {role} has to be a frame in the component."))?,
                None => {
                    let (name, words) = (free_name(d, owner, &d.layer_name(layer)), d.text_of(layer));
                    let p = add_property(d, owner, PropertyKind::Text, &name, &words);
                    drive(d, layer, what, Some(&p));
                    p
                }
            };
            if driven_by(d, layer, what).as_ref() != Some(&p) {
                drive(d, layer, what, Some(&p))
            }
            played.push((role, p))
        }
        let mut new = Control::read(d, owner, spec)?;
        // A part that is still there, and that whoever asks did not speak of.
        for r in was.iter().filter(|w| w.kind == new.kind).flat_map(|w| w.kind.roles.iter().filter(|r| r.takes == Takes::Part && !w.layers(d, owner, r.id).is_empty())) {
            if let Some(t) = was.as_ref().and_then(|w| w.tied(r.id)).filter(|_| new.tied(r.id).is_none() && played.iter().all(|p| p.0 != r.id)) {
                played.push((r.id, t.property.clone()))
            }
        }
        let all = control_properties(d, owner);
        for (role, id) in &played {
            if let Some(p) = all.iter().find(|p| p.id == *id) {
                new.tie(role, p);
            }
        }
        new.save(d, owner);
        Ok(())
    })
}

/// Room between the edges of a component and a layer made in it.
const INSET: f32 = 12.0;

/// Makes what a role lacks, a frame or a text in every variant, and has it play the role. `name` is what
/// people call it. `size` tells how large a component is.
pub fn make_part(d: &mut Doc, owner: Id, role: &str, name: &str, size: &dyn Fn(Id) -> [f32; 2]) -> bool {
    let Some(mut c) = Control::of(d, owner) else {
        return false;
    };
    let Some(r) = c.kind.role(role).filter(|r| r.takes != Takes::Flag) else {
        return false;
    };
    let homes = if is_set(d, owner) { variants(d, owner) } else { vec![owner] };
    step(d, "Add part", |d| {
        let free = free_name(d, owner, name);
        let property = if r.takes == Takes::Part {
            let p = add_property(d, owner, PropertyKind::Slot, &free, "");
            set_slot_rules(d, owner, &p, &SlotRules::default());
            for home in homes {
                let [w, h] = size(home);
                let within = |side: f32, most: f32| px_text((side - 2.0 * INSET).clamp(1.0, most));
                let frame = d.create("div");
                d.set_styles(frame, &[("width", within(w, 48.0)), ("height", within(h, 24.0))]);
                place(d, frame, home, name);
                drive(d, frame, Drives::Slot, Some(&p))
            }
            p
        } else {
            // A text that shows nothing else yet will do.
            let texts: Vec<Id> = homes
                .into_iter()
                .map(|home| {
                    loose_text(d, home).unwrap_or_else(|| {
                        let new = d.create("p");
                        let words = d.create_text(name);
                        d.insert(words, new, NONE);
                        d.set_styles(new, &[("margin", "0"), ("font-size", "14px")]);
                        place(d, new, home, name);
                        new
                    })
                })
                .collect();
            let words = texts.iter().map(|t| d.text_of(*t)).find(|w| !w.trim().is_empty()).unwrap_or_else(|| name.into());
            let p = add_property(d, owner, PropertyKind::Text, &free, &words);
            for t in texts {
                drive(d, t, Drives::Text, Some(&p))
            }
            p
        };
        if let Some(p) = control_properties(d, owner).iter().find(|p| p.id == property) {
            c.tie(role, p);
        }
        c.save(d, owner)
    });
    true
}
/// Puts a new layer last in a component, near its corner when nothing there lays it out.
fn place(d: &mut Doc, new: Id, home: Id, name: &str) {
    d.set_attr(new, name::KALKA_NAME, name);
    if !matches!(&*d.look(home, "display"), "flex" | "inline-flex" | "grid" | "inline-grid") {
        d.set_styles(new, &[("position", "absolute"), ("left", &px_text(INSET)), ("top", &px_text(INSET))]);
        if matches!(&*d.look(home, "position"), "" | "static") {
            d.set_style(home, "position", "relative")
        }
    }
    d.insert(new, home, NONE)
}
fn loose_text(d: &Doc, at: Id) -> Option<Id> {
    d.layers(at).filter(|k| !is_instance(d, *k)).find_map(|k| if d.is_text_layer(k) { driven_by(d, k, Drives::Text).is_none().then_some(k) } else { loose_text(d, k) })
}
