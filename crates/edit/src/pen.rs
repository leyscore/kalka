// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pen and the pencil. Nothing is in the document until the path ends.
use crate::gesture::{Gesture, Press, slanted};
use crate::points::{NEAR, PULL};
use crate::snap::Lines;
use crate::turn::Held;
use crate::{Editor, Sight, Tool};
use kalka_doc::{Id, NONE};
use kalka_vector::{Knot, Loop, Mirror, Path, Pt, Seg, Thread, fit, weave};

/// The path the pen draws.
#[derive(Clone, Debug, Default)]
pub struct Trace {
    pub knots: Vec<Knot>,
    /// The pointer is on the first point: a press closes the path.
    pub closing: bool,
    /// Where the next point would be.
    pub next: Option<Pt>,
    /// The frame it goes in; none for the canvas.
    into: Option<Id>,
    /// The vector it goes on, and its other paths.
    of: Option<(Held, Vec<Thread>)>,
    lines: Lines,
}

/// How far a smoothed pencil line may stray from the hand's, in points of the screen.
const STRAY: f64 = 1.5;
/// What the pen and the pencil draw with.
const LINE: [(&str, &str); 3] = [("fill", "none"), ("stroke", "#000000"), ("stroke-width", "2")];

impl Editor {
    pub fn trace(&self) -> Option<&Trace> {
        self.trace.as_ref()
    }
    /// The line the pencil draws.
    pub fn sketch(&self) -> &[Pt] {
        if let Gesture::Sketch(line) = &self.gesture { line } else { &[] }
    }

    /// Where the pen puts a point: in line with the last one with Shift, else on what is near.
    fn pen_at(&mut self, t: &Trace, at: Pt, m: &Press) -> Pt {
        match t.knots.last() {
            Some(k) if m.shift => slanted((k.at.x as f32, k.at.y as f32), (at.x as f32, at.y as f32), true).1,
            _ if m.cmd => at,
            _ => self.snap_point(&t.lines, at),
        }
    }
    fn closes(&self, t: &Trace, at: Pt) -> bool {
        t.knots.len() > 2 && t.knots[0].at.dist(at) < self.reach(NEAR)
    }

    pub(crate) fn press_pen(&mut self, s: &impl Sight, at: Pt, m: &Press) {
        let mut t = match self.trace.take() {
            Some(t) => t,
            None => match self.begin_trace(s, at, m) {
                Some(t) => t,
                None => return,
            },
        };
        t.next = None;
        t.closing = self.closes(&t, at);
        let from = if t.closing {
            t.knots[0].at
        } else {
            let to = self.pen_at(&t, at, m);
            t.knots.push(Knot::sharp(to));
            to
        };
        self.gesture = Gesture::Bow { from, closing: t.closing };
        self.trace = Some(t)
    }
    /// The path a first press starts. On a vector whose points are edited it goes on from a loose end, adds
    /// a point where the path is, takes one out with Alt, or draws another path of the same vector.
    fn begin_trace(&mut self, s: &impl Sight, at: Pt, m: &Press) -> Option<Trace> {
        let into = self.frame_under(s, (at.x as f32, at.y as f32));
        let mut lines = self.lines_in(s, into.unwrap_or(self.body()), &|_| false);
        let near = self.reach(NEAR);
        let mut of = None;
        if let Some(p) = &mut self.points {
            if let Some(on) = p.knot_at(at, near) {
                p.picked = vec![on];
                if m.alt {
                    self.mend(s, crate::Mend::Heal);
                    return None;
                }
                if !p.threads[on.thread].is_end(on.knot) {
                    return None;
                }
                let mut others = p.threads.clone();
                let t = others.remove(on.thread);
                let knots = if on.knot == 0 { t.back().knots } else { t.knots };
                self.trace = Some(Trace { knots, into, of: Some((p.held, others)), lines, ..Trace::default() });
                return None;
            }
            if self.add_point(s, at, near) {
                return None;
            }
            let p = self.points.as_ref()?;
            if self.habits.points {
                lines.add(p.spots().map(|s| p.knot(s).at))
            }
            of = Some((p.held, p.threads.clone()))
        }
        Some(Trace { into, of, lines, ..Trace::default() })
    }
    /// A drag before the press ends bends the point: the handle ahead follows the pointer, the one behind
    /// mirrors it but for Alt.
    pub(crate) fn pull_pen(&mut self, from: Pt, closing: bool, at: Pt, m: &Press) {
        let far = at.dist(from) > self.reach(PULL);
        let Some(t) = self.trace.as_mut().filter(|_| far) else { return };
        let to = at - from;
        if closing {
            t.knots[0].into = -to;
            t.knots[0].mirror = Mirror::Free
        } else if let Some(k) = t.knots.last_mut() {
            k.out = to;
            k.mirror = if m.alt { Mirror::Free } else { Mirror::Both };
            if !m.alt {
                k.into = -to
            }
        }
    }
    /// The pointer moves between two presses.
    pub(crate) fn point_pen(&mut self, at: Pt, m: &Press) {
        self.lined.clear();
        let Some(mut t) = self.trace.take() else { return };
        t.closing = self.closes(&t, at);
        t.next = Some(if t.closing { t.knots[0].at } else { self.pen_at(&t, at, m) });
        self.trace = Some(t)
    }
    /// Takes the last point back; the path goes with its first.
    pub(crate) fn step_back_pen(&mut self) -> bool {
        self.gesture = Gesture::None;
        let Some(t) = &mut self.trace else { return false };
        t.knots.pop();
        if t.knots.is_empty() {
            self.trace = None
        }
        true
    }

