// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Opens `.sketch` files, as Sketch writes them since its version 43: an archive of JSON, a file for each
//! page. Layers come out as HTML and CSS, symbols as components, their instances with what each changes,
//! swatches as variables and shared styles as styles.
mod css;
mod layout;
mod library;
mod parts;
mod shape;
mod text;

#[cfg(test)]
mod tests;

use css::{Body, Kind, Up, frame, place};
use kalka_doc::{Doc, Id, NONE, Name};
use kalka_foreign::{Css, items, num, on, put, px, word};
use kalka_files::{Added, Bad, Folder, Index, is_zip};
use library::Shared;
use parts::Use;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::Cursor;

/// How deep layers may nest, and how many there may be: a file can have instances of instances that
/// multiply without end.
const DEEPEST: usize = 100;
const MOST_LAYERS: usize = 400_000;

/// The mark of a layer just written: its place in `nodes`.
const MARK: &str = "data-sketch";

struct Sketch<'f> {
    d: Doc,
    /// Where each picture is now, by what the file calls it, and how large the repeated ones are.
    pictures: HashMap<String, String>,
    sizes: HashMap<String, [f64; 2]>,
    /// The families of fonts, by the PostScript names of their faces.
    fonts: HashMap<&'f str, String>,
    swatches: HashMap<&'f str, (String, [f64; 4])>,
    styles: HashMap<&'f str, &'f Value>,
    shared: HashMap<&'f str, Shared>,
    /// The symbols by the id their instances have for them, and those shown in other sizes than theirs.
    symbols: HashMap<&'f str, &'f Value>,
    resized: HashSet<&'f str>,
    /// The layers written so far, and what each layer of the document was in the file.
    nodes: Vec<&'f Value>,
    origin: HashMap<Id, &'f Value>,
    /// Artboards and symbols, by their id in the file.
    boards: HashMap<&'f str, Id>,
    uses: Vec<Use<'f>>,
    /// The symbol being written.
    inside: &'f str,
    defs: usize,
    layers: usize,
}

/// Opens a file as a new document, not saved anywhere yet.
pub fn read(name: &str, bytes: &[u8]) -> Result<(Doc, Folder, Added), Bad> {
    let bad = |s: &str| Err(Bad(s.into()));
    if !is_zip(bytes) {
        return bad("This file is not a Sketch document, or it is from before Sketch 43: save it again with a newer Sketch.");
    }
    let mut r = Cursor::new(bytes);
    let mut archive = Index::open(&mut r)?;
    archive.enter("document.json");
    let mut get = |file: &str| archive.read(&mut r, file);
    let mut json = |file: &str| get(file).and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    let Some(document) = json("document.json") else { return bad("This file holds no Sketch document.") };
    let pages: Vec<Value> = items(&document["pages"]).iter().filter_map(|p| if p["_ref"].is_string() { json(&format!("{}.json", word(p, "_ref"))) } else { Some(p.clone()) }).collect();
    if pages.is_empty() {
        return bad("This file holds no Sketch document.");
    }

    let mut s = Sketch {
        d: kalka_files::blank(),
        pictures: HashMap::new(),
        sizes: HashMap::new(),
        fonts: HashMap::new(),
        swatches: HashMap::new(),
        styles: HashMap::new(),
        shared: HashMap::new(),
        symbols: HashMap::new(),
        resized: HashSet::new(),
        nodes: vec![],
        origin: HashMap::new(),
        boards: HashMap::new(),
        uses: vec![],
        inside: "",
        defs: 0,
        layers: 0,
    };
    let mut added = Added::new();
    for image in pages.iter().chain([&document]).flat_map(pictures) {
        let called = word(image, "_ref");
        if s.pictures.contains_key(called) {
            continue;
        }
        let inside = || word(&image["data"], "_data");
        // Older files leave out the ending.
        let found = if inside().is_empty() { get(called).or_else(|| get(&format!("{called}.png"))) } else { decode(inside()) };
        if let Some(b) = found.filter(|b| !b.is_empty()) {
            let path = kalka_files::asset_path(&b);
            if let Some((w, h)) = image::ImageReader::new(Cursor::new(&b)).with_guessed_format().ok().and_then(|r| r.into_dimensions().ok()) {
                s.sizes.insert(called.into(), [w, h].map(f64::from));
            }
            s.pictures.insert(called.into(), path.clone());
            added.insert(path, b.into());
        }
    }
    for f in items(&document["fontReferences"]) {
        for face in items(&f["postscriptNames"]).iter().filter_map(Value::as_str) {
            s.fonts.insert(face, word(f, "fontFamilyName").into());
        }
    }
    // The symbols of libraries that the file has a copy of have no page: they get one for each library.
    let mut libraries: Vec<(&str, Vec<&Value>)> = vec![];
    for f in items(&document["foreignSymbols"]).iter().filter(|f| f["symbolMaster"].is_object()) {
        let from = word(f, "sourceLibraryName");
        match libraries.iter_mut().find(|l| l.0 == from) {
            Some(l) => l.1.push(&f["symbolMaster"]),
            None => libraries.push((from, vec![&f["symbolMaster"]])),
        }
    }
    let all: Vec<(&str, Vec<&Value>)> = pages.iter().map(|p| (word(p, "name"), items(&p["layers"]).iter().collect())).chain(libraries).collect();
    s.know_symbols(all.iter().flat_map(|p| p.1.iter().copied()));

    kalka_parts::watch(&mut s.d);
    s.read_swatches(&document);
    s.d.begin("Open");
    s.read_styles(&document);
    let mut bodies = vec![];
    for (i, (name, layers)) in all.iter().enumerate() {
        let name = if name.is_empty() { "Library" } else { name };
        let at = if i == 0 { 0 } else { s.d.add_page(name) };
        let mut listed = s.d.pages().to_vec();
        listed[at].name = name.into();
        bodies.push(listed[at].body);
        s.d.set_pages("Open", listed);
        s.add_page(layers, bodies[i], i >= pages.len())
    }
    for (at, n) in s.origin.clone() {
        if word(n, "_class") != "symbolInstance" {
            s.share(n, at);
            s.lead(n, at)
        }
    }
    s.d.commit();
    s.fill();
    if s.layers >= MOST_LAYERS {
        return bad("This file has too many layers to open.");
    }
    s.start_flows();
    let mut d = s.d;
    d.name = name.into();
    d.start_history();
    d.mark_unsaved();
    Ok((d, Folder::default(), added))
}

