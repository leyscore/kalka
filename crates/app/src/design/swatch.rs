// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Colours drawn by the panel: squares in the lists, and what one drags in the picker.
use kalka_style::color::Hsv;
use kalka_style::{Fill, Kind, Rgba};
use kalka_ui::theme::*;
use kalka_ui::{Color, Ink, Painter, Rect};

pub fn color(c: Rgba) -> Color {
    Color(c.bits())
}
const LIGHT: Color = Color(0xffffffff);
const DARK: Color = Color(0xc9c9ccff);

/// Around a colour. In light it is darker than other edges, for white to be seen on a white panel.
pub const AROUND: Ink = Ink::over(0xffffff1a, 0x1e1e1c40);

/// A small square of a paint, on squares when it lets something through.
pub fn swatch(p: &mut Painter, r: Rect, radius: f32, f: &Fill) {
    let edge = AROUND.of(p.light);
    let (top, bottom) = match f.kind {
        k if k.is_gradient() && f.stops.len() > 1 => (f.stops[0].color, f.stops[f.stops.len() - 1].color),
        k if k.is_media() || k == Kind::Other => return p.round(r, radius, FIELD_HOVER),
        _ => (f.color, f.color),
    };
    let (top, bottom) = (top.with_alpha(top.a * f.opacity), bottom.with_alpha(bottom.a * f.opacity));
    if top.a < 1.0 || bottom.a < 1.0 {
        p.scene.rounded(r, [radius; 4], LIGHT, 0.0, Color::CLEAR);
        let (w, h) = (r.w / 2.0, r.h / 2.0);
        p.scene.rounded(Rect::new(r.x, r.y, w, h), [radius, 0.0, 0.0, 0.0], DARK, 0.0, Color::CLEAR);
        p.scene.rounded(Rect::new(r.x + w, r.y + h, w, h), [0.0, 0.0, radius, 0.0], DARK, 0.0, Color::CLEAR)
    }
    p.scene.gradient(r, [radius; 4], (color(top), color(bottom)), 1.0, edge)
}

/// A bar with round ends whose colour changes along it, in strips two points wide.
pub fn bar(p: &mut Painter, r: Rect, radius: f32, squares: bool, at: impl Fn(f32) -> Rgba) {
    let ends = |i: bool, last: bool| [if i { radius } else { 0.0 }, if last { radius } else { 0.0 }, if last { radius } else { 0.0 }, if i { radius } else { 0.0 }];
    if squares {
        p.scene.rounded(r, [radius; 4], LIGHT, 0.0, Color::CLEAR);
        let side = r.h / 3.0;
        let n = (r.w / side).ceil() as usize;
        for i in 0..n {
            for j in (i % 2..3).step_by(2) {
                let x = r.x + i as f32 * side;
                // The round ends stay clean.
                if (i == 0 || i + 1 == n) && j != 1 && radius > side / 2.0 {
                    continue;
                }
                p.scene.fill(Rect::new(x, r.y + j as f32 * side, side.min(r.right() - x), side), DARK)
            }
        }
    }
    let first = radius.max(2.0);
    let mut x = r.x;
    while x < r.right() - 0.01 {
        let start = x == r.x;
        let mut w = if start || r.right() - x <= first + 2.0 { first } else { 2.0 };
        w = w.min(r.right() - x);
        let last = x + w >= r.right() - 0.01;
        let c = at(((x + w / 2.0 - r.x) / r.w).clamp(0.0, 1.0));
        p.scene.rounded(Rect::new(x, r.y, w, r.h), ends(start, last), color(c), 0.0, Color::CLEAR);
        x += w
    }
}
/// All the shades of a hue: whiter to the left, darker to the bottom.
pub fn shades(p: &mut Painter, r: Rect, hue: f32) {
    let full = Rgba::from(Hsv { h: hue, s: 1.0, v: 1.0 });
    let n = r.w.round() as usize;
    for i in 0..n {
        let c = Rgba::WHITE.mix(full, (i as f32 + 0.5) / n as f32);
        // Each column is exact: a shade gets darker in a straight line.
        p.scene.gradient(Rect::new(r.x + i as f32, r.y, 1.0, r.h), [0.0; 4], (color(c), Color::BLACK), 0.0, Color::CLEAR)
    }
}
/// What one drags, with the colour under it. It grows with `grip`, the hand on it: the colour shows around the pointer.
pub fn knob(p: &mut Painter, x: f32, y: f32, c: Rgba, grip: f32) {
    let at = |r: f32| Rect::new(x - r, y - r, r * 2.0, r * 2.0);
    let (out, inner) = (8.0 + 2.0 * grip, 5.0 + 2.5 * grip);
    p.scene.shadow(at(out).moved(0.0, 1.0), out, 4.0 + 2.0 * grip, Color(0x00000059));
    p.round(at(out), out, Ink::WHITE);
    p.scene.rounded(at(inner), [inner; 4], color(c.opaque()), 0.0, Color::CLEAR)
}

/// A colour of the document laid on one of the interface.
pub fn over(under: Ink, c: Rgba) -> Ink {
    let on = |u: Color| color(Rgba::of(u.0).mix(c.opaque(), c.a));
    Ink { dark: on(under.dark), light: on(under.light) }
}
