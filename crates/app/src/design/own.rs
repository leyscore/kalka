// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A screen at its sizes: the strip that goes from one to the next, and what a layer says otherwise than on
//! the wider one. A dot beside the name of a section says that something in it does, and gives it back.
use super::bits::*;
use super::states::property;
use super::write::Prop;
use super::Pop;
use crate::agent::after;
use crate::sizes::{self, Choice, Size};
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, name};
use kalka_edit::{Device, Editor};
use kalka_style::value::{self, show};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Ink, Item, Look, bx};
use kalka_widths::{Own, first_screen, own_values, reset_some, screens, twin, wider};

#[derive(Clone, Debug)]
pub enum Msg {
    /// The same layer on the screen of this size, made when there is none.
    Go(Size),
    /// Gives back these, of the section and by the name it shows; all of them without one.
    Back(Option<(Part, Option<String>)>),
}

/// The section of the panel a value is changed in.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Part {
    Position,
    Layout,
    Look,
    Text,
    Fill,
    Stroke,
    Effects,
}

/// A value of the layer that the next wider screen has otherwise.
struct Value {
    own: Own,
    part: Part,
    name: String,
    /// What the wider screen has, when it is short enough to be read.
    wide: String,
}
impl Value {
    /// Nothing for what the panel does not show.
    fn new(own: &Own, wide: &str, is_text: bool) -> Option<Value> {
        let (part, name) = place(own, is_text)?;
        let wide = value::px(wide).map_or_else(|| wide.to_string(), |v| show(v, 2));
        let wide = if wide.chars().count() > 12 { String::new() } else { wide };
        Some(Value { own: own.clone(), part, name, wide })
    }
}
/// Where the canvas goes once it knows where the layer is: at this height in the view.
struct Going {
    tab: u64,
    layer: Id,
    y: Option<f32>,
}

/// The room of one size in the strip.
const CELL: f32 = 40.0;

#[derive(Default)]
pub struct State {
    /// The version, the tab and the layer it was read for.
    of: (u64, u64, Option<Id>),
    choices: Vec<Choice>,
    values: Vec<Value>,
    /// The size of the screen the values would come from.
    from: Option<Size>,
    going: Option<Going>,
}
impl State {
    /// `site`: a page of a site has its sizes in itself, chosen at the top of the window.
    pub fn follow(&mut self, tab: u64, e: &Editor, site: bool) {
        let one = if let [id] = e.picked() { Some(*id) } else { None };
        let same = (self.of.1, self.of.2) == (tab, one);
        // A gesture changes the document at each frame: what it leaves is read once it ends.
        if same && (self.of.0 == e.doc.rev() || e.doc.is_editing()) {
            return;
        }
        self.of = (e.doc.rev(), tab, one);
        if site {
            (self.choices, self.from) = (vec![], Some(Size::Computer));
            self.values = one.map_or_else(Vec::new, |id| of_site(&e.doc, id));
            return;
        }
        (self.choices, self.values, self.from) = one.map_or_else(Default::default, |id| (choices(&e.doc, id), values(&e.doc, id), wider(&e.doc, id).and_then(|w| size_of(&e.doc, w))));
    }
    pub fn has(&self, part: Part) -> bool {
        self.values.iter().any(|v| v.part == part)
    }
    fn says(&self, css: &[&str]) -> bool {
        self.values.iter().any(|v| matches!(&v.own, Own::Style(p) if css.contains(&p.as_str())))
    }
    fn wide_name(&self) -> &'static str {
        match self.from {
            Some(Size::Computer) => "Same as on desktop",
            Some(Size::Tablet) => "Same as on tablet",
            _ => "Same as on the wider screen",
        }
    }
}

