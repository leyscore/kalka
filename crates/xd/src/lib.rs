// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Adobe XD's `.xd` files. A file is an archive with a JSON file for each artboard, one for what is on no
//! artboard, and one for what they share. It draws much as SVG does, bottom first: each layer has a matrix
//! from its own corner to that of what it is in. Here each is an element: a plain box is one of HTML with
//! its CSS, any other shape an SVG. The file has every layer of its copies; what they changed is found by
//! comparing them with their component.
//!
//! Adobe has not described the format: it was read from files made with it, and checked against the
//! pictures those hold of themselves.
mod css;
mod parts;
mod shape;
#[cfg(test)]
mod tests;
mod text;
mod tree;

use css::{Body, Long, Up, place};
use kalka_doc::{Doc, Id, NONE};
use kalka_files::{Added, Bad, Folder, Index, is_zip};
use kalka_foreign::{Css, num, on, put, px, word};
use kalka_vector::{Matrix, Shape};
use serde_json::Value;
use std::collections::HashMap;
use std::io::Cursor;
use tree::{Layer, MOST_LAYERS, Part, Tree, about, held};

/// Where a page of an archive keeps what is drawn.
const DRAWN: &str = "graphics/graphicContent.agc";
const SHARED: &str = "resources/graphics/graphicContent.agc";
/// Between the components of a page of them.
const APART: f64 = 80.0;

struct Xd<'f> {
    d: Doc,
    /// The path in the document of each picture, by its name in the file.
    pictures: HashMap<String, String>,
    /// What the file keeps for all: gradients, and the library.
    resources: &'f Value,
    /// The variables by their colour.
    colors: HashMap<[u8; 4], String>,
    /// The styles of texts, with what each says.
    typefaces: Vec<(Id, String)>,
    /// The ids here of the components by those of their states.
    shown: HashMap<&'f str, String>,
    /// The ids of the layers that hold the states of a component.
    sets: Vec<String>,
    written: Vec<Written<'f>>,
    defs: usize,
}
/// A layer that is in the document now.
struct Written<'f> {
    id: String,
    from: String,
    n: &'f Value,
    at: &'f Value,
    /// Where it is on its artboard.
    corner: [f64; 2],
}

/// Opens a file as a new document, not saved anywhere yet.
pub fn read(name: &str, bytes: &[u8]) -> Result<(Doc, Folder, Added), Bad> {
    let bad = |s: &str| Err(Bad(s.into()));
    if !is_zip(bytes) {
        return bad("This file is not an Adobe XD document.");
    }
    let mut r = Cursor::new(bytes);
    let mut archive = Index::open(&mut r)?;
    archive.enter("manifest");
    let mut names: Vec<String> = archive.names().map(String::from).collect();
    names.sort_unstable();
    let mut get = |file: &str| archive.read(&mut r, file);
    let mut json = |file: &str| get(file).and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    let shared = json(SHARED).unwrap_or_default();
    let told = json("interactions/interactions.json").unwrap_or_default();
    let pages: Vec<Value> = names.iter().filter(|n| n.starts_with("artwork/") && n.ends_with(DRAWN)).filter_map(|n| json(n)).collect();
    if pages.is_empty() {
        return bad("This file holds no Adobe XD document.");
    }

    let resources = &shared["resources"];
    let symbols = kalka_foreign::items(&resources["meta"]["ux"]["symbols"]);
    let mut x = Xd {
        d: kalka_files::blank(),
        pictures: HashMap::new(),
        resources,
        colors: HashMap::new(),
        typefaces: vec![],
        shown: HashMap::new(),
        sets: vec![],
        written: vec![],
        defs: 0,
    };
    let mut added = Added::new();
    for n in &names {
        if let Some(called) = n.strip_prefix("resources/").filter(|c| !c.contains('/') && !c.is_empty())
            && let Some(b) = get(n).filter(|b| !b.is_empty())
        {
            let path = kalka_files::asset_path(&b);
            x.pictures.insert(called.into(), path.clone());
            added.insert(path, b.into());
        }
    }

    let mut tree = Tree::new(resources);
    tree.know(symbols);
    x.read_colors();
    x.d.begin("Open");
    x.read_styles();
    // The components first: they keep the ids that copies know them by.
    let components: Vec<Vec<Layer>> = symbols.iter().map(|s| x.states(s, &mut tree)).collect();
    let mut tops: Vec<Top> = vec![];
    for n in pages.iter().flat_map(|p| kalka_foreign::items(&p["children"])) {
        if word(n, "type") == "artboard" {
            let known = &shared["artboards"][word(&n["artboard"], "ref")];
            let [ax, ay, w, h] = ["x", "y", "width", "height"].map(|k| num(&known[k], 0.0));
            let kids = held(n).iter().filter_map(|k| tree.read(k, [ax, ay])).collect();
            tops.push(Top::Artboard { n, name: word(known, "name"), area: [ax, ay, w, h], kids })
        } else {
            tops.extend(tree.read(n, [0.0, 0.0]).map(Top::Layer))
        }
    }
    if tree.count >= MOST_LAYERS {
        return bad("This file has too many layers to open.");
    }
    x.add_page(&tops);
    if components.iter().any(|c| !c.is_empty()) {
        x.add_components(symbols, &components)
    }
    x.d.commit();
    x.finish(&tree, &told);
    let mut d = x.d;
    d.name = name.into();
    d.start_history();
    d.mark_unsaved();
    Ok((d, Folder::default(), added))
}

