// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Typing in a field: the caret, what is chosen, and what each key does.
use crate::input::{Key, Mods};
use crate::ui::Field;
use unicode_segmentation::UnicodeSegmentation;

/// A field that has or had the keyboard.
#[derive(Default)]
pub(crate) struct Edit {
    /// What the app last said, and what is being typed.
    seen: String,
    pub text: String,
    pub caret: usize,
    /// The other end of what is chosen.
    pub anchor: usize,
    /// How far the content is moved so that the caret stays in sight.
    pub off: f32,
    /// Letters being composed at the caret.
    pub composing: String,
    pub all: bool,
    /// What the app changes is a step that can be undone.
    pub rich: bool,
    /// Its paragraphs are said by the app, which has the last word on what it holds.
    pub paras: bool,
    ticket: u64,
    /// The value when the keyboard came.
    pub before: String,
    past: Vec<(String, usize)>,
    future: Vec<(String, usize)>,
    typing: bool,
}

/// What a key did to a field.
#[derive(PartialEq, Debug)]
pub(crate) enum Did {
    Nothing,
    Moved,
    Changed,
    Commit,
    /// Back to what it was, and the keyboard goes away.
    Cancel,
    Copy(String),
    Cut(String),
    Paste,
    /// Up or down a line.
    Line(bool, bool),
    /// Start or end of the line.
    Edge(bool, bool),
}

impl Edit {
    pub fn new(value: &str, f: &Field) -> Edit {
        Edit { seen: value.into(), text: value.into(), before: value.into(), caret: value.len(), anchor: value.len(), all: f.all, rich: f.marks.is_some(), paras: !f.paras.is_empty(), ticket: f.caret.map_or(0, |c| c.0), ..Edit::default() }
    }
    /// The app says the value: what is typed gives way when it changed. `true` when the caret went with it.
    pub fn told(&mut self, value: &str) -> bool {
        if self.seen != value || self.paras && self.text != value {
            self.seen = value.into();
            if self.text != value {
                // After the last letter, it stays there: the app may have added words for the person.
                let last = (self.caret, self.anchor) == (self.text.len(), self.text.len());
                let old = std::mem::replace(&mut self.text, value.into());
                // What is after the change stays after it.
                let same = old.bytes().rev().zip(value.bytes().rev()).take_while(|(a, b)| a == b).count();
                let to = |at: usize| floor(value, if at + same >= old.len() { value.len() + at - old.len() } else { at });
                if self.rich {
                    self.past.push((old.clone(), self.caret))
                } else {
                    self.past.clear()
                }
                self.future.clear();
                (self.caret, self.anchor) = if last { (value.len(), value.len()) } else { (to(self.caret), to(self.anchor)) };
                return last
            }
        }
        false
    }
    /// The app puts the caret somewhere. `true` when it had not said so yet.
    pub fn placed(&mut self, at: Option<(u64, usize, usize)>) -> bool {
        let Some((ticket, a, b)) = at.filter(|a| a.0 != self.ticket) else { return false };
        self.ticket = ticket;
        (self.anchor, self.caret, self.typing) = (floor(&self.text, a), floor(&self.text, b), false);
        true
    }
    /// The keyboard comes.
    pub fn enter(&mut self) {
        self.before = self.text.clone();
        if self.all {
            (self.anchor, self.caret) = (0, self.text.len())
        }
    }
    /// The keyboard goes: gives what was typed when it is not what was there.
    pub fn leave(&mut self) -> Option<String> {
        self.composing.clear();
        let changed = (self.text != self.before).then(|| self.text.clone());
        self.text = self.seen.clone();
        self.past.clear();
        self.future.clear();
        self.off = 0.0;
        self.caret = floor(&self.text, self.caret);
        self.anchor = self.caret;
        changed
    }
    pub fn shown(&self) -> String {
        let mut s = self.text.clone();
        s.insert_str(self.caret.min(s.len()), &self.composing);
        s
    }
    pub fn chosen(&self) -> (usize, usize) {
        (self.caret.min(self.anchor), self.caret.max(self.anchor))
    }
    pub fn go(&mut self, to: usize, choose: bool) {
        self.caret = floor(&self.text, to);
        if !choose {
            self.anchor = self.caret
        }
        self.typing = false
    }
    fn remember(&mut self, typing: bool) {
        if !(typing && self.typing) {
            self.past.push((self.text.clone(), self.caret));
            if self.past.len() > 200 {
                self.past.remove(0);
            }
        }
        self.typing = typing;
        self.future.clear()
    }
    /// Puts words in place of what is chosen.
    pub fn insert(&mut self, s: &str, multi: bool) {
        let clean: String = s.chars().filter(|c| *c == '\n' && multi || !c.is_control()).collect();
        let (a, b) = self.chosen();
        self.remember(a == b && !clean.ends_with(char::is_whitespace));
        self.text.replace_range(a..b, &clean);
        self.caret = a + clean.len();
        self.anchor = self.caret
    }
    fn erase(&mut self, a: usize, b: usize) -> Did {
        if a == b {
            return Did::Moved;
        }
        self.remember(false);
        self.text.replace_range(a..b, "");
        self.caret = a;
        self.anchor = a;
        Did::Changed
    }
    /// The start of the word before, or the end of the one after.
    pub fn word(&self, from: usize, back: bool) -> usize {
        word_from(&self.text, from, back)
    }
    /// The word around a place, for a double click.
    pub fn choose_word(&mut self, at: usize) {
        (self.anchor, self.caret) = word_around(&self.text, at);
        self.typing = false
    }

