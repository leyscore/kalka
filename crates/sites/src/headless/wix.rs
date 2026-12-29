// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site made with Wix, by its REST API and a key its owner makes: the collections of its CMS, the posts of its blog
//! and the products of its shop. How its pages look is nowhere in that API.
//!
//! The three are asked in three ways, and what one of them cannot do is not hidden: an item of a collection that has no
//! drafts is on the site as soon as it is there, so a new one waits here until it is published.
mod blog;
mod data;
mod old;
mod shop;
use super::door::Door;
use super::rich::Dialect;
use super::{Cms, Doc, Form, Kind, Layout, PER_PAGE, Place, Slot, itself, no, stamped, usual, usual_raw};
use crate::book::About;
use crate::model::*;
use crate::{Trouble, s};
use kalka_net::{Ask, Error, Net, Verb, encoded};
use serde_json::{Map, Value as Json, json};
use std::collections::BTreeMap;

const HOST: &str = "www.wixapis.com";
/// Where its pictures are, by their number.
const PICTURES: &str = "https://static.wixstatic.com/media/";
/// The lists that are no collection: no collection has such a name.
const BLOG: &str = "*blog";
const PRODUCTS: &str = "*products";
/// What a variant of a product is, which no list shows by itself.
const VARIANTS: &str = "*variants";
/// How many it gives at once at most.
const AT_ONCE: usize = 100;
/// A larger file goes there another way.
const LARGEST: usize = 10 << 20;

