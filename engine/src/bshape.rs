//! border-shape: a border that follows one or two free shapes.
//! One shape: stroke centred on it. Two shapes: the space between them.
use crate::color::Color;
use crate::fonts::Seg;
use crate::geom::{H, Rect};
use crate::layout::{Frag, FK};
use crate::paint::{Painter, shape_eo, shape_path, snap};
use crate::raster::{Clip, Layer, Mask, Path, blur_mask, cover, polys, solid};
use crate::stroke::{Stroke, stroke};
use crate::style::*;
use std::rc::Rc;

/// An edge: a path, offset outwards by `off`.
struct Edge {
    path: Path,
    eo: bool,
    off: f32,
}
pub struct Shaped {
    out: Edge,
    inn: Edge,
    /// Stroke width for a single shape
    pen: Option<f32>,
    color: Color,
}

impl Edge {
    /// Area covered by the path widened by `more`, limited to `b`.
    fn mask(&self, m: &H, more: f32, by: (f32, f32), b: [i32; 4]) -> Mask {
        let d = self.off + more;
        let m = m.mul(&H::tr(by.0, by.1));
        let k = cover(&m, &self.path, self.eo, b);
        if d.abs() < 1e-4 {
            return k;
        }
        let line = pen(&m, &self.path, d.abs() * 2.0);
        let one = |p: &Path| p.iter().filter(|s| matches!(s, Seg::M(..))).count();
        // To enlarge a shape in one piece, the whole inside of the outer edge is filled:
        // a stroke wider than the curves would fold back and leave holes
        let (mut t, mut rest) = (None, &line[..]);
        if d > 0.0 && one(&self.path) == 1 && one(&line) == 2 {
            let n = line.iter().rposition(|s| matches!(s, Seg::M(..))).unwrap();
            t = Some(cover(&m, &line[..n].to_vec(), false, b));
            rest = &line[n..]
        }
        let u = cover(&m, &rest.to_vec(), false, b);
        let t = match t {
            Some(t) if t.a.is_empty() => u,
            Some(t) if !u.a.is_empty() => {
                let (p, q) = (t.bounds(), u.bounds());
                merge(&t, [p[0].min(q[0]), p[1].min(q[1]), p[2].max(q[2]), p[3].max(q[3])], |x, y, v| v.max(u.at(x, y)))
            }
            Some(t) => t,
            None => u,
        };
        if d < 0.0 {
            return merge(&k, k.bounds(), |x, y, v| v.min(255 - t.at(x, y)));
        }
        let (p, q) = (k.bounds(), t.bounds());
        let u = if k.a.is_empty() { q } else if t.a.is_empty() { p } else { [p[0].min(q[0]), p[1].min(q[1]), p[2].max(q[2]), p[3].max(q[3])] };
        merge(&k, u, |x, y, v| v.max(t.at(x, y)))
    }
    fn extent(&self) -> Rect {
        let mut e: Option<Rect> = None;
        for (v, _) in polys(&self.path, 0.1) {
            for p in v {
                let r = Rect::new(p.0, p.1, 0.0, 0.0);
                e = Some(e.map_or(r, |e| {
                    let (x, y) = (e.x.min(r.x), e.y.min(r.y));
                    Rect::new(x, y, e.r().max(r.x) - x, e.b().max(r.y) - y)
                }))
            }
        }
        e.unwrap_or_default()
    }
}
fn pen(m: &H, p: &Path, w: f32) -> Path {
    // Straight sides keep all their points
    let miter = if p.iter().any(|s| matches!(s, Seg::Q(..) | Seg::C(..))) { 4.0 } else { 1000.0 };
    stroke(p, &Stroke { miter, ..Stroke::new(w) }, m.scale_of())
}
/// New mask on `b`, computed point by point from `k`.
fn merge(k: &Mask, b: [i32; 4], f: impl Fn(i32, i32, u32) -> u32) -> Mask {
    let (w, h) = ((b[2] - b[0]).max(0), (b[3] - b[1]).max(0));
    let mut a = Vec::with_capacity((w * h) as usize);
    for y in b[1]..b[1] + h {
        for x in b[0]..b[0] + w {
            a.push(f(x, y, k.at(x, y)) as u8)
        }
    }
    Mask { x: b[0], y: b[1], w, h, a }
}
/// All of `b` except the mask.
pub fn except(k: &Mask, b: [i32; 4]) -> Mask {
    merge(k, b, |_, _, v| 255 - v)
}

