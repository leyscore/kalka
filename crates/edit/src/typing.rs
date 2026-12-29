// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Typing in a text of the page: the caret, what is chosen, and what the keys do.
//!
//! Places are counted in characters from the start of the text. The canvas says where the letters are;
//! while it lays out what was just typed, it still says where they were. Each few words are a step of
//! undo, and all of them a single one once the text is left.
use crate::along::{free_letters, is_lettered};
use crate::dress::{Css, dress_part};
use crate::rows::has_rows;
use crate::words::{byte, drop_blanks, drops_blanks, is_plain, part, read, replace, text_around, white_space, words_beside};
use crate::{Editor, Sight};
use kalka_canvas::Letters;
use kalka_doc::{Doc, Id, Kind, NONE, name};
use kalka_vector::{Matrix, Pt, pt};
use std::ops::Range;
use unicode_segmentation::UnicodeSegmentation;

pub(crate) struct Typing {
    id: Id,
    at: usize,
    /// The other end of what is chosen.
    anchor: usize,
    /// Between two lines, the caret is at the end of the first.
    ends: bool,
    /// How far along the lines it goes up and down.
    goal: Option<f64>,
    /// How many characters before the caret are still being composed.
    composing: usize,
    /// The steps there were before it, and whether the layer was made for it.
    steps: usize,
    new: bool,
    /// How the layer kept its blanks by its own style, once that was changed.
    blanks: Option<String>,
    /// How the next words look, chosen with nothing selected.
    next: Vec<(String, String)>,
    /// The layer whose words these are, and what they were, when they have one of their own only while they are typed.
    host: Option<(Id, String)>,
}

/// Where a key takes the caret.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Go {
    Left,
    Right,
    Up,
    Down,
    /// The start and the end of the line.
    Start,
    End,
}
/// How far a key goes.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reach {
    One,
    Word,
    /// To the end of the line, or of the text for up and down.
    All,
}

/// A cell of a table that says nothing. It stays when its last letter goes: the ones after it would slide into its place.
fn is_bare_cell(d: &Doc, id: Id) -> bool {
    matches!(d.node(id).tag(), "td" | "th") && d.is_layer(id) && d.walk(id).skip(1).all(|k| d.node(k).kind() == Kind::Text && d.node(k).text().trim().is_empty())
}

