// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a shop holds, read whole: products and their variants, collections, pages, articles, and the contents of the
//! kinds its owner made (Shopify's metaobjects), each with the fields added to it (its metafields).
use super::door::Door;
use super::tongue::Tongue;
use super::value::{Abouts, Kind, added, names, value};
use crate::book::About;
use crate::model::*;
use crate::{Money, Trouble, plain, s};
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};

/// How many variants, fields or names are asked at once: Shopify counts what a question could bring back.
const MANY: usize = 100;
/// The most variants a product has.
const VARIANTS: usize = 2048;

/// Which kind of thing an identifier names: `Product` in `gid://shopify/Product/1`.
pub fn kind_of(id: &str) -> &str {
    id.strip_prefix("gid://shopify/").and_then(|r| r.split('/').next()).unwrap_or_default()
}

/// Where a field is written.
#[derive(Clone, Debug, PartialEq)]
pub enum Place {
    /// What everything of this kind has.
    Own,
    /// A field added to it: its group, its key, its type, and what Shopify gives to know it did not change.
    Added(String, String, String, Json),
    /// A field of a kind of content the owner made.
    Made,
    /// Words of a translation: the thing Shopify translates, its key there, and the print of what they translate.
    Said(String, String, String),
    /// A setting in a file of the theme, by where it is there.
    Set(String),
}
#[derive(Clone, Debug)]
pub struct Entry {
    pub field: Field,
    pub kind: Kind,
    pub raw: Json,
    pub place: Place,
}
/// What is behind a price: the variant that holds it and, when the stock is in one place, that place.
#[derive(Clone, Debug, Default)]
pub struct Sold {
    pub variant: String,
    pub stock: Option<(String, String)>,
    /// Its barcodes, each with the standard it follows.
    pub codes: Vec<Json>,
}
#[derive(Clone, Debug, Default)]
pub struct Read {
    pub id: String,
    pub list: String,
    pub title: String,
    pub address: String,
    /// The last word of its address.
    pub handle: String,
    pub entries: Vec<Entry>,
    pub options: Vec<Options>,
    pub variants: Vec<Variant>,
    pub about: Abouts,
    /// The product of a variant; itself for a product.
    pub product: String,
    pub sold: Option<Sold>,
    /// All it shows, films too, in their order.
    pub media: Vec<String>,
    /// The field a content of the owner's own kinds is called by.
    pub named: String,
    /// The template of the theme it chose, when it is not the usual one.
    pub suffix: String,
    /// For a file of the theme, what is in it.
    pub tree: Json,
}
impl Read {
    pub fn entry(&self, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.field.id == id)
    }
    /// What it has now for a field, the words of a picture too.
    pub fn now(&self, id: &str) -> Option<(Kind, Json)> {
        if let Some(at) = id.strip_prefix('$').filter(|a| a.starts_with('/')) {
            return Some((Kind::Shown, self.tree.pointer(at).cloned().unwrap_or_default()));
        }
        // Exactly what the file has: what nobody set is not the same as what the theme gives then.
        if let Some(Place::Set(at)) = self.entry(id).map(|e| &e.place) {
            return Some((Kind::Shown, self.tree.pointer(at).cloned().unwrap_or_default()));
        }
        match id.strip_prefix("alt:") {
            Some(p) => Some((Kind::Text, json!(self.about.get(p)?.alt))),
            None => self.entry(id).map(|e| (e.kind.clone(), e.raw.clone())),
        }
    }
    pub fn fields(&self) -> Vec<Field> {
        self.entries
            .iter()
            .map(|e| {
                let (value, lost) = value(&e.kind, &e.raw, &self.about);
                let fixed = e.field.fixed || matches!(value, Value::Other(_));
                Field { value, lost, fixed, ..e.field.clone() }
            })
            .collect()
    }
    pub fn part(&self) -> Part {
        let fields = self.fields();
        let all = format!("{:?}{}", fields.iter().map(|f| (&f.id, &f.value)).collect::<Vec<_>>(), self.tree);
        let list = Some(kind_of(&self.id)).filter(|k| ["Product", "Collection", "Page", "Article", "Metaobject"].contains(k)).map(str::to_lowercase).unwrap_or_default();
        let version = all.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
        Part { title: self.title.clone(), list, version: format!("{version:x}"), touches: Some(1), fields, options: self.options.clone(), variants: self.variants.clone(), ..Part::default() }
    }
    /// All that someone can have changed of it.
    pub fn state(&self) -> String {
        format!("{} {} {}", self.part().version, self.handle, self.suffix)
    }
    fn own(&mut self, id: &str, name: &str, kind: Kind, raw: &Json) -> &mut Field {
        self.entries.push(Entry { field: Field { id: id.into(), name: name.into(), ..Field::default() }, kind, raw: raw.clone(), place: Place::Own });
        let last = self.entries.len() - 1;
        &mut self.entries[last].field
    }
    fn picture(&mut self, m: &Json) -> Option<String> {
        let address = m["preview"]["image"]["url"].as_str().filter(|_| m["mediaContentType"] == "IMAGE")?;
        let id = s(&m["id"]);
        self.about.insert(id.clone(), About { title: String::new(), address: address.into(), alt: s(&m["alt"]) });
        Some(id)
    }
}

