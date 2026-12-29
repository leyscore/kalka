//! Strokes: outline of a thick stroke, in curves, and hairline of one pixel or less.
//! Same choices as Chromium: tolerance of a quarter pixel, identical joins and caps.
use crate::maths::Maths;
use crate::fonts::Seg;
use crate::geom::*;
use crate::raster::{Mask, Path};
use crate::stroke::Stroke;

type P = (f32, f32);
fn add(a: P, b: P, k: f32) -> P {
    (a.0 + b.0 * k, a.1 + b.1 * k)
}
fn sub(a: P, b: P) -> P {
    (a.0 - b.0, a.1 - b.1)
}
fn dot(a: P, b: P) -> f32 {
    a.0 * b.0 + a.1 * b.1
}
fn cross(a: P, b: P) -> f32 {
    a.0 * b.1 - a.1 * b.0
}
fn far2(a: P, b: P) -> f32 {
    let d = sub(a, b);
    dot(d, d)
}
fn unit(a: P) -> Option<P> {
    let l = a.0.hypot_(a.1);
    (l > 1e-12 && l.is_finite()).then(|| (a.0 / l, a.1 / l))
}
fn mix(a: P, b: P, t: f32) -> P {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

const K: f32 = 0.552_284_8;
pub const W: f32 = std::f32::consts::FRAC_1_SQRT_2;
/// Corner of a quarter ellipse written as a cubic.
pub fn corner(c: P, q: P, r: P, e: P) -> Option<P> {
    let (u, v) = (add(c, sub(q, c), 1.0 / K), add(e, sub(r, e), 1.0 / K));
    let tol = 1e-4 * (1.0 + (e.0 - c.0).abs() + (e.1 - c.1).abs() + 0.01 * (c.0.abs() + c.1.abs()));
    ((u.0 - v.0).abs() + (u.1 - v.1).abs() < tol).then_some(u)
}
/// Arc of an ellipse in quadratic curves, within a quarter pixel.
pub fn arc(a: P, p: P, w: f32, e: P, mut f: impl FnMut(P, P, P)) {
    let d = ((a.0 - 2.0 * p.0 + e.0).hypot_(a.1 - 2.0 * p.1 + e.1)) * if w == W { 0.042_893_22 } else { (w - 1.0).abs() / (4.0 * (w + 1.0)) };
    if w != W {
        let mut n = 0;
        let mut err = d;
        while err > 0.25 && n < 5 {
            err /= 4.0;
            n += 1
        }
        return halve(a, p, w, e, n, &mut f);
    }
    let (mut n, mut err) = (1, d);
    while err > 0.25 && n < 32 {
        err /= 4.0;
        n *= 2
    }
    let c = (a.0 + e.0 - p.0, a.1 + e.1 - p.1);
    let at = |t: f32, z: f32| {
        let (s, k) = (t * std::f32::consts::FRAC_PI_2).sin_cos_();
        add(add(c, sub(a, c), k * z), sub(e, c), s * z)
    };
    let z = 1.0 / (std::f32::consts::FRAC_PI_4 / n as f32).cos_();
    let mut o = a;
    for i in 0..n {
        let v = if i + 1 == n { e } else { at((i + 1) as f32 / n as f32, 1.0) };
        let q = if n == 1 { p } else { at((i as f32 + 0.5) / n as f32, z) };
        f(o, q, v);
        o = v
    }
}

/// Cuts an arc in two as many times as requested.
fn halve(a: P, p: P, w: f32, e: P, n: u32, f: &mut impl FnMut(P, P, P)) {
    if n == 0 {
        return f(a, p, e);
    }
    let k = 1.0 / (1.0 + w);
    let (u, v) = (((a.0 + p.0 * w) * k, (a.1 + p.1 * w) * k), ((e.0 + p.0 * w) * k, (e.1 + p.1 * w) * k));
    let (m, w) = (mix(u, v, 0.5), (0.5 + w * 0.5).sqrt());
    halve(a, u, w, m, n - 1, f);
    halve(m, v, w, e, n - 1, f)
}
/// Points along an arc, within `tol`.
pub fn bow(a: P, p: P, w: f32, e: P, tol: f32, mut f: impl FnMut(P)) {
    let d = (a.0 - 2.0 * p.0 + e.0).abs().max((a.1 - 2.0 * p.1 + e.1).abs());
    let n = ((d / tol.max(1e-6) * 0.25).sqrt().ceil() as i32).clamp(1, 200);
    let c = Cv::A([a, p, e], w);
    for i in 1..=n {
        f(if i == n { e } else { c.at(i as f32 / n as f32).0 })
    }
}

#[derive(Clone, Copy)]
enum Cv {
    L(P, P),
    Q([P; 3]),
    C([P; 4]),
    /// Arc of an ellipse: start, corner, end, and its weight
    A([P; 3], f32),
}
impl Cv {
    /// Point and direction, not normalised.
    fn at(&self, t: f32) -> (P, P) {
        let u = 1.0 - t;
        match self {
            Cv::L(a, b) => (mix(*a, *b, t), sub(*b, *a)),
            Cv::Q([a, q, e]) => {
                let d = sub(mix(*q, *e, t), mix(*a, *q, t));
                (mix(mix(*a, *q, t), mix(*q, *e, t), t), if d == (0.0, 0.0) { sub(*e, *a) } else { d })
            }
            Cv::C([a, q, r, e]) => {
                let (x, y, z) = (mix(*a, *q, t), mix(*q, *r, t), mix(*r, *e, t));
                let (v, w) = (mix(x, y, t), mix(y, z, t));
                let mut d = sub(w, v);
                if d.0.abs() + d.1.abs() < 1e-9 {
                    d = if t < 0.5 { sub(*r, *a) } else { sub(*e, *q) };
                    if d == (0.0, 0.0) {
                        d = sub(*e, *a)
                    }
                }
                (mix(v, w, t), d)
            }
            Cv::A([a, p, e], w) => {
                let w = *w;
                let (i, j, k) = (u * u, 2.0 * w * t * u, t * t);
                let s = i + j + k;
                let v = ((a.0 * i + p.0 * j + e.0 * k) / s, (a.1 * i + p.1 * j + e.1 * k) / s);
                let (g, h) = (sub(*e, *a), sub(*p, *a));
                let c = (h.0 * w, h.1 * w);
                let d = |g: f32, c: f32| (g * (w - 1.0) * t + (g - 2.0 * c)) * t + c;
                (v, (d(g.0, c.0), d(g.1, c.1)))
            }
        }
    }
    /// Curve folded onto a straight line: its turning points.
    fn flat(&self) -> Option<Vec<P>> {
        let (v, slop): (&[P], f32) = match self {
            Cv::L(..) => return Some(vec![]),
            Cv::Q(v) | Cv::A(v, _) => (v, 5e-6),
            Cv::C(v) => (v, 1e-5),
        };
        let (mut a, mut b, mut m) = (0, 0, -1.0);
        for i in 0..v.len() {
            for j in i + 1..v.len() {
                let d = sub(v[i], v[j]);
                let d = d.0.abs().max(d.1.abs());
                if d > m {
                    (a, b, m) = (i, j, d)
                }
            }
        }
        if m <= 0.0 {
            return Some(vec![]);
        }
        let near = |p: P| {
            let d = sub(v[b], v[a]);
            let t = dot(sub(p, v[a]), d) / dot(d, d);
            far2(p, if (0.0..=1.0).contains(&t) { mix(v[a], v[b], t) } else { v[a] }) <= slop * m * m
        };
        if !(0..v.len()).all(|i| i == a || i == b || near(v[i])) {
            return None;
        }
        // Along the line, the curve turns back where its speed vanishes
        let d = sub(v[b], v[a]);
        let mut out = vec![];
        let mut last = dot(self.at(0.0).1, d);
        for i in 1..=64 {
            let t = i as f32 / 64.0;
            let s = dot(self.at(t).1, d);
            if s * last < 0.0 {
                out.push(self.at(t - 0.5 / 64.0).0)
            }
            if s != 0.0 {
                last = s
            }
        }
        Some(out)
    }
}
/// Piece of a curve, between two times.
#[derive(Clone, Copy)]
struct Bit {
    c: Cv,
    a: f32,
    b: f32,
}
impl Bit {
    fn all(c: Cv) -> Bit {
        Bit { c, a: 0.0, b: 1.0 }
    }
    fn from(&self) -> P {
        self.c.at(self.a).0
    }
    fn to(&self) -> P {
        self.c.at(self.b).0
    }
}
struct Run {
    from: P,
    v: Vec<Bit>,
    closed: bool,
}
/// Splits a path into outlines.
fn runs(p: &Path) -> Vec<Run> {
    let mut o: Vec<Run> = vec![];
    let (mut s, mut c, mut open) = ((0.0, 0.0), (0.0, 0.0), false);
    for g in p {
        let from = c;
        let fresh = c != s || !open;
        let mut put = |b: Cv, e: P| {
            if !open {
                o.push(Run { from, v: vec![], closed: false });
                open = true
            }
            o.last_mut().unwrap().v.push(Bit::all(b));
            c = e
        };
        match *g {
            Seg::M(x, y) => {
                (s, c, open) = ((x, y), (x, y), false)
            }
            Seg::L(x, y) => put(Cv::L(from, (x, y)), (x, y)),
            Seg::Q(a, b, x, y) => put(Cv::Q([from, (a, b), (x, y)]), (x, y)),
            Seg::K(a, b, w, x, y) => put(Cv::A([from, (a, b), (x, y)], w), (x, y)),
            Seg::C(a, b, d, f, x, y) => {
                let (q, r, e) = ((a, b), (d, f), (x, y));
                put(corner(from, q, r, e).map_or(Cv::C([from, q, r, e]), |k| Cv::A([from, k, e], W)), e)
            }
            Seg::Z => {
                if fresh {
                    put(Cv::L(from, s), s)
                }
                o.last_mut().unwrap().closed = true;
                open = false;
                c = s
            }
        }
    }
    o
}

/// Times where to cut a curve so that its chords follow it.
fn chords(c: &Cv, a: f32, b: f32, tol: f32, deep: u32, o: &mut Vec<f32>) {
    let (p, q) = (c.at(a).0, c.at(b).0);
    let off = |v: P, w: P| (v.0 - w.0).abs().max((v.1 - w.1).abs()) > tol;
    let bent = match c {
        Cv::L(..) => false,
        Cv::C(_) => {
            let (d, e) = (c.at(a).1, c.at(b).1);
            off(add(p, d, b - a), mix(p, q, 1.0 / 3.0)) || off(add(q, e, a - b), mix(p, q, 2.0 / 3.0))
        }
        _ => off(c.at((a + b) / 2.0).0, mix(p, q, 0.5)),
    };
    if bent && deep < 10 {
        let m = (a + b) / 2.0;
        chords(c, a, m, tol, deep + 1, o);
        chords(c, m, b, tol, deep + 1, o)
    } else {
        o.push(b)
    }
}
/// Cuts the outlines into dashes.
fn dashes(l: Vec<Run>, d: &[f32], off: f32, scale: f32) -> Vec<Run> {
    let sum: f32 = d.iter().sum();
    if sum <= 0.0 || !sum.is_finite() {
        return l;
    }
    let n = d.len();
    let mut out: Vec<Run> = vec![];
    for r in l {
        let mut o = off.rem_euclid(sum * if n % 2 == 1 { 2.0 } else { 1.0 });
        let mut i = 0;
        while o > 0.0 && o >= d[i % n] && i < 100_000 {
            o -= d[i % n];
            i += 1
        }
        let mut left = d[i % n] - o;
        let first_on = i % 2 == 0;
        let from = out.len();
        let start = |p: P| Run { from: p, v: vec![], closed: false };
        let mut cur = first_on.then(|| start(r.from));
        for b in &r.v {
            // Cumulated lengths along the curve, measured by chords within half a pixel
            let mut ts = vec![0f32];
            chords(&b.c, 0.0, 1.0, 0.5 / scale, 0, &mut ts);
            let m = ts.len() - 1;
            let mut len = vec![0f32];
            let mut p = b.from();
            for k in 1..=m {
                let q = b.c.at(ts[k]).0;
                len.push(len[k - 1] + far2(p, q).sqrt());
                p = q
            }
            let l = len[m];
            if l <= 0.0 {
                continue;
            }
            let when = |s: f32| {
                let k = len.partition_point(|v| *v <= s).clamp(1, m);
                let z = len[k] - len[k - 1];
                ts[k - 1] + (ts[k] - ts[k - 1]) * if z > 0.0 { (s - len[k - 1]) / z } else { 0.0 }
            };
            let (mut s, mut t) = (0f32, 0f32);
            while l - s > left {
                s += left;
                let e = when(s);
                match cur.take() {
                    Some(mut c) => {
                        // A point keeps the direction of the stroke for its caps
                        c.v.push(Bit { c: b.c, a: t, b: if e > t || !c.v.is_empty() { e } else { t + 1e-3 / l } });
                        out.push(c)
                    }
                    None => cur = Some(start(b.c.at(e).0)),
                }
                t = e;
                i += 1;
                left = d[i % n];
                if out.len() > 200_000 {
                    return out;
                }
            }
            left -= l - s;
            if let Some(c) = &mut cur {
                c.v.push(Bit { c: b.c, a: t, b: 1.0 })
            }
        }
        if let Some(mut c) = cur.filter(|c| !c.v.is_empty()) {
            if r.closed && first_on && out.len() > from {
                // The last dash joins the first
                c.v.extend(out.remove(from).v)
            }
            out.push(c)
        }
    }
    out
}

/// Parallel curve under construction.
#[derive(Clone, Copy)]
struct Side {
    p: [P; 3],
    /// Directions at both ends
    s: P,
    e: P,
    a: f32,
    b: f32,
}
enum Fit {
    Cut,
    Line { back: bool },
    Quad,
}
struct Pen {
    r: f32,
    /// Allowed deviation
    tol: f32,
    join: u8,
    inv: f32,
    /// Outer and inner sides
    o: Path,
    n: Path,
    last: Option<(P, bool)>,
    first: Option<P>,
    at: P,
}
fn end(p: &[Seg]) -> P {
    match p.last() {
        Some(Seg::M(x, y) | Seg::L(x, y) | Seg::Q(_, _, x, y) | Seg::C(_, _, _, _, x, y) | Seg::K(_, _, _, x, y)) => (*x, *y),
        _ => (0.0, 0.0),
    }
}
fn l_to(p: &mut Path, v: P) {
    p.push(Seg::L(v.0, v.1))
}
fn set_end(p: &mut Path, v: P) {
    if let Some(Seg::M(x, y) | Seg::L(x, y) | Seg::Q(_, _, x, y) | Seg::C(_, _, _, _, x, y) | Seg::K(_, _, _, x, y)) = p.last_mut() {
        (*x, *y) = v
    }
}
/// Arc of a circle of centre `c` and radius `r`, from direction `a` to direction `b`.
fn round(o: &mut Path, c: P, r: f32, a: P, b: P, tol: f32) {
    let side = cross(a, b).signum();
    let turn = |v: P| (-v.1 * side, v.0 * side);
    let mut u = a;
    let mut ang = cross(a, b).abs().atan2_(dot(a, b));
    while ang >= std::f32::consts::FRAC_PI_2 - 1e-4 {
        let v = turn(u);
        let (p, q) = (add(c, u, r), add(c, v, r));
        let k = add(p, v, r);
        let (x, y) = (mix(p, k, K), mix(q, k, K));
        o.push(Seg::C(x.0, x.1, y.0, y.1, q.0, q.1));
        u = v;
        ang -= std::f32::consts::FRAC_PI_2
    }
    if ang > 1e-4 {
        let w = (ang / 2.0).cos_();
        let mut n = 1;
        let mut err = 2.0 * r * (1.0 / w - w) * (1.0 - w) / (4.0 * (1.0 + w));
        while err > tol && n < 32 {
            err /= 4.0;
            n *= 2
        }
        let v = turn(u);
        let at = |t: f32, z: f32| {
            let (s, k) = (t * ang).sin_cos_();
            add(add(c, u, r * k * z), v, r * s * z)
        };
        let z = 1.0 / (ang / 2.0 / n as f32).cos_();
        for i in 0..n {
            let q = at((i as f32 + 0.5) / n as f32, z);
            let e = if i + 1 == n { add(c, b, r) } else { at((i + 1) as f32 / n as f32, 1.0) };
            o.push(Seg::Q(q.0, q.1, e.0, e.1))
        }
    }
}

impl Pen {
    /// Perpendicular of a normalised direction, outwards.
    fn nor(u: P) -> P {
        (u.1, -u.0)
    }
    fn joint(&mut self, n: P, line: bool, how: u8) {
        let Some((was, was_line)) = self.last else {
            let (a, b) = (add(self.at, n, self.r), add(self.at, n, -self.r));
            self.o.push(Seg::M(a.0, a.1));
            self.n.push(Seg::M(b.0, b.1));
            self.first = Some(n);
            return;
        };
        let (c, r) = (self.at, self.r);
        let d = dot(was, n);
        let same = (1.0 - d).abs() <= 1.0 / 4096.0;
        if same && how != 2 {
            return;
        }
        let cw = cross(was, n) > 0.0;
        let (o, i, f) = if cw { (&mut self.o, &mut self.n, 1.0) } else { (&mut self.n, &mut self.o, -1.0) };
        let (a, b) = ((was.0 * f, was.1 * f), (n.0 * f, n.1 * f));
        let out = add(c, b, r);
        match how {
            1 => round(o, c, r, a, b, self.tol),
            0 if (1.0 + d).abs() > 1.0 / 4096.0 && ((1.0 + d) / 2.0).sqrt() >= self.inv => {
                let half = ((1.0 + d) / 2.0).sqrt();
                let m = if d < 0.0 {
                    let v = (b.1 - a.1, a.0 - b.0);
                    if cw { v } else { (-v.0, -v.1) }
                } else {
                    (a.0 + b.0, a.1 + b.1)
                };
                let m = unit(m).unwrap_or(b);
                let tip = add(c, m, r / half);
                if was_line { set_end(o, tip) } else { l_to(o, tip) }
                if !line {
                    l_to(o, out)
                }
            }
            _ => l_to(o, out),
        }
        // The inner side goes back through the vertex
        l_to(i, c);
        l_to(i, add(c, b, -r))
    }
    fn line(&mut self, e: P, how: u8) {
        let Some(u) = unit(sub(e, self.at)) else { return };
        let n = Self::nor(u);
        self.joint(n, true, how);
        l_to(&mut self.o, add(e, n, self.r));
        l_to(&mut self.n, add(e, n, -self.r));
        self.last = Some((n, true));
        self.at = e
    }
    fn bit(&mut self, b: &Bit) {
        if let Cv::L(..) = b.c {
            return self.line(b.to(), self.join);
        }
        if let Some(v) = b.c.flat() {
            let mut how = self.join;
            for p in v {
                self.line(p, how);
                how = 1
            }
            return self.line(b.to(), how);
        }
        let (s, e) = (b.c.at(b.a).1, b.c.at(b.b).1);
        let (Some(s), Some(e)) = (unit(s), unit(e)) else { return self.line(b.to(), self.join) };
        self.joint(Self::nor(s), false, self.join);
        let mut ts = vec![b.a];
        if let Cv::C([p, q, r, z]) = b.c {
            // Inflection points
            let (i, j, k) = (sub(q, p), (r.0 - 2.0 * q.0 + p.0, r.1 - 2.0 * q.1 + p.1), (z.0 + 3.0 * (q.0 - r.0) - p.0, z.1 + 3.0 * (q.1 - r.1) - p.1));
            let (x, y, w) = (cross(j, k), cross(i, k), cross(i, j));
            let mut v = if x.abs() < 1e-9 {
                vec![-w / y]
            } else {
                let d = y * y - 4.0 * x * w;
                if d < 0.0 { vec![] } else { vec![(-y - d.sqrt()) / (2.0 * x), (-y + d.sqrt()) / (2.0 * x)] }
            };
            v.sort_by(f32::total_cmp);
            ts.extend(v.into_iter().filter(|t| *t > b.a.max(1e-6) && *t < b.b.min(1.0 - 1e-6)))
        }
        ts.push(b.b);
        for w in ts.windows(2) {
            for f in [1.0, -1.0] {
                let (s, e) = (self.ray(&b.c, w[0], f), self.ray(&b.c, w[1], f));
                let q = Side { p: [s.0, s.0, e.0], s: s.1, e: e.1, a: w[0], b: w[1] };
                let mut o = std::mem::take(if f > 0.0 { &mut self.o } else { &mut self.n });
                let mut met = !matches!(b.c, Cv::C(_));
                self.side(&b.c, q, f, 0, &mut met, &mut o);
                *(if f > 0.0 { &mut self.o } else { &mut self.n }) = o
            }
        }
        self.last = Some((Self::nor(e), false));
        self.at = b.to()
    }
    /// Point shifted to one side of the curve, and direction.
    fn ray(&self, c: &Cv, t: f32, f: f32) -> (P, P) {
        let (p, d) = c.at(t);
        let u = unit(d).unwrap_or((1.0, 0.0));
        (add(p, Self::nor(u), f * self.r), (u.0 * self.r, u.1 * self.r))
    }
    /// Do the tangents of both ends give a quadratic curve?
    fn meet(&self, q: &mut Side) -> Fit {
        let d = cross(q.s, q.e);
        let back = dot(q.s, q.e) < 0.0;
        if d == 0.0 || !d.is_finite() {
            return Fit::Line { back };
        }
        let g = sub(q.p[0], q.p[2]);
        let (x, y) = (cross(q.e, g), cross(q.s, g));
        if (x >= 0.0) == (y >= 0.0) {
            let near = |p: P, o: P, u: P| {
                let t = dot(u, sub(p, o)) / dot(u, u);
                far2(p, if (0.0..=1.0).contains(&t) { add(o, u, t) } else { o })
            };
            if near(q.p[0], q.p[2], q.e).max(near(q.p[2], q.p[0], q.s)) <= self.tol * self.tol {
                return Fit::Line { back: false };
            }
            return Fit::Cut;
        }
        let k = x / d;
        if k <= k - 1.0 {
            return Fit::Line { back };
        }
        q.p[1] = add(q.p[0], q.s, k);
        Fit::Quad
    }
    /// Does the quadratic curve follow the true parallel closely enough?
    fn close(&self, c: &Cv, q: &Side, f: f32) -> bool {
        let v = &q.p;
        let t = (q.a + q.b) / 2.0;
        let (on, mid) = (self.ray(c, t, f).0, c.at(t).0);
        let at = |t: f32| mix(mix(v[0], v[1], t), mix(v[1], v[2], t), t);
        let sharp = || {
            let (a, b) = (sub(v[1], v[0]), sub(v[1], v[2]));
            // A right angle, up to the blur of computations, does not count
            dot(a, b) > 1e-5 * (dot(a, a) + dot(b, b))
        };
        let tol = self.tol;
        if far2(on, at(0.5)) <= tol * tol {
            return !sharp();
        }
        let (lx, hx) = (v[0].0.min(v[1].0).min(v[2].0), v[0].0.max(v[1].0).max(v[2].0));
        let (ly, hy) = (v[0].1.min(v[1].1).min(v[2].1), v[0].1.max(v[1].1).max(v[2].1));
        if on.0 + tol < lx || on.0 - tol > hx || on.1 + tol < ly || on.1 - tol > hy {
            return false;
        }
        // Perpendicular ray in the middle: where does it cut the quadratic curve?
        let d = sub(mid, on);
        let [i, j, k] = v.map(|p| cross(d, sub(p, on)));
        let (x, y) = (k - 2.0 * j + i, 2.0 * (j - i));
        let r = if x.abs() < 1e-12 {
            vec![-i / y]
        } else {
            let e = y * y - 4.0 * x * i;
            if e < 0.0 { vec![] } else { vec![(-y - e.sqrt()) / (2.0 * x), (-y + e.sqrt()) / (2.0 * x)] }
        };
        let r: Vec<f32> = r.into_iter().filter(|t| *t > 0.0 && *t < 1.0).collect();
        if r.len() != 1 {
            return false;
        }
        let e = tol * (1.0 - (r[0] - 0.5).abs() * 2.0);
        far2(on, at(r[0])) <= e * e && !sharp()
    }
    fn side(&self, c: &Cv, mut q: Side, f: f32, deep: u32, met: &mut bool, o: &mut Path) {
        if !*met {
            // Cubic: first reduce until the tangents cross
            let k = self.meet(&mut q);
            if let Fit::Quad = k {
                *met = true
            } else if matches!(k, Fit::Line { .. }) || far2(q.p[0], q.p[2]) <= self.tol * self.tol {
                let m = self.ray(c, (q.a + q.b) / 2.0, f).0;
                let d = sub(q.p[2], q.p[0]);
                let t = dot(d, sub(m, q.p[0])) / dot(d, d);
                if far2(m, if (0.0..=1.0).contains(&t) { mix(q.p[0], q.p[2], t) } else { q.p[0] }) < self.tol * self.tol {
                    return l_to(o, q.p[2]);
                }
            }
        }
        if *met {
            match self.meet(&mut q) {
                Fit::Quad if self.close(c, &q, f) => return o.push(Seg::Q(q.p[1].0, q.p[1].1, q.p[2].0, q.p[2].1)),
                Fit::Line { back } if !back || !matches!(c, Cv::C(_)) => return l_to(o, q.p[2]),
                _ => {}
            }
        }
        let t = (q.a + q.b) / 2.0;
        if deep > 12 || !(q.a < t && t < q.b) {
            return l_to(o, q.p[2]);
        }
        let m = self.ray(c, t, f);
        self.side(c, Side { p: [q.p[0], q.p[0], m.0], s: q.s, e: m.1, a: q.a, b: t }, f, deep + 1, met, o);
        self.side(c, Side { p: [m.0, m.0, q.p[2]], s: m.1, e: q.e, a: t, b: q.b }, f, deep + 1, met, o)
    }
    /// Adds the inner side backwards.
    fn back(&mut self) {
        let n = std::mem::take(&mut self.n);
        for i in (1..n.len()).rev() {
            let e = end(&n[..i]);
            self.o.push(match n[i] {
                Seg::Q(a, b, ..) => Seg::Q(a, b, e.0, e.1),
                Seg::C(a, b, c, d, ..) => Seg::C(c, d, a, b, e.0, e.1),
                _ => Seg::L(e.0, e.1),
            })
        }
    }
    /// Cap of the stroke, around `c`, leaving along the perpendicular `n`.
    fn cap(&mut self, how: u8, c: P, n: P, stop: P, line: bool) {
        let u = (-n.1, n.0);
        match how {
            1 => {
                let m = (-n.0, -n.1);
                round(&mut self.o, c, self.r, n, u, self.tol);
                round(&mut self.o, c, self.r, u, m, self.tol)
            }
            2 => {
                let f = add(c, u, self.r);
                let (a, b) = (add(f, n, self.r), add(f, n, -self.r));
                if line { set_end(&mut self.o, a) } else { l_to(&mut self.o, a) }
                l_to(&mut self.o, b);
                if !line {
                    l_to(&mut self.o, stop)
                }
            }
            _ => l_to(&mut self.o, stop),
        }
    }
}

/// Filled path that covers the stroke (non-zero rule), for a drawing at scale `scale`.
pub fn outline(p: &Path, s: &Stroke, scale: f32) -> Path {
    let mut out = vec![];
    if s.w <= 0.0 {
        return out;
    }
    let mut l = runs(p);
    if !s.dash.is_empty() {
        l = dashes(l, &s.dash, s.off, scale)
    }
    let join = if s.join == 0 && s.miter <= 1.0 { 2 } else { s.join };
    for r in l {
        let mut k = Pen { r: s.w / 2.0, tol: 0.25 / scale.clamp(1e-3, 1e4), join, inv: 1.0 / s.miter.max(1e-3), o: vec![], n: vec![], last: None, first: None, at: r.from };
        for b in &r.v {
            k.bit(b)
        }
        let Some(first) = k.first else {
            // Zero length: only round or square caps are seen
            if s.cap > 0 {
                let (c, h) = (r.from, k.r);
                if s.cap == 1 {
                    out.extend(crate::stroke::ellipse(c.0, c.1, h, h))
                } else {
                    out.extend([Seg::M(c.0 - h, c.1 - h), Seg::L(c.0 + h, c.1 - h), Seg::L(c.0 + h, c.1 + h), Seg::L(c.0 - h, c.1 + h), Seg::Z])
                }
            }
            continue;
        };
        let (last, line) = k.last.unwrap();
        let start = end(&k.o[..1]);
        if r.closed {
            k.joint(first, matches!(r.v.last(), Some(Bit { c: Cv::L(..), .. })), join);
            k.o.push(Seg::Z);
            let e = end(&k.n);
            k.o.push(Seg::M(e.0, e.1));
            k.back()
        } else {
            let e = end(&k.n);
            k.cap(s.cap, k.at, last, e, line);
            let line = matches!(r.v[0].c, Cv::L(..));
            k.back();
            k.cap(s.cap, r.from, (-first.0, -first.1), start, line)
        }
        k.o.push(Seg::Z);
        out.append(&mut k.o)
    }
    out
}

/// Visible width of a stroke of one pixel or less, to be drawn as a hairline.
pub fn thin(m: &H, w: f32) -> Option<f32> {
    if !m.affine() {
        return None;
    }
    let f = |a: f32, b: f32| {
        let (a, b) = ((a * w).abs(), (b * w).abs());
        a.max(b) + a.min(b) / 2.0
    };
    let (a, b) = (f(m.0[0], m.0[3]), f(m.0[1], m.0[4]));
    (a <= 1.0 && b <= 1.0).then_some((a + b) / 2.0)
}

/// Times where a cubic turns the most: the derivative of the speed is perpendicular to the speed there.
fn bends(c: [P; 4]) -> Vec<f32> {
    let (d1, d2, d3) = (sub(c[1], c[0]), sub(c[2], c[1]), sub(c[3], c[2]));
    let (b, a) = (sub(d2, d1), (d3.0 - 2.0 * d2.0 + d1.0, d3.1 - 2.0 * d2.1 + d1.1));
    let f = |t: f32| {
        let v = (d1.0 + 2.0 * b.0 * t + a.0 * t * t, d1.1 + 2.0 * b.1 * t + a.1 * t * t);
        dot(v, add(b, a, t))
    };
    let mut o = vec![];
    let n = 32;
    for i in 0..n {
        let (mut x, mut y) = (i as f32 / n as f32, (i + 1) as f32 / n as f32);
        if (f(x) < 0.0) == (f(y) < 0.0) {
            continue;
        }
        let low = f(x) < 0.0;
        for _ in 0..20 {
            let m = (x + y) / 2.0;
            if (f(m) < 0.0) == low { x = m } else { y = m }
        }
        if x > 1e-4 && x < 1.0 - 1e-4 {
            o.push(x)
        }
    }
    o
}
/// Coverage of a hairline.
pub fn hair(m: &H, p: &Path, s: &Stroke, cov: f32, r: [i32; 4]) -> Mask {
    let mut l = runs(p);
    if !s.dash.is_empty() {
        l = dashes(l, &s.dash, s.off, m.0[0].hypot_(m.0[3]).max(m.0[1].hypot_(m.0[4])).max(1e-3))
    }
    // Polylines in the image
    let mut lines: Vec<Vec<P>> = vec![];
    let to = |p: P| m.at(p.0, p.1);
    let out = [0.0, std::f32::consts::PI / 8.0, 0.5][s.cap as usize];
    for r in l {
        let n = r.v.len();
        for (i, b) in r.v.iter().enumerate() {
            let mut v: Vec<P> = vec![];
            let quad = |a: P, q: P, e: P, v: &mut Vec<P>| {
                let d = |a: f32, q: f32, e: f32| ((a + e) / 2.0 - q).abs().ceil().min(1e6) as u32;
                let (x, y) = (d(a.0, q.0, e.0), d(a.1, q.1, e.1));
                let k = 1 << ((33 - (x.max(y) + x.min(y) / 2).leading_zeros()) / 2).min(5);
                v.push(a);
                v.extend((1..k).map(|i| {
                    let t = i as f32 / k as f32;
                    mix(mix(a, q, t), mix(q, e, t), t)
                }));
                v.push(e)
            };
            // Round or square caps lengthen the curve itself
            let long = |p: &mut [P]| {
                if out == 0.0 || r.closed {
                    return;
                }
                let z = p.len() - 1;
                if i == 0 {
                    let u = (1..=z).find_map(|k| unit(sub(p[0], p[k]))).unwrap_or((1.0, 0.0));
                    p[0] = add(p[0], u, out)
                }
                if i + 1 == n {
                    let u = (0..z).rev().find_map(|k| unit(sub(p[z], p[k]))).unwrap_or((-1.0, 0.0));
                    p[z] = add(p[z], u, out)
                }
            };
            let whole = b.a == 0.0 && b.b == 1.0;
            match b.c {
                Cv::L(..) => {
                    v.extend([to(b.from()), to(b.to())]);
                    long(&mut v)
                }
                Cv::A(c, w) if whole => {
                    let mut c = c.map(to);
                    long(&mut c);
                    arc(c[0], c[1], w, c[2], |a, q, e| quad(a, q, e, &mut v))
                }
                Cv::Q(c) if whole => {
                    let mut c = c.map(to);
                    long(&mut c);
                    quad(c[0], c[1], c[2], &mut v)
                }
                Cv::C(c) if whole => {
                    let mut c = c.map(to);
                    long(&mut c);
                    let turn = |a: P, o: P, b: P| dot(sub(a, o), sub(b, o)) < 0.0;
                    let odd = turn(c[1], c[0], c[3]) || turn(c[2], c[0], c[3]) || turn(c[1], c[3], c[0]) || turn(c[2], c[3], c[0]);
                    let ts = if odd { bends(c) } else { vec![] };
                    let mut from = 0.0;
                    v.push(c[0]);
                    for t in ts.into_iter().chain([1.0]) {
                        let u = (t - from) / (1.0 - from);
                        from = t;
                        let [a, q, r, e] = c;
                        let (x, y, z) = (mix(a, q, u), mix(q, r, u), mix(r, e, u));
                        let (g, h) = (mix(x, y, u), mix(y, z, u));
                        let m = if t == 1.0 { e } else { mix(g, h, u) };
                        let p = if t == 1.0 { c } else { [a, x, g, m] };
                        c = [m, h, z, e];
                        let f = |a: f32, q: f32, r: f32, e: f32| (q - (2.0 * a + e) / 3.0).abs().max((r - (a + 2.0 * e) / 3.0).abs());
                        let d = f(p[0].0, p[1].0, p[2].0, p[3].0).max(f(p[0].1, p[1].1, p[2].1, p[3].1));
                        let (mut k, mut lim) = (1, 0.125);
                        while d >= lim && k < 512 {
                            lim *= 4.0;
                            k *= 2
                        }
                        v.extend((1..k).map(|i| Cv::C(p).at(i as f32 / k as f32).0));
                        v.push(m)
                    }
                }
                _ => {
                    let (a, e) = (to(b.from()), to(b.to()));
                    let k = ((a.0 - e.0).hypot_(a.1 - e.1) / 4.0).ceil().clamp(2.0, 64.0) as usize;
                    v.push(a);
                    v.extend((1..k).map(|i| to(b.c.at(b.a + (b.b - b.a) * i as f32 / k as f32).0)));
                    v.push(e);
                    long(&mut v)
                }
            }
            lines.push(v)
        }
    }
    let mut b = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    for v in lines.iter().flatten() {
        b = [b[0].min(v.0), b[1].min(v.1), b[2].max(v.0), b[3].max(v.1)]
    }
    let c = |v: f32| v.clamp(-1e8, 1e8) as i32;
    let bx = [c(b[0].floor() - 1.0).max(r[0]), c(b[1].floor() - 1.0).max(r[1]), c(b[2].ceil() + 1.0).min(r[2]), c(b[3].ceil() + 1.0).min(r[3])];
    if lines.is_empty() || bx[0] >= bx[2] || bx[1] >= bx[3] {
        return Mask { x: r[0], y: r[1], ..Mask::default() };
    }
    let (w, h) = (bx[2] - bx[0], bx[3] - bx[1]);
    let mut k = Mask { x: bx[0], y: bx[1], w, h, a: vec![0; (w * h) as usize] };
    let z = ((cov * 256.0) as u32).min(256);
    for v in &lines {
        for w in v.windows(2) {
            if w.iter().all(|p| p.0.abs() < 3e4 && p.1.abs() < 3e4) {
                let f = |v: f32| (v * 64.0) as i32;
                hairline(&mut k, z, [f(w[0].0), f(w[0].1), f(w[1].0), f(w[1].1)])
            }
        }
    }
    k
}
/// Segment one pixel wide, coordinates in 1/64: two neighbouring pixels share each step.
fn hairline(k: &mut Mask, z: u32, [x0, y0, x1, y1]: [i32; 4]) {
    if (x1 - x0).abs() > 511 * 64 || (y1 - y0).abs() > 511 * 64 {
        let (x, y) = ((x0 >> 1) + (x1 >> 1), (y0 >> 1) + (y1 >> 1));
        hairline(k, z, [x0, y0, x, y]);
        return hairline(k, z, [x, y, x1, y1]);
    }
    let flat = (x1 - x0).abs() > (y1 - y0).abs();
    // `a`: along the stroke, `b`: across
    let (mut a0, mut b0, mut a1, mut b1) = if flat { (x0, y0, x1, y1) } else { (y0, x0, y1, x1) };
    if a0 > a1 {
        (a0, b0, a1, b1) = (a1, b1, a0, b0)
    }
    if a0 == a1 {
        return;
    }
    let slope = ((b1 - b0) << 16) / (a1 - a0);
    let mut f = (b0 << 10) + if b0 == b1 { 0 } else { (slope * (32 - (a0 & 63)) + 32) >> 6 };
    let (from, to) = (a0 >> 6, (a1 + 63) >> 6);
    let one = to - from == 1;
    for i in from..to {
        let c = if one {
            a1 - a0
        } else if i == from {
            64 - (a0 & 63)
        } else if i == to - 1 && a1 & 63 != 0 {
            a1 & 63
        } else {
            64
        };
        let g = f + 0x8000;
        let (lo, v) = (g >> 16, (g >> 8) & 255);
        for (j, v) in [(lo, v), (lo - 1, 255 - v)] {
            let v = (((v * c) >> 6) as u32 * z) >> 8;
            let (x, y) = if flat { (i, j) } else { (j, i) };
            if v > 0 && x >= k.x && y >= k.y && x < k.x + k.w && y < k.y + k.h {
                let d = &mut k.a[((y - k.y) * k.w + x - k.x) as usize];
                *d = (v + (*d as u32 * (255 - v) + 127) / 255) as u8
            }
        }
        f += slope
    }
}
