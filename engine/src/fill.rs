//! Filling paths with a smoothed edge, with the same result as Chromium:
//! few pieces per curve, heights snapped to a quarter pixel, coverage counted in 256ths.
use crate::geom::*;
use crate::fonts::Seg;
use crate::raster::{Mask, Path};

type P = (f64, f64);
/// Point as given by the path
type Q = (f32, f32);
fn wide(p: Q) -> P {
    (p.0 as f64, p.1 as f64)
}
/// A side of the path, from top to bottom, with its pieces.
struct Edge {
    /// 1 if it goes down in the direction of the path, -1 if it goes up
    dir: i32,
    v: Vec<Bit>,
    /// Rest of the curve after its first piece
    g: Option<Gen>,
}
#[derive(Clone, Copy)]
struct Bit {
    a: P,
    b: P,
    /// Slope: sideways movement for one pixel of height
    k: f64,
    /// Height covered for one pixel sideways
    i: f64,
    /// The curve continues after this piece: is its turn gentle?
    soft: Option<bool>,
}

type I = (i64, i64);
fn snap(y: i64) -> i64 {
    (y + (1 << 13)) >> 14 << 14
}
/// Curve advanced by regular steps, in 65536ths of a pixel: each step gives a straight piece.
#[derive(Clone, Copy)]
struct Gen {
    /// Last point, then its first, second and third differences
    o: I,
    d: I,
    dd: I,
    ddd: I,
    /// Shifts to apply to the differences
    m: u32,
    q: u32,
    /// Remaining steps
    n: u32,
    last: I,
    cubic: bool,
}
impl Gen {
    /// Points in 256ths, from top to bottom. Nothing if the curve is flat.
    fn quad(a: I, q: I, e: I) -> Option<Gen> {
        let n = halvings((2 * q.0 - a.0 - e.0) >> 2, (2 * q.1 - a.1 - e.1) >> 2).clamp(1, 6);
        let step = |a: i64, q: i64, e: i64| {
            let (u, v) = ((a - 2 * q + e) << 9, (q - a) << 10);
            ((v + (u >> n)) >> 2, (u >> (n - 1)) >> 2)
        };
        let ((dx, ddx), (dy, ddy)) = (step(a.0, q.0, e.0), step(a.1, q.1, e.1));
        Gen { o: (0, 0), d: (dx, dy), dd: (ddx, ddy), ddd: (0, 0), m: n - 1, q: 0, n: 1 << n, last: (0, 0), cubic: false }.seat(a, e)
    }
    fn cubic(a: I, q: I, r: I, e: I) -> Option<Gen> {
        let far = |a: i64, b: i64, c: i64, d: i64| (((8 * a - 15 * b + 6 * c + d) * 19) >> 9).abs().max((((a + 6 * b - 15 * c + 8 * d) * 19) >> 9).abs());
        let n = (halvings(far(a.0, q.0, r.0, e.0), far(a.1, q.1, r.1, e.1)) + 1).min(6);
        let (up, m) = if n < 4 { (10 - n, 0) } else { (6, n - 4) };
        let step = |a: i64, q: i64, r: i64, e: i64| {
            let (b, c, d) = ((3 * (q - a)) << up, (3 * (a - 2 * q + r)) << up, (e + 3 * (q - r) - a) << up);
            ((b + (c >> n) + (d >> (2 * n))) >> 2, (2 * c + ((3 * d) >> (n - 1))) >> 2, ((3 * d) >> (n - 1)) >> 2)
        };
        let ((dx, ddx, dddx), (dy, ddy, dddy)) = (step(a.0, q.0, r.0, e.0), step(a.1, q.1, r.1, e.1));
        Gen { o: (0, 0), d: (dx, dy), dd: (ddx, ddy), ddd: (dddx, dddy), m, q: n, n: 1 << n, last: (0, 0), cubic: true }.seat(a, e)
    }
    fn seat(mut self, a: I, e: I) -> Option<Gen> {
        self.o = (a.0 << 8, snap(a.1 << 8));
        self.last = (e.0 << 8, snap(e.1 << 8));
        (self.o.1 != self.last.1).then_some(self)
    }
    /// Next piece, which starts from `s`.
    fn next(&mut self, mut s: I) -> Option<Bit> {
        // A curve with four points starts again from the place reached: its small errors add up
        if self.cubic {
            self.o.0 = s.0
        }
        while self.n > 0 {
            self.n -= 1;
            let (v, z);
            let mut k = None;
            if self.n == 0 {
                v = self.last;
                z = v
            } else {
                let h = self.d.1 >> self.m;
                let y = self.o.1 + h;
                v = (self.o.0 + (self.d.0 >> self.m), if self.cubic { y.max(self.o.1) } else { y });
                z = if !self.cubic && h >= 2 << 16 {
                    // Steep: the piece stops on a line of pixels
                    let h = (v.1 - s.1) >> 10;
                    let y = ((v.1 + (1 << 15)) >> 16 << 16).min(self.last.1);
                    let d = if h == 0 { 0 } else { div((v.0 - s.0) >> 10, h) };
                    k = Some(d);
                    (v.0 + ((d * (y - v.1)) >> 16), y)
                } else {
                    (v.0, snap(v.1).min(self.last.1))
                };
                self.d = (self.d.0 + (self.dd.0 >> self.q), self.d.1 + (self.dd.1 >> self.q));
                self.dd = (self.dd.0 + self.ddd.0, self.dd.1 + self.ddd.1)
            }
            self.o = v;
            if z.1 > s.1 {
                let (d, g) = (self.d, (self.dd.0 >> self.q, self.dd.1 >> self.q));
                let soft = (self.n > 0).then(|| d.0.abs() >> 1 >= g.0.abs() && d.1.abs() >> 1 >= g.1.abs() && (d.1 - g.1) >> self.m >= 1 << 16);
                let k = k.unwrap_or_else(|| div((z.0 - s.0) >> 10, (z.1 - s.1) >> 10));
                let p = |v: I| (v.0 as f64 / 65536.0, v.1 as f64 / 65536.0);
                return Some(Bit::curve(p(s), p(z), k, soft));
            }
            if self.cubic {
                s.0 = v.0
            }
        }
        None
    }
}

