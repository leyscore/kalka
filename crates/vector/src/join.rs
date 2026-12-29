// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Joining shapes. Every curve is cut where it meets another; a piece stays when one side of it is in the
//! result and the other is not; the pieces that stay are followed into loops. Looking at both sides makes
//! shared edges, holes and curves that cross themselves nothing special.
use crate::path::Bounds;
use crate::{Loop, Path, Pt, Seg};
use std::collections::HashMap;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Join {
    Union,
    Subtract,
    Intersect,
    Exclude,
}

/// A path, and whether its inside is where an odd number of its loops goes around.
#[derive(Clone, Debug, Default)]
pub struct Shape {
    pub path: Path,
    pub odd: bool,
}
impl From<Path> for Shape {
    fn from(path: Path) -> Shape {
        Shape { path, odd: false }
    }
}

/// Two points nearer than this are one.
const SAME: f64 = 1e-5;
/// How far beside a piece its sides are looked at. The others are for when the first leaves an outline open: two curves
/// that nearly touch had each other's side there.
const BESIDE: [f64; 3] = [4e-4, 4e-5, 4e-3];

/// A gap in an outline that is only what was lost in the cutting.
const CRUMB: f64 = 0.05;

/// A part of a curve that never turns back.
struct Run {
    source: usize,
    shape: usize,
    from: f64,
    to: f64,
    s: Seg,
    b: Bounds,
}
#[derive(Clone, Copy)]
struct Piece {
    /// The curve it is a part of; `None` for lines made one of several.
    source: Option<usize>,
    from: f64,
    to: f64,
    s: Seg,
    a: usize,
    d: usize,
}

/// What shapes make together. `Subtract` takes all the others from the first.
pub fn join(shapes: &[Shape], how: Join) -> Path {
    let mut curves: Vec<(Seg, usize)> = vec![];
    for (i, shape) in shapes.iter().enumerate() {
        for l in &shape.path.loops {
            let (Some(first), Some(last)) = (l.segs.first(), l.segs.last()) else { continue };
            curves.extend(l.segs.iter().filter(|s| !s.is_dot()).map(|s| (*s, i)));
            if last.d.dist(first.a) > SAME {
                curves.push((Seg::line(last.d, first.a), i))
            }
        }
    }
    let mut runs: Vec<Run> = vec![];
    for (source, (s, shape)) in curves.iter().enumerate() {
        let mut from = 0.0;
        for to in s.bends().into_iter().chain([1.0]) {
            let part = s.part(from, to);
            runs.push(Run { source, shape: *shape, from, to, s: part, b: part.loose() });
            from = to
        }
    }
    let mut cuts: Vec<Vec<f64>> = vec![vec![1.0]; curves.len()];
    // From left to right: a run meets only those that begin before it ends.
    runs.sort_by(|m, n| m.b.min.x.total_cmp(&n.b.min.x));
    for (i, m) in runs.iter().enumerate() {
        for n in runs[i + 1..].iter().take_while(|n| n.b.min.x <= m.b.max.x + SAME) {
            if m.b.meets(&n.b, SAME) {
                for (t, u) in meetings(&m.s, &n.s) {
                    cuts[m.source].push(m.from + (m.to - m.from) * t);
                    cuts[n.source].push(n.from + (n.to - n.from) * u)
                }
            }
        }
    }
    cuts.iter_mut().for_each(|c| c.sort_by(f64::total_cmp));
    let inside = Inside::new(&runs, shapes, how);
    let mut best: Option<(Path, usize)> = None;
    for beside in BESIDE {
        let now = keep(&curves, &cuts, &inside, beside);
        if best.as_ref().is_none_or(|b| now.1 < b.1) {
            best = Some(now)
        }
        if best.as_ref().is_some_and(|b| b.1 == 0) {
            break;
        }
    }
    best.unwrap_or_default().0
}

