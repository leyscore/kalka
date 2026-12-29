//! Lines of text: shaping, breaks, bidi, vertical alignment.
use crate::boxes::*;
use crate::fonts::Glyph;
use crate::geom::Rect;
use crate::hash::HashMap;
use crate::layout::*;
use crate::style::*;
use std::rc::Rc;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum IK {
    Text,
    Tab,
    Open,
    Close,
    Atom,
    Float,
    Oof,
    Br,
}
pub struct It {
    pub k: IK,
    pub a: usize,
    pub b: usize,
    pub bx: B,
    pub st: Rc<Style>,
    pub lev: u8,
    pub gl: Rc<Vec<Glyph>>,
    /// Open element that contains this one
    pub up: usize,
}
const NO: usize = usize::MAX;
/// End (`Li::b`) of an edge that is not one: split box, reopened or closed around a cloned box
const GHOST: usize = usize::MAX;
pub struct Ifc {
    pub tx: Vec<char>,
    pub rtx: Rc<Words>,
    /// See `Words::map`
    map: Vec<(u32, u32)>,
    pub it: Vec<It>,
    /// Possible break before the character: 1 yes, 2 with a hyphen
    /// Allowed breaks before each character: 1 yes, 2 with a hyphen, 3 and 4: the same, only if the word group does not fit (`loose`)
    pub brk: Vec<u8>,
    /// Places where a swallowed space allows a line break
    opens: Vec<usize>,
    /// Start of the last word of the paragraph: automatic hyphenation only breaks it at the start of a line
    last: usize,
    pub loose: std::cell::Cell<bool>,
    pub phrase: bool,
    /// Grapheme boundaries
    gb: Vec<bool>,
    /// Cumulated advances
    px: Vec<f64>,
    uns: Vec<bool>,
    /// Base level per paragraph: (end, level)
    paras: Vec<(usize, u8)>,
    bidi: bool,
    empty: bool,
    /// At least one annotation
    ruby: bool,
    /// Ruby columns that can wrap: opening and closing pieces, breaks in the base
    rcut: Vec<(usize, usize, Vec<usize>)>,
    /// In the style of the first line
    fl: bool,
    /// White space added before these characters, lost if the line breaks there
    asp: Vec<(usize, f32)>,
    /// The end of each line must be exact: `text-align` places it, or stretches up to it
    exact: bool,
}
/// Glyphs of the characters `a..b`, in writing direction.
fn slice(g: &[Glyph], rtl: bool, a: usize, b: usize) -> &[Glyph] {
    let (i, j) = if rtl { (g.partition_point(|x| x.cl as usize >= b), g.partition_point(|x| x.cl as usize >= a)) } else { (g.partition_point(|x| (x.cl as usize) < a), g.partition_point(|x| (x.cl as usize) < b)) };
    &g[i.min(j)..j]
}
fn within(it: &It, a: usize, b: usize) -> &[Glyph] {
    slice(&it.gl, it.lev % 2 == 1, a, b)
}
impl Ifc {
    pub fn bk(&self, i: usize) -> u8 {
        match self.brk[i] {
            v @ (3 | 4) => if self.loose.get() { v - 2 } else { 0 },
            v => v,
        }
    }
    /// Can a piece of `it` stop before `b` without being shaped again? The space that a line loses at its
    /// end was there when the text was shaped: as in Chromium, the kerning with it stays, unless `exact`.
    fn ends(&self, it: &It, b: usize) -> bool {
        b == it.b || !self.uns[b] || !self.exact && self.tx[b] == ' '
    }
    pub fn empty(&self) -> bool {
        self.empty
    }
    fn base(&self, p: usize) -> u8 {
        self.paras.iter().find(|x| p < x.0).or(self.paras.last()).map(|x| x.1).unwrap_or(0)
    }
}
fn same_font(a: &Style, b: &Style) -> bool {
    a.font_size == b.font_size
        && a.weight == b.weight
        && a.fstyle == b.fstyle
        && a.family == b.family
        && a.letter == b.letter
        && a.word == b.word
        && a.caps == b.caps
        && a.font_pos == b.font_pos
        && a.stretch == b.stretch
        && a.features == b.features
        && a.feat_low == b.feat_low
        && a.variations == b.variations
        && a.ligatures == b.ligatures
        && a.numeric == b.numeric
        && a.east_asian == b.east_asian
        && a.alternates == b.alternates
        && a.alt_names == b.alt_names
        && a.lang_ov == b.lang_ov
        && a.kerning == b.kerning
        && a.size_adjust == b.size_adjust
        && a.palette == b.palette
        && a.lang == b.lang
        && a.emoji_variant == b.emoji_variant
        && a.orient == b.orient
        && a.combine == b.combine
}
/// Pairs of ASCII characters between which Chromium breaks.
fn ascii_break(prev2: Option<char>, a: char, b: char) -> bool {
    match a {
        '-' => {
            if b.is_ascii_digit() {
                return prev2.is_some_and(|c| c.is_alphanumeric());
            }
            !matches!(b, '!' | '$' | ')' | ',' | '.' | '/' | ':' | ';' | '?' | ']' | '}')
        }
        '?' => !matches!(b, '!' | '"' | '\'' | ')' | ',' | '.' | '/' | ':' | ';' | '?' | ']' | '}'),
        '!' | '"' | '#' | '%' | '&' | ')' | '*' | '+' | ',' | '.' | ':' | ';' | '=' | '>' | '\\' | ']' | '|' | '}' | '~' => matches!(b, '(' | '<' | '[' | '{'),
        _ => false,
    }
}
/// Break between two ASCII signs under `word-break: break-all`.
fn ascii_break_all(a: char, b: char) -> bool {
    match a {
        '$' => b == '%',
        '\'' | '(' | '[' | '{' => false,
        '"' | '\\' => matches!(b, '(' | '<' | '[' | '{') || a == '\\' && b == '%',
        _ => {
            !(matches!(b, '!' | ')' | ',' | '.' | '/' | ':' | ';' | '?' | ']' | '}')
                || matches!(b, '"' | '\'') && a != '-'
                || b == '%' && !matches!(a, '!' | '%' | '?' | '-')
                || b == '$' && matches!(a, ',' | '.' | ':' | ';' | '-')
                || b == '\\' && matches!(a, ',' | '.' | ':' | ';'))
        }
    }
}
fn wide(c: char) -> bool {
    matches!(c as u32, 0x2E80..=0x312F | 0x3190..=0xA4CF | 0xF900..=0xFAFF | 0xFE30..=0xFE4F | 0xFF00..=0xFF60 | 0xFFE0..=0xFFE6 | 0x20000..=0x3FFFD)
}
fn cjk(c: char) -> bool {
    matches!(c as u32, 0x2E80..=0x2FDF | 0x3005..=0x3007 | 0x3021..=0x3029 | 0x3031..=0x312F | 0x3190..=0xA4CF | 0xF900..=0xFAFF | 0x20000..=0x3FFFD)
}
fn rtl_char(c: char) -> bool {
    matches!(c as u32, 0x590..=0x8FF | 0x200F | 0x202B | 0x202E | 0x2067 | 0xFB1D..=0xFDFF | 0xFE70..=0xFEFF | 0x10800..=0x10FFF | 0x1E800..=0x1EFFF)
}
/// Letter of a cursive script: letter spacing does not touch it.
fn cursive(c: char) -> bool {
    use unicode_script::{Script as S, UnicodeScript};
    c >= '\u{600}' && matches!(c.script(), S::Arabic | S::Syriac | S::Mandaic | S::Mongolian | S::Nko | S::Phags_Pa | S::Hanifi_Rohingya | S::Adlam | S::Manichaean | S::Psalter_Pahlavi | S::Sogdian | S::Chorasmian)
}
/// Character that does not separate from the previous one.
pub(crate) fn joins(c: char) -> bool {
    use unicode_properties::{GeneralCategoryGroup as G, UnicodeGeneralCategory};
    matches!(c.general_category_group(), G::Mark) || matches!(c, '\u{200d}' | '\u{e33}' | '\u{eb3}')
}
fn invisible(c: char) -> bool {
    matches!(c as u32, 0xAD | 0x200B..=0x200F | 0x2028..=0x202E | 0x2060..=0x2069 | 0xFEFF)
}
/// Other spaces (U+3000...): hang at the end of the line, or break one by one with break-spaces.
fn espace(c: char) -> bool {
    matches!(c as u32, 0x1680 | 0x2000..=0x2006 | 0x2008..=0x200A | 0x205F | 0x3000)
}
/// Space that the end of the line removes.
fn soft(st: &Style, c: char) -> bool {
    c == ' ' && matches!(st.ws, WsCollapse::Collapse | WsCollapse::PreserveBreaks)
}
/// Capital at the start of a word: a single title case letter, even for a ligature.
fn title(c: char, o: &mut Vec<char>) {
    match c {
        'ǆ' | 'ǅ' | 'Ǆ' => o.push('ǅ'),
        'ǉ' | 'ǈ' | 'Ǉ' => o.push('ǈ'),
        'ǌ' | 'ǋ' | 'Ǌ' => o.push('ǋ'),
        'ǳ' | 'ǲ' | 'Ǳ' => o.push('ǲ'),
        'ŉ' => o.extend("ʼN".chars()),
        '\u{10d0}'..='\u{10ff}' => o.push(c),
        '\u{1f80}'..='\u{1faf}' => o.push(char::from_u32(c as u32 | 8).unwrap()),
        '\u{1fb3}' | '\u{1fc3}' | '\u{1ff3}' => o.push(char::from_u32(c as u32 + 9).unwrap()),
        c => {
            let mut u = c.to_uppercase();
            o.extend(u.next());
            for x in u {
                o.extend(x.to_lowercase())
            }
        }
    }
}
/// Mathematical italic letter.
fn math(c: char) -> char {
    let at = |b: u32, z: char| char::from_u32(b + c as u32 - z as u32).unwrap();
    match c {
        'h' => 'ℎ',
        'A'..='Z' => at(0x1D434, 'A'),
        'a'..='z' => at(0x1D44E, 'a'),
        'Α'..='Ρ' | 'Σ'..='Ω' => at(0x1D6E2, 'Α'),
        'α'..='ω' => at(0x1D6FC, 'α'),
        'ı' => '\u{1D6A4}',
        'ȷ' => '\u{1D6A5}',
        'ϴ' => '\u{1D6F3}',
        '∇' => '\u{1D6FB}',
        '∂' => '\u{1D715}',
        'ϵ' => '\u{1D716}',
        'ϑ' => '\u{1D717}',
        'ϰ' => '\u{1D718}',
        'ϕ' => '\u{1D719}',
        'ϱ' => '\u{1D71A}',
        'ϖ' => '\u{1D71B}',
        c => c,
    }
}
/// Greek capitals: without accent, but the diaeresis stays or appears.
fn greek_upper(t: &[char]) -> Vec<char> {
    use unicode_normalization::UnicodeNormalization;
    let mut o: Vec<char> = vec![];
    let mut hiatus = false;
    let mut i = 0;
    while i < t.len() {
        let mut d: Vec<char> = std::iter::once(t[i]).nfd().collect();
        i += 1;
        while i < t.len() && unicode_normalization::char::is_combining_mark(t[i]) {
            d.extend(std::iter::once(t[i]).nfd());
            i += 1
        }
        let l = d[0];
        if !matches!(l, 'Α'..='ω') {
            for c in d {
                o.extend(c.to_uppercase())
            }
            hiatus = false;
            continue;
        }
        let accent = d.iter().any(|c| matches!(c, '\u{301}' | '\u{300}' | '\u{342}'));
        let dial = d.contains(&'\u{308}');
        let u = l.to_uppercase().next().unwrap();
        let alone = u == 'Η' && accent && !o.last().is_some_and(|c| c.is_alphabetic()) && !t.get(i).is_some_and(|c| c.is_alphabetic());
        o.push(match u {
            'Ι' if dial || hiatus => 'Ϊ',
            'Υ' if dial || hiatus => 'Ϋ',
            'Η' if alone => 'Ή',
            u => u,
        });
        if d.contains(&'\u{345}') {
            o.push('Ι')
        }
        o.extend(d[1..].iter().filter(|c| !matches!(**c, '\u{300}' | '\u{301}' | '\u{304}' | '\u{306}' | '\u{308}' | '\u{313}' | '\u{314}' | '\u{342}' | '\u{343}' | '\u{345}')));
        hiatus = accent && !dial && matches!(u, 'Α' | 'Ε' | 'Η' | 'Ι' | 'Ο' | 'Υ' | 'Ω')
    }
    o
}
pub fn transform(st: &Style, t: &[char], prev_word: &mut bool) -> Vec<char> {
    let (k, fw, kana) = st.ttransform;
    let mut o: Vec<char> = Vec::with_capacity(t.len());
    let tr = st.lang.starts_with("tr") || st.lang.starts_with("az");
    let lt = st.lang.starts_with("lt");
    let nl = st.lang.starts_with("nl");
    let above = |i: usize| t.get(i).is_some_and(|c| matches!(c, '\u{300}' | '\u{301}' | '\u{303}'));
    if k == 2 && st.lang.starts_with("el") {
        o = greek_upper(t)
    } else {
        for (i, &c) in t.iter().enumerate() {
            match k {
                2 => match c {
                    'i' if tr => o.push('İ'),
                    '\u{307}' if lt && i > 0 && matches!(t[i - 1], 'i' | 'j' | 'į') => {}
                    c => o.extend(c.to_uppercase()),
                },
                3 => match c {
                    'I' if tr && t.get(i + 1) == Some(&'\u{307}') => o.push('i'),
                    '\u{307}' if tr && i > 0 && t[i - 1] == 'I' => {}
                    'I' if tr => o.push('ı'),
                    'İ' if tr => o.push('i'),
                    'I' | 'J' | 'Į' if lt && above(i + 1) => {
                        o.extend(c.to_lowercase());
                        o.push('\u{307}')
                    }
                    'Ì' if lt => o.extend("i\u{307}\u{300}".chars()),
                    'Í' if lt => o.extend("i\u{307}\u{301}".chars()),
                    'Ĩ' if lt => o.extend("i\u{307}\u{303}".chars()),
                    'Σ' => {
                        let bef = i > 0 && t[i - 1].is_alphabetic();
                        let aft = t.get(i + 1).is_some_and(|c| c.is_alphabetic());
                        o.push(if bef && !aft { 'ς' } else { 'σ' })
                    }
                    c => o.extend(c.to_lowercase()),
                },
                1 => {
                    let l = c.is_alphanumeric();
                    if l && !*prev_word {
                        if tr && c == 'i' { o.push('İ') } else { title(c, &mut o) }
                    } else if c == 'j' && nl && i > 0 && matches!(t[i - 1], 'i' | 'I') && (i < 2 || !t[i - 2].is_alphanumeric()) {
                        // The Dutch "ij" is a single letter
                        o.push('J')
                    } else {
                        o.push(c)
                    }
                    *prev_word = l || (*prev_word && (matches!(c, '\'' | '’' | '\u{ad}' | '_' | '·' | '‧') || invisible(c) || unicode_normalization::char::is_combining_mark(c)))
                }
                4 if t.len() == 1 => o.push(math(c)),
                _ => o.push(c),
            }
        }
    }
    if fw {
        for c in o.iter_mut() {
            *c = match *c as u32 {
                v @ 0x21..=0x7E => char::from_u32(v + 0xFEE0).unwrap(),
                _ => *c,
            }
        }
    }
    if kana {
        const S: &str = "ぁぃぅぇぉゕゖっゃゅょゎァィゥェォヵヶッャュョヮ";
        const L: &str = "あいうえおかけつやゆよわアイウエオカケツヤユヨワ";
        for c in o.iter_mut() {
            if let Some(i) = S.chars().position(|x| x == *c) {
                *c = L.chars().nth(i).unwrap()
            }
        }
    }
    o
}

/// Physical sides of a line: above, right, below, left.
pub fn sides(wm: Wm) -> [usize; 4] {
    match wm {
        Wm::Htb => [0, 1, 2, 3],
        Wm::Slr => [3, 0, 1, 2],
        _ => [1, 2, 3, 0],
    }
}
/// Physical position of a piece of line: x to the right of the line, y downwards.
pub fn line_phys(wm: Wm, x: f32, y: f32, w: f32, h: f32, lw: f32, lh: f32) -> (f32, f32) {
    match wm {
        Wm::Htb => (x, y),
        Wm::Slr => (y, lw - x - w),
        _ => (lh - y - h, x),
    }
}

struct Bld<'a, 'b> {
    l: &'a L<'b>,
    fl: bool,
    f: Ifc,
    up: usize,
    /// The last character is a space that absorbs the following ones
    sp: bool,
    pend: bool,
    ctl: Vec<(Vec<char>, Vec<char>)>,
    word: bool,
}
impl Bld<'_, '_> {
    fn st(&self, b: &B) -> Rc<Style> {
        if self.fl { b.fl.clone().unwrap_or(b.st.clone()) } else { b.st.clone() }
    }
    fn push(&mut self, k: IK, a: usize, bx: &B, st: Rc<Style>) {
        let b = self.f.tx.len();
        self.f.it.push(It { k, a, b, bx: bx.clone(), st, lev: 0, gl: Rc::default(), up: self.up })
    }
    /// A space that collapses goes away before the end of the text or a line break: it leaves no kerning.
    fn trim(&mut self) {
        let f = &mut self.f;
        for n in (0..f.it.len()).rev() {
            let it = &f.it[n];
            match it.k {
                IK::Open | IK::Close | IK::Oof | IK::Float => continue,
                IK::Text if it.b == it.a => continue,
                IK::Text if soft(&it.st, f.tx[it.b - 1]) => {}
                _ => return,
            }
            let k = it.b - 1;
            f.tx.remove(k);
            for t in &mut f.it[n..] {
                t.a -= (t.a > k) as usize;
                t.b -= (t.b > k) as usize
            }
            f.opens.iter_mut().for_each(|o| *o -= (*o > k) as usize);
            f.map.iter_mut().for_each(|m| m.0 -= (m.0 as usize > k) as u32);
            f.map.dedup_by(|b, a| a.0 == b.0 && { *a = *b; true });
            if f.it[n].a == f.it[n].b {
                f.it.remove(n);
                f.it[n..].iter_mut().map(|t| &mut t.up).chain([&mut self.up]).for_each(|u| *u -= (*u != NO && *u > n) as usize)
            }
            return;
        }
    }
    fn brk(&mut self, bx: &B, st: Rc<Style>) {
        self.trim();
        for c in self.ctl.iter().rev() {
            self.f.tx.extend(&c.1)
        }
        let a = self.f.tx.len();
        self.f.tx.push('\n');
        self.push(IK::Br, a, bx, st);
        for c in &self.ctl {
            self.f.tx.extend(&c.0)
        }
        self.sp = true;
        self.f.empty = false
    }
    fn go(&mut self, kids: &[B]) {
        for k in kids {
            if k.oof() {
                let a = self.f.tx.len();
                self.push(IK::Oof, a, k, k.st.clone());
                continue;
            }
            if k.floating() {
                let a = self.f.tx.len();
                self.push(IK::Float, a, k, k.st.clone());
                continue;
            }
            match &k.k {
                K::Text(t) => {
                    let st = self.st(k);
                    let t2;
                    let t: &[char] = if st.ttransform != (0, false, false) {
                        t2 = transform(&st, t, &mut self.word);
                        &t2
                    } else {
                        self.word = t.last().is_some_and(|c| c.is_alphanumeric());
                        t
                    };
                    let hid: Vec<char>;
                    let t = match st.veil {
                        Some(v) if t.iter().any(|c| !c.is_whitespace()) => {
                            hid = t.iter().map(|c| if *c == '\n' { '\n' } else { v }).collect();
                            &hid[..]
                        }
                        _ => t,
                    };
                    let from = if t.len() == k.text().unwrap().len() { None } else { Some(origins(&st, k.text().unwrap(), t.len())) };
                    self.text(k, st, t, from)
                }
                K::Br => {
                    let st = self.st(k);
                    self.brk(k, st);
                    self.word = false
                }
                K::Inline => {
                    let st = self.st(k);
                    let c = ctls(&st);
                    let a = self.f.tx.len();
                    self.push(IK::Open, a, k, st.clone());
                    let me = self.f.it.len() - 1;
                    if let Some(c) = &c {
                        self.f.tx.extend(&c.0);
                        self.f.it[me].b = self.f.tx.len();
                        self.ctl.push(c.clone())
                    }
                    let save = std::mem::replace(&mut self.up, me);
                    if annot(k).is_some() {
                        self.go(&k.kids[..k.kids.len() - 1]);
                        self.f.empty = false;
                        self.f.ruby = true
                    } else {
                        self.go(&k.kids)
                    }
                    let a = self.f.tx.len();
                    if let Some(c) = &c {
                        self.f.tx.extend(&c.1);
                        self.ctl.pop();
                    }
                    self.push(IK::Close, a, k, st.clone());
                    self.up = save;
                    let ax = Ax::of(&st);
                    let nz = |i: usize| st.border[i].width() != 0.0 || !st.padding[i].is_zero() || !matches!(&st.margin[i], Size::Auto) && !matches!(&st.margin[i], Size::Len(l) if l.is_zero());
                    if (k.edges.0 && nz(ax.is)) || (k.edges.1 && nz(ax.ie)) {
                        self.f.empty = false
                    }
                }
                _ => {
                    let a = self.f.tx.len();
                    self.f.tx.push('\u{fffc}');
                    let st = self.st(k);
                    self.push(IK::Atom, a, k, st);
                    self.sp = false;
                    self.word = false;
                    self.f.empty = false
                }
            }
        }
    }
    /// The next character comes from number `s` of the text node.
    fn from(&mut self, s: u32) {
        let i = self.f.tx.len() as u32;
        let m = &mut self.f.map;
        while m.last().is_some_and(|l| l.0 >= i) {
            m.pop();
        }
        if m.last().is_none_or(|l| l.1 + i - l.0 != s) {
            m.push((i, s))
        }
    }
    fn text(&mut self, k: &B, st: Rc<Style>, t: &[char], from: Option<Vec<u32>>) {
        let src = |i: usize| k.src.1 + from.as_ref().map_or(i as u32, |f| f[i]);
        use WsCollapse::*;
        let mut a = self.f.tx.len();
        let mut i = 0;
        let n = t.len();
        let flush = |s: &mut Self, a: &mut usize| {
            if s.f.tx.len() > *a {
                s.push(IK::Text, *a, k, st.clone());
            }
            *a = s.f.tx.len()
        };
        while i < n {
            let c = t[i];
            let c = if c == '\r' { if st.ws == Collapse { ' ' } else { '\r' } } else { c };
            match st.ws {
                Collapse | PreserveBreaks if matches!(c, ' ' | '\t' | '\n') => {
                    let s = i;
                    while i < n && matches!(t[i], ' ' | '\t' | '\n' | '\r') {
                        i += 1
                    }
                    let nl = t[s..i].iter().filter(|c| **c == '\n').count();
                    if nl > 0 && st.ws == PreserveBreaks {
                        // The spaces around the line break disappear
                        if self.sp && self.f.tx.len() > a && self.f.tx.last() == Some(&' ') {
                            self.f.tx.pop();
                        }
                        flush(self, &mut a);
                        for z in (s..i).filter(|z| t[*z] == '\n') {
                            self.from(src(z));
                            self.brk(k, st.clone());
                        }
                        a = self.f.tx.len();
                        continue;
                    }
                    if nl > 0 {
                        let p = self.f.tx.last().copied().unwrap_or(' ');
                        let q = t.get(i).copied().unwrap_or(' ');
                        if (wide(p) && wide(q)) || p == '\u{200b}' || q == '\u{200b}' {
                            if !self.sp {
                                continue;
                            }
                        }
                    }
                    if !self.sp {
                        self.from(src(s));
                        self.f.tx.push(if st.ttransform.1 { '\u{3000}' } else { ' ' });
                        self.sp = true;
                        self.word = false
                    } else if !st.nowrap && self.f.tx.last() == Some(&' ') {
                        self.f.opens.push(self.f.tx.len())
                    }
                    continue;
                }
                PreserveSpaces if matches!(c, '\t' | '\n') => {
                    self.from(src(i));
                    self.f.tx.push(' ')
                }
                Preserve | BreakSpaces if c == '\n' || (c == '\r' && false) => {
                    flush(self, &mut a);
                    self.from(src(i));
                    self.brk(k, st.clone());
                    a = self.f.tx.len();
                    i += 1;
                    continue;
                }
                Preserve | BreakSpaces if c == '\t' => {
                    flush(self, &mut a);
                    self.from(src(i));
                    self.f.tx.push('\t');
                    self.push(IK::Tab, a, k, st.clone());
                    a = self.f.tx.len();
                    self.f.empty = false;
                    self.sp = false;
                    i += 1;
                    continue;
                }
                _ => {
                    self.from(src(i));
                    self.f.tx.push(if c == ' ' && st.ttransform.1 { '\u{3000}' } else { c })
                }
            }
            self.sp = false;
            self.f.empty = false;
            i += 1
        }
        flush(self, &mut a)
    }
}
/// Where each character comes from in a text whose case changed its length ("ß" gives "SS").
fn origins(st: &Style, t: &[char], n: usize) -> Vec<u32> {
    let mut o = vec![];
    for (i, c) in t.iter().enumerate() {
        let k = transform(st, std::slice::from_ref(c), &mut (i > 0 && t[i - 1].is_alphanumeric())).len();
        o.extend(std::iter::repeat_n(i as u32, k))
    }
    o.resize(n, t.len().saturating_sub(1) as u32);
    o
}
fn ctls(st: &Style) -> Option<(Vec<char>, Vec<char>)> {
    let r = st.rtl();
    let (o, c): (&[char], &[char]) = match st.ubidi {
        UBidi::Normal => return None,
        UBidi::Embed => (if r { &['\u{202b}'] } else { &['\u{202a}'] }, &['\u{202c}']),
        UBidi::Override => (if r { &['\u{202e}'] } else { &['\u{202d}'] }, &['\u{202c}']),
        UBidi::Isolate => (if r { &['\u{2067}'] } else { &['\u{2066}'] }, &['\u{2069}']),
        UBidi::IsolateOverride => (if r { &['\u{2068}', '\u{202e}'] } else { &['\u{2068}', '\u{202d}'] }, &['\u{202c}', '\u{2069}']),
        UBidi::Plaintext => (&['\u{2068}'], &['\u{2069}']),
    };
    Some((o.to_vec(), c.to_vec()))
}

