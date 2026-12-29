// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A shop at Shopify, for its owner: its products, pages, articles, collections and own contents.
//!
//! Shopify has no drafts for what is already on the site: a change waits in a [`Book`] on this computer. Publishing
//! writes only the fields it changes, after a look at what they hold; one already written, by a sending that was cut,
//! is left as it is, so that publishing again, or undoing, always ends what was begun.
use super::content::{Place, Read, Rules, all_pages, kind_of, read};
use super::door::{Door, Key};
use super::shelf::Theme;
use super::theme::{DATA, ITEM, Seen};
use super::tongue::{self, parted, read_in};
use super::value::{Kind, added, raw, same, value};
use crate::book::{About, Book, Kept, Pair};
use crate::model::*;
use crate::{Money, Trouble, plain, s};
use kalka_net::{Ask, Error, Net};
use serde_json::{Map, Value as Json, json};
use std::collections::BTreeMap;
use std::path::PathBuf;
use kalka_here::{Instant, SystemTime, UNIX_EPOCH};
use std::time::Duration;

const PER_PAGE: usize = 50;
/// How a variant that waits to be created is called until Shopify gives it a number.
const NEW: &str = "gid://shopify/ProductVariant/new-";
/// The longest Shopify is given to prepare a picture or to put some in order.
const PREPARED: Duration = Duration::from_secs(60);