fn quarter(y: f64) -> f64 {
    (y * 4.0 + 0.5).floor() * 0.25
}
/// Coordinate truncated to a 256th.
fn cut(v: f64) -> f64 {
    (v * 256.0).trunc() / 256.0
}
/// Skia's fast division, between 64ths, returned in 65536ths: the inverse is read from a table, so it is truncated.
fn div(a: i64, b: i64) -> i64 {
    if (8..1024).contains(&b.abs()) && a.abs() < 4096 { (a * ((1 << 22) / b)) >> 6 } else { (a << 16) / b }
}
impl Bit {
    fn line(a: P, b: P) -> Bit {
        let (dx, dy) = Self::span(a, b);
        let k = div(dx, dy);
        Bit::new(a, b, k, k.abs(), None)
    }
    /// Piece of curve: its slope `k` is known, in 65536ths.
    fn curve(a: P, b: P, k: i64, soft: Option<bool>) -> Bit {
        Bit::new(a, b, k, k.abs() >> 10, soft)
    }
    fn span(a: P, b: P) -> (i64, i64) {
        let f = |v: f64| (v * 64.0).floor() as i64;
        (f(b.0 - a.0), f(b.1 - a.1))
    }
    fn new(a: P, b: P, k: i64, z: i64, soft: Option<bool>) -> Bit {
        let (dx, dy) = Self::span(a, b);
        let i = if dx == 0 || z == 0 {
            i32::MAX as i64
        } else if z < 1024 {
            (1 << 22) / z
        } else {
            div(dy, dx).abs()
        };
        Bit { a, b, k: k as f64 / 65536.0, i: i as f64 / 65536.0, soft }
    }
    fn at(&self, y: f64) -> f64 {
        self.a.0 + slide(self.k, y - self.a.1)
    }
}
/// Sideways movement for a height `h`, truncated to a 65536th.
fn slide(k: f64, h: f64) -> f64 {
    if h == 1.0 { k } else { (k * h * 65536.0).floor() / 65536.0 }
}
fn mid(a: Q, b: Q, t: f32) -> Q {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}
fn fine(p: Q) -> I {
    ((p.0 * 256.0) as i64, (p.1 * 256.0) as i64)
}
/// Number of times a curve is cut in two, from its distance to the chord, in 256ths.
fn halvings(dx: i64, dy: i64) -> u32 {
    let (a, b) = (dx.abs().max(dy.abs()), dx.abs().min(dy.abs()));
    let d = ((a + b / 2 + 16) >> 5) as u32;
    (32 - d.leading_zeros()) >> 1
}

