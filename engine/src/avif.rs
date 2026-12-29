//! AVIF images: the container and the colour conversion are read here, the AV1 images by rav1d.
use crate::photos::Pixels;
use crate::res::premul;
use rav1d::include::dav1d::{data::Dav1dData, dav1d::Dav1dContext, dav1d::Dav1dSettings, picture::Dav1dPicture};
use rav1d::src::lib::*;
use std::ptr::NonNull;

pub fn is_avif(d: &[u8]) -> bool {
    d.get(4..8) == Some(b"ftyp") && d.get(8..256.min(d.len())).is_some_and(|b| b.chunks(4).take(16).any(|x| matches!(x, b"avif" | b"avis")))
}

/// Big-endian byte reader; zeros past the end.
struct In<'a> {
    d: &'a [u8],
    i: usize,
}
impl<'a> In<'a> {
    fn int(&mut self, n: usize) -> u64 {
        (0..n).fold(0, |a, _| {
            let b = self.d.get(self.i).copied().unwrap_or(0);
            self.i += 1;
            a << 8 | b as u64
        })
    }
    fn full(&mut self) -> (u8, u32) {
        (self.int(1) as u8, self.int(3) as u32)
    }
    fn rest(&self) -> &'a [u8] {
        self.d.get(self.i..).unwrap_or(&[])
    }
}
fn boxes(d: &[u8]) -> Vec<([u8; 4], &[u8])> {
    let mut v = vec![];
    let mut i = 0usize;
    while let Some(h) = d.get(i..i + 8) {
        let mut n = u32::from_be_bytes([h[0], h[1], h[2], h[3]]) as usize;
        let k = [h[4], h[5], h[6], h[7]];
        let mut head = 8;
        if n == 1 {
            let Some(l) = d.get(i + 8..i + 16) else { break };
            n = u64::from_be_bytes(l.try_into().unwrap()) as usize;
            head = 16
        } else if n == 0 {
            n = d.len() - i
        }
        let Some(b) = i.checked_add(n).and_then(|e| d.get(i + head..e)) else { break };
        v.push((k, b));
        i += n
    }
    v
}

