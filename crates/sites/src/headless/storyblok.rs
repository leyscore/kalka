// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Storyblok, by its Management API. A story is a tree of blocks, each with its `_uid` and the name of its component,
//! which says what fields it has. A field in another language is one more field beside it: `title__i18n__fr`.
use super::door::Door;
use super::rich::Dialect;
use super::{Block, Cms, Doc, Kind, Layout, PER_PAGE, Place, Slot, chosen, form, fresh, items, no, number, spoken, under, usual, usual_raw, uuid};
use crate::book::About;
use crate::model::*;
use crate::webflow::slug;
use crate::{Trouble, s};
use kalka_net::{Ask, Net, Verb, encoded};
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};

/// Its servers: Europe, the United States, China, Australia, Canada.
const HOSTS: [&str; 5] = ["mapi.storyblok.com", "api-us.storyblok.com", "app.storyblokchina.cn", "api-ap.storyblok.com", "api-ca.storyblok.com"];
/// Where a space is, by its number, as its maker's `@storyblok/region-helper` says: the oldest in Europe or in China.
fn hosts(space: u64) -> &'static [&'static str] {
    match (space >> 48 & 31, space) {
        (0, 0..1_000_000) => &[HOSTS[0], HOSTS[2]],
        (0, 1_000_000..2_000_000) | (2, _) => &HOSTS[1..2],
        (0, 2_000_000..3_000_000) | (3, _) => &HOSTS[4..5],
        (0, 3_000_000..4_000_000) | (4, _) => &HOSTS[3..4],
        (6, _) => &HOSTS[2..3],
        _ => &HOSTS[..1],
    }
}
/// How many it gives at once at most.
const AT_ONCE: usize = 100;
/// No page is as deep: what is below is left out.
const DEEP: usize = 30;

