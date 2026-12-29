//! Gradients and repeated images of backgrounds.
use crate::maths::Maths;
use crate::color::{Color, Hue, Sp, mix};
use crate::geom::*;
use crate::raster::{Paint, Shader};
use crate::photos::Pixels;
use crate::res::Bitmap;
use std::sync::Arc;
use crate::style::*;

pub enum GK {
    /// t = (u·a + v·b + c)
    Lin(f32, f32, f32),
    /// centre and radii
    Rad(f32, f32, f32, f32),
    /// centre, starting angle (degrees)
    Con(f32, f32, f32),
}
pub struct GradF {
    pub k: GK,
    /// Premultiplied positions and colours
    pub s: Vec<(f32, [f32; 4])>,
    pub rep: bool,
}
fn pmf(c: &Color) -> [f32; 4] {
    let v = c.srgb();
    [v[0] * v[3], v[1] * v[3], v[2] * v[3], v[3]]
}
fn extent(e: (&Extent, &Extent), circle: bool, cx: f32, cy: f32, w: f32, h: f32) -> (f32, f32) {
    let (l, r, t, b) = (cx.abs(), (w - cx).abs(), cy.abs(), (h - cy).abs());
    match e.0 {
        Extent::Len(x) => {
            let rx = x.get(w);
            if circle {
                return (rx, rx);
            }
            let ry = if let Extent::Len(y) = e.1 { y.get(h) } else { rx };
            (rx, ry)
        }
        Extent::ClosestSide | Extent::ClosestCorner | Extent::FarthestSide | Extent::FarthestCorner => {
            let close = matches!(e.0, Extent::ClosestSide | Extent::ClosestCorner);
            let (sx, sy) = if close { (l.min(r), t.min(b)) } else { (l.max(r), t.max(b)) };
            let corner = matches!(e.0, Extent::ClosestCorner | Extent::FarthestCorner);
            if circle {
                if corner {
                    let d = (sx * sx + sy * sy).sqrt();
                    return (d, d);
                }
                let d = if close { sx.min(sy) } else { sx.max(sy) };
                return (d, d);
            }
            if corner { (sx * std::f32::consts::SQRT_2, sy * std::f32::consts::SQRT_2) } else { (sx, sy) }
        }
    }
}
pub fn radius(e: (&Extent, &Extent), circle: bool, cx: f32, cy: f32, w: f32, h: f32) -> (f32, f32) {
    extent(e, circle, cx, cy, w, h)
}
/// Sequence of colours ready to read: interpolation in the requested space.
pub fn ramp(st: &[(f32, Color)], sp: Sp, hue: Hue) -> Vec<(f32, [f32; 4])> {
    let mut o: Vec<(f32, [f32; 4])> = vec![];
    for (i, s) in st.iter().enumerate() {
        if i > 0 && s.0 > st[i - 1].0 {
            let p = &st[i - 1];
            let direct = matches!(sp, Sp::Srgb | Sp::Legacy) && [p.1, s.1].iter().all(|c| c.is_legacy() || (c.s == Sp::Srgb && c.c.iter().all(|x| !x.is_nan()))) && !p.1.a.is_nan() && !s.1.a.is_nan();
            if !direct {
                let n = if matches!(sp, Sp::Hsl | Sp::Hwb | Sp::Lch | Sp::Oklch) { 240 } else { 48 };
                // The colours at the ends also follow the space ("none" components)
                o.push((p.0, pmf(&mix(&p.1, &s.1, 0.0, sp, hue))));
                for k in 1..n {
                    let t = k as f32 / n as f32;
                    o.push((p.0 + (s.0 - p.0) * t, pmf(&mix(&p.1, &s.1, t, sp, hue))))
                }
                o.push((s.0, pmf(&mix(&p.1, &s.1, 1.0, sp, hue))));
                continue;
            }
        }
        o.push((s.0, pmf(&s.1)))
    }
    o
}
impl GradF {
    pub fn new(g: &Grad, w: f32, h: f32, cur: Color) -> GradF {
        let mut pts = [(0.0, 0.0); 2];
        let mut between = |p: [(f32, f32); 2]| {
            pts = p;
            between(p)
        };
        let (k, len) = match &g.kind {
            GKind::Angle(a) => between(ends(*a, w, h)),
            GKind::Corner(x, y) if *x == 0.0 || *y == 0.0 => between(ends(if *x == 0.0 { if *y < 0.0 { 0.0 } else { 180.0 } } else if *x > 0.0 { 90.0 } else { 270.0 }, w, h)),
            GKind::Corner(x, y) => {
                let (rise, run) = (if *y > 0.0 { -w } else { w }, if *x < 0.0 { -h } else { h });
                between(ends(90.0 - rise.atan2_(run).to_degrees(), w, h))
            }
            GKind::Radial(c, ex, ey, at) => {
                let (cx, cy) = (at.0.raw(w), at.1.raw(h));
                let (rx, ry) = extent((ex, ey), *c, cx, cy, w, h);
                (GK::Rad(cx, cy, rx, ry), rx)
            }
            GKind::Conic(a, at) => (GK::Con(at.0.raw(w), at.1.raw(h), *a), 360.0),
        };
        // Positions
        let mut v: Vec<(Option<f32>, Option<Color>)> = g.stops.iter().map(|s| (s.pos.as_ref().map(|p| if len > 0.0 { p.raw(len) / len } else if g.repeating { p.raw(1.0) - p.raw(0.0) } else { let r = p.raw(0.0); if r > 0.0 { 1.0 } else { p.raw(1.0) } }), s.color.map(|c| if is_cur(&c) { cur } else { c }))).collect();
        let n = v.len();
        if n == 0 {
            return GradF { k, s: vec![], rep: false };
        }
        if v[0].0.is_none() {
            v[0].0 = Some(0.0)
        }
        if v[n - 1].0.is_none() {
            v[n - 1].0 = Some(1.0)
        }
        let mut m = f32::MIN;
        for s in v.iter_mut() {
            if let Some(p) = s.0.as_mut() {
                *p = p.max(m);
                m = *p
            }
        }
        let mut i = 0;
        while i < n {
            if v[i].0.is_none() {
                let j = (i..n).find(|j| v[*j].0.is_some()).unwrap();
                let (a, b) = (v[i - 1].0.unwrap(), v[j].0.unwrap());
                for q in i..j {
                    v[q].0 = Some(a + (b - a) * (q - i + 1) as f32 / (j - i + 1) as f32)
                }
                i = j
            }
            i += 1
        }
        let mut st: Vec<(f32, Color)> = vec![];
        for i in 0..n {
            let p = v[i].0.unwrap();
            match v[i].1 {
                Some(c) => st.push((p, c)),
                None => {
                    // Midpoint hint
                    let (Some(a), Some(b)) = (st.last().copied(), v.get(i + 1).and_then(|x| Some((x.0?, x.1?)))) else { continue };
                    let d = b.0 - a.0;
                    if d <= 0.0 {
                        continue;
                    }
                    let h = (p - a.0) / d;
                    if h <= 0.0 {
                        st.push((a.0, b.1))
                    } else if h >= 1.0 {
                        st.push((b.0, a.1))
                    } else if (h - 0.5).abs() > 1e-6 {
                        // Nine more stops, packed on the longest side
                        let e = 0.5f32.ln_() / h.ln_();
                        let (l, r) = (p - a.0, b.0 - p);
                        let at = |i: usize| match i {
                            _ if l > r && i < 7 => a.0 + l * (7 + i) as f32 / 13.0,
                            _ if l > r => p + r * (i - 6) as f32 / 3.0,
                            0 | 1 => a.0 + l * (i + 1) as f32 / 3.0,
                            _ => p + r * (i - 2) as f32 / 13.0,
                        };
                        for t in (0..9).map(at) {
                            st.push((t, mix(&a.1, &b.1, ((t - a.0) / d).powf_(e), g.space, g.hue)))
                        }
                    }
                }
            }
        }
        let (first, last) = (st.first().map_or(0.0, |s| s.0), st.last().map_or(1.0, |s| s.0));
        // Repeated around a zero radius: the average colour
        if g.repeating && matches!(k, GK::Rad(_, _, rx, ry) if rx <= 0.0 && ry <= 0.0) && last > first {
            let v: Vec<[f32; 4]> = st.iter().map(|s| s.1.srgb()).collect();
            let c: [f32; 4] = std::array::from_fn(|j| (1..st.len()).map(|i| (st[i].0 - st[i - 1].0) / (last - first) * (v[i][j] + v[i - 1][j]) * 0.5).sum());
            return GradF { k, s: vec![(0.0, [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]])], rep: false };
        }
        let (mut k, mut s) = (k, ramp(&st, g.space, g.hue));
        // The stops that stick out, or that repeat, are brought between 0 and 1 by moving the ends
        if let GK::Lin(..) = k && (g.repeating || first < 0.0 || last > 1.0) && last - first > 1e-6 {
            let [a, b] = pts;
            let d = (b.0 - a.0, b.1 - a.1);
            k = self::between([(a.0 + first * d.0, a.1 + first * d.1), (b.0 + (last - 1.0) * d.0, b.1 + (last - 1.0) * d.1)]).0;
            s.iter_mut().for_each(|x| x.0 = (x.0 - first) / (last - first));
        }
        GradF { k, s, rep: g.repeating }
    }
    pub fn color(&self, t: f32) -> [f32; 4] {
        self.color_near(t, &mut 0)
    }
    /// `at`: the slice of the last call, where the next one falls almost always.
    fn color_near(&self, t: f32, at: &mut usize) -> [f32; 4] {
        let s = &self.s;
        let n = s.len();
        let mut t = t;
        if self.rep {
            let (a, b) = (s[0].0, s[n - 1].0);
            if b - a <= 1e-6 {
                return s[n - 1].1;
            }
            t = a + (t - a).rem_euclid(b - a)
        }
        if t.is_nan() {
            return s[n - 1].1;
        }
        if t < s[0].0 {
            return s[0].1;
        }
        if t >= s[n - 1].0 {
            return s[n - 1].1;
        }
        let i = match *at {
            i if i > 0 && i < n && s[i - 1].0 <= t && t < s[i].0 => i,
            _ => s.partition_point(|x| x.0 <= t),
        };
        *at = i;
        let (a, b) = (&s[i - 1], &s[i]);
        let k = (t - a.0) / (b.0 - a.0);
        std::array::from_fn(|j| a.1[j] + (b.1[j] - a.1[j]) * k)
    }
    pub fn at(&self, u: f32, v: f32) -> [f32; 4] {
        self.near(u, v, &mut 0)
    }
    fn near(&self, u: f32, v: f32, near: &mut usize) -> [f32; 4] {
        if self.s.is_empty() {
            return [0.0; 4];
        }
        let t = match self.k {
            GK::Lin(a, b, c) => u * a + v * b + c,
            GK::Rad(cx, cy, rx, ry) => {
                if rx <= 0.0 || ry <= 0.0 {
                    if rx <= 0.0 && ry <= 0.0 || self.rep { return self.s[self.s.len() - 1].1 }
                    if ry <= 0.0 { return self.s[self.s.len() - 1].1 }
                    ((v - cy) / ry).abs().max(1e9)
                } else {
                    let (x, y) = ((u - cx) / rx, (v - cy) / ry);
                    (x * x + y * y).sqrt()
                }
            }
            GK::Con(cx, cy, a) => ((u - cx).atan2_(cy - v).to_degrees() - a).rem_euclid(360.0) / 360.0,
        };
        self.color_near(t, near)
    }
}
/// Ends of a linear gradient in a box, in the order and with the roundings of Chromium.
fn ends(a: f32, w: f32, h: f32) -> [(f32, f32); 2] {
    let a = a.rem_euclid(360.0);
    if a == 0.0 {
        return [(0.0, h), (0.0, 0.0)];
    }
    if a == 90.0 {
        return [(0.0, 0.0), (w, 0.0)];
    }
    if a == 180.0 {
        return [(0.0, 0.0), (0.0, h)];
    }
    if a == 270.0 {
        return [(w, 0.0), (0.0, 0.0)];
    }
    let slope = (90.0 - a).to_radians().tan_();
    let across = -1.0 / slope;
    let (hw, hh) = (w / 2.0, h / 2.0);
    let (x, y) = if a < 90.0 { (hw, hh) } else if a < 180.0 { (hw, -hh) } else if a < 270.0 { (-hw, -hh) } else { (-hw, hh) };
    let c = y - across * x;
    let x = c / (slope - across);
    let y = across * x + c;
    [(hw - x, hh + y), (hw + x, hh - y)]
}
/// From the starting point (0) to the ending point (1): the first row of the matrix that Chromium applies to the pixels.
fn between([a, b]: [(f32, f32); 2]) -> (GK, f32) {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let l = (dx * dx + dy * dy).sqrt();
    if l <= 0.0 {
        return (GK::Lin(0.0, 0.0, 1.0), l);
    }
    let i = 1.0 / l;
    let (x, y) = (dx * i, dy * i);
    (GK::Lin(x * i, y * i, ((1.0 - x) * a.0 - y * a.1 - a.0) * i), l)
}
/// `a·b + c·d` rounded only once.
fn sums(a: f32, b: f32, c: f32, d: f32) -> f32 {
    (a as f64 * b as f64 + c as f64 * d as f64) as f32
}
pub fn is_cur(c: &Color) -> bool {
    c.a.is_nan() && c.c.iter().all(|x| x.is_nan())
}
pub fn to8(c: [f32; 4]) -> [u8; 4] {
    // The conversion already clamps between 0 and 255
    c.map(|x| (x * 255.0 + 0.5) as u8)
}
/// `to8` for a whole line: colours in packets, so that the processor converts several at once.
fn row8(o: &mut [[u8; 4]], mut f: impl FnMut(usize) -> [f32; 4]) {
    let mut buf = [[0f32; 4]; 64];
    for (n, o) in o.chunks_mut(64).enumerate() {
        for (i, b) in buf[..o.len()].iter_mut().enumerate() {
            *b = f(n * 64 + i)
        }
        for (o, x) in o.as_flattened_mut().iter_mut().zip(buf.as_flattened()) {
            let v = x * 255.0 + 0.5;
            let v = if v > 0.0 { v } else { 0.0 };
            let v = if v < 255.0 { v } else { 255.0 };
            // Between 0 and 255: the direct conversion is safe
            *o = unsafe { v.to_int_unchecked::<i32>() } as u8
        }
    }
}

