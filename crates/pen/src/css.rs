// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a node looks like, as CSS.
use crate::shape::is_drawn;
use crate::{Pen, each, or, word};
use serde_json::Value;

/// What is around a layer: the page, a layer that places what it holds by hand, or one that lays it out,
/// and whether that one is as long as what it holds.
#[derive(Clone, Copy, PartialEq)]
pub enum Around {
    Page,
    Free,
    Row { hugs: bool },
    Column { hugs: bool },
}
impl Around {
    pub fn of(n: &Value) -> Around {
        match flow_of(n) {
            "row" => Around::Row { hugs: hugs(&n["width"]) },
            "column" => Around::Column { hugs: hugs(&n["height"]) },
            _ => Around::Free,
        }
    }
}

/// How a node lays out what it holds; a frame that does not say puts it in a row.
fn flow_of(n: &Value) -> &'static str {
    match word(n, "layout") {
        "row" | "horizontal" => "row",
        "column" | "vertical" => "column",
        "" if word(n, "type") == "frame" => "row",
        _ => "",
    }
}
fn is_hug(s: &str) -> bool {
    s.starts_with("fit_content") || s.starts_with("hug_content")
}
/// The size a side has when nothing else gives it one: `fit_content(300)`.
fn least(s: &str) -> Option<f64> {
    s.split_once('(').and_then(|s| s.1.trim_end_matches(')').parse().ok()).filter(|x| *x > 0.0)
}
fn hugs(side: &Value) -> bool {
    side.is_null() || side.as_str().is_some_and(is_hug)
}
pub fn is_words(kind: &str) -> bool {
    kind == "text" || kind == "icon_font"
}

/// The declarations of a layer.
#[derive(Default)]
pub struct Css(pub String);
impl Css {
    /// An empty value adds none.
    pub fn put(&mut self, name: &str, value: impl AsRef<str>) {
        let value = value.as_ref();
        if !value.is_empty() {
            for s in [if self.0.is_empty() { "" } else { "; " }, name, ": ", value] {
                self.0.push_str(s)
            }
        }
    }
}

/// What a file says cannot end the declaration it goes in.
pub fn safe(s: &str) -> String {
    s.replace([';', '{', '}', '<', '\n'], "")
}
/// A number with at most four decimals.
pub fn n4(x: f64) -> String {
    let x = (x * 1e4).round() / 1e4;
    if x == 0.0 { "0".into() } else { x.to_string() }
}
pub fn px(x: f64) -> String {
    n4(x) + "px"
}
/// A number, also one written as text; one no file means is none.
pub fn num(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.trim().parse().ok()).filter(|x| x.abs() < 1e9)
}

/// A side of a node.
enum Side {
    Missing,
    Is(String),
    /// As long as what it holds, and at least that.
    Hug(String),
    Fill,
}

pub fn is_gradient(css: &str) -> bool {
    css.contains("-gradient(") || css.starts_with("url(")
}

impl Pen {
    /// A length: a number, or a variable.
    pub fn length(&self, v: &Value) -> String {
        v.as_str().and_then(|s| self.named(s)).unwrap_or_else(|| px(num(v).unwrap_or(0.0)))
    }
    /// Where a node stands, and whether that is for one that turns about its middle, as in Kalka: pen.dev
    /// turns and mirrors a node about its corner, which can be told only when its size is known.
    pub fn corner(&self, n: &Value) -> ([f64; 2], bool) {
        let at = ["x", "y"].map(|k| num(&n[k]).unwrap_or(0.0));
        let turn = self.number(&n["rotation"]).unwrap_or(0.0);
        let flip = ["flipX", "flipY"].map(|k| *self.plain(&n[k]) == true);
        if n4(turn) == "0" && flip == [false, false] {
            return (at, true);
        }
        let [Some(w), Some(h)] = ["width", "height"].map(|k| self.number(&n[k])) else { return (at, false) };
        let (sin, cos) = (-turn).to_radians().sin_cos();
        let (x, y) = (w / 2.0 * if flip[0] { -1.0 } else { 1.0 }, h / 2.0 * if flip[1] { -1.0 } else { 1.0 });
        ([at[0] + x * cos - y * sin - w / 2.0, at[1] + x * sin + y * cos - h / 2.0], true)
    }
    fn number(&self, v: &Value) -> Option<f64> {
        num(self.plain(v))
    }
    fn side(&self, v: &Value) -> Side {
        match v.as_str() {
            _ if v.is_null() => Side::Missing,
            Some(s) if s.starts_with("fill_container") => Side::Fill,
            Some(s) if is_hug(s) => {
                Side::Hug(least(s).map_or(String::new(), px))
            }
            _ => Side::Is(self.length(v)),
        }
    }

