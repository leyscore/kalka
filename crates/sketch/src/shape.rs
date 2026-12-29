// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The shapes, as paths. A plain rectangle or ellipse is a box of HTML; all others are drawn as SVG.
use crate::css::{Fill, borders, dashes, fill_type, frame, seen, shown};
use crate::{Sketch, pair};
use kalka_foreign::{Css, items, n4, num, on, put, px, rounded, word};
use kalka_vector::{Corner, Join, Matrix, Path, Seg, Shape, join, offset, pt};
use serde_json::Value;

pub fn is_shape(class: &str) -> bool {
    matches!(class, "rectangle" | "oval" | "polygon" | "star" | "triangle" | "shapePath" | "shapeGroup")
}
/// -1 on a side that is mirrored.
pub fn flips(n: &Value) -> [f64; 2] {
    ["isFlippedHorizontal", "isFlippedVertical"].map(|k| if on(n, k, false) { -1.0 } else { 1.0 })
}
fn is_moved(n: &Value) -> bool {
    num(&n["rotation"], 0.0) % 360.0 != 0.0 || flips(n) != [1.0, 1.0]
}

/// A box of HTML: how its corners are rounded.
pub enum Plain {
    Rectangle([f64; 4]),
    Ellipse,
}
pub fn plain(n: &Value) -> Option<Plain> {
    match word(n, "_class") {
        "rectangle" => {
            let points = items(&n["points"]);
            if points.is_empty() {
                return Some(Plain::Rectangle([num(&n["fixedRadius"], 0.0); 4]));
            }
            let corners = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
            let same = |(p, c): (&Value, [f64; 2])| {
                let at = pair(word(p, "point"), [-1.0; 2]);
                (0..2).all(|i| (at[i] - c[i]).abs() < 1e-4) && !is_curved(p) && num(&p["cornerStyle"], 0.0) == 0.0
            };
            if points.len() != 4 || !points.iter().zip(corners).all(same) {
                return None;
            }
            Some(Plain::Rectangle([0, 1, 2, 3].map(|i| num(&points[i]["cornerRadius"], 0.0).max(0.0))))
        }
        "oval" if !on(n, "edited", false) => Some(Plain::Ellipse),
        // Older files keep every shape in a group of its own.
        "shapeGroup" => {
            let [one] = items(&n["layers"]) else { return None };
            let ([x, y, w, h], [_, _, gw, gh]) = (frame(one), frame(n));
            let fills = [x, y, w - gw, h - gh].iter().all(|d| d.abs() < 0.01);
            if fills && !is_moved(one) && on(one, "isVisible", true) { plain(one) } else { None }
        }
        _ => None,
    }
}
fn is_curved(p: &Value) -> bool {
    on(p, "hasCurveFrom", false) || on(p, "hasCurveTo", false)
}

/// The outline of points, in a frame of this size.
fn outline(n: &Value, w: f64, h: f64) -> Path {
    let points = items(&n["points"]);
    let at = |s: &str| {
        let [x, y] = pair(s, [0.0; 2]);
        pt(x * w, y * h)
    };
    let count = points.len();
    if count < 2 {
        return Path::default();
    }
    let closed = on(n, "isClosed", true);
    let segs: Vec<Seg> = (0..if closed { count } else { count - 1 })
        .map(|i| {
            let (a, b) = (&points[i], &points[(i + 1) % count]);
            let (from, to) = (at(word(a, "point")), at(word(b, "point")));
            let (out, into) = (on(a, "hasCurveFrom", false), on(b, "hasCurveTo", false));
            if !out && !into {
                return Seg::line(from, to);
            }
            Seg::curve(from, if out { at(word(a, "curveFrom")) } else { from }, if into { at(word(b, "curveTo")) } else { to }, to)
        })
        .collect();
    let radius = |i: usize| if is_curved(&points[i]) { 0.0 } else { num(&points[i]["cornerRadius"], 0.0) };
    Path::one(rounded(segs, closed, radius))
}
/// From a layer's own corner to that of what it is in.
fn stands(n: &Value) -> Matrix {
    let [x, y, w, h] = frame(n);
    let [fx, fy] = flips(n);
    let turned = Matrix::turn(-num(&n["rotation"], 0.0)) * Matrix::scale(fx, fy);
    Matrix::moved(x, y) * turned.about(pt(w / 2.0, h / 2.0))
}

/// How deep shapes may be made of shapes.
const DEEPEST: usize = 40;

