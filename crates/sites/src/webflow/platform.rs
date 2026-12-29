// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The contents of a site at Webflow, for whoever is signed in there, and with [`pages`] its pages.
//!
//! Webflow can hold changes beside what is online, but only one lot for each content, whoever made them, and it
//! publishes them all together. Those of Kalka wait in a [`Book`] on this computer, so that nobody publishes them by
//! mistake; and when a content has changes of someone else beside it, publishing ours is refused rather than publish
//! theirs.
//!
//! A content is called `list/item`, and one of its translations `list/item:language`.
mod pages;

use super::door::{act, act_all, listed, takes, total};
use super::value::{Abouts, Kind, described, keeps, names, raw, same, value};
use super::{items, text};
use crate::book::{About, Book, Kept, Pair};
use crate::code::digest::xxh64;
use crate::model::*;
use crate::{Mcp, Money, Trouble, plain, s};
use pages::{Pages, is_page};
use jiff::tz::TimeZone;
use kalka_net::Ask;
use md5::{Digest, Md5};
use serde_json::{Map, Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

const PER_PAGE: usize = 50;
/// How many contents Webflow gives at once.
const AT_ONCE: usize = 100;
/// The heaviest picture it takes.
const HEAVIEST: usize = 4 << 20;
/// Whether visitors see a content: Webflow has no field for it.
const VISIBLE: &str = "visible";

/// A language of the site. The first one is the one it is written in.
#[derive(Clone, Debug, Default)]
struct Tongue {
    id: String,
    name: String,
    /// What its addresses begin with.
    folder: String,
}
#[derive(Clone, Debug)]
struct Place {
    name: String,
    address: String,
    zone: TimeZone,
    tongues: Vec<Tongue>,
    published: bool,
    /// When it last was, and when something of it last changed.
    out: String,
    updated: String,
    /// Its own addresses that are online, by their numbers.
    domains: Vec<String>,
    short: String,
}
/// A list, as its site describes it.
#[derive(Clone, Debug)]
struct Shelf {
    slug: String,
    fields: Vec<(Kind, Field)>,
    /// The number an element of a page calls each field by.
    numbers: BTreeMap<String, String>,
    /// It is a part of the shop, which this connection only reads.
    shop: bool,
}
#[derive(Clone, Debug)]
struct Entry {
    field: Field,
    kind: Kind,
    raw: Json,
}
/// A content as Webflow has it, or with what waits for it.
#[derive(Clone, Debug)]
struct Read {
    id: String,
    list: String,
    title: String,
    address: String,
    /// All it answers for it.
    item: Json,
    entries: Vec<Entry>,
    about: Abouts,
    options: Vec<Options>,
    variants: Vec<Variant>,
}
impl Read {
    fn entry(&self, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.field.id == id)
    }
    fn field(&self, e: &Entry) -> Field {
        let (value, lost) = value(&e.kind, &e.raw, &self.about);
        Field { value, lost, ..e.field.clone() }
    }
    fn part(&self) -> Part {
        let fields = self.entries.iter().map(|e| self.field(e)).collect();
        Part { title: self.title.clone(), list: self.list.clone(), version: self.version(), touches: Some(1), fields, options: self.options.clone(), variants: self.variants.clone(), ..Part::default() }
    }
    fn version(&self) -> String {
        s(&self.item["lastUpdated"])
    }
    fn live(&self) -> bool {
        is_live(&self.item)
    }
}
fn is_live(item: &Json) -> bool {
    item["lastPublished"].is_string()
}
/// It is online, with changes made since that visitors do not see.
fn has_beside(item: &Json) -> bool {
    // Publishing the content sets both to the same instant, and publishing the whole site only the first.
    is_live(item) && (item["isDraft"] == true || s(&item["lastUpdated"]) > s(&item["lastPublished"]))
}
/// The state of all the fields but these.
fn rest<'k>(item: &Json, but: impl Iterator<Item = &'k String>) -> String {
    let but: BTreeSet<&str> = but.map(String::as_str).collect();
    let all: BTreeMap<&String, &Json> = item["fieldData"].as_object().into_iter().flatten().filter(|(n, _)| !but.contains(n.as_str())).collect();
    xxh64(format!("{}{}", json!(all), item["isArchived"]).as_bytes())
}
fn no<T>(why: &str) -> Result<T, Trouble> {
    Err(Trouble::Refused(why.into(), String::new()))
}
/// The list, the item and the language in what a content is called.
fn parted(id: &str) -> Result<(&str, &str, Option<&str>), Trouble> {
    let Some((list, item)) = id.split_once('/') else { return no("gone") };
    Ok(match item.split_once(':') {
        Some((item, tongue)) => (list, item, Some(tongue)),
        None => (list, item, None),
    })
}
/// The end of an address for this title, in the only letters Webflow takes. It adds something itself when there is
/// already one.
pub(crate) fn slug(title: &str) -> String {
    let mut out = String::new();
    for c in title.to_lowercase().chars() {
        match c {
            'a'..='z' | '0'..='9' => out.push(c),
            'à' | 'á' | 'â' | 'ã' | 'å' | 'ā' | 'ă' | 'ą' => out.push('a'),
            'ä' | 'æ' => out.push_str("ae"),
            'ç' | 'ć' | 'č' => out.push('c'),
            'ď' | 'đ' => out.push('d'),
            'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ė' | 'ę' | 'ě' => out.push('e'),
            'ğ' => out.push('g'),
            'ì' | 'í' | 'î' | 'ï' | 'ī' | 'ı' => out.push('i'),
            'ł' | 'ľ' => out.push('l'),
            'ñ' | 'ń' | 'ň' => out.push('n'),
            'ò' | 'ó' | 'ô' | 'õ' | 'ø' | 'ō' | 'ő' => out.push('o'),
            'ö' | 'œ' => out.push_str("oe"),
            'ř' => out.push('r'),
            'ś' | 'š' | 'ş' | 'ș' => out.push('s'),
            'ß' => out.push_str("ss"),
            'ť' | 'ț' | 'ţ' => out.push('t'),
            'ù' | 'ú' | 'û' | 'ū' | 'ů' | 'ű' => out.push('u'),
            'ü' => out.push_str("ue"),
            'ý' | 'ÿ' => out.push('y'),
            'ź' | 'ž' | 'ż' => out.push('z'),
            _ if !out.ends_with('-') && !out.is_empty() => out.push('-'),
            _ => {}
        }
        if out.len() > 80 {
            break;
        }
    }
    let out = out.trim_matches('-');
    if out.is_empty() { "item".into() } else { out.into() }
}

