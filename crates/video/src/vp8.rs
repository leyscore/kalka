// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! VP8, the format of WebM that every browser reads. The same squares as `h264`, said another way: each yes or no
//! costs as much as it surprises. Written from RFC 6386.
use crate::Quality;
use crate::planes::{Before, Between, Matrix, Planes, Square, Way, paste, search};
use crate::vp8_tables::{AC, DC, MOTION, MOTION_STAY, NEAR, TOKENS, TOKENS_STAY};

/// A picture that needs no other comes this often, in seconds.
const WHOLE: u32 = crate::WHOLE;
const BIT: u32 = 6;

const ZIGZAG: [usize; 16] = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15];
/// Numbers of a block that are as likely as each other.
const PLACE: [usize; 16] = [0, 1, 2, 3, 6, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 7];
/// Kinds of blocks: light without its first number, those first numbers, a colour.
const LIGHT: usize = 0;
const FIRST: usize = 1;
const COLOUR: usize = 2;
/// Large numbers: from which one, and how likely each bit of the rest is not set.
const LARGE: [(u32, &[u8]); 6] = [(5, &[159]), (7, &[165, 145]), (11, &[173, 148, 140]), (19, &[176, 155, 140, 135]), (35, &[180, 157, 141, 134, 130]), (67, &[254, 254, 243, 230, 196, 177, 153, 140, 133, 130, 129])];

/// Yes or no, one after the other, each with how likely a no is, out of 256.
struct Bools {
    out: Vec<u8>,
    low: u32,
    range: u32,
    room: u32,
}
impl Bools {
    fn new() -> Bools {
        Bools { out: vec![], low: 0, range: 255, room: 24 }
    }
    fn put(&mut self, yes: bool, no: u8) {
        let split = 1 + (((self.range - 1) * no as u32) >> 8);
        if yes {
            let (low, over) = self.low.overflowing_add(split);
            self.low = low;
            if over {
                self.carry()
            }
            self.range -= split
        } else {
            self.range = split
        }
        while self.range < 128 {
            self.range <<= 1;
            if self.low >> 31 != 0 {
                self.carry()
            }
            self.low <<= 1;
            self.room -= 1;
            if self.room == 0 {
                self.out.push((self.low >> 24) as u8);
                self.low &= 0xff_ffff;
                self.room = 8
            }
        }
    }
    fn carry(&mut self) {
        for b in self.out.iter_mut().rev() {
            *b = b.wrapping_add(1);
            if *b != 0 {
                break;
            }
        }
    }
    fn number(&mut self, v: u32, bits: u32) {
        (0..bits).rev().for_each(|b| self.put(v >> b & 1 != 0, 128))
    }
    fn end(mut self) -> Vec<u8> {
        self.number(0, 32);
        self.out
    }
}

#[derive(Clone, Copy, PartialEq)]
enum From {
    Before(Way),
    /// Guessed from its neighbours: down 0, across 1, their mean 2, their slope 3; the light, then the colours.
    Around([u8; 2]),
}
struct Said {
    from: From,
    /// Its numbers in steps, in the order they are said: 16 blocks of light, 4 and 4 of colour, the first numbers.
    /// None when nothing is left to say.
    left: Option<Box<[[i32; 16]; 25]>>,
}

pub struct Pictures {
    w: usize,
    h: usize,
    fps: u32,
    /// How coarse what is left is said, out of 127, and what that makes of each kind.
    step: usize,
    steps: Steps,
    count: u32,
    source: Planes,
    last: Planes,
    made: Planes,
    was: Vec<Option<Way>>,
    tokens: [u8; 1056],
}
impl Pictures {
    pub fn new(w: usize, h: usize, fps: u32, q: Quality) -> Pictures {
        let p = Planes::new(w, h);
        // As coarse as `h264` is.
        let step = match q {
            Quality::Light => 32,
            Quality::Good => 14,
            Quality::Best => 5,
        };
        Pictures { w, h, fps, step, steps: steps(step), count: 0, was: vec![None; p.w * p.h / 256], source: p.clone(), last: p.clone(), made: p, tokens: TOKENS }
    }
    /// A picture as the file has it, and whether it needs no other.
    pub fn add(&mut self, rgba: &[u8]) -> (Vec<u8>, bool) {
        std::mem::swap(&mut self.source, &mut self.last);
        self.source.read(rgba, self.w, self.h, Matrix::Old);
        let whole = self.count.is_multiple_of(WHOLE * self.fps);
        self.count += 1;
        if whole {
            self.tokens = TOKENS
        }
        let before = (!whole).then(|| Before::of(&self.made));
        let (w, h) = (self.source.w / 16, self.source.h / 16);
        let mut all: Vec<Said> = Vec::with_capacity(w * h);
        for y in 0..h {
            for x in 0..w {
                let s = self.square(x, y, before.as_ref(), &all);
                all.push(s)
            }
        }
        self.was = all.iter().map(|s| if let From::Before(w) = s.from { Some(w) } else { None }).collect();
        (self.write(&all, whole), whole)
    }

