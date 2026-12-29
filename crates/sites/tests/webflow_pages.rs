// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pages of a site at Webflow, changed, published and put back, with a server that does what the real one was seen
//! to do on a trial site: how it tells its elements, what it leaves out, what it cannot do again.
mod common;

use common::{ok, server};
use kalka_net::Net;
use kalka_sites::model::*;
use kalka_sites::webflow::Webflow;
use kalka_sites::{Mcp, Trouble};
use serde_json::{Map, Value as Json, json};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

const HOME: &str = "p-home";
const TEMPLATE: &str = "p-post";
const CARD: &str = "c-card";
type Rule = BTreeMap<(String, String), BTreeMap<String, String>>;

#[derive(Clone, Debug, Default, PartialEq)]
struct N {
    id: String,
    kind: String,
    tag: String,
    classes: Vec<String>,
    attrs: Vec<(String, String)>,
    text: String,
    link: Json,
    asset: String,
    /// Of a picture no one put in the library.
    src: String,
    alt: Option<String>,
    hidden: bool,
    shows: String,
    bound: BTreeMap<String, String>,
    limit: Option<u64>,
    /// Its link was taken away: Webflow never takes another one.
    dead: bool,
    below: Vec<N>,
}
fn n(id: &str, kind: &str, below: Vec<N>) -> N {
    N { id: id.into(), kind: kind.into(), below, ..N::default() }
}
fn t(id: &str, text: &str) -> N {
    N { text: text.into(), ..n(id, "String", vec![]) }
}
impl N {
    fn tag(mut self, t: &str) -> N {
        self.tag = t.into();
        self
    }
    fn class(mut self, c: &str) -> N {
        self.classes = c.split(' ').map(Into::into).collect();
        self
    }
    fn link(mut self, l: Json) -> N {
        self.link = l;
        self
    }
    fn bind(mut self, key: &str, field: &str) -> N {
        self.bound.insert(key.into(), field.into());
        self
    }
    fn find(&mut self, id: &str) -> Option<&mut N> {
        if self.id == id { Some(self) } else { self.below.iter_mut().find_map(|b| b.find(id)) }
    }
    fn over(&mut self, id: &str) -> Option<(&mut N, usize)> {
        match self.below.iter().position(|b| b.id == id) {
            Some(i) => Some((self, i)),
            None => self.below.iter_mut().find_map(|b| b.over(id)),
        }
    }
    fn each(&mut self, f: &mut dyn FnMut(&mut N)) {
        f(self);
        self.below.iter_mut().for_each(|b| b.each(f))
    }
    /// As `get_all_elements` tells it: a text that is empty, one that comes from a list and a link that goes nowhere
    /// are not said.
    fn told(&self, of: &str) -> Json {
        let mut v = json!({ "id": { "component": of, "element": self.id }, "type": self.kind });
        if !self.classes.is_empty() {
            v["styleNames"] = json!(self.classes)
        }
        if !self.attrs.is_empty() {
            v["attributes"] = self.attrs.iter().map(|(n, v)| (n.clone(), json!(v))).collect::<Map<_, _>>().into()
        }
        if !self.text.is_empty() {
            v["textContent"] = json!(self.text)
        }
        if !self.shows.is_empty() {
            v["instanceDetails"] = json!({ "type": "ComponentInstance", "id": self.shows, "name": "Card", "props": [], "slots": [] });
            return v;
        }
        if self.kind != "String" && !self.kind.is_empty() {
            let mut s = json!({ "visibility": !self.hidden });
            if !self.tag.is_empty() {
                s["tag"] = json!(self.tag)
            }
            match self.link["mode"].as_str() {
                Some("page") => s["link"] = json!({ "linkType": "page", "pageId": self.link["to"]["pageId"] }),
                Some("url") if self.link["to"] != "#" => s["link"] = json!({ "linkType": "url", "href": self.link["to"] }),
                Some("email") => s["link"] = json!({ "linkType": "email", "email": self.link["to"] }),
                _ => {}
            }
            if !self.asset.is_empty() {
                s["assetId"] = json!(self.asset)
            }
            if let Some(a) = &self.alt {
                s["altText"] = json!(a)
            }
            v["settings"] = s
        }
        if !self.below.is_empty() {
            v["children"] = self.below.iter().map(|b| b.told(of)).collect()
        }
        v
    }
}
/// The content a page shows, to publish what comes from it.
fn html(st: &State, e: &N, item: Option<&Json>) -> String {
    if e.hidden {
        return String::new();
    }
    if e.kind == "String" {
        return e.text.replace('&', "&amp;").replace('<', "&lt;");
    }
    if !e.shows.is_empty() {
        return html(st, &st.trees[&e.shows], item);
    }
    let (tag, w) = match e.kind.as_str() {
        "" => return "<br>".into(),
        "Paragraph" => ("p", ""),
        "Strong" => ("strong", ""),
        "Link" if e.below.iter().any(|b| b.kind == "String") => ("a", ""),
        "Link" => ("a", "w-inline-block"),
        "Image" => ("img", ""),
        "Body" => ("body", ""),
        "List" => (if e.tag.is_empty() { "ul" } else { &e.tag }, ""),
        "ListItem" => ("li", ""),
        "Blockquote" => ("blockquote", ""),
        "DynamoWrapper" => ("div", "w-dyn-list"),
        "DynamoList" => ("div", "w-dyn-items"),
        "DynamoItem" => ("div", "w-dyn-item"),
        "DynamoEmpty" => ("div", "w-dyn-empty"),
        _ => (if e.tag.is_empty() { "div" } else { &e.tag }, ""),
    };
    let mut classes: Vec<String> = e.classes.iter().map(|c| c.to_lowercase().replace(' ', "-")).collect();
    classes.extend(w.split(' ').filter(|w| !w.is_empty()).map(Into::into));
    let mut out = format!("<{tag} class=\"{}\"", classes.join(" "));
    e.attrs.iter().filter(|a| a.0 != "href").for_each(|(n, v)| out.push_str(&format!(" {n}=\"{v}\"")));
    if tag == "a" {
        let to = match e.link["mode"].as_str() {
            Some("page") => if e.link["to"]["pageId"] == HOME { "/" } else { "/about" }.to_string(),
            Some("email") => format!("mailto:{}", e.link["to"].as_str().unwrap()),
            _ => e.link["to"].as_str().unwrap_or("#").to_string(),
        };
        out.push_str(&format!(" href=\"{to}\"{}", if e.link["openInNewTab"] == true { " target=\"_blank\"" } else { "" }))
    }
    if tag == "img" {
        let of = e.bound.get("assetId").and_then(|_| item).map(|i| i["fieldData"]["cover"]["url"].as_str().unwrap_or_default().to_string());
        let src = of.unwrap_or_else(|| if e.asset.is_empty() { e.src.clone() } else { format!("https://cdn/{}.png", e.asset) });
        return out + &format!(" src=\"{src}\" alt=\"{}\">", e.alt.as_deref().unwrap_or("of the library"));
    }
    out.push('>');
    if let (Some(f), Some(i)) = (e.bound.get("text"), item) {
        out.push_str(i["fieldData"][f.strip_prefix("f-").unwrap()].as_str().unwrap_or_default())
    }
    for b in &e.below {
        if b.kind == "DynamoItem" {
            let most = st.limit;
            st.posts.iter().filter(|p| p["lastPublished"].is_string()).take(most).for_each(|p| out.push_str(&html(st, b, Some(&p["online"]))))
        } else if b.kind != "DynamoEmpty" {
            out.push_str(&html(st, b, item))
        }
    }
    out + &format!("</{tag}>")
}

