// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The products of a shop that Wix has not brought to its newer catalog yet, which it calls V1. Its prices are numbers,
//! a lowered one is a discount on the whole product, and its variants come of all its options by themselves.
use super::*;

/// The variant a product without any is, for its stock.
const ITSELF: &str = "00000000-0000-0000-0000-000000000000";

fn all(v: &Json) -> &[Json] {
    v.as_array().map_or(&[], Vec::as_slice)
}
/// A price without the ends a computer gives it: 0.1 + 0.2 is 0.3.
fn sum(n: f64) -> String {
    let t = format!("{n:.4}");
    t.trim_end_matches('0').trim_end_matches('.').into()
}
fn price(v: &Json) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.parse().ok())
}
/// Whether each of its variants has a price of its own.
fn apart(p: &Json) -> bool {
    p["manageVariants"] == true && !all(&p["productOptions"]).is_empty()
}
fn counted(out: &mut Json, stock: &Json, tracked: bool) {
    if tracked { out["stock"] = json!(stock["quantity"].as_i64().unwrap_or(0)) } else { out["in_stock"] = json!(stock["inStock"] == true) }
}
fn sold(p: &Json, v: &Json) -> Json {
    let mut out = json!({ "price": price(&v["variant"]["priceData"]["price"]).map(sum), "sku": v["variant"]["sku"] });
    counted(&mut out, &v["stock"], p["stock"]["trackInventory"] == true || v["stock"]["trackQuantity"] == true);
    out
}

