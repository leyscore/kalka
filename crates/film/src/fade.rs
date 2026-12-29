// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A frame that goes from one version of its page to the next without a jump: a layer's old picture turns
//! into the new one while both go from the old place to the new.
use crate::film::{Cast, cast};
use crate::pose::{Cell, Frame, Now, Nudge, Put, Scrolled};
use crate::turn::Turn;
use crate::work::{Cut, Key, Source};
use kalka_doc::Id;
use kalka_gfx::Rect;
use kalka_proto::Run;
use kalka_proto::ease::{Ease, Kind};
use std::sync::Arc;

/// The most layers that go their own way: past it the new version comes at once.
const MANY: usize = 64;

/// What the next version of a frame comes with.
#[derive(Clone)]
pub(crate) enum How {
    /// What its page says, layer by layer.
    Rules,
    /// An action of the prototype: the whole frame as one; `smart` has its layers move.
    By { run: Arc<Run>, smart: bool },
}

#[derive(Clone)]
struct Pace {
    wait: f32,
    run: Arc<Run>,
    /// How far it was when it set out: one that turns back has less way to go, and takes less time.
    from: f32,
}
impl Pace {
    fn at(&self, s: f32) -> f32 {
        let left = 1.0 - self.from;
        if left <= 0.0 { 1.0 } else if s < self.wait { self.from } else { self.from + left * self.run.at((s - self.wait) / left) }
    }
    fn ends(&self) -> f32 {
        self.wait + self.run.seconds * (1.0 - self.from)
    }
}

/// One layer on its way.
#[derive(Clone)]
pub(crate) struct Fade {
    pub id: Id,
    /// Where it comes from, seen from where it goes.
    nudge: Nudge,
    pace: Pace,
    /// Not before the pictures are there.
    pub since: Option<f64>,
    from: Rect,
    to: Rect,
    /// It has pictures apart from those around it.
    apart: bool,
    /// The opacity of what was around it, and its own.
    around: f32,
    opacity: f32,
    /// Its old pictures: its own, that of what it holds.
    pub plates: Vec<(bool, Key, Arc<Cut>)>,
    pub source: Arc<Source>,
}
impl Fade {
    /// Where it goes, in its frame.
    pub fn to(&self) -> Rect {
        self.to
    }
    pub fn at(&self, now: f64) -> f32 {
        self.since.map_or(0.0, |s| self.pace.at((now - s) as f32))
    }
    pub fn is_over(&self, now: f64) -> bool {
        self.since.is_some_and(|s| (now - s) as f32 >= self.pace.ends())
    }
    pub fn nudge(&self, now: f64) -> Nudge {
        self.nudge.settled(self.at(now))
    }
    /// Where its old picture goes, `p` being where the layer is.
    pub fn put(&self, p: &Put, inside: bool, scrolled: Option<&Scrolled>) -> Put {
        let mut out = *p;
        if self.apart && self.from.w > 0.0 && self.from.h > 0.0 {
            (out.sx, out.sy) = (p.r.w / self.from.w, p.r.h / self.from.h);
            (out.tx, out.ty) = (p.r.x - self.from.x * out.sx, p.r.y - self.from.y * out.sy)
        }
        out.opacity *= self.around * if inside { self.opacity } else { 1.0 };
        if let Some(s) = scrolled.filter(|_| inside) {
            out.tx -= s.x * out.sx;
            out.ty -= s.y * out.sy
        }
        out
    }
}
/// The layers of a frame that need pictures of their own for these, with all they go over.
pub(crate) fn apart(f: &Frame, all: &[Fade]) -> Vec<(usize, Rect)> {
    let mut out: Vec<_> = all.iter().filter(|a| a.apart).filter_map(|a| Some((f.at(a.id)?, a.from.around(&a.to)))).filter(|a| a.0 > 0).collect();
    out.sort_by_key(|a| a.0);
    out
}

/// The same layer in another version: by itself, or by the names that lead to it.
fn pairs(new: &Frame, old: &Frame) -> Vec<Option<usize>> {
    let paths: std::collections::HashMap<u64, usize> = old.cells.iter().enumerate().map(|(i, c)| (c.path, i)).collect();
    new.cells.iter().enumerate().map(|(i, c)| if i == 0 { Some(0) } else { old.at(c.id).or_else(|| paths.get(&c.path).copied()) }).collect()
}
fn at_rest(f: &Frame) -> Vec<Put> {
    let (w, h) = f.size();
    f.pose(&Now::default(), Scrolled::default(), Put::at(Rect::new(0.0, 0.0, w, h), 0.0, 0.0, 1.0))
}