#[derive(Default)]
struct Edges(Vec<Edge>);
impl Edges {
    fn push(&mut self, up: bool, v: Vec<Bit>, g: Option<Gen>) {
        if !v.is_empty() {
            self.0.push(Edge { dir: if up { -1 } else { 1 }, v, g })
        }
    }
    fn curve(&mut self, up: bool, g: Option<Gen>) {
        let Some(mut g) = g else { return };
        let i = |p: P| ((p.0 * 65536.0) as i64, (p.1 * 65536.0) as i64);
        let Some(b) = g.next(g.o) else { return };
        let first = g;
        let mut v = vec![b];
        while let Some(b) = g.next(i(v[v.len() - 1].b)) {
            v.push(b)
        }
        self.push(up, v, Some(first))
    }
    fn line(&mut self, a: Q, b: Q) {
        let (a, b) = (wide(a), wide(b));
        let (a, b) = ((cut(a.0), quarter(cut(a.1))), (cut(b.0), quarter(cut(b.1))));
        let up = a.1 > b.1;
        let (a, b) = if up { (b, a) } else { (a, b) };
        if a.1 != b.1 {
            self.push(up, vec![Bit::line(a, b)], None)
        }
    }
    /// Curve that does not change vertical direction.
    fn quad1(&mut self, a: Q, q: Q, e: Q) {
        let [a, q, e] = [a, q, e].map(fine);
        let up = a.1 > e.1;
        let (a, e) = if up { (e, a) } else { (a, e) };
        self.curve(up, Gen::quad(a, q, e))
    }
    fn quad(&mut self, c: Q, q: Q, e: Q) {
        if (q.1 - c.1) * (e.1 - q.1) < 0.0 {
            let t = (c.1 - q.1) / (c.1 - 2.0 * q.1 + e.1);
            let (u, v) = (mid(c, q, t), mid(q, e, t));
            let h = mid(u, v, t);
            self.quad1(c, (u.0, h.1), h);
            self.quad1(h, (v.0, h.1), e)
        } else {
            self.quad1(c, q, e)
        }
    }
    fn cubic1(&mut self, a: Q, q: Q, r: Q, e: Q) {
        let [a, q, r, e] = [a, q, r, e].map(fine);
        let up = a.1 > e.1;
        let (a, q, r, e) = if up { (e, r, q, a) } else { (a, q, r, e) };
        self.curve(up, Gen::cubic(a, q, r, e))
    }
    fn cubic(&mut self, c: Q, q: Q, r: Q, e: Q) {
        // Cuts at the peaks and hollows
        let (d0, d1, d2) = (q.1 - c.1, r.1 - q.1, e.1 - r.1);
        let (k2, k1, k0) = (d0 - 2.0 * d1 + d2, 2.0 * (d1 - d0), d0);
        let mut ts = [2.0f32; 2];
        if k2.abs() > 1e-6 {
            let d = k1 * k1 - 4.0 * k2 * k0;
            if d > 0.0 {
                let d = d.sqrt();
                ts = [(-k1 - d) / (2.0 * k2), (-k1 + d) / (2.0 * k2)]
            }
        } else if k1 != 0.0 {
            ts[0] = -k0 / k1
        }
        ts.sort_by(f32::total_cmp);
        let (mut a, mut q, mut r, mut from) = (c, q, r, 0.0);
        for t in ts {
            if !(t > 1e-5 && t < 1.0 - 1e-5 && t > from) {
                continue;
            }
            let u = (t - from) / (1.0 - from);
            let (x, y, z) = (mid(a, q, u), mid(q, r, u), mid(r, e, u));
            let (v, w) = (mid(x, y, u), mid(y, z, u));
            let h = mid(v, w, u);
            self.cubic1(a, x, (v.0, h.1), h);
            (a, q, r, from) = (h, (w.0, h.1), z, t)
        }
        self.cubic1(a, q, r, e)
    }
}