pub struct Storyblok {
    door: Door,
    /// Those to try, until one knows the space.
    hosts: Vec<String>,
    space: String,
    components: BTreeMap<String, Json>,
    /// What the fields of a component can choose from, by the list it is in.
    sources: BTreeMap<String, Vec<(String, String)>>,
    tongues: Vec<(String, String)>,
    /// The numbers of the stories, by the name others call them.
    numbers: BTreeMap<String, String>,
}
impl Storyblok {
    pub fn new(net: &Net, home: Option<&str>, space: &str, token: String) -> Result<Storyblok, Trouble> {
        let space = space.trim().trim_start_matches('#').to_string();
        let Ok(number) = space.parse::<u64>() else { return no("value") };
        let hosts: Vec<String> = home.map_or_else(|| hosts(number).iter().map(|h| format!("https://{h}")).collect(), |h| vec![h.into()]);
        let door = Door::new(net, &hosts[0], &HOSTS, token)?;
        Ok(Storyblok { door, hosts, space, components: BTreeMap::new(), sources: BTreeMap::new(), tongues: vec![], numbers: BTreeMap::new() })
    }
    fn at(&self, path: &str) -> String {
        format!("/v1/spaces/{}/{path}", self.space)
    }
    /// All of a list that comes by pages.
    fn all(&self, path: &str, name: &str) -> Result<Vec<Json>, Trouble> {
        let mut out: Vec<Json> = vec![];
        for page in 1.. {
            let cut = if path.contains('?') { '&' } else { '?' };
            let mut v = self.door.get(&self.at(&format!("{path}{cut}per_page={AT_ONCE}&page={page}")))?;
            let its = v.body[name].as_array_mut().map(std::mem::take).unwrap_or_default();
            // Some lists come whole whatever one asks.
            if its.is_empty() || out.first().is_some_and(|f| *f == its[0]) {
                break;
            }
            let last = its.len() < AT_ONCE || v.total > 0 && out.len() + its.len() >= v.total;
            out.extend(its);
            if last {
                break;
            }
        }
        Ok(out)
    }
    fn one(&self, id: &str) -> Result<Json, Trouble> {
        Ok(self.door.get(&self.at(&format!("stories/{id}")))?.body["story"].take())
    }
    /// Its numbers, for those that are not one.
    fn numbered(&mut self, ids: &[String]) -> Result<(), Trouble> {
        let new: Vec<&String> = ids.iter().filter(|i| i.contains('-') && !self.numbers.contains_key(*i)).collect();
        for some in new.chunks(AT_ONCE) {
            let with = some.iter().map(|s| encoded(s)).collect::<Vec<_>>().join(",");
            for v in self.door.get(&self.at(&format!("stories?by_uuids={with}&per_page={AT_ONCE}")))?.body["stories"].as_array().into_iter().flatten() {
                self.numbers.insert(s(&v["uuid"]), s(&v["id"]));
            }
        }
        Ok(())
    }
    fn doc(&mut self, v: Json) -> Doc {
        let (id, alias) = (s(&v["uuid"]), s(&v["id"]));
        self.numbers.insert(id.clone(), alias.clone());
        Doc {
            id,
            alias,
            list: s(&v["content"]["component"]),
            title: s(&v["name"]),
            path: Some(address(&v)),
            version: s(&v["updated_at"]),
            online: v["published"] == true,
            beside: v["published"] == true && v["unpublished_changes"] == true,
            content: json!({ "name": v["name"], "slug": v["slug"], "content": v["content"] }),
            ..Doc::default()
        }
    }
    fn fields(&self, component: &str) -> Vec<(&String, &Json)> {
        let mut all: Vec<(&String, &Json)> = self.components.get(component).and_then(|c| c["schema"].as_object()).into_iter().flatten().filter(|(n, f)| !matches!(f["type"].as_str(), None | Some("tab" | "section" | "group")) && !n.contains('/')).collect();
        all.sort_by_key(|(_, f)| f["pos"].as_i64().unwrap_or(i64::MAX));
        all
    }
    fn source(f: &Json) -> Option<String> {
        (f["source"] == "internal").then(|| s(&f["datasource_slug"])).filter(|d| !d.is_empty())
    }
    fn kind(f: &Json, raw: &Json) -> Kind {
        let stories = f["source"] == "internal_stories";
        let known = matches!(f["source"].as_str(), None | Some("" | "self" | "internal"));
        let pictures = f["filetypes"].as_array().is_none_or(|t| t.is_empty() || t.iter().any(|t| t == "images"));
        match f["type"].as_str().unwrap_or_default() {
            "text" | "textarea" | "markdown" => Kind::Text,
            "richtext" => Kind::Rich(Dialect::Storyblok, Json::Null),
            "number" => Kind::Number { words: !raw.is_number(), whole: false },
            "datetime" => Kind::Moment,
            "boolean" => Kind::Yes,
            "option" if stories => Kind::Items { one: true },
            "options" if stories => Kind::Items { one: false },
            "option" if known => Kind::Choice,
            "options" if known => Kind::Several,
            "asset" if pictures => Kind::Picture,
            "image" => Kind::Picture,
            "multiasset" if pictures => Kind::Pictures,
            "multilink" => Kind::Link,
            "bloks" => Kind::Blocks,
            _ => Kind::Other,
        }
    }
    fn walk(&self, v: &Json, at: &str, up: &str, tongue: Option<&str>, deep: usize, out: &mut Layout) {
        let end = tongue.map(|t| format!("__i18n__{}", t.replace('-', "_"))).unwrap_or_default();
        for (n, f) in self.fields(&s(&v["component"])) {
            let own = tongue.is_some() && f["translatable"] == true;
            let place = format!("{at}/{n}{}", if own { &end } else { "" });
            let raw = &v[format!("{n}{}", if own { &end } else { "" })];
            let name = f["display_name"].as_str().filter(|d| !d.trim().is_empty()).map_or_else(|| spoken(n), Into::into);
            let name = under(up, &name);
            let mut kind = Storyblok::kind(f, raw);
            // A list of blocks someone wrote by hand can lack a name for each.
            if kind == Kind::Blocks && !raw.is_null() && super::keys(raw, "_uid").is_none() {
                kind = Kind::Other
            }
            let mut slot = Slot::new(&place, &name, kind);
            slot.field.fixed |= tongue.is_some() && !own;
            slot.field.needed = f["required"] == true;
            if own {
                slot.instead = format!("{at}/{n}")
            }
            let first = |names: [&str; 2]| names.iter().find_map(|n| number(&f[*n]));
            match &mut slot.field.value {
                Value::Text(_) => slot.field.most = number(&f["max_length"]).map(|m| m as usize),
                Value::Number(_) => (slot.field.least, slot.field.greatest) = (number(&f["min_value"]), number(&f["max_value"])),
                Value::Choice(_, all) | Value::Several(_, all) => {
                    *all = match Storyblok::source(f) {
                        Some(d) => self.sources.get(&d).cloned().unwrap_or_default(),
                        None => f["options"].as_array().into_iter().flatten().map(|o| (s(&o["value"]), s(&o["name"]))).collect(),
                    };
                    slot.field.most = first(["max_options", "max"]).map(|m| m as usize)
                }
                Value::Items(_) => {
                    slot.field.from = f["filter_content_type"].as_array().into_iter().flatten().map(s).collect();
                    slot.field.most = first(["max_options", "max"]).map(|m| m as usize)
                }
                _ => {}
            }
            if slot.kind == Kind::Blocks {
                (slot.field.most, slot.field.least) = (number(&f["maximum"]).map(|m| m as usize), number(&f["minimum"]))
            }
            let kind = slot.kind.clone();
            out.slots.push(slot);
            let list = raw.as_array().into_iter().flatten();
            match kind {
                Kind::Blocks if deep < DEEP => {
                    for b in list {
                        let c = s(&b["component"]);
                        let title = self.components.get(&c).and_then(|c| c["display_name"].as_str()).filter(|d| !d.is_empty()).map_or_else(|| spoken(&c), Into::into);
                        let here = format!("{place}/[{}]", s(&b["_uid"]));
                        out.blocks.push(Block { at: here.clone(), kind: c, name: title.clone(), item: String::new() });
                        self.walk(b, &here, &title, tongue, deep + 1, out)
                    }
                }
                Kind::Items { one: false } => out.blocks.extend(list.filter_map(|b| b.as_str()).map(|b| Block { at: format!("{place}/[{b}]"), kind: "story".into(), name: String::new(), item: b.into() })),
                _ => {}
            }
        }
    }
}
/// The end of its address: its own path when the site puts it elsewhere.
fn address(v: &Json) -> String {
    v["path"].as_str().filter(|p| !p.is_empty()).map_or_else(|| s(&v["full_slug"]), Into::into)
}
fn asset(a: &Json) -> Option<There> {
    if let Some(u) = a.as_str().filter(|u| !u.is_empty()) {
        return Some(There { id: String::new(), address: whole(u), alt: String::new() });
    }
    let u = a["filename"].as_str().filter(|u| !u.is_empty())?;
    Some(There { id: s(&a["id"]), address: whole(u), alt: s(&a["alt"]) })
}
fn whole(u: &str) -> String {
    if u.starts_with("//") { format!("https:{u}") } else { u.into() }
}
fn asset_raw(was: &Json, p: &There) -> Json {
    if was["filename"].as_str().is_some_and(|f| whole(f) == p.address) {
        let mut new = was.clone();
        if s(&new["alt"]) != p.alt {
            new["alt"] = json!(p.alt)
        }
        return new;
    }
    let id = p.id.parse::<u64>().map_or(Json::Null, |i| json!(i));
    json!({ "id": id, "alt": p.alt, "name": "", "focus": "", "title": "", "source": "", "filename": p.address, "copyright": "", "fieldtype": "asset", "meta_data": {}, "is_external_url": false })
}
/// The same asset, whatever it says of itself.
fn is_asset(a: &Json, p: &There) -> bool {
    asset(a).is_some_and(|a| a.address == p.address)
}

