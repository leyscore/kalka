// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a stroke covers, and outlines moved in or out.
use crate::{Join, Loop, Matrix, Path, Pt, Seg, Shape, join, pt};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub enum Cap {
    #[default]
    Butt,
    Round,
    Square,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub enum Corner {
    #[default]
    Miter,
    Round,
    Bevel,
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Pen {
    pub width: f64,
    pub cap: Cap,
    pub corner: Corner,
    /// How long a corner may point, for a width of one.
    pub miter: f64,
}
impl Default for Pen {
    fn default() -> Pen {
        Pen { width: 1.0, cap: Cap::Butt, corner: Corner::Miter, miter: 4.0 }
    }
}

/// How far from the truth a curve beside another may be, in pixels.
const NEAR: f64 = 0.02;

/// The curve `far` to the right of another, in as many parts as it takes.
fn beside(s: &Seg, far: f64, deep: u32, out: &mut Vec<Seg>) {
    let (from, to) = (s.heading(0.0), s.heading(1.0));
    let (a, d) = (s.a + from.side() * far, s.d + to.side() * far);
    if s.line {
        return out.push(Seg::line(a, d));
    }
    // Its handles are longer or shorter as its ends moved apart.
    let k = s.a.dist(s.d);
    let grow = if k > 1e-9 { a.dist(d) / k } else { 1.0 };
    let made = Seg::curve(a, a + from * (s.a.dist(s.b) * grow), d - to * (s.d.dist(s.c) * grow), d);
    let good = from.dot(to) > 0.3 && [0.25, 0.5, 0.75].iter().all(|t| made.at(*t).dist(s.at(*t) + s.heading(*t).side() * far) <= NEAR);
    if good || deep == 0 {
        return out.push(made);
    }
    let (l, r) = s.halves(0.5);
    beside(&l, far, deep - 1, out);
    beside(&r, far, deep - 1, out)
}

/// What a stroke is made of: loops that all go the same way around.
struct Parts {
    pen: Pen,
    all: Path,
}
impl Parts {
    fn add(&mut self, l: Loop) {
        self.all.loops.push(if l.area() < 0.0 { l.back() } else { l })
    }
    /// The slice of a disc from one point of its edge to another, `turn` radians further. It begins and ends right
    /// where the sides of the stroke do: a whole disc would only brush them, and what brushes is cut badly.
    fn slice(&mut self, at: Pt, from: Pt, turn: f64) {
        let n = (turn.abs() / std::f64::consts::FRAC_PI_2 - 1e-9).ceil().max(1.0);
        let k = 4.0 / 3.0 * (turn / n / 4.0).tan();
        let ahead = |v: Pt| pt(-v.y, v.x) * k;
        let spoke = |i: f64| Matrix::turn((turn * i / n).to_degrees()).bend(from);
        let mut segs = vec![Seg::line(at, at + from)];
        for i in 0..n as usize {
            let (v, w) = (spoke(i as f64), spoke(i as f64 + 1.0));
            segs.push(Seg::curve(at + v, at + v + ahead(v), at + w - ahead(w), at + w))
        }
        segs.push(Seg::line(segs[segs.len() - 1].d, at));
        self.add(Loop { segs, closed: true })
    }
    fn body(&mut self, s: &Seg) {
        let half = self.pen.width / 2.0;
        let (mut ring, mut left) = (vec![], vec![]);
        beside(s, half, 6, &mut ring);
        beside(s, -half, 6, &mut left);
        ring.extend(left.iter().rev().map(Seg::back));
        let turn = ring.len() - left.len();
        let (end, start) = (Seg::line(ring[turn - 1].d, ring[turn].a), Seg::line(ring[ring.len() - 1].d, ring[0].a));
        ring.insert(turn, end);
        ring.push(start);
        self.add(Loop { segs: ring, closed: true })
    }
    fn corner(&mut self, at: Pt, from: Pt, to: Pt) {
        let turn = from.cross(to);
        if turn.abs() < 1e-6 && from.dot(to) > 0.0 {
            return;
        }
        // It gapes on the side away from the turn.
        let side = self.pen.width / 2.0 * if turn > 0.0 { -1.0 } else { 1.0 };
        if self.pen.corner == Corner::Round {
            return self.slice(at, from.side() * side, turn.atan2(from.dot(to)));
        }
        let mut points = vec![at, at + from.side() * side];
        let half_turn = ((1.0 + from.dot(to)) / 2.0).max(0.0).sqrt();
        if self.pen.corner == Corner::Miter && half_turn * self.pen.miter >= 1.0 {
            points.push(at + (from.side() + to.side()).unit() * (side / half_turn))
        }
        points.push(at + to.side() * side);
        self.add(Loop::polygon(&points))
    }
    fn cap(&mut self, at: Pt, way: Pt) {
        let half = self.pen.width / 2.0;
        match self.pen.cap {
            Cap::Butt => {}
            Cap::Round => self.slice(at, way.side() * -half, std::f64::consts::PI),
            Cap::Square => {
                let (side, on) = (way.side() * half, way * half);
                self.add(Loop::polygon(&[at + side, at + side + on, at - side + on, at - side]))
            }
        }
    }
}

/// What a stroke along a path covers.
pub fn outline(p: &Path, pen: Pen) -> Path {
    let mut out = Parts { pen, all: Path::default() };
    for l in &p.loops {
        let segs: Vec<Seg> = l.segs.iter().copied().filter(|s| !s.is_dot()).collect();
        let (Some(first), Some(last)) = (segs.first(), segs.last()) else { continue };
        for (i, s) in segs.iter().enumerate() {
            out.body(s);
            if i + 1 < segs.len() || l.closed {
                out.corner(s.d, s.heading(1.0), segs[(i + 1) % segs.len()].heading(0.0))
            }
        }
        if !l.closed {
            out.cap(first.a, -first.heading(0.0));
            out.cap(last.d, last.heading(1.0))
        }
    }
    join(&[out.all.into()], Join::Union)
}

/// The parts of a path a dashed line draws: a dash, a gap, and so on, along each loop.
pub fn dashed(p: &Path, dash: &[f64]) -> Path {
    let round: f64 = dash.iter().sum();
    if !(round > 0.0 && round.is_finite()) || dash.iter().any(|n| *n < 0.0) {
        return p.clone();
    }
    // An odd list is said twice, so that dashes and gaps change places.
    let turns = if dash.len() % 2 == 1 { 2 } else { 1 };
    let mut out = Path::default();
    for l in &p.loops {
        let (mut at, mut left, mut now) = (0, dash[0], vec![]);
        for s in l.segs.iter().filter(|s| !s.is_dot()) {
            // The curve as short lines, to know how far along it a place is.
            let n = match s.steps(0.05) {
                1 => 1,
                n => n.max(8),
            };
            let mut far = vec![0.0; n + 1];
            for i in 0..n {
                far[i + 1] = far[i] + s.at(i as f64 / n as f64).dist(s.at((i + 1) as f64 / n as f64))
            }
            let (long, mut done, mut from) = (far[n], 0.0, 0.0);
            // A line of a great many dashes looks plain.
            if long / round > 10_000.0 {
                return p.clone();
            }
            loop {
                let ends = done + left > long;
                let to = if ends {
                    1.0
                } else {
                    let i = far.partition_point(|f| *f < done + left).clamp(1, n);
                    (i as f64 - 1.0 + (done + left - far[i - 1]) / (far[i] - far[i - 1]).max(1e-12)) / n as f64
                };
                if at % 2 == 0 && to > from {
                    now.push(s.part(from, to))
                }
                if ends {
                    left -= long - done;
                    break;
                }
                if at % 2 == 0 && !now.is_empty() {
                    out.loops.push(Loop { segs: std::mem::take(&mut now), closed: false })
                }
                (done, from) = (done + left, to);
                at = (at + 1) % (dash.len() * turns);
                left = dash[at % dash.len()]
            }
        }
        if !now.is_empty() {
            out.loops.push(Loop { segs: now, closed: false })
        }
    }
    out
}

/// The same shape `far` further out, or in below zero. Open lines become the shape around them.
pub fn offset(shape: &Shape, far: f64, corner: Corner) -> Path {
    if far == 0.0 {
        return shape.path.clone();
    }
    let ring = outline(&shape.path, Pen { width: far.abs() * 2.0, cap: Cap::Round, corner, ..Pen::default() });
    let closed = Path { loops: shape.path.loops.iter().filter(|l| l.closed).cloned().collect() };
    if closed.loops.is_empty() {
        return ring;
    }
    join(&[Shape { path: closed, odd: shape.odd }, ring.into()], if far > 0.0 { Join::Union } else { Join::Subtract })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    fn area(p: &Path) -> f64 {
        p.loops.iter().map(Loop::area).sum()
    }

    #[test]
    fn a_line_is_as_wide_as_its_pen() {
        let line = Path::read("M0 0L100 0");
        for (cap, room) in [(Cap::Butt, 1000.0), (Cap::Square, 1100.0), (Cap::Round, 1000.0 + PI * 25.0)] {
            assert!((area(&outline(&line, Pen { width: 10.0, cap, ..Pen::default() })) - room).abs() < 0.1, "{cap:?}")
        }
        let ring = outline(&Path::ellipse(100.0, 100.0), Pen { width: 10.0, ..Pen::default() });
        assert!(ring.loops.len() == 2 && (area(&ring) - PI * 1000.0).abs() < 5.0);
        let frame = outline(&Path::rounded(100.0, 100.0, [0.0; 4]), Pen { width: 10.0, ..Pen::default() });
        assert!((area(&frame) - 4000.0).abs() < 1e-6)
    }
    #[test]
    fn a_dashed_line_is_its_dashes() {
        let line = Path::read("M0 0L100 0L100 50");
        assert_eq!(dashed(&line, &[30.0, 20.0]).write(), "M0 0L30 0M50 0L80 0M100 0L100 30");
        assert_eq!(dashed(&line, &[60.0]).loops.len(), 2);
        assert_eq!(dashed(&line, &[0.0, 0.0]).write(), line.write());
        let ring: f64 = outline(&dashed(&Path::ellipse(100.0, 100.0), &[10.0, 10.0]), Pen { width: 2.0, ..Pen::default() }).loops.iter().map(Loop::area).sum();
        assert!((ring - PI * 100.0).abs() < 8.0, "{ring}")
    }
    #[test]
    fn a_shape_grows_and_shrinks() {
        let a: Shape = Path::rounded(100.0, 100.0, [0.0; 4]).into();
        assert!((area(&offset(&a, 10.0, Corner::Miter)) - 14400.0).abs() < 1e-6);
        assert!((area(&offset(&a, -10.0, Corner::Miter)) - 6400.0).abs() < 1e-6);
        assert!(offset(&a, -60.0, Corner::Miter).is_empty())
    }
    /// Round ends and corners once made the whole outline vanish, at nearly every slant.
    #[test]
    fn a_round_line_is_whole_at_any_slant() {
        let round = |w: f64| Pen { width: w, cap: Cap::Round, corner: Corner::Round, miter: 4.0 };
        let area = |p: Path| p.loops.iter().map(Loop::area).sum::<f64>();
        for i in 0..240 {
            let w = [0.7, 2.0, 8.0, 20.0][i % 4];
            let far = |k: usize| (i * k % 300) as f64 + 30.5;
            let one = Path::read(&format!("M0 0L{} {}", far(37) - 180.0, far(53) - 180.0));
            let long: f64 = one.segs().map(Seg::long).sum();
            let disc = std::f64::consts::PI * w * w / 4.0;
            assert!((area(outline(&one, round(w))) - long * w - disc).abs() < 0.01 * (long * w + disc), "{} at {w}", one.write());
            let two = Path::read(&format!("M0 0L{} {}L{} {}", far(37) - 180.0, far(53) - 180.0, far(71), far(97)));
            let (got, long) = (area(outline(&two, round(w))), two.segs().map(Seg::long).sum::<f64>());
            assert!(got > two.segs().map(Seg::long).fold(0.0, f64::max) * w * 0.98 && got < (long * w + disc) * 1.02, "{} at {w}: {got}", two.write())
        }
    }
}
