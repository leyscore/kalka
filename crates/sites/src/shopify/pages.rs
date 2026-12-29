// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pages of a shop: each is drawn by its site, read here with the origin of its elements, and changed in the files
//! of data of its theme. Nothing says to Shopify what waits: the page is drawn here as it will be.
use super::content::{Place, Read, kind_of};
use super::made;
use super::marks::{Card, Found, Known, Like, Wait, drawn, find, quoted};
use super::platform::{Shopify, no};
use super::shelf::{self, Shelf, Theme};
use super::theme::{self, DATA, File, ITEM, Seen, Spot, about, dynamic, put, spots, written};
use super::tongue::parted;
use super::value::{Kind, raw, value};
use crate::book::{About, Book, Kept, Pair};
use crate::model::*;
use crate::tree::Tree;
use crate::{Money, Trouble, plain, s};
use kalka_net::{Ask, Error};
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

/// How many products a page shows are looked for: the rest stay as they are drawn.
const CARDS: usize = 100;
/// What a change made in the theme beside its settings: a file, by its name.
const FILE: &str = "file:";
/// The section or block a new one is a copy of.
const LIKE: &str = "like:";
/// What one sees of words that come from elsewhere.
const SHOWN: &str = "shown:";

impl Shopify {
    /// The theme is in this folder of the computer, not at Shopify: one its tool pulled, or a copy of its Git. `seen` is
    /// where it is drawn when it is not on the site yet, the address `shopify theme dev` gives.
    pub fn theme_in(&mut self, folder: Option<PathBuf>, seen: Option<String>) {
        self.folder = folder;
        self.drawn_at = seen.map(|a| a.trim_end_matches('/').to_string());
        self.theme = None;
        self.marked.clear()
    }
    pub(super) fn themed(&mut self) -> Result<(), Trouble> {
        if self.theme.is_none() {
            let shelf = match &self.folder {
                Some(f) => Some(Shelf::Folder(f.clone())),
                None if self.rules.may("read_themes") || self.rules.may("write_themes") => shelf::main(&mut self.door)?,
                None => None,
            };
            self.theme = Some(shelf.map(|s| s.read(&mut self.door)).transpose()?);
        }
        if let Some(Some(t)) = &mut self.theme {
            learn(t, &self.book)
        }
        Ok(())
    }
    pub(super) fn the(&self) -> Option<&Theme> {
        self.theme.as_ref()?.as_ref()
    }
    pub(super) fn restyles(&self) -> bool {
        self.the().is_some_and(|t| matches!(t.shelf, Shelf::Folder(_)) || self.rules.may("write_themes"))
    }
    /// A file of the theme as it is now.
    pub(super) fn live_theme(&mut self, id: &str) -> Result<Read, Trouble> {
        self.themed()?;
        let name = id.trim_start_matches(ITEM);
        let Some(Some(t)) = &self.theme else { return no("rights") };
        if !t.files.iter().any(|f| f == name) {
            return no("gone");
        }
        let Some(text) = t.shelf.file(&mut self.door, name)? else { return no("gone") };
        let Some(f) = File::read(&text) else { return Err(Trouble::Refused("file".into(), name.into())) };
        let mut r = theme::read(&t.kinds, name, &f.tree, &t.schemes, &self.rules.address);
        self.name(&mut r)?;
        Ok(r)
    }
    /// With what waits for it.
    pub(super) fn over(&self, live: &Read, k: Option<&Kept>) -> Read {
        let (Some(k), Some(t)) = (k, self.the()) else { return live.clone() };
        let to = k.fields.iter().map(|(n, p)| (n.clone(), p.new.clone())).collect();
        let mut r = theme::read(&t.kinds, live.id.trim_start_matches(ITEM), &written(live, &to), &t.schemes, &self.rules.address);
        for (n, a) in live.about.iter().chain(&k.about) {
            r.about.insert(n.clone(), a.clone());
        }
        r
    }
    /// Learns the number and the title of the contents a theme names by their address.
    fn name(&mut self, r: &mut Read) -> Result<(), Trouble> {
        let mut by: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for e in &r.entries {
            if let Kind::Handles(of) = &e.kind {
                by.entry(of.clone()).or_default().extend(super::value::names(&e.kind, &e.raw).into_iter().filter(|n| !r.about.contains_key(n)))
            }
        }
        for (of, names) in by {
            let handles: Vec<&str> = names.iter().filter_map(|n| n.split_once('/')).map(|n| n.1).collect();
            // A blog is only shown by its address; the others too when this key does not see them.
            let found = if of == "blog" { BTreeMap::new() } else { self.handles(&of, &handles, "id title")? };
            for h in handles {
                let a = match found.get(h) {
                    Some(v) => About { title: s(&v["title"]), address: s(&v["id"]), ..About::default() },
                    None if of == "blog" || !self.rules.may(if of == "page" { "read_content" } else { "read_products" }) => About { title: h.into(), address: h.into(), ..About::default() },
                    None => continue,
                };
                r.about.insert(format!("{of}/{h}"), a);
            }
        }
        Ok(())
    }
    /// Contents by their addresses.
    fn handles(&mut self, of: &str, handles: &[&str], what: &str) -> Result<BTreeMap<String, Json>, Trouble> {
        let mut all = BTreeMap::new();
        for some in handles.chunks(25) {
            let one = |(i, h): (usize, &&str)| match of {
                "page" => format!("q{i}:pages(first:1,query:{}){{nodes{{handle {what}}}}}", json!(format!("handle:\"{h}\""))),
                _ => format!("q{i}:{of}ByIdentifier(identifier:{{handle:{}}}){{handle {what}}}", json!(h)),
            };
            let q = format!("{{{}}}", some.iter().enumerate().map(one).collect::<Vec<_>>().join(" "));
            let v = match self.door.ask(&q, json!({})) {
                Err(Trouble::Refused(c, _)) if c == "rights" => return Ok(all),
                v => v?,
            };
            for (i, h) in some.iter().enumerate() {
                let one = &v[format!("q{i}")];
                let one = if of == "page" { &one["nodes"][0] } else { one };
                if one["handle"] == *h {
                    all.insert(h.to_string(), one.clone());
                }
            }
        }
        Ok(all)
    }
    /// What a file of the theme is to whoever changes it.
    pub(super) fn part(&self, r: &Read) -> Part {
        let mut p = r.part();
        let (Some(name), Some(t)) = (r.id.strip_prefix(ITEM), self.the()) else { return p };
        let links = self.marked.get(&r.id).into_iter().flatten().filter_map(|(at, s)| Some((at.clone(), s.link.clone()?))).collect();
        p.pieces = theme::pieces(&t.kinds, name, r, &links);
        // A template draws all the contents that did not choose another: this is the most there can be.
        p.touches = match name.strip_prefix("templates/").map(|n| n.split('.').next().unwrap_or_default()) {
            Some("article") => self.counts.iter().filter(|c| kind_of(c.0) == "Blog").map(|c| *c.1).reduce(|a, b| a + b),
            Some(k @ ("product" | "collection" | "page")) => self.counts.get(k).copied(),
            Some(_) => Some(1),
            None => None,
        };
        p
    }
    pub(super) fn theme_list(&self) -> Option<List> {
        self.the().map(|t| List { id: "theme".into(), name: "Theme".into(), count: t.files.len(), grows: false })
    }
    pub(super) fn theme_briefs(&mut self, search: &str) -> Result<Briefs, Trouble> {
        self.themed()?;
        let Some(t) = self.the() else { return no("rights") };
        let low = search.to_lowercase();
        let one = |f: &String| {
            let id = format!("{ITEM}{f}");
            Brief { title: theme::titled(f), address: self.rules.address.clone(), waiting: self.book.waiting(&id).is_some(), id, ..Brief::default() }
        };
        Ok(Briefs { items: t.files.iter().map(one).filter(|b| low.split_whitespace().all(|w| b.title.to_lowercase().contains(w))).collect(), pages: 1 })
    }
    pub(super) fn theme_colors(&mut self) -> Result<Vec<Token>, Trouble> {
        let id = format!("{ITEM}{DATA}");
        if !self.the().is_some_and(|t| t.files.iter().any(|f| f == DATA)) {
            return Ok(vec![]);
        }
        let live = self.live_theme(&id)?;
        let r = self.over(&live, self.book.waiting(&id));
        Ok(self.the().map(|t| theme::colors(&t.kinds, &r.tree)).unwrap_or_default())
    }