/// What does not change while one works: asked once, and again when the site is opened again.
#[derive(Default)]
pub struct Rules {
    pub name: String,
    pub address: String,
    pub currency: String,
    /// What this key may do.
    pub scopes: BTreeSet<String>,
    /// The sales channel that is the site, for what one publishes on it.
    pub online: Option<String>,
    /// The language contents are written in, by its name, and the others; none of either when there is only one.
    pub language: String,
    pub tongues: Vec<Tongue>,
    pub(super) added: BTreeMap<String, Json>,
    pub(super) made: BTreeMap<String, Json>,
}
impl Rules {
    pub fn may(&self, scope: &str) -> bool {
        self.scopes.contains(scope)
    }
    /// Whether what this kind of thing says can be written.
    pub fn writes(&self, kind: &str) -> bool {
        match kind {
            "Product" | "ProductVariant" | "Collection" => self.may("write_products"),
            "Page" => self.may("write_content") || self.may("write_online_store_pages"),
            "Article" => self.may("write_content"),
            "Metaobject" => self.may("write_metaobjects"),
            _ => false,
        }
    }
    /// The fields the owner added to a kind of thing.
    fn added(&mut self, door: &mut Door, owner: &str) -> Result<Json, Trouble> {
        if let Some(d) = self.added.get(owner) {
            return Ok(d.clone());
        }
        let all = all_pages(door, ADDED, json!({ "owner": owner }), "metafieldDefinitions", 1000)?;
        self.added.insert(owner.into(), json!(all));
        Ok(json!(all))
    }
    /// What the contents of a kind the owner made are made of.
    pub fn made(&mut self, door: &mut Door, kind: &str) -> Result<Json, Trouble> {
        if let Some(d) = self.made.get(kind) {
            return Ok(d.clone());
        }
        let v = door.ask(MADE, json!({ "type": kind }))?["metaobjectDefinitionByType"].take();
        self.made.insert(kind.into(), v.clone());
        Ok(v)
    }
}

/// All of a list, page after page.
pub fn all_pages(door: &mut Door, query: &str, with: Json, name: &str, most: usize) -> Result<Vec<Json>, Trouble> {
    let (mut all, mut with, mut first) = (vec![], with, MANY);
    loop {
        with["first"] = json!(first);
        let mut v = match door.ask(query, with.clone()) {
            // Too much at once for this shop: less at a time.
            Err(Trouble::Refused(c, _)) if c == "heavy" && first > 10 => {
                first /= 2;
                continue;
            }
            v => v?,
        };
        // The list itself, or that of the thing asked for.
        let mut at = &mut v;
        for step in name.split('.') {
            at = &mut at[step]
        }
        let (more, next) = (at["pageInfo"]["hasNextPage"] == true, at["pageInfo"]["endCursor"].take());
        if let Json::Array(some) = at["nodes"].take() {
            all.extend(some)
        }
        if !more || all.len() >= most {
            return Ok(all);
        }
        with["after"] = next
    }
}

