// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A shop at Shopify, changed and put back. The shop is `shopify/shop.mjs`, which holds each question to Shopify's own
//! description of its API; that description is Shopify's and is not here: without `KALKA_SHOPIFY_SCHEMA`, its path, and
//! `GRAPHQL_AT`, a file beside which Node finds `graphql`, these trials say so and stop.
use kalka_net::{Ask, Net};
use kalka_sites::Trouble;
use kalka_sites::model::*;
use kalka_sites::shopify::{Key, Shopify, home};
use serde_json::{Value as Json, json};
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::time::Instant;

struct Shop {
    at: String,
    run: Child,
}
impl Drop for Shop {
    fn drop(&mut self) {
        let _ = self.run.kill();
        let _ = self.run.wait();
    }
}
fn shop(many: usize) -> Option<Shop> {
    shop_with(many, "")
}
fn shop_with(many: usize, theme: &str) -> Option<Shop> {
    let Ok(schema) = std::env::var("KALKA_SHOPIFY_SCHEMA") else {
        eprintln!("not tried: KALKA_SHOPIFY_SCHEMA says no schema");
        return None;
    };
    // One for each trial, on a port that is free.
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let mut run = Command::new("node").arg(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/shopify/shop.mjs")).arg(schema).arg(port.to_string()).env("MANY", many.to_string()).env("THEME", theme).stdout(Stdio::piped()).spawn().unwrap();
    let mut at = String::new();
    BufReader::new(run.stdout.take().unwrap()).read_line(&mut at).unwrap();
    Some(Shop { at: at.trim().into(), run })
}
impl Shop {
    fn control(&self, what: Json) -> Json {
        Net::new().send(Ask::post(format!("{}/control", self.at)).json(&what)).unwrap().json(64 << 20).unwrap()
    }
    /// All it holds, but for when it was changed; a content's own fields are in no order.
    fn all(&self) -> Json {
        fn tidy(v: &mut Json) {
            match v {
                Json::Object(o) => o.iter_mut().for_each(|(k, v)| {
                    if let (true, Json::Array(a)) = (k == "added", &mut *v) {
                        a.sort_by_key(|m| m["key"].to_string())
                    }
                    tidy(v)
                }),
                Json::Array(a) => a.iter_mut().for_each(tidy),
                _ => {}
            }
        }
        let mut all = self.control(json!({}))["shop"].take();
        tidy(&mut all);
        all
    }
    fn open(&self, key: &str) -> Shopify {
        Shopify::new(&Net::new(), &self.at, Key::Token(key.into()), None).unwrap()
    }
}
/// Where two states of a shop are not the same.
fn apart(a: &Json, b: &Json, at: &str) -> Vec<String> {
    match (a, b) {
        (Json::Object(x), Json::Object(y)) => {
            let keys: std::collections::BTreeSet<&String> = x.keys().chain(y.keys()).collect();
            keys.into_iter().flat_map(|k| apart(&a[k], &b[k], &format!("{at}/{k}"))).collect()
        }
        (Json::Array(x), Json::Array(y)) if x.len() == y.len() => (0..x.len()).flat_map(|i| apart(&x[i], &y[i], &format!("{at}/{i}"))).collect(),
        _ if a == b => vec![],
        // None of its own fields, said in two ways.
        (Json::Array(x), Json::Null) if x.is_empty() => vec![],
        _ => vec![format!("{at}: {a} | {b}")],
    }
}
#[track_caller]
fn same(a: &Json, b: &Json) {
    let d = apart(a, b, "");
    assert!(d.is_empty(), "{}", d.join("\n"))
}
fn at(item: &str, field: &str) -> Origin {
    Origin::Field { item: item.into(), field: field.into() }
}
fn set(item: &str, field: &str, v: Value) -> Edit {
    Edit { on: at(item, field), what: What::Value(v) }
}
fn text(t: &str) -> Value {
    Value::Text(t.into())
}
fn eur(p: &str) -> Value {
    Value::Price(p.into(), "EUR".into())
}
fn find(s: &mut Shopify, list: &str, title: &str) -> String {
    s.list(list, title, 1).unwrap().items.iter().find(|b| b.title == title).unwrap_or_else(|| panic!("no {title}")).id.clone()
}
fn field(s: &mut Shopify, item: &str, name: &str) -> Field {
    let i = s.item(item).unwrap();
    i.fields.iter().find(|f| f.id == name).unwrap_or_else(|| panic!("no {name}")).clone()
}
/// Sends them all; each content gives one change.
fn send(s: &mut Shopify, items: &[&str], edits: &[Edit]) -> Vec<Change> {
    let mut page = s.open(Some(items[0])).unwrap();
    for i in &items[1..] {
        s.add(&mut page, i).unwrap()
    }
    s.send(&page, edits).unwrap().into_iter().map(|d| d.done.unwrap().unwrap()).collect()
}
fn why<T: std::fmt::Debug>(r: Result<T, Trouble>) -> String {
    match r {
        Err(Trouble::Refused(c, _)) => c,
        r => panic!("{r:?}"),
    }
}

#[test]
fn a_shop_says_what_it_has_and_what_one_may_do() {
    let Some(shop) = shop(0) else { return };
    let mut s = shop.open("full");
    let site = s.site().unwrap();
    assert_eq!((site.tool.as_str(), site.name.as_str(), site.may), ("shopify", "Shoes", May { write: true, publish: true, upload: true, restyle: true }));
    let lists: Vec<_> = site.lists.iter().map(|l| (l.name.as_str(), l.count, l.grows)).collect();
    assert_eq!(lists, [("Products", 2, true), ("Collections", 1, true), ("Pages", 1, true), ("News", 1, true), ("Places", 1, true), ("Size guides", 0, false), ("Theme", 6, false)]);
    let all = s.list("product", "", 1).unwrap();
    assert_eq!((all.pages, all.items.len(), all.items[1].price.clone()), (1, 2, kalka_sites::Money::read("19.90", "EUR")));
    assert_eq!(s.list("product", "ru", 1).unwrap().items.len(), 1);
    assert_eq!(s.list("page", "abo status:x", 1).unwrap().items.len(), 0);

    let runner = s.item(&all.items[0].id).unwrap();
    assert_eq!((runner.options.len(), runner.variants.len(), runner.variants[0].stock), (2, 6, Some(5)));
    assert!(runner.variants[0].picture.is_some() && runner.variants[1].inherits == ["picture"]);
    let of = |n: &str| runner.fields.iter().find(|f| f.id == n).unwrap();
    assert!(runner.fields.iter().all(|f| f.id != "price" && f.id != "shopify.fabric"));
    assert_eq!(of("custom.material").value, text("Wool"));
    assert_eq!(of("custom.care").value, Value::Rich("<p>Wash <strong>cold</strong></p>".into()));
    assert!(matches!(&of("pictures").value, Value::Pictures(p) if p.len() == 3 && p[0].alt == "From the side"));
    // One of the products it goes with is gone.
    assert!(matches!(&of("custom.goes_with").value, Value::Items(i) if i.len() == 1 && i[0].1 == "Cap") && of("custom.goes_with").lost == 1);
    assert!(of("app--9--x.score").fixed && of("reviews.raw").fixed && !of("custom.season").fixed);

    let cap = s.item(&all.items[1].id).unwrap();
    assert!(cap.variants.is_empty() && cap.fields.iter().any(|f| f.id == "price" && f.value == eur("19.90")) && cap.fields.iter().any(|f| f.id == "stock" && !f.fixed));
    // Kept in two places: only their sum is known.
    assert!(field(&mut s, &runner.variants[1].id, "stock").fixed);
    let place = find(&mut s, "metaobject:shop_place", "Paris");
    assert!(matches!(field(&mut s, &place, "best").value, Value::Items(i) if i[0].1 == "Cap"));
}

#[test]
fn everything_is_changed_out_of_sight_then_put_back_the_same() {
    let Some(shop) = shop(0) else { return };
    let mut s = shop.open("full");
    s.site().unwrap();
    let before = shop.all();
    let (runner, cap) = (find(&mut s, "product", "Runner"), find(&mut s, "product", "Cap"));
    let (winter, about, place) = (find(&mut s, "collection", "Winter"), find(&mut s, "page", "About"), find(&mut s, "metaobject:shop_place", "Paris"));
    let news = s.site().unwrap().lists[3].id.clone();
    let snow = find(&mut s, &news, "Snow");
    let size = s.item(&runner).unwrap().variants[0].id.clone();
    let pictures = |s: &mut Shopify| match field(s, &runner, "pictures").value {
        Value::Pictures(p) => p,
        _ => panic!(),
    };
    let mut p = pictures(&mut s);
    // The last one first, another for the second, which a variant shows, and other words for the first.
    p[0].alt = "Seen from the left".into();
    let gone = p.remove(1);
    p.reverse();
    let new = s.upload("lace.png", include_bytes!("dot.png"), "A lace").unwrap();
    p.push(new.clone());
    let edits = [
        Edit { on: at(&runner, "title"), what: What::Words("Runner <b>2</b>".into()) },
        set(&runner, "body", Value::Rich("<p>New.</p>".into())),
        set(&runner, "handle", text("runner-2")),
        set(&runner, "tags", text("new, wool ,")),
        set(&runner, "seo_title", text("The runner")),
        set(&runner, "pictures", Value::Pictures(p.clone())),
        set(&runner, "custom.material", text("")),
        set(&runner, "custom.care", Value::Rich("<ul><li>Dry</li></ul>".into())),
        set(&runner, "custom.weight", Value::Number(Some(1.5))),
        set(&runner, "custom.season", Value::Choice("Winter".into(), vec![])),
        set(&runner, "custom.sketch", Value::Picture(Some(new.clone()))),
        Edit { on: at(&cap, "price"), what: What::Words("21,5 €".into()) },
        set(&cap, "before", eur("")),
        set(&cap, "stock", Value::Number(Some(3.0))),
        set(&cap, "status", Value::Choice("DRAFT".into(), vec![])),
        set(&size, "price", eur("85")),
        set(&size, "sku", text("X")),
        set(&size, "barcode", text("BOX-8, BOX-7")),
        set(&size, "custom.lining", Value::Yes(true)),
        set(&winter, "title", text("Snow shoes")),
        set(&winter, "order", Value::Choice("PRICE_ASC".into(), vec![])),
        Edit { on: at(&winter, "picture"), what: What::Picture { picture: Picture::New { name: "a.png".into(), bytes: include_bytes!("dot.png").to_vec() }, alt: Some("Dot".into()) } },
        set(&winter, "visible", Value::Yes(false)),
        set(&about, "body", Value::Rich("<p>Since 1999.</p>".into())),
        set(&about, "seo_title", text("Who we are")),
        set(&about, "custom.since", Value::Date("1999-01-02".into())),
        set(&snow, "summary", Value::Rich("<p>Cold</p>".into())),
        set(&snow, "author", text("Kim")),
        set(&place, "since", Value::Number(Some(2002.0))),
        set(&place, "$visible", Value::Yes(false)),
    ];
    let all = send(&mut s, &[&runner, &cap, &size, &winter, &about, &snow, &place], &edits);
    assert_eq!(all.len(), 7);
    // Two pictures were added to the library; the rest is as it was.
    let quiet = |mut v: Json| {
        v.as_object_mut().unwrap().remove("files");
        v
    };
    same(&quiet(shop.all()), &quiet(before.clone()));
    // The person sees it already.
    let seen = s.item(&runner).unwrap();
    assert_eq!((seen.title.as_str(), seen.variants[0].price.clone(), seen.variants[0].waiting), ("Runner 2", kalka_sites::Money::read("85", "EUR"), true));
    assert!(s.list("product", "", 1).unwrap().items.iter().all(|b| b.waiting));
    assert_eq!(pictures(&mut s).iter().map(|p| p.alt.as_str()).collect::<Vec<_>>(), ["", "Seen from the left", "A lace"]);

    let live: Vec<Change> = all.iter().map(|c| s.publish(&c.id, false).unwrap()).collect();
    assert!(live.iter().all(|c| c.live) && s.changes(false).unwrap().is_empty());
    let now = shop.all();
    let p = &now["products"][0];
    assert_eq!((&p["title"], &p["handle"], &p["tags"], &p["seo"]["title"]), (&json!("Runner 2"), &json!("runner-2"), &json!(["new", "wool"]), &json!("The runner")));
    let kinds: Vec<&str> = p["media"].as_array().unwrap().iter().map(|m| m["mediaContentType"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["IMAGE", "VIDEO", "IMAGE", "IMAGE"], "a film stays where it was");
    assert_eq!((&p["variants"][0]["price"], &p["variants"][1]["price"], &p["variants"][0]["media"]), (&json!("85.00"), &json!("80.00"), &Json::Null));
    let c = &now["products"][1];
    assert_eq!((&c["variants"][0]["price"], &c["variants"][0]["compareAtPrice"], &c["variants"][0]["stock"], &c["status"]), (&json!("21.50"), &Json::Null, &json!(3), &json!("DRAFT")));
    assert_eq!((&now["collections"][0]["online"], &now["collections"][0]["image"]["altText"], &now["made"][0]["status"]), (&json!(false), &json!("Dot"), &json!("DRAFT")));
    assert_eq!(pictures(&mut s)[2].id, new.id);

    for c in live.iter().rev() {
        s.undo(&c.id, false).unwrap();
    }
    let mut after = shop.all();
    // A picture a collection had is another copy of the same, and the words of one in the library are back too.
    let mut before = before;
    for v in [&mut after, &mut before] {
        let url = &mut v["collections"][0]["image"]["url"];
        *url = json!(url.as_str().unwrap().split('?').next().unwrap());
    }
    for list in ["products", "collections", "pages", "articles", "made"] {
        same(&after[list], &before[list])
    }
    assert_eq!(pictures(&mut s)[1].id, gone.id);
    assert!(s.changes(true).unwrap().is_empty());
}

#[test]
fn someone_else_at_work_loses_nothing() {
    let Some(shop) = shop(0) else { return };
    let mut s = shop.open("full");
    s.site().unwrap();
    let cap = find(&mut s, "product", "Cap");
    // Between the reading and the sending.
    let page = s.open(Some(&cap)).unwrap();
    shop.control(json!({ "set": "Cap", "with": { "title": "Hat", "vendor": "Other" } }));
    let sent = s.send(&page, &[set(&cap, "title", text("Bonnet"))]).unwrap();
    assert_eq!(why(sent.into_iter().next().unwrap().done), "version");
    // Another field of the same content is no matter.
    let c = s.send(&page, &[set(&cap, "price", eur("30"))]).unwrap().remove(0).done.unwrap().unwrap();
    // Between the sending and the publishing.
    let v = s.item(&cap).unwrap();
    assert_eq!(v.title, "Hat");
    shop.control(json!({ "set": "CAP", "with": { "price": "22.00" } }));
    assert_eq!(why(s.publish(&c.id, false)), "conflict");
    assert_eq!(shop.all()["products"][1]["variants"][0]["price"], "22.00");
    s.publish(&c.id, true).unwrap();
    // After it, before undoing: a sale does not count, another price does.
    shop.control(json!({ "set": "CAP", "with": { "stock": 4 } }));
    shop.control(json!({ "set": "CAP", "with": { "price": "31.00" } }));
    assert_eq!(why(s.undo(&c.id, false)), "conflict");
    s.undo(&c.id, true).unwrap();
    assert_eq!(shop.all()["products"][1]["variants"][0]["price"], "19.90");
    // Someone buys one while the stock is changed.
    let c = send(&mut s, &[&cap], &[set(&cap, "stock", Value::Number(Some(50.0)))]).remove(0);
    shop.control(json!({ "set": "CAP", "with": { "stock": 3 } }));
    assert_eq!(why(s.publish(&c.id, false)), "conflict");
    s.discard(&c.id).unwrap();
    // The product goes away.
    let c = send(&mut s, &[&cap], &[set(&cap, "title", text("Bonnet"))]).remove(0);
    shop.control(json!({ "set": "Hat", "gone": true }));
    assert_eq!(why(s.publish(&c.id, false)), "gone");
    s.discard(&c.id).unwrap();
    assert!(s.changes(false).unwrap().is_empty());
}

#[test]
fn a_line_that_is_cut_leaves_nothing_unknown() {
    let Some(shop) = shop(0) else { return };
    let folder = std::env::temp_dir().join(format!("kalka-shop-{}", std::process::id()));
    let open = || Shopify::new(&Net::new(), &shop.at, Key::App { id: "app".into(), secret: "s&cret".into() }, Some(folder.join("shoes.json"))).unwrap();
    let mut s = open();
    s.site().unwrap();
    let before = shop.all();
    let (cap, runner) = (find(&mut s, "product", "Cap"), find(&mut s, "product", "Runner"));
    let edits = [set(&cap, "title", text("Hat")), set(&cap, "price", eur("30")), set(&cap, "custom.material", text("Felt"))];
    // Cut after each step, once it is done, or before it reaches the shop; Kalka is even closed meanwhile.
    for step in ["productUpdate", "productVariantsBulkUpdate", "metafieldsSet"] {
        for when in ["cut", "before"] {
            for back in [false, true] {
                let c = send(&mut s, &[&cap], &edits).remove(0);
                shop.control(json!({ when: step }));
                assert!(matches!(s.publish(&c.id, false), Err(Trouble::Net(_))), "{step} {when}");
                s = open();
                assert_eq!(s.changes(false).unwrap(), std::slice::from_ref(&c));
                s.publish(&c.id, false).unwrap();
                let now = shop.all();
                assert_eq!((&now["products"][1]["title"], &now["products"][1]["variants"][0]["price"]), (&json!("Hat"), &json!("30.00")));
                if back {
                    shop.control(json!({ when: "productUpdate" }));
                    assert!(s.undo(&c.id, false).is_err());
                    s = open();
                }
                s.undo(&c.id, false).unwrap();
                let now = shop.all();
                same(&now, &before)
            }
        }
    }
    // A variant is not made twice.
    let c = s.vary(&runner, &[("Color".into(), "Red".into()), ("Size".into(), "44".into())]).unwrap();
    shop.control(json!({ "cut": "productVariantsBulkCreate" }));
    assert!(s.publish(&c.id, false).is_err());
    let c = s.publish(&c.id, false).unwrap();
    assert_eq!(shop.all()["products"][0]["variants"].as_array().unwrap().len(), 7);
    s.undo(&c.id, false).unwrap();
    // A shop that asks to be asked less is only slower, and a token taken back is made again.
    shop.control(json!({ "slow": 2 }));
    s.item(&cap).unwrap();
    shop.control(json!({ "over": true }));
    s.item(&cap).unwrap();
    std::fs::remove_dir_all(folder).unwrap()
}

#[test]
fn a_size_is_added_seen_and_taken_away() {
    let Some(shop) = shop(0) else { return };
    let mut s = shop.open("full");
    let runner = find(&mut s, "product", "Runner");
    let cap = find(&mut s, "product", "Cap");
    let before = shop.all();
    let of = |size: &str, color: &str| vec![("Size".to_string(), size.to_string()), ("Color".to_string(), color.to_string())];
    assert_eq!(why(s.vary(&cap, &of("44", "Red"))), "type");
    assert_eq!(why(s.vary(&runner, &of("41", "Red"))), "value");
    assert_eq!(why(s.vary(&runner, &of("44", "Red")[..1])), "value");
    let c = s.vary(&runner, &of("44", "Green")).unwrap();
    assert_eq!((c.title.as_str(), c.live), ("Runner, 44, Green", false));
    same(&shop.all(), &before);
    let seen = s.item(&runner).unwrap();
    assert!(seen.variants[6].id == c.item && seen.variants[6].hidden && seen.options[0].values.contains(&"44".to_string()));
    let c = send(&mut s, &[&c.item], &[set(&c.item, "price", eur("99")), set(&c.item, "sku", text("R-44")), set(&c.item, "custom.lining", Value::Yes(true))]).remove(0);
    let done = s.publish(&c.id, false).unwrap();
    assert_ne!(done.item, c.item);
    let v = s.item(&runner).unwrap().variants[6].clone();
    assert_eq!((v.price, v.sku.as_str(), v.stock, v.waiting), (kalka_sites::Money::read("99", "EUR"), "R-44", Some(0), false));
    assert_eq!(field(&mut s, &done.item, "custom.lining").value, Value::Yes(true));
    shop.control(json!({ "set": "R-44", "with": { "price": "98.00" } }));
    assert_eq!(why(s.undo(&done.id, false)), "conflict");
    s.undo(&done.id, true).unwrap();
    same(&shop.all(), &before);
    // A picture its product does not have comes with the variant, and goes with it.
    let one = seen.variants[1].id.clone();
    let new = s.upload("blue.png", include_bytes!("dot.png"), "").unwrap();
    let c = send(&mut s, &[&one], &[set(&one, "picture", Value::Picture(Some(new)))]).remove(0);
    s.publish(&c.id, false).unwrap();
    assert_eq!(shop.all()["products"][0]["media"].as_array().unwrap().len(), 5);
    s.undo(&c.id, false).unwrap();
    same(&shop.all()["products"], &before["products"]);
}

#[test]
fn a_new_content_is_a_draft_until_it_is_published() {
    let Some(shop) = shop(0) else { return };
    let mut s = shop.open("full");
    let news = s.site().unwrap().lists[3].id.clone();
    for (list, all) in [("product", "products"), ("collection", "collections"), ("page", "pages"), (news.as_str(), "articles"), ("metaobject:shop_place", "made")] {
        let before = shop.all();
        let c = s.create(list, "Boots").unwrap();
        let shows = |v: &Json| {
            let o = v[all].as_array().unwrap().last().unwrap().clone();
            match all {
                "products" => o["status"] == "ACTIVE" && o["online"] == true,
                "collections" => o["online"] == true,
                "made" => o["status"] == "ACTIVE",
                _ => o["isPublished"] == true,
            }
        };
        assert!(!shows(&shop.all()), "{list}");
        assert_eq!(s.item(&c.item).unwrap().title, "Boots");
        s.discard(&c.id).unwrap();
        same(&shop.all(), &before);
        let c = s.create(list, "Boots").unwrap();
        s.publish(&c.id, false).unwrap();
        assert!(shows(&shop.all()), "{list}");
        // A draft that is on the shop shows once it is active; one that waits for a day is left to Shopify.
        if *list == *"product" {
            shop.control(json!({ "set": c.item, "with": { "status": "DRAFT" } }));
            assert_eq!(field(&mut s, &c.item, "visible").value, Value::Yes(true));
            shop.control(json!({ "set": c.item, "with": { "status": "ACTIVE", "later": "2027-01-01T00:00:00Z" } }));
            let v = field(&mut s, &c.item, "visible");
            assert!(v.value == Value::Yes(false) && v.fixed);
            shop.control(json!({ "set": c.item, "with": { "later": null } }));
        }
        s.undo(&c.id, false).unwrap();
        assert!(!shows(&shop.all()), "{list}");
        // One someone worked on stays when its change is dropped.
        let c = s.create(list, "Sandals").unwrap();
        shop.control(json!({ "set": c.item, "with": { "handle": "mine" } }));
        s.discard(&c.id).unwrap();
        assert!(s.item(&c.item).is_ok());
        shop.control(json!({}));
        let many = |v: &Json| v[all].as_array().unwrap().len();
        assert_eq!(many(&shop.all()), many(&before) + 2);
    }
    assert_eq!(why(s.create("metaobject:size_guide", "Men")), "type");
}

#[test]
fn an_account_only_does_what_it_may() {
    let Some(shop) = shop(0) else { return };
    let mut s = shop.open("read");
    assert!(!s.site().unwrap().may.write);
    let cap = find(&mut s, "product", "Cap");
    let page = s.open(Some(&cap)).unwrap();
    assert_eq!(s.plan(&page, &[set(&cap, "title", text("Hat"))]), [Err(Cannot::Rights)]);
    assert_eq!(why(s.upload("a.png", include_bytes!("dot.png"), "")), "rights");
    // Texts only: products are not even in the lists.
    let mut s = shop.open("texts");
    let site = s.site().unwrap();
    assert_eq!(site.lists.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(), ["Pages", "News"]);
    let about = find(&mut s, "page", "About");
    let c = send(&mut s, &[&about], &[set(&about, "title", text("Us"))]).remove(0);
    s.publish(&c.id, false).unwrap();
    s.undo(&c.id, false).unwrap();
    assert_eq!(why(s.item(&cap)), "rights");
    // What the app asks for: everything is read, only pages are written, and the rest opens in Shopify.
    let mut s = shop.open("asked");
    let site = s.site().unwrap();
    assert!(site.may.write && site.may.upload && site.lists.iter().all(|l| l.grows == (l.name == "Pages")), "{:?}", site.lists);
    let about = find(&mut s, "page", "About");
    let c = send(&mut s, &[&about], &[set(&about, "title", text("Us"))]).remove(0);
    s.publish(&c.id, false).unwrap();
    s.undo(&c.id, false).unwrap();
    let page = s.open(Some(&cap)).unwrap();
    assert_eq!(s.plan(&page, &[set(&cap, "title", text("Hat"))]), [Err(Cannot::Rights)]);
    let runner = find(&mut s, "product", "Runner");
    let i = s.item(&runner).unwrap();
    let there = format!("{}/admin/products/{}", shop.at, runner.rsplit('/').next().unwrap());
    assert!(i.edit == there && s.item(&i.variants[0].id).unwrap().edit == there, "{}", i.edit);
    assert!(matches!(shop.open("gone").site(), Err(Trouble::Over)));
    let wrong = Shopify::new(&Net::new(), &shop.at, Key::App { id: "app".into(), secret: "no".into() }, None).unwrap().site();
    assert!(matches!(wrong, Err(Trouble::Over)));

    let mut s = shop.open("full");
    let page = s.open(Some(&cap)).unwrap();
    let runner = find(&mut s, "product", "Runner");
    let mut two = page.clone();
    s.add(&mut two, &runner).unwrap();
    let plan = s.plan(&two, &[
        set(&cap, "title", text("")),
        set(&cap, "price", eur("cheap")),
        set(&cap, "status", Value::Choice("GONE".into(), vec![])),
        set(&cap, "app--9--x.score", Value::Number(Some(1.0))),
        set(&cap, "custom.care", Value::Rich("<table></table>".into())),
        set(&cap, "custom.material", text("Something longer than twenty letters")),
        set(&cap, "custom.weight", Value::Number(Some(-1.0))),
        set(&cap, "stock", Value::Number(Some(1.5))),
        set(&cap, "title", Value::Yes(true)),
        set(&runner, "price", eur("5")),
        Edit { on: Origin::Unknown, what: What::Remove },
    ]);
    let no: Vec<Cannot> = plan.into_iter().enumerate().map(|(i, p)| p.err().unwrap_or_else(|| panic!("{i} is let through"))).collect();
    let v = Cannot::Value;
    assert_eq!(no, [v, v, v, Cannot::Given, v, v, v, v, Cannot::Kind, Cannot::Variants, Cannot::Unknown]);
    // What Shopify itself refuses says why, and changes nothing.
    let before = shop.all();
    let c = send(&mut s, &[&cap], &[set(&cap, "handle", text("runner"))]).remove(0);
    assert_eq!(why(s.publish(&c.id, false)), "value");
    same(&shop.all(), &before);
    assert_eq!(home(&Net::new(), &shop.at).unwrap(), "https://shoes.myshopify.com");
}

#[test]
fn a_thousand_products_do_not_slow_it() {
    let Some(shop) = shop(1000) else { return };
    let mut s = shop.open("full");
    let start = Instant::now();
    assert_eq!(s.site().unwrap().lists[0].count, 1002);
    let far = s.list("product", "", 21).unwrap();
    assert_eq!((far.items.len(), far.pages), (2, 21));
    assert!(s.list("product", "", 22).unwrap().items.is_empty());
    let first = s.list("product", "sock", 1).unwrap();
    assert_eq!((first.items.len(), first.pages), (50, 2));
    let some: Vec<String> = first.items.iter().map(|b| b.id.clone()).collect();
    let refs: Vec<&str> = some.iter().map(String::as_str).collect();
    let edits: Vec<Edit> = some.iter().map(|i| set(i, "price", eur("9.50"))).collect();
    let all = send(&mut s, &refs, &edits);
    for c in &all {
        s.publish(&c.id, false).unwrap();
    }
    for c in &all {
        s.undo(&c.id, false).unwrap();
    }
    eprintln!("fifty prices changed and put back in {:?}", start.elapsed());
    assert!(start.elapsed().as_secs() < 60)
}

#[test]
fn each_language_is_an_item_of_its_own() {
    let Some(shop) = shop(0) else { return };
    let mut s = shop.open("full");
    let (runner, place) = (find(&mut s, "product", "Runner"), find(&mut s, "metaobject:shop_place", "Paris"));
    let before = shop.all();
    let own = s.item(&runner).unwrap();
    let said: Vec<_> = own.translations.iter().map(|b| (b.language.as_str(), b.title.as_str(), b.draft)).collect();
    assert_eq!((own.language.as_str(), said), ("English", vec![("French", "Coureur", false), ("German", "Runner", true)]));
    let (french, german) = (own.translations[0].id.clone(), own.translations[1].id.clone());
    let fr = s.item(&french).unwrap();
    assert_eq!((fr.title.as_str(), fr.language.as_str(), fr.address.clone()), ("Coureur", "French", format!("{}/fr/products/runner", shop.at)));
    assert_eq!(fr.translations.iter().map(|b| b.language.as_str()).collect::<Vec<_>>(), ["English", "German"]);
    let of = |i: &Item, n: &str| i.fields.iter().find(|f| f.name == n).unwrap_or_else(|| panic!("no {n}")).clone();
    // Nothing said yet: one sees what visitors do.
    assert_eq!((of(&fr, "Description").value, of(&fr, "Description").instead), (Value::Rich(String::new()), Some(Value::Rich("<p>Runner, made to last.</p>".into()))));
    assert!(of(&fr, "Type").late && !of(&fr, "Title").late);
    assert_eq!((of(&fr, "Color, Red").value, of(&fr, "Color").instead, of(&fr, "Picture 1").instead), (text("Rouge"), Some(text("Color")), Some(text("From the side"))));
    // Prices are the same in every language, and an empty text has no translation.
    assert!(fr.variants.is_empty() && fr.fields.iter().all(|f| !matches!(f.id.as_str(), "price" | "seo_title" | "pictures" | "custom.goes_with")));

    let id = |n: &str| of(&fr, n).id;
    let edits = [
        set(&french, "title", text("Le coureur")),
        set(&french, &id("Description"), Value::Rich("<p>Fait pour durer.</p>".into())),
        set(&french, &id("Care"), Value::Rich("<p>Laver <em>\u{e0} froid</em></p>".into())),
        set(&french, &id("Color"), text("Couleur")),
        set(&french, &id("Color, Red"), text("")),
        set(&french, &id("Picture 1"), text("De c\u{f4}t\u{e9}")),
    ];
    let c = send(&mut s, &[&french], &edits).remove(0);
    same(&shop.all(), &before);
    assert_eq!(c.title, "Le coureur");
    assert!(s.item(&runner).unwrap().translations[0].waiting && !s.item(&runner).unwrap().fields.iter().any(|f| f.value == text("Le coureur")));
    // Cut between two of the things Shopify translates apart, then ended.
    shop.control(json!({ "cut": "translationsRegister" }));
    assert!(s.publish(&c.id, false).is_err());
    s.publish(&c.id, false).unwrap();
    let mut now = shop.all();
    assert_eq!(now["said"].as_object().unwrap().len(), 6);
    now["said"] = before["said"].clone();
    same(&now, &before);
    s.undo(&c.id, false).unwrap();
    same(&shop.all(), &before);

    // The text is written again while its translation waits: the translation would say something else.
    let c = send(&mut s, &[&german], &[set(&german, "title", text("Laeufer"))]).remove(0);
    shop.control(json!({ "set": runner, "with": { "title": "Walker" } }));
    assert_eq!(why(s.publish(&c.id, false)), "conflict");
    s.publish(&c.id, true).unwrap();
    s.undo(&c.id, false).unwrap();
    shop.control(json!({ "set": runner, "with": { "title": "Runner" } }));

    // A content of the owner's kinds, and one that is made in one language only.
    let p = s.item(&place).unwrap();
    let paris = p.translations[0].id.clone();
    let c = send(&mut s, &[&paris], &[set(&paris, "name", text("Paname"))]).remove(0);
    s.publish(&c.id, false).unwrap();
    assert_eq!(s.item(&place).unwrap().translations[0].title, "Paname");
    s.undo(&c.id, false).unwrap();
    same(&shop.all(), &before);
    // A key that sees no languages has none, and one that only reads does not write them.
    let about = find(&mut s, "page", "About");
    assert!(shop.open("texts").item(&about).unwrap().translations.is_empty());
    let mut s = shop.open("read");
    let page = s.open(Some(&french)).unwrap();
    assert_eq!(s.plan(&page, &[set(&french, "title", text("x"))]), [Err(Cannot::Rights)]);
    assert_eq!(why(s.item(&format!("{runner}?in=xx"))), "gone");
}

/// Runs with the language of themes too, which `LIQUID_AT` finds as `GRAPHQL_AT` does the other.
fn themed(many: usize) -> Option<Shop> {
    if std::env::var("LIQUID_AT").is_err() {
        eprintln!("not tried: LIQUID_AT says no liquidjs");
        return None;
    }
    shop(many)
}
const INDEX: &str = "theme:templates/index.json";
const HEADER: &str = "theme:sections/header-group.json";
const DATA: &str = "theme:config/settings_data.json";
fn on(item: &str, at: &str) -> Origin {
    Origin::Piece { item: item.into(), at: at.into() }
}
fn does(item: &str, at: &str, what: What) -> Edit {
    Edit { on: on(item, at), what }
}
fn style(k: &str, v: &str) -> What {
    What::Style { style: vec![(k.into(), v.into())], size: Size::All, state: State::Always, reach: Reach::Here }
}
/// A page without what Kalka says on it, nor spaces that show nowhere.
fn bare(html: &str) -> String {
    let mut out = html.to_string();
    for a in [FROM, FIELD] {
        out = out.split(&format!(" {a}=\"")).enumerate().map(|(i, p)| if i == 0 { p.to_string() } else { p.split_once('"').unwrap().1.to_string() }).collect()
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ").replace(" >", ">").replace("> <", "><").replace("section \"", "section\"")
}
fn visit(shop: &Shop, at: &str) -> String {
    bare(&String::from_utf8_lossy(&Net::new().send(Ask::get(format!("{}{at}", shop.at))).unwrap().bytes(1 << 20).unwrap()))
}
/// What waits is drawn as the site will draw it, once it is published; then undone, all is as before.
fn round(s: &mut Shopify, shop: &Shop, item: Option<&str>, at: &str, edits: &[Edit]) -> String {
    let (before, page) = (shop.all(), visit(shop, at));
    let open = s.open(item).unwrap();
    for (e, p) in edits.iter().zip(s.plan(&open, edits)) {
        assert!(p.is_ok(), "{e:?}: {p:?}")
    }
    let sent: Vec<Change> = s.send(&open, edits).unwrap().into_iter().map(|d| d.done.unwrap().unwrap()).collect();
    assert_eq!(shop.all()["theme"], before["theme"], "nobody sees it");
    let seen = bare(s.open(item).unwrap().html.as_ref().unwrap());
    for c in &sent {
        s.publish(&c.id, false).unwrap_or_else(|e| panic!("{e:?}"));
    }
    let live = visit(shop, at);
    // The same styles, wherever they are written; and a picture in the size its section asks for.
    let plain = |t: &str| {
        let mut out = String::new();
        for (i, p) in t.split("<style").enumerate() {
            out += if i == 0 { p } else { p.split_once("</style>").unwrap().1 }
        }
        let out = out.replace("> ", ">").replace(" <", "<");
        let out = out.replace("template--0__", "template--55__").replace("sections--0__", "sections--77__");
        // The code Shopify puts before the name of a block is its own business.
        let mut bare = String::new();
        for (i, p) in out.split("shopify-block-A").enumerate() {
            bare += if i == 0 { p } else { p.split_once("__").unwrap().1 }
        }
        bare
    };
    let apart: Vec<_> = plain(&live).split('<').map(String::from).zip(plain(&seen).split('<').map(String::from)).filter(|(a, b)| a != b && !a.starts_with("img")).collect();
    assert!(apart.is_empty() && plain(&live).matches('<').count() == plain(&seen).matches('<').count(), "{apart:#?}\n{live}\n{seen}");
    let again = s.open(item).unwrap();
    assert_eq!(bare(again.html.as_ref().unwrap()), live);
    for c in sent.iter().rev() {
        s.undo(&c.id, false).unwrap();
    }
    same(&shop.all()["theme"], &before["theme"]);
    assert_eq!(visit(shop, at), page);
    seen
}
/// What a page says of each of its elements: where it comes from, and its first words or its picture.
fn marks(html: &str) -> Vec<String> {
    let of = |tag: &str, a: &str| tag.split_once(&format!(" {a}=\"")).map(|x| x.1.split('"').next().unwrap().to_string());
    let mut out = vec![];
    for part in html.split('<').skip(1) {
        let (tag, _) = part.split_once('>').unwrap_or((part, ""));
        let (from, field) = (of(tag, FROM), of(tag, FIELD));
        if from.is_some() || field.is_some() {
            let name = tag.split([' ', '>']).next().unwrap();
            out.push(format!("{name} {}", from.into_iter().chain(field).collect::<Vec<_>>().join(" ")).replace("theme:templates/", "").replace("theme:sections/", "").replace("theme:config/", ""))
        }
    }
    out
}
#[test]
fn each_element_of_a_page_says_where_it_comes_from() {
    let Some(shop) = themed(0) else { return };
    let mut s = shop.open("full");
    let site = s.site().unwrap();
    assert!(site.may.restyle && site.lists.iter().any(|l| l.id == "theme" && l.count == 6), "{:?}", site.lists);
    assert!(site.colors.iter().any(|c| c.id == "color_schemes.scheme-1/text" && c.value == "#111111"), "{:?}", site.colors);
    let (runner, cap) = (find(&mut s, "product", "Runner"), find(&mut s, "product", "Cap"));
    let page = s.open(None).unwrap();
    let html = page.html.clone().unwrap();
    let want = [
        "div settings_data.json@bar".into(),
        "p settings_data.json@bar/text".into(),
        "div header-group.json@header".into(),
        "em header-group.json@header/tagline".into(),
        "div index.json@hero".into(),
        "img index.json@hero/image".into(),
        "h2 index.json@hero/title".into(),
        "div index.json@hero.text/text".into(),
        "div index.json@hero.go".into(),
        "span index.json@hero.go/label".into(),
        "div index.json@hero.one".into(),
        "h3 index.json@hero.one/title".into(),
        "p index.json@hero.one/text".into(),
        "div index.json@hero.two".into(),
        "h3 index.json@hero.two/title".into(),
        "p index.json@hero.two/text".into(),
        "div index.json@featured".into(),
        "h2 index.json@featured/heading".into(),
        format!("img {runner}#pictures"),
        format!("a {runner}#title"),
        format!("span {runner}#price"),
        format!("a {cap}#title"),
        format!("span {cap}#price"),
        "div index.json@last".into(),
        "h2 index.json@last/title".into(),
    ];
    let all: Vec<String> = marks(&html);
    assert_eq!(all, want, "{html}");
    // Without them it is the page of the site.
    assert_eq!(bare(&html), visit(&shop, "/"));
    let hero = &page.parts[INDEX].pieces["hero.go/label"];
    assert_eq!((hero.words.as_deref(), hero.link.as_deref(), page.parts[INDEX].touches, page.parts[HEADER].touches), (Some("See them all"), Some("shopify://collections/winter"), Some(1), None));

    // The page of a product: what it says of itself is its own, the rest is the template of all of them.
    let page = s.open(Some(&runner)).unwrap();
    let t = "product.json@main";
    let want = [
        "div settings_data.json@bar".to_string(), "p settings_data.json@bar/text".into(), "div header-group.json@header".into(), "em header-group.json@header/tagline".into(),
        format!("div {t}"), format!("img {runner}#pictures"), format!("img {runner}#pictures"), format!("img {runner}#pictures"),
        format!("div {t}.title"), format!("h1 {runner}#title"), format!("div {t}.price"), format!("b {runner}#price"), format!("div {t}.words"), format!("div {t}.words/text"), format!("div {t}.maker"), format!("div {t}.maker/text"), format!("div {t}.description"), format!("div {runner}#body"),
    ];
    assert_eq!(marks(page.html.as_ref().unwrap()), want, "{}", page.html.as_ref().unwrap());
    assert_eq!(page.parts["theme:templates/product.json"].touches, Some(2));
    // The layers of the design keep it.
    let (doc, ..) = kalka_web::from_marked(page.html.as_ref().unwrap(), &page.read).unwrap();
    let held = doc.write_page(0);
    assert!(held.contains(&format!("{FIELD}=\"{runner}#title\"")) && held.contains(&format!("{FROM}=\"theme:templates/{t}.words/text\"")), "{held}");
    // A page, and a template by itself: it is about one of the contents it draws.
    let about = find(&mut s, "page", "About");
    let m = marks(s.open(Some(&about)).unwrap().html.as_ref().unwrap());
    assert!(m.contains(&format!("h1 {about}#title")) && m.contains(&format!("div {about}#body")), "{m:?}");
    let shoes = s.open(Some("theme:templates/product.shoes.json")).unwrap();
    assert!(shoes.html.as_ref().unwrap().contains("Only for shoes") && shoes.parts.contains_key("theme:templates/product.shoes.json"));
}
#[test]
fn a_page_is_changed_out_of_sight_then_put_back_the_same() {
    let Some(shop) = themed(0) else { return };
    let mut s = shop.open("full");
    let png = || include_bytes!("dot.png").to_vec();
    let new = || Picture::New { name: "dot.png".into(), bytes: png() };
    let words = |w: &str| What::Words(w.into());
    let up = |to: &str, side| What::Move { near: on(INDEX, to), side };
    // Words, a link, a picture, a setting, the look.
    let seen = round(&mut s, &shop, None, "/", &[
        does(INDEX, "hero/title", words("Dry <em>feet</em>")),
        does(INDEX, "hero.text/text", words("<p>One</p><p>Two &amp; three</p>")),
        does(INDEX, "hero.go/label", words("Go <b>there</b> & back")),
        does(INDEX, "hero.go/label", What::Link("/pages/about".into())),
        does(INDEX, "hero/image", What::Picture { picture: new(), alt: Some("Dot".into()) }),
        does(INDEX, "hero.two/title", words("Other")),
        does(INDEX, "hero/title", style("color", "red")),
        does(HEADER, "header/tagline", words("Since 1999")),
        does(DATA, "bar/text", words("Free over 60 €")),
    ]);
    for has in ["Dry <em>feet</em>", "<p>One</p><p>Two &amp; three</p>", "Go there &amp; back", "href=\"/pages/about\"", "dot.png", "h2.hero__title { color: red; }", "Since 1999", "Free over 60 €"] {
        assert!(seen.contains(has), "{has}\n{seen}")
    }
    // Where things are, one after the other: each sees what the one before did.
    let seen = round(&mut s, &shop, None, "/", &[
        does(INDEX, "last", up("hero", Side::Before)),
        does(INDEX, "featured", What::Copy),
        does(INDEX, "featured", What::Remove),
        does(INDEX, "hero.one", up("hero.text", Side::Before)),
        does(INDEX, "hero.go", What::Copy),
        does(INDEX, "hero.two", What::Remove),
        does(INDEX, "hero.one/text", What::Remove),
    ]);
    assert!(seen.find("See you soon") < seen.find("Warm feet") && seen.matches("See them all").count() == 2 && !seen.contains("Second") && !seen.contains("First"), "{seen}");
    // A whole section copied, then changed inside before anyone sees it.
    let page = s.open(None).unwrap();
    let c = s.send(&page, &[does(INDEX, "hero", What::Copy)]).unwrap().remove(0).done.unwrap().unwrap();
    let page = s.open(None).unwrap();
    let copy = page.parts[INDEX].pieces.keys().find(|k| k.starts_with("hero_copy") && !k.contains(['.', '/'])).unwrap().clone();
    let c2 = s.send(&page, &[does(INDEX, &format!("{copy}/title"), words("A copy")), does(INDEX, &format!("{copy}.two"), up(&format!("{copy}.text"), Side::Before))]).unwrap().remove(0).done.unwrap().unwrap();
    assert_eq!(c.id, c2.id);
    let seen = s.open(None).unwrap().html.unwrap();
    assert!(seen.contains(&format!("{INDEX}@{copy}/title\">A copy")) && seen.contains(&format!("{INDEX}@hero/title\">Warm feet")), "{seen}");
    let page = s.open(None).unwrap();
    s.send(&page, &[does(INDEX, &format!("{copy}/title"), style("color", "blue"))]).unwrap().remove(0).done.unwrap().unwrap();
    let rule = format!("#shopify-section-template--55__{copy} h2.hero__title {{ color: blue; }}");
    assert!(s.open(None).unwrap().html.unwrap().contains(&rule));
    s.publish(&c.id, false).unwrap();
    assert!(visit(&shop, "/").contains(&rule));
    assert_eq!(visit(&shop, "/").matches("A copy").count(), 1);
    let before = shop.all();
    s.undo(&c.id, false).unwrap();
    assert!(s.changes(false).unwrap().is_empty() && before["theme"] != shop.all()["theme"]);
    // A design of Kalka as a section of its own, with its file, that goes with it.
    let made = New::Box { name: "Offer".into(), link: String::new(), style: vec![("padding".into(), "24px".into())].into(), inner: vec![
        New::Words { level: 2, html: "New <b>soles</b>".into(), style: vec![("color".into(), "#a00".into())].into() },
        New::Words { level: 0, html: "Until Sunday".into(), style: vec![].into() },
        New::Picture { picture: new(), alt: "Dot".into(), style: vec![].into() },
        New::Button { html: "See".into(), link: "/pages/about".into(), style: vec![].into() },
    ] };
    let seen = round(&mut s, &shop, None, "/", &[does(INDEX, "hero.text/text", What::Add { new: vec![made], side: Side::After })]);
    assert!(seen.contains("New <b>soles</b>") && seen.contains("<p>Until Sunday</p>") && seen.find("soles") < seen.find("Featured"), "{seen}");
    assert!(!shop.all()["theme"].as_object().unwrap().keys().any(|k| k.contains("kalka")));
    // A colour of the site, and settings that are neither words nor pictures.
    let cap = find(&mut s, "product", "Cap");
    let runner = find(&mut s, "product", "Runner");
    let page = s.open(None).unwrap();
    assert_eq!(page.parts[INDEX].fields.iter().find(|f| f.id == "featured/more").map(|f| &f.value), Some(&Value::Items(vec![(cap.clone(), "Cap".into())])));
    let edits = [
        Edit { on: Origin::Unknown, what: What::Color { id: "color_schemes.scheme-1/text".into(), value: "#222222".into() } },
        set(INDEX, "hero/columns", Value::Number(Some(3.2))),
        set(INDEX, "hero/color_scheme", Value::Choice("scheme-2".into(), vec![])),
        set(INDEX, "featured/more", Value::Items(vec![(runner.clone(), "Runner".into()), (cap.clone(), "Cap".into())])),
        set(INDEX, "featured/show_price", Value::Yes(false)),
    ];
    let before = shop.all();
    let all: Vec<Change> = s.send(&page, &edits).unwrap().into_iter().map(|d| d.done.unwrap().unwrap()).collect();
    for c in &all {
        s.publish(&c.id, false).unwrap();
    }
    let t = shop.all()["theme"].take();
    let index = t["templates/index.json"].as_str().unwrap();
    assert!(index.contains("\"columns\": 3") && index.contains("\"runner\",") && index.contains("\"show_price\": false") && index.starts_with("/*") && index.contains("shopify://"), "{index}");
    assert!(t["config/settings_data.json"].as_str().unwrap().contains("#222222"));
    for c in all.iter().rev() {
        s.undo(&c.id, false).unwrap();
    }
    same(&shop.all()["theme"], &before["theme"]);
    // Changes given back leave nothing.
    let page = s.open(None).unwrap();
    s.send(&page, &[does(INDEX, "hero/title", words("X"))]).unwrap();
    let page = s.open(None).unwrap();
    assert!(s.send(&page, &[does(INDEX, "hero/title", words("Warm feet"))]).unwrap().remove(0).done.unwrap().is_none());
    assert!(s.changes(false).unwrap().is_empty());
}
#[test]
fn a_template_keeps_what_its_words_come_from() {
    let Some(shop) = themed(0) else { return };
    let mut s = shop.open("full");
    let runner = find(&mut s, "product", "Runner");
    let t = "theme:templates/product.json";
    let round_it = |s: &mut Shopify, edits: &[Edit]| round(s, &shop, Some(&runner), "/products/runner", edits);
    let page = s.open(Some(&runner)).unwrap();
    assert_eq!((page.parts[t].pieces["main.words/text"].shows.clone(), page.parts[t].pieces["main.words/text"].takes), (None, Takes::Words));
    // The words around the name of the product change; the name stays the one of each.
    let seen = round_it(&mut s, &[does(t, "main.words/text", What::Words("<p>Look: the <em>Runner</em> again</p>".into()))]);
    assert!(seen.contains("Look: the <em>Runner</em> again"), "{seen}");
    let page = s.open(Some(&runner)).unwrap();
    assert_eq!(s.plan(&page, &[does(t, "main.words/text", What::Words("<p>No name</p>".into()))]), [Err(Cannot::Given)]);
    // A field shown by an element, for all the products, then words of its own again.
    let seen = round_it(&mut s, &[does(t, "main.maker/text", What::Show(Some("custom.material".into())))]);
    assert!(seen.contains("<p>Wool</p>"), "{seen}");
    let page = s.open(Some(&runner)).unwrap();
    let c = s.send(&page, &[does(t, "main.maker/text", What::Show(Some("title".into())))]).unwrap().remove(0).done.unwrap().unwrap();
    s.publish(&c.id, false).unwrap();
    let page = s.open(Some(&runner)).unwrap();
    let p = &page.parts[t].pieces["main.maker/text"];
    assert_eq!((p.shows.as_deref(), p.frees), (Some("title"), true));
    // What the product says itself is changed on the product, and drawn at once.
    let cap = find(&mut s, "product", "Cap");
    let page = s.open(Some(&cap)).unwrap();
    let edits = [Edit { on: at(&cap, "title"), what: What::Words("Beanie".into()) }, Edit { on: at(&cap, "price"), what: What::Words("€21.50".into()) }];
    s.send(&page, &edits).unwrap();
    let seen = bare(s.open(Some(&cap)).unwrap().html.as_ref().unwrap());
    assert!(seen.contains("<h1>Beanie</h1>") && seen.contains("<b>€21.50</b>"), "{seen}");
    let home = bare(s.open(None).unwrap().html.as_ref().unwrap());
    assert!(home.contains("Beanie</a>") && home.contains("€21.50"), "{home}");
}
#[test]
fn a_theme_is_never_written_over_someone() {
    let Some(shop) = themed(0) else { return };
    let mut s = shop.open("full");
    let words = |w: &str| What::Words(w.into());
    let change = |s: &mut Shopify, e: &[Edit]| {
        let page = s.open(None).unwrap();
        s.send(&page, e).unwrap().remove(0).done.unwrap().unwrap()
    };
    let file = |shop: &Shop| shop.all()["theme"]["templates/index.json"].as_str().unwrap().to_string();
    let first = file(&shop);
    // Someone else changed other words of the same page: both are there.
    let c = change(&mut s, &[does(INDEX, "hero/title", words("Mine"))]);
    shop.control(json!({ "write": { "templates/index.json": first.replace("See you soon", "Theirs") } }));
    s.publish(&c.id, false).unwrap();
    assert!(file(&shop).contains("Mine") && file(&shop).contains("Theirs"));
    // The same words: nothing is written unless one says so.
    shop.control(json!({ "write": { "templates/index.json": file(&shop).replace("Mine", "Ours") } }));
    assert_eq!(why(s.undo(&c.id, false)), "conflict");
    s.undo(&c.id, true).unwrap();
    assert!(file(&shop).contains("Warm feet") && file(&shop).contains("Theirs"));
    // Read, then changed by someone, then sent.
    shop.control(json!({ "write": { "templates/index.json": first } }));
    let page = s.open(None).unwrap();
    shop.control(json!({ "write": { "templates/index.json": first.replace("Warm feet", "Theirs") } }));
    assert_eq!(why(s.send(&page, &[does(INDEX, "hero/title", words("Mine"))]).unwrap().remove(0).done), "version");
    assert_eq!(why(s.send(&page, &[does(INDEX, "hero", What::Remove)]).unwrap().remove(0).done), "version");
    // A line that is cut once it is written, then before: publishing again ends it.
    for how in ["cut", "before"] {
        shop.control(json!({ "write": { "templates/index.json": first } }));
        let c = change(&mut s, &[does(INDEX, "hero/title", words("Mine")), does(INDEX, "last", What::Remove)]);
        shop.control(json!({ how: "themeFilesUpsert" }));
        assert!(s.publish(&c.id, false).is_err());
        s.publish(&c.id, false).unwrap();
        assert!(file(&shop).contains("Mine") && !file(&shop).contains("See you soon"));
        shop.control(json!({ how: "themeFilesUpsert" }));
        assert!(s.undo(&c.id, false).is_err());
        s.undo(&c.id, false).unwrap();
        assert_eq!(file(&shop), first);
    }
    // What cannot be is said before anything leaves.
    let page = s.open(None).unwrap();
    let plan = |s: &Shopify, page: &Page, at: &str, w: What| s.plan(page, &[does(INDEX, at, w)]).remove(0).unwrap_err();
    assert_eq!(plan(&s, &page, "hero/title", words("{{ shop.secret }}")), Cannot::Value);
    assert_eq!(plan(&s, &page, "hero/title", style("color", "red; } * { display: none")), Cannot::Value);
    assert_eq!(plan(&s, &page, "hero/title", style("background", &"x".repeat(600))), Cannot::Value);
    assert_eq!(plan(&s, &page, "hero/title", What::Style { style: vec![], size: Size::All, state: State::Always, reach: Reach::Everywhere }), Cannot::Kind);
    assert_eq!(plan(&s, &page, "nothing/title", words("x")), Cannot::Unknown);
    assert_eq!(s.plan(&page, &[does(HEADER, "header", What::Move { near: on(INDEX, "hero"), side: Side::After }), does(DATA, "bar", What::Remove)]), [Err(Cannot::Kind), Err(Cannot::Locked)]);
    // A key that reads the theme and does not write it, and one that does not even see it.
    let mut read = shop.open("noted");
    let page = read.open(None).unwrap();
    assert!(!read.site().unwrap().may.restyle && page.parts.contains_key(INDEX));
    let page = read.open(None).unwrap();
    assert_eq!(plan(&read, &page, "hero/title", words("x")), Cannot::Rights);
    let mut texts = shop.open("texts");
    let about = find(&mut texts, "page", "About");
    let page = texts.open(Some(&about)).unwrap();
    assert!(marks(page.html.as_ref().unwrap()).contains(&format!("h1 {about}#title")) && page.parts.len() == 1);
    // A shop that is not open to visitors says it.
    shop.control(json!({ "closed": true }));
    assert_eq!(why(s.open(None)), "password");
}
#[test]
fn a_theme_in_a_folder_is_changed_there() {
    let Some(shop) = themed(0) else { return };
    let folder = std::env::temp_dir().join(format!("kalka-theme-{}", std::process::id()));
    let from = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/shopify/theme"));
    let all = |at: &std::path::Path| -> std::collections::BTreeMap<String, Vec<u8>> {
        std::fs::read_dir(at).unwrap().flat_map(|d| std::fs::read_dir(d.unwrap().path()).unwrap()).map(|f| f.unwrap().path()).map(|p| (p.strip_prefix(at).unwrap().to_string_lossy().into_owned(), std::fs::read(&p).unwrap())).collect()
    };
    let first = all(from);
    let online = shop.all()["theme"].take();
    for (n, b) in &first {
        let to = folder.join(n);
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::write(to, b).unwrap()
    }
    // This key may not write in the theme at Shopify: the folder is the person's own.
    let mut s = shop.open("noted");
    s.theme_in(Some(folder.clone()), Some(shop.at.clone()));
    assert!(s.site().unwrap().may.restyle);
    let page = s.open(None).unwrap();
    let new = New::Words { level: 2, html: "New".into(), style: vec![].into() };
    let c = s.send(&page, &[does(INDEX, "hero/title", What::Words("Dry".into())), does(INDEX, "last", What::Add { new: vec![new], side: Side::Before })]).unwrap().remove(0).done.unwrap().unwrap();
    assert_eq!(all(&folder), first);
    s.publish(&c.id, false).unwrap();
    let now = all(&folder);
    assert!(String::from_utf8_lossy(&now["templates/index.json"]).contains("\"Dry\"") && now.len() == first.len() + 1, "{:?}", now.keys());
    assert_eq!(shop.all()["theme"], online);
    s.undo(&c.id, false).unwrap();
    assert_eq!(all(&folder), first);
    // Another folder is not a theme.
    s.theme_in(Some(folder.join("config")), None);
    assert_eq!(why(s.site()), "folder");
    std::fs::remove_dir_all(folder).unwrap()
}
/// On the themes of the folders `KALKA_THEMES` names, `:` between two: those of Shopify are not ours to keep here.
/// Every word, link and picture Kalka knows on a page is changed, seen, published and undone.
#[test]
fn real_themes_go_round() {
    let Ok(all) = std::env::var("KALKA_THEMES") else { return };
    for theme in all.split(':') {
        let Some(shop) = shop_with(0, theme) else { return };
        let mut s = shop.open("full");
        let runner = find(&mut s, "product", "Runner");
        let winter = find(&mut s, "collection", "Winter");
        for (item, at) in [(None, "/"), (Some(runner.as_str()), "/products/runner"), (Some(winter.as_str()), "/collections/winter")] {
            let page = s.open(item).unwrap();
            let html = page.html.as_ref().unwrap_or_else(|| panic!("{theme} {at} is not drawn"));
            let marked: std::collections::BTreeSet<String> = html.split(&format!("{FROM}=\"")).skip(1).map(|p| p.split('"').next().unwrap().to_string()).collect();
            let of = |f: &str| html.split(&format!("{FIELD}=\"{f}")).count() - 1;
            let (mut edits, mut lost) = (vec![], vec![]);
            for (item, part) in page.parts.iter().filter(|p| p.0.starts_with("theme:")) {
                for (at, p) in part.pieces.iter().filter(|p| p.1.words.as_ref().is_some_and(|w| !w.trim().is_empty())) {
                    let old = p.words.as_ref().unwrap();
                    if !marked.contains(&format!("{item}@{at}")) {
                        lost.push(format!("{}@{at}: {}", item.trim_start_matches("theme:"), old.chars().take(60).collect::<String>()));
                    } else if !old.contains("{{") {
                        let n = edits.len();
                        edits.push(does(item, at, What::Words(if old.trim_start().starts_with("<p") { format!("<p>New {n}</p>") } else { format!("New {n}") })));
                    }
                }
            }
            if let Ok(to) = std::env::var("KALKA_DRAWN") {
                std::fs::write(format!("{to}/{}{}.html", theme.rsplit('/').next().unwrap(), at.replace('/', "-")), html).unwrap()
            }
            println!("{theme} {at}: {} pieces changed, title {} price {} pictures {}, unknown {lost:#?}", edits.len(), of("gid://shopify/Product/1001#title"), of("gid://shopify/Product/1001#price"), of("gid://shopify/Product/1001#pictures"));
            let count = edits.len();
            let seen = round(&mut s, &shop, item, at, &edits);
            assert!((0..count).all(|n| seen.contains(&format!("New {n}"))));
            // Sections one can move, copied and moved, with all that is in them.
            let page = s.open(item).unwrap();
            for (item_, part) in page.parts.iter().filter(|p| p.0.starts_with("theme:templates/")) {
                let tops: Vec<&String> = part.pieces.iter().filter(|p| !p.0.contains(['.', '/']) && !p.1.stays && marked.contains(&format!("{item_}@{}", p.0))).map(|p| p.0).collect();
                if let [a, .., b] = tops.as_slice() {
                    round(&mut s, &shop, item, at, &[does(item_, b, What::Copy), does(item_, a, What::Move { near: on(item_, b), side: Side::After })]);
                }
            }
        }
    }
}
