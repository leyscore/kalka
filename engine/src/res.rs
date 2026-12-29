//! Resources: addresses, file reading, decoded images.
use image::{ImageDecoder, ImageFormat};
use std::cell::RefCell;
use crate::hash::HashMap;
use crate::photos::{levels, Data, Photo, Pixels};
use std::rc::Rc;
use std::sync::Arc;

/// Makes an address absolute from a base.
pub fn join(base: &str, u: &str) -> String {
    let u = u.trim();
    if u.is_empty() {
        return base.split('#').next().unwrap_or("").to_string();
    }
    let sch = u.find(':').filter(|&i| i > 1 && u[..i].chars().all(|c| c.is_ascii_alphanumeric() || "+-.".contains(c)));
    if sch.is_some() || base.is_empty() {
        return u.to_string();
    }
    let b = base.split(['?', '#']).next().unwrap_or("");
    if u.starts_with('#') {
        return format!("{}{u}", base.split('#').next().unwrap_or(""));
    }
    let after = b.find("://").map(|i| i + 3).unwrap_or(0);
    let root = b[after..].find('/').map(|i| i + after).unwrap_or(b.len());
    if let Some(r) = u.strip_prefix("//") {
        return format!("{}{r}", &b[..after]);
    }
    if u.starts_with('?') {
        return format!("{b}{u}");
    }
    let (p, tail) = match u.find(['?', '#']) {
        Some(i) => (&u[..i], &u[i..]),
        None => (u, ""),
    };
    let full = if p.starts_with('/') { p.to_string() } else { format!("{}{p}", &b[root..b.rfind('/').map(|i| i + 1).unwrap_or(b.len()).max(root)]) };
    let mut out: Vec<&str> = vec![];
    let segs: Vec<&str> = full.split('/').collect();
    let n = segs.len();
    for (i, s) in segs.iter().enumerate() {
        match *s {
            "." => {
                if i == n - 1 {
                    out.push("")
                }
            }
            ".." => {
                if out.len() > 1 {
                    out.pop();
                }
                if i == n - 1 {
                    out.push("")
                }
            }
            s => out.push(s),
        }
    }
    let mut s = out.join("/");
    if !s.starts_with('/') {
        s.insert(0, '/')
    }
    format!("{}{s}{tail}", &b[..root])
}

pub fn pct_decode(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let mut o = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() + 0 {
            if let Some(v) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) {
                o.push(v);
                i += 3;
                continue;
            }
        }
        o.push(b[i]);
        i += 1
    }
    o
}

/// Content and type of a "data:" address.
fn inline(r: &str) -> Option<(Vec<u8>, String)> {
    {
        let (h, d) = r.split_once(',')?;
        let mime = h.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
        let raw = pct_decode(d);
        let data = if h.to_ascii_lowercase().trim_end().ends_with(";base64") {
            use base64::Engine;
            let c: Vec<u8> = raw.into_iter().filter(|c| !c.is_ascii_whitespace() && *c != b'=').collect();
            base64::engine::general_purpose::GeneralPurpose::new(
                &base64::alphabet::STANDARD,
                base64::engine::GeneralPurposeConfig::new().with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent).with_decode_allow_trailing_bits(true),
            )
            .decode(c)
            .ok()?
        } else {
            raw
        };
        Some((data, mime))
    }
}
/// Reads a file from the disk: for the command line only.
pub fn read_file(url: &str) -> Option<Vec<u8>> {
    let p = url.split(['?', '#']).next()?.strip_prefix("file://")?;
    let p = String::from_utf8(pct_decode(p)).ok()?;
    #[cfg(windows)]
    let p = p.trim_start_matches('/').to_string();
    std::fs::read(&p).ok()
}
/// Type announced by the extension of an address.
fn mime_of(url: &str) -> &'static str {
    let p = url.split(['?', '#']).next().unwrap_or("");
    match p.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "svg" => "image/svg+xml",
        "xht" | "xhtml" => "application/xhtml+xml",
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "txt" => "text/plain",
        _ => "",
    }
}

