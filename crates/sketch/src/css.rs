// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer looks like, as CSS: its place, paints, lines and effects.
use crate::{Sketch, layout, pair, shape};
use kalka_foreign::{Css, color_css, cut, items, n4, num, on, px, word};
use serde_json::Value;

/// What is around a layer.
#[derive(Clone, Copy)]
pub struct Up {
    pub kind: Kind,
    /// Where its places count from.
    pub from: [f64; 2],
    pub size: [f64; 2],
    /// Its symbol is shown in other sizes too: what is in it follows.
    pub grows: bool,
}
#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Page,
    /// It places what it holds by hand.
    Free,
    Row,
    Column,
}
impl Up {
    pub const PAGE: Up = Up { kind: Kind::Page, from: [0.0; 2], size: [0.0; 2], grows: false };
}

fn percent(x: f64) -> String {
    n4(x * 100.0) + "%"
}

/// Red, green, blue and what is seen of it.
pub fn rgba(c: &Value) -> [f64; 4] {
    [num(&c["red"], 0.0), num(&c["green"], 0.0), num(&c["blue"], 0.0), num(&c["alpha"], 1.0)].map(|x| x.clamp(0.0, 1.0))
}
/// The names of the blend modes, by Sketch's numbers.
fn blend(settings: &Value) -> &'static str {
    const NAMES: [&str; 18] = [
        "", "darken", "multiply", "color-burn", "lighten", "screen", "color-dodge", "overlay", "soft-light", "hard-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity", "plus-darker",
        "plus-lighter",
    ];
    NAMES.get(num(&settings["blendMode"], 0.0) as usize).filter(|n| **n != "plus-darker").map_or("", |n| n)
}
/// How much of a paint is seen.
pub fn seen(paint: &Value) -> f64 {
    num(&paint["contextSettings"]["opacity"], 1.0).clamp(0.0, 1.0)
}
pub fn frame(n: &Value) -> [f64; 4] {
    let f = &n["frame"];
    [num(&f["x"], 0.0), num(&f["y"], 0.0), num(&f["width"], 0.0).max(0.0), num(&f["height"], 0.0).max(0.0)]
}

/// What a paint is: Sketch says it by a number.
#[derive(PartialEq)]
pub enum Fill {
    Color,
    Gradient,
    Picture,
    Other,
}
pub fn fill_type(p: &Value) -> Fill {
    match num(&p["fillType"], 0.0) as i64 {
        0 => Fill::Color,
        1 => Fill::Gradient,
        4 => Fill::Picture,
        _ => Fill::Other,
    }
}
/// The paints or the effects that show, bottom first.
pub fn shown<'v>(style: &'v Value, list: &str) -> impl Iterator<Item = &'v Value> {
    items(&style[list]).iter().filter(|x| on(x, "isEnabled", true) && seen(x) > 0.0)
}
/// The lines around a layer, bottom first.
pub fn borders(style: &Value) -> Vec<&Value> {
    shown(style, "borders").filter(|b| num(&b["thickness"], 1.0) > 0.0).collect()
}
pub fn dashes(style: &Value) -> Vec<f64> {
    items(&style["borderOptions"]["dashPattern"]).iter().map(|x| num(x, 0.0).max(0.0)).collect()
}

/// What shadows and blurs are drawn on: a text and a drawing have them around their outline.
#[derive(Clone, Copy, PartialEq)]
pub enum Body {
    Box,
    Text,
    Drawing,
}

