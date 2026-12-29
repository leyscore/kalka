// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! H.264, the plain profile every reader has: each square of 16 pixels as it was, moved from the picture before, or
//! guessed from its neighbours, and what is left to say. Written from the standard, ITU-T H.264.
//!
//! A picture is cut in bands that know nothing of each other, one for each processor.
use crate::cavlc::{Bits, block};
use crate::planes::{Before, Between, Matrix, Planes, Square, Way, paste, search};
use crate::{Quality, threads};

/// A picture that needs no other comes this often, in seconds: players go there.
const WHOLE: u32 = crate::WHOLE;
/// What one bit is worth, as a distance between pixels.
const BIT: u32 = 6;

const ZIGZAG: [usize; 16] = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15];
/// Blocks of four in the order they are said, by column and row.
const ORDER: [(usize, usize); 16] = [(0, 0), (1, 0), (0, 1), (1, 1), (2, 0), (3, 0), (2, 1), (3, 1), (0, 2), (1, 2), (0, 3), (1, 3), (2, 2), (3, 2), (2, 3), (3, 3)];
const DOWN: [[i32; 3]; 6] = [[13107, 5243, 8066], [11916, 4660, 7490], [10082, 4194, 6554], [9362, 3647, 5825], [8192, 3355, 5243], [7282, 2893, 4559]];
const UP: [[i32; 3]; 6] = [[10, 16, 13], [11, 18, 14], [13, 20, 16], [14, 23, 18], [16, 25, 20], [18, 29, 23]];
/// What a square that moves says of which of its parts have something left, by its number.
const PARTS: [u8; 48] = [0, 16, 1, 2, 4, 8, 32, 3, 5, 10, 12, 15, 47, 7, 11, 13, 14, 6, 9, 31, 35, 37, 42, 44, 33, 34, 36, 40, 39, 43, 45, 46, 17, 18, 20, 24, 19, 21, 26, 28, 23, 27, 29, 30, 22, 25, 38, 41];

pub struct Pictures {
    w: usize,
    h: usize,
    fps: u32,
    /// How coarse what is left is said, out of 51.
    step: i32,
    count: u32,
    source: Planes,
    /// The source of the last picture: what did not change is not looked at again.
    last: Planes,
    made: Planes,
    ways: Vec<Option<Way>>,
}
impl Pictures {
    pub fn new(w: usize, h: usize, fps: u32, q: Quality) -> Pictures {
        let p = Planes::new(w, h);
        // At 20 the eye sees nothing, and no smoothing of the edges is needed.
        let step = match q {
            Quality::Light => 26,
            Quality::Good => 20,
            Quality::Best => 14,
        };
        Pictures { w, h, fps, step, count: 0, ways: vec![None; p.w * p.h / 256], source: p.clone(), last: p.clone(), made: p }
    }
    /// What a reader has to know first: of the film, and of its pictures.
    pub fn about(&self) -> (Vec<u8>, Vec<u8>) {
        let (sw, sh) = (self.source.w, self.source.h);
        let mut b = Bits::default();
        b.put(0x67, 8);
        // The plain profile, without what only it has.
        b.put(66, 8);
        b.put(0b1100_0000, 8);
        b.put(self.level(), 8);
        b.ue(0);
        // Pictures are counted to 16, and come in their order.
        b.ue(0);
        b.ue(2);
        b.ue(1);
        b.put(0, 1);
        b.ue(sw as u32 / 16 - 1);
        b.ue(sh as u32 / 16 - 1);
        b.put(0b11, 2);
        let (right, bottom) = ((sw - self.w) as u32 / 2, (sh - self.h) as u32 / 2);
        b.put((right + bottom > 0) as u32, 1);
        if right + bottom > 0 {
            [0, right, 0, bottom].into_iter().for_each(|v| b.ue(v))
        }
        // How it is seen: the colours of BT.709, 16 to 235.
        b.put(1, 1);
        b.put(0b00, 2);
        b.put(1, 1);
        b.put(5, 3);
        b.put(0b01, 2);
        for v in [1, 13, 1] {
            b.put(v, 8)
        }
        b.put(0, 1);
        // So many pictures a second, always.
        b.put(1, 1);
        b.put(1, 32);
        b.put(self.fps * 2, 32);
        b.put(1, 1);
        b.put(0b000, 3);
        // Nothing waits for a later one.
        b.put(1, 1);
        b.put(1, 1);
        [0, 0, 11, 11, 0, 1].into_iter().for_each(|v| b.ue(v));
        let film = safe(b.end());
        let mut b = Bits::default();
        b.put(0x68, 8);
        b.ue(0);
        b.ue(0);
        b.put(0b00, 2);
        b.ue(0);
        b.ue(0);
        b.ue(0);
        b.put(0b000, 3);
        b.se(self.step - 26);
        b.se(0);
        b.se(0);
        b.put(0b100, 3);
        (film, safe(b.end()))
    }
    /// The smallest reader that can follow.
    fn level(&self) -> u32 {
        let squares = (self.source.w * self.source.h / 256) as u32;
        let second = squares * self.fps;
        let all = [(31, 3600, 108_000), (32, 5120, 216_000), (40, 8192, 245_760), (42, 8704, 522_240), (50, 22_080, 589_824), (51, 36_864, 983_040), (52, 36_864, 2_073_600), (60, 139_264, 4_177_920)];
        all.iter().find(|l| squares <= l.1 && second <= l.2).map_or(62, |l| l.0)
    }

