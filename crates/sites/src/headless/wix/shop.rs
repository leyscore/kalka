// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The products of the shop of a site, in the catalog Wix calls V3. All the forms of a product are written together,
//! with the number of the product as it was read: Wix refuses them when somebody wrote meanwhile.
use super::*;
use std::fmt::Write as _;

const ASKED: [&str; 8] = ["URL", "CURRENCY", "DESCRIPTION", "MEDIA_ITEMS_INFO", "VARIANT_OPTION_CHOICE_NAMES", "MERCHANT_DATA", "PRODUCT_CHOICES_MEDIA_REFERENCES", "PRODUCT_CHOICES_DISPLAY_IMAGE"];

fn all(v: &Json) -> &[Json] {
    v.as_array().map_or(&[], Vec::as_slice)
}
fn picked(v: &Json, names: &[&str]) -> Json {
    names.iter().filter_map(|n| Some((n.to_string(), v.get(*n).filter(|v| !v.is_null())?.clone()))).collect()
}
/// `12.5` and `12.50` are one price: a sum is written as it was as long as it says the same.
fn amount(v: &Json) -> Json {
    v["amount"].as_str().map_or(Json::Null, |a| json!(a))
}
fn choices(v: &Json) -> Vec<(String, String)> {
    all(&v["choices"]).iter().map(|c| (s(&c["optionChoiceNames"]["optionName"]), s(&c["optionChoiceNames"]["choiceName"]))).collect()
}
/// What can change of a variant. `stock` is there when the shop counts it, `in_stock` when it only says yes or no.
fn sold(v: &Json, stock: &[Json]) -> Json {
    let mut out = json!({ "price": amount(&v["price"]["actualPrice"]), "before": amount(&v["price"]["compareAtPrice"]), "sku": v["sku"], "barcode": v["barcode"] });
    let its: Vec<&Json> = stock.iter().filter(|i| i["variantId"] == v["id"]).collect();
    match its.as_slice() {
        [] => out["in_stock"] = json!(false),
        [i] if i["trackQuantity"] == true => out["stock"] = i["quantity"].clone(),
        [i] => out["in_stock"] = json!(i["inStock"] == true),
        // In several places: which one is not for Kalka to say.
        _ => {}
    }
    out
}
/// The product as it is written: what Wix works out by itself is left out, and refused if it is not.
fn writable(p: &Json) -> (Vec<Json>, Vec<Json>) {
    let sum = |v: &Json| json!({ "amount": v["amount"] });
    let options = all(&p["options"]).iter().map(|o| {
        let mut new = picked(o, &["id", "name", "optionRenderType"]);
        new["choicesSettings"] = json!({ "choices": all(&o["choicesSettings"]["choices"]).iter().map(|c| picked(c, &["choiceId", "name", "choiceType", "colorCode", "media", "displayImage"])).collect::<Vec<_>>() });
        new
    });
    let variants = all(&p["variantsInfo"]["variants"]).iter().map(|v| {
        let mut new = picked(v, &["id", "visible", "sku", "barcode", "physicalProperties"]);
        new["choices"] = all(&v["choices"]).iter().map(|c| json!({ "optionChoiceNames": picked(&c["optionChoiceNames"], &["optionName", "choiceName", "renderType"]) })).collect();
        new["price"] = json!({ "actualPrice": sum(&v["price"]["actualPrice"]) });
        if v["price"]["compareAtPrice"].is_object() {
            new["price"]["compareAtPrice"] = sum(&v["price"]["compareAtPrice"])
        }
        if v["revenueDetails"]["cost"].is_object() {
            new["revenueDetails"] = json!({ "cost": sum(&v["revenueDetails"]["cost"]) })
        }
        if v["digitalProperties"].is_object() {
            let f = &v["digitalProperties"]["digitalFile"];
            new["digitalProperties"] = if f.is_object() { json!({ "digitalFile": { "id": f["id"] } }) } else { json!({}) }
        }
        if let Some(p) = new["physicalProperties"]["pricePerUnit"].as_object_mut() {
            p.remove("value");
        }
        new
    });
    (options.collect(), variants.collect())
}
/// Brings into a variant what changed of it.
fn priced(v: &mut Json, new: &Map<String, Json>) {
    for (n, to) in new {
        match n.as_str() {
            "price" => v["price"]["actualPrice"] = json!({ "amount": to }),
            "before" if to.is_null() => drop(v["price"].as_object_mut().map(|p| p.remove("compareAtPrice"))),
            "before" => v["price"]["compareAtPrice"] = json!({ "amount": to }),
            // Empty, and not absent, which could be read as no change.
            "sku" | "barcode" => v[n] = if to.is_null() { json!("") } else { to.clone() },
            _ => {}
        }
    }
}
fn has(options: &mut Vec<Json>, name: &str, value: &str) {
    if let Some(o) = options.iter_mut().find(|o| o["name"] == name)
        && let Some(c) = o["choicesSettings"]["choices"].as_array_mut()
        && !c.iter().any(|c| c["name"] == value)
    {
        c.push(json!({ "name": value, "choiceType": "CHOICE_TEXT" }))
    }
}

