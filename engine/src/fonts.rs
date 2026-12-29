//! Fonts: lookup, choice, metrics and text shaping.
use crate::maths::Maths;
use crate::css::{no_ws, split_comma, tokenize, T};
use crate::style::*;
use harfrust::{Buffer, Direction, Feature, Font, Script, ShapeOptions, ShaperFont, Tag};
use skrifa::instance::{LocationRef, NormalizedCoord, Size as FSize};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::raw::TableProvider;
use skrifa::string::StringId;
use skrifa::{FontRef, GlyphId, MetadataProvider};
use std::cell::{Cell, OnceCell, RefCell};
use crate::hash::HashMap;
use std::rc::Rc;
use std::sync::{Arc, Mutex, OnceLock, Weak};

/// A font file at a given variation position.
pub struct Face {
    /// Bytes of a web font, kept as long as the font is used
    own: Own,
    pub id: usize,
    pub fref: FontRef<'static>,
    pub font: Font,
    pub coords: Vec<NormalizedCoord>,
    pub upem: f32,
    /// Ascent, descent, line gap, x-height, cap height (in ems)
    pub m: [f32; 5],
    /// Ascent and descent brought to one em
    pub em: (f32, f32),
    pub ul: (f32, f32),
    pub st: (f32, f32),
    pub bitmap: bool,
    /// Average width and maximum x, in ems
    pub avg: Option<f32>,
    pub xmax: Option<f32>,
    pub color: bool,
    pub palette: Option<(u16, Vec<(u16, [f32; 4])>)>,
    pub smcp: OnceCell<Vec<[u8; 4]>>,
    outlines: RefCell<HashMap<u32, Rc<Vec<Seg>>>>,
    advs: RefCell<HashMap<u32, f32>>,
    gids: RefCell<HashMap<u32, Option<u32>>>,
    /// The same for the first letters, 0 if absent, u32::MAX if not looked up yet
    low: Vec<Cell<u32>>,
    /// Shaping plans already built (script, direction, language, features)
    plans: RefCell<Vec<harfrust::ShapePlan>>,
}

/// Outline of a glyph, y pointing down, in ems.
#[derive(Clone, Copy, Debug)]
pub enum Seg {
    M(f32, f32),
    L(f32, f32),
    Q(f32, f32, f32, f32),
    C(f32, f32, f32, f32, f32, f32),
    /// Ellipse arc: corner where its tangents cross, weight, end point
    K(f32, f32, f32, f32, f32),
    Z,
}
struct Pen(Vec<Seg>);
impl OutlinePen for Pen {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.push(Seg::M(x, -y))
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.push(Seg::L(x, -y))
    }
    fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
        self.0.push(Seg::Q(a, -b, x, -y))
    }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        self.0.push(Seg::C(a, -b, c, -d, x, -y))
    }
    fn close(&mut self) {
        self.0.push(Seg::Z)
    }
}

impl Face {
    fn new(id: usize, data: &'static [u8], own: Own, index: u32, vars: &[([u8; 4], f32)]) -> Option<Face> {
        let fref = FontRef::from_index(data, index).ok()?;
        let base = Font::new(data, index)?;
        let font = if vars.is_empty() || fref.axes().is_empty() {
            base
        } else {
            base.instance_builder().variations(vars.iter().map(|v| (Tag::new(&v.0), v.1))).build()
        };
        let coords = font.normalized_coords().to_vec();
        let upem = fref.head().ok()?.units_per_em() as f32;
        let hhea = fref.hhea().ok();
        let os2 = fref.os2().ok();
        let (mut a, mut d, mut g) = hhea.as_ref().map(|h| (h.ascender().to_i16() as f32, (h.descender().to_i16() as f32).abs(), h.line_gap().to_i16() as f32)).unwrap_or((0.0, 0.0, 0.0));
        if let Some(o) = &os2 {
            let typo = (o.s_typo_ascender() as f32, -o.s_typo_descender() as f32, o.s_typo_line_gap() as f32);
            if o.fs_selection().bits() & 128 != 0 {
                (a, d, g) = typo
            } else if a == 0.0 && d == 0.0 {
                if typo.0 != 0.0 || typo.1 != 0.0 {
                    (a, d, g) = typo
                } else {
                    (a, d) = (o.us_win_ascent() as f32, o.us_win_descent() as f32)
                }
            }
        }
        let sm = fref.metrics(FSize::unscaled(), LocationRef::new(&coords));
        if !coords.is_empty() && os2.as_ref().is_none_or(|o| o.fs_selection().bits() & 128 == 0) {
            (a, d, g) = (sm.ascent, -sm.descent, sm.leading)
        }
        let bitmap = !fref.bitmap_strikes().is_empty() && (fref.cbdt().is_ok() || fref.sbix().is_ok());
        let color = fref.colr().is_ok();
        let xm = fref.head().ok().map(|h| (h.x_max() as f32 - h.x_min() as f32) / upem);
        let mut f = Face {
            own,
            id,
            fref,
            font,
            coords,
            upem,
            m: [a / upem, d / upem, g / upem, 0.0, 0.0],
            em: {
                let t = os2.as_ref().map(|o| (o.s_typo_ascender() as f32, -o.s_typo_descender() as f32)).filter(|t| t.0 > 0.0 && t.0 + t.1 > 0.0).unwrap_or((a, d));
                (t.0 / upem, t.1 / upem)
            },
            ul: sm.underline.map(|u| (-u.offset / upem, u.thickness / upem)).unwrap_or((0.1, 0.05)),
            st: sm.strikeout.map(|u| (-u.offset / upem, u.thickness / upem)).unwrap_or((-0.3, 0.05)),
            bitmap,
            avg: os2.as_ref().map(|o| o.x_avg_char_width() as f32 / upem).filter(|x| *x > 0.0),
            xmax: xm,
            color,
            palette: None,
            smcp: OnceCell::new(),
            outlines: RefCell::default(),
            advs: RefCell::default(),
            gids: RefCell::default(),
            low: vec![Cell::new(u32::MAX); 0x250],
            plans: RefCell::default(),
        };
        let h = |f: &Face, c: char| f.gid(c as u32).map(|g| f.outline(g).iter().fold(0f32, |m, s| match *s {
            Seg::M(_, y) | Seg::L(_, y) | Seg::Q(_, _, _, y) | Seg::C(_, _, _, _, _, y) => m.max(-y),
            _ => m,
        }));
        f.m[3] = sm.x_height.filter(|x| *x > 0.0).map(|x| x / upem).or_else(|| h(&f, 'x').filter(|x| *x > 0.0)).unwrap_or(f.m[0] * 0.56);
        f.m[4] = sm.cap_height.filter(|x| *x > 0.0).map(|x| x / upem).or_else(|| h(&f, 'H').filter(|x| *x > 0.0)).unwrap_or(f.m[0]);
        Some(f)
    }
    pub fn gid(&self, c: u32) -> Option<u32> {
        if let Some(l) = self.low.get(c as usize) {
            if l.get() == u32::MAX {
                l.set(self.gid2(c).unwrap_or(0))
            }
            return Some(l.get()).filter(|g| *g != 0);
        }
        if let Some(g) = self.gids.borrow().get(&c) {
            return *g;
        }
        let g = self.gid2(c);
        self.gids.borrow_mut().insert(c, g);
        g
    }
    fn gid2(&self, c: u32) -> Option<u32> {
        let m = self.fref.charmap();
        m.map(c).or_else(|| if m.is_symbol() && c < 0x100 { m.map(c + 0xf000) } else { None }).map(|g| g.to_u32()).filter(|g| *g != 0)
    }
    pub fn outline(&self, g: u32) -> Rc<Vec<Seg>> {
        if let Some(o) = self.outlines.borrow().get(&g) {
            return o.clone();
        }
        // Without a size: no loss through rounding
        let mut q = Pen(vec![]);
        if let Some(o) = self.fref.outline_glyphs().get(GlyphId::new(g)) {
            let _ = o.draw(DrawSettings::unhinted(FSize::unscaled(), LocationRef::new(&self.coords)), &mut q);
        }
        let k = 1.0 / self.upem;
        for s in &mut q.0 {
            *s = match *s {
                Seg::M(a, b) => Seg::M(a * k, b * k),
                Seg::L(a, b) => Seg::L(a * k, b * k),
                Seg::Q(a, b, c, d) => Seg::Q(a * k, b * k, c * k, d * k),
                Seg::C(a, b, c, d, e, f) => Seg::C(a * k, b * k, c * k, d * k, e * k, f * k),
                Seg::K(a, b, w, c, d) => Seg::K(a * k, b * k, w, c * k, d * k),
                Seg::Z => Seg::Z,
            }
        }
        let r = Rc::new(q.0);
        self.outlines.borrow_mut().insert(g, r.clone());
        r
    }
    /// Outline drawn at a precise size, in pixels, its points rounded like those of displayed letters.
    pub fn drawn(&self, g: u32, size: f32) -> Vec<Seg> {
        let mut p = Pen(vec![]);
        if let Some(o) = self.fref.outline_glyphs().get(GlyphId::new(g)) {
            let _ = o.draw(DrawSettings::unhinted(FSize::new(size), LocationRef::new(&self.coords)), &mut p);
        }
        p.0
    }
    /// Advance of a glyph, in ems.
    pub fn adv(&self, g: u32) -> f32 {
        *self.advs.borrow_mut().entry(g).or_insert_with(|| {
            self.fref.glyph_metrics(FSize::unscaled(), LocationRef::new(&self.coords)).advance_width(GlyphId::new(g)).unwrap_or(0.0) / self.upem
        })
    }
    /// Vertical advance, in ems, if the font gives it.
    pub fn vadv(&self, g: u32) -> Option<f32> {
        Some(self.fref.vmtx().ok()?.advance(GlyphId::new(g))? as f32 / self.upem)
    }
    /// Advance of an image letter, at the scale of the requested size
    fn picture_adv(&self, id: u32, size: f32) -> Option<f32> {
        
        let g = self.fref.bitmap_strikes().glyph_for_size(skrifa::instance::Size::new(size), GlyphId::new(id))?;
        Some(g.advance? * size / g.ppem_x)
    }
    /// Middle of the drawing of a glyph, in pixels from its origin, y pointing down.
    pub fn center(&self, g: u32, size: f32) -> (f32, f32) {
        let k = size / self.upem;
        self.fref.glyph_metrics(FSize::unscaled(), LocationRef::new(&self.coords)).bounds(GlyphId::new(g)).map_or((0.0, 0.0), |b| (((b.x_min * k).floor() + (b.x_max * k).ceil()) / 2.0, -((b.y_min * k).floor() + (b.y_max * k).ceil()) / 2.0))
    }
    /// Ascent and descent of the drawing brought to the em, to a 64th of a pixel.
    pub fn em_unit(&self, size: f32) -> (f32, f32) {
        let a = (self.em.0 / (self.em.0 + self.em.1) * size * 64.0).round() / 64.0;
        (a, size - a)
    }
    /// The same, to the pixel above.
    pub fn em_box(&self, size: f32) -> (f32, f32) {
        let a = self.em_unit(size).0.ceil();
        (a, size - a)
    }
    /// Height of the vertical origin of an upright glyph, in pixels, at the given size.
    fn vtop(&self, g: u32, size: f32, bold: bool) -> Option<f32> {
        let g = GlyphId::new(g);
        let tsb = self.fref.vmtx().ok()?.side_bearing(g)? as f32 / self.upem;
        let top = self.fref.glyph_metrics(FSize::unscaled(), LocationRef::new(&self.coords)).bounds(g).map_or(0.0, |b| b.y_max) / self.upem;
        // Synthetic bold thickens the drawing on each side
        Some(tsb * size + (top * size + if bold { crate::text::embolden(size) / 2.0 } else { 0.0 }).ceil())
    }
    pub fn has_feature(&self, t: &[u8; 4]) -> bool {
        self.smcp
            .get_or_init(|| {
                let mut v = vec![];
                if let Ok(g) = self.fref.gsub() {
                    if let Ok(l) = g.feature_list() {
                        for r in l.feature_records() {
                            v.push(r.feature_tag().to_be_bytes())
                        }
                    }
                }
                v
            })
            .contains(t)
    }
}

