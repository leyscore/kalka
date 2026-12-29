// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Outlines: loops of cubic curves, a straight line being one marked so, and what SVG writes of them.
use crate::{Matrix, Pt, pt};
use std::fmt::Write;

/// From `a` to `d`, pulled by `b` and `c`.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Seg {
    pub a: Pt,
    pub b: Pt,
    pub c: Pt,
    pub d: Pt,
    pub line: bool,
}
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Loop {
    pub segs: Vec<Seg>,
    pub closed: bool,
}
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Path {
    pub loops: Vec<Loop>,
}

/// What a path takes, from its top left to its bottom right.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Bounds {
    pub min: Pt,
    pub max: Pt,
}
impl Bounds {
    const NONE: Bounds = Bounds { min: Pt { x: f64::INFINITY, y: f64::INFINITY }, max: Pt { x: f64::NEG_INFINITY, y: f64::NEG_INFINITY } };
    pub fn of(points: impl IntoIterator<Item = Pt>) -> Option<Bounds> {
        let b = points.into_iter().fold(Bounds::NONE, Bounds::with);
        (b.min.x <= b.max.x).then_some(b)
    }
    fn with(self, p: Pt) -> Bounds {
        Bounds { min: Pt { x: self.min.x.min(p.x), y: self.min.y.min(p.y) }, max: Pt { x: self.max.x.max(p.x), y: self.max.y.max(p.y) } }
    }
    pub fn size(&self) -> Pt {
        self.max - self.min
    }
    pub(crate) fn meets(&self, o: &Bounds, room: f64) -> bool {
        self.min.x <= o.max.x + room && o.min.x <= self.max.x + room && self.min.y <= o.max.y + room && o.min.y <= self.max.y + room
    }
}

