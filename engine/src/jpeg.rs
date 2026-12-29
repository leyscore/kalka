//! JPEG photos decoded directly to a half, a quarter or an eighth of their size.
//! A block of 8 × 8 is given by its frequencies; the average of two, four or eight neighbouring pixels is obtained without
//! going through the pixels. The result is that of a full decoding followed by reductions, with much less work.
//! Anything out of the ordinary (damaged, CMYK, 12 bits, arithmetic coding) returns `None`: the full decoder takes over.

use crate::maths::Maths;
const ZIG: [u8; 64] = [
    0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
/// For each rank in zigzag order, the largest row and the largest column already seen.
const REACH: [(u8, u8); 64] = {
    let (mut o, mut k, mut v, mut u) = ([(0, 0); 64], 0, 0, 0);
    while k < 64 {
        if ZIG[k] / 8 > v {
            v = ZIG[k] / 8
        }
        if ZIG[k] % 8 > u {
            u = ZIG[k] % 8
        }
        o[k] = (v, u);
        k += 1
    }
    o
};
/// Bits read ahead in the tables
const FAST: u32 = 10;
/// And in those that skip several frequencies at once
const LEAP: u32 = 13;

/// Far beyond what is displayed; a damaged file does not overflow the computations
const LOUD: f32 = 8000.0;

struct Huff {
    /// length << 8 | symbol, or 0 if the code is longer
    sym: Vec<u16>,
    /// value << 16 | skipped zeros << 8 | total length, or 0
    ac: Vec<i32>,
    /// Frequencies whose value is not used: end of block << 15 | ranks passed << 8 | total length, or 0
    leap: Vec<u16>,
    /// Last code of each length, and what to add to it to find its symbol
    last: [i32; 17],
    off: [i32; 17],
    vals: Vec<u8>,
}
impl Huff {
    fn leaps(&mut self) {
        if !self.leap.is_empty() {
            return;
        }
        self.leap = (0..1u32 << LEAP)
            .map(|i| {
                let (mut n, mut k, mut end) = (0, 0, 0);
                loop {
                    let s = self.sym[((i << n) & ((1 << LEAP) - 1)) as usize >> (LEAP - FAST)] as u32;
                    let (l, r, t) = (s >> 8, s >> 4 & 15, s & 15);
                    if s == 0 || n + l + t > LEAP {
                        break;
                    }
                    let over = t == 0 && r < 15;
                    let d = if t == 0 && !over { 16 } else { r + 1 };
                    if !over && k + d > 63 {
                        break;
                    }
                    n += l + t;
                    if over {
                        end = 1;
                        break;
                    }
                    k += d
                }
                (end << 15 | k << 8 | n) as u16
            })
            .collect()
    }
    fn new(count: &[u8], vals: &[u8]) -> Option<Huff> {
        let mut h = Huff { sym: vec![0; 1 << FAST], ac: vec![0; 1 << FAST], leap: vec![], last: [-1; 17], off: [0; 17], vals: vals.to_vec() };
        let (mut code, mut k) = (0i32, 0usize);
        for l in 1..=16 {
            let n = count[l - 1] as usize;
            h.off[l] = k as i32 - code;
            for _ in 0..n {
                if code >= 1 << l {
                    return None;
                }
                if l as u32 <= FAST {
                    let z = FAST - l as u32;
                    h.sym[(code as usize) << z..][..1 << z].fill((l as u16) << 8 | *vals.get(k)? as u16)
                }
                code += 1;
                k += 1
            }
            if n > 0 {
                h.last[l] = code - 1
            }
            code <<= 1
        }
        for i in 0..1u32 << FAST {
            let s = h.sym[i as usize];
            let (l, t) = ((s >> 8) as u32, (s & 15) as u32);
            if s != 0 && t > 0 && l + t <= FAST {
                let v = extend((i >> (FAST - l - t)) & ((1 << t) - 1), t);
                h.ac[i as usize] = v << 16 | ((s as i32 >> 4) & 15) << 8 | (l + t) as i32
            }
        }
        Some(h)
    }
}
#[inline(always)]
fn extend(v: u32, t: u32) -> i32 {
    if t == 0 { 0 } else if v < 1 << (t - 1) { v as i32 - (1 << t) + 1 } else { v as i32 }
}

/// Reads a scan bit by bit, without its stuffing bytes.
struct Bits<'a> {
    d: &'a [u8],
    i: usize,
    b: u64,
    n: u32,
    /// Bits made up after the end
    void: u32,
}
impl Bits<'_> {
    /// At least 32 bits ahead.
    #[inline(always)]
    fn fill(&mut self) {
        if self.n < 32 {
            if let Some(w) = self.d.get(self.i..self.i + 8) {
                let w = u64::from_be_bytes(w.try_into().unwrap());
                let x = !w;
                if x.wrapping_sub(0x0101_0101_0101_0101) & !x & 0x8080_8080_8080_8080 == 0 {
                    self.b |= w >> self.n;
                    let k = (63 - self.n) / 8;
                    self.i += k as usize;
                    self.n += k * 8;
                    return;
                }
            }
            self.slow()
        }
    }
    #[cold]
    #[inline(never)]
    fn slow(&mut self) {
        // What goes past the counted bits would be read twice
        self.b &= !(u64::MAX >> self.n);
        while self.n <= 56 {
            let c = match self.d.get(self.i) {
                Some(0xff) if self.d.get(self.i + 1) == Some(&0) => {
                    self.i += 2;
                    0xff
                }
                Some(&c) if c != 0xff => {
                    self.i += 1;
                    c
                }
                _ => {
                    self.void += 8;
                    0
                }
            };
            self.b |= (c as u64) << (56 - self.n);
            self.n += 8
        }
    }
    #[inline(always)]
    fn eat(&mut self, k: u32) {
        self.b <<= k;
        self.n -= k
    }
    #[inline(always)]
    fn get(&mut self, k: u32) -> u32 {
        if k == 0 {
            return 0;
        }
        let v = (self.b >> (64 - k)) as u32;
        self.eat(k);
        v
    }
    fn one(&mut self) -> bool {
        self.fill();
        self.get(1) == 1
    }
    /// Next symbol; at least 16 bits remain ahead afterwards.
    #[inline(always)]
    fn sym(&mut self, h: &Huff) -> Option<u8> {
        self.fill();
        let s = h.sym[(self.b >> (64 - FAST)) as usize];
        if s != 0 {
            self.eat(s as u32 >> 8);
            return Some(s as u8);
        }
        for l in FAST + 1..=16 {
            let c = (self.b >> (64 - l)) as i32;
            if c <= h.last[l as usize] {
                self.eat(l);
                return h.vals.get((c + h.off[l as usize]) as usize).copied();
            }
        }
        None
    }
    fn over(&self) -> bool {
        self.void > self.n
    }
    /// Skips the restart marker.
    fn again(&mut self) -> Option<()> {
        if self.over() {
            return None;
        }
        (self.b, self.n, self.void) = (0, 0, 0);
        self.i = next(self.d, self.i)?;
        (0xd0..=0xd7).contains(&self.d[self.i + 1]).then(|| self.i += 2)
    }
}
/// Next marker from `i` on.
fn next(d: &[u8], mut i: usize) -> Option<usize> {
    loop {
        i += d.get(i..)?.iter().position(|b| *b == 0xff)?;
        if !matches!(d.get(i + 1)?, 0 | 0xff) {
            return Some(i);
        }
        i += 1
    }
}

