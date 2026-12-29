// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What every tool must do the same way: open, change, send, publish, undo. With the site that is nowhere,
//! and with a real WordPress when `KALKA_WORDPRESS` says where: `$(php wordpress/tests/key.php <site>)`.
mod common;
use common::{ok, server};
use kalka_net::Net;
use kalka_sites::model::*;
use kalka_sites::pretend::Pretend;
use kalka_sites::wordpress::{Found, WordPress, find};
use kalka_sites::{Mcp, Trouble};
use serde_json::{Value as Json, json};

fn refused<T: std::fmt::Debug>(r: Result<T, Trouble>, why: &str) {
    assert!(matches!(&r, Err(Trouble::Refused(w, _)) if w == why), "{r:?} instead of {why}")
}
fn piece(page: &Page, item: &str, words: &str) -> Origin {
    let p = &page.parts[item];
    let at = p.pieces.iter().find(|p| p.1.words.as_deref() == Some(words)).unwrap_or_else(|| panic!("{words} in {p:?}")).0;
    Origin::Piece { item: item.into(), at: at.clone() }
}
fn edit(on: &Origin, what: What) -> Edit {
    Edit { on: on.clone(), what }
}
/// The whole way, and back.
fn goes_round(p: &mut dyn Platform, item: &str, title: &str, button: &str) {
    let site = p.site().unwrap();
    assert!(site.may.write && site.may.publish && !site.lists.is_empty() && !site.colors.is_empty());
    let page = p.open(Some(item)).unwrap();
    let (title_at, button_at) = (piece(&page, item, title), piece(&page, item, button));
    let edits = [edit(&title_at, What::Words("Made <em>well</em>".into())), edit(&button_at, What::Link("/now".into()))];
    let plan = p.plan(&page, &edits);
    let w = plan[0].as_ref().unwrap();
    assert_eq!((w.item.as_str(), w.touches), (item, Some(1)));
    assert_eq!(p.plan(&page, &[edit(&Origin::Unknown, What::Remove), edit(&Origin::Piece { item: item.into(), at: "99".into() }, What::Remove)]), [Err(Cannot::Unknown), Err(Cannot::Unknown)]);
    // Only what can lead somewhere takes a link; in Elementor all does.
    let leads = matches!(&title_at, Origin::Piece { at, .. } if page.parts[item].pieces[at].link.is_some());
    assert_eq!(p.plan(&page, &[edit(&title_at, What::Link("/x".into()))])[0].as_ref().err(), if leads { None } else { Some(&Cannot::Kind) });

    let sent = p.send(&page, &edits).unwrap();
    let c = sent[0].done.as_ref().unwrap().clone().unwrap();
    assert!(sent.len() == 1 && !c.live && c.item == item);
    // The page was read before: what was sent since is not to be lost.
    let again = p.send(&page, &edits[..1]).unwrap();
    assert!(matches!(&again[0].done, Err(Trouble::Refused(w, _)) if w == "version"), "{again:?}");
    let page = p.open(Some(item)).unwrap();
    assert_eq!(page.parts[item].pieces.values().filter_map(|p| p.link.as_deref()).filter(|l| !l.is_empty()).collect::<Vec<_>>(), ["/now"]);
    assert_eq!(p.changes(false).unwrap().iter().filter(|x| x.id == c.id).count(), 1);
    assert!(p.publish(&c.id, false).unwrap().live);
    refused(p.publish(&c.id, false), "state");
    assert!(!p.undo(&c.id, false).unwrap().live);
    let page = p.open(Some(item)).unwrap();
    piece(&page, item, title);

    // Put back as it was before it is published: nothing waits.
    let on = piece(&page, item, title);
    p.send(&page, &[edit(&on, What::Words("Other".into()))]).unwrap();
    let page = p.open(Some(item)).unwrap();
    let on = piece(&page, item, "Other");
    assert!(p.send(&page, &[edit(&on, What::Words(title.into()))]).unwrap()[0].done.as_ref().unwrap().is_none());
    // Discarded, the site is as it was.
    let page = p.open(Some(item)).unwrap();
    let on = piece(&page, item, title);
    let c = p.send(&page, &[edit(&on, What::Remove)]).unwrap().remove(0).done.unwrap().unwrap();
    p.discard(&c.id).unwrap();
    piece(&p.open(Some(item)).unwrap(), item, title);
}

#[test]
fn an_element_says_where_it_comes_from() {
    let piece = |item: &str, at: &str| Origin::Piece { item: item.into(), at: at.into() };
    assert_eq!(Origin::of(Some("wp_template:theme//home@4.0"), None), piece("wp_template:theme//home", "4.0"));
    assert_eq!(Origin::of(Some("src/me@home.astro@12:3"), None), piece("src/me@home.astro", "12:3"));
    assert_eq!(Origin::of(Some("1@2"), Some("7#terms:x")), Origin::Field { item: "7".into(), field: "terms:x".into() });
    // Nothing after: the page itself, when it is empty.
    assert_eq!(Origin::of(Some("1@"), None), piece("1", ""));
    for (from, field) in [(None, None), (Some("@1"), None), (Some("1"), Some("#")), (Some(""), Some("7"))] {
        assert_eq!(Origin::of(from, field), Origin::Unknown)
    }
}

