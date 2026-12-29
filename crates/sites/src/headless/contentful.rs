// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Contentful, by its Content Management API. An entry is flat: each field has a value for each language, and a page is
//! made of entries that name each other. Everything has a version, which writing has to know.
use super::door::Door;
use super::rich::Dialect;
use super::{Block, Cms, Doc, Kind, Layout, PER_PAGE, Place, Slot, chosen, fresh, instant, items, itself, lets, no, number, stamped, usual, usual_raw};
use crate::book::About;
use crate::model::*;
use crate::webflow::slug;
use crate::{Trouble, s};
use kalka_net::{Net, Verb, encoded};
use serde_json::{Map, Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

const HOSTS: [&str; 4] = ["api.contentful.com", "api.eu.contentful.com", "upload.contentful.com", "upload.eu.contentful.com"];
const AT_ONCE: usize = 100;
/// Before the number of a picture: an entry can have the same.
const ASSET: &str = "asset/";
/// How often one looks whether a picture is ready.
const READY: usize = 60;

pub struct Contentful {
    door: Door,
    uploads: Door,
    space: String,
    env: String,
    types: BTreeMap<String, Json>,
    /// The first is the one contents are written in.
    tongues: Vec<(String, String)>,
}
impl Contentful {
    pub fn new(net: &Net, home: Option<&str>, space: &str, env: &str, token: String, europe: bool) -> Result<Contentful, Trouble> {
        let env = if env.trim().is_empty() { "master" } else { env.trim() };
        let space = space.trim();
        if space.is_empty() || ![space, env].iter().all(|n| n.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)) && !n.starts_with('.')) {
            return no("value");
        }
        let host = |n: usize| home.map_or_else(|| format!("https://{}", HOSTS[n + europe as usize]), Into::into);
        let token = format!("Bearer {token}");
        let mut door = Door::new(net, &host(0), &HOSTS, token.clone())?;
        door.always.push(("content-type", "application/vnd.contentful.management.v1+json".into()));
        Ok(Contentful { door, uploads: Door::new(net, &host(2), &HOSTS, token)?, space: space.into(), env: env.into(), types: BTreeMap::new(), tongues: vec![] })
    }
    fn at(&self, path: &str) -> String {
        format!("/spaces/{}/environments/{}/{path}", self.space, self.env)
    }
    fn first(&self) -> &str {
        self.tongues.first().map_or("en-US", |t| &t.0)
    }
    fn some(&self, what: &str, ids: &[String]) -> Result<Vec<Json>, Trouble> {
        let mut out = vec![];
        for some in ids.chunks(AT_ONCE) {
            let with = some.iter().map(|i| encoded(i)).collect::<Vec<_>>().join(",");
            out.extend(self.door.get(&self.at(&format!("{what}?sys.id[in]={with}&limit={AT_ONCE}")))?.body["items"].as_array().cloned().unwrap_or_default())
        }
        Ok(out)
    }
    fn kind_of(&self, e: &Json) -> String {
        s(&e["sys"]["contentType"]["sys"]["id"])
    }
    fn title(&self, e: &Json) -> String {
        let f = s(&self.types.get(&self.kind_of(e)).unwrap_or(&Json::Null)["displayField"]);
        s(&e["fields"][&f][self.first()])
    }
    fn doc(&self, e: Json, public: Option<&Json>) -> Doc {
        let fields = if e["fields"].is_object() { e["fields"].clone() } else { json!({}) };
        let online = e["sys"]["publishedVersion"].is_number();
        // The field that holds the end of its address: the tool does not say which it is.
        let path = self.types.get(&self.kind_of(&e)).and_then(|t| t["fields"].as_array()).into_iter().flatten().find(|f| f["type"] == "Symbol" && f["id"].as_str().is_some_and(|i| i.to_lowercase().contains("slug")));
        let path = path.and_then(|f| fields[s(&f["id"])][self.first()].as_str()).map(String::from);
        Doc {
            id: s(&e["sys"]["id"]),
            list: self.kind_of(&e),
            title: self.title(&e),
            path,
            version: s(&e["sys"]["version"]),
            online,
            // Published and saved again as it was, it has nothing new.
            beside: online && moved(&e) && public.is_none_or(|p| p["fields"] != fields),
            archived: e["sys"]["archivedVersion"].is_number(),
            content: fields,
            more: e["metadata"].clone(),
            ..Doc::default()
        }
    }
    fn kind(f: &Json, raw: &Json) -> Kind {
        let of = |v: &Json| match (v["linkType"].as_str(), rule(v, "linkMimetypeGroup")) {
            (Some("Asset"), Some(m)) if !m.as_array().is_some_and(|m| m.iter().any(|m| m == "image")) => Kind::Other,
            (Some("Asset"), _) => Kind::Picture,
            (Some("Entry"), _) => Kind::Items { one: true },
            _ => Kind::Other,
        };
        match f["type"].as_str().unwrap_or_default() {
            "Symbol" | "Text" if rule(f, "in").is_some() => Kind::Choice,
            "Symbol" | "Text" => Kind::Text,
            "RichText" => Kind::Rich(Dialect::Contentful, json!({ "marks": rule(f, "enabledMarks"), "nodes": rule(f, "enabledNodeTypes") })),
            "Integer" => Kind::Number { words: false, whole: true },
            "Number" => Kind::Number { words: false, whole: false },
            "Boolean" => Kind::Yes,
            "Date" if raw.as_str().is_some_and(|d| d.len() == 10) => Kind::Day,
            "Date" => Kind::Moment,
            "Link" => of(f),
            "Array" if f["items"]["type"] == "Symbol" => Kind::Several,
            "Array" => match of(&f["items"]) {
                Kind::Picture => Kind::Pictures,
                Kind::Items { .. } => Kind::Items { one: false },
                k => k,
            },
            _ => Kind::Other,
        }
    }
    fn link(id: &str, kind: &str) -> Json {
        json!({ "sys": { "type": "Link", "linkType": kind, "id": id } })
    }
    /// Writes one, and gives its new version.
    fn put(&self, path: &str, version: u64, body: Option<&Json>) -> Result<u64, Trouble> {
        let v = self.door.ask(Verb::PUT, &self.at(path), &[("x-contentful-version", version.to_string())], body)?;
        Ok(v.body["sys"]["version"].as_u64().unwrap_or(version + 1))
    }
}
/// It was written since it was published.
fn moved(e: &Json) -> bool {
    let n = |f: &str| e["sys"][f].as_u64().unwrap_or(0);
    n("version") > n("publishedVersion") + 1
}
/// What a validation of a field says, on it or on what its list is made of.
fn rule(f: &Json, name: &str) -> Option<Json> {
    let all = f["validations"].as_array().into_iter().chain(f["items"]["validations"].as_array()).flatten();
    all.filter_map(|v| v.get(name)).find(|v| !v.is_null()).cloned()
}
fn ids(raw: &Json) -> Vec<String> {
    let one = |v: &Json| v["sys"]["id"].as_str().map(String::from);
    if let Some(all) = raw.as_array() { all.iter().filter_map(one).collect() } else { one(raw).into_iter().collect() }
}
/// The marks and the kinds of nodes of a text.
fn used(v: &Json, marks: &mut BTreeSet<String>, nodes: &mut BTreeSet<String>) {
    if let Some(n) = v["nodeType"].as_str().filter(|n| !matches!(*n, "document" | "paragraph" | "text" | "list-item" | "table-row" | "table-cell" | "table-header-cell")) {
        nodes.insert(n.into());
    }
    marks.extend(v["marks"].as_array().into_iter().flatten().map(|m| s(&m["type"])));
    v["content"].as_array().into_iter().flatten().for_each(|v| used(v, marks, nodes))
}

