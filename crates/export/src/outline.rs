// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An `<svg>` of the document as outlines, for files that are not SVG. A drawing with anything more than plain
//! shapes and gradients stays a picture.
use crate::ground::{Paint, Rect, Stop, color};
use crate::look::Paper;
use crate::scene::{Turn, plain};
use kalka_canvas::LAYER;
use kalka_style::Rgba;
use kalka_style::value::{number, px, share};
use moteur::{Node, Page, Seg};

/// One shape: its outline is in its own place, `turn` leads from there to the box of the drawing.
pub struct Outline {
    pub path: Vec<Seg>,
    pub turn: Turn,
    pub fill: Option<Paint>,
    /// From the place of the gradient to that of the outline.
    pub fill_turn: Turn,
    pub even: bool,
    pub stroke: Option<Pen>,
    pub opacity: f32,
}
#[derive(Clone)]
pub struct Pen {
    pub color: Rgba,
    pub width: f32,
    /// As PDF counts them: 0 for a flat end, 1 round, 2 square; 0 for a sharp corner, 1 round, 2 cut.
    pub cap: u8,
    pub join: u8,
    pub sharp: f32,
    pub dashes: Vec<f32>,
    pub from: f32,
}

pub const SAME: Turn = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
/// `b`, then `a`.
pub fn then(a: &Turn, b: &Turn) -> Turn {
    [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
    ]
}

/// The shapes of a drawing that fills `rect`; `None` when it has something else.
pub fn outlines(paper: &Paper, page: &Page, svg: Node, rect: Rect) -> Option<Vec<Outline>> {
    let numbers = |v: &str| v.split([' ', ',']).filter(|p| !p.is_empty()).map(|p| p.parse::<f32>().ok()).collect::<Option<Vec<_>>>();
    let seen = attr(page, svg, "viewBox").and_then(numbers).filter(|v| v.len() == 4 && v[2] > 0.0 && v[3] > 0.0);
    let turn = match seen {
        None => [1.0, 0.0, 0.0, 1.0, rect[0], rect[1]],
        Some(v) => {
            let (kx, ky) = (rect[2] / v[2], rect[3] / v[3]);
            let how = attr(page, svg, "preserveAspectRatio").unwrap_or("xMidYMid");
            if how.trim() == "none" {
                [kx, 0.0, 0.0, ky, rect[0] - v[0] * kx, rect[1] - v[1] * ky]
            } else {
                let k = if how.contains("slice") { kx.max(ky) } else { kx.min(ky) };
                let at = |min: &str, max: &str, free: f32| if how.contains(min) { 0.0 } else if how.contains(max) { free } else { free / 2.0 };
                [k, 0.0, 0.0, k, rect[0] - v[0] * k + at("xMin", "xMax", rect[2] - v[2] * k), rect[1] - v[1] * k + at("YMin", "YMax", rect[3] - v[3] * k)]
            }
        }
    };
    let mut w = Walk { paper, page, svg, out: vec![], deep: 0 };
    for c in page.children(svg) {
        w.element(*c, &turn, 1.0)?
    }
    Some(w.out)
}

