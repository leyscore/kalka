// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Fills: what a layer is painted with.
use crate::props::{self, Members, color, color_of, num, num_of, restyle, text_of};
use crate::value::{call, list, number, share, show, variable, words};
use crate::{Rgba, Said};
use kalka_doc::{Doc, Id, name};
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Kind {
    #[default]
    Solid,
    Linear,
    Radial,
    Angular,
    Diamond,
    Image,
    Video,
    /// Kept as it came: a pattern, or what a later version of the app adds.
    Other,
}
const KINDS: [(&str, Kind); 7] = [
    ("SOLID", Kind::Solid),
    ("GRADIENT_LINEAR", Kind::Linear),
    ("GRADIENT_RADIAL", Kind::Radial),
    ("GRADIENT_ANGULAR", Kind::Angular),
    ("GRADIENT_DIAMOND", Kind::Diamond),
    ("IMAGE", Kind::Image),
    ("VIDEO", Kind::Video),
];
impl Kind {
    pub fn is_gradient(self) -> bool {
        matches!(self, Kind::Linear | Kind::Radial | Kind::Angular | Kind::Diamond)
    }
    pub fn is_media(self) -> bool {
        matches!(self, Kind::Image | Kind::Video)
    }
}

macro_rules! blends {
    ($($id:ident $css:literal $shown:literal),* $(,)?) => {
        /// How colours mix with what is under them.
        #[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
        pub enum Blend { /// A group lets its layers mix with what is under it.
            #[default] Pass, $($id),* }
        impl Blend {
            /// In the order of the menu.
            pub const ALL: &[Blend] = &[Blend::Pass, $(Blend::$id),*];
            pub fn css(self) -> &'static str { match self { Blend::Pass => "pass-through", $(Blend::$id => $css),* } }
            pub fn name(self) -> &'static str { match self { Blend::Pass => "Pass through", $(Blend::$id => $shown),* } }
            pub fn of(css: &str) -> Option<Blend> { match css { "pass-through" => Some(Blend::Pass), $($css => Some(Blend::$id),)* _ => None } }
        }
    };
}
blends! {
    Normal "normal" "Normal",
    Darken "darken" "Darken", Multiply "multiply" "Multiply", ColorBurn "color-burn" "Color burn",
    Lighten "lighten" "Lighten", Screen "screen" "Screen", ColorDodge "color-dodge" "Color dodge",
    Overlay "overlay" "Overlay", SoftLight "soft-light" "Soft light", HardLight "hard-light" "Hard light",
    Difference "difference" "Difference", Exclusion "exclusion" "Exclusion",
    Hue "hue" "Hue", Saturation "saturation" "Saturation", Color "color" "Color", Luminosity "luminosity" "Luminosity",
}
impl Blend {
    /// As the props write it: `COLOR_BURN`.
    pub(crate) fn from_json(m: &Members) -> Blend {
        Blend::of(&text_of(m, "blendMode").to_ascii_lowercase().replace('_', "-")).filter(|b| *b != Blend::Pass).unwrap_or(Blend::Normal)
    }
    /// Leaves a mode this app does not know as it is, until another one is chosen.
    pub(crate) fn to_json(self, m: &mut Members) {
        if Blend::from_json(m) != self {
            m.insert("blendMode".into(), self.css().to_ascii_uppercase().replace('-', "_").into());
        }
    }
    pub fn is_plain(self) -> bool {
        matches!(self, Blend::Pass | Blend::Normal)
    }
}

/// How a picture takes its place.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Scale {
    #[default]
    Fill,
    Fit,
    Crop,
    Tile,
}
impl Scale {
    pub const ALL: [Scale; 4] = [Scale::Fill, Scale::Fit, Scale::Crop, Scale::Tile];
    pub fn name(self) -> &'static str {
        ["Fill", "Fit", "Crop", "Tile"][self as usize]
    }
    fn of_css(v: &str) -> Scale {
        match v {
            "contain" => Scale::Fit,
            "auto" => Scale::Tile,
            _ => Scale::Fill,
        }
    }
}

/// A colour of a gradient, `at` from 0 to 1 along it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Stop {
    pub at: f32,
    pub color: Rgba,
}

/// What a picture can be given, each from -1 to 1: the words and their keys.
pub const ADJUST: [(&str, &str); 7] = [
    ("Exposure", "exposure"),
    ("Contrast", "contrast"),
    ("Saturation", "saturation"),
    ("Temperature", "temperature"),
    ("Tint", "tint"),
    ("Highlights", "highlights"),
    ("Shadows", "shadows"),
];

#[derive(Clone, PartialEq, Debug)]
pub struct Fill {
    pub kind: Kind,
    pub shown: bool,
    pub opacity: f32,
    /// Opaque: what it lets through is `opacity`.
    pub color: Rgba,
    /// The variable a plain colour is, `--brand`.
    pub follows: Option<String>,
    pub blend: Blend,
    pub stops: Vec<Stop>,
    /// Of a linear gradient, in the degrees of CSS: 0 goes up, 90 right.
    pub angle: f32,
    /// Where another gradient is and how large, as CSS says it; empty for the middle.
    pub shape: String,
    /// The address of a picture, or of a video's poster.
    pub image: String,
    pub scale: Scale,
    pub adjust: [f32; 7],
    /// As it came, for what is not read here.
    pub raw: Members,
}
impl Default for Fill {
    fn default() -> Fill {
        Fill::solid(Rgba::of(0xd9d9d9ff))
    }
}

/// Where a tile of a drawing is kept: the `url(#…)` its shapes are painted with.
const TILE: &str = "patternPaint";
const MIDDLE: &str = "50% 50% at 50% 50%";