    pub fn key(&mut self, key: Key, m: Mods, multi: bool) -> Did {
        let mac = kalka_here::is_mac();
        // A word at a time: ⌥ on a Mac, Ctrl elsewhere. To the edge: ⌘ on a Mac.
        let (word, edge) = if mac { (m.alt, m.cmd) } else { (m.cmd, false) };
        let (a, b) = self.chosen();
        // What is seen as one letter is one: an emoji with its skin, a letter and its accent.
        let before = self.text[..self.caret].graphemes(true).next_back().map_or(0, str::len);
        let after = self.text[self.caret..].graphemes(true).next().map_or(0, str::len);
        match key {
            Key::Left | Key::Right if edge => return Did::Edge(key == Key::Right, m.shift),
            Key::Left | Key::Right => {
                let back = key == Key::Left;
                let to = if a != b && !m.shift && !word {
                    if back { a } else { b }
                } else if word {
                    self.word(self.caret, back)
                } else if back {
                    self.caret - before
                } else {
                    self.caret + after
                };
                self.go(to, m.shift)
            }
            Key::Home => return Did::Edge(false, m.shift),
            Key::End => return Did::Edge(true, m.shift),
            Key::Up | Key::Down if edge => self.go(if key == Key::Up { 0 } else { self.text.len() }, m.shift),
            Key::Up | Key::Down if multi => return Did::Line(key == Key::Down, m.shift),
            Key::Backspace | Key::Delete => {
                if a != b {
                    return self.erase(a, b);
                }
                let c = self.caret;
                return match key {
                    Key::Backspace if edge => self.erase(self.text[..c].rfind('\n').map_or(0, |i| i + 1), c),
                    Key::Backspace if word => self.erase(self.word(c, true), c),
                    Key::Backspace => self.erase(c - before, c),
                    _ if word => self.erase(c, self.word(c, false)),
                    _ => self.erase(c, c + after),
                };
            }
            Key::Enter if multi && (m.shift || m.alt) => {
                self.insert(if self.paras && m.alt { "\u{2028}" } else { "\n" }, true);
                return Did::Changed;
            }
            Key::Enter => return Did::Commit,
            Key::Esc => return Did::Cancel,
            Key::Char(c) if m.cmd && !m.alt => match c {
                'a' => (self.anchor, self.caret) = (0, self.text.len()),
                'c' if a != b => return Did::Copy(self.text[a..b].into()),
                'x' if a != b => {
                    let s = self.text[a..b].to_string();
                    self.erase(a, b);
                    return Did::Cut(s);
                }
                'v' => return Did::Paste,
                'z' => {
                    let (from, to) = if m.shift { (&mut self.future, &mut self.past) } else { (&mut self.past, &mut self.future) };
                    let Some((t, c)) = from.pop() else { return Did::Moved };
                    to.push((std::mem::replace(&mut self.text, t), self.caret));
                    self.caret = c;
                    self.anchor = c;
                    self.typing = false;
                    return Did::Changed;
                }
                _ => return Did::Nothing,
            },
            _ => return Did::Nothing,
        }
        Did::Moved
    }
}