struct Walk<'a, 'b> {
    paper: &'b Paper<'a>,
    page: &'b Page,
    svg: Node,
    out: Vec<Outline>,
    deep: usize,
}
impl Walk<'_, '_> {
    fn element(&mut self, n: Node, turn: &Turn, faded: f32) -> Option<()> {
        let page = self.page;
        let tag = page.name(n).to_ascii_lowercase();
        if self.deep > 64 || self.out.len() > 5000 {
            return None;
        }
        if matches!(tag.as_str(), "" | "title" | "desc" | "metadata" | "defs" | "symbol" | "lineargradient" | "radialgradient" | "clippath" | "mask" | "filter" | "pattern" | "marker" | "style" | "script" | "animate" | "animatetransform" | "animatemotion" | "set") {
            return Some(());
        }
        if ["clip-path", "mask", "filter", "marker", "marker-end", "marker-start", "marker-mid"].iter().any(|a| !matches!(&*self.own(n, a), "" | "none")) || self.own(n, "vector-effect") == "non-scaling-stroke" || !self.own(n, "mix-blend-mode").is_empty() {
            return None;
        }
        if self.own(n, "display") == "none" || page.style(n, "visibility").as_deref() == Some("hidden") && !matches!(tag.as_str(), "g" | "a") {
            return Some(());
        }
        let placed = self.own(n, "transform");
        let turn = &if placed.is_empty() || placed == "none" { *turn } else { then(turn, &transform(&placed)?) };
        let faded = faded * share(&self.own(n, "opacity")).unwrap_or(1.0).clamp(0.0, 1.0);
        let num = |a: &str| length(&self.own(n, a), 0.0);
        let path = match tag.as_str() {
            "g" | "a" | "svg" | "use" => {
                // Shapes over one another would show through each other.
                if tag == "svg" || faded < 1.0 && page.children(n).len() > 1 {
                    return None;
                }
                let (x, y) = (num("x")?, num("y")?);
                self.deep += 1;
                if tag == "use" {
                    let to = attr(page, n, "href").or_else(|| attr(page, n, "xlink:href"))?.strip_prefix('#')?;
                    if !to.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_') || self.deep > 8 {
                        return None;
                    }
                    let to = page.query_all(&format!("[id=\"{to}\"]")).into_iter().next()?;
                    // Its colours come from where it is used, which the engine knows of the first place only.
                    if page.name(to).eq_ignore_ascii_case("symbol") || !self.own(n, "fill").is_empty() || !self.own(n, "stroke").is_empty() {
                        return None;
                    }
                    self.element(to, &then(turn, &[1.0, 0.0, 0.0, 1.0, x, y]), faded)?
                } else {
                    for c in page.children(n) {
                        self.element(*c, turn, faded)?
                    }
                }
                self.deep -= 1;
                return Some(());
            }
            "path" => {
                let d = self.own(n, "d");
                read_path(d.strip_prefix("path(").and_then(|d| d.strip_suffix(')')).map_or(&*d, |d| d.trim_matches(['"', '\''])))
            }
            "rect" => {
                let (x, y, w, h) = (num("x")?, num("y")?, num("width")?, num("height")?);
                let r = [length(&self.own(n, "rx"), f32::NAN)?, length(&self.own(n, "ry"), f32::NAN)?];
                let r = [r[0], r[1]].map(|v| if v.is_nan() { if r[0].is_nan() { r[1] } else { r[0] } } else { v }).map(|v| if v.is_nan() { 0.0 } else { v });
                crate::scene::Round { rect: [x, y, w, h], radii: [[r[0].min(w / 2.0), r[1].min(h / 2.0)]; 4] }.path()
            }
            "circle" | "ellipse" => {
                let (rx, ry) = if tag == "circle" { (num("r")?, num("r")?) } else { (num("rx")?, num("ry")?) };
                crate::scene::Round { rect: [num("cx")? - rx, num("cy")? - ry, rx * 2.0, ry * 2.0], radii: [[rx, ry]; 4] }.path()
            }
            "line" => vec![Seg::M(num("x1")?, num("y1")?), Seg::L(num("x2")?, num("y2")?)],
            "polyline" | "polygon" => {
                let all: Vec<f32> = attr(page, n, "points")?.split([' ', ',', '\n', '\t']).filter(|p| !p.is_empty()).filter_map(|p| p.parse().ok()).collect();
                let mut out: Vec<Seg> = all.chunks_exact(2).enumerate().map(|(i, p)| if i == 0 { Seg::M(p[0], p[1]) } else { Seg::L(p[0], p[1]) }).collect();
                if tag == "polygon" {
                    out.push(Seg::Z)
                }
                out
            }
            _ => return None,
        };
        if path.is_empty() || faded <= 0.0 {
            return Some(());
        }
        let computed = page.styles(n, &["fill", "fill-opacity", "stroke", "stroke-opacity", "stroke-width"]);
        let computed = |i: usize| computed[i].as_deref().unwrap_or("");
        let alpha = |i: usize| share(computed(i)).unwrap_or(1.0).clamp(0.0, 1.0);
        let (mut fill, mut fill_turn) = (None, SAME);
        match computed(0) {
            "none" => {}
            v if v.starts_with("url(") => (fill, fill_turn) = self.gradient(v, &path, alpha(1))?,
            v => fill = color(v).map(|c| Paint::Color(c.with_alpha(c.a * alpha(1)))),
        }
        let stroke = match computed(2) {
            "none" | "" => None,
            v => Some(Pen {
                color: color(v).map(|c| c.with_alpha(c.a * alpha(3)))?,
                width: px(computed(4)).unwrap_or(1.0),
                cap: match &*self.said(n, "stroke-linecap") {
                    "round" => 1,
                    "square" => 2,
                    _ => 0,
                },
                join: match &*self.said(n, "stroke-linejoin") {
                    "round" => 1,
                    "bevel" => 2,
                    _ => 0,
                },
                sharp: self.said(n, "stroke-miterlimit").parse().unwrap_or(4.0),
                dashes: self.said(n, "stroke-dasharray").split([' ', ',']).filter_map(px).collect(),
                from: px(&self.said(n, "stroke-dashoffset")).unwrap_or(0.0),
            }),
        }
        .filter(|p| p.width > 0.0 && p.color.a > 0.0);
        let even = self.said(n, "fill-rule") == "evenodd";
        self.out.push(Outline { path, turn: *turn, fill, fill_turn, even, stroke, opacity: faded });
        Some(())
    }

    /// What an element says of itself, its rules first; `""` when it says nothing.
    fn own(&self, n: Node, name: &str) -> String {
        if let Some(id) = attr(self.page, n, LAYER).and_then(|v| v.parse().ok()) {
            let l = self.paper.look(id);
            let v = l.get(name);
            if !v.is_empty() {
                return self.paper.worth(id, v).into_owned();
            }
        }
        attr(self.page, n, name).unwrap_or("").trim().into()
    }
    /// The same of the nearest element that says it, as far as the drawing itself.
    fn said(&self, n: Node, name: &str) -> String {
        let mut at = Some(n);
        while let Some(x) = at {
            let v = self.own(x, name);
            if !v.is_empty() && v != "inherit" {
                return v;
            }
            if x == self.svg {
                break;
            }
            at = self.page.parent(x)
        }
        String::new()
    }

    /// A gradient of the page, over the box of a shape.
    fn gradient(&self, v: &str, path: &[Seg], alpha: f32) -> Option<(Option<Paint>, Turn)> {
        let id = v.strip_prefix("url(")?.trim_end_matches(')').trim_matches(['"', '\'']).rsplit_once('#')?.1;
        let find = |id: &str| id.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_').then(|| self.page.query_all(&format!("[id=\"{id}\"]")).into_iter().next()).flatten();
        let mut chain = vec![find(id)?];
        while let Some(up) = attr(self.page, *chain.last()?, "href").or_else(|| attr(self.page, *chain.last()?, "xlink:href")).and_then(|h| find(h.strip_prefix('#')?)).filter(|u| !chain.contains(u)) {
            chain.push(up)
        }
        let get = |name: &str| chain.iter().find_map(|n| attr(self.page, *n, name));
        let mut stops: Vec<Stop> = vec![];
        for s in chain.iter().map(|n| self.page.children(*n)).find(|c| c.iter().any(|s| self.page.name(*s).eq_ignore_ascii_case("stop")))?.iter().copied() {
            if !self.page.name(s).eq_ignore_ascii_case("stop") {
                continue;
            }
            let c = self.own(s, "stop-color");
            let c = if c.is_empty() { Rgba::BLACK } else { color(&c)? };
            let a = share(&self.own(s, "stop-opacity")).unwrap_or(1.0) * alpha;
            let at = share(&self.own(s, "offset")).unwrap_or(0.0).clamp(0.0, 1.0).max(stops.last().map_or(0.0, |s| s.0));
            stops.push((at, c.with_alpha(c.a * a)))
        }
        if get("spreadMethod").is_some_and(|m| m != "pad") {
            return None;
        }
        let own = get("gradientTransform").map_or(Some(SAME), transform)?;
        let space = get("gradientUnits") == Some("userSpaceOnUse");
        let turn = if space {
            own
        } else {
            let b = bounds(path)?;
            then(&[b[2], 0.0, 0.0, b[3], b[0], b[1]], &own)
        };
        let part = |name: &str, other: f32| get(name).map_or(Some(other), |v| if space { px(v) } else { share(v) });
        let paint = if self.page.name(chain[0]).eq_ignore_ascii_case("linearGradient") {
            Paint::Linear { from: [part("x1", 0.0)?, part("y1", 0.0)?], to: [part("x2", 1.0)?, part("y2", 0.0)?], stops }
        } else {
            let r = part("r", 0.5)?;
            if get("fx").is_some() && get("fx") != get("cx") || get("fy").is_some() && get("fy") != get("cy") {
                return None;
            }
            Paint::Radial { at: [part("cx", 0.5)?, part("cy", 0.5)?], radii: [r, r], stops }
        };
        Some((Some(paint), turn))
    }
}

