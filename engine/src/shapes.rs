//! Outlines for shape-outside.
use crate::boxes::*;
use crate::geom::*;
use crate::layout::*;
use crate::raster::{Path, polys};
use crate::res::Image;
use crate::stroke::{RRect, Stroke, stroke};
use crate::style::*;
use crate::tile::GradF;

/// Outline of a float in the line's space: u along it, v downwards,
/// from the corner of the margin box.
pub enum Contour {
    /// Sides of the outline, with its margin
    Poly(Vec<[f32; 4]>),
    /// Image: bounds pixel by pixel
    Rows(i32, Vec<Option<(f32, f32)>>),
}
impl Contour {
    /// Bounds taken over [a, b].
    pub fn span(&self, a: f32, b: f32) -> Option<(f32, f32)> {
        let mut r: Option<(f32, f32)> = None;
        let mut add = |x: f32| r = Some(r.map(|r| (r.0.min(x), r.1.max(x))).unwrap_or((x, x)));
        match self {
            Contour::Poly(v) => {
                let (lo, hi) = v.iter().fold((f32::MAX, f32::MIN), |c, e| (c.0.min(e[1]).min(e[3]), c.1.max(e[1]).max(e[3])));
                if b <= lo || a >= hi {
                    return None;
                }
                for e in v {
                    let (p, q) = if e[1] <= e[3] { ((e[0], e[1]), (e[2], e[3])) } else { ((e[2], e[3]), (e[0], e[1])) };
                    if q.1 <= a + 1e-3 || p.1 >= b - 1e-3 || q.1 - p.1 < 1e-4 {
                        continue;
                    }
                    let at = |y: f32| if q.1 == p.1 { p.0 } else { p.0 + (q.0 - p.0) * (y - p.1) / (q.1 - p.1) };
                    add(at(p.1.max(a)));
                    add(at(q.1.min(b)));
                    if q.1 == p.1 {
                        add(q.0)
                    }
                }
            }
            Contour::Rows(y, v) => {
                let (i, j) = ((a.floor() as i32 - y).max(0), (b.ceil() as i32 - y).min(v.len() as i32));
                for k in i..j {
                    if let Some(z) = v[k as usize] {
                        add(z.0);
                        add(z.1)
                    }
                }
            }
        }
        r
    }
}

