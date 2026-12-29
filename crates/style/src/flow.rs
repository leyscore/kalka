// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layout: how a frame places its layers, how each takes its size there, and how one that stands
//! freely follows its frame.
//!
//! Turning a layout on reads how the layers already stand, so that the frame keeps its look.
use crate::props::restyle;
use crate::value::{call, list, number, px, show, to_px, words};
use crate::Said;
use kalka_doc::{Doc, Id, NONE, name};

/// Where a layer is on the canvas, before it is turned.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Place {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}
impl Place {
    /// Its start, its length and its middle, across or down.
    fn at(&self, across: bool) -> f32 {
        if across { self.x } else { self.y }
    }
    fn long(&self, across: bool) -> f32 {
        if across { self.w } else { self.h }
    }
    fn mid(&self, across: bool) -> f32 {
        self.at(across) + self.long(across) / 2.0
    }
    fn end(&self, across: bool) -> f32 {
        self.at(across) + self.long(across)
    }
}
/// Tells where layers are. The canvas knows it from the engine.
pub type Where<'a> = &'a dyn Fn(&Doc, Id) -> Option<Place>;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Flow {
    #[default]
    Free,
    Column,
    Row,
    Grid,
}

/// How a layer gets its width or its height: a length of its own, its content, or its parent's room.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sizing {
    Fixed,
    Hug,
    Fill,
}

/// What follows a frame's edges when its size changes.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Pin {
    Start,
    End,
    Both,
    Middle,
    Scale,
}
impl Pin {
    pub const ALL: [Pin; 5] = [Pin::Start, Pin::End, Pin::Both, Pin::Middle, Pin::Scale];
    pub fn name(self, across: bool) -> &'static str {
        match self {
            Pin::Start => ["Top", "Left"][across as usize],
            Pin::End => ["Bottom", "Right"][across as usize],
            Pin::Both => ["Top and bottom", "Left and right"][across as usize],
            Pin::Middle => "Center",
            Pin::Scale => "Scale",
        }
    }
}

pub type Css = Vec<(&'static str, String)>;

fn side(across: bool) -> &'static str {
    if across { "width" } else { "height" }
}

// ---- reading

pub fn flow(s: Said, id: Id) -> Flow {
    let display = s.get(id, "display");
    if display.ends_with("grid") {
        Flow::Grid
    } else if !display.ends_with("flex") {
        Flow::Free
    } else if s.last(id, &["flex-direction", "flex-flow"]).is_some_and(|v| v.1.contains("column")) {
        Flow::Column
    } else {
        Flow::Row
    }
}
pub fn wraps(s: Said, id: Id) -> bool {
    s.last(id, &["flex-wrap", "flex-flow"]).is_some_and(|v| words(v.1).any(|w| w == "wrap"))
}
/// Whether a layer stands where it says, whatever its parent does.
pub fn floats(s: Said, id: Id) -> bool {
    s.doc.is_artboard(id) || matches!(&*s.get(id, "position"), "absolute" | "fixed")
}
/// Whether a layer can hold others.
pub fn is_frame(d: &Doc, id: Id) -> bool {
    d.is_layer(id) && !d.is_text_layer(id) && !kalka_doc::is_void(d.node(id).tag()) && !d.up(id).any(|i| d.node(i).tag_name() == name::SVG)
}
/// The layout a layer is placed by; free when it stands by itself.
pub fn around(s: Said, id: Id) -> Flow {
    match s.doc.parent(id) {
        Some(p) if !floats(s, id) => flow(s, p),
        _ => Flow::Free,
    }
}
fn is_main(around: Flow, across: bool) -> bool {
    matches!((around, across), (Flow::Row, true) | (Flow::Column, false))
}

pub fn sizing(s: Said, id: Id, across: bool) -> Sizing {
    let around = around(s, id);
    let said = s.get(id, side(across));
    let none = matches!(&*said, "" | "auto");
    if said == "100%" {
        return Sizing::Fill;
    }
    if is_main(around, across) {
        if s.last(id, &["flex", "flex-grow"]).is_some_and(|v| v.1 == "auto" || number(v.1).is_some_and(|n| n.0 > 0.0)) {
            return Sizing::Fill;
        }
    } else if none && around != Flow::Free {
        // A grid has its own words for what is across.
        let (own, all) = if around == Flow::Grid && across { ("justify-self", "justify-items") } else { ("align-self", "align-items") };
        let own = s.get(id, own);
        let how = if matches!(&*own, "" | "auto") { s.doc.parent(id).map(|p| s.get(p, all)).unwrap_or_default() } else { own };
        if matches!(&*how, "" | "stretch" | "normal") {
            return Sizing::Fill;
        }
    }
    match &*said {
        // A block takes its parent's width.
        _ if none && across && around == Flow::Free && !floats(s, id) && !s.doc.is_text_layer(id) && !s.get(id, "display").starts_with("inline") => Sizing::Fill,
        "" | "auto" | "fit-content" | "max-content" | "min-content" => Sizing::Hug,
        _ => Sizing::Fixed,
    }
}