/// Attributes of SVG are found in any case.
fn attr<'a>(page: &'a Page, n: Node, name: &str) -> Option<&'a str> {
    page.attr(n, name).or_else(|| page.attr(n, &name.to_ascii_lowercase()))
}
/// A length in the units of the drawing; `None` for one that depends on something else.
fn length(v: &str, other: f32) -> Option<f32> {
    if matches!(v, "" | "auto") { Some(other) } else { px(v) }
}
fn bounds(path: &[Seg]) -> Option<Rect> {
    let mut b = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    for s in plain(path).iter() {
        // The middle of a curve and its ends are close enough.
        let mut put = |x: f32, y: f32| b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)];
        match *s {
            Seg::M(x, y) | Seg::L(x, y) => put(x, y),
            Seg::Q(a, c, x, y) | Seg::K(a, c, _, x, y) => {
                put((a + x) / 2.0, (c + y) / 2.0);
                put(x, y)
            }
            Seg::C(a, c, d, e, x, y) => {
                put((a * 3.0 + d * 3.0 + x * 2.0) / 8.0, (c * 3.0 + e * 3.0 + y * 2.0) / 8.0);
                put(x, y)
            }
            Seg::Z => {}
        }
    }
    (b[2] >= b[0]).then(|| [b[0], b[1], (b[2] - b[0]).max(1e-3), (b[3] - b[1]).max(1e-3)])
}