impl Fill {
    pub fn solid(c: Rgba) -> Fill {
        Fill {
            kind: Kind::Solid,
            shown: true,
            opacity: c.a,
            color: c.opaque(),
            follows: None,
            blend: Blend::Normal,
            stops: vec![],
            angle: 180.0,
            shape: String::new(),
            image: String::new(),
            scale: Scale::Fill,
            adjust: [0.0; 7],
            raw: Members::new(),
        }
    }
    /// The colour with what it lets through.
    pub fn ink(&self) -> Rgba {
        self.color.with_alpha(self.color.a * self.opacity)
    }
    /// The one colour that stands for it in a list.
    pub fn main_color(&self) -> Rgba {
        self.stops.first().filter(|_| self.kind.is_gradient()).map_or(self.color, |s| s.color)
    }
    /// Turns it into another kind, keeping its colours.
    pub fn become_kind(&mut self, k: Kind) {
        if k.is_gradient() && self.stops.len() < 2 {
            self.stops = vec![Stop { at: 0.0, color: self.color }, Stop { at: 1.0, color: self.color.with_alpha(0.0) }]
        } else if k == Kind::Solid
            && let Some(s) = self.stops.first()
        {
            self.color = s.color.opaque()
        }
        if k != self.kind {
            self.follows = None;
            self.shape.clear();
            // Where the last kind stood says nothing of the new one.
            self.raw.remove("gradientTransform");
            self.raw.remove(TILE);
        }
        self.kind = k
    }
    /// The colour at a place of the gradient, for a stop added there.
    pub fn color_at(&self, at: f32) -> Rgba {
        let next = self.stops.iter().position(|s| s.at >= at);
        match next {
            Some(0) => self.stops[0].color,
            Some(i) => {
                let (a, b) = (self.stops[i - 1], self.stops[i]);
                a.color.mix(b.color, (at - a.at) / (b.at - a.at).max(1e-6))
            }
            None => self.stops.last().map_or(self.color, |s| s.color),
        }
    }
    pub fn is_adjusted(&self) -> bool {
        self.adjust.iter().any(|a| *a != 0.0)
    }

    // ---- CSS

    /// One layer of a background.
    pub fn of_css(v: &str) -> Option<Fill> {
        let v = v.trim();
        if v.is_empty() || v == "none" || v == "transparent" {
            return None;
        }
        if let Some(c) = Rgba::parse(v) {
            return Some(Fill::solid(c));
        }
        let first = words(v).next()?;
        let (f, inside) = call(first)?;
        match f {
            "url" => Some(Fill { kind: Kind::Image, image: inside.trim().trim_matches(['"', '\'']).into(), ..Fill::default() }),
            "linear-gradient" => gradient(Kind::Linear, inside),
            "radial-gradient" => gradient(Kind::Radial, inside),
            "conic-gradient" => gradient(Kind::Angular, inside),
            _ => None,
        }
    }
    /// Where the whole picture of a crop is, `[x, y, w, h]` in shares of the layer. A turned one has no
    /// words in CSS.
    pub fn crop(&self) -> Option<[f32; 4]> {
        let t = self.raw.get("imageTransform")?;
        let n = |k: &str| num_of(t.get(k), 0.0);
        let (w, h) = (n("m00"), n("m11"));
        let all = [-n("m02") / w, -n("m12") / h, 1.0 / w, 1.0 / h];
        (w > 0.0 && h > 0.0 && n("m01").abs() < 1e-6 && n("m10").abs() < 1e-6 && all.iter().all(|v| v.is_finite())).then_some(all)
    }
    /// Another picture, and its size when it is known.
    pub fn set_image(&mut self, address: String, size: Option<(f32, f32)>) {
        self.become_kind(Kind::Image);
        self.image = address;
        // What the last picture was in the file says nothing of this one.
        self.raw.remove("imageHash");
        for (i, k) in crate::ink::SIZE.into_iter().enumerate() {
            match size {
                Some(s) => self.raw.insert(k.into(), num([s.0, s.1][i])),
                None => self.raw.remove(k),
            };
        }
    }
    pub fn set_crop(&mut self, [x, y, w, h]: [f32; 4]) {
        self.scale = Scale::Crop;
        let t = [("m00", 1.0 / w), ("m01", 0.0), ("m02", -x / w), ("m10", 0.0), ("m11", 1.0 / h), ("m12", -y / h)];
        self.raw.insert("imageTransform".into(), Value::Object(t.into_iter().map(|(k, v)| (k.to_string(), num(v))).collect()));
    }
    pub fn color_css(&self) -> String {
        match &self.follows {
            Some(v) => format!("var({v})"),
            None => self.ink().css(),
        }
    }
    /// As a layer of `background-image`; `None` when CSS cannot show it.
    pub fn layer_css(&self) -> Option<String> {
        let shape = |other: &str| if self.shape.is_empty() { other.to_string() } else { self.shape.clone() };
        let head = match self.kind {
            Kind::Solid => {
                let c = self.color_css();
                return Some(format!("linear-gradient({c}, {c})"));
            }
            Kind::Image | Kind::Video => return (!self.image.is_empty()).then(|| url(&self.image)),
            Kind::Linear => format!("linear-gradient({}deg", show(self.angle, 2)),
            // CSS has no diamond: a round one is what a browser shows.
            Kind::Radial | Kind::Diamond => format!("radial-gradient({}", shape(MIDDLE)),
            Kind::Angular => format!("conic-gradient({}", shape("from 90deg at 50% 50%")),
            Kind::Other => return None,
        };
        let stops: String = self.stops.iter().map(|s| format!(", {} {}%", s.color.with_alpha(s.color.a * self.opacity).css(), show(s.at * 100.0, 2))).collect();
        (!self.stops.is_empty()).then(|| format!("{head}{stops})"))
    }
    /// A picture known by its name alone: where its file is has still to be found.
    pub fn is_bare(&self) -> bool {
        self.kind.is_media() && self.image.len() == 40 && image_name(&self.image) == self.image && self.image.bytes().all(|b| b.is_ascii_hexdigit())
    }
    /// Whether the props have to say it too.
    pub(crate) fn is_beyond_css(&self) -> bool {
        !self.shown
            || match self.kind {
                Kind::Diamond | Kind::Video | Kind::Other => true,
                Kind::Image => self.opacity < 1.0 || self.image.is_empty() || self.scale == Scale::Crop || self.is_adjusted(),
                _ => false,
            }
    }

    // ---- JSON

