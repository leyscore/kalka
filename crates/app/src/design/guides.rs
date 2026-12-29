// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layout guides of a frame: the squares, the columns and the rows shown over its content.
use super::bits::*;
use super::paints::{eye_and_minus, hair, hex_field, mixed, percent_field, square};
use super::write::{Act, GuidePart, List, Prop, Spot};
use super::{Msg, Pop, picker};
use crate::parts::{style_button, style_line};
use crate::t;
use kalka_parts::styles::StyleUse;
use kalka_style::guides::{Gather, LayoutGuide, Pattern};
use kalka_style::value::show;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Look, bx, txt};

const NAME: &str = "Layout guide";

/// Only what holds layers has guides. `lined`: names of empty sections come before; it says so for what follows.
pub fn view<'a>(ui: &mut U<'a>, c: Cards<'a>, lined: bool) -> bool {
    if c.s.holds != Some(true) && !c.style {
        return lined;
    }
    let plus = |ui: &mut U<'a>| {
        style_button(ui, c, StyleUse::Grid);
        small(ui, Icon::Plus, "Add layout guide", false, act(Act::Add(List::Guides)))
    };
    let all = c.s.guides.as_ref();
    if !c.style && all.is_some_and(Vec::is_empty) {
        if !lined {
            hair(ui, NAME)
        }
        empty(ui, NAME, plus);
        return true;
    }
    ui.col(NAME, bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, NAME, plus);
        if style_line(ui, c, StyleUse::Grid) {
            return;
        }
        let Some(all) = all else { return mixed(ui, List::Guides) };
        for (i, g) in all.iter().enumerate().rev() {
            ui.col(("guide", c.k.design.rows.key(List::Guides, i)), bx().fill_w().gap(6.0).enter(COMES).settles(), |ui| guide(ui, c, i, g));
        }
    });
    false
}

/// `Grid 10px`, `5 columns`, `3 rows (40px)`, or `Columns (40px)` for as many as fit.
fn words(g: &LayoutGuide) -> String {
    let size = show(g.size, 2);
    if g.pattern == Pattern::Grid {
        return format!("{} {size}px", t("Grid"));
    }
    let what = match g.count {
        Some(n) => format!("{} {}", show(n, 0), t(if g.pattern == Pattern::Rows { "rows" } else { "columns" })),
        None => t(g.pattern.name()).to_string(),
    };
    if g.is_stretched() { what } else { format!("{what} ({size}px)") }
}

fn guide(ui: &mut U, c: Cards, i: usize, g: &LayoutGuide) {
    let is_open = c.here() && c.k.design.guide == Some(i);
    line(ui, "row", |ui| {
        let icon = match g.pattern {
            Pattern::Grid => Icon::LayoutGrid,
            Pattern::Columns => Icon::GuideColumns,
            Pattern::Rows => Icon::GuideRows,
        };
        mode(ui, icon, if is_open { "Close the settings" } else { "Settings" }, is_open, msg(Msg::OpenGuide(i)));
        choice(ui, c, &words(g), Pop::Guide(i), || one_of(&Pattern::ALL, Some(g.pattern), Pattern::name, |p| Act::GuidePattern(i, p)));
        eye_and_minus(ui, List::Guides, i, g.shown)
    });
    if is_open {
        opened(ui, |ui| settings(ui, c, i, g))
    }
}
fn settings(ui: &mut U, c: Cards, i: usize, g: &LayoutGuide) {
    let part = |ui: &mut U, name: &'static str, icon, p| under(ui, name, |ui| number(ui, c, Prop::Guide(i, p), with(icon)));
    let rows = g.pattern == Pattern::Rows;
    if g.pattern == Pattern::Grid {
        beside(ui, "Size", |ui| number(ui, c, Prop::Guide(i, GuidePart::Size), with(Icon::LayoutGrid)))
    } else {
        line(ui, "count", |ui| {
            under(ui, "Count", |ui| {
                let p = Prop::Guide(i, GuidePart::Count);
                let shown = g.count.map_or(t("Auto").to_string(), |n| show(n, 0));
                ui.value(p, &shown, Look { prose: g.count.is_none(), ..with(Icon::Hash) }, move |e| msg(Msg::Set(p, e)));
            });
            under(ui, "Type", |ui| {
                choice(ui, c, t(g.gather.name(rows)), Pop::Gather(i), || one_of(&Gather::ALL, Some(g.gather), |a| a.name(rows), |a| Act::GuideGather(i, a)));
            })
        });
        line(ui, "size", |ui| {
            let (name, icon) = if rows { ("Height", Icon::MoveV) } else { ("Width", Icon::MoveH) };
            if g.is_stretched() {
                // The frame decides.
                under(ui, name, |ui| {
                    ui.row("auto", bx().fill_w().h(28.0).mid().gap(6.0).round(6.0).bg(FIELD).pad_xy(8.0, 0.0), |ui| {
                        ui.icon(icon, 14.0, INK_FAINT);
                        ui.text(t("Auto"), txt(13.0).color(INK_FAINT));
                    });
                })
            } else {
                part(ui, name, icon, GuidePart::Size)
            }
            let (name, icon) = if rows { ("Offset", Icon::ToBottom) } else { ("Margin", Icon::ToRight) };
            part(ui, name, icon, GuidePart::Offset)
        });
        beside(ui, "Gutter", |ui| number(ui, c, Prop::Guide(i, GuidePart::Gutter), with(if rows { Icon::SplitAcross } else { Icon::SplitDown })))
    }
    let x = Spot::new(List::Guides, i);
    let Some(f) = c.s.paint(x) else { return };
    named(ui, "Color", |ui| {
        ui.row("box", bx().fill_w().h(28.0).mid().round(6.0).bg(FIELD).hover(FIELD_HOVER).clip(), |ui| {
            if c.is_open(Pop::Paint(x)) {
                picker::view(ui, c, x, &f)
            }
            square(ui, c, x, &f, 16.0);
            hex_field(ui, "hex", x, None, &f.color.digits(), bx().fill());
            ui.rect("line", bx().size(1.0, 16.0).bg(INK_FAINT.fade(0.4)));
            percent_field(ui, Prop::Alpha(x), f.opacity * 100.0, bx().w(80.0).pads(7.0, 0.0, 28.0, 0.0))
        });
    })
}
