// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An animated WebP, any picture of it when it is asked for. Its list of pictures is read without opening one, so how
//! long it is costs nothing. <https://developers.google.com/speed/webp/docs/riff_container>
use crate::movie::{Moving, Moment};
use image::codecs::webp::WebPDecoder;
use image::{DynamicImage, ImageDecoder};
use std::io::Cursor;
use std::ops::Range;
use std::time::Duration;

/// A picture larger than this, in points, is not opened.
const LARGEST: usize = 1 << 26;

struct Part {
    x: usize,
    y: usize,
    w: usize,
    h: usize,
    /// When it is over.
    to: Duration,
    /// Put over what is there, instead of in its place.
    over: bool,
    /// Taken away before the next one.
    goes: bool,
    data: Range<usize>,
}
pub(crate) struct Webp {
    bytes: Vec<u8>,
    w: usize,
    h: usize,
    parts: Vec<Part>,
    /// What is seen after the picture of this place.
    seen: Option<(usize, Vec<u8>)>,
}

/// How long an animated WebP is, once through. `None` for a file that does not move.
pub fn long_of(bytes: &[u8]) -> Option<Duration> {
    parts(bytes)?.2.last().map(|p| p.to)
}

fn three(b: &[u8]) -> usize {
    b[0] as usize | (b[1] as usize) << 8 | (b[2] as usize) << 16
}
fn parts(b: &[u8]) -> Option<(usize, usize, Vec<Part>)> {
    if b.get(..4)? != b"RIFF" || b.get(8..12)? != b"WEBP" {
        return None;
    }
    let (mut at, mut size, mut all) = (12, None, vec![]);
    let mut to = Duration::ZERO;
    while let Some(head) = b.get(at..at + 8) {
        let long = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
        let own = at + 8..at.checked_add(8)?.checked_add(long)?;
        // Cut short: what is there is shown.
        let Some(data) = b.get(own.clone()) else { break };
        match &head[..4] {
            b"VP8X" if long >= 10 => size = Some((three(&data[4..]) + 1, three(&data[7..]) + 1)),
            b"ANMF" if long > 16 => {
                let (w, h) = size?;
                // As browsers do: one that is hardly shown would take all the time there is.
                to += Duration::from_millis(three(&data[12..]).max(10) as u64);
                let p = Part { x: three(data) * 2, y: three(&data[3..]) * 2, w: three(&data[6..]) + 1, h: three(&data[9..]) + 1, to, over: data[15] & 2 == 0, goes: data[15] & 1 != 0, data: own.start + 16..own.end };
                if p.x + p.w > w || p.y + p.h > h {
                    return None;
                }
                all.push(p)
            }
            _ => {}
        }
        at = own.end + long % 2
    }
    let (w, h) = size?;
    (!all.is_empty() && w * h <= LARGEST).then_some((w, h, all))
}