    /// What an edit of the theme comes to.
    pub(super) fn one_theme(&self, page: &Page, item: &str, e: &Edit) -> Planned {
        let part = page.parts.get(item).ok_or(Cannot::Unknown)?;
        if !self.restyles() {
            return Err(Cannot::Rights);
        }
        let r = self.seen.get(item).ok_or(Cannot::Unknown)?;
        let write = |before: String, after: String| Write { item: item.into(), title: part.title.clone(), before, after, version: part.version.clone(), touches: part.touches };
        let new = matches!(&e.what, What::Picture { picture: Picture::New { .. }, .. });
        if new && !self.may_upload() {
            return Err(Cannot::Rights);
        }
        if let Some(field) = field_of(&e.on, &e.what) {
            let f = part.fields.iter().find(|f| f.id == field).ok_or(Cannot::Unknown)?;
            let v = Shopify::wanted(f, &as_value(&e.what))?;
            let kind = &r.entry(field).ok_or(Cannot::Unknown)?.kind;
            raw(kind, &v).ok_or(Cannot::Value)?;
            sound(&v)?;
            return Ok(write(shown(&f.value), shown(&v)));
        }
        let Origin::Piece { at, .. } = &e.on else { return Err(Cannot::Unknown) };
        let t = self.the().ok_or(Cannot::Unknown)?;
        let piece = part.pieces.get(at).ok_or(Cannot::Unknown)?;
        if let What::Add { new, .. } = &e.what {
            if pictures(new).any(|p| matches!(p, Picture::New { .. })) && !self.may_upload() {
                return Err(Cannot::Rights);
            }
            theme::place(&t.kinds, r, at)?;
            made::section(&as_there(new)).ok_or(Cannot::Value)?;
            return Ok(write(String::new(), named(new)));
        }
        theme::change(&t.kinds, r, at, &e.what, self.marked.get(item).unwrap_or(&BTreeMap::new()))?;
        let words = || piece.words.as_deref().map(plain).unwrap_or_default();
        Ok(match &e.what {
            What::Words(w) => write(words(), plain(w)),
            What::Link(l) => write(piece.link.clone().unwrap_or_default(), l.clone()),
            What::Picture { picture, .. } => write(piece.picture.as_ref().map(|p| p.address.clone()).unwrap_or_default(), called(picture)),
            What::Style { style, .. } => write(String::new(), style.iter().map(|(k, v)| format!("{k}: {v}")).collect::<Vec<_>>().join("; ")),
            What::Show(f) => write(words(), f.clone().unwrap_or_default()),
            What::Remove => write(piece.name.clone(), String::new()),
            _ => write(piece.name.clone(), piece.name.clone()),
        })
    }
    /// Prepares the changes of one file of the theme: they are added to what waits for it.
    pub(super) fn prepare_theme(&mut self, page: &Page, item: &str, edits: &[&Edit]) -> Result<Option<Change>, Trouble> {
        let live = self.live(item)?;
        let mut now = self.over(&live, self.book.waiting(item));
        let read = page.parts.get(item);
        let same = read.is_some_and(|p| p.version == now.part().version);
        let first = now.clone();
        let mut k = self.book.waiting(item).cloned().unwrap_or_else(|| Kept { item: item.into(), title: now.title.clone(), ..Kept::default() });
        for e in edits {
            // Only what is changed has to be as it was read; where things are is known by all the rest.
            let untouched = |n: &str| same || !n.starts_with('$') && first.entry(n).map(|x| value(&x.kind, &x.raw, &first.about).0) == read.and_then(|p| p.fields.iter().find(|f| f.id == n)).map(|f| f.value.clone());
            let refused = |c: Cannot| Trouble::Refused(code(c).into(), String::new());
            let pairs = if let Some(field) = field_of(&e.on, &e.what) {
                let Some(x) = now.entry(field).cloned() else { return no("version") };
                let v = match &e.what {
                    What::Picture { picture, alt } => Value::Picture(Some(self.picture(picture, alt.as_deref())?)),
                    w => {
                        let f = Field { value: value(&x.kind, &x.raw, &now.about).0, ..x.field.clone() };
                        Shopify::wanted(&f, &as_value(w)).map_err(refused)?
                    }
                };
                let Some(mut new) = raw(&x.kind, &v) else { return no("value") };
                if let (Kind::Handles(of), Value::Items(all)) = (&x.kind, &v) {
                    new = self.addresses(of, all, x.field.most == Some(1), &mut k)?
                }
                if let Value::Picture(Some(p)) = &v {
                    k.about.insert(s(&new), About { address: p.address.clone(), alt: p.alt.clone(), ..About::default() });
                }
                vec![(field.to_string(), new)]
            } else {
                let Origin::Piece { at, .. } = &e.on else { return no("place") };
                if let What::Add { new, side } = &e.what {
                    self.add_made(&now, at, new, *side, &mut k)?
                } else {
                    let what = match &e.what {
                        What::Picture { picture, alt } => {
                            let there = self.picture(picture, alt.as_deref())?;
                            k.about.insert(theme::filed(&there), About { address: there.address.clone(), alt: there.alt.clone(), ..About::default() });
                            // What it says was given with it as it was sent.
                            let said = alt.clone().filter(|_| matches!(picture, Picture::There(_)));
                            What::Picture { picture: Picture::There(match picture { Picture::There(p) => p.clone(), _ => there }), alt: said }
                        }
                        w => w.clone(),
                    };
                    let Some(t) = self.the() else { return no("gone") };
                    let pairs = theme::change(&t.kinds, &now, at, &what, self.marked.get(item).unwrap_or(&BTreeMap::new())).map_err(refused)?;
                    self.beside(page, item, at, &what, &pairs, &mut k);
                    pairs
                }
            };
            if !pairs.iter().all(|p| untouched(&p.0) || now.now(&p.0) != first.now(&p.0)) {
                return no("version");
            }
            for (n, new) in pairs {
                keep(&live, &now, &mut k, &n, new)
            }
            if let Some(Some(t)) = &mut self.theme {
                for (n, text) in files(&k) {
                    t.kinds.learn(n, text)
                }
            }
            now = self.over(&live, Some(&k))
        }
        if k.fields.is_empty() {
            if k.id > 0 {
                self.book.drop(k.id);
                self.book.save()?
            }
            return Ok(None);
        }
        if let Some(t) = self.the() {
            k.aside.insert("theme".into(), t.shelf.name());
        }
        if k.id == 0 {
            k.id = self.book.number()
        }
        self.seen.insert(item.into(), now);
        let c = k.change();
        self.book.put(k);
        self.book.save()?;
        Ok(Some(c))
    }
    /// What has to be known of a change of the theme beside what it writes.
    fn beside(&mut self, page: &Page, item: &str, at: &str, what: &What, pairs: &[(String, Json)], k: &mut Kept) {
        match what {
            What::Words(w) if pairs.iter().any(|p| dynamic(&p.1)) => {
                k.aside.insert(format!("{SHOWN}{at}"), w.clone());
            }
            What::Show(Some(f)) => {
                let of = about(item.trim_start_matches(ITEM)).unwrap_or_default();
                let said = page.parts.iter().filter(|p| kind_of(p.0).eq_ignore_ascii_case(of)).find_map(|p| p.1.fields.iter().find(|x| x.id == *f));
                let said = said.map(|x| if let Value::Rich(h) = &x.value { h.clone() } else { quoted(&shown(&x.value)) }).unwrap_or_default();
                // In the paragraph, or the title, it is put in.
                let raw = pairs.first().map(|p| s(&p.1)).unwrap_or_default();
                let all = raw.split_once("{{").and_then(|(a, b)| Some(format!("{a}{said}{}", b.split_once("}}")?.1)));
                k.aside.insert(format!("{SHOWN}{at}"), all.unwrap_or(said));
            }
            What::Copy => {
                let old = at.split('/').next().unwrap_or_default();
                let Some(key) = pairs.first().and_then(|p| p.0.rsplit('/').next()) else { return };
                let key = key.replace("~1", "/").replace("~0", "~");
                let new = old.rsplit_once('.').map_or(key.clone(), |(up, _)| format!("{up}.{key}"));
                k.aside.insert(format!("{LIKE}{new}"), old.into());
                let all = self.marked.entry(item.into()).or_default();
                copied(all, old, &new)
            }
            _ => {}
        }
    }
    /// A design as a new section, beside the one this element is in.
    fn add_made(&mut self, now: &Read, at: &str, new: &[New], side: Side, k: &mut Kept) -> Result<Vec<(String, Json)>, Trouble> {
        let Some(t) = self.the() else { return no("gone") };
        let (mut keys, i) = theme::place(&t.kinds, now, at).map_err(|c| Trouble::Refused(code(c).into(), String::new()))?;
        let mut new = new.to_vec();
        self.sent(&mut new, k)?;
        let Some(m) = made::section(&new) else { return no("value") };
        let id: String = super::platform::once().chars().rev().take(10).collect();
        let (file, key) = (format!("kalka-{id}"), format!("kalka_{id}"));
        k.aside.insert(format!("{FILE}sections/{file}.liquid"), m.liquid);
        keys.insert(i + (side == Side::After) as usize, key.clone());
        Ok(vec![(format!("$/sections/{key}"), json!({ "type": file, "settings": m.settings })), ("$/order".into(), json!(keys))])
    }
    /// Puts the pictures of a design in the library of the shop.
    fn sent(&mut self, new: &mut [New], k: &mut Kept) -> Result<(), Trouble> {
        for n in new {
            match n {
                New::Box { inner, .. } => self.sent(inner, k)?,
                New::Picture { picture, alt, .. } => {
                    let there = self.picture(picture, Some(alt))?;
                    k.about.insert(theme::filed(&there), About { address: there.address.clone(), alt: alt.clone(), ..About::default() });
                    *picture = Picture::There(there)
                }
                _ => {}
            }
        }
        Ok(())
    }
    /// Contents as a theme names them.
    fn addresses(&mut self, of: &str, all: &[(String, String)], one: bool, k: &mut Kept) -> Result<Json, Trouble> {
        let ids: Vec<&String> = all.iter().map(|a| &a.0).filter(|i| !kind_of(i).is_empty()).collect();
        let v = if ids.is_empty() { Json::Null } else { self.door.ask("query($ids:[ID!]!){nodes(ids:$ids){id ...on Product{handle} ...on Collection{handle} ...on Page{handle}}}", json!({ "ids": ids }))? };
        let mut out = vec![];
        for (id, title) in all {
            let handle = if kind_of(id).is_empty() { id.clone() } else { v["nodes"].as_array().into_iter().flatten().find(|n| n["id"] == id.as_str()).map(|n| s(&n["handle"])).unwrap_or_default() };
            if handle.is_empty() {
                return no("gone");
            }
            k.about.insert(format!("{of}/{handle}"), About { title: title.clone(), address: id.clone(), ..About::default() });
            out.push(handle)
        }
        Ok(if one { json!(out.first().cloned().unwrap_or_default()) } else { json!(out) })
    }