// ---------------------------------------------------------------- text-fit
/// Factor that gives the line the width `room`: only the text and its percentage spacing change.
fn fit_line(f: &Ifc, br: &Broken, w: f32, room: f32) -> Option<f32> {
    let mut text = w;
    for x in &br.li {
        match x.k {
            LK::Text(_) => {
                let st = &f.it[x.it].st;
                let n = f.tx[x.a..x.b].iter().filter(|c| **c != ' ').count() as f32;
                let mut e = x.b;
                if br.li.last().is_some_and(|l| std::ptr::eq(l, x)) {
                    while e > x.a && f.tx[e - 1] == ' ' {
                        e -= 1
                    }
                }
                let gaps = f.tx[x.a..e].iter().filter(|c| **c == ' ').count() as f32;
                text -= st.letter.raw(0.0) * (n + gaps) + st.word.raw(0.0) * gaps
            }
            _ => text -= x.w,
        }
    }
    (text > 0.02).then(|| (room - (w - text)) / text).filter(|k| *k > 0.0)
}
fn fit_cap(k: f32, grow: u8, cap: f32) -> f32 {
    match (grow, cap > 0.0) {
        (1, true) => k.min(cap).max(1.0),
        (1, _) => k.max(1.0),
        (_, _) => k.max(cap).min(1.0),
    }
}
/// `whole`: everything grows as a block, otherwise (fixed spacing) the font is taken at its new size.
/// The same box, with the text of its lines enlarged. Boxes placed in the lines keep their size.
fn fitted(b: &Bx, k: f32, whole: bool) -> Bx {
    let size = |s: &Rc<Style>| {
        let mut s = (**s).clone();
        s.text_fit = if whole { (9, 0, s.font_size) } else { (0, 0, 0.0) };
        s.font_size *= k;
        Rc::new(s)
    };
    let mut kids = Vec::with_capacity(b.kids.len());
    for c in &b.kids {
        kids.push(if matches!(c.k, K::Text(_) | K::Br) || matches!(c.k, K::Inline) && !c.oof() && !c.floating() { Rc::new(fitted(c, k, whole)) } else { c.clone() })
    }
    Bx {
        id: b.id,
        node: b.node,
        anon: b.anon,
        st: size(&b.st),
        fl: b.fl.as_ref().map(size),
        k: b.k.clone(),
        kids,
        edges: b.edges,
        wrap: b.wrap.clone(),
        ctl: b.ctl,
        marker: b.marker.clone(),
        legend: b.legend,
        lent: b.lent,
        letter: b.letter,
        root: b.root,
        of: b.of,
        shell: b.shell,
        mark: b.mark,
        ifc: Default::default(),
        src: b.src,
    }
}

// ---------------------------------------------------------------- lines
#[derive(Clone)]
enum LK {
    Text(bool),
    Tab,
    Open,
    Close,
    Atom(Rc<Frag>, [f32; 4]),
    Oof,
    Br,
}
#[derive(Clone)]
struct Li {
    it: usize,
    a: usize,
    b: usize,
    w: f32,
    k: LK,
}
#[derive(Clone, Copy, PartialEq, Debug)]
struct Pt {
    it: usize,
    off: usize,
    /// Start of the rest of a broken annotation
    rt: usize,
}
#[derive(Clone)]
struct Snap {
    n: usize,
    w: f32,
    pt: Pt,
    /// The last piece of text stops here
    cut: Option<(usize, usize, usize)>,
    hy: bool,
    fl: usize,
    top: f32,
    pend: usize,
    placed: usize,
    /// Break in the preceding ruby column: (rank, first character, start of the annotation, piece)
    ruby: Option<(usize, usize, usize, usize)>,
}
/// Best break into m lines from a point: cost, limits
struct Seek<'a> {
    line: &'a dyn Fn(Pt, usize, bool, Option<f32>) -> Broken,
    size: &'a dyn Fn(&Broken, usize, bool) -> (f32, bool),
    cw: f32,
    /// `text-wrap: balance`: the last line counts like the others
    even: bool,
    /// What a hyphen at the end of a line costs
    dash: f32,
    memo: Vec<((usize, usize, usize), Option<(f32, Vec<f32>)>)>,
}
impl Seek<'_> {
    fn go(&mut self, p: Pt, i: usize, start: bool, m: usize, max: f32) -> Option<(f32, Vec<f32>)> {
        if m == 1 {
            let r = (self.line)(p, i, start, None);
            let room = r.r - r.l;
            let (w, one) = (self.size)(&r, i, start);
            return ((r.forced || r.next.is_none()) && w <= room + 0.02).then(|| (if self.even { (room - w).max(0.0).powi(2) } else { 0.0 } + if one { ALONE } else { 0.0 }, vec![]));
        }
        let key = (p.it, p.off, m);
        if let Some(x) = self.memo.iter().find(|x| x.0 == key) {
            return x.1.clone();
        }
        let mut best: Option<(f32, Vec<f32>)> = None;
        let mut lim = None;
        loop {
            let r = (self.line)(p, i, start, lim);
            let (w, _) = (self.size)(&r, i, start);
            // A float beside it narrows the line, not the limit, which is counted on the block
            let room = r.r - r.l;
            let side = self.cw - room;
            let d = (room - w).max(0.0).powi(2) + if hyphened(&r) { self.dash } else { 0.0 };
            if lim.is_some_and(|l| w + side > l + 0.02) || d - self.dash >= max || w <= 0.0 {
                break;
            }
            if let (Some(n), false) = (r.next, r.forced) {
                if let Some((c, mut v)) = self.go(n, i + 1, false, m - 1, max) {
                    if best.as_ref().is_none_or(|b| c + d < b.0 + if self.even { 0.0 } else { -0.01 }) {
                        v.insert(0, w + side + 0.03);
                        best = Some((c + d, v))
                    }
                }
            }
            lim = Some(w + side - 0.05)
        }
        self.memo.push((key, best.clone()));
        best
    }
}
/// Does the line end with a broken word?
fn hyphened(r: &Broken) -> bool {
    r.li.iter().rev().find_map(|x| if let LK::Text(h) = x.k { Some(h) } else { None }) == Some(true)
}
/// What a word alone on the last line costs.
const ALONE: f32 = 50000.0;
struct Broken {
    li: Vec<Li>,
    next: Option<Pt>,
    forced: bool,
    l: f32,
    r: f32,
    /// Placed floats (position, fragment) and floats pushed below the line
    placed: Vec<(f32, f32, Rc<Frag>, usize)>,
    pend: Vec<usize>,
    content: bool,
    /// Annotation pieces of this line: (opening of the column, start, end)
    rts: Vec<(usize, usize, usize)>,
    /// Columns without an opening or a closing on this line: first and last pieces
    rcol: Vec<(usize, usize, usize)>,
}
/// Does the alignment of the lines depend on the exact place where their text ends?
fn exact(st: &Style) -> bool {
    let far = |a: TAlign| match a {
        TAlign::Start | TAlign::Auto | TAlign::MatchParent | TAlign::Left | TAlign::WLeft => false,
        _ => true,
    };
    far(st.talign) || far(st.talign_last)
}
impl Ifc {
    /// Width of the text between two characters.
    fn wd(&self, a: usize, b: usize) -> f32 {
        (self.px[b] - self.px[a]) as f32
    }
}
struct Node {
    bx: Option<B>,
    st: Rc<Style>,
    up: usize,
    tm: (f32, f32),
    lm: (f32, f32),
    by: f32,
    text: bool,
}

pub fn cq(x: f32) -> f32 {
    ((x as f64 * 64.0 - 1e-3).ceil() / 64.0) as f32
}

/// From the start of the first box to the end of the last one, borders removed.
pub fn span_of(v: &[(Rect, [f32; 4])], wm: Wm, rtl: bool) -> Rect {
    // A line with two directions can cut the box into several pieces
    let whole = |n: usize| {
        let at = |r: &Rect| if wm.vertical() { (r.x, r.w) } else { (r.y, r.h) };
        let o = at(&v[n].0);
        let mut l = v.iter().filter(|x| at(&x.0) == o).map(|x| x.0.inset(x.1));
        let mut r = l.next().unwrap();
        for x in l {
            let (e, b) = (r.r().max(x.r()), r.b().max(x.b()));
            r.x = r.x.min(x.x);
            r.y = r.y.min(x.y);
            (r.w, r.h) = (e - r.x, b - r.y)
        }
        r
    };
    let (p, q) = (whole(0), whole(v.len() - 1));
    let (l, r) = if if wm.vertical() { wm.flipped() } else { rtl } { (q.x, p.r()) } else { (p.x, q.r()) };
    let (t, b) = if wm.vertical() && rtl { (q.y, p.b()) } else { (p.y, q.b()) };
    Rect::new(l, t, (r - l).max(0.0), (b - t).max(0.0))
}

