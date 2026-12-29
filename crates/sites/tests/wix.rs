// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Wix as its documentation and its own packages say it answers, on this computer: the collections of a site, its blog
//! and its shop, of the newer kind and of the older one, read, changed, published and put back. Whatever Wix would refuse
//! is refused here too, or a trial would say nothing.
mod common;
use common::{Said, ok, server};
use kalka_net::Net;
use kalka_sites::Trouble;
use kalka_sites::headless::{Headless, Tool};
use kalka_sites::model::*;
use serde_json::{Value as Json, json};
use std::sync::{Arc, Mutex};

type Shared = Arc<Mutex<Json>>;
const SITE: &str = "11111111-2222-4333-8444-555555555555";
const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 1, 2];

fn no(code: u16, why: &str) -> Said {
    (code, vec![], json!({ "message": why, "details": {} }).to_string())
}
fn t(v: &Json) -> &str {
    v.as_str().unwrap_or_default()
}
fn list(v: &Json) -> &[Json] {
    v.as_array().map_or(&[], Vec::as_slice)
}
fn names(v: &Json) -> Vec<&str> {
    v.as_object().into_iter().flatten().map(|(n, _)| n.as_str()).collect()
}
fn only(v: &Json, all: &[&str]) -> Result<(), Said> {
    match names(v).into_iter().find(|n| !all.contains(n)) {
        Some(n) => Err(no(400, &format!("unknown field {n}"))),
        None => Ok(()),
    }
}
fn param<'a>(line: &'a str, name: &str) -> &'a str {
    line.split(['?', '&']).skip(1).find_map(|p| p.strip_prefix(name)?.strip_prefix('=')).unwrap_or_default()
}
/// A new date each time something is written.
fn now(v: &mut Json) -> String {
    let n = v["clock"].as_u64().unwrap_or(0) + 1;
    v["clock"] = json!(n);
    format!("2026-12-26T10:{:02}:{:02}.000Z", n / 60, n % 60)
}
fn words(w: &str) -> Json {
    json!({ "nodes": [{ "type": "PARAGRAPH", "id": "p1", "nodes": [{ "type": "TEXT", "id": "", "nodes": [], "textData": { "text": w, "decorations": [] } }], "paragraphData": {} }], "metadata": { "version": 1, "id": "m" } })
}
fn state() -> Shared {
    let f = |k: &str, name: &str, kind: &str| json!({ "key": k, "displayName": name, "type": kind, "systemField": k.starts_with('_') });
    let may = json!({ "dataOperations": ["QUERY", "INSERT", "UPDATE", "PATCH", "REMOVE"] });
    let refer = |k: &str, name: &str, kind: &str, at: &str| {
        let mut f = f(k, name, kind);
        f["typeMetadata"] = json!({ (at): { "referencedCollectionId": "Team" } });
        f
    };
    let articles = json!([f("title", "Title", "TEXT"), f("body", "Body", "RICH_CONTENT"), refer("author", "Author", "REFERENCE", "reference")]);
    let d = |t: &str| json!({ "$date": t });
    let cover = |id: &str| json!({ "wixMedia": { "image": { "id": id, "url": format!("https://static.wixstatic.com/media/{id}"), "width": 10, "height": 10 } }, "displayed": true, "custom": true, "altText": "A shoe" });
    let post = json!({ "id": "b1", "title": "Hello", "excerpt": "First", "richContent": words("We make shoes."), "featured": false, "commentingEnabled": true, "categoryIds": ["c1"], "tagIds": [], "memberId": "m1", "media": cover("a.jpg"), "seoData": { "tags": [{ "type": "title", "children": "Hello, shoes", "custom": false, "disabled": false }] } });
    let post = |live: bool| {
        let mut p = post.clone();
        p[if live { "slug" } else { "seoSlug" }] = json!("hello");
        p
    };
    let mut draft = post(false);
    (draft["status"], draft["hasUnpublishedChanges"], draft["editedDate"]) = (json!("PUBLISHED"), json!(false), json!("2026-12-01T00:00:00Z"));
    let variant = |id: &str, size: &str, color: &str, price: &str| json!({ "id": id, "visible": true, "sku": format!("S-{id}"), "choices": [{ "optionChoiceIds": { "optionId": "o1", "choiceId": size }, "optionChoiceNames": { "optionName": "Size", "choiceName": size, "renderType": "TEXT_CHOICES" } }, { "optionChoiceIds": { "optionId": "o2", "choiceId": color }, "optionChoiceNames": { "optionName": "Color", "choiceName": color, "renderType": "SWATCH_CHOICES" } }], "price": { "actualPrice": { "amount": price, "formattedAmount": "x" } }, "physicalProperties": { "weight": 1, "pricePerUnit": { "settings": {}, "value": { "amount": "1" } } }, "revenueDetails": { "cost": { "amount": "3" }, "profit": { "amount": "1" } }, "inventoryStatus": { "inStock": true } });
    let picture = |id: &str, alt: &str| json!({ "id": id, "image": format!("wix:image://v1/{id}/x.jpg"), "url": format!("https://static.wixstatic.com/media/{id}"), "altText": alt, "mediaType": "IMAGE" });
    Arc::new(Mutex::new(json!({
        "clock": 0, "catalog": "V3_CATALOG", "cut": "", "asked": 0,
        "collections": [
            { "id": "Team", "displayName": "Our team", "collectionType": "NATIVE", "displayField": "name", "capabilities": may, "fields": [f("_id", "ID", "TEXT"), f("name", "Name", "TEXT"), f("job", "Job", "TEXT"), f("about", "About", "RICH_TEXT"), f("photo", "Photo", "IMAGE"), f("face", "Face", "MEDIA_IMAGE"), f("gallery", "Gallery", "MEDIA_GALLERY"), f("born", "Born", "DATE"), f("seen", "Seen", "DATETIME"), f("rank", "Rank", "NUMBER"), f("boss", "Boss", "BOOLEAN"), f("skills", "Skills", "ARRAY_STRING"), f("where", "Where", "ADDRESS"), refer("friends", "Friends", "MULTI_REFERENCE", "multiReference"), f("site", "Site", "URL"), f("link-team-name", "Team (Item)", "PAGE_LINK")] },
            { "id": "articles", "displayName": "Articles", "collectionType": "NATIVE", "displayField": "title", "capabilities": may, "fields": articles, "plugins": [{ "type": "DRAFT_ITEMS", "draftItemsPluginOptions": { "draftsCollectionId": "articles__drafts" } }] },
            { "id": "articles__drafts", "displayName": "Articles drafts", "collectionType": "NATIVE", "displayField": "title", "capabilities": may, "fields": articles, "plugins": [{ "type": "DRAFT_ITEMS", "draftItemsPluginOptions": { "publishedCollectionId": "articles" } }] },
            { "id": "Stores/Products", "collectionType": "WIX_APP", "fields": [] }],
        "items": {
            "Team": [
                { "_id": "anna", "_updatedDate": d("2026-12-01T00:00:00Z"), "name": "Anna", "job": "Shoemaker", "about": "<p>She <b>cuts</b></p>", "photo": "wix:image://v1/a.jpg/Anna.jpg#originWidth=1&originHeight=2", "face": { "id": "f.jpg", "url": "https://static.wixstatic.com/media/f.jpg", "uri": "wix:image://v1/f.jpg/f.jpg#originWidth=1&originHeight=2", "width": 1, "height": 2, "filename": "f.jpg", "altText": "Face" }, "gallery": [{ "src": "wix:image://v1/g.jpg/g.jpg#originWidth=1&originHeight=2", "type": "image", "title": "G", "slug": "g", "settings": { "width": 1 } }], "born": "1990-02-03", "seen": d("2026-12-01T08:30:00.000Z"), "rank": 2, "boss": false, "skills": ["cut", "sew"], "where": { "formatted": "Lille" }, "friends": ["bob"], "site": "https://anna.example", "link-team-name": "/team/anna" },
                { "_id": "bob", "_updatedDate": d("2026-12-01T00:00:00Z"), "name": "Bob", "job": "Seller", "friends": [], "link-team-name": "/team/bob" }],
            "articles": [{ "_id": "one", "_updatedDate": d("2026-12-01T00:00:00Z"), "title": "One", "body": words("Text one."), "author": "anna" }],
            "articles__drafts": [{ "_id": "two", "_updatedDate": d("2026-12-02T00:00:00Z"), "title": "Two", "body": words("Text two.") }] },
        "posts": { "b1": post(true) }, "drafts": { "b1": draft },
        "products": {
            "shoe": { "id": "shoe", "revision": "1", "name": "Red shoe", "slug": "red-shoe", "url": { "relativePath": "/product-page/red-shoe", "url": "https://shoes.example/product-page/red-shoe" }, "visible": true, "currency": "EUR", "description": words("Soft."), "ribbon": { "id": "r", "name": "New" }, "productType": "PHYSICAL", "media": { "itemsInfo": { "items": [picture("a.jpg", "Side"), picture("b.jpg", "Top")] } }, "options": [
                { "id": "o1", "name": "Size", "optionRenderType": "TEXT_CHOICES", "choicesSettings": { "choices": [{ "choiceId": "40", "name": "40", "choiceType": "CHOICE_TEXT", "key": "40", "inStock": true, "visible": true }, { "choiceId": "41", "name": "41", "choiceType": "CHOICE_TEXT", "inStock": true }] } },
                { "id": "o2", "name": "Color", "optionRenderType": "SWATCH_CHOICES", "choicesSettings": { "choices": [{ "choiceId": "Red", "name": "Red", "choiceType": "ONE_COLOR", "colorCode": "#ff0000" }] } }],
                "variantsInfo": { "variants": [variant("v1", "40", "Red", "50"), variant("v2", "41", "Red", "55.5")] }, "seoData": { "tags": [] } },
            "bag": { "id": "bag", "revision": "4", "name": "Bag", "slug": "bag", "url": "https://shoes.example/product-page/bag", "visible": true, "currency": "EUR", "description": words("Big."), "media": { "itemsInfo": { "items": [] } }, "options": [], "variantsInfo": { "variants": [{ "id": "only", "visible": true, "sku": "BAG", "choices": [], "price": { "actualPrice": { "amount": "80" }, "compareAtPrice": { "amount": "100" } }, "physicalProperties": {} }] } } },
        "stock": [
            { "id": "i1", "revision": "1", "productId": "shoe", "variantId": "v1", "locationId": "l", "trackQuantity": true, "quantity": 3, "inStock": true },
            { "id": "i2", "revision": "1", "productId": "shoe", "variantId": "v2", "locationId": "l", "trackQuantity": false, "inStock": true },
            { "id": "i3", "revision": "1", "productId": "bag", "variantId": "only", "locationId": "l", "trackQuantity": true, "quantity": 9, "inStock": true }],
        "old": [
            { "id": "old-bag", "name": "Old bag", "slug": "old-bag", "visible": true, "productType": "physical", "description": "<p>Old</p>", "sku": "OB", "stock": { "trackInventory": true, "quantity": 4, "inStock": true }, "price": { "currency": "EUR", "price": 20, "discountedPrice": 15 }, "priceData": { "currency": "EUR", "price": 20, "discountedPrice": 15 }, "discount": { "type": "AMOUNT", "value": 5 }, "ribbon": "Sale", "media": { "items": [{ "id": "a.jpg", "mediaType": "image", "image": { "url": "https://static.wixstatic.com/media/a.jpg/v1/fit/w_500/file.jpg" } }] }, "manageVariants": false, "productOptions": [], "variants": [{ "id": "00000000-0000-0000-0000-000000000000", "choices": {}, "variant": { "priceData": { "price": 20 }, "visible": true }, "stock": { "trackQuantity": true, "quantity": 4 } }], "productPageUrl": { "base": "https://shoes.example/", "path": "product-page/old-bag" }, "lastUpdated": "2026-12-01T00:00:00Z" },
            { "id": "old-shoe", "name": "Old shoe", "slug": "old-shoe", "visible": true, "productType": "physical", "description": "", "stock": { "trackInventory": true, "inStock": true }, "priceData": { "currency": "EUR", "price": 30, "discountedPrice": 30 }, "manageVariants": true, "productOptions": [{ "optionType": "drop_down", "name": "Size", "choices": [{ "value": "S", "description": "S" }, { "value": "L", "description": "L" }] }], "variants": [{ "id": "ov1", "choices": { "Size": "S" }, "variant": { "priceData": { "currency": "EUR", "price": 30 }, "sku": "OS", "visible": true }, "stock": { "trackQuantity": true, "quantity": 2, "inStock": true } }, { "id": "ov2", "choices": { "Size": "L" }, "variant": { "priceData": { "currency": "EUR", "price": 35 }, "sku": "OL", "visible": true }, "stock": { "trackQuantity": true, "quantity": 0, "inStock": false } }], "media": { "items": [] }, "lastUpdated": "2026-12-01T00:00:00Z" }],
    })))
}

