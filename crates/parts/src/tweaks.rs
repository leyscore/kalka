// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The quick settings of an artboard: a few sliders that restyle all of it. What the artboard is made of
//! becomes variables of a collection of its own, and a slider writes what each of them comes to. What the
//! design had, where the sliders are and the positions kept under a name are a note of that collection,
//! as the official app writes it.
use crate::variables::{VariableKind, Variables, quoted};
use kalka_doc::{Doc, Id, decls, name};
use kalka_style::flow::{self, Flow};
use kalka_style::props::{self, Members};
use kalka_style::{Rgba, Said, value};
use serde_json::{Value, json};

const NOTE: &str = "tweaks";

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Tweak {
    Spacing,
    Radius,
    Headings,
    Text,
    Font,
    Contrast,
    Shadow,
    Color,
    Accent,
    Dark,
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Range {
    pub least: f32,
    pub most: f32,
    pub step: f32,
    /// Where the design is as it was drawn.
    pub rest: f32,
}
impl Tweak {
    /// In the order they are shown.
    pub const ALL: [Tweak; 10] = [Self::Spacing, Self::Radius, Self::Headings, Self::Text, Self::Font, Self::Contrast, Self::Shadow, Self::Color, Self::Accent, Self::Dark];

    fn key(self) -> &'static str {
        ["spacing", "radius", "headings", "text", "font", "contrast", "shadow", "color", "accent", "dark"][self as usize]
    }
    /// The group its variables are in.
    fn group(self) -> &'static str {
        ["Spacing", "Radius", "Headings", "Text", "Font", "Contrast", "Shadow", "Color", "Accent", "Surface"][self as usize]
    }
    fn scopes(self) -> &'static [&'static str] {
        match self {
            Self::Spacing => &["GAP"],
            Self::Radius => &["CORNER_RADIUS"],
            Self::Headings | Self::Text => &["FONT_SIZE"],
            Self::Font => &["FONT_FAMILY"],
            Self::Contrast => &["TEXT_FILL"],
            Self::Shadow => &["EFFECT_FLOAT"],
            Self::Color | Self::Accent => &["ALL_FILLS", "STROKE", "EFFECT_COLOR"],
            Self::Dark => &["ALL_FILLS", "STROKE"],
        }
    }
    pub fn range(self) -> Range {
        let (least, most, step, rest) = match self {
            Self::Spacing => (0.5, 2.0, 0.05, 1.0),
            Self::Radius | Self::Shadow => (0.0, 3.0, 0.05, 1.0),
            Self::Headings => (0.6, 1.6, 0.02, 1.0),
            Self::Text => (0.8, 1.3, 0.02, 1.0),
            Self::Contrast => (0.4, 1.6, 0.02, 1.0),
            Self::Accent => (-180.0, 180.0, 1.0, 0.0),
            Self::Font => (0.0, PAIRS.len() as f32, 1.0, 0.0),
            Self::Color => (0.0, SWATCHES.len() as f32, 1.0, 0.0),
            Self::Dark => (0.0, 1.0, 1.0, 0.0),
        };
        Range { least, most, step, rest }
    }
    /// The nearest position there is.
    pub fn held(self, v: f32) -> f32 {
        let r = self.range();
        if !v.is_finite() {
            return r.rest;
        }
        let v = r.least + ((v.clamp(r.least, r.most) - r.least) / r.step).round() * r.step;
        ((v * 100.0).round() / 100.0).min(r.most)
    }
    /// The accent turns what the swatch gave, and contrast is set in the dark: those come last.
    fn turn(self) -> u8 {
        match self {
            Self::Dark => 1,
            Self::Contrast => 2,
            Self::Color => 3,
            Self::Accent => 4,
            _ => 0,
        }
    }
}

/// The accents on offer; the design's own is before them.
pub const SWATCHES: [u32; 7] = [0x2f5bea, 0x7c3aed, 0xe93d82, 0xe5484d, 0xf76b15, 0x30a46c, 0x27272a];
/// The fonts on offer: the titles', then the text's.
pub const PAIRS: [(&str, &str); 5] = [("Inter", "Inter"), ("Fraunces", "Inter"), ("Space Grotesk", "Space Grotesk"), ("Playfair Display", "Lora"), ("JetBrains Mono", "Inter")];

/// The colour of a swatch, by the position of [`Tweak::Color`].
pub fn swatch(at: f32) -> Option<Rgba> {
    SWATCHES.get((at as usize).checked_sub(1)?).map(|c| Rgba::of(c << 8 | 255))
}