#[derive(Default, Clone)]
struct Item {
    id: u32,
    kind: [u8; 4],
    /// Pieces: start, length; `local`: inside the idat box
    at: Vec<(usize, usize)>,
    local: bool,
    props: Vec<usize>,
}
struct File<'a> {
    d: &'a [u8],
    idat: &'a [u8],
    items: Vec<Item>,
    props: Vec<([u8; 4], &'a [u8])>,
    /// Link: kind, from, to
    refs: Vec<([u8; 4], u32, Vec<u32>)>,
    main: u32,
}
impl<'a> File<'a> {
    fn read(d: &'a [u8]) -> Option<File<'a>> {
        let meta = boxes(d).into_iter().find(|b| &b.0 == b"meta")?.1;
        let mut f = File { d, idat: &[], items: vec![], props: vec![], refs: vec![], main: 0 };
        let inner = boxes(meta.get(4..)?);
        for (k, b) in &inner {
            let mut r = In { d: b, i: 0 };
            match k {
                b"idat" => f.idat = b,
                b"pitm" => {
                    let (v, _) = r.full();
                    f.main = r.int(if v == 0 { 2 } else { 4 }) as u32
                }
                b"iinf" => {
                    let (v, _) = r.full();
                    r.int(if v == 0 { 2 } else { 4 });
                    for (_, e) in boxes(r.rest()).into_iter().filter(|b| &b.0 == b"infe") {
                        let mut r = In { d: e, i: 0 };
                        let (v, _) = r.full();
                        let id = r.int(if v < 3 { 2 } else { 4 }) as u32;
                        r.int(2);
                        let kind = (r.int(4) as u32).to_be_bytes();
                        f.item(id).kind = kind
                    }
                }
                b"iloc" => {
                    let (v, _) = r.full();
                    let s = r.int(2) as usize;
                    let (so, sl, sb, si) = (s >> 12, s >> 8 & 15, s >> 4 & 15, if v > 0 { s & 15 } else { 0 });
                    let n = r.int(if v < 2 { 2 } else { 4 }).min(65536);
                    for _ in 0..n {
                        let id = r.int(if v < 2 { 2 } else { 4 }) as u32;
                        let how = if v > 0 { r.int(2) & 15 } else { 0 };
                        r.int(2);
                        let base = r.int(sb) as usize;
                        let k = r.int(2);
                        let mut at = vec![];
                        for _ in 0..k {
                            r.int(si);
                            let o = r.int(so) as usize;
                            at.push((base.wrapping_add(o), r.int(sl) as usize));
                            if r.i > b.len() {
                                return None;
                            }
                        }
                        let it = f.item(id);
                        it.at = at;
                        it.local = how == 1
                    }
                }
                b"iref" => {
                    let (v, _) = r.full();
                    let n = if v == 0 { 2 } else { 4 };
                    for (k, b) in boxes(r.rest()) {
                        let mut r = In { d: b, i: 0 };
                        let from = r.int(n) as u32;
                        let c = r.int(2);
                        f.refs.push((k, from, (0..c).map(|_| r.int(n) as u32).collect()))
                    }
                }
                b"iprp" => {
                    for (k, b) in boxes(b) {
                        let mut r = In { d: b, i: 0 };
                        if &k == b"ipco" {
                            f.props = boxes(b)
                        } else if &k == b"ipma" {
                            let (v, fl) = r.full();
                            for _ in 0..r.int(4).min(65536) {
                                let id = r.int(if v < 1 { 2 } else { 4 }) as u32;
                                let c = r.int(1);
                                let p = (0..c).map(|_| if fl & 1 == 1 { r.int(2) as usize & 0x7fff } else { r.int(1) as usize & 0x7f }).collect();
                                f.item(id).props = p
                            }
                        }
                    }
                }
                _ => {}
            }
        }
        Some(f)
    }
    fn item(&mut self, id: u32) -> &mut Item {
        let i = self.items.iter().position(|x| x.id == id).unwrap_or_else(|| {
            self.items.push(Item { id, ..Item::default() });
            self.items.len() - 1
        });
        &mut self.items[i]
    }
    fn prop(&self, it: &Item, k: &[u8; 4]) -> Option<&'a [u8]> {
        it.props.iter().filter_map(|&i| self.props.get(i.checked_sub(1)?)).find(|p| &p.0 == k).map(|p| p.1)
    }
    /// Announced colours: `nclx` for codes, `prof` or `rICC` for a profile. An image can carry both.
    fn color(&self, it: &Item, k: &[u8; 4]) -> Option<&'a [u8]> {
        it.props.iter().filter_map(|&i| self.props.get(i.checked_sub(1)?)).find(|p| &p.0 == b"colr" && p.1.starts_with(k)).map(|p| p.1)
    }
    fn bytes(&self, it: &Item) -> Option<Vec<u8>> {
        let src = if it.local { self.idat } else { self.d };
        let mut v = vec![];
        for &(o, n) in &it.at {
            let e = if n == 0 { src.len() } else { o.checked_add(n)? };
            v.extend_from_slice(src.get(o..e)?)
        }
        Some(v)
    }
    fn size(&self, it: &Item) -> Option<(usize, usize)> {
        let mut r = In { d: self.prop(it, b"ispe")?, i: 4 };
        let (w, h) = (r.int(4) as usize, r.int(4) as usize);
        (w > 0 && h > 0 && w.saturating_mul(h) <= 1 << 28).then_some((w, h))
    }
    /// Planes of an image, in one piece or assembled from a grid.
    fn planes(&self, it: &Item) -> Option<Planes> {
        if &it.kind != b"grid" {
            let mut p = av1(&self.bytes(it)?)?;
            if let Some(c) = self.color(it, b"nclx") {
                let mut r = In { d: c, i: 8 };
                p.matrix = r.int(2) as u32;
                p.full = r.int(1) >> 7 == 1
            }
            return Some(p);
        }
        let g = self.bytes(it)?;
        let mut r = In { d: &g, i: 1 };
        let big = r.int(1) & 1 == 1;
        let (rows, cols) = (r.int(1) as usize + 1, r.int(1) as usize + 1);
        let n = if big { 4 } else { 2 };
        let (w, h) = (r.int(n) as usize, r.int(n) as usize);
        if w == 0 || h == 0 || w.saturating_mul(h) > 1 << 28 {
            return None;
        }
        let of = &self.refs.iter().find(|r| &r.0 == b"dimg" && r.1 == it.id)?.2;
        let mut out: Option<Planes> = None;
        for (i, id) in of.iter().take(rows * cols).enumerate() {
            let t = self.planes(self.items.iter().find(|x| x.id == *id && &x.kind != b"grid")?)?;
            let o = out.get_or_insert_with(|| {
                let (cw, ch) = ((w + t.sx) >> t.sx, (h + t.sy) >> t.sy);
                Planes { w, h, p: [vec![0; w * h], vec![0; if t.gray { 0 } else { cw * ch }], vec![0; if t.gray { 0 } else { cw * ch }]], ..t.like() }
            });
            if (o.sx, o.sy, o.gray, o.bits) != (t.sx, t.sy, t.gray, t.bits) {
                return None;
            }
            let (x, y) = (i % cols * t.w, i / cols * t.h);
            for c in 0..if t.gray { 1 } else { 3 } {
                let (sx, sy) = if c == 0 { (0, 0) } else { (t.sx, t.sy) };
                let up = |v: usize, s: usize| (v + s) >> s;
                let (tw, ow, oh) = (up(t.w, sx), up(o.w, sx), up(o.h, sy));
                for (j, row) in t.p[c].chunks_exact(tw).enumerate() {
                    let (x, y) = (x >> sx, (y >> sy) + j);
                    if y < oh && x < ow {
                        let k = tw.min(ow - x);
                        o.p[c][y * ow + x..][..k].copy_from_slice(&row[..k])
                    }
                }
            }
        }
        out
    }
}

