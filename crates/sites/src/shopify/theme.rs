// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a theme keeps of what its owner chose: which sections a page is made of, in what order, and the settings of
//! each. All of it is in files of data, `templates/*.json`, `sections/*.json` and `config/settings_data.json`; what the
//! settings are is in the code of the theme, which is read here and never written.
use super::content::{Entry, Place, Read};
use super::value::{Kind, value};
use crate::book::About;
use crate::model::*;
use crate::{plain, s};
use serde_json::{Value as Json, json};
use std::collections::BTreeMap;

pub const ITEM: &str = "theme:";
pub const DATA: &str = "config/settings_data.json";
pub const SHOP_IMAGE: &str = "shopify://shop_images/";
/// The most a section takes of CSS of its own.
const MOST_CSS: usize = 500;

/// A file of data as the theme has it.
#[derive(Clone, Debug, PartialEq)]
pub struct File {
    /// The notice Shopify writes above it.
    head: String,
    pub tree: Json,
    /// What it writes instead of these, as Shopify does in some: `<\/`, or every `\/`.
    slashes: &'static str,
}
impl File {
    pub fn read(text: &str) -> Option<File> {
        let text = text.trim_start_matches('\u{feff}');
        let start = text.trim_start();
        let end = if start.starts_with("/*") { text.find("*/")? + 2 } else { 0 };
        let end = end + text[end..].len() - text[end..].trim_start().len();
        let tree: Json = serde_json::from_str(&text[end..]).ok()?;
        let body = &text[end..];
        let slashes = if body.contains("\\/") && !body.replace("\\/", "").contains('/') { "/" } else if body.contains("<\\/") { "</" } else { "" };
        tree.is_object().then(|| File { head: text[..end].into(), tree, slashes })
    }
    pub fn text(&self) -> String {
        let t = serde_json::to_string_pretty(&self.tree).unwrap_or_default();
        format!("{}{}\n", self.head, if self.slashes.is_empty() { t } else { t.replace(self.slashes, &self.slashes.replace('/', "\\/")) })
    }
}

/// What the code of the theme says of its sections, its blocks and its own settings.
#[derive(Clone, Debug, Default)]
pub struct Kinds {
    /// `sections/hero`, `blocks/text`.
    pub all: BTreeMap<String, Json>,
    pub settings: Json,
    /// The words its settings are called by, in English.
    pub words: Json,
}
impl Kinds {
    /// Learns from a file of the theme, when it says something.
    pub fn learn(&mut self, name: &str, text: &str) {
        if let Some(n) = name.strip_suffix(".liquid") {
            if let Some(v) = schema(text) {
                self.all.insert(n.into(), v);
            }
        } else if name == "config/settings_schema.json" {
            self.settings = crate::loose(text).unwrap_or_default()
        } else if name.starts_with("locales/") && name.ends_with(".default.schema.json") {
            self.words = crate::loose(text).unwrap_or_default()
        }
    }
    fn called(&self, v: &Json) -> String {
        let t = s(v);
        let Some(at) = t.strip_prefix("t:") else { return t };
        let said = self.words.pointer(&format!("/{}", at.replace('.', "/"))).and_then(Json::as_str);
        said.map_or_else(|| at.trim_end_matches(".label").trim_end_matches(".name").rsplit('.').next().unwrap_or(at).replace('_', " "), Into::into)
    }
}
/// The description a section or a block gives of itself.
fn schema(liquid: &str) -> Option<Json> {
    let mut from = 0;
    loop {
        let open = from + liquid[from..].find("{%")?;
        let shut = open + liquid[open..].find("%}")?;
        let tag = liquid[open + 2..shut].trim_matches(['-', ' ', '\n', '\t', '\r']);
        if tag == "schema" {
            let rest = &liquid[shut + 2..];
            let end = rest.match_indices("{%").find(|(i, _)| rest[i + 2..].trim_start_matches(['-', ' ', '\n', '\t', '\r']).starts_with("endschema"))?.0;
            return crate::loose(rest[..end].trim());
        }
        from = shut
    }
}