impl Seg {
    /// How long it is, near enough to draw.
    pub fn long(&self) -> f64 {
        let n = match self.steps(0.05) {
            1 => 1,
            n => n.max(8),
        };
        (0..n).map(|i| self.at(i as f64 / n as f64).dist(self.at((i + 1) as f64 / n as f64))).sum()
    }
    pub fn line(a: Pt, d: Pt) -> Seg {
        Seg { a, b: a.mix(d, 1.0 / 3.0), c: a.mix(d, 2.0 / 3.0), d, line: true }
    }
    pub fn curve(a: Pt, b: Pt, c: Pt, d: Pt) -> Seg {
        Seg { a, b, c, d, line: false }
    }
    /// A piece of an ellipse, from where it starts, the corner its two directions meet at, its weight and its end.
    pub fn bow(a: Pt, corner: Pt, weight: f64, d: Pt) -> Vec<Seg> {
        fn cut(a: Pt, q: Pt, w: f64, d: Pt, left: u8, out: &mut Vec<Seg>) {
            // One curve holds a quarter of a turn to within 0.03 %.
            if w >= 0.7 || left == 0 {
                let pull = 4.0 * w / (3.0 * (1.0 + w));
                return out.push(Seg::curve(a, a.mix(q, pull), d.mix(q, pull), d));
            }
            let (l, r) = (a.mix(q, w / (1.0 + w)), d.mix(q, w / (1.0 + w)));
            let (m, w) = (l.mix(r, 0.5), ((1.0 + w) / 2.0).sqrt());
            cut(a, l, w, m, left - 1, out);
            cut(m, r, w, d, left - 1, out)
        }
        let mut out = vec![];
        cut(a, corner, if weight.is_finite() { weight.max(0.0) } else { 1.0 }, d, 4, &mut out);
        out
    }
    pub fn at(&self, t: f64) -> Pt {
        if self.line {
            return self.a.mix(self.d, t);
        }
        let u = 1.0 - t;
        self.a * (u * u * u) + self.b * (3.0 * u * u * t) + self.c * (3.0 * u * t * t) + self.d * (t * t * t)
    }
    /// Where it heads at `t`, one long.
    pub fn heading(&self, t: f64) -> Pt {
        if self.line {
            return (self.d - self.a).unit();
        }
        let u = 1.0 - t;
        let v = (self.b - self.a) * (u * u) + (self.c - self.b) * (2.0 * u * t) + (self.d - self.c) * (t * t);
        if v.len() > 1e-9 {
            return v.unit();
        }
        // A handle lies on its point: a little further, it has a way.
        if t < 0.5 { self.at(t + 1e-3) - self.at(t) } else { self.at(t) - self.at(t - 1e-3) }.unit()
    }
    pub fn halves(&self, t: f64) -> (Seg, Seg) {
        if self.line {
            let m = self.at(t);
            return (Seg::line(self.a, m), Seg::line(m, self.d));
        }
        let (ab, bc, cd) = (self.a.mix(self.b, t), self.b.mix(self.c, t), self.c.mix(self.d, t));
        let (l, r) = (ab.mix(bc, t), bc.mix(cd, t));
        let m = l.mix(r, t);
        (Seg::curve(self.a, ab, l, m), Seg::curve(m, r, cd, self.d))
    }
    /// What is between two places; backwards when the second comes first.
    pub fn part(&self, from: f64, to: f64) -> Seg {
        if to < from {
            return self.part(to, from).back();
        }
        if self.line {
            return Seg::line(self.at(from), self.at(to));
        }
        let rest = self.halves(from).1;
        rest.halves(if from >= 1.0 { 0.0 } else { (to - from) / (1.0 - from) }).0
    }
    pub fn back(&self) -> Seg {
        Seg { a: self.d, b: self.c, c: self.b, d: self.a, line: self.line }
    }
    pub fn through(&self, m: &Matrix) -> Seg {
        Seg { a: m.on(self.a), b: m.on(self.b), c: m.on(self.c), d: m.on(self.d), line: self.line }
    }
    /// The places where it turns back sideways or up and down, in order.
    pub(crate) fn bends(&self) -> Vec<f64> {
        let mut out = vec![];
        if self.line {
            return out;
        }
        for p in [|p: Pt| p.x, |p: Pt| p.y] {
            let (a, b, c, d) = (p(self.a), p(self.b), p(self.c), p(self.d));
            let (k2, k1, k0) = (d - 3.0 * c + 3.0 * b - a, 2.0 * (c - 2.0 * b + a), b - a);
            if k2.abs() < 1e-12 {
                if k1.abs() > 1e-12 {
                    out.push(-k0 / k1)
                }
                continue;
            }
            let q = k1 * k1 - 4.0 * k2 * k0;
            if q >= 0.0 {
                out.extend([(-k1 - q.sqrt()) / (2.0 * k2), (-k1 + q.sqrt()) / (2.0 * k2)])
            }
        }
        out.retain(|t| *t > 1e-6 && *t < 1.0 - 1e-6);
        out.sort_by(f64::total_cmp);
        out
    }
    /// The box of its handles: around the curve, not always tight.
    pub(crate) fn loose(&self) -> Bounds {
        [self.b, self.c, self.d].into_iter().fold(Bounds { min: self.a, max: self.a }, Bounds::with)
    }
    /// The place nearest to a point: how far along, and how far off.
    pub fn nearest(&self, p: Pt) -> (f64, f64) {
        if self.line {
            let v = self.d - self.a;
            let t = if v.dot(v) > 0.0 { ((p - self.a).dot(v) / v.dot(v)).clamp(0.0, 1.0) } else { 0.0 };
            return (t, self.at(t).dist(p));
        }
        const LOOKS: usize = 24;
        let mut best = (0..=LOOKS).map(|i| i as f64 / LOOKS as f64).map(|t| (t, self.at(t).dist(p))).fold((0.0, f64::INFINITY), |a, b| if b.1 < a.1 { b } else { a });
        let mut step = 1.0 / LOOKS as f64;
        while step > 1e-6 {
            step /= 2.0;
            for t in [best.0 - step, best.0 + step] {
                let t = t.clamp(0.0, 1.0);
                let far = self.at(t).dist(p);
                if far < best.1 {
                    best = (t, far)
                }
            }
        }
        best
    }
    /// How many straight steps stay within `near` of it.
    pub fn steps(&self, near: f64) -> usize {
        if self.line {
            return 1;
        }
        let bend = (self.a - self.b * 2.0 + self.c).len().max((self.b - self.c * 2.0 + self.d).len());
        (bend * 0.75 / near).sqrt().ceil().clamp(1.0, 200.0) as usize
    }
}

/// How far the handles of a quarter circle go, for a radius of one.
const ROUND: f64 = 0.552_284_749_8;