/// A decoded AV1 image: luminance, then two colour planes, sometimes halved.
struct Planes {
    w: usize,
    h: usize,
    bits: u32,
    /// Reduction of the colour planes, in powers of two
    sx: usize,
    sy: usize,
    gray: bool,
    matrix: u32,
    full: bool,
    p: [Vec<u16>; 3],
}
impl Planes {
    fn like(&self) -> Planes {
        Planes { p: [vec![], vec![], vec![]], ..*self }
    }
    /// A colour plane at one pixel of the image, smoothed between neighbouring samples.
    fn chroma(&self, c: usize, x: usize, y: usize) -> f32 {
        let (w, h) = ((self.w + self.sx) >> self.sx, (self.h + self.sy) >> self.sy);
        let near = |v: usize, s: usize, n: usize| {
            if s == 0 {
                return (v, v, 0.0);
            }
            let i = v / 2;
            if v % 2 == 0 { (i, i.saturating_sub(1), 0.25) } else { (i, (i + 1).min(n - 1), 0.25) }
        };
        let ((x0, x1, fx), (y0, y1, fy)) = (near(x, self.sx, w), near(y, self.sy, h));
        let g = |x: usize, y: usize| self.p[c][y * w + x] as f32;
        let row = |y: usize| g(x0, y) * (1.0 - fx) + g(x1, y) * fx;
        if fy == 0.0 { row(y0) } else { row(y0) * (1.0 - fy) + row(y1) * fy }
    }
    fn luma(&self) -> (f32, f32) {
        let k = (1u32 << (self.bits - 8)) as f32;
        if self.full { (0.0, 1.0 / ((1u32 << self.bits) - 1) as f32) } else { (16.0 * k, 1.0 / (219.0 * k)) }
    }
    fn rgba(&self) -> Vec<u8> {
        let mut o = vec![255u8; self.w * self.h * 4];
        let (y0, ky) = self.luma();
        let k = (1u32 << (self.bits - 8)) as f32;
        let mid = 128.0 * k;
        let kc = if self.full { ky } else { 1.0 / (224.0 * k) };
        let (kr, kb) = match self.matrix {
            1 => (0.2126, 0.0722),
            9 | 10 => (0.2627, 0.0593),
            7 => (0.212, 0.087),
            4 => (0.30, 0.11),
            _ => (0.299, 0.114),
        };
        let kg = 1.0 - kr - kb;
        for (i, p) in o.chunks_exact_mut(4).enumerate() {
            let y = (self.p[0][i] as f32 - y0) * ky;
            let (r, g, b) = if self.gray {
                (y, y, y)
            } else {
                let (cx, cy) = (i % self.w, i / self.w);
                let (u, v) = (self.chroma(1, cx, cy), self.chroma(2, cx, cy));
                if self.matrix == 0 {
                    // Planes already red, green, blue
                    ((v - y0) * ky, y, (u - y0) * ky)
                } else {
                    let (u, v) = ((u - mid) * kc, (v - mid) * kc);
                    let (r, b) = (y + 2.0 * (1.0 - kr) * v, y + 2.0 * (1.0 - kb) * u);
                    (r, (y - kr * r - kb * b) / kg, b)
                }
            };
            for (o, v) in p.iter_mut().zip([r, g, b]) {
                *o = (v * 255.0 + 0.5).clamp(0.0, 255.0) as u8
            }
        }
        o
    }
}

