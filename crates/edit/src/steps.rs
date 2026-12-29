// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the Text menu does by steps, and the links of words.
use crate::Editor;
use crate::dress::{give, mend, parted};
use crate::rows::is_row;
use crate::words::read;
use kalka_doc::{Doc, Id, NONE, Name, decls, name, px_text};
use kalka_style::letters::{Measure, letters, set_across, set_line, spacing_css};
use kalka_style::props::restyle;
use kalka_style::{Said, letters::Letters};

/// What a key makes a little more, or less.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Step {
    Size,
    Weight,
    LineHeight,
    Spacing,
}
impl Step {
    /// Its property, with its next value from what words are like.
    fn next(self, l: &Letters, up: bool) -> (&'static str, String) {
        let by = if up { 1.0 } else { -1.0 };
        match self {
            Step::Size => ("font-size", px_text((l.size + by).round().max(1.0))),
            Step::Weight => {
                let hundred = if up { (l.weight / 100.0).floor() + 1.0 } else { (l.weight / 100.0).ceil() - 1.0 };
                ("font-weight", format!("{}", (hundred * 100.0).clamp(100.0, 900.0)))
            }
            Step::Spacing => ("letter-spacing", spacing_css((((l.spacing.0 + by * 0.1) * 10.0).round() / 10.0, l.spacing.1))),
            Step::LineHeight => ("line-height", String::new()),
        }
    }
}

impl Editor {
    /// Makes the words chosen, or the selected texts, a little more or less so. Words that differ still do.
    pub fn step_words(&mut self, what: Step, up: bool) {
        self.change_texts("Change the text", |d, t, chosen| {
            if what == Step::LineHeight {
                // Lines are of the whole text.
                let (now, unit) = letters(Said::of(d), t).line;
                return set_line(d, t, ((now + if up { 1.0 } else { -1.0 }).round(), if unit == Measure::Auto { Measure::Pixels } else { unit }));
            }
            let all = match chosen {
                Some((a, b)) => parted(d, t, a, b),
                None => d.walk(t).filter(|i| *i == t || !d.style(*i, what.next(&letters(Said::of(d), t), up).0).is_empty()).collect(),
            };
            let new: Vec<_> = all.iter().map(|i| (*i, what.next(&letters(Said::of(d), *i), up))).collect();
            for (i, (name, v)) in new {
                give(d, i, &[(name, &v)])
            }
            mend(d, t)
        })
    }
    /// To the left, in the middle, to the right, or to both sides.
    pub fn align_words(&mut self, at: u8) {
        self.change_texts("Align the text", |d, t, _| set_across(d, t, at))
    }
    /// One change of the texts, each with the part of it that is chosen when that is not all of it.
    fn change_texts(&mut self, label: &str, mut f: impl FnMut(&mut Doc, Id, Option<(usize, usize)>)) {
        let texts = self.texts();
        if texts.is_empty() {
            return;
        }
        self.doc.commit();
        self.doc.begin(label);
        for t in texts {
            let long = read(&self.doc, t).0.chars().count();
            let chosen = self.typing().map(|_| self.chosen()).filter(|(a, b)| a < b && b - a < long);
            f(&mut self.doc, t, chosen)
        }
        self.doc.commit()
    }

    // ---- links

