// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Sound packed as AAC-LC, which every player of MP4 knows. Written from ISO 14496-3: long windows only, both sides
//! together or apart, and as many bits as the ear needs rather than so many a second.
use crate::aac_tables::BOOKS;
use std::f32::consts::PI;

/// How many moments a packet holds.
pub const PACKET: usize = 1024;
/// What a reader must know first: AAC-LC, 48 000 times a second, two sides.
pub const ABOUT: [u8; 2] = [0x11, 0x90];
/// The bands the ear hears together, at 48 000 times a second. The last ends near 20 000.
const BANDS: [usize; 48] = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 88, 96, 108, 120, 132, 144, 160, 176, 196, 216, 240, 264, 292, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608, 640, 672, 704, 736, 768, 800, 832, 864, 896];
const MANY: usize = BANDS.len() - 1;
/// The most bits a packet of two sides may have, with room for what ends it.
const MOST: usize = 12_288 - 64;

type Lines = [f32; PACKET];

/// What a window of 2048 moments is made of.
struct Turn {
    window: Vec<f32>,
    /// For the transform of 512 pairs.
    twist: Vec<(f32, f32)>,
    roots: Vec<(f32, f32)>,
}
const PAIRS: usize = PACKET / 2;
impl Turn {
    fn new() -> Turn {
        let n = 2.0 * PACKET as f32;
        let turn = |a: f64| (a.cos() as f32, a.sin() as f32);
        let tau = std::f64::consts::TAU;
        Turn {
            window: (0..2 * PACKET).map(|i| (PI / n * (i as f32 + 0.5)).sin()).collect(),
            twist: (0..PAIRS).map(|i| turn(-tau * (i as f64 + 0.125) / (2 * PACKET) as f64)).collect(),
            roots: (0..PAIRS / 2).map(|i| turn(-tau * i as f64 / PAIRS as f64)).collect(),
        }
    }
    /// The lines of a window: twice the sum of `x[n] * cos(2 pi / 2048 * (n + 512.5) * (k + 0.5))`.
    fn lines(&self, x: &[f32]) -> Lines {
        let w = |i: usize| x[i] * self.window[i];
        let (n, q) = (2 * PACKET, PAIRS);
        // Folded to half its length, then taken two by two.
        let folded = |i: usize| if i < q { -w(3 * q - 1 - i) - w(3 * q + i) } else { w(i - q) - w(3 * q - 1 - i) };
        let mut z: Vec<(f32, f32)> = (0..PAIRS)
            .map(|i| {
                let (a, b) = (folded(2 * i), folded(n / 2 - 1 - 2 * i));
                times((a, b), self.twist[i])
            })
            .collect();
        self.transform(&mut z);
        let mut out = [0.0; PACKET];
        for (i, v) in z.iter().enumerate() {
            let (a, b) = times(*v, self.twist[i]);
            out[2 * i] = 2.0 * a;
            out[PACKET - 1 - 2 * i] = -2.0 * b
        }
        out
    }
    fn transform(&self, z: &mut [(f32, f32)]) {
        let bits = z.len().trailing_zeros();
        for i in 0..z.len() {
            let j = i.reverse_bits() >> (usize::BITS - bits);
            if i < j {
                z.swap(i, j)
            }
        }
        let mut half = 1;
        while half < z.len() {
            let step = z.len() / (2 * half);
            for part in z.chunks_exact_mut(2 * half) {
                let (a, b) = part.split_at_mut(half);
                for i in 0..half {
                    let (x, y) = (a[i], times(b[i], self.roots[i * step]));
                    a[i] = (x.0 + y.0, x.1 + y.1);
                    b[i] = (x.0 - y.0, x.1 - y.1)
                }
            }
            half *= 2
        }
    }
}
fn times(a: (f32, f32), b: (f32, f32)) -> (f32, f32) {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}

#[derive(Default)]
struct Bits {
    out: Vec<u8>,
    held: u64,
    n: u32,
}
impl Bits {
    fn put(&mut self, v: u32, n: u32) {
        self.held = self.held << n | u64::from(v);
        self.n += n;
        while self.n >= 8 {
            self.n -= 8;
            self.out.push((self.held >> self.n) as u8)
        }
    }
    fn code(&mut self, book: usize, i: usize) {
        self.put(BOOKS[book].0[i], u32::from(BOOKS[book].1[i]))
    }
    fn len(&self) -> usize {
        self.out.len() * 8 + self.n as usize
    }
}

