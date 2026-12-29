// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the pages are made of: parts, rows, ways to choose from, and the buttons at the end of a row.
use crate::{Kalka, Msg, shell::Pop, t};
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Ink, Item, On, Ui, bx, txt};
use std::hash::Hash;

/// How wide the panel beside a page is, and what it holds.
pub const BESIDE: f32 = 400.0;
pub const INNER: f32 = BESIDE - 40.0;
/// The panel beside a page, for what takes more than two fields: the list it is about stays there.
pub fn side<'a>(ui: &mut Ui<'a, Msg>, name: &'static str, close: Msg, body: impl FnOnce(&mut Ui<'a, Msg>)) {
    ui.vline();
    ui.col("beside", bx().w(BESIDE).fill_h().scroll().bg(PANEL).rounds([0.0, 11.0, 11.0, 0.0]), |ui| {
        ui.dialog_head(t(name), "", close.clone());
        ui.col("in", bx().fill_w().gap(16.0).pads(20.0, 0.0, 20.0, 20.0), body);
    })
    .on_key(kalka_ui::Key::Esc, kalka_ui::Mods::NONE, close);
}

/// The same with a line held at its bottom, under a name that is said already.
pub fn side_and<'a>(ui: &mut Ui<'a, Msg>, name: &str, close: Msg, foot: impl FnOnce(&mut Ui<'a, Msg>), body: impl FnOnce(&mut Ui<'a, Msg>)) {
    ui.vline();
    ui.col("beside", bx().w(BESIDE).fill_h().bg(PANEL).rounds([0.0, 11.0, 11.0, 0.0]), |ui| {
        ui.dialog_head(name, "", close.clone());
        ui.col("in", bx().fill().scroll().gap(16.0).pads(20.0, 0.0, 20.0, 20.0), body);
        ui.hline();
        ui.row("foot", bx().fill_w().h(52.0).mid().gap(16.0).pad_xy(20.0, 0.0), foot);
    })
    .on_key(kalka_ui::Key::Esc, kalka_ui::Mods::NONE, close);
}

/// A part of a page: its name, what it is about, then its rows. Neither a card nor a line holds them: the room
/// between two parts does. Everything stands on the same line, and the ground of a row hangs out around it.
pub fn part<'a>(ui: &mut Ui<'a, Msg>, title: &'static str, about: &'static str, body: impl FnOnce(&mut Ui<'a, Msg>)) {
    part_with(ui, title, about, |_| {}, body)
}
/// The same with something at the end of its name, such as what adds to it.
pub fn part_with<'a>(ui: &mut Ui<'a, Msg>, title: &'static str, about: &'static str, end: impl FnOnce(&mut Ui<'a, Msg>), body: impl FnOnce(&mut Ui<'a, Msg>)) {
    ui.col(title, bx().fill_w().gap(8.0).pads(0.0, 0.0, 0.0, 36.0), |ui| {
        ui.row("head", bx().fill_w().gap(16.0).pads(0.0, 0.0, HANGS, 0.0), |ui| {
            super::links::title(ui, title, about);
            end(ui)
        });
        ui.col("body", bx().fill_w(), body);
    });
}
/// How far the ground of a row goes around its words.
pub const HANGS: f32 = 8.0;

/// What most people never change, folded at the end of a page.
pub fn fold<'a>(ui: &mut Ui<'a, Msg>, k: &Kalka, body: impl FnOnce(&mut Ui<'a, Msg>)) {
    let open = k.settings.advanced;
    ui.col("advanced", bx().fill_w().gap(8.0), |ui| {
        ui.row("more", bx().h(32.0).mid().gap(8.0).pads(HANGS, 0.0, 12.0, 0.0).round(8.0).hover(HOVER), |ui| {
            ui.fold_mark(open, 12.0, INK_MUTED);
            ui.text(t("Advanced settings"), txt(14.0).medium());
        })
        .on_click(super::msg(super::Msg::Advanced));
        if open {
            ui.col("body", bx().fill_w(), body);
        }
    });
}