impl Editor {
    /// The text being typed in.
    pub fn typing(&self) -> Option<Id> {
        self.typing.as_ref().map(|t| t.id)
    }
    /// The text under a point of the canvas, if it can be typed in.
    pub(crate) fn words_at(&self, s: &impl Sight, at: (f32, f32)) -> Option<Id> {
        let top = s.hits(at.0, at.1, 0.0).into_iter().find(|h| self.is_free(*h))?;
        text_around(&self.doc, top).or(Some(top).filter(|t| is_lettered(&self.doc, *t) || words_beside(&self.doc, *t).is_some() || is_bare_cell(&self.doc, *t)))
    }
    /// The one selected layer is a text that can be typed in.
    pub fn can_write(&self) -> bool {
        self.one().is_some_and(|i| self.has_words(i))
    }
    fn has_words(&self, i: Id) -> bool {
        !self.is_locked(i) && !self.is_given(i) && (text_around(&self.doc, i) == Some(i) || is_lettered(&self.doc, i) || words_beside(&self.doc, i).is_some() || is_bare_cell(&self.doc, i))
    }
    /// From the cell typed in to the next of its table that has words, or the one before. False outside a table.
    pub fn write_next_cell(&mut self, back: bool) -> bool {
        let Some((t, at)) = self.typing().and_then(|i| kalka_element::table_around(&self.doc, &[i])).and_then(|(t, all)| Some((t, *all.first()?))) else { return false };
        let words = |c: &kalka_element::Cell| self.doc.walk(c.id).filter(|i| self.doc.is_layer(*i)).find(|i| self.has_words(*i));
        let to = if back { t.cells[..at].iter().rev().find_map(words) } else { t.cells[at + 1..].iter().find_map(words) };
        if let Some(to) = to {
            self.write_in(to)
        }
        true
    }
    /// What this layer says is written elsewhere: how it looks is changed here, not its words.
    pub fn is_given(&self, id: Id) -> bool {
        self.doc.up(id).any(|i| self.doc.has_attr(i, name::KALKA_GIVEN))
    }
    /// Starts typing in the selected text.
    pub fn write(&mut self) {
        if let Some(i) = self.one().filter(|_| self.can_write()) {
            self.write_in(i)
        }
    }
    /// Starts typing in a text, all its words chosen.
    pub(crate) fn write_in(&mut self, mut id: Id) {
        self.pick([id]);
        self.end_typing();
        if self.is_given(id) {
            return;
        }
        self.doc.commit();
        let steps = self.doc.steps();
        if is_lettered(&self.doc, id) {
            self.doc.begin("Edit text");
            free_letters(&mut self.doc, id);
            self.doc.commit()
        }
        let mut host = None;
        if let Some(words) = words_beside(&self.doc, id) {
            // They take a layer of their own while they are typed. It goes with the last letter: the page is written as it was.
            self.doc.begin("Edit text");
            let own = self.doc.create("span");
            self.doc.insert(own, id, words);
            self.doc.move_to(words, own, NONE);
            self.doc.commit();
            host = Some((id, self.doc.text_of(own)));
            id = own;
            self.pick([own])
        }
        let at = read(&self.doc, id).0.chars().count();
        self.typing = Some(Typing { id, at, anchor: 0, ends: false, goal: None, composing: 0, steps, new: false, blanks: None, next: vec![], host })
    }
    /// The same in a layer just made: left empty, it never was.
    pub(crate) fn write_new(&mut self, id: Id, steps: usize) {
        self.write_in(id);
        if let Some(t) = &mut self.typing {
            (t.steps, t.new) = (steps, true)
        }
    }
    /// Stops typing. A text left empty goes.
    pub fn end_typing(&mut self) {
        let Some(t) = self.typing.take() else { return };
        self.doc.commit();
        let changed = self.doc.steps() > t.steps;
        self.doc.reopen(t.steps);
        let words = read(&self.doc, t.id).0;
        if words.is_empty() && t.new {
            self.doc.cancel()
        } else if words.is_empty() && changed && !is_bare_cell(&self.doc, t.id) {
            self.doc.remove(t.id)
        } else if let Some(blanks) = t.blanks.filter(|_| if has_rows(&self.doc, t.id) { words.split('\n').all(is_plain) } else { is_plain(&words) }) {
            self.doc.set_style(t.id, "white-space", &blanks)
        }
        if let Some((host, was)) = t.host {
            // Nothing was typed: nothing was done.
            if self.doc.has(t.id) && self.doc.text_of(t.id) == was && self.doc.attr(t.id, name::STYLE).is_empty() {
                self.doc.cancel()
            } else if self.doc.parent(t.id).is_some() && self.doc.attr(t.id, name::STYLE).is_empty() {
                for c in self.doc.children(t.id).collect::<Vec<_>>() {
                    self.doc.move_to(c, host, t.id);
                }
                self.doc.remove(t.id)
            }
            self.pick([host])
        }
        self.doc.commit();
        self.tidy()
    }

    // ---- what is chosen

    /// The first and the last character chosen; the same place twice for a caret alone.
    pub(crate) fn chosen(&self) -> (usize, usize) {
        self.typing.as_ref().map_or((0, 0), |t| (t.at.min(t.anchor), t.at.max(t.anchor)))
    }
    pub fn chosen_words(&self) -> String {
        let (a, b) = self.chosen();
        self.typing().map_or(String::new(), |i| part(&read(&self.doc, i).0, a, b).into())
    }
    pub fn choose_all_words(&mut self) {
        if let Some(i) = self.typing() {
            self.go_to(0, false);
            self.go_to(read(&self.doc, i).0.chars().count(), true)
        }
    }
    fn go_to(&mut self, at: usize, choose: bool) {
        // What is typed next is another step.
        self.doc.commit();
        if let Some(t) = &mut self.typing {
            t.at = at;
            if !choose {
                t.anchor = at
            }
            (t.ends, t.goal, t.composing) = (false, None, 0);
            t.next.clear()
        }
    }

    // ---- typing

