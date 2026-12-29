// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The products of a shop made with Squarespace, by its Commerce APIs and a key its owner makes. Squarespace lets no
//! one else at the pages of a site, at its blog, or at how anything looks.
//!
//! It has no drafts and says nothing of who writes: a product is read just before, and only what changed is sent. A
//! picture can only be sent to a product, which would show it at once, so one waits here, whole, with the change.
use super::door::Door;
use super::rich::Dialect;
use super::{Cms, Doc, Form, Kind, Layout, PER_PAGE, Place, Slot, form, fresh, itself, no, usual, usual_raw, uuid};
use crate::book::About;
use crate::model::*;
use crate::{Trouble, s};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use kalka_net::{Net, Verb, encoded};
use serde_json::{Map, Value as Json, json};
use std::collections::BTreeMap;
use std::time::Duration;

const HOST: &str = "api.squarespace.com";
const PRODUCTS: &str = "products";
/// What a variant is, which no list shows by itself.
const VARIANTS: &str = "variants";
/// A picture that is not there yet.
const NEW: &str = "new-";
/// What waits here is written with the change: Squarespace itself takes twice as much.
const LARGEST: usize = 10 << 20;

pub struct Squarespace {
    door: Door,
    currency: String,
    /// Where a new product goes.
    page: String,
    /// Where each page of products begins, by what is looked for.
    pages: BTreeMap<String, Vec<String>>,
    /// What each picture that waited here became, until the change that brings it is whole: a sending that was cut then
    /// goes on with it, and it is nobody else's.
    sent: BTreeMap<String, Sent>,
}
struct Sent {
    product: String,
    image: String,
}
fn all(v: &Json) -> &[Json] {
    v.as_array().map_or(&[], Vec::as_slice)
}
/// A sum it gives as a number, or as words, without the ends a computer gives it.
fn sum(v: &Json) -> Json {
    let n = v["value"].as_f64().or_else(|| v["value"].as_str()?.parse().ok());
    n.map_or(Json::Null, |n| json!(format!("{n:.4}").trim_end_matches('0').trim_end_matches('.')))
}
/// What can change of a variant, or of a product that has a single one.
fn sold(v: &Json) -> Json {
    let p = &v["pricing"];
    let sale = p["onSale"] == true;
    let mut out = json!({ "price": sum(&p[if sale { "salePrice" } else { "basePrice" }]), "before": if sale { sum(&p["basePrice"]) } else { Json::Null } });
    // A gift card is never lowered, and refuses to hear of it.
    if p.get("onSale").is_none() {
        out.as_object_mut().map(|o| o.remove("before"));
    }
    if v.get("sku").is_some() {
        out["sku"] = v["sku"].clone()
    }
    if v["stock"].is_object() {
        out["unlimited"] = json!(v["stock"]["unlimited"] == true);
        out["stock"] = json!(v["stock"]["quantity"].as_i64().unwrap_or(0))
    }
    out
}
fn picture(v: &Json) -> There {
    There { id: s(&v["id"]), address: s(&v["url"]), alt: s(&v["altText"]) }
}
fn options_of(v: &Json, names: &[String]) -> Vec<(String, String)> {
    names.iter().filter_map(|n| Some((n.clone(), s(v["attributes"].get(n)?)))).collect()
}
fn named(p: &Json) -> Vec<String> {
    all(&p["variantAttributes"]).iter().map(s).collect()
}
/// The names and values Squarespace tells a variant apart by.
fn attributes(options: &[(String, String)]) -> Json {
    options.iter().map(|(n, v)| (n.clone(), json!(v))).collect::<Map<_, _>>().into()
}

