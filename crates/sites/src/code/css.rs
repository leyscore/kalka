// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A style sheet with the place of each of its rules, which one wins for an element at a width, and how to write there
//! so that this element changes and its neighbours do not.
use crate::model::{Size, State};
use std::ops::Range;

/// The widths a phone, a tablet and a computer are looked at with.
pub const WIDTHS: [f64; 3] = [390.0, 834.0, 1440.0];

#[derive(Clone, Debug, PartialEq)]
pub struct Said {
    pub name: String,
    pub value: String,
    pub strong: bool,
    /// Its `;` with it.
    pub at: Range<usize>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Rule {
    /// One for each comma, those of what holds it before them.
    pub of: Vec<String>,
    /// What it is only for: `(min-width: 50em)`; one for each it is in.
    pub only: Vec<String>,
    pub layer: bool,
    /// What a tool reads and no browser: `@theme`.
    pub kind: String,
    /// All of it, and what is between its braces.
    pub at: Range<usize>,
    pub inner: Range<usize>,
    pub said: Vec<Said>,
}

/// Where the next one of these is, words in quotes, in parentheses and in notes left aside.
fn next(t: &str, from: usize, to: usize, of: &[u8]) -> Option<usize> {
    let b = t.as_bytes();
    let (mut i, mut deep) = (from, 0);
    while i < to {
        match b[i] {
            b'/' if b.get(i + 1) == Some(&b'*') => {
                i = t[i + 2..to].find("*/").map_or(to, |e| i + 2 + e + 2);
                continue;
            }
            q @ (b'"' | b'\'') => {
                i += 1;
                while i < to && b[i] != q {
                    i += 1 + (b[i] == b'\\') as usize
                }
            }
            b'(' | b'[' => deep += 1,
            b')' | b']' => deep -= 1,
            c if deep <= 0 && of.contains(&c) => return Some(i),
            _ => {}
        }
        i += 1
    }
    None
}
/// Where what opens here with a brace ends, that brace with it.
pub fn closing(t: &str, from: usize) -> Option<usize> {
    let mut open = 0;
    let mut i = from;
    while let Some(n) = next(t, i, t.len(), b"{}") {
        open += if t.as_bytes()[n] == b'{' { 1 } else { -1 };
        i = n + 1;
        if open == 0 {
            return Some(i);
        }
    }
    None
}
fn bare(t: &str) -> String {
    let mut out = String::new();
    let mut rest = t;
    while let Some((a, b)) = rest.split_once("/*") {
        out += a;
        rest = b.split_once("*/").map_or("", |x| x.1)
    }
    out += rest;
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn commas(t: &str) -> Vec<String> {
    let (mut out, mut at) = (vec![], 0);
    while let Some(i) = next(t, at, t.len(), b",") {
        out.push(t[at..i].trim().to_string());
        at = i + 1
    }
    out.push(t[at..].trim().to_string());
    out.retain(|s| !s.is_empty());
    out
}
/// How far the parenthesis that is open goes, from just after it.
pub fn closing_mark(t: &str) -> Option<usize> {
    let (mut open, mut quote) = (1, None);
    for (i, c) in t.char_indices() {
        match c {
            c if quote == Some(c) => quote = None,
            '"' | '\'' if quote.is_none() => quote = Some(c),
            '(' if quote.is_none() => open += 1,
            ')' if quote.is_none() => {
                open -= 1;
                if open == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
    }
    None
}
/// What an attribute `style` says.
pub fn said(t: &str, part: Range<usize>) -> Vec<Said> {
    inside(t, part, &Held { of: vec![], only: vec![], layer: false }, 20, &mut vec![])
}
struct Held {
    of: Vec<String>,
    only: Vec<String>,
    layer: bool,
}
/// The rules of a sheet, or of the part of a file that holds one.
pub fn rules(t: &str, part: Range<usize>) -> Vec<Rule> {
    let mut out = vec![];
    inside(t, part, &Held { of: vec![], only: vec![], layer: false }, 0, &mut out);
    out
}
fn inside(t: &str, part: Range<usize>, held: &Held, deep: usize, out: &mut Vec<Rule>) -> Vec<Said> {
    let (mut i, to, mut said) = (part.start, part.end, vec![]);
    while i < to {
        // What comes first tells which it is.
        let Some(e) = next(t, i, to, b"{;}") else {
            say(t, i..to, &mut said);
            break;
        };
        if t.as_bytes()[e] != b'{' {
            say(t, i..e + 1, &mut said);
            i = e + 1;
            continue;
        }
        let mut lead = i;
        loop {
            let r = &t[lead..e];
            let r2 = r.trim_start();
            lead += r.len() - r2.len();
            match r2.strip_prefix("/*").and_then(|x| x.find("*/")) {
                Some(n) => lead += n + 4,
                None => break,
            }
        }
        let head = bare(&t[lead..e]);
        let (mut j, mut open) = (e + 1, 1);
        while open > 0 {
            let Some(n) = next(t, j, to, b"{}") else {
                j = to + 1;
                break;
            };
            open += if t.as_bytes()[n] == b'{' { 1 } else { -1 };
            j = n + 1
        }
        let (inner, all) = (e + 1..(j - 1).max(e + 1).min(to), lead..j.min(to));
        i = j;
        if deep > 20 {
            continue;
        }
        if let Some(rest) = head.strip_prefix('@') {
            let (word, what) = rest.split_once([' ', '(']).map_or((rest, ""), |(w, _)| (w, rest[w.len()..].trim()));
            let mut h = Held { of: held.of.clone(), only: held.only.clone(), layer: held.layer };
            match word {
                "media" | "container" | "variant" => h.only.push(if word == "media" { what.to_string() } else { format!("{word} {what}") }),
                "layer" => h.layer = true,
                "supports" | "scope" | "starting-style" => {}
                "theme" => {}
                _ => continue,
            }
            let k = out.len();
            if word == "theme" || !held.of.is_empty() {
                out.push(Rule { of: h.of.clone(), only: h.only.clone(), layer: h.layer, kind: if word == "theme" { "theme".into() } else { String::new() }, at: all, inner: inner.clone(), said: vec![] });
                out[k].said = inside(t, inner, &h, deep + 1, out)
            } else {
                inside(t, inner, &h, deep + 1, out);
            }
            continue;
        }
        let own = commas(&head);
        let of: Vec<String> = if held.of.is_empty() {
            own
        } else {
            held.of.iter().flat_map(|up| own.iter().map(move |o| if o.contains('&') { o.replace('&', up) } else { format!("{up} {o}") })).take(64).collect()
        };
        let k = out.len();
        out.push(Rule { of: of.clone(), only: held.only.clone(), layer: held.layer, kind: String::new(), at: all, inner: inner.clone(), said: vec![] });
        out[k].said = inside(t, inner, &Held { of, only: held.only.clone(), layer: held.layer }, deep + 1, out)
    }
    said
}
fn say(t: &str, at: Range<usize>, out: &mut Vec<Said>) {
    let mut start = at.start;
    loop {
        let r = t[start..at.end].trim_start();
        start = at.end - r.len();
        match r.strip_prefix("/*").and_then(|x| x.find("*/")) {
            Some(n) => start += n + 4,
            None => break,
        }
    }
    let Some((name, value)) = t[start..at.end].trim_end_matches(['}', ';']).split_once(':') else { return };
    let (value, strong) = match bare(value).strip_suffix("!important") {
        Some(v) => (v.trim().to_string(), true),
        None => (bare(value), false),
    };
    let name = name.trim();
    let end = start + t[start..at.end].trim_end_matches('}').trim_end().len();
    if !name.is_empty() && !name.contains(char::is_whitespace) && (!value.is_empty() || name.starts_with("--")) {
        out.push(Said { name: if name.starts_with("--") { name.into() } else { name.to_ascii_lowercase() }, value, strong, at: start..end })
    }
}

/// Whether what it is only for holds at this width. Nothing when it depends on something else.
pub fn holds(only: &[String], wide: f64) -> Option<bool> {
    let mut sure = Some(true);
    for o in only {
        match media(o, wide) {
            Some(false) => return Some(false),
            None => sure = None,
            _ => {}
        }
    }
    sure
}
fn media(o: &str, wide: f64) -> Option<bool> {
    let mut any = Some(false);
    for one in commas(&o.to_ascii_lowercase()) {
        let mut all = Some(true);
        for part in one.split(" and ") {
            let p = part.trim().trim_start_matches('(').trim_end_matches(')').trim();
            let yes = match p {
                "screen" | "all" | "only screen" => Some(true),
                "print" => Some(false),
                p if p.starts_with("prefers-") || p.contains("prefers-") => Some(false),
                p if p.starts_with("hover") || p.starts_with("any-hover") || p.starts_with("pointer") => None,
                p => {
                    if let Some((k, v)) = p.split_once(':') {
                        match (k.trim(), pixels(v)) {
                            ("min-width", Some(v)) => Some(wide >= v),
                            ("max-width", Some(v)) => Some(wide <= v),
                            _ => None,
                        }
                    } else {
                        between(p, wide)
                    }
                }
            };
            all = match (all, yes) {
                (Some(false), _) | (_, Some(false)) => Some(false),
                (Some(true), Some(true)) => Some(true),
                _ => None,
            }
        }
        any = match (any, all) {
            (Some(true), _) | (_, Some(true)) => Some(true),
            (None, _) | (_, None) => None,
            _ => Some(false),
        }
    }
    any
}
/// `width >= 50em`, `400px <= width < 700px`.
fn between(p: &str, wide: f64) -> Option<bool> {
    let (mut parts, mut signs, mut at) = (vec![], vec![], 0);
    let b = p.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if matches!(b[i], b'<' | b'>') {
            let e = i + 1 + (b.get(i + 1) == Some(&b'=')) as usize;
            parts.push(p[at..i].trim());
            signs.push(&p[i..e]);
            at = e;
            i = e;
            continue;
        }
        i += 1
    }
    parts.push(p[at..].trim());
    if signs.is_empty() {
        return None;
    }
    let of = |s: &str| if s == "width" { Some(wide) } else { pixels(s) };
    for (i, s) in signs.iter().enumerate() {
        let (a, b) = (of(parts[i])?, of(parts[i + 1])?);
        if !match *s { "<" => a < b, "<=" => a <= b, ">" => a > b, _ => a >= b } {
            return Some(false);
        }
    }
    Some(true)
}
fn pixels(v: &str) -> Option<f64> {
    let v = v.trim();
    for (unit, by) in [("rem", 16.0), ("em", 16.0), ("px", 1.0)] {
        if let Some(n) = v.strip_suffix(unit) {
            return n.trim().parse::<f64>().ok().map(|n| n * by);
        }
    }
    (v == "0").then_some(0.0)
}

/// An element as a selector sees it. What its file does not say is a doubt.
pub trait Seen {
    fn up(&self) -> Option<Box<dyn Seen + '_>>;
    /// The ones before it, the nearest first.
    fn before(&self) -> Vec<Box<dyn Seen + '_>>;
    fn tag(&self) -> &str;
    fn has(&self, class: &str) -> Match;
    fn attr(&self, name: &str) -> Option<Option<String>>;
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Match {
    No,
    Maybe,
    Yes,
}
/// One element of a selector: `a.card:hover`, split in its parts, and what binds it to the one before.
#[derive(Clone, Debug, Default, PartialEq)]
struct Step {
    by: char,
    parts: Vec<String>,
}
fn steps(sel: &str) -> Vec<Step> {
    let b = sel.as_bytes();
    let (mut out, mut now, mut i): (Vec<Step>, _, _) = (vec![], Step { by: ' ', parts: vec![] }, 0);
    let mut by = ' ';
    while i < b.len() {
        let c = b[i];
        if c.is_ascii_whitespace() || matches!(c, b'>' | b'+' | b'~') {
            if !now.parts.is_empty() {
                out.push(std::mem::take(&mut now));
                by = ' '
            }
            if !c.is_ascii_whitespace() {
                by = c as char
            }
            i += 1;
            continue;
        }
        now.by = by;
        let start = i;
        let (mut deep, mut first) = (0, true);
        while i < b.len() {
            match b[i] {
                b'(' | b'[' => deep += 1,
                b')' | b']' => {
                    deep -= 1;
                    if deep == 0 {
                        i += 1;
                        break;
                    }
                }
                b'\\' => i += 1,
                c if deep == 0 && !first && (c.is_ascii_whitespace() || matches!(c, b'>' | b'+' | b'~' | b'.' | b'#' | b'[')) => break,
                b':' if deep == 0 && !first && b[i - 1] != b':' => break,
                _ => {}
            }
            first = false;
            i += 1
        }
        let i2 = i.min(b.len());
        now.parts.push(sel[start..i2].to_string());
        i = i2
    }
    if !now.parts.is_empty() {
        out.push(now)
    }
    // `:global(.dark) .card` says the same without it.
    out.into_iter().flat_map(opened).collect()
}
fn opened(s: Step) -> Vec<Step> {
    let mut plain = Step { by: s.by, parts: vec![] };
    let mut before = vec![];
    for p in s.parts {
        match p.strip_prefix(":global(").and_then(|x| x.strip_suffix(')')) {
            Some(x) => {
                let mut all = steps(x);
                if let Some(last) = all.pop() {
                    before.extend(all);
                    plain.parts.extend(last.parts)
                }
            }
            None => plain.parts.push(p),
        }
    }
    before.push(plain);
    before
}
fn states(p: &str) -> Option<State> {
    match p {
        ":hover" => Some(State::Hover),
        ":focus" | ":focus-visible" => Some(State::Focus),
        ":active" => Some(State::Pressed),
        _ => None,
    }
}
fn unquoted(c: &str) -> String {
    c.replace('\\', "")
}
fn part(e: &dyn Seen, p: &str) -> Match {
    let yes = |b: bool| if b { Match::Yes } else { Match::No };
    match p.as_bytes()[0] {
        b'*' => Match::Yes,
        b'.' => e.has(&unquoted(&p[1..])),
        b'#' => match e.attr("id") {
            None => Match::No,
            Some(None) => Match::Maybe,
            Some(Some(v)) => yes(v == p[1..]),
        },
        b'[' => {
            let inside = p[1..].trim_end_matches(']');
            let (k, v) = inside.split_once('=').map_or((inside, None), |(k, v)| (k, Some(v.trim_matches(['"', '\'']))));
            match (e.attr(k.trim_end_matches(['~', '|', '^', '$', '*'])), v) {
                (None, _) => Match::No,
                (Some(_), None) => Match::Yes,
                (Some(Some(a)), Some(v)) if !k.ends_with(['~', '|', '^', '$', '*']) => yes(a == v),
                _ => Match::Maybe,
            }
        }
        b':' => {
            if p.starts_with("::") || matches!(p, ":before" | ":after") {
                return Match::No;
            }
            for f in [":is(", ":where("] {
                if let Some(x) = p.strip_prefix(f).and_then(|x| x.strip_suffix(')')) {
                    return commas(x).iter().map(|s| whole(e, &steps(s))).max().unwrap_or(Match::No);
                }
            }
            if let Some(x) = p.strip_prefix(":not(").and_then(|x| x.strip_suffix(')')) {
                return match commas(x).iter().map(|s| whole(e, &steps(s))).max() {
                    Some(Match::Yes) => Match::No,
                    Some(Match::Maybe) => Match::Maybe,
                    _ => Match::Yes,
                };
            }
            if p == ":root" { yes(e.tag() == "html") } else { Match::Maybe }
        }
        _ => {
            if e.tag().is_empty() { Match::Maybe } else { yes(e.tag().eq_ignore_ascii_case(p)) }
        }
    }
}
fn whole(e: &dyn Seen, all: &[Step]) -> Match {
    let Some((last, rest)) = all.split_last() else { return Match::Yes };
    let mine = last.parts.iter().map(|p| part(e, p)).min().unwrap_or(Match::Yes);
    if mine == Match::No || rest.is_empty() {
        return mine;
    }
    let over = match last.by {
        '>' => e.up().map_or(Match::Maybe, |u| whole(&*u, rest)),
        '+' => e.before().first().map_or(Match::No, |u| whole(&**u, rest)),
        '~' => e.before().iter().map(|u| whole(&**u, rest)).max().unwrap_or(Match::No),
        _ => {
            fn far(e: &dyn Seen, rest: &[Step]) -> Match {
                match e.up() {
                    // What holds the file is not known here.
                    None => Match::Maybe,
                    Some(u) => {
                        let here = whole(&*u, rest);
                        if here == Match::Yes { here } else { here.max(far(&*u, rest)) }
                    }
                }
            }
            far(e, rest)
        }
    };
    mine.min(over)
}
/// Whether a selector is about this element in this state; `Always` is without any.
pub fn matches(sel: &str, e: &dyn Seen, state: State) -> Match {
    let mut all = steps(sel);
    let mut asked = State::Always;
    for s in &mut all {
        s.parts.retain(|p| {
            let st = states(p);
            if let Some(x) = st {
                asked = x
            }
            st.is_none()
        })
    }
    if asked != state { Match::No } else { whole(e, &all) }
}
/// How strong a selector is: ids, classes, tags.
pub fn weight(sel: &str) -> (usize, usize, usize) {
    let mut w = (0, 0, 0);
    for p in steps(sel).iter().flat_map(|s| &s.parts) {
        match p.as_bytes()[0] {
            b'#' => w.0 += 1,
            b'.' | b'[' => w.1 += 1,
            b'*' => {}
            b':' if p.starts_with("::") => w.2 += 1,
            b':' if p.starts_with(":where(") => {}
            b':' if p.starts_with(":is(") || p.starts_with(":not(") => {
                let x = commas(&p[p.find('(').unwrap_or(0) + 1..p.len() - 1]).iter().map(|s| weight(s)).max().unwrap_or_default();
                w = (w.0 + x.0, w.1 + x.1, w.2 + x.2)
            }
            b':' => w.1 += 1,
            _ => w.2 += 1,
        }
    }
    w
}
/// How many elements a selector names: a scoped sheet adds a sign to each.
pub fn named(sel: &str) -> usize {
    steps(sel).len()
}
/// Whether one of these says the other too: `padding` and `padding-top`.
pub fn over(a: &str, b: &str) -> bool {
    let short = |a: &str, b: &str| {
        b.strip_prefix(a).is_some_and(|r| r.starts_with('-'))
            || match a {
                "inset" => matches!(b, "top" | "right" | "bottom" | "left"),
                "font" => b == "line-height",
                "border-radius" => b.starts_with("border-") && b.ends_with("-radius"),
                "border-width" | "border-color" | "border-style" => b.starts_with("border-") && b.ends_with(&a[6..]),
                "flex-flow" => matches!(b, "flex-direction" | "flex-wrap"),
                "gap" => matches!(b, "row-gap" | "column-gap"),
                "margin-inline" | "padding-inline" => [a.replace("inline", "left"), a.replace("inline", "right")].contains(&b.to_string()),
                "margin-block" | "padding-block" => [a.replace("block", "top"), a.replace("block", "bottom")].contains(&b.to_string()),
                "all" => true,
                _ => false,
            }
    };
    a == b || short(a, b) || short(b, a)
}
/// What a new rule says it is for.
pub fn only(size: Size) -> Option<&'static str> {
    match size {
        Size::All => None,
        Size::Tablet => Some("(min-width: 768px) and (max-width: 1024px)"),
        Size::Phone => Some("(max-width: 767px)"),
    }
}
/// Whether a value stays in its rule.
pub fn sound(name: &str, value: &str) -> bool {
    let good = !name.is_empty() && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-');
    let (mut deep, mut quote) = (0i32, None);
    for c in value.chars() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), '\n' | '\\') => return false,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '(') => deep += 1,
            (None, ')') => deep -= 1,
            (None, '{' | '}' | ';' | '<' | '\\' | '`') => return false,
            _ => {}
        }
        if deep < 0 {
            return false;
        }
    }
    good && deep == 0 && quote.is_none() && !value.contains("/*") && !value.contains("</")
}

