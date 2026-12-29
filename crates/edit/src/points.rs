// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The points of a vector, edited by hand. They are told on the canvas; the document has the path in its
//! layer's own units, and gets it at every move of the pointer.
use crate::drawn::has_points;
use crate::gesture::{Gesture, Press};
use crate::place::Axis;
use crate::snap::Lines;
use crate::turn::Held;
use crate::{Editor, Side, Sight};
use kalka_doc::Id;
use kalka_gfx::Rect;
use kalka_vector::{Bounds, Knot, Mirror, Pt, Spot, Thread, cut_out, join_ends, link_picked, nearest, open_at, pt, threads, weave};

/// One of the two handles of a point.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub struct Arm {
    pub spot: Spot,
    pub out: bool,
}

/// The vector whose points are edited.
#[derive(Clone, Debug)]
pub struct Points {
    pub id: Id,
    pub threads: Vec<Thread>,
    pub picked: Vec<Spot>,
    pub arm: Option<Arm>,
    /// Where the layer was when they were read.
    pub(crate) held: Held,
    /// How they were when the gesture began.
    pub(crate) was: Vec<Thread>,
    /// The state of the document they are of.
    rev: u64,
}

/// What a command does to the points that are picked.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Mend {
    Delete,
    /// Takes them out, the path staying whole.
    Heal,
    Join,
    SmoothJoin,
    Open,
    Smooth,
}

/// How near the pointer has to be to a point, and to a handle or a line, in points of the screen.
pub(crate) const NEAR: f64 = 8.0;
const ARM_NEAR: f64 = 6.0;
/// How far a drag goes before it pulls a handle out.
pub(crate) const PULL: f64 = 2.0;

impl Points {
    pub fn knot(&self, s: Spot) -> &Knot {
        &self.threads[s.thread].knots[s.knot]
    }
    pub fn spots(&self) -> impl Iterator<Item = Spot> + '_ {
        self.threads.iter().enumerate().flat_map(|(thread, t)| (0..t.knots.len()).map(move |knot| Spot { thread, knot }))
    }
    pub(crate) fn knot_at(&self, at: Pt, near: f64) -> Option<Spot> {
        self.spots().map(|s| (s, self.knot(s).at.dist(at))).filter(|(_, far)| *far < near).min_by(|a, b| a.1.total_cmp(&b.1)).map(|s| s.0)
    }
    /// Whether a point shows its handles: one that is picked, or that has the handle in hand, and those
    /// beside it.
    pub fn shows(&self, s: Spot) -> bool {
        let t = &self.threads[s.thread];
        let n = t.knots.len();
        let on = |knot: usize| {
            let spot = Spot { thread: s.thread, knot };
            self.picked.contains(&spot) || self.arm.is_some_and(|a| a.spot == spot)
        };
        on(s.knot) || (t.closed || s.knot > 0) && on((s.knot + n - 1) % n) || (t.closed || s.knot + 1 < n) && on((s.knot + 1) % n)
    }
    /// The handles that are shown, and where they are.
    pub fn arms(&self) -> impl Iterator<Item = (Arm, Pt)> + '_ {
        let each = |s: Spot| {
            let k = *self.knot(s);
            [(false, k.into, k.has_into()), (true, k.out, k.has_out())].into_iter().filter(|a| a.2).map(move |(out, way, _)| (Arm { spot: s, out }, k.at + way))
        };
        self.spots().filter(|s| self.shows(*s)).flat_map(each)
    }
    fn arm_at(&self, at: Pt, near: f64) -> Option<Arm> {
        self.arms().find(|a| a.1.dist(at) < near).map(|a| a.0)
    }
    fn picked_bounds(&self) -> Option<Bounds> {
        Bounds::of(self.picked.iter().map(|s| self.knot(*s).at))
    }
}

