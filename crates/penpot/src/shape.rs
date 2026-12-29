// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The shapes that no box of HTML is, drawn as SVG.
use crate::css::{color, cut, n4, paints, ramp, rgba, strokes, widths};
use crate::geometry::Stand;
use crate::{Penpot, num, on};
use kalka_foreign::{items, put, word};
use kalka_doc::escape_text;
use kalka_vector::{Corner, Matrix, Path, Pt, Shape, offset, pt};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// The outline of a path or of joined shapes, where the page has it.
pub fn points(n: &Value) -> Shape {
    let content = if n["content"].is_null() { &n["boolContent"] } else { &n["content"] };
    let path = match content {
        Value::String(d) => Path::read(d),
        _ => {
            let mut d = String::new();
            for c in items(content) {
                let (letter, keys): (char, &[&str]) = match word(c, "command") {
                    "move-to" => ('M', &["x", "y"]),
                    "line-to" => ('L', &["x", "y"]),
                    "curve-to" => ('C', &["c1x", "c1y", "c2x", "c2y", "x", "y"]),
                    "close-path" => ('Z', &[]),
                    _ => continue,
                };
                d.push(if on(c, "relative") { letter.to_ascii_lowercase() } else { letter });
                for k in keys {
                    d.push_str(&n4(num(&c["params"][k], 0.0)));
                    d.push(' ')
                }
            }
            Path::read(&d)
        }
    };
    let a = &n["svgAttrs"];
    Shape { path, odd: word(a, "fillRule") == "evenodd" || word(&a["style"], "fillRule") == "evenodd" }
}
/// The outline of any layer, from the corner of its own box.
pub fn outline(n: &Value, is: &Stand) -> Shape {
    let [w, h] = is.size;
    let path = match word(n, "type") {
        "path" | "bool" => {
            let s = points(n);
            return Shape { path: s.path.through(&is.back()), odd: s.odd };
        }
        "circle" => Path::ellipse(w, h),
        _ => {
            let one = num(&n["rx"], 0.0);
            Path::rounded(w, h, ["r1", "r2", "r3", "r4"].map(|k| num(&n[k], one).max(0.0)))
        }
    };
    Shape { path, odd: false }
}

