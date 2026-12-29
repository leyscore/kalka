// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A path as a hand edits it: points, each with a handle on either side.
use crate::{Loop, Path, Pt, Seg};

/// How the two handles of a point answer each other.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub enum Mirror {
    #[default]
    Free,
    Angle,
    Both,
}

/// A point, and its handles as seen from it. A handle of no length is none.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Knot {
    pub at: Pt,
    pub into: Pt,
    pub out: Pt,
    pub mirror: Mirror,
}
/// Points in a row, and round again when it is closed.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Thread {
    pub knots: Vec<Knot>,
    pub closed: bool,
}
/// Where a point is among threads.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, PartialOrd, Ord)]
pub struct Spot {
    pub thread: usize,
    pub knot: usize,
}

const NONE: Pt = Pt { x: 0.0, y: 0.0 };
fn is_there(p: Pt) -> bool {
    p.len() > 1e-6
}

impl Knot {
    pub fn sharp(at: Pt) -> Knot {
        Knot { at, ..Knot::default() }
    }
    pub fn has_into(&self) -> bool {
        is_there(self.into)
    }
    pub fn has_out(&self) -> bool {
        is_there(self.out)
    }
    /// Tells how its handles go together from how they lie.
    fn matched(self) -> Knot {
        if !self.has_into() || !self.has_out() || self.into.unit().dot(self.out.unit()) > -0.9999 {
            return self;
        }
        Knot { mirror: if (self.into.len() - self.out.len()).abs() < 0.02 { Mirror::Both } else { Mirror::Angle }, ..self }
    }
    fn back(self) -> Knot {
        Knot { into: self.out, out: self.into, ..self }
    }
    /// It no longer has two handles of one length.
    fn loosen(&mut self) {
        if self.mirror == Mirror::Both {
            self.mirror = Mirror::Angle
        }
    }
    /// Sets a handle, and the one across as the point has it.
    pub fn pull(&mut self, out: bool, to: Pt) {
        let (this, across) = if out { (&mut self.out, &mut self.into) } else { (&mut self.into, &mut self.out) };
        *this = to;
        match self.mirror {
            Mirror::Free => {}
            Mirror::Both => *across = -to,
            Mirror::Angle if is_there(to) => *across = to.unit() * -across.len(),
            Mirror::Angle => {}
        }
    }
}

/// The points of a path.
pub fn threads(p: &Path) -> Vec<Thread> {
    let one = |l: &Loop| {
        let last = l.segs.last()?;
        let mut before = Some(last).filter(|_| l.closed);
        let mut knots = vec![];
        for s in &l.segs {
            let into = before.filter(|b| !b.line).map_or(NONE, |b| b.c - b.d);
            knots.push(Knot { at: s.a, into, out: if s.line { NONE } else { s.b - s.a }, mirror: Mirror::Free }.matched());
            before = Some(s)
        }
        if !l.closed {
            knots.push(Knot { into: if last.line { NONE } else { last.c - last.d }, ..Knot::sharp(last.d) })
        }
        Some(Thread { knots, closed: l.closed })
    };
    p.loops.iter().filter_map(one).collect()
}
/// The path through points. A point alone draws nothing.
pub fn weave(all: &[Thread]) -> Path {
    Path { loops: all.iter().filter(|t| t.knots.len() > 1).map(|t| Loop { segs: (0..t.segs()).map(|i| t.seg(i)).collect(), closed: t.closed }).collect() }
}

