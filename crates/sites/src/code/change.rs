// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a change comes to in the files of a site: the place it is written at, and the code that goes there, as whoever
//! wrote the file would. Nothing is written here.
use super::css;
use super::down::{html as shown_html, marked as said, plain as kept_words};
use super::files::{File, Files, INLINE, ITEM, Sort, escaped, literal, quoted, spliced, yamled};
use super::markup::{Kind, Node, Quote, Said, Val};
use super::seen::Seen;
use super::style::{self, Edits, Look, Splice};
use super::wind;
use crate::model::{Cannot, Dress, Edit, New, Origin, Picture, Side, Size, State, Style, Value, What};
use crate::tree::{Tree, attributes};
use crate::{one_line, plain};
use std::ops::Range;

/// What a page of a site is changed with.
pub struct Site<'a> {
    pub files: &'a Files,
    pub seen: &'a Seen,
}
/// A field, or an element: `src/consts.ts` and `SITE_TITLE`, `src/pages/index.astro` and `0.1`.
#[derive(Clone, Copy, Debug)]
pub enum On<'a> {
    Field(&'a str),
    Piece(&'a str),
}

/// Where a link may go: never to code.
fn goes(link: &str) -> bool {
    let l: String = link.chars().filter(|c| !c.is_whitespace() && !c.is_control()).collect::<String>().to_lowercase();
    !["javascript:", "vbscript:", "data:"].iter().any(|b| l.starts_with(b))
}
fn one(name: &str, s: Splice) -> Edits {
    [(name.to_string(), vec![s])].into()
}
/// Whether an address is one of a file beside the code: `./a.png`, `@/a.png`, `@assets/a.png`.
pub fn near_code(old: &str) -> bool {
    old.starts_with(['.', '@', '~']) || old.starts_with("src/")
}
/// An address of the site as its files say it: a file of `public/`, or one beside the code.
pub fn address(files: &Files, file: &str, there: &str, old: &str) -> Result<String, Cannot> {
    let beside = near_code(old);
    // Where the site is in the project: `client/`, for some.
    let root = files.root.as_str();
    let (file, there) = file.strip_prefix(root).zip(there.strip_prefix(root)).unwrap_or((file, there));
    match (there.strip_prefix("public/"), beside) {
        (Some(p), false) => Ok(format!("/{p}")),
        _ if there.contains("://") && !beside => Ok(there.into()),
        _ if there.starts_with("src/") && beside => {
            let (from, to): (Vec<&str>, Vec<&str>) = (file.split('/').collect(), there.split('/').collect());
            let from = &from[..from.len() - 1];
            let same = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
            let up = "../".repeat(from.len() - same);
            Ok(format!("{}{}", if up.is_empty() { "./" } else { &up }, to[same..].join("/")))
        }
        _ => Err(Cannot::Value),
    }
}

/// The words of a field as its file holds them, and what kind of field it is.
pub fn value(files: &Files, file: &str, name: &str) -> Option<(Value, bool)> {
    let f = files.all.get(file)?;
    if f.sort == Sort::Entry && name == "body" {
        return Some((Value::Rich(super::down::joined(&super::down::parts(&f.text, f.entry.body, file.ends_with(".mdx")).0)), false));
    }
    if let Some(s) = f.said().find(|s| s.name == name) {
        return Some((kind(s), s.quote == Quote::Block && !block(&f.text, s)));
    }
    if let Some(i) = name.strip_suffix("/from").and_then(|n| f.code.imports.iter().find(|i| i.name == n)) {
        return Some((Value::Picture(Some(picture(&f.text[i.from.clone()]))), false));
    }
    let (at, name) = name.rsplit_once('/')?;
    let n = f.code.find(at)?;
    if name == "words" {
        return Some((Value::Rich(f.spoken(n)?.1), false));
    }
    let v = f.given(&f.code.all[n], name)?;
    Some((guess(name, &v), false))
}
pub fn picture(address: &str) -> crate::model::There {
    crate::model::There { address: address.into(), ..crate::model::There::default() }
}
/// Several lines of words, which another several can replace.
fn block(text: &str, s: &Said) -> bool {
    text[s.at.clone()].starts_with(['|', '>'])
}
fn is_picture(v: &str) -> bool {
    let low = v.split(['?', '#']).next().unwrap_or("").to_ascii_lowercase();
    !v.contains('\n') && low.contains('/') && [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".svg"].iter().any(|e| low.ends_with(e))
}
fn guess(name: &str, v: &str) -> Value {
    let last = name.rsplit(['.', '/']).find(|p| !p.bytes().all(|b| b.is_ascii_digit())).unwrap_or(name).to_ascii_lowercase();
    if is_picture(v) {
        Value::Picture(Some(picture(v)))
    } else if v.starts_with('#') && matches!(v.len(), 4 | 5 | 7 | 9) && v[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
        Value::Color(v.into())
    } else if ["href", "url", "link", "to", "path"].iter().any(|k| last == *k || last.ends_with(k) && k.len() > 2) || v.starts_with("https://") && !v.contains(' ') {
        Value::Link(v.into())
    } else {
        Value::Text(v.into())
    }
}
/// What a line of settings holds: without quotes, a number is one, and so is a day.
fn kind(s: &Said) -> Value {
    let v = s.value.as_str();
    if s.quote == Quote::Bare {
        if v == "true" || v == "false" {
            return Value::Yes(v == "true");
        }
        if let Ok(n) = v.parse::<f64>()
            && n.is_finite() && !v.starts_with('+') && (v == "0" || !v.trim_start_matches('-').starts_with('0') || v.contains("0.")) {
                return Value::Number(Some(n));
            }
        let d = v.as_bytes();
        let day = d.len() >= 10 && d[..10].iter().enumerate().all(|(i, b)| if i == 4 || i == 7 { *b == b'-' } else { b.is_ascii_digit() });
        if day && d.len() == 10 {
            return Value::Date(v.into());
        }
        if day && d.len() == 19 && matches!(d[10], b' ' | b'T') {
            return Value::Moment(v.replace('T', " "));
        }
    }
    if s.quote == Quote::Block {
        // `|` keeps its lines, `>` makes one of them.
        let mut lines = v.lines();
        let sign = lines.next().unwrap_or_default().trim();
        if sign.starts_with(['|', '>']) {
            let all: Vec<&str> = lines.collect();
            let lead = all.iter().filter(|l| !l.trim().is_empty()).map(|l| l.len() - l.trim_start().len()).min().unwrap_or(0);
            let all: Vec<&str> = all.iter().map(|l| l.get(lead..).unwrap_or("").trim_end()).collect();
            return Value::Text(all.join(if sign.starts_with('|') { "\n" } else { " " }).trim().into());
        }
        return Value::Other(v.into());
    }
    guess(&s.name, v)
}
/// The pieces of a whole text as HTML: what each is, its number in a list, and what says that two are the same.
struct Piece {
    tag: String,
    number: usize,
    /// Its words, its code, the address of its picture.
    inner: String,
    /// The words of a picture, the language of some code.
    more: String,
    kept: Option<usize>,
}
fn same(a: &Piece, b: &Piece) -> bool {
    let words = |t: &str| t.split_whitespace().map(String::from).collect::<Vec<_>>();
    a.tag == b.tag && a.kept == b.kept && (a.kept.is_some() || if a.tag == "pre" { a.inner == b.inner && (a.more == b.more || b.more.is_empty()) } else { a.more == b.more && words(&a.inner) == words(&b.inner) })
}
fn pieces(h: &str) -> Option<Vec<Piece>> {
    let t = Tree::read(h);
    let kept = |n: usize| t.attr(n, super::down::KEPT).and_then(|k| k.parse().ok());
    let mut out = vec![];
    let mut at = 0;
    for n in &t.all[0].below {
        let e = &t.all[*n];
        // Words beside the elements would be lost.
        if !h.get(at..e.open.start)?.trim().is_empty() {
            return None;
        }
        at = e.end;
        let inner = h[e.inner.clone()].trim().to_string();
        let one = |tag: &str, inner: String| Piece { tag: tag.into(), number: 0, inner, more: String::new(), kept: None };
        match e.tag.as_str() {
            _ if kept(*n).is_some() => out.push(Piece { kept: kept(*n), ..one("div", String::new()) }),
            "ul" | "ol" => {
                for (i, l) in e.below.iter().enumerate() {
                    let l = &t.all[*l];
                    if l.tag != "li" {
                        return None;
                    }
                    // Editors put the words of a line in a paragraph.
                    let mut inner = l.inner.clone();
                    if let [p] = l.below[..]
                        && t.all[p].tag == "p"
                    {
                        inner = t.all[p].inner.clone()
                    }
                    out.push(Piece { number: if e.tag == "ol" { i + 1 } else { 0 }, ..one("li", h[inner].trim().into()) })
                }
            }
            "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => out.push(one(&e.tag, inner)),
            "hr" => out.push(one("hr", String::new())),
            "blockquote" => out.push(one("blockquote", inner)),
            "pre" => {
                let code = e.below.first().copied().filter(|c| t.all[*c].tag == "code");
                let said = h[code.map_or(e.inner.clone(), |c| t.all[c].inner.clone())].replace("<br>", "\n");
                if said.contains('<') {
                    return None;
                }
                let more = code.and_then(|c| t.attr(c, "class")).and_then(|c| c.split(' ').find_map(|c| c.strip_prefix("language-").map(String::from))).unwrap_or_default();
                out.push(Piece { more, ..one("pre", super::down::plain(&said)) })
            }
            "figure" | "img" => {
                let i = if e.tag == "img" { *n } else { e.below.iter().copied().find(|i| t.all[*i].tag == "img")? };
                // Words under a picture have no sign of their own.
                if e.tag == "figure" && (e.below.len() > 1 && !h[t.all[e.below[1]].inner.clone()].trim().is_empty()) {
                    return None;
                }
                out.push(Piece { more: t.attr(i, "alt").unwrap_or_default(), ..one("figure", t.attr(i, "src").filter(|s| !s.is_empty())?) })
            }
            "div" => out.push(one("p", inner)),
            _ => return None,
        }
    }
    if out.is_empty() && !h.trim().is_empty() {
        out.push(Piece { tag: "p".into(), number: 0, inner: h.trim().into(), more: String::new(), kept: None })
    } else if !h.get(at..)?.trim().is_empty() {
        return None;
    }
    Some(out)
}
fn marked(p: &Piece, code: bool, kept: &[String]) -> Option<String> {
    if let Some(k) = p.kept {
        return kept.get(k).cloned();
    }
    Some(match p.tag.as_str() {
        "hr" => "---".into(),
        "figure" => format!("![{}]({})", p.more.replace(['\n', '\r'], " ").replace('[', "\\[").replace(']', "\\]"), p.inner.replace(' ', "%20").replace('(', "%28").replace(')', "%29")),
        "pre" => {
            let most = p.inner.lines().map(|l| l.trim_start().bytes().take_while(|b| *b == b'`').count()).max().unwrap_or(0);
            let fence = "`".repeat((most + 1).max(3));
            format!("{fence}{}\n{}\n{fence}", p.more, p.inner.trim_end_matches('\n'))
        }
        "blockquote" => written(&pieces(&p.inner)?, code, kept)?.lines().map(|l| if l.is_empty() { ">".into() } else { format!("> {l}") }).collect::<Vec<_>>().join("\n"),
        tag => line(tag, p.number, &p.inner, code, kept)?,
    })
}
fn written(all: &[Piece], code: bool, kept: &[String]) -> Option<String> {
    let mut out = String::new();
    for (i, b) in all.iter().enumerate() {
        if i > 0 {
            // Two lists of two kinds are not one.
            out += if b.tag == "li" && all[i - 1].tag == "li" && (b.number > 0) == (all[i - 1].number > 0) { "\n" } else { "\n\n" }
        }
        out += &marked(b, code, kept)?
    }
    Some(out)
}
/// The blocks some HTML is made of, each with its tag and its number in a list.
fn blocks(h: &str) -> Option<Vec<(String, usize, String)>> {
    let t = Tree::read(h);
    let mut out = vec![];
    for n in &t.all[0].below {
        let e = &t.all[*n];
        match e.tag.as_str() {
            "ul" | "ol" => {
                for (i, l) in e.below.iter().enumerate() {
                    out.push(("li".to_string(), if e.tag == "ol" { i + 1 } else { 0 }, h[t.all[*l].inner.clone()].trim().to_string()))
                }
            }
            "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => out.push((e.tag.clone(), 0, h[e.inner.clone()].trim().to_string())),
            "div" => out.push(("p".into(), 0, h[e.inner.clone()].trim().to_string())),
            _ => return None,
        }
    }
    if out.is_empty() && !h.trim().is_empty() {
        out.push(("p".into(), 0, h.trim().into()))
    }
    Some(out)
}
fn line(tag: &str, number: usize, html: &str, code: bool, kept: &[String]) -> Option<String> {
    let m = super::down::marked_with(html, code, kept)?;
    Some(match tag.strip_prefix('h').and_then(|n| n.parse::<usize>().ok()) {
        Some(n) => format!("{} {}", "#".repeat(n), m.replace("\\\n", " ").replace('\n', " ")),
        None if tag == "li" && number > 0 => format!("{number}. {m}"),
        None if tag == "li" => format!("- {m}"),
        None => m,
    })
}

impl Site<'_> {
    fn file(&self, name: &str) -> Result<&File, Cannot> {
        self.files.all.get(name).ok_or(Cannot::Unknown)
    }
    /// Another value for a field, wherever its words are.
    pub fn set(&self, file: &str, name: &str, new: &Value) -> Result<Edits, Cannot> {
        let f = self.file(file)?;
        let words = match new {
            Value::Text(t) | Value::Date(t) | Value::Moment(t) | Value::Color(t) => t.clone(),
            Value::Link(l) if goes(l) => l.clone(),
            Value::Link(_) => return Err(Cannot::Value),
            Value::Rich(h) => h.clone(),
            Value::Number(Some(n)) => n.to_string(),
            Value::Yes(y) => y.to_string(),
            Value::Picture(Some(p)) => p.address.clone(),
            Value::Picture(None) | Value::Number(None) => String::new(),
            _ => return Err(Cannot::Kind),
        };
        if words.contains('\0') {
            return Err(Cannot::Value);
        }
        if f.sort == Sort::Entry && name == "body" {
            return Ok(one(file, self.body(file, f, &words)?));
        }
        if let Some(s) = f.said().find(|s| s.name == name) {
            let data = matches!(f.sort, Sort::Entry | Sort::Yaml);
            let text = match (new, s.quote) {
                (Value::Number(_) | Value::Yes(_) | Value::Date(_) | Value::Moment(_), Quote::Bare) => words,
                (_, Quote::Block) if block(&f.text, s) => {
                    let line = f.text[..s.at.start].rfind('\n').map_or(0, |i| i + 1);
                    let lead = f.text[line..].len() - f.text[line..].trim_start_matches([' ', '-']).len();
                    let had = f.text[s.at.clone()].lines().skip(1).find(|l| !l.trim().is_empty()).map_or(lead + 2, |l| l.len() - l.trim_start().len());
                    let lines: Vec<String> = words.lines().map(|l| if l.trim().is_empty() { String::new() } else { " ".repeat(had) + l }).collect();
                    let end = if f.text[s.at.clone()].ends_with('\n') { "\n" } else { "" };
                    format!("{}\n{}{end}", if words.contains('\n') { "|" } else { f.text[s.at.clone()].lines().next().unwrap_or("|").trim() }, lines.join("\n"))
                }
                (_, Quote::Block) => return Err(Cannot::Given),
                (_, q) => if data { yamled(q, &words) } else { quoted(q, &words) }.ok_or(Cannot::Value)?,
            };
            return Ok(one(file, (s.at.clone(), text)));
        }
        if let Some(i) = name.strip_suffix("/from").and_then(|n| f.code.imports.iter().find(|i| i.name == n)) {
            return if words.contains(['\'', '"', '\n', '\\']) { Err(Cannot::Value) } else { Ok(one(file, (i.from.clone(), words))) };
        }
        let (at, attr) = name.rsplit_once('/').ok_or(Cannot::Unknown)?;
        let n = f.code.find(at).ok_or(Cannot::Unknown)?;
        if attr == "words" { self.words(file, n, &words) } else { Ok(one(file, attribute(f, &f.code.all[n], attr, &words)?)) }
    }
    /// The words of a content whole: the lines that did not change stay as they are written.
    fn body(&self, file: &str, f: &File, html: &str) -> Result<Splice, Cannot> {
        let code = file.ends_with(".mdx");
        let (there, kept) = super::down::parts(&f.text, f.entry.body, code);
        let (old, new) = (pieces(&super::down::joined(&there)).unwrap_or_default(), pieces(html).ok_or(Cannot::Value)?);
        if old.len() != there.len() {
            return Err(Cannot::Kind);
        }
        let a = old.iter().zip(&new).take_while(|(b, n)| same(b, n)).count();
        let z = old[a..].iter().rev().zip(new[a..].iter().rev()).take_while(|(b, n)| same(b, n)).count();
        let (gone, more) = (&there[a..old.len() - z], &new[a..new.len() - z]);
        // Code that only changed is still in its language.
        let mut said: Vec<Piece> = vec![];
        for (i, n) in more.iter().enumerate() {
            let lang = old.get(a + i).filter(|o| n.tag == "pre" && o.tag == "pre" && n.more.is_empty()).map_or(n.more.clone(), |o| o.more.clone());
            said.push(Piece { tag: n.tag.clone(), number: n.number, inner: n.inner.clone(), more: lang, kept: n.kept })
        }
        let out = written(&said, code, &kept).ok_or(Cannot::Value)?;
        let begins = |p: &super::down::Part| p.all.start - (f.text[..p.all.start].len() - f.text[..p.all.start].trim_end_matches([' ', '\t']).len());
        Ok(match (gone.first(), gone.last(), more.is_empty()) {
            (Some(x), Some(y), false) => (x.all.start..y.all.end, out),
            (Some(x), Some(y), true) => match there.get(old.len() - z) {
                Some(n) => (begins(x)..begins(n), String::new()),
                None => (begins(x)..y.all.end, String::new()),
            },
            _ if more.is_empty() => (f.text.len()..f.text.len(), String::new()),
            _ => match there.get(a) {
                Some(n) => {
                    // A line more in the list it goes on with.
                    let on = said.last().is_some_and(|l| l.tag == "li" && !n.list.is_empty() && (l.number > 0) == (n.list == "ol"));
                    (n.all.start..n.all.start, out + if on { "\n" } else { "\n\n" })
                }
                None => {
                    let end = f.entry.body + f.text[f.entry.body..].trim_end().len();
                    let on = there.last().is_some_and(|l| !l.list.is_empty() && said.first().is_some_and(|s| s.tag == "li" && (s.number > 0) == (l.list == "ol")));
                    let lead = if there.is_empty() { "\n" } else if on { "\n" } else { "\n\n" };
                    (end..f.text.len(), format!("{lead}{out}\n"))
                }
            },
        })
    }
    fn words(&self, file: &str, n: usize, html: &str) -> Result<Edits, Cannot> {
        let f = self.file(file)?;
        let (at, _) = f.spoken(n).ok_or(Cannot::Kind)?;
        let me = format!("{ITEM}{file}@{}", f.code.at(n));
        let none = vec![];
        let w = Writer { given: self.seen.given.get(&me).unwrap_or(&none), jsx: f.jsx(), file: Some(f), old: std::cell::RefCell::new(inline(f, n)) };
        let new = w.html(html)?;
        Ok(one(file, (at, new)))
    }

    /// What an element becomes. `there` gives where a picture is in the project once it is there.
    pub fn change(&self, file: &str, on: On, what: &What, there: &dyn Fn(&Picture, &str) -> Result<String, Cannot>) -> Result<Edits, Cannot> {
        let f = self.file(file)?;
        let me = match on {
            On::Field(n) => format!("{ITEM}{file}#{n}"),
            On::Piece(n) => format!("{ITEM}{file}@{n}"),
        };
        // Where its link, its picture or what it is of are written: somewhere else, when the code brings them.
        let told = |o: &(String, String), v: Value| self.set(o.0.trim_start_matches(ITEM), &o.1, &v);
        match (what, on) {
            (What::Value(Value::Picture(Some(p))), On::Field(n)) => return self.picture(file, n, &Picture::There(p.clone()), there),
            (What::Value(v), On::Field(n)) => return self.set(file, n, v),
            (What::Words(w), On::Field(n)) => {
                let old = value(self.files, file, n).ok_or(Cannot::Unknown)?.0;
                return self.set(file, n, &crate::model::typed(&old, w).ok_or(Cannot::Kind)?);
            }
            (What::Link(l), _) if self.seen.links.contains_key(&me) => return told(&self.seen.links[&me], Value::Link(l.clone())),
            (What::Link(l), On::Field(n)) if matches!(value(self.files, file, n), Some((Value::Link(_), _))) => return self.set(file, n, &Value::Link(l.clone())),
            (What::Picture { picture, alt }, _) => {
                let (g, name) = match (self.seen.pictures.get(&me), on) {
                    (Some((g, name)), _) => (g.trim_start_matches(ITEM), name.as_str()),
                    (None, On::Field(n)) => (file, n),
                    _ => return Err(Cannot::Kind),
                };
                let mut out = self.picture(g, name, picture, there)?;
                if let (Some(alt), Some(o)) = (alt, self.seen.alts.get(&me)) {
                    for (k, v) in told(o, Value::Text(alt.clone()))? {
                        out.entry(k).or_default().extend(v)
                    }
                } else if let (Some(alt), On::Piece(at)) = (alt, on) {
                    let n = f.code.find(at).ok_or(Cannot::Unknown)?;
                    // One the code works out is left to it.
                    if let Ok(s) = attribute(f, &f.code.all[n], "alt", alt) {
                        out.entry(file.into()).or_default().push(s)
                    }
                }
                return Ok(out);
            }
            (What::Another { edits, or, near, side }, _) => {
                let new = |new: &Vec<New>| match near {
                    Origin::Piece { item, at } => self.change(item.strip_prefix(ITEM).ok_or(Cannot::Unknown)?, On::Piece(at), &What::Add { new: new.clone(), side: *side }, there),
                    _ => Err(Cannot::Locked),
                };
                return self.again(file, on, edits, near, *side, there).or_else(|why| if or.is_empty() { Err(why) } else { new(or).map_err(|_| why) });
            }
            (What::Copy | What::Remove | What::Move { .. }, On::Field(n)) => return self.row(file, f, n, what),
            _ => {}
        }
        let On::Piece(at) = on else { return Err(Cannot::Kind) };
        if matches!(f.sort, Sort::Entry) {
            return self.line(file, f, at, what, there);
        }
        // In the empty middle of a new page.
        if let (true, What::Add { new, .. }) = (at.is_empty(), what) {
            return self.added(file, f, super::fresh::empty(self.files, file).ok_or(Cannot::Unknown)?, new, None, there);
        }
        if let What::Place { part, side } = what {
            return self.placed(file, f, at, part, *side);
        }
        let n = f.code.find(at).ok_or(Cannot::Unknown)?;
        let node = &f.code.all[n];
        match what {
            What::Words(w) => self.words(file, n, w),
            What::Link(l) => {
                if !goes(l) {
                    return Err(Cannot::Value);
                }
                if node.name != "a" {
                    return Err(Cannot::Kind);
                }
                Ok(one(file, attribute(f, node, "href", l)?))
            }
            What::Style { style, size, state, reach } => {
                let shown = self.seen.classes.get(&me).into_iter().flatten().filter_map(|(o, c)| {
                    let (g, at) = o.strip_prefix(ITEM)?.split_once('@')?;
                    Some((g.to_string(), self.files.all.get(g)?.code.find(at)?, c.clone()))
                });
                style::styled(self.files, file, n, &Look { style, size: *size, state: *state, reach: *reach, shown: shown.collect() })
            },
            // One that only gives its look to what it holds goes with it.
            What::Remove | What::Copy | What::Move { .. } if wraps(f, n).is_some() => self.change(file, On::Piece(&f.code.at(wraps(f, n).unwrap_or(n))), what, there),
            What::Remove => {
                let at = free(f, n)?;
                let t = &f.text;
                let last = f.code.all[node.up].below.last() == Some(&n);
                // At the end of a line, React would no longer see the space that was before it.
                if f.jsx() && !last && t[..at.start].ends_with(' ') && margin(t, at.start).is_none() && t[at.end..].starts_with(['\n', '\r']) {
                    return Ok(one(file, (at.start - 1..at.end, "{\" \"}".into())));
                }
                Ok(one(file, gone(t, at)))
            }
            What::Copy => {
                let at = free(f, n)?;
                let code = unnamed(f, n);
                Ok(one(file, (at.end..at.end, beside(&f.text, &at, &code, Side::After))))
            }
            What::Move { near, side } => {
                let (item, to) = near_of(near).ok_or(Cannot::Unknown)?;
                if *item != me[..me.rfind('@').unwrap_or(0)] {
                    return Err(Cannot::Kind);
                }
                let m = f.code.find(to).ok_or(Cannot::Unknown)?;
                let m = wraps(f, m).unwrap_or(m);
                let (from, to) = (free(f, n)?, free(f, m)?);
                if to.start >= from.start && to.end <= from.end {
                    return Err(Cannot::Value);
                }
                // What the code gives it is only known there.
                if scope(f, n) != scope(f, m) && works(f, n) {
                    return Err(Cannot::Kind);
                }
                let p = if *side == Side::Before { to.start } else { to.end };
                let code = beside(&f.text, &to, &f.text[from.clone()], *side);
                Ok([(file.to_string(), vec![gone(&f.text, from), (p..p, code)])].into())
            }
            What::Add { new, side } => self.added(file, f, n, new, Some(*side), there),
            What::Show(to) => self.show(file, f, n, to.as_deref()),
            What::Repeat { .. } => Err(Cannot::Given),
            _ => Err(Cannot::Kind),
        }
    }
    /// One more use of a component of the project.
    fn placed(&self, file: &str, f: &File, at: &str, part: &str, side: Side) -> Result<Edits, Cannot> {
        let (code, mut all) = super::place::placed(self.files, file, part)?;
        all.push(if at.is_empty() {
            let node = &f.code.all[super::fresh::empty(self.files, file).ok_or(Cannot::Unknown)?];
            within(f, node, &code)
        } else {
            let n = f.code.find(at).ok_or(Cannot::Unknown)?;
            // There, one would be as many as the list is long.
            if scope(f, n) != 0 {
                return Err(Cannot::Locked);
            }
            let to = free(f, wraps(f, n).unwrap_or(n))?;
            let p = if side == Side::Before { to.start } else { to.end };
            (p..p, beside(&f.text, &to, &code, side))
        });
        Ok([(file.to_string(), all)].into())
    }
    /// Something new beside an element, or in it when there is no side.
    fn added(&self, file: &str, f: &File, n: usize, new: &[New], side: Option<Side>, there: &dyn Fn(&Picture, &str) -> Result<String, Cannot>) -> Result<Edits, Cannot> {
        let node = &f.code.all[n];
        let to = if side.is_some() { free(f, n)? } else { node.all() };
        let mut m = Made { site: self, file, there, css: vec![], count: 0, base: style::fresh(self.files, "block"), slot: f.given(node, "slot").filter(|_| side.is_some()), f };
        let mut code = String::new();
        for (i, n) in new.iter().enumerate() {
            if i > 0 {
                code.push('\n')
            }
            m.one(n, 0, &mut code)?
        }
        // As the rest of the file is written.
        let step = step(f);
        let as_here = |code: &str| code.lines().map(|l| { let own = l.trim_start_matches('\t'); format!("{}{own}", step.repeat(l.len() - own.len())) }).collect::<Vec<_>>().join("\n");
        let put = |code: &str| match side {
            Some(side) => {
                let p = if side == Side::Before { to.start } else { to.end };
                (p..p, beside(&f.text, &to, code, side))
            }
            None => within(f, node, code),
        };
        code = as_here(&code);
        let mut all = vec![put(&code)];
        if !m.css.is_empty() {
            let (lead, step) = style::lead(f);
            if f.jsx() {
                // Only what an attribute has no way to say is here, and that wins over it.
                let css = m.rules("", "  ", true);
                if css.contains(['`', '\\']) || css.contains("${") {
                    return Err(Cannot::Value);
                }
                code.insert_str(0, &format!("<style>{{`{css}`}}</style>\n"));
                all = vec![put(&code)]
            } else {
                all.push(style::sheet(f, &m.rules(lead, step, false)))
            }
        }
        Ok([(file.to_string(), all)].into())
    }
    /// One more of an element, or of an entry of a list, with its own words and looks: the edits are made where it is
    /// copied from, and only what they give goes in the file.
    fn again(&self, file: &str, on: On, edits: &[Edit], near: &Origin, side: Side, there: &dyn Fn(&Picture, &str) -> Result<String, Cannot>) -> Result<Edits, Cannot> {
        let item = format!("{ITEM}{file}");
        // The whole of it, wherever it went meanwhile.
        let place = |files: &Files, on: &Origin| {
            let f = files.all.get(file).ok_or(Cannot::Unknown)?;
            match on {
                Origin::Piece { at, .. } => {
                    let n = f.code.find(at).ok_or(Cannot::Unknown)?;
                    free(f, wraps(f, n).unwrap_or(n))
                }
                Origin::Field { field, .. } => entry(f, field),
                Origin::Unknown => Err(Cannot::Unknown),
            }
        };
        let me = match on {
            On::Field(n) => Origin::Field { item, field: n.into() },
            On::Piece(n) => Origin::Piece { item, at: n.into() },
        };
        let (mut files, mut seen) = (self.files.clone(), self.seen.clone());
        let mut left = edits.to_vec();
        // Its own name goes on being told with theirs.
        left.push(Edit { on: me, what: What::Copy });
        for i in 0..edits.len() {
            let within = place(&files, &left[edits.len()].on)?;
            let e = left[i].clone();
            let (g, on) = match &e.on {
                Origin::Field { item, field } => (item, On::Field(field)),
                Origin::Piece { item, at } => (item, On::Piece(at)),
                Origin::Unknown => return Err(Cannot::Unknown),
            };
            let all = Site { files: &files, seen: &seen }.change(g.strip_prefix(ITEM).ok_or(Cannot::Unknown)?, on, &e.what, there)?;
            // Written elsewhere, it would change the one it is copied from too.
            if all.iter().any(|(g, s)| g != file || s.iter().any(|s| s.0.start < within.start || s.0.end > within.end)) {
                return Err(Cannot::Shared);
            }
            super::follow::step(&mut files, &mut seen, &e, all, &mut left[i + 1..])?
        }
        let me = &left[edits.len()].on;
        let from = place(&files, me)?;
        let (f, made) = (self.file(file)?, files.all.get(file).ok_or(Cannot::Unknown)?);
        match (me, near) {
            (Origin::Field { field, .. }, Origin::Field { item, field: to }) if item.strip_prefix(ITEM) == Some(file) && field.rsplit_once('.').map(|n| n.0) == to.rsplit_once('.').map(|n| n.0) => Ok(one(file, put(&f.text, &entry(f, to)?, &made.text[from], side))),
            (Origin::Piece { at, .. }, Origin::Piece { item, at: to }) if item.strip_prefix(ITEM) == Some(file) => {
                let (n, m) = (made.code.find(at).ok_or(Cannot::Unknown)?, f.code.find(to).ok_or(Cannot::Unknown)?);
                let (n, m) = (wraps(made, n).unwrap_or(n), wraps(f, m).unwrap_or(m));
                let (to, was) = (free(f, m)?, scope(made, n));
                // What the code gives it is only known there.
                if works(made, n) && made.code.all[was].open.start != f.code.all[scope(f, m)].open.start {
                    return Err(Cannot::Kind);
                }
                let p = if side == Side::Before { to.start } else { to.end };
                Ok(one(file, (p..p, beside(&f.text, &to, &unnamed(made, n), side))))
            }
            _ => Err(Cannot::Kind),
        }
    }
    /// An entry of a list written in the code: what is drawn for each of them is copied, moved and taken away there.
    fn row(&self, file: &str, f: &File, name: &str, what: &What) -> Result<Edits, Cannot> {
        let list = |name: &str| name.rsplit_once('.').map(|n| n.0.to_string());
        let (t, at) = (&f.text, entry(f, name)?);
        // Its sign goes with it, and its line when it was alone there.
        let comma = |at: &Range<usize>| t[at.end..].starts_with(',').then_some(at.end + 1);
        let taken = |at: &Range<usize>| {
            if let Some(end) = comma(at) {
                return match gone(t, at.start..end) {
                    // On the same line as the next: the space between them goes too.
                    s if s.0 == (at.start..end) => (at.start..end + t[end..].len() - t[end..].trim_start_matches(' ').len(), String::new()),
                    s => s,
                };
            }
            // The last one, with no sign after it: the one before it goes.
            let before = t[..at.start].trim_end();
            if before.ends_with(',') { (before.len() - 1..at.end, String::new()) } else { (at.clone(), String::new()) }
        };
        match what {
            What::Copy => Ok(one(file, put(t, &at, &t[at.clone()], Side::After))),
            What::Remove => Ok(one(file, taken(&at))),
            What::Move { near: Origin::Field { item, field }, side } if item.strip_prefix(ITEM) == Some(file) && list(field) == list(name) => {
                let to = entry(f, field)?;
                if to == at {
                    return Err(Cannot::Value);
                }
                Ok([(file.to_string(), vec![taken(&at), put(t, &to, &t[at.clone()], *side)])].into())
            }
            _ => Err(Cannot::Kind),
        }
    }
    fn picture(&self, file: &str, name: &str, p: &Picture, there: &dyn Fn(&Picture, &str) -> Result<String, Cannot>) -> Result<Edits, Cannot> {
        let old = match value(self.files, file, name).ok_or(Cannot::Unknown)?.0 {
            Value::Picture(Some(p)) => p.address,
            Value::Text(t) | Value::Link(t) => t,
            _ => return Err(Cannot::Kind),
        };
        let to = address(self.files, file, &there(p, &old)?, &old)?;
        self.set(file, name, &Value::Picture(Some(picture(&to))))
    }
    /// A paragraph of a content.
    fn line(&self, file: &str, f: &File, at: &str, what: &What, there: &dyn Fn(&Picture, &str) -> Result<String, Cannot>) -> Result<Edits, Cannot> {
        let code = file.ends_with(".mdx");
        let get = |at: &str| at.parse::<usize>().ok().and_then(|i| f.entry.blocks.get(i)).ok_or(Cannot::Unknown);
        let b = get(at)?;
        let whole = |b: &super::down::Block| {
            let t = &f.text[b.all.clone()];
            b.all.start..b.all.start + t.trim_end().len()
        };
        let put = |to: &super::down::Block, side: Side, new: &str, item: bool| {
            let to_all = whole(to);
            // Two lines of a list follow each other; all the rest has an empty line between.
            let gap = if item && to.tag == "li" { "\n" } else { "\n\n" };
            if side == Side::Before { (to_all.start..to_all.start, format!("{new}{gap}")) } else { (to_all.end..to_all.end, format!("{gap}{new}")) }
        };
        let gone = |b: &super::down::Block| {
            let all = whole(b);
            let rest = &f.text[all.end..];
            let end = all.end + if b.tag == "li" { rest.find('\n').map_or(rest.len(), |i| i + 1) } else { rest.len() - rest.trim_start_matches(['\n', '\r']).len() };
            (all.start..end, String::new())
        };
        match what {
            What::Words(w) => {
                b.html.as_ref().ok_or(Cannot::Kind)?;
                let m = said(w.trim(), code).ok_or(Cannot::Value)?;
                let m = if b.tag == "p" || b.tag == "li" { m } else { m.replace("\\\n", " ").replace('\n', " ") };
                if m.trim().is_empty() || shown_html(&m).is_none() {
                    return Err(Cannot::Value);
                }
                Ok(one(file, (b.at.clone(), m)))
            }
            What::Remove => Ok(one(file, gone(b))),
            What::Copy => Ok(one(file, put(b, Side::After, &f.text[whole(b)], b.tag == "li"))),
            What::Move { near, side } => {
                let (item, to) = near_of(near).ok_or(Cannot::Unknown)?;
                if item.strip_prefix(ITEM) != Some(file) {
                    return Err(Cannot::Kind);
                }
                let to = get(to)?;
                if to.all == b.all {
                    return Err(Cannot::Value);
                }
                Ok([(file.to_string(), vec![gone(b), put(to, *side, &f.text[whole(b)], b.tag == "li")])].into())
            }
            What::Add { new, side } => {
                let mut all = vec![];
                for n in new {
                    all.push(match n {
                        // A content has no style of its own: only what it says is put there.
                        New::Words { level, html, .. } => line(&if *level == 0 { "p".into() } else { format!("h{}", level.min(&6)) }, 0, html, code, &[]).ok_or(Cannot::Value)?,
                        New::Picture { picture, alt, .. } => format!("![{}]({})", alt.replace(['[', ']', '\n'], " "), address(self.files, file, &there(picture, "")?, "")?.replace(' ', "%20").replace('(', "%28").replace(')', "%29")),
                        New::Button { html, link, .. } if goes(link) => format!("[{}]({})", plain(html).replace(['[', ']'], ""), link.replace(' ', "%20").replace('(', "%28").replace(')', "%29")),
                        New::Button { .. } => return Err(Cannot::Value),
                        New::Box { .. } | New::Drawing { .. } => return Err(Cannot::Kind),
                    })
                }
                Ok(one(file, put(b, *side, &all.join("\n\n"), false)))
            }
            _ => Err(Cannot::Kind),
        }
    }
    /// The field an element shows, `{post.data.title}`: another one, or words of its own.
    fn show(&self, file: &str, f: &File, n: usize, to: Option<&str>) -> Result<Edits, Cannot> {
        let said = shows(f, n);
        match (to, said) {
            (Some(to), said) => {
                if to.split('.').any(|p| p.is_empty() || !p.chars().all(|c| c.is_alphanumeric() || c == '_')) {
                    return Err(Cannot::Value);
                }
                let (at, lead) = match said {
                    Some((at, x)) => {
                        let lead = self.lead(&x).ok_or(Cannot::Given)?;
                        (at, lead)
                    }
                    None => (f.spoken(n).ok_or(Cannot::Kind)?.0, self.about(f, n).ok_or(Cannot::Kind)?),
                };
                Ok(one(file, (at, if f.sort == Sort::Vue { format!("{{{{ {lead}{to} }}}}") } else { format!("{{{lead}{to}}}") })))
            }
            (None, Some((at, x))) => {
                self.lead(&x).ok_or(Cannot::Given)?;
                // Once for all the entries: they would all say the same.
                if f.code.all[n].many || scope(f, n) != 0 {
                    return Err(Cannot::Given);
                }
                let me = format!("{ITEM}{file}@{}", f.code.at(n));
                let t = Tree::read(&self.seen.html);
                let words = (1..t.all.len()).find(|i| t.attr(*i, crate::model::FROM).as_deref() == Some(&me)).map(|i| escaped(&one_line(t.says(i)))).ok_or(Cannot::Unknown)?;
                Ok(one(file, (at, words)))
            }
            (None, None) => Err(Cannot::Kind),
        }
    }
    /// `post.data.` of `post.data.title`, when that is a field of a content.
    pub fn lead(&self, x: &str) -> Option<String> {
        let i = x.find(".data.")? + 6;
        let name = &x[i..];
        self.files.all.values().any(|f| f.sort == Sort::Entry && f.entry.said.iter().any(|s| s.name == name)).then(|| x[..i].to_string())
    }
    /// How the code near an element calls the content it is about.
    pub fn about(&self, f: &File, n: usize) -> Option<String> {
        let here = scope(f, n);
        f.code.all.iter().enumerate().filter(|(i, c)| c.kind == Kind::Code && c.below.is_empty() && scope(f, *i) == here).find_map(|(_, c)| self.lead(f.text[c.inner.clone()].trim()))
    }
}
/// An entry of a list written in the code.
fn entry(f: &File, name: &str) -> Result<Range<usize>, Cannot> {
    f.code.rows.iter().find(|r| r.0 == name).map(|r| r.1.clone()).ok_or(Cannot::Locked)
}
/// Some code as an entry beside another, with the sign between them.
fn put(t: &str, to: &Range<usize>, code: &str, side: Side) -> Splice {
    let code = beside(t, to, code, side);
    let lead = margin(t, to.start).is_some();
    if side == Side::Before {
        let at = code.trim_end().len();
        (to.start..to.start, if lead { format!("{},{}", &code[..at], &code[at..]) } else { format!("{code}, ") })
    } else {
        // The sign that follows this one follows the new one from then on.
        (to.end..to.end, if lead { format!(",{code}") } else { format!(", {code}") })
    }
}
/// What an element shows when the code brings all of it, and where that is.
pub fn shows(f: &File, n: usize) -> Option<(Range<usize>, String)> {
    let below: Vec<&Node> = f.code.all[n].below.iter().map(|c| &f.code.all[*c]).filter(|c| c.kind != Kind::Words || !f.text[c.inner.clone()].trim().is_empty()).collect();
    let [c] = below.as_slice() else { return None };
    let x = f.text[c.inner.clone()].trim();
    (c.kind == Kind::Code && c.below.is_empty() && literal(x).is_none()).then(|| (c.all(), x.to_string()))
}
fn near_of(o: &Origin) -> Option<(&str, &str)> {
    match o {
        Origin::Piece { item, at } => Some((item, at)),
        _ => None,
    }
}
/// The code an element is drawn by: what it gives a name to is only known in it.
fn scope(f: &File, n: usize) -> usize {
    let mut n = f.code.all[n].up;
    while n != 0 && f.code.all[n].list.is_none() && (f.code.all[n].kind != Kind::Code || f.code.all[n].below.is_empty()) {
        n = f.code.all[n].up
    }
    n
}
fn works(f: &File, n: usize) -> bool {
    let e = &f.code.all[n];
    e.kind == Kind::Code || e.attrs.iter().any(|a| matches!(a.value, Val::Code(_))) || e.below.iter().any(|c| works(f, *c))
}
/// Whether an element can go elsewhere: not one the code decides of, nor the page itself.
pub fn stays(f: &File, n: usize) -> bool {
    let e = &f.code.all[n];
    matches!(e.name.as_str(), "html" | "head" | "body" | "slot" | "Fragment" | "") || held(f, n) || f.sort != Sort::Astro && f.code.holder(n) == 0 && (f.jsx() || f.code.elements(0).iter().filter(|e| !matches!(f.code.all[**e].name.as_str(), "style" | "script")).count() == 1)
}
/// Whether the code draws this element and no other there: it cannot go, nor have another beside it.
fn held(f: &File, n: usize) -> bool {
    let e = &f.code.all[n];
    // `v-if` and `v-else` follow each other, and `v-for` is all its list.
    // An attribute has one value: `action={<a>…</a>}`.
    if e.list.is_some() || f.code.all[e.up].given.contains(&n) || e.attrs.iter().any(|a| matches!(a.name.as_str(), "v-if" | "v-else-if" | "v-else")) {
        return true;
    }
    // A block of Vue or of Svelte holds as many as one wants, but for a list that draws one for each entry.
    let up = &f.code.all[e.up];
    up.kind == Kind::Code && !(up.name.starts_with('#') && f.code.elements(e.up).len() > 1)
}
/// `<Button asChild><a>…</a></Button>` is one element, and cannot be without it nor hold two.
fn wraps(f: &File, n: usize) -> Option<usize> {
    let up = f.code.holder(n);
    (up != 0 && f.code.all[up].attr("asChild").is_some()).then_some(up)
}
fn free(f: &File, n: usize) -> Result<Range<usize>, Cannot> {
    if stays(f, n) { Err(Cannot::Locked) } else { Ok(f.code.all[n].all()) }
}
/// How far in a place of a file is, when nothing is before it on its line.
fn margin(t: &str, at: usize) -> Option<&str> {
    let line = t[..at].rfind('\n').map_or(0, |i| i + 1);
    t[line..at].trim().is_empty().then(|| &t[line..at])
}
fn gone(t: &str, at: Range<usize>) -> Splice {
    let end = at.end + t[at.end..].find('\n').map_or(t.len() - at.end, |i| i + 1);
    match margin(t, at.start) {
        Some(lead) if t[at.end..end].trim().is_empty() => {
            let start = at.start - lead.len();
            // Two empty lines in its place would be one too many.
            let more = if t[..start].ends_with("\n\n") && t[end..].starts_with('\n') { 1 } else { 0 };
            (start..end + more, String::new())
        }
        _ => (at, String::new()),
    }
}
/// Some code on a line of its own beside this one, as far in.
fn beside(t: &str, to: &Range<usize>, code: &str, side: Side) -> String {
    let Some(lead) = margin(t, to.start) else { return code.into() };
    let mut lines = code.lines();
    let first = lines.next().unwrap_or_default();
    let rest: Vec<&str> = lines.collect();
    let was = rest.iter().filter(|l| !l.trim().is_empty()).map(|l| l.len() - l.trim_start().len()).min().unwrap_or(0);
    let mut all = first.to_string();
    for l in rest {
        all.push('\n');
        if !l.trim().is_empty() {
            all += lead;
            all += l.get(was..).unwrap_or(l)
        }
    }
    if side == Side::Before { format!("{all}\n{lead}") } else { format!("\n{lead}{all}") }
}
fn step(f: &File) -> &'static str {
    if !f.text.contains("\n\t") && f.text.contains("\n  ") { "  " } else { "\t" }
}
/// Some code as all an element holds.
fn within(f: &File, node: &Node, code: &str) -> Splice {
    let start = node.open.start;
    let lead = &f.text[f.text[..start].rfind('\n').map_or(0, |i| i + 1)..];
    let lead = &lead[..lead.len() - lead.trim_start().len()];
    let step = step(f);
    let lines: String = code.lines().map(|l| if l.trim().is_empty() { "\n".into() } else { format!("\n{lead}{step}{l}") }).collect();
    (node.inner.clone(), format!("{lines}\n{lead}"))
}
/// The code of an element without the name only one can have.
pub(super) fn unnamed(f: &File, n: usize) -> String {
    fn ids(f: &File, n: usize, from: usize, out: &mut Vec<Splice>) {
        let e = &f.code.all[n];
        if let Some(a) = e.attr("id").filter(|a| matches!(a.value, Val::Words(_))) {
            let lead = f.text[..a.all.start].len() - f.text[..a.all.start].trim_end().len();
            out.push((a.all.start - lead - from..a.all.end - from, String::new()))
        }
        for c in &e.below {
            ids(f, *c, from, out)
        }
    }
    let all = f.code.all[n].all();
    let mut out = vec![];
    ids(f, n, all.start, &mut out);
    spliced(&f.text[all.clone()], out).unwrap_or_else(|| f.text[all].into())
}
/// Another value for an attribute, or one more of them.
pub fn attribute(f: &File, n: &Node, name: &str, new: &str) -> Result<Splice, Cannot> {
    let code = || quoted(Quote::Double, new).ok_or(Cannot::Value);
    let bare = |at: &Range<usize>| !f.text[..at.start].ends_with(['"', '\'']);
    // Vue and Svelte read their attributes as a page does: no code is needed for any word.
    if matches!(f.sort, Sort::Vue | Sort::Svelte) {
        let mut t = new.replace('&', "&amp;").replace('"', "&quot;").replace('\'', "&#39;").replace('<', "&lt;");
        if f.sort == Sort::Svelte {
            t = t.replace('{', "&#123;").replace('}', "&#125;")
        }
        let at = n.open.start + 1 + n.name.len();
        match n.attr(name).map(|a| (&a.value, &a.all)) {
            Some((Val::Words(at), _)) if !bare(at) => return Ok((at.clone(), t)),
            Some((Val::Words(_) | Val::None, all)) => return Ok((all.clone(), format!("{name}=\"{t}\""))),
            Some((Val::Code(at), _)) if f.sort == Sort::Vue => {
                literal(&plain(&f.text[at.clone()])).ok_or(Cannot::Given)?;
                return Ok((at.clone(), quoted(Quote::Single, new).ok_or(Cannot::Value)?.replace('&', "&amp;").replace('"', "&quot;")));
            }
            None if n.attr("...").is_none() => return Ok((at..at, format!(" {name}=\"{t}\""))),
            _ => {}
        }
    }
    let odd = new.contains(['"', '\'', '&', '{', '\n', '\\', '<']);
    match n.attr(name).map(|a| (&a.value, &a.all)) {
        Some((Val::Mixed(_), _)) => Err(Cannot::Given),
        Some((Val::Words(at), _)) if !odd && !bare(at) => Ok((at.clone(), new.into())),
        Some((Val::Words(_) | Val::None, all)) => Ok((all.clone(), if odd { format!("{name}={{{}}}", code()?) } else { format!("{name}=\"{new}\"") })),
        Some((Val::Code(at), _)) => {
            let t = f.text[at.clone()].trim();
            literal(t).ok_or(Cannot::Given)?;
            let q = if t.starts_with('\'') { Quote::Single } else if t.starts_with('"') { Quote::Double } else { Quote::Back };
            Ok((at.clone(), quoted(q, new).ok_or(Cannot::Value)?))
        }
        None => {
            if n.attr("...").is_some() {
                return Err(Cannot::Given);
            }
            let at = n.open.start + 1 + n.name.len();
            Ok((at..at, if odd { format!(" {name}={{{}}}", code()?) } else { format!(" {name}=\"{new}\"") }))
        }
    }
}