    /// A picture as the file has it, and whether it needs no other.
    pub fn add(&mut self, rgba: &[u8]) -> (Vec<u8>, bool) {
        std::mem::swap(&mut self.source, &mut self.last);
        self.source.read(rgba, self.w, self.h, Matrix::New);
        let whole = self.count.is_multiple_of(WHOLE * self.fps);
        let before = (!whole).then(|| Before::of(&self.made));
        let (w, h) = (self.source.w / 16, self.source.h / 16);
        let high = h.div_ceil(threads().min(h / 4).max(1));
        let number = self.count % (WHOLE * self.fps);
        let turn = self.count / (WHOLE * self.fps) % 2;
        let (source, last, was, step) = (&self.source, &self.last, self.ways.clone(), self.step);
        let bands: Vec<Vec<u8>> = kalka_here::thread::scope(|s| {
            let y = self.made.y.chunks_mut(high * w * 256);
            let u = self.made.u.chunks_mut(high * w * 64);
            let v = self.made.v.chunks_mut(high * w * 64);
            let all: Vec<_> = y
                .zip(u.zip(v))
                .zip(self.ways.chunks_mut(high * w))
                .enumerate()
                .map(|(n, ((y, (u, v)), ways))| {
                    let (before, was) = (before.as_ref(), &was);
                    let rows = ways.len() / w;
                    let band = Band {
                        step,
                        w,
                        h,
                        top: n * high,
                        rows,
                        source,
                        last,
                        before,
                        was,
                        y,
                        u,
                        v,
                        ways,
                        luma: vec![0; w * rows * 16],
                        colour: [vec![0; w * rows * 4], vec![0; w * rows * 4]],
                        bits: Bits::default(),
                        skipped: 0,
                    };
                    s.spawn(move || band.run(number, turn))
                })
                .collect();
            all.into_iter().map(|t| t.join().unwrap_or_default()).collect()
        });
        self.count += 1;
        let mut bytes = vec![];
        for b in bands {
            bytes.extend((b.len() as u32).to_be_bytes());
            bytes.extend(b)
        }
        (bytes, whole)
    }
}

/// Three bytes that would look like the start of something else are told apart.
fn safe(b: Vec<u8>) -> Vec<u8> {
    let mut out = Vec::with_capacity(b.len() + 16);
    let mut zeros = 0;
    for x in b {
        if zeros == 2 && x <= 3 {
            out.push(3);
            zeros = 0
        }
        zeros = if x == 0 { zeros + 1 } else { 0 };
        out.push(x)
    }
    out
}