/// Does the path always turn to the same side, in a single turn?
fn convex(pts: &[Q]) -> bool {
    let (mut turn, mut first, mut last) = (0.0f32, None, None::<Q>);
    let (mut sx, mut sy, mut nx, mut ny) = (0.0f32, 0.0f32, 0, 0);
    let n = pts.len();
    let mut step = |d: Q| {
        if let Some(l) = last {
            let c = l.0 * d.1 - l.1 * d.0;
            let small = 1e-5 * (l.0.abs() + l.1.abs()) * (d.0.abs() + d.1.abs());
            if c.abs() > small {
                if turn * c < 0.0 {
                    return false;
                }
                turn = c
            } else if l.0 * d.0 + l.1 * d.1 < 0.0 {
                return false;
            }
        }
        for (s, v, n) in [(&mut sx, d.0, &mut nx), (&mut sy, d.1, &mut ny)] {
            if v != 0.0 {
                if *s * v < 0.0 {
                    *n += 1
                }
                *s = v
            }
        }
        last = Some(d);
        true
    };
    for i in 0..n {
        let (a, b) = (pts[i], pts[(i + 1) % n]);
        let d = (b.0 - a.0, b.1 - a.1);
        if d.0 == 0.0 && d.1 == 0.0 {
            continue;
        }
        first.get_or_insert(d);
        if !step(d) {
            return false;
        }
    }
    first.is_some_and(&mut step) && nx <= 3 && ny <= 3
}

/// Counts coverage, in 256ths, over a rectangle of pixels.
struct Acc {
    x: i32,
    y: i32,
    w: usize,
    h: usize,
    st: usize,
    a: Vec<i32>,
}
impl Acc {
    fn row(&mut self, y: i32) -> &mut [i32] {
        let y = (y - self.y) as usize;
        &mut self.a[y * self.st..][..self.st]
    }
    /// An edge crosses a strip of height `full`: from `a` to `b`, with `dy` = height per pixel sideways.
    /// `enter`: we enter the shape, otherwise we leave it.
    fn put(&mut self, y: i32, a: f64, b: f64, dy: f64, full: i32, enter: bool, dir: i32) {
        // Area of a triangle, with its sides to the thirty-second
        let tri = |a: f64, dy: f64| {
            let f = |v: f64| (v * 32.0) as i32;
            ((f(a) * f(a) * f(dy.min(1000.0))) >> 8).min(full)
        };
        let (a, b) = (a.min(b) - self.x as f64, a.max(b) - self.x as f64);
        let w = self.w as i32;
        let line = self.row(y);
        if b <= 0.0 {
            line[0] += dir * full;
            return;
        }
        if a >= w as f64 {
            return;
        }
        let i = a.floor();
        let n = (b.ceil() - i).max(1.0) as i32;
        let (u, v, i) = (a - i, b - i, i as i32);
        let mut last = 0;
        let mut put = |j: i32, c: i32| {
            let x = (i + j).max(0);
            if x < w {
                line[x as usize] += dir * (c - last)
            }
            last = c
        };
        if n == 1 {
            let part = |c: f64| {
                let c = (c * 128.0) as i32;
                if full == 255 { c.min(255) } else { (c * full) >> 8 }
            };
            put(0, if enter { part(2.0 - u - v) } else { full - part(u + v) })
        } else {
            let (first, end) = (1.0 - u, v - (n - 1) as f64);
            // Middle columns, without going through those outside the image
            let mid = (-i).clamp(1, n - 1)..(w - i).clamp(1, n - 1);
            if n == 2 {
                put(0, tri(first, dy));
                put(1, full - tri(end, dy))
            } else if enter {
                put(0, tri(first, dy));
                for j in mid {
                    put(j, full - ((end * dy + dy * ((n - 2 - j) as f64 + 0.5)) * 256.0) as i32)
                }
                put(n - 1, full - (end * end * dy * 128.0) as i32)
            } else {
                put(0, (first * first * dy * 128.0) as i32);
                for j in mid {
                    put(j, ((first * dy + dy * ((j - 1) as f64 + 0.5)) * 256.0) as i32)
                }
                put(n - 1, full - tri(end, dy))
            }
        }
        put(n, full)
    }
}
fn part(d: f64) -> i32 {
    (d * 255.0 + 0.5) as i32
}

