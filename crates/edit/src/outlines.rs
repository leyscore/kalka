// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What layers cover, as paths: their boxes with round corners, their drawings, their lines.
use crate::drawn::{px_or_number, read_transform, view_of};
use crate::flow::kind_of;
use crate::turn::Frame;
use kalka_doc::{Doc, Id, Name, is_void, name};
use kalka_style::paint::{fills, ink};
use kalka_style::stroke::{Align, strokes};
use kalka_style::{Fill, Rgba, Said, flow};
use crate::Sight;
use kalka_vector::{Cap, Corner, Join, Loop, Matrix, Path, Pen, Pt, Seg, Shape, dashed, join, outline, pt};

/// What of a layer is wanted.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Part {
    /// All that is seen of it.
    Whole,
    /// Its strokes, and those of what it holds.
    Line,
    /// What is within its strokes.
    Inside,
}

/// The letters of texts as paths, each from the corner of its box: the page knows them, not the document.
pub(crate) type Inks = std::collections::HashMap<Id, Path>;
/// Where a layer is, given what holds it.
pub(crate) type At<'a> = &'a dyn Fn(Id, &Frame) -> Option<Frame>;

/// Several shapes as one path.
pub(crate) fn one(mut all: Vec<Shape>) -> Path {
    if all.len() == 1 && !all[0].odd { all.remove(0).path } else { join(&all, Join::Union) }
}

/// What a layer standing at `f` covers. `None` when no path says it: a picture, words.
pub(crate) fn outline_of(d: &Doc, inks: &Inks, id: Id, f: &Frame, at: At, part: Part) -> Option<Path> {
    let (w, h) = (f64::from(f.r.w), f64::from(f.r.h));
    let onto = f.m * Matrix::moved(f.r.x.into(), f.r.y.into());
    let mut out: Vec<Shape> = vec![];
    if d.node(id).tag_name() == name::SVG && !d.is_text_layer(id) {
        drawing(d, id, &(onto * view_of(d, id, w, h)), part, &mut out);
        return Some(one(out));
    }
    if d.is_text_layer(id) {
        return if part == Part::Line { Some(Path::default()) } else { inks.get(&id).map(|p| p.through(&onto)) };
    }
    if is_void(d.node(id).tag()) || matches!(d.node(id).tag(), "video" | "canvas" | "iframe") || matches!(kind_of(d, id), "section" | "component-set") {
        return None;
    }
    let kids: Vec<Id> = d.layers(id).filter(|k| !d.has_attr(*k, name::HIDDEN)).collect();
    let s = Said::of(d);
    let line = strokes(s, id);
    let top = line.list.iter().rev().find(|l| l.paint.shown && l.weight > 0.0);
    // What holds layers covers its own box only when it is painted.
    if part != Part::Line && (kids.is_empty() || top.is_some() || fills(s, id).iter().any(|f| f.shown)) {
        out.push(round_box(d, id, w, h, [0.0; 4]).into())
    }
    if let Some(l) = top.filter(|l| part == Part::Line || part == Part::Whole && l.align != Align::Inside) {
        let wide = line.sides.unwrap_or([l.weight; 4]).map(f64::from);
        let out_by = match l.align {
            Align::Inside => 0.0,
            Align::Center => 0.5,
            Align::Outside => 1.0,
        };
        if l.dash.is_empty() || line.sides.is_some() {
            let (outer, inner) = (round_box(d, id, w, h, wide.map(|n| -n * out_by)), round_box(d, id, w, h, wide.map(|n| n * (1.0 - out_by))));
            out.push(if inner.is_empty() { outer } else { join(&[outer.into(), inner.into()], Join::Subtract) }.into())
        } else {
            let middle = |by: f64| round_box(d, id, w, h, wide.map(|n| n * (by - out_by)));
            let pen = Pen { width: l.weight.into(), ..Pen::default() };
            let dash: Vec<f64> = l.dash.iter().copied().map(f64::from).collect();
            if l.dash == l.dashes() {
                out.push(css_dashes(&middle(0.0), &middle(0.5), pen).into())
            } else {
                out.push(outline(&dashed(&middle(0.5), &dash), pen).into())
            }
        }
    }
    for s in &mut out {
        s.path = s.path.through(&onto)
    }
    for k in kids {
        out.push(outline_of(d, inks, k, &at(k, f)?, at, part)?.into())
    }
    Some(one(out))
}

