// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A small sheet against what is selected, without a veil: for one or two fields whose effect is on the canvas.
use crate::shell::Spots;
use crate::{Kalka, Msg};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Key, Mods, Ui, bx, sheet, txt};

/// From the selection, whose size is written under it.
const GAP: f32 = 36.0;
/// From the edges of the canvas and its rulers.
const EDGE_GAP: f32 = 12.0;
const RULER: f32 = 24.0;

/// Where a sheet of this size goes: under the selection, else over it, always where it is seen. Without a
/// selection, over the tools.
fn place(k: &Kalka, window: (f32, f32), w: f32, h: f32) -> Float {
    let stage = Spots::of(k, window).stage;
    let sight = k.now().panes.sight(stage);
    let foot = crate::tool_bar::foot(k, stage);
    let e = &k.now().edit;
    let on = k.now().canvas.as_ref().and_then(|c| e.bounds(c)).map(|b| e.camera.rect_to_view(b));
    let (mid, y) = match on {
        Some(b) => (b.x + b.w / 2.0, if b.bottom() + GAP + h <= sight.h - foot { b.bottom() + GAP } else { b.y - GAP - h }),
        None => (sight.w / 2.0, sight.h),
    };
    let least = EDGE_GAP + RULER;
    let x = (mid - w / 2.0).clamp(least, (sight.w - w - EDGE_GAP).max(least));
    let y = y.clamp(least, (sight.h - foot - h).max(least));
    Float::Window((sight.x + x).round(), (sight.y + y).round())
}

/// The sheet. `size` is how wide it is and about how high; `beside` is what a press elsewhere does, which must
/// not lose what was typed.
pub fn view<'a>(k: &Kalka, ui: &mut Ui<'a, Msg>, name: &'static str, size: (f32, f32), close: Msg, beside: Option<Msg>, body: impl FnOnce(&mut Ui<'a, Msg>)) {
    let at = place(k, ui.window(), size.0, size.1);
    let on = ui.col(name, sheet().w(size.0).round(12.0).float(at).level(12), |ui| {
        ui.row("head", bx().fill_w().h(36.0).mid().pads(14.0, 4.0, 8.0, 0.0), |ui| {
            ui.text(name, txt(13.0).medium().color(INK_LABEL).fill());
            ui.small_button("close", Icon::Close, false, close.clone());
        });
        ui.col("in", bx().fill_w().gap(10.0).pads(12.0, 4.0, 12.0, 12.0), body);
    });
    let on = on.on_key(Key::Esc, Mods::NONE, close);
    if let Some(m) = beside {
        on.on_outside(m);
    }
}