/// Font ready to draw at a given size.
#[derive(Clone)]
pub struct SFont {
    pub face: Rc<Face>,
    pub size: f32,
    /// Size before truncation to a 64th: used for kerning, not for advances
    pub fine: f32,
    pub bold: bool,
    pub skew: f32,
    pub asc: f32,
    pub desc: f32,
    pub gap: f32,
    pub key: u64,
}
impl SFont {
    pub fn line(&self) -> f32 {
        self.asc + self.desc + self.gap
    }
    /// Advance of an upright character when the font has no vertical metrics.
    pub fn upright(&self) -> f32 {
        self.asc.round() + self.desc.round()
    }
    pub fn xh(&self) -> f32 {
        self.face.m[3] * self.size
    }
}

#[derive(Clone)]
pub(crate) struct Entry {
    data: &'static [u8],
    own: Own,
    index: u32,
    weight: (f32, f32),
    stretch: (f32, f32),
    italic: bool,
    oblique: Option<(f32, f32)>,
    ranges: Arc<Vec<(u32, u32)>>,
    over: [Option<f32>; 3],
    size_adj: f32,
    web: bool,
    /// Name given by @font-face
    fam: Arc<str>,
    /// Weight left to the font's axis: never thickened
    free: bool,
    /// Ranges requested by @font-face
    vars: Arc<Vec<([u8; 4], f32)>>,
    feats: Arc<Vec<([u8; 4], u32)>>,
}

impl Entry {
    pub(crate) fn has(&self, c: char) -> bool {
        FontRef::from_index(self.data, self.index).is_ok_and(|f| f.charmap().map(c).is_some_and(|g| g.to_u32() != 0))
    }
}

/// A font of the list, with its coverage.
#[derive(Clone)]
pub struct Pick {
    pub f: Rc<SFont>,
    ranges: Arc<Vec<(u32, u32)>>,
    pub feats: Arc<Vec<([u8; 4], u32)>>,
    web: bool,
}
impl Pick {
    fn covers(&self, c: u32) -> bool {
        (self.ranges.is_empty() || self.ranges.iter().any(|r| r.0 <= c && c <= r.1)) && (self.f.face.gid(c).is_some() || c == 0xa0 && self.f.face.gid(32).is_some() || c == 0x2011 && self.f.face.gid(0x2010).is_some())
    }
}

#[derive(Clone)]
pub struct Glyph {
    pub id: u32,
    pub font: Rc<SFont>,
    pub adv: f32,
    pub xo: f32,
    pub yo: f32,
    /// Index of the character in the text
    pub cl: u32,
    /// Breaking before this glyph requires shaping again
    pub unsafe_: bool,
    /// Upright glyph in a vertical line
    pub up: bool,
}

type FaceKey = (usize, u32, Vec<([u8; 4], u32)>);

/// Lists of the style kept alive with the answer
type Held = (Rc<Vec<Family>>, Rc<Vec<([u8; 4], f32)>>, Rc<str>);
type Quick = (usize, usize, usize, [u32; 5], u8, Option<(u8, u32)>);

/// Bytes of a web font, shared between pages and threads.
type Own = Option<Arc<Vec<u8>>>;

/// Fonts opened by a thread, shared between its pages.
#[derive(Default)]
pub struct Store {
    faces: RefCell<HashMap<FaceKey, Rc<Face>>>,
    sized: RefCell<HashMap<(usize, u32, bool, u32), Rc<SFont>>>,
    fall: RefCell<HashMap<(u32, u32, bool, u32, &'static str), Option<Rc<SFont>>>>,
    count: Cell<usize>,
    words: RefCell<HashMap<u64, Rc<Said>>>,
    /// The fonts that had come when `fall` was filled
    late: Cell<usize>,
}
/// A simple text already shaped: font, direction, language and letters.
struct Said {
    font: u64,
    flags: u8,
    lang: Rc<str>,
    text: Box<[char]>,
    glyphs: Box<[Glyph]>,
}
impl Store {
    fn next(&self) -> usize {
        self.count.set(self.count.get() + 1);
        self.count.get()
    }
    /// Forgets the web fonts that no page uses any more.
    pub fn sweep(&self) {
        self.words.borrow_mut().retain(|_, w| w.glyphs.iter().all(|g| g.font.face.own.is_none()));
        self.sized.borrow_mut().retain(|_, f| f.face.own.is_none() || Rc::strong_count(f) > 1);
        self.faces.borrow_mut().retain(|_, f| f.own.is_none() || Rc::strong_count(f) > 1);
    }
}

/// Fonts declared by a page, on top of those of the system.
pub struct Fonts {
    pub store: Rc<Store>,
    web: RefCell<HashMap<String, Vec<Entry>>>,
    /// @font-feature-values: (font, kind, name)
    pub named: RefCell<HashMap<(String, String, String), Vec<u32>>>,
    palettes: RefCell<HashMap<(String, String), (u16, Vec<(u16, [f32; 4])>)>>,
    /// Language of the page: it chooses the fallback font of the characters common to all scripts
    pub lang: RefCell<Rc<str>>,
    lists: RefCell<HashMap<String, Rc<Vec<Pick>>>>,
    /// Same table, by address of the style's lists, kept alive with the answer
    quick: RefCell<HashMap<Quick, (Held, Rc<Vec<Pick>>)>>,
    /// Last answers, kept alive by `quick`
    recent: [RefCell<Option<(Quick, Rc<Vec<Pick>>)>>; 8],
}

pub fn system_dirs() -> Vec<String> {
    let h = std::env::var("HOME").unwrap_or_default();
    if let Ok(d) = std::env::var("KALKA_FONTS").or(std::env::var("MOTEUR_POLICES")) {
        return std::env::split_paths(&d).map(|p| p.to_string_lossy().into_owned()).collect();
    }
    #[cfg(all(target_os = "macos", not(feature = "linux-fonts")))]
    return vec!["/System/Library/Fonts".into(), "/Library/Fonts".into(), format!("{h}/Library/Fonts")];
    #[cfg(all(windows, not(feature = "linux-fonts")))]
    return vec!["C:\\Windows\\Fonts".into(), format!("{h}\\AppData\\Local\\Microsoft\\Windows\\Fonts")];
    #[cfg(any(feature = "linux-fonts", not(any(target_os = "macos", windows))))]
    vec!["/usr/share/fonts".into(), "/usr/local/share/fonts".into(), format!("{h}/.fonts"), format!("{h}/.local/share/fonts")]
}

fn scan(d: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
    let Ok(r) = std::fs::read_dir(d) else { return };
    let mut v: Vec<_> = r.flatten().map(|e| e.path()).collect();
    v.sort();
    for p in v {
        if p.is_dir() {
            scan(&p, out)
        } else if matches!(p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(), Some("ttf" | "otf" | "ttc" | "otc")) {
            out.push(p)
        }
    }
}

type Palette = Option<(u16, Vec<(u16, [f32; 4])>)>;
/// Colours of a font palette, with those of the page on top.
pub fn colors(f: &FontRef, p: &Palette) -> Vec<[f32; 4]> {
    let mut o = vec![];
    if let Ok(cp) = f.cpal() {
        let base = p.as_ref().map_or(0, |p| p.0) as usize;
        let start = cp.color_record_indices().get(base).or(cp.color_record_indices().first()).map_or(0, |v| v.get() as usize);
        if let Some(Ok(r)) = cp.color_records_array() {
            o = r.iter().skip(start).take(cp.num_palette_entries() as usize).map(|c| [c.red, c.green, c.blue, c.alpha].map(|v| v as f32 / 255.0)).collect()
        }
        for (i, v) in p.iter().flat_map(|p| &p.1) {
            if let Some(z) = o.get_mut(*i as usize) {
                *z = *v
            }
        }
    }
    o
}
/// palette-mix(): each colour mixed with the one of the same rank.
fn mixed(f: &FontRef, t: &T, named: &dyn Fn(&str) -> Palette) -> Option<Vec<[f32; 4]>> {
    let a = match t {
        T::Func(n, a) if &**n == "palette-mix" => a,
        t => return Some(colors(f, &named(t.ident()?))),
    };
    let p: Vec<Vec<T>> = split_comma(a).iter().map(|x| no_ws(x)).collect();
    let (s, h, _) = crate::color::interp(p.first()?)?;
    let one = |v: &Vec<T>| -> Option<(Vec<[f32; 4]>, Option<f32>)> {
        let pc = v.iter().find_map(|t| if let T::Pct(p) = t { Some(*p) } else { None });
        Some((mixed(f, v.iter().find(|t| !matches!(t, T::Pct(_)))?, named)?, pc))
    };
    let ((a, pa), (b, pb)) = (one(p.get(1)?)?, one(p.get(2)?)?);
    let (pa, pb) = match (pa, pb) {
        (Some(a), Some(b)) => (a, b),
        (Some(a), None) => (a, 100.0 - a),
        (None, Some(b)) => (100.0 - b, b),
        _ => (50.0, 50.0),
    };
    let k = pb / (pa + pb).max(1e-6);
    let of = |c: &[f32; 4]| crate::color::Color { s: crate::color::Sp::Srgb, c: [c[0], c[1], c[2]], a: c[3] };
    Some(a.iter().zip(&b).map(|(a, b)| crate::color::mix(&of(a), &of(b), k, s, h).srgb()).collect())
}
pub(crate) fn describe(data: &'static [u8], index: u32) -> Option<(Vec<String>, Entry)> {
    let f = FontRef::from_index(data, index).ok()?;
    let mut n = vec![];
    for id in [StringId::FAMILY_NAME, StringId::TYPOGRAPHIC_FAMILY_NAME, StringId::FULL_NAME, StringId::POSTSCRIPT_NAME] {
        for s in f.localized_strings(id) {
            let s: String = s.chars().collect::<String>().to_lowercase();
            let s = if id == StringId::FAMILY_NAME || id == StringId::TYPOGRAPHIC_FAMILY_NAME { s } else { format!("\0{s}") };
            if !n.contains(&s) {
                n.push(s)
            }
        }
    }
    let a = f.attributes();
    let ax = |t: &[u8; 4]| f.axes().iter().find(|x| x.tag() == Tag::new(t)).map(|x| (x.min_value(), x.max_value()));
    let w = a.weight.value();
    let s = a.stretch.percentage();
    Some((
        n,
        Entry {
            data,
            own: None,
            index,
            weight: ax(b"wght").unwrap_or((w, w)),
            stretch: ax(b"wdth").unwrap_or((s, s)),
            italic: a.style == skrifa::attribute::Style::Italic || f.head().is_ok_and(|h| h.mac_style().bits() & 2 != 0),
            oblique: if matches!(a.style, skrifa::attribute::Style::Oblique(_)) { Some((14.0, 14.0)) } else { None },
            ranges: Arc::default(),
            over: [None; 3],
            size_adj: 1.0,
            web: false,
            fam: "".into(),
            free: false,
            vars: Arc::default(),
            feats: Arc::default(),
        },
    ))
}

/// Known substitute names (same widths) and generic families.
fn aliases(n: &str) -> &'static [&'static str] {
    match n {
        "arial" | "helvetica" | "sans-serif" => &["arial", "helvetica", "liberation sans", "arimo"],
        // Under Linux, these names mean nothing: the next font of the list is used
        #[cfg(any(feature = "linux-fonts", not(any(target_os = "macos", windows))))]
        "cursive" | "fantasy" | "math" => &[],
        #[cfg(all(target_os = "macos", not(feature = "linux-fonts")))]
        "cursive" => &["apple chancery"],
        #[cfg(all(target_os = "macos", not(feature = "linux-fonts")))]
        "fantasy" => &["papyrus"],
        #[cfg(all(windows, not(feature = "linux-fonts")))]
        "cursive" => &["comic sans ms"],
        #[cfg(all(windows, not(feature = "linux-fonts")))]
        "fantasy" => &["impact"],
        #[cfg(all(target_os = "macos", not(feature = "linux-fonts")))]
        "math" => &["stix two math"],
        #[cfg(all(windows, not(feature = "linux-fonts")))]
        "math" => &["cambria math"],
        "times new roman" | "times" | "serif" => &["times new roman", "times", "liberation serif", "tinos"],
        "courier new" | "courier" => &["courier new", "courier", "liberation mono", "cousine"],
        "calibri" => &["calibri", "carlito"],
        "cambria" => &["cambria", "caladea"],
        #[cfg(all(target_os = "macos", not(feature = "linux-fonts")))]
        "system-ui" | "segoe ui" => &["system font", ".sf ns", ".applesystemuifont", "sf pro text", "helvetica neue"],
        #[cfg(all(windows, not(feature = "linux-fonts")))]
        "system-ui" => &["segoe ui"],
        #[cfg(any(feature = "linux-fonts", not(any(target_os = "macos", windows))))]
        "system-ui" | "segoe ui" | "helvetica neue" => &["helvetica neue", "segoe ui", "inter", "cantarell", "dejavu sans"],
        #[cfg(all(target_os = "macos", not(feature = "linux-fonts")))]
        "monospace" => &["menlo", "courier"],
        #[cfg(all(windows, not(feature = "linux-fonts")))]
        "monospace" => &["consolas", "courier new"],
        #[cfg(any(feature = "linux-fonts", not(any(target_os = "macos", windows))))]
        "monospace" => &["dejavu sans mono", "liberation mono"],
        _ => &[],
    }
}
const FALLBACK: &[&str] = &[
    "inter", "dejavu sans", "loma", "wenquanyi zen hei", "freesans", "freeserif", "freemono", "apple symbols", "pingfang sc", "hiragino sans", "geeza pro",
    "arial hebrew", "thonburi", "kohinoor devanagari", "apple sd gothic neo", "segoe ui symbol", "microsoft yahei", "yu gothic", "malgun gothic", "nirmala ui",
    "leelawadee ui", "noto sans", "noto sans cjk sc", "unifont", "unifont upper",
];