    /// Puts words where the caret is, in place of what is chosen.
    pub fn type_words(&mut self, words: &str) {
        let words = words.replace("\r\n", "\n").replace('\r', "\n");
        // A path is one line.
        let words = if self.typing().is_some_and(|i| self.doc.text_path(i).is_some()) { words.replace('\n', " ") } else { words };
        let words: String = words.chars().filter(|c| matches!(c, '\n' | '\t') || !c.is_control()).collect();
        self.compose_over();
        if words.is_empty() {
            return;
        }
        // An empty item ends its list.
        if words == "\n" && self.starts_item(true) {
            self.nest_items(false);
            return;
        }
        let (a, b) = self.chosen();
        if a != b {
            self.doc.commit()
        }
        self.put_words(&words);
        if words.ends_with(char::is_whitespace) {
            self.doc.commit()
        }
    }
    /// Shows letters an input method has not settled on; they replace those of the last time.
    pub fn compose(&mut self, words: &str) {
        self.compose_over();
        if words.is_empty() {
            return;
        }
        self.put_words(words);
        if let Some(t) = &mut self.typing {
            t.composing = words.chars().count()
        }
    }
    fn compose_over(&mut self) {
        if let Some(t) = &mut self.typing && t.composing > 0 {
            t.anchor = t.at - t.composing.min(t.at);
            t.composing = 0;
            self.put_words("")
        }
    }
    /// Takes out what is chosen, or what is before the caret, or after it.
    pub fn erase(&mut self, back: bool, reach: Reach, s: &impl Sight) {
        let Some(id) = self.typing() else { return };
        self.compose_over();
        let (a, b) = self.chosen();
        if back && self.starts_item(false) {
            self.nest_items(false);
            return;
        }
        if a == b {
            let to = match (reach, back) {
                (Reach::All, _) => self.edge(s.letters(), !back).0,
                _ => beside(&read(&self.doc, id).0, a, back, reach == Reach::Word),
            };
            if to == a {
                return;
            }
            if let Some(t) = &mut self.typing {
                t.anchor = to
            }
        }
        self.doc.commit();
        self.put_words("");
        self.doc.commit()
    }
    /// Has every blank typed be seen, and takes out those that were not.
    pub(crate) fn keep_blanks(&mut self, label: &str) {
        let Some(id) = self.typing() else { return };
        let kept = white_space(&self.doc, id);
        if drops_blanks(&kept) {
            if !self.doc.is_editing() {
                self.doc.begin(label)
            }
            let places = self.typing.as_ref().map_or([0; 2], |t| [t.at, t.anchor]);
            let [at, anchor] = drop_blanks(&mut self.doc, id, places);
            let own = self.doc.style(id, "white-space").to_string();
            self.doc.set_style(id, "white-space", if kept == "nowrap" { "pre" } else { "pre-wrap" });
            if let Some(t) = &mut self.typing {
                (t.at, t.anchor) = (at, anchor);
                t.blanks.get_or_insert(own);
            }
        }
    }
    fn put_words(&mut self, words: &str) {
        let Some(id) = self.typing() else { return };
        if !self.doc.is_editing() {
            self.doc.begin("Edit text")
        }
        self.keep_blanks("Edit text");
        let (a, b) = self.chosen();
        replace(&mut self.doc, id, a, b, words);
        if let Some(t) = &mut self.typing {
            t.at = a + words.chars().count();
            (t.anchor, t.ends, t.goal) = (t.at, false, None);
            if !words.is_empty() {
                let next = std::mem::take(&mut t.next);
                let (to, css) = (t.at, next.iter().map(|n| (n.0.as_str(), n.1.as_str())).collect::<Vec<_>>());
                if !css.is_empty() {
                    dress_part(&mut self.doc, id, a, to, &css)
                }
            }
        }
    }
    /// What was asked for the next words with a caret alone, as CSS declarations.
    pub fn next_words(&self) -> &[(String, String)] {
        self.typing.as_ref().map_or(&[], |t| &t.next)
    }
    pub(crate) fn dress_next(&mut self, css: &Css) {
        if let Some(t) = &mut self.typing {
            t.next.retain(|n| css.iter().all(|c| c.0 != n.0));
            t.next.extend(css.iter().map(|c| (c.0.to_string(), c.1.to_string())))
        }
    }
    /// Undo and redo while typing. The caret goes after what changed.
    pub(crate) fn type_back(&mut self, again: bool) -> Option<String> {
        let (id, first) = self.typing.as_ref().map(|t| (t.id, t.steps + t.new as usize))?;
        self.doc.commit();
        if !again && self.doc.steps() <= first {
            return None;
        }
        let before: Vec<char> = read(&self.doc, id).0.chars().collect();
        let s = if again { self.doc.redo() } else { self.doc.undo() };
        self.tidy();
        if self.typing().is_none() {
            return s;
        }
        let now: Vec<char> = read(&self.doc, id).0.chars().collect();
        let start = before.iter().zip(&now).take_while(|(a, b)| a == b).count();
        let end = before[start..].iter().rev().zip(now[start..].iter().rev()).take_while(|(a, b)| a == b).count();
        self.go_to(now.len() - end, false);
        s
    }