/// Radius of the margin box: reduced when it is smaller than the margin.
pub fn grow(r: (f32, f32), a: f32, b: f32) -> (f32, f32) {
    let one = |r: f32, m: f32| {
        if m <= 0.0 {
            return (r + m).max(0.0);
        }
        let k = r / m;
        if k >= 1.0 { r + m } else { r + m * (1.0 + (k - 1.0).powi(3)) }
    };
    (one(r.0, a), one(r.1, b))
}
pub fn outside(l: &L, k: &Bx, f: &Frag, ma: &[f32; 4], wm: Wm, cbw: f32) -> Option<Contour> {
    let st = &k.st;
    // Physical space, from the corner of the margin box
    let bx = Rect::new(ma[3], ma[0], f.w, f.h);
    let (tw, th) = (f.w + ma[1] + ma[3], f.h + ma[0] + ma[2]);
    let refb = |b: BoxRef| -> RRect {
        let rr = crate::paint::rrect(st, &bx);
        match b {
            BoxRef::Padding => rr.inset(f.bor),
            BoxRef::Content | BoxRef::Fill => rr.inset(std::array::from_fn(|i| f.bor[i] + f.pad[i])),
            BoxRef::Border | BoxRef::Stroke | BoxRef::View => rr,
            _ => {
                let r = &rr.rad;
                RRect { r: Rect::new(0.0, 0.0, tw, th), rad: [grow(r[0], ma[3], ma[0]), grow(r[1], ma[1], ma[0]), grow(r[2], ma[1], ma[2]), grow(r[3], ma[3], ma[2])], shape: rr.shape, cut: rr.cut }
            }
        }
    };
    let mg = st.shape_margin.raw(cbw).max(0.0);
    let pt = |x: f32, y: f32| match wm {
        Wm::Htb => (x, y),
        Wm::Vlr => (y, x),
        Wm::Slr => (th - y, x),
        _ => (y, tw - x),
    };
    let poly = |p: Path| {
        let mut e = vec![];
        let mut go = |p: &Path| {
            for (v, _) in polys(p, 0.01) {
                for i in 0..v.len() {
                    let (a, b) = (v[i], v[(i + 1) % v.len()]);
                    let (a, b) = (pt(a.0, a.1), pt(b.0, b.1));
                    e.push([a.0, a.1, b.0, b.1])
                }
            }
        };
        go(&p);
        if mg > 0.0 {
            go(&stroke(&p, &Stroke { join: 1, ..Stroke::new(mg * 2.0) }, 4.0))
        }
        Contour::Poly(e)
    };
    match &*st.shape {
        ShapeOut::None => None,
        ShapeOut::Box(b) => {
            let r = refb(*b);
            if r.r.w <= 0.0 || r.r.h <= 0.0 { Some(Contour::Poly(vec![])) } else { Some(poly(r.path())) }
        }
        ShapeOut::Shape(s, b) => {
            let r = refb(*b).r;
            Some(poly(crate::paint::shape_path(s, &r, &r)))
        }
        ShapeOut::Image(i) => {
            let r = refb(BoxRef::Content).r;
            let mut i = i.clone();
            while let Img::Dense(k, _) = i {
                i = (*k).clone()
            }
            let (w, h) = (r.w.ceil() as i32, r.h.ceil() as i32);
            if w <= 0 || h <= 0 || w > 8000 || h > 8000 {
                return Some(Contour::Rows(0, vec![]));
            }
            let mut a = vec![0f32; (w * h) as usize];
            match &i {
                Img::Grad(g) => {
                    let g = GradF::new(g, r.w, r.h, st.color);
                    for y in 0..h {
                        for x in 0..w {
                            a[(y * w + x) as usize] = g.at(x as f32 + 0.5, y as f32 + 0.5)[3]
                        }
                    }
                }
                Img::Color(c) => a.fill(c.a),
                Img::Url(u) => match &*l.res?.image(u)? {
                    Image::Bitmap(b) if b.w > 0 && b.h > 0 => {
                        let d = b.full();
                        for y in 0..h {
                            for x in 0..w {
                                let (sx, sy) = (((x as f32 + 0.5) / r.w * b.w as f32) as u32, ((y as f32 + 0.5) / r.h * b.h as f32) as u32);
                                a[(y * w + x) as usize] = d.px()[((sy.min(b.h - 1) * b.w + sx.min(b.w - 1)) * 4 + 3) as usize] as f32 / 255.0
                            }
                        }
                    }
                    Image::Svg(d) => {
                        let g = crate::text::Glyphs::default();
                        let mut o = crate::raster::Layer::new([0, 0, w, h]);
                        let c = crate::raster::Clip { r: o.bounds(), m: None };
                        d.paint(l.f, l.res?, &g, 0, &mut o, &H::ID, &c, &Rect::new(0.0, 0.0, r.w, r.h), &H::ID);
                        for (v, p) in a.iter_mut().zip(o.px.chunks_exact(4)) {
                            *v = p[3] as f32 / 255.0
                        }
                    }
                    _ => return None,
                },
                _ => return None,
            }
            let th_ = (st.shape_thresh.clamp(0.0, 1.0) * 255.0).floor();
            // Lines of the reading direction
            let v = wm.vertical();
            let (n, m) = if v { (w, h) } else { (h, w) };
            let o = pt(r.x, r.y);
            let o2 = pt(r.x + r.w, r.y + r.h);
            let (u0, v0) = (o.0.min(o2.0), o.1.min(o2.1));
            let rows: Vec<Option<(f32, f32)>> = (0..n)
                .map(|j| {
                    let on = |i: i32| {
                        let (x, y) = match wm {
                            Wm::Htb => (i, j),
                            Wm::Vlr => (j, i),
                            Wm::Slr => (j, h - 1 - i),
                            _ => (w - 1 - j, i),
                        };
                        (a[(y * w + x) as usize] * 255.0).round() > th_
                    };
                    let p = (0..m).find(|i| on(*i))?;
                    let q = (0..m).rev().find(|i| on(*i))?;
                    Some((u0 + p as f32, u0 + q as f32 + 1.0))
                })
                .collect();
            let y0 = v0.floor() as i32;
            if mg <= 0.0 {
                return Some(Contour::Rows(y0, rows));
            }
            let e = mg.ceil() as i32;
            let big = (0..n + 2 * e)
                .map(|j| {
                    let mut r: Option<(f32, f32)> = None;
                    for d in -e..=e {
                        let q = j - e + d;
                        if q < 0 || q >= n || d.abs() as f32 > mg {
                            continue;
                        }
                        if let Some(z) = rows[q as usize] {
                            let s = (mg * mg - (d * d) as f32).sqrt();
                            r = Some(r.map(|r| (r.0.min(z.0 - s), r.1.max(z.1 + s))).unwrap_or((z.0 - s, z.1 + s)))
                        }
                    }
                    r
                })
                .collect();
            Some(Contour::Rows(y0 - e, big))
        }
    }
}