const ADDED: &str = "query($owner:MetafieldOwnerType!,$first:Int!,$after:String){metafieldDefinitions(ownerType:$owner,first:$first,after:$after){nodes{namespace key name type{name} access{admin} validations{name value} constraints{key}} pageInfo{hasNextPage endCursor}}}";
const MADE: &str = "query($type:String!){metaobjectDefinitionByType(type:$type){name type displayNameKey access{admin} capabilities{publishable{enabled}} fieldDefinitions{key name required type{name} validations{name value}}}}";
const FIELDS: &str = "metafields(first:100){nodes{namespace key type value compareDigest}}";
const VARIANT: &str = "id price compareAtPrice sku availableForSale inventoryQuantity selectedOptions{name value} media(first:1){nodes{id alt mediaContentType preview{image{url}}}} inventoryItem{id tracked}";

/// Only where one variant is asked for: a product can have two thousand of them.
const CODES: &str = "barcodes(first:20){nodes{type value}}";
/// Where it is to be seen, a draft too: `publishedOnPublication` says no of a draft that is.
const SOLD_AT: &str = "resourcePublicationsV2(first:50,onlyPublished:false,catalogType:APP)@include(if:$online){nodes{isPublished publishDate publication{id}}}";

pub fn read(door: &mut Door, rules: &mut Rules, id: &str) -> Result<Read, Trouble> {
    let with = json!({ "id": id, "online": rules.online.is_some() });
    let (name, query) = match kind_of(id) {
        "Product" => ("product", format!("query($id:ID!,$online:Boolean!){{product(id:$id){{id title templateSuffix descriptionHtml vendor productType tags handle status onlineStoreUrl onlineStorePreviewUrl hasOnlyDefaultVariant seo{{title description}} options{{name optionValues{{name}}}} {SOLD_AT} media(first:250){{nodes{{id alt mediaContentType preview{{image{{url}}}}}}}} {FIELDS}}}}}")),
        "ProductVariant" => ("productVariant", format!("query($id:ID!){{productVariant(id:$id){{{VARIANT} {CODES} product{{id title onlineStoreUrl onlineStorePreviewUrl media(first:250){{nodes{{id alt mediaContentType preview{{image{{url}}}}}}}}}} {FIELDS}}}}}")),
        "Collection" => ("collection", format!("query($id:ID!,$online:Boolean!){{collection(id:$id){{id title templateSuffix descriptionHtml handle sortOrder seo{{title description}} image{{url altText}} {SOLD_AT} productsCount{{count}} products(first:100){{nodes{{id title}}}} {FIELDS}}}}}")),
        "Page" => ("page", format!("query($id:ID!){{page(id:$id){{id title templateSuffix body handle isPublished {FIELDS}}}}}")),
        "Article" => ("article", format!("query($id:ID!){{article(id:$id){{id title templateSuffix body summary tags handle isPublished author{{name}} image{{url altText}} blog{{id handle}} {FIELDS}}}}}")),
        "Metaobject" => ("metaobject", "query($id:ID!){metaobject(id:$id){id type displayName handle capabilities{publishable{status}} fields{key type value}}}".into()),
        _ => return Err(Trouble::Refused("type".into(), String::new())),
    };
    // Only what a question names may be given with it.
    let with = if query.contains("$online") { with } else { json!({ "id": id }) };
    let v = door.ask(&query, with)?[name].take();
    if v.is_null() {
        return Err(Trouble::Refused("gone".into(), String::new()));
    }
    let mut r = Read { id: id.into(), title: s(&v["title"]), handle: s(&v["handle"]), suffix: s(&v["templateSuffix"]), ..Read::default() };
    let site = rules.address.trim_end_matches('/').to_string();
    match name {
        "product" => product(door, rules, &mut r, &v)?,
        "productVariant" => variant(door, rules, &mut r, &v)?,
        "collection" => {
            r.list = "collection".into();
            r.address = format!("{site}/collections/{}", s(&v["handle"]));
            r.own("title", "Title", Kind::Text, &v["title"]).needed = true;
            r.own("body", "Description", Kind::Html, &v["descriptionHtml"]);
            r.own("picture", "Picture", Kind::Image, &v["image"]);
            r.own("order", "Order of the products", Kind::Choice(ORDERS.iter().map(|o| (o.0.into(), o.1.into())).collect()), &v["sortOrder"]).needed = true;
            for p in v["products"]["nodes"].as_array().into_iter().flatten() {
                r.about.insert(s(&p["id"]), About { title: s(&p["title"]), ..About::default() });
            }
            let ids: Vec<&Json> = v["products"]["nodes"].as_array().into_iter().flatten().map(|p| &p["id"]).collect();
            // Shopify works some of them out from rules: they are chosen there.
            r.own("products", "Products", Kind::Refs, &json!(ids)).fixed = true;
            seen(&mut r, rules, &v)
        }
        "page" => {
            r.list = "page".into();
            r.address = format!("{site}/pages/{}", s(&v["handle"]));
            r.own("title", "Title", Kind::Text, &v["title"]).needed = true;
            r.own("body", "Text", Kind::Html, &v["body"]);
            r.own("visible", "Visible", Kind::Yes, &v["isPublished"]);
        }
        "article" => {
            r.list = s(&v["blog"]["id"]);
            r.address = format!("{site}/blogs/{}/{}", s(&v["blog"]["handle"]), s(&v["handle"]));
            r.own("title", "Title", Kind::Text, &v["title"]).needed = true;
            r.own("body", "Text", Kind::Html, &v["body"]);
            r.own("summary", "Summary", Kind::Html, &v["summary"]);
            r.own("picture", "Picture", Kind::Image, &v["image"]);
            r.own("author", "Author", Kind::Text, &v["author"]["name"]).needed = true;
            r.own("tags", "Tags", Kind::Tags, &v["tags"]);
            r.own("visible", "Visible", Kind::Yes, &v["isPublished"]);
        }
        _ => made(door, rules, &mut r, &v)?,
    }
    if !matches!(name, "productVariant" | "metaobject") {
        r.own("handle", "Address", Kind::Text, &v["handle"]).needed = true;
        if v["seo"].is_object() {
            r.own("seo_title", "Title for search engines", Kind::Text, &v["seo"]["title"]);
            r.own("seo_description", "Description for search engines", Kind::Text, &v["seo"]["description"]);
        }
    }
    if name != "metaobject" {
        fields(door, rules, &mut r, &v, name)?
    }
    call(door, &mut r)?;
    Ok(r)
}
/// How a collection orders what it shows.
const ORDERS: &[(&str, &str)] = &[
    ("MANUAL", "By hand"), ("BEST_SELLING", "Best selling"), ("MOST_RELEVANT", "Most relevant"), ("ALPHA_ASC", "From A to Z"), ("ALPHA_DESC", "From Z to A"), ("PRICE_ASC", "Price, low to high"),
    ("PRICE_DESC", "Price, high to low"), ("CREATED_DESC", "Newest first"), ("CREATED", "Oldest first"),
];

