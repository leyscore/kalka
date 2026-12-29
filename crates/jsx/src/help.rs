// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What helps someone write code: its colours, the names that go on with a word, and what is wrong in it.
//! All of it works on code that is half written.
use crate::known::HELPERS;
use crate::syntax::{Reader, is_name};
use crate::{control, line_of, part};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ink {
    Keyword,
    Tag,
    Text,
    Number,
    Comment,
    /// Marks around the rest: brackets of elements, `=`.
    Soft,
}
/// Bytes of the code that are not in the plain colour.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Tint {
    pub from: usize,
    pub to: usize,
    pub ink: Ink,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    Jsx,
    Html,
    Css,
}

const KEYWORDS: [&str; 33] = [
    "const", "let", "var", "function", "return", "if", "else", "for", "of", "in", "new", "typeof", "import", "from", "export", "default", "while", "do", "switch", "case", "break", "continue", "null", "undefined", "true", "false", "async", "await",
    "class", "extends", "try", "catch", "throw",
];
const ELEMENTS: [&str; 16] = ["Frame", "Text", "Rectangle", "Ellipse", "Line", "Star", "Polygon", "Vector", "Group", "Section", "Component", "ComponentSet", "Instance", "View", "Rect", "Icon"];
const PROPS: &str = "name key flex flow dir gap wrap rowGap columnGap justify justifyContent items align alignItems grow w h width height minW maxW minH maxH x y top left position constraints p padding px py pt pr pb pl bg fill fills background \
    backgroundColor stroke border borderColor strokeWidth borderWidth strokeDash dashPattern strokes strokeWeights rounded borderRadius roundedTL roundedTR roundedBL roundedBR cornerRadius opacity blendMode rotate rotation overflow visible hidden locked \
    shadow blur effects size fontSize font fontFamily weight fontWeight italic color text characters content value title textAlign textAlignHorizontal textHorizontalAlignment textAlignVertical textVerticalAlignment lineHeight letterSpacing textDecoration \
    textCase maxLines truncate grid columns rows colStart rowStart col row colSpan rowSpan justifySelf alignSelf points pointCount innerRadius label style component componentId properties of interactions modelValue open disabled filled states min max step \
    defaultValue cornerSmoothing strokeAlign strokeCap strokeJoin mask textAutoResize reverseZIndex strokesInLayout strokeWidthProfile strokeBrush bind propertyRefs";

/// The colours of code, in order.
pub fn tints(code: &str, language: Language) -> Vec<Tint> {
    match language {
        Language::Jsx => Scan::over(code).tints,
        Language::Html => html(code),
        Language::Css => {
            let mut out = vec![];
            css(code, 0, code.len(), &mut out);
            out
        }
    }
}

/// Names that go on with the word before the caret, best first, and where that word starts.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Offer {
    pub from: usize,
    pub names: Vec<&'static str>,
}
pub fn offers(code: &str, at: usize) -> Offer {
    let b = code.as_bytes();
    let mut from = at.min(b.len());
    while from > 0 && (is_name(b[from - 1], false) || b[from - 1] == b'.') {
        from -= 1
    }
    let mut out = Offer { from, names: vec![] };
    let Some(word) = code.get(from..at).map(str::to_lowercase) else { return out };
    let scan = Scan::over(&code[..from]);
    let all: Vec<&'static str> = match scan.zones.last() {
        _ if scan.open => return out,
        Some(Zone::Tag { name: None, .. }) => ELEMENTS.iter().copied().chain(control::elements()).collect(),
        _ if word.is_empty() => return out,
        // Only elements of Kalka have these props, and a closing tag has none.
        Some(Zone::Tag { name: Some((a, z)), closing: false }) if b[*a].is_ascii_uppercase() && z < &from => PROPS.split_whitespace().collect(),
        Some(Zone::Code) if scan.zones.len() > 1 => HELPERS.to_vec(),
        _ => return out,
    };
    let (first, rest): (Vec<_>, Vec<_>) = all.into_iter().filter(|n| n.to_lowercase().contains(&word)).partition(|n| n.to_lowercase().starts_with(&word));
    out.names = first.into_iter().chain(rest).collect();
    if out.names.len() == 1 && out.names[0].to_lowercase() == word {
        out.names.clear()
    }
    out
}

