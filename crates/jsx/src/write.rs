// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers as design JSX. It has no classes and no variables of CSS: each layer says its own look, in
//! values, and beside them the variables these follow, so that the code draws the same in a document that
//! does not have them.
use crate::bind::{FIELDS, as_code};
use crate::known::leading;
use crate::parts::{Alone, ControlName, Document, Parts, prop_of};
use crate::Token;
use crate::syntax::Reader;
use kalka_doc::{Doc, Id, Kind, decls, name};
use kalka_export::markup::{is_ours, js_string, push_jsx_attr, push_jsx_text, svg_tag};
use kalka_export::react::{react_name, style_object};
use kalka_parts::PropertyKind;
use kalka_style::value::{self, show, variable, words};
use kalka_style::{Align, Blend, Case, EffectKind, Fill, Flow, Kind as Paint, Measure, Rgba, Said, Sizing, effect, flow, letters, look, paint, props, stroke};
use serde_json::Value as Json;
use std::collections::HashMap;
use std::fmt::Write;

/// Layers as code, and the layer each element was written for, in the order they are read back. A text with
/// a box is two elements of one layer; loose words are a `Text` of their own.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Code {
    pub text: String,
    pub nodes: Vec<Id>,
    /// Where in `text` each of them starts; `None` for a layer that no element says: the code only has what
    /// it holds.
    pub starts: Vec<Option<usize>>,
}
impl Code {
    /// The layer whose element is at a place of the text.
    pub fn node_at(&self, at: usize) -> Option<Id> {
        let i = self.starts.iter().position(|s| *s == Some(at))?;
        Some(self.nodes[i])
    }
}

/// Where a layer is on the canvas, `[x, y, width, height]`, for what CSS leaves to its content.
pub type Boxes<'a> = &'a dyn Fn(Id) -> Option<[f32; 4]>;

pub fn write(d: &Doc, ids: &[Id], boxes: Boxes, parts: &dyn Parts) -> Code {
    let mut w = Writer { s: Said::of(d), d, roots: ids, boxes, parts, tokens: parts.variables(d), names: vec![], code: None, alone: false, out: Code::default() };
    for id in ids {
        w.element(*id, 0);
        w.out.text.push('\n')
    }
    w.out
}

