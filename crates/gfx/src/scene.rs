// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use bytemuck::{Pod, Zeroable};

/// A rectangle, in whatever unit its owner uses: points on screen, CSS pixels on the canvas.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Pod, Zeroable)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl Rect {
    pub const ALL: Rect = Rect { x: -1e6, y: -1e6, w: 2e6, h: 2e6 };

    pub const fn new(x: f32, y: f32, w: f32, h: f32) -> Rect {
        Rect { x, y, w, h }
    }
    /// The upright rectangle with these two corners, given in any order.
    pub fn between(a: (f32, f32), b: (f32, f32)) -> Rect {
        Rect::new(a.0.min(b.0), a.1.min(b.1), (a.0 - b.0).abs(), (a.1 - b.1).abs())
    }
    pub fn right(&self) -> f32 {
        self.x + self.w
    }
    pub fn bottom(&self) -> f32 {
        self.y + self.h
    }
    pub fn center(&self) -> (f32, f32) {
        (self.x + self.w / 2.0, self.y + self.h / 2.0)
    }
    pub fn is_empty(&self) -> bool {
        self.w <= 0.0 || self.h <= 0.0
    }
    pub fn holds(&self, x: f32, y: f32) -> bool {
        x >= self.x && y >= self.y && x < self.right() && y < self.bottom()
    }
    pub fn touches(&self, o: &Rect) -> bool {
        self.x < o.right() && o.x < self.right() && self.y < o.bottom() && o.y < self.bottom()
    }
    pub fn moved(&self, dx: f32, dy: f32) -> Rect {
        Rect { x: self.x + dx, y: self.y + dy, ..*self }
    }
    pub fn grown(&self, by: f32) -> Rect {
        Rect::new(self.x - by, self.y - by, self.w + by * 2.0, self.h + by * 2.0)
    }
    /// The part both share; empty when they do not touch.
    pub fn cut(&self, o: &Rect) -> Rect {
        let (x, y) = (self.x.max(o.x), self.y.max(o.y));
        Rect::new(x, y, (self.right().min(o.right()) - x).max(0.0), (self.bottom().min(o.bottom()) - y).max(0.0))
    }
    /// The smallest rectangle around both.
    pub fn around(&self, o: &Rect) -> Rect {
        let (x, y) = (self.x.min(o.x), self.y.min(o.y));
        Rect::new(x, y, self.right().max(o.right()) - x, self.bottom().max(o.bottom()) - y)
    }
    pub fn scaled(&self, k: f32) -> Rect {
        Rect::new(self.x * k, self.y * k, self.w * k, self.h * k)
    }
}

/// An sRGB colour written `0xRRGGBBAA`.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub struct Color(pub u32);

impl Color {
    pub const CLEAR: Color = Color(0);
    pub const WHITE: Color = Color(0xffffffff);
    pub const BLACK: Color = Color(0x000000ff);

    pub fn alpha(self) -> f32 {
        (self.0 & 255) as f32 / 255.0
    }
    /// The same colour, its own opacity multiplied by `a`.
    pub fn fade(self, a: f32) -> Color {
        let v = ((self.0 & 255) as f32 * a.clamp(0.0, 1.0)).round() as u32;
        Color(self.0 & !255 | v)
    }
    fn bytes(self) -> [u8; 4] {
        self.0.to_be_bytes()
    }
}

/// How the shader reads a [`Quad`].
#[derive(Clone, Copy)]
#[repr(u32)]
pub(crate) enum Kind {
    Box = 0,
    Shadow = 1,
    Mask = 2,
    Picture = 3,
    Line = 4,
    /// A live background, `params[0]` in the list of the scene: another shader draws it.
    Ground = 5,
    /// Where two pictures cover each other, one turning into the other.
    Blend = 6,
    /// An emoji, whose four planes are side by side in the words' texture.
    Emoji = 7,
}

/// One thing to draw, in physical pixels.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct Quad {
    pub(crate) rect: Rect,
    pub(crate) clip: Rect,
    /// Top left, top right, bottom right, bottom left.
    pub(crate) radii: [f32; 4],
    /// Left, top, right, bottom in texels; the two ends of a line.
    pub(crate) uv: [f32; 4],
    /// Border width, blur, line width, texture layer; dash and gap of a line; corner of the clip, angle of a
    /// picture.
    pub(crate) params: [f32; 4],
    pub(crate) color: [u8; 4],
    /// The other end of a gradient that goes down.
    pub(crate) color2: [u8; 4],
    pub(crate) border: [u8; 4],
    pub(crate) kind: u32,
    pub(crate) seen: u32,
}

/// How colours are seen: by most people, or by who lacks a kind of cone.
#[derive(Clone, Copy, PartialEq, Eq, Default, Debug, Hash)]
pub enum Vision {
    #[default]
    Whole = 0,
    NoGreen = 1,
    NoRed = 2,
    NoBlue = 3,
    NoColor = 4,
}

/// How a line is drawn.
#[derive(Clone, Copy, Debug)]
pub struct Line {
    pub width: f32,
    pub color: Color,
    /// Length of a dash and of the space after it; `(0, 0)` for a whole line.
    pub dash: (f32, f32),
}