    /// The declarations of a node. A `ref` has only those it sets: the others are its component's.
    pub fn css_of(&self, n: &Value, kind: &str, around: Around) -> Css {
        let mut css = Css::default();
        let icon = self.icon(n).is_some();
        let drawn = is_drawn(n) || icon;
        let (own, words) = (kind == "ref", is_words(kind) && !drawn);
        if drawn {
            css.put("display", "block");
            css.put("overflow", "visible")
        }
        let flow = if words || drawn { "" } else { flow_of(n) };
        let laid = matches!(around, Around::Row { .. } | Around::Column { .. });
        let apart = around == Around::Free || laid && word(n, "layoutPosition") == "absolute";
        let ([x, y], known) = self.corner(n);
        let grown = self.sizes(n, kind, around, laid && !apart, flow, &mut css);
        if apart {
            css.put("position", "absolute");
            css.put("left", px(x));
            css.put("top", px(y))
        } else {
            if n["children"].is_array() && !words && !own {
                css.put("position", "relative")
            }
            if laid && !grown {
                css.put("flex-shrink", "0")
            }
        }
        let turn = self.number(&n["rotation"]).unwrap_or(0.0);
        let mirror = |k: &str| if *self.plain(&n[k]) == true { "-1" } else { "1" };
        let mirror = if ["flipX", "flipY"].iter().any(|k| *self.plain(&n[*k]) == true) { format!("scale({}, {}) ", mirror("flipX"), mirror("flipY")) } else { String::new() };
        // It turns against the clock, after it is mirrored.
        let turn = if n4(turn) != "0" { format!("rotate({}deg) ", n4(-turn)) } else { String::new() };
        let moved = turn + &mirror;
        if !moved.is_empty() && !known && (apart || around == Around::Page) {
            css.put("transform-origin", "0 0")
        }
        css.put("transform", moved.trim());
        // A variable says it as a percentage.
        let part = if n["opacity"].is_string() { 100.0 } else { 1.0 };
        if let Some(o) = self.number(&n["opacity"]).map(|o| o / part).filter(|o| own || *o < 1.0) {
            css.put("opacity", n4(o))
        }
        match n["clip"].as_bool() {
            Some(true) => css.put("overflow", "hidden"),
            Some(false) if own => css.put("overflow", "visible"),
            _ => {}
        }
        if words {
            self.text_css(n, kind, &mut css)
        } else if icon {
            self.ink(&n["fill"], &mut css)
        } else if !drawn {
            if kind == "ellipse" { css.put("border-radius", "50%") } else { self.corners(&n["cornerRadius"], &mut css) }
            self.fills(&n["fill"], own, &mut css);
            self.lines(&n["stroke"], &mut css);
            self.lay(n, flow, own, &mut css)
        }
        self.effects(&n["effect"], words, drawn, &mut css);
        css
    }

    /// Width and height. True when the layer takes the room left along the line it is in.
    fn sizes(&self, n: &Value, kind: &str, around: Around, laid: bool, flow: &str, css: &mut Css) -> bool {
        let (own, words) = (kind == "ref", is_words(kind) && self.icon(n).is_none());
        let mut grown = false;
        for wide in [true, false] {
            let name = if wide { "width" } else { "height" };
            let side = self.side(&n[name]);
            let fills = laid && matches!(side, Side::Fill);
            // A text is as large as its words, but for the sides it is told to keep.
            let keeps = match word(n, "textGrowth") {
                "fixed-width" => wide,
                "fixed-width-height" => true,
                _ => kind == "icon_font",
            };
            if words && !keeps && !fills {
                continue;
            }
            match side {
                Side::Is(v) => css.put(name, v),
                Side::Hug(least) => {
                    // The page would stretch it from side to side.
                    if wide && around == Around::Page {
                        css.put(name, "fit-content")
                    }
                    if !n["children"].is_array() {
                        css.put(&format!("min-{name}"), least)
                    }
                }
                Side::Fill if !fills => css.put(name, least(n[name].as_str().unwrap_or("")).map_or("100px".into(), px)),
                Side::Fill => {}
                Side::Missing if own || words => {}
                Side::Missing if flow.is_empty() => css.put(name, px(if kind == "group" { extent(n, wide) } else { 100.0 })),
                Side::Missing if wide && around == Around::Page => css.put(name, "fit-content"),
                Side::Missing => {}
            }
            if !fills {
                continue;
            }
            // Its component may have a size.
            css.put(name, if own { "auto" } else { "" });
            let hugs = match around {
                Around::Row { hugs } if wide => hugs,
                Around::Column { hugs } if !wide => hugs,
                _ => {
                    css.put("align-self", "stretch");
                    continue;
                }
            };
            grown = true;
            css.put("flex-grow", "1");
            if !hugs {
                css.put("flex-basis", "0px")
            }
            css.put(&format!("min-{name}"), "0px")
        }
        grown
    }

