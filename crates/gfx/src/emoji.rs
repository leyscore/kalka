// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Emojis in their colours, from the font of the computer. Nothing here is asked before a first one is met; then
//! a thread of their own opens the font and draws them, and gives them back between two frames.

use crate::path::{Path, cover};
use crate::text::{Loaded, Pen, system_fonts};
use skrifa::bitmap::{BitmapData, BitmapStrikes, Origin};
use skrifa::color::{Brush, ColorPainter, ColorStop, CompositeMode, Extend, Transform};
use skrifa::instance::{LocationRef, Size};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::raw::types::BoundingBox;
use skrifa::{FontRef, GlyphId, MetadataProvider};
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::mpsc::{Receiver, Sender, channel};

/// The largest one drawn, in pixels of its font's size: a larger one is that one enlarged.
pub(crate) const MOST: u32 = 256;
/// Most bytes of drawings kept for when the texture is filled again.
const KEPT: usize = 16 << 20;

/// How many bytes the emoji at the start of `s` takes, with all that makes one drawing of it: its skin, the
/// others it is joined to, the two letters of a flag. `None` for anything else, words first of all.
pub(crate) fn length(s: &str) -> Option<usize> {
    let mut all = s.char_indices().peekable();
    let c = all.next()?.1;
    let next = all.peek().map(|n| n.1);
    if c < '\u{a9}' {
        // A digit in its key: the digit, a mark that is often left out, the key.
        let mark = usize::from(next == Some('\u{fe0f}')) * 3;
        return (matches!(c, '0'..='9' | '#' | '*') && s[1 + mark..].starts_with('\u{20e3}')).then_some(1 + mark + 3);
    }
    if next == Some('\u{fe0e}') || next != Some('\u{fe0f}') && !in_colour(c) {
        return None;
    }
    let flag = |c: char| ('\u{1f1e6}'..='\u{1f1ff}').contains(&c);
    if flag(c) {
        return Some(if next.is_some_and(flag) { 8 } else { 4 });
    }
    let mut joined = false;
    for (i, c) in all {
        let part = matches!(c, '\u{200d}' | '\u{fe0f}' | '\u{20e3}' | '\u{1f3fb}'..='\u{1f3ff}' | '\u{e0020}'..='\u{e007f}');
        if !part && !joined {
            return Some(i);
        }
        joined = c == '\u{200d}'
    }
    Some(s.len())
}

/// Letters shown in colour unless a mark says otherwise.
fn in_colour(c: char) -> bool {
    matches!(c,
        '\u{231a}'..='\u{231b}' | '\u{23e9}'..='\u{23ec}' | '\u{23f0}' | '\u{23f3}' | '\u{25fd}'..='\u{25fe}' | '\u{2614}'..='\u{2615}'
        | '\u{2648}'..='\u{2653}' | '\u{267f}' | '\u{2693}' | '\u{26a1}' | '\u{26aa}'..='\u{26ab}' | '\u{26bd}'..='\u{26be}'
        | '\u{26c4}'..='\u{26c5}' | '\u{26ce}' | '\u{26d4}' | '\u{26ea}' | '\u{26f2}'..='\u{26f3}' | '\u{26f5}' | '\u{26fa}' | '\u{26fd}'
        | '\u{2705}' | '\u{270a}'..='\u{270b}' | '\u{2728}' | '\u{274c}' | '\u{274e}' | '\u{2753}'..='\u{2755}' | '\u{2757}'
        | '\u{2795}'..='\u{2797}' | '\u{27b0}' | '\u{27bf}' | '\u{2b1b}'..='\u{2b1c}' | '\u{2b50}' | '\u{2b55}'
        | '\u{1f004}' | '\u{1f0cf}' | '\u{1f18e}' | '\u{1f191}'..='\u{1f19a}' | '\u{1f1e6}'..='\u{1f1ff}' | '\u{1f201}' | '\u{1f21a}'
        | '\u{1f22f}' | '\u{1f232}'..='\u{1f236}' | '\u{1f238}'..='\u{1f23a}' | '\u{1f250}'..='\u{1f251}'
        | '\u{1f300}'..='\u{1f64f}' | '\u{1f680}'..='\u{1f6ff}' | '\u{1f7e0}'..='\u{1f7f0}' | '\u{1f90c}'..='\u{1f9ff}' | '\u{1fa70}'..='\u{1faff}')
}

