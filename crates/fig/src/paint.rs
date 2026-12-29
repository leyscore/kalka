// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Fills, gradients, pictures and effects as CSS.
use crate::css::*;
use crate::kiwi::{Key, Val, key};
use crate::record::Fig;
use std::fmt::Write;

/// Whether a paint, an effect or a stop is drawn.
pub fn shows(x: Val) -> bool {
    x.get(key::visible).yes(true)
}
/// The paints of a list that show, bottom first.
pub fn paints(list: Val) -> Vec<Val> {
    list.items().filter(|x| shows(*x) && x.get(key::opacity).num(1.0) > 0.0).collect()
}
pub fn kind(p: Val<'_>) -> &str {
    p.get(key::r#type).word()
}
pub fn is_gradient(p: Val) -> bool {
    kind(p).starts_with("GRADIENT")
}
pub fn opacity(p: Val) -> f64 {
    p.get(key::opacity).num(1.0)
}
/// A blend mode CSS has, empty for the usual one and for Figma's own.
pub fn blend(v: Val) -> String {
    match v.word() {
        "" | "NORMAL" | "PASS_THROUGH" | "LINEAR_BURN" | "LINEAR_DODGE" => String::new(),
        w => w.to_ascii_lowercase().replace('_', "-"),
    }
}
/// A stop: where, and its colour.
pub fn stop(s: Val) -> (f64, Color) {
    (s.get(key::position).num(0.0), Color::of(s.get(key::color)))
}
/// The gradient's own space to the pixels of a box: a paint keeps the way back, from a box of 1 by 1.
pub fn gradient_space(p: Val, w: f64, h: f64) -> Mat {
    let m = Mat::of(p.get(key::transform)).inverse();
    Mat { a: m.a * w, b: m.b * h, c: m.c * w, d: m.d * h, e: m.e * w, f: m.f * h }
}

/// One layer of a CSS background.
struct Ground {
    image: String,
    size: String,
    place: String,
    repeat: &'static str,
}

impl Fig {
    /// The variable a solid paint follows, or its colour.
    pub fn solid(&self, p: Val) -> String {
        let var = if opacity(p) > 0.9995 { self.color_var(p) } else { String::new() };
        or(var, || Color::of(p.get(key::color)).css(opacity(p)))
    }
    /// The one colour of a paint where CSS takes no gradient: that of the middle.
    pub fn flat(&self, p: Val) -> String {
        if kind(p) == "SOLID" {
            return self.solid(p);
        }
        let mut last: Option<(f64, Color)> = None;
        for (at, c) in p.get(key::stops).items().map(stop) {
            let from = last.unwrap_or((at, c));
            if at >= 0.5 {
                let t = if at > from.0 { ((0.5 - from.0) / (at - from.0)).clamp(0.0, 1.0) } else { 0.0 };
                return from.1.mix(c, t).css(opacity(p));
            }
            last = Some((at, c))
        }
        last.map_or_else(String::new, |l| l.1.css(opacity(p)))
    }

    /// The path in the document of a paint's picture, or of its clip; empty when the file lacks it.
    pub fn media(&self, p: Val, what: Key) -> &str {
        let hash: String = p.get(what).get(key::hash).bytes().iter().map(|b| format!("{b:02x}")).collect();
        let found = self.images.get(&hash);
        if found.is_none() && !hash.is_empty() {
            self.lacks.set(true)
        }
        found.map_or("", |s| s)
    }

    /// The stops of a gradient, `from` and `span` in parts of the line CSS draws along.
    fn stops_css(&self, p: Val, from: f64, span: f64) -> String {
        let mut out = String::new();
        for s in p.get(key::stops).items() {
            let (at, color) = stop(s);
            let var = if opacity(p) > 0.9995 { self.color_var(s) } else { String::new() };
            let _ = write!(out, ", {} {}%", or(var, || color.css(opacity(p))), n2((from + at * span) * 100.0));
        }
        out
    }
    /// A gradient as a CSS image, empty for one that cannot be drawn.
    fn gradient_css(&self, p: Val, w: f64, h: f64) -> String {
        if w <= 0.0 || h <= 0.0 || !p.get(key::stops).has_items() {
            return String::new();
        }
        let m = gradient_space(p, w, h);
        let turn = |x: f64, y: f64| n2(x.atan2(-y).to_degrees().rem_euclid(360.0));
        if kind(p) == "GRADIENT_LINEAR" {
            let ((sx, sy), (ex, ey), (bx, by)) = (m.on(0.0, 0.5), m.on(1.0, 0.5), m.on(0.0, 1.5));
            // CSS goes straight across the lines of equal colour, which a skewed gradient does not.
            let (mut ux, mut uy) = (sy - by, bx - sx);
            if ux * (ex - sx) + uy * (ey - sy) < 0.0 {
                (ux, uy) = (-ux, -uy)
            }
            let long = ux.hypot(uy);
            if long < 1e-9 {
                return String::new();
            }
            (ux, uy) = (ux / long, uy / long);
            let line = (w * ux).abs() + (h * uy).abs();
            let from = (sx - w / 2.0) * ux + (sy - h / 2.0) * uy + line / 2.0;
            let span = (ex - sx) * ux + (ey - sy) * uy;
            return format!("linear-gradient({}deg{})", turn(ux, uy), self.stops_css(p, from / line, span / line));
        }
        let ((cx, cy), (ax, ay), (bx, by)) = (m.on(0.5, 0.5), m.on(1.0, 0.5), m.on(0.5, 1.0));
        let at = format!("{}% {}%", n2(cx / w * 100.0), n2(cy / h * 100.0));
        let stops = self.stops_css(p, 0.0, 1.0);
        if kind(p) == "GRADIENT_ANGULAR" {
            // Figma begins at the end of the first axis.
            return format!("conic-gradient(from {}deg at {at}{stops})", turn(ax - cx, ay - cy));
        }
        // A diamond has no CSS of its own: an ellipse that goes as far is the nearest.
        let (rx, ry) = ((ax - cx).hypot(ay - cy), (bx - cx).hypot(by - cy));
        format!("radial-gradient({}% {}% at {at}{stops})", n2(rx / w * 100.0), n2(ry / h * 100.0))
    }

    fn ground(&self, p: Val, w: f64, h: f64) -> Option<Ground> {
        let whole = |image: String| Some(Ground { image, size: "auto".into(), place: "0 0".into(), repeat: "repeat" });
        if kind(p) == "SOLID" {
            let c = self.solid(p);
            return whole(format!("linear-gradient({c}, {c})"));
        }
        if is_gradient(p) {
            return whole(self.gradient_css(p, w, h)).filter(|g| !g.image.is_empty());
        }
        let path = self.media(p, key::image);
        if !matches!(kind(p), "IMAGE" | "VIDEO") || path.is_empty() {
            return None;
        }
        let image = format!("url(\"../{path}\")");
        let once = |size: &str| Some(Ground { image: image.clone(), size: size.into(), place: "center".into(), repeat: "no-repeat" });
        match p.get(key::imageScaleMode).word() {
            "TILE" => {
                let scale = p.get(key::scale).num(1.0);
                let (iw, ih) = (p.get(key::originalImageWidth).num(0.0), p.get(key::originalImageHeight).num(0.0));
                let size = if iw > 0.0 && ih > 0.0 { format!("{} {}", px(iw * scale), px(ih * scale)) } else { "auto".into() };
                Some(Ground { image, size, place: "0 0".into(), repeat: "repeat" })
            }
            "FIT" => once("contain"),
            "STRETCH" => {
                // The matrix says which part of the picture shows; the whole of it is that much larger.
                let m = Mat::of(p.get(key::transform));
                if m.a <= 0.0 || m.d <= 0.0 || m.b.abs() > 1e-6 || m.c.abs() > 1e-6 {
                    return once("cover");
                }
                Some(Ground { image, size: format!("{} {}", px(w / m.a), px(h / m.d)), place: format!("{} {}", px(-m.e * w / m.a), px(-m.f * h / m.d)), repeat: "no-repeat" })
            }
            _ => once("cover"),
        }
    }

    /// The fills of a box: a colour when one is enough, else a background layer each, top first.
    pub fn fills(&self, paints: &[Val], w: f64, h: f64, css: &mut Style) {
        let mut rest = paints;
        if let [first, more @ ..] = paints
            && kind(*first) == "SOLID"
            && blend(first.get(key::blendMode)).is_empty()
        {
            css.put("background-color", self.solid(*first));
            rest = more
        }
        let (mut grounds, mut blends) = (vec![], vec![]);
        for p in rest.iter().rev() {
            if let Some(g) = self.ground(*p, w, h) {
                grounds.push(g);
                blends.push(or(blend(p.get(key::blendMode)), || "normal".into()))
            }
        }
        css.put("background-image", list(grounds.iter().map(|g| g.image.clone())));
        if grounds.iter().any(|g| g.image.starts_with("url(")) {
            css.put("background-size", list(grounds.iter().map(|g| g.size.clone())));
            css.put("background-position", list(grounds.iter().map(|g| g.place.clone())));
            css.put("background-repeat", list(grounds.iter().map(|g| g.repeat.into())))
        }
        if blends.iter().any(|b| b != "normal") {
            css.put("background-blend-mode", list(blends))
        }
    }

    /// Shadows and blurs. Those of a drawing or of a text follow its outline.
    pub fn effects(&self, effects: Val, on: Effects, css: &mut Style) {
        let (mut shadows, mut filter, mut backdrop) = (vec![], vec![], vec![]);
        for e in effects.items().filter(|e| shows(*e)) {
            let radius = e.get(key::radius).num(0.0);
            // Figma's blur is twice the deviation CSS asks for.
            let blur = || format!("blur({})", px(radius / 2.0));
            let kind = kind(e);
            match kind {
                "DROP_SHADOW" | "INNER_SHADOW" => {
                    let inner = kind == "INNER_SHADOW";
                    let color = or(self.color_var(e), || Color::of(e.get(key::color)).css(1.0));
                    let o = e.get(key::offset);
                    let at = format!("{} {}", px(o.get(key::x).num(0.0)), px(o.get(key::y).num(0.0)));
                    match on {
                        Effects::Box => shadows.push(format!("{}{at} {} {} {color}", if inner { "inset " } else { "" }, px(radius), px(e.get(key::spread).num(0.0)))),
                        // CSS has none inside an outline.
                        _ if inner => {}
                        Effects::Text => shadows.push(format!("{at} {} {color}", px(radius))),
                        Effects::Drawing => filter.push(format!("drop-shadow({at} {} {color})", px(radius / 2.0))),
                    }
                }
                "LAYER_BLUR" | "FOREGROUND_BLUR" => filter.push(blur()),
                "BACKGROUND_BLUR" => backdrop.push(blur()),
                _ => {}
            }
        }
        css.put(if on == Effects::Text { "text-shadow" } else { "box-shadow" }, list(shadows));
        css.put("filter", filter.join(" "));
        css.put("backdrop-filter", backdrop.join(" "))
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Effects {
    Box,
    Text,
    Drawing,
}
