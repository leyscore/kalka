// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A picture cropped by hand: the whole of it shows over the canvas, to be moved and resized behind the
//! layer that lets a part of it be seen.
use super::pictures::Open;
use super::write::Spot;
use crate::Kalka;
use kalka_doc::Id;
use kalka_edit::{Frame, Sight};
use kalka_gfx::{Gpu, Picture};
use kalka_style::Scale;
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Cursor, Ink, Key, Mods, Painter, Pointer, Rect};
use kalka_vector::{Pt, pt};

/// Where a picture is, `[x, y, w, h]` in shares of its layer.
pub(super) type Place = [f32; 4];

/// The picture in hand.
pub struct Crop {
    of: Spot,
    id: Id,
    /// The document it is in.
    tab: u64,
    address: String,
    /// Its own size, once it is read.
    size: Option<(f32, f32)>,
    /// Read, and not yet on the card.
    read: Option<Open>,
    shown: Option<Picture>,
    held: Option<Held>,
    /// Put down: the card gives back its place before the next frame.
    done: bool,
}
struct Held {
    /// The corner that moves, 0 or 1 across and down; none when the whole picture does.
    corner: Option<(f32, f32)>,
    from: Pt,
    was: Place,
    moved: bool,
}

/// How near a corner has to be, and an edge to be lined up with, in points.
const NEAR: f32 = 8.0;
const LINES_UP: f32 = 5.0;

pub fn start(k: &mut Kalka, of: Spot) {
    k.follow_design();
    // A style has no place on the canvas.
    let ([id], None) = (k.now().edit.picked(), k.design.style()) else { return };
    let id = *id;
    let Some(f) = k.design.hand().seen.as_ref().and_then(|s| s.paint(of)).filter(|f| f.kind.is_media() && !f.image.is_empty()) else { return };
    k.pop = None;
    k.open_picture(&f.image, super::pictures::WHOLE);
    k.design.crop = Some(Crop { of, id, tab: k.now().care.id, address: f.image, size: None, read: None, shown: None, held: None, done: false })
}
pub(super) fn opened(k: &mut Kalka, address: &str, open: Option<Open>) {
    if let (Some(c), Some(o)) = (k.design.crop.as_mut().filter(|c| c.address == address), open) {
        c.size = Some(o.size);
        c.read = Some(o)
    }
}

/// Whether the picture in hand can be moved: its size is read. For tests.
pub fn is_ready(k: &Kalka) -> bool {
    in_hand(k).is_some_and(|c| c.size.is_some())
}
fn stop(k: &mut Kalka) {
    if let Some(c) = &mut k.design.crop {
        c.done = true
    }
}
fn in_hand(k: &Kalka) -> Option<&Crop> {
    k.design.crop.as_ref().filter(|c| !c.done)
}
/// Where the picture is now: as the document says, else as it covers the layer.
fn place(k: &Kalka, c: &Crop, layer: &Frame) -> Option<Place> {
    let f = k.design.hand().seen.as_ref()?.paint(c.of)?;
    Some(f.crop().unwrap_or_else(|| covering(c.size.unwrap_or((layer.r.w, layer.r.h)), (layer.r.w, layer.r.h))))
}
pub(super) fn covering(picture: (f32, f32), layer: (f32, f32)) -> Place {
    let (w, h) = (picture.0 / layer.0.max(0.01), picture.1 / layer.1.max(0.01));
    let most = w.min(h).max(1e-6);
    let (w, h) = (w / most, h / most);
    [(1.0 - w) / 2.0, (1.0 - h) / 2.0, w, h]
}
/// The layer and the picture of what is in hand.
fn laid(k: &Kalka) -> Option<(&Crop, Frame, Place)> {
    let c = in_hand(k)?;
    let f = k.now().canvas.as_ref()?.frame_of(&k.now().edit.doc, c.id)?;
    let p = place(k, c, &f)?;
    Some((c, f, p))
}
const CORNERS: [(f32, f32); 4] = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)];
/// What a press at this point of the canvas takes.
fn under(k: &Kalka, (x, y): (f32, f32)) -> Option<Option<(f32, f32)>> {
    let (_, f, [px, py, pw, ph]) = laid(k)?;
    let e = &k.now().edit;
    let near = NEAR / e.camera.zoom;
    let to = e.camera.to_canvas(x, y);
    let to = pt(to.0, to.1);
    let corner = CORNERS.into_iter().map(|c| (c, f.at(px + c.0 * pw, py + c.1 * ph).dist(to))).min_by(|a, b| a.1.total_cmp(&b.1))?;
    if corner.1 <= near as f64 {
        return Some(Some(corner.0));
    }
    let s = share(&f, to)?;
    let inside = |v: f64, from: f32, long: f32| v >= from as f64 && v <= (from + long) as f64;
    (inside(s.x, px, pw) && inside(s.y, py, ph)).then_some(None)
}
/// A point of the canvas in shares of the layer.
pub(super) fn share(f: &Frame, p: Pt) -> Option<Pt> {
    let p = f.back(p)?;
    Some(pt((p.x - f.r.x as f64) / f.r.w.max(0.01) as f64, (p.y - f.r.y as f64) / f.r.h.max(0.01) as f64))
}

