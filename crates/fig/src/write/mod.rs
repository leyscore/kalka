// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Writes `.fig` files. The engine lays each artboard out and says what CSS comes to; a layer becomes the record
//! that looks the same, with auto layout only where Figma's gives the places CSS gave.
mod layer;
mod paint;
mod parts;
mod rec;
mod scene;
mod seen;
mod shape;
mod text;
mod tokens;

use crate::kiwi::Guid;
use kalka_doc::{Doc, Id, Kind, name};
use kalka_export::Links;
use kalka_export::look::Paper;
use kalka_files::{Bad, sha1_hex};
use kalka_parts::{component_of, defined, is_component, is_instance, is_set, set_of, styles, variables::Variables};
use kalka_style::{Rgba, Said, props};
use kalka_vector::Matrix;
use layer::{Kid, Made};
use paint::{Picture, color, matrix, vector};
use rec::{Rec, V, rec};
pub use scene::read_scene;
use seen::Board;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Cursor;

/// The ids of the records. A layer that came from a `.fig` keeps its own.
#[derive(Default)]
pub struct Ids {
    named: HashMap<String, Guid>,
    layers: HashMap<Id, Guid>,
    taken: HashSet<Guid>,
    next: u64,
}
fn guid_of(s: &str) -> Option<Guid> {
    let (a, b) = s.split_once(':')?;
    Some(Guid(u64::from(a.parse::<u32>().ok()?) << 32 | u64::from(b.parse::<u32>().ok()?))).filter(|g| g.0 != 0)
}
impl Ids {
    fn see(&mut self, name: &str) {
        if let Some(g) = guid_of(name).filter(|g| g.0 >> 32 == 1) {
            self.next = self.next.max(g.0 & 0xffff_ffff)
        }
    }
    pub fn fresh(&mut self) -> Guid {
        self.next += 1;
        Guid(1 << 32 | self.next)
    }
    fn new(&mut self, name: &str) -> Guid {
        match guid_of(name).filter(|g| self.taken.insert(*g)) {
            Some(g) => g,
            None => self.fresh(),
        }
    }
    fn name(&mut self, name: &str) {
        if !name.is_empty() && !self.named.contains_key(name) {
            let g = self.new(name);
            self.named.insert(name.into(), g);
        }
    }
    /// That of a variable, a mode, a property or a page.
    pub fn of(&self, name: &str) -> Option<Guid> {
        self.named.get(name).copied()
    }
    pub fn layer(&self, id: Id) -> Option<Guid> {
        self.layers.get(&id).copied()
    }
}

pub struct Writer<'a> {
    d: &'a Doc,
    said: Said<'a>,
    read: kalka_export::Read<'a>,
    links: Links<'a>,
    vars: Variables,
    /// Where each custom property is among the variables.
    by_prop: HashMap<String, (usize, usize)>,
    switches: Vec<(usize, kalka_doc::Name, Vec<String>)>,
    ids: Ids,
    /// Layers whose id is another in the file being written, by the one they have.
    renamed: HashMap<String, String>,
    made: HashMap<Id, Made>,
    sections: HashSet<Id>,
    /// The records of what is no layer, by the layer that holds them.
    own: HashMap<Id, Vec<Guid>>,
    /// Instances written as such, those looked at, and what each of their layers copies.
    kept: HashSet<Id>,
    decided: HashSet<Id>,
    origin: HashMap<Id, Id>,
    /// Pictures by their address, then by the hash of their bytes.
    known: HashMap<String, Option<Picture>>,
    images: BTreeMap<String, Vec<u8>>,
    shots: paint::Shots,
}

/// The place of the `i`th of `n`, as a text that sorts there.
pub fn order(i: usize, n: usize) -> String {
    const DIGITS: usize = 93;
    let digit = |x: usize| char::from(b'!' + x as u8);
    if n < DIGITS {
        return digit(i + 1).into();
    }
    let mut out = String::new();
    let mut room = 1;
    while room < n {
        room *= DIGITS
    }
    while room > 1 {
        room /= DIGITS;
        out.push(digit(i / room % DIGITS))
    }
    // One that ends with the first digit has no place before it.
    out.push('P');
    out
}

