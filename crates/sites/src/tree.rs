// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page as its site gives it, read as a tree that remembers where each thing is in it: to say where an element comes
//! from, and write it again with other words and all the rest as it was.
use crate::{one_line, plain};
use std::ops::Range;

pub const EMPTY: &[&str] = &["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"];
/// Whose inside is not markup.
pub const RAW: &[&str] = &["script", "style", "textarea", "title", "noscript", "template"];
pub const BLOCKS: &[&str] = &["p", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "div", "table", "blockquote"];
/// No page is as deep; one that is made to be stays whole, and what is below is not told apart.
pub const DEEP: usize = 400;

#[derive(Debug, Default)]
pub struct Node {
    pub tag: String,
    /// From `<` to after `>`.
    pub open: Range<usize>,
    /// To the end of its closing tag.
    pub end: usize,
    pub inner: Range<usize>,
    pub up: usize,
    pub below: Vec<usize>,
    /// What it says, in the words of the whole page.
    pub says: Range<usize>,
}
pub struct Tree<'a> {
    pub html: &'a str,
    pub all: Vec<Node>,
    pub words: String,
}
impl<'a> Tree<'a> {
    pub fn read(html: &'a str) -> Tree<'a> {
        let mut t = Tree { html, all: vec![Node { inner: 0..html.len(), end: html.len(), ..Node::default() }], words: String::new() };
        let (mut open, mut at) = (vec![0usize], 0);
        let b = html.as_bytes();
        while at < b.len() {
            let Some(lt) = html[at..].find('<').map(|i| at + i) else {
                t.say(&html[at..]);
                break;
            };
            t.say(&html[at..lt]);
            if html[lt..].starts_with("<!--") {
                at = html[lt + 4..].find("-->").map_or(b.len(), |i| lt + 4 + i + 3);
                continue;
            }
            let shuts = b.get(lt + 1) == Some(&b'/');
            let from = lt + 1 + shuts as usize;
            if !b.get(from).is_some_and(u8::is_ascii_alphabetic) {
                if !shuts && !matches!(b.get(from), Some(b'!' | b'?')) {
                    t.say("<");
                    at = lt + 1
                } else {
                    at = html[lt..].find('>').map_or(b.len(), |i| lt + i + 1)
                }
                continue;
            }
            let end = closed(b, from);
            let tag: String = html[from..end].chars().take_while(|c| !c.is_whitespace() && !matches!(c, '>' | '/')).collect::<String>().to_ascii_lowercase();
            at = end;
            // As `plain` reads the words of a setting: these cut no word in two.
            if !matches!(tag.as_str(), "b" | "i" | "em" | "strong" | "span" | "a") {
                t.say(" ")
            }
            if shuts {
                if let Some(i) = open.iter().rposition(|n| *n > 0 && t.all[*n].tag == tag) {
                    for n in open.drain(i..).rev().collect::<Vec<_>>() {
                        t.shut(n, lt, if t.all[n].tag == tag { end } else { lt })
                    }
                }
                continue;
            }
            // A paragraph ends where a block begins, an entry where the next one does.
            let ends: &[&str] = match tag.as_str() {
                "li" => &["li"],
                "option" => &["option"],
                "tr" => &["td", "th", "tr"],
                "td" | "th" => &["td", "th"],
                "dt" | "dd" => &["dt", "dd"],
                "p" | "div" | "ul" | "ol" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "section" | "table" | "form" | "article" => &["p"],
                _ => &[],
            };
            while open.last().is_some_and(|n| ends.contains(&t.all[*n].tag.as_str())) {
                if let Some(n) = open.pop() {
                    t.shut(n, lt, lt)
                }
            }
            let up = open.last().copied().unwrap_or(0);
            let me = t.all.len();
            let from = t.words.len();
            t.all[up].below.push(me);
            t.all.push(Node { tag: tag.clone(), open: lt..end, end, inner: end..end, up, below: vec![], says: from..from });
            if EMPTY.contains(&tag.as_str()) || html[..end].ends_with("/>") {
                continue;
            }
            if RAW.contains(&tag.as_str()) {
                let close = format!("</{tag}");
                let stop = find_low(b, end, close.as_bytes()).unwrap_or(b.len());
                at = html[stop..].find('>').map_or(b.len(), |i| stop + i + 1);
                t.all[me].inner = end..stop;
                t.all[me].end = at;
                continue;
            }
            if open.len() < DEEP {
                open.push(me)
            }
        }
        for n in open.into_iter().skip(1).rev() {
            t.shut(n, html.len(), html.len())
        }
        t.all[0].says = 0..t.words.len();
        t
    }
    fn shut(&mut self, n: usize, inner: usize, end: usize) {
        let from = self.all[n].says.start;
        let to = self.words.len();
        let n = &mut self.all[n];
        (n.inner, n.end, n.says) = (n.open.end..inner, end, from..to)
    }
    /// Words one after the other, with one space between two whatever there was.
    fn say(&mut self, t: &str) {
        let t = if t.contains('&') {
            // The spaces at both ends are those between two boxes.
            let end = |c: Option<char>| if c.is_some_and(char::is_whitespace) { " " } else { "" };
            format!("{}{}{}", end(t.chars().next()), plain(&t.replace('<', "&lt;").replace(char::is_whitespace, " ").replace(' ', "&#32;")), end(t.chars().last()))
        } else {
            t.into()
        };
        for c in t.chars() {
            if !c.is_whitespace() && c != '\u{a0}' {
                self.words.push(c)
            } else if !self.words.ends_with(' ') {
                self.words.push(' ')
            }
        }
    }
    pub fn says(&self, n: usize) -> &str {
        self.words[self.all[n].says.clone()].trim()
    }
    /// What it says itself, without what the elements in it say.
    pub fn alone(&self, n: usize) -> String {
        let (mut out, mut at) = (String::new(), self.all[n].says.start);
        for c in &self.all[n].below {
            let says = &self.all[*c].says;
            out += self.words.get(at..says.start).unwrap_or_default();
            out.push(' ');
            at = says.end
        }
        one_line(&(out + self.words.get(at..self.all[n].says.end).unwrap_or_default()))
    }
    pub fn attr(&self, n: usize, name: &str) -> Option<String> {
        let t = &self.html[self.all[n].open.clone()];
        attributes(t).into_iter().find(|a| a.0 == name).map(|a| one_line(&plain(&t[a.1].replace('<', "&lt;"))))
    }
    pub fn classes(&self, n: usize) -> Vec<String> {
        self.attr(n, "class").unwrap_or_default().split_whitespace().map(Into::into).collect()
    }
    /// Itself, then all that is in it, in the order of the page.
    pub fn within(&self, n: usize) -> Range<usize> {
        let mut last = n;
        while let Some(l) = self.all[last].below.last() {
            last = *l
        }
        n..last + 1
    }
    /// It, then what holds it, up to `top`.
    pub fn over(&self, n: usize, top: usize) -> impl Iterator<Item = usize> {
        std::iter::successors(Some(n), move |n| (*n != top && *n != 0).then(|| self.all[*n].up))
    }
}
/// The end of a tag: a `>` inside the value of an attribute does not end it.
pub fn closed(b: &[u8], from: usize) -> usize {
    let (mut i, mut quote, mut equal) = (from, 0u8, false);
    while i < b.len() {
        match b[i] {
            q if quote != 0 => {
                if q == quote {
                    quote = 0
                }
            }
            q @ (b'"' | b'\'') if equal => quote = q,
            b'>' => return i + 1,
            _ => {}
        }
        equal = b[i] == b'=' || equal && b[i].is_ascii_whitespace();
        i += 1
    }
    b.len()
}
pub fn find_low(b: &[u8], from: usize, what: &[u8]) -> Option<usize> {
    b.get(from..)?.windows(what.len()).position(|w| w.eq_ignore_ascii_case(what)).map(|i| from + i)
}
/// The attributes of an opening tag, with where the value of each is.
pub fn attributes(tag: &str) -> Vec<(String, Range<usize>)> {
    let b = tag.as_bytes();
    let mut out = vec![];
    let mut i = tag.find(|c: char| c.is_whitespace() || c == '>').unwrap_or(b.len());
    while i < b.len() {
        while i < b.len() && (b[i].is_ascii_whitespace() || matches!(b[i], b'/' | b'>')) {
            i += 1
        }
        let from = i;
        while i < b.len() && !b[i].is_ascii_whitespace() && !matches!(b[i], b'=' | b'>') {
            i += 1
        }
        let name = tag[from..i].to_ascii_lowercase();
        let mut j = i;
        while j < b.len() && b[j].is_ascii_whitespace() {
            j += 1
        }
        if b.get(j) != Some(&b'=') {
            if !name.is_empty() {
                out.push((name, i..i));
            } else if from == i {
                i += 1
            }
            continue;
        }
        j += 1;
        while j < b.len() && b[j].is_ascii_whitespace() {
            j += 1
        }
        let (start, end) = match b.get(j) {
            Some(q @ (b'"' | b'\'')) => {
                let e = b[j + 1..].iter().position(|c| c == q).map_or(b.len(), |e| j + 1 + e);
                (j + 1, e)
            }
            _ => (j, b[j..].iter().position(|c| c.is_ascii_whitespace() || *c == b'>').map_or(b.len(), |e| j + e)),
        };
        i = (end + 1).min(b.len());
        out.push((name, start..end))
    }
    out
}
