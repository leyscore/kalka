// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an empty panel shows, in its middle: a small scene of what it will hold, where Pebble does what the person
//! could do, then what to do to have some. The scene plays, rests, and plays again.
use kalka_ui::theme::*;
use kalka_ui::{Enter, Ink, Painter, Rect, Soft, Ui, bx, title, txt};

use crate::person;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Ghost {
    /// Sheets behind one another.
    Versions,
    /// Pieces to use again: a button, a switch, a person, a card.
    Components,
    /// Words pinned on a frame.
    Comments,
    /// Lines of code beside the layer they are of.
    Code,
    /// What was wrong in a page, put right line by line.
    Issues,
}

const HIGH: f32 = 132.0;
/// The scene plays again after this many seconds; it is at rest from `PLAYS` on.
const EVERY: f32 = 7.5;
const PLAYS: f32 = 3.6;

/// The scene, a name and what to do, in the middle of the panel; then what `more` adds.
pub fn view<'a, M: Clone + 'static>(ui: &mut Ui<'a, M>, g: Ghost, name: &str, words: &str, more: impl FnOnce(&mut Ui<'a, M>)) {
    ui.col("ghost", bx().fill().center().pads(20.0, 0.0, 20.0, 40.0), |ui| scene(ui, g, name, words, more));
}

/// The same, in the way of what a list already shows.
pub fn scene<'a, M: Clone + 'static>(ui: &mut Ui<'a, M>, g: Ghost, name: &str, words: &str, more: impl FnOnce(&mut Ui<'a, M>)) {
    let time = ui.since(("scene", g as u8)).map_or(EVERY, |t| t % EVERY);
    if time < EVERY {
        ui.again_in(if time < PLAYS { 0.0 } else { EVERY - time })
    }
    ui.paint("scene", bx().fill_w().max_w(300.0).h(HIGH), move |p, r| {
        p.round(r, 12.0, FIELD);
        let mut s = Scene { p, r, time };
        match g {
            Ghost::Versions => s.versions(),
            Ghost::Components => s.components(),
            Ghost::Comments => s.comments(),
            Ghost::Code => s.code(),
            Ghost::Issues => s.issues(),
        }
    });
    ui.col("said", bx().fill_w().max_w(300.0).mid().gap(5.0).pads(0.0, 16.0, 0.0, 0.0).enter(Enter::From(0.0, 8.0, 0.08)), |ui| {
        ui.text(name, title().fill().wrap().center());
        ui.text(words, txt(13.0).line(19.0).color(INK_MUTED).fill().wrap().center());
    });
    ui.col("more", bx().mid().pads(0.0, 14.0, 0.0, 0.0).enter(Enter::From(0.0, 8.0, 0.14)), more);
}

