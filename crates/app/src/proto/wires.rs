// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The prototype over the canvas: an arrow for each link, the handle that makes one, and where overlays
//! placed by hand open.
use super::edits;
use crate::Kalka;
use kalka_canvas::Canvas;
use kalka_doc::Id;
use kalka_edit::{Editor, Tool};
use kalka_proto::frame::{self, Place};
use kalka_proto::{Do, Link, model};
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Painter, Pointer, Rect, txt};

/// The blue of the prototype, the same in both themes.
const WIRE: Ink = Ink::same(0x0d99ffff);
/// From the layer to the middle of its handle.
const GAP: f32 = 12.0;
const REACH: f32 = 9.0;
/// The most arrows drawn at once: more than that is a tangle nobody reads.
const MOST: usize = 300;

/// What the pointer is doing to the prototype.
#[derive(Clone, Copy, Debug)]
pub(super) enum Wiring {
    /// A link pulled from a layer to a point of the view, over a screen it can go to.
    Pull { from: Id, x: f32, y: f32, over: Option<Id> },
    /// An overlay placed by hand being moved: the pointer is this far from its corner.
    Place { from: Id, at: edits::At, dx: f32, dy: f32 },
}

/// The arrows show with the tab, and leave the canvas to a tool.
fn shows(k: &Kalka) -> bool {
    k.design.prototype && !k.bare && k.now().edit.tool == Tool::Move
}
fn box_of(e: &Editor, c: &Canvas, id: Id) -> Option<Rect> {
    c.rect_of(&e.doc, id)
}
/// Where the handle of the picked layer is in the view.
fn handle(e: &Editor, c: &Canvas) -> Option<(f32, f32)> {
    if e.is_busy() {
        return None;
    }
    let r = e.camera.rect_to_view(box_of(e, c, e.one()?)?);
    Some((r.right() + GAP, r.y + r.h / 2.0))
}
fn is_on_handle(e: &Editor, c: &Canvas, x: f32, y: f32) -> bool {
    handle(e, c).is_some_and(|h| (h.0 - x).abs() <= REACH && (h.1 - y).abs() <= REACH)
}
/// The pointer is over something of the prototype.
pub fn over(k: &Kalka, x: f32, y: f32) -> bool {
    let t = k.now();
    shows(k) && t.canvas.as_ref().is_some_and(|c| is_on_handle(&t.edit, c, x, y))
}

/// The overlays placed by hand that the picked layer opens, where they open.
fn placed(e: &Editor, c: &Canvas) -> Vec<(edits::At, Id, Rect)> {
    let mut out = vec![];
    let Some((id, from)) = e.one().and_then(|i| Some((i, box_of(e, c, i)?))) else { return out };
    for (r, one) in model::read(&e.doc, id).iter().enumerate() {
        for (i, a) in one.actions.iter().enumerate().filter(|(_, a)| a.is(Do::Overlay)) {
            let Some(to) = e.doc.by_kalka_id(&a.to).filter(|to| frame::place(&e.doc, *to) == Place::ByHand) else { continue };
            let Some(size) = box_of(e, c, to) else { continue };
            let o = a.offset.unwrap_or((0.0, from.h));
            out.push((edits::At::reaction(r).then(i), to, Rect::new(from.x + o.0, from.y + o.1, size.w, size.h)))
        }
    }
    out
}

