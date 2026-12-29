// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Opens `.pen` files, as pen.dev writes them, which was called Pencil: JSON, a tree of nodes that name their own types. Layers
//! come out as HTML and CSS, its reusable nodes as components, its `ref`s as their instances, and its
//! variables as a collection for each of its themes, with a mode for each choice.
mod css;
mod fresh;
mod icon;
mod parts;
mod shape;
mod variables;

#[cfg(test)]
mod tests;

use css::{Around, Css};
use kalka_doc::{Doc, Id, NONE, escape_attr, escape_text};
use kalka_files::{Added, Bad, Folder};
use parts::Use;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Component, Path};
use variables::Known;

/// How deep layers may nest, and how many there may be: a file can have instances of instances that
/// multiply without end.
const DEEPEST: usize = 100;
const MOST_LAYERS: usize = if cfg!(test) { 60_000 } else { 400_000 };
/// The most a picture may weigh.
const MOST_BYTES: u64 = 64 << 20;

/// What gives the pictures a file names, by the paths it has for them.
type Get<'a> = &'a dyn Fn(&str) -> Option<Vec<u8>>;
/// What gives the drawings of icons, by their names, such as `lucide:heart`: those it has, clean.
type Draw<'a> = &'a dyn Fn(Vec<String>) -> HashMap<String, String>;

struct Pen {
    d: Doc,
    /// Where each picture is now, by the path the file has for it.
    pictures: HashMap<String, String>,
    known: HashMap<String, Known>,
    axes: Vec<variables::Axis>,
    uses: Vec<Use>,
    icons: HashMap<String, String>,
    layers: usize,
}

/// Opens a file as a new document, not saved anywhere yet. `get` gives the files beside it.
pub fn read(name: &str, bytes: &[u8], get: Get, draw: Draw) -> Result<(Doc, Folder, Added), Bad> {
    let Ok(all) = serde_json::from_slice::<Value>(bytes) else { return Err(Bad("This file is not a pen.dev document: it is not valid JSON.".into())) };
    let Some(all) = fresh::ready(all, get) else { return Err(Bad("This file is not a pen.dev document: it has no layers.".into())) };
    let mut p = Pen { d: kalka_files::blank(), pictures: HashMap::new(), known: HashMap::new(), axes: vec![], uses: vec![], icons: HashMap::new(), layers: 0 };
    let mut added = Added::new();
    for url in pictures(all.pages.iter().flat_map(|p| &p.1).collect()) {
        if let Some(b) = get(url).filter(|b| !b.is_empty()) {
            let path = kalka_files::asset_path(&b);
            p.pictures.insert(url.into(), path.clone());
            added.insert(path, b.into());
        }
    }
    p.read_variables(&all.variables, &all.themes);
    p.icons = draw(p.icons_of(all.pages.iter().flat_map(|p| &p.1).collect()));
    kalka_parts::watch(&mut p.d);
    p.d.begin("Open");
    for (i, (name, kids)) in all.pages.iter().enumerate() {
        let at = if i == 0 { 0 } else { p.d.add_page(name) };
        let mut pages = p.d.pages().to_vec();
        pages[at].name = name.as_str().into();
        p.d.set_pages("Open", pages);
        let body = p.d.pages()[at].body;
        p.add(kids, body, Around::Page)
    }
    p.d.commit();
    p.declare_slots(&all.slots);
    p.fill();
    for set in &all.sets {
        if let Some(id) = p.d.by_kalka_id(set) {
            kalka_parts::combine(&mut p.d, id);
        }
    }
    if p.layers >= MOST_LAYERS {
        return Err(Bad("This file has too many layers to open.".into()));
    }
    p.d.name = name.into();
    p.d.start_history();
    p.d.mark_unsaved();
    Ok((p.d, Folder::default(), added))
}

/// Opens a file of this computer. The pictures it may use are those in its own folder.
pub fn from_file(path: &Path, draw: Draw) -> Result<(Doc, Folder, Added), Bad> {
    let bytes = kalka_here::fs::read(path).map_err(|e| Bad(e.to_string()))?;
    let folder = path.parent().and_then(|p| kalka_here::fs::canonicalize(if p.as_os_str().is_empty() { Path::new(".") } else { p }).ok());
    let get = |file: &str| {
        let inside = !file.contains(['\\', ':', '\0']) && Path::new(file).components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
        // A link out of the folder leads nowhere.
        let folder = folder.as_ref().filter(|_| inside)?;
        let p = kalka_here::fs::canonicalize(&folder.join(file)).ok().filter(|p| p.starts_with(folder))?;
        kalka_here::fs::metadata(&p).is_ok_and(|m| m.is_file() && m.len() <= MOST_BYTES).then(|| kalka_here::fs::read(p).ok())?
    };
    read(&path.file_stem().unwrap_or_default().to_string_lossy(), &bytes, &get, draw)
}

