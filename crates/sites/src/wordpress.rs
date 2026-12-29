// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A WordPress site with our plugin (`wordpress/kalka`), which answers as an MCP server: its pages in
//! blocks, the templates of its theme, its contents, and WooCommerce's products.
use crate::model::*;
use crate::{Mcp, Money, Trouble, one_line, plain, public, s, shop_address};
use kalka_net::{Ask, Net};
use serde_json::{Map, Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};

/// How the address of the plugin ends.
pub const DOOR: &str = "/kalka/v1/mcp";
/// Where a person gets the plugin: each version of Kalka holds it (`tools/release.sh`).
pub const PLUGIN: &str = "https://github.com/leyscore/kalka/releases/latest/download/kalka-wordpress.zip";
/// What holds the look of the whole site, for the plugin.
const STYLES: &str = "styles";
/// A page heavier than this is not one that people read.
const PAGE: usize = 16 << 20;
/// The items one page can be made of.
const PARTS: usize = 100;
/// How the kinds of the elements of Elementor begin.
const ELEMENTOR: &str = "elementor/";

/// What is at the address a person gives.
#[derive(Clone, Debug, PartialEq)]
pub enum Found {
    /// The plugin is there: its address, to sign in to.
    Plugin(String),
    /// A WordPress without it: the page where one adds a plugin.
    Without(String),
    None,
}
/// Looks for WordPress, in the folder of the address too.
pub fn find(net: &Net, typed: &str) -> Result<Found, Trouble> {
    let root = shop_address(typed).ok_or(Trouble::NoShop)?;
    let rest = typed.trim().split_once("://").map_or(typed.trim(), |p| p.1).split(['?', '#']).next().unwrap_or("");
    let folder = rest.split('/').nth(1).filter(|f| !f.is_empty() && f.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)));
    for at in std::iter::once(root.clone()).chain(folder.map(|f| format!("{root}/{f}"))) {
        // A site can be without written addresses, or without the list of what it answers to.
        for api in [format!("{at}/wp-json"), format!("{at}/?rest_route=")] {
            if public(net, format!("{api}/kalka/v1/resource"))?.is_some_and(|(v, _)| v["resource"].is_string()) {
                return Ok(Found::Plugin(format!("{api}{DOOR}")));
            }
            if public(net, format!("{api}/"))?.is_some_and(|(v, _)| v["namespaces"].as_array().is_some_and(|n| n.iter().any(|n| n == "wp/v2"))) {
                return Ok(Found::Without(format!("{at}/wp-admin/plugin-install.php?tab=upload")));
            }
        }
    }
    Ok(Found::None)
}