impl Wix {
    fn old_ask(&self, query: Json) -> Result<Json, Trouble> {
        self.door.look("/stores-reader/v1/products/query", &json!({ "query": query, "includeVariants": true, "includeHiddenProducts": true, "includeMerchantSpecificData": true }))
    }
    pub(super) fn old_products(&mut self, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        let mut q = json!({ "paging": { "limit": PER_PAGE, "offset": (page - 1) * PER_PAGE }, "sort": "[{\"lastUpdated\":\"desc\"}]" });
        if !search.is_empty() {
            // This one is asked in words.
            q["filter"] = json!(json!({ "name": { "$contains": search } }).to_string())
        }
        let v = self.old_ask(q)?;
        let its = all(&v["products"]);
        let brief = |p: &Json| Brief { id: format!("{PRODUCTS}/{}", s(&p["id"])), title: s(&p["name"]), draft: p["visible"] == false, address: address(&p["productPageUrl"]).unwrap_or_default(), ..Brief::default() };
        let many = v["totalResults"].as_u64().unwrap_or(0) as usize;
        Ok((its.iter().map(brief).collect(), many.max((page - 1) * PER_PAGE + its.len())))
    }
    pub(super) fn old_product(&mut self, id: &str) -> Result<Option<Doc>, Trouble> {
        let (id, one) = id.split_once('/').map_or((id, None), |(p, v)| (p, Some(v)));
        let mut v = self.old_ask(json!({ "filter": json!({ "id": { "$eq": id } }).to_string() }))?;
        let p = v["products"][0].take();
        if p["id"] != id {
            return Ok(None);
        }
        let money = if p["priceData"].is_object() { &p["priceData"] } else { &p["price"] };
        if let Some(c) = money["currency"].as_str().filter(|c| !c.is_empty()) {
            self.currency = c.into()
        }
        let version = s(&p["lastUpdated"]);
        if let Some(one) = one {
            let Some(v) = all(&p["variants"]).iter().find(|v| v["id"] == one).filter(|_| apart(&p)) else { return Ok(None) };
            let names: Vec<String> = v["choices"].as_object().into_iter().flatten().map(|c| s(c.1)).collect();
            let (title, content, online) = (format!("{}, {}", s(&p["name"]), names.join(", ")), sold(&p, v), v["variant"]["visible"] != false);
            return Ok(Some(Doc { id: format!("{PRODUCTS}/{id}/{one}"), list: VARIANTS.into(), title, version, online, content, more: p, ..Doc::default() }));
        }
        let (title, about) = told(&p["seoData"]);
        let media = all(&p["media"]["items"]);
        let films = media.iter().any(|m| !m["image"].is_object());
        let mut content = json!({ "name": p["name"], "slug": p["slug"], "description": p["description"], "ribbon": p["ribbon"], "seo_title": title, "seo_about": about });
        content[if films { "films" } else { "pictures" }] = media.iter().map(|m| json!({ "id": m["id"], "url": m["image"]["url"], "altText": m["image"]["altText"].as_str().unwrap_or_default() })).collect();
        if !apart(&p) {
            let (full, now) = (price(&money["price"]), price(&money["discountedPrice"]));
            let lowered = now.filter(|n| full.is_some_and(|f| *n < f));
            content["price"] = json!(lowered.or(full).map(sum));
            content["before"] = json!(full.filter(|_| lowered.is_some()).map(sum));
            content["sku"] = p["sku"].clone();
            // With options, what is left of each is told apart, and only shown.
            if all(&p["productOptions"]).is_empty() {
                counted(&mut content, &p["stock"], p["stock"]["trackInventory"] == true)
            }
        }
        Ok(Some(Doc { id: format!("{PRODUCTS}/{id}"), list: PRODUCTS.into(), title: s(&p["name"]), path: address(&p["productPageUrl"]), version, online: p["visible"] != false, content, more: p, ..Doc::default() }))
    }
    pub(super) fn old_forms(&self, doc: &Doc) -> (Vec<Options>, Vec<Form>) {
        let p = &doc.more;
        let options = all(&p["productOptions"]).iter().map(|o| Options { name: s(&o["name"]), values: all(&o["choices"]).iter().map(|c| s(c.get("description").filter(|d| d.is_string()).unwrap_or(&c["value"]))).collect() });
        let options: Vec<Options> = options.collect();
        let its = if apart(p) { all(&p["variants"]) } else { &[] };
        let forms = its.iter().map(|v| Form {
            id: format!("{}/{}", doc.id, s(&v["id"])),
            options: options.iter().filter_map(|o| Some((o.name.clone(), s(v["choices"].get(&o.name)?)))).collect(),
            content: sold(p, v),
            picture: None,
            currency: self.currency.clone(),
            online: v["variant"]["visible"] != false,
            sold_out: v["stock"]["inStock"] == false,
        });
        let forms = forms.collect();
        (options, forms)
    }
    pub(super) fn write_old(&mut self, was: &Doc, content: &Json, online: bool) -> Result<(), Trouble> {
        let p = &was.more;
        let new = changed(&was.content, content);
        let id = s(&p["id"]);
        let at = format!("/stores/v1/products/{}", encoded(&id));
        let has = |names: &[&str]| names.iter().any(|n| new.contains_key(*n));
        let number = |n: &str| price(&content[n]);
        if was.list == VARIANTS {
            let one = was.id.rsplit('/').next().unwrap_or_default();
            if has(&["price", "sku"]) || online != was.online {
                let Some(v) = all(&p["variants"]).iter().find(|v| v["id"] == one) else { return no("gone") };
                let mut to = json!({ "choices": v["choices"] });
                if has(&["price"]) {
                    to["price"] = json!(number("price"))
                }
                if has(&["sku"]) {
                    to["sku"] = json!(s(&content["sku"]))
                }
                if online != was.online {
                    to["visible"] = json!(online)
                }
                self.put(Verb::PATCH, &format!("{at}/variants"), &json!({ "variants": [to] }))?;
            }
            return self.recount(p, one, &new);
        }
        let pictures = match new.get("pictures") {
            Some(to) => Some(gallery(&was.content["pictures"], to)?),
            None => None,
        };
        let mut body = json!({});
        for (n, v) in &new {
            match n.as_str() {
                "name" => body[n] = v.clone(),
                "description" | "ribbon" | "sku" => body[n] = json!(s(v)),
                "seo_title" | "seo_about" => body["seoData"] = telling(&p["seoData"], &s(&content["seo_title"]), &s(&content["seo_about"])),
                _ => {}
            }
        }
        if let (true, Some(now)) = (has(&["price", "before"]), number("price")) {
            let before = number("before").filter(|b| *b > now);
            body["priceData"] = json!({ "price": before.unwrap_or(now) });
            body["discount"] = before.map_or(json!({ "type": "NONE", "value": 0 }), |b| json!({ "type": "AMOUNT", "value": sum(b - now).parse::<f64>().unwrap_or(b - now) }));
        }
        if online != was.online {
            body["visible"] = json!(online)
        }
        if body.as_object().is_some_and(|b| !b.is_empty()) {
            self.put(Verb::PATCH, &at, &json!({ "product": body }))?;
        }
        if let Some((gone, came)) = pictures {
            if !came.is_empty() {
                self.put(Verb::POST, &format!("{at}/media"), &json!({ "media": came }))?;
            }
            if !gone.is_empty() {
                self.put(Verb::POST, &format!("{at}/media/delete"), &json!({ "mediaIds": gone }))?;
            }
        }
        let one = all(&p["variants"]).first().and_then(|v| v["id"].as_str()).unwrap_or(ITSELF).to_string();
        self.recount(p, &one, &new)
    }
    fn recount(&self, p: &Json, variant: &str, new: &Map<String, Json>) -> Result<(), Trouble> {
        let (mut one, counts) = match (new.get("stock"), new.get("in_stock")) {
            (Some(n), _) if n.is_number() => (json!({ "quantity": n }), true),
            (_, Some(y)) if y.is_boolean() => (json!({ "inStock": y }), false),
            _ => return Ok(()),
        };
        one["variantId"] = json!(variant);
        // Whether it is counted is said each time: left out, Wix stops counting all of them.
        self.put(Verb::PATCH, &format!("/stores/v2/inventoryItems/product/{}", encoded(&s(&p["id"]))), &json!({ "inventoryItem": { "trackQuantity": counts, "variants": [one] } })).map(drop)
    }
    pub(super) fn make_old(&mut self, title: &str) -> Result<String, Trouble> {
        let v = self.put(Verb::POST, "/stores/v1/products", &json!({ "product": { "name": title, "productType": "physical", "priceData": { "price": 0 }, "visible": false } }))?;
        let id = s(&v["product"]["id"]);
        if id.is_empty() { no("gone") } else { Ok(format!("{PRODUCTS}/{id}")) }
    }
}
/// The pictures that go and those that come. New ones are only taken after the others, and none moves: only the end of
/// the list can change, for it to come back as it was.
fn gallery(was: &Json, to: &Json) -> Result<(Vec<Json>, Vec<Json>), Trouble> {
    let is = |a: &Json, b: &Json| a["url"] == b["url"];
    let stays = all(was).iter().zip(all(to)).take_while(|(w, t)| is(w, t) && w["altText"] == t["altText"]).count();
    let (left, came) = (&all(was)[stays..], &all(to)[stays..]);
    // One that would only move: it cannot, nor could it come back to its place.
    if came.iter().any(|c| all(was).iter().any(|w| is(w, c))) {
        return no("value");
    }
    let gone = left.iter().map(|w| w["id"].clone()).collect();
    let new = |c: &Json| if s(&c["id"]).is_empty() { json!({ "url": c["url"] }) } else { json!({ "mediaId": c["id"] }) };
    Ok((gone, came.iter().map(new).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pictures_go_and_come_but_do_not_move() {
        let p = |i: &str| json!({ "id": i, "url": format!("https://x/{i}"), "altText": "" });
        let (gone, came) = gallery(&json!([p("a"), p("b"), p("c")]), &json!([p("a"), p("b"), p("d")])).unwrap();
        assert_eq!((gone, came), (vec![json!("c")], vec![json!({ "mediaId": "d" })]));
        assert!(gallery(&json!([p("a"), p("b")]), &json!([p("b"), p("a")])).is_err() && gallery(&json!([p("a"), p("b")]), &json!([p("b")])).is_err());
        assert!(gallery(&json!([p("a"), p("b")]), &json!([p("a"), p("d"), p("b")])).is_err());
        assert_eq!((sum(0.1 + 0.2), sum(25.0)), ("0.3".into(), "25".into()));
    }
}
