//! Drawing of letters and text lines.
use crate::maths::Maths;
use crate::color::Color;
use crate::fonts::{Glyph, SFont, Seg};
use crate::geom::*;
use crate::raster::*;
use crate::stroke::{Stroke, stroke};
use crate::style::*;
use std::cell::RefCell;
use crate::hash::HashMap;
use std::rc::Rc;

type GKey = (u64, u32, u8, u8, [u32; 4]);
#[derive(Default)]
pub struct Glyphs {
    masks: RefCell<HashMap<GKey, Rc<Mask>>>,
    /// Shadows of rounded boxes, without their middle
    pub shadows: RefCell<HashMap<[u32; 16], Rc<Mask>>>,
    luts: RefCell<HashMap<u8, Rc<[u8; 256]>>>,
    bits: RefCell<HashMap<(u64, u32, u32), Option<Rc<(Rc<crate::res::Bitmap>, f32, f32, f32)>>>>,
}

/// Outline of a glyph at its size, slanted if needed.
pub fn outline(f: &SFont, id: u32) -> Path {
    let s = f.size;
    let k = f.skew * s;
    f.face
        .outline(id)
        .iter()
        .map(|g| match *g {
            Seg::M(x, y) => Seg::M(x * s - y * k, y * s),
            Seg::L(x, y) => Seg::L(x * s - y * k, y * s),
            Seg::Q(a, b, x, y) => Seg::Q(a * s - b * k, b * s, x * s - y * k, y * s),
            Seg::C(a, b, c, d, x, y) => Seg::C(a * s - b * k, b * s, c * s - d * k, d * s, x * s - y * k, y * s),
            Seg::K(a, b, w, x, y) => Seg::K(a * s - b * k, b * s, w, x * s - y * k, y * s),
            Seg::Z => Seg::Z,
        })
        .collect()
}
/// Thickness added by synthetic bold.
pub fn embolden(size: f32) -> f32 {
    let k = if size <= 9.0 { 1.0 / 24.0 } else if size >= 36.0 { 1.0 / 32.0 } else { 1.0 / 24.0 + (1.0 / 32.0 - 1.0 / 24.0) * (size - 9.0) / 27.0 };
    size * k
}
/// Letter in synthetic bold: its thickened outline and its interior in one path, turning the same way.
fn fat(p: &Path, w: f32, res: f32) -> Path {
    let mut o = stroke(p, &Stroke { join: 0, ..Stroke::new(w) }, res);
    // Direction of the outline that goes the lowest: the outer one
    let (mut low, mut turn) = (f32::MIN, 0.0);
    let (mut y1, mut area) = (f32::MIN, 0.0f32);
    let (mut a, mut b) = ((0.0, 0.0), (0.0, 0.0));
    let mut parts: Vec<Vec<Seg>> = vec![];
    for g in p.iter().chain([&Seg::M(0.0, 0.0)]) {
        let mut to = |z: (f32, f32), b: &mut (f32, f32)| {
            area += b.0 * z.1 - z.0 * b.1;
            y1 = y1.max(z.1);
            *b = z
        };
        match *g {
            Seg::M(x, y) => {
                to(a, &mut b);
                if !parts.is_empty() && y1 > low {
                    (low, turn) = (y1, area)
                }
                (y1, area) = (y, 0.0);
                (a, b) = ((x, y), (x, y));
                parts.push(vec![])
            }
            Seg::L(x, y) => to((x, y), &mut b),
            Seg::Q(c, d, x, y) | Seg::K(c, d, _, x, y) => {
                to((c, d), &mut b);
                to((x, y), &mut b)
            }
            Seg::C(c, d, e, f, x, y) => {
                to((c, d), &mut b);
                to((e, f), &mut b);
                to((x, y), &mut b)
            }
            Seg::Z => {}
        }
        parts.last_mut().unwrap().push(*g)
    }
    parts.pop();
    if turn >= 0.0 {
        o.extend(p.iter().copied());
        return o;
    }
    for c in parts {
        let end = |g: &Seg| match *g {
            Seg::M(x, y) | Seg::L(x, y) | Seg::Q(_, _, x, y) | Seg::C(_, _, _, _, x, y) | Seg::K(_, _, _, x, y) => Some((x, y)),
            Seg::Z => None,
        };
        let c: Vec<Seg> = c.into_iter().filter(|g| !matches!(g, Seg::Z)).collect();
        let z = end(c.last().unwrap()).unwrap();
        o.push(Seg::M(z.0, z.1));
        for i in (1..c.len()).rev() {
            let (x, y) = end(&c[i - 1]).unwrap();
            o.push(match c[i] {
                Seg::Q(a, b, ..) => Seg::Q(a, b, x, y),
                Seg::K(a, b, w, ..) => Seg::K(a, b, w, x, y),
                Seg::C(a, b, c, d, ..) => Seg::C(c, d, a, b, x, y),
                _ => Seg::L(x, y),
            })
        }
        o.push(Seg::Z)
    }
    o
}
const BIG: [i32; 4] = [-4000, -4000, 4000, 4000];

