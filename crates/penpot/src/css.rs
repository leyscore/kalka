// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer looks like, as CSS: its paints, lines and effects.
use crate::{Penpot, num, on};
use kalka_foreign::{items, word};
use kalka_style::color::Rgba;
use serde_json::{Value, json};
use std::borrow::Cow;

pub use crate::geometry::stretches;

/// The declarations of a layer.
#[derive(Default)]
pub struct Css(pub String);
impl Css {
    /// An empty value, or an empty name, adds none.
    pub fn put(&mut self, name: &str, value: impl AsRef<str>) {
        let value = value.as_ref();
        if !value.is_empty() && !name.is_empty() {
            for s in [if self.0.is_empty() { "" } else { "; " }, name, ": ", value] {
                self.0.push_str(s)
            }
        }
    }
    /// Says a value another way, when it is this one.
    pub fn say(&mut self, name: &str, is: &str, now: &str) {
        let (from, to) = (format!("{name}: {is}"), format!("{name}: {now}"));
        self.0 = self.0.split("; ").map(|d| if d == from { &to } else { d }).collect::<Vec<_>>().join("; ")
    }
    pub fn add(&mut self, o: &Css) {
        if !o.0.is_empty() {
            self.0.push_str("; ");
            self.0.push_str(&o.0)
        }
    }
}

/// A number with at most `most` decimals.
pub fn cut(x: f64, most: i32) -> String {
    let part = 10f64.powi(most);
    let x = (x * part).round() / part;
    if x == 0.0 { "0".into() } else { x.to_string() }
}
/// Two decimals: the file's own numbers are off by less, one copy from another.
pub fn px(x: f64) -> String {
    cut(x, 2) + "px"
}
pub fn n4(x: f64) -> String {
    cut(x, 4)
}
pub fn percent(x: f64) -> String {
    cut(x * 100.0, 3) + "%"
}
/// Top, right, bottom, left, as short as CSS has it.
pub fn sides([t, r, b, l]: [f64; 4]) -> String {
    if [r, b, l].iter().all(|x| *x == t) {
        px(t)
    } else if t == b && r == l {
        format!("{} {}", px(t), px(r))
    } else {
        [t, r, b, l].map(px).join(" ")
    }
}

/// Red, green, blue and what is seen of it, from the two things a file says of a colour.
pub fn rgba(hex: &Value, seen: &Value) -> [f64; 4] {
    let c = hex.as_str().and_then(Rgba::parse).unwrap_or(Rgba::BLACK);
    [f64::from(c.r), f64::from(c.g), f64::from(c.b), f64::from(c.a) * num(seen, 1.0).clamp(0.0, 1.0)]
}
pub fn color([r, g, b, a]: [f64; 4]) -> String {
    let [r, g, b] = [r, g, b].map(|x| (x * 255.0).round() as u8);
    if a > 0.9995 { format!("#{r:02x}{g:02x}{b:02x}") } else { format!("rgba({r}, {g}, {b}, {})", cut(a, 3)) }
}

/// What shadows and blurs are drawn on: a text and a drawing have them around their outline.
#[derive(Clone, Copy, PartialEq)]
pub enum Body {
    Box,
    Text,
    Drawing,
}

