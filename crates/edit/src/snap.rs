// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is dragged stops where it lines up with what is beside it.
use crate::place::Axis;
use crate::{Editor, Sight, grids_of};
use kalka_doc::Id;
use kalka_gfx::Rect;
use kalka_vector::{Pt, pt};

/// How near it has to be, in points.
const REACH: f32 = 5.0;

/// The lines a layer can stop on: the sides and the middles of what is around it. Found once, when a
/// drag begins or goes in another frame.
#[derive(Clone, Debug, Default)]
pub(crate) struct Lines {
    boxes: Vec<Rect>,
    /// Across then down, each with its box, in order.
    at: [Vec<(f32, u32)>; 2],
}

/// A line that shows what something stopped on, on the canvas.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Lined {
    pub from: (f32, f32),
    pub to: (f32, f32),
}

impl Lines {
    /// `more` are lines of one axis alone, each with the box it goes across.
    fn new(mut boxes: Vec<Rect>, more: &[(Axis, f32, Rect)]) -> Lines {
        let mut at = Axis::BOTH.map(|a| {
            boxes.iter().enumerate().flat_map(|(i, r)| [a.from(r), a.mid(r), a.to(r)].map(|v| (v, i as u32))).collect::<Vec<_>>()
        });
        for (a, v, across) in more {
            at[*a as usize].push((*v, boxes.len() as u32));
            boxes.push(*across)
        }
        at.iter_mut().for_each(|v| v.sort_by(|x, y| x.0.total_cmp(&y.0)));
        Lines { boxes, at }
    }
    /// Points alone, which are lines both ways.
    pub(crate) fn add(&mut self, points: impl IntoIterator<Item = Pt>) {
        for p in points {
            for (a, v) in [(Axis::X, p.x), (Axis::Y, p.y)] {
                self.at[a as usize].push((v as f32, self.boxes.len() as u32))
            }
            self.boxes.push(Rect::new(p.x as f32, p.y as f32, 0.0, 0.0))
        }
        self.at.iter_mut().for_each(|v| v.sort_by(|x, y| x.0.total_cmp(&y.0)))
    }
    /// How far to the nearest line from one of these places.
    fn nearest(&self, a: Axis, from: &[f32], reach: f32) -> Option<f32> {
        let lines = &self.at[a as usize];
        let mut best: Option<f32> = None;
        for v in from {
            let i = lines.partition_point(|l| l.0 < *v);
            for l in [i.checked_sub(1).map(|i| lines[i]), lines.get(i).copied()].into_iter().flatten() {
                let by = l.0 - v;
                if by.abs() <= reach && best.is_none_or(|b| by.abs() < b.abs()) {
                    best = Some(by)
                }
            }
        }
        best
    }
    /// The lines a box is on now, each as long as all that is on it.
    fn shown(&self, a: Axis, r: &Rect, from: &[f32], out: &mut Vec<Lined>) {
        let across = a.other();
        for v in from {
            let lines = &self.at[a as usize];
            let first = lines.partition_point(|l| l.0 < v - 0.02);
            let on = lines[first..].iter().take_while(|l| l.0 <= v + 0.02).map(|l| &self.boxes[l.1 as usize]);
            let Some((start, end)) = on.map(|b| (across.from(b), across.to(b))).reduce(|a, b| (a.0.min(b.0), a.1.max(b.1))) else { continue };
            let (start, end) = (start.min(across.from(r)), end.max(across.to(r)));
            let p = |along: f32| if a == Axis::X { (*v, along) } else { (along, *v) };
            out.push(Lined { from: p(start), to: p(end) })
        }
    }
}

/// The places of a box that can stop, on an axis: those of the sides that move.
fn places(r: &Rect, a: Axis, side: Option<i8>) -> Vec<f32> {
    match side {
        None => vec![a.from(r), a.mid(r), a.to(r)],
        Some(-1) => vec![a.from(r)],
        Some(1) => vec![a.to(r)],
        Some(_) => vec![],
    }
}

