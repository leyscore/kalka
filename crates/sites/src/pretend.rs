// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site that is nowhere: two pages that share a header, and a product. It answers as a real one does,
//! refusals included, for the screens and for the trials.
use crate::{Money, Trouble};
use crate::model::*;
use std::collections::BTreeMap;

struct Kept {
    change: Change,
    /// The item as it was, if it was, and as it becomes.
    was: Option<Part>,
    new: Part,
}
pub struct Pretend {
    pub may: May,
    /// What visitors see. A trial changes it to be someone else at work.
    pub live: BTreeMap<String, Part>,
    kept: Vec<Kept>,
    count: usize,
}
impl Default for Pretend {
    fn default() -> Pretend {
        let words = |kind: &str, w: &str| Piece { kind: kind.into(), words: Some(w.into()), ..Piece::default() };
        let part = |title: &str, touches, pieces: Vec<Piece>, fields| Part { title: title.into(), touches, pieces: pieces.into_iter().enumerate().map(|(i, p)| (i.to_string(), p)).collect(), fields, ..Part::default() };
        let field = |id: &str, value| Field { id: id.into(), name: id.into(), value, ..Field::default() };
        let button = Piece { link: Some("/buy".into()), ..words("button", "Buy") };
        let photo = Piece { kind: "picture".into(), picture: Some(There { id: "7".into(), address: "https://shoes.example/shoe.png".into(), alt: "A shoe".into() }), ..Piece::default() };
        let product = vec![field("title", Value::Text("Runner".into())), field("price", Value::Price("80".into(), "EUR".into()))];
        let size = Variant { id: "runner-42".into(), options: vec![("Size".into(), "42".into())], price: Money::read("85", "EUR"), stock: Some(3), inherits: vec!["picture".into()], ..Variant::default() };
        Pretend {
            may: May { write: true, publish: true, upload: true, restyle: true },
            live: [
                ("header", part("Header", None, vec![words("title", "Shoes"), Piece { stays: true, kept: true, ..words("text", "Free returns") }], vec![])),
                ("home", part("Home", Some(1), vec![words("title", "Made to last"), words("text", "Every pair is sewn by hand."), photo, button], vec![field("title", Value::Text("Home".into()))])),
                ("about", part("About", Some(1), vec![words("text", "Since 1998.")], vec![field("title", Value::Text("About".into()))])),
                ("runner", Part { options: vec![Options { name: "Size".into(), values: vec!["41".into(), "42".into()] }], variants: vec![size], ..part("Runner", Some(1), vec![], product) }),
                ("runner-42", part("Runner, 42", Some(1), vec![], vec![field("price", Value::Price("85".into(), "EUR".into())), field("stock", Value::Number(Some(3.0)))])),
            ]
            .map(|(id, p)| (id.to_string(), p))
            .into(),
            kept: vec![],
            count: 0,
        }
    }
}

