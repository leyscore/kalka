// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The view of the canvas goes to where a command sends it, rather than being there: the eye keeps the thread of
//! where things are. A hand that moves the view meanwhile has it at once.
use crate::{Command, Kalka, Tab};
use kalka_canvas::Camera;
use kalka_ui::Cx;

/// The time of a zoom asked with a key or a menu.
pub(crate) const TAKES: f32 = 0.26;
/// The one of a notch of a wheel: they follow each other.
pub(crate) const NOTCH: f32 = 0.14;

pub(crate) struct Fly {
    from: Camera,
    to: Camera,
    start: f64,
    takes: f32,
    /// Where it was left: elsewhere, something else moved the view.
    at: Camera,
}

/// What only moves the view.
pub(crate) fn is_view(c: Command) -> bool {
    use Command::*;
    matches!(c, Zoom100 | Zoom50 | Zoom200 | ZoomIn | ZoomOut | ZoomFit | ZoomPicked | FrameBefore | FrameAfter)
}

/// Between two views, with the point that both show at the same place staying there.
fn between(a: Camera, b: Camera, t: f32) -> Camera {
    let zoom = a.zoom * (b.zoom / a.zoom).powf(t);
    let (from, to) = (1.0 / a.zoom, 1.0 / b.zoom);
    let part = if (b.zoom / a.zoom).ln().abs() < 1e-3 { t } else { (1.0 / zoom - from) / (to - from) };
    Camera { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part, zoom }
}

impl Tab {
    /// Moves the view with `f`, as if it already was where it goes.
    pub(crate) fn fly<R>(&mut self, cx: &mut Cx, calm: bool, takes: f32, f: impl FnOnce(&mut Tab) -> R) -> R {
        let from = self.take_off();
        let r = f(self);
        self.fly_from(from, cx, calm, takes);
        r
    }
    /// Puts the view where it goes, for what moves it further. Gives what was seen, for `fly_from`.
    pub(crate) fn take_off(&mut self) -> Camera {
        let seen = self.edit.camera;
        if let Some(y) = self.flies.take().filter(|y| y.at == seen) {
            self.edit.camera = y.to
        }
        seen
    }
    pub(crate) fn fly_from(&mut self, seen: Camera, cx: &mut Cx, calm: bool, takes: f32) {
        let to = self.edit.camera;
        if !calm && !cx.is_calm() && to != seen {
            self.edit.camera = seen;
            self.flies = Some(Fly { from: seen, to, start: cx.time(), takes, at: seen });
            // It is the person's view from now on, no more the first one.
            if self.placed.is_some() {
                self.placed = Some(Camera { zoom: 0.0, ..seen })
            }
            cx.again_in(0.0)
        }
    }
    /// Where the view is on its way to, to be drawn for before it is there.
    pub(crate) fn heads_to(&self) -> Option<Camera> {
        self.flies.as_ref().filter(|y| y.at == self.edit.camera).map(|y| y.to)
    }
    /// The next step on its way, before a frame.
    pub(crate) fn fly_on(&mut self, cx: &mut Cx) {
        let Some(mut y) = self.flies.take().filter(|y| y.at == self.edit.camera) else { return };
        let t = ((cx.time() - y.start) as f32 / y.takes).clamp(0.0, 1.0);
        self.edit.camera = if t < 1.0 { between(y.from, y.to, 1.0 - (1.0 - t).powi(3)) } else { y.to };
        if t < 1.0 {
            y.at = self.edit.camera;
            self.flies = Some(y);
            cx.again_in(0.0)
        }
    }
}

impl Kalka {
    pub(crate) fn moves_nothing(&self) -> bool {
        self.settings.is_calm(&self.own.prefs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_zoom_around_a_point_leaves_it_there_all_along() {
        let a = Camera { x: 100.0, y: 50.0, zoom: 0.5 };
        let mut b = a;
        b.zoom_at(300.0, 200.0, 4.0);
        let p = a.to_canvas(300.0, 200.0);
        for i in 0..=10 {
            let q = between(a, b, i as f32 / 10.0).to_view(p.0, p.1);
            assert!((q.0 - 300.0).abs() < 0.05 && (q.1 - 200.0).abs() < 0.05, "{q:?}")
        }
    }
}