/// How loud what is around a band lets a mistake be in it: nobody hears less than that. `sudden` is a packet with a
/// start in it, whose mistakes would be heard before.
fn hidden(x: &Lines, sudden: bool) -> [f32; MANY] {
    let loud: [f32; MANY] = std::array::from_fn(|b| x[BANDS[b]..BANDS[b + 1]].iter().map(|v| v * v).sum());
    let mut out: [f32; MANY] = std::array::from_fn(|b| {
        // Low tones need more care than what hisses.
        let below = 24.0 - 10.0 * b as f32 / MANY as f32;
        loud[b] * 10f32.powf(-below / 10.0)
    });
    // A band also hides something of those above it, and less of those under.
    for b in 1..MANY {
        out[b] = out[b].max(out[b - 1] * 0.03)
    }
    for b in (0..MANY - 1).rev() {
        out[b] = out[b].max(out[b + 1] * 0.003)
    }
    for (b, v) in out.iter_mut().enumerate() {
        let wide = (BANDS[b + 1] - BANDS[b]) as f32;
        *v = (*v * if sudden { 0.05 } else { 1.0 }).max(wide * 300.0)
    }
    out
}

/// One side of a packet, as whole numbers.
struct Side {
    whole: Vec<i32>,
    /// How large the steps of each band are, and the book its numbers are said with: 0 is silence.
    scale: [i32; MANY],
    book: [usize; MANY],
}
const HIGHEST: i32 = 8191;
fn whole(v: f32, step: f32) -> i32 {
    ((v.abs() * step).powf(0.75) + 0.4054) as i32
}
fn mistake(x: &[f32], scale: i32) -> f32 {
    let (step, back) = (2f32.powf(-0.25 * (scale - 100) as f32), 2f32.powf(0.25 * (scale - 100) as f32));
    x.iter()
        .map(|v| {
            let q = whole(*v, step) as f32;
            (v.abs() - q * q.cbrt() * back).powi(2)
        })
        .sum()
}
impl Side {
    fn new(x: &Lines, may: &[f32; MANY], more: f32) -> Side {
        let mut s = Side { whole: vec![0; PACKET], scale: [0; MANY], book: [0; MANY] };
        let mut quiet = [false; MANY];
        for b in 0..MANY {
            let at = &x[BANDS[b]..BANDS[b + 1]];
            let may = may[b] * more;
            if at.iter().map(|v| v * v).sum::<f32>() <= may {
                quiet[b] = true;
                continue;
            }
            // The largest step whose mistakes are hidden. No number may be too large to be said.
            let most = at.iter().fold(0f32, |m, v| m.max(v.abs()));
            let least = 100 + (4.0 * (most / (HIGHEST as f32 - 1.0).powf(4.0 / 3.0)).log2()).ceil() as i32;
            let (mut low, mut high) = (least.clamp(0, 255), 255);
            while low < high {
                let mid = (low + high + 1) / 2;
                if mistake(at, mid) <= may { low = mid } else { high = mid - 1 }
            }
            s.scale[b] = low
        }
        // From one band to the next, the step changes by 60 at most.
        for b in (0..MANY - 1).rev() {
            if !quiet[b] && let Some(n) = (b + 1..MANY).find(|n| !quiet[*n]) {
                s.scale[b] = s.scale[b].min(s.scale[n] + 60)
            }
        }
        let mut last: Option<i32> = None;
        for b in (0..MANY).filter(|b| !quiet[*b]) {
            s.scale[b] = last.map_or(s.scale[b], |l| s.scale[b].min(l + 60));
            last = Some(s.scale[b]);
            let step = 2f32.powf(-0.25 * (s.scale[b] - 100) as f32);
            for i in BANDS[b]..BANDS[b + 1] {
                s.whole[i] = whole(x[i], step).min(HIGHEST) * x[i].signum() as i32
            }
        }
        s.choose(&quiet);
        // A silent band said with the book of those beside it has their steps.
        let mut last = last.and(quiet.iter().position(|q| !q)).map_or(0, |b| s.scale[b]);
        for b in 0..MANY {
            if quiet[b] { s.scale[b] = last } else { last = s.scale[b] }
        }
        s
    }
    /// The books that make it shortest, knowing what it costs to change.
    fn choose(&mut self, quiet: &[bool; MANY]) {
        const CHANGE: usize = 9;
        const NEVER: usize = usize::MAX / 2;
        let mut costs = [[0usize; 12]; MANY];
        let mut from = [[0usize; 12]; MANY];
        for b in 0..MANY {
            let x = &self.whole[BANDS[b]..BANDS[b + 1]];
            let most = x.iter().map(|v| v.abs()).max().unwrap_or(0);
            let best = if b == 0 { 0 } else { (0..12).min_by_key(|k| costs[b - 1][*k]).unwrap_or(0) };
            for book in 0..12 {
                let own = if most > LARGEST[book] || book == 0 && !quiet[b] { NEVER } else { said(None, book, x) };
                let (before, by) = match b {
                    0 => (CHANGE, book),
                    _ if costs[b - 1][book] <= costs[b - 1][best] + CHANGE => (costs[b - 1][book], book),
                    _ => (costs[b - 1][best] + CHANGE, best),
                };
                costs[b][book] = (own + before).min(NEVER);
                from[b][book] = by
            }
        }
        let mut book = (0..12).min_by_key(|k| costs[MANY - 1][*k]).unwrap_or(0);
        for b in (0..MANY).rev() {
            self.book[b] = book;
            book = from[b][book]
        }
    }
    fn write(&self, to: &mut Bits) {
        let first = (0..MANY).find(|b| self.book[*b] > 0).map_or(0, |b| self.scale[b]);
        to.put(first as u32, 8);
        let mut b = 0;
        while b < MANY {
            let mut long = self.book[b..].iter().take_while(|k| **k == self.book[b]).count();
            to.put(self.book[b] as u32, 4);
            b += long;
            while long >= 31 {
                to.put(31, 5);
                long -= 31
            }
            to.put(long as u32, 5)
        }
        let mut last = first;
        for b in (0..MANY).filter(|b| self.book[*b] > 0) {
            to.code(0, (self.scale[b] - last + 60) as usize);
            last = self.scale[b]
        }
        // No pulse, no shape in time, no gain.
        to.put(0, 3);
        for b in 0..MANY {
            said(Some(to), self.book[b], &self.whole[BANDS[b]..BANDS[b + 1]]);
        }
    }
}
/// The largest number each book says.
const LARGEST: [i32; 12] = [0, 1, 1, 2, 2, 4, 4, 7, 7, 12, 12, HIGHEST];
/// Says the numbers of a band with a book. How many bits it takes.
fn said(mut to: Option<&mut Bits>, book: usize, x: &[i32]) -> usize {
    if book == 0 {
        return 0;
    }
    let (many, base, signed) = match book {
        1 | 2 => (4, 3, true),
        3 | 4 => (4, 3, false),
        5 | 6 => (2, 9, true),
        7 | 8 => (2, 8, false),
        9 | 10 => (2, 13, false),
        _ => (2, 17, false),
    };
    let mut bits = 0;
    for part in x.chunks_exact(many) {
        let i = part.iter().fold(0, |i, v| i * base + if signed { v + base / 2 } else { v.abs().min(16) }) as usize;
        bits += usize::from(BOOKS[book].1[i]);
        if let Some(to) = &mut to {
            to.code(book, i)
        }
        if signed {
            continue;
        }
        for v in part.iter().filter(|v| **v != 0) {
            bits += 1;
            if let Some(to) = &mut to {
                to.put(u32::from(*v < 0), 1)
            }
        }
        for v in part.iter().map(|v| v.unsigned_abs()).filter(|v| book == 11 && *v >= 16) {
            let n = v.ilog2();
            bits += 2 * n as usize - 3;
            if let Some(to) = &mut to {
                to.put((1 << (n - 3)) - 2, n - 3);
                to.put(v - (1 << n), n)
            }
        }
    }
    bits
}