struct Band<'a> {
    step: i32,
    w: usize,
    h: usize,
    /// Its first row of squares, and how many.
    top: usize,
    rows: usize,
    source: &'a Planes,
    last: &'a Planes,
    before: Option<&'a Before>,
    was: &'a [Option<Way>],
    y: &'a mut [u8],
    u: &'a mut [u8],
    v: &'a mut [u8],
    /// How each square moved; none for one that did not come from the picture before.
    ways: &'a mut [Option<Way>],
    /// How full each block is.
    luma: Vec<u8>,
    colour: [Vec<u8>; 2],
    bits: Bits,
    skipped: u32,
}
/// What is left to say of a square.
struct Left {
    /// The first numbers of the sixteen blocks, when they are said apart.
    first: Option<[i32; 16]>,
    luma: [[i32; 16]; 16],
    colour_first: [[i32; 4]; 2],
    colour: [[[i32; 16]; 4]; 2],
}
impl Left {
    /// Of the four quarters, and of the colours: nothing, their first numbers, all.
    fn parts(&self) -> (u32, u32) {
        let some = |b: &[i32]| b.iter().any(|v| *v != 0);
        let luma = (0..4).filter(|q| self.luma[q * 4..q * 4 + 4].iter().any(|b| some(b))).map(|q| 1 << q).sum();
        let colour = if self.colour.iter().flatten().any(|b| some(b)) { 2 } else { self.colour_first.iter().any(|b| some(b)) as u32 };
        (luma, colour)
    }
}