    fn lay(&self, n: &Value, flow: &str, own: bool, css: &mut Css) {
        if !flow.is_empty() {
            css.put("display", "flex");
            css.put("flex-direction", if flow == "column" { flow } else if own { "row" } else { "" })
        } else if own && word(n, "layout") == "none" {
            css.put("display", "block")
        }
        let main = match word(n, "justifyContent") {
            "center" => "center",
            "end" => "flex-end",
            "start" if own => "flex-start",
            "space-between" | "space_between" => "space-between",
            "space-around" | "space_around" => "space-around",
            _ => "",
        };
        css.put("justify-content", main);
        let across = match word(n, "alignItems") {
            "center" => "center",
            "end" => "flex-end",
            "stretch" => "stretch",
            "start" => "flex-start",
            _ if !flow.is_empty() && !own => "flex-start",
            _ => "",
        };
        css.put("align-items", across);
        if !n["gap"].is_null() {
            let v = self.length(&n["gap"]);
            css.put("gap", if v == "0px" && !own { "" } else { &v })
        }
        let sides: Vec<String> = each(&n["padding"]).iter().map(|v| self.length(v)).collect();
        match &sides[..] {
            [] => {}
            [all] => css.put("padding", all),
            [y, x] => {
                css.put("padding-block", y);
                css.put("padding-inline", x)
            }
            sides => ["top", "right", "bottom", "left"].iter().zip(sides).for_each(|(s, v)| css.put(&format!("padding-{s}"), v)),
        }
    }

    fn color(&self, s: &str) -> String {
        if s.starts_with('$') { self.named(s).unwrap_or_else(|| "#000000".into()) } else { safe(s) }
    }

    /// One paint as CSS: a colour, a gradient or a picture. Empty for one that is off or not known.
    fn paint(&self, f: &Value) -> String {
        if let Some(s) = f.as_str() {
            return self.color(s);
        }
        if *self.plain(&f["enabled"]) == false {
            return String::new();
        }
        if word(f, "type") == "image" {
            return self.pictures.get(word(f, "url")).map(|p| format!("url(\"../{p}\")")).unwrap_or_default();
        }
        if !word(f, "color").is_empty() {
            return self.color(word(f, "color"));
        }
        let stops: Vec<String> = each(&f["colors"]).iter().map(|s| format!("{} {}%", self.color(word(s, "color")), n4(self.number(&s["position"]).unwrap_or(0.0) * 100.0))).collect();
        if stops.is_empty() {
            return String::new();
        }
        // pen.dev turns the other way.
        let (turn, all) = (n4(-self.number(&f["rotation"]).unwrap_or(0.0)), stops.join(", "));
        let part = |v: &Value, usual: f64| n4(self.number(v).unwrap_or(usual) * 100.0);
        let at = format!("at {}% {}%", part(&f["center"]["x"], 0.5), part(&f["center"]["y"], 0.5));
        // The last colour is on the edge of an ellipse, by its two diameters.
        let size = |k: &str| n4(self.number(&f["size"][k]).unwrap_or(1.0) * 50.0);
        match word(f, "gradientType") {
            "radial" => format!("radial-gradient({}% {}% {at}, {all})", size("width"), size("height")),
            "angular" => format!("conic-gradient(from {turn}deg {at}, {all})"),
            _ => format!("linear-gradient({turn}deg, {all})"),
        }
    }
    /// The paints that show, the topmost first.
    pub fn paints(&self, v: &Value) -> Vec<String> {
        each(v).iter().rev().map(|x| self.paint(x)).filter(|c| !c.is_empty()).collect()
    }

