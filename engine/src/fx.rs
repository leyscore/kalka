//! Filters: CSS functions and SVG primitives (fe*).
use crate::maths::Maths;
use crate::color::Color;
use crate::dom::NodeId;
use crate::geom::*;
use crate::raster::{Clip, Layer, blur_f, blur_layer, mixpx, pm};
use crate::res::{Image, join};
use crate::style::*;
use crate::svg::{Env, S, bounds, map, nums, par};
use crate::tile::is_cur;
use crate::hash::HashMap;
use std::rc::Rc;

type Px = [f32; 4];
#[derive(Clone)]
struct Buf {
    px: Rc<Vec<Px>>,
    lin: bool,
    taint: bool,
    /// Area of the primitive, in pixels
    r: Rect,
}
fn s2l(v: f32) -> f32 {
    if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf_(2.4) }
}
fn l2s(v: f32) -> f32 {
    if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf_(1.0 / 2.4) - 0.055 }
}
fn conv(px: &[Px], to_lin: bool) -> Vec<Px> {
    let mut last = ([-1f32; 4], [0f32; 4]);
    px.iter()
        .map(|p| {
            if p[3] <= 0.0 {
                return [0.0; 4];
            }
            if *p == last.0 {
                return last.1;
            }
            let f = |v: f32| {
                let v = (v / p[3]).clamp(0.0, 1.0);
                (if to_lin { s2l(v) } else { l2s(v) }) * p[3]
            };
            let o = [f(p[0]), f(p[1]), f(p[2]), p[3]];
            last = (*p, o);
            o
        })
        .collect()
}
impl Buf {
    fn to(&self, lin: bool) -> Buf {
        if self.lin == lin { self.clone() } else { Buf { px: Rc::new(conv(&self.px, lin)), lin, r: self.r, taint: self.taint } }
    }
}
fn load(l: &Layer) -> Vec<Px> {
    l.px.chunks_exact(4).map(|p| [p[0] as f32 / 255.0, p[1] as f32 / 255.0, p[2] as f32 / 255.0, p[3] as f32 / 255.0]).collect()
}
fn store(l: &mut Layer, px: &[Px]) {
    for (d, s) in l.px.chunks_exact_mut(4).zip(px) {
        for i in 0..4 {
            d[i] = (s[i].clamp(0.0, 1.0) * 255.0 + 0.5) as u8
        }
    }
}
pub fn to_linear(l: &mut Layer) {
    let p = conv(&load(l), true);
    store(l, &p)
}
fn matrix(px: &[Px], m: &[f32]) -> Vec<Px> {
    px.iter()
        .map(|p| {
            let a = p[3];
            let c = if a > 0.0 { [p[0] / a, p[1] / a, p[2] / a, a] } else { [0.0; 4] };
            let f = |i: usize| (m[i] * c[0] + m[i + 1] * c[1] + m[i + 2] * c[2] + m[i + 3] * c[3] + m[i + 4]).clamp(0.0, 1.0);
            let n = f(15);
            [f(0) * n, f(5) * n, f(10) * n, n]
        })
        .collect()
}
fn sat_m(k: f32) -> [f32; 20] {
    [0.213 + 0.787 * k, 0.715 - 0.715 * k, 0.072 - 0.072 * k, 0.0, 0.0, 0.213 - 0.213 * k, 0.715 + 0.285 * k, 0.072 - 0.072 * k, 0.0, 0.0, 0.213 - 0.213 * k, 0.715 - 0.715 * k, 0.072 + 0.928 * k, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0]
}
fn hue_m(a: f32) -> [f32; 20] {
    let (n, c) = (a.to_radians().sin_(), a.to_radians().cos_());
    [
        0.213 + c * 0.787 - n * 0.213, 0.715 - c * 0.715 - n * 0.715, 0.072 - c * 0.072 + n * 0.928, 0.0, 0.0,
        0.213 - c * 0.213 + n * 0.143, 0.715 + c * 0.285 + n * 0.140, 0.072 - c * 0.072 - n * 0.283, 0.0, 0.0,
        0.213 - c * 0.213 - n * 0.787, 0.715 - c * 0.715 + n * 0.715, 0.072 + c * 0.928 + n * 0.072, 0.0, 0.0,
        0.0, 0.0, 0.0, 1.0, 0.0,
    ]
}
/// CSS filter functions (except url()).
pub fn simple(mut l: Layer, f: &Filter, h: &H) -> Layer {
    let s = h.scale_of();
    let mat = |l: &mut Layer, m: [[f32; 5]; 3]| {
        for p in l.px.chunks_exact_mut(4) {
            if p[3] == 0 {
                continue;
            }
            let a = p[3] as f32;
            let c = [p[0] as f32 / a, p[1] as f32 / a, p[2] as f32 / a];
            for i in 0..3 {
                let v = m[i][0] * c[0] + m[i][1] * c[1] + m[i][2] * c[2] + m[i][4];
                p[i] = (v.clamp(0.0, 1.0) * a + 0.5) as u8
            }
        }
    };
    let rows = |m: [f32; 20]| [0, 1, 2].map(|i| [m[i * 5], m[i * 5 + 1], m[i * 5 + 2], m[i * 5 + 3], m[i * 5 + 4]]);
    let dg = |k: f32, b: f32| [[k, 0.0, 0.0, 0.0, b], [0.0, k, 0.0, 0.0, b], [0.0, 0.0, k, 0.0, b]];
    match f {
        Filter::Blur(v) => {
            let v = v * s;
            return if v <= 0.0 { l } else { blur_layer(&l, v, v) };
        }
        Filter::Brightness(k) => mat(&mut l, dg(*k, 0.0)),
        Filter::Contrast(k) => mat(&mut l, dg(*k, 0.5 - 0.5 * k)),
        Filter::Invert(k) => {
            let k = k.min(1.0);
            mat(&mut l, dg(1.0 - 2.0 * k, k))
        }
        Filter::Grayscale(k) => {
            let i = 1.0 - k.min(1.0);
            mat(&mut l, [[0.2126 + 0.7874 * i, 0.7152 - 0.7152 * i, 0.0722 - 0.0722 * i, 0.0, 0.0], [0.2126 - 0.2126 * i, 0.7152 + 0.2848 * i, 0.0722 - 0.0722 * i, 0.0, 0.0], [0.2126 - 0.2126 * i, 0.7152 - 0.7152 * i, 0.0722 + 0.9278 * i, 0.0, 0.0]])
        }
        Filter::Sepia(k) => {
            let i = 1.0 - k.min(1.0);
            mat(&mut l, [[0.393 + 0.607 * i, 0.769 - 0.769 * i, 0.189 - 0.189 * i, 0.0, 0.0], [0.349 - 0.349 * i, 0.686 + 0.314 * i, 0.168 - 0.168 * i, 0.0, 0.0], [0.272 - 0.272 * i, 0.534 - 0.534 * i, 0.131 + 0.869 * i, 0.0, 0.0]])
        }
        Filter::Saturate(k) => mat(&mut l, rows(sat_m(*k))),
        Filter::Hue(a) => mat(&mut l, rows(hue_m(*a))),
        Filter::Opacity(k) => {
            let k = (k.clamp(0.0, 1.0) * 255.0).round() as u32;
            l.px.iter_mut().for_each(|v| *v = ((*v as u32 * k + 127) / 255) as u8)
        }
        Filter::Drop(d) => {
            let (dx, dy) = (h.0[0] * d.x + h.0[1] * d.y, h.0[3] * d.x + h.0[4] * d.y);
            let c = pm(&d.color);
            let mut o = Layer { x: l.x, y: l.y, w: l.w, h: l.h, px: l.px.clone() };
            for p in o.px.chunks_exact_mut(4) {
                let a = p[3] as u32;
                for i in 0..4 {
                    p[i] = ((c[i] as u32 * a + 127) / 255) as u8
                }
            }
            let sg = d.blur * s;
            let mut o = if sg > 0.0 { blur_layer(&o, sg, sg) } else { o };
            o.x += dx.round() as i32;
            o.y += dy.round() as i32;
            let mut n = Layer::new(l.bounds());
            let cl = Clip { r: n.bounds(), m: None };
            n.compose(&o, &cl, 1.0, Blend::Normal);
            n.compose(&l, &cl, 1.0, Blend::Normal);
            return n;
        }
        Filter::Url(_) => {}
    }
    l
}

