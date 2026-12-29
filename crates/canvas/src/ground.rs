// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Live backgrounds in the page of an artboard. An element of ours stands behind what the layer holds. On the canvas it
//! is a hole, and the card draws the background behind the page; elsewhere it holds a picture of it.
use crate::movie::Movies;
use crate::page::{BASE, EMPTY, OPEN};
use kalka_doc::{Doc, Id, escape_attr};
use kalka_gfx::{Color, Rect, Scene, Spot, picture_of};
use kalka_shade::{Shade, said};
use std::io::Cursor;

/// What a page has where a layer has a live background.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Grounds {
    /// A picture of its first moment.
    #[default]
    Still,
    /// A hole through which what is drawn behind is seen.
    Hole,
    /// Nothing: it is drawn by who asks for the page.
    Apart,
}

/// The tag of the element.
pub const TAG: &str = "kalka-ground";
/// The layer it is for, and what the layer says.
pub(crate) const OF: &str = "data-of";
/// All that may be a hole.
const HOLES: &str = "kalka-ground,img[data-of]";
const SAYS: &str = "data-says";

/// As the official app stacks them.
pub(crate) const CSS: &str = ":where([data-kalka-shader],[data-shader]){isolation:isolate;position:relative}kalka-ground{all:unset!important;display:block!important;position:absolute!important;inset:0!important;z-index:-1!important;border-radius:inherit!important;pointer-events:none!important;background-size:100% 100%!important}";

pub(crate) fn write(d: &Doc, id: Id, how: Grounds, out: &mut String) {
    let Some((says, shade)) = said(d, id).and_then(|s| Some((s, Shade::read(s)?))).filter(|_| how != Grounds::Apart) else { return };
    let hole = if how == Grounds::Hole { ";-kalka-hole:open!important" } else { "" };
    out.push_str(&format!("<{TAG} {OF}={id} {SAYS}=\""));
    escape_attr(out, says);
    out.push_str(&format!("\" style=\"background-image:{}!important{hole}\"></{TAG}>", shade.stand_in()))
}

/// A hole in an artboard's page, for the background of a layer.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Hole {
    pub layer: Id,
    /// Of the engine, to paint what is under it.
    pub node: usize,
    size: (f32, f32),
    /// From its own pixels to those of the page.
    to: [f32; 6],
    radii: [f32; 4],
    /// The part of the page where it is seen.
    pub seen: Rect,
    /// A layer around it with round corners.
    round: Option<(Rect, f32)>,
    /// For an object that moves: its file, and the colour behind it.
    pub film: Option<(String, Option<Color>)>,
}

impl Hole {
    /// Draws a background in it: a pixel of the page is `k` points, the corner of the page at `(x, y)`.
    pub fn draw(&self, scene: &mut Scene, shade: &Shade, time: f32, (x, y): (f32, f32), k: f32) {
        let [a, b, c, d, e, f] = self.to.map(|v| v * k);
        scene.push_clip(self.seen.scaled(k).moved(x, y));
        scene.ground(&shade.ground(self.size, time), Spot { to: [a, b, c, d, e + x, f + y], radii: self.radii, cut: self.round.map(|(r, bend)| (r.scaled(k).moved(x, y), bend * k)) });
        scene.pop_clip()
    }
}

impl Hole {
    /// Draws a picture that moves in it, as `draw` does a background.
    pub fn play(&self, scene: &mut Scene, movies: &Movies, (x, y): (f32, f32), k: f32) {
        let Some((file, back)) = &self.film else { return };
        let [a, b, c, d, e, f] = self.to;
        let (kx, ky, angle) = (a.hypot(b), c.hypot(d), b.atan2(a));
        let (w, h) = self.size;
        let (mx, my) = (a * w / 2.0 + c * h / 2.0 + e, b * w / 2.0 + d * h / 2.0 + f);
        let at = Rect::new(mx - w * kx / 2.0, my - h * ky / 2.0, w * kx, h * ky).scaled(k).moved(x, y);
        let clip = self.seen.scaled(k).moved(x, y);
        scene.push_clip(clip);
        if let Some((r, bend)) = self.round {
            scene.push_round_clip(r.scaled(k).moved(x, y), bend * k)
        } else if angle == 0.0 && self.radii[0] > 0.0 {
            scene.push_round_clip(at, self.radii[0] * kx * k)
        } else {
            scene.push_clip(clip)
        }
        if let Some(c) = back {
            scene.fill(at, *c)
        }
        movies.draw(scene, (self.layer, file), at, 1.0, if angle.abs() < 1e-4 { 0.0 } else { angle });
        scene.pop_clip();
        scene.pop_clip()
    }
}

