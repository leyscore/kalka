// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Shops of this computer that answer as the real ones do.
mod common;
use common::{ok, server};
use kalka_doc::{Doc, Id};
use kalka_net::Net;
use kalka_sites::*;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

fn shopify() -> (String, Arc<Mutex<Vec<String>>>) {
    server(|line, _, _| {
        let one = |n: usize| {
            json!({ "id": 7000 + n, "title": format!("Shoe {n}"), "body_html": "<p>Made of <b>wool</b>, soft on bare feet &amp; warm all winter long.</p>",
                "variants": [{ "price": "120.00", "compare_at_price": null, "available": false }, { "price": "98.50", "compare_at_price": "110.00", "available": true }],
                "images": [{ "src": "https://cdn.shopify.com/s/files/1/shoe.png?v=1" }] })
        };
        match line {
            "GET /products.json?limit=1&page=1" => ok(json!({ "products": [one(0)] })),
            "GET /products.json?limit=250&page=1" => ok(json!({ "products": (0..250).map(one).collect::<Vec<_>>() })),
            "GET /products.json?limit=250&page=2" => ok(json!({ "products": [{ "id": 1, "title": "Plain", "body_html": null, "variants": [{ "price": "10.00", "available": false }], "images": [] }] })),
            "GET /cart.js" => ok(json!({ "currency": "EUR", "items": [] })),
            _ => (404, vec![], "<html>".into()),
        }
    })
}

#[test]
fn a_shop_at_shopify_is_read_whole() {
    let (at, asked) = shopify();
    let net = Net::new();
    let from = find_shop(&net, &format!("{at}/collections/all?x=1")).unwrap();
    assert_eq!(from, Source::Shopify { shop: at });
    let all = read(&net, &from, None).unwrap();
    assert_eq!(all.len(), 251);
    let p = &all[0];
    assert_eq!((p.id.as_str(), p.title.as_str(), p.about.as_str()), ("7000", "Shoe 0", "Made of wool, soft on bare feet & warm all winter long."));
    assert_eq!((p.price.clone().unwrap(), p.was.clone().unwrap()), (Money::of_coins(9850, 2, "EUR"), Money::of_coins(11000, 2, "EUR")));
    assert!(!p.sold_out && all[250].sold_out && all[250].picture.is_empty() && all[250].was.is_none());
    assert_eq!(asked.lock().unwrap().len(), 4);
}

#[test]
fn a_wordpress_shop_is_read_even_in_a_folder_and_with_plain_addresses() {
    let (at, _) = server(|line, _, _| {
        let one = json!({ "id": 12, "name": "Cap &#8211; Blue", "short_description": "", "description": "<p>A cap.</p>", "is_in_stock": true, "images": [{ "src": "https://a.b/cap.jpg" }],
            "prices": { "price": "1999", "regular_price": "2499", "sale_price": "1999", "currency_code": "GBP", "currency_minor_unit": 2 } });
        match line {
            // Such a site gives its home page for what it does not know.
            "GET /blog/?rest_route=/wc/store/v1/products&per_page=1&page=1" => ok(json!([one])),
            l if l.starts_with("GET /blog/?rest_route=/wc/store/v1/products&per_page=100&page=") => {
                let (s, mut h, b) = ok(json!([one]));
                h.push(("X-WP-TotalPages", "2".into()));
                (s, h, b)
            }
            _ => (200, vec![("content-type", "text/html".into())], "<html></html>".into()),
        }
    });
    let net = Net::new();
    let from = find_shop(&net, &format!("{at}/blog/shop/")).unwrap();
    assert_eq!(from, Source::Woo { shop: format!("{at}/blog") });
    let all = read(&net, &from, None).unwrap();
    assert_eq!((all.len(), all[0].title.as_str(), all[0].about.as_str()), (2, "Cap – Blue", "A cap."));
    assert_eq!((all[0].price.clone().unwrap(), all[0].was.clone().unwrap()), (Money::of_coins(1999, 2, "GBP"), Money::of_coins(2499, 2, "GBP")));
    assert!(matches!(find_shop(&net, &at), Err(Trouble::NoShop)));
}