pub struct Shopify {
    pub(super) door: Door,
    pub(super) rules: Rules,
    pub(super) book: Book,
    /// Read when it is first needed; nothing in it when this key does not see it.
    pub(super) theme: Option<Option<Theme>>,
    pub(super) folder: Option<PathBuf>,
    pub(super) drawn_at: Option<String>,
    /// What the last page opened shows of each file of the theme.
    pub(super) marked: BTreeMap<String, BTreeMap<String, Seen>>,
    /// How many contents each list has.
    pub(super) counts: BTreeMap<String, usize>,
    /// What was read, for `plan` to answer at once.
    pub(super) seen: BTreeMap<String, Read>,
    /// Where each page of a list begins.
    turns: BTreeMap<(String, String), Vec<Json>>,
}
pub(super) fn no<T>(why: &str) -> Result<T, Trouble> {
    Err(Trouble::Refused(why.into(), String::new()))
}
impl Shopify {
    /// `home` is the address [`super::home`] finds; `book`, the file where changes to this shop wait.
    pub fn new(net: &Net, home: &str, key: Key, book: Option<PathBuf>) -> Result<Shopify, Trouble> {
        Ok(Shopify { door: Door::new(net, home, key)?, rules: Rules::default(), book: Book::at(book), theme: None, folder: None, drawn_at: None, marked: BTreeMap::new(), counts: BTreeMap::new(), seen: BTreeMap::new(), turns: BTreeMap::new() })
    }
    fn ready(&mut self) -> Result<(), Trouble> {
        if self.rules.currency.is_empty() {
            self.site()?;
        }
        self.book.load()
    }
    pub(super) fn may_upload(&self) -> bool {
        self.rules.may("write_files") || self.rules.may("write_images")
    }
    fn writes(&self, item: &str) -> bool {
        if item.starts_with(ITEM) {
            return self.restyles();
        }
        if parted(item).1.is_some() { self.rules.may("write_translations") } else { self.rules.writes(kind_of(item)) }
    }
    /// As the shop has it now.
    pub(super) fn live(&mut self, id: &str) -> Result<Read, Trouble> {
        if id.starts_with(ITEM) {
            return self.live_theme(id);
        }
        if !id.starts_with(NEW) {
            return read_in(&mut self.door, &mut self.rules, id);
        }
        // One that waits to be created is like the first of its product, but for what makes it another.
        let Some(k) = self.book.waiting(id).cloned() else { return no("gone") };
        let p = read(&mut self.door, &mut self.rules, &k.of)?;
        let Some(first) = p.variants.first() else { return no("gone") };
        let mut r = read(&mut self.door, &mut self.rules, &first.id)?;
        r.id = id.into();
        r.title = k.title.clone();
        r.address = p.address.clone();
        r.options = k.options.iter().map(|(n, v)| Options { name: n.clone(), values: vec![v.clone()] }).collect();
        r.sold = None;
        r.entries.retain(|e| e.field.id != "stock");
        for e in &mut r.entries {
            // Two articles never share a reference; a picture of another colour would be a lie.
            if matches!(e.field.id.as_str(), "sku" | "barcode" | "picture") {
                e.raw = Json::Null
            }
        }
        Ok(r)
    }
    /// With what waits for it.
    fn with(&self, mut r: Read) -> Read {
        if r.id.starts_with(ITEM) {
            return self.over(&r, self.book.waiting(&r.id));
        }
        if let Some(k) = self.book.waiting(&r.id) {
            for (n, a) in &k.about {
                r.about.entry(n.clone()).or_insert_with(|| a.clone());
            }
            for (n, p) in &k.fields {
                match n.strip_prefix("alt:") {
                    Some(id) => {
                        if let Some(a) = r.about.get_mut(id) {
                            a.alt = s(&p.new)
                        }
                    }
                    None => {
                        if let Some(e) = r.entries.iter_mut().find(|e| e.field.id == *n) {
                            e.raw = p.new.clone()
                        }
                    }
                }
            }
            if let Some(t) = k.fields.get("title").map(|t| s(&t.new)).filter(|t| !t.is_empty()) {
                r.title = t
            }
        }
        for v in &mut r.variants {
            let Some(k) = self.book.waiting(&v.id) else { continue };
            v.waiting = true;
            let money = |n: &str| k.fields.get(n).map(|p| Money::read(&s(&p.new), &self.rules.currency));
            if let Some(p) = money("price") {
                v.price = p
            }
            if let Some(b) = money("before") {
                v.before = b
            }
            if let Some(p) = k.fields.get("sku") {
                v.sku = s(&p.new)
            }
            if let Some(p) = k.fields.get("stock") {
                v.stock = p.new.as_i64()
            }
            if let Some(p) = k.fields.get("picture") {
                v.picture = k.about.get(&s(&p.new)).map(|a| There { id: s(&p.new), address: a.address.clone(), alt: a.alt.clone() });
                v.inherits = if v.picture.is_none() { vec!["picture".into()] } else { vec![] }
            }
        }
        for k in self.book.kept.iter().filter(|k| !k.live && k.of == r.id) {
            for (o, v) in &k.options {
                if let Some(o) = r.options.iter_mut().find(|p| p.name == *o).filter(|p| !p.values.contains(v)) {
                    o.values.push(v.clone())
                }
            }
            let of = |n: &str| k.fields.get(n).map(|p| s(&p.new)).unwrap_or_default();
            let like = r.variants.first().cloned().unwrap_or_default();
            r.variants.push(Variant { id: k.item.clone(), options: k.options.clone(), price: Money::read(&of("price"), &self.rules.currency).or(like.price), before: Money::read(&of("before"), &self.rules.currency), sku: of("sku"), inherits: vec!["picture".into()], hidden: true, waiting: true, ..Variant::default() })
        }
        r
    }
    pub(super) fn whole(&mut self, id: &str) -> Result<Read, Trouble> {
        let r = self.live(id)?;
        let r = self.with(r);
        self.seen.insert(id.into(), r.clone());
        Ok(r)
    }
    pub(super) fn picture(&mut self, p: &Picture, alt: Option<&str>) -> Result<There, Trouble> {
        Ok(match p {
            Picture::There(p) => There { alt: alt.map_or_else(|| p.alt.clone(), Into::into), ..p.clone() },
            Picture::New { name, bytes } => self.upload(name, bytes, alt.unwrap_or_default())?,
        })
    }
    /// What an edit makes of a field, before anything leaves.
    pub(super) fn wanted(f: &Field, what: &What) -> Result<Value, Cannot> {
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
        Ok(v)
    }
    fn one(&self, page: &Page, e: &Edit) -> Planned {
        if matches!(e.what, What::Color { .. }) {
            return self.one_theme(page, &format!("{ITEM}{DATA}"), e);
        }
        if let Some(item) = e.on.item().filter(|i| i.starts_with(ITEM)) {
            return self.one_theme(page, item, e);
        }
        let (Origin::Field { item, field }, what) = (&e.on, &e.what) else { return Err(Cannot::Unknown) };
        let part = page.parts.get(item).ok_or(Cannot::Unknown)?;
        if !self.writes(item) || matches!(what, What::Picture { picture: Picture::New { .. }, .. }) && !self.may_upload() {
            return Err(Cannot::Rights);
        }
        let f = part.fields.iter().find(|f| f.id == *field).ok_or(if part.variants.is_empty() { Cannot::Unknown } else { Cannot::Variants })?;
        let v = Shopify::wanted(f, what)?;
        // A text can hold what this field cannot, as a picture in one of the shop's own.
        if let Some(e) = self.seen.get(item).and_then(|r| r.entry(field)) {
            raw(&e.kind, &v).ok_or(Cannot::Value)?;
        }
        Ok(Write { item: item.clone(), title: part.title.clone(), before: shown(&f.value), after: shown(&v), version: part.version.clone(), touches: part.touches })
    }
    /// Prepares the changes of one content: they are added to what waits for it.
    fn prepare(&mut self, page: &Page, item: &str, edits: &[&Edit]) -> Result<Option<Change>, Trouble> {
        if item.starts_with(ITEM) {
            return self.prepare_theme(page, item, edits);
        }
        let live = self.live(item)?;
        let now = self.with(live.clone());
        let read = page.parts.get(item).map(|p| &p.fields);
        let mut k = self.book.waiting(item).cloned().unwrap_or_else(|| Kept { item: item.into(), title: now.title.clone(), ..Kept::default() });
        for e in edits {
            let Origin::Field { field, .. } = &e.on else { continue };
            let Some(one) = now.entry(field) else { return no("version") };
            let was = value(&one.kind, &one.raw, &now.about).0;
            // Only what is changed has to be as it was read: a sale meanwhile, or another field, is no conflict.
            if read.and_then(|f| f.iter().find(|f| f.id == *field)).is_some_and(|f| f.value != was) {
                return no("version");
            }
            let v = match &e.what {
                What::Picture { picture, alt } => Value::Picture(Some(self.picture(picture, alt.as_deref())?)),
                w => {
                    let f = Field { value: was, ..one.field.clone() };
                    Shopify::wanted(&f, w).map_err(|c| Trouble::Refused(code(c).into(), String::new()))?
                }
            };
            let Some(new) = raw(&one.kind, &v) else { return no("value") };
            let mut put = |name: &str, kind: &Kind, new: Json| {
                // Undoing gives back what the shop has now, not what waited.
                let was = k.fields.get(name).map_or_else(|| live.now(name).map(|n| n.1).unwrap_or_default(), |p| p.was.clone());
                if same(kind, &was, &new) && k.of.is_empty() {
                    k.fields.remove(name);
                } else {
                    k.fields.insert(name.into(), Pair { was, new });
                }
            };
            put(field, &one.kind, new);
            // What these words translate: they would be wrong for another text.
            if let Place::Said(_, _, digest) = &one.place {
                k.aside.insert(format!("of:{field}"), digest.clone());
            }
            let pictures: Vec<&There> = match &v {
                Value::Picture(Some(p)) => vec![p],
                Value::Pictures(all) => all.iter().collect(),
                _ => vec![],
            };
            for p in pictures.into_iter().filter(|p| !p.id.is_empty()) {
                if now.about.get(&p.id).is_some_and(|a| a.alt != p.alt) {
                    put(&format!("alt:{}", p.id), &Kind::Text, json!(p.alt))
                }
                k.about.insert(p.id.clone(), About { title: String::new(), address: p.address.clone(), alt: live.about.get(&p.id).map_or_else(|| p.alt.clone(), |a| a.alt.clone()) });
            }
            if let Value::Items(all) = &v {
                k.about.extend(all.iter().map(|(i, t)| (i.clone(), About { title: t.clone(), ..About::default() })))
            }
        }
        if let Some(t) = k.fields.get("title").map(|t| s(&t.new)).filter(|t| !t.is_empty()) {
            k.title = t
        }
        if k.fields.is_empty() && k.of.is_empty() {
            if k.id > 0 {
                self.book.drop(k.id);
                self.book.save()?
            }
            return Ok(None);
        }
        if k.id == 0 {
            k.id = self.book.number()
        }
        let c = k.change();
        self.book.put(k);
        self.book.save()?;
        Ok(Some(c))
    }