/// What the pointer does while a picture is in hand. `false` leaves it to the canvas.
pub fn pointer(k: &mut Kalka, p: &Pointer) -> bool {
    if p.act == Act::Down && in_hand(k).is_some() {
        // The panel reads less often while the computer is busy: a press takes the picture where it is by now.
        k.design.reader.hurry();
        k.follow_design();
    }
    let Some(c) = in_hand(k) else { return false };
    // Before the size of the picture is read, where it is would be a guess, and a drag would keep it.
    let known = c.size.is_some() || k.design.hand().seen.as_ref().and_then(|s| s.paint(c.of)).is_some_and(|f| f.crop().is_some());
    match p.act {
        Act::Down if p.button == Button::Left && !known => true,
        Act::Down if p.button == Button::Left => {
            let at = k.now().edit.camera.to_canvas(p.x, p.y);
            let got = under(k, (p.x, p.y)).zip(laid(k)).and_then(|(corner, (_, f, was))| Some(Held { corner, from: share(&f, pt(at.0, at.1))?, was, moved: false }));
            let taken = got.is_some();
            if let Some(c) = &mut k.design.crop {
                c.held = got;
                // A press beside the picture is for what is there.
                c.done = !taken
            }
            taken
        }
        Act::Down => {
            stop(k);
            false
        }
        Act::Drag | Act::Up => {
            if c.held.is_none() {
                return false;
            }
            drag(k, p, p.act == Act::Up);
            true
        }
        Act::Hover => true,
        _ => false,
    }
}
fn drag(k: &mut Kalka, p: &Pointer, last: bool) {
    let at = k.now().edit.camera.to_canvas(p.x, p.y);
    let zoom = k.now().edit.camera.zoom;
    let Some((c, f, _)) = laid(k) else { return };
    let (Some(h), Some(to)) = (&c.held, share(&f, pt(at.0, at.1))) else { return };
    let of = c.of;
    let by = ((to.x - h.from.x) as f32, (to.y - h.from.y) as f32);
    let near = (LINES_UP / (zoom * f.r.w.max(0.01)), LINES_UP / (zoom * f.r.h.max(0.01)));
    let to = match h.corner {
        None => moved(h.was, by, p.mods.shift, near),
        Some(corner) => resized(h.was, corner, by, p.mods.alt),
    };
    let moves = h.moved || by != (0.0, 0.0);
    if let Some(c) = &mut k.design.crop {
        if last {
            c.held = None
        } else if let Some(h) = &mut c.held {
            h.moved = moves
        }
    }
    if moves {
        write(k, of, to, !last)
    }
}
fn write(k: &mut Kalka, of: Spot, to: Place, held: bool) {
    k.redesign("Crop image", held, |p| p.paint(of, |f| f.set_crop(to)))
}
/// Its edges stick to those of the layer. `straight` keeps it on a line.
fn moved(was: Place, by: (f32, f32), straight: bool, near: (f32, f32)) -> Place {
    let [x, y, w, h] = was;
    let across = by.0.abs() / near.0 >= by.1.abs() / near.1;
    let one = |from: f32, by: f32, long: f32, near: f32, on: bool| {
        if !on {
            return from;
        }
        let to = from + by;
        [0.0, 1.0 - long, (1.0 - long) / 2.0].into_iter().find(|v| (v - to).abs() < near).unwrap_or(to)
    };
    [one(x, by.0, w, near.0, !straight || across), one(y, by.1, h, near.1, !straight || !across), w, h]
}
/// Keeps its proportions, about the corner across or about its middle.
fn resized(was: Place, corner: (f32, f32), by: (f32, f32), middle: bool) -> Place {
    let [x, y, w, h] = was;
    let grows = |c: f32, by: f32, long: f32| (if c > 0.5 { by } else { -by }) * if middle { 2.0 } else { 1.0 } / long;
    let (a, b) = (grows(corner.0, by.0, w), grows(corner.1, by.1, h));
    let most = (1.0 + if a.abs() > b.abs() { a } else { b }).clamp(0.02 / w.min(h), 1000.0);
    let (to_w, to_h) = (w * most, h * most);
    let keep = |from: f32, long: f32, to: f32, c: f32| from + (long - to) * if middle { 0.5 } else { 1.0 - c };
    [keep(x, w, to_w, corner.0), keep(y, h, to_h, corner.1), to_w, to_h]
}

/// Keys that are for the picture. `true` when it was one.
pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    if in_hand(k).is_none() || mods.cmd || mods.alt {
        return false;
    }
    let by = if mods.shift { k.own.prefs.big_nudge } else { k.own.prefs.nudge };
    let (dx, dy) = match key {
        Key::Esc | Key::Enter => {
            stop(k);
            return true;
        }
        Key::Left => (-by, 0.0),
        Key::Right => (by, 0.0),
        Key::Up => (0.0, -by),
        Key::Down => (0.0, by),
        _ => return false,
    };
    if let Some((c, f, [x, y, w, h])) = laid(k) {
        write(k, c.of, [x + dx / f.r.w.max(0.01), y + dy / f.r.h.max(0.01), w, h], false)
    }
    true
}