/// Image in pixels, ready to draw at any size.
pub struct Bitmap {
    pub w: u32,
    pub h: u32,
    from: From,
}
enum From {
    /// Drawn by the engine, or too small to wait; with its reduced levels already requested
    Own(Arc<Pixels>, RefCell<Vec<(usize, Arc<Pixels>)>>),
    File(Arc<Photo>),
}
impl Bitmap {
    pub fn new(w: u32, h: u32, px: Vec<u8>) -> Bitmap {
        Pixels::new(w, h, px).into()
    }
    /// The file, when it is decoded on demand.
    pub fn photo(&self) -> Option<&Arc<Photo>> {
        match &self.from {
            From::File(p) => Some(p),
            _ => None,
        }
    }
    /// The whole image.
    pub fn full(&self) -> Arc<Pixels> {
        match &self.from {
            From::Own(p, _) => p.clone(),
            From::File(p) => p.at(0),
        }
    }
    /// Image to read for a letter: as many whole halvings as the scale asks for.
    pub fn fit_glyph(&self, s: f32) -> Arc<Pixels> {
        use crate::maths::Maths;
        self.level(((-s.log2_()).floor().max(0.0) as usize).min((31 - self.w.min(self.h).max(1).leading_zeros()) as usize))
    }
    /// Image to read for a drawing of `sx` × `sy` pixels per texel.
    pub fn fit(&self, sx: f32, sy: f32) -> Arc<Pixels> {
        self.level(crate::photos::level(self.w, self.h, sx, sy))
    }
    fn level(&self, l: usize) -> Arc<Pixels> {
        match &self.from {
            From::File(p) => p.at(l),
            From::Own(p, _) if l == 0 => p.clone(),
            From::Own(p, v) => {
                let mut v = v.borrow_mut();
                if !v.iter().any(|x| x.0 == l) {
                    *v = levels(p, l)
                }
                v.iter().find(|x| x.0 == l).unwrap().1.clone()
            }
        }
    }
}
impl std::convert::From<Pixels> for Bitmap {
    fn from(p: Pixels) -> Bitmap {
        Bitmap { w: p.w, h: p.h, from: From::Own(Arc::new(p), RefCell::default()) }
    }
}

pub enum Image {
    Bitmap(Rc<Bitmap>),
    Svg(Rc<crate::svg::Doc>),
}

/// Rotation written in the image (EXIF).
fn exif(d: &[u8], f: Option<ImageFormat>) -> u8 {
    let t = match f {
        Some(ImageFormat::Jpeg) => d.windows(6).take(65536).position(|w| w == b"Exif\0\0").map(|p| &d[p + 6..]),
        // Chunks: size, name, content (and checksum)
        Some(ImageFormat::Png) => {
            let mut i = 8;
            loop {
                let Some(h) = d.get(i..i + 8) else { break None };
                // After the pixels, it is ignored
                if &h[4..] == b"IDAT" {
                    break None;
                }
                if &h[4..] == b"eXIf" {
                    break Some(&d[i + 8..]);
                }
                i += 12 + u32::from_be_bytes([h[0], h[1], h[2], h[3]]) as usize
            }
        }
        Some(ImageFormat::WebP) => {
            let mut i = 12;
            loop {
                let Some(h) = d.get(i..i + 8) else { break None };
                if &h[..4] == b"EXIF" {
                    let t = &d[i + 8..];
                    break Some(t.strip_prefix(b"Exif\0\0").unwrap_or(t));
                }
                let n = u32::from_le_bytes([h[4], h[5], h[6], h[7]]) as usize;
                i += 8 + n + n % 2
            }
        }
        _ => None,
    };
    let Some(t) = t else { return 1 };
    if t.len() < 14 {
        return 1;
    }
    let le = t[0] == b'I';
    let r16 = |i: usize| t.get(i..i + 2).map(|b| if le { u16::from_le_bytes([b[0], b[1]]) } else { u16::from_be_bytes([b[0], b[1]]) }).unwrap_or(0);
    let r32 = |i: usize| t.get(i..i + 4).map(|b| if le { u32::from_le_bytes([b[0], b[1], b[2], b[3]]) } else { u32::from_be_bytes([b[0], b[1], b[2], b[3]]) }).unwrap_or(0);
    let o = r32(4) as usize;
    for k in 0..r16(o) as usize {
        let e = o + 2 + k * 12;
        if r16(e) == 0x112 {
            return r16(e + 8) as u8;
        }
    }
    1
}

pub fn premul(px: &mut [u8]) {
    for p in px.chunks_exact_mut(4) {
        let a = p[3] as u32;
        if a < 255 {
            for c in &mut p[..3] {
                let v = *c as u32 * a + 128;
                *c = ((v + (v >> 8)) >> 8) as u8
            }
        }
    }
}