/// The bytes of a `.fig` with the whole document, or with `picked` and what they need. `read` gives the files
/// of the document by their paths, `project.json` too when there is one. The engine works here: the thread
/// needs a stack of `moteur::STACK`.
pub fn write(d: &Doc, picked: Option<&[Id]>, read: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Vec<u8>, Bad> {
    let sheets: Vec<(String, std::sync::Arc<str>)> = d.shown_sheets().iter().map(|s| (s.file.clone(), s.css.clone())).collect();
    let engine = moteur::Engine::new(move |url| {
        let file = url.strip_prefix(kalka_canvas::BASE)?.split(['?', '#']).next()?;
        sheets.iter().find(|s| s.0 == file).map(|s| s.1.as_bytes().to_vec())
    });
    let rules = kalka_style::Rules::read(d.sheets());
    let vars = Variables::of(d);
    let mut by_prop = HashMap::new();
    for (i, c) in vars.collections.iter().enumerate() {
        for (j, v) in c.variables.iter().enumerate() {
            by_prop.entry(v.prop.clone()).or_insert((i, j));
        }
    }
    let mut w = Writer {
        d,
        said: Said { doc: d, rules: &rules },
        read,
        links: Links::new(read, "", true, ""),
        switches: tokens::switches(&vars.collections),
        vars,
        by_prop,
        ids: Ids::default(),
        renamed: HashMap::new(),
        made: HashMap::new(),
        sections: HashSet::new(),
        own: HashMap::new(),
        kept: HashSet::new(),
        decided: HashSet::new(),
        origin: HashMap::new(),
        known: HashMap::new(),
        images: BTreeMap::new(),
        shots: paint::Shots::default(),
    };
    w.name_all();
    let roots: Option<Vec<Id>> = picked.map(|p| p.iter().copied().filter(|i| d.is_layer(*i) && !d.up(*i).skip(1).any(|u| p.contains(&u))).collect());
    let needed = roots.as_ref().map(|r| w.needed(r));
    // Where picked layers are on the canvas.
    let mut places: HashMap<Id, Matrix> = HashMap::new();
    let mut thumbnail = None;
    for (i, p) in d.pages().iter().enumerate() {
        let boards: Vec<Id> = d.layers(p.body).filter(|b| needed.as_ref().is_none_or(|n| n.contains(b))).collect();
        if boards.is_empty() {
            continue;
        }
        let paper = Paper::new(d, read, i, &[]);
        // A picture's address starts from its page.
        w.links = Links::new(read, "", true, &p.file);
        w.known.clear();
        for board in boards {
            let b = Board::open(&engine, d, board, read);
            w.make(&b, &paper, board);
            let (x, y) = d.place(board);
            let at = Matrix::moved(x.into(), y.into());
            if let Some(s) = b.seen.get(&board) {
                places.insert(board, at * Matrix { e: 0.0, f: 0.0, ..s.at });
                if thumbnail.is_none() && !p.internal {
                    thumbnail = picture_of(&b, s)
                }
            }
            for id in roots.iter().flatten() {
                if let Some(s) = b.seen.get(id) {
                    places.entry(*id).or_insert(at * s.m);
                }
            }
        }
    }
    // The fonts and the pictures it opened are not needed any more.
    drop(engine);
    if d.pages().iter().any(|p| p.internal) {
        for s in d.pages().iter().flat_map(|p| d.layers(p.body)).filter(|i| styles::style_kind(d, *i).is_some()).collect::<Vec<_>>() {
            w.define_style(s)
        }
    }
    w.name_shots();
    let mut all: Vec<Id> = w.made.keys().copied().collect();
    all.sort_unstable();
    for id in all {
        let n = w.made[&id].kids.iter().filter(|k| matches!(k, Kid::Own(_))).count();
        if n > 0 {
            let ids = (0..n).map(|_| w.ids.fresh()).collect();
            w.own.insert(id, ids);
        }
    }

    let records = match roots {
        None => w.whole(&places),
        Some(r) => w.excerpt(&r, &places),
    };
    if records.len() < 3 && picked.is_some() {
        return Err(Bad("There is nothing to export.".into()));
    }
    let canvas = rec::canvas(&records);
    drop(records);
    w.archive(canvas, thumbnail, picked.is_none()).map_err(|e| Bad(e.to_string()))
}

/// What a file shows before it is opened.
fn picture_of(b: &Board, s: &seen::Seen) -> Option<Vec<u8>> {
    let k = (400.0 / s.w.max(1.0)).min(300.0 / s.h.max(1.0)).min(1.0);
    let (w, h) = ((s.w * k).ceil().max(1.0) as u32, (s.h * k).ceil().max(1.0) as u32);
    let mut pixels = vec![0; w as usize * h as usize * 4];
    b.page.paint_node(s.node, 0, 0, w, h, k as f32, &mut pixels);
    kalka_export::write_picture(&kalka_export::Bitmap { w, h, pixels }, kalka_export::Format::Png, 1.0).ok()
}

impl Writer<'_> {
    /// Gives everything its id, those the document has first.
    fn name_all(&mut self) {
        let d = self.d;
        let mut names: Vec<String> = d.pages().iter().map(|p| p.id.clone()).collect();
        for c in &self.vars.collections {
            names.push(c.id.clone());
            names.extend(c.modes.iter().map(|m| m.id.clone()));
            names.extend(c.variables.iter().map(|v| v.id.clone()))
        }
        let layers: Vec<Id> = d.pages().iter().flat_map(|p| d.walk(p.body).skip(1)).filter(|i| d.node(*i).kind() == Kind::Element && d.has_attr(*i, name::KALKA_ID)).collect();
        for id in &layers {
            if is_component(d, *id) || is_set(d, *id) {
                names.extend(defined(d, *id).into_iter().map(|p| p.id))
            }
            self.ids.see(d.attr(*id, name::KALKA_ID))
        }
        names.iter().for_each(|n| self.ids.see(n));
        names.iter().for_each(|n| self.ids.name(n));
        for id in layers {
            let g = self.ids.new(d.attr(id, name::KALKA_ID));
            let was = d.attr(id, name::KALKA_ID);
            if g.to_string() != was && d.by_kalka_id(was) == Some(id) {
                self.renamed.insert(was.into(), g.to_string());
            }
            self.ids.layers.insert(id, g);
        }
        // A page written by hand has layers without an id.
        for id in d.pages().iter().flat_map(|p| d.walk(p.body).skip(1)) {
            if d.is_layer(id) && !self.ids.layers.contains_key(&id) {
                let g = self.ids.fresh();
                self.ids.layers.insert(id, g);
            }
        }
    }

    /// The artboards that have picked layers, the components those show, and the styles.
    fn needed(&self, roots: &[Id]) -> HashSet<Id> {
        let d = self.d;
        let (mut out, mut seen) = (HashSet::new(), HashSet::new());
        let mut todo = roots.to_vec();
        while let Some(top) = todo.pop() {
            out.extend(d.artboard_of(top));
            for c in d.walk(top).filter(|i| is_instance(d, *i)).filter_map(|i| component_of(d, i)) {
                let c = set_of(d, c).unwrap_or(c);
                if seen.insert(c) {
                    todo.push(c)
                }
            }
        }
        out.extend(d.pages().iter().flat_map(|p| d.layers(p.body)).filter(|i| styles::style_kind(d, *i).is_some()));
        out
    }

    /// Gives the pictures made here the names of their files.
    fn name_shots(&mut self) {
        let mut names = HashMap::new();
        for (was, b) in self.shots.done() {
            let sha = sha1_hex(&b);
            names.insert(paint::bytes_of(&was), paint::bytes_of(&sha));
            self.images.insert(sha, b);
        }
        fn rename(v: &mut V, names: &HashMap<Vec<u8>, Vec<u8>>) {
            match v {
                V::Bytes(b) => {
                    if let Some(to) = names.get(b) {
                        *b = to.clone()
                    }
                }
                V::List(all) => all.iter_mut().for_each(|v| rename(v, names)),
                V::Of(r) => r.0.iter_mut().for_each(|f| rename(&mut f.1, names)),
                _ => {}
            }
        }
        if names.is_empty() {
            return;
        }
        for m in self.made.values_mut() {
            let own = m.kids.iter_mut().filter_map(|k| if let Kid::Own(m) = k { Some(&mut m.rec) } else { None });
            for f in std::iter::once(&mut m.rec).chain(own).flat_map(|r| &mut r.0).filter(|f| f.0.ends_with("Paints")) {
                rename(&mut f.1, &names)
            }
        }
    }

    pub fn own_ids(&self, id: Id) -> Vec<Guid> {
        self.own.get(&id).cloned().unwrap_or_default()
    }

    // ---- the records

    /// What apps keep beside a layer, a page or the document, as a record has it. What it says of layers goes
    /// by their ids here.
    fn entries(&self, all: Option<Value>) -> Vec<Rec> {
        let Some(Value::Array(all)) = all else { return vec![] };
        let word = |v: &Value, k: &str| v[k].as_str().map(String::from);
        let one = |v: &Value| {
            let (whose, name, mut value) = (word(v, "pluginId")?, word(v, "key")?, word(v, "value")?);
            if whose == "kalka" {
                // The layer says these itself.
                if crate::record::SAID.contains(&&*name) {
                    return None;
                }
                value = self.with_ids(value)
            }
            Some(rec! { "pluginID": whose, "key": name, "value": value })
        };
        all.iter().filter_map(one).collect()
    }
    /// JSON that names layers by the ids they have in the file being written.
    fn with_ids(&self, text: String) -> String {
        fn go(v: &mut Value, ids: &HashMap<String, String>) {
            match v {
                Value::String(s) => {
                    if let Some(to) = ids.get(s) {
                        *s = to.clone()
                    }
                }
                Value::Array(a) => a.iter_mut().for_each(|v| go(v, ids)),
                Value::Object(m) => m.values_mut().for_each(|v| go(v, ids)),
                _ => {}
            }
        }
        match serde_json::from_str::<Value>(&text) {
            Ok(mut v) if !self.renamed.is_empty() => {
                go(&mut v, &self.renamed);
                v.to_string()
            }
            _ => text,
        }
    }
    /// `whole`: with what the document says of itself, which does not go with a part of it.
    fn document(&self, records: &mut Vec<Rec>, whole: bool) {
        let project = (self.read)("project.json").and_then(|b| serde_json::from_slice::<Value>(&b).ok()).unwrap_or_default();
        let wide = project["settings"]["colorSpace"] == "display-p3";
        let mut r = rec! {
            "guid": Guid::default(), "phase": "CREATED", "type": "DOCUMENT", "name": "Document", "visible": true, "opacity": 1.0,
            "blendMode": "PASS_THROUGH", "transform": matrix(Matrix::SAME),
        };
        r.put("documentColorProfile", if wide { "DISPLAY_P3" } else { "SRGB" });
        if whole {
            let mut props = kalka_files::root_props(self.d);
            let mut out = self.entries(props.remove("pluginData"));
            let own = crate::record::OF_ROOT.iter().filter_map(|k| Some((*k, props.remove(*k)?)));
            for (k, v) in own.chain(project["root"]["id"].as_str().map(|id| ("documentId", id.into()))) {
                out.push(rec! { "pluginID": "kalka", "key": k, "value": self.with_ids(v.to_string()) })
            }
            r.put("pluginData", out)
        }
        records.push(r)
    }
    fn page(id: Guid, name: &str, ground: Rgba, internal: bool, place: String) -> Rec {
        rec! {
            "guid": id, "phase": "CREATED", "parentIndex": rec! { "guid": Guid::default(), "position": place }, "type": "CANVAS", "name": name, "visible": !internal, "opacity": 1.0,
            "blendMode": "PASS_THROUGH", "transform": matrix(Matrix::SAME), "backgroundOpacity": 1.0, "backgroundColor": color(ground), "backgroundEnabled": true, "internalOnly": internal,
        }
    }
    /// Writes a layer and all it holds, once.
    fn put(&mut self, id: Id, at: Option<Matrix>, parent: Guid, place: String, records: &mut Vec<Rec>, done: &mut HashSet<Id>) {
        let Some(g) = self.ids.layer(id).filter(|_| done.insert(id)) else { return };
        let Some(m) = self.made.get(&id) else { return };
        let kids = m.kids.clone();
        let mut r = if self.kept.contains(&id) { self.instance(id, m.rec.clone()) } else { m.rec.clone() };
        if r.text("type") == "INSTANCE" && !self.kept.contains(&id) {
            r.put("type", "FRAME");
            r.0.retain(|f| !matches!(f.0, "componentPropAssignments" | "propsAreBubbled"))
        }
        if let Some(m) = at {
            r.put("transform", matrix(m));
            r.0.retain(|f| !matches!(f.0, "horizontalConstraint" | "verticalConstraint" | "stackChildPrimaryGrow" | "stackChildAlignSelf" | "stackPositioning" | "gridRowSpan" | "gridColumnSpan"))
        }
        records.push(made(g, parent, place, r));
        if self.kept.contains(&id) {
            return;
        }
        let mut own = self.own_ids(id).into_iter();
        for (i, k) in kids.iter().enumerate() {
            let place = order(i, kids.len());
            match k {
                Kid::Layer(k) => self.put(*k, None, g, place, records, done),
                Kid::Own(m) => {
                    if let Some(o) = own.next() {
                        records.push(made(o, g, place, m.rec.clone()))
                    }
                }
            }
        }
    }

    fn whole(&mut self, places: &HashMap<Id, Matrix>) -> Vec<Rec> {
        let d = self.d;
        let boards: Vec<Id> = d.pages().iter().flat_map(|p| d.layers(p.body)).collect();
        boards.iter().for_each(|b| self.decide(*b));
        let mut records = vec![];
        self.document(&mut records, true);
        let pages = d.pages();
        let mut inner = None;
        let mut done = HashSet::new();
        for (i, p) in pages.iter().enumerate() {
            let Some(g) = self.ids.of(&p.id) else { continue };
            let ground = props::member(d, p.body, "pageBackground").and_then(|v| Rgba::parse(v.as_str()?));
            let mut r = Self::page(g, &p.name, ground.unwrap_or(GROUND), p.internal, order(i, pages.len() + 1));
            r.put("pluginData", self.entries(props::member(d, p.body, "pluginData")));
            records.push(r);
            if p.internal {
                inner.get_or_insert(g);
            }
            let boards: Vec<Id> = d.layers(p.body).collect();
            for (i, b) in boards.iter().enumerate() {
                self.put(*b, places.get(b).copied(), g, order(i, boards.len()), &mut records, &mut done)
            }
        }
        let tokens = self.tokens(&|_| true);
        if !tokens.is_empty() {
            let g = inner.unwrap_or_else(|| {
                let g = self.ids.fresh();
                records.push(Self::page(g, INNER, GROUND, true, order(pages.len(), pages.len() + 1)));
                g
            });
            let n = tokens.len();
            records.extend(tokens.into_iter().enumerate().map(|(i, (id, m))| made(id, g, order(i, n), m.rec)))
        }
        records
    }

    /// The picked layers on a page, and on Figma's own what they use.
    fn excerpt(&mut self, roots: &[Id], places: &HashMap<Id, Matrix>) -> Vec<Rec> {
        let d = self.d;
        roots.iter().for_each(|r| self.decide(*r));
        let mut records = vec![];
        self.document(&mut records, false);
        let (page, inner) = (self.ids.fresh(), self.ids.fresh());
        records.push(Self::page(page, "Page 1", GROUND, false, order(0, 2)));
        let mut done = HashSet::new();
        for (i, r) in roots.iter().enumerate() {
            self.put(*r, places.get(r).copied(), page, order(i, roots.len()), &mut records, &mut done)
        }
        records.push(Self::page(inner, INNER, GROUND, true, order(1, 2)));
        let first = records.len();
        // What is brought may ask for more.
        let mut from = 0;
        loop {
            let asked = refs(&records[from..]);
            from = records.len();
            let layers: Vec<Id> = self.ids.layers.iter().filter(|(id, g)| asked.contains(g) && !done.contains(*id) && self.made.contains_key(*id)).map(|x| *x.0).collect();
            let mut tops: Vec<Id> = layers.into_iter().map(|c| set_of(d, c).unwrap_or(c)).collect();
            tops.sort_unstable();
            tops.dedup();
            for t in &tops {
                self.decide(*t);
                self.put(*t, Some(places.get(t).copied().unwrap_or(Matrix::SAME)), inner, order(records.len(), (u64::MAX >> 40) as usize), &mut records, &mut done)
            }
            let known: HashSet<Guid> = records[first..].iter().filter_map(|r| if let Some(V::Id(g)) = r.get("guid") { Some(*g) } else { None }).collect();
            for (g, m) in self.tokens(&|g| asked.contains(&g)) {
                if !known.contains(&g) {
                    records.push(made(g, inner, order(records.len(), (u64::MAX >> 40) as usize), m.rec))
                }
            }
            if records.len() == from {
                break;
            }
        }
        if records.len() == first {
            records.pop();
        }
        records
    }

    // ---- the file

    fn archive(&self, canvas: Vec<u8>, thumbnail: Option<Vec<u8>>, whole: bool) -> std::io::Result<Vec<u8>> {
        let mut z = kalka_files::Writer::new(Cursor::new(vec![]));
        z.add("canvas.fig", &canvas)?;
        let meta = json!({
            "client_meta": { "background_color": { "r": GROUND.r, "g": GROUND.g, "b": GROUND.b, "a": 1 }, "thumbnail_size": { "width": 400, "height": 300 }, "render_coordinates": { "x": 0, "y": 0, "width": 400, "height": 300 } },
            "file_name": self.d.name, "developer_related_links": [],
        });
        z.add("meta.json", meta.to_string().as_bytes())?;
        if let Some(b) = thumbnail {
            z.add("thumbnail.png", &b)?
        }
        for (sha, b) in &self.images {
            z.add(&format!("images/{sha}"), b)?
        }
        let files = kalka_files::whole(self.d, self.read).map_err(|e| std::io::Error::other(e.0))?;
        for (f, b) in &files {
            if let Some(name) = f.strip_prefix("fonts/") {
                z.add(&format!("kalka/fonts/{name}"), b)?
            }
        }
        if whole {
            // What Figma has no words for comes back as it was, as long as nothing changed the records.
            let mut there = vec![];
            for (f, b) in &files {
                let sha = if f.starts_with("assets/") { sha1_hex(b) } else { String::new() };
                if self.images.contains_key(&sha) { there.push(json!({ "path": f, "name": sha })) } else { z.add(&format!("{}{f}", crate::OWN), b)? }
            }
            z.add(crate::OWN_LIST, json!({ "records": sha1_hex(&canvas), "images": there }).to_string().as_bytes())?
        }
        Ok(z.end()?.0.into_inner())
    }
}