/// Pixel where a letter lands, and the quarter pixel where it starts in it.
fn seat(m: &H, x: f32, y: f32) -> Option<((i32, i32), u8, u8)> {
    let (dx, dy) = m.at(x, y);
    if !dx.is_finite() || !dy.is_finite() || dx.abs() > 1e6 || dy.abs() > 1e6 {
        return None;
    }
    let v = &m.0;
    let sub = |a: f32| {
        let a = a + 0.125;
        let i = a.floor();
        (i as i32, ((a - i) * 4.0) as u8 & 3)
    };
    // Exactly between two pixels, up to computation errors, we round towards the bottom of the page
    let whole = |a: f32| ((a + 0.50003).floor() as i32, 0u8);
    // The baseline is snapped to a whole pixel when the text is upright
    let ((ix, sx), (iy, sy)) = if v[3] == 0.0 && v[1] == 0.0 { (sub(dx), whole(dy)) } else if v[0] == 0.0 && v[4] == 0.0 { (whole(dx), sub(dy)) } else { (sub(dx), sub(dy)) };
    Some(((ix, iy), sx, sy))
}
impl Glyphs {
    /// Skia's contrast correction (contrast 0.2, gamma 1.2).
    fn lut(&self, c: [u8; 4]) -> Rc<[u8; 256]> {
        let f = |v: u8| (v as f32 / 255.0).powf_(1.1875);
        let a = c[3].max(1) as f32;
        let un = |v: u8| ((v as f32 * 255.0 / a).round().min(255.0)) as u8;
        let l = 0.2126 * f(un(c[0])) + 0.7152 * f(un(c[1])) + 0.0722 * f(un(c[2]));
        let l = (l.powf_(1.0 / 1.1875) * 255.0).round() as u8;
        let q = l >> 5;
        let l = (q << 5) | (q << 2) | (q >> 1);
        self.luts
            .borrow_mut()
            .entry(l)
            .or_insert_with(|| {
                let g = 1.1875f32;
                let src = l as f32 / 255.0;
                let dst = 1.0 - src;
                let (ls, ld) = (src.powf_(g), dst.powf_(g));
                let ac = 0.2 * ld;
                Rc::new(std::array::from_fn(|i| {
                    let a = i as f32 / 255.0;
                    let b = a + (1.0 - a) * ac * a;
                    let r = if (dst - src).abs() < 1.0 / 256.0 { b } else { ((ls * b + (1.0 - b) * ld).powf_(1.0 / g) - dst) / (src - dst) };
                    (r * 255.0 + 0.5).clamp(0.0, 255.0) as u8
                }))
            })
            .clone()
    }
    fn mask(&self, f: &Rc<SFont>, id: u32, m: &H, sx: u8, sy: u8) -> Rc<Mask> {
        let v = &m.0;
        let key = (f.key, id, sx, sy, [v[0].to_bits(), v[1].to_bits(), v[3].to_bits(), v[4].to_bits()]);
        if let Some(m) = self.masks.borrow().get(&key) {
            return m.clone();
        }
        // Points snapped to 1/64 of a pixel, at the displayed size, then the letter is slanted
        let z = m.scale_of().max(1e-6);
        let k = f.skew;
        // A nearly whole matrix must not lose 1/64 of the size
        let sz = f.size * z * 64.0;
        let sz = if (sz - sz.round()).abs() < 0.02 { sz.round() } else { sz } / 64.0;
        let p: Path = f.face.drawn(id, sz).iter().map(|g| match *g {
            Seg::M(x, y) => Seg::M(x - y * k, y),
            Seg::L(x, y) => Seg::L(x - y * k, y),
            Seg::Q(a, b, x, y) => Seg::Q(a - b * k, b, x - y * k, y),
            Seg::C(a, b, c, d, x, y) => Seg::C(a - b * k, b, c - d * k, d, x - y * k, y),
            Seg::K(a, b, w, x, y) => Seg::K(a - b * k, b, w, x - y * k, y),
            Seg::Z => Seg::Z,
        }).collect();
        let t = H::new(v[0] / z, v[3] / z, v[1] / z, v[4] / z, sx as f32 / 4.0, sy as f32 / 4.0);
        let p = if f.bold { fat(&p, embolden(f.size * z), t.scale_of()) } else { p };
        let k = Rc::new(cover(&t, &p, false, BIG));
        self.masks.borrow_mut().insert(key, k.clone());
        k
    }
    /// Places a glyph whose origin is (x, y) in the space m.
    /// Letter of a shadow: an emoji only leaves its shape there, in the colour of the shadow.
    #[allow(clippy::too_many_arguments)]
    pub fn shade(&self, l: &mut Layer, m: &H, f: &Rc<SFont>, id: u32, x: f32, y: f32, c: &Clip, p: &Paint, ink: &Color) {
        if !f.face.bitmap && !f.face.color {
            return self.glyph(l, m, f, id, x, y, c, p, ink, Blend::Normal);
        }
        let ((a, b), e) = (m.at(x, y), m.scale_of() * f.size * 2.0 + 2.0);
        let r = c.cut(l.bounds()).cut([(a - e) as i32, (b - e) as i32, (a + e) as i32, (b + e) as i32]).r;
        if r[0] >= r[2] || r[1] >= r[3] {
            return;
        }
        let mut o = Layer::new(r);
        let black = Color::BLACK;
        self.glyph(&mut o, m, f, id, x, y, &Clip { r, m: None }, &crate::raster::solid(&black), &black, Blend::Normal);
        let k = Mask { x: o.x, y: o.y, w: o.w, h: o.h, a: o.px.chunks_exact(4).map(|p| p[3]).collect() };
        l.mask(&k, c, p, Blend::Normal)
    }
    #[allow(clippy::too_many_arguments)]
    pub fn glyph(&self, l: &mut Layer, m: &H, f: &Rc<SFont>, id: u32, x: f32, y: f32, c: &Clip, p: &Paint, fg: &Color, blend: Blend) {
        if f.face.bitmap || f.face.color {
            // Same places as the other letters: quarter pixel along a straight line, baseline on a whole pixel
            let v = &m.0;
            let (qx, qy) = if m.scale_of() * f.size <= 256.0 && v[1] == 0.0 && v[3] == 0.0 && v[0] != 0.0 && v[4] != 0.0 && m.affine() {
                let (dx, dy) = m.at(x, y);
                (x + (((dx + 0.125) * 4.0).floor() / 4.0 - dx) / v[0], y + ((dy + 0.50003).floor() - dy) / v[4])
            } else {
                (x, y)
            };
            if f.face.bitmap && self.bitmap(l, m, f, id, qx, qy, c, p, blend) {
                return;
            }
            if f.face.color && crate::colr::draw(l, m, f, id, qx, qy, c, fg, blend) {
                return;
            }
        }
        let sc = m.scale_of() * f.size;
        if !m.affine() || sc > 256.0 {
            let t = m.mul(&H::tr(x, y));
            let o = outline(f, id);
            let o = if f.bold { fat(&o, embolden(f.size), sc / f.size) } else { o.to_vec().into() };
            l.fill(&t, &o, false, c, p, blend);
            return;
        }
        let Some((at, sx, sy)) = seat(m, x, y) else { return };
        self.stamp(l, &self.mask(f, id, m, sx, sy), at, c, p, blend)
    }
    /// Outline of a letter, `w` thick, placed like it.
    #[allow(clippy::too_many_arguments)]
    pub fn outlined(&self, l: &mut Layer, m: &H, f: &Rc<SFont>, id: u32, x: f32, y: f32, w: f32, c: &Clip, p: &Paint) {
        let z = m.scale_of();
        if !m.affine() || z * f.size > 256.0 {
            return l.fill(&m.mul(&H::tr(x, y)), &stroke(&outline(f, id), &Stroke::new(w), z), false, c, p, Blend::Normal);
        }
        let Some((at, sx, sy)) = seat(m, x, y) else { return };
        let v = &m.0;
        let t = H::new(v[0], v[3], v[1], v[4], sx as f32 / 4.0, sy as f32 / 4.0);
        // The stroke follows the letter snapped to 1/64 of a pixel, like its fill
        let k = f.skew;
        let path: Path = f.face.drawn(id, f.size * z).iter().map(|g| match *g {
            Seg::M(x, y) => Seg::M(x - y * k, y),
            Seg::L(x, y) => Seg::L(x - y * k, y),
            Seg::Q(a, b, x, y) => Seg::Q(a - b * k, b, x - y * k, y),
            Seg::C(a, b, c, d, x, y) => Seg::C(a - b * k, b, c - d * k, d, x - y * k, y),
            g => g,
        }).collect();
        let t = H::new(t.0[0] / z, t.0[3] / z, t.0[1] / z, t.0[4] / z, sx as f32 / 4.0, sy as f32 / 4.0);
        self.stamp(l, &cover(&t, &stroke(&path, &Stroke::new(w * z), 1.0), false, BIG), at, c, p, Blend::Normal)
    }
    fn stamp(&self, l: &mut Layer, k: &Mask, (ix, iy): (i32, i32), c: &Clip, p: &Paint, blend: Blend) {
        if k.a.is_empty() {
            return;
        }
        let r = [k.x + ix, k.y + iy, k.x + ix + k.w, k.y + iy + k.h];
        if c.cut(r).cut(l.bounds()).empty() {
            return;
        }
        let t = if let Paint::Solid(s) = p { self.lut(*s) } else { Rc::new(std::array::from_fn(|i| i as u8)) };
        l.mask_lut(k, (ix, iy), &t, c, p, blend)
    }
    #[allow(clippy::too_many_arguments)]
    fn bitmap(&self, l: &mut Layer, m: &H, f: &Rc<SFont>, id: u32, x: f32, y: f32, c: &Clip, p: &Paint, blend: Blend) -> bool {
        let sz = f.size * m.scale_of();
        let key = (f.key, id, sz.round() as u32);
        let b = self.bits.borrow().get(&key).cloned();
        let b = match b {
            Some(b) => b,
            None => {
                let g = load_bitmap(f, id, sz);
                self.bits.borrow_mut().insert(key, g.clone());
                g
            }
        };
        let Some(b) = b else { return false };
        let k = f.size / b.3;
        let t = m.mul(&H::tr(x + b.1 * k, y - b.2 * k)).mul(&H::sc(k, k));
        if let Some(s) = ImgSh::glyph(&b.0, &t) {
            let r = Rect::new(0.0, 0.0, b.0.w as f32, b.0.h as f32);
            // Upright, the image fills whole pixels, without a softened edge
            let v = &t.0;
            let (t, r) = if t.affine() && v[1] == 0.0 && v[3] == 0.0 {
                let ((x, y), (z, w)) = (t.at(0.0, 0.0), t.at(r.w, r.h));
                let (x, z, y, w) = (x.min(z).round(), x.max(z).round(), y.min(w).round(), y.max(w).round());
                (H::ID, Rect::new(x, y, z - x, w - y))
            } else {
                (t, r)
            };
            match p {
                Paint::Solid(q) if q[3] < 255 => {
                    let mut tmp = Layer::new(c.cut(l.bounds()).r);
                    tmp.fill(&t, &rect_path(&r), false, &Clip { r: tmp.bounds(), m: None }, &Paint::Sh(&s), Blend::Normal);
                    l.compose(&tmp, c, q[3] as f32 / 255.0, blend)
                }
                _ => l.fill(&t, &rect_path(&r), false, c, &Paint::Sh(&s), blend),
            }
        }
        true
    }
}
fn load_bitmap(f: &SFont, id: u32, size: f32) -> Option<Rc<(Rc<crate::res::Bitmap>, f32, f32, f32)>> {
    use skrifa::MetadataProvider;
    use skrifa::bitmap::*;
    let g = f.face.fref.bitmap_strikes().glyph_for_size(skrifa::instance::Size::new(size), skrifa::GlyphId::new(id))?;
    let (bm, w, h) = match &g.data {
        BitmapData::Png(d) => {
            let b: crate::res::Bitmap = crate::res::decode(d)?.into();
            let (w, h) = (b.w, b.h);
            (b, w, h)
        }
        BitmapData::Bgra(d) => {
            let mut px = d.to_vec();
            px.chunks_exact_mut(4).for_each(|p| p.swap(0, 2));
            (crate::res::Bitmap::new(g.width, g.height, px), g.width, g.height)
        }
        _ => return None,
    };
    let _ = w;
    let top = if g.placement_origin == Origin::BottomLeft { g.bearing_y + h as f32 } else { g.bearing_y };
    Some(Rc::new((Rc::new(bm), g.bearing_x + g.inner_bearing_x, top + g.inner_bearing_y, g.ppem_y)))
}

