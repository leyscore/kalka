// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A prototype being played: the screen shown, the overlays on it and the way back. The window draws each
//! state and the way between two; nothing here knows about time or pictures.
use crate::links::{aim, flows, same_width, screens};
use crate::control::is_control;
use crate::expr;
use crate::model::{self, Action, Do, On, Play, Reaction, Transition};
use kalka_doc::{Doc, Id, Name, name};
use kalka_element::is_value;
use kalka_parts::variables::Variables;
use kalka_parts::{component_of, is_instance, set_of, swap};
use serde_json::Value;
use std::collections::VecDeque;

/// A screen left behind, and how the one after it came.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Past {
    pub screen: Id,
    pub transition: Option<Transition>,
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Over {
    pub frame: Id,
    /// The layer that opened it, and where it was put from that layer's corner.
    pub opener: Id,
    pub offset: Option<(f32, f32)>,
    pub transition: Option<Transition>,
}

/// What one action changed, for the window to show.
#[derive(Clone, PartialEq, Debug)]
pub enum Step {
    Screen { from: Id, to: Id, transition: Option<Transition>, back: bool, keep_scroll: bool },
    Open { over: Over, instead: Option<Over> },
    Shut(Over),
    Scroll { to: Id, transition: Option<Transition> },
    Address(String),
    /// Something asked of the video of a layer: `PLAY`, `SKIP_TO`… and by how many seconds, or where to.
    Media { on: Id, what: String, by: f32 },
    /// Everything is as it was before a hover or a press, the document when it had taken `steps`.
    Restored { steps: usize, transition: Option<Transition> },
    /// The animation of a layer is played.
    Animate { on: Id, play: Play },
    /// A layer takes another look.
    Dress { on: Id, look: Vec<(String, String)>, transition: Option<Transition> },
    /// What follows happens later. `held` when it is of a hover or a press, that may end before.
    Later { from: Id, actions: Vec<Action>, seconds: f32, held: bool },
    /// An instance becomes another variant.
    Change { instance: Id, to: Id, transition: Option<Transition> },
    /// A variable takes what an expression is worth on a layer.
    Set { variable: String, to: Value, on: Id },
    /// Every screen of the page goes in a mode.
    Mode { collection: String, mode: String },
}

impl Step {
    /// Does what a step does to the document: to a copy of it, that only plays. Says whether it did.
    pub fn play(&self, d: &mut Doc, page: usize) -> bool {
        match self {
            Step::Restored { steps, .. } => {
                let before = d.steps();
                while d.steps() > *steps && d.undo().is_some() {}
                before != d.steps()
            }
            Step::Change { instance, to, .. } => {
                d.begin("Play");
                let done = swap(d, *instance, *to);
                d.commit();
                done
            }
            Step::Dress { on, look, .. } => {
                d.begin("Play");
                let look: Vec<(&str, &str)> = look.iter().map(|l| (&*l.0, &*l.1)).collect();
                d.set_styles(*on, &look);
                d.commit();
                true
            }
            Step::Set { variable, to, on } => expr::set(d, variable, to, *on),
            Step::Mode { collection, mode } => {
                let all = Variables::of(d);
                let Some(c) = all.collections.iter().find(|c| c.id == *collection) else { return false };
                let Some(m) = c.modes.iter().position(|m| m.id == *mode) else { return false };
                let (switch, word) = (Name::of(&c.switch()), c.words().swap_remove(m));
                d.begin("Play");
                for s in screens(d, page) {
                    d.set_attr(s, switch, &word)
                }
                d.commit();
                true
            }
            _ => false,
        }
    }
}

