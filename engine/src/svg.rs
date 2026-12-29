//! SVG: reading paths, shapes, gradients, patterns, markers, text, clips and masks.
use crate::maths::Maths;
use crate::cascade::Cascade;
use crate::color::Color;
use crate::dom::*;
use crate::fonts::{Fonts, Glyph, Seg};
use crate::geom::*;
use crate::paint::{Painter, shape_eo, shape_path};
use crate::raster::{Clip, Layer, Mask, Paint, Path, Shader, pm, polys, rect_path};
use crate::photos::Pixels;
use crate::res::{Image, Res, join};
use crate::stroke::{RRect, Stroke, ellipse, path_len, point_at, stroke};
use crate::style::*;
use crate::text::{self, Glyphs, place};
use crate::tile::{self, GK, GradF, Tile, to8};
use std::cell::Cell;
use std::rc::Rc;

pub type Size3 = (Option<f32>, Option<f32>, Option<f32>);

// ---------------------------------------------------------------- numbers
/// Reads a sequence of numbers separated by spaces or commas.
pub fn nums(s: &str) -> Vec<f32> {
    let mut l = Lex { b: s.as_bytes(), i: 0 };
    let mut o = vec![];
    while let Some(v) = l.num() {
        o.push(v)
    }
    o
}
struct Lex<'a> {
    b: &'a [u8],
    i: usize,
}
impl Lex<'_> {
    fn ws(&mut self) {
        while self.i < self.b.len() && matches!(self.b[self.i], b' ' | b'\n' | b'\t' | b'\r' | 12 | b',') {
            self.i += 1
        }
    }
    fn num(&mut self) -> Option<f32> {
        self.ws();
        let a = self.i;
        let b = self.b;
        let mut i = a;
        if i < b.len() && matches!(b[i], b'+' | b'-') {
            i += 1
        }
        let d = i;
        while i < b.len() && b[i].is_ascii_digit() {
            i += 1
        }
        let mut n = i - d;
        if i < b.len() && b[i] == b'.' {
            let p = i + 1;
            let mut j = p;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1
            }
            if j > p || n > 0 {
                n += j - p;
                i = j
            }
        }
        if n == 0 {
            return None;
        }
        if i < b.len() && matches!(b[i], b'e' | b'E') {
            let mut j = i + 1;
            if j < b.len() && matches!(b[j], b'+' | b'-') {
                j += 1
            }
            let q = j;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1
            }
            if j > q {
                i = j
            }
        }
        self.i = i;
        std::str::from_utf8(&b[a..i]).ok()?.trim_end_matches('.').parse::<f64>().ok().map(|v| v as f32)
    }
    fn flag(&mut self) -> Option<bool> {
        self.ws();
        let c = *self.b.get(self.i)?;
        self.i += 1;
        match c {
            b'0' => Some(false),
            b'1' => Some(true),
            _ => None,
        }
    }
}
/// Reads the data of a path; stops at the first error.
/// Path between two others, if they have the same commands.
pub fn path_mix(a: &str, b: &str, t: f32) -> Option<String> {
    let read = |d: &str| {
        let mut l = Lex { b: d.as_bytes(), i: 0 };
        let mut o: Vec<(char, Vec<f32>)> = vec![];
        loop {
            l.ws();
            let Some(&c) = l.b.get(l.i) else { break };
            if c.is_ascii_alphabetic() {
                o.push((c as char, vec![]));
                l.i += 1
            } else {
                o.last_mut()?.1.push(l.num()?)
            }
        }
        Some(o)
    };
    let (a, b) = (read(a)?, read(b)?);
    if a.len() != b.len() || a.iter().zip(&b).any(|(x, y)| x.0 != y.0 || x.1.len() != y.1.len()) {
        return None;
    }
    let mut o = String::new();
    for (x, y) in a.iter().zip(&b) {
        o.push(x.0);
        for (u, v) in x.1.iter().zip(&y.1) {
            o.push_str(&format!("{} ", u + (v - u) * t))
        }
    }
    Some(o)
}
/// Cubic written in a path. The one that follows a quarter circle is shifted by a trifle:
/// the browser keeps it as a cubic, whereas our own quarter circles become exact arcs.
fn cubic(c: (f32, f32), q: (f32, f32), r: (f32, f32), e: (f32, f32)) -> Seg {
    let k = if crate::trace::corner(c, q, r, e).is_some() {
        let tol = 1e-4 * (1.0 + (e.0 - c.0).abs() + (e.1 - c.1).abs() + 0.01 * (c.0.abs() + c.1.abs()));
        2.0 * tol / ((q.0 - c.0).abs() + (q.1 - c.1).abs()).max(1e-6)
    } else {
        0.0
    };
    Seg::C(q.0 + (q.0 - c.0) * k, q.1 + (q.1 - c.1) * k, r.0, r.1, e.0, e.1)
}
pub fn path(d: &str) -> Vec<Seg> {
    path_with(d, &mut None)
}
/// `inner`: receives the pieces of arc that do not end on a vertex; repeated closings are then kept.
fn path_with(d: &str, inner: &mut Option<Vec<usize>>) -> Vec<Seg> {
    let mut l = Lex { b: d.as_bytes(), i: 0 };
    let mut o: Vec<Seg> = vec![];
    let (mut x, mut y, mut sx, mut sy) = (0f32, 0f32, 0f32, 0f32);
    let mut last: Option<(char, f32, f32)> = None;
    let mut cmd = ' ';
    let mut closed = false;
    loop {
        l.ws();
        let Some(&c) = l.b.get(l.i) else { break };
        let c = c as char;
        if c.is_ascii_alphabetic() {
            if !"MmLlHhVvCcSsQqTtAaZz".contains(c) || (o.is_empty() && !matches!(c, 'M' | 'm')) {
                break;
            }
            cmd = c;
            l.i += 1
        } else if cmd == ' ' || matches!(cmd, 'Z' | 'z') {
            break;
        } else if cmd == 'M' {
            cmd = 'L'
        } else if cmd == 'm' {
            cmd = 'l'
        }
        let rel = cmd.is_ascii_lowercase();
        let (bx, by) = if rel { (x, y) } else { (0.0, 0.0) };
        if closed && !matches!(cmd, 'M' | 'm' | 'Z' | 'z') {
            o.push(Seg::M(x, y));
            closed = false
        }
        macro_rules! n {
            () => {
                match l.num() {
                    Some(v) => v,
                    None => break,
                }
            };
        }
        let mut keep = None;
        match cmd.to_ascii_uppercase() {
            'M' => {
                x = bx + n!();
                y = by + n!();
                sx = x;
                sy = y;
                closed = false;
                o.push(Seg::M(x, y))
            }
            'L' => {
                let a = n!();
                y = by + n!();
                x = bx + a;
                o.push(Seg::L(x, y))
            }
            'H' => {
                x = bx + n!();
                o.push(Seg::L(x, y))
            }
            'V' => {
                y = by + n!();
                o.push(Seg::L(x, y))
            }
            'C' => {
                let v = [n!(), n!(), n!(), n!(), n!(), n!()];
                o.push(cubic((x, y), (bx + v[0], by + v[1]), (bx + v[2], by + v[3]), (bx + v[4], by + v[5])));
                keep = Some(('C', bx + v[2], by + v[3]));
                x = bx + v[4];
                y = by + v[5]
            }
            'S' => {
                let v = [n!(), n!(), n!(), n!()];
                let (a, b) = if let Some(('C', p, q)) = last { (2.0 * x - p, 2.0 * y - q) } else { (x, y) };
                o.push(cubic((x, y), (a, b), (bx + v[0], by + v[1]), (bx + v[2], by + v[3])));
                keep = Some(('C', bx + v[0], by + v[1]));
                x = bx + v[2];
                y = by + v[3]
            }
            'Q' => {
                let v = [n!(), n!(), n!(), n!()];
                o.push(Seg::Q(bx + v[0], by + v[1], bx + v[2], by + v[3]));
                keep = Some(('Q', bx + v[0], by + v[1]));
                x = bx + v[2];
                y = by + v[3]
            }
            'T' => {
                let v = [n!(), n!()];
                let (a, b) = if let Some(('Q', p, q)) = last { (2.0 * x - p, 2.0 * y - q) } else { (x, y) };
                o.push(Seg::Q(a, b, bx + v[0], by + v[1]));
                keep = Some(('Q', a, b));
                x = bx + v[0];
                y = by + v[1]
            }
            'A' => {
                let v = [n!(), n!(), n!()];
                let (Some(la), Some(sw)) = (l.flag(), l.flag()) else { break };
                let e = [n!(), n!()];
                let (ex, ey) = (bx + e[0], by + e[1]);
                let k = o.len();
                arc(&mut o, x, y, v[0], v[1], v[2], la, sw, ex, ey);
                if let Some(i) = inner {
                    i.extend(k..o.len().saturating_sub(1).max(k))
                }
                x = ex;
                y = ey
            }
            _ => {
                if !closed || inner.is_some() {
                    o.push(Seg::Z)
                }
                x = sx;
                y = sy;
                closed = true
            }
        }
        last = keep
    }
    o
}
#[allow(clippy::too_many_arguments)]
fn arc(o: &mut Path, x0: f32, y0: f32, rx: f32, ry: f32, rot: f32, large: bool, sweep: bool, x: f32, y: f32) {
    let (mut rx, mut ry) = (rx.abs() as f64, ry.abs() as f64);
    if x0 == x && y0 == y {
        return;
    }
    if rx == 0.0 || ry == 0.0 {
        o.push(Seg::L(x, y));
        return;
    }
    let (sn, cs) = (rot as f64).to_radians().sin_cos_();
    let (x0, y0, x1, y1) = (x0 as f64, y0 as f64, x as f64, y as f64);
    let (dx, dy) = ((x0 - x1) / 2.0, (y0 - y1) / 2.0);
    let (px, py) = (cs * dx + sn * dy, -sn * dx + cs * dy);
    let l = px * px / (rx * rx) + py * py / (ry * ry);
    if l > 1.0 {
        rx *= l.sqrt();
        ry *= l.sqrt()
    }
    let n = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
    let k = (n / (rx * rx * py * py + ry * ry * px * px)).max(0.0).sqrt() * if large == sweep { -1.0 } else { 1.0 };
    let (cx1, cy1) = (k * rx * py / ry, -k * ry * px / rx);
    let (cx, cy) = (cs * cx1 - sn * cy1 + (x0 + x1) / 2.0, sn * cx1 + cs * cy1 + (y0 + y1) / 2.0);
    let a0 = ((py - cy1) / ry).atan2_((px - cx1) / rx);
    let a1 = ((-py - cy1) / ry).atan2_((-px - cx1) / rx);
    let mut d = a1 - a0;
    use std::f64::consts::PI;
    if sweep && d < 0.0 {
        d += 2.0 * PI
    } else if !sweep && d > 0.0 {
        d -= 2.0 * PI
    }
    // Exact arcs, of a third of a turn at most
    let n = (d / (2.0 * PI / 3.0)).abs().ceil().max(1.0) as i32;
    let s = d / n as f64;
    let (t, w) = ((s / 2.0).tan_(), (0.5 + s.cos_() * 0.5).sqrt());
    let at = |u: f64, v: f64| ((cs * u * rx - sn * v * ry + cx) as f32, (sn * u * rx + cs * v * ry + cy) as f32);
    for i in 0..n {
        let (a, b) = (a0 + s * i as f64, a0 + s * (i + 1) as f64);
        let p = at(a.cos_() - t * a.sin_(), a.sin_() + t * a.cos_());
        let e = if i + 1 == n { (x, y) } else { at(b.cos_(), b.sin_()) };
        o.push(Seg::K(p.0, p.1, w as f32, e.0, e.1))
    }
}
pub fn map(p: &Path, m: &H) -> Path {
    p.iter()
        .map(|s| match *s {
            Seg::M(x, y) => {
                let p = m.at(x, y);
                Seg::M(p.0, p.1)
            }
            Seg::L(x, y) => {
                let p = m.at(x, y);
                Seg::L(p.0, p.1)
            }
            Seg::Q(a, b, x, y) => {
                let (q, p) = (m.at(a, b), m.at(x, y));
                Seg::Q(q.0, q.1, p.0, p.1)
            }
            Seg::C(a, b, c, d, x, y) => {
                let (q, r, p) = (m.at(a, b), m.at(c, d), m.at(x, y));
                Seg::C(q.0, q.1, r.0, r.1, p.0, p.1)
            }
            Seg::K(a, b, w, x, y) => {
                let (q, p) = (m.at(a, b), m.at(x, y));
                Seg::K(q.0, q.1, w, p.0, p.1)
            }
            Seg::Z => Seg::Z,
        })
        .collect()
}
pub fn bounds(p: &Path) -> Option<Rect> {
    let mut r: Option<[f32; 4]> = None;
    for (v, _) in polys(p, 0.005) {
        for (x, y) in v {
            r = Some(match r {
                None => [x, y, x, y],
                Some(r) => [r[0].min(x), r[1].min(y), r[2].max(x), r[3].max(y)],
            })
        }
    }
    r.map(|r| Rect::new(r[0], r[1], r[2] - r[0], r[3] - r[1]))
}
pub fn map_rect(r: &Rect, m: &H) -> Rect {
    if m.is_tr() {
        return r.off(m.0[2], m.0[5]);
    }
    bounds(&map(&rect_path(r), m)).unwrap_or(*r)
}
fn uni(a: Option<Rect>, b: Option<Rect>) -> Option<Rect> {
    match (a, b) {
        (Some(a), Some(b)) => Some(a.union(&b)),
        (a, b) => a.or(b),
    }
}
/// viewBox and preserveAspectRatio.
fn vbox(v: Option<&str>) -> Option<[f32; 4]> {
    let n = nums(v?);
    if n.len() == 4 && n[2] >= 0.0 && n[3] >= 0.0 { Some([n[0], n[1], n[2], n[3]]) } else { None }
}
pub fn par(s: Option<&str>, b: [f32; 4], w: f32, h: f32) -> H {
    let s = s.unwrap_or("");
    let mut it = s.split_ascii_whitespace().filter(|x| *x != "defer");
    let a = it.next().unwrap_or("xMidYMid");
    let slice = it.next() == Some("slice");
    let (mut kx, mut ky) = (w / b[2], h / b[3]);
    let (mut ax, mut ay) = (0.5, 0.5);
    if a == "none" {
        (ax, ay) = (0.0, 0.0)
    } else {
        let k = if slice { kx.max(ky) } else { kx.min(ky) };
        kx = k;
        ky = k;
        if a.starts_with("xMin") { ax = 0.0 } else if a.starts_with("xMax") { ax = 1.0 }
        if a.ends_with("YMin") { ay = 0.0 } else if a.ends_with("YMax") { ay = 1.0 }
    }
    H::new(kx, 0.0, 0.0, ky, (w - b[2] * kx) * ax - b[0] * kx, (h - b[3] * ky) * ay - b[1] * ky)
}