#[derive(Clone, Copy, PartialEq)]
enum Fail {
    Before,
    After,
    Rights,
    /// Someone else writes just after.
    Else,
}
#[derive(Clone, Default)]
struct Known {
    path: Vec<String>,
    says: Rule,
}
#[derive(Clone, Default)]
struct State {
    clock: u32,
    made: u32,
    trees: BTreeMap<String, N>,
    styles: Vec<Known>,
    color: String,
    posts: Vec<Json>,
    pages: BTreeMap<String, String>,
    updated: String,
    out: String,
    online: BTreeMap<String, String>,
    limit: usize,
    fails: Vec<(&'static str, Fail, usize)>,
    done: Vec<String>,
}
impl State {
    fn now(&mut self) -> String {
        // Enough between two for what comes after a publishing to be told from it.
        self.clock += 5;
        format!("2026-12-26T{:02}:{:02}:{:02}.000Z", self.clock / 3600, self.clock / 60 % 60, self.clock % 60)
    }
    fn id(&mut self) -> String {
        self.made += 1;
        format!("made-{}", self.made)
    }
    fn style(&mut self, a: &Json) -> Option<&mut Known> {
        let mut path: Vec<String> = a["parent_style_names"].as_array().into_iter().flatten().map(|p| p.as_str().unwrap().into()).collect();
        path.push(a["style_name"].as_str().or(a["name"].as_str()).unwrap().into());
        self.styles.iter_mut().find(|s| s.path == path)
    }
    /// One of its styles is given after those it completes.
    fn known(&self, names: &[String]) -> Option<String> {
        (0..names.len()).find(|i| !self.styles.iter().any(|s| s.path == names[..=*i])).map(|i| names[i].clone())
    }
    fn publish(&mut self) {
        self.out = self.now();
        self.updated = self.out.clone();
        for p in &mut self.posts {
            if p["isDraft"] == false {
                p["lastPublished"] = json!(self.out);
                p["online"] = json!({ "fieldData": p["fieldData"] })
            }
        }
        let mut most = 100;
        self.trees.get_mut(HOME).unwrap().each(&mut |e| most = e.limit.unwrap_or(most));
        self.limit = most as usize;
        let css: String = self.styles.iter().map(|s| format!(".{}{{{}}}", s.path.join("."), s.says.get(&("base".into(), "noPseudo".into())).into_iter().flatten().map(|(n, v)| format!("{n}:{v}")).collect::<Vec<_>>().join(";"))).collect();
        let whole = |body: String| format!("<!DOCTYPE html><html data-wf-site=\"s\"><head><title>T</title><link href=\"/css/trial.webflow.shared.1.css\" rel=\"stylesheet\"></head>{body}</html>");
        self.online.insert("/".into(), whole(html(self, &self.trees[HOME], None)));
        let posts = self.posts.clone();
        for p in posts.iter().filter(|p| p["lastPublished"].is_string()) {
            self.online.insert(format!("/posts/{}", p["fieldData"]["slug"].as_str().unwrap()), whole(html(self, &self.trees[TEMPLATE], Some(&p["online"]))));
        }
        self.online.insert("/css/trial.webflow.shared.1.css".into(), format!(".w-inline-block{{max-width:100%}}{css}"));
    }
}
fn post(id: &str, name: &str, on: bool) -> Json {
    let slug = name.to_lowercase();
    json!({ "id": id, "cmsLocaleId": "en", "lastPublished": on.then_some("2026-12-26T00:00:00.000Z"), "lastUpdated": "2026-12-25T00:00:00.000Z", "isArchived": false, "isDraft": !on, "fieldData": { "name": name, "slug": slug, "short": format!("{name} in short"), "cover": { "fileId": "k", "url": format!("https://cdn/{slug}.png"), "alt": null } } })
}
/// The pieces of some HTML, as the maker of elements understands it.
fn built(st: &mut State, html: &str) -> Vec<N> {
    let mut open: Vec<N> = vec![N::default()];
    let mut rest = html;
    while !rest.is_empty() {
        let Some(tag) = rest.strip_prefix('<') else {
            let end = rest.find('<').unwrap_or(rest.len());
            // It takes the spaces around what it reads away.
            let words = rest[..end].trim();
            if !words.is_empty() {
                assert!(open.len() > 1, "words alone are refused");
                let id = st.id();
                open.last_mut().unwrap().below.push(t(&id, words))
            }
            rest = &rest[end..];
            continue;
        };
        let end = tag.find('>').unwrap();
        let said = &tag[..end];
        rest = &tag[end + 1..];
        if said.starts_with('/') {
            let e = open.pop().unwrap();
            open.last_mut().unwrap().below.push(e);
            continue;
        }
        let (name, mut more) = said.split_once(' ').unwrap_or((said, ""));
        let mut e = N { id: st.id(), ..N::default() };
        while let Some((n, v)) = more.split_once("=\"") {
            let (v, after) = v.split_once('"').unwrap();
            let v = v.replace("&quot;", "\"").replace("&amp;", "&");
            match (name, n.trim()) {
                ("img", "src") => e.src = v,
                ("img", "alt") => e.alt = Some(v),
                (_, n) => {
                    assert!(n != "class" && n != "style", "a class it does not know would be made");
                    e.attrs.push((n.into(), v))
                }
            }
            more = after
        }
        let kind = match name {
            "p" => "Paragraph",
            "a" => "Link",
            "img" => "Image",
            "strong" => "Strong",
            "em" => "Emphasized",
            "br" => "",
            "ul" | "ol" => "List",
            "li" => "ListItem",
            "blockquote" => "Blockquote",
            "span" => "Span",
            h if h.len() == 2 && h.starts_with('h') => "Heading",
            _ => "Block",
        };
        e.kind = kind.into();
        if matches!(kind, "Heading" | "Block" | "List") {
            e.tag = name.into()
        }
        if matches!(name, "img" | "br") { open.last_mut().unwrap().below.push(e) } else { open.push(e) }
    }
    assert_eq!(open.len(), 1);
    open.remove(0).below
}

fn takes() -> Json {
    let one = |name: &str, props: &str| {
        let p: Map<String, Json> = props.split(' ').filter(|p| !p.is_empty()).map(|p| (p.to_string(), json!({}))).collect();
        json!({ "properties": { "label": {}, name: { "type": "object", "properties": p } } })
    };
    let tool = |name: &str, beside: bool, actions: &[(&str, &str)]| {
        let mut p = json!({ "actions": { "type": "array", "items": { "anyOf": actions.iter().map(|a| one(a.0, a.1)).collect::<Vec<_>>() } }, "session_id": {}, "agent_id": {}, "context": {} });
        if beside {
            (p["siteId"], p["pageId"]) = (json!({}), json!({}))
        }
        json!({ "name": name, "description": "", "inputSchema": { "type": "object", "properties": p } })
    };
    let mut items = one("list_collection_items", "collection_id");
    items["properties"]["list_collection_items"]["properties"]["request"] = json!({ "type": "object", "properties": { "limit": {}, "offset": {}, "filter": {} } });
    let mut cms = tool("data_cms_tool", false, &[("get_collection_list", "siteId"), ("get_collection_details", "collection_id")]);
    cms["inputSchema"]["properties"]["actions"]["items"]["anyOf"].as_array_mut().unwrap().push(items);
    let mut make = tool("data_whtml_builder", true, &[]);
    make["inputSchema"]["properties"]["actions"]["items"] = json!({ "type": "object", "properties": { "build_label": {}, "parent_element_id": {}, "creation_position": {}, "html": {}, "css": {}, "scope_component_id": {} } });
    json!({ "tools": [
        tool("data_sites_read_tool", false, &[("get_site", "site_id")]),
        cms, make,
        tool("data_pages_read_tool", false, &[("list_pages", "site_id limit offset")]),
        tool("data_element_tool", true, &[("get_all_elements", "depth scope_component_id"), ("query_elements", "queries"), ("move_element", "id anchor_element_id creation_position scope_component_id"), ("remove_element", "id scope_component_id"), ("set_text", "id text scope_component_id"), ("set_style", "id style_names scope_component_id"), ("remove_attribute", "id attribute_names scope_component_id")]),
        tool("data_element_settings_tool", true, &[("get_settings", "type element_id scope_component_id"), ("set_settings", "operations"), ("set_visibility", "element_id static_value scope_component_id")]),
        tool("data_style_tool", true, &[("get_styles", "query include_properties include_base_pseudos include_breakpoints include_breakpoints_pseudos"), ("create_style", "name properties parent_style_names"), ("update_style", "style_name parent_style_names breakpoint_id pseudo properties remove_properties"), ("remove_style", "style_name parent_style_names")]),
        tool("data_variable_tool", true, &[("get_variable_collections", "query"), ("get_variables", "variable_collection_id"), ("update_color_variable", "variable_collection_id variable_id value")]),
        tool("data_component_tool", true, &[("get_all_components", "options")]),
        tool("data_publish_tool", false, &[("publish_site", "site_id customDomains publishToWebflowSubdomain")]),
        tool("data_assets_tool", false, &[("create_asset", "site_id file_name file_hash"), ("get_asset", "asset_id")]),
    ] })
}
const CHANGES: &[&str] = &["move_element", "remove_element", "set_text", "set_style", "remove_attribute", "set_settings", "set_visibility", "create_style", "update_style", "remove_style", "update_color_variable", "html"];
/// What it says when an action of a page does not go.
fn soft(why: &str) -> Json {
    json!([{ "status": "error", "message": why, "data": null }])
}
fn good(data: Json) -> Json {
    json!([{ "status": "success", "message": "Done", "data": data }])
}
fn acts(st: &mut State, at: &str, page: &str, action: &str, a: &Json) -> Json {
    let of = a["scope_component_id"].as_str().or(a["operations"][0]["scope_component_id"].as_str()).unwrap_or(page).to_string();
    let el = |v: &Json| {
        assert_eq!(v["component"], *of, "{action} {a}");
        v["element"].as_str().unwrap().to_string()
    };
    if CHANGES.contains(&action) {
        st.done.push(action.into());
        let now = st.now();
        if action.contains("style") && action != "set_style" || action.contains("color") {
            st.updated = now
        } else if st.pages.contains_key(&of) {
            st.pages.insert(of.clone(), now);
        } else {
            st.updated = now
        }
    }
    let none = || soft("Element not found");
    match action {
        "get_site" => json!({ "id": "s", "displayName": "Trial", "shortName": "trial", "timeZone": "UTC", "lastPublished": if st.out.is_empty() { Json::Null } else { json!(st.out) }, "lastUpdated": st.updated, "customDomains": [{ "id": "d1", "url": at, "lastPublished": "2026-12-26T00:00:00.000Z" }] }),
        "get_collection_list" => json!({ "collections": [{ "id": "posts", "displayName": "Posts", "slug": "posts" }] }),
        "get_collection_details" => {
            let f = |slug: &str, name: &str, kind: &str| json!({ "id": format!("f-{slug}"), "isEditable": true, "isRequired": slug == "name", "type": kind, "slug": slug, "displayName": name, "validations": null });
            json!({ "id": "posts", "slug": "posts", "fields": [f("name", "Name", "PlainText"), f("slug", "Slug", "PlainText"), f("short", "Short", "PlainText"), f("cover", "Cover", "Image")] })
        }
        "list_collection_items" => {
            let q = &a["request"];
            let all: Vec<&Json> = st.posts.iter().filter(|p| q["filter"]["id"]["eq"].as_str().is_none_or(|i| p["id"] == *i)).collect();
            let from = q["offset"].as_u64().unwrap_or(0) as usize;
            json!({ "items": all.iter().skip(from).take(q["limit"].as_u64().unwrap_or(100) as usize).collect::<Vec<_>>(), "pagination": { "total": all.len() } })
        }
        "list_pages" => {
            let of = |id: &str, title: &str, path: &str, list: Option<&str>| {
                let mut p = json!({ "id": id, "title": title, "slug": title.to_lowercase(), "lastUpdated": st.pages[id], "archived": false, "draft": false, "isBranch": false, "publishedPath": path });
                if let Some(l) = list {
                    p["collectionId"] = json!(l)
                }
                p
            };
            json!({ "pages": [of(TEMPLATE, "Posts Template", "/posts", Some("posts")), of(HOME, "Home", "/", None)], "pagination": { "total": 2 } })
        }
        "get_all_elements" => match st.trees.get(&of) {
            Some(t) => good(t.told(&of)),
            None => soft("Component not found"),
        },
        "query_elements" => {
            let all = a["queries"].as_array().unwrap().iter().map(|q| {
                let of = q["scope_component_id"].as_str().unwrap_or(page);
                let class = q["element_filter"]["style"].as_str().unwrap();
                let mut n = 0;
                st.trees.get_mut(of).unwrap().each(&mut |e| n += e.classes.iter().any(|c| c.contains(class)) as usize);
                json!({ "label": q["label"], "total_matches": n, "matches": [] })
            });
            good(json!(all.collect::<Vec<_>>()))
        }
        "get_settings" => {
            let Some(e) = st.trees.get_mut(&of).and_then(|t| t.find(&el(&a["element_id"]))) else { return none() };
            assert!(e.kind != "String" && !e.kind.is_empty() && e.shows.is_empty(), "{} has no settings", e.kind);
            let mut all = vec![];
            for (k, f) in &e.bound {
                all.push(json!({ "key": k, "value": { "sourceType": "cms", "collectionId": "posts", "collectionName": "Posts", "fieldId": f } }))
            }
            if e.kind == "Link" {
                all.push(json!({ "key": "link", "value": e.link }))
            }
            if e.kind == "Image" {
                all.push(json!({ "key": "altText", "value": e.alt.as_deref().unwrap_or("inherit") }))
            }
            if e.kind == "DynamoWrapper" {
                all.push(json!({ "key": "source", "value": { "collectionId": "posts" } }));
                all.push(json!({ "key": "limit", "value": e.limit }));
                all.push(json!({ "key": "sort", "value": [] }))
            }
            good(json!({ "type": "all_raw_settings", "total_matches": all.len(), "matches": all }))
        }
        "set_settings" => {
            let o = &a["operations"][0];
            let fresh = [st.id(), st.id()];
            let Some(e) = st.trees.get_mut(&of).and_then(|t| t.find(&el(&o["element_id"]))) else { return none() };
            for one in o["settings"].as_array().unwrap() {
                match one["key"].as_str().unwrap() {
                    "link" => {
                        let l = &one["static_link"];
                        if e.dead {
                            return soft("MPS rejected update: [Conflict]");
                        }
                        let mode = l["mode"].as_str().unwrap();
                        assert!(one["clear"].is_null() && (l["to"].is_string() || l["to_element_id"].is_object()), "a link that is taken away never comes back");
                        e.link = json!({ "mode": mode, "to": if mode == "page" { json!({ "pageId": l["to"] }) } else { l["to"].clone() } });
                        // What is not said again is lost.
                        if l["open_in_new_tab"].is_boolean() {
                            e.link["openInNewTab"] = l["open_in_new_tab"].clone()
                        }
                    }
                    "assetId" => {
                        e.asset = one["static_text"]["value"].as_str().unwrap_or_default().into();
                        e.src.clear()
                    }
                    "altText" => e.alt = one["static_text"]["value"].as_str().map(Into::into),
                    "text" => match one["binding"]["field_id"].as_str() {
                        Some(f) => {
                            e.below.clear();
                            e.bound.insert("text".into(), f.into());
                        }
                        None => {
                            e.bound.remove("text");
                            e.below = vec![t(&fresh[0], one["static_text"]["value"].as_str().unwrap())]
                        }
                    },
                    "limit" => e.limit = one["static_number"]["value"].as_u64(),
                    k => panic!("{k}"),
                }
            }
            json!([{ "status": "success", "message": "Applied 1 operation(s)", "data": [{ "label": "set", "applied_keys": [] }] }])
        }
        "set_visibility" => {
            let Some(e) = st.trees.get_mut(&of).and_then(|t| t.find(&el(&a["element_id"]))) else { return none() };
            e.hidden = a["static_value"] != true;
            good(Json::Null)
        }
        "set_text" => {
            let Some(e) = st.trees.get_mut(&of).and_then(|t| t.find(&el(&a["id"]))) else { return none() };
            assert_eq!(e.kind, "String", "the marks of the others would go");
            e.text = a["text"].as_str().unwrap().into();
            good(Json::Null)
        }
        "set_style" => {
            let names: Vec<String> = a["style_names"].as_array().unwrap().iter().map(|n| n.as_str().unwrap().into()).collect();
            if let Some(n) = st.known(&names) {
                return soft(&format!("One or more styles not found: {n}"));
            }
            let Some(e) = st.trees.get_mut(&of).and_then(|t| t.find(&el(&a["id"]))) else { return none() };
            e.classes = names;
            good(Json::Null)
        }
        "remove_attribute" => {
            let Some(e) = st.trees.get_mut(&of).and_then(|t| t.find(&el(&a["id"]))) else { return none() };
            e.attrs.retain(|x| !a["attribute_names"].as_array().unwrap().iter().any(|n| *n == *x.0));
            good(Json::Null)
        }
        "remove_element" => {
            let id = el(&a["id"]);
            let Some((p, i)) = st.trees.get_mut(&of).unwrap().over(&id) else { return none() };
            p.below.remove(i);
            good(Json::Null)
        }
        "move_element" => {
            let (id, near) = (el(&a["id"]), el(&a["anchor_element_id"]));
            let tree = st.trees.get_mut(&of).unwrap();
            if tree.find(&near).is_none() {
                return none();
            }
            let Some((p, i)) = tree.over(&id) else { return none() };
            let e = p.below.remove(i);
            match a["creation_position"].as_str().unwrap() {
                "append" => tree.find(&near).unwrap().below.push(e),
                "prepend" => tree.find(&near).unwrap().below.insert(0, e),
                how => {
                    let (p, i) = tree.over(&near).unwrap();
                    p.below.insert(i + (how == "after") as usize, e)
                }
            }
            good(Json::Null)
        }
        "get_styles" => {
            let of = |r: &Rule, w: &str| {
                let p: Map<String, Json> = r.iter().filter(|x| x.0.0 == w && !x.1.is_empty()).map(|x| (x.0.1.clone(), json!(x.1.iter().map(|(n, v)| (n.clone(), if v == "var(--ink)" { json!({ "id": "variable-ink" }) } else { json!(v) })).collect::<Map<_, _>>()))).collect();
                if p.is_empty() { json!({}) } else { json!({ "properties": p.get("noPseudo"), "pseudos": p }) }
            };
            let one = |s: &Known| {
                let mut v = json!({ "id": s.path.join(">"), "name": s.path.last(), "isFromLibrary": false, "isComboClass": s.path.len() > 1, "selector": format!(".{}", s.path.join(".")), "properties": { "base": of(&s.says, "base") } });
                for w in ["medium", "small"] {
                    let b = of(&s.says, w);
                    if b != json!({}) {
                        v["properties"]["breakpoints"][w] = b
                    }
                }
                v
            };
            // Alone among those of a page, its answer has nothing around it.
            json!(st.styles.iter().map(one).collect::<Vec<_>>())
        }
        "create_style" => {
            if st.style(a).is_some() {
                return soft("A style at this path already exists");
            }
            let mut path: Vec<String> = a["parent_style_names"].as_array().into_iter().flatten().map(|p| p.as_str().unwrap().into()).collect();
            if st.known(&path).is_some() {
                return soft("One or more styles not found: parent");
            }
            path.push(a["name"].as_str().unwrap().into());
            st.styles.push(Known { path, says: Rule::new() });
            good(Json::Null)
        }
        "update_style" => {
            let at = (a["breakpoint_id"].as_str().unwrap().replace("main", "base"), a["pseudo"].as_str().unwrap().to_string());
            let Some(s) = st.style(a) else { return soft("Style not found") };
            let r = s.says.entry(at.clone()).or_default();
            for p in a["properties"].as_array().into_iter().flatten() {
                let v = p["property_value"].as_str().unwrap();
                r.insert(p["property_name"].as_str().unwrap().into(), if v == "rgb(1, 2, 3)" { "#010203".into() } else { v.into() });
            }
            for p in a["remove_properties"].as_array().into_iter().flatten() {
                r.remove(p.as_str().unwrap());
            }
            if r.is_empty() {
                s.says.remove(&at);
            }
            good(Json::Null)
        }
        "remove_style" => {
            let Some(p) = st.style(a).map(|s| s.path.clone()) else { return soft("Style not found") };
            st.styles.retain(|s| !s.path.starts_with(&p));
            let last = p.last().unwrap().clone();
            // It goes from all that has it.
            st.trees.values_mut().for_each(|t| t.each(&mut |e| e.classes.retain(|c| *c != last)));
            good(Json::Null)
        }
        "get_variable_collections" => good(json!([{ "id": "v1", "name": "Brand", "modes": [] }])),
        "get_variables" => good(json!([{ "id": "variable-ink", "name": "Ink", "type": "Color", "cssName": "--ink", "value": st.color }, { "id": "variable-f", "name": "Font", "type": "FontFamily", "cssName": "--font", "value": "Georgia" }])),
        "update_color_variable" => {
            st.color = a["value"]["static_value"].as_str().unwrap().into();
            good(Json::Null)
        }
        "get_all_components" => json!([{ "id": CARD, "name": "Card", "instanceCount": 2 }]),
        "publish_site" => {
            assert_eq!((&a["customDomains"], &a["publishToWebflowSubdomain"]), (&json!(["d1"]), &json!(false)));
            st.publish();
            json!({ "customDomains": [], "publishTaskId": "t" })
        }
        "get_asset" => json!({ "id": a["asset_id"], "hostedUrl": format!("https://cdn/{}.png", a["asset_id"].as_str().unwrap()) }),
        "create_asset" => json!({ "id": "sent", "hostedUrl": "https://cdn/sent.png", "uploadUrl": format!("{at}/bucket"), "uploadDetails": {} }),
        "html" => {
            let of = a["scope_component_id"].as_str().unwrap_or(page).to_string();
            let all = built(st, a["html"].as_str().unwrap());
            let Some(p) = st.trees.get_mut(&of).and_then(|t| t.find(a["parent_element_id"]["element"].as_str().unwrap())) else { return none() };
            p.below.extend(all);
            good(json!({}))
        }
        a => panic!("{a}"),
    }
}
type Shared = Arc<Mutex<State>>;
fn hold(st: &Shared) -> MutexGuard<'_, State> {
    st.lock().unwrap()
}
fn first() -> State {
    let mut st = State { color: "#112233".into(), limit: 100, posts: vec![post("i1", "Sun", true), post("i2", "Sea", true), post("i3", "Soon", false)], ..State::default() };
    let away = json!({ "mode": "url", "to": "https://a.b/c", "openInNewTab": true });
    let hero = n("hero", "Block", vec![
        n("title", "Heading", vec![t("title-1", "Hello ")]).tag("h1").class("title big"),
        n("text", "Paragraph", vec![t("text-1", "Some "), n("bold", "Strong", vec![t("text-2", "bold")]), t("text-3", " and "), n("out", "Link", vec![t("text-4", "a link")]).link(away)]).class("text"),
        n("button", "Link", vec![t("button-1", "Go")]).class("button").link(json!({ "mode": "page", "to": { "pageId": HOME }, "openInNewTab": true })),
        N { asset: "a1".into(), ..n("picture", "Image", vec![]) },
    ]);
    let card = |k: &str, w: &str| n(k, "Block", vec![n(&format!("{k}-h"), "Heading", vec![t(&format!("{k}-t"), w)]).tag("h3")]).tag("div").class("card");
    let shown = |k: &str| N { shows: CARD.into(), ..n(k, "ComponentInstance", vec![]) };
    let posts = N { limit: Some(100), ..n("wrap", "DynamoWrapper", vec![
        n("all", "DynamoList", vec![n("one", "DynamoItem", vec![n("post", "Heading", vec![]).tag("h3").class("text").bind("text", "f-name"), n("cover", "Image", vec![]).bind("assetId", "f-cover")])]),
        n("empty", "DynamoEmpty", vec![n("empty-b", "Block", vec![t("empty-t", "Nothing")]).tag("div")]),
    ]) };
    let hidden = N { hidden: true, ..n("quote", "Blockquote", vec![t("quote-t", "Hidden")]) };
    st.trees.insert(HOME.into(), n("body", "Body", vec![hero.tag("section"), n("cards", "Block", vec![card("k1", "One"), card("k2", "Two"), shown("s1"), card("k3", "Three"), shown("s2")]).tag("div").class("cards"), posts, hidden]));
    st.trees.insert(CARD.into(), n("c-root", "Block", vec![n("c-title", "Heading", vec![t("c-t", "Shared")]).tag("h3")]).tag("div").class("card"));
    st.trees.insert(TEMPLATE.into(), n("t-body", "Body", vec![n("t-title", "Heading", vec![]).tag("h1").class("title").bind("text", "f-name"), n("t-text", "Paragraph", vec![t("t-1", "Written by us")])]));
    let one = |p: &str, says: &[(&str, &str, &str, &str)]| {
        let mut r = Rule::new();
        says.iter().for_each(|(w, s, n, v)| {
            r.entry((w.to_string(), s.to_string())).or_default().insert(n.to_string(), v.to_string());
        });
        Known { path: p.split(' ').map(Into::into).collect(), says: r }
    };
    st.styles = vec![
        one("title", &[("base", "noPseudo", "font-size", "64px"), ("small", "noPseudo", "font-size", "36px"), ("base", "noPseudo", "color", "var(--ink)")]),
        one("title big", &[("base", "noPseudo", "letter-spacing", "1px")]),
        one("text", &[("base", "noPseudo", "color", "#333333")]),
        one("button", &[("base", "noPseudo", "color", "#ffffff"), ("base", "hover", "color", "#eeeeee")]),
        one("cards", &[("base", "noPseudo", "display", "grid"), ("base", "noPseudo", "grid-row-gap", "8px")]),
        one("card", &[("base", "noPseudo", "padding-top", "24px")]),
    ];
    for p in [HOME, TEMPLATE] {
        st.pages.insert(p.into(), "2026-12-25T00:00:00.000Z".into());
    }
    st.publish();
    st
}
fn site() -> (Shared, String, Arc<Mutex<Vec<String>>>) {
    let state = Arc::new(Mutex::new(first()));
    let st = state.clone();
    let own: Arc<Mutex<String>> = Default::default();
    let me = own.clone();
    let schema = takes();
    let (at, asked) = server(move |line, q, _| {
        if line.contains("/bucket") {
            return (201, vec![], String::new());
        }
        if let Some(path) = line.strip_prefix("GET ") {
            return match hold(&st).online.get(path) {
                Some(h) => (200, vec![("content-type", "text/html".into())], h.clone()),
                None => (404, vec![], String::new()),
            };
        }
        let answer = |v: Json| ok(json!({ "jsonrpc": "2.0", "id": q["id"], "result": v }));
        match q["method"].as_str().unwrap() {
            "initialize" => answer(json!({ "protocolVersion": "2025-06-18", "capabilities": {} })),
            "notifications/initialized" => (202, vec![], String::new()),
            "tools/list" => answer(schema.clone()),
            _ => {
                let with = &q["params"]["arguments"];
                let tool = schema["tools"].as_array().unwrap().iter().find(|t| t["name"] == q["params"]["name"]).unwrap();
                let props = &tool["inputSchema"]["properties"];
                let page = with["pageId"].as_str().unwrap_or_default().to_string();
                assert!(props["pageId"].is_null() || page.starts_with("p-") && with["siteId"] == "s", "{with}");
                let mut st = hold(&st);
                let at = me.lock().unwrap().clone();
                let mut texts = vec![];
                for one in with["actions"].as_array().unwrap() {
                    let (action, a) = if one["html"].is_string() { ("html".to_string(), one) } else { one.as_object().unwrap().iter().find(|(n, _)| *n != "label").map(|(n, a)| (n.clone(), a)).unwrap() };
                    if action != "html" {
                        let known = props["actions"]["items"]["anyOf"].as_array().unwrap().iter().find_map(|k| k["properties"].get(&action)).unwrap();
                        assert!(a.as_object().unwrap().keys().all(|k| known["properties"][k].is_object()), "{one}");
                    }
                    let mut fail = None;
                    if let Some(i) = st.fails.iter().position(|f| f.0 == action) {
                        if st.fails[i].2 == 0 { fail = Some(st.fails.remove(i).1) } else { st.fails[i].2 -= 1 }
                    }
                    let r = match fail {
                        Some(Fail::Before) => return (502, vec![], String::new()),
                        Some(Fail::Rights) => json!({ "error": { "name": "WebflowApiError", "message": "Missing scopes", "status": 403, "details": [] } }),
                        _ => acts(&mut st, &at, &page, &action, a),
                    };
                    match fail {
                        Some(Fail::After) => return (502, vec![], String::new()),
                        Some(Fail::Else) => theirs(&mut st),
                        _ => {}
                    }
                    texts.push(if action == "html" { let mut r = r; r[0]["build_label"] = a["build_label"].clone(); r } else if r["error"].is_object() { json!({ "label": "x", "action": action, "error": r["error"] }) } else { json!({ "label": "x", "action": action, "result": r }) })
                }
                answer(json!({ "content": texts.iter().map(|t| json!({ "type": "text", "text": t.to_string() })).collect::<Vec<_>>() }))
            }
        }
    });
    *own.lock().unwrap() = at.clone();
    (state, at, asked)
}
/// Someone writes another card at Webflow, and does not publish it.
fn theirs(st: &mut State) {
    st.trees.get_mut(HOME).unwrap().find("k3-t").unwrap().text = "Theirs".into();
    let now = st.now();
    st.pages.insert(HOME.into(), now);
}
/// All that is there and all that visitors see, but the instants.
fn holds(st: &Shared) -> String {
    let mut st = hold(st);
    // One it keeps from the making of a link, and that no page says.
    st.trees.values_mut().for_each(|t| t.each(&mut |e| e.attrs.retain(|a| a.0 != "href")));
    let styles: Vec<_> = st.styles.iter().map(|s| (&s.path, &s.says)).collect();
    format!("{:#?}\n{styles:#?}\n{}\n{:#?}", st.trees, st.color, st.online)
}
fn same_as(a: &str, b: &str, why: &str) {
    if a != b {
        let (a, b): (Vec<_>, Vec<_>) = (a.lines().collect(), b.lines().collect());
        let i = a.iter().zip(&b).position(|(a, b)| a != b).unwrap_or(a.len().min(b.len()));
        let some = |l: &[&str]| l[i.saturating_sub(6)..l.len().min(i + 8)].join("\n").chars().take(1500).collect::<String>();
        panic!("{why}\n--- there is\n{}\n--- for\n{}", some(&a), some(&b))
    }
}
fn open_with(at: &str, book: Option<PathBuf>) -> Webflow {
    Webflow::new(Mcp::open(&Net::new(), &format!("{at}/mcp"), Some("t".into())).unwrap(), "s", book).homes("http://127.0.0.1:1/{}")
}
fn open(at: &str) -> Webflow {
    open_with(at, None)
}
const PAGE: &str = "page/p-home";
/// The place of an element, by what it says in the page or by its attributes.
fn place(p: &Page, near: &str) -> String {
    let html = p.html.as_ref().unwrap();
    let at = html.find(near).unwrap_or_else(|| panic!("{near} in {html}"));
    let open = if near.starts_with('<') { at } else { html[..at].rfind('<').unwrap() };
    let tag = &html[open..open + html[open..].find('>').unwrap()];
    tag.split("data-kalka-from=\"").nth(1).unwrap_or_else(|| panic!("{tag}")).split('"').next().unwrap().to_string()
}
fn on(p: &Page, near: &str) -> Origin {
    Origin::of(Some(&place(p, near)), None)
}
fn piece<'p>(p: &'p Page, near: &str) -> &'p Piece {
    let Origin::Piece { item, at } = on(p, near) else { panic!() };
    &p.parts[&item].pieces[&at]
}
fn edit(p: &Page, near: &str, what: What) -> Edit {
    Edit { on: on(p, near), what }
}
fn words(w: &str) -> What {
    What::Words(w.into())
}
fn style(s: &[(&str, &str)], reach: Reach) -> What {
    What::Style { style: s.iter().map(|(n, v)| (n.to_string(), v.to_string())).collect(), size: Size::All, state: State_::Always, reach }
}
use kalka_sites::model::State as State_;
fn refused<T: std::fmt::Debug>(r: Result<T, Trouble>, why: &str) {
    assert!(matches!(&r, Err(Trouble::Refused(c, _)) if c == why), "{why}: {r:?}")
}
/// Sends them, and says the numbers of the changes.
fn send(w: &mut Webflow, p: &Page, edits: &[Edit]) -> Vec<String> {
    let plan = w.plan(p, edits);
    assert!(plan.iter().all(Result::is_ok), "{plan:?}");
    w.send(p, edits).unwrap().into_iter().filter_map(|s| s.done.unwrap()).map(|c| c.id).collect()
}
/// A change of each kind of a page.
fn every(p: &Page) -> Vec<(&'static str, Vec<Edit>)> {
    let dot = || Picture::New { name: "dot.png".into(), bytes: include_bytes!("dot.png").to_vec() };
    let s = |v: &[(&str, &str)]| v.iter().map(|(n, v)| (n.to_string(), v.to_string())).collect::<Vec<_>>();
    let new = New::Box {
        name: "Card".into(),
        link: String::new(), style: s(&[("padding", "8px"), ("background-color", "rgb(1, 2, 3)")]).into(),
        inner: vec![
            New::Words { level: 2, html: "New <b>one</b> ".into(), style: s(&[("color", "red")]).into() },
            New::Picture { picture: dot(), alt: "Dot \"x\"".into(), style: vec![].into() },
            New::Button { html: "Write".into(), link: "mailto:a@b.c".into(), style: vec![].into() },
        ],
    };
    vec![
        ("words", vec![edit(p, "Hello", words("Bye &amp; <i>go</i> "))]),
        ("texts", vec![edit(p, "Some <strong>", words("Any <strong>bolder</strong> and <a href=\"https://a.b/c\">this link</a>"))]),
        ("marks", vec![edit(p, "Some <strong>", words("No mark, <a href=\"https://a.b/c\">one link</a><br>and <a href=\"/\">home</a>"))]),
        ("link", vec![edit(p, "Go</a>", What::Link("https://c.d/".into()))]),
        ("picture", vec![edit(p, "<img", What::Picture { picture: dot(), alt: Some("Dot".into()) })]),
        ("here", vec![edit(p, "One</h3>", style(&[("color", "red"), ("padding", "4px 2px")], Reach::Here))]),
        ("everywhere", vec![edit(p, "Hello", style(&[("letter-spacing", ""), ("color", "rgb(1, 2, 3)")], Reach::Everywhere))]),
        ("color", vec![Edit { on: Origin::Unknown, what: What::Color { id: "variable-ink".into(), value: "#445566".into() } }]),
        ("add", vec![edit(p, "Two</h3>", What::Add { new: vec![new], side: Side::After })]),
        ("copy", vec![edit(p, "Go</a>", What::Copy)]),
        ("move", vec![edit(p, "Go</a>", What::Move { near: on(p, "Hello"), side: Side::Before })]),
        ("elsewhere", vec![edit(p, "Go</a>", What::Move { near: on(p, "Two</h3>"), side: Side::After })]),
        ("remove", vec![edit(p, "Some <strong>", What::Remove)]),
        ("shorter", vec![edit(p, "<div class=\"w-dyn-list\"", What::Repeat { count: 1, by: String::new(), down: false })]),
        ("free", vec![edit(p, "Sun</h3>", What::Show(None))]),
        ("shared", vec![edit(p, "Shared", words("Ours")), edit(p, "Shared", style(&[("color", "blue")], Reach::Here))]),
    ]
}

