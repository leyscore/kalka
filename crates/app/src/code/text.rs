// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A text being edited as code: several carets, folded lines, its own undo. It knows nothing of the window.
use kalka_ui::{Key, Mods};
use std::cmp::Ordering;

/// A caret, and the other end of what it chose.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Caret {
    pub anchor: usize,
    pub at: usize,
    /// The column it goes up and down in, until it goes elsewhere.
    pub col: Option<usize>,
}
impl Caret {
    pub fn new(at: usize) -> Caret {
        Caret { anchor: at, at, col: None }
    }
    pub fn of(anchor: usize, at: usize) -> Caret {
        Caret { anchor, at, col: None }
    }
    pub fn range(&self) -> (usize, usize) {
        (self.at.min(self.anchor), self.at.max(self.anchor))
    }
    pub fn is_bare(&self) -> bool {
        self.at == self.anchor
    }
}

/// Bytes `from` to `to` give way to `new`.
#[derive(Clone, PartialEq, Debug)]
pub struct Change {
    pub from: usize,
    pub to: usize,
    pub new: String,
}
/// Where a place is after changes in order. One in what went stands at its end.
pub fn moved(at: usize, all: &[Change]) -> usize {
    let mut by = 0isize;
    for c in all {
        match at.cmp(&c.to) {
            Ordering::Less if at <= c.from => break,
            Ordering::Less => return (c.from as isize + by) as usize + c.new.len(),
            _ => by += c.new.len() as isize - (c.to - c.from) as isize,
        }
    }
    (at as isize + by) as usize
}

/// A line of the panel: a line of the code, or a part of one that is too long for it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Row {
    /// The line it is of, from 0.
    pub line: usize,
    pub from: usize,
    pub to: usize,
    pub is_first: bool,
    pub is_last: bool,
}

struct Step {
    /// Changes one after the other, each list in the order of the text and with what was there.
    lists: Vec<(Vec<Change>, Vec<String>)>,
    before: Vec<Caret>,
    after: Vec<Caret>,
    typing: bool,
}

/// How far one key goes.
#[derive(Clone, Copy, PartialEq)]
enum Far {
    One,
    Word,
    Edge,
}

#[derive(Default)]
pub struct Code {
    text: String,
    /// In order, none over another. Never empty once there is a text.
    carets: Vec<Caret>,
    /// The caret that shows, the last one placed.
    main: usize,
    /// Where each line begins.
    lines: Vec<usize>,
    /// Lines whose inside is hidden, by where they begin.
    folds: Vec<usize>,
    rows: Vec<Row>,
    cols: usize,
    stale: bool,
    past: Vec<Step>,
    future: Vec<Step>,
    /// Goes up with every change of the text.
    pub version: u64,
    /// The letters an input method is making, at the main caret.
    pub composing: String,
}

/// How many columns a character takes.
pub fn width(c: char) -> usize {
    match c as u32 {
        0x9 => 2,
        0..0x300 => 1,
        0x300..0x370 | 0x200b..0x2010 | 0xfe00..0xfe10 => 0,
        0x1100..0x1160 | 0x2e80..0xa4d0 | 0xac00..0xd7a4 | 0xf900..0xfb00 | 0xfe30..0xfe70 | 0xff00..0xff61 | 0x1f000.. => 2,
        _ => 1,
    }
}
fn is_word(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '$'
}
fn closer(c: char) -> Option<char> {
    Some(match c {
        '{' => '}',
        '(' => ')',
        '[' => ']',
        '"' | '\'' | '`' => c,
        _ => return None,
    })
}
const INDENT: &str = "  ";

impl Code {
    pub fn text(&self) -> &str {
        &self.text
    }
    pub fn carets(&self) -> &[Caret] {
        &self.carets
    }
    pub fn main(&self) -> Caret {
        self.carets.get(self.main).copied().unwrap_or_default()
    }
    /// Another text, that no undo takes back. The carets stay on their lines as far as there are.
    pub fn set(&mut self, text: String) {
        if text == self.text && !self.lines.is_empty() {
            return;
        }
        let place = |c: usize| (self.line_of(c), c - self.lines.get(self.line_of(c)).copied().unwrap_or(0));
        let main = place(self.main().at);
        let folds: Vec<usize> = self.folds.iter().map(|f| self.line_of(*f)).collect();
        self.text = text;
        self.renew();
        let at = self.lines.get(main.0).map_or(0, |l| self.floor((l + main.1).min(self.end_of(main.0))));
        self.carets = vec![Caret::new(at)];
        self.main = 0;
        self.folds = folds.iter().filter_map(|l| self.lines.get(*l)).copied().collect();
        self.past.clear();
        self.future.clear()
    }
    fn renew(&mut self) {
        self.lines = std::iter::once(0).chain(self.text.bytes().enumerate().filter(|b| b.1 == b'\n').map(|b| b.0 + 1)).collect();
        self.stale = true;
        self.version += 1
    }
    fn floor(&self, at: usize) -> usize {
        self.text.floor_char_boundary(at)
    }

    // ---- lines and rows

