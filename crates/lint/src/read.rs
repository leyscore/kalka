// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the rules read of a layer: its kind, its paints, its name.
use kalka_doc::{Doc, Id, Kind, Name, name};
use kalka_style::paint::{fills, is_drawing};
use kalka_style::stroke::strokes;
use kalka_style::{Fill, Rgba, Said, Scale, paint::Kind as Paint};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum What {
    Frame,
    Component,
    Set,
    Instance,
    Group,
    Section,
    Rectangle,
    Ellipse,
    /// A line, a star, any other drawing.
    Drawing,
    /// Shapes joined into one.
    Joined,
    Text,
}
pub(crate) fn what(d: &Doc, id: Id) -> What {
    match d.attr(id, name::KALKA_TYPE) {
        _ if d.is_text_layer(id) => What::Text,
        "instance" => What::Instance,
        "component" => What::Component,
        "component-set" => What::Set,
        "group" => What::Group,
        "section" => What::Section,
        "" if d.node(id).tag() == "section" && d.is_artboard(id) => What::Section,
        "rectangle" => What::Rectangle,
        "ellipse" => What::Ellipse,
        "boolean-operation" => What::Joined,
        "line" | "polygon" | "star" | "vector" => What::Drawing,
        _ if is_drawing(d, id) => What::Drawing,
        _ if kalka_doc::is_void(d.node(id).tag()) => What::Rectangle,
        _ => What::Frame,
    }
}

/// The layers right in one, but for what a drawing or a text is made of.
pub(crate) fn held(d: &Doc, id: Id) -> Vec<Id> {
    if d.node(id).kind() == Kind::Element && (d.is_text_layer(id) || is_drawing(d, id)) { vec![] } else { d.layers(id).filter(|k| d.node(*k).tag_name() == name::SVG || !is_drawing(d, *k)).collect() }
}
/// Someone said what a picture shows, or that it is only there to look nice.
pub(crate) fn is_described(d: &Doc, id: Id) -> bool {
    let of = |n: &'static str| Name::of(n);
    kalka_style::props::member(d, id, DESCRIPTION).is_some() || d.has_attr(id, of("alt")) || !d.attr(id, of("aria-label")).is_empty() || d.attr(id, of("aria-hidden")) == "true" || matches!(d.attr(id, of("role")), "none" | "presentation")
}
/// What a picture shows, as the official app names it; empty when it is decorative.
pub(crate) const DESCRIPTION: &str = "imageDescription";
pub(crate) fn is_shown(d: &Doc, id: Id) -> bool {
    !d.has_attr(id, name::HIDDEN)
}

/// The paint a drawing writes for all its shapes, `fill` or `stroke`; `None` when they have several.
pub(crate) fn ink_of(d: &Doc, id: Id, what: &'static str) -> Option<String> {
    let n = Name::of(what);
    let mut all = d.walk(id).map(|i| if d.style(i, what).is_empty() { d.attr(i, n) } else { d.style(i, what) }).filter(|v| !matches!(*v, "" | "none"));
    let first = all.next()?;
    all.all(|v| v == first).then(|| first.to_string())
}