/// One emoji in pixels, its colours multiplied by their alpha.
pub(crate) struct Drawn {
    pub w: u32,
    pub h: u32,
    /// From the start of its baseline.
    pub left: i32,
    pub top: i32,
    /// Its reds side by side with its greens, its blues and its alphas: the texture has one colour.
    pub planes: Vec<u8>,
}

impl Drawn {
    fn new(w: u32, h: u32, left: i32, top: i32, rgba: &[u8]) -> Drawn {
        let mut planes = Vec::with_capacity(rgba.len());
        for row in rgba.chunks_exact(w as usize * 4) {
            for plane in 0..4 {
                planes.extend(row.iter().skip(plane).step_by(4))
            }
        }
        Drawn { w, h, left, top, planes }
    }
}

enum Told {
    Font(Option<Loaded>),
    Drawn((u32, u32), Option<Drawn>),
}

#[derive(Default)]
enum Font {
    #[default]
    Unasked,
    Opening,
    Here(Loaded),
    /// This computer has none.
    Lacking,
}

/// The font of emojis, and the ones it drew.
#[derive(Default)]
pub(crate) struct Emojis {
    font: Font,
    thread: Option<(Sender<(u32, u32)>, Receiver<Told>)>,
    /// By glyph and size: `None` while one is being drawn, or when the font cannot.
    drawn: HashMap<(u32, u32), Option<Rc<Drawn>>>,
    /// Bytes of them.
    kept: usize,
    /// Asked and not come back yet.
    awaited: usize,
}

impl Emojis {
    /// With this font instead of the computer's.
    pub fn with(font: &'static [u8]) -> Emojis {
        let mut e = Emojis::default();
        e.start(move || Loaded::open(font, 0, 400.0));
        e
    }
    fn start(&mut self, open: impl FnOnce() -> Option<Loaded> + Send + 'static) {
        let (ask, asked) = channel::<(u32, u32)>();
        let (tell, told) = channel();
        let run = move || {
            let l = open();
            let font = l.as_ref().map(|l| l.font.clone());
            if tell.send(Told::Font(l)).is_err() {
                return;
            }
            let Some(font) = font else { return };
            // Ends with the words it draws for.
            while let Ok((glyph, size)) = asked.recv() {
                if tell.send(Told::Drawn((glyph, size), draw(&font, GlyphId::new(glyph), size as f32))).is_err() {
                    return;
                }
            }
        };
        self.font = match kalka_here::thread::Builder::new().name("emojis".into()).spawn(run) {
            Ok(_) => Font::Opening,
            Err(_) => Font::Lacking,
        };
        self.awaited = usize::from(matches!(self.font, Font::Opening));
        self.thread = Some((ask, told))
    }
    /// The font, asked for the first time an emoji is met: `Err(true)` while it comes, `Err(false)` when there is none.
    pub fn font(&mut self) -> Result<&Loaded, bool> {
        if matches!(self.font, Font::Unasked) {
            self.start(of_the_computer)
        }
        match &self.font {
            Font::Here(l) => Ok(l),
            Font::Lacking => Err(false),
            _ => Err(true),
        }
    }
    pub fn awaits(&self) -> bool {
        self.awaited > 0
    }
    /// Takes what the thread finished: whether the font came or not, and which drawings.
    pub fn arrived(&mut self, wait: bool) -> (bool, Vec<(u32, u32)>) {
        let (mut font, mut new) = (false, vec![]);
        while self.awaited > 0 {
            let Some((_, told)) = &self.thread else { break };
            let t = if wait { told.recv().ok() } else { told.try_recv().ok() };
            let Some(t) = t else { break };
            self.awaited -= 1;
            match t {
                Told::Font(f) => {
                    font = true;
                    self.font = f.map_or(Font::Lacking, Font::Here)
                }
                Told::Drawn(key, d) => {
                    if self.kept > KEPT {
                        // What is still on screen is in the texture; the rest is drawn again when it is met.
                        self.drawn.retain(|_, d| d.is_none());
                        self.kept = 0
                    }
                    self.kept += d.as_ref().map_or(0, |d| d.planes.len());
                    self.drawn.insert(key, d.map(Rc::new));
                    new.push(key)
                }
            }
        }
        (font, new)
    }
    /// One drawn at a size in pixels; asked for when it was not yet.
    pub fn get(&mut self, glyph: u32, size: u32) -> Option<Rc<Drawn>> {
        if let Some(d) = self.drawn.get(&(glyph, size)) {
            return d.clone();
        }
        if self.thread.as_ref()?.0.send((glyph, size)).is_ok() {
            self.awaited += 1
        }
        self.drawn.insert((glyph, size), None);
        None
    }
}