/// What a frame draws. Everything is given in points; the scene turns it into physical pixels.
pub struct Scene {
    /// Physical pixels in a point.
    pub scale: f32,
    /// Quads by level: a menu goes over the page whatever the order they were declared in.
    pub(crate) levels: Vec<Vec<Quad>>,
    level: usize,
    clips: Vec<(Rect, f32)>,
    pub(crate) grounds: Vec<crate::ground::Told>,
    /// How what is drawn from now on is seen.
    pub vision: Vision,
}

impl Scene {
    pub fn new(scale: f32) -> Scene {
        Scene { scale, levels: vec![vec![]], level: 0, clips: vec![], grounds: vec![], vision: Vision::Whole }
    }
    /// Empties the scene and keeps its memory for the next frame.
    pub fn clear(&mut self, scale: f32) {
        self.scale = scale;
        for l in &mut self.levels {
            l.clear()
        }
        self.level = 0;
        self.clips.clear();
        self.vision = Vision::Whole;
        self.grounds.clear()
    }
    pub fn len(&self) -> usize {
        self.levels.iter().map(Vec::len).sum()
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    pub fn level(&self) -> usize {
        self.level
    }
    /// Draws from now on at this level; higher ones cover lower ones.
    pub fn set_level(&mut self, level: usize) {
        while self.levels.len() <= level {
            self.levels.push(vec![])
        }
        self.level = level
    }

    /// Keeps only what falls in `r` until `pop_clip`, within what already clips.
    pub fn push_clip(&mut self, r: Rect) {
        let s = r.scaled(self.scale);
        self.clips.push((s.cut(&self.clip()), 0.0))
    }
    /// The same with rounded corners, for pictures alone.
    pub fn push_round_clip(&mut self, r: Rect, radius: f32) {
        let s = r.scaled(self.scale);
        self.clips.push((s.cut(&self.clip()), radius * self.scale))
    }
    /// Starts over from a clip of its own, for what floats over the rest.
    pub fn push_free_clip(&mut self) {
        self.clips.push((Rect::ALL, 0.0))
    }
    pub fn pop_clip(&mut self) {
        self.clips.pop();
    }
    pub(crate) fn clip(&self) -> Rect {
        self.clips.last().map(|c| c.0).unwrap_or(Rect::ALL)
    }
    /// What the clip lets through, in points.
    pub fn sight(&self) -> Rect {
        self.clip().scaled(1.0 / self.scale)
    }

    fn push(&mut self, q: Quad, reach: f32) {
        if q.clip.is_empty() || !q.rect.grown(reach).touches(&q.clip) {
            return;
        }
        self.levels[self.level].push(q)
    }
    fn quad(&self, r: Rect, kind: Kind) -> Quad {
        Quad { rect: r.scaled(self.scale), clip: self.clip(), kind: kind as u32, seen: self.vision as u32, ..Quad::zeroed() }
    }

    pub fn fill(&mut self, r: Rect, color: Color) {
        self.rounded(r, [0.0; 4], color, 0.0, Color::CLEAR)
    }
    /// A box with rounded corners and a border drawn inside its edge.
    pub fn rounded(&mut self, r: Rect, radii: [f32; 4], color: Color, border: f32, ink: Color) {
        self.gradient(r, radii, (color, color), border, ink)
    }
    /// A box whose colour goes from the first at the top to the second at the bottom.
    pub fn gradient(&mut self, r: Rect, radii: [f32; 4], colors: (Color, Color), border: f32, ink: Color) {
        if colors.0.0 & 255 == 0 && colors.1.0 & 255 == 0 && (border <= 0.0 || ink.0 & 255 == 0) {
            return;
        }
        let k = self.scale;
        let mut q = self.quad(r, Kind::Box);
        // Edges on whole pixels stay sharp.
        let (x, y) = (q.rect.x.round(), q.rect.y.round());
        q.rect = Rect::new(x, y, (r.right() * k).round() - x, (r.bottom() * k).round() - y);
        if q.rect.is_empty() {
            return;
        }
        q.radii = radii.map(|v| v * k);
        q.color = colors.0.bytes();
        q.color2 = colors.1.bytes();
        q.border = ink.bytes();
        q.params[0] = if border > 0.0 { (border * k).round().max(1.0) } else { 0.0 };
        self.push(q, 0.0)
    }
    /// The soft shadow of a rounded box. `blur` is what CSS calls the blur radius.
    pub fn shadow(&mut self, r: Rect, radius: f32, blur: f32, color: Color) {
        let mut q = self.quad(r, Kind::Shadow);
        q.radii = [radius * self.scale; 4];
        q.params[1] = (blur * self.scale / 2.0).max(0.1);
        q.color = color.bytes();
        self.push(q, blur * self.scale * 1.5)
    }
    pub fn line(&mut self, a: (f32, f32), b: (f32, f32), line: Line) {
        let k = self.scale;
        let mut q = self.quad(Rect::between(a, b), Kind::Line);
        q.uv = [a.0 * k, a.1 * k, b.0 * k, b.1 * k];
        q.params = [line.width * k, line.dash.0 * k, line.dash.1 * k, 0.0];
        q.color = line.color.bytes();
        self.push(q, line.width * k + 1.0)
    }
    /// The outline of a rectangle, its line centred on the edge.
    pub fn outline(&mut self, r: Rect, line: Line) {
        // On the pixel grid, so that the four sides look the same.
        let k = self.scale;
        let w = (line.width * k).round().max(1.0);
        let at = |v: f32| ((v * k - w / 2.0).round() + w / 2.0) / k;
        let (x0, y0, x1, y1) = (at(r.x), at(r.y), at(r.right()), at(r.bottom()));
        let h = w / 2.0 / k;
        let line = Line { width: w / k, ..line };
        self.line((x0 - h, y0), (x1 + h, y0), line);
        self.line((x0 - h, y1), (x1 + h, y1), line);
        self.line((x0, y0 + h), (x0, y1 - h), line);
        self.line((x1, y0 + h), (x1, y1 - h), line);
    }

    pub(crate) fn put_ground(&mut self, g: crate::ground::Told, part: Rect) {
        let q = Quad { rect: part, clip: self.clip(), params: [self.grounds.len() as f32, 0.0, 0.0, 0.0], kind: Kind::Ground as u32, ..Quad::zeroed() };
        self.grounds.push(g);
        self.push(q, 0.0)
    }

    /// A mask of the words' texture, in physical pixels: letters and icons.
    pub(crate) fn mask(&mut self, at: Rect, uv: [f32; 4], color: Color) {
        let q = Quad { rect: at, clip: self.clip(), uv, color: color.bytes(), kind: Kind::Mask as u32, ..Quad::zeroed() };
        self.push(q, 0.0)
    }
    /// An emoji of the same texture: `uv` is its plane of reds. Only the alpha of `color` counts.
    pub(crate) fn emoji(&mut self, at: Rect, uv: [f32; 4], color: Color) {
        let q = Quad { rect: at, clip: self.clip(), uv, color: color.bytes(), kind: Kind::Emoji as u32, ..Quad::zeroed() };
        self.push(q, 0.0)
    }
    /// A mask or an emoji turned a quarter to the left: `at` is where it goes once turned.
    pub(crate) fn turned(&mut self, at: Rect, q: Quad) {
        self.push(Quad { rect: at, clip: self.clip(), params: [1.0, 0.0, 0.0, 0.0], ..q }, 0.0)
    }
    /// A part of the pictures' texture, in points; `square` shows its pixels when they are enlarged.
    pub(crate) fn picture(&mut self, r: Rect, uv: [f32; 4], layer: u32, radius: f32, alpha: f32, square: bool) {
        let mut q = self.quad(r, Kind::Picture);
        q.uv = uv;
        q.radii = [radius * self.scale; 4];
        let bend = self.clips.last().map_or(0.0, |c| c.1);
        q.params = [f32::from(square), bend, 0.0, layer as f32];
        q.color = Color::WHITE.fade(alpha).bytes();
        self.push(q, 0.0)
    }
    /// The same, turned around its middle by an angle in radians. Its own edges are not smoothed: pictures side by
    /// side stay one, and what a picture shows ends before its edge.
    pub(crate) fn picture_turned(&mut self, r: Rect, uv: [f32; 4], layer: u32, alpha: f32, angle: f32) {
        let mut q = self.quad(r, Kind::Picture);
        q.uv = uv;
        q.params = [0.0, self.clips.last().map_or(0.0, |c| c.1), angle, layer as f32];
        q.color = Color::WHITE.fade(alpha).bytes();
        let reach = q.rect.w.max(q.rect.h);
        self.push(q, reach)
    }
    /// Two parts of it over each other, added in the shares given.
    pub(crate) fn pictures(&mut self, r: Rect, uv: [[f32; 4]; 2], layers: [u32; 2], shares: [f32; 2]) {
        let mut q = self.quad(r, Kind::Blend);
        (q.uv, q.radii) = (uv[0], uv[1]);
        let bend = self.clips.last().map_or(0.0, |c| c.1);
        q.params = [shares[0], bend, (layers[0] + layers[1] * 256) as f32, shares[1]];
        self.push(q, 0.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_clip_hides_costs_nothing() {
        let mut s = Scene::new(2.0);
        s.push_clip(Rect::new(0.0, 0.0, 10.0, 10.0));
        s.fill(Rect::new(20.0, 0.0, 5.0, 5.0), Color::WHITE);
        assert!(s.is_empty());
        s.fill(Rect::new(5.0, 0.0, 50.0, 5.0), Color::WHITE);
        assert_eq!(s.len(), 1);
    }

    #[test]
    fn clips_nest() {
        let mut s = Scene::new(1.0);
        s.push_clip(Rect::new(0.0, 0.0, 10.0, 10.0));
        s.push_clip(Rect::new(5.0, 5.0, 10.0, 10.0));
        assert_eq!(s.sight(), Rect::new(5.0, 5.0, 5.0, 5.0));
        s.pop_clip();
        assert_eq!(s.sight(), Rect::new(0.0, 0.0, 10.0, 10.0));
    }
}
