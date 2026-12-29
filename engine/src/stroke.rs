//! Outlines: strokes, joins, caps, dashes, rounded rectangles.
use crate::maths::Maths;
use crate::fonts::Seg;
use crate::geom::Rect;
use crate::raster::{Path, polys};

type P = (f32, f32);
const K: f32 = 0.5522848;

/// Radii [top left, top right, bottom right, bottom left] and shape of the corners.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RRect {
    pub r: Rect,
    pub rad: [(f32, f32); 4],
    pub shape: [f32; 4],
    /// Per corner, inset of the starting and ending edges (clockwise) from the original box:
    /// a bevelled, scooped or notched corner keeps its radii and shifts along its normals.
    pub cut: [(f32, f32); 4],
}
/// The corner follows an offset of its original curve instead of changing radius.
fn moved(s: f32) -> bool {
    s != 2.0 && !s.is_infinite()
}
impl RRect {
    pub fn rect(r: Rect) -> RRect {
        RRect { r, rad: [(0.0, 0.0); 4], shape: [2.0; 4], cut: [(0.0, 0.0); 4] }
    }
    pub fn square(&self) -> bool {
        self.rad.iter().zip(&self.shape).all(|(r, s)| r.0 <= 0.0 || r.1 <= 0.0 || s.is_infinite())
    }
    /// Reduces the radii that overlap.
    pub fn fit(mut self) -> RRect {
        let r = &self.rad;
        let mut f = 1f32;
        for (s, l) in [(r[0].0 + r[1].0, self.r.w), (r[3].0 + r[2].0, self.r.w), (r[0].1 + r[3].1, self.r.h), (r[1].1 + r[2].1, self.r.h)] {
            if s > l && s > 0.0 {
                f = f.min(l / s)
            }
        }
        if f < 1.0 {
            for x in self.rad.iter_mut() {
                *x = (x.0 * f, x.1 * f)
            }
        }
        self
    }
    /// Inner edge: top, right, bottom, left.
    pub fn inset(&self, e: [f32; 4]) -> RRect {
        let s = |v: f32, d: f32| (v - d).max(0.0);
        let r = &self.rad;
        let rad = [(s(r[0].0, e[3]), s(r[0].1, e[0])), (s(r[1].0, e[1]), s(r[1].1, e[0])), (s(r[2].0, e[1]), s(r[2].1, e[2])), (s(r[3].0, e[3]), s(r[3].1, e[2]))];
        RRect {
            r: self.r.inset(e),
            rad: std::array::from_fn(|i| if moved(self.shape[i]) { r[i] } else { rad[i] }),
            shape: self.shape,
            cut: std::array::from_fn(|i| (self.cut[i].0 + e[(i + 3) % 4], self.cut[i].1 + e[i])),
        }
    }
    /// Enlarges, every radius grows by the same amount (outer outlines).
    pub fn widen(&self, v: f32) -> RRect {
        let mut q = self.outset(v);
        if v > 0.0 {
            for i in (0..4).filter(|i| self.shape[*i] == 2.0 && self.rad[*i].0 > 0.0 && self.rad[*i].1 > 0.0) {
                q.rad[i] = (self.rad[i].0 + v, self.rad[i].1 + v)
            }
        }
        q
    }
    /// Enlarges, small radii grow less (shadows, outlines).
    pub fn outset(&self, v: f32) -> RRect {
        if v <= 0.0 {
            return self.inset([-v; 4]);
        }
        // The larger the share of the box the corner covers, the more it grows
        let part = |i: usize| 2.0 * (self.rad[i].0 / self.r.w.max(1e-3)).min(self.rad[i].1 / self.r.h.max(1e-3));
        let f = |x: f32, c: f32| if x <= 0.0 { 0.0 } else if x >= v || c >= 1.0 { x + v } else { x + v * (1.0 + (x / v - 1.0).powi(3) * (1.0 - c.powi(3))) };
        // A convex corner keeps its curve, widened; the others shift
        let grown = |i: usize| !moved(self.shape[i]) || self.shape[i] >= 2.0;
        RRect {
            r: self.r.grow(v),
            rad: std::array::from_fn(|i| if grown(i) { (f(self.rad[i].0, part(i)), f(self.rad[i].1, part(i))) } else { self.rad[i] }),
            shape: self.shape,
            cut: std::array::from_fn(|i| if grown(i) { self.cut[i] } else { (self.cut[i].0 - v, self.cut[i].1 - v) }),
        }
    }
    pub fn path(&self) -> Path {
        let mut p = vec![];
        self.add(&mut p);
        p
    }
    pub fn add(&self, p: &mut Path) {
        let r = &self.r;
        if self.square() {
            p.extend([Seg::M(r.x, r.y), Seg::L(r.r(), r.y), Seg::L(r.r(), r.b()), Seg::L(r.x, r.b()), Seg::Z]);
            return;
        }
        let d = &self.rad;
        // A radius larger than the box (inner edge): the curve stops at the edges
        let over = |a: f32, b: f32, l: f32| a + b > l + 0.01;
        if self.shape == [2.0; 4] && (over(d[0].0, d[1].0, r.w) || over(d[3].0, d[2].0, r.w) || over(d[0].1, d[3].1, r.h) || over(d[1].1, d[2].1, r.h)) {
            // Each corner removes from the box what sticks out of its quarter ellipse
            let mut v = vec![(r.x, r.y), (r.r(), r.y), (r.r(), r.b()), (r.x, r.b())];
            for (i, (rx, ry)) in d.iter().copied().enumerate().filter(|x| x.1.0 > 0.0 && x.1.1 > 0.0) {
                let (sx, sy) = ([-1.0, 1.0, 1.0, -1.0][i], [-1.0, -1.0, 1.0, 1.0][i]);
                let (cx, cy) = (if sx < 0.0 { r.x + rx } else { r.r() - rx }, if sy < 0.0 { r.y + ry } else { r.b() - ry });
                let n = ((rx.max(ry)).sqrt() * 4.0).ceil().clamp(8.0, 200.0) as usize;
                let at = |k: usize| {
                    let (s, c) = (k as f32 / n as f32 * std::f32::consts::FRAC_PI_2).sin_cos_();
                    (cx + sx * rx * c, cy + sy * ry * s)
                };
                for k in 0..n {
                    let (a, b) = (at(k), at(k + 1));
                    let side = |p: P| ((b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0)) * sx * sy;
                    v = (0..v.len()).flat_map(|j| {
                        let (p, q) = (v[j], v[(j + 1) % v.len()]);
                        let (s, t) = (side(p), side(q));
                        let cut = ((s >= 0.0) != (t >= 0.0)).then(|| (p.0 + (q.0 - p.0) * s / (s - t), p.1 + (q.1 - p.1) * s / (s - t)));
                        (s >= 0.0).then_some(p).into_iter().chain(cut)
                    }).collect();
                }
            }
            for (i, a) in v.iter().enumerate() {
                p.push(if i == 0 { Seg::M(a.0, a.1) } else { Seg::L(a.0, a.1) })
            }
            if !v.is_empty() {
                p.push(Seg::Z)
            }
            return;
        }
        // Start at the top left: the dashes of a border depend on it
        let any = self.shape.iter().any(|s| *s < 2.0);
        if !any {
            p.push(Seg::M(r.x + d[0].0, r.y))
        }
        let from = p.len();
        let corner = |p: &mut Path, i: usize, a: P, c: P, b: P| {
            // from a to b around the corner c
            if !moved(self.shape[i]) || d[i].0 <= 0.0 || d[i].1 <= 0.0 {
                p.push(Seg::L(a.0, a.1))
            }
            if (a.0 == b.0 && a.1 == b.1) || d[i].0 <= 0.0 || d[i].1 <= 0.0 {
                p.push(Seg::L(c.0, c.1));
                p.push(Seg::L(b.0, b.1));
                return;
            }
            let s = self.shape[i];
            if s == 2.0 {
                p.push(Seg::C(a.0 + (c.0 - a.0) * K, a.1 + (c.1 - a.1) * K, b.0 + (c.0 - b.0) * K, b.1 + (c.1 - b.1) * K, b.0, b.1))
            } else if s.is_infinite() {
                p.push(Seg::L(c.0, c.1));
                p.push(Seg::L(b.0, b.1))
            } else {
                shaped(p, a, c, b, s, self.cut[i].0, self.cut[i].1)
            }
        };
        let mut mark = [from; 5];
        corner(p, 1, (r.r() - d[1].0, r.y), (r.r(), r.y), (r.r(), r.y + d[1].1));
        mark[1] = p.len();
        corner(p, 2, (r.r(), r.b() - d[2].1), (r.r(), r.b()), (r.r() - d[2].0, r.b()));
        mark[2] = p.len();
        corner(p, 3, (r.x + d[3].0, r.b()), (r.x, r.b()), (r.x, r.b() - d[3].1));
        mark[3] = p.len();
        corner(p, 0, (r.x, r.y + d[0].1), (r.x, r.y), (r.x + d[0].0, r.y));
        mark[4] = p.len();
        if any {
            uncross(p, mark);
            if let Seg::L(x, y) = p[from] {
                p[from] = Seg::M(x, y)
            }
        }
        p.push(Seg::Z)
    }
}
/// Two neighbouring corners that cross stop where they meet.
fn uncross(p: &mut Path, mark: [usize; 5]) {
    let end = |s: &Seg| match *s {
        Seg::M(x, y) | Seg::L(x, y) | Seg::Q(_, _, x, y) | Seg::C(_, _, _, _, x, y) | Seg::K(_, _, _, x, y) => (x, y),
        Seg::Z => (0.0, 0.0),
    };
    let edge = [(0.0, 1.0), (-1.0, 0.0), (0.0, -1.0), (1.0, 0.0)];
    let back = |i: usize| {
        let (a, b) = (end(&p[mark[i + 1] - 1]), end(&p[mark[(i + 1) % 4]]));
        (b.0 - a.0) * edge[i].0 + (b.1 - a.1) * edge[i].1 < -0.01
    };
    if !(0..4).any(back) {
        return;
    }
    let mut c: [Vec<P>; 4] = std::array::from_fn(|i| {
        let mut v: Vec<P> = vec![];
        for s in &p[mark[i]..mark[i + 1]] {
            if let (Seg::C(x1, y1, x2, y2, x, y), Some(&a)) = (*s, v.last()) {
                for k in 1..=24 {
                    let t = k as f32 / 24.0;
                    let u = 1.0 - t;
                    let f = |a: f32, b: f32, c: f32, d: f32| u * u * u * a + 3.0 * u * u * t * b + 3.0 * u * t * t * c + t * t * t * d;
                    v.push((f(a.0, x1, x2, x), f(a.1, y1, y2, y)))
                }
            } else {
                v.push(end(s))
            }
        }
        v
    });
    for i in 0..4 {
        let j = (i + 1) % 4;
        // First meeting point when following the first corner
        let hit = (1..c[i].len()).find_map(|a| {
            let (p0, p1) = (c[i][a - 1], c[i][a]);
            (1..c[j].len()).rev().find_map(|b| {
                let (q0, q1) = (c[j][b - 1], c[j][b]);
                let (d, e) = ((p1.0 - p0.0, p1.1 - p0.1), (q1.0 - q0.0, q1.1 - q0.1));
                let z = d.0 * e.1 - d.1 * e.0;
                let g = (q0.0 - p0.0, q0.1 - p0.1);
                let (t, u) = ((g.0 * e.1 - g.1 * e.0) / z, (g.0 * d.1 - g.1 * d.0) / z);
                (z != 0.0 && (0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u)).then(|| (a, b, (p0.0 + d.0 * t, p0.1 + d.1 * t)))
            })
        });
        if let Some((a, b, x)) = hit {
            c[i].truncate(a);
            c[i].push(x);
            c[j].drain(..b);
            c[j].insert(0, x)
        }
    }
    p.truncate(mark[0]);
    p.extend(c.iter().flatten().map(|v| Seg::L(v.0, v.1)))
}
/// Superellipse corner `s`, from `a` to `b` around the corner `c` of the current box. `ta`, `tb`:
/// inset of the two edges from the original box, where the curve has its true radii.
fn shaped(p: &mut Path, a: P, c: P, b: P, s: f32, ta: f32, tb: f32) {
    // Space of the corner: `u` along the starting edge, `v` inwards, both from the corner
    let (rx, ry) = (((a.0 - c.0).abs() + (a.1 - c.1).abs()), ((b.0 - c.0).abs() + (b.1 - c.1).abs()));
    let (du, dv) = (((a.0 - c.0) / rx, (a.1 - c.1) / rx), ((b.0 - c.0) / ry, (b.1 - c.1) / ry));
    let at = |u: f32, v: f32| Seg::L(c.0 + du.0 * u + dv.0 * v, c.1 + du.1 * u + dv.1 * v);
    // Tangent at the start: that of a quadratic curve through the middle of the corner
    let q = 2.0 * 0.5f32.powf_(1.0 / s.clamp(0.5, 2.0)) - 0.5;
    let unit = |x: f32, y: f32| {
        let l = x.hypot_(y).max(1e-6);
        (x / l, y / l)
    };
    let (na, nb) = (unit((1.0 - q) * ry, q * rx), unit(q * ry, (1.0 - q) * rx));
    // Ends of the shifted curve, measured from the corner of the current box
    let (a1, b1) = ((rx + na.0 * ta - tb, na.1 * ta - ta), (nb.0 * tb - tb, ry + nb.1 * tb - ta));
    let mut v: Vec<P> = vec![a1];
    let (w, h) = (a1.0 - b1.0, b1.1 - a1.1);
    if w > 0.0 && h > 0.0 {
        if s <= 0.001 {
            v.push((a1.0, b1.1))
        } else if s != 1.0 {
            // A concave curve is the mirror of the opposite convex curve
            let (e, hollow) = if s < 1.0 { (2.0 * s, true) } else { (2.0 / s, false) };
            let n = 48;
            for k in 1..n {
                let t = std::f32::consts::FRAC_PI_2 * k as f32 / n as f32;
                let (x, y) = (t.cos_().powf_(e), t.sin_().powf_(e));
                v.push(if hollow { (b1.0 + w * x, a1.1 + h * y) } else { (a1.0 - w * y, b1.1 - h * x) })
            }
        }
    }
    v.push(b1);
    // Enlarged edges: the curve continues straight to the edge
    if a1.1 > 0.0 {
        let k = a1.1 / na.0.max(1e-6);
        v.insert(0, (a1.0 + na.1 * k, 0.0))
    }
    if b1.0 > 0.0 {
        let k = b1.0 / nb.1.max(1e-6);
        v.push((0.0, b1.1 + nb.0 * k))
    }
    // Shrunk edges: only the part inside the box remains
    for side in 0..2 {
        let d = |p: &P| if side == 0 { p.1 } else { p.0 };
        let mut o: Vec<P> = Vec::with_capacity(v.len());
        for (i, z) in v.iter().enumerate() {
            if i > 0 {
                let y = v[i - 1];
                if (d(&y) < 0.0) != (d(z) < 0.0) {
                    let t = d(&y) / (d(&y) - d(z));
                    o.push((y.0 + (z.0 - y.0) * t, y.1 + (z.1 - y.1) * t))
                }
            }
            if d(z) >= 0.0 {
                o.push(*z)
            }
        }
        v = o
    }
    if v.is_empty() {
        v.push((0.0, 0.0))
    }
    p.extend(v.into_iter().map(|z| at(z.0, z.1)))
}
pub fn ellipse(cx: f32, cy: f32, rx: f32, ry: f32) -> Path {
    let (a, b) = (rx * K, ry * K);
    vec![
        Seg::M(cx + rx, cy),
        Seg::C(cx + rx, cy + b, cx + a, cy + ry, cx, cy + ry),
        Seg::C(cx - a, cy + ry, cx - rx, cy + b, cx - rx, cy),
        Seg::C(cx - rx, cy - b, cx - a, cy - ry, cx, cy - ry),
        Seg::C(cx + a, cy - ry, cx + rx, cy - b, cx + rx, cy),
        Seg::Z,
    ]
}