#[test]
fn a_shop_never_sends_kalka_around_the_network() {
    let net = Net::new();
    let from = Source::Shopify { shop: "https://a.b".into() };
    for address in ["http://192.168.1.1/a.png", "https://192.168.1.1/a.png", "https://localhost/x", "file:///etc/passwd", "https://a.b.c@10.0.0.1/", "", "/x.png", "https://a.b"] {
        let p = Product { picture: address.into(), ..Product::default() };
        if address != "https://a.b" {
            assert!(matches!(picture(&net, &p, &from, 1200), Err(Trouble::Net(kalka_net::Error::Address))), "{address}")
        }
    }
}

/// Webflow as its server is asked today: actions in a list, answers in a stream for some.
fn webflow() -> (String, Arc<Mutex<Vec<String>>>) {
    server(|_, q, head| {
        if !head.contains("authorization: bearer t0ken") {
            return (401, vec![], "{}".into());
        }
        let answer = |v: Value| json!({ "jsonrpc": "2.0", "id": q["id"], "result": v });
        let text = |v: Value| answer(json!({ "content": [{ "type": "text", "text": v.to_string() }] }));
        let takes = |actions: &[(&str, Value)]| json!({ "type": "object", "properties": { "context": { "type": "string" }, "actions": { "type": "array", "items": { "type": "object", "properties": actions.iter().map(|(n, p)| (n.to_string(), json!({ "type": "object", "properties": p }))).collect::<serde_json::Map<_, _>>() } } } });
        if q["method"] != "initialize" && !head.contains("mcp-session-id: s1") {
            return (400, vec![], "{}".into());
        }
        let v = match q["method"].as_str().unwrap() {
            "initialize" => {
                let (s, mut h, b) = ok(answer(json!({ "protocolVersion": "2025-06-18", "capabilities": {} })));
                h.push(("mcp-session-id", "s1".into()));
                return (s, h, b);
            }
            "notifications/initialized" => return (202, vec![], String::new()),
            "tools/list" if q["params"]["cursor"] == "two" => answer(json!({ "tools": [{ "name": "data_cms_tool", "inputSchema": takes(&[("get_collection_list", json!({ "siteId": {} })), ("list_collection_items", json!({ "collection_id": {}, "limit": {}, "offset": {} }))]) }] })),
            "tools/list" => answer(json!({ "tools": [{ "name": "data_sites_read_tool", "inputSchema": takes(&[("list_sites", json!({}))]) }], "nextCursor": "two" })),
            _ => {
                let a = &q["params"]["arguments"]["actions"][0];
                assert!(q["params"]["arguments"]["context"].is_string());
                if a["list_sites"].is_object() {
                    text(json!({ "sites": [{ "id": "site", "displayName": "Home" }] }))
                } else if a["get_collection_list"]["siteId"] == "site" {
                    text(json!([{ "collections": [{ "id": "posts", "slug": "posts", "displayName": "Posts" }, { "id": "skus", "slug": "sku", "displayName": "SKUs" }, { "id": "prods", "slug": "product", "displayName": "Products" }] }]))
                } else if a["list_collection_items"]["collection_id"] == "prods" {
                    text(json!({ "items": [{ "id": "p1", "fieldData": { "name": "Vase", "default-sku": "k1", "description": "Clay." } }, { "id": "p2", "isArchived": true, "fieldData": { "name": "Old", "default-sku": "k2" } }] }))
                } else if a["list_collection_items"]["collection_id"] == "skus" {
                    text(json!({ "items": [{ "id": "k1", "fieldData": { "name": "Vase", "price": { "value": 4500, "unit": "USD" }, "main-image": { "url": "https://a.b/v.png" } } }] }))
                } else {
                    answer(json!({ "isError": true, "content": [{ "type": "text", "text": "No such list" }] }))
                }
            }
        };
        let event = format!(": hello\n\ndata: {{\"jsonrpc\":\"2.0\",\"method\":\"notifications/progress\"}}\n\nevent: message\r\ndata: {v}\r\n\r\n");
        (200, vec![("content-type", "text/event-stream; charset=utf-8".into())], event)
    })
}