/// A plain colour a layer has, that its own style writes and that no variable sets.
pub(crate) struct Written {
    pub stroke: bool,
    pub at: usize,
    pub color: Rgba,
}
pub(crate) fn written_colors(s: Said, id: Id, paints: &[Fill]) -> Vec<Written> {
    let d = s.doc;
    let mut out = vec![];
    if is_drawing(d, id) {
        for (stroke, what) in [(false, "fill"), (true, "stroke")] {
            if let Some(color) = ink_of(d, id, what).and_then(|v| Rgba::parse(&v)) {
                out.push(Written { stroke, at: 0, color })
            }
        }
        return out;
    }
    let own = |names: &[&str]| names.iter().any(|n| !s.own(id, n).is_empty());
    let mine = if d.is_text_layer(id) { own(&["color", "background-image"]) } else { own(&["background", "background-color", "background-image"]) };
    if mine && paints.iter().all(can_be_written) {
        out.extend(plain(paints, false))
    }
    if own(&["border", "border-color", "outline", "outline-color"]) {
        let all = strokes(s, id);
        // Sides of their own may each have a colour.
        if all.sides.is_none() {
            let paints: Vec<Fill> = all.list.into_iter().map(|l| l.paint).collect();
            out.extend(plain(&paints, true))
        }
    }
    out
}
fn plain(paints: &[Fill], stroke: bool) -> impl Iterator<Item = Written> {
    paints.iter().enumerate().filter(|(_, f)| f.kind == Paint::Solid && f.shown && f.follows.is_none()).map(move |(at, f)| Written { stroke, at, color: f.ink() })
}
/// Whether the paints can be written again as they are: a picture that was worked on cannot.
fn can_be_written(f: &Fill) -> bool {
    !f.kind.is_media() || f.opacity == 1.0 && !f.is_adjusted() && f.scale != Scale::Crop
}

/// The paints of a layer, the lowest first; none for what only holds others.
pub(crate) fn paints(s: Said, id: Id, w: What) -> Vec<Fill> {
    if matches!(w, What::Set | What::Group | What::Section | What::Joined) { vec![] } else { fills(s, id) }
}

/// The one colour a layer shows over `behind`; `None` when there is no one colour: a picture or a
/// gradient shows through, or nothing opaque is under what is see-through.
pub(crate) fn seen_color(paints: &[Fill], behind: Option<Rgba>) -> Option<Rgba> {
    let mut out = behind;
    for f in paints.iter().filter(|f| f.shown) {
        let c = f.ink();
        out = match f.kind {
            Paint::Solid if c.a >= 1.0 => Some(c),
            Paint::Solid => out.map(|under| over(c, under)),
            _ => None,
        }
    }
    out
}
/// A see-through colour over an opaque one.
pub(crate) fn over(top: Rgba, under: Rgba) -> Rgba {
    let k = top.a.clamp(0.0, 1.0);
    let part = |a: f32, b: f32| a * k + b * (1.0 - k);
    // As a screen shows it: 256 steps.
    Rgba::of(Rgba { r: part(top.r, under.r), g: part(top.g, under.g), b: part(top.b, under.b), a: 1.0 }.bits())
}

fn linear(v: f32) -> f32 {
    if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}
/// How well two colours tell apart, from 1 to 21, as WCAG measures it.
pub(crate) fn contrast(a: Rgba, b: Rgba) -> f32 {
    let light = |c: Rgba| 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
    let (a, b) = (light(a), light(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}
/// How far a colour is from grey: the strongest of its parts less the weakest.
pub(crate) fn chroma(c: Rgba) -> f32 {
    c.r.max(c.g).max(c.b) - c.r.min(c.g).min(c.b)
}

/// The words of a name, small, split where its letters say so: `IconButton2` is `icon`, `button`, `2`.
pub fn name_words(name: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut last = ' ';
    for c in name.chars() {
        if c.is_alphanumeric() {
            let starts = !last.is_alphanumeric() || c.is_uppercase() && !last.is_uppercase() || c.is_numeric() && last.is_alphabetic();
            if starts {
                out.push(String::new())
            }
            out.last_mut().expect("one was started").extend(c.to_lowercase())
        }
        last = c
    }
    out
}
/// Whether a layer has the name its kind gave it, such as `Frame 12`.
pub fn is_plain_name(name: &str) -> bool {
    const KINDS: [&str; 14] = ["component", "div", "ellipse", "frame", "group", "instance", "line", "polygon", "rectangle", "section", "slice", "star", "text", "vector"];
    let stem = name.trim_end_matches(|c: char| c.is_ascii_digit()).trim_end();
    KINDS.iter().any(|k| k.eq_ignore_ascii_case(stem))
}