/// Colour JPEG, the case of photos: decoded straight to its final form, twice as fast.
fn photo(d: &[u8]) -> Option<Pixels> {
    use zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};
    let o = DecoderOptions::default().set_strict_mode(false).set_max_width(usize::MAX).set_max_height(usize::MAX).jpeg_set_out_colorspace(ColorSpace::RGBA);
    let mut j = zune_jpeg::JpegDecoder::new_with_options(ZCursor::new(d), o);
    j.decode_headers().ok()?;
    if j.input_colorspace()? != ColorSpace::YCbCr {
        return None;
    }
    let (w, h) = j.dimensions()?;
    let mut px = j.decode().ok().filter(|p| p.len() == w * h * 4)?;
    if let Some(p) = j.icc_profile() {
        crate::icc::apply(&p, &mut px)
    }
    Some(Pixels::solid(w as u32, h as u32, px))
}
/// A JPEG decoded directly with its sides divided by 2^`s`.
pub fn reduced(d: &[u8], s: u32) -> Option<Pixels> {
    let (w, h, mut px, icc) = crate::jpeg::small(d, s)?;
    if let Some(p) = icc {
        crate::icc::apply(&p, &mut px)
    }
    let turn = exif(d, Some(ImageFormat::Jpeg));
    if turn <= 1 {
        return Some(Pixels::solid(w, h, px));
    }
    let i = turned(image::RgbaImage::from_raw(w, h, px)?.into(), turn).into_rgba8();
    Some(Pixels::solid(i.width(), i.height(), i.into_raw()))
}
fn turned(i: image::DynamicImage, turn: u8) -> image::DynamicImage {
    match turn {
        2 => i.fliph(),
        3 => i.rotate180(),
        4 => i.flipv(),
        5 => i.rotate90().fliph(),
        6 => i.rotate90(),
        7 => i.rotate270().fliph(),
        8 => i.rotate270(),
        _ => i,
    }
}
pub fn decode(d: &[u8]) -> Option<Pixels> {
    if crate::avif::is_avif(d) {
        return crate::avif::decode(d);
    }
    let r = image::ImageReader::new(std::io::Cursor::new(d)).with_guessed_format().ok()?;
    let turn = exif(d, r.format());
    if turn <= 1 && r.format() == Some(ImageFormat::Jpeg) && let Some(p) = photo(d) {
        return Some(p);
    }
    let mut r = r.into_decoder().ok()?;
    let icc = r.icc_profile().ok().flatten();
    let mut i = image::DynamicImage::from_decoder(r).ok()?;
    i = turned(i, turn);
    let i = i.into_rgba8();
    let (w, h) = i.dimensions();
    let mut px = i.into_raw();
    if let Some(p) = icc {
        crate::icc::apply(&p, &mut px)
    } else if d.starts_with(b"\x89PNG") {
        crate::icc::png(d, &mut px);
    }
    premul(&mut px);
    Some(Pixels::new(w, h, px))
}
/// Image of which only the size is read; the pixels wait for the first drawing.
fn later(d: Data) -> Option<Bitmap> {
    let size = |d: &[u8]| {
        if crate::avif::is_avif(d) {
            return crate::avif::size(d);
        }
        let r = image::ImageReader::new(std::io::Cursor::new(d)).with_guessed_format().ok()?;
        let turned = exif(d, r.format()) >= 5;
        let (w, h) = r.into_dimensions().ok()?;
        Some(if turned { (h, w) } else { (w, h) })
    };
    // The size and rotation of a JPEG are at the beginning
    let head = d.head(1 << 18);
    let early = if head.starts_with(&[0xff, 0xd8]) { size(&head) } else { None };
    let (w, h) = early.or_else(|| size(&d.bytes()))?;
    // When small, it costs less to decode than to keep
    if d.len() < 8192 && w as u64 * h as u64 <= 128 * 128 {
        return Some(decode(&d.bytes())?.into());
    }
    Some(Bitmap { w, h, from: From::File(Photo::open(d, w, h)) })
}

/// Gives the content of an address. The engine reads nothing by itself.
pub type Loader = Box<dyn Fn(&str) -> Option<Data>>;

