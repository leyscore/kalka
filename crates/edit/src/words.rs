// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The words of a text, whatever elements they are in: read, put in and taken out by the character.
use crate::rows::{self, is_row};
use kalka_doc::{Doc, Id, Kind, NONE, Word, WordTree, is_void, name, read_words};

/// A run of words in one node, or what starts a line: a `<br>`, a paragraph or an item after the first.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Piece {
    pub node: Id,
    pub from: usize,
    pub to: usize,
    pub is_break: bool,
}

struct Tree<'a>(&'a Doc);
impl WordTree for Tree<'_> {
    type Node = Id;
    fn tag(&self, n: Id) -> &str {
        self.0.node(n).tag()
    }
    fn text(&self, n: Id) -> Option<String> {
        (self.0.node(n).kind() == Kind::Text).then(|| self.0.node(n).text().into())
    }
    fn kids(&self, n: Id) -> Vec<Id> {
        self.0.children(n).collect()
    }
}

/// The words of a layer in one string, and where each run comes from. Places are counted in characters.
pub(crate) fn read(d: &Doc, id: Id) -> (String, Vec<Piece>) {
    let (mut s, mut at, mut out) = (String::new(), 0, vec![]);
    read_words(&Tree(d), id, &mut |node, w| {
        let (words, is_break) = match &w {
            Word::Text(t) => (t.as_str(), false),
            Word::Break => ("\n", true),
            Word::Nothing => return,
        };
        let to = at + words.chars().count();
        out.push(Piece { node, from: at, to, is_break });
        s.push_str(words);
        at = to
    });
    (s, out)
}

/// The whole text a layer is part of: a word in bold goes with its sentence.
pub(crate) fn text_around(d: &Doc, id: Id) -> Option<Id> {
    let is_words = |i: Id| {
        let has_words = || d.walk(i).any(|c| d.node(c).kind() == Kind::Text && !d.node(c).text().trim().is_empty());
        d.is_text_layer(i) && !is_void(d.node(i).tag()) && (d.attr(i, name::KALKA_TYPE) == "text" || has_words())
    };
    if let Some(svg) = d.up(id).find(|i| d.node(*i).tag_name() == name::SVG) {
        return Some(svg).filter(|i| d.is_text_layer(*i));
    }
    // Paragraphs and lists are of the text that holds them.
    if let Some(t) = d.up(id).find(|i| d.attr(*i, name::KALKA_TYPE) == "text" && d.is_text_layer(*i)) {
        return Some(t);
    }
    d.up(id).skip_while(|i| !is_words(*i)).take_while(|i| is_words(*i)).last()
}

/// The words written beside a picture or an icon, as in most buttons: such a layer is no text, and they have no layer of
/// their own. Not when there are several, nor beside a layer that says something.
pub(crate) fn words_beside(d: &Doc, id: Id) -> Option<Id> {
    if !d.is_layer(id) || d.is_text_layer(id) || d.is_artboard(id) || matches!(d.node(id).tag_name(), name::SVG) {
        return None;
    }
    let mut all = d.children(id).filter(|c| d.node(*c).kind() == Kind::Text && !d.node(*c).text().trim().is_empty());
    let one = all.next()?;
    (all.next().is_none() && d.layers(id).all(|l| d.node(l).tag_name() == name::SVG || d.text_of(l).trim().is_empty())).then_some(one)
}

/// The element whose words are those of a text: itself, or what holds them along a path.
pub(crate) fn home(d: &Doc, id: Id) -> Id {
    d.text_path(id).unwrap_or(id)
}
pub(crate) fn byte(s: &str, at: usize) -> usize {
    s.char_indices().nth(at).map_or(s.len(), |c| c.0)
}
pub(crate) fn part(s: &str, a: usize, b: usize) -> &str {
    &s[byte(s, a)..byte(s, b)]
}

/// Puts words in place of those from `a` to `b`. They look like the first ones they replace, else like
/// those before them.
pub(crate) fn replace(d: &mut Doc, id: Id, a: usize, b: usize, words: &str) {
    if rows::has_rows(d, id) { rows::replace(d, id, a, b, words) } else { put(d, id, a, b, words) }
}
/// The same within a line, or in a text whose lines are not elements.
pub(crate) fn put(d: &mut Doc, id: Id, a: usize, b: usize, words: &str) {
    let id = home(d, id);
    let (_, all) = read(d, id);
    let long = words.chars().count();
    if long > 0 {
        // A link ends where it ended.
        let link = all.iter().find(|p| a == b && !p.is_break && p.from < a && a == p.to).and_then(|p| link_ending(d, id, p.node));
        let texts = || all.iter().filter(|p| !p.is_break && link.is_none_or(|l| !d.is_inside(p.node, l)));
        let into = texts().find(|p| a < b && p.from <= a && a < p.to).or_else(|| texts().find(|p| p.from < a && a <= p.to)).or_else(|| texts().find(|p| p.from == a));
        match into {
            None if let Some(l) = link => {
                let (parent, next) = (d.parent(l).unwrap_or(id), d.next(l).unwrap_or(NONE));
                let t = d.create_text(words);
                d.insert(t, parent, next)
            }
            Some(p) => {
                let mut s = d.node(p.node).text().to_string();
                s.insert_str(byte(&s, a - p.from), words);
                d.set_text(p.node, &s)
            }
            None => {
                let t = d.create_text(words);
                match all.iter().find(|p| p.is_break && p.to == a).map(|p| p.node) {
                    Some(line) => {
                        let (parent, next) = (d.parent(line).unwrap_or(id), d.next(line).unwrap_or(NONE));
                        d.insert(t, parent, next)
                    }
                    None => {
                        let first = d.children(id).next().unwrap_or(NONE);
                        d.insert(t, id, first)
                    }
                }
            }
        }
    }
    cut(d, id, a + long, b + long)
}

