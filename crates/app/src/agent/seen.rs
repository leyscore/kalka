// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agents on the canvas: a pointer with their name where they build, marks around it, and the outlines of
//! the sections they announced.
use super::crew;
use crate::Kalka;
use crate::t;
use kalka_agent::Worker;
use kalka_canvas::Canvas;
use kalka_doc::Id;
use kalka_edit::Editor;
use kalka_gfx::Line;
use kalka_ui::{Ink, Painter, Rect, txt};
use std::cell::RefCell;
use std::collections::HashMap;

/// Whose pointer: a conversation, or another app's session.
pub(super) type Who = (bool, u64);
/// Where each pointer is on the canvas, and when it was moved: it glides to where the work is.
#[derive(Default)]
pub(crate) struct State(RefCell<HashMap<Who, (f32, f32, f64, Flight)>>);

impl State {
    pub fn all(&self) -> Vec<(f32, f32)> {
        self.0.borrow().values().map(|p| (p.0, p.1)).collect()
    }
}

/// How soon it is there: a spring this quick, that never goes past. And how near is there.
const GLIDE: f64 = 0.06;
/// The same for one that only slows down, while the control by voice is off.
const STRAIGHT: f64 = 0.12;
const THERE: f32 = 0.5;
/// Where it goes changes by this much, in the view, for it to leave in an arc; the arc is for a way this long at most.
const LEAVES: f32 = 24.0;
const LONGEST: f32 = 500.0;
const SLOW: f32 = 120.0;
/// How long what it leaves behind is seen.
const TRAIL: f64 = 0.14;

/// How a pointer moves. It starts and ends softly, over the straight way as a hand does, and turns to another place
/// from the speed it has.
#[derive(Default, Clone, Debug)]
pub(crate) struct Flight {
    speed: (f32, f32),
    to: Option<(f32, f32)>,
    past: Vec<(f32, f32, f64)>,
}
impl Flight {
    /// Where it is `dt` later, on the canvas. `soon` as `GLIDE`.
    pub fn go(&mut self, at: (f32, f32), to: (f32, f32), now: f64, dt: f64, soon: f64, zoom: f32) -> (f32, f32) {
        let w = 1.0 / soon as f32;
        let dt = dt.clamp(0.0, 0.1) as f32;
        let apart = |a: (f32, f32), b: (f32, f32)| (a.0 - b.0).hypot(a.1 - b.1);
        if self.to.is_none_or(|t| apart(t, to) * zoom > LEAVES) {
            let far = apart(at, to);
            // One that flies turns by itself.
            if far * zoom > LEAVES && self.speed.0.hypot(self.speed.1) * zoom < SLOW {
                // Of the two sides of the way, the one that is up.
                let side = if to.0 >= at.0 { ((to.1 - at.1) / far, (at.0 - to.0) / far) } else { ((at.1 - to.1) / far, (to.0 - at.0) / far) };
                let lift = far.min(LONGEST / zoom) * w * 0.35;
                self.speed.0 += side.0 * lift;
                self.speed.1 += side.1 * lift
            }
        }
        self.to = Some(to);
        let fade = (-w * dt).exp();
        let one = |at: f32, to: f32, speed: &mut f32| {
            let away = at - to;
            let push = (*speed + w * away) * dt;
            *speed = (*speed - w * push) * fade;
            to + (away + push) * fade
        };
        let next = (one(at.0, to.0, &mut self.speed.0), one(at.1, to.1, &mut self.speed.1));
        self.past.retain(|p| now - p.2 < TRAIL);
        if apart(at, next) * zoom > 1.0 {
            self.past.push((at.0, at.1, now))
        }
        next
    }
    /// It is there and does not move any more.
    pub fn rests(&self, at: (f32, f32), to: (f32, f32), zoom: f32) -> bool {
        (at.0 - to.0).hypot(at.1 - to.1) * zoom < THERE && self.speed.0.hypot(self.speed.1) * zoom < 10.0
    }
    /// How far it leans the way it goes, in degrees.
    pub fn leans(&self, zoom: f32) -> f32 {
        (self.speed.0 * zoom * 0.012).clamp(-24.0, 24.0)
    }
    /// What it leaves behind, at `now`. `place`: from the canvas to the window.
    pub fn paint(&self, p: &mut Painter, now: f64, color: Ink, place: impl Fn(f32, f32) -> (f32, f32)) {
        for (x, y, then) in &self.past {
            let left = (1.0 - (now - then) / TRAIL).clamp(0.0, 1.0) as f32;
            let (x, y) = place(*x, *y);
            let side = 2.0 + 5.0 * left;
            p.round(Rect::new(x + 4.0 - side / 2.0, y + 4.0 - side / 2.0, side, side), side / 2.0, color.fade(0.4 * left))
        }
    }
}