impl Wix {
    pub(super) fn shop(&mut self) -> Result<List, Trouble> {
        self.old = match self.door.get("/stores/v3/provision/version")?.body["catalogVersion"].as_str() {
            Some("V3_CATALOG") => false,
            Some("V1_CATALOG") => true,
            // There is no shop.
            _ => return no("gone"),
        };
        let count = if self.old { self.old_products("", 1)?.1 } else { self.door.look("/stores/v3/products/count", &json!({}))?["count"].as_u64().unwrap_or(0) as usize };
        Ok(List { id: PRODUCTS.into(), name: "Products".into(), count, grows: true })
    }
    /// One page after the other: Wix only says where the next one begins.
    pub(super) fn products(&mut self, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        if page == 1 {
            self.pages.remove(search);
        }
        let mut from = self.pages.remove(search).unwrap_or_else(|| vec![String::new()]);
        let (mut out, mut more) = (vec![], true);
        for n in from.len().min(page).. {
            let Some(at) = from.get(n - 1).cloned() else { break };
            let mut paging = json!({ "limit": PER_PAGE });
            if !at.is_empty() {
                paging["cursor"] = json!(at)
            }
            let (path, mut ask) = if search.is_empty() { ("query", json!({ "query": { "cursorPaging": paging } })) } else { ("search", json!({ "search": { "search": { "expression": search }, "cursorPaging": paging } })) };
            ask["fields"] = json!(["URL"]);
            let v = self.door.look(&format!("/stores/v3/products/{path}"), &ask)?;
            let next = s(&v["pagingMetadata"]["cursors"]["next"]);
            more = v["pagingMetadata"]["hasNext"] == true && !next.is_empty();
            if more && from.len() == n {
                from.push(next)
            }
            if n == page {
                out = all(&v["products"]).iter().map(|p| Brief { id: format!("{PRODUCTS}/{}", s(&p["id"])), title: s(&p["name"]), draft: p["visible"] == false, address: address(&p["url"]).unwrap_or_default(), ..Brief::default() }).collect();
                break;
            }
            if !more {
                break;
            }
        }
        self.pages.insert(search.into(), from);
        // How many there are is only said for all of them.
        let many = if search.is_empty() { self.door.look("/stores/v3/products/count", &json!({}))?["count"].as_u64().unwrap_or(0) as usize } else { 0 };
        let known = (page - 1) * PER_PAGE + out.len() + (more && !out.is_empty()) as usize;
        Ok((out, many.max(known)))
    }
    fn stock(&self, id: &str) -> Result<Vec<Json>, Trouble> {
        let (mut out, mut paging) = (vec![], json!({ "limit": AT_ONCE }));
        loop {
            let mut v = self.door.look("/stores/v3/inventory-items/query", &json!({ "query": { "filter": { "productId": { "$in": [id] } }, "cursorPaging": paging } }))?;
            out.extend(v["inventoryItems"].as_array_mut().map(std::mem::take).unwrap_or_default());
            let next = s(&v["pagingMetadata"]["cursors"]["next"]);
            if v["pagingMetadata"]["hasNext"] != true || next.is_empty() {
                return Ok(out);
            }
            paging = json!({ "limit": AT_ONCE, "cursor": next })
        }
    }
    fn asked(&self, id: &str) -> Result<Option<Json>, Trouble> {
        let mut path = format!("/stores/v3/products/{}?", encoded(id));
        for (i, f) in ASKED.iter().enumerate() {
            let _ = write!(path, "{}fields={f}", if i > 0 { "&" } else { "" });
        }
        match self.door.get(&path) {
            Ok(mut v) => Ok(Some(v.body["product"].take()).filter(|p| p["id"].is_string())),
            Err(Trouble::Refused(c, _)) if c == "gone" => Ok(None),
            Err(e) => Err(e),
        }
    }
    /// A product, or one of its variants when the name goes on with a second number.
    pub(super) fn product(&mut self, id: &str) -> Result<Option<Doc>, Trouble> {
        let (id, one) = id.split_once('/').map_or((id, None), |(p, v)| (p, Some(v)));
        let Some(p) = self.asked(id)? else { return Ok(None) };
        let stock = self.stock(id)?;
        if let Some(c) = p["currency"].as_str().filter(|c| !c.is_empty()) {
            self.currency = c.into()
        }
        let variants = all(&p["variantsInfo"]["variants"]);
        let version = s(&p["revision"]);
        if let Some(one) = one {
            let Some(v) = variants.iter().find(|v| v["id"] == one) else { return Ok(None) };
            let names: Vec<String> = choices(v).into_iter().map(|c| c.1).collect();
            let title = format!("{}, {}", s(&p["name"]), names.join(", "));
            return Ok(Some(Doc { id: format!("{PRODUCTS}/{id}/{one}"), list: VARIANTS.into(), title, version, online: v["visible"] != false, content: sold(v, &stock), more: json!({ "product": p, "stock": stock }), ..Doc::default() }));
        }
        let (title, about) = told(&p["seoData"]);
        // Films are not to be lost: a gallery that has some is only shown.
        let media = all(&p["media"]["itemsInfo"]["items"]);
        let films = media.iter().any(|m| m["mediaType"].as_str().is_some_and(|t| t != "IMAGE"));
        let mut content = json!({ "name": p["name"], "slug": p["slug"], "description": p["description"], "ribbon": p["ribbon"]["name"], "seo_title": title, "seo_about": about });
        content[if films { "films" } else { "pictures" }] = media.iter().map(known).collect();
        if let ([], [v]) = (all(&p["options"]), variants) {
            for (n, v) in sold(v, &stock).as_object().into_iter().flatten() {
                content[n] = v.clone()
            }
        }
        Ok(Some(Doc { id: format!("{PRODUCTS}/{id}"), list: PRODUCTS.into(), title: s(&p["name"]), path: address(&p["url"]), version, online: p["visible"] != false, content, more: json!({ "product": p, "stock": stock }), ..Doc::default() }))
    }
    pub(super) fn product_layout(&self, content: &Json, list: &str) -> Layout {
        let mut out = Layout::default();
        if list == PRODUCTS {
            let name = slot(&mut out, "name", "Name", Kind::Text);
            (name.title, name.field.needed, name.field.most) = (true, true, Some(80));
            let slug = slot(&mut out, "slug", "Slug", Kind::Slug);
            // The older shop makes it of the name.
            (slug.inner, slug.field.fixed) = (true, self.old);
            // The older shop has it as HTML.
            slot(&mut out, "description", "Description", Kind::Rich(if self.old { Dialect::Html } else { Dialect::Wix }, Json::Null));
            if content.get("pictures").is_some() {
                slot(&mut out, "pictures", "Images", Kind::Pictures).field.most = Some(50)
            }
            slot(&mut out, "ribbon", "Ribbon", Kind::Text).field.most = Some(30);
        }
        let price = Kind::Price(self.currency.clone());
        for (id, name, kind) in [("price", "Price", price.clone()), ("before", "Compare-at price", price), ("sku", "SKU", Kind::Text), ("barcode", "Barcode", Kind::Text), ("stock", "Stock", Kind::Number { words: false, whole: true }), ("in_stock", "In stock", Kind::Yes)] {
            if content.get(id).is_some() {
                let one = slot(&mut out, id, name, kind);
                match id {
                    "price" => one.field.needed = true,
                    "stock" => (one.field.needed, one.field.least) = (true, Some(0.0)),
                    "sku" | "barcode" => (one.inner, one.field.most) = (true, Some(40)),
                    _ => {}
                }
            }
        }
        if list == PRODUCTS {
            for_search(&mut out)
        }
        out
    }
    pub(super) fn product_forms(&self, doc: &Doc) -> (Vec<Options>, Vec<Form>) {
        let p = &doc.more["product"];
        let options: Vec<Options> = all(&p["options"]).iter().map(|o| Options { name: s(&o["name"]), values: all(&o["choicesSettings"]["choices"]).iter().map(|c| s(&c["name"])).collect() }).collect();
        if options.is_empty() {
            return Default::default();
        }
        let stock = all(&doc.more["stock"]);
        let forms = all(&p["variantsInfo"]["variants"]).iter().map(|v| Form {
            id: format!("{}/{}", doc.id, s(&v["id"])),
            options: choices(v),
            content: sold(v, stock),
            picture: picture(&v["media"]),
            currency: self.currency.clone(),
            online: v["visible"] != false,
            sold_out: !stock.iter().any(|i| i["variantId"] == v["id"] && (i["inStock"] == true || i["quantity"].as_i64().is_some_and(|q| q > 0))),
        });
        (options, forms.collect())
    }
    /// Writes a product as it was read with these changes: a number that is not the last one is refused.
    fn send_product(&self, p: &Json, new: Json) -> Result<Json, Trouble> {
        let mut body = json!({ "id": p["id"], "revision": p["revision"] });
        for (n, v) in new.as_object().into_iter().flatten() {
            body[n] = v.clone()
        }
        let v = self.put(Verb::PATCH, &format!("/stores/v3/products/{}", s(&p["id"])), &json!({ "product": body, "fields": ["VARIANT_OPTION_CHOICE_NAMES"] })).map_err(late)?;
        Ok(v["product"].clone())
    }
    pub(super) fn write_product(&mut self, was: &Doc, content: &Json, online: bool) -> Result<(), Trouble> {
        let p = &was.more["product"];
        let new = changed(&was.content, content);
        let mut body = json!({});
        let one = (was.list == VARIANTS).then(|| was.id.rsplit('/').next().unwrap_or_default());
        let (options, mut variants) = writable(p);
        if new.keys().any(|n| matches!(n.as_str(), "price" | "before" | "sku" | "barcode")) || one.is_some() && online != was.online {
            let v = match one {
                Some(i) => variants.iter_mut().find(|v| v["id"] == i),
                None => variants.first_mut(),
            };
            let Some(v) = v else { return no("gone") };
            priced(v, &new);
            if one.is_some() {
                v["visible"] = json!(online)
            }
            body = json!({ "options": options, "variantsInfo": { "variants": variants } })
        }
        if one.is_none() {
            for (n, v) in &new {
                match n.as_str() {
                    "name" | "slug" => body[n] = v.clone(),
                    "description" => body[n] = if v.is_null() { json!({ "nodes": [] }) } else { v.clone() },
                    "ribbon" => body[n] = if s(v).is_empty() { Json::Null } else { json!({ "name": v }) },
                    "pictures" => body["media"] = json!({ "itemsInfo": { "items": all(v).iter().map(|v| written(v, Shape::Number)).collect::<Vec<_>>() } }),
                    "seo_title" | "seo_about" => body["seoData"] = telling(&p["seoData"], &s(&content["seo_title"]), &s(&content["seo_about"])),
                    _ => {}
                }
            }
            if online != was.online {
                body["visible"] = json!(online)
            }
        }
        if body.as_object().is_some_and(|b| !b.is_empty()) {
            self.send_product(p, body)?;
        }
        let first = s(&all(&p["variantsInfo"]["variants"]).first().unwrap_or(&Json::Null)["id"]);
        self.restock(p, one.unwrap_or(&first), &new, all(&was.more["stock"]))
    }
    /// The stock is another thing at Wix, with a number of its own.
    fn restock(&self, p: &Json, variant: &str, new: &Map<String, Json>, stock: &[Json]) -> Result<(), Trouble> {
        let to = match (new.get("stock"), new.get("in_stock")) {
            (Some(n), _) if n.is_number() => json!({ "trackQuantity": true, "quantity": n }),
            (_, Some(y)) if y.is_boolean() => json!({ "trackQuantity": false, "inStock": y }),
            _ => return Ok(()),
        };
        let mut item = to;
        let how = match stock.iter().find(|i| i["variantId"] == variant) {
            Some(i) => {
                (item["id"], item["revision"]) = (i["id"].clone(), i["revision"].clone());
                "update"
            }
            None => {
                (item["productId"], item["variantId"]) = (p["id"].clone(), json!(variant));
                "create"
            }
        };
        let items = if how == "update" { json!([{ "inventoryItem": item }]) } else { json!([item]) };
        let mut body = json!({ "inventoryItems": items, "returnEntity": true });
        if how == "update" {
            body["reason"] = json!("MANUAL")
        }
        let v = self.put(Verb::POST, &format!("/stores/v3/bulk/inventory-items/{how}"), &body)?;
        // It answers that all is well even when nothing was done.
        let r = &v["results"][0]["itemMetadata"];
        if r["success"] == true {
            return Ok(());
        }
        let e = &r["error"];
        Err(Trouble::Refused(if e["code"] == "INVALID_REVISION" { "version" } else { "value" }.into(), s(&e["description"])))
    }
    pub(super) fn new_variant(&mut self, doc: &Doc, options: &[(String, String)]) -> Result<Doc, Trouble> {
        let first = self.product_forms(doc).1.into_iter().next().unwrap_or_default();
        // It is told apart by its options until Wix gives it a number.
        let named: Vec<String> = options.iter().map(|o| encoded(&o.1)).collect();
        Ok(Doc { id: format!("{}/new-{}", doc.id, named.join("-")), list: VARIANTS.into(), title: doc.title.clone(), content: json!({ "price": first.content["price"], "before": first.content["before"], "sku": null, "barcode": null, "in_stock": false }), more: json!({ "options": options }), ..Doc::default() })
    }
    pub(super) fn add_variant(&mut self, new: &Doc, content: &Json) -> Result<String, Trouble> {
        let id = new.id.split('/').nth(1).unwrap_or_default().to_string();
        let Some(p) = self.asked(&id)? else { return no("gone") };
        let mine: Vec<(String, String)> = all(&new.more["options"]).iter().map(|o| (s(&o[0]), s(&o[1]))).collect();
        let is = |v: &&Json| choices(v).len() == mine.len() && choices(v).iter().all(|c| mine.contains(c));
        let find = |p: &Json| all(&p["variantsInfo"]["variants"]).iter().find(is).cloned();
        let there = match find(&p) {
            // Left by a sending that was cut, when it says just that; another person's otherwise.
            Some(v) if ["price", "before", "sku", "barcode"].iter().all(|n| s(&sold(&v, &[])[n]) == s(&content[n]) || same_sum(&sold(&v, &[])[n], &content[n])) => v,
            Some(_) => return no("conflict"),
            None => {
                let (mut options, mut variants) = writable(&p);
                if options.len() != mine.len() || !mine.iter().all(|m| options.iter().any(|o| o["name"] == m.0.as_str())) {
                    return no("conflict");
                }
                for (n, v) in &mine {
                    has(&mut options, n, v)
                }
                let kind = |n: &str| options.iter().find(|o| o["name"] == n).map(|o| o["optionRenderType"].clone()).unwrap_or_default();
                let choices: Vec<Json> = mine.iter().map(|(n, v)| json!({ "optionChoiceNames": { "optionName": n, "choiceName": v, "renderType": kind(n) } })).collect();
                let mut v = json!({ "visible": true, "choices": choices, "price": {} });
                if variants.first().is_some_and(|f| f["physicalProperties"].is_object()) {
                    v["physicalProperties"] = json!({})
                }
                priced(&mut v, &content.as_object().cloned().unwrap_or_default().into_iter().filter(|v| !v.1.is_null()).collect());
                variants.push(v);
                let saved = self.send_product(&p, json!({ "options": options, "variantsInfo": { "variants": variants } }))?;
                match find(&saved) {
                    Some(v) => v,
                    None => find(&self.asked(&id)?.unwrap_or_default()).ok_or(Trouble::Refused("gone".into(), String::new()))?,
                }
            }
        };
        let one = s(&there["id"]);
        if content["in_stock"] == true {
            let stock = self.stock(&id)?;
            self.restock(&p, &one, &[("in_stock".to_string(), json!(true))].into_iter().collect(), &stock)?
        }
        Ok(format!("{PRODUCTS}/{id}/{one}"))
    }
    /// The choices only this one had go with it.
    pub(super) fn erase_variant(&mut self, doc: &Doc) -> Result<(), Trouble> {
        let p = &doc.more["product"];
        let one = doc.id.rsplit('/').next().unwrap_or_default();
        let gone: Vec<(String, String)> = all(&p["variantsInfo"]["variants"]).iter().filter(|v| v["id"] == one).flat_map(choices).collect();
        let (mut options, mut variants) = writable(p);
        variants.retain(|v| v["id"] != one);
        let left: Vec<(String, String)> = variants.iter().flat_map(choices).collect();
        for o in &mut options {
            let name = s(&o["name"]);
            if let Some(c) = o["choicesSettings"]["choices"].as_array_mut() {
                c.retain(|c| {
                    let own = (name.clone(), s(&c["name"]));
                    !gone.contains(&own) || left.contains(&own)
                })
            }
        }
        self.send_product(p, json!({ "options": options, "variantsInfo": { "variants": variants } })).map(drop)
    }
    pub(super) fn make_product(&mut self, title: &str) -> Result<String, Trouble> {
        let v = self.put(Verb::POST, "/stores/v3/products", &json!({ "product": { "name": title, "productType": "PHYSICAL", "physicalProperties": {}, "visible": false, "variantsInfo": { "variants": [{ "price": { "actualPrice": { "amount": "0" } }, "physicalProperties": {} }] } } }))?;
        let id = s(&v["product"]["id"]);
        if id.is_empty() { no("gone") } else { Ok(format!("{PRODUCTS}/{id}")) }
    }
}
fn same_sum(a: &Json, b: &Json) -> bool {
    let sum = |v: &Json| v.as_str().and_then(|v| v.parse::<f64>().ok());
    sum(a).is_some() && sum(a) == sum(b)
}
/// A product somebody wrote since it was read is refused in words of its own.
fn late(e: Trouble) -> Trouble {
    match e {
        Trouble::Refused(c, w) if c == "value" && w.to_lowercase().contains("revision") => Trouble::Refused("version".into(), w),
        e => e,
    }
}