impl Thread {
    /// The segment that leaves a point.
    pub fn seg(&self, i: usize) -> Seg {
        let (a, b) = (&self.knots[i], &self.knots[(i + 1) % self.knots.len()]);
        if a.has_out() || b.has_into() { Seg::curve(a.at, a.at + a.out, b.at + b.into, b.at) } else { Seg::line(a.at, b.at) }
    }
    pub fn segs(&self) -> usize {
        match self.knots.len() {
            0 | 1 => 0,
            n if self.closed => n,
            n => n - 1,
        }
    }
    /// Whether a point is a loose end.
    pub fn is_end(&self, i: usize) -> bool {
        !self.closed && (i == 0 || i + 1 == self.knots.len())
    }
    pub fn back(&self) -> Thread {
        Thread { knots: self.knots.iter().rev().map(|k| k.back()).collect(), closed: self.closed }
    }
    /// Puts a point on a segment; the path stays as it is. Answers which point it is.
    pub fn split(&mut self, i: usize, along: f64) -> usize {
        let s = self.seg(i);
        let next = (i + 1) % self.knots.len();
        let new = if s.line {
            Knot::sharp(s.at(along))
        } else {
            let (a, b) = s.halves(along);
            self.knots[i].out = a.b - a.a;
            self.knots[next].into = b.c - b.d;
            self.knots[i].loosen();
            self.knots[next].loosen();
            Knot { at: a.d, into: a.c - a.d, out: b.b - b.a, mirror: Mirror::Free }.matched()
        };
        self.knots.insert(i + 1, new);
        i + 1
    }
    /// Takes a point out; one curve as near as can be to the two that met there takes their place.
    pub fn heal(&mut self, i: usize) {
        let n = self.knots.len();
        if n > 2 && !self.is_end(i) {
            let (a, b) = ((i + n - 1) % n, (i + 1) % n);
            let (out, into) = if self.seg(a).line && self.seg(i).line { (NONE, NONE) } else { arms_through(&self.knots[a], self.knots[i].at, &self.knots[b]) };
            self.knots[a].out = out;
            self.knots[b].into = into;
            self.knots[a].loosen();
            self.knots[b].loosen()
        }
        self.knots.remove(i);
        self.closed &= self.knots.len() > 1
    }
    /// A sharp point grows handles along the line between its neighbours; one with handles loses them.
    pub fn toggle_smooth(&mut self, i: usize) {
        let (n, k) = (self.knots.len(), self.knots[i]);
        let mut new = Knot::sharp(k.at);
        if k.has_into() || k.has_out() || n < 2 {
        } else if self.is_end(i) {
            if i == 0 { new.out = (self.knots[1].at - k.at) * (1.0 / 3.0) } else { new.into = (self.knots[i - 1].at - k.at) * (1.0 / 3.0) }
        } else {
            let (a, b) = (self.knots[(i + n - 1) % n].at - k.at, self.knots[(i + 1) % n].at - k.at);
            let mut along = (b - a).unit();
            if !is_there(along) {
                along = a.side().unit()
            }
            let reach = (a.len() + b.len()) / 6.0;
            new = Knot { at: k.at, into: along * -reach, out: along * reach, mirror: Mirror::Both }
        }
        self.knots[i] = new
    }
    /// Gives a loose end a handle that goes on where the path was going, or towards a point when it is
    /// alone, and has the one it had line up with it.
    fn go_on(&mut self, i: usize, toward: Pt, reach: f64) {
        let n = self.knots.len();
        let last = i + 1 == n;
        let way = match n {
            0 | 1 => (toward - self.knots[i].at).unit(),
            _ if last => self.seg(n - 2).heading(1.0),
            _ => -self.seg(0).heading(0.0),
        };
        let k = &mut self.knots[i];
        let had = if last { k.into } else { k.out };
        let across = way * -(if is_there(had) { had.len() } else { reach });
        if last {
            k.out = way * reach;
            if n > 1 {
                k.into = across
            }
        } else {
            k.into = way * reach;
            k.out = across
        }
        k.mirror = Mirror::Angle
    }
}

