// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Words: shaped by harfrust, their letters drawn once in a texture of masks.

use crate::atlas::Shelves;
use crate::emoji::{self, Emojis};
use crate::late;
use crate::path::{Path, cover};
use crate::scene::{Color, Rect, Scene};
use skrifa::instance::{LocationRef, Size};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::{FontRef, GlyphId, MetadataProvider, Tag};
use foldhash::{HashMap, HashMapExt};
use std::rc::Rc;

/// Side of the texture of masks.
pub(crate) const MASKS: u32 = 2048;

/// The faces of the interface, the official app's.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Default)]
pub enum Face {
    #[default]
    Regular,
    Medium,
    Semibold,
    Bold,
    Mono,
    Display,
    /// Of the page drawn beside the first questions, and of nothing else.
    Serif,
}

impl Face {
    fn weight(self) -> f32 {
        match self {
            Face::Regular | Face::Mono => 400.0,
            Face::Medium | Face::Serif => 500.0,
            Face::Semibold | Face::Display => 600.0,
            Face::Bold => 700.0,
        }
    }
    /// The fonts that come with the app, for pages too: documents use the same ones.
    pub fn files(self) -> &'static [&'static [u8]] {
        match self {
            Face::Mono => &[include_bytes!("../fonts/geist-mono-latin.ttf"), include_bytes!("../fonts/geist-mono-latin-ext.ttf"), include_bytes!("../fonts/geist-mono-cyrillic.ttf")],
            Face::Display => &[include_bytes!("../fonts/bricolage-grotesque-latin.ttf"), include_bytes!("../fonts/bricolage-grotesque-latin-ext.ttf")],
            Face::Serif => &[include_bytes!("../fonts/cormorant-garamond-latin.ttf"), include_bytes!("../fonts/cormorant-garamond-latin-ext.ttf"), include_bytes!("../fonts/cormorant-garamond-cyrillic.ttf")],
            _ => &[include_bytes!("../fonts/geist-latin.ttf"), include_bytes!("../fonts/geist-latin-ext.ttf"), include_bytes!("../fonts/geist-cyrillic.ttf"), include_bytes!("../fonts/geist-extra.ttf")],
        }
    }
}

/// A size in points and a face.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Type {
    pub size: f32,
    pub face: Face,
}

pub(crate) struct Loaded {
    pub font: FontRef<'static>,
    shaping: harfrust::Font,
    coords: Vec<skrifa::instance::NormalizedCoord>,
    upem: f32,
    /// Ascent and descent, in ems.
    up: f32,
    down: f32,
}

impl Loaded {
    pub fn open(data: &'static [u8], index: u32, weight: f32) -> Option<Loaded> {
        let font = FontRef::from_index(data, index).ok()?;
        let location = font.axes().location([(Tag::new(b"wght"), weight)]);
        let shaping = harfrust::Font::new(data, index)?.instance_builder().variations([(harfrust::Tag::new(b"wght"), weight)]).build();
        let m = font.metrics(Size::unscaled(), &location);
        let upem = m.units_per_em as f32;
        Some(Loaded { coords: location.coords().to_vec(), up: m.ascent / upem, down: -m.descent / upem, upem, font, shaping })
    }
    fn has(&self, c: char) -> bool {
        self.font.charmap().map(c).is_some_and(|g| g.to_u32() != 0)
    }
}

