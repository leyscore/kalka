// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a file says of its components beyond their layers, what they offer and what each instance gives,
//! and its shared styles. All of it goes beside the layers, in `data-kalka-props`, as the official app
//! keeps it.
use crate::boxes::Kind;
use crate::kiwi::{Guid, Val, key};
use crate::record::{Fields, Fig, Offer};
use serde_json::{Map, Value, json};

pub type Props = Map<String, Value>;

const VARIANT: &str = "VARIANT";

/// Links to shared styles, and the names Kalka has for them.
const LINKS: [(crate::kiwi::Key, &str); 5] = [
    (key::styleIdForFill, "fillStyleId"),
    (key::styleIdForStrokeFill, "strokeStyleId"),
    (key::styleIdForText, "textStyleId"),
    (key::styleIdForEffect, "effectStyleId"),
    (key::styleIdForGrid, "gridStyleId"),
];

impl<'a> Fields<'a> {
    /// The type of a shared style, empty for a layer.
    pub fn style_type(self) -> &'a str {
        match self.word(key::styleType) {
            t @ ("FILL" | "TEXT" | "EFFECT" | "GRID") => t,
            _ => "",
        }
    }
    /// The properties a component or a set offers.
    fn defs(self) -> impl Iterator<Item = Val<'a>> {
        self.get(key::componentPropDefs).items().filter(|d| !d.get(key::isDeleted).yes(false))
    }
}

/// A value of a property, from either place a file has it; none for one that comes from elsewhere.
fn value_of(old: Val, new: Val, kind: &str) -> Option<Value> {
    let new = new.get(key::value);
    let v = match kind {
        "BOOLEAN" => old.get(key::boolValue).or(|| new.get(key::boolValue)),
        "INSTANCE_SWAP" => old.get(key::guidValue).or(|| new.get(key::symbolIdValue).get(key::guid)),
        _ => old.get(key::textValue).get(key::characters).or(|| new.get(key::textDataValue).get(key::characters)).or(|| new.get(key::textValue)),
    };
    v.is().then(|| match kind {
        "BOOLEAN" => json!(v.yes(false).to_string()),
        "INSTANCE_SWAP" => json!(v.guid().to_string()),
        _ => json!(v.text()),
    })
}