    pub fn line_of(&self, at: usize) -> usize {
        self.lines.partition_point(|l| *l <= at).saturating_sub(1)
    }
    /// Where a line ends, its break left out.
    fn end_of(&self, line: usize) -> usize {
        self.lines.get(line + 1).map_or(self.text.len(), |n| n - 1)
    }
    fn line(&self, line: usize) -> &str {
        &self.text[self.lines[line]..self.end_of(line)]
    }
    /// How far in a line begins; `None` for an empty one.
    fn depth(&self, line: usize) -> Option<usize> {
        let l = self.line(line);
        let n = l.len() - l.trim_start().len();
        (n < l.len()).then_some(n)
    }
    /// The last line that folding this one hides, when there is something further in.
    pub fn folds_to(&self, line: usize) -> Option<usize> {
        let depth = self.depth(line)?;
        let mut last = None;
        for l in line + 1..self.lines.len() {
            match self.depth(l) {
                Some(d) if d <= depth => break,
                Some(_) => last = Some(l),
                None => {}
            }
        }
        last
    }
    pub fn is_folded(&self, line: usize) -> bool {
        self.folds.contains(&self.lines[line])
    }
    pub fn fold(&mut self, line: usize) {
        let from = self.lines[line];
        match self.folds.iter().position(|f| *f == from) {
            Some(i) => {
                self.folds.remove(i);
            }
            None => {
                let Some(last) = self.folds_to(line) else { return };
                self.folds.push(from);
                // A caret in what is hidden comes out of it.
                let (a, b) = (self.end_of(line), self.end_of(last));
                for c in &mut self.carets {
                    if c.at > a && c.at <= b || c.anchor > a && c.anchor <= b {
                        *c = Caret::new(a)
                    }
                }
                self.tidy()
            }
        }
        self.stale = true
    }
    /// Opens what hides a place.
    fn unfold(&mut self, at: usize) {
        let line = self.line_of(at);
        let hides = |f: &usize| {
            let l = self.line_of(*f);
            l < line && self.folds_to(l).is_some_and(|e| line <= e)
        };
        let folds: Vec<usize> = self.folds.iter().copied().filter(|f| !hides(f)).collect();
        if folds.len() != self.folds.len() {
            self.folds = folds;
            self.stale = true
        }
    }
    /// Cuts the lines so that none is wider than this many columns.
    pub fn lay_out(&mut self, cols: usize) {
        let cols = cols.max(8);
        if !self.stale && cols == self.cols {
            return;
        }
        (self.cols, self.stale) = (cols, false);
        let mut rows = std::mem::take(&mut self.rows);
        rows.clear();
        let mut line = 0;
        while line < self.lines.len() {
            let (start, end) = (self.lines[line], self.end_of(line));
            let first = rows.len();
            let mut from = start;
            while end - from > cols / 2 {
                // The place after the last space that fits, or where the width ends.
                let (mut used, mut cut, mut full) = (0, None, None);
                for (i, c) in self.text[from..end].char_indices() {
                    used += width(c);
                    if used > cols && c != ' ' {
                        full = Some(from + i.max(1));
                        break;
                    }
                    if c == ' ' && !self.text[from..from + i].trim_start().is_empty() {
                        cut = Some(from + i + 1)
                    }
                }
                let Some(full) = full else { break };
                let to = cut.unwrap_or_else(|| self.text.ceil_char_boundary(full));
                rows.push(Row { line, from, to, is_first: from == start, is_last: false });
                from = to
            }
            if from < end || rows.len() == first {
                rows.push(Row { line, from, to: end, is_first: from == start, is_last: true })
            }
            if let Some(r) = rows.last_mut() {
                r.is_last = true
            }
            line = if self.folds.binary_search(&start).is_ok() || self.folds.contains(&start) { self.folds_to(line).unwrap_or(line) + 1 } else { line + 1 }
        }
        self.rows = rows
    }
    pub fn rows(&self) -> &[Row] {
        &self.rows
    }
    /// The row and the column of a place.
    pub fn place(&self, at: usize) -> (usize, usize) {
        let row = self.rows.partition_point(|r| r.from <= at).saturating_sub(1);
        let Some(r) = self.rows.get(row) else { return (0, 0) };
        (row, self.text[r.from..at.clamp(r.from, r.to)].chars().map(width).sum())
    }
    /// The place nearest to a column of a row.
    pub fn at(&self, row: usize, col: f32) -> usize {
        let Some(r) = self.rows.get(row.min(self.rows.len().saturating_sub(1))) else { return 0 };
        let mut used = 0.0;
        for (i, c) in self.text[r.from..r.to].char_indices() {
            let w = width(c) as f32;
            if col < used + w / 2.0 {
                return r.from + i;
            }
            used += w
        }
        // The end of a row that goes on is the start of the next one.
        if r.is_last { r.to } else { self.text[..r.to].char_indices().next_back().map_or(r.to, |c| c.0) }
    }

    // ---- carets