impl Editor {
    /// The lines of what is in a frame, or of the artboards. `skip` are the layers that move.
    pub(crate) fn lines_in(&self, s: &impl Sight, parent: Id, skip: &dyn Fn(Id) -> bool) -> Lines {
        let d = &self.doc;
        let view = Rect::new(self.camera.x, self.camera.y, self.view.0 / self.camera.zoom, self.view.1 / self.camera.zoom);
        let mut boxes: Vec<Rect> = match d.artboard_of(parent) {
            _ if !self.habits.objects => vec![],
            None => s.boards().into_iter().filter(|b| !skip(b.0)).map(|b| b.1).collect(),
            Some(b) => s.layers_of(b).into_iter().filter(|l| l.0 == parent || d.parent(l.0) == Some(parent) && !skip(l.0)).map(|l| l.1).collect(),
        };
        // An artboard is not always among its own layers.
        if self.habits.objects && d.is_artboard(parent) && let Some(r) = s.rect_of(d, parent) {
            boxes.push(r)
        }
        // Nobody lines up on what they do not see.
        boxes.retain(|r| r.touches(&view));
        let more = self.marks_in(s, parent, &view);
        Lines::new(boxes, &more)
    }
    /// The guides of the page and of the frames around, and the layout grids of the frame.
    fn marks_in(&self, s: &impl Sight, parent: Id, view: &Rect) -> Vec<(Axis, f32, Rect)> {
        let (d, mut out) = (&self.doc, vec![]);
        if self.habits.guides {
            for g in self.guides().filter(|g| g.owner == self.body() || d.up(parent).any(|u| u == g.owner)) {
                if let Some((r, at)) = self.spot(s, &g) {
                    out.push((if g.upright { Axis::X } else { Axis::Y }, at, r.unwrap_or(*view)))
                }
            }
        }
        if self.habits.grids && d.is_layer(parent) && let Some(r) = s.rect_of(d, parent) {
            for g in grids_of(d, parent, r.w, r.h) {
                let bands = Axis::BOTH[!g.upright as usize];
                out.extend(g.bands.iter().flat_map(|b| [b.0, b.1]).map(|v| (bands, bands.from(&r) + v, r)));
                for a in Axis::BOTH {
                    if let Some(every) = g.every {
                        // More are a solid block.
                        let n = (a.long(&r) / every).clamp(0.0, 4000.0) as usize;
                        out.extend((0..=n).map(|i| (a, a.from(&r) + i as f32 * every, r)))
                    }
                }
            }
        }
        out
    }
    /// How far to move a box so that it lines up. `sides` are those that move, both for a layer that is
    /// carried. What it lines up with is shown until the next one.
    pub(crate) fn snap(&mut self, lines: &Lines, r: &Rect, sides: [Option<i8>; 2]) -> (f32, f32) {
        let reach = REACH / self.camera.zoom;
        let by = Axis::BOTH.map(|a| lines.nearest(a, &places(r, a, sides[a as usize]), reach));
        let (dx, dy) = (by[0].unwrap_or(0.0), by[1].unwrap_or(0.0));
        let to = |from: f32, long: f32, by: f32, side: Option<i8>| match side {
            None => (from + by, long),
            Some(-1) => (from + by, long - by),
            _ => (from, long + by),
        };
        let ((x, w), (y, h)) = (to(r.x, r.w, dx, sides[0]), to(r.y, r.h, dy, sides[1]));
        let now = Rect::new(x, y, w, h);
        let mut out = vec![];
        for a in Axis::BOTH {
            if by[a as usize].is_some() {
                let mut on = places(&now, a, sides[a as usize]);
                // Two boxes of a size line up three times: their sides say it all.
                if on.len() == 3 && on[0] != on[2] {
                    let mut v = vec![];
                    lines.shown(a, &now, &[on[0], on[2]], &mut v);
                    if !v.is_empty() {
                        out.extend(v);
                        continue;
                    }
                    on = vec![on[1]]
                }
                lines.shown(a, &now, &on, &mut out)
            }
        }
        self.lined = out;
        (dx, dy)
    }
    /// Where a point stops: on a line that is near, else on a whole pixel.
    pub(crate) fn snap_point(&mut self, lines: &Lines, p: Pt) -> Pt {
        let (dx, dy) = self.snap(lines, &Rect::new(p.x as f32, p.y as f32, 0.0, 0.0), [None, None]);
        let on = |across: bool| self.lined.iter().any(|l| if across { l.from.0 == l.to.0 } else { l.from.1 == l.to.1 });
        let to = |v: f64, by: f32, across: bool| if on(across) { v + f64::from(by) } else if self.habits.pixels { v.round() } else { v };
        pt(to(p.x, dx, true), to(p.y, dy, false))
    }
    /// What the gesture lined up with.
    pub fn lined_up(&self) -> &[Lined] {
        &self.lined
    }
}