impl L<'_> {
    /// Ascent and descent of the text, according to the baseline of the writing mode.
    pub fn fmet(&self, st: &Style) -> (f32, f32) {
        let f = self.f.primary(st);
        base_of(st, f.asc, f.desc)
    }
    pub fn lh(&self, st: &Style) -> f32 {
        match st.line_height {
            Lh::Normal => {
                let f = self.f.primary(st);
                f.asc + f.desc + if st.text_fit.0 == 9 { f.gap } else { f.gap.round() }
            }
            Lh::Num(n) => q(n * (st.font_size * 64.0).round() / 64.0),
            Lh::Px(v) => (v * 64.0).round() / 64.0,
        }
    }
    /// With the line gap.
    pub fn lead(&self, st: &Style) -> (f32, f32) {
        let (a, d) = self.fmet(st);
        if st.text_fit.0 == 9 && st.line_height == Lh::Normal {
            // Chromium keeps the whole line gap under the text, and adds half of it above
            let g = self.lh(st) - a - d;
            return (a + (g / 2.0 + 0.01).floor(), d + g);
        }
        leading(a, d, self.lh(st))
    }
    pub fn ifc(&self, b: &Bx) -> Rc<Ifc> {
        b.ifc.get_or_init(|| Rc::new(self.build_ifc(b, false)))
    }
    fn build_ifc(&self, b: &Bx, fl: bool) -> Ifc {
        let f = Ifc { map: vec![], tx: vec![], rtx: Rc::default(), it: vec![], brk: vec![], opens: vec![], last: usize::MAX, loose: Default::default(), phrase: false, gb: vec![], px: vec![], uns: vec![], paras: vec![], bidi: false, empty: true, ruby: false, rcut: vec![], fl, asp: vec![], exact: exact(&b.st) };
        let mut d = Bld { l: self, fl, f, up: NO, sp: true, pend: false, ctl: vec![], word: false };
        let _ = (d.pend, d.l.quirks);
        if matches!(b.st.ubidi, UBidi::Override | UBidi::IsolateOverride) {
            let r = b.st.rtl();
            let c = (vec![if r { '\u{202e}' } else { '\u{202d}' }], vec!['\u{202c}']);
            d.f.tx.extend(&c.0);
            d.ctl.push(c)
        }
        d.go(&b.kids);
        d.trim();
        let mut f = d.f;
        self.levels(b, &mut f);
        self.shape_all(&mut f);
        self.breaks(&mut f, &b.st);
        f.rtx = Rc::new(Words { tx: f.tx.clone(), map: std::mem::take(&mut f.map) });
        f
    }
    fn levels(&self, b: &Bx, f: &mut Ifc) {
        let base = b.st.rtl() as u8;
        let plain = b.st.ubidi == UBidi::Plaintext;
        f.bidi = base == 1 || f.it.iter().any(|i| i.k == IK::Open && i.st.rtl()) || f.tx.iter().any(|c| rtl_char(*c)) || f.it.iter().any(|i| i.k == IK::Open && i.st.ubidi != UBidi::Normal) || matches!(b.st.ubidi, UBidi::Override | UBidi::IsolateOverride);
        if !f.bidi {
            f.paras = vec![(f.tx.len(), 0)];
            return;
        }
        let s: String = f.tx.iter().collect();
        let info = unicode_bidi::BidiInfo::new(&s, if plain { None } else { Some(unicode_bidi::Level::new(base).unwrap()) });
        let mut lv = Vec::with_capacity(f.tx.len());
        let mut o = 0;
        let mut ends = vec![];
        for (i, c) in f.tx.iter().enumerate() {
            while ends.len() < info.paragraphs.len() && info.paragraphs[ends.len()].range.end <= o {
                ends.push(i)
            }
            lv.push(info.levels[o].number());
            o += c.len_utf8()
        }
        // A character that opens a writing direction goes with the text that follows it
        for i in (0..lv.len().saturating_sub(1)).rev() {
            if matches!(f.tx[i], '\u{202a}' | '\u{202b}' | '\u{202d}' | '\u{202e}') {
                lv[i] = lv[i + 1]
            }
        }
        f.paras = info.paragraphs.iter().enumerate().map(|(i, p)| (ends.get(i).copied().unwrap_or(f.tx.len()), p.level.number())).collect();
        if f.paras.is_empty() {
            f.paras.push((0, base))
        }
        let mut out: Vec<It> = Vec::with_capacity(f.it.len());
        let mut map = vec![0; f.it.len()];
        for (i, it) in f.it.drain(..).enumerate() {
            map[i] = out.len();
            let up = if it.up == NO { NO } else { map[it.up] };
            if it.k == IK::Text {
                let mut a = it.a;
                while a < it.b {
                    let mut e = a + 1;
                    while e < it.b && lv[e] == lv[a] {
                        e += 1
                    }
                    out.push(It { a, b: e, lev: lv[a], bx: it.bx.clone(), st: it.st.clone(), gl: Rc::default(), up, k: IK::Text });
                    a = e
                }
            } else {
                let mut lev = lv.get(it.a).copied().unwrap_or(base);
                if it.k == IK::Oof {
                    // Without a character of its own, it follows its neighbours if they agree, otherwise the isolated box around, or the paragraph
                    let mut u = up;
                    while u != NO && out[u].st.ubidi == UBidi::Normal {
                        u = out[u].up
                    }
                    let base = if u == NO { base } else if out[u].st.rtl() { (out[u].lev + 1) | 1 } else { (out[u].lev + 2) & !1 };
                    let prev = if it.a > 0 { lv[it.a - 1] } else { base };
                    lev = if it.a < lv.len() && lev == prev { lev } else { base }
                }
                out.push(It { lev, up, ..it })
            }
        }
        f.it = out
    }
    fn shape_all(&self, f: &mut Ifc) {
        let n = f.tx.len();
        let mut adv = vec![0f32; n];
        f.uns = vec![false; n + 1];
        let mut i = 0;
        while i < f.it.len() {
            if f.it[i].k != IK::Text {
                i += 1;
                continue;
            }
            // Groups neighbouring pieces with the same font
            let mut run = vec![i];
            let mut j = i + 1;
            while j < f.it.len() {
                let x = &f.it[j];
                match x.k {
                    IK::Text => {
                        let p = &f.it[*run.last().unwrap()];
                        if x.lev == p.lev && x.a == p.b && same_font(&x.st, &p.st) {
                            run.push(j);
                        } else {
                            break;
                        }
                    }
                    IK::Open | IK::Close if x.a == x.b => {
                        let ax = Ax::of(&x.st);
                        let s = if x.k == IK::Open { ax.is } else { ax.ie };
                        let e = if x.k == IK::Open { x.bx.edges.0 } else { x.bx.edges.1 };
                        if e && (x.st.border[s].width() != 0.0 || !x.st.padding[s].is_zero() || matches!(&x.st.margin[s], Size::Len(l) if !l.is_zero())) || !matches!(x.st.valign, VAlign::Baseline) {
                            break;
                        }
                    }
                    IK::Oof => {}
                    _ => break,
                }
                j += 1
            }
            let (a, b) = (f.it[i].a, f.it[*run.last().unwrap()].b);
            let g = self.glyphs(&f.tx, a, b, &f.it[i].st, f.it[i].lev % 2 == 1);
            let mut start = vec![false; b - a];
            for x in &g {
                let c = x.cl as usize;
                adv[c] += x.adv;
                start[c - a] = true;
                if x.unsafe_ {
                    f.uns[c] = true
                }
            }
            for c in a..b {
                if !start[c - a] {
                    f.uns[c] = true
                }
            }
            if run.len() == 1 {
                f.it[i].gl = Rc::new(g)
            } else {
                for r in &run {
                    let it = &mut f.it[*r];
                    it.gl = Rc::new(slice(&g, it.lev % 2 == 1, it.a, it.b).to_vec())
                }
            }
            i = j.max(i + 1)
        }
        self.autospace(f, &mut adv);
        f.px = Vec::with_capacity(n + 1);
        let mut s = 0f64;
        f.px.push(0.0);
        for a in adv {
            s += a as f64;
            f.px.push(s)
        }
    }
    /// Small space between an ideograph and a letter or digit, even from one element to another.
    fn autospace(&self, f: &mut Ifc, adv: &mut [f32]) {
        let on: Vec<usize> = (0..f.it.len()).filter(|i| f.it[*i].k == IK::Text && f.it[*i].b > f.it[*i].a).collect();
        if !on.iter().any(|i| f.it[*i].st.autospace) {
            return;
        }
        let mut prev: Option<(usize, usize)> = None;
        for i in on {
            for c in f.it[i].a..f.it[i].b {
                if unicode_normalization::char::is_combining_mark(f.tx[c]) {
                    continue;
                }
                let Some((pi, pc)) = prev.replace((i, c)) else { continue };
                if (pc + 1..c).any(|x| !unicode_normalization::char::is_combining_mark(f.tx[x]) && !invisible(f.tx[x])) || !f.it[pi].st.autospace || !f.it[i].st.autospace {
                    continue;
                }
                let latin = |i: usize, c: char| {
                    let s = &f.it[i].st;
                    let up = s.wm.vertical() && s.wm != Wm::Slr && s.wm != Wm::Srl && (s.orient == TextOrient::Upright || s.combine);
                    !up && !wide(c) && (c.is_alphanumeric() || s.lang.starts_with("zh") && matches!(c, '!' | '#' | '%' | '&' | '*' | '+' | '/' | '=' | '?' | '@' | '\\' | '|' | '~' | '$'))
                };
                let (p, q) = (f.tx[pc], f.tx[c]);
                if !(cjk(p) && latin(i, q) || latin(pi, p) && cjk(q)) {
                    continue;
                }
                let e = f.it[pi].st.font_size.min(f.it[i].st.font_size) / 8.0;
                // The space goes on the side of the letter written from left to right
                let ltr = f.it[pi].lev % 2 == 0;
                if ltr || f.it[i].lev % 2 == 1 {
                    let g = Rc::make_mut(&mut f.it[pi].gl);
                    let Some(k) = g.iter().map(|x| x.cl).filter(|x| *x as usize <= pc).max() else { continue };
                    let j = if ltr { g.iter().rposition(|x| x.cl == k) } else { g.iter().position(|x| x.cl == k) }.unwrap();
                    g[j].adv += e;
                    if !ltr {
                        g[j].xo += e
                    }
                    adv[k as usize] += e;
                    if pi == i {
                        f.asp.push((c, e))
                    }
                } else if let Some(j) = f.it[i].gl.iter().position(|x| x.cl as usize == c) {
                    let g = Rc::make_mut(&mut f.it[i].gl);
                    g[j].adv += e;
                    g[j].xo += e;
                    adv[c] += e
                }
            }
        }
    }
    /// Glyphs of a piece, with letter and word spacing.
    pub fn glyphs(&self, tx: &[char], a: usize, b: usize, st: &Style, rtl: bool) -> Vec<Glyph> {
        let mut g = self.f.shape(tx, a, b, st, rtl);
        let (ls, ws) = (st.letter.raw(st.font_size), st.word.raw(st.font_size));
        if ls != 0.0 || ws != 0.0 {
            let n = g.len();
            for i in 0..n {
                let c = tx[g[i].cl as usize];
                let last = i + 1 == n || g[i + 1].cl != g[i].cl;
                // Neither within a cluster of characters, nor between joined letters
                let next = if rtl { i.checked_sub(1) } else { Some(i + 1) }.and_then(|j| g.get(j)).filter(|x| x.cl != g[i].cl);
                let held = next.is_some_and(|x| joins(tx[x.cl as usize])) || cursive(c);
                if last && ls != 0.0 && !invisible(c) && !held {
                    g[i].adv += ls
                }
                if last && ws != 0.0 && matches!(c, ' ' | '\u{a0}' | '\t') {
                    g[i].adv += ws
                }
            }
        }
        g.shrink_to_fit();
        g
    }
    fn breaks(&self, f: &mut Ifc, root: &Style) {
        use icu_segmenter::options::{LineBreakOptions, LineBreakStrictness as S, LineBreakWordOption as W};
        let n = f.tx.len();
        f.brk = vec![0; n + 1];
        f.gb = vec![true; n + 1];
        if n == 0 {
            return;
        }
        let mut ci = vec![NO; n];
        for (i, it) in f.it.iter().enumerate() {
            for c in it.a..it.b {
                ci[c] = i
            }
        }
        // Style of the element that contains each atom
        let own = |i: usize| -> Option<&Rc<Style>> {
            let it = &f.it[i];
            match it.k {
                IK::Text | IK::Tab | IK::Br => Some(&it.st),
                IK::Open => Some(&it.st),
                _ if it.up != NO => Some(&f.it[it.up].st),
                _ => None,
            }
        };
        let mut keys: Vec<(LineBreak, WordBreak, bool)> = vec![];
        let key = |s: &Style| (s.line_break, if s.word_break == WordBreak::BreakWord || s.word_break == WordBreak::AutoPhrase { WordBreak::Normal } else { s.word_break }, s.lang.starts_with("ja") || s.lang.starts_with("zh"));
        for it in &f.it {
            if it.k == IK::Text && !keys.contains(&key(&it.st)) {
                keys.push(key(&it.st))
            }
        }
        if keys.is_empty() {
            keys.push((LineBreak::Auto, WordBreak::Normal, false))
        }
        // Combined characters break like their text
        let mut tx = f.tx.clone();
        for it in f.it.iter().filter(|i| i.k == IK::Atom && i.bx.src.1 == u32::MAX) {
            if let Some(K::Text(t)) = it.bx.kids.first().map(|k| &k.k) {
                tx[it.a] = t.iter().copied().find(|c| !c.is_whitespace()).unwrap_or(' ')
            }
        }
        let ascii = tx.iter().all(|c| *c < '\u{80}');
        let (mut s, mut at) = (String::new(), vec![]);
        if !ascii || keys.iter().any(|k| k.1 == WordBreak::BreakAll || k.0 == LineBreak::Anywhere) {
            at.reserve(n + 1);
            for c in &tx {
                at.push(s.len());
                s.push(*c)
            }
            at.push(s.len())
        }
        let mut maps: Vec<Vec<bool>> = vec![];
        for k in &keys {
            let mut v = vec![false; n + 1];
            if !(ascii && k.1 != WordBreak::BreakAll && k.0 != LineBreak::Anywhere) {
                let loc: icu_locale_core::LanguageIdentifier = if k.2 { icu_locale_core::langid!("ja") } else { icu_locale_core::langid!("en") };
                let mut op = LineBreakOptions::default();
                op.strictness = Some(match k.0 {
                    LineBreak::Loose => S::Loose,
                    LineBreak::Strict => S::Strict,
                    LineBreak::Anywhere => S::Anywhere,
                    _ => S::Normal,
                });
                op.word_option = Some(match k.1 {
                    WordBreak::BreakAll => W::BreakAll,
                    WordBreak::KeepAll => W::KeepAll,
                    _ => W::Normal,
                });
                op.content_locale = Some(&loc);
                // The ICU dictionary breaks like Chromium, except in Khmer where the learned model is closer
                let khmer = tx.iter().any(|c| ('\u{1780}'..='\u{17ff}').contains(c));
                let sg = if khmer { icu_segmenter::LineSegmenter::new_auto(op) } else { icu_segmenter::LineSegmenter::new_dictionary(op) };
                for p in sg.segment_str(&s) {
                    if let Ok(i) = at.binary_search(&p) {
                        v[i] = true
                    }
                }
            }
            maps.push(v)
        }
        if !ascii {
            f.gb = vec![false; n + 1];
            for p in icu_segmenter::GraphemeClusterSegmenter::new().segment_str(&s) {
                if let Ok(i) = at.binary_search(&p) {
                    f.gb[i] = true
                }
            }
        }
        // An atom that is neither ruby nor a character
        let atom = |i: usize| ci[i] != NO && f.it[ci[i]].k == IK::Atom && f.it[ci[i]].bx.src.1 != u32::MAX && f.it[ci[i]].bx.st.display != Disp::RubyText;
        for i in 1..n {
            let (p, c) = (tx[i - 1], tx[i]);
            let e = |i: usize| if ci[i] == NO { None } else { own(ci[i]) };
            // Between two inline boxes, the common box also decides
            let common = || {
                let (mut a, b) = (f.it[ci[i - 1]].up, f.it[ci[i]].up);
                loop {
                    if a == NO {
                        return root.nowrap;
                    }
                    let mut u = b;
                    while u != NO && u != a {
                        u = f.it[u].up
                    }
                    if u == a {
                        return f.it[a].st.nowrap;
                    }
                    a = f.it[a].up
                }
            };
            let st = match e(i - 1).or_else(|| e(i)) {
                Some(s) => s,
                None => {
                    // Between two atoms of the block itself
                    f.brk[i] = u8::from(!root.nowrap);
                    continue;
                }
            };
            if st.nowrap && (ci[i - 1] == NO || ci[i] == NO || f.it[ci[i - 1]].up == f.it[ci[i]].up || common()) {
                continue;
            }
            let sp = |c: char| matches!(c, ' ' | '\t' | '\n');
            let k = || if keys.len() == 1 { 0 } else { keys.iter().position(|k| *k == key(st)).unwrap_or(0) };
            let keep = || keys[k()].1 == WordBreak::KeepAll;
            let ok = if p == '\n' {
                true
            } else if sp(p) {
                if sp(c) { st.ws == WsCollapse::BreakSpaces || c == '\t' && soft(st, p) || (st.line_break == LineBreak::Anywhere && !soft(st, p)) } else { true }
            } else if st.ws == WsCollapse::BreakSpaces && espace(p) {
                true
            } else if sp(c) {
                st.ws == WsCollapse::BreakSpaces && st.line_break == LineBreak::Anywhere
            } else if st.line_break != LineBreak::Anywhere && ('!'..='~').contains(&p) && ('!'..='~').contains(&c) {
                if st.word_break == WordBreak::BreakAll { ascii_break_all(p, c) } else { ascii_break(i.checked_sub(2).map(|j| tx[j]), p, c) }
            } else if atom(i - 1) || atom(i) {
                // A box separates from everything, except sticky characters
                let o = if atom(i) { p } else { c };
                atom(i - 1) && atom(i) || !(matches!(o, '\u{2060}' | '\u{feff}' | '\u{200d}' | '\u{202f}' | '\u{2007}' | '\u{2011}' | '\u{34f}') || joins(o))
            } else if st.line_break == LineBreak::Anywhere {
                f.gb[i]
            } else if matches!(p, '\u{201d}' | '\u{2019}') && i > 1 && wide(tx[i - 2]) && wide(c) && !keep() || matches!(c, '\u{201c}' | '\u{2018}') && wide(p) && i + 1 < n && wide(tx[i + 1]) && !keep() {
                // Quotes surrounded by ideographs
                true
            } else {
                maps[k()][i]
            };
            if ok {
                f.brk[i] = 1;
                if p == '\u{ad}' {
                    f.brk[i] = if st.hyphens == Hyphens::None { 0 } else { 2 }
                }
            }
        }
        // Automatic hyphenation
        let mut i = if f.it.iter().any(|t| t.st.hyphens == Hyphens::Auto) { 0 } else { n };
        while i < n {
            // A word: between two ordinary breaks, without the punctuation around
            let mut e = i + 1;
            while e < n && f.brk[e] != 1 && !matches!(f.tx[e], ' ' | '\n') {
                e += 1
            }
            let (mut a, mut z) = (i, e);
            while a < z && !f.tx[a].is_alphanumeric() {
                a += 1
            }
            while z > a && !(f.tx[z - 1].is_alphanumeric() || joins(f.tx[z - 1])) {
                z -= 1
            }
            if a < z && ci[a] != NO {
                let st = &f.it[ci[a]].st;
                if st.hyphens == Hyphens::Auto && !st.nowrap && z - a >= st.hyph_lim[0] as usize {
                    for c in crate::hyph::cuts(&f.tx[a..z], &st.lang, (st.hyph_lim[1] as usize, st.hyph_lim[2] as usize)) {
                        if f.brk[a + c] == 0 {
                            f.brk[a + c] = 2
                        }
                    }
                    if f.tx[e..].iter().all(|c| matches!(c, ' ' | '\n')) {
                        f.last = i
                    }
                }
            }
            i = e
        }
        for i in std::mem::take(&mut f.opens) {
            if i < n && f.brk[i] == 0 {
                f.brk[i] = 1
            }
        }
        // A break before the isolation marks of a box is made before the character that follows
        for i in 1..n {
            if f.brk[i] == 1 && ci[i] != NO && matches!(f.it[ci[i]].k, IK::Open | IK::Close) {
                f.brk[i] = 0;
                f.brk[i + 1] = 1
            }
        }
        if f.ruby {
            // A base does not separate from its annotation
            for j in 0..f.it.len() {
                if f.it[j].k == IK::Close && annot(&f.it[j].bx).is_some() {
                    let n = f.it[j].up;
                    let plain = |f: &Ifc, a: usize, z: usize| f.it[a..z].iter().all(|t| match t.k {
                        IK::Open | IK::Close => annot(&t.bx).is_none(),
                        k => k == IK::Text,
                    });
                    let mut up = f.it[n].up;
                    while up != NO && annot(&f.it[up].bx).is_none() {
                        up = f.it[up].up
                    }
                    if up == NO && plain(&f, n + 1, j) {
                        let c: Vec<usize> = (f.it[n].a + 1..f.it[j].a).filter(|i| f.brk[*i] == 1).collect();
                        let rt = self.ifc(annot(&f.it[j].bx).unwrap());
                        if !c.is_empty() && plain(&rt, 0, rt.it.len()) {
                            f.rcut.push((n, j, c))
                        }
                    }
                    for i in f.it[f.it[j].up].a + 1..f.it[j].a {
                        f.brk[i] = 0
                    }
                }
            }
        }
        // Japanese broken by word groups: the other breaks are only used if a group does not fit
        let phrase = |i: usize| ci[i] != NO && f.it[ci[i]].k == IK::Text && f.it[ci[i]].st.word_break == WordBreak::AutoPhrase;
        if (0..n).any(phrase) {
            let ja = (0..n).any(|i| phrase(i) && f.it[ci[i]].st.lang.starts_with("ja"));
            let map = if ja { crate::phrase::breaks(&tx) } else { vec![] };
            for i in 1..n {
                if f.brk[i] == 2 && phrase(i - 1) {
                    f.brk[i] = 4
                } else if f.brk[i] == 1 && ja && phrase(i - 1) && phrase(i) && map[i] == Some(false) && tx[i - 1] != '\u{200b}' {
                    f.brk[i] = 3
                }
            }
        }
        f.brk[n] = 1;
        f.phrase = f.brk.iter().any(|b| *b > 2)
    }

    /// Width of a piece of text cut at a and b, like `piece`.
    fn piece_w(&self, f: &Ifc, it: &It, a: usize, b: usize) -> f32 {
        if a >= b || a == it.a && b == it.b || !((a == it.a || !f.uns[a]) && f.ends(it, b)) || !f.asp.is_empty() {
            return self.piece(f, it, a, b).1;
        }
        within(it, a, b).iter().map(|x| x.adv).sum()
    }
    /// Glyphs and width of a piece of text cut at a and b.
    fn piece(&self, f: &Ifc, it: &It, a: usize, b: usize) -> (Rc<Vec<Glyph>>, f32) {
        if a >= b {
            return (Rc::default(), 0.0);
        }
        if a == it.a && b == it.b {
            return (it.gl.clone(), f.wd(a, b));
        }
        let safe = (a == it.a || !f.uns[a]) && f.ends(it, b);
        let mut g: Vec<Glyph> = if safe {
            within(it, a, b).to_vec()
        } else {
            self.glyphs(&f.tx, a, b, &it.st, it.lev % 2 == 1)
        };
        if safe && b < it.b {
            if let (Some(s), false) = (f.asp.iter().find(|s| s.0 == b), g.is_empty()) {
                let i = if it.lev % 2 == 1 { 0 } else { g.len() - 1 };
                g[i].adv -= s.1
            }
        }
        let w = g.iter().map(|x| x.adv).sum();
        g.shrink_to_fit();
        (Rc::new(g), w)
    }
    fn hyphen(&self, st: &Style) -> (Vec<char>, Vec<Glyph>, f32) {
        let t: Vec<char> = match &st.hyphen_char {
            Some(s) => s.chars().collect(),
            None => vec![if self.f.primary(st).face.gid(0x2010).is_some() { '\u{2010}' } else { '-' }],
        };
        // Without letter spacing
        let mut g = self.f.shape(&t, 0, t.len(), st, t.iter().any(|c| rtl_char(*c)));
        g.shrink_to_fit();
        let w = g.iter().map(|x| x.adv).sum();
        (t, g, w)
    }
    /// Size taken from the element, width of a space taken from the block.
    fn tab(&self, own: &Style, st: &Style, x: f32) -> f32 {
        let f = self.f.primary(st);
        let sp = f.face.gid(32).map(|g| f.face.adv(g) * f.size).unwrap_or_else(|| self.f.shape(&[' '], 0, 1, st, false).iter().map(|g| g.adv).sum()) + st.letter.raw(st.font_size) + st.word.raw(st.font_size);
        let t = match own.tab_size {
            Ok(n) => n * sp,
            Err(p) => p,
        };
        if t <= 0.0 {
            return 0.0;
        }
        let mut d = t - x.rem_euclid(t);
        if d < sp / 2.0 {
            d += t
        }
        d
    }
    fn edge(&self, it: &It, cw: f32) -> f32 {
        let st = &it.st;
        let ax = Ax::of(st);
        let (s, on) = if it.k == IK::Open { (ax.is, it.bx.edges.0) } else { (ax.ie, it.bx.edges.1) };
        if !on {
            return 0.0;
        }
        let m = if let Size::Len(l) = &st.margin[s] { l.get(cw) } else { 0.0 };
        m + st.border[s].width() + st.padding[s].get(cw)
    }
    fn atom(&self, b: &Bx, it: &It, cw: f32, hdef: Option<f32>) -> (Rc<Frag>, [f32; 4], f32) {
        let k = &it.bx;
        let (f, ma) = if let K::Sym(s) = k.k {
            (self.symbol(k, s), self.margin(&k.st, cw))
        } else {
            let cs = self.child_cs(&b.st, &k.st, cw, hdef, None);
            (self.layout_new(k, &Cs { shrink: true, ..cs }), self.margin(&k.st, cw))
        };
        let s = sides(b.st.wm);
        let w = f.is(b.st.wm) + ma[s[1]] + ma[s[3]];
        (f, ma, w)
    }

    #[allow(clippy::too_many_arguments)]
    fn brkline(&self, b: &Bx, f: &Ifc, start: Pt, indent: f32, cw: f32, hdef: Option<f32>, bfc: &mut Bfc, x0: f32, y: f32, h: f32, limit: Option<f32>, fixed: &[(f32, f32, Rc<Frag>, usize)]) -> Broken {
        let mut o = self.brkraw(b, f, start, indent, cw, hdef, bfc, x0, y, h, limit, fixed);
        // `box-decoration-break: clone`: what stays open closes at the end of the line, with its edges
        // (Chromium does not reserve room for them: they can stick out)
        if !f.ruby && f.it.iter().any(|t| t.k == IK::Open && t.st.box_deco_clone) {
            let mut open = vec![];
            for x in &o.li {
                match x.k {
                    LK::Open => open.push(x.it),
                    LK::Close => {
                        open.pop();
                    }
                    _ => {}
                }
            }
            if open.iter().any(|i| f.it[*i].st.box_deco_clone) {
                for i in open.iter().rev() {
                    let Some(z) = (i + 1..f.it.len()).find(|z| f.it[*z].k == IK::Close && f.it[*z].up == *i) else { break };
                    let on = f.it[*i].st.box_deco_clone;
                    o.li.push(Li { it: z, a: f.it[z].a, b: if on { f.it[z].b } else { GHOST }, w: if on { self.edge(&f.it[z], cw) } else { 0.0 }, k: LK::Close })
                }
            }
        }
        o
    }
    #[allow(clippy::too_many_arguments)]
    fn brkraw(&self, b: &Bx, f: &Ifc, start: Pt, indent: f32, cw: f32, hdef: Option<f32>, bfc: &mut Bfc, x0: f32, y: f32, h: f32, limit: Option<f32>, fixed: &[(f32, f32, Rc<Frag>, usize)]) -> Broken {
        let before = (f.phrase && !f.loose.get()).then(|| bfc.clone());
        let (l, r) = bfc.bounds(y, h, x0, x0 + cw);
        let mut o = Broken { li: vec![], next: None, forced: false, l, r, placed: vec![], pend: vec![], content: false, rts: vec![], rcol: vec![] };
        // The limit (text-wrap: balance) narrows the block, floats included
        let lim = |o: &Broken| o.r - o.l - limit.map_or(0.0, |w| (cw - w).max(0.0)) - indent + 0.0158;
        let mut w = 0f32;
        let mut i = start.it;
        let mut off = start.off;
        let mut best: Option<Snap> = None;
        let mut over = false;
        // Boxes opened since the last content, and whether one has an edge
        let mut opened = 0;
        let mut edged = false;
        macro_rules! snap {
            ($pt:expr) => {
                Snap { n: o.li.len(), w, pt: $pt, cut: None, hy: false, fl: bfc.fl.len(), top: bfc.top, pend: o.pend.len(), placed: o.placed.len(), ruby: None }
            };
        }
        if start != (Pt { it: 0, off: 0, rt: 0 }) && !f.ruby && start.it < f.it.len() {
            // Boxes opened further up: cloned ones take their start edge again
            let mut up = vec![];
            let mut u = f.it[start.it].up;
            while u != NO {
                up.push(u);
                u = f.it[u].up
            }
            up.reverse();
            if up.iter().any(|i| f.it[*i].st.box_deco_clone) {
                for i in &up {
                    let on = f.it[*i].st.box_deco_clone;
                    let e = if on { self.edge(&f.it[*i], cw) } else { 0.0 };
                    o.li.push(Li { it: *i, a: f.it[*i].a, b: if on { f.it[*i].b } else { GHOST }, w: e, k: LK::Open });
                    w += e
                }
            }
        }
        let mut cand = snap!(start);
        let done = |mut o: Broken, s: Snap, bfc: &mut Bfc, me: &Self| -> Broken {
            o.li.truncate(s.n);
            if let Some((c, p, r, i)) = s.ruby {
                o.rcol.retain(|c| c.2 < s.n);
                me.ruby_cut(f, &f.rcut[c], p, r, i, f32::NAN, true, &mut o);
            }
            if let Some((it, a, e)) = s.cut {
                let (_, w) = me.piece(f, &f.it[it], a, e);
                o.li.push(Li { it, a, b: e, w: cq(w), k: LK::Text(s.hy) })
            } else if s.hy {
                if let Some(x) = o.li.iter_mut().rev().find(|x| matches!(x.k, LK::Text(_))) {
                    x.k = LK::Text(true)
                }
            }
            o.content = o.li.iter().any(|x| matches!(x.k, LK::Atom(..) | LK::Tab | LK::Br) || matches!(x.k, LK::Text(_)) && x.b > x.a || f.ruby && matches!(x.k, LK::Close) && annot(&f.it[x.it].bx).is_some());
            bfc.fl.truncate(s.fl);
            bfc.top = s.top;
            if s.ruby.is_none() {
                o.rcol.retain(|c| c.2 < s.n)
            }
            o.pend.truncate(s.pend);
            o.placed.truncate(s.placed);
            if s.ruby.is_none() {
                o.next = Some(s.pt)
            }
            o
        };
        // Open ruby columns (rank on the line, width before), and place at the end of the last one
        let mut cols: Vec<(usize, f32)> = vec![];
        let mut tail: Option<(&B, f32)> = None;
        let mut tab = 0.0;
        // Ruby column that is whole on this line, but can break if what follows does not fit
        let mut whole: Option<Snap> = None;
        // Rest of a column broken on the previous line
        if let Some(c) = f.rcut.iter().find(|c| c.0 < i && i <= c.1) {
            let e = self.ifc(annot(&f.it[c.0].bx).unwrap()).tx.len();
            o.rts.push((c.0, start.rt, e));
            o.li.push(Li { it: i, a: off, b: off, w: 0.0, k: LK::Text(false) });
            cols.push((0, 0.0));
            let l = lim(&o);
            if self.ruby_cut(f, c, off.max(f.it[i].a), start.rt, i, l, true, &mut o) {
                return o;
            }
            whole = Some(Snap { ruby: f.rcut.iter().position(|x| x.0 == c.0).map(|n| (n, off.max(f.it[i].a), start.rt, i)), ..snap!(start) })
        }
        // Only a piece of this annotation
        let stop = self.rt_part.get().filter(|p| p.0 == b.id).map_or(usize::MAX, |p| p.2);
        while i < f.it.len() {
            let it = &f.it[i];
            let from = if off > it.a { off } else { it.a };
            if stop < usize::MAX && it.k == IK::Text && from < stop && it.b >= stop {
                let e = (from..stop).rev().find(|c| f.tx[*c] != ' ').map_or(from, |c| c + 1);
                o.li.push(Li { it: i, a: from, b: e, w: cq(self.piece_w(f, it, from, e)), k: LK::Text(false) });
                o.content = true;
                break;
            }
            if f.ruby {
                match it.k {
                    IK::Open if annot(&it.bx).is_some() => {
                        if let Some(c) = f.rcut.iter().find(|c| c.0 == i) {
                            let back = best.is_some() || o.content && f.bk(it.a) > 0;
                            let l = lim(&o) - w;
                            if self.ruby_cut(f, c, it.a, 0, i, l, !back, &mut o) {
                                return o;
                            }
                            whole = Some(Snap { ruby: f.rcut.iter().position(|x| x.0 == c.0).map(|n| (n, it.a, 0, i)), ..snap!(start) })
                        }
                        cols.push((o.li.len(), w));
                        tail = None
                    }
                    IK::Atom => tail = None,
                    IK::Tab | IK::Text if from < it.b => {
                        if let Some((rt, z)) = tail.take() {
                            tab += w;
                            w -= self.overhang(rt, z, self.ahead(b, f, i, from, w + indent));
                            tab -= w
                        }
                    }
                    _ => {}
                }
            }
            match it.k {
                IK::Open => {
                    let e = self.edge(it, cw);
                    o.li.push(Li { it: i, a: it.a, b: it.b, w: e, k: LK::Open });
                    w += e;
                    opened += 1;
                    edged |= e != 0.0;
                }
                IK::Close => {
                    let e = self.edge(it, cw);
                    o.li.push(Li { it: i, a: it.a, b: it.b, w: e, k: LK::Close });
                    w += e;
                    if e > 0.0 && w > lim(&o) {
                        if let Some(s) = best.take() {
                            return done(o, s, bfc, self);
                        }
                    }
                    if let (true, Some(rt)) = (f.ruby, annot(&it.bx)) {
                        if let Some((n, w0)) = cols.pop() {
                            let part = o.rts.iter().find(|r| r.0 == it.up).copied();
                            if part.is_some() {
                                o.rcol.push((it.up, n, o.li.len() - 1))
                            }
                            let d = self.part_w(rt, part) - (w - w0);
                            if n + 2 == o.li.len() && o.content && f.bk(it.a) > 0 {
                                best = Some(cand.clone())
                            }
                            if d > 0.0 {
                                let mut ops = vec![];
                                self.stretch(f, &o.li, n, o.li.len() - 1, false, true, &mut ops);
                                let (a, z, _) = spread(rt.st.ruby_align, d, ops.len());
                                w += d - self.overhang(rt, a, self.near(f, o.li[..n].iter().rev(), true));
                                tail = Some((rt, z));
                                if w > lim(&o) {
                                    // The end can still overflow onto the text that follows
                                    let more = self.overhang(rt, z, self.ahead(b, f, i + 1, 0, w + indent));
                                    if w - more > lim(&o) {
                                        if let Some(s) = best.take() {
                                            return done(o, s, bfc, self);
                                        }
                                        over = true
                                    }
                                }
                            }
                            o.content = true;
                            opened = 0;
                            edged = false;
                            if let Some(s) = whole.take().filter(|_| f.bk(it.a) == 0) {
                                let (c, p, r, _) = s.ruby.unwrap();
                                let c = &f.rcut[c];
                                if c.1 == i && (it.a - p > 4 || self.ifc(rt).tx.len() - r > 8) && c.2.iter().any(|e| *e > p) {
                                    best = Some(s)
                                }
                            }
                        }
                    }
                    // An empty box stays with what precedes it
                    opened = if opened > 0 { opened - 1 } else { 0 };
                    if opened == 0 {
                        cand = snap!(Pt { it: i + 1, off: 0, rt: 0 })
                    }
                }
                IK::Oof => {
                    o.li.push(Li { it: i, a: it.a, b: it.b, w: 0.0, k: LK::Oof });
                    // After a possible break, it stays on its line with the boxes around it
                    if o.content && f.bk(it.a) == 1 && !edged {
                        opened = 0
                    }
                    if opened == 0 {
                        cand = snap!(Pt { it: i + 1, off: 0, rt: 0 })
                    }
                }
                IK::Float if fixed.iter().any(|p| p.3 == i) => {}
                IK::Float if fixed.iter().any(|p| p.3 == i) => {}
                IK::Float => {
                    let k = &it.bx;
                    let mut c = self.child_cs(&b.st, &k.st, cw, hdef, None);
                    c.shrink = true;
                    let ma = self.margin(&k.st, cw);
                    let s = sides(b.st.wm);
                    let fw = self.layout_new(k, &c).is(b.st.wm) + ma[s[1]] + ma[s[3]];
                    let empty = !o.content && w == 0.0;
                    // Spaces at the end of the line do not count
                    let mut sp = 0.0;
                    if let Some(Li { it: t, b: z, k: LK::Text(_), .. }) = o.li.last() {
                        let mut e = *z;
                        while e > f.it[*t].a && soft(&f.it[*t].st, f.tx[e - 1]) {
                            e -= 1
                        }
                        sp = f.wd(e, *z)
                    }
                    if o.pend.is_empty() && (empty || w - sp + fw <= lim(&o)) {
                        let (x, fy, fr) = self.float(k, &b.st, cw, hdef, bfc, x0, y, self.line_fr.get());
                        o.placed.push((x, fy, fr, i));
                        let (l, r) = bfc.bounds(y, h, x0, x0 + cw);
                        o.l = l;
                        o.r = r
                    } else {
                        o.pend.push(i)
                    }
                    if opened == 0 {
                        cand = Snap { pt: Pt { it: i + 1, off: 0, rt: 0 }, ..snap!(start) }
                    }
                }
                IK::Br => {
                    o.li.push(Li { it: i, a: it.a, b: it.b, w: 0.0, k: LK::Br });
                    o.content = true;
                    o.forced = true;
                    i += 1;
                    while i < f.it.len() && f.it[i].k == IK::Close {
                        let e = self.edge(&f.it[i], cw);
                        o.li.push(Li { it: i, a: f.it[i].a, b: f.it[i].b, w: e, k: LK::Close });
                        i += 1
                    }
                    if i < f.it.len() {
                        o.next = Some(Pt { it: i, off: 0, rt: 0 })
                    }
                    return o;
                }
                IK::Atom => {
                    if o.content && f.bk(it.a) > 0 {
                        best = Some(cand.clone());
                        if over {
                            return done(o, best.unwrap(), bfc, self);
                        }
                    }
                    let (fr, ma, aw) = self.atom(b, it, cw, hdef);
                    if w + aw > lim(&o) {
                        if let Some(s) = best.take() {
                            return done(o, s, bfc, self);
                        }
                        over = true
                    }
                    o.li.push(Li { it: i, a: it.a, b: it.b, w: aw, k: LK::Atom(fr, ma) });
                    w += aw;
                    o.content = true;
                    opened = 0;
                    edged = false;
                    cand = snap!(Pt { it: i + 1, off: 0, rt: 0 })
                }
                IK::Tab => {
                    if o.content && f.bk(it.a) > 0 {
                        best = Some(cand.clone());
                        if over {
                            return done(o, best.unwrap(), bfc, self);
                        }
                    }
                    let tw = self.tab(&it.st, &b.st, w + tab + indent);
                    if w + tw > lim(&o) && (it.st.ws == WsCollapse::BreakSpaces || it.st.nowrap) {
                        if let Some(s) = best.take() {
                            return done(o, s, bfc, self);
                        }
                    }
                    o.li.push(Li { it: i, a: it.a, b: it.b, w: tw, k: LK::Tab });
                    w += tw;
                    o.content = true;
                    opened = 0;
                    edged = false;
                    cand = snap!(Pt { it: i + 1, off: 0, rt: 0 })
                }
                IK::Text => {
                    let st = &it.st;
                    let mut a = from;
                    if !o.content {
                        while a < it.b && soft(st, f.tx[a]) {
                            a += 1
                        }
                        if a == it.b {
                            if opened == 0 {
                                cand = snap!(Pt { it: i + 1, off: 0, rt: 0 })
                            }
                            i += 1;
                            off = 0;
                            continue;
                        }
                    }
                    if o.content && f.bk(a) > 0 {
                        let mut s = cand.clone();
                        s.hy = f.bk(a) == 2;
                        if !s.hy || s.w + self.hyphen(st).2 <= lim(&o) || best.is_none() {
                            best = Some(s)
                        }
                        if over && best.is_some() {
                            return done(o, best.unwrap(), bfc, self);
                        }
                    }
                    let hang = !matches!(st.ws, WsCollapse::BreakSpaces);
                    let mut cur = a;
                    loop {
                        let mut e = cur + 1;
                        while e < it.b && f.bk(e) == 0 {
                            e += 1
                        }
                        let mut te = e;
                        if hang {
                            while te > cur && matches!(f.tx[te - 1], ' ' | '\u{1680}' | '\u{3000}') && (te > cur + 1 || f.tx[te - 1] == ' ') && !(f.tx[te - 1] != ' ' && st.ws != WsCollapse::Collapse && false) {
                                te -= 1
                            }
                            // End of an element: the space only hangs if the line can break after it
                        }
                        let tw = cq(f.wd(a, te) - if te < it.b { f.asp.iter().find(|s| s.0 == te).map_or(0.0, |s| s.1) } else { 0.0 });
                        let av = lim(&o);
                        if w + tw > av && !over && (te > cur || !hang) {
                            if let Some(s) = best.take() {
                                return done(o, s, bfc, self);
                            }
                            if let Some(z) = before {
                                // A word group does not fit: the line starts over with ordinary breaks
                                *bfc = z;
                                f.loose.set(true);
                                let o = self.brkline(b, f, start, indent, cw, hdef, bfc, x0, y, h, limit, fixed);
                                f.loose.set(false);
                                return o;
                            }
                            let any = !st.nowrap && (st.ov_wrap != OvWrap::Normal || st.word_break == WordBreak::BreakWord || st.line_break == LineBreak::Anywhere);
                            if any {
                                // Break inside the word
                                let mut c = cur;
                                let mut g = cur;
                                for p in cur + 1..te.max(cur + 1) {
                                    if !f.gb[p] {
                                        continue;
                                    }
                                    let pw = if f.uns[p] { self.piece_w(f, it, a, p) } else { f.wd(a, p) };
                                    if w + cq(pw) > av {
                                        break;
                                    }
                                    c = p;
                                    let _ = g;
                                    g = p
                                }
                                if c == cur {
                                    if o.content && cur == a {
                                        return done(o, cand, bfc, self);
                                    }
                                    // At least one character per line
                                    c = (cur + 1..=it.b).find(|p| f.gb[*p]).unwrap_or(it.b)
                                }
                                if c < it.b {
                                    let s = Snap { cut: Some((i, a, c)), pt: Pt { it: i, off: c, rt: 0 }, ..snap!(start) };
                                    return done(o, s, bfc, self);
                                }
                            }
                            over = true
                        }
                        cur = e;
                        if e >= it.b {
                            break;
                        }
                        let hy = f.bk(e) == 2;
                        if hy && e > f.last && a < f.last && f.tx[e - 1] != '\u{ad}' {
                            if over && best.is_some() {
                                return done(o, best.unwrap(), bfc, self);
                            }
                            continue;
                        }
                        let sw = w + cq(f.wd(a, e));
                        if !hy || sw + self.hyphen(st).2 <= av || best.is_none() {
                            best = Some(Snap { cut: Some((i, a, e)), w: sw, hy, pt: Pt { it: i, off: e, rt: 0 }, ..snap!(start) })
                        }
                        if over {
                            return done(o, best.unwrap(), bfc, self);
                        }
                    }
                    let tw = cq(if a == it.a { f.wd(a, it.b) } else { self.piece_w(f, it, a, it.b) });
                    o.li.push(Li { it: i, a, b: it.b, w: tw, k: LK::Text(false) });
                    w += tw;
                    o.content = true;
                    opened = 0;
                    edged = false;
                    cand = snap!(Pt { it: i + 1, off: 0, rt: 0 })
                }
            }
            i += 1;
            off = 0
        }
        o
    }

    /// Lays out all the lines of a block. Returns (height, baselines).
    #[allow(clippy::too_many_arguments)]
    pub fn lines(&self, b: &Bx, cw: f32, hdef: Option<f32>, bfc: &mut Bfc, x0: f32, y0: f32, frag: Option<(f32, f32)>, start: f32, top: f32, trim: (bool, bool), ctrim: (bool, bool), asm: &mut Asm) -> (f32, Option<(f32, f32)>) {
        let f0 = self.ifc(b);
        let f1 = b.fl.as_ref().map(|_| Rc::new(self.build_ifc(b, true)));
        let st = &b.st;
        let wm = st.wm;
        let mut y = 0f32;
        let mut base: Option<(f32, f32)> = None;
        let mut pt = Pt { it: 0, off: 0, rt: 0 };
        let part = self.rt_part.get().filter(|p| p.0 == b.id);
        if let Some((_, a, _)) = part {
            pt.it = f0.it.iter().position(|t| t.k == IK::Text && t.b > a).unwrap_or(0);
            pt.off = a
        }
        // The rest of an inline box split by a block is no longer the first line
        let cont = b.anon && b.kids.first().is_some_and(|k| k.shell.is_some() && !k.edges.0);
        let mut first = !cont;
        let mut after_forced = true;
        let rtl = (st.dir == Dir::Rtl) != (wm == Wm::Slr);
        let mut oofs: Vec<(f32, f32, Oof)> = vec![];
        let mut floats: Vec<(usize, Vec<(u64, bool)>)> = vec![];
        let v0 = asm.v.len();
        // Balancing: smallest width that keeps the same number of lines
        let balanced = matches!(st.wrap_style, WrapStyle::Balance) && !st.nowrap;
        let limit = if balanced { self.balance(b, &f0, f1.as_ref(), cw, hdef, bfc, x0, y0) } else { None };
        let even = if balanced { self.pretty(b, &f0, f1.as_ref(), cw, hdef, bfc, x0, y0, first, true) } else { vec![] };
        let limit = limit.filter(|_| even.is_empty());
        let pretty = if !even.is_empty() { even } else if matches!(st.wrap_style, WrapStyle::Pretty) && !st.nowrap { self.pretty(b, &f0, f1.as_ref(), cw, hdef, bfc, x0, y0, first, false) } else { vec![] };
        // `text-fit`: no effect beside a float
        let fit = Some(st.text_fit).filter(|t| t.0 > 0 && !f0.it.iter().any(|i| i.k == IK::Float) && bfc.bounds(y0, 1.0, x0, x0 + cw) == (x0, x0 + cw));
        let mut all = 1.0;
        if let Some((grow, 0, _)) = fit {
            // A single factor: that of the widest line
            let mut widest: Option<f32> = None;
            let (mut p, mut bfc) = (pt, bfc.clone());
            let mut n = 0;
            loop {
                let f = if n == 0 && first { f1.as_ref().unwrap_or(&f0) } else { &f0 };
                let r = self.brkline(b, f, p, 0.0, cw, hdef, &mut bfc, x0, y0, 0.0, pretty.iter().find(|p| p.0 == n).map(|p| p.1).or(limit), &[]);
                let l = self.build(b, f, &r, st, 0.0, cw, x0, false, hdef);
                if let Some(k) = fit_line(f, &r, l.w, cw) {
                    widest = Some(widest.map_or(k, |w| w.min(k)))
                }
                n += 1;
                match r.next {
                    Some(x) if x != p => p = x,
                    _ => break,
                }
            }
            all = widest.map_or(1.0, |k| fit_cap(k, grow, st.text_fit.2))
        }
        let mut sized: Option<(f32, bool, B, Rc<Ifc>)> = None;
        let mut turn = 0;
        let mut last_trim = 0.0;
        let mut clr = f32::MIN;
        let mut stop = None;
        let mut lines = 0;
        // Drop cap that sticks out above the first line: the text moves down
        fn raise(b: &Bx) -> Option<(f32, f32)> {
            for k in &b.kids {
                if k.letter {
                    return k.st.initial_letter;
                }
                if matches!(k.k, K::Inline) {
                    return raise(k);
                }
                if !matches!(k.k, K::Text(_)) || !crate::boxes::blank(k) {
                    return None;
                }
            }
            None
        }
        let cap = raise(b);
        // It goes below the previous drop caps, with its line
        let lift = cap.map_or(0.0, |c| c.0 + bfc.caps(None).map_or(0.0, |v| (v - y0 - y).max(0.0)));
        // Room left by the floats, in the direction of the line
        let room = |br: &Broken| if st.rtl() { (cw - (br.r - x0), cw - (br.l - x0)) } else { (br.l - x0, br.r - x0) };
        loop {
            let f: &Rc<Ifc> = if first { f1.as_ref().unwrap_or(&f0) } else { &f0 };
            let lst: Rc<Style> = if first { b.fl.clone().unwrap_or(st.clone()) } else { st.clone() };
            let ind = {
                let (l, hanging, each) = &st.indent;
                let on = if *each { after_forced } else { first };
                if on != *hanging { l.get(cw) } else { 0.0 }
            };
            // It has already taken the indent
            let ind = if first && cap.is_some() { 0.0 } else { ind };
            let limit = pretty.iter().find(|p| p.0 == turn).map(|p| p.1).or(limit);
            turn += 1;
            let mut ly = y0 + y;
            let mut h = 0f32;
            let mut tries = 0;
            let mut closer = false;
            let mut save = bfc.clone();
            // Floats at the start of the line, placed before the line moves down
            let mut fixed: Vec<(f32, f32, Rc<Frag>, usize)> = vec![];
            let mut big: Option<Rc<Style>> = None;
            let (br, line) = loop {
                *bfc = save.clone();
                let old = self.line_fr.replace(frag.map(|f| (f.0, f.1 - y0)));
                let br = self.brkline(b, f, pt, ind, cw, hdef, bfc, x0, ly, h, limit, &fixed);
                self.line_fr.set(old);
                let mut br = br;
                let mut line = self.build(b, f, &br, &lst, ind, cw, x0, first && base.is_none(), hdef);
                if let Some((grow, how, cap)) = fit {
                    let k = match how {
                        0 => all,
                        1 if br.forced || br.next.is_none() => 1.0,
                        _ => fit_line(f, &br, line.w, cw).map_or(1.0, |k| fit_cap(k, grow, cap)),
                    };
                    if k != 1.0 {
                        if !sized.as_ref().is_some_and(|s| s.0 == k && s.1 == first) {
                            let b2 = Rc::new(fitted(b, k, !f0.it.iter().any(|i| i.k == IK::Text && (i.st.letter.raw(0.0) != 0.0 || i.st.word.raw(0.0) != 0.0))));
                            let f2 = if first && b.fl.is_some() { Rc::new(self.build_ifc(&b2, true)) } else { self.ifc(&b2) };
                            sized = Some((k, first, b2, f2))
                        }
                        let (_, _, b2, f2) = sized.as_ref().unwrap();
                        for x in &mut br.li {
                            if matches!(x.k, LK::Text(_)) && x.b > x.a {
                                let it = &f2.it[x.it];
                                x.w = cq(if x.a == it.a && x.b == it.b { f2.wd(x.a, x.b) } else { self.piece_w(f2, it, x.a, x.b) })
                            }
                        }
                        let root = if first { b2.fl.clone().unwrap_or(b2.st.clone()) } else { b2.st.clone() };
                        line = self.build(b2, f2, &br, &root, ind, cw, x0, first && base.is_none(), hdef);
                        big = Some(root)
                    }
                }
                tries += 1;
                if tries > 40 {
                    break (br, line);
                }
                let narrow = br.l > x0 + 0.01 || br.r < x0 + cw - 0.01;
                if narrow && cw > 0.0 && !st.nowrap && br.content && line.w + ind > br.r - br.l + 0.02 {
                    // Nothing fits beside the floats: move down
                    if let Some(mut n) = bfc.next(ly) {
                        {
                            // Along a shape, skip at once the heights where it does not fit either
                            while let (true, Some(m)) = ({
                                let (l, r) = bfc.bounds(n, line.h, x0, x0 + cw);
                                (l > x0 + 0.01 || r < x0 + cw - 0.01) && line.w + ind > r - l + 0.02
                            }, bfc.next(n)) {
                                n = m
                            }
                            fixed.extend(br.placed.iter().cloned());
                            save.fl = bfc.fl.clone();
                            save.top = bfc.top;
                            ly = n;
                            h = 0.0;
                            continue;
                        }
                    }
                }
                let tall = if br.content { line.sink(bfc, y0, ly - y0) + line.h.max(line.ann.map_or(0.0, |a| a.1)) } else { line.h };
                if br.content && tall > h {
                    let (l, r) = bfc.bounds(ly, tall, x0, x0 + cw);
                    if l > br.l + 0.01 || r < br.r - 0.01 {
                        if line.w + ind > r - l + 0.02 || true {
                            h = tall;
                            continue;
                        }
                    }
                }
                // Along a shape, a line lower than the height tried moves closer
                if br.content && tall < h && !closer && bfc.fl.iter().any(|f| f.shape.is_some()) {
                    closer = true;
                    h = tall;
                    continue;
                }
                break (br, line);
            };
            let mut lh = line.h;
            if br.content || line.h > 0.0 {
                // A ruby that sticks out first takes the room above
                let over = cap.map_or(0.0, |c| (line.asc - c.1).max(0.0));
                y = ly - y0 + if first && br.content { (lift - over).max(0.0) } else { 0.0 }
            }
            let mut low = 0.0;
            if br.content && lh > 0.0 {
                // The annotation first takes the room left above, then the line moves down
                if let (Some(fr), true) = (frag, line.ann.is_some() || line.dots.is_some()) {
                    let s = line.sink(bfc, y0, y);
                    let all = s + lh.max(line.ann.map_or(0.0, |a| a.1));
                    if (s > 0.0 || all > lh) && crate::brk::within(fr, y) > 0.0 && Self::crosses((fr.0, fr.1), y, all) {
                        self.short.set(self.short.get().min((y + all - Self::next_col(fr, y)).max(0.02)));
                        y = Self::next_col(fr, y);
                        bfc.ann = (y0 + y, None);
                        bfc.low = y0 + y
                    }
                }
                if !(trim.0 && base.is_none()) {
                    low = line.sink(bfc, y0, y);
                    y += low
                }
                let at = y0 + y;
                bfc.ann.0 = bfc.ann.0.max(at + line.em.1);
                // The line spacing under the text stays free
                let free = (line.h - line.asc - self.fmet(st).1).max(0.0);
                bfc.low = bfc.low.max(at + line.h - free);
                if let Some(a) = line.ann.filter(|a| a.1 > line.em.1) {
                    bfc.ann.1 = Some(at + a.1)
                }
            }
            // Trimming of the top and bottom of this line
            let (hi, lo) = (line.asc - self.trim_edge(big.as_ref().unwrap_or(&lst), wm != Wm::Vlr), line.h - line.asc - self.trim_edge(big.as_ref().unwrap_or(st), wm == Wm::Vlr));
            let mut cut = trim.0 && base.is_none() && lh > 0.0;
            let mut z = f32::MAX;
            if let Some(fr) = frag {
                let head = |y: f32| cut || ctrim.0 && fr.1 + y > 0.02 && crate::brk::within(fr, y) == 0.0;
                let tail = if ctrim.1 || trim.1 && br.next.is_none() { lo } else { 0.0 };
                let all = lh;
                let lh = lh - tail - if head(y) { hi } else { 0.0 };
                let mut lb = self.line_brk.borrow_mut();
                if br.content || lh > 0.0 {
                    let n = lb.1.len();
                    let must = lb.0.contains(&n) && crate::brk::within(fr, y) > 0.0;
                    let y1 = y;
                    // Moved below its annotations at the very top of a column, it stays there
                    let held = low > 0.0 && line.ann.is_some() && crate::brk::within(fr, y - low) == 0.0;
                    let push = lh > 0.0 && !held && Self::crosses((fr.0, fr.1), y, lh);
                    if push || must {
                        if push {
                            let need = y + lh - Self::next_col(fr, y);
                            if need > 0.0 {
                                self.short.set(self.short.get().min(need))
                            }
                        }
                        y = if push { Self::push(fr, y, if ctrim.0 { all - tail - hi } else { lh }) } else { Self::next_col(fr, y) }
                    }
                    cut = all > 0.0 && head(y);
                    if ctrim.1 {
                        z = Self::next_col(fr, y)
                    }
                    let at = crate::brk::within(fr, y) == 0.0 && (n > 0 || y > y1);
                    lb.1.push(at)
                }
            }
            // An enlarged first line (ruby) moves the drop cap down with its baseline
            let sunk = cap.filter(|_| first && br.content).map_or(0.0, |c| (line.asc - c.1 - lift).max(0.0) + low);
            if sunk > 0.0 {
                for f in bfc.fl.iter_mut().rev().filter(|f| f.cap).take(1) {
                    f.y0 += sunk;
                    f.y1 += sunk
                }
            }
            // The floats follow the trimmed text
            let up = if cut { hi } else if trim.1 && !br.content && br.next.is_none() { last_trim } else { 0.0 };
            if up != 0.0 {
                let n = bfc.fl.len();
                for f in &mut bfc.fl[n - br.placed.len().min(n)..] {
                    f.y0 -= up;
                    f.y1 -= up
                }
            }
            let sunk = sunk - up;
            for (x, fy, fr, it) in fixed.iter().chain(&br.placed) {
                let fy = fy + if fr.bx.as_ref().is_some_and(|b| b.letter) { sunk } else { -up };
                let i = if st.rtl() { cw - (x - x0) - fr.is(wm) } else { x - x0 };
                if !fr.oof.borrow().is_empty() {
                    floats.push((asm.v.len(), holders(f, *it)))
                }
                asm.v.push((start + i, top + fy - y0, fr.clone()))
            }
            // Trimming of the top of the first line
            let mut shift = 0.0;
            if cut {
                shift = hi;
                lh -= shift
            }
            if trim.1 && (lh > 0.0 || br.content) {
                last_trim = lo
            }
            for (x, blk, bx, inl) in line.oof {
                let ax0 = Ax::of(st);
                let (ax, ay) = (static_side(bx.st.js, &bx.st, ax0.is, st.rtl()), static_side(bx.st.as_, &bx.st, ax0.bs, false));
                let p = if blk {
                    let e = if line.before && lh > 0.0 { y + lh } else { y };
                    (start, top + e)
                } else {
                    (start + if st.rtl() { cw - x } else { x }, top + y - shift)
                };
                // Its static place is one line high
                let p = if ay > 0 { (p.0, p.1 + self.lh(&bx.st) * ay as f32 / 2.0) } else { p };
                oofs.push((p.0, p.1, Oof { bx, x: 0.0, y: 0.0, ax, ay, inl, wm, dir: st.dir, area: None, safe: Default::default() }))
            }
            let mut line_f = line.f;
            if let (true, Some(fs)) = (first && br.content, &b.fl) {
                if fs.bgc.a > 0.0 || fs.bg.iter().any(|l| !matches!(l.image, Img::None)) {
                    self.first_line_bg(&mut line_f, b, fs, line.asc, wm)
                }
            }
            if lh > 0.0 || br.content {
                let bl = top + y - shift + line.asc;
                base = Some((base.map(|b| b.0).unwrap_or(bl), bl));
                if let (Some(t), true) = (&st.text_overflow, st.ovx != Overflow::Visible || b.anon && b.of.is_none()) {
                    self.ellipsis(b, &mut line_f, room(&br), t, false)
                }
                asm.v.push((start, top + y - shift, Rc::new(line_f)));
                lines += 1
            } else if !line_f.kids.is_empty() {
                asm.v.push((start, top + y, Rc::new(line_f)))
            }
            y = (y + frag.map(|fr| crate::brk::taken(fr, y, lh)).unwrap_or(lh)).min(z);
            // Floats that did not fit on the line
            for p in &br.pend {
                let k = &f.it[*p].bx;
                let (x, fy, fr) = self.float(k, st, cw, hdef, bfc, x0, y0 + y, frag.map(|f| (f.0, f.1 - y0)));
                let i = if st.rtl() { cw - (x - x0) - fr.is(wm) } else { x - x0 };
                if !fr.oof.borrow().is_empty() {
                    floats.push((asm.v.len(), holders(f, *p)))
                }
                asm.v.push((start + i, top + fy - y0, fr))
            }
            if br.forced {
                if let Some(l) = br.li.iter().find(|l| matches!(l.k, LK::Br)) {
                    let c = self.clear_bits(f.it[l.it].bx.st.clear, st);
                    if matches!(f.it[l.it].bx.k, K::Br) {
                        if let Some(c) = bfc.clear(c) {
                            y = y.max(c - y0);
                            clr = c - y0
                        }
                    }
                }
            }
            if br.content {
                first = false
            }
            after_forced = br.forced;
            if let Some(c) = self.clamp.get() {
                if br.content && c == 0 {
                    self.clamp_more.set(true)
                } else if br.content {
                    let c = c - 1;
                    self.clamp.set(Some(c));
                    if c == 0 {
                        if self.clamp_dots.get() {
                            // Last visible line: ellipsis
                            if let Some(l) = asm.v.pop() {
                                let mut fr = Rc::try_unwrap(l.2).unwrap_or_else(|f| Rc::try_unwrap(dup(&f)).ok().unwrap());
                                self.ellipsis(b, &mut fr, room(&br), "\u{2026}", true);
                                asm.v.push((l.0, l.1, Rc::new(fr)))
                            }
                        }
                        stop = Some((if trim.1 || self.clamp_trim.get() { y - lo } else { y }, base))
                    }
                }
            }
            match br.next {
                Some(n) if n != pt || br.content => pt = n,
                _ => break,
            }
        }
        if trim.1 && base.is_some() {
            y = (y - last_trim).max(clr)
        }
        if let (Some(z), true) = (bfc.ann.1, f0.ruby && bfc_root(b)) {
            // Annotation under the last line: it first takes the padding
            let s = sides(wm)[if wm == Wm::Vlr { 0 } else { 2 }];
            y = y.max(z - y0 - st.padding[s].get(cw))
        }
        if lines > 1 {
            strips(&mut asm.v[v0..], wm, st.dir)
        }
        for (i, bb, o) in oofs {
            // A positioned box in a positioned inline box is aligned on it
            let (x, y) = Asm::phys(wm, st.dir, i, bb, 0.0, 0.0, 0.0, 0.0);
            let mut o2 = o.clone();
            o2.x = x;
            o2.y = y;
            if rtl {
                if wm.vertical() { o2.ay = 2 } else { o2.ax = 2 }
            }
            if wm.flipped() {
                o2.ax = 2
            }
            if self.in_inline(asm, v0, &o2, st, cw, hdef, frag.map(|f| (f.0, f.1 - top))) {
                continue;
            }
            asm.oof.push((i, bb, o))
        }
        // Those of a float go through the inline boxes that contain it
        for (n, inl) in floats {
            let Some((li, lb, mut fr)) = asm.v.get(n).cloned() else { continue };
            if inl.is_empty() || fr.oof.borrow().is_empty() {
                continue;
            }
            fr = dup(&fr);
            asm.v[n].2 = fr.clone();
            let (x, y) = Asm::phys(wm, st.dir, li, lb, fr.is(wm), fr.bs(wm), 0.0, 0.0);
            for mut o in fr.oof.take().into_iter() {
                o.inl.splice(0..0, inl.iter().copied());
                let o2 = Oof { x: o.x + x, y: o.y + y, ..o.clone() };
                if !self.in_inline(asm, v0, &o2, st, cw, hdef, frag.map(|f| (f.0, f.1 - top))) {
                    fr.oof.borrow_mut().push(o)
                }
            }
        }
        // And those contained by the blocks placed in the lines
        for n in v0..asm.v.len() {
            let (li, lb, f) = asm.v[n].clone();
            if !matches!(f.k, FK::Line) || f.oof.borrow().is_empty() {
                continue;
            }
            let (x, y) = Asm::phys(wm, st.dir, li, lb, f.is(wm), f.bs(wm), 0.0, 0.0);
            for o in f.oof.take().into_iter() {
                let o2 = Oof { x: o.x + x, y: o.y + y, ..o.clone() };
                if !self.in_inline(asm, v0, &o2, st, cw, hdef, frag.map(|f| (f.0, f.1 - top))) {
                    f.oof.borrow_mut().push(o)
                }
            }
        }
        stop.unwrap_or((y, base))
    }
    /// Places a positioned box (physical place) in the inline box that contains it. False if it is not here.
    #[allow(clippy::too_many_arguments)]
    fn in_inline(&self, asm: &mut Asm, v0: usize, o: &Oof, st: &Rc<Style>, cw: f32, hdef: Option<f32>, frag: Option<(f32, f32)>) -> bool {
        let (wm, dir) = (st.wm, st.dir);
        let Some((rect, ist, rel)) = o.owner().and_then(|id| self.inline_rect(asm, v0, id, wm, dir, cw, hdef)) else { return false };
        let seen = || {
            asm.v.iter().map(|(li, lb, f)| {
                let (x, y) = Asm::phys(wm, dir, *li, *lb, f.is(wm), f.bs(wm), 0.0, 0.0);
                (x, y, f.clone())
            }).collect::<Vec<_>>()
        };
        let Some(r) = self.absolute(o, rect, &ist, &seen) else { return true };
        let (x, y, k) = self.oof_brk(o, rect, wm, 0.0, frag, r);
        let (x, y) = (x + rel.0, y + rel.1);
        // Back to logical coordinates (the conversion is its own inverse)
        let (wi, wb) = (k.is(wm), k.bs(wm));
        let (pi, pb) = if wm.vertical() { (y, x) } else { (x, y) };
        let li = if st.rtl() { -pi - wi } else { pi };
        let lb = if wm.flipped() { -pb - wb } else { pb };
        asm.v.push((li, lb, k));
        true
    }
    /// Background of ::first-line: an inline box around the content of the line.
    fn first_line_bg(&self, f: &mut Frag, b: &Bx, fs: &Rc<Style>, asc: f32, wm: Wm) {
        if f.kids.is_empty() {
            return;
        }
        let p = self.f.primary(fs);
        let v = wm.vertical();
        let (mut a, mut z) = (f32::MAX, f32::MIN);
        for k in &f.kids {
            let (s, w) = if v { (k.y, k.f.h) } else { (k.x, k.f.w) };
            a = a.min(s);
            z = z.max(s + w)
        }
        let (top, h) = (asc - p.asc, p.asc + p.desc);
        let mut o = crate::boxes::clone(&share(b));
        o.st = fs.clone();
        o.id |= 1 << 44;
        o.k = K::Inline;
        o.kids = vec![];
        o.node = None;
        let mut g = Frag::new(Some(Rc::new(o)), fs.clone(), FK::Inline(true, true));
        let (x, y) = if v { (if wm.flipped() { f.w - top - h } else { top }, a) } else { (a, top) };
        (g.w, g.h) = if v { (h, z - a) } else { (z - a, h) };
        g.kids = std::mem::take(&mut f.kids);
        for k in g.kids.iter_mut() {
            k.x -= x;
            k.y -= y
        }
        f.kids.push(Kid { x, y, f: Rc::new(g) })
    }
    fn trim_edge(&self, st: &Style, over: bool) -> f32 {
        let f = self.f.primary(st);
        if central(st) {
            let e = base_of(st, f.asc, f.desc);
            return if over { e.0 } else { e.1 };
        }
        let k = if over { st.text_box_edge.0 } else { st.text_box_edge.1 };
        match (over, k) {
            (true, 2) => (f.face.m[4] * f.size).round(),
            (true, 3) => f.xh().round(),
            (false, 4) => 0.0,
            (true, _) => f.asc,
            _ => f.desc,
        }
    }
    /// Rectangle (padding edge) covered by an inline box, its style and its relative offset.
    #[allow(clippy::too_many_arguments)]
    fn inline_rect(&self, asm: &Asm, v0: usize, id: u64, wm: Wm, dir: Dir, cw: f32, hdef: Option<f32>) -> Option<(Rect, Rc<Style>, (f32, f32))> {
        fn find(f: &Frag, id: u64, x: f32, y: f32, out: &mut Vec<(Rect, Rc<Style>, [f32; 4])>) {
            for k in &f.kids {
                if matches!(k.f.k, FK::Inline(..)) {
                    if k.f.bx.as_ref().is_some_and(|b| b.id == id) {
                        out.push((Rect::new(x + k.x, y + k.y, k.f.w, k.f.h), k.f.st.clone(), k.f.bor))
                    } else {
                        find(&k.f, id, x + k.x, y + k.y, out)
                    }
                }
            }
        }
        let mut v = vec![];
        for (i, b, f) in asm.v.iter().skip(v0) {
            if matches!(f.k, FK::Line) {
                let (x, y) = Asm::phys(wm, dir, *i, *b, f.is(wm), f.bs(wm), 0.0, 0.0);
                let n = v.len();
                find(f, id, x, y, &mut v);
                if f.bs(wm) == 0.0 {
                    // Line without height: its boxes have none either
                    for (r, ..) in &mut v[n..] {
                        if wm.vertical() { (r.x, r.w) = (x, 0.0) } else { (r.y, r.h) = (y, 0.0) }
                    }
                }
            }
        }
        let first = v.first()?;
        let st = first.1.clone();
        let r = span_of(&v.iter().map(|x| (x.0, x.2)).collect::<Vec<_>>(), wm, dir == Dir::Rtl);
        let rel = self.rel_offset(&st, if wm.vertical() { hdef.unwrap_or(0.0) } else { cw }, if wm.vertical() { Some(cw) } else { hdef }, wm, dir);
        Some((r, st, rel))
    }
    pub fn rel_offset(&self, st: &Style, w: f32, h: Option<f32>, wm: Wm, dir: Dir) -> (f32, f32) {
        crate::layout::rel_offset(st, w, h, wm, dir)
    }
    #[allow(clippy::too_many_arguments)]
    fn balance(&self, b: &Bx, f0: &Rc<Ifc>, f1: Option<&Rc<Ifc>>, cw: f32, hdef: Option<f32>, bfc: &Bfc, x0: f32, y0: f32) -> Option<f32> {
        let lh = self.lh(&b.st);
        let (l, hanging, _) = &b.st.indent;
        let ind = l.get(cw);
        let count = |w: f32| -> usize {
            let mut n = 0;
            let mut bfc = bfc.clone();
            let mut p = Pt { it: 0, off: 0, rt: 0 };
            loop {
                let f = if n == 0 { f1.unwrap_or(f0) } else { f0 };
                let i = if (n == 0) != *hanging { ind } else { 0.0 };
                let r = self.brkline(b, f, p, i, cw, hdef, &mut bfc, x0, y0 + n as f32 * lh, 0.0, Some(w), &[]);
                n += 1;
                if n > 7 {
                    return n;
                }
                match r.next {
                    Some(x) if x != p => p = x,
                    _ => return n,
                }
            }
        };
        let n = count(cw);
        if n < 2 || n > 6 || self.clamp.get().is_some_and(|c| n > c as usize) || f0.it.iter().any(|i| i.k == IK::Br) {
            return None;
        }
        // A word already sticks out: nothing is balanced
        if self.mm(b).0 > cw + 0.02 {
            return None;
        }
        let (mut lo, mut hi) = (cw / 2.0 / n as f32, cw);
        if b.st.ov_wrap != OvWrap::Normal {
            lo = lo.max(self.mm(b).0.min(cw))
        }
        while hi - lo > 0.5 {
            let m = (lo + hi) / 2.0;
            if count(m) > n { lo = m } else { hi = m }
        }
        Some(hi.ceil().min(cw))
    }
    /// `text-wrap: pretty`: no lone word on a short last line. The last four lines of the paragraph
    /// break where the squared white space is smallest; a lone word costs 50,000. Returns (line, width not to exceed).
    #[allow(clippy::too_many_arguments)]
    fn pretty(&self, b: &Bx, f0: &Rc<Ifc>, f1: Option<&Rc<Ifc>>, cw: f32, hdef: Option<f32>, bfc: &Bfc, x0: f32, y0: f32, fresh: bool, even: bool) -> Vec<(usize, f32)> {
        let mut out = vec![];
        let floats = f0.it.iter().filter(|i| i.k == IK::Float).count();
        let lead = even && f0.it.iter().take_while(|i| i.k == IK::Float || i.k == IK::Text && f0.tx[i.a..i.b].iter().all(|c| soft(&i.st, *c))).filter(|i| i.k == IK::Float).count() == floats;
        if floats > 0 && !lead || !bfc.fl.is_empty() && bfc.bounds(y0, 1e6, x0, x0 + cw) != (x0, x0 + cw) {
            return out;
        }
        let (l, hanging, each) = &b.st.indent;
        // Line: start, start of paragraph
        let ind = |i: usize, start: bool| if (if *each { start } else { i == 0 && fresh }) != *hanging { l.get(cw) } else { 0.0 };
        let of = |i: usize| if i == 0 && fresh { f1.unwrap_or(f0) } else { f0 };
        let lh = self.lh(&b.st);
        let mut beside = bfc.clone();
        if floats > 0 {
            self.brkline(b, of(0), Pt { it: 0, off: 0, rt: 0 }, ind(0, true), cw, hdef, &mut beside, x0, y0, lh, None, &[]);
        }
        let line = |p: Pt, i: usize, start: bool, w: Option<f32>| {
            if floats == 0 {
                return self.brkline(b, of(i), p, ind(i, start), cw, hdef, &mut bfc.clone(), x0, y0, 0.0, w, &[]);
            }
            // Floats placed with the first line; the following ones go beside or below
            let mut own = if i == 0 { bfc.clone() } else { beside.clone() };
            self.brkline(b, of(i), p, ind(i, start), cw, hdef, &mut own, x0, y0 + i as f32 * lh, lh, w, &[])
        };
        // Width without the trailing spaces, and whether there is only one word
        let size = |r: &Broken, i: usize, start: bool| -> (f32, bool) {
            let f = of(i);
            // An edge closed just before the break does not count
            let tail: f32 = if even && r.next.is_some() { r.li.iter().rev().take_while(|x| matches!(x.k, LK::Close | LK::Oof)).map(|x| x.w).sum() } else { 0.0 };
            let mut w = ind(i, start) + r.li.iter().map(|x| x.w).sum::<f32>() - tail;
            if hyphened(r) {
                w += r.li.iter().rev().find(|x| matches!(x.k, LK::Text(_))).map_or(0.0, |x| self.hyphen(&f.it[x.it].st).2)
            }
            if let Some(x) = r.li.iter().rev().find(|x| !matches!(x.k, LK::Close | LK::Oof | LK::Br)) {
                if matches!(x.k, LK::Text(_)) {
                    if x.b < f.it[x.it].b && f.bk(x.b) == 0 {
                        // Broken in the middle of a word: nothing shorter to try
                        return (0.0, false);
                    }
                    let mut e = x.b;
                    while e > x.a && soft(&f.it[x.it].st, f.tx[e - 1]) {
                        e -= 1
                    }
                    // Same measure as for breaking the line, before any kerning redone at the edge
                    w += (f.wd(x.a, e)).max(x.w - (f.wd(e, x.b))) - x.w
                }
            }
            let mut some = false;
            let mut one = true;
            for x in &r.li {
                match x.k {
                    LK::Text(_) => {
                        for p in x.a..x.b {
                            if some && f.bk(p) == 1 {
                                one = false
                            }
                            some = true
                        }
                    }
                    LK::Atom(..) | LK::Tab => {
                        one &= !(some && f.bk(x.a) > 0);
                        some = true
                    }
                    _ => {}
                }
            }
            (w, one)
        };
        // Minikin's penalties: hyphen, and one more line
        let just = matches!(b.st.talign, TAlign::Justify);
        let dash = 2.0 * b.st.font_size * cw * if just { 0.25 } else { 1.0 };
        if even {
            let more = if just { 0.0 } else { dash * 2.0 };
            // Too few possible breaks, or `::first-line`: Chromium looks for the smallest width instead
            let own = |p: &usize| f0.it.iter().any(|t| *p >= t.a && *p < t.b && !matches!(t.k, IK::Oof | IK::Float));
            if f1.is_some() || (1..f0.tx.len()).filter(|p| f0.bk(*p) > 0 && own(p)).count() < 3 {
                return out;
            }
            // Only up to the first forced break
            let first = Pt { it: 0, off: 0, rt: 0 };
            let (mut p, mut n) = (first, 0);
            loop {
                let r = line(p, n, n == 0, None);
                n += 1;
                match r.next {
                    _ if r.forced => break,
                    Some(x) if x != p && n < 7 => p = x,
                    _ => break,
                }
            }
            if (2..=6).contains(&n) && !self.clamp.get().is_some_and(|c| n > c as usize) {
                let mut k = Seek { line: &line, size: &size, cw, even: true, dash, memo: vec![] };
                let mut best: Option<(f32, Vec<f32>)> = None;
                for m in n..=n + 1 {
                    if let Some((c, v)) = k.go(first, 0, true, m, f32::MAX) {
                        let c = c + more * m as f32;
                        if best.as_ref().is_none_or(|b| c < b.0) {
                            best = Some((c, v))
                        }
                    }
                }
                if let Some((_, v)) = best {
                    out.extend(v.into_iter().enumerate())
                }
            }
            return out;
        }
        // Lines as they come
        let mut all: Vec<(Pt, bool, f32, bool)> = vec![];
        let mut p = Pt { it: 0, off: 0, rt: 0 };
        let mut start = true;
        let mut para = 0;
        loop {
            let i = all.len();
            let r = line(p, i, start, None);
            let (w, one) = size(&r, i, start);
            all.push((p, start, w, hyphened(&r)));
            start = r.forced;
            let end = r.forced || r.next.is_none();
            if end && i > para && (one || all[i - 1].3) && w < cw / 3.0 {
                let n = (i + 1 - para).min(4);
                let s = i + 1 - n;
                let worst = all[s..i].iter().map(|x| (cw - x.2).powi(2) + if x.3 { dash } else { 0.0 }).sum::<f32>() + ALONE;
                let mut k = Seek { line: &line, size: &size, cw, even: false, dash, memo: vec![] };
                if let Some((c, v)) = k.go(all[s].0, s, all[s].1, n, worst + 1.0) {
                    if c < worst - 0.01 {
                        out.extend(v.into_iter().enumerate().map(|(j, w)| (s + j, w)))
                    }
                }
            }
            if end {
                para = i + 1
            }
            match r.next {
                Some(x) if x != p && all.len() < 2000 => p = x,
                _ => return out,
            }
        }
    }
    pub fn mm_inline(&self, b: &Bx) -> (f32, f32) {
        let f = self.ifc(b);
        let (mut min, mut max) = (0f32, 0f32);
        // cur: current word, line: current line; t*: trailing spaces that collapse
        let (mut cur, mut line, mut tc, mut tl) = (0f32, 0f32, 0f32, 0f32);
        let mut content = false;
        // Edges opened since the last content: they wrap with what follows
        let mut po = 0f32;
        let (mut fl, mut fr) = (0f32, 0f32);
        let ind = if b.st.indent.1 { 0.0 } else { b.st.indent.0.get(0.0) };
        cur += ind;
        line += ind;
        let mut cols: Vec<(usize, f32, f32)> = vec![];
        // Text stuck to what precedes: it does not wrap alone
        let (mut glue, mut held) = (false, false);
        // Overflow after a column, for the minimum width
        let mut thin_z: Option<f32> = None;
        let mut tail: Option<(&B, f32)> = None;
        // What is already placed, to measure the text before an annotation
        let mut seen: Vec<Li> = vec![];
        let mut tab = 0.0;
        // Edges that the cloned boxes already open repeat on either side of a break
        let clones = f.it.iter().any(|t| t.k == IK::Open && t.st.box_deco_clone);
        let around = |i: usize, fresh: bool| {
            let (mut s, mut e) = (0.0, 0.0);
            let mut u = f.it[i].up;
            while u != NO {
                if f.it[u].st.box_deco_clone && !(fresh && f.it[u..i].iter().all(|t| t.k == IK::Open)) {
                    s += self.edge(&f.it[u], 0.0);
                    e += (u + 1..f.it.len()).find(|z| f.it[*z].k == IK::Close && f.it[*z].up == u).map_or(0.0, |z| self.edge(&f.it[z], 0.0))
                }
                u = f.it[u].up
            }
            (s, e)
        };
        for (i, it) in f.it.iter().enumerate() {
            if f.ruby {
                match it.k {
                    IK::Atom | IK::Br => {
                        seen.push(Li { it: i, a: it.a, b: it.b, w: 0.0, k: LK::Br });
                        if it.k == IK::Br {
                            tab = 0.0
                        }
                        tail = None
                    }
                    IK::Text => seen.push(Li { it: i, a: it.a, b: it.b, w: 0.0, k: LK::Text(false) }),
                    IK::Close if annot(&it.bx).is_some() => seen.push(Li { it: i, a: it.a, b: it.b, w: 0.0, k: LK::Close }),
                    _ => {}
                }
                match it.k {
                    IK::Tab | IK::Text => {
                        if let Some((rt, z)) = tail.take() {
                            let o = self.overhang(rt, z, self.ahead(b, &f, i, 0, line));
                            tab += o;
                            line -= o;
                            if let Some(z) = thin_z.take() {
                                cur -= self.overhang(rt, z, self.ahead(b, &f, i, 0, line))
                            } else if f.bk(it.a) == 0 {
                                cur -= o
                            }
                        }
                    }
                    _ => {}
                }
            }
            macro_rules! brk {
                () => {{
                    let (s, e) = if clones { around(i, po != 0.0) } else { (0.0, 0.0) };
                    min = min.max(cur - po - tc + e);
                    cur = po + s;
                    #[allow(unused_assignments)]
                    {
                        tc = 0.0
                    }
                }};
            }
            match it.k {
                IK::Open | IK::Close => {
                    let e = self.edge(it, 0.0);
                    cur += e;
                    line += e;
                    if it.k == IK::Open {
                        po += e
                    } else {
                        po = 0.0
                    }
                    if e != 0.0 && it.k == IK::Close {
                        tl = 0.0
                    }
                    if let (true, Some(rt)) = (f.ruby, annot(&it.bx)) {
                        if it.k == IK::Open {
                            tail = None;
                            // The text just before stays with it, except after a space
                            glue = content && tc == 0.0;
                            if content && f.bk(it.a) > 0 && !glue {
                                brk!()
                            }
                            cols.push((i, cur, line));
                            held = glue
                        } else if let Some((n, _, l0)) = cols.pop() {
                            let bw = line - l0;
                            // A column that can wrap only counts its largest piece of base
                            let cut = f.rcut.iter().find(|c| c.0 == n && (it.a - f.it[n].a > 4 || self.ifc(rt).tx.len() > 8));
                            let mut thin = 0f32;
                            thin_z = None;
                            if let Some(c) = cut {
                                let mut p = f.it[n].a;
                                let mut seg = 0f32;
                                for e in c.2.iter().copied().chain([it.a]) {
                                    seg = seg.max(cq(f.wd(p, (p..e).rev().find(|x| f.tx[*x] != ' ').map_or(p, |x| x + 1))));
                                    p = e
                                }
                                // The annotation then overflows around this piece
                                let aw = self.annot_w(rt);
                                thin = bw - seg.max(aw);
                                if aw > seg {
                                    let (a, z, _) = spread(rt.st.ruby_align, aw - seg, 0);
                                    if held {
                                        cur -= self.overhang(rt, a, self.near(&f, seen.iter().rev().skip_while(|x| x.it >= n), true))
                                    }
                                    thin_z = Some(z);
                                    tail = Some((rt, 0.0))
                                }
                            }
                            cur -= thin;
                            glue = cut.is_some();
                            let d = self.annot_w(rt) - bw;
                            if d > 0.0 {
                                let li: Vec<Li> = f.it[n..i].iter().enumerate().filter(|t| t.1.k == IK::Text).map(|(k, t)| Li { it: n + k, a: t.a, b: t.b, w: 0.0, k: LK::Text(false) }).collect();
                                let mut ops = vec![];
                                self.stretch(&f, &li, 0, li.len(), false, true, &mut ops);
                                let (a, z, _) = spread(rt.st.ruby_align, d, ops.len());
                                let o = self.overhang(rt, a, self.near(&f, seen.iter().rev().skip_while(|x| x.it >= n), true));
                                line += d - o;
                                if cut.is_none() {
                                    cur += d - if held { o } else { 0.0 }
                                }
                                tail = Some((rt, z));
                                tl = 0.0;
                                tc = 0.0
                            }
                            content = true
                        }
                    }
                }
                IK::Oof => {}
                IK::Float => {
                    let c = self.mm_outer(&it.bx, &b.st);
                    min = min.max(c.0);
                    let cl = self.clear_bits(it.bx.st.clear, &b.st);
                    if cl != 0 {
                        max = max.max(fl + fr + if content { 0.0 } else { line });
                        if cl & 1 != 0 {
                            fl = 0.0
                        }
                        if cl & 2 != 0 {
                            fr = 0.0
                        }
                    }
                    if self.float_left(it.bx.st.float, &b.st) { fl += c.1 } else { fr += c.1 }
                }
                IK::Br => {
                    // A forced break leaves on its line the edges opened just before it
                    po = 0.0;
                    brk!();
                    max = max.max(line - tl + fl + fr);
                    line = 0.0;
                    tl = 0.0;
                    content = false;
                    if self.clear_bits(it.bx.st.clear, &b.st) != 0 {
                        fl = 0.0;
                        fr = 0.0
                    }
                }
                IK::Atom => {
                    if content && f.bk(it.a) > 0 {
                        brk!()
                    }
                    let c = if let K::Sym(s) = it.bx.k {
                        let w = self.symbol(&it.bx, s).is(b.st.wm);
                        let ma = self.margin(&it.bx.st, 0.0);
                        let ax = Ax::of(&b.st);
                        let w = w + ma[ax.is] + ma[ax.ie];
                        (w, w)
                    } else {
                        self.mm_outer(&it.bx, &b.st)
                    };
                    cur += c.0;
                    line += c.1;
                    po = 0.0;
                    tc = 0.0;
                    tl = 0.0;
                    content = true
                }
                IK::Tab => {
                    let w = self.tab(&it.st, &b.st, line + tab);
                    if f.ruby {
                        seen.push(Li { it: i, a: it.a, b: it.b, w, k: LK::Tab })
                    }
                    if content && f.bk(it.a) > 0 {
                        brk!()
                    }
                    line += w;
                    cur += w;
                    po = 0.0;
                    tl = 0.0;
                    // A tab hangs at the end of the line
                    tc = if it.st.nowrap || it.st.ws == WsCollapse::BreakSpaces { 0.0 } else { tc + w };
                    content = true
                }
                IK::Text => {
                    let st = &it.st;
                    let mut a = it.a;
                    if !content {
                        while a < it.b && soft(st, f.tx[a]) {
                            a += 1
                        }
                    }
                    if a >= it.b {
                        continue;
                    }
                    let any = !st.nowrap && (st.ov_wrap == OvWrap::Anywhere || st.word_break == WordBreak::BreakWord || st.line_break == LineBreak::Anywhere);
                    if content && !std::mem::take(&mut glue) && (f.bk(a) > 0 || any && f.gb[a]) {
                        if f.bk(a) == 2 {
                            cur += self.hyphen(st).2
                        }
                        brk!()
                    }
                    po = 0.0;
                    let (mut c, l0) = (a, line);
                    while c < it.b {
                        let mut e = c + 1;
                        while e < it.b && f.bk(e) == 0 && !(any && f.gb[e]) {
                            e += 1
                        }
                        let mut t = e;
                        while t > c && f.tx[t - 1] == ' ' && !matches!(st.ws, WsCollapse::BreakSpaces) && !(st.nowrap && !soft(st, ' ')) {
                            t -= 1
                        }
                        let full = f.wd(c, e);
                        // Broken there, the last letter keeps its kerning with the space; at the end of the text it loses it
                        let last = st.ws == WsCollapse::Collapse && e == it.b && (e >= f.tx.len() || f.tx[e] == '\n');
                        let sp = if t > c && t < e && (f.uns[t] && last || f.uns[c]) {
                            let g = self.piece(&f, it, c, if last { t } else { e }).0;
                            full - g.iter().filter(|g| (g.cl as usize) < t).map(|g| g.adv).sum::<f32>()
                        } else {
                            f.wd(t, e)
                        };
                        // A word goes from one rounded place to another in its text
                        cur += cq(f.wd(a, e)) - cq(f.wd(a, c));
                        // What hangs is removed from an already rounded width: the rest is therefore rounded apart
                        let hang = |w: f32| cq(w) - cq(w - sp);
                        let sp = hang(f.wd(a, e));
                        if t > c { tc = sp } else { tc += sp }
                        line = l0 + cq(f.wd(a, e));
                        if t > c { tl = 0.0 }
                        if soft(st, ' ') { tl += sp } else { tl = 0.0 }
                        if e < it.b {
                            if f.bk(e) == 2 {
                                cur += self.hyphen(st).2
                            }
                            brk!()
                        }
                        c = e
                    }
                    content = true
                }
            }
        }
        min = min.max(cur - tc);
        max = max.max(line - tl + fl + fr);
        (cq(min), cq(max.max(min)))
    }

    /// Places where a justified line stretches: (piece, character).
    #[allow(clippy::too_many_arguments)]
    fn stretch(&self, f: &Ifc, li: &[Li], s: usize, end: usize, inter: bool, ideo: bool, ops: &mut Vec<(usize, usize)>) {
        for (n, x) in li.iter().enumerate().take(end).skip(s) {
            if let LK::Text(_) = x.k {
                let st = &f.it[x.it].st;
                if st.combine || st.tjustify == TJustify::None {
                    continue;
                }
                for c in x.a..x.b {
                    let ch = f.tx[c];
                    let nx = (c + 1..x.b).find(|i| !invisible(f.tx[*i])).map(|i| f.tx[i]);
                    if matches!(ch, ' ' | '\u{a0}') {
                        ops.push((n, c))
                    } else if !invisible(ch) && f.gb[c + 1] {
                        let far = nx.is_some() || n + 1 < end;
                        if far && (inter && !(cursive(ch) && nx.is_some_and(cursive)) || ideo && (cjk(ch) || nx.is_some_and(cjk))) && (inter || nx != Some(' ')) {
                            ops.push((n, c))
                        }
                    }
                }
            } else if let LK::Atom(..) = x.k {
                // Combined letters count as one ideograph
                let one = ideo && f.it[x.it].bx.src == (u32::MAX, u32::MAX) && n + 1 < end;
                if one || inter && li.get(n + 1).is_some_and(|x| matches!(x.k, LK::Text(_))) {
                    ops.push((n, x.a))
                }
            }
        }
    }
    /// Annotations of a line: narrower bases spread out. Returns the columns and the gap after each character.
    fn rubies(&self, f: &Ifc, br: &Broken, li: &mut [Li]) -> (Vec<Col>, HashMap<usize, f32>) {
        let mut cols: Vec<Col> = vec![];
        let mut exp: HashMap<usize, f32> = Default::default();
        let mut open = vec![];
        // Pieces may have been added at the end (spaces set apart): the last column goes to the end
        let end = |c: &(usize, usize, usize)| if c.2 + 1 == br.li.len() { li.len() - 1 } else { c.2 };
        let part: Vec<_> = br.rcol.iter().map(|c| (c.0, c.1, end(c))).collect();
        for n in 0..li.len() {
            let cut = part.iter().find(|c| c.2 == n);
            if annot(&f.it[li[n].it].bx).is_none() && cut.is_none() {
                continue;
            }
            match li[n].k {
                LK::Open => open.push(n),
                LK::Close | LK::Text(_) => {
                    let (o, it, rt) = if let Some(c) = cut {
                        (c.1, c.0, br.rts.iter().find(|r| r.0 == c.0).copied())
                    } else {
                        let Some(o) = open.pop() else { continue };
                        (o, f.it[li[n].it].up, None)
                    };
                    let part = rt;
                    let rt = annot(&f.it[it].bx).unwrap();
                    let bw: f32 = li[o..n].iter().map(|x| x.w).sum();
                    let d = self.part_w(rt, part) - bw;
                    let mut c = Col { o, c: n, ov: (0.0, 0.0), it, part, fill: None, out: 0.0 };
                    if d > 0.0 {
                        let mut ops = vec![];
                        self.stretch(f, li, o, n, false, true, &mut ops);
                        let (a, z, each) = spread(rt.st.ruby_align, d, ops.len());
                        for p in &ops {
                            li[p.0].w += each;
                            *exp.entry(p.1).or_insert(0.0) += each
                        }
                        c.ov = (self.overhang(rt, a, self.near(f, li[..o].iter().rev(), true)), self.overhang(rt, z, self.near(f, li[n + 1..].iter(), false)));
                        li[o].w += a - c.ov.0;
                        li[n].w += z - c.ov.1;
                        c.fill = Some((d, ops))
                    }
                    cols.push(c)
                }
                _ => {}
            }
        }
        (cols, exp)
    }
    /// Width of a ruby base from character `p`, in piece `i`.
    fn base_w(&self, f: &Ifc, c: &(usize, usize, Vec<usize>), p: usize, i: usize) -> f32 {
        f.it[i..=c.1].iter().map(|t| if t.k == IK::Text { cq(f.wd(p.max(t.a), t.b)) } else { self.edge(t, 0.0) }).sum()
    }
    /// Width of a piece of annotation.
    fn part_w(&self, rt: &B, part: Option<(usize, usize, usize)>) -> f32 {
        let Some((_, a, z)) = part else { return self.annot_w(rt) };
        let f = self.ifc(rt);
        if a == 0 && z >= f.tx.len() {
            return self.annot_w(rt);
        }
        let mut e = z;
        while e > a && f.tx[e - 1] == ' ' {
            e -= 1
        }
        cq(f.wd(a, e))
    }
    /// A base that is too wide wraps with its annotation: the room is shared according to their widths.
    /// `must`: nothing else can wrap. Returns true if the line ends there.
    #[allow(clippy::too_many_arguments)]
    fn ruby_cut(&self, f: &Ifc, c: &(usize, usize, Vec<usize>), p: usize, r0: usize, i: usize, room: f32, must: bool, o: &mut Broken) -> bool {
        let rt = annot(&f.it[c.0].bx).unwrap();
        let rf = self.ifc(rt);
        let rn = rf.tx.len();
        let bw = self.base_w(f, c, p, i);
        let aw = self.part_w(rt, Some((c.0, r0, rn)));
        let total = bw.max(aw);
        // A short column stays in one piece
        // NaN: break requested to let what follows pass
        let force = room.is_nan();
        if total <= room || f.it[c.1].a - p <= 4 && rn - r0 <= 8 {
            return false;
        }
        // Width of the base up to a break, without the trailing space
        let trim = |f: &Ifc, a: usize, mut e: usize| {
            while e > a && f.tx[e - 1] == ' ' {
                e -= 1
            }
            e
        };
        let wid = |e: usize| -> f32 { f.it[i..c.1].iter().take_while(|t| t.a < e).map(|t| if t.k == IK::Text { cq(f.wd(p.max(t.a), trim(f, p.max(t.a), e.min(t.b)))) } else { self.edge(t, 0.0) }).sum() };
        let lb = room * bw / total + 0.0158;
        let cuts: Vec<usize> = c.2.iter().copied().filter(|e| *e > p).collect();
        let Some(&least) = cuts.first() else { return false };
        // End of the annotation placed with the base broken there
        let end = |cut: usize| {
            let la = if force { aw * wid(cut) / bw } else { room * aw / total } + 0.0158;
            let mut rs = (r0 + 1..rn).filter(|e| rf.bk(*e) == 1).chain([rn]).filter(|e| *e > r0);
            let first = rs.next().unwrap_or(rn);
            rs.filter(|e| self.part_w(rt, Some((c.0, r0, *e))) <= la).max().unwrap_or(first)
        };
        // Does it fit, with what overflows on each side?
        let fits = |cut: usize| {
            let (w, r) = (wid(cut), self.part_w(rt, Some((c.0, r0, end(cut)))));
            if r <= w {
                return true;
            }
            let li: Vec<Li> = f.it[i..c.1].iter().enumerate().filter(|t| t.1.k == IK::Text && t.1.a < cut && t.1.b > p).map(|(k, t)| Li { it: i + k, a: p.max(t.a), b: cut.min(t.b), w: 0.0, k: LK::Text(false) }).collect();
            let mut ops = vec![];
            self.stretch(f, &li, 0, li.len(), false, true, &mut ops);
            let (a, z, _) = spread(rt.st.ruby_align, r - w, ops.len());
            let far = (f32::MAX, 0.0);
            let near = if o.li.is_empty() { (0.0, 0.0) } else { self.near(f, o.li.iter().rev(), true) };
            r - self.overhang(rt, a, near) - self.overhang(rt, z, far) <= room + 0.0158
        };
        let cut = if force {
            *cuts.last().unwrap()
        } else {
            let tight = |e: &usize| wid(*e) <= lb;
            match cuts.iter().copied().rev().find(|e| tight(e) && fits(*e)) {
                Some(e) => e,
                None if must => cuts.iter().copied().rev().find(tight).unwrap_or(least),
                None => return false,
            }
        };
        let end = end(cut);
        let s = if o.rts.is_empty() { o.li.len() } else { 0 };
        let mut k = i;
        while k < c.1 {
            let t = &f.it[k];
            match t.k {
                IK::Text if t.a < cut => {
                    let a = p.max(t.a);
                    let e = trim(f, a, cut.min(t.b));
                    let w = if a == t.a && e == t.b { f.wd(a, e) } else { self.piece_w(f, t, a, e) };
                    o.li.push(Li { it: k, a, b: e, w: cq(w), k: LK::Text(false) });
                    if t.b > cut {
                        break;
                    }
                }
                IK::Open if t.a < cut => o.li.push(Li { it: k, a: t.a, b: t.b, w: self.edge(t, 0.0), k: LK::Open }),
                IK::Close => o.li.push(Li { it: k, a: t.a, b: t.b, w: self.edge(t, 0.0), k: LK::Close }),
                _ => break,
            }
            k += 1
        }
        let last = o.li.last().map_or(i, |l| l.it);
        o.li.push(Li { it: last, a: cut, b: cut, w: 0.0, k: LK::Text(false) });
        o.rts.clear();
        o.rts.push((c.0, r0, end));
        o.rcol.push((c.0, s, o.li.len() - 1));
        o.content = true;
        o.next = Some(Pt { it: k, off: if cut > f.it[k].a { cut } else { 0 }, rt: end });
        true
    }
    fn annot_w(&self, rt: &B) -> f32 {
        let ma = self.margin(&rt.st, 0.0);
        let s = sides(rt.st.wm);
        self.mm(rt).1 + ma[s[1]] + ma[s[3]]
    }
    /// Text beside an annotation: its width, and that of the spaces that touch it.
    fn near<'x>(&self, f: &Ifc, li: impl Iterator<Item = &'x Li>, before: bool) -> (f32, f32) {
        let blank = |c: char| c.is_whitespace();
        let (mut w, mut s) = (None, 0f32);
        for x in li {
            match x.k {
                LK::Text(_) if x.b > x.a => {
                    w.get_or_insert(f.wd(x.a, x.b));
                    let n = if before { (x.a..x.b).rev().take_while(|c| blank(f.tx[*c])).count() } else { (x.a..x.b).take_while(|c| blank(f.tx[*c])).count() };
                    s += if before { f.wd(x.b - n, x.b) } else { f.wd(x.a, x.a + n) };
                    if n < x.b - x.a {
                        break;
                    }
                }
                LK::Tab => {
                    w.get_or_insert(0.0);
                    s += x.w
                }
                LK::Text(_) | LK::Oof => {}
                LK::Open | LK::Close if annot(&f.it[x.it].bx).is_none() => {}
                _ => break,
            }
        }
        (w.unwrap_or(0.0), s)
    }
    /// The text that will follow, before it is placed; `x`: where it starts.
    fn ahead(&self, b: &Bx, f: &Ifc, i: usize, off: usize, x: f32) -> (f32, f32) {
        let mut v = vec![];
        for (n, t) in f.it.iter().enumerate().skip(i) {
            let k = match t.k {
                IK::Text => LK::Text(false),
                IK::Tab => LK::Tab,
                IK::Open => LK::Open,
                IK::Close => LK::Close,
                IK::Oof => LK::Oof,
                _ => break,
            };
            let a = if n == i { off.max(t.a) } else { t.a };
            let w = match t.k {
                IK::Text => f.wd(a, t.b),
                IK::Tab => self.tab(&t.st, &b.st, x + v.iter().map(|l: &Li| l.w).sum::<f32>()),
                _ => 0.0,
            };
            let stop = w > 0.0 && t.k == IK::Text && !f.tx[a..t.b].iter().all(|c| c.is_whitespace());
            v.push(Li { it: n, a, b: t.b, w, k });
            if stop {
                break;
            }
        }
        self.near(f, v.iter(), false)
    }
    /// Allowed overflow of an annotation onto what is beside it.
    fn overhang(&self, rt: &B, room: f32, near: (f32, f32)) -> f32 {
        let w = match rt.st.ruby_over {
            1 => 0.0,
            2 => near.1,
            _ => (rt.st.font_size / 2.0).min(near.0 / 2.0),
        };
        cq(w.min(room).max(0.0))
    }
    /// Ascent and descent brought to the em.
    pub fn em(&self, st: &Style) -> (f32, f32) {
        if central(st) {
            return (st.font_size / 2.0, st.font_size / 2.0);
        }
        let p = self.f.primary(st);
        p.face.em_box(p.size)
    }
    /// Em of a text, fallback fonts included.
    pub fn em_of(&self, st: &Style, gl: &[Glyph]) -> (f32, f32) {
        let mut e = self.em(st);
        if !central(st) {
            for g in gl {
                e.0 = e.0.max(g.font.face.em_box(g.font.size).0)
            }
        }
        e
    }
    /// Heights of a text to place an annotation: the em of each font used, without going past the first font.
    fn em_ruby(&self, st: &Style, gl: &[Glyph]) -> (f32, f32) {
        if central(st) {
            // On either side of the true middle of the line, which sometimes falls on a half pixel
            let f = self.f.primary(st);
            let t = f.asc + f.desc;
            let h = (st.font_size / 2.0).ceil().min(t / 2.0);
            let o = base_of(st, f.asc, f.desc).0 - t / 2.0;
            return (h + o, h - o);
        }
        let m = self.fmet(st);
        let of = |f: &crate::fonts::SFont| {
            let e = f.face.em_unit(f.size);
            (m.0 - (m.0 - e.0).floor().max(0.0), m.1 - (m.1 - e.1).floor().max(0.0))
        };
        let mut o: Option<(f32, f32)> = None;
        let mut k = usize::MAX;
        for g in gl {
            if g.font.key as usize != k {
                k = g.font.key as usize;
                let e = of(&g.font);
                o = Some(o.map_or(e, |o| (o.0.max(e.0), o.1.max(e.1))))
            }
        }
        o.unwrap_or_else(|| of(&self.f.primary(st)))
    }
    /// Heights of the text-emphasis marks, on either side of their line: below, that of the font that draws them.
    pub fn mark_em(&self, s: &Style, g: &Glyph) -> (f32, f32) {
        let e = self.em(s);
        if central(s) { e } else { {
            let m = g.font.face.em;
            (e.0, (m.1 / (m.0 + m.1) * g.font.size - 0.001).ceil())
        } }
    }
    /// Distance from the baseline to the outer edge of the text-emphasis marks: against the em of the text.
    fn mark_ext(&self, st: &Style, gl: &[Glyph]) -> Option<f32> {
        st.emphasis.as_ref()?.mark.as_ref()?;
        let mut s = st.clone();
        s.font_size = (s.font_size * 0.5).round();
        let t = if st.wm.vertical() && central(st) { self.fmet(st) } else { self.em_of(st, gl) };
        let e = self.em(&s);
        Some(if st.emph_under { t.1 } else { t.0 } + e.0 + e.1)
    }
    /// Extent of the text of a box, from the top of the line downwards.
    fn em_box(&self, f: &Frag, wm: Wm, at: f32, o: &mut Option<(f32, f32)>) {
        for k in &f.kids {
            let y = at + match wm {
                Wm::Htb => k.y,
                Wm::Slr => k.x,
                _ => f.w - k.x - k.f.w,
            };
            let (a, z) = match &k.f.k {
                FK::Line | FK::Inline(..) => {
                    self.em_box(&k.f, wm, y, o);
                    continue;
                }
                FK::Text(t) => {
                    let e = self.em_ruby(&k.f.st, &t.gl);
                    (y + t.asc - e.0, y + t.asc + e.1)
                }
                _ => (y, y + k.f.bs(wm)),
            };
            *o = Some(o.map_or((a, z), |o| (o.0.min(a), o.1.max(z))))
        }
    }

    // ------------------------------------------------------------ building a line
    #[allow(clippy::too_many_arguments)]
    fn build(&self, b: &Bx, f: &Ifc, br: &Broken, root: &Rc<Style>, ind: f32, cw: f32, x0: f32, _first: bool, hdef: Option<f32>) -> Line {
        let wm = b.st.wm;
        let mut li: Vec<Li> = br.li.clone();
        let _ = hdef;
        // Trailing spaces
        let (mut hang, mut always) = (0f32, 0f32);
        for x in li.iter_mut().rev() {
            match x.k {
                LK::Text(_) => {
                    let it = &f.it[x.it];
                    let mut e = x.b;
                    while e > x.a && soft(&it.st, f.tx[e - 1]) {
                        e -= 1
                    }
                    if e < x.b {
                        x.b = e;
                        x.w = cq(self.piece_w(f, it, x.a, e))
                    }
                    if e > x.a {
                        break;
                    }
                }
                LK::Atom(..) | LK::Tab => break,
                _ => {}
            }
        }
        for x in li.iter().rev() {
            match x.k {
                LK::Text(_) if x.b > x.a => {
                    let it = &f.it[x.it];
                    let keep = it.st.ws == WsCollapse::Preserve;
                    if it.st.ws == WsCollapse::BreakSpaces || keep && it.st.nowrap {
                        break;
                    }
                    let mut e = x.b;
                    while e > x.a && (f.tx[e - 1] == ' ' || matches!(f.tx[e - 1], '\u{1680}' | '\u{3000}')) {
                        e -= 1
                    }
                    hang += f.wd(e, x.b);
                    if !keep {
                        always += f.wd(e, x.b)
                    }
                    if e > x.a {
                        break;
                    }
                }
                LK::Atom(..) => break,
                LK::Tab if f.it[x.it].st.ws == WsCollapse::Preserve && !f.it[x.it].st.nowrap => hang += x.w,
                LK::Tab => break,
                _ => {}
            }
        }
        // Trailing spaces in the other direction than the paragraph: apart, at the paragraph's level
        if f.bidi {
            if let Some(n) = li.iter().rposition(|x| !matches!(x.k, LK::Close | LK::Br | LK::Oof)) {
                let x = li[n].clone();
                if matches!(x.k, LK::Text(false)) && f.it[x.it].st.ws != WsCollapse::BreakSpaces {
                    let e = (x.a..x.b).rev().find(|c| f.tx[*c] != ' ').map_or(x.a, |c| c + 1);
                    if e > x.a && e < x.b && !f.gb.is_empty() {
                        let w = cq(self.piece_w(f, &f.it[x.it], x.a, e));
                        li[n].b = e;
                        li[n].w = w;
                        li.insert(n + 1, Li { it: x.it, a: e, b: x.b, w: x.w - w, k: LK::Text(false) })
                    }
                }
            }
        }
        // Hyphen
        let mut hyph = None;
        for (n, x) in li.iter_mut().enumerate() {
            if let LK::Text(true) = x.k {
                let h = self.hyphen(&f.it[x.it].st);
                x.w += cq(h.2);
                hyph = Some((n, h))
            }
        }
        let (mut cols, mut exp) = if f.ruby { self.rubies(f, br, &mut li) } else { (vec![], Default::default()) };
        let total: f32 = li.iter().map(|x| x.w).sum();
        let avail = br.r - br.l;
        let last = br.next.is_none() || br.forced;
        if last {
            // Trailing spaces only hang if they stick out
            hang = hang.min((total + ind - avail).max(0.0)).max(always)
        }
        let base = f.base(br.li.first().map(|x| x.a).unwrap_or(0));
        let plain = b.st.ubidi == UBidi::Plaintext;
        let ltr = if plain { base % 2 == 0 } else { !b.st.rtl() };
        let mut al = b.st.talign;
        if last {
            al = match (b.st.talign_last, al) {
                (TAlign::Auto, TAlign::Justify) => TAlign::Start,
                (TAlign::Auto, a) => a,
                (l, _) => l,
            }
        }
        let mut free = avail - ind - (total - hang);
        if al == TAlign::Justify && free > 0.0 && root.tjustify != TJustify::None {
            // At the edge of a justified line, a spread base touches the edge
            let seen = |x: &Li| matches!(x.k, LK::Text(_)) && x.b > x.a || matches!(x.k, LK::Atom(..));
            for c in &cols {
                let Some((d, ops)) = &c.fill else { continue };
                let (first, end) = (!li[..c.o].iter().any(seen), !li[c.c + 1..].iter().any(seen));
                if end {
                    // Chromium does not count here what the annotation took from the previous letter
                    free = (free - c.ov.0).max(0.0)
                }
                let k = ops.len() as f32;
                if annot(&f.it[c.it].bx).unwrap().st.ruby_align != 0 || first == end {
                    continue;
                }
                let (a, z, e) = spread(0, *d, ops.len());
                let g = d / (k + 1.0);
                let (a2, z2) = if first { (0.0, g) } else { (g, 0.0) };
                li[c.o].w += a2 - a;
                li[c.c].w += z2 - z;
                for o in ops {
                    li[o.0].w += g - e;
                    *exp.entry(o.1).or_insert(0.0) += g - e
                }
            }
        }
        // Justification
        let mut extra: Vec<(char, f32)> = vec![];
        let mut each = 0f32;
        let mut widths_extra = vec![0f32; li.len()];
        if al == TAlign::Justify && free > 0.0 && root.tjustify != TJustify::None {
            let inter = root.tjustify == TJustify::InterChar;
            let mut ops: Vec<(usize, usize)> = vec![];
            let mut end = li.iter().rposition(|x| matches!(x.k, LK::Text(_)) && x.b > x.a || matches!(x.k, LK::Atom(..))).map(|p| p + 1).unwrap_or(0);
            // Only after a tab
            let s = li.iter().rposition(|x| matches!(x.k, LK::Tab)).map(|p| p + 1).unwrap_or(0);
            if s > end {
                end = s
            }
            self.stretch(f, &li, s, end, inter, root.tjustify != TJustify::InterWord, &mut ops);
            // Hanging spaces do not stretch
            if hang > 0.0 {
                while let Some(o) = ops.last() {
                    if f.tx[o.1] == ' ' && (o.1 + 1..li[o.0].b).all(|c| f.tx[c] == ' ') && li.iter().skip(o.0 + 1).all(|x| x.b <= x.a || matches!(x.k, LK::Close | LK::Br)) { ops.pop(); } else { break }
                }
            }
            // A base spread by its annotation does not stretch; after it, the space is outside the column
            let mut outs = vec![];
            if cols.iter().any(|c| c.fill.is_some()) {
                ops.retain(|o| {
                    let Some(k) = cols.iter().rposition(|c| c.fill.is_some() && (c.o..=c.c).contains(&o.0)) else { return true };
                    let c = &cols[k];
                    if o.1 + 1 >= li[o.0].b && !li[o.0 + 1..=c.c].iter().any(|x| matches!(x.k, LK::Text(_)) && x.b > x.a) {
                        outs.push(k)
                    }
                    false
                })
            }
            if !outs.is_empty() || !ops.is_empty() {
                each = free / (ops.len() + outs.len()) as f32;
                for k in &outs {
                    widths_extra[cols[*k].c] += each;
                    cols[*k].out += each
                }
                for o in &ops {
                    widths_extra[o.0] += each;
                    // The annotation does not extend over the space that follows its base
                    for c in cols.iter_mut().filter(|c| (c.o..=c.c).contains(&o.0) && o.1 + 1 >= li[o.0].b) {
                        if !li[o.0 + 1..=c.c].iter().any(|x| matches!(x.k, LK::Text(_)) && x.b > x.a) {
                            c.out += each
                        }
                    }
                }
                extra = ops.iter().map(|o| (f.tx[o.1], o.1 as f32)).collect()
            }
        }
        let mut lead = 0.0;
        if b.st.display == Disp::RubyText && free > 0.0 {
            // Text of an annotation narrower than its base
            let mut ops = vec![];
            let end = li.iter().rposition(|x| matches!(x.k, LK::Text(_)) && x.b > x.a || matches!(x.k, LK::Atom(..))).map_or(0, |p| p + 1);
            self.stretch(f, &li, 0, end, false, true, &mut ops);
            let (a, _, e) = spread(b.st.ruby_align, free, ops.len());
            al = TAlign::Start;
            lead = if ltr { a } else { -a };
            each = e;
            extra.clear();
            if e > 0.0 {
                widths_extra.fill(0.0);
                for o in &ops {
                    widths_extra[o.0] += e
                }
                extra = ops.iter().map(|o| (f.tx[o.1], o.1 as f32)).collect()
            }
        }
        let mut ops: HashMap<usize, f32> = extra.iter().map(|e| (e.1 as usize, each)).collect();
        for (n, x) in li.iter_mut().enumerate() {
            x.w += widths_extra[n]
        }
        let free = if extra.is_empty() && cols.iter().all(|c| c.out == 0.0) { free } else { 0.0 };
        let shift = match al {
            TAlign::Left | TAlign::WLeft => if ltr || free >= 0.0 { 0.0 } else { free },
            TAlign::Right | TAlign::WRight => if ltr { free.max(0.0) } else { free },
            TAlign::Center | TAlign::WCenter => if ltr { q(free / 2.0).max(0.0) } else if free > 0.0 { q(free / 2.0) } else { free },
            TAlign::End => if ltr { free.max(0.0) } else if free >= 0.0 { 0.0 } else { free },
            _ => if ltr { 0.0 } else { free },
        };
        for (c, e) in exp {
            *ops.entry(c).or_insert(0.0) += e
        }
        let mut x = br.l - x0 + shift + lead + if ltr { ind } else { 0.0 };
        if !ltr {
            x -= hang
        }
        // Visual order
        let mut lev: Vec<u8> = vec![0; li.len()];
        let mut order: Vec<usize> = (0..li.len()).collect();
        if f.bidi {
            let mut nxt = None;
            for (n, x) in li.iter().enumerate().rev() {
                match x.k {
                    LK::Text(_) | LK::Atom(..) | LK::Tab | LK::Oof => {
                        lev[n] = f.it[x.it].lev;
                        if !matches!(x.k, LK::Oof) {
                            nxt = Some(lev[n])
                        }
                    }
                    LK::Open => lev[n] = nxt.unwrap_or(base),
                    _ => {}
                }
            }
            let mut prev = None;
            for (n, x) in li.iter().enumerate() {
                match x.k {
                    LK::Text(_) | LK::Atom(..) | LK::Tab => prev = Some(lev[n]),
                    LK::Close => lev[n] = prev.unwrap_or(base),
                    LK::Br => lev[n] = base,
                    LK::Open => prev = Some(lev[n]),
                    _ => {}
                }
            }
            // Trailing spaces and tabs: level of the paragraph
            for n in (0..li.len()).rev() {
                match li[n].k {
                    LK::Text(_) if li[n].b <= li[n].a => {}
                    LK::Text(_) if (li[n].a..li[n].b).all(|c| f.tx[c] == ' ') => lev[n] = base,
                    LK::Tab => lev[n] = base,
                    LK::Close | LK::Br | LK::Oof => {}
                    _ => break,
                }
            }
            for n in 0..li.len() {
                if matches!(li[n].k, LK::Tab) {
                    lev[n] = base
                }
            }
            // Isolates do not mix with what surrounds them: a boundary at the level of the text around
            let iso = |x: &Li| matches!(f.it[x.it].st.ubidi, UBidi::Isolate | UBidi::IsolateOverride | UBidi::Plaintext).then(|| f.it[x.it].lev);
            let mut ext: Vec<(usize, u8)> = vec![];
            for (n, x) in li.iter().enumerate() {
                if let (LK::Open, Some(l)) = (&x.k, iso(x)) {
                    ext.push((NO, l))
                }
                ext.push((n, lev[n]));
                if let (LK::Close, Some(l)) = (&x.k, iso(x)) {
                    ext.push((NO, l))
                }
            }
            order = if ext.len() == li.len() { reorder(&lev) } else { reorder(&ext.iter().map(|e| e.1).collect::<Vec<_>>()).into_iter().map(|i| ext[i].0).filter(|i| *i != NO).collect() }
        }
        if f.bidi {
            // The edges of a box go to its outermost visual pieces, whatever the logical order
            let inside = |n: usize, o: usize| {
                let mut u = f.it[li[n].it].up;
                while u != NO && u != o {
                    u = f.it[u].up
                }
                u == o
            };
            for n in (0..li.len()).rev() {
                let (o, open) = match li[n].k {
                    LK::Open => (li[n].it, true),
                    LK::Close => (f.it[li[n].it].up, false),
                    _ => continue,
                };
                let real = |m: usize| m != n && inside(m, o) && !matches!(li[m].k, LK::Oof | LK::Br) && !(matches!(li[m].k, LK::Close) && f.it[li[m].it].up == o);
                if !order.iter().any(|m| real(*m) && matches!(li[*m].k, LK::Text(_) | LK::Atom(..) | LK::Tab)) {
                    continue;
                }
                let at = order.iter().position(|m| *m == n).unwrap();
                order.remove(at);
                let at = if open != f.it[li[n].it].st.rtl() { order.iter().position(|m| real(*m)).unwrap() } else { order.iter().rposition(|m| real(*m)).unwrap() + 1 };
                order.insert(at, n)
            }
        }
        let mut xs = vec![0f32; li.len()];
        for n in &order {
            xs[*n] = x;
            x += li[*n].w
        }
        // Boxes of the line
        let mut nodes: Vec<Node> = vec![];
        let mk = |it: usize, st: Rc<Style>, up: usize| Node { bx: f.it.get(it).map(|i| i.bx.clone()), tm: self.fmet(&st), lm: self.lead(&st), st, up, by: 0.0, text: false };
        nodes.push(mk(NO, root.clone(), NO));
        let mut chain = vec![];
        let mut u = li.first().map(|x| if matches!(x.k, LK::Close) { x.it } else { NO }).unwrap_or(NO);
        // Boxes already open at the start of the line
        if let Some(x) = li.first() {
            u = f.it[x.it].up;
        }
        while u != NO {
            chain.push(u);
            u = f.it[u].up
        }
        let mut cur = 0;
        for c in chain.into_iter().rev() {
            nodes.push(mk(c, f.it[c].st.clone(), cur));
            cur = nodes.len() - 1
        }
        let quirk = self.quirks || self.c.dom.limited_quirks;
        let mut par = vec![0usize; li.len()];
        let mut placed: Vec<(usize, (f32, f32), VAlign, Rc<Style>)> = vec![];
        let mut brs: Vec<(usize, (f32, f32))> = vec![];
        for (n, x) in li.iter().enumerate() {
            match &x.k {
                LK::Open => {
                    nodes.push(mk(x.it, f.it[x.it].st.clone(), cur));
                    cur = nodes.len() - 1;
                    par[n] = cur;
                    if x.w != 0.0 {
                        nodes[cur].text = true
                    }
                }
                LK::Close => {
                    par[n] = cur;
                    if x.w != 0.0 {
                        nodes[cur].text = true
                    }
                    if nodes[cur].up != NO {
                        cur = nodes[cur].up
                    }
                }
                LK::Text(_) => {
                    par[n] = cur;
                    if x.b > x.a {
                        nodes[cur].text = true
                    }
                }
                LK::Br => {
                    par[n] = cur;
                    // In quirks mode, a line break only counts if nothing else holds the line
                    let under = |mut u: usize| {
                        while u != NO && u != cur {
                            u = nodes[u].up
                        }
                        u == cur
                    };
                    let held = quirk && ((0..nodes.len()).any(|u| nodes[u].text && under(u)) || placed.iter().any(|p| under(par[p.0])));
                    if quirk && !held {
                        brs.push((cur, self.lead(&f.it[x.it].bx.st)))
                    }
                }
                LK::Tab => {
                    par[n] = cur;
                    nodes[cur].text = true
                }
                LK::Atom(fr, ma) => {
                    par[n] = cur;
                    let bx = &f.it[x.it].bx;
                    let s = sides(wm);
                    let (o, u) = (ma[s[0]], ma[s[2]]);
                    let h = fr.bs(wm);
                    let asc = if let K::Sym(_) = bx.k {
                        self.fmet(&bx.st).0
                    } else {
                        let none = if central(&b.st) { let t = h + o + u; t - (t / 2.0) - o } else { h + u };
                        let ortho = bx.st.wm.vertical() != wm.vertical();
                        match fr.base {
                            // Lying down or not, a slider puts its bottom edge on the line
                            _ if ortho && wm == Wm::Htb && !central(&b.st) && matches!(bx.ctl, Some((crate::boxes::Ctl::Range, ..))) => h,
                            Some(z) if !ortho && !bx.is_repl() && !(bx.st.scrolls() && matches!(bx.st.display, Disp::InlineBlock) && matches!(bx.ctl, None | Some((crate::boxes::Ctl::Area, ..))) && bx.st.base_src == 0) && bx.st.contain & 2 == 0 && !(central(&b.st) && matches!(bx.ctl, Some((crate::boxes::Ctl::Check | crate::boxes::Ctl::Radio, ..)))) => {
                                let v = if bx.st.base_src == 2 || bx.st.base_src == 0 && matches!(bx.st.display, Disp::InlineBlock | Disp::InlineRootListItem) { z.1 } else { z.0 };
                                // A scrolling box keeps its own within its edges
                                let v = if bx.st.scrolls() { v.clamp(0.0, h) } else { v };
                                if wm == Wm::Vlr { h - v } else { v }
                            }
                            // A button without text puts the bottom of its content on the line
                            None if !ortho && !central(&b.st) && wm == Wm::Htb && matches!(bx.ctl, Some((crate::boxes::Ctl::Button, ..))) => h - fr.bor[2] - fr.pad[2],
                            _ => none,
                        }
                    };
                    let e = if let K::Sym(_) = bx.k { self.lead(&bx.st) } else { (asc + o, h - asc + u) };
                    placed.push((n, e, bx.st.valign.clone(), bx.st.clone()));
                }
                LK::Oof => par[n] = cur,
            }
        }
        // Vertical extents, from the leaves to the root
        let nn = nodes.len();
        let mut ext: Vec<Option<(f32, f32)>> = (0..nn)
            .map(|i| {
                let n = &nodes[i];
                if quirk && !n.text && !(i == 0 && b.st.display.list_item()) { None } else { Some(n.lm) }
            })
            .collect();
        fn join(e: &mut Option<(f32, f32)>, a: f32, d: f32) {
            *e = Some(match *e {
                Some(x) => (x.0.max(a), x.1.max(d)),
                None => (a, d),
            })
        }
        for (n, e) in brs {
            if ext[n].is_none() {
                join(&mut ext[n], e.0, e.1)
            }
        }
        for (n, x) in li.iter().enumerate() {
            if let LK::Text(_) = x.k {
                let it = &f.it[x.it];
                let nd = par[n];
                if it.st.line_height == Lh::Normal && x.b > x.a {
                    // Fallback fonts: their line height counts
                    let pk = self.f.primary(&it.st).face.id;
                    let mut seen = pk;
                    for g in it.gl.iter() {
                        let sign = |c: &char| matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}');
                        if g.font.face.id != seen && g.font.face.id != pk && (x.a..x.b).contains(&(g.cl as usize)) && !f.tx.get(g.cl as usize).is_some_and(sign) {
                            seen = g.font.face.id;
                            let z = &g.font;
                            let (a, d) = base_of(&it.st, z.asc, z.desc);
                            let (a, d) = leading(a, d, z.asc + z.desc + z.gap.round());
                            join(&mut ext[nd], a, d)
                        }
                    }
                }
                if let Some(e) = self.mark_ext(&it.st, &[]).filter(|_| it.st.emph_under) {
                    join(&mut ext[nd], 0.0, e)
                }
            }
        }
        let shift_of = |v: &VAlign, p: &Node, e: (f32, f32), own: &Style| -> f32 {
            let ps = &p.st;
            match v {
                VAlign::Sub => q(ps.font_size / 5.0 + 1.0),
                VAlign::Super => -q(ps.font_size / 3.0 + 1.0),
                VAlign::TextTop => e.0 - p.tm.0,
                VAlign::TextBottom => p.tm.1 - e.1,
                VAlign::Middle => {
                    let xh = self.f.primary(ps).xh();
                    q((e.0 - e.1) / 2.0) - (xh * 32.0).round() / 64.0
                }
                VAlign::Len(l) => -l.get(self.lh(own)),
                _ => 0.0,
            }
        };
        // Aligned to the top or bottom of the line: (node or atom, extent)
        let mut top: Vec<(bool, usize, (f32, f32), bool)> = vec![];
        let mut rel = vec![0f32; nn];
        let mut arel = vec![0f32; li.len()];
        for i in (0..nn).rev() {
            for (n, e, va, ast) in &placed {
                if par[*n] == i {
                    match va {
                        VAlign::Top => top.push((true, *n, *e, true)),
                        VAlign::Bottom => top.push((true, *n, *e, false)),
                        v => {
                            let s = shift_of(v, &nodes[i], *e, ast);
                            arel[*n] = s;
                            join(&mut ext[i], e.0 - s, e.1 + s)
                        }
                    }
                }
            }
            if i > 0 {
                let e = ext[i];
                let p = nodes[i].up;
                match &nodes[i].st.valign {
                    VAlign::Top => top.push((false, i, e.unwrap_or((0.0, 0.0)), true)),
                    VAlign::Bottom => top.push((false, i, e.unwrap_or((0.0, 0.0)), false)),
                    v => {
                        let s = shift_of(v, &nodes[p], nodes[i].lm, &nodes[i].st);
                        rel[i] = s;
                        if let Some(e) = e {
                            join(&mut ext[p], e.0 - s, e.1 + s)
                        }
                    }
                }
            }
        }
        let content = br.content || !cols.is_empty() || li.iter().any(|x| matches!(x.k, LK::Open | LK::Close) && x.w != 0.0) || li.iter().any(|x| matches!(x.k, LK::Open | LK::Close) && { let s = &f.it[x.it].st; let ax = Ax::of(s); (0..4).any(|i| (i == ax.is && f.it[x.it].bx.edges.0 && matches!(x.k, LK::Open) || i == ax.ie && f.it[x.it].bx.edges.1 && matches!(x.k, LK::Close)) && (s.border[i].width() != 0.0 || !s.padding[i].is_zero() || matches!(&s.margin[i], Size::Len(l) if !l.is_zero()))) });
        let none = ext[0].is_none();
        let (mut a, mut d) = ext[0].unwrap_or((0.0, 0.0));
        for t in &top {
            let h = t.2.0 + t.2.1;
            if none && a + d == 0.0 {
                (a, d) = t.2
            }
            if h > a + d {
                if t.3 { d = h - a } else { a = h - d }
            }
        }
        for t in &top {
            let by = if t.3 { -a + t.2.0 } else { d - t.2.1 };
            if t.0 { arel[t.1] = by } else { rel[t.1] = by }
        }
        let topn: Vec<usize> = top.iter().filter(|t| !t.0).map(|t| t.1).collect();
        let topa: Vec<usize> = top.iter().filter(|t| t.0).map(|t| t.1).collect();
        for i in 1..nn {
            nodes[i].by = rel[i] + if topn.contains(&i) { 0.0 } else { nodes[nodes[i].up].by }
        }
        if !content {
            (a, d) = (0.0, 0.0)
        }
        if a + d < 0.0 {
            d = -a
        }
        let h = a + d;
        // Fragments
        let mut dots: Option<f32> = None;
        let mut leaves: Vec<Leaf> = vec![];
        // In document order, not in visual order
        let (mut oof, mut oof_n) = (vec![], vec![]);
        let mut void = None;
        let mut before = false;
        for n in &order {
            let x = &li[*n];
            let it = &f.it[x.it];
            let nd = par[*n];
            let s = sides(wm);
            let mut em = None;
            let (y, hh, fr, dx, fw) = match &x.k {
                LK::Text(hy) => {
                    if x.b <= x.a && !*hy {
                        continue;
                    }
                    let (mut gl, _) = self.piece(f, it, x.a, x.b);
                    if !ops.is_empty() {
                        let mut g = (*gl).clone();
                        let m = g.len();
                        let mut starts: Vec<usize> = g.iter().map(|g| g.cl as usize).collect();
                        starts.sort_unstable();
                        // A cluster can cover several characters: each one counts
                        let ops: crate::hash::HashMap<usize, f32> = (x.a..x.b).filter(|c| ops.contains_key(c)).fold(Default::default(), |mut o, c| {
                            *o.entry(starts[starts.partition_point(|s| *s <= c).max(1) - 1]).or_insert(0.0) += ops[&c];
                            o
                        });
                        // From right to left, the space goes after the letter (to its left); that of the last one goes to the right edge
                        let back = it.lev % 2 == 1;
                        for i in 0..m {
                            if back {
                                if i == 0 {
                                    g[m - 1].adv += ops.get(&(g[0].cl as usize)).copied().unwrap_or(0.0)
                                } else if g[i - 1].cl != g[i].cl {
                                    g[i - 1].adv += ops.get(&(g[i].cl as usize)).copied().unwrap_or(0.0)
                                }
                                continue;
                            }
                            let lastg = if it.lev % 2 == 1 { i == 0 || g[i - 1].cl != g[i].cl } else { i + 1 == m || g[i + 1].cl != g[i].cl };
                            if lastg {
                                g[i].adv += ops.get(&(g[i].cl as usize)).copied().unwrap_or(0.0)
                            }
                        }
                        gl = Rc::new(g)
                    }
                    let mut tx: Option<Vec<char>> = None;
                    if *hy {
                        if let Some((k, hh)) = &hyph {
                            if k == n {
                                let mut g = (*gl).clone();
                                let mut t = f.tx.clone();
                                let o = t.len() as u32;
                                t.extend(&hh.0);
                                let hg = hh.1.iter().cloned().map(|mut z| {
                                    z.cl += o;
                                    z
                                });
                                if it.lev % 2 == 1 {
                                    g.splice(0..0, hg);
                                } else {
                                    g.extend(hg)
                                }
                                gl = Rc::new(g);
                                tx = Some(t)
                            }
                        }
                    }
                    let mut pos = Vec::with_capacity(gl.len() + 1);
                    let mut p = 0f32;
                    for g in gl.iter() {
                        pos.push(p);
                        p += g.adv
                    }
                    pos.push(p);
                    if let Some(e) = self.mark_ext(&it.st, &gl).filter(|_| !it.st.emph_under) {
                        let t = a + nodes[nd].by - e;
                        dots = Some(dots.map_or(t, |d: f32| d.min(t)))
                    }
                    let tm = self.fmet(&it.st);
                    let emr = f.ruby.then(|| self.em_ruby(&it.st, &gl));
                    let t = Txt { gl, pos: Rc::new(pos), asc: tm.0, desc: tm.1, text: tx.map(|t| Rc::new(Words { tx: t, map: f.rtx.map.clone() })).unwrap_or_else(|| f.rtx.clone()), at: (x.a as u32, x.b as u32), rtl: it.lev % 2 == 1, sym: None };
                    let fr = Frag::new(Some(it.bx.clone()), it.st.clone(), FK::Text(t));
                    if let Some(e) = emr {
                        em = Some((a + nodes[nd].by - e.0, a + nodes[nd].by + e.1))
                    }
                    (nodes[nd].by - tm.0, tm.0 + tm.1, Some(Rc::new(fr)), 0.0, x.w)
                }
                LK::Atom(fr, ma) => {
                    let e = placed.iter().find(|p| p.0 == *n).unwrap().1;
                    let by = arel[*n] + if topa.contains(n) { 0.0 } else { nodes[nd].by };
                    let hh = fr.bs(wm);
                    let y = if let K::Sym(_) = it.bx.k { by - self.fmet(&it.bx.st).0 } else { by - e.0 + ma[s[0]] };
                    em = Some((a + by - e.0, a + by + e.1));
                    (y, hh, Some(dup(fr)), ma[s[3]], fr.is(wm))
                }
                LK::Oof => {
                    let inl = holders(f, x.it);
                    let blk = !it.st.orig_inline;
                    let real = |m: usize| matches!(li[m].k, LK::Text(_)) && li[m].b > li[m].a || matches!(li[m].k, LK::Atom(..) | LK::Tab) || matches!(li[m].k, LK::Open) && edged(&f.it[li[m].it].st, wm);
                    // Only what precedes it on screen counts
                    let i = if !b.st.rtl() { order.iter().take_while(|m| *m != n).any(|m| real(*m)) } else { (0..*n).any(real) };
                    if blk && i {
                        before = true
                    }
                    let at = oof_n.iter().filter(|m| **m < *n).count();
                    oof_n.insert(at, *n);
                    oof.insert(at, (xs[*n], blk && i, blk, it.bx.clone(), inl));
                    continue;
                }
                LK::Open | LK::Close => {
                    // Edge of a box: no fragment, but counts in its extent
                    let ax = Ax::of(&it.st);
                    let sd = if matches!(x.k, LK::Open) { ax.is } else { ax.ie };
                    let on = x.b != GHOST && if matches!(x.k, LK::Open) { it.bx.edges.0 } else { it.bx.edges.1 };
                    let m = if on { if let Size::Len(l) = &it.st.margin[sd] { l.get(cw) } else { 0.0 } } else { 0.0 };
                    let left = sd == s[3];
                    (0.0, 0.0, None, if left { m } else { 0.0 }, x.w - m)
                }
                LK::Br => {
                    if void.is_none() && !li.iter().any(|x| matches!(x.k, LK::Text(_)) && x.b > x.a) {
                        let tm = nodes[nd].tm;
                        void = Some((x.it, xs[*n], nodes[nd].by - tm.0, tm.0 + tm.1))
                    }
                    continue;
                }
                _ => continue,
            };
            let mut path = vec![];
            let mut u = nd;
            while u != 0 && u != NO {
                path.push(u);
                u = nodes[u].up
            }
            path.reverse();
            leaves.push(Leaf { em, free: false, out: (xs[*n], xs[*n] + x.w), x: xs[*n] + dx, w: fw, y: y + a, h: hh, f: fr, path, open: x.b != GHOST && matches!(x.k, LK::Open), close: x.b != GHOST && matches!(x.k, LK::Close) })
        }
        let mut ann: Option<(f32, f32)> = None;
        // Annotations of the same level share their baseline
        let mut deep: Vec<usize> = vec![];
        for (i, c) in cols.iter().enumerate() {
            deep.push((0..i).filter(|j| cols[*j].o > c.o).map(|j| deep[j] + 1).max().unwrap_or(0))
        }
        let sd = sides(wm);
        for level in 0..=deep.iter().max().copied().unwrap_or(0) {
            // (node, position, box, extent above and below its baseline), extent of the bases
            let mut row = vec![];
            for (_, c) in cols.iter().enumerate().filter(|c| deep[c.0] == level) {
                let rt = annot(&f.it[c.it].bx).unwrap();
                if c.part.is_some_and(|p| p.1 > 0 && p.1 >= p.2) {
                    continue;
                }
                // Outside the first line, it does not take its style
                let bare = (!f.fl && rt.fl.is_some()).then(|| {
                    let mut r = crate::boxes::clone(rt);
                    r.fl = None;
                    Rc::new(r)
                });
                let rt = bare.as_ref().unwrap_or(rt);
                let under = nodes[par[c.c]].st.ruby_under;
                let mut nd = par[c.c];
                while nd != 0 && !nodes[nd].bx.as_ref().is_some_and(|x| Rc::ptr_eq(x, &f.it[c.it].bx)) {
                    nd = nodes[nd].up
                }
                let mut e: Option<(f32, f32)> = None;
                let mut text = false;
                for l in leaves.iter().filter(|l| l.path.contains(&nd)) {
                    text |= l.free || l.f.as_ref().is_some_and(|f| matches!(f.k, FK::Text(_)));
                    if let Some(m) = l.em {
                        e = Some(e.map_or(m, |e| (e.0.min(m.0), e.1.max(m.1))))
                    }
                }
                // Without text, the base has the height of the line
                let e = e.filter(|_| text);
                let (x0, x1) = (c.o..=c.c).fold((f32::MAX, f32::MIN), |r, i| (r.0.min(xs[i]), r.1.max(xs[i] + li[i].w)));
                let (l, r) = if lev[c.o] % 2 == 1 { (c.ov.1, c.ov.0) } else { c.ov };
                let ma = self.margin(&rt.st, 0.0);
                let x = x0 - l + ma[sd[3]];
                let w = (x1 - c.out + r - ma[sd[1]] - x).max(0.0);
                let old = self.rt_part.replace(c.part.map(|p| (rt.id, p.1, p.2)));
                let fr = self.layout_new(rt, &Cs { fw: Some(w), ..Cs::new(w, None) });
                self.rt_part.set(old);
                let hh = fr.bs(wm);
                let zb = fr.base.map_or(hh, |z| if wm == Wm::Vlr { hh - z.0 } else { z.0 });
                let mut m = None;
                self.em_box(&fr, wm, 0.0, &mut m);
                let ext = m.map_or((zb + ma[sd[0]], hh - zb + ma[sd[2]]), |m: (f32, f32)| (zb - m.0 + fr.bor[sd[0]] + fr.pad[sd[0]] + ma[sd[0]], m.1 - zb + fr.bor[sd[2]] + fr.pad[sd[2]] + ma[sd[2]]));
                row.push((nd, x, zb, ext, under, e.unwrap_or((0.0, h)), fr))
            }
            for under in [false, true] {
                let r = || row.iter().filter(|r| r.4 == under);
                let y = if under {
                    r().map(|r| r.5.1).fold(f32::MIN, f32::max) + r().map(|r| r.3.0).fold(f32::MIN, f32::max)
                } else {
                    r().map(|r| r.5.0).fold(f32::MAX, f32::min) - r().map(|r| r.3.1).fold(f32::MIN, f32::max)
                };
                // A whole number of pixels separates the baselines
                let y = if central(root) { y } else { a + (y - a).round() };
                for (nd, x, zb, e, _, _, fr) in r() {
                    let m = (y - e.0, y + e.1);
                    ann = Some(ann.map_or(m, |a| (a.0.min(m.0), a.1.max(m.1))));
                    let Some(at) = leaves.iter().rposition(|l| l.path.contains(nd)) else { continue };
                    let mut path = leaves[at].path.clone();
                    path.truncate(path.iter().position(|p| p == nd).unwrap() + 1);
                    leaves.insert(at + 1, Leaf { em: Some(m), free: true, out: (0.0, 0.0), x: *x, w: fr.is(wm), y: y - zb, h: fr.bs(wm), f: Some(dup(fr)), path, open: false, close: false })
                }
            }
        }
        let e = self.em(root);
        let em = leaves.iter().filter(|l| !l.free).filter_map(|l| l.em).fold((a - e.0, a + e.1), |r, m| (r.0.min(m.0), r.1.max(m.1)));
        let (kids, _) = self.nest(&leaves, 0, &nodes, a, cw, h, wm, 0.0, 0.0);
        let mut fr = Frag::new(None, root.clone(), FK::Line);
        fr.base = Some((a, a));
        fr.void = void.map(|(i, x, y, th)| {
            let (x, y) = line_phys(wm, x, a + y, 0.0, th, cw, h);
            let r = if wm.vertical() { Rect::new(x, y, th, 0.0) } else { Rect::new(x, y, 0.0, th) };
            Box::new(Void { bx: f.it[i].bx.clone(), text: f.rtx.clone(), at: f.it[i].a as u32, r })
        });
        (fr.w, fr.h) = if wm.vertical() { (h, cw) } else { (cw, h) };
        // Positioned boxes found in the atoms: they go up with the line
        for k in &kids {
            collect(&k.f, k.x, k.y, &fr, &mut vec![])
        }
        fr.kids = kids;
        let oof = oof.into_iter().map(|(x, below, blk, bx, inl)| (if blk { 0.0 } else { x }, blk && (below || true) && blk, bx, inl)).collect();
        Line { unit: if central(root) { 2.0 } else { 1.0 }, ann, dots, em, f: fr, h, asc: if wm == Wm::Vlr { d } else { a }, w: total - hang, oof, before }
    }
    #[allow(clippy::too_many_arguments)]
    fn nest(&self, v: &[Leaf], d: usize, nodes: &[Node], a: f32, lw: f32, lh: f32, wm: Wm, ox: f32, oy: f32) -> (Vec<Kid>, ()) {
        let mut out = vec![];
        let mut i = 0;
        while i < v.len() {
            let l = &v[i];
            if l.path.len() <= d {
                if let Some(f) = &l.f {
                    let mut g = Rc::try_unwrap(dup(f)).ok().unwrap();
                    if matches!(g.k, FK::Text(_)) {
                        (g.w, g.h) = if wm.vertical() { (l.h, l.w) } else { (l.w, l.h) }
                    }
                    let (x, y) = line_phys(wm, l.x - ox, l.y - oy, l.w, l.h, lw, lh);
                    out.push(Kid { x, y, f: Rc::new(g) })
                }
                i += 1;
                continue;
            }
            let nd = l.path[d];
            let mut j = i;
            while j < v.len() && v[j].path.get(d) == Some(&nd) {
                j += 1
            }
            let g = &v[i..j];
            let n = &nodes[nd];
            let st = &n.st;
            let mine = |x: &&Leaf| x.path.len() == d + 1;
            let (open, close) = (g.iter().filter(mine).any(|x| x.open), g.iter().filter(mine).any(|x| x.close));
            // From its first to its last piece on screen, with their margins but without its own
            let ends = |x: &Leaf| if (x.open || x.close) && x.path.len() == d + 1 { (x.x, x.x + x.w) } else { x.out };
            let mut full = g.iter().filter(|x| !x.free);
            let (x0, mut x1) = full.next().map_or((0.0, 0.0), ends);
            if let Some(l) = full.next_back() {
                x1 = ends(l).1
            }
            let s = sides(wm);
            let cbw = if wm.vertical() { self.vh } else { lw };
            let pad: [f32; 4] = std::array::from_fn(|k| st.padding[k].get(cbw).max(0.0));
            let bor: [f32; 4] = std::array::from_fn(|k| st.border[k].width());
            // text-box on an inline box: its background follows the chosen edges
            let tm = (if st.box_trim.0 { self.trim_edge(st, true) } else { n.tm.0 }, if st.box_trim.1 { self.trim_edge(st, false) } else { n.tm.1 });
            let y = a + n.by - tm.0 - pad[s[0]] - bor[s[0]];
            let h = tm.0 + tm.1 + pad[s[0]] + bor[s[0]] + pad[s[2]] + bor[s[2]];
            let w = (x1 - x0).max(0.0);
            let (kids, _) = self.nest(g, d + 1, nodes, a, w, h, wm, x0, y);
            // Original Bx
            let bx = n.bx.clone();
            // A box split by a block has no edge at the split
            let e = bx.as_ref().map(|b| b.edges).unwrap_or((true, true));
            let apart = (open && !e.0) as u8 + 2 * (close && !e.1) as u8;
            let (open, close) = (open && e.0, close && e.1);
            let mut f = Frag::new(bx, st.clone(), FK::Inline(open, close));
            f.cut = apart as f32;
            (f.w, f.h) = if wm.vertical() { (h, w) } else { (w, h) };
            let ax = Ax::of(st);
            f.bor = bor;
            f.pad = pad;
            if !open {
                f.bor[ax.is] = 0.0;
                f.pad[ax.is] = 0.0
            }
            if !close {
                f.bor[ax.ie] = 0.0;
                f.pad[ax.ie] = 0.0
            }
            f.kids = kids;
            let (x, y) = line_phys(wm, x0 - ox, y - oy, w, h, lw, lh);
            out.push(Kid { x, y, f: Rc::new(f) });
            i = j
        }
        (out, ())
    }
    /// Cuts a line that is too wide and places the ellipsis.
    fn ellipsis(&self, b: &Bx, line: &mut Frag, room: (f32, f32), t: &str, force: bool) {
        let wm = b.st.wm;
        if wm.vertical() {
            // Laid flat, the line is cut like the others
            lay_down(line, wm == Wm::Slr, false);
            self.ellipsis_flat(b, line, room, t, force);
            lay_down(line, wm == Wm::Slr, true);
            return;
        }
        self.ellipsis_flat(b, line, room, t, force)
    }
    fn ellipsis_flat(&self, b: &Bx, line: &mut Frag, room: (f32, f32), t: &str, force: bool) {
        let plain = b.st.ubidi == UBidi::Plaintext;
        // Direction of the line: that of its first strong character when it is not imposed
        let strong = |c: &char| match unicode_bidi::bidi_class(*c) {
            unicode_bidi::BidiClass::L => Some(true),
            unicode_bidi::BidiClass::R | unicode_bidi::BidiClass::AL => Some(false),
            _ => None,
        };
        fn first(f: &Frag, s: &dyn Fn(&char) -> Option<bool>) -> Option<(u32, bool)> {
            if let FK::Text(t) = &f.k {
                return t.gl.iter().filter_map(|g| Some((g.cl, s(t.text.get(g.cl as usize)?)?))).min_by_key(|x| x.0);
            }
            f.kids.iter().filter_map(|k| first(&k.f, s)).min_by_key(|x| x.0)
        }
        let ltr = if plain { first(line, &strong).map(|x| x.1).unwrap_or(true) } else { !b.st.rtl() };
        let ext = line.kids.iter().fold((f32::MAX, f32::MIN), |m, k| (m.0.min(k.x), m.1.max(k.x + k.f.w)));
        let (l0, r0) = room;
        if line.kids.is_empty() && !force || (!force && if ltr { ext.1 <= r0 + 0.02 } else { ext.0 >= l0 - 0.02 }) {
            return;
        }
        let ext = if line.kids.is_empty() { if ltr { (l0, l0) } else { (r0, r0) } } else { ext };
        let mut st = line.st.clone();
        if st.emphasis.is_some() {
            Rc::make_mut(&mut st).emphasis = None
        }
        // Line breaks and consecutive spaces are worth a single space
        let mut tx: Vec<char> = vec![];
        for c in t.chars() {
            let sp = matches!(c, ' ' | '\t' | '\n' | '\r' | '\u{b}' | '\u{c}' | '\u{85}' | '\u{2028}' | '\u{2029}');
            if !sp {
                tx.push(c)
            } else if tx.last() != Some(&' ') {
                tx.push(' ')
            }
        }
        let t: &str = &tx.iter().collect::<String>();
        let base = !ltr;
        let info = unicode_bidi::BidiInfo::new(t, Some(unicode_bidi::Level::new(base as u8).unwrap()));
        let mut parts: Vec<(usize, usize, u8)> = vec![];
        for (i, (o, _)) in t.char_indices().enumerate() {
            let l = info.levels[o].number();
            match parts.last_mut() {
                Some(p) if p.2 == l => p.1 = i + 1,
                _ => parts.push((i, i + 1, l)),
            }
        }
        let lev: Vec<u8> = parts.iter().map(|p| p.2).collect();
        let runs: Vec<(usize, usize, bool)> = reorder(&lev).into_iter().map(|i| (parts[i].0, parts[i].1, parts[i].2 % 2 == 1)).collect();
        let ew: f32 = runs.iter().map(|r| self.glyphs(&tx, r.0, r.1, &st, r.2).iter().map(|g| g.adv).sum::<f32>()).map(cq).sum();
        let mut end = 0f32;
        let mut started = false;
        // Keeps what fits in [0, cw - ew] (or the reverse from right to left)
        fn cut(kids: &mut Vec<Kid>, ox: f32, lo: f32, hi: f32, ltr: bool, end: &mut f32, started: &mut bool) {
            let mut out = vec![];
            let mut stop = false;
            let mut v: Vec<Kid> = kids.drain(..).collect();
            if !ltr {
                v.reverse()
            }
            for mut k in v {
                let (a, z) = (ox + k.x, ox + k.x + k.f.w);
                let fits = if ltr { z <= hi + 0.001 } else { a >= lo - 0.001 };
                if stop {
                    continue;
                }
                if fits {
                    *end = if ltr { z } else { a };
                    *started = true;
                    out.push(k);
                    continue;
                }
                stop = true;
                let mut f = Rc::try_unwrap(dup(&k.f)).ok().unwrap();
                match &mut f.k {
                    FK::Text(t) => {
                        let n = t.gl.len();
                        if ltr {
                            let mut m = (0..n).take_while(|i| a + t.pos[i + 1] <= hi + 0.001).count();
                            while m > 0 && m < n && t.gl[m].cl > 0 && (t.gl[m].cl == t.gl[m - 1].cl || t.text.get(t.gl[m].cl as usize).is_some_and(|c| joins(*c))) {
                                m -= 1
                            }
                            if m == 0 && !*started {
                                m = 1.min(n)
                            }
                            if m > 0 {
                                if !t.rtl && m < n {
                                    t.at.1 = t.gl[m].cl
                                }
                                t.gl = Rc::new(t.gl[..m].to_vec());
                                t.pos = Rc::new(t.pos[..=m].to_vec());
                                f.w = t.pos[m];
                                *end = a + f.w;
                                *started = true;
                                k.f = Rc::new(f);
                                out.push(k)
                            }
                        } else {
                            let s = (0..n).find(|i| a + t.pos[*i] >= lo - 0.001).unwrap_or(n);
                            if s < n {
                                let p0 = t.pos[s];
                                if t.rtl && s > 0 {
                                    t.at.1 = t.at.1.min(t.gl[s - 1].cl)
                                }
                                t.gl = Rc::new(t.gl[s..].to_vec());
                                t.pos = Rc::new(t.pos[s..].iter().map(|p| p - p0).collect());
                                f.w -= p0;
                                k.x += p0;
                                *end = a + p0;
                                *started = true;
                                k.f = Rc::new(f);
                                out.push(k)
                            }
                        }
                    }
                    FK::Inline(..) => {
                        cut(&mut f.kids, a, lo, hi, ltr, end, started);
                        if ltr {
                            f.w = (*end - a).max(0.0)
                        }
                        k.f = Rc::new(f);
                        out.push(k)
                    }
                    _ => {
                        if !*started {
                            *started = true;
                            *end = if ltr { z } else { a };
                            out.push(k)
                        }
                    }
                }
            }
            *kids = out
        }
        let (lo, hi) = if ltr { (l0, r0 - ew) } else { (l0 + ew, r0) };
        if !(force && if ltr { ext.1 <= hi } else { ext.0 >= lo }) {
            cut(&mut line.kids, 0.0, lo, hi, ltr, &mut end, &mut started)
        } else {
            end = if ltr { ext.1 } else { ext.0 }
        }
        let tm = self.fmet(&st);
        // Same baseline as the line
        let by = line.base.map(|b| b.0).unwrap_or(tm.0);
        let mut x = if ltr { end } else { end - ew };
        for (a, z, rl) in runs {
            let g = self.glyphs(&tx, a, z, &st, rl);
            let mut pos = vec![0.0];
            for x in &g {
                pos.push(pos.last().unwrap() + x.adv)
            }
            let w = cq(*pos.last().unwrap());
            let tb = Txt { gl: Rc::new(g), pos: Rc::new(pos), asc: tm.0, desc: tm.1, text: Rc::new(Words { tx: tx.clone(), map: vec![] }), at: (0, 0), rtl: rl, sym: None };
            let mut f = Frag::new(None, st.clone(), FK::Text(tb));
            f.w = w;
            f.h = tm.0 + tm.1;
            line.kids.push(Kid { x, y: by - tm.0, f: Rc::new(f) });
            x += w
        }
    }
}
/// Lays a vertical line flat (start of the text on the left, top above) or sets it upright again.
fn lay_down(f: &mut Frag, slr: bool, back: bool) {
    let (w, h) = (f.w, f.h);
    for k in &mut f.kids {
        let mut c = Rc::try_unwrap(dup(&k.f)).ok().unwrap();
        let (cw, ch) = (c.w, c.h);
        (k.x, k.y) = match (slr, back) {
            (false, false) => (k.y, w - k.x - cw),
            (false, true) => (h - k.y - ch, k.x),
            (true, false) => (h - k.y - ch, k.x),
            (true, true) => (k.y, w - k.x - cw),
        };
        if matches!(c.k, FK::Inline(..)) {
            lay_down(&mut c, slr, back)
        } else {
            (c.w, c.h) = (ch, cw)
        }
        k.f = Rc::new(c);
    }
    (f.w, f.h) = (h, w)
}
/// Ruby column on a line: opening and closing pieces, overflows at the start and at the end.
struct Col {
    /// Opening piece in the text
    it: usize,
    /// Piece of annotation, if it is broken
    part: Option<(usize, usize, usize)>,
    o: usize,
    c: usize,
    ov: (f32, f32),
    /// Base narrower than the annotation: distributed room, and places that take it
    fill: Option<(f32, Vec<(usize, usize)>)>,
    /// Space of the justified line, placed after the column
    out: f32,
}
/// The annotation of a ruby column.
pub fn annot(b: &Bx) -> Option<&B> {
    if b.anon && b.st.display == Disp::Ruby { b.kids.last().filter(|k| k.st.display == Disp::RubyText) } else { None }
}
/// `ruby-align`: room at the start, at the end, and after each of the `n` places that stretch.
fn spread(al: u8, d: f32, n: usize) -> (f32, f32, f32) {
    match al {
        1 => (0.0, d, 0.0),
        3 if n > 0 => (0.0, 0.0, d / n as f32),
        0 if n > 0 => {
            let e = d / (n + 1) as f32;
            (e / 2.0, e / 2.0, e)
        }
        _ => (d / 2.0, d / 2.0, 0.0),
    }
}
struct Leaf {
    /// Extent of the text, at the em
    em: Option<(f32, f32)>,
    /// Annotation: does not count in the width of its box
    free: bool,
    /// Both ends, margins included
    out: (f32, f32),
    x: f32,
    w: f32,
    y: f32,
    h: f32,
    f: Option<Rc<Frag>>,
    path: Vec<usize>,
    open: bool,
    close: bool,
}
pub struct Line {
    /// Fractions of a pixel where a line moved down can start
    unit: f32,
    /// Top and bottom of the annotations, then of the text
    ann: Option<(f32, f32)>,
    /// Top of the text-emphasis marks
    dots: Option<f32>,
    em: (f32, f32),
    f: Frag,
    h: f32,
    asc: f32,
    w: f32,
    /// (position, block level, box, inline boxes around)
    oof: Vec<(f32, bool, B, Vec<(u64, bool)>)>,
    before: bool,
}