impl Cms for Storyblok {
    fn name(&self) -> &'static str {
        "storyblok"
    }
    fn key(&self) -> &'static str {
        "_uid"
    }
    fn whole(&self) -> bool {
        true
    }
    fn net(&self) -> &Net {
        self.door.net()
    }
    fn place(&mut self) -> Result<Place, Trouble> {
        let mut found = None;
        let mut first = None;
        for h in self.hosts.clone() {
            self.door.home = h;
            match self.door.get(&format!("/v1/spaces/{}", self.space)) {
                Ok(v) => {
                    self.hosts = vec![self.door.home.clone()];
                    found = Some(v.body["space"].clone());
                    break;
                }
                Err(e @ (Trouble::Over | Trouble::Refused(..))) => first = first.or(Some(e)),
                Err(e) => return Err(e),
            }
        }
        let Some(space) = found else {
            return Err(first.unwrap_or(Trouble::Over));
        };
        self.components = self.all("components", "components")?.into_iter().map(|c| (s(&c["name"]), c)).collect();
        let sources: BTreeSet<String> = self.components.values().flat_map(|c| c["schema"].as_object().into_iter().flatten()).filter_map(|(_, f)| Storyblok::source(f)).collect();
        for d in sources {
            let all = self.all(&format!("datasource_entries?datasource_slug={}", encoded(&d)), "datasource_entries")?;
            self.sources.insert(d, all.iter().map(|e| (s(&e["value"]), s(&e["name"]))).collect());
        }
        let languages = [&space["languages"], &space["options"]["languages"]].into_iter().find_map(|l| l.as_array().filter(|l| !l.is_empty()));
        let named = |l: &Json| (s(&l["code"]), l["name"].as_str().map_or_else(|| s(&l["code"]), Into::into));
        self.tongues = languages.into_iter().flatten().map(named).filter(|l| !l.0.is_empty() && l.0 != "default").collect();
        if !self.tongues.is_empty() {
            let first = [&space["default_lang_name"], &space["options"]["default_lang_name"]].into_iter().find_map(|n| n.as_str().filter(|n| !n.is_empty())).unwrap_or("Default");
            self.tongues.insert(0, ("default".into(), first.into()))
        }
        let mut lists = vec![];
        for c in self.components.values().filter(|c| c["is_root"] == true) {
            let id = s(&c["name"]);
            let count = self.door.get(&self.at(&format!("stories?story_only=1&filter_query[component][in]={}&per_page=1", encoded(&id))))?;
            let name = c["display_name"].as_str().filter(|d| !d.is_empty()).map_or_else(|| spoken(&id), Into::into);
            lists.push(List { count: count.total.max(count.body["stories"].as_array().map_or(0, Vec::len)), id, name, grows: true })
        }
        // What it is shown on: a `localhost` is where its developers work.
        let own = space["domain"].as_str().filter(|d| !d.contains("localhost") && !d.contains("storyblok.com")).and_then(crate::shop_address).unwrap_or_default();
        // The token says nothing of what it may: what it may not is refused there.
        let may = May { write: true, publish: true, upload: true, restyle: false };
        Ok(Place { name: s(&space["name"]), address: own, tongues: self.tongues.clone(), lists, may })
    }
    fn rows(&mut self, list: &str, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        let mut path = format!("stories?story_only=1&filter_query[component][in]={}&per_page={PER_PAGE}&page={page}&sort_by=updated_at:desc", encoded(list));
        if !search.is_empty() {
            path.push_str(&format!("&text_search={}", encoded(search)))
        }
        let v = self.door.get(&self.at(&path))?;
        let all = v.body["stories"].as_array().cloned().unwrap_or_default();
        for v in &all {
            self.numbers.insert(s(&v["uuid"]), s(&v["id"]));
        }
        let brief = |v: &Json| Brief { id: s(&v["uuid"]), title: s(&v["name"]), draft: v["published"] != true, address: address(v), ..Brief::default() };
        let many = v.total.max((page - 1) * PER_PAGE + all.len());
        Ok((all.iter().map(brief).collect(), many))
    }
    fn read(&mut self, ids: &[String]) -> Result<Vec<Doc>, Trouble> {
        self.numbered(ids)?;
        let mut out = vec![];
        for id in ids {
            let number = if id.contains('-') { self.numbers.get(id).cloned() } else { Some(id.clone()) };
            match number.filter(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())).map(|n| self.one(&n)) {
                Some(Ok(v)) if v["content"].is_object() => out.push(self.doc(v)),
                Some(Err(Trouble::Refused(c, _))) if c == "gone" => {}
                Some(Err(e)) => return Err(e),
                _ => {}
            }
        }
        Ok(out)
    }
    fn layout(&self, content: &Json, _: &str, tongue: Option<&str>) -> Layout {
        let mut out = Layout::default();
        for (id, name, kind) in [("name", "Name", Kind::Text), ("slug", "Slug", Kind::Slug)] {
            let mut slot = Slot::new(id, name, kind);
            (slot.field.needed, slot.field.fixed, slot.title, slot.inner) = (true, tongue.is_some(), id == "name", true);
            out.slots.push(slot)
        }
        self.walk(&content["content"], "content", "", tongue, 0, &mut out);
        out
    }
    fn names(&self, kind: &Kind, raw: &Json) -> Vec<String> {
        match kind {
            Kind::Items { .. } => raw.as_str().into_iter().chain(raw.as_array().into_iter().flatten().filter_map(|v| v.as_str())).filter(|i| !i.is_empty()).map(Into::into).collect(),
            _ => vec![],
        }
    }
    fn called(&mut self, ids: &[String]) -> Result<BTreeMap<String, About>, Trouble> {
        let mut out = BTreeMap::new();
        for some in ids.chunks(AT_ONCE) {
            let with = some.iter().map(|s| encoded(s)).collect::<Vec<_>>().join(",");
            for v in self.door.get(&self.at(&format!("stories?by_uuids={with}&per_page={AT_ONCE}")))?.body["stories"].as_array().into_iter().flatten() {
                self.numbers.insert(s(&v["uuid"]), s(&v["id"]));
                out.insert(s(&v["uuid"]), About { title: s(&v["name"]), ..About::default() });
            }
        }
        Ok(out)
    }
    fn value(&self, kind: &Kind, like: &Value, raw: &Json, about: &BTreeMap<String, About>) -> (Value, usize) {
        let v = match kind {
            Kind::Slug => Value::Text(s(raw)),
            Kind::Moment => {
                let t = s(raw);
                Value::Moment(if t.len() == 16 { format!("{t}:00") } else { t })
            }
            Kind::Link => Value::Link(match raw {
                Json::String(u) => u.clone(),
                v if v["linktype"] == "email" => [&v["email"], &v["url"]].iter().find_map(|e| e.as_str().filter(|e| !e.is_empty())).map(|e| format!("mailto:{}", e.trim_start_matches("mailto:"))).unwrap_or_default(),
                v if v["linktype"] == "story" => {
                    let to = [&v["story"]["full_slug"], &v["cached_url"], &v["url"]].iter().find_map(|u| u.as_str().filter(|u| !u.is_empty())).unwrap_or_default();
                    let anchor = v["anchor"].as_str().filter(|a| !a.is_empty()).map(|a| format!("#{a}")).unwrap_or_default();
                    if to.is_empty() { String::new() } else { format!("/{}{anchor}", to.trim_matches('/')) }
                }
                v => [&v["url"], &v["cached_url"]].iter().find_map(|u| u.as_str().filter(|u| !u.is_empty())).unwrap_or_default().into(),
            }),
            Kind::Picture => Value::Picture(asset(raw)),
            Kind::Pictures => Value::Pictures(raw.as_array().into_iter().flatten().filter_map(asset).collect()),
            Kind::Items { .. } => return items(&self.names(kind, raw), about),
            _ => usual(kind, like, raw).unwrap_or_default(),
        };
        (v, 0)
    }
    fn raw(&self, kind: &Kind, was: &Json, v: &Value, about: &BTreeMap<String, About>) -> Option<Json> {
        Some(match (kind, v) {
            (Kind::Slug, Value::Text(t)) => json!(Some(t).filter(|t| !t.is_empty() && t.chars().all(|c| c.is_alphanumeric() && !c.is_uppercase() || "-_.".contains(c)))?),
            // To the minute, as it writes them.
            (Kind::Moment, Value::Moment(t)) => json!(t.get(..16).unwrap_or_default()),
            (Kind::Link, Value::Link(u)) => {
                let kept = |new: Json| {
                    let mut new = new;
                    for n in ["target", "rel", "title"] {
                        if let Some(o) = was.get(n) {
                            new[n] = o.clone()
                        }
                    }
                    new
                };
                match u.strip_prefix("mailto:") {
                    _ if was.is_string() => json!(u),
                    Some(m) => kept(json!({ "id": "", "url": "", "email": m, "linktype": "email", "fieldtype": "multilink", "cached_url": "" })),
                    None => kept(json!({ "id": "", "url": u, "linktype": "url", "fieldtype": "multilink", "cached_url": u })),
                }
            }
            (Kind::Picture, Value::Picture(None)) if was.is_string() => json!(""),
            (Kind::Picture, Value::Picture(None)) => json!({ "id": null, "alt": null, "name": "", "focus": null, "title": null, "filename": null, "copyright": null, "fieldtype": "asset" }),
            (Kind::Picture, Value::Picture(Some(p))) if was.is_string() => json!(p.address),
            (Kind::Picture, Value::Picture(Some(p))) => asset_raw(was, p),
            (Kind::Pictures, Value::Pictures(all)) => all.iter().map(|p| asset_raw(was.as_array().into_iter().flatten().find(|a| is_asset(a, p)).unwrap_or(&Json::Null), p)).collect(),
            (Kind::Items { one: true }, Value::Items(all)) => match all.as_slice() {
                [] => json!(""),
                [i] => json!(i.0),
                _ => return None,
            },
            (Kind::Items { one: false }, Value::Items(all)) => json!(chosen(&self.names(kind, was), all, about)),
            _ => usual_raw(kind, was, v)?,
        })
    }
    fn again(&self, block: &Json) -> Json {
        // Each block in it is another one too, in its texts as well.
        match block {
            Json::Object(o) => o.iter().filter(|(n, _)| *n != "_editable").map(|(n, v)| (n.clone(), if n == "_uid" { json!(uuid()) } else { self.again(v) })).collect(),
            Json::Array(a) => a.iter().map(|v| self.again(v)).collect(),
            v => v.clone(),
        }
    }
    fn write(&mut self, was: &Doc, content: &Json, _: Option<&Json>, online: bool) -> Result<(), Trouble> {
        // It writes the whole story over what is there, and takes no version to compare: so just before.
        if s(&self.one(&was.alias)?["updated_at"]) != was.version {
            return no("version");
        }
        let story = self.at(&format!("stories/{}", was.alias));
        if online || *content != was.content {
            let mut body = json!({ "story": content });
            let mut path = story.clone();
            if online {
                body["publish"] = json!(1);
                path.push_str("?publish=true")
            }
            self.door.ask(Verb::PUT, &path, &[], Some(&body))?;
        }
        if was.online && !online {
            self.door.get(&format!("{story}/unpublish"))?;
        }
        Ok(())
    }
    fn make(&mut self, list: &str, title: &str) -> Result<String, Trouble> {
        let one = |slug: &str| json!({ "story": { "name": title, "slug": slug, "content": { "component": list, "_uid": uuid() } } });
        let path = self.at("stories");
        let base = slug(title);
        let v = match self.door.ask(Verb::POST, &path, &[], Some(&one(&base))) {
            // There is one at this address already.
            Err(Trouble::Refused(c, why)) if c == "value" && why.contains("slug") => self.door.ask(Verb::POST, &path, &[], Some(&one(&format!("{base}-{}", &fresh()[..5]))))?,
            v => v?,
        };
        let d = self.doc(v.body["story"].clone());
        if d.id.is_empty() { no("gone") } else { Ok(d.id) }
    }
    fn erase(&mut self, doc: &Doc) -> Result<(), Trouble> {
        self.door.ask(Verb::DELETE, &self.at(&format!("stories/{}", doc.alias)), &[], None).map(drop)
    }
    fn upload(&mut self, name: &str, kind: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        let sign = self.door.ask(Verb::POST, &self.at("assets"), &[], Some(&json!({ "filename": name, "validate_upload": 1 })))?.body;
        let (id, to) = (s(&sign["id"]), s(&sign["post_url"]));
        let good = to.starts_with("https://") || self.door.home.starts_with("http://") && to.starts_with(&self.door.home);
        if id.is_empty() || !good {
            return Err(Trouble::Said("Storyblok gave no place for the picture".into()));
        }
        let fields: Vec<(String, String)> = sign["fields"].as_object().into_iter().flatten().map(|(n, v)| (n.clone(), s(v))).collect();
        let kind = fields.iter().find(|f| f.0.eq_ignore_ascii_case("content-type")).map_or(kind, |f| &f.1);
        let cut = format!("kalka-{}", fresh());
        self.door.net().send(Ask::post(to).body(&format!("multipart/form-data; boundary={cut}"), form(&fields, name, kind, bytes, &cut)))?.good()?;
        self.door.get(&self.at(&format!("assets/{id}/finish_upload")))?;
        let v = self.door.get(&self.at(&format!("assets/{id}")))?.body;
        let v = if v["filename"].is_string() { v } else { v["asset"].clone() };
        // It says where its store has it; the site asks another address for it.
        let address = whole(v["filename"].as_str().or(sign["pretty_url"].as_str()).unwrap_or_default()).replace("https://s3.amazonaws.com/a.storyblok.com/", "https://a.storyblok.com/");
        if address.is_empty() { no("gone") } else { Ok(There { id, address, alt: alt.into() }) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_is_only_shown_where_its_space_is() {
        for (space, to) in [(285_923, &[0, 2][..]), (1_012_345, &[1]), (2_000_001, &[4]), (3_000_001, &[3]), ((2 << 48) + 5, &[1]), ((6 << 48) + 5, &[2]), ((1 << 48) + 5, &[0])] {
            assert_eq!(hosts(space), to.iter().map(|i| HOSTS[*i]).collect::<Vec<_>>(), "{space}")
        }
    }
}
