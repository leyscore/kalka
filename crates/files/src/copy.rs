// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a save writes, taken out of the document.
use crate::{Bad, Folder, LIBRARIES, Raw, SHOWN_MODES, THUMBNAIL, VARIABLES, VARIABLE_IDS, number_of, said::Said};
use kalka_doc::{Cursor, Doc, Id, PAGE_END, name};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

/// Takes copies of a document. It keeps the HTML of each artboard, so that the next copy only writes
/// those that changed: one is taken while the person works.
#[derive(Default)]
pub struct Copier {
    parts: HashMap<Id, (u32, Arc<str>)>,
    at: Cursor,
}

/// A document at a moment, ready to be written by another thread.
#[derive(Clone)]
pub struct Copy {
    pub(crate) pages: Vec<PageCopy>,
    /// Stylesheets, each with its file.
    pub(crate) sheets: Vec<(String, Arc<str>)>,
    /// `VARIABLES`, `VARIABLE_IDS` and `SHOWN_MODES`, `""` when the document has none.
    pub(crate) texts: [Arc<str>; 5],
    said: Said,
}
#[derive(Clone)]
pub(crate) struct PageCopy {
    id: String,
    name: String,
    pub file: String,
    internal: bool,
    /// What it has beside its CSS, as JSON.
    props: String,
    boards: Vec<(String, f32, f32)>,
    /// Its file, in pieces.
    pub parts: Vec<Arc<str>>,
}

impl Copier {
    pub fn copy(&mut self, d: &Doc) -> Copy {
        if d.changes_since(self.at).contains(&kalka_doc::Change::All) {
            self.parts.clear()
        }
        self.at = d.cursor();
        let mut old = std::mem::take(&mut self.parts);
        let end: Arc<str> = PAGE_END.into();
        let pages = d.pages().iter().enumerate().map(|(i, p)| {
            let mut parts: Vec<Arc<str>> = vec![d.page_start(i).into()];
            for k in d.children(p.body) {
                let rev = d.node(k).rev();
                let kept = old.remove(&k).filter(|o| o.0 == rev).map_or_else(|| d.page_part(k).into(), |o| o.1);
                self.parts.insert(k, (rev, kept.clone()));
                parts.push(kept)
            }
            parts.push(end.clone());
            let boards = d
                .layers(p.body)
                .map(|k| {
                    let (x, y) = d.place(k);
                    (d.attr(k, name::KALKA_ID).to_string(), x, y)
                })
                .collect();
            PageCopy { id: p.id.clone(), name: p.name.clone(), file: p.file.clone(), internal: p.internal, props: d.attr(p.body, name::KALKA_PROPS).into(), boards, parts }
        });
        Copy { pages: pages.collect(), sheets: d.sheets().iter().map(|s| (s.file.clone(), s.css.clone())).collect(), texts: [VARIABLES, VARIABLE_IDS, SHOWN_MODES, LIBRARIES, THUMBNAIL].map(|n| d.text_file(n)), said: Said::of(d) }
    }
}