pub struct Res {
    pub images: RefCell<HashMap<String, Option<Rc<Image>>>>,
    load: Loader,
    /// Fonts already open, by address
    fonts: RefCell<HashMap<String, std::sync::Arc<Vec<u8>>>>,
    /// Contents received later
    given: RefCell<HashMap<String, Data>>,
    /// Addresses requested without an answer
    pub missing: RefCell<Vec<String>>,
    /// Moves forward at each content received
    pub version: std::cell::Cell<u64>,
    /// Only data: addresses answer
    pub shut: std::cell::Cell<bool>,
}
impl Res {
    pub fn new(load: Loader) -> Res {
        Res { images: RefCell::default(), load, fonts: RefCell::default(), given: RefCell::default(), missing: RefCell::default(), version: Default::default(), shut: Default::default() }
    }
    pub fn give(&self, url: &str, d: Data) {
        let same = |u: &str| u.trim_end_matches('\0').split('#').next() == url.split('#').next();
        self.images.borrow_mut().retain(|u, _| !same(u));
        self.fonts.borrow_mut().retain(|u, _| !same(u));
        self.version.set(self.version.get() + 1);
        self.given.borrow_mut().insert(url.split('#').next().unwrap().into(), d);
    }
    pub fn has(&self, url: &str) -> bool {
        self.given.borrow().contains_key(url.split('#').next().unwrap())
    }
    fn miss(&self, u: &str) {
        let mut m = self.missing.borrow_mut();
        if !m.iter().any(|x| x == u) {
            m.push(u.into())
        }
    }
    /// Forgets the images and fonts that no page uses any more.
    pub fn sweep(&self) {
        self.images.borrow_mut().retain(|_, i| i.as_ref().is_some_and(|i| Rc::strong_count(i) > 1));
        self.fonts.borrow_mut().retain(|_, f| std::sync::Arc::strong_count(f) > 1)
    }
    /// Font ready to read, opened only once per address.
    pub fn font(&self, url: &str) -> Option<std::sync::Arc<Vec<u8>>> {
        if let Some(f) = self.fonts.borrow().get(url) {
            return Some(f.clone());
        }
        let f = crate::fonts::unpack(self.fetch(url)?.0)?;
        self.fonts.borrow_mut().insert(url.into(), f.clone());
        Some(f)
    }
    pub fn fetch(&self, url: &str) -> Option<(Vec<u8>, String)> {
        self.data(url).map(|(d, m)| (d.bytes().into_owned(), m))
    }
    fn data(&self, url: &str) -> Option<(Data, String)> {
        if let Some(r) = url.strip_prefix("data:") {
            return inline(r).map(|(d, m)| (d.into(), m));
        }
        if self.shut.get() {
            return None;
        }
        let u = url.split('#').next().unwrap();
        let g = self.given.borrow().get(u).cloned();
        match g.or_else(|| (self.load)(u)) {
            Some(d) => Some((d, mime_of(u).into())),
            None => {
                self.miss(u);
                None
            }
        }
    }
    /// Are there at least two photos to decode on demand?
    pub fn photos(&self) -> bool {
        self.images.borrow().values().filter(|i| matches!(i.as_deref(), Some(Image::Bitmap(b)) if b.photo().is_some())).nth(1).is_some()
    }
    pub fn image(&self, url: &str) -> Option<Rc<Image>> {
        if self.shut.get() && !url.starts_with("data:") {
            return None;
        }
        if let Some(i) = self.images.borrow().get(url) {
            if i.is_none() && !url.starts_with("data:") && !self.has(url) {
                self.miss(url.split('#').next().unwrap())
            }
            return i.clone();
        }
        if let Some(u) = url.strip_suffix('\0') {
            let mut r = self.image(u);
            if let Some(Image::Svg(s)) = r.as_deref() {
                if let Some(d) = s.night() {
                    r = Some(Rc::new(Image::Svg(Rc::new(d))))
                }
            }
            // An image that has not arrived yet will be requested again
            if r.is_some() {
                self.images.borrow_mut().insert(url.into(), r.clone());
            }
            return r;
        }
        // Cuts the loops of SVG images that refer to themselves
        self.images.borrow_mut().insert(url.into(), None);
        let r = self.data(url).and_then(|(d, mime)| {
            let head = d.head(1024);
            let txt = String::from_utf8_lossy(&head);
            if mime == "image/svg+xml" || (mime.is_empty() && txt.contains("<svg")) {
                crate::svg::Doc::load(&String::from_utf8_lossy(&d.bytes()), url).map(|s| Rc::new(Image::Svg(Rc::new(s))))
            } else {
                later(d).map(|b| Rc::new(Image::Bitmap(Rc::new(b))))
            }
        });
        self.images.borrow_mut().insert(url.into(), r.clone());
        r
    }
}

/// Address of an SVG image seen by an element in dark theme: marked with a null character, it has its own version.
pub fn themed(url: &str, dark: bool) -> std::borrow::Cow<'_, str> {
    if dark && !url.contains('#') && (url.starts_with("data:image/svg") || url.split('?').next().unwrap().ends_with(".svg")) {
        format!("{url}\0").into()
    } else {
        url.into()
    }
}