pub struct Wix {
    door: Door,
    data: data::Data,
    /// The categories and the tags of the blog.
    categories: Vec<(String, String)>,
    tags: Vec<(String, String)>,
    /// The shop is of the older kind.
    old: bool,
    currency: String,
    /// Where each page of products begins, by what is looked for.
    pages: BTreeMap<String, Vec<String>>,
    /// The width and the height of a picture sent from here, and its name.
    sizes: BTreeMap<String, (u64, u64, String)>,
}
impl Wix {
    pub fn new(net: &Net, home: Option<&str>, site: &str, key: String) -> Result<Wix, Trouble> {
        // People copy the address of their dashboard whole.
        let site = site.split(['/', '?', '#', ' ']).find(|p| p.len() == 36 && p.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'));
        let Some(site) = site else { return no("value") };
        let own = format!("https://{HOST}");
        let mut door = Door::new(net, home.unwrap_or(&own), &[HOST], key.trim().into())?;
        door.always = vec![("wix-site-id", site.to_lowercase())];
        Ok(Wix { door, data: Default::default(), categories: vec![], tags: vec![], old: false, currency: String::new(), pages: BTreeMap::new(), sizes: BTreeMap::new() })
    }
    /// Writes a body, and gives what is said back.
    fn put(&self, verb: Verb, path: &str, body: &Json) -> Result<Json, Trouble> {
        Ok(self.door.ask(verb, path, &[], Some(body))?.body)
    }
}
/// Nothing when the site does not have this part, or the key does not open it. Anything else is trouble.
fn part<T>(r: Result<T, Trouble>, why: &mut Option<Trouble>) -> Result<Option<T>, Trouble> {
    match r {
        Ok(v) => Ok(Some(v)),
        Err(Trouble::Refused(c, w)) if c != "later" => {
            why.get_or_insert(Trouble::Refused(c, w));
            Ok(None)
        }
        Err(Trouble::Net(Error::Status(code, w))) if (400..500).contains(&code) => {
            why.get_or_insert(Trouble::Net(Error::Status(code, w)));
            Ok(None)
        }
        Err(e) => Err(e),
    }
}
/// What is not the same in two contents, by its name.
fn changed(old: &Json, new: &Json) -> Map<String, Json> {
    let (none, old, new) = (Map::new(), old.as_object(), new.as_object());
    let (old, new) = (old.unwrap_or(&none), new.unwrap_or(&none));
    let mut out: Map<String, Json> = new.iter().filter(|(n, v)| old.get(*n).unwrap_or(&Json::Null) != *v).map(|(n, v)| (n.clone(), v.clone())).collect();
    out.extend(old.iter().filter(|(n, v)| !v.is_null() && !new.contains_key(*n)).map(|(n, _)| (n.clone(), Json::Null)));
    out
}
/// What `path` of a post, of a product, is on the site.
fn address(v: &Json) -> Option<String> {
    let whole = match v {
        Json::String(u) => u.clone(),
        v => v["url"].as_str().map_or_else(|| format!("{}/{}", s(&v["base"]).trim_end_matches('/'), s(&v["path"]).trim_start_matches('/')), Into::into),
    };
    (whole.len() > 1).then_some(whole)
}

/// The number of a picture, however it is named.
fn picture_id(u: &str) -> Option<&str> {
    let rest = u.strip_prefix("wix:image://v1/").or_else(|| u.strip_prefix("image://v1/")).or_else(|| u.strip_prefix(PICTURES))?;
    rest.split(['/', '#', '?']).next().filter(|i| !i.is_empty())
}
fn picture(v: &Json) -> Option<There> {
    if let Some(u) = v.as_str().filter(|u| !u.is_empty()) {
        return Some(match picture_id(u) {
            Some(i) => There { id: i.into(), address: format!("{PICTURES}{i}"), alt: String::new() },
            None => There { id: String::new(), address: u.into(), alt: String::new() },
        });
    }
    let id = [&v["id"], &v["url"], &v["uri"], &v["src"], &v["image"]].iter().find_map(|u| u.as_str().filter(|u| !u.is_empty())).map(|u| picture_id(u).unwrap_or(u).to_string());
    let address = v["url"].as_str().filter(|u| u.starts_with("http")).map(String::from).or_else(|| Some(format!("{PICTURES}{}", id.as_ref()?)));
    Some(There { id: id?, address: address?, alt: [&v["altText"], &v["alt"]].iter().find_map(|a| a.as_str()).unwrap_or_default().into() })
}
/// A text a search engine shows is one of a list of elements for the head of the page.
fn told(seo: &Json) -> (String, String) {
    let all = || seo["tags"].as_array().into_iter().flatten();
    let title = all().find(|t| t["type"] == "title").map(|t| s(&t["children"])).unwrap_or_default();
    let about = all().find(|t| t["type"] == "meta" && t["props"]["name"] == "description").map(|t| s(&t["props"]["content"])).unwrap_or_default();
    (title, about)
}
/// The same with these, and all the others it has.
fn telling(seo: &Json, title: &str, about: &str) -> Json {
    let mut seo = if seo.is_object() { seo.clone() } else { json!({}) };
    let mut tags = seo["tags"].as_array().cloned().unwrap_or_default();
    let mut set = |is: &dyn Fn(&Json) -> bool, at: &str, new: Json, words: &str| match tags.iter().position(is) {
        Some(i) if words.is_empty() => drop(tags.remove(i)),
        Some(i) => *tags[i].pointer_mut(at).unwrap_or(&mut Json::Null) = json!(words),
        None if words.is_empty() => {}
        None => tags.push(new),
    };
    set(&|t| t["type"] == "title", "/children", json!({ "type": "title", "children": title, "custom": false, "disabled": false }), title);
    set(&|t| t["type"] == "meta" && t["props"]["name"] == "description", "/props/content", json!({ "type": "meta", "props": { "name": "description", "content": about }, "custom": false, "disabled": false }), about);
    seo["tags"] = json!(tags);
    seo
}
/// The fields a blog post and a product have for search engines.
fn for_search(out: &mut Layout) {
    for (id, name) in [("seo_title", "Search title"), ("seo_about", "Search description")] {
        let mut slot = Slot::new(id, name, Kind::Text);
        slot.inner = true;
        out.slots.push(slot)
    }
}
fn slot<'l>(out: &'l mut Layout, id: &str, name: &str, kind: Kind) -> &'l mut Slot {
    out.slots.push(Slot::new(id, name, kind));
    out.slots.last_mut().expect("it was just put there")
}