/// The handles of a curve between two points that passes by a third, pointing where theirs do.
fn arms_through(a: &Knot, by: Pt, b: &Knot) -> (Pt, Pt) {
    let (first, second) = (a.at.dist(by), by.dist(b.at));
    let long = first + second;
    let t = if long > 1e-9 { first / long } else { 0.5 };
    let u = 1.0 - t;
    let grow = |p: Pt, by: f64| if by > 1e-9 { p * (1.0 / by) } else { p };
    let (out, into) = (grow(a.out, u), grow(b.into, t));
    if Seg::curve(a.at, a.at + out, b.at + into, b.at).at(t).dist(by) < long * 0.002 {
        return (out, into);
    }
    let (k, l) = (3.0 * u * u * t, 3.0 * u * t * t);
    // What the handles have to add to the curve that has none.
    let gap = by - a.at * (u * u * u + k) - b.at * (t * t * t + l);
    let (v, w) = (a.out * k, b.into * l);
    let spread = v.cross(w);
    if spread.abs() > 1e-9 {
        return (a.out * (gap.cross(w) / spread), b.into * (v.cross(gap) / spread));
    }
    // Handles side by side do not reach every point: both aim at it.
    let (p, q) = (by - a.at, by - b.at);
    let reach = p * k + q * l;
    let size = if reach.x.abs() > reach.y.abs() {
        gap.x / reach.x
    } else if reach.y != 0.0 {
        gap.y / reach.y
    } else {
        1.0
    };
    (p * size, q * size)
}

/// The segment nearest to a point, no further than `reach`: which, by the point it leaves, and how far
/// along it.
pub fn nearest(all: &[Thread], p: Pt, reach: f64) -> Option<(Spot, f64)> {
    let each = all.iter().enumerate().flat_map(|(thread, t)| (0..t.segs()).map(move |knot| (Spot { thread, knot }, t.seg(knot).nearest(p))));
    each.filter(|(_, n)| n.1 <= reach).min_by(|a, b| a.1.1.total_cmp(&b.1.1)).map(|(s, n)| (s, n.0))
}

/// Takes points out with the segments that reach them: a closed path opens, an open one falls in two.
pub fn cut_out(all: &mut Vec<Thread>, picked: &[Spot]) {
    let mut out = vec![];
    for (thread, t) in all.drain(..).enumerate() {
        let goes = |knot: usize| picked.contains(&Spot { thread, knot });
        let n = t.knots.len();
        let Some(first) = (0..n).find(|k| goes(*k)) else {
            out.push(t);
            continue;
        };
        // A closed path is read from just after a point that goes.
        let start = if t.closed { first + 1 } else { 0 };
        let order: Vec<usize> = (0..n).map(|j| (start + j) % n).collect();
        out.extend(order.split(|k| goes(*k)).filter(|run| run.len() > 1).map(|run| Thread { knots: run.iter().map(|k| t.knots[*k]).collect(), closed: false }))
    }
    *all = out
}

/// Opens a path at a point, which becomes two loose ends in one place.
pub fn open_at(all: &mut Vec<Thread>, at: Spot) {
    let t = &mut all[at.thread];
    if t.closed {
        t.knots.rotate_left(at.knot);
        t.knots.push(t.knots[0]);
        t.closed = false
    } else if !t.is_end(at.knot) {
        let rest = Thread { knots: t.knots[at.knot..].to_vec(), closed: false };
        t.knots.truncate(at.knot + 1);
        all.push(rest)
    }
}

