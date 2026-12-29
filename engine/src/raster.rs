//! Drawing pixels: exact coverage of paths, clips, layers, blends, blurs.
use crate::maths::Maths;
use crate::color::Color;
use crate::fonts::Seg;
use crate::geom::*;
use crate::photos::Pixels;
use crate::res::Bitmap;
use std::sync::Arc;
use crate::style::Blend;
use std::rc::Rc;

pub type Path = Vec<Seg>;

pub fn rect_path(r: &Rect) -> Path {
    vec![Seg::M(r.x, r.y), Seg::L(r.r(), r.y), Seg::L(r.r(), r.b()), Seg::L(r.x, r.b()), Seg::Z]
}

/// Coverage mask placed in the image.
#[derive(Clone, Default)]
pub struct Mask {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub a: Vec<u8>,
}
impl Mask {
    pub fn bounds(&self) -> [i32; 4] {
        [self.x, self.y, self.x + self.w, self.y + self.h]
    }
    #[inline]
    pub fn at(&self, x: i32, y: i32) -> u32 {
        let (x, y) = (x - self.x, y - self.y);
        if x < 0 || y < 0 || x >= self.w || y >= self.h { 0 } else { self.a[(y * self.w + x) as usize] as u32 }
    }
}
#[derive(Clone)]
pub struct Clip {
    /// x0, y0, x1, y1
    pub r: [i32; 4],
    pub m: Option<Rc<Chain>>,
}
pub struct Chain {
    pub mask: Rc<Mask>,
    pub next: Option<Rc<Chain>>,
}
impl Clip {
    pub fn empty(&self) -> bool {
        self.r[0] >= self.r[2] || self.r[1] >= self.r[3]
    }
    pub fn cut(&self, r: [i32; 4]) -> Clip {
        Clip { r: [self.r[0].max(r[0]), self.r[1].max(r[1]), self.r[2].min(r[2]), self.r[3].min(r[3])], m: self.m.clone() }
    }
    pub fn with(&self, m: Rc<Mask>) -> Clip {
        let mut c = self.cut([m.x, m.y, m.x + m.w, m.y + m.h]);
        c.m = Some(Rc::new(Chain { mask: m, next: self.m.clone() }));
        c
    }
    #[inline]
    fn cov(&self, x: i32, y: i32, mut c: u32) -> u32 {
        let mut n = self.m.as_ref();
        while let Some(k) = n {
            if c == 0 {
                return 0;
            }
            let v = k.mask.at(x, y);
            if v < 255 {
                c = (c * v + 127) / 255
            }
            n = k.next.as_ref()
        }
        c
    }
    /// Reduces a coverage line that starts at the left edge of the clip.
    fn thin(&self, y: i32, row: &mut [u8]) {
        let mut n = self.m.as_ref();
        while let Some(k) = n {
            let m = &k.mask;
            n = k.next.as_ref();
            let (x0, x1) = (self.r[0].max(m.x), self.r[2].min(m.x + m.w));
            if y < m.y || y >= m.y + m.h || x0 >= x1 {
                return row.fill(0);
            }
            let (a, b) = ((x0 - self.r[0]) as usize, (x1 - self.r[0]) as usize);
            row[..a].fill(0);
            row[b..].fill(0);
            let i = ((y - m.y) * m.w + x0 - m.x) as usize;
            for (c, v) in row[a..b].iter_mut().zip(&m.a[i..]) {
                *c = ((*c as u32 * *v as u32 + 127) / 255) as u8
            }
        }
    }
    /// Clip by a path.
    pub fn path(&self, m: &H, p: &Path, eo: bool) -> Clip {
        if self.empty() {
            return self.clone();
        }
        self.with(Rc::new(cover(m, p, eo, self.r)))
    }
    pub fn rect(&self, m: &H, r: &Rect) -> Clip {
        if m.axis() {
            let (a, b) = (m.at(r.x, r.y), m.at(r.r(), r.b()));
            let v = [a.0.min(b.0), a.1.min(b.1), a.0.max(b.0), a.1.max(b.1)];
            if v.iter().all(|x| (x - x.round()).abs() < 0.004) {
                return self.cut(v.map(|x| x.round().clamp(-1e9, 1e9) as i32));
            }
        }
        // An endless strip loses its decimals once rotated: it is limited to what is seen
        let mut r = *r;
        if (r.w > 1e5 || r.h > 1e5) && m.affine() && !self.empty() {
            if let Some(i) = m.inv() {
                let v = Rect::new(self.r[0] as f32, self.r[1] as f32, (self.r[2] - self.r[0]) as f32, (self.r[3] - self.r[1]) as f32);
                if v.w < 1e5 && v.h < 1e5 {
                    r = r.inter(&v.map(&i).grow(4.0))
                }
            }
        }
        let r = &r;
        self.path(m, &rect_path(r), false)
    }
}

/// Upright closed rectangle.
fn straight(p: &Path) -> Option<Rect> {
    let [Seg::M(a, b), Seg::L(c, d), Seg::L(e, f), Seg::L(g, h), rest @ ..] = &p[..] else { return None };
    let shut = matches!(rest, [Seg::Z]) || matches!(rest, [Seg::L(x, y), Seg::Z] if x == a && y == b);
    let ok = (b == d && c == e && f == h && g == a) || (a == c && d == f && e == g && h == b);
    (shut && ok).then(|| Rect::new(a.min(*e), b.min(*f), (a - e).abs(), (b - f).abs()))
}
/// Transforms a path and flattens it into lines in the image.
fn flatten(m: &H, p: &Path, out: &mut Vec<[f32; 4]>) {
    if !m.affine() {
        return flatten_persp(m, p, out);
    }
    let (mut s, mut c) = ((0f32, 0f32), (0f32, 0f32));
    let mut open = false;
    let line = |a: (f32, f32), b: (f32, f32), out: &mut Vec<[f32; 4]>| {
        if a.1 != b.1 && a.0.is_finite() && b.0.is_finite() && a.1.is_finite() && b.1.is_finite() {
            out.push([a.0, a.1, b.0, b.1])
        }
    };
    for g in p {
        match *g {
            Seg::M(x, y) => {
                if open {
                    line(c, s, out)
                }
                s = m.at(x, y);
                c = s;
                open = true
            }
            Seg::L(x, y) => {
                let e = m.at(x, y);
                line(c, e, out);
                c = e
            }
            Seg::Q(a, b, x, y) => {
                let (q, e) = (m.at(a, b), m.at(x, y));
                let d = ((c.0 - 2.0 * q.0 + e.0).abs()).max((c.1 - 2.0 * q.1 + e.1).abs());
                let n = ((d * 2.5).sqrt().ceil() as i32).clamp(1, 200);
                let o = c;
                for i in 1..=n {
                    let t = i as f32 / n as f32;
                    let u = 1.0 - t;
                    let v = if i == n { e } else { (u * u * o.0 + 2.0 * u * t * q.0 + t * t * e.0, u * u * o.1 + 2.0 * u * t * q.1 + t * t * e.1) };
                    line(c, v, out);
                    c = v
                }
            }
            Seg::K(a, b, w, x, y) => {
                let e = m.at(x, y);
                crate::trace::bow(c, m.at(a, b), w, e, 0.1, |v| {
                    line(c, v, out);
                    c = v
                })
            }
            Seg::C(a, b, a2, b2, x, y) => {
                let (q, r, e) = (m.at(a, b), m.at(a2, b2), m.at(x, y));
                let d = [(c.0 - 2.0 * q.0 + r.0).abs(), (c.1 - 2.0 * q.1 + r.1).abs(), (q.0 - 2.0 * r.0 + e.0).abs(), (q.1 - 2.0 * r.1 + e.1).abs()].into_iter().fold(0f32, f32::max);
                let n = ((d * 7.5).sqrt().ceil() as i32).clamp(1, 300);
                let o = c;
                for i in 1..=n {
                    let t = i as f32 / n as f32;
                    let u = 1.0 - t;
                    let (w0, w1, w2, w3) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
                    let v = if i == n { e } else { (w0 * o.0 + w1 * q.0 + w2 * r.0 + w3 * e.0, w0 * o.1 + w1 * q.1 + w2 * r.1 + w3 * e.1) };
                    line(c, v, out);
                    c = v
                }
            }
            Seg::Z => {
                line(c, s, out);
                c = s;
                open = false
            }
        }
    }
    if open {
        line(c, s, out)
    }
}
/// Outlines flattened in their own space.
pub fn polys(p: &Path, tol: f32) -> Vec<(Vec<(f32, f32)>, bool)> {
    let mut out: Vec<(Vec<(f32, f32)>, bool)> = vec![];
    let mut cur: Vec<(f32, f32)> = vec![];
    let k = 1.0 / tol.max(1e-6);
    for g in p {
        let c = cur.last().copied().unwrap_or((0.0, 0.0));
        match *g {
            Seg::M(x, y) => {
                if !cur.is_empty() {
                    out.push((std::mem::take(&mut cur), false))
                }
                cur.push((x, y))
            }
            Seg::L(x, y) => cur.push((x, y)),
            Seg::Q(a, b, x, y) => {
                let d = ((c.0 - 2.0 * a + x).abs()).max((c.1 - 2.0 * b + y).abs());
                let n = ((d * k * 0.25).sqrt().ceil() as i32).clamp(1, 200);
                for i in 1..=n {
                    let t = i as f32 / n as f32;
                    let u = 1.0 - t;
                    cur.push((u * u * c.0 + 2.0 * u * t * a + t * t * x, u * u * c.1 + 2.0 * u * t * b + t * t * y))
                }
            }
            Seg::K(a, b, w, x, y) => crate::trace::bow(c, (a, b), w, (x, y), tol, |v| cur.push(v)),
            Seg::C(a, b, a2, b2, x, y) => {
                let d = [(c.0 - 2.0 * a + a2).abs(), (c.1 - 2.0 * b + b2).abs(), (a - 2.0 * a2 + x).abs(), (b - 2.0 * b2 + y).abs()].into_iter().fold(0f32, f32::max);
                let n = ((d * k * 0.75).sqrt().ceil() as i32).clamp(1, 300);
                for i in 1..=n {
                    let t = i as f32 / n as f32;
                    let u = 1.0 - t;
                    let (w0, w1, w2, w3) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
                    cur.push((w0 * c.0 + w1 * a + w2 * a2 + w3 * x, w0 * c.1 + w1 * b + w2 * b2 + w3 * y))
                }
            }
            Seg::Z => {
                if !cur.is_empty() {
                    let s = cur[0];
                    out.push((std::mem::take(&mut cur), true));
                    cur.push(s)
                }
            }
        }
    }
    if cur.len() > 1 || (cur.len() == 1 && !matches!(p.last(), Some(Seg::Z))) {
        out.push((cur, false))
    }
    out
}
fn flatten_persp(m: &H, p: &Path, out: &mut Vec<[f32; 4]>) {
    for (c, _) in polys(p, 0.05) {
        let v: Vec<(f32, f32, f32)> = c.iter().map(|q| m.at3(q.0, q.1)).collect();
        // Cuts what goes behind the eye
        const E: f32 = 1e-3;
        let mut o: Vec<(f32, f32)> = vec![];
        for i in 0..v.len() {
            let (a, b) = (v[i], v[(i + 1) % v.len()]);
            if a.2 >= E {
                o.push((a.0 / a.2, a.1 / a.2))
            }
            if (a.2 >= E) != (b.2 >= E) {
                let t = (E - a.2) / (b.2 - a.2);
                o.push(((a.0 + (b.0 - a.0) * t) / E, (a.1 + (b.1 - a.1) * t) / E))
            }
        }
        for i in 0..o.len() {
            let (a, b) = (o[i], o[(i + 1) % o.len()]);
            if a.1 != b.1 {
                out.push([a.0, a.1, b.0, b.1])
            }
        }
    }
}