/// Whether the site shows it, when this key can know.
fn seen(r: &mut Read, rules: &Rules, v: &Json) {
    let Some(online) = &rules.online else { return };
    let there = v["resourcePublicationsV2"]["nodes"].as_array().into_iter().flatten().find(|p| p["publication"]["id"] == online.as_str());
    // A draft has no date, and shows as soon as it is active; what waits for a day has one, chosen at Shopify.
    let waits = there.is_some_and(|p| p["isPublished"] == false && !p["publishDate"].is_null());
    r.own("visible", "Visible", Kind::Yes, &json!(there.is_some() && !waits)).fixed = waits || !rules.may("write_publications")
}
fn product(door: &mut Door, rules: &mut Rules, r: &mut Read, v: &Json) -> Result<(), Trouble> {
    r.list = "product".into();
    r.product = r.id.clone();
    r.address = v["onlineStoreUrl"].as_str().or(v["onlineStorePreviewUrl"].as_str()).unwrap_or_default().into();
    r.own("title", "Title", Kind::Text, &v["title"]).needed = true;
    r.own("body", "Description", Kind::Html, &v["descriptionHtml"]);
    r.media = v["media"]["nodes"].as_array().into_iter().flatten().map(|m| s(&m["id"])).collect();
    let pictures: Vec<String> = v["media"]["nodes"].as_array().into_iter().flatten().filter_map(|m| r.picture(m)).collect();
    r.own("pictures", "Pictures", Kind::Medias, &json!(pictures)).most = Some(250);
    let codes = if v["hasOnlyDefaultVariant"] == true { CODES } else { "" };
    let all = all_pages(door, &format!("query($id:ID!,$first:Int!,$after:String){{product(id:$id){{variants(first:$first,after:$after){{nodes{{{VARIANT} {codes}}} pageInfo{{hasNextPage endCursor}}}}}}}}"), json!({ "id": r.id }), "product.variants", VARIANTS)?;
    if v["hasOnlyDefaultVariant"] == true {
        // Sold in one form: its price is its own, for whoever looks.
        if let Some(one) = all.first() {
            sold(door, rules, r, one)
        }
    } else {
        r.options = v["options"].as_array().into_iter().flatten().map(|o| Options { name: s(&o["name"]), values: o["optionValues"].as_array().into_iter().flatten().map(|v| s(&v["name"])).collect() }).collect();
        r.variants = all.iter().map(|one| form(rules, one)).collect();
    }
    r.own("vendor", "Brand", Kind::Text, &v["vendor"]);
    r.own("type", "Type", Kind::Text, &v["productType"]);
    r.own("tags", "Tags", Kind::Tags, &v["tags"]);
    let states = [("ACTIVE", "Active"), ("DRAFT", "Draft"), ("UNLISTED", "Only with its address"), ("ARCHIVED", "Archived")];
    r.own("status", "Status", Kind::Choice(states.map(|(k, n)| (k.into(), n.into())).into()), &v["status"]).needed = true;
    seen(r, rules, v);
    Ok(())
}
/// A variant as its product shows it.
fn form(rules: &Rules, v: &Json) -> Variant {
    let money = |k: &str| Money::read(v[k].as_str()?, &rules.currency);
    let m = &v["media"]["nodes"][0];
    let picture = m["preview"]["image"]["url"].as_str().map(|u| There { id: s(&m["id"]), address: u.into(), alt: s(&m["alt"]) });
    let price = money("price");
    Variant {
        id: s(&v["id"]),
        options: v["selectedOptions"].as_array().into_iter().flatten().map(|o| (s(&o["name"]), s(&o["value"]))).collect(),
        before: money("compareAtPrice").filter(|b| price.as_ref().is_some_and(|p| b.coins > p.coins)),
        price,
        inherits: if picture.is_none() { vec!["picture".into()] } else { vec![] },
        picture,
        sku: s(&v["sku"]),
        stock: v["inventoryQuantity"].as_i64().filter(|_| v["inventoryItem"]["tracked"] == true),
        sold_out: v["availableForSale"] == false,
        hidden: false,
        waiting: false,
    }
}
/// The fields of what is sold, of a variant or of a product that has only one form.
fn sold(door: &mut Door, rules: &Rules, r: &mut Read, v: &Json) {
    let price = || Kind::Price(rules.currency.clone());
    r.own("price", "Price", price(), &v["price"]).needed = true;
    r.own("before", "Price before the sale", price(), &v["compareAtPrice"]);
    r.own("sku", "Reference", Kind::Text, &v["sku"]);
    // One can have up to twenty: writing them writes them all.
    let codes = v["barcodes"]["nodes"].as_array().cloned().unwrap_or_default();
    r.own("barcode", "Barcodes", Kind::Codes, &codes.iter().map(|c| c["value"].clone()).collect());
    let mut one = Sold { variant: s(&v["id"]), stock: None, codes };
    if v["inventoryItem"]["tracked"] == true {
        // In several places, only their sum is known here: it is changed where the places are.
        if rules.may("write_inventory") {
            let places = "query($id:ID!){inventoryItem(id:$id){inventoryLevels(first:2){nodes{location{id}}}}}";
            if let Ok(l) = door.ask(places, json!({ "id": v["inventoryItem"]["id"] }))
                && let Some([l]) = l["inventoryItem"]["inventoryLevels"]["nodes"].as_array().map(Vec::as_slice)
            {
                one.stock = Some((s(&v["inventoryItem"]["id"]), s(&l["location"]["id"])))
            }
        }
        let f = r.own("stock", "Stock", Kind::Number, &v["inventoryQuantity"]);
        f.fixed = one.stock.is_none();
        f.needed = true
    }
    r.sold = Some(one)
}
fn variant(door: &mut Door, rules: &Rules, r: &mut Read, v: &Json) -> Result<(), Trouble> {
    let p = &v["product"];
    r.product = s(&p["id"]);
    r.list = "variant".into();
    let said: Vec<String> = v["selectedOptions"].as_array().into_iter().flatten().map(|o| s(&o["value"])).collect();
    r.title = format!("{}, {}", s(&p["title"]), said.join(", "));
    r.options = v["selectedOptions"].as_array().into_iter().flatten().map(|o| Options { name: s(&o["name"]), values: vec![s(&o["value"])] }).collect();
    let page = p["onlineStoreUrl"].as_str().or(p["onlineStorePreviewUrl"].as_str()).unwrap_or_default();
    r.address = if page.is_empty() { String::new() } else { format!("{page}{}variant={}", if page.contains('?') { '&' } else { '?' }, r.id.rsplit('/').next().unwrap_or_default()) };
    r.media = p["media"]["nodes"].as_array().into_iter().flatten().map(|m| s(&m["id"])).collect();
    // One of the pictures of its product, most often: all of them can be shown to choose from.
    for m in p["media"]["nodes"].as_array().into_iter().flatten() {
        r.picture(m);
    }
    let own = r.picture(&v["media"]["nodes"][0]);
    sold(door, rules, r, v);
    r.own("picture", "Picture", Kind::Media, &own.map_or(Json::Null, |o| json!(o)));
    Ok(())
}
fn made(door: &mut Door, rules: &mut Rules, r: &mut Read, v: &Json) -> Result<(), Trouble> {
    let kind = s(&v["type"]);
    let d = rules.made(door, &kind)?;
    r.list = format!("metaobject:{kind}");
    r.title = s(&v["displayName"]);
    r.named = s(&d["displayNameKey"]);
    let open = is_open(&d["access"]["admin"]);
    for f in v["fields"].as_array().into_iter().flatten() {
        let def = d["fieldDefinitions"].as_array().into_iter().flatten().find(|d| d["key"] == f["key"]).unwrap_or(&Json::Null);
        let (kind, field) = added(f["type"].as_str().unwrap_or_default(), &def["validations"]);
        let name = def["name"].as_str().filter(|n| !n.is_empty()).map_or_else(|| s(&f["key"]), Into::into);
        r.entries.push(Entry { field: Field { id: s(&f["key"]), name, needed: def["required"] == true, fixed: field.fixed || !open, ..field }, kind, raw: f["value"].clone(), place: Place::Made })
    }
    if d["capabilities"]["publishable"]["enabled"] == true {
        // No field the owner makes begins like this.
        r.own("$visible", "Visible", Kind::Yes, &json!(v["capabilities"]["publishable"]["status"] == "ACTIVE")).fixed = !open
    }
    Ok(())
}
/// Whether another app than the one that made the field may write it.
fn is_open(access: &Json) -> bool {
    access.is_null() || access == "PUBLIC_READ_WRITE"
}
/// The fields added to it: those that are defined, with or without a value, then those that only have one.
fn fields(door: &mut Door, rules: &mut Rules, r: &mut Read, v: &Json, name: &str) -> Result<(), Trouble> {
    let owner = if name == "productVariant" { "PRODUCTVARIANT".into() } else { name.to_ascii_uppercase() };
    let defined = rules.added(door, &owner)?;
    let held: Vec<&Json> = v["metafields"]["nodes"].as_array().into_iter().flatten().collect();
    // What search engines are told of a page or an article is kept in two of them.
    if matches!(name, "page" | "article") {
        for (id, key, said) in [("seo_title", "title_tag", "Title for search engines"), ("seo_description", "description_tag", "Description for search engines")] {
            let one = held.iter().find(|h| h["namespace"] == "global" && h["key"] == key);
            let kind = one.map_or("single_line_text_field".into(), |o| s(&o["type"]));
            let (raw, digest) = one.map_or(Default::default(), |o| (o["value"].clone(), o["compareDigest"].clone()));
            r.entries.push(Entry { field: Field { id: id.into(), name: said.into(), ..Field::default() }, kind: Kind::Text, raw, place: Place::Added("global".into(), key.into(), kind, digest) })
        }
    }
    for d in defined.as_array().into_iter().flatten() {
        let one = held.iter().find(|h| h["namespace"] == d["namespace"] && h["key"] == d["key"]);
        // One that only some categories of products have shows where it has a value.
        if one.is_none() && !d["constraints"]["key"].is_null() {
            continue;
        }
        let kind = s(&d["type"]["name"]);
        let (k, field) = added(&kind, &d["validations"]);
        let (raw, digest) = one.map_or(Default::default(), |o| (o["value"].clone(), o["compareDigest"].clone()));
        let (space, key) = (s(&d["namespace"]), s(&d["key"]));
        r.entries.push(Entry { field: Field { id: format!("{space}.{key}"), name: s(&d["name"]), fixed: field.fixed || !is_open(&d["access"]["admin"]), ..field }, kind: k, raw, place: Place::Added(space, key, kind, digest) })
    }
    for h in held {
        let (space, key) = (s(&h["namespace"]), s(&h["key"]));
        let id = format!("{space}.{key}");
        if r.entry(&id).is_none() && !(space == "global" && matches!(key.as_str(), "title_tag" | "description_tag")) {
            // Nobody described it: an app keeps something there. It is shown, and left alone.
            r.entries.push(Entry { field: Field { id: id.clone(), name: id, fixed: true, ..Field::default() }, kind: Kind::Shown, raw: h["value"].clone(), place: Place::Added(space, key, s(&h["type"]), Json::Null) })
        }
    }
    Ok(())
}