    /// In order, and one where several met.
    fn tidy(&mut self) {
        let main = self.main();
        self.carets.sort_by_key(|c| (c.range(), c.at));
        self.carets.dedup_by(|b, a| {
            let ((af, at), (bf, bt)) = (a.range(), b.range());
            let same = bf < at || bf == at && (a.is_bare() || b.is_bare());
            if same {
                let (from, to) = (af.min(bf), at.max(bt));
                let back = a.at < a.anchor || b.at < b.anchor;
                *a = Caret { col: a.col, ..if back { Caret::of(to, from) } else { Caret::of(from, to) } }
            }
            same
        });
        self.main = self.carets.iter().position(|c| c.range().0 <= main.at && main.at <= c.range().1).unwrap_or(0)
    }
    /// One caret, with what it chose.
    pub fn choose(&mut self, c: Caret) {
        let c = Caret { anchor: self.floor(c.anchor), at: self.floor(c.at), col: None };
        self.carets = vec![c];
        self.main = 0;
        self.unfold(c.at);
        self.pause()
    }
    /// Another caret beside those there are; pressing on one takes it away.
    pub fn add(&mut self, at: usize) {
        if self.carets.len() > 1
            && let Some(i) = self.carets.iter().position(|c| c.at == at && c.is_bare())
        {
            self.carets.remove(i);
            self.main = 0;
            return;
        }
        self.carets.push(Caret::new(at));
        self.main = self.carets.len() - 1;
        self.tidy();
        self.pause()
    }
    /// Moves the end of the main caret, as a drag does.
    pub fn stretch(&mut self, at: usize) {
        if let Some(c) = self.carets.get_mut(self.main) {
            (c.at, c.col) = (at, None)
        }
        self.tidy()
    }
    /// The word around a place.
    pub fn word_at(&self, at: usize) -> (usize, usize) {
        let here = |c: Option<char>| c.is_some_and(is_word);
        let (mut a, mut b) = (at, at);
        while here(self.text[..a].chars().next_back()) {
            a -= self.text[..a].chars().next_back().map_or(0, char::len_utf8)
        }
        while here(self.text[b..].chars().next()) {
            b += self.text[b..].chars().next().map_or(0, char::len_utf8)
        }
        (a, b)
    }
    /// The whole line around a place, its break with it.
    pub fn line_at(&self, at: usize) -> (usize, usize) {
        let l = self.line_of(at);
        (self.lines[l], (self.end_of(l) + 1).min(self.text.len()))
    }
    /// The next place that says what is chosen gets a caret too.
    pub fn choose_next(&mut self) {
        if self.carets.iter().any(Caret::is_bare) {
            for i in 0..self.carets.len() {
                let (a, b) = self.word_at(self.carets[i].at);
                self.carets[i] = Caret::of(a, b)
            }
            return self.tidy();
        }
        let (a, b) = self.main().range();
        let what = self.text[a..b].to_string();
        let is_free = |at: &usize| self.carets.iter().all(|c| c.range().0 != *at);
        let next = self.text[b..].match_indices(&what).map(|m| m.0 + b).find(is_free).or_else(|| self.text[..a].match_indices(&what).map(|m| m.0).find(is_free));
        let Some(at) = next else { return };
        self.unfold(at);
        self.carets.push(Caret::of(at, at + what.len()));
        self.main = self.carets.len() - 1;
        self.tidy()
    }
    pub fn choose_all(&mut self) {
        self.choose(Caret::of(0, self.text.len()))
    }
    /// Leaves one caret with nothing chosen; `false` when it was so already.
    pub fn calm(&mut self) -> bool {
        if self.carets.len() > 1 {
            self.carets = vec![self.main()];
            self.main = 0;
        } else if !self.main().is_bare() {
            self.carets = vec![Caret::new(self.main().at)]
        } else {
            return false;
        }
        true
    }
    /// What is chosen, a line for each caret; the lines of the carets when nothing is.
    pub fn chosen(&self) -> String {
        if self.carets.iter().all(Caret::is_bare) {
            let mut lines: Vec<(usize, usize)> = self.carets.iter().map(|c| self.line_at(c.at)).collect();
            lines.dedup();
            let all: String = lines.iter().map(|l| &self.text[l.0..l.1]).collect();
            return if all.ends_with('\n') || all.is_empty() { all } else { all + "\n" };
        }
        self.carets.iter().filter(|c| !c.is_bare()).map(|c| &self.text[c.range().0..c.range().1]).collect::<Vec<_>>().join("\n")
    }

    // ---- changes