#[test]
fn a_site_that_is_nowhere_goes_round() {
    let mut p = Pretend::default();
    goes_round(&mut p, "home", "Made to last", "Buy");
    let page = p.open(None).unwrap();
    // What all pages share says so, and what is locked stays.
    let (free, header) = (piece(&page, "header", "Free returns"), piece(&page, "header", "Shoes"));
    assert_eq!(p.plan(&page, &[edit(&free, What::Remove)]), [Err(Cannot::Locked)]);
    assert_eq!(p.plan(&page, &[edit(&header, What::Words("Boots".into()))])[0].as_ref().unwrap().touches, None);
    // A new page is nobody's until it is published, and a new size is sold at the price of the first.
    refused(p.create("product", "Boot"), "type");
    let new = p.create("page", "Sizes").unwrap();
    let on = Origin::Field { item: new.item.clone(), field: "title".into() };
    let open = p.open(Some(&new.item)).unwrap();
    p.send(&open, &[edit(&on, What::Value(Value::Text("All sizes".into())))]).unwrap();
    assert!(p.list("page", "sizes", 1).unwrap().items[0].draft && !p.live.contains_key(&new.item));
    assert!(p.publish(&new.id, false).unwrap().live && p.live.contains_key(&new.item));
    p.undo(&new.id, false).unwrap();
    assert!(!p.live.contains_key(&new.item));
    let size = |s: &str| [("Size".to_string(), s.to_string())];
    refused(p.vary("runner", &size("42")), "value");
    refused(p.vary("home", &size("42")), "type");
    let more = p.vary("runner", &size("43")).unwrap();
    assert_eq!(p.item(&more.item).unwrap().fields[0].value, Value::Price("85".into(), "EUR".into()));
    p.discard(&more.id).unwrap();
    // Someone else works on the site meanwhile.
    let on = piece(&page, "home", "Made to last");
    let c = p.send(&page, &[edit(&on, What::Words("Mine".into())), edit(&header, What::Words("Boots".into()))]).unwrap();
    assert_eq!(c.len(), 2);
    p.live.get_mut("home").unwrap().pieces.get_mut("1").unwrap().words = Some("Theirs".into());
    let of = |i: &str| c.iter().find(|s| s.item == i).unwrap().done.as_ref().unwrap().as_ref().unwrap().id.clone();
    refused(p.publish(&of("home"), false), "conflict");
    assert!(p.publish(&of("header"), false).unwrap().live && p.publish(&of("home"), true).unwrap().live);
    p.may.publish = false;
    refused(p.undo(&of("home"), false), "rights");
    p.may.write = false;
    assert_eq!(p.plan(&page, &[edit(&on, What::Remove)]), [Err(Cannot::Rights)]);
}