/// Something to say about a part of the code. `bad` when it cannot be read from there on.
#[derive(Clone, Debug, PartialEq)]
pub struct Flag {
    pub from: usize,
    pub to: usize,
    pub line: usize,
    pub why: String,
    pub bad: bool,
}
pub fn flags(code: &str) -> Vec<Flag> {
    let mut r = Reader::new(code);
    let stop = r.program().err();
    // What can be a function or a value is read twice.
    let mut named: Vec<(usize, usize, bool)> = r.named.iter().map(|n| (n.from, n.to, n.is_prop)).collect();
    named.sort_unstable();
    named.dedup();
    let mut ends: std::collections::HashMap<usize, usize> = Default::default();
    for (from, to) in &r.spans {
        let end = ends.entry(*from).or_default();
        *end = (*end).max(if to == from { 0 } else { *to })
    }
    let (b, own) = (code.as_bytes(), components(code));
    let mut out = vec![];
    let mut say = |from: usize, to: usize, why: String, bad: bool| out.push(Flag { from, to, line: line_of(code, from), why, bad });
    // The elements around the name read, with where each ends and whether its props are Kalka's.
    let mut around: Vec<(usize, bool)> = vec![];
    for (from, to, is_prop) in named {
        let name = &code[from..to];
        while around.last().is_some_and(|a| a.0 <= from) {
            around.pop();
        }
        if is_prop {
            if around.last().is_some_and(|a| a.1) && !PROPS.split_whitespace().any(|p| p == name) && !name.contains('-') {
                say(from, to, format!("Unknown Kalka property “{name}”."), false)
            }
            continue;
        }
        let is_kalkas = ELEMENTS.contains(&name) || part(name).is_some();
        if name.starts_with(|c: char| c.is_ascii_uppercase()) && !is_kalkas && !own.contains(&name) {
            say(from, to, format!("Unknown Kalka element <{name}>."), false)
        }
        let start = b[..from].iter().rposition(|c| *c == b'<').unwrap_or(from);
        let end = ends.get(&start).copied().filter(|e| *e > 0).unwrap_or(usize::MAX);
        // An instance also takes the properties of its component.
        around.push((end, is_kalkas && name != "Instance"))
    }
    if let Some(p) = stop {
        let end = code.trim_end().len();
        let from = (0..=p.at.min(end)).rev().filter(|i| code.is_char_boundary(*i)).find(|i| code[*i..].starts_with(|c: char| !c.is_whitespace())).unwrap_or(0);
        if let Some(c) = code[from..].chars().next() {
            say(from, from + c.len_utf8(), p.why, true)
        }
    }
    out
}
/// The components that code makes for itself: `const Card = …`, `function Card`.
fn components(code: &str) -> Vec<&str> {
    let words: Vec<&str> = code.split(|c: char| c.is_whitespace() || "(=:;{".contains(c)).filter(|w| !w.is_empty()).collect();
    words.windows(2).filter(|w| matches!(w[0], "const" | "let" | "var" | "function") && w[1].starts_with(|c: char| c.is_ascii_uppercase())).map(|w| w[1]).collect()
}

/// The element of the code around a place, the innermost, as where it starts: that is the `at` of its layers.
pub fn element_at(code: &str, at: usize) -> Option<usize> {
    let mut r = Reader::new(code);
    r.program().ok()?;
    r.spans.iter().filter(|s| s.0 <= at && at <= s.1).map(|s| s.0).max()
}

// ---- reading the colours