    /// Writes these values, those that hide something first and those that show it last, so that visitors never see
    /// it half done.
    fn write(&mut self, r: &Read, to: &BTreeMap<String, Json>, aside: &mut BTreeMap<String, String>) -> Result<(), Trouble> {
        if r.id.starts_with(ITEM) {
            return self.write_theme(r, to, aside);
        }
        if parted(&r.id).1.is_some() {
            return tongue::say(&mut self.door, r, to);
        }
        let shows = |v: Option<&Json>| v.is_some_and(|v| *v == true || *v == "ACTIVE" || *v == "UNLISTED");
        let own = |n: &str| to.get(n).filter(|_| r.entry(n).is_some_and(|e| e.place == Place::Own));
        // What is said of the thing itself, but whether it shows.
        let mut said = Map::new();
        for (id, name) in [("title", "title"), ("vendor", "vendor"), ("type", "productType"), ("tags", "tags"), ("order", "sortOrder"), ("summary", "summary")] {
            if let Some(v) = own(id) {
                said.insert(name.into(), v.clone());
            }
        }
        let kind = kind_of(&r.id).to_string();
        if let Some(v) = own("body") {
            said.insert(if matches!(kind.as_str(), "Page" | "Article") { "body" } else { "descriptionHtml" }.into(), v.clone());
        }
        if let Some(v) = own("handle") {
            said.insert("handle".into(), v.clone());
            // The links people already have go on working.
            said.insert("redirectNewHandle".into(), json!(true));
        }
        if let Some(v) = own("author") {
            said.insert("author".into(), json!({ "name": v }));
        }
        if own("seo_title").or(own("seo_description")).is_some() {
            let of = |n: &str| to.get(n).cloned().or_else(|| Some(r.entry(n)?.raw.clone())).unwrap_or_default();
            said.insert("seo".into(), json!({ "title": of("seo_title"), "description": of("seo_description") }));
        }
        if let Some(v) = own("picture").filter(|_| matches!(kind.as_str(), "Article" | "Collection")) {
            let old = r.entry("picture").map(|e| s(&e.raw["url"])).unwrap_or_default();
            if !old.is_empty() && !aside.contains_key("picture") && self.may_upload() {
                // Shopify forgets a picture that is replaced: a copy in the library makes it possible to undo.
                let copy = self.filed(&old, &s(&r.entry("picture").map(|e| e.raw["altText"].clone()).unwrap_or_default()))?;
                aside.insert("picture".into(), copy.address);
            }
            let picture = if v.is_null() { Json::Null } else if kind == "Article" { json!({ "url": v["url"], "altText": v["altText"] }) } else { json!({ "src": v["url"], "altText": v["altText"] }) };
            said.insert("image".into(), picture);
        }
        let state = own("status").map(|v| ("status", v.clone())).or_else(|| own("visible").filter(|_| matches!(kind.as_str(), "Page" | "Article")).map(|v| ("isPublished", v.clone())));
        if let Some((n, v)) = state.as_ref().filter(|s| !shows(Some(&s.1))) {
            self.say(r, &kind, [(n.to_string(), v.clone())].into_iter().collect())?
        }
        let online = to.get("visible").filter(|_| matches!(kind.as_str(), "Product" | "Collection")).cloned();
        if online.as_ref().is_some_and(|v| *v == false) {
            self.online(r, false)?
        }
        if !said.is_empty() {
            self.say(r, &kind, said)?
        }
        for (n, v) in to {
            if let Some(id) = n.strip_prefix("alt:") {
                self.door.change("mutation($files:[FileUpdateInput!]!){fileUpdate(files:$files){files{id} userErrors{code message}}}", json!({ "files": [{ "id": id, "alt": v }] }))?;
            }
        }
        if let Some(v) = to.get("pictures") {
            self.gallery(r, v, aside)?
        }
        self.sell(r, to, aside)?;
        self.added(r, to)?;
        if let Some((n, v)) = state.filter(|s| shows(Some(&s.1))) {
            self.say(r, &kind, [(n.to_string(), v)].into_iter().collect())?
        }
        if online.is_some_and(|v| v == true) {
            self.online(r, true)?
        }
        Ok(())
    }
    fn say(&mut self, r: &Read, kind: &str, mut said: Map<String, Json>) -> Result<(), Trouble> {
        let errors = "userErrors{field message}";
        let coded = "userErrors{code message}";
        match kind {
            "Product" | "Collection" => {
                said.insert("id".into(), json!(r.id));
                let q = if kind == "Product" { format!("mutation($v:ProductUpdateInput!){{productUpdate(product:$v){{product{{id}} {errors}}}}}") } else { format!("mutation($v:CollectionUpdateInput!){{collectionUpdate(collection:$v){{collection{{id}} {errors}}}}}") };
                self.door.change(&q, json!({ "v": said }))
            }
            "Page" => self.door.change(&format!("mutation($id:ID!,$v:PageUpdateInput!){{pageUpdate(id:$id,page:$v){{page{{id}} {coded}}}}}"), json!({ "id": r.id, "v": said })),
            "Article" => self.door.change(&format!("mutation($id:ID!,$v:ArticleUpdateInput!){{articleUpdate(id:$id,article:$v){{article{{id}} {coded}}}}}"), json!({ "id": r.id, "v": said })),
            _ => return no("type"),
        }
        .map(drop)
    }
    fn online(&mut self, r: &Read, on: bool) -> Result<(), Trouble> {
        let Some(at) = self.rules.online.clone() else { return no("rights") };
        let name = if on { "publishablePublish" } else { "publishableUnpublish" };
        self.door.change(&format!("mutation($id:ID!,$at:[PublicationInput!]!){{{name}(id:$id,input:$at){{userErrors{{field message}}}}}}"), json!({ "id": r.id, "at": [{ "publicationId": at }] })).map(drop)
    }
    /// The variants that show each of these pictures.
    fn shown_by(&mut self, product: &str) -> Result<Vec<(String, String)>, Trouble> {
        let q = "query($id:ID!,$first:Int!,$after:String){product(id:$id){variants(first:$first,after:$after){nodes{id media(first:1){nodes{id}}} pageInfo{hasNextPage endCursor}}}}";
        Ok(all_pages(&mut self.door, q, json!({ "id": product }), "product.variants", 2048)?.iter().filter_map(|v| Some((s(&v["id"]), v["media"]["nodes"][0]["id"].as_str()?.to_string()))).collect())
    }
    fn refer(&mut self, product: &str, pictures: &[String], to: bool) -> Result<(), Trouble> {
        if pictures.is_empty() {
            return Ok(());
        }
        let key = if to { "referencesToAdd" } else { "referencesToRemove" };
        let files: Vec<Json> = pictures.iter().map(|p| json!({ "id": p, key: [product] })).collect();
        self.door.change("mutation($files:[FileUpdateInput!]!){fileUpdate(files:$files){files{id} userErrors{code message}}}", json!({ "files": files })).map(drop)
    }
    /// The pictures of a product and their order. Films and models stay where they are among them.
    fn gallery(&mut self, r: &Read, to: &Json, aside: &mut BTreeMap<String, String>) -> Result<(), Trouble> {
        let to: Vec<String> = to.as_array().into_iter().flatten().map(s).collect();
        let had: Vec<String> = r.entry("pictures").and_then(|e| Some(e.raw.as_array()?.iter().map(s).collect())).unwrap_or_default();
        let gone: Vec<String> = had.iter().filter(|p| !to.contains(p)).cloned().collect();
        let come: Vec<String> = to.iter().filter(|p| !had.contains(p)).cloned().collect();
        if !gone.is_empty() {
            // A variant loses the picture its product no longer has: undoing gives it back.
            for (v, p) in self.shown_by(&r.id)?.into_iter().filter(|(_, p)| gone.contains(p)) {
                aside.insert(format!("shows:{v}"), p);
            }
        }
        self.refer(&r.id, &come, true)?;
        self.refer(&r.id, &gone, false)?;
        let back: Vec<Json> = aside.iter().filter_map(|(k, p)| Some(json!({ "id": k.strip_prefix("shows:").filter(|_| come.contains(p))?, "mediaId": p }))).collect();
        if !back.is_empty() {
            self.vary_all(&r.id, json!(back))?;
            aside.retain(|k, p| !k.starts_with("shows:") || !come.contains(p))
        }
        // Where each one should be, and where it is once some went and others were put at the end.
        let mut now: Vec<String> = r.media.iter().filter(|m| !gone.contains(m)).chain(&come).cloned().collect();
        let mut next = to.iter();
        let want: Vec<String> = now.iter().map(|m| if to.contains(m) { next.next().unwrap_or(m).clone() } else { m.clone() }).collect();
        let mut moves = vec![];
        for (i, m) in want.iter().enumerate() {
            if now[i] != *m
                && let Some(at) = now.iter().position(|n| n == m)
            {
                let one = now.remove(at);
                now.insert(i, one);
                moves.push(json!({ "id": m, "newPosition": i.to_string() }))
            }
        }
        if !moves.is_empty() {
            let v = self.door.change("mutation($id:ID!,$moves:[MoveInput!]!){productReorderMedia(id:$id,moves:$moves){job{id done} mediaUserErrors{code message}}}", json!({ "id": r.id, "moves": moves }))?;
            let job = s(&v["job"]["id"]);
            self.until(|me| Ok(job.is_empty() || me.door.ask("query($id:ID!){job(id:$id){done}}", json!({ "id": job }))?["job"]["done"] != false))?
        }
        Ok(())
    }
    /// Asks until it is ready, less and less often.
    fn until(&mut self, mut ready: impl FnMut(&mut Shopify) -> Result<bool, Trouble>) -> Result<(), Trouble> {
        let (start, mut wait) = (Instant::now(), Duration::from_millis(200));
        while !ready(self)? {
            if start.elapsed() > PREPARED {
                return no("later");
            }
            if self.door.net().is_stopped() {
                return Err(Error::Stopped.into());
            }
            kalka_here::thread::sleep(wait);
            wait = (wait * 2).min(Duration::from_secs(3))
        }
        Ok(())
    }
    fn vary_all(&mut self, product: &str, variants: Json) -> Result<(), Trouble> {
        self.door.change("mutation($id:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$v){productVariants{id} userErrors{code message}}}", json!({ "id": product, "v": variants })).map(drop)
    }
    /// Prices, references, stock, and the picture of a variant.
    fn sell(&mut self, r: &Read, to: &BTreeMap<String, Json>, aside: &mut BTreeMap<String, String>) -> Result<(), Trouble> {
        let Some(sold) = &r.sold else { return Ok(()) };
        let mut codes = aside.get("barcodes").and_then(|c| serde_json::from_str::<Vec<Json>>(c).ok()).unwrap_or_default();
        if to.contains_key("barcode") {
            aside.entry("barcodes".into()).or_insert_with(|| json!(sold.codes).to_string());
            codes.extend(sold.codes.iter().cloned())
        }
        let mut v = sold_as(to, &codes);
        if let Some(p) = to.get("picture").filter(|_| kind_of(&r.id) == "ProductVariant") {
            let old = r.entry("picture").map(|e| s(&e.raw)).unwrap_or_default();
            if p.is_null() {
                if !old.is_empty() {
                    self.door.change("mutation($id:ID!,$v:[ProductVariantDetachMediaInput!]!){productVariantDetachMedia(productId:$id,variantMedia:$v){userErrors{code message}}}", json!({ "id": r.product, "v": [{ "variantId": sold.variant, "mediaIds": [old] }] }))?;
                }
            } else {
                let p = s(p);
                if !r.media.contains(&p) {
                    // A variant only shows a picture its product has.
                    self.refer(&r.product, std::slice::from_ref(&p), true)?;
                    aside.insert("brought".into(), p.clone());
                }
                v.insert("mediaId".into(), json!(p));
            }
        }
        if !v.is_empty() {
            v.insert("id".into(), json!(sold.variant));
            self.vary_all(&r.product, json!([v]))?
        }
        if let (Some(n), Some((what, place))) = (to.get("stock"), &sold.stock) {
            // Only if nobody bought one meanwhile, which Shopify itself makes sure of.
            let was = r.entry("stock").map(|e| e.raw.clone()).unwrap_or_default();
            let q = "mutation($v:InventorySetQuantitiesInput!,$key:String!){inventorySetQuantities(input:$v)@idempotent(key:$key){userErrors{code message}}}";
            let one = json!({ "inventoryItemId": what, "locationId": place, "quantity": n, "changeFromQuantity": was });
            self.door.change(q, json!({ "v": { "name": "available", "reason": "correction", "quantities": [one] }, "key": once() }))?;
        }
        Ok(())
    }
    /// The fields added to it, and those of the contents its owner made.
    fn added(&mut self, r: &Read, to: &BTreeMap<String, Json>) -> Result<(), Trouble> {
        let (mut set, mut clear, mut made) = (vec![], vec![], vec![]);
        for (n, v) in to {
            match r.entry(n).map(|e| &e.place) {
                Some(Place::Added(space, key, _, _)) if v.is_null() || *v == "" => clear.push(json!({ "ownerId": r.id, "namespace": space, "key": key })),
                // Shopify itself refuses when it is no longer the one that was looked at.
                Some(Place::Added(space, key, kind, digest)) => set.push(json!({ "ownerId": r.id, "namespace": space, "key": key, "type": kind, "value": v, "compareDigest": digest })),
                Some(Place::Made) => made.push(json!({ "key": n, "value": s(v) })),
                _ => {}
            }
        }
        for some in set.chunks(25) {
            self.door.change("mutation($v:[MetafieldsSetInput!]!){metafieldsSet(metafields:$v){userErrors{code message}}}", json!({ "v": some }))?;
        }
        if !clear.is_empty() {
            self.door.change("mutation($v:[MetafieldIdentifierInput!]!){metafieldsDelete(metafields:$v){userErrors{field message}}}", json!({ "v": clear }))?;
        }
        let mut one = Map::new();
        if !made.is_empty() {
            one.insert("fields".into(), json!(made));
        }
        if let Some(v) = to.get("$visible") {
            one.insert("capabilities".into(), json!({ "publishable": { "status": if *v == true { "ACTIVE" } else { "DRAFT" } } }));
        }
        if let Some(v) = to.get("handle").filter(|_| kind_of(&r.id) == "Metaobject") {
            one.insert("handle".into(), v.clone());
        }
        if !one.is_empty() {
            self.door.change("mutation($id:ID!,$v:MetaobjectUpdateInput!){metaobjectUpdate(id:$id,metaobject:$v){metaobject{id} userErrors{code message}}}", json!({ "id": r.id, "v": one }))?;
        }
        Ok(())
    }
    /// Creates the variant that waits, or takes the one a sending that was cut left.
    fn born(&mut self, mut k: Kept, over: bool) -> Result<Change, Trouble> {
        let p = read(&mut self.door, &mut self.rules, &k.of)?;
        let to: BTreeMap<String, Json> = k.fields.iter().map(|(n, p)| (n.clone(), p.new.clone())).collect();
        let there = p.variants.iter().find(|v| v.options.len() == k.options.len() && v.options.iter().all(|o| k.options.contains(o)));
        let id = match there {
            Some(v) => v.id.clone(),
            None => {
                let like = self.live(&k.item)?;
                let mut v = sold_as(&to, &[]);
                v.insert("optionValues".into(), json!(k.options.iter().map(|(n, v)| json!({ "optionName": n, "name": v })).collect::<Vec<_>>()));
                if !v.contains_key("price") {
                    v.insert("price".into(), like.entry("price").map(|e| e.raw.clone()).unwrap_or_default());
                }
                // Counted like the others: a new one is out of stock until someone says how many there are.
                if p.variants.first().is_some_and(|f| f.stock.is_some()) {
                    if !v.get("inventoryItem").is_some_and(Json::is_object) {
                        v.insert("inventoryItem".into(), json!({}));
                    }
                    v["inventoryItem"]["tracked"] = json!(true)
                }
                let q = "mutation($id:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkCreate(productId:$id,variants:$v,strategy:DEFAULT){productVariants{id} userErrors{code message}}}";
                s(&self.door.change(q, json!({ "id": k.of, "v": [v] }))?["productVariants"][0]["id"])
            }
        };
        let r = read(&mut self.door, &mut self.rules, &id)?;
        let mut rest = BTreeMap::new();
        for (n, new) in &to {
            let Some((kind, now)) = r.now(n) else { continue };
            if !same(&kind, &now, new) {
                // Someone made the same one with another price.
                if there.is_some() && !over && !matches!(n.as_str(), "picture") && !matches!(r.entry(n).map(|e| &e.place), Some(Place::Added(..))) {
                    return no("conflict");
                }
                rest.insert(n.clone(), new.clone());
            }
        }
        self.write(&r, &rest, &mut k.aside)?;
        let r = read(&mut self.door, &mut self.rules, &id)?;
        for (n, p) in &mut k.fields {
            if let Some((_, now)) = r.now(n) {
                p.new = now
            }
        }
        // All that makes it, so that undoing sees whether someone changed it.
        for n in ["price", "before", "sku"] {
            if let Some((_, now)) = r.now(n) {
                k.fields.entry(n.into()).or_insert(Pair { was: Json::Null, new: now });
            }
        }
        (k.item, k.live) = (id, true);
        self.done(k)
    }
    fn done(&mut self, k: Kept) -> Result<Change, Trouble> {
        self.seen.remove(&k.item);
        let c = k.change();
        self.book.put(k);
        self.book.save()?;
        Ok(c)
    }
    /// What has to be written so that each field holds what the change says, on the way there or on the way back.
    fn left(r: &Read, k: &Kept, back: bool, over: bool) -> Result<BTreeMap<String, Json>, Trouble> {
        let mut to = BTreeMap::new();
        for (n, p) in &k.fields {
            let (from, new) = if back { (&p.new, &p.was) } else { (&p.was, &p.new) };
            let Some((kind, now)) = r.now(n) else {
                // A picture that no longer shows there has no words to give back.
                if n.starts_with("alt:") {
                    if !back {
                        to.insert(n.clone(), new.clone());
                    }
                    continue;
                }
                return no("gone");
            };
            if same(&kind, &now, new) {
                continue;
            }
            if !over && !same(&kind, &now, from) {
                return no("conflict");
            }
            to.insert(n.clone(), new.clone());
        }
        Ok(to)
    }
    /// A picture of the web, or one just sent, put in the library of the shop.
    fn filed(&mut self, from: &str, alt: &str) -> Result<There, Trouble> {
        let q = "mutation($v:[FileCreateInput!]!){fileCreate(files:$v){files{id} userErrors{code message}}}";
        let v = self.door.change(q, json!({ "v": [{ "originalSource": from, "alt": alt, "contentType": "IMAGE" }] }))?;
        let id = s(&v["files"][0]["id"]);
        let mut out = There { id: id.clone(), address: String::new(), alt: alt.into() };
        self.until(|me| {
            let v = me.door.ask("query($id:ID!){node(id:$id){...on MediaImage{fileStatus image{url}}}}", json!({ "id": id }))?;
            if v["node"]["fileStatus"] == "FAILED" {
                return no("value");
            }
            out.address = s(&v["node"]["image"]["url"]);
            Ok(v["node"]["fileStatus"] == "READY" && !out.address.is_empty())
        })?;
        Ok(out)
    }
}
/// What a variant is sold for, as Shopify takes it.
fn sold_as(to: &BTreeMap<String, Json>, codes: &[Json]) -> Map<String, Json> {
    let mut v = Map::new();
    for (id, name) in [("price", "price"), ("before", "compareAtPrice")] {
        if let Some(x) = to.get(id) {
            v.insert(name.into(), x.clone());
        }
    }
    if let Some(x) = to.get("barcode") {
        // One that was there keeps the standard it follows; a new one follows none.
        let one = |x: &Json| codes.iter().find(|c| c["value"] == *x).cloned().unwrap_or_else(|| json!({ "value": x }));
        v.insert("barcodes".into(), x.as_array().into_iter().flatten().map(one).collect());
    }
    if let Some(x) = to.get("sku") {
        v.insert("inventoryItem".into(), json!({ "sku": s(x) }));
    }
    v
}
/// A name used once, in the shape Shopify gives as an example.
pub(super) fn once() -> String {
    use std::hash::{BuildHasher, RandomState};
    let time = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_nanos() as u64);
    let (a, b) = (RandomState::new().hash_one(time), RandomState::new().hash_one(!time));
    format!("{:08x}-{:04x}-4{:03x}-8{:03x}-{:012x}", a >> 32, (a >> 16) & 0xffff, a & 0xfff, b >> 52, b & 0xffff_ffff_ffff)
}
/// The words of a search, each one the beginning of a word: the signs of Shopify's own searches are only signs.
fn looked_for(words: &str, field: &str) -> String {
    let clean: String = words.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    clean.split_whitespace().map(|w| if field.is_empty() { format!("{w}*") } else { format!("{field}:{w}*") }).collect::<Vec<_>>().join(" ")
}

