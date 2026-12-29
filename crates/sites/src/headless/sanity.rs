// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Sanity, by its HTTP API. A content is a document, and what waits for it is another one beside, `drafts.` and its
//! number: Kalka writes what it changes in both, so that nobody's draft is lost, nor put online. What fields there are
//! is said by the schema the developers deployed; without one, by the documents themselves.
use super::door::Door;
use super::rich::Dialect;
use super::{Block, Cms, Doc, Kind, Layout, PER_PAGE, Place, Slot, chosen, fresh, instant, items, itself, lets, no, number, spoken, stamped, under, usual, usual_raw, uuid};
use crate::book::About;
use crate::model::*;
use crate::webflow::slug;
use crate::{Trouble, s};
use kalka_net::{Net, Verb, encoded};
use serde_json::{Map, Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};

const HOSTS: [&str; 2] = ["*.api.sanity.io", "api.sanity.io"];
const VERSION: &str = "/v2025-02-19";
const DRAFTS: &str = "drafts.";
/// How many documents tell what fields a kind of them has, when nothing else does.
const SAMPLE: usize = 30;
const DEEP: usize = 12;
/// What the title of a document is called, when no schema says it.
const TITLES: [&str; 5] = ["title", "name", "label", "heading", "headline"];

pub struct Sanity {
    door: Door,
    /// The one of the projects, which has the schemas.
    all: Door,
    project: String,
    dataset: String,
    types: BTreeMap<String, Json>,
}
impl Sanity {
    pub fn new(net: &Net, home: Option<&str>, project: &str, dataset: &str, token: String) -> Result<Sanity, Trouble> {
        let (project, dataset) = (project.trim(), dataset.trim());
        let good = |n: &str, more: &[u8]| !n.is_empty() && n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || more.contains(&b));
        if !good(project, b"-") || !good(dataset, b"-_~") {
            return no("value");
        }
        let token = format!("Bearer {token}");
        let door = Door::new(net, &home.map_or_else(|| format!("https://{project}.api.sanity.io"), Into::into), &HOSTS, token.clone())?;
        let all = Door::new(net, home.unwrap_or("https://api.sanity.io"), &HOSTS, token)?;
        Ok(Sanity { door, all, project: project.into(), dataset: dataset.into(), types: BTreeMap::new() })
    }
    /// Asks in its language, with what the question names by `$`. `perspective` is `raw` for what is there, `drafts` for
    /// what will be.
    fn ask(&self, query: &str, with: Json, perspective: &str) -> Result<Json, Trouble> {
        let path = format!("{VERSION}/data/query/{}?perspective={perspective}", self.dataset);
        Ok(self.door.ask(Verb::POST, &path, &[], Some(&json!({ "query": query, "params": with })))?.body["result"].take())
    }
    fn change(&self, all: Json, dry: bool) -> Result<(), Trouble> {
        let path = format!("{VERSION}/data/mutate/{}?visibility=sync{}", self.dataset, if dry { "&dryRun=true" } else { "" });
        match self.door.ask(Verb::POST, &path, &[], Some(&json!({ "mutations": all }))) {
            // Others name it: their reference would lead nowhere.
            Err(Trouble::Refused(c, why)) if c == "version" && why.contains("reference") => Err(Trouble::Refused("state".into(), why)),
            v => v.map(drop),
        }
    }
    /// The schemas its developers deployed, one for each of their workspaces.
    fn schemas(&self) -> Result<Vec<Json>, Trouble> {
        let v = match self.all.get(&format!("/v2025-03-01/projects/{}/datasets/{}/schemas", self.project, self.dataset)) {
            Ok(v) => v.body,
            // None there, or none this token may see.
            Err(Trouble::Refused(..) | Trouble::Over) => return Ok(vec![]),
            Err(e) => return Err(e),
        };
        let all = if v.is_array() { v } else { v["schemas"].clone() };
        let types = |s: &Json| match &s["schema"] {
            Json::String(t) => serde_json::from_str::<Json>(t).ok(),
            v => Some(v.clone()),
        };
        Ok(all.as_array().into_iter().flatten().filter_map(types).flat_map(|t| t.as_array().cloned().unwrap_or_default()).collect())
    }
    /// A type with all it takes from the one it is made from.
    fn resolved(&self, def: &Json) -> Json {
        let mut def = def.clone();
        for _ in 0..DEEP {
            let Some(up) = def["type"].as_str().and_then(|t| self.types.get(t)) else { break };
            let mut whole = up.clone();
            if whole["type"] == def["type"] {
                break;
            }
            for (n, v) in def.as_object().into_iter().flatten().filter(|(n, _)| *n != "type") {
                whole[n] = v.clone()
            }
            // Named, its objects say which type they are.
            if whole["is"].is_null() {
                whole["is"] = def["type"].clone()
            }
            def = whole
        }
        def
    }
    /// The type of an entry of a list.
    fn of(&self, def: &Json, entry: &Json) -> Json {
        let all: Vec<Json> = def["of"].as_array().into_iter().flatten().map(|d| self.resolved(d)).collect();
        let named = |d: &&Json| [&d["name"], &d["is"], &d["type"]].iter().any(|n| n.is_string() && **n == entry["_type"]);
        match (all.iter().find(named), all.as_slice()) {
            (Some(d), _) => d.clone(),
            (None, [one]) if entry["_type"].is_null() => one.clone(),
            _ => guessed(entry),
        }
    }
    fn kind(&self, def: &Json, raw: &Json) -> Kind {
        let of: Vec<Json> = def["of"].as_array().into_iter().flatten().map(|d| self.resolved(d)).collect();
        let list = |t: &str| !of.is_empty() && of.iter().all(|d| d["type"] == t);
        let chosen = def["options"]["list"].as_array().is_some_and(|l| !l.is_empty());
        match def["type"].as_str().unwrap_or_default() {
            "string" if chosen => Kind::Choice,
            "string" | "text" | "email" => Kind::Text,
            "url" => Kind::Link,
            "slug" => Kind::Slug,
            "number" if !chosen => Kind::Number { words: false, whole: false },
            "boolean" => Kind::Yes,
            "date" => Kind::Day,
            "datetime" => Kind::Moment,
            "image" => Kind::Picture,
            "reference" => Kind::Items { one: true },
            "array" if of.iter().any(|d| d["type"] == "block") => {
                let block = of.iter().find(|d| d["type"] == "block").cloned().unwrap_or_default();
                let names = |l: &Json| l.as_array().map(|l| l.iter().map(|v| if v.is_string() { v.clone() } else { v["value"].clone() }).collect::<Json>()).unwrap_or_default();
                let marks = names(&block["marks"]["decorators"]);
                Kind::Rich(Dialect::Sanity, json!({ "styles": names(&block["styles"]), "lists": names(&block["lists"]), "marks": marks }))
            }
            // An entry with no key cannot be told from the others.
            "array" if raw.as_array().is_some_and(|a| a.iter().any(Json::is_object)) && super::keys(raw, "_key").is_none() => Kind::Other,
            "array" if list("reference") => Kind::Items { one: false },
            "array" if list("image") => Kind::Pictures,
            "array" if list("string") => Kind::Several,
            "array" if !of.is_empty() && !of.iter().any(|d| matches!(d["type"].as_str(), Some("string" | "text" | "url" | "number" | "boolean" | "date" | "datetime"))) => Kind::Blocks,
            _ => Kind::Other,
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn walk(&self, def: &Json, v: &Json, at: &str, up: &str, fixed: bool, deep: usize, out: &mut Layout) {
        if deep > DEEP {
            return;
        }
        for f in def["fields"].as_array().into_iter().flatten() {
            let n = s(&f["name"]);
            if n.is_empty() || n.starts_with('_') || n.contains('/') || matches!(def["type"].as_str(), Some("image" | "file")) && matches!(n.as_str(), "asset" | "hotspot" | "crop" | "media" | "alt") {
                continue;
            }
            let f = self.resolved(f);
            let place = if at.is_empty() { n.clone() } else { format!("{at}/{n}") };
            let raw = &v[&n];
            let title = f["title"].as_str().filter(|t| !t.is_empty()).map_or_else(|| spoken(&n), Into::into);
            let name = under(up, &title);
            let fixed = fixed || f["readOnly"] == true || f["hidden"] == true;
            if f["type"] == "object" || f["type"] == "document" {
                // One that has a name says it in each: Kalka does not make it from nothing.
                self.walk(&f, raw, &place, &name, fixed || raw.is_null() && f["is"].is_string(), deep + 1, out);
                continue;
            }
            let kind = self.kind(&f, raw);
            let mut slot = Slot::new(&place, &name, kind);
            slot.field.fixed |= fixed;
            slot.field.needed = asked(&f, "presence").is_some_and(|p| p == "required");
            slot.title = at.is_empty() && def["title_at"] == *n;
            let (least, most) = (asked(&f, "min").and_then(|m| number(&m)), asked(&f, "max").and_then(|m| number(&m)));
            match &mut slot.field.value {
                Value::Text(_) | Value::Pictures(_) => slot.field.most = most.map(|m| m as usize),
                Value::Number(_) => (slot.field.least, slot.field.greatest) = (least, most),
                Value::Choice(_, all) | Value::Several(_, all) => {
                    let given = f["options"]["list"].as_array().or(f["of"][0]["options"]["list"].as_array());
                    *all = given.map_or_else(|| itself(raw), |l| l.iter().map(|o| if o.is_string() { (s(o), s(o)) } else { (s(&o["value"]), s(&o["title"])) }).collect());
                    slot.field.most = most.map(|m| m as usize)
                }
                Value::Items(_) => {
                    let to = |d: &Json| d["to"].as_array().cloned().unwrap_or_else(|| if d["to"].is_object() { vec![d["to"].clone()] } else { vec![] });
                    let all = if f["type"] == "reference" { to(&f) } else { f["of"].as_array().into_iter().flatten().flat_map(|d| to(&self.resolved(d))).collect() };
                    slot.field.from = all.iter().map(|t| s(&t["type"])).filter(|t| !t.is_empty()).collect();
                    slot.field.most = if f["type"] == "reference" { Some(1) } else { most.map(|m| m as usize) }
                }
                _ => {}
            }
            if slot.kind == Kind::Blocks {
                (slot.field.least, slot.field.most) = (least, most.map(|m| m as usize))
            }
            let kind = slot.kind.clone();
            out.slots.push(slot);
            match kind {
                Kind::Picture => self.walk(&f, raw, &place, &name, fixed || raw.is_null(), deep + 1, out),
                Kind::Items { one: false } => out.blocks.extend(raw.as_array().into_iter().flatten().map(|r| Block { at: format!("{place}/[{}]", s(&r["_key"])), kind: "reference".into(), name: String::new(), item: s(&r["_ref"]) })),
                Kind::Blocks => {
                    for b in raw.as_array().into_iter().flatten() {
                        let d = self.of(&f, b);
                        let kind = [&b["_type"], &d["name"], &d["type"]].iter().find_map(|t| t.as_str()).unwrap_or_default().to_string();
                        let title = d["title"].as_str().filter(|t| !t.is_empty()).map_or_else(|| spoken(&kind), Into::into);
                        let here = format!("{place}/[{}]", s(&b["_key"]));
                        out.blocks.push(Block { at: here.clone(), kind, name: title.clone(), item: String::new() });
                        // A lone picture or a link to another content, among sections, is only moved.
                        self.walk(&d, b, &here, &title, fixed, deep + 1, out)
                    }
                }
                _ => {}
            }
        }
    }
    fn address(&self, reference: &str) -> String {
        // `image-<name>-<width>x<height>-<kind>`
        match reference.strip_prefix("image-").and_then(|r| r.rsplit_once('-')) {
            Some((name, kind)) => format!("https://cdn.sanity.io/images/{}/{}/{name}.{kind}", self.project, self.dataset),
            None => String::new(),
        }
    }
    fn there(&self, v: &Json) -> Option<There> {
        let id = v["asset"]["_ref"].as_str().filter(|r| !r.is_empty())?;
        Some(There { id: id.into(), address: self.address(id), alt: s(&v["alt"]) })
    }
    fn image(was: &Json, p: &There) -> Option<Json> {
        if p.id.is_empty() {
            return None;
        }
        let mut new = if was.is_object() { was.clone() } else { json!({ "_type": "image" }) };
        if new["asset"]["_ref"] != *p.id {
            new["asset"] = json!({ "_type": "reference", "_ref": p.id });
            // They were about the other one.
            if let Some(o) = new.as_object_mut() {
                o.shift_remove("hotspot");
                o.shift_remove("crop");
            }
        }
        if s(&new["alt"]) != p.alt {
            new["alt"] = json!(p.alt)
        }
        Some(new)
    }
    /// Without what is not its content, but its state.
    fn content(v: &Json) -> Json {
        v.as_object().into_iter().flatten().filter(|(n, _)| !matches!(n.as_str(), "_id" | "_rev" | "_type" | "_createdAt" | "_updatedAt" | "_system")).map(|(n, v)| (n.clone(), v.clone())).collect()
    }
    fn title(&self, v: &Json) -> String {
        let own = self.types.get(&s(&v["_type"])).and_then(|t| t["title_at"].as_str()).and_then(|t| v[t].as_str());
        own.or_else(|| TITLES.iter().find_map(|t| v[*t].as_str())).unwrap_or_default().into()
    }
}
/// What a rule of a field asks for.
fn asked(f: &Json, flag: &str) -> Option<Json> {
    let groups = f["validation"].as_array().into_iter().flatten().filter(|g| !matches!(g["level"].as_str(), Some("warning" | "info")));
    groups.flat_map(|g| g["rules"].as_array().into_iter().flatten()).find(|r| r["flag"] == flag).map(|r| r["constraint"].clone())
}
/// The type a value seems to be of.
fn guessed(v: &Json) -> Json {
    match v {
        Json::String(t) => {
            let day = t.len() == 10 && t.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() });
            let moment = t.len() > 18 && t.as_bytes()[10] == b'T' && t.ends_with('Z') && t[..4].bytes().all(|b| b.is_ascii_digit());
            json!({ "type": if day { "date" } else if moment { "datetime" } else if t.starts_with("https://") || t.starts_with("http://") { "url" } else { "string" } })
        }
        Json::Bool(_) => json!({ "type": "boolean" }),
        Json::Number(_) => json!({ "type": "number" }),
        Json::Array(all) => {
            let mut of: Vec<Json> = vec![];
            for e in all {
                let mut d = guessed(e);
                if let Some(t) = e["_type"].as_str() {
                    d["name"] = json!(t)
                }
                match of.iter_mut().find(|o| o["name"] == d["name"] && o["type"] == d["type"]) {
                    Some(o) => merged(o, &d),
                    None => of.push(d),
                }
            }
            json!({ "type": "array", "of": of })
        }
        Json::Object(o) => {
            let t = match v["_type"].as_str() {
                Some(t @ ("slug" | "reference" | "block" | "file" | "geopoint")) => return json!({ "type": t }),
                _ if v["asset"]["_ref"].as_str().is_some_and(|r| r.starts_with("image-")) => "image",
                _ => "object",
            };
            let fields: Vec<Json> = o.iter().filter(|(n, _)| !n.starts_with('_')).map(|(n, v)| { let mut d = guessed(v); d["name"] = json!(n); d }).collect();
            json!({ "type": t, "fields": fields })
        }
        Json::Null => json!({ "type": "null" }),
    }
}
/// What another value adds to the type of the first ones.
fn merged(d: &mut Json, more: &Json) {
    if d["type"] == "null" || d["type"] == "date" && more["type"] == "string" || d["type"] == "url" && more["type"] == "string" {
        let name = d["name"].clone();
        *d = more.clone();
        d["name"] = name;
        return;
    }
    for list in ["fields", "of"] {
        for f in more[list].as_array().into_iter().flatten() {
            let Some(all) = d[list].as_array_mut() else { continue };
            match all.iter_mut().find(|a| a["name"] == f["name"] && (list == "fields" || a["type"] == f["type"])) {
                Some(a) => merged(a, f),
                None => all.push(f.clone()),
            }
        }
    }
}
fn refs(raw: &Json) -> Vec<String> {
    let one = |v: &Json| v["_ref"].as_str().filter(|r| !r.is_empty()).map(String::from);
    if let Some(all) = raw.as_array() { all.iter().filter_map(one).collect() } else { one(raw).into_iter().collect() }
}
fn used(v: &Json) -> [BTreeSet<String>; 3] {
    let mut out: [BTreeSet<String>; 3] = Default::default();
    for b in v.as_array().into_iter().flatten().filter(|b| b["_type"] == "block") {
        out[0].extend(b["style"].as_str().map(Into::into));
        out[1].extend(b["listItem"].as_str().map(Into::into));
        let links: Vec<&str> = b["markDefs"].as_array().into_iter().flatten().filter_map(|m| m["_key"].as_str()).collect();
        out[2].extend(b["children"].as_array().into_iter().flatten().flat_map(|c| c["marks"].as_array().into_iter().flatten()).filter_map(|m| m.as_str()).filter(|m| !links.contains(m)).map(Into::into))
    }
    out
}
/// What has to be written for a document to become another.
fn patch(id: &str, rev: &str, was: &Json, new: &Json) -> Option<Json> {
    let empty = Map::new();
    let (was, new) = (was.as_object().unwrap_or(&empty), new.as_object().unwrap_or(&empty));
    let set: Map<String, Json> = new.iter().filter(|(n, v)| was.get(*n) != Some(v)).map(|(n, v)| (n.clone(), v.clone())).collect();
    let unset: Vec<&String> = was.keys().filter(|n| !new.contains_key(*n)).collect();
    if set.is_empty() && unset.is_empty() {
        return None;
    }
    let mut p = json!({ "id": id, "ifRevisionID": rev });
    if !set.is_empty() {
        p["set"] = Json::Object(set)
    }
    if !unset.is_empty() {
        p["unset"] = json!(unset)
    }
    Some(json!({ "patch": p }))
}

