// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Storyblok, Contentful and Sanity as their documentation says they answer, on this computer: the same page of the same
//! site in each, read, changed, published and put back.
mod common;
use common::{Said, ok, server};
use kalka_net::Net;
use kalka_sites::Trouble;
use kalka_sites::headless::{Headless, Tool};
use kalka_sites::model::*;
use serde_json::{Value as Json, json};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

/// What someone does meanwhile, or what breaks.
type Shared = Arc<Mutex<Json>>;
const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 1, 2];

fn page(body: &str) -> Said {
    (200, vec![("content-type", "text/html".into())], format!("<!DOCTYPE html><html><head><title>Shoes for all</title></head><body><nav><a href=\"/\">Home</a></nav><main>{body}</main></body></html>"))
}
fn no(code: u16, v: Json) -> Said {
    (code, vec![], v.to_string())
}
fn t(v: &Json) -> &str {
    v.as_str().unwrap_or_default()
}
fn param<'a>(line: &'a str, name: &str) -> &'a str {
    line.split(['?', '&']).skip(1).find_map(|p| p.strip_prefix(name)?.strip_prefix('=')).unwrap_or_default()
}
fn field(item: &str, field: &str) -> Origin {
    Origin::Field { item: item.into(), field: field.into() }
}
fn piece(item: &str, at: &str) -> Origin {
    Origin::Piece { item: item.into(), at: at.into() }
}
fn say(on: Origin, words: &str) -> Edit {
    Edit { on, what: What::Words(words.into()) }
}
fn refused<T: std::fmt::Debug>(r: Result<T, Trouble>, why: &str) {
    assert!(matches!(&r, Err(Trouble::Refused(c, _)) if c == why), "{why}: {r:?}")
}
fn change(h: &mut Headless, page: &Page, edits: &[Edit]) -> String {
    let mut all = h.send(page, edits).unwrap();
    assert_eq!(all.len(), 1);
    all.remove(0).done.unwrap().unwrap().id
}
fn value<'p>(p: &'p Page, item: &str, id: &str) -> &'p Value {
    &p.parts[item].fields.iter().find(|f| f.id == id).unwrap_or_else(|| panic!("{id} in {:?}", p.parts[item].fields.iter().map(|f| &f.id).collect::<Vec<_>>())).value
}
/// The words of the element a page marks so.
fn marked(p: &Page, mark: &str) -> String {
    let html = p.html.as_deref().unwrap();
    let at = html.find(mark).unwrap_or_else(|| panic!("{mark} in {html}"));
    html[at..].split_once('>').unwrap().1.split('<').next().unwrap().into()
}
fn book(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("kalka-headless-{}-{name}.json", std::process::id()));
    let _ = std::fs::remove_file(&p);
    p
}

mod storyblok {
    use super::*;
    pub const HOME: &str = "aaaa-1";
    pub const ANNA: &str = "aaaa-2";