/// A section, or a block of one, where it is in its file.
#[derive(Clone, Debug)]
pub struct Spot {
    /// `hero.text`, or nothing for the settings of the whole theme.
    pub at: String,
    /// Where it is, as a pointer in the file, and where its settings are.
    pub here: String,
    pub settings: String,
    pub name: String,
    pub kind: String,
    /// What its settings are.
    pub rules: Json,
    /// The code of the theme puts it there: it has no order and does not go.
    pub stays: bool,
    pub off: bool,
}
/// A name in a pointer.
fn step(k: &str) -> String {
    k.replace('~', "~0").replace('/', "~1")
}
/// Its settings, before the first time someone changes them, are those of a style of the theme.
pub fn settled(tree: &Json) -> Json {
    let mut t = tree.clone();
    if let Some(name) = t["current"].as_str().map(String::from) {
        t["current"] = t["presets"][&name].clone()
    }
    t
}
pub fn spots(kinds: &Kinds, file: &str, tree: &Json) -> Vec<Spot> {
    let mut out = vec![];
    if file == DATA {
        let rules: Vec<Json> = kinds.settings.as_array().into_iter().flatten().flat_map(|g| g["settings"].as_array().into_iter().flatten()).cloned().collect();
        for g in rules.iter().filter(|r| r["type"] == "color_scheme_group") {
            let id = s(&g["id"]);
            for (k, _) in tree["current"][&id].as_object().into_iter().flatten() {
                let here = format!("/current/{}/{}", step(&id), step(k));
                out.push(Spot { at: format!("{id}.{k}"), settings: format!("{here}/settings"), here, name: k.clone(), kind: "colors".into(), rules: g["definition"].clone(), stays: true, off: false })
            }
        }
        out.push(Spot { at: String::new(), here: "/current".into(), settings: "/current".into(), name: String::new(), kind: String::new(), rules: json!(rules), stays: true, off: false });
    }
    let (list, at) = if file == DATA { (&tree["current"]["sections"], "/current/sections") } else { (&tree["sections"], "/sections") };
    for k in ordered(list, if file == DATA { &Json::Null } else { &tree["order"] }) {
        let v = &list[&k];
        let rules = kinds.all.get(&format!("sections/{}", s(&v["type"]))).cloned().unwrap_or_default();
        let name = if v["name"].is_string() { kinds.called(&v["name"]) } else { kinds.called(&rules["name"]) };
        let spot = Spot { at: k.clone(), here: format!("{at}/{}", step(&k)), settings: format!("{at}/{}/settings", step(&k)), name: if name.is_empty() { k.clone() } else { name }, kind: s(&v["type"]), rules: rules["settings"].clone(), stays: file == DATA, off: v["disabled"] == true };
        blocks(kinds, v, &rules, spot, &mut out, 0)
    }
    out
}
/// Those of a list in the order it gives, then those it forgets.
fn ordered(list: &Json, order: &Json) -> Vec<String> {
    let mut all: Vec<String> = order.as_array().into_iter().flatten().map(s).filter(|k| list[k].is_object()).collect();
    all.extend(list.as_object().into_iter().flatten().map(|(k, _)| k.clone()).filter(|k| !all.contains(k)).collect::<Vec<_>>());
    all
}
fn blocks(kinds: &Kinds, v: &Json, rules: &Json, spot: Spot, out: &mut Vec<Spot>, deep: usize) {
    let of = spot.clone();
    out.push(spot);
    if deep > 8 {
        return;
    }
    for k in ordered(&v["blocks"], &v["block_order"]) {
        let b = &v["blocks"][&k];
        let kind = s(&b["type"]);
        // Its own kind of block, or one all sections share.
        let own = rules["blocks"].as_array().into_iter().flatten().find(|r| r["type"] == kind.as_str() && r["settings"].is_array()).or_else(|| kinds.all.get(&format!("blocks/{kind}"))).cloned().unwrap_or_default();
        let name = if b["name"].is_string() { kinds.called(&b["name"]) } else { kinds.called(&own["name"]) };
        let here = format!("{}/blocks/{}", of.here, step(&k));
        let one = Spot { at: format!("{}.{k}", of.at), settings: format!("{here}/settings"), here, name: format!("{}, {}", of.name, if name.is_empty() { &kind } else { &name }), kind, rules: own["settings"].clone(), stays: of.stays || b["static"] == true, off: of.off || b["disabled"] == true };
        blocks(kinds, b, &own, one, out, deep + 1)
    }
}

