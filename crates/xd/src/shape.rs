// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The shapes. A plain rectangle or ellipse is a box of HTML; all others are drawn as SVG.
use crate::Xd;
use crate::css::{covers, dashes, ends, outside, stroke, tile, veil};
use kalka_foreign::{Css, items, n4, num, put, px, rounded, word};
use kalka_vector::{Bounds, Corner, Loop, Matrix, Path, Shape, offset, pt};
use serde_json::Value;

/// A box of HTML: how its corners are rounded.
pub enum Plain {
    Rectangle([f64; 4]),
    Ellipse,
}

fn is_line(s: &Value) -> bool {
    word(s, "type") == "line"
}
/// Where a shape that is a box is, and what kind of box.
fn boxed(s: &Value) -> Option<([f64; 4], Plain)> {
    let n = |k: &str| num(&s[k], 0.0);
    Some(match word(s, "type") {
        "rect" => {
            // The top left corner first, then clockwise; one number for all in some files.
            let r = [0, 1, 2, 3].map(|i| num(if s["r"].is_array() { &s["r"][i] } else { &s["r"] }, 0.0).max(0.0));
            ([n("x"), n("y"), n("width").max(0.0), n("height").max(0.0)], Plain::Rectangle(r))
        }
        "circle" => {
            let r = n("r").max(0.0);
            ([n("cx") - r, n("cy") - r, r * 2.0, r * 2.0], Plain::Ellipse)
        }
        "ellipse" => {
            let [x, y] = [n("rx").max(0.0), n("ry").max(0.0)];
            ([n("cx") - x, n("cy") - y, x * 2.0, y * 2.0], Plain::Ellipse)
        }
        _ => return None,
    })
}
pub fn plain(n: &Value) -> Option<Plain> {
    // One colour goes around a box, no gradient.
    boxed(&n["shape"]).filter(|_| stroke(n).is_none_or(|s| word(s, "type") == "solid")).map(|b| b.1)
}

