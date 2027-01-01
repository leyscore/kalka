// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where a layer stands in what holds it, and how its style says so: by which of `left`, `right` and
//! `width` are written, and in what. A layer that is moved or resized keeps being held the same way.
use crate::flow::place_of;
use crate::{Editor, Sight};
use kalka_doc::{Doc, Id, px, px_text};
use kalka_gfx::Rect;
use kalka_style::props::restyle;
pub use kalka_style::Pin;
use kalka_style::Said;

/// One direction, and the names its declarations have in it.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Axis {
    X,
    Y,
}
impl Axis {
    pub const BOTH: [Axis; 2] = [Axis::X, Axis::Y];
    pub fn other(self) -> Axis {
        if self == Axis::X { Axis::Y } else { Axis::X }
    }
    pub(crate) fn near(self) -> &'static str {
        if self == Axis::X { "left" } else { "top" }
    }
    pub(crate) fn far(self) -> &'static str {
        if self == Axis::X { "right" } else { "bottom" }
    }
    pub(crate) fn size(self) -> &'static str {
        if self == Axis::X { "width" } else { "height" }
    }
    pub(crate) fn from(self, r: &Rect) -> f32 {
        if self == Axis::X { r.x } else { r.y }
    }
    pub(crate) fn long(self, r: &Rect) -> f32 {
        if self == Axis::X { r.w } else { r.h }
    }
    pub(crate) fn to(self, r: &Rect) -> f32 {
        self.from(r) + self.long(r)
    }
    pub(crate) fn mid(self, r: &Rect) -> f32 {
        self.from(r) + self.long(r) / 2.0
    }
}

/// What gives a layer its place, taken away.
pub(crate) const PLACE: [(&str, &str); 6] = [("position", ""), ("left", ""), ("top", ""), ("right", ""), ("bottom", ""), ("inset", "")];

/// Has a layer take the place its parent gives it.
pub(crate) fn settle(d: &mut Doc, id: Id) {
    let css = kalka_style::flow::settled(Said::of(d), id);
    restyle(d, id, &css)
}

/// Whether a layer stands where it is told to, whatever its parent lays out.
pub fn floats(d: &Doc, id: Id) -> bool {
    d.is_artboard(id) || matches!(&*d.look(id, "position"), "absolute" | "fixed")
}

pub fn pin_of(d: &Doc, id: Id, a: Axis) -> Pin {
    let (near, far) = (d.look(id, a.near()), d.look(id, a.far()));
    let auto = |v: &str| v.is_empty() || v == "auto";
    if near.starts_with("calc(50%") {
        Pin::Middle
    } else if near.ends_with('%') {
        Pin::Scale
    } else if !auto(&near) && !auto(&far) && auto(&d.look(id, a.size())) {
        Pin::Both
    } else if auto(&near) && !auto(&far) {
        Pin::End
    } else {
        Pin::Start
    }
}

/// The part of a frame that what stands freely in it is placed in: within its borders.
pub(crate) fn room(d: &Doc, s: &impl Sight, id: Id) -> Option<Rect> {
    let r = kalka_style::flow::room(Said::of(d), id, place_of(&s.frame_of(d, id)?.r));
    Some(Rect::new(r.x, r.y, r.w, r.h))
}