#[test]
fn a_page_is_drawn_with_where_each_element_comes_from() {
    let (_, at, _) = site();
    let mut w = open(&at);
    let s = w.site().unwrap();
    assert_eq!(s.lists.iter().map(|l| (l.name.as_str(), l.count)).collect::<Vec<_>>(), [("Pages", 1), ("Posts", 3)]);
    assert_eq!((s.colors[0].name.as_str(), s.colors[0].value.as_str(), s.colors[0].used.as_str(), s.fonts.len(), s.may.restyle), ("Ink", "#112233", "var(--ink)", 1, true));
    assert_eq!(w.list("page", "ho", 1).unwrap().items[0].id, PAGE);
    let p = w.open(None).unwrap();
    let html = p.html.as_ref().unwrap();
    assert!(p.parts.keys().map(String::as_str).eq(["component/c-card", PAGE, "posts/i1", "posts/i2", "site/styles"]), "{:?}", p.parts.keys());
    assert!(html.contains(".title{") && html.contains("(max-width: 767px){.title{font-size:36px}}") && html.contains(":root{--ink:#112233"), "{html}");
    assert!(!html.contains("Hidden") && !html.contains("Nothing"));
    // What a list shows is told apart, content by content; what a component shows is its own.
    assert!(html.contains("data-kalka-field=\"posts/i1#name\">Sun<") && html.contains("data-kalka-field=\"posts/i2#name\">Sea<") && html.contains("data-kalka-field=\"posts/i1#cover\""), "{html}");
    assert_eq!(html.matches("Shared").count(), 2);
    assert!(place(&p, "Shared").starts_with("component/c-card@"));
    assert_eq!((p.parts["component/c-card"].touches, p.parts["component/c-card"].title.as_str(), p.parts["site/styles"].touches), (Some(2), "Card", None));
    let t = piece(&p, "Hello");
    assert_eq!((t.words.as_deref(), t.shared.as_str(), t.takes, t.single), (Some("Hello "), "big", Takes::Nothing, false));
    assert_eq!(piece(&p, "Go</a>").link.as_deref(), Some("/"));
    assert_eq!(piece(&p, "<img").picture.as_ref().unwrap().address, "https://cdn/a1.png");
    let l = piece(&p, "Sun</h3>");
    assert_eq!((l.shows.as_deref(), l.takes, l.frees, l.single), (Some("name"), Takes::Words, true, true));
    assert_eq!(piece(&p, "<div class=\"w-dyn-list\"").repeats.as_ref().unwrap().count, 100);
    // And the page of a content.
    let p = w.open(Some("posts/i2")).unwrap();
    let html = p.html.as_ref().unwrap();
    assert!(html.contains("data-kalka-field=\"posts/i2#name\">Sea<") && html.contains("Written by us") && p.address.ends_with("/posts/sea"), "{html}");
    // One that is not online is drawn all the same.
    let p = w.open(Some("posts/i3")).unwrap();
    assert!(p.html.as_ref().unwrap().contains("data-kalka-field=\"posts/i3#name\">Soon<") && p.address.is_empty());
    refused(w.open(Some("page/none")), "gone");
}

