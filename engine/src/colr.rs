//! Colour fonts (COLR tables).
use crate::maths::Maths;
use crate::color::Color;
use crate::fonts::{SFont, Seg};
use crate::geom::*;
use crate::raster::*;
use crate::style::Blend;
use crate::tile::{GK, GradF, to8};
use skrifa::color::*;
use skrifa::{GlyphId, MetadataProvider};
use std::rc::Rc;

struct P<'a> {
    f: &'a SFont,
    m: Vec<H>,
    clips: Vec<Clip>,
    layers: Vec<(Layer, Blend)>,
    fg: Color,
    colors: Vec<[f32; 4]>,
}
struct Sh {
    g: GradF,
    inv: H,
    ext: u8,
    /// two circles: c0, r0, c1, r1
    two: Option<((f32, f32), f32, (f32, f32), f32)>,
    span: (f32, f32),
}
impl Sh {
    fn spread(&self, t: f32) -> f32 {
        match self.ext {
            1 => t.rem_euclid(1.0),
            2 => {
                let u = t.rem_euclid(2.0);
                if u > 1.0 { 2.0 - u } else { u }
            }
            _ => t,
        }
    }
}
impl Shader for Sh {
    fn at(&self, x: f32, y: f32) -> [u8; 4] {
        let (u, v) = self.inv.at(x, y);
        let t = if let Some((a, r0, b, r1)) = self.two {
            let (cdx, cdy, dr) = (b.0 - a.0, b.1 - a.1, r1 - r0);
            let (px, py) = (u - a.0, v - a.1);
            let (qa, qb, qc) = (cdx * cdx + cdy * cdy - dr * dr, px * cdx + py * cdy + r0 * dr, px * px + py * py - r0 * r0);
            let c = if qa.abs() < 1e-9 {
                if qb == 0.0 { return [0; 4] }
                vec![qc / (2.0 * qb)]
            } else {
                let d = qb * qb - qa * qc;
                if d < 0.0 { return [0; 4] }
                let s = d.sqrt();
                let (p, q) = ((qb + s) / qa, (qb - s) / qa);
                vec![p.max(q), p.min(q)]
            };
            match c.into_iter().find(|t| r0 + t * dr >= 0.0) {
                Some(t) => t,
                None => return [0; 4],
            }
        } else {
            match self.g.k {
                GK::Lin(a, b, c) => u * a + v * b + c,
                GK::Con(cx, cy, _) => {
                    let d = (-(v - cy)).atan2_(u - cx).to_degrees().rem_euclid(360.0);
                    let (s, e) = self.span;
                    (d - s) / (e - s)
                }
                _ => 0.0,
            }
        };
        to8(self.g.color(self.spread(t)))
    }
}
impl P<'_> {
    fn color(&self, i: u16, a: f32) -> [f32; 4] {
        let c = if i == 0xffff { self.fg.srgb() } else { self.colors.get(i as usize).copied().unwrap_or([0.0, 0.0, 0.0, 1.0]) };
        let al = c[3] * a;
        [c[0] * al, c[1] * al, c[2] * al, al]
    }
    fn stops(&self, s: &[ColorStop]) -> Vec<(f32, [f32; 4])> {
        s.iter().map(|s| (s.offset, self.color(s.palette_index, s.alpha))).collect()
    }
    fn outline(&self, g: GlyphId) -> Path {
        // Font units, y pointing down
        let u = self.f.face.upem;
        self.f.face.outline(g.to_u32()).iter().map(|s| match *s {
            Seg::M(x, y) => Seg::M(x * u, -y * u),
            Seg::L(x, y) => Seg::L(x * u, -y * u),
            Seg::Q(a, b, x, y) => Seg::Q(a * u, -b * u, x * u, -y * u),
            Seg::C(a, b, c, d, x, y) => Seg::C(a * u, -b * u, c * u, -d * u, x * u, -y * u),
            Seg::K(a, b, w, x, y) => Seg::K(a * u, -b * u, w, x * u, -y * u),
            Seg::Z => Seg::Z,
        }).collect()
    }
}
impl ColorPainter for P<'_> {
    fn push_transform(&mut self, t: Transform) {
        let m = self.m.last().unwrap().mul(&H::new(t.xx, t.yx, t.xy, t.yy, t.dx, t.dy));
        self.m.push(m)
    }
    fn pop_transform(&mut self) {
        self.m.pop();
    }
    fn push_clip_glyph(&mut self, g: GlyphId) {
        let c = self.clips.last().unwrap().path(self.m.last().unwrap(), &self.outline(g), false);
        self.clips.push(c)
    }
    fn push_clip_box(&mut self, b: skrifa::raw::types::BoundingBox<f32>) {
        let c = self.clips.last().unwrap().rect(self.m.last().unwrap(), &Rect::new(b.x_min, b.y_min, b.x_max - b.x_min, b.y_max - b.y_min));
        self.clips.push(c)
    }
    fn pop_clip(&mut self) {
        self.clips.pop();
    }
    fn fill(&mut self, b: Brush<'_>) {
        let c = self.clips.last().unwrap().clone();
        let m = *self.m.last().unwrap();
        let Some(inv) = m.inv() else { return };
        let l = &c.r;
        let r = *l;
        let mk = |k: GK, s: Vec<(f32, [f32; 4])>, e: Extend, two, span| Sh { g: GradF { k, s, rep: false }, inv, ext: match e { Extend::Repeat => 1, Extend::Reflect => 2, _ => 0 }, two, span };
        let sh = match b {
            Brush::Solid { palette_index, alpha } => {
                let p = to8(self.color(palette_index, alpha));
                self.layers.last_mut().unwrap().0.rect(r, &c, &Paint::Solid(p), Blend::Normal);
                return;
            }
            Brush::LinearGradient { p0, p1, color_stops, extend } => {
                let (dx, dy) = (p1.x - p0.x, p1.y - p0.y);
                let d = dx * dx + dy * dy;
                if d == 0.0 {
                    return;
                }
                mk(GK::Lin(dx / d, dy / d, -(p0.x * dx + p0.y * dy) / d), self.stops(color_stops), extend, None, (0.0, 1.0))
            }
            Brush::RadialGradient { c0, r0, c1, r1, color_stops, extend } => mk(GK::Lin(0.0, 0.0, 0.0), self.stops(color_stops), extend, Some(((c0.x, c0.y), r0, (c1.x, c1.y), r1)), (0.0, 1.0)),
            Brush::SweepGradient { c0, start_angle, end_angle, color_stops, extend } => mk(GK::Con(c0.x, c0.y, 0.0), self.stops(color_stops), extend, None, (-start_angle, -end_angle)),
        };
        if sh.g.s.is_empty() {
            return;
        }
        self.layers.last_mut().unwrap().0.rect(r, &c, &Paint::Sh(&sh), Blend::Normal)
    }
    fn push_layer(&mut self, m: CompositeMode) {
        let b = match m {
            CompositeMode::Multiply => Blend::Multiply,
            CompositeMode::Screen => Blend::Screen,
            CompositeMode::Overlay => Blend::Overlay,
            CompositeMode::Darken => Blend::Darken,
            CompositeMode::Lighten => Blend::Lighten,
            CompositeMode::Plus => Blend::PlusLighter,
            _ => Blend::Normal,
        };
        let r = self.layers[0].0.bounds();
        self.layers.push((Layer::new(r), b))
    }
    fn pop_layer(&mut self) {
        let (l, b) = self.layers.pop().unwrap();
        let c = Clip { r: l.bounds(), m: None };
        self.layers.last_mut().unwrap().0.compose(&l, &c, 1.0, b)
    }
}