/// What the design had.
#[derive(Clone, PartialEq, Debug)]
enum Base {
    Size(f32),
    Ink(Rgba),
    Face(String),
}
impl Base {
    fn css(&self) -> String {
        match self {
            Base::Size(v) => value::to_px(*v),
            Base::Ink(c) => c.css(),
            Base::Face(f) if f.split(' ').all(|w| w.starts_with(char::is_alphabetic) && w.chars().all(|c| c.is_alphanumeric() || c == '-')) => f.clone(),
            Base::Face(f) => quoted(f),
        }
    }
    fn kind(&self) -> VariableKind {
        match self {
            Base::Size(_) => VariableKind::Number,
            Base::Ink(_) => VariableKind::Color,
            Base::Face(_) => VariableKind::Text,
        }
    }
    fn read(v: &Value) -> Option<Base> {
        match v {
            Value::Number(n) => Some(n.as_f64()? as f32).filter(|n| n.is_finite()).map(Base::Size),
            Value::String(s) => Some(Base::Face(s.clone())),
            Value::Object(_) => Some(Base::Ink(props::color_of(Some(v), Rgba::BLACK))),
            _ => None,
        }
    }
    fn json(&self) -> Value {
        match self {
            Base::Size(v) => props::num(*v),
            Base::Ink(c) => props::color(*c),
            Base::Face(f) => f.clone().into(),
        }
    }
}
/// A variable a slider drives.
#[derive(Clone, PartialEq, Debug)]
struct Target {
    variable: String,
    base: Base,
    /// The font of titles, not of text.
    title: bool,
}
#[derive(Clone, PartialEq, Debug)]
pub struct Slider {
    pub kind: Tweak,
    pub value: f32,
    /// The person does not want to see it: it rests.
    pub hidden: bool,
    /// The accent of the design, which the swatches move.
    pub anchor: Option<Rgba>,
    targets: Vec<Target>,
}
#[derive(Clone, PartialEq, Debug)]
pub struct Preset {
    pub id: String,
    pub name: String,
    /// Offered to whoever opens the link of the prototype.
    pub shared: bool,
    values: Vec<(Tweak, f32)>,
}
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Tweaks {
    /// The `data-kalka-id` of the artboard.
    artboard: String,
    pub sliders: Vec<Slider>,
    pub presets: Vec<Preset>,
}

fn read(note: &str) -> Option<Tweaks> {
    let m: Members = serde_json::from_str(note).ok()?;
    let list = |v: Option<&Value>| v.and_then(Value::as_array).cloned().unwrap_or_default();
    let kind = |s: &str| Tweak::ALL.into_iter().find(|t| t.key() == s);
    let target = |v: &Value| Some(Target { variable: v["variableId"].as_str()?.into(), base: Base::read(&v["base"])?, title: v["role"] == "headings" });
    let slider = |v: &Value| {
        let kind = kind(v["kind"].as_str()?)?;
        Some(Slider {
            kind,
            value: kind.held(props::num_of(v.get("value"), kind.range().rest)),
            hidden: v["hidden"] == true,
            anchor: v.get("anchor").filter(|a| a.is_object()).map(|a| props::color_of(Some(a), Rgba::BLACK)),
            targets: list(v.get("targets")).iter().filter_map(target).collect(),
        })
    };
    let preset = |v: &Value| {
        let values = v["values"].as_object().into_iter().flatten().filter_map(|(k, n)| kind(k).map(|t| (t, t.held(props::num_of(Some(n), t.range().rest)))));
        Some(Preset { id: v["id"].as_str()?.into(), name: v["name"].as_str().unwrap_or("").into(), shared: v["shared"] == true, values: values.collect() })
    };
    Some(Tweaks {
        artboard: m.get("artboardId")?.as_str()?.into(),
        sliders: list(m.get("controls")).iter().filter_map(slider).collect(),
        presets: list(m.get("presets")).iter().filter_map(preset).collect(),
    })
}
fn write(t: &Tweaks) -> String {
    let target = |x: &Target| {
        let mut v = json!({ "variableId": x.variable, "base": x.base.json() });
        if let Base::Face(_) = x.base {
            v["role"] = if x.title { "headings" } else { "text" }.into()
        }
        v
    };
    let slider = |c: &Slider| {
        let mut v = json!({ "kind": c.kind.key(), "value": props::num(c.value), "targets": c.targets.iter().map(target).collect::<Vec<_>>() });
        if c.hidden {
            v["hidden"] = true.into()
        }
        if let Some(a) = c.anchor {
            v["anchor"] = props::color(a)
        }
        v
    };
    let preset = |p: &Preset| {
        let values: Members = p.values.iter().map(|(k, n)| (k.key().into(), props::num(*n))).collect();
        let mut v = json!({ "id": p.id, "name": p.name, "values": values });
        if p.shared {
            v["shared"] = true.into()
        }
        v
    };
    json!({
        "artboardId": t.artboard,
        "controls": t.sliders.iter().map(slider).collect::<Vec<_>>(),
        "presets": t.presets.iter().map(preset).collect::<Vec<_>>(),
    })
    .to_string()
}

// ---- what a position does