    /// Ends the pen's path and makes it a layer, or a part of the vector it goes on. One point alone leaves
    /// nothing.
    pub fn end_pen(&mut self, s: &impl Sight, closed: bool) {
        let Some(t) = self.trace.take() else { return };
        self.gesture = Gesture::None;
        self.lined.clear();
        if !self.habits.keep_tool || t.knots.len() < 2 {
            self.tool = Tool::Move
        }
        if t.knots.len() < 2 {
            return;
        }
        let new = Thread { knots: t.knots, closed };
        if let Some((held, mut all)) = t.of {
            if self.points.as_ref().is_none_or(|p| p.id != held.id) {
                return;
            }
            all.push(new);
            self.step("Draw a path", |e| {
                if let Some(p) = &mut e.points {
                    p.threads = all;
                    p.picked.clear()
                }
                e.write_points(s);
                e.refit_around(s, [held.id])
            });
            return;
        }
        self.add_drawn(s, t.into, &weave(&[new]), &LINE)
    }
    fn add_drawn(&mut self, s: &impl Sight, into: Option<Id>, p: &Path, look: &[(&str, &str)]) {
        let parent = into.filter(|i| self.doc.artboard_of(*i).is_some()).unwrap_or(self.body());
        self.doc.commit();
        self.step("Draw a path", |e| {
            let called = e.next_name("Vector");
            if let Some(id) = e.new_path(s, parent, NONE, p, &called, look) {
                e.pick([id])
            }
        })
    }

    pub(crate) fn sketch_to(&mut self, at: Pt) {
        let near = self.reach(0.7);
        if let Gesture::Sketch(line) = &mut self.gesture && line.last().is_none_or(|l| l.dist(at) > near) {
            line.push(at)
        }
    }
    /// The hand's line made smooth, as a layer. One that comes back to where it began is closed.
    pub(crate) fn end_sketch(&mut self, s: &impl Sight, mut line: Vec<Pt>) {
        if !self.habits.keep_tool {
            self.tool = Tool::Move
        }
        let near = self.reach(NEAR);
        let closed = line.len() > 4 && line[0].dist(line[line.len() - 1]) < near && line.iter().any(|p| p.dist(line[0]) > near * 3.0);
        let first = line[0];
        if closed && let Some(last) = line.last_mut() {
            *last = first
        }
        let segs: Vec<Seg> = fit(&line, self.reach(STRAY));
        if segs.is_empty() {
            return;
        }
        let into = self.frame_under(s, (line[0].x as f32, line[0].y as f32));
        let look = [LINE[0], LINE[1], LINE[2], ("stroke-linecap", "round"), ("stroke-linejoin", "round")];
        self.add_drawn(s, into, &Path { loops: vec![Loop { segs, closed }] }, &look)
    }
}