/// The start of the word before a place of a text, or the end of the one after.
fn word_from(text: &str, from: usize, back: bool) -> usize {
    let kind = |c: char| if c.is_alphanumeric() || c == '_' { 2 } else if c.is_whitespace() { 0 } else { 1 };
    let mut at = from;
    let mut inside = 0;
    loop {
        let c = if back { text[..at].chars().next_back() } else { text[at..].chars().next() };
        let Some(c) = c else { return at };
        let k = kind(c);
        if inside != 0 && k != inside {
            return at;
        }
        inside = k;
        at = if back { at - c.len_utf8() } else { at + c.len_utf8() }
    }
}
/// Where the word around a place starts and ends.
pub(crate) fn word_around(text: &str, at: usize) -> (usize, usize) {
    let here = text[at..].chars().next().is_some_and(char::is_alphanumeric);
    let end = if here { word_from(text, at, false) } else { at };
    (word_from(text, end, true), end)
}

fn floor(s: &str, at: usize) -> usize {
    s.floor_char_boundary(at.min(s.len()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(s: &str) -> Edit {
        Edit::new(s, &Field::new(crate::txt(13.0)))
    }

    #[test]
    fn words_are_stepped_over() {
        let mut e = edit("one two-three");
        assert_eq!(e.word(13, true), 8);
        assert_eq!(e.word(8, true), 7);
        assert_eq!(e.word(0, false), 3);
        assert_eq!(e.word(3, false), 7);
        e.choose_word(5);
        assert_eq!(e.chosen(), (4, 7));
    }

    #[test]
    fn an_emoji_is_stepped_over_and_erased_whole() {
        let mut e = edit("a👩‍👩‍👧🇫🇷b");
        let ends = [e.text.len() - 1, e.text.len() - 9, 1, 0];
        for at in ends {
            e.key(Key::Left, Mods::NONE, false);
            assert_eq!(e.caret, at)
        }
        e.key(Key::Right, Mods::NONE, false);
        e.key(Key::Delete, Mods::NONE, false);
        assert_eq!(e.text, "a🇫🇷b");
        e.key(Key::Right, Mods::NONE, false);
        e.key(Key::Backspace, Mods::NONE, false);
        assert_eq!(e.text, "ab");
    }

    #[test]
    fn typing_is_undone_at_once() {
        let mut e = edit("");
        for c in ["a", "b", "é"] {
            e.insert(c, false)
        }
        assert_eq!(e.text, "abé");
        assert_eq!(e.key(Key::Char('z'), Mods::CMD, false), Did::Changed);
        assert_eq!(e.text, "");
        e.key(Key::Char('z'), Mods::CMD_SHIFT, false);
        assert_eq!(e.text, "abé");
        assert_eq!(e.key(Key::Backspace, Mods::NONE, false), Did::Changed);
        assert_eq!(e.text, "ab");
    }

    #[test]
    fn the_caret_stays_with_the_words_after_it() {
        let mut e = Edit::new("a\n\nb", &Field::new(crate::txt(13.0)).marks(vec![]));
        e.go(2, false);
        e.told("a\n• \nb");
        assert_eq!((e.caret, e.key(Key::Char('z'), Mods::CMD, true)), (6, Did::Changed));
        assert_eq!(e.text, "a\n\nb");
    }
    #[test]
    fn what_the_app_refuses_stays_while_typing() {
        let mut e = edit("10");
        e.enter();
        e.insert("0", false);
        e.told("10");
        assert_eq!(e.text, "100");
        e.told("20");
        assert_eq!(e.text, "20");
        assert_eq!(e.leave(), Some("20".into()));
    }

    #[test]
    fn a_line_break_only_in_several_lines() {
        let mut e = edit("");
        e.insert("a\nb", false);
        assert_eq!(e.text, "ab");
        assert_eq!(e.key(Key::Enter, Mods::SHIFT, false), Did::Commit);
        assert_eq!(e.key(Key::Enter, Mods::SHIFT, true), Did::Changed);
    }
}