impl Band<'_> {
    fn run(mut self, number: u32, turn: u32) -> Vec<u8> {
        let whole = self.before.is_none();
        let b = &mut self.bits;
        b.put(if whole { 0x65 } else { 0x41 }, 8);
        b.ue((self.top * self.w) as u32);
        b.ue(if whole { 7 } else { 5 });
        b.ue(0);
        b.put(number % 16, 4);
        if whole {
            b.ue(turn);
            b.put(0b00, 2)
        } else {
            // One picture before, in its order; nothing to forget by hand.
            b.put(0b000, 3)
        }
        b.se(0);
        // Edges are left as they are.
        b.ue(1);
        for r in 0..self.rows {
            for x in 0..self.w {
                self.square(x, r)
            }
        }
        if self.skipped > 0 {
            self.bits.ue(self.skipped)
        }
        safe(self.bits.end())
    }

    fn square(&mut self, x: usize, r: usize) {
        let (y, i) = (self.top + r, r * self.w + x);
        let s = self.source.square(x, y);
        let Some(before) = self.before else {
            let (mode, guess) = self.best_guess(x, r, &s);
            self.guessed(x, r, &s, mode, &guess, 0);
            return;
        };
        let (near, free) = self.expected(x, r);
        let same = self.was[self.top * self.w + i].is_some_and(|w| w == Way::default()) && s == self.last.square(x, y);
        if same && free == Way::default() {
            let as_it_was = before.take(x, y, free, Between::Two);
            return self.skip(x, r, &as_it_was, free);
        }
        let mut guesses = vec![near, free];
        guesses.extend([(x > 0).then(|| i - 1), (r > 0).then(|| i - self.w), (r > 0 && x + 1 < self.w).then(|| i + 1 - self.w)].into_iter().flatten().filter_map(|n| self.ways[n]));
        guesses.extend(self.was[self.top * self.w + i]);
        let cost = |w: Way| if w == free { 0 } else { BIT * (4 + long(w.x - near.x) + long(w.y - near.y)) };
        let (way, off) = search(before, &s.y, (x, y), (self.w, self.h), &guesses, cost);
        if off > 700 {
            let (mode, guess) = self.best_guess(x, r, &s);
            let far: u32 = s.y.iter().zip(&guess.y).map(|(a, b)| a.abs_diff(*b) as u32).sum();
            if far + BIT * 12 < off {
                self.guessed(x, r, &s, mode, &guess, 5);
                return;
            }
        }
        let from = before.take(x, y, way, Between::Two);
        let left = left_of(&s, &from, false, self.step);
        let (luma, colour) = left.parts();
        if luma + colour == 0 && way == free {
            return self.skip(x, r, &from, way);
        }
        self.bits.ue(std::mem::take(&mut self.skipped));
        self.bits.ue(0);
        // In quarters of a pixel.
        self.bits.se((way.x - near.x) as i32 * 4);
        self.bits.se((way.y - near.y) as i32 * 4);
        let parts = (luma | colour << 4) as u8;
        self.bits.ue(PARTS.iter().position(|p| *p == parts).unwrap_or(0) as u32);
        if parts > 0 {
            self.bits.se(0)
        }
        self.say(x, r, &left, luma, colour);
        self.keep(x, r, &made(&from, &left, luma, colour, self.step));
        self.ways[i] = Some(way)
    }
    fn skip(&mut self, x: usize, r: usize, s: &Square, w: Way) {
        self.skipped += 1;
        self.keep(x, r, s);
        self.ways[r * self.w + x] = Some(w)
    }
    /// Where a square is expected to come from, by those around it, and where it does when nothing is said.
    fn expected(&self, x: usize, r: usize) -> (Way, Way) {
        let at = |there: bool, i: usize| there.then(|| self.ways[i]);
        let i = r * self.w + x;
        let left = at(x > 0, i.wrapping_sub(1));
        let up = at(r > 0, i.wrapping_sub(self.w));
        let corner = at(r > 0 && x + 1 < self.w, (i + 1).wrapping_sub(self.w)).or(at(r > 0 && x > 0, i.wrapping_sub(self.w + 1)));
        let all = [left, up, corner];
        let mut some = all.iter().filter_map(|n| n.flatten());
        let near = match (some.next(), some.next()) {
            (Some(one), None) => one,
            _ if up.is_none() && corner.is_none() => left.flatten().unwrap_or_default(),
            _ => {
                let [a, b, c] = all.map(|n| n.flatten().unwrap_or_default());
                let mid = |a: i16, b: i16, c: i16| a.max(b).min(a.min(b).max(c));
                Way { x: mid(a.x, b.x, c.x), y: mid(a.y, b.y, c.y) }
            }
        };
        let still = |n: Option<Option<Way>>| n.is_none_or(|w| w == Some(Way::default()));
        (near, if still(left) || still(up) { Way::default() } else { near })
    }

    /// The ways to guess a square from its neighbours: down, across, their mean, a slope.
    fn best_guess(&self, x: usize, r: usize, s: &Square) -> ([u32; 2], Square) {
        let mut out = Square::default();
        let luma = guess::<16>(&*self.y, self.w * 16, x, r, &s.y, &mut out.y);
        // Both colours take the same one.
        let mut best = (u32::MAX, 0);
        let mut one = [[0u8; 64]; 2];
        for mode in 0..4 {
            let there = guess_one::<8>(&*self.u, self.w * 8, x, r, mode, &mut one[0]) && guess_one::<8>(&*self.v, self.w * 8, x, r, mode, &mut one[1]);
            if there {
                let off = off(&s.u, &one[0]) + off(&s.v, &one[1]);
                if off < best.0 {
                    best = (off, mode);
                    (out.u, out.v) = (one[0], one[1])
                }
            }
        }
        // The two kinds of blocks do not number them the same way.
        ([luma, [2, 1, 0, 3][best.1 as usize]], out)
    }
    fn guessed(&mut self, x: usize, r: usize, s: &Square, mode: [u32; 2], from: &Square, after: u32) {
        let left = left_of(s, from, true, self.step);
        let (luma, colour) = left.parts();
        let luma = if luma > 0 { 15 } else { 0 };
        if self.before.is_some() {
            self.bits.ue(std::mem::take(&mut self.skipped))
        }
        self.bits.ue(after + 1 + mode[0] + 4 * colour + if luma > 0 { 12 } else { 0 });
        self.bits.ue(mode[1]);
        self.bits.se(0);
        self.say(x, r, &left, luma, colour);
        self.keep(x, r, &made(from, &left, luma, colour, self.step));
        self.ways[r * self.w + x] = None
    }

    /// How full the blocks to the left of one and above it are, `side` of them in a square.
    fn near(&self, full: &[u8], side: usize, x: usize, r: usize, (c, l): (usize, usize)) -> u32 {
        let i = (r * self.w + x) * side * side;
        let left = if c > 0 { Some(i + l * side + c - 1) } else { (x > 0).then(|| i - side * side + l * side + side - 1) };
        let up = if l > 0 { Some(i + (l - 1) * side + c) } else { (r > 0).then(|| i - self.w * side * side + (side - 1) * side + c) };
        match (left.map(|n| full[n] as u32), up.map(|n| full[n] as u32)) {
            (Some(a), Some(b)) => (a + b).div_ceil(2),
            (a, b) => a.or(b).unwrap_or(0),
        }
    }
    fn say(&mut self, x: usize, r: usize, left: &Left, luma: u32, colour: u32) {
        let i = r * self.w + x;
        if let Some(first) = &left.first {
            let near = self.near(&self.luma, 4, x, r, (0, 0));
            block(&mut self.bits, &ZIGZAG.map(|z| first[z]), Some(near));
        }
        for (n, (c, l)) in ORDER.into_iter().enumerate() {
            if luma >> (n / 4) & 1 != 0 {
                let near = self.near(&self.luma, 4, x, r, (c, l));
                let from = left.first.is_some() as usize;
                self.luma[i * 16 + l * 4 + c] = block(&mut self.bits, &left.luma[n][from..], Some(near)) as u8
            }
        }
        if colour > 0 {
            for f in &left.colour_first {
                block(&mut self.bits, f, None);
            }
        }
        if colour > 1 {
            for p in 0..2 {
                for n in 0..4 {
                    let near = self.near(&self.colour[p], 2, x, r, (n % 2, n / 2));
                    self.colour[p][i * 4 + n] = block(&mut self.bits, &left.colour[p][n][1..], Some(near)) as u8
                }
            }
        }
    }
    fn keep(&mut self, x: usize, r: usize, s: &Square) {
        paste(self.y, self.w * 16, x * 16, r * 16, 16, &s.y);
        paste(self.u, self.w * 8, x * 8, r * 8, 8, &s.u);
        paste(self.v, self.w * 8, x * 8, r * 8, 8, &s.v)
    }
}
/// How many bits a part of a motion takes, about.
fn long(d: i16) -> u32 {
    if d == 0 { 1 } else { 2 * (d.unsigned_abs() as u32 * 8).ilog2() + 1 }
}
fn off(a: &[u8], b: &[u8]) -> u32 {
    a.iter().zip(b).map(|(a, b)| a.abs_diff(*b) as u32).sum()
}
fn guess<const N: usize>(made: &[u8], stride: usize, x: usize, r: usize, s: &[u8], out: &mut [u8; 256]) -> u32 {
    let mut best = (u32::MAX, 0);
    let mut one = [0u8; 256];
    for mode in 0..4 {
        if guess_one::<N>(made, stride, x, r, mode, &mut one) {
            let o = off(s, &one);
            if o < best.0 {
                best = (o, mode);
                *out = one
            }
        }
    }
    best.1
}
/// Down 0, across 1, their mean 2, a slope 3; `false` without the neighbours for it.
fn guess_one<const N: usize>(made: &[u8], stride: usize, x: usize, r: usize, mode: u32, out: &mut [u8]) -> bool {
    let at = r * N * stride + x * N;
    let up = (r > 0).then(|| &made[at - stride..][..N]);
    let left = (x > 0).then(|| -> [u8; N] { std::array::from_fn(|l| made[at + l * stride - 1]) });
    match mode {
        0 => {
            let Some(up) = up else { return false };
            out.chunks_exact_mut(N).for_each(|o| o.copy_from_slice(up))
        }
        1 => {
            let Some(left) = left else { return false };
            out.chunks_exact_mut(N).zip(left).for_each(|(o, v)| o.fill(v))
        }
        2 if N == 16 => {
            let sum = |s: &[u8]| s.iter().map(|v| *v as u32).sum::<u32>();
            let v = match (up, &left) {
                (Some(a), Some(b)) => (sum(a) + sum(b) + 16) >> 5,
                (Some(a), None) => (sum(a) + 8) >> 4,
                (None, Some(b)) => (sum(b) + 8) >> 4,
                (None, None) => 128,
            };
            out.fill(v as u8)
        }
        2 => {
            // Of a colour, each quarter has its own.
            let sum = |s: &[u8]| s.iter().map(|v| *v as u32).sum::<u32>();
            for n in 0..4 {
                let (c, l) = (n % 2 * 4, n / 2 * 4);
                let (a, b) = (up.map(|u| sum(&u[c..c + 4])), left.as_ref().map(|s| sum(&s[l..l + 4])));
                let v = match (a, b) {
                    (Some(a), Some(b)) if n == 0 || n == 3 => (a + b + 4) >> 3,
                    (Some(a), _) if n == 1 => (a + 2) >> 2,
                    (_, Some(b)) if n == 2 => (b + 2) >> 2,
                    (a, b) => a.or(b).map_or(128, |s| (s + 2) >> 2),
                };
                for l in l..l + 4 {
                    out[l * N + c..][..4].fill(v as u8)
                }
            }
        }
        _ => {
            let (Some(up), Some(left)) = (up, left) else { return false };
            let corner = made[at - stride - 1] as i32;
            let half = N / 2;
            let lean = |s: &[u8]| (1..=half).map(|i| i as i32 * (s[half - 1 + i] as i32 - if i == half { corner } else { s[half - 1 - i] as i32 })).sum::<i32>();
            let (h, v) = (lean(up), lean(&left));
            let slope = |s: i32| if N == 16 { (5 * s + 32) >> 6 } else { (34 * s + 32) >> 6 };
            let (b, c) = (slope(h), slope(v));
            let a = 16 * (up[N - 1] as i32 + left[N - 1] as i32);
            for (i, o) in out[..N * N].iter_mut().enumerate() {
                let (px, py) = ((i % N) as i32 - half as i32 + 1, (i / N) as i32 - half as i32 + 1);
                *o = ((a + b * px + c * py + 16) >> 5).clamp(0, 255) as u8
            }
        }
    }
    true
}