/// Applies a filter element to a layer.
#[allow(clippy::too_many_arguments)]
pub fn run(s: &S, n: NodeId, src: Layer, taint: bool, raw: bool, m: &H, bb: &Option<Rect>, e: &Env) -> Layer {
    let dom = s.c.dom;
    let empty = |l: &Layer| Layer::new(l.bounds());
    let Some(fst) = s.c.styles[n].clone() else { return src };
    let Some(reg) = s.filter_region(n, &fst, bb, e) else { return empty(&src) };
    if reg.w <= 0.0 || reg.h <= 0.0 {
        return empty(&src);
    }
    let v = &m.0;
    let (sx, sy) = ((v[0] * v[0] + v[3] * v[3]).sqrt(), (v[1] * v[1] + v[4] * v[4]).sqrt());
    let bu = dom.attr(n, "primitiveUnits") == Some("objectBoundingBox");
    let b = bb.unwrap_or_default();
    let (ux, uy) = if bu { (sx * b.w, sy * b.h) } else { (sx, sy) };
    let dev = |r: &Rect| bounds(&map(&crate::raster::rect_path(r), m)).unwrap_or_default();
    let full = dev(&reg);
    // Working layer: the area of the filter
    let sb = src.bounds();
    let wb = [(full.x.floor() as i32).max(sb[0]), (full.y.floor() as i32).max(sb[1]), (full.r().ceil() as i32).min(sb[2]), (full.b().ceil() as i32).min(sb[3])];
    if wb[0] >= wb[2] || wb[1] >= wb[3] {
        return empty(&src);
    }
    let mut work = Layer::new(wb);
    work.compose(&src, &Clip { r: wb, m: None }, 1.0, Blend::Normal);
    let (w, h) = (work.w as usize, work.h as usize);
    let clear = || Buf { px: Rc::new(vec![[0.0; 4]; w * h]), lin: false, r: full, taint: false };
    let cut = |px: &mut Vec<Px>, r: &Rect| {
        for y in 0..h {
            let cy = (y as i32 + wb[1]) as f32 + 0.5;
            for x in 0..w {
                let cx = (x as i32 + wb[0]) as f32 + 0.5;
                if cx < r.x || cx >= r.r() || cy < r.y || cy >= r.b() {
                    px[y * w + x] = [0.0; 4]
                }
            }
        }
    };
    let mut g = load(&work);
    cut(&mut g, &full);
    let graphic = Buf { px: Rc::new(g), lin: false, r: full, taint };
    let mut named: HashMap<String, Buf> = HashMap::default();
    let mut last: Option<Buf> = None;
    let mut any = false;
    for p in s.kids(n) {
        let nm = dom.name(p).to_string();
        if !nm.starts_with("fe") || matches!(nm.as_str(), "feFuncR" | "feFuncG" | "feFuncB" | "feFuncA" | "feMergeNode") {
            continue;
        }
        any = true;
        let Some(ps) = s.c.styles[p].clone() else { continue };
        let lin = ps.cif_linear && !raw;
        let at = |k: &str| dom.attr(p, k);
        let num = |k: &str, d: f32| at(k).and_then(|v| nums(v).first().copied()).unwrap_or(d);
        let two = |k: &str, d: f32| {
            let v = nums(at(k).unwrap_or(""));
            let a = v.first().copied().unwrap_or(d);
            (a, v.get(1).copied().unwrap_or(a))
        };
        let mut std_in = false;
        let tin = std::cell::Cell::new(false);
        let mut ins: Vec<Rect> = vec![];
        let mut input = |v: Option<&str>| -> Buf {
            let r = match v.map(str::trim) {
                Some("SourceGraphic") => {
                    std_in = true;
                    graphic.clone()
                }
                Some("SourceAlpha") => {
                    std_in = true;
                    Buf { px: Rc::new(graphic.px.iter().map(|p| [0.0, 0.0, 0.0, p[3]]).collect()), lin, r: full, taint }
                }
                Some("BackgroundImage" | "BackgroundAlpha") => {
                    std_in = true;
                    clear()
                }
                Some(k) if named.contains_key(k) => named[k].clone(),
                _ => match &last {
                    Some(l) => l.clone(),
                    None => {
                        std_in = true;
                        graphic.clone()
                    }
                },
            };
            ins.push(r.r);
            tin.set(tin.get() | r.taint);
            r.to(lin)
        };
        let fnum = |v: f32| v.round() as i32;
        let flood = |c: &Color, op: f32| {
            let mut c = if is_cur(c) { ps.color } else { *c };
            c.a *= op;
            let c = c.srgb();
            let f = |v: f32| (if lin { s2l(v.clamp(0.0, 1.0)) } else { v }) * c[3];
            [f(c[0]), f(c[1]), f(c[2]), c[3]]
        };
        let shift = |px: &[Px], dx: i32, dy: i32| {
            let mut o = vec![[0.0; 4]; w * h];
            for y in 0..h as i32 {
                for x in 0..w as i32 {
                    let (a, b) = (x - dx, y - dy);
                    if a >= 0 && b >= 0 && a < w as i32 && b < h as i32 {
                        o[y as usize * w + x as usize] = px[b as usize * w + a as usize]
                    }
                }
            }
            o
        };
        let mut tile = None;
        if ps.taint && matches!(nm.as_str(), "feFlood" | "feDropShadow" | "feDiffuseLighting" | "feSpecularLighting") {
            tin.set(true)
        }
        let mut out: Vec<Px> = match nm.as_str() {
            "feFlood" => vec![flood(&ps.flood, ps.flood_op); w * h],
            "feGaussianBlur" => {
                let i = input(at("in"));
                let (a, b) = two("stdDeviation", 0.0);
                let mut px = (*i.px).clone();
                blur_f(&mut px, w, h, a.max(0.0) * ux, b.max(0.0) * uy);
                px
            }
            "feOffset" => {
                let i = input(at("in"));
                let (dx, dy) = (num("dx", 0.0) * if bu { b.w } else { 1.0 }, num("dy", 0.0) * if bu { b.h } else { 1.0 });
                shift(&i.px, fnum(v[0] * dx + v[1] * dy), fnum(v[3] * dx + v[4] * dy))
            }
            "feDropShadow" => {
                let i = input(at("in"));
                let (a, b2) = two("stdDeviation", 2.0);
                let c = flood(&ps.flood, ps.flood_op);
                let mut px: Vec<Px> = i.px.iter().map(|p| c.map(|v| v * p[3])).collect();
                {
                    blur_f(&mut px, w, h, a.max(0.0) * ux, b2.max(0.0) * uy)
                }
                let (dx, dy) = (num("dx", 2.0) * if bu { b.w } else { 1.0 }, num("dy", 2.0) * if bu { b.h } else { 1.0 });
                let sh = shift(&px, fnum(v[0] * dx + v[1] * dy), fnum(v[3] * dx + v[4] * dy));
                sh.iter().zip(i.px.iter()).map(|(d, s)| over(d, s)).collect()
            }
            "feMerge" => {
                let mut o = vec![[0.0; 4]; w * h];
                for k in s.kids(p) {
                    if dom.name(k) == "feMergeNode" {
                        let i = input(dom.attr(k, "in"));
                        o.iter_mut().zip(i.px.iter()).for_each(|(d, s)| *d = over(d, s))
                    }
                }
                o
            }
            "feBlend" => {
                let (a, b) = (input(at("in")), input(at("in2")));
                let md = at("mode").and_then(Blend::of).unwrap_or(Blend::Normal);
                a.px.iter()
                    .zip(b.px.iter())
                    .map(|(s, d)| {
                        if md == Blend::Normal {
                            return over(d, s);
                        }
                        let q = |p: &Px| p.map(|v| (v * 255.0 + 0.5) as u8);
                        let mut o = q(d);
                        mixpx(&mut o, q(s), 255, md);
                        o.map(|v| v as f32 / 255.0)
                    })
                    .collect()
            }
            "feComposite" => {
                let (a, b) = (input(at("in")), input(at("in2")));
                let k = [num("k1", 0.0), num("k2", 0.0), num("k3", 0.0), num("k4", 0.0)];
                let op = at("operator").unwrap_or("over");
                a.px.iter()
                    .zip(b.px.iter())
                    .map(|(s, d)| {
                        let (sa, da) = (s[3], d[3]);
                        let f = |x: f32, y: f32| [0, 1, 2, 3].map(|i| s[i] * x + d[i] * y);
                        match op {
                            "in" => f(da, 0.0),
                            "out" => f(1.0 - da, 0.0),
                            "atop" => f(da, 1.0 - sa),
                            "xor" => f(1.0 - da, 1.0 - sa),
                            "lighter" => f(1.0, 1.0).map(|v| v.min(1.0)),
                            "arithmetic" => {
                                let o = [0, 1, 2, 3].map(|i| (k[0] * s[i] * d[i] + k[1] * s[i] + k[2] * d[i] + k[3]).clamp(0.0, 1.0));
                                [o[0].min(o[3]), o[1].min(o[3]), o[2].min(o[3]), o[3]]
                            }
                            _ => f(1.0, 1.0 - sa),
                        }
                    })
                    .collect()
            }
            "feColorMatrix" => {
                let i = input(at("in"));
                let v = nums(at("values").unwrap_or(""));
                match at("type").unwrap_or("matrix") {
                    "saturate" => matrix(&i.px, &sat_m(v.first().copied().unwrap_or(1.0))),
                    "hueRotate" => matrix(&i.px, &hue_m(v.first().copied().unwrap_or(0.0))),
                    "luminanceToAlpha" => i
                        .px
                        .iter()
                        .map(|p| {
                            let a = p[3].max(1e-6);
                            [0.0, 0.0, 0.0, (0.2125 * p[0] + 0.7154 * p[1] + 0.0721 * p[2]) / a]
                        })
                        .collect(),
                    _ if v.len() == 20 => matrix(&i.px, &v),
                    _ => (*i.px).clone(),
                }
            }
            "feComponentTransfer" => {
                let i = input(at("in"));
                let mut lut: Vec<Vec<f32>> = (0..4).map(|_| (0..256).map(|v| v as f32 / 255.0).collect()).collect();
                for k in s.kids(p) {
                    let c = match dom.name(k) {
                        "feFuncR" => 0,
                        "feFuncG" => 1,
                        "feFuncB" => 2,
                        "feFuncA" => 3,
                        _ => continue,
                    };
                    let a = |n: &str, d: f32| dom.attr(k, n).and_then(|v| nums(v).first().copied()).unwrap_or(d);
                    let t = nums(dom.attr(k, "tableValues").unwrap_or(""));
                    let ty = dom.attr(k, "type").unwrap_or("identity");
                    for (j, o) in lut[c].iter_mut().enumerate() {
                        let x = j as f32 / 255.0;
                        *o = match ty {
                            "table" if !t.is_empty() => {
                                let n = t.len() - 1;
                                let q = ((x * n as f32) as usize).min(n);
                                let (a, b) = (t[q], t[(q + 1).min(n)]);
                                a + (x * n as f32 - q as f32) * (b - a)
                            }
                            "discrete" if !t.is_empty() => t[((x * t.len() as f32) as usize).min(t.len() - 1)],
                            "linear" => a("slope", 1.0) * x + a("intercept", 0.0),
                            "gamma" => a("amplitude", 1.0) * x.powf_(a("exponent", 1.0)) + a("offset", 0.0),
                            _ => x,
                        }
                        .clamp(0.0, 1.0)
                    }
                }
                i.px.iter()
                    .map(|p| {
                        let a = p[3];
                        let q = |v: f32| ((v.clamp(0.0, 1.0) * 255.0 + 0.5) as usize).min(255);
                        let c = if a > 0.0 { [p[0] / a, p[1] / a, p[2] / a] } else { [0.0; 3] };
                        let n = lut[3][q(a)];
                        [lut[0][q(c[0])] * n, lut[1][q(c[1])] * n, lut[2][q(c[2])] * n, n]
                    })
                    .collect()
            }
            "feMorphology" => {
                let i = input(at("in"));
                let (a, c) = two("radius", 0.0);
                let (rx, ry) = ((a * ux).round() as i32, (c * uy).round() as i32);
                if a < 0.0 || c < 0.0 || (rx <= 0 && ry <= 0) {
                    (*i.px).clone()
                } else {
                    let dil = at("operator") == Some("dilate");
                    morph(&i.px, w, h, rx.max(0) as usize, ry.max(0) as usize, dil)
                }
            }
            "feConvolveMatrix" => {
                let i = input(at("in"));
                let (ox, oy) = two("order", 3.0);
                let (ox, oy) = (ox as i32, oy as i32);
                let k = nums(at("kernelMatrix").unwrap_or(""));
                if ox < 1 || oy < 1 || k.len() != (ox * oy) as usize {
                    vec![[0.0; 4]; w * h]
                } else {
                    let sum: f32 = k.iter().sum();
                    let div = match num("divisor", 0.0) {
                        0.0 => if sum == 0.0 { 1.0 } else { sum },
                        d => d,
                    };
                    let (tx, ty) = (num("targetX", (ox / 2) as f32) as i32, num("targetY", (oy / 2) as f32) as i32);
                    let bias = num("bias", 0.0);
                    let keep = at("preserveAlpha") == Some("true");
                    let em = at("edgeMode").unwrap_or("duplicate");
                    // The kernel is worth one CSS pixel: the source is read at that spacing
                    let (kx, ky) = (sx.round().max(1.0) as i32, sy.round().max(1.0) as i32);
                    let un: Vec<Px> = if keep { i.px.iter().map(|p| if p[3] > 0.0 { [p[0] / p[3], p[1] / p[3], p[2] / p[3], p[3]] } else { [0.0; 4] }).collect() } else { (*i.px).clone() };
                    // The extended edges are those of this primitive's area
                    let q = sub(s, p, &ps, &reg, bu, &b, e).filter(|_| ["x", "y", "width", "height"].iter().any(|k| at(k).is_some())).map_or(i.r, |z| dev(&z).inter(&full));
                    let (r0, r1) = ((q.x.round() as i32 - wb[0]).max(0), (q.r().round() as i32 - wb[0]).min(w as i32));
                    let (c0, c1) = ((q.y.round() as i32 - wb[1]).max(0), (q.b().round() as i32 - wb[1]).min(h as i32));
                    let get = |x: i32, y: i32| -> Px {
                        if x >= r0 && y >= c0 && x < r1 && y < c1 {
                            return un[y as usize * w + x as usize];
                        }
                        if r1 <= r0 || c1 <= c0 {
                            return [0.0; 4];
                        }
                        match em {
                            "none" => [0.0; 4],
                            "wrap" => un[(c0 + (y - c0).rem_euclid(c1 - c0)) as usize * w + (r0 + (x - r0).rem_euclid(r1 - r0)) as usize],
                            _ => un[y.clamp(c0, c1 - 1) as usize * w + x.clamp(r0, r1 - 1) as usize],
                        }
                    };
                    let mut o = vec![[0.0; 4]; w * h];
                    for y in 0..h as i32 {
                        for x in 0..w as i32 {
                            let mut a = [0f32; 4];
                            for j in 0..oy {
                                for q in 0..ox {
                                    let c = k[((oy - 1 - j) * ox + ox - 1 - q) as usize];
                                    if c != 0.0 {
                                        let p = get(x + (q - tx) * kx, y + (j - ty) * ky);
                                        for z in 0..4 {
                                            a[z] += p[z] * c
                                        }
                                    }
                                }
                            }
                            let al = if keep { un[y as usize * w + x as usize][3] } else { (a[3] / div + bias).clamp(0.0, 1.0) };
                            let f = |v: f32| {
                                let v = v / div + bias;
                                if keep { v.clamp(0.0, 1.0) * al } else { v.clamp(0.0, al) }
                            };
                            o[y as usize * w + x as usize] = [f(a[0]), f(a[1]), f(a[2]), al]
                        }
                    }
                    o
                }
            }
            "feDisplacementMap" => {
                let (a, b2) = (input(at("in")), input(at("in2")));
                let k = if b2.taint { 0.0 } else { num("scale", 0.0) };
                // Forbidden displacement: the source goes through as is
                let still = b2.taint;
                let ch = |n: &str| match at(n) {
                    Some("R") => 0,
                    Some("G") => 1,
                    Some("B") => 2,
                    _ => 3,
                };
                let (cx, cy) = (ch("xChannelSelector"), ch("yChannelSelector"));
                let mut o = vec![[0.0; 4]; w * h];
                for y in 0..h {
                    for x in 0..w {
                        let p = b2.px[y * w + x];
                        let g = |c: usize| if c == 3 { p[3] } else if p[3] > 0.0 { p[c] / p[3] } else { 0.0 };
                        if still {
                            o[y * w + x] = a.px[y * w + x];
                            continue;
                        }
                        let (dx, dy) = ((g(cx) - 0.5) * k * ux, (g(cy) - 0.5) * k * uy);
                        let (u, v) = ((x as f32 + dx + 0.5).floor(), (y as f32 + dy + 0.5).floor());
                        if u >= 0.0 && v >= 0.0 && u < w as f32 && v < h as f32 {
                            o[y * w + x] = a.px[v as usize * w + u as usize]
                        }
                    }
                }
                o
            }
            "feTile" => {
                let i = input(at("in"));
                tile = Some(i.r);
                let r = [(i.r.x.round() as i32 - wb[0]), (i.r.y.round() as i32 - wb[1]), i.r.w.round() as i32, i.r.h.round() as i32];
                let mut o = vec![[0.0; 4]; w * h];
                if r[2] > 0 && r[3] > 0 {
                    for y in 0..h as i32 {
                        for x in 0..w as i32 {
                            let (a, b) = (r[0] + (x - r[0]).rem_euclid(r[2]), r[1] + (y - r[1]).rem_euclid(r[3]));
                            if a >= 0 && b >= 0 && a < w as i32 && b < h as i32 {
                                o[y as usize * w + x as usize] = i.px[b as usize * w + a as usize]
                            }
                        }
                    }
                }
                o
            }
            "feTurbulence" => {
                let (fx, fy) = two("baseFrequency", 0.0);
                let oct = num("numOctaves", 1.0) as i32;
                let seed = num("seed", 0.0);
                let frac = at("type") == Some("fractalNoise");
                let stitch = at("stitchTiles") == Some("stitch");
                match m.inv() {
                    Some(inv) if oct > 0 && fx >= 0.0 && fy >= 0.0 => {
                        let t = Noise::new(seed);
                        let z = sub(s, p, &ps, &reg, bu, &b, e).unwrap_or(reg);
                        let mut o = Vec::with_capacity(w * h);
                        for y in 0..h as i32 {
                            for x in 0..w as i32 {
                                let q = inv.at((x + wb[0]) as f32 + 0.5, (y + wb[1]) as f32 + 0.5);
                                let c = [0, 1, 2, 3].map(|c| t.turb(c, q, fx, fy, oct.min(10), frac, stitch, &z).clamp(0.0, 1.0));
                                o.push([c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]])
                            }
                        }
                        o
                    }
                    _ if frac => vec![[0.25, 0.25, 0.25, 0.5]; w * h],
                    _ => vec![[0.0; 4]; w * h],
                }
            }
            "feImage" => {
                let mut l = Layer::new(wb);
                let c = Clip { r: wb, m: None };
                let z = sub(s, p, &ps, &reg, bu, &b, e).unwrap_or(reg);
                if let Some(u) = at("href").or(at("xlink:href")) {
                    let el = s.at(u, |k, q| {
                        if s.depth.get() < 20 {
                            if let Some(st) = k.c.styles[q].clone() {
                                k.depth.set(k.depth.get() + 6);
                                let mm = if bu { m.mul(&H::new(b.w, 0.0, 0.0, b.h, b.x, b.y)) } else { m.mul(&H::tr(z.x, z.y)) };
                                k.node(&mut l, q, &st, &mm, &c, e);
                                k.depth.set(k.depth.get() - 6)
                            }
                        }
                    });
                    if el.is_none() {
                        if let Some(i) = s.res.image(&join(&s.c.url, u)) {
                            s.draw_image(&i, at("preserveAspectRatio"), &z, m, &mut l, &c, &ps)
                        }
                    }
                }
                let px = load(&l);
                if lin { conv(&px, true) } else { px }
            }
            "feDiffuseLighting" | "feSpecularLighting" => {
                let i = input(at("in"));
                let spec = nm == "feSpecularLighting";
                light(s, p, &ps, &i, w, h, wb, m, (sx, sy), if bu { Some(b) } else { None }, spec, &num, flood(&ps.lighting, 1.0))
            }
            _ => continue,
        };
        // Area of the primitive
        let mut r = sub(s, p, &ps, &reg, bu, &b, e);
        let dflt = if std_in || ins.is_empty() || tile.is_some() { full } else { ins.iter().skip(1).fold(ins[0], |a, r| a.union(r)) };
        let explicit = ["x", "y", "width", "height"].map(|k| at(k).is_some());
        let z = match r.take() {
            Some(q) if explicit.iter().any(|x| *x) => {
                let q = dev(&q);
                Rect::new(
                    if explicit[0] { q.x } else { dflt.x },
                    if explicit[1] { q.y } else { dflt.y },
                    if explicit[2] { q.w } else if explicit[0] { q.w } else { dflt.w },
                    if explicit[3] { q.h } else if explicit[1] { q.h } else { dflt.h },
                )
            }
            _ => dflt,
        };
        let z = z.inter(&full);
        cut(&mut out, &z);
        // Chromium keeps eight bits per component between steps
        out.iter_mut().for_each(|p| *p = p.map(|v| (v.clamp(0.0, 1.0) * 255.0 + 0.5).floor() / 255.0));
        let o = Buf { px: Rc::new(out), lin, r: z, taint: tin.get() };
        if let Some(k) = at("result") {
            named.insert(k.trim().to_string(), o.clone());
        }
        last = Some(o)
    }
    if !any {
        return empty(&src);
    }
    let mut o = empty(&src);
    if let Some(l) = last {
        let l = l.to(false);
        store(&mut work, &l.px);
        o.compose(&work, &Clip { r: wb, m: None }, 1.0, Blend::Normal)
    }
    o
}
/// Area requested by x, y, width, height.
fn sub(s: &S, p: NodeId, st: &Style, reg: &Rect, bu: bool, b: &Rect, e: &Env) -> Option<Rect> {
    let g = |k: &str, l: f32| s.alen(p, k, st, if bu { 1.0 } else { l });
    let (x, y, w, h) = (g("x", e.vp.0), g("y", e.vp.1), g("width", e.vp.0), g("height", e.vp.1));
    Some(if bu {
        Rect::new(x.map(|v| b.x + v * b.w).unwrap_or(reg.x), y.map(|v| b.y + v * b.h).unwrap_or(reg.y), w.map(|v| v * b.w).unwrap_or(reg.w), h.map(|v| v * b.h).unwrap_or(reg.h))
    } else {
        Rect::new(x.unwrap_or(reg.x), y.unwrap_or(reg.y), w.unwrap_or(reg.w), h.unwrap_or(reg.h))
    })
}
fn over(d: &Px, s: &Px) -> Px {
    let k = 1.0 - s[3];
    [s[0] + d[0] * k, s[1] + d[1] * k, s[2] + d[2] * k, s[3] + d[3] * k]
}
fn morph(px: &[Px], w: usize, h: usize, rx: usize, ry: usize, dil: bool) -> Vec<Px> {
    let pass = |src: &[Px], n: usize, m: usize, step: usize, across: usize, r: usize| {
        if r == 0 {
            return src.to_vec();
        }
        let mut o = vec![[0.0; 4]; src.len()];
        for j in 0..m {
            for i in 0..n {
                let mut a: Px = if dil { [0.0; 4] } else { [1.0; 4] };
                if !dil && (i < r || i + r >= n) {
                    a = [0.0; 4]
                } else {
                    for t in i.saturating_sub(r)..=(i + r).min(n - 1) {
                        let p = &src[j * across + t * step];
                        for z in 0..4 {
                            a[z] = if dil { a[z].max(p[z]) } else { a[z].min(p[z]) }
                        }
                    }
                }
                o[j * across + i * step] = a
            }
        }
        o
    };
    let a = pass(px, w, h, 1, w, rx);
    pass(&a, h, w, w, 1, ry)
}
#[allow(clippy::too_many_arguments)]
fn light(s: &S, p: NodeId, st: &Style, i: &Buf, w: usize, h: usize, wb: [i32; 4], m: &H, sc: (f32, f32), bb: Option<Rect>, spec: bool, num: &dyn Fn(&str, f32) -> f32, col: Px) -> Vec<Px> {
    let dom = s.c.dom;
    let ss = num("surfaceScale", 1.0);
    let kd = num(if spec { "specularConstant" } else { "diffuseConstant" }, 1.0).max(0.0);
    let ex = num("specularExponent", 1.0).clamp(1.0, 128.0);
    let Some(l) = s.kids(p).into_iter().find(|k| matches!(dom.name(*k), "feDistantLight" | "fePointLight" | "feSpotLight")) else { return vec![[0.0; 4]; w * h] };
    let a = |k: &str, d: f32| dom.attr(l, k).and_then(|v| nums(v).first().copied()).unwrap_or(d);
    let zs = (sc.0 * sc.1).sqrt();
    let pos = |x: &str, y: &str, z: &str| {
        let (mut px, mut py, mut pz) = (a(x, 0.0), a(y, 0.0), a(z, 0.0));
        if let Some(b) = bb {
            px = b.x + px * b.w;
            py = b.y + py * b.h;
            pz *= ((b.w * b.w + b.h * b.h) / 2.0).sqrt()
        }
        let q = m.at(px, py);
        [q.0 - wb[0] as f32, q.1 - wb[1] as f32, pz * zs]
    };
    let nrm = |v: [f32; 3]| {
        let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        if l > 0.0 { [v[0] / l, v[1] / l, v[2] / l] } else { v }
    };
    let dot = |a: [f32; 3], b: [f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let kind = dom.name(l).to_string();
    let (az, el) = (a("azimuth", 0.0).to_radians(), a("elevation", 0.0).to_radians());
    let far = [az.cos_() * el.cos_(), az.sin_() * el.cos_(), el.sin_()];
    let lp = pos("x", "y", "z");
    let tgt = pos("pointsAtX", "pointsAtY", "pointsAtZ");
    let axis = nrm([tgt[0] - lp[0], tgt[1] - lp[1], tgt[2] - lp[2]]);
    let se = a("specularExponent", 1.0).clamp(1.0, 128.0);
    let cone = dom.attr(l, "limitingConeAngle").and_then(|v| nums(v).first().copied()).filter(|v| *v != 0.0).unwrap_or(90.0).abs().min(90.0);
    let cc = cone.to_radians().cos_();
    let (x0, y0) = ((i.r.x.round() as i32 - wb[0]).max(0), (i.r.y.round() as i32 - wb[1]).max(0));
    let (x1, y1) = ((i.r.r().round() as i32 - wb[0]).min(w as i32), (i.r.b().round() as i32 - wb[1]).min(h as i32));
    let _ = st;
    let al = |x: i32, y: i32| i.px[y as usize * w + x as usize][3];
    let mut o = vec![[0.0; 4]; w * h];
    for y in y0..y1 {
        for x in x0..x1 {
            // Slope: Sobel reduced to the pixels that exist
            let slope = |hz: bool| {
                let (c, lo, hi) = if hz { (x, x0, x1) } else { (y, y0, y1) };
                let (d, dl, dh) = if hz { (y, y0, y1) } else { (x, x0, x1) };
                let (a, b) = ((c - 1).max(lo), (c + 1).min(hi - 1));
                if a == b {
                    return 0.0;
                }
                let g = |c: i32, d: i32| if hz { al(c, d) } else { al(d, c) };
                let (mut t, mut wt) = (0.0, 0.0);
                for (k, q) in [(-1, 1.0), (0, 2.0), (1, 1.0)] {
                    if d + k >= dl && d + k < dh {
                        t += q * (g(b, d + k) - g(a, d + k));
                        wt += q
                    }
                }
                t / wt / (b - a) as f32
            };
            let k = ss * zs;
            let n = nrm([-k * slope(true), -k * slope(false), 1.0]);
            let lv = if kind == "feDistantLight" { far } else { nrm([lp[0] - x as f32 - 0.5, lp[1] - y as f32 - 0.5, lp[2] - k * al(x, y)]) };
            let mut c = [col[0], col[1], col[2]];
            if kind == "feSpotLight" {
                let q = -dot(lv, axis);
                if q < cc {
                    c = [0.0; 3]
                } else {
                    let mut f = q.max(0.0).powf_(se);
                    if q < cc + 0.016 {
                        f *= (q - cc) / 0.016
                    }
                    c = c.map(|v| v * f)
                }
            }
            let px = if spec {
                let hv = nrm([lv[0], lv[1], lv[2] + 1.0]);
                let f = kd * dot(n, hv).max(0.0).powf_(ex);
                let c = c.map(|v| (v * f).clamp(0.0, 1.0));
                [c[0], c[1], c[2], c[0].max(c[1]).max(c[2])]
            } else {
                let f = kd * dot(n, lv).max(0.0);
                let c = c.map(|v| (v * f).clamp(0.0, 1.0));
                [c[0], c[1], c[2], 1.0]
            };
            o[y as usize * w + x as usize] = px
        }
    }
    o
}
/// Perlin noise as described by the SVG specification.
struct Noise {
    lat: Vec<usize>,
    g: Vec<Vec<[f32; 2]>>,
}
impl Noise {
    fn new(seed: f32) -> Noise {
        let mut s = seed.trunc() as i64;
        if s <= 0 {
            s = -(s % 2147483646) + 1
        }
        if s > 2147483646 {
            s = 2147483646
        }
        let mut rnd = || {
            let r = 16807 * (s % 127773) - 2836 * (s / 127773);
            s = if r <= 0 { r + 2147483647 } else { r };
            s
        };
        let mut lat = vec![0usize; 514];
        let mut g = vec![vec![[0f32; 2]; 514]; 4];
        for q in g.iter_mut() {
            for i in 0..256 {
                lat[i] = i;
                let a = [rnd(), rnd()].map(|r| ((r % 512) - 256) as f32 / 256.0);
                let l = (a[0] * a[0] + a[1] * a[1]).sqrt();
                q[i] = if l > 0.0 { [a[0] / l, a[1] / l] } else { a }
            }
        }
        for i in (1..256).rev() {
            let j = (rnd() % 256) as usize;
            lat.swap(i, j)
        }
        for i in 0..258 {
            lat[256 + i] = lat[i];
            for q in g.iter_mut() {
                q[256 + i] = q[i]
            }
        }
        Noise { lat, g }
    }
    #[allow(clippy::too_many_arguments)]
    fn turb(&self, c: usize, p: (f32, f32), mut fx: f32, mut fy: f32, oct: i32, frac: bool, stitch: bool, r: &Rect) -> f32 {
        let mut st = None;
        if stitch {
            let fit = |f: f32, l: f32| {
                if f == 0.0 {
                    return f;
                }
                let (a, b) = ((l * f).floor() / l, (l * f).ceil() / l);
                if a > 0.0 && f / a < b / f { a } else { b }
            };
            fx = fit(fx, r.w);
            fy = fit(fy, r.h);
            let (w, h) = ((r.w * fx + 0.5) as i32, (r.h * fy + 0.5) as i32);
            st = Some((w, (r.x * fx) as i32 + 4096 + w, h, (r.y * fy) as i32 + 4096 + h))
        }
        let (mut x, mut y) = (p.0 * fx, p.1 * fy);
        let (mut sum, mut k) = (0.0, 1.0);
        for _ in 0..oct {
            let n = self.n2(c, x, y, &st);
            sum += if frac { n } else { n.abs() } / k;
            x *= 2.0;
            y *= 2.0;
            k *= 2.0;
            if let Some(s) = &mut st {
                s.0 *= 2;
                s.1 = 2 * s.1 - 4096;
                s.2 *= 2;
                s.3 = 2 * s.3 - 4096
            }
        }
        if frac { (sum + 1.0) / 2.0 } else { sum }
    }
    fn n2(&self, c: usize, x: f32, y: f32, st: &Option<(i32, i32, i32, i32)>) -> f32 {
        let (tx, ty) = (x + 4096.0, y + 4096.0);
        let (mut a0, mut b0) = (tx.floor() as i32, ty.floor() as i32);
        let (mut a1, mut b1) = (a0 + 1, b0 + 1);
        let (rx, ry) = (tx - tx.floor(), ty - ty.floor());
        if let Some(s) = st {
            for a in [&mut a0, &mut a1] {
                if *a >= s.1 {
                    *a -= s.0
                }
            }
            for b in [&mut b0, &mut b1] {
                if *b >= s.3 {
                    *b -= s.2
                }
            }
        }
        let w = |v: i32| (v & 255) as usize;
        let (i, j) = (self.lat[w(a0)], self.lat[w(a1)]);
        let (b00, b10, b01, b11) = (self.lat[i + w(b0)], self.lat[j + w(b0)], self.lat[i + w(b1)], self.lat[j + w(b1)]);
        let sc = |t: f32| t * t * (3.0 - 2.0 * t);
        let (sx, sy) = (sc(rx), sc(ry));
        let g = &self.g[c];
        let d = |q: usize, x: f32, y: f32| x * g[q][0] + y * g[q][1];
        let l = |t: f32, a: f32, b: f32| a + t * (b - a);
        let a = l(sx, d(b00, rx, ry), d(b10, rx - 1.0, ry));
        let b = l(sx, d(b01, rx, ry - 1.0), d(b11, rx - 1.0, ry - 1.0));
        l(sy, a, b)
    }
}
impl S<'_> {
    /// Draws an image in a rectangle.
    #[allow(clippy::too_many_arguments)]
    pub fn draw_image(&self, i: &Image, a: Option<&str>, r: &Rect, m: &H, out: &mut Layer, clip: &Clip, st: &Style) {
        if r.empty() {
            return;
        }
        match i {
            Image::Bitmap(b) => {
                if b.w == 0 || b.h == 0 {
                    return;
                }
                let t = par(a, [0.0, 0.0, b.w as f32, b.h as f32], r.w, r.h);
                let d = crate::svg::map_rect(&Rect::new(0.0, 0.0, b.w as f32, b.h as f32), &H::tr(r.x, r.y).mul(&t));
                let Some(inv) = m.inv() else { return };
                let t = crate::tile::Tile { src: crate::tile::Tile::bmp(b, d.w, d.h, m, st.img_render == ImgRender::Pixelated), inv, x: d.x, y: d.y, w: d.w, h: d.h, sx: None, sy: None };
                out.frect(m, &d, clip, &crate::tile::paint(&t), Blend::Normal)
            }
            Image::Svg(d) => {
                let (w, h) = match d.size() {
                    (Some(w), Some(h), _) => (w, h),
                    (Some(w), _, Some(k)) => (w, w / k),
                    (_, Some(h), Some(k)) => (h * k, h),
                    (_, _, Some(k)) => (100.0 * k, 100.0),
                    _ => (r.w, r.h),
                };
                if w <= 0.0 || h <= 0.0 {
                    return;
                }
                let t = par(a, [0.0, 0.0, w, h], r.w, r.h);
                let c = clip.rect(m, r);
                d.paint(self.f, self.res, self.g, self.depth.get(), out, &m.mul(&H::tr(r.x, r.y)).mul(&t), &c, &Rect::new(0.0, 0.0, w, h), &m.mul(&H::tr(r.x, r.y)))
            }
        }
    }
}