pub fn is_emoji(c: u32) -> bool {
    matches!(c, 0x231A..=0x231B | 0x23E9..=0x23EC | 0x23F0 | 0x23F3 | 0x25FD..=0x25FE | 0x2614..=0x2615 | 0x2648..=0x2653 | 0x267F | 0x2693 | 0x26A1
        | 0x26AA..=0x26AB | 0x26BD..=0x26BE | 0x26C4..=0x26C5 | 0x26CE | 0x26D4 | 0x26EA | 0x26F2..=0x26F3 | 0x26F5 | 0x26FA | 0x26FD | 0x2705
        | 0x270A..=0x270B | 0x2728 | 0x274C | 0x274E | 0x2753..=0x2755 | 0x2757 | 0x2795..=0x2797 | 0x27B0 | 0x27BF | 0x2B1B..=0x2B1C | 0x2B50
        | 0x2B55 | 0x1F004 | 0x1F0CF | 0x1F18E | 0x1F191..=0x1F19A | 0x1F1E6..=0x1F1FF | 0x1F201 | 0x1F21A | 0x1F22F | 0x1F232..=0x1F236
        | 0x1F238..=0x1F23A | 0x1F250..=0x1F251 | 0x1F300..=0x1F320 | 0x1F32D..=0x1F335 | 0x1F337..=0x1F37C | 0x1F37E..=0x1F393
        | 0x1F3A0..=0x1F3CA | 0x1F3CF..=0x1F3D3 | 0x1F3E0..=0x1F3F0 | 0x1F3F4 | 0x1F3F8..=0x1F43E | 0x1F440 | 0x1F442..=0x1F4FC
        | 0x1F4FF..=0x1F53D | 0x1F54B..=0x1F54E | 0x1F550..=0x1F567 | 0x1F57A | 0x1F595..=0x1F596 | 0x1F5A4 | 0x1F5FB..=0x1F64F
        | 0x1F680..=0x1F6C5 | 0x1F6CC | 0x1F6D0..=0x1F6D2 | 0x1F6D5..=0x1F6D7 | 0x1F6DC..=0x1F6DF | 0x1F6EB..=0x1F6EC | 0x1F6F4..=0x1F6FC
        | 0x1F7E0..=0x1F7EB | 0x1F7F0 | 0x1F90C..=0x1F93A | 0x1F93C..=0x1F945 | 0x1F947..=0x1F9FF | 0x1FA70..=0x1FAFF)
}
/// Character that follows the font of its neighbour.
/// Language for which fontconfig changes the base font (Hindi, Marathi, Nepali, Sanskrit, Urdu).
fn nagari(st: &Style) -> bool {
    cfg!(any(feature = "linux-fonts", not(any(target_os = "macos", windows)))) && st.lang.len() >= 2 && matches!(&st.lang[..2], "hi" | "mr" | "ne" | "sa" | "ur") && !st.lang.as_bytes().get(2).is_some_and(|c| *c != b'-')
}
fn sticky(c: u32) -> bool {
    matches!(c, 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x206F | 0xFE00..=0xFE0F | 0x0300..=0x036F | 0x1F3FB..=0x1F3FF | 0xAD | 0x20E3 | 0xE0020..=0xE007F | 0xE0100..=0xE01EF)
        || unicode_normalization::char::is_combining_mark(char::from_u32(c).unwrap_or(' '))
}
/// Stays upright in a vertical line (UAX 50, summarised).
pub fn upright(c: u32) -> bool {
    matches!(c, 0xA7 | 0xA9 | 0xAE | 0xB1 | 0xBC..=0xBE | 0xD7 | 0xF7 | 0x2EA..=0x2EB | 0x1100..=0x11FF | 0x1401..=0x167F | 0x18B0..=0x18FF
        | 0x2016 | 0x2020..=0x2021 | 0x2030..=0x2031 | 0x203B..=0x203C | 0x2042 | 0x2047..=0x2049 | 0x2051 | 0x2065 | 0x20DD..=0x20E0 | 0x20E2..=0x20E4
        | 0x2100..=0x2101 | 0x2103..=0x2109 | 0x210F | 0x2113..=0x2114 | 0x2116..=0x2117 | 0x211E..=0x2123 | 0x2125 | 0x2127 | 0x2129 | 0x212E
        | 0x2135..=0x213F | 0x2145..=0x214A | 0x214C..=0x214D | 0x214F..=0x2189 | 0x221E | 0x2234..=0x2235 | 0x2300..=0x2307 | 0x230C..=0x231F
        | 0x2324..=0x2328 | 0x232B | 0x237D..=0x239A | 0x23BE..=0x23CD | 0x23CF | 0x23D1..=0x23DB | 0x23E2..=0x2422 | 0x2424..=0x24FF
        | 0x25A0..=0x2619 | 0x2620..=0x2767 | 0x2776..=0x2793 | 0x2B12..=0x2B2F | 0x2B50..=0x2B59 | 0x2BB8..=0x2BEB | 0x2BF0..=0x2BFF
        | 0x2E80..=0x3007 | 0x3012..=0x3013 | 0x3020..=0x302F | 0x3031..=0x309F | 0x30A1..=0x30FB | 0x30FD..=0xA4CF | 0xA960..=0xA97F | 0xAC00..=0xD7FF
        | 0xE000..=0xFAFF | 0xFE10..=0xFE1F | 0xFE30..=0xFE48 | 0xFE50..=0xFE57 | 0xFE5F..=0xFE62 | 0xFE67..=0xFE6F | 0xFF01..=0xFF07 | 0xFF0A..=0xFF0C
        | 0xFF0E..=0xFF19 | 0xFF1F..=0xFF3A | 0xFF3C | 0xFF3E | 0xFF40..=0xFF5A | 0xFFE0..=0xFFE2 | 0xFFE4..=0xFFE7 | 0xFFF0..=0xFFFD | 0x13000..=0x1345F
        | 0x16FE0..=0x18D8F | 0x1B000..=0x1B2FF | 0x1D000..=0x1D24F | 0x1D2E0..=0x1D37F | 0x1F000..=0x1F7FF | 0x1F900..=0x1FAFF | 0x20000..=0x3FFFD)
        || matches!(c, 0x3001..=0x3002 | 0x3008..=0x3011 | 0x3014..=0x301F | 0x3030 | 0x30A0 | 0x30FC | 0xFF08..=0xFF09 | 0xFF1A..=0xFF1B | 0xFF3B | 0xFF3D | 0xFF3F | 0xFF5B..=0xFF60 | 0xFFE3)
}

