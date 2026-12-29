// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An object that moves, as a picture any browser plays: an animated WebP, which keeps what is behind it in sight.
//!
//! The pictures are written on their own, many at a time, and only what each has in it: the format allows it, and
//! an object that moves changes everywhere anyway. <https://developers.google.com/speed/webp/docs/riff_container>
use crate::draw::{Ready, share};
use crate::look::{Look, Motion};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

/// How many pictures are shown in a second, and at most in all: a long animation has fewer in each second.
const PACE: f32 = 24.0;
const MOST: usize = 240;
/// How long a whole turn takes, in seconds.
const ROUND: f32 = 8.0;
#[cfg(not(target_arch = "wasm32"))]
const FINE: f32 = 82.0;

impl Ready {
    /// How long its movement is at its own speed, in seconds. `None` when nothing moves.
    pub fn long(&self, m: Motion) -> Option<f32> {
        match m {
            Motion::Still => None,
            Motion::Turn => Some(ROUND),
            Motion::Clip(i) => self.clips().get(i).map(|c| c.long),
        }
    }
    /// Takes the pose of the moment, from 0 to 1, and answers how it is seen then.
    pub fn moment(&mut self, look: &Look, at: f32) -> Look {
        let mut l = look.clone();
        if l.motion == Motion::Turn {
            l.turn[1] += 360.0 * at
        }
        let long = self.long(l.motion).unwrap_or(0.0);
        self.pose(l.motion, long * at);
        l
    }
}

/// The whole movement, once: a browser plays it over and over. `None` when nothing moves, or once `stop` is set.
/// `tell` hears how much is done, from 0 to 1.
pub fn film(r: &mut Ready, look: &Look, w: usize, h: usize, stop: &AtomicBool, tell: &dyn Fn(f32)) -> Option<Vec<u8>> {
    let long = r.long(look.motion)? / look.speed.max(0.01);
    let n = ((long * PACE).round() as usize).clamp(2, MOST);
    let mut out = Strip::new(w, h);
    // What waits to be written takes room: a few pictures at a time.
    for some in (0..n).collect::<Vec<_>>().chunks(12) {
        let ms = |i: usize| (long * 1000.0 * i as f32 / n as f32).round() as u32;
        let mut drawn = vec![];
        for i in some {
            let l = r.moment(look, *i as f32 / n as f32);
            drawn.push((r.draw(&l, w, h, stop)?, ms(i + 1) - ms(*i)))
        }
        out.add(&drawn, stop)?;
        tell((some[0] + some.len()) as f32 / n as f32)
    }
    Some(out.end())
}
/// A picture that moves, being written.
pub struct Strip {
    w: usize,
    h: usize,
    all: Vec<u8>,
}
impl Strip {
    pub fn new(w: usize, h: usize) -> Strip {
        Strip { w, h, all: vec![] }
    }
    /// Pictures of its size, red, green, blue and how much is there, each with how many milliseconds it stays. `None`
    /// once `stop` is set.
    pub fn add(&mut self, some: &[(Vec<u8>, u32)], stop: &AtomicBool) -> Option<()> {
        for (m, (_, ms)) in share(some.len(), |i| if stop.load(Relaxed) { None } else { part(&some[i].0, self.w, self.h) }).into_iter().zip(some) {
            self.all.extend(chunk(b"ANMF", &framed(m?, *ms)))
        }
        Some(())
    }
    /// The file, which plays over and over.
    pub fn end(self) -> Vec<u8> {
        let mut out = b"WEBP".to_vec();
        // It has clear parts and it moves.
        let mut head = vec![0x12, 0, 0, 0];
        head.extend(three(self.w - 1));
        head.extend(three(self.h - 1));
        out.extend(chunk(b"VP8X", &head));
        // Clear behind, for ever.
        out.extend(chunk(b"ANIM", &[0; 6]));
        out.extend(self.all);
        chunk(b"RIFF", &out)
    }
}
/// A picture cut to what is in it.
struct Cut {
    x: usize,
    y: usize,
    w: usize,
    h: usize,
    data: Vec<u8>,
}
fn part(p: &[u8], w: usize, h: usize) -> Option<Cut> {
    let there = |x: usize, y: usize| p[(y * w + x) * 4 + 3] > 0;
    let rows = || (0..h).filter(|y| (0..w).any(|x| there(x, *y)));
    let (top, end) = (rows().next().unwrap_or(0), rows().next_back().unwrap_or(0) + 1);
    let (mut left, mut right) = (w, 0);
    for y in top..end {
        left = (0..left).find(|x| there(*x, y)).unwrap_or(left);
        right = (right..w).rev().find(|x| there(*x, y)).map_or(right, |x| x + 1)
    }
    if left >= right {
        (left, right) = (0, 1)
    }
    // The format only says even places.
    let (x, y) = (left & !1, top & !1);
    let (cw, ch) = (right - x, end - y);
    let own: Vec<u8> = (y..end).flat_map(|r| &p[(r * w + x) * 4..(r * w + right) * 4]).copied().collect();
    let file = written(&own, cw as u32, ch as u32)?;
    Some(Cut { x, y, w: cw, h: ch, data: inside(&file)? })
}
#[cfg(not(target_arch = "wasm32"))]
fn written(own: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    Some(webp::Encoder::from_rgba(own, w, h).encode_simple(false, FINE).ok()?.to_vec())
}
/// A browser has no libwebp: nothing is lost of the picture, and the file is larger.
#[cfg(target_arch = "wasm32")]
fn written(own: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    let mut out = vec![];
    image::codecs::webp::WebPEncoder::new_lossless(&mut out).encode(own, w, h, image::ExtendedColorType::Rgba8).ok()?;
    Some(out)
}
/// What a file of one picture has that a moving one takes: the picture, and how clear it is.
fn inside(file: &[u8]) -> Option<Vec<u8>> {
    let mut out = vec![];
    let mut at = 12;
    while let Some(head) = file.get(at..at + 8) {
        let long = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
        let to = at + 8 + long.next_multiple_of(2);
        if matches!(&head[..4], b"ALPH" | b"VP8 " | b"VP8L") {
            out.extend(file.get(at..to)?)
        }
        at = to
    }
    (!out.is_empty()).then_some(out)
}
fn framed(c: Cut, ms: u32) -> Vec<u8> {
    let mut out = vec![];
    for v in [c.x / 2, c.y / 2, c.w - 1, c.h - 1, ms as usize] {
        out.extend(three(v))
    }
    // Put in place of what was there, and cleared after.
    out.push(0b11);
    out.extend(c.data);
    out
}
fn three(v: usize) -> [u8; 3] {
    let [a, b, c, _] = (v as u32).to_le_bytes();
    [a, b, c]
}
fn chunk(name: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = name.to_vec();
    out.extend((data.len() as u32).to_le_bytes());
    out.extend(data);
    out.resize(out.len().next_multiple_of(2), 0);
    out
}
