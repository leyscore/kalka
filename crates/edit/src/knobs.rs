// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is pulled on the canvas itself: the corners of a layer, the paddings and the gap of a frame that
//! lays out, the room between layers that stand even, and their order.
use crate::even::{Even, Stand};
use crate::flow::{Flow, flow_of, gaps_of, kind_of, padding_of};
use crate::gesture::Press;
use crate::place::Axis;
use crate::turn::Frame;
use crate::{Editor, Sight, Tool};
use kalka_doc::{Id, name};
use kalka_gfx::Rect;
use kalka_style::props::restyle;
use kalka_style::{Said, flow};
use kalka_vector::{Pt, pt};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Knob {
    /// The dot of a corner: top left, top right, bottom right, bottom left.
    Corner(usize),
    /// A side of a frame: top, right, bottom, left.
    Padding(usize),
    Gap,
    /// The room between layers that stand even.
    Room(Axis),
    /// The middle of one of them.
    Middle(Id),
    /// The button that has them stand even.
    Tidy,
}

/// A space of a frame that lays out.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Space {
    pub knob: Knob,
    /// Before the frame is turned.
    pub r: Rect,
    /// Its size is a width.
    pub across: bool,
}

/// A knob in hand, and what it is counted from.
#[derive(Clone, Debug)]
pub(crate) struct Tug {
    pub knob: Knob,
    from: Pt,
    id: Id,
    was: [f32; 4],
    even: Option<Even>,
}

/// How near the line of a space, how deep in a padding and how far from a gap the pointer takes it, on
/// screen.
const MARK_REACH: f32 = 8.0;
const PADDING_REACH: f32 = 20.0;
const GAP_REACH: f32 = 12.0;
/// How far in from a sharp corner its dot is, how long the sides have to be for dots, how near takes one.
const DOT_IN: f32 = 12.0;
const DOT_ROOM: f32 = 48.0;
const DOT_REACH: f64 = 6.0;
/// Layers in a frame, at most, whose gaps are shown.
const MOST: usize = 500;
/// The tidy button, out of the bottom right corner.
const TIDY_SIDE: f32 = 20.0;
const TIDY_FAR: f32 = 8.0;

impl Editor {
    /// The one layer whose values can be pulled.
    fn alone(&self, s: &impl Sight) -> Option<(Id, Frame)> {
        let id = self.one().filter(|i| self.tool == Tool::Move && self.points().is_none() && self.typing().is_none() && !self.is_locked(*i))?;
        Some((id, s.frame_of(&self.doc, id)?))
    }
    pub fn is_tugging(&self) -> Option<Knob> {
        self.tug().map(|t| t.knob)
    }

    // ---- corners

    fn corners_of(&self, id: Id, r: &Rect) -> [f32; 4] {
        flow::corners(Said::of(&self.doc), id).map(|c| c.min(r.w.min(r.h) / 2.0))
    }
    fn dot_depth(&self, radius: f32, r: &Rect) -> f32 {
        radius.max(DOT_IN / self.camera.zoom).min(r.w.min(r.h) / 2.0)
    }
    /// The dots that round the corners of the selected layer.
    pub fn corner_dots(&self, s: &impl Sight) -> Option<[Pt; 4]> {
        let (id, f) = self.alone(s)?;
        let d = &self.doc;
        let round = !d.is_text_layer(id) && d.attr(id, name::KALKA_SOLID).is_empty() && !d.is_artboard(id) && !matches!(d.node(id).tag_name(), name::SVG) && !matches!(kind_of(d, id), "ellipse" | "line" | "group" | "section" | "component-set");
        if !round || f.r.w.min(f.r.h) * self.camera.zoom < DOT_ROOM {
            return None;
        }
        let c = self.corners_of(id, &f.r);
        Some(std::array::from_fn(|i| {
            let deep = self.dot_depth(c[i], &f.r);
            f.on(pt(if matches!(i, 1 | 2) { f.r.right() - deep } else { f.r.x + deep }, if i > 1 { f.r.bottom() - deep } else { f.r.y + deep }))
        }))
    }