impl Loop {
    pub fn back(&self) -> Loop {
        Loop { segs: self.segs.iter().rev().map(Seg::back).collect(), closed: self.closed }
    }
    /// Through points, straight from one to the next.
    pub fn polygon(points: &[Pt]) -> Loop {
        let next = points.iter().cycle().skip(1);
        Loop { segs: points.iter().zip(next).map(|(a, b)| Seg::line(*a, *b)).collect(), closed: true }
    }
    /// The room inside; below zero when it goes counterclockwise.
    pub fn area(&self) -> f64 {
        let one = |s: &Seg| {
            let (a, b, c, d) = (s.a, s.b, s.c, s.d);
            (d.y - a.y) * (b.x + c.x) - (d.x - a.x) * (b.y + c.y) + b.y * (a.x - c.x) - b.x * (a.y - c.y) + d.y * (c.x + a.x / 3.0) - d.x * (c.y + a.y / 3.0)
        };
        self.segs.iter().map(one).sum::<f64>() * 0.15
    }
    fn run(&mut self, from: Pt, to: Pt) {
        if from.dist(to) > 1e-9 {
            self.segs.push(Seg::line(from, to))
        }
    }
    fn corner(&mut self, from: Pt, tip: Pt, to: Pt) {
        if from.dist(to) > 1e-9 {
            self.segs.push(Seg::curve(from, from.mix(tip, ROUND), to.mix(tip, ROUND), to))
        }
    }
}

impl Path {
    pub fn one(l: Loop) -> Path {
        Path { loops: vec![l] }
    }
    pub fn segs(&self) -> impl Iterator<Item = &Seg> {
        self.loops.iter().flat_map(|l| &l.segs)
    }
    pub fn is_empty(&self) -> bool {
        self.segs().next().is_none()
    }
    /// The box right around the curves; `None` for nothing.
    pub fn bounds(&self) -> Option<Bounds> {
        Bounds::of(self.segs().flat_map(|s| s.bends().into_iter().map(|t| s.at(t)).chain([s.a, s.d]).collect::<Vec<_>>()))
    }
    pub fn through(&self, m: &Matrix) -> Path {
        Path { loops: self.loops.iter().map(|l| Loop { segs: l.segs.iter().map(|s| s.through(m)).collect(), closed: l.closed }).collect() }
    }
    pub fn back(&self) -> Path {
        Path { loops: self.loops.iter().map(Loop::back).collect() }
    }
    /// The path as short straight lines, closed, never further than `near` from it.
    pub fn flat(&self, near: f64) -> Vec<(Pt, Pt)> {
        let mut out = vec![];
        for l in &self.loops {
            let (Some(first), Some(last)) = (l.segs.first(), l.segs.last()) else { continue };
            for s in &l.segs {
                let n = s.steps(near);
                out.extend((0..n).map(|i| (s.at(i as f64 / n as f64), s.at((i + 1) as f64 / n as f64))))
            }
            if last.d != first.a {
                out.push((last.d, first.a))
            }
        }
        out
    }
    /// Whether a point is inside.
    pub fn holds(&self, p: Pt) -> bool {
        inside_at(&self.flat(0.05), p.y).iter().any(|(a, b)| *a <= p.x && p.x < *b)
    }
    pub fn add(&mut self, o: Path) {
        self.loops.extend(o.loops)
    }

    /// A box with its corners rounded: top left, top right, bottom right, bottom left. Radii too large
    /// for a side shrink together, as in CSS.
    pub fn rounded(w: f64, h: f64, radii: [f64; 4]) -> Path {
        let k = [w, h, w, h].iter().enumerate().map(|(i, side)| side / (radii[i] + radii[(i + 1) % 4]).max(1e-12)).fold(1.0, f64::min);
        let [tl, tr, br, bl] = radii.map(|r| r * k);
        let mut l = Loop { closed: true, ..Loop::default() };
        l.run(pt(tl, 0.0), pt(w - tr, 0.0));
        l.corner(pt(w - tr, 0.0), pt(w, 0.0), pt(w, tr));
        l.run(pt(w, tr), pt(w, h - br));
        l.corner(pt(w, h - br), pt(w, h), pt(w - br, h));
        l.run(pt(w - br, h), pt(bl, h));
        l.corner(pt(bl, h), pt(0.0, h), pt(0.0, h - bl));
        l.run(pt(0.0, h - bl), pt(0.0, tl));
        l.corner(pt(0.0, tl), pt(0.0, 0.0), pt(tl, 0.0));
        Path::one(l)
    }
    pub fn ellipse(w: f64, h: f64) -> Path {
        let mut l = Loop { closed: true, ..Loop::default() };
        let (x, y) = (w / 2.0, h / 2.0);
        l.corner(pt(x, 0.0), pt(w, 0.0), pt(w, y));
        l.corner(pt(w, y), pt(w, h), pt(x, h));
        l.corner(pt(x, h), pt(0.0, h), pt(0.0, y));
        l.corner(pt(0.0, y), pt(0.0, 0.0), pt(x, 0.0));
        Path::one(l)
    }

