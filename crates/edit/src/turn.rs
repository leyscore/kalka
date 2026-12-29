// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers as they are seen, turned and mirrored by their own transform and by those of what holds them.
//!
//! A layer has a flat box, where it would be without any transform, and a matrix from there to the
//! canvas. Styles speak of the flat box; the pointer, of the canvas.
use crate::flow::{Flow, flow_of, place_of};
use crate::tilt::{is_tilted, laid, tilted};
use crate::place::{Axis, PLACE, floats, ground, length, settle};
use crate::{Editor, Sight};
use kalka_doc::{Doc, Id, px};
use kalka_style::props::restyle;
use kalka_style::{Said, flow};
use kalka_gfx::Rect;
use kalka_vector::{Matrix, Pt, pt};

/// A flat box and what puts it on the canvas.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Frame {
    pub r: Rect,
    /// Around its middle, for one that is tilted.
    pub m: Matrix,
    /// How much smaller things get, by point away from its middle. Nothing for one that is not tilted.
    pub lens: Pt,
}
impl Frame {
    pub fn new(r: Rect, m: Matrix) -> Frame {
        Frame { r, m, lens: Pt::default() }
    }
    fn middle(&self) -> Pt {
        pt(self.r.center().0, self.r.center().1)
    }
    /// A point of the flat box, on the canvas.
    pub fn on(&self, p: Pt) -> Pt {
        if self.lens == Pt::default() {
            return self.m.on(p);
        }
        let d = p - self.middle();
        // Not as far as the eye: past it, there is nothing to see.
        self.m.on(self.middle()) + self.m.bend(d) * (1.0 / (1.0 + self.lens.dot(d)).max(0.02))
    }
    /// A point of the canvas, in the flat box. `None` for one seen from its side.
    pub fn back(&self, p: Pt) -> Option<Pt> {
        if self.lens == Pt::default() {
            return self.m.back().map(|m| m.on(p));
        }
        let (q, g, m) = (p - self.m.on(self.middle()), self.lens, &self.m);
        let bent = Matrix { a: m.a - q.x * g.x, c: m.c - q.x * g.y, b: m.b - q.y * g.x, d: m.d - q.y * g.y, e: 0.0, f: 0.0 };
        Some(self.middle() + bent.back()?.on(q))
    }
    /// What it does right around a point of the flat box.
    pub fn tangent(&self, p: Pt) -> Matrix {
        if self.lens == Pt::default() {
            return self.m;
        }
        let (d, g, m) = (p - self.middle(), self.lens, &self.m);
        let w = (1.0 + g.dot(d)).max(0.02);
        let (q, at) = (m.bend(d) * (1.0 / w), self.on(p));
        let t = Matrix { a: (m.a - q.x * g.x) / w, c: (m.c - q.x * g.y) / w, b: (m.b - q.y * g.x) / w, d: (m.d - q.y * g.y) / w, e: 0.0, f: 0.0 };
        let o = at - t.on(p);
        Matrix { e: o.x, f: o.y, ..t }
    }
    /// The canvas point at this share of the width and of the height.
    pub fn at(&self, x: f32, y: f32) -> Pt {
        self.on(pt(self.r.x + self.r.w * x, self.r.y + self.r.h * y))
    }
    /// Its corners on the canvas, clockwise from the top left one.
    pub fn corners(&self) -> [Pt; 4] {
        [self.at(0.0, 0.0), self.at(1.0, 0.0), self.at(1.0, 1.0), self.at(0.0, 1.0)]
    }
    /// The upright rectangle around it.
    pub fn cover(&self) -> Rect {
        if self.m.is_same() { self.r } else { around_points(&self.corners()) }
    }
    pub fn center(&self) -> Pt {
        self.at(0.5, 0.5)
    }
}
pub(crate) fn around_points(p: &[Pt]) -> Rect {
    let (mut a, mut b) = (pt(f64::MAX, f64::MAX), pt(f64::MIN, f64::MIN));
    for p in p {
        a = pt(a.x.min(p.x), a.y.min(p.y));
        b = pt(b.x.max(p.x), b.y.max(p.y))
    }
    Rect::new(a.x as f32, a.y as f32, (b.x - a.x) as f32, (b.y - a.y) as f32)
}

/// A layer in hand: where it is, and what its parent does to it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Held {
    pub id: Id,
    pub frame: Frame,
    pub up: Matrix,
}