#[cfg(test)]
mod tests {
    use super::*;

    struct One<'a>(&'a str, &'a [&'a str], Option<&'a One<'a>>);
    impl Seen for One<'_> {
        fn up(&self) -> Option<Box<dyn Seen + '_>> {
            self.2.map(|u| Box::new(One(u.0, u.1, u.2)) as _)
        }
        fn before(&self) -> Vec<Box<dyn Seen + '_>> {
            vec![]
        }
        fn tag(&self) -> &str {
            self.0
        }
        fn has(&self, c: &str) -> Match {
            if self.1.contains(&c) { Match::Yes } else { Match::No }
        }
        fn attr(&self, _: &str) -> Option<Option<String>> {
            None
        }
    }
    #[test]
    fn a_sheet_is_read_with_the_place_of_all_it_says() {
        let t = "@import 'x';\n/* { */ .a, .b > i { color: red; /* ; */ background: url(\"a;b}\") !important }\n@media (min-width: 50em) { .a { --x:1; &:hover { top: 0 } } }\n@layer base { h1 { margin: 0 } }\n@theme { --color-a: #fff; }\n@keyframes k { from { top: 0 } }";
        let r = rules(t, 0..t.len());
        let of: Vec<(String, usize, bool)> = r.iter().map(|r| (r.of.join("|"), r.only.len(), r.layer)).collect();
        assert_eq!(of, [(".a|.b > i".into(), 0, false), (".a".into(), 1, false), (".a:hover".into(), 1, false), ("h1".into(), 0, true), (String::new(), 0, false)]);
        assert_eq!(&t[r[0].said[0].at.clone()], "color: red;");
        assert_eq!((r[0].said[1].value.as_str(), r[0].said[1].strong), ("url(\"a;b}\")", true));
        assert_eq!((r[1].said[0].name.as_str(), r[2].said[0].value.as_str(), r[4].kind.as_str(), r[4].said[0].value.as_str()), ("--x", "0", "theme", "#fff"));
        // Broken ones end.
        for i in 0..t.len() {
            rules(&t[..i], 0..i);
            rules(&t[i..], 0..t.len() - i);
        }
    }
    #[test]
    fn a_width_tells_what_holds() {
        let at = |m: &str| WIDTHS.map(|w| holds(&[m.to_string()], w));
        assert_eq!(at("(min-width: 50em)"), [Some(false), Some(true), Some(true)]);
        assert_eq!(at("screen and (min-width: 768px) and (max-width: 1024px)"), [Some(false), Some(true), Some(false)]);
        assert_eq!(at("(400px <= width < 60rem)"), [Some(false), Some(true), Some(false)]);
        assert_eq!(at("(hover: hover)"), [None; 3]);
        assert_eq!(at("print, (max-width: 500px)"), [Some(true), Some(false), Some(false)]);
        assert_eq!(at("(prefers-color-scheme: dark)"), [Some(false); 3]);
    }
    #[test]
    fn a_selector_finds_its_elements() {
        let up = One("div", &["card"], None);
        let e = One("a", &["b", "md:x"], Some(&up));
        for (s, st, m) in [
            ("a", State::Always, Match::Yes),
            (".card > a.b", State::Always, Match::Yes),
            (".card a.c", State::Always, Match::No),
            (".far a", State::Always, Match::Maybe),
            ("a:hover", State::Always, Match::No),
            (".card:hover a", State::Hover, Match::Yes),
            ("a::before", State::Always, Match::No),
            ("a:not(.b)", State::Always, Match::No),
            (":is(p, a)", State::Always, Match::Yes),
            ("a:first-child", State::Always, Match::Maybe),
            (":global(.card) a", State::Always, Match::Yes),
            (".md\\:x", State::Always, Match::Yes),
        ] {
            assert_eq!(matches(s, &e, st), m, "{s}")
        }
        assert_eq!((weight("#a .b > i::before"), weight(":where(.a) p:not(.b)")), ((1, 1, 2), (0, 1, 1)));
    }
    #[test]
    fn a_value_cannot_leave_its_rule() {
        for (v, good) in [("red", true), ("url(\"a.png\")", true), ("calc(1px + (2px))", true), ("red; } body {", false), ("</style>", false), ("a)", false), ("\"", false), ("/* ", false)] {
            assert_eq!(sound("color", v), good, "{v}")
        }
        assert!(over("padding", "padding-top") && over("margin-left", "margin-inline") && !over("color", "background-color") && over("border-top-color", "border-color"));
    }
}