/// How a setting is read, by what its code says of it.
fn sort(rule: &Json, schemes: &[(String, String)], kinds: &Kinds) -> Option<Kind> {
    Some(match rule["type"].as_str()? {
        "header" | "paragraph" | "color_scheme_group" => return None,
        "text" | "textarea" | "liquid" | "html" | "color_background" => Kind::Text,
        "richtext" | "inline_richtext" => Kind::Html,
        "checkbox" => Kind::Yes,
        "range" => Kind::Measure(rule["min"].as_f64().unwrap_or(0.0), rule["step"].as_f64().unwrap_or(1.0)),
        "number" => Kind::Measure(0.0, 0.0),
        "select" | "radio" => Kind::Choice(rule["options"].as_array().into_iter().flatten().map(|o| (s(&o["value"]), kinds.called(&o["label"]))).collect()),
        "text_alignment" => Kind::Choice([("left", "Left"), ("center", "Center"), ("right", "Right")].map(|(a, b)| (a.into(), b.into())).into()),
        "color_scheme" => Kind::Choice(schemes.to_vec()),
        "color" => Kind::Color,
        "url" => Kind::Link,
        "image_picker" => Kind::File,
        k @ ("collection" | "product" | "page" | "blog") => Kind::Handles(k.into()),
        "collection_list" => Kind::Handles("collection".into()),
        "product_list" => Kind::Handles("product".into()),
        _ => Kind::Shown,
    })
}
/// The colour schemes a section chooses from.
pub fn schemes(kinds: &Kinds, data: &Json) -> Vec<(String, String)> {
    let id = kinds.settings.as_array().into_iter().flatten().flat_map(|g| g["settings"].as_array().into_iter().flatten()).find(|r| r["type"] == "color_scheme_group").map(|r| s(&r["id"])).unwrap_or_default();
    settled(data)["current"][&id].as_object().into_iter().flatten().map(|(k, _)| (k.clone(), k.clone())).collect()
}
/// Whether what is kept takes something from a content as the page is drawn, or from the theme.
pub fn dynamic(raw: &Json) -> bool {
    raw.as_str().is_some_and(|t| t.contains("{{") || t.contains("{%"))
}
/// A file of the theme as an item: each setting is a field of it.
pub fn read(kinds: &Kinds, file: &str, tree: &Json, schemes: &[(String, String)], site: &str) -> Read {
    let tree = if file == DATA { settled(tree) } else { tree.clone() };
    let mut r = Read { id: format!("{ITEM}{file}"), list: "theme".into(), title: titled(file), address: site.into(), ..Read::default() };
    for spot in spots(kinds, file, &tree) {
        for rule in spot.rules.as_array().into_iter().flatten() {
            let Some(kind) = sort(rule, schemes, kinds) else { continue };
            let key = s(&rule["id"]);
            let at = format!("{}/{}", spot.settings, step(&key));
            // One nobody set says what its code gives it.
            let raw = tree.pointer(&at).cloned().unwrap_or_else(|| match &rule["default"] {
                // Written in the words of the theme, in its first language.
                Json::String(t) if t.starts_with("t:") => json!(kinds.called(&rule["default"])),
                d => d.clone(),
            });
            let label = kinds.called(&rule["label"]);
            let name = if spot.name.is_empty() { label } else { format!("{}, {label}", spot.name) };
            let many = s(&rule["type"]).ends_with("_list");
            let mut field = Field { id: format!("{}/{key}", spot.at), name, least: rule["min"].as_f64(), greatest: rule["max"].as_f64(), ..Field::default() };
            if let Kind::Handles(k) = &kind {
                field.most = Some(if many { rule["limit"].as_u64().unwrap_or(50) as usize } else { 1 });
                field.from = if k == "blog" { vec![] } else { vec![k.clone()] };
                // The list of blogs is the list of lists: nothing to choose from yet.
                field.fixed = k == "blog"
            }
            let kind = if dynamic(&raw) && !matches!(kind, Kind::Text | Kind::Html) { Kind::Shown } else { kind };
            if kind == Kind::File && !s(&raw).is_empty() {
                let name = s(&raw).trim_start_matches(SHOP_IMAGE).to_string();
                r.about.insert(s(&raw), About { address: format!("{}/cdn/shop/files/{name}", site.trim_end_matches('/')), ..About::default() });
            }
            r.entries.push(Entry { field, kind, raw, place: Place::Set(at) })
        }
    }
    r.tree = tree;
    r
}
/// `templates/product.shoes.json` is the products that chose it.
pub fn titled(file: &str) -> String {
    let bare = file.trim_end_matches(".json").rsplit('/').next().unwrap_or(file);
    match bare {
        "settings_data" => "The whole site".into(),
        "header-group" => "Header".into(),
        "footer-group" => "Footer".into(),
        "index" => "Home".into(),
        b => {
            let b = b.replace(['-', '.', '_'], " ");
            let mut c = b.chars();
            c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
        }
    }
}
/// The sections and blocks of a file, and their settings that are words, pictures or links.
pub fn pieces(kinds: &Kinds, file: &str, r: &Read, links: &BTreeMap<String, String>) -> BTreeMap<String, Piece> {
    let mut out = BTreeMap::new();
    for spot in spots(kinds, file, &r.tree).into_iter().filter(|s| !s.at.is_empty()) {
        out.insert(spot.at.clone(), Piece { kind: spot.kind.clone(), name: spot.name.clone(), stays: spot.stays, single: spot.stays, ..Piece::default() });
    }
    for e in &r.entries {
        let Some((at, _)) = e.field.id.split_once('/').filter(|(at, _)| !at.is_empty() && out.contains_key(*at)) else { continue };
        let mut p = Piece { kind: out[at].kind.clone(), name: e.field.name.clone(), stays: out[at].stays, single: true, ..Piece::default() };
        match value(&e.kind, &e.raw, &r.about).0 {
            Value::Text(t) | Value::Rich(t) => {
                p.shows = source(&t).map(|t| field_of(&t));
                p.frees = p.shows.is_some();
                p.takes = if about(file).is_some() { Takes::Words } else { Takes::Nothing };
                p.words = Some(t);
                p.link = links.get(&e.field.id).and_then(|l| r.entry(l)).map(|l| s(&l.raw));
            }
            Value::Picture(there) => p.picture = there,
            _ => continue,
        }
        out.insert(e.field.id.clone(), p);
    }
    out
}
/// The kind of content a template is about.
pub fn about(file: &str) -> Option<&'static str> {
    let name = file.strip_prefix("templates/")?.split('.').next()?;
    ["product", "collection", "page", "article"].into_iter().find(|k| *k == name)
}
const SAID: &[(&str, &str)] = &[("title", "title"), ("body", "description"), ("vendor", "vendor"), ("type", "type")];
/// How a theme names a field of the content its page is about.
fn said_by(kind: &str, field: &str) -> Option<String> {
    if let Some((_, name)) = SAID.iter().find(|s| s.0 == field && (kind == "product" || s.0 == "title" || s.0 == "body")) {
        return Some(format!("{kind}.{}", if *name == "description" && matches!(kind, "page" | "article") { "content" } else { name }));
    }
    let (space, key) = field.split_once('.')?;
    let good = |t: &str| !t.is_empty() && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    (good(space) && good(key)).then(|| format!("{kind}.metafields.{space}.{key}.value"))
}
/// Which field that is, to whoever reads it.
pub fn field_of(said: &str) -> String {
    let said = said.strip_prefix("closest.").unwrap_or(said);
    let rest = said.split_once('.').map_or(said, |r| r.1);
    if let Some(m) = rest.strip_prefix("metafields.") {
        return m.trim_end_matches(".value").into();
    }
    let name = if rest == "content" { "description" } else { rest };
    SAID.iter().find(|s| s.1 == name).map_or(String::new(), |s| s.0.into())
}
/// Whether that is about a content of this kind: `product.title` says nothing of a collection.
pub fn is_of(said: &str, item: &str) -> bool {
    let kind = said.strip_prefix("closest.").unwrap_or(said).split('.').next().unwrap_or_default();
    item.rsplit('/').nth(1).is_some_and(|k| k.eq_ignore_ascii_case(kind))
}
/// What words show when they are only that: `product.title` in `<h3>{{ product.title }}</h3>`.
pub fn source(t: &str) -> Option<String> {
    let t = plain(t);
    let one = t.strip_prefix("{{")?.strip_suffix("}}")?;
    (!one.contains("{{")).then(|| one.trim().trim_matches('-').trim().into())
}