/// The outline of a shape in its own frame.
pub fn path_of(n: &Value, depth: usize) -> Shape {
    let [_, _, w, h] = frame(n);
    let odd = |v: &Value| num(v, 1.0) == 1.0;
    if word(n, "_class") != "shapeGroup" {
        return Shape { path: outline(n, w, h), odd: odd(&n["style"]["windingRule"]) };
    }
    let mut all = Shape { path: Path::default(), odd: if n["windingRule"].is_null() { odd(&n["style"]["windingRule"]) } else { odd(&n["windingRule"]) } };
    if depth > DEEPEST {
        return all;
    }
    let parts = items(&n["layers"]).iter().filter(|k| is_shape(word(k, "_class")) && on(k, "isVisible", true));
    for (i, k) in parts.enumerate() {
        let one = path_of(k, depth + 1);
        let one = Shape { path: one.path.through(&stands(k)), odd: one.odd };
        let how = match num(&k["booleanOperation"], -1.0) as i64 {
            0 => Join::Union,
            1 => Join::Subtract,
            2 => Join::Intersect,
            3 => Join::Exclude,
            // They are parts of one path.
            _ => {
                all.path.add(one.path);
                continue;
            }
        };
        if i == 0 {
            all.path = one.path;
        } else {
            all = Shape { path: join(&[all.clone(), one], how), odd: false }
        }
    }
    all
}
/// The same as it stands around.
pub fn standing(n: &Value) -> Shape {
    let s = path_of(n, 0);
    Shape { path: s.path.through(&stands(n)), odd: s.odd }
}

/// The part of a drawing's style that is of its element.
pub fn box_css(css: &mut Css) {
    css.put("display", "block");
    css.put("overflow", "visible")
}