/// The body its library wants, its fields first and the picture last.
fn parcel(to: &Json, name: &str, kind: &str, bytes: &[u8], cut: &str) -> Vec<u8> {
    let mut body = vec![];
    for (theirs, form) in [("acl", "acl"), ("bucket", "bucket"), ("xAmzAlgorithm", "X-Amz-Algorithm"), ("xAmzCredential", "X-Amz-Credential"), ("xAmzDate", "X-Amz-Date"), ("key", "key"), ("policy", "Policy"), ("xAmzSignature", "X-Amz-Signature"), ("successActionStatus", "success_action_status"), ("contentType", "Content-Type"), ("cacheControl", "Cache-Control")] {
        // Given under the one or the other, by the version.
        let v = if to[theirs].is_null() { &to[form] } else { &to[theirs] };
        if !v.is_null() {
            body.extend(format!("--{cut}\r\ncontent-disposition: form-data; name=\"{form}\"\r\n\r\n{}\r\n", s(v)).bytes())
        }
    }
    body.extend(format!("--{cut}\r\ncontent-disposition: form-data; name=\"file\"; filename=\"{name}\"\r\ncontent-type: {kind}\r\n\r\n").bytes());
    body.extend(bytes);
    body.extend(format!("\r\n--{cut}--\r\n").bytes());
    body
}