impl Held {
    /// How far its own transform moves its middle, in what holds it: `translate(-50%, -50%)` does.
    pub(crate) fn drift(&self) -> Pt {
        let c = pt(self.frame.r.center().0, self.frame.r.center().1);
        self.up.back().unwrap_or_default().on(self.frame.m.on(c)) - c
    }
}

/// The parts of a `transform`, as `("rotate", "30deg")`.
pub(crate) fn parts(v: &str) -> impl Iterator<Item = (&str, &str)> {
    v.split_inclusive(')').filter_map(|p| {
        let (n, a) = p.trim().strip_suffix(')')?.split_once('(')?;
        Some((n.trim(), a.trim()))
    })
}
pub(crate) fn degrees(v: &str) -> f64 {
    let n = |unit: &str| v.strip_suffix(unit).and_then(|n| n.trim().parse::<f64>().ok());
    n("deg").or_else(|| n("grad").map(|g| g * 0.9)).or_else(|| n("rad").map(f64::to_degrees)).or_else(|| n("turn").map(|t| t * 360.0)).unwrap_or(0.0)
}
/// How far a layer is turned by its own transform, in degrees from -180 to 180.
pub fn turn_of(d: &Doc, id: Id) -> f64 {
    let v = d.look(id, "transform");
    let own = parts(&v).filter(|p| matches!(p.0, "rotate" | "rotateZ")).map(|p| degrees(p.1)).sum::<f64>() + degrees(&d.look(id, "rotate"));
    let r = own.rem_euclid(360.0);
    if r > 180.0 { r - 360.0 } else { r }
}
pub(crate) fn number(v: f64) -> String {
    let v = (v * 100.0).round() / 100.0;
    format!("{}", if v == 0.0 { 0.0 } else { v })
}
/// Writes the turn, the other parts of the transform staying.
pub(crate) fn set_turn(d: &mut Doc, id: Id, to: f64) {
    let v = d.look(id, "transform").into_owned();
    let to = to.rem_euclid(360.0);
    let to = if to > 180.0 { to - 360.0 } else { to };
    let mut out: Vec<String> = vec![];
    let mut done = number(to) == "0";
    for (n, a) in parts(&v) {
        if !matches!(n, "rotate" | "rotateZ") {
            // A mirrored layer turns the way it is seen to.
            if !done && n.starts_with("scale") {
                out.push(format!("rotate({}deg)", number(to)));
                done = true
            }
            out.push(format!("{n}({a})"))
        } else if !done {
            out.push(format!("rotate({}deg)", number(to)));
            done = true
        }
    }
    if !done {
        out.push(format!("rotate({}deg)", number(to)))
    }
    restyle(d, id, &[("transform", out.join(" ")), ("rotate", String::new())])
}
pub(crate) fn turn_more(d: &mut Doc, id: Id, by: f64) {
    let to = turn_of(d, id) + by;
    set_turn(d, id, to)
}
/// Mirrors a layer over its middle, or takes the mirror away.
pub(crate) fn mirror(d: &mut Doc, id: Id, across: bool) {
    let mark = if across { "scaleX(-1)" } else { "scaleY(-1)" };
    let v = d.look(id, "transform").into_owned();
    let mut all: Vec<String> = parts(&v).map(|(n, a)| format!("{n}({a})")).collect();
    match all.iter().position(|p| p == mark) {
        Some(i) => {
            all.remove(i);
        }
        None => all.push(mark.into()),
    }
    let turn = turn_of(d, id);
    restyle(d, id, &[("transform", &all.join(" "))]);
    // Seen in a mirror, a turn goes the other way.
    if turn != 0.0 {
        set_turn(d, id, -turn)
    }
}