fn width(d: &Doc, screen: Id) -> f32 {
    value::px(&d.look(screen, "width")).unwrap_or(0.0)
}
fn size_of(d: &Doc, id: Id) -> Option<Size> {
    Some(Size::of(width(d, d.artboard_of(id)?)))
}
/// The screen of a group for a size: the one drawn for the usual width when there are several.
fn screen_for(d: &Doc, first: Id, size: Size) -> Option<Id> {
    let usual = [width(d, first), Device::Tablet.width(), Device::Phone.width()][size as usize];
    let far = |s: &Id| (width(d, *s) - usual).abs();
    screens(d, first).into_iter().filter(|s| Size::of(width(d, *s)) == size).min_by(|a, b| far(a).total_cmp(&far(b)))
}
/// The sizes a layer's screen has, or could have. A phone's screen alone, or a small card, is no page to
/// make narrower; a layer of a page with one size has nowhere to go.
fn choices(d: &Doc, id: Id) -> Vec<Choice> {
    let (Some(first), Some(now)) = (first_screen(d, id), size_of(d, id)) else { return vec![] };
    let makes = Size::of(width(d, first)) == Size::Computer && (d.is_artboard(id) || screens(d, first).len() > 1);
    let one = |size| {
        let screen = screen_for(d, first, size);
        let own = || screen.and_then(|s| twin(d, id, s)).is_some_and(|k| !values(d, k).is_empty());
        Choice { size, on: size == now, there: screen.is_some(), own: size != Size::Computer && own() }
    };
    let all: Vec<Choice> = Size::ALL.into_iter().map(one).filter(|c| c.there || makes).collect();
    if all.len() > 1 { all } else { vec![] }
}

fn values(d: &Doc, id: Id) -> Vec<Value> {
    let Some(from) = wider(d, id) else { return vec![] };
    let is_text = d.is_text_layer(id);
    let one = |own: Own| {
        let wide = if let Own::Style(p) = &own { d.style(from, p) } else { "" };
        Value::new(&own, wide, is_text)
    };
    own_values(d, id).into_iter().filter_map(one).collect()
}
/// What a layer of a page of a site has otherwise than on a computer, at the size on screen.
fn of_site(d: &Doc, id: Id) -> Vec<Value> {
    let is_text = d.is_text_layer(id);
    crate::build::own_here(d, id).into_iter().filter_map(|(p, wide)| Value::new(&Own::Style(p), &wide, is_text)).collect()
}
/// Where a value is changed, and its name there. Nothing for what the panel does not show.
fn place(own: &Own, is_text: bool) -> Option<(Part, String)> {
    let p = match own {
        Own::Style(p) => p.as_str(),
        Own::Attr(name::HIDDEN) => return Some((Part::Look, t("Visibility").into())),
        Own::Attr(name::CLASS) => return Some((Part::Look, t("Classes").into())),
        Own::Attr(_) => return None,
        Own::Inside => return Some(if is_text { (Part::Text, t("Text").into()) } else { (Part::Fill, t("Drawing").into()) }),
        Own::Kept(k) => match k.as_str() {
            "fills" | "backgroundFills" => return Some((Part::Fill, t("Fill").into())),
            "strokes" | "strokeMiterLimit" | "strokeWidthProfile" | "strokeBrush" | "strokeAlign" => return Some((Part::Stroke, t("Stroke").into())),
            "effects" => return Some((Part::Effects, t("Effects").into())),
            "layoutGrids" => return Some((Part::Look, t("Layout guide").into())),
            "cornerSmoothing" => "border-radius",
            "blendMode" => "mix-blend-mode",
            _ => return None,
        },
    };
    let is = |all: &[&str]| all.iter().any(|a| p == *a || p.strip_prefix(a).is_some_and(|r| r.starts_with('-')));
    let (part, name) = if is(&["left", "right", "top", "bottom", "inset", "position", "z-index"]) {
        (Part::Position, t("Position"))
    } else if is(&["transform", "rotate", "translate", "scale", "perspective"]) {
        (Part::Position, t("Rotation"))
    } else if is(&["min-width", "max-width"]) {
        (Part::Layout, t("Width"))
    } else if is(&["min-height", "max-height"]) {
        (Part::Layout, t("Height"))
    } else if is(&["padding"]) {
        (Part::Layout, t("Padding"))
    } else if is(&["margin"]) {
        (Part::Layout, t("Margin"))
    } else if is(&["gap", "row-gap", "column-gap"]) {
        (Part::Layout, t("Gap"))
    } else if is(&["grid-template-columns", "grid-column", "grid-area"]) {
        (Part::Layout, t("Columns"))
    } else if is(&["grid"]) {
        (Part::Layout, t("Rows"))
    } else if is(&["display", "flex-direction", "flex-wrap", "flex-flow"]) {
        (Part::Layout, t("Direction"))
    } else if is(&["align", "justify", "place"]) {
        (Part::Layout, t("Alignment"))
    } else if is(&["width", "flex", "aspect-ratio"]) {
        (Part::Layout, t("Width"))
    } else if is(&["height"]) {
        (Part::Layout, t("Height"))
    } else if is(&["overflow"]) {
        (Part::Layout, t("Clip content"))
    } else if is(&["background"]) || p == "color" && is_text || p == "fill" {
        (Part::Fill, t("Fill"))
    } else if is(&["border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius"]) {
        (Part::Look, t("Corner radius"))
    } else if is(&["border", "stroke", "outline", "-webkit-text-stroke"]) {
        (Part::Stroke, t("Stroke"))
    } else if is(&["box-shadow", "text-shadow", "filter", "backdrop-filter", "-webkit-backdrop-filter"]) {
        (Part::Effects, t("Effects"))
    } else if is(&["mix-blend-mode"]) {
        (Part::Look, t("Blend mode"))
    } else if is_text && is(&["text-align", "vertical-align"]) {
        (Part::Text, t("Alignment"))
    } else if is_text && is(&["line-height"]) {
        (Part::Text, t("Line height"))
    } else if is_text && is(&["letter-spacing"]) {
        (Part::Text, t("Letter spacing"))
    } else if is_text && is(&["font-size"]) {
        (Part::Text, t("Font size"))
    } else if is_text && is(&["font-weight"]) {
        (Part::Text, t("Font weight"))
    } else if is_text && is(&["font-family"]) {
        (Part::Text, t("Font"))
    } else if is_text && is(&["font", "text", "white-space", "word-break", "overflow-wrap", "hyphens", "-webkit-line-clamp", "direction"]) {
        (Part::Text, t("Text settings"))
    } else {
        // By its name in CSS when it has no other.
        return Some((Part::Look, if p == "opacity" { t("Opacity").into() } else { property(p).to_string() }));
    };
    Some((part, name.into()))
}