/// Every font file opened, and which ones each face looks in.
#[derive(Default)]
pub struct Fonts {
    list: Vec<Loaded>,
    faces: HashMap<Face, Vec<usize>>,
    /// The computer's own fonts, looked for when a letter is in none of ours: files not opened yet.
    system: Option<Vec<std::path::PathBuf>>,
    /// Which font a letter was found in, `None` for nowhere.
    found: HashMap<(Face, char), Option<usize>>,
    /// The fonts that came while the app ran: each opened in the weight of a face when it first needs it.
    late: Vec<(&'static [u8], HashMap<Face, usize>)>,
    /// What had come when they were last looked at.
    turn: usize,
}

impl Fonts {
    fn load(&mut self, data: &'static [u8], index: u32, weight: f32) -> Option<usize> {
        self.list.push(Loaded::open(data, index, weight)?);
        Some(self.list.len() - 1)
    }
    fn face(&mut self, face: Face) -> Vec<usize> {
        if let Some(f) = self.faces.get(&face) {
            return f.clone();
        }
        let all: Vec<usize> = face.files().iter().filter_map(|d| self.load(d, 0, face.weight())).collect();
        self.faces.insert(face, all.clone());
        all
    }
    /// The font of a letter: ours, else the first of the computer's that has it.
    fn font_for(&mut self, face: Face, c: char) -> usize {
        if let Some(f) = self.found.get(&(face, c)) {
            return f.unwrap_or(self.faces[&face][0]);
        }
        let ours = self.face(face);
        let mut at = ours.iter().copied().find(|&i| self.list[i].has(c));
        if at.is_none() && !c.is_control() && !c.is_whitespace() {
            at = self.search_late(face, c).or_else(|| (0..self.list.len()).find(|&i| self.list[i].has(c))).or_else(|| self.search_system(face, c));
            if at.is_none() {
                late::miss(c)
            }
        }
        self.found.insert((face, c), at);
        at.unwrap_or(ours[0])
    }
    /// Whether fonts came since the last time.
    fn came(&mut self) -> bool {
        let turn = late::turn();
        if std::mem::replace(&mut self.turn, turn) == turn {
            return false;
        }
        self.late.extend(late::fonts(self.late.len()).into_iter().map(|f| (f, HashMap::new())));
        self.found.retain(|_, f| f.is_some());
        true
    }
    fn search_late(&mut self, face: Face, c: char) -> Option<usize> {
        let n = self.late.iter().position(|l| late::has(l.0, c))?;
        if let Some(i) = self.late[n].1.get(&face) {
            return Some(*i);
        }
        let i = self.load(self.late[n].0, 0, face.weight())?;
        self.late[n].1.insert(face, i);
        Some(i)
    }
    fn search_system(&mut self, face: Face, c: char) -> Option<usize> {
        let files = self.system.get_or_insert_with(system_fonts);
        let found = files.iter().position(|p| {
            let Ok(f) = std::fs::File::open(p) else { return false };
            // SAFETY: fonts of the system are not cut short while they are read.
            let Ok(m) = (unsafe { memmap2::Mmap::map(&f) }) else { return false };
            FontRef::from_index(&m, 0).is_ok_and(|f| f.charmap().map(c).is_some_and(|g| g.to_u32() != 0) && f.outline_glyphs().get(f.charmap().map(c).unwrap()).is_some())
        })?;
        let path = files.remove(found);
        let f = std::fs::File::open(path).ok()?;
        // Opened once and kept until the app ends: a fallback font serves every screen.
        // SAFETY: as above.
        let m: &'static memmap2::Mmap = Box::leak(Box::new(unsafe { memmap2::Mmap::map(&f) }.ok()?));
        self.load(m, 0, face.weight())
    }
}

pub(crate) fn system_fonts() -> Vec<std::path::PathBuf> {
    let home = std::env::var("HOME").unwrap_or_default();
    let dirs: Vec<String> = if cfg!(target_os = "macos") {
        vec!["/System/Library/Fonts".into(), "/Library/Fonts".into(), format!("{home}/Library/Fonts")]
    } else if cfg!(windows) {
        vec![format!("{}\\Fonts", std::env::var("WINDIR").unwrap_or("C:\\Windows".into()))]
    } else {
        vec!["/usr/share/fonts".into(), "/usr/local/share/fonts".into(), format!("{home}/.local/share/fonts")]
    };
    let mut out = vec![];
    let mut todo: Vec<std::path::PathBuf> = dirs.into_iter().map(Into::into).collect();
    while let Some(d) = todo.pop() {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            let p = e.path();
            if kalka_here::is_dir(&p) {
                todo.push(p)
            } else if p.extension().is_some_and(|x| ["ttf", "otf", "ttc"].iter().any(|k| x.eq_ignore_ascii_case(k))) {
                out.push(p)
            }
        }
    }
    out.sort();
    out
}