impl Sketch<'_> {
    /// A colour, or the variable made of its swatch when nothing changes it.
    pub fn color(&self, c: &Value, seen: f64) -> String {
        let mut x = rgba(c);
        if let Some((var, is)) = self.swatches.get(word(c, "swatchID"))
            && seen > 0.9995
            && is.iter().zip(x).all(|(a, b)| (a - b).abs() < 0.003)
        {
            return var.clone();
        }
        x[3] *= seen;
        color_css(x)
    }
    /// The stops of a gradient: `from` and `span` in parts of the line they are along.
    fn stops(&self, p: &Value, from: f64, span: f64) -> String {
        items(&p["gradient"]["stops"]).iter().map(|s| format!(", {} {}%", self.color(&s["color"], seen(p)), cut((from + num(&s["position"], 0.0) * span) * 100.0, 2))).collect()
    }
    /// The one colour of a paint, where CSS takes no gradient.
    pub fn flat(&self, p: &Value) -> String {
        match fill_type(p) {
            Fill::Gradient => {
                let all = items(&p["gradient"]["stops"]);
                all.get(all.len() / 2).map_or(String::new(), |s| self.color(&s["color"], seen(p)))
            }
            _ => self.color(&p["color"], seen(p)),
        }
    }
    fn gradient(&self, p: &Value, [w, h]: [f64; 2]) -> String {
        let g = &p["gradient"];
        if items(&g["stops"]).is_empty() || w <= 0.0 || h <= 0.0 {
            return String::new();
        }
        let (from, to) = (pair(word(g, "from"), [0.5, 0.0]), pair(word(g, "to"), [0.5, 1.0]));
        let (dx, dy) = ((to[0] - from[0]) * w, (to[1] - from[1]) * h);
        let (long, at) = (dx.hypot(dy).max(1e-6), format!("{} {}", percent(from[0]), percent(from[1])));
        match num(&g["gradientType"], 0.0) as i64 {
            0 => {
                let (ux, uy) = (dx / long, dy / long);
                // CSS draws along a line that reaches the corners.
                let line = ((w * ux).abs() + (h * uy).abs()).max(1e-6);
                let start = (from[0] - 0.5) * w * ux + (from[1] - 0.5) * h * uy + line / 2.0;
                format!("linear-gradient({}deg{})", cut(ux.atan2(-uy).to_degrees().rem_euclid(360.0), 2), self.stops(p, start / line, long / line))
            }
            1 => {
                // The second axis of its ellipse, as a part of the first; 0 for a circle.
                let part = num(&g["elipseLength"], 0.0);
                let across = if part > 0.0 { long * part } else { long };
                let (rx, ry) = if dx.abs() > dy.abs() { (long, across) } else { (across, long) };
                format!("radial-gradient({} {} at {at}{})", px(rx), px(ry), self.stops(p, 0.0, 1.0))
            }
            _ => format!("conic-gradient(from 90deg at 50% 50%{})", self.stops(p, 0.0, 1.0)),
        }
    }

    /// The path in the document of a picture a file refers to.
    pub fn picture(&self, image: &Value) -> Option<&str> {
        self.pictures.get(word(image, "_ref")).map(String::as_str)
    }

    /// Fills as backgrounds: a colour when one is enough, else a layer for each, the topmost first.
    pub fn fills(&self, style: &Value, size: [f64; 2], css: &mut Css) {
        let all: Vec<&Value> = shown(style, "fills").collect();
        let mut rest = &all[..];
        if let [first, more @ ..] = rest
            && fill_type(first) == Fill::Color
            && blend(&first["contextSettings"]).is_empty()
        {
            css.put("background-color", self.color(&first["color"], seen(first)));
            rest = more
        }
        let mut layers: Vec<[String; 5]> = vec![];
        for p in rest.iter().rev() {
            let (mut side, mut place, mut repeat) = ("auto".to_string(), "0 0", "repeat");
            let image = match fill_type(p) {
                Fill::Color => {
                    let c = self.color(&p["color"], seen(p));
                    format!("linear-gradient({c}, {c})")
                }
                Fill::Gradient => self.gradient(p, size),
                Fill::Picture => {
                    let kind = num(&p["patternFillType"], 1.0) as i64;
                    let scale = num(&p["patternTileScale"], 1.0);
                    if kind == 0 {
                        if let Some([w, _]) = self.sizes.get(word(&p["image"], "_ref")).filter(|_| (scale - 1.0).abs() > 1e-3) {
                            side = px(w * scale)
                        }
                    } else {
                        side = ["", "cover", "100% 100%", "contain"].get(kind as usize).map_or("cover", |s| s).into();
                        (place, repeat) = ("center", "no-repeat")
                    }
                    self.picture(&p["image"]).map_or(String::new(), |f| format!("url(\"../{f}\")"))
                }
                Fill::Other => String::new(),
            };
            if !image.is_empty() {
                let mix = match blend(&p["contextSettings"]) {
                    "" => "normal",
                    b => b,
                };
                layers.push([image, side, place.into(), repeat.into(), mix.into()])
            }
        }
        let list = |i: usize| layers.iter().map(|l| &*l[i]).collect::<Vec<_>>().join(", ");
        css.put("background-image", list(0));
        if layers.iter().any(|l| l[0].starts_with("url(")) {
            css.put("background-size", list(1));
            css.put("background-position", list(2));
            css.put("background-repeat", list(3))
        }
        if layers.iter().any(|l| l[4] != "normal") {
            css.put("background-blend-mode", list(4))
        }
    }

    /// The lines around a box, the topmost as its outline. The others are given back, as shadows.
    pub fn lines(&self, style: &Value, css: &mut Css) -> Vec<String> {
        let mut all = borders(style);
        let Some(top) = all.pop() else { return vec![] };
        let w = num(&top["thickness"], 1.0);
        css.put("outline", format!("{} {} {}", px(w), if dashes(style).iter().any(|x| *x > 0.0) { "dashed" } else { "solid" }, self.flat(top)));
        css.put("outline-offset", match num(&top["position"], 0.0) as i64 { 1 => px(-w), 0 => px(-w / 2.0), _ => String::new() });
        let ring = |b: &&Value| {
            let (w, c) = (num(&b["thickness"], 1.0), self.flat(b));
            match num(&b["position"], 0.0) as i64 {
                1 => vec![format!("inset 0 0 0 {} {c}", px(w))],
                0 => vec![format!("0 0 0 {} {c}", px(w / 2.0)), format!("inset 0 0 0 {} {c}", px(w / 2.0))],
                _ => vec![format!("0 0 0 {} {c}", px(w))],
            }
        };
        all.iter().rev().flat_map(ring).collect()
    }

    /// Shadows and blurs. `rings`: shadows that are lines.
    pub fn effects(&self, style: &Value, body: Body, rings: Vec<String>, css: &mut Css) {
        let (mut shadows, mut filter) = (rings, vec![]);
        for (list, inner) in [("innerShadows", true), ("shadows", false)] {
            let mut all: Vec<&Value> = shown(style, list).collect();
            all.reverse();
            for s in all {
                let color = self.color(&s["color"], seen(s));
                let [x, y, blur, spread] = ["offsetX", "offsetY", "blurRadius", "spread"].map(|k| num(&s[k], 0.0));
                match body {
                    Body::Box => shadows.push(format!("{}{} {} {} {} {color}", if inner { "inset " } else { "" }, px(x), px(y), px(blur), px(spread))),
                    // CSS has none inside an outline.
                    _ if inner => {}
                    Body::Text => shadows.push(format!("{} {} {} {color}", px(x), px(y), px(blur))),
                    Body::Drawing => filter.push(format!("drop-shadow({} {} {} {color})", px(x), px(y), px(blur / 2.0))),
                }
            }
        }
        css.put(if body == Body::Text { "text-shadow" } else { "box-shadow" }, shadows.join(", "));
        // Newer files may list several.
        let one = [&style["blur"]];
        let blurs: Vec<&Value> = one.into_iter().filter(|b| b.is_object()).chain(items(&style["blurs"])).filter(|b| on(b, "isEnabled", false)).collect();
        for b in blurs {
            let r = num(&b["radius"], 0.0);
            match num(&b["type"], 0.0) as i64 {
                0 if r > 0.0 => filter.push(format!("blur({})", px(r))),
                3 => {
                    // As Sketch writes this blur in the CSS it gives.
                    let mut all = format!("blur({})", px(r * std::f64::consts::E));
                    let more = num(&b["saturation"], 1.0);
                    if (more - 1.0).abs() > 1e-3 {
                        all = format!("saturate({}) {all}", n4(more))
                    }
                    css.put("backdrop-filter", all)
                }
                _ => {}
            }
        }
        let c = &style["colorControls"];
        if on(c, "isEnabled", false) {
            for (name, key, usual) in [("brightness", "brightness", 0.0), ("contrast", "contrast", 1.0), ("saturate", "saturation", 1.0), ("hue-rotate", "hue", 0.0)] {
                let x = num(&c[key], usual);
                if (x - usual).abs() > 1e-3 {
                    filter.push(match key {
                        "hue" => format!("hue-rotate({}rad)", n4(x)),
                        "brightness" => format!("brightness({})", n4(1.0 + x)),
                        _ => format!("{name}({})", n4(x)),
                    })
                }
            }
        }
        css.put("filter", filter.join(" "));
        let settings = &style["contextSettings"];
        let part = num(&settings["opacity"], 1.0);
        if part < 0.9995 {
            css.put("opacity", n4(part.max(0.0)))
        }
        css.put("mix-blend-mode", blend(settings))
    }
}

