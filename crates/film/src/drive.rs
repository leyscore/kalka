// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an interaction drives itself: the animations it starts, turns back or holds where the pointer or the
//! scroll is, the layers that go with the mouse, and what comes in sight.
use crate::pose::{Now, Put};
use crate::show::Show;
use kalka_doc::{Doc, Id};
use kalka_gfx::Rect;
use kalka_proto::ease::curve_at;
use kalka_proto::links::aim;
use kalka_proto::model::{self, every, read};
use kalka_proto::motion::{self, Preset};
use kalka_proto::player::reactions;
use kalka_proto::{Action, Do, On, Play, Reaction};

/// How long a layer takes to catch up with the pointer.
const CATCH: f64 = 0.25;
/// How much of a layer is seen for it to be in sight.
const SEEN: f32 = 0.2;
/// A press this long is a long one.
pub(crate) const LONG: f32 = 0.5;

/// The time of an animation that waits for an interaction, in milliseconds.
#[derive(Clone, Copy)]
pub(crate) struct Clock {
    id: Id,
    from: f32,
    since: f64,
    /// 1 plays, -1 turns back, 0 stays.
    rate: f32,
    ends: f32,
}
impl Clock {
    pub fn at(&self, now: f64) -> f32 {
        let t = self.from + self.rate * ((now - self.since) * 1000.0) as f32;
        // One that goes on for ever has no end to wait at.
        t.clamp(0.0, if self.ends.is_finite() { self.ends } else { f32::MAX })
    }
    fn is_going(&self, now: f64) -> bool {
        let t = self.at(now);
        self.rate > 0.0 && t < self.ends || self.rate < 0.0 && t > 0.0
    }
}

/// A layer that goes with the pointer.
#[derive(Clone, Copy)]
pub(crate) struct Pull {
    id: Id,
    from: (f32, f32),
    to: (f32, f32),
    since: f64,
}
impl Pull {
    fn at(&self, now: f64) -> (f32, f32) {
        let t = curve_at([0.2, 0.8, 0.2, 1.0], ((now - self.since) / CATCH).clamp(0.0, 1.0) as f32);
        (self.from.0 + (self.to.0 - self.from.0) * t, self.from.1 + (self.to.1 - self.from.1) * t)
    }
}

/// An interaction that waits for its layer to be seen, or for the scroll.
pub(crate) struct Watch {
    frame: Id,
    layer: Id,
    reaction: Reaction,
    /// It was in sight, or scrolled, the last time.
    was: bool,
}

#[derive(Default)]
pub(crate) struct Drive {
    clocks: Vec<Clock>,
    pulls: Vec<Pull>,
    watches: Vec<Watch>,
}

/// The layers an animation moves: those in it for a cascade.
fn moved(d: &Doc, id: Id) -> Vec<Id> {
    if motion::read(d, id).is_some_and(|m| m.preset == Preset::Cascade) { d.layers(id).collect() } else { vec![id] }
}
fn target(d: &Doc, a: &Action, own: Id) -> Id {
    aim(d, own, &a.to).unwrap_or(own)
}
fn all_of(r: &Reaction, kind: Do) -> Vec<Action> {
    every(&r.actions).into_iter().filter(|a| a.is(kind)).cloned().collect()
}