/// The dashes of a box as a browser draws them: gaps are stretched so that the dashes come out even, along
/// each side of a box with sharp corners, or once around it.
fn css_dashes(outer: &Path, middle: &Path, pen: Pen) -> Path {
    let w = pen.width;
    let (dash, gap) = if w >= 3.0 { (w * 2.0, w) } else { (w * 3.0, w * 2.0) };
    let sharp = outer.loops.iter().all(|l| l.segs.iter().all(|s| s.steps(0.05) == 1));
    let far = |p: &Path| -> f64 { p.loops.iter().flat_map(|l| &l.segs).map(Seg::long).sum() };
    if !sharp {
        let long = far(middle);
        let n = (long / (dash + gap)).round().max(1.0);
        return outline(&dashed(middle, &[dash, (long / n - dash).max(0.0)]), pen);
    }
    let mut out: Vec<Shape> = vec![];
    for s in outer.loops.iter().flat_map(|l| &l.segs).filter(|s| s.long() > 0.0) {
        let (a, b) = (s.at(0.0), s.at(1.0));
        let long = a.dist(b);
        // The box goes clockwise: inside is on the right.
        let by = pt(-(b.y - a.y) / long * w / 2.0, (b.x - a.x) / long * w / 2.0);
        let side = Path { loops: vec![Loop { segs: vec![Seg::line(a + by, b + by)], closed: false }] };
        let n = ((long + gap) / (dash + gap)).round();
        let dashes = if n < 2.0 { side } else { dashed(&side, &[dash, ((long - n * dash) / (n - 1.0)).max(0.0)]) };
        out.push(outline(&dashes, pen).into())
    }
    join(&out, Join::Union)
}

/// The box of a layer with its round corners, each side this much further in.
fn round_box(d: &Doc, id: Id, w: f64, h: f64, by: [f64; 4]) -> Path {
    let [t, r, b, l] = by;
    let (wide, high) = (w - l - r, h - t - b);
    if wide <= 0.0 || high <= 0.0 {
        return Path::default();
    }
    let into = Matrix::moved(l, t);
    let said = d.look(id, "border-radius");
    let share = said.strip_suffix('%').and_then(|v| v.trim().parse::<f64>().ok());
    if share.is_some_and(|k| k >= 50.0) {
        return Path::ellipse(wide, high).through(&into);
    }
    let radii = match share {
        Some(k) => [w.min(h) * k / 100.0; 4],
        None => flow::corners(Said::of(d), id).map(f64::from),
    };
    // A sharp corner stays sharp further out.
    let near = [t.max(l), t.max(r), b.max(r), b.max(l)];
    Path::rounded(wide, high, std::array::from_fn(|i| if radii[i] > 0.0 { (radii[i] - near[i]).max(0.0) } else { 0.0 })).through(&into)
}