/// Coverage of a path in a rectangle of the image.
pub fn cover(m: &H, p: &Path, eo: bool, r: [i32; 4]) -> Mask {
    if let Some(k) = crate::fill::cover(m, p, eo, r) {
        return k;
    }
    let mut l = vec![];
    flatten(m, p, &mut l);
    cover_lines(&l, eo, r)
}
pub fn cover_lines(l: &[[f32; 4]], eo: bool, r: [i32; 4]) -> Mask {
    let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for e in l {
        x0 = x0.min(e[0]).min(e[2]);
        x1 = x1.max(e[0]).max(e[2]);
        y0 = y0.min(e[1]).min(e[3]);
        y1 = y1.max(e[1]).max(e[3])
    }
    let c = |v: f32| v.clamp(-1e8, 1e8) as i32;
    let bx = [c(x0.floor()).max(r[0]), c(y0.floor()).max(r[1]), c(x1.ceil()).min(r[2]), c(y1.ceil()).min(r[3])];
    if l.is_empty() || bx[0] >= bx[2] || bx[1] >= bx[3] {
        return Mask { x: r[0], y: r[1], ..Mask::default() };
    }
    let (w, h) = ((bx[2] - bx[0]) as usize, (bx[3] - bx[1]) as usize);
    let st = w + 2;
    // Working memory kept from one path to the next, always given back zeroed
    thread_local! {
        static ACC: std::cell::RefCell<Vec<f32>> = const { std::cell::RefCell::new(vec![]) };
    }
    let mut own = ACC.with(|a| std::mem::take(&mut *a.borrow_mut()));
    if own.len() < st * h {
        own.resize(st * h, 0.0)
    }
    let acc = &mut own[..st * h];
    let (ox, oy) = (bx[0] as f64, bx[1] as f64);
    let (fw, fh) = (w as f64, h as f64);
    for e in l {
        let (mut ax, mut ay, mut zx, mut zy) = (e[0] as f64 - ox, e[1] as f64 - oy, e[2] as f64 - ox, e[3] as f64 - oy);
        let dir = if ay < zy { 1.0 } else { -1.0 };
        if ay > zy {
            (ax, ay, zx, zy) = (zx, zy, ax, ay)
        }
        if zy <= 0.0 || ay >= fh {
            continue;
        }
        let dx = (zx - ax) / (zy - ay);
        if ay < 0.0 {
            ax -= dx * ay;
            ay = 0.0
        }
        if zy > fh {
            zy = fh
        }
        // Pieces on the left (edge 0), in the middle, on the right (nothing)
        let mut cuts = [ay, zy, zy, zy];
        let mut n = 1;
        if dx != 0.0 {
            let mut t = [ay + (0.0 - ax) / dx, ay + (fw - ax) / dx];
            if t[0] > t[1] {
                t.swap(0, 1)
            }
            for v in t {
                if v > cuts[n - 1] && v < zy {
                    cuts[n] = v;
                    n += 1
                }
            }
        }
        cuts[n] = zy;
        for k in 0..n {
            let (sy, ey) = (cuts[k], cuts[k + 1]);
            if ey <= sy {
                continue;
            }
            let mid = ax + dx * ((sy + ey) / 2.0 - ay);
            if mid >= fw {
                continue;
            }
            let (sx, slope) = if mid <= 0.0 { (0.0, 0.0) } else { ((ax + dx * (sy - ay)).clamp(0.0, fw), dx) };
            let mut x = sx;
            let mut y = sy;
            let last = (ey.ceil() as usize).min(h);
            for row in (sy.floor() as usize)..last {
                let ye = ey.min(row as f64 + 1.0);
                let d = ye - y;
                if d <= 0.0 {
                    continue;
                }
                let xn = (x + slope * d).clamp(0.0, fw);
                let line = &mut acc[row * st..(row + 1) * st];
                let v = d * dir;
                let (a, b) = if x < xn { (x, xn) } else { (xn, x) };
                let a0 = a.floor();
                let i0 = a0 as usize;
                let b1 = b.ceil();
                if b1 <= a0 + 1.0 {
                    let xm = (a + b) / 2.0 - a0;
                    line[i0] += (v - v * xm) as f32;
                    line[i0 + 1] += (v * xm) as f32
                } else {
                    let s = 1.0 / (b - a);
                    let xf = a - a0;
                    let am = 0.5 * s * (1.0 - xf) * (1.0 - xf);
                    let xg = b - b1 + 1.0;
                    let az = 0.5 * s * xg * xg;
                    line[i0] += (v * am) as f32;
                    let i1 = b1 as usize;
                    if i1 == i0 + 2 {
                        line[i0 + 1] += (v * (1.0 - am - az)) as f32
                    } else {
                        let a1 = s * (1.5 - xf);
                        line[i0 + 1] += (v * (a1 - am)) as f32;
                        for z in &mut line[i0 + 2..i1 - 1] {
                            *z += (v * s) as f32
                        }
                        let a2 = a1 + (i1 - i0 - 3) as f64 * s;
                        line[i1 - 1] += (v * (1.0 - a2 - az)) as f32
                    }
                    line[i1] += (v * az) as f32
                }
                x = xn;
                y = ye
            }
        }
    }
    let mut a = vec![0u8; w * h];
    for y in 0..h {
        let mut s = 0f32;
        let mut last = 0u8;
        let line = &mut acc[y * st..(y + 1) * st];
        let row = &mut a[y * w..(y + 1) * w];
        let mut x = 0;
        while x < w {
            let d = line[x];
            if d == 0.0 {
                // Nothing changes until the next edge
                let e = x + zeros(&line[x..w]);
                if last != 0 {
                    row[x..e].fill(last)
                }
                x = e;
                continue;
            }
            s += d;
            let v = s.abs();
            let v = if eo {
                let t = if v < 2.0 { v } else { v % 2.0 };
                if t > 1.0 { 2.0 - t } else { t }
            } else {
                v.min(1.0)
            };
            last = (v * 255.0 + 0.5) as u8;
            row[x] = last;
            x += 1
        }
        line.fill(0.0)
    }
    if own.len() <= 4 << 20 {
        ACC.with(|a| *a.borrow_mut() = own)
    }
    Mask { x: bx[0], y: bx[1], w: w as i32, h: h as i32, a }
}

