// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Strokes whose width changes along the path. A width is told at some places and goes smoothly from one
//! to the next.
use crate::{Cap, Corner, Loop, Path, Pen, Pt, Seg, fit};

/// How far a stroke goes at a place, from 0 to 1 along each line: to the left of the way the path goes and
/// to the right, for a stroke one wide. A plain one goes half on each side.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Width {
    pub at: f64,
    pub left: f64,
    pub right: f64,
}
impl Width {
    pub fn plain(at: f64) -> Width {
        Width { at, left: 0.5, right: 0.5 }
    }
    fn is_near(&self, o: &Width) -> bool {
        [self.at - o.at, self.left - o.left, self.right - o.right].iter().all(|n| n.abs() < 1e-3)
    }
}

/// The ready-made ones: places, and the whole width there.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Profile {
    Uniform,
    Wedge,
    Taper,
    Eye,
    Rounded,
    Pinch,
}
impl Profile {
    pub const ALL: [Profile; 6] = [Profile::Uniform, Profile::Wedge, Profile::Taper, Profile::Eye, Profile::Rounded, Profile::Pinch];
    pub fn widths(self) -> Vec<Width> {
        let all: &[(f64, f64)] = match self {
            Profile::Uniform => &[],
            Profile::Wedge => &[(0.0, 0.05), (1.0, 1.0)],
            Profile::Taper => &[(0.0, 1.0), (0.55, 0.85), (1.0, 0.05)],
            Profile::Eye => &[(0.0, 0.05), (0.5, 1.0), (1.0, 0.05)],
            Profile::Rounded => &[(0.0, 0.3), (0.12, 0.85), (0.5, 1.0), (0.88, 0.85), (1.0, 0.3)],
            Profile::Pinch => &[(0.0, 1.0), (0.5, 0.2), (1.0, 1.0)],
        };
        all.iter().map(|(at, w)| Width { at: *at, left: w / 2.0, right: w / 2.0 }).collect()
    }
    /// Which one some widths are; `None` for a person's own.
    pub fn of(all: &[Width]) -> Option<Profile> {
        Profile::ALL.into_iter().find(|p| {
            let own = p.widths();
            own.len() == all.len() && own.iter().zip(all).all(|(a, b)| a.is_near(b))
        })
    }
}

/// Whether a stroke of these widths is any different from a plain one.
pub fn swells(all: &[Width]) -> bool {
    all.iter().any(|w| !w.is_near(&Width::plain(w.at)))
}

/// Widths, ready to be asked for anywhere.
#[derive(Clone, Debug, Default)]
pub struct Swell {
    all: Vec<Width>,
    /// How steep each side is at each place.
    steep: [Vec<f64>; 2],
}
impl Swell {
    pub fn new(widths: &[Width]) -> Swell {
        let mut all = widths.to_vec();
        all.sort_by(|a, b| a.at.total_cmp(&b.at));
        let steep = [|w: &Width| w.left, |w: &Width| w.right].map(|of| steepness(&all.iter().map(|w| (w.at, of(w))).collect::<Vec<_>>()));
        Swell { all, steep }
    }
    /// How far it goes on each side at a place.
    pub fn at(&self, t: f64) -> (f64, f64) {
        let (Some(first), Some(last)) = (self.all.first(), self.all.last()) else { return (0.5, 0.5) };
        if t <= first.at {
            return (first.left, first.right);
        }
        if t >= last.at {
            return (last.left, last.right);
        }
        let i = self.all.partition_point(|w| w.at <= t).clamp(1, self.all.len() - 1);
        let (a, b) = (self.all[i - 1], self.all[i]);
        let far = b.at - a.at;
        let u = (t - a.at) / far;
        let on = |from: f64, to: f64, steep: &[f64]| {
            let (u2, u3) = (u * u, u * u * u);
            (from * (2.0 * u3 - 3.0 * u2 + 1.0) + steep[i - 1] * far * (u3 - 2.0 * u2 + u) + to * (3.0 * u2 - 2.0 * u3) + steep[i] * far * (u3 - u2)).max(0.0)
        };
        (on(a.left, b.left, &self.steep[0]), on(a.right, b.right, &self.steep[1]))
    }
}