/// Font ready to read; the same font received twice is only decoded once.
pub fn unpack(d: Vec<u8>) -> Option<Arc<Vec<u8>>> {
    use std::hash::{Hash, Hasher};
    type Key = (u64, u64, usize);
    static OPEN: OnceLock<Mutex<HashMap<Key, Weak<Vec<u8>>>>> = OnceLock::new();
    let hash = |k: u8| {
        let mut h = std::collections::hash_map::DefaultHasher::new();
        k.hash(&mut h);
        d.hash(&mut h);
        h.finish()
    };
    let k = (hash(0), hash(1), d.len());
    let open = OPEN.get_or_init(Default::default);
    if let Some(v) = open.lock().unwrap().get(&k).and_then(Weak::upgrade) {
        return Some(v);
    }
    let v = match d.get(..4)? {
        b"wOFF" => wuff::decompress_woff1(&d).ok()?,
        b"wOF2" => wuff::decompress_woff2(&d).ok()?,
        _ => d,
    };
    let v = Arc::new(v);
    let mut o = open.lock().unwrap();
    o.retain(|_, w| w.strong_count() > 0);
    o.insert(k, Arc::downgrade(&v));
    Some(v)
}

type Table = HashMap<String, Vec<Entry>>;
/// Fonts shipped with the program, read before those of the system.
static BUILTIN: Mutex<Vec<&'static [u8]>> = Mutex::new(vec![]);
static SYSTEM: OnceLock<Table> = OnceLock::new();

/// Adds a font shipped with the program. Call it before the first page opens; false if it is too late.
pub fn builtin(d: &'static [u8]) -> bool {
    BUILTIN.lock().unwrap().push(d);
    SYSTEM.get().is_none()
}
/// System fonts, listed only once for the whole program.
/// The files stay mapped in memory until the end: the system only loads the parts that are read.
fn system() -> &'static Table {
    SYSTEM.get_or_init(|| {
        let mut m = Table::default();
        let mut add = |data: &'static [u8], ours: bool| {
            let n = if data.starts_with(b"ttcf") && data.len() > 12 { u32::from_be_bytes([data[8], data[9], data[10], data[11]]) } else { 1 };
            for i in 0..n {
                if let Some((names, e)) = describe(data, i) {
                    for k in names {
                        // The file with all the weights of Inter calls itself "Inter Variable", pages ask for "Inter".
                        if let Some(short) = k.strip_suffix(" variable").filter(|s| ours && !s.starts_with('\0')) {
                            m.entry(short.into()).or_default().push(e.clone())
                        }
                        m.entry(k).or_default().push(e.clone())
                    }
                }
            }
        };
        for d in BUILTIN.lock().unwrap().iter() {
            add(d, true)
        }
        let mut files = vec![];
        for d in system_dirs() {
            scan(std::path::Path::new(&d), &mut files)
        }
        for p in files {
            let Ok(fl) = std::fs::File::open(&p) else { continue };
            let Ok(mm) = (unsafe { memmap2::Mmap::map(&fl) }) else { continue };
            add(Box::leak(Box::new(mm)), false)
        }
        m
    })
}