/// Coverage of a path in a rectangle of the image. Nothing if the case needs the general computation.
pub fn cover(m: &H, p: &Path, eo: bool, r: [i32; 4]) -> Option<Mask> {
    if !m.affine() {
        return None;
    }
    let mut l = Edges::default();
    let (mut s, mut c, mut open, mut subs) = ((0f32, 0f32), (0f32, 0f32), false, 0);
    let mut pts: Vec<Q> = vec![];
    let mut curved = false;
    for g in p {
        if !matches!(g, Seg::M(..) | Seg::Z) && !open {
            subs += 1;
            open = true;
            pts.push(c)
        }
        match *g {
            Seg::M(x, y) => {
                if open {
                    l.line(c, s);
                    open = false
                }
                s = m.at(x, y);
                c = s
            }
            Seg::L(x, y) => {
                let e = m.at(x, y);
                l.line(c, e);
                pts.push(e);
                c = e
            }
            Seg::Q(a, b, x, y) => {
                let (q, e) = (m.at(a, b), m.at(x, y));
                l.quad(c, q, e);
                curved = true;
                pts.extend([q, e]);
                c = e
            }
            Seg::K(a, b, w, x, y) => {
                let (u, e) = (m.at(a, b), m.at(x, y));
                crate::trace::arc(c, u, w, e, |a, q, e| l.quad(a, q, e));
                pts.extend([u, e]);
                curved = true;
                c = e
            }
            Seg::C(a, b, a2, b2, x, y) => {
                let (q, r, e) = (m.at(a, b), m.at(a2, b2), m.at(x, y));
                if let Some(u) = crate::trace::corner(c, q, r, e) {
                    crate::trace::arc(c, u, crate::trace::W, e, |a, q, e| l.quad(a, q, e));
                    pts.extend([u, e])
                } else {
                    l.cubic(c, q, r, e);
                    pts.extend([q, r, e])
                }
                curved = true;
                c = e
            }
            Seg::Z => {
                if open {
                    l.line(c, s)
                }
                c = s;
                open = false
            }
        }
    }
    if open {
        l.line(c, s)
    }
    if pts.iter().any(|v| !(v.0.abs() < 1e6 && v.1.abs() < 1e6)) {
        return None;
    }
    // An axis-aligned rectangle keeps its exact edges
    let near = |a: f32, b: f32| (a - b).abs() < 1e-3;
    if !curved && subs == 1 && pts.len() <= 5 && pts.windows(2).all(|w| near(w[0].0, w[1].0) || near(w[0].1, w[1].1)) {
        return None;
    }
    let mut l = l.0;
    let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
    for e in l.iter().flat_map(|e| &e.v) {
        b = [b[0].min(e.a.0).min(e.b.0), b[1].min(e.a.1), b[2].max(e.a.0).max(e.b.0), b[3].max(e.b.1)]
    }
    let none = Mask { x: r[0], y: r[1], ..Mask::default() };
    if l.is_empty() {
        return Some(none);
    }
    let bx = [(b[0].floor() as i32).max(r[0]), (b[1].floor() as i32).max(r[1]), (b[2].ceil() as i32).min(r[2]), (b[3].ceil() as i32).min(r[3])];
    if bx[0] >= bx[2] || bx[1] >= bx[3] {
        return Some(none);
    }
    let (w, h) = ((bx[2] - bx[0]) as usize, (bx[3] - bx[1]) as usize);
    let mut acc = Acc { x: bx[0], y: bx[1], w, h, st: w + 2, a: vec![0; (w + 2) * h] };
    let mut cuts = vec![0u8; h];
    let (ww, hh) = ((b[2].ceil() - b[0].floor()) as i64, (b[3].ceil() - b[1].floor()) as i64);
    let small = ww <= 32 && (ww + 3) / 4 * 4 * hh <= 1024;
    if subs == 1 && l.len() >= 2 && convex(&pts) {
        walk(&mut l, &mut acc, &mut cuts, bx, b)
    } else {
        bands(&mut l, &mut acc, &mut cuts, eo, pts.len() as i64 > hh * 2)
    }
    let mut a = vec![0u8; w * h];
    for (y, (row, line)) in a.chunks_exact_mut(w).zip(acc.a.chunks_exact(acc.st)).enumerate() {
        let (mut s, mut x) = (0, 0);
        let mut last = 0u8;
        // Large paths go through compressed lines, where almost full means full
        let snap = !small && cuts[y] != 0;
        while x < w {
            if line[x] == 0 {
                let e = x + crate::raster::zeros(&line[x..w]);
                if last != 0 {
                    row[x..e].fill(last)
                }
                x = e;
                continue;
            }
            s += line[x];
            let v = s.clamp(0, 255);
            last = if snap && v > 247 { 255 } else if snap && v < 8 { 0 } else { v as u8 };
            row[x] = last;
            x += 1
        }
    }
    Some(Mask { x: bx[0], y: bx[1], w: w as i32, h: h as i32, a })
}

