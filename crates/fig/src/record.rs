// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The records of a file: its pages, layers, styles and variables, and how they hang together.
use crate::kiwi::{Guid, Key, Kiwi, Val, key};
use kalka_files::Bad;
use serde_json::{Value, json};
use std::borrow::Cow;
use std::collections::HashMap;
use std::ops::Range;

/// A field a record sets, and where its value is.
#[derive(Clone, Copy)]
pub struct Slot {
    pub field: u16,
    pub at: u32,
}

pub struct Rec {
    pub id: Guid,
    pub parent: Guid,
    slots: Range<u32>,
    kids: Range<u32>,
}

/// A custom property that stands for a variable.
pub struct Prop {
    pub name: String,
    /// It can be used where CSS wants a length, or words.
    pub length: bool,
}

/// A property of a component: the word Kalka has for its type, and its name.
pub struct Offer {
    pub kind: String,
    pub name: String,
}

pub struct Fig {
    pub k: Kiwi,
    /// What a record is in the schema.
    pub node: i32,
    pub recs: Vec<Rec>,
    slots: Vec<Slot>,
    kids: Vec<u32>,
    by_id: HashMap<Guid, u32>,
    /// Where each blob's bytes are.
    blobs: Vec<Range<usize>>,
    /// The path in the document of each picture, by its name in the file.
    pub images: HashMap<String, String>,
    /// A picture was asked for that is not among them.
    pub lacks: std::cell::Cell<bool>,
    pub props: HashMap<Guid, Prop>,
    /// What components offer to change, and the shared styles by their key in a library.
    pub offers: HashMap<Guid, Offer>,
    pub style_keys: HashMap<String, Guid>,
}

/// A record's fields. One can be there twice: the last counts, so an instance changes a component's layer
/// by adding to its slots.
#[derive(Clone, Copy)]
pub struct Fields<'a> {
    pub f: &'a Fig,
    pub slots: &'a [Slot],
}

/// What Kalka keeps in a record, by name.
/// Names under which Kalka writes down in a record what the layer itself says.
pub const SAID: [&str; 19] = [
    "boundVariables", "cssClasses", "documentId", "exportSettings", "htmlClasses", "htmlTag", "interVersion", "keptHTML", "layoutDirection", "lineHeight", "modeAttribute", "modeConditions", "nodeType", "shader", "strokeBrush",
    "strokeWidthProfile", "style", "textDirection", "textPathBox",
];
/// Those of the document that its root has as members, not among what apps keep.
pub const OF_ROOT: [&str; 4] = ["annotationCategories", "comments", "frameReviews", "projectMemory"];

pub struct Ours<'a>(Vec<(&'a [u8], Val<'a>)>);
impl<'a> Ours<'a> {
    /// Empty for what it does not have.
    pub fn text(&self, name: &str) -> Cow<'a, str> {
        self.0.iter().find(|x| x.0 == name.as_bytes()).map(|x| x.1.text()).unwrap_or_default()
    }
}

impl Fig {
    pub fn read(b: &[u8]) -> Result<Fig, Bad> {
        let k = Kiwi::open(b)?;
        let Some(node) = k.def("NodeChange") else { return Err(Bad("This .fig file holds no layers Kalka can read.".into())) };
        let (mut recs, mut slots, mut by_id, mut blobs) = (vec![], vec![], HashMap::new(), vec![]);
        // Each layer beside its parent, with where it stands among the others: those texts sort as the
        // layers do, bottom first.
        let mut order: Vec<(Guid, &[u8], u32)> = vec![];
        for v in k.root().get(key::nodeChanges).items().filter(|v| v.is_a(node)) {
            if v.get(key::phase).word() == "REMOVED" {
                continue;
            }
            let (id, up) = (v.get(key::guid).guid(), v.get(key::parentIndex));
            let from = slots.len() as u32;
            v.each(|field, v| {
                slots.push(Slot { field, at: v.place() });
                false
            });
            let parent = up.get(key::guid).guid();
            by_id.insert(id, recs.len() as u32);
            // The document is its own parent.
            if id.is() {
                order.push((parent, up.get(key::position).raw_text(), recs.len() as u32))
            }
            recs.push(Rec { id, parent, slots: from..slots.len() as u32, kids: 0..0 })
        }
        let start = k.root().get(key::blobs);
        for x in start.items() {
            let b = x.get(key::bytes).bytes();
            blobs.push(k.range_of(b))
        }
        order.sort();
        let mut kids = Vec::with_capacity(order.len());
        for one in order.chunk_by(|a, b| a.0 == b.0) {
            let from = kids.len() as u32;
            kids.extend(one.iter().map(|o| o.2));
            if let Some(up) = by_id.get(&one[0].0) {
                recs[*up as usize].kids = from..kids.len() as u32
            }
        }
        Ok(Fig { k, node, recs, slots, kids, by_id, blobs, images: HashMap::new(), lacks: Default::default(), props: HashMap::new(), offers: HashMap::new(), style_keys: HashMap::new() })
    }
    pub fn find(&self, id: Guid) -> Option<u32> {
        self.by_id.get(&id).copied()
    }
    pub fn kids(&self, r: u32) -> &[u32] {
        let k = &self.recs[r as usize].kids;
        &self.kids[k.start as usize..k.end as usize]
    }
    pub fn fields(&self, r: u32) -> Fields<'_> {
        let s = &self.recs[r as usize].slots;
        Fields { f: self, slots: &self.slots[s.start as usize..s.end as usize] }
    }
    pub fn all(&self) -> impl Iterator<Item = (u32, Fields<'_>)> {
        (0..self.recs.len() as u32).map(|r| (r, self.fields(r)))
    }
    /// The fields a value sets, when it is a record too: changes to one are written as another.
    pub fn slots_of(&self, v: Val) -> Vec<Slot> {
        let mut out = vec![];
        if !v.is_a(self.node) {
            return out;
        }
        v.each(|field, v| {
            out.push(Slot { field, at: v.place() });
            false
        });
        out
    }
    /// A value found elsewhere as a field of a record; none when a record keeps something else there.
    pub fn slot(&self, k: Key, v: Val) -> Option<Slot> {
        let field = self.k.field_of(self.node, k);
        let here = self.k.at(self.node, field, v.place());
        (v.is() && here.is_like(v)).then_some(Slot { field, at: v.place() })
    }
    /// The bytes a value names, such as an outline's.
    pub fn blob(&self, v: Val) -> &[u8] {
        let i = v.num(-1.0);
        let r = if i < 0.0 { None } else { self.blobs.get(i as usize) };
        r.map_or(&[], |r| self.k.slice(r.clone()))
    }
    /// The variable a value is bound to.
    pub fn alias(data: Val) -> Guid {
        let g = data.get(key::value).get(key::alias).get(key::guid);
        if g.is() { g.guid() } else { Guid::default() }
    }
    /// A variable where a length goes, as CSS; empty for none.
    pub fn length_of(&self, id: Guid) -> String {
        self.props.get(&id).filter(|p| p.length).map_or_else(String::new, |p| format!("var({})", p.name))
    }
    /// The colour variable a paint, a stop or an effect follows, as CSS; empty for none.
    pub fn color_var(&self, x: Val) -> String {
        let v = x.get(key::colorVar);
        if !v.is() {
            return String::new();
        }
        self.props.get(&Fig::alias(v)).map_or_else(String::new, |p| format!("var({})", p.name))
    }
}