impl Fonts {
    pub fn new(store: Rc<Store>) -> Fonts {
        Fonts {
            store,
            web: RefCell::default(),
            named: RefCell::default(),
            palettes: RefCell::default(),
            lang: RefCell::new("".into()),
            lists: RefCell::default(),
            quick: RefCell::default(),
            recent: Default::default(),
        }
    }
    fn sys<R>(&self, f: impl FnOnce(&Table) -> R) -> R {
        f(system())
    }
    pub fn clear_web(&self) {
        self.web.borrow_mut().clear();
        self.lists.borrow_mut().clear();
        self.quick.borrow_mut().clear();
        self.recent.iter().for_each(|r| drop(r.take()));
    }
    pub fn add_palette(&self, name: &str, fams: &[String], base: u16, over: Vec<(u16, [f32; 4])>) {
        for f in fams {
            self.palettes.borrow_mut().insert((name.into(), f.to_lowercase()), (base, over.clone()));
        }
    }
    /// Adds a font declared by @font-face. `get` opens the font at an address.
    pub fn add_face(&self, d: &[crate::css::Decl], get: &dyn Fn(&str) -> Option<Arc<Vec<u8>>>) {
        use crate::css::*;
        let find = |n: &str| d.iter().rev().find(|x| &*x.name == n).map(|x| trim(&x.value));
        let name = match find("font-family").and_then(|v| crate::props::parse_family(v)).and_then(|v| v.into_iter().next()) {
            Some(Family::Name(n)) => n.to_lowercase(),
            Some(Family::Generic(n)) => n.to_string(),
            None => return,
        };
        let Some(src) = find("src") else { return };
        let mut data = None;
        for s in split_comma(src) {
            let s = no_ws(s);
            match s.first() {
                Some(T::Url(u)) => {
                    let bad = s.iter().skip(1).any(|x| match x {
                        T::Func(f, a) if &**f == "format" => match a.first() {
                            Some(T::Str(k) | T::Ident(k)) => !matches!(&*k.to_lowercase(), "woff" | "woff2" | "truetype" | "opentype" | "collection" | "woff-variations" | "woff2-variations" | "truetype-variations" | "opentype-variations"),
                            _ => false,
                        },
                        T::Func(f, a) if &**f == "tech" => a.iter().filter_map(|x| x.ident()).any(|k| !matches!(k, "variations" | "color-colrv0" | "color-colrv1" | "color-cbdt" | "color-sbix" | "features-opentype" | "features-aat" | "palettes")),
                        _ => false,
                    });
                    if bad {
                        continue;
                    }
                    if let Some(b) = get(u) {
                        // The bytes no longer move and `own` keeps them as long as everything that reads them
                        let s: &'static [u8] = unsafe { std::slice::from_raw_parts(b.as_ptr(), b.len()) };
                        if FontRef::from_index(s, 0).is_ok_and(|f| f.head().is_ok() && f.cmap().is_ok()) {
                            data = Some((s, 0, Some(b)));
                            break;
                        }
                    }
                }
                Some(T::Func(f, a)) if &**f == "local" => {
                    let n = match a.first() {
                        Some(T::Str(s)) => s.to_lowercase(),
                        _ => a.iter().filter_map(|x| x.ident()).collect::<Vec<_>>().join(" ").to_lowercase(),
                    };
                    if let Some(e) = self.sys(|m| m.get(&format!("\0{n}")).and_then(|v| v.first().cloned())) {
                        data = Some((e.data, e.index, None));
                        break;
                    }
                }
                _ => {}
            }
        }
        let Some((data, index, own)) = data else { return };
        let Some((_, mut e)) = describe(data, index) else { return };
        e.web = true;
        e.fam = name.as_str().into();
        e.free = find("font-weight").is_none_or(|v| no_ws(v).iter().any(|t| t.is("auto")));
        // "auto": what the variable font can do
        let axes = FontRef::from_index(data, index).ok().map(|f| f.axes().iter().map(|x| (x.tag(), x.min_value(), x.max_value())).collect::<Vec<_>>()).unwrap_or_default();
        let auto = |t: &[u8; 4], d: f32| axes.iter().find(|x| x.0 == Tag::new(t)).map_or((d, d), |x| (x.1, x.2));
        e.own = own;
        let num = |t: &T| match t {
            T::Num(v, _) => Some(*v),
            T::Pct(v) => Some(*v),
            t if t.is("normal") => Some(400.0),
            t if t.is("bold") => Some(700.0),
            _ => None,
        };
        e.weight = match find("font-weight").map(|v| no_ws(v).iter().filter_map(num).collect::<Vec<_>>()).as_deref() {
            Some([a]) => (*a, *a),
            Some([a, b]) => (a.min(*b), a.max(*b)),
            _ => auto(b"wght", 400.0),
        };
        let st = |t: &T| match t.ident() {
            Some(k) => ["ultra-condensed", "extra-condensed", "condensed", "semi-condensed", "normal", "semi-expanded", "expanded", "extra-expanded", "ultra-expanded"]
                .iter()
                .position(|x| *x == k)
                .map(|i| [50.0, 62.5, 75.0, 87.5, 100.0, 112.5, 125.0, 150.0, 200.0][i]),
            None => num(t),
        };
        e.stretch = match find("font-stretch").or(find("font-width")).map(|v| no_ws(v).iter().filter_map(st).collect::<Vec<_>>()).as_deref() {
            Some([a]) => (*a, *a),
            Some([a, b]) => (a.min(*b), a.max(*b)),
            _ => auto(b"wdth", 100.0),
        };
        e.italic = false;
        e.oblique = None;
        if let Some(v) = find("font-style").map(|v| no_ws(v)).filter(|v| !v.is_empty() && !v[0].is("auto")) {
            if v[0].is("italic") {
                e.italic = true
            } else if v[0].is("oblique") {
                let a: Vec<f32> = v.iter().filter_map(|x| if let T::Dim(a, _) = x { Some(*a) } else { None }).collect();
                e.oblique = Some(match a.as_slice() {
                    [a] => (*a, *a),
                    [a, b] => (*a, *b),
                    _ => (14.0, 14.0),
                })
            }
        } else if let Some(x) = axes.iter().find(|x| x.0 == Tag::new(b"slnt")) {
            e.oblique = Some((-x.2, -x.1))
        }
        let pct = |n: &str| find(n).and_then(|v| if let Some(T::Pct(p)) = v.first() { Some(p / 100.0) } else { None });
        e.over = [pct("ascent-override"), pct("descent-override"), pct("line-gap-override")];
        e.size_adj = pct("size-adjust").unwrap_or(1.0);
        if let Some(v) = find("unicode-range") {
            e.ranges = Arc::new(ranges(&to_text(v)))
        }
        let tags = |n: &str| -> Vec<([u8; 4], f32)> {
            find(n)
                .map(|v| {
                    split_comma(v)
                        .iter()
                        .filter_map(|p| {
                            let p = no_ws(p);
                            let T::Str(t) = p.first()? else { return None };
                            Some((
                                t.as_bytes().try_into().ok()?,
                                match p.get(1) {
                                    Some(T::Num(v, _)) => *v,
                                    Some(x) if x.is("off") => 0.0,
                                    _ => 1.0,
                                },
                            ))
                        })
                        .collect()
                })
                .unwrap_or_default()
        };
        e.vars = Arc::new(tags("font-variation-settings"));
        e.feats = Arc::new(tags("font-feature-settings").into_iter().map(|x| (x.0, x.1 as u32)).collect());
        self.web.borrow_mut().entry(name).or_default().push(e);
        self.lists.borrow_mut().clear();
        self.quick.borrow_mut().clear();
        self.recent.iter().for_each(|r| drop(r.take()));
    }
    fn face(&self, e: &Entry, vars: &[([u8; 4], f32)], pal: Option<(u16, Vec<(u16, [f32; 4])>)>) -> Option<Rc<Face>> {
        let mut k: FaceKey = (e.data.as_ptr() as usize, e.index, vars.iter().map(|v| (v.0, v.1.to_bits())).collect());
        for (i, o) in e.over.iter().enumerate() {
            if let Some(o) = o {
                k.2.push(([0, 0, 0, i as u8], o.to_bits()))
            }
        }
        if let Some(p) = &pal {
            k.2.push(([1, 0, 0, 0], p.0 as u32));
            for o in &p.1 {
                k.2.push(([1, 1, (o.0 >> 8) as u8, o.0 as u8], crate::color::Color { s: crate::color::Sp::Srgb, c: [o.1[0], o.1[1], o.1[2]], a: o.1[3] }.rgba8().iter().fold(0, |a, b| a << 8 | *b as u32)))
            }
        }
        if let Some(f) = self.store.faces.borrow().get(&k) {
            return Some(f.clone());
        }
        let mut f = Face::new(self.store.next(), e.data, e.own.clone(), e.index, vars)?;
        for i in 0..3 {
            if let Some(o) = e.over[i] {
                f.m[i] = o
            }
        }
        f.palette = pal;
        let f = Rc::new(f);
        self.store.faces.borrow_mut().insert(k, f.clone());
        Some(f)
    }
    fn sized(&self, e: &Entry, st: &Style, size: f32) -> Option<Rc<SFont>> {
        let mut vars: Vec<([u8; 4], f32)> = vec![];
        let mut set = |t: &[u8; 4], v: f32| {
            vars.retain(|x| &x.0 != t);
            vars.push((*t, v))
        };
        let fr = FontRef::from_index(e.data, e.index).ok()?;
        let ax = fr.axes();
        let has = |t: &[u8; 4]| ax.iter().find(|x| x.tag() == Tag::new(t));
        // font-size-adjust comes before size-adjust
        let mut size = if st.size_adjust.is_some() { size } else { size * e.size_adj };
        let want_it = st.fstyle != FontStyle::Normal;
        let mut skew = 0.0;
        let is_it = e.italic || e.oblique.is_some_and(|o| o.1 != 0.0);
        if !ax.is_empty() {
            if has(b"wght").is_some() {
                set(b"wght", st.weight.clamp(e.weight.0, e.weight.1))
            }
            if has(b"wdth").is_some() {
                set(b"wdth", st.stretch.clamp(e.stretch.0, e.stretch.1))
            }
            // Without an "ital" axis, italic is a 14 degree oblique
            let lean = match st.fstyle {
                FontStyle::Oblique(a) => Some(a),
                FontStyle::Italic if has(b"ital").is_none() && e.oblique.is_some() => Some(14.0),
                _ => None,
            };
            if let Some(a) = lean {
                if has(b"slnt").is_some() {
                    let o = e.oblique.unwrap_or((0.0, 0.0));
                    set(b"slnt", -a.clamp(o.0.min(o.1), o.0.max(o.1)))
                }
            }
            if want_it && has(b"ital").is_some() && e.italic {
                set(b"ital", 1.0)
            }
            if has(b"opsz").is_some() && st.optical {
                set(b"opsz", size)
            }
            for v in e.vars.iter() {
                set(&v.0, v.1)
            }
            for v in st.variations.iter() {
                set(&v.0, v.1)
            }
        }
        if want_it && !is_it && st.synth_style {
            skew = match st.fstyle {
                FontStyle::Oblique(a) if a != 14.0 => a.to_radians().tan_(),
                _ => 0.25,
            }
        }
        let bold = st.weight >= 600.0 && e.weight.1 < 600.0 && st.synth_weight && !(e.free && has(b"wght").is_some()) && !(e.web && has(b"wght").is_none() && fr.attributes().weight.value() >= 600.0);
        let pal = if &*st.palette == "normal" {
            None
        } else {
            let base = |b: u16| Some((b, vec![]));
            let count = fr.color_palettes().len() as u16;
            let kind = |want: u32| {
                let cp = fr.color_palettes();
                (0..cp.len()).find(|i| cp.get(*i).and_then(|p| p.palette_type()).is_some_and(|t| t.bits() & want != 0))
            };
            let named = |n: &str| match n {
                "normal" => None,
                "light" | "dark" => kind(if n == "light" { 1 } else { 2 }).and_then(base),
                n => {
                    let p = self.palettes.borrow();
                    let of = |x: &str| p.get(&(n.to_string(), x.to_string())).cloned();
                    let r = if e.web { of(&e.fam) } else {
                        st.family.iter().find_map(|f| if let Family::Name(x) = f { of(&x.to_lowercase()) } else { None })
                    };
                    r.map(|(b, o)| (if b >= 0x8000 { kind(b as u32 & 3).unwrap_or(0) } else if b < count { b } else { 0 }, o))
                }
            };
            if st.palette.starts_with("palette-mix(") {
                let t = tokenize(&st.palette);
                t.first().and_then(|t| mixed(&fr, t, &named)).map(|c| (0, c.into_iter().enumerate().map(|(i, c)| (i as u16, c)).collect()))
            } else {
                named(&st.palette)
            }
        };
        let face = self.face(e, &vars, pal)?;
        if let Some((k, v)) = st.size_adjust {
            let m = |f: &Face, k: u8| match k {
                0 => f.m[3],
                1 => f.m[4],
                2 => f.gid(0x30).map(|g| f.adv(g)).unwrap_or(0.5),
                _ => f.gid(0x6c34).map(|g| f.adv(g)).unwrap_or(1.0),
            };
            let target = if v >= 0.0 { Some(v) } else { self.primary_raw(st).map(|f| m(&f.face, k)) };
            if let Some(t) = target {
                let a = m(&face, k);
                if a > 0.0 {
                    size *= t / a
                }
            }
        }
        Some(self.mk(face, size, bold, skew))
    }
    fn mk(&self, face: Rc<Face>, size: f32, bold: bool, skew: f32) -> Rc<SFont> {
        // Chromium stores its fonts to a hundredth of a pixel, then FreeType to a sixty-fourth, always rounding down
        let near = if size < 1e4 { (size * 100.0).trunc() / 100.0 } else { size };
        let r = |x: f32| (x * near).round();
        let size = (near * 64.0).floor() / 64.0;
        let k = (face.id, near.to_bits(), bold, skew.to_bits());
        self.store
            .sized
            .borrow_mut()
            .entry(k)
            .or_insert_with(|| Rc::new(SFont { asc: r(face.m[0]), desc: r(face.m[1]), gap: face.m[2] * near, face, size, fine: near, bold, skew, key: self.store.next() as u64 }))
            .clone()
    }
    fn primary_raw(&self, st: &Style) -> Option<Rc<SFont>> {
        let mut s = st.clone();
        s.size_adjust = None;
        self.list(&s).first().map(|p| p.f.clone())
    }
    /// Chooses the best variant of a family.
    fn best(v: &[Entry], st: &Style) -> Vec<Entry> {
        let key = |e: &Entry| {
            let w = st.stretch;
            let d_st = if e.stretch.0 <= w && w <= e.stretch.1 {
                0.0
            } else {
                let c = if w < e.stretch.0 { e.stretch.0 } else { e.stretch.1 };
                let good = if w <= 100.0 { c <= w } else { c >= w };
                (c - w).abs() + if good { 0.0 } else { 1000.0 }
            };
            let it = match st.fstyle {
                FontStyle::Normal => {
                    if e.italic { 2.0 } else if let Some(o) = e.oblique { if o.0 <= 0.0 && o.1 >= 0.0 { 0.0 } else { 1.0 } } else { 0.0 }
                }
                FontStyle::Italic => {
                    if e.italic { 0.0 } else if e.oblique.is_some() { 1.0 } else { 2.0 }
                }
                FontStyle::Oblique(_) => {
                    if e.oblique.is_some() { 0.0 } else if e.italic { 1.0 } else { 2.0 }
                }
            };
            let w = st.weight;
            let (a, b) = e.weight;
            let d_w = if a <= w && w <= b {
                0.0
            } else if !e.web {
                // System font: the closest weight, on fontconfig's scale
                let c = if w < a { a } else { b };
                (heft(c) - heft(w).floor()).abs() + if [200.0, 500.0, 700.0].contains(&c) { 0.0 } else { 1e-3 }
            } else {
                let c = if w < a { a } else { b };
                if (400.0..=500.0).contains(&w) {
                    if c >= w && c <= 500.0 { c - w } else if c < w { 1000.0 + w - c } else { 2000.0 + c }
                } else if w < 400.0 {
                    if c < w { w - c } else { 1000.0 + c }
                } else if c > w {
                    c - w
                } else {
                    1000.0 + w - c
                }
            };
            (d_st, it, d_w)
        };
        let Some(b) = v.iter().map(key).min_by(|a, b| a.partial_cmp(b).unwrap()) else { return vec![] };
        // The last declarations go first; the ranges complete each other
        let mut l: Vec<Entry> = v.iter().filter(|e| key(e) == b).cloned().collect();
        if l.first().is_some_and(|e| e.web) {
            l.reverse()
        } else {
            l.truncate(1)
        }
        l
    }
    pub fn list(&self, st: &Style) -> Rc<Vec<Pick>> {
        let (sk, sa) = match st.fstyle {
            FontStyle::Normal => (0, 0.0),
            FontStyle::Italic => (1, 0.0),
            FontStyle::Oblique(a) => (2, a),
        };
        let k = (
            Rc::as_ptr(&st.family) as usize,
            Rc::as_ptr(&st.variations) as usize,
            Rc::as_ptr(&st.palette) as *const u8 as usize,
            [st.font_size, st.weight, st.stretch, sk as f32, sa].map(f32::to_bits),
            st.optical as u8 | (st.synth_weight as u8) << 1 | (st.synth_style as u8) << 2 | (nagari(st) as u8) << 3,
            st.size_adjust.map(|x| (x.0, x.1.to_bits())),
        );
        // A paragraph asks for the same list many times in a row
        let slot = &self.recent[(k.0 >> 4 ^ k.3[0] as usize >> 17 ^ k.3[1] as usize >> 16) % 8];
        if let Some(l) = slot.borrow().as_ref().filter(|l| l.0 == k) {
            return l.1.clone();
        }
        if let Some(l) = self.quick.borrow().get(&k) {
            slot.replace(Some((k, l.1.clone())));
            return l.1.clone();
        }
        let r = self.list2(st);
        self.quick.borrow_mut().insert(k, ((st.family.clone(), st.variations.clone(), st.palette.clone()), r.clone()));
        r
    }
    fn list2(&self, st: &Style) -> Rc<Vec<Pick>> {
        let k = format!("{}{:?}{}|{}|{:?}|{}|{:?}|{:?}|{}{}{}|{}", nagari(st) as u8, st.family, st.font_size, st.weight, st.fstyle, st.stretch, st.variations, st.size_adjust, st.optical, st.synth_weight, st.synth_style, st.palette);
        if let Some(l) = self.lists.borrow().get(&k) {
            return l.clone();
        }
        let mut out: Vec<Pick> = vec![];
        let add = |out: &mut Vec<Pick>, v: Vec<Entry>| {
            for e in v {
                if let Some(f) = self.sized(&e, st, st.font_size) {
                    out.push(Pick { f, ranges: e.ranges.clone(), feats: e.feats.clone(), web: e.web })
                }
            }
        };
        let mut names: Vec<String> = st
            .family
            .iter()
            .map(|f| match f {
                Family::Name(n) => n.to_lowercase(),
                Family::Generic(g) => format!("\u{1}{g}"),
            })
            .collect();
        names.push("\u{1}serif".into());
        for n in &names {
            let gen_ = n.strip_prefix('\u{1}');
            if gen_.is_none() {
                let w = self.web.borrow().get(n).map(|v| Self::best(v, st));
                if let Some(w) = w {
                    add(&mut out, w);
                    continue;
                }
            }
            let n = gen_.unwrap_or(n);
            let al = match n {
                // Between quotes, the system answers, not the page
                // For these languages, Linux gives other base fonts
                "serif" if gen_.is_some() && nagari(st) => &["dejavu serif", "liberation serif"],
                "sans-serif" | "cursive" | "fantasy" if gen_.is_some() && nagari(st) => aliases("system-ui"),
                "sans-serif" | "sans" | "ui-sans-serif" if gen_.is_none() && cfg!(any(feature = "linux-fonts", not(any(target_os = "macos", windows)))) => aliases("system-ui"),
                "serif" if gen_.is_none() && cfg!(any(feature = "linux-fonts", not(any(target_os = "macos", windows)))) => &["dejavu serif", "liberation serif"],
                n => aliases(n),
            };
            let e = self.sys(|m| {
                if al.is_empty() || gen_.is_none() {
                    if let Some(v) = m.get(n) {
                        return Self::best(v, st);
                    }
                }
                al.iter().find_map(|a| m.get(*a)).map(|v| Self::best(v, st)).unwrap_or_default()
            });
            add(&mut out, e)
        }
        if out.is_empty() {
            let e = self.sys(|m| {
                let mut k: Vec<_> = m.keys().filter(|k| !k.starts_with('\0')).cloned().collect();
                k.sort();
                k.first().map(|k| Self::best(&m[k], st)).unwrap_or_default()
            });
            add(&mut out, e)
        }
        let r = Rc::new(out);
        self.lists.borrow_mut().insert(k, r.clone());
        r
    }
    /// First available font: the one that contains the space.
    pub fn primary(&self, st: &Style) -> Rc<SFont> {
        if st.text_fit.0 == 9 {
            // Enlarged by `text-fit`: the original heights, already rounded, follow without being rounded again
            let mut small = st.clone();
            small.font_size = st.text_fit.2;
            small.text_fit = (0, 0, 0.0);
            let (a, k) = (self.primary(&small), st.font_size / small.font_size);
            small.font_size = st.font_size;
            let mut f = (*self.primary(&small)).clone();
            (f.asc, f.desc, f.gap) = (a.asc * k, a.desc * k, a.gap.round() * k);
            return Rc::new(f);
        }
        let l = self.list(st);
        let f = l.iter().find(|p| p.ranges.is_empty() || p.ranges.iter().any(|r| r.0 <= 32 && 32 <= r.1)).or(l.first()).expect("no font found").f.clone();
        // Under Linux, a descent rounded down takes a pixel back from the ascent
        if st.geometric && cfg!(any(feature = "linux-fonts", not(any(target_os = "macos", windows)))) && f.desc < f.face.m[1] * f.fine && f.asc >= 1.0 {
            let mut g = (*f).clone();
            (g.asc, g.desc) = (g.asc - 1.0, g.desc + 1.0);
            return Rc::new(g);
        }
        f
    }
    pub fn metrics(&self, st: &Style) -> [f32; 5] {
        let f = self.primary(st);
        // ch and ic: the first font that has the character, Unicode ranges included
        let of = |c: u32| self.list(st).iter().find(|p| p.covers(c)).and_then(|p| p.f.face.gid(c).map(|g| p.f.face.adv(g) * p.f.size));
        let v = st.wm.vertical() && st.orient == TextOrient::Upright;
        let zero = if v { f.face.gid(0x30).and_then(|g| f.face.vadv(g)).map_or(f.upright(), |x| x * f.size) } else { of(0x30).unwrap_or(f.size * 0.5) };
        let ic = of(0x6c34);
        [f.xh(), zero, f.face.m[4] * f.size, ic.unwrap_or(f.size), f.asc + f.desc + f.gap.round()]
    }
    fn fallback(&self, c: u32, st: &Style, emoji: bool) -> Option<Rc<SFont>> {
        if st.size_adjust.is_some() {
            // A fallback font takes the size found for the first font
            let mut s = st.clone();
            s.size_adjust = None;
            s.font_size = self.primary(st).fine + 1e-4;
            return self.fallback(c, &s, emoji);
        }
        // Fonts that can write the language of the text go first
        use unicode_script::{Script as Us, UnicodeScript};
        let page = self.lang.borrow().clone();
        let tongue = if char::from_u32(c).is_some_and(|c| c.script() == Us::Common) { &page } else { &st.lang };
        let own: &[&str] = match tongue.get(..2).filter(|_| !tongue.as_bytes().get(2).is_some_and(|c| *c != b'-')).unwrap_or("").to_ascii_lowercase().as_str() {
            "ja" => &["wenquanyi zen hei", "ipapgothic", "hiragino sans", "yu gothic", "noto sans cjk jp"],
            "ko" => &["wenquanyi zen hei", "apple sd gothic neo", "malgun gothic", "noto sans cjk kr"],
            "zh" if ["tw", "hk", "mo", "hant"].iter().any(|r| tongue.to_ascii_lowercase().split('-').any(|p| p == *r)) => &["wenquanyi zen hei", "pingfang tc", "microsoft jhenghei", "noto sans cjk tc"],
            "zh" => &["wenquanyi zen hei", "pingfang sc", "microsoft yahei", "noto sans cjk sc"],
            "ar" | "fa" | "he" => &["dejavu sans"],
            _ => &[],
        };
        let k = (c, st.font_size.to_bits(), emoji, st.weight as u32 * 2 + (st.fstyle != FontStyle::Normal) as u32, own.get(1).copied().unwrap_or(own.first().copied().unwrap_or("")));
        let turn = crate::late::turn();
        if self.store.late.replace(turn) != turn {
            self.store.fall.borrow_mut().clear()
        }
        if let Some(f) = self.store.fall.borrow().get(&k) {
            return f.clone();
        }
        // Private use: no fallback font, only the box of the missing glyph
        if matches!(c, 0xE000..=0xF8FF | 0xF0000..) {
            return None;
        }
        let mono = st.family.iter().any(|f| matches!(f, Family::Generic("monospace")));
        let mut names: Vec<&str> = vec![];
        if emoji {
            names.extend(["noto color emoji", "apple color emoji", "segoe ui emoji"])
        }
        if mono {
            names.push("dejavu sans mono")
        }
        if c < 32 || (0x7f..0xa0).contains(&c) {
            // Control characters: the drawn box, not the empty glyph of another font
            names.push("unifont")
        }
        if cfg!(all(windows, not(feature = "linux-fonts"))) && (0xe00..0xe80).contains(&c) {
            names.extend(["tahoma", "leelawadee ui"])
        }
        names.extend(own);
        names.extend(FALLBACK);
        names.extend(["noto color emoji", "apple color emoji", "segoe ui emoji"]);
        // Like Chromium: the ordinary drawing, thickened or slanted as needed
        let mut plain = st.clone();
        (plain.weight, plain.fstyle) = (400.0, FontStyle::Normal);
        let e = self.sys(|m| {
            let ok = |v: &Vec<Entry>| -> Option<Entry> {
                let e = Self::best(v, &plain).into_iter().next()?;
                FontRef::from_index(e.data, e.index).ok()?.charmap().map(c).filter(|g| g.to_u32() != 0)?;
                Some(e)
            };
            names.iter().find_map(|n| m.get(*n).and_then(ok)).or_else(|| {
                let mut ks: Vec<&String> = m.keys().filter(|k| !k.starts_with('\0')).collect();
                ks.sort();
                ks.into_iter().find_map(|k| ok(&m[k]))
            })
        });
        let e = e.or_else(|| {
            // The same letter is drawn another way in each of these
            let tongue = ["ja", "zh", "ko"].into_iter().find(|t| tongue.split('-').next().is_some_and(|l| l.eq_ignore_ascii_case(t)));
            crate::late::find(char::from_u32(c)?, tongue.unwrap_or(""))
        });
        let r = e.and_then(|e| self.sized(&e, st, st.font_size));
        self.store.fall.borrow_mut().insert(k, r.clone());
        r
    }
    /// `asked`: the text itself asks for the colour drawing (U+FE0F).
    pub fn pick(&self, l: &[Pick], c: u32, st: &Style, emoji: bool, asked: bool) -> (Rc<SFont>, Arc<Vec<([u8; 4], u32)>>) {
        if emoji {
            // Without a selector, the first font of the list that has the drawing gives it, even without colour
            let plain = !asked && st.emoji_variant == 0;
            if let Some(p) = l.iter().find(|p| p.covers(c) && (plain || p.f.face.color || p.f.face.bitmap)).or_else(|| l.iter().find(|p| p.covers(c) && p.web && st.emoji_variant == 0)) {
                return (p.f.clone(), p.feats.clone());
            }
            if let Some(f) = self.fallback(c, st, true) {
                return (f, Arc::default());
            }
        }
        if let Some(p) = l.iter().find(|p| p.covers(c)) {
            return (p.f.clone(), p.feats.clone());
        }
        if !matches!(c, 9 | 10 | 13 | 32) {
            if let Some(f) = self.fallback(c, st, false) {
                return (f, Arc::default());
            }
        }
        (self.primary(st), Arc::default())
    }

