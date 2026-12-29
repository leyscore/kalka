// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components and their instances. Figma has no layers for an instance: it names the component, and what is
//! changed of each layer by the ids that lead to it. One that cannot be said so is written as a frame.
use super::layer::{Kid, default_of};
use super::rec::{Rec, V, rec};
use super::{Writer, order};
use crate::kiwi::Guid;
use kalka_doc::{Id, name};
use kalka_parts::{Drives, Property, PropertyKind, component_of, defined, driven_by, is_component, is_instance, is_set, overrides, properties, set_of, value_of, variant_values};
use kalka_style::props;
use serde_json::Value;
use std::collections::HashMap;

/// What a layer's record says for itself, whatever it copies.
const OWN: [&str; 6] = ["type", "transform", "size", "componentPropDefs", "componentPropRefs", "variantPropSpecs"];

/// The words of a value: whether it is a text's, an instance's or a yes or no.
fn worth(w: &Writer, p: &Property, value: &str) -> Option<Rec> {
    Some(match p.kind {
        PropertyKind::Boolean => rec! { "boolValue": value == "true" },
        PropertyKind::Swap => rec! { "guidValue": w.ids.layer(w.d.by_kalka_id(value)?)? },
        PropertyKind::Text | PropertyKind::Variant => rec! { "textValue": rec! { "characters": value } },
        _ => return None,
    })
}
/// The same as the data of a variable, where newer files look for it.
fn data(w: &Writer, p: &Property, value: &str) -> Option<Rec> {
    let (kind, v) = match p.kind {
        PropertyKind::Boolean => ("BOOLEAN", rec! { "boolValue": value == "true" }),
        PropertyKind::Swap => ("SYMBOL_ID", rec! { "symbolIdValue": rec! { "guid": w.ids.layer(w.d.by_kalka_id(value)?)? } }),
        PropertyKind::Text => ("TEXT_DATA", rec! { "textDataValue": rec! { "characters": value } }),
        PropertyKind::Variant => ("STRING", rec! { "textValue": value }),
        _ => return None,
    };
    Some(rec! { "value": v, "dataType": kind, "resolvedDataType": kind })
}

