// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the panels of components are made of.
use super::{Change, Msg, Pick};
use crate::shell::Pop;
use crate::{Kalka, t};
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Item, Key, Mods, Ui, bx, txt};

pub type U<'a> = Ui<'a, crate::Msg>;
pub const CLOSE: crate::Msg = crate::Msg::Pop(None);

pub fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Parts(m)
}
pub fn change(c: Change) -> crate::Msg {
    msg(Msg::Change(c))
}
pub fn is_open(k: &Kalka, p: Pick) -> bool {
    k.pop == Some(Pop::Parts(p))
}
/// Opens what a button is for, or closes it.
pub fn open(k: &Kalka, p: Pick) -> crate::Msg {
    crate::Msg::Pop((!is_open(k, p)).then_some(Pop::Parts(p)))
}
/// The strong button of a window, or its shape while it can do nothing.
pub fn button(ui: &mut U, key: &str, name: &str, can: bool, m: crate::Msg) {
    if can {
        ui.text_button(key, name, true, m);
        return;
    }
    ui.row(key, bx().h(30.0).center().pad_xy(12.0, 0.0).round(8.0).bg(FIELD), |ui| {
        ui.text(name, txt(13.0).medium().color(INK_OFF));
    });
}
pub fn small(ui: &mut U, icon: Icon, tip: &'static str, m: crate::Msg) {
    ui.small_button(tip, icon, false, m).tip(t(tip), "");
}
/// A small button with a menu under it.
pub fn small_menu(ui: &mut U, k: &Kalka, icon: Icon, tip: &'static str, p: Pick, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.stack(tip, bx().size(24.0, 24.0), |ui| {
        let on = is_open(k, p);
        ui.small_button("button", icon, on, open(k, p)).tip(t(tip), "");
        if on {
            ui.menu("menu", Float::UnderRight(4.0), 200.0, items(), CLOSE)
        }
    });
}
/// A field that opens a menu.
pub fn choice(ui: &mut U, k: &Kalka, p: Pick, shown: &str, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.stack(("choice", p), bx().fill_w().h(28.0), |ui| {
        ui.choice("v", shown, open(k, p));
        if is_open(k, p) {
            ui.menu("menu", Float::Under(4.0), 160.0, items(), CLOSE)
        }
    });
}
/// A name before a control, in a column of its own.
pub fn named<'a>(ui: &mut U<'a>, key: impl std::hash::Hash, name: &str, body: impl FnOnce(&mut U<'a>)) {
    ui.row(key, bx().fill_w().h(28.0).mid().gap(8.0), |ui| {
        ui.row("name", bx().w(84.0), |ui| {
            ui.text(name, txt(13.0).color(INK_MUTED).fill());
        });
        ui.row("control", bx().fill_w().h(28.0).mid(), body);
    });
}
/// The field that looks for a component; `down` goes to the first of them.
pub fn finder(ui: &mut U, now: &str, said: impl Fn(String) -> crate::Msg + 'static, down: Option<crate::Msg>) {
    ui.row("box", bx().fill_w().h(28.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.icon(Icon::Search, 14.0, INK_FAINT);
        let none = said(String::new());
        let mut f = ui.field("words", now, Field::new(txt(13.0)).hint(t("Find a component")).at(bx().fill())).on_text(said).on_key(Key::Esc, Mods::NONE, none);
        if let Some(m) = down {
            f = f.on_key(Key::Down, Mods::NONE, m.clone()).on_key(Key::Enter, Mods::NONE, m)
        }
        _ = f
    });
}
/// As pictures, or as a list.
pub fn shape(ui: &mut U, grid: bool) {
    ui.row("shape", bx().w(60.0).h(28.0).gap(2.0).pad(2.0).round(6.0).bg(SEGMENT), |ui| {
        ui.icon_segment("grid", Icon::Grid, grid, msg(Msg::Grid(true))).tip(t("Pictures"), "");
        ui.icon_segment("list", Icon::List, !grid, msg(Msg::Grid(false))).tip(t("List"), "");
    });
}
pub fn note(ui: &mut U, words: &str) {
    ui.text(words, txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
}
/// The top of a popover: its name, and its cross.
pub fn popover_head(ui: &mut U, words: &str, more: impl FnOnce(&mut U)) {
    ui.row("title", bx().fill_w().h(40.0).mid().pads(14.0, 0.0, 9.0, 0.0), |ui| {
        ui.text(words, kalka_ui::title().fill());
        more(ui);
        ui.small_button("close", Icon::Close, false, CLOSE).tip(t("Close"), "Esc");
    });
}