    pub fn of_json(v: &Value) -> Option<Fill> {
        let m = v.as_object()?;
        let kind = KINDS.iter().find(|k| k.0 == text_of(m, "type")).map_or(Kind::Other, |k| k.1);
        let c = color_of(m.get("color"), Rgba::BLACK);
        let stops = m.get("gradientStops").and_then(Value::as_array).into_iter().flatten().take(256);
        let stops = stops.map(|s| Stop { at: num_of(s.get("position"), 0.0).clamp(0.0, 1.0), color: color_of(s.get("color"), Rgba::BLACK) }).collect();
        let turn = m.get("gradientTransform").filter(|_| kind == Kind::Linear);
        Some(Fill {
            kind,
            shown: m.get("visible").and_then(Value::as_bool).unwrap_or(true),
            opacity: (num_of(m.get("opacity"), 1.0) * if kind == Kind::Solid { c.a } else { 1.0 }).clamp(0.0, 1.0),
            color: c.opaque(),
            follows: Some(text_of(m, "follows")).filter(|f| f.starts_with("--")).map(Into::into),
            blend: Blend::from_json(m),
            stops,
            angle: turn.map_or(180.0, |t| (num_of(t.get("m00"), 1.0).atan2(-num_of(t.get("m01"), 0.0)).to_degrees().rem_euclid(360.0) * 100.0).round() / 100.0),
            shape: if kind == Kind::Other { text_of(m, TILE).into() } else { String::new() },
            image: text_of(m, "imageHash").into(),
            scale: match text_of(m, "imageScaleMode") {
                "FIT" => Scale::Fit,
                "CROP" => Scale::Crop,
                "TILE" => Scale::Tile,
                _ => Scale::Fill,
            },
            adjust: ADJUST.map(|a| num_of(m.get("filters").and_then(|f| f.get(a.1)), 0.0).clamp(-1.0, 1.0)),
            raw: m.clone(),
        })
    }
    pub fn to_json(&self) -> Members {
        let mut m = self.raw.clone();
        let mut put = |k: &str, v: Option<Value>| {
            match v {
                Some(v) => m.insert(k.into(), v),
                None => m.remove(k),
            };
        };
        if let Some(k) = KINDS.iter().find(|k| k.1 == self.kind) {
            put("type", Some(k.0.into()))
        }
        if self.kind == Kind::Other && !self.shape.is_empty() {
            put("type", Some("PATTERN".into()));
            put(TILE, Some(self.shape.as_str().into()))
        }
        put("visible", Some(self.shown.into()));
        put("opacity", Some(num(self.opacity)));
        put("color", Some(color(self.color)));
        put("follows", self.follows.clone().map(Value::from));
        if self.kind.is_gradient() {
            put("gradientStops", Some(self.stops.iter().map(|s| Value::Object([("color".to_string(), color(s.color)), ("position".to_string(), num(s.at))].into_iter().collect())).collect()));
            if self.kind == Kind::Linear || !self.raw.contains_key("gradientTransform") {
                // The unit square turned about its middle, so that the gradient goes along the angle.
                let a = if self.kind == Kind::Linear { self.angle } else { 90.0 }.to_radians();
                let (s, c) = a.sin_cos();
                let t = [("m00", s), ("m01", -c), ("m02", (1.0 - s + c) / 2.0), ("m10", c), ("m11", s), ("m12", (1.0 - c - s) / 2.0)];
                put("gradientTransform", Some(Value::Object(t.into_iter().map(|(k, v)| (k.to_string(), num(v))).collect())))
            }
        }
        if self.kind.is_media() {
            put("imageHash", (!self.image.is_empty()).then(|| image_name(&self.image).into()));
            put("imageScaleMode", Some(["FILL", "FIT", "CROP", "TILE"][self.scale as usize].into()));
            let by: Members = ADJUST.iter().zip(self.adjust).filter(|a| a.1 != 0.0).map(|(a, v)| (a.1.to_string(), num(v))).collect();
            put("filters", (!by.is_empty()).then_some(Value::Object(by)))
        }
        self.blend.to_json(&mut m);
        m
    }
}

/// A picture of the document is kept by the name its bytes give it; any other by its address.
fn image_name(address: &str) -> &str {
    let file = address.rsplit('/').next().unwrap_or(address);
    let stem = file.split('.').next().unwrap_or(file);
    if stem.len() == 40 && stem.bytes().all(|b| b.is_ascii_hexdigit()) { stem } else { address }
}
fn url(address: &str) -> String {
    if address.contains(['"', '\'', '(', ')', ' ', '\\', '\n']) {
        // Not a way out of the value, whatever the address holds.
        let safe: String = address.chars().filter(|c| !c.is_control()).flat_map(|c| if matches!(c, '"' | '\\') { vec!['\\', c] } else { vec![c] }).collect();
        return format!("url(\"{safe}\")");
    }
    format!("url({address})")
}

fn gradient(kind: Kind, inside: &str) -> Option<Fill> {
    let mut f = Fill { kind, ..Fill::default() };
    let mut places: Vec<Option<f32>> = vec![];
    for (i, part) in list(inside).enumerate() {
        let mut w = words(part);
        let first = w.next()?;
        if let Some(c) = Rgba::parse(first) {
            f.stops.push(Stop { at: 0.0, color: c });
            places.push(w.next().and_then(|p| match number(p) {
                Some((n, "deg")) => Some(n / 360.0),
                _ => share(p).filter(|_| p.ends_with('%') || p == "0"),
            }))
        } else if i == 0 && kind == Kind::Linear {
            f.angle = match part {
                "to top" => 0.0,
                "to top right" | "to right top" => 45.0,
                "to right" => 90.0,
                "to bottom right" | "to right bottom" => 135.0,
                "to bottom left" | "to left bottom" => 225.0,
                "to left" => 270.0,
                "to top left" | "to left top" => 315.0,
                _ => match number(first) {
                    Some((n, "deg")) => n.rem_euclid(360.0),
                    Some((n, "turn")) => (n * 360.0).rem_euclid(360.0),
                    _ => 180.0,
                },
            }
        } else if i == 0 {
            f.shape = part.into()
        }
    }
    let bare = places.iter().all(Option::is_none);
    match places.len() {
        0 => return None,
        1 => {
            f.stops.push(f.stops[0]);
            places.push(None)
        }
        _ => {}
    }
    // A colour without a place stands evenly between those that have one.
    let last = places.len() - 1;
    places[0].get_or_insert(0.0);
    places[last].get_or_insert(1.0);
    let mut i = 0;
    while i < last {
        let next = (i + 1..=last).find(|k| places[*k].is_some()).unwrap_or(last);
        let (a, b) = (places[i].unwrap_or(0.0), places[next].unwrap_or(1.0));
        for (k, p) in places.iter_mut().enumerate().take(next).skip(i + 1) {
            *p = Some(a + (b - a) * (k - i) as f32 / (next - i) as f32)
        }
        i = next
    }
    for (s, p) in f.stops.iter_mut().zip(&places) {
        s.at = p.unwrap_or(0.0).clamp(0.0, 1.0)
    }
    // One colour twice is how a plain one stands among others.
    if kind == Kind::Linear && bare && f.stops.len() == 2 && f.stops[0].color == f.stops[1].color {
        return Some(Fill::solid(f.stops[0].color));
    }
    Some(f)
}