/// Which of three steps a number of a block has.
const fn kind(i: usize) -> usize {
    match (i % 4 % 2, i / 4 % 2) {
        (0, 0) => 0,
        (1, 1) => 1,
        _ => 2,
    }
}
fn forward(d: &[i32; 16]) -> [i32; 16] {
    let mut t = [0; 16];
    let one = |a: i32, b: i32, c: i32, d: i32| [a + b + c + d, 2 * a + b - c - 2 * d, a - b - c + d, a - 2 * b + 2 * c - d];
    for r in 0..4 {
        t[r * 4..r * 4 + 4].copy_from_slice(&one(d[r * 4], d[r * 4 + 1], d[r * 4 + 2], d[r * 4 + 3]))
    }
    let mut out = [0; 16];
    for c in 0..4 {
        for (r, v) in one(t[c], t[c + 4], t[c + 8], t[c + 12]).into_iter().enumerate() {
            out[r * 4 + c] = v
        }
    }
    out
}
/// A number in steps: rounded toward nothing by more than a half, as small ones cost more than they show.
fn less(v: i32, by: i32, shift: i32, share: i32) -> i32 {
    let q = (v.abs() * by + (1 << shift) / share) >> shift;
    if v < 0 { -q } else { q }
}
fn hadamard(d: &[i32; 16]) -> [i32; 16] {
    let one = |a: i32, b: i32, c: i32, d: i32| [a + b + c + d, a + b - c - d, a - b - c + d, a - b + c - d];
    let mut t = [0; 16];
    for r in 0..4 {
        t[r * 4..r * 4 + 4].copy_from_slice(&one(d[r * 4], d[r * 4 + 1], d[r * 4 + 2], d[r * 4 + 3]))
    }
    let mut out = [0; 16];
    for c in 0..4 {
        for (r, v) in one(t[c], t[c + 4], t[c + 8], t[c + 12]).into_iter().enumerate() {
            out[r * 4 + c] = v
        }
    }
    out
}
fn hadamard_2([a, b, c, d]: [i32; 4]) -> [i32; 4] {
    [a + b + c + d, a - b + c - d, a + b - c - d, a - b - c + d]
}

