// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How things come, give way and go. All of it is in what is drawn: a box has its place at once, so what is
//! clicked is never late.
use kalka_gfx::{Kept, Mark, Rect, Soft};
use std::collections::HashMap;

/// How a box comes in sight, and goes.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Enter {
    /// A menu: it grows a little from its top, and fades when it goes.
    Pop,
    /// A window over the rest: it rises, and fades when it goes.
    Rise,
    /// A veil, or words: only paler.
    Fade,
    /// From so far to the right and down, after so many seconds. It goes at once: something has its place.
    From(f32, f32, f32),
    /// One of two sheets side by side: -1 is the left one, 1 the right one. When one takes the place of the other,
    /// both slide by their whole width, together, as if the window moved along them. Alone, it is there at once.
    Side(f32),
}

/// What shows between two sheets that slide.
const BETWEEN: f32 = 10.0;

impl Enter {
    fn takes(self) -> f32 {
        match self {
            Enter::Pop => 0.16,
            Enter::Rise => 0.28,
            Enter::Fade => 0.16,
            Enter::From(..) => 0.32,
            Enter::Side(_) => 0.44,
        }
    }
    fn leaves(self) -> Option<f32> {
        match self {
            Enter::Pop => Some(0.09),
            Enter::Rise | Enter::Fade => Some(0.16),
            Enter::From(..) => None,
            Enter::Side(_) => Some(self.takes()),
        }
    }
}

struct Born {
    at: f64,
    /// As it was asked when it came: the side it comes from does not change on the way.
    how: Enter,
    seen: u64,
}
/// What was drawn of a box that fades when it goes.
struct Shown {
    id: u64,
    from: Mark,
    to: Mark,
    sight: Rect,
    how: Enter,
}
struct Gone {
    at: f64,
    what: Kept,
    sight: Rect,
    leaves: f32,
    /// To the side by so much, whole, rather than paler.
    aside: Option<f32>,
}

/// What stays of it between two frames.
#[derive(Default)]
pub(crate) struct Motion {
    born: HashMap<u64, Born>,
    shown: Vec<Shown>,
    gone: Vec<Gone>,
    /// In this frame a sheet takes the place of the one beside it.
    turns: bool,
}

/// The one curve of the app, that of `Ui::ease` too: fast at first, then slower and slower.
pub(crate) fn out(t: f32) -> f32 {
    1.0 - (1.0 - t.clamp(0.0, 1.0)).powi(3)
}

impl Motion {
    /// How a box is drawn now; `true` while it still moves.
    pub fn enter(&mut self, id: u64, how: Enter, r: Rect, now: f64, turn: u64, calm: bool) -> (Soft, bool) {
        let calm = calm || matches!(how, Enter::Side(_)) && !self.turns && !self.born.contains_key(&id);
        let b = self.born.entry(id).or_insert(Born { at: if calm { f64::NEG_INFINITY } else { now }, how, seen: turn });
        b.seen = turn;
        let wait = if let Enter::From(_, _, w) = b.how { w } else { 0.0 };
        let t = ((now - b.at) as f32 - wait) / b.how.takes();
        if calm || t >= 1.0 {
            return (Soft::NONE, false);
        }
        let v = out(t);
        let left = 1.0 - v;
        let about = (r.x + r.w / 2.0, r.y + r.h / 2.0);
        let soft = match b.how {
            Enter::Pop => Soft { alpha: v, by: (0.0, -4.0 * left), scale: 1.0 - 0.04 * left, about: (about.0, r.y) },
            Enter::Rise => Soft { alpha: v, by: (0.0, 10.0 * left), scale: 1.0 - 0.03 * left, about },
            Enter::Fade => Soft { alpha: v, ..Soft::NONE },
            Enter::Side(to) => Soft { by: (to.signum() * (r.w + BETWEEN) * left, 0.0), ..Soft::NONE },
            Enter::From(x, y, _) => Soft { alpha: v, by: (x * left, y * left), ..Soft::NONE },
        };
        (soft, true)
    }
    pub fn shown(&mut self, id: u64, how: Enter, sight: Rect, from: Mark, to: Mark) {
        if how.leaves().is_some() {
            self.shown.push(Shown { id, from, to, sight, how })
        }
    }
    pub fn knows(&self, id: u64) -> bool {
        self.born.contains_key(&id)
    }
    /// Before the scene is emptied: what of it is no longer there begins to go. `beside` tells whether a sheet that
    /// was not there takes the place of another.
    pub fn leave(&mut self, scene: &kalka_gfx::Scene, now: f64, calm: bool, here: impl Fn(u64) -> bool, beside: impl Fn(&Motion) -> bool) {
        let side = |s: &Shown| matches!(s.how, Enter::Side(_));
        self.turns = !calm && self.shown.iter().any(|s| side(s) && !here(s.id)) && beside(self);
        let turns = self.turns;
        if turns {
            // What was still going when the window turns is not drawn over the sheets that slide.
            self.gone.clear()
        }
        // The outer ones first: what was in one goes with it.
        let mut all = std::mem::take(&mut self.shown);
        all.reverse();
        let mut last: Option<Shown> = None;
        for s in all.into_iter().filter(|s| !calm && !here(s.id) && (turns || !side(s))) {
            if last.as_ref().is_some_and(|l| l.from.is_before(&s.from) && s.to.is_before(&l.to)) {
                continue;
            }
            let what = scene.kept(&s.from, &s.to);
            if !what.is_empty() {
                let aside = if let Enter::Side(to) = s.how { Some(to.signum() * (s.sight.w + BETWEEN)) } else { None };
                self.gone.push(Gone { at: now, what, sight: s.sight, leaves: s.how.leaves().unwrap_or(0.0), aside })
            }
            last = Some(s)
        }
        self.gone.retain(|g| !calm && ((now - g.at) as f32) < g.leaves);
    }
    /// Draws what goes; `true` while there is some. The sheets that slide are drawn with the one that takes their
    /// place, under what stands around them; the rest is over everything of its level.
    pub fn draw_gone(&self, scene: &mut kalka_gfx::Scene, now: f64, sheets: bool) -> bool {
        for g in self.gone.iter().filter(|g| g.aside.is_some() == sheets) {
            let t = (now - g.at) as f32 / g.leaves;
            let from = scene.mark();
            scene.put(&g.what);
            let soft = match g.aside {
                Some(by) => Soft { by: (by * out(t), 0.0), ..Soft::NONE },
                None => Soft { alpha: 1.0 - t, ..Soft::NONE },
            };
            scene.soften(&from, soft, g.sight)
        }
        !self.gone.is_empty()
    }
    /// The letters it was drawn with are gone.
    pub fn forget(&mut self) {
        self.shown.clear();
        self.gone.clear()
    }
    pub fn end(&mut self, turn: u64) {
        self.born.retain(|_, b| b.seen == turn)
    }
}