#[test]
fn a_shop_at_webflow_is_read_through_its_mcp_server() {
    let (at, asked) = webflow();
    let net = Net::new();
    let url = format!("{at}/mcp");
    assert!(matches!(Mcp::open(&net, &url, Some("old".into())), Err(Trouble::Over)));
    let mut m = Mcp::open(&net, &url, Some("t0ken".into())).unwrap();
    assert!(m.tool("data_cms_tool").is_some());
    let all = lists(&mut m).unwrap();
    assert_eq!(all.iter().map(|l| l.1.as_str()).collect::<Vec<_>>(), ["Products", "Posts"]);
    let v = read(&net, &all[0].0, Some(&mut m)).unwrap();
    assert_eq!(v, [Product { id: "p1".into(), title: "Vase".into(), about: "Clay.".into(), price: Some(Money::of_coins(4500, 2, "USD")), picture: "https://a.b/v.png".into(), ..Product::default() }]);
    assert!(matches!(read(&net, &all[1].0, Some(&mut m)), Err(Trouble::Said(w)) if w == "No such list"));
    assert!(matches!(read(&net, &all[1].0, None), Err(Trouble::Over)));
    // Nothing that writes was called.
    assert!(asked.lock().unwrap().iter().all(|a| !a.contains("create") && !a.contains("publish") && !a.contains("update")));
}

fn shoes() -> Vec<Product> {
    let one = |n: i64| Product {
        id: n.to_string(),
        title: format!("Shoe <{n}>"),
        about: "Made of wool, soft on bare feet. Warm all winter long, and light enough for the first days of spring when it rains.".into(),
        price: Some(Money::of_coins(129_000 + n, 2, "EUR")),
        was: (n == 1).then(|| Money::of_coins(150_000, 2, "EUR")),
        ..Product::default()
    };
    (1..=5).map(one).collect()
}
fn put(p: &Product) -> Put<'_> {
    Put { product: p, picture: Some(format!("../assets/images/{}.png", p.id)) }
}
fn page(html: &str) -> (Doc, Id) {
    let mut d = kalka_files::blank();
    let b = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 1200.0, 900.0));
    d.read_nodes(html, b);
    d.start_history();
    (d, b)
}
fn html(d: &Doc, id: Id) -> String {
    d.outer_html(id).replace(['\u{a0}', '\u{202f}'], "_")
}

const CARD: &str = r#"<div class="card"><img src="old.png" srcset="old2.png 2x" style="object-fit: contain"><h3>Name</h3><p>Something that is long enough to be said of a thing.</p><div><p>$29.00</p><p style="text-decoration: line-through">$39.00</p></div><button>Add to cart</button></div>"#;