/// How steep a curve through values is at each, never going past one of them: the method of F. N. Fritsch
/// and R. E. Carlson (1980).
fn steepness(v: &[(f64, f64)]) -> Vec<f64> {
    let between: Vec<f64> = v.windows(2).map(|w| if w[1].0 > w[0].0 { (w[1].1 - w[0].1) / (w[1].0 - w[0].0) } else { 0.0 }).collect();
    let mut out: Vec<f64> = (0..v.len())
        .map(|i| match (i.checked_sub(1).and_then(|i| between.get(i)), between.get(i)) {
            (Some(a), Some(b)) if a * b > 0.0 => (a + b) / 2.0,
            (Some(_), Some(_)) | (None, None) => 0.0,
            (Some(a), None) | (None, Some(a)) => *a,
        })
        .collect();
    for (i, k) in between.iter().enumerate() {
        if *k == 0.0 {
            (out[i], out[i + 1]) = (0.0, 0.0);
            continue;
        }
        let long = (out[i] / k).hypot(out[i + 1] / k);
        if long > 3.0 {
            out[i] *= 3.0 / long;
            out[i + 1] *= 3.0 / long
        }
    }
    out
}

/// One line of a path as points near each other, with how far along each is.
#[derive(Clone, Debug)]
pub struct Rail {
    points: Vec<Pt>,
    along: Vec<f64>,
    /// The points where it turns sharply.
    sharp: Vec<usize>,
    pub closed: bool,
}
/// A turn of more than 12 degrees is a corner.
const SHARP: f64 = 0.978_147_6;

/// The lines of a path, each curve cut about every pixel, in 4 to 400 parts.
pub fn rails(p: &Path) -> Vec<Rail> {
    let one = |l: &Loop| {
        let segs: Vec<&Seg> = l.segs.iter().filter(|s| !s.is_dot()).collect();
        let last = segs.last()?;
        let mut r = Rail { points: vec![segs[0].a], along: vec![0.0], sharp: vec![], closed: l.closed };
        let mut before = Some(*last).filter(|_| l.closed);
        for s in &segs {
            if before.is_some_and(|b| b.heading(1.0).dot(s.heading(0.0)) < SHARP) {
                r.sharp.push(r.points.len() - 1)
            }
            before = Some(*s);
            let n = (s.long() / 1.25).ceil().clamp(4.0, 400.0) as usize;
            for k in 1..=n {
                let (p, q) = (r.points[r.points.len() - 1], if k == n { s.d } else { s.at(k as f64 / n as f64) });
                r.along.push(r.long() + p.dist(q));
                r.points.push(q)
            }
        }
        Some(r).filter(|r| r.long() > 0.0)
    };
    p.loops.iter().filter_map(one).collect()
}

impl Rail {
    pub fn long(&self) -> f64 {
        self.along[self.along.len() - 1]
    }
    /// The point so far along, and the way the path goes there.
    pub fn at(&self, far: f64) -> (Pt, Pt) {
        let i = self.along.partition_point(|a| *a < far).clamp(1, self.points.len() - 1);
        let (a, b, step) = (self.points[i - 1], self.points[i], self.along[i] - self.along[i - 1]);
        (a.mix(b, if step > 0.0 { ((far - self.along[i - 1]) / step).clamp(0.0, 1.0) } else { 0.0 }), (b - a).unit())
    }
    /// How far along the place nearest to a point is, and how far off.
    pub fn nearest(&self, p: Pt) -> (f64, f64) {
        let one = |i: usize| {
            let (t, off) = Seg::line(self.points[i], self.points[i + 1]).nearest(p);
            (self.along[i] + (self.along[i + 1] - self.along[i]) * t, off)
        };
        (0..self.points.len() - 1).map(one).fold((0.0, f64::INFINITY), |a, b| if b.1 < a.1 { b } else { a })
    }
    /// The edges of a stroke at a point of a stretch from one corner to the next.
    fn edges(&self, i: usize, (from, to): (usize, usize), w: &Swell, pen: Pen) -> Edges {
        let way = (self.points[(i + 1).min(to)] - self.points[i.saturating_sub(1).max(from)]).unit();
        let (l, r) = w.at(self.along[i] / self.long());
        let at = self.points[i];
        Edges { at, way, left: at - way.side() * (l * pen.width), right: at + way.side() * (r * pen.width) }
    }
}

/// A stroke cut across.
#[derive(Clone, Copy)]
struct Edges {
    at: Pt,
    way: Pt,
    left: Pt,
    right: Pt,
}

/// How far a drawn edge may be from the true one.
const NEAR: f64 = 0.04;

