// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_gfx::Rect;

/// What part of the canvas the window shows.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Camera {
    /// The canvas point at the view's top left corner.
    pub x: f32,
    pub y: f32,
    /// Points on screen for a CSS pixel.
    pub zoom: f32,
}

impl Default for Camera {
    fn default() -> Camera {
        Camera { x: 0.0, y: 0.0, zoom: 1.0 }
    }
}

impl Camera {
    pub const MIN: f32 = 0.02;
    pub const MAX: f32 = 256.0;

    /// From the canvas to the view, in points.
    pub fn to_view(&self, x: f32, y: f32) -> (f32, f32) {
        ((x - self.x) * self.zoom, (y - self.y) * self.zoom)
    }
    pub fn rect_to_view(&self, r: Rect) -> Rect {
        let (x, y) = self.to_view(r.x, r.y);
        Rect::new(x, y, r.w * self.zoom, r.h * self.zoom)
    }
    pub fn to_canvas(&self, x: f32, y: f32) -> (f32, f32) {
        (x / self.zoom + self.x, y / self.zoom + self.y)
    }
    /// The part of the canvas a view of this size shows.
    pub fn sight(&self, w: f32, h: f32) -> Rect {
        Rect::new(self.x, self.y, w / self.zoom, h / self.zoom)
    }
    /// The content follows the fingers.
    pub fn pan(&mut self, dx: f32, dy: f32) {
        self.x -= dx / self.zoom;
        self.y -= dy / self.zoom
    }
    /// The canvas point under `(x, y)` stays there.
    pub fn zoom_at(&mut self, x: f32, y: f32, zoom: f32) {
        let (cx, cy) = self.to_canvas(x, y);
        self.zoom = zoom.clamp(Camera::MIN, Camera::MAX);
        self.x = cx - x / self.zoom;
        self.y = cy - y / self.zoom
    }
    /// Shows all of `r` in the middle of a view, `margin` points around it, no larger than `most`.
    pub fn fit(r: Rect, w: f32, h: f32, margin: f32, most: f32) -> Camera {
        let zoom = ((w - margin * 2.0) / r.w.max(1.0)).min((h - margin * 2.0) / r.h.max(1.0)).clamp(Camera::MIN, most);
        let (cx, cy) = r.center();
        Camera { x: cx - w / 2.0 / zoom, y: cy - h / 2.0 / zoom, zoom }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zooming_keeps_the_point_under_the_pointer() {
        let mut c = Camera { x: 100.0, y: 50.0, zoom: 0.5 };
        let p = c.to_canvas(300.0, 200.0);
        c.zoom_at(300.0, 200.0, 3.0);
        let q = c.to_view(p.0, p.1);
        assert!((q.0 - 300.0).abs() < 0.01 && (q.1 - 200.0).abs() < 0.01);
    }

    #[test]
    fn a_fit_shows_everything() {
        let r = Rect::new(-500.0, 200.0, 4000.0, 900.0);
        let v = Camera::fit(r, 1000.0, 800.0, 40.0, 1.0).rect_to_view(r);
        assert!((v.x - 40.0).abs() < 0.1 && (v.right() - 960.0).abs() < 0.1 && v.y > 40.0);
    }
}