/// What the code of a component has in place of what its layers say.
#[derive(Default)]
pub(crate) struct Coding {
    /// The properties that are the words of a text, and those that say whether a layer shows.
    pub words: HashMap<Id, String>,
    pub shows: HashMap<Id, String>,
}
/// Layers as they are written in the code of a component: instances by the name of their component.
pub(crate) fn write_code(d: &Doc, id: Id, level: usize, code: &Coding) -> String {
    let mut w = Writer { s: Said::of(d), d, roots: &[], boxes: &|_| None, parts: &Document, tokens: Document.variables(d), names: vec![], code: Some(code), alone: false, out: Code::default() };
    w.element(id, level);
    w.out.text
}
/// What an element says of one layer, each prop with its value as it is written, `={16}`. Not what it holds.
pub(crate) fn props_of(d: &Doc, id: Id) -> Vec<(String, String)> {
    let mut w = Writer { s: Said::of(d), d, roots: &[], boxes: &|_| None, parts: &Alone, tokens: Document.variables(d), names: vec![], code: None, alone: true, out: Code::default() };
    w.element(id, 0);
    let text = w.out.text;
    let mut r = Reader::new(&text);
    let mut out: Vec<(String, String)> = vec![];
    if r.program().is_err() {
        return out;
    }
    r.tags.sort_by_key(|t| t.from);
    r.tags.dedup_by_key(|t| t.from);
    for t in &r.tags {
        for (from, named, to) in &t.props {
            let n = &text[*from..*named];
            // A text with a box is one layer, though two elements.
            if !out.iter().any(|x| x.0 == n) && !matches!(n, "properties" | "propertyRefs") && !(r.tags.len() > 1 && matches!(n, "flex" | "items" | "justify")) {
                out.push((n.into(), text[*named..*to].into()))
            }
        }
    }
    out
}
/// How an instance is named in code, and what it is given there that its component does not have.
pub(crate) fn tag_of(d: &Doc, id: Id) -> Option<(String, Vec<(String, String)>)> {
    let c = kalka_parts::component_of(d, id)?;
    let name = kalka_parts::component_name(d, c);
    let is_word = |n: &str| n.starts_with(|c: char| c.is_ascii_uppercase()) && n.bytes().all(|b| b.is_ascii_alphanumeric());
    let first = Document.component(d, &name);
    let set = kalka_parts::set_of(d, c);
    let mut out = vec![];
    let tag = if is_word(&name) && !crate::component::is_layer(&name) && first.is_some_and(|f| f == c || set.is_some() && kalka_parts::set_of(d, f) == set) {
        name
    } else {
        push(&mut out, "of", &Json::from(d.attr(c, name::KALKA_ID)));
        "Instance".into()
    };
    let start = if out.is_empty() { first.unwrap_or(c) } else { c };
    let usual = kalka_parts::variant_values(d, start);
    for p in kalka_parts::properties(d, c) {
        let v = kalka_parts::value_of(d, id, &p);
        let or = if p.kind == PropertyKind::Variant { usual.get(&p.name).cloned().unwrap_or_default() } else { p.default.clone() };
        if v != or
            && let Some(v) = as_given(&p.kind, &v)
        {
            push(&mut out, &p.name, &v)
        }
    }
    Some((tag, out))
}
pub(crate) fn as_given(kind: &PropertyKind, v: &str) -> Option<Json> {
    Some(match kind {
        PropertyKind::Boolean => Json::from(v == "true"),
        PropertyKind::Number => crate::look::json_num(v.trim().parse().ok()?),
        PropertyKind::Slot | PropertyKind::Other(_) => return None,
        _ => v.into(),
    })
}
fn push(out: &mut Vec<(String, String)>, name: &str, v: &Json) {
    let text = match v.as_str() {
        Some(s) => {
            let mut t = String::new();
            push_jsx_attr(&mut t, "", s);
            t[1..].into()
        }
        None => format!("={{{v}}}"),
    };
    out.push((name.into(), text))
}
pub(crate) fn is_prop(n: &str) -> bool {
    n.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_') && n.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}
/// Those given under names that no prop can have are in `properties`.
pub(crate) fn push_given(out: &mut String, all: &[(String, String)]) {
    for (n, v) in all.iter().filter(|x| is_prop(&x.0)) {
        out.push(' ');
        out.push_str(n);
        out.push_str(v)
    }
    let rest: Vec<String> = all.iter().filter(|x| !is_prop(&x.0)).map(|(n, v)| format!("{}: {}", js_string(n), v[1..].strip_prefix('{').and_then(|v| v.strip_suffix('}')).unwrap_or(&v[1..]))).collect();
    if !rest.is_empty() {
        let _ = write!(out, " properties={{{{ {} }}}}", rest.join(", "));
    }
}

/// Which of a layer's fields an element says: all, or one half of a text with a box.
#[derive(Clone, Copy, PartialEq)]
enum Half {
    Frame,
    Words,
    Both,
}

struct Writer<'a> {
    d: &'a Doc,
    s: Said<'a>,
    roots: &'a [Id],
    boxes: Boxes<'a>,
    parts: &'a dyn Parts,
    tokens: Vec<Token>,
    names: Vec<ControlName>,
    code: Option<&'a Coding>,
    /// One element, without what it holds.
    alone: bool,
    out: Code,
}