    // ---- going about

    pub fn go(&mut self, s: &impl Sight, to: Go, reach: Reach, choose: bool) {
        let Some(id) = self.typing() else { return };
        let words = read(&self.doc, id).0;
        let long = words.chars().count();
        let (a, b) = self.chosen();
        let at = self.typing.as_ref().map_or(0, |t| t.at);
        match to {
            Go::Left | Go::Right if reach != Reach::All => {
                let back = to == Go::Left;
                // Without Shift, it leaves what is chosen by that side.
                let leaves = a != b && !choose && reach == Reach::One;
                self.go_to(if leaves { if back { a } else { b } } else { beside(&words, at, back, reach == Reach::Word) }, choose)
            }
            Go::Left | Go::Right | Go::Start | Go::End => {
                let (to, ends) = self.edge(s.letters(), matches!(to, Go::Right | Go::End));
                self.go_to(to.min(long), choose);
                if let Some(t) = &mut self.typing {
                    t.ends = ends
                }
            }
            Go::Up | Go::Down => {
                let down = to == Go::Down;
                let last = if down { long } else { 0 };
                if reach == Reach::All {
                    return self.go_to(last, choose);
                }
                let l = s.letters();
                let found = self.caret_in(l).and_then(|(i, x)| {
                    let goal = self.typing.as_ref().and_then(|t| t.goal).unwrap_or(x);
                    let rows = rows(l);
                    let row = rows.iter().position(|r| r.contains(&i))?;
                    let next = rows.get(if down { row + 1 } else { row.wrapping_sub(1) })?.clone();
                    Some((nearest(l, next.clone(), goal), goal, l[next].last()?.to))
                });
                match found {
                    Some((to, goal, end)) => {
                        self.go_to(to.min(long), choose);
                        if let Some(t) = &mut self.typing {
                            (t.goal, t.ends) = (Some(goal), to == end)
                        }
                    }
                    None => self.go_to(last, choose),
                }
            }
        }
    }
    /// The start or the end of the caret's line, and whether that is also the start of the next one.
    fn edge(&self, l: &[Letters], end: bool) -> (usize, bool) {
        let at = self.typing.as_ref().map_or(0, |t| t.at);
        let Some((i, _)) = self.caret_in(l) else { return (at, false) };
        let Some(row) = rows(l).into_iter().find(|r| r.contains(&i)) else { return (at, false) };
        let row = &l[row];
        if end { (row.iter().map(|l| l.to).max().unwrap_or(at), true) } else { (row.iter().map(|l| l.from).min().unwrap_or(at), false) }
    }
    /// The piece the caret is on, and how far along its line.
    fn caret_in(&self, l: &[Letters]) -> Option<(usize, f64)> {
        let t = self.typing.as_ref()?;
        let on = |l: &Letters| l.from <= t.at && t.at <= l.to;
        let i = if t.ends { l.iter().position(on) } else { l.iter().rposition(on) };
        // Letters just typed are not there yet.
        let i = i.or_else(|| l.iter().rposition(|l| l.from <= t.at)).or(if l.is_empty() { None } else { Some(0) })?;
        Some((i, along(&l[i], t.at)))
    }

    // ---- the pointer