/// What there was before a hover or a press, to come back to when it ends.
struct Held {
    on: On,
    owner: Id,
    screen: Id,
    past: Vec<Past>,
    overs: Vec<Over>,
    dressed: Vec<Dressed>,
    /// How many steps the document had taken.
    steps: usize,
    /// What it did, to be undone the same way.
    did: Vec<Action>,
}
/// A layer that changed its look until the next time: what was done to it, and what it said before.
#[derive(Clone, PartialEq)]
struct Dressed {
    on: Id,
    look: Vec<(String, String)>,
    was: Vec<(String, String)>,
}
enum Todo {
    Do { action: Action, from: Id },
    /// What follows a wait.
    Later { actions: Vec<Action>, from: Id, seconds: f32, held: bool },
    Restore(Held),
}

pub struct Player {
    page: usize,
    start: Id,
    screen: Id,
    past: Vec<Past>,
    overs: Vec<Over>,
    held: Option<Held>,
    dressed: Vec<Dressed>,
    todo: VecDeque<Todo>,
}

/// Where playing starts: the screen of the picked layer, else the first flow, else the first frame seen.
pub fn starts_at(d: &Doc, page: usize, picked: &[Id]) -> Option<Id> {
    let of_picked = picked.iter().find_map(|i| d.artboard_of(*i)).filter(|s| !d.is_text_layer(*s));
    of_picked.or_else(|| flows(d, page).first().map(|f| f.at)).or_else(|| screens(d, page).into_iter().find(|s| !d.has_attr(*s, name::HIDDEN)))
}