#[test]
fn a_wordpress_is_asked_in_its_own_words() {
    let (at, asked) = server(|line, q, head| {
        let tell = |v: Json| ok(json!({ "jsonrpc": "2.0", "id": q["id"], "result": v }));
        let give = |v: Json| tell(json!({ "content": [], "structuredContent": v }));
        if line.starts_with("GET /blog/?kalka_preview=x") {
            return (200, vec![], "<h1 data-kalka-from=\"wp_template:t//page@0\" data-kalka-field=\"5#title\">T</h1><p data-kalka-from=\"5@1\">Hi</p><p data-kalka-from=\"9@0\">".into());
        }
        if line == "GET /blog/wp-json/kalka/v1/resource" {
            return ok(json!({ "resource": "x" }));
        }
        if line.starts_with("GET /old/wp-json/ ") || line == "GET /old/wp-json/" {
            return ok(json!({ "namespaces": ["oembed/1.0", "wp/v2"] }));
        }
        if !line.starts_with("POST /blog/wp-json/kalka/v1/mcp") || !head.contains("x-kalka-key: k") || !head.contains("authorization: bearer k") {
            return (404, vec![], String::new());
        }
        match (q["method"].as_str().unwrap_or_default(), q["params"]["name"].as_str().unwrap_or_default()) {
            ("tools/call", "site") => give(json!({ "name": "A &amp; B", "can": { "write": true, "publish": false, "restyle": false }, "types": [], "colors": [] })),
            ("tools/call", "preview") => give(json!({ "url": format!("http://{}/blog/?kalka_preview=x", head.lines().find_map(|l| l.strip_prefix("host: ")).unwrap()) })),
            ("tools/call", "read") => match q["params"]["arguments"]["id"].as_str().unwrap() {
                "5" => give(json!({ "id": "5", "type": "page", "title": "T", "edit": "https://blog.example/wp-admin/post.php?post=5&action=edit", "version": "v1", "touches": 1,
                    "fields": [{ "name": "title", "label": "Title", "kind": "text", "value": "T" }, { "name": "acf:d", "label": "Day", "kind": "date", "value": "20261231" }, { "name": "meta:x", "label": "X", "kind": "galaxy", "value": [1] },
                        { "name": "gallery", "label": "Gallery", "kind": "pictures", "most": 2, "value": [{ "id": 3, "url": "u", "alt": "" }] }, { "name": "near", "label": "Near", "kind": "posts", "needed": true, "from": ["post"], "lost": 1, "value": [{ "id": 8, "title": "A &amp; B" }] },
                        { "name": "acf:k", "label": "Kinds", "kind": "several", "choices": { "b": "Blue", "a": "Azure" }, "value": ["a"] }, { "name": "acf:w", "label": "When", "kind": "moment", "value": "" }, { "name": "acf:n", "label": "Size", "kind": "number", "min": 2, "max": 9, "binds": true, "value": 5 }, { "name": "acf:o", "label": "Fixed", "kind": "text", "fixed": true, "value": "x" }],
                    "language": "Français", "translations": [{ "id": "6", "title": "T", "language": "English" }],
                    "pieces": [{ "at": "1", "kind": "text", "block": "core/paragraph", "html": "Hi" }], "blocks": [{ "at": "0", "block": "core/group", "locked": ["remove"] }, { "at": "1", "block": "core/paragraph", "binds": "words", "bound": false }] })),
                "9" => tell(json!({ "isError": true, "content": [{ "type": "text", "text": "No" }], "structuredContent": { "error": "rights", "message": "No" } })),
                _ => give(json!({ "title": "Page", "version": "t1", "touches": 12, "fields": [], "pieces": [], "blocks": [{ "at": "0", "block": "core/post-title" }] })),
            },
            ("tools/call", "change") => give(json!({ "waiting": { "change": 3, "id": q["params"]["arguments"]["id"], "title": "T", "state": "waiting", "by": "Sam" } })),
            ("tools/call", "publish") => tell(json!({ "isError": true, "content": [], "structuredContent": { "error": "busy", "message": "Ed is changing this page" } })),
            ("notifications/initialized", _) => (202, vec![], String::new()),
            _ => tell(json!({ "tools": [] })),
        }
    });
    let net = Net::new();
    let door = format!("{at}/blog/wp-json/kalka/v1/mcp");
    assert_eq!(find(&net, &format!("{at}/blog/a-page/")).unwrap(), Found::Plugin(door.clone()));
    assert_eq!(find(&net, &format!("{at}/old/")).unwrap(), Found::Without(format!("{at}/old/wp-admin/plugin-install.php?tab=upload")));
    assert_eq!(find(&net, &at).unwrap(), Found::None);
    let mut p = WordPress::new(&net, Mcp::open(&net, &door, Some("k".into())).unwrap());
    let page = p.open(Some("5")).unwrap();
    // The one this account may not change is left out.
    assert_eq!(page.parts.keys().collect::<Vec<_>>(), ["5", "wp_template:t//page"]);
    let field = |f: &str| Origin::Field { item: "5".into(), field: f.into() };
    let block = |i: &str, at: &str| Origin::Piece { item: i.into(), at: at.into() };
    let style = |reach| What::Style { style: vec![("color".into(), "red".into())], size: Size::Phone, state: State::Hover, reach };
    let plan = p.plan(&page, &[
        edit(&field("meta:x"), What::Value(Value::Other("[2]".into()))),
        edit(&field("acf:d"), What::Value(Value::Date("31/12".into()))),
        edit(&block("5", "0"), What::Remove),
        edit(&block("9", "0"), What::Remove),
        edit(&block("5", "1"), style(Reach::Everywhere)),
        edit(&block("5", "0"), What::Move { near: block("wp_template:t//page", "0"), side: Side::After }),
        edit(&block("wp_template:t//page", "0"), style(Reach::Here)),
    ]);
    assert_eq!(plan[..6], [Err(Cannot::Given), Err(Cannot::Value), Err(Cannot::Locked), Err(Cannot::Rights), Err(Cannot::Rights), Err(Cannot::Kind)]);
    assert_eq!(plan[6].as_ref().unwrap().touches, Some(12));
    let there = |id: &str| There { id: id.into(), ..There::default() };
    let some = |all: &[&str]| What::Value(Value::Several(all.iter().map(|s| s.to_string()).collect(), vec![]));
    let whys = |edits: &[Edit]| p.plan(&page, edits).into_iter().map(|p| p.err()).collect::<Vec<_>>();
    assert_eq!(whys(&[
        edit(&field("gallery"), What::Value(Value::Pictures(vec![there("1"), there("2"), there("3")]))),
        edit(&field("near"), What::Value(Value::Items(vec![]))),
        edit(&field("acf:k"), some(&["a", "c"])),
        edit(&field("acf:k"), some(&[])),
        edit(&field("acf:w"), What::Value(Value::Moment("2027-01-02".into()))),
        edit(&field("acf:n"), What::Value(Value::Number(Some(1.0)))),
        edit(&field("acf:o"), What::Value(Value::Text("y".into()))),
        edit(&block("5", "1"), What::Show(None)),
        edit(&block("5", "1"), What::Show(Some("near".into()))),
        edit(&block("5", "0"), What::Show(Some("acf:n".into()))),
    ]), [Some(Cannot::Value), Some(Cannot::Value), Some(Cannot::Value), None, Some(Cannot::Value), Some(Cannot::Value), Some(Cannot::Given), Some(Cannot::Kind), Some(Cannot::Value), Some(Cannot::Kind)]);
    let near = page.parts["5"].fields.iter().find(|f| f.id == "near").unwrap();
    assert!(near.lost == 1 && near.from == ["post"] && near.value == Value::Items(vec![("8".into(), "A & B".into())]), "{near:?}");
    let item = p.item("5").unwrap();
    assert_eq!(item.edit, "https://blog.example/wp-admin/post.php?post=5&action=edit");
    assert!(item.language == "Français" && item.translations[0].language == "English" && !item.translations[0].draft);
    let more = p.send(&page, &[
        edit(&field("gallery"), What::Value(Value::Pictures(vec![there("4"), there("3")]))),
        edit(&field("acf:k"), some(&["b", "a"])),
        edit(&field("acf:w"), What::Value(Value::Moment("2027-01-02 10:30:00".into()))),
        edit(&block("5", "1"), What::Show(Some("acf:n".into()))),
    ]).unwrap();
    assert!(more.len() == 1 && more[0].done.is_ok());
    let sent = p.send(&page, &[
        edit(&field("title"), What::Words("New &amp; <b>bold</b>".into())),
        edit(&field("acf:d"), What::Value(Value::Date("2027-01-02".into()))),
        edit(&block("5", "1"), style(Reach::Here)),
        edit(&block("wp_template:t//page", "0"), style(Reach::Here)),
    ]).unwrap();
    assert_eq!(sent.len(), 2);
    let log = asked.lock().unwrap();
    let changes: Vec<Json> = log.iter().filter(|l| l.contains("\"change\"")).map(|l| serde_json::from_str::<Json>(l.lines().last().unwrap()).unwrap()["params"]["arguments"].clone()).collect();
    let red = json!({ "color": "red" });
    assert_eq!(changes, [
        json!({ "id": "5", "version": "v1", "fields": { "gallery": [4, 3], "acf:k": ["b", "a"], "acf:w": "2027-01-02 10:30:00" }, "pieces": [{ "at": "1", "bind": "acf:n" }] }),
        json!({ "id": "5", "version": "v1", "fields": { "title": "New & bold", "acf:d": "20270102" }, "pieces": [{ "at": "1", "style": red, "size": "mobile", "state": ":hover" }] }),
        json!({ "id": "wp_template:t//page", "version": "t1", "pieces": [{ "at": "0", "style": red, "size": "mobile", "state": ":hover" }] }),
    ]);
    drop(log);
    refused(p.publish("3", false), "busy");
}