/// How light a colour is, how far from grey, and its hue in degrees.
fn polar(c: Rgba) -> [f32; 3] {
    let [l, a, b] = c.lab();
    [l, a.hypot(b), b.atan2(a).to_degrees().rem_euclid(360.0)]
}
/// The colour there, as far from grey as a screen can show with that light and that hue.
fn of_polar([l, c, h]: [f32; 3], alpha: f32) -> Rgba {
    let (sin, cos) = h.to_radians().sin_cos();
    let l = l.clamp(0.0, 1.0);
    let at = |c: f32| {
        let want = [l, c * cos, c * sin];
        let made = Rgba::from_lab(want);
        (made, made.lab().iter().zip(want).all(|(x, y)| (x - y).abs() < 0.0003))
    };
    let (mut made, fits) = at(c.max(0.0));
    if !fits {
        let (mut low, mut high) = (0.0, c);
        for _ in 0..12 {
            let mid = (low + high) / 2.0;
            if at(mid).1 { low = mid } else { high = mid }
        }
        made = at(low).0
    }
    Rgba { a: alpha, ..made }
}
/// A colour turned around the wheel, as the accent's slider turns it.
pub fn turned(c: Rgba, by: f32) -> Rgba {
    let [l, chroma, h] = polar(c);
    of_polar([l, chroma, h + by], c.a)
}

fn moved(s: &Slider, x: &Target, from: Base) -> Base {
    let (kind, v) = (s.kind, s.value);
    if s.hidden || v == kind.range().rest {
        return from;
    }
    match from {
        Base::Face(f) => Base::Face(PAIRS.get((v as usize).wrapping_sub(1)).map_or(f, |p| if x.title { p.0 } else { p.1 }.into())),
        Base::Size(n) => {
            // Letters take half pixels.
            let parts = if matches!(kind, Tweak::Headings | Tweak::Text) { 2.0 } else { 100.0 };
            Base::Size(((n * v).max(0.0) * parts).round() / parts)
        }
        Base::Ink(c) => {
            let [l, chroma, h] = polar(c);
            let to = match kind {
                Tweak::Contrast => [0.5 + (l - 0.5) * v, chroma, h],
                Tweak::Accent => [l, chroma, h + v],
                // White becomes a deep grey, not black, and pale greys can still be read on it.
                Tweak::Dark => [0.14 + 0.84 * (1.0 - l).max(0.0).powf(0.7), chroma, h],
                Tweak::Color => {
                    let Some(goal) = swatch(v) else { return Base::Ink(c) };
                    let Some(anchor) = s.anchor else { return Base::Ink(goal.with_alpha(c.a)) };
                    // The accent becomes the swatch; its tints and shades keep their distance from it.
                    let (a, g) = (polar(anchor), polar(goal));
                    let share = if a[1] > 0.0 { chroma / a[1] } else { 1.0 };
                    [l + (g[0] - a[0]) * share.min(1.0), g[1] * share, h + g[2] - a[2]]
                }
                _ => return Base::Ink(c),
            };
            Base::Ink(of_polar(to, c.a))
        }
    }
}

impl Tweaks {
    pub fn slider(&self, kind: Tweak) -> Option<&Slider> {
        self.sliders.iter().find(|s| s.kind == kind)
    }
    /// Whether anything is away from what was drawn.
    pub fn is_moved(&self) -> bool {
        self.sliders.iter().any(|s| s.value != s.kind.range().rest)
    }
    /// The preset whose positions the sliders have.
    pub fn preset_shown(&self) -> Option<&Preset> {
        self.presets.iter().find(|p| {
            let at = |t: Tweak| p.values.iter().find(|v| v.0 == t).map_or(t.range().rest, |v| v.1);
            self.sliders.iter().filter(|s| !s.hidden).all(|s| (at(s.kind) - s.value).abs() < 0.001)
        })
    }
    /// What each variable comes to under all that drives it.
    fn worth(&self) -> Vec<(&str, Base)> {
        let mut order: Vec<&Slider> = self.sliders.iter().collect();
        order.sort_by_key(|s| s.kind.turn());
        let mut out: Vec<(&str, Base)> = vec![];
        let mut at = std::collections::HashMap::new();
        for s in order {
            for x in &s.targets {
                let i = *at.entry(x.variable.as_str()).or_insert_with(|| {
                    out.push((&x.variable, x.base.clone()));
                    out.len() - 1
                });
                out[i].1 = moved(s, x, out[i].1.clone())
            }
        }
        out
    }
}

