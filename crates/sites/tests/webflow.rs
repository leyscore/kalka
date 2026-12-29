// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The contents of a site at Webflow, changed, published and put back, with a server that answers word for word as
//! the real one did for a trial site: what it takes, the instants it keeps, the pictures it copies, its refusals.
mod common;

use common::{ok, server};
use kalka_net::Net;
use kalka_sites::model::*;
use kalka_sites::webflow::{Webflow, sites};
use kalka_sites::{Mcp, Trouble};
use serde_json::{Map, Value as Json, json};
use std::sync::{Arc, Mutex};

const SITE: &str = "site1";
const EN: &str = "loc-en";
const FR: &str = "loc-fr";

#[derive(Clone, Copy, PartialEq)]
enum Fail {
    /// The connection ends before it is done, or once it is and nobody hears of it.
    Before,
    After,
    Rights,
    Often,
    /// Someone else writes just after.
    Else,
}
#[derive(Default)]
struct State {
    clock: u32,
    items: Vec<(String, Json)>,
    fails: Vec<(&'static str, Fail)>,
    published: bool,
    several: bool,
    shop: bool,
    made: u32,
    /// The actions that change something, in their order.
    done: Vec<String>,
}
impl State {
    fn now(&mut self) -> String {
        self.clock += 1;
        format!("2026-12-26T{:02}:{:02}:{:02}.000Z", self.clock / 3600, self.clock / 60 % 60, self.clock % 60)
    }
    fn at(&mut self, id: &str, locale: Option<&str>) -> Option<&mut Json> {
        let l = locale.unwrap_or(EN);
        self.items.iter_mut().map(|i| &mut i.1).find(|i| i["id"] == *id && i["cmsLocaleId"] == *l)
    }
}
fn fields() -> Json {
    let f = |slug: &str, name: &str, kind: &str, rules: Json| json!({ "id": format!("f-{slug}"), "isEditable": true, "isRequired": matches!(slug, "name" | "slug"), "type": kind, "slug": slug, "displayName": name, "validations": rules });
    json!([
        f("summary", "Summary", "PlainText", Json::Null),
        f("body", "Body", "RichText", Json::Null),
        f("cover", "Cover", "Image", Json::Null),
        f("minutes", "Minutes", "Number", json!({ "format": "integer", "precision": 1, "allowNegative": true })),
        f("day", "Day", "DateTime", json!({ "format": "date-time" })),
        f("featured", "Featured", "Switch", Json::Null),
        f("topic", "Topic", "Option", json!({ "options": [{ "name": "Design", "id": "o1" }, { "name": "Code", "id": "o2" }] })),
        f("author", "Author", "Reference", json!({ "collectionId": "authors" })),
        f("reviewers", "Reviewers", "MultiReference", json!({ "collectionId": "authors" })),
        f("paper", "Paper", "File", Json::Null),
        f("name", "Name", "PlainText", json!({ "maxLength": 256 })),
        f("slug", "Slug", "PlainText", json!({ "maxLength": 256, "pattern": {} })),
    ])
}
fn item(id: &str, locale: &str, fields: Json, published: Option<&str>, updated: &str) -> Json {
    let mut all: Map<String, Json> = ["summary", "body", "cover", "minutes", "day", "topic", "author", "reviewers", "paper"].map(|n| (n.to_string(), Json::Null)).into_iter().collect();
    all.insert("featured".into(), json!(false));
    all.extend(fields.as_object().unwrap().clone());
    json!({ "id": id, "cmsLocaleId": locale, "lastPublished": published, "lastUpdated": updated, "createdOn": updated, "isArchived": false, "isDraft": published.is_none(), "fieldData": all })
}
fn takes() -> Json {
    let one = |name: &str, props: &[&str], request: &[&str]| {
        let mut p: Map<String, Json> = props.iter().map(|n| (n.to_string(), json!({}))).collect();
        if !request.is_empty() {
            p.insert("request".into(), json!({ "type": "object", "additionalProperties": false, "properties": request.iter().map(|n| (n.to_string(), json!({}))).collect::<Map<_, _>>() }));
        }
        json!({ "additionalProperties": false, "properties": { "label": {}, name: { "type": "object", "additionalProperties": false, "properties": p } }, "required": ["label", name] })
    };
    let tool = |name: &str, actions: Vec<Json>| json!({ "name": name, "description": "", "inputSchema": { "type": "object", "required": ["actions", "session_id", "agent_id", "context"], "properties": { "actions": { "type": "array", "items": { "anyOf": actions } }, "session_id": {}, "agent_id": {}, "context": {} } } });
    json!({ "tools": [
        tool("data_sites_read_tool", vec![one("list_sites", &["limit", "offset", "detail"], &[]), one("get_site", &["site_id"], &[])]),
        tool("data_cms_tool", vec![
            one("get_collection_list", &["siteId"], &[]),
            one("get_collection_details", &["collection_id"], &[]),
            one("list_collection_items", &["collection_id"], &["limit", "offset", "cmsLocaleId", "allCmsLocales", "filter", "sort"]),
            one("create_collection_items", &["collection_id"], &["items", "fieldData", "isDraft", "isArchived"]),
            one("update_collection_items", &["collection_id"], &["items"]),
            one("delete_collection_items", &["collection_id"], &["items"]),
            one("publish_collection_items", &["collection_id"], &["items", "itemIds"]),
        ]),
        tool("data_publish_tool", vec![one("publish_collection_items", &["collection_id"], &["items", "itemIds"]), one("unpublish_collection_items", &["collection_id"], &["items"])]),
        tool("data_assets_tool", vec![one("create_asset", &["site_id", "file_name", "file_hash"], &[])]),
    ] })
}
type Answered = Result<Json, (u16, &'static str, Json)>;
fn wrong(param: &str, why: &str) -> (u16, &'static str, Json) {
    (400, "Validation Error", json!([{ "param": param, "description": why }]))
}
const GONE: (u16, &str, Json) = (404, "Requested resource not found", Json::Null);
/// A picture that comes to a list is copied: the copy has another number and another address.
fn copied(v: &Json) -> Json {
    match v["url"].as_str() {
        Some(u) if !u.starts_with("https://cdn/") => json!({ "fileId": "copy", "url": format!("https://cdn/copy_{}", u.rsplit('/').next().unwrap()), "alt": v["alt"] }),
        _ => v.clone(),
    }
}
fn acts(st: &mut State, at: &str, action: &str, a: &Json) -> Answered {
    let q = &a["request"];
    let list = a["collection_id"].as_str().unwrap_or_default().to_string();
    if action.contains("collection_items") && !action.starts_with("list") {
        st.done.push(action.into())
    }
    let ids: Vec<(String, Option<String>)> = q["items"].as_array().into_iter().flatten().map(|i| (i["id"].as_str().unwrap_or_default().into(), i["cmsLocaleId"].as_str().or(i["cmsLocaleIds"][0].as_str()).map(Into::into))).collect();
    Ok(match action {
        "list_sites" => json!({ "sites": [{ "id": SITE, "displayName": "Trial", "shortName": "trial" }], "pagination": { "total": 1 } }),
        "get_site" => {
            let second = if st.several { json!([{ "id": "x2", "cmsLocaleId": FR, "enabled": true, "displayName": "French", "subdirectory": "fr", "tag": "fr" }]) } else { json!([]) };
            json!({ "id": SITE, "displayName": "Trial", "shortName": "trial", "timeZone": "Europe/Moscow", "lastPublished": st.published.then_some("2026-12-26T00:00:00.000Z"), "customDomains": [], "locales": { "primary": { "id": "x1", "cmsLocaleId": EN, "enabled": st.several, "displayName": "English", "subdirectory": "" }, "secondary": second } })
        }
        "get_collection_list" if st.shop => json!({ "collections": [{ "id": "prods", "displayName": "Products", "slug": "product" }, { "id": "skus", "displayName": "SKUs", "slug": "sku" }] }),
        "get_collection_details" if st.shop => {
            let mut f = fields().as_array().unwrap()[10..].to_vec();
            for (slug, kind) in if list == "prods" { [("sku-properties", "Set"), ("default-sku", "Reference")] } else { [("sku-values", "Set"), ("price", "Price")] } {
                f.push(json!({ "id": slug, "slug": slug, "displayName": slug, "type": kind, "isEditable": true, "isRequired": false, "validations": null }))
            }
            json!({ "id": list, "slug": if list == "prods" { "product" } else { "sku" }, "fields": f })
        }
        "get_collection_list" => json!({ "collections": [{ "id": "articles", "displayName": "Articles", "singularName": "Article", "slug": "articles" }, { "id": "authors", "displayName": "Authors", "singularName": "Author", "slug": "authors" }] }),
        "get_collection_details" if list == "articles" => json!({ "id": "articles", "displayName": "Articles", "slug": "articles", "fields": fields() }),
        "get_collection_details" => json!({ "id": "authors", "displayName": "Authors", "slug": "authors", "fields": fields().as_array().unwrap()[10..] }),
        "list_collection_items" => {
            let one = |v: &Json, i: &Json| v["eq"].as_str().is_none_or(|e| *i == *e) && v["in"].as_array().is_none_or(|a| a.contains(i)) && v["contains"].as_str().is_none_or(|c| i.as_str().unwrap().to_lowercase().contains(&c.to_lowercase()));
            let locale = q["cmsLocaleId"].as_str().unwrap_or(EN);
            let all: Vec<Json> = st.items.iter().filter(|(l, _)| *l == list).map(|i| &i.1).filter(|i| (q["allCmsLocales"] == true || i["cmsLocaleId"] == *locale) && one(&q["filter"]["id"], &i["id"]) && one(&q["filter"]["name"], &i["fieldData"]["name"]) && one(&q["filter"]["product"], &i["fieldData"]["product"])).cloned().collect();
            let (limit, offset) = (q["limit"].as_u64().unwrap_or(100) as usize, q["offset"].as_u64().unwrap_or(0) as usize);
            assert!(limit <= 100);
            json!({ "items": all.iter().skip(offset).take(limit).collect::<Vec<_>>(), "pagination": { "limit": limit, "offset": offset, "total": all.len() } })
        }
        "create_collection_items" => {
            let now = st.now();
            st.made += 1;
            let mut f = q["items"][0]["fieldData"].clone();
            if st.items.iter().any(|(l, i)| *l == list && i["fieldData"]["slug"] == f["slug"]) {
                f["slug"] = json!(format!("{}-9a1cf", f["slug"].as_str().unwrap()))
            }
            let i = item(&format!("new{}", st.made), EN, f, None, &now);
            st.items.push((list, i.clone()));
            json!({ "items": [i] })
        }
        "update_collection_items" => {
            let (id, l) = &ids[0];
            let one = &q["items"][0];
            for (n, v) in one["fieldData"].as_object().unwrap() {
                if !fields().as_array().unwrap().iter().any(|f| f["slug"] == *n) {
                    return Err(wrong(n, "Field not described in schema: undefined"));
                }
                if n == "slug" && st.items.iter().any(|(o, i)| *o == list && i["id"] != *id && i["fieldData"]["slug"] == *v) {
                    return Err(wrong(n, "Unique value is already in database: 'taken'"));
                }
            }
            let now = st.now();
            let i = st.at(id, l.as_deref()).ok_or(GONE)?;
            for (n, v) in one["fieldData"].as_object().unwrap() {
                i["fieldData"][n] = match v {
                    Json::String(s) if s.is_empty() => Json::Null,
                    v if n == "cover" => copied(v),
                    v => v.clone(),
                }
            }
            if one["isDraft"].is_boolean() {
                i["isDraft"] = one["isDraft"].clone()
            }
            i["lastUpdated"] = json!(now);
            json!({ "items": [i.clone()] })
        }
        "delete_collection_items" => {
            let n = st.items.len();
            st.items.retain(|i| i.1["id"] != *ids[0].0);
            if st.items.len() == n {
                return Err(GONE);
            }
            json!({ "type": "text" })
        }
        "publish_collection_items" => {
            if !st.published {
                return Err((409, "Conflict: Conflict with server data: The site is not published.", json!([])));
            }
            let now = st.now();
            let (id, l) = &ids[0];
            let i = st.at(id, l.as_deref()).ok_or(GONE)?;
            (i["lastPublished"], i["lastUpdated"], i["isDraft"]) = (json!(now), json!(now), json!(false));
            // What visitors see from now on.
            i["online"] = i["fieldData"].clone();
            json!({ "publishedItemIds": [id], "errors": [] })
        }
        "unpublish_collection_items" => {
            let now = st.now();
            let (id, l) = &ids[0];
            let i = st.at(id, l.as_deref()).ok_or(GONE)?;
            (i["lastPublished"], i["lastUpdated"], i["isDraft"], i["online"]) = (Json::Null, json!(now), json!(true), Json::Null);
            json!({ "type": "text" })
        }
        "create_asset" => {
            assert_eq!(a["file_hash"].as_str().unwrap().len(), 32);
            json!({ "id": "asset1", "contentType": "image/png", "hostedUrl": format!("https://s3/asset1_{}", a["file_name"].as_str().unwrap()), "uploadUrl": format!("{at}/bucket"), "uploadDetails": { "acl": "public-read", "key": "k", "policy": "p" } })
        }
        a => panic!("{a}"),
    })
}
type Shared = Arc<Mutex<State>>;
fn site() -> (Shared, String, Arc<Mutex<Vec<String>>>) {
    let on = Some("2026-12-26T00:00:00.000Z");
    let old = "2026-12-25T00:00:00.000Z";
    let mut items: Vec<(String, Json)> = vec![
        ("authors".into(), item("a1", EN, json!({ "name": "Ada", "slug": "ada" }), on, old)),
        ("authors".into(), item("a2", EN, json!({ "name": "Noé", "slug": "noe" }), on, old)),
        ("articles".into(), item("p1", EN, json!({ "name": "First", "slug": "first", "summary": "Short", "minutes": 7, "day": "2026-07-01T16:30:00.000Z", "topic": "o1", "author": "a1", "reviewers": ["a2", "a1"], "body": "<p>One</p><wf-component data-x></wf-component>", "cover": { "fileId": "c1", "url": "https://cdn/c1_a.png", "alt": "A" } }), on, old)),
        ("articles".into(), item("p2", EN, json!({ "name": "Draft", "slug": "draft" }), None, old)),
    ];
    for i in &mut items {
        i.1["online"] = if i.1["lastPublished"].is_string() { i.1["fieldData"].clone() } else { Json::Null }
    }
    let state = Arc::new(Mutex::new(State { items, published: true, ..State::default() }));
    let st = state.clone();
    let own: Arc<Mutex<String>> = Default::default();
    let (me, thread) = (own.clone(), format!("ses_{}", "a1".repeat(13) + "b"));
    let (at, asked) = server(move |line, q, _| {
        if line.contains("/bucket") {
            return (201, vec![], String::new());
        }
        let answer = |v: Json| ok(json!({ "jsonrpc": "2.0", "id": q["id"], "result": v }));
        match q["method"].as_str().unwrap() {
            "initialize" => answer(json!({ "protocolVersion": "2025-06-18", "capabilities": {} })),
            "notifications/initialized" => (202, vec![], String::new()),
            "tools/list" => answer(takes()),
            _ => {
                let with = &q["params"]["arguments"];
                let mut st = st.lock().unwrap();
                let mut texts = vec![];
                if with["session_id"] == "start" {
                    texts.push(format!("[session_id issued — see the guide]\nsession_id: {thread}\nSend it again."))
                } else {
                    assert_eq!(with["session_id"], *thread)
                }
                assert!(with["agent_id"].is_string() && with["context"].as_str().unwrap().split(' ').count() >= 15);
                let at = me.lock().unwrap().clone();
                for one in with["actions"].as_array().unwrap() {
                    let label = one["label"].as_str().unwrap();
                    let (action, a) = one.as_object().unwrap().iter().find(|(n, _)| *n != "label").unwrap();
                    let schema = takes();
                    let known = schema["tools"].as_array().unwrap().iter().filter(|t| t["name"] == q["params"]["name"]).flat_map(|t| t["inputSchema"]["properties"]["actions"]["items"]["anyOf"].as_array().unwrap()).find_map(|k| k["properties"].get(action)).unwrap_or_else(|| panic!("{action}")).clone();
                    // It takes nothing it does not know.
                    assert!(a.as_object().unwrap().keys().all(|k| known["properties"][k].is_object()) && a["request"].as_object().into_iter().flatten().all(|(k, _)| known["properties"]["request"]["properties"][k].is_object()), "{one}");
                    let fail = st.fails.iter().position(|f| f.0 == action).map(|i| st.fails.remove(i).1);
                    let r = match fail {
                        Some(Fail::Before) => return (502, vec![], String::new()),
                        Some(Fail::Rights) => Err((403, "Missing scopes", json!([]))),
                        Some(Fail::Often) => Err((429, "Too Many Requests", json!([]))),
                        _ => acts(&mut st, &at, action, a),
                    };
                    match fail {
                        Some(Fail::After) => return (502, vec![], String::new()),
                        Some(Fail::Else) => {
                            let now = st.now();
                            let i = st.at("p1", None).unwrap();
                            (i["fieldData"]["minutes"], i["lastUpdated"]) = (json!(99), json!(now))
                        }
                        _ => {}
                    }
                    texts.push(match r {
                        Ok(v) => json!({ "label": label, "action": action, "result": v }).to_string(),
                        Err((n, m, d)) => json!({ "label": label, "action": action, "error": { "name": "WebflowApiError", "message": m, "status": n, "code": "x", "details": d } }).to_string(),
                    })
                }
                answer(json!({ "content": texts.iter().map(|t| json!({ "type": "text", "text": t })).collect::<Vec<_>>() }))
            }
        }
    });
    *own.lock().unwrap() = at.clone();
    (state, at, asked)
}
fn open(at: &str) -> Webflow {
    let mut m = Mcp::open(&Net::new(), &format!("{at}/mcp"), Some("t".into())).unwrap();
    assert_eq!(sites(&mut m).unwrap(), [(SITE.to_string(), "Trial".to_string())]);
    Webflow::new(m, SITE, None)
}
fn of(item: &str, field: &str, v: Value) -> Edit {
    Edit { on: Origin::Field { item: item.into(), field: field.into() }, what: What::Value(v) }
}
fn text(t: &str) -> Value {
    Value::Text(t.into())
}
fn field(p: &Page, item: &str, f: &str) -> Field {
    p.parts[item].fields.iter().find(|x| x.id == f).unwrap().clone()
}
/// Sends edits of one content, and says the number of the change.
fn send(w: &mut Webflow, item: &str, edits: &[Edit]) -> String {
    let p = w.open(Some(item)).unwrap();
    assert!(w.plan(&p, edits).iter().all(Result::is_ok), "{:?}", w.plan(&p, edits));
    let mut s = w.send(&p, edits).unwrap();
    s.remove(0).done.unwrap().unwrap().id
}
fn refused<T: std::fmt::Debug>(r: Result<T, Trouble>, why: &str) {
    assert!(matches!(&r, Err(Trouble::Refused(c, _)) if c == why), "{why}: {r:?}")
}
/// What a content holds and what visitors see of it, but its instants.
fn holds(st: &Shared, id: &str) -> Json {
    let mut st = st.lock().unwrap();
    let mut i = st.at(id, None).unwrap().clone();
    i["lastPublished"] = json!(i["lastPublished"].is_string());
    i.as_object_mut().unwrap().remove("lastUpdated");
    i
}
const P1: &str = "articles/p1";
const P2: &str = "articles/p2";

#[test]
fn a_site_is_read_with_its_lists_and_every_kind_of_field() {
    let (_, at, _) = site();
    let mut w = open(&at);
    let s = w.site().unwrap();
    assert_eq!((s.tool.as_str(), s.name.as_str(), s.address.as_str()), ("webflow", "Trial", "https://trial.webflow.io"));
    assert_eq!(s.lists.iter().map(|l| (l.name.as_str(), l.count, l.grows)).collect::<Vec<_>>(), [("Articles", 2, true), ("Authors", 2, true)]);
    assert!(s.may.write && s.may.publish && s.may.upload);
    let b = w.list("articles", "FIR", 1).unwrap();
    assert_eq!((b.pages, b.items.len(), b.items[0].title.as_str(), b.items[0].address.as_str(), b.items[0].picture.as_str(), b.items[0].draft), (1, 1, "First", "https://trial.webflow.io/articles/first", "https://cdn/c1_a.png", false));
    let i = w.item(P1).unwrap();
    assert_eq!(i.fields.iter().take(3).map(|f| f.id.as_str()).collect::<Vec<_>>(), ["name", "slug", "visible"]);
    let get = |n: &str| i.fields.iter().find(|f| f.id == n).unwrap().clone();
    // In the time of the site, which is three hours ahead of the one it is kept in.
    assert_eq!(get("day").value, Value::Moment("2026-07-01 19:30:00".into()));
    assert_eq!(get("reviewers").value, Value::Items(vec![("authors/a2".into(), "Noé".into()), ("authors/a1".into(), "Ada".into())]));
    assert_eq!(get("topic").value, Value::Choice("o1".into(), vec![("o1".into(), "Design".into()), ("o2".into(), "Code".into())]));
    assert!(get("paper").fixed && get("name").needed && get("author").from == ["authors"] && get("visible").value == Value::Yes(true));
    refused(w.item("articles/none"), "gone");
    refused(w.item("elsewhere/p1"), "gone");
}

#[test]
fn a_change_waits_is_published_and_put_back_to_the_very_same() {
    let (st, at, _) = site();
    let mut w = open(&at);
    let first = holds(&st, "p1");
    let png = include_bytes!("dot.png").to_vec();
    let edits = [
        of(P1, "name", text("Second")),
        of(P1, "summary", text("")),
        of(P1, "minutes", Value::Number(Some(12.0))),
        of(P1, "day", Value::Moment("2026-08-02 10:00:00".into())),
        of(P1, "topic", Value::Choice("o2".into(), vec![])),
        of(P1, "featured", Value::Yes(true)),
        of(P1, "author", Value::Items(vec![("authors/a2".into(), "Noé".into())])),
        of(P1, "reviewers", Value::Items(vec![])),
        Edit { on: Origin::Field { item: P1.into(), field: "cover".into() }, what: What::Picture { picture: Picture::New { name: "my dot.png".into(), bytes: png }, alt: Some("Dot".into()) } },
    ];
    let id = send(&mut w, P1, &edits);
    // Nobody sees it, neither visitors nor who works at Webflow.
    assert!(holds(&st, "p1") == first && st.lock().unwrap().done.is_empty());
    let b = w.list("articles", "", 1).unwrap();
    assert!(b.items[0].title == "Second" && b.items[0].waiting && !b.items[1].waiting);
    w.publish(&id, false).unwrap();
    let i = holds(&st, "p1");
    assert_eq!(i["online"], i["fieldData"]);
    assert_eq!((&i["online"]["name"], &i["online"]["summary"], &i["online"]["minutes"], &i["online"]["day"], &i["online"]["author"], &i["online"]["cover"]["alt"]), (&json!("Second"), &Json::Null, &json!(12), &json!("2026-08-02T07:00:00.000Z"), &json!("a2"), &json!("Dot")));
    // What was not changed is as it was.
    assert_eq!(i["online"]["body"], first["online"]["body"]);
    let p = w.open(Some(P1)).unwrap();
    assert!(matches!(field(&p, P1, "cover").value, Value::Picture(Some(p)) if p.address == "https://cdn/copy_asset1_my-dot.png"));
    assert!(w.changes(false).unwrap().is_empty() && w.changes(true).unwrap().len() == 1);
    w.undo(&id, false).unwrap();
    assert_eq!(holds(&st, "p1"), first);
    assert!(w.changes(true).unwrap().is_empty());
}

#[test]
fn what_cannot_be_is_said_before_anything_leaves() {
    let (st, at, _) = site();
    let mut w = open(&at);
    let p = w.open(Some(P1)).unwrap();
    let no = |e: Edit| w.plan(&p, &[e]).remove(0).unwrap_err();
    assert_eq!(no(of(P1, "minutes", Value::Number(Some(7.5)))), Cannot::Value);
    assert_eq!(no(of(P1, "slug", text("a b"))), Cannot::Value);
    assert_eq!(no(of(P1, "name", text(""))), Cannot::Value);
    assert_eq!(no(of(P1, "paper", Value::Other("x".into()))), Cannot::Given);
    assert_eq!(no(of(P1, "minutes", text("7"))), Cannot::Kind);
    // The component someone put among these words would be gone.
    assert_eq!(no(Edit { on: Origin::Field { item: P1.into(), field: "body".into() }, what: What::Words("<p>Two</p>".into()) }), Cannot::Value);
    assert_eq!(no(of(P2, "name", text("x"))), Cannot::Unknown);
    refused(w.send(&p, &[of(P1, "name", text("Fine")), of(P1, "slug", text("é"))]), "value");
    assert!(w.changes(false).unwrap().is_empty() && st.lock().unwrap().done.is_empty());
    refused(w.vary(P1, &[]), "type");
    refused(w.upload("a.png", &[0x89; 9], ""), "value");
}

#[test]
fn nobody_else_loses_or_publishes_anything() {
    let (st, at, _) = site();
    let mut w = open(&at);
    let id = send(&mut w, P1, &[of(P1, "name", text("Mine"))]);
    let theirs = |f: &str, v: Json| {
        let mut st = st.lock().unwrap();
        let now = st.now();
        let i = st.at("p1", None).unwrap();
        (i["fieldData"][f], i["lastUpdated"]) = (v, json!(now));
    };
    // Another field, changed there and not published: ours would take it online.
    theirs("summary", json!("Theirs"));
    let before = holds(&st, "p1");
    refused(w.publish(&id, false), "beside");
    assert!(holds(&st, "p1") == before && st.lock().unwrap().done.is_empty());
    // The same field: theirs is not written over.
    theirs("name", json!("Theirs"));
    refused(w.publish(&id, false), "conflict");
    assert_eq!(holds(&st, "p1")["fieldData"]["name"], "Theirs");
    // Unless the person says so.
    w.publish(&id, true).unwrap();
    assert_eq!((&holds(&st, "p1")["online"]["name"], &holds(&st, "p1")["online"]["summary"]), (&json!("Mine"), &json!("Theirs")));
    theirs("summary", json!("Again"));
    refused(w.undo(&id, false), "beside");
    // And one that comes while ours is written is not published either.
    let (st, at, _) = site();
    let mut w = open(&at);
    let id = send(&mut w, P1, &[of(P1, "name", text("Mine"))]);
    st.lock().unwrap().fails.push(("list_collection_items", Fail::Else));
    let r = w.publish(&id, false);
    refused(r, "beside");
    assert_eq!(holds(&st, "p1")["online"]["minutes"], 7);
    // Read before it is written: what the person saw is no longer there.
    let p = w.open(Some(P2)).unwrap();
    st.lock().unwrap().at("p2", None).unwrap()["fieldData"]["name"] = json!("Moved");
    let s = w.send(&p, &[of(P2, "name", text("X"))]).unwrap().remove(0);
    refused(s.done, "version");
}

#[test]
fn a_sending_that_was_cut_is_ended_by_the_next() {
    let whole = |st: &Shared| holds(st, "p1");
    let (clean, first) = {
        let (st, at, _) = site();
        let mut w = open(&at);
        let first = whole(&st);
        let id = send(&mut w, P1, &[of(P1, "name", text("Mine")), of(P1, "minutes", Value::Number(Some(3.0)))]);
        w.publish(&id, false).unwrap();
        (whole(&st), first)
    };
    for action in ["update_collection_items", "publish_collection_items"] {
        for how in [Fail::Before, Fail::After] {
            let (st, at, _) = site();
            let mut w = open(&at);
            let id = send(&mut w, P1, &[of(P1, "name", text("Mine")), of(P1, "minutes", Value::Number(Some(3.0)))]);
            st.lock().unwrap().fails.push((action, how));
            assert!(w.publish(&id, false).is_err());
            // Known as waiting still, and ended by asking again.
            assert_eq!(w.changes(false).unwrap().len(), 1);
            w.publish(&id, false).unwrap();
            assert_eq!(whole(&st), clean, "{action}");
            st.lock().unwrap().fails.push((action, how));
            assert!(w.undo(&id, false).is_err());
            w.undo(&id, false).unwrap();
            assert_eq!(whole(&st), first, "{action}");
            // Someone who worked there between the two is not taken for us.
            let id = send(&mut w, P1, &[of(P1, "name", text("Mine"))]);
            st.lock().unwrap().fails.push(("publish_collection_items", Fail::Before));
            assert!(w.publish(&id, false).is_err());
            {
                let mut s = st.lock().unwrap();
                let now = s.now();
                let i = s.at("p1", None).unwrap();
                (i["fieldData"]["summary"], i["lastUpdated"]) = (json!("Theirs"), json!(now));
            }
            refused(w.publish(&id, false), "beside");
            assert_eq!(whole(&st)["online"]["summary"], "Short");
        }
    }
}

#[test]
fn a_content_is_created_shown_hidden_and_forgotten() {
    let (st, at, _) = site();
    let mut w = open(&at);
    refused(w.create("articles", "  "), "value");
    let c = w.create("articles", "First").unwrap();
    assert_eq!(c.item, "articles/new1");
    assert!(st.lock().unwrap().at("new1", None).unwrap()["isDraft"] == true);
    w.discard(&c.id).unwrap();
    assert!(st.lock().unwrap().at("new1", None).is_none());
    let c = w.create("articles", "Été").unwrap();
    let id = send(&mut w, &c.item, &[of(&c.item, "summary", text("Sun"))]);
    assert_eq!(id, c.id);
    w.publish(&id, false).unwrap();
    let i = holds(&st, "new2");
    assert_eq!((&i["online"]["slug"], &i["online"]["summary"]), (&json!("ete"), &json!("Sun")));
    w.undo(&id, false).unwrap();
    assert!(holds(&st, "new2")["online"].is_null() && holds(&st, "new2")["isDraft"] == true);
    // One someone worked on since stays when it is given up.
    let c = w.create("articles", "Kept").unwrap();
    {
        let mut s = st.lock().unwrap();
        let now = s.now();
        s.at("new3", None).unwrap()["lastUpdated"] = json!(now);
    }
    w.discard(&c.id).unwrap();
    assert!(st.lock().unwrap().at("new3", None).is_some());
    // Hidden, then shown again.
    let first = holds(&st, "p1");
    let id = send(&mut w, P1, &[of(P1, "visible", Value::Yes(false))]);
    w.publish(&id, false).unwrap();
    assert!(holds(&st, "p1")["online"].is_null() && w.item(P1).unwrap().address.is_empty());
    w.undo(&id, false).unwrap();
    assert_eq!(holds(&st, "p1"), first);
    // A draft only changes: nobody asked to show it.
    let id = send(&mut w, P2, &[of(P2, "summary", text("S"))]);
    w.publish(&id, false).unwrap();
    assert!(holds(&st, "p2")["fieldData"]["summary"] == "S" && holds(&st, "p2")["online"].is_null());
    // One that was to go online with the site is so again.
    st.lock().unwrap().at("p2", None).unwrap()["isDraft"] = json!(false);
    let first = holds(&st, "p2");
    let id = send(&mut w, P2, &[of(P2, "visible", Value::Yes(true))]);
    w.publish(&id, false).unwrap();
    assert!(holds(&st, "p2")["online"].is_object());
    w.undo(&id, false).unwrap();
    assert_eq!(holds(&st, "p2"), first);
}

#[test]
fn what_webflow_refuses_leaves_all_as_it_was() {
    let (st, at, _) = site();
    let mut w = open(&at);
    let first = holds(&st, "p1");
    let id = send(&mut w, P1, &[of(P1, "slug", text("draft"))]);
    assert!(matches!(w.publish(&id, false), Err(Trouble::Refused(c, w)) if c == "value" && w.contains("slug: Unique value")));
    st.lock().unwrap().fails.push(("update_collection_items", Fail::Rights));
    refused(w.publish(&id, false), "rights");
    assert_eq!(holds(&st, "p1"), first);
    w.discard(&id).unwrap();
    // Asked too often, it waits and asks again.
    st.lock().unwrap().fails.push(("update_collection_items", Fail::Often));
    let id = send(&mut w, P1, &[of(P1, "minutes", Value::Number(None))]);
    w.publish(&id, false).unwrap();
    assert!(holds(&st, "p1")["online"]["minutes"].is_null());
    // A site that was never published shows nothing: nothing is written then.
    let (st, at, _) = site();
    st.lock().unwrap().published = false;
    let mut w = open(&at);
    let id = send(&mut w, P2, &[of(P2, "visible", Value::Yes(true)), of(P2, "summary", text("S"))]);
    refused(w.publish(&id, false), "state");
    assert!(st.lock().unwrap().done.is_empty());
    st.lock().unwrap().published = true;
    w.publish(&id, false).unwrap();
}

#[test]
fn each_language_is_a_content_of_its_own() {
    let (st, at, _) = site();
    {
        let mut s = st.lock().unwrap();
        s.several = true;
        let mut i = item("p1", FR, json!({ "name": "Premier", "slug": "premier" }), Some("2026-12-26T00:00:00.000Z"), "2026-12-25T00:00:00.000Z");
        i["online"] = i["fieldData"].clone();
        s.items.push(("articles".into(), i))
    }
    let mut w = open(&at);
    let i = w.item(P1).unwrap();
    assert_eq!((i.language.as_str(), i.translations.len()), ("English", 1));
    let t = &i.translations[0];
    assert_eq!((t.id.as_str(), t.title.as_str(), t.language.as_str(), t.address.as_str()), ("articles/p1:loc-fr", "Premier", "French", "https://trial.webflow.io/fr/articles/premier"));
    let first = holds(&st, "p1");
    let id = send(&mut w, &t.id, &[of(&t.id, "name", text("Un"))]);
    w.publish(&id, false).unwrap();
    assert_eq!(holds(&st, "p1"), first);
    assert_eq!(st.lock().unwrap().at("p1", Some(FR)).unwrap()["online"]["name"], "Un");
    let back = w.item(&t.id).unwrap();
    assert_eq!((back.language.as_str(), back.translations[0].id.as_str()), ("French", P1));
    w.undo(&id, false).unwrap();
    assert_eq!(st.lock().unwrap().at("p1", Some(FR)).unwrap()["online"]["name"], "Premier");
}

#[test]
fn a_list_of_a_thousand_is_read_page_by_page() {
    let (st, at, asked) = site();
    st.lock().unwrap().items.extend((0..1000).map(|n| ("articles".to_string(), item(&format!("m{n}"), EN, json!({ "name": format!("Many {n}"), "slug": format!("m{n}") }), None, "2026-12-25T00:00:00.000Z"))));
    let mut w = open(&at);
    w.site().unwrap();
    let before = asked.lock().unwrap().len();
    let b = w.list("articles", "", 21).unwrap();
    assert_eq!((b.pages, b.items.len(), b.items[1].title.as_str()), (21, 2, "Many 999"));
    assert_eq!(w.list("articles", "many 99", 1).unwrap().items.len(), 11);
    // One question for each, not one for each content.
    assert!(asked.lock().unwrap().len() - before <= 3);
}

#[test]
fn a_shop_is_read_and_left_as_it_is() {
    let (st, at, _) = site();
    {
        let mut s = st.lock().unwrap();
        s.shop = true;
        let sizes = json!([{ "id": "size", "name": "Size", "enum": [{ "id": "s", "name": "Small" }, { "id": "l", "name": "Large" }] }]);
        s.items = vec![("prods".into(), item("v", EN, json!({ "name": "Vase", "slug": "vase", "sku-properties": sizes, "default-sku": "k1" }), Some("2026-12-26T00:00:00.000Z"), "2026-12-25T00:00:00.000Z"))];
        // More than Webflow gives at once.
        s.items.extend((1..=120).map(|n| {
            let f = json!({ "name": format!("Vase {n}"), "slug": format!("k{n}"), "product": if n < 3 { "v" } else { "other" }, "price": { "value": 1000 + n, "unit": "USD" }, "sku-values": { "size": if n == 1 { "s" } else { "l" } } });
            ("skus".into(), item(&format!("k{n}"), EN, f, Some("2026-12-26T00:00:00.000Z"), "2026-12-25T00:00:00.000Z"))
        }))
    }
    let mut w = open(&at);
    assert!(w.site().unwrap().lists.iter().all(|l| !l.grows));
    let i = w.item("prods/v").unwrap();
    assert_eq!(i.options, [Options { name: "Size".into(), values: vec!["Small".into(), "Large".into()] }]);
    assert_eq!(i.variants.iter().map(|v| (v.id.as_str(), v.options[0].1.as_str(), v.price.as_ref().unwrap().coins)).collect::<Vec<_>>(), [("skus/k1", "Small", 1001), ("skus/k2", "Large", 1002)]);
    assert!(i.fields.iter().all(|f| f.fixed));
    refused(w.create("prods", "New"), "type");
    // And by the window of products, which reads all of a list.
    let mut m = Mcp::open(&Net::new(), &format!("{at}/mcp"), Some("t".into())).unwrap();
    let lists = kalka_sites::lists(&mut m).unwrap();
    let all = kalka_sites::read(&Net::new(), &lists[0].0, Some(&mut m)).unwrap();
    assert_eq!((lists.len(), all.len(), all[0].price.as_ref().unwrap().coins), (1, 1, 1001));
    assert!(st.lock().unwrap().done.is_empty());
}
