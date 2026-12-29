// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What menus keep from one frame to the next, so that an app only says what is in them: which line has
//! its own menu open, and which one the arrows are on.
use crate::input::Key;
use std::collections::HashMap;

/// How long the pointer may cross other lines on its way to the menu that is open beside.
const CROSSING: f64 = 0.12;

#[derive(Clone, Copy)]
struct Line {
    menu: u64,
    id: u64,
    /// It opens a menu of its own.
    opens: bool,
}

/// Where a long menu is, for as long as it is open.
#[derive(Default)]
pub(crate) struct Long {
    /// What was last looked for in it.
    pub find: String,
    /// The line last brought in sight.
    pub shown: u64,
    /// It was declared in this frame.
    seen: bool,
}

pub(crate) struct Menus {
    long: HashMap<u64, Long>,
    /// The field of this frame that looks for a line: the arrows and Enter are for the lines.
    pub find: u64,
    /// What it says while it is empty, and what is said when nothing is found.
    pub words: (&'static str, &'static str),
    /// For each menu, the line whose own menu is open.
    open: HashMap<u64, u64>,
    /// The line each menu came from.
    from: HashMap<u64, u64>,
    /// The lines of this frame that can be chosen.
    lines: Vec<Line>,
    /// The line the arrows are on; 0 while the pointer leads.
    at: u64,
    /// A line opened with a key: the arrows go on in its menu.
    into: u64,
    /// The line the pointer came to while the menu of another was open, and when.
    crossed: (u64, f64),
}

impl Default for Menus {
    fn default() -> Menus {
        Menus { long: HashMap::new(), find: 0, words: ("Search", "No results"), open: HashMap::new(), from: HashMap::new(), lines: vec![], at: 0, into: 0, crossed: (0, 0.0) }
    }
}

/// What a key did.
pub(crate) enum Did {
    Nothing,
    Moved,
    /// This line was chosen.
    Chose(u64),
}

impl Menus {
    pub fn begin(&mut self) {
        self.lines.clear();
        self.from.clear();
        self.find = 0
    }
    /// Menus that are gone open closed the next time.
    pub fn end(&mut self) {
        self.long.retain(|_, l| std::mem::take(&mut l.seen));
        let lines = &self.lines;
        self.open.retain(|m, _| lines.iter().any(|l| l.menu == *m));
        if !lines.iter().any(|l| l.id == self.at) {
            self.at = 0
        }
    }
    /// The pointer moved: it leads again.
    pub fn pointed(&mut self) {
        self.at = 0
    }
    /// A menu too long to be seen whole, and whether it has just opened.
    pub fn long(&mut self, menu: u64) -> (&mut Long, bool) {
        let new = !self.long.contains_key(&menu);
        let l = self.long.entry(menu).or_default();
        l.seen = true;
        (l, new)
    }
    /// The line the arrows are on.
    pub fn at(&self) -> u64 {
        self.at
    }
    pub fn go(&mut self, line: u64) {
        self.at = line
    }
    pub fn menu(&mut self, menu: u64, from: u64) {
        self.from.insert(menu, from);
    }
    /// A line of a menu that can be chosen. Tells whether it is lit, whether its own menu is open, and in
    /// how long to look again.
    pub fn line(&mut self, menu: u64, id: u64, opens: bool, hot: bool, now: f64) -> (bool, bool, Option<f32>) {
        self.lines.push(Line { menu, id, opens });
        if self.into != 0 && self.from.get(&menu) == Some(&self.into) {
            (self.into, self.at) = (0, id)
        }
        let mut again = None;
        if hot && self.at == 0 {
            match self.open.get(&menu) {
                Some(o) if *o == id => self.crossed.0 = 0,
                Some(_) => {
                    if self.crossed.0 != id {
                        self.crossed = (id, now)
                    }
                    if now - self.crossed.1 < CROSSING {
                        again = Some((self.crossed.1 + CROSSING - now) as f32 + 0.001)
                    } else {
                        self.open.remove(&menu);
                        // The line it came from may already be declared in this frame.
                        again = Some(0.0)
                    }
                }
                None => {}
            }
            if opens && !self.open.contains_key(&menu) {
                self.open.insert(menu, id);
            }
        }
        let open = opens && self.open.get(&menu) == Some(&id);
        (self.at == id || open || hot && self.at == 0, open, again)
    }

    pub fn key(&mut self, key: Key) -> Did {
        let at = self.lines.iter().find(|l| l.id == self.at).copied();
        // The first line declared is one of the menu the others came from.
        let Some(menu) = at.or(self.lines.first().copied()).map(|l| l.menu) else { return Did::Nothing };
        match (key, at) {
            (Key::Down | Key::Up, _) => {
                let ids: Vec<u64> = self.lines.iter().filter(|l| l.menu == menu).map(|l| l.id).collect();
                let i = ids.iter().position(|i| *i == self.at);
                self.at = match (key, i) {
                    (Key::Down, None) => ids[0],
                    (Key::Down, Some(i)) => ids[(i + 1) % ids.len()],
                    (_, i) => ids[(i.unwrap_or(0) + ids.len() - 1) % ids.len()],
                };
                self.open.remove(&menu);
                Did::Moved
            }
            (Key::Right | Key::Enter | Key::Space, Some(l)) if l.opens => {
                self.open.insert(menu, l.id);
                self.into = l.id;
                Did::Moved
            }
            (Key::Left, Some(_)) => {
                let up = self.from.get(&menu).copied().unwrap_or(0);
                if let Some(l) = self.lines.iter().find(|l| l.id == up) {
                    self.open.remove(&l.menu);
                    self.at = up
                }
                Did::Moved
            }
            (Key::Enter | Key::Space, Some(l)) => Did::Chose(l.id),
            _ => Did::Nothing,
        }
    }
}