/// Space of a line: u along the text, v downwards.
pub fn line_h(wm: Wm, r: &Rect) -> H {
    match wm {
        Wm::Htb => H::tr(r.x, r.y),
        Wm::Slr => H::new(0.0, -1.0, 1.0, 0.0, r.x, r.y + r.h),
        _ => H::new(0.0, 1.0, -1.0, 0.0, r.x + r.w, r.y),
    }
}
/// Axis of upright letters and baseline of sideways letters. In a vertical line, everything starts from the top of the text
/// according to its first font `p`; upright letters are centred using the heights of their own font `f`.
pub fn axes(central: bool, asc: f32, p: &SFont, f: &SFont) -> (f32, f32) {
    if !central {
        return (asc, asc);
    }
    let top = asc - ((p.asc + p.desc) / 2.0).ceil();
    (top + p.asc - (f.asc - f.desc) / 2.0, top + p.asc)
}
/// Matrix and origin of a glyph in the space of the line.
/// `asc`: axis of upright letters; `base`: baseline of sideways letters.
pub fn place(g: &Glyph, u: f32, (asc, base): (f32, f32)) -> (H, f32, f32) {
    if g.up {
        // Upright in a rotated line: we cancel the rotation around the point
        // Local space: x' = -v, y' = u
        let r = H::new(0.0, -1.0, 1.0, 0.0, u, asc);
        return (r, g.xo, g.yo);
    }
    (H::ID, u + g.xo, base + g.yo)
}