impl Platform for Shopify {
    fn site(&mut self) -> Result<Site, Trouble> {
        self.book.load()?;
        let v = self.door.ask("{shop{name currencyCode myshopifyDomain primaryDomain{url}} currentAppInstallation{accessScopes{handle}}}", json!({}))?;
        let shop = &v["shop"];
        self.rules = Rules { name: s(&shop["name"]), address: s(&shop["primaryDomain"]["url"]), currency: s(&shop["currencyCode"]), ..Rules::default() };
        self.rules.scopes = v["currentAppInstallation"]["accessScopes"].as_array().into_iter().flatten().map(|a| s(&a["handle"])).collect();
        (self.seen, self.turns, self.theme, self.marked) = Default::default();
        // What this key does not see is not there: the rest is.
        let mut some = |q: &str| match self.door.ask(q, json!({})) {
            Err(Trouble::Refused(c, _)) if c == "rights" => Ok(Json::Null),
            v => v,
        };
        let count = |v: &Json| v["count"].as_u64().unwrap_or(0) as usize;
        let sales = some("{publications(first:50){nodes{id channels(first:5){nodes{handle}}}}}")?;
        let (products, collections, pages) = (some("{productsCount(limit:null){count}}")?, some("{collectionsCount(limit:null){count}}")?, some("{pagesCount(limit:null){count}}")?);
        let blogs = some("{blogs(first:50){nodes{id title articlesCount(limit:null){count}}}}")?;
        let made = some("{metaobjectDefinitions(first:50){nodes{type name metaobjectsCount access{admin} capabilities{publishable{enabled}}}}}")?;
        self.rules.online = sales["publications"]["nodes"].as_array().into_iter().flatten().find(|p| p["channels"]["nodes"].as_array().into_iter().flatten().any(|c| c["handle"] == "online_store")).map(|p| s(&p["id"]));
        let mut lists = vec![];
        (self.rules.language, self.rules.tongues) = tongue::all(&mut self.door, &self.rules)?;
        let shows = self.rules.online.is_some() && self.rules.may("write_publications");
        for (v, id, name, grows) in [(&products["productsCount"], "product", "Products", self.rules.writes("Product")), (&collections["collectionsCount"], "collection", "Collections", self.rules.writes("Collection") && shows), (&pages["pagesCount"], "page", "Pages", self.rules.writes("Page"))] {
            if v.is_object() {
                lists.push(List { id: id.into(), name: name.into(), count: count(v), grows })
            }
        }
        for b in blogs["blogs"]["nodes"].as_array().into_iter().flatten() {
            lists.push(List { id: s(&b["id"]), name: s(&b["title"]), count: count(&b["articlesCount"]), grows: self.rules.writes("Article") })
        }
        for m in made["metaobjectDefinitions"]["nodes"].as_array().into_iter().flatten() {
            // One that cannot be a draft would show as soon as it is made.
            let open = m["access"]["admin"] == "PUBLIC_READ_WRITE" && m["capabilities"]["publishable"]["enabled"] == true;
            lists.push(List { id: format!("metaobject:{}", s(&m["type"])), name: s(&m["name"]), count: m["metaobjectsCount"].as_u64().unwrap_or(0) as usize, grows: open && self.rules.writes("Metaobject") })
        }
        let write = ["Product", "Page", "Article", "Metaobject"].iter().any(|k| self.rules.writes(k)) || !self.rules.tongues.is_empty() && self.rules.may("write_translations");
        self.counts = lists.iter().map(|l| (l.id.clone(), l.count)).collect();
        self.themed()?;
        lists.extend(self.theme_list());
        let (restyle, colors) = (self.restyles(), self.theme_colors()?);
        let write = write || restyle;
        Ok(Site { tool: "shopify".into(), name: self.rules.name.clone(), address: self.rules.address.clone(), person: String::new(), may: May { write, publish: write, upload: self.may_upload(), restyle }, lists, colors, fonts: vec![], makers: vec![], components: vec![] })
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        self.ready()?;
        if list == "theme" {
            return self.theme_briefs(search);
        }
        let page = page.max(1);
        let about = "pageInfo{hasNextPage endCursor}";
        let (name, query, with) = match list.split_once(':') {
            None if list == "product" => ("products", format!("query($n:Int!,$after:String,$q:String){{products(first:$n,after:$after,query:$q){{nodes{{id title status onlineStoreUrl onlineStorePreviewUrl featuredMedia{{preview{{image{{url}}}}}} priceRangeV2{{minVariantPrice{{amount currencyCode}}}}}} {about}}}}}"), json!({ "q": looked_for(search, "") })),
            None if list == "collection" => ("collections", format!("query($n:Int!,$after:String,$q:String){{collections(first:$n,after:$after,query:$q){{nodes{{id title handle image{{url}}}} {about}}}}}"), json!({ "q": looked_for(search, "title") })),
            None if list == "page" => ("pages", format!("query($n:Int!,$after:String,$q:String){{pages(first:$n,after:$after,query:$q){{nodes{{id title handle isPublished}} {about}}}}}"), json!({ "q": looked_for(search, "title") })),
            Some(("metaobject", kind)) => ("metaobjects", format!("query($type:String!,$n:Int!,$after:String,$q:String){{metaobjects(type:$type,first:$n,after:$after,query:$q){{nodes{{id displayName capabilities{{publishable{{status}}}}}} {about}}}}}"), json!({ "type": kind, "q": looked_for(search, "display_name") })),
            _ if kind_of(list) == "Blog" => {
                let q = format!("blog_id:{} {}", list.rsplit('/').next().unwrap_or_default(), looked_for(search, "title"));
                ("articles", format!("query($n:Int!,$after:String,$q:String){{articles(first:$n,after:$after,query:$q){{nodes{{id title handle isPublished image{{url}} blog{{handle}}}} {about}}}}}"), json!({ "q": q.trim() }))
            }
            _ => return no("type"),
        };
        // Shopify only goes from one page to the next: the way to a far one is walked once.
        let at = (list.to_string(), search.to_string());
        let mut turns = if page == 1 { vec![Json::Null] } else { self.turns.get(&at).cloned().unwrap_or_else(|| vec![Json::Null]) };
        let (nodes, more) = loop {
            let on = turns.len().min(page);
            let mut with = with.clone();
            (with["n"], with["after"]) = (json!(PER_PAGE), turns[on - 1].clone());
            let mut v = self.door.ask(&query, with)?[name].take();
            let more = v["pageInfo"]["hasNextPage"] == true;
            if more && turns.len() == on {
                turns.push(v["pageInfo"]["endCursor"].take())
            }
            if on == page || !more {
                break (if on == page { v["nodes"].take() } else { json!([]) }, more);
            }
        };
        let pages = turns.len().max(page.min(turns.len()) + more as usize);
        self.turns.insert(at, turns);
        let site = self.rules.address.trim_end_matches('/').to_string();
        let one = |n: &Json| {
            let id = s(&n["id"]);
            let k = self.book.waiting(&id);
            let handle = s(&n["handle"]);
            let title = k.and_then(|k| k.fields.get("title")).map_or_else(|| s(n["title"].as_str().map_or(&n["displayName"], |_| &n["title"])), |p| s(&p.new));
            let (draft, address) = match name {
                "products" => (n["status"] != "ACTIVE", s(n["onlineStoreUrl"].as_str().map_or(&n["onlineStorePreviewUrl"], |_| &n["onlineStoreUrl"]))),
                "collections" => (false, format!("{site}/collections/{handle}")),
                "pages" => (n["isPublished"] == false, format!("{site}/pages/{handle}")),
                "articles" => (n["isPublished"] == false, format!("{site}/blogs/{}/{handle}", s(&n["blog"]["handle"]))),
                _ => (n["capabilities"]["publishable"]["status"] == "DRAFT", String::new()),
            };
            let least = &n["priceRangeV2"]["minVariantPrice"];
            Brief {
                title: plain(&title),
                draft,
                address,
                picture: s(if n["image"].is_object() { &n["image"]["url"] } else { &n["featuredMedia"]["preview"]["image"]["url"] }),
                price: k.and_then(|k| k.fields.get("price")).map_or_else(|| Money::read(least["amount"].as_str()?, least["currencyCode"].as_str()?), |p| Money::read(&s(&p.new), &self.rules.currency)),
                waiting: self.book.kept.iter().any(|w| !w.live && (w.item == id || w.of == id)),
                language: self.rules.language.clone(),
                id,
            }
        };
        Ok(Briefs { items: nodes.as_array().into_iter().flatten().map(one).collect(), pages })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        self.ready()?;
        let r = self.whole(id)?;
        let p = self.part(&r);
        if id.starts_with(ITEM) {
            return Ok(Item { id: r.id, list: r.list, title: r.title, address: r.address, version: p.version, fields: p.fields, ..Item::default() });
        }
        // From a translation one goes to the others too, and to the content itself.
        let (of, here) = parted(id);
        let own = if here.is_some() { read(&mut self.door, &mut self.rules, of)? } else { r.clone() };
        let mut all = tongue::beside(&mut self.door, &self.rules, &own)?;
        if !all.is_empty() {
            all.insert(0, Brief { id: own.id.clone(), title: own.title.clone(), address: own.address.clone(), language: self.rules.language.clone(), ..Brief::default() })
        }
        for b in &mut all {
            let k = self.book.waiting(&b.id);
            b.waiting = k.is_some();
            if let Some(t) = k.and_then(|k| k.fields.get("title")).map(|t| s(&t.new)).filter(|t| !t.is_empty()) {
                b.title = t
            }
        }
        let language = all.iter().find(|b| b.id == id).map(|b| b.language.clone()).unwrap_or_default();
        all.retain(|b| b.id != id);
        Ok(Item { edit: self.door.admin(if own.product.is_empty() { &own.id } else { &own.product }), id: r.id, list: r.list, title: r.title, address: r.address, version: p.version, fields: p.fields, options: p.options, variants: p.variants, language, translations: all })
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.ready()?;
        self.open_page(item)
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        self.ready()?;
        let r = self.whole(item)?;
        let p = self.part(&r);
        page.parts.insert(item.into(), p);
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        self.ready()?;
        let title = title.trim();
        if title.is_empty() {
            return no("value");
        }
        let errors = "userErrors{field message}";
        let coded = "userErrors{code message}";
        let (query, with, shows): (String, Json, &[&str]) = match list.split_once(':') {
            None if list == "product" => (format!("mutation($v:ProductCreateInput!){{productCreate(product:$v){{product{{id}} {errors}}}}}"), json!({ "title": title, "status": "DRAFT" }), &["status", "visible"]),
            None if list == "collection" => (format!("mutation($v:CollectionCreateInput!){{collectionCreate(collection:$v){{collection{{id}} {errors}}}}}"), json!({ "title": title }), &["visible"]),
            None if list == "page" => (format!("mutation($v:PageCreateInput!){{pageCreate(page:$v){{page{{id}} {coded}}}}}"), json!({ "title": title, "isPublished": false }), &["visible"]),
            Some(("metaobject", kind)) => {
                let d = self.rules.made(&mut self.door, kind)?;
                if d["capabilities"]["publishable"]["enabled"] != true {
                    return no("type");
                }
                // The field its owner chose to name it by, when it takes words.
                let named = d["fieldDefinitions"].as_array().into_iter().flatten().find(|f| f["key"] == d["displayNameKey"]).filter(|f| added(f["type"]["name"].as_str().unwrap_or_default(), &f["validations"]).0 == Kind::Text);
                let fields: Vec<Json> = named.map(|f| json!({ "key": f["key"], "value": title })).into_iter().collect();
                (format!("mutation($v:MetaobjectCreateInput!){{metaobjectCreate(metaobject:$v){{metaobject{{id}} {coded}}}}}"), json!({ "type": kind, "fields": fields, "capabilities": { "publishable": { "status": "DRAFT" } } }), &["$visible"])
            }
            _ if kind_of(list) == "Blog" => (format!("mutation($v:ArticleCreateInput!){{articleCreate(article:$v){{article{{id}} {coded}}}}}"), json!({ "title": title, "blogId": list, "isPublished": false, "author": { "name": self.rules.name } }), &["visible"]),
            _ => return no("type"),
        };
        let v = self.door.change(&query, json!({ "v": with }))?;
        let id = v.as_object().into_iter().flatten().find_map(|(_, o)| o["id"].as_str()).unwrap_or_default().to_string();
        let r = self.live(&id)?;
        let mut k = Kept { id: self.book.number(), item: id, title: r.title.clone(), made: r.state(), ..Kept::default() };
        for n in shows {
            if let Some(e) = r.entry(n).filter(|e| !e.field.fixed) {
                k.fields.insert(n.to_string(), Pair { was: e.raw.clone(), new: if *n == "status" { json!("ACTIVE") } else { json!(true) } });
            }
        }
        self.done(k)
    }
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble> {
        self.ready()?;
        if !self.rules.writes("Product") {
            return no("rights");
        }
        let r = self.whole(item)?;
        let Some(first) = r.variants.first() else { return no("type") };
        let options: Vec<(String, String)> = options.iter().map(|(n, v)| (n.clone(), v.trim().to_string())).collect();
        // Its options in the order of the product, each once, and not those of another.
        let mine: Option<Vec<(String, String)>> = r.options.iter().map(|o| options.iter().find(|(n, v)| *n == o.name && !v.is_empty()).cloned()).collect();
        let Some(mine) = mine.filter(|m| m.len() == options.len()) else { return no("value") };
        if r.variants.iter().any(|v| v.options.len() == mine.len() && v.options.iter().all(|o| mine.contains(o))) {
            return no("value");
        }
        let like = read(&mut self.door, &mut self.rules, &first.id)?;
        let price = like.entry("price").map(|e| e.raw.clone()).unwrap_or_default();
        let id = self.book.number();
        let said: Vec<&str> = mine.iter().map(|o| o.1.as_str()).collect();
        let title = format!("{}, {}", r.title, said.join(", "));
        self.done(Kept { id, item: format!("{NEW}{id}"), title, of: item.into(), options: mine, fields: [("price".to_string(), Pair { was: Json::Null, new: price })].into(), ..Kept::default() })
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        edits.iter().map(|e| self.one(page, e)).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        self.ready()?;
        let mut by: Vec<(String, String, Vec<&Edit>)> = vec![];
        for (e, w) in edits.iter().zip(self.plan(page, edits)) {
            let w = w.map_err(|c| Trouble::Refused(code(c).into(), String::new()))?;
            match by.iter_mut().find(|b| b.0 == w.item) {
                Some(b) => b.2.push(e),
                None => by.push((w.item, w.title, vec![e])),
            }
        }
        Ok(by.into_iter().map(|(item, title, edits)| Sent { done: self.prepare(page, &item, &edits), item, title, left: vec![] }).collect())
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        self.book.load()?;
        Ok(self.book.kept.iter().rev().filter(|k| k.live == live).map(Kept::change).collect())
    }
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, false).cloned() else { return no("state") };
        if !k.of.is_empty() {
            return self.born(k, over);
        }
        let r = self.live(&k.item)?;
        let to = Shopify::left(&r, &k, false, over)?;
        if !over && to.keys().any(|n| matches!((r.entry(n).map(|e| &e.place), k.aside.get(&format!("of:{n}"))), (Some(Place::Said(_, _, now)), Some(then)) if now != then)) {
            return no("conflict");
        }
        let done = self.write(&r, &to, &mut k.aside);
        if done.is_err() {
            // What was put aside is kept: part of the change may be written, and is found so next time.
            self.book.put(k);
            self.book.save()?;
            return no_or(done);
        }
        let r = self.live(&k.item)?;
        for (n, p) in &mut k.fields {
            // As the shop writes it: undoing compares with that.
            if let Some((_, now)) = r.now(n) {
                p.new = now
            }
        }
        k.live = true;
        // An older one of the same content cannot be undone on its own any more where both changed the same.
        self.done(k)
    }
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ready()?;
        let Some(mut k) = self.book.find(change, true).cloned() else { return no("state") };
        let r = match self.live(&k.item) {
            // Already taken away.
            Err(Trouble::Refused(c, _)) if c == "gone" && !k.of.is_empty() => None,
            r => Some(r?),
        };
        if let Some(r) = &r {
            if k.of.is_empty() {
                let mut to = Shopify::left(r, &k, true, over)?;
                if let (Some(p), Some(copy)) = (to.get_mut("picture"), k.aside.get("picture"))
                    && p.is_object()
                {
                    p["url"] = json!(copy)
                }
                let done = self.write(r, &to, &mut k.aside);
                if done.is_err() {
                    self.book.put(k);
                    self.book.save()?;
                    return no_or(done);
                }
            } else {
                if !over && k.fields.iter().any(|(n, p)| r.now(n).is_some_and(|(kind, now)| !same(&kind, &now, &p.new))) {
                    return no("conflict");
                }
                self.door.change("mutation($id:ID!,$v:[ID!]!){productVariantsBulkDelete(productId:$id,variantsIds:$v){userErrors{code message}}}", json!({ "id": k.of, "v": [k.item] }))?;
            }
            if let Some(p) = k.aside.get("brought") {
                // Unless something else shows it by now.
                let others = self.shown_by(&r.product)?.iter().any(|(_, q)| q == p);
                if !others {
                    self.refer(&r.product, std::slice::from_ref(p), false)?
                }
            }
        }
        self.book.drop(k.id);
        self.book.save()?;
        self.seen.remove(&k.item);
        k.live = false;
        Ok(k.change())
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.ready()?;
        let Some(k) = self.book.find(change, false).cloned() else { return no("state") };
        if !k.made.is_empty() {
            match self.live(&k.item) {
                // The draft made for this change goes with it, unless someone worked on it since. What it says tells it:
                // Shopify moves its date by itself a few seconds after it is made.
                Ok(r) if r.state() == k.made => {
                    let (q, with) = match kind_of(&k.item) {
                        "Product" => ("mutation($v:ProductDeleteInput!){productDelete(input:$v){userErrors{field message}}}", json!({ "v": { "id": k.item } })),
                        "Collection" => ("mutation($v:CollectionDeleteInput!){collectionDelete(input:$v){userErrors{field message}}}", json!({ "v": { "id": k.item } })),
                        "Page" => ("mutation($id:ID!){pageDelete(id:$id){userErrors{code message}}}", json!({ "id": k.item })),
                        "Article" => ("mutation($id:ID!){articleDelete(id:$id){userErrors{code message}}}", json!({ "id": k.item })),
                        _ => ("mutation($id:ID!){metaobjectDelete(id:$id){userErrors{code message}}}", json!({ "id": k.item })),
                    };
                    self.door.change(q, with)?;
                }
                Ok(_) => {}
                Err(Trouble::Refused(c, _)) if c == "gone" => {}
                Err(e) => return Err(e),
            }
        }
        self.seen.remove(&k.item);
        self.book.drop(k.id);
        self.book.save()
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        self.ready()?;
        if !self.may_upload() {
            return no("rights");
        }
        let Some(kind) = crate::kind_of_picture(bytes) else { return no("value") };
        // First to where Shopify says, then into the library from there.
        let name: String = name.chars().map(|c| if c.is_alphanumeric() || ".-_ ".contains(c) { c } else { '-' }).collect();
        let q = "mutation($v:[StagedUploadInput!]!){stagedUploadsCreate(input:$v){stagedTargets{url resourceUrl parameters{name value}} userErrors{field message}}}";
        let v = self.door.change(q, json!({ "v": [{ "resource": "IMAGE", "filename": name, "mimeType": kind, "httpMethod": "POST", "fileSize": bytes.len().to_string() }] }))?;
        let to = &v["stagedTargets"][0];
        let cut = format!("kalka-{}", once());
        let mut body = vec![];
        for p in to["parameters"].as_array().into_iter().flatten() {
            body.extend(format!("--{cut}\r\ncontent-disposition: form-data; name=\"{}\"\r\n\r\n{}\r\n", s(&p["name"]), s(&p["value"])).bytes())
        }
        body.extend(format!("--{cut}\r\ncontent-disposition: form-data; name=\"file\"; filename=\"{name}\"\r\ncontent-type: {kind}\r\n\r\n").bytes());
        body.extend(bytes);
        body.extend(format!("\r\n--{cut}--\r\n").bytes());
        let net = self.door.net().clone();
        net.send(Ask::post(s(&to["url"])).body(&format!("multipart/form-data; boundary={cut}"), body))?.good()?;
        let at = s(&to["resourceUrl"]);
        self.filed(&at, alt)
    }
}
fn no_or(done: Result<(), Trouble>) -> Result<Change, Trouble> {
    done.map(|()| Change::default())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_search_holds_no_orders() {
        assert_eq!(looked_for("  blue OR status:draft\"", ""), "blue* or* status* draft*");
        assert_eq!(looked_for("été 2", "title"), "title:été* title:2*");
        assert_eq!(looked_for("", "title"), "");
    }
    #[test]
    fn a_name_is_used_once() {
        let a = once();
        assert!(a.len() == 36 && a != once(), "{a}")
    }
}