// ---------------------------------------------------------------- document
pub struct Doc {
    dom: Dom,
    url: String,
    size: Size3,
}
/// Absolute length of a width or height attribute.
fn abs_len(v: &str) -> Option<f32> {
    let v = v.trim();
    let mut l = Lex { b: v.as_bytes(), i: 0 };
    let n = l.num()?;
    if v.starts_with([',', ' ']) {
        return None;
    }
    let k = match v[l.i..].trim().to_ascii_lowercase().as_str() {
        "" | "px" => 1.0,
        "pt" => 96.0 / 72.0,
        "pc" => 16.0,
        "in" => 96.0,
        "cm" => 96.0 / 2.54,
        "mm" => 9.6 / 2.54,
        "q" => 2.4 / 2.54,
        "em" | "rem" => 16.0,
        "ex" => 8.0,
        _ => return None,
    };
    Some(n * k)
}
fn style_prop<'a>(s: Option<&'a str>, n: &str) -> Option<&'a str> {
    s?.split(';').filter_map(|d| d.split_once(':')).filter(|d| d.0.trim().eq_ignore_ascii_case(n)).last().map(|d| d.1.trim())
}
/// View chosen by the fragment of the address: "#id" of a <view>, or "#svgView(…)".
#[derive(Default)]
struct View {
    vb: Option<[f32; 4]>,
    par: Option<String>,
    tf: Option<H>,
}
fn view_of(dom: &Dom, url: &str) -> View {
    let mut v = View::default();
    let Some((_, f)) = url.trim_end_matches('\0').split_once('#') else { return v };
    let f = String::from_utf8_lossy(&crate::res::pct_decode(f)).into_owned();
    if let Some(q) = f.strip_prefix("svgView(") {
        // Parenthesis that closes the view
        let mut d = 1;
        let Some(end) = q.char_indices().find(|(_, c)| {
            d += (*c == '(') as i32 - (*c == ')') as i32;
            d == 0
        }) else {
            return v;
        };
        if !matches!(q[end.0 + 1..].chars().next(), None | Some('&')) {
            return v;
        }
        for p in q[..end.0].split(';') {
            let Some((k, a)) = p.trim().split_once('(') else { return View::default() };
            let Some(a) = a.trim_end().strip_suffix(')') else { return View::default() };
            match k.trim() {
                "viewBox" => match vbox(Some(a)) {
                    Some(b) => v.vb = Some(b),
                    None => return View::default(),
                },
                "preserveAspectRatio" => v.par = Some(a.trim().to_string()),
                "transform" => match tf_attr(a) {
                    Some(t) => v.tf = Some(t),
                    None => return View::default(),
                },
                "zoomAndPan" | "viewTarget" => {}
                _ => return View::default(),
            }
        }
        return v;
    }
    let id = f.split('&').next().unwrap_or("");
    if let Some(n) = dom.by_id(id).filter(|n| dom.name(*n) == "view") {
        v.vb = vbox(dom.attr(n, "viewBox"));
        v.par = dom.attr(n, "preserveAspectRatio").map(|s| s.to_string())
    }
    v
}
/// List of transforms written as in an attribute.
fn tf_attr(s: &str) -> Option<H> {
    let mut m = H::ID;
    let mut s = s.trim();
    while !s.is_empty() {
        let (k, r) = s.split_once('(')?;
        let (a, r) = r.split_once(')')?;
        let v = nums(a);
        let rot = |a: f32| M4::rotate(0.0, 0.0, 1.0, a).h();
        m = m.mul(&match (k.trim(), v.as_slice()) {
            ("matrix", [a, b, c, d, e, f]) => H::new(*a, *b, *c, *d, *e, *f),
            ("translate", [x]) => H::tr(*x, 0.0),
            ("translate", [x, y]) => H::tr(*x, *y),
            ("scale", [x]) => H::sc(*x, *x),
            ("scale", [x, y]) => H::sc(*x, *y),
            ("rotate", [a]) => rot(*a),
            ("rotate", [a, x, y]) => H::tr(*x, *y).mul(&rot(*a)).mul(&H::tr(-x, -y)),
            ("skewX", [a]) => H::new(1.0, 0.0, a.to_radians().tan_(), 1.0, 0.0, 0.0),
            ("skewY", [a]) => H::new(1.0, a.to_radians().tan_(), 0.0, 1.0, 0.0, 0.0),
            _ => return None,
        });
        s = r.trim_start_matches([' ', ',', '\n', '\t', '\r'])
    }
    Some(m)
}
fn dims(dom: &Dom, n: NodeId, v: &View) -> Size3 {
    let sty = dom.attr(n, "style");
    let g = |k: &str| style_prop(sty, k).or(dom.attr(n, k)).and_then(abs_len).filter(|v| *v >= 0.0);
    let (w, h) = (g("width"), g("height"));
    let vb = v.vb.or(vbox(dom.attr(n, "viewBox"))).filter(|b| b[2] > 0.0 && b[3] > 0.0);
    let ratio = match (vb, w, h) {
        (_, Some(w), Some(h)) if w > 0.0 && h > 0.0 => Some(w / h),
        (Some(b), _, _) => Some(b[2] / b[3]),
        _ => None,
    };
    (w, h, ratio)
}
impl Doc {
    pub fn load(s: &str, url: &str) -> Option<Doc> {
        let dom = crate::html::parse_xml(s);
        let r = dom.root()?;
        let e = dom.elem(r)?;
        if e.name != "svg" || e.ns != Ns::Svg {
            return None;
        }
        let size = dims(&dom, r, &view_of(&dom, url));
        Some(Doc { size, dom, url: url.into() })
    }
    /// The same image seen in dark theme, if it takes it into account.
    pub fn night(&self) -> Option<Doc> {
        let d = &self.dom;
        let asks = d.nodes.iter().any(|n| match &n.kind {
            Kind::Text(t) => t.contains("prefers-color-scheme") || t.contains("color-scheme:"),
            Kind::Element(e) => e.attrs.iter().any(|a| a.0 == "style" && a.1.contains("color-scheme")),
            _ => false,
        });
        asks.then(|| Doc { dom: d.clone(), url: format!("{}\0", self.url), size: self.size })
    }
    pub fn size(&self) -> Size3 {
        self.size
    }
    pub fn render(&self, p: &Painter, pw: u32, ph: u32, w: f32, h: f32, z: f32) -> Pixels {
        let mut l = Layer::new([0, 0, pw as i32, ph as i32]);
        let c = Clip { r: l.bounds(), m: None };
        self.draw(p, &mut l, &H::sc(pw as f32 / w, ph as f32 / h), &c, &Rect::new(0.0, 0.0, w, h), z);
        l.bitmap()
    }
    fn with<R>(&self, f: &Fonts, res: &Res, g: &Glyphs, depth: u32, w: f32, h: f32, go: impl FnOnce(&S) -> R) -> R {
        // A drawing shown as an image fetches nothing outside
        let was = res.shut.replace(true);
        let mut c = Cascade::new(&self.dom, f, res, &self.url, w, h);
        c.run();
        let s = S { p: None, c: &c, g, res, f, depth: Cell::new(depth + 1), k: Cell::new(1.0) };
        let r = go(&s);
        res.shut.set(was);
        r
    }
    pub fn draw(&self, p: &Painter, out: &mut Layer, m: &H, clip: &Clip, r: &Rect, z: f32) {
        self.paint(p.l.f, p.res, p.g, p.depth.get(), out, m, clip, r, &m.mul(&H::sc(z, z)))
    }
    /// `host`: space where the image is placed, for the strokes that do not follow the scale.
    #[allow(clippy::too_many_arguments)]
    pub fn paint(&self, f: &Fonts, res: &Res, g: &Glyphs, depth: u32, out: &mut Layer, m: &H, clip: &Clip, r: &Rect, host: &H) {
        if depth > 12 || r.empty() {
            return;
        }
        // The fragment of the address can choose a view
        let view = view_of(&self.dom, &self.url);
        let host = Some(*host);
        self.with(f, res, g, depth, r.w, r.h, |s| {
            let mut own = None;
            let dst = out;
            let mut out: &mut Layer = &mut *dst;
            if s.c.styles.iter().flatten().any(|s| s.blend != Blend::Normal) {
                own = Some(Layer::new(clip.cut(out.bounds()).r));
                out = own.as_mut().unwrap()
            }
            let n = self.dom.root().unwrap();
            let Some(st) = s.c.styles[n].clone() else { return };
            let m = m.mul(&H::tr(r.x, r.y));
            let k = clip.rect(&m, &Rect::new(0.0, 0.0, r.w, r.h));
            if !st.bgc.is_clear() {
                out.frect(&m, &Rect::new(0.0, 0.0, r.w, r.h), &k, &crate::raster::solid(&st.bgc), Blend::Normal)
            }
            let syn = match (self.size.0, self.size.1) {
                (None, None) | (Some(0.0), _) | (_, Some(0.0)) => None,
                (w, h) => Some([0.0, 0.0, w.unwrap_or(r.w), h.unwrap_or(r.h)]),
            };
            if st.filter.is_empty() && st.opacity >= 1.0 {
                s.root(out, n, &st, r.w, r.h, &m, &k, &view, syn, host)
            } else {
                // Effects of the root: the whole image, limited to its frame
                let mut l = Layer::new(k.cut(out.bounds()).r);
                s.root(&mut l, n, &st, r.w, r.h, &m, &k, &view, syn, host);
                let e = Env::new(r.w, r.h);
                for f in st.filter.iter() {
                    l = match f {
                        Filter::Url(u) => {
                            let mut o = Some(l);
                            let z = s.at(u, |s, z| if s.c.dom.name(z) == "filter" { Some(crate::fx::run(s, z, o.take().unwrap(), false, false, &m, &Some(Rect::new(0.0, 0.0, r.w, r.h)), &e)) } else { None });
                            z.flatten().or(o).unwrap()
                        }
                        f => crate::fx::simple(l, f, &m),
                    }
                }
                out.compose(&l, &k, st.opacity, Blend::Normal)
            }
            if let Some(l) = own {
                dst.compose(&l, clip, 1.0, Blend::Normal)
            }
        })
    }
}
pub fn intrinsic(d: &Dom, n: NodeId, _s: &Style) -> Size3 {
    let g = |k: &str| d.attr(n, k).and_then(abs_len).filter(|v| *v >= 0.0);
    let (w, h) = (g("width"), g("height"));
    let vb = vbox(d.attr(n, "viewBox")).filter(|b| b[2] > 0.0 && b[3] > 0.0);
    let ratio = match (vb, w, h) {
        (_, Some(w), Some(h)) if w > 0.0 && h > 0.0 => Some(w / h),
        (Some(b), _, _) => Some(b[2] / b[3]),
        _ => None,
    };
    (w, h, ratio)
}
fn of<'a>(p: &'a Painter<'a>) -> S<'a> {
    S { p: Some(p), c: p.l.c, g: p.g, res: p.res, f: p.l.f, depth: Cell::new(p.depth.get()), k: Cell::new(1.0) }
}
pub fn inline(p: &Painter, out: &mut Layer, n: NodeId, st: &Rc<Style>, r: &Rect, m: &H, clip: &Clip) {
    if r.empty() {
        return;
    }
    of(p).root(out, n, st, r.w, r.h, &m.mul(&H::tr(r.x, r.y)), clip, &View::default(), None, None)
}
/// A laid out text element: its letters, or the place of the first one when it is empty.
pub struct Laid {
    pub node: NodeId,
    pub st: Rc<Style>,
    pub runs: Vec<Run>,
    /// Empty text: element to fill, matrix of the letter, heights above and below the baseline
    pub void: Option<(NodeId, H, f32, f32)>,
    /// From the space of the text to the page
    pub m: H,
    /// Colour of each letter, if it is plain
    pub ink: Vec<Option<Color>>,
}
/// All the texts of an svg of the document, in painting order. `r`: its content area.
pub fn laid(p: &Painter, n: NodeId, st: &Rc<Style>, r: &Rect, m: &H) -> Vec<Laid> {
    let mut o = vec![];
    let s = of(p);
    let z = st.zoom;
    let r = &Rect::new(r.x, r.y, r.w / z, r.h / z);
    let mut e = Env::new(r.w, r.h);
    let mut m = m.mul(&H::new(z, 0.0, 0.0, z, r.x, r.y));
    e.host = m;
    if let Some(b) = vbox(s.c.dom.attr(n, "viewBox")) {
        if b[2] == 0.0 || b[3] == 0.0 {
            return o;
        }
        m = m.mul(&par(s.c.dom.attr(n, "preserveAspectRatio"), b, r.w, r.h));
        e.vp = (b[2], b[3]);
        e.vo = (b[0], b[1])
    }
    s.laid_kids(n, st, &m, &e, &mut o);
    o
}
/// Clip requested by an HTML element; None if the reference does not exist.
pub fn clip_path(p: &Painter, u: &str, r: &Rect, z: f32, m: &H, c: &Clip) -> Option<Clip> {
    let s = of(p);
    let e = Env::new(p.vw, p.vh);
    s.at(u, |s, n| s.clip(n, &Some(Rect::new(0.0, 0.0, r.w / z, r.h / z)), &m.mul(&H::new(z, 0.0, 0.0, z, r.x, r.y)), c, &e)).flatten()
}
/// Path of a shape designated by a url.
pub fn outline(p: &Painter, u: &str, z: f32) -> Option<Path> {
    let l = of(p).at(u, |s, n| s.line(n)).flatten()?;
    Some(map(&l, &H::sc(z, z)))
}
pub fn mask(p: &Painter, u: &str, r: &Rect, z: f32, m: &H, c: &Clip) -> Option<(Layer, bool)> {
    let s = of(p);
    let e = Env::new(p.vw, p.vh);
    s.at(u, |s, n| s.mask(n, &Some(Rect::new(0.0, 0.0, r.w / z, r.h / z)), &m.mul(&H::new(z, 0.0, 0.0, z, r.x, r.y)), c, &e)).flatten()
}
pub fn filter(p: &Painter, u: &str, l: Layer, h: &H, r: &Rect, raw: bool, taint: bool) -> Layer {
    let s = of(p);
    // Percentages are counted on the filtered box
    let e = Env::new(r.w, r.h);
    let mut l = Some(l);
    let o = s.at(u, |s, n| if s.c.dom.name(n) == "filter" { Some(crate::fx::run(s, n, l.take().unwrap(), taint, raw, &h.mul(&H::tr(r.x, r.y)), &Some(Rect::new(0.0, 0.0, r.w, r.h)), &e)) } else { None });
    o.flatten().or(l).unwrap()
}

