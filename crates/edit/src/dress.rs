// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How words look: all of a text, or the part of it that is chosen, in an element of its own.
use crate::Editor;
use crate::rows::is_row;
use crate::words::{home, part, read, text_around};
use kalka_doc::{Doc, Id, Kind, NONE, name};
use kalka_style::props::restyle;

/// CSS declarations.
pub type Css<'a> = [(&'a str, &'a str)];

/// What the menu and the keys change of words.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Dress {
    Bold,
    Italic,
    Underline,
    Strike,
}
impl Dress {
    fn css(self, on: bool) -> (&'static str, &'static str) {
        let (name, yes, no) = match self {
            Dress::Bold => ("font-weight", "700", "400"),
            Dress::Italic => ("font-style", "italic", "normal"),
            Dress::Underline => (LINE, "underline", "none"),
            Dress::Strike => (LINE, "line-through", "none"),
        };
        (name, if on { yes } else { no })
    }
    fn is_in(self, value: &str) -> bool {
        match self {
            Dress::Bold => value == "bold" || value.parse().is_ok_and(|w: f32| w >= 600.0),
            Dress::Italic => value.starts_with("italic") || value.starts_with("oblique"),
            Dress::Underline => value.contains("underline"),
            Dress::Strike => value.contains("line-through"),
        }
    }
}

const LINE: &str = "text-decoration-line";

impl Editor {
    /// The texts a change of look is for: the one being typed in, else those selected.
    pub(crate) fn texts(&self) -> Vec<Id> {
        match self.typing() {
            Some(t) => vec![t],
            None => self.picked().iter().copied().filter(|p| !self.is_locked(*p) && text_around(&self.doc, *p).is_some()).collect(),
        }
    }
    pub fn can_dress(&self) -> bool {
        !self.texts().is_empty()
    }
    /// The elements that hold the words chosen, or those of the selected texts.
    pub fn worded(&self) -> Vec<Id> {
        let mut out: Vec<Id> = vec![];
        for t in self.texts() {
            let (a, b) = if self.typing().is_some() { self.chosen() } else { (0, usize::MAX) };
            // A caret looks like what is before it.
            let (a, b) = if a == b { (a.saturating_sub(1), b.max(1)) } else { (a, b) };
            let (_, all) = read(&self.doc, t);
            out.extend(all.iter().filter(|p| !p.is_break && p.from < b && a < p.to).filter_map(|p| self.doc.parent(p.node)).map(|u| if u == home(&self.doc, t) { t } else { u }));
            if all.iter().all(|p| p.is_break || p.from == p.to) {
                out.push(t)
            }
        }
        out.dedup();
        out
    }
    /// All those words are bold, or underlined.
    pub fn is_dressed(&self, how: Dress) -> bool {
        let name = how.css(true).0;
        if let Some((_, v)) = self.next_words().iter().rev().find(|n| n.0 == name) {
            return how.is_in(v);
        }
        let all = self.worded();
        !all.is_empty() && all.iter().all(|i| how.is_in(&says(&self.doc, *i, name)))
    }
    /// Makes them bold, or not any more.
    pub fn flip_dress(&mut self, how: Dress) {
        let to = how.css(!self.is_dressed(how));
        let label = match how {
            Dress::Bold => "Bold",
            Dress::Italic => "Italic",
            Dress::Underline => "Underline",
            Dress::Strike => "Strikethrough",
        };
        self.dress(label, &[to])
    }
    /// Gives a look to the words chosen, or to the whole of the selected texts. With a caret alone, it is
    /// for what is typed next.
    pub fn dress(&mut self, label: &str, css: &Css) {
        let texts = self.texts();
        if texts.is_empty() {
            return;
        }
        let own = !self.doc.is_editing() || self.typing().is_some();
        if self.typing().is_some() {
            let (a, b) = self.chosen();
            if a == b && !read(&self.doc, texts[0]).0.is_empty() {
                return self.dress_next(css);
            }
        }
        if own {
            self.doc.begin(label)
        }
        for t in texts {
            let long = read(&self.doc, t).0.chars().count();
            match self.typing.as_ref().map(|_| self.chosen()) {
                Some((a, b)) if b - a < long => dress_part(&mut self.doc, t, a, b, css),
                _ => dress_all(&mut self.doc, t, css),
            }
        }
        if own {
            self.doc.commit()
        }
    }
}

/// What the element around some words makes of a property, by its style or by what it is.
pub(crate) fn says(d: &Doc, id: Id, prop: &str) -> String {
    for u in d.up(id) {
        let v = if prop == LINE { d.last_look(u, &[LINE, "text-decoration"]).map(|l| d.solve(u, l.1).into_owned()).unwrap_or_default() } else { d.look(u, prop).into_owned() };
        // A line drawn under what is around is under this too.
        if !v.is_empty() && v != "inherit" && !(prop == LINE && v.starts_with("none")) {
            return v;
        }
        if let Some((_, v)) = by_tag(d.node(u).tag()).filter(|t| t.0 == prop) {
            return v.into();
        }
    }
    match prop {
        "font-weight" => "400".into(),
        "font-style" => "normal".into(),
        LINE => "none".into(),
        _ => String::new(),
    }
}
/// What some elements do to their words without a style.
fn by_tag(tag: &str) -> Option<(&'static str, &'static str)> {
    Some(match tag {
        "b" | "strong" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => ("font-weight", "700"),
        "i" | "em" | "cite" => ("font-style", "italic"),
        "u" => (LINE, "underline"),
        "s" => (LINE, "line-through"),
        _ => return None,
    })
}