#[test]
fn each_gesture_waits_goes_online_and_comes_back_to_the_very_same() {
    let count = every(&open(&site().1).open(None).unwrap()).len();
    for i in 0..count {
        let (st, at, _) = site();
        let was = holds(&st);
        let mut w = open(&at);
        let p = w.open(None).unwrap();
        let (name, edits) = every(&p).remove(i);
        let ids = send(&mut w, &p, &edits);
        assert!(!ids.is_empty(), "{name}");
        assert!(holds(&st) == was, "{name} left before it was asked to");
        // It is seen at once in Kalka, as it then is online.
        let bare = |p: &Page| {
            let h = p.html.as_ref().unwrap();
            let body = &h[h.find("<body").unwrap()..];
            let mut out = String::new();
            for part in body.split(" data-kalka-") {
                out.push_str(if out.is_empty() { part } else { part.split_once('"').unwrap().1.split_once('"').unwrap().1 })
            }
            out
        };
        let p = w.open(None).unwrap();
        let waits = bare(&p);
        assert_ne!(p.html, open(&at).open(None).unwrap().html, "{name}");
        for c in &ids {
            w.publish(c, false).unwrap_or_else(|e| panic!("{name}: {e:?}"));
        }
        assert!(!format!("{:?}", hold(&st).trees).contains("data-kalka"), "{name}");
        let p = w.open(None).unwrap();
        assert_eq!(bare(&p).replace("of the library", ""), waits.replace("of the library", ""), "{name}");
        for c in ids.iter().rev() {
            w.undo(c, false).unwrap_or_else(|e| panic!("{name}: {e:?}"));
        }
        let now = holds(&st);
        // New words are other texts for Webflow, and what they say is the same.
        let bare = |t: &str| t.lines().filter(|l| !l.trim_start().starts_with("id: ")).collect::<Vec<_>>().join("\n");
        same_as(&bare(&now), &bare(&was), name);
        assert!(w.changes(true).unwrap().is_empty() && w.changes(false).unwrap().is_empty());
    }
}