    fn square(&mut self, x: usize, y: usize, before: Option<&Before>, all: &[Said]) -> Said {
        let (w, h) = (self.source.w / 16, self.source.h / 16);
        let s = self.source.square(x, y);
        let i = y * w + x;
        if let Some(b) = before {
            if self.was[i] == Some(Way::default()) && s == self.last.square(x, y) {
                self.keep(x, y, &b.take(x, y, Way::default(), Between::Six));
                return Said { from: From::Before(Way::default()), left: None };
            }
            let known = Known::of(all, x, y, w, h);
            let mut guesses = vec![known.nearest, known.near, known.best];
            guesses.extend(self.was[i]);
            let cost = |m: Way| {
                if m == Way::default() {
                    0
                } else if m == known.nearest || m == known.near {
                    BIT * 2
                } else {
                    BIT * (6 + long(m.x - known.best.x) + long(m.y - known.best.y))
                }
            };
            let (way, off) = search(b, &s.y, (x, y), (w, h), &guesses, cost);
            let around = if off > 700 { Some(self.guess(x, y, &s)) } else { None };
            let far = |g: &Square| s.y.iter().zip(&g.y).map(|(a, b)| a.abs_diff(*b) as u32).sum::<u32>();
            if around.as_ref().is_none_or(|g| far(&g.1) + BIT * 12 >= off) {
                return self.said(x, y, &s, From::Before(way), &b.take(x, y, way, Between::Six));
            }
        }
        let (mode, g) = self.guess(x, y, &s);
        self.said(x, y, &s, From::Around(mode), &g)
    }
    fn said(&mut self, x: usize, y: usize, s: &Square, from: From, g: &Square) -> Said {
        let left = left_of(s, g, if matches!(from, From::Before(_)) { 5 } else { 3 }, &self.steps);
        let left = left.iter().flatten().any(|v| *v != 0).then_some(left);
        match &left {
            Some(l) => self.keep(x, y, &made(g, l, &self.steps)),
            None => self.keep(x, y, g),
        }
        Said { from, left }
    }
    fn keep(&mut self, x: usize, y: usize, s: &Square) {
        let m = &mut self.made;
        paste(&mut m.y, m.w, x * 16, y * 16, 16, &s.y);
        paste(&mut m.u, m.w / 2, x * 8, y * 8, 8, &s.u);
        paste(&mut m.v, m.w / 2, x * 8, y * 8, 8, &s.v)
    }
    fn guess(&self, x: usize, y: usize, s: &Square) -> ([u8; 2], Square) {
        let (m, mut out) = (&self.made, Square::default());
        let off = |a: &[u8], b: &[u8]| a.iter().zip(b).map(|(a, b)| a.abs_diff(*b) as u32).sum::<u32>();
        let (mut light, mut colour) = ((u32::MAX, 0), (u32::MAX, 0));
        let mut one = Square::default();
        for mode in 0..4 {
            if !around::<16>(&m.y, m.w, x, y, mode, &mut one.y) {
                continue;
            }
            around::<8>(&m.u, m.w / 2, x, y, mode, &mut one.u);
            around::<8>(&m.v, m.w / 2, x, y, mode, &mut one.v);
            let (l, c) = (off(&s.y, &one.y), off(&s.u, &one.u) + off(&s.v, &one.v));
            if l < light.0 {
                light = (l, mode);
                out.y = one.y
            }
            if c < colour.0 {
                colour = (c, mode);
                (out.u, out.v) = (one.u, one.v)
            }
        }
        ([light.1, colour.1], out)
    }