impl Writer<'_> {
    /// What a layer is to components: what it offers, what drives it, what it gives.
    pub fn offers(&self, id: Id, r: &mut Rec) {
        let d = self.d;
        if is_component(d, id) || is_set(d, id) {
            let all = defined(d, id);
            let defs: Vec<Rec> = all
                .iter()
                .enumerate()
                .filter_map(|(i, p)| {
                    let kind = match p.kind {
                        PropertyKind::Boolean => "BOOL",
                        PropertyKind::Text => "TEXT",
                        PropertyKind::Swap => "INSTANCE_SWAP",
                        PropertyKind::Variant => "VARIANT",
                        _ => return None,
                    };
                    let mut one = rec! { "id": self.ids.of(&p.id)?, "name": p.name.clone(), "type": kind, "sortPosition": order(i, all.len()) };
                    if let (Some(v), Some(x)) = (worth(self, p, &p.default), data(self, p, &p.default)) {
                        one.put("initialValue", v);
                        one.put("varValue", x)
                    }
                    let offered: Vec<Rec> = p
                        .preferred()
                        .iter()
                        .filter_map(|c| d.by_kalka_id(c))
                        .map(|c| rec! { "type": if is_set(d, c) { "STATE_GROUP" } else { "COMPONENT" }, "key": key(self, c) })
                        .collect();
                    if !offered.is_empty() {
                        one.put("preferredValues", rec! { "instanceSwapValues": offered })
                    }
                    Some(one)
                })
                .collect();
            if !defs.is_empty() {
                r.put("componentPropDefs", defs)
            }
            let note = props::member(d, id, "symbolDescription");
            if let Some(note) = note.as_ref().and_then(|v| v.as_str()) {
                r.put("symbolDescription", note)
            }
            r.put(if is_set(d, id) { "isStateGroup" } else { "isSymbolPublishable" }, true);
            r.put("componentKey", key(self, id));
            if is_set(d, id) {
                let its = kalka_parts::Set::of(d, id);
                let orders: Vec<Rec> = all.iter().filter(|p| p.kind == PropertyKind::Variant).map(|p| rec! { "property": p.name.clone(), "values": its.values(&p.id) }).collect();
                r.put("stateGroupPropertyValueOrders", orders)
            } else if let Some(set) = set_of(d, id) {
                let its = variant_values(d, id);
                let specs = defined(d, set).into_iter().filter(|p| p.kind == PropertyKind::Variant);
                let specs: Vec<Rec> = specs.filter_map(|p| Some(rec! { "propDefId": self.ids.of(&p.id)?, "value": its.get(&p.name)?.clone() })).collect();
                if !specs.is_empty() {
                    r.put("variantPropSpecs", specs)
                }
            }
        }
        if d.attr(id, name::KALKA_PROPS).contains("componentPropertyReferences") {
            let refs = [(Drives::Text, "TEXT_DATA"), (Drives::Visible, "VISIBLE"), (Drives::Swap, "OVERRIDDEN_SYMBOL_ID")];
            let refs: Vec<Rec> = refs.into_iter().filter_map(|(what, field)| Some(rec! { "defID": self.ids.of(&driven_by(d, id, what)?)?, "componentPropNodeField": field })).collect();
            if !refs.is_empty() {
                r.put("componentPropRefs", refs)
            }
        }
        if is_instance(d, id)
            && let Some(c) = component_of(d, id)
        {
            let given = properties(d, c).into_iter().filter(|p| p.kind != PropertyKind::Variant).filter_map(|p| {
                let v = value_of(d, id, &p);
                Some(rec! { "defID": self.ids.of(&p.id)?, "value": worth(self, &p, &v)?, "varValue": data(self, &p, &v)? })
            });
            let given: Vec<Rec> = given.collect();
            if !given.is_empty() {
                r.put("componentPropAssignments", given)
            }
            if kalka_parts::is_exposed(d, id) {
                r.put("propsAreBubbled", true)
            }
        }
    }

    // ---- instances

    /// Finds which instances from a layer down can say what they are, and what each of their layers copies.
    pub fn decide(&mut self, top: Id) {
        let mut todo = vec![top];
        while let Some(id) = todo.pop() {
            if !self.decided.insert(id) {
                continue;
            }
            if is_instance(self.d, id) && !self.origin.contains_key(&id) && self.follow(id) {
                continue;
            }
            let kids = self.made.get(&id).map_or(vec![], |m| m.kids.iter().filter_map(|k| if let Kid::Layer(k) = k { Some(*k) } else { None }).collect());
            todo.extend(kids)
        }
    }
    fn follow(&mut self, id: Id) -> bool {
        let Some(c) = component_of(self.d, id).filter(|c| self.made.contains_key(c)) else { return false };
        // A component shown inside itself, by a file that is broken.
        if self.d.is_inside(id, c) {
            return false;
        }
        self.decide(c);
        // Those from the app list which layer of the component each copy stands for.
        let said: HashMap<String, String> = overrides(self.d, id).into_iter().filter(|o| o.field == "sourceComponentId").filter_map(|o| Some((o.node, o.value.as_str()?.to_string()))).collect();
        let mut found = vec![];
        if !self.pair(id, c, &said, &mut found) {
            return false;
        }
        self.origin.extend(found);
        self.kept.insert(id);
        true
    }
    fn kids(&self, id: Id) -> (Vec<Id>, usize) {
        let mut own = 0;
        let mut layers = vec![];
        for k in self.made.get(&id).into_iter().flat_map(|m| &m.kids) {
            match k {
                Kid::Layer(k) => layers.push(*k),
                Kid::Own(_) => own += 1,
            }
        }
        (layers, own)
    }
    /// Finds the layer of `from` that each layer of `copy` stands for. False when what is there is not its own.
    fn pair(&mut self, copy: Id, from: Id, said: &HashMap<String, String>, found: &mut Vec<(Id, Id)>) -> bool {
        let d = self.d;
        let ((mine, own), (its, others)) = (self.kids(copy), self.kids(from));
        if own != others {
            return false;
        }
        let mut last = None;
        for k in mine {
            let named = said.get(d.attr(k, name::KALKA_ID)).and_then(|s| d.by_kalka_id(s));
            let mut at = named.filter(|s| its.contains(s));
            let mut next = k;
            for _ in 0..32 {
                if at.is_some() {
                    break;
                }
                let Some(Value::String(s)) = props::member(d, next, "componentId") else { break };
                let Some(s) = d.by_kalka_id(&s) else { break };
                at = its.contains(&s).then_some(s);
                next = s
            }
            let Some(source) = at else { return false };
            // The order of a component's layers is not an instance's to change.
            let place = its.iter().position(|i| *i == source);
            if place <= last {
                return false;
            }
            last = place;
            found.push((k, source));
            let mut inside = source;
            if is_instance(d, k) {
                let (Some(now), Some(then)) = (component_of(d, k), component_of(d, source)) else { return false };
                if !self.is_kept(source) {
                    if now != then {
                        return false;
                    }
                } else if now != then {
                    if !self.made.contains_key(&now) {
                        return false;
                    }
                    self.decide(now);
                    inside = now
                }
            }
            if !self.pair(k, inside, said, found) {
                return false;
            }
        }
        true
    }
    /// The layer with a record of its own that one stands for in the end.
    fn root(&self, id: Id) -> Id {
        let mut at = id;
        while let Some(o) = self.origin.get(&at) {
            at = *o
        }
        at
    }
    /// Whether an instance, or what it copies, is written as one.
    pub fn is_kept(&self, id: Id) -> bool {
        self.kept.contains(&self.root(id))
    }

    /// The record of an instance: its component, and all that is not as there.
    pub fn instance(&self, id: Id, mut r: Rec) -> Rec {
        let Some(c) = component_of(self.d, id) else { return r };
        let (Some(symbol), Some(base)) = (self.ids.layer(c), self.made.get(&c)) else { return r };
        for (name, _) in &base.rec.0 {
            if r.get(name).is_none()
                && !OWN.contains(name)
                && let Some(v) = default_of(name)
            {
                r.put(name, v)
            }
        }
        let place = |n: &str| OWN.contains(&n) || matches!(n, "name" | "stackPositioning" | "stackChildPrimaryGrow" | "stackChildAlignSelf" | "horizontalConstraint" | "verticalConstraint" | "gridRowSpan" | "gridColumnSpan" | "locked");
        r.0.retain(|(n, v)| place(n) || !base.rec.get(n).is_some_and(|b| b.is_like(v)));
        let (mut changes, mut measured) = (vec![], vec![]);
        self.compare(id, c, &[], &mut changes, &mut measured);
        r.put("symbolData", rec! { "symbolID": symbol, "symbolOverrides": changes, "uniformScaleFactor": 1.0 });
        if !measured.is_empty() {
            r.put("derivedSymbolData", measured);
            r.put("derivedSymbolDataLayoutVersion", 1.0)
        }
        r
    }

    fn compare(&self, copy: Id, from: Id, path: &[Guid], changes: &mut Vec<Rec>, measured: &mut Vec<Rec>) {
        let (Some(mine), Some(its)) = (self.made.get(&copy), self.made.get(&from)) else { return };
        let to = |last: Guid| rec! { "guids": path.iter().copied().chain([last]).collect::<Vec<_>>() };
        // Words and shapes that are no layers here go by their order.
        let own = |m: &'_ super::Made| m.kids.iter().filter_map(|k| if let Kid::Own(m) = k { Some(m.rec.clone()) } else { None }).collect::<Vec<_>>();
        let ids = self.own_ids(self.root(from));
        for ((a, b), g) in own(mine).iter().zip(&own(its)).zip(ids) {
            note(&differs(a, b, &[]), to(g), changes);
            note(&placed(a, b), to(g), measured)
        }
        let mut seen = vec![];
        for k in self.kids(copy).0 {
            let Some(&source) = self.origin.get(&k) else { continue };
            seen.push(source);
            let root = self.root(source);
            let (Some(g), Some(a), Some(b)) = (self.ids.layer(root), self.made.get(&k), self.made.get(&source)) else { continue };
            let mut change = differs(&a.rec, &b.rec, &self.driven(k, &a.rec));
            let (mut inside, mut path) = (source, path.to_vec());
            if self.kept.contains(&root) {
                path.push(g);
                let (now, then) = (component_of(self.d, k), component_of(self.d, source));
                if now != then && let Some(now) = now {
                    if let Some(g) = self.ids.layer(now) {
                        change.put("overriddenSymbolID", g)
                    }
                    inside = now
                }
            }
            note(&change, to(g), changes);
            note(&placed(&a.rec, &b.rec), to(g), measured);
            self.compare(k, inside, &path, changes, measured)
        }
        for gone in self.kids(from).0.into_iter().filter(|k| !seen.contains(k)) {
            if let Some(g) = self.ids.layer(self.root(gone)) {
                note(&rec! { "visible": false }, to(g), changes)
            }
        }
    }
    /// The fields of a copy that a property of its component already says.
    fn driven(&self, id: Id, r: &Rec) -> Vec<&'static str> {
        let d = self.d;
        if !d.attr(id, name::KALKA_PROPS).contains("componentPropertyReferences") {
            return vec![];
        }
        let around = d.up(id).skip(1).find(|i| is_instance(d, *i));
        let Some(around) = around else { return vec![] };
        let Some(c) = component_of(d, around) else { return vec![] };
        let all = properties(d, c);
        let value = |what| {
            let id = driven_by(d, id, what)?;
            Some(value_of(d, around, all.iter().find(|p| p.id == id)?))
        };
        let mut out = vec![];
        if let (Some(v), Some(V::Of(t))) = (value(Drives::Text), r.get("textData"))
            && t.text("characters") == v
            && t.get("characterStyleIDs").is_none()
        {
            out.push("textData")
        }
        if value(Drives::Visible).is_some_and(|v| r.get("visible") == Some(&V::Yes(v == "true"))) {
            out.push("visible")
        }
        out
    }
}

