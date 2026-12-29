// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A content in another language of the shop. Shopify keeps a translation as words beside those of the content, each
//! with a print of what it translates; here it is an item of its own, called by the content and the language.
use super::content::{Entry, Place, Read, Rules, call, kind_of, read};
use super::door::Door;
use super::value::Kind;
use crate::model::*;
use crate::{Trouble, s};
use serde_json::{Value as Json, json};
use std::collections::BTreeMap;

const IN: &str = "?in=";

/// A language of the shop that is not its own.
#[derive(Clone, Debug, Default)]
pub struct Tongue {
    pub code: String,
    pub name: String,
    /// Visitors can choose it.
    pub open: bool,
    /// Where the site is in this language, when it is open.
    pub home: String,
}
/// The content an item is of, and the language when it is a translation.
pub fn parted(id: &str) -> (&str, Option<&str>) {
    id.split_once(IN).map_or((id, None), |(i, l)| (i, Some(l)))
}
pub fn named(id: &str, code: &str) -> String {
    format!("{id}{IN}{code}")
}

/// The languages of the shop: its own, by its name, then the others. None when this key does not see them.
pub fn all(door: &mut Door, rules: &Rules) -> Result<(String, Vec<Tongue>), Trouble> {
    if !rules.may("read_locales") || !rules.may("read_translations") {
        return Ok(Default::default());
    }
    // Where each one is, only a key that sees the markets knows.
    let homes = if rules.may("read_markets") { "marketWebPresences{rootUrls{locale url}}" } else { "" };
    let v = door.ask(&format!("{{shopLocales{{locale name primary published {homes}}}}}"), json!({}))?;
    let (mut own, mut others) = (String::new(), vec![]);
    for l in v["shopLocales"].as_array().into_iter().flatten() {
        if l["primary"] == true {
            own = s(&l["name"]);
            continue;
        }
        let mut homes = l["marketWebPresences"].as_array().into_iter().flatten().flat_map(|w| w["rootUrls"].as_array().into_iter().flatten()).filter(|u| u["locale"] == l["locale"]).map(|u| s(&u["url"]));
        others.push(Tongue { code: s(&l["locale"]), name: s(&l["name"]), open: l["published"] == true, home: homes.next().unwrap_or_default().trim_end_matches('/').into() })
    }
    if others.is_empty() {
        own.clear()
    }
    Ok((own, others))
}
pub fn translates(kind: &str) -> bool {
    matches!(kind, "Product" | "Collection" | "Page" | "Article" | "Metaobject")
}
/// What this content is called in each of the others.
pub fn beside(door: &mut Door, rules: &Rules, r: &Read) -> Result<Vec<Brief>, Trouble> {
    if rules.tongues.is_empty() || !translates(kind_of(&r.id)) {
        return Ok(vec![]);
    }
    let asked: Vec<String> = rules.tongues.iter().enumerate().map(|(i, t)| format!("l{i}:translations(locale:{}){{key value market{{id}}}}", json!(t.code))).collect();
    let v = door.ask(&format!("query($id:ID!){{translatableResource(resourceId:$id){{resourceId {}}}}}", asked.join(" ")), json!({ "id": r.id }))?["translatableResource"].take();
    if v.is_null() {
        return Ok(vec![]);
    }
    // What a content its owner made is called by is one of its fields.
    let key = if kind_of(&r.id) == "Metaobject" { r.named.as_str() } else { "title" };
    Ok(rules
        .tongues
        .iter()
        .enumerate()
        .map(|(i, t)| {
            let said = v[format!("l{i}")].as_array().into_iter().flatten().find(|w| w["key"] == key && w["market"].is_null()).map(|w| s(&w["value"]));
            Brief { id: named(&r.id, &t.code), title: said.unwrap_or_else(|| r.title.clone()), draft: !t.open, address: address(rules, t, &r.address), language: t.name.clone(), ..Brief::default() }
        })
        .collect())
}
fn address(rules: &Rules, t: &Tongue, of: &str) -> String {
    match of.strip_prefix(rules.address.trim_end_matches('/')).filter(|_| t.open && !t.home.is_empty()) {
        Some(path) => format!("{}{path}", t.home),
        None => of.into(),
    }
}
/// What Shopify calls a field of a content, and what it is called here.
const KEYS: &[(&str, &str)] = &[("title", "title"), ("body_html", "body"), ("summary_html", "summary"), ("handle", "handle"), ("product_type", "type"), ("meta_title", "seo_title"), ("meta_description", "seo_description")];