pub struct WordPress {
    net: Net,
    mcp: Mcp,
    may: May,
}
impl WordPress {
    pub fn new(net: &Net, mcp: Mcp) -> WordPress {
        WordPress { net: net.clone(), mcp, may: May::default() }
    }
    fn part(&mut self, id: &str) -> Result<Part, Trouble> {
        let v = self.mcp.call("read", json!({ "id": id, "content": true }))?;
        let mut pieces = BTreeMap::new();
        tree(&v["blocks"], &mut pieces, 0);
        for p in v["pieces"].as_array().into_iter().flatten() {
            let one: &mut Piece = pieces.entry(s(&p["at"])).or_default();
            if one.kind.is_empty() {
                one.kind = s(&p["block"]);
                // What a page says inside a component of Elementor: words and pictures, nothing of its look.
                one.single = true
            }
            one.words = one.words.take().or_else(|| p["html"].as_str().map(Into::into));
            one.picture = one.picture.take().or_else(|| there(&p["image"]));
            one.link = one.link.take().or_else(|| p["link"].as_str().map(Into::into))
        }
        Ok(Part { title: s(&v["title"]), list: s(&v["type"]), version: s(&v["version"]), touches: v["touches"].as_u64().map(|n| n as usize), pieces, looks: v["properties"].as_array().into_iter().flatten().map(s).collect(), fields: fields(&v["fields"]), options: options(&v["options"]), variants: variants(&v["variants"]) })
    }
    fn picture(&mut self, p: &Picture, alt: &str) -> Result<There, Trouble> {
        match p {
            Picture::There(p) => Ok(p.clone()),
            Picture::New { name, bytes } => self.upload(name, bytes, alt),
        }
    }
    fn one(&self, page: &Page, e: &Edit) -> Planned {
        let (item, title, before, after, version, touches);
        if !self.may.write {
            return Err(Cannot::Rights);
        }
        let whole = matches!(&e.what, What::Color { .. } | What::Style { reach: Reach::Everywhere, .. });
        if whole && !self.may.restyle || matches!(&e.what, What::Picture { picture: Picture::New { .. }, .. }) && !self.may.upload {
            return Err(Cannot::Rights);
        }
        if let What::Color { id, value } = &e.what {
            return Ok(Write { item: STYLES.into(), after: value.clone(), title: id.clone(), before: String::new(), version: String::new(), touches: None });
        }
        let name = e.on.item().ok_or(Cannot::Unknown)?;
        let part = page.parts.get(name);
        if part.is_none() && page.closed.iter().any(|c| c == name) {
            return Err(Cannot::Rights);
        }
        match &e.on {
            Origin::Field { field, .. } => {
                let part = part.ok_or(Cannot::Unknown)?;
                let f = part.fields.iter().find(|f| f.id == *field).ok_or(if part.variants.is_empty() { Cannot::Given } else { Cannot::Variants })?;
                let v = match &e.what {
                    What::Words(w) => typed(&f.value, w).ok_or(Cannot::Value)?,
                    What::Link(l) if matches!(f.value, Value::Link(_)) => Value::Link(l.clone()),
                    What::Picture { picture, .. } if matches!(f.value, Value::Picture(_)) => Value::Picture(Some(There { address: called(picture), ..There::default() })),
                    What::Value(v) => v.clone(),
                    _ => return Err(Cannot::Kind),
                };
                fits(f, &v)?;
                (before, after) = (shown(&f.value), shown(&v))
            }
            Origin::Piece { at, .. } => {
                let part = part.ok_or(Cannot::Unknown)?;
                if at.is_empty() && matches!(e.what, What::Add { .. }) {
                    return Ok(Write { item: name.into(), title: part.title.clone(), before: String::new(), after: String::new(), version: part.version.clone(), touches: part.touches });
                }
                let p = part.pieces.get(at).ok_or(Cannot::Unknown)?;
                let shows = p.shows.is_some() && matches!(e.what, What::Words(_) | What::Link(_) | What::Picture { .. });
                (before, after) = match &e.what {
                    _ if p.dated => return Err(Cannot::Dated),
                    _ if shows && p.words.is_none() && p.link.is_none() && p.picture.is_none() => return Err(Cannot::Given),
                    What::Words(w) => (plain(p.words.as_deref().ok_or(Cannot::Kind)?), plain(w)),
                    What::Link(l) => (p.link.clone().ok_or(Cannot::Kind)?, l.clone()),
                    What::Picture { picture, .. } => (p.picture.as_ref().ok_or(Cannot::Kind)?.address.clone(), called(picture)),
                    // What is not in blocks has no place for a look, nor for another block.
                    _ if !p.kind.contains('/') || at.contains('|') => return Err(Cannot::Kind),
                    What::Style { reach: Reach::Everywhere, .. } if p.shared.is_empty() => return Err(Cannot::Kind),
                    What::Style { style, .. } if !part.looks.is_empty() && !style.iter().all(|(k, _)| part.looks.iter().any(|l| l == k || l.strip_suffix("-top") == Some(k))) => return Err(Cannot::Kind),
                    What::Style { style, .. } => {
                        if style.iter().any(|(_, v)| v.contains([';', '{', '}', '<', '>', '\\', '@', '!']) || v.contains("url(")) {
                            return Err(Cannot::Value);
                        }
                        (String::new(), style.iter().map(|(k, v)| format!("{k}: {v}")).collect::<Vec<_>>().join("; "))
                    }
                    What::Copy if p.single => return Err(Cannot::Locked),
                    What::Copy | What::Add { .. } => Default::default(),
                    What::Repeat { count, by, .. } => {
                        let r = p.repeats.as_ref().ok_or(Cannot::Kind)?;
                        if r.page {
                            return Err(Cannot::Given);
                        }
                        if !(1..=100).contains(count) {
                            return Err(Cannot::Value);
                        }
                        (format!("{} {}", r.count, r.by), format!("{count} {by}"))
                    }
                    What::Remove if p.kept => return Err(Cannot::Locked),
                    What::Remove => (plain(p.words.as_deref().unwrap_or_default()), String::new()),
                    What::Move { .. } if p.stays => return Err(Cannot::Locked),
                    What::Move { near: Origin::Piece { item, at: near }, .. } if item == name && near != at && !near.starts_with(&format!("{at}.")) => {
                        if !part.pieces.contains_key(near) {
                            return Err(Cannot::Unknown);
                        }
                        Default::default()
                    }
                    What::Show(None) if !p.frees => return Err(Cannot::Kind),
                    What::Show(None) => (p.shows.as_deref().and_then(|f| field_of(page, name, f)).map(|f| f.name.clone()).unwrap_or_default(), String::new()),
                    What::Show(Some(_)) if p.takes == Takes::Nothing => return Err(Cannot::Kind),
                    What::Show(Some(id)) => {
                        let f = field_of(page, name, id).ok_or(Cannot::Unknown)?;
                        if !f.binds || matches!(f.value, Value::Picture(_)) != (p.takes == Takes::Picture) {
                            return Err(Cannot::Value);
                        }
                        (plain(p.words.as_deref().unwrap_or_default()), f.name.clone())
                    }
                    What::Move { .. } | What::Value(_) | What::Color { .. } | What::Another { .. } | What::Place { .. } => return Err(Cannot::Kind),
                }
            }
            Origin::Unknown => return Err(Cannot::Unknown),
        }
        let part = part.ok_or(Cannot::Unknown)?;
        (item, title, version, touches) = if whole { (STYLES.into(), part.title.clone(), String::new(), None) } else { (name.into(), part.title.clone(), part.version.clone(), part.touches) };
        Ok(Write { item, title, before, after, version, touches })
    }
}