const CALLED: &str = "query($ids:[ID!]!){nodes(ids:$ids){__typename id ...on Product{title featuredMedia{preview{image{url}}}} ...on ProductVariant{displayName} ...on Collection{title} ...on Page{title} ...on Article{title} ...on Metaobject{displayName} ...on MediaImage{alt image{url}} ...on GenericFile{url}}}";
/// Learns the names of what its fields speak of. What is gone has none.
pub fn call(door: &mut Door, r: &mut Read) -> Result<(), Trouble> {
    let ids: BTreeSet<String> = r.entries.iter().flat_map(|e| names(&e.kind, &e.raw)).filter(|i| !r.about.contains_key(i) && !kind_of(i).is_empty()).collect();
    let ids: Vec<String> = ids.into_iter().collect();
    // Kind by kind: one this key does not see would hide the others asked with it.
    for some in ids.chunk_by(|a, b| kind_of(a) == kind_of(b)).flat_map(|c| c.chunks(MANY)) {
        let all = match door.ask(CALLED, json!({ "ids": some })) {
            Ok(v) => v,
            // This key does not see some of them: they keep their number for a name, so that none is lost.
            Err(Trouble::Refused(c, _)) if c == "rights" => {
                r.about.extend(some.iter().map(|i| (i.clone(), About { title: i.clone(), ..About::default() })));
                continue;
            }
            Err(e) => return Err(e),
        };
        for n in all["nodes"].as_array().into_iter().flatten().filter(|n| n.is_object()) {
            let title = n["title"].as_str().or(n["displayName"].as_str()).unwrap_or_default();
            r.about.insert(s(&n["id"]), About { title: plain(title), address: s(if n["image"].is_object() { &n["image"]["url"] } else { &n["url"] }), alt: s(&n["alt"]) });
        }
    }
    Ok(())
}