pub fn pin(s: Said, id: Id, across: bool) -> Pin {
    let (near, far) = if across { ("left", "right") } else { ("top", "bottom") };
    let (a, b) = (s.get(id, near), s.get(id, far));
    if a.starts_with("calc(50%") {
        Pin::Middle
    } else if a.ends_with('%') {
        Pin::Scale
    } else if !a.is_empty() && !b.is_empty() && s.get(id, side(across)).is_empty() {
        Pin::Both
    } else if a.is_empty() && !b.is_empty() {
        Pin::End
    } else {
        Pin::Start
    }
}

pub const PADDING: [&str; 4] = ["padding-top", "padding-right", "padding-bottom", "padding-left"];
/// Top, right, bottom, left.
pub fn padding(s: Said, id: Id) -> [f32; 4] {
    s.four(id, "padding", &PADDING, Some(&["padding-block", "padding-inline"]))
}
/// The variables the paddings are.
pub fn padding_follows<'a>(s: Said<'a>, id: Id) -> [Option<&'a str>; 4] {
    s.four_follow(id, "padding", &PADDING, Some(&["padding-block", "padding-inline"]))
}
/// How wide a layer's border is: top, right, bottom, left. What stands freely in it counts from within.
pub fn borders(s: Said, id: Id) -> [f32; 4] {
    ["top", "right", "bottom", "left"].map(|side| {
        let Some((_, v)) = s.last(id, &["border", "border-width", &format!("border-{side}"), &format!("border-{side}-width")]) else { return 0.0 };
        let v = s.solve(id, v);
        let all: Vec<f32> = words(&v).filter_map(px).collect();
        // `border-width` can say each side.
        let of = |i: usize| all.get(i).copied();
        let n = match side {
            "top" => of(0),
            "right" => of(1).or(of(0)),
            "bottom" => of(2).or(of(0)),
            _ => of(3).or(of(1)).or(of(0)),
        };
        if words(&v).any(|w| w == "none") { 0.0 } else { n.unwrap_or(0.0) }
    })
}
/// The part of a frame that places what is in it.
pub fn room(s: Said, id: Id, r: Place) -> Place {
    let [t, e, b, l] = borders(s, id);
    Place { x: r.x + l, y: r.y + t, w: (r.w - l - e).max(0.0), h: (r.h - t - b).max(0.0) }
}
pub const CORNERS: [&str; 4] = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
/// Top left, top right, bottom right, bottom left.
pub fn corners(s: Said, id: Id) -> [f32; 4] {
    s.four(id, "border-radius", &CORNERS, None)
}
/// The variables the corners are.
pub fn corners_follow<'a>(s: Said<'a>, id: Id) -> [Option<&'a str>; 4] {
    s.four_follow(id, "border-radius", &CORNERS, None)
}
/// The variables the gaps are.
pub fn gaps_follow<'a>(s: Said<'a>, id: Id) -> [Option<&'a str>; 2] {
    ["column-gap", "row-gap"].map(|n| {
        let (said, v) = s.last(id, &["gap", "grid-gap", n])?;
        let mut w = words(v);
        crate::value::variable(if said == n || n == "row-gap" { w.next() } else { w.last() }?)
    })
}
/// The room between columns, then between rows.
pub fn gaps(s: Said, id: Id) -> [f32; 2] {
    ["column-gap", "row-gap"].map(|n| {
        let Some((said, v)) = s.last(id, &["gap", "grid-gap", n]) else { return 0.0 };
        let v = s.solve(id, v);
        let w: Vec<f32> = words(&v).filter_map(px).collect();
        if said == n || n == "row-gap" { w.first() } else { w.last() }.copied().unwrap_or(0.0)
    })
}
/// Where a frame gathers its layers, 0 to 2 across and down; `None` where it stretches or spreads them.
pub fn gathered(s: Said, id: Id) -> [Option<u8>; 2] {
    let place = |v: &str, other: Option<u8>| match v {
        "" | "normal" => other,
        "flex-start" | "start" | "left" => Some(0),
        "center" => Some(1),
        "flex-end" | "end" | "right" => Some(2),
        _ => None,
    };
    let along = place(&s.get(id, "justify-content"), Some(0));
    let over = place(&s.get(id, "align-items"), None);
    if flow(s, id) == Flow::Column { [over, along] } else { [along, over] }
}
pub fn is_spread(s: Said, id: Id) -> bool {
    s.get(id, "justify-content") == "space-between"
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Unit {
    /// A share of the room.
    #[default]
    Share,
    Pixels,
    Auto,
}
/// A column or a row of a grid.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Track {
    pub size: f32,
    pub unit: Unit,
}
impl Default for Track {
    fn default() -> Track {
        Track { size: 1.0, unit: Unit::Share }
    }
}
impl Track {
    fn of(v: &str) -> Track {
        if let Some(("minmax", inside)) = call(v) {
            return list(inside).last().map_or(Track::default(), Track::of);
        }
        match number(v) {
            Some((size, "fr")) => Track { size, unit: Unit::Share },
            Some((size, "px")) => Track { size, unit: Unit::Pixels },
            _ => Track { size: 1.0, unit: Unit::Auto },
        }
    }
    fn css(&self) -> String {
        match self.unit {
            Unit::Share => format!("{}fr", show(self.size, 2)),
            Unit::Pixels => to_px(self.size),
            Unit::Auto => "auto".into(),
        }
    }
}
/// A document from someone else can ask for millions.
const MOST_TRACKS: usize = 100;
fn tracks_name(rows: bool) -> &'static str {
    if rows { "grid-template-rows" } else { "grid-template-columns" }
}
pub fn tracks(s: Said, id: Id, rows: bool) -> Vec<Track> {
    let v = s.get(id, tracks_name(rows));
    let mut out = vec![];
    for w in words(&v) {
        match call(w) {
            Some(("repeat", inside)) => {
                let mut p = list(inside);
                let times = p.next().and_then(|n| n.parse().ok()).unwrap_or(1usize).min(MOST_TRACKS);
                let one: Vec<Track> = p.next().map(|p| words(p).map(Track::of).collect()).unwrap_or_default();
                for _ in 0..times {
                    out.extend(&one)
                }
            }
            _ if w == "none" || w.starts_with('[') => {}
            _ => out.push(Track::of(w)),
        }
    }
    out.truncate(MOST_TRACKS);
    out
}