    fn fills(&self, v: &Value, own: bool, css: &mut Css) {
        if v.is_null() {
            return;
        }
        let all = self.paints(v);
        match &all[..] {
            [] => css.put("background-color", if own { "transparent" } else { "" }),
            [one] if !is_gradient(one) => {
                css.put("background-color", one);
                // Its component may have a gradient over it.
                css.put("background-image", if own { "none" } else { "" })
            }
            _ => {
                css.put("background-image", all.iter().map(|x| if is_gradient(x) { x.clone() } else { format!("linear-gradient({x}, {x})") }).collect::<Vec<_>>().join(", "));
                let modes: Vec<&str> = each(v).iter().rev().filter(|x| !self.paint(x).is_empty()).map(|x| if word(x, "type") == "image" { or(word(x, "mode"), "cover") } else { "" }).collect();
                if all.iter().any(|x| x.starts_with("url(")) {
                    let size = |m: &&str| match *m {
                        "fit" | "contain" => "contain",
                        "stretch" => "100% 100%",
                        "" => "auto",
                        _ => "cover",
                    };
                    css.put("background-size", modes.iter().map(size).collect::<Vec<_>>().join(", "));
                    css.put("background-position", "center");
                    css.put("background-repeat", "no-repeat")
                }
            }
        }
    }

    fn lines(&self, s: &Value, css: &mut Css) {
        let wide = &s["thickness"];
        let Some(color) = self.stroke_ink(s).filter(|_| !wide.is_null()) else { return };
        let style = if each(&s["dashPattern"]).is_empty() { "solid" } else { "dashed" };
        if wide.is_object() {
            css.put("border-style", style);
            css.put("border-color", color);
            for x in ["top", "right", "bottom", "left"] {
                css.put(&format!("border-{x}-width"), self.length(&wide[x]))
            }
            return;
        }
        let w = self.length(wide);
        if w == "0px" {
            return;
        }
        css.put("outline", format!("{w} {style} {color}"));
        let part = match word(s, "align") {
            "outside" => return,
            "inside" => 1.0,
            _ => 0.5,
        };
        css.put("outline-offset", if w.starts_with("var(") { format!("calc({w} * -{part})") } else { px(num(wide).unwrap_or(0.0) * -part) })
    }
    /// The colour of a stroke: CSS has no line of a gradient.
    pub fn stroke_ink(&self, s: &Value) -> Option<String> {
        self.paints(&s["fill"]).into_iter().find(|c| !is_gradient(c))
    }

    fn corners(&self, r: &Value, css: &mut Css) {
        if r.is_null() {
            return;
        }
        let all: Vec<String> = each(r).iter().map(|v| self.length(v)).collect();
        css.put("border-radius", if r.is_array() { (0..4).map(|i| all.get(i).map_or("0px", |s| s)).collect::<Vec<_>>().join(" ") } else { all.concat() })
    }

    fn effects(&self, e: &Value, words: bool, drawn: bool, css: &mut Css) {
        let (mut shadows, mut filters) = (vec![], vec![]);
        for x in each(e).iter().filter(|x| *self.plain(&x["enabled"]) != false) {
            let at = |v: &Value| self.length(v);
            let blur = || format!("blur({})", px(self.number(&x["radius"]).unwrap_or(0.0) / 2.0));
            match word(x, "type") {
                "shadow" => {
                    let color = self.color(or(word(x, "color"), "#000000"));
                    let base = format!("{} {} {}", at(&x["offset"]["x"]), at(&x["offset"]["y"]), at(&x["blur"]));
                    if drawn {
                        filters.push(format!("drop-shadow({base} {color})"))
                    } else if words {
                        shadows.push(format!("{base} {color}"))
                    } else {
                        shadows.push(format!("{}{base} {} {color}", if word(x, "shadowType") == "inner" { "inset " } else { "" }, at(&x["spread"])))
                    }
                }
                "blur" => filters.push(blur()),
                "background_blur" => css.put("backdrop-filter", blur()),
                // Its rim, which bends what is behind, has no CSS.
                "glass" => css.put("backdrop-filter", format!("blur({})", px(self.number(&x["blur"]).unwrap_or(0.0) / 2.0))),
                _ => {}
            }
        }
        css.put(if words { "text-shadow" } else { "box-shadow" }, shadows.join(", "));
        css.put("filter", filters.join(" "))
    }