/// What a stroke of these widths covers.
pub fn swollen(p: &Path, w: &Swell, pen: Pen) -> Path {
    let mut out = Path::default();
    for r in rails(p) {
        let last = r.points.len() - 1;
        let mut cuts = vec![0];
        cuts.extend(r.sharp.iter().filter(|i| **i > 0));
        cuts.push(last);
        let mut ends: Vec<(Edges, Edges)> = vec![];
        for c in cuts.windows(2) {
            let whole = (c[0], c[1]);
            let all: Vec<Edges> = (c[0]..=c[1]).map(|i| r.edges(i, whole, w, pen)).collect();
            let (mut a, mut b) = (all[0], all[all.len() - 1]);
            // Where it goes round smoothly, both ends are cut the same way.
            if r.closed && cuts.len() == 2 && !r.sharp.contains(&0) {
                let way = (r.points[1] - r.points[last - 1]).unit();
                for (e, at) in [(&mut a, 0.0), (&mut b, 1.0)] {
                    let (l, k) = w.at(at);
                    *e = Edges { at: e.at, way, left: e.at - way.side() * (l * pen.width), right: e.at + way.side() * (k * pen.width) }
                }
            }
            let inner = &all[1..all.len() - 1];
            let edge = |of: fn(&Edges) -> Pt| fit(&[of(&a)].into_iter().chain(inner.iter().map(of)).chain([of(&b)]).collect::<Vec<_>>(), NEAR);
            let (left, right) = (edge(|e| e.left), edge(|e| e.right));
            let mut ring = Loop { segs: right, closed: true };
            ring.close_to(b.right, b.left);
            ring.segs.extend(left.iter().rev().map(Seg::back));
            ring.close_to(a.left, a.right);
            out.turned(ring);
            folds(&all, &mut out);
            ends.push((a, b))
        }
        if !r.closed {
            cap(ends[0].0, -1.0, pen.cap, &mut out);
            cap(ends[ends.len() - 1].1, 1.0, pen.cap, &mut out)
        }
        for e in ends.windows(2) {
            corner(&e[0].1, &e[1].0, pen, &mut out)
        }
        if r.closed && (r.sharp.contains(&0) || ends.len() > 1) {
            corner(&ends[ends.len() - 1].1, &ends[0].0, pen, &mut out)
        }
    }
    out
}

/// A stroke broader than its path is bent goes over itself on the inside, the other way around: there it
/// is covered once more, so that no hole shows.
fn folds(all: &[Edges], out: &mut Path) {
    for (side, of) in [(1.0, (|e| e.right) as fn(&Edges) -> Pt), (-1.0, |e| e.left)] {
        let folded = |w: &[Edges]| (of(&w[1]) - of(&w[0])).dot(w[0].way + w[1].way) < -1e-9;
        let mut i = 0;
        while i + 1 < all.len() {
            let n = all[i..].windows(2).take_while(|w| folded(w)).count();
            if n > 0 {
                let run = &all[i..=i + n];
                let ring: Vec<Pt> = run.iter().map(|e| e.at).chain(run.iter().rev().map(of)).collect();
                let l = Loop::polygon(&ring);
                let l = if side * l.area() < 0.0 { l } else { l.back() };
                // Once against what turns the other way, once to cover.
                out.turned(l.clone());
                out.turned(l)
            }
            i += n.max(1)
        }
    }
}

fn cap(e: Edges, way: f64, cap: Cap, out: &mut Path) {
    let half = e.left.dist(e.right) / 2.0;
    if half < 1e-6 {
        return;
    }
    let (mid, on) = (e.left.mix(e.right, 0.5), e.way * (half * way));
    match cap {
        Cap::Butt => {}
        Cap::Round => out.dot(mid, half),
        Cap::Square => out.turned(Loop::polygon(&[e.left, e.left + on, e.right + on, e.right])),
    }
}

/// Fills the gap where two stretches meet.
fn corner(a: &Edges, b: &Edges, pen: Pen, out: &mut Path) {
    let turn = a.way.cross(b.way);
    let wide = |e: &Edges| e.left.dist(e.at).max(e.right.dist(e.at));
    if pen.corner == Corner::Round {
        return out.dot(a.at, wide(a));
    }
    if turn.abs() < 1e-9 {
        return;
    }
    let (p, q) = if turn > 0.0 { (a.left, b.left) } else { (a.right, b.right) };
    let mut ring = vec![a.at, p];
    let tip = p + a.way * ((q - p).cross(b.way) / turn);
    if pen.corner == Corner::Miter && tip.dist(a.at) <= p.dist(a.at) * pen.miter {
        ring.push(tip)
    }
    ring.push(q);
    out.turned(Loop::polygon(&ring))
}

