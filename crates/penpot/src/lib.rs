// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Opens `.penpot` files, as Penpot writes them since its version 2.4: an archive with a file of JSON for
//! each layer. One archive may hold several files, those whose libraries a file uses with it. Layers come
//! out as HTML and CSS, components with their copies and what each changes, colours and tokens as variables.
mod css;
mod geometry;
mod layout;
mod library;
mod parts;
mod shape;
mod text;

#[cfg(test)]
mod tests;

use css::{Body, Css};
use geometry::{Kind, Stand, Up, place};
use kalka_doc::{Doc, Id, NONE};
use kalka_foreign::{items, put, word};
use kalka_files::{Added, Bad, Folder, Index, is_zip};
use library::Tokens;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::Cursor;

/// How deep layers may nest, and how many there may be.
const DEEPEST: usize = 100;
const MOST_LAYERS: usize = 400_000;
/// The layer every other of a page is in.
const ROOT: &str = "00000000-0000-0000-0000-000000000000";
/// The mark of the older format, one long file of its own.
const OLD: [u8; 4] = [0x01, 0x0b, 0x1a, 0x86];

/// A page as the archive has it, with its layers by their id.
struct PageIn {
    /// The id of its file.
    file: String,
    about: Value,
    shapes: HashMap<String, Value>,
}
/// Where a component is.
struct Component<'f> {
    name: String,
    page: usize,
    main: &'f str,
    /// Its values, for one of several variants: `State=On, Size=Large`.
    values: String,
}