impl Writer<'_> {
    // ---- pieces of text

    fn word(&mut self, name: &str, v: &str) {
        // Layers go by what they hold: the code of a component does not say it each time.
        if self.code.is_some() && matches!(name, "w" | "h") && v == "hug" {
            return;
        }
        push_jsx_attr(&mut self.out.text, name, v)
    }
    fn code(&mut self, name: &str, v: impl std::fmt::Display) {
        let _ = write!(self.out.text, " {name}={{{v}}}");
    }
    fn number(&mut self, name: &str, v: f32) {
        self.code(name, show(v, 2))
    }
    fn flag(&mut self, name: &str) {
        self.out.text.push(' ');
        self.out.text.push_str(name)
    }
    fn line(&mut self, level: usize) {
        self.out.text.push('\n');
        self.out.text.extend(std::iter::repeat_n("  ", level))
    }
    fn open(&mut self, tag: &str, id: Id) {
        self.out.nodes.push(id);
        self.out.starts.push(Some(self.out.text.len()));
        self.out.text.push('<');
        self.out.text.push_str(tag)
    }
    fn words(&mut self, id: Id, tag: &str) {
        if let Some(p) = self.code.and_then(|c| c.words.get(&id)) {
            let _ = write!(self.out.text, ">{{{p}}}</{tag}>");
            return;
        }
        if self.alone { self.out.text.push_str(" />") } else { self.said(tag, &self.d.text_of(id)) }
    }
    fn said(&mut self, tag: &str, words: &str) {
        let words = words.trim();
        if words.is_empty() {
            return self.out.text.push_str(" />");
        }
        self.out.text.push('>');
        push_jsx_text(&mut self.out.text, words);
        let _ = write!(self.out.text, "</{tag}>");
    }

    // ---- elements

    fn is_root(&self, id: Id) -> bool {
        self.roots.contains(&id)
    }
    fn element(&mut self, id: Id, level: usize) {
        if let Some(c) = self.code {
            if let Some(p) = c.shows.get(&id) {
                let _ = write!(self.out.text, "{{{p} && ");
                self.coded(id, level);
                return self.out.text.push('}');
            }
            return self.coded(id, level);
        }
        self.plain(id, level)
    }
    fn coded(&mut self, id: Id, level: usize) {
        let d = self.d;
        let Some((tag, given)) = kalka_parts::is_instance(d, id).then(|| tag_of(d, id)).flatten() else { return self.plain(id, level) };
        self.open(&tag, id);
        push_given(&mut self.out.text, &given);
        // What it has that its component does not.
        let usual = kalka_parts::component_of(d, id).map(|c| props_of(d, c)).unwrap_or_default();
        for (n, v) in props_of(d, id).into_iter().filter(|p| !usual.contains(p) && crate::look::is_of_a_box(&p.0)) {
            if n != "name" || d.attr(id, name::KALKA_NAME) != kalka_parts::component_of(d, id).map(|c| kalka_parts::component_name(d, c)).unwrap_or_default() {
                let _ = write!(self.out.text, " {n}{v}");
            }
        }
        self.out.text.push_str(" />")
    }
    fn plain(&mut self, id: Id, level: usize) {
        let d = self.d;
        let mut new = self.parts.control_names(d, id);
        self.names.append(&mut new);
        let named = self.names.iter().find(|n| n.node == id).cloned();
        if let Some(n) = &named {
            let Some(tag) = n.tag else {
                // Made again around what it holds.
                self.out.nodes.push(id);
                self.out.starts.push(None);
                for (i, k) in d.layers(id).enumerate() {
                    if i > 0 {
                        self.line(level)
                    }
                    self.element(k, level)
                }
                return;
            };
            if !n.of.is_empty() {
                self.open(tag, id);
                self.word("of", &n.of);
                return self.out.text.push_str(" />");
            }
        }
        if d.node(id).tag_name() == name::SVG {
            if !self.icon(id) {
                self.out.nodes.push(id);
                self.out.starts.push(Some(self.out.text.len()));
                self.svg(id)
            }
            return;
        }
        let is_text = d.is_text_layer(id);
        let kind = d.attr(id, name::KALKA_TYPE);
        let leaf = kalka_doc::is_void(d.node(id).tag()) || d.node(id).tag() == "video";
        let tag = match (&named, kind) {
            (Some(ControlName { tag: Some(t), .. }), _) => t,
            _ if is_text => "Text",
            (_, "component") => "Component",
            (_, "component-set") => "ComponentSet",
            (_, "section") => "Section",
            (_, "ellipse") => "Ellipse",
            (_, "line") => "Line",
            (_, "rectangle") => "Rectangle",
            _ if leaf => "Rectangle",
            _ => "Frame",
        };
        if is_text && self.has_box(id) {
            return self.boxed_text(id, tag, level);
        }
        self.open(tag, id);
        self.box_of(id, tag == "Line");
        self.control(id);
        self.component(id, kind);
        if is_text {
            self.letters(id);
            self.bind(id, Half::Both);
            return self.words(id, tag);
        }
        let kids = self.kids(id);
        if !leaf && !matches!(tag, "Line" | "Rectangle" | "Ellipse") {
            self.layout(id, &kids)
        }
        self.bind(id, Half::Frame);
        if kids.is_empty() || self.alone {
            return self.out.text.push_str(" />");
        }
        self.out.text.push('>');
        for k in kids {
            self.line(level + 1);
            if d.node(k).kind() == Kind::Text {
                self.open("Text", k);
                self.letters(id);
                self.said("Text", d.node(k).text())
            } else {
                self.element(k, level + 1)
            }
        }
        self.line(level);
        let _ = write!(self.out.text, "</{tag}>");
    }
    /// What a layer holds that is written: layers, and words that stand beside them.
    fn kids(&self, id: Id) -> Vec<Id> {
        let is_written = |k: &Id| self.d.is_layer(*k) || self.d.node(*k).kind() == Kind::Text && !self.d.node(*k).text().trim().is_empty();
        self.d.children(id).filter(is_written).collect()
    }

    /// A background, a border or padding: a text that has one is a frame around its words, such as the label
    /// of a button.
    fn has_box(&self, id: Id) -> bool {
        flow::padding(self.s, id).iter().any(|p| *p > 0.0) || !self.fills(id).is_empty() || stroke::strokes(self.s, id).list.iter().any(|s| s.weight > 0.0 && s.paint.shown)
    }
    fn boxed_text(&mut self, id: Id, tag: &str, level: usize) {
        self.open("Frame", id);
        self.box_of(id, false);
        self.word("flex", "row");
        self.padding(id);
        match letters::letters(self.s, id).across {
            1 => self.word("justify", "center"),
            2 => self.word("justify", "end"),
            _ => {}
        }
        // Browsers put the label of a button at mid height.
        if self.d.node(id).tag() == "button" {
            self.word("items", "center")
        }
        self.bind(id, Half::Frame);
        self.out.text.push('>');
        self.line(level + 1);
        self.open(tag, id);
        self.letters(id);
        self.bind(id, Half::Words);
        self.words(id, tag);
        self.line(level);
        self.out.text.push_str("</Frame>")
    }

    // ---- what a component adds

    fn component(&mut self, id: Id, kind: &str) {
        if self.code.is_some() {
            return;
        }
        for (field, prop) in [("componentPropertyDefinitions", "properties"), ("componentPropertyReferences", "propertyRefs")] {
            let of_a_component = matches!(kind, "component" | "component-set");
            if let Some(v) = props::member(self.d, id, field).filter(|v| v.as_array().is_some_and(|a| !a.is_empty()) && (of_a_component || prop == "propertyRefs")) {
                self.code(prop, as_code(&v))
            }
        }
    }
    /// What the root of a control says of how it behaves.
    fn control(&mut self, id: Id) {
        let Some(spec) = self.parts.control_spec(self.d, id) else { return };
        // A value that a text shows is said by the element of that text.
        let shown: Vec<&str> = self.names.iter().filter_map(|n| crate::part(n.tag?)).filter(|p| p.does == crate::Does::Shows).map(|p| p.id).collect();
        for (k, v) in spec["values"].as_object().into_iter().flatten().filter(|x| !shown.contains(&x.0.as_str())) {
            match v.as_str() {
                Some(s) => self.word(prop_of(k), s),
                None => self.code(prop_of(k), as_code(v)),
            }
        }
        for (from, to) in [("min", "min"), ("max", "max"), ("step", "step"), ("default", "defaultValue")] {
            if let Some(n) = spec["numbers"]["value"][from].as_f64() {
                self.code(to, crate::run::shown(n))
            }
        }
        if let Some(s) = spec["states"].as_str().or(spec["states"]["property"].as_str()) {
            self.word("states", s)
        }
    }

    // ---- looks

    /// The paints that code can say, the lowest first.
    fn fills(&self, id: Id) -> Vec<Fill> {
        // The paint of a text is that of its letters: here it is what is behind them.
        let behind = |n: &str| self.s.last(id, &["background", n]).map(|v| self.s.solve(id, v.1).into_owned());
        let mut all = if self.d.is_text_layer(id) {
            let mut all: Vec<Fill> = behind("background-image").iter().flat_map(|v| value::list(v)).filter_map(Fill::of_css).filter(|f| f.kind.is_gradient()).collect();
            all.extend(behind("background-color").and_then(|v| Fill::of_css(value::list(&v).last()?)).filter(|f| f.kind == Paint::Solid));
            all.reverse();
            all
        } else {
            paint::fills(self.s, id)
        };
        all.retain(|f| f.shown && if f.kind == Paint::Solid { f.ink().a > 0.0 } else { f.kind.is_gradient() && !f.stops.is_empty() });
        all
    }
    fn side(&mut self, id: Id, across: bool) {
        let (css, prop) = if across { ("width", "w") } else { ("height", "h") };
        let said = self.s.get(id, css);
        let px = value::px(&said).or_else(|| words(&said).next().filter(|w| w.ends_with("em")).map(|w| leading(w) as f32 * if w.ends_with("rem") { 16.0 } else { letters::font_size(self.s, id) }));
        match px {
            Some(n) => self.number(prop, n),
            None if said.is_empty() && across && self.d.is_artboard(id) => match (self.boxes)(id) {
                Some(b) => self.number(prop, b[2]),
                None => self.word(prop, "hug"),
            },
            None if said.ends_with('%') && said != "100%" || said.ends_with("vw") || said.ends_with("vh") => self.word(prop, &said),
            // On its own, a layer has nothing to fill.
            None if self.is_root(id) => match (self.boxes)(id).filter(|_| flow::sizing(self.s, id, across) == Sizing::Fill) {
                Some(b) => self.number(prop, b[if across { 2 } else { 3 }]),
                None => self.word(prop, "hug"),
            },
            None => self.word(prop, if flow::sizing(self.s, id, across) == Sizing::Fill && !(self.d.is_text_layer(id) && !across) { "fill" } else { "hug" }),
        }
    }
    /// Everything about a layer's box: name, size, place, paints, corners, effects.
    fn box_of(&mut self, id: Id, is_line: bool) {
        let (d, s) = (self.d, self.s);
        if self.code.is_none() || !d.is_text_layer(id) || d.has_attr(id, name::KALKA_NAME) {
            self.word("name", &d.layer_name(id))
        }
        self.side(id, true);
        if !is_line {
            self.side(id, false)
        }
        // The least and the most of the width, then of the height.
        for (n, v) in ["minW", "maxW", "minH", "maxH"].iter().zip(flow_limits(s, id)) {
            if let Some(v) = v {
                self.number(n, v)
            }
        }
        if d.is_artboard(id) {
            let (x, y) = d.place(id);
            self.number("x", x);
            self.number("y", y)
        } else if !self.is_root(id) && flow::floats(s, id) {
            self.word("position", "absolute");
            let up = d.parent(id).and_then(|p| (self.boxes)(p));
            let own = (self.boxes)(id);
            let from = |css: &str, i: usize| value::px(&s.get(id, css)).or_else(|| Some(own?[i] - up?[i])).unwrap_or(0.0);
            self.number("x", from("left", 0));
            self.number("y", from("top", 1))
        }
        let fills = self.fills(id);
        if is_line {
            self.word("stroke", &fills.first().map_or(Rgba::BLACK, Fill::ink).css());
            self.number("strokeWidth", value::px(&s.get(id, "height")).unwrap_or(1.0))
        } else if let [one] = &fills[..]
            && one.kind == Paint::Solid
        {
            self.word("bg", &one.ink().css())
        } else if !fills.is_empty() {
            let all: Vec<String> = fills.iter().map(gradient).collect();
            self.code("fills", format!("[{}]", all.join(", ")))
        }
        let strokes = stroke::strokes(s, id);
        if let Some(l) = strokes.list.iter().find(|l| l.paint.shown && l.weight > 0.0) {
            self.word("stroke", &l.paint.main_color().with_alpha(l.paint.main_color().a * l.paint.opacity).css());
            match strokes.sides.filter(|w| w.iter().any(|x| *x != w[0])) {
                Some(w) => {
                    let all: Vec<String> = ["top", "right", "bottom", "left"].iter().zip(w).map(|(n, w)| format!("{n}: {}", show(w, 2))).collect();
                    self.code("strokeWeights", format!("{{ {} }}", all.join(", ")))
                }
                None => self.number("strokeWidth", l.weight),
            }
            match l.align {
                Align::Inside => {}
                Align::Center => self.word("strokeAlign", "center"),
                Align::Outside => self.word("strokeAlign", "outside"),
            }
            if !l.dash.is_empty() {
                let all: Vec<String> = l.dash.iter().map(|n| show(*n, 2)).collect();
                self.code("strokeDash", format!("[{}]", all.join(", ")))
            }
        }
        let field = |n: &str| props::member(d, id, n);
        if field("strokesIncludedInLayout").is_some_and(|v| v == true) {
            self.flag("strokesInLayout")
        }
        if d.attr(id, name::KALKA_TYPE) != "ellipse" {
            let c = flow::corners(s, id);
            let round = s.last(id, &["border-radius"]).is_some_and(|v| v.1.ends_with('%'));
            if round {
                self.number("rounded", 9999.0)
            } else if c.iter().all(|x| *x == c[0]) {
                if c[0] > 0.0 {
                    self.number("rounded", c[0])
                }
            } else {
                for (n, c) in ["roundedTL", "roundedTR", "roundedBR", "roundedBL"].iter().zip(c).filter(|x| x.1 > 0.0) {
                    self.number(n, c)
                }
            }
        }
        let smooth = look::smoothing(d, id);
        if smooth > 0.0 {
            self.number("cornerSmoothing", smooth)
        }
        if field("itemReverseZIndex").is_some_and(|v| v == true) {
            self.flag("reverseZIndex")
        }
        if field("isMask").is_some_and(|v| v == true) {
            let how = field("maskType").and_then(|v| v.as_str().map(str::to_lowercase)).unwrap_or("alpha".into());
            self.word("mask", &how)
        }
        let opacity = look::opacity(s, id);
        if opacity < 1.0 {
            self.number("opacity", opacity)
        }
        let turn = look::turn(s, id);
        if turn != 0.0 {
            self.number("rotate", turn)
        }
        let blend = look::blend(s, id);
        if !matches!(blend, Blend::Pass | Blend::Normal) {
            self.word("blendMode", blend.css())
        }
        if look::clips(s, id) {
            self.word("overflow", "hidden")
        }
        let shadow = s.get(id, "box-shadow");
        if !matches!(&*shadow, "" | "none") {
            self.word("shadow", &shadow)
        }
        let all = effect::effects(s, id);
        let blur = |k: EffectKind| all.iter().find(|e| e.shown && e.kind == k && e.radius > 0.0).map(|e| e.radius / 2.0);
        if let Some(r) = blur(EffectKind::Blur) {
            self.number("blur", r)
        }
        if let Some(r) = blur(EffectKind::Backdrop) {
            self.code("effects", format!("[backgroundBlur({{ radius: {} }})]", show(r, 2)))
        }
        if d.has_attr(id, name::KALKA_LOCKED) {
            self.flag("locked")
        }
        if d.has_attr(id, name::HIDDEN) && !self.code.is_some_and(|c| c.shows.contains_key(&id)) {
            self.code("visible", "false")
        }
    }
    fn padding(&mut self, id: Id) {
        let [t, r, b, l] = flow::padding(self.s, id);
        if t == r && r == b && b == l {
            if t > 0.0 {
                self.number("p", t)
            }
            return;
        }
        for (one, both, [x, y]) in [("px", ["pr", "pl"], [r, l]), ("py", ["pt", "pb"], [t, b])] {
            if x == y && x > 0.0 {
                self.number(one, x)
            } else {
                for (n, v) in both.iter().zip([x, y]).filter(|v| v.1 > 0.0) {
                    self.number(n, v)
                }
            }
        }
    }
    /// How a frame lays out what is in it.
    fn layout(&mut self, id: Id, kids: &[Id]) {
        let s = self.s;
        let f = flow::flow(s, id);
        match f {
            Flow::Grid => {
                self.flag("grid");
                for (css, prop) in [("grid-template-columns", "columns"), ("grid-template-rows", "rows")] {
                    let v = s.get(id, css);
                    if !v.is_empty() {
                        self.word(prop, &v)
                    }
                }
            }
            Flow::Row | Flow::Column => {
                self.word("flex", if f == Flow::Row { "row" } else { "col" });
                if flow::wraps(s, id) {
                    self.flag("wrap")
                }
            }
            // Layers that stand by their own place need none; others pile up as in a column.
            Flow::Free if kids.iter().all(|k| self.d.is_layer(*k) && flow::floats(s, *k)) => return,
            Flow::Free => self.word("flex", "col"),
        }
        let [col, row] = flow::gaps(s, id);
        if col == row {
            if col > 0.0 {
                self.number("gap", col)
            }
        } else if f == Flow::Grid || flow::wraps(s, id) {
            self.number("columnGap", col);
            self.number("rowGap", row)
        } else if f != Flow::Free {
            self.number("gap", if f == Flow::Column { row } else { col })
        }
        self.padding(id);
        let along = match &*s.get(id, "justify-content") {
            "center" => "center",
            "flex-end" | "end" | "right" => "end",
            "space-between" => "between",
            "space-around" => "around",
            "space-evenly" => "evenly",
            _ => "",
        };
        if !along.is_empty() {
            self.word("justify", along)
        }
        let over = match &*s.get(id, "align-items") {
            "center" => "center",
            "baseline" => "baseline",
            "flex-start" | "start" => "start",
            "flex-end" | "end" => "end",
            _ => "",
        };
        if !over.is_empty() {
            self.word("items", over)
        }
    }
    fn letters(&mut self, id: Id) {
        let (d, s) = (self.d, self.s);
        let mut l = letters::letters(s, id);
        if let Some((size, weight)) = kalka_export::look::title(d.node(id).tag()) {
            if s.raw(id, "font-size").is_empty() {
                l.size = value::px(size).unwrap_or(l.size)
            }
            if s.raw(id, "font-weight").is_empty() {
                l.weight = leading(weight) as f32
            }
        }
        self.number("size", l.size);
        if l.weight != 400.0 {
            self.number("weight", l.weight)
        }
        if l.family != letters::DEFAULT_FAMILY {
            self.word("font", &l.family)
        }
        if l.italic {
            self.flag("italic")
        }
        self.word("color", &Rgba::parse(&s.inherited(id, "color")).unwrap_or(Rgba::BLACK).css());
        let px = |(n, m): (f32, Measure)| if m == Measure::Percent { n / 100.0 * l.size } else { n };
        if l.line.1 != Measure::Auto {
            self.number("lineHeight", px(l.line))
        }
        if l.spacing.0 != 0.0 {
            self.number("letterSpacing", px(l.spacing))
        }
        if l.across > 0 {
            self.word("textAlign", ["left", "center", "right", "justify"][l.across as usize & 3])
        }
        if l.down > 0 {
            self.word("textAlignVertical", ["top", "center", "bottom"][l.down as usize % 3])
        }
        if l.underline {
            self.word("textDecoration", "underline")
        } else if l.strike {
            self.word("textDecoration", "strikethrough")
        }
        match l.case {
            Case::Original => {}
            Case::Upper => self.word("textCase", "upper"),
            Case::Lower => self.word("textCase", "lower"),
            Case::Title => self.word("textCase", "title"),
        }
        if l.lines > 0 {
            self.number("maxLines", l.lines as f32)
        }
        if l.direction == Some(true) {
            self.word("dir", "rtl")
        }
    }

    // ---- variables

    /// `bind`, for the fields whose whole value is a variable of the document.
    fn bind(&mut self, id: Id, half: Half) {
        let mut found: Vec<(&str, String)> = vec![];
        for (field, _, css) in FIELDS {
            let of_words = matches!(css, "font-size" | "line-height" | "letter-spacing");
            if css != "background" && (half == Half::Frame && of_words || half == Half::Words && !of_words) {
                continue;
            }
            // One value for the four corners is said once.
            if css.ends_with("-radius") && found.iter().any(|f| f.0 == "cornerRadius") {
                continue;
            }
            if let Some(v) = self.follows(id, field, css, half)
                && let Some(name) = self.variable(v)
            {
                found.push((field, name))
            }
        }
        if found.is_empty() {
            return;
        }
        found.sort();
        let all: Vec<String> = found.into_iter().map(|(f, v)| if f.contains('/') { format!("'{f}': {v}") } else { format!("{f}: {v}") }).collect();
        self.code("bind", format!("{{ {} }}", all.join(", ")))
    }
    /// The variable that a field of a layer is, alone.
    fn follows(&self, id: Id, field: &str, css: &str, half: Half) -> Option<&str> {
        let (s, d) = (self.s, self.d);
        // The last of some properties the layer says, each with the word of it that counts here.
        let of = |all: &[(&str, usize)]| {
            let names: Vec<&str> = all.iter().map(|n| n.0).collect();
            let (n, v) = s.last(id, &names)?;
            let i = all.iter().find(|x| x.0 == n)?.1;
            // As CSS repeats what a shorthand leaves out.
            let i = [i, i % 2, i - i / 3 * 2, i][words(v).count().saturating_sub(1).min(3)];
            variable(words(v).nth(if words(v).count() == 1 { 0 } else { i })?)
        };
        let line = |names: &[&str], tint: bool| words(s.last(id, names)?.1).filter_map(variable).find(|n| Rgba::parse(&d.variable(id, n)).is_some() == tint);
        let (across, down) = (of(&[("gap", 1), ("column-gap", 0)]), of(&[("gap", 0), ("row-gap", 0)]));
        let grid = flow::flow(s, id) == Flow::Grid;
        match (field, css) {
            (_, "background") if d.is_text_layer(id) && half != Half::Frame => of(&[("color", 0)]),
            (_, "background") => of(&[("background", 0), ("background-color", 0)]),
            (_, "border-color") => line(&["outline", "border", css], true),
            (_, "border-width") => line(&["outline", "border", css], false),
            (_, "gap") => across.filter(|_| !grid && across == down),
            ("gridColumnGap", _) => across.filter(|_| grid),
            ("gridRowGap", _) => down.filter(|_| grid),
            ("counterAxisSpacing", _) => down.filter(|_| !grid && across != down),
            (_, "border-radius") => {
                let all = [0, 1, 2, 3].map(|i| of(&[("border-radius", i), (CORNERS[i], 0)]));
                all[0].filter(|_| all.iter().all(|a| *a == all[0]))
            }
            _ => {
                if let Some(i) = CORNERS.iter().position(|c| *c == css) {
                    of(&[("border-radius", i), (css, 0)])
                } else if let Some(i) = PADDING.iter().position(|c| *c == css) {
                    of(&[("padding", i), (["padding-block", "padding-inline"][i % 2], [0, 1, 1, 0][i]), (css, 0)])
                } else {
                    of(&[(css, 0)])
                }
            }
        }
    }
    /// A variable by its name, or by its id when another has the same name.
    fn variable(&self, css: &str) -> Option<String> {
        let t = self.tokens.iter().find(|t| t.css == css)?;
        let one = self.tokens.iter().filter(|x| x.name == t.name).count() == 1;
        let quoted = |s: &str| format!("'{}'", s.replace('\\', "\\\\").replace('\'', "\\'"));
        Some(if one { format!("designVar({})", quoted(&t.name)) } else { quoted(&t.id) })
    }

    // ---- drawings

    /// An icon by its name. `false` for a drawing that is none, or that has a look `Icon` cannot say.
    fn icon(&mut self, id: Id) -> bool {
        let (d, s) = (self.d, self.s);
        let icon = d.attr(id, crate::icon_name()).to_string();
        let said = |n: &str| matches!(n, "width" | "height" | "color" | "flex-shrink" | "position" | "left" | "top" | "display" | "overflow");
        let (w, h) = (value::px(&s.get(id, "width")), value::px(&s.get(id, "height")));
        let (Some(w), Some(h), false) = (w, h, icon.is_empty() || d.looks(id).iter().any(|x| !said(&x.0))) else { return false };
        self.open("Icon", id);
        self.word("name", &icon);
        if w == h {
            self.number("size", w)
        } else {
            self.number("w", w);
            self.number("h", h)
        }
        let tint = Rgba::parse(&s.inherited(id, "color")).unwrap_or(Rgba::BLACK);
        if tint != Rgba::BLACK {
            self.word("color", &tint.css())
        }
        let label = d.attr(id, name::KALKA_NAME);
        if !label.is_empty() {
            self.word("label", label)
        }
        if !self.is_root(id) && flow::floats(s, id) {
            for (n, css) in [("x", "left"), ("y", "top")] {
                self.number(n, value::px(&s.get(id, css)).unwrap_or(0.0))
            }
        }
        self.out.text.push_str(" />");
        true
    }
    /// Drawn markup, its attributes as they are.
    fn svg(&mut self, id: Id) {
        let d = self.d;
        let n = d.node(id);
        let tag = svg_tag(n.tag());
        self.out.text.push('<');
        self.out.text.push_str(tag);
        if tag == "svg" {
            let name = d.attr(id, name::KALKA_NAME);
            if !name.is_empty() {
                self.word("name", name)
            }
            for field in ["strokeWidthProfile", "strokeBrush"] {
                if let Some(v) = props::member(d, id, field) {
                    self.code(field, as_code(&v))
                }
            }
            match stroke::side_of(d, id) {
                Align::Inside => self.word("strokeAlign", "inside"),
                Align::Center => {}
                Align::Outside => self.word("strokeAlign", "outside"),
            }
        }
        for a in n.attrs() {
            let key = a.name.text();
            if is_ours(key) || a.name == name::CLASS || key.starts_with("on") {
                continue;
            }
            if a.name == name::STYLE {
                let css: Vec<String> = decls(&a.value).filter(|x| !x.0.starts_with("--")).map(|(n, v)| format!("{n}: {}", self.s.solve(id, v))).collect();
                self.code("style", style_object(&css.join("; ")))
            } else {
                let v = self.s.solve(id, &a.value).into_owned();
                self.word(&react_name(tag, key), &v)
            }
        }
        // What a brush covers is drawn again from its path.
        let kids: Vec<Id> = d.children(id).filter(|k| d.node(*k).kind() != Kind::Raw && !d.has_attr(*k, name::HIDDEN) && !d.has_attr(*k, name::KALKA_SWELL)).collect();
        if kids.is_empty() || self.alone {
            return self.out.text.push_str(" />");
        }
        self.out.text.push('>');
        for k in kids {
            if d.node(k).kind() == Kind::Text { push_jsx_text(&mut self.out.text, d.node(k).text()) } else { self.svg(k) }
        }
        let _ = write!(self.out.text, "</{tag}>");
    }
}