/// The shapes of a drawing. `m` leads from its units to where they are wanted.
fn drawing(d: &Doc, id: Id, m: &Matrix, part: Part, out: &mut Vec<Shape>) {
    let s = Said::of(d);
    // What a stroke with widths or a brush covers stands for it.
    let swollen = d.children(id).any(|k| d.has_attr(k, name::KALKA_SWELL));
    for k in d.children(id).filter(|k| d.node(*k).tag_name().is_ink() && !d.has_attr(*k, name::HIDDEN)) {
        let m = *m * read_transform(d.attr(k, Name::of("transform")));
        if d.node(k).tag_name() == name::G {
            drawing(d, k, &m, part, out);
            continue;
        }
        let p = path_of(d, k);
        if p.is_empty() {
            continue;
        }
        let none = |v: &str| matches!(v, "none" | "transparent");
        if d.has_attr(k, name::KALKA_SWELL) {
            if part != Part::Inside && !none(&ink(s, k, "fill")) {
                out.push(join(&[p.through(&m).into()], Join::Union).into())
            }
            continue;
        }
        if part != Part::Line && d.node(k).tag_name() != name::LINE && !none(&ink(s, k, "fill")) {
            out.push(Shape { path: p.through(&m), odd: ink(s, k, "fill-rule") == "evenodd" })
        }
        let line = ink(s, k, "stroke");
        if part != Part::Inside && !swollen && !line.is_empty() && !none(&line) {
            let pen = pen_of(s, k);
            let dash: Vec<f64> = ink(s, k, "stroke-dasharray").split([' ', ',']).filter_map(px_or_number).collect();
            if pen.width > 0.0 {
                out.push(outline(&dashed(&p, &dash), pen).through(&m).into())
            }
        }
    }
}

/// Whether a point of the canvas is in the box of a drawing or of an ellipse, but not on what it draws.
pub(crate) fn misses(d: &Doc, id: Id, s: &impl Sight, p: Pt, reach: f64) -> bool {
    /// Beyond this many letters of paths, looking is no longer free while the pointer moves.
    const LONG: usize = 40_000;
    let drawn = d.node(id).tag_name() == name::SVG && !d.is_text_layer(id) && !d.is_joined(id);
    if !drawn && kind_of(d, id) != "ellipse" {
        return false;
    }
    let Some(f) = s.frame_of(d, id) else { return false };
    let (w, h) = (f64::from(f.r.w), f64::from(f.r.h));
    let onto = f.m * Matrix::moved(f.r.x.into(), f.r.y.into());
    if !drawn {
        let Some(q) = onto.back().map(|b| b.on(p)) else { return false };
        return w > 0.0 && h > 0.0 && ((q.x / w - 0.5).hypot(q.y / h - 0.5) - 0.5) * w.min(h) > reach;
    }
    if d.walk(id).map(|k| d.attr(k, Name::of("d")).len()).sum::<usize>() > LONG {
        return false;
    }
    !drawing_holds(d, id, &(onto * view_of(d, id, w, h)), p, reach)
}
fn drawing_holds(d: &Doc, id: Id, m: &Matrix, p: Pt, reach: f64) -> bool {
    let s = Said::of(d);
    let none = |v: &str| matches!(v, "none" | "transparent");
    d.children(id).filter(|k| d.node(*k).tag_name().is_ink() && !d.has_attr(*k, name::HIDDEN)).any(|k| {
        if d.node(k).tag_name() == name::DEFS {
            return false;
        }
        let m = *m * read_transform(d.attr(k, Name::of("transform")));
        if d.node(k).tag_name() == name::G {
            return drawing_holds(d, k, &m, p, reach);
        }
        let path = path_of(d, k);
        let Some(q) = m.back().map(|b| b.on(p)) else { return false };
        // A picture, words, something else drawn: its box is all that is known.
        if path.is_empty() {
            return !matches!(d.node(k).tag(), "title" | "desc" | "style" | "clippath" | "clipPath" | "mask");
        }
        if d.node(k).tag_name() != name::LINE && !none(&ink(s, k, "fill")) && path.holds(q) {
            return true;
        }
        let line = ink(s, k, "stroke");
        let wide = if line.is_empty() || none(&line) { 0.0 } else { pen_of(s, k).width / 2.0 };
        let far = path.segs().map(|g| g.at(g.nearest(q).0).dist(q)).fold(f64::MAX, f64::min);
        far <= wide + reach / m.det().abs().sqrt().max(1e-9)
    })
}