/// Frames marked for one agent, at most, and how far out names are still read.
const MOST: usize = 12;
const LEAST: f32 = 24.0;
/// Its number among the drawings the window keeps.
const ARROW: u64 = 9 << 40;

pub(super) struct Mate<'a> {
    pub who: Who,
    pub name: &'a str,
    pub color: Ink,
    pub worker: &'a Worker,
}
fn mates(k: &Kalka) -> impl Iterator<Item = Mate<'_>> {
    mates_of(k, k.now())
}
/// Those at work in any document.
pub(super) fn mates_of<'a>(k: &'a Kalka, tab: &'a crate::Tab) -> impl Iterator<Item = Mate<'a>> {
    let files = std::sync::Arc::as_ptr(&tab.files);
    let ours = k.agents.chats_of(tab).filter(|c| c.is_busy()).map(|c| Mate { who: (true, c.number), name: crew::name(c.who), color: crew::color(c.who), worker: &c.worker });
    let others = k.agents.sessions.iter().filter(move |(_, s)| std::ptr::eq(s.files.as_ptr(), files) && s.last.elapsed() < crew::RELEASE).map(|(n, s)| {
        let name = if s.client.is_empty() { t("Agent") } else { s.client.as_str() };
        Mate { who: (false, *n), name, color: crew::color(*n as usize), worker: &s.worker }
    });
    ours.chain(others)
}
/// The end of what is written last: there the next words come.
pub(super) fn point(e: &Editor, c: &Canvas, w: &Worker) -> Option<(f32, f32)> {
    let on = *w.on.iter().rev().find(|i| c.rect_of(&e.doc, **i).is_some())?;
    let last = e.doc.layers(on).last().and_then(|l| c.rect_of(&e.doc, l)).filter(|r| !r.is_empty());
    let r = last.or_else(|| c.rect_of(&e.doc, on))?;
    Some((r.x + r.w * 0.6, r.bottom()))
}

/// Where the agents at work in the document on screen build, the conversations first.
pub(super) fn places(k: &Kalka) -> Vec<(Who, Rect)> {
    let (Some(c), e) = (&k.now().canvas, &k.now().edit) else { return vec![] };
    let on = |m: &Mate| m.worker.on.iter().rev().find_map(|i| c.rect_of(&e.doc, *i));
    mates(k).filter_map(|m| Some((m.who, on(&m)?))).collect()
}

/// The artboards agents write in.
pub(super) fn boards(k: &Kalka) -> Vec<Id> {
    mates(k).flat_map(|m| m.worker.wrote.iter().copied()).collect()
}