const CORNERS: [&str; 4] = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
const PADDING: [&str; 4] = ["padding-top", "padding-right", "padding-bottom", "padding-left"];

fn flow_limits(s: Said, id: Id) -> [Option<f32>; 4] {
    look::limits(s, id).map(|n| n.filter(|n| *n > 0.0))
}

/// A paint as an item of `fills`.
fn gradient(f: &Fill) -> String {
    let make = match f.kind {
        Paint::Linear => "linearGradient",
        Paint::Radial => "radialGradient",
        Paint::Diamond => "diamondGradient",
        Paint::Angular => "angularGradient",
        _ => return js_string(&f.ink().css()),
    };
    let stops: Vec<String> = f.stops.iter().map(|s| format!("['{}', {}]", s.color.with_alpha(s.color.a * f.opacity).css(), show(s.at, 3))).collect();
    let mut out = format!("{make}([{}]", stops.join(", "));
    // Without a transform it runs from left to right.
    if f.kind == Paint::Linear && f.angle != 90.0 {
        let (x, y) = (f.angle.to_radians().sin(), -f.angle.to_radians().cos());
        let long = x.abs() + y.abs();
        let m = [x / long, y / long, 0.5 - (x + y) / long / 2.0, -y / long, x / long, 0.5 + (y - x) / long / 2.0].map(|n| show(n, 3));
        let _ = write!(out, ", {{ transform: {{ m00: {}, m01: {}, m02: {}, m10: {}, m11: {}, m12: {} }} }}", m[0], m[1], m[2], m[3], m[4], m[5]);
    }
    out + ")"
}
