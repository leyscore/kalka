// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The names over what stands on the canvas: artboards, sections in their own colour, components. They are
//! also handles: a press on one takes its layer, whatever is in it.
use crate::design::swatch;
use crate::marks::Seen;
use kalka_canvas::Canvas;
use kalka_doc::{Id, name};
use kalka_edit::{Editor, Holder, Press, holder_of};
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Ink, Painter, Rect, txt};
use std::cell::RefCell;
use std::collections::HashSet;

/// Where each name was drawn last, in the view: only the painter knows how wide words are.
#[derive(Default)]
pub struct State(RefCell<Vec<(Id, Rect)>>);

/// Further out, names cut to a few letters would lie over the row above.
const LEAST_ZOOM: f32 = 0.1;
const LEAST_WIDTH: f32 = 24.0;
const TAG_H: f32 = 24.0;
const GAP: f32 = 6.0;
/// What a section without a colour is shown with.
const SECTION: Rgba = Rgba { r: 0.37, g: 0.37, b: 0.37, a: 1.0 };

impl State {
    /// The layer whose name is there, the one drawn last first.
    pub fn at(&self, x: f32, y: f32) -> Option<Id> {
        self.0.borrow().iter().rev().find(|n| n.1.holds(x, y)).map(|n| n.0)
    }
}

/// Starts to hold the layer whose name is under a press.
pub fn press(e: &mut Editor, s: &State, p: Press) -> bool {
    let Some(id) = s.at(p.x, p.y).filter(|id| !p.pan && e.tool.picks() && e.points().is_none() && e.doc.is_layer(*id) && !e.is_locked(*id)) else { return false };
    e.press_name(id, p);
    true
}

pub fn draw(e: &Seen, c: &Canvas, p: &mut Painter, r: Rect, s: Option<&State>) {
    let mut drawn = vec![];
    let picked: HashSet<Id> = e.picked.iter().copied().collect();
    for (id, b) in c.boards() {
        one(e, &picked, c, p, r, (id, b), false, &mut drawn)
    }
    if let Some(s) = s {
        s.0.replace(drawn);
    }
}

fn one(e: &Seen, picked: &HashSet<Id>, c: &Canvas, p: &mut Painter, r: Rect, (id, b): (Id, Rect), inside: bool, drawn: &mut Vec<(Id, Rect)>) {
    let v = e.camera.rect_to_view(b);
    if v.x > r.w || v.right() < 0.0 || v.y - TAG_H - GAP > r.h || v.bottom() < 0.0 {
        return;
    }
    let section = holder_of(e.doc, id) == Some(Holder::Section);
    let lit = picked.contains(&id) || e.hover == Some(id);
    let words = e.doc.layer_name(id);
    let place = if section {
        tag(e, p, r, &v, id, &words, inside)
    } else if v.w >= LEAST_WIDTH && e.camera.zoom >= LEAST_ZOOM {
        let component = e.doc.attr(id, name::KALKA_TYPE).starts_with("component");
        let ink = if component { COMPONENT } else if lit { ACCENT_TEXT } else { INK_FAINT };
        let at = Rect::new(v.x, v.y - 20.0, 0.0, 17.0);
        let icon = if component { 14.0 } else { 0.0 };
        if component {
            p.icon(Icon::Component, Rect::new(r.x + at.x, r.y + at.y + 3.0, 10.0, 10.0), ink)
        }
        let wide = p.words_in(&words, txt(12.0).color(ink), r.x + at.x + icon, r.y + at.y, v.w - icon);
        Some(Rect { w: wide + icon, ..at })
    } else {
        None
    };
    drawn.extend(place.map(|p| (id, p)));
    if section {
        // One too narrow has no name, nor what is in it.
        for (l, b) in c.rects_in(e.doc, id).filter(|l| l.1.w * e.camera.zoom >= LEAST_WIDTH) {
            // Frames and sections, not what is only drawn there.
            if matches!(holder_of(e.doc, l), Some(Holder::Section | Holder::Frame)) {
                one(e, picked, c, p, r, (l, b), true, drawn)
            }
        }
    }
}

/// A section's: a tag of its colour over it, or in its corner when it is in another.
fn tag(e: &Seen, p: &mut Painter, r: Rect, v: &Rect, id: Id, words: &str, inside: bool) -> Option<Rect> {
    let (x, y) = if inside { (v.x + GAP, v.y + GAP) } else { (v.x, v.y - TAG_H - GAP) };
    let room = v.w - if inside { 2.0 * GAP } else { 0.0 };
    if room < LEAST_WIDTH {
        return None;
    }
    let ground = Rgba::parse(&e.doc.look(id, "background-color")).filter(|c| c.a > 0.0).unwrap_or(SECTION);
    let ground = swatch::over(CANVAS, ground);
    let ink = readable(ground);
    let look = txt(11.0).semibold().color(ink);
    let wide = (p.width(words, look) + 2.0 * GAP).min(room);
    let at = Rect::new(x, y, wide, TAG_H);
    p.round(at.moved(r.x, r.y), 5.0, ground);
    p.words_in(words, look, r.x + x + GAP, r.y + y + (TAG_H - look.line_height()) / 2.0, wide - 2.0 * GAP + 0.5);
    Some(at)
}
/// White or black, whichever is read on it in each theme.
fn readable(ground: Ink) -> Ink {
    let of = |light| {
        let c = Rgba::of(ground.of(light).0);
        if 0.299 * c.r + 0.587 * c.g + 0.114 * c.b > 0.6 { Ink::BLACK } else { Ink::WHITE }.of(light)
    };
    Ink { dark: of(false), light: of(true) }
}
