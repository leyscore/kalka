// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Strokes: the lines around a layer.
use crate::paint::{self, is_drawing, set_ink, shapes};
use crate::props::{self, num, num_of, restyle, text_of};
use crate::swell;
use crate::value::{px, show, to_px, words};
use crate::{Fill, Kind, Rgba, Rules, Said};
use kalka_doc::{Doc, Id, Name, name};
use serde_json::Value;

macro_rules! named {
    ($(#[$doc:meta])* $t:ident { $($id:ident $json:literal $shown:literal),* $(,)? }) => {
        $(#[$doc])*
        #[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
        pub enum $t { #[default] $($id),* }
        impl $t {
            pub const ALL: &[$t] = &[$($t::$id),*];
            pub fn json(self) -> &'static str { match self { $($t::$id => $json),* } }
            pub fn name(self) -> &'static str { match self { $($t::$id => $shown),* } }
            pub fn of(json: &str) -> $t { match json { $($json => $t::$id,)* _ => $t::default() } }
        }
    };
}
named! { /// On which side of the edge a line is.
    Align { Inside "INSIDE" "Inside", Center "CENTER" "Center", Outside "OUTSIDE" "Outside" } }
named! { /// How a line ends.
    Cap { None "NONE" "None", Round "ROUND" "Round", Square "SQUARE" "Square", Arrow "ARROW_LINES" "Line arrow", Triangle "ARROW_EQUILATERAL" "Triangle arrow" } }
named! { /// How a line turns.
    Join { Miter "MITER" "Miter", Bevel "BEVEL" "Bevel", Round "ROUND" "Round" } }

#[derive(Clone, PartialEq, Debug)]
pub struct Stroke {
    pub paint: Fill,
    pub weight: f32,
    pub align: Align,
    /// A dash, a gap, and so on; none for a plain line.
    pub dash: Vec<f32>,
    pub cap: Cap,
    pub join: Join,
}
impl Default for Stroke {
    fn default() -> Stroke {
        Stroke { paint: Fill::solid(Rgba::BLACK), weight: 1.0, align: Align::Inside, dash: vec![], cap: Cap::None, join: Join::Miter }
    }
}

const SIDES: [&str; 4] = ["top", "right", "bottom", "left"];
const WIDTHS: [&str; 4] = ["border-top-width", "border-right-width", "border-bottom-width", "border-left-width"];

impl Stroke {
    /// A line as `border` and `outline` write it: its width, its style and its colour.
    fn of_css(v: &str, now: Rgba) -> Option<Stroke> {
        let mut s = Stroke { paint: Fill::solid(now), weight: 3.0, ..Stroke::default() };
        let mut style = "none";
        for w in words(v) {
            match w {
                "solid" | "double" | "groove" | "ridge" | "inset" | "outset" | "dashed" | "dotted" => style = w,
                "thin" => s.weight = 1.0,
                "thick" => s.weight = 5.0,
                _ => {
                    if let Some(n) = px(w) {
                        s.weight = n
                    } else if let Some(c) = Rgba::parse(w) {
                        s.paint = Fill::solid(c)
                    }
                }
            }
        }
        match style {
            "none" => return None,
            "dashed" => s.dash = s.dashes(),
            "dotted" => s.dash = vec![s.weight, s.weight],
            _ => {}
        }
        (s.weight > 0.0).then_some(s)
    }
    /// The dashes a browser gives a dashed line of this width.
    pub fn dashes(&self) -> Vec<f32> {
        vec![self.weight * 3.0, self.weight * 2.0]
    }
    /// As CSS has it: as long as the line is thick, and as far apart.
    pub fn is_dotted(&self) -> bool {
        matches!(self.dash[..], [a, b] if a == b && a == self.weight)
    }
    fn has_plain_dash(&self) -> bool {
        self.dash.is_empty() || self.dash == self.dashes()
    }
    fn is_seen(&self) -> bool {
        self.paint.shown && self.weight > 0.0 && (self.paint.kind == Kind::Solid || !self.paint.stops.is_empty())
    }
    fn is_beyond_css(&self) -> bool {
        self.paint.is_beyond_css() || self.paint.kind != Kind::Solid || self.weight <= 0.0 || !self.has_plain_dash() || self.cap != Cap::None || self.join != Join::Miter
    }
    fn color_css(&self) -> String {
        match &self.paint.follows {
            Some(v) if self.paint.kind == Kind::Solid => format!("var({v})"),
            _ => self.paint.main_color().with_alpha(self.paint.main_color().a * self.paint.opacity).css(),
        }
    }
    pub fn of_json(v: &Value) -> Option<Stroke> {
        let m = v.as_object()?;
        Some(Stroke {
            paint: Fill::of_json(v)?,
            weight: num_of(m.get("weight"), 1.0).max(0.0),
            align: Align::of(text_of(m, "align")),
            cap: Cap::of(text_of(m, "cap")),
            join: Join::of(text_of(m, "join")),
            dash: m.get("dashPattern").and_then(Value::as_array).into_iter().flatten().take(32).map(|d| num_of(Some(d), 1.0).max(0.0)).collect(),
        })
    }
    pub fn to_json(&self) -> Value {
        let mut m = self.paint.to_json();
        for (k, v) in [("weight", num(self.weight)), ("align", self.align.json().into()), ("cap", self.cap.json().into()), ("join", self.join.json().into())] {
            m.insert(k.into(), v);
        }
        if self.dash.is_empty() { m.remove("dashPattern") } else { m.insert("dashPattern".into(), dash_json(&self.dash)) };
        Value::Object(m)
    }
}
fn dash_json(d: &[f32]) -> Value {
    d.iter().map(|n| num(*n)).collect()
}

/// The strokes of a layer, the lowest first, and where their width goes.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Strokes {
    pub list: Vec<Stroke>,
    /// They take room as a `border` does.
    pub in_layout: bool,
    /// The width of each side, top, right, bottom, left, when they were set one by one.
    pub sides: Option<[f32; 4]>,
}

const LETTERS: [&str; 3] = ["-webkit-text-stroke", "-webkit-text-stroke-width", "-webkit-text-stroke-color"];

/// The line goes around the letters rather than around the box: a text, unless its box has one already.
pub fn is_around_letters(s: Said, id: Id) -> bool {
    let boxed = || ["border", "outline", "border-style", "border-top", "border-right", "border-bottom", "border-left"].iter().any(|n| !matches!(&*s.get(id, n), "" | "none" | "0" | "0px" | "inherit"));
    s.doc.is_text_layer(id) && s.doc.text_path(id).is_none() && (s.last(id, &LETTERS).is_some() || !boxed())
}

/// The line is that of what a drawing holds: its shapes, or words along a path.
fn is_drawn(d: &Doc, id: Id) -> bool {
    is_drawing(d, id) || d.text_path(id).is_some()
}

/// On which side of its edge the line of a drawing is, when that is not the middle: `INSIDE` or `OUTSIDE`. SVG has no word
/// for it. What such a line covers is drawn beside the shape, as that of a brush is.
pub const SIDE: &str = "strokeAlign";
/// The shape of a drawing whose line can be on one side of its edge: a single one, closed all around, whose line has one
/// width.
pub fn sided_shape(d: &Doc, id: Id) -> Option<Id> {
    if d.node(id).tag_name() != name::SVG || d.is_text_layer(id) || d.is_joined(id) || [swell::WIDTHS, swell::BRUSH].iter().any(|k| props::member(d, id, k).is_some()) {
        return None;
    }
    let [one] = shapes(d, id)[..] else { return None };
    let closed = match d.node(one).tag() {
        "path" => {
            let p = kalka_vector::Path::read(d.attr(one, Name::of("d")));
            !p.is_empty() && p.loops.iter().all(|l| l.closed)
        }
        "line" | "polyline" => false,
        _ => true,
    };
    (closed && d.parent(one) == Some(id)).then_some(one)
}
/// The side a drawing's line is on. In the middle when its shape has no inside.
pub fn side_of(d: &Doc, id: Id) -> Align {
    let said = match props::member(d, id, SIDE) {
        Some(v) if v == "INSIDE" => Align::Inside,
        Some(v) if v == "OUTSIDE" => Align::Outside,
        _ => return Align::Center,
    };
    if sided_shape(d, id).is_some() { said } else { Align::Center }
}
/// The first line a layer is given: over the edge of a drawing, within that of a box.
pub fn first_line(d: &Doc, id: Id) -> Stroke {
    Stroke { align: if is_drawn(d, id) { Align::Center } else { Align::Inside }, ..Stroke::default() }
}

/// The line of one shape of the drawing `id`, as its own attributes say it.
pub fn drawn(s: Said, id: Id, shape: Id) -> Option<Stroke> {
    let said = |n: &str| paint::ink(s, shape, n);
    let first = |n: &str| px(said(n).split(',').next().unwrap_or(""));
    Some(Stroke {
        paint: paint::ink_fill(s, id, shape, "stroke", &said("stroke"))?,
        weight: first("stroke-width").unwrap_or(1.0),
        align: Align::Center,
        dash: said("stroke-dasharray").split([',', ' ']).filter_map(px).take(32).collect(),
        cap: Cap::of(&match &*said("stroke-linecap") {
            "" | "butt" => "NONE".into(),
            c => c.to_ascii_uppercase(),
        }),
        join: Join::of(&said("stroke-linejoin").to_ascii_uppercase()),
    })
}

pub fn strokes(s: Said, id: Id) -> Strokes {
    let d = s.doc;
    let mut out = Strokes::default();
    let drawing = is_drawn(d, id);
    let letters = is_around_letters(s, id);
    if !drawing && !letters {
        if SIDES.iter().zip(WIDTHS).any(|(side, w)| s.last(id, &[w]).is_some() || s.last(id, &[&format!("border-{side}")]).is_some()) {
            let line = s.get(id, "border");
            let whole = Stroke::of_css(&line, Rgba::BLACK).map_or(0.0, |s| s.weight);
            out.sides = Some(std::array::from_fn(|i| match s.last(id, &["border", "border-width", &format!("border-{}", SIDES[i]), WIDTHS[i]]) {
                Some((n, v)) if n == WIDTHS[i] || n == "border-width" => px(words(&s.solve(id, v)).next().unwrap_or("")).unwrap_or(0.0),
                Some(("border", _)) | None => whole,
                Some((_, v)) => Stroke::of_css(&s.solve(id, v), Rgba::BLACK).map_or(0.0, |s| s.weight),
            }))
        }
        let outline = !matches!(s.raw(id, "outline"), "" | "none");
        out.in_layout = match props::member(d, id, "strokesIncludedInLayout") {
            Some(v) => v == true,
            None => !outline && (out.sides.is_some() || !matches!(s.raw(id, "border"), "" | "none")),
        }
    }
    if let Some(Value::Array(a)) = props::member(d, id, "strokes") {
        out.list = a.iter().filter_map(Stroke::of_json).collect();
        if drawing {
            let side = side_of(d, id);
            out.list.iter_mut().for_each(|l| l.align = side)
        }
        return out;
    }
    if drawing {
        let all = shapes(d, id);
        out.list.extend(all.first().and_then(|i| drawn(s, id, *i)));
        if is_line(d, id)
            && all.len() == 3
            && let Some(l) = out.list.first_mut()
        {
            l.cap = Cap::Arrow
        }
        let side = side_of(d, id);
        out.list.iter_mut().for_each(|l| l.align = side);
        return out;
    }
    let now = || Rgba::parse(&s.inherited(id, "color")).unwrap_or(Rgba::BLACK);
    if letters {
        let whole = s.get(id, LETTERS[0]);
        let last = |n: &str| s.last(id, &[LETTERS[0], n]).filter(|l| l.0 == n).map(|l| s.solve(id, l.1).into_owned());
        let weight = last(LETTERS[1]).as_deref().or_else(|| words(&whole).find(|w| Rgba::parse(w).is_none())).and_then(px).unwrap_or(0.0);
        let mut paint = Fill::solid(last(LETTERS[2]).as_deref().and_then(Rgba::parse).or_else(|| words(&whole).find_map(Rgba::parse)).unwrap_or_else(now));
        paint.follows = [LETTERS[2], LETTERS[0]].iter().find_map(|n| words(s.raw(id, n)).filter_map(crate::value::variable).find(|v| Rgba::parse(&d.variable(id, v)).is_some())).map(Into::into);
        if weight > 0.0 {
            out.list.push(Stroke { paint, weight, align: Align::Center, ..Stroke::default() })
        }
        return out;
    }
    let follows = |names: &[&str]| names.iter().find_map(|n| words(s.raw(id, n)).filter_map(crate::value::variable).find(|v| Rgba::parse(&s.doc.variable(id, v)).is_some())).map(String::from);
    if let Some(mut line) = Stroke::of_css(&s.get(id, "outline"), now()) {
        let off = px(&s.get(id, "outline-offset")).unwrap_or(0.0);
        line.align = if off <= 0.01 - line.weight {
            Align::Inside
        } else if off < 0.0 {
            Align::Center
        } else {
            Align::Outside
        };
        line.paint.follows = follows(&["outline"]);
        out.list.push(line);
        return out;
    }
    let widest = out.sides.map(|w| w.into_iter().fold(0.0, f32::max));
    let line = |i: usize| -> Option<Stroke> {
        let mut l = Stroke::of_css(&s.get(id, "border"), now());
        if let Some(own) = Stroke::of_css(&s.get(id, &format!("border-{}", SIDES[i])), now()) {
            l = Some(own)
        }
        // Said part by part: over what the shorthand says, if there is one.
        let style = s.last(id, &["border-style", &format!("border-{}-style", SIDES[i])]).map(|v| s.solve(id, v.1));
        let color = s.last(id, &["border-color", &format!("border-{}-color", SIDES[i])]).and_then(|v| Rgba::parse(&s.solve(id, v.1)));
        let width = widest.or_else(|| px(words(&s.get(id, "border-width")).next()?));
        if let Some(st) = style {
            let c = color.unwrap_or_else(|| l.as_ref().map_or_else(now, |l| l.paint.ink()));
            let w = width.or(l.as_ref().map(|l| l.weight)).unwrap_or(3.0);
            return Stroke::of_css(&format!("{}px {} {}", w, words(&st).next().unwrap_or("none"), c.css()), c);
        }
        let mut l = l?;
        l.weight = width.unwrap_or(l.weight);
        if let Some(c) = color {
            l.paint = Fill::solid(c)
        }
        Some(l)
    };
    let sides = if out.sides.is_some() { 0..4 } else { 0..1 };
    if let Some(mut l) = sides.filter(|i| out.sides.is_none_or(|w| w[*i] > 0.0)).find_map(line) {
        l.paint.follows = follows(&["border", "border-color"]);
        out.list.push(l)
    }
    out
}

/// A line of the tools, whose ends are known.
fn is_line(d: &Doc, id: Id) -> bool {
    d.attr(id, name::KALKA_TYPE) == "line" && d.children(id).any(|i| d.node(i).tag_name() == name::LINE)
}
/// Gives a line the head its cap asks for: two sides, a full triangle, or none. Where they go is worked out with the
/// size of the line, each time it changes.
fn give_head(d: &mut Doc, id: Id, cap: Cap) {
    let of = |d: &Doc, tag| d.children(id).filter(|i| d.node(*i).tag_name() == tag).collect::<Vec<_>>();
    let (lines, full) = (of(d, name::LINE), of(d, name::POLYGON));
    // One from elsewhere has other ends.
    if !matches!(lines.len(), 1 | 3) {
        return;
    }
    if cap != Cap::Arrow {
        for side in &lines[1..] {
            d.remove(*side)
        }
        if lines.len() == 3 {
            props::set(d, id, [("vectorNetwork", None)])
        }
    } else if lines.len() == 1 {
        for _ in 0..2 {
            let side = d.create("line");
            d.remove_attr(side, name::KALKA_ID);
            d.set_attr(side, Name::of("fill"), "none");
            d.insert(side, id, kalka_doc::NONE)
        }
    }
    if cap != Cap::Triangle {
        for head in full {
            d.remove(head)
        }
    } else if full.is_empty() {
        let head = d.create("polygon");
        d.remove_attr(head, name::KALKA_ID);
        d.insert(head, id, kalka_doc::NONE)
    }
}

/// Writes the strokes of a layer. Inside a step that is open.
pub fn set_strokes(d: &mut Doc, rules: &Rules, id: Id, to: &Strokes) {
    let top = to.list.iter().rev().find(|s| s.is_seen());
    if is_drawn(d, id) {
        if let Some(l) = top.filter(|_| is_line(d, id)) {
            give_head(d, id, l.cap)
        }
        let one = crate::ink::fold(to.list.iter().map(|s| &s.paint));
        crate::ink::write(d, rules, id, "stroke", one.as_ref(), one.as_ref().map_or("", |f| &f.image));
        let mut say = vec![];
        let l = top.cloned().unwrap_or_default();
        say.push(("stroke-width", if top.is_some() { show(l.weight, 3) } else { String::new() }));
        say.push(("stroke-dasharray", l.dash.iter().map(|n| show(*n, 3)).collect::<Vec<_>>().join(" ")));
        say.push(("stroke-linecap", if matches!(l.cap, Cap::Round | Cap::Square) { l.cap.json().to_ascii_lowercase() } else { String::new() }));
        say.push(("stroke-linejoin", if l.join == Join::Miter { String::new() } else { l.join.json().to_ascii_lowercase() }));
        for shape in shapes(d, id) {
            for (n, v) in &say {
                set_ink(d, shape, n, v)
            }
        }
        if is_line(d, id) {
            let all = shapes(d, id);
            // The two sides of a head are short: dashes would eat them.
            for side in all.iter().skip(1) {
                set_ink(d, *side, "stroke-dasharray", "")
            }
            let head = d.children(id).find(|i| d.node(*i).tag_name() == name::POLYGON);
            if let (Some(line), Some(head)) = (all.first(), head) {
                for (from, to) in [("stroke", "fill"), ("stroke-opacity", "fill-opacity")] {
                    let ink = d.attr(*line, Name::of(from)).to_string();
                    set_ink(d, head, to, &ink)
                }
            }
        }
        // Its own attributes say all of one plain line.
        let more = to.list.len() > 1 || to.list.iter().any(|s| s.paint.is_beyond_css() || s.paint.kind != Kind::Solid || matches!(s.cap, Cap::Arrow | Cap::Triangle));
        let side = l.align;
        let sided = top.is_some() && side != Align::Center && sided_shape(d, id).is_some();
        return props::set(
            d,
            id,
            [
                ("strokes", more.then(|| to.list.iter().map(|s| Stroke { align: if sided { side } else { Align::Center }, ..s.clone() }.to_json()).collect())),
                (SIDE, sided.then(|| side.json().into())),
            ],
        );
    }
    if is_around_letters(Said { doc: d, rules }, id) {
        let line = top.map_or(String::new(), |s| format!("{} {}", to_px(s.weight), s.color_css()));
        restyle(d, id, &[(LETTERS[0], line), (LETTERS[1], String::new()), (LETTERS[2], String::new())]);
        if top.is_none() && !matches!(&*(Said { doc: d, rules }).inherited(id, LETTERS[0]), "" | "0" | "0px") {
            // A class still gives one, or what is around.
            d.set_style(id, LETTERS[0], "0px")
        }
        let more = to.list.len() > 1 || to.list.iter().any(|s| s.is_beyond_css());
        let kept = more.then(|| to.list.iter().map(|s| Stroke { align: Align::Center, ..s.clone() }.to_json()).collect());
        return props::set(d, id, [("strokes", kept), ("dashPattern", None), ("strokesIncludedInLayout", None)]);
    }
    let mut css: Vec<(&str, String)> = ["border", "border-style", "border-color", "border-width", "outline", "outline-offset"].map(|n| (n, String::new())).into();
    const PARTS: [&str; 16] = [
        "border-top", "border-right", "border-bottom", "border-left", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "border-top-color", "border-right-color", "border-bottom-color",
        "border-left-color", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
    ];
    css.extend(PARTS.map(|n| (n, String::new())));
    let mut put = |n: &str, v: String| {
        if let Some(c) = css.iter_mut().find(|c| c.0 == n) {
            c.1 = v
        }
    };
    if let Some(s) = top {
        let style = match &s.dash[..] {
            [] => "solid",
            _ if s.is_dotted() => "dotted",
            _ => "dashed",
        };
        let line = format!("{} {style} {}", to_px(s.weight), s.color_css());
        if let Some(four) = to.sides {
            put("border-style", style.into());
            put("border-color", s.color_css());
            for (n, w) in WIDTHS.iter().zip(four) {
                put(n, to_px(w))
            }
        } else if to.in_layout {
            put("border", line)
        } else {
            put("outline", line);
            match s.align {
                Align::Inside => put("outline-offset", to_px(-s.weight)),
                Align::Center => put("outline-offset", to_px(-s.weight / 2.0)),
                Align::Outside => {}
            }
        }
    }
    restyle(d, id, &css);
    if to.list.is_empty() {
        // A class may still give one.
        for n in ["border", "outline"] {
            if (Said { doc: d, rules }).last(id, &[n, &format!("{n}-style")]).is_some_and(|v| v.1 != "none") {
                d.set_style(id, n, "none")
            }
        }
    }
    let more = to.list.len() > 1 || to.list.iter().any(|s| s.is_beyond_css() || to.in_layout && s.align != Align::Inside);
    props::set(
        d,
        id,
        [
            ("strokes", more.then(|| to.list.iter().map(Stroke::to_json).collect())),
            ("dashPattern", to.list.first().filter(|s| more && !s.dash.is_empty()).map(|s| dash_json(&s.dash))),
            ("strokesIncludedInLayout", more.then(|| to.in_layout.into())),
        ],
    )
}

/// How long a corner may point before it is cut; 4 as in CSS when nothing says it.
pub fn miter(s: Said, id: Id) -> f32 {
    if let Some(n) = props::member(s.doc, id, "strokeMiterLimit") {
        return props::num_of(Some(&n), 4.0);
    }
    shapes(s.doc, id).first().and_then(|i| paint::ink(s, *i, "stroke-miterlimit").parse().ok()).unwrap_or(4.0)
}
pub fn set_miter(d: &mut Doc, id: Id, to: f32) {
    let plain = to == 4.0;
    if is_drawn(d, id) {
        for i in shapes(d, id) {
            set_ink(d, i, "stroke-miterlimit", &if plain { String::new() } else { show(to, 2) })
        }
    }
    props::set(d, id, [("strokeMiterLimit", (!plain).then(|| props::num(to)))])
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_doc::name;

    fn layer(style: &str) -> (Doc, Id) {
        let mut d = Doc::new();
        d.read_sheet("s.css", ":root{--line:#00ff00} .b{border:2px solid red}");
        let (page, _) = d.read_page(&format!("<body><div style=\"{style}\"></div></body>"));
        let id = d.layers(page).next().unwrap();
        (d, id)
    }
    fn read(d: &Doc, id: Id) -> Strokes {
        strokes(Said { doc: d, rules: &Rules::read(d.sheets()) }, id)
    }
    fn write(d: &mut Doc, id: Id, s: &Strokes) {
        let r = Rules::read(d.sheets());
        set_strokes(d, &r, id, s)
    }

    #[test]
    fn a_line_is_an_outline_on_its_side_of_the_edge() {
        let (mut d, id) = layer("");
        let mut s = Strokes { list: vec![Stroke { weight: 4.0, ..Stroke::default() }], ..Strokes::default() };
        for (a, off) in [(Align::Inside, "-4px"), (Align::Center, "-2px"), (Align::Outside, "")] {
            s.list[0].align = a;
            write(&mut d, id, &s);
            assert_eq!((d.style(id, "outline"), d.style(id, "outline-offset")), ("4px solid #000000", off));
            assert_eq!(read(&d, id), s);
        }
        write(&mut d, id, &Strokes::default());
        assert_eq!(d.attr(id, name::STYLE), "");
    }
    #[test]
    fn a_text_has_its_line_around_its_letters() {
        let mut d = Doc::new();
        d.read_sheet("s.css", ":root{--line:#00ff00} .big{-webkit-text-stroke:2px var(--line)}");
        let (page, _) = d.read_page("<body><p>a</p><p style='border:1px solid red'>b</p><p class='big'>c</p></body>");
        let ids: Vec<Id> = d.layers(page).collect();
        assert!(read(&d, ids[0]).list.is_empty());
        let one = Strokes { list: vec![Stroke { weight: 3.0, align: Align::Center, ..Stroke::default() }], ..Strokes::default() };
        write(&mut d, ids[0], &one);
        assert_eq!(d.attr(ids[0], name::STYLE), "-webkit-text-stroke: 3px #000000");
        assert_eq!(read(&d, ids[0]), one);
        write(&mut d, ids[0], &Strokes::default());
        assert_eq!(d.attr(ids[0], name::STYLE), "");
        // A box with words in it keeps its own line.
        assert!(read(&d, ids[1]).in_layout);
        let c = read(&d, ids[2]);
        assert_eq!((c.list[0].weight, c.list[0].paint.follows.as_deref()), (2.0, Some("--line")));
        write(&mut d, ids[2], &Strokes::default());
        assert!(read(&d, ids[2]).list.is_empty());
    }
    #[test]
    fn each_side_has_its_width() {
        let (mut d, id) = layer("border: 1px solid var(--line); border-bottom-width: 3px");
        let s = read(&d, id);
        assert_eq!((s.sides, s.in_layout, s.list[0].paint.follows.as_deref()), (Some([1.0, 1.0, 3.0, 1.0]), true, Some("--line")));
        assert_eq!(s.list[0].paint.color.css(), "#00ff00");
        write(&mut d, id, &s);
        assert_eq!(d.style(id, "border-bottom-width"), "3px");
        assert_eq!((read(&d, id).sides, read(&d, id).list.len()), (s.sides, 1));
        let (d, id) = layer("border-top: 2px dashed blue");
        let s = read(&d, id);
        assert_eq!((s.sides, s.list[0].dash.len(), s.list[0].paint.color.css()), (Some([2.0, 0.0, 0.0, 0.0]), 2, "#0000ff".into()));
    }
    #[test]
    fn more_than_css_goes_in_the_props() {
        let (mut d, id) = layer("");
        let mut s = Strokes { list: vec![Stroke::default(), Stroke { cap: Cap::Round, dash: vec![1.0, 9.0], ..Stroke::default() }], ..Strokes::default() };
        s.list[0].paint.shown = false;
        write(&mut d, id, &s);
        let again = read(&d, id);
        assert_eq!((again.list.len(), again.list[1].cap, again.list[1].dash.clone(), again.list[0].paint.shown), (2, Cap::Round, vec![1.0, 9.0], false));
        assert!(d.style(id, "outline").contains("dashed"));
    }
    #[test]
    fn a_class_gives_a_line_that_can_be_taken_away() {
        let mut d = Doc::new();
        d.read_sheet("s.css", ".b{border:2px solid red}");
        let (page, _) = d.read_page("<body><div class='b'></div><svg><path stroke='#ff0000' stroke-width='3' stroke-linecap='round'/></svg></body>");
        let ids: Vec<Id> = d.layers(page).collect();
        assert_eq!(read(&d, ids[0]).list[0].weight, 2.0);
        write(&mut d, ids[0], &Strokes::default());
        assert!(read(&d, ids[0]).list.is_empty());
        let mut s = read(&d, ids[1]);
        assert_eq!((s.list[0].weight, s.list[0].cap), (3.0, Cap::Round));
        s.list[0].weight = 5.0;
        write(&mut d, ids[1], &s);
        assert_eq!(read(&d, ids[1]).list[0].weight, 5.0);
        assert!(!d.has_attr(ids[1], name::KALKA_PROPS));
    }
}