/// The collection that holds the tweaks of an artboard, by its place.
fn find(d: &Doc, vars: &Variables, artboard: Id) -> Option<(usize, Tweaks)> {
    let id = d.attr(artboard, name::KALKA_ID);
    if id.is_empty() {
        return None;
    }
    vars.collections.iter().enumerate().find_map(|(i, c)| {
        let note = c.note(NOTE);
        (!note.is_empty()).then(|| read(note))?.filter(|t| t.artboard == id).map(|t| (i, t))
    })
}
/// The tweaks of an artboard, among the variables of its document.
pub fn tweaks_of(d: &Doc, vars: &Variables, artboard: Id) -> Option<Tweaks> {
    find(d, vars, artboard).map(|f| f.1)
}
fn keep(d: &mut Doc, vars: &mut Variables, at: usize, t: &Tweaks, label: &str) -> bool {
    for (id, base) in t.worth() {
        let mode = vars.collections[at].default_mode;
        vars.set(id, mode, &base.css());
    }
    vars.collections[at].set_note(NOTE, &write(t));
    vars.save(d, label)
}

// ---- what an artboard is made of

/// From this size, text is a title.
const TITLE: f32 = 24.0;
/// Corners this round are a pill's, and stay so.
const PILL: f32 = 500.0;
/// How far from grey a colour is: a text below the first is grey, anything else below the second; from the
/// third, it is an accent and not a tint.
const GREY: f32 = 0.04;
const TINT: f32 = 0.02;
const VIVID: f32 = 0.08;
/// How far in hue a colour is still one of the accent's.
const NEAR: f32 = 25.0;

/// A piece of what a layer says: which declaration, and where in its value.
struct Piece {
    of: usize,
    at: std::ops::Range<usize>,
}
/// A declaration that is to follow variables. Those of a class are written on the layer, before its own.
struct Decl {
    id: Id,
    name: String,
    value: String,
    of_class: bool,
}
struct Painted {
    piece: Piece,
    color: Rgba,
    polar: [f32; 3],
    text: bool,
    shadow: bool,
}
struct Found {
    kind: Tweak,
    key: String,
    base: Base,
    title: bool,
    pieces: Vec<Piece>,
}
#[derive(Default)]
struct Search {
    decls: Vec<Decl>,
    found: Vec<Found>,
    by: std::collections::HashMap<(Tweak, String), usize>,
    paints: Vec<Painted>,
    /// How many pieces were found.
    many: usize,
}

/// The parts of a value between spaces, commas and slashes, what is in brackets kept whole.
fn parts(v: &str) -> impl Iterator<Item = std::ops::Range<usize>> {
    value::list(v).flat_map(value::words).flat_map(|w| if w.contains('(') { w.split('\0') } else { w.split('/') }).filter(|w| !w.is_empty()).map(|w| {
        let from = w.as_ptr() as usize - v.as_ptr() as usize;
        from..from + w.len()
    })
}
fn is_line(p: &str) -> bool {
    p.starts_with("border") || p.starts_with("outline") || matches!(p, "stroke" | "-webkit-text-stroke" | "text-decoration-color")
}

impl Search {
    fn add(&mut self, kind: Tweak, key: String, base: Base, title: bool, piece: Piece) {
        let i = *self.by.entry((kind, key)).or_insert_with_key(|(_, key)| {
            self.found.push(Found { kind, key: key.clone(), base, title, pieces: vec![] });
            self.found.len() - 1
        });
        self.found[i].pieces.push(piece);
        self.many += 1
    }
    fn size(&mut self, kind: Tweak, v: &str, piece: Piece) {
        // Lengths in other units already follow something else.
        let Some(n) = value::number(v).filter(|(n, unit)| *unit == "px" && *n > 0.0 && (kind != Tweak::Radius || *n < PILL)) else { return };
        self.add(kind, value::show(n.0, 2), Base::Size(n.0), false, piece)
    }
    fn paint(&mut self, v: &str, piece: Piece, text: bool, shadow: bool) -> bool {
        let Some(color) = Rgba::parse(v) else { return false };
        if color.a > 0.0 {
            self.many += 1;
            self.paints.push(Painted { piece, color, polar: polar(color), text, shadow })
        }
        true
    }