    fn state() -> Shared {
        let words = |t: &str| json!({ "type": "doc", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": t }] }] });
        let home = json!({ "_uid": "u0", "component": "page", "seo": "Shoes", "body": [
            { "_uid": "u1", "component": "hero", "title": "Shoes for all", "title__i18n__fr": "Des chaussures", "text": words("Made by hand."), "image": { "id": 5, "fieldtype": "asset", "filename": "https://a.storyblok.com/f/1/2x2/ab/shoe.png", "alt": "A shoe", "focus": "1x1:2x2" }, "price": "19.9", "link": { "id": "aaaa-2", "linktype": "story", "cached_url": "anna", "url": "", "fieldtype": "multilink" }, "color": "red", "size": "m" },
            { "_uid": "u2", "component": "grid", "items": [{ "_uid": "u3", "component": "card", "title": "Fast" }, { "_uid": "u4", "component": "card", "title": "Slow" }] },
            { "_uid": "u5", "component": "team", "people": ["aaaa-2", "aaaa-9"], "at": "2026-12-31 18:30", "chart": { "plugin": "chart", "x": 1 } }
        ], "unknown_field": 7 });
        let anna = json!({ "_uid": "v0", "component": "person", "name": "Anna", "bio": "Sews." });
        let one = |id: u64, name: &str, slug: &str, content: Json| json!({ "id": id, "uuid": format!("aaaa-{id}"), "name": name, "slug": slug, "full_slug": slug, "path": null, "published": true, "unpublished_changes": false, "updated_at": "0", "content": content, "public": content });
        Arc::new(Mutex::new(json!({ "n": 1, "stories": [one(1, "Home", "home", home), one(2, "Anna", "anna", anna)], "asked": 0 })))
    }
    fn components() -> Json {
        let c = |name: &str, root: bool, schema: Json| json!({ "name": name, "is_root": root, "is_nestable": !root, "schema": schema });
        json!([
            c("page", true, json!({ "tab-1": { "type": "tab", "pos": 0 }, "body": { "type": "bloks", "pos": 1 }, "seo": { "type": "text", "pos": 2, "max_length": "10", "display_name": "SEO title" } })),
            c("hero", false, json!({ "text": { "type": "richtext", "pos": 1 }, "title": { "type": "text", "pos": 0, "required": true, "translatable": true }, "image": { "type": "asset", "filetypes": ["images"], "pos": 2 }, "price": { "type": "number", "pos": 3, "min_value": 0 }, "link": { "type": "multilink", "pos": 4 }, "color": { "type": "option", "pos": 5, "options": [{ "name": "Red", "value": "red" }, { "name": "Blue", "value": "blue" }] }, "size": { "type": "option", "pos": 6, "source": "internal", "datasource_slug": "sizes" } })),
            c("grid", false, json!({ "items": { "type": "bloks", "minimum": 1, "maximum": 3 } })),
            c("card", false, json!({ "title": { "type": "text" } })),
            c("team", false, json!({ "people": { "type": "options", "source": "internal_stories", "filter_content_type": ["person"] }, "at": { "type": "datetime" }, "chart": { "type": "custom" } })),
            c("person", true, json!({ "name": { "type": "text" }, "bio": { "type": "textarea" } }))
        ])
    }
    fn html(v: &Json) -> String {
        let b = &v["stories"][0]["public"]["body"];
        let mut out = String::new();
        for b in b.as_array().unwrap() {
            match t(&b["component"]) {
                "hero" => out.push_str(&format!("<section><h1>{}</h1><div class=text><p>{}</p></div><img src=\"/_img?u={}\" alt=\"\"></section>", t(&b["title"]), t(&b["text"]["content"][0]["content"][0]["text"]), t(&b["image"]["filename"]).replace("://", "%3A%2F%2F").replace('/', "%2F"))),
                "grid" => out.push_str(&format!("<ul>{}</ul>", b["items"].as_array().unwrap().iter().map(|c| format!("<li><b>{}</b></li>", t(&c["title"]))).collect::<String>())),
                _ => out.push_str(&format!("<aside><h2>{}</h2></aside>", t(&v["stories"][1]["public"]["name"]))),
            }
        }
        out
    }
    fn answer(state: &Shared, at: &str, line: &str, body: &Json, head: &str) -> Said {
        let mut v = state.lock().unwrap();
        if line == "GET /" {
            return page(&html(&v));
        }
        if line == "POST /s3" {
            assert!(!head.contains("authorization"), "the token stays at Storyblok");
            return (204, vec![], String::new());
        }
        if !head.contains("authorization: token\r\n") {
            return no(401, json!({ "error": "Unauthorized" }));
        }
        v["asked"] = json!(v["asked"].as_u64().unwrap() + 1);
        if v["asked"] == 4 {
            return (429, vec![("retry-after", "0.1".into())], String::new());
        }
        let (verb, path) = line.split_once(' ').unwrap();
        let Some(rest) = path.strip_prefix("/v1/spaces/1") else { return no(404, json!({ "error": "This record could not be found" })) };
        let only = rest.split('?').next().unwrap().trim_start_matches('/');
        let brief = |s: &Json| {
            let mut s = s.clone();
            s.as_object_mut().unwrap().remove("content");
            s.as_object_mut().unwrap().remove("public");
            s
        };
        // As it does: 25 when nothing is asked, 100 at most.
        let list = |name: &str, all: Vec<Json>| {
            let n = param(rest, "per_page").parse::<usize>().unwrap_or(25).min(100);
            let from = (param(rest, "page").parse::<usize>().unwrap_or(1) - 1) * n;
            (200, vec![("total", all.len().to_string())], json!({ name: all.iter().skip(from).take(n).collect::<Vec<_>>() }).to_string())
        };
        match (verb, only) {
            ("GET", "") => ok(json!({ "space": { "id": 1, "name": "Shoes", "domain": format!("{at}/"), "languages": [{ "code": "fr", "name": "French" }] } })),
            ("GET", "components") => list("components", components().as_array().unwrap().clone()),
            ("GET", "datasource_entries") => list("datasource_entries", vec![json!({ "name": "Medium", "value": "m" }), json!({ "name": "Large", "value": "l" })]),
            ("GET", "stories") => {
                let c = param(rest, "filter_query[component][in]");
                let u = param(rest, "by_uuids");
                let words = param(rest, "text_search").to_lowercase();
                list("stories", v["stories"].as_array().unwrap().iter().filter(|s| (c.is_empty() || s["content"]["component"] == c) && (u.is_empty() || u.split(',').any(|u| s["uuid"] == u)) && t(&s["name"]).to_lowercase().contains(&words)).map(brief).collect())
            }
            ("POST", "stories") => {
                if v["stories"].as_array().unwrap().iter().any(|s| s["slug"] == body["story"]["slug"]) {
                    return no(422, json!({ "slug": ["has already been taken"] }));
                }
                let id = v["stories"].as_array().unwrap().len() as u64 + 1;
                let mut s = body["story"].clone();
                (s["id"], s["uuid"], s["full_slug"], s["published"], s["updated_at"]) = (json!(id), json!(format!("aaaa-{id}")), s["slug"].clone(), json!(false), json!("0"));
                v["stories"].as_array_mut().unwrap().push(s.clone());
                ok(json!({ "story": s }))
            }
            ("POST", "assets") => ok(json!({ "id": 77, "post_url": format!("{at}/s3"), "fields": { "key": "f/1/new.png", "Content-Type": "image/png" } })),
            ("GET", "assets/77/finish_upload") => (200, vec![], String::new()),
            ("GET", "assets/77") => ok(json!({ "id": 77, "filename": "https://s3.amazonaws.com/a.storyblok.com/f/1/new.png" })),
            _ => {
                let mut parts = only.trim_start_matches("stories/").split('/');
                let id: u64 = parts.next().unwrap().parse().unwrap();
                let then = parts.next();
                let n = v["n"].as_u64().unwrap() + 1;
                v["n"] = json!(n);
                let broken = v["cut"] == true;
                let forbids = v["reads"] == true;
                let all = v["stories"].as_array_mut().unwrap();
                let Some(i) = all.iter().position(|s| s["id"] == id) else { return no(404, json!({ "error": "gone" })) };
                if verb != "GET" && forbids {
                    return no(403, json!({ "error": "no" }));
                }
                let s = &mut all[i];
                match (verb, then) {
                    ("GET", None) => {}
                    ("GET", Some("unpublish")) => s["published"] = json!(false),
                    ("DELETE", None) => {
                        let s = all.remove(i);
                        return ok(json!({ "story": s }));
                    }
                    ("PUT", None) => {
                        for f in ["name", "slug", "content"] {
                            s[f] = body["story"][f].clone()
                        }
                        (s["updated_at"], s["unpublished_changes"]) = (json!(n.to_string()), json!(true));
                        if body["publish"] == 1 {
                            (s["published"], s["unpublished_changes"], s["public"]) = (json!(true), json!(false), s["content"].clone())
                        }
                    }
                    x => panic!("{x:?}"),
                }
                let said = ok(json!({ "story": s }));
                if verb == "PUT" && broken {
                    // It was done, and nobody hears it.
                    v["cut"] = json!(false);
                    return (200, vec![], "{".into());
                }
                said
            }
        }
    }
    pub fn open(name: &str) -> (Headless, Shared) {
        let state = state();
        let mine = state.clone();
        let own = Arc::new(Mutex::new(String::new()));
        let at = own.clone();
        let (home, _) = server(move |line, body, head| answer(&mine, &at.lock().unwrap(), line, body, head));
        *own.lock().unwrap() = home.clone();
        let tool = Tool::Storyblok { space: "1".into(), token: "token".into() };
        (Headless::at(&Net::new(), tool, Some(&home), None, Some(book(name))).unwrap(), state)
    }
}

#[test]
fn a_page_at_storyblok_is_read_with_its_elements() {
    use storyblok::*;
    let (mut h, _) = open("sb-read");
    let site = h.site().unwrap();
    assert_eq!((site.tool.as_str(), site.name.as_str(), site.lists.len(), site.lists[0].count), ("storyblok", "Shoes", 2, 1));
    let all = h.list("page", "", 1).unwrap();
    assert_eq!((all.items[0].id.as_str(), all.items[0].draft, all.items[0].language.as_str(), all.pages), (HOME, false, "Default", 1));
    let p = h.open(Some(HOME)).unwrap();
    let hero = |f: &str| format!("content/body/[u1]/{f}");
    assert_eq!(*value(&p, HOME, &hero("title")), Value::Text("Shoes for all".into()));
    assert_eq!(*value(&p, HOME, &hero("text")), Value::Rich("<p>Made by hand.</p>".into()));
    assert_eq!(*value(&p, HOME, &hero("price")), Value::Number(Some(19.9)));
    assert_eq!(*value(&p, HOME, &hero("link")), Value::Link("/anna".into()));
    assert!(matches!(value(&p, HOME, &hero("size")), Value::Choice(c, all) if c == "m" && all[1].1 == "Large"));
    assert_eq!(*value(&p, HOME, "content/body/[u5]/at"), Value::Moment("2026-12-31 18:30:00".into()));
    let people = p.parts[HOME].fields.iter().find(|f| f.id == "content/body/[u5]/people").unwrap();
    assert_eq!((&people.value, people.lost, people.from.as_slice()), (&Value::Items(vec![(ANNA.into(), "Anna".into())]), 1, &["person".to_string()][..]));
    assert!(p.parts[HOME].fields.iter().find(|f| f.id == "content/body/[u5]/chart").unwrap().fixed);
    assert_eq!(p.parts[HOME].fields.iter().find(|f| f.id == "content/seo").unwrap().name, "SEO title");
    // Each element says where it comes from.
    assert_eq!(marked(&p, &format!("data-kalka-field=\"{HOME}#{}\"", hero("title"))), "Shoes for all");
    assert_eq!(marked(&p, &format!("data-kalka-field=\"{HOME}#content/body/[u2]/items/[u4]/title\"")), "Slow");
    assert_eq!(marked(&p, &format!("data-kalka-field=\"{ANNA}#content/name\"")), "Anna");
    assert_eq!(p.parts.len(), 2);
    assert!(p.html.as_ref().unwrap().contains(&format!("<li data-kalka-from=\"{HOME}@content/body/[u2]/items/[u4]\">")));
}
#[test]
fn a_page_at_storyblok_changes_and_comes_back() {
    use storyblok::*;
    let (mut h, state) = open("sb-change");
    let first = state.lock().unwrap()["stories"][0].clone();
    let p = h.open(Some(HOME)).unwrap();
    let hero = |f: &str| field(HOME, &format!("content/body/[u1]/{f}"));
    let block = |k: &str| piece(HOME, &format!("content/body/[{k}]"));
    let card = |k: &str| piece(HOME, &format!("content/body/[u2]/items/[{k}]"));
    let edits = [
        say(hero("title"), "Shoes &amp; more"),
        say(hero("text"), "<p>Made <b>well</b>.</p>"),
        say(hero("price"), "21,5"),
        Edit { on: hero("image"), what: What::Picture { picture: Picture::New { name: "new.png".into(), bytes: PNG.into() }, alt: Some("New".into()) } },
        Edit { on: hero("link"), what: What::Link("https://a.example".into()) },
        Edit { on: hero("color"), what: What::Value(Value::Choice("blue".into(), vec![])) },
        Edit { on: card("u3"), what: What::Move { near: card("u4"), side: Side::After } },
        Edit { on: card("u4"), what: What::Copy },
        Edit { on: block("u5"), what: What::Remove },
        Edit { on: block("u2"), what: What::Move { near: block("u1"), side: Side::Before } },
    ];
    let plan = h.plan(&p, &edits);
    assert!(plan.iter().all(Result::is_ok), "{plan:?}");
    assert_eq!((plan[0].as_ref().unwrap().before.as_str(), plan[0].as_ref().unwrap().after.as_str()), ("Shoes for all", "Shoes & more"));
    assert_eq!((plan[8].as_ref().unwrap().before.as_str(), plan[8].as_ref().unwrap().after.as_str()), ("Hero, Grid, Team", "Hero, Grid"));
    let id = change(&mut h, &p, &edits);
    // Nothing is there yet, and here it is as it will be.
    assert_eq!(state.lock().unwrap()["stories"][0], first);
    let p = h.open(Some(HOME)).unwrap();
    assert_eq!(*value(&p, HOME, "content/body/[u1]/title"), Value::Text("Shoes & more".into()));
    let copy = p.parts[HOME].pieces.keys().find(|k| k.contains("/items/[") && !k.contains("/items/[u")).unwrap().clone();
    // What is written in a copy that is not there goes with it.
    assert_eq!(change(&mut h, &p, &[say(field(HOME, &format!("{copy}/title")), "Slower")]), id);
    h.publish(&id, false).unwrap();
    let now = state.lock().unwrap()["stories"][0].clone();
    let b = &now["public"]["body"];
    assert_eq!((b.as_array().unwrap().len(), &b[0]["_uid"], &b[1]["title"], &b[1]["price"], &b[1]["title__i18n__fr"]), (2, &json!("u2"), &json!("Shoes & more"), &json!("21.5"), &json!("Des chaussures")));
    assert_eq!(b[0]["items"].as_array().unwrap().iter().map(|c| t(&c["title"])).collect::<Vec<_>>(), ["Slow", "Slower", "Fast"]);
    assert_eq!((&b[1]["image"]["filename"], &b[1]["image"]["alt"], &b[1]["link"]["linktype"], &b[1]["color"]), (&json!("https://a.storyblok.com/f/1/new.png"), &json!("New"), &json!("url"), &json!("blue")));
    assert_eq!(now["public"]["unknown_field"], 7);
    assert!(h.changes(false).unwrap().is_empty());
    h.undo(&id, false).unwrap();
    let back = state.lock().unwrap()["stories"][0].clone();
    assert_eq!((&back["public"], &back["content"], &back["name"]), (&first["public"], &first["content"], &first["name"]), "the very same");
}
#[test]
fn what_others_do_at_storyblok_is_never_lost_nor_published() {
    use storyblok::*;
    let (mut h, state) = open("sb-others");
    let title = field(HOME, "content/body/[u1]/title");
    let p = h.open(Some(HOME)).unwrap();
    let id = change(&mut h, &p, &[say(title.clone(), "Mine")]);
    let touch = |f: &dyn Fn(&mut Json)| {
        let mut v = state.lock().unwrap();
        let n = v["n"].as_u64().unwrap() + 1;
        v["n"] = json!(n);
        let s = &mut v["stories"][0];
        s["updated_at"] = json!(n.to_string());
        f(s)
    };
    // Someone else works on the page, beside what is online.
    touch(&|s| (s["content"]["seo"], s["unpublished_changes"]) = (json!("Theirs"), json!(true)));
    refused(h.publish(&id, false), "beside");
    touch(&|s| (s["public"], s["unpublished_changes"]) = (s["content"].clone(), json!(false)));
    // The same words as ours changed: it is said.
    touch(&|s| (s["content"]["body"][0]["title"], s["public"]["body"][0]["title"]) = (json!("Also"), json!("Also")));
    refused(h.publish(&id, false), "conflict");
    h.publish(&id, true).unwrap();
    let now = state.lock().unwrap()["stories"][0]["public"].clone();
    assert_eq!((&now["seo"], &now["body"][0]["title"]), (&json!("Theirs"), &json!("Mine")));
    touch(&|s| (s["content"]["body"][0]["title"], s["public"]["body"][0]["title"]) = (json!("After"), json!("After")));
    refused(h.undo(&id, false), "conflict");
    // Read before someone changed it, written after.
    let p = h.open(Some(HOME)).unwrap();
    touch(&|s| s["content"]["body"][0]["title"] = json!("Later"));
    let r = h.send(&p, &[say(title, "Mine")]).unwrap().remove(0).done;
    refused(r, "version");
}
#[test]
fn a_sending_that_is_cut_at_storyblok_is_finished_or_taken_back() {
    use storyblok::*;
    let (mut h, state) = open("sb-cut");
    let first = state.lock().unwrap()["stories"][0]["content"].clone();
    let p = h.open(Some(HOME)).unwrap();
    let id = change(&mut h, &p, &[say(field(HOME, "content/body/[u1]/title"), "Mine")]);
    state.lock().unwrap()["cut"] = json!(true);
    assert!(h.publish(&id, false).is_err());
    assert_eq!(h.changes(false).unwrap().len(), 1, "it still waits");
    h.publish(&id, false).unwrap();
    h.undo(&id, false).unwrap();
    assert_eq!(state.lock().unwrap()["stories"][0]["public"], first);
    // An account that only reads.
    let id = change(&mut h, &p, &[say(field(HOME, "content/body/[u1]/title"), "Mine")]);
    state.lock().unwrap()["reads"] = json!(true);
    refused(h.publish(&id, false), "rights");
    state.lock().unwrap()["reads"] = json!(false);
    h.discard(&id).unwrap();
    assert_eq!(state.lock().unwrap()["stories"][0]["public"], first);
}
#[test]
fn storyblok_makes_hides_and_translates() {
    use storyblok::*;
    let (mut h, state) = open("sb-make");
    h.site().unwrap();
    let c = h.create("person", "Anna").unwrap();
    assert!(state.lock().unwrap()["stories"][2]["slug"].as_str().unwrap().starts_with("anna-"));
    h.publish(&c.id, false).unwrap();
    assert_eq!(state.lock().unwrap()["stories"][2]["published"], true);
    h.undo(&c.id, false).unwrap();
    assert_eq!(state.lock().unwrap()["stories"][2]["published"], false);
    let c = h.create("person", "Bob").unwrap();
    h.discard(&c.id).unwrap();
    assert_eq!(state.lock().unwrap()["stories"].as_array().unwrap().len(), 3);
    // Hidden, then shown again.
    let p = h.open(Some(ANNA)).unwrap();
    let id = change(&mut h, &p, &[Edit { on: field(ANNA, "visible"), what: What::Value(Value::Yes(false)) }]);
    h.publish(&id, false).unwrap();
    assert_eq!(state.lock().unwrap()["stories"][1]["published"], false);
    h.undo(&id, false).unwrap();
    assert_eq!(state.lock().unwrap()["stories"][1]["published"], true);
    // In French: only what is translated is written.
    let i = h.item(HOME).unwrap();
    assert_eq!((i.language.as_str(), i.translations.len(), i.translations[0].language.as_str()), ("Default", 1, "French"));
    let fr = i.translations[0].id.clone();
    let p = h.open(Some(&fr)).unwrap();
    assert_eq!(*value(&p, &fr, "content/body/[u1]/title__i18n__fr"), Value::Text("Des chaussures".into()));
    let e = say(field(&fr, "content/body/[u1]/price"), "3");
    assert_eq!(h.plan(&p, &[e]), [Err(Cannot::Given)]);
    let id = change(&mut h, &p, &[say(field(&fr, "content/body/[u1]/title__i18n__fr"), "Souliers")]);
    h.publish(&id, false).unwrap();
    let v = state.lock().unwrap()["stories"][0]["public"]["body"][0].clone();
    assert_eq!((&v["title"], &v["title__i18n__fr"]), (&json!("Shoes for all"), &json!("Souliers")));
    refused(h.item("aaaa-1:de"), "gone");
    // What cannot be is said before anything leaves.
    let p = h.open(Some(HOME)).unwrap();
    let card = |k: &str| piece(HOME, &format!("content/body/[u2]/items/[{k}]"));
    let plan = h.plan(&p, &[say(field(HOME, "content/seo"), "More than ten letters"), say(field(HOME, "content/body/[u1]/price"), "-2"), say(field(HOME, "content/body/[u1]/title"), ""), Edit { on: card("u3"), what: What::Style { style: vec![], size: Size::All, state: State::Always, reach: Reach::Here } }, Edit { on: card("u3"), what: What::Move { near: piece(HOME, "content/body/[u1]"), side: Side::After } }]);
    assert_eq!(plan, [Err(Cannot::Value), Err(Cannot::Value), Err(Cannot::Value), Err(Cannot::Kind), Err(Cannot::Kind)]);
}
#[test]
fn a_long_page_and_many_contents_stay_quick() {
    use storyblok::*;
    let (mut h, state) = open("sb-many");
    {
        let mut v = state.lock().unwrap();
        let cards: Vec<Json> = (0..200).map(|i| json!({ "_uid": format!("c{i}"), "component": "card", "title": format!("Card {i}") })).collect();
        v["stories"][0]["content"]["body"][1]["items"] = json!(cards);
        v["stories"][0]["public"] = v["stories"][0]["content"].clone();
        let anna = v["stories"][1].clone();
        for i in 3..1002 {
            let mut one = anna.clone();
            (one["id"], one["uuid"], one["name"]) = (json!(i), json!(format!("aaaa-{i}")), json!(format!("Person {i}")));
            v["stories"].as_array_mut().unwrap().push(one)
        }
        v["asked"] = json!(10);
    }
    let start = std::time::Instant::now();
    assert_eq!(h.site().unwrap().lists.iter().find(|l| l.id == "person").unwrap().count, 1000);
    let last = h.list("person", "", 1).unwrap().pages;
    let all: usize = (1..=last).map(|n| h.list("person", "", n).unwrap().items.len()).sum();
    assert_eq!(all, 1000);
    let p = h.open(Some(HOME)).unwrap();
    assert_eq!(p.html.as_ref().unwrap().matches("/title\"").count(), 201);
    let before = state.lock().unwrap()["asked"].as_u64().unwrap();
    let edits: Vec<Edit> = (0..200).map(|i| say(field(HOME, &format!("content/body/[u2]/items/[c{i}]/title")), &format!("New {i}"))).collect();
    let id = change(&mut h, &p, &edits);
    h.publish(&id, false).unwrap();
    // However many changes there are, it is one sending.
    assert!(state.lock().unwrap()["asked"].as_u64().unwrap() - before < 10);
    assert_eq!(state.lock().unwrap()["stories"][0]["public"]["body"][1]["items"][199]["title"], "New 199");
    assert!(start.elapsed().as_secs() < 20, "{:?}", start.elapsed());
}

mod contentful {
    use super::*;
    pub const POST: &str = "post1";
    pub const ANNA: &str = "anna1";
    const AT: &str = "/spaces/sp/environments/master/";

    fn rich(t: &str) -> Json {
        json!({ "nodeType": "document", "data": {}, "content": [{ "nodeType": "paragraph", "data": {}, "content": [{ "nodeType": "text", "value": t, "marks": [], "data": {} }] }] })
    }
    fn link(id: &str, kind: &str) -> Json {
        json!({ "sys": { "type": "Link", "linkType": kind, "id": id } })
    }
    fn entry(id: &str, kind: &str, fields: Json) -> Json {
        json!({ "sys": { "id": id, "type": "Entry", "version": 4, "publishedVersion": 3, "contentType": { "sys": { "id": kind } } }, "metadata": { "tags": [{ "sys": { "id": "kept" } }] }, "fields": fields, "public": fields })
    }
    fn types() -> Json {
        let f = |id: &str, kind: &str, more: Json| {
            let mut f = json!({ "id": id, "name": id, "type": kind, "localized": false, "required": false, "disabled": false, "validations": [] });
            for (n, v) in more.as_object().unwrap() {
                f[n] = v.clone()
            }
            f
        };
        json!([
            { "sys": { "id": "post" }, "name": "Post", "displayField": "title", "fields": [
                f("title", "Symbol", json!({ "required": true, "localized": true, "validations": [{ "size": { "max": 20 } }] })),
                f("slug", "Symbol", json!({ "required": true })),
                f("body", "RichText", json!({ "validations": [{ "enabledMarks": ["bold"] }, { "enabledNodeTypes": ["heading-2", "hyperlink"] }] })),
                f("cover", "Link", json!({ "linkType": "Asset", "validations": [{ "linkMimetypeGroup": ["image"] }] })),
                f("price", "Number", json!({ "validations": [{ "range": { "min": 1, "max": 100 } }] })),
                f("tags", "Array", json!({ "items": { "type": "Symbol", "validations": [{ "in": ["new", "old"] }] } })),
                f("at", "Date", json!({})),
                f("sections", "Array", json!({ "items": { "type": "Link", "linkType": "Entry", "validations": [{ "linkContentType": ["person"] }] } })),
                f("extra", "Object", json!({})),
                f("secret", "Symbol", json!({ "disabled": true }))
            ] },
            { "sys": { "id": "person" }, "name": "Person", "displayField": "name", "fields": [f("name", "Symbol", json!({ "required": true })), f("job", "Symbol", json!({}))] }
        ])
    }
    fn state() -> Shared {
        let en = |v: Json| json!({ "en-US": v });
        let post = json!({ "title": { "en-US": "Good shoes", "fr": "De bonnes chaussures" }, "slug": en(json!("good-shoes")), "body": en(rich("Made by hand.")), "cover": en(link("pic1", "Asset")), "price": en(json!(20)), "tags": en(json!(["new"])), "at": en(json!("2026-12-31T18:30+02:00")), "sections": en(json!([link(ANNA, "Entry"), link("bob1", "Entry"), link("lost1", "Entry")])), "extra": en(json!({ "a": 1 })) });
        let anna = json!({ "name": en(json!("Anna")), "job": en(json!("Sews")) });
        let bob = json!({ "name": en(json!("Bob")), "job": en(json!("Cuts")) });
        let pic = json!({ "sys": { "id": "pic1", "version": 2, "publishedVersion": 1 }, "fields": { "title": en(json!("Shoe")), "description": en(json!("A shoe")), "file": en(json!({ "url": "//images.ctfassets.net/sp/pic1/ab/shoe.png" })) } });
        Arc::new(Mutex::new(json!({ "entries": [entry(POST, "post", post), entry(ANNA, "person", anna), entry("bob1", "person", bob)], "assets": [pic], "puts": 0 })))
    }
    fn html(v: &Json) -> String {
        let of = |id: &str| v["entries"].as_array().unwrap().iter().find(|e| e["sys"]["id"] == id).unwrap()["public"].clone();
        let p = of(POST);
        let who: String = p["sections"]["en-US"].as_array().unwrap().iter().filter(|s| s["sys"]["id"] != "lost1").map(|s| of(t(&s["sys"]["id"]))).map(|w| format!("<li><b>{}</b><i>{}</i></li>", t(&w["name"]["en-US"]), t(&w["job"]["en-US"]))).collect();
        format!("<p class=way>Good shoes</p><h1>{}</h1><div><p>{}</p></div><img src=\"//images.ctfassets.net/sp/pic1/ab/shoe.png?w=300\"><ul>{who}</ul>", t(&p["title"]["en-US"]), t(&p["body"]["en-US"]["content"][0]["content"][0]["value"]))
    }
    fn answer(state: &Shared, at: &str, line: &str, body: &Json, head: &str) -> Said {
        let mut v = state.lock().unwrap();
        match line {
            "GET /robots.txt" => return (200, vec![], format!("User-agent: *\nSitemap: {at}/map.xml")),
            "GET /map.xml" => return (200, vec![], format!("<urlset><url><loc>{at}/</loc></url><url><loc>{at}/blog/good-shoes</loc></url></urlset>")),
            "GET /blog/good-shoes" => return page(&html(&v)),
            _ => {}
        }
        if !head.contains("authorization: bearer token\r\n") {
            return no(401, json!({ "message": "The access token you sent could not be found or is invalid." }));
        }
        let (verb, path) = line.split_once(' ').unwrap();
        match (verb, path) {
            ("GET", "/spaces/sp") => return ok(json!({ "name": "Shoes" })),
            ("POST", "/spaces/sp/uploads") => return ok(json!({ "sys": { "id": "up1" } })),
            _ => {}
        }
        let Some(rest) = path.strip_prefix(AT) else { return no(404, json!({ "message": "The resource could not be found." })) };
        let version = head.lines().find_map(|l| l.strip_prefix("x-contentful-version: ")).and_then(|n| n.parse::<u64>().ok());
        let list = |all: Vec<Json>| ok(json!({ "total": all.len(), "items": all }));
        let clean = |e: &Json, public: bool| {
            let mut e = e.clone();
            let p = e.as_object_mut().unwrap().remove("public").unwrap_or_default();
            if public { e["fields"] = p }
            e
        };
        let name = rest.split('?').next().unwrap();
        if verb == "GET" {
            let ids = param(rest, "sys.id[in]").to_string();
            let its = |e: &&Json| ids.is_empty() || ids.split(',').any(|i| e["sys"]["id"] == i);
            return match name {
                "locales" => list(vec![json!({ "code": "fr", "name": "French", "default": false }), json!({ "code": "en-US", "name": "English", "default": true })]),
                "content_types" => list(types().as_array().unwrap().clone()),
                "assets" => list(v["assets"].as_array().unwrap().iter().filter(its).cloned().collect()),
                "entries" | "public/entries" => {
                    let kind = param(rest, "content_type");
                    let public = name != "entries";
                    list(v["entries"].as_array().unwrap().iter().filter(its).filter(|e| (kind.is_empty() || e["sys"]["contentType"]["sys"]["id"] == kind) && (!public || e["sys"]["publishedVersion"].is_number())).map(|e| clean(e, public)).collect())
                }
                _ => match v["assets"].as_array().unwrap().iter().find(|a| name == format!("assets/{}", t(&a["sys"]["id"]))) {
                    Some(a) => ok(a.clone()),
                    None => no(404, json!({ "message": "gone" })),
                },
            };
        }
        if v["reads"] == true {
            return no(403, json!({ "message": "Forbidden", "details": { "reasons": "" } }));
        }
        let broken = v["cut"] == json!(format!("{verb} {name}"));
        if verb == "POST" {
            let kind = head.lines().find_map(|l| l.strip_prefix("x-contentful-content-type: ")).unwrap().to_string();
            let mut e = entry("new1", &kind, body["fields"].clone());
            (e["sys"]["version"], e["sys"]["publishedVersion"], e["public"]) = (json!(1), Json::Null, Json::Null);
            v["entries"].as_array_mut().unwrap().push(e.clone());
            return ok(e);
        }
        let mut parts = name.split('/');
        let (kind, id, then) = (parts.next().unwrap(), parts.next().unwrap(), parts.next());
        if kind == "assets" && then.is_none() {
            assert_eq!(body["fields"]["file"]["en-US"]["uploadFrom"], link("up1", "Upload"));
            v["assets"].as_array_mut().unwrap().push(json!({ "sys": { "id": id, "version": 1 }, "fields": body["fields"] }));
            return ok(json!({ "sys": { "version": 1 } }));
        }
        let all = v[kind].as_array_mut().unwrap();
        let Some(i) = all.iter().position(|e| e["sys"]["id"] == id) else { return no(404, json!({ "message": "gone" })) };
        let e = &mut all[i];
        let now = e["sys"]["version"].as_u64().unwrap();
        if verb == "PUT" && version != Some(now) {
            return no(409, json!({ "message": "", "sys": { "id": "VersionMismatch" } }));
        }
        match (verb, then) {
            ("PUT", Some("files")) => {
                (e["fields"]["file"]["en-US"], e["sys"]["version"]) = (json!({ "url": format!("//images.ctfassets.net/sp/{id}/x/new.png") }), json!(2));
                return (204, vec![], String::new());
            }
            ("PUT", None) => (e["fields"], e["metadata"], e["sys"]["version"]) = (body["fields"].clone(), body["metadata"].clone(), json!(now + 1)),
            ("PUT", Some("published")) => {
                if kind == "entries" && e["sys"]["contentType"]["sys"]["id"] == "post" && e["fields"]["body"].is_null() {
                    return no(422, json!({ "message": "Validation error", "details": { "errors": [{ "name": "required", "path": ["fields", "body"], "details": "The property \"body\" is required here" }] } }));
                }
                (e["public"], e["sys"]["publishedVersion"], e["sys"]["version"]) = (e["fields"].clone(), json!(now), json!(now + 1))
            }
            ("DELETE", Some("published")) => (e["public"], e["sys"]["publishedVersion"], e["sys"]["version"]) = (Json::Null, Json::Null, json!(now + 1)),
            ("DELETE", None) => {
                all.remove(i);
                return (204, vec![], String::new());
            }
            x => panic!("{x:?}"),
        }
        let said = ok(clean(e, false));
        if broken {
            v["cut"] = json!(false);
            return (200, vec![], "{".into());
        }
        said
    }
    pub fn open(name: &str) -> (Headless, Shared) {
        let state = state();
        let mine = state.clone();
        let own = Arc::new(Mutex::new(String::new()));
        let at = own.clone();
        let (home, _) = server(move |line, body, head| answer(&mine, &at.lock().unwrap(), line, body, head));
        *own.lock().unwrap() = home.clone();
        let tool = Tool::Contentful { space: "sp".into(), environment: String::new(), token: "token".into(), europe: false };
        (Headless::at(&Net::new(), tool, Some(&home), Some(&home), Some(book(name))).unwrap(), state)
    }
}

#[test]
fn a_page_with_contentful_is_read_changed_and_put_back() {
    use contentful::*;
    let (mut h, state) = open("cf-change");
    let site = h.site().unwrap();
    assert_eq!((site.name.as_str(), site.lists.len(), site.lists[0].name.as_str(), site.lists[0].count), ("Shoes", 2, "Person", 2));
    let first = state.lock().unwrap()["entries"].clone();
    let p = h.open(Some(POST)).unwrap();
    assert!(p.address.ends_with("/blog/good-shoes"));
    assert_eq!(*value(&p, POST, "body/en-US"), Value::Rich("<p>Made by hand.</p>".into()));
    assert_eq!(*value(&p, POST, "at/en-US"), Value::Moment("2026-12-31 18:30:00".into()));
    assert!(matches!(value(&p, POST, "cover/en-US"), Value::Picture(Some(p)) if p.alt == "A shoe" && p.address == "https://images.ctfassets.net/sp/pic1/ab/shoe.png"));
    let of = |f: &str| p.parts[POST].fields.iter().find(|x| x.id == format!("{f}/en-US")).unwrap();
    assert_eq!((of("sections").lost, of("sections").from.as_slice(), of("extra").fixed, of("secret").fixed, of("title").needed), (1, &["person".to_string()][..], true, true, true));
    // The title is also in the way there: it is written where it is a title.
    let html = p.html.as_deref().unwrap();
    assert!(html.contains(&format!("<h1 data-kalka-field=\"{POST}#title/en-US\">")) && html.contains(&format!("<img data-kalka-field=\"{POST}#cover/en-US\"")), "{html}");
    assert!(html.contains(&format!("<li data-kalka-from=\"{POST}@sections/en-US/[{ANNA}]\"><b data-kalka-field=\"{ANNA}#name/en-US\">Anna</b><i data-kalka-field=\"{ANNA}#job/en-US\">")), "{html}");
    // On one page, two contents change.
    let f = |f: &str| field(POST, &format!("{f}/en-US"));
    let who = |k: &str| piece(POST, &format!("sections/en-US/[{k}]"));
    let edits = [
        say(f("title"), "Better shoes"),
        say(f("body"), "<p>Made <b>well</b>.</p>"),
        say(f("price"), "30"),
        Edit { on: f("cover"), what: What::Picture { picture: Picture::New { name: "new.png".into(), bytes: PNG.into() }, alt: Some("New".into()) } },
        Edit { on: f("tags"), what: What::Value(Value::Several(vec!["old".into(), "new".into()], vec![])) },
        Edit { on: who("bob1"), what: What::Move { near: who(ANNA), side: Side::Before } },
        say(field(ANNA, "job/en-US"), "Sews shoes"),
    ];
    let plan = h.plan(&p, &edits);
    assert!(plan.iter().all(Result::is_ok), "{plan:?}");
    let sent = h.send(&p, &edits).unwrap();
    let ids: Vec<String> = sent.into_iter().map(|s| s.done.unwrap().unwrap().id).collect();
    assert_eq!((ids.len(), &state.lock().unwrap()["entries"]), (2, &first));
    for i in &ids {
        h.publish(i, false).unwrap();
    }
    let now = state.lock().unwrap()["entries"].clone();
    let post = &now[0]["public"];
    assert_eq!((&post["title"]["en-US"], &post["title"]["fr"], &post["price"]["en-US"], &post["tags"]["en-US"], &post["extra"]), (&json!("Better shoes"), &json!("De bonnes chaussures"), &json!(30), &json!(["old", "new"]), &json!({ "en-US": { "a": 1 } })));
    let order: Vec<&str> = post["sections"]["en-US"].as_array().unwrap().iter().map(|s| t(&s["sys"]["id"])).collect();
    assert_eq!((order, &now[1]["public"]["job"]["en-US"], &now[0]["metadata"]), (vec!["bob1", ANNA, "lost1"], &json!("Sews shoes"), &first[0]["metadata"]));
    for i in &ids {
        h.undo(i, false).unwrap();
    }
    let back = state.lock().unwrap()["entries"].clone();
    for n in 0..3 {
        assert_eq!((&back[n]["public"], &back[n]["fields"]), (&first[n]["public"], &first[n]["fields"]))
    }
}
#[test]
fn contentful_says_no_and_nothing_stays_half_done() {
    use contentful::*;
    let (mut h, state) = open("cf-no");
    let first = state.lock().unwrap()["entries"][0]["public"].clone();
    let p = h.open(Some(POST)).unwrap();
    let f = |f: &str| field(POST, &format!("{f}/en-US"));
    let bad = [say(f("title"), "A title that is far too long"), say(f("price"), "0"), say(f("title"), ""), say(f("secret"), "x"), Edit { on: piece(POST, &format!("sections/en-US/[{ANNA}]")), what: What::Copy }];
    assert!(h.plan(&p, &bad).iter().all(Result::is_err));
    // Its developers let nothing be italic here.
    refused(h.send(&p, &[say(f("body"), "<p>So <i>good</i></p>")]), "value");
    // It checks when it goes online: what was there comes back.
    let id = change(&mut h, &p, &[say(f("body"), "")]);
    refused(h.publish(&id, false), "value");
    let now = state.lock().unwrap()["entries"][0].clone();
    assert_eq!((&now["public"], &now["fields"]), (&first, &first));
    h.discard(&id).unwrap();
    // It was written, and the line broke before it went online: taken back, then finished.
    for finish in [false, true] {
        let p = h.open(Some(POST)).unwrap();
        let id = change(&mut h, &p, &[say(f("title"), "Mine")]);
        state.lock().unwrap()["cut"] = json!(format!("PUT entries/{POST}"));
        assert!(h.publish(&id, false).is_err());
        assert_eq!(state.lock().unwrap()["entries"][0]["public"], first);
        if finish { h.publish(&id, false).unwrap(); } else { h.discard(&id).unwrap() }
        let now = state.lock().unwrap()["entries"][0].clone();
        assert_eq!((&now["fields"], &now["fields"]["title"]["en-US"]), (&now["public"], &json!(if finish { "Mine" } else { "Good shoes" })));
        if finish { h.undo(&id, false).unwrap(); }
    }
    // Someone else has changes that are not online.
    let p = h.open(Some(POST)).unwrap();
    let id = change(&mut h, &p, &[say(f("title"), "Mine")]);
    {
        let mut v = state.lock().unwrap();
        let e = &mut v["entries"][0];
        (e["fields"]["price"]["en-US"], e["sys"]["version"]) = (json!(9), json!(e["sys"]["version"].as_u64().unwrap() + 1))
    }
    refused(h.publish(&id, false), "beside");
    state.lock().unwrap()["reads"] = json!(true);
    refused(h.publish(&id, true), "rights");
    let now = state.lock().unwrap()["entries"][0].clone();
    assert_eq!((&now["public"], &now["fields"]["price"]["en-US"]), (&first, &json!(9)));
}
#[test]
fn contentful_makes_hides_and_translates() {
    use contentful::*;
    let (mut h, state) = open("cf-make");
    h.site().unwrap();
    let c = h.create("person", "Eve").unwrap();
    h.publish(&c.id, false).unwrap();
    assert_eq!(state.lock().unwrap()["entries"][3]["public"]["name"]["en-US"], "Eve");
    h.undo(&c.id, false).unwrap();
    assert_eq!(state.lock().unwrap()["entries"][3]["sys"]["publishedVersion"], Json::Null);
    let i = h.item(POST).unwrap();
    let fr = i.translations[0].id.clone();
    let i = h.item(&fr).unwrap();
    let title = i.fields.iter().find(|f| f.id == "title/fr").unwrap();
    assert_eq!((&title.value, title.needed, &title.instead), (&Value::Text("De bonnes chaussures".into()), false, &None));
    let mut p = Page::default();
    h.add(&mut p, &fr).unwrap();
    let id = change(&mut h, &p, &[say(field(&fr, "title/fr"), "")]);
    h.publish(&id, false).unwrap();
    assert_eq!(state.lock().unwrap()["entries"][0]["public"]["title"], json!({ "en-US": "Good shoes" }));
    assert_eq!(h.item(&fr).unwrap().fields.iter().find(|f| f.id == "title/fr").unwrap().instead, Some(Value::Text("Good shoes".into())));
    h.undo(&id, false).unwrap();
    assert_eq!(state.lock().unwrap()["entries"][0]["public"]["title"], json!({ "en-US": "Good shoes", "fr": "De bonnes chaussures" }));
}

mod sanity {
    use super::*;
    pub const POST: &str = "post-1";
    pub const ANNA: &str = "anna-1";
    fn state() -> Shared {
        let words = |k: &str, t: &str| json!({ "_type": "block", "_key": k, "style": "normal", "markDefs": [], "children": [{ "_type": "span", "_key": "s", "text": t, "marks": [] }] });
        let post = json!({ "_id": POST, "_type": "post", "_rev": "r1", "title": "Good shoes", "slug": { "_type": "slug", "current": "good-shoes" }, "body": [words("b1", "Made by hand.")],
            "cover": { "_type": "image", "alt": "A shoe", "asset": { "_type": "reference", "_ref": "image-ab12-20x10-png" }, "crop": { "top": 0.1 } }, "color": "red", "at": "2026-12-31T18:30:00.000Z", "author": { "_type": "reference", "_ref": ANNA },
            "sections": [{ "_type": "hero", "_key": "h1", "title": "Walk far", "own": 3 }, { "_type": "quote", "_key": "q1", "words": "So good" }], "unknown": { "a": 1 } });
        let anna = json!({ "_id": ANNA, "_type": "person", "_rev": "r1", "name": "Anna", "job": "Sews" });
        let eve = json!({ "_id": "drafts.eve-1", "_type": "person", "_rev": "r1", "name": "Eve" });
        Arc::new(Mutex::new(json!({ "n": 1, "docs": [post, anna, eve] })))
    }
    fn schema() -> Json {
        let post = json!({ "name": "post", "type": "document", "title": "Article", "preview": { "select": { "title": "title" } }, "fields": [
            { "name": "title", "type": "string", "validation": [{ "level": "error", "rules": [{ "flag": "presence", "constraint": "required" }, { "flag": "max", "constraint": 20 }] }] },
            { "name": "slug", "type": "slug" },
            { "name": "body", "type": "array", "of": [{ "type": "block", "styles": [{ "value": "normal" }], "lists": [], "marks": { "decorators": [{ "value": "strong" }] } }] },
            { "name": "cover", "type": "image" },
            { "name": "color", "type": "string", "options": { "list": [{ "title": "Red", "value": "red" }, { "title": "Blue", "value": "blue" }] } },
            { "name": "at", "type": "datetime" },
            { "name": "author", "type": "reference", "to": [{ "type": "person" }] },
            { "name": "sections", "type": "array", "of": [{ "type": "hero" }, { "type": "object", "name": "quote", "title": "Quote", "fields": [{ "name": "words", "type": "text" }] }] }
        ] });
        let hero = json!({ "name": "hero", "type": "object", "title": "Big title", "fields": [{ "name": "title", "type": "string" }] });
        json!([{ "_id": "_.schemas.default", "workspace": { "name": "default" }, "schema": json!([post, hero]).to_string() }])
    }
    fn html(v: &Json) -> String {
        let of = |id: &str| v["docs"].as_array().unwrap().iter().find(|d| d["_id"] == id).cloned().unwrap_or_default();
        let p = of(POST);
        let parts: String = p["sections"].as_array().unwrap().iter().map(|s| format!("<section><h2>{}{}</h2></section>", t(&s["title"]), t(&s["words"]))).collect();
        format!("<h1>{}</h1><img src=\"https://cdn.sanity.io/images/pr/production/ab12-20x10.png?w=200\"><div><p>{}</p></div>{parts}<footer><b>{}</b></footer>", t(&p["title"]), t(&p["body"][0]["children"][0]["text"]), t(&of(ANNA)["name"]))
    }
    /// What the questions Kalka asks have for answers, without the language they are in.
    fn query(v: &Json, q: &str, with: &Json, perspective: &str) -> Json {
        let all: Vec<Json> = v["docs"].as_array().unwrap().clone();
        let id = |d: &Json| t(&d["_id"]).to_string();
        let will: Vec<Json> = all.iter().filter(|d| id(d).starts_with("drafts.") || !all.iter().any(|o| id(o) == format!("drafts.{}", id(d)))).cloned().collect();
        let of = if perspective == "raw" { &all } else { &will };
        let kinds = |d: &Json, n: &str| d["_type"] == n;
        if q.starts_with("array::unique") {
            return json!(all.iter().map(|d| t(&d["_type"])).collect::<std::collections::BTreeSet<_>>());
        }
        if q.starts_with("*[_id in $ids]") {
            let its = of.iter().filter(|d| with["ids"].as_array().unwrap().contains(&d["_id"]));
            return if q.ends_with("._id") { its.map(|d| d["_id"].clone()).collect() } else { its.cloned().collect() };
        }
        if q.starts_with("{\"all\"") {
            let words = t(&with["words"]).trim_end_matches('*').to_lowercase();
            let title = |d: &Json| [&d["title"], &d["name"]].iter().find(|t| t.is_string()).map(|x| t(x).to_string()).unwrap_or_default();
            let its: Vec<Json> = of.iter().filter(|d| d["_type"] == with["type"] && title(d).to_lowercase().contains(&words)).map(|d| json!({ "_id": d["_id"], "_type": d["_type"], "said": title(d), "image": d["cover"], "slug": d["slug"]["current"] })).collect();
            return json!({ "all": its.len(), "some": its });
        }
        ["post", "person"].iter().filter(|n| q.contains(&format!("\"{n}\":"))).map(|n| {
            let its: Vec<&Json> = of.iter().filter(|d| kinds(d, n)).collect();
            (n.to_string(), if q.contains("count(") { json!(its.len()) } else { json!(its) })
        }).collect()
    }
    fn mutate(v: &mut Json, all: &Json, dry: bool) -> Said {
        let mut docs = v["docs"].as_array().unwrap().clone();
        let n = v["n"].as_u64().unwrap() + 1;
        let clash = |why: &str| no(409, json!({ "error": { "type": "mutationError", "description": why } }));
        for m in all["mutations"].as_array().unwrap() {
            if let Some(d) = m.get("create") {
                if docs.iter().any(|o| o["_id"] == d["_id"]) {
                    return clash("Document already exists");
                }
                let mut d = d.clone();
                d["_rev"] = json!(format!("r{n}"));
                docs.push(d)
            } else if let Some(p) = m.get("patch") {
                let Some(d) = docs.iter_mut().find(|d| d["_id"] == p["id"]) else { return clash("The document was not found") };
                if d["_rev"] != p["ifRevisionID"] && d["_rev"] != format!("r{n}") {
                    return clash("Document revision does not match");
                }
                for (f, x) in p["set"].as_object().into_iter().flatten() {
                    d[f] = x.clone()
                }
                for f in p["unset"].as_array().into_iter().flatten() {
                    d.as_object_mut().unwrap().shift_remove(t(f));
                }
                d["_rev"] = json!(format!("r{n}"))
            } else {
                let id = &m["delete"]["id"];
                docs.retain(|d| d["_id"] != *id);
                if docs.iter().any(|d| d["author"]["_ref"] == *id) {
                    return clash("Document cannot be deleted as there are references to it");
                }
            }
        }
        if !dry {
            (v["docs"], v["n"]) = (json!(docs), json!(n))
        }
        ok(json!({ "transactionId": "x", "results": [] }))
    }
    fn answer(state: &Shared, at: &str, line: &str, body: &Json, head: &str) -> Said {
        let mut v = state.lock().unwrap();
        match line {
            "GET /robots.txt" => return no(404, Json::Null),
            "GET /sitemap.xml" => return (200, vec![], format!("<urlset><url><loc>{at}/good-shoes/</loc></url></urlset>")),
            "GET /good-shoes/" => return page(&html(&v)),
            "GET /sitemap-index.xml" | "GET /sitemap_index.xml" => return no(404, Json::Null),
            _ => {}
        }
        if !head.contains("authorization: bearer token\r\n") {
            return no(401, json!({ "message": "Unauthorized - Session not found" }));
        }
        let (_, path) = line.split_once(' ').unwrap();
        if path.contains("/schemas") {
            return if v["bare"] == true { no(403, json!({ "message": "no" })) } else { ok(schema()) };
        }
        if path.contains("/data/query/production") {
            return ok(json!({ "result": query(&v, t(&body["query"]), &body["params"], param(path, "perspective")) }));
        }
        if path.contains("/assets/images/") {
            assert!(head.contains("content-type: image/png"));
            return ok(json!({ "document": { "_id": "image-ff-4x4-png", "url": "https://cdn.sanity.io/images/pr/production/ff-4x4.png" } }));
        }
        assert!(path.contains("/data/mutate/production"), "{line}");
        if v["reads"] == true {
            return no(403, json!({ "error": { "description": "Insufficient permissions; permission \"create\" required" } }));
        }
        let said = mutate(&mut v, body, path.contains("dryRun=true"));
        if v["cut"] == true && !path.contains("dryRun") {
            v["cut"] = json!(false);
            return (200, vec![], "{".into());
        }
        said
    }
    pub fn open(name: &str) -> (Headless, Shared) {
        let state = state();
        let mine = state.clone();
        let own = Arc::new(Mutex::new(String::new()));
        let at = own.clone();
        let (home, _) = server(move |line, body, head| answer(&mine, &at.lock().unwrap(), line, body, head));
        *own.lock().unwrap() = home.clone();
        let tool = Tool::Sanity { project: "pr".into(), dataset: "production".into(), token: "token".into() };
        (Headless::at(&Net::new(), tool, Some(&home), Some(&home), Some(book(name))).unwrap(), state)
    }
    /// A document without what each writing changes.
    pub fn doc(state: &Shared, id: &str) -> Json {
        let mut d = state.lock().unwrap()["docs"].as_array().unwrap().iter().find(|d| d["_id"] == id).cloned().unwrap_or_default();
        if let Some(o) = d.as_object_mut() {
            o.shift_remove("_rev");
        }
        d
    }
}

#[test]
fn a_page_with_sanity_is_read_changed_and_put_back() {
    use sanity::*;
    let (mut h, state) = open("sa-change");
    let site = h.site().unwrap();
    let lists: Vec<(&str, &str, usize)> = site.lists.iter().map(|l| (l.id.as_str(), l.name.as_str(), l.count)).collect();
    assert_eq!((lists, site.may.write), (vec![("person", "Person", 2), ("post", "Article", 1)], true));
    let eve = h.list("person", "ev", 1).unwrap();
    assert_eq!((eve.items.len(), eve.items[0].id.as_str(), eve.items[0].draft), (1, "eve-1", true));
    let first = doc(&state, POST);
    let p = h.open(Some(POST)).unwrap();
    assert_eq!(*value(&p, POST, "body"), Value::Rich("<p>Made by hand.</p>".into()));
    assert_eq!(*value(&p, POST, "slug"), Value::Text("good-shoes".into()));
    let html = p.html.as_deref().unwrap();
    for mark in [format!("<h1 data-kalka-field=\"{POST}#title\">"), format!("<img data-kalka-field=\"{POST}#cover\""), format!("<section data-kalka-from=\"{POST}@sections/[h1]\"><h2 data-kalka-field=\"{POST}#sections/[h1]/title\">"), format!("<b data-kalka-field=\"{ANNA}#name\">")] {
        assert!(html.contains(&mark), "{mark} in {html}")
    }
    let f = |f: &str| field(POST, f);
    let part = |k: &str| piece(POST, &format!("sections/[{k}]"));
    let edits = [
        say(f("title"), "Better shoes"),
        say(f("body"), "<p>Made <b>well</b>.</p><p>And twice.</p>"),
        Edit { on: f("cover"), what: What::Picture { picture: Picture::New { name: "new.png".into(), bytes: PNG.into() }, alt: Some("New".into()) } },
        Edit { on: f("color"), what: What::Value(Value::Choice("blue".into(), vec![])) },
        Edit { on: f("author"), what: What::Value(Value::Items(vec![])) },
        say(f("sections/[h1]/title"), "Walk further"),
        Edit { on: part("h1"), what: What::Copy },
        Edit { on: part("q1"), what: What::Remove },
    ];
    let plan = h.plan(&p, &edits);
    assert!(plan.iter().all(Result::is_ok), "{plan:?}");
    let id = change(&mut h, &p, &edits);
    assert_eq!(doc(&state, POST), first);
    h.publish(&id, false).unwrap();
    let now = doc(&state, POST);
    let titles: Vec<&str> = now["sections"].as_array().unwrap().iter().map(|s| t(&s["title"])).collect();
    assert_eq!((&now["title"], &now["color"], now.get("author"), titles, &now["unknown"]), (&json!("Better shoes"), &json!("blue"), None, vec!["Walk further"; 2], &json!({ "a": 1 })));
    assert_ne!(now["sections"][0]["_key"], now["sections"][1]["_key"]);
    assert_eq!((&now["cover"]["asset"]["_ref"], now["cover"].get("crop"), &now["sections"][1]["own"]), (&json!("image-ff-4x4-png"), None, &json!(3)));
    assert_eq!((now["body"].as_array().unwrap().len(), &now["body"][0]["children"][1]["marks"]), (2, &json!(["strong"])));
    h.undo(&id, false).unwrap();
    assert_eq!(doc(&state, POST), first);
}
#[test]
fn a_draft_at_sanity_keeps_what_others_write_in_it() {
    use sanity::*;
    let (mut h, state) = open("sa-draft");
    let first = doc(&state, POST);
    {
        let mut v = state.lock().unwrap();
        let mut d = v["docs"][0].clone();
        (d["_id"], d["color"]) = (json!(format!("drafts.{POST}")), json!("blue"));
        v["docs"].as_array_mut().unwrap().push(d)
    }
    let draft = doc(&state, &format!("drafts.{POST}"));
    let p = h.open(Some(POST)).unwrap();
    let id = change(&mut h, &p, &[say(field(POST, "title"), "Mine")]);
    // Someone writes in the draft meanwhile; then on the same words.
    state.lock().unwrap()["docs"][3]["_rev"] = json!("theirs");
    h.publish(&id, false).unwrap();
    let (now, waits) = (doc(&state, POST), doc(&state, &format!("drafts.{POST}")));
    assert_eq!((&now["title"], &now["color"], &waits["title"], &waits["color"]), (&json!("Mine"), &json!("red"), &json!("Mine"), &json!("blue")));
    h.undo(&id, false).unwrap();
    assert_eq!((doc(&state, POST), doc(&state, &format!("drafts.{POST}"))), (first.clone(), draft));
    // The answer is lost: what was done is not done twice, and goes back.
    let p = h.open(Some(POST)).unwrap();
    let id = change(&mut h, &p, &[say(field(POST, "title"), "Mine"), Edit { on: piece(POST, "sections/[h1]"), what: What::Copy }]);
    state.lock().unwrap()["cut"] = json!(true);
    assert!(h.publish(&id, false).is_err());
    h.publish(&id, false).unwrap();
    assert_eq!(doc(&state, POST)["sections"].as_array().unwrap().len(), 3);
    h.undo(&id, false).unwrap();
    assert_eq!(doc(&state, POST), first);
}
#[test]
fn sanity_makes_hides_and_says_who_may_write() {
    use sanity::*;
    let (mut h, state) = open("sa-make");
    // Nobody deployed a schema: the documents say it.
    state.lock().unwrap()["bare"] = json!(true);
    assert_eq!(h.site().unwrap().lists.len(), 2);
    let p = h.open(Some(POST)).unwrap();
    assert_eq!(*value(&p, POST, "sections/[h1]/title"), Value::Text("Walk far".into()));
    let c = h.create("post", "New Shoes").unwrap();
    h.publish(&c.id, false).unwrap();
    let made = doc(&state, &c.item);
    assert_eq!((&made["title"], &made["slug"]["current"]), (&json!("New Shoes"), &json!("new-shoes")));
    h.undo(&c.id, false).unwrap();
    assert_eq!((doc(&state, &c.item), &doc(&state, &format!("drafts.{}", c.item))["title"]), (Json::Null, &json!("New Shoes")));
    let p = h.open(Some(ANNA)).unwrap();
    let hide = Edit { on: field(ANNA, "visible"), what: What::Value(Value::Yes(false)) };
    let id = change(&mut h, &p, std::slice::from_ref(&hide));
    // A page names Anna.
    refused(h.publish(&id, false), "state");
    h.discard(&id).unwrap();
    let first = doc(&state, POST);
    let p = h.open(Some(POST)).unwrap();
    let id = change(&mut h, &p, &[Edit { on: field(POST, "visible"), ..hide }]);
    h.publish(&id, false).unwrap();
    assert_eq!(doc(&state, POST), Json::Null);
    h.undo(&id, false).unwrap();
    assert_eq!(doc(&state, POST), first);
    state.lock().unwrap()["reads"] = json!(true);
    assert!(!h.site().unwrap().may.write);
}

#[test]
fn serves_the_screens_of_the_app() {
    common::stays(|| (storyblok::open("s"), contentful::open("s"), sanity::open("s")))
}