/// The font of emojis that comes with the system.
fn of_the_computer() -> Option<Loaded> {
    // `Apple Color Emoji`, `seguiemj`, `NotoColorEmoji`, `Twemoji`.
    let named = |p: &std::path::PathBuf| p.file_name().is_some_and(|n| { let n = n.to_string_lossy().to_lowercase(); n.contains("emoj") || n.contains("guiemj") });
    system_fonts().into_iter().filter(named).find_map(|p| {
        let f = std::fs::File::open(p).ok()?;
        // SAFETY: fonts of the system are not cut short while they are read.
        let m = unsafe { memmap2::Mmap::map(&f) }.ok()?;
        let font = FontRef::from_index(&m, 0).ok()?;
        let smile = font.charmap().map('😀')?;
        // Some are only lines, in one colour.
        if BitmapStrikes::new(&font).is_empty() && font.color_glyphs().get(smile).is_none() {
            return None;
        }
        // Kept until the app ends, as the other fonts.
        Loaded::open(Box::leak(Box::new(m)), 0, 400.0)
    })
}

fn draw(font: &FontRef, glyph: GlyphId, size: f32) -> Option<Drawn> {
    picture(font, glyph, size).or_else(|| painting(font, glyph, size))
}

/// From a picture of the font, as those of Apple and Google.
fn picture(font: &FontRef, glyph: GlyphId, size: f32) -> Option<Drawn> {
    let g = BitmapStrikes::new(font).glyph_for_size(Size::new(size), glyph)?;
    let mut all = match g.data {
        BitmapData::Png(b) => image::load_from_memory_with_format(b, image::ImageFormat::Png).ok()?.into_rgba8(),
        _ => return None,
    };
    for p in all.pixels_mut() {
        let a = p.0[3] as u32;
        for c in &mut p.0[..3] {
            *c = ((*c as u32 * a + 127) / 255) as u8
        }
    }
    let k = size / g.ppem_y;
    let (w, h) = ((all.width() as f32 * k).round().max(1.0) as u32, (all.height() as f32 * k).round().max(1.0) as u32);
    let em = size / font.metrics(Size::unscaled(), LocationRef::default()).units_per_em.max(1) as f32;
    let left = g.bearing_x * em + g.inner_bearing_x * k;
    let up = g.bearing_y * em + g.inner_bearing_y * k;
    let top = match g.placement_origin {
        Origin::TopLeft => -up,
        Origin::BottomLeft => -up - h as f32,
    };
    let small = image::imageops::resize(&all, w, h, image::imageops::FilterType::Triangle);
    Some(Drawn::new(w, h, left.round() as i32, top.round() as i32, small.as_raw()))
}

