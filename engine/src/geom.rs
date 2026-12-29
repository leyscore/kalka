//! Geometry: matrices, rectangles.
use crate::maths::Maths;
use crate::style::*;

/// 4×4 matrix stored by columns, as in CSS.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct M4(pub [f32; 16]);
impl M4 {
    pub const ID: M4 = M4([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
    pub fn mul(&self, o: &M4) -> M4 {
        let mut r = [0.0; 16];
        for c in 0..4 {
            for l in 0..4 {
                r[c * 4 + l] = (0..4).map(|k| self.0[k * 4 + l] as f64 * o.0[c * 4 + k] as f64).sum::<f64>() as f32
            }
        }
        M4(r)
    }
    pub fn translate(x: f32, y: f32, z: f32) -> M4 {
        let mut m = M4::ID;
        m.0[12] = x;
        m.0[13] = y;
        m.0[14] = z;
        m
    }
    pub fn scale(x: f32, y: f32, z: f32) -> M4 {
        let mut m = M4::ID;
        m.0[0] = x;
        m.0[5] = y;
        m.0[10] = z;
        m
    }
    pub fn affine(a: f32, b: f32, c: f32, d: f32, e: f32, f: f32) -> M4 {
        M4([a, b, 0.0, 0.0, c, d, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, e, f, 0.0, 1.0])
    }
    pub fn rotate(x: f32, y: f32, z: f32, deg: f32) -> M4 {
        let l = (x * x + y * y + z * z).sqrt();
        if l == 0.0 {
            return M4::ID;
        }
        let (x, y, z) = (x / l, y / l, z / l);
        // Exact right angles
        let d = deg.rem_euclid(360.0);
        let (s, c) = match d {
            v if v == 0.0 => (0.0, 1.0),
            v if v == 90.0 => (1.0, 0.0),
            v if v == 180.0 => (0.0, -1.0),
            v if v == 270.0 => (-1.0, 0.0),
            v => ((v as f64).to_radians().sin_() as f32, (v as f64).to_radians().cos_() as f32),
        };
        let t = 1.0 - c;
        #[rustfmt::skip]
        let m = [
            t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0.0,
            t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0.0,
            t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0.0,
            0.0, 0.0, 0.0, 1.0,
        ];
        M4(m)
    }
    pub fn persp(d: f32) -> M4 {
        let mut m = M4::ID;
        m.0[11] = -1.0 / d;
        m
    }
    /// Flattened in the plane z = 0, perspective kept on x and y.
    pub fn flat(&self) -> M4 {
        let mut m = *self;
        for i in [2, 6, 8, 9, 11, 14] {
            m.0[i] = 0.0
        }
        m.0[10] = 1.0;
        m
    }
    pub fn is_id(&self) -> bool {
        *self == M4::ID
    }
    /// Homography of the plane z = 0.
    pub fn h(&self) -> H {
        let m = &self.0;
        // A perspective seen from the front is only a scale
        let k = if m[3] == 0.0 && m[7] == 0.0 && m[15] > 0.0 && m[15] != 1.0 { 1.0 / m[15] } else { 1.0 };
        H([m[0] * k, m[4] * k, m[12] * k, m[1] * k, m[5] * k, m[13] * k, m[3], m[7], if k != 1.0 { 1.0 } else { m[15] }])
    }
    pub fn det(&self) -> f32 {
        let m = self.0.map(|x| x as f64);
        let s = |a: usize, b: usize, c: usize, d: usize| m[a] * m[d] - m[b] * m[c];
        let (s0, s1, s2, s3, s4, s5) = (s(0, 1, 4, 5), s(0, 2, 4, 6), s(0, 3, 4, 7), s(1, 2, 5, 6), s(1, 3, 5, 7), s(2, 3, 6, 7));
        let (c5, c4, c3, c2, c1, c0) = (s(10, 11, 14, 15), s(9, 11, 13, 15), s(9, 10, 13, 14), s(8, 11, 12, 15), s(8, 10, 12, 14), s(8, 9, 12, 13));
        (s0 * c5 - s1 * c4 + s2 * c3 + s3 * c2 - s4 * c1 + s5 * c0) as f32
    }
    /// Is the front face turned backwards?
    pub fn back_facing(&self) -> bool {
        let m = self.0.map(|x| x as f64);
        let a = m[0] * (m[5] * m[15] - m[13] * m[7]) - m[4] * (m[1] * m[15] - m[13] * m[3]) + m[12] * (m[1] * m[7] - m[5] * m[3]);
        let d = self.det() as f64;
        d != 0.0 && a.abs() > 1e-9 && a * d < 0.0
    }
}
/// 3×3 homography stored by rows.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct H(pub [f32; 9]);
impl H {
    pub const ID: H = H([1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
    pub fn new(a: f32, b: f32, c: f32, d: f32, e: f32, f: f32) -> H {
        H([a, c, e, b, d, f, 0.0, 0.0, 1.0])
    }
    pub fn tr(x: f32, y: f32) -> H {
        H::new(1.0, 0.0, 0.0, 1.0, x, y)
    }
    pub fn sc(x: f32, y: f32) -> H {
        H::new(x, 0.0, 0.0, y, 0.0, 0.0)
    }
    pub fn mul(&self, o: &H) -> H {
        let mut r = [0.0; 9];
        for l in 0..3 {
            for c in 0..3 {
                r[l * 3 + c] = (0..3).map(|k| self.0[l * 3 + k] as f64 * o.0[k * 3 + c] as f64).sum::<f64>() as f32
            }
        }
        H(r)
    }
    pub fn at(&self, x: f32, y: f32) -> (f32, f32) {
        let m = &self.0;
        let (a, b) = (m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]);
        if self.affine() {
            return (a, b);
        }
        let w = m[6] * x + m[7] * y + m[8];
        (a / w, b / w)
    }
    pub fn at3(&self, x: f32, y: f32) -> (f32, f32, f32) {
        let m = &self.0;
        (m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5], m[6] * x + m[7] * y + m[8])
    }
    pub fn affine(&self) -> bool {
        self.0[6] == 0.0 && self.0[7] == 0.0 && self.0[8] == 1.0
    }
    pub fn is_tr(&self) -> bool {
        self.affine() && self.0[0] == 1.0 && self.0[4] == 1.0 && self.0[1] == 0.0 && self.0[3] == 0.0
    }
    /// Scale and translation, or quarter turn.
    pub fn axis(&self) -> bool {
        self.affine() && ((self.0[1] == 0.0 && self.0[3] == 0.0) || (self.0[0] == 0.0 && self.0[4] == 0.0))
    }
    pub fn inv(&self) -> Option<H> {
        let m = self.0.map(|x| x as f64);
        let c = [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]];
        let d = m[0] * c[0] + m[1] * c[3] + m[2] * c[6];
        if d.abs() < 1e-12 || !d.is_finite() {
            return None;
        }
        Some(H(c.map(|x| (x / d) as f32)))
    }
    pub fn scale_of(&self) -> f32 {
        let m = &self.0;
        (m[0] * m[4] - m[1] * m[3]).abs().sqrt()
    }
}

pub fn list_matrix(l: &[Tf], w: f32, h: f32) -> M4 {
    let mut m = M4::ID;
    for t in l {
        m = m.mul(&match t {
            Tf::Translate(x, y, z) => M4::translate(x.raw(w), y.raw(h), *z),
            Tf::Scale(x, y, z) => M4::scale(*x, *y, *z),
            Tf::Rotate(x, y, z, a) => M4::rotate(*x, *y, *z, *a),
            Tf::Skew(x, y) => M4::affine(1.0, y.to_radians().tan_(), x.to_radians().tan_(), 1.0, 0.0, 0.0),
            Tf::Matrix(m) => M4(*m),
            Tf::Perspective(None) => M4::ID,
            Tf::Perspective(Some(d)) => M4::persp(d.max(1.0)),
        })
    }
    m
}
/// Mix of 2D matrices by decomposition (translation, scale, skew, rotation).
pub fn mix(a: &M4, b: &M4, t: f32) -> M4 {
    use std::f32::consts::PI;
    let dec = |m: &M4| {
        let (a, b, c, d) = (m.0[0], m.0[1], m.0[4], m.0[5]);
        let det = a * d - b * c;
        let sx = (a * a + b * b).sqrt();
        let k = if sx != 0.0 { (a * c + b * d) / (sx * sx) } else { 0.0 };
        let sy = if sx != 0.0 { det / sx } else { (c * c + d * d).sqrt() };
        (m.0[12], m.0[13], sx, sy, k, b.atan2_(a))
    };
    let (p, q) = (dec(a), dec(b));
    let n = |x: f32, y: f32| x + (y - x) * t;
    let mut dr = q.5 - p.5;
    while dr > PI {
        dr -= 2.0 * PI
    }
    while dr < -PI {
        dr += 2.0 * PI
    }
    let r = p.5 + dr * t;
    let (sx, sy, k) = (n(p.2, q.2), n(p.3, q.3), n(p.4, q.4));
    let (c, s) = (r.cos_(), r.sin_());
    M4::affine(c * sx, s * sx, c * sx * k - s * sy, s * sx * k + c * sy, n(p.0, q.0), n(p.1, q.1))
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}
impl Rect {
    /// Everywhere, and nowhere
    pub const ALL: Rect = Rect { x: -1e9, y: -1e9, w: 2e9, h: 2e9 };
    pub const NONE: Rect = Rect { x: 1e9, y: 1e9, w: -2e9, h: -2e9 };
    pub fn arr(&self) -> [f32; 4] {
        [self.x, self.y, self.w, self.h]
    }
    pub fn has(&self, o: &Rect) -> bool {
        o.x >= self.x && o.y >= self.y && o.r() <= self.r() && o.b() <= self.b()
    }
    pub fn meets(&self, o: &Rect) -> bool {
        self.x < o.r() && o.x < self.r() && self.y < o.b() && o.y < self.b()
    }
    /// Smallest upright rectangle that contains this transformed rectangle.
    pub fn map(&self, m: &H) -> Rect {
        let h = &m.0;
        if h[1] == 0.0 && h[3] == 0.0 && h[6] == 0.0 && h[7] == 0.0 && h[8] == 1.0 {
            // Scaling and translation only
            let (a, b) = (h[0] * self.x + h[2], h[0] * self.r() + h[2]);
            let (c, d) = (h[4] * self.y + h[5], h[4] * self.b() + h[5]);
            return Rect { x: a.min(b), y: c.min(d), w: a.max(b) - a.min(b), h: c.max(d) - c.min(d) };
        }
        let p = [(self.x, self.y), (self.r(), self.y), (self.x, self.b()), (self.r(), self.b())].map(|p| m.at3(p.0, p.1));
        if p.iter().any(|p| p.2 <= 1e-4) {
            return Rect::ALL;
        }
        let f = |v: [f32; 4]| v.iter().fold((f32::MAX, f32::MIN), |a, v| (a.0.min(*v), a.1.max(*v)));
        let (x, y) = (f(p.map(|p| p.0 / p.2)), f(p.map(|p| p.1 / p.2)));
        Rect { x: x.0, y: y.0, w: x.1 - x.0, h: y.1 - y.0 }
    }
    pub fn new(x: f32, y: f32, w: f32, h: f32) -> Rect {
        Rect { x, y, w, h }
    }
    pub fn r(&self) -> f32 {
        self.x + self.w
    }
    pub fn b(&self) -> f32 {
        self.y + self.h
    }
    pub fn off(&self, x: f32, y: f32) -> Rect {
        Rect { x: self.x + x, y: self.y + y, ..*self }
    }
    pub fn inset(&self, e: [f32; 4]) -> Rect {
        Rect { x: self.x + e[3], y: self.y + e[0], w: (self.w - e[1] - e[3]).max(0.0), h: (self.h - e[0] - e[2]).max(0.0) }
    }
    pub fn grow(&self, v: f32) -> Rect {
        self.inset([-v; 4])
    }
    pub fn union(&self, o: &Rect) -> Rect {
        let (x, y) = (self.x.min(o.x), self.y.min(o.y));
        Rect { x, y, w: self.r().max(o.r()) - x, h: self.b().max(o.b()) - y }
    }
    pub fn inter(&self, o: &Rect) -> Rect {
        let (x, y) = (self.x.max(o.x), self.y.max(o.y));
        Rect { x, y, w: (self.r().min(o.r()) - x).max(0.0), h: (self.b().min(o.b()) - y).max(0.0) }
    }
    /// Rounding to the pixel, edge by edge.
    pub fn snap(&self) -> Rect {
        let r = |v: f32| (v + 0.5).floor();
        let (x, y) = (r(self.x), r(self.y));
        Rect { x, y, w: r(self.r()) - x, h: r(self.b()) - y }
    }
    pub fn empty(&self) -> bool {
        self.w <= 0.0 || self.h <= 0.0
    }
}

/// A rectangle placed in space, seen from the front from infinite z: x and y in pixels, z the depth.
#[derive(Clone, Debug)]
pub struct Poly {
    /// Number of the original plane
    pub n: usize,
    p: Vec<[f64; 3]>,
    /// Unit normal and distance
    k: [f64; 4],
    /// Half planes of the image that remain: a·x + b·y + c ≥ 0
    pub cuts: Vec<[f32; 3]>,
}
impl Poly {
    pub fn new(n: usize, m: &M4, r: &Rect) -> Option<Poly> {
        let (w, h) = (r.w.max(1.0), r.h.max(1.0));
        let m = m.0.map(|v| v as f64);
        let at = |x: f32, y: f32| -> [f64; 4] { std::array::from_fn(|i| m[i] * x as f64 + m[4 + i] * y as f64 + m[12 + i]) };
        let q = [at(r.x, r.y), at(r.x + w, r.y), at(r.x + w, r.y + h), at(r.x, r.y + h)];
        // What goes behind the eye is not seen
        const E: f64 = 1e-3;
        let mut p = vec![];
        for i in 0..4 {
            let (a, b) = (q[i], q[(i + 1) % 4]);
            if a[3] >= E {
                p.push([a[0] / a[3], a[1] / a[3], a[2] / a[3]])
            }
            if (a[3] >= E) != (b[3] >= E) {
                let t = (E - a[3]) / (b[3] - a[3]);
                let c: [f64; 3] = std::array::from_fn(|i| (a[i] + (b[i] - a[i]) * t) / E);
                p.push(c)
            }
        }
        if p.len() < 3 {
            return None;
        }
        // Normal by the sum of products (Newell)
        let mut k = [0.0; 3];
        for i in 0..p.len() {
            let (a, b) = (p[i], p[(i + 1) % p.len()]);
            k[0] += (a[1] - b[1]) * (a[2] + b[2]);
            k[1] += (a[2] - b[2]) * (a[0] + b[0]);
            k[2] += (a[0] - b[0]) * (a[1] + b[1])
        }
        let l = (k[0] * k[0] + k[1] * k[1] + k[2] * k[2]).sqrt();
        if l.is_nan() || l < 1e-9 {
            return None;
        }
        let k = k.map(|v| v / l);
        let c = p.iter().fold([0.0; 3], |s, a| std::array::from_fn(|i| s[i] + a[i] / p.len() as f64));
        Some(Poly { n, k: [k[0], k[1], k[2], k[0] * c[0] + k[1] * c[1] + k[2] * c[2]], p, cuts: vec![] })
    }
}
/// Sorts the planes from the farthest to the nearest (binary space partitioning), cutting those that go
/// through each other. Coinciding planes keep their order.
pub fn order(mut v: Vec<Poly>, out: &mut Vec<Poly>, depth: usize) {
    // Chromium's tolerance, in pixels
    const E: f64 = 0.05;
    if v.len() < 2 || depth > 200 {
        out.append(&mut v);
        return;
    }
    let mut it = v.into_iter();
    let Some(root) = it.next() else { return };
    let k = root.k;
    let (mut same, mut front, mut back) = (vec![root], vec![], vec![]);
    for q in it {
        let d: Vec<f64> = q.p.iter().map(|p| k[0] * p[0] + k[1] * p[1] + k[2] * p[2] - k[3]).collect();
        let (lo, hi) = d.iter().fold((0f64, 0f64), |a, v| (a.0.min(*v), a.1.max(*v)));
        if lo >= -E && hi <= E {
            same.push(q)
        } else if lo >= -E {
            front.push(q)
        } else if hi <= E {
            back.push(q)
        } else {
            let part = |s: f64| {
                let mut o = vec![];
                for i in 0..q.p.len() {
                    let j = (i + 1) % q.p.len();
                    let (a, b, da, db) = (q.p[i], q.p[j], d[i] * s, d[j] * s);
                    if da >= 0.0 {
                        o.push(a)
                    }
                    if (da > 0.0 && db < 0.0) || (da < 0.0 && db > 0.0) {
                        let t = da / (da - db);
                        o.push(std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t))
                    }
                }
                let mut r = q.clone();
                r.p = o;
                // Seen from the front, the side of the plane becomes a half plane of the image
                if q.k[2].abs() > 1e-9 {
                    let z = [-q.k[0] / q.k[2], -q.k[1] / q.k[2], q.k[3] / q.k[2]];
                    let c = [k[0] + k[2] * z[0], k[1] + k[2] * z[1], k[2] * z[2] - k[3]];
                    let l = (c[0] * c[0] + c[1] * c[1]).sqrt().max(1e-12);
                    r.cuts.push(c.map(|v| (v * s / l) as f32))
                }
                r
            };
            front.push(part(1.0));
            back.push(part(-1.0))
        }
    }
    let (far, near) = if k[2] >= 0.0 { (back, front) } else { (front, back) };
    order(far, out, depth + 1);
    out.append(&mut same);
    order(near, out, depth + 1)
}
/// The part of a convex polygon on the right side of a line.
pub fn half(p: &[(f32, f32)], c: &[f32; 3]) -> Vec<(f32, f32)> {
    let d = |a: &(f32, f32)| c[0] * a.0 + c[1] * a.1 + c[2];
    let mut o = vec![];
    for (i, a) in p.iter().enumerate() {
        let b = &p[(i + 1) % p.len()];
        let (da, db) = (d(a), d(b));
        if da >= 0.0 {
            o.push(*a)
        }
        if (da > 0.0 && db < 0.0) || (da < 0.0 && db > 0.0) {
            let t = da / (da - db);
            o.push((a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t))
        }
    }
    o
}