/// Whether an entry answers to a filter: only what Kalka asks with.
fn fits(v: &Json, filter: &Json) -> bool {
    filter.as_object().into_iter().flatten().all(|(n, f)| {
        let v = &v[n];
        match f {
            Json::Object(o) => o.iter().all(|(op, to)| match op.as_str() {
                "$in" => list(to).contains(v),
                "$contains" => t(v).to_lowercase().contains(&t(to).to_lowercase()),
                "$eq" => v == to,
                _ => panic!("{op}"),
            }),
            f => v == f,
        }
    })
}
fn paged(all: Vec<Json>, paging: &Json) -> (Vec<Json>, usize) {
    let (from, most) = (paging["offset"].as_u64().unwrap_or(0) as usize, paging["limit"].as_u64().unwrap_or(50) as usize);
    let many = all.len();
    (all.into_iter().skip(from).take(most).collect(), many)
}
/// The same with what comes next said by a sign.
fn cursors(all: Vec<Json>, paging: &Json, name: &str) -> Said {
    let from: usize = paging["cursor"].as_str().map_or(0, |c| c.strip_prefix("after-").unwrap().parse().unwrap());
    let most = paging["limit"].as_u64().unwrap() as usize;
    let more = all.len() > from + most;
    let some: Vec<Json> = all.into_iter().skip(from).take(most).collect();
    ok(json!({ (name): some, "pagingMetadata": { "count": some.len(), "cursors": if more { json!({ "next": format!("after-{}", from + most) }) } else { json!({}) }, "hasNext": more } }))
}