const AREA: [[&str; 3]; 2] = [["grid-column", "grid-column-start", "grid-column-end"], ["grid-row", "grid-row-start", "grid-row-end"]];
/// How many columns, then how many rows, a layer of a grid covers.
pub fn spans(s: Said, id: Id) -> [f32; 2] {
    [0, 1].map(|i| {
        let Some((name, v)) = s.last(id, &AREA[i]) else { return 1.0 };
        let v = s.solve(id, v);
        let (from, to) = v.split_once('/').map_or((&*v, ""), |(a, b)| (a, b));
        // `grid-column-end` alone says where it stops.
        let (from, to) = if name == AREA[i][2] { ("", from) } else { (from, to) };
        let span = |p: &str| p.trim().strip_prefix("span")?.trim().parse::<f32>().ok();
        let line = |p: &str| p.trim().parse::<f32>().ok();
        let last = || s.doc.parent(id).map_or(0, |p| tracks(s, p, i == 1).len()) as f32 + 2.0;
        let between = || line(to).zip(line(from)).map(|(to, from)| (if to < 0.0 { last() + to } else { to } - from).abs());
        span(to).or(span(from)).or_else(between).unwrap_or(1.0).clamp(1.0, 999.0)
    })
}

// ---- writing: inside a step that is open

/// The line it was put on stays its first.
pub fn set_span(d: &mut Doc, rules: &crate::Rules, id: Id, rows: bool, n: f32) {
    let [short, start, end] = AREA[rows as usize];
    let n = n.round().clamp(1.0, 999.0);
    let said = Said { doc: d, rules };
    let from = said.last(id, &[short, start]).and_then(|(_, v)| said.solve(id, v).split('/').next()?.trim().parse::<i32>().ok());
    let css = match from {
        Some(l) if n > 1.0 => format!("{l} / span {n}"),
        Some(l) => l.to_string(),
        None if n > 1.0 => format!("span {n}"),
        None => String::new(),
    };
    restyle(d, id, &[(start, String::new()), (end, String::new()), (short, css)]);
    // Its class says more.
    if spans(Said { doc: d, rules }, id)[rows as usize] != n {
        restyle(d, id, &[(short, format!("span {n}"))])
    }
}

pub fn set_tracks(d: &mut Doc, id: Id, rows: bool, to: &[Track]) {
    let css = if !to.is_empty() && to.iter().all(|t| *t == Track::default()) { format!("repeat({}, minmax(0, 1fr))", to.len()) } else { to.iter().map(Track::css).collect::<Vec<_>>().join(" ") };
    restyle(d, id, &[(tracks_name(rows), css)])
}
/// The shorthand of four values.
fn four_css(p: [f32; 4]) -> String {
    let [t, r, b, l] = p.map(to_px);
    if r != l {
        format!("{t} {r} {b} {l}")
    } else if t != b {
        format!("{t} {r} {b}")
    } else if t != r {
        format!("{t} {r}")
    } else {
        t
    }
}
pub fn set_padding(d: &mut Doc, id: Id, p: [f32; 4]) {
    let mut css: Css = PADDING.iter().chain(&["padding-block", "padding-inline"]).map(|n| (*n, String::new())).collect();
    css.push(("padding", four_css(p.map(|v| v.max(0.0)))));
    restyle(d, id, &css)
}
pub fn set_corners(d: &mut Doc, id: Id, c: [f32; 4]) {
    let mut css: Css = CORNERS.iter().map(|n| (*n, String::new())).collect();
    css.push(("border-radius", four_css(c.map(|v| v.max(0.0)))));
    restyle(d, id, &css)
}
pub fn set_gaps(d: &mut Doc, id: Id, g: [f32; 2]) {
    let g = g.map(|v| v.max(0.0));
    let css = if g[0] == g[1] { to_px(g[0]) } else { format!("{} {}", to_px(g[1]), to_px(g[0])) };
    restyle(d, id, &[("row-gap", String::new()), ("column-gap", String::new()), ("gap", css)])
}
/// Gathers a frame's layers at a place, 0 to 2 across and down.
pub fn gather(s: Said, id: Id, across: u8, down: u8) -> Css {
    let name = |i: u8| ["flex-start", "center", "flex-end"][i.min(2) as usize].to_string();
    let (along, over) = if flow(s, id) == Flow::Column { (down, across) } else { (across, down) };
    vec![("justify-content", if is_spread(s, id) { "space-between".into() } else { name(along) }), ("align-items", name(over))]
}

