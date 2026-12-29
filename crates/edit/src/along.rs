// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Text that runs along a path: an `<svg>` of type `text`, with the path in its `<defs>` and the words in a
//! `<textPath>`, which browsers lay out by themselves. The official app writes the outline of each letter
//! instead: such a layer is shown as it is, and becomes this once it is typed in.
use crate::drawing::{VIEW, drawn_for, text};
use crate::drawn::{path_in, read_transform, view_of};
use crate::outlines::path_of;
use crate::{Editor, Regular, Sight, regular_of};
use kalka_doc::{Change, Doc, Id, NONE, Name, name, px};
use kalka_style::Said;
use kalka_style::paint::ink;
use kalka_style::props::{self, member, num_of, restyle};
use kalka_style::swell::read_points;
use kalka_vector::{Loop, Matrix, Path, Seg, pt};
use std::sync::LazyLock;

/// What a new one says until it is typed over.
const FIRST_WORDS: &str = "Type something";
const DATA: &str = "textPathData";
static START: LazyLock<Name> = LazyLock::new(|| Name::of("startOffset"));

/// The `<path>` a text runs along.
fn track(d: &Doc, id: Id) -> Option<Id> {
    d.text_path(id)?;
    let defs = d.children(id).find(|k| d.node(*k).tag_name() == name::DEFS)?;
    d.children(defs).find(|k| d.node(*k).tag_name() == name::PATH)
}
/// Whether the official app drew the letters of a text on a path.
pub(crate) fn is_lettered(d: &Doc, id: Id) -> bool {
    d.node(id).tag_name() == name::SVG && d.attr(id, name::KALKA_TYPE) == "text" && d.text_path(id).is_none() && member(d, id, DATA).is_some()
}

/// The size a layer says it has, else the one it was drawn for.
fn size_of(d: &Doc, id: Id) -> Option<(f64, f64)> {
    let was = drawn_for(d, id);
    let one = |n: &str, was: Option<f32>| px(&d.look(id, n)).or(was).filter(|n| *n > 0.0).map(f64::from);
    Some((one("width", was.map(|w| w.0))?, one("height", was.map(|w| w.1))?))
}
/// The path of a layer words can run along, from its corner: a line, or a vector that is one stroke and
/// nothing else.
fn way(d: &Doc, id: Id) -> Option<Path> {
    if !d.is_layer(id) || d.is_joined(id) {
        return None;
    }
    let (w, h) = size_of(d, id)?;
    if regular_of(d, id) == Some(Regular::Line) {
        return Some(Path::one(Loop { segs: vec![Seg::line(pt(0.0, h / 2.0), pt(w, h / 2.0))], closed: false }));
    }
    let k = path_in(d, id)?;
    let says = |what: &str| ink(Said::of(d), k, what);
    let bare = says("fill") == "none" && !matches!(&*says("stroke"), "" | "none");
    let onto = view_of(d, id, w, h) * read_transform(d.attr(k, Name::of("transform")));
    Some(path_of(d, k).through(&onto)).filter(|p| bare && !p.is_empty())
}
/// The path of a text the official app drew, from the corner of its layer, and how far along it the text
/// starts, out of 1.
fn their_way(d: &Doc, id: Id) -> Option<(Path, f64)> {
    let data = member(d, id, DATA)?;
    let room = member(d, id, "textPathBox").unwrap_or_default();
    let n = |v: Option<&serde_json::Value>, or: f64| f64::from(num_of(v, or as f32));
    let of = data.get("normalizedSize");
    let side = |across: bool| {
        let (long, short) = if across { ("width", "x") } else { ("height", "y") };
        let was = n(of.and_then(|o| o.get(short)), 0.0);
        if was > 0.0 { n(room.get(long), was) / was } else { 1.0 }
    };
    let path = read_points(data.get("network")?).through(&(Matrix::moved(n(room.get("x"), 0.0), n(room.get("y"), 0.0)) * Matrix::scale(side(true), side(false))));
    let start = n(data.get("tValue"), 0.0).clamp(0.0, 1.0);
    let (path, start) = if data.get("forward") == Some(&false.into()) { (path.back(), 1.0 - start) } else { (path, start) };
    Some((path, start)).filter(|w| !w.0.is_empty())
}