/// A name for a component that stays from one file to the next.
fn key(w: &Writer, id: Id) -> String {
    kalka_files::sha1_hex(w.d.attr(id, name::KALKA_ID).as_bytes())
}
/// The fields of a copy that are not as in what it copies, but for where it stands.
fn differs(copy: &Rec, from: &Rec, but: &[&str]) -> Rec {
    let mut out = Rec::default();
    for (n, v) in &copy.0 {
        if !OWN.contains(n) && !but.contains(n) && from.get(n).is_none_or(|b| !b.is_like(v)) {
            // Saying what goes without saying would mark the layer as changed.
            if from.get(n).is_none() && default_of(n).is_some_and(|b| b.is_like(v)) {
                continue;
            }
            out.put(n, v.clone())
        }
    }
    for (n, v) in &from.0 {
        if copy.get(n).is_none()
            && !OWN.contains(n)
            && !but.contains(n)
            && let Some(x) = default_of(n)
            && !x.is_like(v)
        {
            out.put(n, x)
        }
    }
    out
}
fn placed(copy: &Rec, from: &Rec) -> Rec {
    let mut out = Rec::default();
    for n in ["size", "transform"] {
        if let (Some(a), Some(b)) = (copy.get(n), from.get(n))
            && !a.is_like(b)
        {
            out.put(n, a.clone())
        }
    }
    out
}
fn note(fields: &Rec, path: Rec, out: &mut Vec<Rec>) {
    if !fields.0.is_empty() {
        let mut r = rec! { "guidPath": path };
        r.0.extend(fields.0.iter().cloned());
        out.push(r)
    }
}
