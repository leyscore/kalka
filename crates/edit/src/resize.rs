// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers pulled by their handles.
use crate::flow::{is_closed, is_frame, kind_of};
use crate::place::{Axis, Stand, floats};
use crate::snap::Lines;
use crate::turn::{Frame, Held};
use crate::{Editor, Sight};
use kalka_doc::{Id, px, px_text};
use kalka_style::props::restyle;
use kalka_gfx::Rect;
use kalka_vector::{Matrix, pt};

/// A handle of the selection: -1 is left or top, 1 right or bottom, 0 neither.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Grip(pub i8, pub i8);

/// How near a handle has to be, in points.
const REACH: f32 = 6.0;

/// A layer when its handle was taken.
#[derive(Clone, Debug)]
struct Was {
    held: Held,
    stand: Stand,
    floats: bool,
    /// What a group holds, which grows with it.
    inner: Vec<Inner>,
}
/// Left, top, width and height as written, of a layer in a group.
#[derive(Clone, Debug)]
struct Inner {
    id: Id,
    at: [Option<f32>; 4],
}
#[derive(Clone, Debug)]
pub(crate) struct Pull {
    grip: Grip,
    all: Vec<Was>,
    /// The box that has the handles.
    frame: Frame,
    lines: Lines,
}

impl Editor {
    /// The box around the selection: a single layer's turns with it.
    pub fn frame(&self, s: &impl Sight) -> Option<Frame> {
        match self.one() {
            Some(id) => s.frame_of(&self.doc, id),
            None => Some(Frame::new(self.bounds(s)?, Matrix::SAME)),
        }
    }
    /// Whether a layer is all a page of a site shows: as wide as its window, whatever that is.
    pub fn fills(&self, id: Id) -> bool {
        self.window && self.doc.parent(id).is_some_and(|p| self.doc.is_artboard(p))
    }
    pub(crate) fn can_resize(&self, id: Id) -> bool {
        !self.fills(id) && !self.is_locked(id) && !self.doc.parent(id).is_some_and(|p| is_closed(&self.doc, p))
    }
    /// The handle of the selection under a point of the view.
    pub fn grip_at(&self, s: &impl Sight, x: f32, y: f32) -> Option<Grip> {
        if !self.has_grips() || self.picked.is_empty() || !self.picked.iter().all(|p| self.can_resize(*p)) {
            return None;
        }
        let f = self.frame(s)?;
        let at = self.camera.to_canvas(x, y);
        let p = f.back(pt(at.0, at.1))?;
        let (x, y) = (p.x as f32, p.y as f32);
        let reach = REACH / self.camera.zoom;
        if !f.r.grown(reach).holds(x, y) {
            return None;
        }
        // On a small selection handles leave the middle to move it.
        let near = |v: f32, a: f32, b: f32| {
            let reach = reach.min((b - a) / 4.0);
            if v < a + reach { -1 } else if v > b - reach { 1 } else { 0 }
        };
        let g = Grip(near(x, f.r.x, f.r.right()), near(y, f.r.y, f.r.bottom()));
        // A line has two ends and no sides.
        let g = if self.is_line() { Grip(g.0, 0) } else { g };
        (g != Grip(0, 0)).then_some(g)
    }

    pub(crate) fn grab(&self, s: &impl Sight, grip: Grip) -> Option<Pull> {
        let parent = self.doc.parent(*self.picked.first()?)?;
        let lines = self.lines_in(s, parent, &|i| self.is_picked(i));
        let all = self.hold_all(s).into_iter().map(|held| Was { held, stand: Stand::of(&self.doc, s, held.id, self.habits.pixels), floats: floats(&self.doc, held.id), inner: self.in_group(held.id) }).collect();
        Some(Pull { grip, all, frame: self.frame(s)?, lines })
    }
    fn in_group(&self, id: Id) -> Vec<Inner> {
        let mut out = vec![];
        if kind_of(&self.doc, id) != "group" {
            return out;
        }
        for c in self.doc.layers(id).filter(|c| floats(&self.doc, *c)) {
            out.push(Inner { id: c, at: ["left", "top", "width", "height"].map(|n| px(&self.doc.look(c, n))) });
            out.extend(self.in_group(c))
        }
        out
    }