#[derive(Clone, Copy, PartialEq)]
enum Zone {
    Code,
    /// Between `<` and `>`, with where its name is once it is read.
    Tag { name: Option<(usize, usize)>, closing: bool },
    /// Between two tags.
    Words,
}
struct Scan {
    /// What is around the place read, the innermost last.
    zones: Vec<Zone>,
    tints: Vec<Tint>,
    /// Whether the end is in a text in quotes, or in a comment.
    open: bool,
}
impl Scan {
    fn over(code: &str) -> Scan {
        let b = code.as_bytes();
        let mut s = Scan { zones: vec![Zone::Code], tints: vec![], open: false };
        // Whether a value just ended: a `<` after one compares.
        let mut valued = false;
        let mut i = 0;
        while i < b.len() {
            let zone = *s.zones.last().expect("the first one is never taken out");
            let c = b[i];
            let next = b.get(i + 1).copied().unwrap_or(0);
            let from = i;
            i += 1;
            if zone == Zone::Words {
                match c {
                    b'{' => {
                        s.zones.push(Zone::Code);
                        valued = false
                    }
                    b'<' => s.tag(b, &mut i),
                    _ => continue,
                }
                s.ink(from, i, Ink::Soft);
                continue;
            }
            match c {
                b' ' | b'\t' | b'\r' | b'\n' => valued &= c != b'\n',
                b'/' if next == b'/' || next == b'*' => {
                    let mark = if next == b'*' { "*/" } else { "\n" };
                    let end = code[from + 2..].find(mark).map(|n| from + 2 + n);
                    i = end.map_or(b.len(), |e| if next == b'*' { e + 2 } else { e });
                    s.open = end.is_none();
                    s.ink(from, i, Ink::Comment)
                }
                b'"' | b'\'' | b'`' => {
                    let closed;
                    (i, closed) = end_of_text(b, from, zone == Zone::Code);
                    s.open = !closed && i == b.len();
                    s.ink(from, i, Ink::Text);
                    valued = true
                }
                b'<' if zone == Zone::Code && !valued => {
                    s.tag(b, &mut i);
                    s.ink(from, i, Ink::Soft)
                }
                b'>' if matches!(zone, Zone::Tag { .. }) => {
                    let Some(Zone::Tag { closing, .. }) = s.zones.pop() else { unreachable!("it was just looked at") };
                    let alone = b[..from].ends_with(b"/") && !closing;
                    if closing && s.zones.last() == Some(&Zone::Words) {
                        s.zones.pop();
                    } else if !closing && !alone {
                        s.zones.push(Zone::Words)
                    }
                    s.ink(from, i, Ink::Soft);
                    valued = s.zones.last() == Some(&Zone::Code)
                }
                b'{' => {
                    s.zones.push(Zone::Code);
                    if zone != Zone::Code {
                        s.ink(from, i, Ink::Soft)
                    }
                    valued = false
                }
                b'}' if zone == Zone::Code && s.zones.len() > 1 => {
                    s.zones.pop();
                    if s.zones.last() != Some(&Zone::Code) {
                        s.ink(from, i, Ink::Soft)
                    }
                    valued = true
                }
                b'/' | b'=' if zone != Zone::Code => s.ink(from, i, Ink::Soft),
                b'0'..=b'9' => {
                    while i < b.len() && (is_name(b[i], false) || b[i] == b'.') {
                        i += 1
                    }
                    s.ink(from, i, Ink::Number);
                    valued = true
                }
                _ if is_name(c, true) => {
                    let of_a_tag = matches!(zone, Zone::Tag { .. });
                    while i < b.len() && (is_name(b[i], false) || of_a_tag && matches!(b[i], b'-' | b'.' | b':')) {
                        i += 1
                    }
                    match s.zones.last_mut() {
                        Some(Zone::Tag { name: name @ None, .. }) => {
                            *name = Some((from, i));
                            s.ink(from, i, Ink::Tag)
                        }
                        Some(Zone::Code) => {
                            let of_a_value = b[..from].ends_with(b".") && !b[..from].ends_with(b"..");
                            let is_key = KEYWORDS.contains(&&code[from..i]) && !of_a_value;
                            if is_key {
                                s.ink(from, i, Ink::Keyword)
                            }
                            valued = !is_key || matches!(&code[from..i], "null" | "undefined" | "true" | "false")
                        }
                        _ => {}
                    }
                }
                b')' | b']' => valued = true,
                _ => valued = false,
            }
        }
        s
    }
    /// After a `<` that begins a tag.
    fn tag(&mut self, b: &[u8], i: &mut usize) {
        let closing = b.get(*i) == Some(&b'/');
        *i += usize::from(closing);
        self.zones.push(Zone::Tag { name: None, closing })
    }
    fn ink(&mut self, from: usize, to: usize, ink: Ink) {
        self.tints.push(Tint { from, to, ink })
    }
}
/// The end of the text whose quote is at `at`, and whether it is closed. In JavaScript one that is not ends
/// with its line, unless it is a template.
fn end_of_text(b: &[u8], at: usize, in_code: bool) -> (usize, bool) {
    let mut i = at + 1;
    while i < b.len() {
        match b[i] {
            c if c == b[at] => return (i + 1, true),
            b'\n' if in_code && b[at] != b'`' => return (i, false),
            b'\\' if in_code => i += 1,
            _ => {}
        }
        i += 1
    }
    (b.len(), false)
}