impl Editor {
    /// So many points of the screen, on the canvas.
    pub(crate) fn reach(&self, points: f64) -> f64 {
        points / f64::from(self.camera.zoom)
    }
    pub fn points(&self) -> Option<&Points> {
        self.points.as_ref()
    }
    /// Whether the selection is a vector whose points can be edited.
    pub fn can_open_points(&self) -> bool {
        self.one().is_some_and(|i| has_points(&self.doc, i) && self.is_free(i))
    }
    pub fn open_points(&mut self, s: &impl Sight) {
        self.stop();
        self.points = None;
        if self.can_open_points() && let Some((held, path)) = self.one().and_then(|i| self.path_on_canvas(s, i)) {
            self.points = Some(Points { id: held.id, threads: threads(&path), picked: vec![], arm: None, held, was: vec![], rev: self.doc.rev() })
        }
    }
    pub fn leave_points(&mut self) {
        if self.points.is_some() {
            self.stop();
            self.points = None
        }
    }
    /// Reads the points again when something else changed the layer: undo, a panel, its parent. The canvas
    /// has to show the document as it is now.
    pub fn follow_points(&mut self, s: &impl Sight) {
        let Some(p) = &self.points else { return };
        if self.one() != Some(p.id) || !has_points(&self.doc, p.id) {
            self.stop();
            self.points = None;
            return;
        }
        if self.is_busy() || !s.is_settled() {
            return;
        }
        let Some(held) = self.hold(s, p.id) else { return };
        if p.rev == self.doc.rev() && p.held == held {
            return;
        }
        let Some((_, path)) = self.path_on_canvas(s, p.id) else { return };
        let (new, rev) = (threads(&path), self.doc.rev());
        let Some(p) = &mut self.points else { return };
        // What was written is rounded, and says less of how handles go together.
        let same = |a: Pt, b: Pt| a.dist(b) < 0.05;
        let alike = |a: &Thread, b: &Thread| a.closed == b.closed && a.knots.len() == b.knots.len() && a.knots.iter().zip(&b.knots).all(|(a, b)| same(a.at, b.at) && same(a.into, b.into) && same(a.out, b.out));
        if p.threads.len() != new.len() || !p.threads.iter().zip(&new).all(|(a, b)| alike(a, b)) {
            p.threads = new;
            p.picked.retain(|s| p.threads.get(s.thread).is_some_and(|t| s.knot < t.knots.len()));
            p.arm = None
        }
        (p.held, p.rev) = (held, rev)
    }
    /// The points as they were before the gesture.
    pub(crate) fn restore_points(&mut self) {
        let rev = self.doc.rev();
        if let Some(p) = &mut self.points {
            p.threads = std::mem::take(&mut p.was);
            p.rev = rev
        }
    }

    /// Gives the layer the path the points say, in the step that is open. One with nothing left to draw
    /// goes.
    pub(crate) fn write_points(&mut self, s: &impl Sight) {
        let Some(p) = &self.points else { return };
        let (held, path) = (p.held, weave(&p.threads));
        if path.loops.is_empty() {
            let parent = self.doc.parent(held.id);
            self.points = None;
            self.doc.remove(held.id);
            self.picked.clear();
            if let Some(parent) = parent {
                self.refit(s, parent)
            }
            return;
        }
        self.write_path(s, &held, &path);
        let rev = self.doc.rev();
        if let Some(p) = &mut self.points {
            p.rev = rev
        }
    }
    /// Writes them as a step of its own.
    fn points_step(&mut self, s: &impl Sight, label: &str) {
        self.step(label, |e| {
            let id = e.points.as_ref().map(|p| p.id);
            e.write_points(s);
            e.refit_around(s, id.filter(|i| e.doc.parent(*i).is_some()))
        });
        let rev = self.doc.rev();
        if let Some(p) = &mut self.points {
            p.rev = rev
        }
    }

    /// The lines a point can stop on, its path's own among them.
    fn lines_of_points(&self, s: &impl Sight) -> Lines {
        let Some(p) = &self.points else { return Lines::default() };
        let parent = self.doc.parent(p.id).unwrap_or(self.body());
        let mut lines = self.lines_in(s, parent, &|i| i == p.id);
        if self.habits.points {
            lines.add(p.spots().filter(|s| !p.picked.contains(s)).map(|s| p.knot(s).at))
        }
        lines
    }

    /// A press while points are edited: on a handle, on a point, on the path, or beside.
    pub(crate) fn press_points(&mut self, s: &impl Sight, at: Pt, m: &Press) {
        let (near, arm_near) = (self.reach(NEAR), self.reach(ARM_NEAR));
        let Some(p) = &mut self.points else { return };
        p.was = p.threads.clone();
        if let Some(arm) = p.arm_at(at, arm_near) {
            p.arm = Some(arm);
            if !m.shift {
                p.picked.clear()
            }
            return self.gesture = Gesture::Arm(arm);
        }
        p.arm = None;
        if let Some(spot) = p.knot_at(at, near) {
            if m.clicks == 2 {
                p.picked = vec![spot];
                p.threads[spot.thread].toggle_smooth(spot.knot);
                return self.points_step(s, "Smooth a point");
            }
            if m.cmd {
                p.picked = vec![spot];
                return self.gesture = Gesture::Bend { spot, from: at, out: None };
            }
            match p.picked.iter().position(|x| *x == spot) {
                Some(i) if m.shift => {
                    p.picked.remove(i);
                    return;
                }
                Some(_) => {}
                None if m.shift => p.picked.push(spot),
                None => p.picked = vec![spot],
            }
            let lines = self.lines_of_points(s);
            return self.gesture = Gesture::Knots { from: at, hold: spot, lines };
        }
        if m.clicks == 2 && self.add_point(s, at, arm_near) {
            return;
        }
        let Some(p) = &self.points else { return };
        self.gesture = Gesture::Catch { from: at, to: at, kept: if m.shift { p.picked.clone() } else { vec![] } }
    }
    /// Puts a point on the path where the pointer is.
    pub(crate) fn add_point(&mut self, s: &impl Sight, at: Pt, near: f64) -> bool {
        let Some(p) = &mut self.points else { return false };
        let Some((spot, along)) = nearest(&p.threads, at, near) else { return false };
        let knot = p.threads[spot.thread].split(spot.knot, along);
        p.picked = vec![Spot { knot, ..spot }];
        self.points_step(s, "Add a point");
        true
    }