    // ---- spaces

    /// The paddings and the gaps of the selected frame, when it lays out in a row or a column.
    pub fn spaces(&self, s: &impl Sight) -> Option<(Frame, Vec<Space>)> {
        let (id, f) = self.alone(s)?;
        let row = match flow_of(&self.doc, id) {
            Flow::Row => true,
            Flow::Column => false,
            _ => return None,
        };
        let r = f.r;
        let [t, e, b, l] = padding_of(&self.doc, id);
        let sides = [Rect::new(r.x, r.y, r.w, t), Rect::new(r.right() - e, r.y, e, r.h), Rect::new(r.x, r.bottom() - b, r.w, b), Rect::new(r.x, r.y, l, r.h)];
        let mut out: Vec<Space> = sides.into_iter().enumerate().filter(|(_, r)| r.w > 0.0 && r.h > 0.0).map(|(i, r)| Space { knob: Knob::Padding(i), r, across: i % 2 == 1 }).collect();
        let a = if row { Axis::X } else { Axis::Y };
        // Looked at each time the pointer moves: a very long list only has its paddings.
        let few = self.doc.children(id).take(MOST + 1).count() <= MOST;
        let mut laid: Vec<Rect> = if few { self.seen_in(s, id) } else { vec![] }.into_iter().filter(|k| !crate::floats(&self.doc, k.0)).map(|k| k.1).collect();
        laid.sort_by(|x, y| a.from(x).total_cmp(&a.from(y)));
        for w in laid.windows(2) {
            let (from, long) = (a.to(&w[0]), a.from(&w[1]) - a.to(&w[0]));
            if long > 0.0 {
                let r = if row { Rect::new(from, r.y + t, long, r.h - t - b) } else { Rect::new(r.x + l, from, r.w - l - e, long) };
                out.push(Space { knob: Knob::Gap, r, across: row })
            }
        }
        Some((f, out))
    }
    /// What a knob says now.
    pub fn knob_value(&self, s: &impl Sight, k: Knob) -> Option<f32> {
        match k {
            Knob::Room(a) => self.even(s).map(|e| e.gaps[(a == Axis::Y) as usize]),
            Knob::Middle(_) | Knob::Tidy => None,
            _ => {
                let (id, f) = self.alone(s)?;
                Some(match k {
                    Knob::Corner(i) => self.corners_of(id, &f.r)[i.min(3)],
                    Knob::Padding(i) => padding_of(&self.doc, id)[i.min(3)],
                    _ if flow_of(&self.doc, id) == Flow::Row => gaps_of(&self.doc, id).0,
                    _ => gaps_of(&self.doc, id).1,
                })
            }
        }
    }
    /// Writes a padding or the gap of the selected frame.
    pub fn set_knob(&mut self, k: Knob, to: f32) {
        let Some(id) = self.one() else { return };
        let own = !self.doc.is_editing();
        if own {
            self.doc.begin(if k == Knob::Gap { "Change the gap" } else { "Change the padding" })
        }
        match k {
            Knob::Padding(i) => {
                let mut p = padding_of(&self.doc, id);
                p[i.min(3)] = to.max(0.0);
                flow::set_padding(&mut self.doc, id, p)
            }
            Knob::Gap => {
                let (x, y) = gaps_of(&self.doc, id);
                let to = to.max(0.0);
                let row = flow_of(&self.doc, id) == Flow::Row;
                // The other one only shows once lines wrap.
                let other = if flow::wraps(Said::of(&self.doc), id) { if row { y } else { x } } else { to };
                flow::set_gaps(&mut self.doc, id, if row { [to, other] } else { [other, to] });
                // Spread layers would not follow it.
                if flow::is_spread(Said::of(&self.doc), id) {
                    restyle(&mut self.doc, id, &[("justify-content", "flex-start")])
                }
            }
            _ => {}
        }
        if own {
            self.doc.commit()
        }
    }