    /// Reads what an SVG `d` says, as far as it can be read.
    pub fn read(d: &str) -> Path {
        Reader { s: d.as_bytes(), at: 0 }.path()
    }
    /// The `d` of an SVG path.
    pub fn write(&self) -> String {
        let mut out = String::new();
        for l in &self.loops {
            let Some(first) = l.segs.first() else { continue };
            out.push('M');
            say(&mut out, first.a);
            for (i, s) in l.segs.iter().enumerate() {
                match s.line {
                    // `Z` draws it.
                    true if l.closed && i + 1 == l.segs.len() => continue,
                    true => out.push('L'),
                    false => {
                        out.push('C');
                        say(&mut out, s.b);
                        say(&mut out, s.c)
                    }
                }
                say(&mut out, s.d)
            }
            if l.closed {
                out.push('Z')
            }
        }
        out
    }
}

/// What is inside straight lines at a height, as stretches from left to right.
pub fn inside_at(lines: &[(Pt, Pt)], y: f64) -> Vec<(f64, f64)> {
    let mut cuts: Vec<(f64, i32)> = lines.iter().filter(|(a, b)| (a.y <= y) != (b.y <= y)).map(|(a, b)| (a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y), if b.y > a.y { 1 } else { -1 })).collect();
    cuts.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut turns = 0;
    let mut out: Vec<(f64, f64)> = vec![];
    for w in cuts.windows(2) {
        turns += w[0].1;
        if turns != 0 {
            match out.last_mut() {
                Some(l) if l.1 == w[0].0 => l.1 = w[1].0,
                _ => out.push((w[0].0, w[1].0)),
            }
        }
    }
    out
}

/// The corners of a polygon in a box, or with `inner` those of a star, whose inner corners are that part
/// of the way out.
pub fn corners(w: f64, h: f64, count: usize, inner: Option<f64>) -> Vec<Pt> {
    let n = if inner.is_some() { count * 2 } else { count };
    (0..n)
        .map(|i| {
            let (s, c) = (std::f64::consts::TAU * i as f64 / n as f64).sin_cos();
            let r = inner.filter(|_| i % 2 == 1).unwrap_or(1.0);
            pt(w / 2.0 * (1.0 + s * r), h / 2.0 * (1.0 - c * r))
        })
        .collect()
}

/// Three decimals at most, which a screen never shows.
fn say(out: &mut String, p: Pt) {
    for v in [p.x, p.y] {
        if out.ends_with(|c: char| c.is_ascii_digit()) {
            out.push(' ')
        }
        let v = (v * 1000.0).round() / 1000.0;
        let _ = write!(out, "{}", if v == 0.0 { 0.0 } else { v });
    }
}