/// `transform`, of an attribute or of a rule about the corner of the drawing.
fn transform(v: &str) -> Option<Turn> {
    let mut out = SAME;
    let mut rest = v.trim();
    while !rest.is_empty() {
        let (name, more) = rest.split_once('(')?;
        let (inside, more) = more.split_once(')')?;
        rest = more.trim_start_matches([',', ' ', '\n', '\t']);
        let args: Vec<&str> = inside.split([',', ' ', '\n', '\t']).filter(|p| !p.is_empty()).collect();
        let at = |i: usize| args.get(i).and_then(|a| number(a)).filter(|n| matches!(n.1, "" | "px" | "deg")).map(|n| n.0);
        let one = match name.trim() {
            "matrix" => [at(0)?, at(1)?, at(2)?, at(3)?, at(4)?, at(5)?],
            "translate" => [1.0, 0.0, 0.0, 1.0, at(0)?, at(1).unwrap_or(0.0)],
            "scale" => [at(0)?, 0.0, 0.0, at(1).or(at(0))?, 0.0, 0.0],
            "rotate" => {
                let (s, c) = at(0)?.to_radians().sin_cos();
                let (x, y) = (at(1).unwrap_or(0.0), at(2).unwrap_or(0.0));
                [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]
            }
            "skewX" => [1.0, 0.0, at(0)?.to_radians().tan(), 1.0, 0.0, 0.0],
            "skewY" => [1.0, at(0)?.to_radians().tan(), 0.0, 1.0, 0.0, 0.0],
            _ => return None,
        };
        out = then(&out, &one)
    }
    Some(out)
}