/// Each cut there can be for the gestures that fall to this one; four of them share the work.
fn cut_everywhere(share: usize) {
    let bare = |st: &Shared| holds(st).lines().filter(|l| !l.trim_start().starts_with("id: ")).collect::<Vec<_>>().join("\n");
    let all = every(&open(&site().1).open(None).unwrap());
    let (names, count): (Vec<_>, _) = (all.iter().map(|a| a.0).collect(), all.len());
    let mut cuts = 0;
    for i in (share..count).step_by(4) {
        // What each does when nothing is in its way.
        let (st, at, _) = site();
        let mut w = open(&at);
        let was = bare(&st);
        let p = w.open(None).unwrap();
        for c in send(&mut w, &p, &every(&p).remove(i).1) {
            w.publish(&c, false).unwrap();
        }
        let (good, mut did) = (bare(&st), hold(&st).done.clone());
        did.push("publish_site".into());
        for (n, action) in did.iter().enumerate() {
            let nth = did[..n].iter().filter(|a| *a == action).count();
            let action: &'static str = CHANGES.iter().chain(&["publish_site"]).find(|c| *c == action).unwrap();
            for how in [Fail::Before, Fail::After] {
                for gives_up in [false, true] {
                    let (st, at, _) = site();
                    let folder = std::env::temp_dir().join(format!("kalka-wf-{}-{i}-{n}-{}-{gives_up}", std::process::id(), how as u8));
                    let book = folder.join("site.json");
                    let mut w = open_with(&at, Some(book.clone()));
                    let p = w.open(None).unwrap();
                    let ids = send(&mut w, &p, &every(&p).remove(i).1);
                    hold(&st).fails.push((action, how, nth));
                    let cut = ids.iter().position(|c| w.publish(c, false).is_err());
                    let says = format!("{} cut at {action} {nth}, given up: {gives_up}", names[i]);
                    // One that failed inside many is asked again alone: nothing is cut then.
                    let Some(cut) = cut else { continue };
                    cuts += 1;
                    // Kalka itself was closed meanwhile.
                    drop(w);
                    let mut w = open_with(&at, Some(book));
                    if !gives_up {
                        for c in &ids[cut..] {
                            w.publish(c, false).unwrap_or_else(|e| panic!("{says}: {e:?}"));
                        }
                        same_as(&bare(&st), &good, &says);
                        for c in ids.iter().rev() {
                            w.undo(c, false).unwrap_or_else(|e| panic!("{says}: {e:?}"));
                        }
                    } else {
                        for c in &ids[cut..] {
                            w.discard(c).unwrap_or_else(|e| panic!("{says}: {e:?}"));
                        }
                        for c in ids[..cut].iter().rev() {
                            w.undo(c, false).unwrap_or_else(|e| panic!("{says}: {e:?}"));
                        }
                    }
                    same_as(&bare(&st), &was, &says);
                    std::fs::remove_dir_all(folder).unwrap()
                }
            }
        }
    }
    assert!(cuts > 30, "{cuts}")
}
#[test]
fn a_publishing_that_was_cut_is_ended_or_given_up_1() {
    cut_everywhere(0)
}
#[test]
fn a_publishing_that_was_cut_is_ended_or_given_up_2() {
    cut_everywhere(1)
}
#[test]
fn a_publishing_that_was_cut_is_ended_or_given_up_3() {
    cut_everywhere(2)
}
#[test]
fn a_publishing_that_was_cut_is_ended_or_given_up_4() {
    cut_everywhere(3)
}