impl Squarespace {
    pub fn new(net: &Net, home: Option<&str>, key: String) -> Result<Squarespace, Trouble> {
        let own = format!("https://{HOST}");
        let door = Door::new(net, home.unwrap_or(&own), &[HOST], format!("Bearer {}", key.trim()))?;
        Ok(Squarespace { door, currency: String::new(), page: String::new(), pages: BTreeMap::new(), sent: BTreeMap::new() })
    }
    fn put(&self, verb: Verb, path: &str, body: &Json) -> Result<Json, Trouble> {
        Ok(self.door.ask(verb, path, &[], Some(body))?.body)
    }
    fn money(&self, v: &Json, n: &str) -> Json {
        let value = v[n].as_str().and_then(|n| n.parse::<f64>().ok()).unwrap_or(0.0);
        json!({ "currency": self.currency, "value": value })
    }
    /// A price, and the one it had before when it is lowered.
    fn pricing(&self, v: &Json) -> Json {
        if v.get("before").is_none() {
            return json!({ "basePrice": self.money(v, "price") });
        }
        if v["before"].is_null() || s(&v["before"]).is_empty() {
            return json!({ "basePrice": self.money(v, "price"), "onSale": false });
        }
        json!({ "basePrice": self.money(v, "before"), "onSale": true, "salePrice": self.money(v, "price") })
    }
    fn product(&mut self, p: &Json, one: Option<&str>) -> Option<Doc> {
        let id = s(&p["id"]);
        let variants = all(&p["variants"]);
        let names = named(p);
        let version = s(&p["modifiedOn"]);
        if let Some(c) = std::iter::once(p).chain(variants).map(|v| &v["pricing"]).find_map(|v| v["basePrice"]["currency"].as_str()) {
            self.currency = c.into()
        }
        if let Some(one) = one {
            let v = variants.iter().find(|v| v["id"] == one)?;
            let called: Vec<String> = options_of(v, &names).into_iter().map(|o| o.1).collect();
            return Some(Doc { id: format!("{PRODUCTS}/{id}/{one}"), list: VARIANTS.into(), title: format!("{}, {}", s(&p["name"]), called.join(", ")), version, online: true, always: true, content: sold(v), more: p.clone(), ..Doc::default() });
        }
        let mut images = all(&p["images"]).to_vec();
        images.sort_by_key(|i| i["orderIndex"].as_i64().unwrap_or(i64::MAX));
        let images: Vec<Json> = images.iter().filter(|i| !self.sent.values().any(|n| i["id"] == n.image.as_str())).map(|i| json!({ "id": i["id"], "url": i["url"], "altText": s(&i["altText"]) })).collect();
        let mut content = json!({ "name": p["name"], "slug": p["urlSlug"], "description": p["description"], "pictures": images, "tags": all(&p["tags"]), "seo_title": s(&p["seoOptions"]["title"]), "seo_about": s(&p["seoOptions"]["description"]) });
        // A product that is a file has its price itself; one without choices has a single variant.
        let own = if p["pricing"].is_object() { Some(p) } else { variants.first().filter(|_| names.is_empty() && variants.len() == 1) };
        for (n, v) in own.map(sold).unwrap_or_default().as_object().into_iter().flatten() {
            content[n] = v.clone()
        }
        Some(Doc { id: format!("{PRODUCTS}/{id}"), list: PRODUCTS.into(), title: s(&p["name"]), path: p["url"].as_str().map(Into::into), version, online: p["isVisible"] == true, content, more: p.clone(), ..Doc::default() })
    }
    fn asked(&self, ids: &[String]) -> Result<Vec<Json>, Trouble> {
        let with: Vec<String> = ids.iter().map(|i| encoded(i)).collect();
        match self.door.get(&format!("/v2/commerce/products/{}", with.join(","))) {
            Ok(v) => Ok(all(&v.body["products"]).to_vec()),
            // One of them is gone: the others are asked one by one.
            Err(Trouble::Refused(c, _)) if c == "gone" && ids.len() > 1 => {
                let mut out = vec![];
                for i in ids {
                    out.extend(self.asked(std::slice::from_ref(i))?)
                }
                Ok(out)
            }
            Err(Trouble::Refused(c, _)) if c == "gone" => Ok(vec![]),
            Err(e) => Err(e),
        }
    }
    /// Prices, codes and what is left, of a variant or of the only one.
    fn write_sold(&self, id: &str, variant: Option<&str>, was: &Json, to: &Json) -> Result<(), Trouble> {
        let moved = |names: &[&str]| names.iter().any(|n| was[*n] != to[*n]);
        let mut body = json!({});
        if moved(&["price", "before"]) {
            body["pricing"] = self.pricing(to)
        }
        if moved(&["sku"]) {
            body["sku"] = to["sku"].clone()
        }
        if body.as_object().is_some_and(|b| !b.is_empty()) {
            let at = variant.map(|v| format!("/variants/{v}")).unwrap_or_default();
            self.put(Verb::POST, &format!("/v2/commerce/products/{id}{at}"), &body)?;
        }
        match variant {
            Some(v) if moved(&["unlimited", "stock"]) => self.restock(v, to),
            _ => Ok(()),
        }
    }
    fn restock(&self, variant: &str, to: &Json) -> Result<(), Trouble> {
        let body = if to["unlimited"] == true { json!({ "setUnlimitedOperations": [variant] }) } else { json!({ "setFiniteOperations": [{ "variantId": variant, "quantity": to["stock"].as_i64().unwrap_or(0) }] }) };
        // The same sending twice is one: it knows it by this.
        self.door.ask(Verb::POST, "/1.0/commerce/inventory/adjustments", &[("idempotency-key", uuid())], Some(&body)).map(drop)
    }
    /// Brings the pictures of a product to these, in this order.
    fn hang(&mut self, id: &str, was: &[Json], to: &[Json]) -> Result<(), Trouble> {
        if was == to && !self.sent.values().any(|n| n.product == id) {
            return Ok(());
        }
        let at = format!("/v2/commerce/products/{id}/images");
        let mut want = vec![];
        for t in to {
            let (own, alt) = (s(&t["id"]), s(&t["altText"]));
            let old = was.iter().find(|w| w["id"] == t["id"]);
            let own = if old.is_some() {
                own
            } else {
                if !self.sent.contains_key(&own) {
                    let there = self.send_picture(&at, &s(&t["url"]))?;
                    self.sent.insert(own.clone(), Sent { product: id.into(), image: there });
                }
                let there = self.sent[&own].image.clone();
                self.settled(&at, &there)?;
                there
            };
            if old.map_or(!alt.is_empty(), |o| s(&o["altText"]) != alt) {
                self.put(Verb::POST, &format!("{at}/{own}"), &json!({ "altText": alt }))?;
            }
            want.push(own)
        }
        for w in was.iter().filter(|w| !to.iter().any(|t| t["id"] == w["id"])) {
            self.door.ask(Verb::DELETE, &format!("{at}/{}", s(&w["id"])), &[], None)?;
        }
        // Those of an earlier sending that nobody wants any more.
        let left: Vec<String> = self.sent.values().filter(|n| n.product == id && !want.contains(&n.image)).map(|n| n.image.clone()).collect();
        for one in left {
            match self.door.ask(Verb::DELETE, &format!("{at}/{one}"), &[], None) {
                Err(Trouble::Refused(c, _)) if c == "gone" => {}
                r => drop(r?),
            }
        }
        // As they are now, whatever an earlier sending did of it.
        let Some(p) = self.asked(&[id.to_string()])?.pop() else { return no("gone") };
        let mut now: Vec<(i64, String)> = all(&p["images"]).iter().map(|i| (i["orderIndex"].as_i64().unwrap_or(i64::MAX), s(&i["id"]))).collect();
        now.sort_by_key(|i| i.0);
        let mut now: Vec<String> = now.into_iter().map(|i| i.1).collect();
        for i in 0..want.len() {
            if now.get(i) == Some(&want[i]) {
                continue;
            }
            let after = if i == 0 { Json::Null } else { json!(want[i - 1]) };
            self.put(Verb::POST, &format!("{at}/{}/order", want[i]), &json!({ "afterImageId": after }))?;
            now.retain(|n| *n != want[i]);
            now.insert(i.min(now.len()), want[i].clone())
        }
        self.sent.retain(|_, n| n.product != id);
        Ok(())
    }
    fn send_picture(&self, at: &str, url: &str) -> Result<String, Trouble> {
        let Some((kind, bytes)) = url.strip_prefix("data:").and_then(|u| u.split_once(";base64,")) else { return no("gone") };
        let Ok(bytes) = STANDARD.decode(bytes) else { return no("value") };
        let cut = format!("kalka{}", fresh());
        let name = format!("image.{}", if kind == "image/jpeg" { "jpg" } else { kind.trim_start_matches("image/") });
        let v = self.door.bytes(Verb::POST, at, &[], Some((&format!("multipart/form-data; boundary={cut}"), form(&[], &name, kind, &bytes, &cut))))?.body;
        let id = s(&v["imageId"]);
        if id.is_empty() { no("gone") } else { Ok(id) }
    }
    fn settled(&self, at: &str, id: &str) -> Result<(), Trouble> {
        // It works on it for a while, and has no place for it before.
        for n in 0..40 {
            match self.door.get(&format!("{at}/{id}/status"))?.body["status"].as_str() {
                Some("ERROR") => return no("value"),
                Some("QUEUED" | "PROCESSING") => kalka_here::thread::sleep(Duration::from_millis(100 + 50 * n)),
                _ => break,
            }
            if self.door.net().is_stopped() {
                return Err(kalka_net::Error::Stopped.into());
            }
        }
        Ok(())
    }
}