impl Penpot<'_> {
    /// The rest of the open `<svg>`, and what it draws.
    pub fn draw(&mut self, n: &Value, out: &mut String) {
        let is = Stand::of(n);
        let size = is.size.map(|x| x.max(1.0));
        let [wide, high] = size.map(|x| cut(x, 2));
        put(out, "width", &wide);
        put(out, "height", &high);
        put(out, "viewBox", &format!("0 0 {wide} {high}"));
        put(out, "preserveAspectRatio", "none");
        out.push('>');
        let shape = outline(n, &is);
        let d = shape.path.write();
        let rule = if shape.odd && shape.path.loops.len() > 1 { "evenodd" } else { "" };
        let mut drawn = false;
        let mut all = paints(n);
        if word(n, "type") == "image" {
            all.push(std::borrow::Cow::Owned(serde_json::json!({ "fillImage": { "id": n["metadata"]["id"] } })))
        }
        for p in all.iter().rev() {
            let seen = num(&p["fillOpacity"], 1.0).clamp(0.0, 1.0);
            if !p["fillImage"].is_null() {
                let Some(file) = self.picture(word(&p["fillImage"], "id")).map(String::from) else { continue };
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
                put(out, "preserveAspectRatio", if on(&p["fillImage"], "keepAspectRatio") { "xMidYMid slice" } else { "none" });
                if seen < 0.9995 {
                    put(out, "opacity", &n4(seen))
                }
                put(out, "clip-path", &format!("url(#{id})"));
                out.push_str("></image>")
            } else {
                let ink = self.ink(n, p, "fill", size, out);
                out.push_str("<path");
                put(out, "d", &d);
                put(out, "fill-rule", rule);
                put(out, "fill", &ink);
                if seen < 0.9995 && !p["fillColorGradient"].is_null() {
                    put(out, "fill-opacity", &n4(seen))
                }
                out.push_str("></path>")
            }
            drawn = true
        }
        let open = shape.path.loops.iter().any(|l| !l.closed);
        let own = |k: &str| [&n["svgAttrs"]["style"][k], &n["svgAttrs"][k]].into_iter().find_map(Value::as_str).unwrap_or("");
        for s in strokes(n).into_iter().rev() {
            let thick = widths(s)[0];
            let d = match word(s, "strokeAlignment") {
                "inner" if !open => offset(&shape, -thick / 2.0, Corner::Miter).write(),
                "outer" if !open => offset(&shape, thick / 2.0, Corner::Miter).write(),
                _ => d.clone(),
            };
            let ink = self.ink(n, s, "stroke", size, out);
            let ends = [word(s, "strokeCapStart"), word(s, "strokeCapEnd")];
            let kind = word(s, "strokeStyle");
            out.push_str("<path");
            put(out, "d", &d);
            put(out, "fill", "none");
            put(out, "stroke", &ink);
            put(out, "stroke-width", &n4(thick));
            let cap = match ends {
                _ if kind == "dotted" => "round",
                [a, b] if a == b && matches!(a, "round" | "square") => a,
                _ => own("strokeLinecap"),
            };
            put(out, "stroke-linecap", if matches!(cap, "round" | "square") { cap } else { "" });
            let join = own("strokeLinejoin");
            put(out, "stroke-linejoin", if matches!(join, "round" | "bevel") { join } else { "" });
            let (long, gap) = (thick + 10.0, thick + 5.0);
            let dash = match kind {
                "dashed" => format!("{} {}", n4(num(&s["strokeDash"], long)), n4(num(&s["strokeGap"], long))),
                "dotted" => format!("0 {}", n4(gap)),
                "mixed" => format!("{0} {0} {1} {0}", n4(gap), n4(thick + 1.0)),
                _ => own("strokeDasharray").chars().filter(|c| c.is_ascii_digit() || matches!(c, '.' | ',' | ' ')).collect(),
            };
            put(out, "stroke-dasharray", &dash);
            out.push_str("></path>");
            heads(ends, &shape.path, thick, &ink, out);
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

    /// What `fill` or `stroke` takes for a paint; a gradient is written before it.
    fn ink(&mut self, n: &Value, p: &Value, kind: &str, [w, h]: [f64; 2], out: &mut String) -> String {
        let g = &p[format!("{kind}ColorGradient")];
        let r = ramp(g);
        let long = r.way[0].hypot(r.way[1]);
        if items(&g["stops"]).is_empty() || long < 1e-6 {
            return self.flat(n, p, kind);
        }
        let id = self.def_id();
        let round = word(g, "type") == "radial";
        let tag = if round { "radialGradient" } else { "linearGradient" };
        out.push_str("<defs><");
        out.push_str(tag);
        put(out, "id", &id);
        put(out, "gradientUnits", "userSpaceOnUse");
        let mut to = format!("scale({} {})", n4(w), n4(h));
        if round {
            for (k, v) in [("cx", "0"), ("cy", "0"), ("r", "1")] {
                put(out, k, v)
            }
            let turn = r.way[1].atan2(r.way[0]).to_degrees();
            to = format!("{to} translate({} {}) rotate({}) scale({} {})", n4(r.from[0]), n4(r.from[1]), n4(turn), n4(long), n4(long * r.wide))
        } else {
            for (k, v) in [("x1", r.from[0]), ("y1", r.from[1]), ("x2", r.from[0] + r.way[0]), ("y2", r.from[1] + r.way[1])] {
                put(out, k, &n4(v))
            }
        }
        put(out, "gradientTransform", &to);
        out.push('>');
        for s in items(&g["stops"]) {
            out.push_str("<stop");
            put(out, "offset", &n4(num(&s["offset"], 0.0)));
            put(out, "stop-color", &color(rgba(&s["color"], &s["opacity"])));
            out.push_str("></stop>")
        }
        out.push_str("</");
        out.push_str(tag);
        out.push_str("></defs>");
        format!("url(#{id})")
    }
    fn def_id(&mut self) -> String {
        self.defs += 1;
        format!("penpot-{}", self.defs)
    }
}

/// The arrows and dots at the ends of an open line.
fn heads(ends: [&str; 2], path: &Path, thick: f64, ink: &str, out: &mut String) {
    let Some(line) = path.loops.iter().find(|l| !l.closed) else { return };
    let (Some(first), Some(last)) = (line.segs.first(), line.segs.last()) else { return };
    for (kind, at, way) in [(ends[0], first.a, first.heading(0.0) * -1.0), (ends[1], last.d, last.heading(1.0))] {
        // Along the line, then across it, in thicknesses of the line.
        let points: &[[f64; 2]] = match kind {
            "line-arrow" => &[[-2.1, -3.5], [1.4, 0.0], [-2.1, 3.5], [-2.8, 2.8], [0.0, 0.0], [-2.8, -2.8]],
            "triangle-arrow" => &[[-2.8, -4.2], [1.4, 0.0], [-2.8, 4.2]],
            "square-marker" => &[[-2.1, -2.1], [2.1, -2.1], [2.1, 2.1], [-2.1, 2.1]],
            "diamond-marker" => &[[-3.0, 0.0], [0.0, -3.0], [3.0, 0.0], [0.0, 3.0]],
            "circle-marker" => &[],
            _ => continue,
        };
        let (way, side) = (way.unit(), way.unit().side());
        let to = |p: Pt| at + way * (p.x * thick) + side * (p.y * thick);
        let d = if points.is_empty() {
            let c = to(pt(0.0, 0.0));
            Path::ellipse(4.0 * thick, 4.0 * thick).through(&Matrix::moved(c.x - 2.0 * thick, c.y - 2.0 * thick)).write()
        } else {
            let all: Vec<String> = points.iter().map(|p| to(pt(p[0], p[1]))).map(|p| format!("{} {}", n4(p.x), n4(p.y))).collect();
            format!("M{}Z", all.join("L"))
        };
        out.push_str("<path");
        put(out, "d", &d);
        put(out, "fill", ink);
        out.push_str("></path>")
    }
}

/// In a group that comes from an SVG, what says nothing of its paint is black, as it is there.
pub fn blacken(shapes: &mut HashMap<String, Value>) {
    let mut black: Vec<String> = shapes.values().filter(|n| word(n, "type") == "group" && n["svgAttrs"].is_object() && paints(n).is_empty()).flat_map(held).collect();
    let mut seen = HashSet::new();
    while let Some(id) = black.pop() {
        let Some(n) = shapes.get_mut(&id).filter(|_| seen.insert(id)) else { continue };
        match word(n, "type") {
            "group" => black.extend(held(n)),
            "path" | "rect" | "circle" | "bool" if paints(n).is_empty() && n["svgAttrs"]["fill"].is_null() && n["svgAttrs"]["style"]["fill"].is_null() => n["fills"] = serde_json::json!([{ "fillColor": "#000000", "fillOpacity": 1 }]),
            _ => {}
        }
    }
}
fn held(n: &Value) -> Vec<String> {
    items(&n["shapes"]).iter().filter_map(|k| Some(k.as_str()?.into())).collect()
}

/// What the open `<svg>` of a drawing kept as it was imported shows.
pub fn view(n: &Value, out: &mut String) {
    let ([w, h], v) = (Stand::of(n).size, &n["svgViewbox"]);
    put(out, "width", &cut(w.max(1.0), 2));
    put(out, "height", &cut(h.max(1.0), 2));
    let [x, y, vw, vh] = [("x", 0.0), ("y", 0.0), ("width", w), ("height", h)].map(|k| num(&v[k.0], k.1));
    put(out, "viewBox", &format!("{} {} {} {}", n4(x), n4(y), n4(vw.max(1.0)), n4(vh.max(1.0))))
}
/// Writes a drawing: only the tags and the attributes that draw, and nothing from anywhere else.
pub fn write_raw(v: &Value, depth: usize, out: &mut String) {
    const TAGS: [&str; 14] = ["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "linearGradient", "radialGradient", "stop"];
    const SAME: [&str; 26] = [
        "id", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "width", "height", "points", "fill", "stroke", "opacity", "transform", "offset", "viewBox", "gradientUnits", "gradientTransform",
    ];
    const DASHED: [(&str, &str); 14] = [
        ("fillOpacity", "fill-opacity"),
        ("fillRule", "fill-rule"),
        ("strokeWidth", "stroke-width"),
        ("strokeOpacity", "stroke-opacity"),
        ("strokeLinecap", "stroke-linecap"),
        ("strokeLinejoin", "stroke-linejoin"),
        ("strokeMiterlimit", "stroke-miterlimit"),
        ("strokeDasharray", "stroke-dasharray"),
        ("stopColor", "stop-color"),
        ("stopOpacity", "stop-opacity"),
        ("fontFamily", "font-family"),
        ("fontSize", "font-size"),
        ("fontWeight", "font-weight"),
        ("textAnchor", "text-anchor"),
    ];
    let tag = word(v, "tag");
    if !TAGS.contains(&tag) || depth > 40 {
        return;
    }
    out.push('<');
    out.push_str(tag);
    let own = &v["attrs"];
    let name = |k: &str| SAME.iter().find(|n| **n == k).copied().or_else(|| DASHED.iter().find(|n| n.0 == k || n.1 == k).map(|n| n.1));
    for from in [own, &own["style"]] {
        for (k, x) in from.as_object().into_iter().flatten() {
            let said = match x {
                Value::String(s) => s.clone(),
                Value::Number(n) => n.to_string(),
                _ => continue,
            };
            if let Some(k) = name(k).filter(|_| !said.contains("url(") || said.trim().starts_with("url(#")) {
                put(out, k, &said)
            }
        }
    }
    out.push('>');
    match &v["content"] {
        Value::Array(all) => {
            for k in all {
                match k {
                    Value::String(s) if matches!(tag, "text" | "tspan") => escape_text(out, s),
                    k => write_raw(k, depth + 1, out),
                }
            }
        }
        Value::String(s) if matches!(tag, "text" | "tspan") => escape_text(out, s),
        _ => {}
    }
    out.push_str("</");
    out.push_str(tag);
    out.push('>')
}
