//! Photos: their files, and the decoded pixels that the whole program keeps in common.
//! A photo is only decoded at the size where it is seen, and pixels no longer used are given back
//! when their total exceeds `set_photo_budget`.
use crate::maths::Maths;
use std::borrow::Cow;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Condvar, Mutex, OnceLock, Weak};

/// Content of an address. A `Vec<u8>` or an `Arc<[u8]>` goes in without a copy.
#[derive(Clone)]
pub struct Data(Kept);
#[derive(Clone)]
enum Kept {
    Bytes(Arc<dyn AsRef<[u8]> + Send + Sync>),
    /// Path, length and date
    Disk(Arc<(PathBuf, u64, Option<std::time::SystemTime>)>),
    /// Name, length, and a way to read at least the first `n` bytes
    Asked(Arc<(String, u64, Reader)>),
}
type Reader = Box<dyn Fn(usize) -> Option<Vec<u8>> + Send + Sync>;
impl Data {
    /// Any bytes already in memory.
    pub fn new(d: impl AsRef<[u8]> + Send + Sync + 'static) -> Data {
        Data(Kept::Bytes(Arc::new(d)))
    }
    /// A file on disk, read again at each decoding instead of staying in memory. Nothing if it cannot be opened.
    /// If it changes, give its content again with `Engine::provide`.
    pub fn file(p: impl Into<PathBuf>) -> Option<Data> {
        let p = p.into();
        let m = std::fs::metadata(&p).ok().filter(|m| m.is_file())?;
        std::fs::File::open(&p).ok()?;
        Some(Data(Kept::Disk(Arc::new((p, m.len(), m.modified().ok())))))
    }
    /// A content read on demand at each decoding, like an archive entry. `name` identifies it in the whole program:
    /// two contents with the same name and length are taken as identical, so it must tell the archive, its version
    /// and the entry. `read(n)` returns the first `n` bytes, or more; `usize::MAX` asks for all of them.
    pub fn lazy(name: impl Into<String>, len: u64, read: impl Fn(usize) -> Option<Vec<u8>> + Send + Sync + 'static) -> Data {
        Data(Kept::Asked(Arc::new((name.into(), len, Box::new(read)))))
    }
    /// All the bytes; empty if the file has disappeared in the meantime.
    pub fn bytes(&self) -> Cow<'_, [u8]> {
        match &self.0 {
            Kept::Bytes(b) => Cow::Borrowed((**b).as_ref()),
            Kept::Disk(f) => Cow::Owned(std::fs::read(&f.0).unwrap_or_default()),
            Kept::Asked(f) => Cow::Owned(f.2(usize::MAX).unwrap_or_default()),
        }
    }
    /// The beginning, enough to know the nature and often the size of an image.
    pub fn head(&self, n: usize) -> Cow<'_, [u8]> {
        match &self.0 {
            Kept::Bytes(b) => {
                let b = (**b).as_ref();
                Cow::Borrowed(&b[..b.len().min(n)])
            }
            Kept::Disk(f) => {
                use std::io::Read;
                let mut v = vec![];
                if let Ok(f) = std::fs::File::open(&f.0) {
                    let _ = f.take(n as u64).read_to_end(&mut v);
                }
                Cow::Owned(v)
            }
            Kept::Asked(f) => {
                let mut v = f.2(n).unwrap_or_default();
                v.truncate(n);
                Cow::Owned(v)
            }
        }
    }
    pub fn len(&self) -> usize {
        match &self.0 {
            Kept::Bytes(b) => (**b).as_ref().len(),
            Kept::Disk(f) => f.1 as usize,
            Kept::Asked(f) => f.1 as usize,
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    fn key(&self) -> u64 {
        use std::hash::{Hash, Hasher};
        let mut h = crate::hash::Quick::default();
        match &self.0 {
            Kept::Bytes(b) => {
                // A few pieces are enough: equality is checked afterwards
                let b = (**b).as_ref();
                b.len().hash(&mut h);
                (0..64).for_each(|i| h.write(&b[(b.len() / 64 * i).min(b.len())..][..64.min(b.len() - b.len() / 64 * i)]))
            }
            Kept::Disk(f) => f.hash(&mut h),
            Kept::Asked(f) => (&f.0, f.1).hash(&mut h),
        }
        h.finish()
    }
    fn same(&self, o: &Data) -> bool {
        match (&self.0, &o.0) {
            (Kept::Bytes(a), Kept::Bytes(b)) => {
                let (a, b) = ((**a).as_ref(), (**b).as_ref());
                std::ptr::eq(a, b) || a == b
            }
            (Kept::Disk(a), Kept::Disk(b)) => a == b,
            (Kept::Asked(a), Kept::Asked(b)) => (&a.0, a.1) == (&b.0, b.1),
            _ => false,
        }
    }
}
impl From<Vec<u8>> for Data {
    fn from(d: Vec<u8>) -> Data {
        Data::new(d)
    }
}
impl From<Arc<[u8]>> for Data {
    fn from(d: Arc<[u8]>) -> Data {
        Data::new(d)
    }
}

/// Premultiplied RGBA pixels.
pub struct Pixels {
    pub w: u32,
    pub h: u32,
    px: Vec<u8>,
    opaque: bool,
}
impl Pixels {
    pub fn new(w: u32, h: u32, px: Vec<u8>) -> Pixels {
        let opaque = px.as_chunks::<4>().0.iter().all(|p| p[3] == 255);
        Pixels { w, h, px, opaque }
    }
    /// Pixels known to have no transparency at all.
    pub fn solid(w: u32, h: u32, px: Vec<u8>) -> Pixels {
        Pixels { w, h, px, opaque: true }
    }
    #[inline]
    pub fn px(&self) -> &[u8] {
        &self.px
    }
    pub fn opaque(&self) -> bool {
        self.opaque
    }
    /// The image at another size, each pixel smoothed between its four neighbours.
    fn stretched(&self, w: u32, h: u32) -> Pixels {
        let axis = |n: u32, of: u32| -> Vec<(usize, usize, f32)> {
            (0..n)
                .map(|i| {
                    let u = (i as f32 + 0.5) * of as f32 / n as f32 - 0.5;
                    let c = |v: f32| v.clamp(0.0, (of - 1) as f32) as usize;
                    (c(u.floor()), c(u.floor() + 1.0), u - u.floor())
                })
                .collect()
        };
        let (xs, ys) = (axis(w, self.w), axis(h, self.h));
        let from = self.px.as_chunks::<4>().0;
        let mut px = Vec::with_capacity(w as usize * h as usize * 4);
        for &(y0, y1, ty) in &ys {
            let row = |y: usize| &from[y * self.w as usize..][..self.w as usize];
            let (a, b) = (row(y0), row(y1));
            for &(x0, x1, tx) in &xs {
                px.extend(crate::tile::smooth(a[x0], a[x1], b[x0], b[x1], tx, ty))
            }
        }
        Pixels { w, h, px, opaque: self.opaque }
    }
    /// Half of the image.
    fn half(&self) -> Pixels {
        let (w, h) = ((self.w / 2).max(1), (self.h / 2).max(1));
        let mut px = vec![0u8; w as usize * h as usize * 4];
        let from = &self.px;
        if self.w % 2 == 0 && self.h % 2 == 0 {
            // The common case: the average of four pixels
            let row = self.w as usize * 4;
            for (o, s) in px.chunks_exact_mut(w as usize * 4).zip(from.chunks_exact(row * 2)) {
                let (a, b) = s.split_at(row);
                for ((o, a), b) in o.as_chunks_mut::<4>().0.iter_mut().zip(a.as_chunks::<8>().0).zip(b.as_chunks::<8>().0) {
                    *o = std::array::from_fn(|c| ((a[c] as u32 + a[c + 4] as u32 + b[c] as u32 + b[c + 4] as u32) / 4) as u8)
                }
            }
            return Pixels { w, h, px, opaque: self.opaque };
        }
        for y in 0..h {
            for x in 0..w {
                // A box filter; odd sizes weigh three pixels
                let (xs, ys) = (span(x, self.w, w), span(y, self.h, h));
                let mut s = [0u32; 4];
                let mut tw = 0;
                for &(yy, wy) in &ys {
                    for &(xx, wx) in &xs {
                        let k = wy * wx;
                        if k == 0 {
                            continue;
                        }
                        tw += k;
                        let i = (yy as usize * self.w as usize + xx as usize) * 4;
                        for c in 0..4 {
                            s[c] += from[i + c] as u32 * k
                        }
                    }
                }
                let i = (y as usize * w as usize + x as usize) * 4;
                for c in 0..4 {
                    px[i + c] = (s[c] / tw) as u8
                }
            }
        }
        Pixels { w, h, px, opaque: self.opaque }
    }
}
fn span(x: u32, s: u32, d: u32) -> [(u32, u32); 3] {
    if s == 1 {
        [(0, 1), (0, 0), (0, 0)]
    } else if s % 2 == 0 || d == 0 {
        [(x * 2, 1), (x * 2 + 1, 1), (0, 0)]
    } else {
        [(x * 2, 1), (x * 2 + 1, 2), ((x * 2 + 2).min(s - 1), 1)]
    }
}
fn at(n: u32, l: usize) -> u32 {
    n.div_ceil(1 << l)
}
/// Level to read for a drawing of `sx` × `sy` pixels per texel: the smallest halving that stays at least
/// as large as the drawing in both directions. An odd size is rounded up, as in Chromium.
pub fn level(w: u32, h: u32, sx: f32, sy: f32) -> usize {
    let want = |n: u32, s: f32| (n as f32 * s).round().max(1.0);
    let (tw, th) = (want(w, sx), want(h, sy));
    if !(tw * 2.0 <= w as f32 + 1.0 && th * 2.0 <= h as f32 + 1.0) {
        return 0;
    }
    let l = (1..16).take_while(|&l| at(w, l) as f32 >= tw && at(h, l) as f32 >= th).last().unwrap_or(0).min(top(w, h));
    if (at(w, l), at(h, l)) == (w, h) { 0 } else { l }
}
/// Last useful level.
fn top(w: u32, h: u32) -> usize {
    (32 - w.max(h).leading_zeros() as usize).min(15)
}
/// Halvings to take before reaching level `l`, which keeps more details than it when the division does not come out even.
fn halves(w: u32, h: u32, l: usize) -> usize {
    let s = (at(w, l) as f32 / w as f32 * (at(h, l) as f32 / h as f32)).sqrt();
    (-s.log2_()).floor().max(0.0) as usize
}
/// Levels `from` and beyond of a whole image.
pub fn levels(full: &Arc<Pixels>, from: usize) -> Vec<(usize, Arc<Pixels>)> {
    levels_of(full, 0, (full.w, full.h), from)
}
/// The same for an image `fw` × `fh` already halved `k` times.
fn levels_of(m: &Arc<Pixels>, mut k: usize, (fw, fh): (u32, u32), from: usize) -> Vec<(usize, Arc<Pixels>)> {
    let mut m = m.clone();
    let mut o = vec![];
    for l in from..=top(fw, fh) {
        let (w, h) = (at(fw, l), at(fh, l));
        let n = halves(fw, fh, l);
        while k < n {
            if (m.w, m.h) != (1, 1) {
                m = Arc::new(m.half())
            }
            k += 1
        }
        o.push((l, if (m.w, m.h) == (w, h) { m.clone() } else { Arc::new(m.stretched(w, h)) }))
    }
    o
}

/// Photo of a document: the same for all the pages and threads that show it.
pub struct Photo {
    pub w: u32,
    pub h: u32,
    id: u64,
    key: u64,
    file: Data,
    /// Held during decoding: a second requester waits for the result of the first
    busy: Mutex<()>,
}
struct Slot {
    px: Arc<Pixels>,
    used: u64,
}
#[derive(Default)]
struct Cache {
    map: HashMap<(u64, usize), Slot>,
    bytes: usize,
}
static CACHE: Mutex<Option<Cache>> = Mutex::new(None);
static BUDGET: AtomicUsize = AtomicUsize::new(256 << 20);
/// What all the open photos would weigh, whole
static TOTAL: AtomicU64 = AtomicU64::new(0);
static CLOCK: AtomicU64 = AtomicU64::new(1);
/// Beyond this size, pixels leave before all the small ones
const LARGE: usize = 512 << 10;

/// A level of this size is kept as soon as a photo is decoded
const SMALL: usize = 64 << 10;

/// Bytes of decoded photos kept at most by the whole program (256 MB at first).
/// A drawing in progress always keeps its own.
pub fn set_photo_budget(n: usize) {
    BUDGET.store(n, Relaxed);
    with(|c| c.trim())
}
/// Bytes of decoded photos kept right now.
pub fn photo_bytes() -> usize {
    with(|c| c.bytes)
}
fn with<T>(f: impl FnOnce(&mut Cache) -> T) -> T {
    f(CACHE.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_default())
}
fn size(p: &Pixels) -> usize {
    p.px.len() + 64
}
impl Cache {
    fn get(&mut self, k: (u64, usize)) -> Option<Arc<Pixels>> {
        let s = self.map.get_mut(&k)?;
        s.used = CLOCK.fetch_add(1, Relaxed);
        Some(s.px.clone())
    }
    fn put(&mut self, k: (u64, usize), px: Arc<Pixels>, used: u64) {
        self.bytes += size(&px);
        if let Some(o) = self.map.insert(k, Slot { px, used }) {
            self.bytes -= size(&o.px)
        }
    }
    /// Above the budget, gives back the oldest pixels down to three quarters: the large ones, then the small ones.
    fn trim(&mut self) {
        let max = BUDGET.load(Relaxed);
        if self.bytes <= max {
            return;
        }
        let mut v: Vec<(bool, u64, (u64, usize))> = self.map.iter().map(|(k, s)| (size(&s.px) < LARGE, s.used, *k)).collect();
        v.sort_unstable();
        for (_, _, k) in v {
            if self.bytes <= max / 4 * 3 {
                break;
            }
            if let Some(s) = self.map.remove(&k) {
                self.bytes -= size(&s.px)
            }
        }
    }
}

/// Decodings in progress: no more than one per core, even when several pages ask for some.
struct Gate(Mutex<usize>, Condvar);
struct Pass(&'static Gate);
fn enter() -> Pass {
    static GATE: OnceLock<Gate> = OnceLock::new();
    let g = GATE.get_or_init(|| Gate(Mutex::new(cores()), Condvar::new()));
    let mut n = g.1.wait_while(g.0.lock().unwrap(), |n| *n == 0).unwrap();
    *n -= 1;
    Pass(g)
}
impl Drop for Pass {
    fn drop(&mut self) {
        *self.0.0.lock().unwrap() += 1;
        self.0.1.notify_one()
    }
}
fn cores() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get()).min(8)
}