    fn write(&mut self, all: &[Said], whole: bool) -> Vec<u8> {
        let (w, h) = (self.source.w / 16, self.source.h / 16);
        // First as a list, to know how likely each branch is in this picture.
        let mut list: Vec<(u16, bool)> = vec![];
        let mut fixed: Vec<(usize, u8, bool)> = vec![];
        let (mut up, mut side) = (vec![[0u8; 9]; w], [0u8; 9]);
        for (i, s) in all.iter().enumerate() {
            let x = i % w;
            if x == 0 {
                side = [0; 9]
            }
            let Some(left) = &s.left else {
                (up[x], side) = ([0; 9], [0; 9]);
                continue;
            };
            let mut say = |n: usize, kind: usize, a: usize, b: usize| {
                let some = tokens(&left[n], kind, up[x][a] + side[b], &mut list, &mut fixed) as u8;
                (up[x][a], side[b]) = (some, some)
            };
            say(24, FIRST, 8, 8);
            (0..16).for_each(|n| say(n, LIGHT, n % 4, n / 4));
            for p in 0..2 {
                (0..4).for_each(|n| say(16 + p * 4 + n, COLOUR, 4 + p * 2 + n % 2, 4 + p * 2 + n / 2))
            }
        }
        let mut count = vec![[0u32; 2]; 1056];
        list.iter().for_each(|(at, yes)| count[*at as usize][*yes as usize] += 1);

        let mut b = Bools::new();
        if whole {
            // The colours of BT.601; numbers are kept between 0 and 255 by the reader.
            b.number(0, 2)
        }
        // No zones, and edges as they are.
        b.number(0, 1);
        b.number(1, 1);
        b.number(0, 6 + 3 + 1);
        b.number(0, 2);
        b.number(self.step as u32, 7);
        b.number(0, 5);
        if whole {
            b.number(1, 1)
        } else {
            // The two other pictures that can be kept are left alone, this one is the next one's.
            b.number(0, 2 + 2 + 2 + 2);
            b.number(1, 1);
            b.number(1, 1)
        }
        for (at, [no, yes]) in count.into_iter().enumerate() {
            let is = self.tokens[at];
            let to = share(no, yes);
            let gain = bits(no, yes, is) - bits(no, yes, to) - 8.0 + bits(1, 0, TOKENS_STAY[at]) - bits(0, 1, TOKENS_STAY[at]);
            let change = to != is && gain > 0.0;
            b.put(change, TOKENS_STAY[at]);
            if change {
                b.number(to as u32, 8);
                self.tokens[at] = to
            }
        }
        let empty = all.iter().filter(|s| s.left.is_none()).count() as u32;
        let more = share(all.len() as u32 - empty, empty);
        b.number(1, 1);
        b.number(more as u32, 8);
        let moved = all.iter().filter(|s| matches!(s.from, From::Before(_))).count() as u32;
        let fresh = share(all.len() as u32 - moved, moved);
        if !whole {
            b.number(fresh as u32, 8);
            // Always from the last picture.
            b.number(255, 8);
            b.number(128, 8);
            b.number(0, 2);
            MOTION_STAY.iter().flatten().for_each(|p| b.put(false, *p))
        }
        for (i, s) in all.iter().enumerate() {
            b.put(s.left.is_none(), more);
            match s.from {
                From::Around([light, colour]) => {
                    if whole {
                        b.put(true, 145);
                        b.put(light == 1 || light == 3, 156);
                        if light == 1 || light == 3 { b.put(light == 3, 128) } else { b.put(light == 0, 163) }
                    } else {
                        b.put(false, fresh);
                        b.put(light != 2, 112);
                        if light != 2 {
                            b.put(light == 3, 86);
                            if light == 3 { b.put(false, 37) } else { b.put(light == 1, 140) }
                        }
                    }
                    let likely = if whole { [142, 114, 183] } else { [162, 101, 204] };
                    b.put(colour != 2, likely[0]);
                    if colour != 2 {
                        b.put(colour != 0, likely[1]);
                        if colour != 0 {
                            b.put(colour == 3, likely[2])
                        }
                    }
                }
                From::Before(way) => {
                    b.put(true, fresh);
                    b.put(false, 255);
                    Known::of(&all[..i], i % w, i / w, w, h).say(way, &mut b)
                }
            }
        }
        let head = b.end();
        let mut t = Bools::new();
        let mut rest = fixed.iter().peekable();
        for (n, (at, yes)) in list.iter().enumerate() {
            t.put(*yes, self.tokens[*at as usize]);
            while let Some((_, no, yes)) = rest.next_if(|f| f.0 == n + 1) {
                t.put(*yes, *no)
            }
        }
        let tag = !whole as u32 | 1 << 4 | (head.len() as u32) << 5;
        let mut out = tag.to_le_bytes()[..3].to_vec();
        if whole {
            out.extend([0x9d, 0x01, 0x2a]);
            out.extend((self.w as u16).to_le_bytes());
            out.extend((self.h as u16).to_le_bytes())
        }
        out.extend(head);
        out.extend(t.end());
        out
    }
}
/// How likely a no is, from how many there were.
fn share(no: u32, yes: u32) -> u8 {
    if no + yes == 0 { 128 } else { (no as u64 * 256 / (no + yes) as u64).clamp(1, 255) as u8 }
}
fn bits(no: u32, yes: u32, p: u8) -> f32 {
    let p = p as f32 / 256.0;
    -(no as f32 * p.log2() + yes as f32 * (1.0 - p).log2())
}

