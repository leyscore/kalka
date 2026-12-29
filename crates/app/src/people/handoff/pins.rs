// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a note can point at in its layer, and what that is now, as a developer writes it.
use crate::Kalka;
use kalka_doc::Id;
use kalka_notes::develop::PINS;
use kalka_style::{Said, flow, look, value};

const NONE: &str = "none";

/// The CSS a pin is.
pub(super) fn css_of(pin: &str) -> &str {
    PINS.iter().find(|p| p.0 == pin).map_or(pin, |p| p.1)
}

impl Kalka {
    /// The pins that say something of a layer.
    pub(super) fn pins_for(&self, id: Id) -> impl Iterator<Item = (&'static str, &'static str)> {
        let d = &self.now().edit.doc;
        let s = Said::of(d);
        let (shows, text, copy) = (s.get(id, "display").into_owned(), d.is_text_layer(id), kalka_parts::is_instance(d, id));
        let in_grid = d.parent(id).is_some_and(|p| s.get(p, "display").contains("grid"));
        PINS.into_iter().filter(move |p| match p.0 {
            "textStyleId" | "textAlignHorizontal" | "fontFamily" | "fontSize" | "fontWeight" | "lineHeight" | "letterSpacing" | "fontStyle" => text,
            "layoutMode" | "alignItems" => shows.contains("flex"),
            "itemSpacing" | "padding" => shows.contains("flex") || shows.contains("grid"),
            "gridRowGap" | "gridColumnGap" | "gridRowCount" | "gridColumnCount" => shows.contains("grid"),
            "gridRowAnchorIndex" | "gridColumnAnchorIndex" | "gridRowSpan" | "gridColumnSpan" => in_grid,
            "mainComponent" => copy,
            _ => true,
        })
    }
}
/// What a layer has of what a note pins.
pub(crate) fn pin_value(tab: &crate::Tab, id: Id, pin: &str) -> String {
    let d = &tab.edit.doc;
    let s = Said::of(d);
    let or = |v: &str, other: &str| if v.trim().is_empty() { other.to_string() } else { v.trim().to_string() };
    let taken = |name: &str, other: &str| or(&s.inherited(id, name), other);
    let side = |tall: bool| match tab.canvas.as_ref().and_then(|c| c.rect_of(d, id)) {
        Some(r) => value::to_px(if tall { r.h } else { r.w }),
        None => NONE.into(),
    };
    let css = css_of(pin);
    match pin {
        "width" => side(false),
        "height" => side(true),
        "mainComponent" => kalka_parts::component_of(d, id).map_or(NONE.into(), |c| kalka_parts::component_name(d, c)),
        "opacity" => format!("{}%", value::show(look::opacity(s, id) * 100.0, 0)),
        "fontFamily" => taken(css, "sans-serif"),
        "fontSize" => taken(css, "16px"),
        "fontWeight" => taken(css, "400"),
        "fontStyle" | "lineHeight" | "letterSpacing" => taken(css, "normal"),
        "textAlignHorizontal" => taken(css, "left"),
        "layoutMode" => or(&s.get(id, css), "row"),
        "alignItems" => format!("{} {}", or(&s.get(id, "justify-content"), "start"), or(&s.get(id, css), "stretch")),
        "cornerRadius" => four(flow::corners(s, id)),
        "padding" => four(flow::padding(s, id)),
        "itemSpacing" | "gridRowGap" => value::to_px(flow::gaps(s, id)[0]),
        "gridColumnGap" => value::to_px(flow::gaps(s, id)[1]),
        "fills" => s.last(id, &["background", "background-color", "background-image"]).map_or(NONE.into(), |v| s.solve(id, v.1).into_owned()),
        "strokes" | "strokeWeight" => match s.last(id, &["border", css]) {
            // `1px solid red`
            Some(("border", v)) => {
                let v = s.solve(id, v);
                let part = if pin == "strokes" { v.splitn(3, ' ').nth(2) } else { v.split(' ').next() };
                or(part.unwrap_or(""), NONE)
            }
            Some((_, v)) => or(&s.solve(id, v), NONE),
            None => NONE.into(),
        },
        _ => or(&s.get(id, css), NONE),
    }
}
/// Four sides as CSS writes them, once when they are the same.
fn four(v: [f32; 4]) -> String {
    if v.iter().all(|x| *x == v[0]) { value::to_px(v[0]) } else { v.map(value::to_px).join(" ") }
}