/// The outline of a shape, from its own corner.
pub fn outline(n: &Value) -> Shape {
    let s = &n["shape"];
    let odd = word(s, "winding") == "evenodd";
    if let Some(([x, y, w, h], kind)) = boxed(s) {
        let path = match kind {
            Plain::Ellipse => Path::ellipse(w, h),
            Plain::Rectangle(r) => Path::rounded(w, h, r),
        };
        return Shape { path: path.through(&Matrix::moved(x, y)), odd: false };
    }
    let path = match word(s, "type") {
        "line" => {
            let [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map(|k| num(&s[k], 0.0));
            Path::one(Loop { segs: vec![kalka_vector::Seg::line(pt(x1, y1), pt(x2, y2))], closed: false })
        }
        "polygon" if word(s, "path").is_empty() => {
            let points: Vec<_> = items(&s["points"]).iter().map(|p| pt(num(&p["x"], 0.0), num(&p["y"], 0.0))).collect();
            if points.len() < 2 {
                return Shape::default();
            }
            let radius = num(&s["uxdesign#cornerRadius"], 0.0);
            Path::one(rounded(Loop::polygon(&points).segs, true, |_| radius))
        }
        // What shapes joined together make is told too.
        _ => Path::read(word(s, "path")),
    };
    Shape { path, odd }
}
/// Where a shape is, by its own corner; `None` for one that draws nothing.
pub fn area(n: &Value) -> Option<[f64; 4]> {
    if let Some((area, _)) = boxed(&n["shape"]) {
        return Some(area);
    }
    let Bounds { min, max } = outline(n).path.bounds()?;
    let all = [min.x, min.y, max.x - min.x, max.y - min.y];
    all.iter().all(|x| x.abs() < 1e9).then_some(all)
}

/// How the corners of a box are rounded.
pub fn corners(p: &Plain, css: &mut Css) {
    match p {
        Plain::Ellipse => css.put("border-radius", "50%"),
        Plain::Rectangle(r) if r.iter().all(|x| *x == r[0]) => css.put("border-radius", if r[0] > 0.0 { px(r[0]) } else { String::new() }),
        Plain::Rectangle(r) => css.put("border-radius", r.map(px).join(" ")),
    }
}

impl<'f> Xd<'f> {
    /// The rest of the open `<svg>`, and what it draws.
    pub fn draw(&mut self, n: &'f Value, [x, y, w, h]: [f64; 4], out: &mut String) {
        let size = [w.max(1.0), h.max(1.0)];
        let [wide, high] = size.map(n4);
        put(out, "width", &wide);
        put(out, "height", &high);
        put(out, "viewBox", &format!("0 0 {wide} {high}"));
        out.push('>');
        let mut shape = outline(n);
        shape.path = shape.path.through(&Matrix::moved(-x, -y));
        let d = shape.path.write();
        let rule = if shape.odd && shape.path.loops.len() > 1 { "evenodd" } else { "" };
        let fill = &n["style"]["fill"];
        let picture = if word(fill, "type") == "pattern" { self.picture(fill).map(String::from) } else { None };
        if let Some(file) = picture {
            let id = self.def_id();
            out.push_str("<defs><clipPath");
            put(out, "id", &id);
            out.push_str("><path");
            put(out, "d", &d);
            put(out, "clip-rule", rule);
            out.push_str("></path></clipPath></defs><image");
            put(out, "href", &format!("../{file}"));
            let at = tile(fill, size);
            for (k, v) in ["x", "y", "width", "height"].into_iter().zip(at) {
                put(out, k, &n4(v))
            }
            put(out, "preserveAspectRatio", if covers(fill) { "xMidYMid slice" } else { "none" });
            put(out, "clip-path", &format!("url(#{id})"));
            out.push_str("></image>")
        } else {
            // One without a fill is there all the same: one may paint it.
            let ink = if is_line(&n["shape"]) { "none".into() } else { self.ink(fill, veil(n), size, out) };
            out.push_str("<path");
            put(out, "d", &d);
            put(out, "fill-rule", rule);
            put(out, "fill", &ink);
            out.push_str("></path>")
        }
        let Some(s) = stroke(n) else { return };
        let thick = num(&s["width"], 1.0);
        let off = outside(s) - thick / 2.0;
        let open = shape.path.loops.iter().any(|l| !l.closed);
        let d = if off == 0.0 || open { d } else { offset(&shape, off, Corner::Miter).write() };
        let ink = self.ink(s, 1.0, size, out);
        out.push_str("<path");
        put(out, "d", &d);
        put(out, "fill", "none");
        put(out, "stroke", &ink);
        put(out, "stroke-width", &n4(thick));
        put(out, "stroke-linecap", Some(word(s, "cap")).filter(|c| matches!(*c, "round" | "square")).unwrap_or(""));
        put(out, "stroke-linejoin", Some(word(s, "join")).filter(|c| matches!(*c, "round" | "bevel")).unwrap_or(""));
        let dash = dashes(s);
        if dash.iter().any(|x| *x > 0.0) {
            put(out, "stroke-dasharray", &dash.iter().map(|x| n4(*x)).collect::<Vec<_>>().join(" "))
        }
        out.push_str("></path>")
    }

    /// What `fill` or `stroke` takes for a paint; a gradient is written before it.
    fn ink(&mut self, paint: &'f Value, seen: f64, [w, h]: [f64; 2], out: &mut String) -> String {
        let g = &paint["gradient"];
        match word(paint, "type") {
            "solid" if seen > 0.0 => return self.color(&paint["color"], seen),
            "gradient" if seen > 0.0 && !self.stops(g).is_empty() => {}
            _ => return "none".into(),
        }
        if word(&g["meta"]["ux"]["gradientResources"], "type") == "angular" {
            return self.flat(paint);
        }
        let id = self.def_id();
        let round = g["r"].is_number();
        let tag = if round { "radialGradient" } else { "linearGradient" };
        out.push_str("<defs><");
        out.push_str(tag);
        put(out, "id", &id);
        put(out, "gradientUnits", "userSpaceOnUse");
        if round {
            for (k, usual) in [("cx", 0.5), ("cy", 0.5), ("r", 0.5)] {
                put(out, k, &n4(num(&g[k], usual)))
            }
        } else {
            let [from, to] = ends(g);
            for (k, v) in [("x1", from.x), ("y1", from.y), ("x2", to.x), ("y2", to.y)] {
                put(out, k, &n4(v))
            }
        }
        // It is told in parts of the shape.
        let t = &g["transform"];
        let mut all = format!("scale({} {})", n4(w), n4(h));
        if t.is_object() {
            let m = [("a", 1.0), ("b", 0.0), ("c", 0.0), ("d", 1.0), ("tx", 0.0), ("ty", 0.0)].map(|(k, usual)| n4(num(&t[k], usual)));
            all.push_str(&format!(" matrix({})", m.join(" ")))
        }
        put(out, "gradientTransform", &all);
        out.push('>');
        for s in self.stops(g) {
            out.push_str("<stop");
            put(out, "offset", &n4(num(&s["offset"], 0.0)));
            put(out, "stop-color", &self.color(&s["color"], seen));
            out.push_str("></stop>")
        }
        out.push_str("</");
        out.push_str(tag);
        out.push_str("></defs>");
        format!("url(#{id})")
    }
    fn def_id(&mut self) -> String {
        self.defs += 1;
        format!("xd-{}", self.defs)
    }
}