/// Position between two texels: the first one, then the advance towards the second in sixteenths, like Chromium's images.
#[inline]
pub fn step(t: f32) -> (i64, u32) {
    let k = ((t + 1e-4) * 16.0).floor() as i64;
    (k >> 4, (k & 15) as u32)
}
/// Mix of four neighbouring texels, `a` and `c` in sixteenths. The result is rounded down.
#[inline]
pub fn blend(p: [u8; 4], q: [u8; 4], r: [u8; 4], z: [u8; 4], a: u32, c: u32) -> [u8; 4] {
    let (kp, kq, kr, kz) = ((16 - a) * (16 - c), a * (16 - c), (16 - a) * c, a * c);
    std::array::from_fn(|k| ((p[k] as u32 * kp + q[k] as u32 * kq + r[k] as u32 * kr + z[k] as u32 * kz) >> 8) as u8)
}
/// The same mix without steps or loss, for a rotated image or one prepared in advance.
#[inline]
pub fn smooth(p: [u8; 4], q: [u8; 4], r: [u8; 4], z: [u8; 4], a: f32, c: f32) -> [u8; 4] {
    let (kp, kq, kr, kz) = ((1.0 - a) * (1.0 - c), a * (1.0 - c), (1.0 - a) * c, a * c);
    std::array::from_fn(|k| (p[k] as f32 * kp + q[k] as f32 * kq + r[k] as f32 * kr + z[k] as f32 * kz + 0.5) as u8)
}

