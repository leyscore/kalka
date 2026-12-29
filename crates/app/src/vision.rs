// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The canvas as someone color-blind sees it, and the line at its top that says so.
use crate::commands::item;
use crate::shell::Pop;
use crate::{Command, Kalka, Msg, bell, t};
use kalka_gfx::Vision;
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Painter, Rect, Ui, bx, txt};

/// The most common first.
const WAYS: [(Vision, &str); 4] = [
    (Vision::NoGreen, "Without green (deuteranopia)"),
    (Vision::NoRed, "Without red (protanopia)"),
    (Vision::NoBlue, "Without blue (tritanopia)"),
    (Vision::NoColor, "Without color (achromatopsia)"),
];

/// Draws the design in the colours chosen. Its own are back while the dropper takes one.
pub fn through(k: &Kalka, p: &mut Painter, draw: impl FnOnce(&mut Painter)) {
    if k.design.dropper.is_none() {
        p.scene.vision = k.vision
    }
    draw(p);
    p.scene.vision = Vision::Whole
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, Msg>, stage: Rect) {
    let Some((_, words)) = WAYS.iter().find(|w| w.0 == k.vision) else { return };
    let words = t(words);
    let (mid, top, _) = bell::place(k, ui.window());
    let top = top + crate::design::lacks::high(k) + bell::under(k, ui, "vision", &[bell::now(k), k.files.said()]);
    let a = bell::enters(ui, "vision", true);
    let look = txt(13.0).medium();
    let wide = ui.width(words, look).ceil() + 1.0 + 98.0;
    let wide = ui.ease("vision-wide", wide, 0.22);
    ui.row("vision", bell::ground(a).w(wide).mid().pads(12.0, 0.0, 6.0, 0.0).float(Float::At((mid - stage.x - wide / 2.0).round(), bell::slides(top - stage.y, a))), |ui| {
        ui.row("way", bx().fill().fill_h().mid().gap(8.0), |ui| {
            ui.icon(Icon::Eye, 16.0, INK_MUTED);
            ui.text(words, look.fill());
            ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
        })
        .on_press(|_| Msg::Pop(Some(Pop::Vision)))
        .tip(t("Color blindness"), "");
        ui.space(6.0);
        ui.row("x", bx().size(24.0, 24.0).center().round(12.0).hover(FIELD), |ui| {
            ui.icon(Icon::Close, 12.0, INK_MUTED);
        })
        .on_click(Msg::Do(Command::See(Vision::Whole)))
        .tip(t("Show all colors"), "");
    })
    // A press here is not one on the canvas under it.
    .on_pointer(|_| None);
    if k.pop == Some(Pop::Vision) {
        let ways = WAYS.iter().map(|w| item(k, Command::See(w.0))).collect();
        ui.menu("ways", Float::At((mid - stage.x - wide / 2.0).round(), top - stage.y + 48.0), wide.max(250.0), ways, Msg::Pop(None))
    }
}