impl Player {
    pub fn new(page: usize, start: Id) -> Player {
        Player { page, start, screen: start, past: vec![], overs: vec![], held: None, dressed: vec![], todo: VecDeque::new() }
    }
    /// Back to the first screen.
    pub fn restart(&mut self) {
        *self = Player::new(self.page, self.start)
    }
    /// The document it plays was made again: what a hover or a press held is over.
    pub fn let_go(&mut self) {
        self.held = None;
        self.dressed.clear();
        self.todo.clear()
    }
    /// On another screen of the same flow, as if one had gone there.
    pub fn go_on(&mut self, screen: Id) {
        self.screen = screen
    }
    /// Starts from another screen, as a flow picked in a menu does.
    pub fn start_at(&mut self, screen: Id) {
        *self = Player::new(self.page, screen)
    }
    pub fn start(&self) -> Id {
        self.start
    }
    pub fn screen(&self) -> Id {
        self.screen
    }
    pub fn overs(&self) -> &[Over] {
        &self.overs
    }
    pub fn can_go_back(&self) -> bool {
        !self.past.is_empty() || !self.overs.is_empty()
    }
    /// The frames shown, from the bottom up.
    pub fn shown(&self) -> impl DoubleEndedIterator<Item = Id> + '_ {
        [self.screen].into_iter().chain(self.overs.iter().map(|o| o.frame))
    }
    /// The document changed under it: what it shows may be gone. Says whether something was.
    pub fn check(&mut self, d: &Doc) -> bool {
        let there = |i: Id| d.has(i) && d.page_of(i) == Some(self.page);
        let before = (self.past.len(), self.overs.len(), self.screen);
        self.past.retain(|p| there(p.screen));
        self.overs.retain(|o| there(o.frame));
        if !there(self.start) {
            self.start = starts_at(d, self.page, &[]).unwrap_or(self.start)
        }
        if !there(self.screen) {
            self.screen = self.past.pop().map_or(self.start, |p| p.screen)
        }
        if self.held.as_ref().is_some_and(|h| !there(h.screen) || !there(h.owner)) {
            self.held = None
        }
        before != (self.past.len(), self.overs.len(), self.screen)
    }

    // ---- what starts an interaction

    /// What a trigger starts on a layer: its own interaction, else that of the nearest layer around it.
    pub fn found(&self, d: &Doc, on: On, id: Id) -> Option<(Id, Reaction)> {
        self.found_by(d, id, |r| r.trigger.on == Some(on))
    }
    pub fn found_by(&self, d: &Doc, id: Id, fits: impl Fn(&Reaction) -> bool) -> Option<(Id, Reaction)> {
        d.up(id).find_map(|at| model::read(d, at).into_iter().find(|r| fits(r)).map(|r| (at, r)))
    }
    /// The interaction of keys pressed together, the top frame's first.
    pub fn for_keys(&self, d: &Doc, keys: &[u32]) -> Option<(Id, Reaction)> {
        let same = |r: &Reaction| r.trigger.on == Some(On::Key) && r.trigger.keys.len() == keys.len() && r.trigger.keys.iter().all(|k| keys.contains(k));
        self.shown().rev().find_map(|f| reactions(d, f).into_iter().rev().find(|(_, r)| same(r)))
    }
    /// Lines up what an interaction does; `next` does it, one step at a time.
    pub fn run(&mut self, from: Id, r: &Reaction) {
        let held = self.held.as_ref().is_some_and(|h| h.owner == from && Some(h.on) == r.trigger.on);
        self.todo.extend(in_line(&r.actions, from, held))
    }
    /// Something it was told to do is not done yet.
    pub fn is_busy(&self) -> bool {
        !self.todo.is_empty()
    }
    /// A hover or a press lasts.
    pub fn holds(&self) -> bool {
        self.held.is_some()
    }
    /// Goes back, or closes the overlay on top.
    pub fn back(&mut self) {
        self.todo.push_back(Todo::Do { action: Action::new(Do::Back), from: self.screen })
    }
    /// Closes the overlay on top.
    pub fn close(&mut self) {
        self.todo.push_back(Todo::Do { action: Action::new(Do::Close), from: self.screen })
    }
    /// While hovering and while pressing last as long as the pointer stays: the layer under it now.
    pub fn hold(&mut self, d: &Doc, on: On, id: Option<Id>) {
        let found = id.and_then(|i| self.found(d, on, i));
        if let (Some(h), Some(f)) = (&self.held, &found)
            && h.on == on
            && h.owner == f.0
        {
            return;
        }
        // What it changed under the pointer may not ask for it again: it lasts as long as the pointer stays.
        if found.is_none() && self.held.as_ref().is_some_and(|h| h.on == on && id.is_some_and(|i| d.up(i).any(|u| u == h.owner))) {
            return;
        }
        if self.held.as_ref().is_some_and(|h| h.on == on)
            && let Some(h) = self.held.take()
        {
            self.todo.push_back(Todo::Restore(h))
        }
        if let Some((owner, r)) = found.filter(|_| self.held.is_none()) {
            self.held = Some(Held { on, owner, screen: self.screen, past: self.past.clone(), overs: self.overs.clone(), dressed: self.dressed.clone(), steps: d.steps(), did: r.actions.clone() });
            self.run(owner, &r)
        }
    }

    // ---- doing it

    /// Does what is lined up until something changes, and says what did; `None` when all is done.
    pub fn next(&mut self, d: &Doc) -> Option<Step> {
        while let Some(t) = self.todo.pop_front() {
            match t {
                Todo::Restore(h) => {
                    let same = (h.screen, &h.past, &h.overs) == (self.screen, &self.past, &self.overs) && d.steps() <= h.steps;
                    (self.screen, self.past, self.overs, self.dressed) = (h.screen, h.past, h.overs, h.dressed);
                    for a in h.did.iter().filter(|a| a.is(Do::Animate)) {
                        let mut a = a.clone();
                        a.play = if a.play == Play::Backward { Play::Forward } else { Play::Backward };
                        self.todo.push_front(Todo::Do { action: a, from: h.owner })
                    }
                    if !same {
                        return Some(Step::Restored { steps: h.steps, transition: h.did.iter().find(|a| a.is(Do::Style)).and_then(|a| a.transition) });
                    }
                }
                Todo::Later { actions, from, seconds, held } => return Some(Step::Later { from, actions, seconds, held }),
                Todo::Do { action, from } => {
                    if let Some(s) = self.act(d, action, from) {
                        return Some(s);
                    }
                }
            }
        }
        None
    }
    fn act(&mut self, d: &Doc, a: Action, from: Id) -> Option<Step> {
        match a.kind? {
            Do::Url => (!a.url.trim().is_empty()).then(|| Step::Address(a.url.trim().into())),
            Do::Close => self.overs.pop().map(Step::Shut),
            Do::Back => {
                if let Some(o) = self.overs.pop() {
                    return Some(Step::Shut(o));
                }
                let was = self.past.pop()?;
                let left = std::mem::replace(&mut self.screen, was.screen);
                Some(Step::Screen { from: left, to: was.screen, transition: was.transition, back: true, keep_scroll: false })
            }
            Do::If => {
                // The first that holds, or the Else; before what was already waiting.
                let block = a.blocks.into_iter().find(|b| b.condition.as_ref().is_none_or(|c| expr::holds(d, c, from)))?;
                for x in in_line(&block.actions, from, false).into_iter().rev() {
                    self.todo.push_front(x)
                }
                None
            }
            Do::Animate => Some(Step::Animate { on: aim(d, from, &a.to).unwrap_or(from), play: a.play }),
            Do::Style => {
                let on = aim(d, from, &a.to).unwrap_or(from);
                let look: Vec<_> = a.look.into_iter().filter(|l| is_property(&l.0) && is_value(&l.1)).collect();
                if a.play != Play::Forward && let Some(i) = self.dressed.iter().position(|x| x.on == on && x.look == look) {
                    let was = self.dressed.remove(i).was;
                    return Some(Step::Dress { on, look: was, transition: a.transition });
                }
                if a.play == Play::Backward || look.is_empty() {
                    return None;
                }
                if !self.dressed.iter().any(|x| x.on == on && x.look == look) {
                    let was = look.iter().map(|l| (l.0.clone(), d.style(on, &l.0).to_string())).collect();
                    self.dressed.push(Dressed { on, look: look.clone(), was })
                }
                Some(Step::Dress { on, look, transition: a.transition })
            }
            // What the pointer moves is asked at each of its moves, and what waits when it is lined up.
            Do::Follow | Do::Wait => None,
            Do::ScrollTo => Some(Step::Scroll { to: aim(d, from, &a.to)?, transition: a.transition }),
            Do::Overlay | Do::Swap => {
                let frame = d.by_kalka_id(&a.to)?;
                let last = if a.is(Do::Swap) { self.overs.pop() } else { None };
                // One that takes another's place stands where that one was opened from.
                let over = match last {
                    Some(o) => Over { frame, transition: a.transition, ..o },
                    None => Over { frame, opener: from, offset: a.offset, transition: a.transition },
                };
                self.overs.push(over);
                Some(Step::Open { over, instead: last })
            }
            Do::Navigate => {
                let to = same_width(d, self.page, self.screen, d.artboard_of(d.by_kalka_id(&a.to)?)?);
                if to == self.screen && self.overs.is_empty() {
                    return None;
                }
                let left = std::mem::replace(&mut self.screen, to);
                if left != to {
                    self.past.push(Past { screen: left, transition: a.transition })
                }
                self.overs.clear();
                Some(Step::Screen { from: left, to, transition: a.transition, back: false, keep_scroll: a.keep_scroll })
            }
            // A video of its own, unless it names another layer's.
            Do::Media => Some(Step::Media { on: aim(d, from, &a.to).unwrap_or(from), by: if a.media == "SKIP_TO" { a.time } else { a.skip }, what: a.media }),
            Do::ChangeTo => {
                let to = d.by_kalka_id(&a.to)?;
                let set = set_of(d, to)?;
                let instance = d.up(from).find(|i| is_instance(d, *i) && component_of(d, *i).and_then(|c| set_of(d, c)) == Some(set))?;
                (component_of(d, instance) != Some(to)).then_some(Step::Change { instance, to, transition: a.transition })
            }
            Do::SetVariable => Some(Step::Set { variable: a.to, to: a.value?, on: from }),
            Do::SetMode => Some(Step::Mode { collection: a.to, mode: a.mode }),
        }
    }
}