impl<'a> Fields<'a> {
    /// A field of the record, nothing when it is not set.
    pub fn get(self, k: Key) -> Val<'a> {
        let want = self.f.k.field_of(self.f.node, k);
        match self.slots.iter().rfind(|s| s.field == want) {
            Some(s) => self.f.k.at(self.f.node, want, s.at),
            None => self.f.k.nothing(),
        }
    }
    /// Every value of a field, those that count less first.
    pub fn every(self, k: Key) -> impl Iterator<Item = Val<'a>> {
        let want = self.f.k.field_of(self.f.node, k);
        self.slots.iter().filter(move |s| s.field == want).map(move |s| self.f.k.at(self.f.node, want, s.at))
    }
    pub fn num(self, k: Key, other: f64) -> f64 {
        self.get(k).num(other)
    }
    pub fn yes(self, k: Key, other: bool) -> bool {
        self.get(k).yes(other)
    }
    pub fn text(self, k: Key) -> Cow<'a, str> {
        self.get(k).text()
    }
    pub fn word(self, k: Key) -> &'a str {
        self.get(k).word()
    }
    /// What Kalka keeps in a record that Figma has no field for.
    pub fn ours(self) -> Ours<'a> {
        let mut out = vec![];
        for x in self.get(key::pluginData).items() {
            let [mut whose, mut name, mut value] = [self.f.k.nothing(); 3];
            x.each_of([(key::pluginID, &mut whose), (key::key, &mut name), (key::value, &mut value)]);
            // The app had another name when old files were written.
            if matches!(whose.raw_text(), b"kalka" | b"open-pencil") {
                out.push((name.raw_text(), value))
            }
        }
        Ours(out)
    }
    /// What apps keep in the record that has no place of its own in a document, as the props of one hold it.
    /// `apart` are more names of Kalka's to leave out.
    pub fn entries(self, apart: &[&str]) -> Vec<Value> {
        let mut out = vec![];
        for x in self.get(key::pluginData).items() {
            let [mut whose, mut name, mut value] = [self.f.k.nothing(); 3];
            x.each_of([(key::pluginID, &mut whose), (key::key, &mut name), (key::value, &mut value)]);
            let (whose, name) = (whose.text(), name.text());
            let whose = match &*whose {
                "open-pencil" => "kalka",
                "open-pencil-dom-css" => "kalka-dom-css",
                w => w,
            };
            if whose != "kalka" || !SAID.contains(&&*name) && !apart.contains(&&*name) {
                out.push(json!({ "key": name, "pluginId": whose, "value": value.text() }))
            }
        }
        out
    }
    /// The custom property a field follows, as CSS; empty for none.
    pub fn bound(self, field: &str) -> String {
        for map in [key::parameterConsumptionMap, key::variableConsumptionMap] {
            if let Some(x) = self.get(map).get(key::entries).items().find(|x| x.get(key::variableField).word() == field) {
                return self.f.length_of(Fig::alias(x.get(key::variableData)));
            }
        }
        String::new()
    }
}