    /// Reads what a layer says, by its own style and by its classes.
    fn read(&mut self, d: &Doc, id: Id) {
        let own: Vec<&str> = decls(d.attr(id, name::STYLE)).map(|x| x.0).collect();
        let laid = flow::flow(Said::of(d), id) != Flow::Free;
        for (p, _) in d.looks(id) {
            let Some((_, v)) = d.last_look(id, &[&p]) else { continue };
            let first = self.decls.len();
            let piece = |at| Piece { of: first, at };
            let before = self.many;
            let p = p.as_str();
            if p.starts_with("padding") || matches!(p, "gap" | "row-gap" | "column-gap") {
                if laid {
                    parts(v).for_each(|r| self.size(Tweak::Spacing, &v[r.clone()], piece(r)))
                }
            } else if p.ends_with("radius") {
                parts(v).for_each(|r| self.size(Tweak::Radius, &v[r.clone()], piece(r)))
            } else if p == "font-size" {
                let title = value::px(v).is_some_and(|n| n >= TITLE);
                self.size(if title { Tweak::Headings } else { Tweak::Text }, v, piece(0..v.len()))
            } else if p == "font-family" {
                if let Some(first) = value::list(v).next().filter(|f| !f.contains("var(")) {
                    let title = kalka_style::letters::font_size(Said::of(d), id) >= TITLE;
                    let face = kalka_style::letters::unquoted(first);
                    let key = format!("{}/{face}", if title { "headings" } else { "text" });
                    let from = first.as_ptr() as usize - v.as_ptr() as usize;
                    self.add(Tweak::Font, key, Base::Face(face), title, piece(from..from + first.len()))
                }
            } else if matches!(p, "box-shadow" | "text-shadow") {
                for one in value::list(v) {
                    let start = one.as_ptr() as usize - v.as_ptr() as usize;
                    let inside = value::words(one).any(|w| w == "inset");
                    let mut n = 0;
                    for r in parts(one) {
                        let (word, at) = (&one[r.clone()], start + r.start..start + r.end);
                        if word == "inset" || self.paint(word, piece(at.clone()), false, true) {
                            continue;
                        }
                        n += 1;
                        // How far down it falls, and its blur.
                        if !inside && (n == 2 || n == 3) {
                            self.size(Tweak::Shadow, word, piece(at))
                        }
                    }
                }
            } else if matches!(p, "color" | "fill" | "background-color" | "background") || is_line(p) {
                parts(v).for_each(|r| {
                    self.paint(&v[r.clone()], piece(r), p == "color", false);
                })
            }
            if before != self.many {
                self.decls.push(Decl { id, name: p.into(), value: v.into(), of_class: !own.contains(&p) })
            }
        }
    }
    /// An artboard and all it holds but what is in an instance, which its component says.
    fn walk(&mut self, d: &Doc, id: Id) {
        self.read(d, id);
        if !crate::is_instance(d, id) {
            for k in d.children(id).filter(|k| d.node(*k).kind() == kalka_doc::Kind::Element) {
                self.walk(d, k)
            }
        }
    }
    /// Gives each colour to what drives it.
    fn sort_paints(&mut self) {
        let mut tinted = vec![];
        for p in std::mem::take(&mut self.paints) {
            if !p.shadow && p.polar[1] < if p.text { GREY } else { TINT } {
                let kind = if p.text { Tweak::Contrast } else { Tweak::Dark };
                self.add(kind, p.color.css().to_uppercase(), Base::Ink(p.color), false, p.piece)
            } else if p.polar[1] >= TINT {
                tinted.push(p)
            }
        }
        // The accent is the hue most vivid colours are near of; what is near of it moves with it.
        let apart = |a: f32, b: f32| (a - b + 180.0).rem_euclid(360.0) - 180.0;
        let mut hues = [0u32; 360];
        let vivid = |p: &&Painted| p.polar[1] >= VIVID;
        tinted.iter().filter(vivid).for_each(|p| hues[p.polar[2] as usize % 360] += 1);
        let near = |h: f32| hues.iter().enumerate().filter(|(i, _)| apart(*i as f32 + 0.5, h).abs() <= NEAR).map(|x| x.1).sum::<u32>();
        let Some(main) = tinted.iter().filter(vivid).map(|p| p.polar[2]).fold(None, |best: Option<(u32, f32)>, h| {
            let n = near(h);
            if best.is_none_or(|b| n > b.0) { Some((n, h)) } else { best }
        }) else {
            return;
        };
        for p in tinted {
            if apart(p.polar[2], main.1).abs() <= NEAR {
                self.add(Tweak::Accent, p.color.css().to_uppercase(), Base::Ink(p.color), false, p.piece)
            }
        }
    }
}

// ---- commands