/// What the pointer does to the prototype's own marks. `false` when it is for the editor.
pub fn pointer(k: &mut Kalka, p: &Pointer) -> bool {
    if !shows(k) {
        k.proto.wiring = None;
        return false;
    }
    let at = k.tab;
    let t = &mut k.tabs[at];
    let Some(c) = &t.canvas else { return false };
    let e = &mut t.edit;
    let here = e.camera.to_canvas(p.x, p.y);
    match (p.act, k.proto.wiring) {
        (Act::Down, _) if p.button == Button::Left => {
            k.proto.wiring = match e.one() {
                Some(from) if is_on_handle(e, c, p.x, p.y) => Some(Wiring::Pull { from, x: p.x, y: p.y, over: None }),
                Some(from) => placed(e, c).into_iter().rev().find(|x| x.2.holds(here.0, here.1)).map(|(at, _, r)| Wiring::Place { from, at, dx: here.0 - r.x, dy: here.1 - r.y }),
                None => None,
            };
            if let Some(Wiring::Place { .. }) = k.proto.wiring {
                e.doc.begin("Move an overlay")
            }
            k.proto.wiring.is_some()
        }
        (Act::Drag, Some(Wiring::Pull { from, .. })) => {
            // Near an edge the canvas follows.
            let by = |at: f32, long: f32| if at < 40.0 { 14.0 } else if at > long - 40.0 { -14.0 } else { 0.0 };
            e.camera.pan(by(p.x, e.view.0), by(p.y, e.view.1));
            let own = e.doc.artboard_of(from);
            let hit = c.boards().rev().find(|(_, b)| b.holds(here.0, here.1)).map(|b| b.0);
            let over = hit.filter(|b| Some(*b) != own && !e.doc.is_text_layer(*b));
            k.proto.wiring = Some(Wiring::Pull { from, x: p.x, y: p.y, over });
            true
        }
        (Act::Drag, Some(Wiring::Place { from, at, dx, dy })) => {
            if let Some(r) = box_of(e, c, from) {
                let mut all = model::read(&e.doc, from);
                if let Some(a) = edits::action_at(&mut all, at) {
                    a.offset = Some(((here.0 - dx - r.x).round(), (here.1 - dy - r.y).round()));
                    model::write(&mut e.doc, from, &all)
                }
            }
            true
        }
        (Act::Up, Some(w)) => {
            k.proto.wiring = None;
            match w {
                Wiring::Place { .. } => e.doc.commit(),
                Wiring::Pull { from, over: Some(to), .. } => edits::lead(k, from, to),
                _ => {}
            }
            true
        }
        _ => false,
    }
}

/// Where clicks lead, under the selection: a line over its size would hide it.
pub fn paint_links(k: &Kalka, p: &mut Painter, r: Rect) {
    let tab = k.now();
    let (Some(c), e, true) = (&tab.canvas, &tab.edit, shows(k)) else { return };
    let on = |id: Id| box_of(e, c, id).map(|b| e.camera.rect_to_view(b).moved(r.x, r.y));
    let mine = |l: &&Link| e.picked().is_empty() || e.picked().iter().any(|s| *s == l.from || e.doc.is_inside(l.from, *s));
    let goes = |l: &&Link| !matches!(l.kind, Do::ScrollTo | Do::ChangeTo);
    let wires = k.proto.web.links.iter().filter(goes).filter(mine).filter_map(|l| Some(Wire::between(on(l.from)?, on(l.to)?)));
    for w in wires.filter(|w| w.around().touches(&r)).take(MOST) {
        w.draw(p)
    }
}
pub fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let tab = k.now();
    let (Some(c), e, true) = (&tab.canvas, &tab.edit, shows(k)) else { return };
    let view = |b: Rect| e.camera.rect_to_view(b).moved(r.x, r.y);
    let on = |id: Id| box_of(e, c, id).map(view);
    for (_, to, b) in placed(e, c) {
        let b = view(b);
        p.fill(b, WIRE.fade(0.08));
        p.scene.outline(b, kalka_gfx::Line { width: 1.0, color: WIRE.of(p.light), dash: (4.0, 3.0) });
        p.words_in(&e.doc.layer_name(to), txt(11.0).medium().color(WIRE), b.x, b.y - 18.0, b.w.max(60.0));
    }
    match k.proto.wiring {
        Some(Wiring::Pull { from, x, y, over }) => {
            let Some(from) = on(from) else { return };
            match over.and_then(on) {
                Some(o) => {
                    p.outline(o, 2.0, WIRE);
                    Wire::between(from, o).draw(p)
                }
                None => Wire::to_point(from, r.x + x, r.y + y).draw(p),
            }
        }
        Some(Wiring::Place { .. }) => {}
        None => {
            if let Some((x, y)) = handle(e, c) {
                let at = Rect::new(r.x + x - 6.0, r.y + y - 6.0, 12.0, 12.0);
                p.round(at, 6.0, WIRE);
                p.round(at.grown(-2.0), 4.0, Ink::WHITE)
            }
        }
    }
}