#[test]
fn a_real_wordpress_goes_round() {
    let Ok(at) = std::env::var("KALKA_WORDPRESS") else { return };
    let at: Vec<&str> = at.split_whitespace().collect();
    let net = Net::new();
    assert_eq!(find(&net, at[0].split("/wp-json").next().unwrap()).unwrap(), Found::Plugin(at[0].into()));
    let mut p = WordPress::new(&net, Mcp::open(&net, at[0], Some(at[1].into())).unwrap());
    let (page_id, product) = (at[2], at[3]);
    goes_round(&mut p, page_id, "Made to last", "Buy");

    // A price typed as it shows on the page of the product.
    let page = p.open(Some(product)).unwrap();
    let price = Origin::Field { item: product.into(), field: "regular_price".into() };
    assert_eq!(p.plan(&page, &[edit(&price, What::Words("cheap".into()))]), [Err(Cannot::Value)]);
    let c = p.send(&page, &[edit(&price, What::Words("$95.50".into()))]).unwrap().remove(0).done.unwrap().unwrap();
    assert!(p.item(product).unwrap().fields.iter().any(|f| matches!(&f.value, Value::Price(x, c) if x == "95.50" && c == "USD")));
    p.publish(&c.id, false).unwrap();
    let all = p.list("product", "Rust", 1).unwrap();
    assert_eq!(all.items[0].price.as_ref().unwrap().shown("$1"), "$95.50");
    p.undo(&c.id, false).unwrap();

    // Read as a document, its layers still say where they come from.
    let page = p.open(Some(page_id)).unwrap();
    let Ok(kalka_web::Found::Page(doc, ..)) = kalka_web::from_site(&page.read, None) else { panic!("no page") };
    let html = doc.write_page(0);
    assert!(html.contains(&format!("data-kalka-from=\"{page_id}@0\"")) && html.contains(&format!("data-kalka-field=\"{page_id}#title\"")), "{html}");

    // Looks, here and everywhere, and a piece of design put in the page.
    let page = p.open(Some(page_id)).unwrap();
    let (title, words, button) = (piece(&page, page_id, "Made to last"), piece(&page, page_id, "Sewn by hand."), piece(&page, page_id, "Buy"));
    let look = |k: &str, v: &str| vec![(k.to_string(), v.to_string())];
    let png = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/dot.png")).unwrap();
    let new = New::Box {
        name: "Offer \"--> & <b>".into(),
        link: String::new(), style: vec![("background-color".into(), "#eeeeee".into()), ("padding-top".into(), "24px".into())].into(),
        inner: vec![
            New::Words { level: 3, html: "A <em>new</em> offer<script>alert(1)</script>".into(), style: look("color", "#aa0000").into() },
            New::Words { level: 0, html: "Until Sunday".into(), style: vec![].into() },
            New::Picture { picture: Picture::New { name: "dot.png".into(), bytes: png }, alt: "A \"dot\"".into(), style: look("width", "50%").into() },
            New::Button { html: "See".into(), link: "/offer?a=1&b=2".into(), style: look("border-radius", "9px").into() },
        ],
    };
    let style = |s, size, state, reach| What::Style { style: s, size, state, reach };
    let color = p.site().unwrap().colors[0].id.clone();
    let edits = [
        edit(&title, style(look("color", "#123123"), Size::All, State::Always, Reach::Here)),
        edit(&words, style(look("font-size", "12px"), Size::Phone, State::Always, Reach::Here)),
        edit(&button, style(look("opacity", "0.7"), Size::All, State::Hover, Reach::Everywhere)),
        edit(&Origin::Unknown, What::Color { id: color, value: "#321321".into() }),
        edit(&title, What::Move { near: words.clone(), side: Side::After }),
        edit(&words, What::Add { new: vec![new], side: Side::After }),
    ];
    assert_eq!(p.plan(&page, &[edit(&title, style(look("color", "red;}"), Size::All, State::Always, Reach::Here))]), [Err(Cannot::Value)]);
    let sent = p.send(&page, &edits).unwrap();
    assert_eq!(sent.iter().map(|s| s.item.as_str()).collect::<Vec<_>>(), [page_id, "styles"]);
    let ids: Vec<String> = sent.iter().map(|s| s.done.as_ref().unwrap().as_ref().unwrap().id.clone()).collect();
    let page = p.open(Some(page_id)).unwrap();
    let html = String::from_utf8(net.send(kalka_net::Ask::get(&*page.read)).unwrap().bytes(1 << 24).unwrap()).unwrap();
    for w in ["#123123", "font-size:12px!important", "opacity: 0.7", "#321321", "A <em>new</em> offer", "background-color:#eeeeee", "border-radius:9px"] {
        assert!(html.contains(w), "{w}")
    }
    assert!(!html.contains("alert(1)</script>"));
    let names: Vec<&str> = page.parts[page_id].pieces.values().map(|p| p.name.as_str()).filter(|n| !n.is_empty()).collect();
    assert_eq!(names, ["Offer \"--> & <b>"]);
    let order = |w: &str| html.find(w).unwrap();
    assert!(order("Sewn by hand.") < order("Until Sunday") && order("Until Sunday") < order("Made to last"));
    for id in &ids {
        p.publish(id, false).unwrap();
        // Left there, to be opened in the editor of WordPress.
        if std::env::var_os("KALKA_KEEP").is_none() {
            p.undo(id, false).unwrap();
        }
    }

    // A product in sizes: its price is that of each size, and both change at once.
    let (boot, list) = (at[4], at[5]);
    let field = |item: &str, field: &str| Origin::Field { item: item.into(), field: field.into() };
    let mut page = p.open(Some(boot)).unwrap();
    let part = page.parts[boot].clone();
    assert_eq!(part.options, [Options { name: "Size".into(), values: vec!["40".into(), "41".into()] }]);
    let sizes: Vec<String> = part.variants.iter().map(|v| v.id.clone()).collect();
    assert!(sizes.len() == 2 && part.variants[1].options == [("Size".to_string(), "41".to_string())] && part.variants[1].stock.is_none() && part.variants[1].inherits.contains(&"picture".to_string()), "{:?}", part.variants);
    assert_eq!(p.plan(&page, &[edit(&field(boot, "regular_price"), What::Words("90".into()))]), [Err(Cannot::Variants)]);
    for v in &sizes {
        p.add(&mut page, v).unwrap()
    }
    let edits: Vec<Edit> = sizes.iter().map(|v| edit(&field(v, "regular_price"), What::Words("90,50 $".into()))).collect();
    let sent = p.send(&page, &edits).unwrap();
    assert_eq!(sent.len(), 2);
    let item = p.item(boot).unwrap();
    assert!(item.variants.iter().all(|v| v.waiting && v.price.as_ref().is_some_and(|m| m.coins == 9050)), "{:?}", item.variants);
    for s in sent {
        p.discard(&s.done.unwrap().unwrap().id).unwrap()
    }
    // One more size, then none.
    let size = |s: &str| [("Size".to_string(), s.to_string())];
    refused(p.vary(boot, &size("41")), "value");
    let more = p.vary(boot, &size("42")).unwrap();
    let item = p.item(boot).unwrap();
    let new = item.variants.iter().find(|v| v.id == more.item).unwrap();
    assert!(item.options[0].values.contains(&"42".to_string()) && new.hidden && new.waiting && new.options == size("42"), "{item:?}");
    p.publish(&more.id, false).unwrap();
    assert!(p.item(boot).unwrap().variants.iter().all(|v| !v.hidden));
    p.undo(&more.id, false).unwrap();
    // And a new page.
    let new = p.create("page", "New & shiny").unwrap();
    let found = p.list("page", "shiny", 1).unwrap().items.remove(0);
    assert!(found.id == new.item && found.draft && found.waiting && found.title == "New & shiny", "{found:?}");
    p.discard(&new.id).unwrap();

    // A list: the model is one piece, what it shows is that of each entry.
    let page = p.open(Some(list)).unwrap();
    let part = &page.parts[list];
    let (of, repeat) = part.list_of("0.0.0").unwrap();
    assert!(of == "0" && repeat.list == "post" && repeat.count == 1 && repeat.total.is_some_and(|t| t > 0) && !repeat.page, "{repeat:?}");
    let piece = |at: &str| Origin::Piece { item: list.into(), at: at.into() };
    let to = |count| What::Repeat { count, by: "date".into(), down: true };
    let plan = p.plan(&page, &[edit(&piece("0.0.0"), What::Words("No".into())), edit(&piece("0.0.0"), What::Style { style: look("color", "#111111"), size: Size::All, state: State::Always, reach: Reach::Here }), edit(&piece("0"), to(0)), edit(&piece("0"), to(2)), edit(&piece("0.0.0"), to(2))]);
    assert!(matches!(&plan[..], [Err(Cannot::Given), Ok(_), Err(Cannot::Value), Ok(_), Err(Cannot::Kind)]), "{plan:?}");
    let sent = p.send(&page, &[edit(&piece("0"), to(2))]).unwrap().remove(0).done.unwrap().unwrap();
    assert_eq!(p.open(Some(list)).unwrap().parts[list].pieces["0"].repeats.as_ref().unwrap().count, 2);
    p.discard(&sent.id).unwrap()
}

