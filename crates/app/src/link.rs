// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The address some words open: typed in a sheet against them, for the words chosen or the selected texts.
use crate::{Kalka, Pop, spot, t};
use kalka_edit::address_of;
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Key, Mods, Press, Ui, bx, txt};

#[derive(Default)]
pub struct State {
    typed: String,
    changed: bool,
    /// The words open something already.
    has: bool,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Typed(String),
    Apply,
    Remove,
}

pub fn open(k: &mut Kalka) {
    let now = k.now().edit.link();
    k.link = State { has: now.is_some(), changed: false, typed: now.unwrap_or_default() };
    k.pop = Some(Pop::Link)
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Typed(s) => (k.link.typed, k.link.changed) = (s, true),
        Msg::Apply => {
            if let Some(to) = address_of(&k.link.typed) {
                k.now_mut().edit.set_link(Some(&to));
                k.pop = None
            }
        }
        Msg::Remove => {
            k.now_mut().edit.set_link(None);
            k.pop = None
        }
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let msg = crate::Msg::Link;
    let s = &k.link;
    let ready = address_of(&s.typed).is_some();
    let close = crate::Msg::Pop(None);
    // An address that was typed is not lost by a press beside it.
    let beside = if !s.changed { Some(close.clone()) } else { ready.then(|| msg(Msg::Apply)) };
    spot::view(k, ui, t(if s.has { "Edit link" } else { "Create link" }), (360.0, 80.0), close, beside, |ui| {
        ui.row("to", bx().fill_w().h(30.0).mid().gap(8.0), |ui| {
            ui.row("box", bx().fill().mid().pad_xy(10.0, 0.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.field("f", &s.typed, Field::new(txt(13.0)).hint("https://example.com").at(bx().fill()).auto()).on_text(move |s| msg(Msg::Typed(s))).on_key(Key::Enter, Mods::NONE, msg(Msg::Apply));
            });
            if s.has {
                ui.icon_button("off", Icon::Unlink, 30.0, false, msg(Msg::Remove)).tip(t("Remove link"), "");
            }
            ui.press("yes", Press::new(t("Apply"), msg(Msg::Apply)).strong().off((!ready).then(|| t("Enter a web, mail or phone address."))));
        });
        if !ready && !s.typed.trim().is_empty() {
            ui.text(t("Enter a web, mail or phone address."), txt(12.0).color(INK_MUTED));
        }
    });
}