/// Packs a sound, a piece after the other.
pub struct Packer {
    turn: Turn,
    /// The end of the piece before, for both sides, as loud as 16 bits say.
    held: [Vec<f32>; 2],
    /// How loud the pieces before were.
    before: f32,
}
impl Default for Packer {
    fn default() -> Packer {
        Packer { turn: Turn::new(), held: [vec![0.0; PACKET], vec![0.0; PACKET]], before: 0.0 }
    }
}
impl Packer {
    /// The next packet, of 1024 moments, each with its left then its right. It is heard one packet later.
    pub fn add(&mut self, x: &[[f32; 2]; PACKET]) -> Vec<u8> {
        let windows: [Vec<f32>; 2] = std::array::from_fn(|s| {
            let new: Vec<f32> = x.iter().map(|v| v[s].clamp(-1.0, 1.0) * 32767.0).collect();
            let all = [std::mem::take(&mut self.held[s]), new].concat();
            self.held[s] = all[PACKET..].to_vec();
            all
        });
        let sudden = self.is_sudden(&windows);
        let [l, r] = [0, 1].map(|s| self.turn.lines(&windows[s]));
        let (m, d): (Lines, Lines) = (std::array::from_fn(|i| (l[i] + r[i]) / 2.0), std::array::from_fn(|i| (l[i] - r[i]) / 2.0));
        let (hl, hr) = (hidden(&l, sudden), hidden(&r, sudden));
        // Where both sides are alike, what they share and what they do not is shorter to say.
        let (mut a, mut b, mut ha, mut hb) = (l, r, hl, hr);
        let mut together = [false; MANY];
        for k in 0..MANY {
            let at = BANDS[k]..BANDS[k + 1];
            // A mistake in either is on both sides.
            let may = hl[k].min(hr[k]) / 2.0;
            let need = |x: &Lines, may: f32| (1.0 + x[at.clone()].iter().map(|v| v * v).sum::<f32>() / may).ln();
            if need(&m, may) + need(&d, may) < need(&l, hl[k]) + need(&r, hr[k]) {
                together[k] = true;
                a[at.clone()].copy_from_slice(&m[at.clone()]);
                b[at.clone()].copy_from_slice(&d[at]);
                (ha[k], hb[k]) = (may, may)
            }
        }
        let mut more = 1.0;
        loop {
            let mut to = Bits::default();
            // Both sides at once, the same window, long and round.
            to.put(1, 3);
            to.put(0, 4);
            to.put(1, 1);
            to.put(0, 4);
            to.put(MANY as u32, 6);
            to.put(0, 1);
            to.put(1, 2);
            together.iter().for_each(|t| to.put(u32::from(*t), 1));
            Side::new(&a, &ha, more).write(&mut to);
            Side::new(&b, &hb, more).write(&mut to);
            to.put(7, 3);
            if to.len() > MOST {
                more *= 1.6;
                continue;
            }
            let left = (8 - to.n) % 8;
            to.put(0, left);
            return to.out;
        }
    }
    /// Something starts in it, much louder than what was heard until then.
    fn is_sudden(&mut self, w: &[Vec<f32>; 2]) -> bool {
        const PART: usize = 128;
        let mut out = false;
        // The first half was looked at with the packet before, but its mistakes are heard here too.
        let mut before = self.before;
        for i in 0..2 * PACKET / PART {
            let loud = w.iter().map(|s| s[i * PART..(i + 1) * PART].iter().map(|v| v * v).sum::<f32>()).sum::<f32>() / PART as f32;
            out |= loud > 1e4 && loud > 12.0 * before;
            before = 0.7 * before + 0.3 * loud;
            if i == PACKET / PART - 1 {
                self.before = before
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_quick_lines_are_the_lines() {
        let x: Vec<f32> = (0..2048).map(|i| ((i * i) as f32 * 0.013).sin() * 900.0 + (i % 7) as f32).collect();
        let t = Turn::new();
        let quick = t.lines(&x);
        for k in [0, 1, 2, 77, 500, 1022, 1023] {
            let slow: f64 = 2.0 * (0..2048).map(|n| (x[n] * t.window[n]) as f64 * (std::f64::consts::TAU / 2048.0 * (n as f64 + 512.5) * (k as f64 + 0.5)).cos()).sum::<f64>();
            assert!((slow as f32 - quick[k]).abs() < 1.0, "{k}: {slow} {}", quick[k])
        }
    }
}