    /// The part of each text a link is for: the words chosen, those of the link the caret is in, or all.
    fn linkable(&self) -> Vec<(Id, usize, usize)> {
        let all = self.texts().into_iter().filter_map(|t| {
            let (words, pieces) = read(&self.doc, t);
            let long = words.chars().count();
            let (a, b) = if self.typing().is_some() { self.chosen() } else { (0, long) };
            if a < b {
                return Some((t, a, b));
            }
            // The words of a link go together, however many looks they have.
            let on = pieces.iter().find(|p| p.from < a && a <= p.to || p.from == a && a < p.to)?;
            let link = link_of(&self.doc, t, on.node)?;
            let of = || pieces.iter().filter(|p| self.doc.is_inside(p.node, link));
            Some((t, of().map(|p| p.from).min()?, of().map(|p| p.to).max()?))
        });
        all.filter(|w| w.1 < w.2).collect()
    }
    /// There are words to make a link of, or one to change.
    pub fn can_link(&self) -> bool {
        !self.linkable().is_empty()
    }
    /// The address the words chosen open; nothing when they open several, or some of them none.
    pub fn link(&self) -> Option<String> {
        let mut out: Option<String> = None;
        for (t, a, b) in self.linkable() {
            for p in read(&self.doc, t).1.iter().filter(|p| !p.is_break && p.from < b && a < p.to) {
                let to = self.doc.attr(link_of(&self.doc, t, p.node)?, name::HREF).to_string();
                if out.get_or_insert_with(|| to.clone()) != &to {
                    return None;
                }
            }
        }
        out
    }
    /// Has the words chosen open an address, already checked by `address_of`. `None` takes their links off.
    pub fn set_link(&mut self, to: Option<&str>) {
        let all = self.linkable();
        if all.is_empty() {
            return;
        }
        self.doc.commit();
        self.doc.begin(if to.is_some() { "Link" } else { "Remove link" });
        let d = &mut self.doc;
        for (t, a, b) in all {
            for p in parted(d, t, a, b) {
                match (link_of(d, t, p), to) {
                    (Some(l), Some(to)) => d.set_attr(l, name::HREF, to),
                    (Some(l), None) => unlink(d, l),
                    (None, Some(to)) => make_link(d, t, p, to),
                    (None, None) => {}
                }
            }
            mend(d, t)
        }
        self.doc.commit()
    }
}

fn link_of(d: &Doc, text: Id, at: Id) -> Option<Id> {
    d.up(at).take_while(|u| *u != text).find(|u| d.node(*u).tag_name() == name::A)
}
fn make_link(d: &mut Doc, text: Id, words: Id, to: &str) {
    let link = if d.node(words).tag_name() == name::SPAN {
        d.set_tag(words, "a");
        words
    } else {
        let link = d.create("a");
        let (up, next) = if is_row(d, words) || words == text { (words, d.children(words).next()) } else { (d.parent(words).unwrap_or(text), Some(words)) };
        d.insert(link, up, next.unwrap_or(NONE));
        d.move_to(words, link, NONE);
        link
    };
    d.set_attr(link, name::HREF, to);
    d.set_attr(link, Name::of("target"), "_blank");
    d.set_attr(link, Name::of("rel"), "noopener noreferrer");
    // It keeps the color and the lines of the text, not those of browsers.
    for (name, own) in [("color", d.style(link, "color").is_empty()), ("text-decoration", d.style(link, "text-decoration").is_empty() && d.style(link, "text-decoration-line").is_empty())] {
        if own {
            restyle(d, link, &[(name, "inherit")])
        }
    }
}
fn unlink(d: &mut Doc, link: Id) {
    for a in ["href", "target", "rel"] {
        d.remove_attr(link, Name::of(a))
    }
    let same: Vec<String> = decls(d.attr(link, name::STYLE)).filter(|s| s.1 == "inherit").map(|s| s.0.into()).collect();
    for s in same {
        restyle(d, link, &[(&s, "")])
    }
    d.set_tag(link, "span")
}

/// The address someone typed, whole: a site, a mail or a phone number. Nothing else is one, a script least
/// of all.
pub fn address_of(typed: &str) -> Option<String> {
    let s = typed.trim();
    let low = s.to_ascii_lowercase();
    if s.is_empty() || s.contains(|c: char| c.is_whitespace() || c.is_control() || matches!(c, '"' | '<' | '>')) {
        return None;
    }
    if let Some(start) = ["https://", "http://", "mailto:", "tel:"].iter().find(|p| low.starts_with(**p)) {
        return (s.len() > start.len()).then(|| s.into());
    }
    let host = low.split(['/', '?', '#']).next().unwrap_or_default();
    match host.split_once('@') {
        Some((who, at)) if !who.is_empty() && at.contains('.') && !who.contains(':') => Some(format!("mailto:{s}")),
        Some(_) => None,
        // A port is a number: anything else before a colon is another kind of address.
        None => {
            let (site, port) = host.split_once(':').unwrap_or((host, "80"));
            let whole = site.split('.').count() > 1 && site.split('.').all(|p| !p.is_empty()) || site == "localhost";
            (whole && port.parse::<u16>().is_ok()).then(|| format!("https://{s}"))
        }
    }
}