/// The document as the files of a folder, with the pictures and the fonts it shows: for a file of another format
/// that takes it along. `read` gives those it has already.
pub fn whole(d: &Doc, read: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<BTreeMap<String, Vec<u8>>, Bad> {
    let raw = read(crate::PROJECT).and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    let place = Folder { raw: if let Some(Value::Object(m)) = raw { m } else { Raw::new() }, ..Folder::default() };
    let copy = Copier::default().copy(d);
    let mut out = place.texts(&copy)?;
    for file in copy.addresses() {
        if !out.contains_key(file)
            && let Some(b) = read(file)
        {
            out.insert(file.into(), b);
        }
    }
    let fonts: Vec<&str> = copy.sheets.iter().filter(|(f, _)| f == crate::FONTS).map(|(_, css)| &**css).collect();
    for name in copy.shown(fonts.into_iter()).into_iter().chain(["LICENSE.txt"]) {
        // Layers name a clip by its hash alone.
        let ends: &[&str] = if name.contains('.') { &[""] } else { &[".mp4", ".webm", ".mov", ".png", ".jpg", ".gif", ".webp"] };
        for file in ["assets", "assets/images", "fonts"].iter().flat_map(|top| ends.iter().map(move |e| format!("{top}/{name}{e}"))) {
            if !name.is_empty()
                && !out.contains_key(&file)
                && let Some(b) = read(&file)
            {
                out.insert(file, b);
            }
        }
    }
    Ok(out)
}

impl Copy {
    /// The document once more, on its own: for work that goes on while the person changes theirs. `from` is
    /// where it is.
    pub fn open(&self, name: &str, from: &Folder) -> Result<Doc, Bad> {
        let files = from.texts(self)?.into_iter().map(|(n, b)| (n, b.into())).collect();
        crate::from_files(name, files).map(|x| x.0)
    }
    /// `project.json`: what it was, with the pages as they are.
    pub(crate) fn project(&self, raw: &Raw) -> Raw {
        let mut raw = raw.clone();
        raw.entry("format").or_insert(json!("kalka"));
        raw.entry("version").or_insert(json!(1));
        raw.entry("root").or_insert(json!({ "id": "0:1" }));
        let old = raw.get("pages").and_then(Value::as_array).cloned().unwrap_or_default();
        let pages = self.pages.iter().map(|p| {
            let mut one = old.iter().find(|o| o.get("id").and_then(Value::as_str) == Some(&p.id)).and_then(Value::as_object).cloned().unwrap_or_default();
            one.insert("id".into(), json!(p.id));
            one.insert("name".into(), json!(p.name));
            one.insert("file".into(), json!(p.file));
            if p.internal {
                one.insert("internal".into(), json!(true));
            }
            match serde_json::from_str::<Value>(&p.props) {
                Ok(v @ Value::Object(_)) => one.insert("props".into(), v),
                _ => one.shift_remove("props"),
            };
            let boards: Vec<Value> = p.boards.iter().map(|(id, x, y)| json!({ "id": id, "x": number_of(*x), "y": number_of(*y) })).collect();
            if boards.is_empty() { one.remove("artboards") } else { one.insert("artboards".into(), Value::Array(boards)) };
            Value::Object(one)
        });
        let pages: Vec<Value> = pages.collect();
        raw.insert("pages".into(), Value::Array(pages));
        match serde_json::from_str(&self.texts[1]) {
            Ok(v) => raw.insert("variables".into(), v),
            Err(_) => raw.shift_remove("variables"),
        };
        for (text, top, key) in [(2, "settings", "activeModes"), (3, "settings", "libraries"), (4, "settings", "thumbnail")] {
            if let Ok(v) = serde_json::from_str::<Value>(&self.texts[text]) {
                if let Some(s) = raw.entry(top).or_insert(json!({})).as_object_mut() {
                    s.insert(key.into(), v);
                }
            } else if let Some(s) = raw.get_mut(top).and_then(Value::as_object_mut) {
                s.shift_remove(key);
            }
        }
        if let Some(root) = raw.entry("root").or_insert(json!({})).as_object_mut() {
            let props = self.said.props();
            if props.is_empty() { root.shift_remove("props") } else { root.insert("props".into(), Value::Object(props)) };
        }
        raw
    }
    fn texts(&self) -> impl Iterator<Item = &Arc<str>> {
        self.pages.iter().flat_map(|p| &p.parts).chain(self.sheets.iter().map(|s| &s.1))
    }
    /// The files in `assets/` and `fonts/` that it names, from the top of the folder.
    fn addresses(&self) -> std::collections::HashSet<&str> {
        let mut out = std::collections::HashSet::new();
        for t in self.texts() {
            for top in ["assets/", "fonts/"] {
                for (i, _) in t.match_indices(top) {
                    let rest = &t[i..];
                    let end = rest.find(['"', '\'', ')', '(', '&', '?', '#', '\\', ' ', '\n', ',', '<']).unwrap_or(rest.len());
                    out.insert(&rest[..end]);
                }
            }
        }
        out
    }
    /// The names of the pictures and fonts it shows: what follows the last `/` of each address in
    /// `assets/` and `fonts/`, and the hashes layers keep beside their CSS, for clips. `styles` are other
    /// stylesheets, which name what stands beside them.
    pub(crate) fn shown<'a>(&'a self, styles: impl Iterator<Item = &'a str>) -> std::collections::HashSet<&'a str> {
        let mut out: std::collections::HashSet<&str> = self.addresses().into_iter().filter_map(|a| a.rsplit('/').next()).collect();
        for t in self.texts() {
            for (i, key) in t.match_indices("Hash") {
                let rest = t[i + key.len()..].trim_start_matches(|c: char| !c.is_ascii_hexdigit());
                out.insert(&rest[..rest.find(|c: char| !c.is_ascii_hexdigit()).unwrap_or(rest.len())]);
            }
        }
        for t in styles {
            out.extend(t.split(['"', '\'', '(', ')', '/', '?', '#']))
        }
        out
    }
}