/// What a layer's own transform does, about its middle, for a layer of this size.
pub(crate) fn own_matrix(d: &Doc, id: Id, w: f32, h: f32) -> Matrix {
    let mut m = Matrix::SAME;
    let turn = d.look(id, "rotate");
    if !matches!(&*turn, "" | "none") {
        m = Matrix::turn(degrees(&turn))
    }
    for (n, a) in parts(&d.look(id, "transform")) {
        m = m * part_matrix(n, a, w, h)
    }
    m
}
/// One part of a transform, flat.
pub(crate) fn part_matrix(n: &str, a: &str, w: f32, h: f32) -> Matrix {
    let v: Vec<&str> = a.split(',').map(str::trim).collect();
    let k = |i: usize| v.get(i).and_then(|v| v.parse::<f64>().ok());
    let long = |i: usize, all: f32| v.get(i).and_then(|v| length(v, all)).unwrap_or(0.0);
    match n {
        "rotate" | "rotateZ" => Matrix::turn(degrees(a)),
        "scale" => Matrix::scale(k(0).unwrap_or(1.0), k(1).or(k(0)).unwrap_or(1.0)),
        "scaleX" => Matrix::scale(k(0).unwrap_or(1.0), 1.0),
        "scaleY" => Matrix::scale(1.0, k(0).unwrap_or(1.0)),
        "translate" => Matrix::moved(long(0, w).into(), long(1, h).into()),
        "translateX" => Matrix::moved(long(0, w).into(), 0.0),
        "translateY" => Matrix::moved(0.0, long(0, h).into()),
        _ => Matrix::SAME,
    }
}
/// Works out a layer's flat box from the upright one the engine gives: their middles are the same but
/// for what moves it, and its style or the angle say its size.
pub(crate) fn frame_of(s: &impl Sight, d: &Doc, id: Id) -> Option<Frame> {
    // What a joined shape is made of is not painted: its style says where it is.
    if d.up(id).any(|i| d.is_source(i)) {
        return placed(d, id, &frame_of(s, d, d.parent(id)?)?);
    }
    let seen = s.rect_of(d, id)?;
    let bent = |i: Id| !matches!(&*d.look(i, "transform"), "" | "none") || !matches!(&*d.look(i, "rotate"), "" | "none");
    if !d.up(id).take_while(|i| d.is_layer(*i)).any(bent) {
        return Some(Frame::new(seen, Matrix::SAME));
    }
    let over = match d.parent(id).filter(|p| d.is_layer(*p)) {
        Some(p) => Some(frame_of(s, d, p)?),
        None => None,
    };
    let eye = || over.is_some() && d.parent(id).is_some_and(|p| !matches!(&*d.look(p, "perspective"), "" | "none"));
    if over.is_some_and(|f| f.lens != Pt::default()) || is_tilted(d, id) || eye() {
        let said = (px(&d.look(id, "width")), px(&d.look(id, "height")));
        return tilted(d, id, over.as_ref(), &seen, said);
    }
    let up = over.map_or(Matrix::SAME, |f| f.m);
    let m = up * own_matrix(d, id, 0.0, 0.0);
    let (w, h) = flat_size(d, id, &m, &seen);
    let own = own_matrix(d, id, w, h);
    let c = up.back()?.on(pt(seen.center().0, seen.center().1)) - own.on(Pt::default());
    Some(Frame::new(Rect::new(c.x as f32 - w / 2.0, c.y as f32 - h / 2.0, w, h), up * own.about(c)))
}
fn flat_size(d: &Doc, id: Id, m: &Matrix, seen: &Rect) -> (f32, f32) {
    let said = (px(&d.look(id, "width")), px(&d.look(id, "height")));
    if let (Some(w), Some(h)) = said {
        return (w, h);
    }
    // What a box covers: w |a| + h |c| across, w |b| + h |d| down.
    let (a, b, c, e) = (m.a.abs() as f32, m.b.abs() as f32, m.c.abs() as f32, m.d.abs() as f32);
    let k = a * e - b * c;
    if let Some(w) = said.0 {
        return (w, if c > e { (seen.w - w * a) / c } else { (seen.h - w * b) / e }.max(0.0));
    }
    if let Some(h) = said.1 {
        return (if a > b { (seen.w - h * c) / a } else { (seen.h - h * e) / b }.max(0.0), h);
    }
    // At 45 degrees every box of the same round covers as much: take a square.
    if k.abs() < 0.02 {
        let side = seen.w / (a + c).max(0.01);
        return (side, side);
    }
    (((seen.w * e - seen.h * c) / k).max(0.0), ((seen.h * a - seen.w * b) / k).max(0.0))
}