/// In place of a font: the one of emojis.
const EMOJI: u32 = u32::MAX;

#[derive(Clone, Copy)]
struct Letter {
    font: u32,
    glyph: u32,
    /// Leaning, where its font has no italic.
    leans: bool,
    x: f32,
    y: f32,
}

/// A line of text ready to draw, in points.
pub struct Words {
    letters: Vec<Letter>,
    pub width: f32,
    /// From the top of the line to its baseline, and from there to its bottom.
    pub up: f32,
    pub down: f32,
    size: f32,
    /// Where the caret stands: the byte it is before, and how far it is from the start.
    pub stops: Vec<(usize, f32)>,
    /// Holds the place of emojis whose font is being opened.
    lacks: bool,
}

impl Words {
    /// How far the caret before `byte` is.
    pub fn x_of(&self, byte: usize) -> f32 {
        self.stops.iter().rev().find(|s| s.0 <= byte).map_or(0.0, |s| s.1)
    }
    /// The byte before which a caret nearest to `x` stands.
    pub fn byte_at(&self, x: f32) -> usize {
        self.stops.iter().min_by(|a, b| (a.1 - x).abs().total_cmp(&(b.1 - x).abs())).map_or(0, |s| s.0)
    }
}

pub(crate) struct Upload {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub bytes: Vec<u8>,
}

/// Where a mask is in the texture, and where it goes from the letter's place.
#[derive(Clone, Copy)]
struct Mask {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    left: i32,
    top: i32,
}

#[derive(Hash, PartialEq, Eq)]
enum MaskKey {
    /// Font, glyph, size in 64ths of a pixel, quarter of a pixel, leaning.
    Letter(u32, u32, u32, u8, bool),
    /// A drawing given by who owns it, and its size in pixels.
    Drawing(u64, u32),
    /// An emoji, and its size in pixels.
    Emoji(u32, u32),
}

/// A line as it was asked for: size in bits, face, letter spacing in bits.
type LineKey = (u32, Face, u32);

/// Shapes words and keeps what it shaped for as long as it is drawn.
pub struct Text {
    fonts: Fonts,
    emojis: Emojis,
    lines: HashMap<LineKey, HashMap<Box<str>, (Rc<Words>, u64)>>,
    masks: HashMap<MaskKey, Option<Mask>>,
    shelves: Shelves,
    uploads: Vec<Upload>,
    turn: u64,
    /// The texture had no room for a letter: the next frame starts it again.
    full: bool,
}

impl Default for Text {
    fn default() -> Text {
        Text::new()
    }
}

/// Words as one outline, in the font of a file, from the start of their baseline: to show a font by its
/// name. Can be asked on any thread. `None` when the file is no font, or lacks one of the letters.
pub fn outline_of(font: &[u8], index: u32, words: &str, size: f32) -> Option<Path> {
    outline_at(font, index, words, size, 400.0)
}
/// The same in another weight, for a file that has several.
pub fn outline_at(font: &[u8], index: u32, words: &str, size: f32, weight: f32) -> Option<Path> {
    let f = FontRef::from_index(font, index).ok()?;
    let map = f.charmap();
    if words.chars().any(|c| !c.is_whitespace() && map.map(c).is_none_or(|g| g.to_u32() == 0)) {
        return None;
    }
    let location = f.axes().location([(Tag::new(b"wght"), weight)]);
    let shaping = harfrust::Font::new(font.to_vec(), index)?.instance_builder().variations([(harfrust::Tag::new(b"wght"), weight)]).build();
    let mut buffer = harfrust::Buffer::new();
    for (i, c) in words.char_indices() {
        buffer.push(if c.is_control() { ' ' as u32 } else { c as u32 }, i as u32)
    }
    buffer.guess_segment_properties();
    harfrust::shape(&harfrust::ShaperFont::new(&shaping), &mut buffer, harfrust::ShapeOptions::new()).ok()?;
    let k = size / f.metrics(Size::unscaled(), &location).units_per_em.max(1) as f32;
    let mut all = Path::default();
    let mut x = 0.0;
    for (g, p) in buffer.glyph_infos().iter().zip(buffer.glyph_positions()) {
        let mut path = Path::default();
        if let Some(o) = f.outline_glyphs().get(GlyphId::new(g.glyph_id)) {
            let mut pen = Pen { path: &mut path, k, x: x + p.x_offset as f32 * k, lean: 0.0 };
            o.draw(DrawSettings::unhinted(Size::unscaled(), LocationRef::new(location.coords())), &mut pen).ok()?;
            all.add(path)
        }
        x += p.x_advance as f32 * k
    }
    Some(all)
}