impl Painter<'_> {
    /// The free-shape border of a box, if it has one.
    pub fn shaped(&self, f: &Frag, x: f32, y: f32) -> Option<Shaped> {
        let st = &f.st;
        let v = st.border_shape.as_ref()?;
        if matches!(f.k, FK::Inline(..)) || st.display.table_part() && (st.display != Disp::Cell || st.bcollapse == BorderCollapse::Collapse) {
            return None;
        }
        let r = snap(&Rect::new(x, y, f.w, f.h));
        let path = |(s, b): &(Shape, BoxRef)| {
            let q = self.refbox(f, *b, &r).r;
            (shape_path(s, &q, &q), shape_eo(s))
        };
        // The first side that has a style, in writing order
        let s = crate::inline::sides(st.wm);
        let (top, bot) = if st.wm.flipped() || !st.wm.vertical() { (s[0], s[2]) } else { (3, 1) };
        let (a, z) = if st.rtl() { (s[1], s[3]) } else { (s[3], s[1]) };
        let side = [top, a, bot, z].into_iter().find(|i| !matches!(st.border[*i].s, BStyle::None | BStyle::Hidden)).unwrap_or(top);
        let color = self.bc(st, side);
        let (p, eo) = path(&v[0]);
        let e = |path: Path, eo: bool, off: f32| Edge { path, eo, off };
        Some(match v.get(1) {
            Some(i) => {
                let (q, eq) = path(i);
                Shaped { out: e(p, eo, 0.0), inn: e(q, eq, 0.0), pen: None, color }
            }
            None => {
                let w = f.bor[side];
                Shaped { out: e(p.clone(), eo, w / 2.0), inn: e(p, eo, -w / 2.0), pen: Some(w), color }
            }
        })
    }
    pub fn shaped_deco(&self, out: &mut Layer, f: &Rc<Frag>, s: &Shaped, x: f32, y: f32, m: &H, clip: &Clip, bg: bool, open: bool) {
        let st = &f.st;
        let vis = clip.cut(out.bounds());
        if vis.empty() {
            return;
        }
        let b = vis.r;
        let sg = |h: &Shadow| h.blur / 2.0 * m.scale_of();
        let wide = |g: f32| {
            let e = if g > 0.0 { (g * 3.0).ceil() as i32 + 2 } else { 0 };
            [b[0] - e, b[1] - e, b[2] + e, b[3] + e]
        };
        if st.bshadow.iter().any(|h| !h.inset && !h.color.is_clear()) {
            let c = vis.with(Rc::new(except(&s.out.mask(m, 0.0, (0.0, 0.0), b), b)));
            for h in st.bshadow.iter().rev().filter(|h| !h.inset && !h.color.is_clear()) {
                let g = sg(h);
                let mut k = s.out.mask(m, h.spread, (h.x, h.y), wide(g));
                if g > 0.0 {
                    k = blur_mask(&k, g, g)
                }
                out.mask(&k, &c, &solid(&h.color), Blend::Normal)
            }
        }
        let r = Rect::new(x, y, f.w, f.h);
        // The background goes under the inner half of the stroke
        let base = Edge { path: s.inn.path.clone(), eo: s.inn.eo, off: 0.0 };
        if open {
            out.erase(&vis.with(Rc::new(base.mask(m, 0.0, (0.0, 0.0), b))))
        } else if bg {
            let line = |c: BoxRef| matches!(c, BoxRef::BorderArea | BoxRef::BorderText);
            let c = if st.bg.iter().any(|l| line(l.clip)) { vis.clone() } else { vis.with(Rc::new(base.mask(m, 0.0, (0.0, 0.0), b))) };
            self.masks_of(f, x, y, m, b, st, |l, k| self.shaped_line(l, s, m, k, &solid(&Color::BLACK)));
            let mut own = (**st).clone();
            own.border_shape = None;
            own.radius = crate::props::no_radii();
            let l = Rc::make_mut(&mut own.bg);
            l.iter_mut().filter(|l| !line(l.clip)).for_each(|l| l.clip = BoxRef::Border);
            self.background(out, m, &c, &Rc::new(own), &r, f.bor, f.pad, None, false)
        }
        if st.bshadow.iter().any(|h| h.inset) {
            let c = vis.with(Rc::new(s.inn.mask(m, 0.0, (0.0, 0.0), b)));
            for h in st.bshadow.iter().rev().filter(|h| h.inset) {
                let (g, w) = (sg(h), wide(sg(h)));
                let mut k = except(&s.inn.mask(m, -h.spread, (h.x, h.y), w), w);
                if g > 0.0 {
                    k = blur_mask(&k, g, g)
                }
                out.mask(&k, &c, &solid(&h.color), Blend::Normal)
            }
        }
        self.shaped_line(out, s, m, &vis, &solid(&s.color))
    }
    fn shaped_line(&self, out: &mut Layer, s: &Shaped, m: &H, vis: &Clip, p: &crate::raster::Paint) {
        match s.pen {
            Some(w) => out.fill(m, &pen(m, &s.out.path, w), false, vis, p, Blend::Normal),
            None => {
                let b = vis.r;
                let (o, i) = (s.out.mask(m, 0.0, (0.0, 0.0), b), s.inn.mask(m, 0.0, (0.0, 0.0), b));
                let k = merge(&o, o.bounds(), |x, y, v| (v * (255 - i.at(x, y)) + 127) / 255);
                out.mask(&k, vis, p, Blend::Normal)
            }
        }
    }
    /// Outer edge that follows the shape; false if the style is drawn as a rectangle.
    pub fn shaped_outline(&self, out: &mut Layer, f: &Frag, x: f32, y: f32, m: &H, clip: &Clip) -> bool {
        let st = &f.st;
        if !st.outline_auto && !matches!(st.outline.s, BStyle::Solid | BStyle::Double) {
            return false;
        }
        let Some(s) = self.shaped(f, x, y) else { return false };
        let c = clip.cut(out.bounds());
        if c.empty() {
            return true;
        }
        let (w, o) = if st.outline_auto { (2.0, st.outline_off - if s.pen.is_some_and(|w| w > 0.0) { 2.0 } else { 1.0 }) } else { (st.outline.width(), st.outline_off) };
        let col = solid(&st.outline.c.unwrap_or(st.color));
        let halo = solid(&crate::paint::HALO);
        let mut ring = |a: f32, z: f32, col: &crate::raster::Paint| {
            let (i, o) = (s.out.mask(m, a, (0.0, 0.0), c.r), s.out.mask(m, z, (0.0, 0.0), c.r));
            let k = merge(&o, o.bounds(), |x, y, v| v.min(255 - i.at(x, y)));
            out.mask(&k, &c, col, Blend::Normal)
        };
        if st.outline_auto {
            ring(o + 1.0, o + 3.0, &halo)
        }
        if !st.outline_auto && st.outline.s == BStyle::Double && w >= 3.0 {
            let t = (w / 3.0).ceil();
            ring(o, o + t, &col);
            ring(o + w - t, o + w, &col)
        } else {
            ring(o, o + w, &col)
        }
        true
    }
    /// Clips the content by the inner edge.
    pub fn shaped_clip(&self, s: &Shaped, m: &H, c: &Clip) -> Clip {
        if c.empty() || self.probe.is_some() {
            let e = s.inn.extent().grow(1.0).map(m);
            return c.cut([e.x.floor() as i32, e.y.floor() as i32, e.r().ceil() as i32, e.b().ceil() as i32]);
        }
        c.with(Rc::new(s.inn.mask(m, 0.0, (0.0, 0.0), c.r)))
    }
    pub fn shaped_outer(&self, s: &Shaped, m: &H, c: &Clip) -> Clip {
        if c.empty() {
            return c.clone();
        }
        c.with(Rc::new(s.out.mask(m, 0.0, (0.0, 0.0), c.r)))
    }
}
impl Shaped {
    /// Extent of the drawing outside the outline, points included.
    pub fn extent(&self, st: &Style) -> Rect {
        let e = self.out.extent();
        // A point sticks out more as the angle gets sharper
        let sharp = self.out.path.iter().any(|s| matches!(s, Seg::L(..)));
        let g = |v: f32| e.grow(if sharp { v.max(0.0) * 6.0 } else { v });
        let i = self.inn.extent();
        st.bshadow.iter().filter(|h| !h.inset && !h.color.is_clear()).fold(g(self.out.off).union(&i), |a, h| a.union(&g(self.out.off + h.spread).grow(h.blur * 1.5).off(h.x, h.y)))
    }
}
