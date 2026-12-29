// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A plain colour chosen by hand, wherever it goes: its shades, its hue, how much one sees through it.
use super::bits::*;
use crate::design::swatch;
use crate::t;
use kalka_style::Rgba;
use kalka_style::color::Hsv;
use kalka_ui::theme::*;
use kalka_ui::{Act, Rect, bx, txt};
use std::rc::Rc;

/// The hue and the shade the hand is on: grey has no hue and black no shade.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Tint(Option<Hsv>);

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Slide {
    Shade,
    Hue,
    Alpha,
}

impl Tint {
    fn on(self, c: Rgba) -> Hsv {
        self.0.filter(|h| Rgba::from(*h) == c.opaque()).unwrap_or_else(|| Hsv::from(c))
    }
    /// The colour once `what` is at this place, from 0 to 1 both ways.
    pub fn slide(&mut self, now: Rgba, what: Slide, at: (f32, f32)) -> Rgba {
        let mut h = self.on(now);
        match what {
            Slide::Shade => (h.s, h.v) = (at.0, 1.0 - at.1),
            Slide::Hue => h.h = at.0 * 360.0,
            Slide::Alpha => return now.with_alpha((at.0 * 100.0).round() / 100.0),
        }
        self.0 = Some(h);
        Rgba::from(h).with_alpha(now.a)
    }
}

/// `say` is told where the hand is, and whether it lets go.
pub fn view(ui: &mut U, tint: Tint, now: Rgba, say: impl Fn(Slide, (f32, f32), bool) -> crate::Msg + 'static) {
    draw(ui, tint, now, true, say)
}
/// The same for a colour nothing shows through.
pub fn opaque(ui: &mut U, tint: Tint, now: Rgba, say: impl Fn(Slide, (f32, f32), bool) -> crate::Msg + 'static) {
    draw(ui, tint, now, false, say)
}
fn draw(ui: &mut U, tint: Tint, now: Rgba, alpha: bool, say: impl Fn(Slide, (f32, f32), bool) -> crate::Msg + 'static) {
    let say = Rc::new(say);
    let h = tint.on(now);
    let plain = now.opaque();
    let dragged = |on: kalka_ui::On<'_, '_, crate::Msg>, what: Slide, side: f32| {
        let say = say.clone();
        on.on_pointer(move |p| {
            let part = |v: f32, long: f32| ((v - side) / (long - 2.0 * side).max(1.0)).clamp(0.0, 1.0);
            matches!(p.act, Act::Down | Act::Drag | Act::Up).then(|| say(what, (part(p.x, p.rect.w), part(p.y, p.rect.h)), p.act == Act::Up))
        });
    };
    let grip = ui.grip("shades");
    dragged(
        ui.paint("shades", bx().fill_w().h(132.0), move |p, r| {
            swatch::shades(p, r, h.h);
            swatch::knob(p, r.x + h.s * r.w, r.y + (1.0 - h.v) * r.h, plain, grip)
        }),
        Slide::Shade,
        0.0,
    );
    let mut bar = |name: &'static str, what: Slide, at: f32, knob: Rgba, squares: bool, paint: Box<dyn Fn(f32) -> Rgba>| {
        ui.row(name, bx().fill_w().h(28.0).mid(), |ui| {
            ui.row("name", bx().w(48.0), |ui| {
                ui.text(t(name), txt(12.0).color(INK_MUTED).fill());
            });
            dragged(
                ui.paint("bar", bx().fill_w().h(28.0), move |p, r| {
                    swatch::bar(p, Rect::new(r.x, r.y + 8.0, r.w, 12.0), 6.0, squares, paint);
                    swatch::knob(p, r.x + 8.0 + at * (r.w - 16.0), r.y + 14.0, knob, grip)
                }),
                what,
                8.0,
            )
        });
    };
    let hue = |k: f32| Rgba::from(Hsv { h: k * 360.0, s: 1.0, v: 1.0 });
    bar("Hue", Slide::Hue, h.h / 360.0, hue(h.h / 360.0), false, Box::new(hue));
    if alpha {
        bar("Alpha", Slide::Alpha, now.a, plain, true, Box::new(move |k| plain.with_alpha(k)))
    }
}