/// The properties behind a number, whose label takes the accent when one is the layer's own at this size.
fn css_of(p: Prop) -> &'static [&'static str] {
    const PAD: [&[&str]; 4] = [&["padding-top", "padding"], &["padding-right", "padding"], &["padding-bottom", "padding"], &["padding-left", "padding"]];
    const CORNER: [&[&str]; 4] = [&["border-top-left-radius", "border-radius"], &["border-top-right-radius", "border-radius"], &["border-bottom-right-radius", "border-radius"], &["border-bottom-left-radius", "border-radius"]];
    match p {
        Prop::X => &["left", "right"],
        Prop::Y => &["top", "bottom"],
        Prop::W => &["width", "flex", "flex-grow", "flex-basis"],
        Prop::H => &["height"],
        Prop::Turn => &["rotate", "transform"],
        Prop::Limit(i) => [&["min-width"], &["max-width"], &["min-height"], &["max-height"]][i.min(3)],
        Prop::PadAcross => &["padding-left", "padding-right", "padding"],
        Prop::PadDown => &["padding-top", "padding-bottom", "padding"],
        Prop::Pad(i) => PAD[i.min(3)],
        Prop::Gap(0) => &["gap", "column-gap"],
        Prop::Gap(_) => &["gap", "row-gap"],
        Prop::Track(false, _) => &["grid-template-columns"],
        Prop::Track(true, _) => &["grid-template-rows"],
        Prop::Span(false) => &["grid-column", "grid-column-start", "grid-column-end"],
        Prop::Span(true) => &["grid-row", "grid-row-start", "grid-row-end"],
        Prop::Opacity => &["opacity"],
        Prop::Radius => &["border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"],
        Prop::Corner(i) => CORNER[i.min(3)],
        Prop::FontSize => &["font-size"],
        Prop::LineHeight => &["line-height"],
        Prop::Spacing => &["letter-spacing"],
        _ => &[],
    }
}
pub fn dress(c: Cards, p: Prop, look: Look) -> Look {
    if c.style || !c.k.design.own.says(css_of(p)) {
        return look;
    }
    // One without a label takes it itself.
    if look.label.is_empty() && look.icon.is_none() { Look { ink: look.ink.or(Some(ACCENT_TEXT)), ..look } } else { Look { tag: Some(ACCENT_TEXT), ..look } }
}