    /// What is typed next is a step of its own.
    fn pause(&mut self) {
        if let Some(s) = self.past.last_mut() {
            s.typing = false
        }
    }
    /// Makes changes, in order and apart from each other, and says where the carets are then.
    fn change(&mut self, all: Vec<Change>, carets: impl FnOnce(&[Change], &[Caret]) -> Vec<Caret>, typing: bool) {
        let before = self.carets.clone();
        let was = all.iter().map(|c| self.text[c.from..c.to].to_string()).collect();
        self.put(&all);
        self.carets = carets(&all, &before);
        self.main = self.main.min(self.carets.len().saturating_sub(1));
        self.tidy();
        self.future.clear();
        let after = self.carets.clone();
        match self.past.last_mut().filter(|s| typing && s.typing && s.after == before) {
            Some(s) => {
                s.lists.push((all, was));
                s.after = after
            }
            None => self.past.push(Step { lists: vec![(all, was)], before, after, typing }),
        }
        if self.past.len() > 500 {
            self.past.remove(0);
        }
        self.unfold(self.main().at)
    }
    fn put(&mut self, all: &[Change]) {
        for c in all.iter().rev() {
            self.text.replace_range(c.from..c.to, &c.new)
        }
        self.renew();
        // A fold stays with its line, whatever is written before it there.
        let folds = self.folds.iter().map(|f| self.lines[self.line_of(moved(*f, all))]).collect();
        self.folds = folds;
        self.folds.dedup()
    }
    pub fn undo(&mut self) -> bool {
        let Some(s) = self.past.pop() else { return false };
        for (all, was) in s.lists.iter().rev() {
            let mut by = 0isize;
            let back: Vec<Change> = all
                .iter()
                .zip(was)
                .map(|(c, w)| {
                    let from = (c.from as isize + by) as usize;
                    by += c.new.len() as isize - (c.to - c.from) as isize;
                    Change { from, to: from + c.new.len(), new: w.clone() }
                })
                .collect();
            self.put(&back)
        }
        self.carets = s.before.clone();
        self.main = 0;
        self.future.push(s);
        self.unfold(self.main().at);
        true
    }
    pub fn redo(&mut self) -> bool {
        let Some(s) = self.future.pop() else { return false };
        for (all, _) in &s.lists {
            self.put(all)
        }
        self.carets = s.after.clone();
        self.main = 0;
        self.past.push(s);
        self.unfold(self.main().at);
        true
    }
    /// Other words in place of parts of the text, one step.
    pub fn replace(&mut self, all: Vec<Change>) {
        if !all.is_empty() {
            self.change(all, |all, c| c.iter().map(|c| Caret::new(moved(c.at, all))).collect(), false);
            self.pause()
        }
    }
    /// Each caret writes; `one` gives what, by its number.
    fn write(&mut self, one: impl Fn(usize) -> String, typing: bool) {
        let all: Vec<Change> = self.carets.iter().enumerate().map(|(i, c)| Change { from: c.range().0, to: c.range().1, new: one(i) }).collect();
        self.change(all, ends, typing)
    }
    /// Letters typed, with the pairs that code closes.
    pub fn type_in(&mut self, s: &str) {
        let mut letters = s.chars();
        if let (Some(c), None) = (letters.next(), letters.next()) {
            let next = |at: usize| self.text[at..].chars().next();
            let bare = self.carets.iter().all(Caret::is_bare);
            // The one that closes is there already.
            if matches!(c, '}' | ')' | ']' | '"' | '\'' | '`') && bare && self.carets.iter().all(|k| next(k.at) == Some(c)) {
                self.carets.iter_mut().for_each(|k| *k = Caret::new(k.at + 1));
                return;
            }
            if let Some(z) = closer(c) {
                if !bare {
                    let around: Vec<Change> = self
                        .carets
                        .iter()
                        .flat_map(|k| {
                            let (a, b) = k.range();
                            [Change { from: a, to: a, new: c.into() }, Change { from: b, to: b, new: z.into() }]
                        })
                        .collect();
                    // What was chosen stays so, inside.
                    let inside = |_: &[Change], was: &[Caret]| was.iter().enumerate().map(|(i, k)| Caret::of(k.anchor + i * 2 + 1, k.at + i * 2 + 1)).collect();
                    return self.change(around, inside, false);
                }
                let free = |k: &Caret| {
                    let after = next(k.at).is_none_or(|n| n.is_whitespace() || "})]>;,/".contains(n));
                    after && (c != z || !self.text[..k.at].chars().next_back().is_some_and(|p| is_word(p) || p == c))
                };
                if self.carets.iter().all(free) {
                    self.write(|_| format!("{c}{z}"), true);
                    self.carets.iter_mut().for_each(|k| *k = Caret::new(k.at - 1));
                    if let Some(s) = self.past.last_mut() {
                        s.after = self.carets.clone()
                    }
                    return;
                }
            }
        }
        self.write(|_| s.into(), !s.starts_with(char::is_whitespace));
    }
    /// From the clipboard: a line for each caret when there are as many.
    pub fn paste(&mut self, s: &str) {
        let s: String = s.chars().filter(|c| matches!(c, '\n' | '\t') || !c.is_control()).collect();
        let lines: Vec<&str> = s.lines().collect();
        if self.carets.len() > 1 && lines.len() == self.carets.len() {
            self.write(|i| lines[i].into(), false)
        } else {
            self.write(|_| s.clone(), false)
        }
        self.pause()
    }
    /// What `chosen` gives is taken out.
    pub fn cut(&mut self) {
        if self.carets.iter().all(Caret::is_bare) {
            for i in 0..self.carets.len() {
                let (a, b) = self.line_at(self.carets[i].at);
                self.carets[i] = Caret::of(a, b)
            }
            self.tidy()
        }
        self.write(|_| String::new(), false);
        self.pause()
    }
    /// One name in place of the word that begins at `from`, at every caret.
    pub fn complete(&mut self, from: usize, name: &str) {
        let back = self.main().at.saturating_sub(from);
        let word = &self.text[from..self.main().at];
        let all: Vec<Change> = self
            .carets
            .iter()
            .map(|c| {
                let a = c.at.checked_sub(back).filter(|a| self.text.get(*a..c.at) == Some(word)).unwrap_or(c.at);
                Change { from: a, to: c.at, new: name.into() }
            })
            .collect();
        self.change(all, ends, false);
        self.pause()
    }