/// From the shapes and colours of the font, as those of Microsoft.
fn painting(font: &FontRef, glyph: GlyphId, size: f32) -> Option<Drawn> {
    let all = font.color_glyphs().get(glyph)?;
    let palettes = font.color_palettes();
    let palette = palettes.get(0)?;
    let k = size / font.metrics(Size::unscaled(), LocationRef::default()).units_per_em.max(1) as f32;
    // Room around it for what goes over its width; what stays empty is cut afterwards.
    let (left, top) = (-(size * 0.25).ceil() as i32, -(size * 1.25).ceil() as i32);
    let (w, h) = ((size * 2.0).ceil() as usize, (size * 1.75).ceil() as usize);
    let colors = palette.colors().iter().map(|c| [c.red(), c.green(), c.blue(), c.alpha()].map(|v| v as f32 / 255.0)).collect();
    let first = Transform { xx: k, yx: 0.0, xy: 0.0, yy: -k, dx: -left as f32, dy: -top as f32 };
    let mut p = Paint { font, colors, w, h, moves: vec![first], clips: vec![], layers: vec![vec![[0.0; 4]; w * h]] };
    all.paint(LocationRef::default(), &mut p).ok()?;
    let ink = p.layers.first()?;
    let full = |x: usize, y: usize| ink[y * w + x][3] > 0.002;
    let y0 = (0..h).find(|y| (0..w).any(|x| full(x, *y)))?;
    let y1 = (0..h).rfind(|y| (0..w).any(|x| full(x, *y)))? + 1;
    let x0 = (0..w).find(|x| (y0..y1).any(|y| full(*x, y)))?;
    let x1 = (0..w).rfind(|x| (y0..y1).any(|y| full(*x, y)))? + 1;
    let rgba: Vec<u8> = (y0..y1).flat_map(|y| &ink[y * w + x0..y * w + x1]).flat_map(|c| c.map(|v| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8)).collect();
    Some(Drawn::new((x1 - x0) as u32, (y1 - y0) as u32, left + x0 as i32, top + y0 as i32, &rgba))
}

/// `a` after `b`.
fn after(a: Transform, b: Transform) -> Transform {
    let (dx, dy) = a.transform(b.dx, b.dy);
    Transform { xx: a.xx * b.xx + a.xy * b.yx, yx: a.yx * b.xx + a.yy * b.yx, xy: a.xx * b.xy + a.xy * b.yy, yy: a.yx * b.xy + a.yy * b.yy, dx, dy }
}
fn back(m: Transform) -> Option<Transform> {
    let d = m.xx * m.yy - m.xy * m.yx;
    if d.abs() < 1e-12 {
        return None;
    }
    let (xx, yx, xy, yy) = (m.yy / d, -m.yx / d, -m.xy / d, m.xx / d);
    Some(Transform { xx, yx, xy, yy, dx: -(xx * m.dx + xy * m.dy), dy: -(yx * m.dx + yy * m.dy) })
}

/// A sheet on which a font paints a glyph. Colours are multiplied by their alpha.
struct Paint<'a> {
    font: &'a FontRef<'a>,
    colors: Vec<[f32; 4]>,
    w: usize,
    h: usize,
    /// From the font's units to pixels.
    moves: Vec<Transform>,
    /// How much of each pixel is let through, all those before counted.
    clips: Vec<Vec<u8>>,
    layers: Vec<Vec<[f32; 4]>>,
}