/// Any path: the strokes go down together, kept from left to right. Each line of pixels is
/// cut at the quarters where a stroke starts, ends or crosses another.
fn bands(l: &mut [Edge], acc: &mut Acc, cuts: &mut [u8], eo: bool, many: bool) {
    let key = |e: &Edge| (e.v[0].a.1, e.v[0].a.0, e.v[0].k);
    l.sort_by(|a, b| {
        let (a, b) = (key(a), key(b));
        a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.total_cmp(&b.2))
    });
    let l = &*l;
    #[derive(Clone, Copy)]
    struct On {
        e: u32,
        b: Bit,
        g: Option<Gen>,
        x: f64,
    }
    // Moves to the piece that contains height `y`, starting from the place reached
    let seat = |o: &mut On, y: f64| {
        while o.b.b.1 <= y {
            let Some(b) = o.g.as_mut().and_then(|g| g.next(((o.x * 65536.0) as i64, (y * 65536.0) as i64))) else { return false };
            o.b = b;
            o.x = b.a.0
        }
        true
    };
    // Stroke that comes into play at height `y`; if it started higher, it is brought down line by line
    // so that every tile of the image falls on the same place
    let enter = |e: usize, y: f64| {
        let b = l[e].v[0];
        let mut o = On { e: e as u32, b, g: l[e].g, x: b.a.0 };
        let mut at = b.a.1;
        while o.g.is_some() && o.b.b.1 <= y {
            while at < o.b.b.1 {
                let to = (at.floor() + 1.0).min(o.b.b.1);
                o.x += slide(o.b.k, to - at);
                at = to
            }
            if !seat(&mut o, at) {
                return None;
            }
        }
        if o.b.b.1 <= y {
            return None;
        }
        o.x += slide(o.b.k, y - at);
        Some(o)
    };
    let cross = |a: &On, b: &On| a.x + a.b.k > b.x + b.b.k;
    let top = l[0].v[0].a.1;
    let mut y = top.max(acc.y as f64);
    let stop = (acc.y + acc.h as i32) as f64;
    let mut on: Vec<On> = vec![];
    let mut new = 0;
    let mut next = f64::MAX;
    while new < l.len() && l[new].v[0].a.1 <= y {
        new += 1;
        if let Some(o) = enter(new - 1, y) {
            next = next.min(o.b.b.1);
            on.push(o)
        }
    }
    if y > top {
        on.sort_by(|a, b| a.x.total_cmp(&b.x).then(a.b.k.total_cmp(&b.b.k)));
        if !many && on.windows(2).any(|w| cross(&w[0], &w[1])) {
            next = next.min(y + 0.25)
        }
    }
    if let Some(e) = l.get(new) {
        next = next.min(e.v[0].a.1)
    }
    let inside = |w: i32| if eo { w & 1 != 0 } else { w != 0 };
    while y < stop {
        if on.is_empty() {
            let Some(e) = l.get(new) else { return };
            y = e.v[0].a.1;
            if y >= stop {
                return;
            }
        } else {
            let mut ny = next.min(y.floor() + 1.0);
            // Three quarters at once are done in two steps
            if ((ny - y) * 4.0) as i32 & 1 != 0 {
                ny = y + 0.25
            }
            let row = y.floor() as i32;
            let full = part(ny - y);
            if full < 255 {
                cuts[(row - acc.y) as usize] = 1
            }
            next = f64::MAX;
            let (mut w, mut left, mut far, mut kept) = (0, (0f64, 0f64, 0f64), f64::MIN, 0);
            for i in 0..on.len() {
                let mut o = on[i];
                let was = inside(w);
                w += l[o.e as usize].dir;
                let g = o.b;
                let nx = o.x + slide(g.k, ny - y);
                if was != inside(w) {
                    if !was {
                        left = (o.x, nx, g.i)
                    } else if left.0 <= o.x {
                        let (mut a, mut b) = (left.1, nx);
                        if a > b {
                            a = (left.0.min(a).max(o.x.min(b)) + left.0.max(a).min(o.x.max(b))) / 2.0;
                            b = a
                        }
                        if left.0 != o.x || a != b {
                            acc.put(row, left.0, a, left.2, full, true, 1);
                            acc.put(row, o.x, b, g.i, full, false, -1)
                        }
                    }
                }
                o.x = nx;
                if !seat(&mut o, ny) {
                    continue;
                }
                next = next.min(o.b.b.1);
                let mut at = kept;
                on[kept] = o;
                kept += 1;
                if o.x < far {
                    while at > 0 && on[at - 1].x > o.x {
                        on.swap(at - 1, at);
                        at -= 1
                    }
                } else {
                    far = o.x
                }
                if !many && at > 0 && cross(&on[at - 1], &on[at]) {
                    next = next.min(ny + 0.25)
                }
            }
            on.truncate(kept);
            y = ny
        }
        let mut was = None;
        while new < l.len() && l[new].v[0].a.1 <= y {
            new += 1;
            let Some(o) = enter(new - 1, y) else { continue };
            next = next.min(o.b.b.1);
            let mut at = match was {
                None => on.iter().rposition(|v| v.x <= o.x).map_or(0, |i| i + 1),
                Some(i) => i + 1,
            };
            while at < on.len() && on[at].x < o.x {
                at += 1
            }
            was = Some(at);
            on.insert(at, o);
            if at > 0 && cross(&on[at - 1], &on[at]) || at + 1 < on.len() && cross(&on[at], &on[at + 1]) {
                next = next.min(y + 0.25)
            }
        }
        if let Some(e) = l.get(new) {
            next = next.min(e.v[0].a.1)
        }
    }
}