impl Line {
    /// How far the line moves down so that its annotations do not touch what is above.
    fn sink(&self, bfc: &Bfc, y0: f32, y: f32) -> f32 {
        let at = y0 + y;
        let over = bfc.ann;
        let s = match (self.ann, over.1) {
            (Some(a), z) => z.map_or(over.0, |z| z.max(over.0)) - (at + a.0.min(self.em.0)),
            (None, Some(z)) => z - (at + self.em.0),
            _ => 0.0,
        };
        let d = self.dots.map_or(0.0, |t| bfc.low - (at + t));
        let s = s.max(d);
        // The line moved down starts on a whole pixel of its block
        if s > 0.02 { (((y + s) * self.unit).round() / self.unit - y).max(0.0) } else { 0.0 }
    }
}
/// Brings the positioned boxes of the atoms up to the line; `up`: the inline boxes gone through, from the outside in,
/// that can be their containing block.
fn collect(f: &Frag, x: f32, y: f32, to: &Frag, up: &mut Vec<(u64, bool)>) {
    for mut o in f.oof.take().into_iter() {
        if !up.is_empty() {
            o.inl.splice(0..0, up.iter().copied());
        }
        to.oof.borrow_mut().push(Oof { x: o.x + x, y: o.y + y, ..o })
    }
    if matches!(f.k, FK::Inline(..)) {
        let own = f.bx.as_ref().filter(|_| L::abs_cb(&f.st, &f.k, false));
        if let Some(b) = own {
            up.push((b.shell.unwrap_or(b.id), f.st.tinted()))
        }
        for k in &f.kids {
            collect(&k.f, x + k.x, y + k.y, to, up)
        }
        if own.is_some() {
            up.pop();
        }
    }
}
pub fn central(st: &Style) -> bool {
    matches!(st.wm, Wm::Vrl | Wm::Vlr) && st.orient != TextOrient::Sideways
}
/// Inline boxes that serve as reference for a positioned box placed at `it`, the nearest one last.
fn holders(f: &Ifc, it: usize) -> Vec<(u64, bool)> {
    let mut inl = vec![];
    let mut u = f.it[it].up;
    while u != NO {
        if L::abs_cb(&f.it[u].st, &FK::Inline(true, true), false) {
            inl.push((f.it[u].bx.shell.unwrap_or(f.it[u].bx.id), f.it[u].st.tinted()))
        }
        u = f.it[u].up
    }
    inl.reverse();
    inl
}
/// An inline box that has a border, padding or margin at its start.
fn edged(st: &Style, _wm: Wm) -> bool {
    let i = Ax::of(st).is;
    st.border[i].width() > 0.0 || !st.padding[i].is_zero() || matches!(&st.margin[i], Size::Len(l) if !l.is_zero())
}
fn base_of(st: &Style, a: f32, d: f32) -> (f32, f32) {
    if central(st) {
        let t = a + d;
        let h = (t / 2.0).floor();
        (t - h, h)
    } else {
        (a, d)
    }
}
fn leading(a: f32, d: f32, lh: f32) -> (f32, f32) {
    let up = ((lh - a - d) / 2.0).floor();
    (a + up, lh - a - up)
}
/// Visual order from the levels (rule L2).
pub fn reorder(lev: &[u8]) -> Vec<usize> {
    let mut o: Vec<usize> = (0..lev.len()).collect();
    let hi = lev.iter().copied().max().unwrap_or(0);
    let lo = lev.iter().copied().filter(|l| l % 2 == 1).min().unwrap_or(hi + 1);
    let mut l = hi;
    while l >= lo && l > 0 {
        let mut i = 0;
        while i < o.len() {
            if lev[o[i]] >= l {
                let s = i;
                while i < o.len() && lev[o[i]] >= l {
                    i += 1
                }
                o[s..i].reverse()
            } else {
                i += 1
            }
        }
        l -= 1
    }
    o
}

