// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Eyes for the tests: enough of a browser's layout for rows, columns and what stands freely.
use kalka_doc::{Doc, Id, px};
use kalka_edit::*;
use kalka_gfx::Rect;
use kalka_vector::{Matrix, pt};

fn length(v: &str, all: f32) -> Option<f32> {
    if let Some(v) = v.strip_prefix("calc(50% ").and_then(|v| v.strip_suffix(')')) {
        return Some(all / 2.0 + v.replace(' ', "").trim_end_matches("px").parse::<f32>().unwrap());
    }
    v.strip_suffix('%').map(|n| n.parse::<f32>().unwrap() / 100.0 * all).or_else(|| px(v))
}
fn shown(d: &Doc, id: Id) -> Vec<Id> {
    d.layers(id).filter(|c| !floats(d, *c)).collect()
}
/// The size a layer has by itself, in this room.
fn own_size(d: &Doc, id: Id, room: (f32, f32)) -> (f32, f32) {
    let v = |n: &str, all: f32| length(&d.look(id, n), all);
    let both = |a: &str, b: &str, all: f32| Some(all - v(a, all)? - v(b, all)?).filter(|_| floats(d, id));
    let (w, h) = (v("width", room.0).or(both("left", "right", room.0)), v("height", room.1).or(both("top", "bottom", room.1)));
    let kids: Vec<(f32, f32)> = shown(d, id).into_iter().map(|c| own_size(d, c, (0.0, 0.0))).collect();
    let [t, r, b, l] = padding_of(d, id);
    let gap = kids.len().saturating_sub(1) as f32 * gaps_of(d, id).0;
    let (sum, most) = (|f: fn(&(f32, f32)) -> f32| kids.iter().map(f).sum::<f32>(), |f: fn(&(f32, f32)) -> f32| kids.iter().map(f).fold(0.0, f32::max));
    let inner = if flow_of(d, id) == Flow::Row { (sum(|k| k.0) + gap, most(|k| k.1)) } else { (most(|k| k.0), sum(|k| k.1) + if flow_of(d, id) == Flow::Column { gap } else { 0.0 }) };
    (w.unwrap_or(inner.0 + l + r), h.unwrap_or(inner.1 + t + b))
}
/// The flat box of a layer.
fn flat(d: &Doc, id: Id) -> Rect {
    if d.is_artboard(id) {
        let (p, s) = (d.place(id), own_size(d, id, (0.0, 0.0)));
        return Rect::new(p.0, p.1, s.0, s.1);
    }
    let parent = d.parent(id).unwrap();
    let up = flat(d, parent);
    let v = |n: &str, all: f32| length(&d.look(id, n), all);
    if floats(d, id) {
        let (w, h) = own_size(d, id, (up.w, up.h));
        let at = |near: Option<f32>, far: Option<f32>, all: f32, long: f32| near.or(far.map(|f| all - f - long)).unwrap_or(0.0);
        return Rect::new(up.x + at(v("left", up.w), v("right", up.w), up.w, w), up.y + at(v("top", up.h), v("bottom", up.h), up.h, h), w, h);
    }
    let row = flow_of(d, parent) == Flow::Row;
    let [t, r, b, l] = padding_of(d, parent);
    let (room, gap) = ((up.w - l - r, up.h - t - b), if flow_of(d, parent) == Flow::Block { 0.0 } else { gaps_of(d, parent).0 });
    let kids = shown(d, parent);
    let fills = |c: Id| sizing_of(d, c, if row { Axis::X } else { Axis::Y }) == Sizing::Fill;
    let long = |s: (f32, f32)| if row { s.0 } else { s.1 };
    let used: f32 = kids.iter().filter(|c| !fills(**c)).map(|c| long(own_size(d, *c, room))).sum::<f32>() + gap * (kids.len() - 1) as f32;
    let each = (long(room) - used) / kids.iter().filter(|c| fills(**c)).count().max(1) as f32;
    let (mut x, mut y) = (up.x + l, up.y + t);
    for c in kids {
        let mut s = own_size(d, c, room);
        if fills(c) {
            if row { s.0 = each } else { s.1 = each }
        }
        if c == id {
            let shift = |n: &str| px(&d.look(id, n)).unwrap_or(0.0);
            // What is over the middle or the end of its line.
            let slack = match &*d.look(parent, "align-items") {
                "center" => 0.5,
                "flex-end" => 1.0,
                _ => 0.0,
            };
            if row { y += (room.1 - s.1) * slack } else { x += (room.0 - s.0) * slack }
            return Rect::new(x + shift("left"), y + shift("top"), s.0, s.1);
        }
        if row { x += s.0 + gap } else { y += s.1 + gap }
    }
    unreachable!()
}
fn seen(d: &Doc, id: Id) -> Rect {
    let r = flat(d, id);
    let mut p = [pt(r.x, r.y), pt(r.right(), r.y), pt(r.right(), r.bottom()), pt(r.x, r.bottom())];
    for u in d.up(id).filter(|u| d.is_layer(*u)) {
        let v = d.look(u, "transform");
        if !v.is_empty() {
            let c = flat(d, u).center();
            let mut m = Matrix::turn(turn_of(d, u));
            if v.contains("scaleX(-1)") {
                m = m * Matrix::scale(-1.0, 1.0)
            }
            p = p.map(|q| m.about(pt(c.0, c.1)).on(q))
        }
    }
    let x = p.map(|p| p.x as f32);
    let y = p.map(|p| p.y as f32);
    let (l, t) = (x.iter().copied().fold(f32::MAX, f32::min), y.iter().copied().fold(f32::MAX, f32::min));
    Rect::new(l, t, x.iter().copied().fold(f32::MIN, f32::max) - l, y.iter().copied().fold(f32::MIN, f32::max) - t)
}

/// What a joined shape is made of.
fn unpainted(d: &Doc, id: Id) -> bool {
    d.up(id).any(|i| d.is_source(i))
}

/// What the canvas last painted, for the pointer.
pub struct Eyes(Vec<(Id, Id, Rect)>);
/// Sees layers where they are, but nothing under a point.
#[allow(dead_code)]
pub const BLIND: Eyes = Eyes(vec![]);
pub fn eyes(e: &Editor) -> Eyes {
    let d = &e.doc;
    Eyes(d.layers(e.body()).flat_map(|b| d.walk(b).filter(|l| d.is_layer(*l) && !unpainted(d, *l)).map(move |l| (b, l, seen(d, l)))).collect())
}
impl Sight for Eyes {
    fn rect_of(&self, d: &Doc, id: Id) -> Option<Rect> {
        (!unpainted(d, id)).then(|| seen(d, id))
    }
    fn hits(&self, x: f32, y: f32, thin: f32) -> Vec<Id> {
        let near = |r: Rect| r.holds(x, y) || r.w.min(r.h) < thin && r.grown(thin).holds(x, y);
        let Some(b) = self.0.iter().rev().find(|l| near(l.2)).map(|l| l.0) else { return vec![] };
        self.0.iter().rev().filter(|l| l.0 == b && near(l.2)).map(|l| l.1).collect()
    }
    fn boards(&self) -> Vec<(Id, Rect)> {
        self.0.iter().filter(|l| l.0 == l.1).map(|l| (l.0, l.2)).collect()
    }
    fn layers_of(&self, b: Id) -> Vec<(Id, Rect)> {
        self.0.iter().filter(|l| l.0 == b).map(|l| (l.1, l.2)).collect()
    }
}