/// Puts a value in a file; nothing takes away what is there.
pub fn put(tree: &mut Json, at: &str, v: &Json) {
    let Some((up, last)) = at.rsplit_once('/') else { return };
    // Settings nobody ever set have no place yet.
    if !v.is_null() && tree.pointer(up).is_none() {
        put(tree, up, &json!({}))
    }
    let last = last.replace("~1", "/").replace("~0", "~");
    if let Some(Json::Object(o)) = tree.pointer_mut(up) {
        if v.is_null() {
            o.shift_remove(&last);
        } else {
            o.insert(last, v.clone());
        }
    }
}
/// The same file once these are written: fields by their name, the rest by where it is.
pub fn written(r: &Read, to: &BTreeMap<String, Json>) -> Json {
    let mut tree = r.tree.clone();
    for (n, v) in to {
        match (n.strip_prefix('$'), r.entry(n).map(|e| &e.place)) {
            (Some(at), _) => put(&mut tree, at, v),
            (_, Some(Place::Set(at))) => put(&mut tree, at, v),
            _ => {}
        }
    }
    tree
}

/// New words where some come from elsewhere: `old` has `Buy {{ product.title }}`, one sees `seen`, and each source has
/// to be there still.
pub fn kept(old: &str, seen: &str, new: &str) -> Option<String> {
    if !old.contains("{{") {
        return Some(new.into());
    }
    let (mut said, mut sources, mut rest) = (vec![], vec![], old);
    while let Some((a, b)) = rest.split_once("{{") {
        let (c, d) = b.split_once("}}")?;
        said.push(one(a));
        sources.push(format!("{{{{{c}}}}}"));
        rest = d
    }
    said.push(one(rest));
    // What each one gives, between the words around it.
    let (mut at, mut gives) = (seen.strip_prefix(said[0].as_str())?, vec![]);
    for (i, w) in said[1..].iter().enumerate() {
        let end = if i + 2 == said.len() { at.strip_suffix(w.as_str())?.len() } else if w.is_empty() { return None } else { at.find(w.as_str())? };
        gives.push(&at[..end]);
        at = &at[end + w.len()..]
    }
    let (mut out, mut left) = (String::new(), new);
    for (g, src) in gives.iter().zip(&sources) {
        let i = left.find(g).filter(|_| !g.trim().is_empty())?;
        out += &left[..i];
        out += src;
        left = &left[i + g.len()..]
    }
    Some(out + left)
}
/// Words without their marks, with the spaces at both ends that a sentence cut in two has.
fn one(t: &str) -> String {
    let p = plain(t);
    let p = p.split_whitespace().collect::<Vec<_>>().join(" ");
    let bare = t.rsplit('>').next().unwrap_or(t);
    let first = t.split('<').next().unwrap_or(t);
    if p.is_empty() {
        return if t.trim().is_empty() && !t.is_empty() { " ".into() } else { p };
    }
    format!("{}{p}{}", if first.starts_with(char::is_whitespace) { " " } else { "" }, if bare.ends_with(char::is_whitespace) { " " } else { "" })
}
/// New words in the shape this setting takes: `richtext` wants its paragraphs.
fn shaped(rule: &str, old: &str, new: &str) -> String {
    let blocks = ["<p", "<ul", "<ol", "<h1", "<h2", "<h3", "<h4", "<h5", "<h6"];
    if rule != "richtext" || new.is_empty() || blocks.iter().any(|b| new.trim_start().starts_with(b)) {
        return new.into();
    }
    // The title it was stays a title.
    let tag = old.trim_start().strip_prefix('<').and_then(|t| t.split(['>', ' ']).next()).filter(|t| t.len() == 2 && t.starts_with('h')).unwrap_or("p");
    format!("<{tag}>{new}</{tag}>")
}