pub enum Src {
    Grad(GradF),
    Color([u8; 4]),
    /// image, texels per unit
    Bmp(Arc<Pixels>, f32, f32, bool),
    /// Repeated gradient: first painted on a tile of `w` × `h` pixels, which is then read like an image
    Cell { g: GradF, w: u32, h: u32, px: Option<Vec<[u8; 4]>>, of: Part },
}
/// Piece of the gradient shown by a tile: its start, and its units per unit of tile.
pub type Part = ((f32, f32), (f32, f32));
/// Texel of a gradient painted on a tile; `k`: units per texel, `hole`: painted size, the rest is empty.
fn texel(g: &GradF, i: i64, j: i64, k: (f32, f32), hole: (f32, f32), (o, f): Part) -> [u8; 4] {
    let (x, y) = (i as f32 + 0.5, j as f32 + 0.5);
    let full = (hole.0 / k.0 - i as f32).clamp(0.0, 1.0) * (hole.1 / k.1 - j as f32).clamp(0.0, 1.0);
    if full <= 0.0 {
        return [0; 4];
    }
    let k = (k.0 * f.0, k.1 * f.1);
    let (u, v) = (x * k.0 + o.0, y * k.1 + o.1);
    let c = match g.k {
        GK::Lin(a, b, c) if o == (0.0, 0.0) => to8(g.color(sums(a * k.0, x, sums(b * k.1, y, c, 1.0), 1.0))),
        _ => to8(g.at(u, v)),
    };
    if full >= 0.999 { c } else { c.map(|c| (c as f32 * full + 0.5) as u8) }
}
/// Repeated tile.
pub struct Tile {
    pub src: Src,
    pub inv: H,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    /// Repetition step; None = only once
    pub sx: Option<f32>,
    pub sy: Option<f32>,
}
impl Tile {
    /// Image stretched over a rectangle: chooses the reduced level that suits.
    pub fn bmp(b: &Bitmap, w: f32, h: f32, m: &H, near: bool) -> Src {
        let n = if near {
            b.full()
        } else {
            let v = &m.0;
            let (sx, sy) = ((v[0] * v[0] + v[3] * v[3]).sqrt() * w / b.w as f32, (v[1] * v[1] + v[4] * v[4]).sqrt() * h / b.h as f32);
            b.fit(sx, sy)
        };
        let (kx, ky) = (n.w as f32 / w, n.h as f32 / h);
        Src::Bmp(n, kx, ky, near)
    }
}
impl Tile {
    /// A gradient that repeats is painted once at its size on screen, rounded up, then spread.
    pub fn cells(mut self, m: &H, of: Part) -> Tile {
        if !matches!(self.src, Src::Grad(_)) || self.sx.is_none() && self.sy.is_none() {
            return self;
        }
        let v = &m.0;
        let (sx, sy) = (self.sx.unwrap_or(self.w), self.sy.unwrap_or(self.h));
        let (w, h) = ((v[0] * v[0] + v[3] * v[3]).sqrt() * sx, (v[1] * v[1] + v[4] * v[4]).sqrt() * sy);
        let k = (4194304.0 / (w * h)).sqrt().min(1.0);
        let (w, h) = ((w * k).ceil().max(1.0) as u32, (h * k).ceil().max(1.0) as u32);
        let Src::Grad(g) = std::mem::replace(&mut self.src, Src::Color([0; 4])) else { unreachable!() };
        let (u, hole) = ((sx / w as f32, sy / h as f32), (self.w, self.h));
        // A large tile is computed as it is read
        let px = (w * h <= 1 << 15).then(|| (0..h as i64).flat_map(|j| (0..w as i64).map(move |i| (i, j))).map(|(i, j)| texel(&g, i, j, u, hole, of)).collect());
        self.src = Src::Cell { g, w, h, px, of };
        self
    }
    /// A line of a tile whose colour only changes from top to bottom. False: to be read pixel by pixel.
    fn bands(&self, x: f32, y: f32, o: &mut [[u8; 4]]) -> bool {
        let Src::Cell { g: GradF { k: GK::Lin(0.0, ..), .. }, w, .. } = &self.src else { return false };
        let m = &self.inv.0;
        let sx = self.sx.unwrap_or(self.w);
        let k = *w as f32 / sx;
        // One texel per pixel, without an offset between them: only the rank of the texel changes
        if !(self.inv.affine() && m[1] == 0.0 && m[3] == 0.0 && m[0] == 1.0 && k == 1.0 && self.w == sx) || o.is_empty() {
            return false;
        }
        let part = |i: usize| {
            let s = (self.inv.at(x + i as f32, y).0 - self.x) - 0.5;
            s - s.floor()
        };
        if part(0) != part(o.len() - 1) || part(0) != part(o.len() / 2) || part(0).fract() * 256.0 % 1.0 != 0.0 {
            return false;
        }
        o.fill(self.cell(x, y));
        true
    }
    fn cell(&self, x: f32, y: f32) -> [u8; 4] {
        let Src::Cell { g, w, h, px, of } = &self.src else { return [0; 4] };
        let (sx, sy) = (self.sx.unwrap_or(self.w), self.sy.unwrap_or(self.h));
        let (u, v) = self.inv.at(x, y);
        let (iw, ih) = (*w as i64, *h as i64);
        let get = |i: i64, j: i64| {
            let (i, j) = (i.rem_euclid(iw), j.rem_euclid(ih));
            match px {
                Some(p) => p[(j * iw + i) as usize],
                None => texel(g, i, j, (sx / *w as f32, sy / *h as f32), (self.w, self.h), *of),
            }
        };
        let (s, t) = ((u - self.x) * (*w as f32 / sx) - 0.5, (v - self.y) * (*h as f32 / sy) - 0.5);
        let (i, j) = (s.floor(), t.floor());
        let (a, c) = (s - i, t - j);
        let (i, j) = (i as i64, j as i64);
        // Snapped to the pixels, or within a trifle
        let near = |a: f32| a < 1e-3 || a > 0.999;
        if near(a) && near(c) {
            return get(i + (a > 0.5) as i64, j + (c > 0.5) as i64);
        }
        smooth(get(i, j), get(i + 1, j), get(i, j + 1), get(i + 1, j + 1), a, c)
    }
}
impl Shader for Tile {
    fn shared(&self) -> Option<&(dyn Shader + Sync)> {
        Some(self)
    }
    fn row(&self, x: f32, y: f32, o: &mut [[u8; 4]]) {
        let m = &self.inv.0;
        if let (Src::Grad(GradF { k: GK::Lin(a, b, c), .. }), None, None, true) = (&self.src, self.sx, self.sy, self.inv.affine()) {
            // From the pixel to the colour in a single matrix: sharp edges then fall as in Chromium
            let Src::Grad(g) = &self.src else { unreachable!() };
            let c = sums(*a, -self.x, *b, -self.y) + c;
            let (kx, ky, kz) = (sums(*a, m[0], *b, m[3]), sums(*a, m[1], *b, m[4]), sums(*a, m[2], *b, m[5]) + c);
            let base = sums(ky, y, kz, 1.0);
            if kx == 0.0 {
                return o.fill(to8(g.color(base)));
            }
            let mut near = 0;
            return row8(o, |k| g.color_near(sums(kx, x + k as f32, base, 1.0), &mut near));
        }
        if self.inv.affine() && m[3] == 0.0 {
            // Upright: the whole line reads the same height
            let mut v = m[4] * y + m[5] - self.y;
            if let Some(s) = self.sy {
                v = v.rem_euclid(s);
                if v >= self.h {
                    return o.fill([0; 4]);
                }
            }
            let u = |k: usize| m[0] * (x + k as f32) + m[1] * y + m[2] - self.x;
            match &self.src {
                Src::Color(c) if self.sx.is_none() => return o.fill(*c),
                Src::Grad(g) if self.sx.is_none() && !matches!(g.k, GK::Lin(..)) => {
                    let mut near = 0;
                    return row8(o, |k| g.near(u(k), v, &mut near));
                }
                Src::Bmp(b, kx, ky, false) if self.sx.is_none() && self.sy.is_none() => {
                    let (w, h, d) = (b.w as usize, b.h as usize, b.px());
                    let (j, c) = step(v * ky - 0.5);
                    let line = |j: i64| &d[j.clamp(0, h as i64 - 1) as usize * w * 4..][..w * 4];
                    let (up, low) = (line(j).as_chunks::<4>().0, line(j + 1).as_chunks::<4>().0);
                    for (k, o) in o.iter_mut().enumerate() {
                        let (i, a) = step(u(k) * kx - 0.5);
                        let at = |i: i64| i.clamp(0, w as i64 - 1) as usize;
                        let (p, q) = (at(i), at(i + 1));
                        *o = if a | c == 0 { up[p] } else { blend(up[p], up[q], low[p], low[q], a, c) }
                    }
                    return;
                }
                _ => {}
            }
        }
        if self.bands(x, y, o) {
            return;
        }
        for (k, o) in o.iter_mut().enumerate() {
            *o = self.at(x + k as f32, y)
        }
    }
    fn at(&self, x: f32, y: f32) -> [u8; 4] {
        if let Src::Cell { .. } = self.src {
            return self.cell(x, y);
        }
        let (u, v) = self.inv.at(x, y);
        let (mut u, mut v) = (u - self.x, v - self.y);
        if let Some(s) = self.sx {
            u = u.rem_euclid(s);
            if u >= self.w {
                return [0; 4];
            }
        }
        if let Some(s) = self.sy {
            v = v.rem_euclid(s);
            if v >= self.h {
                return [0; 4];
            }
        }
        match &self.src {
            Src::Color(c) => *c,
            Src::Grad(g) => to8(g.at(u, v)),
            Src::Cell { .. } => [0; 4],
            Src::Bmp(b, kx, ky, near) => {
                let (w, h, d) = (b.w as i64, b.h as i64, b.px());
                // As soon as a space separates the tiles, no edge mixes with the opposite one
                let gap = self.sx.is_some_and(|s| s != self.w) || self.sy.is_some_and(|s| s != self.h);
                let (wx, wy) = (!gap && self.sx == Some(self.w), !gap && self.sy == Some(self.h));
                let px = |i: i64, j: i64| -> [u8; 4] {
                    let i = if wx { i.rem_euclid(w) } else { i.clamp(0, w - 1) };
                    let j = if wy { j.rem_euclid(h) } else { j.clamp(0, h - 1) };
                    let k = ((j * w + i) * 4) as usize;
                    [d[k], d[k + 1], d[k + 2], d[k + 3]]
                };
                let (s, t) = (u * kx, v * ky);
                if *near {
                    // Exactly between two texels, Skia takes the first
                    return px((s - 1e-3).floor() as i64, (t - 1e-3).floor() as i64);
                }
                let k = &self.inv.0;
                if k[1] != 0.0 || k[3] != 0.0 {
                    let (s, t) = (s - 0.5, t - 0.5);
                    let (i, j) = (s.floor() as i64, t.floor() as i64);
                    return smooth(px(i, j), px(i + 1, j), px(i, j + 1), px(i + 1, j + 1), s - s.floor(), t - t.floor());
                }
                let ((i, a), (j, c)) = (step(s - 0.5), step(t - 0.5));
                if a | c == 0 {
                    return px(i, j);
                }
                blend(px(i, j), px(i + 1, j), px(i, j + 1), px(i + 1, j + 1), a, c)
            }
        }
    }
}
pub fn paint(t: &Tile) -> Paint<'_> {
    Paint::Sh(t)
}