/// The holes of a page just opened, its last word on them: what could not be opened takes a picture.
pub(crate) fn settle(engine: &moteur::Engine, page: &mut moteur::Page) -> Vec<Hole> {
    let all = page.query_all(HOLES);
    if all.is_empty() {
        return vec![];
    }
    let mean = |r: &[[f32; 2]; 4]| r.map(|r| (r[0] + r[1]) / 2.0);
    let holes: Vec<Hole> = page
        .holes()
        .iter()
        .filter_map(|h| {
            let layer = page.attr(h.node, OF)?.parse().ok()?;
            let ([x, y, w, t], m) = (h.rect, h.matrix);
            // Seen from an angle, it is no longer a shape the card draws.
            if m[6].abs() > 1e-6 || m[7].abs() > 1e-6 {
                return None;
            }
            let film = match page.attr(h.node, "src") {
                // Neither slanted, nor over a picture of its own.
                Some(src) if page.name(h.node) == "img" => {
                    let square = (m[0] * m[1] + m[3] * m[4]).abs() < 1e-3 * (m[0] * m[4] - m[1] * m[3]).abs() && m[0] * m[4] - m[1] * m[3] > 0.0;
                    let plain = page.style(h.node, "background-image").is_none_or(|b| b == "none");
                    let back = page.style(h.node, "background-color").and_then(|c| color(&c));
                    let back = back.filter(|c| c.0 & 255 != 0);
                    if !square || !plain || back.is_some() && m[1] != 0.0 {
                        return None;
                    }
                    Some((src.trim_start_matches("../").to_string(), back))
                }
                _ => None,
            };
            let [sx, sy, sw, sh] = h.seen();
            let round = h.round.as_ref().map(|r| (crate::work::upright(r.rect, &r.matrix), mean(&r.radii)[0]));
            Some(Hole { layer, node: h.node, size: (w, t), to: [m[0], m[3], m[1], m[4], m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]], radii: mean(&h.radii), seen: Rect::new(sx, sy, sw, sh), round, film })
        })
        .collect();
    let mut drawn = false;
    for n in all.into_iter().filter(|n| !holes.iter().any(|h| h.node == *n)) {
        if page.name(n) == "img" {
            let style = page.attr(n, "style").and_then(|s| Some(s.strip_suffix(OPEN)?.strip_suffix(EMPTY)?.to_string()));
            if let Some(s) = style {
                page.set_attr(n, "style", &s);
                drawn = true
            }
            continue;
        }
        let size = page.boxes().find(|b| b.node == n).map(|b| (b.rect[2], b.rect[3]));
        let Some((w, h)) = size.filter(|s| s.0 >= 1.0 && s.1 >= 1.0) else { continue };
        let Some(shade) = page.attr(n, SAYS).and_then(Shade::read) else { continue };
        // Two pixels for one of the page, as a sharp screen has, unless it is large.
        let k = (MOST / (w * h)).sqrt().min(2.0).min(8192.0 / w.max(h));
        let (pw, ph) = ((w * k).round().max(1.0) as u32, (h * k).round().max(1.0) as u32);
        // Without a card its colours stay, as a gradient.
        let Some(png) = picture_of(&shade.ground((w, h), 0.0), pw, ph).and_then(|px| png(px, pw, ph)) else { continue };
        let url = format!("{BASE}-ground/{}-{pw}-{ph}.png", sum(page.attr(n, SAYS).unwrap_or_default(), (w, h)));
        engine.provide(&url, png);
        page.set_attr(n, "style", &format!("background-image:url({url})!important"));
        drawn = true
    }
    if drawn {
        page.update();
    }
    holes
}
/// `rgb(1, 2, 3)` or `rgba(1, 2, 3, 0.5)`.
fn color(css: &str) -> Option<Color> {
    let list = css.split_once('(')?.1.trim_end_matches(')');
    let mut n = list.split([',', ' ', '/']).filter(|v| !v.is_empty()).map(|v| v.parse::<f32>().ok());
    let mut one = || n.next().flatten();
    let (r, g, b) = (one()?, one()?, one()?);
    let a = one().unwrap_or(1.0);
    Some(Color([r, g, b, a * 255.0].iter().fold(0, |c, v| c << 8 | v.round().clamp(0.0, 255.0) as u32)))
}
/// The most pixels of a picture.
const MOST: f32 = 4_000_000.0;

fn sum(says: &str, size: (f32, f32)) -> u64 {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut h = DefaultHasher::new();
    (says, size.0.to_bits(), size.1.to_bits()).hash(&mut h);
    h.finish()
}
/// A file does not multiply its colours by their opacity.
fn png(mut px: Vec<u8>, w: u32, h: u32) -> Option<Vec<u8>> {
    for p in px.as_chunks_mut::<4>().0.iter_mut().filter(|p| p[3] != 255 && p[3] != 0) {
        let a = u32::from(p[3]);
        p[..3].iter_mut().for_each(|c| *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8)
    }
    let mut out = vec![];
    let fast = image::codecs::png::PngEncoder::new_with_quality(Cursor::new(&mut out), image::codecs::png::CompressionType::Fast, image::codecs::png::FilterType::Adaptive);
    image::ImageEncoder::write_image(fast, &px, w, h, image::ColorType::Rgba8.into()).ok()?;
    Some(out)
}