    // ---- keys

    fn go(&self, at: usize, back: bool, far: Far) -> usize {
        let line = self.line_of(at);
        match far {
            Far::Edge if back => {
                let start = self.lines[line];
                let words = start + self.depth(line).unwrap_or(0);
                if at == words { start } else { words }
            }
            Far::Edge => self.end_of(line),
            Far::One if back => at - self.text[..at].chars().next_back().map_or(0, char::len_utf8),
            Far::One => at + self.text[at..].chars().next().map_or(0, char::len_utf8),
            Far::Word => {
                let kind = |c: char| if is_word(c) { 2 } else if c.is_whitespace() { 0 } else { 1 };
                let (mut at, mut inside) = (at, 0);
                loop {
                    let c = if back { self.text[..at].chars().next_back() } else { self.text[at..].chars().next() };
                    let Some(c) = c.filter(|c| inside == 0 || kind(*c) == inside) else { return at };
                    inside = kind(c);
                    at = if back { at - c.len_utf8() } else { at + c.len_utf8() }
                }
            }
        }
    }
    fn walk(&mut self, choose: bool, to: impl Fn(&Code, Caret) -> (usize, Option<usize>)) {
        let new: Vec<Caret> = self
            .carets
            .iter()
            .map(|c| {
                let (at, col) = to(self, *c);
                Caret { anchor: if choose { c.anchor } else { at }, at, col }
            })
            .collect();
        self.carets = new;
        self.tidy();
        self.pause();
        // What is folded is stepped over.
        for i in 0..self.carets.len() {
            let at = self.carets[i].at;
            let (row, _) = self.place(at);
            if self.rows.get(row).is_some_and(|r| at > r.to) {
                self.unfold(at)
            }
        }
    }
    fn erase(&mut self, back: bool, far: Far) {
        if !self.carets.iter().all(Caret::is_bare) {
            self.write(|_| String::new(), false);
            return;
        }
        let one = |c: &Caret| {
            let at = c.at;
            if back && far == Far::One {
                let before = &self.text[..at];
                let p = before.chars().next_back();
                // An empty pair goes at once, and so does a step of indentation.
                if p.and_then(closer).is_some_and(|z| self.text[at..].starts_with(z)) {
                    return (at - 1, at + 1);
                }
                let start = &before[self.lines[self.line_of(at)]..];
                if !start.is_empty() && start.len() % 2 == 0 && start.bytes().all(|b| b == b' ') {
                    return (at - 2, at);
                }
            }
            let to = if back && far == Far::Edge { self.lines[self.line_of(at)] } else { self.go(at, back, far) };
            (at.min(to), at.max(to))
        };
        let mut last = 0;
        let all: Vec<Change> = self
            .carets
            .iter()
            .map(one)
            .map(|(a, b)| {
                let from = a.max(last);
                last = b.max(from);
                Change { from, to: last, new: String::new() }
            })
            .collect();
        if all.iter().any(|c| c.from != c.to) {
            self.change(all, ends, true)
        }
    }
    fn enter(&mut self) {
        let one = |c: &Caret| {
            let (a, b) = c.range();
            let start = &self.text[self.lines[self.line_of(a)]..a];
            let depth: String = start.chars().take_while(|c| *c == ' ' || *c == '\t').collect();
            let said = start.trim_end();
            let tag = said.rfind('<').map_or("", |i| &said[i..]);
            let opens = said.ends_with(['{', '(', '[']) || said.ends_with('>') && !said.ends_with("/>") && !said.ends_with("=>") && !tag.starts_with("</") && !tag.is_empty() || said.ends_with("=>");
            let rest = &self.text[b..];
            let closes = opens && (rest.starts_with(['}', ')', ']']) || rest.starts_with("</"));
            let new = format!("\n{depth}{}", if opens { INDENT } else { "" });
            (new.len(), if closes { format!("{new}\n{depth}") } else { new })
        };
        let new: Vec<(usize, String)> = self.carets.iter().map(one).collect();
        let all: Vec<Change> = self.carets.iter().zip(&new).map(|(c, n)| Change { from: c.range().0, to: c.range().1, new: n.1.clone() }).collect();
        let back: Vec<usize> = new.iter().map(|n| n.1.len() - n.0).collect();
        self.change(all, |all, was| ends(all, was).iter().zip(back).map(|(c, b)| Caret::new(c.at - b)).collect(), false);
        self.pause()
    }
    /// The lines the carets are on.
    fn lines_chosen(&self) -> Vec<usize> {
        let mut out: Vec<usize> = self
            .carets
            .iter()
            .flat_map(|c| {
                let (a, b) = c.range();
                let last = self.line_of(b);
                // One that ends at the start of a line does not hold it.
                self.line_of(a)..=if b > a && self.lines[last] == b { last - 1 } else { last }
            })
            .collect();
        out.dedup();
        out
    }
    fn indent(&mut self, back: bool) {
        if !back && self.carets.iter().all(Caret::is_bare) {
            return self.write(|_| INDENT.into(), false);
        }
        let one = |l: usize| {
            let from = self.lines[l];
            if back {
                let n = self.line(l).bytes().take(INDENT.len()).take_while(|b| *b == b' ').count().max(usize::from(self.line(l).starts_with('\t')));
                Change { from, to: from + n, new: String::new() }
            } else {
                Change { from, to: from, new: if self.line(l).is_empty() { String::new() } else { INDENT.into() } }
            }
        };
        let all: Vec<Change> = self.lines_chosen().into_iter().map(one).filter(|c| c.from != c.to || !c.new.is_empty()).collect();
        self.around(all)
    }
    /// Changes lines and keeps what is chosen.
    fn around(&mut self, all: Vec<Change>) {
        if !all.is_empty() {
            self.change(all, |all, was| was.iter().map(|c| Caret::of(moved(c.anchor, all), moved(c.at, all))).collect(), false);
            self.pause()
        }
    }
    /// Lines of code become a comment, or no longer are one.
    fn comment(&mut self) {
        let lines: Vec<usize> = self.lines_chosen().into_iter().filter(|l| self.depth(*l).is_some()).collect();
        let at = |l: usize| self.lines[l] + self.depth(l).unwrap_or(0);
        let is = |l: usize| self.text[at(l)..].starts_with("//");
        let on = !lines.iter().all(|l| is(*l));
        let least = lines.iter().filter_map(|l| self.depth(*l)).min().unwrap_or(0);
        let one = |l: usize| {
            if on {
                let from = self.lines[l] + least;
                return Change { from, to: from, new: "// ".into() };
            }
            let from = at(l);
            Change { from, to: from + if self.text[from..].starts_with("// ") { 3 } else { 2 }, new: String::new() }
        };
        let all = lines.into_iter().map(one).collect();
        self.around(all)
    }