/// Paints of the element that places a marker or a "use".
pub struct Ctx {
    st: Rc<Style>,
    bb: Option<Rect>,
    m: H,
    up: Option<Rc<Ctx>>,
}
#[derive(Clone)]
pub struct Env {
    /// Size of the current viewport
    pub vp: (f32, f32),
    pub vo: (f32, f32),
    /// Content of a "use": the styles inherit from it
    pub inst: bool,
    /// Space of the outer svg, for the strokes that do not follow the scale
    pub host: H,
    pub ctx: Option<Rc<Ctx>>,
}
impl Env {
    pub fn new(w: f32, h: f32) -> Env {
        Env { vp: (w, h), vo: (0.0, 0.0), inst: false, host: H::ID, ctx: None }
    }
    pub fn diag(&self) -> f32 {
        ((self.vp.0 * self.vp.0 + self.vp.1 * self.vp.1) / 2.0).sqrt()
    }
}
/// Restores the previous clip when leaving.
struct Back<'a>(&'a Cell<Option<NodeId>>, Option<NodeId>);
impl Drop for Back<'_> {
    fn drop(&mut self) {
        self.0.set(self.1)
    }
}
pub struct S<'a> {
    /// For mask images; absent in an svg image
    p: Option<&'a Painter<'a>>,
    pub c: &'a Cascade<'a>,
    pub g: &'a Glyphs,
    pub res: &'a Res,
    pub f: &'a Fonts,
    pub depth: Cell<u32>,
    /// Scale of the text on screen
    pub k: Cell<f32>,
}
enum Pt {
    None,
    /// Unusable server: the fallback colour takes over
    Bad,
    Solid(Color),
    Sh(Box<dyn Shader>),
}
struct GSh {
    inv: H,
    g: GradF,
    /// centre, radius, focus, radius of the focus
    rad: Option<[f32; 6]>,
    spread: u8,
    op: f32,
}
impl Shader for GSh {
    fn at(&self, x: f32, y: f32) -> [u8; 4] {
        let (u, v) = self.inv.at(x, y);
        let t = match (&self.rad, &self.g.k) {
            (Some([cx, cy, r, fx, fy, fr]), _) => {
                let (dx, dy, dr) = (cx - fx, cy - fy, r - fr);
                let (px, py) = (u - fx, v - fy);
                let a = dx * dx + dy * dy - dr * dr;
                let b = px * dx + py * dy + fr * dr;
                let c = px * px + py * py - fr * fr;
                let ok = |t: f32| fr + t * dr >= 0.0;
                if a.abs() < 1e-6 * r * r {
                    if b == 0.0 {
                        return [0; 4];
                    }
                    let t = c / (2.0 * b);
                    if !ok(t) {
                        return [0; 4];
                    }
                    t
                } else {
                    let d = b * b - a * c;
                    if d < 0.0 {
                        return [0; 4];
                    }
                    let q = d.sqrt();
                    let (t1, t2) = ((b + q) / a, (b - q) / a);
                    let (hi, lo) = if t1 > t2 { (t1, t2) } else { (t2, t1) };
                    if ok(hi) { hi } else if ok(lo) { lo } else { return [0; 4] }
                }
            }
            (_, GK::Lin(a, b, c)) => u * a + v * b + c,
            _ => 0.0,
        };
        let t = match self.spread {
            1 => t.rem_euclid(1.0),
            2 => {
                let k = t.rem_euclid(2.0);
                if k > 1.0 { 2.0 - k } else { k }
            }
            _ => t,
        };
        to8(self.g.color(t).map(|c| c * self.op))
    }
}
struct OpSh {
    t: Tile,
    op: u32,
}
impl Shader for OpSh {
    fn at(&self, x: f32, y: f32) -> [u8; 4] {
        let c = self.t.at(x, y);
        if self.op == 255 { c } else { c.map(|v| ((v as u32 * self.op + 127) / 255) as u8) }
    }
}
fn alpha(c: &Color, k: f32) -> Color {
    let mut c = *c;
    let a = if c.a.is_nan() { 0.0 } else { c.a };
    c.a = a * k;
    c
}

