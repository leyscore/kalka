// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The ways to work, each as a small window that plays what it is: the person draws with everything at hand, alone
//! or with the agent beside, or writes and the agent draws.
use super::cursor;
use crate::person;
use kalka_prefs::WithAi;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Ink, Painter, Rect, Ui, bx};

pub const HIGH: f32 = 148.0;
/// They play again after this long; at rest from `PLAYS` on, which is what is seen when nothing is to move.
const EVERY: f32 = 7.0;
const PLAYS: f32 = 4.4;
pub const CLAY: Ink = Ink::same(0xd97757ff);

/// The colours of the document behind the questions.
const YELLOW: Ink = Ink::same(0xffcf33ff);
const NAVY: Ink = Ink::same(0x12284cff);
const RED: Ink = Ink::same(0xdc2f1cff);
const SKY: Ink = Ink::same(0x8cc8ecff);
const PINK: Ink = Ink::same(0xf6a8bfff);

/// From 0 to 1 between two moments, slower at both ends.
fn part(t: f32, from: f32, takes: f32) -> f32 {
    let t = ((t - from) / takes).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
fn mix(a: (f32, f32), b: (f32, f32), t: f32) -> (f32, f32) {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

/// `way` is which one; `me` the colour of the person.
pub fn view<M: Clone + 'static>(ui: &mut Ui<'_, M>, way: WithAi, me: Ink) {
    // They are not at the same moment: one looks at one, then at the next.
    let time = ui.since("plays").map_or(PLAYS, |t| {
        let ahead = match way {
            WithAi::First => 0.0,
            WithAi::Balanced => EVERY / 3.0,
            WithAi::Without => EVERY * 2.0 / 3.0,
        };
        (t + ahead) % EVERY
    });
    if time < EVERY {
        ui.again_in(if time < PLAYS { 0.0 } else { EVERY - time })
    }
    ui.paint("scene", bx().fill_w().h(HIGH), move |p, r| {
        p.scene.rounded(r, [13.0, 13.0, 0.0, 0.0], CANVAS.of(p.light), 0.0, kalka_ui::Color::CLEAR);
        p.scene.push_clip(r);
        // It fades to begin again.
        let there = 1.0 - part(time, EVERY - 0.35, 0.35);
        if way == WithAi::First { asks(p, r, time, there, me) } else { draws(p, r, time, there, me, way == WithAi::Balanced) }
        p.scene.pop_clip()
    });
}

fn panel(p: &mut Painter, r: Rect, radius: f32) {
    p.scene.shadow(r.moved(0.0, 3.0), radius, 10.0, kalka_ui::Color(0x0000002e));
    p.round(r, radius, EDGE);
    p.round(r.grown(-1.0), radius - 1.0, PANEL)
}
fn line(p: &mut Painter, x: f32, y: f32, w: f32, c: Ink) {
    p.round(Rect::new(x, y, w, 4.0), 2.0, c)
}

/// The page both make, its sections as far as each is there.
fn page(p: &mut Painter, r: Rect, on: [f32; 4], there: f32) {
    let s = |i: usize| on[i] * there;
    p.scene.shadow(r.moved(0.0, 3.0), 4.0, 12.0, kalka_ui::Color(0x00000030));
    p.fill(r, Ink::WHITE);
    let top = Rect::new(r.x, r.y, r.w, r.h * 0.5);
    p.fill(top, YELLOW.fade(s(0)));
    let u = r.w / 100.0;
    for (i, w) in [44.0, 34.0].into_iter().enumerate() {
        p.fill(Rect::new(r.x + 7.0 * u, r.y + (12.0 + i as f32 * 9.0) * u, w * u * s(1), 6.5 * u), NAVY.fade(s(1)))
    }
    p.fill(Rect::new(r.x + 7.0 * u, r.y + 34.0 * u, 18.0 * u * s(1), 6.0 * u), NAVY.fade(s(1)));
    let w = (r.w - 14.0 * u - 8.0 * u) / 3.0;
    for (i, c) in [PINK, SKY, YELLOW].into_iter().enumerate() {
        let late = (s(2) * 1.6 - i as f32 * 0.3).clamp(0.0, 1.0);
        p.fill(Rect::new(r.x + 7.0 * u + i as f32 * (w + 4.0 * u), top.bottom() + 7.0 * u + (1.0 - late) * 5.0, w, r.h * 0.24), c.fade(late))
    }
    p.fill(Rect::new(r.x, r.bottom() - r.h * 0.14, r.w, r.h * 0.14), NAVY.fade(s(3)))
}
fn tin(p: &mut Painter, at: (f32, f32), w: f32, there: f32) {
    let r = Rect::new(at.0, at.1, w, w * 0.66);
    p.round(r, w * 0.2, Ink::same(0xf3f6f9ff).fade(there));
    p.round(r.grown(-w * 0.05), w * 0.16, RED.fade(there));
    for i in 0..3 {
        p.round(Rect::new(r.x + w * 0.2, r.y + r.h * (0.24 + i as f32 * 0.2), w * 0.6, r.h * 0.1), 2.0, Ink::WHITE.fade(there))
    }
}

/// The person writes in the chat, Pebble draws the page.
fn asks(p: &mut Painter, r: Rect, t: f32, there: f32, me: Ink) {
    let chat = Rect::new(r.x + 12.0, r.y + 12.0, (r.w * 0.34).round(), r.h - 24.0);
    let sheet = Rect::new(chat.right() + 26.0, r.y + 14.0, r.right() - chat.right() - 52.0, r.h + 10.0);
    let on = [part(t, 1.5, 0.35), part(t, 1.95, 0.45), part(t, 2.6, 0.6), part(t, 3.4, 0.35)];
    page(p, sheet, on, there);
    tin(p, (sheet.x + sheet.w * 0.62, sheet.y + sheet.h * 0.13), sheet.w * 0.28, part(t, 2.2, 0.35) * there);
    panel(p, chat, 8.0);
    // What is written goes up from the field once sent.
    let sent = part(t, 0.95, 0.3);
    let typed = part(t, 0.15, 0.7);
    let w = chat.w - 28.0;
    let y = chat.bottom() - 26.0 - sent * (chat.h - 54.0);
    p.round(Rect::new(chat.x + 8.0, chat.bottom() - 32.0, chat.w - 16.0, 24.0), 6.0, FIELD);
    if sent > 0.0 {
        p.round(Rect::new(chat.x + 14.0, y - 7.0, chat.w - 22.0, 24.0), 7.0, me.fade(sent * there))
    }
    let words = if sent > 0.5 { Ink::WHITE } else { INK };
    line(p, chat.x + 20.0, y, (w - 8.0) * (typed * 2.0).min(1.0), words.fade(0.85 * there));
    line(p, chat.x + 20.0, y + 7.0, (w - 8.0) * 0.6 * (typed * 2.0 - 1.0).max(0.0), words.fade(0.85 * there));
    // It answers.
    let says = part(t, 1.3, 0.25) * there;
    if says > 0.0 {
        let top = chat.y + 56.0;
        person::paint_creature(p, Rect::new(chat.x + 12.0, top, 14.0, 14.0), crate::agent::panel::FACE, CLAY.fade(says));
        for (i, wide) in [0.62, 0.5].into_iter().enumerate() {
            line(p, chat.x + 33.0, top + 1.0 + i as f32 * 9.0, (chat.w - 42.0) * wide * part(t, 1.4 + i as f32 * 0.5, 0.5), INK_FAINT.fade(there))
        }
    }
    let u = |x: f32, y: f32| (sheet.x + sheet.w * x, sheet.y + sheet.h * y);
    let mut at = mix((chat.right() + 10.0, r.bottom() + 6.0), u(0.3, 0.1), part(t, 1.2, 0.35));
    for (to, from) in [(u(0.46, 0.28), 1.85), (u(0.84, 0.32), 2.15), (u(0.4, 0.6), 2.55), (u(0.78, 0.66), 2.9), (u(0.6, 0.8), 3.4)] {
        at = mix(at, to, part(t, from, 0.35))
    }
    if t > 1.2 {
        cursor(p, at, CLAY.fade(there), "", true, 1.0)
    }
}

/// Someone speaks: their voice is seen, then their words are in the field.
pub fn speaks<M: Clone + 'static>(ui: &mut Ui<'_, M>, words: &'static str) {
    let time = ui.since("speaks").map_or(PLAYS, |t| t % EVERY);
    if time < EVERY {
        ui.again_in(if time < PLAYS { 0.0 } else { EVERY - time })
    }
    ui.paint("scene", bx().fill_w().h(120.0), move |p, r| {
        p.round(r, 13.0, CANVAS);
        let there = 1.0 - part(time, EVERY - 0.35, 0.35);
        let field = Rect::new(r.x + 28.0, r.y + 32.0, r.w - 56.0, 56.0);
        p.scene.shadow(field.moved(0.0, 4.0), 14.0, 14.0, kalka_ui::Color(0x0000002e));
        p.round(field, 14.0, EDGE);
        p.round(field.grown(-1.0), 13.0, PANEL);
        let hears = part(time, 0.3, 0.2) * (1.0 - part(time, 2.9, 0.25));
        // The microphone, held while it listens.
        let round = Rect::new(field.right() - 44.0, field.y + 12.0, 32.0, 32.0);
        p.round(round, 16.0, FIELD);
        p.round(round.grown(hears * 2.0), 18.0, ACCENT.fade(hears));
        p.icon(Icon::Mic, round.grown(-8.0), INK_MUTED.toward(Ink::WHITE, hears));
        let across = field.w - 76.0;
        let bars = (across / 6.0) as usize;
        for i in 0..bars {
            let x = i as f32 / bars as f32;
            let voice = ((time * 9.0 + x * 31.0).sin() * (time * 5.3 - x * 17.0).cos()).abs() * (0.35 + 0.65 * (time * 3.1 + x * 5.0).sin().abs());
            let h = 3.0 + voice * 24.0 * hears;
            p.round(Rect::new(field.x + 18.0 + i as f32 * 6.0, field.y + 28.0 - h / 2.0, 3.0, h), 1.5, ACCENT_TEXT.fade(hears))
        }
        let says = part(time, 3.0, 1.1);
        let long = (words.chars().count() as f32 * says) as usize;
        let shown: String = words.chars().take(long).collect();
        p.words_in(&shown, kalka_ui::txt(15.0).line(20.0).color(INK.fade(there)), field.x + 18.0, field.y + 18.0, across);
    });
}