/// Places where the glyphs cross a horizontal strip. As in Skia, the control points
/// that fall in the strip count too, even if they stick out a little from the outline.
pub fn crossings(f: &SFont, id: u32, x: f32, y: f32, top: f32, bot: f32, out: &mut Vec<(f32, f32)>) {
    let (top, bot) = (top - y, bot - y);
    let mut r: Option<(f32, f32)> = None;
    let mut add = |z: f32| r = Some(r.map_or((z, z), |r: (f32, f32)| (r.0.min(z), r.1.max(z))));
    let (mut at, mut from) = ((0.0, 0.0), (0.0, 0.0));
    for s in outline(f, id).iter() {
        let v: [(f32, f32); 4];
        let n = match *s {
            Seg::M(a, b) => {
                (at, from) = ((a, b), (a, b));
                continue;
            }
            Seg::L(a, b) => {
                v = [at, (a, b), at, at];
                2
            }
            Seg::Q(a, b, c, d) | Seg::K(a, b, _, c, d) => {
                v = [at, (a, b), (c, d), at];
                3
            }
            Seg::C(a, b, c, d, e, g) => {
                v = [at, (a, b), (c, d), (e, g)];
                4
            }
            Seg::Z => {
                v = [at, from, at, at];
                2
            }
        };
        let v = &v[..n];
        at = v[n - 1];
        if v.iter().all(|p| p.1 <= top) || v.iter().all(|p| p.1 >= bot) {
            continue;
        }
        for p in v {
            if p.1 > top && p.1 < bot {
                add(p.0)
            }
        }
        // Point of the curve at time `t`, by successive halves
        let on = |t: f32| {
            let mut q = [(0.0, 0.0); 4];
            q[..n].copy_from_slice(v);
            for k in (1..n).rev() {
                for i in 0..k {
                    q[i] = (q[i].0 + (q[i + 1].0 - q[i].0) * t, q[i].1 + (q[i + 1].1 - q[i].1) * t)
                }
            }
            q[0]
        };
        let m = if n == 2 { 1 } else { 16 };
        let mut a = v[0];
        for i in 1..=m {
            let b = on(i as f32 / m as f32);
            for l in [top, bot] {
                if (a.1 < l) != (b.1 < l) {
                    add(a.0 + (b.0 - a.0) * (l - a.1) / (b.1 - a.1))
                }
            }
            a = b
        }
    }
    if let Some(r) = r {
        out.push((r.0 + x, r.1 + x))
    }
}