#[test]
fn cards_that_are_drawn_show_real_products() {
    let hero = r#"<div><h1 style="font-size:64px">Our shoes</h1><img src="hero.png"></div>"#;
    let from = Source::Shopify { shop: "https://a.b".into() };
    let (mut d, b) = page(&format!("{hero}<div>{CARD}{CARD}</div><div>{CARD}</div>"));
    let cards: Vec<Id> = spots(&d, &[b]).iter().map(|s| s.card).collect();
    assert!(cards.len() == 3 && cards.iter().all(|c| d.attr(*c, kalka_doc::name::CLASS) == "card"), "the title of the page is no product");
    let all = shoes();
    d.begin("Put products");
    let puts: Vec<Put> = all.iter().map(put).collect();
    assert_eq!(fill(&mut d, 0, &cards, &puts, &from), cards);
    d.commit();
    let h = html(&d, cards[0]);
    for has in ["src=\"../assets/images/1.png\"", "alt=\"Shoe <1>\"", "object-fit: contain", ">Shoe &lt;1&gt;</h3>", "€1,290.01<", "€1,500.00<", ">Add to cart<", "data-kalka-product=\"shopify https://a.b#1\""] {
        assert!(h.contains(has), "{has}\n{h}")
    }
    assert!(!h.contains("srcset") && !h.contains("Something"));
    // The second was never dearer: the design says nothing of it, and what it says comes back with a sale.
    assert!(html(&d, cards[1]).contains("hidden"));
    let mut sale = all[1].clone();
    (sale.price, sale.was) = (Some(Money::of_coins(100_000, 2, "EUR")), Some(Money::of_coins(200_000, 2, "EUR")));
    let mine = from_shop(&d, &from);
    assert_eq!(mine.iter().map(|m| m.1.as_str()).collect::<Vec<_>>(), ["1", "2", "3"]);
    assert!(from_shop(&d, &Source::Shopify { shop: "https://a".into() }).is_empty());
    d.begin("Update");
    sale.title = "Another".into();
    price_again(&mut d, mine[1].0, &sale);
    d.commit();
    let h = html(&d, cards[1]);
    assert!(h.contains("€1,000.00<") && h.contains("€2,000.00<") && !h.contains("hidden") && h.contains("images/2.png") && h.contains("Shoe"), "{h}");
    d.undo();
    d.undo();
    assert!(html(&d, cards[0]).contains("old2.png 2x") && from_shop(&d, &from).is_empty());
}

#[test]
fn one_card_becomes_as_many_as_there_are_products() {
    let from = Source::Woo { shop: "https://a.b".into() };
    let card = r##"<div data-kalka-id="c" style="position: absolute; left: 40px; top: 40px; width: 200px"><div style="height: 200px; background-color: #eee"><svg><path d=""/></svg></div><p style="font-size: 12px">New</p><p style="font-size: 20px">Name</p><p>29 €</p></div>"##;
    let (mut d, b) = page(card);
    let one = d.layers(b).next().unwrap();
    let found = spots(&d, &[one]);
    assert_eq!(found.len(), 1);
    let all = shoes();
    d.begin("Put products");
    let cards = fill(&mut d, 0, &[found[0].card], &all[..3].iter().map(put).collect::<Vec<_>>(), &from);
    d.commit();
    assert_eq!(d.layers(b).collect::<Vec<_>>(), cards);
    assert_eq!(cards.iter().map(|c| d.style(*c, "left")).collect::<Vec<_>>(), ["40px", "264px", "488px"]);
    let h = html(&d, cards[2]);
    assert!(h.contains("1_290,03_€") && h.contains(">New<") && h.contains(">Shoe &lt;3&gt;<") && h.contains("url(") && !h.contains("<svg"), "{h}");
    let ids: std::collections::HashSet<&str> = cards.iter().map(|c| d.attr(*c, kalka_doc::name::KALKA_ID)).collect();
    assert_eq!(ids.len(), 3);
    d.undo();
    assert_eq!(d.layers(b).count(), 1);
}

#[test]
fn with_nothing_drawn_cards_are_made() {
    let (mut d, _) = page("<h1>Hello</h1>");
    let from = Source::Webflow { list: "l".into() };
    let all = shoes();
    d.begin("Put products");
    let cards = fill(&mut d, 0, &[], &all.iter().map(put).collect::<Vec<_>>(), &from);
    d.commit();
    let board = d.parent(cards[0]).unwrap();
    assert!(cards.len() == 5 && d.is_artboard(board) && d.place(board) == (1280.0, 0.0));
    let h = html(&d, board);
    assert!(h.matches("url(").count() == 5 && h.contains("1_290,01_€") && h.contains("1_500,00_€") && h.contains("Shoe &lt;5&gt;"), "{h}");
    // They are cards like any other.
    assert_eq!(spots(&d, &[board]).len(), 5);
    d.undo();
    assert_eq!(d.layers(d.pages()[0].body).count(), 1);
}

#[test]
fn what_sells_nothing_is_no_card() {
    let (d, b) = page("<h1>Hello</h1><p>Some words</p><div style='height: 2px; background-color: #000'></div>");
    assert!(spots(&d, &[b]).is_empty());
}