pub(crate) struct Pen<'a> {
    pub path: &'a mut Path,
    pub k: f32,
    pub x: f32,
    /// How far to the right it goes for each unit up.
    pub lean: f32,
}
/// The slope of letters that lean, as browsers give a font without italic.
const LEAN: f32 = 0.2;
impl Pen<'_> {
    fn at(&self, x: f32, y: f32) -> (f32, f32) {
        ((x + y * self.lean) * self.k + self.x, -y * self.k)
    }
}
impl OutlinePen for Pen<'_> {
    fn move_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.at(x, y);
        self.path.move_to(x, y)
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.at(x, y);
        self.path.line_to(x, y)
    }
    fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
        let ((a, b), (x, y)) = (self.at(a, b), self.at(x, y));
        self.path.quad_to(a, b, x, y)
    }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        let ((a, b), (c, d), (x, y)) = (self.at(a, b), self.at(c, d), self.at(x, y));
        self.path.curve_to(a, b, c, d, x, y)
    }
    fn close(&mut self) {
        self.path.close()
    }
}

impl Text {
    pub fn new() -> Text {
        Text { fonts: Fonts::default(), emojis: Emojis::default(), lines: HashMap::new(), masks: HashMap::new(), shelves: Shelves::new(MASKS), uploads: vec![], turn: 0, full: false }
    }

    /// With this font of emojis instead of the computer's.
    pub fn with_emojis(font: &'static [u8]) -> Text {
        Text { emojis: Emojis::with(font), ..Text::new() }
    }

    /// Emojis are on their way: a frame has to be drawn soon to show them.
    pub fn awaits(&self) -> bool {
        self.emojis.awaits()
    }
    /// Takes the emojis that came, after waiting for all of them if asked. `true` when there are.
    pub fn emojis_came(&mut self, wait: bool) -> bool {
        if !self.emojis.awaits() {
            return false;
        }
        let (font, drawn) = self.emojis.arrived(wait);
        if font {
            for l in self.lines.values_mut() {
                l.retain(|_, w| !w.0.lacks)
            }
        }
        font || !drawn.is_empty()
    }

    /// Between two frames: forgets the lines no frame drew for a while. `true` when the last one lacked
    /// letters and has to be drawn again.
    pub fn next_frame(&mut self) -> bool {
        self.turn += 1;
        if self.turn.is_multiple_of(256) {
            let from = self.turn - 256;
            for l in self.lines.values_mut() {
                l.retain(|_, w| w.1 >= from)
            }
        }
        if std::mem::take(&mut self.full) {
            self.masks.clear();
            self.shelves.clear();
            self.uploads.clear();
            return true;
        }
        let came = self.fonts.came();
        if came {
            self.lines.clear()
        }
        self.emojis_came(false) || came
    }
    pub(crate) fn uploads(&mut self) -> Vec<Upload> {
        std::mem::take(&mut self.uploads)
    }

    /// One line of words. The same ones asked again cost a look-up.
    pub fn words(&mut self, text: &str, font: Type, spacing: f32) -> Rc<Words> {
        let key = (font.size.to_bits(), font.face, spacing.to_bits());
        if let Some(w) = self.lines.get_mut(&key).and_then(|l| l.get_mut(text)) {
            w.1 = self.turn;
            return w.0.clone();
        }
        let w = Rc::new(self.shape(text, font, spacing));
        self.lines.entry(key).or_default().insert(text.into(), (w.clone(), self.turn));
        w
    }