    /// What a key does; `false` when it is not one of a text. One that only reads leaves the text alone.
    pub fn key(&mut self, key: Key, m: Mods, writes: bool) -> bool {
        let mac = kalka_here::is_mac();
        // A word at a time: ⌥ on a Mac, Ctrl elsewhere. To the edge: ⌘ on a Mac.
        let far = match (mac, m.cmd, m.alt) {
            (true, true, _) => Far::Edge,
            (true, _, true) | (false, true, _) => Far::Word,
            _ => Far::One,
        };
        let last = self.rows.len().saturating_sub(1);
        match key {
            Key::Left | Key::Right => {
                let back = key == Key::Left;
                self.walk(m.shift, |t, c| {
                    let (a, b) = c.range();
                    let to = if a != b && !m.shift && far == Far::One { if back { a } else { b } } else { t.go(c.at, back, far) };
                    (to, None)
                })
            }
            Key::Home | Key::End if m.cmd => self.walk(m.shift, |t, _| (if key == Key::Home { 0 } else { t.text.len() }, None)),
            Key::Home | Key::End => self.walk(m.shift, |t, c| (t.go(c.at, key == Key::Home, Far::Edge), None)),
            Key::Up | Key::Down if mac && m.cmd => self.walk(m.shift, |t, _| (if key == Key::Up { 0 } else { t.text.len() }, None)),
            Key::Up | Key::Down | Key::PageUp | Key::PageDown => {
                let by: isize = match key {
                    Key::Up => -1,
                    Key::Down => 1,
                    Key::PageUp => -20,
                    _ => 20,
                };
                // One more caret, on the line above or under.
                if m.alt && (m.shift || m.cmd) && by.abs() == 1 {
                    let edge = if by < 0 { self.carets.first() } else { self.carets.last() }.copied().unwrap_or_default();
                    let (row, col) = self.place(edge.at);
                    let Some(to) = row.checked_add_signed(by).filter(|r| *r <= last) else { return true };
                    let at = self.at(to, col as f32);
                    self.carets.push(Caret::new(at));
                    self.main = self.carets.len() - 1;
                    self.tidy();
                    return true;
                }
                self.walk(m.shift, |t, c| {
                    let (row, col) = t.place(c.at);
                    let col = c.col.unwrap_or(col);
                    match row.checked_add_signed(by) {
                        Some(r) if r <= last => (t.at(r, col as f32), Some(col)),
                        Some(_) if by.abs() > 1 => (t.at(last, col as f32), Some(col)),
                        None if by.abs() > 1 => (t.at(0, col as f32), Some(col)),
                        Some(_) => (t.rows.get(last).map_or(0, |r| r.to), None),
                        None => (0, None),
                    }
                })
            }
            Key::Backspace | Key::Delete if writes => self.erase(key == Key::Backspace, far),
            Key::Enter if writes && !m.cmd => self.enter(),
            Key::Tab if writes && !m.cmd && !m.alt => self.indent(m.shift),
            Key::Char(']') if writes && m.cmd => self.indent(false),
            Key::Char('[') if writes && m.cmd => self.indent(true),
            Key::Char('/') if writes && m.cmd => self.comment(),
            Key::Char('a') if m.cmd => self.choose_all(),
            Key::Char('d') if m.cmd => self.choose_next(),
            Key::Char('z') if writes && m.cmd => {
                if m.shift { self.redo() } else { self.undo() };
            }
            Key::Char('y') if writes && m.cmd && !mac => {
                self.redo();
            }
            _ => return false,
        }
        true
    }