#[derive(Clone, Debug)]
pub struct Stroke {
    pub w: f32,
    /// 0 butt, 1 round, 2 square
    pub cap: u8,
    /// 0 miter, 1 round, 2 bevel
    pub join: u8,
    pub miter: f32,
    pub dash: Vec<f32>,
    pub off: f32,
}
impl Stroke {
    pub fn new(w: f32) -> Stroke {
        Stroke { w, cap: 0, join: 0, miter: 4.0, dash: vec![], off: 0.0 }
    }
}

fn norm(a: P, b: P) -> P {
    let (x, y) = (b.0 - a.0, b.1 - a.1);
    let l = (x * x + y * y).sqrt();
    if l < 1e-9 { (0.0, 0.0) } else { (x / l, y / l) }
}

/// Filled path that covers the stroke (non-zero rule), drawn at scale `z`.
pub fn stroke(p: &Path, s: &Stroke, z: f32) -> Path {
    crate::trace::outline(p, s, z)
}

/// Length of an outline.
pub fn length(v: &[P], closed: bool) -> f32 {
    let mut l = 0.0;
    for i in 0..v.len() - if closed { 0 } else { 1 } {
        let (a, b) = (v[i], v[(i + 1) % v.len()]);
        l += ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt()
    }
    l
}
/// Point and angle (radians) at a given distance along a path.
pub fn point_at(p: &Path, d: f32) -> Option<(f32, f32, f32)> {
    let mut d = d;
    let mut last = None;
    for (mut v, closed) in polys(p, 0.001) {
        v.dedup();
        if closed && v.len() > 1 && v[0] == v[v.len() - 1] {
            v.pop();
        }
        let n = v.len();
        let segs = n - if closed && n > 1 { 0 } else { 1.min(n) };
        let dir = |i: usize| (v[(i + 1) % n].1 - v[i].1).atan2_(v[(i + 1) % n].0 - v[i].0);
        for i in 0..segs {
            let (a, b) = (v[i], v[(i + 1) % n]);
            let l = ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt();
            let an = dir(i);
            // On a curve, the angle goes without a jump from one small segment to the next
            let turn = |t: f32| {
                let k = if t < 0.5 { if i > 0 { Some(i - 1) } else if closed { Some(segs - 1) } else { None } } else if i + 1 < segs { Some(i + 1) } else if closed { Some(0) } else { None };
                let z = k.map_or(0.0, |k| (dir(k) - an + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI);
                an + if z.abs() < 0.1 { z * (t - 0.5).abs() } else { 0.0 }
            };
            if d <= l {
                let t = d / l;
                return Some((a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t, turn(t)));
            }
            d -= l;
            last = Some((b.0, b.1, turn(1.0)))
        }
    }
    last
}
pub fn path_len(p: &Path) -> f32 {
    polys(p, 0.001).iter().filter(|v| v.0.len() > 1).map(|v| length(&v.0, v.1)).sum()
}