/// Decodes a single AV1 image.
fn av1(d: &[u8]) -> Option<Planes> {
    if d.is_empty() {
        return None;
    }
    // Every pointer comes from a live local variable; what rav1d returns is given back before leaving
    unsafe {
        let mut s = std::mem::MaybeUninit::<Dav1dSettings>::uninit();
        dav1d_default_settings(NonNull::new_unchecked(s.as_mut_ptr()));
        let mut s = s.assume_init();
        s.n_threads = 1;
        s.max_frame_delay = 1;
        s.frame_size_limit = 1 << 28;
        // No messages: two optional pointers, empty when everything is zero
        std::ptr::write_bytes(&mut s.logger, 0, 1);
        let mut c: Option<Dav1dContext> = None;
        if dav1d_open(Some(NonNull::from(&mut c)), Some(NonNull::from(&mut s))).0 != 0 {
            return None;
        }
        let mut data = Dav1dData::default();
        let buf = dav1d_data_create(Some(NonNull::from(&mut data)), d.len());
        let mut out = None;
        if !buf.is_null() {
            std::ptr::copy_nonoverlapping(d.as_ptr(), buf, d.len());
            let mut pic = Dav1dPicture::default();
            for _ in 0..64 {
                if data.sz > 0 && dav1d_send_data(c, Some(NonNull::from(&mut data))).0 < 0 && data.sz == 0 {
                    break;
                }
                if dav1d_get_picture(c, Some(NonNull::from(&mut pic))).0 == 0 {
                    out = planes(&pic);
                    dav1d_picture_unref(Some(NonNull::from(&mut pic)));
                    break;
                }
            }
            if data.sz > 0 {
                dav1d_data_unref(Some(NonNull::from(&mut data)))
            }
        }
        dav1d_close(Some(NonNull::from(&mut c)));
        out
    }
}
/// Copies the planes of an image returned by rav1d.
unsafe fn planes(pic: &Dav1dPicture) -> Option<Planes> {
    let (w, h, bits) = (pic.p.w as usize, pic.p.h as usize, pic.p.bpc as u32);
    let (gray, sx, sy) = match pic.p.layout {
        0 => (true, 0, 0),
        1 => (false, 1, 1),
        2 => (false, 1, 0),
        _ => (false, 0, 0),
    };
    let seq = unsafe { pic.seq_hdr?.as_ref() };
    let mut o = Planes { w, h, bits, sx, sy, gray, matrix: seq.mtrx as u32, full: seq.color_range != 0, p: [vec![], vec![], vec![]] };
    for c in 0..if gray { 1 } else { 3 } {
        let (w, h) = if c == 0 { (w, h) } else { ((w + sx) >> sx, (h + sy) >> sy) };
        let base = pic.data[c]?.as_ptr() as *const u8;
        let step = pic.stride[(c > 0) as usize];
        let v = &mut o.p[c];
        v.reserve(w * h);
        for y in 0..h {
            // rav1d guarantees h lines of w samples, `step` bytes apart
            unsafe {
                let row = base.offset(y as isize * step);
                if bits == 8 {
                    v.extend(std::slice::from_raw_parts(row, w).iter().map(|b| *b as u16))
                } else {
                    v.extend_from_slice(std::slice::from_raw_parts(row as *const u16, w))
                }
            }
        }
    }
    Some(o)
}