    // ---- finding

    /// Where words are, whatever their capitals unless `exact`.
    pub fn find(&self, words: &str, exact: bool) -> Vec<(usize, usize)> {
        if words.is_empty() {
            return vec![];
        }
        if exact {
            return self.text.match_indices(words).map(|(i, w)| (i, i + w.len())).collect();
        }
        let low = |c: char| c.to_lowercase().next().unwrap_or(c);
        let asked: Vec<char> = words.chars().map(low).collect();
        let mut out = vec![];
        let mut free = 0;
        for (i, c) in self.text.char_indices() {
            if i < free || low(c) != asked[0] {
                continue;
            }
            let mut said = self.text[i..].chars();
            let mut end = i;
            if asked.iter().all(|a| said.next().is_some_and(|c| {
                end += c.len_utf8();
                low(c) == *a
            })) {
                out.push((i, end));
                free = end
            }
        }
        out
    }
}
/// Each caret after what it wrote.
fn ends(all: &[Change], _: &[Caret]) -> Vec<Caret> {
    let mut by = 0isize;
    all.iter()
        .map(|c| {
            let at = (c.from as isize + by) as usize + c.new.len();
            by += c.new.len() as isize - (c.to - c.from) as isize;
            Caret::new(at)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `|` is a caret, `«` and `»` what one chose.
    fn code(s: &str) -> Code {
        let mut c = Code::default();
        let (mut text, mut carets, mut from) = (String::new(), vec![], 0);
        for l in s.chars() {
            match l {
                '|' => carets.push(Caret::new(text.len())),
                '«' => from = text.len(),
                '»' => carets.push(Caret::of(from, text.len())),
                l => text.push(l),
            }
        }
        c.set(text);
        c.carets = carets;
        c.lay_out(40);
        c
    }
    fn shown(c: &Code) -> String {
        let mut out = c.text.clone();
        for k in c.carets.iter().rev() {
            if k.is_bare() {
                out.insert(k.at, '|')
            } else {
                out.insert(k.range().1, '»');
                out.insert(k.range().0, '«')
            }
        }
        out
    }
    fn after(s: &str, f: impl Fn(&mut Code)) -> String {
        let mut c = code(s);
        f(&mut c);
        let new = shown(&c);
        // Undone and done again, it is the same.
        if c.text != code(s).text {
            while c.undo() {}
            assert_eq!(shown(&c), s);
            while c.redo() {}
            assert_eq!(c.text, new.replace(['|', '«', '»'], ""))
        }
        new
    }
    fn press(c: &mut Code, key: Key, m: Mods) {
        assert!(c.key(key, m, true));
        c.lay_out(40)
    }

    #[test]
    fn pairs_close_themselves() {
        assert_eq!(after("a |", |c| c.type_in("{")), "a {|}");
        assert_eq!(after("a {|}", |c| c.type_in("}")), "a {}|");
        assert_eq!(after("w=|", |c| ["\"", "é", "\""].iter().for_each(|s| c.type_in(s))), "w=\"é\"|");
        assert_eq!(after("it| x", |c| c.type_in("'")), "it'| x");
        assert_eq!(after("|name", |c| c.type_in("(")), "(|name");
        assert_eq!(after("«ab» «cd»", |c| c.type_in("[")), "[«ab»] [«cd»]");
        assert_eq!(after("a {|} (|)", |c| press(c, Key::Backspace, Mods::NONE)), "a | |")
    }

    #[test]
    fn every_caret_writes() {
        assert_eq!(after("a|\nb|\nc|", |c| "xy".chars().for_each(|l| c.type_in(&l.to_string()))), "axy|\nbxy|\ncxy|");
        assert_eq!(after("a|\nb|", |c| c.paste("1\n2")), "a1|\nb2|");
        assert_eq!(after("é|é|", |c| press(c, Key::Backspace, Mods::NONE)), "|");
        assert_eq!(after("w={1} w={1} |w", |c| (0..3).for_each(|_| c.choose_next())), "«w»={1} «w»={1} «w»");
        let mut c = code("ab|\ncd\nef");
        press(&mut c, Key::Down, Mods { alt: true, ..Mods::SHIFT });
        press(&mut c, Key::Down, Mods { alt: true, ..Mods::SHIFT });
        assert_eq!(shown(&c), "ab|\ncd|\nef|");
        assert!(c.calm() && !c.calm());
        assert_eq!(c.chosen(), "ef\n")
    }

    #[test]
    fn enter_and_tab_keep_the_shape() {
        let enter = |c: &mut Code| press(c, Key::Enter, Mods::NONE);
        assert_eq!(after("  <Frame>|</Frame>", enter), "  <Frame>\n    |\n  </Frame>");
        assert_eq!(after("  <Frame />|", enter), "  <Frame />\n  |");
        assert_eq!(after("  <Text>a</Text>|", enter), "  <Text>a</Text>\n  |");
        assert_eq!(after("f({|})", enter), "f({\n  |\n})");
        let tab = |m: Mods| move |c: &mut Code| press(c, Key::Tab, m);
        assert_eq!(after("«a\nb»\nc", tab(Mods::NONE)), "  «a\n  b»\nc");
        assert_eq!(after("  «a\n b»\nc", tab(Mods::SHIFT)), "«a\nb»\nc");
        let c = |c: &mut Code| press(c, Key::Char('/'), Mods::CMD);
        assert_eq!(after("  «a\n    b»", c), "  // «a\n  //   b»");
        assert_eq!(after("  // a|", c), "  a|")
    }

    #[test]
    fn long_lines_are_cut_at_spaces() {
        let mut c = code("<Frame name=\"Landing\" w={960} h={640} x={0} y={0}>\n漢字|");
        c.lay_out(20);
        let rows: Vec<&str> = c.rows().iter().map(|r| &c.text[r.from..r.to]).collect();
        assert_eq!(rows, ["<Frame ", "name=\"Landing\" ", "w={960} h={640} ", "x={0} y={0}>", "漢字"]);
        assert_eq!(c.place(c.main().at), (4, 4));
        c.choose(Caret::new(10));
        for (key, row) in [(Key::Down, 2), (Key::Down, 3), (Key::Down, 4), (Key::Up, 3), (Key::Up, 2)] {
            c.key(key, Mods::NONE, true);
            assert_eq!(c.place(c.main().at).0, row)
        }
        // A word longer than the panel is cut where it has to be.
        let mut c = code(&"é".repeat(50));
        c.lay_out(20);
        assert_eq!(c.rows().iter().map(|r| (r.to - r.from) / 2).collect::<Vec<_>>(), [20, 20, 10])
    }

    #[test]
    fn lines_fold() {
        let mut c = code("<A>\n  <B>\n    x\n  </B>\n</A>\n|");
        assert_eq!((c.folds_to(0), c.folds_to(1), c.folds_to(2)), (Some(3), Some(2), None));
        c.fold(0);
        c.lay_out(40);
        assert_eq!(c.rows().iter().map(|r| r.line).collect::<Vec<_>>(), [0, 4, 5]);
        // Folds follow what is written before them.
        c.choose(Caret::new(0));
        c.type_in("z");
        c.lay_out(40);
        assert!(c.is_folded(0) && c.rows().len() == 3);
        c.choose(Caret::new(c.text.find('x').unwrap()));
        c.lay_out(40);
        assert_eq!(c.rows().len(), 6);
        c.choose(Caret::new(c.text.find('x').unwrap()));
        c.fold(1);
        assert_eq!(c.line_of(c.main().at), 1)
    }

    #[test]
    fn words_are_found_and_replaced() {
        let c = code("|Été été ETE");
        assert_eq!(c.find("été", false), [(0, 5), (6, 11)]);
        assert_eq!(c.find("été", true), [(6, 11)]);
        let all = |c: &mut Code| {
            let v = c.find("w", true).into_iter().map(|(from, to)| Change { from, to, new: "width".into() }).collect();
            c.replace(v)
        };
        assert_eq!(after("w w |w", all), "width width |width");
        assert_eq!(after("<Fra|", |c| c.complete(1, "Frame")), "<Frame|")
    }

    #[test]
    fn any_keys_keep_it_whole() {
        let keys = [Key::Left, Key::Right, Key::Up, Key::Down, Key::Home, Key::End, Key::Backspace, Key::Delete, Key::Enter, Key::Tab, Key::Char('d'), Key::Char('z'), Key::Char('/'), Key::PageDown];
        let mut n = 7u64;
        let mut c = code("<Frame name=\"é\">\n  <Text>漢字</Text>\n\n</Frame>|");
        for step in 0..20_000 {
            n = n.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let r = (n >> 33) as usize;
            let m = Mods { shift: r & 64 > 0, cmd: r & 128 > 0, alt: r & 256 > 0, ctrl: false };
            match r % 20 {
                i if i < keys.len() => {
                    c.key(keys[i], m, true);
                }
                14 => c.type_in(["{", "é", "<", " ", "\""][r / 1024 % 5]),
                15 => c.fold(r / 1024 % c.lines.len()),
                16 => c.add(c.floor(r / 1024 % (c.text.len() + 1))),
                17 => c.cut(),
                18 => c.paste("a\n  b"),
                _ => {
                    c.undo();
                }
            }
            c.lay_out(12 + r / 4096 % 30);
            assert!(!c.carets.is_empty(), "{step}");
            for k in &c.carets {
                assert!(c.text.is_char_boundary(k.at) && c.text.is_char_boundary(k.anchor), "{step}")
            }
            if c.text.len() > 2000 {
                c.set("<A>\n  b\n</A>".into())
            }
        }
    }
}