impl Platform for WordPress {
    fn site(&mut self) -> Result<Site, Trouble> {
        let v = self.mcp.call("site", json!({}))?;
        let can = |k: &str| v["can"][k] == true;
        self.may = May { write: can("write"), publish: can("publish"), upload: can("upload"), restyle: can("restyle") };
        let tokens = |of: &str, value: &str, kind: &str| {
            let one = |t: &Json| Token { id: s(&t["slug"]), name: s(&t["name"]), value: s(&t[value]), used: t["used"].as_str().map_or_else(|| format!("var(--wp--preset--{kind}--{})", s(&t["slug"])), Into::into) };
            v[of].as_array().into_iter().flatten().map(one).collect()
        };
        Ok(Site {
            tool: "wordpress".into(),
            name: plain(&s(&v["name"])),
            address: s(&v["url"]),
            person: s(&v["person"]),
            may: self.may,
            lists: v["types"].as_array().into_iter().flatten().map(|t| List { id: s(&t["name"]), name: s(&t["label"]), count: t["count"].as_u64().unwrap_or(0) as usize, grows: t["create"] == true }).collect(),
            colors: tokens("colors", "color", "color"),
            fonts: tokens("fonts", "fontFamily", "font-family"),
            makers: v["makers"].as_array().into_iter().flatten().map(|m| (s(&m["id"]), s(&m["name"]))).collect(),
            components: vec![],
        })
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        let v = self.mcp.call("list", json!({ "type": list, "search": search, "page": page.max(1) }))?;
        Ok(Briefs { items: v["items"].as_array().into_iter().flatten().map(brief).collect(), pages: v["pages"].as_u64().unwrap_or(1) as usize })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        let v = self.mcp.call("read", json!({ "id": id }))?;
        Ok(Item { id: s(&v["id"]), list: s(&v["type"]), title: plain(&s(&v["title"])), address: s(&v["url"]), edit: s(&v["edit"]).split_once("://").filter(|u| matches!(u.0, "http" | "https")).map_or_else(String::new, |_| s(&v["edit"])), version: s(&v["version"]), fields: fields(&v["fields"]), options: options(&v["options"]), variants: variants(&v["variants"]), language: s(&v["language"]), translations: v["translations"].as_array().into_iter().flatten().map(brief).collect() })
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.site()?;
        let read = s(&self.mcp.call("preview", item.map_or(json!({ "marks": true }), |i| json!({ "id": i, "marks": true })))?["url"]);
        let html = self.net.send(Ask::get(&*read))?.good()?.bytes(PAGE)?;
        let html = String::from_utf8_lossy(&html);
        let (mut parts, mut closed) = (BTreeMap::new(), vec![]);
        for id in item.map(Into::into).into_iter().chain(named_in(&html)).collect::<BTreeSet<String>>().into_iter().take(PARTS) {
            match self.part(&id) {
                Ok(p) => drop(parts.insert(id, p)),
                // What this account may not change is shown all the same, and nothing of it moves.
                Err(Trouble::Refused(..)) => closed.push(id),
                Err(e) => return Err(e),
            }
        }
        Ok(Page { address: read.split(['?']).next().unwrap_or_default().into(), read, html: None, parts, closed, copies: false, plays: false })
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        let p = self.part(item)?;
        page.parts.insert(item.into(), p);
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        Ok(change(&self.mcp.call("create", json!({ "type": list, "title": title }))?["waiting"]))
    }
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble> {
        let options: Map<String, Json> = options.iter().map(|(k, v)| (k.clone(), json!(v))).collect();
        Ok(change(&self.mcp.call("create", json!({ "of": item, "options": options }))?["waiting"]))
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        edits.iter().map(|e| self.one(page, e)).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        let mut asks: Vec<(String, String, Map<String, Json>)> = vec![];
        for (e, w) in edits.iter().zip(self.plan(page, edits)) {
            let w = w.map_err(|c| Trouble::Refused(code(c).into(), String::new()))?;
            let i = asks.iter().position(|a| a.0 == w.item).unwrap_or_else(|| {
                let mut a = Map::new();
                a.insert("id".into(), json!(w.item));
                if !w.version.is_empty() {
                    a.insert("version".into(), json!(w.version));
                }
                asks.push((w.item.clone(), w.title.clone(), a));
                asks.len() - 1
            });
            let put = |a: &mut Map<String, Json>, name: &str, key: &str, v: Json| a.entry(name).or_insert_with(|| json!({}))[key] = v;
            let add = |a: &mut Map<String, Json>, name: &str, v: Json| {
                if let Some(all) = a.entry(name).or_insert_with(|| json!([])).as_array_mut() {
                    all.push(v)
                }
            };
            if let What::Color { id, value } = &e.what {
                put(&mut asks[i].2, "colors", id, json!(value));
                continue;
            }
            match &e.on {
                Origin::Field { item, field } => {
                    let old = page.parts.get(item).and_then(|p| p.fields.iter().find(|f| f.id == *field)).map(|f| &f.value);
                    let v = match &e.what {
                        What::Words(w) => old.and_then(|o| typed(o, w)).map(|v| written(&v)),
                        What::Link(l) => Some(json!(l)),
                        What::Picture { picture, alt } => Some(json!(self.picture(picture, alt.as_deref().unwrap_or_default())?.id.parse::<u64>().unwrap_or(0))),
                        What::Value(v) => Some(written(v)),
                        _ => None,
                    };
                    put(&mut asks[i].2, "fields", field, v.unwrap_or_default())
                }
                Origin::Piece { item, at } => {
                    let mut p = json!({ "at": at });
                    match &e.what {
                        What::Words(w) => p["html"] = json!(w),
                        What::Link(l) => p["link"] = json!(l),
                        What::Picture { picture, alt } => {
                            let id = self.picture(picture, alt.as_deref().unwrap_or_default())?.id.parse::<u64>().unwrap_or(0);
                            p["image"] = json!({ "id": id });
                            if let Some(a) = alt {
                                p["image"]["alt"] = json!(a)
                            }
                        }
                        What::Style { style, size, state, reach } => {
                            if *reach == Reach::Everywhere {
                                let kind = page.parts.get(item).and_then(|q| q.pieces.get(at)).map_or("", |q| &q.shared);
                                p = json!({ "what": kind })
                            }
                            p["style"] = json!(style.iter().map(|(k, v)| (k.clone(), json!(v))).collect::<Map<_, _>>());
                            for (k, v) in [("size", size_of(*size)), ("state", state_of(*state))] {
                                if !v.is_empty() {
                                    p[k] = json!(v)
                                }
                            }
                            if *reach == Reach::Everywhere {
                                add(&mut asks[i].2, "looks", p);
                                continue;
                            }
                        }
                        What::Add { new, side } => {
                            // A page of a builder says which looks it has a setting for, one in blocks takes them all.
                            let part = page.parts.get(item);
                            if part.is_some_and(|p| if at.is_empty() { !p.looks.is_empty() } else { p.pieces.get(at).is_some_and(|q| q.kind.starts_with(ELEMENTOR)) }) {
                                let design = new.iter().map(|n| self.design(n)).collect::<Result<Vec<_>, _>>()?;
                                p["insert"] = json!({ "design": design, "side": side_of(*side) })
                            } else {
                                let (mut blocks, near) = (String::new(), Dress::default());
                                for n in new {
                                    self.blocks(n, (!at.is_empty()).then_some(&near), &mut blocks)?
                                }
                                p["insert"] = json!({ "blocks": blocks, "side": side_of(*side) })
                            }
                        }
                        What::Copy => p["copy"] = json!(true),
                        What::Repeat { count, by, down } => p["repeat"] = json!({ "count": count, "by": by, "down": down }),
                        What::Move { near: Origin::Piece { at, .. }, side } => p["move"] = json!({ "near": at, "side": side_of(*side) }),
                        What::Remove => p["remove"] = json!(true),
                        What::Show(f) => p["bind"] = json!(f.as_deref().unwrap_or_default()),
                        What::Move { .. } | What::Value(_) | What::Color { .. } | What::Another { .. } | What::Place { .. } => continue,
                    }
                    add(&mut asks[i].2, "pieces", p)
                }
                Origin::Unknown => {}
            }
        }
        // One content is one change: when one is refused, the others are there and said so.
        Ok(asks
            .into_iter()
            .map(|(item, title, a)| {
                let v = self.mcp.call("change", Json::Object(a));
                let left = v.iter().flat_map(|v| v["left"].as_array()).flatten().map(s).collect();
                Sent { item, title, done: v.map(|v| v["waiting"].is_object().then(|| change(&v["waiting"]))), left }
            })
            .collect())
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        Ok(self.mcp.call("changes", json!({ "state": if live { "live" } else { "waiting" } }))?["changes"].as_array().into_iter().flatten().map(change).collect())
    }
    fn publish(&mut self, id: &str, over: bool) -> Result<Change, Trouble> {
        Ok(change(&self.mcp.call("publish", json!({ "change": number(id), "over": over }))?))
    }
    fn undo(&mut self, id: &str, over: bool) -> Result<Change, Trouble> {
        Ok(change(&self.mcp.call("undo", json!({ "change": number(id), "over": over }))?))
    }
    fn discard(&mut self, id: &str) -> Result<(), Trouble> {
        self.mcp.call("discard", json!({ "change": number(id) })).map(drop)
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        use base64::Engine;
        let v = self.mcp.call("upload", json!({ "name": name, "data": base64::engine::general_purpose::STANDARD.encode(bytes), "alt": alt }))?;
        there(&v).ok_or(Trouble::Said(String::new()))
    }
}