/// Has variables say what the artboard is made of, and puts the sliders on them, in one step. Again, it
/// takes in what came since, where the sliders are. False when there is nothing to tweak.
pub fn create(d: &mut Doc, artboard: Id) -> bool {
    let mut vars = Variables::of(d);
    if vars.broken {
        return false;
    }
    let mut s = Search::default();
    s.walk(d, artboard);
    s.sort_paints();
    let known = find(d, &vars, artboard);
    let Search { mut decls, mut found, .. } = s;
    if found.is_empty() {
        return known.is_some();
    }
    // Sizes from the smallest, colours from the most vivid: the first is the accent itself.
    let rank = |f: &Found| match &f.base {
        Base::Size(v) => *v,
        Base::Ink(c) => -polar(*c)[1],
        Base::Face(_) => 0.0,
    };
    found.sort_by(|a, b| rank(a).total_cmp(&rank(b)));
    crate::step(d, "Create tweaks", |d| {
        let own_id = d.lasting_id(artboard);
        let (at, mut t) = known.unwrap_or_else(|| {
            let name = format!("{} tweaks", d.layer_name(artboard));
            (vars.add_collection(d, &name), Tweaks { artboard: own_id, ..Tweaks::default() })
        });
        let mut puts: Vec<(Piece, String)> = vec![];
        for f in found {
            let i = place(&mut t, f.kind);
            let name = format!("{}/{}", f.kind.group(), f.key);
            // The files of the official app have their colours in capitals.
            let had = t.sliders[i].targets.iter().find(|x| vars.get(&x.variable).is_some_and(|v| v.name.eq_ignore_ascii_case(&name)));
            let id = match had {
                Some(x) => x.variable.clone(),
                None => {
                    let id = vars.add(d, at, &name, f.base.kind(), &f.base.css());
                    if let Some(v) = vars.get_mut(&id) {
                        v.scopes = f.kind.scopes().iter().map(|s| s.to_string()).collect();
                        v.hidden = true
                    }
                    t.sliders[i].targets.push(Target { variable: id.clone(), base: f.base, title: f.title });
                    id
                }
            };
            puts.extend(f.pieces.into_iter().map(|p| (p, id.clone())))
        }
        share(&mut t);
        // It names them.
        keep(d, &mut vars, at, &t, "Create tweaks");
        // From the end, so that what is before stays where it was.
        puts.sort_by_key(|p| std::cmp::Reverse((p.0.of, p.0.at.start)));
        for (p, id) in puts {
            if let Some(v) = vars.get(&id) {
                decls[p.of].value.replace_range(p.at, &format!("var({})", v.prop))
            }
        }
        for all in decls.chunk_by(|a, b| a.id == b.id) {
            follow(d, all)
        }
    });
    true
}
/// Writes on a layer what it says from now on.
fn follow(d: &mut Doc, all: &[Decl]) {
    let id = all[0].id;
    // What a class says stays before what the layer does, which may be only one side of it.
    let mut style: String = all.iter().filter(|x| x.of_class).map(|x| format!("{}: {}; ", x.name, x.value)).collect();
    style.push_str(d.attr(id, name::STYLE));
    d.set_attr(id, name::STYLE, &style);
    props::restyle(d, id, &all.iter().map(|x| (x.name.as_str(), &x.value)).collect::<Vec<_>>())
}
fn place(t: &mut Tweaks, kind: Tweak) -> usize {
    t.sliders.iter().position(|s| s.kind == kind).unwrap_or_else(|| {
        t.sliders.push(Slider { kind, value: kind.range().rest, hidden: false, anchor: None, targets: vec![] });
        t.sliders.len() - 1
    })
}
/// The dark drives the greys of contrast too, and the swatches what the accent does.
fn share(t: &mut Tweaks) {
    for (from, to) in [(Tweak::Contrast, Tweak::Dark), (Tweak::Accent, Tweak::Color)] {
        let Some(all) = t.slider(from).map(|s| s.targets.clone()) else { continue };
        if to == Tweak::Dark && t.slider(to).is_none() {
            continue;
        }
        let i = place(t, to);
        let s = &mut t.sliders[i];
        if let (Tweak::Color, None, Some(Base::Ink(c))) = (to, s.anchor, all.first().map(|x| &x.base)) {
            s.anchor = Some(*c)
        }
        for x in all {
            if !s.targets.iter().any(|y| y.variable == x.variable) {
                s.targets.push(x)
            }
        }
    }
    t.sliders.sort_by_key(|s| s.kind as usize)
}

/// Changes the tweaks of an artboard, in one step or in the one that is open. False when nothing changes.
fn change(d: &mut Doc, artboard: Id, label: &str, f: impl FnOnce(&mut Tweaks)) -> bool {
    let mut vars = Variables::of(d);
    let Some((at, was)) = find(d, &vars, artboard) else { return false };
    let mut t = was.clone();
    f(&mut t);
    t != was && keep(d, &mut vars, at, &t, label)
}
fn put(t: &mut Tweaks, at: impl Fn(Tweak) -> f32) {
    for s in t.sliders.iter_mut().filter(|s| !s.hidden) {
        s.value = s.kind.held(at(s.kind))
    }
}

pub fn set(d: &mut Doc, artboard: Id, kind: Tweak, v: f32) -> bool {
    change(d, artboard, "Tweak", |t| t.sliders.iter_mut().filter(|s| s.kind == kind).for_each(|s| s.value = kind.held(v)))
}
/// Puts every slider back where the design was.
pub fn reset(d: &mut Doc, artboard: Id) -> bool {
    change(d, artboard, "Reset tweaks", |t| put(t, |k| k.range().rest))
}
/// Takes a slider out of sight, at rest, or brings it back.
pub fn hide(d: &mut Doc, artboard: Id, kind: Tweak, hidden: bool) -> bool {
    change(d, artboard, if hidden { "Hide tweak" } else { "Show tweak" }, |t| {
        for s in t.sliders.iter_mut().filter(|s| s.kind == kind && s.hidden != hidden) {
            s.hidden = hidden;
            s.value = kind.range().rest
        }
    })
}
/// Takes the sliders and their variables away. The layers keep what they show.
pub fn remove(d: &mut Doc, artboard: Id) -> bool {
    let mut vars = Variables::of(d);
    let Some((at, _)) = find(d, &vars, artboard) else { return false };
    vars.collections.remove(at);
    vars.save(d, "Remove tweaks")
}