/// Where a layer that says its place and its size is, in one that is there.
pub(crate) fn placed(d: &Doc, id: Id, up: &Frame) -> Option<Frame> {
    let room = flow::room(Said::of(d), d.parent(id)?, place_of(&up.r));
    let one = |a: Axis, from: f32, all: f32| {
        let said = |n: &str| length(&d.look(id, n), all);
        let (near, far, size) = (said(a.near()), said(a.far()), said(a.size()));
        let size = size.or(near.zip(far).map(|(n, f)| all - n - f)).unwrap_or(0.0);
        (from + near.or(far.map(|f| all - f - size)).unwrap_or(0.0), size)
    };
    let ((x, w), (y, h)) = (one(Axis::X, room.x, room.w), one(Axis::Y, room.y, room.h));
    Some(laid(d, id, up, Rect::new(x, y, w, h)))
}

/// The matrix that puts a frame's content on the canvas.
pub(crate) fn matrix_of(d: &Doc, s: &impl Sight, id: Id) -> Matrix {
    if d.is_layer(id) { s.frame_of(d, id).map_or(Matrix::SAME, |f| f.m) } else { Matrix::SAME }
}

/// How far outside a corner a layer is turned from, and how far from its edge the handle that turns it
/// stands, in points.
const TURN_REACH: f64 = 16.0;
const STALK: f64 = 24.0;

/// Layers being turned, as they were.
#[derive(Clone, Debug)]
pub(crate) struct Spin {
    held: Vec<Held>,
    /// How each was turned, and whether it is seen in a mirror, where turns go the other way.
    was: Vec<(f64, bool)>,
    about: Pt,
    /// Where the pointer took them, in degrees around the middle.
    from: f64,
}
fn heading(from: Pt, to: Pt) -> f64 {
    (to.y - from.y).atan2(to.x - from.x).to_degrees()
}

impl Editor {
    /// The handle that turns the layer selected, and the point of its edge it stands on.
    pub fn stalk(&self, s: &impl Sight) -> Option<(Pt, Pt)> {
        let id = self.one().filter(|i| !self.doc.is_artboard(*i) && self.can_resize(*i) && self.has_grips())?;
        let f = s.frame_of(&self.doc, id)?;
        let foot = f.at(0.5, 0.0);
        // Away from the middle: over it, unless it is upside down.
        Some((foot + (foot - f.center()).unit() * (STALK / f64::from(self.camera.zoom)), foot))
    }
    /// Whether a drag from a point of the view turns the selection: from the handle over it, or from just
    /// outside a corner.
    pub fn turns_at(&self, s: &impl Sight, x: f32, y: f32) -> bool {
        if !self.has_grips() || self.picked.is_empty() || self.picked.iter().any(|p| self.doc.is_artboard(*p) || !self.can_resize(*p)) {
            return false;
        }
        let at = self.camera.to_canvas(x, y);
        let (at, zoom) = (pt(at.0, at.1), f64::from(self.camera.zoom));
        let far = |p: Pt| at.dist(p) * zoom;
        if self.stalk(s).is_some_and(|k| far(k.0) <= 7.0) {
            return true;
        }
        let Some(f) = self.frame(s) else { return false };
        let Some(p) = f.back(at) else { return false };
        let inside = f.r.holds(p.x as f32, p.y as f32);
        !inside && f.corners().iter().any(|c| far(*c) <= TURN_REACH)
    }
    pub(crate) fn hold_turn(&self, s: &impl Sight, at: (f32, f32)) -> Option<Spin> {
        let held = self.hold_all(s);
        let about = self.frame(s)?.center();
        let was = held.iter().map(|h| (turn_of(&self.doc, h.id), h.up.det() < 0.0)).collect();
        Some(Spin { held, was, about, from: heading(about, pt(at.0, at.1)) })
    }
    /// Turns what is in hand to follow the pointer, by whole degrees, or by 15 with `steps`.
    pub(crate) fn spin(&mut self, s: &impl Sight, g: &Spin, at: (f32, f32), steps: bool) {
        let by = heading(g.about, pt(at.0, at.1)) - g.from;
        let unit = if steps { 15.0 } else { 1.0 };
        // Alone, it is the layer's own angle that is round.
        let base = if let [w] = g.was[..] { w } else { (0.0, false) };
        let sense = |mirrored: bool| if mirrored { -1.0 } else { 1.0 };
        let by = (((base.0 + by * sense(base.1)) / unit).round() * unit - base.0) * sense(base.1);
        for (h, w) in g.held.iter().zip(&g.was) {
            set_turn(&mut self.doc, h.id, w.0 + by * sense(w.1));
            if g.held.len() > 1 {
                self.recenter(s, h, Matrix::turn(by).about(g.about).on(h.frame.center()))
            }
        }
    }
    pub(crate) fn end_turn(&mut self, s: &impl Sight, g: &Spin) {
        self.refit_around(s, g.held.iter().map(|h| h.id).collect::<Vec<_>>())
    }
}