    // ---- text

    pub fn ink(&self, fill: &Value, css: &mut Css) {
        match self.paints(fill).into_iter().next() {
            Some(g) if is_gradient(&g) => {
                css.put("background-image", g);
                css.put("-webkit-background-clip", "text");
                css.put("background-clip", "text");
                css.put("color", "transparent")
            }
            Some(c) => css.put("color", c),
            None => css.put("color", "transparent"),
        }
    }

    /// What a text or a part of one says of its letters.
    pub fn run_css(&self, n: &Value, css: &mut Css) {
        if !n["fill"].is_null() {
            self.ink(&n["fill"], css)
        }
        let family = word(n, "fontFamily");
        css.put("font-family", self.named(family).unwrap_or_else(|| family_css(family)));
        if !n["fontSize"].is_null() {
            css.put("font-size", self.length(&n["fontSize"]))
        }
        css.put("font-weight", weight(self.plain(&n["fontWeight"])));
        css.put("font-style", if word(n, "fontStyle") == "italic" { "italic" } else { "" });
        if let Some(s) = self.number(&n["letterSpacing"]).filter(|s| *s != 0.0) {
            css.put("letter-spacing", px(s))
        }
        let lines: Vec<&str> = [("underline", "underline"), ("strikethrough", "line-through")].iter().filter(|l| n[l.0] == true).map(|l| l.1).collect();
        css.put("text-decoration-line", lines.join(" "))
    }

    fn text_css(&self, n: &Value, kind: &str, css: &mut Css) {
        // What an instance changes of a text says only what it changes.
        let change = word(n, "type").is_empty();
        if n["fill"].is_null() && !change {
            css.put("color", "#000000")
        }
        self.run_css(n, css);
        let icon = kind == "icon_font";
        if !change {
            if icon {
                css.put("font-family", family_css(or(word(n, "iconFontFamily"), "Material Symbols Sharp")));
                css.put("font-size", self.number(&n["height"]).map_or("14px".into(), px));
                css.put("font-weight", weight(self.plain(&n["weight"])));
                css.put("line-height", "1");
                // Its name shows when its font is not there: it stays in its square.
                css.put("overflow", "hidden")
            } else {
                for (key, name, usual) in [("fontFamily", "font-family", "'Inter'"), ("fontSize", "font-size", "14px"), ("fontWeight", "font-weight", "400")] {
                    css.put(name, if n[key].is_null() { usual } else { "" })
                }
            }
            css.put("white-space", if matches!(word(n, "textGrowth"), "fixed-width" | "fixed-width-height") || word(n, "width").starts_with("fill") { "pre-wrap" } else { "pre" })
        }
        if let Some(l) = self.number(&n["lineHeight"]) {
            css.put("line-height", if l == 0.0 { "normal".into() } else if l < 5.0 { n4(l) } else { px(l) })
        }
        let align = match word(n, "textAlign") {
            "center" => "center",
            "right" | "end" => "right",
            "justified" | "justify" => "justify",
            _ => "",
        };
        css.put("text-align", align);
        let down = match word(n, "textAlignVertical") {
            "center" | "middle" => "center",
            "bottom" | "end" => "end",
            _ => "",
        };
        css.put("align-content", down)
    }
}

/// The room a group's layers take: it has no size of its own.
fn extent(n: &Value, wide: bool) -> f64 {
    let (at, size) = if wide { ("x", "width") } else { ("y", "height") };
    each(&n["children"]).iter().map(|k| num(&k[at]).unwrap_or(0.0) + num(&k[size]).unwrap_or(100.0)).fold(1.0, f64::max)
}

fn weight(v: &Value) -> String {
    if let Some(x) = num(v) {
        return n4(x);
    }
    let named = match v.as_str().unwrap_or("") {
        "" => "",
        "thin" => "100",
        "extralight" => "200",
        "light" => "300",
        "medium" => "500",
        "semibold" => "600",
        "bold" => "700",
        "extrabold" => "800",
        "black" => "900",
        _ => "400",
    };
    named.into()
}

/// A font's name as CSS takes it.
pub fn family_css(name: &str) -> String {
    if name.is_empty() { String::new() } else { format!("'{}'", safe(name).replace(['\'', '\\'], "")) }
}