/// Moves the pointers for the frame at `now`. True while one is on its way.
pub(crate) fn glide(k: &Kalka, now: f64) -> bool {
    let (Some(c), e) = (&k.now().canvas, &k.now().edit) else { return false };
    if !k.own.prefs.agents_on_canvas {
        return false;
    }
    let mut all = k.agents.seen.0.borrow_mut();
    let still = k.own.prefs.still_agents;
    let (mut kept, mut moves) = (HashMap::new(), false);
    for m in mates(k) {
        // Between two pieces of work it stays where it was.
        let Some(to) = point(e, c, m.worker).or_else(|| all.get(&m.who).map(|p| (p.0, p.1)).filter(|_| m.who.0)) else { continue };
        let (at, flight) = match all.get(&m.who) {
            Some((x, y, then, f)) if !still => {
                if !k.own.prefs.voice_control {
                    let part = 1.0 - (-(now - then).max(0.0) / STRAIGHT).exp() as f32;
                    let next = (x + (to.0 - x) * part, y + (to.1 - y) * part);
                    let there = (next.0 - to.0).abs().max((next.1 - to.1).abs()) * e.camera.zoom < THERE;
                    let at = if there { to } else { next };
                    moves |= at != to;
                    kept.insert(m.who, (at.0, at.1, now, Flight::default()));
                    continue;
                }
                let mut f = f.clone();
                let next = f.go((*x, *y), to, now, now - then, GLIDE, e.camera.zoom);
                if f.rests(next, to, e.camera.zoom) { (to, Flight { to: Some(to), past: f.past, ..Flight::default() }) } else { (next, f) }
            }
            _ => (to, Flight { to: Some(to), ..Flight::default() }),
        };
        moves |= at != to || !flight.past.is_empty();
        kept.insert(m.who, (at.0, at.1, now, flight));
    }
    *all = kept;
    moves
}

/// Over the design and the selection. `r` is the view.
pub(crate) fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let (Some(c), e) = (&k.now().canvas, &k.now().edit) else { return };
    if k.own.prefs.agents_on_canvas {
        paint_mates(k, c, e, p, r)
    }
    super::takes::paint(k, p, r);
    super::live::paint(k, p, r);
    super::point::paint(k, p, r)
}
fn paint_mates(k: &Kalka, c: &Canvas, e: &Editor, p: &mut Painter, r: Rect) {
    super::finished::paint(k, c, p, r);
    let to = |b: Rect| e.camera.rect_to_view(b).moved(r.x, r.y);
    let spots = k.agents.seen.0.borrow();
    for m in mates(k) {
        for id in m.worker.on.iter().rev().take(MOST) {
            if let Some(b) = c.rect_of(&e.doc, *id).map(to).filter(|b| b.touches(&r)) {
                p.outline(b.grown(2.0), 1.5, m.color)
            }
        }
        for (name, b) in planned(e, c, m.worker) {
            let b = to(b);
            if !b.touches(&r) {
                continue;
            }
            p.fill(b, m.color.fade(0.06));
            p.scene.outline(b, Line { width: 1.0, color: m.color.fade(0.7).of(p.light), dash: (5.0, 4.0) });
            if b.h >= LEAST && b.w >= LEAST * 2.0 {
                p.words_in(name, txt(12.0).medium().color(m.color), b.x + 10.0, b.y + 6.0, b.w - 20.0);
            }
        }
    }
    // Pointers last, over all the marks.
    for m in mates(k) {
        let Some((x, y, now, flight)) = spots.get(&m.who) else { continue };
        let (x, y) = (*x, *y);
        let v = to(Rect::new(x, y, 0.0, 0.0));
        if r.holds(v.x, v.y) {
            // White words are read on the deeper of its two colours.
            let deep = Ink { dark: m.color.light, ..m.color };
            flight.paint(p, *now, m.color, |x, y| { let v = to(Rect::new(x, y, 0.0, 0.0)); (v.x, v.y) });
            leaning(p, v.x, v.y, flight.leans(e.camera.zoom), m.name, deep, &m.worker.doing)
        }
    }
}
/// The sections still to come, one under the other after what is written in the last frame.
pub(super) fn planned<'a>(e: &Editor, c: &Canvas, w: &'a Worker) -> Vec<(&'a str, Rect)> {
    let board = |i: &Id| e.doc.artboard_of(*i).or(Some(*i));
    let Some(on) = w.on.last().and_then(board).filter(|_| !w.plan.is_empty()) else { return vec![] };
    let Some(b) = c.rect_of(&e.doc, on) else { return vec![] };
    let mut y = e.doc.layers(on).filter_map(|l| c.rect_of(&e.doc, l)).map(|l| l.bottom()).fold(b.y, f32::max);
    w.plan.iter().map(|(name, h)| { y += h; (name.as_str(), Rect::new(b.x, y - h, b.w, *h)) }).collect()
}