fn preset_name(s: &str) -> String {
    s.trim().chars().take(60).collect()
}
/// Keeps where the sliders are under a name.
pub fn save_preset(d: &mut Doc, artboard: Id, name: &str) -> bool {
    let (id, name) = (d.fresh_id(), preset_name(name));
    !name.is_empty()
        && change(d, artboard, "Save tweak preset", |t| {
            let values = t.sliders.iter().filter(|s| !s.hidden).map(|s| (s.kind, s.value)).collect();
            t.presets.push(Preset { id, name, shared: false, values })
        })
}
pub fn use_preset(d: &mut Doc, artboard: Id, id: &str) -> bool {
    change(d, artboard, "Apply tweak preset", |t| {
        if let Some(p) = t.presets.iter().find(|p| p.id == id).cloned() {
            put(t, |k| p.values.iter().find(|v| v.0 == k).map_or(k.range().rest, |v| v.1))
        }
    })
}
pub fn rename_preset(d: &mut Doc, artboard: Id, id: &str, name: &str) -> bool {
    let name = preset_name(name);
    !name.is_empty() && change(d, artboard, "Rename tweak preset", |t| t.presets.iter_mut().filter(|p| p.id == id).for_each(|p| p.name = name.clone()))
}
/// Offers a preset to whoever opens the link of the prototype, or no more.
pub fn share_preset(d: &mut Doc, artboard: Id, id: &str, on: bool) -> bool {
    change(d, artboard, "Share tweak preset", |t| t.presets.iter_mut().filter(|p| p.id == id).for_each(|p| p.shared = on))
}
pub fn remove_preset(d: &mut Doc, artboard: Id, id: &str) -> bool {
    change(d, artboard, "Delete tweak preset", |t| t.presets.retain(|p| p.id != id))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: &str = r#"<html><body><div data-kalka-id="f" data-kalka-name="Home" style="width: 400px; height: 300px; display: flex; gap: 24px; padding: 24px 12px; background-color: #ffffff"><p data-kalka-id="h" style="font-size: 32px; font-family: Inter, sans-serif; color: #111827">Title</p><p data-kalka-id="t" style="font-size: 16px; font-family: Inter; color: #6b7280">Text</p><div data-kalka-id="b" style="width: 90px; height: 30px; border-radius: 8px; background: #2f5bea; border: 2px solid #1e3a8a; box-shadow: 0px 4px 12px 0px #00000080"></div><div data-kalka-id="g" class="card" style="border-radius: 999px; background-color: #e0e7ff; padding-left: 7px"></div></div></body></html>"#;

    fn sample() -> (Doc, impl Fn(&Doc, &str) -> Id) {
        let mut d = Doc::new();
        let (body, _) = d.read_page(PAGE);
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page 1".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        d.read_sheet("s.css", ".card { display: flex; padding: 16px }");
        (d, |d: &Doc, id: &str| d.by_kalka_id(id).expect(id))
    }
    fn of(d: &Doc, f: Id) -> Tweaks {
        tweaks_of(d, &Variables::of(d), f).expect("tweaks")
    }
    fn is(d: &Doc, id: Id, p: &str) -> String {
        d.look(id, p).to_lowercase()
    }

    #[test]
    fn what_a_design_is_made_of_becomes_variables() {
        let (mut d, at) = sample();
        let f = at(&d, "f");
        d.start_history();
        assert!(create(&mut d, f));
        let vars = Variables::of(&d);
        assert_eq!(vars.collections[0].name, "Home tweaks");
        assert!(vars.all().all(|(_, v)| v.hidden && !v.scopes.is_empty()));
        // One value is one variable wherever it is, and a side is bound alone.
        let gap = d.style(f, "gap").to_string();
        assert!(gap.starts_with("var(--") && d.style(f, "padding").starts_with(&gap), "{}", d.attr(f, name::STYLE));
        assert_eq!((is(&d, f, "gap"), is(&d, f, "padding")), ("24px".into(), "24px 12px".into()));
        // What a class says does not cover what the layer says itself; a pill stays one.
        let g = at(&d, "g");
        assert_eq!(flow::padding(Said::of(&d), g), [16.0, 16.0, 16.0, 7.0]);
        assert_eq!(d.style(g, "border-radius"), "999px");
        assert!(d.style(at(&d, "h"), "font-family").ends_with(", sans-serif"));
        assert_eq!(of(&d, f).sliders.iter().map(|s| s.kind).collect::<Vec<_>>(), Tweak::ALL);
        assert!(d.undo().is_some() && Variables::of(&d).is_empty());
        assert_eq!(d.style(f, "gap"), "24px");
    }

    #[test]
    fn a_slider_moves_all_it_drives() {
        let (mut d, at) = sample();
        let [f, h, t, b, g] = ["f", "h", "t", "b", "g"].map(|i| at(&d, i));
        create(&mut d, f);
        assert!(set(&mut d, f, Tweak::Spacing, 1.5));
        assert_eq!((is(&d, f, "gap"), is(&d, f, "padding")), ("36px".into(), "36px 18px".into()));
        assert!(set(&mut d, f, Tweak::Headings, 1.1));
        assert_eq!((is(&d, h, "font-size"), is(&d, t, "font-size")), ("35px".into(), "16px".into()));
        assert!(set(&mut d, f, Tweak::Shadow, 2.0));
        assert!(is(&d, b, "box-shadow").starts_with("0px 8px 24px"));
        assert!(set(&mut d, f, Tweak::Color, 3.0));
        assert_eq!((is(&d, b, "background"), is(&d, g, "background-color")), ("#e93d82".into(), "#ffe5e9".into()));
        assert!(set(&mut d, f, Tweak::Font, 2.0));
        assert_eq!((is(&d, h, "font-family"), is(&d, t, "font-family")), ("fraunces, sans-serif".into(), "inter".into()));
        assert!(set(&mut d, f, Tweak::Dark, 1.0) && !set(&mut d, f, Tweak::Dark, 7.0));
        assert_eq!((is(&d, f, "background-color"), is(&d, h, "color")), ("#090909".into(), "#c4cfe4".into()));
        assert!(reset(&mut d, f) && !of(&d, f).is_moved());
        assert_eq!((is(&d, f, "gap"), is(&d, b, "background"), is(&d, h, "color")), ("24px".into(), "#2f5bea".into(), "#111827".into()));
    }

    #[test]
    fn positions_are_kept_under_a_name() {
        let (mut d, at) = sample();
        let (f, b) = (at(&d, "f"), at(&d, "b"));
        create(&mut d, f);
        set(&mut d, f, Tweak::Radius, 2.0);
        assert!(save_preset(&mut d, f, "  Round ") && !save_preset(&mut d, f, " "));
        reset(&mut d, f);
        assert_eq!(of(&d, f).preset_shown(), None);
        let id = of(&d, f).presets[0].id.clone();
        assert!(use_preset(&mut d, f, &id));
        assert_eq!(is(&d, b, "border-radius"), "16px");
        assert_eq!(of(&d, f).preset_shown().map(|p| p.name.clone()), Some("Round".into()));
        assert!(share_preset(&mut d, f, &id, true) && rename_preset(&mut d, f, &id, "Rounder"));
        assert!(of(&d, f).presets[0].shared);
        // A slider out of sight rests.
        assert!(hide(&mut d, f, Tweak::Radius, true));
        assert_eq!(is(&d, b, "border-radius"), "8px");
        assert!(remove_preset(&mut d, f, &id) && !use_preset(&mut d, f, &id));
    }

    #[test]
    fn new_layers_join_and_nothing_stays_behind() {
        let (mut d, at) = sample();
        let (f, b) = (at(&d, "f"), at(&d, "b"));
        create(&mut d, f);
        set(&mut d, f, Tweak::Spacing, 2.0);
        d.set_styles(b, &[("display", "flex"), ("padding", "7px")]);
        assert!(create(&mut d, f));
        assert_eq!((is(&d, b, "padding"), is(&d, f, "gap")), ("14px".into(), "48px".into()));
        assert_eq!(Variables::of(&d).collections.len(), 1);
        assert!(remove(&mut d, f) && Variables::of(&d).is_empty());
        assert_eq!(d.style(f, "gap"), "48px");
    }

    #[test]
    fn the_note_is_the_official_one() {
        let (mut d, at) = sample();
        let f = at(&d, "f");
        create(&mut d, f);
        set(&mut d, f, Tweak::Accent, -20.0);
        let note: Value = serde_json::from_str(Variables::of(&d).collections[0].note(NOTE)).expect("JSON");
        assert_eq!(note["artboardId"], "f");
        assert_eq!((&note["controls"][0]["kind"], &note["controls"][0]["value"]), (&"spacing".into(), &1.into()));
        assert_eq!(note["controls"][4]["targets"][0]["role"], "headings");
        assert!((note["controls"][7]["anchor"]["r"].as_f64().expect("a number") - 0.184).abs() < 0.001);
        assert_eq!(of(&d, f).slider(Tweak::Accent).map(|s| s.value), Some(-20.0));
        // What strangers write is read as far as it can be.
        assert_eq!(read("[]"), None);
        let odd = r#"{"artboardId":"f","controls":[{"kind":"spacing","value":1e99,"targets":[{"base":{}},{"variableId":"x","base":[]}]},{"kind":"?"}],"presets":3}"#;
        assert_eq!(read(odd).expect("tweaks").sliders[0].value, 1.0);
    }
}