/// The marks inside some words: what each says, how it opens, and where it goes when that is written.
struct Mark {
    tag: String,
    says: String,
    /// The element it is in the file.
    node: usize,
    open: String,
    link: Option<String>,
}
fn inline(f: &File, n: usize) -> Vec<Mark> {
    let mut out = vec![];
    for c in &f.code.all[n].below {
        let e = &f.code.all[*c];
        if e.kind == Kind::Element && INLINE.contains(&e.name.as_str()) && e.name != "br" {
            if let Some(w) = f.words(*c) {
                out.push(Mark { tag: e.name.clone(), says: plain(&w), node: *c, open: f.text[e.open.clone()].into(), link: f.given(e, "href") })
            }
            out.extend(inline(f, *c))
        }
    }
    out
}
struct Writer<'a> {
    given: &'a [(String, String)],
    jsx: bool,
    /// Where the old ones are.
    file: Option<&'a File>,
    old: std::cell::RefCell<Vec<Mark>>,
}
impl Writer<'_> {
    fn html(&self, h: &str) -> Result<String, Cannot> {
        let t = Tree::read(h);
        let mut left: Vec<&(String, String)> = self.given.iter().collect();
        let out = self.inside(&t, 0, &mut left)?;
        let out = out.trim();
        if out.is_empty() { Err(Cannot::Value) } else { Ok(out.into()) }
    }
    fn inside(&self, t: &Tree, n: usize, left: &mut Vec<&(String, String)>) -> Result<String, Cannot> {
        let e = &t.all[n];
        let within = if n == 0 { 0..t.html.len() } else { e.inner.clone() };
        let (mut out, mut at) = (String::new(), within.start);
        for c in &e.below {
            let b = &t.all[*c];
            out += &self.text(&t.html[at..b.open.start.max(at)], left);
            at = b.end.max(at);
            out += &self.mark(t, *c, left)?
        }
        out += &self.text(&t.html[at.min(within.end)..within.end], left);
        Ok(out)
    }
    fn mark(&self, t: &Tree, n: usize, left: &mut Vec<&(String, String)>) -> Result<String, Cannot> {
        let tag = t.all[n].tag.as_str();
        if tag == "br" {
            return Ok("<br />".into());
        }
        let says = plain(&t.html[t.all[n].inner.clone()]);
        if says.trim().is_empty() {
            // A picture beside the words: it stays where it is in the file. An empty mark is a space at most.
            return Ok(if INLINE.contains(&tag) && !t.html[t.all[n].inner.clone()].is_empty() { " ".into() } else { String::new() });
        }
        let inside = self.inside(t, n, left)?;
        if !INLINE.contains(&tag) {
            // A line of its own in what one typed.
            return Ok(if matches!(tag, "p" | "div") && t.all[n].open.start > 0 && t.all[t.all[n].up].below.first() != Some(&n) { format!("<br />{inside}") } else { inside });
        }
        let open = &t.html[t.all[n].open.clone()];
        let get = |k: &str| attributes(open).into_iter().find(|a| a.0 == k).map(|a| kept_words(&open[a.1]));
        let link = get("href");
        let mut old = self.old.borrow_mut();
        let i = old.iter().position(|m| m.tag == tag && m.says == says).or_else(|| old.iter().position(|m| m.tag == tag));
        if let Some(m) = i.map(|i| old.remove(i)) {
            let same = link.is_none() || m.link.is_none() || m.link == link;
            let opened = if same {
                m.open
            } else {
                let l = link.unwrap_or_default();
                if !goes(&l) {
                    return Err(Cannot::Value);
                }
                let node = &self.file.ok_or(Cannot::Value)?.code.all[m.node];
                let (at, new) = attribute(self.file.ok_or(Cannot::Value)?, node, "href", &l)?;
                let from = node.open.start;
                spliced(&m.open, vec![(at.start - from..at.end - from, new)]).ok_or(Cannot::Value)?
            };
            return Ok(format!("{opened}{inside}</{tag}>"));
        }
        let mut more = String::new();
        if tag == "a" {
            let l = link.unwrap_or_default();
            if !goes(&l) {
                return Err(Cannot::Value);
            }
            more += &if l.contains(['"', '{', '\\']) { return Err(Cannot::Value) } else { format!(" href=\"{}\"", l.replace('&', "&amp;")) };
            if get("target").as_deref() == Some("_blank") {
                more += " target=\"_blank\" rel=\"noopener\""
            }
        } else if tag == "span" {
            // One that says nothing more is only words.
            let style: Vec<css::Said> = get("style").map(|s| css::said(&s, 0..s.len())).unwrap_or_default();
            let style: Vec<String> = style.iter().filter(|d| css::sound(&d.name, &d.value) && !d.value.contains('"')).map(|d| format!("{}: {}", d.name, d.value)).collect();
            if self.jsx || style.is_empty() {
                return Ok(inside);
            }
            more += &format!(" style=\"{}\"", style.join("; "))
        }
        Ok(format!("<{tag}{more}>{inside}</{tag}>"))
    }
    /// Words as the file holds them. What the code works out stays worked out, unless someone wrote over it.
    fn text(&self, t: &str, left: &mut Vec<&(String, String)>) -> String {
        let t = kept_words(t);
        let (mut out, mut rest) = (String::new(), t.as_str());
        while !rest.is_empty() {
            let next = left.iter().enumerate().find_map(|(k, g)| {
                let i = rest.find(g.0.as_str()).map(|i| (i, g.0.len())).or_else(|| (!g.1.is_empty()).then(|| rest.find(g.1.as_str()).map(|i| (i, g.1.len()))).flatten())?;
                Some((k, i))
            });
            let Some((k, (i, len))) = next else { break };
            out += &spaced(&rest[..i]);
            out += &left[k].0;
            left.drain(..=k);
            rest = &rest[i + len..]
        }
        out + &spaced(rest)
    }
}
fn spaced(t: &str) -> String {
    escaped(t).replace('\u{a0}', "&nbsp;").replace("&#38;", "&amp;")
}