/// The branches a block takes. `fixed` are those whose chances never change, by how many others come first.
fn tokens(q: &[i32; 16], kind: usize, near: u8, list: &mut Vec<(u16, bool)>, fixed: &mut Vec<(usize, u8, bool)>) -> bool {
    let from = (kind == LIGHT) as usize;
    let end = q.iter().rposition(|v| *v != 0).map_or(from, |n| n + 1).max(from);
    let (mut ctx, mut after_zero) = (near as usize, false);
    for i in from..16 {
        let at = |b: usize| ((kind * 8 + PLACE[i]) * 33 + ctx * 11 + b) as u16;
        if !after_zero {
            list.push((at(0), i < end));
        }
        if i >= end {
            break;
        }
        let v = q[i].unsigned_abs();
        list.push((at(1), v > 0));
        after_zero = v == 0;
        if v == 0 {
            ctx = 0;
            continue;
        }
        list.push((at(2), v > 1));
        if v > 1 {
            list.push((at(3), v > 4));
            if v <= 4 {
                list.push((at(4), v > 2));
                if v > 2 {
                    list.push((at(5), v == 4))
                }
            } else {
                let large = LARGE.iter().rposition(|l| v >= l.0).unwrap_or(0);
                list.push((at(6), large > 1));
                if large < 2 {
                    list.push((at(7), large == 1))
                } else {
                    list.push((at(8), large > 3));
                    list.push((at(9 + large / 4), large % 2 == 1))
                }
                let (first, odds) = LARGE[large];
                for (n, p) in odds.iter().enumerate() {
                    fixed.push((list.len(), *p, (v - first) >> (odds.len() - 1 - n) & 1 != 0))
                }
            }
        }
        fixed.push((list.len(), 128, q[i] < 0));
        ctx = if v > 1 { 2 } else { 1 };
    }
    end > from
}

/// What the squares around one say of where it comes from.
struct Known {
    nearest: Way,
    near: Way,
    /// What a new motion is said from.
    best: Way,
    odds: [u8; 4],
}
impl Known {
    fn of(all: &[Said], x: usize, y: usize, w: usize, h: usize) -> Known {
        let i = y * w + x;
        let mut ways = [Way::default(); 4];
        let mut count = [0usize; 4];
        let mut n = 0;
        for (there, at, weight) in [(y > 0, i.wrapping_sub(w), 2), (x > 0, i.wrapping_sub(1), 2), (x > 0 && y > 0, i.wrapping_sub(w + 1), 1)] {
            let Some(From::Before(m)) = there.then(|| all[at].from) else { continue };
            if m == Way::default() {
                count[0] += weight;
                continue;
            }
            if n == 0 || ways[n] != m {
                n += 1;
                ways[n] = m
            }
            count[n] += weight
        }
        if count[3] > 0 && ways[1] == ways[3] {
            count[1] += 1
        }
        if count[2] > count[1] {
            count.swap(1, 2);
            ways.swap(1, 2)
        }
        // No further than one square outside.
        let within = |m: Way| {
            let one = |v: i16, p: usize, n: usize| (v as i32).clamp(-(p as i32 * 16) - 16, (n - 1 - p) as i32 * 16 + 16) as i16;
            Way { x: one(m.x, x, w), y: one(m.y, y, h) }
        };
        let best = if count[1] >= count[0] { ways[1] } else { Way::default() };
        // Squares are never cut in smaller ones here.
        Known { nearest: within(ways[1]), near: within(ways[2]), best: within(best), odds: [NEAR[count[0]][0], NEAR[count[1]][1], NEAR[count[2]][2], NEAR[0][3]] }
    }
    fn say(&self, m: Way, b: &mut Bools) {
        let moves = m != Way::default();
        b.put(moves, self.odds[0]);
        if !moves {
            return;
        }
        b.put(m != self.nearest, self.odds[1]);
        if m == self.nearest {
            return;
        }
        b.put(m != self.near, self.odds[2]);
        if m == self.near {
            return;
        }
        b.put(false, self.odds[3]);
        for (d, p) in [(m.y - self.best.y, &MOTION[0]), (m.x - self.best.x, &MOTION[1])] {
            // In quarters of a pixel.
            let v = d.unsigned_abs() as u32 * 4;
            b.put(v > 7, p[0]);
            if v > 7 {
                let bit = |b: &mut Bools, n: u32| b.put(v >> n & 1 != 0, p[9 + n as usize]);
                (0..3).chain((4..10).rev()).for_each(|n| bit(b, n));
                if v > 15 {
                    bit(b, 3)
                }
            } else {
                b.put(v > 3, p[2]);
                b.put(v & 2 != 0, p[if v > 3 { 6 } else { 3 }]);
                b.put(v & 1 != 0, p[if v > 3 { 7 } else { 4 } + (v >> 1 & 1) as usize])
            }
            if v > 0 {
                b.put(d < 0, p[1])
            }
        }
    }
}
fn long(d: i16) -> u32 {
    if d == 0 {
        3
    } else if d.unsigned_abs() < 2 {
        5
    } else {
        12
    }
}