pub fn cursor(k: &Kalka, x: f32, y: f32) -> Option<Cursor> {
    let c = in_hand(k)?;
    let on = match &c.held {
        Some(h) => h.corner,
        None => under(k, (x, y))?,
    };
    Some(match on {
        Some((x, y)) if x == y => Cursor::SizeNwSe,
        Some(_) => Cursor::SizeNeSw,
        None if c.held.is_some() => Cursor::Grabbing,
        None => Cursor::Grab,
    })
}

impl Kalka {
    /// Before each frame: gives the picture to the card, and lets go of what is not cropped any more.
    pub(crate) fn follow_crop(&mut self, gpu: &mut Gpu) {
        let Some(c) = &self.design.crop else { return };
        let e = self.tabs.get(self.tab).filter(|t| t.care.id == c.tab).map(|t| &t.edit);
        let on = e.is_some_and(|e| e.picked() == [c.id] && self.design.style().is_none() && e.tool.picks() && e.typing().is_none() && e.points().is_none())
            && !self.settings.is_open()
            && self.design.hand().seen.as_ref().and_then(|s| s.paint(c.of)).is_some_and(|f| f.image == c.address && f.scale == Scale::Crop);
        let Some(c) = &mut self.design.crop else { return };
        if c.done || !on {
            if let Some(p) = c.shown.take() {
                gpu.free(p)
            }
            self.design.crop = None
        } else if let Some(o) = c.read.take() {
            c.shown = gpu.add(o.pixels.width(), o.pixels.height(), &o.pixels)
        }
    }
}

/// Draws what the layer hides of the picture, faded, and its corners. `false` with none in hand.
pub fn draw(k: &Kalka, p: &mut Painter, r: Rect) -> bool {
    let Some((c, f, [x, y, w, h])) = laid(k) else { return false };
    let e = &k.now().edit;
    let corners = CORNERS.map(|c| crate::stage::seen(e, r, f.at(x + c.0 * w, y + c.1 * h)));
    if let Some(shown) = c.shown.filter(|_| f.m.is_same()) {
        let all = Rect::between(corners[0], corners[2]);
        let hole = e.camera.rect_to_view(f.r).moved(r.x, r.y).cut(&all);
        // Around the layer only: it paints its own part, and what is in front of it stays clear.
        let beside = [
            Rect::new(all.x, all.y, all.w, hole.y - all.y),
            Rect::new(all.x, hole.bottom(), all.w, all.bottom() - hole.bottom()),
            Rect::new(all.x, hole.y, hole.x - all.x, hole.h),
            Rect::new(hole.right(), hole.y, all.right() - hole.right(), hole.h),
        ];
        for b in if hole.is_empty() { [all, Rect::default(), Rect::default(), Rect::default()] } else { beside } {
            if !b.is_empty() {
                p.scene.push_clip(b);
                p.scene.image(all, shown, 0.0, 0.35);
                p.scene.pop_clip()
            }
        }
    }
    for i in 0..4 {
        p.line(corners[i], corners[(i + 1) % 4], 1.0, ACCENT)
    }
    for (x, y) in corners {
        let h = Rect::new(x - 4.0, y - 4.0, 8.0, 8.0);
        p.fill(h, Ink::WHITE);
        p.outline(h.grown(-0.5), 1.0, ACCENT)
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_moves_and_grows_behind_its_layer() {
        let all = covering((400.0, 100.0), (100.0, 100.0));
        assert_eq!(all, [-1.5, 0.0, 4.0, 1.0]);
        let near = (0.05, 0.05);
        assert_eq!(moved(all, (0.5, 0.3), false, near), [-1.0, 0.3, 4.0, 1.0]);
        // Its left edge sticks to the layer's, and Shift keeps it on its line.
        assert_eq!(moved(all, (1.47, 0.3), true, near), [0.0, 0.0, 4.0, 1.0]);
        assert_eq!(resized([0.0, 0.0, 2.0, 1.0], (1.0, 1.0), (2.0, 0.0), false), [0.0, 0.0, 4.0, 2.0]);
        assert_eq!(resized([0.0, 0.0, 2.0, 1.0], (0.0, 0.0), (-2.0, 0.0), false), [-2.0, -1.0, 4.0, 2.0]);
        assert_eq!(resized([0.0, 0.0, 2.0, 1.0], (1.0, 1.0), (1.0, 0.0), true), [-1.0, -0.5, 4.0, 2.0]);
        // It never turns inside out.
        assert!(resized([0.0, 0.0, 2.0, 1.0], (1.0, 1.0), (-9.0, 0.0), false)[3] > 0.0)
    }
}
