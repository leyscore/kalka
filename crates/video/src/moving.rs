// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! GIF: at most 256 colours a picture, and only what changed since the one before.
use crate::Quality;
use gif::{DisposalMethod, Encoder, Frame, Repeat};
use std::collections::HashMap;

/// The last place says "as before".
const COLOURS: usize = 255;
const FEW: usize = 63;

pub struct Pictures {
    w: usize,
    h: usize,
    fps: u32,
    colours: usize,
    /// It plays one time and stays at its end.
    pub once: bool,
    to: Option<Encoder<Vec<u8>>>,
    last: Vec<u8>,
    /// Written once it is known how long it stays.
    open: Option<(Frame<'static>, u32)>,
    count: u32,
}
impl Pictures {
    pub fn new(w: usize, h: usize, fps: u32, q: Quality) -> Pictures {
        let to = Encoder::new(vec![], w as u16, h as u16, &[]).ok();
        Pictures { w, h, fps, colours: if q == Quality::Light { FEW } else { COLOURS }, once: false, to, last: vec![], open: None, count: 0 }
    }
    pub fn add(&mut self, rgba: &[u8]) {
        let n = self.count;
        if n == 0 && !self.once && self.to.as_mut().is_some_and(|e| e.set_repeat(Repeat::Infinite).is_err()) {
            self.to = None
        }
        self.count += 1;
        let area = if self.last.is_empty() { Some((0, 0, self.w, self.h)) } else { changed(&self.last, rgba, self.w) };
        let Some((x, y, w, h)) = area else { return };
        self.close(n);
        let old = (!self.last.is_empty()).then_some(&self.last);
        let mut pixels = Vec::with_capacity(w * h);
        for r in y..y + h {
            for c in x..x + w {
                let i = (r * self.w + c) * 4;
                pixels.push(if old.is_some_and(|o| o[i..i + 3] == rgba[i..i + 3]) { None } else { Some([rgba[i], rgba[i + 1], rgba[i + 2]]) })
            }
        }
        let (palette, buffer) = fewer(&pixels, w, (x, y), self.colours);
        let transparent = Some((palette.len() / 3) as u8);
        let palette = Some([&palette[..], &[0, 0, 0]].concat());
        self.open = Some((Frame { left: x as u16, top: y as u16, width: w as u16, height: h as u16, palette, transparent, buffer: buffer.into(), dispose: DisposalMethod::Keep, ..Frame::default() }, n));
        self.last.clear();
        self.last.extend(rgba)
    }
    /// The open picture stayed until picture `n`.
    fn close(&mut self, n: u32) {
        // Time is in hundredths here: the rest goes to the next one.
        let at = |n: u32| (n * 100 + self.fps / 2) / self.fps;
        if let Some((mut f, from)) = self.open.take() {
            f.delay = (at(n) - at(from)).clamp(2, 65535) as u16;
            if self.to.as_mut().is_some_and(|e| e.write_frame(&f).is_err()) {
                self.to = None
            }
        }
    }
    pub fn end(mut self) -> Option<Vec<u8>> {
        self.close(self.count);
        self.to?.into_inner().ok()
    }
}
/// The smallest box around what is not the same.
fn changed(a: &[u8], b: &[u8], w: usize) -> Option<(usize, usize, usize, usize)> {
    let (mut l, mut r, mut t, mut e) = (w, 0, usize::MAX, 0);
    for (y, (a, b)) in a.chunks_exact(w * 4).zip(b.chunks_exact(w * 4)).enumerate() {
        if a == b {
            continue;
        }
        let differs = |(a, b): (&[u8], &[u8])| a[..3] != b[..3];
        let mut both = a.chunks_exact(4).zip(b.chunks_exact(4));
        let Some(first) = both.position(differs) else { continue };
        let last = a.chunks_exact(4).zip(b.chunks_exact(4)).rposition(differs).unwrap_or(first);
        (l, r, t, e) = (l.min(first), r.max(last + 1), t.min(y), y + 1)
    }
    (r > 0).then(|| (l, t, r - l, e - t))
}

/// The colours that say these best, and which one each pixel takes.
fn fewer(pixels: &[Option<[u8; 3]>], w: usize, (x, y): (usize, usize), most: usize) -> (Vec<u8>, Vec<u8>) {
    let mut exact: HashMap<[u8; 3], u8> = HashMap::new();
    for p in pixels.iter().flatten() {
        let n = exact.len();
        exact.entry(*p).or_insert(n.min(255) as u8);
        if exact.len() > most {
            break;
        }
    }
    if exact.len() <= most {
        let mut palette = vec![0; exact.len() * 3];
        exact.iter().for_each(|(c, i)| palette[*i as usize * 3..][..3].copy_from_slice(c));
        let as_before = exact.len() as u8;
        return (palette, pixels.iter().map(|p| p.map_or(as_before, |c| exact[&c])).collect());
    }
    // By cells of 8 shades: how many pixels, and their sum.
    let mut cells = vec![[0u32; 4]; 1 << 15];
    let cell = |c: [u8; 3]| (c[0] as usize >> 3) << 10 | (c[1] as usize >> 3) << 5 | c[2] as usize >> 3;
    for p in pixels.iter().flatten() {
        let e = &mut cells[cell(*p)];
        (0..3).for_each(|i| e[i] += p[i] as u32);
        e[3] += 1
    }
    let mean = |e: &[u32; 4]| [0, 1, 2].map(|i| (e[i] / e[3]) as u8);
    let seen: Vec<([u8; 3], u32)> = cells.iter().filter(|e| e[3] > 0).map(|e| (mean(e), e[3])).collect();
    let mut groups = vec![seen];
    // The group whose pixels are the furthest from each other is cut in two, until there are enough.
    let spread = |g: &[([u8; 3], u32)]| {
        (0..3)
            .map(|i| {
                let (n, sum, square) = g.iter().fold((0.0, 0.0, 0.0), |(n, s, q), (c, k)| (n + *k as f64, s + *k as f64 * c[i] as f64, q + *k as f64 * (c[i] as f64).powi(2)));
                (square - sum * sum / n, i, sum / n)
            })
            .max_by(|a, b| a.0.total_cmp(&b.0))
            .unwrap_or((0.0, 0, 0.0))
    };
    let mut wide: Vec<_> = groups.iter().map(|g| spread(g)).collect();
    while groups.len() < most {
        let Some(n) = (0..groups.len()).max_by(|a, b| wide[*a].0.total_cmp(&wide[*b].0)).filter(|n| wide[*n].0 > 0.5) else { break };
        let (_, i, at) = wide[n];
        let (low, high): (Vec<_>, Vec<_>) = std::mem::take(&mut groups[n]).into_iter().partition(|(c, _)| c[i] as f64 <= at);
        if low.is_empty() || high.is_empty() {
            groups[n] = [low, high].concat();
            wide[n].0 = 0.0;
            continue;
        }
        (wide[n], groups[n]) = (spread(&low), low);
        wide.push(spread(&high));
        groups.push(high)
    }
    let palette: Vec<[u8; 3]> = groups
        .iter()
        .map(|g| {
            let n: u64 = g.iter().map(|c| c.1 as u64).sum();
            [0, 1, 2].map(|i| (g.iter().map(|(c, k)| c[i] as u64 * *k as u64).sum::<u64>() / n.max(1)) as u8)
        })
        .collect();
    let mut known: HashMap<[u8; 3], u8> = HashMap::new();
    let mut nearest = |c: [u8; 3]| {
        *known.entry(c).or_insert_with(|| {
            let far = |p: &[u8; 3]| (0..3).map(|i| [3, 6, 1][i] * (p[i] as i32 - c[i] as i32).pow(2)).sum::<i32>();
            palette.iter().enumerate().min_by_key(|(_, p)| far(p)).map_or(0, |(i, _)| i as u8)
        })
    };
    // A grain that stays in place from one picture to the next, so that slopes of colour do not show steps.
    const GRAIN: [[i16; 4]; 4] = [[-4, 0, -3, 1], [2, -2, 3, -1], [-3, 1, -4, 0], [3, -1, 2, -2]];
    let out = pixels.iter().enumerate().map(|(i, p)| match p {
        None => palette.len() as u8,
        Some(c) => nearest(c.map(|v| (v as i16 + GRAIN[(y + i / w) % 4][(x + i % w) % 4]).clamp(0, 255) as u8)),
    });
    let out = out.collect();
    (palette.concat(), out)
}
