//! MathML formulas: rows, fractions, roots, exponents, stretching operators.
//! Rules: MathML Core and the OpenType MATH table, in Chromium's order of computation.
use crate::boxes::*;
use crate::css::{tokenize, trim, T};
use crate::dom::Elem;
use crate::fonts::{Face, Glyph, SFont, Seg};
use crate::geom::Rect;
use crate::layout::*;
use crate::style::*;
use skrifa::raw::types::Tag;
use skrifa::raw::TableProvider;
use std::rc::Rc;

/// Elements that contain text.
pub const TOKENS: [&str; 5] = ["mi", "mn", "mo", "ms", "mtext"];
/// Elements that only group their children.
const GROUPS: [&str; 9] = ["math", "mrow", "mstyle", "mphantom", "merror", "maction", "semantics", "mprescripts", "none"];
const SCRIPTS: [&str; 7] = ["msub", "msup", "msubsup", "munder", "mover", "munderover", "mmultiscripts"];

/// MATH table of a font.
#[derive(Clone, Copy)]
pub struct Tab(&'static [u8]);
/// Piece of an assembled sign: glyph, possible overlaps at the start and end, length, repeatable.
struct Part {
    g: u32,
    start: f32,
    end: f32,
    adv: f32,
    ext: bool,
}
impl Tab {
    pub fn of(f: &Face) -> Option<Tab> {
        let d = f.fref.data_for_tag(Tag::new(b"MATH"))?.as_bytes();
        // The bytes live as long as the font, which keeps them
        (d.len() >= 10).then_some(Tab(d))
    }
    fn u(&self, at: usize) -> usize {
        self.0.get(at..at + 2).map_or(0, |b| u16::from_be_bytes([b[0], b[1]]) as usize)
    }
    fn i(&self, at: usize) -> f32 {
        self.u(at) as u16 as i16 as f32
    }
    /// Subtable at the address written at `at`, counted from `from`.
    fn sub(&self, from: usize, at: usize) -> Option<usize> {
        match self.u(at) {
            0 => None,
            o => Some(from + o),
        }
    }
    /// Constant `k`, in the order of the table; the minimum heights are read by `head`.
    fn k(&self, k: usize) -> Option<f32> {
        let c = self.sub(0, 4)?;
        Some(self.i(c + 8 + 4 * k))
    }
    fn head(&self, at: usize) -> Option<f32> {
        Some(self.i(self.sub(0, 4)? + at))
    }
    fn covered(&self, c: usize, g: u32) -> Option<usize> {
        let g = g as usize;
        let n = self.u(c + 2);
        if self.u(c) == 1 {
            return (0..n).find(|i| self.u(c + 4 + 2 * i) == g);
        }
        (0..n).map(|i| c + 4 + 6 * i).find(|r| self.u(*r) <= g && g <= self.u(r + 2)).map(|r| self.u(r + 4) + g - self.u(r))
    }
    fn italic(&self, g: u32) -> f32 {
        let f = || {
            let i = self.sub(0, 6)?;
            let t = self.sub(i, i)?;
            let k = self.covered(self.sub(t, t)?, g).filter(|k| *k < self.u(t + 2))?;
            Some(self.i(t + 4 + 4 * k))
        };
        f().unwrap_or(0.0)
    }
    fn built(&self, g: u32, tall: bool) -> Option<usize> {
        let v = self.sub(0, 8)?;
        let k = self.covered(self.sub(v, v + if tall { 2 } else { 4 })?, g)?;
        let n = self.u(v + 6);
        self.sub(v, v + 10 + 2 * if tall { k } else { n + k })
    }
    /// The glyph, then its larger and larger versions.
    fn sizes(&self, g: u32, tall: bool) -> Vec<u32> {
        let mut o = vec![g];
        if let Some(c) = self.built(g, tall) {
            o.extend((0..self.u(c + 2)).map(|i| self.u(c + 4 + 4 * i) as u32))
        }
        o
    }
    /// Pieces to assemble and italic correction.
    fn parts(&self, g: u32, tall: bool, k: f32) -> (Vec<Part>, f32) {
        let Some(a) = self.built(g, tall).and_then(|c| self.sub(c, c)) else { return (vec![], 0.0) };
        let p = |i: usize| {
            let r = a + 6 + 10 * i;
            Part { g: self.u(r) as u32, start: self.u(r + 2) as f32 * k, end: self.u(r + 4) as f32 * k, adv: self.u(r + 6) as f32 * k, ext: self.u(r + 8) & 1 != 0 }
        };
        ((0..self.u(a + 4)).map(p).collect(), self.i(a) * k)
    }
}
/// Size ratio between one script level and another, in the parent's font.
pub fn script(f: &SFont, from: i32, to: i32) -> f32 {
    if from == to {
        return 1.0;
    }
    let (a, b) = (from.min(to), from.max(to));
    let mut n = b - a;
    let mut k = 1f32;
    if let Some(t) = Tab::of(&f.face) {
        let or = |v: Option<f32>, d: f32| v.map(|v| v / 100.0).filter(|v| *v != 0.0).unwrap_or(d);
        let (s, ss) = (or(t.head(0), 0.71), or(t.head(2), 0.71 * 0.71));
        if a <= 0 && b >= 2 {
            k = ss;
            n -= 2
        } else if a == 1 {
            k = ss / s;
            n -= 1
        } else if b == 1 {
            k = s;
            n -= 1
        }
    }
    k *= 0.71f32.powi(n);
    if to < from { 1.0 / k } else { k }
}

/// Stretched sign: placed glyphs, advance, heights above and below the baseline, italic correction.
#[derive(Default)]
struct Sign {
    gl: Vec<Glyph>,
    adv: f32,
    asc: f32,
    desc: f32,
    ital: f32,
}
/// Properties of an operator, or of an element built around a single operator.
#[derive(Clone, Copy)]
struct Mo {
    stretchy: bool,
    symmetric: bool,
    large: bool,
    movable: bool,
    tall: bool,
    ls: f32,
    rs: f32,
}
struct Put {
    f: Rc<Frag>,
    /// Margins: start, end of line, above, below
    m: [f32; 4],
    w: f32,
    h: f32,
    /// Baseline in its box
    base: f32,
}
impl Put {
    fn asc(&self) -> f32 {
        self.m[2] + self.base
    }
    fn desc(&self) -> f32 {
        self.h - self.base + self.m[3]
    }
    fn outer(&self) -> f32 {
        self.w + self.m[0] + self.m[1]
    }
}
fn half(x: f32) -> f32 {
    q(x / 2.0)
}
/// Frame of a glyph at this size, to the whole pixel: left, top, right, bottom.
fn frame(f: &SFont, g: u32) -> [f32; 4] {
    let mut r = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    let mut put = |x: f32, y: f32| r = [r[0].min(x), r[1].min(y), r[2].max(x), r[3].max(y)];
    let mut at = (0f32, 0f32);
    // A curve does not always go as far as its control points: we take its true extremes
    let bend = |p: [f32; 4]| -> Vec<f32> {
        let v = |t: f32| {
            let u = 1.0 - t;
            u * u * u * p[0] + 3.0 * u * u * t * p[1] + 3.0 * u * t * t * p[2] + t * t * t * p[3]
        };
        let (a, b, c) = (-p[0] + 3.0 * p[1] - 3.0 * p[2] + p[3], 2.0 * (p[0] - 2.0 * p[1] + p[2]), p[1] - p[0]);
        let ts = if a.abs() < 1e-9 { vec![-c / b] } else {
            let d = (b * b - 4.0 * a * c).max(-1.0).sqrt();
            vec![(-b + d) / (2.0 * a), (-b - d) / (2.0 * a)]
        };
        ts.into_iter().filter(|t| *t > 0.0 && *t < 1.0).map(v).chain([p[3]]).collect()
    };
    // Beyond 256 px, Skia measures the glyph at 64 px then enlarges
    let k = if f.size > 256.0 { f.size / 64.0 } else { 1.0 };
    for s in f.face.drawn(g, f.size / k) {
        let c = match s {
            Seg::M(x, y) | Seg::L(x, y) => {
                put(x, y);
                at = (x, y);
                continue;
            }
            Seg::Q(a, b, x, y) => [at.0 + (a - at.0) * 2.0 / 3.0, at.1 + (b - at.1) * 2.0 / 3.0, x + (a - x) * 2.0 / 3.0, y + (b - y) * 2.0 / 3.0, x, y],
            Seg::C(a, b, c, d, x, y) => [a, b, c, d, x, y],
            Seg::K(..) | Seg::Z => continue,
        };
        bend([at.0, c[0], c[2], c[4]]).into_iter().for_each(|x| put(x, c[5]));
        bend([at.1, c[1], c[3], c[5]]).into_iter().for_each(|y| put(c[4], y));
        at = (c[4], c[5])
    }
    if r[0] > r[2] { [0.0; 4] } else { [r[0].floor() * k, r[1].floor() * k, r[2].ceil() * k, r[3].ceil() * k] }
}
/// The sign `g` enlarged up to `goal`, in height or width.
fn grow(f: &Rc<SFont>, g: u32, tall: bool, goal: f32) -> Sign {
    let put = |g: u32, xo: f32, yo: f32| Glyph { id: g, font: f.clone(), adv: 0.0, xo, yo, cl: 0, unsafe_: false, up: false };
    let t = Tab::of(&f.face);
    let k = f.size / f.face.upem;
    let mut s = Sign::default();
    for g in t.map_or(vec![g], |t| t.sizes(g, tall)) {
        let r = frame(f, g);
        s = Sign { gl: vec![put(g, 0.0, 0.0)], adv: f.face.adv(g) * f.size, asc: -r[1], desc: r[3], ital: t.map_or(0.0, |t| t.italic(g) * k) };
        if (if tall { r[3] - r[1] } else { r[2] - r[0] }) >= goal {
            return s;
        }
    }
    let Some(t) = t else { return s };
    let (parts, ital) = t.parts(g, tall, k);
    if parts.is_empty() {
        return s;
    }
    let lo = t.sub(0, 8).map_or(0.0, |v| t.u(v) as f32 * k);
    let mut hi = f32::MAX;
    // Length and number of the fixed pieces, then of the repeatable pieces
    let (mut fix, mut rep) = ((0f32, 0f32), (0f32, 0f32));
    for (i, p) in parts.iter().enumerate() {
        let c = if p.ext { &mut rep } else { &mut fix };
        c.0 += p.adv;
        c.1 += 1.0;
        if p.ext || i > 0 {
            hi = hi.min(p.start)
        }
        if p.ext || i + 1 < parts.len() {
            hi = hi.min(p.end)
        }
    }
    let net = rep.0 - lo * rep.1;
    if rep.1 == 0.0 || hi < lo || net <= 0.0 {
        return s;
    }
    let r = ((goal - fix.0 + lo * (fix.1 - 1.0)) / net).ceil().clamp(0.0, ((65535.0 - fix.1) / rep.1).floor());
    let n = fix.1 + r * rep.1;
    let over = if n > 1.0 { lo.max(hi.min((fix.0 + r * rep.0 - goal) / (n - 1.0))) } else { hi };
    let len = fix.0 + r * rep.0 - over * (n - 1.0);
    let mut run: Vec<&Part> = parts.iter().flat_map(|p| std::iter::repeat_n(p, if p.ext { r as usize } else { 1 })).collect();
    if tall {
        // The first piece is at the bottom
        run.reverse()
    }
    let mut at = 0f32;
    let mut ink = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    let mut gl = Vec::with_capacity(run.len());
    let mut last: Option<(u32, [f32; 4])> = None;
    for p in run {
        let r = last.filter(|l| l.0 == p.g).map_or_else(|| frame(f, p.g), |l| l.1);
        last = Some((p.g, r));
        let (x, y) = if tall { (0.0, at - len - r[1]) } else { (at, 0.0) };
        gl.push(put(p.g, x, y));
        ink = [ink[0].min(x + r[0]), ink[1].min(y + r[1]), ink[2].max(x + r[2]), ink[3].max(y + r[3])];
        at += p.adv - over
    }
    let (asc, desc) = if tall { (ink[3] - ink[1], 0.0) } else { (-ink[1], ink[3]) };
    Sign { gl, adv: ink[2] - ink[0], asc, desc, ital }
}

#[rustfmt::skip]
const DICT: [(u16, u16); 236] = [
    (0x8025, 0), (0x802A, 0), (0x402B, 0), (0x402D, 0), (0x802E, 0), (0x402F, 0), (0x803F, 1), (0xC05C, 0), (0x805E, 0), (0xC05F, 0),
    (0x40B1, 0), (0x80B7, 0), (0x80D7, 0), (0x40F7, 0), (0x4322, 0), (0x8323, 0), (0x832E, 0), (0x8422, 0), (0x8443, 0), (0x4444, 0),
    (0xC461, 3), (0x0590, 5), (0x059A, 15), (0x05AA, 4), (0x05B0, 5), (0x05B9, 0), (0x05BC, 15), (0x05CC, 9), (0x05DA, 15), (0x05EA, 6),
    (0x05F3, 12), (0xC606, 0), (0x4612, 4), (0x8617, 2), (0x4627, 3), (0x4636, 0), (0x4638, 0), (0x8640, 0), (0x468C, 2), (0x4693, 3),
    (0x8697, 0), (0x4698, 0), (0x8699, 2), (0x469D, 2), (0x86A0, 1), (0x86BA, 0), (0x46BB, 2), (0x86C4, 3), (0x86C9, 3), (0x46CE, 1),
    (0x46D2, 1), (0x8705, 1), (0x0B94, 0), (0x4B95, 2), (0x0B99, 0), (0x0B9B, 6), (0x0BA5, 1), (0x0BA8, 7), (0x0BB1, 0), (0x0BB3, 0),
    (0x0BB5, 0), (0x0BB8, 0), (0x0BBA, 4), (0x8BCB, 0), (0x8BCD, 0), (0x0BF0, 1), (0x0BF4, 11), (0x0D00, 15), (0x0D10, 15), (0x0D20, 0),
    (0x0D34, 3), (0x0D42, 15), (0x0D52, 15), (0x0D62, 15), (0x0D72, 3), (0x0D7C, 3), (0x4DB8, 0), (0x4DBC, 0), (0x4DC4, 1), (0x8DC6, 2),
    (0x8DD4, 3), (0x8DE2, 0), (0x4DF5, 6), (0x8E1D, 1), (0x4E1F, 15), (0x8E2F, 8), (0x4E38, 2), (0x8E3B, 2), (0x4E3E, 0), (0x8E3F, 0),
    (0x4E40, 15), (0x8E50, 0), (0x4E51, 15), (0x4E61, 2), (0x8E64, 1), (0x4EDB, 0), (0x8EDC, 1), (0x4EF6, 0), (0x4EFB, 0), (0x4EFD, 0),
    (0x8EFE, 0), (0x0F04, 3), (0x0F0C, 5), (0x0F30, 14), (0x0F40, 12), (0x0F60, 5), (0x0F6A, 3), (0x0F70, 3), (0x0F7A, 3), (0x0F80, 7),
    (0x0F95, 0), (0x0FA0, 15), (0x0FB8, 0), (0x1021, 0), (0x5028, 0), (0x102B, 0), (0x102D, 0), (0x505B, 0), (0x507B, 1), (0x10AC, 0),
    (0x10B1, 0), (0x1331, 0), (0x5416, 0), (0x1418, 0), (0x141C, 0), (0x1600, 1), (0x1603, 1), (0x1607, 0), (0xD60F, 2), (0x1612, 1),
    (0x161F, 3), (0x962B, 8), (0x1634, 1), (0x163C, 0), (0x16BE, 1), (0xD6C0, 3), (0x5708, 0), (0x570A, 0), (0x1710, 0), (0x1719, 0),
    (0x5729, 0), (0x5B72, 0), (0x1B95, 1), (0x1BC0, 0), (0x5BE6, 0), (0x5BE8, 0), (0x5BEA, 0), (0x5BEC, 0), (0x5BEE, 0), (0x5D80, 0),
    (0x5D83, 0), (0x5D85, 0), (0x5D87, 0), (0x5D89, 0), (0x5D8B, 0), (0x5D8D, 0), (0x5D8F, 0), (0x5D91, 0), (0x5D93, 0), (0x5D95, 0),
    (0x5D97, 0), (0x5D99, 0), (0x1D9B, 15), (0x1DAB, 4), (0x5DD8, 0), (0x5DDA, 0), (0x5DFC, 0), (0xDE00, 10), (0x9E0B, 15), (0x9E1B, 1),
    (0xDE1D, 1), (0x1EEC, 1), (0xDEFC, 0), (0xDEFF, 0), (0x2021, 1), (0x2025, 2), (0x6029, 0), (0x605D, 0), (0xA05E, 1), (0x2060, 0),
    (0x607C, 1), (0xA07E, 0), (0x20A8, 0), (0xA0AF, 0), (0x20B0, 0), (0x20B2, 2), (0x20B8, 1), (0xA2C6, 1), (0xA2C9, 0), (0x22CA, 1),
    (0xA2CD, 0), (0x22D8, 2), (0xA2DC, 0), (0x22DD, 0), (0xA2F7, 0), (0xA302, 0), (0x2311, 0), (0x2320, 0), (0x2325, 0), (0x2327, 0),
    (0x2331, 0), (0x6416, 0), (0x2419, 2), (0x241D, 2), (0x2432, 5), (0xA43E, 0), (0x2457, 0), (0x24DB, 1), (0x6709, 0), (0x670B, 0),
    (0xA722, 1), (0x672A, 0), (0xA7B4, 1), (0x27CD, 0), (0xA7DC, 5), (0x6B73, 0), (0x6BE7, 0), (0x6BE9, 0), (0x6BEB, 0), (0x6BED, 0),
    (0x6BEF, 0), (0x6D80, 0), (0x6D84, 0), (0x6D86, 0), (0x6D88, 0), (0x6D8A, 0), (0x6D8C, 0), (0x6D8E, 0), (0x6D90, 0), (0x6D92, 0),
    (0x6D94, 0), (0x6D96, 0), (0x6D98, 1), (0x6DD9, 0), (0x6DDB, 0), (0x6DFD, 0),
];
/// Operators that stretch in width.
#[rustfmt::skip]
const WIDE: [u32; 108] = [
    0x003D, 0x005E, 0x005F, 0x007E, 0x00AF, 0x02C6, 0x02C7, 0x02C9, 0x02CD, 0x02DC, 0x02F7, 0x0302, 0x0332, 0x203E, 0x20D0, 0x20D1,
    0x20D6, 0x20D7, 0x20E1, 0x2190, 0x2192, 0x2194, 0x2198, 0x2199, 0x219C, 0x219D, 0x219E, 0x21A0, 0x21A2, 0x21A3, 0x21A4, 0x21A6,
    0x21A9, 0x21AA, 0x21AB, 0x21AC, 0x21AD, 0x21B4, 0x21B9, 0x21BC, 0x21BD, 0x21C0, 0x21C1, 0x21C4, 0x21C6, 0x21C7, 0x21C9, 0x21CB,
    0x21CC, 0x21D0, 0x21D2, 0x21D4, 0x21DA, 0x21DB, 0x21DC, 0x21DD, 0x21E0, 0x21E2, 0x21E4, 0x21E5, 0x21E6, 0x21E8, 0x21F0, 0x21F6,
    0x21FD, 0x21FE, 0x21FF, 0x23B4, 0x23B5, 0x23DC, 0x23DD, 0x23DE, 0x23DF, 0x23E0, 0x23E1, 0x2500, 0x27F5, 0x27F6, 0x27F7, 0x27F8,
    0x27F9, 0x27FA, 0x27FB, 0x27FC, 0x27FD, 0x27FE, 0x27FF, 0x290C, 0x290D, 0x290E, 0x290F, 0x2910, 0x294E, 0x2950, 0x2952, 0x2953,
    0x2956, 0x2957, 0x295A, 0x295B, 0x295E, 0x295F, 0x2B45, 0x2B46, 0xFE35, 0xFE36, 0xFE37, 0xFE38,
];
/// Operators written with two ordinary characters.
const PAIRS: [&str; 18] = ["!!", "!=", "&&", "**", "*=", "++", "+=", "--", "-=", "->", "//", "/=", ":=", "<=", "<>", "==", ">=", "||"];
/// Default settings of an operator: spaces before and after in 1/18 em, then
/// 1 stretchy, 2 symmetric, 4 large, 8 movable limits.
type Usual = (u8, u8, u8);
/// `form`: 0 infix, 1 prefix, 2 postfix.
fn usual(tx: &str, form: u16) -> Option<Usual> {
    let c: Vec<u32> = tx.chars().map(|c| c as u32).collect();
    let key = match c[..] {
        [0x1eef0 | 0x1eef1] => return (form == 2).then_some((0, 0, 1)),
        [a] if a < 0x320 || a > 0x3ff => a,
        [a, 0x338 | 0x20d2] => a,
        [_, _] => 0x320 + PAIRS.iter().position(|p| *p == tx)? as u32,
        _ => return None,
    };
    match (form, key) {
        (0, 0x7c | 0x223c) => return Some((5, 5, 0)),
        (1, 0x2145 | 0x2146 | 0x2202 | 0x221a..=0x221c) => return Some((3, 0, 0)),
        (0, 0x2c | 0x3a | 0x3b) => return Some((0, 3, 0)),
        _ => {}
    }
    let key = match key {
        0x2000..=0x2bff => key - 0x1c00,
        0..=0x3ff => key,
        _ => return None,
    } as u16 | form << 12;
    let i = DICT.partition_point(|d| d.0 & 0x3fff <= key).checked_sub(1)?;
    if key > (DICT[i].0 & 0x3fff) + DICT[i].1 {
        return None;
    }
    Some(match DICT[i].0 >> 12 {
        0 => (5, 5, 1),
        4 => (4, 4, 0),
        8 => (3, 3, 0),
        5 | 6 => (0, 0, 3),
        9 => (3, 3, 6),
        10 => (0, 0, 1),
        13 => (3, 3, 14),
        _ => (0, 0, 0),
    })
}
fn flag(e: &Elem, k: &str) -> Option<bool> {
    let v = e.attr(k)?;
    if v.eq_ignore_ascii_case("true") { Some(true) } else if v.eq_ignore_ascii_case("false") { Some(false) } else { None }
}
fn flow(b: &Bx) -> impl Iterator<Item = &B> {
    b.kids.iter().filter(|k| !k.oof())
}

impl L<'_> {
    fn el(&self, b: &Bx) -> Option<&Elem> {
        self.c.dom.elem(b.node?).filter(|e| e.ns == crate::dom::Ns::MathMl)
    }
    fn tag(&self, b: &Bx) -> &str {
        self.el(b).map_or("", |e| e.name.as_str())
    }
    fn mathy(&self, b: &Bx) -> bool {
        matches!(b.st.display, Disp::Math | Disp::BlockMath)
    }
    /// Constant of the MATH table, in pixels.
    fn mk(&self, f: &SFont, k: usize) -> Option<f32> {
        Tab::of(&f.face)?.k(k).map(|v| self.scaled(f, v))
    }
    fn scaled(&self, f: &SFont, v: f32) -> f32 {
        ((v as f64 * f.size as f64 / f.face.upem as f64 * 65536.0).round() / 65536.0) as f32
    }
    fn mk_or(&self, f: &SFont, k: usize, d: f32) -> f32 {
        q(self.mk(f, k).unwrap_or(d))
    }
    pub fn math_axis(&self, st: &Style) -> f32 {
        let f = self.f.primary(st);
        self.mk_or(&f, 1, f.xh() / 2.0)
    }
    /// Length written in an attribute. `pct`: base of percentages, if they are allowed.
    fn attr_len(&self, b: &Bx, k: &str, pct: Option<f32>, neg: bool) -> Option<f32> {
        let v = self.el(b)?.attr(k)?;
        let t = tokenize(v);
        let t = match trim(&t) {
            [t @ (T::Dim(v, ..) | T::Num(v, _) | T::Pct(v))] if (neg || *v >= 0.0) && (pct.is_some() || !matches!(t, T::Pct(_))) => t,
            _ => return None,
        };
        let m = |s: &Style| self.f.metrics(s);
        let cx = crate::props::Cx { parent: &b.st, init: &b.st, root_fs: self.c.root_fs, root_lh: self.c.root_lh, vw: self.vw, vh: self.vh, cq: (self.vw, self.vh), quirks: false, metrics: &m, svg: false, night: false, script: 1.0 };
        cx.len_(&b.st, t, pct.is_some()).map(|l| q(l.get(pct.unwrap_or(0.0))))
    }
    /// Text of an element that only contains text.
    fn token(&self, b: &Bx) -> Option<String> {
        if !TOKENS.contains(&self.tag(b)) || !self.mathy(b) || !b.has_lines() {
            return None;
        }
        self.written(b)
    }
    /// Text of the element, if it has no child element.
    fn written(&self, b: &Bx) -> Option<String> {
        let (dom, n) = (self.c.dom, b.node?);
        dom.nodes[n].children.iter().all(|k| dom.elem(*k).is_none()).then(|| dom.text_of(n))
    }
    fn mo(&self, b: &Bx) -> Option<Mo> {
        let e = self.el(b)?;
        let tx = self.written(b).unwrap_or_default();
        let form = match e.attr("form").map(|f| f.to_ascii_lowercase()).as_deref() {
            Some("prefix") => Some(1),
            Some("infix") => Some(0),
            Some("postfix") => Some(2),
            _ => None,
        };
        let (l, r, fl) = match form {
            Some(f) => usual(&tx, f),
            None => {
                let up = self.c.dom.parent(b.node?);
                let all = || up.iter().flat_map(|p| &self.c.dom.nodes[*p].children).filter(|k| self.c.dom.elem(**k).is_some());
                let (first, last) = (all().next() == b.node.as_ref(), all().last() == b.node.as_ref());
                let f = if first && !last { 1 } else if last && !first { 2 } else { 0 };
                usual(&tx, f).or_else(|| [0, 2, 1].into_iter().find_map(|f| usual(&tx, f)))
            }
        }
        .unwrap_or((5, 5, 0));
        let on = |k: &str, b: u8| flag(e, k).unwrap_or(fl & b != 0);
        let sp = |k: &str, d: u8| {
            let d = q((d as f64 / 18.0) as f32 * b.st.font_size);
            self.attr_len(b, k, Some(d), true).unwrap_or(d).max(0.0)
        };
        let mut c = tx.chars();
        let one = c.next().filter(|_| c.next().is_none()).map_or(0xffff, |c| c as u32);
        Some(Mo { stretchy: on("stretchy", 1), symmetric: on("symmetric", 2), large: on("largeop", 4), movable: on("movablelimits", 8), tall: !matches!(one, 0x1eef0 | 0x1eef1) && WIDE.binary_search(&one).is_err(), ls: sp("lspace", l), rs: sp("rspace", r) })
    }
    fn space_like(&self, b: &Bx) -> bool {
        if !self.mathy(b) {
            return false;
        }
        match self.tag(b) {
            "mtext" | "mspace" => true,
            t if t == "mpadded" || GROUPS.contains(&t) || b.node.is_none() => flow(b).all(|k| self.space_like(k)),
            _ => false,
        }
    }
    /// The operator whose rules this element follows.
    fn core<'b>(&self, b: &'b Bx) -> Option<&'b Bx> {
        if !self.mathy(b) {
            return None;
        }
        let t = self.tag(b);
        if t == "mo" {
            return Some(b);
        }
        if t == "mfrac" || SCRIPTS.contains(&t) {
            return self.core(flow(b).next()?);
        }
        if t == "mpadded" || GROUPS.contains(&t) || b.node.is_none() {
            let mut k = flow(b).filter(|k| !self.space_like(k));
            let c = self.core(k.next()?)?;
            return k.next().is_none().then_some(c);
        }
        None
    }
    fn props(&self, b: &Bx) -> Option<Mo> {
        self.mo(self.core(b)?)
    }
    fn stretches(&self, b: &Bx, tall: bool) -> bool {
        self.props(b).is_some_and(|m| m.stretchy && m.tall == tall)
    }
    /// Operator drawn at another size than its text: its character.
    fn special(&self, b: &Bx) -> Option<(char, Mo)> {
        if self.tag(b) != "mo" {
            return None;
        }
        let t = self.token(b)?;
        let mut c = t.chars();
        let ch = c.next().filter(|_| c.next().is_none())?;
        self.f.primary(&b.st).face.gid(ch as u32)?;
        let m = self.mo(b)?;
        (m.stretchy || m.large && b.st.math_style).then_some((ch, m))
    }
    /// Glyph of a sign, mirrored from right to left.
    fn sign(&self, st: &Style, c: char) -> Option<(Rc<SFont>, u32)> {
        let f = self.f.primary(st);
        if st.dir == Dir::Rtl {
            if let Some(g) = self.f.shape(&[c], 0, 1, st, true).first().filter(|g| g.font.key == f.key && g.id != 0) {
                return Some((f, g.id));
            }
        }
        let g = f.face.gid(c as u32)?;
        Some((f, g))
    }
    /// Largest width a sign stretched in height can take.
    fn widest(&self, st: &Style, c: char) -> f32 {
        let Some((f, g)) = self.sign(st, c) else { return 0.0 };
        let t = Tab::of(&f.face);
        let all = t.map_or(vec![g], |t| t.sizes(g, true)).into_iter().chain(t.map_or(vec![], |t| t.parts(g, true, 1.0).0).into_iter().map(|p| p.g));
        all.fold(0.0, |m, g| m.max(q(f.face.adv(g) * f.size)))
    }
    fn big(&self, st: &Style) -> f32 {
        let f = self.f.primary(st);
        q(Tab::of(&f.face).and_then(|t| t.head(6)).map_or(0.0, |v| self.scaled(&f, v)))
    }
    fn count(&self, b: &Bx, n: usize) -> bool {
        flow(b).count() == n
    }
    /// Does an element with scripts have the children it needs?
    fn scripted(&self, b: &Bx) -> bool {
        match self.tag(b) {
            "msub" | "msup" | "munder" | "mover" => self.count(b, 2),
            "msubsup" | "munderover" => self.count(b, 3),
            "mmultiscripts" => {
                let (mut even, mut pre, mut first) = (true, false, true);
                for k in flow(b) {
                    let sep = self.tag(k) == "mprescripts";
                    if first {
                        if sep {
                            return false;
                        }
                        first = false
                    } else if sep {
                        if !even || pre {
                            return false;
                        }
                        pre = true
                    } else {
                        even = !even
                    }
                }
                !first && even
            }
            _ => false,
        }
    }
    /// Limits placed like scripts.
    fn as_scripts(&self, b: &Bx) -> bool {
        !matches!(self.tag(b), "munder" | "mover" | "munderover") || !b.st.math_style && flow(b).next().and_then(|k| self.props(k)).is_some_and(|m| m.movable)
    }

    // ------------------------------------------------------------ widths
    /// Minimum and maximum widths of the content of a formula.
    pub fn mm_math(&self, b: &Bx) -> (f32, f32) {
        let st = &b.st;
        let of = |k: &Bx| self.mm_signed(k, st);
        let most = |b: &Bx| flow(b).map(|k| of(k)).fold((0f32, 0f32), |a, k| (a.0.max(k.0), a.1.max(k.1)));
        let t = self.tag(b);
        if t == "mspace" {
            return (0.0, 0.0);
        }
        if TOKENS.contains(&t) {
            let Some((c, m)) = self.special(b) else { return self.mm_flow(b) };
            let w = if m.stretchy && m.tall {
                self.widest(st, c)
            } else {
                let goal = if m.stretchy { 0.0 } else { self.big(st) };
                self.sign(st, c).map_or(0.0, |(f, g)| q(grow(&f, g, !m.stretchy, goal).adv))
            };
            return (w, w);
        }
        if t == "mfrac" && self.count(b, 2) || self.scripted(b) && !self.as_scripts(b) {
            return most(b);
        }
        if t == "msqrt" || t == "mroot" && self.count(b, 2) {
            let k: Vec<&B> = flow(b).collect();
            let mut r = (0f32, 0f32);
            if t == "mroot" {
                let (before, after) = self.degree(st);
                let i = of(k[1]);
                r = (before.max(0.0) + i.0 + after.max(-i.0), before.max(0.0) + i.1 + after.max(-i.1))
            }
            let s = self.widest(st, '\u{221a}');
            let c = k.first().map_or((0.0, 0.0), |k| of(k));
            return (r.0 + s + c.0, r.1 + s + c.1);
        }
        if self.scripted(b) {
            let (base, pairs, _) = self.pairs(b);
            let gap = self.after(st);
            let mut r = of(base);
            for (s, p) in pairs {
                let two = [s, p].into_iter().flatten().map(|k| of(k)).fold((0f32, 0f32), |a, k| (a.0.max(k.0), a.1.max(k.1)));
                r = (r.0 + two.0 + gap, r.1 + two.1 + gap)
            }
            return r;
        }
        let spaced = t == "math" || self.props(b).is_none();
        let r = flow(b).fold((0f32, 0f32), |a, k| {
            let c = of(k);
            let s = if spaced { self.props(k).map_or(0.0, |m| m.ls + m.rs) } else { 0.0 };
            (a.0 + c.0 + s, a.1 + c.1 + s)
        });
        (r.0.max(0.0), r.1.max(0.0))
    }
    /// Spaces before and after the index of a root.
    fn degree(&self, st: &Style) -> (f32, f32) {
        let f = self.f.primary(st);
        (self.mk_or(&f, 49, 5.0 * st.font_size / 18.0), self.mk_or(&f, 50, -10.0 * st.font_size / 18.0))
    }
    fn after(&self, st: &Style) -> f32 {
        self.mk_or(&self.f.primary(st), 13, st.font_size / 5.0)
    }
    /// Base, pairs (subscript, superscript), and rank of the first pair placed in front.
    #[allow(clippy::type_complexity)]
    fn pairs<'b>(&self, b: &'b Bx) -> (&'b B, Vec<(Option<&'b B>, Option<&'b B>)>, Option<(&'b B, usize)>) {
        let mut k = flow(b);
        let base = k.next().unwrap();
        let mut v: Vec<(Option<&B>, Option<&B>)> = vec![];
        let mut pre = None;
        match self.tag(b) {
            "msup" | "mover" => v.push((None, k.next())),
            _ => {
                while let Some(s) = k.next() {
                    if self.tag(s) == "mprescripts" {
                        pre = Some((s, v.len()));
                        continue;
                    }
                    v.push((Some(s), k.next()))
                }
            }
        }
        (base, v, pre)
    }

    // ------------------------------------------------------------ layout
    fn put(&self, k: &B, st: &Style, cw: f32, ch: Option<f32>, reach: Option<(bool, f32, f32)>) -> Put {
        let f = self.layout_new(k, &Cs { shrink: true, reach, ..Cs::new(cw, ch) });
        let (m, a) = (self.margin(&k.st, cw).map(q), Ax::of(st));
        let (w, h) = (f.w, f.h);
        Put { base: f.base.map_or(h, |b| b.0), f, m: [m[a.is], m[a.ie], m[0], m[2]], w, h }
    }
    pub fn math(&self, b: &Bx, cs: &Cs, bfc: &mut Bfc, bx: f32, by: f32) -> Frag {
        let st = &b.st;
        let a = Ax::of(st);
        let t = self.tag(b);
        let special = self.special(b);
        if TOKENS.contains(&t) && special.is_none() {
            let mut f = self.block(b, cs, bfc, bx, by);
            let (Some(tx), Some(base)) = (self.token(b), f.base) else { return f };
            // Height of the ink, not of the line
            let tx: Vec<char> = tx.chars().map(|c| if matches!(c, '\t' | '\n' | '\r') { ' ' } else { c }).collect();
            let (mut hi, mut lo) = (0f32, 0f32);
            let mut seen = false;
            for g in self.f.shape(&tx, 0, tx.len(), st, st.dir == Dir::Rtl) {
                let r = frame(&g.font, g.id);
                if r[2] > r[0] && r[3] > r[1] {
                    let (y0, y1) = (r[1] + g.yo, r[3] + g.yo);
                    (hi, lo) = if seen { (hi.min(y0), lo.max(y1)) } else { (y0, y1) };
                    seen = true
                }
            }
            let asc = f.bor[0] + f.pad[0] + q(-hi);
            let h = asc + q(lo) + f.pad[2] + f.bor[2];
            f.kids.iter_mut().for_each(|k| k.y += asc - base.0);
            f.h = self.bsize(b, cs, f.w, h);
            f.base = Some((asc, asc));
            return f;
        }
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let w = self.isize(b, cs);
        let (start, top) = (bo[a.is] + pa[a.is], bo[0] + pa[0]);
        let (pi, bot) = (start + bo[a.ie] + pa[a.ie], bo[2] + pa[2]);
        let cw = (w - pi).max(0.0);
        let ch = self.bsize_def(b, cs).map(|h| (h - top - bot).max(0.0));
        let mut asm = Asm::new(st);
        for k in b.kids.iter().filter(|k| k.oof()) {
            asm.oof.push((start, top, Oof { bx: k.clone(), x: 0.0, y: 0.0, ax: 0, ay: 0, inl: vec![], wm: st.wm, dir: st.dir, area: None, safe: Default::default() }))
        }
        let kid = |k: &B| self.put(k, st, cw, ch, None);
        let face = self.f.primary(st);
        let mut bars: Vec<Rect> = vec![];
        // From the start of the line to the left side
        let left = |i: f32, wi: f32| if st.dir == Dir::Rtl { w - i - wi } else { i };
        let (asc, desc);
        if let Some((c, m)) = special {
            let axis = self.math_axis(st);
            let (mut goal, mut ta, mut td) = (0f32, 0f32, 0f32);
            let Some((f, g)) = self.sign(st, c) else { unreachable!() };
            match cs.reach {
                Some((false, l, _)) if m.stretchy && !m.tall => goal = l,
                Some((true, ra, rd)) if m.stretchy && m.tall => {
                    (ta, td) = (ra, rd);
                    if m.symmetric {
                        let h = (ta - axis).max(td + axis);
                        (ta, td) = (h + axis, h - axis)
                    }
                    goal = ta + td;
                    let r = frame(&f, f.face.gid(c as u32).unwrap_or(g));
                    let own = q(r[3] - r[1]);
                    let lo = self.attr_len(b, "minsize", Some(own), true).unwrap_or(own).max(0.0);
                    let hi = self.attr_len(b, "maxsize", Some(own), true).unwrap_or(f32::MAX).max(lo);
                    let fit = |ta: f32, x: f32, goal: f32| q((ta - axis).max(0.0) * x / goal) + axis;
                    if goal <= 0.0 {
                        ta = half(lo) + axis;
                        td = lo - ta
                    } else if goal < lo {
                        ta = fit(ta, lo, goal);
                        td = lo - ta
                    } else if hi < goal {
                        ta = fit(ta, hi, goal);
                        td = hi - ta
                    }
                    goal = ta + td
                }
                _ if !m.stretchy => goal = self.big(st),
                _ => {}
            }
            let s = grow(&f, g, m.tall, goal);
            let (oa, od, ow) = (s.asc.max(-1e6), s.desc, q(s.adv));
            let (oa, od) = ((oa * 64.0).floor() / 64.0, (od * 64.0).floor() / 64.0);
            let ital = q(s.ital);
            let d = if m.tall && m.stretchy { half((oa - od) - (ta - td)) } else if m.large && m.symmetric { half((oa - od) - 2.0 * axis) } else { 0.0 };
            let side = bo[3] + pa[3];
            let x = if st.dir == Dir::Rtl { w - (w - ow + side - half(cw - ow)) - ow } else { side + half(cw - ow) };
            asm.v.push((x, top, self.drawn(b, s, ow)));
            asc = top + oa - d;
            desc = od + bot + d;
            let h = self.bsize(b, cs, w, asc + desc);
            let mut f = self.make(b, FK::Box, w, h, asm, cs, Some((asc, asc)));
            // The neighbouring superscript needs it
            f.end.p = ital;
            return f;
        } else if t == "mspace" {
            asc = top + self.attr_len(b, "height", None, false).unwrap_or(0.0);
            desc = top + bot - asc
        } else if t == "mpadded" {
            let k = b.kids.first().map(&kid);
            let (ka, kd) = k.as_ref().map_or((0.0, 0.0), |k| (k.asc(), k.desc()));
            asc = top + self.attr_len(b, "height", None, false).unwrap_or(ka);
            desc = self.attr_len(b, "depth", None, false).unwrap_or(kd) + bot;
            if let Some(k) = k {
                let (l, v) = (self.attr_len(b, "lspace", None, false).unwrap_or(0.0), self.attr_len(b, "voffset", None, true).unwrap_or(0.0));
                asm.v.push((start + l, asc - ka - v, k.f))
            }
        } else if t == "mfrac" && self.count(b, 2) {
            let k: Vec<Put> = flow(b).map(kid).collect();
            let (n, d) = (&k[0], &k[1]);
            let axis = self.math_axis(st);
            let big = st.math_style;
            let pick = |a: usize| if big { a + 1 } else { a };
            let usual = self.mk_or(&face, 34, face.face.ul.1 * face.size);
            let line = self.attr_len(b, "linethickness", Some(usual), true).unwrap_or(usual).max(0.0);
            let (mut up, mut down);
            if line > 0.0 {
                let ng = self.mk_or(&face, pick(32), if big { 3.0 } else { 1.0 } * face.face.ul.1 * face.size);
                let dg = self.mk_or(&face, pick(35), ng);
                up = self.mk_or(&face, pick(28), 0.0).max(axis + half(line) + ng + n.desc());
                down = self.mk_or(&face, pick(30), 0.0).max(half(line) + dg + d.asc() - axis)
            } else {
                let gap = self.mk_or(&face, pick(22), if big { 7.0 } else { 3.0 } * face.face.ul.1 * face.size);
                (up, down) = (self.mk_or(&face, pick(18), 0.0), self.mk_or(&face, pick(20), 0.0));
                let g = down - d.asc() + up - n.desc();
                if g < gap {
                    up += half(gap - g);
                    down += gap - g - half(gap - g)
                }
            }
            asc = (up + n.asc()).max(d.asc() - down).max(0.0) + top;
            desc = (n.desc() - up).max(down + d.desc()).max(0.0) + bot;
            for (k, y) in [(n, asc - up), (d, asc + down)] {
                asm.v.push((start + k.m[0] + half(cw - k.outer()), y - k.base, k.f.clone()))
            }
            if line > 0.0 {
                bars.push(Rect::new(bo[3] + pa[3], asc - axis, w - pi, line))
            }
        } else if t == "msqrt" || t == "mroot" && self.count(b, 2) {
            let mut k = flow(b).map(kid);
            let (base, index) = (k.next(), k.next());
            let gap = if st.math_style { self.mk_or(&face, 46, face.face.ul.1 * face.size + face.xh() / 4.0) } else { self.mk_or(&face, 45, 5.0 * face.face.ul.1 * face.size / 4.0) };
            let line = self.mk_or(&face, 47, face.face.ul.1 * face.size);
            let extra = self.mk_or(&face, 48, line);
            let (ba, bd) = base.as_ref().map_or((0.0, 0.0), |k| (k.asc(), k.desc()));
            let (iw, ih) = index.as_ref().map_or((0.0, 0.0), |k| (k.outer(), k.asc() + k.desc()));
            let (mut before, mut after) = (0.0, 0.0);
            if index.is_some() {
                (before, after) = self.degree(st);
                (before, after) = (before.max(0.0), after.max(-iw))
            }
            let s = if face.face.gid(0x221a).is_some() { self.sign(st, '\u{221a}').map(|(f, g)| grow(&f, g, true, ba + bd + gap + line)) } else { None };
            let (sw, sh) = s.as_ref().map_or((0.0, 0.0), |s| (q(s.adv), q(s.asc + s.desc)));
            let mut up = ba + gap + line + extra;
            let mut down = bd.max(sh + extra - up);
            if index.is_some() {
                let raise = Tab::of(&face.face).and_then(|t| t.head(212)).map_or(0.6, |v| v / 100.0);
                let raise = q(q(raise) * sh);
                up = up.max(raise - down + ih);
                down = down.max(down - raise + ih);
                if let Some(k) = &index {
                    asm.v.push((start + k.m[0] + before, k.m[2] + top + up + down - raise - ih, k.f.clone()))
                }
            }
            asc = up + top;
            desc = down + bot;
            let x = start + iw + before + after;
            if let Some(k) = &base {
                asm.v.insert(0, (x + sw + k.m[0], asc - k.base, k.f.clone()))
            }
            if let Some(s) = s {
                let (m0, own) = base.as_ref().map_or((0.0, 0.0), |k| (k.m[0], k.base));
                let y = asc - gap - own - m0;
                asm.v.push((x, y, self.drawn(b, s, sw)));
                if line > 0.0 {
                    let bw = base.as_ref().map_or(0.0, |k| k.outer());
                    bars.push(Rect::new(left(x + sw, bw), y, bw, line))
                }
            }
        } else if self.scripted(b) && self.as_scripts(b) {
            let (base, pairs, pre) = self.pairs(b);
            let xh = face.xh();
            let c = |i: usize, d: f32| self.mk_or(&face, i, d);
            let (sub_down, sup_up) = (c(4, xh / 3.0), if st.math_shift { c(7, xh) } else { c(8, xh) });
            let (sub_drop, sup_drop) = (c(6, xh / 2.0), c(10, xh / 2.0));
            let (gap, sup_lo, sub_hi, sup_hi) = (c(11, st.font_size / 5.0), c(9, xh / 4.0), c(5, 4.0 * xh / 5.0), c(12, 4.0 * xh / 5.0));
            let base = kid(base);
            let all: Vec<(Option<Put>, Option<Put>)> = pairs.iter().map(|p| (p.0.map(&kid), p.1.map(&kid))).collect();
            let (mut down, mut up) = (0f32, 0f32);
            let (mut hi, mut lo) = (0f32, 0f32);
            for p in &all {
                let mut d = sub_down.max(base.desc() + sub_drop);
                let mut u = sup_up.max(base.asc() - sup_drop);
                if let Some(s) = &p.0 {
                    lo = lo.max(s.desc());
                    d = d.max(s.asc() - sub_hi)
                }
                if let Some(s) = &p.1 {
                    hi = hi.max(s.asc());
                    u = u.max(sup_lo + s.desc())
                }
                if let (Some(s), Some(p)) = (&p.0, &p.1) {
                    let mut g = (d - s.asc()) + (u - p.desc());
                    if g < gap {
                        let x = sup_hi - (u - p.desc());
                        if x > 0.0 {
                            let x = x.min(gap - g);
                            u += x;
                            g += x
                        }
                        if g < gap {
                            d += gap - g
                        }
                    }
                }
                if p.0.is_some() {
                    down = down.max(d)
                }
                if p.1.is_some() {
                    up = up.max(u)
                }
            }
            asc = base.asc().max(hi + up).max(0.0) + top;
            desc = base.desc().max(lo + down).max(0.0) + bot;
            let ital = base.w.min(self.tilt(&base.f));
            let sp = self.after(st);
            let wide = |p: &(Option<Put>, Option<Put>)| p.0.as_ref().map_or(0.0, |k| k.w).max(p.1.as_ref().map_or(0.0, |k| k.w));
            let mut x = start;
            let cut = pre.map_or(all.len(), |p| p.1);
            for p in &all[cut..] {
                x += sp + wide(p);
                for (k, y) in [(&p.0, asc + down), (&p.1, asc - up)] {
                    if let Some(k) = k {
                        asm.v.push((x - k.w + k.m[0], y - k.base, k.f.clone()))
                    }
                }
            }
            x += base.m[0];
            asm.v.push((x, asc - base.base, base.f.clone()));
            if let Some((s, _)) = pre {
                let s = kid(s);
                asm.v.push((x, asc - s.base, s.f))
            }
            x += base.w + base.m[1];
            for p in &all[..cut] {
                if let Some(k) = &p.0 {
                    asm.v.push(((x + k.m[0] - ital).max(0.0), asc + down - k.base, k.f.clone()))
                }
                if let Some(k) = &p.1 {
                    asm.v.push((x + k.m[0], asc - up - k.base, k.f.clone()))
                }
                x += sp + wide(p)
            }
        } else if self.scripted(b) {
            let k: Vec<&B> = flow(b).collect();
            let (under, over) = match t {
                "munder" => (Some(1), None),
                "mover" => (None, Some(1)),
                _ => (Some(1), Some(2)),
            };
            let p = self.props(k[0]);
            let limits = p.is_some_and(|p| p.large);
            let wide = p.is_some_and(|p| p.stretchy && !p.tall);
            let c = |i: usize| self.mk_or(&face, i, 0.0);
            // Minimum gaps and shifts below and above
            let (ug, og, us, os) = if limits { (c(16), c(14), c(17), c(15)) } else if wide { (c(27), c(26), c(25), c(24)) } else { (self.mk_or(&face, 42, 3.0 * face.face.ul.1 * face.size), self.mk_or(&face, 39, 3.0 * face.face.ul.1 * face.size), 0.0, 0.0) };
            let bar = !limits && !wide;
            let st_in: Vec<bool> = k.iter().map(|k| self.stretches(k, false)).collect();
            // Width the operators must cover
            let mut l = 0f32;
            for (k, _) in k.iter().zip(&st_in).filter(|s| !s.1) {
                l = l.max(kid(k).w)
            }
            if st_in.iter().all(|s| *s) {
                for (i, k) in k.iter().enumerate() {
                    if i > 0 || cs.reach.is_none() {
                        l = l.max(self.put(k, st, cw, ch, Some((false, 0.0, 0.0))).w)
                    }
                }
            }
            let lay = |i: usize| {
                let r = match cs.reach {
                    Some(r) if i == 0 => self.stretches(k[0], r.0).then_some(r),
                    _ => st_in[i].then_some((false, l, 0.0)),
                };
                self.put(k[i], st, cw, ch, r)
            };
            let base = lay(0);
            let on = |k: &str| self.el(b).and_then(|e| flag(e, k)) == Some(true);
            let mid = |k: &Put| start + k.m[0] + half(cw - k.outer());
            let mut y = 0f32;
            if let Some(o) = over.map(lay) {
                y += if bar { self.mk_or(&face, 41, face.face.ul.1 * face.size) } else { 0.0 } + o.m[2];
                asm.v.push((mid(&o), top + y, o.f.clone()));
                if bar {
                    y += o.h;
                    if on("accent") {
                        y += (self.mk_or(&face, 2, face.xh() / 2.0) - base.base).max(0.0)
                    } else {
                        y += og
                    }
                } else {
                    y += (o.h + og).max(o.base + os)
                }
                y += o.m[3]
            }
            y += base.m[2];
            asm.v.push((mid(&base), top + y, base.f.clone()));
            asc = (y + base.base).max(0.0) + top;
            let mut d = base.h - base.base + base.m[3];
            if let Some(u) = under.map(lay) {
                d += u.m[2];
                if !bar {
                    d += ug.max(us - u.base)
                } else if !on("accentunder") {
                    d += ug
                }
                asm.v.push((mid(&u), asc + d, u.f.clone()));
                d += u.h + if bar { self.mk_or(&face, 44, face.face.ul.1 * face.size) } else { 0.0 } + u.m[3]
            }
            desc = d.max(0.0) + bot
        } else {
            let root = t == "math";
            let spaced = root || self.props(b).is_none();
            let k: Vec<(&B, Option<Mo>)> = flow(b).map(|k| (k, self.props(k))).collect();
            let up = |m: &Option<Mo>, tall: bool| m.is_some_and(|m| m.stretchy && m.tall == tall);
            let mut goal = (0f32, 0f32);
            if cs.reach.is_none() && k.iter().any(|k| up(&k.1, true)) {
                let none = k.iter().all(|k| up(&k.1, true));
                for (k, _) in k.iter().filter(|k| none || !up(&k.1, true)) {
                    let p = self.put(k, st, cw, ch, none.then_some((true, 0.0, 0.0)));
                    goal = (goal.0.max(p.base), goal.1.max(p.h - p.base))
                }
            }
            let (mut x, mut wide, mut line, mut lo) = (0f32, 0f32, 0f32, 0f32);
            let mut put = vec![];
            for (k, m) in &k {
                let r = match cs.reach {
                    Some(r) => up(m, r.0).then_some(r),
                    None => up(m, true).then_some((true, goal.0, goal.1)),
                };
                let p = self.put(k, st, cw, ch, r);
                let s = m.filter(|_| spaced).map_or((0.0, 0.0), |m| (m.ls, m.rs));
                x += p.m[0];
                line = line.max(p.asc());
                x += s.0;
                put.push((x, p.f.clone(), p.base));
                x += p.w + p.m[1] + s.1;
                lo = lo.max(p.desc());
                wide = wide.max(x)
            }
            let mid = if root && st.display == Disp::BlockMath { half(w - wide).max(0.0) } else { 0.0 };
            asc = top + line;
            desc = lo + bot;
            for (x, f, base) in put {
                asm.v.push((start + mid + x, asc - base, f))
            }
        }
        let h = self.bsize(b, cs, w, asc + desc);
        let mut f = self.make(b, FK::Box, w, h, asm, cs, Some((asc, asc)));
        f.bars = bars.into_iter().map(|r| (r, Border { w: r.h, s: BStyle::Solid, c: None }, 4)).collect::<Vec<_>>().into();
        f
    }
    /// Italic correction of an operator already placed.
    fn tilt(&self, f: &Frag) -> f32 {
        if f.bx.as_ref().is_some_and(|b| self.special(b).is_some()) { f.end.p } else { 0.0 }
    }
    /// Line that only contains a stretched sign.
    fn drawn(&self, b: &Bx, s: Sign, w: f32) -> Rc<Frag> {
        let n = s.gl.len();
        let t = Txt { gl: Rc::new(s.gl), pos: Rc::new(vec![0.0; n + 1]), asc: s.asc, desc: s.desc, text: Rc::default(), at: (0, 0), rtl: false, sym: None };
        let mut f = Frag::new(None, b.st.clone(), FK::Text(t));
        (f.w, f.h) = (w, s.asc + s.desc);
        let mut l = Frag::new(None, b.st.clone(), FK::Line);
        (l.w, l.h, l.base) = (w, f.h, Some((s.asc, s.asc)));
        l.kids.push(Kid { x: 0.0, y: 0.0, f: Rc::new(f) });
        Rc::new(l)
    }
}