impl S<'_> {
    fn el(&self, n: NodeId) -> &Elem {
        self.c.dom.elem(n).unwrap()
    }
    pub fn kids(&self, n: NodeId) -> Vec<NodeId> {
        self.c.dom.nodes[n].children.iter().copied().filter(|c| self.c.dom.elem(*c).is_some_and(|e| e.ns == Ns::Svg)).collect()
    }
    fn copied<R>(&self, k: NodeId, go: impl FnOnce() -> R) -> R {
        let _back = Back(&self.c.cut, self.c.cut.replace(Some(k)));
        go()
    }
    /// Attributes that reserve an element for certain languages or extensions.
    fn fits(&self, n: NodeId) -> bool {
        let d = &self.c.dom;
        d.attr(n, "systemLanguage").is_none_or(|l| l.split(',').any(|x| x.trim().to_ascii_lowercase().starts_with("en"))) && d.attr(n, "requiredExtensions").is_none_or(|l| l.split_whitespace().next().is_some() && l.split_whitespace().all(|x| matches!(x, "http://www.w3.org/1998/Math/MathML" | "http://www.w3.org/1999/xhtml")))
    }
    pub fn style(&self, n: NodeId, p: &Rc<Style>, e: &Env) -> Option<Rc<Style>> {
        if e.inst { Some(self.c.with_parent(n, None, p)) } else { self.c.styles[n].clone() }
    }
    /// Follows an address "#id" or "file#id".
    pub fn at<R>(&self, u: &str, go: impl FnOnce(&S, NodeId) -> R) -> Option<R> {
        let (f, id) = u.split_once('#')?;
        let id = String::from_utf8(crate::res::pct_decode(id)).ok()?;
        if f.is_empty() || f == self.c.url.split('#').next().unwrap_or("") {
            let n = self.c.dom.by_id(&id)?;
            return Some(go(self, n));
        }
        let full = join(&self.c.url, f);
        match &*self.res.image(&full)? {
            Image::Svg(d) if self.depth.get() < 12 => {
                let n = d.dom.by_id(&id)?;
                Some(d.with(self.f, self.res, self.g, self.depth.get(), self.c.vw, self.c.vh, |s| go(s, n)))
            }
            _ => None,
        }
    }
    fn href(&self, n: NodeId) -> Option<&str> {
        self.c.dom.attr(n, "href").or(self.c.dom.attr(n, "xlink:href"))
    }
    /// Length of an attribute: number, unit or percentage.
    pub fn len(&self, v: &str, st: &Style, base: f32) -> Option<f32> {
        let v = v.trim();
        let mut l = Lex { b: v.as_bytes(), i: 0 };
        let Some(n) = l.num() else {
            if v.starts_with("calc(") {
                // Sum of simple terms
                let mut t = 0.0;
                let mut sg = 1.0;
                for w in v[5..].trim_end_matches(')').split_ascii_whitespace() {
                    match w {
                        "+" => sg = 1.0,
                        "-" => sg = -1.0,
                        w => t += sg * self.len(w, st, base)?,
                    }
                }
                return Some(t);
            }
            return None;
        };
        Some(n * match v[l.i..].to_ascii_lowercase().as_str() {
            "" | "px" => 1.0,
            "%" => base / 100.0,
            "em" => st.font_size,
            "rem" => self.c.root_fs,
            "ex" => self.f.primary(st).xh(),
            "ch" => self.f.shape(&['0'], 0, 1, st, false).first().map(|g| g.adv).unwrap_or(st.font_size / 2.0),
            "pt" => 96.0 / 72.0,
            "pc" => 16.0,
            "in" => 96.0,
            "cm" => 96.0 / 2.54,
            "mm" => 9.6 / 2.54,
            "q" => 2.4 / 2.54,
            "vw" => self.c.vw / 100.0,
            "vh" => self.c.vh / 100.0,
            "vmin" => self.c.vw.min(self.c.vh) / 100.0,
            "vmax" => self.c.vw.max(self.c.vh) / 100.0,
            _ => return None,
        })
    }
    pub fn alen(&self, n: NodeId, k: &str, st: &Style, base: f32) -> Option<f32> {
        self.len(self.c.dom.attr(n, k)?, st, base)
    }
    fn sz(s: &Size, base: f32) -> Option<f32> {
        if let Size::Len(l) = s { Some(l.raw(base).max(0.0)) } else { None }
    }

    // ------------------------------------------------------------ root
    #[allow(clippy::too_many_arguments)]
    fn root(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, w: f32, h: f32, m: &H, clip: &Clip, view: &View, syn: Option<[f32; 4]>, host: Option<H>) {
        let pa = view.par.as_deref().or(self.c.dom.attr(n, "preserveAspectRatio"));
        // Enlarged as a block
        let z = st.zoom;
        let (w, h, m) = (w / z, h / z, &m.mul(&H::new(z, 0.0, 0.0, z, 0.0, 0.0)));
        let vb = view.vb.or(vbox(self.c.dom.attr(n, "viewBox")));
        if vb.is_some_and(|b| b[2] == 0.0 || b[3] == 0.0) {
            return;
        }
        let t = match (vb, syn) {
            (Some(b), _) => par(pa, b, w, h),
            // An image without a viewBox stretches freely
            (None, Some(b)) => par(Some("none"), b, w, h),
            _ => H::ID,
        };
        let mut e = Env::new(w, h);
        e.host = host.unwrap_or(*m);
        if let Some(b) = vb.or(syn) {
            e.vp = (b[2], b[3]);
            e.vo = (b[0], b[1])
        }
        let m = m.mul(&t).mul(&view.tf.unwrap_or(H::ID));
        self.children(out, n, st, &m, clip, &e)
    }
    fn children(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env) {
        // z-index does not exist in SVG: document order
        for c in self.kids(n) {
            if let Some(s) = self.style(c, st, e) {
                self.node(out, c, &s, m, clip, e)
            }
        }
    }
    /// Ratio of pixels per unit.
    fn tol(m: &H) -> f32 {
        0.05 / m.scale_of().clamp(1e-3, 1e3)
    }
    fn tf(&self, n: NodeId, st: &Rc<Style>, e: &Env) -> H {
        if !st.has_transform() {
            return H::ID;
        }
        let r = match st.tbox {
            BoxRef::Fill | BoxRef::Content => self.bbox(n, st, e, false).unwrap_or_default(),
            BoxRef::Stroke | BoxRef::Border => self.bbox(n, st, e, !st.vec_effect).unwrap_or_default(),
            _ => Rect::new(0.0, 0.0, e.vp.0, e.vp.1),
        };
        self.tf_in(st, &r, e)
    }
    /// Outline of a shape and its own transform.
    fn line(&self, n: NodeId) -> Option<Path> {
        let st = self.c.styles[n].clone()?;
        self.shape(n, &st, &Env::new(self.c.vw, self.c.vh))
    }
    fn tf_in(&self, st: &Style, r: &Rect, e: &Env) -> H {
        let (ox, oy) = (r.x + st.torigin.0.raw(r.w), r.y + st.torigin.1.raw(r.h));
        let mut m = M4::translate(ox, oy, 0.0);
        if let Some(t) = &st.translate {
            m = m.mul(&M4::translate(t.0.raw(r.w), t.1.raw(r.h), t.2))
        }
        if let Some(t) = st.rotate {
            m = m.mul(&M4::rotate(t.0, t.1, t.2, t.3))
        }
        if let Some(s) = st.scale {
            m = m.mul(&M4::scale(s.0, s.1, s.2))
        }
        if st.offset_path.is_some() {
            use crate::motion::*;
            let room = page(e.vp.0, e.vp.1, (r.x, r.y));
            let url = |u: &str| self.at(u, |k, z| k.line(z)).flatten();
            if let Some(k) = place(st, (r.w, r.h), (ox - r.x, oy - r.y), &room, true, url) {
                m = m.mul(&k)
            }
        }
        m.mul(&list_matrix(&st.transform, r.w, r.h)).mul(&M4::translate(-ox, -oy, 0.0)).flat().h()
    }

    // ------------------------------------------------------------ shapes
    fn shape(&self, n: NodeId, st: &Style, e: &Env) -> Option<Path> {
        let el = self.el(n);
        let l = |v: &Option<LP>, b: f32| v.as_ref().map(|l| l.raw(b)).unwrap_or(0.0);
        let (w, h, d) = (e.vp.0, e.vp.1, e.diag());
        let pts = |close: bool| {
            let v = nums(self.c.dom.attr(n, "points").unwrap_or(""));
            let mut p = vec![];
            for c in v.chunks_exact(2) {
                p.push(if p.is_empty() { Seg::M(c[0], c[1]) } else { Seg::L(c[0], c[1]) })
            }
            if close && !p.is_empty() {
                p.push(Seg::Z)
            }
            p
        };
        Some(match el.name.as_str() {
            "path" => path(st.d.as_deref().unwrap_or("")),
            "rect" => {
                let (rw, rh) = (Self::sz(&st.width, w).unwrap_or(0.0), Self::sz(&st.height, h).unwrap_or(0.0));
                if rw <= 0.0 || rh <= 0.0 {
                    return Some(vec![]);
                }
                let (a, b) = (st.rx.as_ref().map(|v| v.raw(w)).filter(|v| *v >= 0.0), st.ry.as_ref().map(|v| v.raw(h)).filter(|v| *v >= 0.0));
                let (rx, ry) = match (a, b) {
                    (Some(a), Some(b)) => (a, b),
                    (Some(a), None) => (a, a),
                    (None, Some(b)) => (b, b),
                    _ => (0.0, 0.0),
                };
                let (rx, ry) = (rx.min(rw / 2.0), ry.min(rh / 2.0));
                let r = Rect::new(l(&st.x, w), l(&st.y, h), rw, rh);
                RRect { r, rad: if rx > 0.0 && ry > 0.0 { [(rx, ry); 4] } else { [(0.0, 0.0); 4] }, shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.path()
            }
            "circle" => {
                let r = l(&st.r, d);
                if r <= 0.0 {
                    return Some(vec![]);
                }
                ellipse(l(&st.cx, w), l(&st.cy, h), r, r)
            }
            "ellipse" => {
                let (a, b) = (st.rx.as_ref().map(|v| v.raw(w)), st.ry.as_ref().map(|v| v.raw(h)));
                let (rx, ry) = (a.or(b).unwrap_or(0.0), b.or(a).unwrap_or(0.0));
                if rx <= 0.0 || ry <= 0.0 {
                    return Some(vec![]);
                }
                ellipse(l(&st.cx, w), l(&st.cy, h), rx, ry)
            }
            "line" => {
                let g = |k: &str, b: f32| self.alen(n, k, st, b).unwrap_or(0.0);
                vec![Seg::M(g("x1", w), g("y1", h)), Seg::L(g("x2", w), g("y2", h))]
            }
            "polyline" => pts(false),
            "polygon" => pts(true),
            _ => return None,
        })
    }
    fn stroke_of(&self, n: NodeId, st: &Style, p: &Path, e: &Env) -> Option<Stroke> {
        let w = st.stroke_w.raw(e.diag());
        if w <= 0.0 {
            return None;
        }
        let mut k = 1.0;
        if let Some(v) = self.c.dom.attr(n, "pathLength").and_then(|v| nums(v).first().copied()).filter(|v| *v > 0.0) {
            k = path_len(p) / v
        }
        let flat = self.c.dom.attr(n, "pathLength").and_then(|v| nums(v).first().copied()) == Some(0.0);
        let mut d: Vec<f32> = st.dash.iter().map(|l| l.raw(e.diag()) * k).collect();
        if flat || d.iter().any(|v| *v < 0.0) || d.iter().sum::<f32>() <= 0.0 {
            d.clear()
        }
        if d.len() % 2 == 1 {
            let c = d.clone();
            d.extend(c)
        }
        Some(Stroke { w, cap: st.line_cap, join: st.line_join, miter: st.miter, dash: d, off: st.dash_off.raw(e.diag()) * k })
    }
    /// Bounding box in the space of the element (before its transform).
    pub fn bbox(&self, n: NodeId, st: &Rc<Style>, e: &Env, strk: bool) -> Option<Rect> {
        if st.display == Disp::None || self.depth.get() > 40 || !self.fits(n) && self.el(n).name != "clipPath" {
            return None;
        }
        self.depth.set(self.depth.get() + 1);
        let r = self.bbox2(n, st, e, strk);
        self.depth.set(self.depth.get() - 1);
        r
    }
    fn bbox2(&self, n: NodeId, st: &Rc<Style>, e: &Env, strk: bool) -> Option<Rect> {
        if let Some(p) = self.shape(n, st, e) {
            let b = bounds(&p)?;
            if strk && st.stroke != SvgPaint::None {
                if let Some(s) = self.stroke_of(n, st, &p, e) {
                    return uni(Some(b), bounds(&stroke(&p, &Stroke { dash: vec![], ..s }, 4.0)));
                }
            }
            return Some(b);
        }
        let all = |n: NodeId, st: &Rc<Style>, e: &Env| {
            let mut o = None;
            for c in self.kids(n) {
                let Some(s) = self.style(c, st, e) else { continue };
                if matches!(self.el(c).name.as_str(), "defs" | "clipPath" | "mask" | "marker" | "pattern" | "symbol" | "linearGradient" | "radialGradient" | "filter") {
                    continue;
                }
                if let Some(b) = self.bbox(c, &s, e, strk) {
                    o = uni(o, Some(map_rect(&b, &self.tf(c, &s, e))))
                }
            }
            o
        };
        match self.el(n).name.as_str() {
            "g" | "a" | "switch" | "clipPath" => all(n, st, e),
            "svg" | "symbol" => {
                let (r, t, e2) = self.viewport(n, st, e, None)?;
                let b = all(n, st, &e2)?;
                let b = map_rect(&b, &H::tr(r.x, r.y).mul(&t));
                Some(if st.ovx != Overflow::Visible { b.inter(&r) } else { b })
            }
            "use" => {
                let (x, y) = (st.x.as_ref().map(|v| v.raw(e.vp.0)).unwrap_or(0.0), st.y.as_ref().map(|v| v.raw(e.vp.1)).unwrap_or(0.0));
                let u = self.href(n)?.to_string();
                let b = self.at(&u, |s, k| {
                    let e2 = Env { inst: true, ..e.clone() };
                    s.copied(k, || {
                        let s2 = s.c.with_parent(k, None, st);
                        let b = s.bbox(k, &s2, &e2, strk)?;
                        Some(map_rect(&b, &s.tf(k, &s2, &e2)))
                    })
                })??;
                Some(b.off(x, y))
            }
            "text" => self.text(n, st, e).iter().fold(None, |a, r| uni(a, Some(r.bounds()))),
            "image" | "foreignObject" => {
                let r = Rect::new(st.x.as_ref().map(|v| v.raw(e.vp.0)).unwrap_or(0.0), st.y.as_ref().map(|v| v.raw(e.vp.1)).unwrap_or(0.0), Self::sz(&st.width, e.vp.0).unwrap_or(0.0), Self::sz(&st.height, e.vp.1).unwrap_or(0.0));
                if self.el(n).name == "image" { self.img_rect(n, st, e).or(Some(r)) } else { Some(r) }
            }
            _ => None,
        }
    }
    /// Viewport of a nested svg or a symbol.
    fn viewport(&self, n: NodeId, st: &Style, e: &Env, over: Option<(Option<f32>, Option<f32>)>) -> Option<(Rect, H, Env)> {
        let sym = self.el(n).name == "symbol";
        // Only the attributes give the size, not the CSS properties
        let (mut w, mut h) = (self.alen(n, "width", st, e.vp.0).unwrap_or(e.vp.0), self.alen(n, "height", st, e.vp.1).unwrap_or(e.vp.1));
        let (mut x, mut y) = (st.x.as_ref().map(|v| v.raw(e.vp.0)).unwrap_or(0.0), st.y.as_ref().map(|v| v.raw(e.vp.1)).unwrap_or(0.0));
        if sym {
            x = self.alen(n, "x", st, e.vp.0).unwrap_or(x);
            y = self.alen(n, "y", st, e.vp.1).unwrap_or(y)
        }
        if let Some(o) = over {
            w = o.0.unwrap_or(w);
            h = o.1.unwrap_or(h)
        }
        if w <= 0.0 || h <= 0.0 {
            return None;
        }
        let mut e2 = Env { vp: (w, h), vo: (0.0, 0.0), ..e.clone() };
        let mut t = H::ID;
        if let Some(b) = vbox(self.c.dom.attr(n, "viewBox")) {
            if b[2] == 0.0 || b[3] == 0.0 {
                return None;
            }
            t = par(self.c.dom.attr(n, "preserveAspectRatio"), b, w, h);
            if sym {
                if let Some(r) = self.refpt(n, "refX", "refY", st, b) {
                    t = H::tr(-t.at(r.0, r.1).0, -t.at(r.0, r.1).1).mul(&t)
                }
            }
            e2.vp = (b[2], b[3]);
            e2.vo = (b[0], b[1])
        }
        Some((Rect::new(x, y, w, h), t, e2))
    }
    fn refpt(&self, n: NodeId, kx: &str, ky: &str, st: &Style, b: [f32; 4]) -> Option<(f32, f32)> {
        let g = |k: &str, o: f32, l: f32| {
            self.c.dom.attr(n, k).map(|v| match v.trim() {
                "left" | "top" => o,
                "center" => o + l / 2.0,
                "right" | "bottom" => o + l,
                v => self.len(v, st, l).unwrap_or(0.0),
            })
        };
        let (x, y) = (g(kx, b[0], b[2]), g(ky, b[1], b[3]));
        if x.is_none() && y.is_none() { None } else { Some((x.unwrap_or(0.0), y.unwrap_or(0.0))) }
    }

    // ------------------------------------------------------------ an element
    pub fn node(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env) {
        if st.display == Disp::None || self.depth.get() > 60 || clip.empty() || !self.fits(n) {
            return;
        }
        let nm = self.el(n).name.as_str();
        if !matches!(nm, "g" | "a" | "switch" | "use" | "svg" | "path" | "rect" | "circle" | "ellipse" | "line" | "polyline" | "polygon" | "text" | "image" | "foreignObject") {
            return;
        }
        self.depth.set(self.depth.get() + 1);
        self.node2(out, n, st, m, clip, e);
        self.depth.set(self.depth.get() - 1)
    }
    fn node2(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env) {
        if st.display == Disp::Contents {
            match self.el(n).name.as_str() {
                "svg" | "g" | "a" | "switch" => self.children(out, n, st, m, clip, e),
                "use" => self.use_(out, n, st, m, clip, e),
                _ => {}
            }
            return;
        }
        let m = m.mul(&self.tf(n, st, e));
        if m.0.iter().any(|v| !v.is_finite()) || m.scale_of() == 0.0 {
            return;
        }
        let mk: Vec<&BgLayer> = st.mask.iter().filter(|l| l.image != Img::None).collect();
        let fx = !matches!(&*st.clip_path, ClipPath::None) || !mk.is_empty() || !st.filter.is_empty();
        let bb = if fx { self.bbox(n, st, e, false) } else { None };
        let mut k = clip.clone();
        let rf = |b: BoxRef| match b {
            BoxRef::Fill | BoxRef::Content | BoxRef::Padding => bb.unwrap_or_default(),
            BoxRef::View => Rect::new(0.0, 0.0, e.vp.0, e.vp.1),
            _ => self.bbox(n, st, e, true).unwrap_or_default(),
        };
        match &*st.clip_path {
            ClipPath::None => {}
            ClipPath::Url(u) => {
                if let Some(Some(c)) = self.at(u, |s, z| s.clip(z, &bb, &m, &k, e)) {
                    k = c
                }
            }
            ClipPath::Shape(s, b) => {
                let r = rf(*b);
                k = k.path(&m, &shape_path(s, &r, &r), shape_eo(s))
            }
            ClipPath::Box(b) => k = k.path(&m, &rect_path(&rf(*b)), false),
        }
        if k.empty() {
            return;
        }
        let op = if crate::paint::solid_on() { 1.0 } else { st.opacity };
        let group = op < 1.0 || !st.filter.is_empty() || !mk.is_empty() || st.blend != Blend::Normal || st.isolate == Isolation::Isolate || st.will_sc;
        if !group {
            return self.content(out, n, st, &m, &k, e);
        }
        let mut b = k.cut(out.bounds()).r;
        if b[0] >= b[2] || b[1] >= b[3] {
            return;
        }
        if !st.filter.is_empty() {
            b = [b[0] - 200, b[1] - 200, b[2] + 200, b[3] + 200]
        }
        let mut l = Layer::new(b);
        let all = Clip { r: b, m: None };
        self.content(&mut l, n, st, &m, &all, e);
        let mut taint = false;
        for f in st.filter.iter() {
            l = match f {
                Filter::Url(u) => {
                    let mut o = Some(l);
                    let r = self.at(u, |s, z| if s.c.dom.name(z) == "filter" { Some(crate::fx::run(s, z, o.take().unwrap(), taint, false, &m, &bb, e)) } else { None });
                    r.flatten().or(o).unwrap()
                }
                f => crate::fx::simple(l, f, &m),
            };
            taint |= matches!(f, Filter::Drop(_))
        }
        let mut acc = None;
        for g in mk.iter().rev() {
            let svg = if let Img::Url(u) = &g.image { self.at(u, |s, z| s.mask(z, &bb, &m, &all, e)) } else { None };
            if let Some(z) = svg {
                if let Some((z, lum)) = z {
                    crate::paint::mask_with(&mut acc, z, g.comp, g.lum.unwrap_or(lum))
                }
                continue;
            }
            let Some(p) = self.p.filter(|p| !matches!(&g.image, Img::Url(u) if p.res.image(u).is_none())) else { continue };
            let mut k = Layer::new(b);
            let area = if g.clip == BoxRef::NoClip { crate::paint::everywhere(&m, &l).unwrap_or_default() } else { rf(g.clip) };
            p.layer(&mut k, &m, &all, st, g, &rf(g.origin), [0.0; 4], [0.0; 4], Some(crate::stroke::RRect::rect(area)), &area, Blend::Normal);
            crate::paint::mask_with(&mut acc, k, g.comp, g.lum.unwrap_or(false))
        }
        if let Some(a) = acc {
            apply_mask(&mut l, &a, false)
        }
        out.compose(&l, &k, op, st.blend)
    }
    fn content(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env) {
        let vis = st.vis == Vis::Visible;
        match self.el(n).name.as_str() {
            "g" | "a" => self.children(out, n, st, m, clip, e),
            "switch" => {
                if let Some(c) = self.kids(n).into_iter().find(|c| self.fits(*c)) {
                    if let Some(s) = self.style(c, st, e) {
                        self.node(out, c, &s, m, clip, e)
                    }
                }
            }
            "svg" => self.nested(out, n, st, m, clip, e, None),
            "use" => self.use_(out, n, st, m, clip, e),
            "text" => {
                self.k.set(m.scale_of());
                let runs = self.text(n, st, e);
                let bb = runs.iter().fold(None, |a, r| uni(a, Some(r.bounds())));
                let mut a = 0;
                while a < runs.len() {
                    // Consecutive letters of the same style: a single decoration line
                    let r = &runs[a];
                    let mut b = a + 1;
                    let mut w = r.g.adv;
                    if !r.decos.is_empty() || !r.st.tshadow.is_empty() {
                        while let Some(q) = runs.get(b) {
                            let (o, p) = (r.m.at(w - r.g.xo, -r.g.yo), q.m.at(-q.g.xo, -q.g.yo));
                            if !Rc::ptr_eq(&q.st, &r.st) || q.on || (o.0 - p.0).abs() > 0.01 || (o.1 - p.1).abs() > 0.01 || q.m.0[..2] != r.m.0[..2] {
                                break;
                            }
                            w += q.g.adv;
                            b += 1
                        }
                    }
                    if r.st.vis == Vis::Visible {
                        for s in r.st.tshadow.iter().rev().filter(|s| !s.ink(&r.st).is_clear()) {
                            self.shade(out, &runs[a..b], w, s, &bb, m, clip, e)
                        }
                        self.deco(out, r, w, 0, &bb, m, clip, e);
                        self.deco(out, r, w, 1, &bb, m, clip, e);
                        for r in &runs[a..b] {
                            self.run(out, r, &bb, m, clip, e)
                        }
                        self.deco(out, r, w, 2, &bb, m, clip, e)
                    }
                    a = b
                }
            }
            "image" if vis => self.image(out, n, st, m, clip, e),
            "foreignObject" => self.foreign(out, n, st, m, clip, e),
            _ => {
                if !vis {
                    return;
                }
                let Some(p) = self.shape(n, st, e) else { return };
                if p.is_empty() {
                    return;
                }
                let bb = bounds(&p);
                for k in st.paint_order {
                    match k {
                        0 => self.fill(out, &p, st, &bb, m, clip, e),
                        1 => {
                            if let Some(s) = self.stroke_of(n, st, &p, e) {
                                self.strok(out, &p, &s, st, &bb, m, clip, e)
                            }
                        }
                        _ => {
                            if matches!(self.el(n).name.as_str(), "path" | "line" | "polyline" | "polygon") {
                                self.markers(out, n, &p, st, &bb, m, clip, e)
                            }
                        }
                    }
                }
            }
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn fill(&self, out: &mut Layer, p: &Path, st: &Rc<Style>, bb: &Option<Rect>, m: &H, clip: &Clip, e: &Env) {
        let pt = self.server(&st.fill, st, st.fill_op, bb, m, e);
        match &pt {
            Pt::None | Pt::Bad => {}
            Pt::Solid(c) => out.fill(m, p, st.fill_even, clip, &crate::raster::solid(c), Blend::Normal),
            Pt::Sh(s) => out.fill(m, p, st.fill_even, clip, &Paint::Sh(&**s), Blend::Normal),
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn strok(&self, out: &mut Layer, p: &Path, s: &Stroke, st: &Rc<Style>, bb: &Option<Rect>, m: &H, clip: &Clip, e: &Env) {
        let pt = self.server(&st.stroke, st, st.stroke_op, bb, m, e);
        let paint = match &pt {
            Pt::None | Pt::Bad => return,
            Pt::Solid(c) => crate::raster::solid(c),
            Pt::Sh(s) => Paint::Sh(&**s),
        };
        if st.vec_effect {
            let Some(hi) = e.host.inv() else { return };
            out.stroke(&e.host, &map(p, &hi.mul(m)), s, clip, &paint, Blend::Normal)
        } else {
            out.stroke(m, p, s, clip, &paint, Blend::Normal)
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn nested(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env, over: Option<(Option<f32>, Option<f32>)>) {
        let Some((r, t, e2)) = self.viewport(n, st, e, over) else { return };
        let mut c = clip.clone();
        if st.ovx != Overflow::Visible || st.ovy != Overflow::Visible {
            c = c.rect(m, &r)
        }
        self.children(out, n, st, &m.mul(&H::tr(r.x, r.y)).mul(&t), &c, &e2)
    }
    fn use_(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env) {
        let Some(u) = self.href(n) else { return };
        let (x, y) = (st.x.as_ref().map(|v| v.raw(e.vp.0)).unwrap_or(0.0), st.y.as_ref().map(|v| v.raw(e.vp.1)).unwrap_or(0.0));
        let m = m.mul(&H::tr(x, y));
        let over = (self.alen(n, "width", st, e.vp.0), self.alen(n, "height", st, e.vp.1));
        let ctx = Rc::new(Ctx { st: st.clone(), bb: self.bbox(n, st, e, false).map(|b| b.off(-x, -y)), m, up: e.ctx.clone() });
        self.at(u, |s, k| {
            // An element cannot contain itself
            if std::ptr::eq(s.c, self.c) {
                let mut p = Some(n);
                while let Some(q) = p {
                    if q == k {
                        return;
                    }
                    p = s.c.dom.parent(q)
                }
            }
            let e2 = Env { inst: true, ctx: Some(ctx), ..e.clone() };
            let Some(el) = s.c.dom.elem(k).filter(|e| e.ns == Ns::Svg) else { return };
            let old = s.c.cut.replace(Some(k));
            let _back = Back(&s.c.cut, old);
            let st2 = s.c.with_parent(k, None, st);
            if matches!(el.name.as_str(), "svg" | "symbol") {
                if st2.display == Disp::None {
                    return;
                }
                let m = m.mul(&s.tf(k, &st2, &e2));
                if st2.opacity < 1.0 {
                    let mut l = Layer::new(clip.cut(out.bounds()).r);
                    let c = Clip { r: l.bounds(), m: None };
                    s.nested(&mut l, k, &st2, &m, &c, &e2, Some(over));
                    out.compose(&l, clip, st2.opacity, st2.blend)
                } else {
                    s.nested(out, k, &st2, &m, clip, &e2, Some(over))
                }
            } else {
                s.node(out, k, &st2, &m, clip, &e2)
            }
        });
    }
    fn img_rect(&self, n: NodeId, st: &Style, e: &Env) -> Option<Rect> {
        let (x, y) = (st.x.as_ref().map(|v| v.raw(e.vp.0)).unwrap_or(0.0), st.y.as_ref().map(|v| v.raw(e.vp.1)).unwrap_or(0.0));
        let (w, h) = (Self::sz(&st.width, e.vp.0), Self::sz(&st.height, e.vp.1));
        if let (Some(w), Some(h)) = (w, h) {
            return Some(Rect::new(x, y, w, h));
        }
        let i = self.res.image(&join(&self.c.url, self.href(n)?.trim()))?;
        let (iw, ih, ir) = match &*i {
            Image::Bitmap(b) => (Some(b.w as f32), Some(b.h as f32), Some(b.w as f32 / b.h.max(1) as f32)),
            Image::Svg(d) => d.size(),
        };
        let ir = ir.or(iw.zip(ih).map(|x| x.0 / x.1));
        let (w, h) = match (w, h) {
            (Some(w), _) => (w, ir.map(|r| w / r).or(ih).unwrap_or(150.0)),
            (_, Some(h)) => (ir.map(|r| h * r).or(iw).unwrap_or(300.0), h),
            _ => match (iw, ih, ir) {
                (Some(w), Some(h), _) => (w, h),
                (Some(w), _, Some(r)) => (w, w / r),
                (_, Some(h), Some(r)) => (h * r, h),
                (_, _, Some(r)) => if r > 2.0 { (300.0, 300.0 / r) } else { (150.0 * r, 150.0) },
                _ => (300.0, 150.0),
            },
        };
        Some(Rect::new(x, y, w, h))
    }
    fn image(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env) {
        let Some(r) = self.img_rect(n, st, e).filter(|r| !r.empty()) else { return };
        let Some(u) = self.href(n) else { return };
        let u = join(&self.c.url, u.trim());
        let Some(i) = self.res.image(&u) else { return };
        let a = self.c.dom.attr(n, "preserveAspectRatio");
        let clip = if st.ovx != Overflow::Visible { clip.rect(m, &r) } else { clip.clone() };
        self.draw_image(&i, a, &r, m, out, &clip, st)
    }
    fn foreign(&self, out: &mut Layer, n: NodeId, st: &Rc<Style>, m: &H, clip: &Clip, e: &Env) {
        let Some(r) = self.bbox(n, st, e, false).filter(|r| !r.empty()) else { return };
        let m = m.mul(&H::tr(r.x, r.y));
        let k = if st.ovx != Overflow::Visible { clip.rect(&m, &Rect::new(0.0, 0.0, r.w, r.h)) } else { clip.clone() };
        let b = crate::boxes::Builder::new(self.c, self.res, self.depth.get());
        let Some(root) = b.foreign(n, st, r.w, r.h) else { return };
        let mut l = crate::layout::L::new(self.c, r.w, r.h);
        l.res = Some(self.res);
        let (x, y, f) = l.root(&root, r.w, r.h);
        let p = Painter::new(&l, self.res, self.g, &root, self.depth.get());
        if !st.backdrop.is_empty() {
            if let Some((l, c)) = p.backdrop(out, None, st, &Rect::new(0.0, 0.0, r.w, r.h), &m, &k) {
                out.compose(&l, &c, 1.0, Blend::Normal)
            }
        }
        p.page(out, &f, x, y, &m, &k)
    }

    // ------------------------------------------------------------ paints
    fn server(&self, p: &SvgPaint, st: &Rc<Style>, op: f32, bb: &Option<Rect>, m: &H, e: &Env) -> Pt {
        // Outline of a layer mask: everything painted is painted in full
        let flat = crate::paint::solid_on();
        if flat && matches!(p, SvgPaint::Url(..)) {
            return Pt::Solid(Color::BLACK);
        }
        let solid = |c: &Color| {
            if flat && !c.is_clear() {
                return Pt::Solid(Color::BLACK);
            }
            let c = alpha(c, op);
            if c.is_clear() { Pt::None } else { Pt::Solid(c) }
        };
        match p {
            SvgPaint::None => Pt::None,
            SvgPaint::Color(c) => solid(if tile::is_cur(c) { &st.color } else { c }),
            SvgPaint::Current => solid(&st.color),
            // currentcolor is read on the painted element
            SvgPaint::Context(f) if e.ctx.as_ref().is_some_and(|c| matches!(if *f { &c.st.fill } else { &c.st.stroke }, SvgPaint::Current)) => solid(&st.color),
            SvgPaint::Context(f) => match &e.ctx {
                None => Pt::None,
                Some(c) => {
                    let e2 = Env { ctx: c.up.clone(), ..e.clone() };
                    self.server(if *f { &c.st.fill } else { &c.st.stroke }, &c.st, op, &c.bb, &c.m, &e2)
                }
            },
            SvgPaint::Url(u, fb) => {
                let r = self.at(u, |s, n| match s.c.dom.name(n) {
                    "linearGradient" | "radialGradient" => Some(s.grad(n, op, bb, m, e)),
                    "pattern" => Some(s.pattern(n, op, bb, m, e)),
                    _ => None,
                });
                match r.flatten() {
                    Some(p) if !matches!(p, Pt::Bad) => p,
                    _ => fb.as_ref().map(|c| solid(if tile::is_cur(c) { &st.color } else { c })).unwrap_or(Pt::None),
                }
            }
        }
    }
    /// Chain of elements linked by href.
    fn chain(&self, n: NodeId) -> Vec<NodeId> {
        let mut v = vec![n];
        while let Some(k) = self.href(*v.last().unwrap()).and_then(|h| h.trim().strip_prefix('#')).and_then(|i| self.c.dom.by_id(i)) {
            if v.contains(&k) || v.len() > 30 {
                break;
            }
            v.push(k)
        }
        v
    }
    fn grad(&self, n: NodeId, op: f32, bb: &Option<Rect>, m: &H, e: &Env) -> Pt {
        let ch = self.chain(n);
        let ch: Vec<NodeId> = ch.into_iter().filter(|c| self.c.dom.name(*c).ends_with("Gradient")).collect();
        let a = |k: &str| ch.iter().find_map(|c| self.c.dom.attr(*c, k));
        let user = a("gradientUnits") == Some("userSpaceOnUse");
        let Some(st) = self.c.styles[n].clone() else { return Pt::None };
        let mut stops: Vec<(f32, Color)> = vec![];
        if let Some(h) = ch.iter().find(|c| self.kids(**c).iter().any(|k| self.c.dom.name(*k) == "stop")) {
            for k in self.kids(*h) {
                if self.c.dom.name(k) != "stop" {
                    continue;
                }
                let Some(s) = &self.c.styles[k] else { continue };
                let o = self.c.dom.attr(k, "offset").unwrap_or("0").trim();
                let v = nums(o).first().copied().unwrap_or(0.0) / if o.ends_with('%') { 100.0 } else { 1.0 };
                let v = v.clamp(0.0, 1.0).max(stops.last().map(|s: &(f32, Color)| s.0).unwrap_or(0.0));
                let c = if tile::is_cur(&s.stop_color) { s.color } else { s.stop_color };
                stops.push((v, alpha(&c, s.stop_op)))
            }
        }
        if stops.is_empty() {
            return Pt::None;
        }
        let last = stops[stops.len() - 1].1;
        if stops.len() == 1 {
            return Pt::Solid(alpha(&last, op));
        }
        let (bw, bh) = if user { e.vp } else { (1.0, 1.0) };
        let num = |k: &str, d: f32, b: f32| -> f32 {
            match a(k) {
                None => d * b,
                Some(v) => self.len(v, &st, b).unwrap_or(d * b),
            }
        };
        let mut t = *m;
        if !user {
            let Some(b) = bb.filter(|b| b.w > 0.0 && b.h > 0.0) else { return Pt::None };
            t = t.mul(&H::new(b.w, 0.0, 0.0, b.h, b.x, b.y))
        }
        if let Some(c) = ch.iter().find(|c| self.c.styles[**c].as_ref().is_some_and(|s| s.has_transform())) {
            t = t.mul(&self.tf_in(self.c.styles[*c].as_ref().unwrap(), &Rect::new(0.0, 0.0, bw, bh), e))
        }
        let spread = match a("spreadMethod") {
            Some("repeat") => 1,
            Some("reflect") => 2,
            _ => 0,
        };
        let Some(inv) = t.inv() else { return Pt::Bad };
        let sp = if st.ci_linear { crate::color::Sp::SrgbLinear } else { crate::color::Sp::Legacy };
        // Gradient: first colour extended before, last one after
        let s = tile::ramp(&stops, sp, crate::color::Hue::Shorter);
        let mk = |k: GK, rad: Option<[f32; 6]>| Pt::Sh(Box::new(GSh { inv, g: GradF { k, s: s.clone(), rep: false }, rad, spread, op }));
        if self.c.dom.name(n) == "linearGradient" {
            let (x1, y1, x2, y2) = (num("x1", 0.0, bw), num("y1", 0.0, bh), num("x2", 1.0, bw), num("y2", 0.0, bh));
            let (dx, dy) = (x2 - x1, y2 - y1);
            let l = dx * dx + dy * dy;
            if l == 0.0 {
                return Pt::Solid(alpha(&last, op));
            }
            mk(GK::Lin(dx / l, dy / l, -(x1 * dx + y1 * dy) / l), None)
        } else {
            let d = if user { e.diag() } else { 1.0 };
            let (cx, cy, r, fr) = (num("cx", 0.5, bw), num("cy", 0.5, bh), num("r", 0.5, d), num("fr", 0.0, d).max(0.0));
            let fx = if a("fx").is_some() { num("fx", 0.5, bw) } else { cx };
            let fy = if a("fy").is_some() { num("fy", 0.5, bh) } else { cy };
            if r <= 0.0 || r == fr && fx == cx && fy == cy {
                return Pt::Solid(alpha(&last, op));
            }
            mk(GK::Lin(0.0, 0.0, 0.0), Some([cx, cy, r, fx, fy, fr]))
        }
    }
    fn pattern(&self, n: NodeId, op: f32, bb: &Option<Rect>, m: &H, e: &Env) -> Pt {
        if self.depth.get() > 30 {
            return Pt::None;
        }
        let ch = self.chain(n);
        let a = |k: &str| ch.iter().find_map(|c| self.c.dom.attr(*c, k));
        let user = a("patternUnits") == Some("userSpaceOnUse");
        let Some(st) = self.c.styles[n].clone() else { return Pt::None };
        let Some(src) = ch.iter().copied().find(|c| !self.kids(*c).is_empty()) else { return Pt::None };
        let b = bb.unwrap_or_default();
        let g = |k: &str, user_b: f32| -> f32 { a(k).and_then(|v| self.len(v, &st, if user { user_b } else { 1.0 })).unwrap_or(0.0) };
        let mut r = Rect::new(g("x", e.vp.0), g("y", e.vp.1), g("width", e.vp.0), g("height", e.vp.1));
        if !user {
            if b.w <= 0.0 || b.h <= 0.0 {
                return Pt::None;
            }
            r = Rect::new(b.x + r.x * b.w, b.y + r.y * b.h, r.w * b.w, r.h * b.h)
        }
        if r.empty() {
            return Pt::None;
        }
        let mut t = *m;
        if let Some(c) = ch.iter().find(|c| self.c.styles[**c].as_ref().is_some_and(|s| s.has_transform())) {
            t = t.mul(&self.tf_in(self.c.styles[*c].as_ref().unwrap(), &Rect::new(0.0, 0.0, e.vp.0, e.vp.1), e))
        }
        let v = &t.0;
        let (sx, sy) = ((v[0] * v[0] + v[3] * v[3]).sqrt(), (v[1] * v[1] + v[4] * v[4]).sqrt());
        let Some(inv) = t.inv() else { return Pt::Bad };
        let px = |l: f32, s: f32| ((l * s - 0.001).ceil().clamp(1.0, 3000.0)) as i32;
        let (pw, ph) = (px(r.w, sx), px(r.h, sy));
        let k = H::sc(pw as f32 / r.w, ph as f32 / r.h);
        let mut e2 = Env { inst: false, ctx: e.ctx.clone(), ..e.clone() };
        // The content starts from the corner of the tile
        let mut cm = k;
        if let Some(vb) = vbox(a("viewBox")) {
            if vb[2] == 0.0 || vb[3] == 0.0 {
                return Pt::None;
            }
            cm = cm.mul(&par(a("preserveAspectRatio"), vb, r.w, r.h));
            e2.vp = (vb[2], vb[3])
        } else if a("patternContentUnits") == Some("objectBoundingBox") {
            cm = cm.mul(&H::sc(b.w, b.h))
        }
        let mut l = Layer::new([0, 0, pw, ph]);
        let c = Clip { r: l.bounds(), m: None };
        self.depth.set(self.depth.get() + 5);
        let ss = self.c.styles[src].clone().unwrap_or(st.clone());
        // What sticks out of the tile is cut
        self.children(&mut l, src, &ss, &cm, &c, &e2);
        self.depth.set(self.depth.get() - 5);
        let near = t.axis() && ((r.w * sx) - pw as f32).abs() < 0.01 && ((r.h * sy) - ph as f32).abs() < 0.01 && t.at(r.x, r.y).0.fract() == 0.0 && t.at(r.x, r.y).1.fract() == 0.0;
        let b = std::sync::Arc::new(l.bitmap());
        Pt::Sh(Box::new(OpSh { t: Tile { src: tile::Src::Bmp(b, pw as f32 / r.w, ph as f32 / r.h, near), inv, x: r.x, y: r.y, w: r.w, h: r.h, sx: Some(r.w), sy: Some(r.h) }, op: (op * 255.0).round() as u32 }))
    }

    // ------------------------------------------------------------ markers
    #[allow(clippy::too_many_arguments)]
    fn markers(&self, out: &mut Layer, n: NodeId, p: &Path, st: &Rc<Style>, bb: &Option<Rect>, m: &H, clip: &Clip, e: &Env) {
        if st.marker.iter().all(|x| x.is_none()) {
            return;
        }
        // Vertices: position, arrival direction, departure direction
        type D = Option<(f32, f32)>;
        let mut v: Vec<(f32, f32, D, D)> = vec![];
        let (mut cur, mut s) = ((0f32, 0f32), 0usize);
        let dir = |a: (f32, f32), b: (f32, f32)| -> D { if a == b { None } else { Some((b.0 - a.0, b.1 - a.1)) } };
        let mut inner = Some(vec![]);
        let full = if self.el(n).name == "path" { path_with(st.d.as_deref().unwrap_or(""), &mut inner) } else { p.clone() };
        let inner = inner.unwrap_or_default();
        // An arc made of several curves only counts as one segment
        let mut held: Vec<(f32, f32)> = vec![];
        for (i, g) in full.iter().enumerate() {
            let mut pts: Vec<(f32, f32)> = match *g {
                Seg::M(x, y) => {
                    s = v.len();
                    v.push((x, y, None, None));
                    cur = (x, y);
                    continue;
                }
                Seg::L(x, y) => vec![(x, y)],
                Seg::Q(a, b, x, y) | Seg::K(a, b, _, x, y) => vec![(a, b), (x, y)],
                Seg::C(a, b, c, d, x, y) => vec![(a, b), (c, d), (x, y)],
                Seg::Z => vec![(v[s].0, v[s].1)],
            };
            if !held.is_empty() {
                pts.splice(0..0, held.drain(..));
            }
            if inner.contains(&i) {
                held = pts;
                continue;
            }
            let end = *pts.last().unwrap();
            let od = pts.iter().find_map(|q| dir(cur, *q));
            let mut all = vec![cur];
            all.extend(&pts);
            let id = all.iter().rev().skip(1).find_map(|q| dir(*q, end));
            if let Some(l) = v.last_mut() {
                l.3 = od
            }
            v.push((end.0, end.1, id, None));
            if matches!(g, Seg::Z) {
                let o = v[s].3;
                let n = v.len() - 1;
                v[n].3 = o;
                v[s].2 = id;
                s = n
            }
            cur = end
        }
        let n = v.len();
        let mut sw = st.stroke_w.raw(e.diag());
        if st.vec_effect {
            sw *= e.host.scale_of() / m.scale_of().max(1e-6)
        }
        let ctx = Rc::new(Ctx { st: st.clone(), bb: *bb, m: *m, up: e.ctx.clone() });
        for (i, q) in v.iter().enumerate() {
            let an = |d: &D| d.map(|d| d.1.atan2_(d.0));
            let a = match (an(&q.2), an(&q.3)) {
                (Some(a), Some(b)) => {
                    use std::f32::consts::PI;
                    let mut d = b - a;
                    if d > PI - 1e-4 {
                        d -= 2.0 * PI
                    } else if d < -PI - 1e-4 {
                        d += 2.0 * PI
                    }
                    a + d / 2.0
                }
                (a, b) => a.or(b).unwrap_or(0.0),
            }
            .to_degrees();
            let mut one = |k: usize| {
                if let Some(u) = &st.marker[k] {
                    self.at(u, |s, z| if s.c.dom.name(z) == "marker" { s.marker(out, z, q.0, q.1, a, sw, k == 0, m, clip, e, &ctx) });
                }
            };
            if i == 0 {
                one(0)
            }
            if i > 0 && i + 1 < n {
                one(1)
            }
            if i + 1 == n {
                one(2)
            }
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn marker(&self, out: &mut Layer, n: NodeId, x: f32, y: f32, a: f32, sw: f32, start: bool, m: &H, clip: &Clip, e: &Env, ctx: &Rc<Ctx>) {
        if self.depth.get() > 20 {
            return;
        }
        let Some(st) = self.c.styles[n].clone() else { return };
        let (w, h) = (self.alen(n, "markerWidth", &st, e.vp.0).unwrap_or(3.0), self.alen(n, "markerHeight", &st, e.vp.1).unwrap_or(3.0));
        if w <= 0.0 || h <= 0.0 {
            return;
        }
        let at = |k: &str| self.c.dom.attr(n, k);
        let a = match at("orient").map(|s| s.trim()) {
            Some("auto") => a,
            Some("auto-start-reverse") => if start { a + 180.0 } else { a },
            Some(v) => {
                let k = nums(v).first().copied().unwrap_or(0.0);
                if v.ends_with("grad") { k * 0.9 } else if v.ends_with("rad") { k.to_degrees() } else if v.ends_with("turn") { k * 360.0 } else { k }
            }
            None => 0.0,
        };
        let mut t = m.mul(&H::tr(x, y)).mul(&M4::rotate(0.0, 0.0, 1.0, a).h());
        if at("markerUnits") != Some("userSpaceOnUse") {
            t = t.mul(&H::sc(sw, sw))
        }
        let mut e2 = Env { vp: (w, h), vo: (0.0, 0.0), inst: false, host: e.host, ctx: Some(ctx.clone()) };
        let vb = vbox(at("viewBox"));
        let mut k = H::ID;
        if let Some(b) = vb {
            if b[2] == 0.0 || b[3] == 0.0 {
                return;
            }
            k = par(at("preserveAspectRatio"), b, w, h);
            e2.vp = (b[2], b[3])
        }
        let r = self.refpt(n, "refX", "refY", &st, vb.unwrap_or([0.0, 0.0, w, h])).unwrap_or((0.0, 0.0));
        let o = k.at(r.0, r.1);
        t = t.mul(&H::tr(-o.0, -o.1));
        let c = if st.ovx != Overflow::Visible { clip.rect(&t, &Rect::new(0.0, 0.0, w, h)) } else { clip.clone() };
        let t = t.mul(&k);
        self.depth.set(self.depth.get() + 10);
        if st.opacity < 1.0 {
            let mut l = Layer::new(c.cut(out.bounds()).r);
            let cc = Clip { r: l.bounds(), m: None };
            self.children(&mut l, n, &st, &t, &cc, &e2);
            out.compose(&l, &c, st.opacity, Blend::Normal)
        } else {
            self.children(out, n, &st, &t, &c, &e2)
        }
        self.depth.set(self.depth.get() - 10)
    }

    // ------------------------------------------------------------ clip and mask
    fn clip(&self, n: NodeId, bb: &Option<Rect>, m: &H, c: &Clip, e: &Env) -> Option<Clip> {
        if self.c.dom.name(n) != "clipPath" {
            return None;
        }
        if self.depth.get() > 30 {
            return Some(c.clone());
        }
        self.depth.set(self.depth.get() + 3);
        let r = self.clip2(n, bb, m, c, e);
        self.depth.set(self.depth.get() - 3);
        Some(r)
    }
    fn clip2(&self, n: NodeId, bb: &Option<Rect>, m: &H, c: &Clip, e: &Env) -> Clip {
        let none = Clip { r: [0; 4], m: None };
        let Some(st) = self.c.styles[n].clone() else { return none };
        let e = &Env { inst: false, ..e.clone() };
        let mut c = c.clone();
        if let ClipPath::Url(u) = &*st.clip_path {
            if let Some(Some(k)) = self.at(u, |s, z| s.clip(z, bb, m, &c, e)) {
                c = k
            }
        }
        let mut t = m.mul(&self.tf_in(&st, &Rect::new(0.0, 0.0, e.vp.0, e.vp.1), e));
        if self.c.dom.attr(n, "clipPathUnits") == Some("objectBoundingBox") {
            let Some(b) = bb else { return none };
            t = t.mul(&H::new(b.w, 0.0, 0.0, b.h, b.x, b.y))
        }
        if c.empty() {
            return none;
        }
        // Shapes to join
        let mut one: Vec<(Path, H, bool, Clip)> = vec![];
        let mut txt: Vec<(Vec<Run>, H, Clip)> = vec![];
        for k in self.kids(n) {
            let Some(s) = self.style(k, &st, e) else { continue };
            self.clip_kid(k, &s, &t, &c, e, &mut one, &mut txt)
        }
        if one.is_empty() && txt.is_empty() {
            return none;
        }
        if one.len() == 1 && txt.is_empty() {
            let (p, t, eo, k) = one.pop().unwrap();
            return k.path(&t, &p, eo);
        }
        let mut l = Layer::new(c.r);
        let ink = Paint::Solid([0, 0, 0, 255]);
        for (p, t, eo, k) in &one {
            l.fill(t, p, *eo, k, &ink, Blend::Normal)
        }
        for (v, t, k) in &txt {
            for r in v.iter().filter(|r| r.st.vis == Vis::Visible) {
                self.g.glyph(&mut l, &t.mul(&r.m), &r.g.font, r.g.id, 0.0, 0.0, k, &ink, &Color::BLACK, Blend::Normal)
            }
        }
        let a = l.px.chunks_exact(4).map(|p| p[3]).collect();
        c.with(Rc::new(Mask { x: l.x, y: l.y, w: l.w, h: l.h, a }))
    }
    #[allow(clippy::too_many_arguments)]
    fn clip_kid(&self, n: NodeId, st: &Rc<Style>, t: &H, c: &Clip, e: &Env, one: &mut Vec<(Path, H, bool, Clip)>, txt: &mut Vec<(Vec<Run>, H, Clip)>) {
        if st.display == Disp::None || !self.fits(n) {
            return;
        }
        let nm = self.el(n).name.as_str();
        let t = t.mul(&self.tf(n, st, e));
        let mut c = c.clone();
        match &*st.clip_path {
            ClipPath::Url(u) => {
                let bb = self.bbox(n, st, e, false);
                if let Some(Some(k)) = self.at(u, |s, z| s.clip(z, &bb, &t, &c, e)) {
                    c = k
                }
            }
            ClipPath::Shape(s, _) => {
                let r = self.bbox(n, st, e, true).unwrap_or_default();
                c = c.path(&t, &shape_path(s, &r, &r), shape_eo(s))
            }
            _ => {}
        }
        if c.empty() {
            return;
        }
        if nm == "text" {
            txt.push((self.text(n, st, e), t, c));
        } else if nm == "use" {
            let (x, y) = (st.x.as_ref().map(|v| v.raw(e.vp.0)).unwrap_or(0.0), st.y.as_ref().map(|v| v.raw(e.vp.1)).unwrap_or(0.0));
            let Some(u) = self.href(n) else { return };
            let t = t.mul(&H::tr(x, y));
            self.at(u, |s, k| {
                let nm = s.c.dom.name(k);
                if nm != "use" && !matches!(nm, "g" | "svg" | "symbol") && s.c.dom.elem(k).is_some_and(|e| e.ns == Ns::Svg) {
                    s.copied(k, || {
                        let st2 = s.c.with_parent(k, None, st);
                        s.clip_kid(k, &st2, &t, &c, &Env { inst: true, ..e.clone() }, one, txt)
                    })
                }
            });
        } else if let Some(p) = self.shape(n, st, e) {
            if st.vis == Vis::Visible && !p.is_empty() {
                one.push((p, t, st.clip_even, c))
            }
        }
    }
    fn region(&self, n: NodeId, st: &Style, units: &str, bb: &Option<Rect>, e: &Env) -> Option<Rect> {
        let user = self.c.dom.attr(n, units) == Some("userSpaceOnUse");
        let (w, h) = if user { e.vp } else { (1.0, 1.0) };
        let g = |k: &str, d: f32, b: f32| self.alen(n, k, st, b).unwrap_or(d * b);
        let r = Rect::new(g("x", -0.1, w), g("y", -0.1, h), g("width", 1.2, w), g("height", 1.2, h));
        if user {
            return Some(r);
        }
        let b = (*bb)?;
        Some(Rect::new(b.x + r.x * b.w, b.y + r.y * b.h, r.w * b.w, r.h * b.h))
    }
    pub fn filter_region(&self, n: NodeId, st: &Style, bb: &Option<Rect>, e: &Env) -> Option<Rect> {
        self.region(n, st, "filterUnits", bb, e)
    }
    fn mask(&self, n: NodeId, bb: &Option<Rect>, m: &H, c: &Clip, e: &Env) -> Option<(Layer, bool)> {
        if self.c.dom.name(n) != "mask" || self.depth.get() > 30 {
            return None;
        }
        let st = self.c.styles[n].clone()?;
        let mut l = Layer::new(c.r);
        let lum = st.mask_lum;
        let Some(r) = self.region(n, &st, "maskUnits", bb, e).filter(|r| !r.empty()) else { return Some((l, lum)) };
        let all = Clip { r: l.bounds(), m: None };
        let mut k = all.rect(m, &r);
        if let ClipPath::Url(u) = &*st.clip_path {
            if let Some(Some(z)) = self.at(u, |s, z| s.clip(z, bb, m, &k, e)) {
                k = z
            }
        }
        let mut t = *m;
        if self.c.dom.attr(n, "maskContentUnits") == Some("objectBoundingBox") {
            let Some(b) = bb else { return Some((l, lum)) };
            t = t.mul(&H::new(b.w, 0.0, 0.0, b.h, b.x, b.y))
        }
        self.depth.set(self.depth.get() + 5);
        self.children(&mut l, n, &st, &t, &k, &Env { inst: false, ..e.clone() });
        // A mask can itself be masked
        for g in st.mask.iter() {
            if let Img::Url(u) = &g.image {
                if let Some(Some((z, lu))) = self.at(u, |s, z| s.mask(z, bb, m, &all, e)) {
                    apply_mask(&mut l, &z, g.lum.unwrap_or(lu))
                }
            }
        }
        self.depth.set(self.depth.get() - 5);
        if st.ci_linear {
            crate::fx::to_linear(&mut l)
        }
        Some((l, lum))
    }

    // ------------------------------------------------------------ text
    #[allow(clippy::too_many_arguments)]
    fn run(&self, out: &mut Layer, r: &Run, bb: &Option<Rect>, m: &H, clip: &Clip, e: &Env) {
        let t = m.mul(&r.m);
        let st = &r.st;
        for k in st.paint_order {
            match k {
                0 => {
                    let p = self.server(&st.fill, st, st.fill_op, bb, m, e);
                    let (c, q) = match &p {
                        Pt::None | Pt::Bad => continue,
                        Pt::Solid(c) => (*c, Paint::Solid(pm(c))),
                        Pt::Sh(s) => (st.color, Paint::Sh(&**s)),
                    };
                    self.g.glyph(out, &t, &r.g.font, r.g.id, 0.0, 0.0, clip, &q, &c, Blend::Normal)
                }
                1 => {
                    let w = st.stroke_w.raw(e.diag());
                    if st.stroke == SvgPaint::None || w <= 0.0 {
                        continue;
                    }
                    let p = map(&text::outline(&r.g.font, r.g.id), &r.m);
                    let s = Stroke { w, cap: st.line_cap, join: st.line_join, miter: st.miter, dash: st.dash.iter().map(|l| l.raw(e.diag())).collect(), off: st.dash_off.raw(e.diag()) };
                    self.strok(out, &p, &s, st, bb, m, clip, e)
                }
                _ => {}
            }
        }
    }
    /// Shadow of a run of letters: the same strokes in a single colour, shifted then blurred.
    #[allow(clippy::too_many_arguments)]
    fn shade(&self, out: &mut Layer, runs: &[Run], w: f32, s: &Shadow, bb: &Option<Rect>, m: &H, clip: &Clip, e: &Env) {
        let c = s.ink(&runs[0].st);
        let dark = |st: &Rc<Style>| {
            let mut n = (**st).clone();
            let one = |p: &SvgPaint| if *p == SvgPaint::None { SvgPaint::None } else { SvgPaint::Color(c) };
            let (f, k) = (one(&n.fill), one(&n.stroke));
            n.fill = f;
            n.stroke = k;
            n.fill_op = 1.0;
            n.stroke_op = 1.0;
            n.deco.color = n.deco.color.map(|_| c);
            Rc::new(n)
        };
        let (st, decos) = (dark(&runs[0].st), Rc::new(runs[0].decos.iter().map(dark).collect::<Vec<_>>()));
        let v: Vec<Run> = runs.iter().map(|r| Run { st: st.clone(), decos: decos.clone(), ..r.clone() }).collect();
        let m = m.mul(&H::tr(s.x, s.y));
        let draw = |l: &mut Layer, k: &Clip| {
            self.deco(l, &v[0], w, 0, bb, &m, k, e);
            self.deco(l, &v[0], w, 1, bb, &m, k, e);
            v.iter().for_each(|r| self.run(l, r, bb, &m, k, e));
            self.deco(l, &v[0], w, 2, bb, &m, k, e)
        };
        let sg = s.blur / 2.0 * m.scale_of();
        if sg <= 0.0 {
            return draw(out, clip);
        }
        let (c, x) = (clip.cut(out.bounds()).r, (sg * 3.0).ceil() as i32 + 2);
        let Some(b) = v.iter().fold(None, |a, r| uni(a, Some(r.bounds()))) else { return };
        let b = map_rect(&b, &m).grow((st.stroke_w.raw(e.diag()) * st.miter.max(1.0) + st.font_size) * m.scale_of());
        let b = [(c[0] - x).max(b.x as i32), (c[1] - x).max(b.y as i32), (c[2] + x).min(b.r() as i32 + 1), (c[3] + x).min(b.b() as i32 + 1)];
        if c[0] >= c[2] || c[1] >= c[3] || b[0] >= b[2] || b[1] >= b[3] {
            return;
        }
        let mut l = Layer::new(b);
        draw(&mut l, &Clip { r: b, m: None });
        out.compose(&crate::raster::blur_layer(&l, sg, sg), clip, 1.0, Blend::Normal)
    }
    /// Decoration lines (0 below, 1 above, 2 through) of a run of letters `w` wide.
    #[allow(clippy::too_many_arguments)]
    fn deco(&self, out: &mut Layer, r: &Run, w: f32, k: u8, bb: &Option<Rect>, m: &H, clip: &Clip, e: &Env) {
        if w <= 0.0 {
            return;
        }
        let t = m.mul(&r.m).mul(&H::tr(-r.g.xo, -r.g.yo));
        let z = self.k.get().clamp(1e-3, 1e4);
        for d in r.decos.iter() {
            let raw = (d.font_size * z / 10.0).max(1.0);
            let th = raw.floor();
            let y = match k {
                0 if d.deco.under => (raw / 2.0).ceil().max(1.0),
                1 if d.deco.over => (-r.asc * z).round() - th,
                2 if d.deco.through => (-r.asc * z / 3.0 - raw / 2.0).round(),
                _ => continue,
            };
            let p = rect_path(&Rect::new(0.0, y / z, w, th / z));
            for j in d.paint_order {
                match j {
                    0 => match (&d.deco.color, self.server(&d.fill, d, d.fill_op, bb, m, e)) {
                        (_, Pt::None | Pt::Bad) => {}
                        (Some(c), _) => out.fill(&t, &p, false, clip, &crate::raster::solid(c), Blend::Normal),
                        (_, Pt::Solid(c)) => out.fill(&t, &p, false, clip, &crate::raster::solid(&c), Blend::Normal),
                        (_, Pt::Sh(s)) => out.fill(&t, &p, false, clip, &Paint::Sh(&*s), Blend::Normal),
                    },
                    1 => {
                        let w = d.stroke_w.raw(e.diag());
                        if d.stroke == SvgPaint::None || w <= 0.0 {
                            continue;
                        }
                        let s = Stroke { w, cap: d.line_cap, join: d.line_join, miter: d.miter, dash: d.dash.iter().map(|l| l.raw(e.diag())).collect(), off: d.dash_off.raw(e.diag()) };
                        self.strok(out, &map(&p, &r.m.mul(&H::tr(-r.g.xo, -r.g.yo))), &s, d, bb, m, clip, e)
                    }
                    _ => {}
                }
            }
        }
    }
    fn gather(&self, n: NodeId, st: &Rc<Style>, e: &Env, tp: Option<usize>, decos: &Rc<Vec<Rc<Style>>>, t: &mut Txt) {
        if st.display == Disp::None || !self.fits(n) {
            return;
        }
        let mut decos = decos.clone();
        let ct = st.display == Disp::Contents;
        if !ct && (st.deco.under || st.deco.over || st.deco.through) {
            Rc::make_mut(&mut decos).push(st.clone())
        }
        let a = t.ch.len();
        let slot = t.els.len();
        let lift = t.lift;
        if !ct {
            t.els.push((n, st.clone(), a, a));
            // Subscript and superscript: half a letter height
            let half = || {
                let sf = self.f.primary(st);
                let k = self.k.get().clamp(1e-3, 1e4);
                let rd = |v: f32| (v * sf.size * k).round() / k;
                (rd(sf.face.m[0]) + rd(sf.face.m[1])) / 2.0
            };
            t.lift += match &st.valign {
                VAlign::Sub => -half(),
                VAlign::Super => half(),
                VAlign::Len(l) => l.raw(st.font_size),
                _ => 0.0,
            }
        }
        for c in self.c.dom.nodes[n].children.clone() {
            match &self.c.dom.nodes[c].kind {
                Kind::Text(s) => {
                    let pre = st.ws != WsCollapse::Collapse || self.pre(n);
                    let raw: Vec<char> = s.chars().collect();
                    // (rank in the document, letter)
                    let list: Vec<(usize, char)> = if st.ttransform == (0, false, false) {
                        raw.iter().copied().enumerate().collect()
                    } else {
                        let mut w = t.ch.last().is_some_and(|c| c.c.is_alphanumeric());
                        let was = w;
                        let all = crate::inline::transform(st, &raw, &mut w);
                        if all.len() == raw.len() {
                            all.into_iter().enumerate().collect()
                        } else {
                            let mut w = was;
                            raw.iter().enumerate().flat_map(|(i, c)| crate::inline::transform(st, &[*c], &mut w).into_iter().map(move |x| (i, x))).collect()
                        }
                    };
                    for (at, ch) in list {
                        let sp = matches!(ch, ' ' | '\n' | '\t' | '\r');
                        if sp && !pre {
                            if t.ch.last().is_none_or(|l| l.c == ' ' && !l.pre) {
                                continue;
                            }
                        }
                        if ch == '\r' {
                            continue;
                        }
                        t.ch.push(Ch { c: if sp { ' ' } else { ch }, src: (c, at as u32), st: st.clone(), pre, x: None, y: None, dx: 0.0, dy: 0.0, rot: None, pos: false, tp, decos: decos.clone(), lift: t.lift })
                    }
                }
                Kind::Element(el) if el.ns == Ns::Svg => {
                    let Some(s) = self.style(c, st, e) else { continue };
                    match el.name.as_str() {
                        "tspan" | "a" => self.gather(c, &s, e, tp, &decos, t),
                        "textPath" if tp.is_none() => {
                            let back = self.c.dom.attr(c, "side") == Some("right");
                            let p = match self.c.dom.attr(c, "path") {
                                Some(p) if !path(p).is_empty() => Some((path(p), None)),
                                _ => self.href(c).and_then(|u| self.at(u, |k, z| k.c.styles[z].clone().and_then(|zs| Some((map(&k.shape(z, &zs, e)?, &k.tf(z, &zs, e)), k.c.dom.attr(z, "pathLength").and_then(|v| nums(v).first().copied())))))).flatten(),
                            };
                            let (p, pl) = p.map(|p| (Some(if back { backwards(&p.0) } else { p.0 }), p.1)).unwrap_or((None, None));
                            t.paths.push((p, c, s.clone(), pl));
                            let i = t.paths.len() - 1;
                            self.gather(c, &s, e, Some(i), &decos, t)
                        }
                        _ => {}
                    }
                }
                _ => {}
            }
        }
        t.lift = lift;
        if !ct {
            t.els[slot].3 = t.ch.len()
        }
    }
    fn laid_kids(&self, n: NodeId, st: &Rc<Style>, m: &H, e: &Env, o: &mut Vec<Laid>) {
        for c in self.kids(n) {
            if let Some(s) = self.style(c, st, e) {
                self.laid(c, &s, m, e, o)
            }
        }
    }
    fn laid(&self, n: NodeId, st: &Rc<Style>, m: &H, e: &Env, o: &mut Vec<Laid>) {
        if st.display == Disp::None || self.depth.get() > 60 {
            return;
        }
        self.depth.set(self.depth.get() + 1);
        let m = if st.display == Disp::Contents { *m } else { m.mul(&self.tf(n, st, e)) };
        match self.el(n).name.as_str() {
            "g" | "a" | "switch" => self.laid_kids(n, st, &m, e, o),
            "svg" => {
                if let Some((r, t, e2)) = self.viewport(n, st, e, None) {
                    self.laid_kids(n, st, &m.mul(&H::tr(r.x, r.y)).mul(&t), &e2, o)
                }
            }
            "text" => {
                self.k.set(m.scale_of());
                let runs = self.text(n, st, e);
                let bb = runs.iter().fold(None, |a, r| uni(a, Some(r.bounds())));
                let ink = runs.iter().map(|r| if let Pt::Solid(c) = self.server(&r.st.fill, &r.st, r.st.fill_op, &bb, &m, e) { Some(c) } else { None }).collect();
                let void = if runs.is_empty() { self.void(n, st, e) } else { None };
                o.push(Laid { node: n, st: st.clone(), runs, void, m, ink })
            }
            _ => {}
        }
        self.depth.set(self.depth.get() - 1)
    }
    /// Where the first letter of a text without characters would go.
    fn void(&self, n: NodeId, st: &Rc<Style>, e: &Env) -> Option<(NodeId, H, f32, f32)> {
        let mut t = Txt { lift: 0.0, ch: vec![], els: vec![], paths: vec![] };
        self.gather(n, st, e, None, &Rc::default(), &mut t);
        if t.ch.iter().any(|c| c.c != ' ') {
            return None;
        }
        let at = |k: NodeId, s: &Rc<Style>, m: H| {
            let f = self.f.primary(s);
            (k, m, f.asc, f.desc)
        };
        if let Some((Some(p), k, s, pl)) = t.paths.first() {
            let l = path_len(p);
            let u = pl.filter(|v| *v > 0.0).map_or(1.0, |v| l / v);
            let v = self.c.dom.attr(*k, "startOffset");
            let d = v.and_then(|v| Some(self.len(v, s, l)? * if v.trim().ends_with('%') { 1.0 } else { u })).unwrap_or(0.0);
            let (x, y, a) = point_at(p, d.clamp(0.0, l))?;
            return Some(at(*k, s, H::tr(x, y).mul(&M4::rotate(0.0, 0.0, 1.0, a.to_degrees()).h())));
        }
        // The last element that gives a place wins
        let (mut x, mut y, mut last) = (0.0, 0.0, (n, st.clone()));
        for (k, s, ..) in &t.els {
            let g = |nm: &str, b: f32| self.c.dom.attr(*k, nm).and_then(|v| v.split([' ', ',']).find(|v| !v.is_empty())).and_then(|v| self.len(v, s, b));
            x = g("x", e.vp.0).unwrap_or(x) + g("dx", e.vp.0).unwrap_or(0.0);
            y = g("y", e.vp.1).unwrap_or(y) + g("dy", e.vp.1).unwrap_or(0.0);
            last = (*k, s.clone())
        }
        Some(at(last.0, &last.1, H::tr(x, y)))
    }
    fn pre(&self, n: NodeId) -> bool {
        let mut p = Some(n);
        while let Some(k) = p {
            if let Some(v) = self.c.dom.attr(k, "xml:space") {
                return v == "preserve";
            }
            p = self.c.dom.parent(k)
        }
        false
    }
    fn text(&self, n: NodeId, st: &Rc<Style>, e: &Env) -> Vec<Run> {
        let mut t = Txt { lift: 0.0, ch: vec![], els: vec![], paths: vec![] };
        self.gather(n, st, e, None, &Rc::default(), &mut t);
        while t.ch.last().is_some_and(|c| c.c == ' ' && !c.pre) {
            t.ch.pop();
        }
        let len = t.ch.len();
        if len == 0 {
            return vec![];
        }
        // Lists of positions, from the outer elements inwards
        for (k, s, a, b) in &t.els {
            let b = (*b).min(len);
            let l = |nm: &str, base: f32| -> Vec<f32> {
                self.c.dom.attr(*k, nm).map(|v| v.split([' ', ',', '\n', '\t', '\r']).filter(|x| !x.is_empty()).map_while(|x| self.len(x, s, base)).collect()).unwrap_or_default()
            };
            // A combining accent follows its letter: it has no place of its own
            let bare = |i: &usize| *i == *a || !unicode_normalization::char::is_combining_mark(t.ch[*i].c);
            let at: Vec<Option<usize>> = (*a..b).map(|i| Some(i).filter(bare)).collect();
            for (i, v) in l("x", e.vp.0).into_iter().enumerate().take(at.len()) {
                let Some(at) = at[i] else { continue };
                t.ch[at].x = Some(v)
            }
            for (i, v) in l("y", e.vp.1).into_iter().enumerate().take(at.len()) {
                let Some(at) = at[i] else { continue };
                t.ch[at].y = Some(v)
            }
            for (i, v) in l("dx", e.vp.0).into_iter().enumerate().take(at.len()) {
                let Some(at) = at[i] else { continue };
                t.ch[at].dx = v;
                t.ch[at].pos = true
            }
            for (i, v) in l("dy", e.vp.1).into_iter().enumerate().take(at.len()) {
                let Some(at) = at[i] else { continue };
                t.ch[at].dy = v;
                t.ch[at].pos = true
            }
            let r = nums(self.c.dom.attr(*k, "rotate").unwrap_or(""));
            if let Some(z) = r.last() {
                for i in *a..b {
                    t.ch[i].rot = Some(*r.get(i - a).unwrap_or(z))
                }
            }
        }
        let tx: Vec<char> = t.ch.iter().map(|c| c.c).collect();
        let vert = st.wm.vertical();
        let mut out: Vec<Run> = vec![];
        let mut idx: Vec<usize> = vec![];
        let (mut px, mut py) = (0f32, 0f32);
        let mut a = 0;
        while a < len {
            let mut b = a + 1;
            let tpc = t.ch[a].tp;
            while b < len && t.ch[b].x.is_none() && t.ch[b].y.is_none() && t.ch[b].tp == tpc {
                b += 1
            }
            if let Some(v) = t.ch[a].x {
                px = v
            }
            if let Some(v) = t.ch[a].y {
                py = v
            }
            // Runs of the same style, in visual order
            let s: String = tx[a..b].iter().collect();
            let base = if t.ch[a].st.dir == Dir::Rtl { 1 } else { 0 };
            let info = unicode_bidi::BidiInfo::new(&s, Some(unicode_bidi::Level::new(base).unwrap()));
            let mut lev: Vec<u8> = vec![];
            for (o, _) in s.char_indices() {
                lev.push(info.levels[o].number())
            }
            let mut parts: Vec<(usize, usize, u8)> = vec![];
            for i in a..b {
                let l = if t.ch[i].st.ubidi == UBidi::Override { (t.ch[i].st.dir == Dir::Rtl) as u8 } else { lev[i - a] };
                match parts.last_mut() {
                    Some(p) if p.2 == l && !t.ch[i].pos && t.ch[i].rot.is_none() && Rc::ptr_eq(&t.ch[i].st, &t.ch[i - 1].st) => p.1 = i + 1,
                    _ => parts.push((i, i + 1, l)),
                }
            }
            let order = crate::inline::reorder(&parts.iter().map(|p| p.2).collect::<Vec<_>>());
            let first = out.len();
            let mut u = 0f32;
            let mut off = (0f32, 0f32);
            for k in order {
                let (s0, s1, l) = parts[k];
                let c0 = &t.ch[s0];
                let cs = &c0.st;
                off.0 += c0.dx;
                off.1 += c0.dy;
                let mut gl = self.f.shape(&tx, s0, s1, cs, l % 2 == 1);
                let (ls, ws) = (cs.letter.raw(cs.font_size), cs.word.raw(cs.font_size));
                let m = gl.len();
                for i in 0..m {
                    if i + 1 == m || gl[i + 1].cl != gl[i].cl {
                        gl[i].adv += ls + if tx[gl[i].cl as usize] == ' ' { ws } else { 0.0 }
                    }
                }
                let sf = self.f.primary(cs);
                let k = self.k.get().clamp(1e-3, 1e4);
                let rd = |v: f32| (v * sf.size * k).round() / k;
                let (asc, desc) = (rd(sf.face.m[0]), rd(sf.face.m[1]));
                let mut sh = match cs.dom_base {
                    1 => sf.xh() / 2.0,
                    2 => (asc - desc) / 2.0,
                    3 => asc * 0.8,
                    4 => asc,
                    5 | 6 => -desc,
                    7 => asc / 2.0,
                    _ => 0.0,
                };
                sh = match &cs.alt_base {
                    VAlign::Middle => sf.xh() / 2.0,
                    VAlign::Center => (asc - desc) / 2.0,
                    VAlign::TextTop => asc,
                    VAlign::TextBottom => -desc,
                    _ => sh,
                };
                sh -= c0.lift;
                let mut cuts: Vec<usize> = gl.iter().map(|g| g.cl as usize).collect();
                cuts.sort_unstable();
                for g in gl {
                    let i = g.cl as usize;
                    let adv = g.adv;
                    let j = cuts.get(cuts.partition_point(|c| *c <= i)).copied().unwrap_or(s1).max(i + 1);
                    let (from, past) = (t.ch[i].src, t.ch[j - 1].src);
                    // Collapsed spaces go to the previous letter
                    let to = t.ch.get(j).filter(|c| c.src.0 == from.0 && c.src.1 > from.1).map_or(if past.0 == from.0 { past.1 + 1 } else { from.1 + 1 }, |c| c.src.1);
                    out.push(Run { src: (from.0, from.1, to), text: tx[i..j].iter().collect(), on: tpc.is_some(), rtl: l % 2 == 1, m: H::ID, st: t.ch[i].st.clone(), asc, desc, decos: t.ch[i].decos.clone(), u, off, sh, rot: t.ch[i].rot.unwrap_or(0.0), hide: false, g });
                    idx.push(i);
                    u += adv
                }
            }
            // textLength
            for (k, _, ea, eb) in &t.els {
                let Some(want) = self.alen(*k, "textLength", st, if vert { e.vp.1 } else { e.vp.0 }) else { continue };
                if *ea < a || *eb > b.max(*eb) || *ea >= b {
                    continue;
                }
                let v: Vec<usize> = (first..out.len()).filter(|i| idx[*i] >= *ea && idx[*i] < *eb).collect();
                let have: f32 = v.iter().map(|i| out[*i].g.adv).sum();
                if v.is_empty() || have <= 0.0 {
                    continue;
                }
                if self.c.dom.attr(*k, "lengthAdjust") == Some("spacingAndGlyphs") {
                    let f = want / have;
                    let u0 = out[v[0]].u;
                    for i in &v {
                        out[*i].u = u0 + (out[*i].u - u0) * f;
                        out[*i].m = H::sc(f, 1.0)
                    }
                    let end = *v.last().unwrap();
                    for r in out.iter_mut().skip(end + 1) {
                        r.u += want - have
                    }
                } else if v.len() > 1 {
                    let f = (want - have) / (v.len() - 1) as f32;
                    for (j, i) in v.iter().enumerate() {
                        out[*i].u += f * j as f32
                    }
                    let end = *v.last().unwrap();
                    for r in out.iter_mut().skip(end + 1) {
                        r.u += want - have
                    }
                }
                u += want - have
            }
            let rtl = t.ch[a].st.dir == Dir::Rtl;
            let sh = match (t.ch[a].st.anchor, rtl) {
                (0, false) | (2, true) => 0.0,
                (1, _) => -u / 2.0,
                _ => -u,
            };
            let on = tpc.map(|i| &t.paths[i]);
            let (plen, start) = match on {
                Some((Some(p), k, s, pl)) => {
                    let l = path_len(p);
                    let k0 = pl.filter(|v| *v >= 0.0).map(|v| if v > 0.0 { l / v } else { 1e6 }).unwrap_or(1.0);
                    let v = self.c.dom.attr(*k, "startOffset");
                    (l, v.and_then(|v| Some(self.len(v, s, l)? * if v.trim().ends_with('%') { 1.0 } else { k0 })).unwrap_or(0.0))
                }
                _ => (0.0, 0.0),
            };
            for r in &mut out[first..] {
                let sx = r.m;
                let (gm, gx, gy) = if vert && !matches!(st.wm, Wm::Srl | Wm::Slr) {
                    let f = &r.g.font;
                    let h = H::new(0.0, 1.0, -1.0, 0.0, 0.0, 0.0);
                    let q = place(&r.g, 0.0, (0.0, (f.asc - f.desc) / 2.0));
                    (h.mul(&q.0), q.1, q.2)
                } else {
                    (H::ID, r.g.xo, r.g.yo)
                };
                let rot = M4::rotate(0.0, 0.0, 1.0, r.rot).h();
                if let Some((p, ..)) = on {
                    let mid = start + sh + r.u + r.off.0 + r.g.adv / 2.0;
                    match p.as_ref().filter(|_| mid >= 0.0 && mid <= plen).and_then(|p| point_at(p, mid)) {
                        Some((x, y, a)) => r.m = H::tr(x, y).mul(&M4::rotate(0.0, 0.0, 1.0, a.to_degrees()).h()).mul(&H::tr(-r.g.adv / 2.0, r.off.1 + r.sh)).mul(&rot).mul(&H::tr(gx, gy)).mul(&sx),
                        None => r.hide = true,
                    }
                    continue;
                }
                let (x, y) = if vert { (px + r.off.0, py + sh + r.u + r.off.1) } else { (px + sh + r.u + r.off.0, py + r.off.1 + r.sh) };
                r.m = H::tr(x, y).mul(&rot).mul(&gm).mul(&H::tr(gx, gy)).mul(&sx)
            }
            if on.is_some() {
                if let Some((x, y, _)) = on.and_then(|o| o.0.as_ref()).and_then(|p| point_at(p, plen)) {
                    px = x;
                    py = y
                }
            } else if vert {
                py += sh + u + off.1;
                px += off.0
            } else {
                px += sh + u + off.0;
                py += off.1
            }
            a = b
        }
        out.retain(|r| !r.hide);
        out
    }
}
/// The same path travelled from its end: last subpath first.
fn backwards(p: &Path) -> Path {
    let mut subs: Vec<((f32, f32), Vec<Seg>)> = vec![];
    for g in p {
        match (*g, subs.last_mut()) {
            (Seg::M(x, y), _) => subs.push(((x, y), vec![])),
            (Seg::Z, Some(l)) => {
                let s = l.0;
                l.1.push(Seg::L(s.0, s.1))
            }
            (g, Some(l)) => l.1.push(g),
            _ => {}
        }
    }
    let mut o = vec![];
    for (s, v) in subs.into_iter().rev() {
        let end = |g: &Seg| match *g {
            Seg::L(x, y) | Seg::Q(_, _, x, y) | Seg::C(_, _, _, _, x, y) | Seg::K(_, _, _, x, y) => (x, y),
            _ => s,
        };
        let last = v.last().map(end).unwrap_or(s);
        o.push(Seg::M(last.0, last.1));
        for i in (0..v.len()).rev() {
            let (x, y) = if i > 0 { end(&v[i - 1]) } else { s };
            o.push(match v[i] {
                Seg::Q(a, b, ..) => Seg::Q(a, b, x, y),
                Seg::K(a, b, w, ..) => Seg::K(a, b, w, x, y),
                Seg::C(a, b, c, d, ..) => Seg::C(c, d, a, b, x, y),
                _ => Seg::L(x, y),
            })
        }
    }
    o
}
struct Ch {
    c: char,
    /// Text node and number of the character
    src: (NodeId, u32),
    st: Rc<Style>,
    pre: bool,
    x: Option<f32>,
    y: Option<f32>,
    dx: f32,
    dy: f32,
    rot: Option<f32>,
    pos: bool,
    tp: Option<usize>,
    decos: Rc<Vec<Rc<Style>>>,
    /// Baseline shift, with those of the elements around
    lift: f32,
}
struct Txt {
    lift: f32,
    ch: Vec<Ch>,
    els: Vec<(NodeId, Rc<Style>, usize, usize)>,
    paths: Vec<(Option<Path>, NodeId, Rc<Style>, Option<f32>)>,
}
/// A placed glyph.
#[derive(Clone)]
pub struct Run {
    /// Text node, first character, end
    pub src: (NodeId, u32, u32),
    pub text: String,
    /// Placed along a path
    pub on: bool,
    pub rtl: bool,
    pub g: Glyph,
    /// From the glyph to the space of the text
    pub m: H,
    pub st: Rc<Style>,
    pub asc: f32,
    pub desc: f32,
    pub decos: Rc<Vec<Rc<Style>>>,
    u: f32,
    off: (f32, f32),
    sh: f32,
    rot: f32,
    hide: bool,
}
impl Run {
    pub fn bounds(&self) -> Rect {
        map_rect(&Rect::new(-self.g.xo, -self.asc, self.g.adv, self.asc + self.desc), &self.m)
    }
}
/// Multiplies a layer by a mask.
pub fn apply_mask(l: &mut Layer, m: &Layer, lum: bool) {
    let row = l.w.max(0) as usize * 4;
    if row == 0 {
        return;
    }
    // Columns common to both layers
    let (a, b) = ((m.x - l.x).clamp(0, l.w), (m.x + m.w - l.x).clamp(0, l.w));
    for (y, r) in l.px.chunks_exact_mut(row).enumerate() {
        let my = y as i32 + l.y - m.y;
        if my < 0 || my >= m.h || a >= b {
            r.fill(0);
            continue;
        }
        r[..a as usize * 4].fill(0);
        r[b as usize * 4..].fill(0);
        let s = ((my * m.w + a + l.x - m.x) * 4) as usize;
        for (d, p) in r[a as usize * 4..b as usize * 4].as_chunks_mut::<4>().0.iter_mut().zip(m.px[s..].as_chunks::<4>().0) {
            let k = if lum { (0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32 + 0.5) as u32 } else { p[3] as u32 };
            match k {
                255 => {}
                0 => *d = [0; 4],
                _ => *d = d.map(|v| ((v as u32 * k + 127) / 255) as u8),
            }
        }
    }
}