struct Reader<'a> {
    s: &'a [u8],
    at: usize,
}
impl Reader<'_> {
    fn peek(&mut self) -> Option<u8> {
        while self.s.get(self.at).is_some_and(|c| c.is_ascii_whitespace() || *c == b',') {
            self.at += 1
        }
        self.s.get(self.at).copied()
    }
    fn has_number(&mut self) -> bool {
        self.peek().is_some_and(|c| c.is_ascii_digit() || matches!(c, b'-' | b'+' | b'.'))
    }
    fn number(&mut self) -> Option<f64> {
        if !self.has_number() {
            return None;
        }
        let from = self.at;
        let (mut dot, mut exp) = (false, false);
        while let Some(c) = self.s.get(self.at) {
            match c {
                b'0'..=b'9' => {}
                b'-' | b'+' if self.at == from || matches!(self.s[self.at - 1], b'e' | b'E') => {}
                b'.' if !dot && !exp => dot = true,
                b'e' | b'E' if !exp && self.at > from => exp = true,
                _ => break,
            }
            self.at += 1
        }
        std::str::from_utf8(&self.s[from..self.at]).ok()?.parse().ok().filter(|n: &f64| n.is_finite())
    }
    /// It may touch what follows: `a1 1 0 01.5.5`.
    fn flag(&mut self) -> Option<bool> {
        let c = self.peek()?;
        self.at += 1;
        matches!(c, b'0' | b'1').then_some(c == b'1')
    }
    fn point(&mut self, from: Pt) -> Option<Pt> {
        Some(from + Pt { x: self.number()?, y: self.number()? })
    }
    fn path(mut self) -> Path {
        let (mut out, mut now) = (Path::default(), Loop::default());
        // `pull` is the last handle, which a smooth curve mirrors; `was` what drew it.
        let (mut at, mut start, mut pull, mut was) = (Pt::default(), Pt::default(), Pt::default(), 0u8);
        let mut c = 0u8;
        while let Some(next) = self.peek() {
            if !self.has_number() {
                c = next;
                self.at += 1
            }
            let big = c.to_ascii_uppercase();
            let from = if c.is_ascii_lowercase() { at } else { Pt::default() };
            let a = at;
            // What cannot be read ends the drawing there, as SVG asks.
            let read = (|| {
                match big {
                    b'M' => {
                        let to = self.point(from)?;
                        if !now.segs.is_empty() {
                            out.loops.push(std::mem::take(&mut now))
                        }
                        (at, start) = (to, to);
                        // More points are lines.
                        c = if c == b'm' { b'l' } else { b'L' }
                    }
                    b'L' => {
                        at = self.point(from)?;
                        now.segs.push(Seg::line(a, at))
                    }
                    b'H' => {
                        at.x = from.x + self.number()?;
                        now.segs.push(Seg::line(a, at))
                    }
                    b'V' => {
                        at.y = from.y + self.number()?;
                        now.segs.push(Seg::line(a, at))
                    }
                    b'C' | b'S' => {
                        let b = match big {
                            b'C' => self.point(from)?,
                            _ if matches!(was, b'C' | b'S') => a * 2.0 - pull,
                            _ => a,
                        };
                        pull = self.point(from)?;
                        at = self.point(from)?;
                        now.segs.push(Seg::curve(a, b, pull, at))
                    }
                    b'Q' | b'T' => {
                        pull = match big {
                            b'Q' => self.point(from)?,
                            _ if matches!(was, b'Q' | b'T') => a * 2.0 - pull,
                            _ => a,
                        };
                        at = self.point(from)?;
                        now.segs.push(Seg::curve(a, a.mix(pull, 2.0 / 3.0), at.mix(pull, 2.0 / 3.0), at))
                    }
                    b'A' => {
                        let (rx, ry, turn) = (self.number()?, self.number()?, self.number()?);
                        let (large, sweep) = (self.flag()?, self.flag()?);
                        at = self.point(from)?;
                        arc(&mut now.segs, a, at, (rx.abs(), ry.abs()), turn, large, sweep)
                    }
                    b'Z' => {
                        if at.dist(start) > 1e-6 {
                            now.segs.push(Seg::line(at, start))
                        }
                        if !now.segs.is_empty() {
                            now.closed = true;
                            out.loops.push(std::mem::take(&mut now))
                        }
                        at = start;
                        // Nothing may follow without a letter.
                        c = 0
                    }
                    _ => return None,
                }
                Some(())
            })();
            if read.is_none() {
                break;
            }
            was = big
        }
        if !now.segs.is_empty() {
            out.loops.push(now)
        }
        out
    }
}

