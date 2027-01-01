// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Vectors whose stroke changes width along the path, is drawn with a brush, or is on one side of its edge. Such a drawing holds two
//! paths: the one a person edits, whose own stroke is not painted, and what the stroke covers, drawn again
//! each time the first changes. The widths and the brush are among the layer's props, with the path as the
//! official app reads it.
//!
//! With the Variable width tool the stroke of the selected vector has a handle across it wherever its width
//! is told.
use crate::drawing::{drawn_for, text};
use crate::drawn::{forget_points, path_in, read_transform, view_of};
use crate::flow::is_closed;
use crate::gesture::{Gesture, Press};
use crate::outlines::{path_of, pen_of};
use crate::{Editor, Sight, Tool, regular_of};
use kalka_doc::{Change, Doc, Id, NONE, Name, name, px};
use kalka_style::paint::ink;
use kalka_style::props::{self, member, num};
use kalka_style::stroke::{Align, drawn, side_of, sided_shape};
use kalka_style::swell::{BRUSH, POINTS, WIDTHS, read_brush, read_points, read_widths, write_points};
use kalka_style::{Fill, Said, Stroke};
use kalka_vector::{Brush, Join, Matrix, Path, Pen, Profile, Pt, Rail, Shape, Swell, Width, brushed, dashed, join, outline, rails, swells, swollen};
use serde_json::{Value, json};


/// The widths told along a vector's stroke; none for a plain one.
pub fn widths_of(d: &Doc, id: Id) -> Vec<Width> {
    member(d, id, WIDTHS).map(|v| read_widths(&v)).unwrap_or_default()
}
/// The brush a vector's stroke is drawn with.
pub fn brush_of(d: &Doc, id: Id) -> Option<Brush> {
    read_brush(&member(d, id, BRUSH)?)
}
fn is_dressed(d: &Doc, id: Id) -> bool {
    d.node(id).tag_name() == name::SVG && [WIDTHS, BRUSH].iter().any(|k| member(d, id, k).is_some())
}
/// Whether what the stroke covers is drawn beside the path: SVG would not draw it so.
fn is_covered(d: &Doc, id: Id) -> bool {
    is_dressed(d, id) || side_of(d, id) != Align::Center
}
/// What the stroke of a vector covers, drawn beside its path.
fn cover_of(d: &Doc, id: Id) -> Option<Id> {
    d.children(id).find(|k| d.has_attr(*k, name::KALKA_SWELL))
}
/// Whether the official app drew the stroke: it leaves no path to edit but the points among the props.
fn is_theirs(d: &Doc, id: Id) -> bool {
    is_dressed(d, id) && cover_of(d, id).is_none() && member(d, id, POINTS).is_some()
}
/// The shape of a line, a polygon or a star, which can be made a path. An arrow is several.
fn lone_shape(d: &Doc, id: Id) -> Option<Id> {
    regular_of(d, id)?;
    let mut all = d.children(id).filter(|k| d.node(*k).tag_name().is_ink() && !d.has_attr(*k, name::KALKA_SWELL));
    all.next().filter(|_| all.next().is_none())
}
/// Whether a layer is a vector whose stroke can be given widths or a brush.
pub fn can_swell(d: &Doc, id: Id) -> bool {
    if d.node(id).tag_name() != name::SVG || d.is_joined(id) || is_closed(d, id) {
        return false;
    }
    is_dressed(d, id) || path_in(d, id).or_else(|| lone_shape(d, id)).is_some_and(|k| !matches!(&*ink(Said::of(d), k, "stroke"), "" | "none"))
}

/// The size a drawing is given, else the one it was drawn for.
fn size_of(d: &Doc, id: Id) -> (f64, f64) {
    let was = drawn_for(d, id);
    let one = |n: &str, was: Option<f32>| f64::from(px(&d.look(id, n)).or(was).unwrap_or(1.0));
    (one("width", was.map(|w| w.0)), one("height", was.map(|w| w.1)))
}
/// The path of a stroke before it swells, from the corner of its layer, and how wide it is there.
fn middle_of(d: &Doc, id: Id) -> Option<(Path, f64)> {
    if is_theirs(d, id) {
        let line = member(d, id, "strokes").as_ref().and_then(|v| Stroke::of_json(v.get(0)?))?;
        return Some((read_points(&member(d, id, POINTS)?), line.weight.into()));
    }
    let k = path_in(d, id).or_else(|| lone_shape(d, id))?;
    let (w, h) = size_of(d, id);
    let m = view_of(d, id, w, h) * read_transform(d.attr(k, Name::of("transform")));
    Some((path_of(d, k).through(&m), pen_of(Said::of(d), k).width * m.det().abs().sqrt()))
}