    /// Shapes a run of characters of a single style and a single direction.
    pub fn shape(&self, tx: &[char], a: usize, b: usize, st: &Style, rtl: bool) -> Vec<Glyph> {
        if a >= b {
            return vec![];
        }
        let l = self.list(st);
        // The same Latin text in the same font comes back often, especially from one page to another
        let plain = |c: &char| matches!(*c, ' '..='~' | '\u{a1}'..='\u{24f}') && !matches!(*c, '\u{ad}' | '\u{a9}' | '\u{ae}');
        let first = l.first().filter(|p| {
            b - a <= 200
                && before(tx, a).is_none_or(|s| s == unicode_script::Script::Latin)
                && p.ranges.is_empty()
                && p.feats.is_empty()
                && st.kerning
                && st.caps == 0
                && st.font_pos == 0
                && st.emoji_variant == 0
                && !st.wm.vertical()
                && st.lang_ov.is_empty()
                && st.alt_names.is_empty()
                && [&st.ligatures, &st.numeric, &st.east_asian, &st.alternates, &st.feat_low, &st.features].iter().all(|v| v.is_empty())
                && tx[a..b].iter().all(plain)
                && !tx.get(b).is_some_and(|c| matches!(c, '\u{fe0e}' | '\u{fe0f}'))
        });
        let Some(p) = first else { return self.shape_new(tx, a, b, st, rtl, &l, false) };
        use std::hash::Hasher;
        let flags = rtl as u8 | (!st.letter.is_zero() as u8) << 1;
        let mut h = crate::hash::Quick::default();
        h.write_u64(p.f.key ^ (flags as u64) << 60);
        h.write(st.lang.as_bytes());
        // Six letters at a time: they all fit in ten bits
        tx[a..b].chunks(6).for_each(|c| h.write_u64(c.iter().fold(1, |h, c| h << 10 | *c as u64)));
        let key = h.finish();
        let old = self.store.words.borrow().get(&key).filter(|w| w.font == p.f.key && w.flags == flags && *w.text == tx[a..b] && w.lang == st.lang).cloned();
        if let Some(w) = old {
            return w.glyphs.iter().map(|g| Glyph { cl: g.cl + a as u32, ..g.clone() }).collect();
        }
        let out = self.shape_new(tx, a, b, st, rtl, &l, true);
        // A letter taken elsewhere depends on the rest of the font list
        if out.iter().any(|g| g.font.key != p.f.key) {
            return out;
        }
        let mut words = self.store.words.borrow_mut();
        if words.len() >= 8000 {
            words.clear()
        }
        words.insert(key, Rc::new(Said { font: p.f.key, flags, lang: st.lang.clone(), text: tx[a..b].into(), glyphs: out.iter().map(|g| Glyph { cl: g.cl - a as u32, ..g.clone() }).collect() }));
        out
    }
    /// Fallback fonts of a text. Within a script, the one found for a letter is used for everything it covers;
    /// letters specific to the script come first, then the common characters.
    fn elsewhere(&self, tx: &[char], a: usize, b: usize, st: &Style, l: &[Pick]) -> Vec<(usize, Rc<SFont>)> {
        use unicode_script::{Script as Us, UnicodeScript};
        let mut o = vec![];
        let miss = |i: &usize| {
            let c = tx[*i] as u32;
            c > 0x7f && !sticky(c) && !l.iter().any(|p| p.covers(c))
        };
        if !(a..b).any(|i| miss(&i)) {
            return o;
        }
        let com = |i: usize| matches!(tx[i].script(), Us::Common | Us::Inherited | Us::Unknown);
        let mut i = a;
        while i < b {
            let mut sc = None;
            let mut e = i;
            while e < b && (com(e) || *sc.get_or_insert(tx[e].script()) == tx[e].script()) {
                e += 1
            }
            let mut m: Vec<usize> = (i..e).filter(miss).collect();
            while m.len() > 1 {
                let h = m.iter().position(|j| !com(*j)).unwrap_or(0);
                let j = m.remove(h);
                let Some(f) = self.fallback(tx[j] as u32, st, false) else { continue };
                m.retain(|k| {
                    let c = f.face.gid(tx[*k] as u32).is_some();
                    if c {
                        o.push((*k, f.clone()))
                    }
                    !c
                });
                o.push((j, f))
            }
            i = e
        }
        o
    }
    fn shape_new(&self, tx: &[char], a: usize, b: usize, st: &Style, rtl: bool, l: &[Pick], plain: bool) -> Vec<Glyph> {
        let mut out: Vec<Glyph> = Vec::with_capacity(b - a);
        let vert = st.wm.vertical() && !matches!(st.wm, Wm::Srl | Wm::Slr);
        // Split into runs: same font, same script, same orientation
        struct Run {
            a: usize,
            b: usize,
            f: Rc<SFont>,
            fe: Arc<Vec<([u8; 4], u32)>>,
            sc: unicode_script::Script,
            up: bool,
            low: bool,
        }
        let mut runs: Vec<Run> = vec![];
        // Ordinary Latin text that the first font covers: a single run
        let whole = plain.then(|| &l[0]).filter(|p| tx[a..b].iter().all(|c| p.covers(*c as u32)));
        if let Some(p) = whole {
            let sc = if tx[a..b].iter().any(|c| matches!(*c, 'a'..='z' | 'A'..='Z' | 'ª' | 'º' | 'À'..='Ö' | 'Ø'..='ö' | 'ø'..='\u{24f}')) { Us::Latin } else { Us::Common };
            runs.push(Run { a, b, f: p.f.clone(), fe: p.feats.clone(), sc, up: false, low: false })
        }
        use unicode_script::Script as Us;
        let other = if whole.is_some() { vec![] } else { self.elsewhere(tx, a, b, st, l) };
        let scripts = if whole.is_some() { vec![] } else { scripts(tx, a, b) };
        for i in if whole.is_some() { b..b } else { a..b } {
            let c = tx[i] as u32;
            let sc = scripts[i - a];
            if sticky(c) && i > a {
                let r = runs.last_mut().unwrap();
                // An emoji wanted in colour, or the opposite
                let keycap = c == 0x20E3 && (st.emoji_variant & 1 == 0 || tx[i - 1] == '\u{fe0f}') && tx[i - 1] != '\u{fe0e}';
                if (c == 0xFE0F || keycap) && !r.f.face.bitmap && r.b == i {
                    let prev = tx[i - 1] as u32;
                    if prev > 0x7f || tx[i..b].contains(&'\u{20e3}') {
                        let (f, fe) = self.pick(l, prev, st, true, true);
                        if r.a == i - 1 {
                            r.f = f;
                            r.fe = fe
                        } else {
                            r.b = i - 1;
                            let up = r.up;
                            runs.push(Run { a: i - 1, b: i, f, fe, sc: Us::Common, up, low: false })
                        }
                    }
                }
                let r = runs.last_mut().unwrap();
                // The font may have the letter already accented
                let before = if r.low { tx[i - 1].to_uppercase().next().unwrap() } else { tx[i - 1] };
                let whole = unicode_normalization::char::compose(before, tx[i]).is_some_and(|p| r.f.face.gid(p as u32).is_some());
                if (0x300..0x370).contains(&c) && c != 0x34f && r.f.face.gid(c).is_none() && !whole {
                    // The mark is missing: another font may have the whole pair
                    let base = tx[i - 1] as u32;
                    if let Some(p) = l.iter().find(|p| p.covers(c) && p.covers(base)).map(|p| (p.f.clone(), p.feats.clone())) {
                        if r.a < i - 1 {
                            r.b = i - 1;
                            let (sc, up, low) = (r.sc, r.up, r.low);
                            runs.push(Run { a: i - 1, b: i, f: p.0, fe: p.1, sc, up, low })
                        } else {
                            r.f = p.0;
                            r.fe = p.1
                        }
                    }
                }
                runs.last_mut().unwrap().b = i + 1;
                continue;
            }
            if i > a && tx[i - 1] == '\u{200d}' && runs.last().is_some_and(|r| r.f.face.bitmap || r.f.face.color) {
                runs.last_mut().unwrap().b = i + 1;
                continue;
            }
            let next = tx.get(i + 1).copied().unwrap_or(' ') as u32;
            let em = match st.emoji_variant {
                1 => next == 0xFE0F,
                3 => (is_emoji(c) || next == 0xFE0F) && next != 0xFE0E,
                2 => (is_emoji(c) || (c > 0x200 && matches!(c, 0x203C..=0x3299))) && next != 0xFE0E,
                _ => is_emoji(c) && next != 0xFE0E,
            };
            // Line drawing wanted: a font without colour first
            let line = !em && (next == 0xFE0E || st.emoji_variant & 1 != 0 && c > 0x7f) && (is_emoji(c) || matches!(c, 0xa9 | 0xae | 0x203C..=0x3299));
            let (f, fe) = match l.iter().find(|p| line && p.covers(c) && !p.f.face.color && !p.f.face.bitmap) {
                Some(p) => (p.f.clone(), p.feats.clone()),
                None => match other.iter().find(|x| x.0 == i && !em) {
                    Some(x) => (x.1.clone(), Arc::default()),
                    None => self.pick(l, c, st, em, next == 0xFE0F),
                },
            };
            let up = vert && match st.orient {
                TextOrient::Upright => true,
                TextOrient::Sideways => false,
                TextOrient::Mixed => upright(c),
            };
            let low = st.caps != 0 && {
                let has = |t: &[u8; 4]| f.face.has_feature(t);
                let fake = match st.caps {
                    1 => !has(b"smcp"),
                    2 => !(has(b"smcp") && has(b"c2sc")),
                    3 => !has(b"pcap") && !has(b"smcp"),
                    4 => !(has(b"pcap") && has(b"c2pc")) && !(has(b"smcp") && has(b"c2sc")),
                    5 => !has(b"unic"),
                    _ => false,
                };
                fake && st.synth_caps && match st.caps {
                    1 | 3 => tx[i].is_lowercase(),
                    2 | 4 => tx[i].is_alphabetic(),
                    _ => tx[i].is_uppercase(),
                }
            };
            // A capital made of several characters (ǰ: J and its accent) is looked up as a whole
            let (f, fe) = match tx[i].to_uppercase() {
                up if low && up.len() > 1 && up.clone().any(|c| f.face.gid(c as u32).is_none()) => l.iter().find(|p| up.clone().all(|c| p.covers(c as u32))).map_or((f, fe), |p| (p.f.clone(), p.feats.clone())),
                _ => (f, fe),
            };
            if let Some(r) = runs.last_mut() {
                if r.f.key == f.key && r.up == up && r.low == low && (r.sc == sc || r.sc == Us::Common) {
                    r.b = i + 1;
                    r.sc = sc;
                    continue;
                }
            }
            runs.push(Run { a: i, b: i + 1, f, fe, sc, up, low })
        }
        // Common script at the start: takes the one that follows
        for i in (0..runs.len().saturating_sub(1)).rev() {
            if runs[i].sc == Us::Common {
                runs[i].sc = runs[i + 1].sc
            }
        }
        let mut feats: Vec<([u8; 4], u32)> = vec![];
        if !st.kerning {
            feats.push((*b"kern", 0));
            feats.push((*b"vkrn", 0))
        }
        let ls = !st.letter.is_zero();
        if ls {
            feats.push((*b"liga", 0));
            feats.push((*b"clig", 0));
        }
        match st.caps {
            1 => feats.push((*b"smcp", 1)),
            2 => feats.extend([(*b"smcp", 1), (*b"c2sc", 1)]),
            3 => feats.push((*b"pcap", 1)),
            4 => feats.extend([(*b"pcap", 1), (*b"c2pc", 1)]),
            5 => feats.push((*b"unic", 1)),
            6 => feats.push((*b"titl", 1)),
            _ => {}
        }
        match st.font_pos {
            1 => feats.push((*b"subs", 1)),
            2 => feats.push((*b"sups", 1)),
            _ => {}
        }
        if rtl {
            runs.reverse()
        }
        let lang = harfrust::Language::new(match &*st.lang_ov {
            "" => st.lang.to_string(),
            t => format!("x-hbot-{}", format!("{t:<4}").bytes().map(|b| format!("{b:02x}")).collect::<String>()),
        }
        .as_bytes());
        // Variants named by @font-feature-values
        let mut alts: Vec<([u8; 4], u32)> = vec![];
        if !st.alt_names.is_empty() {
            let m = self.named.borrow();
            for (k, n) in st.alt_names.iter() {
                let v = st.family.iter().find_map(|f| if let Family::Name(x) = f { m.get(&(x.to_lowercase(), k.to_string(), n.to_string())) } else { None });
                let Some(v) = v else { continue };
                let num = |p: &str, i: u32| -> Option<[u8; 4]> { format!("{p}{i:02}").as_bytes().try_into().ok() };
                match &**k {
                    "stylistic" => alts.push((*b"salt", v[0])),
                    "styleset" => alts.extend(v.iter().filter(|i| (1..=20).contains(*i)).filter_map(|i| Some((num("ss", *i)?, 1)))),
                    "character-variant" => alts.extend(num("cv", v[0]).filter(|_| (1..=99).contains(&v[0])).map(|t| (t, v.get(1).copied().unwrap_or(1)))),
                    "swash" => alts.extend([(*b"swsh", v[0]), (*b"cswh", v[0])]),
                    "ornaments" => alts.push((*b"ornm", v[0])),
                    "annotation" => alts.push((*b"nalt", v[0])),
                    _ => {}
                }
            }
        }
        for r in runs {
            let mut f = r.f.clone();
            let mut buf = Buffer::new();
            if r.low {
                // Whole size, like Chromium
                f = self.mk(f.face.clone(), (f.size * 0.7).round(), f.bold, f.skew);
                for i in r.a..r.b {
                    for c in tx[i].to_uppercase() {
                        buf.push(c as u32, i as u32)
                    }
                }
            } else {
                for i in r.a..r.b {
                    let c = match tx[i] {
                        '\t' | '\n' | '\r' | '\u{a0}' if f.face.gid(tx[i] as u32).is_none() || tx[i] < ' ' => ' ',
                        '\u{fe0e}' | '\u{fe0f}' if !f.face.bitmap && !f.face.color => '\u{200d}',
                        '\u{ad}' => '\u{200b}',
                        '\u{c}' if st.ws != WsCollapse::Collapse => '\u{200b}',
                        '\u{2028}' | '\u{2029}' => ' ',
                        '\u{2011}' if f.face.gid(0x2011).is_none() && f.face.gid(0x2010).is_some() => '\u{2010}',
                        '\u{2010}' | '\u{2011}' if f.face.gid(tx[i] as u32).is_none() => '-',
                        c if c > '\u{2ff}' && f.face.gid(c as u32).is_none() && crate::late::awaits(c) => ' ',
                        c => c,
                    };
                    buf.push(c as u32, i as u32)
                }
            }
            let ctx = |x: usize, y: usize| if whole.is_some() { vec![] } else { tx[x..y].iter().map(|c| *c as u32).collect::<Vec<_>>() };
            // An Arabic letter joins its neighbour even in another element or on another line
            let mut before = ctx(r.a.saturating_sub(5), r.a);
            before.reverse();
            buf.set_pre_context_codepoints(&before);
            buf.set_post_context_codepoints(&ctx(r.b, (r.b + 5).min(tx.len())));
            buf.set_direction(if r.up { Direction::TopToBottom } else if rtl { Direction::RightToLeft } else { Direction::LeftToRight });
            let sn = r.sc.short_name().as_bytes();
            let tag = Tag::new(&[sn[0], sn[1], sn[2], sn[3]]);
            buf.set_script(Script::from_iso15924_tag(if r.sc == Us::Common { Tag::new(b"Latn") } else { tag }));
            buf.set_language(lang.clone());
            let mut fl: Vec<Feature> = feats.iter().map(|x| Feature::new(Tag::new(&x.0), x.1, ..)).collect();
            for x in r.fe.iter().chain(st.ligatures.iter()).chain(st.numeric.iter()).chain(st.east_asian.iter()).chain(st.alternates.iter()).chain(alts.iter()).chain(st.feat_low.iter()).chain(st.features.iter()) {
                fl.push(Feature::new(Tag::new(&x.0), x.1, ..))
            }
            // Places come out in 65536ths of a pixel: the corrections of a variable font keep their fractions
            let one = if f.size < 16000.0 { 65536.0 } else { 16.0 };
            let mut sf = ShaperFont::new(&f.face.font).with_scale((f.fine * one).round() as i32);
            let k = f.size / f.face.upem;
            // Advances go through a fixed point scale (16.16, in 64ths of a pixel): at 16 px, a font of 1,000 units advances by a hair more
            let ka = ((k as f64 * 64.0 * 65536.0).round() / 65536.0 / 64.0) as f32;
            // The width of a letter follows the size truncated to a 64th and first falls on a whole unit of the font, unlike its kerning
            let whole = Whole { font: ShaperFont::new(&f.face.font), k: ka * one };
            if !f.face.bitmap {
                sf.set_font_funcs(Some(&whole))
            }
            let (sc, dir) = (buf.script(), buf.direction());
            let mut plans = f.face.plans.borrow_mut();
            let key = harfrust::ShapePlanKey::new(&f.face.font, sc, dir).language(lang.as_ref()).features(&fl);
            let i = plans.iter().position(|p| key.matches(p)).unwrap_or_else(|| {
                if plans.len() >= 32 {
                    plans.remove(0);
                }
                plans.push(harfrust::ShapePlan::new(&f.face.font, dir, sc, lang.as_ref(), &fl));
                plans.len() - 1
            });
            if harfrust::shape(&sf, &mut buf, ShapeOptions::new().features(&fl).plan(Some(&plans[i]))).is_err() {
                continue;
            }
            let k = 1.0 / one;
            let plain = (r.up && f.face.fref.vmtx().is_err()).then(|| f.upright());
            // An image letter advances by the width recorded with its image
            for (g, p) in buf.glyph_infos().iter().zip(buf.glyph_positions()) {
                // Upright, Chromium places the top of the drawing on a whole pixel and follows the table of heights;
                // without this table, all the letters share the same baseline
                let top = if plain.is_some() { Some(f.asc) } else if r.up { f.face.vtop(g.glyph_id, f.size, f.bold) } else { None };
                let lift = if r.up { top.map_or(0.0, |t| t - sf.glyph_v_origin(GlyphId::new(g.glyph_id)).1 as f32 * k) } else { 0.0 };
                out.push(Glyph {
                    id: g.glyph_id,
                    font: f.clone(),
                    adv: if r.up { plain.filter(|_| p.y_advance != 0).unwrap_or(-p.y_advance as f32 * k) } else if f.face.bitmap { f.face.picture_adv(g.glyph_id, f.size).filter(|_| p.x_advance != 0).unwrap_or(p.x_advance as f32 * k) } else { p.x_advance as f32 * k },
                    xo: p.x_offset as f32 * k,
                    yo: -p.y_offset as f32 * k + lift,
                    cl: g.cluster,
                    unsafe_: g.unsafe_to_break(),
                    up: r.up,
                })
            }
        }
        out
    }
}