    /// Pulls the handle this far on the canvas. `keep` keeps the proportions, `both` the middle, and
    /// `free` lines up with nothing.
    pub(crate) fn pull(&mut self, p: &Pull, by: (f32, f32), keep: bool, both: bool, free: bool) {
        self.lined.clear();
        let mut by = by;
        // Turned sides line up with nothing upright; proportions and middles kept, a side does not go alone.
        if !free && !keep && !both && p.frame.m.is_same() {
            let Grip(gx, gy) = p.grip;
            let (dx, dy) = self.snap(&p.lines, &resized(p.frame.r, p.grip, by.0, by.1, false, false), [Some(gx), Some(gy)]);
            by = (by.0 + dx, by.1 + dy)
        }
        let hand = pt(p.frame.r.x + p.frame.r.w * f32::from(p.grip.0 + 1) / 2.0, p.frame.r.y + p.frame.r.h * f32::from(p.grip.1 + 1) / 2.0);
        let by = p.frame.tangent(hand).back().unwrap_or_default().bend(pt(by.0, by.1));
        let was = p.frame.r;
        let to = resized(was, p.grip, by.x as f32, by.y as f32, keep, both);
        let k = (to.w / was.w.max(0.01), to.h / was.h.max(0.01));
        let sized = (to.w != was.w, to.h != was.h);
        for w in &p.all {
            let r = w.held.frame.r;
            // Where its middle goes on the canvas, and its own size.
            let (center, size) = if let [_] = &p.all[..] {
                (w.held.frame.m.on(pt(to.center().0, to.center().1)), (to.w, to.h))
            } else {
                let c = w.held.frame.center();
                let m = w.held.frame.m;
                let grow = |x: f64, y: f64| ((x * f64::from(k.0)).hypot(y * f64::from(k.1)) / x.hypot(y).max(1e-9)) as f32;
                let at = pt(to.x + (c.x as f32 - was.x) * k.0, to.y + (c.y as f32 - was.y) * k.1);
                (at, (r.w * grow(m.a, m.b), r.h * grow(m.c, m.d)))
            };
            let c = w.held.up.back().unwrap_or_default().on(center) - w.held.drift();
            let size = (if sized.0 { self.whole(size.0).max(1.0) } else { r.w }, if sized.1 { self.whole(size.1).max(1.0) } else { r.h });
            let alone = p.all.len() == 1 && p.frame.m.is_same() && !both;
            // The side that is not pulled stays where it is, whatever rounding did to the size.
            let near = |mid: f64, size: f32, from: f32, long: f32, side: i8| match side {
                _ if size == long && p.frame.m.is_same() && p.all.len() == 1 => from,
                1 if alone => from,
                -1 if alone => from + long - size,
                _ => self.whole(mid as f32 - size / 2.0),
            };
            let to = Rect::new(near(c.x, size.0, r.x, r.w, p.grip.0), near(c.y, size.1, r.y, r.h, p.grip.1), size.0, size.1);
            self.give_size(w, &r, &to, sized);
            for i in &w.inner {
                let kk = [to.w / r.w.max(0.01), to.h / r.h.max(0.01)];
                let v: Vec<(&str, String)> = ["left", "top", "width", "height"].into_iter().zip(i.at).enumerate().filter_map(|(n, (name, v))| Some((name, px_text(v? * kk[n % 2])))).collect();
                restyle(&mut self.doc, i.id, &v)
            }
        }
    }
    fn give_size(&mut self, w: &Was, from: &Rect, to: &Rect, sized: (bool, bool)) {
        let id = w.held.id;
        // A column has one width, whichever of its cells is pulled.
        if matches!(self.doc.node(id).tag(), "td" | "th")
            && let Some((t, _)) = kalka_element::table_around(&self.doc, &[id]).filter(|(t, _)| t.cells.iter().any(|c| c.id == id))
        {
            let size = kalka_element::TableEdit::CellSize { cell: id, width: sized.0.then_some(to.w), height: sized.1.then_some(to.h) };
            return kalka_element::edit_table(&mut self.doc, t.id, size);
        }
        let axes = [(Axis::X, sized.0), (Axis::Y, sized.1)];
        if w.floats {
            if self.doc.is_artboard(id) {
                self.doc.set_place(id, to.x, to.y)
            } else {
                let by = |a: Axis| (a.from(to) - a.from(from), a.to(to) - a.to(from));
                restyle(&mut self.doc, id, &w.stand.moved([by(Axis::X), by(Axis::Y)]))
            }
        }
        for (a, _) in axes.into_iter().filter(|a| a.1) {
            // Held by both sides, it has no size of its own.
            if !w.floats || self.doc.is_artboard(id) || crate::pin_of(&self.doc, id, a) != crate::Pin::Both {
                self.fix_size(id, a, to)
            }
        }
        // Words on one line have to wrap in the width they are given.
        if sized.0 && self.doc.is_text_layer(id) && self.doc.text_path(id).is_none() && matches!(&*self.doc.look(id, "white-space"), "pre" | "nowrap") {
            restyle(&mut self.doc, id, &[("white-space", "pre-wrap")])
        }
        // A frame that kept a least height would not get smaller.
        if sized.1 && is_frame(&self.doc, id) && px(&self.doc.look(id, "min-height")).is_some_and(|m| m > to.h) {
            restyle(&mut self.doc, id, &[("min-height", "")])
        }
    }
    pub(crate) fn let_go(&mut self, s: &impl Sight, p: &Pull) {
        self.refit_around(s, p.all.iter().map(|w| w.held.id).collect::<Vec<_>>())
    }
}

/// A box whose handle was dragged. `keep` keeps its proportions, `both` its middle.
fn resized(r: Rect, g: Grip, dx: f32, dy: f32, keep: bool, both: bool) -> Rect {
    let twice = if both { 2.0 } else { 1.0 };
    let mut w = (r.w + dx * f32::from(g.0) * twice).max(1.0);
    let mut h = (r.h + dy * f32::from(g.1) * twice).max(1.0);
    if keep && r.w > 0.0 && r.h > 0.0 {
        let k = match g {
            Grip(0, _) => h / r.h,
            Grip(_, 0) => w / r.w,
            _ => (w / r.w).max(h / r.h),
        };
        (w, h) = (r.w * k, r.h * k)
    }
    let place = |from: f32, was: f32, now: f32, side: i8| match side {
        _ if both => from + (was - now) / 2.0,
        -1 => from + was - now,
        0 if was != now => from + (was - now) / 2.0,
        _ => from,
    };
    Rect::new(place(r.x, r.w, w, g.0), place(r.y, r.h, h, g.1), w, h)
}