/// What to write in the file for this edit, as fields and places; `css` calls each element in the CSS of its section.
pub fn change(kinds: &Kinds, r: &Read, at: &str, what: &What, seen: &BTreeMap<String, Seen>) -> Result<Vec<(String, Json)>, Cannot> {
    let file = r.id.trim_start_matches(ITEM);
    let all = spots(kinds, file, &r.tree);
    let (spot, setting) = at.split_once('/').map_or((at, None), |(a, b)| (a, Some(b)));
    let of = all.iter().find(|s| s.at == spot).ok_or(Cannot::Unknown)?;
    let entry = setting.map(|_| r.entry(at).ok_or(Cannot::Unknown)).transpose()?;
    let rule = |id: &str| of.rules.as_array().into_iter().flatten().find(|r| r["id"] == id).map(|r| s(&r["type"])).unwrap_or_default();
    match (what, entry) {
        (What::Words(w), Some(e)) => {
            let old = s(&e.raw);
            let w = match e.kind {
                Kind::Text => plain(w),
                Kind::Html => shaped(&rule(setting.unwrap_or_default()), &old, w),
                _ => return Err(Cannot::Kind),
            };
            if w.contains("{{") || w.contains("{%") {
                return Err(Cannot::Value);
            }
            let shown = seen.get(at).map_or("", |s| &s.words);
            let w = if dynamic(&e.raw) { kept(&old, shown, &w).ok_or(Cannot::Given)? } else { w };
            Ok(vec![(at.into(), json!(w))])
        }
        (What::Link(l), Some(_)) => {
            let to = seen.get(at).and_then(|s| s.link.clone()).ok_or(Cannot::Kind)?;
            Ok(vec![(to, json!(l))])
        }
        (What::Picture { picture, alt }, Some(e)) if e.kind == Kind::File => {
            let name = match picture {
                // What is said of a picture is kept with it in the library, for all the pages that show it.
                Picture::There(p) if alt.as_ref().is_some_and(|a| *a != p.alt) => return Err(Cannot::Kind),
                Picture::There(p) => filed(p),
                Picture::New { name, .. } => format!("{SHOP_IMAGE}{name}"),
            };
            Ok(vec![(at.into(), json!(name))])
        }
        (What::Style { reach: Reach::Everywhere, .. }, _) => Err(Cannot::Kind),
        (What::Style { style, size, state, .. }, _) => {
            // Only a section keeps CSS of its own.
            let top = all.iter().find(|s| s.at == spot.split('.').next().unwrap_or_default()).ok_or(Cannot::Unknown)?;
            let to = seen.get(at).map(|s| s.css.clone()).filter(|c| !c.is_empty()).ok_or(Cannot::Unknown)?;
            let here = format!("{}/custom_css", top.here);
            let css = styled(r.tree.pointer(&here).unwrap_or(&Json::Null), &to, style, *size, *state).ok_or(Cannot::Value)?;
            Ok(vec![(format!("${here}"), css)])
        }
        (What::Show(field), Some(e)) => {
            // Only words, and only where the page is about one content.
            if !matches!(e.kind, Kind::Text | Kind::Html) || !matches!(rule(setting.unwrap_or_default()).as_str(), "text" | "richtext" | "inline_richtext") {
                return Err(Cannot::Kind);
            }
            let old = s(&e.raw);
            let new = match field {
                Some(f) => format!("{{{{ {} }}}}", said_by(about(file).ok_or(Cannot::Kind)?, f).ok_or(Cannot::Kind)?),
                None if dynamic(&e.raw) => seen.get(at).map(|s| s.words.clone()).ok_or(Cannot::Unknown)?,
                None => return Err(Cannot::Given),
            };
            Ok(vec![(at.into(), json!(shaped(&rule(setting.unwrap_or_default()), &old, &new)))])
        }
        (What::Remove, _) => {
            if let Some(e) = entry.filter(|_| of.stays || shows(r, &of.at) > 1) {
                // One of the things its block says: nothing shows where nothing is said.
                return if matches!(e.kind, Kind::Text | Kind::Html | Kind::File) { Ok(vec![(at.into(), json!(""))]) } else { Err(Cannot::Kind) };
            }
            if of.stays {
                return Err(Cannot::Locked);
            }
            let (list, order, key) = home(of).ok_or(Cannot::Kind)?;
            let left: Vec<String> = ordered(r.tree.pointer(&list).unwrap_or(&Json::Null), r.tree.pointer(&order).unwrap_or(&Json::Null)).into_iter().filter(|k| *k != key).collect();
            Ok(vec![(format!("${}", of.here), Json::Null), (format!("${order}"), json!(left))])
        }
        (What::Copy, _) => {
            if of.stays || entry.is_some() && shows(r, &of.at) > 1 {
                return Err(Cannot::Kind);
            }
            let (list, order, key) = home(of).ok_or(Cannot::Kind)?;
            let all = r.tree.pointer(&list).unwrap_or(&Json::Null);
            let mut keys = ordered(all, r.tree.pointer(&order).unwrap_or(&Json::Null));
            let new = free(all, &key);
            let i = keys.iter().position(|k| *k == key).ok_or(Cannot::Unknown)?;
            keys.insert(i + 1, new.clone());
            Ok(vec![(format!("${list}/{}", step(&new)), r.tree.pointer(&of.here).cloned().unwrap_or_default()), (format!("${order}"), json!(keys))])
        }
        (What::Move { near: Origin::Piece { item, at: to }, side }, _) => {
            let to = all.iter().find(|s| s.at == to.split('/').next().unwrap_or_default()).filter(|_| *item == r.id).ok_or(Cannot::Kind)?;
            if of.stays || to.stays || entry.is_some() && shows(r, &of.at) > 1 {
                return Err(Cannot::Locked);
            }
            let ((list, order, key), (there, _, by)) = (home(of).ok_or(Cannot::Kind)?, home(to).ok_or(Cannot::Kind)?);
            // Not every section takes every block: it stays among its own.
            if list != there {
                return Err(Cannot::Kind);
            }
            let mut keys = ordered(r.tree.pointer(&list).unwrap_or(&Json::Null), r.tree.pointer(&order).unwrap_or(&Json::Null));
            if key != by {
                keys.retain(|k| *k != key);
                let i = keys.iter().position(|k| *k == by).ok_or(Cannot::Unknown)?;
                keys.insert(i + (*side == Side::After) as usize, key)
            }
            Ok(vec![(format!("${order}"), json!(keys))])
        }
        _ => Err(Cannot::Kind),
    }
}
/// The sections of a file in their order, and which one this element is in: where another can be put.
pub fn place(kinds: &Kinds, r: &Read, at: &str) -> Result<(Vec<String>, usize), Cannot> {
    let top = at.split(['.', '/']).next().unwrap_or_default();
    let of = spots(kinds, r.id.trim_start_matches(ITEM), &r.tree).into_iter().find(|s| s.at == top).ok_or(Cannot::Unknown)?;
    if of.stays {
        return Err(Cannot::Locked);
    }
    let keys = ordered(&r.tree["sections"], &r.tree["order"]);
    let i = keys.iter().position(|k| k == top).ok_or(Cannot::Unknown)?;
    Ok((keys, i))
}
/// How many things a block or a section says or shows by its own settings.
fn shows(r: &Read, at: &str) -> usize {
    r.entries.iter().filter(|e| e.field.id.split_once('/').is_some_and(|(a, _)| a == at) && matches!(e.kind, Kind::Text | Kind::Html | Kind::File) && !s(&e.raw).is_empty()).count()
}
/// The list it is in, the order of that list, and its key there.
fn home(of: &Spot) -> Option<(String, String, String)> {
    let (list, key) = of.here.rsplit_once('/')?;
    let up = list.rsplit_once('/')?.0;
    let order = if list.ends_with("/blocks") { format!("{up}/block_order") } else { format!("{up}/order") };
    Some((list.into(), order, key.replace("~1", "/").replace("~0", "~")))
}
/// A key nobody has there.
pub fn free(all: &Json, like: &str) -> String {
    let bare = like.trim_end_matches(|c: char| c.is_ascii_digit()).trim_end_matches("_copy_");
    (2..).map(|n| format!("{bare}_copy_{n}")).find(|k| all[k].is_null()).unwrap_or_default()
}
/// How a theme calls a picture of the library.
pub fn filed(p: &There) -> String {
    if p.id.starts_with(SHOP_IMAGE) {
        return p.id.clone();
    }
    format!("{SHOP_IMAGE}{}", p.address.split('?').next().unwrap_or_default().rsplit('/').next().unwrap_or_default())
}
/// Whether a property and its value are only that: nothing that ends the rule and begins another.
pub fn clean(k: &str, v: &str) -> bool {
    !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') && !v.contains(['{', '}', ';', '<', '\n']) && !v.contains("/*")
}
pub fn sign(state: State) -> &'static str {
    match state {
        State::Always => "",
        State::Hover => ":hover",
        State::Focus => ":focus",
        State::Pressed => ":active",
    }
}
/// What is around a rule that only holds on a size of screen, as the themes of Shopify count them.
pub fn only(size: Size) -> (&'static str, &'static str) {
    match size {
        Size::All => ("", ""),
        Size::Tablet => ("@media screen and (min-width: 750px) and (max-width: 989px) { ", " }"),
        Size::Phone => ("@media screen and (max-width: 749px) { ", " }"),
    }
}
/// The CSS a section keeps, with these properties for this element: each rule is one line of a list.
fn styled(old: &Json, to: &str, style: &Style, size: Size, state: State) -> Option<Json> {
    let mut all: Vec<String> = match old {
        Json::Array(a) => a.iter().map(s).collect(),
        Json::String(t) => vec![t.clone()],
        _ => vec![],
    };
    let state = sign(state);
    let (before, after) = only(size);
    let head = format!("{before}{to}{state} {{ ");
    let tail = format!("}}{after}");
    let i = all.iter().position(|r| r.starts_with(&head) && r.ends_with(&tail));
    let mut said: Vec<(String, String)> = i.map(|i| all[i][head.len()..all[i].len() - tail.len()].split(';').filter_map(|d| d.split_once(':')).map(|(k, v)| (k.trim().into(), v.trim().into())).collect()).unwrap_or_default();
    for (k, v) in style {
        if !clean(k, v) {
            return None;
        }
        said.retain(|d| d.0 != *k);
        if !v.is_empty() {
            said.push((k.clone(), v.clone()))
        }
    }
    let line = (!said.is_empty()).then(|| format!("{head}{}{tail}", said.iter().map(|(k, v)| format!("{k}: {v}; ")).collect::<String>()));
    match (i, line) {
        (Some(i), Some(l)) => all[i] = l,
        (Some(i), None) => {
            all.remove(i);
        }
        (None, Some(l)) => all.push(l),
        (None, None) => {}
    }
    if all.iter().map(|l| l.chars().count() + 1).sum::<usize>() > MOST_CSS + 1 {
        return None;
    }
    Some(if all.is_empty() { Json::Null } else { json!(all) })
}
/// The CSS of a section as its page has it: every rule only holds inside.
pub fn scoped(css: &Json, id: &str) -> String {
    let line = |l: String| match l.split_once("{ ").filter(|_| l.starts_with('@')) {
        Some((size, rule)) => format!("{size}{{ #{id} {rule}\n"),
        None => format!("#{id} {l}\n"),
    };
    css.as_array().into_iter().flatten().map(s).map(line).collect()
}