// ---- the fills of a layer

/// Whether a layer is a drawing, painted by its shapes. Words along a path are words.
pub fn is_drawing(d: &Doc, id: Id) -> bool {
    d.node(id).tag_name() == name::SVG && !d.is_text_layer(id) || is_shape(d, id)
}
fn is_shape(d: &Doc, id: Id) -> bool {
    matches!(d.node(id).tag(), "path" | "polygon" | "polyline" | "ellipse" | "circle" | "rect" | "line")
}
/// The shapes that take the paint of a drawing.
pub(crate) fn shapes(d: &Doc, id: Id) -> Vec<Id> {
    if is_shape(d, id) {
        return vec![id];
    }
    if let Some(words) = d.text_path(id).and_then(|t| d.parent(t)) {
        return vec![words];
    }
    // Shapes in a `<defs>`, a mask or a symbol are not painted themselves.
    // Those a joined shape is made of have their own, and what a brush covers follows its path.
    // The full head of an arrow follows the line it ends.
    let line = d.attr(id, name::KALKA_TYPE) == "line";
    d.walk(id).filter(|i| is_shape(d, *i) && !(line && d.node(*i).tag_name() == name::POLYGON) && !d.has_attr(*i, name::KALKA_SWELL) && d.up(*i).take_while(|u| *u != id).all(|u| is_shape(d, u) || matches!(d.node(u).tag(), "g" | "svg") && !d.is_source(u))).collect()
}
/// How a shape says it is painted: `fill` or `stroke`, by its style or its attribute, its own or from
/// what holds it in the drawing.
pub fn ink(s: Said, shape: Id, what: &str) -> String {
    for i in s.doc.up(shape) {
        let css = s.get(i, what);
        let v = if css.is_empty() { s.solve(i, s.doc.attr(i, kalka_doc::Name::of(what))) } else { css };
        if v == "currentColor" || v == "currentcolor" {
            return s.inherited(i, "color").into_owned();
        }
        if !v.is_empty() && v != "inherit" {
            return v.into_owned();
        }
        if s.doc.node(i).tag_name() == name::SVG {
            break;
        }
    }
    String::new()
}
pub fn set_ink(d: &mut Doc, shape: Id, what: &str, to: &str) {
    if !d.style(shape, what).is_empty() {
        d.set_style(shape, what, "")
    }
    let n = kalka_doc::Name::of(what);
    if to.is_empty() { d.remove_attr(shape, n) } else { d.set_attr(shape, n, to) }
}

/// What a shape says for its `fill` or its `stroke`, with how much of it shows.
pub(crate) fn ink_fill(s: Said, id: Id, shape: Id, what: &str, v: &str) -> Option<Fill> {
    let mut f = if v.trim_start().starts_with("url(") { crate::ink::read(s, id, v)? } else { Fill::of_css(v)? };
    // The path of a stroke with widths or a brush hides its own, and what covers it tells how much of it shows.
    let cover = (what == "stroke").then(|| s.doc.children(id).find(|k| s.doc.has_attr(*k, name::KALKA_SWELL))).flatten();
    let shows = cover.map_or_else(|| ink(s, shape, &format!("{what}-opacity")), |c| s.doc.attr(c, kalka_doc::Name::of("fill-opacity")).to_string());
    f.opacity *= share(&shows).unwrap_or(1.0).clamp(0.0, 1.0);
    Some(f)
}

fn freshen(s: Said, id: Id, f: &mut Fill) {
    if let Some(c) = f.follows.as_deref().and_then(|v| Rgba::parse(&s.doc.variable(id, v))) {
        f.color = c.opaque();
        f.opacity = c.a
    }
}

/// The address a layer shows the picture of this name from.
fn shown_at(s: Said, id: Id, name: &str) -> Option<String> {
    let src = s.doc.attr(id, name::SRC);
    if image_name(src) == name {
        return Some(src.into());
    }
    let css = s.last(id, &["background", "background-image"])?.1;
    let css = s.solve(id, css);
    let found = list(&css).flat_map(words).filter_map(Fill::of_css).find(|f| f.kind == Kind::Image && image_name(&f.image) == name);
    found.map(|f| f.image)
}

/// The paints that the props of a layer have under this name.
fn kept(s: Said, id: Id, key: &str) -> Option<Vec<Fill>> {
    let Some(Value::Array(a)) = props::member(s.doc, id, key) else { return None };
    let one = |mut f: Fill| {
        freshen(s, id, &mut f);
        if f.is_bare() {
            // The props have its name alone, and CSS shows it from where it is.
            f.image = shown_at(s, id, &f.image).unwrap_or(f.image)
        }
        f
    };
    Some(a.iter().filter_map(Fill::of_json).map(one).collect())
}