fn left_of(s: &Square, from: &Square, guessed: bool, step: i32) -> Left {
    let (by, shift, share) = (&DOWN[step as usize % 6], 15 + step / 6, if guessed { 3 } else { 5 });
    let turned = |a: &[u8], b: &[u8], stride: usize, c: usize, l: usize| {
        let mut d = [0; 16];
        for (i, o) in d.iter_mut().enumerate() {
            let p = (l * 4 + i / 4) * stride + c * 4 + i % 4;
            *o = a[p] as i32 - b[p] as i32
        }
        forward(&d)
    };
    let steps = |t: &[i32; 16]| ZIGZAG.map(|z| less(t[z], by[kind(z)], shift, share));
    let mut out = Left { first: None, luma: [[0; 16]; 16], colour_first: [[0; 4]; 2], colour: [[[0; 16]; 4]; 2] };
    let mut first = [0; 16];
    for (n, (c, l)) in ORDER.into_iter().enumerate() {
        let t = turned(&s.y, &from.y, 16, c, l);
        first[l * 4 + c] = t[0];
        out.luma[n] = steps(&t);
        if guessed {
            out.luma[n][0] = 0
        }
    }
    if guessed {
        out.first = Some(hadamard(&first).map(|v| less(v / 2, by[0], shift + 1, share)))
    }
    for (p, (a, b)) in [(&s.u, &from.u), (&s.v, &from.v)].into_iter().enumerate() {
        let mut first = [0; 4];
        for n in 0..4 {
            let t = turned(a, b, 8, n % 2, n / 2);
            first[n] = t[0];
            out.colour[p][n] = steps(&t);
            out.colour[p][n][0] = 0
        }
        out.colour_first[p] = hadamard_2(first).map(|v| less(v, by[0], shift + 1, share))
    }
    out
}
/// What a reader makes of it, to the last bit.
fn made(from: &Square, left: &Left, luma: u32, colour: u32, step: i32) -> Square {
    let (up, high) = (&UP[step as usize % 6], step / 6);
    let mut out = from.clone();
    let first = left.first.map(|f| hadamard(&f).map(|v| (v * up[0] * 16 + (1 << (5 - high))) >> (6 - high)));
    let unfold = |q: &[i32; 16], first: Option<i32>| {
        let mut d = [0; 16];
        for (v, z) in q.iter().zip(ZIGZAG) {
            d[z] = (v * up[kind(z)]) << high
        }
        if let Some(f) = first {
            d[0] = f
        }
        d
    };
    for (n, (c, l)) in ORDER.into_iter().enumerate() {
        let q = if luma >> (n / 4) & 1 != 0 { left.luma[n] } else { [0; 16] };
        add(&mut out.y, 16, c, l, unfold(&q, first.map(|f| f[l * 4 + c])))
    }
    if colour > 0 {
        for (p, plane) in [&mut out.u, &mut out.v].into_iter().enumerate() {
            let first = hadamard_2(left.colour_first[p]).map(|v| ((v * up[0] * 16) << high) >> 5);
            for (n, f) in first.into_iter().enumerate() {
                let q = if colour > 1 { left.colour[p][n] } else { [0; 16] };
                add(plane, 8, n % 2, n / 2, unfold(&q, Some(f)))
            }
        }
    }
    out
}
fn add(to: &mut [u8], stride: usize, c: usize, l: usize, mut d: [i32; 16]) {
    if d == [0; 16] {
        return;
    }
    let one = |a: i32, b: i32, c: i32, d: i32| {
        let (e, f, g, h) = (a + c, a - c, (b >> 1) - d, b + (d >> 1));
        [e + h, f + g, f - g, e - h]
    };
    for r in 0..4 {
        let v = one(d[r * 4], d[r * 4 + 1], d[r * 4 + 2], d[r * 4 + 3]);
        d[r * 4..r * 4 + 4].copy_from_slice(&v)
    }
    for x in 0..4 {
        for (r, v) in one(d[x], d[x + 4], d[x + 8], d[x + 12]).into_iter().enumerate() {
            let p = &mut to[(l * 4 + r) * stride + c * 4 + x];
            *p = (*p as i32 + ((v + 32) >> 6)).clamp(0, 255) as u8
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_set_of_parts_has_its_number() {
        let mut all = PARTS;
        all.sort();
        assert!(all.iter().enumerate().all(|(i, p)| i == *p as usize))
    }
}
