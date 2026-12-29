// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A shop at Squarespace as the description of its Commerce APIs says it answers, on this computer: its products, their
//! variants, prices, stock and pictures, read, changed, published and put back. Whatever Squarespace would refuse is
//! refused here too, or a trial would say nothing.
mod common;
use common::{Said, ok, server};
use kalka_net::Net;
use kalka_sites::Trouble;
use kalka_sites::headless::{Headless, Tool};
use kalka_sites::model::*;
use serde_json::{Value as Json, json};
use std::sync::{Arc, Mutex};

type Shared = Arc<Mutex<Json>>;
const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 1, 2];

fn no(code: u16, why: &str) -> Said {
    (code, vec![], json!({ "type": "INVALID_REQUEST_ERROR", "message": why }).to_string())
}
fn t(v: &Json) -> &str {
    v.as_str().unwrap_or_default()
}
fn list(v: &Json) -> &[Json] {
    v.as_array().map_or(&[], Vec::as_slice)
}
fn only(v: &Json, all: &[&str]) -> Result<(), Said> {
    match v.as_object().into_iter().flatten().find(|(n, _)| !all.contains(&n.as_str())) {
        Some((n, _)) => Err(no(400, &format!("unknown field {n}"))),
        None => Ok(()),
    }
}
fn param<'a>(line: &'a str, name: &str) -> &'a str {
    line.split(['?', '&']).skip(1).find_map(|p| p.strip_prefix(name)?.strip_prefix('=')).unwrap_or_default()
}
fn euros(n: f64) -> Json {
    json!({ "currency": "EUR", "value": n })
}
fn state() -> Shared {
    let picture = |id: &str, n: usize| json!({ "id": id, "url": format!("https://images.squarespace-cdn.com/{id}.jpg"), "altText": format!("Side {n}"), "orderIndex": n, "originalSize": { "width": 10, "height": 10 }, "availableFormats": ["100w"] });
    let variant = |id: &str, size: &str, price: f64, stock: Json| json!({ "id": id, "sku": format!("SQ{id}"), "pricing": { "basePrice": euros(price), "onSale": false, "salePrice": euros(0.0) }, "stock": stock, "attributes": { "Size": size, "Color": "Red" }, "shippingMeasurements": { "weight": { "unit": "KILOGRAM", "value": 1.0 } } });
    let product = |id: &str, name: &str, kind: &str| json!({ "id": id, "type": kind, "storePageId": "page", "name": name, "description": "<p>Soft.</p>", "url": format!("https://shoes.example/store/p/{id}"), "urlSlug": id, "tags": ["new"], "isVisible": true, "seoOptions": { "title": "", "description": "" }, "images": [], "createdOn": "2026-12-01T00:00:00Z", "modifiedOn": "2026-12-01T00:00:00Z" });
    let mut shoe = product("shoe", "Red shoe", "PHYSICAL");
    shoe["images"] = json!([picture("i2", 1), picture("i1", 0), picture("i3", 2)]);
    shoe["variantAttributes"] = json!(["Size", "Color"]);
    shoe["variants"] = json!([variant("v1", "40", 50.0, json!({ "quantity": 3, "unlimited": false })), variant("v2", "41", 55.5, json!({ "quantity": 9, "unlimited": true }))]);
    let mut bag = product("bag", "Bag", "PHYSICAL");
    let mut one = variant("only", "", 100.0, json!({ "quantity": 4, "unlimited": false }));
    (one["attributes"], one["pricing"]) = (json!({}), json!({ "basePrice": euros(100.0), "onSale": true, "salePrice": euros(80.0) }));
    (bag["variantAttributes"], bag["variants"]) = (json!([]), json!([one]));
    let mut book = product("book", "Book", "DIGITAL");
    (book["pricing"], book["digitalGood"]) = (json!({ "basePrice": euros(12.0), "onSale": false }), json!({ "id": "f", "filename": "book.pdf" }));
    let mut card = product("card", "Card", "GIFT_CARD");
    card["variants"] = json!([{ "id": "c1", "sku": "SQC", "pricing": { "basePrice": euros(25.0) } }]);
    Arc::new(Mutex::new(json!({ "clock": 0, "asked": 0, "cut": "", "seen": {}, "working": {}, "products": [shoe, bag, book, card] })))
}
fn priced(p: &mut Json, new: &Json, whole: bool) -> Result<(), Said> {
    only(new, &["basePrice", "onSale", "salePrice"])?;
    for n in ["basePrice", "salePrice"] {
        if let Some(m) = new.get(n) {
            only(m, &["currency", "value"])?;
            if m["currency"] != "EUR" || !m["value"].is_number() {
                return Err(no(400, "money"));
            }
        }
    }
    if whole && new["basePrice"].is_null() || new["onSale"] == true && new["salePrice"].is_null() {
        return Err(no(400, "a price is missing"));
    }
    for (n, v) in new.as_object().unwrap() {
        p[n] = v.clone()
    }
    Ok(())
}
fn order(p: &mut Json) {
    for (i, m) in p["images"].as_array_mut().unwrap().iter_mut().enumerate() {
        m["orderIndex"] = json!(i)
    }
}
fn does(v: &mut Json, verb: &str, line: &str, body: &Json, head: &str) -> Result<Said, Said> {
    let path = line.split('?').next().unwrap();
    let n = v["clock"].as_u64().unwrap() + 1;
    v["clock"] = json!(n);
    let at = format!("2026-12-26T10:{:02}:{:02}Z", n / 60 % 60, n % 60);
    let parts: Vec<&str> = path.trim_start_matches('/').split('/').skip(3).collect();
    match (verb, path) {
        ("GET", "/1.0/authorization/website") => return Ok(ok(json!({ "id": "w", "siteId": "s", "title": "Shoes", "url": "https://shoes.example/", "currency": "EUR", "language": "fr" }))),
        ("GET", "/1.0/commerce/store_pages") => return Ok(ok(json!({ "storePages": [{ "id": "shut", "title": "Old", "isEnabled": false }, { "id": "page", "title": "Store", "isEnabled": true }], "pagination": { "hasNextPage": false } }))),
        ("POST", "/1.0/commerce/inventory/adjustments") => {
            let key = head.lines().find_map(|l| l.strip_prefix("idempotency-key: ")).map(str::trim).filter(|k| !k.is_empty()).ok_or(no(400, "Idempotency-Key"))?;
            if v["seen"].get(key).is_some() {
                return Ok((204, vec![], String::new()));
            }
            v["seen"][key] = json!(1);
            only(body, &["setFiniteOperations", "setUnlimitedOperations"])?;
            for (id, much) in list(&body["setFiniteOperations"]).iter().map(|o| (&o["variantId"], Some(&o["quantity"]))).chain(list(&body["setUnlimitedOperations"]).iter().map(|o| (o, None))) {
                let one = v["products"].as_array_mut().unwrap().iter_mut().flat_map(|p| p["variants"].as_array_mut().into_iter().flatten()).find(|o| o["id"] == *id && o["stock"].is_object()).ok_or(no(404, "no variant"))?;
                one["stock"]["unlimited"] = json!(much.is_none());
                if let Some(n) = much {
                    one["stock"]["quantity"] = json!(n.as_u64().ok_or(no(400, "a whole number"))?)
                }
            }
            return Ok((204, vec![], String::new()));
        }
        ("GET", "/v2/commerce/products") => {
            let cursor = param(line, "cursor");
            if !cursor.is_empty() && line.contains("query=") {
                return Err(no(400, "a cursor goes alone"));
            }
            let (word, from) = if cursor.is_empty() { (param(line, "query").to_string(), 0) } else { cursor.split_once('.').map(|(w, n)| (w.to_string(), n.parse::<usize>().unwrap())).unwrap() };
            let all: Vec<&Json> = list(&v["products"]).iter().filter(|p| t(&p["name"]).to_lowercase().contains(&word.to_lowercase())).collect();
            let more = all.len() > from + 50;
            return Ok(ok(json!({ "products": all.iter().skip(from).take(50).collect::<Vec<_>>(), "pagination": if more { json!({ "hasNextPage": true, "nextPageCursor": format!("{word}.{}", from + 50), "nextPageUrl": "x" }) } else { json!({ "hasNextPage": false }) } })));
        }
        ("POST", "/v2/commerce/products") => {
            only(body, &["type", "storePageId", "name", "isVisible", "variants"])?;
            if body["storePageId"] != "page" || t(&body["variants"][0]["sku"]).is_empty() {
                return Err(no(400, "incomplete"));
            }
            let mut p = body.clone();
            (p["id"], p["modifiedOn"], p["images"], p["variantAttributes"], p["url"]) = (json!("made"), json!(at), json!([]), json!([]), json!("https://shoes.example/store/p/made"));
            (p["variants"][0]["id"], p["variants"][0]["attributes"]) = (json!("made-v"), json!({}));
            v["products"].as_array_mut().unwrap().push(p.clone());
            return Ok((201, vec![], p.to_string()));
        }
        _ => {}
    }
    if !path.starts_with("/v2/commerce/products/") {
        return Err(no(404, line));
    }
    if (verb, parts.len()) == ("GET", 1) {
        let some: Vec<&str> = parts[0].split([',']).flat_map(|p| p.split("%2C")).collect();
        let found: Vec<&Json> = some.iter().filter_map(|i| list(&v["products"]).iter().find(|p| p["id"] == *i)).collect();
        return if found.len() < some.len() { Err(no(404, "one is not there")) } else { Ok(ok(json!({ "products": found }))) };
    }
    let i = list(&v["products"]).iter().position(|p| p["id"] == parts[0]).ok_or(no(404, "no product"))?;
    if (verb, parts.len()) == ("DELETE", 1) {
        v["products"].as_array_mut().unwrap().remove(i);
        return Ok((204, vec![], String::new()));
    }
    let working = v["working"].clone();
    if (verb, parts.get(3)) == ("GET", Some(&"status")) {
        let left = working[parts[2]].as_u64().unwrap_or(0);
        v["working"][parts[2]] = json!(left.saturating_sub(1));
        return Ok(ok(json!({ "id": parts[2], "status": if left > 0 { "PROCESSING" } else { "READY" } })));
    }
    let made = n;
    let p = &mut v["products"][i];
    p["modifiedOn"] = json!(at);
    let place = |all: &Json, id: &str| list(all).iter().position(|m| m["id"] == id).ok_or(no(404, "not there"));
    let done = match (verb, &parts[1..]) {
        ("POST", []) => {
            only(body, &["name", "description", "urlSlug", "isVisible", "tags", "pricing", "seoData"])?;
            for (n, to) in body.as_object().unwrap() {
                match n.as_str() {
                    "pricing" if p["type"] == "DIGITAL" => priced(&mut p["pricing"], to, false)?,
                    "pricing" => return Err(no(400, "its variants have the price")),
                    "seoData" => p["seoOptions"] = to.clone(),
                    n => p[n] = to.clone(),
                }
            }
            p.clone()
        }
        ("POST", ["variants"]) => {
            only(body, &["attributes", "sku", "pricing", "stock"])?;
            only(&body["stock"], &["quantity", "unlimited"])?;
            if list(&p["variants"]).iter().any(|o| o["attributes"] == body["attributes"] || o["sku"] == body["sku"]) {
                return Err(no(409, "the same variant"));
            }
            let mut one = body.clone();
            one["id"] = json!(format!("v-{made}"));
            p["variants"].as_array_mut().unwrap().push(one.clone());
            one
        }
        ("POST", ["variants", id]) => {
            only(body, &["pricing", "sku"])?;
            let o = place(&p["variants"], id)?;
            let gift = p["type"] == "GIFT_CARD";
            let one = &mut p["variants"][o];
            if let Some(to) = body.get("pricing") {
                if gift && to.get("onSale").is_some() {
                    return Err(no(400, "a gift card is never lowered"));
                }
                priced(&mut one["pricing"], to, false)?
            }
            if let Some(to) = body.get("sku") {
                one["sku"] = to.clone()
            }
            one.clone()
        }
        ("DELETE", ["variants", id]) => {
            let o = place(&p["variants"], id)?;
            if list(&p["variants"]).len() == 1 {
                return Err(no(400, "the last one"));
            }
            p["variants"].as_array_mut().unwrap().remove(o)
        }
        ("POST", ["images"]) => {
            if !head.contains("content-type: multipart/form-data; boundary=") {
                return Err(no(415, "a form"));
            }
            let id = format!("up{made}");
            let n = list(&p["images"]).len();
            p["images"].as_array_mut().unwrap().push(json!({ "id": id, "url": format!("https://images.squarespace-cdn.com/{id}.png"), "altText": "", "orderIndex": n }));
            v["working"][&id] = json!(2);
            return Ok((202, vec![], json!({ "imageId": id }).to_string()));
        }
        ("DELETE", ["images", id]) => {
            let o = place(&p["images"], id)?;
            p["images"].as_array_mut().unwrap().sort_by_key(|m| m["orderIndex"].as_u64());
            let _ = o;
            p["images"].as_array_mut().unwrap().retain(|m| m["id"] != *id);
            order(p);
            json!({})
        }
        ("POST", ["images", id, ..]) if working[*id].as_u64().unwrap_or(0) > 0 => return Err(no(409, "it is still at work on it")),
        ("POST", ["images", id]) => {
            only(body, &["altText"])?;
            let o = place(&p["images"], id)?;
            p["images"][o]["altText"] = body["altText"].clone();
            p["images"][o].clone()
        }
        ("POST", ["images", id, "order"]) => {
            only(body, &["afterImageId"])?;
            p["images"].as_array_mut().unwrap().sort_by_key(|m| m["orderIndex"].as_u64());
            let one = place(&p["images"], id)?;
            let one = p["images"].as_array_mut().unwrap().remove(one);
            let to = if body["afterImageId"].is_null() { 0 } else { place(&p["images"], t(&body["afterImageId"]))? + 1 };
            p["images"].as_array_mut().unwrap().insert(to, one);
            order(p);
            json!({})
        }
        _ => return Err(no(404, line)),
    };
    Ok(ok(done))
}
fn answer(state: &Shared, line: &str, body: &Json, head: &str) -> Said {
    let (verb, at) = line.split_once(' ').unwrap();
    let mut v = state.lock().unwrap();
    v["asked"] = json!(v["asked"].as_u64().unwrap() + 1);
    if !head.contains("authorization: bearer key\r\n") && !head.contains("authorization: Bearer key\r\n") {
        return no(401, "who is it");
    }
    if list(&v["shut"]).iter().any(|s| at.contains(t(s)) && (verb != "GET" || v["reads"] != true)) {
        return no(403, "AUTHORIZATION_ERROR");
    }
    let said = does(&mut v, verb, at, body, head).unwrap_or_else(|e| e);
    // Done, and the line breaks before it says so.
    let cut = t(&v["cut"]).to_string();
    if verb != "GET" && !cut.is_empty() && at.contains(&cut) {
        v["cut"] = json!("");
        return no(500, "the line broke");
    }
    said
}
fn open(state: Shared, name: &str) -> (Headless, Shared) {
    let mine = state.clone();
    let (home, _) = server(move |line, body, head| answer(&mine, line, body, head));
    let book = std::env::temp_dir().join(format!("kalka-squarespace-{}-{name}.json", std::process::id()));
    let _ = std::fs::remove_file(&book);
    (Headless::at(&Net::new(), Tool::Squarespace { key: " key\n".into() }, Some(&home), None, Some(book)).unwrap(), state)
}
fn refused<T: std::fmt::Debug>(r: Result<T, Trouble>, why: &str) {
    assert!(matches!(&r, Err(Trouble::Refused(c, _)) if c == why), "{why}: {r:?}")
}
/// The content alone: the page of the site is not here.
fn page(h: &mut Headless, item: &str) -> Page {
    let mut p = Page::default();
    h.add(&mut p, item).unwrap();
    p
}
fn value(p: &Page, item: &str, id: &str) -> Value {
    p.parts[item].fields.iter().find(|f| f.id == id).unwrap_or_else(|| panic!("{id} in {:?}", p.parts[item].fields.iter().map(|f| &f.id).collect::<Vec<_>>())).value.clone()
}
fn set(item: &str, field: &str, v: Value) -> Edit {
    Edit { on: Origin::Field { item: item.into(), field: field.into() }, what: What::Value(v) }
}
fn send(h: &mut Headless, item: &str, all: &[(&str, Value)]) -> String {
    let p = page(h, item);
    let edits: Vec<Edit> = all.iter().map(|(f, v)| set(item, f, v.clone())).collect();
    h.send(&p, &edits).unwrap().remove(0).done.unwrap().unwrap().id
}
fn text(t: &str) -> Value {
    Value::Text(t.into())
}
fn price(v: &str) -> Value {
    Value::Price(v.into(), "EUR".into())
}
/// What the shop has, without its dates, and its pictures as they are seen.
fn kept(s: &Shared) -> Json {
    let mut all = s.lock().unwrap()["products"].clone();
    for p in all.as_array_mut().unwrap() {
        p["modifiedOn"].take();
        p["images"].as_array_mut().unwrap().sort_by_key(|m| m["orderIndex"].as_u64());
        for v in p["variants"].as_array_mut().into_iter().flatten() {
            // What it was lowered to says nothing once it no longer is.
            if v["pricing"]["onSale"] == false {
                v["pricing"]["salePrice"].take();
            }
            // Nor does how many there were, once they are unlimited.
            if v["stock"]["unlimited"] == true {
                v["stock"]["quantity"].take();
            }
        }
    }
    all
}
fn pictures(s: &Shared) -> Vec<String> {
    list(&kept(s)[0]["images"]).iter().map(|i| t(&i["id"]).to_string()).collect()
}