    /// A point of the canvas is on the text being typed in.
    pub fn is_on_words(&self, s: &impl Sight, at: (f32, f32)) -> bool {
        let Some(id) = self.typing() else { return false };
        let inside = s.frame_of(&self.doc, id).is_some_and(|f| f.back(pt(at.0, at.1)).is_some_and(|p| f.r.grown(2.0).holds(p.x as f32, p.y as f32)));
        // Along a path, letters stand out of the box.
        let on = |p: Pt| s.letters().iter().any(|l| matrix(l).back().is_some_and(|m| {
            let p = m.on(p);
            l.rect.grown(2.0).holds(p.x as f32, p.y as f32)
        }));
        inside || self.origin(s).is_some_and(|o| on(pt(at.0, at.1) - o)) || s.hits(at.0, at.1, 0.0).first().is_some_and(|h| self.doc.is_inside(*h, id))
    }
    /// A press on the words, or the pointer that goes on: the place, the word, or everything.
    pub(crate) fn press_words(&mut self, s: &impl Sight, at: (f32, f32), clicks: u8, choose: bool) {
        let Some(id) = self.typing() else { return };
        let Some((to, ends)) = self.origin(s).and_then(|o| under(s.letters(), pt(at.0, at.1) - o)) else { return };
        let words = read(&self.doc, id).0;
        match clicks {
            2 => {
                let b = byte(&words, to);
                let mut all = words.split_word_bound_indices().map(|(i, w)| i..i + w.len());
                let Some(w) = all.find(|w| w.contains(&b) || w.end == words.len()) else { return };
                let place = |b: usize| words[..b].chars().count();
                self.go_to(place(w.start), false);
                self.go_to(place(w.end), true)
            }
            3 => self.choose_all_words(),
            _ => {
                self.go_to(to.min(words.chars().count()), choose);
                if let Some(t) = &mut self.typing {
                    t.ends = ends
                }
            }
        }
    }
    fn origin(&self, s: &impl Sight) -> Option<Pt> {
        let b = s.rect_of(&self.doc, self.doc.artboard_of(self.typing()?)?)?;
        Some(pt(b.x, b.y))
    }

    // ---- what is drawn

    /// The two ends of the caret on the canvas; none while words are chosen.
    pub fn caret(&self, s: &impl Sight) -> Option<(Pt, Pt)> {
        let (a, b) = self.chosen();
        let (i, x) = self.caret_in(s.letters()).filter(|_| a == b)?;
        let (l, o) = (&s.letters()[i], self.origin(s)?);
        Some((place(l, x, 0.0) + o, place(l, x, 1.0) + o))
    }
    /// What covers the chosen words on the canvas: for each piece of line, its middle from one end to
    /// the other, and how thick it is.
    pub fn chosen_lines(&self, s: &impl Sight) -> Vec<(Pt, Pt, f64)> {
        let (a, b) = self.chosen();
        self.bands(s, a, b, 0.5)
    }
    /// Lines under the letters being composed.
    pub fn composing_lines(&self, s: &impl Sight) -> Vec<(Pt, Pt)> {
        let Some(t) = &self.typing else { return vec![] };
        self.bands(s, t.at - t.composing.min(t.at), t.at, 0.95).into_iter().map(|b| (b.0, b.1)).collect()
    }
    fn bands(&self, s: &impl Sight, a: usize, b: usize, across: f64) -> Vec<(Pt, Pt, f64)> {
        let Some(o) = self.origin(s).filter(|_| a < b) else { return vec![] };
        let band = |l: &Letters| {
            let (from, to) = (a.max(l.from), b.min(l.to));
            let blank = l.from == l.to && a <= l.from && l.from < b;
            if from >= to && !blank {
                return None;
            }
            let x = along(l, from);
            // An empty line shows that it is chosen.
            let end = if blank { x + breadth(l) * 0.3 } else { along(l, to) };
            Some((place(l, x, across) + o, place(l, end, across) + o, place(l, x, 0.0).dist(place(l, x, 1.0))))
        };
        s.letters().iter().filter_map(band).collect()
    }
}

