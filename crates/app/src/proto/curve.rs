// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a value goes from a key to the next: its curve, to bend by hand, and the ways there are, each as it looks.
use super::timeline::{Msg, amount};
use crate::t;
use kalka_proto::keys::Pace;
use kalka_ui::theme::*;
use kalka_ui::{Act, Cursor, Ink, Painter, Rect, Ui, bx, txt};

type U<'a> = Ui<'a, crate::Msg>;
const fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Proto(super::Msg::Line(m))
}

/// What the curve shows of values: some way under the start and past the end.
const LOW: f32 = -0.4;
const HIGH: f32 = 1.4;
/// Room around it, for its handles.
const EDGES: f32 = 8.0;

/// Where a share of the time and of the way is in a rectangle.
fn spot(r: Rect, (x, y): (f32, f32), (low, high): (f32, f32)) -> (f32, f32) {
    (r.x + x * r.w, r.bottom() - (y - low) / (high - low) * r.h)
}
fn draw(p: &mut Painter, r: Rect, now: Pace, room: (f32, f32), wide: f32, ink: Ink) {
    let steps = (r.w * 2.0) as usize;
    let mut from = spot(r, (0.0, now.at(0.0)), room);
    for i in 1..=steps {
        let x = i as f32 / steps as f32;
        let to = spot(r, (x, now.at(x)), room);
        p.line(from, to, wide, ink);
        from = to
    }
}

/// Beside the lanes.
pub(super) fn view(ui: &mut U, now: Pace) {
    ui.col("curve", bx().w(196.0).fill_h().pad(12.0).scroll(), |ui| parts(ui, now));
}
/// The curve, the ways there are, and how much of one.
pub(super) fn parts(ui: &mut U, now: Pace) {
    ui.col("parts", bx().fill_w().gap(10.0), |ui| {
        ui.paint("graph", bx().fill_w().h(104.0).round(10.0).bg(FIELD).clip(), move |p, r| {
            let r = Rect::new(r.x + EDGES, r.y, r.w - 2.0 * EDGES, r.h);
            let room = (LOW, HIGH);
            for y in [0.0, 1.0] {
                let (x, y) = spot(r, (0.0, y), room);
                p.fill(Rect::new(x, y - 0.5, r.w, 1.0), EDGE)
            }
            p.scene.push_clip(r.grown(EDGES));
            draw(p, r, now, room, 2.0, ACCENT);
            p.scene.pop_clip();
            for (c, end) in now.curve().iter().flat_map(|c| [((c[0], c[1]), (0.0, 0.0)), ((c[2], c[3]), (1.0, 1.0))]) {
                let (end, (x, y)) = (spot(r, end, room), spot(r, c, room));
                p.line(end, (x, y), 1.0, INK_FAINT);
                p.round(Rect::new(x - 5.0, y - 5.0, 10.0, 10.0), 5.0, ACCENT);
                p.round(Rect::new(x - 3.5, y - 3.5, 7.0, 7.0), 3.5, Ink::WHITE)
            }
        })
        .cursor(if now.curve().is_some() { Cursor::Grab } else { Cursor::default() })
        .on_pointer(|p| {
            let x = ((p.x - EDGES) / (p.rect.w - 2.0 * EDGES)).clamp(0.0, 1.0);
            let y = (HIGH - p.y / p.rect.h * (HIGH - LOW)).clamp(LOW, HIGH);
            matches!(p.act, Act::Down | Act::Drag | Act::Up).then(|| msg(Msg::Curve(p.act, (x, y))))
        });
        for (i, some) in Pace::ALL.chunks(5).enumerate() {
            ui.row(("ways", i), bx().fill_w().gap(4.0), |ui| {
                for way in some {
                    let on = way.is_same_kind(now);
                    // The one there is, as it is set.
                    let way = if on { now } else { *way };
                    ui.paint(way.label(), bx().size(31.0, 28.0).round(8.0).bg(if on { ACCENT_SOFT } else { FIELD }).hover(if on { ACCENT_SOFT } else { FIELD_HOVER }), move |p, r| {
                        draw(p, Rect::new(r.x + 7.0, r.y + 8.0, r.w - 14.0, r.h - 14.0), way, (0.0, 1.0), 1.5, if on { ACCENT } else { INK_MUTED })
                    })
                    .tip(t(way.label()), "")
                    .on_click(msg(Msg::Pace(way)));
                }
            });
        }
        if let Some(v) = amount(now) {
            let shown = match now {
                Pace::Steps(n) => n.to_string(),
                _ => format!("{:.0}", v * 100.0),
            };
            ui.row("amount", bx().fill_w().h(24.0).mid().gap(8.0), |ui| {
                ui.paint("bar", bx().fill(), move |p, r| {
                    let (x, y) = (r.x + 6.0 + v * (r.w - 12.0), r.y + r.h / 2.0);
                    p.round(Rect::new(r.x, y - 1.5, r.w, 3.0), 1.5, PILL);
                    p.round(Rect::new(r.x, y - 1.5, x - r.x, 3.0), 1.5, ACCENT);
                    p.round(Rect::new(x - 6.0, y - 6.0, 12.0, 12.0), 6.0, Ink::WHITE)
                })
                .cursor(Cursor::SizeX)
                .on_pointer(|p| {
                    let v = ((p.x - 6.0) / (p.rect.w - 12.0)).clamp(0.0, 1.0);
                    matches!(p.act, Act::Down | Act::Drag | Act::Up).then(|| msg(Msg::Amount(v, p.act == Act::Up)))
                });
                ui.row("shown", bx().w(24.0), |ui| _ = ui.text(shown, txt(12.0).mono().color(INK_MUTED)));
            });
        }
    });
}