impl Cms for Squarespace {
    fn name(&self) -> &'static str {
        "squarespace"
    }
    fn key(&self) -> &'static str {
        "id"
    }
    fn net(&self) -> &Net {
        self.door.net()
    }
    fn place(&mut self) -> Result<Place, Trouble> {
        let site = self.door.get("/1.0/authorization/website")?.body;
        self.currency = s(&site["currency"]);
        let pages = self.door.get("/1.0/commerce/store_pages")?.body;
        let pages = all(&pages["storePages"]);
        self.page = pages.iter().find(|p| p["isEnabled"] == true).or(pages.first()).map(|p| s(&p["id"])).unwrap_or_default();
        self.pages.clear();
        // How many there are in all is nowhere: those of the first page, and one more when there is a second.
        let count = self.rows(PRODUCTS, "", 1)?.1;
        let lists = vec![List { id: PRODUCTS.into(), name: "Products".into(), count, grows: !self.page.is_empty() }];
        Ok(Place { name: s(&site["title"]), address: s(&site["url"]).trim_end_matches('/').into(), tongues: vec![], lists, may: May { write: true, publish: true, upload: true, restyle: false } })
    }
    fn rows(&mut self, _: &str, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        if page == 1 {
            self.pages.remove(search);
        }
        let mut from = self.pages.remove(search).unwrap_or_else(|| vec![String::new()]);
        let (mut out, mut more) = (vec![], false);
        for n in from.len().min(page).. {
            let Some(at) = from.get(n - 1).cloned() else { break };
            // Where a page begins says what was looked for too.
            let ask = if !at.is_empty() { format!("?cursor={}", encoded(&at)) } else if search.is_empty() { String::new() } else { format!("?query={}", encoded(search)) };
            let v = self.door.get(&format!("/v2/commerce/products{ask}"))?.body;
            let next = s(&v["pagination"]["nextPageCursor"]);
            more = v["pagination"]["hasNextPage"] == true && !next.is_empty();
            if more && from.len() == n {
                from.push(next)
            }
            if n == page {
                out = all(&v["products"]).iter().map(|p| Brief { id: format!("{PRODUCTS}/{}", s(&p["id"])), title: s(&p["name"]), draft: p["isVisible"] != true, address: s(&p["url"]), ..Brief::default() }).collect();
                break;
            }
            if !more {
                break;
            }
        }
        self.pages.insert(search.into(), from);
        let known = if more { page * PER_PAGE + 1 } else { (page - 1) * PER_PAGE + out.len() };
        Ok((out, known))
    }
    fn read(&mut self, ids: &[String]) -> Result<Vec<Doc>, Trouble> {
        let parts = |id: &str| -> Option<(String, Option<String>)> {
            let mut p = id.strip_prefix("products/")?.split('/').map(String::from);
            Some((p.next()?, p.next()))
        };
        let mut of: Vec<String> = ids.iter().filter_map(|i| Some(parts(i)?.0)).collect();
        of.dedup();
        let mut found = vec![];
        for some in of.chunks(50) {
            found.extend(self.asked(some)?)
        }
        let mut out = vec![];
        for (p, v) in ids.iter().filter_map(|i| parts(i)) {
            if let Some(one) = found.iter().find(|f| f["id"] == p.as_str()) {
                out.extend(self.product(one, v.as_deref()))
            }
        }
        Ok(out)
    }
    fn layout(&self, content: &Json, list: &str, _: Option<&str>) -> Layout {
        let mut out = Layout::default();
        let mut slot = |id: &str, name: &str, kind: Kind| {
            let mut one = Slot::new(id, name, kind);
            match id {
                "name" => (one.title, one.field.needed) = (true, true),
                "slug" | "seo_title" | "seo_about" | "unlimited" => one.inner = true,
                "sku" => (one.inner, one.field.needed, one.field.most) = (true, true, Some(60)),
                "price" => one.field.needed = true,
                "stock" => (one.field.needed, one.field.least) = (true, Some(0.0)),
                "tags" => one.field.value = Value::Several(vec![], itself(&content[id])),
                _ => {}
            }
            out.slots.push(one)
        };
        if list == PRODUCTS {
            slot("name", "Name", Kind::Text);
            slot("slug", "Slug", Kind::Slug);
            slot("description", "Description", Kind::Rich(Dialect::Html, Json::Null));
            slot("pictures", "Images", Kind::Pictures);
            slot("tags", "Tags", Kind::Several)
        }
        let price = Kind::Price(self.currency.clone());
        for (id, name, kind) in [("price", "Price", price.clone()), ("before", "Compare-at price", price), ("sku", "SKU", Kind::Text), ("unlimited", "Unlimited stock", Kind::Yes), ("stock", "Stock", Kind::Number { words: false, whole: true })] {
            if content.get(id).is_some() && !(id == "stock" && content["unlimited"] == true) {
                slot(id, name, kind)
            }
        }
        if list == PRODUCTS {
            slot("seo_title", "Search title", Kind::Text);
            slot("seo_about", "Search description", Kind::Text)
        }
        out
    }
    fn names(&self, _: &Kind, _: &Json) -> Vec<String> {
        vec![]
    }
    fn called(&mut self, _: &[String]) -> Result<BTreeMap<String, About>, Trouble> {
        Ok(BTreeMap::new())
    }
    fn value(&self, kind: &Kind, like: &Value, raw: &Json, _: &BTreeMap<String, About>) -> (Value, usize) {
        let v = match kind {
            Kind::Slug => Value::Text(s(raw)),
            Kind::Pictures => Value::Pictures(all(raw).iter().map(picture).collect()),
            _ => usual(kind, like, raw).unwrap_or_default(),
        };
        (v, 0)
    }
    fn raw(&self, kind: &Kind, was: &Json, v: &Value, _: &BTreeMap<String, About>) -> Option<Json> {
        Some(match (kind, v) {
            (Kind::Slug, Value::Text(t)) => json!(Some(t).filter(|t| !t.is_empty() && t.chars().all(|c| c.is_alphanumeric() && !c.is_uppercase() || "-_".contains(c)))?),
            (Kind::Pictures, Value::Pictures(to)) => {
                // One that goes away is lost: Squarespace keeps no copy to bring back when the change is undone.
                if all(was).iter().any(|w| !s(&w["id"]).starts_with(NEW) && !to.iter().any(|t| t.id == s(&w["id"]))) {
                    return None;
                }
                let known = |t: &There| t.address.starts_with("data:image/") || all(was).iter().any(|w| s(&w["id"]) == t.id);
                to.iter().map(|t| known(t).then(|| json!({ "id": t.id, "url": t.address, "altText": t.alt }))).collect::<Option<Json>>()?
            }
            _ => usual_raw(kind, was, v)?,
        })
    }
    fn again(&self, block: &Json) -> Json {
        block.clone()
    }
    fn write(&mut self, was: &Doc, content: &Json, _: Option<&Json>, online: bool) -> Result<(), Trouble> {
        let p = &was.more;
        let id = s(&p["id"]);
        if was.list == VARIANTS {
            return self.write_sold(&id, was.id.rsplit('/').next(), &was.content, content);
        }
        let moved = |n: &str| was.content[n] != content[n];
        let mut body = json!({});
        for (ours, theirs) in [("name", "name"), ("slug", "urlSlug"), ("description", "description"), ("tags", "tags")] {
            if moved(ours) {
                body[theirs] = if content[ours].is_null() { json!("") } else { content[ours].clone() }
            }
        }
        if moved("seo_title") || moved("seo_about") {
            body["seoData"] = json!({ "title": s(&content["seo_title"]), "description": s(&content["seo_about"]) })
        }
        if online != was.online {
            body["isVisible"] = json!(online)
        }
        // Its words go last, with whether it is seen: until then nothing half done is shown.
        self.hang(&id, all(&was.content["pictures"]), all(&content["pictures"]))?;
        let one = if p["pricing"].is_object() { None } else { p["variants"][0]["id"].as_str() };
        self.write_sold(&id, one, &was.content, content)?;
        if body.as_object().is_some_and(|b| !b.is_empty()) {
            self.put(Verb::POST, &format!("/v2/commerce/products/{id}"), &body)?;
        }
        Ok(())
    }
    fn make(&mut self, _: &str, title: &str) -> Result<String, Trouble> {
        let variant = json!({ "sku": code(), "pricing": self.pricing(&json!({ "price": "0", "before": null })), "stock": { "quantity": 0, "unlimited": false } });
        let v = self.put(Verb::POST, "/v2/commerce/products", &json!({ "type": "PHYSICAL", "storePageId": self.page, "name": title, "isVisible": false, "variants": [variant] }))?;
        let id = s(&v["id"]);
        if id.is_empty() { no("gone") } else { Ok(format!("{PRODUCTS}/{id}")) }
    }
    fn erase(&mut self, doc: &Doc) -> Result<(), Trouble> {
        let id = s(&doc.more["id"]);
        let at = if doc.list == VARIANTS { format!("/variants/{}", doc.id.rsplit('/').next().unwrap_or_default()) } else { String::new() };
        match self.door.ask(Verb::DELETE, &format!("/v2/commerce/products/{id}{at}"), &[], None) {
            // It is gone, whoever took it away.
            Err(Trouble::Refused(c, _)) if c == "gone" => Ok(()),
            r => r.map(drop),
        }
    }
    fn upload(&mut self, _: &str, kind: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        if bytes.len() > LARGEST || !matches!(kind, "image/jpeg" | "image/png" | "image/gif") {
            return no("value");
        }
        Ok(There { id: format!("{NEW}{}", fresh()), address: format!("data:{kind};base64,{}", STANDARD.encode(bytes)), alt: alt.into() })
    }
    fn whole(&self) -> bool {
        true
    }
    fn left(&self, doc: &Doc) -> bool {
        self.sent.values().any(|n| doc.id.strip_prefix("products/") == Some(&n.product))
    }
    fn add(&mut self, new: &Doc, content: &Json) -> Result<String, Trouble> {
        let id = new.id.split('/').nth(1).unwrap_or_default().to_string();
        let mine: Vec<(String, String)> = all(&new.more["options"]).iter().map(|o| (s(&o[0]), s(&o[1]))).collect();
        let Some(p) = self.asked(std::slice::from_ref(&id))?.pop() else { return no("gone") };
        let names = named(&p);
        let same = all(&p["variants"]).iter().find(|v| options_of(v, &names).iter().all(|o| mine.contains(o)));
        if let Some(v) = same {
            // Its code is ours: it was left by a sending that was cut. Any other is someone's.
            return if v["sku"] == content["sku"] { Ok(format!("{PRODUCTS}/{id}/{}", s(&v["id"]))) } else { no("conflict") };
        }
        let stock = json!({ "quantity": content["stock"], "unlimited": content["unlimited"] });
        let v = self.put(Verb::POST, &format!("/v2/commerce/products/{id}/variants"), &json!({ "attributes": attributes(&mine), "sku": content["sku"], "pricing": self.pricing(content), "stock": stock }))?;
        let one = s(&v["id"]);
        if one.is_empty() { no("gone") } else { Ok(format!("{PRODUCTS}/{id}/{one}")) }
    }
    fn forms(&self, doc: &Doc) -> (Vec<Options>, Vec<Form>) {
        let names = named(&doc.more);
        if doc.list != PRODUCTS || names.is_empty() {
            return Default::default();
        }
        let variants = all(&doc.more["variants"]);
        let mut options: Vec<Options> = names.iter().map(|n| Options { name: n.clone(), values: vec![] }).collect();
        for v in variants {
            for (n, value) in options_of(v, &names) {
                if let Some(o) = options.iter_mut().find(|o| o.name == n && !o.values.contains(&value)) {
                    o.values.push(value)
                }
            }
        }
        let forms = variants.iter().map(|v| {
            let mut content = sold(v);
            let unlimited = content["unlimited"] == true;
            // What it had before it was unlimited says nothing.
            if unlimited {
                content.as_object_mut().map(|c| c.remove("stock"));
            }
            Form { id: format!("{}/{}", doc.id, s(&v["id"])), options: options_of(v, &names), content, picture: v["image"]["id"].is_string().then(|| picture(&v["image"])), currency: self.currency.clone(), online: true, sold_out: false }
        });
        (options, forms.collect())
    }
    fn form(&mut self, doc: &Doc, options: &[(String, String)]) -> Result<Doc, Trouble> {
        let first = all(&doc.more["variants"]).first().map(sold).unwrap_or_default();
        let named: Vec<String> = options.iter().map(|o| encoded(&o.1)).collect();
        // Nobody can buy it before someone says how many there are.
        let content = json!({ "price": first["price"], "before": first["before"], "sku": code(), "unlimited": false, "stock": 0 });
        Ok(Doc { id: format!("{}/{NEW}{}", doc.id, named.join("-")), list: VARIANTS.into(), title: doc.title.clone(), content, more: json!({ "options": options }), ..Doc::default() })
    }
}
/// A code of its own for a new variant, which Squarespace wants each to have.
fn code() -> String {
    format!("SQ{}", &fresh().to_uppercase()[..8])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lowered_price_goes_and_comes_back() {
        let net = Net::new();
        let mut shop = Squarespace::new(&net, None, "k".into()).unwrap();
        shop.currency = "EUR".into();
        for p in [json!({ "basePrice": { "currency": "EUR", "value": 12.5 }, "onSale": false }), json!({ "basePrice": { "currency": "EUR", "value": 20.0 }, "onSale": true, "salePrice": { "currency": "EUR", "value": 15.99 } })] {
            assert_eq!(shop.pricing(&sold(&json!({ "pricing": p }))), p)
        }
        assert_eq!(sum(&json!({ "value": "20.00" })), "20");
    }
}