    /// One line of words of which some parts are in another face or lean: the bytes of each, in their order.
    pub fn mixed(&mut self, text: &str, font: Type, spacing: f32, parts: &[(std::ops::Range<usize>, Face, bool)]) -> Rc<Words> {
        if parts.is_empty() {
            return self.words(text, font, spacing);
        }
        let first = self.words("", font, spacing);
        let mut out = Words { letters: vec![], width: 0.0, up: first.up, down: first.down, size: font.size, stops: vec![], lacks: false };
        let mut add = |a: usize, b: usize, face: Face, leans: bool| {
            let Some(s) = text.get(a..b).filter(|s| !s.is_empty()) else { return };
            let w = self.words(s, Type { face, ..font }, spacing);
            out.letters.extend(w.letters.iter().map(|l| Letter { x: l.x + out.width, leans, ..*l }));
            // The end of each is the start of the next.
            out.stops.extend(w.stops.iter().filter(|x| x.0 < s.len()).map(|x| (x.0 + a, x.1 + out.width)));
            out.width += w.width;
            out.lacks |= w.lacks
        };
        let mut at = 0;
        for (r, face, leans) in parts {
            add(at, r.start, font.face, false);
            add(r.start.max(at), r.end, *face, *leans);
            at = at.max(r.end)
        }
        add(at, text.len(), font.face, false);
        out.stops.push((text.len(), out.width));
        Rc::new(out)
    }

    fn shape(&mut self, text: &str, font: Type, spacing: f32) -> Words {
        let first = self.fonts.face(font.face)[0];
        let (up, down) = (self.fonts.list[first].up * font.size, self.fonts.list[first].down * font.size);
        let mut out = Words { letters: vec![], width: 0.0, up, down, size: font.size, stops: vec![], lacks: false };
        // Runs of one font.
        let mut runs: Vec<(usize, usize, usize)> = vec![];
        // Where emojis start: no caret stands inside one.
        let mut starts = vec![];
        let mut after = 0;
        for (i, c) in text.char_indices() {
            if i < after {
                continue;
            }
            if let Some(n) = emoji::length(&text[i..]) {
                let known = self.emojis.font().map(|l| l.has(c));
                if known != Ok(false) && known != Err(false) {
                    after = i + n;
                    starts.push(i);
                    out.lacks |= known.is_err();
                    match runs.last_mut() {
                        Some(r) if r.2 == EMOJI as usize => r.1 = after,
                        _ => runs.push((i, after, EMOJI as usize)),
                    }
                    continue;
                }
            }
            let joins = c.is_whitespace() || matches!(c, '\u{200d}' | '\u{fe0e}' | '\u{fe0f}' | '\u{300}'..='\u{36f}');
            let f = match runs.last() {
                Some(r) if joins && r.2 == EMOJI as usize => first,
                Some(r) if joins => r.2,
                _ => self.fonts.font_for(font.face, c),
            };
            match runs.last_mut() {
                Some(r) if r.2 == f => r.1 = i + c.len_utf8(),
                _ => runs.push((i, i + c.len_utf8(), f)),
            }
        }
        // Digits of one width: a number that changes does not move what follows.
        let digits = [harfrust::Feature::new(harfrust::Tag::new(b"tnum"), 1, ..)];
        let size = font.size;
        for (a, b, f) in runs {
            let emoji = f == EMOJI as usize;
            let font = if emoji { self.emojis.font().ok() } else { Some(&self.fonts.list[f]) };
            let Some(l) = font else {
                // About as wide as they will be, so that little moves when they come.
                for i in starts.iter().filter(|i| (a..b).contains(*i)) {
                    out.stops.push((*i, out.width));
                    out.width += size * 1.25 + spacing
                }
                continue;
            };
            let mut buffer = harfrust::Buffer::new();
            for (i, c) in text[a..b].char_indices() {
                buffer.push(if c.is_control() || c > '\u{2ff}' && late::awaits(c) && !l.has(c) { ' ' as u32 } else { c as u32 }, (a + i) as u32)
            }
            buffer.guess_segment_properties();
            if harfrust::shape(&harfrust::ShaperFont::new(&l.shaping), &mut buffer, harfrust::ShapeOptions::new().features(&digits)).is_err() {
                continue;
            }
            let k = size / l.upem;
            for (g, p) in buffer.glyph_infos().iter().zip(buffer.glyph_positions()) {
                let at = g.cluster as usize;
                if out.stops.last().is_none_or(|s| s.0 != at) && (!emoji || starts.binary_search(&at).is_ok()) {
                    out.stops.push((at, out.width))
                }
                out.letters.push(Letter { leans: false, font: f as u32, glyph: g.glyph_id, x: out.width + p.x_offset as f32 * k, y: -p.y_offset as f32 * k });
                out.width += p.x_advance as f32 * k + spacing
            }
        }
        out.stops.push((text.len(), out.width));
        out.stops.sort_by_key(|s| s.0);
        out
    }