/// The place a character or a word further. A letter and its accents go together.
fn beside(s: &str, at: usize, back: bool, word: bool) -> usize {
    let b = byte(s, at);
    let far = |parts: &mut dyn Iterator<Item = &str>| {
        let mut n = 0;
        for w in parts {
            n += w.chars().count();
            if !w.trim().is_empty() {
                break;
            }
        }
        n
    };
    let n = match (back, word) {
        (true, true) => far(&mut s[..b].split_word_bounds().rev()),
        (false, true) => far(&mut s[b..].split_word_bounds()),
        (true, false) => s[..b].graphemes(true).next_back().map_or(0, |g| g.chars().count()),
        (false, false) => s[b..].graphemes(true).next().map_or(0, |g| g.chars().count()),
    };
    if back { at - n } else { at + n }
}

// ---- letters

fn matrix(l: &Letters) -> Matrix {
    let m = l.matrix.map(f64::from);
    Matrix { a: m[0], b: m[3], c: m[1], d: m[4], e: m[2], f: m[5] }
}
/// Where its line starts, along it and across it, and how thick it is.
fn sides(l: &Letters) -> (f64, f64) {
    if l.upright { (l.rect.y.into(), l.rect.x.into()) } else { (l.rect.x.into(), l.rect.y.into()) }
}
fn breadth(l: &Letters) -> f64 {
    (if l.upright { l.rect.w } else { l.rect.h }).into()
}
/// How far along the line a character starts.
fn along(l: &Letters, at: usize) -> f64 {
    let i = at.clamp(l.from, l.to.max(l.from)) - l.from;
    sides(l).0 + l.xs.get(i).or(l.xs.last()).map_or(0.0, |x| f64::from(*x))
}
/// A point of a line, from the artboard's corner.
fn place(l: &Letters, along: f64, across: f64) -> Pt {
    let y = sides(l).1 + breadth(l) * across;
    matrix(l).on(if l.upright { pt(y, along) } else { pt(along, y) })
}
/// The pieces of each line: those that stand side by side.
fn rows(l: &[Letters]) -> Vec<Range<usize>> {
    let mut out: Vec<Range<usize>> = vec![];
    for (i, now) in l.iter().enumerate() {
        let mid = sides(now).1 + breadth(now) / 2.0;
        let same = out.last().is_some_and(|r| {
            let first = &l[r.start];
            let (top, thick) = (sides(first).1, breadth(first));
            // Two empty lines, or one after a break, can touch.
            now.from != now.to && (mid > top && mid < top + thick || (top + thick / 2.0 - mid).abs() < breadth(now) / 2.0)
        });
        match out.last_mut() {
            Some(r) if same => r.end = i + 1,
            _ => out.push(i..i + 1),
        }
    }
    out
}
/// The place of a line nearest to how far along it.
fn nearest(l: &[Letters], row: Range<usize>, goal: f64) -> usize {
    let places = l[row].iter().flat_map(|l| (l.from..=l.to).map(|i| (i, (along(l, i) - goal).abs())));
    places.min_by(|a, b| a.1.total_cmp(&b.1)).map_or(0, |p| p.0)
}
/// The place under a point, and whether it is at the end of its line.
fn under(l: &[Letters], p: Pt) -> Option<(usize, bool)> {
    // Along a path each letter is turned its own way: the nearest side of a letter tells.
    if l.windows(2).any(|w| w[0].matrix != w[1].matrix) {
        let sides = l.iter().flat_map(|l| (l.from..=l.to).map(|i| (i, place(l, along(l, i), 0.5).dist(p))));
        return sides.min_by(|a, b| a.1.total_cmp(&b.1)).map(|s| (s.0, false));
    }
    let mut best: Option<(f64, usize, f64)> = None;
    for (i, l) in l.iter().enumerate() {
        let Some(q) = matrix(l).back().map(|m| m.on(p)) else { continue };
        let (x, y) = if l.upright { (q.y, q.x) } else { (q.x, q.y) };
        let top = sides(l).1;
        let far = (top - y).max(y - top - breadth(l)).max(0.0);
        if best.is_none_or(|b| far < b.0) {
            best = Some((far, i, x))
        }
    }
    let (_, i, x) = best?;
    let row = rows(l).into_iter().find(|r| r.contains(&i))?;
    let to = nearest(l, row.clone(), x);
    Some((to, l[row].last().is_some_and(|l| l.to == to)))
}