/// Down 0, across 1, their mean 2, their slope 3; `false` without the neighbours for it.
fn around<const N: usize>(made: &[u8], stride: usize, x: usize, y: usize, mode: u8, out: &mut [u8]) -> bool {
    let at = y * N * stride + x * N;
    let up = (y > 0).then(|| &made[at - stride..][..N]);
    let left = (x > 0).then(|| -> [u8; N] { std::array::from_fn(|l| made[at + l * stride - 1]) });
    let sum = |s: &[u8]| s.iter().map(|v| *v as u32).sum::<u32>();
    let n = N as u32;
    match (mode, up, left) {
        (0, Some(up), _) => out.chunks_exact_mut(N).for_each(|o| o.copy_from_slice(up)),
        (1, _, Some(left)) => out.chunks_exact_mut(N).zip(left).for_each(|(o, v)| o.fill(v)),
        (2, up, left) => out.fill(match (up, left) {
            (Some(a), Some(b)) => (sum(a) + sum(&b) + n) / (2 * n),
            (Some(a), None) => (sum(a) + n / 2) / n,
            (None, Some(b)) => (sum(&b) + n / 2) / n,
            (None, None) => 128,
        } as u8),
        (3, Some(up), Some(left)) => {
            let corner = made[at - stride - 1] as i32;
            for (o, l) in out.chunks_exact_mut(N).zip(left) {
                o.iter_mut().zip(up).for_each(|(o, u)| *o = (l as i32 + *u as i32 - corner).clamp(0, 255) as u8)
            }
        }
        _ => return false,
    }
    true
}

/// The steps of the first number and of the others: of the light, of its first numbers, of a colour.
type Steps = [[i32; 2]; 3];
fn steps(step: usize) -> Steps {
    let (dc, ac) = (DC[step] as i32, AC[step] as i32);
    let fine = ac * 155 / 100;
    [[dc, ac], [dc * 2, if fine < 8 { 8 } else { fine }], [if dc > 132 { 132 } else { dc }, ac]]
}