/// The link whose last words are in this node.
fn link_ending(d: &Doc, id: Id, node: Id) -> Option<Id> {
    let mut at = node;
    while at != id {
        if d.node(at).tag() == "a" {
            return Some(at);
        }
        if d.next(at).is_some() {
            return None;
        }
        at = d.parent(at)?
    }
    None
}

/// Takes words out, and the elements that held nothing else. The last one stays: what is typed next
/// looks like it.
fn cut(d: &mut Doc, id: Id, a: usize, b: usize) {
    if a >= b {
        return;
    }
    let id = home(d, id);
    let (_, all) = read(d, id);
    let mut left = all.iter().map(|p| p.to - p.from).sum::<usize>() - (b.min(all.last().map_or(0, |p| p.to)) - a);
    for p in all.iter().filter(|p| p.from < b && a < p.to) {
        if p.is_break {
            d.remove(p.node);
            continue;
        }
        let s = d.node(p.node).text();
        let rest = [part(s, 0, a.saturating_sub(p.from)), part(s, b.min(p.to) - p.from, p.to - p.from)].concat();
        if !rest.is_empty() || left == 0 {
            left = left.max(1);
            d.set_text(p.node, &rest);
            continue;
        }
        let mut gone = p.node;
        while let Some(up) = d.parent(gone).filter(|u| *u != id && !is_row(d, *u) && d.children(*u).count() == 1) {
            gone = up
        }
        d.remove(gone)
    }
}

/// How its blanks are kept: what it says, else what is around it.
pub(crate) fn white_space(d: &Doc, id: Id) -> String {
    for u in d.up(id) {
        let v = d.look(u, "white-space");
        if !v.is_empty() && v != "inherit" {
            return v.into_owned();
        }
        if d.node(u).tag_name() == name::PRE {
            return "pre".into();
        }
    }
    "normal".into()
}
pub(crate) fn drops_blanks(white_space: &str) -> bool {
    !(white_space.starts_with("pre") && white_space != "pre-line" || white_space == "break-spaces")
}

/// Takes out the blanks that are not shown, before all those there are begin to be. Gives where each of
/// `places` is afterwards.
pub(crate) fn drop_blanks(d: &mut Doc, id: Id, places: [usize; 2]) -> [usize; 2] {
    let (all, pieces) = read(d, id);
    let chars: Vec<char> = all.chars().collect();
    let is_blank = |c: char| matches!(c, ' ' | '\n' | '\t' | '\r');
    let mut keep = vec![];
    let mut to = places;
    // A blank counts once, and not at the ends of a line.
    let mut before = true;
    let mut at = 0;
    for p in &pieces {
        let mut s = String::new();
        for (i, c) in chars[p.from..p.to].iter().enumerate().map(|(i, c)| (p.from + i, *c)) {
            for (to, place) in to.iter_mut().zip(places) {
                if place == i {
                    *to = at
                }
            }
            let blank = !p.is_break && is_blank(c);
            let ends = || {
                let next = (i + 1..chars.len()).find(|j| !is_blank(chars[*j]) || pieces.iter().any(|q| q.is_break && q.from == *j));
                next.is_none_or(|j| chars[j] == '\n')
            };
            if blank && (before || ends()) {
                continue;
            }
            s.push(if blank { ' ' } else { c });
            before = blank || p.is_break;
            at += 1
        }
        keep.push((p, s))
    }
    for (to, place) in to.iter_mut().zip(places) {
        if place >= chars.len() {
            *to = at
        }
    }
    for (p, s) in keep {
        if !p.is_break {
            d.set_text(p.node, &s)
        }
    }
    to
}

/// It reads the same when blanks are not kept.
pub(crate) fn is_plain(s: &str) -> bool {
    !s.starts_with(' ') && !s.ends_with(' ') && !s.contains(['\n', '\t']) && !s.contains("  ")
}