impl WordPress {
    /// A piece of design for a page made with Elementor: our plugin makes its elements.
    fn design(&mut self, n: &New) -> Result<Json, Trouble> {
        let look = |s: &Style| Json::Object(s.iter().map(|(k, v)| (k.clone(), json!(v))).collect());
        // What its elements have by themselves is not in the design, and what holds on a tablet holds on a phone there.
        let own = |s: &Dress, plain: &[(&str, &str)]| if s.is_none() { s.clone() } else { s.clone().unless(plain).falling() };
        let more = |s: &Dress| s.looks.iter().map(|(size, state, s)| json!({ "size": size_of(*size), "state": state_of(*state), "style": look(s) })).collect::<Vec<_>>();
        let of = |mut v: Json, s: Dress| {
            v["style"] = look(&s);
            if !s.looks.is_empty() {
                v["looks"] = json!(more(&s))
            }
            v
        };
        Ok(match n {
            New::Box { name, link, style, inner } => of(json!({ "kind": "box", "name": name, "link": link, "inner": inner.iter().map(|n| self.design(n)).collect::<Result<Vec<_>, _>>()? }), own(style, &[("margin", "0"), ("padding", "0"), ("min-width", "0"), ("width", "auto")])),
            New::Words { level, html, style } => of(json!({ "kind": "words", "level": level, "html": html }), own(style, PLAIN_WORDS)),
            New::Picture { picture, alt, style } => of(json!({ "kind": "picture", "image": number(&self.picture(picture, alt)?.id) }), own(style, PLAIN_PICTURE)),
            New::Button { html, link, style } => of(json!({ "kind": "button", "html": html, "link": link }), own(style, &[PLAIN_BUTTON, PLAIN_WORDS, PLAIN_LINK].concat())),
            New::Drawing { svg, style } => of(json!({ "kind": "drawing", "svg": crate::drawing::written(svg, " width=\"100%\"", false).ok_or(Trouble::Refused("value".into(), String::new()))? }), own(style, &[("padding", "0"), ("min-width", "0")])),
        })
    }
    /// A piece of design in the blocks of WordPress, written as its editor writes them; a look goes in the block,
    /// where our plugin reads it.
    /// `around` is the box it goes in, nothing for the page itself.
    fn blocks(&mut self, n: &New, around: Option<&Dress>, out: &mut String) -> Result<(), Trouble> {
        let with = |mut a: Json, style: &Dress, name: &str| {
            if !name.is_empty() {
                a["metadata"]["name"] = json!(name)
            }
            let mut rules = Map::new();
            for (when, s) in std::iter::once(("all".to_string(), &style.base)).chain(style.looks.iter().map(|l| (format!("{}{}", size_of(l.0), state_of(l.1)), &l.2))) {
                let s: Map<_, _> = s.iter().filter(|s| !s.1.is_empty()).map(|(k, v)| (k.clone(), json!(v))).collect();
                if !s.is_empty() {
                    rules.insert(when, json!(s));
                }
            }
            if !rules.is_empty() {
                a["metadata"]["kalka"] = json!(rules)
            }
            attributes(&a)
        };
        let own = |s: &Dress, plain: &[(&str, &str)]| if s.is_none() { s.clone() } else { s.clone().unless(plain) };
        match n {
            New::Box { name, link, style, inner } => {
                // A group cannot lead anywhere by itself: our plugin makes a link of it as it is shown.
                let mut a = if link.is_empty() { json!({}) } else { json!({ "metadata": { "kalkaLink": link } }) };
                // As wide as the page and not as its words, when it is: the theme then says its sides.
                let full = around.is_none() && style.get("width") == Some("100%");
                let mut look = own(style, PLAIN_BOX);
                if full {
                    a["align"] = json!("full");
                    look = look.only(|k| !matches!(k, "margin" | "margin-left" | "margin-right" | "width" | "max-width")).unless(&[("margin-top", "0"), ("margin-bottom", "0")])
                }
                if !link.is_empty() {
                    look = own(&look, PLAIN_LINK)
                }
                out.push_str(&format!("<!-- wp:group {}-->\n<div class=\"wp-block-group{}\">", with(a, &look, name), if full { " alignfull" } else { "" }));
                for (i, one) in inner.iter().enumerate() {
                    if i > 0 {
                        out.push_str("\n\n")
                    }
                    self.blocks(one, Some(style), out)?
                }
                out.push_str("</div>\n<!-- /wp:group -->")
            }
            New::Words { level: 0, html, style } => out.push_str(&format!("<!-- wp:paragraph {}-->\n<p>{html}</p>\n<!-- /wp:paragraph -->", with(json!({}), &own(style, PLAIN_WORDS), ""))),
            New::Words { level, html, style } => {
                let l = (*level).min(6);
                let a = if l == 2 { json!({}) } else { json!({ "level": l }) };
                out.push_str(&format!("<!-- wp:heading {}-->\n<h{l} class=\"wp-block-heading\">{html}</h{l}>\n<!-- /wp:heading -->", with(a, &own(style, PLAIN_WORDS), "")))
            }
            New::Picture { picture, alt, style } => {
                let p = self.picture(picture, alt)?;
                let id = number(&p.id);
                out.push_str(&format!(
                    "<!-- wp:image {}-->\n<figure class=\"wp-block-image\"><img src=\"{}\" alt=\"{}\" class=\"wp-image-{id}\"/></figure>\n<!-- /wp:image -->",
                    with(json!({ "id": id }), &own(style, PLAIN_PICTURE), ""),
                    quoted(&p.address),
                    quoted(alt)
                ))
            }
            New::Button { html, link, style } => {
                // Two boxes stand around the link of a button: the first is where the button is, the second fills it.
                let (mut place, mut look) = (style.clone(), style.clone());
                if !style.is_none() {
                    place = style.only(places).unless(PLAIN_PICTURE).unless(&[("align-items", "stretch")]);
                    if !around.is_some_and(|a| a.get("display").is_some_and(|d| d.contains("flex") || d.contains("grid"))) {
                        place = place.unless(&[("width", "fit-content")])
                    }
                    // Its words are held by the link itself, which is no flex box there.
                    let middle = |s: &mut Style| {
                        let of = |s: &Style, k: &str| s.iter().find(|x| x.0 == k).map(|x| x.1.clone());
                        for (from, to) in [("justify-content", "text-align"), ("align-items", "align-content")] {
                            if let Some(v) = of(s, from).filter(|_| of(s, "flex-direction").is_none_or(|d| !d.starts_with("column"))) {
                                s.retain(|x| x.0 != to);
                                s.push((to.into(), v.trim_start_matches("flex-").into()))
                            }
                        }
                        s.retain(|x| !matches!(x.0.as_str(), "display" | "justify-content" | "align-items" | "flex-direction" | "flex-wrap" | "gap" | "row-gap" | "column-gap"))
                    };
                    look = own(style, &[PLAIN_BUTTON, PLAIN_WORDS, PLAIN_LINK].concat()).only(|k| !places(k));
                    middle(&mut look.base);
                    look.looks.iter_mut().for_each(|l| middle(&mut l.2));
                    look.base.extend([("display".into(), "grid".into()), ("flex-grow".into(), "1".into())])
                }
                out.push_str(&format!(
                    "<!-- wp:buttons {}-->\n<div class=\"wp-block-buttons\"><!-- wp:button {}-->\n<div class=\"wp-block-button\"><a class=\"wp-block-button__link wp-element-button\"{}>{html}</a></div>\n<!-- /wp:button --></div>\n<!-- /wp:buttons -->",
                    with(json!({}), &place, ""),
                    with(json!({}), &look, ""),
                    if link.is_empty() { String::new() } else { format!(" href=\"{}\"", quoted(link)) }
                ))
            }
            New::Drawing { svg, style } => {
                let svg = crate::drawing::written(svg, "", false).ok_or(Trouble::Refused("value".into(), String::new()))?;
                out.push_str(&format!("<!-- wp:html {}-->\n{svg}\n<!-- /wp:html -->", with(json!({}), &own(style, PLAIN_PICTURE), "")))
            }
        }
        Ok(())
    }
}
/// What says where something is in what holds it, and how wide it is there.
fn places(name: &str) -> bool {
    matches!(name, "position" | "top" | "right" | "bottom" | "left" | "z-index" | "order" | "align-self" | "justify-self" | "width" | "min-width" | "max-width") || ["margin", "inset", "flex-grow", "flex-shrink", "flex-basis", "grid-column", "grid-row", "grid-area"].iter().any(|p| name.starts_with(p)) || name == "flex"
}
fn size_of(s: Size) -> &'static str {
    match s {
        Size::All => "",
        Size::Tablet => "tablet",
        Size::Phone => "mobile",
    }
}
fn state_of(s: State) -> &'static str {
    match s {
        State::Always => "",
        State::Hover => ":hover",
        State::Focus => ":focus",
        State::Pressed => ":active",
    }
}
/// The settings of a block in its comment: nothing in them can end it.
fn attributes(a: &Json) -> String {
    if a.as_object().is_none_or(Map::is_empty) {
        return String::new();
    }
    format!("{} ", a.to_string().replace("\\\"", "\\u0022").replace("--", "\\u002d\\u002d").replace('<', "\\u003c").replace('>', "\\u003e").replace('&', "\\u0026"))
}
fn quoted(s: &str) -> String {
    s.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;")
}

