// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The shapes HTML has no box for, drawn as SVG.
use crate::css::{is_gradient, n4, num};
use crate::{Pen, each, put, word};
use kalka_vector::{Loop, Matrix, Path, pt};
use serde_json::Value;

pub fn is_drawn(n: &Value) -> bool {
    match word(n, "type") {
        "path" | "line" | "polygon" => true,
        "ellipse" => is_part(n),
        _ => false,
    }
}
/// An ellipse with a hole, or a slice of one.
fn is_part(n: &Value) -> bool {
    num(&n["innerRadius"]).is_some_and(|r| r > 0.0) || num(&n["sweepAngle"]).is_some_and(|a| a.abs() < 360.0)
}

/// The outline of a slice, as pen.dev measures it: from the right, against the clock.
fn slice(n: &Value, w: f64, h: f64) -> String {
    let hole = num(&n["innerRadius"]).unwrap_or(0.0).clamp(0.0, 1.0);
    let sweep = num(&n["sweepAngle"]).unwrap_or(360.0).clamp(-360.0, 360.0);
    let start = num(&n["startAngle"]).unwrap_or(0.0);
    let (rx, ry) = (w / 2.0, h / 2.0);
    let on = |angle: f64, part: f64| {
        let (sin, cos) = angle.to_radians().sin_cos();
        format!("{} {}", n4(rx + rx * part * cos), n4(ry - ry * part * sin))
    };
    // An arc cannot go all the way round: it goes there in two.
    let arc = |from: f64, by: f64, part: f64| {
        let turn = if by > 0.0 { 0 } else { 1 };
        [0.5, 1.0].map(|k| format!("A{} {} 0 0 {turn} {}", n4(rx * part), n4(ry * part), on(from + by * k, part))).concat()
    };
    let mut d = format!("M{}{}", on(start, 1.0), arc(start, sweep, 1.0));
    if sweep.abs() >= 360.0 {
        d += "Z";
        if hole > 0.0 {
            d += &format!("M{}{}Z", on(start, hole), arc(start, -sweep, hole))
        }
    } else if hole > 0.0 {
        d += &format!("L{}{}Z", on(start + sweep, hole), arc(start + sweep, -sweep, hole))
    } else {
        d += &format!("L{} {}Z", n4(rx), n4(ry))
    }
    d
}

/// A path stretched to the size its node has.
fn fitted(shape: Path, view: &Value, w: f64, h: f64) -> Path {
    let Some(b) = shape.bounds() else { return shape };
    let (mut min, mut size) = (b.min, b.size());
    // What it is drawn in, when that is not just around it.
    if let [Some(x), Some(y), Some(w), Some(h)] = [0, 1, 2, 3].map(|i| num(&view[i])) {
        (min, size) = (pt(x, y), pt(w, h))
    }
    if size.x < 0.01 || size.y < 0.01 {
        return shape;
    }
    let (sx, sy) = (w / size.x, h / size.y);
    if view.is_null() && (sx - 1.0).abs() < 0.01 && (sy - 1.0).abs() < 0.01 {
        return shape;
    }
    shape.through(&Matrix { a: sx, b: 0.0, c: 0.0, d: sy, e: -min.x * sx, f: -min.y * sy })
}

impl Pen {
    /// The rest of the open `<svg>`, and what it draws.
    pub fn draw(&self, n: &Value, out: &mut String) {
        let kind = word(n, "type");
        let usual = if kind == "line" { 0.0 } else { 100.0 };
        let [w, h] = ["width", "height"].map(|s| num(self.plain(&n[s])).unwrap_or(usual).max(0.0));
        let shape = match kind {
            "line" => format!("M0 0L{} {}", n4(w), n4(h)),
            "ellipse" => slice(n, w, h),
            "polygon" => {
                let sides = num(&n["polygonCount"]).unwrap_or(3.0).clamp(3.0, 200.0) as usize;
                let at = |i: usize| (i as f64 / sides as f64 * std::f64::consts::TAU).sin_cos();
                let points: Vec<_> = (0..sides).map(at).map(|(sin, cos)| pt(w / 2.0 * (1.0 + sin), h / 2.0 * (1.0 - cos))).collect();
                Path::one(Loop::polygon(&points)).write()
            }
            _ => fitted(Path::read(word(n, "geometry")), &n["viewBox"], w, h).write(),
        };
        let [w, h] = [w, h].map(|x| n4(x.max(1.0)));
        put(out, "width", &w);
        put(out, "height", &h);
        put(out, "viewBox", &format!("0 0 {w} {h}"));
        out.push_str("><path");
        put(out, "d", &shape);
        put(out, "fill", &self.flat(&n["fill"]));
        if word(n, "fillRule") == "evenodd" {
            put(out, "fill-rule", "evenodd")
        }
        let s = &n["stroke"];
        if let Some(color) = self.stroke_ink(s) {
            let wide = &s["thickness"];
            put(out, "stroke", &color);
            if !wide.is_null() {
                put(out, "stroke-width", &num(wide).map_or_else(|| self.length(wide), n4))
            }
            put(out, "stroke-dasharray", &each(&s["dashPattern"]).iter().filter_map(num).map(n4).collect::<Vec<_>>().join(" "));
            put(out, "stroke-linejoin", if matches!(word(s, "join"), "round" | "bevel") { word(s, "join") } else { "" });
            put(out, "stroke-linecap", if matches!(word(s, "cap"), "round" | "square") { word(s, "cap") } else { "" })
        }
        out.push_str("></path>")
    }
    /// The colour a drawing is filled with.
    pub fn flat(&self, fill: &Value) -> String {
        self.paints(fill).into_iter().find(|c| !is_gradient(c)).unwrap_or_else(|| "none".into())
    }
}