/// Has a vector hold a path of its own, to be edited: one the official app drew, a line, a star. Inside a
/// step that is open.
fn own_path(d: &mut Doc, id: Id) {
    let attr = |d: &mut Doc, k: Id, n: &str, v: &str| d.set_attr(k, Name::of(n), v);
    if is_theirs(d, id) {
        let first = |d: &Doc, k: &str| member(d, id, k).and_then(|v| v.get(0).cloned());
        let old = d.children(id).find(|k| d.node(*k).tag_name() == name::PATH);
        // Painted anew since, its line is told by the drawing.
        let line = first(d, "strokes").as_ref().and_then(Stroke::of_json).or_else(|| old.and_then(|k| drawn(Said::of(d), id, k)));
        let inside = match member(d, id, "fills") {
            Some(v) => v.get(0).and_then(|v| Fill::of_json(v)).map(|f| f.main_color().with_alpha(f.opacity).css()),
            None => old.map(|k| ink(Said::of(d), k, "fill")),
        };
        let (Some(line), Some(points)) = (line, member(d, id, POINTS)) else { return };
        let path = read_points(&points);
        if path.is_empty() {
            return;
        }
        let (w, h) = size_of(d, id);
        for k in d.children(id).collect::<Vec<_>>() {
            d.remove(k)
        }
        let k = d.create("path");
        d.remove_attr(k, name::KALKA_ID);
        attr(d, k, "d", &path.write());
        attr(d, k, "fill", &inside.filter(|v| !v.is_empty()).unwrap_or("none".into()));
        attr(d, k, "stroke", &line.paint.main_color().with_alpha(line.paint.opacity).css());
        attr(d, k, "stroke-width", &text(line.weight.into()));
        for (n, v, plain) in [("stroke-linecap", line.cap.json(), "NONE"), ("stroke-linejoin", line.join.json(), "MITER")] {
            if v != plain && !v.starts_with("ARROW") {
                attr(d, k, n, &v.to_ascii_lowercase())
            }
        }
        d.insert(k, id, NONE);
        d.remove_attr(id, Name::of("viewbox"));
        attr(d, id, "viewBox", &format!("0 0 {} {}", text(w.max(0.01)), text(h.max(0.01))));
        return;
    }
    if let Some(k) = lone_shape(d, id) {
        let path = path_of(d, k).write();
        d.set_tag(k, "path");
        for n in ["x1", "y1", "x2", "y2", "points"] {
            d.remove_attr(k, Name::of(n))
        }
        attr(d, k, "d", &path);
        d.remove_attr(id, name::KALKA_TYPE);
        props::set(d, id, [("pointCount", None), ("starInnerRadius", None)])
    }
}

/// Whether a list of paints says no more than the drawing does.
fn is_plain(v: &Option<Value>) -> bool {
    let Some(v) = v else { return true };
    let all = v.as_array().map_or(&[][..], |a| a);
    all.len() < 2 && all.iter().all(|p| p.get("type").is_some_and(|t| t == "SOLID") && p.get("visible") != Some(&Value::Bool(false)))
}

