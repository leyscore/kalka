// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The files of a site made of code, read for what they show: their elements, the words in them, and the words their
//! code names (`title: 'Hello'`), each with where it is, so that a change replaces it and nothing else. It is no
//! compiler: what it does not understand is left out, and what is left out cannot be changed.
use crate::tree::{DEEP, EMPTY};
use std::ops::Range;

mod blocks;
pub use blocks::{dashed, pascal};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    /// Its code between two `---`, then its page.
    Astro,
    /// JavaScript or TypeScript where elements are values.
    Jsx,
    /// The same without elements; JSON too.
    Plain,
    /// Its page in a `<template>`, its code and its rules beside.
    Vue,
    /// Its page, with its code and its rules in it.
    Svelte,
}
impl Lang {
    /// A file is one component, written as a page is.
    fn page(self) -> bool {
        !matches!(self, Lang::Jsx | Lang::Plain)
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Val {
    None,
    /// In quotes: what is between them.
    Words(Range<usize>),
    /// Worked out: what is between the braces, or the quotes of a template and what they hold.
    Code(Range<usize>),
    /// Words with some code between braces: `card {size}`.
    Mixed(Range<usize>),
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Attr {
    /// `...` for all those another value has.
    pub name: String,
    pub all: Range<usize>,
    pub value: Val,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Kind {
    #[default]
    Element,
    Words,
    /// `{…}` among words.
    Code,
}
#[derive(Clone, Debug, Default)]
pub struct Node {
    pub kind: Kind,
    /// Nothing for a fragment.
    pub name: String,
    pub open: Range<usize>,
    pub inner: Range<usize>,
    pub end: usize,
    pub attrs: Vec<Attr>,
    pub up: usize,
    pub below: Vec<usize>,
    /// What its attributes draw: `title={<b>…</b>}`.
    pub given: Vec<usize>,
    /// Drawn once for each entry of a list.
    pub many: bool,
    /// Drawn or not, as the code decides.
    pub maybe: bool,
    /// The list what is here is drawn for each entry of, and what it calls one, when they are said apart.
    pub list: Option<(String, String)>,
    /// `<person-card>`, that is a component of the file.
    pub own: bool,
}
impl Node {
    pub fn all(&self) -> Range<usize> {
        self.open.start..self.end
    }
    pub fn attr(&self, name: &str) -> Option<&Attr> {
        self.attrs.iter().find(|a| a.name == name)
    }
    /// Another file draws it.
    pub fn made(&self) -> bool {
        self.kind == Kind::Element && (self.own || self.name.starts_with(char::is_uppercase) || self.name.contains('.'))
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Quote {
    Single,
    Double,
    Back,
    /// None at all, in a list of settings.
    Bare,
    /// Several lines, or a form that is only shown.
    Block,
}
/// Words the code gives a name to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Said {
    /// `SITE_TITLE`, `items.0.label`.
    pub name: String,
    /// With its quotes.
    pub at: Range<usize>,
    pub quote: Quote,
    pub value: String,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Import {
    /// What the file calls it, and what the other one does; `default`, or `*` for all it has.
    pub name: String,
    pub of: String,
    /// Between the quotes.
    pub from: Range<usize>,
}
#[derive(Clone, Debug, Default)]
pub struct Code {
    /// The first one holds all the others.
    pub all: Vec<Node>,
    pub said: Vec<Said>,
    /// The entries of each list written in the code: `plans.0` is the first of `plans`.
    pub rows: Vec<(String, Range<usize>)>,
    /// What is written with the name of something else: `image: bread.url`, `image: photo`.
    pub paths: Vec<(String, Range<usize>)>,
    pub imports: Vec<Import>,
    /// The code above the page.
    pub front: Range<usize>,
    /// What the file declares, each with its code: a file of React holds several components.
    pub makes: Vec<(String, Range<usize>)>,
    /// The one others get when they ask for no name.
    pub main: String,
}

impl Code {
    pub fn read(text: &str, lang: Lang) -> Code {
        let mut r = Reader { t: text, b: text.as_bytes(), lang, open: vec![], blocks: 0, out: Code::default() };
        r.out.all.push(Node { inner: 0..text.len(), end: text.len(), ..Node::default() });
        if lang == Lang::Astro {
            let lead = text.len() - text.trim_start_matches(['\u{feff}', ' ', '\n', '\r', '\t']).len();
            let mut from = 0;
            if text[lead..].starts_with("---") {
                let start = lead + 3;
                if let Some(end) = text[start..].match_indices("---").find(|(i, _)| text[start..start + i].trim_end_matches([' ', '\t']).ends_with('\n') || *i == 0).map(|(i, _)| start + i) {
                    r.out.front = start..end;
                    r.t = &text[..end];
                    r.b = r.t.as_bytes();
                    r.lang = Lang::Plain;
                    r.code(start, 0, None);
                    r.t = text;
                    r.b = text.as_bytes();
                    r.lang = lang;
                    from = end + 3
                }
            }
            r.page(from, 0, "");
        } else if lang.page() {
            r.page(0, 0, "");
        } else {
            r.code(0, 0, None);
        }
        match lang {
            Lang::Vue => r.out.vue(text),
            Lang::Jsx => r.out.solid(text),
            _ => {}
        }
        r.out.lists();
        // Each goes as far as the next one.
        let ends: Vec<usize> = r.out.makes.iter().skip(1).map(|m| m.1.start).chain([text.len()]).collect();
        r.out.makes.iter_mut().zip(ends).for_each(|(m, e)| m.1.end = e);
        r.out
    }
    /// The component of the file that draws an element; nothing when the file is one.
    pub fn maker(&self, n: usize) -> &str {
        let at = self.all[n].open.start;
        self.makes.iter().find(|m| m.1.contains(&at)).map_or("", |m| m.0.as_str())
    }
    /// The component of the file that draws what others call this. `memo(Card)` is `Card`.
    pub fn drawer(&self, text: &str, of: &str) -> String {
        let mut of = if of == "default" { self.main.clone() } else { of.to_string() };
        if of.is_empty() {
            of = text.split(" as default").next().filter(|t| t.len() < text.len()).and_then(|t| t.rsplit(|c: char| !letter_of(c)).next()).unwrap_or_default().into()
        }
        for _ in 0..4 {
            let Some(at) = self.makes.iter().find(|m| m.0 == of).map(|m| m.1.clone()).filter(|_| self.tops(&of).is_empty()) else { break };
            let inside = text[at].split(|c: char| !letter_of(c)).skip_while(|w| *w != of && of != "default").skip(1).find(|w| *w != of && self.makes.iter().any(|m| m.0 == *w && !self.tops(w).is_empty()));
            match inside {
                Some(w) => of = w.into(),
                None => break,
            }
        }
        of
    }
    /// What who uses a component calls what it calls `name`: `{ icon: Icon }`.
    pub fn called(&self, text: &str, of: &str, name: &str) -> String {
        let Some(at) = self.makes.iter().find(|m| m.0 == of).map(|m| m.1.clone()) else {
            // `let { title: heading } = $props()`
            let end = ["$props()", "defineProps"].iter().find_map(|k| text.find(k));
            let own = end.and_then(|e| Some(text[..e].rsplit_once("= ")?.0)).and_then(|t| t.rsplit_once("{")).map(|t| t.1);
            let one = own.and_then(|t| t.split(['}', ',']).find_map(|p| p.split_once(':').filter(|p| p.1.split('=').next().is_some_and(|n| n.trim() == name))));
            return one.map_or(name, |p| p.0.trim()).into();
        };
        let t = &text[at];
        let end = [t.find("=>"), t.find(") {"), t.find("){")].into_iter().flatten().min().unwrap_or(t.len());
        let t = t[..end].split('{').nth(1).unwrap_or_default();
        let one = t.split(['}', ',']).find_map(|p| p.split_once(':').filter(|p| p.1.split('=').next().is_some_and(|n| n.trim() == name)));
        one.map_or(name, |p| p.0.trim()).into()
    }
    /// What a component draws, or the whole file.
    pub fn tops(&self, of: &str) -> Vec<usize> {
        let at = self.makes.iter().find(|m| m.0 == of).map(|m| &m.1);
        self.all[0].below.iter().copied().filter(|n| at.is_none_or(|at| at.contains(&self.all[*n].open.start))).collect()
    }
    /// `{['a', 'b'].map(…)}` has no name: it takes that of the element it is in.
    fn lists(&mut self) {
        let mut met: Vec<(String, String)> = vec![];
        for i in 0..self.said.len() {
            let s = &self.said[i];
            let Some((from, rest)) = s.name.strip_prefix('@').and_then(|n| n.split_once('.')) else { continue };
            let at = s.at.start;
            let Some(n) = (1..self.all.len()).rev().find(|n| self.all[*n].kind == Kind::Code && (self.all[*n].open.start..self.all[*n].inner.end).contains(&at)) else { continue };
            let (from, rest) = (from.to_string(), rest.to_string());
            let name = match met.iter().find(|m| m.0 == from) {
                Some(m) => m.1.clone(),
                None => {
                    let base = format!("{}/list", self.at(self.holder(n)));
                    let same = met.iter().filter(|m| m.1.starts_with(&base)).count();
                    let name = if same == 0 { base } else { format!("{base}{same}") };
                    met.push((from, name.clone()));
                    name
                }
            };
            self.said[i].name = format!("{name}.{rest}")
        }
        for r in self.rows.iter_mut().chain(&mut self.paths) {
            if let Some((from, rest)) = r.0.strip_prefix('@').and_then(|n| n.split_once('.'))
                && let Some(m) = met.iter().find(|m| m.0 == from) {
                    r.0 = format!("{}.{rest}", m.1)
                }
        }
    }
    /// The elements in one, those its code draws too, in the order of the file.
    pub fn elements(&self, n: usize) -> Vec<usize> {
        self.among(&self.all[n].below)
    }
    fn among(&self, all: &[usize]) -> Vec<usize> {
        let mut out = vec![];
        for c in all {
            match self.all[*c].kind {
                Kind::Element => out.push(*c),
                Kind::Code => out.extend(self.elements(*c)),
                Kind::Words => {}
            }
        }
        out
    }
    /// All those written in one: what its attributes draw comes last, so that no two have the same place.
    fn written(&self, n: usize) -> Vec<usize> {
        let mut out = self.elements(n);
        out.extend(self.among(&self.all[n].given));
        out
    }
    /// The name of an element in its file: its place in the one that holds it, and so on up.
    pub fn at(&self, n: usize) -> String {
        let up = self.holder(n);
        let i = self.written(up).iter().position(|e| *e == n).unwrap_or(0);
        if up == 0 { i.to_string() } else { format!("{}.{i}", self.at(up)) }
    }
    pub fn find(&self, at: &str) -> Option<usize> {
        at.split('.').try_fold(0, |n, i| self.written(n).get(i.parse::<usize>().ok()?).copied())
    }
    /// The element that holds this one.
    pub fn holder(&self, n: usize) -> usize {
        let mut up = self.all[n].up;
        while up != 0 && self.all[up].kind != Kind::Element {
            up = self.all[up].up
        }
        up
    }
}

/// What the code is in the middle of.
#[derive(Default)]
struct Frame {
    open: u8,
    /// What it is the value of.
    name: String,
    key: Option<String>,
    count: usize,
    /// Where the entry of a list one is in begins.
    row: usize,
    /// Where the value of its key begins.
    value: usize,
    /// What was last declared in it.
    given: String,
    many: bool,
    maybe: bool,
    /// What it holds is the value itself: `ref('Hello')`.
    holds: bool,
}
/// After one of these, a value is one of several.
fn chosen(last: &str) -> bool {
    matches!(last, "&&" | "?" | ":" | "||" | "??")
}
impl Frame {
    /// The name of a value written here.
    fn here(&self) -> String {
        let last = match (&self.key, self.open) {
            (Some(k), _) => k.clone(),
            _ if !self.given.is_empty() => return self.given.clone(),
            (_, b'[') => self.count.to_string(),
            _ => return self.name.clone(),
        };
        if self.name.is_empty() { last } else { format!("{}.{last}", self.name) }
    }
}
struct Reader<'a> {
    t: &'a str,
    b: &'a [u8],
    lang: Lang,
    /// The names of the elements that hold what is read.
    open: Vec<String>,
    /// How many blocks of Svelte what is read is in.
    blocks: usize,
    out: Code,
}
fn letter(c: u8) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, b'_' | b'$') || c >= 0x80
}
fn letter_of(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '$')
}
/// The words between the quotes, as the code means them.
pub fn meant(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    let mut rest = t.chars();
    while let Some(c) = rest.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match rest.next() {
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('\n') | None => {}
            Some('u') => {
                let code: String = if rest.as_str().starts_with('{') { rest.by_ref().skip(1).take_while(|c| *c != '}').collect() } else { rest.by_ref().take(4).collect() };
                let one = u32::from_str_radix(&code, 16).unwrap_or(0xfffd);
                // Two halves of one letter.
                let one = if (0xd800..0xdc00).contains(&one) && rest.as_str().starts_with("\\u") {
                    let low = rest.as_str().get(2..6).and_then(|l| u32::from_str_radix(l, 16).ok()).filter(|l| (0xdc00..0xe000).contains(l));
                    low.map_or(one, |l| {
                        rest.by_ref().take(6).for_each(drop);
                        0x10000 + ((one - 0xd800) << 10) + (l - 0xdc00)
                    })
                } else {
                    one
                };
                out.push(char::from_u32(one).unwrap_or('\u{fffd}'))
            }
            Some(c) => out.push(c),
        }
    }
    out
}
impl Reader<'_> {
    fn white(&self, mut i: usize) -> usize {
        while self.b.get(i).is_some_and(u8::is_ascii_whitespace) {
            i += 1
        }
        i
    }
    /// The next thing that counts, comments left out.
    fn next(&self, mut i: usize) -> usize {
        loop {
            i = self.white(i);
            if self.t.get(i..).is_some_and(|t| t.starts_with("//")) {
                i = self.t[i..].find('\n').map_or(self.b.len(), |e| i + e)
            } else if self.t.get(i..).is_some_and(|t| t.starts_with("/*")) {
                i = self.t[i..].find("*/").map_or(self.b.len(), |e| i + e + 2)
            } else {
                return i;
            }
        }
    }
    fn word(&self, i: usize) -> usize {
        i + self.b[i..].iter().take_while(|c| letter(**c)).count()
    }
    /// After the closing quote of the one at `i`.
    fn quoted(&self, i: usize) -> usize {
        let (q, mut j) = (self.b[i], i + 1);
        while j < self.b.len() && self.b[j] != q && self.b[j] != b'\n' {
            j += 1 + (self.b[j] == b'\\') as usize
        }
        (j + 1).min(self.b.len())
    }
    /// After a template, and whether it works something out.
    fn template(&mut self, i: usize, up: usize) -> (usize, bool) {
        let (mut j, mut works) = (i + 1, false);
        while j < self.b.len() && self.b[j] != b'`' {
            if self.b[j] == b'$' && self.b.get(j + 1) == Some(&b'{') {
                works = true;
                j = self.code(j + 2, up, Some(b'}'))
            }
            j += 1 + (self.b.get(j) == Some(&b'\\')) as usize
        }
        ((j + 1).min(self.b.len()), works)
    }
    /// Reads code up to the `stop` that closes it, and says where that is.
    /// Where the `=` after a type is.
    fn typed(&self, from: usize) -> Option<usize> {
        let mut deep = 0i32;
        for i in from..self.b.len() {
            match self.b[i] {
                b'<' | b'(' | b'[' | b'{' => deep += 1,
                b'>' if i > 0 && self.b[i - 1] == b'=' => {}
                b'>' | b')' | b']' | b'}' => deep -= 1,
                b';' if deep <= 0 => return None,
                b'=' if deep == 0 && !matches!(self.b.get(i + 1), Some(b'>' | b'=')) => return Some(i),
                _ => {}
            }
            if deep < 0 {
                return None;
            }
        }
        None
    }
    /// Whether what is called at this `(` only gives back what it is given, watched: `$state(…)`, `ref<string>(…)`.
    fn held(&self, i: usize) -> bool {
        let mut t = self.t[..i].trim_end();
        if t.ends_with('>') {
            t = t.rfind('<').map_or(t, |a| &t[..a])
        }
        let name = t.rsplit(|c: char| !letter_of(c) && c != '.').next().unwrap_or_default();
        matches!(name, "ref" | "shallowRef" | "reactive" | "shallowReactive" | "$state" | "$state.raw" | "signal" | "useSignal" | "writable" | "readable")
    }
    /// Keeps the entry of a list that ends here.
    fn row(&mut self, f: &Frame, end: usize) {
        let from = if f.open == b'[' { f.row } else { f.value };
        if (f.open == b'[' || f.open == b'{' && f.key.is_some()) && !f.name.is_empty() && from < end {
            let one = self.t[from..end].trim_end();
            if one.starts_with(|c: char| c.is_alphabetic() || matches!(c, '_' | '$')) && one.chars().all(|c| letter_of(c) || c == '.') && !matches!(one, "true" | "false" | "null" | "undefined") {
                self.out.paths.push((f.here(), from..from + one.len()))
            }
        }
        if f.open == b'[' && !f.name.is_empty() && f.row < end && !self.t[f.row..].starts_with("...") {
            let at = f.row..f.row + self.t[f.row..end].trim_end().len();
            self.out.rows.push((format!("{}.{}", f.name, f.count), at))
        }
    }
    fn code(&mut self, from: usize, up: usize, stop: Option<u8>) -> usize {
        let mut i = from;
        let mut frames = vec![Frame::default()];
        // Whether what comes before is a value: `/` then divides, and `<` compares.
        let mut value = false;
        let mut last = String::new();
        // `const` was just read: a name comes.
        let mut gives = false;
        let whole = self.lang == Lang::Jsx && stop.is_none();
        while i < self.b.len() {
            let c = self.b[i];
            let top = frames.len() - 1;
            match c {
                c if c.is_ascii_whitespace() => {
                    i += 1;
                    continue;
                }
                b'/' if matches!(self.b.get(i + 1), Some(b'/' | b'*')) => {
                    i = self.next(i);
                    continue;
                }
                b'/' if !value => {
                    // An expression that searches.
                    let (mut j, mut set) = (i + 1, false);
                    while j < self.b.len() && self.b[j] != b'\n' && (set || self.b[j] != b'/') {
                        match self.b[j] {
                            b'\\' => j += 1,
                            b'[' => set = true,
                            b']' => set = false,
                            _ => {}
                        }
                        j += 1
                    }
                    i = self.word((j + 1).min(self.b.len()));
                    value = true;
                    continue;
                }
                b'\'' | b'"' | b'`' => {
                    let (end, works) = if c == b'`' { self.template(i, up) } else { (self.quoted(i), false) };
                    let inside = self.t.get(i + 1..end.saturating_sub(1).max(i + 1)).unwrap_or_default();
                    let after = self.next(end);
                    if frames[top].open == b'{' && frames[top].key.is_none() && self.b.get(after) == Some(&b':') {
                        last = meant(inside)
                    } else if !value && !works {
                        // The whole of the value: not added to another, not asked for a letter.
                        let ends = after >= self.b.len() || matches!(self.b[after], b',' | b'}' | b']' | b')' | b';') || self.t[end..after].contains('\n') && !matches!(self.b[after], b'+' | b'.' | b'?' | b'[' | b'&' | b'|') || self.t[after..].starts_with("as ") || self.t[after..].starts_with("satisfies ");
                        let name = frames[top].here();
                        if ends && !name.is_empty() && (frames[top].open != b'(' || frames[top].holds && frames[top].count == 0) {
                            let quote = if c == b'\'' { Quote::Single } else if c == b'"' { Quote::Double } else { Quote::Back };
                            self.out.said.push(Said { name, at: i..end, quote, value: meant(inside) })
                        }
                    }
                    value = true;
                    i = end;
                    continue;
                }
                b'<' if !value && self.lang != Lang::Plain && self.begins(i) => {
                    let many = frames.iter().any(|f| f.many);
                    let me = self.out.all.len();
                    i = self.element(i, up, many);
                    if let Some(n) = self.out.all.get_mut(me) {
                        // Alone after `return` or an arrow, it is always drawn.
                        n.maybe = !many && (chosen(&last) || last.is_empty() && frames[top].maybe)
                    }
                    value = true;
                    continue;
                }
                b'{' | b'[' | b'(' => {
                    let mut name = frames[top].here();
                    if name.is_empty() && c == b'[' && top == 0 && stop.is_some() && (!value || last == "each") {
                        name = format!("@{i}")
                    }
                    let many = c == b'(' && matches!(last.as_str(), "map" | "flatMap" | "from");
                    let maybe = c == b'(' && (chosen(&last) || last.is_empty() && frames[top].maybe);
                    let row = self.next(i + 1);
                    let holds = c == b'(' && self.held(i);
                    frames.push(Frame { open: c, name, many, maybe, holds, row, ..Frame::default() });
                    value = false
                }
                b'}' | b']' | b')' => {
                    if top == 0 {
                        if Some(c) == stop {
                            return i;
                        }
                    } else if let Some(f) = frames.pop() {
                        self.row(&f, i)
                    }
                    value = true
                }
                b',' => {
                    self.row(&frames[top], i);
                    frames[top].row = self.next(i + 1);
                    frames[top].key = None;
                    frames[top].given.clear();
                    frames[top].count += 1;
                    value = false
                }
                b';' => {
                    frames[top].key = None;
                    frames[top].given.clear();
                    value = false
                }
                b':' if !last.is_empty() && frames[top].given == last && self.typed(i + 1).is_some() => {
                    // `const all: Record<string, string> = {`
                    i = self.typed(i + 1).unwrap_or(i + 1);
                    last.clear();
                    value = false;
                    continue;
                }
                b':' => {
                    if frames[top].open == b'{' && frames[top].key.is_none() && !last.is_empty() {
                        frames[top].key = Some(std::mem::take(&mut last));
                        frames[top].value = self.next(i + 1)
                    } else {
                        last = ":".into()
                    }
                    value = false
                }
                b'=' => {
                    let next = self.b.get(i + 1);
                    if next == Some(&b'=') {
                        i += 1
                    } else if next == Some(&b'>') {
                        i += 1;
                        frames[top].given.clear()
                    } else if frames[top].open == b'{' && frames[top].key.is_none() && frames[top].given.is_empty() && !last.is_empty() {
                        // `{ title = 'None' }`: what it is when nobody says.
                        frames[top].key = Some(last.clone())
                    }
                    value = false
                }
                c if letter(c) => {
                    let end = self.word(i).max(i + 1);
                    let w = &self.t[i..end];
                    let dotted = i > from && self.b[i - 1] == b'.';
                    value = dotted || !matches!(w, "return" | "typeof" | "case" | "in" | "of" | "do" | "else" | "void" | "delete" | "await" | "yield" | "default" | "new" | "instanceof" | "extends");
                    if matches!(w, "const" | "let" | "var") && !dotted {
                        gives = true;
                        frames[top].key = None;
                        frames[top].given.clear()
                    } else if w == "import" && !dotted && top == 0 && stop.is_none() {
                        i = self.import(end);
                        value = false;
                        continue;
                    } else if gives {
                        gives = false;
                        frames[top].given = w.into();
                        if top == 0 && whole {
                            self.out.makes.push((w.into(), i..i))
                        }
                    } else if matches!(w, "function" | "class") && !dotted {
                        frames[top].given.clear();
                        if top == 0 && whole {
                            let from = self.next(end);
                            let name = self.t[from..self.word(from)].to_string();
                            let name = if name.is_empty() || name == "extends" { "default".into() } else { name };
                            if last == "default" || last == "async" && self.out.main == "default" {
                                self.out.main = name.clone()
                            }
                            self.out.makes.push((name, i..i))
                        }
                    } else if w == "default" && !dotted && top == 0 {
                        frames[top].given = "default".into();
                        if whole {
                            let from = self.next(end);
                            let to = self.word(from);
                            let after = self.next(to);
                            // `export default Card` gives what was declared; the rest is declared there.
                            let name = &self.t[from..to];
                            let alone = !name.is_empty() && !matches!(name, "function" | "class" | "async") && (after >= self.b.len() || self.b[after] == b';' || self.t[to..after].contains('\n'));
                            self.out.main = if alone { name.into() } else { "default".into() };
                            if !alone && !matches!(name, "function" | "class" | "async") {
                                self.out.makes.push(("default".into(), i..i))
                            }
                        }
                    } else if w == "import" && !dotted && self.b.get(self.next(end)) == Some(&b'(') {
                        // `const About = lazy(() => import('./About'))`
                        let from = self.next(self.next(end) + 1);
                        let name = frames[0].given.clone();
                        if !name.is_empty() && matches!(self.b.get(from), Some(b'\'' | b'"')) {
                            let to = self.quoted(from);
                            self.out.imports.push(Import { name, of: "default".into(), from: from + 1..to.saturating_sub(1).max(from + 1) })
                        }
                    }
                    last = w.into();
                    i = end;
                    continue;
                }
                _ => {
                    if matches!(c, b'&' | b'|' | b'?') {
                        let two = self.b.get(i + 1) == Some(&c);
                        last = if two { format!("{0}{0}", c as char) } else { (c as char).into() };
                        i += two as usize
                    }
                    value = false;
                    gives = false
                }
            }
            if matches!(c, b'{' | b'[' | b'(' | b'}' | b']' | b')' | b',' | b';') {
                last.clear();
                gives = false
            }
            i += 1
        }
        self.b.len()
    }
    /// `import Card, { type Kind, a as b } from './Card.astro'`
    fn import(&mut self, from: usize) -> usize {
        let mut i = self.next(from);
        let mut names: Vec<(String, String)> = vec![];
        let mut braces = false;
        while let Some(c) = self.b.get(i).copied() {
            match c {
                b'\'' | b'"' => {
                    let end = self.quoted(i);
                    let at = i + 1..end.saturating_sub(1).max(i + 1);
                    if names.is_empty() {
                        // `import './card.css'`
                        names.push((String::new(), String::new()))
                    }
                    self.out.imports.extend(names.into_iter().map(|(name, of)| Import { name, of, from: at.clone() }));
                    return end;
                }
                b'{' => braces = true,
                b'}' => braces = false,
                b'*' => names.push(("*".into(), "*".into())),
                b',' => {}
                c if letter(c) => {
                    let end = self.word(i);
                    let w = self.t[i..end].to_string();
                    i = self.next(end);
                    match w.as_str() {
                        "from" if !braces => {}
                        "type" if !matches!(self.b.get(i), Some(b',' | b'}')) => {}
                        "as" => {
                            let end = self.word(i);
                            if let Some(n) = names.last_mut() {
                                n.0 = self.t[i..end].into()
                            }
                            i = self.next(end)
                        }
                        _ => names.push((w.clone(), if braces { w } else { "default".into() })),
                    }
                    continue;
                }
                // `import(…)` and `import.meta` bring no name.
                _ => return i,
            }
            i = self.next(i + 1)
        }
        i
    }
    /// Whether an element begins at this `<`.
    fn begins(&self, i: usize) -> bool {
        match self.b.get(i + 1) {
            Some(b'>') => true,
            Some(c) if letter(*c) => {
                // `<T,>(x: T) => …` and `<T extends X>` are types.
                let end = self.word(i + 1);
                let next = self.white(end);
                self.lang.page() || !(self.b.get(next) == Some(&b',') || self.t[next..].starts_with("extends "))
            }
            _ => false,
        }
    }
    fn close(&mut self, me: usize, inner: Range<usize>, end: usize) -> usize {
        let n = &mut self.out.all[me];
        (n.inner, n.end) = (inner, end);
        end
    }
    fn add(&mut self, n: Node) -> usize {
        let me = self.out.all.len();
        self.out.all[n.up].below.push(me);
        self.out.all.push(n);
        me
    }
    /// The element at this `<`: says where it ends.
    fn element(&mut self, from: usize, up: usize, many: bool) -> usize {
        let mut i = from + 1;
        while self.b.get(i).is_some_and(|c| letter(*c) || matches!(c, b'.' | b':' | b'-')) {
            i += 1
        }
        let name = self.t[from + 1..i].to_string();
        let me = self.add(Node { name: name.clone(), up, many, ..Node::default() });
        let mut shut = false;
        // Types given to a component: `<List<Post> …>`.
        if self.b.get(i) == Some(&b'<') {
            i = self.t[i..].find('>').map_or(self.b.len(), |e| i + e + 1)
        }
        loop {
            i = self.next(i);
            let Some(c) = self.b.get(i).copied() else { break };
            let start = i;
            match c {
                b'>' => {
                    i += 1;
                    break;
                }
                b'/' if self.b.get(i + 1) == Some(&b'>') => {
                    shut = true;
                    i += 2;
                    break;
                }
                b'{' if self.lang != Lang::Vue => {
                    let end = self.plain(i + 1, me, Some(b'}'));
                    let inside = self.t[i + 1..end].trim();
                    let name = if inside.starts_with("...") { "...".into() } else { inside.to_string() };
                    let value = Val::Code(i + 1..end);
                    i = (end + 1).min(self.b.len());
                    self.out.all[me].attrs.push(Attr { name, all: start..i, value })
                }
                _ => {
                    while self.b.get(i).is_some_and(|c| !c.is_ascii_whitespace() && (!matches!(c, b'=' | b'>' | b'{') || *c == b'{' && self.lang == Lang::Vue) && !(*c == b'/' && self.b.get(i + 1) == Some(&b'>'))) {
                        i += 1
                    }
                    if i == start {
                        i += 1;
                        continue;
                    }
                    let mut name = self.t[start..i].to_string();
                    let said = start..i;
                    let after = self.white(i);
                    let mut value = Val::None;
                    if self.b.get(after) == Some(&b'=') {
                        i = self.white(after + 1);
                        value = match self.b.get(i) {
                            Some(q @ (b'"' | b'\'')) if self.lang == Lang::Svelte => {
                                let from = i + 1;
                                let (end, works) = self.mixed(from, *q, me);
                                i = (end + 1).min(self.b.len());
                                let t = self.t[from..end].trim();
                                // `"{x}"` is `{x}`.
                                let alone = works && t.starts_with('{') && super::css::closing(t, 0) == Some(t.len());
                                if alone { Val::Code(from + self.t[from..end].find('{').unwrap_or(0) + 1..from + self.t[from..end].rfind('}').unwrap_or(0)) } else if works { Val::Mixed(from..end) } else { Val::Words(from..end) }
                            }
                            Some(q @ (b'"' | b'\'')) => {
                                let end = self.b[i + 1..].iter().position(|c| c == q).map_or(self.b.len(), |e| i + 1 + e);
                                let at = i + 1..end;
                                i = (end + 1).min(self.b.len());
                                Val::Words(at)
                            }
                            Some(b'`') if self.lang == Lang::Astro => {
                                let at = i;
                                i = self.template(i, me).0;
                                Val::Code(at..i)
                            }
                            Some(b'{') if self.lang != Lang::Vue => {
                                let end = self.plain(i + 1, me, Some(b'}'));
                                let at = i + 1..end;
                                i = (end + 1).min(self.b.len());
                                Val::Code(at)
                            }
                            _ => {
                                let at = i;
                                while self.b.get(i).is_some_and(|c| !c.is_ascii_whitespace() && *c != b'>') {
                                    i += 1
                                }
                                Val::Words(at..i)
                            }
                        }
                    }
                    if self.lang == Lang::Vue {
                        let code = if name == "v-bind" { Some("...") } else { Self::bound(&name) }.map(String::from);
                        if let Some(n) = code {
                            value = match value {
                                Val::Words(at) => Val::Code(at),
                                // `:title` alone is `:title="title"`.
                                _ => Val::Code(said.end - n.len().min(said.len())..said.end),
                            };
                            name = n
                        }
                    }
                    self.out.all[me].attrs.push(Attr { name, all: start..i, value })
                }
            }
        }
        // What an attribute draws is no child of its element's words.
        self.out.all[me].given = std::mem::take(&mut self.out.all[me].below);
        self.out.all[me].open = from..i;
        let low = name.to_ascii_lowercase();
        if shut || self.lang.page() && EMPTY.contains(&name.as_str()) || self.open.len() > DEEP {
            return self.close(me, i..i, i);
        }
        // Beside its page, a file of Vue holds what other tools read, and pages no one reads here.
        let aside = self.lang == Lang::Vue && up == 0 && self.open.is_empty() && (name != "template" || self.out.all[me].attr("lang").is_some_and(|a| !matches!(&a.value, Val::Words(at) if &self.t[at.clone()] == "html")));
        if self.lang.page() && (matches!(low.as_str(), "script" | "style") || aside || self.out.all[me].attr("is:raw").is_some()) {
            let end = self.t[i..].find(&format!("</{name}")).map_or(self.b.len(), |e| i + e);
            let after = self.t[end..].find('>').map_or(self.b.len(), |e| end + e + 1);
            if low == "script" && up == 0 && matches!(self.lang, Lang::Vue | Lang::Svelte) {
                self.script(i..end)
            }
            if aside && !matches!(low.as_str(), "script" | "style") {
                self.out.all[me].kind = Kind::Code;
                self.out.all[me].name = "#other".into()
            }
            return self.close(me, i..end, after);
        }
        self.open.push(name.clone());
        let (inner, end) = self.page(i, me, &name);
        self.open.pop();
        self.close(me, i..inner, end)
    }
    /// What is in an element: where it stops, and where its closing tag does.
    fn page(&mut self, from: usize, up: usize, name: &str) -> (usize, usize) {
        let mut i = from;
        while i < self.b.len() {
            let rest = &self.t[i..];
            if rest.starts_with("<!--") {
                i = rest.find("-->").map_or(self.b.len(), |e| i + e + 3);
                continue;
            }
            if rest.starts_with("<!") {
                i = rest.find('>').map_or(self.b.len(), |e| i + e + 1);
                continue;
            }
            if let Some(after) = rest.strip_prefix("</") {
                let end = rest.find('>').map_or(self.b.len(), |e| i + e + 1);
                let shuts = after.split(['>', ' ', '\n', '\t', '\r']).next().unwrap_or_default();
                if up != 0 && shuts == name {
                    return (i, end);
                }
                // Of one further up: this one had no closing tag.
                if up != 0 && self.open.iter().any(|o| o == shuts) {
                    return (i, i);
                }
                i = end;
                continue;
            }
            if self.b[i] == b'<' && self.begins(i) {
                let low = self.t[i + 1..self.word(i + 1)].to_ascii_lowercase();
                let ends = match name {
                    "p" => matches!(low.as_str(), "p" | "div" | "ul" | "ol" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "section" | "table" | "form" | "article"),
                    "li" => low == "li",
                    _ => false,
                };
                if ends && self.lang == Lang::Astro {
                    return (i, i);
                }
                i = self.element(i, up, false);
                continue;
            }
            if self.lang == Lang::Svelte && rest.starts_with("{/") || self.lang == Lang::Svelte && rest.starts_with("{:") {
                if self.blocks > 0 {
                    return (i, i);
                }
                i = rest.find('}').map_or(self.b.len(), |e| i + e + 1);
                continue;
            }
            if self.lang == Lang::Svelte && (rest.starts_with("{#") || rest.starts_with("{@")) {
                i = self.block(i, up);
                continue;
            }
            let two = self.lang == Lang::Vue;
            if if two { rest.starts_with("{{") } else { self.b[i] == b'{' } {
                let me = self.add(Node { kind: Kind::Code, up, ..Node::default() });
                let from = i + 1 + two as usize;
                let end = self.plain(from, me, Some(b'}'));
                let after = (end + 1 + (two && self.b.get(end + 1) == Some(&b'}')) as usize).min(self.b.len());
                self.out.all[me].open = i..from;
                i = self.close(me, from..end, after);
                continue;
            }
            let end = (i + 1..self.b.len()).find(|e| self.b[*e] == b'<' || self.b[*e] == b'{' && (!two || self.b.get(e + 1) == Some(&b'{'))).unwrap_or(self.b.len());
            self.add(Node { kind: Kind::Words, open: i..i, inner: i..end, end, up, ..Node::default() });
            i = end
        }
        (self.b.len(), self.b.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each element with its place, and what it says when it only says words.
    fn seen(text: &str, lang: Lang) -> Vec<String> {
        let c = Code::read(text, lang);
        (1..c.all.len())
            .filter(|n| c.all[*n].kind == Kind::Element)
            .map(|n| {
                let e = &c.all[n];
                assert_eq!(c.find(&c.at(n)), Some(n));
                let says = if e.below.iter().all(|b| c.all[*b].kind == Kind::Words) { text[e.inner.clone()].trim() } else { "…" };
                format!("{} {}{}{} {says}", c.at(n), e.name, if e.many { "*" } else { "" }, if e.maybe { "?" } else { "" }).trim().into()
            })
            .collect()
    }

    #[test]
    fn a_page_of_astro_is_read() {
        let text = r#"---
// It's a comment with a quote, and a <b>tag</b>
import Card, { type Kind, wide as large } from '../components/Card.astro';
import * as all from "x"
interface Props { title: string; sort?: 'a' | 'b' }
const { title = 'None', ...rest } = Astro.props;
const items = [{ label: 'One', to: "/1" }, { label: `Two`, to: `/${2}` }];
export const SITE: string = 'It\'s ours';
const re = /<\/?a'"[/]>/g, half = 4 / 2;
---
<!doctype html>
<Layout title="A > B" {title} {...rest} client:load>
  <!-- <h1>No</h1> -->
  <h1 class:list={['a', { b: title }]}>Hello, {title}!</h1>
  <p>One <b>two</b>
  <p>Three
  <ul>{items.map((i) => <li><a href={i.to}>{i.label}</a></li>)}</ul>
  {title && <em>Yes</em>}
  {title ? (<i>A</i>) : <u>B</u>}
  <img src="a.png"><br/>
  <Card.Head title='x'><>In</></Card.Head>
</Layout>
<style>h1 > a { color: red }</style>
<script>if (a < b) { "</p>" }</script>
"#;
        assert_eq!(
            seen(text, Lang::Astro),
            ["0 Layout …", "0.0 h1 …", "0.1 p …", "0.1.0 b two", "0.2 p Three", "0.3 ul …", "0.3.0 li* …", "0.3.0.0 a …", "0.4 em? Yes", "0.5 i? A", "0.6 u? B", "0.7 img", "0.8 br", "0.9 Card.Head …", "0.9.0  In", "1 style h1 > a { color: red }", "2 script if (a < b) { \"</p>\" }"]
        );
        let c = Code::read(text, Lang::Astro);
        let said: Vec<(&str, &str)> = c.said.iter().map(|s| (s.name.as_str(), s.value.as_str())).collect();
        for want in [("title", "None"), ("items.0.label", "One"), ("items.0.to", "/1"), ("items.1.label", "Two"), ("SITE", "It's ours")] {
            assert!(said.contains(&want), "{want:?} {said:?}")
        }
        assert!(!said.iter().any(|s| s.0 == "items.1.to"));
        let names: Vec<(&str, &str, &str)> = c.imports.iter().map(|i| (i.name.as_str(), i.of.as_str(), &text[i.from.clone()])).collect();
        assert_eq!(names, [("Card", "default", "../components/Card.astro"), ("Kind", "Kind", "../components/Card.astro"), ("large", "wide", "../components/Card.astro"), ("all", "*", "x")]);
        let l = &c.all[c.find("0").unwrap()];
        assert_eq!(l.attrs.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), ["title", "title", "...", "client:load"]);
        assert_eq!(l.attrs[0].value, Val::Words(text.find("A > B").map(|i| i..i + 5).unwrap()));
    }
    #[test]
    fn a_component_of_react_is_read() {
        let text = r#""use client"
import React from "react";
const wide = <T,>(x: T) => x;
type A<T extends object> = Map<string, T>;
const steps: Step[] = [
  { title: "Plan", icon: <Star className="w-4" /> },
  { title: "Ship" }
];
export default function Hero({ name = "you" }: Props) {
  const [open, set] = useState<boolean>(false);
  if (a < b && c > d) return null;
  return (
    <section className={cn("p-4", open && "p-8")} onClick={() => { set(a < 1) }}>
      <h1>Don't stop, {name}</h1>
      {steps.map((s, i) => (
        <article key={i}>{s.icon}<h3>{s.title}</h3></article>
      ))}
      {open ? <p>Yes &amp; no</p> : null}
      <Button<Kind> size="lg">Go{" "}now</Button>
    </section>
  );
}
"#;
        assert_eq!(seen(text, Lang::Jsx), ["0 Star", "1 section …", "1.0 h1 …", "1.1 article* …", "1.1.0 h3 …", "1.2 p? Yes &amp; no", "1.3 Button …"]);
        let c = Code::read(text, Lang::Jsx);
        let said: Vec<(&str, &str)> = c.said.iter().map(|s| (s.name.as_str(), s.value.as_str())).collect();
        for want in [("steps.0.title", "Plan"), ("steps.1.title", "Ship"), ("name", "you")] {
            assert!(said.contains(&want), "{want:?} {said:?}")
        }
    }
    #[test]
    fn an_entry_can_name_something_else() {
        let c = Code::read("import a from './a.asset.json'\nconst all = [{ n: 'A', of: a.url, on: true, up: f(b), in: { x: b } }, { of: c, }]\nconst two = [d, e.src]\nconst one = { k: g + 1 }", Lang::Jsx);
        assert_eq!(c.paths.iter().map(|p| p.0.as_str()).collect::<Vec<_>>(), ["all.0.of", "all.0.in.x", "all.1.of", "two.0", "two.1"]);
    }
    #[test]
    fn a_file_of_several_components_is_read() {
        let text = "import * as React from 'react'\nconst About = lazy(() => import('./About'))\nconst look = cva('a', { size: { lg: 'b' } })\nconst Card = React.forwardRef<HTMLDivElement, Props>(({ className, ...props }, ref) => (\n  <div ref={ref} {...props} />\n))\nCard.displayName = 'Card'\nexport const Hero = ({ title }: Props) => <h1>{title}</h1>\nexport default async function Page() {\n  const x = <b>1</b>\n  return <main>{x}</main>\n}\nfunction Tail() { return <p>t</p> }\n";
        let c = Code::read(text, Lang::Jsx);
        assert_eq!(c.makes.iter().map(|m| m.0.as_str()).collect::<Vec<_>>(), ["About", "look", "Card", "Hero", "Page", "Tail"]);
        assert_eq!(c.main, "Page");
        assert_eq!(c.imports.iter().map(|i| (i.name.as_str(), &text[i.from.clone()])).collect::<Vec<_>>(), [("*", "react"), ("About", "./About")].map(|x| if x.0 == "*" { ("React", x.1) } else { x }));
        assert_eq!(["Card", "Hero", "Page", "Tail"].map(|m| c.tops(m).iter().map(|n| c.all[*n].name.as_str()).collect::<Vec<_>>().join(" ")), ["div", "h1", "b main", "p"]);
        assert_eq!((c.maker(c.tops("Hero")[0]), c.maker(c.tops("Tail")[0])), ("Hero", "Tail"));
        let c = Code::read("const a: Record<string, (x: string) => void> = { b: 'c' }\nlet d: { e: string }[] = [{ e: 'f' }, 'g']\nconst x = y ? z : 'w'", Lang::Jsx);
        assert_eq!(c.said.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["a.b", "d.0.e", "d.1", "x"]);
        assert_eq!(c.rows.iter().map(|r| r.0.as_str()).collect::<Vec<_>>(), ["d.0", "d.1"]);
        for (t, main) in [("const A = () => <p/>\nexport default A", "A"), ("const A = 1;\nexport default A;\n", "A"), ("export default () => <p/>", "default"), ("export default function () { return <p/> }", "default"), ("export default memo(A)", "default")] {
            assert_eq!(Code::read(t, Lang::Jsx).main, main, "{t}")
        }
        for t in ["const A = () => <p/>\nexport default memo(A)", "function A() { return <p/> }\nconst B = observer(A)\nexport default B", "function A() { return <p/> }\nexport { A as default }"] {
            assert_eq!(Code::read(t, Lang::Jsx).drawer(t, "default"), "A", "{t}")
        }
    }
    #[test]
    fn a_list_of_data_is_read() {
        let c = Code::read(r#"{ "title": "A \"b\"", "in": { "n": 1, "rows": ["x", "\u00e9\ud83d\ude80"] } }"#, Lang::Plain);
        assert_eq!(c.said.iter().map(|s| (s.name.as_str(), s.value.as_str())).collect::<Vec<_>>(), [("title", "A \"b\""), ("in.rows.0", "x"), ("in.rows.1", "é🚀")]);
    }
    #[test]
    fn a_component_of_vue_is_read() {
        let text = r#"<script setup lang="ts">
import PersonCard from './PersonCard.vue'
const label = ref<string>('More'), n = 1 < 2
const tabs = ref([{ label: "Today's" }, { label: 'All' }])
</script>
<template>
  <section :class="{ open }" class="team">
    <!-- <h1>No</h1> -->
    <h2 :title="'T'">{{ title }} { a } b</h2>
    <p v-if="a > b">Yes<br>no</p><p v-else>No</p>
    <li v-for="(t, i) in tabs" :key="i">{{ t.label }}</li>
    <person-card v-for="{ name } of team" v-bind="rest"><template #note="{ x }"><i>N</i></template>In</person-card>
    <template v-if="open"><b>1</b><u>2</u></template>
    <slot name="end">End</slot>
  </section>
</template>
<i18n>{ "a": "<b>" }</i18n>
<style scoped>.a > b { color: red }</style>
"#;
        assert_eq!(
            seen(text, Lang::Vue),
            ["0 script import PersonCard from './PersonCard.vue'\nconst label = ref<string>('More'), n = 1 < 2\nconst tabs = ref([{ label: \"Today's\" }, { label: 'All' }])", "1 section …", "1.0 h2 …", "1.1 p? …", "1.1.0 br", "1.2 p? No", "1.3 li* …", "1.4 person-card* …", "1.4.0 i N", "1.5 b? 1", "1.6 u? 2", "1.7 slot End", "2 style .a > b { color: red }"]
        );
        let c = Code::read(text, Lang::Vue);
        assert_eq!(c.said.iter().map(|s| (s.name.as_str(), s.value.as_str())).collect::<Vec<_>>(), [("label", "More"), ("tabs.0.label", "Today's"), ("tabs.1.label", "All")]);
        assert_eq!(c.rows.iter().map(|r| r.0.as_str()).collect::<Vec<_>>(), ["tabs.0", "tabs.1"]);
        let one = |at: &str| &c.all[c.find(at).unwrap()];
        assert_eq!((one("1.3").list.clone().unwrap(), one("1.4").list.clone().unwrap()), (("tabs".into(), "t".into()), ("team".into(), "{ name }".into())));
        assert!(one("1.4").made() && one("1.4").attr("...").is_some() && !one("1.0").made());
        let title = one("1.0").attr("title").unwrap();
        assert!(matches!(&title.value, Val::Code(at) if &text[at.clone()] == "'T'"));
        let said = &c.all[one("1.0").below[0]];
        assert_eq!((&text[said.all()], &text[said.inner.clone()]), ("{{ title }}", " title "));
        let slot = c.all.iter().find(|n| n.name == "#template" && n.attr("slot").is_some()).unwrap();
        assert!(matches!(&slot.attr("slot").unwrap().value, Val::Words(at) if &text[at.clone()] == "note"));
    }
    #[test]
    fn a_component_of_svelte_is_read() {
        let text = r#"<script>
	let { title = 'None', children } = $props();
	let label = $state('More');
	const steps = [{ name: 'Ask' }, { name: 'Wait' }];
</script>
<svelte:head><meta name="a" /></svelte:head>
<section class="faq {big ? 'big' : "x"}" class:open {title} {...rest}>
	{#if a > b}<p>Yes</p>{:else if c}<p>{'}'}</p>{:else}No{/if}
	{#each steps as { name }, i (name)}<li>{name}</li>{:else}<em>None</em>{/each}
	<Item q="{q}"><b>x</b>{#snippet foot(x)}<i>F</i>{/snippet}</Item>
	{#each ['a', 'b'] as l}<u>{l}</u>{/each}
	{@const z = 2}{@html z}{@render foot?.(1)}{@render children()}
</section>
<style>a { color: red }</style>
"#;
        assert_eq!(
            seen(text, Lang::Svelte)[1..],
            ["1 svelte:head …", "1.0 meta", "2 section …", "2.0 p? Yes", "2.1 p? …", "2.2 li* …", "2.3 em? None", "2.4 Item …", "2.4.0 b x", "2.4.1 i* F", "2.5 u* …", "2.6 slot", "2.7 slot", "3 style a { color: red }"]
        );
        let c = Code::read(text, Lang::Svelte);
        assert_eq!(c.said.iter().map(|s| (s.name.as_str(), s.value.as_str())).collect::<Vec<_>>(), [("title", "None"), ("label", "More"), ("steps.0.name", "Ask"), ("steps.1.name", "Wait"), ("2/list.0", "a"), ("2/list.1", "b")]);
        let one = |at: &str| &c.all[c.find(at).unwrap()];
        assert_eq!(one("2").attrs.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), ["class", "class:open", "title", "..."]);
        assert!(matches!(&one("2").attrs[0].value, Val::Mixed(at) if text[at.clone()].ends_with("\"x\"}")));
        assert!(matches!(&one("2.4").attrs[0].value, Val::Code(at) if &text[at.clone()] == "q"));
        assert_eq!(c.all[one("2.2").up].list, Some(("steps".into(), "{ name }".into())));
        assert_eq!((one("2.6").attrs.len(), one("2.7").attrs.len()), (1, 0));
    }
    #[test]
    fn a_list_of_solid_is_read() {
        let c = Code::read("const A = () => <div><For each={days}>{(d) => <p>{d.at}</p>}</For><Show when={x}><b>1</b></Show></div>", Lang::Jsx);
        let one = |at: &str| &c.all[c.find(at).unwrap()];
        assert_eq!((one("0.0.0").many, one("0.1.0").maybe, c.all[one("0.0.0").up].list.clone()), (true, true, Some(("days".into(), "d".into()))));
    }
    #[test]
    fn a_broken_file_ends() {
        for t in ["---", "---\nconst a = '", "<", "<a", "<a b", "<a b=", "<a b=\"", "<a b={", "<p>{", "{`${", "<p>{a.map(", "</p>", "<p></b>", "---\n---\n<é>é</é>", "<A<", "{/", "{'\\", "`\\", "<!--", "<!", "import", "import {", "import { a as", "{#", "{#if", "{#if a}", "{#each a as", "{#each a as b}<p>{:else", "{/if}", "{@", "{@render", "{:else}", "<template><p v-for=\"", "<template>{{", "<template>{{ a }", "<template v-for><p :", "<a b=\"{", "<p>{#if a}</p>{/if}"] {
            for l in [Lang::Astro, Lang::Jsx, Lang::Plain, Lang::Vue, Lang::Svelte] {
                Code::read(t, l);
            }
        }
    }
    #[test]
    fn what_an_attribute_draws_has_a_place_of_its_own() {
        let c = Code::read("export const A = () => <S title={<>Six <i>k</i></>} action={<L>See</L>}><b>x</b></S>;", Lang::Jsx);
        let all: Vec<String> = (1..c.all.len()).filter(|n| c.all[*n].kind == Kind::Element).map(|n| format!("{}:{}", c.all[n].name, c.at(n))).collect();
        assert_eq!(all, ["S:0", ":0.1", "i:0.1.0", "L:0.2", "b:0.0"]);
        assert!((1..c.all.len()).filter(|n| c.all[*n].kind == Kind::Element).all(|n| c.find(&c.at(n)) == Some(n)));
    }
}
