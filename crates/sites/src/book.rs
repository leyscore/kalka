// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is prepared for a site whose tool has no place to keep a change out of the sight of visitors: a file on this
//! computer, with each value as it was and as it becomes, in the words of the tool, so that undoing gives back the
//! very same.
use crate::Trouble;
use crate::model::Change;
use serde_json::{Map, Value as Json, json};
use std::collections::BTreeMap;
use std::io::Write;
use std::path::PathBuf;

/// How many published changes are remembered, to undo them.
const REMEMBERED: usize = 200;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pair {
    pub was: Json,
    pub new: Json,
}
/// What another content or a picture is called, to show it without asking again.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct About {
    pub title: String,
    pub address: String,
    pub alt: String,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Kept {
    pub id: u64,
    pub item: String,
    pub title: String,
    pub live: bool,
    pub fields: BTreeMap<String, Pair>,
    pub about: BTreeMap<String, About>,
    /// It was created as a draft for this change: the state it was left in.
    pub made: String,
    /// It is a variant to add to this product, with these values.
    pub of: String,
    pub options: Vec<(String, String)>,
    /// What publishing took away beside the fields, to put it back: tool's own words.
    pub aside: BTreeMap<String, String>,
}
impl Kept {
    pub fn change(&self) -> Change {
        Change { id: self.id.to_string(), item: self.item.clone(), title: self.title.clone(), person: String::new(), live: self.live }
    }
}

pub struct Book {
    path: Option<PathBuf>,
    next: u64,
    pub kept: Vec<Kept>,
}
impl Book {
    /// Kept in this file, one for each site; in memory only without one.
    pub fn at(path: Option<PathBuf>) -> Book {
        Book { path, next: 1, kept: vec![] }
    }
    /// As the file has it now: another window can have written it. A file that is not understood stops everything,
    /// rather than be replaced by an empty one.
    pub fn load(&mut self) -> Result<(), Trouble> {
        let Some(path) = &self.path else { return Ok(()) };
        let bytes = match kalka_here::fs::read(path) {
            Ok(b) => b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(broken(&e.to_string())),
        };
        let v: Json = serde_json::from_slice(&bytes).map_err(|e| broken(&e.to_string()))?;
        if v["version"] != 1 {
            return Err(broken("version"));
        }
        self.next = v["next"].as_u64().unwrap_or(1);
        self.kept = v["kept"].as_array().into_iter().flatten().map(read).collect();
        Ok(())
    }
    pub fn save(&mut self) -> Result<(), Trouble> {
        // The oldest published ones go first; what waits never does.
        let mut many = self.kept.iter().filter(|k| k.live).count().saturating_sub(REMEMBERED);
        self.kept.retain(|k| {
            let goes = k.live && many > 0;
            many -= goes as usize;
            !goes
        });
        let Some(path) = &self.path else { return Ok(()) };
        let v = json!({ "version": 1, "next": self.next, "kept": self.kept.iter().map(written).collect::<Vec<_>>() });
        let part = path.with_extension("part");
        let done = path.parent().map_or(Ok(()), kalka_here::fs::create_dir_all).and_then(|()| kalka_here::fs::File::create(&part)).and_then(|mut f| f.write_all(v.to_string().as_bytes()).and_then(|()| f.sync_all())).and_then(|()| kalka_here::fs::rename(&part, path));
        done.map_err(|e| broken(&e.to_string()))
    }
    pub fn number(&mut self) -> u64 {
        self.next += 1;
        self.next - 1
    }
    pub fn waiting(&self, item: &str) -> Option<&Kept> {
        self.kept.iter().find(|k| k.item == item && !k.live)
    }
    pub fn find(&self, id: &str, live: bool) -> Option<&Kept> {
        self.kept.iter().find(|k| k.live == live && k.id.to_string() == id)
    }
    /// Puts it in the place of the one with its number, or adds it.
    pub fn put(&mut self, k: Kept) {
        match self.kept.iter_mut().find(|o| o.id == k.id) {
            Some(o) => *o = k,
            None => self.kept.push(k),
        }
    }
    pub fn drop(&mut self, id: u64) {
        self.kept.retain(|k| k.id != id)
    }
}
fn broken(why: &str) -> Trouble {
    Trouble::Refused("book".into(), why.into())
}
fn written(k: &Kept) -> Json {
    let fields: Map<String, Json> = k.fields.iter().map(|(n, p)| (n.clone(), json!([p.was, p.new]))).collect();
    let about: Map<String, Json> = k.about.iter().map(|(n, a)| (n.clone(), json!([a.title, a.address, a.alt]))).collect();
    json!({ "id": k.id, "item": k.item, "title": k.title, "live": k.live, "fields": fields, "about": about, "made": k.made, "of": k.of, "options": k.options, "aside": k.aside })
}
fn read(v: &Json) -> Kept {
    let all = |k: &str| v[k].as_object().into_iter().flatten();
    Kept {
        id: v["id"].as_u64().unwrap_or(0),
        item: crate::s(&v["item"]),
        title: crate::s(&v["title"]),
        live: v["live"] == true,
        fields: all("fields").map(|(n, p)| (n.clone(), Pair { was: p[0].clone(), new: p[1].clone() })).collect(),
        about: all("about").map(|(n, a)| (n.clone(), About { title: crate::s(&a[0]), address: crate::s(&a[1]), alt: crate::s(&a[2]) })).collect(),
        made: crate::s(&v["made"]),
        of: crate::s(&v["of"]),
        options: v["options"].as_array().into_iter().flatten().map(|o| (crate::s(&o[0]), crate::s(&o[1]))).collect(),
        aside: all("aside").map(|(n, a)| (n.clone(), crate::s(a))).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_waits_is_found_again_and_never_replaced_by_nothing() {
        let folder = std::env::temp_dir().join(format!("kalka-book-{}", std::process::id()));
        let path = folder.join("shop.json");
        let mut b = Book::at(Some(path.clone()));
        b.load().unwrap();
        let id = b.number();
        let k = Kept { id, item: "a".into(), fields: [("title".to_string(), Pair { was: Json::Null, new: json!("x") })].into(), options: vec![("Size".into(), "S".into())], ..Kept::default() };
        b.put(k.clone());
        for _ in 0..REMEMBERED + 5 {
            let id = b.number();
            b.put(Kept { id, live: true, ..Kept::default() })
        }
        b.save().unwrap();
        let mut again = Book::at(Some(path.clone()));
        again.load().unwrap();
        assert_eq!((again.waiting("a"), again.kept.len()), (Some(&k), REMEMBERED + 1));
        assert_eq!(again.number(), id + 6 + REMEMBERED as u64);
        std::fs::write(&path, "{").unwrap();
        assert!(matches!(again.load(), Err(Trouble::Refused(c, _)) if c == "book"));
        std::fs::remove_dir_all(folder).unwrap()
    }
}