#[test]
fn a_shop_says_what_it_has() {
    let (mut h, s) = open(state(), "shop");
    let site = h.site().unwrap();
    assert_eq!((site.tool.as_str(), site.name.as_str(), site.address.as_str(), site.lists[0].count), ("squarespace", "Shoes", "https://shoes.example", 4));
    let all = h.list("products", "", 1).unwrap();
    assert_eq!((all.items[0].title.as_str(), all.items[0].address.as_str(), all.items[0].draft), ("Red shoe", "https://shoes.example/store/p/shoe", false));
    assert_eq!(h.list("products", "bag", 1).unwrap().items.len(), 1);
    // Each kind of product has what it can have, and no more.
    let has = |h: &mut Headless, id: &str| h.item(id).unwrap().fields.iter().map(|f| f.id.clone()).filter(|f| ["price", "before", "sku", "stock", "unlimited"].contains(&f.as_str())).collect::<Vec<_>>().join(" ");
    assert_eq!(has(&mut h, "products/shoe"), "");
    assert_eq!(has(&mut h, "products/bag"), "price before sku unlimited stock");
    assert_eq!(has(&mut h, "products/book"), "price before");
    assert_eq!(has(&mut h, "products/card"), "price sku");
    assert_eq!(has(&mut h, "products/shoe/v2"), "price before sku unlimited");
    refused(h.item("products/nothing"), "gone");
    // A key that may only read, or that opens nothing.
    let c = send(&mut h, "products/bag", &[("name", text("Big bag"))]);
    s.lock().unwrap()["shut"] = json!(["/"]);
    s.lock().unwrap()["reads"] = json!(true);
    refused(h.publish(&c, false), "rights");
    assert_eq!(s.lock().unwrap()["products"][1]["name"], "Bag");
    s.lock().unwrap()["reads"] = json!(false);
    refused(h.site(), "rights");
}
#[test]
fn a_product_changes_and_comes_back() {
    let (mut h, s) = open(state(), "product");
    h.site().unwrap();
    let before = kept(&s);
    let id = "products/bag";
    let p = page(&mut h, id);
    assert_eq!((value(&p, id, "price"), value(&p, id, "before"), value(&p, id, "stock"), value(&p, id, "description")), (price("80"), price("100"), Value::Number(Some(4.0)), Value::Rich("<p>Soft.</p>".into())));
    let c = send(&mut h, id, &[("name", text("Big bag")), ("price", price("90.5")), ("before", price("")), ("stock", Value::Number(Some(0.0))), ("sku", text("BAG")), ("description", Value::Rich("<p>Big.</p>".into())), ("seo_title", text("Bags")), ("visible", Value::Yes(false)), ("slug", text("big-bag"))]);
    assert_eq!(kept(&s), before);
    h.publish(&c, false).unwrap();
    {
        let v = s.lock().unwrap();
        let p = &v["products"][1];
        let one = &p["variants"][0];
        assert_eq!((t(&p["name"]), &p["isVisible"], t(&p["seoOptions"]["title"]), t(&p["urlSlug"]), &one["pricing"]["onSale"], &one["pricing"]["basePrice"]["value"], &one["stock"]["quantity"], t(&one["sku"])), ("Big bag", &json!(false), "Bags", "big-bag", &json!(false), &json!(90.5), &json!(0), "BAG"));
        // What Kalka does not show is as it was.
        assert_eq!(one["shippingMeasurements"]["weight"]["value"], 1.0);
    }
    h.undo(&c, false).unwrap();
    assert_eq!(kept(&s), before);
    // A file, a gift card, and a variant.
    for (id, much) in [("products/book", "15"), ("products/card", "30"), ("products/shoe/v2", "60")] {
        let c = send(&mut h, id, &[("price", price(much))]);
        h.publish(&c, false).unwrap();
        assert_eq!(value(&page(&mut h, id), id, "price"), price(much));
        h.undo(&c, false).unwrap();
        assert_eq!(kept(&s), before, "{id}");
    }
    for (id, no) in [("products/shoe/v1", true), ("products/shoe/v2", false)] {
        let c = send(&mut h, id, &[("unlimited", Value::Yes(no))]);
        h.publish(&c, false).unwrap();
        assert_ne!(kept(&s), before);
        h.undo(&c, false).unwrap();
        assert_eq!(kept(&s), before, "{id}");
    }
}
#[test]
fn pictures_wait_here_then_go_in_their_order() {
    let (mut h, s) = open(state(), "pictures");
    h.site().unwrap();
    let before = kept(&s);
    let id = "products/shoe";
    let Value::Pictures(all) = value(&page(&mut h, id), id, "pictures") else { panic!() };
    assert_eq!(all.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["i1", "i2", "i3"]);
    let (one, two) = (h.upload("a.png", PNG, "New").unwrap(), h.upload("b.png", PNG, "").unwrap());
    assert!(one.address.starts_with("data:image/png;base64,") && one.id != two.id);
    let mut turned = all[2].clone();
    turned.alt = "Sole".into();
    let c = send(&mut h, id, &[("pictures", Value::Pictures(vec![one.clone(), turned.clone(), all[0].clone(), two.clone(), all[1].clone()])), ("name", text("Blue shoe"))]);
    assert_eq!(kept(&s), before);
    h.publish(&c, false).unwrap();
    let now = pictures(&s);
    assert_eq!((now.len(), &now[1], &now[2], &now[4]), (5, &"i3".into(), &"i1".into(), &"i2".into()));
    assert_eq!((&kept(&s)[0]["images"][0]["altText"], &kept(&s)[0]["images"][1]["altText"]), (&json!("New"), &json!("Sole")));
    h.undo(&c, false).unwrap();
    assert_eq!(kept(&s), before);
    // One that is there cannot go: nothing could bring it back.
    let p = page(&mut h, id);
    refused(h.send(&p, &[set(id, "pictures", Value::Pictures(vec![all[0].clone()]))]), "value");
    assert_eq!(kept(&s), before);
    // Cut at each step, it goes on with the pictures that are already there, or takes them away again.
    let want = vec![two.clone(), all[1].clone(), all[0].clone(), one.clone(), all[2].clone()];
    for goes in [true, false] {
        for at in ["/order", "/images/up", "/products/shoe"] {
            let c = send(&mut h, id, &[("pictures", Value::Pictures(want.clone())), ("name", text("Blue shoe"))]);
            if at == "/products/shoe" {
                // The pictures got there, and the words were refused.
                s.lock().unwrap()["cut"] = json!("/order");
            } else {
                s.lock().unwrap()["cut"] = json!(at);
            }
            assert!(h.publish(&c, false).is_err(), "{at}");
            if goes {
                h.publish(&c, false).unwrap_or_else(|e| panic!("{at}: {e:?}"));
                let now = pictures(&s);
                assert_eq!((now.len(), &now[1], &now[2], &now[4]), (5, &"i2".into(), &"i1".into(), &"i3".into()), "{at}");
                h.undo(&c, false).unwrap();
            } else {
                h.discard(&c).unwrap_or_else(|e| panic!("{at}: {e:?}"))
            }
            assert_eq!(kept(&s), before, "{at} {goes}");
        }
    }
}
#[test]
fn what_others_write_at_squarespace_is_never_lost() {
    let (mut h, s) = open(state(), "others");
    h.site().unwrap();
    let c = send(&mut h, "products/bag", &[("name", text("Big bag"))]);
    // Elsewhere in it: it stays.
    s.lock().unwrap()["products"][1]["description"] = json!("<p>Theirs</p>");
    h.publish(&c, false).unwrap();
    assert_eq!(s.lock().unwrap()["products"][1]["description"], "<p>Theirs</p>");
    h.undo(&c, false).unwrap();
    let c = send(&mut h, "products/bag", &[("name", text("Big bag"))]);
    s.lock().unwrap()["products"][1]["name"] = json!("Their bag");
    refused(h.publish(&c, false), "conflict");
    assert_eq!(s.lock().unwrap()["products"][1]["name"], "Their bag");
    h.publish(&c, true).unwrap();
    assert_eq!(s.lock().unwrap()["products"][1]["name"], "Big bag");
    // Somebody bought one meanwhile.
    let c = send(&mut h, "products/shoe/v1", &[("stock", Value::Number(Some(10.0)))]);
    s.lock().unwrap()["products"][0]["variants"][0]["stock"]["quantity"] = json!(2);
    refused(h.publish(&c, false), "conflict");
}
#[test]
fn a_sending_that_is_cut_at_squarespace_is_finished() {
    let (mut h, s) = open(state(), "cut");
    h.site().unwrap();
    let before = kept(&s);
    for at in ["variants/only", "inventory", "products/bag"] {
        let c = send(&mut h, "products/bag", &[("name", text("Big bag")), ("price", price("70")), ("stock", Value::Number(Some(1.0)))]);
        s.lock().unwrap()["cut"] = json!(at);
        assert!(h.publish(&c, false).is_err(), "{at}");
        h.publish(&c, false).unwrap_or_else(|e| panic!("{at}: {e:?}"));
        assert_eq!(s.lock().unwrap()["products"][1]["name"], "Big bag");
        h.undo(&c, false).unwrap();
        assert_eq!(kept(&s), before, "{at}");
    }
}
#[test]
fn a_product_and_a_variant_are_added_and_taken_away() {
    let (mut h, s) = open(state(), "new");
    h.site().unwrap();
    let before = kept(&s);
    let c = h.create("products", "Hat").unwrap();
    assert!(h.list("products", "Hat", 1).unwrap().items[0].draft);
    send(&mut h, &c.item, &[("price", price("10")), ("stock", Value::Number(Some(5.0)))]);
    h.publish(&c.id, false).unwrap();
    assert!(!h.list("products", "Hat", 1).unwrap().items[0].draft);
    h.undo(&c.id, false).unwrap();
    assert!(h.list("products", "Hat", 1).unwrap().items[0].draft);
    s.lock().unwrap()["products"].as_array_mut().unwrap().pop();
    let c = h.create("products", "Coat").unwrap();
    h.discard(&c.id).unwrap();
    assert_eq!(kept(&s), before);
    // A variant.
    let o = |size: &str| vec![("Color".to_string(), "Red".to_string()), ("Size".to_string(), size.to_string())];
    let id = "products/shoe";
    refused(h.vary(id, &o("40")), "value");
    refused(h.vary("products/bag", &o("40")), "type");
    let c = h.vary(id, &o("42")).unwrap();
    assert_eq!(kept(&s), before);
    let i = h.item(id).unwrap();
    let new = i.variants.last().unwrap();
    assert_eq!((i.variants.len(), new.price.as_ref().unwrap().shown("€1.00"), new.stock, new.waiting), (3, "€50.00".into(), Some(0), true));
    let own = new.id.clone();
    send(&mut h, &own, &[("price", price("65")), ("stock", Value::Number(Some(2.0)))]);
    s.lock().unwrap()["cut"] = json!("shoe/variants");
    assert!(h.publish(&c.id, false).is_err());
    h.publish(&c.id, false).unwrap();
    {
        let v = s.lock().unwrap();
        let all = list(&v["products"][0]["variants"]);
        assert_eq!((all.len(), &all[2]["pricing"]["basePrice"]["value"], &all[2]["stock"]["quantity"], &all[2]["attributes"]), (3, &json!(65.0), &json!(2), &json!({ "Color": "Red", "Size": "42" })));
    }
    // Someone buys one: it is no longer only ours.
    s.lock().unwrap()["products"][0]["variants"][2]["stock"]["quantity"] = json!(1);
    refused(h.undo(&c.id, false), "conflict");
    s.lock().unwrap()["products"][0]["variants"][2]["stock"]["quantity"] = json!(2);
    h.undo(&c.id, false).unwrap();
    assert_eq!(kept(&s), before);
}
#[test]
fn a_thousand_products_stay_quick_at_squarespace() {
    let start = state();
    {
        let mut v = start.lock().unwrap();
        for i in 0..1000 {
            let mut p = v["products"][1].clone();
            (p["id"], p["name"]) = (json!(format!("p{i}")), json!(format!("Bag {i}")));
            v["products"].as_array_mut().unwrap().push(p)
        }
    }
    let (mut h, s) = open(start, "many");
    let from = std::time::Instant::now();
    // Nothing says how many there are: only that there are more.
    assert_eq!(h.site().unwrap().lists[0].count, 51);
    let (mut seen, mut n) = (std::collections::BTreeSet::new(), 1);
    loop {
        let all = h.list("products", "", n).unwrap();
        seen.extend(all.items.into_iter().map(|i| i.id));
        if n >= all.pages {
            break;
        }
        n += 1
    }
    assert_eq!((seen.len(), n), (1004, 21));
    let (mut other, _) = open(s.clone(), "many-b");
    other.site().unwrap();
    s.lock().unwrap()["asked"] = json!(0);
    assert_eq!(other.list("products", "", 21).unwrap().items.len(), 4);
    assert!(s.lock().unwrap()["asked"].as_u64().unwrap() <= 23);
    assert!(from.elapsed().as_secs() < 20, "{:?}", from.elapsed());
}

#[test]
fn serves_the_screens_of_the_app() {
    common::stays(|| open(state(), "s"))
}