/// What is on the page.
enum Top<'f> {
    Artboard { n: &'f Value, name: &'f str, area: [f64; 4], kids: Vec<Layer<'f>> },
    Layer(Layer<'f>),
}

fn open(out: &mut String, tag: &str, id: &str, kind: &str, name: &str) {
    out.push('<');
    out.push_str(tag);
    put(out, "data-kalka-id", id);
    put(out, "data-kalka-type", kind);
    put(out, "data-kalka-name", if name.trim().is_empty() { "Layer" } else { name })
}

impl<'f> Xd<'f> {
    fn states(&mut self, symbol: &'f Value, tree: &mut Tree<'f>) -> Vec<Layer<'f>> {
        let several = Tree::states(symbol).nth(1).is_some();
        let mut out = vec![];
        for (i, s) in Tree::states(symbol).enumerate() {
            let own = word(s, "name").replace([',', '='], " ");
            let named = match i {
                _ if !several => word(s, "name").to_string(),
                0 => "State=Default".into(),
                _ => format!("State={}", if own.trim().is_empty() { (i + 1).to_string() } else { own.trim().into() }),
            };
            if let Some(mut l) = tree.read_component(s, named) {
                l.stands = Matrix::SAME;
                let u = about(s);
                self.shown.insert(if i == 0 { word(u, "symbolId") } else { word(u, "stateId") }, l.id.clone());
                out.push(l)
            }
        }
        out
    }

    fn add_page(&mut self, tops: &[Top<'f>]) {
        let (mut html, mut places) = (String::new(), vec![]);
        for t in tops {
            match t {
                Top::Artboard { n, name, area, kids } => {
                    let [x, y, w, h] = *area;
                    places.push([x, y]);
                    let id = word(n, "id");
                    open(&mut html, "div", id, "", name);
                    let mut css = Css::default();
                    css.put("width", px(w));
                    css.put("height", px(h));
                    css.put("position", "relative");
                    css.put("overflow", "hidden");
                    self.fill(n, [w, h], &mut css);
                    put(&mut html, "style", &css.0);
                    html.push('>');
                    let up = Up { page: false, area: [0.0, 0.0, w, h], at: [0.0; 2] };
                    kids.iter().for_each(|k| self.write(k, up, &mut html));
                    html.push_str("</div>")
                }
                Top::Layer(l) => {
                    places.push(corner(l));
                    self.write(l, Up::PAGE, &mut html)
                }
            }
        }
        self.d.set_pages("Open", self.d.pages().to_vec());
        self.put_in(0, &html, places)
    }
    /// The components stand on a page of their own, in rows. Those with states are sets.
    fn add_components(&mut self, symbols: &'f [Value], all: &[Vec<Layer<'f>>]) {
        let (mut html, mut places) = (String::new(), vec![]);
        let (mut x, mut y, mut high) = (0.0, 0.0, 0.0f64);
        for (s, states) in symbols.iter().zip(all) {
            let gap = APART / 4.0;
            let set = states.len() > 1;
            let edge = if set { gap } else { 0.0 };
            let w = states.iter().map(|l| l.area[2]).sum::<f64>() + gap * (states.len().max(1) - 1) as f64 + edge * 2.0;
            let h = states.iter().map(|l| l.area[3]).fold(0.0, f64::max) + edge * 2.0;
            if states.is_empty() {
                continue;
            }
            if x > 0.0 && x + w > 4000.0 {
                (x, y, high) = (0.0, y + high + APART, 0.0)
            }
            places.push([x, y]);
            x += w + APART;
            high = high.max(h);
            if !set {
                self.write(&states[0], Up::PAGE, &mut html);
                continue;
            }
            let id = format!("{}-states", states[0].id);
            open(&mut html, "div", &id, "", word(s, "name"));
            put(&mut html, "style", &format!("width: {}; height: {}; position: relative", px(w), px(h)));
            html.push('>');
            let mut along = gap;
            for l in states {
                let [lx, ly, lw, _] = l.area;
                // Each counts from the corner of what it draws.
                let up = Up { page: false, area: [lx - along, ly - gap, w, h], at: [0.0; 2] };
                self.write(l, up, &mut html);
                along += lw + gap
            }
            html.push_str("</div>");
            self.sets.push(id)
        }
        let at = self.d.add_page("Components");
        self.put_in(at, &html, places)
    }
    fn put_in(&mut self, page: usize, html: &str, places: Vec<[f64; 2]>) {
        let body = self.d.pages()[page].body;
        for (id, [x, y]) in self.d.read_layers(html).into_iter().zip(places) {
            self.d.set_place(id, x as f32, y as f32);
            self.d.insert(id, body, NONE)
        }
    }

    fn write(&mut self, l: &Layer<'f>, up: Up, out: &mut String) {
        let n = l.n;
        let spot = corner(l);
        let here = if up.page { [0.0; 2] } else { [0, 1].map(|i| up.at[i] + spot[i] - up.area[i]) };
        self.written.push(Written { id: l.id.clone(), from: l.from.clone(), n, at: l.at, corner: here });
        let kind = word(n, "type");
        let plain = shape::plain(n);
        let [_, _, w, h] = l.area;
        let fill = &n["style"]["fill"];
        // A picture that fills its box as `<img>` does is one.
        let picture = if plain.is_some() && word(fill, "type") == "pattern" && css::is_whole(fill) { self.picture(fill).map(|p| format!("../{p}")) } else { None };
        let cut = l.mask.is_some() || tree::window(l.at, n);
        let (tag, said) = match (kind, &plain) {
            ("text", _) => ("span", ""),
            ("shape", Some(_)) if picture.is_some() => ("img", ""),
            ("shape", Some(shape::Plain::Ellipse)) => ("div", "ellipse"),
            ("shape", Some(_)) => ("div", "rectangle"),
            ("shape", None) => ("svg", ""),
            _ if cut => ("div", ""),
            _ => ("div", "group"),
        };
        let (said, name) = match &l.part {
            Part::Component(named) => ("component", &**named),
            Part::Instance => ("instance", word(n, "name")),
            Part::Plain => (said, word(n, "name")),
        };
        open(out, tag, &l.id, said, name);
        if !l.from.is_empty() {
            put(out, "data-kalka-props", &serde_json::json!({ "componentId": l.from }).to_string())
        }
        if on(about(l.at), "locked", false) {
            out.push_str(" data-kalka-locked")
        }
        if !on(l.at, "visible", on(n, "visible", true)) {
            out.push_str(" hidden")
        }
        let mut css = Css::default();
        let long = if kind == "text" { text::hugs(n) } else { [Long::Said; 2] };
        place(l, up, long, matches!(tag, "svg" | "img"), &mut css);
        match tag {
            "span" => {
                self.text_css(n, &mut css);
                self.effects(n, Body::Text, &mut css);
                put(out, "style", &css.0);
                out.push('>');
                self.write_text(n, out);
                out.push_str("</span>")
            }
            "svg" => {
                css.put("display", "block");
                css.put("overflow", "visible");
                self.effects(n, Body::Drawing, &mut css);
                if css::glass(n).is_some() {
                    // What is behind is blurred in all of a box.
                    css.put("clip-path", clip(&shape::outline(n), &Matrix::moved(-l.area[0], -l.area[1])))
                }
                put(out, "style", &css.0);
                self.draw(n, l.area, out);
                out.push_str("</svg>")
            }
            _ => {
                if let Some(p) = &plain {
                    match &picture {
                        Some(file) => {
                            put(out, "src", file);
                            css.put("object-fit", if css::covers(fill) { "cover" } else { "fill" })
                        }
                        None => self.fill(n, [w, h], &mut css),
                    }
                    shape::corners(p, &mut css);
                    self.line(n, &mut css);
                    self.effects(n, Body::Box, &mut css);
                    put(out, "style", &css.0);
                    return out.push_str(if picture.is_some() { ">" } else { "></div>" });
                }
                if let Some(m) = &l.mask {
                    self.cut(l, m, &mut css)
                } else if cut {
                    let scrolls = [about(l.at), about(n)].into_iter().map(|u| word(u, "scrollingType")).find(|s| !s.is_empty());
                    let [across, down] = match scrolls {
                        None => ["hidden"; 2],
                        Some("horizontal") => ["auto", "hidden"],
                        Some("both") => ["auto"; 2],
                        Some(_) => ["hidden", "auto"],
                    };
                    css.put("overflow-x", across);
                    css.put("overflow-y", down)
                }
                self.effects(n, Body::Drawing, &mut css);
                put(out, "style", &css.0);
                out.push('>');
                let inside = Up { page: false, area: l.area, at: here };
                l.kids.iter().for_each(|k| self.write(k, inside, out));
                out.push_str("</div>")
            }
        }
    }

    /// Cuts a group along the outline of its mask, which is not drawn itself.
    fn cut(&self, l: &Layer, m: &Layer, css: &mut Css) {
        let flat = Matrix { e: 0.0, f: 0.0, ..m.stands };
        if let Some(p) = shape::plain(m.n).filter(|_| flat.is_same()) {
            css.put("overflow", "hidden");
            return shape::corners(&p, css);
        }
        css.put("clip-path", clip(&shape::outline(m.n), &(Matrix::moved(-l.area[0], -l.area[1]) * m.stands)))
    }
}

/// The outline of a shape as what `clip-path` takes.
fn clip(s: &Shape, moved: &Matrix) -> String {
    format!("path({}\"{}\")", if s.odd { "evenodd, " } else { "" }, s.path.through(moved).write())
}

/// Where the corner of a layer is in what it is in.
fn corner(l: &Layer) -> [f64; 2] {
    tree::reach(l).map_or([0.0; 2], |b| [b.min.x, b.min.y])
}