/// A length of a style, for a share of `all`: `12px`, `50%`, `calc(50% - 12px)`.
pub(crate) fn length(v: &str, all: f32) -> Option<f32> {
    if let Some(inner) = v.strip_prefix("calc(").and_then(|v| v.strip_suffix(')')) {
        let (a, b) = inner.split_once(" - ").map(|(a, b)| (a, (b, -1.0))).or_else(|| inner.split_once(" + ").map(|(a, b)| (a, (b, 1.0))))?;
        return Some(length(a.trim(), all)? + length(b.0.trim(), all)? * b.1);
    }
    match v.strip_suffix('%') {
        Some(n) => Some(n.trim().parse::<f32>().ok()? / 100.0 * all),
        None => px(v),
    }
}
/// A place moved, still said the way it was. `None` when it is not said in a way that can be.
pub(crate) fn moved(v: &str, all: f32, by: f32, land: fn(f32, f32) -> f32) -> Option<String> {
    let from = length(v, all)?;
    let to = from + by;
    Some(if v.starts_with("calc(50%") {
        half(to - all / 2.0)
    } else if v.ends_with('%') && all > 0.0 {
        share(to / all)
    } else {
        px_text(if by == 0.0 { to } else { land(from, by) })
    })
}
/// Where a side lands: just there, on a whole pixel, or near where it was.
pub(crate) fn just(from: f32, by: f32) -> f32 {
    from + by
}
fn whole(from: f32, by: f32) -> f32 {
    (from + by).round()
}
/// On whole pixels, except that what stands between two can be moved by less than one: it would jump to the next at the
/// first touch. The whole pixels hold it when it comes by.
pub(crate) fn near_by(from: f32, by: f32) -> f32 {
    let to = from + by;
    let is_between = (from - from.round()).abs() > 0.005;
    if is_between && by.abs() < 1.0 && (to - to.round()).abs() > 0.1 { to } else { to.round() }
}
fn half(off: f32) -> String {
    let off = off.round();
    format!("calc(50% {} {})", if off < 0.0 { '-' } else { '+' }, px_text(off.abs()))
}
fn share(v: f32) -> String {
    format!("{}%", (v * 1e4).round() / 100.0)
}

/// Writes where a free layer stands in the room its parent gives it, the way it is pinned. `sized` says
/// which sizes are new; the others stay as they are written.
pub(crate) fn stand(d: &mut Doc, id: Id, room: &Rect, r: &Rect, sized: (bool, bool)) {
    let mut out: Vec<(&str, String)> = vec![];
    for (a, sized) in [(Axis::X, sized.0), (Axis::Y, sized.1)] {
        let (at, size, all) = (a.from(r) - a.from(room), a.long(r), a.long(room));
        let end = px_text(all - at - size);
        let pin = pin_of(d, id, a);
        match pin {
            Pin::Start => {
                out.push((a.near(), px_text(at)));
                out.push((a.far(), String::new()))
            }
            Pin::End => out.push((a.far(), end)),
            Pin::Both => {
                out.push((a.near(), px_text(at)));
                out.push((a.far(), end));
                continue;
            }
            Pin::Middle => {
                out.push((a.near(), half(at - all / 2.0)))
            }
            Pin::Scale if all <= 0.0 => {}
            Pin::Scale => {
                out.push((a.near(), share(at / all)));
                if sized && d.look(id, a.size()).ends_with('%') {
                    out.push((a.size(), share(size / all)));
                    continue;
                }
            }
        }
        if sized {
            out.push((a.size(), px_text(size)))
        }
    }
    restyle(d, id, &out)
}

/// What stands freely in a frame counts from it only when the frame is placed itself.
pub(crate) fn ground(d: &mut Doc, id: Id) {
    if d.is_layer(id) && !d.is_artboard(id) && matches!(&*d.look(id, "position"), "" | "static") {
        restyle(d, id, &[("position", "relative")])
    }
}