/// Two paths of one name are one to a browser: each is called after its layer.
fn path_name(d: &mut Doc, id: Id) -> String {
    if d.attr(id, name::KALKA_ID).is_empty() {
        let own = d.fresh_id();
        d.set_attr(id, name::KALKA_ID, &own)
    }
    format!("path-{}", d.attr(id, name::KALKA_ID))
}
/// Fills a layer with a path and the words along it, in place of what it held.
fn lay(d: &mut Doc, id: Id, path: &Path, start: f64, words: &str) {
    for k in d.children(id).collect::<Vec<_>>() {
        d.remove(k)
    }
    let part = |d: &mut Doc, tag: &str, up: Id| {
        let k = d.create(tag);
        d.remove_attr(k, name::KALKA_ID);
        d.insert(k, up, NONE);
        k
    };
    let defs = part(d, "defs", id);
    let line = part(d, "path", defs);
    let holder = part(d, "text", id);
    let along = part(d, "textpath", holder);
    let called = path_name(d, id);
    d.set_attr(line, name::ID, &called);
    d.set_attr(line, Name::of("d"), &path.write());
    d.set_attr(holder, Name::of("fill"), "currentColor");
    d.set_attr(along, name::HREF, &format!("#{called}"));
    if start > 0.0 {
        d.set_attr(along, *START, &format!("{}%", text(start * 100.0)))
    }
    let run = d.create_text(words);
    d.insert(run, along, NONE);
    for n in ["viewbox", "preserveAspectRatio", "preserveaspectratio", "width", "height"] {
        d.remove_attr(id, Name::of(n))
    }
    if let Some((w, h)) = size_of(d, id) {
        d.set_attr(id, *VIEW, &format!("0 0 {} {}", text(w), text(h)))
    }
}
/// Has a text the official app drew be words again. Inside a step that is open.
pub(crate) fn free_letters(d: &mut Doc, id: Id) {
    let Some((path, start)) = their_way(d, id).filter(|_| is_lettered(d, id)) else { return };
    let words = member(d, id, "text").and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default();
    let drawn = d.walk(id).find(|k| d.node(*k).tag_name() == name::PATH);
    if let Some(k) = drawn.filter(|_| d.look(id, "color").is_empty()) {
        let paint = ink(Said::of(d), k, "fill");
        if !matches!(&*paint, "" | "none") {
            restyle(d, id, &[("color", &paint)])
        }
    }
    lay(d, id, &path, start, &words);
    props::set(d, id, [(DATA, None), ("textPathBox", None), ("derivedTextGlyphs", None), ("text", None)])
}

/// A path follows the size of its layer, the letters keeping theirs, and the name of its own layer.
pub(crate) fn tend(d: &mut Doc, changes: &[Change]) {
    let mut all: Vec<Id> = vec![];
    for c in changes {
        match *c {
            Change::Attr(id, name::STYLE | name::CLASS) => all.extend(Some(id).filter(|i| d.text_path(*i).is_some())),
            Change::Inserted { node, .. } => all.extend(d.walk(node).filter(|i| d.text_path(*i).is_some())),
            _ => {}
        }
    }
    all.sort_unstable();
    all.dedup();
    for id in all {
        let (Some(line), Some(along)) = (track(d, id), d.text_path(id)) else { continue };
        if d.page_of(id).is_none() {
            continue;
        }
        let called = path_name(d, id);
        if d.attr(line, name::ID) != called {
            d.set_attr(line, name::ID, &called);
            d.set_attr(along, name::HREF, &format!("#{called}"))
        }
        let (Some(was), Some((w, h))) = (drawn_for(d, id), size_of(d, id)) else { continue };
        let was = (f64::from(was.0), f64::from(was.1));
        if was.0 > 0.0 && was.1 > 0.0 && ((was.0 - w).abs() > 0.01 || (was.1 - h).abs() > 0.01) {
            let to = path_of(d, line).through(&Matrix::scale(w / was.0, h / was.1)).write();
            d.set_attr(line, Name::of("d"), &to);
            d.set_attr(id, *VIEW, &format!("0 0 {} {}", text(w), text(h)))
        }
    }
}

impl Editor {
    /// The layer the Text tool would write along at a point of the canvas.
    pub fn way_at(&self, s: &impl Sight, at: (f32, f32)) -> Option<Id> {
        self.layer_at(s, at.0, at.1, true).filter(|i| self.may_change(*i) && way(&self.doc, *i).is_some())
    }
    /// Puts words along a layer, in its place, and starts typing them.
    pub(crate) fn write_along(&mut self, s: &impl Sight, id: Id) {
        let Some(h) = self.hold(s, id) else { return };
        self.doc.commit();
        let steps = self.doc.steps();
        self.doc.begin("Text on path");
        self.hold_sizes(s, &h);
        let Some(path) = way(&self.doc, id) else { return self.doc.cancel() };
        let d = &mut self.doc;
        d.set_attr(id, name::KALKA_TYPE, "text");
        for n in [name::KALKA_NAME, name::KALKA_PROPS] {
            d.remove_attr(id, n)
        }
        restyle(d, id, &[("overflow", "visible"), ("font-family", "Inter"), ("font-size", "16px"), ("color", "#000000")]);
        lay(d, id, &path, 0.0, FIRST_WORDS);
        self.doc.commit();
        self.write_new(id, steps)
    }
}
