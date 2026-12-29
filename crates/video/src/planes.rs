// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A picture as both formats want it: light at each pixel, colour at every other one, in squares of 16; the
//! picture before with room around it, and where a square of it went.

/// Pixels kept around a picture that others start from: what comes from outside has something to come from.
pub const ROOM: usize = 32;

/// `w` and `h` are whole squares of 16; `u` and `v` have half as many each way.
#[derive(Clone)]
pub struct Planes {
    pub w: usize,
    pub h: usize,
    pub y: Vec<u8>,
    pub u: Vec<u8>,
    pub v: Vec<u8>,
}
/// How much of red, green and blue is in the light: the sum that a reader undoes.
#[derive(Clone, Copy)]
pub enum Matrix {
    /// BT.601, the only one of VP8.
    Old,
    /// BT.709, of all that is high definition.
    New,
}
impl Planes {
    pub fn new(w: usize, h: usize) -> Planes {
        let (w, h) = (w.next_multiple_of(16), h.next_multiple_of(16));
        Planes { w, h, y: vec![16; w * h], u: vec![128; w * h / 4], v: vec![128; w * h / 4] }
    }
    /// From RGBA, `w` by `h`; the last pixels go on to the end of the squares.
    pub fn read(&mut self, rgba: &[u8], w: usize, h: usize, m: Matrix) {
        // In 65536ths, from 0..255 to 16..235 and 16..240.
        let ([yr, yg, yb], [ur, ug, ub], [vr, vg, vb]) = match m {
            Matrix::Old => ([16829, 33039, 6416], [-9714, -19071, 28785], [28785, -24104, -4681]),
            Matrix::New => ([11966, 40254, 4064], [-6596, -22189, 28785], [28785, -26145, -2640]),
        };
        let (pw, threads) = (self.w, crate::threads());
        let rows = (self.h / 16).div_ceil(threads) * 16;
        kalka_here::thread::scope(|s| {
            for (n, ((y, u), v)) in self.y.chunks_mut(rows * pw).zip(self.u.chunks_mut(rows * pw / 4)).zip(self.v.chunks_mut(rows * pw / 4)).enumerate() {
                s.spawn(move || {
                    let line = |r: usize| &rgba[(n * rows + r).min(h - 1) * w * 4..][..w * 4];
                    for (r, out) in y.chunks_exact_mut(pw).enumerate() {
                        for (o, p) in out.iter_mut().zip(line(r).chunks_exact(4)) {
                            *o = ((yr * p[0] as i32 + yg * p[1] as i32 + yb * p[2] as i32 + (16 << 16) + 32768) >> 16) as u8
                        }
                        let last = out[w - 1];
                        out[w..].fill(last)
                    }
                    for (r, (u, v)) in u.chunks_exact_mut(pw / 2).zip(v.chunks_exact_mut(pw / 2)).enumerate() {
                        let (a, b) = (line(r * 2), line(r * 2 + 1));
                        for (x, (u, v)) in u.iter_mut().zip(v).enumerate() {
                            let (l, r) = ((x * 2).min(w - 1) * 4, (x * 2 + 1).min(w - 1) * 4);
                            let sum = |c: usize| a[l + c] as i32 + a[r + c] as i32 + b[l + c] as i32 + b[r + c] as i32;
                            let (r, g, b) = (sum(0), sum(1), sum(2));
                            let half = (128 << 18) + (1 << 17);
                            *u = ((ur * r + ug * g + ub * b + half) >> 18) as u8;
                            *v = ((vr * r + vg * g + vb * b + half) >> 18) as u8
                        }
                    }
                });
            }
        })
    }
    /// The square at a place, in squares.
    pub fn square(&self, x: usize, y: usize) -> Square {
        let mut s = Square::default();
        cut(&self.y, self.w, x * 16, y * 16, 16, &mut s.y);
        cut(&self.u, self.w / 2, x * 8, y * 8, 8, &mut s.u);
        cut(&self.v, self.w / 2, x * 8, y * 8, 8, &mut s.v);
        s
    }
}
#[derive(Clone, PartialEq)]
pub struct Square {
    pub y: [u8; 256],
    pub u: [u8; 64],
    pub v: [u8; 64],
}
impl Default for Square {
    fn default() -> Square {
        Square { y: [0; 256], u: [0; 64], v: [0; 64] }
    }
}
fn cut(from: &[u8], stride: usize, x: usize, y: usize, side: usize, to: &mut [u8]) {
    for (r, out) in to.chunks_exact_mut(side).enumerate() {
        out.copy_from_slice(&from[(y + r) * stride + x..][..side])
    }
}
/// Puts a block where it goes in rows that may start further down than the picture.
pub fn paste(to: &mut [u8], stride: usize, x: usize, y: usize, side: usize, from: &[u8]) {
    for (r, line) in from.chunks_exact(side).enumerate() {
        to[(y + r) * stride + x..][..side].copy_from_slice(line)
    }
}

/// A motion, in whole pixels.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub struct Way {
    pub x: i16,
    pub y: i16,
}

