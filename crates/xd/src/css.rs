// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer looks like, as CSS: its place, paints, lines and effects.
use crate::Xd;
use crate::tree::{Layer, about};
use kalka_foreign::{Css, color_css, cut, items, n4, num, on, px, word};
use kalka_vector::{Matrix, pt};
use serde_json::Value;

/// What is around a layer.
#[derive(Clone, Copy)]
pub struct Up {
    /// A page, which keeps the places of what it holds by itself.
    pub page: bool,
    /// What places count from, and the size of what is around.
    pub area: [f64; 4],
    /// Where its corner is on the artboard.
    pub at: [f64; 2],
}
impl Up {
    pub const PAGE: Up = Up { page: true, area: [0.0; 4], at: [0.0; 2] };
}

/// What shadows and blurs are drawn on: a text and a drawing have them around their outline.
#[derive(Clone, Copy, PartialEq)]
pub enum Body {
    Box,
    Text,
    Drawing,
}

/// The side a layer is as long as, which nothing else gives.
#[derive(Clone, Copy, PartialEq)]
pub enum Long {
    Said,
    /// As long as its words need.
    Hug,
}

/// Red, green, blue and what is seen of it, from 0 to 1.
pub fn rgba(c: &Value) -> [f64; 4] {
    let v = &c["value"];
    if let Some(n) = v.as_u64() {
        // Runs of a text have it as one number.
        return [16, 8, 0, 24].map(|at| (n >> at & 255) as f64 / 255.0);
    }
    let part = |k: &str| (num(&v[k], 0.0) / 255.0).clamp(0.0, 1.0);
    [part("r"), part("g"), part("b"), num(&c["alpha"], 1.0).clamp(0.0, 1.0)]
}
/// The same for two colours that look alike.
pub fn key(c: [f64; 4]) -> [u8; 4] {
    c.map(|x| (x * 255.0).round() as u8)
}

/// The line around a shape, when one shows.
pub fn stroke(n: &Value) -> Option<&Value> {
    Some(&n["style"]["stroke"]).filter(|s| matches!(word(s, "type"), "solid" | "gradient") && num(&s["width"], 1.0) > 0.0)
}
/// How far out of the outline the line is drawn: half of it when it is said of none.
pub fn outside(stroke: &Value) -> f64 {
    let w = num(&stroke["width"], 1.0);
    match word(stroke, "align") {
        "inside" => 0.0,
        "outside" => w,
        _ => w / 2.0,
    }
}
pub fn dashes(stroke: &Value) -> Vec<f64> {
    items(&stroke["dash"]).iter().map(|x| num(x, 0.0).max(0.0)).collect()
}
/// Effects that show.
fn effects<'v>(n: &'v Value, kind: &'v str) -> impl Iterator<Item = &'v Value> {
    items(&n["style"]["filters"]).iter().filter(move |f| word(f, "type") == kind && on(f, "visible", true)).map(|f| &f["params"])
}
/// How much of its fill a glass shows.
pub fn glass(n: &Value) -> Option<&Value> {
    effects(n, "uxdesign#blur").find(|b| on(b, "backgroundEffect", false))
}

/// Adds as much to all of a colour, or takes it off, which no filter of CSS does alone. The one that would go
/// past white or black comes last, so nothing is cut twice.
fn lighter(by: f64) -> String {
    let k = 1.0 + 2.0 * by.abs().min(1.0);
    match by {
        0.0 => String::new(),
        x if x > 0.0 => format!(" contrast({}) brightness({})", cut(1.0 / k, 3), cut(k, 3)),
        _ => format!(" brightness({}) contrast({})", cut(1.0 / k, 3), cut(k, 3)),
    }
}
/// How much of its fill is left on glass.
pub fn veil(n: &Value) -> f64 {
    glass(n).map_or(1.0, |b| num(&b["fillOpacity"], 1.0).clamp(0.0, 1.0))
}

impl<'f> Xd<'f> {
    /// A colour, or the variable of the library that is the same: Adobe XD ties them in this way too.
    pub fn color(&self, c: &Value, seen: f64) -> String {
        let mut x = rgba(c);
        if seen > 0.9995
            && let Some(var) = self.colors.get(&key(x))
        {
            return var.clone();
        }
        x[3] *= seen;
        color_css(x)
    }