/// A curve from a layer's side to a screen's: two ends, and how far each goes straight, signed.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Wire {
    from: (f32, f32),
    to: (f32, f32),
    out: f32,
    into: f32,
}
impl Wire {
    fn between(a: Rect, b: Rect) -> Wire {
        let to_y = b.y + (b.h / 2.0).min(40.0);
        // It leaves by the side of where it goes.
        let right = b.x + b.w / 2.0 >= a.x + a.w / 2.0;
        let x = if right { a.right() } else { a.x };
        // Frames over one another: the curve goes around by one side.
        let apart = if right { b.x > a.right() } else { b.right() < a.x };
        let left_side = right == apart;
        let to = (if left_side { b.x } else { b.right() }, to_y);
        let reach = ((to.0 - x).abs() / 2.0).max(40.0);
        Wire { from: (x, a.y + a.h / 2.0), to, out: if right { reach } else { -reach }, into: if left_side { -reach } else { reach } }
    }
    fn to_point(a: Rect, x: f32, y: f32) -> Wire {
        let right = x >= a.x + a.w / 2.0;
        let from = (if right { a.right() } else { a.x }, a.y + a.h / 2.0);
        let reach = ((x - from.0).abs() / 2.0).max(40.0) * if right { 1.0 } else { -1.0 };
        Wire { from, to: (x, y), out: reach, into: -reach }
    }
    fn around(&self) -> Rect {
        let far = self.out.abs().max(self.into.abs());
        let r = Rect::between((self.from.0.min(self.to.0), self.from.1.min(self.to.1)), (self.from.0.max(self.to.0), self.from.1.max(self.to.1)));
        Rect::new(r.x - far, r.y - 10.0, r.w + 2.0 * far, r.h + 20.0)
    }
    fn at(&self, t: f32) -> (f32, f32) {
        let u = 1.0 - t;
        let (a, b, c, d) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
        (a * self.from.0 + b * (self.from.0 + self.out) + c * (self.to.0 + self.into) + d * self.to.0, (a + b) * self.from.1 + (c + d) * self.to.1)
    }
    /// A dot where it starts and a point where it ends.
    fn draw(&self, p: &mut Painter) {
        let long = (self.to.0 - self.from.0).abs() + (self.to.1 - self.from.1).abs() + self.out.abs();
        let n = (long / 12.0).clamp(12.0, 64.0) as usize;
        let mut last = self.from;
        for i in 1..=n {
            let next = self.at(i as f32 / n as f32);
            p.line(last, next, 2.0, WIRE);
            last = next
        }
        p.round(Rect::new(self.from.0 - 3.0, self.from.1 - 3.0, 6.0, 6.0), 3.0, WIRE);
        let back = 8.0 * self.into.signum();
        for y in [-5.0, 5.0] {
            p.line(self.to, (self.to.0 + back, self.to.1 + y), 2.0, WIRE)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wire_leaves_by_the_side_of_where_it_goes() {
        let a = Rect::new(0.0, 0.0, 100.0, 40.0);
        let right = Wire::between(a, Rect::new(300.0, 0.0, 200.0, 200.0));
        assert_eq!((right.from, right.to, right.out > 0.0, right.into < 0.0), ((100.0, 20.0), (300.0, 40.0), true, true));
        let left = Wire::between(a, Rect::new(-300.0, 0.0, 200.0, 20.0));
        assert_eq!((left.from.0, left.to), (0.0, (-100.0, 10.0)));
        // One over the other: around by the right.
        let under = Wire::between(a, Rect::new(0.0, 100.0, 100.0, 100.0));
        assert_eq!((under.from.0, under.to.0, under.into > 0.0), (100.0, 100.0, true));
        assert!(under.around().holds(under.at(0.5).0, under.at(0.5).1))
    }
}