/// `m[k][x]`: share of frequency `k` in the average of the pixels of group `x`; in sixteenths of a level in one of the two directions.
type Mat = [[f32; 8]; 8];
fn matrix(shift: u32, across: bool) -> Mat {
    let n = 8usize >> shift;
    let each = 1usize << shift;
    std::array::from_fn(|k| {
        std::array::from_fn(|x| {
            if x >= n {
                return 0.0;
            }
            let a = if k == 0 { 0.125f64.sqrt() } else { 0.5 };
            let s: f64 = (0..each).map(|i| ((2 * (x * each + i) + 1) as f64 * k as f64 * std::f64::consts::PI / 16.0).cos_()).sum();
            (a * s / each as f64 * if across { 16.0 } else { 1.0 }) as f32
        })
    })
}

struct Comp {
    id: u8,
    h: usize,
    v: usize,
    tq: usize,
    /// Useful blocks, and blocks kept (whole macroblocks)
    used: (usize, usize),
    size: (usize, usize),
    /// Pixels taken from a block in each direction
    n: (usize, usize),
    m: (Mat, Mat),
    /// Sixteenths of a level
    px: Vec<i16>,
    coef: Vec<i16>,
    pred: i32,
}
impl Comp {
    /// A single pixel per block: only the zero frequency counts.
    fn flat(&self) -> bool {
        self.n == (1, 1)
    }
    /// Places a block whose useful frequencies stop at rank `last`.
    #[inline]
    fn put(&mut self, bx: usize, by: usize, c: &[f32; 64], last: usize) {
        match self.n {
            (2, 2) => self.lay::<2, 2>(bx, by, c, last),
            (4, 4) => self.lay::<4, 4>(bx, by, c, last),
            (8, 8) => self.lay::<8, 8>(bx, by, c, last),
            (1, _) => self.lay::<1, 8>(bx, by, c, last),
            (2, _) => self.lay::<2, 8>(bx, by, c, last),
            (4, _) => self.lay::<4, 8>(bx, by, c, last),
            _ => self.lay::<8, 8>(bx, by, c, last),
        }
    }
    /// `X` and `Y`: at least as many as the pixels taken from the block.
    fn lay<const X: usize, const Y: usize>(&mut self, bx: usize, by: usize, c: &[f32; 64], last: usize) {
        let (nx, ny) = self.n;
        let row = self.size.0 * nx;
        let at = by * ny * row + bx * nx;
        let px = &mut self.px[at..][..(ny - 1) * row + nx];
        if last == 0 || self.n == (1, 1) {
            let v = (c[0] * 2.0 + 2048.0).clamp(-LOUD, LOUD) as i16;
            for y in px.chunks_mut(row) {
                y[..nx].fill(v)
            }
            return;
        }
        let (lv, lu) = REACH[last];
        let c = c.as_chunks::<8>().0;
        let mut t = [[0f32; 8]; Y];
        for (c, m) in c.iter().zip(&self.m.1).take(lv as usize + 1) {
            for y in 0..Y {
                let m = m[y];
                for u in 0..8 {
                    t[y][u] += c[u] * m
                }
            }
        }
        for (t, px) in t.iter().zip(px.chunks_mut(row)) {
            let mut o = [2048.5f32; X];
            for (t, m) in t.iter().zip(&self.m.0).take(lu as usize + 1) {
                for x in 0..X {
                    o[x] += t * m[x]
                }
            }
            let v: [i16; X] = std::array::from_fn(|x| o[x].clamp(-LOUD, LOUD) as i16);
            px[..nx].copy_from_slice(&v[..nx])
        }
    }
    /// The ordinary enlargement of a subsampled colour mixes in a little of its neighbours, even after reduction.
    fn soften(&mut self, across: bool, down: bool) {
        let (w, h) = (self.size.0 * self.n.0, self.size.1 * self.n.1);
        let mix = |a: i16, b: i16, c: i16| ((a as i32 + 6 * b as i32 + c as i32 + 4) >> 3) as i16;
        if across {
            for r in self.px.chunks_exact_mut(w) {
                let mut a = r[0];
                for x in 0..w {
                    let b = r[x];
                    r[x] = mix(a, b, r[(x + 1).min(w - 1)]);
                    a = b
                }
            }
        }
        if down {
            let mut a = self.px[..w].to_vec();
            for y in 0..h {
                let (r, z) = self.px[y * w..].split_at_mut(w);
                if z.is_empty() {
                    r.iter_mut().zip(&a).for_each(|(b, a)| *b = mix(*a, *b, *b))
                } else {
                    for ((b, a), c) in r.iter_mut().zip(&mut a).zip(&z[..w]) {
                        let k = *b;
                        *b = mix(*a, k, *c);
                        *a = k
                    }
                }
            }
        }
    }
}

