// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Typography.
use super::bits::*;
use super::own::Part;
use super::fonts::{WEIGHTS, weight_name};
use super::paints::switch;
use super::write::{Act, Prop};
use super::{Inner, Msg, Pop};
use crate::parts::{style_button, style_line};
use crate::t;
use kalka_edit::List;
use kalka_parts::styles::StyleUse;
use kalka_style::letters::FEATURES;
use kalka_style::{Case, Measure};
use kalka_ui::{Float, Icon, Item, Look, bx};

pub fn typography<'a>(ui: &mut U<'a>, c: Cards<'a>) {
    ui.col("typography", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head_of(ui, c, Part::Text, "Typography", |ui| style_button(ui, c, StyleUse::Text));
        if !style_line(ui, c, StyleUse::Text) {
            letters(ui, c)
        }
        lines(ui, c)
    });
}
/// How the letters are: what a style of text keeps.
fn letters<'a>(ui: &mut U<'a>, c: Cards<'a>) {
    let s = c.s;
    line(ui, "family", |ui| {
        ui.stack("font", bx().fill_w().h(28.0), |ui| {
            ui.choice("v", s.family.as_deref().unwrap_or(t("Mixed")), open(c, Pop::Fonts));
            if c.is_open(Pop::Fonts) {
                super::shop::families(ui, c.k, c.s.family.as_deref(), Float::Under(4.0))
            }
        });
        ends(ui, 1, |ui| small(ui, Icon::SettingsAlt, "Font settings", c.is_open(Pop::FontSettings), open(c, Pop::FontSettings)));
        if c.is_open(Pop::FontSettings) {
            ui.popover("sources", Float::BesideLeft(18.0), bx().w(272.0), CLOSE, |ui| super::shop::settings(ui, c.k));
        }
    });
    line(ui, "weight", |ui| {
        named(ui, "Font weight", |ui| {
            let shown = s.weight.map_or(t("Mixed").into(), weight_name);
            choice(ui, c, &shown, Pop::Weight, || {
                let f = s.family.as_deref().and_then(|f| c.k.design.fonts.of(f));
                // What is not known here may well be on the canvas: all are proposed.
                let has = |w: u16| f.is_none_or(|f| if f.any_weight { f.weights[0] <= w && w <= f.weights[1] } else { f.weights.contains(&w) });
                WEIGHTS.iter().filter(|w| has(w.0) || s.weight == Some(w.0 as f32)).map(|w| Item::new(t(w.1), act(Act::FontWeight(w.0 as f32))).on(s.weight == Some(w.0 as f32))).collect()
            })
        });
        named(ui, "Font size", |ui| number(ui, c, Prop::FontSize, Look::default()))
    });
    line(ui, "line", |ui| {
        named(ui, "Line height", |ui| {
            let unit = s.line.map(|l| l.1);
            let auto = unit == Some(Measure::Auto);
            let look = Look { prose: auto, unit: if unit == Some(Measure::Percent) { "%" } else { "" }, ..with(Icon::LineHeight) };
            number_menu(ui, c, Prop::LineHeight, auto.then(|| t("Auto").into()), look, Pop::Line, || {
                let name = |m: Measure| match m {
                    Measure::Auto => "Auto",
                    Measure::Pixels => "Pixels",
                    Measure::Percent => "Percent",
                };
                one_of(&[Measure::Auto, Measure::Pixels, Measure::Percent], unit, name, Act::LineUnit)
            })
        });
        named(ui, "Letter spacing", |ui| {
            let unit = s.spacing.map(|l| l.1);
            let look = Look { unit: if unit == Some(Measure::Percent) { "%" } else { "px" }, ..with(Icon::Spacing) };
            number_menu(ui, c, Prop::Spacing, None, look, Pop::Spacing, || one_of(&[Measure::Pixels, Measure::Percent], unit, |m| if m == Measure::Percent { "Percent" } else { "Pixels" }, Act::SpacingUnit))
        })
    });
    line(ui, "format", |ui| {
        named(ui, "Text formatting", |ui| {
            group(ui, "format", |ui| {
                in_group(ui, Icon::Bold, "Bold", s.weight.is_some_and(|w| w >= 600.0), act(Act::Bold));
                in_group(ui, Icon::Italic, "Italic", s.italic == Some(true), act(Act::Italic));
                in_group(ui, Icon::Underline, "Underline", s.underline == Some(true), act(Act::Underline));
                in_group(ui, Icon::Strike, "Strikethrough", s.strike == Some(true), act(Act::Strike))
            })
        });
        named(ui, "Text case", |ui| choice(ui, c, t(s.case.map_or("Mixed", Case::name)), Pop::Case, || one_of(&Case::ALL, s.case, Case::name, Act::Case)))
    })
}
/// How the lines stand.
fn lines<'a>(ui: &mut U<'a>, c: Cards<'a>) {
    let s = c.s;
    line(ui, "align", |ui| {
        // A style says nothing of where the lines stand.
        if c.style {
            ui.text(t("Text settings"), kalka_ui::txt(13.0).fill());
        } else {
            ui.row("across", bx().share(4.0), |ui| {
                ui.segments("in", |ui| {
                    for (i, icon, tip) in [(0, Icon::LinesLeft, "Align left"), (1, Icon::TextCenter, "Align center"), (2, Icon::LinesRight, "Align right"), (3, Icon::TextJustify, "Justify")] {
                        ui.icon_segment(tip, icon, s.across == Some(i), act(Act::Across(i))).tip(t(tip), "");
                    }
                });
            });
            ui.row("down", bx().share(3.0), |ui| {
                ui.segments("in", |ui| {
                    for (i, icon, tip) in [(0, Icon::LinesTop, "Align top"), (1, Icon::LinesMiddle, "Align middle"), (2, Icon::LinesBottom, "Align bottom")] {
                        ui.icon_segment(tip, icon, s.down == Some(i), act(Act::Down(i))).tip(t(tip), "");
                    }
                });
            });
        }
        ends(ui, 1, |ui| small(ui, Icon::Sliders, "Text settings", c.is_open(Pop::Text), open(c, Pop::Text)));
        if c.is_open(Pop::Text) {
            ui.popover("settings", Float::BesideLeft(18.0), bx().w(320.0).pad(12.0).gap(8.0), CLOSE, |ui| settings(ui, c));
        }
    })
}