static OPEN: Mutex<Option<HashMap<u64, Vec<Weak<Photo>>>>> = Mutex::new(None);
impl Photo {
    /// `w` × `h`: size read in the file, rotation included.
    pub fn open(file: Data, w: u32, h: u32) -> Arc<Photo> {
        static ID: AtomicU64 = AtomicU64::new(1);
        let key = file.key();
        // The candidates are compared outside the lock: the last handle of a photo can be dropped here
        let known: Vec<Arc<Photo>> = {
            let o = OPEN.lock().unwrap();
            o.as_ref().and_then(|o| o.get(&key)).map(|v| v.iter().filter_map(Weak::upgrade).collect()).unwrap_or_default()
        };
        if let Some(p) = known.into_iter().find(|p| (p.w, p.h) == (w, h) && p.file.same(&file)) {
            return p;
        }
        TOTAL.fetch_add(w as u64 * h as u64 * 4, Relaxed);
        let p = Arc::new(Photo { w, h, id: ID.fetch_add(1, Relaxed), key, file, busy: Mutex::new(()) });
        OPEN.lock().unwrap().get_or_insert_default().entry(key).or_default().push(Arc::downgrade(&p));
        p
    }
    pub fn has(&self, l: usize) -> bool {
        with(|c| c.map.contains_key(&(self.id, l)))
    }
    /// Pixels of level `l`, decoded if needed.
    pub fn at(&self, l: usize) -> Arc<Pixels> {
        if let Some(p) = with(|c| c.get((self.id, l))) {
            return p;
        }
        let _one = self.busy.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(p) = with(|c| c.get((self.id, l))) {
            return p;
        }
        // The other small levels cost almost nothing: zooming out, or in a little, will not decode again
        let first = (1..l).find(|&l| at(self.w, l) as usize * at(self.h, l) as usize * 4 <= SMALL).unwrap_or(l);
        let now = CLOCK.fetch_add(1, Relaxed);
        let full = with(|c| c.get((self.id, 0)));
        // Too many photos to keep them whole: this one is decoded directly small, if it allows it
        let half = halves(self.w, self.h, first).min(3).min(self.w.trailing_zeros().min(self.h.trailing_zeros()) as usize);
        if full.is_none() && half > 0 && TOTAL.load(Relaxed) > BUDGET.load(Relaxed) as u64 / 2 && self.file.head(3)[..] == [0xff, 0xd8, 0xff] {
            let p = {
                let _pass = enter();
                crate::res::reduced(&self.file.bytes(), half as u32).filter(|p| (p.w, p.h) == (self.w >> half, self.h >> half))
            };
            if let Some(p) = p {
                let v = levels_of(&Arc::new(p), half, (self.w, self.h), first);
                let r = v[l - first].1.clone();
                with(|c| {
                    for (i, (_, p)) in v.into_iter().enumerate() {
                        c.put((self.id, first + i), p, now)
                    }
                    c.trim()
                });
                return r;
            }
        }
        let (full, new) = match full {
            Some(p) => (p, false),
            None => {
                let _pass = enter();
                let p = crate::res::decode(&self.file.bytes()).filter(|p| (p.w, p.h) == (self.w, self.h));
                (Arc::new(p.unwrap_or_else(|| Pixels::new(self.w, self.h, vec![0; self.w as usize * self.h as usize * 4]))), true)
            }
        };
        if l == 0 {
            with(|c| {
                c.put((self.id, 0), full.clone(), now);
                c.trim()
            });
            return full;
        }
        let v = levels(&full, first);
        let r = v[l - first].1.clone();
        with(|c| {
            for (i, (_, p)) in v.into_iter().enumerate() {
                c.put((self.id, first + i), p, now)
            }
            // The whole image was only used for reduction: kept only if there is room left
            if new && c.bytes + size(&full) <= BUDGET.load(Relaxed) / 2 {
                c.put((self.id, 0), full, 0)
            }
            c.trim()
        });
        r
    }
    /// Prepares several photos at once, one per core, each at its level.
    pub fn warm(v: &[(Arc<Photo>, usize)]) {
        let n = cores().min(v.len());
        if n < 2 {
            return;
        }
        let next = AtomicUsize::new(0);
        std::thread::scope(|s| {
            for _ in 0..n {
                s.spawn(|| while let Some((p, l)) = v.get(next.fetch_add(1, Relaxed)) {
                    p.at(*l);
                });
            }
        })
    }
}
impl Drop for Photo {
    fn drop(&mut self) {
        TOTAL.fetch_sub(self.w as u64 * self.h as u64 * 4, Relaxed);
        with(|c| {
            for l in 0..16 {
                if let Some(s) = c.map.remove(&(self.id, l)) {
                    c.bytes -= size(&s.px)
                }
            }
        });
        if let Some(o) = OPEN.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            if let Some(v) = o.get_mut(&self.key) {
                v.retain(|w| w.strong_count() > 0);
                if v.is_empty() {
                    o.remove(&self.key);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn png(w: u32, h: u32, k: u8) -> Vec<u8> {
        let px: Vec<u8> = (0..w * h).flat_map(|i| [(i % 251) as u8, (i / w) as u8, k, 255]).collect();
        let mut o = std::io::Cursor::new(vec![]);
        image::write_buffer_with_format(&mut o, &px, w, h, image::ColorType::Rgba8, image::ImageFormat::Png).unwrap();
        o.into_inner()
    }
    /// The photos of the `KALKA_JPEG` folder, reduced at once or decoded whole then reduced: the same but for a trifle.
    #[test]
    fn reduced_photos_match_the_full_ones() {
        let mut o = vec![];
        let px: Vec<u8> = (0..320u32 * 240).flat_map(|i| { let (x, y) = ((i % 320) as f32, (i / 320) as f32); [((x / 9.0).sin_() * 90.0 + 128.0) as u8, (y * 0.9) as u8, ((x + y) / 7.0).cos_().mul_add(60.0, 120.0) as u8] }).collect();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut o, 90).encode(&px, 320, 240, image::ExtendedColorType::Rgb8).unwrap();
        let mut v = vec![("gradient".to_string(), o)];
        if let Ok(d) = std::env::var("KALKA_JPEG") {
            v.extend(std::fs::read_dir(d).unwrap().map(|f| f.unwrap().path()).map(|p| (p.display().to_string(), std::fs::read(p).unwrap())))
        }
        for (n, d) in v {
            let full = crate::res::decode(&d).unwrap();
            let mut m = full.half();
            for s in 1..=3 {
                let Some(p) = crate::res::reduced(&d, s) else {
                    println!("{n} {s}: whole decoder");
                    assert!(n != "gradient");
                    break
                };
                assert_eq!((p.w, p.h), (m.w, m.h), "{n}");
                let gap = p.px.iter().zip(&m.px).map(|(a, b)| a.abs_diff(*b) as u64);
                let (sum, top) = gap.fold((0, 0), |(s, t), g| (s + g, g.max(t)));
                let mean = sum as f64 / p.px.len() as f64;
                let bias = p.px.iter().zip(&m.px).map(|(a, b)| *a as i64 - *b as i64).sum::<i64>() as f64 / p.px.len() as f64;
                println!("{n} {s}: mean difference {mean:.3}, bias {bias:.3}, at most {top}");
                assert!(mean < 1.0, "{n} {s} {mean}");
                m = m.half()
            }
        }
    }
    /// A single test: the budget is common to the whole program.
    #[test]
    fn photos_share_their_pixels_and_keep_to_the_budget() {
        set_photo_budget(8 << 20);
        let f = png(1000, 700, 1);
        let a = Photo::open(f.clone().into(), 1000, 700);
        let b = Photo::open(Arc::<[u8]>::from(f.clone()).into(), 1000, 700);
        assert!(Arc::ptr_eq(&a, &b));
        assert!(!Arc::ptr_eq(&a, &Photo::open(png(1000, 700, 2).into(), 1000, 700)));
        let small = a.at(2);
        assert_eq!((small.w, small.h), (250, 175));
        assert!(a.has(5) && !a.has(1));
        let v: Vec<_> = (3..20).map(|k| Photo::open(png(1000, 700, k).into(), 1000, 700)).collect();
        for p in &v {
            p.at(0);
            assert!(photo_bytes() <= 8 << 20);
        }
        assert!(a.has(2), "the small levels go last");
        assert!(!v[0].has(0) && v[16].has(0));
        // Read again after being given back: the same pixels
        assert_eq!(v[0].at(0).px()[..8], [0, 0, 3, 255, 1, 0, 3, 255]);
        drop((a, b, v, small));
        assert_eq!(photo_bytes(), 0);
        assert!(OPEN.lock().unwrap().as_ref().unwrap().is_empty());
        set_photo_budget(256 << 20)
    }
}