/// Draws again what the stroke covers, or lets the path show its own once it is plain.
fn redraw(d: &mut Doc, id: Id, ends: bool) {
    let Some(k) = path_in(d, id).or_else(|| sided_shape(d, id)) else { return };
    let (unseen, shown) = (Name::of("stroke-opacity"), Name::of("fill-opacity"));
    if !is_covered(d, id) {
        if let Some(c) = cover_of(d, id) {
            let faded = d.attr(c, shown).to_string();
            d.remove(c);
            if faded.is_empty() { d.remove_attr(k, unseen) } else { d.set_attr(k, unseen, &faded) }
            for n in ["fills", "strokes"] {
                if is_plain(&member(d, id, n)) {
                    props::set(d, id, [(n, None)])
                }
            }
            forget_points(d, id)
        }
        return;
    }
    let cover = cover_of(d, id).unwrap_or_else(|| {
        let c = d.create("path");
        d.remove_attr(c, name::KALKA_ID);
        d.set_attr(c, name::KALKA_SWELL, "");
        let after = d.next(k).unwrap_or(NONE);
        d.insert(c, id, after);
        c
    });
    // The path hides its stroke, so how much of the paint shows moves to the cover each time one is written.
    match d.attr(k, unseen).to_string() {
        v if v == "0" => {}
        v if v.is_empty() || v == "1" => {
            if d.has_attr(cover, shown) {
                d.remove_attr(cover, shown)
            }
        }
        v => d.set_attr(cover, shown, &v),
    }
    let s = Said::of(d);
    let (path, pen) = (path_of(d, k), pen_of(s, k));
    let line = drawn(s, id, k);
    let w = Swell::new(&widths_of(d, id));
    let side = side_of(d, id);
    let covers = match brush_of(d, id) {
        _ if line.is_none() => Path::default(),
        _ if side != Align::Center => {
            // Twice as wide, one half is on each side: the other is cut away along the edge.
            let dash: Vec<f64> = line.iter().flat_map(|l| &l.dash).copied().map(f64::from).collect();
            let both = outline(&dashed(&path, &dash), Pen { width: pen.width * 2.0, ..pen });
            let within = Shape { path, odd: ink(s, k, "fill-rule") == "evenodd" };
            join(&[both.into(), within], if side == Align::Inside { Join::Intersect } else { Join::Subtract })
        }
        Some(b) => brushed(&path, &b, &w, pen),
        None => swollen(&path, &w, pen),
    };
    // As it is written, a variable staying one.
    let said = [d.style(k, "stroke"), d.attr(k, Name::of("stroke"))].into_iter().find(|v| !v.is_empty()).map_or_else(|| ink(s, k, "stroke"), Into::into);
    let turn = d.attr(k, Name::of("transform")).to_string();
    let mut say = |i: Id, n: &str, v: &str| {
        let n = Name::of(n);
        if v.is_empty() { d.remove_attr(i, n) } else if d.attr(i, n) != v { d.set_attr(i, n, v) }
    };
    say(k, "stroke-opacity", "0");
    say(cover, "d", &covers.write());
    say(cover, "fill", if line.is_some() { &said } else { "none" });
    say(cover, "stroke", "none");
    say(cover, "transform", &turn);
    if !ends || !is_dressed(d, id) {
        return;
    }
    // What the official app draws from.
    let Some((middle, wide)) = middle_of(d, id) else { return };
    let inside = Fill::of_css(&ink(Said::of(d), k, "fill"));
    let mut told = vec![(POINTS, Some(write_points(&middle, inside.is_some()))), ("strokeGeometry", None), ("fillGeometry", None)];
    if is_plain(&member(d, id, "strokes")) {
        told.push(("strokes", Some(line.map(|l| Stroke { weight: wide as f32, ..l }.to_json()).into_iter().collect())))
    }
    if is_plain(&member(d, id, "fills")) {
        told.push(("fills", Some(inside.map(|f| Value::Object(f.to_json())).into_iter().collect())))
    }
    props::set(d, id, told)
}

/// What a step changed of vectors with widths or a brush is drawn again.
pub(crate) fn tend(d: &mut Doc, changes: &[Change], ends: bool) {
    let mut all: Vec<Id> = vec![];
    let mut seen = std::collections::HashSet::new();
    for c in changes {
        match *c {
            // While it is moved, nothing in it changes. A star is drawn again for each size.
            Change::Attr(id, name::STYLE) if !ends && d.node(id).tag_name() == name::SVG && regular_of(d, id).is_none() => {}
            Change::Attr(id, n) => {
                let svg = d.up(id).find(|u| !d.node(*u).tag_name().is_ink()).filter(|u| d.node(*u).tag_name() == name::SVG);
                // A drawing of the official app stays as it is until it is painted or bent.
                all.extend(svg.filter(|u| (is_covered(d, *u) || cover_of(d, *u).is_some()) && !(n == name::STYLE && *u == id && is_theirs(d, id))))
            }
            Change::Inserted { node, .. } if ends => {
                if seen.insert(node) {
                    all.extend(d.walk(node).filter(|i| d.node(*i).tag_name() == name::SVG && !is_theirs(d, *i) && is_covered(d, *i)))
                }
            }
            _ => {}
        }
    }
    all.sort_unstable();
    all.dedup();
    for id in all {
        if is_theirs(d, id) {
            own_path(d, id)
        }
        redraw(d, id, ends)
    }
}

fn set_widths(d: &mut Doc, id: Id, all: &[Width]) {
    own_path(d, id);
    let list = all.iter().map(|w| json!({ "position": num(w.at as f32), "ascent": num(w.left as f32), "descent": num(w.right as f32) })).collect();
    props::set(d, id, [(WIDTHS, (!all.is_empty()).then_some(list))])
}

/// What a drag of a width's handle changes.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Pulls {
    Both,
    Left,
    Right,
    /// Its place along the path.
    Along,
}
/// The handle of a width in hand: its layer, which line of the path, which width.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Brim {
    id: Id,
    rail: usize,
    width: usize,
    pulls: Pulls,
}
/// The width picked last, and where the pointer would tell another: which line, and how far along.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Swelling {
    pub held: Option<(Id, usize)>,
    near: Option<(usize, f64)>,
}