/// How a part of a drawing strokes its path.
pub(crate) fn pen_of(s: Said, k: Id) -> Pen {
    let num = |n: &str, other: f64| px_or_number(&ink(s, k, n)).unwrap_or(other);
    Pen {
        width: num("stroke-width", 1.0),
        cap: match &*ink(s, k, "stroke-linecap") {
            "round" => Cap::Round,
            "square" => Cap::Square,
            _ => Cap::Butt,
        },
        corner: match &*ink(s, k, "stroke-linejoin") {
            "round" => Corner::Round,
            "bevel" => Corner::Bevel,
            _ => Corner::Miter,
        },
        miter: num("stroke-miterlimit", 4.0),
    }
}

/// The path a part of a drawing draws, in its own units.
pub(crate) fn path_of(d: &Doc, k: Id) -> Path {
    let n = |a: &str| px_or_number(d.attr(k, Name::of(a))).unwrap_or(0.0);
    let round = |x: f64, y: f64, rx: f64, ry: f64| Path::ellipse(rx * 2.0, ry * 2.0).through(&Matrix::moved(x - rx, y - ry));
    match d.node(k).tag() {
        "path" => Path::read(d.attr(k, Name::of("d"))),
        "rect" => Path::rounded(n("width"), n("height"), [if d.has_attr(k, Name::of("rx")) { n("rx") } else { n("ry") }; 4]).through(&Matrix::moved(n("x"), n("y"))),
        "circle" => round(n("cx"), n("cy"), n("r"), n("r")),
        "ellipse" => round(n("cx"), n("cy"), n("rx"), n("ry")),
        "line" => Path::one(Loop { segs: vec![Seg::line(pt(n("x1"), n("y1")), pt(n("x2"), n("y2")))], closed: false }),
        tag @ ("polygon" | "polyline") => {
            let all: Vec<f64> = d.attr(k, Name::of("points")).split([' ', ',', '\n', '\t']).filter(|p| !p.is_empty()).map_while(|p| p.parse().ok()).collect();
            let points: Vec<_> = all.chunks_exact(2).map(|p| pt(p[0], p[1])).collect();
            if points.len() < 2 {
                return Path::default();
            }
            if tag == "polygon" { Path::one(Loop::polygon(&points)) } else { Path::one(Loop { segs: points.windows(2).map(|p| Seg::line(p[0], p[1])).collect(), closed: false }) }
        }
        _ => Path::default(),
    }
}

/// The paints of a layer that are seen: its fills, else its line, else those of what it holds, the layer
/// on top first.
pub(crate) fn paint_of(d: &Doc, id: Id) -> Vec<Fill> {
    let s = Said::of(d);
    let own: Vec<Fill> = fills(s, id).into_iter().filter(|f| f.shown).collect();
    if !own.is_empty() {
        return own;
    }
    line_of(d, id).map(|f| vec![f]).or_else(|| d.children_back(id).filter(|k| d.is_layer(*k) && !d.has_attr(*k, name::HIDDEN)).map(|k| paint_of(d, k)).find(|p| !p.is_empty())).unwrap_or_default()
}
/// The paint of a layer's line.
fn line_of(d: &Doc, id: Id) -> Option<Fill> {
    strokes(Said::of(d), id).list.into_iter().rev().find(|l| l.paint.shown && l.weight > 0.0).map(|l| l.paint)
}
/// The paint of a layer's line, or of the first one in it that has a line.
pub(crate) fn line_in(d: &Doc, id: Id) -> Option<Fill> {
    line_of(d, id).or_else(|| d.layers(id).filter(|k| !d.has_attr(*k, name::HIDDEN) && !d.is_source(*k)).find_map(|k| line_in(d, k)))
}
/// What a shape made of others is painted with when none of them says.
pub(crate) fn grey() -> Vec<Fill> {
    vec![Fill::solid(Rgba::of(0xd9d9d9ff))]
}