/// What one sees of a setting on the page.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    pub words: String,
    /// The setting that is its link.
    pub link: Option<String>,
    /// How the CSS of its section calls it.
    pub css: String,
}

/// The colours of the site: those of its schemes, and those it has beside.
pub fn colors(kinds: &Kinds, data: &Json) -> Vec<Token> {
    let r = read(kinds, DATA, data, &[], "");
    r.entries.iter().filter(|e| e.kind == Kind::Color).map(|e| Token { id: e.field.id.clone(), name: e.field.name.clone(), value: s(&e.raw), used: String::new() }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_written_as_it_was() {
        for text in [
            "/* Shopify's own words: /* http://a.b */\n{\n  \"b\": \"<p>é</p>\",\n  \"a\": [\n    1,\n    2.5\n  ]\n}\n",
            "{\n  \"b\": \"<p>a<\\/p> https://a.b\"\n}\n",
            "{\n  \"b\": \"shopify:\\/\\/products\\/x\",\n  \"c\": \"<\\/p>\"\n}\n",
        ] {
            assert_eq!(File::read(text).unwrap().text(), text)
        }
        // One with notes in the middle would lose them: it is not ours to write.
        assert_eq!(File::read("{ \"a\": 1, // one\n \"b\": 2 }"), None);
    }
    #[test]
    fn what_a_theme_says_of_itself_is_read_with_its_notes() {
        let text = r#"/* above */ { "a": "x, } // not one", /* , */ "b\\": ["1", "2",], // here
            "c": { "d": "\"", }, }"#;
        assert_eq!(crate::loose(text), Some(json!({ "a": "x, } // not one", "b\\": ["1", "2"], "c": { "d": "\"" } })));
        assert_eq!(crate::loose("{ \"a\": "), None);
        assert_eq!(crate::loose("{ \"a"), None);
        assert_eq!(crate::loose("/* é"), None);
        assert_eq!(schema("{% if a %}{% endif %}\n{%- schema -%}\n{ \"name\": \"Hero\", }\n{%- endschema -%}"), Some(json!({ "name": "Hero" })));
        let mut k = Kinds::default();
        k.learn("locales/en.default.schema.json", "{ // names\n \"names\": { \"hero\": \"Big picture\" } }");
        assert_eq!((k.called(&json!("t:names.hero")).as_str(), k.called(&json!("t:names.long_row.label")).as_str(), k.called(&json!("Row")).as_str()), ("Big picture", "long row", "Row"));
    }
    #[test]
    fn words_keep_what_comes_from_elsewhere() {
        let old = "Buy the {{ product.title }} now";
        assert_eq!(kept(old, "Buy the Runner now", "Get the Runner today").as_deref(), Some("Get the {{ product.title }} today"));
        assert_eq!(kept(old, "Buy the Runner now", "Get it today"), None);
        assert_eq!(kept(old, "Something else", "Get the Runner"), None);
        assert_eq!(kept("No more", "No more", "Anything").as_deref(), Some("Anything"));
        // Two sources one after the other: nobody can say where the first one ends.
        assert_eq!(kept("{{ a }}{{ b }}", "xy", "xy"), None);
    }
    #[test]
    fn a_source_is_a_field_of_this_kind_of_content() {
        let product = "gid://shopify/Product/1001";
        for (said, field, is) in [("product.title", "title", true), ("closest.product.description", "body", true), ("product.metafields.care.how.value", "care.how", true), ("collection.title", "title", false), ("closest.collection.title", "title", false), ("shop.name", "", false)] {
            assert_eq!((field_of(said).as_str(), is_of(said, product)), (field, is), "{said}")
        }
        assert_eq!(source("<h3>{{- product.title -}}</h3>").as_deref(), Some("product.title"));
        assert_eq!(source("<p>The {{ product.title }}</p>"), None);
    }
}