/// The handle of a width, on the canvas: the path's point, and the stroke's two edges.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct WidthMark {
    pub at: Pt,
    pub left: Pt,
    pub right: Pt,
    pub held: bool,
    /// Only where a press would put one.
    pub faint: bool,
}

/// A stroke on the canvas.
struct Line {
    id: Id,
    rails: Vec<Rail>,
    widths: Vec<Width>,
    /// How wide it is there; below zero when the layer is mirrored, which changes its sides.
    wide: f64,
}
impl Line {
    fn mark(&self, rail: &Rail, far: f64) -> WidthMark {
        let (at, way) = rail.at(far);
        let (l, r) = Swell::new(&self.widths).at(far / rail.long());
        WidthMark { at, left: at - way.side() * (l * self.wide), right: at + way.side() * (r * self.wide), held: false, faint: false }
    }
    /// The place on the stroke under a point, or beside it.
    fn under(&self, at: Pt, near: f64) -> Option<(usize, f64)> {
        let w = Swell::new(&self.widths);
        let one = |(i, r): (usize, &Rail)| {
            let (along, off) = r.nearest(at);
            let (a, b) = w.at(along / r.long());
            (off <= a.max(b) * self.wide.abs() + near).then_some((i, along, off))
        };
        self.rails.iter().enumerate().filter_map(one).min_by(|a, b| a.2.total_cmp(&b.2)).map(|(i, along, _)| (i, along))
    }
}

/// How near the pointer has to be to a handle, and to the stroke, on screen.
const HANDLE_REACH: f64 = 7.0;
const STROKE_REACH: f64 = 10.0;