/// The outline a `d` says, as far as it can be read: a reader of SVG draws what comes before a mistake.
pub fn read_path(d: &str) -> Vec<Seg> {
    let b = d.as_bytes();
    let mut i = 0;
    let mut out = vec![];
    let (mut at, mut start, mut last) = ([0.0f32; 2], [0.0f32; 2], None::<([f32; 2], u8)>);
    let mut order = 0u8;
    fn skip(b: &[u8], i: &mut usize) {
        while *i < b.len() && (b[*i].is_ascii_whitespace() || b[*i] == b',') {
            *i += 1
        }
    }
    fn num(b: &[u8], i: &mut usize) -> Option<f32> {
        skip(b, i);
        let from = *i;
        let mut j = *i + usize::from(matches!(b.get(*i), Some(b'-' | b'+')));
        let mut dot = false;
        while j < b.len() && (b[j].is_ascii_digit() || b[j] == b'.' && !dot) {
            dot |= b[j] == b'.';
            j += 1
        }
        if matches!(b.get(j), Some(b'e' | b'E')) {
            let k = j + 1 + usize::from(matches!(b.get(j + 1), Some(b'-' | b'+')));
            if b.get(k).is_some_and(u8::is_ascii_digit) {
                j = k;
                while j < b.len() && b[j].is_ascii_digit() {
                    j += 1
                }
            }
        }
        *i = j;
        std::str::from_utf8(&b[from..j]).ok()?.parse().ok().filter(|v: &f32| v.is_finite())
    }
    // The two flags of an arc may have nothing between them.
    fn flag(b: &[u8], i: &mut usize) -> Option<bool> {
        skip(b, i);
        let v = match b.get(*i)? {
            b'0' => false,
            b'1' => true,
            _ => return None,
        };
        *i += 1;
        Some(v)
    }
    loop {
        skip(b, &mut i);
        let Some(c) = b.get(i) else { break };
        if c.is_ascii_alphabetic() {
            order = *c;
            i += 1
        } else if order == 0 || order | 32 == b'z' {
            break;
        }
        if out.is_empty() && order | 32 != b'm' {
            break;
        }
        let near = if order.is_ascii_lowercase() { at } else { [0.0; 2] };
        let step = (|| {
            let mut p = || Some([num(b, &mut i)? + near[0], num(b, &mut i)? + near[1]]);
            // The handle a smooth curve goes on from.
            let mirror = |kind: u8| last.filter(|l| l.1 == kind).map_or(at, |l| [2.0 * at[0] - l.0[0], 2.0 * at[1] - l.0[1]]);
            Some(match order | 32 {
                b'm' => {
                    let to = p()?;
                    out.push(Seg::M(to[0], to[1]));
                    start = to;
                    // More pairs are lines.
                    order = if order == b'm' { b'l' } else { b'L' };
                    (to, None)
                }
                b'l' => {
                    let to = p()?;
                    out.push(Seg::L(to[0], to[1]));
                    (to, None)
                }
                b'h' => {
                    let to = [num(b, &mut i)? + near[0], at[1]];
                    out.push(Seg::L(to[0], to[1]));
                    (to, None)
                }
                b'v' => {
                    let to = [at[0], num(b, &mut i)? + near[1]];
                    out.push(Seg::L(to[0], to[1]));
                    (to, None)
                }
                b'c' | b's' => {
                    let a = if order | 32 == b'c' { p()? } else { mirror(b'c') };
                    let (c, to) = (p()?, p()?);
                    out.push(Seg::C(a[0], a[1], c[0], c[1], to[0], to[1]));
                    (to, Some((c, b'c')))
                }
                b'q' | b't' => {
                    let a = if order | 32 == b'q' { p()? } else { mirror(b'q') };
                    let to = p()?;
                    out.push(Seg::Q(a[0], a[1], to[0], to[1]));
                    (to, Some((a, b'q')))
                }
                b'a' => {
                    let (rx, ry, turn) = (num(b, &mut i)?, num(b, &mut i)?, num(b, &mut i)?);
                    let (large, sweep) = (flag(b, &mut i)?, flag(b, &mut i)?);
                    let to = [num(b, &mut i)? + near[0], num(b, &mut i)? + near[1]];
                    arc(at, to, [rx.abs(), ry.abs()], turn, large, sweep, &mut out);
                    (to, None)
                }
                b'z' => {
                    out.push(Seg::Z);
                    (start, None)
                }
                _ => return None,
            })
        })();
        let Some((to, handle)) = step else { break };
        (at, last) = (to, handle)
    }
    out
}
/// A part of an ellipse as curves, from the two ends SVG gives.
fn arc(from: [f32; 2], to: [f32; 2], [mut rx, mut ry]: [f32; 2], turn: f32, large: bool, sweep: bool, out: &mut Vec<Seg>) {
    if from == to {
        return;
    }
    if rx == 0.0 || ry == 0.0 {
        return out.push(Seg::L(to[0], to[1]));
    }
    let (s, c) = turn.to_radians().sin_cos();
    // Half the way between the ends, as the ellipse sees it.
    let (hx, hy) = ((from[0] - to[0]) / 2.0, (from[1] - to[1]) / 2.0);
    let (x, y) = (c * hx + s * hy, -s * hx + c * hy);
    let short = (x / rx).powi(2) + (y / ry).powi(2);
    if short > 1.0 {
        (rx, ry) = (rx * short.sqrt(), ry * short.sqrt())
    }
    let (a, b) = ((rx * y).powi(2) + (ry * x).powi(2), (rx * ry).powi(2));
    let k = ((b - a) / a).max(0.0).sqrt() * if large == sweep { -1.0 } else { 1.0 };
    let (mx, my) = (k * rx * y / ry, -k * ry * x / rx);
    let middle = [c * mx - s * my + (from[0] + to[0]) / 2.0, s * mx + c * my + (from[1] + to[1]) / 2.0];
    let first = ((y - my) / ry).atan2((x - mx) / rx);
    let mut around = ((-y - my) / ry).atan2((-x - mx) / rx) - first;
    if sweep && around < 0.0 {
        around += std::f32::consts::TAU
    } else if !sweep && around > 0.0 {
        around -= std::f32::consts::TAU
    }
    let n = (around.abs() / std::f32::consts::FRAC_PI_2 - 0.001).ceil().max(1.0);
    let one = around / n;
    let handle = 4.0 / 3.0 * (one / 4.0).tan();
    let place = |x: f32, y: f32| (c * x * rx - s * y * ry + middle[0], s * x * rx + c * y * ry + middle[1]);
    for i in 0..n as usize {
        let (a, b) = (first + one * i as f32, first + one * (i + 1) as f32);
        let p = place(a.cos() - handle * a.sin(), a.sin() + handle * a.cos());
        let q = place(b.cos() + handle * b.sin(), b.sin() - handle * b.cos());
        let end = if i + 1 == n as usize { (to[0], to[1]) } else { place(b.cos(), b.sin()) };
        out.push(Seg::C(p.0, p.1, q.0, q.1, end.0, end.1))
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_is_read_as_it_is_written() {
        let p = read_path("M3 11 12 3l9 8v10H3z m1-1.5.5.5");
        assert_eq!(format!("{p:?}"), "[M(3.0, 11.0), L(12.0, 3.0), L(21.0, 11.0), L(21.0, 21.0), L(3.0, 21.0), Z, M(4.0, 9.5), L(4.5, 10.0)]");
        assert_eq!(read_path("M0 0L1 1 oops L2 2").len(), 2);
        assert_eq!(read_path("L1 1").len(), 0)
    }
    #[test]
    fn an_arc_ends_where_it_says() {
        // Half a circle, its flags written without a space.
        let p = read_path("M0 0a5 5 0 0110 0");
        let [_, Seg::C(.., x, y), Seg::C(.., a, b)] = p[..] else { panic!("{p:?}") };
        assert!((x - 5.0).abs() < 0.01 && (y + 5.0).abs() < 0.01 && (a, b) == (10.0, 0.0))
    }
    #[test]
    fn transforms_follow_one_another() {
        let t = transform("translate(10 20) rotate(90) scale(2)").unwrap();
        assert!([0.0, 2.0, -2.0, 0.0, 10.0, 20.0].iter().zip(t).all(|(a, b)| (a - b).abs() < 1e-4))
    }
}