impl Fig {
    /// Finds every property a component or a set offers, and the shared styles.
    pub fn know_offers(&mut self) {
        let (mut offers, mut styles) = (vec![], vec![]);
        for (r, s) in self.all() {
            for d in s.defs() {
                let kind = d.get(key::r#type).word();
                offers.push((d.get(key::id).guid(), Offer { kind: if kind == "BOOL" { "BOOLEAN" } else { kind }.into(), name: d.get(key::name).text().into() }))
            }
            if !s.style_type().is_empty() && !s.get(key::key).raw_text().is_empty() {
                styles.push((s.text(key::key).into(), self.recs[r as usize].id))
            }
        }
        self.offers.extend(offers);
        self.style_keys.extend(styles)
    }

    /// What a layer is to components and styles. `r` is its record, `s` what shows of it.
    pub fn library_props(&self, s: Fields, r: u32, kind: Kind, out: &mut Props) {
        if matches!(kind, Kind::Component | Kind::Set) {
            self.offered(r, out)
        }
        let refs = s.get(key::componentPropRefs).items().filter(|x| !x.get(key::isDeleted).yes(false)).filter_map(|x| {
            let id = x.get(key::defID).guid();
            let field = match x.get(key::componentPropNodeField).word() {
                "VISIBLE" => "VISIBLE",
                "TEXT_DATA" => "TEXT",
                "OVERRIDDEN_SYMBOL_ID" => "INSTANCE_SWAP",
                _ => return None,
            };
            self.offers.contains_key(&id).then(|| json!({ "propertyId": id.to_string(), "field": field }))
        });
        put_list(out, "componentPropertyReferences", refs.collect());
        if kind == Kind::Instance {
            let mut given = Props::new();
            for x in s.get(key::componentPropAssignments).items() {
                let id = x.get(key::defID).guid();
                if let Some(o) = self.offers.get(&id).filter(|o| o.kind != VARIANT)
                    && let Some(v) = value_of(x.get(key::value), x.get(key::varValue), &o.kind)
                {
                    given.insert(id.to_string(), v);
                }
            }
            put_map(out, "componentPropertyAssignments", given)
        }
        for (field, name) in LINKS {
            let link = s.get(field);
            let mut id = link.get(key::guid).guid();
            if !id.is() {
                id = self.style_keys.get(&*link.get(key::assetRef).get(key::key).text()).copied().unwrap_or_default()
            }
            if id.is() && self.find(id).is_some_and(|r| !self.fields(r).style_type().is_empty()) {
                out.insert(name.into(), json!(id.to_string()));
            }
        }
    }

    /// What a component or a set offers, its note, and what it is among its set.
    fn offered(&self, r: u32, out: &mut Props) {
        let s = self.fields(r);
        let defs = s.defs().filter_map(|d| {
            let id = d.get(key::id).guid();
            let o = self.offers.get(&id)?;
            let mut first = value_of(d.get(key::initialValue), d.get(key::varValue), &o.kind).unwrap_or(json!(""));
            let mut p = json!({ "id": id.to_string(), "type": o.kind, "name": o.name, "defaultValue": first });
            if o.kind == VARIANT {
                let options = self.options(r, &o.name);
                if first == "" && let Some(one) = options.first() {
                    first = one.clone()
                }
                p["defaultValue"] = first;
                p["variantOptions"] = options.into()
            }
            Some(p)
        });
        put_list(out, "componentPropertyDefinitions", defs.collect());
        let note = s.text(key::symbolDescription);
        if !note.is_empty() {
            out.insert("symbolDescription".into(), json!(note));
        }
        put_map(out, "componentPropertyValues", self.variant(r))
    }

    /// The values a variant property takes, in the order the set lists them.
    fn options(&self, set: u32, name: &str) -> Vec<Value> {
        let listed = self.fields(set).get(key::stateGroupPropertyValueOrders).items().filter(|x| x.get(key::property).text() == name);
        let mut out: Vec<Value> = listed.flat_map(|x| x.get(key::values).items()).map(|v| json!(v.text())).collect();
        for k in self.kids(set) {
            if let Some(v) = self.variant(*k).remove(name)
                && !out.contains(&v)
            {
                out.push(v)
            }
        }
        out
    }

    /// What a component is among those of its set, none for one in no set. Older files have it in the
    /// name only: `Size=Small, State=Hover`.
    fn variant(&self, r: u32) -> Props {
        let s = self.fields(r);
        let said = s.get(key::variantPropSpecs).items().filter_map(|x| Some((self.offers.get(&x.get(key::propDefId).guid())?.name.clone(), json!(x.get(key::value).text()))));
        let out: Props = said.collect();
        let in_set = || self.find(self.recs[r as usize].parent).map(|up| self.fields(up)).is_some_and(|s| s.kind(&s.ours()) == Kind::Set);
        if !out.is_empty() || !in_set() {
            return out;
        }
        s.text(key::name).split(',').filter_map(|p| p.split_once('=')).map(|(k, v)| (k.trim().into(), json!(v.trim()))).collect()
    }

    /// The shared styles, in their order.
    pub fn styles(&self) -> Vec<u32> {
        let place = |r: &u32| self.fields(*r).get(key::parentIndex).get(key::position).raw_text();
        let mut out: Vec<u32> = self.all().filter(|(_, s)| !s.style_type().is_empty() && !s.yes(key::isSoftDeletedStyle, false)).map(|x| x.0).collect();
        out.sort_by(|a, b| place(a).cmp(place(b)));
        out
    }
    /// What marks a style's definition.
    pub fn style_props(&self, r: u32) -> Props {
        let s = self.fields(r);
        let mut out = Props::new();
        out.insert("sharedStyleType".into(), json!(s.style_type()));
        let note = s.text(key::description);
        if !note.is_empty() {
            out.insert("symbolDescription".into(), json!(note));
        }
        out
    }
    pub fn id_of(&self, r: u32) -> Guid {
        self.recs[r as usize].id
    }
}

fn put_list(out: &mut Props, name: &str, list: Vec<Value>) {
    if !list.is_empty() {
        out.insert(name.into(), list.into());
    }
}
fn put_map(out: &mut Props, name: &str, map: Props) {
    if !map.is_empty() {
        out.insert(name.into(), map.into());
    }
}