impl Webp {
    pub fn read(bytes: Vec<u8>) -> Option<Webp> {
        let (w, h, parts) = parts(&bytes)?;
        Some(Webp { bytes, w, h, parts, seen: None })
    }
    /// The picture of one part, as a file of its own.
    fn open(&self, p: &Part) -> Option<Vec<u8>> {
        let data = self.bytes.get(p.data.clone())?;
        let mut body = b"WEBP".to_vec();
        if data.starts_with(b"ALPH") {
            body.extend(b"VP8X");
            body.extend(10u32.to_le_bytes());
            body.extend([0x10, 0, 0, 0]);
            for v in [p.w - 1, p.h - 1] {
                body.extend(&(v as u32).to_le_bytes()[..3])
            }
        }
        body.extend(data);
        let mut file = b"RIFF".to_vec();
        file.extend((body.len() as u32).to_le_bytes());
        file.extend(body);
        let d = WebPDecoder::new(Cursor::new(file)).ok()?;
        if d.dimensions() != (p.w as u32, p.h as u32) {
            return None;
        }
        let mut px = DynamicImage::from_decoder(d).ok()?.into_rgba8().into_raw();
        for p in px.chunks_exact_mut(4).filter(|p| p[3] != 255) {
            let a = u16::from(p[3]);
            (0..3).for_each(|c| p[c] = (u16::from(p[c]) * a / 255) as u8)
        }
        Some(px)
    }
    /// The last picture that needs nothing of those before it, up to `i`.
    fn start(&self, i: usize) -> usize {
        // Every one taken away leaves nothing behind.
        if self.parts[..i].iter().all(|p| p.goes) {
            return i;
        }
        let whole = |p: &Part| !p.over && p.w == self.w && p.h == self.h;
        self.parts[..=i].iter().rposition(whole).unwrap_or(0)
    }
}
impl Moving for Webp {
    fn long(&self) -> Duration {
        self.parts.last().map_or(Duration::ZERO, |p| p.to)
    }
    fn at(&mut self, at: Duration) -> Option<Moment> {
        let i = self.parts.partition_point(|p| p.to <= at).min(self.parts.len() - 1);
        let start = self.start(i);
        let (from, mut px) = match self.seen.take() {
            Some((n, px)) if n <= i && n + 1 > start => (n + 1, px),
            _ => (start, vec![0; self.w * self.h * 4]),
        };
        for n in from..=i {
            let p = &self.parts[n];
            let line = |p: &Part, y: usize| ((p.y + y) * self.w + p.x) * 4..((p.y + y) * self.w + p.x + p.w) * 4;
            if let Some(old) = n.checked_sub(1).map(|o| &self.parts[o]).filter(|o| o.goes) {
                (0..old.h).for_each(|y| px[line(old, y)].fill(0))
            }
            let new = self.open(p)?;
            for (y, row) in new.chunks_exact(p.w * 4).enumerate() {
                let to = &mut px[line(p, y)];
                if !p.over {
                    to.copy_from_slice(row);
                    continue;
                }
                for (a, b) in to.chunks_exact_mut(4).zip(row.chunks_exact(4)) {
                    let left = 255 - u16::from(b[3]);
                    (0..4).for_each(|c| a[c] = (u16::from(b[c]) + u16::from(a[c]) * left / 255).min(255) as u8)
                }
            }
        }
        self.seen = Some((i, px.clone()));
        let from = i.checked_sub(1).map_or(Duration::ZERO, |o| self.parts[o].to);
        Some(Moment { w: self.w as u32, h: self.h as u32, pixels: px, from, to: self.parts[i].to })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Four points wide, one high: each part is a colour, where it is, and how it is put.
    fn file(all: &[([u8; 4], usize, usize, u8)]) -> Vec<u8> {
        let chunk = |name: &[u8], data: &[u8]| [name, &(data.len() as u32).to_le_bytes(), data, &vec![0; data.len() % 2]].concat();
        let mut body = [b"WEBP".to_vec(), chunk(b"VP8X", &[0x12, 0, 0, 0, 3, 0, 0, 0, 0, 0]), chunk(b"ANIM", &[0; 6])].concat();
        for (color, x, w, how) in all {
            let mut one = vec![];
            image::codecs::webp::WebPEncoder::new_lossless(&mut one).encode(&color.repeat(*w), *w as u32, 1, image::ExtendedColorType::Rgba8).unwrap();
            let head = [(*x / 2) as u8, 0, 0, 0, 0, 0, (*w - 1) as u8, 0, 0, 0, 0, 0, 100, 0, 0, *how];
            body.extend(chunk(b"ANMF", &[&head[..], &one[12..]].concat()))
        }
        chunk(b"RIFF", &body)
    }
    const RED: [u8; 4] = [255, 0, 0, 255];
    const BLUE: [u8; 4] = [0, 0, 255, 255];
    const NONE: [u8; 4] = [0; 4];

    #[test]
    fn any_moment_is_the_same_however_it_is_reached() {
        let ms = Duration::from_millis;
        for (how, want) in [(0b00, [[RED, RED], [RED, BLUE], [RED, BLUE]]), (0b11, [[RED, RED], [NONE, BLUE], [RED, NONE]])] {
            let f = file(&[(RED, 0, 4, how), (BLUE, 2, 2, how), (RED, 0, 2, how)]);
            assert_eq!(long_of(&f), Some(ms(300)));
            let mut m = Webp::read(f).unwrap();
            for i in [0, 1, 2, 0, 2, 1, 1, 0] {
                let s = m.at(ms(i * 100 + 50)).unwrap();
                assert_eq!((s.from, s.to), (ms(i * 100), ms(i * 100 + 100)));
                assert_eq!([&s.pixels[..4], &s.pixels[8..12]], want[i as usize], "{how} {i}");
            }
        }
    }
    #[test]
    fn a_broken_file_is_refused_and_a_cut_one_shows_what_it_has() {
        let f = file(&[(RED, 0, 4, 0), (BLUE, 2, 2, 0)]);
        for n in 0..f.len() {
            if let Some(mut m) = Webp::read(f[..n].to_vec()) {
                m.at(Duration::from_millis(150));
            }
        }
        // Outside of the picture.
        assert!(long_of(&file(&[(RED, 2, 4, 0)])).is_none());
    }
}