/// The fills of a layer, the lowest first.
pub fn fills(s: Said, id: Id) -> Vec<Fill> {
    let d = s.doc;
    if let Some(all) = kept(s, id, "fills") {
        return all;
    }
    if is_drawing(d, id) {
        let Some(first) = shapes(d, id).first().copied() else { return vec![] };
        let v = ink(s, first, "fill");
        return if v.is_empty() { vec![Fill::solid(Rgba::BLACK)] } else { ink_fill(s, id, first, "fill", &v).into_iter().collect() };
    }
    if d.node(id).tag_name() == name::IMG {
        let src = d.attr(id, name::SRC);
        return if src.is_empty() { vec![] } else { vec![Fill { kind: Kind::Image, image: src.into(), scale: Scale::of_css(&s.get(id, "object-fit")), ..Fill::default() }] };
    }
    let text = d.is_text_layer(id);
    if text && !is_cut(s, id) {
        let v = s.inherited(id, "color");
        let mut f = Fill::solid(if v.is_empty() { Rgba::BLACK } else { Rgba::parse(&v).unwrap_or(Rgba::BLACK) });
        f.follows = s.follows(id, "color").map(Into::into);
        return vec![f];
    }
    under(s, id, if text { Of::Letters } else { Of::All })
}
/// The letters of this text let its backgrounds through, or some of them.
fn is_cut(s: Said, id: Id) -> bool {
    clips(s, id).is_some_and(|c| list(c).any(|c| c == "text"))
}
fn clips<'a>(s: Said<'a>, id: Id) -> Option<&'a str> {
    Some(s.last(id, &["background-clip", "-webkit-background-clip"])?.1)
}
/// What is painted behind a layer, the lowest first: behind its words, for a text that has a box.
pub fn backgrounds(s: Said, id: Id) -> Vec<Fill> {
    if s.doc.is_text_layer(id) {
        return kept(s, id, BEHIND).unwrap_or_else(|| under(s, id, Of::Box));
    }
    under(s, id, Of::All)
}
/// Where the props say the backgrounds of a text that CSS has no word for.
const BEHIND: &str = "backgroundFills";
/// Which backgrounds of a layer: a text can have some in its letters and others behind them.
#[derive(Clone, Copy, PartialEq)]
enum Of {
    All,
    Letters,
    Box,
}
fn under(s: Said, id: Id, of: Of) -> Vec<Fill> {
    let mut out = vec![];
    let clips: Vec<&str> = clips(s, id).map(|c| list(c).collect()).unwrap_or_default();
    let wanted = |clip: Option<&&str>| of == Of::All || (clip == Some(&"text")) == (of == Of::Letters);
    // The colour is cut as the lowest picture is.
    let has_color = of != Of::Letters && wanted(clips.last());
    let wants = |i: usize| wanted(clips.get(i % clips.len().max(1)));
    let base = s.last(id, &["background", "background-color"]);
    let image = s.last(id, &["background", "background-image"]);
    if let (Some(("background", v)), _) | (_, Some(("background", v))) = (base, image) {
        let full = s.solve(id, v);
        let layers: Vec<&str> = list(&full).collect();
        for (i, l) in layers.iter().enumerate().rev().filter(|l| wants(l.0)) {
            // The last one may hold a colour under its picture.
            if i + 1 == layers.len() && !matches!(base, Some(("background-color", _))) {
                out.extend(words(l).filter_map(Rgba::parse).next().filter(|c| c.a > 0.0).map(Fill::solid))
            }
            if !matches!(image, Some(("background-image", _))) {
                out.extend(words(l).filter(|w| Rgba::parse(w).is_none()).find_map(Fill::of_css).map(|f| Fill { scale: if l.contains("contain") { Scale::Fit } else { f.scale }, ..f }))
            }
        }
        if let ([f], Some(v)) = (&mut out[..], variable(v)) {
            f.follows = Some(v.into())
        }
    }
    if let Some(("background-color", v)) = base
        && has_color
        && let Some(mut f) = Rgba::parse(&s.solve(id, v)).filter(|c| c.a > 0.0 || v.starts_with('#')).map(Fill::solid)
    {
        f.follows = variable(v).map(Into::into);
        out.insert(0, f)
    }
    if let Some(("background-image", v)) = image {
        let v = s.solve(id, v);
        let (sizes, blends) = (s.get(id, "background-size"), s.get(id, "background-blend-mode"));
        let (sizes, blends): (Vec<&str>, Vec<&str>) = (list(&sizes).collect(), list(&blends).collect());
        let layers: Vec<&str> = list(&v).collect();
        for (i, l) in layers.iter().enumerate().rev().filter(|l| wants(l.0)) {
            let Some(mut f) = Fill::of_css(l) else { continue };
            if !sizes.is_empty() && f.kind == Kind::Image {
                f.scale = Scale::of_css(sizes[i % sizes.len()])
            }
            if !blends.is_empty() {
                f.blend = Blend::of(blends[i % blends.len()]).unwrap_or(Blend::Normal)
            }
            out.push(f)
        }
    }
    out
}

/// The fills of a part of a text: its own, else those of the whole.
pub fn fills_in(s: Said, part: Id, whole: Id) -> Vec<Fill> {
    let own = |i: &Id| s.last(*i, &["color", "background-clip", "-webkit-background-clip"]).is_some_and(|c| !matches!(c.1, "inherit" | "currentcolor"));
    let from = s.doc.up(part).take_while(|i| *i != whole).find(own).unwrap_or(whole);
    if from == whole || s.doc.is_text_layer(from) {
        return fills(s, from);
    }
    let mut f = Fill::solid(Rgba::parse(&s.get(from, "color")).unwrap_or(Rgba::BLACK));
    f.follows = s.follows(from, "color").map(Into::into);
    vec![f]
}

/// The size and the place of a cropped picture in a layer of `size`, as CSS says them: in shares of the
/// layer, for it to follow when the layer is resized.
fn crop_css(f: &Fill, size: (f32, f32)) -> Option<(String, String)> {
    let [x, y, w, h] = f.crop().filter(|_| f.scale == Scale::Crop)?;
    let place = |at: f32, long: f32, side: f32| {
        let left = 1.0 - long;
        // As wide as the layer, no share moves it.
        if left.abs() < 0.001 { format!("{}px", show(at * side, 2)) } else { format!("{}%", show(at / left * 100.0, 4)) }
    };
    Some((format!("{}% {}%", show(w * 100.0, 4), show(h * 100.0, 4)), format!("{} {}", place(x, w, size.0), place(y, h, size.1))))
}