/// The paths of the pictures a file is painted with.
fn pictures(mut todo: Vec<&Value>) -> Vec<&str> {
    let mut out = vec![];
    while let Some(v) = todo.pop() {
        match v {
            Value::Array(a) => todo.extend(a),
            Value::Object(o) if word(v, "type") == "image" && o.contains_key("url") => out.push(word(v, "url")),
            Value::Object(o) => todo.extend(o.values()),
            _ => {}
        }
    }
    out.sort_unstable();
    out.dedup();
    out
}

fn word<'v>(n: &'v Value, name: &str) -> &'v str {
    n[name].as_str().unwrap_or("")
}
/// The items of a list, or the one value there is.
fn each(v: &Value) -> &[Value] {
    match v {
        Value::Null => &[],
        Value::Array(a) => a,
        one => std::slice::from_ref(one),
    }
}
/// The first of two words that says something.
fn or<'s>(a: &'s str, b: &'s str) -> &'s str {
    if a.is_empty() { b } else { a }
}

fn put(out: &mut String, name: &str, value: &str) {
    if !value.is_empty() {
        out.push(' ');
        out.push_str(name);
        out.push_str("=\"");
        escape_attr(out, value);
        out.push('"')
    }
}

/// The mark of a `ref` until its instance takes its place.
const REF: &str = "data-pen-ref";

impl Pen {
    /// Puts nodes last in a layer.
    fn add(&mut self, nodes: &[Value], parent: Id, around: Around) {
        let mut html = String::new();
        let first = self.uses.len();
        let mut placed = vec![];
        for n in nodes {
            if self.write(n, around, 0, &mut html) {
                placed.push(self.corner(n).0.map(|v| v as f32))
            }
        }
        let new = self.d.read_layers(&html);
        self.draw_icons(&new);
        for (i, id) in new.into_iter().enumerate() {
            if let Around::Page = around {
                self.d.set_place(id, placed[i][0], placed[i][1])
            }
            self.d.insert(id, parent, NONE);
            if self.uses.len() > first {
                self.know_uses(id)
            }
        }
    }

    /// Writes a node; false for one that is no layer.
    fn write(&mut self, n: &Value, around: Around, depth: usize, out: &mut String) -> bool {
        let kind = word(n, "type");
        // Notes to pen.dev's agent or between people are no part of the design.
        if matches!(kind, "" | "prompt" | "context" | "note") || depth > DEEPEST || self.layers >= MOST_LAYERS {
            return false;
        }
        self.layers += 1;
        let icon = self.icon(n);
        let drawn = shape::is_drawn(n) || icon.is_some();
        let words = css::is_words(kind) && !drawn;
        let tag = if drawn { "svg" } else if words { "span" } else { "div" };
        out.push('<');
        out.push_str(tag);
        put(out, "data-kalka-id", word(n, "id"));
        let is_component = n["reusable"] == true && !words && !drawn;
        put(out, "data-kalka-type", if is_component { "component" } else if !drawn && matches!(kind, "ellipse" | "rectangle") { kind } else { "" });
        put(out, "data-kalka-name", or(word(n, "name"), or(word(n, "iconFontName"), kind)));
        for (name, mode) in self.modes_of(n) {
            put(out, &name, &mode)
        }
        if *self.plain(&n["enabled"]) == false {
            out.push_str(" hidden")
        }
        put(out, "style", &self.css_of(n, kind, around).0);
        if kind == "ref" {
            put(out, REF, &self.uses.len().to_string());
            self.uses.push(Use::new(n));
            out.push_str("></div>")
        } else if let Some((name, _)) = icon {
            put(out, icon::WAITS, name);
            out.push_str("></svg>")
        } else if words {
            out.push('>');
            self.write_words(n, out);
            out.push_str("</span>")
        } else if drawn {
            self.draw(n, out);
            out.push_str("</svg>")
        } else {
            out.push('>');
            let inside = Around::of(n);
            for k in each(&n["children"]) {
                self.write(k, inside, depth + 1, out);
            }
            out.push_str("</div>")
        }
        true
    }

    /// The words of a text, or an icon's name, which its font draws as the icon.
    fn write_words(&self, n: &Value, out: &mut String) {
        if word(n, "type") == "icon_font" {
            return escape_text(out, word(n, "iconFontName"));
        }
        for run in each(&n["content"]) {
            if let Some(s) = run.as_str() {
                escape_text(out, &self.said(s));
                continue;
            }
            let mut css = Css::default();
            self.run_css(run, &mut css);
            out.push_str("<span");
            put(out, "style", &css.0);
            out.push('>');
            escape_text(out, &self.said(word(run, "content")));
            out.push_str("</span>")
        }
    }
}
