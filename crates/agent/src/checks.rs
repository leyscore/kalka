// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an agent cannot see by reading its own HTML: words that are cut, that cover others, files that
//! are not there. Said after a screen is written, so that it does not have to look for them.
use kalka_canvas::{Eyes, Seen};
use kalka_doc::{Doc, Id, NONE, Page};
use kalka_gfx::Rect;
use kalka_lint::{Level, Page as LintPage, Rule, Setup, check};
use kalka_style::Place;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// Few enough to be read, and mended in one call.
pub const MOST: usize = 8;
/// The same when they are what was asked for.
pub const ALL: usize = 60;

pub fn of(eyes: &Eyes, seen: &[Seen], board: Id, ids: &HashMap<Id, Arc<str>>, only: Option<&HashSet<Id>>) -> Vec<String> {
    let mut out = vec![];
    let name = |i: Id| ids.get(&i).map_or("?", |s| s);
    let frame = seen.iter().find(|s| s.id == board && !s.words).map(|s| s.rect).unwrap_or(Rect::ALL);
    let words: Vec<&Seen> = seen.iter().filter(|s| s.words && s.rect.w > 1.0 && s.rect.h > 1.0 && only.is_none_or(|o| o.contains(&s.id))).collect();

    let mut told = HashSet::new();
    for s in &words {
        let shown = s.rect.cut(&s.clip).cut(&frame);
        let (w, h) = (s.rect.w - shown.w, s.rect.h - shown.h);
        // A line's box is taller than its letters.
        if (w > 2.0 || h > s.rect.h * 0.3) && told.insert(s.id) {
            let how = if shown.is_empty() {
                "its text is out of sight".into()
            } else if w > 2.0 {
                format!("its text is cut by {}px on the side", w.round())
            } else {
                format!("its text is cut by {}px in height", h.round())
            };
            out.push(format!("- {} {how}", name(s.id)))
        }
    }

    let mut rows: Vec<&&Seen> = words.iter().filter(|s| !told.contains(&s.id)).collect();
    rows.sort_by(|a, b| a.rect.y.total_cmp(&b.rect.y));
    let mut pairs = HashSet::new();
    for (i, a) in rows.iter().enumerate() {
        for b in rows[i + 1..].iter().take_while(|b| b.rect.y < a.rect.bottom()).take(200) {
            let c = a.rect.cut(&b.rect);
            let least = (a.rect.w * a.rect.h).min(b.rect.w * b.rect.h);
            if a.id != b.id && c.w * c.h > least * 0.3 && pairs.insert((a.id.min(b.id), a.id.max(b.id))) {
                out.push(format!("- the texts of {} and {} overlap", name(a.id), name(b.id)))
            }
        }
    }
    for m in eyes.missing().iter().filter(|m| only.is_none() && !m.starts_with("data:")) {
        out.push(format!("- {} is not in the document, so it does not show", m.trim_start_matches(kalka_canvas::BASE).chars().take(120).collect::<String>()))
    }
    out
}
/// The first ones, and how many there are besides.
pub fn few(mut out: Vec<String>, most: usize) -> Vec<String> {
    let all = out.len();
    out.truncate(most);
    if all > most {
        out.push(format!("- and {} more", all - most))
    }
    out
}

/// A frame in a document of its own, to be held to the person's checks away from the window: an agent is told
/// what the panel of issues would tell them.
pub struct Alone {
    d: Doc,
    body: Id,
    /// Each layer, with the one it is a copy of.
    was: HashMap<Id, Id>,
}
impl Alone {
    pub fn new(from: &Doc, board: Id) -> Alone {
        let mut d = Doc::new();
        let (body, _) = d.read_page("<html><body></body></html>");
        d.read_in_page(Page { id: String::new(), name: String::new(), file: String::new(), body, head: String::new(), internal: false });
        let mut was = HashMap::new();
        let new = d.copy_from(from, board, &|_| false, &mut |n, o| {
            was.insert(n, o);
        });
        d.insert(new, body, NONE);
        for s in from.shown_sheets() {
            d.read_sheet(&s.file, &s.css)
        }
        Alone { d, body, was }
    }
    /// The errors and the warnings: a suggestion is not worth another call to a model.
    pub fn issues(&self, eyes: &Eyes, rules: &Setup, within: Option<&HashSet<Id>>, advice: bool) -> Vec<String> {
        let boxes: HashMap<Id, Rect> = eyes.layers().iter().map(|l| (l.id, l.rect)).collect();
        let rect = |i: Id| self.was.get(&i).and_then(|o| boxes.get(o)).map(|r| Place { x: r.x, y: r.y, w: r.w, h: r.h });
        // A file that is not there is told already.
        let is_told = |r: &Rule| *r != Rule::Picture && rules.level_of(*r).is_some_and(|l| advice || l != Level::Info);
        let only: Vec<Rule> = Rule::ALL.iter().copied().filter(is_told).collect();
        if only.is_empty() {
            return vec![];
        }
        let mut all = check(&self.d, LintPage { body: self.body, rect: &rect }, &Setup { only, ..rules.clone() }, None);
        all.sort_by_key(|i| i.level);
        let name = |i: Id| match self.d.attr(i, kalka_doc::name::KALKA_ID) {
            "" => format!("{:?}", self.d.layer_name(i)),
            id => id.into(),
        };
        all.iter().filter(|i| within.is_none_or(|o| self.was.get(&i.node).is_some_and(|w| o.contains(w)))).map(|i| format!("- {}: {}. {}", name(i.node), i.why.trim_end_matches('.'), i.how)).collect()
    }
}