pub trait Shader {
    /// Itself, if it can be read from several cores.
    fn shared(&self) -> Option<&(dyn Shader + Sync)> {
        None
    }
    /// Premultiplied colour at the centre of pixel (x, y) of the image.
    fn at(&self, x: f32, y: f32) -> [u8; 4];
    /// The colours of neighbouring pixels on a line, from (x, y).
    fn row(&self, x: f32, y: f32, o: &mut [[u8; 4]]) {
        for (k, o) in o.iter_mut().enumerate() {
            *o = self.at(x + k as f32, y)
        }
    }
}
pub enum Paint<'a> {
    Solid([u8; 4]),
    Sh(&'a dyn Shader),
}
pub fn solid(c: &Color) -> Paint<'static> {
    Paint::Solid(pm(c))
}
pub fn pm(c: &Color) -> [u8; 4] {
    let s = c.srgb();
    let f = |v: f32| (v.clamp(0.0, 1.0) * s[3] * 255.0 + 0.5) as u8;
    [f(s[0]), f(s[1]), f(s[2]), (s[3] * 255.0 + 0.5) as u8]
}

pub struct Layer {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub px: Vec<u8>,
}
#[inline]
fn d255(v: u32) -> u32 {
    (v + 255) >> 8
}
#[inline]
fn over(d: &mut [u8], s: [u8; 4], c: u32) {
    if c == 0 {
        return;
    }
    if c == 255 {
        if s[3] == 255 {
            d.copy_from_slice(&s);
            return;
        }
        let k = 255 - s[3] as u32;
        for i in 0..4 {
            d[i] = (s[i] as u32 + d255(d[i] as u32 * k)).min(255) as u8
        }
    } else {
        let a = (s[3] as u32 * c + 127) / 255;
        let k = 255 - a;
        for i in 0..4 {
            d[i] = ((s[i] as u32 * c + d[i] as u32 * k + 127) / 255).min(255) as u8
        }
    }
}
/// How many zero values at the start, counted in packets.
pub fn zeros<T: Copy + Default + PartialEq>(l: &[T]) -> usize {
    let z = T::default();
    let mut n = 0;
    while let Some(p) = l[n..].first_chunk::<16>() {
        if p.iter().fold(false, |a, v| a | (*v != z)) {
            break;
        }
        n += 16
    }
    n + l[n..].iter().position(|v| *v != z).unwrap_or(l.len() - n)
}
/// `over` of a single colour through a coverage line, several pixels at a time.
fn ink(d: &mut [u8], s: [u8; 4], row: &[u8]) {
    let mut cs = [[0u8; 4]; 32];
    let mut ks = [[0u8; 4]; 32];
    let ss: [u8; 128] = std::array::from_fn(|i| s[i & 3]);
    for (d, c) in d.chunks_mut(128).zip(row.chunks(32)) {
        let (mut any, mut all) = (0, 255);
        for v in c {
            any |= v;
            all &= v
        }
        if any == 0 {
            continue;
        }
        if all == 255 {
            if s[3] == 255 {
                d.copy_from_slice(&ss[..d.len()])
            } else {
                let k = 255 - s[3] as u16;
                for (d, s) in d.iter_mut().zip(&ss) {
                    *d = s.saturating_add(((*d as u16 * k + 255) >> 8) as u8)
                }
            }
            continue;
        }
        if c.len() < 8 {
            for (d, c) in d.chunks_exact_mut(4).zip(c) {
                over(d, s, *c as u32)
            }
            continue;
        }
        for ((c4, k4), c) in cs.iter_mut().zip(&mut ks).zip(c) {
            let v = s[3] as u16 * *c as u16 + 127;
            *c4 = [*c; 4];
            *k4 = [255 - ((v + 1 + (v >> 8)) >> 8) as u8; 4]
        }
        for (((d, s), c), k) in d.iter_mut().zip(&ss).zip(cs.as_flattened()).zip(ks.as_flattened()) {
            // The division by 255 is exact within these bounds; at full coverage, the rounding of `over`
            let v = *s as u16 * *c as u16 + *d as u16 * *k as u16 + 127;
            let part = (v + 1 + (v >> 8)) >> 8;
            let full = *s as u16 + ((*d as u16 * *k as u16 + 255) >> 8);
            *d = if *c == 255 { full.min(255) } else { part.min(255) } as u8
        }
    }
}
/// `over` at full coverage for a whole run of pixels, written so that the processor does several at once.
/// `FINE`: the round to nearest of layers, instead of that of colours placed one by one.
fn lay<const FINE: bool>(d: &mut [u8], s: &[[u8; 4]]) {
    let (mut ks, mut cs) = ([[0u8; 4]; 64], [[0u8; 4]; 64]);
    for (d, s) in d.chunks_mut(256).zip(s.chunks(64)) {
        for ((k, c), s) in ks.iter_mut().zip(&mut cs).zip(s) {
            *k = [255 - s[3]; 4];
            *c = if s[3] == 0 { [0; 4] } else { *s }
        }
        for ((d, s), k) in d.iter_mut().zip(cs.as_flattened()).zip(ks.as_flattened()) {
            let v = *d as u16 * *k as u16;
            let v = if FINE {
                // Exact division by 255, rounded to nearest
                let v = v as u32 + 128;
                (v + (v >> 8)) >> 8
            } else {
                (v as u32 + 255) >> 8
            };
            *d = s.saturating_add(v as u8)
        }
    }
}
impl Layer {
    pub fn new(r: [i32; 4]) -> Layer {
        let (w, h) = ((r[2] - r[0]).max(0), (r[3] - r[1]).max(0));
        Layer { x: r[0], y: r[1], w, h, px: vec![0; (w * h * 4) as usize] }
    }
    pub fn bounds(&self) -> [i32; 4] {
        [self.x, self.y, self.x + self.w, self.y + self.h]
    }
    /// Paints through a mask.
    pub fn mask(&mut self, m: &Mask, clip: &Clip, p: &Paint, blend: Blend) {
        let c = clip.cut(self.bounds()).cut([m.x, m.y, m.x + m.w, m.y + m.h]);
        self.spans::<false>(&c, p, blend, |y, row| {
            let i = ((y - m.y) * m.w + c.r[0] - m.x) as usize;
            row.copy_from_slice(&m.a[i..i + row.len()])
        })
    }
    /// The same for a shifted mask whose values each go through a table.
    #[allow(clippy::too_many_arguments)]
    pub fn mask_lut(&mut self, m: &Mask, at: (i32, i32), t: &[u8; 256], clip: &Clip, p: &Paint, blend: Blend) {
        let (mx, my) = (m.x + at.0, m.y + at.1);
        let c = clip.cut(self.bounds()).cut([mx, my, mx + m.w, my + m.h]);
        self.spans::<false>(&c, p, blend, |y, row| {
            let i = ((y - my) * m.w + c.r[0] - mx) as usize;
            for (d, s) in row.iter_mut().zip(&m.a[i..]) {
                *d = t[*s as usize]
            }
        })
    }
    /// Paints line by line; `cov` fills the coverage of a line of the clip.
    #[inline]
    fn spans<const WHOLE: bool>(&mut self, c: &Clip, p: &Paint, blend: Blend, cov: impl Fn(i32, &mut [u8])) {
        if c.empty() {
            return;
        }
        let n = (c.r[2] - c.r[0]) as usize;
        let mut row = vec![0u8; n];
        // A large surface: its colours are computed on several cores, in strips
        const BAND: usize = 256;
        let wide = match p {
            Paint::Sh(f) if WHOLE && n * (c.r[3] - c.r[1]) as usize >= 400_000 && cores() > 1 => f.shared(),
            _ => None,
        };
        let mut tints = vec![[0u8; 4]; if !matches!(p, Paint::Sh(_)) { 0 } else if wide.is_some() { n * BAND } else { n }];
        for y in c.r[1]..c.r[3] {
            // How far the colours of the line are known
            let mut known = 0;
            let mut tint = &mut tints[..];
            if let Some(f) = wide {
                let k = (y - c.r[1]) as usize % BAND;
                if k == 0 {
                    let (m, x) = (BAND.min((c.r[3] - y) as usize), c.r[0] as f32 + 0.5);
                    par(&mut tint[..m * n], n, m, &|y0, t| {
                        for (i, t) in t.chunks_exact_mut(n).enumerate() {
                            f.row(x, (y + (y0 + i) as i32) as f32 + 0.5, t)
                        }
                    })
                }
                tint = &mut tint[k * n..(k + 1) * n];
                known = n
            }
            cov(y, &mut row);
            c.thin(y, &mut row);
            let o = (((y - self.y) * self.w + c.r[0] - self.x) * 4) as usize;
            let line = &mut self.px[o..o + n * 4];
            if let (Paint::Solid(s), Blend::Normal) = (p, blend) {
                if s[3] > 0 {
                    ink(line, *s, &row)
                }
                continue;
            }
            let mut i = 0;
            while i < n {
                // Quickly skips what is empty
                if row[i] == 0 {
                    i += 1;
                    while i + 16 <= n && row[i..i + 16] == [0; 16] {
                        i += 16
                    }
                    continue;
                }
                let v = row[i];
                let j = i + row[i..].iter().position(|x| *x != v).unwrap_or(n - i);
                let d = &mut line[i * 4..j * 4];
                match p {
                    _ => {
                        if let (Paint::Sh(f), true) = (p, known < j) {
                            // Everything that touches is computed at once
                            let e = j + row[j..].iter().position(|x| *x == 0).unwrap_or(n - j);
                            f.row(c.r[0] as f32 + i as f32 + 0.5, y as f32 + 0.5, &mut tint[i..e]);
                            known = e
                        }
                        if let (Paint::Sh(_), Blend::Normal, 255) = (p, blend, v) {
                            lay::<false>(d, &tint[i..j]);
                            i = j;
                            continue;
                        }
                        for (k, d) in d.chunks_exact_mut(4).enumerate() {
                            let s = match p {
                                Paint::Solid(s) => *s,
                                Paint::Sh(_) => tint[i + k],
                            };
                            if blend != Blend::Normal {
                                mixpx(d, s, v as u32, blend)
                            } else if s[3] > 0 {
                                over(d, s, v as u32)
                            }
                        }
                    }
                }
                i = j
            }
        }
    }
    pub fn rect(&mut self, r: [i32; 4], clip: &Clip, p: &Paint, blend: Blend) {
        let c = clip.cut(self.bounds()).cut(r);
        if let (Paint::Solid(s), true, Blend::Normal) = (p, c.m.is_none(), blend) {
            if s[3] == 255 && !c.empty() {
                for y in c.r[1]..c.r[3] {
                    let a = (((y - self.y) * self.w + c.r[0] - self.x) * 4) as usize;
                    let e = a + ((c.r[2] - c.r[0]) * 4) as usize;
                    for d in self.px[a..e].chunks_exact_mut(4) {
                        d.copy_from_slice(s)
                    }
                }
                return;
            }
        }
        self.spans::<true>(&c, p, blend, |_, row| row.fill(255))
    }
    pub fn fill(&mut self, m: &H, path: &Path, eo: bool, clip: &Clip, p: &Paint, blend: Blend) {
        let c = clip.cut(self.bounds());
        if c.empty() {
            return;
        }
        let k = cover(m, path, eo, c.r);
        self.mask(&k, &c, p, blend)
    }
    /// Stroke along a path.
    pub fn stroke(&mut self, m: &H, path: &Path, s: &crate::stroke::Stroke, clip: &Clip, p: &Paint, blend: Blend) {
        let c = clip.cut(self.bounds());
        if c.empty() || s.w <= 0.0 {
            return;
        }
        let z = [m.0[0].hypot_(m.0[3]), m.0[1].hypot_(m.0[4])];
        let z = z[0].max(z[1]);
        // An upright frame keeps its exact edges
        if let (Some(r), true) = (straight(path), s.dash.is_empty() && s.join == 0 && s.miter >= 1.415 && m.axis()) {
            let mut q = rect_path(&r.grow(s.w / 2.0));
            if s.w < r.w.min(r.h) {
                q.extend(rect_path(&r.grow(-s.w / 2.0)))
            }
            let mut l = vec![];
            flatten(m, &q, &mut l);
            return self.mask(&cover_lines(&l, true, c.r), &c, p, blend);
        }
        let k = match crate::trace::thin(m, s.w) {
            Some(cov) => crate::trace::hair(m, path, s, cov, c.r),
            None => cover(m, &crate::stroke::stroke(path, s, z), false, c.r),
        };
        self.mask(&k, &c, p, blend)
    }
    /// Upright rectangle, partial edges included.
    pub fn frect(&mut self, m: &H, r: &Rect, clip: &Clip, p: &Paint, blend: Blend) {
        if m.axis() {
            let (a, b) = (m.at(r.x, r.y), m.at(r.r(), r.b()));
            let v = [a.0.min(b.0), a.1.min(b.1), a.0.max(b.0), a.1.max(b.1)];
            if v.iter().all(|x| (x - x.round()).abs() < 0.004) {
                return self.rect(v.map(|x| x.round().clamp(-1e9, 1e9) as i32), clip, p, blend);
            }
        }
        self.fill(m, &rect_path(r), false, clip, p, blend)
    }
    /// Shape smaller than two pixels: an upright rectangle of which each pixel receives the covered share, times `k`.
    pub fn speck(&mut self, r: [f32; 4], k: f32, clip: &Clip, s: impl Fn(f32, f32) -> [u8; 4]) {
        let c = clip.cut(self.bounds()).cut([r[0].floor() as i32, r[1].floor() as i32, r[2].ceil() as i32, r[3].ceil() as i32]);
        for y in c.r[1]..c.r[3] {
            let h = (r[3].min(y as f32 + 1.0) - r[1].max(y as f32)) * k * 255.0;
            for x in c.r[0]..c.r[2] {
                let v = c.cov(x, y, (h * (r[2].min(x as f32 + 1.0) - r[0].max(x as f32)) + 0.5) as u32);
                let i = (((y - self.y) * self.w + x - self.x) * 4) as usize;
                over(&mut self.px[i..i + 4], s(x as f32 + 0.5, y as f32 + 0.5), v)
            }
        }
    }
    /// Smallest frame that contains everything painted, in pixels of the layer.
    pub fn painted(&self) -> Option<[i32; 4]> {
        if self.w == 0 || self.h == 0 {
            return None;
        }
        let row = self.w as usize * 4;
        let full = |r: &[u8]| r.iter().any(|v| *v != 0);
        let y0 = self.px.chunks_exact(row).position(full)?;
        let y1 = self.px.chunks_exact(row).rposition(full)? + 1;
        let (mut x0, mut x1) = (row, 0);
        for r in self.px[y0 * row..y1 * row].chunks_exact(row) {
            if let Some(i) = r[..x0].iter().position(|v| *v != 0) {
                x0 = i / 4 * 4
            }
            if let Some(i) = r[x1..].iter().rposition(|v| *v != 0) {
                x1 = (x1 + i) / 4 * 4 + 4
            }
        }
        Some([x0 as i32 / 4, y0 as i32, x1 as i32 / 4, y1 as i32])
    }
    /// Puts a layer on this one.
    pub fn compose(&mut self, l: &Layer, clip: &Clip, alpha: f32, blend: Blend) {
        self.compose_as(l, clip, alpha, blend, false)
    }
    /// `fine`: round to nearest, like the layers Chromium assembles after painting.
    pub fn compose_as(&mut self, l: &Layer, clip: &Clip, alpha: f32, blend: Blend, fine: bool) {
        let c = clip.cut(self.bounds()).cut(l.bounds());
        if c.empty() {
            return;
        }
        let al = (alpha.clamp(0.0, 1.0) * 255.0).round() as u32;
        if blend == Blend::Normal && c.m.is_none() && al == 255 {
            // Without mask or transparency: line by line
            let n = (c.r[2] - c.r[0]) as usize * 4;
            for y in c.r[1]..c.r[3] {
                let i = (((y - l.y) * l.w + c.r[0] - l.x) * 4) as usize;
                let j = (((y - self.y) * self.w + c.r[0] - self.x) * 4) as usize;
                let (d, s) = (&mut self.px[j..j + n], &l.px[i..i + n]);
                for (d, s) in d.chunks_mut(64).zip(s.chunks(64)) {
                    // Often empty or full over several pixels in a row
                    let (mut any, mut min) = (0u8, 255u8);
                    for s in s.as_chunks::<4>().0 {
                        any |= s[3];
                        min = min.min(s[3])
                    }
                    if any == 0 {
                        continue;
                    }
                    if min == 255 {
                        d.copy_from_slice(s);
                        continue;
                    }
                    for (d, s) in d.as_chunks_mut::<4>().0.iter_mut().zip(s.as_chunks::<4>().0) {
                        let k = 255 - s[3] as u32;
                        for z in 0..4 {
                            let v = d[z] as u32 * k;
                            // v / 255 to nearest, or the rounding of `d255`
                            let v = if fine { (v + 127) / 255 } else { d255(v) };
                            d[z] = (s[z] as u32 + v).min(255) as u8
                        }
                    }
                }
            }
            return;
        }
        let n = (c.r[2] - c.r[0]) as usize;
        let mut row = vec![0u8; n];
        for y in c.r[1]..c.r[3] {
            let i = (((y - l.y) * l.w + c.r[0] - l.x) * 4) as usize;
            let s = l.px[i..i + n * 4].as_chunks::<4>().0;
            // An empty line does not require reading the clip
            let Some(a) = s.iter().position(|s| s[3] != 0) else { continue };
            row.fill(al as u8);
            c.thin(y, &mut row);
            let j = (((y - self.y) * self.w + c.r[0] - self.x) * 4) as usize;
            let d = &mut self.px[j..j + n * 4];
            if fine && blend == Blend::Normal && row[a..].iter().all(|v| *v == 255) {
                lay::<true>(&mut d[a * 4..], &s[a..]);
                continue;
            }
            for ((d, s), v) in d.chunks_exact_mut(4).zip(s).zip(&row).skip(a) {
                let (s, v) = (*s, *v as u32);
                if s[3] == 0 {
                    continue;
                }
                if blend != Blend::Normal {
                    mixpx(d, s, v, blend)
                } else if fine && v == 255 {
                    let k = 255 - s[3] as u32;
                    for i in 0..4 {
                        d[i] = (s[i] as u32 + (d[i] as u32 * k + 127) / 255).min(255) as u8
                    }
                } else {
                    over(d, s, v)
                }
            }
        }
    }
    /// Erases what is painted under a clip.
    pub fn erase(&mut self, clip: &Clip) {
        let c = clip.cut(self.bounds());
        for y in c.r[1]..c.r[3] {
            for x in c.r[0]..c.r[2] {
                let k = 255 - c.cov(x, y, 255);
                let j = (((y - self.y) * self.w + x - self.x) * 4) as usize;
                for v in &mut self.px[j..j + 4] {
                    *v = ((*v as u32 * k + 127) / 255) as u8
                }
            }
        }
    }
    pub fn bitmap(self) -> Pixels {
        Pixels::new(self.w as u32, self.h as u32, self.px)
    }
}