impl Drive {
    pub fn clear(&mut self) {
        *self = Drive::default()
    }
    /// The time of a layer, when it is not that of its screen.
    pub fn time(&self, id: Id, now: f64) -> Option<f32> {
        self.clocks.iter().find(|c| c.id == id).map(|c| c.at(now))
    }
    pub fn pull(&self, id: Id, now: f64) -> Option<(f32, f32)> {
        self.pulls.iter().find(|p| p.id == id).map(|p| p.at(now))
    }
    /// It goes over and over.
    pub fn is_endless(&self, id: Id) -> bool {
        self.clocks.iter().any(|c| c.id == id && !c.ends.is_finite())
    }
    pub fn has_clocks(&self) -> bool {
        !self.clocks.is_empty()
    }
    pub fn is_going(&self, now: f64) -> bool {
        self.clocks.iter().any(|c| c.is_going(now)) || self.pulls.iter().any(|p| p.from != p.to && now - p.since < CATCH)
    }
    /// The animations of a frame that wait for an interaction stay at their start until it comes. `anew` when
    /// the frame was not on show.
    pub fn arm(&mut self, d: &Doc, frame: Id, anew: bool, now: f64) {
        let of = |id: Id| d.has(id) && d.artboard_of(id) == Some(frame);
        if anew {
            self.clocks.retain(|c| d.has(c.id) && !of(c.id));
            self.pulls.retain(|p| d.has(p.id) && !of(p.id))
        }
        let had: Vec<(Id, On)> = self.watches.iter().filter(|w| w.was && !anew && w.frame == frame).filter_map(|w| Some((w.layer, w.reaction.trigger.on?))).collect();
        self.watches.retain(|w| w.frame != frame);
        for (from, r) in reactions(d, frame) {
            for a in all_of(&r, Do::Animate) {
                for id in moved(d, target(d, &a, from)) {
                    if !self.clocks.iter().any(|c| c.id == id) {
                        self.clocks.push(Clock { id, from: 0.0, since: now, rate: 0.0, ends: 0.0 })
                    }
                }
            }
            if let Some(on @ (On::InView | On::OutView | On::Scroll)) = r.trigger.on {
                self.watches.push(Watch { frame, layer: from, was: had.contains(&(from, on)), reaction: r })
            }
        }
    }
    fn set(&mut self, id: Id, ends: f32, now: f64, f: impl FnOnce(f32, &Clock) -> (f32, f32)) {
        let old = self.clocks.iter().find(|c| c.id == id).copied().unwrap_or(Clock { id, from: 0.0, since: now, rate: 0.0, ends });
        let mut at = old.at(now);
        // What went over and over is somewhere in its last turn.
        if ends.is_finite() && !old.ends.is_finite() && ends > 0.0 {
            at %= ends
        }
        let old = Clock { ends, ..old };
        let (from, rate) = f(at, &old);
        self.clocks.retain(|c| c.id != id);
        self.clocks.push(Clock { from, rate, since: now, ..old })
    }
    fn pulled(&mut self, id: Id, to: (f32, f32), now: f64) {
        let from = self.pull(id, now).unwrap_or((0.0, 0.0));
        if self.pulls.iter().any(|p| p.id == id && p.to == to) {
            return;
        }
        self.pulls.retain(|p| p.id != id);
        self.pulls.push(Pull { id, from, to, since: now })
    }
}