/// The person draws, with the layers and the settings on each side. When `helped`, Pebble fills a row meanwhile.
fn draws(p: &mut Painter, r: Rect, t: f32, there: f32, me: Ink, helped: bool) {
    let side = (r.w * 0.2).round();
    let sheet = Rect::new(r.x + side + 20.0, r.y + 20.0, r.w - side * 2.0 - 40.0, r.h);
    let home = (sheet.x + sheet.w * 0.6, sheet.y + sheet.h * 0.1);
    let wide = sheet.w * 0.32;
    let row = if helped { part(t, 1.2, 1.1) * there } else { 1.0 };
    page(p, sheet, [1.0, 1.0, row, 1.0], 1.0);
    // It is carried from the bottom to its place, then made larger by its corner.
    let from = (sheet.x + sheet.w * 0.36, sheet.y + sheet.h * 0.5);
    let carried = part(t, 0.9, 0.8);
    let grown = part(t, 2.5, 0.7);
    let small = wide * 0.72;
    let at = mix(from, (home.0 - 4.0, home.1), carried);
    let w = small + (wide - small) * grown;
    tin(p, at, w, 1.0);
    let held = part(t, 0.55, 0.1) * there;
    if held > 0.0 {
        let b = Rect::new(at.0, at.1, w, w * 0.66);
        p.outline(b, 1.0, ACCENT.fade(held));
        for (x, y) in [(b.x, b.y), (b.right(), b.y), (b.x, b.bottom()), (b.right(), b.bottom())] {
            let h = Rect::new(x - 2.5, y - 2.5, 5.0, 5.0);
            p.fill(h.grown(1.0), ACCENT.fade(held));
            p.fill(h, Ink::WHITE.fade(held))
        }
    }
    for left in [true, false] {
        let x = if left { r.x } else { r.right() - side };
        p.fill(Rect::new(x, r.y, side, r.h), PANEL);
        p.fill(Rect::new(if left { x + side - 1.0 } else { x }, r.y, 1.0, r.h), LINE);
        for i in 0..7 {
            let y = r.y + 16.0 + i as f32 * 18.0;
            if left {
                let on = i == 2 && held > 0.0;
                if on {
                    p.round(Rect::new(x + 5.0, y - 6.0, side - 11.0, 16.0), 4.0, ACCENT_SOFT.fade(held))
                }
                let deep = if i % 3 == 0 { 0.0 } else { 7.0 };
                p.round(Rect::new(x + 10.0 + deep, y, 4.0, 4.0), 1.0, INK_FAINT);
                line(p, x + 18.0 + deep, y, (side - 34.0 - deep) * [0.9, 0.6, 0.75][i % 3], if on { ACCENT_TEXT } else { INK_OFF })
            } else if i % 3 == 0 {
                line(p, x + 9.0, y, side * 0.42, INK_FAINT)
            } else {
                let half = (side - 22.0) / 2.0;
                for j in 0..2 {
                    p.round(Rect::new(x + 9.0 + j as f32 * (half + 4.0), y - 5.0, half, 13.0), 3.0, FIELD);
                    // Its size is written as it changes.
                    let moves = if i == 1 { grown * (1.0 - grown) * 4.0 } else { 0.0 };
                    line(p, x + 13.0 + j as f32 * (half + 4.0), y - 0.5, (half - 8.0) * [0.5, 0.8][(i + j) % 2] * (1.0 - moves * 0.4), INK_OFF)
                }
            }
        }
    }
    let grab = |a: (f32, f32), w: f32| (a.0 + w * 0.5, a.1 + w * 0.34);
    let hand = if t < 2.0 {
        mix((sheet.right() - 12.0, r.bottom() - 16.0), grab(at, small), part(t, 0.0, 0.5))
    } else {
        mix(grab(at, small), (at.0 + w, at.1 + w * 0.66), part(t, 2.05, 0.35))
    };
    let hand = mix(hand, (sheet.x + sheet.w * 0.72, sheet.y + sheet.h * 0.72), part(t, 3.5, 0.6));
    cursor(p, hand, me, "", false, 1.0);
    if helped {
        let on = |x: f32, y: f32| (sheet.x + sheet.w * x, sheet.y + sheet.h * y);
        let at = mix(mix(on(0.02, 1.0), on(0.14, 0.66), part(t, 0.7, 0.5)), on(0.86, 0.7), part(t, 1.3, 1.0));
        cursor(p, mix(at, on(0.9, 0.5), part(t, 2.6, 0.6)), CLAY.fade(there), "", true, 1.0)
    }
}
