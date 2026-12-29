// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The eyedropper: takes a colour from anything the window shows. From the picker it gives it to the
//! paint being changed; by its key, to the selection, or to the clipboard when nothing is picked.
use crate::bell::Tone;
use super::picker::recolor;
use super::write::Spot;
use super::{Msg, Pop, bits, swatch};
use crate::{Kalka, shell, words::say};
use kalka_gfx::{Glimpse, Gpu};
use kalka_style::{Fill, Rgba};
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Color, Cursor, Cx, Float, Painter, Pointer, Rect, Ui, bx, txt};

/// The eyedropper while it is held.
#[derive(Default)]
pub struct Dropper {
    /// The paint it is for, and its stop.
    to: Option<(Spot, Option<usize>)>,
    /// Frames since it was taken, up to two: the first drawn still had the marks of the canvas.
    age: u8,
    /// Around the pointer, for the lens.
    seen: Option<Glimpse>,
    /// Where the person pressed, and the frames drawn since: the lens must have left the window.
    press: Option<((f32, f32), u8)>,
}

/// Pixels across the lens, an odd number, and the side of each.
const ACROSS: i32 = 11;
const CELL: f32 = 10.0;

pub fn start(k: &mut Kalka, to: Option<(Spot, Option<usize>)>) {
    k.pop = None;
    k.design.dropper = Some(Dropper { to, ..Dropper::default() })
}
/// Puts it down, and opens the picker it came from again.
pub fn stop(k: &mut Kalka) {
    if let Some((x, _)) = k.design.dropper.take().and_then(|d| d.to) {
        k.pop = Some(shell::Pop::Design(Pop::Paint(x)))
    }
}
pub fn point(k: &mut Kalka, p: Pointer) {
    let Some(d) = &mut k.design.dropper else { return };
    match p.act {
        Act::Down if p.button == Button::Left => d.press = Some(((p.x, p.y), 0)),
        Act::Down => stop(k),
        // The frame that follows moves the lens.
        _ => {}
    }
}

fn color_in(g: &Glimpse) -> Option<Rgba> {
    g.pixel(0, 0).map(|c| Rgba::of(c.0 | 0xff))
}

impl Kalka {
    /// Before each frame: takes what the card has read, and asks for more. `true` while it has to go on.
    pub(crate) fn follow_dropper(&mut self, gpu: &mut Gpu, cx: &mut Cx) -> bool {
        if self.settings.is_open() {
            self.design.dropper = None
        }
        let Some(d) = &mut self.design.dropper else { return false };
        let scale = cx.scale();
        let pixel = |(x, y): (f32, f32)| ((x * scale).floor() as i32, (y * scale).floor() as i32);
        let got = gpu.glimpse();
        if let Some((at, frames)) = &mut d.press {
            let at = pixel(*at);
            if *frames < 2 {
                *frames += 1
            } else if let Some(g) = got.filter(|g| g.at == at) {
                let to = d.to;
                stop(self);
                if let Some(c) = color_in(&g) {
                    self.give(to, c, cx)
                }
                return false;
            } else if *frames == 2 {
                *frames = 3;
                gpu.look_at(at, 1)
            }
            return true;
        }
        if d.age < 2 {
            d.age += 1;
            return true;
        }
        let at = pixel(cx.pointer());
        let fresh = got.is_some();
        if fresh {
            d.seen = got
        }
        if !gpu.is_looking() && d.seen.as_ref().is_none_or(|g| g.at != at) {
            gpu.look_at(at, ACROSS as u32);
            return true;
        }
        fresh || gpu.is_looking()
    }

    fn give(&mut self, to: Option<(Spot, Option<usize>)>, c: Rgba, cx: &mut Cx) {
        match to {
            Some((x, stop)) => self.redesign("Change a color", false, |p| p.paint(x, |f| recolor(f, stop, c, false))),
            None if self.now().edit.picked().is_empty() => {
                let hex = format!("#{}", c.digits());
                cx.copy(&hex);
                self.say_so(Tone::Done, say("{0} is copied", &[&hex]))
            }
            // The fill on top becomes this colour.
            None => self.redesign("Change a color", false, |p| {
                p.fills(|l| {
                    let new = l.last().map_or(Fill::solid(c), |f| Fill { opacity: f.opacity, blend: f.blend, ..Fill::solid(c) });
                    l.pop();
                    l.push(new)
                })
            }),
        }
    }
}

/// Over the whole window: nothing under it answers.
pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(d) = &k.design.dropper else { return };
    let (w, h) = ui.window();
    let lens = d.seen.as_ref().filter(|_| d.press.is_none());
    let (x, y) = ui.pointer();
    ui.paint("dropper", bx().size(w, h).float(Float::Window(0.0, 0.0)).level(40), move |p, r| {
        if let Some(g) = lens {
            draw(p, r, (x, y), g)
        }
    })
    .on_pointer(|p| Some(bits::msg(Msg::Drop(p))))
    .cursor(Cursor::Cross);
}

/// The lens stays beside the pointer, where it hides nothing of what is under it.
fn draw(p: &mut Painter, window: Rect, (x, y): (f32, f32), g: &Glimpse) {
    let side = ACROSS as f32 * CELL;
    let (w, h) = (side, side + 28.0);
    let left = if x + 20.0 + w > window.right() { x - 20.0 - w } else { x + 20.0 };
    let top = if y + 20.0 + h > window.bottom() { y - 20.0 - h } else { y + 20.0 };
    let all = Rect::new(left, top, w, h);
    p.scene.shadow(all.moved(0.0, 4.0), 10.0, 16.0, Color(0x00000059));
    p.round(all.grown(1.0), 11.0, EDGE);
    p.round(all, 10.0, PANEL);
    let half = ACROSS / 2;
    for dy in -half..=half {
        for dx in -half..=half {
            let Some(c) = g.pixel(dx, dy) else { continue };
            let cell = Rect::new(left + (dx + half) as f32 * CELL, top + (dy + half) as f32 * CELL, CELL, CELL);
            // The two corners at the top follow those of the lens.
            let round = |on: bool| if on { 10.0 } else { 0.0 };
            p.scene.rounded(cell, [round(dy == -half && dx == -half), round(dy == -half && dx == half), 0.0, 0.0], c, 0.0, Color::CLEAR)
        }
    }
    let middle = Rect::new(left + half as f32 * CELL, top + half as f32 * CELL, CELL, CELL);
    p.outline(middle.grown(1.0), 1.0, kalka_ui::Ink::same(0x000000b3));
    p.outline(middle, 1.0, kalka_ui::Ink::WHITE);
    if let Some(c) = color_in(g) {
        swatch::swatch(p, Rect::new(left + 9.0, top + side + 7.0, 14.0, 14.0), 4.0, &Fill::solid(c));
        p.words(&c.digits(), txt(12.0).medium().color(INK), left + 30.0, top + side + 5.0);
    }
}