/// From 0 to 1 between two moments, slower at both ends.
fn smooth(t: f32, from: f32, takes: f32) -> f32 {
    let t = ((t - from) / takes).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
/// The same, a little too far before it settles.
fn spring(t: f32, from: f32, takes: f32) -> f32 {
    let t = ((t - from) / takes).clamp(0.0, 1.0) - 1.0;
    1.0 + 2.4 * t * t * t + 1.4 * t * t
}
/// Down and up again, around a moment.
fn tap(t: f32, at: f32) -> f32 {
    (1.0 - ((t - at) / 0.16).abs()).max(0.0)
}
fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
/// Along places, each reached at its moment.
fn along(time: f32, all: &[(f32, f32, f32)]) -> (f32, f32) {
    let mut at = (all[0].1, all[0].2);
    for w in all.windows(2) {
        let v = smooth(time, w[1].0 - 0.5, 0.5);
        at = (mix(at.0, w[1].1, v), mix(at.1, w[1].2, v))
    }
    at
}

struct Scene<'p, 's> {
    p: &'p mut Painter<'s>,
    r: Rect,
    time: f32,
}

impl Scene<'_, '_> {
    /// A piece of the interface that stands on the ground.
    fn sheet(&mut self, at: Rect, round: f32) {
        let light = self.p.light;
        self.p.scene.shadow(at.moved(0.0, 3.0), round, 10.0, Ink::BLACK.fade(if light { 0.07 } else { 0.28 }).of(light));
        self.p.scene.rounded(at, [round; 4], PANEL.of(light), 1.0, LINE.of(light))
    }
    fn bar(&mut self, x: f32, y: f32, w: f32, h: f32, c: Ink) {
        if w > 0.5 {
            self.p.round(Rect::new(x, y, w, h), (h / 2.0).min(w / 2.0), c)
        }
    }
    /// What `f` draws, paler, moved, or of another size about its middle.
    fn soft(&mut self, s: Soft, f: impl FnOnce(&mut Self)) {
        let from = self.p.scene.mark();
        f(self);
        let r = self.r;
        self.p.scene.soften(&from, s, r)
    }
    /// Pebble, with its feet at a point; `press` is how much it leans on it.
    fn pebble(&mut self, (x, y): (f32, f32), press: f32) {
        let (w, h) = (24.0 + 2.0 * press, 24.0 - 4.0 * press);
        // It breathes a little on its way.
        let up = (self.time * 5.0).sin() * if self.time < PLAYS { 0.8 } else { 0.0 };
        person::paint_creature(self.p, Rect::new(x - w / 2.0, y - h + up * (1.0 - press), w, h), crate::agent::panel::FACE, crate::agent::panel::CLAY)
    }

    /// Twice, a new version comes to the front and the others step back.
    fn versions(&mut self) {
        let (cx, y) = (self.r.x + self.r.w / 2.0, self.r.y + 48.0);
        let steps = [0.5, 1.9];
        let went: f32 = steps.iter().map(|s| smooth(self.time, *s, 0.55)).sum();
        // The one at the back is seen going, the one at the front coming.
        let first = went.floor() as i32;
        let part = went - first as f32;
        for i in (0..4).rev() {
            let deep = i as f32 - 1.0 + part;
            if !(-1.0..3.0).contains(&deep) {
                continue;
            }
            let back = deep.max(0.0);
            let coming = (-deep).max(0.0);
            let alpha = (1.0 - coming * 1.4).clamp(0.0, 1.0) * (3.0 - deep).clamp(0.0, 1.0);
            let w = 128.0 - 14.0 * back;
            let at = Rect::new(cx - w / 2.0, y - back * 10.0 + coming * 26.0, w, 64.0);
            // Each version differs from the one before.
            let kind = (first + 1 - i).rem_euclid(2);
            self.soft(Soft { alpha, ..Soft::NONE }, |s| {
                s.sheet(at, 8.0);
                let clear = (1.0 - back).clamp(0.0, 1.0);
                if clear <= 0.0 {
                    return;
                }
                let (x, y) = (at.x, at.y);
                s.bar(x + 12.0, y + 14.0, 50.0, 6.0, PILL);
                s.bar(x + 12.0, y + 26.0, 36.0, 4.0, FIELD);
                s.bar(x + 12.0, y + 43.0, 28.0, 10.0, if kind == 0 { ACCENT } else { crate::agent::panel::CLAY });
                let photo = if kind == 0 { Rect::new(x + 78.0, y + 12.0, 38.0, 41.0) } else { Rect::new(x + 70.0, y + 12.0, 46.0, 28.0) };
                s.p.round(photo, 6.0, FIELD)
            })
        }
        let press = steps.iter().map(|s| tap(self.time, *s + 0.05)).fold(0.0, f32::max);
        self.pebble((cx + 78.0, y + 62.0 - 8.0 * press), press)
    }

    /// Pebble tries the pieces one after the other.
    fn components(&mut self) {
        let (cx, cy, t) = (self.r.x + self.r.w / 2.0, self.r.y + self.r.h / 2.0, self.time);
        let (w, h) = (84.0, 46.0);
        let (left, right, top, low) = (cx - w - 5.0, cx + 5.0, cy - h - 5.0, cy + 5.0);
        for (x, y) in [(left, top), (right, top), (left, low), (right, low)] {
            self.sheet(Rect::new(x, y, w, h), 8.0)
        }
        let press = [tap(t, 0.7), tap(t, 1.7), tap(t, 2.7)];
        // A button.
        let about = (left + w / 2.0, top + h / 2.0);
        self.soft(Soft { scale: 1.0 - 0.12 * press[0], about, ..Soft::NONE }, |s| s.bar(about.0 - 23.0, about.1 - 9.0, 46.0, 18.0, ACCENT));
        // A switch.
        let on = smooth(t, 1.7, 0.25) - smooth(t, 3.2, 0.25);
        let (x, y) = (right + w / 2.0, top + h / 2.0);
        self.bar(x - 16.0, y - 9.0, 32.0, 18.0, PILL.toward(ACCENT, on));
        self.bar(x - 13.5 + 14.0 * on, y - 6.5, 13.0, 13.0, PANEL.toward(Ink::WHITE, on));
        // Someone, and a card whose picture comes.
        let y = low + h / 2.0;
        self.bar(left + 12.0, y - 9.0, 18.0, 18.0, PILL);
        self.bar(left + 37.0, y - 6.0, 34.0, 5.0, PILL);
        self.bar(left + 37.0, y + 3.0, 22.0, 4.0, FIELD);
        let grown = if t < 2.7 { 1.0 } else { spring(t, 2.7, 0.45) };
        let about = (right + 24.0, y);
        self.soft(Soft { scale: 0.6 + 0.4 * grown, about, ..Soft::NONE }, |s| s.p.round(Rect::new(about.0 - 13.0, y - 13.0, 26.0, 26.0), 6.0, PILL));
        self.bar(right + 45.0, y - 6.0, 27.0, 5.0, PILL);
        self.bar(right + 45.0, y + 3.0, 18.0, 4.0, FIELD);
        let home = (cx + w + 18.0, low + h - 2.0);
        let at = along(t, &[(0.0, home.0, home.1), (0.6, left + w / 2.0 + 14.0, top + h - 3.0), (1.6, right + w / 2.0 + 12.0, top + h - 3.0), (2.6, right + 34.0, low + h - 4.0), (3.5, home.0, home.1)]);
        self.pebble(at, press.into_iter().fold(0.0, f32::max))
    }

    /// Pebble points at the page, and says what it thinks of it.
    fn comments(&mut self) {
        let (cx, y, t) = (self.r.x + self.r.w / 2.0, self.r.y, self.time);
        self.sheet(Rect::new(cx - 96.0, y + 22.0, 132.0, 88.0), 8.0);
        self.bar(cx - 82.0, y + 38.0, 54.0, 7.0, PILL);
        self.bar(cx - 82.0, y + 52.0, 38.0, 4.0, FIELD);
        self.p.round(Rect::new(cx - 82.0, y + 66.0, 104.0, 32.0), 6.0, FIELD);
        // The words of the last time go first.
        let gone = smooth(t, 0.0, 0.25);
        let drop = spring(t, 0.75, 0.4);
        let said = |t: f32| smooth(t, 1.2, 0.3);
        let (pin, card) = if t < 0.75 { (1.0 - gone, 1.0 - gone) } else { (((t - 0.75) / 0.1).clamp(0.0, 1.0), said(t)) };
        let fall = if t < 0.75 { 0.0 } else { (1.0 - drop) * -18.0 };
        self.soft(Soft { alpha: pin, by: (0.0, fall), ..Soft::NONE }, |s| {
            // Its point is at the bottom left.
            let light = s.p.light;
            s.p.scene.rounded(Rect::new(cx - 4.0, y + 44.0, 26.0, 26.0), [13.0, 13.0, 13.0, 3.0], ACCENT.of(light), 0.0, Ink::CLEAR.of(light));
            s.p.scene.rounded(Rect::new(cx + 5.0, y + 53.0, 8.0, 8.0), [4.0; 4], Ink::WHITE.of(light), 0.0, Ink::CLEAR.of(light))
        });
        let typed = if t < 0.75 { 1.0 } else { smooth(t, 1.4, 1.0) };
        self.soft(Soft { alpha: card, by: ((1.0 - card) * -6.0, 0.0), ..Soft::NONE }, |s| {
            s.sheet(Rect::new(cx + 28.0, y + 34.0, 78.0, 44.0), 8.0);
            s.bar(cx + 39.0, y + 48.0, 54.0 * (typed * 2.0).min(1.0), 5.0, PILL);
            s.bar(cx + 39.0, y + 60.0, 36.0 * (typed * 2.0 - 1.0).max(0.0), 5.0, PILL)
        });
        let at = along(t, &[(0.0, cx + 88.0, y + 112.0), (0.7, cx + 14.0, y + 100.0), (1.5, cx + 88.0, y + 112.0)]);
        self.pebble(at, tap(t, 0.78))
    }

    /// Pebble picks a layer, and its code is written.
    fn code(&mut self) {
        let (cx, cy, t) = (self.r.x + self.r.w / 2.0, self.r.y + self.r.h / 2.0, self.time);
        self.sheet(Rect::new(cx - 104.0, cy - 36.0, 80.0, 72.0), 8.0);
        self.bar(cx - 92.0, cy - 24.0, 40.0, 5.0, PILL);
        self.bar(cx - 92.0, cy + 18.0, 26.0, 5.0, PILL);
        let picked = if t < 0.7 { 1.0 - smooth(t, 0.0, 0.25) } else { smooth(t, 0.7, 0.15) };
        let light = self.p.light;
        let (fill, line) = (FIELD.toward(ACCENT_SOFT, picked), LINE.toward(ACCENT, picked));
        self.p.scene.rounded(Rect::new(cx - 92.0, cy - 10.0, 56.0, 20.0), [5.0; 4], fill.of(light), 1.5, line.of(light));
        let lines = [(0.0, 50.0, PILL), (12.0, 64.0, PILL), (12.0, 38.0, ACCENT), (12.0, 54.0, PILL), (0.0, 32.0, PILL)];
        for (i, (x, w, c)) in lines.into_iter().enumerate() {
            let there = if t < 0.7 { 1.0 - smooth(t, 0.0, 0.25) } else { smooth(t, 0.95 + i as f32 * 0.32, 0.32) };
            let y = cy - 33.0 + i as f32 * 15.0;
            if t < 0.7 { self.bar(cx - 4.0 + x, y, w, 6.0, c.fade(there)) } else { self.bar(cx - 4.0 + x, y, w * there, 6.0, c) }
        }
        let at = along(t, &[(0.0, cx - 14.0, cy + 48.0), (0.65, cx - 52.0, cy + 26.0), (1.4, cx - 14.0, cy + 48.0)]);
        self.pebble(at, tap(t, 0.72))
    }

    /// Pebble goes down the page, and each line it touches is right.
    fn issues(&mut self) {
        let (cx, cy, t) = (self.r.x + self.r.w / 2.0, self.r.y + self.r.h / 2.0, self.time);
        self.sheet(Rect::new(cx - 88.0, cy - 50.0, 146.0, 100.0), 10.0);
        let touches = [0.7, 1.55, 2.4];
        for (i, (at, w)) in touches.into_iter().zip([74.0, 52.0, 64.0]).enumerate() {
            let y = cy - 30.0 + i as f32 * 30.0;
            // What the last time mended is to be mended again.
            let right = if t < at { 1.0 - smooth(t, 0.0, 0.3) } else { smooth(t, at, 0.2) };
            let about = (cx - 66.0, y);
            self.soft(Soft { alpha: 1.0 - right, ..Soft::NONE }, |s| s.bar(about.0 - 4.0, y - 4.0, 8.0, 8.0, WARN));
            let scale = if t < at { 1.0 } else { 0.5 + 0.5 * spring(t, at, 0.4) };
            self.soft(Soft { alpha: right, scale, about, ..Soft::NONE }, |s| {
                s.bar(about.0 - 8.0, y - 8.0, 16.0, 16.0, WORKS);
                s.p.icon(kalka_ui::Icon::Check, Rect::new(about.0 - 5.0, y - 5.0, 10.0, 10.0), Ink::WHITE)
            });
            self.bar(cx - 48.0, y - 3.0, w, 6.0, FIELD.toward(PILL, right))
        }
        let press = touches.iter().map(|s| tap(t, *s)).fold(0.0, f32::max);
        let x = cx + 46.0;
        let at = along(t, &[(0.0, cx + 82.0, cy + 50.0), (0.65, x, cy - 20.0), (1.5, x, cy + 10.0), (2.35, x, cy + 40.0), (3.3, cx + 82.0, cy + 50.0)]);
        self.pebble(at, press)
    }
}