    fn begin_points(&mut self) {
        if !self.doc.is_editing() {
            self.doc.begin("Edit the path")
        }
    }
    pub(crate) fn drag_knots(&mut self, s: &impl Sight, from: Pt, hold: Spot, lines: &Lines, at: Pt, m: &Press) {
        let Some(p) = &self.points else { return };
        let start = p.was[hold.thread].knots[hold.knot].at;
        let mut by = at - from;
        if m.shift {
            if by.x.abs() < by.y.abs() { by.x = 0.0 } else { by.y = 0.0 }
        }
        let to = start + by;
        let to = if m.cmd { to } else { self.snap_point(lines, to) };
        let by = pt(if m.shift && by.x == 0.0 { 0.0 } else { to.x - start.x }, if m.shift && by.y == 0.0 { 0.0 } else { to.y - start.y });
        self.begin_points();
        if let Some(p) = &mut self.points {
            for s in &p.picked {
                p.threads[s.thread].knots[s.knot].at = p.was[s.thread].knots[s.knot].at + by
            }
        }
        self.write_points(s)
    }
    /// Alt lets go of the handle across, Shift keeps the direction, Cmd lines the two up.
    pub(crate) fn drag_arm(&mut self, s: &impl Sight, arm: Arm, at: Pt, m: &Press) {
        self.begin_points();
        if let Some(p) = &mut self.points {
            let mut k = p.was[arm.spot.thread].knots[arm.spot.knot];
            let (had, across) = if arm.out { (k.out, k.into) } else { (k.into, k.out) };
            let along = |way: Pt, to: Pt| way * to.dot(way).max(0.0);
            let mut to = at - k.at;
            if m.shift {
                to = along(had.unit(), to)
            }
            if m.cmd && across.len() > 1e-6 {
                to = along(-across.unit(), to);
                k.mirror = Mirror::Angle
            }
            if m.alt {
                k.mirror = Mirror::Free
            }
            k.pull(arm.out, to);
            p.threads[arm.spot.thread].knots[arm.spot.knot] = k
        }
        self.write_points(s)
    }
    /// Pulls handles out of a point: the one towards the pointer, and its mirror but for Alt. Answers which
    /// of the two follows the pointer.
    pub(crate) fn drag_bend(&mut self, s: &impl Sight, spot: Spot, from: Pt, out: Option<bool>, at: Pt, m: &Press) -> Option<bool> {
        let to = at - from;
        if out.is_none() && to.len() < self.reach(PULL) {
            return None;
        }
        let p = self.points.as_mut()?;
        let t = &p.was[spot.thread];
        let (n, mut k) = (t.knots.len(), t.knots[spot.knot]);
        let (has_next, has_last) = (t.closed || spot.knot + 1 < n, t.closed || spot.knot > 0);
        let side = out.unwrap_or_else(|| {
            let way = |has: bool, arm: Pt, there: bool, beside: usize| if has { arm } else if there { t.knots[beside % n].at - k.at } else { -to };
            let (next, last) = (way(k.has_out(), k.out, has_next, spot.knot + 1), way(k.has_into(), k.into, has_last, spot.knot + n - 1));
            next.unit().dot(to) >= last.unit().dot(to)
        });
        k.mirror = if m.alt { Mirror::Free } else { Mirror::Both };
        k.pull(side, to);
        if !has_next {
            k.out = Pt::default()
        }
        if !has_last {
            k.into = Pt::default()
        }
        p.threads[spot.thread].knots[spot.knot] = k;
        self.begin_points();
        self.write_points(s);
        Some(side)
    }
    /// A loose end left on another becomes one point with it.
    pub(crate) fn drop_knots(&mut self, s: &impl Sight) {
        let near = self.reach(NEAR);
        if !self.doc.is_editing() {
            return;
        }
        if let Some(p) = &mut self.points && let [from] = p.picked[..] && p.threads[from.thread].is_end(from.knot) {
            let at = p.knot(from).at;
            let other = p.spots().find(|s| *s != from && p.threads[s.thread].is_end(s.knot) && p.knot(*s).at.dist(at) < near);
            if let Some(to) = other {
                p.picked = vec![join_ends(&mut p.threads, from, to)];
                self.write_points(s)
            }
        }
        self.close_points_step(s)
    }
    pub(crate) fn close_points_step(&mut self, s: &impl Sight) {
        self.refit_around(s, self.points.as_ref().map(|p| p.id));
        self.doc.commit();
        let rev = self.doc.rev();
        if let Some(p) = &mut self.points {
            p.rev = rev
        }
    }
    pub(crate) fn catch_points(&mut self, from: Pt, to: Pt, kept: &[Spot]) {
        if let Some(p) = &mut self.points {
            let r = Rect::between((from.x as f32, from.y as f32), (to.x as f32, to.y as f32));
            let mut all = kept.to_vec();
            all.extend(p.spots().filter(|s| r.holds(p.knot(*s).at.x as f32, p.knot(*s).at.y as f32) && !kept.contains(s)));
            p.picked = all
        }
    }

