// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The device around the screen, how large it is shown, where overlays open and how two screens change.
use kalka_gfx::Rect;
use kalka_proto::device::Case;
use kalka_proto::frame::Place;
use kalka_proto::{Move, Transition};

/// The room kept around the screen, in points.
const ROOM: f32 = 32.0;
/// Under it, where the bar of the preview floats.
const FOOT: f32 = 88.0;

/// Where the screen shown is in its view: its corner in points, its size in pixels and the points a pixel
/// takes.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Stage {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub zoom: f32,
    /// How far a screen taller than the view can be scrolled, in points.
    pub slack: f32,
}
impl Stage {
    /// Never larger than it is. Without a device only the width has to fit: the view scrolls. `sharp` is
    /// the physical pixels in a point.
    pub(crate) fn fit((w, h): (f32, f32), device: bool, case: Option<Case>, view: (f32, f32), down: f32, sharp: f32) -> Stage {
        if w <= 0.0 || h <= 0.0 {
            return Stage::default();
        }
        let c = case.unwrap_or(Case { rim: 0.0, radius: 0.0, base: 0.0 });
        let (wide, tall) = (w + c.rim * 2.0, h + c.rim * 2.0 + c.base);
        let mut zoom = ((view.0 - ROOM * 2.0) / wide).min(1.0);
        if device {
            zoom = zoom.min((view.1 - ROOM - FOOT) / tall)
        }
        let zoom = zoom.max(0.05);
        let free = view.1 - ROOM - FOOT - tall * zoom;
        let slack = (-free).max(0.0);
        let top = ROOM + if slack > 0.0 { -down.clamp(0.0, slack) } else { free / 2.0 };
        // On a whole pixel, for letters to be as sharp as on the canvas.
        let on = |v: f32| (v * sharp).round() / sharp;
        Stage { x: on((view.0 - w * zoom) / 2.0), y: on(top + c.rim * zoom), w, h, zoom, slack }
    }
    pub fn rect(&self) -> Rect {
        Rect::new(self.x, self.y, self.w * self.zoom, self.h * self.zoom)
    }
    /// A point of the view in the screen's pixels.
    pub(crate) fn inside(&self, x: f32, y: f32) -> (f32, f32) {
        let k = self.zoom.max(0.01);
        ((x - self.x) / k, (y - self.y) / k)
    }
}

/// Where a frame of a size opens in a screen. `opener` is the layer that opened it.
pub(crate) fn open_at(place: Place, (fw, fh): (f32, f32), (w, h): (f32, f32), opener: Option<Rect>, offset: Option<(f32, f32)>) -> (f32, f32) {
    let (mid, right, low) = ((w - fw) / 2.0, w - fw, h - fh);
    match (place, opener) {
        (Place::TopLeft, _) => (0.0, 0.0),
        (Place::Top, _) => (mid, 0.0),
        (Place::TopRight, _) => (right, 0.0),
        (Place::BottomLeft, _) => (0.0, low),
        (Place::Bottom, _) => (mid, low),
        (Place::BottomRight, _) => (right, low),
        (Place::ByHand, Some(r)) => offset.map_or((r.x, r.bottom()), |o| (r.x + o.0, r.y + o.1)),
        _ => (mid, low / 2.0),
    }
}

/// A frame beside its place, or fainter.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Aside {
    pub x: f32,
    pub y: f32,
    pub opacity: f32,
}
impl Aside {
    pub const NONE: Aside = Aside { x: 0.0, y: 0.0, opacity: 1.0 };
    pub fn toward(self, o: Aside, t: f32) -> Aside {
        let m = |a: f32, b: f32| a + (b - a) * t;
        Aside { x: m(self.x, o.x), y: m(self.y, o.y), opacity: m(self.opacity, o.opacity).clamp(0.0, 1.0) }
    }
}
/// How two screens change: where the new one comes from, where the old one goes, and which is on top.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Change {
    pub from: Aside,
    pub to: Aside,
    pub old_on_top: bool,
}
impl Change {
    /// Going back plays the way in backwards.
    pub fn of(t: &Transition, back: bool, (w, h): (f32, f32)) -> Change {
        let (kind, way) = if back {
            let kind = match t.kind {
                Move::MoveIn => Move::MoveOut,
                Move::MoveOut => Move::MoveIn,
                Move::SlideIn => Move::SlideOut,
                Move::SlideOut => Move::SlideIn,
                k => k,
            };
            (kind, t.way.against())
        } else {
            (t.kind, t.way)
        };
        let (x, y) = way.step();
        let by = |k: f32| Aside { x: x * w * k, y: y * h * k, opacity: 1.0 };
        let still = Aside::NONE;
        // The one under goes less far, as if further away.
        const DEEP: f32 = 0.3;
        match kind {
            Move::MoveIn => Change { from: by(-1.0), to: still, old_on_top: false },
            Move::MoveOut => Change { from: still, to: by(1.0), old_on_top: true },
            Move::Push => Change { from: by(-1.0), to: by(1.0), old_on_top: false },
            Move::SlideIn => Change { from: by(-1.0), to: by(DEEP), old_on_top: false },
            Move::SlideOut => Change { from: by(-DEEP), to: by(1.0), old_on_top: true },
            Move::Smart => Change { from: still, to: Aside { opacity: 0.0, ..still }, old_on_top: false },
            Move::Dissolve => Change { from: Aside { opacity: 0.0, ..still }, to: still, old_on_top: false },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_proto::{Device, Ease, Way, device::PRESETS};

    #[test]
    fn a_screen_fits_and_a_long_one_scrolls() {
        let view = (1000.0, 700.0);
        let s = Stage::fit((400.0, 300.0), false, None, view, 0.0, 1.0);
        assert_eq!((s.x, s.y, s.zoom, s.slack), (300.0, 172.0, 1.0, 0.0));
        let s = Stage::fit((1872.0, 3000.0), false, None, view, 50.0, 1.0);
        assert_eq!((s.zoom, s.x, s.y, s.slack), (0.5, 32.0, -18.0, 920.0));
        let phone: Device = PRESETS[0].into();
        let s = Stage::fit(phone.size(), true, phone.case(), view, 0.0, 1.0);
        assert!(s.zoom < 1.0 && s.slack == 0.0 && s.rect().bottom() <= 700.0 - FOOT);
        assert_eq!(s.inside(s.x, s.y), (0.0, 0.0))
    }

    #[test]
    fn back_undoes_the_way_in() {
        let t = Transition { kind: Move::SlideIn, way: Way::Left, matching: false, seconds: 0.3, ease: Ease::OUT };
        let there = Change::of(&t, false, (100.0, 50.0));
        let back = Change::of(&t, true, (100.0, 50.0));
        assert_eq!((there.from.x, there.to.x.round(), there.old_on_top), (100.0, -30.0, false));
        assert_eq!((back.from.x.round(), back.to.x, back.old_on_top), (-30.0, 100.0, true))
    }

    #[test]
    fn overlays_open_where_they_are_told() {
        let at = |p, o| open_at(p, (100.0, 50.0), (300.0, 250.0), Some(Rect::new(10.0, 20.0, 30.0, 40.0)), o);
        assert_eq!(at(Place::Center, None), (100.0, 100.0));
        assert_eq!(at(Place::BottomRight, None), (200.0, 200.0));
        assert_eq!((at(Place::ByHand, None), at(Place::ByHand, Some((5.0, -5.0)))), ((10.0, 60.0), (15.0, 15.0)))
    }
}
