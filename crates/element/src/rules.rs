// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The rules in the `<style>` elements of an artboard, each with its place in the text, so that one is
//! changed and the others stay as they were written.
use kalka_doc::{Decls, Doc, Id, Kind, decls};
use std::ops::Range;

/// A rule, in the text of the `<style>` it is in.
#[derive(Clone, Debug)]
pub(crate) struct Rule {
    pub node: Id,
    /// The `@media` it is in, the outer one first.
    pub media: Vec<String>,
    /// What the `@scope` it is in is about.
    pub scope: Option<String>,
    pub selectors: Vec<String>,
    /// Where the blocks it is in start, the outer one first.
    around: Vec<usize>,
    /// All of it, and what is between its `{` and its `}`.
    pub all: Range<usize>,
    pub body: Range<usize>,
}

/// Blocks deeper than this in others stay as they are written.
const DEEPEST: usize = 12;

pub(crate) fn blank(c: u8) -> bool {
    c.is_ascii_whitespace()
}

/// The first of some characters from `at` on, outside of quotes and brackets; the end of the text when there
/// is none.
pub(crate) fn next_of(b: &[u8], at: usize, any: &[u8]) -> usize {
    let (mut quote, mut deep) = (0, 0u32);
    let mut i = at;
    while i < b.len() {
        match b[i] {
            b'\\' => i += 1,
            c if quote != 0 => {
                if c == quote {
                    quote = 0
                }
            }
            c if deep == 0 && any.contains(&c) => return i,
            c @ (b'"' | b'\'') => quote = c,
            b'(' | b'[' => deep += 1,
            b')' | b']' => deep = deep.saturating_sub(1),
            _ => {}
        }
        i += 1
    }
    b.len()
}
/// The `}` of a `{`.
fn close_of(b: &[u8], open: usize) -> usize {
    let (mut level, mut i) = (0, open);
    loop {
        i = next_of(b, i, b"{}");
        match b.get(i) {
            None => return b.len(),
            Some(b'{') => level += 1,
            _ => level -= 1,
        }
        if level == 0 {
            return i;
        }
        i += 1
    }
}
/// The same text with spaces for its comments, so that places are the same.
pub(crate) fn without_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(at) = rest.find("/*") {
        let end = rest[at + 2..].find("*/").map_or(rest.len(), |e| at + 2 + e + 2);
        out.push_str(&rest[..at]);
        out.extend(std::iter::repeat_n(' ', end - at));
        rest = &rest[end..]
    }
    out + rest
}
/// Splits at the commas outside of quotes and brackets.
fn parts(s: &str) -> Vec<String> {
    let (mut out, mut from) = (vec![], 0);
    while from <= s.len() {
        let to = next_of(s.as_bytes(), from, b",");
        out.extend(Some(s[from..to].trim()).filter(|p| !p.is_empty()).map(String::from));
        from = to + 1
    }
    out
}

struct Reader<'a> {
    css: &'a str,
    node: Id,
    media: Vec<String>,
    scope: Option<String>,
    around: Vec<usize>,
    out: Vec<Rule>,
}

impl Reader<'_> {
    fn read(&mut self, within: Range<usize>) {
        let b = self.css.as_bytes();
        let mut i = within.start;
        while i < within.end {
            if blank(b[i]) || matches!(b[i], b';' | b'}') {
                i += 1;
                continue;
            }
            let at = next_of(b, i, b"{;");
            if b.get(at) == Some(&b';') {
                i = at + 1;
                continue;
            }
            let close = if at < within.end { close_of(b, at) } else { b.len() };
            if close >= within.end {
                return;
            }
            let (head, body) = (self.css[i..at].trim(), at + 1..close);
            if !head.starts_with('@') {
                // One with others in it says more than can be told here.
                if !self.css[body.clone()].contains('{') {
                    self.out.push(Rule { node: self.node, media: self.media.clone(), scope: self.scope.clone(), selectors: parts(head), around: self.around.clone(), all: i..close + 1, body })
                }
            } else if self.around.len() < DEEPEST {
                self.around.push(i);
                let word = head.split(|c: char| !c.is_ascii_alphanumeric() && c != '@' && c != '-').next().unwrap_or("");
                match word.to_ascii_lowercase().as_str() {
                    "@media" => {
                        self.media.push(head.into());
                        self.read(body);
                        self.media.pop();
                    }
                    "@supports" | "@layer" => self.read(body),
                    "@scope" => {
                        // One in another, or with an end, stays as it is written.
                        let about = head[6..].trim().strip_prefix('(').and_then(|s| s.strip_suffix(')'));
                        if let Some(about) = about.filter(|s| self.scope.is_none() && !s.contains([')', ','])) {
                            self.scope = Some(about.into());
                            self.read(body);
                            self.scope = None
                        }
                    }
                    _ => {}
                }
                self.around.pop();
            }
            i = close + 1
        }
    }
}