    /// Writes a file of the theme with these values, on the way there and on the way back.
    pub(super) fn write_theme(&mut self, r: &Read, to: &BTreeMap<String, Json>, aside: &mut BTreeMap<String, String>) -> Result<(), Trouble> {
        let name = r.id.trim_start_matches(ITEM);
        let Some(Some(t)) = &self.theme else { return no("rights") };
        // Another theme is on the site since.
        if aside.get("theme").is_some_and(|n| *n != t.shelf.name()) {
            return no("conflict");
        }
        // A theme takes a file whole: what someone wrote since the look at it would go.
        let Some(text) = t.shelf.file(&mut self.door, name)? else { return no("gone") };
        let Some(mut f) = File::read(&text) else { return Err(Trouble::Refused("file".into(), name.into())) };
        let open = |tree: &Json| if name == DATA { theme::settled(tree) } else { tree.clone() };
        if open(&f.tree) != r.tree {
            return no("conflict");
        }
        f.tree = written(r, to);
        let mut new = f.text();
        // Back to the very file there was, when nothing else changed.
        match aside.get("text") {
            Some(old) if File::read(old).is_some_and(|o| open(&o.tree) == f.tree) => new = old.clone(),
            Some(_) => {}
            None => {
                aside.insert("text".into(), text.clone());
            }
        }
        let made: Vec<(String, String)> = aside.iter().filter_map(|(n, x)| Some((n.strip_prefix(FILE)?.to_string(), x.clone()))).collect();
        let used = |file: &str| new.contains(&format!("\"{}\"", file.trim_start_matches("sections/").trim_end_matches(".liquid")));
        // The code of a section comes before what names it, and goes after.
        for (n, x) in made.iter().filter(|m| used(&m.0)) {
            if t.shelf.file(&mut self.door, n)?.as_ref() != Some(x) {
                t.shelf.write(&mut self.door, n, x)?
            }
        }
        if new != text {
            t.shelf.write(&mut self.door, name, &new)?
        }
        for (n, _) in made.iter().filter(|m| !used(&m.0)) {
            t.shelf.delete(&mut self.door, n)?
        }
        Ok(())
    }