impl Paint<'_> {
    fn here(&self) -> Transform {
        self.moves.last().copied().unwrap_or_default()
    }
    fn clip(&mut self, mut path: Path) {
        path.close();
        let mut m = cover(&path, 0, 0, self.w, self.h);
        if let Some(under) = self.clips.last() {
            m.iter_mut().zip(under).for_each(|(a, b)| *a = ((*a as u32 * *b as u32 + 127) / 255) as u8)
        }
        self.clips.push(m)
    }
    fn color(&self, index: u16, alpha: f32) -> [f32; 4] {
        // 0xffff is the colour of the words around, that an emoji has no use for.
        let c = self.colors.get(index as usize).copied().unwrap_or([0.5, 0.5, 0.5, 1.0]);
        let a = c[3] * alpha;
        [c[0] * a, c[1] * a, c[2] * a, a]
    }
    /// The colour at `t` of a line of colours.
    fn along(stops: &[(f32, [f32; 4])], extend: Extend, t: f32) -> [f32; 4] {
        let t = match extend {
            Extend::Repeat => t.rem_euclid(1.0),
            Extend::Reflect => 1.0 - (t.rem_euclid(2.0) - 1.0).abs(),
            _ => t,
        };
        let i = stops.partition_point(|s| s.0 <= t);
        match (i.checked_sub(1).and_then(|i| stops.get(i)), stops.get(i)) {
            (Some(a), Some(b)) => {
                let part = (t - a.0) / (b.0 - a.0).max(1e-6);
                std::array::from_fn(|n| a.1[n] + (b.1[n] - a.1[n]) * part)
            }
            (Some(a), None) | (None, Some(a)) => a.1,
            _ => [0.0; 4],
        }
    }
    fn lay(&mut self, color: impl Fn(f32, f32) -> [f32; 4]) {
        let Some(m) = back(self.here()) else { return };
        let clip = self.clips.last();
        let Some(layer) = self.layers.last_mut() else { return };
        for (i, under) in layer.iter_mut().enumerate() {
            let part = clip.map_or(255, |c| c[i]);
            if part == 0 {
                continue;
            }
            let (x, y) = m.transform((i % self.w) as f32 + 0.5, (i / self.w) as f32 + 0.5);
            let c = color(x, y).map(|v| v * part as f32 / 255.0);
            *under = std::array::from_fn(|n| c[n] + under[n] * (1.0 - c[3]))
        }
    }
}

struct Turned<'a>(Pen<'a>, Transform);
impl OutlinePen for Turned<'_> {
    fn move_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.1.transform(x, y);
        self.0.move_to(x, y)
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.1.transform(x, y);
        self.0.line_to(x, y)
    }
    fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
        let ((a, b), (x, y)) = (self.1.transform(a, b), self.1.transform(x, y));
        self.0.quad_to(a, b, x, y)
    }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        let ((a, b), (c, d), (x, y)) = (self.1.transform(a, b), self.1.transform(c, d), self.1.transform(x, y));
        self.0.curve_to(a, b, c, d, x, y)
    }
    fn close(&mut self) {
        self.0.close()
    }
}