pub(crate) fn sheets_in(d: &Doc, artboard: Id) -> Vec<Id> {
    d.walk(artboard).filter(|c| d.node(*c).kind() == Kind::Raw && d.node(*c).text().starts_with("<style")).collect()
}

/// Every rule of an artboard, in the order they are written.
pub(crate) fn rules_of(d: &Doc, artboard: Id) -> Vec<Rule> {
    sheets_in(d, artboard).into_iter().flat_map(|node| rules_in(d.node(node).text(), node)).collect()
}
/// Every rule of one `<style>`.
pub(crate) fn rules_in(text: &str, node: Id) -> Vec<Rule> {
    let css = without_comments(text);
    let Some(from) = css.find('>') else { return vec![] };
    let to = css.rfind("</style").unwrap_or(css.len());
    let mut r = Reader { css: &css, node, media: vec![], scope: None, around: vec![], out: vec![] };
    if from + 1 < to {
        r.read(from + 1..to)
    }
    r.out
}

impl Rule {
    /// What it says, without the comments.
    pub fn said(&self, d: &Doc) -> String {
        without_comments(&d.node(self.node).text()[self.body.clone()])
    }
    /// Writes what it says again; with nothing left to say, the rule goes.
    pub fn write(&self, d: &mut Doc, all: &[(String, String)]) {
        if all.is_empty() {
            return self.cut(d);
        }
        let css = d.node(self.node).text();
        let said: Vec<String> = all.iter().map(|(n, v)| format!("{n}: {v}")).collect();
        let new = format!("{} {} {}", &css[..self.body.start], said.join("; "), &css[self.body.end..]);
        d.set_text(self.node, &new)
    }
    /// Leaves some of its selectors out.
    pub fn without(&self, d: &mut Doc, parts: &[usize]) {
        let kept: Vec<&str> = self.selectors.iter().enumerate().filter(|(i, _)| !parts.contains(i)).map(|(_, s)| s.as_str()).collect();
        let css = d.node(self.node).text();
        let new = format!("{}{} {}", &css[..self.all.start], kept.join(", "), &css[self.body.start - 1..]);
        d.set_text(self.node, &new)
    }
    /// Where it starts, or the outer block it is in.
    pub fn start(&self) -> usize {
        self.around.first().copied().unwrap_or(self.all.start)
    }
    /// Takes it out, with the line it was on and what held only it.
    fn cut(&self, d: &mut Doc) {
        let css = d.node(self.node).text();
        let (mut before, mut after) = (css[..self.all.start].trim_ascii_end(), &css[self.all.end..]);
        for start in self.around.iter().rev() {
            // An `@scope` or an `@media` with nothing more in it.
            let Some(rest) = after.trim_ascii_start().strip_prefix('}').filter(|_| before.ends_with('{')) else { break };
            before = css[..*start].trim_ascii_end();
            after = rest
        }
        let new = format!("{before}{after}");
        d.set_text(self.node, &new)
    }
}

/// The declarations of a rule, each with its value and whether it insists with `!important`.
pub(crate) fn plain(all: Decls<'_>) -> impl Iterator<Item = (&str, &str, bool)> {
    all.map(|(n, v)| match v.rsplit_once('!') {
        Some((plain, end)) if end.trim().eq_ignore_ascii_case("important") => (n, plain.trim_end(), true),
        _ => (n, v, false),
    })
}
pub(crate) fn owned(said: &str) -> Vec<(String, String)> {
    decls(said).map(|(n, v)| (n.into(), v.into())).collect()
}