/// The outline made of the pieces that have the inside on one side, and how many pieces led nowhere.
fn keep(curves: &[(Seg, usize)], cuts: &[Vec<f64>], inside: &Inside, beside: f64) -> (Path, usize) {
    let mut corners = Corners::default();
    let mut kept: Vec<Piece> = vec![];
    let mut twins: HashMap<(usize, usize), Vec<usize>> = HashMap::new();
    for (i, (s, _)) in curves.iter().enumerate() {
        let (mut from, mut a) = (0.0, corners.at(s.a));
        for &to in &cuts[i] {
            let part = s.part(from, to);
            if to - from < 1e-12 || part.is_dot() {
                continue;
            }
            let d = corners.at(part.d);
            let mid = part.at(0.5);
            let side = part.heading(0.5).side() * beside;
            let (right, left) = (inside.holds(mid + side), inside.holds(mid - side));
            if right != left && !(a == d && part.line) {
                let p = if right { Piece { source: Some(i), from, to, s: part, a, d } } else { Piece { source: Some(i), from: to, to: from, s: part.back(), a: d, d: a } };
                // Two shapes may share an edge; one is enough.
                let same = twins.entry((p.a, p.d)).or_default();
                if !same.iter().any(|q| kept[*q].s.at(0.5).dist(mid) < beside) {
                    same.push(kept.len());
                    kept.push(p)
                }
            }
            (from, a) = (to, d)
        }
    }
    follow(&kept, &corners.all, curves)
}

/// The points where pieces begin and end, each once.
#[derive(Default)]
struct Corners {
    all: Vec<Pt>,
    cells: HashMap<(i64, i64), Vec<usize>>,
}
impl Corners {
    fn at(&mut self, p: Pt) -> usize {
        const CELL: f64 = SAME * 4.0;
        let (x, y) = ((p.x / CELL).floor() as i64, (p.y / CELL).floor() as i64);
        for i in -1..=1 {
            for j in -1..=1 {
                let near = self.cells.get(&(x.saturating_add(i), y.saturating_add(j)));
                if let Some(c) = near.into_iter().flatten().find(|c| (self.all[**c].x - p.x).abs() < SAME * 2.0 && (self.all[**c].y - p.y).abs() < SAME * 2.0) {
                    return *c;
                }
            }
        }
        self.all.push(p);
        self.cells.entry((x, y)).or_default().push(self.all.len() - 1);
        self.all.len() - 1
    }
}

/// Tells whether a point is in the result. The runs are kept by height, so that few are looked at.
struct Inside<'a> {
    runs: &'a [Run],
    shapes: &'a [Shape],
    how: Join,
    top: f64,
    row: f64,
    rows: Vec<Vec<u32>>,
}
impl<'a> Inside<'a> {
    fn new(runs: &'a [Run], shapes: &'a [Shape], how: Join) -> Inside<'a> {
        let (top, end) = runs.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |a, r| (a.0.min(r.b.min.y), a.1.max(r.b.max.y)));
        let n = (runs.len() / 4).clamp(1, 4096);
        let mut out = Inside { runs, shapes, how, top, row: ((end - top) / n as f64).max(1e-9), rows: vec![vec![]; n] };
        for (i, r) in runs.iter().enumerate() {
            for row in out.row_of(r.b.min.y)..=out.row_of(r.b.max.y) {
                out.rows[row].push(i as u32)
            }
        }
        out
    }
    fn row_of(&self, y: f64) -> usize {
        (((y - self.top) / self.row).max(0.0) as usize).min(self.rows.len() - 1)
    }
    fn holds(&self, p: Pt) -> bool {
        let mut around = vec![0i64; self.shapes.len()];
        for r in self.rows[self.row_of(p.y)].iter().map(|i| &self.runs[*i as usize]) {
            let up = r.s.d.y < r.s.a.y;
            let (lo, hi) = if up { (r.s.d.y, r.s.a.y) } else { (r.s.a.y, r.s.d.y) };
            if p.y < lo || p.y >= hi || p.x >= r.b.max.x {
                continue;
            }
            if p.x < r.b.min.x || p.x < r.s.at(r.s.place_of(p.y, false)).x {
                around[r.shape] += if up { -1 } else { 1 }
            }
        }
        let mut within = around.iter().zip(self.shapes).map(|(n, s)| if s.odd { n % 2 != 0 } else { *n != 0 });
        match self.how {
            Join::Union => within.any(|w| w),
            Join::Subtract => within.next() == Some(true) && !within.any(|w| w),
            Join::Intersect => within.all(|w| w),
            Join::Exclude => within.filter(|w| *w).count() % 2 == 1,
        }
    }
}

