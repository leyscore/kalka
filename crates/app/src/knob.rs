// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A padding or a gap typed on the canvas, where it was clicked twice.
use crate::{Kalka, Pop};
use kalka_edit::Knob;
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Key, Mods, Ui, bx, txt};

#[derive(Default)]
pub struct State {
    typed: String,
    /// In the window.
    at: (f32, f32),
}
impl State {
    pub fn new(k: &Kalka, n: Knob, at: (f32, f32)) -> State {
        let t = k.now();
        let now = t.canvas.as_ref().and_then(|c| t.edit.knob_value(c, n)).unwrap_or(0.0);
        State { typed: format!("{}", (now * 100.0).round() / 100.0), at }
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Typed(String),
    Apply,
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Typed(s) => k.knob.typed = s,
        Msg::Apply => {
            let to = k.knob.typed.trim().trim_end_matches("px").trim().replace(',', ".").parse().ok().filter(|v: &f32| v.is_finite() && *v >= 0.0);
            if let (Some(Pop::Knob(n)), Some(to)) = (k.pop, to) {
                k.now_mut().edit.set_knob(n, to)
            }
            k.pop = None
        }
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(Pop::Knob(n)) = k.pop else { return };
    let row = k.now().edit.one().is_some_and(|i| kalka_edit::flow_of(&k.now().edit.doc, i) == kalka_edit::Flow::Row);
    let icon = match n {
        Knob::Padding(0) => Icon::PadTop,
        Knob::Padding(1) => Icon::PadRight,
        Knob::Padding(2) => Icon::PadBottom,
        Knob::Padding(_) => Icon::PadLeft,
        _ if row => Icon::GapH,
        _ => Icon::GapV,
    };
    let (x, y) = k.knob.at;
    ui.popover("knob", Float::Window(x + 14.0, y - 50.0), bx().w(88.0).pad(4.0), crate::Msg::Pop(None), |ui| {
        ui.row("box", bx().fill_w().h(28.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.icon(icon, 14.0, INK_MUTED);
            ui.field("f", &k.knob.typed, Field::new(txt(13.0)).at(bx().fill()).auto()).on_text(|s| crate::Msg::Knob(Msg::Typed(s))).on_key(Key::Enter, Mods::NONE, crate::Msg::Knob(Msg::Apply));
        });
    });
}