fn html(code: &str) -> Vec<Tint> {
    let b = code.as_bytes();
    let mut out = vec![];
    let mut i = 0;
    let find = |mark: &str, from: usize| code[from..].find(mark).map(|n| from + n);
    while let Some(from) = find("<", i) {
        let mut put = |from: usize, to: usize, ink: Ink| out.push(Tint { from, to, ink });
        if code[from..].starts_with("<!--") {
            i = find("-->", from + 4).map_or(b.len(), |e| e + 3);
            put(from, i, Ink::Comment);
            continue;
        }
        let closing = b.get(from + 1) == Some(&b'/');
        i = from + 1 + usize::from(closing || b.get(from + 1) == Some(&b'!'));
        if !b.get(i).is_some_and(u8::is_ascii_alphabetic) {
            continue;
        }
        put(from, i, Ink::Soft);
        let start = i;
        while i < b.len() && !b[i].is_ascii_whitespace() && !matches!(b[i], b'>' | b'/') {
            i += 1
        }
        put(start, i, Ink::Tag);
        let is_style = !closing && &code[start..i] == "style";
        while i < b.len() && b[i] != b'>' {
            let at = i;
            match b[i] {
                b'"' | b'\'' => {
                    i = end_of_text(b, i, false).0;
                    put(at, i, Ink::Text)
                }
                b'=' | b'/' => {
                    i += 1;
                    put(at, i, Ink::Soft)
                }
                _ => i += 1,
            }
        }
        if i < b.len() {
            put(i, i + 1, Ink::Soft);
            i += 1
        }
        if is_style {
            let end = find("</style", i).unwrap_or(b.len());
            css(code, i, end, &mut out);
            i = end
        }
    }
    out
}

fn css(code: &str, from: usize, to: usize, out: &mut Vec<Tint>) {
    let b = &code.as_bytes()[..to];
    // Whether the place is after the `:` of a declaration, and how many blocks are around it.
    let (mut value, mut deep) = (false, 0usize);
    let mut i = from;
    while i < to {
        let at = i;
        i += 1;
        let ink = match b[at] {
            b'/' if b.get(i) == Some(&b'*') => {
                i = code.get(at + 2..to).and_then(|c| c.find("*/")).map_or(to, |n| at + 4 + n);
                Ink::Comment
            }
            b'"' | b'\'' => {
                i = end_of_text(b, at, true).0;
                Ink::Text
            }
            b'@' => {
                while i < to && (b[i].is_ascii_alphanumeric() || b[i] == b'-') {
                    i += 1
                }
                Ink::Keyword
            }
            c @ (b'{' | b'}' | b';') => {
                value = false;
                deep = match c {
                    b'{' => deep + 1,
                    b'}' => deep.saturating_sub(1),
                    _ => deep,
                };
                Ink::Soft
            }
            b':' if deep > 0 && !value => {
                // `a:hover {` in a block is a selector still.
                value = !matches!(b[i..].iter().find(|c| matches!(c, b'{' | b'}' | b';')), Some(b'{'));
                Ink::Soft
            }
            c if value && (c.is_ascii_digit() || c == b'#' || c == b'.' && b.get(i).is_some_and(u8::is_ascii_digit)) => {
                while i < to && (b[i].is_ascii_alphanumeric() || matches!(b[i], b'.' | b'%')) {
                    i += 1
                }
                Ink::Number
            }
            c if c.is_ascii_alphanumeric() || matches!(c, b'.' | b'#' | b'-' | b'_') => {
                while i < to && (b[i].is_ascii_alphanumeric() || matches!(b[i], b'-' | b'_' | b'.' | b'#')) {
                    i += 1
                }
                let is_selector = !value && b[i..].iter().find(|c| matches!(c, b'{' | b'}' | b';')) == Some(&b'{');
                if !is_selector {
                    continue;
                }
                Ink::Tag
            }
            _ => continue,
        };
        out.push(Tint { from: at, to: i, ink })
    }
}