/// Kept part (x, y, width, height) of a cropped image.
fn clap(c: &[u8], w: usize, h: usize) -> Option<(usize, usize, usize, usize)> {
    let mut r = In { d: c, i: 0 };
    let mut q = || {
        let (n, d) = (r.int(4) as u32 as i32, r.int(4) as u32 as i32);
        n as f64 / d.max(1) as f64
    };
    let (cw, ch, ox, oy) = (q(), q(), q(), q());
    let (x, y) = ((w as f64 - cw) / 2.0 + ox, (h as f64 - ch) / 2.0 + oy);
    (cw >= 1.0 && ch >= 1.0 && x >= 0.0 && y >= 0.0 && x + cw <= w as f64 && y + ch <= h as f64).then_some((x as usize, y as usize, cw as usize, ch as usize))
}
/// Size of an image, without decoding it.
pub fn size(d: &[u8]) -> Option<(u32, u32)> {
    let f = File::read(d)?;
    let it = f.items.iter().find(|i| i.id == f.main)?;
    let (mut w, mut h) = f.size(it)?;
    if let Some(c) = f.prop(it, b"clap").and_then(|c| clap(c, w, h)) {
        (w, h) = (c.2, c.3)
    }
    if f.prop(it, b"irot").and_then(|r| r.first()).is_some_and(|r| r & 1 == 1) {
        (w, h) = (h, w)
    }
    Some((w as u32, h as u32))
}
pub fn decode(d: &[u8]) -> Option<Pixels> {
    let f = File::read(d)?;
    let it = f.items.iter().find(|i| i.id == f.main)?;
    f.size(it)?;
    let p = f.planes(it)?;
    let (mut w, mut h) = (p.w, p.h);
    let mut px = p.rgba();
    if let Some(c) = f.color(it, b"prof").or_else(|| f.color(it, b"rICC")) {
        crate::icc::apply(&c[4..], &mut px)
    }
    // Transparency: another image, attached to the first
    let alpha = f.refs.iter().filter(|r| &r.0 == b"auxl" && r.2.contains(&f.main)).find_map(|r| {
        let i = f.items.iter().find(|i| i.id == r.1)?;
        f.prop(i, b"auxC")?.windows(5).any(|w| w == b"alpha").then_some(i)
    });
    if let Some(a) = alpha.and_then(|a| f.planes(a)) {
        let (y0, k) = a.luma();
        for y in 0..h {
            for x in 0..w {
                let v = a.p[0][(y * a.h / h) * a.w + x * a.w / w] as f32;
                px[(y * w + x) * 4 + 3] = ((v - y0) * k * 255.0 + 0.5).clamp(0.0, 255.0) as u8
            }
        }
        if !f.refs.iter().any(|r| &r.0 == b"prem" && r.1 == f.main) {
            premul(&mut px)
        }
    }
    // Crop, then rotation, then mirror
    if let Some((x, y, cw, ch)) = f.prop(it, b"clap").and_then(|c| clap(c, w, h)) {
        px = remap(&px, w, cw, ch, |i, j| (i + x, j + y));
        (w, h) = (cw, ch)
    }
    if let Some(r) = f.prop(it, b"irot").and_then(|r| r.first()) {
        let (a, b) = (w, h);
        match r & 3 {
            1 => {
                px = remap(&px, a, b, a, |i, j| (a - 1 - j, i));
                (w, h) = (b, a)
            }
            2 => px = remap(&px, a, a, b, |i, j| (a - 1 - i, b - 1 - j)),
            3 => {
                px = remap(&px, a, b, a, |i, j| (j, b - 1 - i));
                (w, h) = (b, a)
            }
            _ => {}
        }
    }
    if let Some(m) = f.prop(it, b"imir").and_then(|r| r.first()) {
        px = if m & 1 == 0 { remap(&px, w, w, h, |i, j| (i, h - 1 - j)) } else { remap(&px, w, w, h, |i, j| (w - 1 - i, j)) }
    }
    Some(Pixels::new(w as u32, h as u32, px))
}
/// Image of w × h whose pixels are each taken elsewhere in `px`, which is `from` wide.
fn remap(px: &[u8], from: usize, w: usize, h: usize, at: impl Fn(usize, usize) -> (usize, usize)) -> Vec<u8> {
    let mut o = Vec::with_capacity(w * h * 4);
    for j in 0..h {
        for i in 0..w {
            let (x, y) = at(i, j);
            o.extend_from_slice(&px[(y * from + x) * 4..][..4])
        }
    }
    o
}