impl Editor {
    pub(crate) fn hold(&self, s: &impl Sight, id: Id) -> Option<Held> {
        let frame = s.frame_of(&self.doc, id)?;
        let over = self.doc.parent(id).filter(|p| self.doc.is_layer(*p)).and_then(|p| s.frame_of(&self.doc, p));
        Some(Held { id, frame, up: over.map_or(Matrix::SAME, |f| f.tangent(frame.middle())) })
    }
    /// The selected layers in the order of the page, with where they are.
    pub(crate) fn hold_all(&self, s: &impl Sight) -> Vec<Held> {
        self.in_order().into_iter().filter_map(|i| self.hold(s, i)).collect()
    }

    /// Puts a layer in another parent, before one of its children, seen on the canvas where it was: its
    /// middle at `center`, turned as `h` says. In a frame that lays out, the frame decides, unless `free`.
    pub(crate) fn adopt(&mut self, s: &impl Sight, h: &Held, parent: Id, before: Id, center: Pt, free: bool) -> bool {
        if !self.may_go_in(h.id, parent) {
            return false;
        }
        let own = self.own_size(h.id, &h.frame.r);
        let into = matrix_of(&self.doc, s, parent);
        // Before it comes in: a layer without a place would make its parent one that lays out.
        let free = free || flow_of(&self.doc, parent) == Flow::Free;
        self.doc.move_to(h.id, parent, before);
        restyle(&mut self.doc, h.id, &own);
        let bend = h.up.angle() - into.angle();
        if bend.abs() > 0.01 {
            turn_more(&mut self.doc, h.id, bend)
        }
        if !self.doc.is_layer(parent) {
            restyle(&mut self.doc, h.id, &PLACE);
            restyle(&mut self.doc, h.id, &[("position", "relative")]);
            self.center_at(s, h, parent, center)
        } else if free {
            // It is pinned as before, counted from its new parent.
            if !floats(&self.doc, h.id) {
                restyle(&mut self.doc, h.id, &PLACE);
                restyle(&mut self.doc, h.id, &[("position", "absolute")])
            }
            ground(&mut self.doc, parent);
            self.center_at(s, h, parent, center)
        } else {
            settle(&mut self.doc, h.id)
        }
        true
    }

    /// Turns the selection, each layer about the middle of all.
    pub fn turn_by(&mut self, s: &impl Sight, degrees: f64) {
        let all = self.hold_all(s);
        self.step("Rotate", |e| e.turn_held(s, &all, degrees))
    }
    pub(crate) fn turn_held(&mut self, s: &impl Sight, all: &[Held], degrees: f64) {
        let Some(cover) = all.iter().map(|h| h.frame.cover()).reduce(|a, b| a.around(&b)) else { return };
        let about = pt(cover.center().0, cover.center().1);
        for h in all {
            turn_more(&mut self.doc, h.id, degrees);
            if all.len() > 1 {
                self.recenter(s, h, Matrix::turn(degrees).about(about).on(h.frame.center()))
            }
        }
    }
    /// Has a layer's middle be at a point of the canvas. One its parent lays out stays.
    pub(crate) fn recenter(&mut self, s: &impl Sight, h: &Held, to: Pt) {
        if floats(&self.doc, h.id) {
            let by = h.up.back().unwrap_or_default().bend(to - h.frame.center());
            self.put(s, h.id, &h.frame.r.moved(by.x as f32, by.y as f32), (false, false))
        }
    }
    /// Mirrors the selection over the middle of all.
    pub fn flip(&mut self, s: &impl Sight, across: bool) {
        let all = self.hold_all(s);
        let Some(cover) = all.iter().map(|h| h.frame.cover()).reduce(|a, b| a.around(&b)) else { return };
        let (cx, cy) = (cover.center().0 as f64, cover.center().1 as f64);
        self.step(if across { "Flip horizontal" } else { "Flip vertical" }, |e| {
            for h in &all {
                mirror(&mut e.doc, h.id, across);
                if all.len() > 1 {
                    let c = h.frame.center();
                    e.recenter(s, h, if across { pt(2.0 * cx - c.x, c.y) } else { pt(c.x, 2.0 * cy - c.y) })
                }
            }
        })
    }
}