/// Letter widths: rounded to the unit in a variable font, then to the size truncated to a 64th.
struct Whole<'a> {
    font: ShaperFont<'a, 'a>,
    k: f32,
}
impl harfrust::FontFuncs for Whole<'_> {
    fn glyph_h_advance(&self, _: &ShaperFont, g: GlyphId) -> i32 {
        (self.font.default_glyph_h_advance(g) as f64 * self.k as f64).round() as i32
    }
}

fn ranges(s: &str) -> Vec<(u32, u32)> {
    s.split(',')
        .filter_map(|r| {
            let r = r.trim().replace(' ', "");
            let r = r.strip_prefix("U+").or(r.strip_prefix("u+"))?.to_string();
            if r.contains('?') {
                return Some((u32::from_str_radix(&r.replace('?', "0"), 16).ok()?, u32::from_str_radix(&r.replace('?', "F"), 16).ok()?));
            }
            match r.split_once('-') {
                Some((a, b)) => Some((u32::from_str_radix(a, 16).ok()?, u32::from_str_radix(b, 16).ok()?)),
                None => u32::from_str_radix(&r, 16).ok().map(|x| (x, x)),
            }
        })
        .collect()
}
/// CSS weight on fontconfig's scale, where the distance between two weights is not regular.
fn heft(w: f32) -> f32 {
    const T: [(f32, f32); 11] = [(0.0, 0.0), (100.0, 0.0), (200.0, 40.0), (300.0, 50.0), (350.0, 55.0), (380.0, 75.0), (400.0, 80.0), (500.0, 100.0), (600.0, 180.0), (700.0, 200.0), (800.0, 205.0)];
    let last = [(900.0, 210.0), (1000.0, 215.0)];
    let v: Vec<_> = T.iter().chain(&last).collect();
    let i = v.iter().position(|x| w <= x.0).unwrap_or(v.len() - 1).max(1);
    let (p, q) = (v[i - 1], v[i]);
    p.1 + (q.1 - p.1) * ((w - p.0) / (q.0 - p.0)).clamp(0.0, 1.0)
}