struct Penpot<'f> {
    d: Doc,
    pages: &'f [PageIn],
    /// Where each picture is now, by the file and the id it has there.
    pictures: HashMap<(&'f str, &'f str), String>,
    colors: HashMap<(&'f str, &'f str), (String, [f64; 4])>,
    typographies: HashMap<(&'f str, &'f str), (Id, String)>,
    tokens: Tokens,
    components: HashMap<(&'f str, &'f str), Component<'f>>,
    /// The component each main copy is of.
    mains: HashMap<(usize, &'f str), (&'f str, &'f str)>,
    /// The pages that have a layer of an id: a copied page keeps the ids of its layers.
    homes: HashMap<&'f str, Vec<usize>>,
    /// The page being written.
    page: usize,
    /// What each layer written is in the file, by its id here.
    nodes: HashMap<String, (usize, &'f Value)>,
    defs: usize,
    layers: usize,
}

/// Opens a file as a new document, not saved anywhere yet.
pub fn read(name: &str, bytes: &[u8]) -> Result<(Doc, Folder, Added), Bad> {
    let bad = |s: &str| Err(Bad(s.into()));
    if bytes.starts_with(&OLD) {
        return bad("This file is in Penpot's older format. Open it in Penpot, then download it again from there.");
    }
    if !is_zip(bytes) {
        return bad("This file is not a Penpot file.");
    }
    let mut r = Cursor::new(bytes);
    let mut archive = Index::open(&mut r)?;
    archive.enter("manifest.json");
    let mut names: Vec<String> = archive.names().map(String::from).collect();
    names.sort_unstable();
    let mut get = |file: &str| archive.read(&mut r, file);
    let mut json = |file: &str| get(file).and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    let Some(manifest) = json("manifest.json").filter(|m| m["files"].is_array()) else { return bad("This file is not a Penpot file.") };

    let mut pages: Vec<PageIn> = vec![];
    let mut index: HashMap<(&str, &str), usize> = HashMap::new();
    let mut libraries: HashMap<&str, Vec<(&str, Value)>> = HashMap::new();
    // Pages first: their layers are in a folder of the same name, sorted after or before them.
    for file in &names {
        if let ["files", f, "pages", page] = file.split('/').collect::<Vec<_>>()[..]
            && let Some(id) = page.strip_suffix(".json")
            && let Some(about) = json(file)
        {
            index.insert((f, id), pages.len());
            pages.push(PageIn { file: f.into(), about, shapes: HashMap::new() })
        }
    }
    for file in &names {
        match file.split('/').collect::<Vec<_>>()[..] {
            ["files", f, "pages", page, shape] => {
                let (Some(i), Some(id)) = (index.get(&(f, page)), shape.strip_suffix(".json")) else { continue };
                if let Some(v) = json(file).filter(Value::is_object) {
                    pages[*i].shapes.insert(id.into(), v);
                }
            }
            ["files", f, what @ ("components" | "colors" | "typographies" | "media"), _] => {
                if let Some(v) = json(file) {
                    libraries.entry(what).or_default().push((f, v))
                }
            }
            ["files", f, "tokens.json"] => {
                if let Some(v) = json(file) {
                    libraries.entry("tokens").or_default().push((f, v))
                }
            }
            _ => {}
        }
    }
    if pages.is_empty() {
        return bad("This file holds no page.");
    }
    pages.iter_mut().for_each(|p| shape::blacken(&mut p.shapes));
    let count: usize = pages.iter().map(|p| p.shapes.len()).sum();
    if count >= MOST_LAYERS {
        return bad("This file has too many layers to open.");
    }

    // The files that no other uses first: those are what one opens, the others their libraries.
    let used: HashSet<&str> = items(&manifest["relations"]).iter().filter_map(|r| r[1].as_str()).collect();
    let mut files: Vec<(&str, &str)> = items(&manifest["files"]).iter().map(|f| (word(f, "id"), word(f, "name"))).collect();
    files.sort_by_key(|f| used.contains(f.0));
    let place_of = |p: &PageIn| (files.iter().position(|f| f.0 == p.file).unwrap_or(files.len()), num(&p.about["index"], 0.0) as i64);
    pages.sort_by_key(place_of);
    let library = |what: &str| libraries.get(what).map_or(&[][..], |l| l);

    let mut p = Penpot {
        d: kalka_files::blank(),
        pages: &pages,
        pictures: HashMap::new(),
        colors: HashMap::new(),
        typographies: HashMap::new(),
        tokens: Tokens::default(),
        components: HashMap::new(),
        mains: HashMap::new(),
        homes: HashMap::new(),
        page: 0,
        nodes: HashMap::with_capacity(count),
        defs: 0,
        layers: 0,
    };
    let mut added = Added::new();
    let objects: HashMap<&str, &str> = names.iter().filter(|n| !n.ends_with(".json")).filter_map(|n| Some((n.strip_prefix("objects/")?.split('.').next()?, n.as_str()))).collect();
    for (f, m) in library("media") {
        if let Some(b) = objects.get(word(m, "mediaId")).and_then(|n| get(n)).filter(|b| !b.is_empty()) {
            let path = kalka_files::asset_path(&b);
            p.pictures.insert((f, word(m, "id")), path.clone());
            added.insert(path, b.into());
        }
    }
    for (i, page) in pages.iter().enumerate() {
        for id in page.shapes.keys() {
            p.homes.entry(id).or_default().push(i)
        }
    }
    p.know_components(library("components"));
    p.read_colors(library("colors"));
    p.read_tokens(library("tokens"));
    p.d.begin("Open");
    p.read_typographies(library("typographies"));
    for (i, page) in pages.iter().enumerate() {
        p.page = i;
        let own = word(&page.about, "name");
        let name = match files.iter().find(|f| f.0 == page.file) {
            Some(f) if files.len() > 1 && !f.1.is_empty() => format!("{} / {own}", f.1),
            _ => own.into(),
        };
        let at = if i == 0 { 0 } else { p.d.add_page(&name) };
        let mut listed = p.d.pages().to_vec();
        listed[at].name = name;
        let body = listed[at].body;
        p.d.set_pages("Open", listed);
        p.add_page(body)
    }
    p.d.commit();
    p.finish();
    let mut d = p.d;
    d.name = name.into();
    d.start_history();
    d.mark_unsaved();
    Ok((d, Folder::default(), added))
}

/// A number, which some files write as a word; one no file means is none.
fn num(v: &Value, usual: f64) -> f64 {
    v.as_f64().or_else(|| v.as_str()?.trim().parse().ok()).filter(|x: &f64| x.abs() < 1e9).unwrap_or(usual)
}
fn on(v: &Value, key: &str) -> bool {
    v[key].as_bool().unwrap_or(false)
}
/// The start of a component's copy, however deep in another.
fn is_copy(n: &Value) -> bool {
    !word(n, "componentId").is_empty() && !on(n, "mainInstance")
}

impl<'f> Penpot<'f> {
    fn shape(&self, id: &str) -> Option<&'f Value> {
        self.pages[self.page].shapes.get(id)
    }
    /// The layers a layer holds, the bottom first.
    fn held(&self, n: &'f Value) -> Vec<&'f Value> {
        items(&n["shapes"]).iter().filter_map(|k| self.shape(k.as_str()?)).collect()
    }
    /// The id a layer of the file has here: its own, but for those that pages share.
    fn id_of(&self, page: usize, id: &str) -> String {
        match self.homes.get(id) {
            Some(h) if h[0] != page => format!("{id}-{page}"),
            _ => id.into(),
        }
    }

    fn add_page(&mut self, body: Id) {
        let Some(root) = self.shape(ROOT) else { return };
        let (mut html, mut places) = (String::new(), vec![]);
        for n in self.held(root) {
            if self.write(n, Up::PAGE, 0, &mut html) {
                places.push(Stand::of(n).corner())
            }
        }
        for (id, [x, y]) in self.d.read_layers(&html).into_iter().zip(places) {
            self.d.set_place(id, x as f32, y as f32);
            self.d.insert(id, body, NONE)
        }
    }

    /// What every element says of its layer.
    fn head(&mut self, n: &'f Value, tag: &str, kind: &str, up: Up, out: &mut String) {
        self.layers += 1;
        out.push('<');
        out.push_str(tag);
        let id = self.id_of(self.page, word(n, "id"));
        put(out, "data-kalka-id", &id);
        let main = self.mains.get(&(self.page, word(n, "id"))).and_then(|c| self.components.get(c));
        put(out, "data-kalka-type", if is_copy(n) { "instance" } else if main.is_some() && kind != "image" { "component" } else { kind });
        let name = match main {
            Some(c) if !c.values.is_empty() => &*c.values,
            Some(c) if !c.name.is_empty() => &*c.name,
            _ => word(n, "name"),
        };
        put(out, "data-kalka-name", if name.is_empty() { "Layer" } else { name });
        if up.copied || is_copy(n) {
            let from = self.source(n, up);
            if !from.is_empty() {
                put(out, "data-kalka-props", &serde_json::json!({ "componentId": from }).to_string())
            }
        }
        if on(n, "blocked") {
            out.push_str(" data-kalka-locked")
        }
        if on(n, "hidden") {
            out.push_str(" hidden")
        }
        self.nodes.insert(id, (self.page, n));
    }

    /// Writes a layer; false for one that is none here.
    fn write(&mut self, n: &'f Value, up: Up<'f>, depth: usize, out: &mut String) -> bool {
        if depth > DEEPEST || self.layers >= MOST_LAYERS || self.nodes.contains_key(&self.id_of(self.page, word(n, "id"))) {
            return false;
        }
        match word(n, "type") {
            "frame" | "group" => self.write_group(n, up, depth, out),
            "text" => {
                self.head(n, "span", "", up, out);
                let mut css = Css::default();
                place(n, up, text::hugs(n, up), false, &mut css);
                self.item(n, up, &mut css);
                self.text_css(n, &mut css);
                self.effects(n, Body::Text, vec![], &mut css);
                put(out, "style", &css.0);
                out.push('>');
                self.write_text(n, out);
                out.push_str("</span>")
            }
            kind @ ("rect" | "circle" | "image") if self.is_box(n) => {
                let picture = if kind == "image" { self.picture(word(&n["metadata"], "id")).map(|p| format!("../{p}")) } else { None };
                let kalka = match kind {
                    "circle" => "ellipse",
                    _ if picture.is_some() => "image",
                    _ => "rectangle",
                };
                self.head(n, if picture.is_some() { "img" } else { "div" }, if picture.is_some() { "" } else { kalka }, up, out);
                let mut css = Css::default();
                place(n, up, [false; 2], picture.is_some(), &mut css);
                self.item(n, up, &mut css);
                match &picture {
                    Some(p) => {
                        put(out, "src", p);
                        css.put("object-fit", "fill")
                    }
                    None => self.fills(n, &mut css),
                }
                self.corners(n, &mut css);
                let rings = self.lines(n, &mut css);
                self.effects(n, Body::Box, rings, &mut css);
                put(out, "style", &css.0);
                out.push_str(if picture.is_some() { ">" } else { "></div>" })
            }
            "rect" | "circle" | "image" | "path" | "bool" => {
                self.head(n, "svg", "", up, out);
                let mut css = Css::default();
                css.put("display", "block");
                css.put("overflow", "visible");
                place(n, up, [false; 2], true, &mut css);
                self.item(n, up, &mut css);
                self.effects(n, Body::Drawing, vec![], &mut css);
                put(out, "style", &css.0);
                self.draw(n, out);
                out.push_str("</svg>")
            }
            "svg-raw" => return self.write_raw(n, up, out),
            _ => return false,
        }
        true
    }

    /// Frames and groups, with what they hold.
    fn write_group(&mut self, n: &'f Value, up: Up<'f>, depth: usize, out: &mut String) {
        let frame = word(n, "type") == "frame";
        let laid = if frame { word(n, "layout") } else { "" };
        self.head(n, "div", if frame { "" } else { "group" }, up, out);
        let mut css = Css::default();
        let mut kids = self.held(n);
        let hug = self.hugs(n, &kids);
        if up.holds(n) != Kind::Free {
            // What it places by hand counts from it.
            css.put("position", "relative")
        }
        if up.kind == Kind::Page && hug[0] {
            // The page would stretch it from side to side.
            css.put("width", "max-content")
        }
        place(n, up, hug, false, &mut css);
        self.item(n, up, &mut css);
        if frame {
            self.fills(n, &mut css);
            self.corners(n, &mut css);
            if !on(n, "showContent") {
                css.put("overflow", "hidden")
            }
        }
        // The bottom layer of a mask is its outline.
        if on(n, "maskedGroup") && !kids.is_empty() {
            let mask = kids.remove(0);
            self.cut(n, mask, &mut css)
        }
        let rings = if frame { self.lines(n, &mut css) } else { vec![] };
        let painted = frame && self.has_ground(n);
        self.effects(n, if painted { Body::Box } else { Body::Drawing }, rings, &mut css);
        self.layout(n, laid, &mut css);
        put(out, "style", &css.0);
        out.push('>');
        let kind = match laid {
            "" => Kind::Free,
            "grid" => Kind::Grid,
            _ if word(n, "layoutFlexDir").starts_with("column") => Kind::Column,
            _ => Kind::Row,
        };
        let copy = is_copy(n);
        let main = self.mains.contains_key(&(self.page, word(n, "id")));
        // CSS has no gap below zero: each but the first goes back by that much instead.
        let under = num(&n["layoutGap"][if kind == Kind::Row { "columnGap" } else { "rowGap" }], 0.0).min(0.0);
        // Where layers overlap, all are to be placed: CSS draws those that are over the others.
        let over = !laid.is_empty() && (under < 0.0 || kids.iter().any(|k| !on(k, "hidden") && (on(k, "layoutItemAbsolute") || geometry::margins(k).iter().any(|m| *m < 0.0))));
        let inside = Up { over, shift: 0.0, base: self.base(n, kind, &kids), kind, stand: Stand::of(n), copied: copy || up.copied && !main, head: if copy { Some(n) } else { up.head }, group: !frame, grows: frame || up.grows && css::stretches(n), of: Some(n) };
        // The first of those in a line is the last of the list, unless it goes backwards.
        if !laid.is_empty() && !word(n, "layoutFlexDir").ends_with("reverse") {
            kids.reverse()
        }
        let mut first = true;
        for k in kids {
            let shift = if first || !matches!(kind, Kind::Row | Kind::Column) { 0.0 } else { under };
            first &= !layout::in_flow(k);
            self.write(k, Up { shift, ..inside }, depth + 1, out);
        }
        out.push_str("</div>")
    }

    /// Cuts a group along the outline of its mask.
    fn cut(&self, n: &Value, mask: &Value, css: &mut Css) {
        let (own, its) = (Stand::of(n), Stand::of(mask));
        let same = its.turn == own.turn && its.size.iter().zip(own.size).all(|(a, b)| (a - b).abs() < 0.5) && its.at.dist(own.at) < 0.5;
        let hollow = if css::paints(mask).is_empty() && matches!(word(mask, "type"), "rect" | "circle" | "path" | "bool") { css::strokes(mask).first().copied() } else { None };
        if same && hollow.is_none() && matches!(word(mask, "type"), "rect" | "circle" | "frame" | "image") {
            css.put("overflow", "hidden");
            return self.corners(mask, css);
        }
        let mut s = shape::outline(mask, &its);
        if let Some(line) = hollow {
            // Only its line is seen, so only what is under this shows.
            let thick = css::widths(line)[0];
            let [far, near] = match word(line, "strokeAlignment") {
                "inner" => [0.0, -thick],
                "outer" => [thick, 0.0],
                _ => [thick / 2.0, -thick / 2.0],
            };
            let mut path = kalka_vector::offset(&s, far, kalka_vector::Corner::Miter);
            path.loops.extend(kalka_vector::offset(&s, near, kalka_vector::Corner::Miter).loops);
            s = kalka_vector::Shape { path, odd: true }
        }
        let path = s.path.through(&own.inside(&its));
        css.put("clip-path", format!("path({}\"{}\")", if s.odd { "evenodd, " } else { "" }, path.write()))
    }

    /// The drawings Penpot keeps as they were imported.
    fn write_raw(&mut self, n: &'f Value, up: Up<'f>, out: &mut String) -> bool {
        let mut drawn = String::new();
        shape::write_raw(&n["content"], 0, &mut drawn);
        if drawn.is_empty() {
            return false;
        }
        self.head(n, "svg", "", up, out);
        let mut css = Css::default();
        css.put("display", "block");
        css.put("overflow", "visible");
        place(n, up, [false; 2], true, &mut css);
        self.item(n, up, &mut css);
        self.effects(n, Body::Drawing, vec![], &mut css);
        put(out, "style", &css.0);
        shape::view(n, out);
        out.push('>');
        out.push_str(&drawn);
        out.push_str("</svg>");
        true
    }

    /// The path in the document of a picture of the file being read.
    fn picture<'s>(&'s self, id: &'s str) -> Option<&'s str> {
        let own = (&*self.pages[self.page].file, id);
        // A page that came with a library keeps the pictures there.
        self.pictures.get(&own).or_else(|| self.pictures.iter().find(|p| p.0.1 == id).map(|p| p.1)).map(String::as_str)
    }
}