    // ---- the button

    /// The button that tidies, on the view: only for layers that do not stand even.
    pub fn tidy_button(&self, s: &impl Sight) -> Option<Rect> {
        self.tidy_spot(s).filter(|_| matches!(self.stand(s), Stand::Uneven))
    }
    /// Where it goes.
    pub fn tidy_spot(&self, s: &impl Sight) -> Option<Rect> {
        let r = self.camera.rect_to_view(self.bounds(s)?);
        Some(Rect::new(r.right() + TIDY_FAR, r.bottom() + TIDY_FAR, TIDY_SIDE, TIDY_SIDE))
    }

    // ---- under the pointer

    /// The knob under a point of the view.
    pub fn knob_at(&self, s: &impl Sight, x: f32, y: f32) -> Option<Knob> {
        if self.picked().is_empty() || !self.has_grips() {
            return None;
        }
        let (cx, cy) = self.camera.to_canvas(x, y);
        let (at, zoom) = (pt(cx, cy), self.camera.zoom);
        if let Some(i) = self.corner_dots(s).and_then(|d| d.iter().position(|c| c.dist(at) * f64::from(zoom) <= DOT_REACH)) {
            return Some(Knob::Corner(i));
        }
        if self.grip_at(s, x, y).is_some() || self.turns_at(s, x, y) {
            return None;
        }
        if self.picked().len() > 1 {
            let e = match self.stand(s) {
                Stand::Even(e) => e,
                Stand::Uneven => return self.tidy_spot(s)?.holds(x, y).then_some(Knob::Tidy),
                Stand::Few => return None,
            };
            if let Some((id, _)) = e.middles().find(|m| m.1.dist(at) * f64::from(zoom) <= 8.0) {
                return Some(Knob::Middle(id));
            }
            let near = |(a, r): &(Axis, Rect)| {
                let (along, over) = if *a == Axis::X { (cx, cy) } else { (cy, cx) };
                (along - a.mid(r)).abs() <= (a.long(r) / 2.0).max(4.0 / zoom) && (over - a.other().mid(r)).abs() <= (a.other().long(r) / 2.0).min(10.0 / zoom)
            };
            return e.rooms().into_iter().find(near).map(|r| Knob::Room(r.0));
        }
        let (f, all) = self.spaces(s)?;
        let p = f.back(at)?;
        let (x, y) = (p.x as f32, p.y as f32);
        if !f.r.holds(x, y) {
            return None;
        }
        let reach = MARK_REACH / zoom;
        let on_mark = |r: &Rect| (x - r.center().0).abs() <= reach && (y - r.center().1).abs() <= reach;
        if let Some(k) = all.iter().find(|k| on_mark(&k.r)) {
            return Some(k.knob);
        }
        // A layer beside a gap is moved, not the gap.
        if s.hits(cx, cy, 0.0).first().is_some_and(|h| self.one().is_some_and(|i| *h != i && self.doc.is_inside(*h, i))) {
            return None;
        }
        let is_on = |k: &Space| match k.knob {
            Knob::Padding(i) => [y - f.r.y, f.r.right() - x, f.r.bottom() - y, x - f.r.x][i] <= (if k.across { k.r.w } else { k.r.h }).min(PADDING_REACH / zoom),
            _ if k.across => k.r.y <= y && y <= k.r.bottom() && (x - k.r.center().0).abs() <= k.r.w / 2.0 + GAP_REACH / zoom,
            _ => k.r.x <= x && x <= k.r.right() && (y - k.r.center().1).abs() <= k.r.h / 2.0 + GAP_REACH / zoom,
        };
        all.iter().rev().find(|k| is_on(k)).map(|k| k.knob)
    }

    // ---- pulling