pub fn is_property(n: &str) -> bool {
    !n.is_empty() && n.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
}
/// The actions of a list one after the other; those after a wait come with it.
fn in_line(all: &[Action], from: Id, held: bool) -> Vec<Todo> {
    let wait = all.iter().position(|a| a.is(Do::Wait)).unwrap_or(all.len());
    let (now, then) = all.split_at(wait);
    let mut out: Vec<Todo> = now.iter().map(|a| Todo::Do { action: a.clone(), from }).collect();
    if let [w, rest @ ..] = then
        && !rest.is_empty()
    {
        out.push(Todo::Later { actions: rest.to_vec(), from, seconds: w.time, held })
    }
    out
}

/// Whether playing a page changes its document: it has controls, or interactions that do.
pub fn needs_copy(d: &Doc, page: usize) -> bool {
    let changes = |a: &&Action| matches!(a.kind, Some(Do::ChangeTo | Do::Style | Do::SetVariable | Do::SetMode));
    d.pages().get(page).is_some_and(|p| d.walk(p.body).any(|i| is_control(d, i) || model::read(d, i).iter().any(|r| model::every(&r.actions).iter().any(changes))))
}

/// Every interaction of a frame and of what it holds, with its layer.
pub fn reactions(d: &Doc, frame: Id) -> Vec<(Id, Reaction)> {
    d.walk(frame).flat_map(|i| model::read(d, i).into_iter().map(move |r| (i, r))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Block, write};
    use crate::guess::link_screens;
    use crate::guess::tests::{at, page, site};

    fn played(p: &mut Player, d: &Doc) -> String {
        let mut out = vec![];
        while let Some(s) = p.next(d) {
            out.push(match s {
                Step::Screen { back: true, .. } => "back",
                Step::Screen { .. } => "screen",
                Step::Open { .. } => "open",
                Step::Shut(_) => "shut",
                Step::Scroll { .. } => "scroll",
                Step::Address(_) => "address",
                Step::Media { .. } => "media",
                Step::Restored { .. } => "restored",
                Step::Change { .. } => "change",
                Step::Set { .. } => "set",
                Step::Mode { .. } => "mode",
                Step::Animate { play: Play::Backward, .. } => "unanimate",
                Step::Animate { .. } => "animate",
                Step::Dress { .. } => "dress",
                Step::Later { .. } => "later",
            })
        }
        out.join(" ")
    }
    fn click(p: &mut Player, d: &Doc, id: &str) -> String {
        if let Some((from, r)) = p.found(d, On::Click, at(d, id)) {
            p.run(from, &r)
        }
        played(p, d)
    }

    #[test]
    fn a_click_goes_to_a_screen_and_back_overlays_first() {
        let mut d = site();
        link_screens(&mut d, 0, &|_| Some((100.0, 40.0)));
        let h = at(&d, "h");
        write(&mut d, h, &[Reaction::new(On::Click, vec![Action::to(Do::Overlay, "pricing")])]);
        let [home, login, pricing] = ["home", "login", "pricing"].map(|i| at(&d, i));
        let mut p = Player::new(0, starts_at(&d, 0, &[]).unwrap());
        assert_eq!(p.screen(), home);
        assert_eq!(click(&mut p, &d, "h"), "open");
        assert_eq!(p.shown().collect::<Vec<_>>(), [home, pricing]);
        p.back();
        assert_eq!(played(&mut p, &d), "shut");
        assert_eq!(click(&mut p, &d, "t"), "screen");
        assert_eq!(p.screen(), login);
        p.back();
        p.back();
        assert_eq!(played(&mut p, &d), "back");
        assert_eq!((p.screen(), p.can_go_back()), (home, false));
        // Its screen is deleted while it plays.
        click(&mut p, &d, "t");
        d.remove(login);
        assert!(p.check(&d) && p.screen() == home && !p.check(&d))
    }

    #[test]
    fn a_hover_ends_as_it_began() {
        let mut d = site();
        let (h, b) = (at(&d, "h"), at(&d, "b"));
        write(&mut d, h, &[Reaction::new(On::Hover, vec![Action::to(Do::Overlay, "pricing")])]);
        write(&mut d, b, &[Reaction::new(On::Key, vec![Action::to(Do::Navigate, "login")])]);
        let mut p = Player::new(0, at(&d, "home"));
        p.hold(&d, On::Hover, Some(h));
        p.hold(&d, On::Hover, Some(h));
        assert_eq!(played(&mut p, &d), "open");
        p.hold(&d, On::Hover, None);
        assert_eq!((played(&mut p, &d).as_str(), p.overs().len()), ("restored", 0));
        assert!(p.for_keys(&d, &[13]).is_none());
        assert_eq!(p.for_keys(&d, &[]).unwrap().0, b)
    }

    #[test]
    fn a_look_goes_and_comes_and_a_wait_holds_what_follows() {
        let mut d = site();
        let h = at(&d, "h");
        let (mut red, mut wait) = (Action::new(Do::Style), Action::new(Do::Wait));
        (red.look, red.play) = (vec![("color".into(), "red".into()), ("top;".into(), "0".into())], Play::Toggle);
        wait.time = 2.0;
        write(&mut d, h, &[Reaction::new(On::Click, vec![red, Action::new(Do::Animate), wait, Action::new(Do::Back)]), Reaction::new(On::Hover, vec![Action::new(Do::Animate)])]);
        let mut p = Player::new(0, at(&d, "home"));
        let mut seen = vec![];
        for _ in 0..2 {
            let (from, r) = p.found(&d, On::Click, h).unwrap();
            p.run(from, &r);
            while let Some(s) = p.next(&d) {
                s.play(&mut d, 0);
                match s {
                    Step::Dress { on, .. } => seen.push(d.style(on, "color").to_string()),
                    Step::Later { actions, seconds, held, .. } => assert_eq!((actions.len(), seconds, held), (1, 2.0, false)),
                    _ => {}
                }
            }
        }
        assert_eq!(seen, ["red", ""]);
        p.hold(&d, On::Hover, Some(h));
        assert_eq!(played(&mut p, &d), "animate");
        p.hold(&d, On::Hover, None);
        assert_eq!(played(&mut p, &d), "unanimate")
    }

    #[test]
    fn the_else_is_played_before_what_follows() {
        let mut d = site();
        let h = at(&d, "h");
        let blocks = vec![Block { condition: Some(true.into()), actions: vec![Action::new(Do::Back)] }, Block { condition: None, actions: vec![Action::to(Do::Navigate, "login")] }];
        write(&mut d, h, &[Reaction::new(On::Click, vec![Action::when(blocks), Action::address("https://kalka.design")])]);
        let mut p = Player::new(0, at(&d, "home"));
        assert_eq!(click(&mut p, &d, "h"), "screen address")
    }

    #[test]
    fn a_phone_stays_a_phone() {
        let d = page(concat!(
            r#"<div data-kalka-id="a"></div><div data-kalka-id="b"></div><div data-kalka-id="b2" data-kalka-props='{"responsiveSource":"b"}' style="width: 393px"></div>"#,
            r#"<div data-kalka-id="a2" data-kalka-props='{"reactions":[{"trigger":{"type":"ON_CLICK"},"actions":[{"type":"NODE","navigation":"NAVIGATE","destinationId":"b"}]}],"responsiveSource":"a"}' style="width: 393px"></div>"#
        ));
        let mut p = Player::new(0, at(&d, "a2"));
        assert_eq!(click(&mut p, &d, "a2"), "screen");
        assert_eq!(p.screen(), at(&d, "b2"))
    }
}