fn version(p: &Part) -> String {
    let all = format!("{:?}{:?}", p.pieces, p.fields);
    format!("{:x}", all.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3)))
}
fn no<T>(why: &str) -> Result<T, Trouble> {
    Err(Trouble::Refused(why.into(), String::new()))
}
impl Pretend {
    fn now(&self, id: &str) -> Option<Part> {
        let p = self.kept.iter().find(|k| k.change.item == id && !k.change.live).map(|k| &k.new).or_else(|| self.live.get(id))?;
        Some(Part { version: version(p), ..p.clone() })
    }
    fn put(&mut self, id: &str, live: bool, over: bool) -> Result<Change, Trouble> {
        if !self.may.publish {
            return no("rights");
        }
        let Some(k) = self.kept.iter_mut().find(|k| k.change.id == id && k.change.live != live) else { return no("state") };
        let new = Some(k.new.clone());
        let (from, to) = if live { (&k.was, new) } else { (&new, k.was.clone()) };
        let at = self.live.get(&k.change.item);
        if at.is_none() && from.is_some() {
            return no("gone");
        }
        if !over && at.map(version) != from.as_ref().map(version) {
            return no("conflict");
        }
        match to {
            Some(p) => drop(self.live.insert(k.change.item.clone(), p)),
            None => drop(self.live.remove(&k.change.item)),
        }
        k.change.live = live;
        let done = k.change.clone();
        if !live {
            self.kept.retain(|k| k.change.id != id)
        }
        Ok(done)
    }
}
impl Pretend {
    fn keep(&mut self, item: &str, new: Part) -> Result<Change, Trouble> {
        if !self.may.write {
            return no("rights");
        }
        self.count += 1;
        let change = Change { id: self.count.to_string(), item: item.into(), title: new.title.clone(), person: "Sam".into(), live: false };
        self.kept.push(Kept { change: change.clone(), was: None, new });
        Ok(change)
    }
}
impl Platform for Pretend {
    fn site(&mut self) -> Result<Site, Trouble> {
        let list = |id: &str, name: &str, count| List { id: id.into(), name: name.into(), count, grows: id == "page" };
        let color = |id: &str, name: &str, value: &str| Token { id: id.into(), name: name.into(), value: value.into(), used: format!("var(--{id})") };
        Ok(Site {
            tool: "pretend".into(),
            name: "Shoes".into(),
            address: "https://shoes.example/".into(),
            person: "Sam".into(),
            may: self.may,
            lists: vec![list("page", "Pages", 2), list("product", "Products", 1)],
            colors: vec![color("accent", "Accent", "#1a5fff"), color("ink", "Ink", "#16181d")],
            fonts: vec![], makers: vec![], components: vec![],
        })
    }
    fn list(&mut self, list: &str, search: &str, _: usize) -> Result<Briefs, Trouble> {
        let mut all: Vec<&str> = match list {
            "page" => vec!["home", "about"],
            "product" => vec!["runner"],
            _ => return no("type"),
        };
        if list == "page" {
            all.extend(self.kept.iter().map(|k| k.change.item.as_str()).filter(|i| i.starts_with("new-")))
        }
        let one = |id: &&str| {
            let p = self.now(id)?;
            let waiting = self.kept.iter().any(|k| k.change.item == *id && !k.change.live);
            p.title.to_lowercase().contains(&search.to_lowercase()).then(|| Brief { id: id.to_string(), title: p.title, address: format!("https://shoes.example/{id}"), draft: !self.live.contains_key(*id), waiting, ..Brief::default() })
        };
        Ok(Briefs { items: all.iter().filter_map(one).collect(), pages: 1 })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        let Some(p) = self.now(id) else { return no("gone") };
        Ok(Item { id: id.into(), list: if id == "runner" { "product" } else { "page" }.into(), title: p.title, address: format!("https://shoes.example/{id}"), version: p.version, fields: p.fields, options: p.options, variants: p.variants, ..Item::default() })
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        let id = item.unwrap_or("home");
        let parts: BTreeMap<_, _> = ["header", id].iter().filter_map(|i| Some((i.to_string(), self.now(i)?))).collect();
        if !parts.contains_key(id) {
            return no("gone");
        }
        Ok(Page { address: format!("https://shoes.example/{id}"), read: format!("https://shoes.example/{id}?preview"), parts, ..Page::default() })
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        let Some(p) = self.now(item) else { return no("gone") };
        page.parts.insert(item.into(), p);
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        if list != "page" {
            return no("type");
        }
        let fields = vec![Field { id: "title".into(), name: "title".into(), value: Value::Text(title.into()), ..Field::default() }];
        self.keep(&format!("new-{}", self.count + 1), Part { title: title.into(), touches: Some(1), fields, ..Part::default() })
    }
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble> {
        let Some(p) = self.now(item) else { return no("gone") };
        let Some(like) = p.variants.first() else { return no("type") };
        let good = p.options.len() == options.len() && p.options.iter().all(|o| options.iter().any(|(k, v)| *k == o.name && !v.is_empty()));
        if !good || p.variants.iter().any(|v| v.options == options) {
            return no("value");
        }
        let price = self.now(&like.id).and_then(|l| l.fields.into_iter().find(|f| f.id == "price"));
        let said: Vec<&str> = options.iter().map(|o| o.1.as_str()).collect();
        self.keep(&format!("{item}-{}", said.join("-")), Part { title: format!("{}, {}", p.title, said.join(", ")), touches: Some(1), fields: price.into_iter().collect(), ..Part::default() })
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        let one = |e: &Edit| -> Planned {
            if !self.may.write {
                return Err(Cannot::Rights);
            }
            let item = e.on.item().ok_or(Cannot::Unknown)?;
            let p = page.parts.get(item).ok_or(Cannot::Unknown)?;
            let (before, after) = match (&e.on, &e.what) {
                (Origin::Field { field, .. }, What::Value(v)) => {
                    let f = p.fields.iter().find(|f| f.id == *field).ok_or(Cannot::Kind)?;
                    if f.fixed {
                        return Err(Cannot::Given);
                    }
                    let old = &f.value;
                    if std::mem::discriminant(old) != std::mem::discriminant(v) {
                        return Err(Cannot::Value);
                    }
                    (shown(old), shown(v))
                }
                (Origin::Piece { at, .. }, what) => {
                    let one = p.pieces.get(at).ok_or(Cannot::Unknown)?;
                    match what {
                        What::Words(w) => (one.words.clone().ok_or(Cannot::Kind)?, w.clone()),
                        What::Link(l) => (one.link.clone().ok_or(Cannot::Kind)?, l.clone()),
                        What::Remove if one.kept => return Err(Cannot::Locked),
                        What::Remove => (one.words.clone().unwrap_or_default(), String::new()),
                        _ => return Err(Cannot::Kind),
                    }
                }
                _ => return Err(Cannot::Kind),
            };
            Ok(Write { item: item.into(), title: p.title.clone(), before, after, version: p.version.clone(), touches: p.touches })
        };
        edits.iter().map(one).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        let mut by: BTreeMap<String, Vec<&Edit>> = BTreeMap::new();
        for (e, w) in edits.iter().zip(self.plan(page, edits)) {
            match w {
                Ok(w) => by.entry(w.item).or_default().push(e),
                Err(_) => return no("place"),
            }
        }
        let mut out = vec![];
        for (item, all) in by {
            let read = &page.parts[&item];
            let Some(mut new) = self.now(&item) else { return no("gone") };
            let title = new.title.clone();
            if new.version != read.version {
                out.push(Sent { item, title, done: no("version"), left: vec![] });
                continue;
            }
            for e in all {
                match (&e.on, &e.what) {
                    (Origin::Piece { at, .. }, What::Remove) => drop(new.pieces.remove(at)),
                    (Origin::Piece { at, .. }, what) => {
                        if let Some(p) = new.pieces.get_mut(at) {
                            match what {
                                What::Words(w) => p.words = Some(w.clone()),
                                What::Link(l) => p.link = Some(l.clone()),
                                _ => {}
                            }
                        }
                    }
                    (Origin::Field { field, .. }, What::Value(v)) => new.fields.iter_mut().filter(|f| f.id == *field).for_each(|f| f.value = v.clone()),
                    _ => {}
                }
            }
            let was = self.live.get(&item).cloned();
            let old = self.kept.iter().position(|k| k.change.item == item && !k.change.live).map(|i| self.kept.remove(i));
            if was.as_ref().is_some_and(|w| version(w) == version(&new)) {
                out.push(Sent { item, title, done: Ok(None), left: vec![] });
                continue;
            }
            self.count += 1;
            let change = old.map_or_else(|| Change { id: self.count.to_string(), item: item.clone(), title: title.clone(), person: "Sam".into(), live: false }, |k| k.change);
            new.version = String::new();
            self.kept.push(Kept { change: change.clone(), was, new });
            out.push(Sent { item, title, done: Ok(Some(change)), left: vec![] })
        }
        Ok(out)
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        Ok(self.kept.iter().filter(|k| k.change.live == live).map(|k| k.change.clone()).collect())
    }
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.put(change, true, over)
    }
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.put(change, false, over)
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.kept.retain(|k| k.change.id != change || k.change.live);
        Ok(())
    }
    fn upload(&mut self, name: &str, _: &[u8], alt: &str) -> Result<There, Trouble> {
        Ok(There { id: "8".into(), address: format!("https://shoes.example/{name}"), alt: alt.into() })
    }
}