/// Puts the path that ends at `from` before the one that ends at `to`, each turned as it takes.
fn in_a_row(all: &mut Vec<Thread>, from: Spot, to: Spot) -> (Thread, Vec<Knot>, usize) {
    let a = if from.knot == 0 { all[from.thread].back() } else { all[from.thread].clone() };
    let b = if to.knot == 0 { all[to.thread].knots.clone() } else { all[to.thread].back().knots };
    all.remove(to.thread);
    (a, b, from.thread - (to.thread < from.thread) as usize)
}
/// Makes one point of two loose ends, where the second is. Answers where it is now.
pub fn join_ends(all: &mut Vec<Thread>, from: Spot, to: Spot) -> Spot {
    if from.thread == to.thread {
        let t = &mut all[from.thread];
        let at = t.knots[to.knot].at;
        if t.knots.len() < 3 {
            return to;
        }
        if let Some(last) = t.knots.pop() {
            t.knots[0] = Knot { at, into: last.into, out: t.knots[0].out, mirror: Mirror::Free }.matched()
        }
        t.closed = true;
        return Spot { thread: from.thread, knot: 0 };
    }
    let (mut a, b, thread) = in_a_row(all, from, to);
    let knot = a.knots.len() - 1;
    a.knots[knot] = Knot { at: b[0].at, into: a.knots[knot].into, out: b[0].out, mirror: Mirror::Free }.matched();
    a.knots.extend(&b[1..]);
    all[thread] = a;
    Spot { thread, knot }
}
/// A new segment between two loose ends.
fn bridge(all: &mut Vec<Thread>, from: Spot, to: Spot, smooth: bool) {
    let (p, q) = (all[from.thread].knots[from.knot].at, all[to.thread].knots[to.knot].at);
    if smooth {
        let reach = p.dist(q) / 3.0;
        all[from.thread].go_on(from.knot, q, reach);
        all[to.thread].go_on(to.knot, p, reach)
    }
    if from.thread == to.thread {
        return all[from.thread].closed = true;
    }
    let (mut a, b, thread) = in_a_row(all, from, to);
    a.knots.extend(b);
    all[thread] = a
}

/// Links the loose ends among the picked points, each to the nearest other, with a line, or with a curve
/// that goes on as the paths did. Ends in one place become one point. Answers where the points are now.
pub fn link_picked(all: &mut Vec<Thread>, picked: &[Spot], smooth: bool) -> Vec<Spot> {
    let mut loose: Vec<Pt> = picked.iter().filter(|s| all[s.thread].is_end(s.knot)).map(|s| all[s.thread].knots[s.knot].at).collect();
    let mut pairs = vec![];
    while loose.len() > 1 {
        let every = (0..loose.len()).flat_map(|i| (i + 1..loose.len()).map(move |j| (i, j)));
        let Some((i, j)) = every.min_by(|a, b| loose[a.0].dist(loose[a.1]).total_cmp(&loose[b.0].dist(loose[b.1]))) else { break };
        let q = loose.remove(j);
        pairs.push((loose.remove(i), q))
    }
    let find = |all: &[Thread], p: Pt, but: Option<Spot>, end: bool| {
        let every = all.iter().enumerate().flat_map(|(thread, t)| t.knots.iter().enumerate().map(move |(knot, k)| (Spot { thread, knot }, t, k)));
        every.filter(|(s, t, k)| k.at.dist(p) < 1e-9 && (!end || t.is_end(s.knot)) && Some(*s) != but).map(|x| x.0).next()
    };
    let mut ends = vec![];
    for (p, q) in pairs {
        let Some(from) = find(all, p, None, true) else { continue };
        let Some(to) = find(all, q, Some(from), true) else { continue };
        if p.dist(q) < 0.01 {
            join_ends(all, from, to);
            ends.push(q)
        } else if from.thread != to.thread || all[from.thread].knots.len() > 2 {
            bridge(all, from, to, smooth);
            ends.extend([p, q])
        }
    }
    let mut out: Vec<Spot> = ends.into_iter().filter_map(|p| find(all, p, None, false)).collect();
    out.sort();
    out.dedup();
    out
}