    /// Takes the knob under a press.
    pub(crate) fn take_knob(&mut self, s: &impl Sight, p: &Press) -> Option<Tug> {
        let knob = self.knob_at(s, p.x, p.y)?;
        let id = *self.picked().first()?;
        let at = self.camera.to_canvas(p.x, p.y);
        let mut was = [0.0; 4];
        match knob {
            Knob::Corner(_) => was = self.corners_of(id, &s.frame_of(&self.doc, id)?.r),
            Knob::Padding(_) => was = padding_of(&self.doc, id),
            // Spread layers stand further apart than their gap says.
            Knob::Gap if flow::is_spread(Said::of(&self.doc), id) => {
                let (_, all) = self.spaces(s)?;
                was[0] = all.iter().find(|k| k.knob == knob).map_or(0.0, |k| if k.across { k.r.w } else { k.r.h })
            }
            Knob::Gap => was[0] = self.knob_value(s, knob)?,
            _ => {}
        }
        let even = matches!(knob, Knob::Room(_) | Knob::Middle(_)).then(|| self.even(s)).flatten();
        Some(Tug { knob, from: pt(at.0, at.1), id, was, even })
    }
    pub(crate) fn tug_to(&mut self, s: &impl Sight, t: &Tug, at: Pt, p: &Press) {
        if !self.doc.is_editing() {
            self.doc.begin(match t.knob {
                Knob::Corner(_) => "Change the corners",
                Knob::Padding(_) => "Change the padding",
                Knob::Middle(_) => "Change places",
                _ => "Change the gap",
            })
        }
        let Some(f) = s.frame_of(&self.doc, t.id) else { return };
        let by = f.m.back().unwrap_or_default().bend(at - t.from);
        let (dx, dy) = (by.x as f32, by.y as f32);
        match (t.knob, &t.even) {
            (Knob::Corner(i), _) => {
                // Along the diagonal, inwards.
                let deep = (if matches!(i, 1 | 2) { -dx } else { dx } + if i > 1 { -dy } else { dy }) / 2.0;
                let was = t.was[i];
                let start = self.dot_depth(was, &f.r);
                // Outwards it goes down to nothing right at the corner.
                let to = if deep >= 0.0 { was + deep } else { was * ((start + deep) / start).max(0.0) };
                let to = to.min(f.r.w.min(f.r.h) / 2.0).round();
                let mut all = [to; 4];
                if p.alt {
                    all = t.was;
                    all[i] = to
                }
                flow::set_corners(&mut self.doc, t.id, all)
            }
            (Knob::Padding(i), _) => {
                let mut all = t.was;
                all[i] = (t.was[i] + [dy, -dx, -dy, dx][i]).round().max(0.0);
                if p.alt {
                    all[(i + 2) % 4] = all[i]
                }
                flow::set_padding(&mut self.doc, t.id, all)
            }
            (Knob::Gap, _) => {
                let to = t.was[0] + if flow_of(&self.doc, t.id) == Flow::Row { dx } else { dy };
                self.set_knob(Knob::Gap, to.round())
            }
            (Knob::Room(a), Some(was)) => {
                let by = at - t.from;
                self.set_room(s, was, a, was.gaps[(a == Axis::Y) as usize] + if a == Axis::X { by.x } else { by.y } as f32)
            }
            (Knob::Middle(id), Some(was)) => self.change_places(s, was, id, at, Some(at - t.from)),
            _ => {}
        }
    }
    pub(crate) fn drop_tug(&mut self, s: &impl Sight, t: &Tug, at: Pt) {
        if !self.doc.is_editing() {
            // A click, as anywhere else on the layer.
            if let Knob::Middle(id) = t.knob {
                self.pick([id])
            }
            return;
        }
        if let (Knob::Middle(id), Some(was)) = (t.knob, &t.even) {
            self.change_places(s, was, id, at, None)
        }
        if t.even.is_some() {
            self.refit_around(s, self.picked().to_vec())
        }
        self.doc.commit()
    }
}
