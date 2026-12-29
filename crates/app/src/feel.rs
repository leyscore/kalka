// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The small motions of a field one asks an agent in, on Home and in the chat: how it makes room, how what
//! is put in it lands, how a message leaves. Where nothing is to move, each is at its end at once.
use kalka_gfx::{Line, Rect, Soft};
use kalka_ui::theme::*;
use kalka_ui::{Bx, Icon, Ink, On, Painter, Ui, bx};
use std::hash::Hash;

/// The one curve of the app: quick at first, soft at its end.
pub(crate) fn soft(t: f32) -> f32 {
    1.0 - (1.0 - t.clamp(0.0, 1.0)).powi(3)
}
/// From 0 to 1 since this was first declared, over `takes` seconds after `wait`.
pub(crate) fn comes<M: Clone + 'static>(ui: &mut Ui<'_, M>, key: impl Hash, wait: f32, takes: f32) -> f32 {
    let t = ui.since(key).map_or(1.0, |s| ((s - wait) / takes).clamp(0.0, 1.0));
    if t < 1.0 {
        ui.again_in(0.0)
    }
    t
}
/// Room that opens and closes: `h` is what its content takes, 0 when there is none. To be declared always.
pub(crate) fn room<'a, M: Clone + 'static>(ui: &mut Ui<'a, M>, key: &'static str, h: f32, body: impl FnOnce(&mut Ui<'a, M>)) {
    let now = ui.ease((key, "room"), h, 0.22);
    let b = bx().fill_w().h(now);
    // Only while it moves: what is in it may cast a shadow.
    ui.col(key, if now == h { b } else { b.clip() }, body);
}
/// The ground of a field, livelier as `t` goes to 1: it listens, a file is held over it, words came in it.
pub(crate) fn lit(b: Bx, t: f32) -> Bx {
    b.bg(FIELD.toward(ACCENT_TEXT, 0.07 * t)).border(EDGE.toward(ACCENT_TEXT, 0.85 * t))
}

pub(crate) fn softly(p: &mut Painter, r: Rect, s: Soft, draw: impl FnOnce(&mut Painter)) {
    let from = p.scene.mark();
    draw(p);
    p.scene.soften(&from, s, r)
}
fn inner(r: Rect, side: f32) -> Rect {
    let (x, y) = r.center();
    Rect::new(x - side / 2.0, y - side / 2.0, side, side)
}

/// The plus that adds pictures. It turns under the pointer, and while a file is held over the window.
pub(crate) fn plus<'u, 'a, M: Clone + 'static>(ui: &'u mut Ui<'a, M>, side: f32, m: M) -> On<'u, 'a, M> {
    let over = ui.files_over();
    ui.row("attach", bx().size(side, side).center().round(6.0).hover(FIELD), |ui| {
        let on = ui.hot() || over;
        let t = ui.ease("turn", if on { 1.0 } else { 0.0 }, 0.3);
        let ink = INK_MUTED.toward(if over { ACCENT_TEXT } else { INK }, t);
        ui.paint("plus", bx().size(16.0, 16.0), move |p, r| {
            let (x, y) = r.center();
            let (sin, cos) = (t * std::f32::consts::FRAC_PI_2).sin_cos();
            let c = ink.of(p.light);
            for (a, b) in [(cos * 5.0, sin * 5.0), (-sin * 5.0, cos * 5.0)] {
                p.scene.line((x - a, y - b), (x + a, y + b), Line { width: 1.3, color: c, dash: (0.0, 0.0) })
            }
        });
    })
    .on_click(m)
}

/// The button that sends: it takes its colour and its arrow rises as there is something to send.
pub(crate) fn send<'u, 'a, M: Clone + 'static>(ui: &'u mut Ui<'a, M>, ready: bool, round: f32, m: M) -> On<'u, 'a, M> {
    let t = ui.ease("ready", if ready { 1.0 } else { 0.0 }, 0.22);
    let hover = if ready { ACCENT_HOVER } else { PILL };
    ui.row("send", bx().size(28.0, 28.0).center().round(round).bg(PILL.toward(ACCENT, t)).hover(hover), |ui| {
        ui.paint("arrow", bx().size(28.0, 28.0), move |p, r| {
            let s = Soft { by: (0.0, 2.5 * (1.0 - t)), scale: 0.86 + 0.14 * t, about: r.center(), alpha: 1.0 };
            softly(p, r, s, |p| p.icon(Icon::ArrowUp, inner(r, 16.0), INK_OFF.toward(Ink::WHITE, t)))
        });
    })
    .on_click(m)
}
/// The one that stops. As it takes the place of the other, the arrow flies off and the square lands.
pub(crate) fn stop<'u, 'a, M: Clone + 'static>(ui: &'u mut Ui<'a, M>, m: M) -> On<'u, 'a, M> {
    let (away, lands) = (comes(ui, "flies", 0.0, 0.26), comes(ui, "lands", 0.14, 0.3));
    ui.row("stop", bx().size(28.0, 28.0).center().round(8.0).bg(ACCENT.toward(PILL, away)).hover(FIELD_HOVER).clip(), |ui| {
        ui.paint("square", bx().size(28.0, 28.0), move |p, r| {
            if away < 1.0 {
                softly(p, r, Soft { alpha: 1.0 - away, by: (0.0, -22.0 * away * away), ..Soft::NONE }, |p| p.icon(Icon::ArrowUp, inner(r, 16.0), Ink::WHITE))
            }
            if lands > 0.0 {
                p.round(inner(r, 9.0 * soft(lands)), 2.0, INK)
            }
        });
    })
    .on_click(m)
}