/// Block of a baseline coding; gives the rank of the last frequency read.
#[inline(always)]
fn block(b: &mut Bits, dc: &Huff, ac: &Huff, pred: &mut i32, q: &[f32; 64], o: &mut [f32; 64]) -> Option<usize> {
    let t = b.sym(dc)? as u32;
    if t > 16 {
        return None;
    }
    *pred = pred.wrapping_add(extend(b.get(t), t));
    o[0] = *pred as f32 * q[0];
    let (mut k, mut last) = (1, 0);
    while k < 64 {
        b.fill();
        let f = ac.ac[(b.b >> (64 - FAST)) as usize];
        let v = if f != 0 {
            k += (f >> 8 & 15) as usize;
            b.eat(f as u32 & 255);
            f >> 16
        } else {
            let s = b.sym(ac)? as u32;
            let (r, t) = (s >> 4, s & 15);
            if t == 0 {
                if r < 15 {
                    break;
                }
                k += 16;
                continue;
            }
            k += r as usize;
            extend(b.get(t), t)
        };
        if k > 63 {
            return None;
        }
        let z = (ZIG[k] & 63) as usize;
        o[z] = v as f32 * q[z];
        last = k;
        k += 1
    }
    Some(last)
}
/// Block of which only the zero frequency is used.
#[inline(always)]
fn mean(b: &mut Bits, dc: &Huff, ac: &Huff, pred: &mut i32) -> Option<()> {
    let t = b.sym(dc)? as u32;
    if t > 16 {
        return None;
    }
    *pred = pred.wrapping_add(extend(b.get(t), t));
    let mut k = 1;
    while k < 64 {
        b.fill();
        let f = ac.leap[(b.b >> (64 - LEAP)) as usize] as u32;
        let to = k + (f >> 8 & 127);
        // Beyond the block, it would already be the next one
        if f != 0 && to + (f >> 15) <= 64 {
            b.eat(f & 255);
            if f >> 15 == 1 {
                return Some(());
            }
            k = to;
            continue;
        }
        let s = b.sym(ac)? as u32;
        let (r, t) = (s >> 4, s & 15);
        if t == 0 {
            if r < 15 {
                return Some(());
            }
            k += 16;
            continue;
        }
        b.eat(t);
        k += r + 1
    }
    (k == 64).then_some(())
}
/// Block of a progressive scan: frequencies `s..=e`, bits from `lo` on; `hi`: bits already known.
#[allow(clippy::too_many_arguments)]
fn refine(b: &mut Bits, dc: Option<&Huff>, ac: Option<&Huff>, pred: &mut i32, eob: &mut u32, (s, e, hi, lo): (usize, usize, u32, u32), c: &mut [i16]) -> Option<()> {
    if s == 0 {
        if hi > 0 {
            if b.one() {
                c[0] |= 1 << lo
            }
            return Some(());
        }
        let t = b.sym(dc?)? as u32;
        if t > 16 {
            return None;
        }
        *pred = pred.wrapping_add(extend(b.get(t), t));
        c[0] = (*pred << lo) as i16;
        return Some(());
    }
    let ac = ac?;
    if hi == 0 {
        if *eob > 0 {
            *eob -= 1;
            return Some(());
        }
        let mut k = s;
        while k <= e {
            let y = b.sym(ac)? as u32;
            let (r, t) = (y >> 4, y & 15);
            if t == 0 {
                if r < 15 {
                    *eob = (1 << r) - 1 + b.get(r);
                    break;
                }
                k += 16;
                continue;
            }
            k += r as usize;
            if k > 63 {
                return None;
            }
            c[ZIG[k] as usize] = (extend(b.get(t), t) << lo) as i16;
            k += 1
        }
        return Some(());
    }
    let (p, m) = (1i16 << lo, -1i16 << lo);
    let fix = |b: &mut Bits, x: &mut i16| {
        if b.one() && *x & p == 0 {
            *x += if *x >= 0 { p } else { m }
        }
    };
    let mut k = s;
    if *eob == 0 {
        while k <= e {
            let y = b.sym(ac)? as u32;
            let (mut r, t) = (y >> 4, y & 15);
            let mut v = 0;
            if t == 0 {
                if r < 15 {
                    *eob = (1 << r) + b.get(r);
                    break;
                }
            } else {
                v = if b.get(1) == 1 { p } else { m }
            }
            while k <= e {
                let x = &mut c[ZIG[k] as usize];
                if *x != 0 {
                    fix(b, x)
                } else if r == 0 {
                    *x = v;
                    k += 1;
                    break;
                } else {
                    r -= 1
                }
                k += 1
            }
        }
    }
    if *eob > 0 {
        for z in &ZIG[k..=e.max(k).min(63)][..(e + 1).saturating_sub(k)] {
            if c[*z as usize] != 0 {
                fix(b, &mut c[*z as usize])
            }
        }
        *eob -= 1
    }
    Some(())
}