    /// Draws a line whose baseline starts at `(x, y)`, in points.
    pub fn draw(&mut self, scene: &mut Scene, words: &Words, x: f32, y: f32, color: Color) {
        let k = scene.scale;
        let base = (y * k).round();
        let sight = scene.sight();
        for l in &words.letters {
            let at = (x + l.x) * k;
            if at > (sight.right() + words.size) * k || at < (sight.x - words.size * 2.0) * k {
                continue;
            }
            if l.font == EMOJI {
                let size = words.size * k;
                let most = (size.round() as u32).clamp(1, emoji::MOST);
                if let Some(m) = self.emoji(l.glyph, most) {
                    // One larger than what is drawn is that one enlarged.
                    let more = if size.round() as u32 > most { size / most as f32 } else { 1.0 };
                    let r = Rect::new(at.round() + m.left as f32 * more, base + (l.y * k).round() + m.top as f32 * more, m.w as f32 * more, m.h as f32 * more);
                    scene.emoji(r, m.uv(), color)
                }
                continue;
            }
            let quarter = ((at - at.floor()) * 4.0) as u8;
            let size = words.size * k;
            let key = MaskKey::Letter(l.font, l.glyph, (size * 64.0) as u32, quarter, l.leans);
            let Some(m) = self.mask(key, |fonts| {
                let f = &fonts.list[l.font as usize];
                let mut path = Path::default();
                let glyph = f.font.outline_glyphs().get(GlyphId::new(l.glyph))?;
                let mut pen = Pen { path: &mut path, k: size / f.upem, x: quarter as f32 / 4.0, lean: if l.leans { LEAN } else { 0.0 } };
                glyph.draw(DrawSettings::unhinted(Size::unscaled(), LocationRef::new(&f.coords)), &mut pen).ok()?;
                path.close();
                Some(path)
            }) else {
                continue;
            };
            put(scene, m, at.floor(), base + (l.y * k).round(), color)
        }
    }

    /// Draws words that read upwards, from `(x, y)` at the start of their baseline.
    pub fn draw_up(&mut self, scene: &mut Scene, words: &Words, x: f32, y: f32, color: Color) {
        // Drawn on their side in a scene of their own, then each letter is turned.
        let mut flat = Scene::new(scene.scale);
        self.draw(&mut flat, words, 0.0, 0.0, color);
        let k = scene.scale;
        for q in flat.levels.into_iter().flatten() {
            let r = q.rect;
            scene.turned(Rect::new((x * k).round() + r.y, (y * k).round() - r.right(), r.h, r.w), q)
        }
    }

    /// Draws an icon or another drawing in one colour, kept under `id`. `path` gives its outline for a
    /// side in physical pixels.
    pub fn drawing(&mut self, scene: &mut Scene, id: u64, r: Rect, color: Color, path: impl FnOnce(f32) -> Path) {
        let k = scene.scale;
        let side = r.w * k;
        if let Some(m) = self.mask(MaskKey::Drawing(id, (side * 64.0) as u32), |_| Some(path(side))) {
            put(scene, m, (r.x * k).round(), (r.y * k).round(), color)
        }
    }