/// A pointer with whose it is and what they do, in white on their colour.
pub(crate) fn pointer(p: &mut Painter, x: f32, y: f32, name: &str, deep: Ink, doing: &str) {
    leaning(p, x, y, 0.0, name, deep, doing)
}
/// The same on its way, turned around its tip.
pub(super) fn leaning(p: &mut Painter, x: f32, y: f32, lean: f32, name: &str, deep: Ink, doing: &str) {
    let color = deep.of(p.light);
    // One drawing is kept for every 4 degrees.
    let turn = (lean / 4.0).round() as i32;
    if turn == 0 {
        p.text.drawing(p.scene, ARROW, Rect::new(x, y, 14.0, 14.0), color, |side| kalka_ui::filled("0 0 46 134 72 78 130 56", 140.0, side))
    } else {
        let (sin, cos) = (turn as f32 * 4.0).to_radians().sin_cos();
        let at = |a: f32, b: f32| format!("{} {}", 80.0 + a * cos - b * sin, 80.0 + a * sin + b * cos);
        let line = [at(0.0, 0.0), at(46.0, 134.0), at(72.0, 78.0), at(130.0, 56.0)].join(" ");
        p.text.drawing(p.scene, ARROW + (turn + 100) as u64, Rect::new(x - 8.0, y - 8.0, 28.0, 28.0), color, |side| kalka_ui::filled(&line, 280.0, side))
    }
    let look = txt(12.0).medium().color(Ink::WHITE);
    let quiet = txt(12.0).color(Ink::WHITE.fade(0.85));
    let doing: String = doing.chars().take(48).collect();
    let name: String = name.chars().take(24).collect();
    let (wide, more) = (p.width(&name, look), if doing.is_empty() { 0.0 } else { p.width(&doing, quiet) + 6.0 });
    let tag = Rect::new(x + 12.0, y + 12.0, wide + more + 16.0, 22.0);
    p.round(tag, 6.0, deep);
    let top = tag.y + (tag.h - look.line_height()) / 2.0;
    p.words(&name, look, tag.x + 8.0, top);
    if more > 0.0 {
        p.words(&doing, quiet, tag.x + 14.0 + wide, top);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pointer_leaves_softly_in_an_arc_and_never_goes_past() {
        let (mut f, mut at, to) = (Flight::default(), (0.0, 0.0), (600.0, 0.0));
        let (mut steps, mut up) = (vec![], 0.0_f32);
        for n in 1..=40 {
            let next = f.go(at, to, n as f64 / 60.0, 1.0 / 60.0, 0.045, 1.0);
            steps.push(next.0 - at.0);
            up = up.min(next.1);
            assert!(next.0 <= to.0 + 0.01);
            at = next
        }
        let most = steps.iter().copied().fold(0.0, f32::max);
        assert!(steps[0] < most * 0.7 && steps[39] < 0.5, "{steps:?}");
        assert!((-120.0..-20.0).contains(&up), "{up}");
        assert!(f.rests(at, to, 1.0) && f.past.is_empty(), "{at:?} {f:?}");
        // Another place while it flies: from the speed it has.
        let (mut f, mut at) = (Flight::default(), (0.0, 0.0));
        for n in 1..=5 {
            at = f.go(at, to, n as f64 / 60.0, 1.0 / 60.0, 0.045, 1.0)
        }
        let before = f.speed.0;
        f.go(at, (600.0, 400.0), 0.1, 1.0 / 1000.0, 0.045, 1.0);
        assert!((f.speed.0 - before).abs() < before * 0.15, "{before} {f:?}")
    }
}