impl Seg {
    pub(crate) fn is_dot(&self) -> bool {
        self.a.dist(self.d) < SAME && (self.line || self.a.dist(self.b) < SAME && self.a.dist(self.c) < SAME)
    }
    /// Where a curve that never turns back has this y, or this x.
    fn place_of(&self, v: f64, across: bool) -> f64 {
        let of = |p: Pt| if across { p.x } else { p.y };
        let (a, d) = (of(self.a), of(self.d));
        if self.line {
            return if a == d { 0.0 } else { ((v - a) / (d - a)).clamp(0.0, 1.0) };
        }
        let (mut lo, mut hi) = (0.0, 1.0);
        for _ in 0..44 {
            let t = (lo + hi) / 2.0;
            if (of(self.at(t)) < v) == (a < d) { lo = t } else { hi = t }
        }
        (lo + hi) / 2.0
    }
    /// Where a point lies on a curve that never turns back, if it does.
    fn holds(&self, p: Pt) -> Option<f64> {
        let across = (self.d.x - self.a.x).abs() > (self.d.y - self.a.y).abs();
        let t = self.place_of(if across { p.x } else { p.y }, across);
        (self.at(t).dist(p) < SAME).then_some(t)
    }
    /// Whether it is so near its chord that the chord will do.
    fn is_flat(&self) -> bool {
        if self.line {
            return true;
        }
        let v = self.d - self.a;
        if v.len() < 1e-7 {
            return self.a.dist(self.b) < 1e-6 && self.a.dist(self.c) < 1e-6;
        }
        let v = v.unit();
        v.cross(self.b - self.a).abs() < 1e-7 && v.cross(self.c - self.a).abs() < 1e-7
    }
}

/// Where two curves that never turn back meet, as a place on each. Of a stretch they share, its ends.
fn meetings(a: &Seg, b: &Seg) -> Vec<(f64, f64)> {
    let mut out: Vec<(f64, f64)> = [b.holds(a.a).map(|u| (0.0, u)), b.holds(a.d).map(|u| (1.0, u)), a.holds(b.a).map(|t| (t, 0.0)), a.holds(b.d).map(|t| (t, 1.0))].into_iter().flatten().collect();
    for (i, (t, _)) in out.iter().enumerate() {
        for (u, _) in &out[..i] {
            if a.at(*t).dist(a.at(*u)) > SAME * 4.0 && b.holds(a.at((t + u) / 2.0)).is_some() {
                return out;
            }
        }
    }
    let mut left = 6000;
    cross((a, 0.0, 1.0), (b, 0.0, 1.0), 0, &mut out, &mut left);
    out
}

type Part<'a> = (&'a Seg, f64, f64);
/// Halves both curves until they are flat, then crosses their chords. `left` bounds the work when curves
/// run along each other.
fn cross(a: Part, b: Part, deep: u32, out: &mut Vec<(f64, f64)>, left: &mut u32) {
    if *left == 0 || !a.0.loose().meets(&b.0.loose(), 1e-9) {
        return;
    }
    *left -= 1;
    let (flat_a, flat_b) = (a.0.is_flat() || deep > 60, b.0.is_flat() || deep > 60);
    if flat_a && flat_b {
        let (v, w, o) = (a.0.d - a.0.a, b.0.d - b.0.a, b.0.a - a.0.a);
        let k = v.cross(w);
        let (t, u) = (o.cross(w) / k, o.cross(v) / k);
        const ON: std::ops::RangeInclusive<f64> = -1e-6..=1.000001;
        if k.abs() > 1e-14 && ON.contains(&t) && ON.contains(&u) {
            out.push(((a.1 + (a.2 - a.1) * t).clamp(0.0, 1.0), (b.1 + (b.2 - b.1) * u).clamp(0.0, 1.0)))
        }
        return;
    }
    let halved = |p: Part, f: &mut dyn FnMut(Part)| {
        let (l, r) = p.0.halves(0.5);
        let mid = (p.1 + p.2) / 2.0;
        f((&l, p.1, mid));
        f((&r, mid, p.2))
    };
    // The longer one, straight or not: the box of a long line meets every part of a curve it only passes, and all of
    // them were looked at, until nothing was left for the place where they cross.
    if a.0.a.dist(a.0.d) >= b.0.a.dist(b.0.d) {
        halved(a, &mut |h| cross(h, b, deep + 1, out, left))
    } else {
        halved(b, &mut |h| cross(a, h, deep + 1, out, left))
    }
}