/// Script of a letter, None for the characters common to several. Hiragana and katakana: a single one for fonts.
fn own_script(c: char) -> Option<unicode_script::Script> {
    use unicode_script::{Script as Us, UnicodeScript};
    match c.script() {
        Us::Common | Us::Inherited | Us::Unknown => None,
        Us::Katakana => Some(Us::Hiragana),
        s => Some(s),
    }
}
/// Script that the common characters found at `a` take from the text before them, in the same paragraph.
fn before(tx: &[char], a: usize) -> Option<unicode_script::Script> {
    if own_script(tx[a]).is_some() {
        return None;
    }
    tx[a.saturating_sub(200)..a].iter().rev().find_map(|c| own_script(*c))
}
/// Script of each character from a to b: a common one takes the script of the text before it, or after it at
/// the start; a closing bracket takes the script of its opening bracket.
fn scripts(tx: &[char], a: usize, b: usize) -> Vec<unicode_script::Script> {
    use unicode_script::Script as Us;
    const PAIRS: &str = "()[]{}\u{2329}\u{232a}〈〉《》「」『』【】〔〕〖〗〘〙〚〛（）［］｛｝｟｠｢｣";
    let mut now = before(tx, a);
    let mut out: Vec<Option<Us>> = Vec::with_capacity(b - a);
    let mut open: Vec<(char, usize)> = vec![];
    let mut done = 0;
    for (i, c) in tx[a..b].iter().enumerate() {
        let mut own = own_script(*c);
        if own.is_none() && !c.is_alphanumeric() && *c != ' ' {
            if let Some(k) = PAIRS.chars().position(|p| p == *c) {
                if k % 2 == 0 {
                    open.push((PAIRS.chars().nth(k + 1).unwrap(), i))
                } else if let Some(j) = open.iter().rposition(|o| o.0 == *c) {
                    own = out[open[j].1];
                    open.truncate(j)
                }
            }
        }
        if own.is_some() {
            if now.is_none() {
                out[done..].fill(own)
            }
            now = own;
            done = i
        }
        out.push(now)
    }
    out.into_iter().map(|s| s.unwrap_or(Us::Common)).collect()
}