fn data(v: &mut Json, verb: &str, path: &str, line: &str, body: &Json) -> Result<Said, Said> {
    let id = path.rsplit('/').next().unwrap();
    let guarded = |c: &str| c == "articles";
    let entry = |c: &str, d: &Json| json!({ "id": d["_id"], "dataCollectionId": c, "data": d });
    let find = |v: &Json, c: &str, id: &str| list(&v["items"][c]).iter().position(|d| d["_id"] == id);
    Ok(match (verb, path) {
        ("GET", "/wix-data/v2/collections") => ok(json!({ "collections": v["collections"], "pagingMetadata": {} })),
        ("POST", "/wix-data/v2/items/query") => {
            only(body, &["dataCollectionId", "query", "returnTotalCount", "consistentRead", "includeReferences"])?;
            only(&body["query"], &["filter", "sort", "paging"])?;
            let c = t(&body["dataCollectionId"]);
            if v["items"].get(c).is_none() {
                return Err(no(404, "WDE0025"));
            }
            let all = list(&v["items"][c]).iter().filter(|d| fits(d, &body["query"]["filter"])).cloned().collect();
            let (mut some, many) = paged(all, &body["query"]["paging"]);
            for d in &mut some {
                // A list of references is only there when it is asked for.
                if list(&body["includeReferences"]).iter().any(|r| r["field"] == "friends") {
                    d["friends"] = list(&d["friends"]).iter().filter_map(|f| find(v, "Team", t(f)).map(|i| v["items"]["Team"][i].clone())).collect()
                } else if let Some(o) = d.as_object_mut() {
                    o.remove("friends");
                }
            }
            ok(json!({ "dataItems": some.iter().map(|d| entry(c, d)).collect::<Vec<_>>(), "pagingMetadata": { "count": some.len(), "total": many } }))
        }
        ("POST", "/wix-data/v2/items") => {
            let c = t(&body["dataCollectionId"]).to_string();
            let mut d = body["dataItem"]["data"].clone();
            if guarded(&c) {
                return Err(no(400, "this collection has drafts"));
            }
            if d["friends"].is_array() {
                return Err(no(400, "references are not inserted"));
            }
            if find(v, &c, t(&d["_id"])).is_some() {
                return Err(no(409, "WDE0074: already exists"));
            }
            d["_updatedDate"] = json!({ "$date": now(v) });
            v["items"][&c].as_array_mut().unwrap().push(d.clone());
            ok(json!({ "dataItem": entry(&c, &d) }))
        }
        ("POST", "/wix-data/v2/items/create-draft") => {
            let i = find(v, "articles", t(&body["dataItemId"])).ok_or(no(404, "NOT_FOUND"))?;
            if find(v, "articles__drafts", t(&body["dataItemId"])).is_some() {
                return Err(no(409, "ALREADY_EXISTS"));
            }
            let d = v["items"]["articles"][i].clone();
            v["items"]["articles__drafts"].as_array_mut().unwrap().push(d.clone());
            ok(json!({ "dataItem": entry("articles__drafts", &d) }))
        }
        ("POST", "/wix-data/v2/items/publish-draft") => {
            let i = find(v, "articles__drafts", t(&body["dataItemId"])).ok_or(no(404, "NOT_FOUND"))?;
            let mut d = v["items"]["articles__drafts"].as_array_mut().unwrap().remove(i);
            d["_updatedDate"] = json!({ "$date": now(v) });
            match find(v, "articles", t(&d["_id"])) {
                Some(i) => v["items"]["articles"][i] = d,
                None => v["items"]["articles"].as_array_mut().unwrap().push(d),
            }
            ok(json!({}))
        }
        ("POST", "/wix-data/v2/items/unpublish") => {
            let i = find(v, "articles", t(&body["dataItemId"])).ok_or(no(404, "NOT_FOUND"))?;
            let d = v["items"]["articles"].as_array_mut().unwrap().remove(i);
            if body["copyToDraft"] != false {
                let all = v["items"]["articles__drafts"].as_array_mut().unwrap();
                all.retain(|o| o["_id"] != d["_id"]);
                all.push(d)
            }
            ok(json!({}))
        }
        ("PATCH", _) => {
            only(body, &["dataCollectionId", "patch"])?;
            let c = t(&body["dataCollectionId"]).to_string();
            if guarded(&c) {
                return Err(no(400, "this collection has drafts"));
            }
            let i = find(v, &c, id).ok_or(no(404, "WDE0073"))?;
            let at = now(v);
            let d = &mut v["items"][&c][i];
            for m in list(&body["patch"]["fieldModifications"]) {
                let (n, new) = (t(&m["fieldPath"]), &m["setFieldOptions"]["value"]);
                if n.starts_with('_') || n.starts_with("link-") {
                    return Err(no(400, "system field"));
                }
                match t(&m["action"]) {
                    "REMOVE_FIELD" => drop(d.as_object_mut().unwrap().remove(n)),
                    "SET_FIELD" => {
                        let fine = match n {
                            "friends" => list(new).iter().all(|f| !t(f).contains('/') && !t(f).is_empty()),
                            "photo" => t(new).starts_with("wix:image://v1/") || t(new).starts_with("https://"),
                            "face" => only(new, &["id", "url", "uri", "width", "height", "filename", "altText"]).is_ok() && new["id"].is_string(),
                            "gallery" => list(new).iter().all(|p| t(&p["src"]).starts_with("wix:image://") && p["type"] == "image" && p.get("url").is_none()),
                            "author" => !t(new).contains('/'),
                            "seen" => new["$date"].is_string(),
                            _ => !new.is_null(),
                        };
                        if !fine {
                            return Err(no(400, &format!("{n} cannot be {new}")));
                        }
                        d[n] = new.clone()
                    }
                    a => return Err(no(400, a)),
                }
            }
            d["_updatedDate"] = json!({ "$date": at });
            ok(json!({ "dataItem": entry(&c, d) }))
        }
        ("DELETE", _) => {
            let c = param(line, "dataCollectionId");
            let i = find(v, c, id).filter(|_| !guarded(c)).ok_or(no(404, "WDE0073"))?;
            v["items"][c].as_array_mut().unwrap().remove(i);
            ok(json!({}))
        }
        _ => return Err(no(404, line)),
    })
}
fn blog(v: &mut Json, verb: &str, path: &str, line: &str, body: &Json) -> Result<Said, Said> {
    let id = path.rsplit('/').next().unwrap().to_string();
    let some = |v: &Json, all: Vec<Json>, name: &str| {
        let _ = v;
        let (some, many) = paged(all.into_iter().filter(|p| fits(p, &body["query"]["filter"])).collect(), &body["query"]["paging"]);
        // Its long text is only there when it is asked for.
        let some: Vec<Json> = some.into_iter().map(|mut p| { p["richContent"].take(); p }).collect();
        ok(json!({ (name): some, "metaData": { "count": some.len(), "total": many } }))
    };
    Ok(match (verb, path) {
        ("GET", "/blog/v3/categories") => ok(json!({ "categories": [{ "id": "c1", "label": "News" }, { "id": "c2", "label": "Care" }] })),
        ("POST", "/blog/v3/tags/query") => ok(json!({ "tags": [{ "id": "t1", "label": "shoes" }] })),
        ("POST", "/blog/v3/posts/query") => some(v, v["posts"].as_object().unwrap().values().map(|p| { let mut p = p.clone(); p["url"] = json!({ "base": "https://shoes.example", "path": format!("/post/{}", t(&p["slug"])) }); p }).collect(), "posts"),
        ("POST", "/blog/v3/draft-posts/query") => some(v, v["drafts"].as_object().unwrap().values().filter(|p| p["status"] != "PUBLISHED").cloned().collect(), "draftPosts"),
        ("POST", "/blog/v3/draft-posts") => {
            only(&body["draftPost"], &["title", "memberId"])?;
            if body["draftPost"]["memberId"] != "m1" {
                return Err(no(400, "Missing post owner information"));
            }
            let mut d = body["draftPost"].clone();
            (d["id"], d["status"], d["editedDate"], d["richContent"]) = (json!("b2"), json!("UNPUBLISHED"), json!(now(v)), json!({ "nodes": [] }));
            v["drafts"]["b2"] = d.clone();
            ok(json!({ "draftPost": d }))
        }
        ("GET", p) if p.starts_with("/blog/v3/posts/") => {
            let mut p = v["posts"].get(&id).cloned().ok_or(no(404, "no post"))?;
            p["url"] = json!({ "base": "https://shoes.example", "path": format!("/post/{}", t(&p["slug"])) });
            ok(json!({ "post": p }))
        }
        ("GET", _) if line.contains("fieldsets=RICH_CONTENT") => ok(json!({ "draftPost": v["drafts"].get(&id).ok_or(no(404, "no draft"))? })),
        ("PATCH", _) => {
            only(body, &["draftPost", "action"])?;
            let new = &body["draftPost"];
            only(new, &["id", "memberId", "title", "excerpt", "richContent", "featured", "commentingEnabled", "categoryIds", "tagIds", "media", "seoSlug", "seoData"])?;
            if v["drafts"].get(&id).is_none() || new["memberId"] != "m1" {
                return Err(no(400, "Missing post owner information"));
            }
            let at = now(v);
            let d = &mut v["drafts"][&id];
            for (n, to) in new.as_object().unwrap() {
                d[n] = to.clone()
            }
            d["editedDate"] = json!(at);
            match t(&body["action"]) {
                "UPDATE" => d["hasUnpublishedChanges"] = json!(d["status"] == "PUBLISHED"),
                "UPDATE_PUBLISH" => {
                    // It says so for a while after it is no longer so.
                    (d["status"], d["hasUnpublishedChanges"]) = (json!("PUBLISHED"), json!(true));
                    let mut p = d.clone();
                    p["slug"] = p["seoSlug"].take();
                    p["lastPublishedDate"] = json!(at);
                    v["posts"][&id] = p
                }
                "UPDATE_REVERT_TO_DRAFT" => {
                    d["status"] = json!("UNPUBLISHED");
                    v["posts"].as_object_mut().unwrap().remove(&id);
                }
                a => return Err(no(400, a)),
            }
            ok(json!({ "draftPost": v["drafts"][&id] }))
        }
        ("DELETE", _) => {
            v["drafts"].as_object_mut().unwrap().remove(&id).ok_or(no(404, "no draft"))?;
            ok(json!({}))
        }
        _ => return Err(no(404, line)),
    })
}
fn shop(v: &mut Json, verb: &str, path: &str, line: &str, body: &Json) -> Result<Said, Said> {
    let id = path.rsplit('/').next().unwrap().to_string();
    if path == "/stores/v3/provision/version" {
        return Ok(ok(json!({ "catalogVersion": v["catalog"] })));
    }
    if v["catalog"] != "V3_CATALOG" {
        return Err(no(428, "CATALOG_V1_SITE_CALLING_CATALOG_V3_API"));
    }
    let products = |v: &Json| -> Vec<Json> { v["products"].as_object().unwrap().values().cloned().collect() };
    Ok(match (verb, path) {
        ("POST", "/stores/v3/products/count") => ok(json!({ "count": products(v).len() })),
        ("POST", "/stores/v3/products/query") => cursors(products(v), &body["query"]["cursorPaging"], "products"),
        ("POST", "/stores/v3/products/search") => cursors(products(v).into_iter().filter(|p| t(&p["name"]).to_lowercase().contains(&t(&body["search"]["search"]["expression"]).to_lowercase())).collect(), &body["search"]["cursorPaging"], "products"),
        ("POST", "/stores/v3/inventory-items/query") => cursors(list(&v["stock"]).iter().filter(|i| fits(i, &body["query"]["filter"])).cloned().collect(), &body["query"]["cursorPaging"], "inventoryItems"),
        ("POST", "/stores/v3/bulk/inventory-items/update") => {
            only(body, &["inventoryItems", "reason", "returnEntity"])?;
            let new = &body["inventoryItems"][0]["inventoryItem"];
            only(new, &["id", "revision", "trackQuantity", "quantity", "inStock"])?;
            let i = v["stock"].as_array_mut().unwrap().iter_mut().find(|i| i["id"] == new["id"]).ok_or(no(404, "no item"))?;
            if i["revision"] != new["revision"] {
                return Ok(ok(json!({ "results": [{ "itemMetadata": { "success": false, "error": { "code": "INVALID_REVISION", "description": "old" } } }] })));
            }
            for (n, to) in new.as_object().unwrap() {
                i[n] = to.clone()
            }
            i["revision"] = json!((t(&i["revision"]).parse::<u32>().unwrap() + 1).to_string());
            i["inStock"] = json!(if i["trackQuantity"] == true { i["quantity"].as_i64() > Some(0) } else { i["inStock"] == true });
            ok(json!({ "results": [{ "itemMetadata": { "success": true } }], "bulkActionMetadata": { "totalFailures": 0 } }))
        }
        ("POST", "/stores/v3/bulk/inventory-items/create") => {
            let mut new = body["inventoryItems"][0].clone();
            only(&new, &["productId", "variantId", "trackQuantity", "quantity", "inStock"])?;
            (new["id"], new["revision"], new["locationId"]) = (json!(format!("i-{}", t(&new["variantId"]))), json!("1"), json!("l"));
            v["stock"].as_array_mut().unwrap().push(new);
            ok(json!({ "results": [{ "itemMetadata": { "success": true } }] }))
        }
        ("POST", "/stores/v3/products") => {
            let mut p = body["product"].clone();
            if p["variantsInfo"]["variants"][0]["price"]["actualPrice"]["amount"].is_null() || p["productType"] != "PHYSICAL" {
                return Err(no(400, "incomplete"));
            }
            (p["id"], p["revision"], p["slug"], p["currency"], p["options"]) = (json!("new"), json!("1"), json!("new"), json!("EUR"), json!([]));
            p["variantsInfo"]["variants"][0]["id"] = json!("new-v");
            v["products"]["new"] = p.clone();
            ok(json!({ "product": p }))
        }
        ("GET", _) => {
            let mut p = v["products"].get(&id).cloned().ok_or(no(404, "PRODUCT_NOT_FOUND"))?;
            if !line.contains("fields=DESCRIPTION") {
                p.as_object_mut().unwrap().remove("description");
            }
            ok(json!({ "product": p }))
        }
        ("PATCH", _) => {
            let new = &body["product"];
            only(new, &["id", "revision", "name", "slug", "visible", "description", "ribbon", "media", "seoData", "options", "variantsInfo"])?;
            let p = v["products"].get(&id).cloned().ok_or(no(404, "PRODUCT_NOT_FOUND"))?;
            if new["revision"] != p["revision"] {
                return Err(no(409, "revision"));
            }
            if new.get("variantsInfo").is_some() != new.get("options").is_some() {
                return Err(no(400, "both arrays are needed"));
            }
            let mut to = p.clone();
            for (n, v) in new.as_object().unwrap() {
                to[n] = v.clone()
            }
            for o in list(&to["options"]) {
                only(o, &["id", "name", "optionRenderType", "choicesSettings", "key"])?;
            }
            // A choice is found by its name, among those the product has.
            let options = to["options"].clone();
            for (i, one) in to["variantsInfo"]["variants"].as_array_mut().unwrap().iter_mut().enumerate() {
                if new.get("variantsInfo").is_some() {
                    only(one, &["id", "visible", "sku", "barcode", "choices", "price", "physicalProperties", "revenueDetails", "digitalProperties"])?;
                    if one["price"]["actualPrice"]["amount"].as_str().is_none_or(|a| a.parse::<f64>().is_err()) || one["revenueDetails"].get("profit").is_some() || one["physicalProperties"]["pricePerUnit"].get("value").is_some() {
                        return Err(no(400, "a price is a string, and what is worked out is not written"));
                    }
                    for c in one["choices"].as_array_mut().into_iter().flatten() {
                        let (o, v) = (&c["optionChoiceNames"]["optionName"], &c["optionChoiceNames"]["choiceName"]);
                        let o = list(&options).iter().find(|a| a["name"] == *o).ok_or(no(400, "no such option"))?;
                        let v = list(&o["choicesSettings"]["choices"]).iter().find(|a| a["name"] == *v).ok_or(no(400, "no such choice"))?;
                        c["optionChoiceIds"] = json!({ "optionId": o["id"], "choiceId": v["choiceId"] })
                    }
                    if one["id"].is_null() {
                        one["id"] = json!(format!("made{i}"))
                    }
                }
            }
            for m in to["media"]["itemsInfo"]["items"].as_array_mut().into_iter().flatten() {
                if m["url"].is_null() {
                    m["url"] = json!(format!("https://static.wixstatic.com/media/{}", t(&m["id"])))
                }
                m["mediaType"] = json!("IMAGE")
            }
            to["revision"] = json!((t(&p["revision"]).parse::<u32>().unwrap() + 1).to_string());
            v["products"][&id] = to.clone();
            ok(json!({ "product": to }))
        }
        ("DELETE", _) => {
            v["products"].as_object_mut().unwrap().remove(&id).ok_or(no(404, "PRODUCT_NOT_FOUND"))?;
            ok(json!({}))
        }
        _ => return Err(no(404, line)),
    })
}
/// The shop of the older kind.
fn old(v: &mut Json, verb: &str, path: &str, line: &str, body: &Json) -> Result<Said, Said> {
    if v["catalog"] != "V1_CATALOG" {
        return Err(no(428, "CATALOG_V3_SITE_CALLING_CATALOG_V1_API"));
    }
    let at = now(v);
    if path == "/stores-reader/v1/products/query" {
        let filter: Json = body["query"]["filter"].as_str().map_or(json!({}), |f| serde_json::from_str(f).unwrap());
        let (some, many) = paged(list(&v["old"]).iter().filter(|p| fits(p, &filter)).cloned().collect(), &body["query"]["paging"]);
        return Ok(ok(json!({ "products": some, "totalResults": many })));
    }
    if verb == "POST" && path == "/stores/v1/products" {
        let mut p = body["product"].clone();
        only(&p, &["name", "productType", "priceData", "visible"])?;
        (p["id"], p["lastUpdated"], p["stock"]) = (json!("old-new"), json!(at), json!({ "trackInventory": false, "inStock": true }));
        v["old"].as_array_mut().unwrap().push(p.clone());
        return Ok(ok(json!({ "product": p })));
    }
    let parts: Vec<&str> = path.trim_start_matches("/stores/v1/products/").trim_start_matches("/stores/v2/inventoryItems/product/").split('/').collect();
    let i = list(&v["old"]).iter().position(|p| p["id"] == parts[0]).ok_or(no(404, "no product"))?;
    if verb == "DELETE" {
        v["old"].as_array_mut().unwrap().remove(i);
        return Ok(ok(json!({})));
    }
    let p = &mut v["old"][i];
    p["lastUpdated"] = json!(at);
    match (verb, path.starts_with("/stores/v2/"), parts.get(1).copied().unwrap_or_default()) {
        ("PATCH", true, "") => {
            let n = &body["inventoryItem"];
            let to = &n["variants"][0];
            if !n["trackQuantity"].is_boolean() {
                return Err(no(400, "whether it is counted is missing"));
            }
            p["stock"]["trackInventory"] = n["trackQuantity"].clone();
            let mine = p["variants"].as_array_mut().unwrap().iter_mut().find(|v| v["id"] == to["variantId"]).ok_or(no(404, "no variant"))?;
            mine["stock"]["quantity"] = to["quantity"].clone();
            if to["variantId"] == "00000000-0000-0000-0000-000000000000" {
                p["stock"]["quantity"] = to["quantity"].clone()
            }
        }
        ("PATCH", false, "") => {
            let new = &body["product"];
            only(new, &["name", "description", "ribbon", "sku", "visible", "priceData", "discount", "seoData"])?;
            for (n, to) in new.as_object().unwrap() {
                p[n] = to.clone()
            }
            let full = p["priceData"]["price"].as_f64().ok_or(no(400, "a price is a number"))?;
            let off = if p["discount"]["type"] == "AMOUNT" { p["discount"]["value"].as_f64().unwrap() } else { 0.0 };
            p["priceData"] = json!({ "currency": "EUR", "price": full, "discountedPrice": full - off })
        }
        ("PATCH", false, "variants") => {
            let to = &body["variants"][0];
            only(to, &["choices", "price", "sku", "visible"])?;
            let mine = p["variants"].as_array_mut().unwrap().iter_mut().find(|v| v["choices"] == to["choices"]).ok_or(no(404, "no variant"))?;
            if to["price"].is_number() {
                mine["variant"]["priceData"]["price"] = to["price"].clone()
            }
            for n in ["sku", "visible"] {
                if let Some(to) = to.get(n) {
                    mine["variant"][n] = to.clone()
                }
            }
        }
        ("POST", false, "media") if parts.get(2) == Some(&"delete") => p["media"]["items"].as_array_mut().unwrap().retain(|m| !list(&body["mediaIds"]).contains(&m["id"])),
        ("POST", false, "media") => {
            for m in list(&body["media"]) {
                let id = t(&m["mediaId"]);
                p["media"]["items"].as_array_mut().unwrap().push(json!({ "id": id, "mediaType": "image", "image": { "url": format!("https://static.wixstatic.com/media/{id}") } }))
            }
        }
        _ => return Err(no(404, line)),
    }
    Ok(ok(json!({ "product": p })))
}
fn answer(state: &Shared, home: &str, line: &str, body: &Json, head: &str) -> Said {
    let (verb, all) = line.split_once(' ').unwrap();
    let path = all.split('?').next().unwrap();
    let mut v = state.lock().unwrap();
    v["asked"] = json!(v["asked"].as_u64().unwrap() + 1);
    // A picture goes elsewhere, and the key does not go with it.
    if verb == "PUT" && path == "/there" {
        assert!(!head.contains("authorization") && !head.contains("wix-site-id") && head.contains("content-type: image/png"));
        return ok(json!({ "file": { "id": "new~mv2.png", "url": "https://static.wixstatic.com/media/new~mv2.png", "operationStatus": "READY", "media": { "image": { "image": { "width": 7, "height": 8 } } } } }));
    }
    if !head.contains("authorization: ist.key\r\n") || !head.contains(&format!("wix-site-id: {SITE}")) {
        return no(401, "who is it");
    }
    if list(&v["shut"]).iter().any(|s| path.starts_with(t(s))) {
        return no(403, "PERMISSION_DENIED");
    }
    let writes = verb != "GET" && !path.ends_with("/query") && !path.ends_with("/search") && !path.ends_with("/count");
    let said = match path {
        "/site-properties/v4/properties" => Ok(ok(json!({ "properties": { "siteDisplayName": "Shoes", "paymentCurrency": "EUR", "language": "fr" } }))),
        "/urls-server/v2/published-site-urls" => Ok(ok(json!({ "urls": [{ "url": "https://old.example", "primary": false }, { "url": "https://shoes.example/", "primary": true }] }))),
        "/site-media/v1/files/generate-upload-url" => Ok(ok(json!({ "uploadUrl": format!("{home}/there?token=1") }))),
        p if p.starts_with("/wix-data/") => data(&mut v, verb, path, all, body),
        p if p.starts_with("/blog/") => blog(&mut v, verb, path, all, body),
        p if p.starts_with("/stores/v3/") => shop(&mut v, verb, path, all, body),
        p if p.starts_with("/stores") => old(&mut v, verb, path, all, body),
        _ => Err(no(404, line)),
    };
    // Done, and the line breaks before it says so.
    if writes && !t(&v["cut"]).is_empty() && path.contains(t(&v["cut"])) {
        v["cut"] = json!("");
        return no(500, "the line broke");
    }
    said.unwrap_or_else(|e| e)
}
fn open(state: Shared, name: &str) -> (Headless, Shared) {
    let mine = state.clone();
    let own = Arc::new(Mutex::new(String::new()));
    let at = own.clone();
    let (home, _) = server(move |line, body, head| answer(&mine, &at.lock().unwrap(), line, body, head));
    *own.lock().unwrap() = home.clone();
    let book = std::env::temp_dir().join(format!("kalka-wix-{}-{name}.json", std::process::id()));
    let _ = std::fs::remove_file(&book);
    let tool = Tool::Wix { site: format!("https://manage.wix.com/dashboard/{SITE}/home?x=1"), key: "IST.key\n".replace("IST", "ist") };
    (Headless::at(&Net::new(), tool, Some(&home), None, Some(book)).unwrap(), state)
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
/// What the site has, without its dates and numbers of writing.
fn kept(s: &Shared) -> Json {
    fn bare(v: &Json) -> Json {
        match v {
            Json::Object(o) => o.iter().filter(|(n, _)| !matches!(n.as_str(), "_updatedDate" | "revision" | "editedDate" | "lastPublishedDate" | "lastUpdated" | "clock" | "asked" | "hasUnpublishedChanges" | "cut" | "key" | "inStock" | "visible" | "optionChoiceIds" | "formattedAmount" | "inventoryStatus" | "profit" | "value" | "image" | "width" | "height" | "settings" | "currency" | "status")).map(|(n, v)| (n.clone(), bare(v))).filter(|(_, v)| !v.is_null()).collect::<std::collections::BTreeMap<_, _>>().into_iter().collect(),
            Json::Array(a) => a.iter().map(bare).collect(),
            v => v.clone(),
        }
    }
    bare(&s.lock().unwrap())
}

#[test]
fn a_site_says_what_it_has() {
    let (mut h, s) = open(state(), "site");
    let site = h.site().unwrap();
    assert_eq!((site.tool.as_str(), site.name.as_str(), site.address.as_str()), ("wix", "Shoes", "https://shoes.example"));
    let lists: Vec<(&str, usize, bool)> = site.lists.iter().map(|l| (l.name.as_str(), l.count, l.grows)).collect();
    assert_eq!(lists, [("Our team", 2, true), ("Articles", 1, true), ("Blog posts", 1, true), ("Products", 2, true)]);
    let all = h.list("Team", "", 1).unwrap();
    assert_eq!((all.items[0].title.as_str(), all.items[0].address.as_str(), all.items[0].draft), ("Anna", "https://shoes.example/team/anna", false));
    assert_eq!(h.list("Team", "bo", 1).unwrap().items.len(), 1);
    // What is not on the site yet is there too, once.
    let all = h.list("articles", "", 1).unwrap();
    assert_eq!(all.items.iter().map(|i| (i.title.as_str(), i.draft)).collect::<Vec<_>>(), [("Two", true), ("One", false)]);
    assert_eq!(h.list("*blog", "", 1).unwrap().items[0].address, "https://shoes.example/post/hello");
    assert_eq!(h.list("*products", "shoe", 1).unwrap().items[0].address, "https://shoes.example/product-page/red-shoe");
    // A key that only opens a part shows that part, and one that opens nothing says why.
    s.lock().unwrap()["shut"] = json!(["/stores", "/blog", "/site-properties", "/urls-server"]);
    let site = h.site().unwrap();
    assert_eq!((site.name.as_str(), site.lists.len()), ("Wix", 2));
    s.lock().unwrap()["shut"] = json!(["/"]);
    refused(h.site(), "rights");
}
#[test]
fn an_item_changes_and_comes_back() {
    let (mut h, s) = open(state(), "item");
    let id = "Team/anna";
    h.site().unwrap();
    let before = kept(&s);
    let p = page(&mut h, id);
    assert_eq!(value(&p, id, "about"), Value::Rich("<p>She <b>cuts</b></p>".into()));
    assert_eq!(value(&p, id, "seen"), Value::Moment("2026-12-01 08:30:00".into()));
    assert_eq!(value(&p, id, "born"), Value::Date("1990-02-03".into()));
    assert_eq!(value(&p, id, "friends"), Value::Items(vec![("Team/bob".into(), "Bob".into())]));
    let Value::Picture(Some(photo)) = value(&p, id, "photo") else { panic!() };
    assert_eq!((photo.id.as_str(), photo.address.as_str()), ("a.jpg", "https://static.wixstatic.com/media/a.jpg"));
    let fields = &p.parts[id].fields;
    let fixed = |n: &str| fields.iter().find(|f| f.id == n).unwrap().fixed;
    // Without drafts, there is nothing to hide it with.
    assert!(fixed("where") && fixed("visible") && !fixed("job") && !fields.iter().any(|f| f.id.starts_with("link-")));
    // Nothing leaves before it is published.
    let new = h.upload("My face.png", PNG, "Me").unwrap();
    assert_eq!(new.id, "new~mv2.png");
    let Value::Pictures(mut gallery) = value(&p, id, "gallery") else { panic!() };
    gallery.push(new.clone());
    let c = send(&mut h, id, &[("job", text("Boss")), ("about", Value::Rich("<p>She sews</p>".into())), ("seen", Value::Moment("2026-12-24 10:00:00".into())), ("photo", Value::Picture(Some(new.clone()))), ("face", Value::Picture(Some(new.clone()))), ("gallery", Value::Pictures(gallery)), ("rank", Value::Number(Some(3.5))), ("site", Value::Link(String::new())), ("skills", Value::Several(vec!["sew".into()], vec![("cut".into(), "cut".into()), ("sew".into(), "sew".into())])), ("friends", Value::Items(vec![]))]);
    assert_eq!(kept(&s), before);
    assert_eq!(h.item(id).unwrap().fields.iter().find(|f| f.id == "job").unwrap().value, text("Boss"));
    // Someone else writes elsewhere in the item meanwhile: it stays.
    s.lock().unwrap()["items"]["Team"][0]["born"] = json!("1991-01-01");
    h.publish(&c, false).unwrap();
    {
        let v = s.lock().unwrap();
        let a = &v["items"]["Team"][0];
        assert_eq!((t(&a["job"]), t(&a["born"]), t(&a["seen"]["$date"]), a.get("site"), a["where"]["formatted"].as_str()), ("Boss", "1991-01-01", "2026-12-24T10:00:00.000Z", None, Some("Lille")));
        assert_eq!(a["photo"], "wix:image://v1/new~mv2.png/My-face.png#originWidth=7&originHeight=8");
        assert_eq!((&a["face"]["altText"], list(&a["gallery"]).len(), &a["gallery"][0]["slug"]), (&json!("Me"), 2, &json!("g")));
    }
    s.lock().unwrap()["items"]["Team"][0]["born"] = json!("1990-02-03");
    h.undo(&c, false).unwrap();
    assert_eq!(kept(&s), before);
}
#[test]
fn what_others_write_at_wix_is_never_lost() {
    let (mut h, s) = open(state(), "others");
    h.site().unwrap();
    let c = send(&mut h, "Team/anna", &[("job", text("Boss"))]);
    s.lock().unwrap()["items"]["Team"][0]["job"] = json!("Queen");
    refused(h.publish(&c, false), "conflict");
    assert_eq!(s.lock().unwrap()["items"]["Team"][0]["job"], "Queen");
    h.discard(&c).unwrap();
    // An article somebody has a draft of: ours would put it online with ours.
    let c = send(&mut h, "articles/one", &[("title", text("Uno"))]);
    let mut theirs = s.lock().unwrap()["items"]["articles"][0].clone();
    theirs["body"] = words("Half done");
    s.lock().unwrap()["items"]["articles__drafts"].as_array_mut().unwrap().push(theirs);
    refused(h.publish(&c, false), "beside");
    assert_eq!(s.lock().unwrap()["items"]["articles"][0]["title"], "One");
    h.discard(&c).unwrap();
    // The same for a post.
    let c = send(&mut h, "*blog/b1", &[("title", text("Hi"))]);
    {
        let mut v = s.lock().unwrap();
        (v["drafts"]["b1"]["richContent"], v["drafts"]["b1"]["hasUnpublishedChanges"]) = (words("Half done"), json!(true));
    }
    refused(h.publish(&c, false), "beside");
    // A product somebody wrote between the reading and the writing is refused by Wix itself.
    let c = send(&mut h, "*products/shoe/v1", &[("price", Value::Price("60".into(), "EUR".into()))]);
    s.lock().unwrap()["products"]["shoe"]["variantsInfo"]["variants"][1]["price"]["actualPrice"]["amount"] = json!("70");
    h.publish(&c, false).unwrap();
    let v = s.lock().unwrap();
    let all = &v["products"]["shoe"]["variantsInfo"]["variants"];
    assert_eq!((&all[0]["price"]["actualPrice"]["amount"], &all[1]["price"]["actualPrice"]["amount"]), (&json!("60"), &json!("70")));
}
#[test]
fn a_sending_that_is_cut_at_wix_is_finished() {
    let (mut h, s) = open(state(), "cut");
    h.site().unwrap();
    let before = kept(&s);
    let cut = |at: &str| s.lock().unwrap()["cut"] = json!(at);
    // After each of the steps of an article.
    for at in ["create-draft", "items/one", "publish-draft"] {
        let c = send(&mut h, "articles/one", &[("title", text("Uno"))]);
        cut(at);
        assert!(h.publish(&c, false).is_err(), "{at}");
        h.publish(&c, false).unwrap_or_else(|e| panic!("{at}: {e:?}"));
        assert_eq!(s.lock().unwrap()["items"]["articles"][0]["title"], "Uno");
        assert_eq!(list(&s.lock().unwrap()["items"]["articles__drafts"]).len(), 1, "{at}");
        h.undo(&c, false).unwrap();
        assert_eq!(kept(&s), before, "{at}");
    }
    for (id, field, new, at) in [("*blog/b1", "title", text("Hi"), "draft-posts"), ("*products/bag", "price", Value::Price("70".into(), "EUR".into()), "products/bag"), ("*products/bag", "stock", Value::Number(Some(1.0)), "inventory-items/update")] {
        let c = send(&mut h, id, &[(field, new)]);
        cut(at);
        assert!(h.publish(&c, false).is_err());
        h.publish(&c, false).unwrap();
        h.undo(&c, false).unwrap();
        assert_eq!(kept(&s), before, "{id} {field}");
    }
    // A new item is there once, however many times it is sent.
    let c = h.create("Team", "Carl").unwrap().id;
    cut("/items");
    assert!(h.publish(&c, false).is_err());
    h.publish(&c, false).unwrap();
    assert_eq!(list(&s.lock().unwrap()["items"]["Team"]).len(), 3);
    h.undo(&c, false).unwrap();
    assert_eq!(kept(&s), before);
}
#[test]
fn new_contents_are_seen_when_they_are_published() {
    let (mut h, s) = open(state(), "new");
    h.site().unwrap();
    let before = kept(&s);
    // An item of a plain collection waits here, with all that is changed of it.
    let c = h.create("Team", "Carl").unwrap();
    assert_eq!(kept(&s), before);
    let all = h.list("Team", "", 1).unwrap();
    assert_eq!((all.items[0].title.as_str(), all.items[0].draft, all.items[0].waiting, all.items.len()), ("Carl", true, true, 3));
    let id = c.item.clone();
    send(&mut h, &id, &[("job", text("Baker")), ("friends", Value::Items(vec![("Team/anna".into(), "Anna".into())]))]);
    assert_eq!(h.changes(false).unwrap().len(), 1);
    h.publish(&c.id, false).unwrap();
    let carl = s.lock().unwrap()["items"]["Team"][2].clone();
    assert_eq!((t(&carl["name"]), t(&carl["job"]), &carl["friends"]), ("Carl", "Baker", &json!(["anna"])));
    // Undoing takes it away, unless someone worked on it.
    s.lock().unwrap()["items"]["Team"][2]["job"] = json!("Cook");
    refused(h.undo(&c.id, false), "conflict");
    s.lock().unwrap()["items"]["Team"][2]["job"] = json!("Baker");
    h.undo(&c.id, false).unwrap();
    assert_eq!(kept(&s), before);
    let c = h.create("Team", "Dora").unwrap();
    h.discard(&c.id).unwrap();
    assert_eq!((h.changes(false).unwrap().len(), kept(&s)), (0, before.clone()));
    // Those that can be hidden are there at once, hidden.
    for list in ["articles", "*blog", "*products"] {
        let c = h.create(list, "Fresh").unwrap();
        let it = h.list(list, "Fresh", 1).unwrap();
        assert_eq!((it.items.len(), it.items[0].draft), (1, true), "{list}");
        h.publish(&c.id, false).unwrap();
        assert!(!h.list(list, "Fresh", 1).unwrap().items[0].draft, "{list}");
        h.undo(&c.id, false).unwrap();
        assert!(h.list(list, "Fresh", 1).unwrap().items[0].draft, "{list}");
        let c = h.create(list, "Other");
        if list != "*products" && list != "*blog" {
            h.discard(&c.unwrap().id).unwrap();
            assert!(h.list(list, "Other", 1).unwrap().items.is_empty())
        }
    }
}
#[test]
fn a_post_changes_and_comes_back() {
    let (mut h, s) = open(state(), "post");
    h.site().unwrap();
    let before = kept(&s);
    let id = "*blog/b1";
    let p = page(&mut h, id);
    assert_eq!(value(&p, id, "text"), Value::Rich("<p>We make shoes.</p>".into()));
    assert!(matches!(value(&p, id, "categories"), Value::Several(c, all) if c == ["c1"] && all[1] == ("c2".into(), "Care".into())));
    assert_eq!(value(&p, id, "seo_title"), text("Hello, shoes"));
    let labels = vec![("c1".into(), "News".into()), ("c2".into(), "Care".into())];
    let c = send(&mut h, id, &[("text", Value::Rich("<p>We make <strong>good</strong> shoes.</p>".into())), ("categories", Value::Several(vec!["c1".into(), "c2".into()], labels)), ("cover", Value::Picture(None)), ("slug", text("hi")), ("seo_about", text("Shoes")), ("comments", Value::Yes(false))]);
    assert_eq!(kept(&s), before);
    h.publish(&c, false).unwrap();
    {
        let v = s.lock().unwrap();
        let p = &v["posts"]["b1"];
        assert_eq!((p["richContent"]["nodes"][0]["nodes"].as_array().unwrap().len(), &p["richContent"]["metadata"]["id"], t(&p["slug"]), &p["media"]["displayed"], list(&p["seoData"]["tags"]).len()), (3, &json!("m"), "hi", &json!(false), 2));
    }
    // Wix still says there is something new: it is ours, and it is online.
    let again = send(&mut h, id, &[("title", text("Hi"))]);
    h.publish(&again, false).unwrap();
    h.undo(&again, false).unwrap();
    h.undo(&c, false).unwrap();
    let p = page(&mut h, id);
    assert!(matches!(value(&p, id, "cover"), Value::Picture(Some(p)) if p.id == "a.jpg" && p.alt == "A shoe"));
    let after = kept(&s);
    for at in ["richContent", "categoryIds", "slug", "commentingEnabled", "seoData", "title"] {
        assert_eq!(after["posts"]["b1"][at], before["posts"]["b1"][at], "{at}")
    }
    // Hidden, and back.
    let c = send(&mut h, id, &[("visible", Value::Yes(false))]);
    h.publish(&c, false).unwrap();
    assert!(s.lock().unwrap()["posts"].get("b1").is_none());
    h.undo(&c, false).unwrap();
    assert_eq!(s.lock().unwrap()["posts"]["b1"]["title"], "Hello");
}
#[test]
fn a_product_and_its_variants_change_and_come_back() {
    let (mut h, s) = open(state(), "product");
    h.site().unwrap();
    let before = kept(&s);
    let i = h.item("*products/shoe").unwrap();
    assert_eq!(i.options.iter().map(|o| (o.name.as_str(), o.values.join("/"))).collect::<Vec<_>>(), [("Size", "40/41".to_string()), ("Color", "Red".into())]);
    let seen: Vec<_> = i.variants.iter().map(|v| (v.id.as_str(), v.price.as_ref().unwrap().shown("€1.00"), v.sku.as_str(), v.stock, v.sold_out)).collect();
    assert_eq!(seen, [("*products/shoe/v1", "€50.00".to_string(), "S-v1", Some(3), false), ("*products/shoe/v2", "€55.50".into(), "S-v2", None, false)]);
    let bag = h.item("*products/bag").unwrap();
    assert!(bag.variants.is_empty() && bag.fields.iter().any(|f| f.id == "before" && f.value == Value::Price("100".into(), "EUR".into())));
    // A variant is changed by itself.
    let c = send(&mut h, "*products/shoe/v1", &[("price", Value::Price("45".into(), "EUR".into())), ("before", Value::Price("50".into(), "EUR".into())), ("stock", Value::Number(Some(0.0)))]);
    let i = h.item("*products/shoe").unwrap();
    assert_eq!((i.variants[0].price.as_ref().unwrap().shown("€1.00").as_str(), i.variants[0].sold_out, i.variants[0].waiting, i.variants[1].waiting), ("€45.00", true, true, false));
    assert_eq!(kept(&s), before);
    h.publish(&c, false).unwrap();
    assert_eq!(s.lock().unwrap()["stock"][0]["quantity"], 0);
    h.undo(&c, false).unwrap();
    assert_eq!(kept(&s), before);
    // The product with its words, its pictures in another order, and hidden.
    let p = page(&mut h, "*products/shoe");
    let Value::Pictures(mut pictures) = value(&p, "*products/shoe", "pictures") else { panic!() };
    pictures.swap(0, 1);
    let c = send(&mut h, "*products/shoe", &[("name", text("Blue shoe")), ("description", Value::Rich("<p>Softer.</p>".into())), ("pictures", Value::Pictures(pictures)), ("ribbon", text("")), ("visible", Value::Yes(false))]);
    h.publish(&c, false).unwrap();
    {
        let v = s.lock().unwrap();
        let p = &v["products"]["shoe"];
        assert_eq!((t(&p["name"]), &p["visible"], t(&p["media"]["itemsInfo"]["items"][0]["id"]), t(&p["media"]["itemsInfo"]["items"][0]["altText"]), &p["ribbon"]), ("Blue shoe", &json!(false), "b.jpg", "Top", &Json::Null));
        // Its variants were not even sent.
        assert_eq!(p["variantsInfo"]["variants"][0]["choices"][0]["optionChoiceIds"]["optionId"], "o1");
    }
    h.undo(&c, false).unwrap();
    let p = page(&mut h, "*products/shoe");
    assert_eq!((value(&p, "*products/shoe", "name"), value(&p, "*products/shoe", "ribbon"), value(&p, "*products/shoe", "visible")), (text("Red shoe"), text("New"), Value::Yes(true)));
    assert_eq!(s.lock().unwrap()["products"]["shoe"]["media"]["itemsInfo"]["items"][0]["id"], "a.jpg");
}
#[test]
fn a_variant_is_added_and_taken_away() {
    let (mut h, s) = open(state(), "vary");
    h.site().unwrap();
    let before = kept(&s);
    let o = |s: &str, c: &str| vec![("Color".to_string(), c.to_string()), ("Size".to_string(), s.to_string())];
    refused(h.vary("*products/shoe", &o("40", "Red")), "value");
    refused(h.vary("*products/shoe", &o("42", "Red")[..1]), "value");
    refused(h.vary("*products/bag", &o("42", "Red")), "type");
    let c = h.vary("*products/shoe", &o("42", "Red")).unwrap();
    refused(h.vary("*products/shoe", &o("42", "Red")), "value");
    assert_eq!(kept(&s), before);
    let i = h.item("*products/shoe").unwrap();
    let new = i.variants.last().unwrap();
    assert_eq!((i.variants.len(), new.options[0].1.as_str(), new.price.as_ref().unwrap().shown("€1.00").as_str(), new.waiting, i.options[0].values.join("/").as_str()), (3, "42", "€50.00", true, "40/41/42"));
    // Changed before it is there.
    let id = new.id.clone();
    send(&mut h, &id, &[("price", Value::Price("65".into(), "EUR".into())), ("sku", text("S-42")), ("in_stock", Value::Yes(true))]);
    s.lock().unwrap()["cut"] = json!("products/shoe");
    assert!(h.publish(&c.id, false).is_err());
    h.publish(&c.id, false).unwrap();
    {
        let v = s.lock().unwrap();
        let all = list(&v["products"]["shoe"]["variantsInfo"]["variants"]);
        assert_eq!((all.len(), t(&all[2]["sku"]), t(&all[2]["price"]["actualPrice"]["amount"])), (3, "S-42", "65"));
        assert_eq!(list(&v["stock"]).last().unwrap()["inStock"], true);
        assert_eq!(list(&v["products"]["shoe"]["options"][0]["choicesSettings"]["choices"]).len(), 3);
    }
    assert_eq!(h.item("*products/shoe").unwrap().variants.len(), 3);
    h.undo(&c.id, false).unwrap();
    let after = kept(&s);
    assert_eq!(after["products"], before["products"]);
}
#[test]
fn an_older_shop_changes_and_comes_back() {
    let start = state();
    start.lock().unwrap()["catalog"] = json!("V1_CATALOG");
    let (mut h, s) = open(start, "old");
    assert_eq!(h.site().unwrap().lists.last().unwrap().count, 2);
    let before = kept(&s);
    let id = "*products/old-bag";
    let p = page(&mut h, id);
    let price = |v: &str| Value::Price(v.into(), "EUR".into());
    assert_eq!((value(&p, id, "price"), value(&p, id, "before"), value(&p, id, "stock"), value(&p, id, "description")), (price("15"), price("20"), Value::Number(Some(4.0)), Value::Rich("<p>Old</p>".into())));
    let Value::Pictures(mut pictures) = value(&p, id, "pictures") else { panic!() };
    pictures.push(h.upload("x.png", PNG, "").unwrap());
    let c = send(&mut h, id, &[("price", price("12.5")), ("before", price("")), ("stock", Value::Number(Some(7.0))), ("pictures", Value::Pictures(pictures)), ("name", text("Bag"))]);
    assert_eq!(kept(&s), before);
    h.publish(&c, false).unwrap();
    {
        let v = s.lock().unwrap();
        let p = &v["old"][0];
        assert_eq!((&p["priceData"]["discountedPrice"], &p["stock"]["quantity"], list(&p["media"]["items"]).len(), &p["stock"]["trackInventory"]), (&json!(12.5), &json!(7), 2, &json!(true)));
    }
    h.undo(&c, false).unwrap();
    let p = page(&mut h, id);
    assert_eq!((value(&p, id, "price"), value(&p, id, "before"), value(&p, id, "stock"), value(&p, id, "name")), (price("15"), price("20"), Value::Number(Some(4.0)), text("Old bag")));
    assert_eq!(s.lock().unwrap()["old"][0]["media"], start_media());
    // Its variants are there, each with its price; it makes them itself.
    let i = h.item("*products/old-shoe").unwrap();
    assert_eq!(i.variants.iter().map(|v| (v.options[0].1.as_str(), v.price.as_ref().unwrap().shown("€1.00"), v.sold_out)).collect::<Vec<_>>(), [("S", "€30.00".to_string(), false), ("L", "€35.00".into(), true)]);
    refused(h.vary("*products/old-shoe", &[("Size".into(), "M".into())]), "type");
    let c = send(&mut h, "*products/old-shoe/ov2", &[("price", price("36")), ("visible", Value::Yes(false)), ("stock", Value::Number(Some(5.0)))]);
    h.publish(&c, false).unwrap();
    assert!(h.item("*products/old-shoe").unwrap().variants[1].hidden);
    h.undo(&c, false).unwrap();
    assert!(!h.item("*products/old-shoe").unwrap().variants[1].hidden);
    let c = h.create("*products", "Fresh").unwrap();
    h.discard(&c.id).unwrap();
    assert_eq!(list(&s.lock().unwrap()["old"]).len(), 2);
}
fn start_media() -> Json {
    state().lock().unwrap()["old"][0]["media"].clone()
}
#[test]
fn a_thousand_products_and_items_stay_quick() {
    let start = state();
    {
        let mut v = start.lock().unwrap();
        for i in 0..1000 {
            let mut p = v["products"]["bag"].clone();
            (p["id"], p["name"]) = (json!(format!("p{i}")), json!(format!("Bag {i}")));
            v["products"][format!("p{i}")] = p;
            v["items"]["Team"].as_array_mut().unwrap().push(json!({ "_id": format!("n{i}"), "name": format!("N {i}"), "friends": [] }));
        }
    }
    let (mut h, s) = open(start, "many");
    let from = std::time::Instant::now();
    h.site().unwrap();
    for (list, many) in [("*products", 1002), ("Team", 1002)] {
        let pages = h.list(list, "", 1).unwrap().pages;
        let mut seen = std::collections::BTreeSet::new();
        for n in 1..=pages {
            seen.extend(h.list(list, "", n).unwrap().items.into_iter().map(|i| i.id))
        }
        assert_eq!(seen.len(), many, "{list}");
    }
    // A page further on goes through those before it once, whoever asks first.
    let (mut other, _) = (open(s.clone(), "many-b").0, ());
    other.site().unwrap();
    s.lock().unwrap()["asked"] = json!(0);
    assert_eq!(other.list("*products", "", 21).unwrap().items.len(), 2);
    assert!(s.lock().unwrap()["asked"].as_u64().unwrap() <= 23);
    assert!(from.elapsed().as_secs() < 20, "{:?}", from.elapsed());
}

#[test]
fn serves_the_screens_of_the_app() {
    common::stays(|| open(state(), "s"))
}