impl Cms for Contentful {
    fn name(&self) -> &'static str {
        "contentful"
    }
    fn key(&self) -> &'static str {
        "sys"
    }
    fn net(&self) -> &Net {
        self.door.net()
    }
    fn place(&mut self) -> Result<Place, Trouble> {
        let space = self.door.get(&format!("/spaces/{}", self.space))?.body;
        let locales = self.door.get(&self.at("locales?limit=1000"))?.body;
        let mut all: Vec<&Json> = locales["items"].as_array().into_iter().flatten().filter(|l| l["contentManagementApi"] != false).collect();
        all.sort_by_key(|l| l["default"] != true);
        self.tongues = all.iter().map(|l| (s(&l["code"]), s(&l["name"]))).collect();
        let types = self.door.get(&self.at("content_types?limit=1000"))?.body;
        self.types = types["items"].as_array().into_iter().flatten().map(|t| (s(&t["sys"]["id"]), t.clone())).collect();
        let mut lists = vec![];
        for (id, t) in &self.types {
            let v = self.door.get(&self.at(&format!("entries?content_type={}&sys.archivedAt[exists]=false&select=sys.id&limit=1", encoded(id))))?.body;
            lists.push(List { id: id.clone(), name: s(&t["name"]), count: v["total"].as_u64().unwrap_or(0) as usize, grows: true })
        }
        let tongues = if self.tongues.len() > 1 { self.tongues.clone() } else { vec![] };
        // The token has the rights of whoever made it, and does not say them.
        Ok(Place { name: s(&space["name"]), address: String::new(), tongues, lists, may: May { write: true, publish: true, upload: true, restyle: false } })
    }
    fn rows(&mut self, list: &str, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        let mut path = format!("entries?content_type={}&sys.archivedAt[exists]=false&order=-sys.updatedAt&limit={PER_PAGE}&skip={}", encoded(list), (page - 1) * PER_PAGE);
        if !search.is_empty() {
            path.push_str(&format!("&query={}", encoded(search)))
        }
        let v = self.door.get(&self.at(&path))?.body;
        let brief = |e: &Json| {
            let d = self.doc(e.clone(), None);
            Brief { id: d.id, title: d.title, draft: !d.online, address: d.path.unwrap_or_default(), ..Brief::default() }
        };
        Ok((v["items"].as_array().into_iter().flatten().map(brief).collect(), v["total"].as_u64().unwrap_or(0) as usize))
    }
    fn read(&mut self, ids: &[String]) -> Result<Vec<Doc>, Trouble> {
        let ids: Vec<String> = ids.iter().filter(|i| !i.starts_with(ASSET)).cloned().collect();
        let all = self.some("entries", &ids)?;
        // Saved again since they were published: only what is online says whether anything in them is new.
        let doubt: Vec<String> = all.iter().filter(|e| e["sys"]["publishedVersion"].is_number() && moved(e)).map(|e| s(&e["sys"]["id"])).collect();
        let public = self.some("public/entries", &doubt)?;
        Ok(all.into_iter().map(|e| { let p = public.iter().find(|p| p["sys"]["id"] == e["sys"]["id"]); self.doc(e, p) }).collect())
    }
    fn layout(&self, content: &Json, list: &str, tongue: Option<&str>) -> Layout {
        let mut out = Layout::default();
        let Some(t) = self.types.get(list) else { return out };
        for f in t["fields"].as_array().into_iter().flatten().filter(|f| f["deleted"] != true) {
            let id = s(&f["id"]);
            let own = tongue.filter(|_| f["localized"] == true);
            let at = format!("{id}/{}", own.unwrap_or(self.first()));
            let raw = &content[&id][own.unwrap_or(self.first())];
            let mut kind = Contentful::kind(f, raw);
            // Shown twice in one list, an entry has no place of its own there.
            let list = super::keys(raw, "sys");
            if kind == (Kind::Items { one: false }) && raw.is_array() && list.is_none() {
                kind = Kind::Other
            }
            let mut slot = Slot::new(&at, &s(&f["name"]), kind);
            slot.field.fixed |= f["disabled"] == true || tongue.is_some() && own.is_none();
            // It can be empty in a language that falls back on another.
            slot.field.needed = f["required"] == true && own.is_none();
            slot.title = t["displayField"] == *id;
            if own.is_some() {
                slot.instead = format!("{id}/{}", self.first())
            }
            let size = if f["type"] == "Array" { f["validations"].as_array().into_iter().flatten().find_map(|v| v.get("size")).cloned() } else { rule(f, "size") }.unwrap_or_default();
            let most = number(&size["max"]).map(|m| m as usize);
            match &mut slot.field.value {
                Value::Text(_) => slot.field.most = most.or(Some(if f["type"] == "Symbol" { 256 } else { 50_000 })),
                Value::Number(_) => {
                    let r = rule(f, "range").unwrap_or_default();
                    (slot.field.least, slot.field.greatest) = (number(&r["min"]), number(&r["max"]))
                }
                Value::Choice(_, all) | Value::Several(_, all) => {
                    *all = rule(f, "in").map_or_else(|| itself(raw), |v| itself(&v));
                    slot.field.most = most
                }
                Value::Items(_) => {
                    slot.field.from = rule(f, "linkContentType").map(|v| if v.is_string() { vec![s(&v)] } else { v.as_array().into_iter().flatten().map(s).collect() }).unwrap_or_default();
                    slot.field.most = most.or((slot.kind == Kind::Items { one: true }).then_some(1))
                }
                Value::Pictures(_) => slot.field.most = most,
                _ => {}
            }
            if slot.kind == (Kind::Items { one: false }) {
                out.blocks.extend(list.into_iter().flatten().map(|k| Block { at: format!("{at}/[{k}]"), kind: "entry".into(), name: String::new(), item: k }))
            }
            out.slots.push(slot)
        }
        out
    }
    fn names(&self, kind: &Kind, raw: &Json) -> Vec<String> {
        match kind {
            Kind::Items { .. } => ids(raw),
            Kind::Picture | Kind::Pictures => ids(raw).into_iter().map(|i| format!("{ASSET}{i}")).collect(),
            _ => vec![],
        }
    }
    fn called(&mut self, ids: &[String]) -> Result<BTreeMap<String, About>, Trouble> {
        let (assets, entries): (Vec<String>, Vec<String>) = ids.iter().cloned().partition(|i| i.starts_with(ASSET));
        let assets: Vec<String> = assets.iter().map(|a| a[ASSET.len()..].into()).collect();
        let mut out: BTreeMap<String, About> = self.some("entries", &entries)?.iter().map(|e| (s(&e["sys"]["id"]), About { title: self.title(e), ..About::default() })).collect();
        for a in self.some("assets", &assets)? {
            let first = |f: &str| {
                let all = &a["fields"][f];
                if all[self.first()].is_null() { all.as_object().and_then(|o| o.values().next()).cloned().unwrap_or_default() } else { all[self.first()].clone() }
            };
            let url = s(&first("file")["url"]);
            let address = if url.starts_with("//") { format!("https:{url}") } else { url };
            out.insert(format!("{ASSET}{}", s(&a["sys"]["id"])), About { title: s(&first("title")), address, alt: s(&first("description")) });
        }
        Ok(out)
    }
    fn value(&self, kind: &Kind, like: &Value, raw: &Json, about: &BTreeMap<String, About>) -> (Value, usize) {
        let there = |i: &String| about.get(i).map(|a| There { id: i.clone(), address: a.address.clone(), alt: a.alt.clone() });
        let v = match kind {
            Kind::Moment => Value::Moment(instant(&s(raw))),
            Kind::Picture => {
                let all = self.names(kind, raw);
                let p = all.first().and_then(there);
                let lost = (p.is_none() && !all.is_empty()) as usize;
                return (Value::Picture(p), lost);
            }
            Kind::Pictures => {
                let all = self.names(kind, raw);
                let its: Vec<There> = all.iter().filter_map(there).collect();
                let lost = all.len() - its.len();
                return (Value::Pictures(its), lost);
            }
            Kind::Items { .. } => return items(&ids(raw), about),
            _ => usual(kind, like, raw).unwrap_or_default(),
        };
        (v, 0)
    }
    fn raw(&self, kind: &Kind, was: &Json, v: &Value, about: &BTreeMap<String, About>) -> Option<Json> {
        // What a picture says is written on the picture, for all who show it.
        let one = |p: &There| Some(Contentful::link(p.id.strip_prefix(ASSET).filter(|_| about.get(&p.id).is_none_or(|a| a.alt == p.alt))?, "Asset"));
        Some(match (kind, v) {
            (Kind::Moment, Value::Moment(t)) => stamped(&s(was), t, "2026-01-01T00:00+00:00"),
            (Kind::Picture, Value::Picture(None)) => Json::Null,
            (Kind::Picture, Value::Picture(Some(p))) => one(p)?,
            (Kind::Pictures, Value::Pictures(all)) => {
                let lost = self.names(kind, was).into_iter().filter(|i| !about.contains_key(i)).map(|i| Contentful::link(&i[ASSET.len()..], "Asset"));
                Json::Array(all.iter().map(one).collect::<Option<Vec<_>>>()?.into_iter().chain(lost).collect())
            }
            (Kind::Items { one: true }, Value::Items(all)) => match all.as_slice() {
                [] => Json::Null,
                [i] => Contentful::link(&i.0, "Entry"),
                _ => return None,
            },
            (Kind::Items { one: false }, Value::Items(all)) => chosen(&ids(was), all, about).iter().map(|i| Contentful::link(i, "Entry")).collect(),
            (Kind::Rich(_, rules), Value::Rich(_)) => {
                let new = usual_raw(kind, was, v)?;
                let (mut marks, mut nodes) = ([BTreeSet::new(), BTreeSet::new()], [BTreeSet::new(), BTreeSet::new()]);
                for (i, t) in [was, &new].into_iter().enumerate() {
                    used(t, &mut marks[i], &mut nodes[i])
                }
                return (lets(&rules["marks"], &marks[0], &marks[1]) && lets(&rules["nodes"], &nodes[0], &nodes[1])).then_some(new);
            }
            // It has no empty words: the field is not there.
            _ => Some(usual_raw(kind, was, v)?).filter(|v| v != "").unwrap_or_default(),
        })
    }
    fn again(&self, block: &Json) -> Json {
        block.clone()
    }
    fn write(&mut self, was: &Doc, content: &Json, _: Option<&Json>, online: bool) -> Result<(), Trouble> {
        let path = format!("entries/{}", was.id);
        let mut version = was.version.parse().unwrap_or(0);
        let whole = |content: &Json| {
            // A field with no language left is a field that is not there.
            let fields: Map<String, Json> = content.as_object().into_iter().flatten().filter(|(_, v)| v.as_object().is_none_or(|v| !v.is_empty())).map(|(n, v)| (n.clone(), v.clone())).collect();
            let mut body = json!({ "fields": fields });
            if was.more.is_object() {
                body["metadata"] = was.more.clone()
            }
            body
        };
        let changes = *content != was.content;
        if changes {
            version = self.put(&path, version, Some(&whole(content)))?
        }
        if online
            && let Err(e) = self.put(&format!("{path}/published"), version, None)
        {
            // Contentful only checks a content when it goes online: it is put back as it was, unless the line broke and
            // nothing says what was done.
            if changes && matches!(&e, Trouble::Refused(c, _) if c != "later" && c != "version") {
                let back = self.put(&path, version, Some(&whole(&was.content)))?;
                if was.online && !was.beside {
                    let _ = self.put(&format!("{path}/published"), back, None);
                }
            }
            return Err(e);
        }
        if was.online && !online {
            self.door.ask(Verb::DELETE, &self.at(&format!("{path}/published")), &[], None)?;
        }
        Ok(())
    }
    fn make(&mut self, list: &str, title: &str) -> Result<String, Trouble> {
        let t = self.types.get(list).cloned().unwrap_or_default();
        let mut fields = Map::new();
        if let Some(f) = t["displayField"].as_str() {
            fields.insert(f.into(), json!({ self.first(): title }));
        }
        if t["fields"].as_array().into_iter().flatten().any(|f| f["id"] == "slug" && f["type"] == "Symbol") && t["displayField"] != "slug" {
            fields.insert("slug".into(), json!({ self.first(): slug(title) }));
        }
        let v = self.door.ask(Verb::POST, &self.at("entries"), &[("x-contentful-content-type", list.into())], Some(&json!({ "fields": fields })))?.body;
        v["sys"]["id"].as_str().map_or_else(|| no("gone"), |i| Ok(i.into()))
    }
    fn erase(&mut self, doc: &Doc) -> Result<(), Trouble> {
        self.door.ask(Verb::DELETE, &self.at(&format!("entries/{}", doc.id)), &[("x-contentful-version", doc.version.clone())], None).map(drop)
    }
    fn upload(&mut self, name: &str, kind: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        let up = self.uploads.bytes(Verb::POST, &format!("/spaces/{}/uploads", self.space), &[], Some(("application/octet-stream", bytes.into())))?.body;
        let from = Contentful::link(&s(&up["sys"]["id"]), "Upload");
        let l = self.first().to_string();
        let mut fields = json!({ "title": { &l: name.rsplit_once('.').map_or(name, |n| n.0) }, "file": { &l: { "contentType": kind, "fileName": name, "uploadFrom": from } } });
        if !alt.is_empty() {
            fields["description"] = json!({ &l: alt })
        }
        let id = format!("kalka{}", fresh());
        self.door.ask(Verb::PUT, &self.at(&format!("assets/{id}")), &[], Some(&json!({ "fields": fields })))?;
        self.put(&format!("assets/{id}/files/{l}/process"), 1, None)?;
        for _ in 0..READY {
            let a = self.door.get(&self.at(&format!("assets/{id}")))?.body;
            if let Some(u) = a["fields"]["file"][&l]["url"].as_str() {
                // A page only shows those that are published.
                self.put(&format!("assets/{id}/published"), a["sys"]["version"].as_u64().unwrap_or(2), None)?;
                return Ok(There { id: format!("{ASSET}{id}"), address: if u.starts_with("//") { format!("https:{u}") } else { u.into() }, alt: alt.into() });
            }
            if self.door.net().is_stopped() {
                return Err(kalka_net::Error::Stopped.into());
            }
            kalka_here::thread::sleep(Duration::from_millis(250))
        }
        no("later")
    }
}