/// Works out how the layers go from the version drawn to a new one. `running` are those still on their way.
pub(crate) fn fit(old: &Cast, new: &Frame, on: &[(Id, String)], how: &How, running: &[Fade], now: f64) -> Vec<Fade> {
    let was = &*old.frame;
    if was.cells.is_empty() || new.cells.is_empty() {
        return vec![];
    }
    let pairs = pairs(new, was);
    let (puts, before) = (at_rest(new), at_rest(was));
    let mut nudges = new.matched(&puts, |i| pairs[i].map(|o| before[o].r));
    let mut paces: Vec<Option<Pace>> = vec![None; new.cells.len()];
    match how {
        How::By { run, smart } => {
            paces.fill(Some(Pace { wait: 0.0, run: run.clone(), from: 0.0 }));
            if !smart {
                nudges.fill(Nudge::NONE)
            }
        }
        How::Rules => rules(old, new, on, &pairs, &mut nudges, &mut paces, running, now),
    }
    // Those that go their own way.
    let own = |i: usize| i > 0 && (nudges[i] != Nudge::NONE || matches!(how, How::Rules)) && paces[i].is_some();
    let cut: Vec<(usize, Rect)> = (0..new.cells.len()).filter(|i| own(*i)).filter_map(|i| pairs[i].map(|o| (o, was.cells[o].rect.around(&new.cells[i].rect)))).collect();
    if cut.len() > MANY * 2 {
        return vec![];
    }
    let plates = cast(&old.frame, &old.source, old.of, &cut).plates;
    let mut out = vec![];
    for (i, pace) in paces.iter().enumerate() {
        let Some(pace) = pace.clone() else { continue };
        let (c, o): (&Cell, _) = (&new.cells[i], pairs[i].map(|o| (o, &was.cells[o])));
        let mine: Vec<_> = plates.iter().filter(|p| o.is_some_and(|o| o.0 == p.at)).map(|p| (p.inside, p.key, p.cut.clone())).collect();
        if mine.is_empty() && !own(i) {
            continue;
        }
        let o = o.map_or(c, |o| o.1);
        out.push(Fade { id: c.id, nudge: nudges[i], pace, since: None, from: o.rect, to: c.rect, apart: own(i), around: o.around, opacity: o.opacity, plates: mine, source: old.source.clone() })
    }
    if matches!(how, How::Rules) {
        // The pointer went on: what it left before is still on its way.
        let stays = |f: &&Fade| f.apart && !f.is_over(now) && !out.iter().any(|o: &Fade| o.id == f.id) && new.at(f.id).is_some_and(|i| new.cells[i].rect == f.to);
        let more: Vec<Fade> = running.iter().filter(stays).cloned().collect();
        out.extend(more)
    }
    out
}

/// What the `transition` of each layer has it do.
#[expect(clippy::too_many_arguments)]
fn rules(old: &Cast, new: &Frame, on: &[(Id, String)], pairs: &[Option<usize>], nudges: &mut [Nudge], paces: &mut [Option<Pace>], running: &[Fade], now: f64) {
    let cells = &new.cells;
    let had = &old.source.on;
    // The layers whose state changed, with those in them and the one beside: `.a:hover + .b`.
    let touched: Vec<usize> = on.iter().filter(|x| !had.contains(x)).chain(had.iter().filter(|x| !on.contains(x))).filter_map(|x| new.at(x.0)).collect();
    let near = |i: usize| {
        touched.iter().any(|t| {
            let next = cells[*t].end;
            let end = cells.get(next).filter(|n| n.up == cells[*t].up).map_or(next, |n| n.end);
            (*t..end).contains(&i)
        })
    };
    let has = |i: usize| cells[i].turn.filter(|_| pairs[i].is_some() && (touched.is_empty() || near(i) || nudges[i] != Nudge::NONE));
    let mut turns: Vec<Option<Turn>> = (0..cells.len()).map(has).collect();
    let still = |i: usize| nudges[i] == Nudge::NONE;
    if turns.iter().flatten().count() > MANY {
        (0..cells.len()).filter(|i| still(*i)).for_each(|i| turns[i] = None)
    }
    // What is pushed by a layer that grows goes along with it.
    let pushes = (0..cells.len()).filter(|i| !still(*i)).filter_map(|i| turns[i].filter(|t| t.moves)).max_by(|a, b| (a.wait + a.seconds).total_cmp(&(b.wait + b.seconds)));
    for i in 0..cells.len() {
        let turn = match turns[i] {
            Some(t) => {
                if !t.moves {
                    nudges[i] = Nudge::NONE
                }
                Some(t)
            }
            None if nudges[i] != Nudge::NONE && pairs[i].is_some() && !touched.contains(&i) => pushes,
            None => None,
        };
        match turn {
            Some(t) => {
                let from = running.iter().find(|f| f.id == cells[i].id && !f.is_over(now)).map_or(0.0, |f| 1.0 - f.at(now).clamp(0.0, 1.0));
                let ease = Ease { kind: Kind::Curve, by_hand: t.curve };
                paces[i] = Some(Pace { wait: t.wait, run: Arc::new(Run::new(ease, t.seconds)), from })
            }
            None => nudges[i] = Nudge::NONE,
        }
    }
}