#[test]
fn a_page_made_with_elementor_goes_round() {
    let Ok(at) = std::env::var("KALKA_WORDPRESS") else { return };
    let at: Vec<&str> = at.split_whitespace().collect();
    let Some(&id) = at.get(6).filter(|a| **a != "-") else { return };
    let net = Net::new();
    let mut p = WordPress::new(&net, Mcp::open(&net, at[0], Some(at[1].into())).unwrap());
    goes_round(&mut p, id, "Made to last", "Buy");
    let page = p.open(Some(id)).unwrap();
    let part = &page.parts[id];
    let (title, words) = (piece(&page, id, "Made to last"), piece(&page, id, "Sewn by hand."));
    let old = part.pieces.iter().find(|p| p.1.dated).unwrap().0;
    let old = Origin::Piece { item: id.into(), at: old.clone() };
    let look = |k: &str, v: &str, reach| What::Style { style: vec![(k.into(), v.into())], size: Size::All, state: State::Always, reach };
    let plan = p.plan(&page, &[edit(&old, What::Remove), edit(&title, look("clip-path", "none", Reach::Here)), edit(&title, look("color", "#112233", Reach::Everywhere)), edit(&title, look("padding", "4px", Reach::Here))]);
    assert_eq!(plan.iter().map(|p| p.as_ref().err().copied()).collect::<Vec<_>>(), [Some(Cannot::Dated), Some(Cannot::Kind), Some(Cannot::Kind), None]);
    let png = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/dot.png")).unwrap();
    let new = New::Box {
        name: "Offer".into(),
        link: String::new(), style: vec![("background-color".into(), "#eeeeee".into()), ("padding".into(), "24px".into())].into(),
        inner: vec![
            New::Words { level: 3, html: "A <em>new</em> offer".into(), style: vec![("color".into(), "#aa0000".into())].into() },
            New::Picture { picture: Picture::New { name: "dot.png".into(), bytes: png }, alt: "A dot".into(), style: vec![("width".into(), "50%".into())].into() },
            New::Button { html: "See".into(), link: "/offer?a=1&b=2".into(), style: vec![].into() },
        ],
    };
    let sent = p.send(&page, &[edit(&title, look("padding", "7px 9px", Reach::Here)), edit(&title, What::Move { near: words.clone(), side: Side::After }), edit(&words, What::Add { new: vec![new], side: Side::Before }), edit(&words, What::Copy)]).unwrap().remove(0);
    let c = sent.done.unwrap().unwrap();
    let page = p.open(Some(id)).unwrap();
    assert_eq!(page.parts[id].pieces.values().filter(|p| p.words.as_deref() == Some("Sewn by hand.")).count(), 2);
    let Ok(kalka_web::Found::Page(doc, ..)) = kalka_web::from_site(&page.read, None) else { panic!("no page") };
    let html = doc.write_page(0);
    let order = |w: &str| html.find(w).unwrap_or_else(|| panic!("{w} in {html}"));
    assert!(order("offer") < order("Sewn by hand.") && order("Sewn by hand.") < order("Made to last") && html.contains(&format!("data-kalka-from=\"{id}@")), "{html}");
    p.publish(&c.id, false).unwrap();
    p.undo(&c.id, false).unwrap();
    assert_eq!(p.open(Some(id)).unwrap().parts[id].pieces, part.pieces);
}