/// The paints of a layer, the topmost first. `n` may be a run of a text.
pub fn paints(n: &Value) -> Vec<Cow<'_, Value>> {
    if let Some(all) = n["fills"].as_array() {
        if all.is_empty()
            && let Some(p) = imported(n)
        {
            return vec![Cow::Owned(p)];
        }
        return all.iter().map(Cow::Borrowed).collect();
    }
    // Older files have the one paint among the rest of the layer.
    if ["fillColor", "fillColorGradient", "fillImage"].iter().any(|k| !n[k].is_null()) { vec![Cow::Borrowed(n)] } else { imported(n).map(Cow::Owned).into_iter().collect() }
}
/// The paint that an imported drawing has under its own names.
fn imported(n: &Value) -> Option<Value> {
    let a = &n["svgAttrs"];
    let fill = [&a["style"]["fill"], &a["fill"]].into_iter().find_map(Value::as_str)?;
    if word(n, "type") == "group" {
        return None;
    }
    let Some(id) = fill.trim().strip_prefix("url(#").and_then(|s| s.strip_suffix(')')) else {
        return Rgba::parse(fill).map(|_| json!({ "fillColor": fill, "fillOpacity": num(&a["fillOpacity"], 1.0) }));
    };
    let def = &n["svgDefs"][id];
    let (kind, usual) = match word(def, "tag") {
        "linearGradient" => ("linear", ["0", "0", "1", "0"]),
        "radialGradient" => ("radial", ["0.5", "0.5", "1", "0.5"]),
        _ => return None,
    };
    let at = &def["attrs"];
    let part = |k: &str, usual: &str| {
        let s = at[k].as_str().unwrap_or(usual).trim();
        let x: f64 = s.trim_end_matches('%').parse().unwrap_or(0.0);
        if s.ends_with('%') { x / 100.0 } else { x }
    };
    let stops: Vec<Value> = items(&def["content"])
        .iter()
        .filter(|s| word(s, "tag") == "stop")
        .map(|s| {
            let a = &s["attrs"];
            let said = |k: &str| if a["style"][k].is_null() { a[k].clone() } else { a["style"][k].clone() };
            let at = a["offset"].as_str().unwrap_or("0").trim();
            let x: f64 = at.trim_end_matches('%').parse().unwrap_or(0.0);
            json!({ "color": said("stopColor"), "opacity": num(&said("stopOpacity"), 1.0), "offset": if at.ends_with('%') { x / 100.0 } else { x } })
        })
        .collect();
    if stops.is_empty() {
        return None;
    }
    if word(at, "gradientUnits") == "userSpaceOnUse" {
        // Told in the lengths of a drawing that is gone: one of its colours stands for it.
        let s = &stops[stops.len() / 2];
        return Some(json!({ "fillColor": s["color"], "fillOpacity": s["opacity"] }));
    }
    let [x1, y1, x2, y2] = if kind == "linear" {
        [part("x1", usual[0]), part("y1", usual[1]), part("x2", usual[2]), part("y2", usual[3])]
    } else {
        let (x, y) = (part("cx", usual[0]), part("cy", usual[1]));
        [x, y, x + part("r", "0.5"), y]
    };
    Some(json!({ "fillColorGradient": { "type": kind, "startX": x1, "startY": y1, "endX": x2, "endY": y2, "width": 1, "stops": stops } }))
}

/// The lines around a layer, the topmost first.
pub fn strokes(n: &Value) -> Vec<&Value> {
    let shown = |s: &&Value| {
        !matches!(word(s, "strokeStyle"), "none") && widths(s).iter().any(|w| *w > 0.0) && ["strokeColor", "strokeColorGradient", "strokeImage"].iter().any(|k| !s[k].is_null())
    };
    match n["strokes"].as_array() {
        Some(all) => all.iter().filter(shown).collect(),
        // Older files have the one line among the rest of the layer.
        None => [n].into_iter().filter(|n| !word(n, "strokeStyle").is_empty()).filter(shown).collect(),
    }
}
/// How thick a line is at the top, the right, the bottom and the left.
pub fn widths(s: &Value) -> [f64; 4] {
    let all = num(&s["strokeWidth"], 1.0).max(0.0);
    ["strokeWidthTop", "strokeWidthRight", "strokeWidthBottom", "strokeWidthLeft"].map(|k| num(&s[k], all).max(0.0))
}

/// Where a gradient goes, in parts of its layer's sides, and how wide a round one is for its length.
pub struct Ramp {
    pub from: [f64; 2],
    pub way: [f64; 2],
    pub wide: f64,
}
pub fn ramp(g: &Value) -> Ramp {
    let [x, y, x2, y2] = ["startX", "startY", "endX", "endY"].map(|k| num(&g[k], 0.0));
    Ramp { from: [x, y], way: [x2 - x, y2 - y], wide: num(&g["width"], 1.0).abs().max(1e-3) }
}