/// The first numbers of blocks, spread and gathered: it undoes itself but for its size.
fn spread(d: &[i32; 16]) -> [i32; 16] {
    let one = |a: i32, b: i32, c: i32, d: i32| [a + b + c + d, a + b - c - d, a - b - c + d, a - b + c - d];
    let mut t = [0; 16];
    for c in 0..4 {
        for (r, v) in one(d[c], d[c + 4], d[c + 8], d[c + 12]).into_iter().enumerate() {
            t[r * 4 + c] = v
        }
    }
    for r in 0..4 {
        let v = one(t[r * 4], t[r * 4 + 1], t[r * 4 + 2], t[r * 4 + 3]);
        t[r * 4..r * 4 + 4].copy_from_slice(&v)
    }
    t
}
fn forward(d: &[f32; 16]) -> [f32; 16] {
    // Half the square root of two times the cosine and the sine of an eighth of a turn's half.
    const A: f32 = 0.653_281_5;
    const B: f32 = 0.270_598_05;
    let one = |a: f32, b: f32, c: f32, d: f32| {
        let (s, t, u, v) = (a + d, b + c, a - d, b - c);
        [(s + t) * 0.5, u * A + v * B, (s - t) * 0.5, u * B - v * A]
    };
    let mut t = [0.0; 16];
    for r in 0..4 {
        t[r * 4..r * 4 + 4].copy_from_slice(&one(d[r * 4], d[r * 4 + 1], d[r * 4 + 2], d[r * 4 + 3]))
    }
    let mut out = [0.0; 16];
    for c in 0..4 {
        for (r, v) in one(t[c], t[c + 4], t[c + 8], t[c + 12]).into_iter().enumerate() {
            // Readers halve it.
            out[r * 4 + c] = v * 2.0
        }
    }
    out
}
fn left_of(s: &Square, g: &Square, share: i32, steps: &Steps) -> Box<[[i32; 16]; 25]> {
    let extra = 1.0 / share as f32;
    let less = |v: f32, step: i32| ((v.abs() / step as f32 + extra) as i32).min(2047) * if v < 0.0 { -1 } else { 1 };
    let turned = |a: &[u8], b: &[u8], stride: usize, c: usize, l: usize| {
        forward(&std::array::from_fn(|i| {
            let p = (l * 4 + i / 4) * stride + c * 4 + i % 4;
            a[p] as f32 - b[p] as f32
        }))
    };
    let mut out = Box::new([[0; 16]; 25]);
    let mut first = [0; 16];
    let in_steps = |t: &[f32; 16], [dc, ac]: [i32; 2]| -> [i32; 16] { std::array::from_fn(|i| less(t[ZIGZAG[i]], if i == 0 { dc } else { ac })) };
    for n in 0..16 {
        let t = turned(&s.y, &g.y, 16, n % 4, n / 4);
        first[n] = t[0].round() as i32;
        out[n] = in_steps(&t, steps[LIGHT]);
        out[n][0] = 0
    }
    out[24] = in_steps(&spread(&first).map(|v| v as f32 / 2.0), steps[FIRST]);
    for (p, (a, b)) in [(&s.u, &g.u), (&s.v, &g.v)].into_iter().enumerate() {
        for n in 0..4 {
            out[16 + p * 4 + n] = in_steps(&turned(a, b, 8, n % 2, n / 2), steps[COLOUR])
        }
    }
    out
}
/// What a reader makes of it, to the last bit.
fn made(g: &Square, left: &[[i32; 16]; 25], steps: &Steps) -> Square {
    let unfold = |q: &[i32; 16], [dc, ac]: [i32; 2]| {
        let mut d = [0; 16];
        for (i, v) in q.iter().enumerate() {
            d[ZIGZAG[i]] = v * if i == 0 { dc } else { ac }
        }
        d
    };
    let mut out = g.clone();
    let first = spread(&unfold(&left[24], steps[FIRST])).map(|v| (v + 3) >> 3);
    for n in 0..16 {
        let mut d = unfold(&left[n], steps[LIGHT]);
        d[0] = first[n];
        add(&mut out.y, 16, n % 4, n / 4, d)
    }
    for (p, plane) in [&mut out.u, &mut out.v].into_iter().enumerate() {
        for n in 0..4 {
            add(plane, 8, n % 2, n / 2, unfold(&left[16 + p * 4 + n], steps[COLOUR]))
        }
    }
    out
}
fn add(to: &mut [u8], stride: usize, c: usize, l: usize, mut d: [i32; 16]) {
    if d == [0; 16] {
        return;
    }
    let sin = |v: i32| (v * 35468) >> 16;
    let cos = |v: i32| v + ((v * 20091) >> 16);
    let one = |a: i32, b: i32, c: i32, d: i32| {
        let (e, f, g, h) = (a + c, a - c, sin(b) - cos(d), cos(b) + sin(d));
        [e + h, f + g, f - g, e - h]
    };
    for x in 0..4 {
        for (r, v) in one(d[x], d[x + 4], d[x + 8], d[x + 12]).into_iter().enumerate() {
            d[r * 4 + x] = v
        }
    }
    for r in 0..4 {
        for (x, v) in one(d[r * 4], d[r * 4 + 1], d[r * 4 + 2], d[r * 4 + 3]).into_iter().enumerate() {
            let p = &mut to[(l * 4 + r) * stride + c * 4 + x];
            *p = (*p as i32 + ((v + 4) >> 3)).clamp(0, 255) as u8
        }
    }
}