/// A part of an ellipse, as curves of a quarter at most (SVG 2, B.2.4).
fn arc(out: &mut Vec<Seg>, a: Pt, b: Pt, r: (f64, f64), turn: f64, large: bool, sweep: bool) {
    if a.dist(b) < 1e-12 {
        return;
    }
    if r.0 < 1e-12 || r.1 < 1e-12 {
        return out.push(Seg::line(a, b));
    }
    let bent = Matrix::turn(turn);
    let half = Matrix::turn(-turn).on((a - b) * 0.5);
    // Too small to reach, it grows until it does.
    let grow = (half.x / r.0).hypot(half.y / r.1).max(1.0);
    let r = pt(r.0 * grow, r.1 * grow);
    // From here on the ellipse is a circle of one.
    let q = pt(half.x / r.x, half.y / r.y);
    let k = (1.0 / q.dot(q) - 1.0).max(0.0).sqrt() * if large == sweep { -1.0 } else { 1.0 };
    let o = pt(k * q.y, -k * q.x);
    let (from, to) = ((q - o).y.atan2((q - o).x), (-q - o).y.atan2((-q - o).x));
    let mut by = to - from;
    if sweep && by < 0.0 {
        by += std::f64::consts::TAU
    } else if !sweep && by > 0.0 {
        by -= std::f64::consts::TAU
    }
    let mid = a.mix(b, 0.5);
    let m = Matrix::moved(mid.x, mid.y) * bent * Matrix::scale(r.x, r.y) * Matrix::moved(o.x, o.y);
    let n = (by.abs() / std::f64::consts::FRAC_PI_2 - 1e-9).ceil().max(1.0) as usize;
    let step = by / n as f64;
    let pull = 4.0 / 3.0 * (step / 4.0).tan();
    let mut at = a;
    for i in 0..n {
        let (s0, c0) = (from + step * i as f64).sin_cos();
        let (s1, c1) = (from + step * (i + 1) as f64).sin_cos();
        let end = if i + 1 == n { b } else { m.on(pt(c1, s1)) };
        out.push(Seg::curve(at, m.on(pt(c0 - pull * s0, s0 + pull * c0)), m.on(pt(c1 + pull * s1, s1 - pull * c1)), end));
        at = end
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_reads_and_writes_itself() {
        assert_eq!(Path::read("M0 0L10 0L10 10Z").write(), "M0 0L10 0L10 10Z");
        assert_eq!(Path::read("m1,1 h9 v9 h-9 z").write(), "M1 1L10 1L10 10L1 10Z");
        assert_eq!(Path::read("m1 1 2 2-3.5.5").write(), "M1 1L3 3L-0.5 3.5");
        assert_eq!(Path::read("M0 0C1 1 2 1 3 0S5-1 6 0").loops[0].segs[1].b, pt(4.0, -1.0));
        assert_eq!(Path::read("M0 0L-1.00004-0.00001").write(), "M0 0L-1 0");
        let half = Path::read("M0 5a5 5 0 0110 0").bounds().unwrap();
        assert!(half.min.y.abs() < 0.01 && (half.max.x - 10.0).abs() < 0.01);
    }
    #[test]
    fn a_drawing_that_is_wrong_stops_where_it_is() {
        for (d, good) in [("M0 0L5 5L6", "M0 0L5 5"), ("5 5", ""), ("M0 0L1 1ZL", "M0 0L1 1Z"), ("M0 0L1e999 2", ""), ("M0 0L1 1é", "M0 0L1 1"), ("L", ""), ("M1 1A3 3 0 2 1 5 5", "")] {
            assert_eq!(Path::read(d).write(), good, "{d}")
        }
    }
    #[test]
    fn corners_too_large_shrink_together() {
        assert_eq!(Path::rounded(10.0, 20.0, [50.0; 4]).segs().filter(|s| !s.line).count(), 4);
        assert_eq!(Path::rounded(10.0, 10.0, [0.0; 4]).write(), "M0 0L10 0L10 10L0 10Z");
        let star = corners(100.0, 100.0, 5, Some(0.4));
        assert!(star.len() == 10 && star[0] == pt(50.0, 0.0) && star[1].dist(pt(50.0, 50.0)) < 20.01)
    }
    #[test]
    fn a_piece_of_an_ellipse_stays_on_it() {
        // A circle of 100, for turns of 20 to 170 degrees.
        for deg in [20.0f64, 90.0, 120.0, 170.0] {
            let half = deg.to_radians() / 2.0;
            let on = |t: f64| pt(100.0 * t.cos(), 100.0 * t.sin());
            let all = Seg::bow(on(-half), pt(100.0 / half.cos(), 0.0), half.cos(), on(half));
            assert!(all[0].a.dist(on(-half)) < 1e-9 && all[all.len() - 1].d.dist(on(half)) < 1e-9);
            assert!(all.windows(2).all(|w| w[0].d == w[1].a));
            for s in &all {
                for i in 0..=20 {
                    assert!((s.at(f64::from(i) / 20.0).dist(pt(0.0, 0.0)) - 100.0).abs() < 0.03, "{deg}")
                }
            }
        }
    }
    #[test]
    fn the_nearest_place_is_found() {
        let s = Seg::curve(pt(0.0, 0.0), pt(0.0, 50.0), pt(100.0, 50.0), pt(100.0, 0.0));
        let (t, far) = s.nearest(pt(50.0, 40.0));
        assert!((t - 0.5).abs() < 1e-3 && (far - 2.5).abs() < 1e-3)
    }
}