fn number(id: &str) -> u64 {
    id.parse().unwrap_or(0)
}
fn side_of(s: Side) -> &'static str {
    match s {
        Side::Before => "before",
        Side::After => "after",
    }
}
fn change(v: &Json) -> Change {
    Change { id: s(&v["change"]), item: s(&v["id"]), title: s(&v["title"]), person: s(&v["by"]), live: v["state"] == "live" }
}
fn there(v: &Json) -> Option<There> {
    v["url"].as_str().map(|u| There { id: s(&v["id"]), address: u.into(), alt: s(&v["alt"]) })
}
/// The blocks inside others, by their place.
fn tree(v: &Json, out: &mut BTreeMap<String, Piece>, deep: usize) {
    for b in v.as_array().into_iter().flatten().filter(|_| deep < 100) {
        let locked = |w: &str| b["locked"].as_array().is_some_and(|l| l.iter().any(|x| x == w));
        // All blocks of a kind can look the same; elements of Elementor only share the classes they have.
        let shared = b["shared"].as_str().map_or_else(|| if s(&b["block"]).starts_with(ELEMENTOR) { String::new() } else { s(&b["block"]) }, Into::into);
        out.insert(s(&b["at"]), Piece { kind: s(&b["block"]), shared, single: locked("copy"), dated: b["old"] == true, // WordPress keeps some of its signs as markup.
            name: one_line(&s(&b["name"])), stays: locked("move"), kept: locked("remove"), shows: b["shows"].as_str().map(Into::into), takes: match b["binds"].as_str() {
                Some("words") => Takes::Words,
                Some("picture") => Takes::Picture,
                _ => Takes::Nothing,
            }, frees: b["bound"] == true, repeats: repeat(&b["repeats"]), ..Piece::default() });
        tree(&b["blocks"], out, deep + 1)
    }
}
fn brief(i: &Json) -> Brief {
    Brief {
        id: s(&i["id"]),
        title: plain(&s(&i["title"])),
        draft: i["status"].as_str().is_some_and(|s| s != "publish"),
        address: s(&i["url"]),
        picture: s(&i["picture"]["url"]),
        price: i["price"].as_str().and_then(|p| Money::read(p, i["currency"].as_str()?)),
        waiting: i["waiting"] == true,
        language: s(&i["language"]),
    }
}
fn repeat(v: &Json) -> Option<Repeat> {
    let n = |k: &str| v[k].as_u64().map(|n| n as usize);
    v.is_object().then(|| Repeat {
        list: s(&v["list"]),
        count: n("count").unwrap_or(0),
        by: s(&v["by"]),
        down: v["down"] == true,
        page: v["page"] == true,
        only: v["only"].as_array().into_iter().flatten().map(s).collect(),
        skips: n("skips").unwrap_or(0),
        total: n("total"),
        more: v["more"] == true,
        none: v["none"] == true,
    })
}
fn options(v: &Json) -> Vec<Options> {
    v.as_array().into_iter().flatten().map(|o| Options { name: s(&o["name"]), values: o["values"].as_array().into_iter().flatten().map(s).collect() }).collect()
}
fn variants(v: &Json) -> Vec<Variant> {
    let one = |v: &Json| {
        let money = |k: &str| Money::read(v[k].as_str()?, v["currency"].as_str()?);
        let (price, before) = (money("price"), money("regular_price"));
        Variant {
            id: s(&v["id"]),
            options: v["options"].as_array().into_iter().flatten().map(|o| (s(&o["name"]), s(&o["value"]))).collect(),
            before: before.filter(|b| Some(b) != price.as_ref()),
            price,
            picture: there(&v["picture"]),
            sku: s(&v["sku"]),
            stock: v["stock"].as_i64(),
            sold_out: v["sold_out"] == true,
            hidden: v["hidden"] == true,
            inherits: v["inherits"].as_array().into_iter().flatten().map(s).collect(),
            waiting: v["waiting"] == true,
        }
    };
    v.as_array().into_iter().flatten().map(one).collect()
}
/// The items the elements of a page say they come from.
fn named_in(html: &str) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    for (name, sign) in [(FROM, '@'), (FIELD, '#')] {
        for one in html.split(&format!("{name}=\"")).skip(1) {
            if let Some((item, _)) = one.split('"').next().and_then(|v| v.rsplit_once(sign)) {
                out.insert(plain(item));
            }
        }
    }
    out
}
fn fields(v: &Json) -> Vec<Field> {
    v.as_array()
        .into_iter()
        .flatten()
        .map(|f| {
            let v = &f["value"];
            let value = match f["kind"].as_str().unwrap_or_default() {
                "text" => Value::Text(s(v)),
                "rich" => Value::Rich(s(v)),
                "number" => Value::Number(v.as_f64().or_else(|| v.as_str()?.parse().ok())),
                "price" => Value::Price(s(v), s(&f["currency"])),
                "date" => {
                    // `20261231`
                    let d = s(v);
                    Value::Date(if d.len() == 8 && d.is_ascii() { format!("{}-{}-{}", &d[..4], &d[4..6], &d[6..]) } else { d })
                }
                "moment" => Value::Moment(s(v)),
                "color" => Value::Color(s(v)),
                "image" => Value::Picture(there(v)),
                "pictures" => Value::Pictures(v.as_array().into_iter().flatten().filter_map(there).collect()),
                "link" => Value::Link(s(v)),
                "yes" => Value::Yes(*v == true || *v == "1" || *v == 1),
                kind @ ("choice" | "several") => {
                    let all = match &f["choices"] {
                        Json::Object(o) => o.iter().map(|(k, v)| (k.clone(), s(v))).collect(),
                        // A list whose keys are 0, 1, 2 comes as one.
                        Json::Array(a) => a.iter().enumerate().map(|(i, v)| (i.to_string(), s(v))).collect(),
                        _ => ["draft", "publish"].map(|x| (x.to_string(), x.to_string())).into(),
                    };
                    if kind == "several" { Value::Several(v.as_array().into_iter().flatten().map(s).collect(), all) } else { Value::Choice(s(v), all) }
                }
                "refs" | "posts" => Value::Items(v.as_array().into_iter().flatten().map(|i| (s(&i["id"]), plain(&s(&i["title"])))).collect()),
                _ => Value::Other(s(v)),
            };
            let fixed = f["fixed"] == true || matches!(value, Value::Other(_));
            let from = f["from"].as_array().into_iter().flatten().map(s).collect();
            let count = |k: &str| f[k].as_u64().map(|n| n as usize);
            Field { id: s(&f["name"]), name: s(&f["label"]), value, fixed, needed: f["needed"] == true, from, most: count("most"), least: f["min"].as_f64(), greatest: f["max"].as_f64(), lost: count("lost").unwrap_or(0), binds: f["binds"] == true, ..Field::default() }
        })
        .collect()
}
/// A field an element of this item can show: of the item, or for a template of what it is drawn with.
fn field_of<'a>(page: &'a Page, item: &str, id: &str) -> Option<&'a Field> {
    page.parts.get(item).into_iter().chain(page.parts.values()).flat_map(|p| &p.fields).find(|f| f.id == id)
}
fn written(v: &Value) -> Json {
    match v {
        Value::Text(s) | Value::Rich(s) | Value::Link(s) | Value::Color(s) | Value::Moment(s) | Value::Other(s) | Value::Price(s, _) | Value::Choice(s, _) => json!(s),
        Value::Number(n) => n.map_or(json!(""), |n| if n.fract() == 0.0 && n.abs() < 9e15 { json!(n as i64) } else { json!(n) }),
        Value::Date(d) => json!(d.replace('-', "")),
        Value::Picture(p) => json!(p.as_ref().map_or(0, |p| number(&p.id))),
        Value::Pictures(all) => json!(all.iter().map(|p| number(&p.id)).collect::<Vec<_>>()),
        Value::Several(some, _) => json!(some),
        Value::Yes(y) => json!(y),
        Value::Items(all) => json!(all.iter().map(|i| number(&i.0)).collect::<Vec<_>>()),
    }
}