impl Loop {
    fn close_to(&mut self, from: Pt, to: Pt) {
        if from.dist(to) > 1e-9 {
            self.segs.push(Seg::line(from, to))
        }
    }
}
impl Path {
    /// Adds a loop so that it goes clockwise, as all of a stroke does: what overlaps stays filled.
    pub(crate) fn turned(&mut self, l: Loop) {
        if !l.segs.is_empty() {
            self.loops.push(if l.area() < 0.0 { l.back() } else { l })
        }
    }
    fn dot(&mut self, at: Pt, r: f64) {
        if r > 1e-6 {
            self.add(Path::ellipse(r * 2.0, r * 2.0).through(&crate::Matrix::moved(at.x - r, at.y - r)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pt;

    fn pen(width: f64) -> Pen {
        Pen { width, ..Pen::default() }
    }
    #[test]
    fn a_width_goes_smoothly_and_never_past_what_was_told() {
        let w = Swell::new(&Profile::Eye.widths());
        assert_eq!((w.at(0.5), w.at(-1.0), w.at(2.0)), ((0.5, 0.5), (0.025, 0.025), (0.025, 0.025)));
        let all: Vec<f64> = (0..=100).map(|i| w.at(f64::from(i) / 100.0).0).collect();
        assert!(all.iter().all(|v| (0.025..=0.5).contains(v)) && all[..50].windows(2).all(|p| p[0] <= p[1]));
        assert_eq!(Swell::default().at(0.3), (0.5, 0.5));
        for p in Profile::ALL {
            assert_eq!(Profile::of(&p.widths()), Some(p));
            assert_eq!(swells(&p.widths()), p != Profile::Uniform)
        }
        assert_eq!(Profile::of(&[Width::plain(0.4)]), None);
        // Two at one place.
        let twice = Swell::new(&[Width { at: 0.5, left: 1.0, right: 0.0 }, Width::plain(0.5), Width::plain(1.0)]);
        assert!(twice.at(0.5).0.is_finite() && twice.at(0.7).0.is_finite())
    }
    #[test]
    fn a_line_swells_in_its_middle_with_few_curves() {
        let line = Path::read("M0 0L100 0");
        let p = swollen(&line, &Swell::new(&Profile::Eye.widths()), pen(20.0));
        let b = p.bounds().unwrap();
        assert!((b.max.y - 10.0).abs() < 0.1 && (b.min.y + 10.0).abs() < 0.1, "{b:?}");
        assert!(p.segs().count() < 30, "{}", p.segs().count());
        assert!(p.holds(pt(50.0, 9.0)) && !p.holds(pt(5.0, 5.0)) && p.holds(pt(5.0, 0.0)));
        // Plain widths cover what a plain stroke does, corners and all.
        let bent = Path::read("M0 0L100 0L100 80L40 80");
        for corner in [Corner::Miter, Corner::Bevel, Corner::Round] {
            for cap in [Cap::Butt, Cap::Round, Cap::Square] {
                let pen = Pen { corner, cap, ..pen(12.0) };
                let (a, b) = (swollen(&bent, &Swell::default(), pen), crate::outline(&bent, pen));
                for i in 0..2000 {
                    let at = pt(f64::from(i % 50) * 2.6 - 12.13, f64::from(i / 50) * 2.7 - 11.17);
                    assert_eq!(a.holds(at), b.holds(at), "{corner:?} {cap:?} {at:?}")
                }
            }
        }
    }
    #[test]
    fn a_stroke_broader_than_its_bend_has_no_hole() {
        let bend = Path::read("M0 0C0 -14 20 -14 20 0L20 60");
        let p = swollen(&bend, &Swell::default(), pen(36.0));
        let near = rails(&bend);
        for i in 0..4000 {
            let at = pt(f64::from(i % 80) - 25.3, f64::from(i / 80) * 1.7 - 32.1);
            let (along, off) = near[0].nearest(at);
            if off < 17.5 && along > 1.0 && along < near[0].long() - 1.0 {
                assert!(p.holds(at), "{at:?}")
            } else if off > 18.6 {
                assert!(!p.holds(at), "{at:?}")
            }
        }
        // A ring closes on itself.
        let ring = swollen(&Path::ellipse(100.0, 100.0), &Swell::default(), pen(10.0));
        assert!(ring.holds(pt(50.0, 0.1)) && ring.holds(pt(49.9, -4.0)) && !ring.holds(pt(50.0, 50.0)))
    }
}