/// The grey of a canvas.
const GROUND: Rgba = Rgba { r: 0.960_784_3, g: 0.960_784_3, b: 0.960_784_3, a: 1.0 };
const INNER: &str = "Internal Only Canvas";

/// A record with its id and its place, then what it says; what every layer needs is there.
fn made(id: Guid, parent: Guid, place: String, r: Rec) -> Rec {
    let mut out = rec! { "guid": id, "phase": "CREATED", "parentIndex": rec! { "guid": parent, "position": place } };
    if !r.text("type").starts_with("VARIABLE") {
        for (n, v) in [("visible", V::from(true)), ("opacity", 1.0.into()), ("blendMode", "PASS_THROUGH".into()), ("size", vector(100.0, 100.0).into()), ("transform", matrix(Matrix::SAME).into())] {
            if r.get(n).is_none() {
                out.put(n, v)
            }
        }
    }
    out.0.extend(r.0);
    out
}

/// Every id some records name.
fn refs(all: &[Rec]) -> HashSet<Guid> {
    fn of(v: &V, out: &mut HashSet<Guid>) {
        match v {
            V::Id(g) => {
                out.insert(*g);
            }
            V::List(all) => all.iter().for_each(|v| of(v, out)),
            V::Of(r) => r.0.iter().for_each(|f| of(&f.1, out)),
            _ => {}
        }
    }
    let mut out = HashSet::new();
    all.iter().flat_map(|r| &r.0).filter(|f| f.0 != "parentIndex").for_each(|f| of(&f.1, &mut out));
    out
}