/// The picture before, as readers have it, with room around.
pub struct Before {
    stride: usize,
    y: Vec<u8>,
    /// The two colours have half the room.
    u: Vec<u8>,
    v: Vec<u8>,
}
impl Before {
    pub fn of(p: &Planes) -> Before {
        let y = wide(&p.y, p.w, p.h, ROOM);
        Before { stride: p.w + 2 * ROOM, y, u: wide(&p.u, p.w / 2, p.h / 2, ROOM / 2), v: wide(&p.v, p.w / 2, p.h / 2, ROOM / 2) }
    }
    /// How far a square is from where it may have been.
    pub fn off(&self, s: &[u8; 256], x: usize, y: usize, w: Way, most: u32) -> u32 {
        let from = &self.y[self.at(x, y, w)..];
        let mut sum = 0;
        for (a, b) in s.chunks_exact(16).zip(from.chunks(self.stride)) {
            sum += a.iter().zip(&b[..16]).map(|(a, b)| a.abs_diff(*b) as u32).sum::<u32>();
            if sum >= most {
                break;
            }
        }
        sum
    }
    fn at(&self, x: usize, y: usize, w: Way) -> usize {
        let to = |p: usize, d: i16| (p * 16 + ROOM).wrapping_add_signed(d as isize);
        to(y, w.y) * self.stride + to(x, w.x)
    }
    pub fn take(&self, x: usize, y: usize, w: Way, between: Between) -> Square {
        let mut s = Square::default();
        cut(&self.y[self.at(x, y, w)..], self.stride, 0, 0, 16, &mut s.y);
        let stride = self.stride / 2;
        let to = |p: usize, d: i16| (p * 8 + ROOM / 2).wrapping_add_signed((d >> 1) as isize);
        let at = to(y, w.y) * stride + to(x, w.x);
        // Colours are at every other pixel: an odd motion falls between two.
        let odd = (w.x & 1 != 0, w.y & 1 != 0);
        for (from, to) in [(&self.u, &mut s.u), (&self.v, &mut s.v)] {
            match (odd, between) {
                ((false, false), _) => cut(&from[at..], stride, 0, 0, 8, to),
                (_, Between::Two) => two(from, stride, at, odd, to),
                (_, Between::Six) => six(from, stride, at, odd, to),
            }
        }
        s
    }
}
/// How what is between two pixels is found.
#[derive(Clone, Copy)]
pub enum Between {
    /// From the two, H.264.
    Two,
    /// From three on each side, VP8.
    Six,
}
fn two(from: &[u8], stride: usize, at: usize, (across, down): (bool, bool), to: &mut [u8; 64]) {
    let (dx, dy) = (across as usize, down as usize * stride);
    for (i, o) in to.iter_mut().enumerate() {
        let p = at + i / 8 * stride + i % 8;
        *o = ((from[p] as u32 + from[p + dx] as u32 + from[p + dy] as u32 + from[p + dx + dy] as u32 + 2) >> 2) as u8
    }
}
fn six(from: &[u8], stride: usize, at: usize, (across, down): (bool, bool), to: &mut [u8; 64]) {
    let mix = |a: [i32; 6]| ((3 * (a[0] + a[5]) - 16 * (a[1] + a[4]) + 77 * (a[2] + a[3]) + 64) >> 7).clamp(0, 255);
    // Two rows above and three below, for the second pass.
    let mut rows = [[0i32; 8]; 13];
    for (r, row) in rows.iter_mut().enumerate() {
        let p = at + r * stride - 2 * stride;
        for (x, o) in row.iter_mut().enumerate() {
            let at = |d: usize| from[p + x + d - 2] as i32;
            *o = if across { mix([at(0), at(1), at(2), at(3), at(4), at(5)]) } else { at(2) }
        }
    }
    for (i, o) in to.iter_mut().enumerate() {
        let (r, x) = (i / 8, i % 8);
        *o = if down { mix(std::array::from_fn(|n| rows[r + n][x])) } else { rows[r + 2][x] } as u8
    }
}
fn wide(p: &[u8], w: usize, h: usize, room: usize) -> Vec<u8> {
    let stride = w + 2 * room;
    let mut out = vec![0; stride * (h + 2 * room)];
    for (r, line) in out.chunks_exact_mut(stride).enumerate() {
        let from = &p[r.saturating_sub(room).min(h - 1) * w..][..w];
        line[..room].fill(from[0]);
        line[room..room + w].copy_from_slice(from);
        line[room + w..].fill(from[w - 1])
    }
    out
}

/// Where a square of the picture before is that looks most like this one, and how far it is from it. `guesses` are
/// tried first; `cost` is what saying a motion takes, in the same measure. No further than 16 pixels outside.
pub fn search(b: &Before, s: &[u8; 256], (x, y): (usize, usize), (w, h): (usize, usize), guesses: &[Way], cost: impl Fn(Way) -> u32) -> (Way, u32) {
    // What a motion can say in both formats.
    const FAR: i32 = 240;
    let span = |p: usize, n: usize| ((-(p as i32) * 16 - 16).max(-FAR), ((n - 1 - p) as i32 * 16 + 16).min(FAR));
    let (xs, ys) = (span(x, w), span(y, h));
    let mut best = (Way::default(), u32::MAX);
    let look = |x2: i32, y2: i32, best: &mut (Way, u32)| {
        if x2 < xs.0 || x2 > xs.1 || y2 < ys.0 || y2 > ys.1 {
            return false;
        }
        let w = Way { x: x2 as i16, y: y2 as i16 };
        let c = cost(w);
        let off = if c >= best.1 { u32::MAX } else { b.off(s, x, y, w, best.1 - c).saturating_add(c) };
        let better = off < best.1;
        if better {
            *best = (w, off)
        }
        better
    };
    look(0, 0, &mut best);
    for g in guesses {
        look(g.x as i32, g.y as i32, &mut best);
    }
    // Far steps only when nothing near is alike: most squares stay or follow their neighbours.
    let mut step = if best.1 > 1500 { 64 } else { 4 };
    while step > 0 {
        let at = best.0;
        for (dx, dy) in [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1)] {
            look(at.x as i32 + dx * step, at.y as i32 + dy * step, &mut best);
        }
        if best.0 == at || step > 4 {
            step /= 2
        }
    }
    best
}
