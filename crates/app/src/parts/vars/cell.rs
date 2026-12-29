// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What opens on a value: the value itself, and the variables it can be. And on a name: everything about
//! a variable.
use super::super::bits::*;
use super::super::tint;
use super::page::{deal, is, say_it, tray};
use super::*;
use crate::design::swatch;
use kalka_style::Fill;
use kalka_ui::theme::*;
use kalka_ui::{Edit, Field, Float, Key, Look, Mods, bx, txt};

pub(super) fn view(k: &Kalka, ui: &mut U, c: &Collection, i: usize, m: usize) {
    let s = &k.parts.vars;
    let v = &c.variables[i];
    let css = c.value(v, m);
    let link = s.linked(css);
    let end = s.worth(s.shown(), v, m);
    ui.col("value", bx().fill_w().gap(8.0).pad(10.0), |ui| {
        if v.kind == VariableKind::Color {
            tint::view(ui, s.tint, Rgba::parse(end).unwrap_or(Rgba::BLACK), move |what, at, last| say_it(Msg::Tint(i, m, what, at, last)))
        }
        if v.kind == VariableKind::Flag {
            named(ui, "flag", t("Value"), |ui| {
                ui.toggle("on", end == "true", deal(Deal::Set(i, m, (end != "true").to_string())));
            });
        } else {
            let shown = told(v.kind, end);
            let was = shown.clone();
            let number = number_of(end);
            ui.row("typed", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                let set = move |to: String| if to == was { CLOSE } else { deal(Deal::Set(i, m, to)) };
                let step = move |by: f64| match number {
                    Some((n, _)) => deal(Deal::Set(i, m, kalka_style::value::show((n + by) as f32, 3))),
                    None => msg(super::super::Msg::Typing),
                };
                let f = Field::new(txt(13.0)).select_all().hint(t("Value")).at(bx().fill());
                let f = if v.kind == VariableKind::Color { f } else { f.auto() };
                let f = ui.field("v", &shown, f).on_commit(set);
                if v.kind == VariableKind::Number {
                    f.on_key(Key::Up, Mods::NONE, step(1.0)).on_key(Key::Down, Mods::NONE, step(-1.0));
                }
            });
        }
        if let Some(to) = link {
            ui.row("linked", bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
                ui.text(say("Follows {0}", &[&to.name]), txt(12.0).color(INK_MUTED).fill());
                let end = told(v.kind, end);
                small(ui, Icon::Unlink, "Unlink", deal(Deal::Set(i, m, end)))
            });
        }
    });
    let q = s.seek.trim().to_lowercase();
    let mut all: Vec<(usize, usize)> = vec![];
    for (a, k) in s.all.collections.iter().enumerate() {
        all.extend(k.variables.iter().enumerate().filter(|(_, o)| o.kind == v.kind && o.id != v.id && (q.is_empty() || o.name.to_lowercase().contains(&q))).map(|(b, _)| (a, b)))
    }
    if all.is_empty() && q.is_empty() {
        return;
    }
    ui.hline();
    ui.row("find", bx().fill_w().h(36.0).mid().gap(6.0).pad_xy(12.0, 0.0), |ui| {
        ui.icon(Icon::Search, 14.0, INK_FAINT);
        ui.field("words", &s.seek, Field::new(txt(13.0)).hint(t("Follow another variable")).at(bx().fill())).on_text(|w| say_it(Msg::Seek(w))).on_key(Key::Esc, Mods::NONE, CLOSE);
    });
    let high = (all.len() as f32 * 30.0).min(180.0) + 6.0;
    ui.list("all", bx().fill_w().h(high).pads(6.0, 0.0, 6.0, 6.0), all.len(), 30.0, None, |ui, at| {
        let (a, b) = all[at];
        let o = &s.all.collections[a].variables[b];
        let on = link.is_some_and(|l| l.id == o.id);
        ui.row(("to", &o.id), bx().fill_w().h(30.0).mid().gap(8.0).pad_xy(8.0, 0.0).round(6.0).bg(if on { FIELD } else { Ink::CLEAR }).hover(MENU_HOVER), |ui| {
            let end = s.worth(a, o, s.all.collections[a].default_mode);
            match Rgba::parse(end).filter(|_| v.kind == VariableKind::Color) {
                Some(color) => ui.paint("square", bx().size(16.0, 16.0), move |p, r| swatch::swatch(p, r, 4.0, &Fill::solid(color))),
                None => ui.icon(icon_of(v.kind), 14.0, INK_MUTED),
            };
            ui.text(o.name.clone(), txt(13.0).fill());
            if v.kind != VariableKind::Color {
                ui.text(told(v.kind, end), txt(12.0).color(INK_FAINT));
            }
        })
        .on_click(deal(Deal::Link(i, m, o.id.clone())));
    });
}