    /// The page of a content, or of a template of the theme.
    pub(super) fn open_page(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.themed()?;
        let site = self.rules.address.trim_end_matches('/').to_string();
        let (own, address, file) = match item {
            None => (None, format!("{site}/"), "templates/index.json".to_string()),
            Some(id) if id.starts_with(ITEM) => {
                let file = id.trim_start_matches(ITEM).to_string();
                if !self.the().is_some_and(|t| t.files.contains(&file)) {
                    return no("gone");
                }
                self.sample(&file)?
            }
            Some(id) => {
                let r = self.whole(id)?;
                let k = match kind_of(parted(id).0) {
                    "Product" | "ProductVariant" => "product",
                    "Collection" => "collection",
                    "Page" => "page",
                    "Article" => "article",
                    _ => "",
                };
                let of = |suffix: &str| format!("templates/{k}{}{suffix}.json", if suffix.is_empty() { "" } else { "." });
                let file = if self.the().is_some_and(|t| t.files.contains(&of(&r.suffix))) { of(&r.suffix) } else { of("") };
                let address = r.address.clone();
                (Some(r), address, file)
            }
        };
        let mut page = Page { address: address.clone(), read: address.clone(), ..Page::default() };
        if let Some(r) = &own {
            page.parts.insert(r.id.clone(), self.part(r));
        }
        if let Some(at) = &self.drawn_at {
            page.read = page.read.replacen(&site, at, 1)
        }
        // A translated page shows the words of its language: those of the theme are written in the first one.
        let foreign = own.as_ref().is_some_and(|r| parted(&r.id).1.is_some());
        let mut lives = vec![];
        if let Some(t) = self.the().filter(|_| !foreign) {
            let names: Vec<String> = t.files.iter().filter(|f| **f == file || *f == DATA || f.starts_with("sections/")).cloned().collect();
            if !names.contains(&file) && file != "templates/.json" {
                page.closed.push(format!("{ITEM}{file}"))
            }
            for n in names {
                lives.push(self.live_theme(&format!("{ITEM}{n}"))?)
            }
        }
        let html = if page.read.is_empty() { None } else { self.drawing(&page.read)? };
        let mut files: BTreeSet<String> = [format!("{ITEM}{file}"), format!("{ITEM}{DATA}")].into();
        if let Some(html) = html {
            let tree = Tree::read(&html);
            let handle = own.as_ref().filter(|r| r.list == "product").and_then(|r| r.entry("handle")).map(|e| s(&e.raw));
            let shown: Vec<String> = tree.products().into_iter().filter(|h| Some(h) != handle.as_ref()).take(CARDS).collect();
            let cards = if self.rules.may("read_products") || self.rules.may("write_products") { self.cards(&shown)? } else { BTreeMap::new() };
            // What one sees there is what is live, not what waits.
            let base = own.as_ref().map(|r| self.live(&r.id)).transpose()?;
            let spots = |r: &Read| self.the().map(|t| spots(&t.kinds, r.id.trim_start_matches(ITEM), &r.tree)).unwrap_or_default();
            let known = Known { files: lives.iter().map(|r| (r, spots(r))).collect(), own: base.as_ref(), cards };
            let mut found = find(&tree, &known);
            let wait = self.waits(&lives, base.as_ref(), &known.cards, &mut found);
            page.html = Some(drawn(&tree, &found, &wait));
            files.append(&mut found.files);
            for r in &lives {
                self.marked.remove(&r.id);
            }
            self.marked.append(&mut found.seen)
        }
        for live in lives.iter().filter(|l| files.contains(&l.id)) {
            let r = self.over(live, self.book.waiting(&live.id));
            page.parts.insert(r.id.clone(), self.part(&r));
            self.seen.insert(r.id.clone(), r);
        }
        Ok(page)
    }
    /// A page this file of the theme draws, and the content it is then about.
    fn sample(&mut self, file: &str) -> Result<(Option<Read>, String, String), Trouble> {
        let site = self.rules.address.trim_end_matches('/').to_string();
        let name = file.strip_prefix("templates/").unwrap_or_default().trim_end_matches(".json");
        let (kind, suffix) = name.split_once('.').unwrap_or((name, ""));
        let at = |a: &str| Ok((None, format!("{site}{a}"), file.to_string()));
        let q = match kind {
            "product" => "{all:products(first:1,query:\"status:active published_status:published\"){nodes{id}}}",
            "collection" => "{all:collections(first:1){nodes{id}}}",
            "page" => "{all:pages(first:1,query:\"published_status:published\"){nodes{id}}}",
            "article" => "{all:articles(first:1,query:\"published_status:published\"){nodes{id}}}",
            "blog" => "{all:blogs(first:1){nodes{id handle}}}",
            "cart" => return at("/cart"),
            "search" => return at("/search"),
            "404" => return at("/404"),
            "list-collections" => return at("/collections"),
            _ if !file.starts_with("templates/") || kind == "index" => return Ok((None, format!("{site}/"), if file.starts_with("templates/") { file.into() } else { "templates/index.json".into() })),
            // One gets there with an account, or a gift card: it has no page to show.
            _ => return Ok((None, String::new(), file.into())),
        };
        let v = match self.door.ask(q, json!({})) {
            Err(Trouble::Refused(c, _)) if c == "rights" => Json::Null,
            v => v?,
        };
        let one = &v["all"]["nodes"][0];
        if one.is_null() {
            return Ok((None, String::new(), file.into()));
        }
        if kind == "blog" {
            return at(&format!("/blogs/{}", s(&one["handle"])));
        }
        let r = self.whole(&s(&one["id"]))?;
        let view = if suffix.is_empty() { String::new() } else { format!("{}view={suffix}", if r.address.contains('?') { '&' } else { '?' }) };
        let address = if r.address.is_empty() { String::new() } else { format!("{}{view}", r.address) };
        Ok((Some(r), address, file.into()))
    }
    /// A page as its site draws it; nothing when it has none to show.
    fn drawing(&mut self, address: &str) -> Result<Option<String>, Trouble> {
        let a = match self.door.net().send(Ask::get(address)) {
            Ok(a) => a,
            Err(Error::Stopped) => return Err(Error::Stopped.into()),
            Err(_) => return Ok(None),
        };
        // A shop that is not open yet asks everyone for a password.
        if a.address().split(['?', '#']).next().is_some_and(|p| p.trim_end_matches('/').ends_with("/password")) {
            return no("password");
        }
        let html = a.header("content-type").contains("html");
        if !(200..300).contains(&a.status()) || !html {
            return Ok(None);
        }
        Ok(Some(String::from_utf8_lossy(&a.bytes(crate::PAGE)?).into_owned()))
    }
    fn cards(&mut self, handles: &[String]) -> Result<BTreeMap<String, Card>, Trouble> {
        let all: Vec<&str> = handles.iter().map(String::as_str).collect();
        let found = self.handles("product", &all, "id title priceRangeV2{minVariantPrice{amount currencyCode}} featuredMedia{preview{image{url}}}")?;
        let one = |(h, v): (String, Json)| {
            let least = &v["priceRangeV2"]["minVariantPrice"];
            (h, Card { id: s(&v["id"]), title: s(&v["title"]), price: Money::read(&s(&least["amount"]), &s(&least["currencyCode"])), picture: s(&v["featuredMedia"]["preview"]["image"]["url"]) })
        };
        Ok(found.into_iter().map(one).collect())
    }