/// An inline box split over several lines keeps the place of each one in the whole:
/// its images are placed as if the lines were end to end.
fn strips(v: &mut [(f32, f32, Rc<Frag>)], wm: Wm, dir: Dir) {
    let asks = |f: &Frag| {
        let st = &f.st;
        matches!(f.k, FK::Inline(..)) && !matches!(f.k, FK::Inline(true, true)) && !st.box_deco_clone && (st.bg.iter().chain(st.mask.iter()).any(|l| l.image != Img::None) || st.bimage.src != Img::None || *st.clip_path != ClipPath::None)
    };
    type Found = Vec<(u64, Rect)>;
    fn find(f: &Frag, x: f32, y: f32, asks: &dyn Fn(&Frag) -> bool, o: &mut Found) {
        for k in f.kids.iter().filter(|k| matches!(k.f.k, FK::Inline(..))) {
            if asks(&k.f) {
                o.push((k.f.bx.as_ref().map_or(0, |b| b.id), Rect::new(x + k.x, y + k.y, k.f.w, k.f.h)))
            }
            find(&k.f, x + k.x, y + k.y, asks, o)
        }
    }
    let at: Vec<(f32, f32)> = v.iter().map(|(i, b, f)| Asm::phys(wm, dir, *i, *b, f.is(wm), f.bs(wm), 0.0, 0.0)).collect();
    let mut o = vec![];
    for ((_, _, f), p) in v.iter().zip(&at).filter(|l| matches!(l.0.2.k, FK::Line)) {
        find(f, p.0, p.1, &asks, &mut o)
    }
    if o.is_empty() {
        return;
    }
    fn put(f: &mut Rc<Frag>, asks: &dyn Fn(&Frag) -> bool, wm: Wm, o: &Found, i: &mut usize) {
        if Rc::get_mut(f).is_none() {
            *f = dup(f)
        }
        let Some(g) = Rc::get_mut(f) else { return };
        for k in g.kids.iter_mut().filter(|k| matches!(k.f.k, FK::Inline(..))) {
            let ask = asks(&k.f);
            let n = *i;
            *i += ask as usize;
            put(&mut k.f, asks, wm, o, i);
            if let (true, Some(g)) = (ask, Rc::get_mut(&mut k.f)) {
                let (id, r) = o[n];
                let len = |r: &Rect| if wm.vertical() { r.h } else { r.w };
                let sum = |a: usize, b: usize| o[a..b].iter().filter(|x| x.0 == id).map(|x| len(&x.1)).sum::<f32>();
                let before = if g.st.rtl() { sum(n + 1, o.len()) } else { sum(0, n) };
                let one = o.iter().find(|x| x.0 == id).unwrap().1;
                g.rules = vec![(Rect::new(before, 0.0, sum(0, o.len()), 0.0), false), (one.off(-r.x, -r.y), false)].into()
            }
        }
    }
    let mut i = 0;
    for (_, _, f) in v.iter_mut().filter(|l| matches!(l.2.k, FK::Line)) {
        put(f, &asks, wm, &o, &mut i)
    }
}