impl ColorPainter for Paint<'_> {
    fn push_transform(&mut self, t: Transform) {
        self.moves.push(after(self.here(), t))
    }
    fn pop_transform(&mut self) {
        self.moves.pop();
    }
    fn push_clip_glyph(&mut self, glyph: GlyphId) {
        let mut path = Path::default();
        if let Some(g) = self.font.outline_glyphs().get(glyph) {
            // The pen turns `y` over, as for letters: here it is already.
            let mut m = self.here();
            (m.yx, m.yy, m.dy) = (-m.yx, -m.yy, -m.dy);
            let mut pen = Turned(Pen { path: &mut path, k: 1.0, x: 0.0, lean: 0.0 }, m);
            // One that cannot be read lets nothing through.
            let _ = g.draw(DrawSettings::unhinted(Size::unscaled(), LocationRef::default()), &mut pen);
        }
        self.clip(path)
    }
    fn push_clip_box(&mut self, b: BoundingBox<f32>) {
        let m = self.here();
        let mut path = Path::default();
        let at = |x, y| m.transform(x, y);
        let (x, y) = at(b.x_min, b.y_min);
        path.move_to(x, y);
        for (x, y) in [at(b.x_max, b.y_min), at(b.x_max, b.y_max), at(b.x_min, b.y_max)] {
            path.line_to(x, y)
        }
        self.clip(path)
    }
    fn pop_clip(&mut self) {
        self.clips.pop();
    }
    fn fill(&mut self, brush: Brush<'_>) {
        let stops = |s: &[ColorStop]| s.iter().map(|s| (s.offset, self.color(s.palette_index, s.alpha))).collect::<Vec<_>>();
        match brush {
            Brush::Solid { palette_index, alpha } => {
                let c = self.color(palette_index, alpha);
                self.lay(|_, _| c)
            }
            Brush::LinearGradient { p0, p1, color_stops, extend } => {
                let s = stops(color_stops);
                let (dx, dy) = (p1.x - p0.x, p1.y - p0.y);
                let long = (dx * dx + dy * dy).max(1e-6);
                self.lay(|x, y| Self::along(&s, extend, ((x - p0.x) * dx + (y - p0.y) * dy) / long))
            }
            Brush::RadialGradient { c0, r0, c1, r1, color_stops, extend } => {
                let s = stops(color_stops);
                let (cx, cy, dr) = (c1.x - c0.x, c1.y - c0.y, r1 - r0);
                // The largest circle between the two that goes through the pixel: a·t² − 2b·t + c = 0.
                let a = cx * cx + cy * cy - dr * dr;
                self.lay(|x, y| {
                    let (px, py) = (x - c0.x, y - c0.y);
                    let b = px * cx + py * cy + r0 * dr;
                    let c = px * px + py * py - r0 * r0;
                    let both = if a.abs() < 1e-6 {
                        [c / (2.0 * b), f32::NAN]
                    } else {
                        let d = (b * b - a * c).sqrt();
                        let (one, two) = ((b + d) / a, (b - d) / a);
                        [one.max(two), one.min(two)]
                    };
                    both.into_iter().find(|t| t.is_finite() && r0 + t * dr >= 0.0).map_or([0.0; 4], |t| Self::along(&s, extend, t))
                })
            }
            Brush::SweepGradient { c0, start_angle, end_angle, color_stops, extend } => {
                let s = stops(color_stops);
                let long = if end_angle == start_angle { 1e-6 } else { end_angle - start_angle };
                self.lay(|x, y| Self::along(&s, extend, ((y - c0.y).atan2(x - c0.x).to_degrees().rem_euclid(360.0) - start_angle) / long))
            }
        }
    }
    fn push_layer(&mut self, _: CompositeMode) {
        self.layers.push(vec![[0.0; 4]; self.w * self.h])
    }
    fn pop_layer_with_mode(&mut self, mode: CompositeMode) {
        if self.layers.len() < 2 {
            return;
        }
        let (Some(top), Some(under)) = (self.layers.pop(), self.layers.last_mut()) else { return };
        for (u, t) in under.iter_mut().zip(top) {
            let (a, b) = (t[3], u[3]);
            // How much stays of what is laid, and of what is under. The modes that mix colours, that no font of
            // emojis was seen to use, lay one over the other.
            let (ka, kb) = match mode {
                CompositeMode::Clear => (0.0, 0.0),
                CompositeMode::Src => (1.0, 0.0),
                CompositeMode::Dest => (0.0, 1.0),
                CompositeMode::DestOver => (1.0 - b, 1.0),
                CompositeMode::SrcIn => (b, 0.0),
                CompositeMode::DestIn => (0.0, a),
                CompositeMode::SrcOut => (1.0 - b, 0.0),
                CompositeMode::DestOut => (0.0, 1.0 - a),
                CompositeMode::SrcAtop => (b, 1.0 - a),
                CompositeMode::DestAtop => (1.0 - b, a),
                CompositeMode::Xor => (1.0 - b, 1.0 - a),
                CompositeMode::Plus => (1.0, 1.0),
                _ => (1.0, 1.0 - a),
            };
            *u = std::array::from_fn(|n| (t[n] * ka + u[n] * kb).min(1.0))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::length;

    #[test]
    fn what_makes_one_drawing_is_taken_together() {
        for one in ["😀", "👍🏽", "👩‍👩‍👧", "🇫🇷", "1️⃣", "❤️", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "👁️‍🗨️", "⭐"] {
            assert_eq!(length(one), Some(one.len()), "{one}");
            assert_eq!(length(&format!("{one}😀")), Some(one.len()), "{one}");
            assert_eq!(length(&format!("{one} a")), Some(one.len()), "{one}");
        }
        assert_eq!(length("🇫🇷🇩🇪"), Some(8));
        for none in ["", "a", "é", "1", "12", "#", "❤", "©", "⭐\u{fe0e}", "東", "→", "✓"] {
            assert_eq!(length(none), None, "{none}")
        }
    }
}