/// The fields a kind of variable can be kept for, by their official names.
fn scopes(k: VariableKind) -> &'static [(&'static str, &'static str)] {
    match k {
        VariableKind::Color => &[("FRAME_FILL", "Fill of frames"), ("SHAPE_FILL", "Fill of shapes"), ("TEXT_FILL", "Color of texts"), ("STROKE_COLOR", "Strokes"), ("EFFECT_COLOR", "Effects")],
        VariableKind::Number => &[
            ("WIDTH_HEIGHT", "Width and height"),
            ("GAP", "Gaps and paddings"),
            ("CORNER_RADIUS", "Corners"),
            ("STROKE_FLOAT", "Strokes"),
            ("OPACITY", "Opacity"),
            ("EFFECT_FLOAT", "Effects"),
            ("FONT_SIZE", "Font size"),
            ("FONT_WEIGHT", "Font weight"),
            ("LINE_HEIGHT", "Line height"),
            ("LETTER_SPACING", "Letter spacing"),
        ],
        VariableKind::Text => &[("TEXT_CONTENT", "Words of texts"), ("FONT_FAMILY", "Font"), ("FONT_STYLE", "Font style")],
        VariableKind::Flag => &[],
    }
}

pub(super) fn card(k: &Kalka, ui: &mut U, c: &Collection, i: usize) {
    let s = &k.parts.vars;
    let v = &c.variables[i];
    popover_head(ui, t(kind_name(v.kind)), |ui| {
        small(ui, Icon::Trash, "Delete the variable", deal(Deal::Drop(i)))
    });
    ui.col("card", bx().fill_w().gap(6.0).pads(14.0, 0.0, 14.0, 14.0), |ui| {
        let line = |ui: &mut U, name: &'static str, now: &str, to: fn(usize, String) -> Deal| {
            named(ui, name, t(name), |ui| {
                let was = now.to_string();
                ui.value("v", now, Look { prose: true, auto: name == "Name", ..Look::default() }, move |e| match e {
                    Edit::Done(s) if s != was => deal(to(i, s)),
                    _ => msg(super::super::Msg::Typing),
                });
            })
        };
        line(ui, "Name", &v.name, Deal::Rename);
        line(ui, "CSS name", &v.prop, Deal::Property);
        ui.text(t("Description"), txt(13.0).line(24.0).color(INK_MUTED));
        ui.col("said", bx().fill_w().pad_xy(10.0, 5.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            let was = v.description.clone();
            let f = Field::new(txt(13.0).line(18.0)).multi().hint(t("What it is for")).at(bx().fill_w().min_h(18.0));
            ui.field("words", &v.description, f).on_commit(move |s| if s == was { msg(super::super::Msg::Typing) } else { deal(Deal::Describe(i, s)) });
        });
        let known = scopes(v.kind);
        if !known.is_empty() {
            let picked: Vec<&str> = known.iter().filter(|x| v.scopes.iter().any(|s| s == x.0)).map(|x| t(x.1)).collect();
            let shown = match picked[..] {
                [] => t("Everywhere").to_string(),
                [one] => one.to_string(),
                _ => say("{0} places", &[&picked.len()]),
            };
            named(ui, "scopes", t("Offered for"), |ui| {
                ui.stack("in", bx().fill_w().h(28.0), |ui| {
                    ui.choice("v", &shown, tray(k, Tray::Scopes(i)));
                });
            });
        }
        ui.check("hide", t("Hide when publishing"), v.hidden, deal(Deal::Hide(i)));
        let n = s.all.users(&v.id).len();
        if n > 0 {
            note(ui, &if n == 1 { t("1 variable follows it").to_string() } else { say("{0} variables follow it", &[&n]) })
        }
    });
}
/// The fields one variable is for, ticked one by one.
pub(super) fn places(k: &Kalka, ui: &mut U, c: &Collection, i: usize) {
    if !is(k, Tray::Scopes(i)) {
        return;
    }
    let v = &c.variables[i];
    ui.popover("places", Float::Under(2.0), bx().w(260.0), CLOSE, |ui| {
        popover_head(ui, t("Offered for"), |_| {});
        ui.col("all", bx().fill_w().gap(4.0).pads(14.0, 0.0, 14.0, 12.0), |ui| {
            for (name, words) in scopes(v.kind) {
                ui.check(name, t(words), v.scopes.iter().any(|s| s == name), deal(Deal::Scope(i, name)));
            }
            note(ui, t("With none ticked, it is offered everywhere."))
        });
    });
}