/// Strings pieces into loops, the inside always on the right. Tells how many were left out.
fn follow(pieces: &[Piece], corners: &[Pt], curves: &[(Seg, usize)]) -> (Path, usize) {
    let mut from: Vec<Vec<usize>> = vec![vec![]; corners.len()];
    for (i, p) in pieces.iter().enumerate() {
        from[p.a].push(i)
    }
    let mut used = vec![false; pieces.len()];
    let (mut out, mut lost) = (Path::default(), 0);
    for i in 0..pieces.len() {
        if used[i] {
            continue;
        }
        let (mut run, mut at) = (vec![], i);
        let whole = loop {
            used[at] = true;
            run.push(pieces[at]);
            let now = &pieces[at];
            if now.d == pieces[i].a {
                break true;
            }
            // Of several ways on, the sharpest right: loops that touch stay apart.
            let way = now.s.heading(1.0);
            let turn = |n: usize| {
                let next = pieces[n].s.heading(0.0);
                way.cross(next).atan2(way.dot(next))
            };
            match from[now.d].iter().copied().filter(|n| !used[*n]).max_by(|m, n| turn(*m).total_cmp(&turn(*n))) {
                Some(n) => at = n,
                None => {
                    // Where curves brush each other, a crumb too small to be judged can be missing.
                    let far = |c: usize| corners[c].dist(corners[now.d]);
                    let next = (0..pieces.len()).filter(|n| !used[*n]).map(|n| (n, far(pieces[n].a))).filter(|n| n.1 < CRUMB).min_by(|m, n| m.1.total_cmp(&n.1));
                    match next {
                        _ if far(pieces[i].a) < next.map_or(CRUMB, |n| n.1) => break true,
                        Some((n, _)) => at = n,
                        None => break false,
                    }
                }
            }
        };
        if whole { out.loops.push(mend(&run, corners, curves)) } else { lost += run.len() }
    }
    (out, lost)
}

/// One loop, without the cuts that nothing needed.
fn mend(run: &[Piece], corners: &[Pt], curves: &[(Seg, usize)]) -> Loop {
    let n = run.len();
    // From a real corner, so that nothing stays cut at the seam.
    let start = (0..n).find(|i| !goes_on(&run[(i + n - 1) % n], &run[*i])).unwrap_or(0);
    let mut done: Vec<Piece> = vec![];
    for p in run[start..].iter().chain(&run[..start]) {
        match done.last_mut() {
            Some(q) if goes_on(q, p) => {
                *q = match p.source.filter(|_| p.source == q.source) {
                    Some(i) => Piece { to: p.to, s: curves[i].0.part(q.from, p.to), d: p.d, ..*q },
                    None => Piece { source: None, s: Seg::line(q.s.a, p.s.d), d: p.d, ..*q },
                }
            }
            _ => done.push(*p),
        }
    }
    let seg = |p: Piece| {
        let (a, d) = (corners[p.a], corners[p.d]);
        if p.s.line { Seg::line(a, d) } else { Seg { a, d, ..p.s } }
    };
    Loop { segs: done.into_iter().map(seg).collect(), closed: true }
}