/// Convex path: a left edge and a right edge go down together, from one line of pixels to the next.
fn walk(l: &mut [Edge], acc: &mut Acc, cuts: &mut [u8], r: [i32; 4], b: [f64; 4]) {
    let key = |e: &Edge| (e.v[0].a.1, e.v[0].a.0, e.v[0].k);
    l.sort_by(|a, b| {
        let (a, b) = (key(a), key(b));
        a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.total_cmp(&b.2))
    });
    let stop = b[3].ceil();
    let l = &*l;
    // Current edge: its number, its piece
    let (mut a, mut z, mut next) = ((0usize, 0usize), (1usize, 0usize), 2usize);
    let bit = |e: (usize, usize)| l[e.0].v[e.1];
    let at = |g: &Bit, y: f64| g.at(y);
    let mut y = bit(a).a.1.max(bit(z).a.1);
    let (lo, hi) = (b[0].floor(), b[2].ceil());
    let snap = |x: f64| ((x + 1.0 / 32.0) * 16.0).floor() / 16.0;
    // A turn is gentle if the slope changes little and what follows is tall enough
    let soft = |e: (usize, usize), n: usize| match bit(e).soft {
        Some(s) => s,
        None => {
            let n = l[n].v[0];
            (n.k - bit(e).k).abs() <= 1.0 && n.b.1 - n.a.1 >= 1.0
        }
    };
    loop {
        while bit(a).b.1 <= y || bit(z).b.1 <= y {
            for e in [&mut a, &mut z] {
                while bit(*e).b.1 <= y {
                    if e.1 + 1 < l[e.0].v.len() {
                        e.1 += 1
                    } else {
                        if next >= l.len() {
                            return;
                        }
                        *e = (next, 0);
                        next += 1
                    }
                }
            }
            y = y.max(bit(a).a.1).max(bit(z).a.1)
        }
        if y >= stop.min(r[3] as f64) {
            return;
        }
        let (mut p, mut q) = (bit(a), bit(z));
        if (at(&p, y), p.k) > (at(&q, y), q.k) {
            std::mem::swap(&mut a, &mut z);
            std::mem::swap(&mut p, &mut q)
        }
        let mut bot = p.b.1.min(q.b.1);
        let calm = next < l.len() && if p.b.1 + 1.0 < q.b.1 {
            soft(a, next)
        } else if p.b.1 > q.b.1 + 1.0 {
            soft(z, next)
        } else {
            next + 1 < l.len() && {
                let (mut i, mut j) = (next, next + 1);
                if l[j].v[0].a.0 < l[i].v[0].a.0 {
                    std::mem::swap(&mut i, &mut j)
                }
                soft(a, i) && soft(z, j)
            }
        };
        if calm {
            bot = bot.ceil()
        }
        let bot = bot.min(stop);
        let (mut x0, mut x1) = (at(&p, y).clamp(lo, hi), at(&q, y).clamp(lo, hi));
        let flat = p.k == 0.0 && q.k == 0.0;
        while y < bot {
            let ny = (y.floor() + 1.0).min(bot);
            let d = ny - y;
            let (n0, n1) = ((x0 + slide(p.k, d)).clamp(lo, hi), (x1 + slide(q.k, d)).clamp(lo, hi));
            let row = y.floor() as i32;
            if row >= r[1] && row < r[3] {
                let full = part(d);
                if full < 255 {
                    cuts[(row - r[1]) as usize] = 1
                }
                if flat {
                    // Straight edges: each part is rounded
                    let (u, v) = (x0.ceil(), x1.floor());
                    if u <= v {
                        let e = acc.x as f64;
                        let w = acc.w as i32;
                        let line = acc.row(row);
                        let mut add = |x: f64, c: i32| {
                            let x = ((x - e).max(0.0)) as i32;
                            if x <= w {
                                line[x as usize] += c
                            }
                        };
                        let (pl, pr) = (part(d * (u - x0)), part(d * (x1 - v)));
                        if u > e {
                            add(u - 1.0, pl);
                            add(u, -pl)
                        }
                        add(u, full);
                        add(v, -full);
                        if v >= e {
                            add(v, pr);
                            add(v + 1.0, -pr)
                        }
                    } else {
                        acc.put(row, x0, x0, f64::INFINITY, full, true, 1);
                        acc.put(row, x1, x1, f64::INFINITY, full, false, -1)
                    }
                } else {
                    let (u0, u1, mut v0, mut v1) = (snap(x0), snap(x1), snap(n0), snap(n1));
                    if u0 <= u1 {
                        if v0 > v1 {
                            v0 = (u0.min(v0).max(u1.min(v1)) + u0.max(v0).min(u1.max(v1))) / 2.0;
                            v1 = v0
                        }
                        if u0 != u1 || v0 != v1 {
                            acc.put(row, u0, v0, p.i, full, true, 1);
                            acc.put(row, u1, v1, q.i, full, false, -1)
                        }
                    }
                }
            }
            (x0, x1, y) = (n0, n1, ny)
        }
    }
}