/// The content in this language: only what can be said in another. A field that holds nothing shows the words it was
/// written in.
pub fn read_in(door: &mut Door, rules: &mut Rules, id: &str) -> Result<Read, Trouble> {
    let (of, Some(code)) = parted(id) else { return read(door, rules, id) };
    let gone = || Trouble::Refused("gone".into(), String::new());
    let tongue = rules.tongues.iter().find(|t| t.code == code).cloned().ok_or_else(gone)?;
    if !translates(kind_of(of)) {
        return Err(gone());
    }
    let own = read(door, rules, of)?;
    // Each thing Shopify translates apart, and the field it is here.
    let mut apart: BTreeMap<String, Entry> = BTreeMap::new();
    let options = if kind_of(of) == "Product" { "...on Product{hasOnlyDefaultVariant options{id name optionValues{id name}}}" } else { "" };
    let v = door.ask(&format!("query($id:ID!){{node(id:$id){{id {options} ...on HasMetafields{{metafields(first:100){{nodes{{id namespace key}}}}}}}}}}"), json!({ "id": of }))?["node"].take();
    for m in v["metafields"]["nodes"].as_array().into_iter().flatten() {
        if let Some(e) = own.entry(&format!("{}.{}", s(&m["namespace"]), s(&m["key"]))) {
            apart.insert(s(&m["id"]), e.clone());
        }
    }
    let mut order = vec![of.to_string()];
    if v["hasOnlyDefaultVariant"] == false {
        for o in v["options"].as_array().into_iter().flatten() {
            let group = s(&o["name"]);
            for (one, name) in std::iter::once((o, group.clone())).chain(o["optionValues"].as_array().into_iter().flatten().map(|w| (w, format!("{group}, {}", s(&w["name"]))))) {
                let id = s(&one["id"]);
                let field = Field { id: format!("option:{}", id.trim_start_matches("gid://shopify/")), name, ..Field::default() };
                order.push(id.clone());
                apart.insert(id, Entry { field, kind: Kind::Text, raw: one["name"].clone(), place: Place::Own });
            }
        }
    }
    // What is said of a picture to those who do not see it.
    for (i, m) in own.media.iter().filter(|m| own.about.contains_key(*m)).enumerate() {
        let field = Field { id: format!("words:{}", m.trim_start_matches("gid://shopify/")), name: format!("Picture {}", i + 1), ..Field::default() };
        order.push(m.clone());
        apart.insert(m.clone(), Entry { field, kind: Kind::Text, raw: Json::Null, place: Place::Own });
    }
    order.extend(apart.keys().filter(|i| kind_of(i) == "Metafield").cloned());
    let mut r = Read { id: id.into(), list: own.list.clone(), title: own.title.clone(), address: address(rules, &tongue, &own.address), about: own.about.clone(), named: own.named.clone(), ..Read::default() };
    let mut said: BTreeMap<String, Json> = BTreeMap::new();
    for some in order.chunks(50) {
        let q = "query($ids:[ID!]!,$in:String!){translatableResourcesByIds(first:50,resourceIds:$ids){nodes{resourceId translatableContent{key value digest} translations(locale:$in){key value outdated market{id}}}}}";
        for mut n in door.ask(q, json!({ "ids": some, "in": code }))?["translatableResourcesByIds"]["nodes"].as_array_mut().map(std::mem::take).unwrap_or_default() {
            said.insert(s(&n["resourceId"]), n.take());
        }
    }
    for id in &order {
        let Some(n) = said.get(id) else { continue };
        for c in n["translatableContent"].as_array().into_iter().flatten() {
            let key = s(&c["key"]);
            let e = match apart.get(id) {
                Some(e) => Some(e),
                None if kind_of(of) == "Metaobject" => own.entry(&key),
                None => KEYS.iter().find(|k| k.0 == key).and_then(|k| own.entry(k.1)),
            };
            let said = n["translations"].as_array().into_iter().flatten().find(|t| t["key"] == key.as_str() && t["market"].is_null());
            // Nothing to translate: Shopify takes no words for it.
            let Some(e) = e.filter(|_| !s(&c["value"]).is_empty() || said.is_some()) else { continue };
            let raw = said.map(|t| t["value"].clone()).unwrap_or_default();
            // The words to choose from are those of the first language.
            let kind = if matches!(e.kind, Kind::Choice(_)) { Kind::Text } else { e.kind.clone() };
            let names = Read { entries: vec![Entry { raw: c["value"].clone(), kind: kind.clone(), ..e.clone() }], about: own.about.clone(), ..Read::default() };
            let field = Field { needed: false, instead: names.fields().pop().map(|f| f.value), late: said.is_some_and(|t| t["outdated"] == true), ..e.field.clone() };
            if e.field.id == "title" || kind_of(of) == "Metaobject" && key == r.named {
                r.title = if raw.is_null() { own.title.clone() } else { s(&raw) }
            }
            r.entries.push(Entry { field, kind, raw, place: Place::Said(id.clone(), key, s(&c["digest"])) })
        }
    }
    call(door, &mut r)?;
    Ok(r)
}
/// Writes these words, and takes away those that are empty: visitors read the content as it was written.
pub fn say(door: &mut Door, r: &Read, to: &BTreeMap<String, Json>) -> Result<(), Trouble> {
    let Some(code) = parted(&r.id).1 else { return Ok(()) };
    let mut by: BTreeMap<&str, (Vec<Json>, Vec<&str>)> = BTreeMap::new();
    for (n, v) in to {
        let Some(Place::Said(of, key, digest)) = r.entry(n).map(|e| &e.place) else { continue };
        let one = by.entry(of).or_default();
        if s(v).trim().is_empty() {
            one.1.push(key)
        } else {
            one.0.push(json!({ "key": key, "value": s(v), "locale": code, "translatableContentDigest": digest }))
        }
    }
    for (of, (set, clear)) in by {
        if !set.is_empty() {
            door.change("mutation($id:ID!,$v:[TranslationInput!]!){translationsRegister(resourceId:$id,translations:$v){userErrors{code message}}}", json!({ "id": of, "v": set }))?;
        }
        if !clear.is_empty() {
            door.change("mutation($id:ID!,$keys:[String!]!,$in:[String!]!){translationsRemove(resourceId:$id,translationKeys:$keys,locales:$in){userErrors{code message}}}", json!({ "id": of, "keys": clear, "in": [code] }))?;
        }
    }
    Ok(())
}