/// Paints a layer of `size` with these fills, the lowest first. Inside a step that is open.
///
/// `picture` gives the address of what is shown of a picture that is adjusted or lets things through:
/// CSS has no word for it in a background.
pub fn set_fills(d: &mut Doc, rules: &crate::Rules, id: Id, fills: &[Fill], size: (f32, f32), picture: &mut dyn FnMut(&Fill) -> String) {
    if !d.is_text_layer(id) {
        return paint(d, rules, id, (fills, &[]), size, picture);
    }
    let said = Said { doc: d, rules };
    let (was, behind) = (self::fills(said, id), backgrounds(said, id));
    let ground = (d.style(id, "background").is_empty() && is_plain(&was) && is_plain(fills) && is_plain(&behind)).then(|| d.style(id, "background-color").to_string());
    paint(d, rules, id, (fills, &behind), size, picture);
    if let Some(v) = ground {
        d.set_style(id, "background-color", &v)
    }
}
/// One colour, which has a property of its own.
fn is_plain(l: &[Fill]) -> bool {
    matches!(l, [f] if f.shown && f.kind == Kind::Solid && f.blend.is_plain())
}
/// Paints the box of a text, behind its words. The words keep their own paints.
pub fn set_backgrounds(d: &mut Doc, rules: &crate::Rules, id: Id, behind: &[Fill], size: (f32, f32), picture: &mut dyn FnMut(&Fill) -> String) {
    if !d.is_text_layer(id) || d.text_path(id).is_some() {
        return;
    }
    let letters = self::fills(Said { doc: d, rules }, id);
    // Words of one colour keep where it comes from: what is behind them says nothing of it.
    let ink = is_plain(&letters).then(|| d.style(id, "color").to_string());
    paint(d, rules, id, (&letters, behind), size, picture);
    if let Some(v) = ink {
        d.set_style(id, "color", &v)
    }
    props::set(d, id, [(BEHIND, behind.iter().any(Fill::is_beyond_css).then(|| behind.iter().map(|f| Value::Object(f.to_json())).collect()))])
}
fn paint(d: &mut Doc, rules: &crate::Rules, id: Id, (fills, behind): (&[Fill], &[Fill]), size: (f32, f32), picture: &mut dyn FnMut(&Fill) -> String) {
    let keep = |d: &mut Doc, list: bool| props::set(d, id, [("fills", list.then(|| fills.iter().map(|f| Value::Object(f.to_json())).collect()))]);
    let seen: Vec<&Fill> = fills.iter().filter(|f| f.shown && f.layer_css().is_some()).collect();
    if is_drawing(d, id) {
        let one = crate::ink::fold(fills.iter());
        let address = one.as_ref().filter(|f| f.kind.is_media()).map_or(String::new(), |f| if f.opacity < 1.0 || f.is_adjusted() { picture(f) } else { f.image.clone() });
        crate::ink::write(d, rules, id, "fill", one.as_ref(), &address);
        return keep(d, fills.len() > 1 || fills.iter().any(|f| f.is_beyond_css() || f.kind != Kind::Solid || !f.blend.is_plain()));
    }
    if d.text_path(id).is_some() {
        // No box is behind the letters of a drawing, to be cut by them.
        restyle(d, id, &[("color", seen.last().map_or("transparent".into(), |f| if f.kind == Kind::Solid { f.color_css() } else { f.main_color().with_alpha(f.opacity).css() }))]);
        return keep(d, fills.len() > 1 || fills.iter().any(|f| f.is_beyond_css() || f.kind != Kind::Solid || !f.blend.is_plain()));
    }
    let text = d.is_text_layer(id);
    let mut css: Vec<(&str, String)> = ["background", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-blend-mode"].map(|n| (n, String::new())).into();
    let mut put = |n: &'static str, v: String| match css.iter_mut().find(|c| c.0 == n) {
        Some(c) => c.1 = v,
        None => css.push((n, v)),
    };
    if text {
        put("color", if seen.is_empty() { "transparent".into() } else { String::new() });
        put("background-clip", String::new());
        put("-webkit-background-clip", String::new())
    }
    let one = |l: &[&Fill]| match l {
        [f] if f.kind == Kind::Solid && f.blend.is_plain() => Some(f.color_css()),
        _ => None,
    };
    let behind: Vec<&Fill> = behind.iter().filter(|f| f.shown && f.layer_css().is_some()).collect();
    // The paints of the letters over those behind them. A colour alone has a property of its own.
    let cut = if text && one(&seen).is_none() { seen.len() } else { 0 };
    let layers: Vec<&Fill> = if !text { seen.clone() } else { behind.iter().chain(seen.iter().take(cut)).copied().collect() };
    if text && let Some(c) = one(&seen) {
        put("color", c)
    }
    match &layers[..] {
        [] => {}
        l if cut == 0 && one(l).is_some() => put("background-color", one(l).unwrap_or_default()),
        _ => {
            if cut > 0 {
                put("color", "transparent".into());
                let mut clips = vec!["text"; cut];
                clips.extend(behind.iter().map(|_| "border-box"));
                put("background-clip", if behind.is_empty() { "text".into() } else { clips.join(", ") })
            }
            let top_first = || layers.iter().rev();
            let mut all = |n: &'static str, f: &mut dyn FnMut(&Fill) -> String| put(n, top_first().map(|x| f(x)).collect::<Vec<_>>().join(", "));
            all("background-image", &mut |f| {
                if f.kind.is_media() && (f.opacity < 1.0 || f.is_adjusted()) {
                    return url(&picture(f));
                }
                f.layer_css().unwrap_or_default()
            });
            if layers.iter().any(|f| f.kind.is_media()) {
                all("background-size", &mut |f| match (f.kind.is_media(), f.scale) {
                    (true, Scale::Fit) => "contain".into(),
                    (true, Scale::Fill) => "cover".into(),
                    (true, Scale::Crop) => crop_css(f, size).map_or("cover".into(), |c| c.0),
                    _ => "auto".into(),
                });
                all("background-position", &mut |f| match (f.kind.is_media(), f.scale) {
                    (true, Scale::Crop) => crop_css(f, size).map_or("center".into(), |c| c.1),
                    (true, Scale::Fill | Scale::Fit) => "center".into(),
                    _ => "0 0".into(),
                });
                all("background-repeat", &mut |f| if f.scale == Scale::Tile { "repeat".into() } else { "no-repeat".into() })
            }
            if layers.iter().any(|f| !f.blend.is_plain()) {
                all("background-blend-mode", &mut |f| if f.blend.is_plain() { "normal".into() } else { f.blend.css().into() })
            }
        }
    }
    if d.node(id).tag_name() == name::IMG {
        // A picture stays one while it is all there is; painted another way, it is a box.
        match &seen[..] {
            [f] if f.kind.is_media() && crop_css(f, size).is_none() => {
                let src = if f.opacity < 1.0 || f.is_adjusted() { picture(f) } else { f.image.clone() };
                d.set_attr(id, name::SRC, &src);
                css.retain(|c| c.1.is_empty());
                css.push(("object-fit", if f.scale == Scale::Fit { "contain" } else { "cover" }.into()))
            }
            _ => d.remove_attr(id, name::SRC),
        }
    }
    restyle(d, id, &css);
    let s = Said { doc: d, rules };
    if seen.is_empty() && !text && ["background", "background-color", "background-image"].iter().any(|n| !matches!(s.raw(id, n), "" | "none")) {
        // A class still gives one.
        d.set_style(id, "background", "none")
    }
    keep(d, fills.iter().any(Fill::is_beyond_css) || text && fills.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Rules;

    fn layer(style: &str, more: &str) -> (Doc, Id) {
        let mut d = Doc::new();
        d.read_sheet("s.css", ":root{--brand:#ff0000} .red{background:red}");
        let (page, _) = d.read_page(&format!("<body><div style=\"{style}\" {more}></div></body>"));
        let id = d.layers(page).next().unwrap();
        (d, id)
    }
    fn read(d: &Doc, id: Id) -> Vec<Fill> {
        fills(Said { doc: d, rules: &Rules::read(d.sheets()) }, id)
    }
    fn write(d: &mut Doc, id: Id, f: &[Fill]) {
        let r = Rules::read(d.sheets());
        set_fills(d, &r, id, f, (100.0, 50.0), &mut |f| f.image.clone())
    }

    /// Both were written each time, over what a class of the site says.
    #[test]
    fn a_button_painted_behind_says_nothing_of_its_words() {
        let mut d = Doc::new();
        d.read_sheet("s.css", ".b{color:#ffffff;background-color:#ff0000}");
        let (page, _) = d.read_page("<body><button class=\"b\">Buy</button></body>");
        let id = d.layers(page).next().unwrap();
        let rules = Rules::read(d.sheets());
        set_backgrounds(&mut d, &rules, id, &[Fill::solid(Rgba::of(0x0000_ffff))], (80.0, 30.0), &mut |_| String::new());
        assert_eq!((d.style(id, "color"), d.style(id, "background-color")), ("", "#0000ff"));
        d.set_style(id, "background-color", "");
        set_fills(&mut d, &rules, id, &[Fill::solid(Rgba::BLACK)], (80.0, 30.0), &mut |_| String::new());
        assert_eq!((d.style(id, "color"), d.style(id, "background-color")), ("#000000", ""));
        assert_eq!(backgrounds(Said { doc: &d, rules: &rules }, id), [Fill::solid(Rgba::of(0xff00_00ff))]);
    }

    #[test]
    fn a_picture_keeps_its_file_through_the_props() {
        let (mut d, id) = layer("", "");
        let name = "0123456789abcdef0123456789abcdef01234567";
        let address = format!("../assets/images/{name}.jpg");
        let mut f = Fill { kind: Kind::Image, image: address.clone(), ..Fill::default() };
        f.set_crop([0.0, 0.0, 2.0, 1.0]);
        write(&mut d, id, &[f]);
        assert!(d.attr(id, name::KALKA_PROPS).contains(&format!("\"{name}\"")));
        assert_eq!(read(&d, id)[0].image, address);
        // Shown by a copy, its name is all there is.
        d.set_style(id, "background-image", "url(../assets/images/other.png)");
        assert!(read(&d, id)[0].is_bare())
    }

    #[test]
    fn a_crop_follows_its_layer() {
        let (mut d, id) = layer("", "");
        let mut f = Fill { kind: Kind::Image, image: "../a.png".into(), ..Fill::default() };
        f.set_crop([-0.5, 0.0, 2.0, 1.0]);
        write(&mut d, id, &[f]);
        assert_eq!(d.style(id, "background-size"), "200% 100%");
        assert_eq!(d.style(id, "background-position"), "50% 0px");
        let back = read(&d, id);
        assert_eq!((back[0].scale, back[0].crop()), (Scale::Crop, Some([-0.5, 0.0, 2.0, 1.0])));
        // Nothing to divide by: it stays as it came, and covers.
        let (d, id) = layer("", "data-kalka-props='{\"fills\":[{\"type\":\"IMAGE\",\"imageScaleMode\":\"CROP\",\"imageTransform\":{\"m00\":0,\"m11\":1}}]}'");
        assert_eq!(read(&d, id)[0].crop(), None)
    }

    #[test]
    fn a_plain_colour_is_one_declaration() {
        let (mut d, id) = layer("background: var(--brand); width: 3px", "");
        let mut f = read(&d, id);
        assert_eq!((f.len(), f[0].color.css(), f[0].follows.as_deref()), (1, "#ff0000".into(), Some("--brand")));
        f[0].follows = None;
        f[0].opacity = 0.5;
        write(&mut d, id, &f);
        assert_eq!(d.attr(id, name::STYLE), "width: 3px; background-color: #ff000080");
        assert_eq!(read(&d, id)[0].opacity, 128.0 / 255.0);
    }
    #[test]
    fn several_fills_are_layers_the_top_one_first() {
        let (mut d, id) = layer("", "");
        let mut g = Fill::default();
        g.become_kind(Kind::Linear);
        g.angle = 45.0;
        let f = vec![Fill::solid(Rgba::BLACK), g, Fill { kind: Kind::Image, image: "a b.png".into(), blend: Blend::Multiply, ..Fill::default() }];
        write(&mut d, id, &f);
        let image = d.style(id, "background-image");
        assert!(image.starts_with("url(\"a b.png\"), linear-gradient(45deg, #d9d9d9 0%, #d9d9d900 100%), linear-gradient(#000000"), "{image}");
        assert_eq!(d.style(id, "background-size"), "cover, auto, auto");
        assert_eq!(read(&d, id), f);
        assert!(!d.has_attr(id, name::KALKA_PROPS));
    }
    #[test]
    fn what_css_cannot_say_is_in_the_props() {
        let (mut d, id) = layer("", "data-kalka-props='{\"fills\":[{\"type\":\"SOLID\",\"color\":{\"r\":1,\"g\":0,\"b\":0,\"a\":1},\"mine\":7,\"blendMode\":\"LINEAR_BURN\"}]}'");
        let mut f = read(&d, id);
        f[0].shown = false;
        f.push(Fill { shown: false, ..Fill::default() });
        write(&mut d, id, &f);
        assert_eq!(d.attr(id, name::STYLE), "");
        let p = d.attr(id, name::KALKA_PROPS);
        assert!(p.contains("\"mine\":7") && p.contains("LINEAR_BURN") && p.contains("\"visible\":false"), "{p}");
        let again = read(&d, id);
        assert_eq!((again.len(), again[0].shown), (2, false));
        write(&mut d, id, &[Fill::solid(Rgba::WHITE)]);
        assert!(!d.has_attr(id, name::KALKA_PROPS));
    }
    #[test]
    fn a_class_gives_a_fill_that_can_be_taken_away() {
        let (mut d, id) = layer("", "class='red'");
        assert_eq!(read(&d, id)[0].color.css(), "#ff0000");
        write(&mut d, id, &[]);
        assert_eq!(d.attr(id, name::STYLE), "background: none");
        assert!(read(&d, id).is_empty());
    }
    #[test]
    fn a_turned_gradient_comes_back_from_the_props() {
        for angle in [0.0, 45.0, 90.0, 180.0, 270.0, 333.0] {
            let mut f = Fill::default();
            f.become_kind(Kind::Linear);
            f.angle = angle;
            let g = Fill::of_json(&Value::Object(f.to_json())).unwrap();
            assert!((g.angle - angle).abs() < 0.05, "{angle} {}", g.angle)
        }
    }
    #[test]
    fn a_background_as_people_write_it() {
        let (d, id) = layer("background: linear-gradient(to right, red, #00f 30%, white), url('x.png') center / contain no-repeat #123", "");
        let f = read(&d, id);
        assert_eq!(f.iter().map(|f| f.kind).collect::<Vec<_>>(), [Kind::Solid, Kind::Image, Kind::Linear]);
        assert_eq!((f[1].scale, f[2].angle, f[2].stops[1].at), (Scale::Fit, 90.0, 0.3));
        let (d, id) = layer("background: none", "class='red'");
        assert!(read(&d, id).is_empty());
    }
    #[test]
    fn words_and_drawings() {
        let mut d = Doc::new();
        let (page, _) = d.read_page("<body><p style='color: #112233'>Hi</p><svg><defs><path/></defs><g fill='#445566'><path d=''/></g></svg></body>");
        let ids: Vec<Id> = d.layers(page).collect();
        assert_eq!(read(&d, ids[0])[0].color.css(), "#112233");
        assert_eq!(read(&d, ids[1])[0].color.css(), "#445566");
        write(&mut d, ids[1], &[Fill::solid(Rgba::WHITE)]);
        assert_eq!(read(&d, ids[1])[0].color.css(), "#ffffff");
        assert_eq!(shapes(&d, ids[1]).len(), 1);
        let mut two = read(&d, ids[0]);
        two.push(Fill::solid(Rgba::BLACK.with_alpha(0.5)));
        write(&mut d, ids[0], &two);
        assert_eq!((d.style(ids[0], "color"), d.style(ids[0], "background-clip")), ("transparent", "text"));
        assert_eq!(read(&d, ids[0]).len(), 2);
        write(&mut d, ids[0], &[]);
        assert_eq!(d.style(ids[0], "color"), "transparent");
        assert!(read(&d, ids[0]).is_empty());
    }
    #[test]
    fn a_text_has_a_box_too() {
        let mut d = Doc::new();
        let (page, _) = d.read_page("<body><p style='color: #112233; background: #eeeeee'>Hi</p></body>");
        let id = d.layers(page).next().unwrap();
        let behind = |d: &Doc| backgrounds(Said { doc: d, rules: &Rules::read(d.sheets()) }, id);
        let css = |f: Vec<Fill>| f.iter().map(Fill::color_css).collect::<Vec<_>>();
        assert_eq!((css(read(&d, id)), css(behind(&d))), (vec!["#112233".to_string()], vec!["#eeeeee".to_string()]));
        // The words change, the box stays; then the other way round.
        write(&mut d, id, &[Fill::solid(Rgba::BLACK)]);
        assert_eq!((d.style(id, "color"), d.style(id, "background-color")), ("#000000", "#eeeeee"));
        let mut g = Fill::solid(Rgba::BLACK);
        g.become_kind(Kind::Linear);
        write(&mut d, id, &[g.clone()]);
        assert_eq!(d.style(id, "background-clip"), "text, border-box");
        assert_eq!((read(&d, id)[0].kind, read(&d, id).len(), behind(&d).len()), (Kind::Linear, 1, 1));
        let rules = Rules::read(d.sheets());
        let mut none = |_: &Fill| String::new();
        let hidden = Fill { shown: false, ..Fill::solid(Rgba::WHITE) };
        set_backgrounds(&mut d, &rules, id, &[hidden], (10.0, 10.0), &mut none);
        assert_eq!((d.style(id, "background-clip"), behind(&d)[0].shown), ("text", false));
        set_backgrounds(&mut d, &rules, id, &[], (10.0, 10.0), &mut none);
        assert_eq!((read(&d, id)[0].kind, behind(&d).len()), (Kind::Linear, 0));
        write(&mut d, id, &[Fill::solid(Rgba::BLACK)]);
        assert_eq!((d.style(id, "background-image"), d.style(id, "background-clip"), d.style(id, "color")), ("", "", "#000000"))
    }
}