#[test]
fn nobody_else_loses_or_publishes_anything() {
    let (st, at, _) = site();
    let mut w = open(&at);
    let p = w.open(None).unwrap();
    let id = send(&mut w, &p, &[edit(&p, "Hello", words("Ours"))]).remove(0);
    theirs(&mut hold(&st));
    let was = holds(&st);
    refused(w.publish(&id, false), "beside");
    assert_eq!(holds(&st), was);
    // They publish it: ours goes then, and theirs stays.
    hold(&st).publish();
    w.publish(&id, false).unwrap();
    let home = |st: &Shared| hold(st).online["/"].clone();
    assert!(home(&st).contains("Ours") && home(&st).contains("Theirs"));
    // What was changed is changed again by someone: undoing would lose it.
    hold(&st).trees.get_mut(HOME).unwrap().find("title").unwrap().below[0].text = "Again".into();
    hold(&st).publish();
    refused(w.undo(&id, false), "conflict");
    assert!(home(&st).contains("Again"));
    w.undo(&id, true).unwrap();
    assert!(home(&st).contains("Hello") && home(&st).contains("Theirs"));
    // Read, then changed there before it is sent.
    let p = w.open(None).unwrap();
    hold(&st).trees.get_mut(HOME).unwrap().find("title").unwrap().below[0].text = "Moved".into();
    refused(w.send(&p, &[edit(&p, "Hello", words("X"))]), "version");
    // Someone writes while we do: nothing goes online.
    let (st, at, _) = site();
    let mut w = open(&at);
    let p = w.open(None).unwrap();
    let id = send(&mut w, &p, &[edit(&p, "Hello", words("Ours"))]).remove(0);
    hold(&st).fails.push(("set_text", Fail::Else, 0));
    refused(w.publish(&id, false), "beside");
    assert!(!home(&st).contains("Ours") && !home(&st).contains("Theirs"));
    // Given up, ours is taken back and theirs waits still.
    w.discard(&id).unwrap();
    let mut now = hold(&st).trees[HOME].clone();
    assert!(now.find("title-1").unwrap().text == "Hello " && now.find("k3-t").unwrap().text == "Theirs");
    assert!(!home(&st).contains("Theirs") && !hold(&st).done.contains(&"publish_site".into()));
    // A content someone left to be published with the site.
    let (st, at, _) = site();
    let mut w = open(&at);
    let p = w.open(None).unwrap();
    let id = send(&mut w, &p, &[edit(&p, "Hello", words("Ours"))]).remove(0);
    hold(&st).posts[2]["isDraft"] = json!(false);
    refused(w.publish(&id, false), "beside");
    // A class we made that they gave to something of theirs stays when ours goes.
    let (st, at, _) = site();
    let mut w = open(&at);
    let p = w.open(None).unwrap();
    let id = send(&mut w, &p, &[edit(&p, "Hello", style(&[("color", "red")], Reach::Here))]).remove(0);
    w.publish(&id, false).unwrap();
    {
        let mut s = hold(&st);
        let classes = s.trees.get_mut(HOME).unwrap().find("title").unwrap().classes.clone();
        s.trees.get_mut(TEMPLATE).unwrap().find("t-title").unwrap().classes = classes;
        let now = s.now();
        s.pages.insert(TEMPLATE.into(), now);
        s.publish();
    }
    w.undo(&id, false).unwrap();
    let mut s = hold(&st);
    assert_eq!(s.trees.get_mut(HOME).unwrap().find("title").unwrap().classes.len(), 2);
    let kept = s.trees.get_mut(TEMPLATE).unwrap().find("t-title").unwrap().classes.clone();
    assert!(kept.len() == 3 && s.known(&kept).is_none());
}