/// What a layout writes on a frame.
const FLOW: [&str; 17] = [
    "display", "flex-direction", "flex-flow", "flex-wrap", "gap", "row-gap", "column-gap", "align-items", "justify-content", "align-content", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "grid-template-columns", "grid-template-rows",
];
/// What only means something in a parent that lays out.
const ITEM: [&str; 10] = ["flex", "flex-grow", "flex-shrink", "flex-basis", "align-self", "justify-self", "order", "grid-column", "grid-row", "margin"];
const PLACE: [&str; 6] = ["position", "left", "top", "right", "bottom", "inset"];

fn none(of: &[&'static str]) -> Css {
    of.iter().map(|n| (*n, String::new())).collect()
}
/// Whether something in a layer stands freely and counts from it, or would if it was placed.
pub fn is_counted_from(s: Said, id: Id) -> bool {
    s.doc.layers(id).any(|k| match &*s.get(k, "position") {
        "absolute" => true,
        "" | "static" => is_counted_from(s, k),
        _ => false,
    })
}
/// What a layer says once its parent places it: nothing of its place, but what stands freely in it
/// goes on counting from it.
pub fn settled(s: Said, id: Id) -> Css {
    let mut css = none(&PLACE);
    if !matches!(&*s.get(id, "position"), "" | "static") && is_counted_from(s, id) {
        css[0].1 = "relative".into()
    }
    css
}

/// The layers of a frame that are seen, with where they are: all, or those its layout places.
fn inner(s: Said, id: Id, at: Where, laid: bool) -> Vec<(Id, Place)> {
    s.doc.layers(id).filter(|k| !s.doc.has_attr(*k, name::HIDDEN) && !(laid && floats(s, *k))).filter_map(|k| Some((k, at(s.doc, k)?))).collect()
}

/// How layers read when one looks at where they are.
#[derive(Debug, PartialEq)]
struct Reading {
    order: Vec<usize>,
    gap: f32,
    align: &'static str,
}
fn spread(held: &[(Id, Place)], f: impl Fn(&Place) -> f32) -> f32 {
    let (a, b) = held.iter().fold((f32::MAX, f32::MIN), |m, h| (m.0.min(f(&h.1)), m.1.max(f(&h.1))));
    if held.is_empty() { 0.0 } else { b - a }
}
/// A row when the middles spread further across than down: three tall cards side by side are a row.
fn is_row(held: &[(Id, Place)]) -> bool {
    held.len() > 1 && spread(held, |p| p.mid(true)) > spread(held, |p| p.mid(false))
}
fn read(held: &[(Id, Place)], row: bool) -> Reading {
    let mut order: Vec<usize> = (0..held.len()).collect();
    order.sort_by(|a, b| {
        let (a, b) = (&held[*a].1, &held[*b].1);
        a.mid(row).total_cmp(&b.mid(row)).then(a.at(!row).total_cmp(&b.at(!row)))
    });
    let between: f32 = order.windows(2).map(|w| held[w[1]].1.at(row) - held[w[0]].1.end(row)).sum();
    let near = |f: &dyn Fn(&Place) -> f32| spread(held, f) <= 1.0;
    Reading {
        gap: if order.len() > 1 { (between / (order.len() - 1) as f32).round().max(0.0) } else { 0.0 },
        align: if near(&|p| p.at(!row)) {
            "flex-start"
        } else if near(&|p| p.mid(!row)) {
            "center"
        } else if near(&|p| p.end(!row)) {
            "flex-end"
        } else {
            "flex-start"
        },
        order,
    }
}

/// The layout that fits how the layers of a frame stand.
pub fn best(s: Said, id: Id, at: Where) -> Flow {
    if is_row(&inner(s, id, at, false)) { Flow::Row } else { Flow::Column }
}

/// Gives a frame a layout, or takes it away. Its layers stay where they are when that can be.
pub fn set_flow(d: &mut Doc, rules: &crate::Rules, id: Id, to: Flow, at: Where) {
    let s = Said { doc: d, rules };
    let from = flow(s, id);
    let Some(frame) = at(s.doc, id).filter(|_| from != to && is_frame(s.doc, id)) else { return };
    // What stands by itself beside layers that follow each other goes on doing so.
    let laid = inner(s, id, at, from != Flow::Free || s.doc.layers(id).any(|k| !floats(s, k)));
    let inside = room(s, id, frame);
    let [fill_w, fill_h] = [true, false].map(|a| sizing(s, id, a) == Sizing::Fill);
    if to == Flow::Free {
        let mut css = none(&FLOW);
        if !floats(s, id) && s.get(id, "position").is_empty() {
            css.push(("position", "relative".into()))
        }
        for (across, fills) in [(true, fill_w), (false, fill_h)] {
            if !fills {
                css.push((side(across), to_px(frame.long(across).round())))
            }
        }
        let still: Vec<(Id, Css)> = laid.iter().map(|(k, r)| (*k, stand(s, *k, *r, (r.x - inside.x, r.y - inside.y)))).collect();
        restyle(d, id, &css);
        for (k, css) in still {
            restyle(d, k, &css)
        }
        return;
    }
    let mut css: Css = vec![];
    let mut order: Vec<usize> = vec![];
    if to == Flow::Grid {
        // The smallest square that holds them.
        let n = (2..).find(|n| n * n >= laid.len()).unwrap_or(2).min(MOST_TRACKS);
        css.push(("display", "grid".into()));
        css.extend(none(&["flex-direction", "flex-wrap", "align-items", "justify-content"]));
        css.push(("grid-template-columns", format!("repeat({n}, minmax(0, 1fr))")));
        if from == Flow::Free {
            order = by_lines(&laid);
            css.push(("width", to_px(frame.w.round())));
            css.push(("height", to_px(frame.h.round())))
        }
    } else {
        let row = to == Flow::Row;
        css.push(("display", "flex".into()));
        css.push(("flex-direction", if row { "row" } else { "column" }.into()));
        css.extend(none(&["grid-template-columns", "grid-template-rows"]));
        if from == Flow::Grid {
            css.push(("align-items", "flex-start".into()))
        }
        if from == Flow::Free {
            let r = read(&laid, row);
            css.push(("gap", to_px(r.gap)));
            css.push(("align-items", r.align.into()));
            if !laid.is_empty() {
                let end = |across: bool| laid.iter().map(|l| l.1.end(across)).fold(f32::MIN, f32::max);
                let start = |across: bool| laid.iter().map(|l| l.1.at(across)).fold(f32::MAX, f32::min);
                let whole = |v: f32| v.round().max(0.0);
                let (left, top) = (whole(start(true) - inside.x), whole(start(false) - inside.y));
                let mut pad = [top, whole(inside.end(true) - end(true)), whole(inside.end(false) - end(false)), left];
                // Layers piled on one another spread out past where the pile ended: what was left after
                // it is no padding, so the end mirrors the start.
                let total = r.gap * (laid.len() - 1) as f32 + laid.iter().map(|l| l.1.long(row)).sum::<f32>();
                if total > end(row) - start(row) + 1.0 {
                    if row { pad[1] = left } else { pad[2] = top }
                }
                css.push(("padding", if pad == [0.0; 4] { String::new() } else { four_css(pad) }));
                let board = s.doc.is_artboard(id);
                if !fill_w {
                    css.push(("width", if board || !floats(s, id) && around(s, id) == Flow::Free { "fit-content".into() } else { String::new() }))
                }
                if !fill_h {
                    css.push(("height", if board { "fit-content".into() } else { String::new() }))
                }
            }
            order = r.order
        }
    }
    let items: Vec<(Id, Css, [bool; 2])> = laid
        .iter()
        .map(|(k, r)| {
            let mut c = none(&ITEM);
            if from == Flow::Free {
                c.extend(settled(s, *k));
                // Shares were of the frame, which now follows what is in it.
                for across in [true, false] {
                    let said = s.get(*k, side(across));
                    // Or it was held by both sides.
                    let bare = said.is_empty() && !s.doc.is_text_layer(*k) && flow(s, *k) == Flow::Free;
                    if said.ends_with('%') || bare {
                        c.push((side(across), to_px(r.long(across).round())))
                    }
                }
            }
            (*k, c, [true, false].map(|a| from != Flow::Free && to != Flow::Grid && sizing(s, *k, a) == Sizing::Fill))
        })
        .collect();
    restyle(d, id, &css);
    for ((k, css, fills), (_, r)) in items.into_iter().zip(&laid) {
        restyle(d, k, &css);
        // What filled the frame one way still does.
        for (across, on) in [(true, fills[0]), (false, fills[1])] {
            if on && from == Flow::Grid {
                if across {
                    restyle(d, k, &[("width", to_px(r.w.round()))])
                }
            } else if on {
                let css = size_css(Said { doc: d, rules }, k, across, Sizing::Fill, *r);
                restyle(d, k, &css)
            }
        }
    }
    if !order.is_sorted() {
        for i in order {
            d.move_to(laid[i].0, id, NONE);
        }
    }
}
/// As one reads: line after line.
fn by_lines(all: &[(Id, Place)]) -> Vec<usize> {
    let mut rest: Vec<usize> = (0..all.len()).collect();
    rest.sort_by(|a, b| all[*a].1.y.total_cmp(&all[*b].1.y));
    let mut out = vec![];
    while !rest.is_empty() {
        let end = all[rest[0]].1.end(false);
        let (mut now, later): (Vec<usize>, Vec<usize>) = rest.into_iter().partition(|l| all[*l].1.mid(false) < end);
        // One without a height is in no line but its own.
        if now.is_empty() {
            out.extend(later);
            break;
        }
        now.sort_by(|a, b| all[*a].1.x.total_cmp(&all[*b].1.x));
        out.append(&mut now);
        rest = later
    }
    out
}

/// Has a layer that was laid out stand where it is.
fn stand(s: Said, id: Id, r: Place, at: (f32, f32)) -> Css {
    let mut css = own_size(s, id, r);
    css.push(("position", "absolute".into()));
    css.push(("left", to_px(at.0.round())));
    css.push(("top", to_px(at.1.round())));
    css
}
/// What a layer has to say of its size before it leaves the frame that gave it.
pub fn own_size(s: Said, id: Id, r: Place) -> Css {
    let mut css = none(&ITEM);
    for across in [true, false] {
        // Words are as high as they are: only a width that wraps them has to stay.
        let words = s.doc.is_text_layer(id) && !across;
        if !words && (s.get(id, side(across)).ends_with('%') || sizing(s, id, across) == Sizing::Fill) {
            css.push((side(across), to_px(r.long(across).round())))
        }
    }
    css
}

/// Takes a layer out of its frame's layout without moving it, or puts it back in.
pub fn toggle_absolute(d: &mut Doc, rules: &crate::Rules, id: Id, at: Where) {
    let s = Said { doc: d, rules };
    let Some(p) = d.parent(id).filter(|p| !d.is_artboard(id) && flow(s, *p) != Flow::Free) else { return };
    if floats(s, id) {
        let css = settled(s, id);
        return restyle(d, id, &css);
    }
    let (Some(r), Some(f)) = (at(d, id), at(d, p).map(|f| room(s, p, f))) else { return };
    let css = stand(s, id, r, (r.x - f.x, r.y - f.y));
    let ground = !d.is_artboard(p) && s.get(p, "position").is_empty();
    restyle(d, id, &css);
    if ground {
        restyle(d, p, &[("position", "relative")])
    }
}

/// Changes how a layer gets its width or height. A frame that hugs has nothing to fill: asking a layer
/// to fill it gives the frame a length, and a frame made to hug gives its layers theirs.
pub fn set_sizing(d: &mut Doc, rules: &crate::Rules, id: Id, across: bool, to: Sizing, at: Where) {
    let Some(r) = at(d, id) else { return };
    let mut all: Vec<(Id, Css)> = vec![];
    let s = Said { doc: d, rules };
    if to == Sizing::Fill
        && let Some(p) = d.parent(id).filter(|p| d.is_layer(*p) && !floats(s, id) && sizing(s, *p, across) == Sizing::Hug)
        && let Some(pr) = at(d, p)
    {
        all.push((p, size_css(s, p, across, Sizing::Fixed, pr)))
    }
    if to == Sizing::Hug {
        all.extend(inner(s, id, at, true).into_iter().filter(|k| sizing(s, k.0, across) == Sizing::Fill && !stretches(s, k.0, across)).map(|(k, r)| (k, size_css(s, k, across, Sizing::Fixed, r))))
    }
    all.push((id, size_css(s, id, across, to, r)));
    for (k, css) in all {
        restyle(d, k, &css)
    }
}
/// A layer as tall as those beside it, as rows and grids make them by themselves, whose own layers give it a
/// height when the frame has none: a length would keep the frame as tall as it was.
fn stretches(s: Said, id: Id, across: bool) -> bool {
    let holds = s.doc.is_text_layer(id) || s.doc.layers(id).any(|k| !s.doc.has_attr(k, name::HIDDEN) && !floats(s, k));
    !across && holds && !is_main(around(s, id), across) && matches!(&*s.get(id, "height"), "" | "auto")
}
/// What gives a layer its size one way; `r` is where it is.
pub fn size_css(s: Said, id: Id, across: bool, to: Sizing, r: Place) -> Css {
    let around = around(s, id);
    let main = is_main(around, across);
    let name = side(across);
    let (own, all) = if around == Flow::Grid && across { ("justify-self", "justify-items") } else { ("align-self", "align-items") };
    let mut css: Css = vec![];
    if main {
        css.extend(none(&["flex", "flex-grow", "flex-shrink", "flex-basis"]))
    } else if around != Flow::Free && s.get(id, own) == "stretch" {
        css.push((own, String::new()))
    }
    match to {
        Sizing::Fixed => {
            css.push((name, to_px(r.long(across).round())));
            if main {
                // CSS shrinks what does not fit; a length asked for is kept.
                css.push(("flex-shrink", "0".into()))
            }
        }
        Sizing::Hug => {
            let block = across && (s.doc.is_artboard(id) || around == Flow::Free && !floats(s, id));
            css.push((name, if block { "fit-content".into() } else { String::new() }));
            let stretched = || s.doc.parent(id).is_some_and(|p| matches!(&*s.get(p, all), "" | "stretch" | "normal"));
            if !main && around != Flow::Free && stretched() {
                css.push((own, "flex-start".into()))
            }
        }
        Sizing::Fill => match around {
            Flow::Free => css.push((name, "100%".into())),
            _ if main => css.extend([(name, String::new()), ("flex", "1 1 0".into())]),
            Flow::Grid if across => css.extend([(name, String::new()), ("justify-self", "stretch".into())]),
            _ => css.extend([(name, String::new()), ("align-self", "stretch".into())]),
        },
    }
    css
}

/// Writes where a layer that stands freely is, and how it follows its frame, one way: at `to` from the
/// frame's corner, or where it is.
pub fn anchor(d: &mut Doc, rules: &crate::Rules, id: Id, across: bool, how: Pin, to: Option<f32>, at: Where) {
    let s = Said { doc: d, rules };
    if !floats(s, id) || d.is_artboard(id) {
        return;
    }
    let (Some(r), Some(f)) = (at(d, id), d.parent(id).and_then(|p| Some(room(s, p, at(d, p)?)))) else { return };
    let (whole, size) = (f.long(across), r.long(across));
    let start = to.unwrap_or(r.at(across) - f.at(across));
    let (near, far) = if across { ("left", "right") } else { ("top", "bottom") };
    let mut long = s.own(id, side(across)).to_string();
    // What was a share of the frame, or its rest, has a length again.
    if long.ends_with('%') || long.is_empty() && pin(s, id, across) == Pin::Both {
        long = to_px(size)
    }
    let pct = |v: f32| format!("{}%", show(v / whole.max(1.0) * 100.0, 4));
    let off = start - whole / 2.0;
    let (a, b, l) = match how {
        Pin::Start => (to_px(start), String::new(), long),
        Pin::End => (String::new(), to_px(whole - start - size), long),
        Pin::Both => (to_px(start), to_px(whole - start - size), String::new()),
        Pin::Middle => (format!("calc(50% {} {})", if off < 0.0 { '-' } else { '+' }, to_px(off.abs())), String::new(), long),
        Pin::Scale => (pct(start), String::new(), pct(size)),
    };
    restyle(d, id, &[("inset", String::new()), (near, a), (far, b), (side(across), l)]);
    // The official app also keeps it beside the CSS.
    let key = if across { "horizontalConstraint" } else { "verticalConstraint" };
    if crate::props::member(d, id, key).is_some() {
        let v = match how {
            Pin::Start => "MIN",
            Pin::End => "MAX",
            Pin::Both => "STRETCH",
            Pin::Middle => "CENTER",
            Pin::Scale => "SCALE",
        };
        crate::props::set(d, id, [(key, Some(v.into()))])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Rules;
    use std::collections::HashMap;

    struct Case {
        d: Doc,
        r: Rules,
        ids: Vec<Id>,
        at: HashMap<Id, Place>,
    }
    /// A frame with layers in it: each with its style and where it is.
    fn case(frame: (&str, [f32; 4]), layers: &[(&str, [f32; 4])]) -> Case {
        let mut d = Doc::new();
        let inner: String = layers.iter().map(|l| format!("<div style='{}'></div>", l.0)).collect();
        let (page, _) = d.read_page(&format!("<body><section><div style='{}'>{inner}</div></section></body>", frame.0));
        let f = d.layers(d.layers(page).next().unwrap()).next().unwrap();
        let ids: Vec<Id> = [f].into_iter().chain(d.layers(f)).collect();
        let at = ids.iter().zip([frame].iter().chain(layers)).map(|(i, l)| (*i, Place { x: l.1[0], y: l.1[1], w: l.1[2], h: l.1[3] })).collect();
        Case { d, r: Rules::default(), ids, at }
    }
    impl Case {
        fn flow(&mut self, to: Flow) {
            let at = |_: &Doc, i: Id| self.at.get(&i).copied();
            set_flow(&mut self.d, &self.r, self.ids[0], to, &at)
        }
        fn style(&self, i: usize) -> &str {
            self.d.attr(self.ids[i], name::STYLE)
        }
        fn said(&self) -> Said<'_> {
            Said { doc: &self.d, rules: &self.r }
        }
    }

    #[test]
    fn a_layout_reads_how_layers_stand_and_gives_it_back() {
        let free = |x: f32, y: f32| format!("position: absolute; left: {x}px; top: {y}px; width: 50px; height: 20px");
        let (a, b) = (free(80.0, 10.0), free(10.0, 10.0));
        let mut c = case(("position: absolute; width: 140px; height: 40px", [0.0, 0.0, 140.0, 40.0]), &[(&a, [80.0, 10.0, 50.0, 20.0]), (&b, [10.0, 10.0, 50.0, 20.0])]);
        let at = |_: &Doc, i: Id| c.at.get(&i).copied();
        assert_eq!(best(c.said(), c.ids[0], &at), Flow::Row);
        c.flow(Flow::Row);
        assert_eq!(c.style(0), "position: absolute; display: flex; flex-direction: row; gap: 20px; align-items: flex-start; padding: 10px");
        assert_eq!(c.style(1), "width: 50px; height: 20px");
        // In the order they are read.
        assert_eq!(c.d.layers(c.ids[0]).collect::<Vec<_>>(), [c.ids[2], c.ids[1]]);
        assert_eq!((padding(c.said(), c.ids[0]), gaps(c.said(), c.ids[0])), ([10.0; 4], [20.0; 2]));
        c.flow(Flow::Free);
        assert_eq!(c.d.style(c.ids[1], "left"), "80px");
        assert_eq!(c.style(0), "position: absolute; width: 140px; height: 40px");
    }
    #[test]
    fn a_grid_is_the_smallest_square() {
        let l = ("", [0.0, 0.0, 10.0, 10.0]);
        let mut c = case(("", [0.0, 0.0, 100.0, 100.0]), &[l, l, l, l, l]);
        c.flow(Flow::Grid);
        assert_eq!(tracks(c.said(), c.ids[0], false).len(), 3);
        set_tracks(&mut c.d, c.ids[0], false, &[Track { size: 20.0, unit: Unit::Pixels }, Track::default(), Track { size: 1.0, unit: Unit::Auto }]);
        assert_eq!(c.d.style(c.ids[0], "grid-template-columns"), "20px 1fr auto");
        assert_eq!(tracks(c.said(), c.ids[0], false)[0], Track { size: 20.0, unit: Unit::Pixels });
        c.d.set_style(c.ids[0], "grid-template-columns", "repeat(999999999, 1px 1fr)");
        assert_eq!(tracks(c.said(), c.ids[0], false).len(), MOST_TRACKS);
    }
    #[test]
    fn a_layer_covers_several_columns() {
        let mut c = case(("display: grid; grid-template-columns: repeat(4, 1fr)", [0.0; 4]), &[("", [0.0; 4]), ("grid-column: 2 / 4; grid-row: span 2", [0.0; 4]), ("grid-column: 1 / -1", [0.0; 4]), ("grid-column-end: span 3", [0.0; 4])]);
        let of = |c: &Case| (1..5).map(|i| spans(c.said(), c.ids[i])).collect::<Vec<_>>();
        assert_eq!(of(&c), [[1.0, 1.0], [2.0, 2.0], [4.0, 1.0], [3.0, 1.0]]);
        for (i, n) in [(1, 2.0), (2, 3.0), (4, 1.0)] {
            set_span(&mut c.d, &c.r, c.ids[i], false, n)
        }
        assert_eq!((c.style(1), c.d.style(c.ids[2], "grid-column"), c.style(4)), ("grid-column: span 2", "2 / span 3", ""));
        assert_eq!(of(&c), [[2.0, 1.0], [3.0, 2.0], [4.0, 1.0], [1.0, 1.0]])
    }
    #[test]
    fn sizes_follow_the_content_or_the_frame() {
        let mut c = case(("display: flex; position: absolute", [0.0, 0.0, 200.0, 50.0]), &[("width: 40px", [0.0, 0.0, 40.0, 50.0])]);
        let (f, k) = (c.ids[0], c.ids[1]);
        assert_eq!([true, false].map(|a| sizing(c.said(), k, a)), [Sizing::Fixed, Sizing::Fill]);
        assert_eq!(sizing(c.said(), f, true), Sizing::Hug);
        let map = c.at.clone();
        let at = move |_: &Doc, i: Id| map.get(&i).copied();
        set_sizing(&mut c.d, &c.r, k, true, Sizing::Fill, &at);
        assert_eq!((c.style(1), c.d.style(f, "width")), ("flex: 1 1 0", "200px"));
        assert_eq!(sizing(c.said(), k, true), Sizing::Fill);
        set_sizing(&mut c.d, &c.r, f, true, Sizing::Hug, &at);
        assert_eq!((c.d.style(k, "width"), sizing(c.said(), k, true)), ("40px", Sizing::Fixed));
        set_sizing(&mut c.d, &c.r, k, false, Sizing::Hug, &at);
        assert_eq!(sizing(c.said(), k, false), Sizing::Hug);
        toggle_absolute(&mut c.d, &c.r, k, &at);
        assert!(floats(c.said(), k));
        toggle_absolute(&mut c.d, &c.r, k, &at);
        assert!(!floats(c.said(), k));
    }
    #[test]
    fn a_frame_that_hugs_is_as_tall_as_what_its_layers_hold() {
        let card = |inner: &str| format!("<div>{inner}</div>");
        for lay in ["grid", "flex"] {
            let mut d = Doc::new();
            let (page, _) = d.read_page(&format!("<body><section><div style='position: absolute; display: {lay}; height: 500px'>{}{}</div></section></body>", card("<p>Words</p>"), card("")));
            let f = d.layers(d.layers(page).next().unwrap()).next().unwrap();
            let kids: Vec<Id> = d.layers(f).collect();
            let at = |_: &Doc, _: Id| Some(Place { x: 0.0, y: 0.0, w: 100.0, h: 500.0 });
            set_sizing(&mut d, &Rules::default(), f, false, Sizing::Hug, &at);
            assert_eq!((d.style(f, "height"), d.style(kids[0], "height")), ("", ""), "{lay}");
            // One with nothing in it would go to nothing.
            assert_eq!(d.style(kids[1], "height"), "500px", "{lay}")
        }
    }
    #[test]
    fn a_layer_follows_its_frame_as_it_is_pinned() {
        let mut c = case(("position: absolute", [100.0, 0.0, 200.0, 100.0]), &[("position: absolute; left: 20px; top: 0px; width: 50px; height: 10px", [120.0, 0.0, 50.0, 10.0])]);
        let k = c.ids[1];
        let map = c.at.clone();
        let at = move |_: &Doc, i: Id| map.get(&i).copied();
        for (how, near, far, w) in [(Pin::End, "", "130px", "50px"), (Pin::Both, "20px", "130px", ""), (Pin::Middle, "calc(50% - 80px)", "", "50px"), (Pin::Scale, "10%", "", "25%"), (Pin::Start, "20px", "", "50px")] {
            anchor(&mut c.d, &c.r, k, true, how, None, &at);
            assert_eq!((c.d.style(k, "left"), c.d.style(k, "right"), c.d.style(k, "width")), (near, far, w), "{how:?}");
            assert_eq!(pin(c.said(), k, true), how);
        }
        anchor(&mut c.d, &c.r, k, true, Pin::End, Some(0.0), &at);
        assert_eq!(c.d.style(k, "right"), "150px");
    }
    #[test]
    fn shorthands_are_written_short() {
        assert_eq!(four_css([1.0; 4]), "1px");
        assert_eq!(four_css([1.0, 2.0, 1.0, 2.0]), "1px 2px");
        assert_eq!(four_css([1.0, 2.0, 3.0, 2.0]), "1px 2px 3px");
        assert_eq!(four_css([1.0, 2.0, 3.0, 4.0]), "1px 2px 3px 4px");
    }
}