    /// The stops of a gradient, from where they are for this kind of it.
    pub fn stops(&self, g: &'f Value) -> &'f [Value] {
        let told = &g["meta"]["ux"]["gradientResources"];
        match told["stops"].as_array() {
            Some(s) => s,
            None => items(&self.resources["gradients"][word(g, "ref")]["stops"]),
        }
    }
    fn stops_css(&self, g: &'f Value, seen: f64, from: f64, span: f64) -> String {
        self.stops(g).iter().map(|s| format!(", {} {}%", self.color(&s["color"], seen), cut((from + num(&s["offset"], 0.0) * span) * 100.0, 2))).collect()
    }
    /// A gradient as an image of this size.
    fn gradient(&self, g: &'f Value, seen: f64, [w, h]: [f64; 2]) -> String {
        if self.stops(g).is_empty() || w <= 0.0 || h <= 0.0 {
            return String::new();
        }
        let more = &g["meta"]["ux"];
        let turned = turned(g);
        if word(&more["gradientResources"], "type") == "angular" {
            let [x, y] = ["x", "y"].map(|k| n4(num(&more[k], 0.5) * 100.0));
            // It starts to the right, where CSS starts at the top.
            return format!("conic-gradient(from {}deg at {x}% {y}%{})", cut((num(&more["rotation"], 0.0) + 90.0).rem_euclid(360.0), 2), self.stops_css(g, seen, 0.0, 1.0));
        }
        if g["r"].is_number() {
            let [x, y, r] = [num(&g["cx"], 0.5), num(&g["cy"], 0.5), num(&g["r"], 0.5)];
            let (c, a, b) = (turned.on(pt(x, y)), turned.bend(pt(r, 0.0)), turned.bend(pt(0.0, r)));
            // CSS has no turned ellipse: this one is as wide and as high.
            let (rx, ry) = ((a.x * w).hypot(b.x * w), (a.y * h).hypot(b.y * h));
            return format!("radial-gradient({} {} at {}% {}%{})", px(rx.max(0.01)), px(ry.max(0.01)), n4(c.x * 100.0), n4(c.y * 100.0), self.stops_css(g, seen, 0.0, 1.0));
        }
        let [from, to] = ends(g).map(|p| turned.on(p));
        let (dx, dy) = ((to.x - from.x) * w, (to.y - from.y) * h);
        let long = dx.hypot(dy).max(1e-6);
        let (ux, uy) = (dx / long, dy / long);
        // CSS draws along a line that reaches the corners.
        let line = ((w * ux).abs() + (h * uy).abs()).max(1e-6);
        let start = (from.x - 0.5) * w * ux + (from.y - 0.5) * h * uy + line / 2.0;
        format!("linear-gradient({}deg{})", cut(ux.atan2(-uy).to_degrees().rem_euclid(360.0), 2), self.stops_css(g, seen, start / line, long / line))
    }

    /// The path in the document of the picture a fill shows.
    pub fn picture(&self, fill: &Value) -> Option<&str> {
        self.pictures.get(word(&fill["pattern"]["meta"]["ux"], "uid")).map(String::as_str)
    }

    /// A fill as a background.
    pub fn fill(&self, n: &'f Value, size: [f64; 2], css: &mut Css) {
        let fill = &n["style"]["fill"];
        let seen = veil(n);
        match word(fill, "type") {
            "solid" if seen > 0.0 => css.put("background-color", self.color(&fill["color"], seen)),
            "gradient" if seen > 0.0 => css.put("background-image", self.gradient(&fill["gradient"], seen, size)),
            "pattern" => {
                let Some(file) = self.picture(fill) else { return };
                css.put("background-image", format!("url(\"../{file}\")"));
                let [x, y, w, h] = tile(fill, size);
                if is_whole(fill) {
                    css.put("background-size", if covers(fill) { "cover" } else { "100% 100%" });
                    css.put("background-position", "center")
                } else {
                    css.put("background-size", format!("{} {}", px(w), px(h)));
                    css.put("background-position", format!("{} {}", px(x), px(y)))
                }
                css.put("background-repeat", "no-repeat")
            }
            _ => {}
        }
    }

    /// The line around a box.
    pub fn line(&self, n: &'f Value, css: &mut Css) {
        let Some(s) = stroke(n) else { return };
        let w = num(&s["width"], 1.0);
        css.put("outline", format!("{} {} {}", px(w), if dashes(s).iter().any(|x| *x > 0.0) { "dashed" } else { "solid" }, self.flat(s)));
        let off = outside(s) - w;
        css.put("outline-offset", if off == 0.0 { String::new() } else { px(off) })
    }
    /// The one colour of a paint, where CSS takes no gradient.
    pub fn flat(&self, paint: &'f Value) -> String {
        if word(paint, "type") == "gradient" {
            let all = self.stops(&paint["gradient"]);
            return all.get(all.len() / 2).map_or("#000000".into(), |s| self.color(&s["color"], 1.0));
        }
        self.color(&paint["color"], 1.0)
    }

    pub fn effects(&self, n: &Value, mut body: Body, css: &mut Css) {
        let fill = &n["style"]["fill"];
        // The shadow of a line alone is seen inside it too, and that of a picture goes around what it shows. A
        // photo is seen all over, and a shadow around a box is drawn faster.
        let cutout = || self.picture(fill).is_some_and(|p| !p.ends_with(".jpg"));
        if body == Body::Box && (matches!(word(fill, "type"), "" | "none") || cutout()) {
            body = Body::Drawing
        }
        let (mut shadows, mut filter) = (vec![], vec![]);
        for s in effects(n, "dropShadow").flat_map(|p| items(&p["dropShadows"])) {
            let [x, y, r] = ["dx", "dy", "r"].map(|k| num(&s[k], 0.0));
            let c = self.color(&s["color"], 1.0);
            // The file has how far the blur spreads, CSS twice that but in a filter.
            match body {
                Body::Drawing => filter.push(format!("drop-shadow({} {} {} {c})", px(x), px(y), px(r))),
                _ => shadows.push(format!("{} {} {} {c}", px(x), px(y), px(r * 2.0))),
            }
        }
        css.put(if body == Body::Text { "text-shadow" } else { "box-shadow" }, shadows.join(", "));
        for b in effects(n, "uxdesign#blur") {
            let blur = format!("blur({})", px(num(&b["blurAmount"], 0.0).max(0.0)));
            if on(b, "backgroundEffect", false) {
                css.put("backdrop-filter", format!("{blur}{}", lighter(num(&b["brightnessAmount"], 0.0) / 100.0)))
            } else {
                filter.push(blur)
            }
        }
        css.put("filter", filter.join(" "));
        let seen = num(&n["style"]["opacity"], 1.0).clamp(0.0, 1.0);
        if seen < 0.9995 {
            css.put("opacity", cut(seen, 3))
        }
        let mix = word(&n["style"], "blendMode");
        if !matches!(mix, "normal" | "pass-through") && mix.chars().all(|c| c.is_ascii_lowercase() || c == '-') {
            css.put("mix-blend-mode", mix)
        }
    }
}

fn turned(g: &Value) -> Matrix {
    let t = &g["transform"];
    if !t.is_object() {
        return Matrix::SAME;
    }
    let [a, b, c, d, e, f] = [("a", 1.0), ("b", 0.0), ("c", 0.0), ("d", 1.0), ("tx", 0.0), ("ty", 0.0)].map(|(k, usual)| num(&t[k], usual));
    Matrix { a, b, c, d, e, f }
}
/// Where a linear gradient starts and ends, in parts of the shape.
pub fn ends(g: &Value) -> [kalka_vector::Pt; 2] {
    [pt(num(&g["x1"], 0.0), num(&g["y1"], 0.0)), pt(num(&g["x2"], 1.0), num(&g["y2"], 0.0))]
}
/// Whether a picture keeps its proportions and fills the shape.
pub fn covers(fill: &Value) -> bool {
    word(&fill["pattern"]["meta"]["ux"], "scaleBehavior") == "cover"
}
/// Whether a picture stands in the middle at its usual size.
pub fn is_whole(fill: &Value) -> bool {
    let u = &fill["pattern"]["meta"]["ux"];
    ["offsetX", "offsetY"].iter().all(|k| num(&u[*k], 0.0).abs() < 1e-3) && ["scale", "scaleX", "scaleY"].iter().all(|k| (num(&u[*k], 1.0) - 1.0).abs() < 1e-3)
}
/// Where a picture is drawn in a shape of this size.
pub fn tile(fill: &Value, [w, h]: [f64; 2]) -> [f64; 4] {
    let u = &fill["pattern"]["meta"]["ux"];
    let [iw, ih] = ["width", "height"].map(|k| num(&fill["pattern"][k], 1.0).max(1e-6));
    let (mut tw, mut th) = (w, h);
    if covers(fill) {
        let k = (w / iw).max(h / ih);
        (tw, th) = (iw * k, ih * k)
    }
    let all = num(&u["scale"], 1.0);
    let (tw, th) = (tw * all * num(&u["scaleX"], 1.0), th * all * num(&u["scaleY"], 1.0));
    [(w - tw) / 2.0 + num(&u["offsetX"], 0.0) * w, (h - th) / 2.0 + num(&u["offsetY"], 0.0) * h, tw, th]
}

/// Where a layer stands and how large it is. `drawn`: a picture or a drawing, which two distances do not stretch.
pub fn place(l: &Layer, up: Up, long: [Long; 2], drawn: bool, css: &mut Css) {
    let [x, y, w, h] = l.area;
    // A drawing with no size, as a line that lies flat has, does not show.
    let [w, h] = if drawn { [w.max(1.0), h.max(1.0)] } else { [w, h] };
    let m = &l.stands;
    let flat = Matrix { e: 0.0, f: 0.0, ..*m };
    let near = |a: f64, b: f64| (a - b).abs() < 1e-5;
    let still = near(m.a, 1.0) && near(m.d, 1.0) && near(m.b, 0.0) && near(m.c, 0.0);
    // CSS turns a box about its middle, or about the point its words start from.
    let about_words = !still && long[0] == Long::Hug;
    let pin = if about_words { pt(0.0, 0.0) } else { pt(x + w / 2.0, y + h / 2.0) };
    let to = m.on(pin);
    let corner = if still { [m.e + x, m.f + y] } else { [to.x - (pin.x - x), to.y - (pin.y - y)] };
    let u = about(l.at);
    for (i, name, [first, last], [start, end, size]) in [(0, "width", ["left", "right"], ["constraintLeft", "constraintRight", "constraintWidth"]), (1, "height", ["top", "bottom"], ["constraintTop", "constraintBottom", "constraintHeight"])] {
        let own = [w, h][i];
        if up.page {
            if long[i] == Long::Said {
                css.put(name, px(own))
            }
            continue;
        }
        let (at, room) = (corner[i] - up.area[i], up.area[i + 2]);
        let holds = |k: &str| still && long[i] == Long::Said && on(u, k, false);
        if holds(end) && holds(start) && !holds(size) && !drawn {
            css.put(first, px(at));
            css.put(last, px(room - at - own));
            continue;
        }
        if long[i] == Long::Said {
            css.put(name, px(own))
        }
        if holds(end) && !holds(start) { css.put(last, px(room - at - own)) } else { css.put(first, px(at)) }
    }
    css.put("position", if up.page { "relative" } else { "absolute" });
    if still {
        return;
    }
    let (sx, sy) = (flat.a.hypot(flat.b), flat.c.hypot(flat.d));
    let sy = if flat.det() < 0.0 { -sy } else { sy };
    let square = near(flat.a * flat.c + flat.b * flat.d, 0.0);
    let moved = if !square {
        format!("matrix({}, 0, 0)", [flat.a, flat.b, flat.c, flat.d].map(|x| cut(x, 6)).join(", "))
    } else {
        let mut all = vec![];
        let turn = cut(flat.angle(), 3);
        if turn != "0" {
            all.push(format!("rotate({turn}deg)"))
        }
        if !near(sx, 1.0) || !near(sy, 1.0) {
            all.push(format!("scale({}, {})", n4(sx), n4(sy)))
        }
        all.join(" ")
    };
    css.put("transform", moved);
    if about_words {
        css.put("transform-origin", format!("{} {}", px(-x), px(-y)))
    }
}