#[test]
fn what_cannot_be_is_said_before_anything_leaves() {
    let (st, at, _) = site();
    let mut w = open(&at);
    let p = w.open(None).unwrap();
    let no = |near: &str, what: What| w.plan(&p, &[edit(&p, near, what)]).remove(0).unwrap_err();
    assert_eq!(no("Hello", words("<img src=x>")), Cannot::Value);
    assert_eq!(no("<img", words("x")), Cannot::Kind);
    assert_eq!(no("Sun</h3>", words("x")), Cannot::Given);
    assert_eq!(no("Sun</h3>", What::Show(Some("cover".into()))), Cannot::Value);
    assert_eq!(no("Go</a>", What::Link("javascript:x".into())), Cannot::Value);
    assert_eq!(no("Hello", style(&[("--mine", "1")], Reach::Here)), Cannot::Kind);
    assert_eq!(no("<div class=\"w-dyn-list\"", What::Repeat { count: 5, by: "name".into(), down: true }), Cannot::Given);
    assert_eq!(no("Shared", What::Move { near: on(&p, "Hello"), side: Side::After }), Cannot::Kind);
    assert_eq!(no("<body", What::Remove), Cannot::Locked);
    refused(w.send(&p, &[edit(&p, "Hello", words("Fine")), edit(&p, "Go</a>", words("<table></table>"))]), "value");
    assert!(w.changes(false).unwrap().is_empty() && hold(&st).done.is_empty());
    // An account that may not write: all stays, and it is said.
    let id = send(&mut w, &p, &[edit(&p, "Hello", words("Ours"))]).remove(0);
    let was = holds(&st);
    hold(&st).fails.push(("set_text", Fail::Rights, 0));
    refused(w.publish(&id, false), "rights");
    assert_eq!(holds(&st), was);
    w.discard(&id).unwrap();
}