/// What says where a free layer stands, kept to move it from there again and again without drift.
#[derive(Clone, Debug, Default)]
pub(crate) struct Stand {
    /// Near and far, across then down.
    at: [[String; 2]; 2],
    /// The size of what places it.
    room: (f32, f32),
    /// Lands on whole pixels.
    whole: bool,
}
impl Stand {
    pub(crate) fn of(d: &Doc, s: &impl Sight, id: Id, whole: bool) -> Stand {
        let room = d.parent(id).filter(|p| d.is_layer(*p)).and_then(|p| room(d, s, p)).unwrap_or_default();
        let at = Axis::BOTH.map(|a| {
            let said = |n: &str| d.look(id, n).into_owned();
            let (mut near, far) = (said(a.near()), said(a.far()));
            let no = |v: &str| length(v, 0.0).is_none();
            if no(&near) && no(&far) && let Some(f) = s.frame_of(d, id) {
                near = px_text(a.from(&f.r) - a.from(&room))
            }
            [near, far]
        });
        Stand { at, room: (room.w, room.h), whole }
    }
    /// The declarations once its near and far sides moved by this much, on each axis.
    pub(crate) fn moved(&self, by: [(f32, f32); 2]) -> Vec<(&'static str, String)> {
        let mut out = vec![];
        for ((a, [near, far]), (by, all)) in Axis::BOTH.into_iter().zip(&self.at).zip(by.into_iter().zip([self.room.0, self.room.1])) {
            // Both sides go together when it is moved, and one alone when it is resized: its size is whole then.
            let land = if !self.whole { just } else if by.0 == by.1 { near_by } else { whole };
            let (near, far) = (moved(near, all, by.0, land), moved(far, all, -by.1, land));
            // What says nothing that can be moved goes: the other side holds it.
            if let Some(v) = near.or_else(|| far.is_some().then(String::new)) {
                out.push((a.near(), v))
            }
            if let Some(v) = far {
                out.push((a.far(), v))
            }
        }
        out
    }
}

impl Editor {
    /// Moves a free layer from where its style says it is.
    pub(crate) fn slide(&mut self, s: &impl Sight, id: Id, dx: f32, dy: f32) {
        if self.doc.is_artboard(id) {
            let (x, y) = self.doc.place(id);
            return self.doc.set_place(id, x + dx, y + dy);
        }
        let to = Stand::of(&self.doc, s, id, self.habits.pixels).moved([(dx, dx), (dy, dy)]);
        restyle(&mut self.doc, id, &to)
    }
    /// Moves a layer that stands by itself so that its flat box is `r`.
    pub(crate) fn put(&mut self, s: &impl Sight, id: Id, r: &Rect, sized: (bool, bool)) {
        if self.doc.is_artboard(id) {
            self.doc.set_place(id, r.x, r.y);
            let mut size = vec![];
            if sized.0 {
                size.push(("width", px_text(r.w)))
            }
            if sized.1 {
                size.push(("height", px_text(r.h)))
            }
            return restyle(&mut self.doc, id, &size);
        }
        let Some(room) = self.doc.parent(id).and_then(|p| room(&self.doc, s, p)) else { return };
        stand(&mut self.doc, id, &room, r, sized)
    }

    /// Changes what a free layer follows, without moving it.
    pub fn set_pin(&mut self, s: &impl Sight, id: Id, a: Axis, to: Pin) {
        if self.doc.is_artboard(id) || !floats(&self.doc, id) || pin_of(&self.doc, id, a) == to {
            return;
        }
        let (Some(r), Some(room)) = (s.frame_of(&self.doc, id).map(|f| f.r), self.doc.parent(id).and_then(|p| room(&self.doc, s, p))) else { return };
        // `stand` reads how a layer is pinned from what is written: write the least that says it.
        let (near, far, size) = match to {
            Pin::Start => ("0px", "", px_text(a.long(&r))),
            Pin::Middle => ("calc(50% + 0px)", "", px_text(a.long(&r))),
            Pin::End => ("", "0px", px_text(a.long(&r))),
            Pin::Both => ("0px", "0px", String::new()),
            Pin::Scale => ("0%", "", "0%".into()),
        };
        let own = !self.doc.is_editing();
        if own {
            self.doc.begin("Constraints")
        }
        restyle(&mut self.doc, id, &[(a.near(), near), (a.far(), far), (a.size(), &size)]);
        stand(&mut self.doc, id, &room, &r, (a == Axis::X && to == Pin::Scale, a == Axis::Y && to == Pin::Scale));
        if own {
            self.doc.commit()
        }
    }
}