/// The face of an agent: 0 for Pebble, whom the person talks to, then those it calls. Grey when it is not there.
pub fn creature(ui: &mut Ui<'_, Msg>, who: usize, side: f32, there: bool) {
    use crate::{agent::crew, person};
    ui.paint(("creature", who), bx().size(side, side), move |p, r| person::paint_creature(p, r, crew::name(who), if there { crew::color(who) } else { INK_OFF.fade(0.5) }));
}
/// The same on a round ground of its colour, for one that stands in a row of logos.
pub fn agent_face(ui: &mut Ui<'_, Msg>, who: usize, side: f32) {
    use crate::{agent::crew, person};
    person::face(ui, crew::name(who), crew::color(who), side)
}

/// How wide each is when as many as `most` stand on a line, fewer where they would be under `least`.
pub fn column(wide: f32, most: f32, least: f32) -> f32 {
    let n = ((wide + GAP) / (least + GAP)).floor().clamp(1.0, most);
    ((wide - GAP * (n - 1.0)) / n).floor()
}
const GAP: f32 = 8.0;
/// Things side by side, on as many lines as it takes.
pub fn grid<'a>(ui: &mut Ui<'a, Msg>, body: impl FnOnce(&mut Ui<'a, Msg>)) {
    ui.row("grid", bx().fill_w().wrap(GAP).gap(GAP).pad_xy(HANGS, 0.0), body);
}
/// One of the few ways something can be, all of them in sight: a drawing, its name, what it means.
#[allow(clippy::too_many_arguments)]
pub fn way<'a>(ui: &mut Ui<'a, Msg>, w: f32, h: f32, on: bool, drawing: impl FnOnce(&mut Ui<'a, Msg>), name: &'static str, about: &'static str, m: super::Msg) {
    let b = bx().size(w, h).pad(14.0).round(12.0);
    ui.col(name, if on { b.bg(ACCENT_SOFT) } else { b.bg(FIELD).hover(FIELD_HOVER) }, |ui| {
        ui.row("drawing", bx().fill_w().h(24.0).mid().gap(4.0), drawing);
        ui.space(10.0);
        ui.text(t(name), txt(14.0).medium().line(20.0).fill());
        ui.text(t(about), txt(13.0).color(if on { INK_LABEL } else { INK_MUTED }).line(18.0).wrap().fill());
    })
    .on_click(super::msg(m));
}

pub fn card<'a>(ui: &mut Ui<'a, Msg>, key: impl Hash, body: impl FnOnce(&mut Ui<'a, Msg>)) {
    ui.col(key, bx().fill_w().bg(CARD).border(LINE).round(12.0).pad(1.0), body);
}

/// A line of a part: what it sets, and what sets it at its end.
pub fn row<'a>(ui: &mut Ui<'a, Msg>, title: &'static str, about: &'static str, control: impl FnOnce(&mut Ui<'a, Msg>)) {
    row_of(ui, t(title), if about.is_empty() { "" } else { t(about) }, control)
}
/// The same, with words that are the person's, or that are said already.
pub fn row_of<'a>(ui: &mut Ui<'a, Msg>, title: &str, about: &str, control: impl FnOnce(&mut Ui<'a, Msg>)) {
    line(ui, false, title, about, control);
}
/// The same, pressed anywhere.
pub fn press<'a>(ui: &mut Ui<'a, Msg>, title: &str, about: &str, control: impl FnOnce(&mut Ui<'a, Msg>), m: Msg) {
    line(ui, true, title, about, control).on_click(m);
}
fn line<'u, 'a>(ui: &'u mut Ui<'a, Msg>, pressed: bool, title: &str, about: &str, control: impl FnOnce(&mut Ui<'a, Msg>)) -> On<'u, 'a, Msg> {
    let b = bx().fill_w().mid().gap(24.0).pad_xy(HANGS, 9.0).round(10.0);
    ui.row(title, if pressed { b.hover(HOVER) } else { b }, |ui| {
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(title, txt(14.0).medium().line(if about.is_empty() { 28.0 } else { 20.0 }).fill());
            if !about.is_empty() {
                ui.text(about, txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
            }
        });
        control(ui)
    })
}
/// A line with a switch; anywhere on it turns it.
pub fn switch(ui: &mut Ui<'_, Msg>, title: &'static str, about: &'static str, on: bool, m: super::Msg) {
    switch_of(ui, t(title), t(about), on, m)
}
pub fn switch_of(ui: &mut Ui<'_, Msg>, title: &str, about: &str, on: bool, m: super::Msg) {
    let m = super::msg(m);
    press(ui, title, about, |ui| _ = ui.toggle("switch", on, m.clone()), m.clone())
}