pub struct Webflow {
    mcp: Mcp,
    site: String,
    book: Book,
    /// Asked when the site is opened, and kept until it is again.
    place: Option<Place>,
    shelves: BTreeMap<String, Shelf>,
    /// The name and the slug of each list.
    lists: Vec<(String, String, String)>,
    /// What was read, for `plan` to answer at once.
    seen: BTreeMap<String, Read>,
    /// What the contents others speak of are called.
    titles: Abouts,
    pages: Pages,
    /// Where Webflow gives each site an address of its own.
    homes: String,
}
/// The sites this account sees: what each is called by, and its name.
pub fn sites(m: &mut Mcp) -> Result<Vec<(String, String)>, Trouble> {
    let all = act(m, "list_sites", &[])?;
    Ok(listed(&all, "sites").iter().map(|s| (text(s, &["id"]), text(s, &["displayName", "shortName"]))).filter(|s| !s.0.is_empty()).collect())
}
impl Webflow {
    /// `site` is one of [`sites`]; `book`, the file where changes to it wait.
    pub fn new(mcp: Mcp, site: &str, book: Option<PathBuf>) -> Webflow {
        Webflow { mcp, site: site.into(), book: Book::at(book), place: None, shelves: BTreeMap::new(), lists: vec![], seen: BTreeMap::new(), titles: BTreeMap::new(), pages: Pages::default(), homes: "https://{}.webflow.io".into() }
    }
    /// Another place for the addresses Webflow gives, `{}` being the name of the site: for the trials, which stay on
    /// this computer.
    pub fn homes(mut self, at: &str) -> Webflow {
        self.homes = at.into();
        self
    }
    fn ready(&mut self) -> Result<(), Trouble> {
        self.place()?;
        self.book.load()
    }
    /// Its Designer: Webflow says no address for one content of it.
    fn designer(&mut self) -> String {
        self.place().ok().filter(|p| !p.short.is_empty() && p.short.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')).map(|p| format!("https://{}.design.webflow.com", p.short)).unwrap_or_default()
    }
    fn place(&mut self) -> Result<Place, Trouble> {
        if let Some(p) = &self.place {
            return Ok(p.clone());
        }
        let v = act(&mut self.mcp, "get_site", &[("site_id", json!(self.site))])?;
        let v = if v["id"].is_string() { v } else { v["site"].clone() };
        let host = v["customDomains"].as_array().into_iter().flatten().map(|d| s(&d["url"])).find(|u| !u.is_empty());
        let host = host.unwrap_or_else(|| format!("{}.webflow.io", s(&v["shortName"])));
        let address = if host.contains("://") { host } else { format!("https://{host}") };
        let tongue = |l: &Json| Tongue { id: s(&l["cmsLocaleId"]), name: s(&l["displayName"]), folder: s(&l["subdirectory"]) };
        let others = v["locales"]["secondary"].as_array().into_iter().flatten().filter(|l| l["enabled"] != false);
        let tongues: Vec<Tongue> = std::iter::once(&v["locales"]["primary"]).chain(others).map(tongue).filter(|t| !t.id.is_empty()).collect();
        let domains = v["customDomains"].as_array().into_iter().flatten().filter(|d| d["lastPublished"].is_string()).map(|d| s(&d["id"])).collect();
        let zone = TimeZone::get(v["timeZone"].as_str().unwrap_or("UTC")).unwrap_or(TimeZone::UTC);
        let p = Place { name: s(&v["displayName"]), address: address.trim_end_matches('/').into(), zone, tongues, published: v["lastPublished"].is_string(), out: s(&v["lastPublished"]), updated: s(&v["lastUpdated"]), domains, short: s(&v["shortName"]) };
        let found = act(&mut self.mcp, "get_collection_list", &[("site_id", json!(self.site))])?;
        self.lists = listed(&found, "collections").iter().map(|c| (text(c, &["id"]), text(c, &["displayName", "singularName", "slug"]), text(c, &["slug"]))).filter(|c| !c.0.is_empty()).collect();
        self.place = Some(p.clone());
        Ok(p)
    }
    fn shelf(&mut self, list: &str) -> Result<Shelf, Trouble> {
        if let Some(l) = self.shelves.get(list) {
            return Ok(l.clone());
        }
        let zone = self.place()?.zone;
        // One of another site this account also sees is none of this one's.
        if !self.lists.iter().any(|l| l.0 == list) {
            return no("gone");
        }
        let v = act(&mut self.mcp, "get_collection_details", &[("collection_id", json!(list))])?;
        let v = if v["fields"].is_array() { v } else { v["collection"].clone() };
        let all: Vec<&Json> = v["fields"].as_array().into_iter().flatten().collect();
        let shop = all.iter().any(|f| matches!(f["slug"].as_str(), Some("sku-properties" | "sku-values" | "default-sku")));
        let mut fields: Vec<(Kind, Field)> = all.iter().map(|f| described(f, &zone)).collect();
        // Webflow gives them last, and they are what one looks for first.
        fields.sort_by_key(|(_, f)| match f.id.as_str() {
            "name" => 0,
            "slug" => 1,
            _ => 2,
        });
        let numbers = all.iter().map(|f| (s(&f["slug"]), s(&f["id"]))).collect();
        for (_, f) in &mut fields {
            f.binds = all.iter().any(|a| a["slug"] == *f.id && matches!(a["type"].as_str(), Some("PlainText" | "Number" | "DateTime" | "Option" | "Email" | "Phone")))
        }
        if shop {
            fields.iter_mut().for_each(|f| f.1.fixed = true)
        }
        let l = Shelf { slug: s(&v["slug"]), fields, numbers, shop };
        self.shelves.insert(list.into(), l.clone());
        Ok(l)
    }
    /// One content in one language, or in all of them.
    fn found(&mut self, list: &str, item: &str, tongue: Option<&str>) -> Result<Vec<Json>, Trouble> {
        let mut all = if takes(&self.mcp, "list_collection_items", Some("filter")) {
            let mut with = vec![("collection_id", json!(list)), ("filter", json!({ "id": { "eq": item } }))];
            match tongue {
                Some("*") => with.push(("all_cms_locales", json!(true))),
                Some(t) => with.push(("cms_locale_id", json!(t))),
                None => {}
            }
            listed(&act(&mut self.mcp, "list_collection_items", &with)?, "items")
        } else {
            items(&mut self.mcp, list)?
        };
        all.retain(|i| i["id"] == item);
        Ok(all)
    }
    fn address(&self, slug: &str, item: &Json) -> String {
        let (Some(p), true) = (&self.place, is_live(item)) else { return String::new() };
        let folder = p.tongues.iter().skip(1).find(|t| item["cmsLocaleId"] == *t.id).map(|t| format!("/{}", t.folder.trim_matches('/'))).unwrap_or_default();
        format!("{}{folder}/{slug}/{}", p.address, s(&item["fieldData"]["slug"]))
    }
    /// As Webflow has it now.
    fn live(&mut self, id: &str) -> Result<Read, Trouble> {
        let (list, item, tongue) = parted(id)?;
        let shelf = self.shelf(list)?;
        let Some(found) = self.found(list, item, tongue)?.pop() else { return no("gone") };
        self.made(id, &shelf, found)
    }
    fn made(&mut self, id: &str, shelf: &Shelf, item: Json) -> Result<Read, Trouble> {
        let (list, _, _) = parted(id)?;
        let mut entries: Vec<Entry> = shelf.fields.iter().map(|(kind, field)| Entry { field: field.clone(), kind: kind.clone(), raw: item["fieldData"][&field.id].clone() }).collect();
        // Archived, it cannot be shown before someone takes it out at Webflow.
        let visible = Field { id: VISIBLE.into(), name: "Visible".into(), fixed: shelf.shop || item["isArchived"] == true, ..Field::default() };
        let at = entries.iter().position(|e| !matches!(e.field.id.as_str(), "name" | "slug")).unwrap_or(entries.len());
        entries.insert(at, Entry { field: visible, kind: Kind::Yes, raw: json!(is_live(&item)) });
        let all: BTreeSet<String> = entries.iter().flat_map(|e| names(&e.kind, &e.raw)).collect();
        self.titled(all)?;
        let about = entries.iter().flat_map(|e| names(&e.kind, &e.raw)).filter_map(|i| Some((i.clone(), self.titles.get(&i)?.clone()))).collect();
        let (options, variants) = if shelf.shop { self.sold(&item)? } else { Default::default() };
        Ok(Read { id: id.into(), list: list.into(), title: s(&item["fieldData"]["name"]), address: self.address(&shelf.slug, &item), entries, about, options, variants, item })
    }
    /// Learns what these contents are called. One that is not found has no name, and counts as lost.
    fn titled(&mut self, all: BTreeSet<String>) -> Result<(), Trouble> {
        let mut by: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for id in all.into_iter().filter(|i| !self.titles.contains_key(i)) {
            if let Some((list, item)) = id.split_once('/') {
                by.entry(list.into()).or_default().push(item.into())
            }
        }
        for (list, ids) in by {
            let found = if takes(&self.mcp, "list_collection_items", Some("filter")) {
                let each: Vec<Vec<(&str, Json)>> = ids.chunks(AT_ONCE).map(|some| vec![("collection_id", json!(list)), ("limit", json!(AT_ONCE)), ("filter", json!({ "id": { "in": some } }))]).collect();
                act_all(&mut self.mcp, "list_collection_items", &each).into_iter().collect::<Result<Vec<_>, _>>()?.iter().flat_map(|v| listed(v, "items")).collect()
            } else {
                items(&mut self.mcp, &list)?
            };
            self.titles.extend(found.iter().map(|i| (format!("{list}/{}", s(&i["id"])), About { title: s(&i["fieldData"]["name"]), ..About::default() })))
        }
        Ok(())
    }
    /// The forms a product is sold in, which are contents of another list.
    fn sold(&mut self, product: &Json) -> Result<(Vec<Options>, Vec<Variant>), Trouble> {
        let props = &product["fieldData"]["sku-properties"];
        let Some(skus) = self.lists.iter().find(|l| l.2.eq_ignore_ascii_case("sku")).map(|l| l.0.clone()).filter(|_| product["fieldData"]["default-sku"].is_string()) else { return Ok(Default::default()) };
        let options: Vec<Options> = props.as_array().into_iter().flatten().map(|p| Options { name: s(&p["name"]), values: p["enum"].as_array().into_iter().flatten().map(|v| s(&v["name"])).collect() }).collect();
        let v = if takes(&self.mcp, "list_collection_items", Some("filter")) {
            listed(&act(&mut self.mcp, "list_collection_items", &[("collection_id", json!(skus)), ("limit", json!(AT_ONCE)), ("filter", json!({ "product": { "eq": product["id"] } }))])?, "items")
        } else {
            items(&mut self.mcp, &skus)?
        };
        let one = |i: &Json| {
            let f = &i["fieldData"];
            let money = |v: &Json| Some(Money::of_coins(v["value"].as_i64()?, super::usual(v["unit"].as_str()?), v["unit"].as_str()?));
            let options = props.as_array().into_iter().flatten().map(|p| {
                let held = &f["sku-values"][s(&p["id"])];
                (s(&p["name"]), p["enum"].as_array().into_iter().flatten().find(|v| v["id"] == *held).map(|v| s(&v["name"])).unwrap_or_default())
            });
            let picture = &f["main-image"];
            Variant {
                id: format!("{skus}/{}", s(&i["id"])),
                options: options.collect(),
                price: money(&f["price"]),
                before: money(&f["compare-at-price"]),
                picture: picture["url"].as_str().map(|u| There { id: s(&picture["fileId"]), address: u.into(), alt: s(&picture["alt"]) }),
                sku: s(&f["sku"]),
                hidden: !is_live(i),
                ..Variant::default()
            }
        };
        Ok((options, v.iter().filter(|i| i["fieldData"]["product"] == product["id"]).map(one).collect()))
    }
    /// With what waits for it.
    fn with(&self, mut r: Read) -> Read {
        let Some(k) = self.book.waiting(&r.id) else { return r };
        for (n, a) in &k.about {
            r.about.entry(n.clone()).or_insert_with(|| a.clone());
        }
        for (n, p) in &k.fields {
            if let Some(e) = r.entries.iter_mut().find(|e| e.field.id == *n) {
                e.raw = p.new.clone()
            }
        }
        if let Some(t) = k.fields.get("name") {
            r.title = s(&t.new)
        }
        r
    }
    fn whole(&mut self, id: &str) -> Result<Read, Trouble> {
        let r = self.live(id)?;
        let r = self.with(r);
        self.seen.insert(id.into(), r.clone());
        Ok(r)
    }
    /// What an edit makes of a field, before anything leaves.
    fn wanted(f: &Field, kind: &Kind, what: &What) -> Result<Value, Cannot> {
        let v = match what {
            What::Words(w) => typed(&f.value, w).ok_or(Cannot::Value)?,
            What::Link(l) if matches!(f.value, Value::Link(_)) => Value::Link(l.clone()),
            What::Picture { picture, alt } if matches!(f.value, Value::Picture(_)) => {
                let there = match picture {
                    Picture::There(p) => p.clone(),
                    p => There { address: called(p), ..There::default() },
                };
                Value::Picture(Some(There { alt: alt.clone().unwrap_or(there.alt), ..there }))
            }
            What::Value(v) => v.clone(),
            _ => return Err(Cannot::Kind),
        };
        fits(f, &v)?;
        if matches!((&f.value, &v), (Value::Rich(old), Value::Rich(new)) if !keeps(old, new)) {
            return Err(Cannot::Value);
        }
        raw(kind, &v).ok_or(Cannot::Value)?;
        Ok(v)
    }
    fn one(&self, page: &Page, e: &Edit) -> Planned {
        let Origin::Field { item, field } = &e.on else { return Err(Cannot::Unknown) };
        let part = page.parts.get(item).ok_or(Cannot::Unknown)?;
        let f = part.fields.iter().find(|f| f.id == *field).ok_or(if part.variants.is_empty() { Cannot::Unknown } else { Cannot::Variants })?;
        let kind = &self.seen.get(item).and_then(|r| r.entry(field)).ok_or(Cannot::Unknown)?.kind;
        let v = Webflow::wanted(f, kind, &e.what)?;
        Ok(Write { item: item.clone(), title: part.title.clone(), before: shown(&f.value), after: shown(&v), version: part.version.clone(), touches: part.touches })
    }
    /// Prepares the changes of one content: they are added to what waits for it.
    fn prepare(&mut self, page: &Page, item: &str, edits: &[&Edit]) -> Result<Option<Change>, Trouble> {
        let live = self.live(item)?;
        let now = self.with(live.clone());
        let read = page.parts.get(item).map(|p| &p.fields);
        let mut k = self.book.waiting(item).cloned().unwrap_or_else(|| Kept { item: item.into(), title: now.title.clone(), ..Kept::default() });
        for e in edits {
            let Origin::Field { field, .. } = &e.on else { continue };
            let Some(one) = now.entry(field) else { return no("version") };
            let f = now.field(one);
            // Only what is changed has to be as it was read: another field meanwhile is no conflict.
            if read.and_then(|r| r.iter().find(|r| r.id == *field)).is_some_and(|r| r.value != f.value) {
                return no("version");
            }
            let mut v = Webflow::wanted(&f, &one.kind, &e.what).map_err(|c| Trouble::Refused(code(c).into(), String::new()))?;
            if let (Value::Picture(Some(p)), What::Picture { picture: Picture::New { name, bytes }, .. }) = (&mut v, &e.what) {
                *p = self.upload(name, bytes, &p.alt.clone())?
            }
            let Some(new) = raw(&one.kind, &v) else { return no("value") };
            // Undoing gives back what the site has now, not what waited.
            let was = k.fields.get(field).map_or_else(|| live.entry(field).map(|e| e.raw.clone()).unwrap_or_default(), |p| p.was.clone());
            if same(&one.kind, &was, &new) {
                k.fields.remove(field);
            } else {
                k.fields.insert(field.clone(), Pair { was, new });
            }
            if let Value::Items(all) = &v {
                k.about.extend(all.iter().map(|(i, t)| (i.clone(), About { title: t.clone(), ..About::default() })))
            }
        }
        if let Some(t) = k.fields.get("name") {
            k.title = s(&t.new)
        }
        if k.fields.is_empty() && k.made.is_empty() {
            if k.id > 0 {
                self.book.drop(k.id);
                self.book.save()?
            }
            return Ok(None);
        }
        if k.id == 0 {
            k.id = self.book.number()
        }
        self.done(k).map(Some)
    }
    fn done(&mut self, k: Kept) -> Result<Change, Trouble> {
        self.seen.remove(&k.item);
        let c = k.change();
        self.book.put(k);
        self.book.save()?;
        Ok(c)
    }
    /// What has to be written so that each field holds what the change says, on the way there or on the way back.
    fn left(r: &Read, k: &Kept, back: bool, over: bool) -> Result<Map<String, Json>, Trouble> {
        let mut to = Map::new();
        for (n, p) in &k.fields {
            let (from, new) = if back { (&p.new, &p.was) } else { (&p.was, &p.new) };
            let Some(e) = r.entry(n) else { return no("gone") };
            if same(&e.kind, &e.raw, new) {
                continue;
            }
            if !over && !same(&e.kind, &e.raw, from) {
                return no("conflict");
            }
            to.insert(n.clone(), new.clone());
        }
        Ok(to)
    }
    /// Brings a content where a change leads, or back, and shows it to visitors when they are to see it. What was done
    /// by a sending that was cut is found so, and only the rest is.
    fn bring(&mut self, k: &mut Kept, back: bool, over: bool) -> Result<Read, Trouble> {
        let r = self.live(&k.item)?;
        let mut to = Webflow::left(&r, k, back, over)?;
        let now = rest(&r.item, k.fields.keys());
        let turn = to.remove(VISIBLE).map(|v| v == true);
        let online = turn.unwrap_or(r.live());
        // Someone else's changes would go online with ours. Ours alone, left by a sending that was cut, are none.
        let beside = has_beside(&r.item);
        let cut = k.aside.get("rest") == Some(&now);
        if online && !over {
            if beside && !cut {
                return no("beside");
            }
            // Taken away by this change, and worked on since.
            if back && turn == Some(true) && k.aside.get("hid").is_some_and(|h| *h != now) {
                return no("beside");
            }
        }
        if online && (turn.is_some() || !to.is_empty() || beside) {
            if r.item["isArchived"] == true {
                return no("state");
            }
            if !self.place()?.published {
                // Someone can have published the site since it was opened.
                self.place = None;
                if !self.place()?.published {
                    return no("state");
                }
            }
        }
        let (list, item, _) = parted(&k.item)?;
        let (list, item) = (list.to_string(), item.to_string());
        let tongue = r.item["cmsLocaleId"].clone();
        let mut after = r.item.clone();
        if !to.is_empty() {
            if online {
                k.aside.insert("rest".into(), now.clone());
                self.book.put(k.clone());
                self.book.save()?;
            }
            let mut one = json!({ "id": item, "fieldData": to, "isDraft": r.item["isDraft"] == true, "isArchived": r.item["isArchived"] == true });
            if tongue.is_string() {
                one["cmsLocaleId"] = tongue.clone()
            }
            let v = act(&mut self.mcp, "update_collection_items", &[("collection_id", json!(list)), ("items", json!([one]))])?;
            after = match listed(&v, "items").into_iter().find(|i| i["id"] == *item) {
                Some(i) if i["fieldData"].is_object() => i,
                _ => self.live(&k.item)?.item,
            };
        }
        let mut one = json!({ "id": item });
        if self.place()?.tongues.len() > 1 && tongue.is_string() {
            one["cmsLocaleIds"] = json!([tongue])
        }
        if online && (turn == Some(true) || beside || !to.is_empty()) {
            // Someone wrote there while we did: theirs is kept, and so is ours, beside what is online.
            if !over && rest(&after, k.fields.keys()) != now {
                return no("beside");
            }
            let many = takes(&self.mcp, "publish_collection_items", Some("items"));
            let which = if many { ("items", json!([one])) } else { ("item_ids", json!([item])) };
            let v = act(&mut self.mcp, "publish_collection_items", &[("collection_id", json!(list)), which])?;
            if let Some(e) = v["errors"].as_array().and_then(|e| e.first()) {
                return Err(Trouble::Refused("state".into(), e["message"].as_str().map_or_else(|| s(e), Into::into)));
            }
            if v["publishedItemIds"].as_array().is_some_and(|p| !p.iter().any(|p| *p == item)) {
                return no("state");
            }
        }
        if turn == Some(false) {
            act(&mut self.mcp, "unpublish_collection_items", &[("collection_id", json!(list)), ("items", json!([one]))])?;
            if back && k.aside.contains_key("queued") {
                // It was to go online with the next publishing of the site.
                let mut one = json!({ "id": item, "fieldData": {}, "isDraft": false });
                if tongue.is_string() {
                    one["cmsLocaleId"] = tongue
                }
                act(&mut self.mcp, "update_collection_items", &[("collection_id", json!(list)), ("items", json!([one]))])?;
            }
        }
        if !back {
            if turn == Some(true) && r.item["isDraft"] == false {
                k.aside.insert("queued".into(), "yes".into());
            }
            if turn == Some(false) {
                k.aside.insert("hid".into(), rest(&after, k.fields.keys()));
            }
        }
        k.aside.remove("rest");
        let shelf = self.shelf(&list)?;
        self.seen.remove(&k.item);
        self.made(&k.item, &shelf, after)
    }
    fn brief(&self, list: &str, slug: &str, i: &Json, shelf: Option<&Shelf>) -> Brief {
        let p = self.place.as_ref();
        let tongues = p.map(|p| p.tongues.as_slice()).unwrap_or_default();
        let own = tongues.first().is_none_or(|t| !i["cmsLocaleId"].is_string() || i["cmsLocaleId"] == *t.id);
        let id = if own { format!("{list}/{}", s(&i["id"])) } else { format!("{list}/{}:{}", s(&i["id"]), s(&i["cmsLocaleId"])) };
        let k = self.book.waiting(&id);
        let held = |f: &Field| k.and_then(|k| k.fields.get(&f.id)).map_or(&i["fieldData"][&f.id], |p| &p.new);
        let picture = shelf.into_iter().flat_map(|l| &l.fields).filter(|f| matches!(f.0, Kind::Picture | Kind::Pictures)).find_map(|(_, f)| held(f)["url"].as_str().or(held(f)[0]["url"].as_str()));
        let title = k.and_then(|k| k.fields.get("name")).map_or(&i["fieldData"]["name"], |p| &p.new);
        Brief {
            title: s(title),
            draft: !is_live(i),
            address: self.address(slug, i),
            picture: picture.unwrap_or_default().into(),
            waiting: k.is_some(),
            language: if tongues.len() > 1 { tongues.iter().find(|t| i["cmsLocaleId"] == *t.id).map(|t| t.name.clone()).unwrap_or_default() } else { String::new() },
            id,
            ..Brief::default()
        }
    }
}

impl Platform for Webflow {
    fn site(&mut self) -> Result<Site, Trouble> {
        self.book.load()?;
        (self.place, self.shelves, self.seen, self.titles) = Default::default();
        let p = self.place()?;
        let lists = self.lists.clone();
        let one = |l: &(String, String, String)| vec![("collection_id", json!(l.0)), ("limit", json!(1))];
        let counts = act_all(&mut self.mcp, "list_collection_items", &lists.iter().map(one).collect::<Vec<_>>());
        let mut out = vec![];
        for ((id, name, slug), count) in lists.into_iter().zip(counts) {
            // Only the lists of a shop are called so, but anyone can call one so.
            let shop = matches!(slug.to_lowercase().as_str(), "product" | "products" | "sku" | "skus") && self.shelf(&id)?.shop;
            let count = count?;
            out.push(List { count: total(&count).unwrap_or_else(|| listed(&count, "items").len()), id, name, grows: !shop })
        }
        let write = takes(&self.mcp, "update_collection_items", None);
        let may = May { write, publish: takes(&self.mcp, "publish_collection_items", None), upload: takes(&self.mcp, "create_asset", None), restyle: false };
        let mut site = Site { tool: "webflow".into(), name: p.name, address: p.address, person: String::new(), may, lists: out, colors: vec![], fonts: vec![], makers: vec![], components: vec![] };
        if self.draws() {
            self.shared(&mut site)?
        }
        Ok(site)
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        self.ready()?;
        let (page, search) = (page.max(1), search.trim());
        if list == "page" && self.draws() {
            return self.page_lines(search, page);
        }
        let shelf = self.shelf(list)?;
        let (found, all) = if search.is_empty() || takes(&self.mcp, "list_collection_items", Some("filter")) {
            let mut with = vec![("collection_id", json!(list)), ("limit", json!(PER_PAGE)), ("offset", json!((page - 1) * PER_PAGE))];
            if !search.is_empty() {
                with.push(("filter", json!({ "name": { "contains": search.chars().take(256).collect::<String>() } })))
            }
            let v = act(&mut self.mcp, "list_collection_items", &with)?;
            let found = listed(&v, "items");
            let all = total(&v).unwrap_or((page - 1) * PER_PAGE + found.len());
            (found, all)
        } else {
            let low = search.to_lowercase();
            let mut found = items(&mut self.mcp, list)?;
            found.retain(|i| s(&i["fieldData"]["name"]).to_lowercase().contains(&low));
            let all = found.len();
            (found.into_iter().skip((page - 1) * PER_PAGE).take(PER_PAGE).collect(), all)
        };
        Ok(Briefs { items: found.iter().map(|i| self.brief(list, &shelf.slug, i, Some(&shelf))).collect(), pages: all.div_ceil(PER_PAGE).max(1) })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        self.ready()?;
        if is_page(id) {
            let all = self.page_lines("", 1)?.pages;
            for n in 1..=all {
                if let Some(b) = self.page_lines("", n)?.items.into_iter().find(|b| b.id == id) {
                    return Ok(Item { id: b.id, list: "page".into(), title: b.title, address: b.address, edit: self.designer(), ..Item::default() });
                }
            }
            return no("gone");
        }
        let r = self.whole(id)?;
        let p = r.part();
        let mut translations = vec![];
        let mut language = String::new();
        if self.place()?.tongues.len() > 1 {
            let (list, item, _) = parted(id)?;
            let (list, item) = (list.to_string(), item.to_string());
            let shelf = self.shelf(&list)?;
            translations = self.found(&list, &item, Some("*"))?.iter().map(|i| self.brief(&list, &shelf.slug, i, Some(&shelf))).collect();
            let here = translations.iter().position(|b| b.id == id);
            language = here.map(|h| translations.remove(h).language).unwrap_or_default()
        }
        let edit = self.designer();
        Ok(Item { id: r.id, list: r.list, title: r.title, address: r.address, edit, version: p.version, fields: p.fields, options: p.options, variants: p.variants, language, translations })
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.ready()?;
        if self.draws() {
            match item {
                None => return self.page(None, None),
                Some(i) if is_page(i) => return self.page(Some(i.strip_prefix("page/").unwrap_or_default()), None),
                Some(i) => {
                    let (list, _, tongue) = parted(i)?;
                    // The elements are told in the first language only.
                    if tongue.is_none()
                        && let Some(t) = self.template(list)?
                    {
                        return self.page(Some(&t), Some(i));
                    }
                }
            }
        }
        let Some(item) = item else {
            let address = self.place()?.address;
            return Ok(Page { read: address.clone(), address, ..Page::default() });
        };
        let r = self.whole(item)?;
        Ok(Page { address: r.address.clone(), read: r.address.clone(), parts: [(item.to_string(), r.part())].into(), ..Page::default() })
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        self.ready()?;
        let p = self.whole(item)?.part();
        page.parts.insert(item.into(), p);
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        self.ready()?;
        let title = plain(title);
        let shelf = self.shelf(list)?;
        if shelf.shop {
            return no("type");
        }
        let name = shelf.fields.iter().find(|f| f.1.id == "name");
        if title.is_empty() || name.is_some_and(|(k, f)| raw(k, &Value::Text(title.clone())).is_none() || f.most.is_some_and(|m| title.chars().count() > m)) {
            return no("value");
        }
        let fields = json!({ "name": title, "slug": slug(&title) });
        let what = if takes(&self.mcp, "create_collection_items", Some("items")) { vec![("items", json!([{ "fieldData": fields, "isDraft": true, "isArchived": false }]))] } else { vec![("field_data", json!([fields])), ("is_draft", json!(true)), ("is_archived", json!(false))] };
        let with: Vec<(&str, Json)> = std::iter::once(("collection_id", json!(list))).chain(what).collect();
        let v = act(&mut self.mcp, "create_collection_items", &with)?;
        let made = listed(&v, "items").pop().unwrap_or(v);
        let Some(item) = made["id"].as_str() else { return no("gone") };
        let id = self.book.number();
        let fields = [(VISIBLE.to_string(), Pair { was: json!(false), new: json!(true) })].into();
        self.done(Kept { id, item: format!("{list}/{item}"), title, made: s(&made["lastUpdated"]), fields, ..Kept::default() })
    }
    fn vary(&mut self, _: &str, _: &[(String, String)]) -> Result<Change, Trouble> {
        no("type")
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        let edits = &crate::drawing::as_pictures(edits)[..];
        // Each on what those before it did, and each answer in its place.
        let pages: Vec<&Edit> = edits.iter().filter(|e| !matches!(e.on, Origin::Field { .. })).collect();
        let mut pages = self.plan_pages(page, &pages).into_iter();
        edits.iter().map(|e| if matches!(e.on, Origin::Field { .. }) { self.one(page, e) } else { pages.next().unwrap_or(Err(Cannot::Unknown)) }).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        self.ready()?;
        let edits = &crate::drawing::as_pictures(edits)[..];
        let mut by: Vec<(String, String, Vec<&Edit>)> = vec![];
        let mut pages = vec![];
        for (e, w) in edits.iter().zip(self.plan(page, edits)) {
            let w = w.map_err(|c| Trouble::Refused(code(c).into(), String::new()))?;
            if is_page(&w.item) {
                pages.push(e);
                continue;
            }
            match by.iter_mut().find(|b| b.0 == w.item) {
                Some(b) => b.2.push(e),
                None => by.push((w.item, w.title, vec![e])),
            }
        }
        let mut out = if pages.is_empty() { vec![] } else { self.prepare_pages(&pages)? };
        out.extend(by.into_iter().map(|(item, title, edits)| Sent { done: self.prepare(page, &item, &edits), item, title, left: vec![] }));
        Ok(out)
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        self.book.load()?;
        Ok(self.book.kept.iter().rev().filter(|k| k.live == live).map(Kept::change).collect())
    }
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, false).cloned() else { return no("state") };
        if is_page(&k.item) {
            self.bring_page(&mut k, false, over, false)?;
            k.live = true;
            let c = self.done(k)?;
            self.seen_again();
            return Ok(c);
        }
        let r = self.bring(&mut k, false, over)?;
        for (n, p) in k.fields.iter_mut().filter(|f| f.0 != VISIBLE) {
            // As Webflow writes it: undoing compares with that.
            if let Some(e) = r.entry(n) {
                p.new = e.raw.clone()
            }
        }
        k.live = true;
        self.done(k)
    }
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, true).cloned() else { return no("state") };
        if is_page(&k.item) { self.bring_page(&mut k, true, over, false)? } else { self.bring(&mut k, true, over).map(drop)? }
        self.book.drop(k.id);
        self.book.save()?;
        self.seen_again();
        k.live = false;
        Ok(k.change())
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, false).cloned() else { return no("state") };
        if is_page(&k.item) && k.aside.contains_key("going") {
            self.bring_page(&mut k, true, false, true)?
        }
        if !k.made.is_empty() {
            match self.live(&k.item) {
                // The draft made for this change goes with it, unless someone worked on it since.
                Ok(r) if r.version() == k.made && !r.live() => {
                    let (list, item, _) = parted(&k.item)?;
                    act(&mut self.mcp, "delete_collection_items", &[("collection_id", json!(list)), ("items", json!([{ "id": item }]))])?;
                }
                Ok(_) => {}
                Err(Trouble::Refused(c, _)) if c == "gone" => {}
                Err(e) => return Err(e),
            }
        }
        self.seen.remove(&k.item);
        self.book.drop(k.id);
        self.book.save()?;
        self.seen_again();
        Ok(())
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        // A drawing goes too, with only its shapes.
        let shapes = std::str::from_utf8(bytes).ok().and_then(|t| crate::drawing::written(t, "", false));
        let (bytes, drawn) = (shapes.as_deref().map_or(bytes, str::as_bytes), shapes.as_ref().map(|_| "image/svg+xml"));
        let Some(kind) = crate::kind_of_picture(bytes).or(drawn).filter(|k| *k != "image/heic" && bytes.len() <= HEAVIEST) else { return no("value") };
        let name: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || ".-_".contains(c) { c } else { '-' }).collect();
        // The end of a long name says what it is.
        let name = &name[name.len().saturating_sub(90)..];
        let sum: String = Md5::digest(bytes).iter().map(|b| format!("{b:02x}")).collect();
        let v = act(&mut self.mcp, "create_asset", &[("site_id", json!(self.site)), ("file_name", json!(name)), ("file_hash", json!(sum))])?;
        let to = &v["uploadDetails"];
        let (id, address) = (s(&v["id"]), text(&v, &["hostedUrl", "assetUrl"]));
        if id.is_empty() || address.is_empty() || !v["uploadUrl"].is_string() {
            return Err(Trouble::Said("Webflow gave no place for the picture".into()));
        }
        let cut = format!("kalka-{sum}");
        let body = parcel(to, name, kind, bytes, &cut);
        self.mcp.net().send(Ask::post(s(&v["uploadUrl"])).body(&format!("multipart/form-data; boundary={cut}"), body))?.good()?;
        Ok(There { id, address, alt: alt.into() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_goes_after_the_words_that_let_it_in() {
        let b = parcel(&json!({ "successActionStatus": "201", "xAmzDate": "d", "Policy": "p" }), "a.png", "image/png", b"PNG", "x");
        let b = String::from_utf8(b).unwrap();
        let names: Vec<&str> = b.split("; name=\"").skip(1).map(|p| p.split('"').next().unwrap()).collect();
        assert_eq!(names, ["X-Amz-Date", "Policy", "success_action_status", "file"]);
        assert!(b.ends_with("content-type: image/png\r\n\r\nPNG\r\n--x--\r\n"))
    }
    #[test]
    fn a_title_becomes_an_address_webflow_takes() {
        for (t, a) in [("Été à Paris !", "ete-a-paris"), ("  L'œuvre — n° 2", "l-oeuvre-n-2"), ("Привет", "item"), ("Straße", "strasse")] {
            assert_eq!(slug(t), a);
            assert!(raw(&Kind::Slug, &Value::Text(slug(t))).is_some())
        }
    }
    #[test]
    fn what_is_beside_a_content_online_is_known() {
        // The instants of a real one: published alone, with its site, then changed.
        let of = |published: Json, updated: &str, draft: bool| has_beside(&json!({ "lastPublished": published, "lastUpdated": updated, "isDraft": draft }));
        assert!(!of(json!("2026-12-26T06:19:01.511Z"), "2026-12-26T06:19:01.511Z", false));
        assert!(!of(json!("2026-12-26T06:18:34.724Z"), "2026-12-26T06:17:44.524Z", false));
        assert!(of(json!("2026-12-26T06:19:01.511Z"), "2026-12-26T06:19:05.960Z", false));
        assert!(!of(Json::Null, "2026-12-26T06:18:18.190Z", true));
    }
}