fn decode(base64: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(base64).ok()
}

/// All that refers to a picture.
fn pictures(v: &Value) -> Vec<&Value> {
    let (mut todo, mut out) = (vec![v], vec![]);
    while let Some(v) = todo.pop() {
        match v {
            Value::Array(a) => todo.extend(a),
            Value::Object(_) if word(v, "_ref_class") == "MSImageData" => out.push(v),
            Value::Object(o) => todo.extend(o.values()),
            _ => {}
        }
    }
    out
}

/// `{0.5, 1}`, as Sketch writes a point.
fn pair(s: &str, usual: [f64; 2]) -> [f64; 2] {
    let mut all = s.trim_matches(['{', '}', ' ']).split(',').map(|x| x.trim().parse::<f64>().ok().filter(|x| x.abs() < 1e9));
    match (all.next().flatten(), all.next().flatten()) {
        (Some(x), Some(y)) => [x, y],
        _ => usual,
    }
}

/// Frames of any kind: they cut what they hold, and have a ground.
fn is_frame(n: &Value) -> bool {
    matches!(word(n, "_class"), "artboard" | "symbolMaster") || num(&n["groupBehavior"], 0.0) > 0.0
}

impl<'f> Sketch<'f> {
    /// Puts layers on a page. `in_rows`: they have no place of their own there.
    fn add_page(&mut self, layers: &[&'f Value], body: Id, in_rows: bool) {
        const APART: f64 = 80.0;
        let (mut html, mut places) = (String::new(), vec![]);
        let (mut x, mut y, mut high) = (0.0, 0.0, 0.0f64);
        for n in self.write_kids(layers, Up::PAGE, 0, &mut html) {
            let [ax, ay, w, h] = frame(n);
            if in_rows {
                if x > 0.0 && x + w > 4000.0 {
                    (x, y, high) = (0.0, y + high + APART, 0.0)
                }
                places.push([x, y]);
                x += w + APART;
                high = high.max(h)
            } else {
                places.push([ax, ay])
            }
        }
        for (id, [x, y]) in self.d.read_layers(&html).into_iter().zip(places) {
            self.d.set_place(id, x as f32, y as f32);
            self.d.insert(id, body, NONE);
            self.know(id)
        }
    }

    /// Remembers what the layers just read are in the file.
    fn know(&mut self, top: Id) {
        let mark = Name::of(MARK);
        for id in self.d.walk(top).collect::<Vec<_>>() {
            let Some(n) = self.d.node(id).attr(mark).and_then(|i| self.nodes.get(i.parse::<usize>().ok()?)).copied() else { continue };
            self.d.remove_attr(id, mark);
            self.origin.insert(id, n);
            match word(n, "_class") {
                "symbolInstance" => {
                    if let Some(u) = self.uses.iter_mut().find(|u| u.at.is_none() && std::ptr::eq(u.node, n)) {
                        u.at = Some(id)
                    }
                }
                "artboard" | "symbolMaster" | "group" => {
                    self.boards.insert(word(n, "do_objectID"), id);
                }
                _ => {}
            }
        }
    }

    /// Writes layers, the bottom first; gives those that are elements of their own here. A mask holds
    /// those it cuts: the ones over it, up to one that breaks the chain.
    fn write_kids(&mut self, kids: &[&'f Value], up: Up, depth: usize, out: &mut String) -> Vec<&'f Value> {
        let mut done = vec![];
        let mut i = 0;
        while i < kids.len() {
            let n = kids[i];
            i += 1;
            let cuts = on(n, "hasClippingMask", false) && on(n, "isVisible", true) && shape::is_shape(word(n, "_class"));
            let held = if cuts { kids[i..].iter().position(|k| on(k, "shouldBreakMaskChain", false)).unwrap_or(kids.len() - i) } else { 0 };
            let written = if held > 0 { self.write_mask(n, &kids[i..i + held], up, depth, out) } else { self.write(n, up, depth, out) };
            i += held;
            if written {
                done.push(n)
            }
        }
        done
    }

    /// What every element says of its layer.
    fn head(&mut self, n: &'f Value, tag: &str, kind: &str, out: &mut String) {
        self.layers += 1;
        out.push('<');
        out.push_str(tag);
        put(out, MARK, &self.nodes.len().to_string());
        self.nodes.push(n);
        put(out, "data-kalka-id", word(n, "do_objectID"));
        put(out, "data-kalka-type", kind);
        put(out, "data-kalka-name", if word(n, "name").is_empty() { "Layer" } else { word(n, "name") });
        if on(n, "isLocked", false) {
            out.push_str(" data-kalka-locked")
        }
        if !on(n, "isVisible", true) {
            out.push_str(" hidden")
        }
    }

    /// Writes a layer; false for one that is none here, such as a slice.
    fn write(&mut self, n: &'f Value, up: Up, depth: usize, out: &mut String) -> bool {
        let class = word(n, "_class");
        let leads = !word(&n["flow"], "destinationArtboardID").is_empty();
        if depth > DEEPEST || self.layers >= MOST_LAYERS || matches!(class, "" | "slice") || class == "MSImmutableHotspotLayer" && !leads {
            return false;
        }
        match class {
            "symbolInstance" => self.write_use(n, up, out),
            "text" | "bitmap" | "MSImmutableHotspotLayer" => {
                let (tag, kind) = if class == "text" { ("span", "") } else if self.is_picture(n) { ("img", "") } else { ("div", "rectangle") };
                self.head(n, tag, kind, out);
                self.write_leaf(n, up, out)
            }
            c if shape::is_shape(c) => {
                let (tag, kind) = match self.boxed(n) {
                    Some(shape::Plain::Rectangle(_)) => ("div", "rectangle"),
                    Some(shape::Plain::Ellipse) => ("div", "ellipse"),
                    None => ("svg", ""),
                };
                self.head(n, tag, kind, out);
                self.write_leaf(n, up, out)
            }
            _ => self.write_group(n, up, depth, out),
        }
        true
    }

    /// Whether a bitmap is a picture and nothing more, as `<img>` shows it.
    fn is_picture(&self, n: &Value) -> bool {
        word(n, "_class") == "bitmap" && css::shown(&n["style"], "fills").next().is_none() && self.picture(&n["image"]).is_some()
    }
    /// The box a shape is, when CSS has all it is drawn with.
    fn boxed(&self, n: &Value) -> Option<shape::Plain> {
        let lines = css::borders(&n["style"]);
        shape::plain(n).filter(|_| lines.iter().all(|b| css::fill_type(b) == css::Fill::Color))
    }

    /// The rest of an element that holds no layers, whose tag is open.
    fn write_leaf(&mut self, n: &Value, up: Up, out: &mut String) {
        let (class, style, [_, _, w, h]) = (word(n, "_class"), &n["style"], frame(n));
        let mut css = Css::default();
        if class == "text" {
            place(n, up, text::hugs(n, !matches!(up.kind, Kind::Free)), false, &mut css);
            layout::stretch(n, up.kind == Kind::Row, &mut css);
            self.text_css(n, &mut css);
            self.effects(style, Body::Text, vec![], &mut css);
            put(out, "style", &css.0);
            out.push('>');
            self.write_text(n, out);
            return out.push_str("</span>");
        }
        if self.is_picture(n) {
            put(out, "src", &format!("../{}", self.picture(&n["image"]).unwrap_or("")));
            place(n, up, [false; 2], true, &mut css);
            css.put("object-fit", "fill");
            let rings = self.lines(style, &mut css);
            self.effects(style, Body::Box, rings, &mut css);
            put(out, "style", &css.0);
            return out.push('>');
        }
        let plain = if shape::is_shape(class) { self.boxed(n) } else { Some(shape::Plain::Rectangle([0.0; 4])) };
        let Some(plain) = plain else {
            shape::box_css(&mut css);
            place(n, up, [false; 2], true, &mut css);
            self.effects(style, Body::Drawing, vec![], &mut css);
            put(out, "style", &css.0);
            self.draw(n, up.grows, out);
            return out.push_str("</svg>");
        };
        place(n, up, [false; 2], false, &mut css);
        layout::stretch(n, up.kind == Kind::Row, &mut css);
        self.box_css(n, &plain, [w, h], &mut css);
        put(out, "style", &css.0);
        out.push_str("></div>")
    }
    /// What a plain shape is painted with. A bitmap with fills has them over its picture.
    fn box_css(&self, n: &Value, plain: &shape::Plain, size: [f64; 2], css: &mut Css) {
        let style = &n["style"];
        if word(n, "_class") == "bitmap" && !on(n, "fillReplacesImage", false) {
            let mut all = style.clone();
            let under = serde_json::json!({ "fillType": 4, "patternFillType": 2, "image": n["image"] });
            if let Some(f) = all.get_mut("fills").and_then(Value::as_array_mut) {
                f.insert(0, under)
            }
            self.fills(&all, size, css)
        } else {
            self.fills(style, size, css)
        }
        let rings = self.lines(style, css);
        self.corners(plain, css);
        self.effects(style, Body::Box, rings, css)
    }

    fn write_group(&mut self, n: &'f Value, up: Up, depth: usize, out: &mut String) {
        let [_, _, w, h] = frame(n);
        let master = word(n, "_class") == "symbolMaster";
        let laid = layout::laid(n);
        self.head(n, "div", if master { "component" } else if is_frame(n) || laid.is_some() { "" } else { "group" }, out);
        let mut css = Css::default();
        let hug = laid.as_ref().map_or([false; 2], |l| l.hug);
        if up.kind == Kind::Page && hug[0] {
            // The page would stretch it from side to side, and hold `fit-content` back.
            css.put("width", "max-content")
        }
        place(n, up, hug, false, &mut css);
        if hug != [false; 2] {
            css::hold_end(n, n, hug, up, &mut css)
        }
        if up.kind != Kind::Free {
            layout::stretch(n, up.kind == Kind::Row, &mut css);
            if up.kind == Kind::Page {
                css.put("position", "relative")
            }
        }
        let style = &n["style"];
        let painted = is_frame(n);
        if painted {
            let ground = &n["backgroundColor"];
            // Artboards are white unless they say otherwise. What a symbol keeps to itself is not in its instances.
            let kept = master && on(n, "hasBackgroundColor", false) && !on(n, "includeBackgroundColorInInstance", true);
            if kept {
            } else if css::shown(style, "fills").next().is_some() {
                self.fills(style, [w, h], &mut css)
            } else if on(n, "hasBackgroundColor", false) {
                css.put("background-color", self.color(ground, 1.0))
            } else if word(n, "_class") == "artboard" {
                css.put("background-color", "#ffffff")
            }
            let radii = items(&style["corners"]["radii"]);
            if let [a, b, c, d] = radii {
                self.corners(&shape::Plain::Rectangle([a, b, c, d].map(|r| num(r, 0.0))), &mut css)
            }
            if !master && (up.kind == Kind::Page || word(n, "_class") == "artboard") {
                css.put("overflow", "hidden")
            }
        }
        let rings = if painted { self.lines(style, &mut css) } else { vec![] };
        self.effects(style, if painted { Body::Box } else { Body::Drawing }, rings, &mut css);
        if let Some(l) = &laid {
            css.0.push_str("; ");
            css.0.push_str(l.css())
        }
        put(out, "style", &css.0);
        out.push('>');
        let was = self.inside;
        if master {
            self.inside = word(n, "symbolID")
        }
        let inside = Up { kind: Kind::Free, from: [0.0; 2], size: [w, h], grows: if master { self.resized.contains(self.inside) } else { up.grows } };
        match laid {
            Some(l) => {
                let line = Up { kind: l.kind(), ..inside };
                // A ground is as large as what the others make of it.
                let ground = Up { grows: true, ..inside };
                self.write_kids(&l.under, ground, depth + 1, out);
                for spot in &l.line {
                    let at = out.len();
                    if let [one] = spot.held[..] {
                        self.write(one, line, depth + 1, out);
                    } else {
                        // Several share the place: they stand by hand in a group of their own.
                        let [x, y, w, h] = spot.area;
                        out.push_str("<div data-kalka-type=\"group\" data-kalka-name=\"Group\"");
                        put(out, "style", &format!("width: {}; height: {}; position: relative; flex-shrink: 0", px(w), px(h)));
                        out.push('>');
                        self.write_kids(&spot.held, Up { from: [x, y], size: [w, h], ..inside }, depth + 1, out);
                        out.push_str("</div>")
                    }
                    if !spot.margin.is_empty()
                        && let Some(i) = out[at..].find(" style=\"")
                    {
                        out.insert_str(at + i + 8, &format!("{}; ", spot.margin))
                    }
                }
                self.write_kids(&l.over, ground, depth + 1, out);
            }
            None => {
                let kids: Vec<&Value> = items(&n["layers"]).iter().collect();
                self.write_kids(&kids, inside, depth + 1, out);
            }
        }
        self.inside = was;
        out.push_str("</div>")
    }

    /// Writes a mask with the layers it cuts inside.
    fn write_mask(&mut self, n: &'f Value, held: &[&'f Value], up: Up, depth: usize, out: &mut String) -> bool {
        if depth > DEEPEST || self.layers >= MOST_LAYERS {
            return false;
        }
        let [x, y, w, h] = frame(n);
        let mut css = Css::default();
        let inside = Up { kind: Kind::Free, from: [x, y], size: [w, h], grows: up.grows };
        let moved = num(&n["rotation"], 0.0) != 0.0 || shape::flips(n) != [1.0, 1.0];
        if let Some(plain) = self.boxed(n).filter(|_| !moved) {
            self.head(n, "div", "", out);
            place(n, up, [false; 2], false, &mut css);
            self.box_css(n, &plain, [w, h], &mut css);
            css.put("overflow", "hidden");
            put(out, "style", &css.0);
            out.push('>')
        } else {
            // The mask itself is drawn, then the others over it, all cut along its outline.
            let mut cut = shape::standing(n);
            cut.path = cut.path.through(&kalka_vector::Matrix::moved(-x, -y));
            out.push_str("<div data-kalka-type=\"group\"");
            put(out, "data-kalka-name", word(n, "name"));
            for (k, v) in [("width", w), ("height", h)] {
                css.put(k, px(v))
            }
            if up.kind == Kind::Free {
                css.put("position", "absolute");
                css.put("left", px(x - up.from[0]));
                css.put("top", px(y - up.from[1]))
            } else {
                css.put("position", "relative")
            }
            css.put("clip-path", format!("path({}\"{}\")", if cut.odd { "evenodd, " } else { "" }, cut.path.write()));
            put(out, "style", &css.0);
            out.push('>');
            self.write(n, inside, depth + 1, out);
        }
        self.write_kids(held, inside, depth + 1, out);
        out.push_str("</div>");
        true
    }
}