/// The section of a design: a box that is a link, a drawing, looks for a tablet, for a phone and under the pointer.
fn section() -> New {
    let of = |all: &[(&str, &str)]| all.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect::<Style>();
    let dress = |base: &[(&str, &str)], looks: &[(Size, State, &[(&str, &str)])]| Dress { base: of(base), looks: looks.iter().map(|l| (l.0, l.1, of(l.2))).collect() };
    New::Box {
        name: "Offer".into(),
        link: String::new(),
        style: dress(&[("background-color", "#eeeeee"), ("padding", "24px"), ("width", "100%"), ("display", "flex"), ("flex-direction", "row"), ("gap", "16px")], &[(Size::Tablet, State::Always, &[("padding", "17px")]), (Size::Phone, State::Always, &[("flex-direction", "column")])]),
        inner: vec![
            New::Words { level: 2, html: "Drawn in <em>Kalka</em>".into(), style: dress(&[("color", "#aa0000"), ("font-size", "41px")], &[(Size::Phone, State::Always, &[("font-size", "23px")])]) },
            New::Box {
                name: "Card".into(),
                link: "/card?a=1&b=2".into(),
                style: dress(&[("padding", "8px"), ("background-color", "#ffffff")], &[(Size::All, State::Hover, &[("background-color", "#123456")])]),
                inner: vec![
                    New::Drawing { svg: r#"<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 12h16"/></svg>"#.into(), style: dress(&[("width", "31px"), ("height", "31px"), ("color", "#00aa00")], &[]) },
                    New::Words { level: 0, html: "A card".into(), style: Dress::default() },
                ],
            },
            New::Button { html: "See".into(), link: "/offer".into(), style: dress(&[("background-color", "#0000aa")], &[(Size::All, State::Hover, &[("background-color", "#0000ff")])]) },
        ],
    }
}
#[test]
fn a_design_fills_an_empty_page() {
    let Ok(at) = std::env::var("KALKA_WORDPRESS") else { return };
    let at: Vec<&str> = at.split_whitespace().collect();
    let net = Net::new();
    let mut p = WordPress::new(&net, Mcp::open(&net, at[0], Some(at[1].into())).unwrap());
    let mut ways = vec!["page".to_string()];
    ways.extend(p.site().unwrap().makers.into_iter().map(|m| m.0));
    assert_eq!(ways.contains(&"page+elementor".into()), at.get(6).is_some_and(|a| *a != "-"), "{ways:?}");
    for way in ways {
        let new = p.create(&way, "Drawn first").unwrap();
        let id = new.item;
        let page = p.open(Some(&id)).unwrap();
        let Ok(kalka_web::Found::Page(doc, ..)) = kalka_web::from_site(&page.read, None) else { panic!("no page") };
        assert!(doc.write_page(0).contains(&format!("data-kalka-from=\"{id}@\"")), "{way}: nowhere to put a design");
        let here = Origin::Piece { item: id.clone(), at: String::new() };
        assert_eq!(p.plan(&page, &[edit(&here, What::Words("No".into())), edit(&here, What::Remove)]), [Err(Cannot::Unknown), Err(Cannot::Unknown)]);
        let sent = p.send(&page, &[edit(&here, What::Add { new: vec![section()], side: Side::After })]).unwrap().remove(0);
        assert_eq!(sent.left, Vec::<String>::new(), "{way}");
        let c = sent.done.unwrap().unwrap();
        p.publish(&c.id, false).unwrap();
        let page = p.open(Some(&id)).unwrap();
        println!("FILLED {way} {id} {}", page.read);
        let Ok(kalka_web::Found::Page(doc, ..)) = kalka_web::from_site(&page.read, None) else { panic!("no page") };
        let html = doc.write_page(0);
        for w in ["Drawn in <em>Kalka</em>", "A card", "M4 12h16", "/card?a=1"] {
            assert!(html.contains(w), "{way}: {w} in {html}")
        }
        let words = piece(&page, &id, "A card");
        // More of it, at the beginning this time.
        let first = What::Add { new: vec![New::Words { level: 0, html: "On top".into(), style: Dress::default() }], side: Side::Before };
        p.send(&page, &[edit(&here, first), edit(&words, What::Words("The card".into()))]).unwrap().remove(0).done.unwrap();
        let page = p.open(Some(&id)).unwrap();
        let Ok(kalka_web::Found::Page(doc, ..)) = kalka_web::from_site(&page.read, None) else { panic!("no page") };
        let html = doc.write_page(0);
        assert!(html.find("On top") < html.find("Drawn in") && html.contains("The card") && html.contains("On top"), "{way}: {html}");
    }
}

/// The words of an article, all of them at once: its blocks as they are written.
#[test]
fn an_article_is_written_whole() {
    let Ok(at) = std::env::var("KALKA_WORDPRESS") else { return };
    let at: Vec<&str> = at.split_whitespace().collect();
    let net = Net::new();
    let mut p = WordPress::new(&net, Mcp::open(&net, at[0], Some(at[1].into())).unwrap());
    let id = p.create("post", "Written in Kalka").unwrap().item;
    let body = |p: &mut WordPress| p.open(Some(&id)).unwrap().parts[&id].fields.iter().find(|f| f.id == "content").unwrap().value.clone();
    assert_eq!(body(&mut p), Value::Rich("<!-- wp:paragraph -->\n<p></p>\n<!-- /wp:paragraph -->".into()));
    let picture = p.upload("dot.png", &std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/dot.png")).unwrap(), "A dot").unwrap();
    let all = format!(
        "<!-- wp:heading -->\n<h2 class=\"wp-block-heading\">We make shoes</h2>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>By <strong>hand</strong> &amp; \\d with <a href=\"/care?a=1&amp;b=2\">care</a>.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:image {{\"id\":{}}} -->\n<figure class=\"wp-block-image\"><img src=\"{}\" alt=\"A dot\" class=\"wp-image-{0}\"/></figure>\n<!-- /wp:image -->\n\n<!-- wp:list -->\n<ul class=\"wp-block-list\"><!-- wp:list-item -->\n<li>One</li>\n<!-- /wp:list-item --></ul>\n<!-- /wp:list -->\n\n<!-- wp:latest-posts {{\"postsToShow\":3}} /-->",
        picture.id, picture.address
    );
    let page = p.open(Some(&id)).unwrap();
    let field = Origin::Field { item: id.clone(), field: "content".into() };
    let c = p.send(&page, &[edit(&field, What::Value(Value::Rich(all.clone())))]).unwrap().remove(0).done.unwrap().unwrap();
    assert_eq!(body(&mut p), Value::Rich(all.clone()), "waiting");
    p.publish(&c.id, false).unwrap();
    assert_eq!(body(&mut p), Value::Rich(all), "live");
    // Its pieces can still be changed one by one.
    let page = p.open(Some(&id)).unwrap();
    let title = piece(&page, &id, "We make shoes");
    p.send(&page, &[edit(&title, What::Words("We make boots".into()))]).unwrap().remove(0).done.unwrap();
    assert!(matches!(body(&mut p), Value::Rich(b) if b.contains("We make boots") && b.contains("wp:latest-posts")));
}

#[test]
fn a_site_with_its_own_fields_goes_round() {
    let Ok(at) = std::env::var("KALKA_WORDPRESS") else { return };
    let at: Vec<&str> = at.split_whitespace().collect();
    let Some(&id) = at.get(7).filter(|a| **a != "-") else { return };
    let net = Net::new();
    let mut p = WordPress::new(&net, Mcp::open(&net, at[0], Some(at[1].into())).unwrap());
    let page = p.open(Some(id)).unwrap();
    let was = page.parts[id].clone();
    let of = |part: &Part, f: &str| part.fields.iter().find(|x| x.id == format!("acf:field_{f}")).cloned().unwrap_or_else(|| panic!("{f} in {:?}", part.fields));
    assert_eq!(of(&was, "when").value, Value::Moment("2027-01-02 10:30:00".into()));
    assert_eq!(of(&was, "paint").value, Value::Color("#aa0000".into()));
    assert!(of(&was, "fixed").fixed && of(&was, "best").needed && of(&was, "best").most == Some(1) && of(&was, "card/field_top").name == "Card, Top");
    let Value::Several(some, all) = of(&was, "kinds").value else { panic!() };
    assert!(some == ["a", "3"] && all.iter().map(|a| a.1.as_str()).eq(["Alpha", "Beta", "Three"]), "{all:?}");

    // What a field of links can take is asked where it says.
    let near = of(&was, "near");
    let other = p.list(&near.from[0], "", 1).unwrap().items.into_iter().find(|i| Value::Items(vec![(i.id.clone(), i.title.clone())]) != near.value).unwrap();
    let field = |f: &str| Origin::Field { item: id.into(), field: format!("acf:field_{f}") };
    let words = piece(&page, id, "Own words");
    let sent = p.send(&page, &[
        edit(&field("near"), What::Value(Value::Items(vec![(other.id.clone(), String::new())]))),
        edit(&field("kinds"), What::Value(Value::Several(vec!["b".into()], vec![]))),
        edit(&field("card/field_top"), What::Words("Higher".into())),
        edit(&field("line"), What::Words("Another line".into())),
        edit(&words, What::Show(Some("acf:field_line".into()))),
    ]).unwrap().remove(0).done.unwrap().unwrap();
    p.publish(&sent.id, false).unwrap();
    let page = p.open(Some(id)).unwrap();
    let now = &page.parts[id];
    assert_eq!(of(now, "near").value, Value::Items(vec![(other.id, other.title)]));
    assert_eq!(of(now, "card/field_top").value, Value::Text("Higher".into()));
    assert_eq!(of(now, "card/field_low").value, Value::Text("Low".into()));
    let at = now.pieces.iter().find(|p| p.1.shows.as_deref() == Some("acf:field_line")).unwrap().0;
    let on = Origin::Piece { item: id.into(), at: at.clone() };
    let html = String::from_utf8(net.send(kalka_net::Ask::get(&*page.read)).unwrap().bytes(1 << 24).unwrap()).unwrap();
    assert!(html.contains(">Another line</p>") && html.contains(&format!("data-kalka-field=\"{id}#acf:field_line\"")), "{html}");
    // Taken off the field, it keeps the words one sees.
    let free = p.send(&page, &[edit(&on, What::Show(None))]).unwrap().remove(0).done.unwrap().unwrap();
    piece(&p.open(Some(id)).unwrap(), id, "Another line");
    p.discard(&free.id).unwrap();
    p.undo(&sent.id, false).unwrap();
    let page = p.open(Some(id)).unwrap();
    assert_eq!((&page.parts[id].fields, &page.parts[id].pieces), (&was.fields, &was.pieces));
}