impl Sketch<'_> {
    /// The rest of the open `<svg>`, and what it draws. `stretched`: it fills whatever size it is given.
    pub fn draw(&mut self, n: &Value, stretched: bool, out: &mut String) {
        let ([_, _, w, h], style) = (frame(n), &n["style"]);
        let size = [w.max(1.0), h.max(1.0)];
        let [wide, high] = size.map(n4);
        put(out, "width", &wide);
        put(out, "height", &high);
        put(out, "viewBox", &format!("0 0 {wide} {high}"));
        put(out, "preserveAspectRatio", if stretched { "none" } else { "" });
        out.push('>');
        let shape = path_of(n, 0);
        let d = shape.path.write();
        let rule = if shape.odd && shape.path.loops.len() > 1 { "evenodd" } else { "" };
        let mut drawn = false;
        for p in shown(style, "fills") {
            if fill_type(p) == Fill::Picture {
                let Some(file) = self.picture(&p["image"]).map(String::from) else { continue };
                let id = self.def_id();
                out.push_str("<defs><clipPath");
                put(out, "id", &id);
                out.push_str("><path");
                put(out, "d", &d);
                put(out, "clip-rule", rule);
                out.push_str("></path></clipPath></defs><image");
                put(out, "href", &format!("../{file}"));
                put(out, "width", &wide);
                put(out, "height", &high);
                put(out, "preserveAspectRatio", match num(&p["patternFillType"], 1.0) as i64 { 2 => "none", 3 => "xMidYMid meet", _ => "xMidYMid slice" });
                if seen(p) < 0.9995 {
                    put(out, "opacity", &n4(seen(p)))
                }
                put(out, "clip-path", &format!("url(#{id})"));
                out.push_str("></image>")
            } else {
                let ink = self.ink(p, size, out);
                out.push_str("<path");
                put(out, "d", &d);
                put(out, "fill-rule", rule);
                put(out, "fill", &ink);
                out.push_str("></path>")
            }
            drawn = true
        }
        let lines = borders(style);
        let options = &style["borderOptions"];
        for b in &lines {
            let thick = num(&b["thickness"], 1.0);
            let open = shape.path.loops.iter().any(|l| !l.closed);
            let d = match num(&b["position"], 0.0) as i64 {
                1 if !open => offset(&shape, -thick / 2.0, Corner::Miter).write(),
                2 if !open => offset(&shape, thick / 2.0, Corner::Miter).write(),
                _ => d.clone(),
            };
            let ink = self.ink(b, size, out);
            out.push_str("<path");
            put(out, "d", &d);
            put(out, "fill", "none");
            put(out, "stroke", &ink);
            put(out, "stroke-width", &n4(thick));
            put(out, "stroke-linecap", ["", "round", "square"].get(num(&options["lineCapStyle"], 0.0) as usize).map_or("", |s| s));
            put(out, "stroke-linejoin", ["", "round", "bevel"].get(num(&options["lineJoinStyle"], 0.0) as usize).map_or("", |s| s));
            let dash = dashes(style);
            if dash.iter().any(|x| *x > 0.0) {
                put(out, "stroke-dasharray", &dash.iter().map(|x| n4(*x)).collect::<Vec<_>>().join(" "))
            }
            out.push_str("></path>");
            self.heads(style, &shape.path, thick, &ink, out);
            drawn = true
        }
        if !drawn {
            // It is there all the same: one may paint it.
            out.push_str("<path");
            put(out, "d", &d);
            put(out, "fill", "none");
            out.push_str("></path>")
        }
    }

    /// The arrows and dots at the ends of an open line. The sizes are close to Sketch's, not told by the file.
    fn heads(&self, style: &Value, path: &Path, thick: f64, ink: &str, out: &mut String) {
        let Some(line) = path.loops.iter().find(|l| !l.closed) else { return };
        let (Some(first), Some(last)) = (line.segs.first(), line.segs.last()) else { return };
        let ends = [("startMarkerType", first.a, first.heading(0.0) * -1.0), ("endMarkerType", last.d, last.heading(1.0))];
        for (key, at, way) in ends {
            let kind = num(&style[key], 0.0) as i64;
            if !(1..=7).contains(&kind) {
                continue;
            }
            let (way, long) = (way.unit(), thick * 3.0);
            let side = way.side();
            let to = |along: f64, across: f64| {
                let p = at + way * (along * long) + side * (across * long);
                format!("{} {}", n4(p.x), n4(p.y))
            };
            let (d, filled) = match kind {
                1 => (format!("M{}L{}L{}", to(-1.0, 0.7), to(0.0, 0.0), to(-1.0, -0.7)), false),
                2 => (format!("M{}L{}L{}Z", to(-1.0, 0.7), to(0.3, 0.0), to(-1.0, -0.7)), true),
                3 => (format!("M{}L{}", to(0.0, 0.7), to(0.0, -0.7)), false),
                4 | 5 => {
                    let r = n4(long / 2.0);
                    (format!("M{}A{r} {r} 0 1 1 {}A{r} {r} 0 1 1 {}Z", to(-0.5, 0.0), to(0.5, 0.0), to(-0.5, 0.0)), kind == 5)
                }
                _ => (format!("M{}L{}L{}L{}Z", to(-0.5, 0.5), to(0.5, 0.5), to(0.5, -0.5), to(-0.5, -0.5)), kind == 7),
            };
            out.push_str("<path");
            put(out, "d", &d);
            put(out, "fill", if filled { ink } else { "none" });
            if !filled {
                put(out, "stroke", ink);
                put(out, "stroke-width", &n4(thick))
            }
            out.push_str("></path>")
        }
    }

    /// What `fill` or `stroke` takes for a paint; a gradient is written before it.
    fn ink(&mut self, p: &Value, [w, h]: [f64; 2], out: &mut String) -> String {
        let g = &p["gradient"];
        let kind = num(&g["gradientType"], 0.0) as i64;
        if fill_type(p) != Fill::Gradient || kind > 1 || items(&g["stops"]).is_empty() {
            return self.flat(p);
        }
        let (from, to) = (pair(word(g, "from"), [0.5, 0.0]), pair(word(g, "to"), [0.5, 1.0]));
        let (from, to) = (pt(from[0] * w, from[1] * h), pt(to[0] * w, to[1] * h));
        let id = self.def_id();
        let tag = if kind == 0 { "linearGradient" } else { "radialGradient" };
        out.push_str("<defs><");
        out.push_str(tag);
        put(out, "id", &id);
        put(out, "gradientUnits", "userSpaceOnUse");
        if kind == 0 {
            for (k, v) in [("x1", from.x), ("y1", from.y), ("x2", to.x), ("y2", to.y)] {
                put(out, k, &n4(v))
            }
        } else {
            for (k, v) in [("cx", 0.0), ("cy", 0.0), ("r", 1.0)] {
                put(out, k, &n4(v))
            }
            let (long, part) = (from.dist(to), num(&g["elipseLength"], 0.0));
            let turn = (to.y - from.y).atan2(to.x - from.x).to_degrees();
            let across = if part > 0.0 { long * part } else { long };
            put(out, "gradientTransform", &format!("translate({} {}) rotate({}) scale({} {})", n4(from.x), n4(from.y), n4(turn), n4(long), n4(across)))
        }
        out.push('>');
        for s in items(&g["stops"]) {
            out.push_str("<stop");
            put(out, "offset", &n4(num(&s["position"], 0.0)));
            put(out, "stop-color", &self.color(&s["color"], seen(p)));
            out.push_str("></stop>")
        }
        out.push_str("</");
        out.push_str(tag);
        out.push_str("></defs>");
        format!("url(#{id})")
    }
    fn def_id(&mut self) -> String {
        self.defs += 1;
        format!("sketch-{}", self.defs)
    }

    pub fn corners(&self, p: &Plain, css: &mut Css) {
        match p {
            Plain::Ellipse => css.put("border-radius", "50%"),
            Plain::Rectangle(r) if r.iter().all(|x| *x == r[0]) => css.put("border-radius", if r[0] > 0.0 { px(r[0]) } else { String::new() }),
            Plain::Rectangle(r) => css.put("border-radius", r.map(px).join(" ")),
        }
    }
}