impl Cms for Wix {
    fn name(&self) -> &'static str {
        "wix"
    }
    fn key(&self) -> &'static str {
        "id"
    }
    fn net(&self) -> &Net {
        self.door.net()
    }
    fn place(&mut self) -> Result<Place, Trouble> {
        let mut why = None;
        let about = part(self.door.get("/site-properties/v4/properties"), &mut why)?.map(|a| a.body["properties"].clone()).unwrap_or_default();
        self.currency = s(&about["paymentCurrency"]);
        let urls = part(self.door.get("/urls-server/v2/published-site-urls"), &mut why)?.map(|a| a.body["urls"].clone()).unwrap_or_default();
        let urls = urls.as_array().cloned().unwrap_or_default();
        let own = urls.iter().find(|u| u["primary"] == true).or(urls.first()).map(|u| s(&u["url"])).unwrap_or_default();
        self.pages.clear();
        let mut lists = part(self.collections(), &mut why)?.unwrap_or_default();
        lists.extend(part(self.blog(), &mut why)?);
        lists.extend(part(self.shop(), &mut why)?);
        // A key that opens nothing is no way in.
        if let (true, Some(e)) = (lists.is_empty(), why) {
            return Err(e);
        }
        let name = [&about["siteDisplayName"], &about["businessName"]].iter().find_map(|n| n.as_str().filter(|n| !n.is_empty())).unwrap_or("Wix").into();
        let may = May { write: true, publish: true, upload: true, restyle: false };
        Ok(Place { name, address: own.trim_end_matches('/').into(), tongues: vec![], lists, may })
    }
    fn rows(&mut self, list: &str, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        match list {
            BLOG => self.posts(search, page),
            PRODUCTS if self.old => self.old_products(search, page),
            PRODUCTS => self.products(search, page),
            _ => self.items(list, search, page),
        }
    }
    fn read(&mut self, ids: &[String]) -> Result<Vec<Doc>, Trouble> {
        let mut out = vec![];
        let mut by: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for id in ids {
            let Some((list, one)) = id.split_once('/') else { continue };
            by.entry(list).or_default().push(one)
        }
        for (list, its) in by {
            match list {
                BLOG => {
                    for i in its {
                        out.extend(self.post(i)?)
                    }
                }
                PRODUCTS => {
                    for i in its {
                        out.extend(if self.old { self.old_product(i)? } else { self.product(i)? })
                    }
                }
                _ => out.extend(self.read_items(list, &its)?),
            }
        }
        Ok(out)
    }
    fn layout(&self, content: &Json, list: &str, _: Option<&str>) -> Layout {
        match list {
            BLOG => self.post_layout(),
            PRODUCTS | VARIANTS => self.product_layout(content, list),
            _ => self.item_layout(content, list),
        }
    }
    fn names(&self, kind: &Kind, raw: &Json) -> Vec<String> {
        match kind {
            Kind::Items { .. } => raw.as_str().into_iter().chain(raw.as_array().into_iter().flatten().filter_map(|v| v.as_str())).map(Into::into).collect(),
            _ => vec![],
        }
    }
    fn called(&mut self, ids: &[String]) -> Result<BTreeMap<String, About>, Trouble> {
        self.titles(ids)
    }
    fn value(&self, kind: &Kind, like: &Value, raw: &Json, about: &BTreeMap<String, About>) -> (Value, usize) {
        let v = match kind {
            Kind::Slug => Value::Text(s(raw)),
            Kind::Link => Value::Link(s(raw)),
            Kind::Moment => Value::Moment(super::instant(raw["$date"].as_str().or(raw.as_str()).unwrap_or_default())),
            Kind::Picture => Value::Picture(picture(raw)),
            Kind::Pictures => Value::Pictures(raw.as_array().into_iter().flatten().filter_map(picture).collect()),
            Kind::Items { .. } => return super::items(&self.names(kind, raw), about),
            _ => usual(kind, like, raw).unwrap_or_default(),
        };
        (v, 0)
    }
    fn raw(&self, kind: &Kind, was: &Json, v: &Value, about: &BTreeMap<String, About>) -> Option<Json> {
        Some(match (kind, v) {
            (Kind::Slug, Value::Text(t)) => json!(Some(t).filter(|t| !t.is_empty() && t.chars().all(|c| c.is_alphanumeric() && !c.is_uppercase() || "-_".contains(c)))?),
            (Kind::Link, Value::Link(u)) => if u.is_empty() { Json::Null } else { json!(u) },
            (Kind::Moment, Value::Moment(t)) => match stamped(was["$date"].as_str().unwrap_or_default(), t, "2020-01-01T00:00:00.000Z") {
                Json::Null => Json::Null,
                t => json!({ "$date": t }),
            },
            (Kind::Picture, Value::Picture(None)) => Json::Null,
            (Kind::Picture, Value::Picture(Some(p))) => self.pictured(was, p),
            (Kind::Pictures, Value::Pictures(all)) => {
                let old = |p: &There| was.as_array().into_iter().flatten().find(|a| picture(a).is_some_and(|a| a.address == p.address));
                all.iter().map(|p| self.pictured(old(p).unwrap_or(&Json::Null), p)).collect()
            }
            (Kind::Items { one: true }, Value::Items(all)) if all.len() < 2 => all.first().map_or(Json::Null, |i| json!(i.0)),
            (Kind::Items { one: false }, Value::Items(all)) => json!(super::chosen(&self.names(kind, was), all, about)),
            _ => usual_raw(kind, was, v)?,
        })
    }
    fn again(&self, block: &Json) -> Json {
        block.clone()
    }
    fn write(&mut self, was: &Doc, content: &Json, draft: Option<&Json>, online: bool) -> Result<(), Trouble> {
        match was.list.as_str() {
            BLOG => self.write_post(was, draft.unwrap_or(content), online),
            PRODUCTS | VARIANTS if self.old => self.write_old(was, content, online),
            PRODUCTS | VARIANTS => self.write_product(was, content, online),
            _ => self.write_item(was, content, draft, online),
        }
    }
    fn make(&mut self, list: &str, title: &str) -> Result<String, Trouble> {
        match list {
            BLOG => self.make_post(title),
            PRODUCTS if self.old => self.make_old(title),
            PRODUCTS => self.make_product(title),
            _ => self.make_item(list, title),
        }
    }
    fn erase(&mut self, doc: &Doc) -> Result<(), Trouble> {
        let id = doc.id.split('/').nth(1).unwrap_or_default();
        let r = match doc.list.as_str() {
            BLOG => self.door.ask(Verb::DELETE, &format!("/blog/v3/draft-posts/{id}"), &[], None).map(drop),
            VARIANTS => return self.erase_variant(doc),
            PRODUCTS => self.door.ask(Verb::DELETE, &format!("/stores/{}/products/{id}", if self.old { "v1" } else { "v3" }), &[], None).map(drop),
            _ => self.erase_item(doc),
        };
        // It is gone, whoever took it away.
        match r {
            Err(Trouble::Refused(c, _)) if c == "gone" => Ok(()),
            r => r,
        }
    }
    fn upload(&mut self, name: &str, kind: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        if bytes.len() > LARGEST {
            return no("value");
        }
        let to = s(&self.put(Verb::POST, "/site-media/v1/files/generate-upload-url", &json!({ "mimeType": kind, "fileName": name }))?["uploadUrl"]);
        // Where it goes is said by Wix each time: only the picture does, never the key.
        if !to.starts_with("https://") && !(to.starts_with("http://127.0.0.1:") && self.door.home.starts_with("http://127.0.0.1:")) {
            return Err(Trouble::Net(Error::Address));
        }
        let cut = if to.contains('?') { '&' } else { '?' };
        let a = self.net().send(Ask::new(Verb::PUT, format!("{to}{cut}filename={}", encoded(name))).body(kind, bytes.to_vec()))?.good()?;
        let v: Json = serde_json::from_slice(&a.bytes(1 << 20)?).map_err(|e| Trouble::Said(e.to_string()))?;
        let f = &v["file"];
        let (id, size) = (s(&f["id"]), &f["media"]["image"]["image"]);
        if id.is_empty() {
            return no("gone");
        }
        self.sizes.insert(id.clone(), (size["width"].as_u64().unwrap_or(0), size["height"].as_u64().unwrap_or(0), name.into()));
        let address = f["url"].as_str().filter(|u| u.starts_with("https://")).map_or_else(|| format!("{PICTURES}{id}"), Into::into);
        Ok(There { id, address, alt: alt.into() })
    }
    fn whole(&self) -> bool {
        true
    }
    fn blank(&mut self, list: &str, title: &str) -> Option<Doc> {
        self.blank_item(list, title)
    }
    fn add(&mut self, new: &Doc, content: &Json) -> Result<String, Trouble> {
        if new.list == VARIANTS { self.add_variant(new, content) } else { self.add_item(new, content) }
    }
    fn forms(&self, doc: &Doc) -> (Vec<Options>, Vec<Form>) {
        match doc.list.as_str() {
            PRODUCTS if self.old => self.old_forms(doc),
            PRODUCTS => self.product_forms(doc),
            _ => Default::default(),
        }
    }
    fn form(&mut self, doc: &Doc, options: &[(String, String)]) -> Result<Doc, Trouble> {
        // The older shop makes them itself, of all its options.
        if self.old { no("type") } else { self.new_variant(doc, options) }
    }
}
/// How a field writes a picture.
#[derive(Clone, Copy, PartialEq)]
enum Shape {
    /// One line that says all of it.
    Line,
    /// An object of its own.
    Whole,
    /// One of a gallery.
    Slide,
    /// Its number, for the blog and the shop.
    Number,
}
/// A picture as contents have it here: the same whatever the field, with what the site says of it.
fn known(raw: &Json) -> Json {
    picture(raw).map_or(Json::Null, |p| json!({ "id": p.id, "url": p.address, "altText": p.alt, "as": raw }))
}
/// The same as the field writes it.
fn written(v: &Json, shape: Shape) -> Json {
    if v.is_null() {
        return Json::Null;
    }
    let uri = || v["uri"].as_str().or(v["url"].as_str()).unwrap_or_default().to_string();
    let was = v.get("as").filter(|w| !w.is_null());
    let mut new = match (was, shape) {
        (Some(w), Shape::Line) => return w.clone(),
        (None, Shape::Line) => return json!(uri()),
        (Some(w), Shape::Whole | Shape::Slide) => w.clone(),
        (None, Shape::Slide) => json!({ "src": uri(), "type": "image", "title": "", "description": "" }),
        (None, Shape::Whole) => {
            let mut new = v.clone();
            if s(&v["id"]).is_empty() {
                new.as_object_mut().map(|o| o.remove("id"));
            }
            new
        }
        (_, Shape::Number) => match v["id"].as_str().filter(|i| !i.is_empty()) {
            Some(i) => json!({ "id": i }),
            None => json!({ "url": v["url"] }),
        },
    };
    let alt = if shape == Shape::Slide { "alt" } else { "altText" };
    if s(&new[alt]) != s(&v["altText"]) {
        new[alt] = v["altText"].clone()
    }
    new
}
impl Wix {
    fn pictured(&self, was: &Json, p: &There) -> Json {
        let mut new = if picture(was).is_some_and(|w| w.address == p.address) {
            was.clone()
        } else {
            let id = if p.id.is_empty() { picture_id(&p.address).unwrap_or_default() } else { &p.id };
            let mut new = json!({ "id": id, "url": p.address });
            if let Some((w, h, name)) = self.sizes.get(id).filter(|z| z.0 > 0) {
                (new["width"], new["height"]) = (json!(w), json!(h));
                new["uri"] = json!(format!("wix:image://v1/{id}/{}#originWidth={w}&originHeight={h}", encoded(name)))
            }
            new
        };
        new["altText"] = json!(p.alt);
        new
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_known_however_it_is_named() {
        for v in [json!("wix:image://v1/a_1~mv2.jpg/Red%20shoe.jpg#originWidth=10&originHeight=20"), json!("https://static.wixstatic.com/media/a_1~mv2.jpg/v1/fill/w_10"), json!({ "id": "a_1~mv2.jpg" }), json!({ "src": "wix:image://v1/a_1~mv2.jpg/x#originWidth=1", "type": "image" })] {
            let p = picture(&v).unwrap();
            assert_eq!((p.id.as_str(), p.address.as_str()), ("a_1~mv2.jpg", "https://static.wixstatic.com/media/a_1~mv2.jpg"), "{v}")
        }
        assert_eq!(picture(&json!("https://a.example/x.jpg")).unwrap().address, "https://a.example/x.jpg");
        assert!(picture(&json!("")).is_none() && picture(&Json::Null).is_none());
    }
    #[test]
    fn each_field_writes_a_picture_its_own_way() {
        let line = json!("wix:image://v1/a~mv2.jpg/x.jpg#originWidth=1&originHeight=2");
        assert_eq!(written(&known(&line), Shape::Line), line);
        let whole = json!({ "id": "a~mv2.jpg", "url": "https://static.wixstatic.com/media/a~mv2.jpg", "uri": line, "width": 1, "altText": "A" });
        assert_eq!(written(&known(&whole), Shape::Whole), whole);
        let mut other = known(&whole);
        other["altText"] = json!("B");
        assert_eq!(written(&other, Shape::Whole)["altText"], "B");
        assert_eq!(written(&other, Shape::Number), json!({ "id": "a~mv2.jpg", "altText": "B" }));
        let slide = json!({ "src": line, "type": "image", "slug": "a", "settings": {} });
        assert_eq!(written(&known(&slide), Shape::Slide), slide);
        assert_eq!(written(&json!({ "id": "b", "url": "https://b", "uri": "wix:image://v1/b/n", "altText": "" }), Shape::Line), "wix:image://v1/b/n");
    }
    #[test]
    fn what_search_engines_read_goes_and_comes_back() {
        let seo = json!({ "tags": [{ "type": "meta", "props": { "name": "robots", "content": "noindex" } }], "settings": { "keywords": [] } });
        let new = telling(&seo, "A", "B");
        assert_eq!(told(&new), ("A".into(), "B".into()));
        assert_eq!(new["tags"][0], seo["tags"][0]);
        assert_eq!(told(&telling(&new, "C", "B")), ("C".into(), "B".into()));
        assert_eq!(telling(&new, "", ""), seo);
    }
}