fn goes_on(p: &Piece, q: &Piece) -> bool {
    if p.source.is_some() && p.source == q.source {
        return (p.to - q.from).abs() < 1e-9 && (p.to > p.from) == (q.to > q.from);
    }
    let (v, w) = (p.s.heading(0.0), q.s.heading(0.0));
    p.s.line && q.s.line && v.dot(w) > 0.0 && v.cross(w).abs() < 1e-7
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Matrix;

    fn area(p: &Path) -> f64 {
        p.loops.iter().map(Loop::area).sum()
    }
    fn at(x: f64, y: f64, w: f64, h: f64) -> Path {
        Path::rounded(w, h, [0.0; 4]).through(&Matrix::moved(x, y))
    }
    fn two(a: &Path, b: &Path, how: Join) -> Path {
        join(&[a.clone().into(), b.clone().into()], how)
    }

    #[test]
    fn two_boxes_join_in_four_ways() {
        let (a, b) = (at(0.0, 0.0, 10.0, 10.0), at(5.0, 5.0, 10.0, 10.0));
        for (how, room, sides) in [(Join::Union, 175.0, 8), (Join::Subtract, 75.0, 6), (Join::Intersect, 25.0, 4), (Join::Exclude, 150.0, 12)] {
            let p = two(&a, &b, how);
            assert!((area(&p) - room).abs() < 1e-6 && p.segs().count() == sides, "{how:?} {p:?}")
        }
    }
    #[test]
    fn edges_are_shared_and_boxes_stand_in_boxes() {
        let a = at(0.0, 0.0, 10.0, 10.0);
        assert_eq!(two(&a, &at(10.0, 0.0, 10.0, 10.0), Join::Union).segs().count(), 4);
        let ring = two(&a, &at(2.0, 2.0, 3.0, 3.0), Join::Subtract);
        assert!(ring.loops.len() == 2 && (area(&ring) - 91.0).abs() < 1e-6);
        assert_eq!(two(&a, &at(20.0, 0.0, 5.0, 5.0), Join::Union).loops.len(), 2);
        assert!(two(&a, &at(20.0, 0.0, 5.0, 5.0), Join::Intersect).is_empty() && two(&a, &a, Join::Exclude).is_empty());
        assert_eq!(two(&a, &a, Join::Union).segs().count(), 4)
    }
    #[test]
    fn circles_join_along_their_curves() {
        let a = Path::ellipse(100.0, 100.0);
        let b = a.through(&Matrix::moved(50.0, 0.0));
        let (circle, lens) = (std::f64::consts::PI * 2500.0, 5000.0 * 0.5f64.acos() - 25.0 * 7500f64.sqrt());
        let u = two(&a, &b, Join::Union);
        assert!(u.loops.len() == 1 && (area(&u) - circle * 2.0 + lens).abs() < 5.0);
        assert!((area(&two(&a, &b, Join::Intersect)) - lens).abs() < 5.0);
        assert_eq!(two(&a, &a, Join::Union).segs().count(), 4)
    }
    #[test]
    fn a_star_that_crosses_itself_fills_by_its_rule() {
        let path = Path::read("M50 0L79 90L2 35L98 35L21 90Z");
        assert_eq!(join(&[Shape { path: path.clone(), odd: false }], Join::Union).segs().count(), 10);
        assert_eq!(join(&[Shape { path, odd: true }], Join::Union).loops.len(), 5)
    }
    /// Drawings of a thousand curves are joined while the pointer waits.
    #[test]
    fn many_shapes_join_quickly() {
        let all: Vec<Shape> = (0..400).map(|i| Path::ellipse(30.0, 30.0).through(&Matrix::moved((i % 20) as f64 * 20.0, (i / 20) as f64 * 20.0)).into()).collect();
        let from = kalka_here::Instant::now();
        let p = join(&all, Join::Union);
        assert!(!p.is_empty() && from.elapsed().as_millis() < 1500, "{:?}", from.elapsed());
        println!("400 circles in {:?}", from.elapsed())
    }
}