#[allow(clippy::too_many_arguments)]
pub fn draw(l: &mut Layer, m: &H, f: &Rc<SFont>, id: u32, x: f32, y: f32, c: &Clip, fg: &Color, blend: Blend) -> bool {
    let Some(g) = f.face.fref.color_glyphs().get(GlyphId::new(id)) else { return false };
    let colors = crate::fonts::colors(&f.face.fref, &f.face.palette);
    let k = f.size / f.face.upem;
    let t = m.mul(&H::tr(x, y)).mul(&H::sc(k, -k));
    // Touched area: generous around the em box
    let s = f.size * 2.0;
    let q = [m.at(x - s, y - s), m.at(x + s, y - s), m.at(x + s, y + s), m.at(x - s, y + s)];
    let e = |g: &dyn Fn(f32, f32) -> f32, h: &dyn Fn(&(f32, f32)) -> f32, i: f32| q.iter().map(h).fold(i, g);
    let r = c.cut(l.bounds()).cut([e(&f32::min, &|p| p.0, 1e8).floor() as i32, e(&f32::min, &|p| p.1, 1e8).floor() as i32, e(&f32::max, &|p| p.0, -1e8).ceil() as i32, e(&f32::max, &|p| p.1, -1e8).ceil() as i32]);
    if r.empty() {
        return true;
    }
    let mut p = P { f, m: vec![t], clips: vec![Clip { r: r.r, m: None }], layers: vec![(Layer::new(r.r), Blend::Normal)], fg: Color { a: 1.0, ..*fg }, colors };
    let _ = g.paint(skrifa::instance::LocationRef::new(&f.face.coords), &mut p);
    let a = if fg.a.is_nan() { 0.0 } else { fg.a };
    l.compose(&p.layers[0].0, c, a, blend);
    true
}