fn settings(ui: &mut U, c: Cards) {
    let s = c.s;
    across(ui, "Paragraph spacing", |ui| number(ui, c, Prop::Paragraph(0), Look { unit: "px", ..with(Icon::ParaGap) }));
    across(ui, "Paragraph indent", |ui| number(ui, c, Prop::Paragraph(1), Look { unit: "px", ..with(Icon::Indent) }));
    // A style says nothing of what the lines are.
    if !c.style {
        across(ui, "List", |ui| {
            let e = &c.k.now().edit;
            let now = [List::Bullets, List::Numbers].into_iter().find(|l| e.is_list(*l));
            group(ui, "kinds", |ui| {
                in_group(ui, Icon::Minus, "None", now.is_none(), msg(Msg::Lines(None)));
                in_group(ui, Icon::Bullets, "Bulleted list", now == Some(List::Bullets), msg(Msg::Lines(Some(List::Bullets))));
                in_group(ui, Icon::Numbers, "Numbered list", now == Some(List::Numbers), msg(Msg::Lines(Some(List::Numbers))))
            })
        })
    }
    across(ui, "List spacing", |ui| number(ui, c, Prop::Paragraph(2), Look { unit: "px", ..with(Icon::ParaGap) }));
    across(ui, "Direction", |ui| {
        let name = |d: Option<bool>| match d {
            None => "Auto",
            Some(false) => "Left to right",
            Some(true) => "Right to left",
        };
        choice_in(ui, c, t(s.direction.map_or("Mixed", name)), Inner::Direction, || one_of(&[None, Some(false), Some(true)], s.direction, name, Act::Direction))
    });
    across(ui, "Truncation", |ui| {
        let on = s.lines.map(|l| l > 0);
        let name = |on: bool| if on { "Ending" } else { "Off" };
        choice_in(ui, c, t(on.map_or("Mixed", name)), Inner::Truncation, || one_of(&[false, true], on, name, Act::Truncate))
    });
    if s.lines.is_some_and(|l| l > 0) {
        across(ui, "Maximum lines", |ui| number(ui, c, Prop::Lines, Look::default()))
    }
    ui.hline();
    for (i, (_, name)) in FEATURES.into_iter().enumerate() {
        switch(ui, name, s.features[i] == Some(true), act(Act::Feature(i)))
    }
}