impl Cms for Sanity {
    fn name(&self) -> &'static str {
        "sanity"
    }
    fn key(&self) -> &'static str {
        "_key"
    }
    fn net(&self) -> &Net {
        self.door.net()
    }
    fn place(&mut self) -> Result<Place, Trouble> {
        let names = self.ask("array::unique(*[!(_type match \"system.*\") && !(_type match \"sanity.*\")]._type)", json!({}), "raw")?;
        let mut names: BTreeSet<String> = names.as_array().into_iter().flatten().map(s).filter(|t| !t.starts_with("system.") && !t.starts_with("sanity.") && !t.starts_with("assist.") && !t.contains('"')).collect();
        self.types = BTreeMap::new();
        for t in self.schemas()? {
            let n = s(&t["name"]);
            if t["type"] == "document" && !n.starts_with("sanity.") && !n.starts_with("assist.") {
                names.insert(n.clone());
            }
            // The same one in two workspaces: the first is the main one.
            self.types.entry(n).or_insert(t);
        }
        let lost: Vec<&String> = names.iter().filter(|n| !self.types.contains_key(*n)).collect();
        for some in lost.chunks(20) {
            let each: Vec<String> = some.iter().map(|n| format!("{}: *[_type == {}][0...{SAMPLE}]", json!(n), json!(n))).collect();
            let v = self.ask(&format!("{{{}}}", each.join(", ")), json!({}), "raw")?;
            for (n, docs) in v.as_object().into_iter().flatten() {
                let mut t = json!({ "type": "object", "fields": [] });
                for d in docs.as_array().into_iter().flatten() {
                    merged(&mut t, &guessed(&Sanity::content(d)))
                }
                (t["type"], t["name"]) = (json!("document"), json!(n));
                self.types.insert(n.clone(), t);
            }
        }
        for t in self.types.values_mut().filter(|t| t["type"] == "document") {
            let words = |n: &str| t["fields"].as_array().into_iter().flatten().any(|f| f["name"] == n && matches!(f["type"].as_str(), Some("string" | "text")));
            let first = t["fields"].as_array().into_iter().flatten().find(|f| f["type"] == "string").and_then(|f| f["name"].as_str());
            let title = t["preview"]["select"]["title"].as_str().filter(|n| words(n)).or_else(|| TITLES.into_iter().find(|n| words(n))).or(first).map(String::from);
            t["title_at"] = json!(title)
        }
        let each: Vec<String> = names.iter().map(|n| format!("{}: count(*[_type == {}])", json!(n), json!(n))).collect();
        let counts = if each.is_empty() { Json::Null } else { self.ask(&format!("{{{}}}", each.join(", ")), json!({}), "drafts")? };
        let lists = names.iter().map(|n| {
            let title = self.types.get(n).and_then(|t| t["title"].as_str()).filter(|t| !t.is_empty()).map_or_else(|| spoken(n), Into::into);
            List { id: n.clone(), name: title, count: counts[n].as_u64().unwrap_or(0) as usize, grows: self.types.contains_key(n) }
        });
        let lists = lists.collect();
        // A token that only reads is told by a change that is not made.
        let write = match self.change(json!([{ "create": { "_id": format!("{DRAFTS}kalka-{}", fresh()), "_type": "kalka.trial" } }]), true) {
            Ok(()) => true,
            Err(Trouble::Refused(c, _)) if c == "rights" => false,
            Err(e) => return Err(e),
        };
        Ok(Place { name: self.project.clone(), address: String::new(), tongues: vec![], lists, may: May { write, publish: write, upload: write, restyle: false } })
    }
    fn rows(&mut self, list: &str, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        let t = self.types.get(list).cloned().unwrap_or_default();
        let title = t["title_at"].as_str().filter(|t| t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')).unwrap_or("title");
        let image = t["fields"].as_array().into_iter().flatten().find(|f| self.resolved(f)["type"] == "image").and_then(|f| f["name"].as_str()).filter(|t| t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')).unwrap_or("image");
        let which = format!("*[_type == $type{}]", if search.is_empty() { String::new() } else { format!(" && {title} match $words") });
        let words = format!("{}*", search.trim_end_matches('*'));
        let from = (page - 1) * PER_PAGE;
        let query = format!("{{\"all\": count({which}), \"some\": {which} | order(_updatedAt desc) [{from}...{}] {{ _id, _type, \"said\": {title}, \"image\": {image}, \"slug\": slug.current }}}}", from + PER_PAGE);
        let v = self.ask(&query, json!({ "type": list, "words": words }), "drafts")?;
        let id = |v: &Json| s(&v["_id"]).trim_start_matches(DRAFTS).to_string();
        let ids: Vec<String> = v["some"].as_array().into_iter().flatten().map(id).collect();
        let online = if ids.is_empty() { Json::Null } else { self.ask("*[_id in $ids]._id", json!({ "ids": ids }), "raw")? };
        let brief = |v: &Json| {
            let id = id(v);
            let draft = !online.as_array().is_some_and(|o| o.iter().any(|o| *o == *id));
            Brief { draft, title: s(&v["said"]), picture: self.there(&v["image"]).map(|p| p.address).unwrap_or_default(), address: s(&v["slug"]), id, ..Brief::default() }
        };
        Ok((v["some"].as_array().into_iter().flatten().map(brief).collect(), v["all"].as_u64().unwrap_or(0) as usize))
    }
    fn read(&mut self, ids: &[String]) -> Result<Vec<Doc>, Trouble> {
        if ids.is_empty() {
            return Ok(vec![]);
        }
        let both: Vec<String> = ids.iter().flat_map(|i| [i.clone(), format!("{DRAFTS}{i}")]).collect();
        let all = self.ask("*[_id in $ids]", json!({ "ids": both }), "raw")?;
        let find = |id: &str| all.as_array().into_iter().flatten().find(|d| d["_id"] == id);
        let one = |id: &String| {
            let (public, draft) = (find(id), find(&format!("{DRAFTS}{id}")));
            let d = public.or(draft)?;
            let content = Sanity::content(d);
            Some(Doc {
                id: id.clone(),
                list: s(&d["_type"]),
                title: self.title(d),
                path: content["slug"]["current"].as_str().map(Into::into),
                version: format!("{}/{}", s(&public.unwrap_or(&Json::Null)["_rev"]), s(&draft.unwrap_or(&Json::Null)["_rev"])),
                online: public.is_some(),
                draft: public.and(draft).map(Sanity::content),
                content,
                ..Doc::default()
            })
        };
        Ok(ids.iter().filter_map(one).collect())
    }
    fn layout(&self, content: &Json, list: &str, _: Option<&str>) -> Layout {
        let mut out = Layout::default();
        if let Some(t) = self.types.get(list) {
            self.walk(t, content, "", "", false, 0, &mut out)
        }
        out
    }
    fn names(&self, kind: &Kind, raw: &Json) -> Vec<String> {
        if matches!(kind, Kind::Items { .. }) { refs(raw) } else { vec![] }
    }
    fn called(&mut self, ids: &[String]) -> Result<BTreeMap<String, About>, Trouble> {
        let both: Vec<String> = ids.iter().flat_map(|i| [i.clone(), format!("{DRAFTS}{i}")]).collect();
        let v = self.ask("*[_id in $ids]", json!({ "ids": both }), "raw")?;
        let mut out = BTreeMap::new();
        // The one online last, over its draft.
        let (drafts, public): (Vec<&Json>, Vec<&Json>) = v.as_array().into_iter().flatten().partition(|d| s(&d["_id"]).starts_with(DRAFTS));
        for d in drafts.into_iter().chain(public) {
            out.insert(s(&d["_id"]).trim_start_matches(DRAFTS).to_string(), About { title: self.title(d), ..About::default() });
        }
        Ok(out)
    }
    fn value(&self, kind: &Kind, like: &Value, raw: &Json, about: &BTreeMap<String, About>) -> (Value, usize) {
        let v = match kind {
            Kind::Slug => Value::Text(s(&raw["current"])),
            Kind::Link => Value::Link(s(raw)),
            Kind::Moment => Value::Moment(instant(&s(raw))),
            Kind::Picture => Value::Picture(self.there(raw)),
            Kind::Pictures => Value::Pictures(raw.as_array().into_iter().flatten().filter_map(|v| self.there(v)).collect()),
            Kind::Items { .. } => return items(&refs(raw), about),
            _ => usual(kind, like, raw).unwrap_or_default(),
        };
        (v, 0)
    }
    fn raw(&self, kind: &Kind, was: &Json, v: &Value, about: &BTreeMap<String, About>) -> Option<Json> {
        let link = |i: &str| json!({ "_type": "reference", "_ref": i });
        Some(match (kind, v) {
            (Kind::Slug, Value::Text(t)) if t.is_empty() => Json::Null,
            (Kind::Slug, Value::Text(t)) if t.chars().any(char::is_whitespace) => return None,
            (Kind::Slug, Value::Text(t)) => json!({ "_type": "slug", "current": t }),
            (Kind::Link, Value::Link(u)) => if u.is_empty() { Json::Null } else { json!(u) },
            (Kind::Moment, Value::Moment(t)) => stamped(&s(was), t, "2026-01-01T00:00:00.000Z"),
            (Kind::Picture, Value::Picture(None)) => Json::Null,
            (Kind::Picture, Value::Picture(Some(p))) => Sanity::image(was, p)?,
            (Kind::Pictures, Value::Pictures(all)) => {
                let mut left: Vec<&Json> = was.as_array().into_iter().flatten().collect();
                let one = |p: &There| {
                    let old = left.iter().position(|o| o["asset"]["_ref"] == *p.id).map(|i| left.remove(i));
                    let mut new = Sanity::image(old.unwrap_or(&Json::Null), p)?;
                    if new["_key"].is_null() {
                        new["_key"] = json!(&fresh()[..12])
                    }
                    Some(new)
                };
                Json::Array(all.iter().map(one).collect::<Option<_>>()?)
            }
            (Kind::Items { one: true }, Value::Items(all)) => match all.as_slice() {
                [] => Json::Null,
                [i] => link(&i.0),
                _ => return None,
            },
            (Kind::Items { one: false }, Value::Items(all)) => {
                let mut left: Vec<&Json> = was.as_array().into_iter().flatten().collect();
                let one = |i: &String| match left.iter().position(|o| o["_ref"] == **i) {
                    Some(n) => left.remove(n).clone(),
                    None => {
                        let mut new = link(i);
                        new["_key"] = json!(&fresh()[..12]);
                        new
                    }
                };
                chosen(&refs(was), all, about).iter().map(one).collect()
            }
            (Kind::Rich(_, rules), Value::Rich(_)) => {
                let new = usual_raw(kind, was, v)?;
                let (before, after) = (used(was), used(&new));
                return ["styles", "lists", "marks"].iter().enumerate().all(|(i, n)| lets(&rules[*n], &before[i], &after[i])).then_some(new);
            }
            _ => Some(usual_raw(kind, was, v)?).filter(|v| v != "").unwrap_or_default(),
        })
    }
    fn again(&self, block: &Json) -> Json {
        let mut new = block.clone();
        new["_key"] = json!(&fresh()[..12]);
        new
    }
    fn write(&mut self, was: &Doc, content: &Json, draft: Option<&Json>, online: bool) -> Result<(), Trouble> {
        let (public_rev, draft_rev) = was.version.split_once('/').unwrap_or_default();
        let theirs = format!("{DRAFTS}{}", was.id);
        let whole = |id: &str, content: &Json| {
            let mut new = json!({ "_id": id, "_type": was.list });
            for (n, v) in content.as_object().into_iter().flatten() {
                new[n] = v.clone()
            }
            new
        };
        // Nothing of it is read again, so what is there has to be what was read: a patch that changes nothing says so.
        let held = |id: &str, rev: &str| json!({ "patch": { "id": id, "ifRevisionID": rev, "unset": ["kalka_"] } });
        let mut all = vec![];
        match (was.online, online) {
            (true, true) => {
                all.extend(patch(&was.id, public_rev, &was.content, content));
                if let (Some(old), Some(new)) = (&was.draft, draft) {
                    all.extend(patch(&theirs, draft_rev, old, new))
                }
            }
            (false, false) => all.extend(patch(&theirs, draft_rev, &was.content, content)),
            (false, true) => all.extend([held(&theirs, draft_rev), json!({ "create": whole(&was.id, content) }), json!({ "delete": { "id": theirs } })]),
            (true, false) => {
                match (&was.draft, draft) {
                    (Some(old), Some(new)) => all.push(patch(&theirs, draft_rev, old, new).unwrap_or_else(|| held(&theirs, draft_rev))),
                    _ => all.push(json!({ "create": whole(&theirs, content) })),
                }
                all.extend([held(&was.id, public_rev), json!({ "delete": { "id": was.id } })])
            }
        }
        if all.is_empty() { Ok(()) } else { self.change(Json::Array(all), false) }
    }
    fn make(&mut self, list: &str, title: &str) -> Result<String, Trouble> {
        let id = uuid();
        let t = self.types.get(list).cloned().unwrap_or_default();
        let mut new = json!({ "_id": format!("{DRAFTS}{id}"), "_type": list });
        if let Some(n) = t["title_at"].as_str() {
            new[n] = json!(title)
        }
        if t["fields"].as_array().into_iter().flatten().any(|f| f["name"] == "slug" && f["type"] == "slug") {
            new["slug"] = json!({ "_type": "slug", "current": slug(title) })
        }
        self.change(json!([{ "create": new }]), false)?;
        Ok(id)
    }
    fn erase(&mut self, doc: &Doc) -> Result<(), Trouble> {
        self.change(json!([{ "delete": { "id": format!("{DRAFTS}{}", doc.id) } }]), false)
    }
    fn upload(&mut self, name: &str, kind: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        let v = self.door.bytes(Verb::POST, &format!("{VERSION}/assets/images/{}?filename={}", self.dataset, encoded(name)), &[], Some((kind, bytes.into())))?.body;
        let id = s(&v["document"]["_id"]);
        if id.is_empty() { no("gone") } else { Ok(There { address: self.address(&id), id, alt: alt.into() }) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_a_schema_the_documents_say_what_they_are_made_of() {
        let a = json!({ "title": "A", "when": "2026-12-31", "tags": ["x"], "body": [{ "_type": "block", "_key": "k" }], "image": { "_type": "image", "asset": { "_ref": "image-a-1x1-png" }, "caption": "c" } });
        let b = json!({ "title": "https://a.example", "price": 3, "sections": [{ "_type": "hero", "_key": "h", "heading": "H" }, { "_type": "hero", "_key": "i", "sub": "S" }] });
        let mut t = guessed(&a);
        merged(&mut t, &guessed(&b));
        let of = |n: &str| t["fields"].as_array().unwrap().iter().find(|f| f["name"] == n).unwrap().clone();
        assert_eq!((of("title")["type"].clone(), of("when")["type"].clone(), of("price")["type"].clone(), of("image")["type"].clone()), (json!("string"), json!("date"), json!("number"), json!("image")));
        assert_eq!(of("sections")["of"].as_array().unwrap().len(), 1);
        assert_eq!(of("sections")["of"][0]["fields"].as_array().unwrap().len(), 2);
    }
    #[test]
    fn only_what_changed_is_written() {
        let was = json!({ "a": 1, "b": [1], "c": "x" });
        assert_eq!(patch("d", "r", &was, &was), None);
        assert_eq!(patch("d", "r", &was, &json!({ "a": 1, "b": [2] })), Some(json!({ "patch": { "id": "d", "ifRevisionID": "r", "set": { "b": [2] }, "unset": ["c"] } })));
    }
}