/// Links the two loose ends of a path nearest to each other; one that has a single open line is closed.
pub fn link_ends(p: &Path) -> Path {
    let mut all = threads(p);
    let ends: Vec<Spot> = all.iter().enumerate().filter(|(_, t)| !t.closed).flat_map(|(thread, t)| [Spot { thread, knot: 0 }, Spot { thread, knot: t.knots.len() - 1 }]).collect();
    let place = |s: &Spot| all[s.thread].knots[s.knot].at;
    let every = ends.iter().enumerate().flat_map(|(i, a)| ends[i + 1..].iter().map(move |b| (*a, *b)));
    // Several lines become fewer before one closes.
    let pair = every.filter(|(a, b)| a.thread != b.thread || ends.len() == 2).min_by(|x, y| place(&x.0).dist(place(&x.1)).total_cmp(&place(&y.0).dist(place(&y.1))));
    if let Some((a, b)) = pair {
        link_picked(&mut all, &[a, b], false);
    }
    weave(&all)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pt;

    fn spot(thread: usize, knot: usize) -> Spot {
        Spot { thread, knot }
    }

    #[test]
    fn points_draw_the_path_they_came_from() {
        for d in ["M0 0L10 0L10 10Z", "M0 10C0 4.5 4.5 0 10 0C15.5 0 20 4.5 20 10", "M0 0L5 5M9 9C1 1 2 2 3 3Z"] {
            let p = Path::read(d);
            assert_eq!(weave(&threads(&p)).write(), p.write());
            assert_eq!(weave(&threads(&p).iter().map(|t| t.back().back()).collect::<Vec<_>>()).write(), p.write())
        }
    }
    #[test]
    fn a_point_comes_and_goes_and_the_curve_stays() {
        let mut all = threads(&Path::read("M0 10C0 4.5 4.5 0 10 0C15.5 0 20 4.5 20 10"));
        assert_eq!(all[0].knots[1].mirror, Mirror::Both);
        all[0].heal(1);
        assert!(all[0].knots.len() == 2 && all[0].seg(0).at(0.5).y.abs() < 0.3);
        let was = all[0].seg(0).at(0.25);
        assert_eq!(all[0].split(0, 0.5), 1);
        assert!(all[0].seg(0).at(0.5).dist(was) < 1e-9)
    }
    #[test]
    fn loose_ends_are_linked() {
        let mut two = threads(&Path::read("M0 0L10 0M20 0L30 0"));
        assert_eq!(link_picked(&mut two, &[spot(0, 1), spot(1, 0)], true), [spot(0, 1), spot(0, 2)]);
        assert!(two.len() == 1 && two[0].knots.len() == 4 && (two[0].knots[1].out.x - 10.0 / 3.0).abs() < 1e-9);
        assert_eq!(link_ends(&Path::read("M0 0L10 0L10 10")).write(), "M0 0L10 0L10 10Z");
        assert_eq!(link_ends(&Path::read("M0 0L10 0M30 0L12 0")).write(), "M0 0L10 0L12 0L30 0");
        // Ends in one place are one point.
        assert_eq!(link_ends(&Path::read("M0 0L10 0L10 10L0 0")).write(), "M0 0L10 0L10 10Z")
    }
    #[test]
    fn a_path_is_cut_and_opened() {
        let mut all = threads(&Path::read("M0 0L10 0L10 10L0 10Z"));
        open_at(&mut all, spot(0, 2));
        assert_eq!(weave(&all).write(), "M10 10L0 10L0 0L10 0L10 10");
        let mut all = threads(&Path::read("M0 0L10 0L10 10L0 10Z"));
        cut_out(&mut all, &[spot(0, 1)]);
        assert_eq!(weave(&all).write(), "M10 10L0 10L0 0");
        let mut line = threads(&Path::read("M0 0L1 0L2 0L3 0L4 0"));
        cut_out(&mut line, &[spot(0, 2)]);
        assert_eq!(line.len(), 2);
        open_at(&mut line, spot(0, 0));
        assert_eq!(line.len(), 2)
    }
    #[test]
    fn handles_answer_each_other() {
        let mut t = Thread { knots: [(0.0, 0.0), (10.0, 0.0), (20.0, 0.0)].map(|(x, y)| Knot::sharp(pt(x, y))).to_vec(), closed: false };
        t.toggle_smooth(1);
        let k = &mut t.knots[1];
        assert_eq!((k.into, k.mirror), (-k.out, Mirror::Both));
        k.pull(true, pt(0.0, 5.0));
        assert_eq!(k.into, pt(0.0, -5.0));
        k.mirror = Mirror::Angle;
        k.pull(false, pt(2.0, 0.0));
        assert_eq!(k.out, pt(-5.0, 0.0));
        t.toggle_smooth(1);
        assert_eq!(t.knots[1], Knot::sharp(pt(10.0, 0.0)))
    }
}