/// Width, height, RGBA pixels and colour profile, each side divided by 2^`s` (1 to 3), which must come out even.
pub fn small(d: &[u8], s: u32) -> Option<(u32, u32, Vec<u8>, Option<Vec<u8>>)> {
    if !d.starts_with(&[0xff, 0xd8]) || !(1..=3).contains(&s) {
        return None;
    }
    let mut quant = [[0f32; 64]; 4];
    let mut huff: [[Option<Huff>; 4]; 2] = Default::default();
    let mut comps: Vec<Comp> = vec![];
    let (mut w, mut h, mut mcu, mut prog, mut every) = (0usize, 0usize, (0usize, 0usize), false, 0usize);
    let mut top = (1usize, 1usize);
    let mut icc: Vec<(u8, &[u8])> = vec![];
    let mut seen = false;
    let mut i = 2;
    loop {
        // Without an end marker, what was read is enough if everything is there
        let Some(at) = next(d, i) else {
            if seen { break } else { return None }
        };
        let k = d[at + 1];
        i = at + 2;
        if k == 0xd9 {
            break;
        }
        if matches!(k, 0x01 | 0xd0..=0xd8) {
            continue;
        }
        let n = u16::from_be_bytes([*d.get(i)?, *d.get(i + 1)?]) as usize;
        let mut p = d.get(i + 2..i + n)?;
        i += n;
        match k {
            0xdb => {
                while let Some((&pq, r)) = p.split_first() {
                    let z = if pq >> 4 == 0 { 64 } else { 128 };
                    let (v, r) = r.split_at_checked(z)?;
                    let t = quant.get_mut(pq as usize & 15)?;
                    for (j, u) in ZIG.iter().enumerate() {
                        t[*u as usize] = if z == 64 { v[j] as f32 } else { u16::from_be_bytes([v[2 * j], v[2 * j + 1]]) as f32 }
                    }
                    p = r
                }
            }
            0xc4 => {
                while let Some((&tc, r)) = p.split_first() {
                    let (count, r) = r.split_at_checked(16)?;
                    let (v, r) = r.split_at_checked(count.iter().map(|c| *c as usize).sum())?;
                    *huff.get_mut(tc as usize >> 4)?.get_mut(tc as usize & 15)? = Some(Huff::new(count, v)?);
                    p = r
                }
            }
            0xdd => every = u16::from_be_bytes([*p.first()?, *p.get(1)?]) as usize,
            0xe2 => {
                if let Some(r) = p.strip_prefix(b"ICC_PROFILE\0") {
                    icc.push((*r.first()?, r.get(2..)?))
                }
            }
            // Adobe: red, green, blue without a transform
            0xee if p.starts_with(b"Adobe") && p.get(11) == Some(&0) => return None,
            0xc0..=0xc2 => {
                if !comps.is_empty() || p.len() < 6 || p[0] != 8 {
                    return None;
                }
                prog = k == 0xc2;
                (h, w) = (u16::from_be_bytes([p[1], p[2]]) as usize, u16::from_be_bytes([p[3], p[4]]) as usize);
                if w == 0 || h == 0 || w % (1 << s) != 0 || h % (1 << s) != 0 || !matches!(p[5], 1 | 3) {
                    return None;
                }
                let c: Vec<&[u8]> = p[6..].chunks_exact(3).collect();
                if c.len() != p[5] as usize || c.len() == 3 && c.iter().zip(b"RGB").all(|(c, k)| c[0] == *k) {
                    return None;
                }
                let hv = |c: &&[u8]| if c.len() == 3 && p[5] == 1 { (1, 1) } else { (c[1] as usize >> 4, c[1] as usize & 15) };
                top = (c.iter().map(|c| hv(c).0).max()?, c.iter().map(|c| hv(c).1).max()?);
                mcu = (w.div_ceil(8 * top.0), h.div_ceil(8 * top.1));
                // A size the file cannot fill
                if mcu.0 * mcu.1 > d.len() * 8 {
                    return None;
                }
                for c in &c {
                    let (x, y) = hv(c);
                    // Reductions that remain, once subsampling is counted
                    let left = |x: usize, t: usize| if x > 0 && t % x == 0 && (t / x).is_power_of_two() { s.checked_sub((t / x).ilog2()) } else { None };
                    let (a, b) = (left(x, top.0)?, left(y, top.1)?);
                    let size = (mcu.0 * x, mcu.1 * y);
                    let n = (8 >> a, 8 >> b);
                    comps.push(Comp {
                        id: c[0],
                        h: x,
                        v: y,
                        tq: c[2] as usize & 3,
                        used: ((w * x).div_ceil(8 * top.0), (h * y).div_ceil(8 * top.1)),
                        size,
                        n,
                        m: (matrix(a, true), matrix(b, false)),
                        px: vec![2048; size.0 * n.0 * size.1 * n.1],
                        coef: if prog { vec![0; size.0 * size.1 * 64] } else { vec![] },
                        pred: 0,
                    })
                }
            }
            0xc3 | 0xc5..=0xcf => return None,
            0xda => {
                let n = *p.first()? as usize;
                let list: Vec<(usize, usize, usize)> = (0..n).map(|j| Some((comps.iter().position(|c| Some(&c.id) == p.get(1 + 2 * j))?, *p.get(2 + 2 * j)? as usize >> 4 & 3, *p.get(2 + 2 * j)? as usize & 3))).collect::<Option<_>>()?;
                let z = p.get(1 + 2 * n..4 + 2 * n)?;
                let band = if prog { (z[0] as usize, z[1] as usize, z[2] as u32 >> 4, z[2] as u32 & 15) } else { (0, 63, 0, 0) };
                if list.is_empty() || band.1 > 63 || band.0 > band.1 || band.3 > 13 || prog && band.0 > 0 && n > 1 {
                    return None;
                }
                seen = true;
                // These frequencies will not be seen
                if prog && band.0 > 0 && comps[list[0].0].flat() {
                    continue;
                }
                for &(c, _, ta) in list.iter().filter(|_| !prog) {
                    if comps[c].flat() {
                        huff[1][ta].as_mut()?.leaps()
                    }
                }
                let mut b = Bits { d, i, b: 0, n: 0, void: 0 };
                let mut eob = 0;
                let single = n == 1;
                let (nx, ny) = if single { comps[list[0].0].used } else { mcu };
                comps.iter_mut().for_each(|c| c.pred = 0);
                let mut left = every;
                for my in 0..ny {
                    for mx in 0..nx {
                        if every > 0 {
                            if left == 0 {
                                b.again()?;
                                eob = 0;
                                comps.iter_mut().for_each(|c| c.pred = 0);
                                left = every
                            }
                            left -= 1
                        }
                        for &(c, td, ta) in &list {
                            let q = &quant[comps[c].tq];
                            let c = &mut comps[c];
                            let (ch, cv) = if single { (1, 1) } else { (c.h, c.v) };
                            let (dc, ac) = (huff[0][td].as_ref(), huff[1][ta].as_ref());
                            for y in 0..cv {
                                for x in 0..ch {
                                    let (bx, by) = (mx * ch + x, my * cv + y);
                                    if prog {
                                        let j = (by * c.size.0 + bx) * 64;
                                        refine(&mut b, dc, ac, &mut c.pred, &mut eob, band, &mut c.coef[j..j + 64])?
                                    } else if c.flat() {
                                        mean(&mut b, dc?, ac?, &mut c.pred)?;
                                        c.px[by * c.size.0 + bx] = (c.pred as f32 * q[0] * 2.0 + 2048.0).clamp(-LOUD, LOUD) as i16
                                    } else {
                                        let mut o = [0f32; 64];
                                        let last = block(&mut b, dc?, ac?, &mut c.pred, q, &mut o)?;
                                        c.put(bx, by, &o, last)
                                    }
                                }
                            }
                        }
                    }
                    if b.over() {
                        return None;
                    }
                }
                i = b.i
            }
            _ => {}
        }
    }
    if comps.is_empty() || !seen {
        return None;
    }
    if prog {
        for c in &mut comps {
            let q = quant[c.tq];
            let coef = std::mem::take(&mut c.coef);
            for (j, k) in coef.as_chunks::<64>().0.iter().enumerate() {
                let o: [f32; 64] = std::array::from_fn(|i| k[i] as f32 * q[i]);
                let last = if c.flat() { 0 } else { (0..64).rev().find(|z| k[ZIG[*z] as usize] != 0).unwrap_or(0) };
                c.put(j % c.size.0, j / c.size.0, &o, last)
            }
        }
    }
    for c in &mut comps {
        let (x, y) = (top.0 / c.h == 1 << s, top.1 / c.v == 1 << s);
        c.soften(x, y)
    }
    let (ow, oh) = (w >> s, h >> s);
    let mut px = vec![255u8; ow * oh * 4];
    // Each reduction rounds down: the average difference is made up here
    let half = (1i32 << 19) - (3i32 << 17) * s as i32;
    let rows = |c: &Comp, y: usize| -> std::ops::Range<usize> { let w = c.size.0 * c.n.0; y * w..y * w + ow };
    for (y, o) in px.chunks_exact_mut(ow * 4).enumerate() {
        let o = o.as_chunks_mut::<4>().0;
        let l = &comps[0].px[rows(&comps[0], y)];
        let byte = |v: i32| (v >> 20).clamp(0, 255) as u8;
        if comps.len() == 1 {
            o.iter_mut().zip(l).for_each(|(o, l)| o[..3].fill(byte((*l as i32) * 65536 + half)));
            continue;
        }
        let (cb, cr) = (&comps[1].px[rows(&comps[1], y)], &comps[2].px[rows(&comps[2], y)]);
        for (((o, l), b), r) in o.iter_mut().zip(l).zip(cb).zip(cr) {
            let (l, b, r) = (*l as i32 * 65536 + half, *b as i32 - 2048, *r as i32 - 2048);
            *o = [byte(l + 91881 * r), byte(l - 22554 * b - 46802 * r), byte(l + 116130 * b), 255]
        }
    }
    icc.sort_by_key(|x| x.0);
    let icc = (!icc.is_empty()).then(|| icc.iter().flat_map(|x| x.1.iter().copied()).collect());
    Some((ow as u32, oh as u32, px, icc))
}