    pub fn can_mend(&self, how: Mend) -> bool {
        self.points.as_ref().is_some_and(|p| match how {
            Mend::Delete => true,
            Mend::Join | Mend::SmoothJoin => p.picked.iter().filter(|s| p.threads[s.thread].is_end(s.knot)).count() > 1,
            _ => !p.picked.is_empty(),
        })
    }
    pub fn mend(&mut self, s: &impl Sight, how: Mend) {
        self.stop();
        let Some(p) = self.points.as_mut().filter(|p| !p.picked.is_empty() || how == Mend::Delete && p.arm.is_some()) else { return };
        let picked = p.picked.clone();
        let label = match how {
            Mend::Delete => {
                match p.arm.take().filter(|_| picked.is_empty()) {
                    Some(a) => {
                        let k = &mut p.threads[a.spot.thread].knots[a.spot.knot];
                        *(if a.out { &mut k.out } else { &mut k.into }) = Pt::default();
                        k.mirror = Mirror::Free
                    }
                    None => cut_out(&mut p.threads, &picked),
                }
                p.picked.clear();
                "Delete points"
            }
            Mend::Heal => {
                // From the last, so that the ones before keep their places.
                let mut all = picked;
                all.sort();
                for s in all.into_iter().rev() {
                    p.threads[s.thread].heal(s.knot)
                }
                p.threads.retain(|t| t.knots.len() > 1);
                p.picked.clear();
                "Delete and heal"
            }
            Mend::Join | Mend::SmoothJoin => {
                let now = link_picked(&mut p.threads, &picked, how == Mend::SmoothJoin);
                if now.is_empty() {
                    return;
                }
                p.picked = now;
                "Join points"
            }
            Mend::Open => {
                open_at(&mut p.threads, picked[0]);
                p.picked.clear();
                "Open the path"
            }
            Mend::Smooth => {
                for s in picked {
                    p.threads[s.thread].toggle_smooth(s.knot)
                }
                "Smooth points"
            }
        };
        self.points_step(s, label)
    }
    /// Lines the picked points up; `false` when no points are picked.
    pub(crate) fn align_points(&mut self, s: &impl Sight, a: Axis, side: Side) -> bool {
        let Some(p) = self.points.as_mut() else { return false };
        let Some(b) = p.picked_bounds() else { return false };
        let mid = b.min.mix(b.max, 0.5);
        let to = match side {
            Side::Start => b.min,
            Side::Middle => mid,
            Side::End => b.max,
        };
        for s in &p.picked {
            let at = &mut p.threads[s.thread].knots[s.knot].at;
            if a == Axis::X { at.x = to.x } else { at.y = to.y }
        }
        self.points_step(s, "Align points");
        true
    }
    pub(crate) fn nudge_points(&mut self, s: &impl Sight, dx: f32, dy: f32) -> bool {
        let Some(p) = self.points.as_mut().filter(|p| !p.picked.is_empty()) else { return self.points.is_some() };
        for s in &p.picked {
            let at = &mut p.threads[s.thread].knots[s.knot].at;
            *at = *at + pt(dx, dy)
        }
        self.points_step(s, "Move points");
        true
    }
    pub(crate) fn pick_all_points(&mut self) -> bool {
        let Some(p) = &mut self.points else { return false };
        p.picked = p.spots().collect();
        true
    }
}