impl Editor {
    fn swelling_line(&self, s: &impl Sight) -> Option<Line> {
        let id = self.one().filter(|i| self.tool == Tool::Width && can_swell(&self.doc, *i) && self.is_free(*i))?;
        let f = s.frame_of(&self.doc, id)?;
        let (path, wide) = middle_of(&self.doc, id)?;
        let (w, h) = size_of(&self.doc, id);
        // Its frame may give it another size than it says.
        let m = f.m * Matrix::moved(f.r.x.into(), f.r.y.into()) * Matrix::scale(f64::from(f.r.w) / w.max(1e-6), f64::from(f.r.h) / h.max(1e-6));
        let det = m.det();
        Some(Line { id, rails: rails(&path.through(&m)), widths: widths_of(&self.doc, id), wide: wide * det.abs().sqrt() * if det < 0.0 { -1.0 } else { 1.0 } })
    }
    /// The handles of the Variable width tool.
    pub fn width_marks(&self, s: &impl Sight) -> Vec<WidthMark> {
        let Some(l) = self.swelling_line(s) else { return vec![] };
        let mut out: Vec<WidthMark> = l.rails.iter().flat_map(|r| l.widths.iter().map(|w| l.mark(r, w.at * r.long()))).collect();
        for (i, m) in out.iter_mut().enumerate() {
            m.held = self.swelling.held == Some((l.id, i % l.widths.len()))
        }
        if let Some((r, far)) = self.swelling.near.and_then(|(i, far)| Some((l.rails.get(i)?, far))) {
            out.push(WidthMark { faint: true, ..l.mark(r, far) })
        }
        out
    }
    pub(crate) fn point_width(&mut self, s: &impl Sight, at: Pt) {
        self.swelling.near = None;
        let Some(l) = self.swelling_line(s) else { return };
        let near = self.reach(HANDLE_REACH);
        if !self.width_marks(s).iter().any(|m| [m.at, m.left, m.right].iter().any(|p| p.dist(at) <= near)) {
            self.swelling.near = l.under(at, self.reach(STROKE_REACH))
        }
    }
    /// A press of the tool: a handle, or the stroke elsewhere, whose width is then told there. `false` when it
    /// is on neither.
    pub(crate) fn press_width(&mut self, s: &impl Sight, at: Pt, p: &Press) -> bool {
        self.swelling = Swelling::default();
        let Some(mut l) = self.swelling_line(s) else { return false };
        let near = self.reach(HANDLE_REACH);
        // The nearest of the three: on a thin stroke they are all in reach.
        for (i, m) in self.width_marks(s).iter().enumerate() {
            let [mid, left, right] = [m.at, m.left, m.right].map(|p| p.dist(at));
            if mid.min(left).min(right) > near {
                continue;
            }
            let pulls = if mid <= left.min(right) { Pulls::Along } else { edge(p, left < right) };
            let (rail, width) = (i / l.widths.len(), i % l.widths.len());
            self.swelling.held = Some((l.id, width));
            self.gesture = Gesture::Swell(Brim { id: l.id, rail, width, pulls });
            return true;
        }
        let Some((rail, along)) = l.under(at, self.reach(STROKE_REACH)) else { return false };
        let r = &l.rails[rail];
        let place = along / r.long();
        let (left, right) = Swell::new(&l.widths).at(place);
        let (mid, way) = r.at(along);
        // A plain stroke is held at its ends first.
        if l.widths.is_empty() {
            l.widths = vec![Width::plain(0.0), Width::plain(1.0)]
        }
        let i = l.widths.partition_point(|w| w.at <= place).min(if place >= 1.0 { l.widths.len() - 1 } else { l.widths.len() });
        l.widths.insert(i, Width { at: place, left, right });
        self.doc.begin("Change the stroke width");
        set_widths(&mut self.doc, l.id, &l.widths);
        self.doc.tend();
        self.swelling.held = Some((l.id, i));
        self.gesture = Gesture::Swell(Brim { id: l.id, rail, width: i, pulls: edge(p, way.side().dot(at - mid) * l.wide < 0.0) });
        true
    }
    pub(crate) fn drag_width(&mut self, s: &impl Sight, b: Brim, at: Pt) {
        let Some(mut l) = self.swelling_line(s).filter(|l| l.id == b.id && b.width < l.widths.len()) else { return };
        let Some(r) = l.rails.get(b.rail) else { return };
        if !self.doc.is_editing() {
            self.doc.begin("Change the stroke width")
        }
        if b.pulls == Pulls::Along {
            let from = if b.width > 0 { l.widths[b.width - 1].at } else { 0.0 };
            let to = l.widths.get(b.width + 1).map_or(1.0, |w| w.at);
            l.widths[b.width].at = (r.nearest(at).0 / r.long()).clamp(from, to)
        } else {
            let w = &mut l.widths[b.width];
            let (mid, way) = r.at(w.at * r.long());
            let wide = (way.side().dot(at - mid).abs() / l.wide.abs().max(1e-6)).max(0.01);
            if b.pulls != Pulls::Right {
                w.left = wide
            }
            if b.pulls != Pulls::Left {
                w.right = wide
            }
        }
        set_widths(&mut self.doc, l.id, &l.widths)
    }
    /// Takes away the width picked last. `false` when none is.
    pub(crate) fn delete_width(&mut self) -> bool {
        let Some((id, i)) = self.swelling.held.take().filter(|h| self.tool == Tool::Width && self.one() == Some(h.0)) else { return false };
        let mut all = widths_of(&self.doc, id);
        if i >= all.len() {
            return false;
        }
        all.remove(i);
        if !swells(&all) {
            all.clear()
        }
        self.step("Delete a stroke width", |e| set_widths(&mut e.doc, id, &all));
        true
    }

    fn each_stroke(&mut self, label: &str, f: impl Fn(&mut Doc, Id)) {
        let all: Vec<Id> = self.picked().iter().copied().filter(|i| can_swell(&self.doc, *i) && !self.is_locked(*i)).collect();
        self.points = None;
        self.step(label, |e| all.iter().for_each(|i| f(&mut e.doc, *i)))
    }
    /// Gives the strokes of the selection a ready-made profile.
    pub fn set_profile(&mut self, p: Profile) {
        self.each_stroke("Change the width profile", |d, id| set_widths(d, id, &p.widths()))
    }
    /// Draws the strokes of the selection with a brush, or plainly.
    pub fn set_brush(&mut self, b: Option<Brush>) {
        let n = |v: f64| num(v as f32);
        let said = b.map(|b| {
            json!({ "type": if b.tip.scatters() { "SCATTER" } else { "STRETCH" }, "id": b.tip.id(), "gap": n(b.gap), "wiggle": n(b.wiggle), "sizeJitter": n(b.size_jitter),
                "angularJitter": n(b.angle_jitter), "rotation": n(b.rotation), "reverse": b.reverse, "seed": b.seed })
        });
        self.each_stroke(if b.is_some() { "Change the brush" } else { "Remove the brush" }, |d, id| {
            own_path(d, id);
            props::set(d, id, [(BRUSH, said.clone())])
        })
    }
}
fn edge(p: &Press, left: bool) -> Pulls {
    match (p.alt, left) {
        (false, _) => Pulls::Both,
        (_, true) => Pulls::Left,
        _ => Pulls::Right,
    }
}