pub fn update(k: &mut Kalka, m: Msg) {
    k.pop = None;
    let [id] = *k.now().edit.picked() else { return };
    match m {
        Msg::Go(size) => {
            let d = &k.now().edit.doc;
            let Some(first) = first_screen(d, id).filter(|_| size_of(d, id) != Some(size)) else { return };
            match (screen_for(d, first, size), size) {
                (Some(s), _) => go(k, s),
                (None, Size::Tablet) => after::one(k, first, Device::Tablet),
                (None, Size::Phone) => after::one(k, first, Device::Phone),
                (None, Size::Computer) => {}
            }
        }
        Msg::Back(what) => {
            let site = k.site().is_some();
            let e = &mut k.tabs[k.tab].edit;
            e.end_typing();
            let gives = |v: &&Value| what.as_ref().is_none_or(|(part, n)| v.part == *part && n.as_ref().is_none_or(|n| v.name == *n));
            if site {
                let some: Vec<String> = of_site(&e.doc, id).iter().filter(gives).filter_map(|v| if let Own::Style(p) = &v.own { Some(p.clone()) } else { None }).collect();
                return crate::build::same_again(&mut e.doc, id, &some);
            }
            let some: Vec<Own> = values(&e.doc, id).iter().filter(gives).map(|v| v.own.clone()).collect();
            reset_some(&mut e.doc, id, &some);
        }
    }
}
/// Picks the same layer on another screen of its group, which comes where this one was in the view.
pub(crate) fn go(k: &mut Kalka, screen: Id) {
    let tab = &mut k.tabs[k.tab];
    let e = &mut tab.edit;
    let [id] = *e.picked() else { return };
    let y = tab.canvas.as_ref().and_then(|c| c.rect_of(&e.doc, id)).map(|r| e.camera.rect_to_view(r).y);
    let to = twin(&e.doc, id, screen).unwrap_or(screen);
    e.pick([to]);
    k.design.own.going = Some(Going { tab: tab.care.id, layer: to, y })
}
/// Moves the view once the canvas knows where the layer is. `true` when it did.
pub fn arrive(k: &mut Kalka) -> bool {
    const EDGE: f32 = 40.0;
    let Some(g) = k.design.own.going.take() else { return false };
    let tab = &mut k.tabs[k.tab];
    let (e, Some(c)) = (&mut tab.edit, &tab.canvas) else { return false };
    if tab.care.id != g.tab || e.picked() != [g.layer] {
        return false;
    }
    let Some(board) = e.doc.artboard_of(g.layer).and_then(|b| c.rect_of(&e.doc, b)).filter(|_| !c.is_waiting()) else {
        k.design.own.going = Some(g);
        return false;
    };
    // One that is hidden there has no place: its screen is shown from the top.
    let r = c.rect_of(&e.doc, g.layer).unwrap_or(board);
    let (w, h) = e.view;
    let (seen, one) = (e.camera.rect_to_view(board), e.camera.rect_to_view(r));
    if seen.x >= 0.0 && seen.right() <= w && one.y >= 0.0 && one.y + one.h.min(h / 2.0) <= h {
        return false;
    }
    e.camera.zoom = e.camera.zoom.min((w - EDGE * 2.0) / board.w.max(1.0));
    let z = e.camera.zoom;
    let y = g.y.unwrap_or(EDGE).min(h - EDGE - (r.h * z).min(h / 2.0)).max(EDGE);
    e.camera.x = board.center().0 - w / 2.0 / z;
    e.camera.y = r.y - y / z;
    true
}