/// Which of a layer's sides keep their distance or their length, along one line. Sketch says it the
/// other way round: a bit for each that may change.
struct Holds {
    start: bool,
    size: bool,
    end: bool,
}
fn holds(n: &Value, wide: bool) -> Holds {
    let free = num(&n["resizingConstraint"], 63.0) as i64;
    let [end, size, start] = if wide { [1, 2, 4] } else { [8, 16, 32] }.map(|b| free & b == 0);
    Holds { start, size, end }
}

/// Where a layer stands and how large it is. `hug`: the sides that something else gives, such as what it holds.
/// `drawn`: a picture or a drawing, which two distances do not stretch.
pub fn place(n: &Value, up: Up, hug: [bool; 2], drawn: bool, css: &mut Css) {
    let [x, y, w, h] = frame(n);
    let mut at = Css::default();
    for (i, wide) in [(0, true), (1, false)] {
        let (long, start, room) = ([w, h][i], [x, y][i] - up.from[i], up.size[i]);
        let (name, first, last) = if wide { ("width", "left", "right") } else { ("height", "top", "bottom") };
        let own = |css: &mut Css| if !hug[i] { css.put(name, px(long)) };
        if up.kind != Kind::Free {
            own(css);
            continue;
        }
        let end = room - start - long;
        let k = holds(n, wide);
        if k.start && k.end && !hug[i] {
            at.put(first, px(start));
            if drawn { css.put(name, format!("calc(100% - {})", px(start + end))) } else { at.put(last, px(end)) }
        } else if k.end && !k.start {
            if k.size || !up.grows || room <= 0.0 { own(css) } else if !hug[i] { css.put(name, percent(long / room)) }
            at.put(last, px(end))
        } else if !up.grows || room <= 0.0 || k.start && k.size {
            own(css);
            at.put(first, px(start))
        } else if k.size || hug[i] {
            own(css);
            let off = start - room / 2.0;
            at.put(first, if k.start { px(start) } else { format!("calc(50% {} {})", if off < 0.0 { "-" } else { "+" }, px(off.abs())) })
        } else {
            css.put(name, percent(long / room));
            at.put(first, if k.start { px(start) } else { percent(start / room) })
        }
    }
    if up.kind == Kind::Free {
        css.put("position", "absolute");
        css.0.push_str("; ");
        css.0.push_str(&at.0)
    } else if up.kind != Kind::Page {
        css.put("position", "relative");
        css.put("flex-shrink", "0")
    }
    let turn = num(&n["rotation"], 0.0) % 360.0;
    let flip = shape::flips(n);
    let mut moved = vec![];
    if turn.abs() > 1e-4 {
        // Sketch turns against the clock.
        moved.push(format!("rotate({}deg)", n4(-turn)))
    }
    if flip != [1.0, 1.0] {
        moved.push(format!("scale({}, {})", flip[0], flip[1]))
    }
    css.put("transform", moved.join(" "))
}

/// Has a layer placed by hand keep its end where it is, when it grows with what it holds the way
/// `laid`, the group or the symbol it shows, says.
pub fn hold_end(n: &Value, laid: &Value, hug: [bool; 2], up: Up, css: &mut Css) {
    if up.kind != Kind::Free || layout::anchor(laid) != 2 {
        return;
    }
    let [x, y, w, h] = frame(n);
    for (i, (first, last)) in [("left", "right"), ("top", "bottom")].into_iter().enumerate() {
        if hug[i] {
            let end = up.size[i] - ([x, y][i] - up.from[i] + [w, h][i]);
            let mut out = Css::default();
            for (k, v) in kalka_doc::decls(&css.0).filter(|d| d.0 != first && d.0 != last) {
                out.put(k, v)
            }
            out.put(last, px(end));
            *css = out
        }
    }
}