impl Show {
    fn ends_of(&mut self, d: &Doc, id: Id) -> f32 {
        // Of the frame itself: one that comes is not on show yet.
        let own = d.artboard_of(id).and_then(|f| self.painted(f)).map_or(0.0, |f| f.ends_of(id));
        own.max(self.film_of(d, id))
    }
    /// How long the film a layer shows is, in milliseconds.
    fn film_of(&mut self, d: &Doc, id: Id) -> f32 {
        kalka_canvas::movie_of(d, id).map_or(0.0, |f| self.reels.long_of(f))
    }
    /// Plays the animation of a layer, from where it is when it was on its way back.
    pub(crate) fn animate(&mut self, d: &Doc, on: Id, play: Play) {
        for id in moved(d, on) {
            let ends = if play == Play::Loop && self.film_of(d, id) > 0.0 { f32::INFINITY } else { self.ends_of(d, id) };
            self.drive.set(id, ends, self.now, |t, was| {
                let back = match play {
                    Play::Forward | Play::Loop => false,
                    Play::Backward => true,
                    Play::Toggle => was.rate > 0.0 || was.rate == 0.0 && t > 0.0,
                };
                match (back, ends.is_finite()) {
                    (true, true) => (t, -1.0),
                    (true, false) => (0.0, 0.0),
                    (false, _) => (if was.rate < 0.0 && t > 0.0 { t } else { 0.0 }, 1.0),
                }
            })
        }
    }
    /// Puts the animations of an interaction as far as something else is, from 0 to 1.
    fn put(&mut self, d: &Doc, own: Id, r: &Reaction, at: f32) {
        for a in all_of(r, Do::Animate) {
            for id in moved(d, target(d, &a, own)) {
                let ends = self.ends_of(d, id);
                let at = if a.play == Play::Backward { 1.0 - at } else { at };
                if ends.is_finite() {
                    self.drive.set(id, ends, self.now, |_, _| (at.clamp(0.0, 1.0) * ends, 0.0))
                }
            }
        }
    }
    /// The pointer is over these layers, or over none any more: `was` are those before.
    pub(crate) fn mouse_leads(&mut self, d: &Doc, x: f32, y: f32, was: &[Id], over: &[Id]) {
        let k = self.stage().zoom.max(0.01);
        let follows = |id: Id| read(d, id).into_iter().filter(|r| r.trigger.on == Some(On::Follow)).map(move |r| (id, r));
        for (id, r) in was.iter().filter(|i| !over.contains(i) && d.has(**i)).flat_map(|i| follows(*i)).collect::<Vec<_>>() {
            for a in all_of(&r, Do::Follow) {
                self.drive.pulled(target(d, &a, id), (0.0, 0.0), self.now)
            }
        }
        for (id, r) in over.iter().flat_map(|i| follows(*i)).collect::<Vec<_>>() {
            let Some((rect, _)) = self.rect_of(id).filter(|r| r.0.w > 0.0) else { continue };
            // From where it is at rest, or it would run away from itself.
            let own = self.drive.pull(id, self.now).unwrap_or((0.0, 0.0));
            let rect = rect.moved(-own.0 * k, -own.1 * k);
            self.put(d, id, &r, (x - rect.x) / rect.w);
            let (cx, cy) = rect.center();
            for a in all_of(&r, Do::Follow) {
                self.drive.pulled(target(d, &a, id), ((x - cx) / k * a.by, (y - cy) / k * a.by), self.now)
            }
        }
    }
    /// Starts what waits for a layer to be seen, and puts the animations that follow the scroll where it is.
    pub(crate) fn look_around(&mut self, d: &Doc) {
        if self.drive.watches.is_empty() {
            return;
        }
        let mut watches = std::mem::take(&mut self.drive.watches);
        for w in &mut watches {
            let Some(sight) = self.sight_of(w.frame).filter(|_| d.has(w.layer)) else { continue };
            let Some((rect, far)) = self.placed_at_rest(w.frame, w.layer) else { continue };
            let scrolls = w.reaction.trigger.on == Some(On::Scroll);
            let is = if scrolls {
                // The whole page, or the way of a layer from one edge of the view to the other.
                let at = if w.layer == w.frame { far } else { ((sight.bottom() - rect.y) / (sight.h + rect.h).max(1.0)).clamp(0.0, 1.0) };
                self.put(d, w.layer, &w.reaction, at);
                far > 0.0
            } else {
                let there = rect.cut(&sight);
                there.w > 0.0 && (there.h >= SEEN * rect.h || there.h >= SEEN * sight.h)
            };
            let starts = if w.reaction.trigger.on == Some(On::OutView) { w.was && !is } else { !w.was && is };
            w.was = is;
            if starts {
                let mut r = w.reaction.clone();
                r.actions.retain(|a| !scrolls || !a.is(Do::Animate));
                self.run(w.layer, r)
            }
        }
        // What it started waits for the next frame, and may have armed others.
        if self.drive.watches.is_empty() {
            self.drive.watches = watches
        }
    }
    /// Where a layer would be if nothing moved but the scroll, and how far the screen is scrolled, from 0 to 1.
    fn placed_at_rest(&self, frame: Id, layer: Id) -> Option<(Rect, f32)> {
        let f = self.painted(frame)?;
        let i = f.at(layer)?;
        let (outer, down) = self.scrolled(frame);
        let all = Rect::new(-1e6, -1e6, 2e6, 2e6);
        let puts = f.pose(&Now { scrolls: self.scrolls(), ..Now::default() }, outer, Put::at(all, 0.0, 0.0, 1.0));
        Some((puts[i].r, down))
    }
    /// A variable took another value.
    pub(crate) fn variable_changed(&mut self, d: &Doc, variable: &str) {
        self.sets += 1;
        // Two that change each other would never stop.
        if self.sets > 50 {
            return;
        }
        for f in self.player.shown().collect::<Vec<_>>() {
            for (id, r) in reactions(d, f).into_iter().filter(|(_, r)| r.trigger.on == Some(On::Changed) && r.trigger.variable == variable) {
                self.run(id, r)
            }
        }
    }
    /// What a layer does by itself once its screen is there.
    pub(crate) fn opens(&mut self, d: &Doc, frame: Id) {
        for (id, r) in reactions(d, frame).into_iter().filter(|(_, r)| r.trigger.on == Some(On::Opens)) {
            self.run(id, r)
        }
    }
    /// What a layer has for a gesture that is not a click: a click there is not a mistake.
    pub(crate) fn has_gesture(&self, d: &Doc, id: Id) -> bool {
        let gesture = |r: &model::Reaction| matches!(r.trigger.on, Some(On::Double | On::Long | On::Swipe | On::Follow));
        self.player.found_by(d, id, gesture).is_some()
    }
}