fn m(x: Msg) -> crate::Msg {
    msg(super::Msg::Own(x))
}
/// Under the name of the layer: the sizes of its screen, and at the end what gives all of its own values back.
pub fn strip(ui: &mut U, c: Cards) {
    let s = &c.k.design.own;
    if s.choices.is_empty() {
        return;
    }
    let making = after::making(c.k).map(|v| if v == Device::Tablet { Size::Tablet } else { Size::Phone });
    let all: Vec<Choice> = s.choices.iter().map(|x| Choice { on: making.map_or(x.on, |m| x.size == m), ..*x }).collect();
    ui.row("sizes", bx().fill_w().mid().gap(6.0).pads(0.0, 0.0, 0.0, 10.0), |ui| {
        sizes::view(ui, "strip", CELL, &all, |s| m(Msg::Go(s)));
        ui.push();
        if !s.values.is_empty() {
            ends(ui, 1, |ui| small(ui, Icon::Undo, s.wide_name(), false, m(Msg::Back(None))))
        }
    });
}
/// Beside the name of a section where the layer has something of its own at this size.
pub fn dot(ui: &mut U, c: Cards, part: Part) {
    let s = &c.k.design.own;
    if c.style || !s.has(part) {
        return;
    }
    let open_now = c.is_open(Pop::Own(part));
    ui.stack("own", bx().size(24.0, 24.0), |ui| {
        ui.row("dot", bx().fill().center().round(6.0).bg(if open_now { FIELD } else { Ink::CLEAR }).hover(FIELD), |ui| {
            ui.rect("mark", bx().size(6.0, 6.0).round(3.0).bg(ACCENT_TEXT));
        })
        .tip(t(s.wide_name()), "")
        .on_click(open(c, Pop::Own(part)));
        if open_now {
            ui.menu("menu", Float::Under(4.0), 184.0, menu(s, part), CLOSE)
        }
    });
}
/// What each value would be again.
fn menu(s: &State, part: Part) -> Vec<Item<crate::Msg>> {
    let mut lines: Vec<(&str, &str)> = vec![];
    for v in s.values.iter().filter(|v| v.part == part) {
        match lines.iter_mut().find(|l| l.0 == v.name) {
            // Several properties under one name: no one of them says it all.
            Some(l) if l.1 != v.wide => l.1 = "",
            Some(_) => {}
            None => lines.push((&v.name, &v.wide)),
        }
    }
    let mut out = vec![Item::title(t(s.wide_name()))];
    out.extend(lines.iter().map(|(n, wide)| Item::new(*n, m(Msg::Back(Some((part, Some(n.to_string())))))).keys(*wide)));
    if lines.len() > 1 {
        out.extend([Item::LINE, Item::new(t("All of them"), m(Msg::Back(Some((part, None)))))])
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_value_is_found_where_it_is_changed() {
        let at = |p: &str, text| place(&Own::Style(p.into()), text).unwrap();
        assert_eq!(at("font-size", true), (Part::Text, "Font size".into()));
        // A frame has no section for the size of the letters it holds.
        assert_eq!(at("font-size", false).0, Part::Look);
        assert_eq!((at("color", true).0, at("color", false).0), (Part::Fill, Part::Look));
        assert_eq!((at("border-radius", false).0, at("border-top", false).0, at("border-top-left-radius", false).0), (Part::Look, Part::Stroke, Part::Look));
        assert_eq!(at("padding-left", false), at("padding", false));
        assert_eq!((at("grid-template-columns", false).1, at("grid-template-rows", false).1), ("Columns".into(), "Rows".into()));
        assert_eq!(place(&Own::Kept("reactions".into()), false), None)
    }
}