    fn mask(&mut self, key: MaskKey, path: impl FnOnce(&Fonts) -> Option<Path>) -> Option<Mask> {
        if let Some(m) = self.masks.get(&key) {
            return *m;
        }
        let p = path(&self.fonts);
        let made = p.and_then(|p| Some((p.bounds()?, p))).filter(|(b, _)| b[2] > b[0] && b[3] > b[1]);
        let Some((b, p)) = made else {
            self.masks.insert(key, None);
            return None;
        };
        let (w, h) = ((b[2] - b[0]) as u32, (b[3] - b[1]) as u32);
        let Some((x, y)) = self.shelves.take(w, h) else {
            self.full = true;
            return None;
        };
        self.uploads.push(Upload { x, y, w, h, bytes: cover(&p, b[0], b[1], w as usize, h as usize) });
        let m = Mask { x, y, w, h, left: b[0], top: b[1] };
        self.masks.insert(key, Some(m));
        Some(m)
    }

    /// Where the first of the four planes of an emoji is; `None` until it is drawn.
    fn emoji(&mut self, glyph: u32, size: u32) -> Option<Mask> {
        let key = MaskKey::Emoji(glyph, size);
        if let Some(m) = self.masks.get(&key) {
            return *m;
        }
        let d = self.emojis.get(glyph, size)?;
        let Some((x, y)) = self.shelves.take(d.w * 4, d.h) else {
            self.full = true;
            return None;
        };
        self.uploads.push(Upload { x, y, w: d.w * 4, h: d.h, bytes: d.planes.clone() });
        let m = Mask { x, y, w: d.w, h: d.h, left: d.left, top: d.top };
        self.masks.insert(key, Some(m));
        Some(m)
    }
}

impl Mask {
    fn uv(&self) -> [f32; 4] {
        [self.x as f32, self.y as f32, (self.x + self.w) as f32, (self.y + self.h) as f32]
    }
}

fn put(scene: &mut Scene, m: Mask, x: f32, y: f32, color: Color) {
    scene.mask(Rect::new(x + m.left as f32, y + m.top as f32, m.w as f32, m.h as f32), m.uv(), color)
}

#[cfg(test)]
mod tests {
    use super::*;

    const UI: Type = Type { size: 13.0, face: Face::Regular };

    #[test]
    fn carets_stand_between_letters() {
        let mut t = Text::new();
        let w = t.words("Kalka é", UI, 0.0);
        assert_eq!(w.stops.first(), Some(&(0, 0.0)));
        assert_eq!(w.stops.last(), Some(&("Kalka é".len(), w.width)));
        assert_eq!(w.stops.len(), 8);
        assert_eq!(w.byte_at(w.x_of(3) + 0.4), 3);
    }

    #[test]
    fn a_font_draws_its_own_name() {
        let font = Face::Display.files()[0];
        let b = outline_of(font, 0, "Kalka", 100.0).unwrap().bounds().unwrap();
        assert!(b[2] > 200 && b[1] < -60 && b[3] <= 3, "{b:?}");
        assert!(outline_of(font, 0, "東京", 100.0).is_none(), "it lacks them");
        assert!(outline_of(b"not a font", 0, "Kalka", 100.0).is_none());
    }

    #[test]
    fn a_bolder_face_is_wider() {
        let mut t = Text::new();
        let thin = t.words("Components", UI, 0.0).width;
        assert!(t.words("Components", Type { face: Face::Bold, ..UI }, 0.0).width > thin);
        assert!((t.words("Components", UI, 1.0).width - thin - 10.0).abs() < 0.01);
    }

    #[test]
    fn the_same_line_is_shaped_once() {
        let mut t = Text::new();
        assert!(Rc::ptr_eq(&t.words("Fill", UI, 0.0), &t.words("Fill", UI, 0.0)));
    }
}