impl Penpot<'_> {
    /// A colour of a paint or a line, or the variable made of the colour it names when that is still the same.
    /// `kind`: `fill` or `stroke`, as the names of its fields begin.
    pub fn color(&self, n: &Value, p: &Value, kind: &str) -> String {
        let is = rgba(&p[format!("{kind}Color")], &p[format!("{kind}Opacity")]);
        let css = color(is);
        let said = self.token(n, if kind == "fill" { "fill" } else { "strokeColor" }, &css);
        if said != css {
            return said;
        }
        let named = (word(p, &format!("{kind}ColorRefFile")), word(p, &format!("{kind}ColorRefId")));
        match self.colors.get(&named) {
            Some((var, c)) if c.iter().zip(is).all(|(a, b)| (a - b).abs() < 0.003) => var.clone(),
            _ => css,
        }
    }
    /// The one colour of a paint, where CSS takes no gradient.
    pub fn flat(&self, n: &Value, p: &Value, kind: &str) -> String {
        let stops = items(&p[format!("{kind}ColorGradient")]["stops"]);
        match stops.get(stops.len() / 2) {
            Some(s) => color(rgba(&s["color"], &s["opacity"])),
            None => self.color(n, p, kind),
        }
    }

    pub fn gradient(&self, p: &Value, [w, h]: [f64; 2]) -> String {
        let g = &p["fillColorGradient"];
        let r = ramp(g);
        let long = r.way[0].hypot(r.way[1]);
        let mut stops: Vec<&Value> = items(&g["stops"]).iter().collect();
        if stops.is_empty() || long < 1e-6 || w <= 0.0 || h <= 0.0 {
            return String::new();
        }
        stops.sort_by(|a, b| num(&a["offset"], 0.0).total_cmp(&num(&b["offset"], 0.0)));
        let faded = num(&p["fillOpacity"], 1.0).clamp(0.0, 1.0);
        let list = |along: &dyn Fn(f64) -> f64| -> String {
            stops
                .iter()
                .map(|s| {
                    let [red, green, blue, a] = rgba(&s["color"], &s["opacity"]);
                    format!(", {} {}%", color([red, green, blue, a * faded]), cut(along(num(&s["offset"], 0.0)) * 100.0, 2))
                })
                .collect()
        };
        if word(g, "type") == "radial" {
            // Both radii in parts of the sides: CSS has none that is turned, the nearest that stands stands for it.
            let flat = r.way[0].abs() > r.way[1].abs();
            let (rx, ry) = if flat { (long * w, long * r.wide * h) } else { (long * r.wide * w, long * h) };
            return format!("radial-gradient({} {} at {} {}{})", px(rx), px(ry), percent(r.from[0]), percent(r.from[1]), list(&|t| t));
        }
        // It is told in parts of the sides, so that it leans as its box does. How much it grows for each
        // pixel across and down says the same as CSS does with an angle.
        let grow = [r.way[0] / w / (long * long), r.way[1] / h / (long * long)];
        let steep = grow[0].hypot(grow[1]);
        let u = [grow[0] / steep, grow[1] / steep];
        let line = (w * u[0]).abs() + (h * u[1]).abs();
        let middle = ((0.5 - r.from[0]) * r.way[0] + (0.5 - r.from[1]) * r.way[1]) / (long * long);
        format!("linear-gradient({}deg{})", cut(u[0].atan2(-u[1]).to_degrees().rem_euclid(360.0), 2), list(&|t| (t - middle) / (steep * line) + 0.5))
    }

    /// Fills as backgrounds: a colour when one is enough, else a layer for each, the topmost first.
    pub fn fills(&self, n: &Value, css: &mut Css) {
        let mut all = paints(n);
        let r = &n["selrect"];
        let size = [num(&r["width"], 0.0), num(&r["height"], 0.0)];
        if word(n, "type") == "image" {
            all.push(Cow::Owned(json!({ "fillImage": { "id": n["metadata"]["id"] } })))
        }
        if let Some(last) = all.last()
            && last["fillColorGradient"].is_null()
            && last["fillImage"].is_null()
            && !last["fillColor"].is_null()
        {
            css.put("background-color", self.color(n, last, "fill"));
            all.pop();
        }
        let mut layers: Vec<(String, &str)> = vec![];
        for p in &all {
            let image = if !p["fillImage"].is_null() {
                let side = if on(&p["fillImage"], "keepAspectRatio") { "cover" } else { "100% 100%" };
                if let Some(f) = self.picture(word(&p["fillImage"], "id")) {
                    layers.push((format!("url(\"../{f}\")"), side))
                }
                continue;
            } else if !p["fillColorGradient"].is_null() {
                self.gradient(p, size)
            } else {
                let c = self.color(n, p, "fill");
                format!("linear-gradient({c}, {c})")
            };
            if !image.is_empty() {
                layers.push((image, "auto"))
            }
        }
        let list = |f: &dyn Fn(&(String, &str)) -> String| layers.iter().map(f).collect::<Vec<_>>().join(", ");
        css.put("background-image", list(&|l| l.0.clone()));
        if layers.iter().any(|l| l.1 != "auto") {
            css.put("background-size", list(&|l| l.1.into()));
            css.put("background-position", list(&|l| if l.1 == "auto" { "0 0" } else { "center" }.into()));
            css.put("background-repeat", list(&|l| if l.1 == "auto" { "repeat" } else { "no-repeat" }.into()))
        }
    }
    /// Whether a frame has a ground that casts its shadow, rather than what it holds.
    pub fn has_ground(&self, n: &Value) -> bool {
        paints(n).iter().any(|p| num(&p["fillOpacity"], 1.0) > 0.0)
    }
    /// Whether CSS has all that a shape is drawn with, as a box.
    pub fn is_box(&self, n: &Value) -> bool {
        strokes(n).iter().all(|s| s["strokeColorGradient"].is_null() && s["strokeImage"].is_null())
    }

    pub fn corners(&self, n: &Value, css: &mut Css) {
        if word(n, "type") == "circle" {
            return css.put("border-radius", "50%");
        }
        let one = num(&n["rx"], 0.0);
        let r = ["r1", "r2", "r3", "r4"];
        let is = r.map(|k| num(&n[k], one).max(0.0));
        let said = [0, 1, 2, 3].map(|i| self.token(n, r[i], &px(is[i])));
        if is == [0.0; 4] && said.iter().all(|s| !s.starts_with("var(")) {
            return;
        }
        css.put("border-radius", if said.iter().all(|s| *s == said[0]) { said[0].clone() } else { said.join(" ") })
    }

    /// The lines around a box, the topmost as its outline. The others are given back, as shadows.
    pub fn lines(&self, n: &Value, css: &mut Css) -> Vec<String> {
        let mut rings = vec![];
        for (i, s) in strokes(n).into_iter().enumerate() {
            let (c, w) = (self.flat(n, s, "stroke"), widths(s));
            let place = word(s, "strokeAlignment");
            if w.iter().any(|x| *x != w[0]) {
                // A line of its own thickness on each side is a shadow without a blur on each.
                for (j, [x, y]) in [[0.0, 1.0], [-1.0, 0.0], [0.0, -1.0], [1.0, 0.0]].into_iter().enumerate() {
                    if w[j] > 0.0 {
                        rings.push(format!("inset {} {} 0 0 {c}", px(x * w[j]), px(y * w[j])))
                    }
                }
            } else if i == 0 {
                let w = w[0];
                let style = match word(s, "strokeStyle") {
                    "dotted" => "dotted",
                    "dashed" | "mixed" => "dashed",
                    _ => "solid",
                };
                css.put("outline", format!("{} {style} {c}", self.token(n, "strokeWidth", &px(w))));
                css.put("outline-offset", match place { "inner" => px(-w), "outer" => String::new(), _ => px(-w / 2.0) })
            } else {
                let w = w[0];
                match place {
                    "inner" => rings.push(format!("inset 0 0 0 {} {c}", px(w))),
                    "outer" => rings.push(format!("0 0 0 {} {c}", px(w))),
                    _ => rings.extend([format!("0 0 0 {} {c}", px(w / 2.0)), format!("inset 0 0 0 {} {c}", px(w / 2.0))]),
                }
            }
        }
        rings
    }

    /// Shadows, blurs, and how a layer goes with those under it. `rings`: shadows that are lines.
    pub fn effects(&self, n: &Value, body: Body, rings: Vec<String>, css: &mut Css) {
        let (mut shadows, mut filter) = (rings, vec![]);
        for s in items(&n["shadow"]).iter().filter(|s| !on(s, "hidden")) {
            let c = &s["color"];
            let ink = color(rgba(&c["color"], &c["opacity"]));
            let [x, y, blur, spread] = ["offsetX", "offsetY", "blur", "spread"].map(|k| num(&s[k], 0.0));
            let inner = word(s, "style") == "inner-shadow";
            match body {
                Body::Box => shadows.push(format!("{}{} {} {} {} {ink}", if inner { "inset " } else { "" }, px(x), px(y), px(blur.max(0.0)), px(spread))),
                // CSS has none inside an outline.
                _ if inner => {}
                Body::Text => shadows.push(format!("{} {} {} {ink}", px(x), px(y), px(blur.max(0.0)))),
                Body::Drawing => filter.push(format!("drop-shadow({} {} {} {ink})", px(x), px(y), px(blur.max(0.0) / 2.0))),
            }
        }
        css.put(if body == Body::Text { "text-shadow" } else { "box-shadow" }, shadows.join(", "));
        let blurred = |b: &Value| if b.is_object() && !on(b, "hidden") { num(&b["value"], 0.0) } else { 0.0 };
        let (own, behind) = (blurred(&n["blur"]), blurred(&n["backgroundBlur"]));
        if own > 0.0 {
            filter.push(format!("blur({})", px(own)))
        }
        css.put("filter", filter.join(" "));
        if behind > 0.0 {
            css.put("backdrop-filter", format!("blur({})", px(behind / 2.0)))
        }
        let part = num(&n["opacity"], 1.0).clamp(0.0, 1.0);
        if part < 0.9995 {
            css.put("opacity", self.token(n, "opacity", &n4(part)))
        }
        let mix = word(n, "blendMode");
        const KNOWN: [&str; 15] = ["darken", "multiply", "color-burn", "lighten", "screen", "color-dodge", "overlay", "soft-light", "hard-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"];
        css.put("mix-blend-mode", if KNOWN.contains(&mix) { mix } else { "" })
    }
}