/// An element says nothing any more of these properties.
fn hush(d: &mut Doc, id: Id, css: &Css) {
    for (name, _) in css {
        restyle(d, id, &[(*name, "")]);
        if *name == LINE {
            restyle(d, id, &[("text-decoration", "")])
        }
        if by_tag(d.node(id).tag()).is_some_and(|t| t.0 == *name) && !d.node(id).tag().starts_with('h') {
            d.set_tag(id, "span")
        }
    }
}
pub(crate) fn give(d: &mut Doc, id: Id, css: &Css) {
    if css.iter().any(|c| c.0 == LINE) {
        restyle(d, id, &[("text-decoration", "")])
    }
    restyle(d, id, css)
}

fn dress_all(d: &mut Doc, id: Id, css: &Css) {
    let parts: Vec<Id> = d.walk(id).skip(1).filter(|i| (d.is_layer(*i) || d.node(*i).tag_name() == name::TSPAN) && d.node(*i).tag_name() != name::BR).collect();
    for p in parts {
        hush(d, p, css)
    }
    give(d, id, css);
    mend(d, id)
}

pub(crate) fn dress_part(d: &mut Doc, id: Id, a: usize, b: usize, css: &Css) {
    // A line under a whole cannot be taken off a part: the parts take it instead.
    if let Some(line) = css.iter().find(|c| c.0 == LINE) {
        let long = read(d, id).0.chars().count();
        let lined = |d: &Doc, u: Id| {
            let own = d.last_look(u, &[LINE, "text-decoration"]).map_or("", |l| l.1);
            !own.is_empty() && !own.starts_with("none") || by_tag(d.node(u).tag()).is_some_and(|t| t.0 == LINE)
        };
        let all: Vec<Id> = d.walk(id).filter(|i| (d.is_layer(*i) || d.node(*i).tag_name() == name::TSPAN) && lined(d, *i)).collect();
        if !all.is_empty() {
            parted(d, id, a, b);
            let was: Vec<(Id, String)> = parted(d, id, 0, long).into_iter().map(|p| (p, says(d, p, LINE))).collect();
            for u in all {
                hush(d, u, &[*line])
            }
            for (p, v) in was.iter().filter(|w| w.1 != "none") {
                give(d, *p, &[(LINE, v)])
            }
        }
    }
    for p in parted(d, id, a, b) {
        give(d, p, css);
        // What is around says it already.
        let around = d.parent(p).unwrap_or(id);
        let same: Vec<(&str, &str)> = css.iter().copied().filter(|c| says(d, around, c.0) == c.1).collect();
        hush(d, p, &same)
    }
    mend(d, id)
}

/// Puts the words from `a` to `b` in elements of their own, one for each run of them.
pub(crate) fn parted(d: &mut Doc, id: Id, a: usize, b: usize) -> Vec<Id> {
    let id = home(d, id);
    let (_, all) = read(d, id);
    // A drawing has another name for them.
    let tag = if d.node(id).tag_name() == name::TEXT_PATH { "tspan" } else { "span" };
    let mut out = vec![];
    for p in all.iter().filter(|p| !p.is_break && p.from < b && a < p.to) {
        let words = d.node(p.node).text().to_string();
        let (from, to) = (a.max(p.from) - p.from, b.min(p.to) - p.from);
        let up = d.parent(p.node).unwrap_or(id);
        if from == 0 && to == p.to - p.from && up != id && !is_row(d, up) && d.children(up).count() == 1 {
            out.push(up);
            continue;
        }
        let next = d.next(p.node).unwrap_or(NONE);
        let span = d.create(tag);
        let own = d.create_text(part(&words, from, to));
        d.insert(span, up, next);
        d.insert(own, span, NONE);
        if to < p.to - p.from {
            let rest = d.create_text(part(&words, to, p.to - p.from));
            d.insert(rest, up, next)
        }
        if from > 0 { d.set_text(p.node, part(&words, 0, from)) } else { d.remove(p.node) }
        out.push(span)
    }
    out
}

/// Takes out the elements that say nothing, and joins those beside each other that say the same.
pub(crate) fn mend(d: &mut Doc, id: Id) {
    let id = home(d, id);
    let spans: Vec<Id> = d.walk(id).skip(1).filter(|i| matches!(d.node(*i).tag_name(), name::SPAN | name::TSPAN)).collect();
    for s in spans {
        if d.node(s).attrs().iter().all(|a| a.name == name::KALKA_ID) && let Some(up) = d.parent(s) {
            for c in d.children(s).collect::<Vec<_>>() {
                d.move_to(c, up, s);
            }
            d.remove(s)
        }
    }
    let mut todo = vec![id];
    while let Some(up) = todo.pop() {
        let mut at = d.children(up).next();
        while let Some(one) = at {
            let Some(two) = d.next(one) else { break };
            let (a, b) = (d.node(one), d.node(two));
            if a.kind() == Kind::Text && b.kind() == Kind::Text {
                let both = [a.text(), b.text()].concat();
                d.set_text(one, &both);
                d.remove(two)
            } else if a.tag_name() == b.tag_name() && matches!(a.tag(), "span" | "tspan" | "a") && said(d, one) == said(d, two) {
                for c in d.children(two).collect::<Vec<_>>() {
                    d.move_to(c, one, NONE);
                }
                d.remove(two)
            } else {
                at = Some(two)
            }
        }
        todo.extend(d.children(up).filter(|c| d.is_layer(*c) || d.node(*c).tag_name() == name::TSPAN))
    }
}
/// All that is written on an element, but its number.
fn said(d: &Doc, id: Id) -> Vec<(&str, &str)> {
    d.node(id).attrs().iter().filter(|a| a.name != name::KALKA_ID).map(|a| (a.name.text(), &*a.value)).collect()
}