fn lum(c: [f32; 3]) -> f32 {
    0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
}
fn set_lum(c: [f32; 3], l: f32) -> [f32; 3] {
    let d = l - lum(c);
    let c = c.map(|x| x + d);
    let l = lum(c);
    let n = c[0].min(c[1]).min(c[2]);
    let x = c[0].max(c[1]).max(c[2]);
    let mut c = c;
    if n < 0.0 {
        c = c.map(|v| l + (v - l) * l / (l - n))
    }
    if x > 1.0 {
        c = c.map(|v| l + (v - l) * (1.0 - l) / (x - l))
    }
    c
}
fn sat(c: [f32; 3]) -> f32 {
    c[0].max(c[1]).max(c[2]) - c[0].min(c[1]).min(c[2])
}
fn set_sat(c: [f32; 3], s: f32) -> [f32; 3] {
    let n = c[0].min(c[1]).min(c[2]);
    let x = c[0].max(c[1]).max(c[2]);
    if x > n { c.map(|v| (v - n) * s / (x - n)) } else { [0.0; 3] }
}
pub fn mixpx(d: &mut [u8], s: [u8; 4], cov: u32, b: Blend) {
    let k = cov as f32 / 255.0;
    let (sa, da) = (s[3] as f32 / 255.0 * k, d[3] as f32 / 255.0);
    let sp = [0, 1, 2].map(|i| s[i] as f32 / 255.0 * k);
    let dp = [0, 1, 2].map(|i| d[i] as f32 / 255.0);
    let out = |d: &mut [u8], c: [f32; 3], a: f32| {
        for i in 0..3 {
            d[i] = (c[i].clamp(0.0, 1.0) * 255.0 + 0.5) as u8
        }
        d[3] = (a.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
    };
    match b {
        Blend::PlusLighter => return out(d, [0, 1, 2].map(|i| (sp[i] + dp[i]).min(1.0)), (sa + da).min(1.0)),
        Blend::PlusDarker => {
            let a = (sa + da).min(1.0);
            return out(d, [0, 1, 2].map(|i| (a - (sa - sp[i]) - (da - dp[i])).max(0.0)), a);
        }
        _ => {}
    }
    if sa == 0.0 {
        return;
    }
    let cs = sp.map(|x| x / sa);
    let cb = if da > 0.0 { dp.map(|x| x / da) } else { [0.0; 3] };
    let hard = |b: f32, s: f32| if s <= 0.5 { 2.0 * b * s } else { 1.0 - 2.0 * (1.0 - b) * (1.0 - s) };
    let f = |b_: f32, s: f32| -> f32 {
        match b {
            Blend::Multiply => b_ * s,
            Blend::Screen => b_ + s - b_ * s,
            Blend::Overlay => hard(s, b_),
            Blend::Darken => b_.min(s),
            Blend::Lighten => b_.max(s),
            Blend::ColorDodge => if b_ == 0.0 { 0.0 } else if s >= 1.0 { 1.0 } else { (b_ / (1.0 - s)).min(1.0) },
            Blend::ColorBurn => if b_ >= 1.0 { 1.0 } else if s <= 0.0 { 0.0 } else { 1.0 - ((1.0 - b_) / s).min(1.0) },
            Blend::HardLight => hard(b_, s),
            Blend::SoftLight => {
                if s <= 0.5 {
                    b_ - (1.0 - 2.0 * s) * b_ * (1.0 - b_)
                } else {
                    let g = if b_ <= 0.25 { ((16.0 * b_ - 12.0) * b_ + 4.0) * b_ } else { b_.sqrt() };
                    b_ + (2.0 * s - 1.0) * (g - b_)
                }
            }
            Blend::Difference => (b_ - s).abs(),
            Blend::Exclusion => b_ + s - 2.0 * b_ * s,
            _ => s,
        }
    };
    let r = match b {
        Blend::Hue => set_lum(set_sat(cs, sat(cb)), lum(cb)),
        Blend::Saturation => set_lum(set_sat(cb, sat(cs)), lum(cb)),
        Blend::Color => set_lum(cs, lum(cb)),
        Blend::Luminosity => set_lum(cb, lum(cs)),
        _ => [f(cb[0], cs[0]), f(cb[1], cs[1]), f(cb[2], cs[2])],
    };
    out(d, [0, 1, 2].map(|i| sp[i] * (1.0 - da) + dp[i] * (1.0 - sa) + sa * da * r[i]), sa + da - sa * da)
}

/// Kernel of a Gaussian blur.
fn kernel(s: f32) -> Vec<f32> {
    let r = (s * 3.0).ceil() as i32;
    let mut k: Vec<f32> = (-r..=r).map(|i| (-(i * i) as f32 / (2.0 * s * s)).exp_()).collect();
    let t: f32 = k.iter().sum();
    k.iter_mut().for_each(|x| *x /= t);
    k
}
/// Blur of an array of N components, rows then columns.
pub fn blur_f<const N: usize>(px: &mut Vec<[f32; N]>, w: usize, h: usize, sx: f32, sy: f32) {
    let run = |src: &[[f32; N]], dst: &mut [[f32; N]]| {
        if sx >= BIG {
            return cols(src, dst, w, sx.min(BLUR_MAX));
        }
        // A whole line at a time: the processor computes several pixels at once
        let k = kernel(sx);
        let r = k.len() / 2;
        let add = |d: &mut [[f32; N]], s: &[[f32; N]], c: f32| {
            for (d, s) in d.as_flattened_mut().iter_mut().zip(s.as_flattened()) {
                *d += s * c
            }
        };
        dst.as_flattened_mut().fill(0.0);
        for (d, s) in dst.chunks_exact_mut(w).zip(src.chunks_exact(w)) {
            for (t, c) in k.iter().enumerate() {
                // d[i] += s[i + t - r] * c
                if t < r {
                    let o = r - t;
                    if o < w {
                        add(&mut d[o..], &s[..w - o], *c)
                    }
                } else if t - r < w {
                    add(&mut d[..w - (t - r)], &s[t - r..], *c)
                }
            }
        }
    };
    if w == 0 || h == 0 {
        return;
    }
    let (sx, sy) = (sx.min(BLUR_MAX), sy.min(BLUR_MAX));
    let mut s = px.clone();
    if sx > 0.01 {
        par(px, w, h, &|y0, d| {
            let m = d.len() / w;
            run(&s[y0 * w..(y0 + m) * w], d)
        });
        if sy > 0.01 {
            s.copy_from_slice(px)
        }
    }
    if sy >= BIG {
        rows(&s, px, w, h, sy)
    } else if sy > 0.01 {
        let k = kernel(sy);
        let r = k.len() / 2;
        par(px, w, h, &|y0, d| {
            d.as_flattened_mut().fill(0.0);
            for (i, d) in d.chunks_exact_mut(w).enumerate() {
                let i = y0 + i;
                for t in i.saturating_sub(r)..=(i + r).min(h - 1) {
                    let c = k[t + r - i];
                    for (d, s) in d.as_flattened_mut().iter_mut().zip(s[t * w..(t + 1) * w].as_flattened()) {
                        *d += s * c
                    }
                }
            }
        })
    }
}
/// From this deviation on, three moving averages replace the kernel.
const BIG: f32 = 12.0;
/// Strips of lines computed at the same time, when there are enough of them to be worth it.
fn par<T: Send>(px: &mut [T], w: usize, h: usize, f: &(dyn Fn(usize, &mut [T]) + Sync)) {
    let n = if w * h < 60_000 { 1 } else { cores().min(h) };
    if n < 2 {
        return f(0, px);
    }
    let k = h.div_ceil(n);
    std::thread::scope(|s| {
        for (i, d) in px.chunks_mut(k * w).enumerate() {
            s.spawn(move || f(i * k, d));
        }
    })
}
fn cores() -> usize {
    static N: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    *N.get_or_init(|| std::thread::available_parallelism().map_or(1, |n| n.get()).min(8))
}
/// The three averages of a wide blur: places taken before and after.
fn spans3(s: f32) -> [(usize, usize); 3] {
    let d = (s * 3.0 * (2.0 * std::f32::consts::PI).sqrt() / 4.0 + 0.5).floor() as usize;
    if d % 2 == 1 { [(d / 2, d / 2); 3] } else { [(d / 2, d / 2 - 1), (d / 2 - 1, d / 2), (d / 2, d / 2)] }
}
/// Integer values: a moving sum then does not depend on where it starts.
const FIX: f32 = 8192.0;
/// Three moving averages along the rows.
fn cols<const N: usize>(src: &[[f32; N]], dst: &mut [[f32; N]], w: usize, s: f32) {
    let mut line = vec![[0i32; N]; w];
    let mut tmp = vec![[0i32; N]; w];
    for (d, s0) in dst.chunks_exact_mut(w).zip(src.chunks_exact(w)) {
        if s0.iter().all(|p| p.iter().all(|v| *v == 0.0)) {
            d.as_flattened_mut().fill(0.0);
            continue;
        }
        for (l, s) in line.iter_mut().zip(s0) {
            for z in 0..N {
                l[z] = (s[z] * FIX + 0.5) as i32
            }
        }
        for (l, r) in spans3(s) {
            let mut a = [0i32; N];
            let c = 1.0 / (l + r + 1) as f32;
            for p in &line[..r.min(w)] {
                for z in 0..N {
                    a[z] += p[z]
                }
            }
            for i in 0..w {
                if i + r < w {
                    let p = &line[i + r];
                    for z in 0..N {
                        a[z] += p[z]
                    }
                }
                if i > l {
                    let p = &line[i - l - 1];
                    for z in 0..N {
                        a[z] -= p[z]
                    }
                }
                let t = &mut tmp[i];
                for z in 0..N {
                    t[z] = (a[z] as f32 * c + 0.5) as i32
                }
            }
            std::mem::swap(&mut line, &mut tmp)
        }
        for (d, l) in d.iter_mut().zip(&line) {
            for z in 0..N {
                d[z] = l[z] as f32 * (1.0 / FIX)
            }
        }
    }
}
/// Three moving averages along the columns, in packets of neighbouring columns.
fn rows<const N: usize>(src: &[[f32; N]], dst: &mut [[f32; N]], w: usize, h: usize, s: f32) {
    const K: usize = 64;
    let strip = |x0: usize, out: &mut Vec<i32>| {
        let k = K.min(w - x0);
        let m = k * N;
        let mut a = vec![0i32; m * h];
        for (y, a) in a.chunks_exact_mut(m).enumerate() {
            for (a, s) in a.iter_mut().zip(src[y * w + x0..y * w + x0 + k].as_flattened()) {
                *a = (*s * FIX + 0.5) as i32
            }
        }
        let mut b = vec![0i32; m * h];
        let mut sum = vec![0i32; m];
        for (l, r) in spans3(s) {
            sum.fill(0);
            let c = 1.0 / (l + r + 1) as f32;
            for p in a.chunks_exact(m).take(r.min(h)) {
                for (s, p) in sum.iter_mut().zip(p) {
                    *s += p
                }
            }
            for y in 0..h {
                if y + r < h {
                    for (s, p) in sum.iter_mut().zip(&a[(y + r) * m..(y + r + 1) * m]) {
                        *s += p
                    }
                }
                if y > l {
                    for (s, p) in sum.iter_mut().zip(&a[(y - l - 1) * m..(y - l) * m]) {
                        *s -= p
                    }
                }
                for (b, s) in b[y * m..(y + 1) * m].iter_mut().zip(&sum) {
                    *b = (*s as f32 * c + 0.5) as i32
                }
            }
            std::mem::swap(&mut a, &mut b)
        }
        *out = a
    };
    let mut all: Vec<Vec<i32>> = vec![vec![]; w.div_ceil(K)];
    let n = if w * h < 60_000 { 1 } else { cores() };
    let g = all.len().div_ceil(n).max(1);
    let go = |i: usize, o: &mut [Vec<i32>]| o.iter_mut().enumerate().for_each(|(j, o)| strip((i * g + j) * K, o));
    if n == 1 {
        go(0, &mut all)
    } else {
        std::thread::scope(|s| {
            for (i, o) in all.chunks_mut(g).enumerate() {
                let go = &go;
                s.spawn(move || go(i, o));
            }
        })
    }
    for (y, d) in dst.chunks_exact_mut(w).enumerate() {
        for (d, a) in d.chunks_mut(K).zip(&all) {
            let m = d.len() * N;
            for (d, a) in d.as_flattened_mut().iter_mut().zip(&a[y * m..(y + 1) * m]) {
                *d = *a as f32 * (1.0 / FIX)
            }
        }
    }
}
/// Shortens the runs of identical ranks longer than the reach `r` of the blur:
/// the ranks kept, then for each original rank the one where to read the result.
fn shorten(n: usize, r: usize, same: impl Fn(usize) -> bool) -> (Vec<usize>, Vec<usize>) {
    let (mut keep, mut at) = (vec![], Vec::with_capacity(n));
    let mut i = 0;
    while i < n {
        let mut j = i + 1;
        while j < n && same(j) {
            j += 1
        }
        let (l, k) = (j - i, keep.len());
        let m = l.min(2 * r + 1);
        keep.extend(i..i + m);
        at.extend((0..l).map(|t| k + if t <= r { t.min(m - 1) } else if t + r >= l { t + m - l } else { r }));
        i = j
    }
    (keep, at)
}
/// Beyond this, a blur no longer changes anything visible.
pub const BLUR_MAX: f32 = 500.0;
pub fn blur_mask(m: &Mask, sx: f32, sy: f32) -> Mask {
    if sx < 2.0 && sx == sy {
        return blur_small(m, &bell_small(sx));
    }
    let (sx, sy) = (sx.min(BLUR_MAX), sy.min(BLUR_MAX));
    let (rx, ry) = ((sx * 3.0).ceil() as i32 + 1, (sy * 3.0).ceil() as i32 + 1);
    // Columns or rows all alike, as in the middle of a shadow: a single one is enough
    let (iw, ih) = (m.w.max(0) as usize, m.h.max(0) as usize);
    if iw > 2 * rx as usize + 32 || ih > 2 * ry as usize + 32 {
        let line = |y: usize| &m.a[y * iw..(y + 1) * iw];
        let mut same = vec![0u8; iw];
        for y in 0..ih {
            let l = line(y);
            for (s, (a, b)) in same[1..].iter_mut().zip(l[1..].iter().zip(l)) {
                *s |= a ^ b
            }
        }
        let xs = shorten(iw, rx as usize, |x| same[x] == 0);
        let ys = shorten(ih, ry as usize, |y| line(y) == line(y - 1));
        if xs.0.len() * ys.0.len() * 4 < iw * ih * 3 {
            let small = Mask { x: 0, y: 0, w: xs.0.len() as i32, h: ys.0.len() as i32, a: ys.0.iter().flat_map(|&y| xs.0.iter().map(move |&x| m.a[y * iw + x])).collect() };
            let b = blur_mask(&small, sx, sy);
            // The edge added by the blur stays whole
            let wide = |v: &[usize], n: usize, r: usize| -> Vec<usize> { (0..r).chain(v.iter().map(|x| x + r)).chain((0..r).map(|i| r + n + i)).collect() };
            let (cx, cy) = (wide(&xs.1, xs.0.len(), rx as usize), wide(&ys.1, ys.0.len(), ry as usize));
            let mut a: Vec<u8> = Vec::with_capacity(cx.len() * cy.len());
            for (i, &y) in cy.iter().enumerate() {
                if i > 0 && cy[i - 1] == y {
                    let n = a.len();
                    a.extend_from_within(n - cx.len()..)
                } else {
                    let l = &b.a[y * b.w as usize..][..b.w as usize];
                    a.extend(cx.iter().map(|&x| l[x]))
                }
            }
            return Mask { x: m.x - rx, y: m.y - ry, w: cx.len() as i32, h: cy.len() as i32, a };
        }
    }
    let (w, h) = ((m.w + 2 * rx) as usize, (m.h + 2 * ry) as usize);
    let mut p = vec![[0f32; 1]; w * h];
    for y in 0..m.h {
        for x in 0..m.w {
            p[(y + ry) as usize * w + (x + rx) as usize][0] = m.a[(y * m.w + x) as usize] as f32
        }
    }
    blur_f(&mut p, w, h, sx, sy);
    Mask { x: m.x - rx, y: m.y - ry, w: w as i32, h: h as i32, a: p.iter().map(|v| (v[0] + 0.5) as u8).collect() }
}
/// Weights of a small blur (less than 2 pixels): discrete Gaussian, from the centre to the edge, stopped below 1 %.
pub fn bell_small(s: f32) -> Vec<f32> {
    let v = (s as f64).powi(2);
    // Modified Bessel function of order n, through its series
    let term = |n: i32| {
        let mut t = (1..=n).fold(1.0, |t, i| t * v / 2.0 / i as f64);
        let mut sum = t;
        let mut k = 1.0;
        while t > 1e-9 {
            t *= v * v / 4.0 / (k * (k + n as f64));
            sum += t;
            k += 1.0
        }
        sum / v.exp_()
    };
    let mut g = vec![term(0)];
    for n in 1..8 {
        let t = term(n);
        if t <= 0.01 {
            break;
        }
        g.push(t)
    }
    let sum = g[0] + 2.0 * g[1..].iter().sum::<f64>();
    g.iter().map(|t| (t / sum) as f32).collect()
}
fn blur_small(m: &Mask, g: &[f32]) -> Mask {
    let r = g.len() - 1;
    let (iw, ih) = (m.w as usize, m.h as usize);
    let (w, h) = (iw + 2 * r, ih + 2 * r);
    let mut o = Mask { x: m.x - r as i32, y: m.y - r as i32, w: w as i32, h: h as i32, a: vec![0; w * h] };
    if iw == 0 || ih == 0 {
        return o;
    }
    let mut mid = vec![0u8; w * ih];
    let mut row = vec![0f32; w + 2 * r];
    for y in 0..ih {
        row.fill(0.0);
        row[2 * r..2 * r + iw].iter_mut().zip(&m.a[y * iw..]).for_each(|(d, s)| *d = *s as f32);
        for (x, d) in mid[y * w..(y + 1) * w].iter_mut().enumerate() {
            let c = x + r;
            *d = ((1..=r).fold(row[c] * g[0], |t, i| t + (row[c - i] + row[c + i]) * g[i]) + 0.5) as u8
        }
    }
    let mut sum = vec![0f32; w];
    for y in 0..h {
        sum.fill(0.5);
        for i in 0..=2 * r {
            // The source line `y - 2r + i` weighs according to its distance to the centre
            let Some(z) = (y + i).checked_sub(2 * r).filter(|z| *z < ih) else { continue };
            let k = g[i.abs_diff(r)];
            sum.iter_mut().zip(&mid[z * w..]).for_each(|(d, s)| *d += *s as f32 * k)
        }
        o.a[y * w..(y + 1) * w].iter_mut().zip(&sum).for_each(|(d, s)| *d = *s as u8)
    }
    o
}
pub fn blur_layer(l: &Layer, sx: f32, sy: f32) -> Layer {
    let (sx, sy) = (sx.min(BLUR_MAX), sy.min(BLUR_MAX));
    let (rx, ry) = ((sx * 3.0).ceil() as i32, (sy * 3.0).ceil() as i32);
    let mut o = Layer::new([l.x - rx, l.y - ry, l.x + l.w + rx, l.y + l.h + ry]);
    // Only the painted part counts: the rest of the layer is empty
    let Some(b) = l.painted() else { return o };
    let (w, h) = ((b[2] - b[0] + 2 * rx) as usize, (b[3] - b[1] + 2 * ry) as usize);
    let mut p = vec![[0f32; 4]; w * h];
    let n = (b[2] - b[0]) as usize;
    for y in b[1]..b[3] {
        let s = ((y * l.w + b[0]) * 4) as usize;
        let d = (y - b[1] + ry) as usize * w + rx as usize;
        for (d, s) in p[d..d + n].as_flattened_mut().iter_mut().zip(&l.px[s..s + n * 4]) {
            *d = *s as f32
        }
    }
    blur_f(&mut p, w, h, sx, sy);
    for (y, s) in p.chunks_exact(w).enumerate() {
        let d = ((b[1] as usize + y) * o.w as usize + b[0] as usize) * 4;
        for (d, s) in o.px[d..d + w * 4].iter_mut().zip(s.as_flattened()) {
            *d = (*s + 0.5) as u8
        }
    }
    o
}
/// Mask whose middle does not change: it is kept reduced, then stretched to the wanted size.
/// `cut`: repeated column and row; `more`: how many extra times.
pub fn stretch(m: &Mask, cut: (i32, i32), more: (i32, i32), at: (i32, i32), b: [i32; 4]) -> Mask {
    let (x, y) = (m.x + at.0, m.y + at.1);
    let c = [x.max(b[0]), y.max(b[1]), (x + m.w + more.0).min(b[2]), (y + m.h + more.1).min(b[3])];
    if m.a.is_empty() || c[0] >= c[2] || c[1] >= c[3] {
        return Mask { x: b[0], y: b[1], ..Mask::default() };
    }
    let (w, h) = ((c[2] - c[0]) as usize, (c[3] - c[1]) as usize);
    let mut a = vec![0u8; w * h];
    let small = |v: i32, cut: i32, more: i32| if v <= cut { v } else { (v - more).max(cut) };
    for (j, d) in a.chunks_exact_mut(w).enumerate() {
        let sy = small(c[1] + j as i32 - y, cut.1, more.1);
        let s = &m.a[(sy * m.w) as usize..((sy + 1) * m.w) as usize];
        // Start, repeated middle, end
        let (x0, x1) = (c[0] - x, c[2] - x);
        let p = (cut.0 - x0).clamp(0, x1 - x0) as usize;
        let q = (cut.0 + more.0 - x0).clamp(p as i32, x1 - x0) as usize;
        if p > 0 {
            d[..p].copy_from_slice(&s[x0 as usize..x0 as usize + p])
        }
        if q > p {
            d[p..q].fill(s[cut.0 as usize])
        }
        if q < w {
            let o = (x0 + q as i32 - more.0) as usize;
            d[q..].copy_from_slice(&s[o..o + w - q])
        }
    }
    Mask { x: c[0], y: c[1], w: w as i32, h: h as i32, a }
}
/// Share of a smoothed bell (three equal averages in a row) located beyond `x`.
fn bell(x: f32) -> f32 {
    let (x2, x3) = (x * x, x * x * x);
    match x {
        _ if x > 1.5 => 0.0,
        _ if x < -1.5 => 1.0,
        _ if x > 0.5 => 0.5625 - (x3 / 6.0 - 3.0 * x2 * 0.25 + 1.125 * x),
        _ if x > -0.5 => 0.5 - (0.75 * x - x3 / 3.0),
        _ => 0.4375 + (-x3 / 6.0 - 3.0 * x2 * 0.25 - 1.125 * x),
    }
}
/// Blurred shadow of an upright rectangle, placed on the pixel grid.
/// `None` if the rectangle is too small for its blur: its shape must then be blurred.
pub fn rect_shadow(r: &Rect, sg: f32, b: [i32; 4]) -> Option<Mask> {
    let n = (6.0 * sg).ceil();
    let pad = (n / 2.0).floor();
    let near = |v: f32| (v + 0.5).floor() as i32;
    let d = [near(r.x - pad), near(r.y - pad), near(r.r() + pad), near(r.b() + pad)];
    let (sw, sh) = (r.r().ceil() as i32 - r.x.floor() as i32, r.b().ceil() as i32 - r.y.floor() as i32);
    // Three more pixels than the blur, on each side
    // With hardly any blur, the grid can make the shadow smaller than its box
    let short = |all: i32, out: i32| out < all - out + 3 || all < out;
    if short(d[2] - d[0], sw) || short(d[3] - d[1], sh) {
        return None;
    }
    let c = [d[0].max(b[0]), d[1].max(b[1]), d[2].min(b[2]), d[3].min(b[3])];
    if c[0] >= c[2] || c[1] >= c[3] {
        return Some(Mask { x: b[0], y: b[1], ..Mask::default() });
    }
    let (n, mid) = (n as i32, (n as i32 >> 1) as f32);
    let edge: Vec<u8> = (0..n).map(|i| if i == 0 { 255 } else { 255 - (255.0 * bell((mid - i as f32 - 0.5) / (2.0 * sg))) as u8 }).collect();
    // The edge is computed on a small rectangle, whose middle column is then repeated; `true`: in the middle
    let line = |lo: i32, hi: i32, out: i32, from: i32, to: i32| -> Vec<(u32, bool)> {
        let (all, keep) = (hi - lo, hi - lo - out + 2);
        let w = all - (out - keep - 1);
        let sw = w - n;
        let inner = sw - ((n & !1) - 1);
        let at = |i: i32| {
            if n <= sw {
                return edge[((((2 * i + 1 - w).abs() - inner) >> 1).max(0) as usize).min(edge.len() - 1)] as u32;
            }
            let g = 1.5 - (i as f32 + 0.5) / (2.0 * sg);
            (255.0 * (bell(g) - bell(g + sw as f32 / (2.0 * sg)))) as u8 as u32
        };
        let small: Vec<u32> = (0..w).map(at).collect();
        (from - lo..to - lo)
            .map(|i| {
                let j = if i < keep { i } else { (i - (all - w)).max(keep) };
                (small[j as usize], j == keep)
            })
            .collect()
    };
    let (xs, ys) = (line(d[0], d[2], sw, c[0], c[2]), line(d[1], d[3], sh, c[1], c[3]));
    let mut a = Vec::with_capacity(xs.len() * ys.len());
    for (y, v) in &ys {
        for (x, h) in &xs {
            let p = x * y + 128;
            a.push(if *v && *h { 255 } else { ((p + (p >> 8)) >> 8) as u8 })
        }
    }
    Some(Mask { x: c[0], y: c[1], w: c[2] - c[0], h: c[3] - c[1], a })
}

/// Image placed in a space: from the screen to the pixels of the image.
pub struct ImgSh {
    pub b: Arc<Pixels>,
    /// Screen → texels of the chosen level
    pub inv: H,
    pub near: bool,
    /// Repetition (period in texels), otherwise the edges are extended
    pub tile: (bool, bool),
}
impl ImgSh {
    /// `m`: space of the image (1 unit = 1 pixel of the image) to the screen.
    pub fn new(b: &Bitmap, m: &H, near: bool, tile: (bool, bool)) -> Option<ImgSh> {
        let v = &m.0;
        let n = if near || !m.affine() { b.full() } else { b.fit((v[0] * v[0] + v[3] * v[3]).sqrt(), (v[1] * v[1] + v[4] * v[4]).sqrt()) };
        ImgSh::of(b, n, m, near, tile)
    }
    /// Image letter.
    pub fn glyph(b: &Bitmap, m: &H) -> Option<ImgSh> {
        ImgSh::of(b, if m.affine() { b.fit_glyph(m.scale_of()) } else { b.full() }, m, false, (false, false))
    }
    fn of(b: &Bitmap, n: std::sync::Arc<crate::photos::Pixels>, m: &H, near: bool, tile: (bool, bool)) -> Option<ImgSh> {
        let mut m = *m;
        if (n.w, n.h) != (b.w, b.h) {
            m = m.mul(&H::sc(b.w as f32 / n.w as f32, b.h as f32 / n.h as f32))
        }
        let b = n;
        let whole = m.is_tr() && m.0[2].fract() == 0.0 && m.0[5].fract() == 0.0;
        Some(ImgSh { inv: m.inv()?, b, near: near || whole, tile })
    }
    #[inline]
    fn px(&self, x: i64, y: i64) -> [u8; 4] {
        let (w, h) = (self.b.w as i64, self.b.h as i64);
        let x = if self.tile.0 { x.rem_euclid(w) } else { x.clamp(0, w - 1) };
        let y = if self.tile.1 { y.rem_euclid(h) } else { y.clamp(0, h - 1) };
        let i = ((y * w + x) * 4) as usize;
        let p = self.b.px();
        [p[i], p[i + 1], p[i + 2], p[i + 3]]
    }
}
impl Shader for ImgSh {
    fn at(&self, x: f32, y: f32) -> [u8; 4] {
        let (u, v) = self.inv.at(x, y);
        if self.near {
            return self.px((u - 1e-4).floor() as i64, (v - 1e-4).floor() as i64);
        }
        let k = &self.inv.0;
        if k[1] != 0.0 || k[3] != 0.0 {
            let (u, v) = (u - 0.5, v - 0.5);
            let (i, j) = (u.floor() as i64, v.floor() as i64);
            return crate::tile::smooth(self.px(i, j), self.px(i + 1, j), self.px(i, j + 1), self.px(i + 1, j + 1), u - u.floor(), v - v.floor());
        }
        let ((i, a), (j, c)) = (crate::tile::step(u - 0.5), crate::tile::step(v - 0.5));
        if a | c == 0 {
            return self.px(i, j);
        }
        crate::tile::blend(self.px(i, j), self.px(i + 1, j), self.px(i, j + 1), self.px(i + 1, j + 1), a, c)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_shadow_with_hardly_any_blur_keeps_to_its_box() {
        for sg in [0.01, 0.1, 0.16, 0.17, 0.3, 0.6] {
            for k in 0..200 {
                let (x, y) = (k as f32 * 0.37, k as f32 * 0.11);
                let r = Rect::new(x, y, 3.0 + k as f32 * 0.23, 2.1 + k as f32 * 0.31);
                if let Some(m) = rect_shadow(&r, sg, [0, 0, 400, 400]) {
                    assert_eq!(m.a.len(), (m.w * m.h) as usize)
                }
            }
        }
    }

    /// A strip stretched then cut anywhere gives the same pixels as the whole stretched strip.
    #[test]
    fn a_shadow_with_hardly_any_blur_keeps_to_its_box() {
        for sg in [0.01, 0.1, 0.16, 0.17, 0.3, 0.6] {
            for k in 0..200 {
                let (x, y) = (k as f32 * 0.37, k as f32 * 0.11);
                let r = Rect::new(x, y, 3.0 + k as f32 * 0.23, 2.1 + k as f32 * 0.31);
                if let Some(m) = rect_shadow(&r, sg, [0, 0, 400, 400]) {
                    assert_eq!(m.a.len(), (m.w * m.h) as usize)
                }
            }
        }
    }

    #[test]
    fn stretched_mask_matches_the_whole_one() {
        let (w, h) = (9, 7);
        let m = Mask { x: -3, y: 2, w, h, a: (0..w * h).map(|i| (i * 37 % 251) as u8).collect() };
        for more in [(0, 0), (1, 5), (20, 0), (13, 30)] {
            let cut = (4, 3);
            let big = |x: i32, y: i32| {
                let f = |v: i32, c: i32, e: i32| if v <= c { v } else if v <= c + e { c } else { v - e };
                m.a[(f(y, cut.1, more.1) * w + f(x, cut.0, more.0)) as usize]
            };
            for x0 in -12..45 {
                for (x1, y0, y1) in [(x0 + 1, -5, 50), (x0 + 6, 4, 9), (x0 + 40, 20, 30), (x0, 0, 9)] {
                    let o = stretch(&m, cut, more, (5, 1), [x0, y0, x1, y1]);
                    for y in o.y..o.y + o.h {
                        for x in o.x..o.x + o.w {
                            assert_eq!(o.a[((y - o.y) * o.w + x - o.x) as usize], big(x - 2, y - 3), "{more:?} {x} {y}")
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod fast {
    use super::*;
    /// The fast versions give exactly the pixels of `over`.
    #[test]
    fn same_pixels() {
        let mut z = 1u32;
        let mut next = || {
            z = z.wrapping_mul(1664525).wrapping_add(1013904223);
            (z >> 16) as u8
        };
        for t in 0..20_000 {
            let mut px = |solid: bool| {
                let a = if solid { 255 } else { next() };
                [0; 3].map(|_: u8| (next() as u32 * a as u32 / 255) as u8).into_iter().chain([a]).collect::<Vec<u8>>()
            };
            let n = 1 + t % 90;
            let d: Vec<u8> = (0..n).flat_map(|i| px(i % 3 == 0)).collect();
            let colors: Vec<[u8; 4]> = (0..n).map(|_| px(false).try_into().unwrap()).collect();
            let s = colors[0];
            let row: Vec<u8> = (0..n).map(|_| [0, 255, next(), next()][t % 4]).collect();
            let (mut a, mut b) = (d.clone(), d.clone());
            if s[3] > 0 {
                ink(&mut a, s, &row);
                b.chunks_exact_mut(4).zip(&row).for_each(|(d, c)| over(d, s, *c as u32));
                assert_eq!(a, b)
            }
            let (mut a, mut b) = (d.clone(), d);
            lay::<false>(&mut a, &colors);
            b.chunks_exact_mut(4).zip(&colors).filter(|(_, s)| s[3] > 0).for_each(|(d, s)| over(d, *s, 255));
            assert_eq!(a, b)
        }
    }
    /// A blur whose middle was shortened gives the same mask as a whole blur.
    #[test]
    fn short_blur() {
        for (w, h, s) in [(300, 260, 7.0), (500, 90, 14.0), (90, 420, 13.3), (400, 400, 20.0)] {
            let mut m = Mask { x: 0, y: 0, w: w as i32, h: h as i32, a: vec![0; w * h] };
            for y in 0..h {
                for x in 0..w {
                    m.a[y * w + x] = if x > 20 && y > 11 && x + 9 < w && y + 14 < h { if x + y < 60 { 120 } else { 255 } } else { 0 }
                }
            }
            let a = blur_mask(&m, s, s);
            let r = (s * 3.0).ceil() as i32 + 1;
            let (bw, bh) = ((w as i32 + 2 * r) as usize, (h as i32 + 2 * r) as usize);
            let mut p = vec![[0f32; 1]; bw * bh];
            for y in 0..h {
                for x in 0..w {
                    p[(y + r as usize) * bw + x + r as usize][0] = m.a[y * w + x] as f32
                }
            }
            blur_f(&mut p, bw, bh, s, s);
            assert_eq!((a.w, a.h), (bw as i32, bh as i32));
            assert!(a.a.iter().zip(&p).all(|(a, p)| *a == (p[0] + 0.5) as u8))
        }
    }
}