    /// What waits for the files and the contents of a page.
    fn waits(&self, lives: &[Read], own: Option<&Read>, cards: &BTreeMap<String, Card>, found: &mut Found) -> Wait {
        let mut w = Wait::default();
        for id in own.map(|r| &r.id).into_iter().chain(cards.values().map(|c| &c.id)) {
            if let Some(k) = self.book.waiting(id) {
                contents(k, &self.rules.currency, &mut w)
            }
        }
        let Some(t) = self.the() else { return w };
        for live in lives {
            let Some(k) = self.book.waiting(&live.id) else { continue };
            let new = self.over(live, Some(k));
            let file = live.id.trim_start_matches(ITEM);
            let (was, is) = (spots(&t.kinds, file, &live.tree), spots(&t.kinds, file, &new.tree));
            // What a new one was copied from, on the live page.
            let source = |at: &str| {
                let mut at = at.to_string();
                for _ in 0..50 {
                    if was.iter().any(|s| s.at == at) {
                        return Some(at);
                    }
                    at = k.aside.iter().find_map(|(n, old)| Some(format!("{old}{}", at.strip_prefix(n.strip_prefix(LIKE)?).filter(|r| r.is_empty() || r.starts_with('.'))?)))?
                }
                None
            };
            if let Some(all) = found.seen.get_mut(&live.id) {
                for (n, old) in k.aside.iter().filter_map(|(n, old)| Some((n.strip_prefix(LIKE)?, old))) {
                    copied(all, &source(old).unwrap_or(old.clone()), n)
                }
            }
            for e in &new.entries {
                let Some((at, key)) = e.field.id.split_once('/') else { continue };
                let old = source(at).and_then(|a| live.entry(&format!("{a}/{key}")));
                if old.is_none_or(|o| o.raw == e.raw) {
                    continue;
                }
                let name = format!("{}@{}", live.id, e.field.id);
                match e.kind {
                    Kind::Text | Kind::Html if dynamic(&e.raw) => {
                        if let Some(t) = k.aside.get(&format!("{SHOWN}{}", e.field.id)) {
                            w.words.insert(name, t.clone());
                        }
                    }
                    Kind::Text => drop(w.words.insert(name, quoted(&s(&e.raw)))),
                    Kind::Html => drop(w.words.insert(name, s(&e.raw))),
                    Kind::File => drop(w.pictures.insert(name, new.about.get(&s(&e.raw)).map(|a| a.address.clone()).unwrap_or_default())),
                    Kind::Link => {
                        for (at, _) in found.seen.get(&live.id).into_iter().flatten().filter(|x| x.1.link.as_ref() == Some(&e.field.id)) {
                            w.links.insert(format!("{}@{at}", live.id), s(&e.raw));
                        }
                    }
                    _ => {}
                }
            }
            let up = |s: &Spot| s.at.rsplit_once('.').map_or(String::new(), |u| u.0.to_string());
            let inside = |all: &[Spot], of: &str| all.iter().filter(|s| !s.off && !s.at.is_empty() && s.kind != "colors" && up(s) == of).map(|s| s.at.rsplit('.').next().unwrap_or_default().to_string()).collect::<Vec<_>>();
            let groups: BTreeSet<String> = was.iter().chain(&is).filter(|s| s.kind != "colors").map(&up).collect();
            for g in groups {
                let Some(from) = (if g.is_empty() { Some(String::new()) } else { source(&g) }) else { continue };
                let (old, now) = (inside(&was, &from), inside(&is, &g));
                if old == now {
                    continue;
                }
                let dot = if g.is_empty() { "" } else { "." };
                let like = |key: String| {
                    let at = format!("{g}{dot}{key}");
                    if old.contains(&key) {
                        return Some((key.clone(), Like::One(key)));
                    }
                    match source(&at) {
                        Some(o) => Some((key, Like::One(o.rsplit('.').next()?.into()))),
                        None => {
                            let (html, mut seen) = self.fresh(&new, &is, k, &at)?;
                            found.seen.entry(live.id.clone()).or_default().append(&mut seen);
                            Some((key, Like::New(html)))
                        }
                    }
                };
                w.order.insert(format!("{}@{g}", live.id), now.into_iter().filter_map(like).collect());
            }
            for s in is.iter().filter(|s| !s.at.is_empty() && !s.at.contains('.')) {
                let css = new.tree.pointer(&format!("{}/custom_css", s.here));
                if css != live.tree.pointer(&format!("{}/custom_css", s.here))
                    && let Some(css) = css
                {
                    w.css.insert((live.id.clone(), s.at.clone()), css.clone());
                }
            }
        }
        w
    }
    /// A section that is not on the site yet, drawn here with the origin of its elements.
    fn fresh(&self, new: &Read, all: &[Spot], k: &Kept, at: &str) -> Option<(String, BTreeMap<String, Seen>)> {
        let spot = all.iter().find(|s| s.at == at)?;
        let liquid = k.aside.get(&format!("{FILE}sections/{}.liquid", spot.kind))?;
        let file = new.id.trim_start_matches(ITEM);
        let (id, class) = match file.strip_prefix("sections/") {
            Some(g) => (format!("sections--0__{at}"), format!("shopify-section shopify-section-group-{}", g.trim_end_matches(".json"))),
            None => (format!("template--0__{at}"), "shopify-section".into()),
        };
        let html = made::drawn(liquid, &id, new.tree.pointer(&spot.settings).unwrap_or(&Json::Null), &self.rules.address).replacen("class=\"shopify-section\"", &format!("class=\"{class}\""), 1);
        let tree = Tree::read(&html);
        let mut found = find(&tree, &Known { files: vec![(new, all.to_vec())], ..Known::default() });
        let mut w = Wait::default();
        for e in new.entries.iter().filter(|e| e.kind == Kind::File && e.field.id.starts_with(&format!("{at}/"))) {
            if let Some(a) = new.about.get(&s(&e.raw)) {
                w.pictures.insert(format!("{}@{}", new.id, e.field.id), a.address.clone());
            }
        }
        Some((drawn(&tree, &found, &w), found.seen.remove(&new.id).unwrap_or_default()))
    }
}
/// The files changes that wait, or that are on the site, made in the theme.
fn learn(t: &mut Theme, book: &Book) {
    for (n, x) in book.kept.iter().flat_map(files) {
        t.kinds.learn(n, x)
    }
}
fn files(k: &Kept) -> impl Iterator<Item = (&str, &str)> {
    k.aside.iter().filter_map(|(n, x)| Some((n.strip_prefix(FILE)?, x.as_str())))
}
/// The setting an edit gives a value to, when it does only that.
fn field_of<'a>(on: &'a Origin, what: &'a What) -> Option<&'a str> {
    match (on, what) {
        (_, What::Color { id, .. }) => Some(id),
        (Origin::Field { field, .. }, _) => Some(field),
        (Origin::Piece { at, .. }, What::Value(_)) => Some(at),
        _ => None,
    }
}
fn as_value(w: &What) -> What {
    match w {
        What::Color { value, .. } => What::Value(Value::Color(value.clone())),
        w => w.clone(),
    }
}
/// Code in a setting would be written as the owner's own.
fn sound(v: &Value) -> Result<(), Cannot> {
    match v {
        Value::Text(t) | Value::Rich(t) | Value::Link(t) | Value::Color(t) if t.contains("{{") || t.contains("{%") => Err(Cannot::Value),
        _ => Ok(()),
    }
}
/// Adds what one edit writes to what waits: `n` is a setting, or a place in the file.
fn keep(live: &Read, now: &Read, k: &mut Kept, n: &str, new: Json) {
    let place = |n: &str| match n.strip_prefix('$') {
        Some(at) => Some(at.to_string()),
        None => now.entry(n).and_then(|e| if let Place::Set(at) = &e.place { Some(at.clone()) } else { None }),
    };
    let Some(at) = place(n) else { return };
    // In something that is written whole already, a copy or a new section: there it goes.
    if let Some((base, p)) = k.fields.iter_mut().find_map(|(f, p)| Some((f.strip_prefix('$')?.to_string(), p)).filter(|(b, p)| p.new.is_object() && at.strip_prefix(b.as_str()).is_some_and(|r| r.starts_with('/')))) {
        put(&mut p.new, &at[base.len()..], &new);
        return;
    }
    // What is written whole takes the place of all that was said of what is in it.
    if n.starts_with('$') {
        k.fields.retain(|f, _| place(f).is_none_or(|p| p.strip_prefix(at.as_str()).is_none_or(|r| !r.starts_with('/'))))
    }
    let was = k.fields.get(n).map_or_else(|| live.now(n).map(|x| x.1).unwrap_or_default(), |p| p.was.clone());
    if was == new {
        k.fields.remove(n);
    } else {
        k.fields.insert(n.into(), Pair { was, new });
    }
}
/// What is known of a section or a block is known of its copy.
fn copied(all: &mut BTreeMap<String, Seen>, old: &str, new: &str) {
    let of = |n: &str| n.strip_prefix(old).filter(|r| r.is_empty() || r.starts_with(['.', '/'])).map(|r| format!("{new}{r}"));
    let more: Vec<(String, Seen)> = all.iter().filter_map(|(n, s)| Some((of(n)?, Seen { link: s.link.as_ref().map(|l| of(l).unwrap_or(l.clone())), ..s.clone() }))).collect();
    all.extend(more)
}
/// What waits for a content, where the page shows it.
fn contents(k: &Kept, currency: &str, w: &mut Wait) {
    for (n, p) in &k.fields {
        let name = format!("{}#{n}", k.item);
        match n.as_str() {
            "title" => drop(w.words.insert(name, quoted(&s(&p.new)))),
            "body" | "summary" => drop(w.words.insert(name, s(&p.new))),
            "price" | "before" => match Money::read(&s(&p.new), currency) {
                Some(m) => drop(w.prices.insert(name, m)),
                None => drop(w.words.insert(name, String::new())),
            },
            "picture" if p.new.is_object() => drop(w.pictures.insert(name, s(&p.new["url"]))),
            "pictures" => {
                let address = |i: &Json| k.about.get(&s(i)).map(|a| a.address.clone());
                for (was, new) in p.was.as_array().into_iter().flatten().zip(p.new.as_array().into_iter().flatten()) {
                    if let (Some(was), Some(new)) = (address(was), address(new)) {
                        w.pictures.insert(format!("{name}|{}", was.split('?').next().unwrap_or_default().rsplit('/').next().unwrap_or_default()), new);
                    }
                }
            }
            _ => {}
        }
    }
}
fn pictures(new: &[New]) -> Box<dyn Iterator<Item = &Picture> + '_> {
    Box::new(new.iter().flat_map(|n| match n {
        New::Box { inner, .. } => pictures(inner),
        New::Picture { picture, .. } => Box::new(std::iter::once(picture)),
        _ => Box::new(std::iter::empty()),
    }))
}
/// The same design as if its pictures were sent, to see whether the rest can be.
fn as_there(new: &[New]) -> Vec<New> {
    let one = |n: &New| match n {
        New::Box { name, link, style, inner } => New::Box { name: name.clone(), link: link.clone(), style: style.clone(), inner: as_there(inner) },
        New::Picture { alt, style, .. } => New::Picture { picture: Picture::There(There::default()), alt: alt.clone(), style: style.clone() },
        n => n.clone(),
    };
    new.iter().map(one).collect()
}
/// The first words of a design, to call it by.
fn named(new: &[New]) -> String {
    new.iter()
        .find_map(|n| match n {
            New::Box { name, inner, .. } => Some(name.clone()).filter(|n| !n.is_empty()).or_else(|| Some(named(inner))),
            New::Words { html, .. } | New::Button { html, .. } => Some(plain(html)),
            New::Picture { alt, .. } => Some(alt.clone()),
            New::Drawing { .. } => None,
        })
        .unwrap_or_default()
}