/// A design as code of the site.
struct Made<'a> {
    site: &'a Site<'a>,
    file: &'a str,
    there: &'a dyn Fn(&Picture, &str) -> Result<String, Cannot>,
    css: Vec<(String, Dress)>,
    count: usize,
    base: String,
    slot: Option<String>,
    f: &'a File,
}
impl Made<'_> {
    /// What its classes say. `loud` in a file where the element says some of it itself.
    fn rules(&self, lead: &str, step: &str, loud: bool) -> String {
        let mut out = String::new();
        let end = if loud { " !important;" } else { ";" };
        let mut rule = |c: &str, size: Size, state: State, s: &Style| {
            if s.is_empty() {
                return;
            }
            let (open, shut, more) = css::only(size).map_or_else(Default::default, |o| (format!("{lead}@media {o} {{\n"), format!("{lead}}}\n"), step));
            let said: String = s.iter().map(|(k, v)| format!("{lead}{more}{step}{k}: {v}{end}\n")).collect();
            out += &format!("\n{open}{lead}{more}.{c}{} {{\n{said}{lead}{more}}}\n{shut}", style::sign(state))
        };
        for (c, d) in &self.css {
            rule(c, Size::All, State::Always, &d.base);
            for (size, state, s) in &d.looks {
                rule(c, *size, *state, s)
            }
        }
        out
    }
    fn class(&mut self, style: &Dress, top: bool) -> Result<String, Cannot> {
        let full = |s: &Style| -> Style { s.iter().filter(|s| !s.1.is_empty()).cloned().collect() };
        let mut style = Dress { base: full(&style.base), looks: style.looks.iter().map(|l| (l.0, l.1, full(&l.2))).filter(|l| !l.2.is_empty()).collect() };
        if style.iter().chain(style.looks.iter().flat_map(|l| &l.2)).any(|(k, v)| !css::sound(k, v)) {
            return Err(Cannot::Value);
        }
        let mut out = String::new();
        if !style.is_empty() || !style.looks.is_empty() {
            let mut own = String::new();
            if self.f.jsx() && !self.site.files.tailwind {
                if !style.is_empty() {
                    own = format!(" style={{{{ {} }}}}", style::object_of(self.f, &style)?);
                }
                if style.looks.is_empty() {
                    return Ok(own);
                }
                style.base.clear()
            }
            let name = if self.site.files.tailwind {
                let look = |size: Size, state: State, s: &Style| s.iter().map(|(k, v)| format!("{}{}", wind::lead(size, state), wind::class(k, v))).collect::<Vec<_>>();
                let mut all = look(Size::All, State::Always, &style.base);
                all.extend(style.looks.iter().flat_map(|l| look(l.0, l.1, &l.2)));
                all.join(" ").replace('"', "'")
            } else {
                self.count += 1;
                let c = if self.count == 1 { self.base.clone() } else { format!("{}-{}", self.base, self.count) };
                self.css.push((c.clone(), style));
                c
            };
            out = format!(" {}=\"{name}\"{own}", self.f.word())
        }
        if let (true, Some(s)) = (top, &self.slot) {
            out += &format!(" slot=\"{s}\"")
        }
        Ok(out)
    }
    fn says(&self, html: &str) -> Result<String, Cannot> {
        Writer { given: &[], jsx: self.f.jsx(), file: None, old: std::cell::RefCell::new(vec![]) }.html(html)
    }
    fn one(&mut self, n: &New, deep: usize, out: &mut String) -> Result<(), Cannot> {
        let (lead, top) = ("\t".repeat(deep), deep == 0);
        match n {
            New::Box { style, inner, link, .. } => {
                if !link.is_empty() && (!goes(link) || link.contains(['"', '{', '\\', '\n'])) {
                    return Err(Cannot::Value);
                }
                let (tag, to) = if link.is_empty() { ("div", String::new()) } else { ("a", format!(" href=\"{}\"", link.replace('&', "&amp;"))) };
                *out += &format!("{lead}<{tag}{}{to}>\n", self.class(style, top)?);
                for n in inner {
                    self.one(n, deep + 1, out)?;
                    out.push('\n')
                }
                *out += &format!("{lead}</{tag}>")
            }
            New::Drawing { svg, style } => {
                let c = self.class(style, top)?;
                *out += &format!("{lead}{}", crate::drawing::written(svg, &c, self.f.jsx()).ok_or(Cannot::Value)?)
            }
            New::Words { level, html, style } => {
                let c = self.class(style, top)?;
                let t = Tree::read(html);
                let lists = t.all[0].below.iter().any(|n| matches!(t.all[*n].tag.as_str(), "ul" | "ol"));
                if *level == 0 && lists {
                    *out += &format!("{lead}<div{c}>\n");
                    for (i, (tag, _, h)) in blocks(html).ok_or(Cannot::Value)?.iter().enumerate() {
                        if i > 0 {
                            out.push('\n')
                        }
                        *out += &if tag == "li" { format!("{lead}\t<ul><li>{}</li></ul>", self.says(h)?) } else { format!("{lead}\t<p>{}</p>", self.says(h)?) }
                    }
                    *out = out.replace("</li></ul>\n\t<ul><li>", "</li>\n\t<li>");
                    *out += &format!("\n{lead}</div>");
                    return Ok(());
                }
                let tag = if *level == 0 { "p".into() } else { format!("h{}", level.min(&6)) };
                *out += &format!("{lead}<{tag}{c}>{}</{tag}>", self.says(html)?)
            }
            New::Picture { picture, alt, style } => {
                let c = self.class(style, top)?;
                let src = address(self.site.files, self.file, &(self.there)(picture, "")?, "")?;
                let alt = if matches!(self.f.sort, Sort::Vue | Sort::Svelte) { format!("\"{}\"", alt.replace('&', "&amp;").replace('"', "&quot;").replace('{', "&#123;").replace('<', "&lt;")) } else if alt.contains(['"', '&', '{', '\n', '\\', '<']) { format!("{{{}}}", quoted(Quote::Double, alt).ok_or(Cannot::Value)?) } else { format!("\"{alt}\"") };
                *out += &format!("{lead}<img{c} src=\"{}\" alt={alt} loading=\"lazy\" />", src.replace('"', "%22"))
            }
            New::Button { html, link, style } => {
                if !goes(link) || link.contains(['"', '{', '\\', '\n']) {
                    return Err(Cannot::Value);
                }
                let c = self.class(style, top)?;
                *out += &format!("{lead}<a{c} href=\"{}\">{}</a>", link.replace('&', "&amp;"), self.says(html)?)
            }
        }
        Ok(())
    }
}
/// The same look for a colour everywhere the site uses it: `name` is that of its variable, `nth` which rule says it.
pub fn color(files: &Files, file: &str, nth: usize, value: &str) -> Result<Edits, Cannot> {
    let f = files.all.get(file).ok_or(Cannot::Unknown)?;
    let all = colors(f);
    let (_, _, d) = all.get(nth).ok_or(Cannot::Unknown)?;
    if !css::sound(&d.name, value) || value.trim().is_empty() {
        return Err(Cannot::Value);
    }
    // Whoever reads it puts `hsl(…)` around: only what goes inside is written.
    let value = if inside(&d.value).is_some() { &numbers(value).ok_or(Cannot::Value)? } else { value };
    Ok(one(file, (d.at.clone(), format!("{}: {}{};", d.name, value.trim(), if d.strong { " !important" } else { "" }))))
}
/// The variables of a sheet that hold a font.
pub fn fonts(f: &File) -> Vec<css::Said> {
    variables(f).into_iter().map(|v| v.2).filter(|d| d.name.contains("font") && (d.value.contains(',') || d.value.starts_with(['"', '\'']))).collect()
}
/// The variables of a sheet that hold a colour, with who they are for.
pub fn colors(f: &File) -> Vec<(String, String, css::Said)> {
    variables(f).into_iter().filter(|(_, _, d)| kalka_style::Rgba::parse(&d.value).is_some() || d.value.starts_with("oklch(") || inside(&d.value).is_some()).collect()
}
/// `210 40% 98%`: a colour without its name, as sites made with Tailwind 3 keep theirs. Gives it whole.
pub fn inside(v: &str) -> Option<String> {
    let all: Vec<&str> = v.split([' ', ',']).filter(|p| !p.is_empty()).collect();
    let part = |p: &str| p.strip_suffix('%').and_then(|n| n.parse::<f64>().ok()).is_some();
    let [h, s, l] = all[..] else { return None };
    (h.trim_end_matches("deg").parse::<f64>().is_ok() && part(s) && part(l)).then(|| format!("hsl({h}, {s}, {l})"))
}
/// The same for any colour. One that lets see through has no place there.
fn numbers(value: &str) -> Option<String> {
    if inside(value).is_some() {
        return Some(value.trim().into());
    }
    let c = kalka_style::Rgba::parse(value.trim()).filter(|c| c.a >= 1.0)?;
    let (r, g, b) = (c.r as f64, c.g as f64, c.b as f64);
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let (l, d) = ((max + min) / 2.0, max - min);
    let s = if d == 0.0 { 0.0 } else { d / (1.0 - (2.0 * l - 1.0).abs()) };
    let h = if d == 0.0 { 0.0 } else if max == r { ((g - b) / d).rem_euclid(6.0) } else if max == g { (b - r) / d + 2.0 } else { (r - g) / d + 4.0 } * 60.0;
    let one = |n: f64| ((n * 10.0).round() / 10.0).to_string();
    Some(format!("{} {}% {}%", one(h), one(s * 100.0), one(l * 100.0)))
}
fn variables(f: &File) -> Vec<(String, String, css::Said)> {
    let part: Vec<Range<usize>> = if f.sort == Sort::Style { std::iter::once(0..f.text.len()).collect() } else { f.code.all.iter().filter(|n| n.name == "style").map(|n| n.inner.clone()).collect() };
    let mut out = vec![];
    for p in part {
        for r in css::rules(f.sheet(), p) {
            let root = r.kind == "theme" || r.of.iter().any(|s| s == ":root" || s == "html" || s.starts_with(":root") || s.starts_with(".dark") || s.contains("theme"));
            for d in r.said.iter().filter(|d| root && d.name.starts_with("--")) {
                let of = if r.of.is_empty() || r.of.iter().any(|s| s == ":root" || s == "html") { r.only.join(" ") } else { r.of.join(", ") };
                out.push((d.name.clone(), of, d.clone()))
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Origin, There};

    fn files(all: &[(&str, &str)]) -> Files {
        Files { all: all.iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(), tool: "astro".into(), ..Files::default() }
    }
    const P: &str = "src/pages/a.astro";
    fn after(text: &str, on: On, what: What, given: &[(&str, &str)]) -> Result<String, Cannot> {
        let name = if text.starts_with("---\ntitle") { "src/content/blog/a.md" } else { P };
        let f = files(&[(name, text)]);
        let mut seen = Seen::default();
        if let On::Piece(at) = on {
            seen.given.insert(format!("{ITEM}{name}@{at}"), given.iter().map(|g| (g.0.to_string(), g.1.to_string())).collect());
        }
        let there = |p: &Picture, _: &str| Ok(match p { Picture::There(p) => p.id.clone(), Picture::New { name, .. } => format!("public/{name}") });
        let e = Site { files: &f, seen: &seen }.change(name, on, &what, &there)?;
        Ok(spliced(text, e.into_values().next().unwrap_or_default()).unwrap())
    }
    fn words(t: &str) -> What {
        What::Words(t.into())
    }
    fn near(at: &str, side: Side) -> What {
        What::Move { near: Origin::Piece { item: format!("{ITEM}{P}"), at: at.into() }, side }
    }
    #[test]
    fn a_copy_has_words_of_its_own() {
        let t = "---\nconst L = [\n  { n: 'a', to: '/a' },\n  { n: 'b', to: '/b' }\n];\n---\n<main>\n  <a id=\"x\" href=\"/one\" class=\"k\">One <b>two</b></a>\n  <p>Last</p>\n  <ul>{L.map((l) => <li>{l.n}</li>)}</ul>\n</main>\n";
        let item = format!("{ITEM}{P}");
        let field = |f: &str| Origin::Field { item: item.clone(), field: f.into() };
        let piece = |a: &str| Origin::Piece { item: item.clone(), at: a.into() };
        let own = |near: Origin, side: Side, edits: Vec<Edit>, or: Vec<New>| What::Another { edits, or, near, side };
        let edit = |on: Origin, what: What| Edit { on, what };
        // An entry of a list, with two of its values.
        let two = || vec![edit(field("L.0.n"), words("it's")), edit(field("L.0.to"), What::Link("/c".into()))];
        assert_eq!(after(t, On::Field("L.0"), own(field("L.1"), Side::After, two(), vec![]), &[]), Ok(t.replace("  { n: 'b', to: '/b' }\n", "  { n: 'b', to: '/b' },\n  { n: 'it\\'s', to: '/c' }\n")));
        assert_eq!(after(t, On::Field("L.0"), own(field("L.0"), Side::Before, two(), vec![]), &[]), Ok(t.replace("[\n", "[\n  { n: 'it\\'s', to: '/c' },\n")));
        // An element, without the name only one can have, put further.
        let all = vec![edit(piece("0.0"), words("Three")), edit(piece("0.0"), What::Link("/three".into()))];
        assert_eq!(after(t, On::Piece("0.0"), own(piece("0.1"), Side::After, all.clone(), vec![]), &[]), Ok(t.replace("Last</p>\n", "Last</p>\n  <a href=\"/three\" class=\"k\">Three</a>\n")));
        // What is said elsewhere would change both: it is made anew where one may, and refused in a list.
        let far = vec![edit(field("L.0.n"), words("Z"))];
        assert_eq!(after(t, On::Piece("0.0"), own(piece("0.1"), Side::After, far.clone(), vec![]), &[]), Err(Cannot::Shared));
        let anew = vec![New::Words { level: 0, html: "Z".into(), style: Dress::default() }];
        assert!(after(t, On::Piece("0.0"), own(piece("0.1"), Side::After, far, anew), &[]).unwrap().contains("Last</p>\n  <p>Z</p>"));
        assert_eq!(after(t, On::Field("L.0"), own(field("L.0"), Side::After, all, vec![]), &[]), Err(Cannot::Shared))
    }
    #[test]
    fn words_are_written_as_the_file_has_them() {
        for (was, new, given, to) in [
            ("<p>\n\tHello\n</p>", "Bye & {you} <b>now</b>", vec![], "<p>\n\tBye &amp; &#123;you&#125; <b>now</b>\n</p>"),
            ("<a><Icon /> Work</a>", "<svg><path/></svg> Job", vec![], "<a><Icon /> Job</a>"),
            ("<p>See <a class=\"x\" href={to}>the docs</a> or <a href=\"/b\">b</a>.</p>", "Read <a class=\"x k\" href=\"https://z.z\">the docs</a> and <a href=\"/c\">b</a>!", vec![], "<p>Read <a class=\"x\" href={to}>the docs</a> and <a href=\"/c\">b</a>!</p>"),
            ("<p>&copy; {year} Me</p>", "&copy; 2026 You", vec![("{year}", "2026")], "<p>© {year} You</p>"),
            ("<p>&copy; {year} Me</p>", "Only you", vec![("{year}", "2026")], "<p>Only you</p>"),
            ("<p>a</p>", "one<br>two <i>x</i>", vec![], "<p>one<br />two <i>x</i></p>"),
            ("<p>a</p>", "<span style=\"color: red; x: }\">b</span> <span>c</span>", vec![], "<p><span style=\"color: red\">b</span> c</p>"),
        ] {
            assert_eq!(after(was, On::Piece("0"), words(new), &given).as_deref(), Ok(to), "{was}")
        }
        assert_eq!(after("<p>{x}</p>", On::Piece("0"), words("a"), &[]), Err(Cannot::Kind));
        assert_eq!(after("<p>a</p>", On::Piece("0"), words("<a href=\"java\nscript:x\">b</a>"), &[]), Err(Cannot::Value));
    }
    #[test]
    fn a_field_changes_where_it_is_written() {
        let t = "---\nimport a from '../a.png';\nconst T = 'It';\nconst L = [{ n: \"x\" }];\n---\n<Hero title=\"A\" of={'b'} n={T}>In</Hero><img src={a} alt=\"z\" />";
        for (n, v, to) in [
            ("T", "It's", t.replace("'It'", "'It\\'s'")),
            ("L.0.n", "\"q\"", t.replace("\"x\"", "\"\\\"q\\\"\"")),
            ("0/title", "B", t.replace("\"A\"", "\"B\"")),
            ("0/title", "a \"b\" & c", t.replace("title=\"A\"", "title={\"a \\\"b\\\" & c\"}")),
            ("0/of", "c", t.replace("'b'", "'c'")),
        ] {
            assert_eq!(after(t, On::Field(n), What::Value(Value::Text(v.into())), &[]).as_deref(), Ok(to.as_str()))
        }
        assert_eq!(after(t, On::Field("0/words"), words("Out"), &[]).unwrap(), t.replace(">In<", ">Out<"));
        assert_eq!(after(t, On::Field("0/n"), What::Value(Value::Text("x".into())), &[]), Err(Cannot::Given));
        let p = There { id: "src/assets/b c.png".into(), ..There::default() };
        assert_eq!(after(t, On::Field("a/from"), What::Picture { picture: Picture::There(p), alt: None }, &[]).unwrap(), t.replace("../a.png", "../assets/b c.png"));
    }
    #[test]
    fn an_entry_of_a_list_is_copied_moved_and_taken_away() {
        let to = |at: &str, side| What::Move { near: Origin::Field { item: format!("{ITEM}{P}"), field: at.into() }, side };
        let lines = "---\nconst L = [\n  { n: 'a', p: ['x', 'y'] },\n  {\n    n: 'b',\n  },\n  { n: 'c' }\n];\n---\n";
        for (at, what, want) in [
            ("L.0", What::Copy, "[\n  { n: 'a', p: ['x', 'y'] },\n  { n: 'a', p: ['x', 'y'] },\n  {\n    n: 'b',\n  },\n  { n: 'c' }\n]"),
            ("L.1", What::Copy, "[\n  { n: 'a', p: ['x', 'y'] },\n  {\n    n: 'b',\n  },\n  {\n    n: 'b',\n  },\n  { n: 'c' }\n]"),
            ("L.2", What::Copy, "[\n  { n: 'a', p: ['x', 'y'] },\n  {\n    n: 'b',\n  },\n  { n: 'c' },\n  { n: 'c' }\n]"),
            ("L.1", What::Remove, "[\n  { n: 'a', p: ['x', 'y'] },\n  { n: 'c' }\n]"),
            ("L.2", What::Remove, "[\n  { n: 'a', p: ['x', 'y'] },\n  {\n    n: 'b',\n  }\n]"),
            ("L.2", to("L.0", Side::Before), "[\n  { n: 'c' },\n  { n: 'a', p: ['x', 'y'] },\n  {\n    n: 'b',\n  }\n]"),
            ("L.0", to("L.2", Side::After), "[\n  {\n    n: 'b',\n  },\n  { n: 'c' },\n  { n: 'a', p: ['x', 'y'] }\n]"),
            ("L.0.p.0", What::Remove, "[\n  { n: 'a', p: ['y'] },\n  {\n    n: 'b',\n  },\n  { n: 'c' }\n]"),
            ("L.0.p.1", What::Remove, "[\n  { n: 'a', p: ['x'] },\n  {\n    n: 'b',\n  },\n  { n: 'c' }\n]"),
            ("L.0.p.1", to("L.0.p.0", Side::Before), "[\n  { n: 'a', p: ['y', 'x'] },\n  {\n    n: 'b',\n  },\n  { n: 'c' }\n]"),
        ] {
            assert_eq!(after(lines, On::Field(at), what.clone(), &[]).as_deref(), Ok(format!("---\nconst L = {want};\n---\n").as_str()), "{at} {what:?}")
        }
        assert_eq!(after(lines, On::Field("L.0"), to("L.0.p.0", Side::Before), &[]), Err(Cannot::Kind));
        // What comes after it has another name.
        let (old, new) = (File::read(P, lines.into()).unwrap(), after(lines, On::Field("L.0"), What::Remove, &[]).unwrap());
        let e = Site { files: &files(&[(P, lines)]), seen: &Seen::default() }.change(P, On::Field("L.0"), &What::Remove, &|_, _| Err(Cannot::Kind)).unwrap();
        let n = crate::code::follow::names(P, &old, &File::read(P, new).unwrap(), &e[P], None);
        let of = |f: &str| n.origin(&Origin::Field { item: format!("{ITEM}{P}"), field: f.into() });
        assert_eq!((of("L.1.n"), of("L.0.p.1")), (Origin::Field { item: format!("{ITEM}{P}"), field: "L.0.n".into() }, Origin::Unknown));
    }
    #[test]
    fn what_only_gives_its_look_goes_with_what_it_holds() {
        let t = "<p>\n\t<Button asChild>\n\t\t<a>x</a>\n\t</Button>\n</p>";
        assert_eq!(after(t, On::Piece("0.0.0"), What::Remove, &[]).as_deref(), Ok("<p>\n</p>"));
        assert_eq!(after(t, On::Piece("0.0.0"), What::Copy, &[]).unwrap().matches("asChild").count(), 2);
        let (n, t) = ("a.tsx", "const A = () => (\n  <h1>\n    Set sail <br />\n    <b>now</b>\n  </h1>\n)");
        let e = Site { files: &files(&[(n, t)]), seen: &Seen::default() }.change(n, On::Piece("0.0"), &What::Remove, &|_, _| Err(Cannot::Kind)).unwrap();
        assert_eq!(spliced(t, e[n].clone()).unwrap(), t.replace(" <br />", "{\" \"}"));
    }
    #[test]
    fn a_content_keeps_its_form() {
        let t = "---\ntitle: One\nday: 2026-01-02\nn: 3\non: true\nlong: |\n  a\n  b\ntags: [x, 'y']\n---\n\n# Hi\n\nSome *words*.\n\n- a\n- b\n\n```js\nx\n```\n";
        for (n, v, to) in [
            ("title", Value::Text("A: b".into()), t.replace("One", "\"A: b\"")),
            ("day", Value::Date("2026-02-03".into()), t.replace("2026-01-02", "2026-02-03")),
            ("n", Value::Number(Some(4.5)), t.replace("n: 3", "n: 4.5")),
            ("on", Value::Yes(false), t.replace("on: true", "on: false")),
            ("long", Value::Text("c\nd".into()), t.replace("  a\n  b", "  c\n  d")),
            ("tags.1", Value::Text("it's".into()), t.replace("'y'", "'it''s'")),
        ] {
            assert_eq!(after(t, On::Field(n), What::Value(v), &[]).as_deref(), Ok(to.as_str()), "{n}")
        }
        for (at, w, to) in [
            ("1", words("Other <strong>x</strong>"), t.replace("Some *words*.", "Other **x**")),
            ("2", What::Remove, t.replace("- a\n", "")),
            ("2", What::Copy, t.replace("- a\n", "- a\n- a\n")),
            ("1", What::Remove, t.replace("Some *words*.\n\n", "")),
            ("1", What::Add { new: vec![New::Words { level: 2, html: "T".into(), style: vec![].into() }, New::Picture { picture: Picture::New { name: "p.png".into(), bytes: vec![] }, alt: "z".into(), style: vec![].into() }], side: Side::Before }, t.replace("Some *", "## T\n\n![z](/p.png)\n\nSome *")),
        ] {
            assert_eq!(after(t, On::Piece(at), w, &[]).as_deref(), Ok(to.as_str()), "{at}")
        }
        let b = "---\ntitle: One\n---\n\n# Hi\n\nSome *words*.\n\n- a\n- b\n";
        let whole = |h: &str| after(b, On::Field("body"), What::Value(Value::Rich(h.into())), &[]).unwrap();
        assert_eq!(whole("<h1>Hi</h1><p>Some <em>words</em>.</p><ul><li>a</li><li>c</li></ul>"), b.replace("- b", "- c"));
        assert_eq!(whole("<h1>Hi</h1><ul><li>a</li><li>b</li></ul>"), b.replace("Some *words*.\n\n", ""));
        assert_eq!(whole("<h1>Hi</h1><p>Some <em>words</em>.</p><p>New</p><ul><li>a</li><li>b</li></ul><p>End</p>"), b.replace("Some *words*.\n\n", "Some *words*.\n\nNew\n\n") + "\nEnd\n");
        // All of an article, and what no editor has a word for stays as it is.
        let b = "---\ntitle: One\n---\n\nHi\n\n![a pic](./a.png)\n\n```js\nlet a = 1 < 2;\n```\n\n| a |\n|---|\n\n> Said *so*\n\n---\n\n- a\n- b ~~c~~\n";
        let f = files(&[("a.md", b)]);
        let Some((Value::Rich(h), false)) = value(&f, "a.md", "body") else { panic!() };
        assert_eq!(h, "<p>Hi</p><figure><img src=\"./a.png\" alt=\"a pic\"></figure><pre><code class=\"language-js\">let a = 1 &lt; 2;</code></pre><div data-kalka-kept=\"0\" title=\"| a | |---|\"></div><blockquote><p>Said <em>so</em></p></blockquote><hr><ul><li>a</li><li><span data-kalka-kept=\"1\" title=\"b ~~c~~\"></span></li></ul>");
        let whole = |h: &str| after(b, On::Field("body"), What::Value(Value::Rich(h.into())), &[]).unwrap();
        assert_eq!(whole(&h), b);
        assert_eq!(whole(&h.replace("Hi", "Ho")), b.replace("Hi", "Ho"));
        assert_eq!(whole(&h.replace("<code class=\"language-js\">let a", "<code>let b")), b.replace("let a", "let b"));
        assert_eq!(whole(&h.replace("Said", "Told").replace("<hr>", "")), b.replace("Said", "Told").replace("---\n\n- a", "- a"));
        assert_eq!(whole(&h.replace("<p>Hi</p>", "<p>Hi</p><figure><img src=\"/new one.png\" alt=\"N [1]\"></figure><hr><blockquote><p>A</p><p>B</p></blockquote><pre>x\n```</pre>")), b.replace("Hi\n\n", "Hi\n\n![N \\[1\\]](/new%20one.png)\n\n---\n\n> A\n>\n> B\n\n````\nx\n```\n````\n\n"));
        assert_eq!(whole(&h.replace("<li>a</li>", "<li>a</li><li>new</li>")), b.replace("- a\n", "- a\n- new\n"));
    }
    #[test]
    fn elements_move_with_their_lines() {
        let t = "<div>\n\t<p id=\"a\">A</p>\n\t<section>\n\t\t<b>B</b>\n\t</section>\n\t{all.map((x) => (\n\t\t<i>{x}</i>\n\t))}\n</div>\n";
        for (at, w, to) in [
            ("0.0", What::Remove, Ok(t.replace("\t<p id=\"a\">A</p>\n", ""))),
            ("0.0", What::Copy, Ok(t.replace("A</p>\n", "A</p>\n\t<p>A</p>\n"))),
            ("0.0", near("0.1", Side::After), Ok(t.replace("\t<p id=\"a\">A</p>\n", "").replace("</section>\n", "</section>\n\t<p id=\"a\">A</p>\n"))),
            ("0.1", near("0.0", Side::Before), Ok("<div>\n\t<section>\n\t\t<b>B</b>\n\t</section>\n\t<p id=\"a\">A</p>\n\t{all.map((x) => (\n\t\t<i>{x}</i>\n\t))}\n</div>\n".to_string())),
            ("0.1", near("0.1.0", Side::Before), Err(Cannot::Value)),
            ("0.2", What::Remove, Err(Cannot::Locked)),
        ] {
            assert_eq!(after(t, On::Piece(at), w, &[]), to, "{at}")
        }
        let new = vec![New::Box { name: String::new(), link: String::new(), style: vec![("padding".into(), "4px".into())].into(), inner: vec![New::Words { level: 2, html: "T {x}".into(), style: vec![("color".into(), "red".into())].into() }, New::Button { html: "Go".into(), link: "/a?b&c".into(), style: vec![].into() }] }];
        let got = after(t, On::Piece("0.0"), What::Add { new, side: Side::After }, &[]).unwrap();
        assert_eq!(got, t.replace("A</p>\n", "A</p>\n\t<div class=\"k-block-1\">\n\t\t<h2 class=\"k-block-1-2\">T &#123;x&#125;</h2>\n\t\t<a href=\"/a?b&amp;c\">Go</a>\n\t</div>\n") + "\n<style>\n\t.k-block-1 {\n\t\tpadding: 4px;\n\t}\n\n\t.k-block-1-2 {\n\t\tcolor: red;\n\t}\n</style>\n");
    }
    #[test]
    fn a_colour_of_the_site_is_found() {
        let f = files(&[("src/a.css", ":root {\n  --a: #111;\n  --b: 4px;\n}\n.dark { --a: white; }\n@theme { --color-c: oklch(1 0 0); }")]);
        let all: Vec<(String, String)> = colors(&f.all["src/a.css"]).into_iter().map(|c| (c.0, c.1)).collect();
        assert_eq!(all, [("--a".into(), String::new()), ("--a".into(), ".dark".into()), ("--color-c".into(), String::new())]);
        let e = color(&f, "src/a.css", 0, "red").unwrap();
        assert!(spliced(&f.all["src/a.css"].text, e["src/a.css"].clone()).unwrap().starts_with(":root {\n  --a: red;\n"));
        assert_eq!(color(&f, "src/a.css", 0, "red } a {"), Err(Cannot::Value));
    }
    #[test]
    fn each_language_keeps_its_own_words() {
        let vue = "<script setup>\nconst label = ref('More')\n</script>\n<template>\n  <section>\n    <p v-if=\"a\">Yes {{ n }}</p>\n    <p v-else>No</p>\n    <a :href=\"'/x'\" :title=\"t\">L</a>\n    <Card title=\"A\"><template #note>N</template>In</Card>\n  </section>\n</template>\n";
        let svelte = "<script>\n\tlet label = $state('More');\n</script>\n<section>\n\t{#if a}<p>Yes {n}</p>{:else}<b>No</b>{/if}\n\t<a href=\"/x\" title=\"{t} b\">L</a>\n\t<Card title=\"A\">In</Card>\n</section>\n";
        let field = |v: &str| What::Value(Value::Text(v.into()));
        for (n, t, on, what, given, to) in [
            ("a.vue", vue, On::Piece("1.0"), words("Oui {x} 3 <"), "3", Ok(("Yes {{ n }}", "Oui &#123;x&#125; {{ n }} &lt;"))),
            ("a.vue", vue, On::Piece("1.2"), What::Link("/z\"".into()), "", Ok((":href=\"'/x'\"", ":href=\"'/z&quot;'\""))),
            ("a.vue", vue, On::Field("1.3/title"), field("a \"b\" & {c}"), "", Ok(("title=\"A\"", "title=\"a &quot;b&quot; &amp; {c}\""))),
            ("a.vue", vue, On::Field("1.3/words"), words("Out"), "", Ok((">In<", ">Out<"))),
            ("a.vue", vue, On::Field("label"), field("It's"), "", Ok(("'More'", "'It\\'s'"))),
            ("a.vue", vue, On::Piece("1.0"), What::Remove, "", Err(Cannot::Locked)),
            ("a.vue", vue, On::Piece("1"), What::Copy, "", Err(Cannot::Locked)),
            ("a.svelte", svelte, On::Piece("1.0"), words("Oui {x} 3"), "3", Ok(("Yes {n}", "Oui &#123;x&#125; {n}"))),
            ("a.svelte", svelte, On::Piece("1.2"), What::Link("/z".into()), "", Ok(("href=\"/x\"", "href=\"/z\""))),
            ("a.svelte", svelte, On::Field("1.3/title"), field("a \"b\" & {c}"), "", Ok(("title=\"A\"", "title=\"a &quot;b&quot; &amp; &#123;c&#125;\""))),
            ("a.svelte", svelte, On::Field("label"), field("It's"), "", Ok(("'More'", "'It\\'s'"))),
            ("a.svelte", svelte, On::Piece("1.0"), What::Remove, "", Err(Cannot::Locked)),
            ("a.svelte", svelte, On::Piece("1.3"), What::Remove, "", Ok(("\n\t<Card title=\"A\">In</Card>", ""))),
        ] {
            let mut seen = Seen::default();
            if let On::Piece(at) = on {
                seen.given.insert(format!("{ITEM}{n}@{at}"), vec![(if n == "a.vue" { "{{ n }}" } else { "{n}" }.into(), given.into())]);
            }
            let e = Site { files: &files(&[(n, t)]), seen: &seen }.change(n, on, &what, &|_, _| Err(Cannot::Kind));
            assert_eq!(e.map(|e| spliced(t, e[n].clone()).unwrap()), to.map(|(a, b)| t.replace(a, b)), "{n} {what:?}")
        }
    }
    #[test]
    fn a_field_is_shown_in_the_words_of_each_language() {
        let post = ("src/content/blog/a.md", "---\ntitle: A\nday: B\n---\nx\n");
        for (n, t, to) in [("a.vue", "<template><p>{{ post.data.title }}</p></template>", "{{ post.data.day }}"), ("a.svelte", "<p>{post.data.title}</p>", "{post.data.day}"), ("a.tsx", "const A = () => <p>{post.data.title}</p>", "{post.data.day}")] {
            let e = Site { files: &files(&[(n, t), post]), seen: &Seen::default() }.change(n, On::Piece("0"), &What::Show(Some("day".into())), &|_, _| Err(Cannot::Kind)).unwrap();
            assert!(spliced(t, e[n].clone()).unwrap().contains(&format!("<p>{to}</p>")), "{n}")
        }
    }
}