#[test]
fn several_gestures_make_one_change_and_can_come_to_nothing() {
    let (st, at, _) = site();
    let was = holds(&st);
    let mut w = open(&at);
    let p = w.open(None).unwrap();
    let id = send(&mut w, &p, &[edit(&p, "Go</a>", What::Copy)]);
    let p = w.open(None).unwrap();
    // The copy is changed before it is anywhere.
    let copy = {
        let h = p.html.as_ref().unwrap();
        let second = h.rfind(">Go</a>").unwrap();
        let tag = &h[h[..second].rfind('<').unwrap()..second];
        Origin::of(Some(tag.split("data-kalka-from=\"").nth(1).unwrap().split('"').next().unwrap()), None)
    };
    let on_copy = |what: What| Edit { on: copy.clone(), what };
    let more = send(&mut w, &p, &[on_copy(words("Come")), on_copy(style(&[("color", "red")], Reach::Here)), on_copy(What::Link("/x".into()))]);
    assert_eq!(id, more);
    w.publish(&id[0], false).unwrap();
    let home = hold(&st).online["/"].clone();
    assert!(home.contains("href=\"/x\" target=\"_blank\">Come</a>") && home.contains(">Go</a>"), "{home}");
    w.undo(&id[0], false).unwrap();
    assert_eq!(holds(&st), was);
    // Made, dressed, then taken away: nothing is left of it.
    let p = w.open(None).unwrap();
    send(&mut w, &p, &[edit(&p, "Go</a>", What::Copy)]);
    let p = w.open(None).unwrap();
    send(&mut w, &p, &[on_copy(style(&[("color", "red")], Reach::Here))]);
    let p = w.open(None).unwrap();
    assert!(w.send(&p, &[on_copy(What::Remove)]).unwrap()[0].done.as_ref().unwrap().is_none());
    assert!(w.changes(false).unwrap().is_empty());
    // A page and what it shows of a content, each its own change.
    let p = w.open(None).unwrap();
    let field = Edit { on: Origin::Field { item: "posts/i1".into(), field: "name".into() }, what: words("Moon") };
    assert_eq!(send(&mut w, &p, &[field, edit(&p, "Hello", words("Ours"))]).len(), 2);
    let html = w.open(None).unwrap().html.unwrap();
    assert!(html.contains("posts/i1#name\">Moon<") && html.contains(">Ours<"));
}

#[test]
fn a_page_of_two_hundred_elements_is_read_and_changed_in_few_questions() {
    let (st, at, asked) = site();
    {
        let mut s = hold(&st);
        let cards = s.trees.get_mut(HOME).unwrap().find("cards").unwrap();
        cards.below.extend((0..200).map(|i| n(&format!("m{i}"), "Block", vec![n(&format!("m{i}-h"), "Heading", vec![t(&format!("m{i}-t"), &format!("Many {i}"))]).tag("h3")]).tag("div").class("card")));
        s.publish()
    }
    let mut w = open(&at);
    w.site().unwrap();
    let count = || asked.lock().unwrap().len();
    let from = count();
    let p = w.open(None).unwrap();
    assert!(p.parts[PAGE].pieces.len() > 400);
    assert!(count() - from < 25, "{}", count() - from);
    let edits: Vec<Edit> = (0..200).map(|i| edit(&p, &format!("Many {i}<"), words(&format!("New {i}")))).collect();
    let since = std::time::Instant::now();
    let id = send(&mut w, &p, &edits).remove(0);
    let from = count();
    w.publish(&id, false).unwrap();
    assert!(count() - from < 230 && since.elapsed().as_secs() < 60, "{} {:?}", count() - from, since.elapsed());
    assert_eq!(hold(&st).online["/"].matches("New ").count(), 200);
}
#[test]
fn an_icon_goes_with_what_is_drawn() {
    let (st, at, _) = site();
    let mut w = open(&at);
    let p = w.open(None).unwrap();
    let icon = New::Drawing { svg: "<svg viewBox=\"0 0 2 2\"><path d=\"M0 0h2\" stroke=\"currentColor\"/></svg>".into(), style: vec![].into() };
    let new = New::Box { name: "Hero".into(), link: String::new(), style: vec![].into(), inner: vec![icon] };
    let id = send(&mut w, &p, &[edit(&p, "Two</h3>", What::Add { new: vec![new], side: Side::After })]).remove(0);
    w.publish(&id, false).unwrap();
    assert!(hold(&st).online["/"].contains("https://cdn/sent.png"));
}
#[test]
fn serves_the_screens_of_the_app() {
    common::stays(|| site())
}