/// A button that opens its choices. `w`: 0 for as wide as its words.
pub fn drop<'a>(ui: &mut Ui<'a, Msg>, k: &Kalka, name: &'static str, shown: &str, w: f32, items: impl FnOnce() -> Vec<Item<Msg>>) {
    drop_down(ui, name, shown, w, |ui| {
        if k.pop == Some(Pop::Setting(name)) {
            ui.menu("menu", Float::UnderRight(4.0), w.max(160.0), items(), Msg::Pop(None))
        }
    })
    .on_click(super::pop(k, name));
}
/// The button alone, for choices that are more than a menu: `opens` puts them there.
pub fn drop_down<'u, 'a>(ui: &'u mut Ui<'a, Msg>, name: &'static str, shown: &str, w: f32, opens: impl FnOnce(&mut Ui<'a, Msg>)) -> On<'u, 'a, Msg> {
    let b = bx().h(28.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER);
    ui.row(name, if w > 0.0 { b.w(w) } else { b }, |ui| {
        ui.text(shown, if w > 0.0 { txt(13.0).fill() } else { txt(13.0) });
        ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
        opens(ui)
    })
}

/// A button that opens a few choices: what each is called, what it stands for, and what sets it.
pub fn choose<'a, T: PartialEq + Copy>(ui: &mut Ui<'a, Msg>, k: &Kalka, name: &'static str, now: T, all: &[(&'static str, T, fn(&mut kalka_prefs::Prefs))]) {
    let shown = all.iter().find(|c| c.1 == now).map_or("", |c| t(c.0));
    drop(ui, k, name, shown, 0.0, || all.iter().map(|c| Item::new(t(c.0), super::msg(super::Msg::Set(c.2))).on(c.1 == now)).collect())
}

/// A button with a line around it.
pub fn line_button<'u, 'a>(ui: &'u mut Ui<'a, Msg>, key: &str, words: &'static str, m: super::Msg) -> On<'u, 'a, Msg> {
    line_button_of(ui, key, t(words), m)
}
/// The same with words that are not in the lists, as a number.
pub fn line_button_of<'u, 'a>(ui: &'u mut Ui<'a, Msg>, key: &str, words: &str, m: super::Msg) -> On<'u, 'a, Msg> {
    ui.row(key, bx().h(28.0).center().pad_xy(9.0, 0.0).round(6.0).border(EDGE).hover(FIELD), |ui| {
        ui.text(words, txt(13.0).medium());
    })
    .on_click(super::msg(m))
}
/// The same with an icon.
pub fn icon_button(ui: &mut Ui<'_, Msg>, icon: Icon, words: &'static str, m: super::Msg) {
    ui.row(words, bx().h(32.0).mid().gap(8.0).pads(10.0, 0.0, 12.0, 0.0).round(6.0).border(EDGE).hover(FIELD), |ui| {
        ui.icon(icon, 14.0, INK);
        ui.text(t(words), txt(14.0).medium());
    })
    .on_click(super::msg(m));
}
/// Words that are pressed, with an icon. No ground: they start and end on the lines of what is around.
pub fn icon_word(ui: &mut Ui<'_, Msg>, icon: Icon, words: &'static str, ink: Ink, m: crate::Msg) {
    ui.row(words, bx().h(28.0).mid().gap(6.0), |ui| {
        let ink = if ui.hot() { ink.fade(0.7) } else { ink };
        ui.icon(icon, 14.0, ink);
        ui.text(t(words), txt(13.0).color(ink));
    })
    .on_click(m);
}
/// A field of a page, taller than those of the panels. `w`: 0 for all there is. Says what is typed at each
/// letter, or only once it is done.
pub fn field<'u, 'a>(ui: &'u mut Ui<'a, Msg>, key: &str, value: &str, f: Field, w: f32, say: impl Fn(String) -> super::Msg + 'static, typing: bool) -> On<'u, 'a, Msg> {
    let b = bx().h(32.0).mid().pad_xy(12.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER);
    ui.row(key, if w > 0.0 { b.w(w) } else { b.fill_w() }, |ui| {
        let f = ui.field("f", value, f);
        if typing { f.on_text(move |s| super::msg(say(s))) } else { f.on_commit(move |s| super::msg(say(s))) };
    })
}
/// What is written in the field of a page.
pub fn hint(words: impl Into<String>) -> Field {
    Field::new(txt(14.0)).hint(words)
}
