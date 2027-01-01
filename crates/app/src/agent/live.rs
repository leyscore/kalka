// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pebble does what is said while it is said. Simple orders are understood here, without a model: its pointer goes to
//! what is named before the sentence ends, then pulls, colours or writes. Words that change take back what they had
//! done. All the rest goes, whole, to the agent of the chat once the person pauses. What is said while that agent works
//! goes to the same one, which stops and takes it into account; "wait" stops it at once.
use super::seen::Flight;
use super::{chat, crew, here, seen};
use crate::voice::{self, To};
use crate::{Kalka, t};
use kalka_agent::orders::{Act, Heard, Kind, Leave, Order, Side, Which, hear as understand, leave, words_of};
use kalka_canvas::Canvas;
use kalka_doc::{Doc, Id, name, px, px_text};
use kalka_edit::{Axis, Dress, Editor, Pull};
use kalka_style::color::Rgba;
use kalka_style::props::restyle;
use kalka_ui::theme::*;
use kalka_ui::{Act as Press, Cx, Enter, Float, Icon, Painter, Pointer, Rect, Ui, bx, txt};
use kalka_here::Instant;
use std::collections::HashSet;
use std::sync::{Arc, Weak};

/// How long an order stays the same before it is done, and when the next word may still change it.
const SETTLES: f64 = 0.2;
const OPEN: f64 = 0.8;
/// From here it is a voice, and not the room.
const SPEAKS: f32 = 0.25;
/// How long the person says nothing before the next words are about something else.
const PAUSE: f64 = 1.1;
/// How long a gesture takes. The document changes from its first frame.
const TAKES: f64 = 0.26;
/// How soon the pointer is there, as `seen::GLIDE`.
const GLIDE: f64 = 0.045;
/// Words are readable from this contrast on.
const READS: f32 = 4.5;
/// What the agent is told of a request that was said.
const ALOUD: &str = "The person said this out loud and watches the canvas while you work. Begin with the first change at once: no plan, no \
    introduction. Work in small steps that each show. Carry it to its end by yourself: look at what you made, compare it with all that was \
    asked, correct what is wrong or missing, and only then say in one short sentence what you did. When two tries change nothing, do it \
    another way. Decide by yourself what can be undone; ask only when a wrong guess would lose their work. The words were written down by \
    a program that hears: read past a word that makes no sense.";
/// And when it was at work.
const MEANWHILE: &str = "They said it while you were working on what they asked before, and that was stopped for you to hear it. What you \
    made is still in the document. If it corrects the request, change course and redo what it makes wrong. If it adds to it, do both. Then \
    finish what is left of the request before, unless they no longer want it.";
/// Layers that are looked at to find the one that is meant.
const MOST: usize = 20_000;

#[derive(Default)]
pub(crate) struct State {
    on: bool,
    /// It has listened to a voice: once that is over, so is this.
    voiced: bool,
    files: Weak<crate::files::Files>,
    /// All that was heard, and how many of its words are dealt with.
    words: String,
    from: usize,
    heard: Heard,
    /// What was last looked at, when that came, and since when each order is what it is.
    read: String,
    began: Option<Instant>,
    changed: f64,
    since: Vec<f64>,
    /// What each thing said in this sentence was found to be: it stays so.
    found: Vec<(Which, Option<Id>)>,
    done: Vec<Done>,
    /// The last gestures on one layer: "no" takes them back, "again" does the last one more time.
    group: Group,
    doing: Option<Doing>,
    /// Gestures still to come for the order that is being done.
    queue: Vec<(Id, Act)>,
    /// Where Pebble is on the canvas and where it goes.
    at: Option<(f32, f32)>,
    flight: Flight,
    time: f64,
    aim: Option<Id>,
    /// The person's own pointer, in the view.
    pointer: Option<(f32, f32)>,
    /// The conversation that was last given a sentence: the next ones are for it while it works.
    with: Option<u64>,
    /// This sentence has stopped it.
    halted: bool,
    /// A sentence was given to the agent.
    pub(crate) given: u32,
    /// From the words to the first frame of each gesture, in seconds.
    pub(crate) took: Vec<f64>,
    /// When the voice was last loud.
    spoke: f64,
}
#[derive(Default, Clone)]
struct Group {
    all: Vec<(Id, Act)>,
    steps: Vec<usize>,
}
struct Done {
    order: Order,
    /// How many steps there were in the document after each of its gestures.
    steps: Vec<usize>,
    /// What "no" had taken back.
    took: Option<Vec<(Id, Act)>>,
}
struct Doing {
    id: Id,
    act: Act,
    start: f64,
    how: How,
}
enum How {
    Pull(Pull, f32),
    Color(&'static str, Rgba, Rgba),
    Round(f32, f32),
    Write(Id, String),
}

pub(crate) fn is_on(k: &Kalka) -> bool {
    k.agents.live.on
}
pub(crate) fn is_seen(k: &Kalka) -> bool {
    let l = &k.agents.live;
    l.on && k.has_ai() && k.own.prefs.voice_control && !k.is_home() && !k.bare && k.site().is_none() && k.tabs.get(k.tab).is_some_and(|t| std::ptr::eq(l.files.as_ptr(), Arc::as_ptr(&t.files)))
}
/// The microphone is about to open for it. False where there is no canvas to work on.
pub(crate) fn begin(k: &mut Kalka) -> bool {
    if !k.own.prefs.voice_control || k.is_home() || k.site().is_some() || k.is_reading() {
        return false;
    }
    let files = Arc::downgrade(&k.now().files);
    let (pointer, with) = (k.agents.live.pointer, k.agents.live.with);
    k.agents.live = State { on: true, files, pointer, with, ..State::default() };
    // What takes time before its first word is done while the person speaks. No model is asked.
    if at_work(k, with).is_none() {
        let i = k.agents.on_screen(&k.tabs[k.tab]);
        chat::near(k, i)
    }
    true
}
pub(crate) fn flip(k: &mut Kalka) {
    if !k.agents.live.on {
        voice::update(k, voice::Msg::Listen(To::Live));
        // Somebody has to write down what is said: that is asked first.
        k.agents.live.on = voice::hears(k, To::Live)
    } else if voice::hears(k, To::Live) {
        voice::update(k, voice::Msg::Done)
    } else {
        k.agents.live.on = false
    }
}
pub(crate) fn hear(k: &mut Kalka, how: impl FnOnce(&mut String)) {
    how(&mut k.agents.live.words)
}
/// Where the person points: "this one".
pub(crate) fn point(k: &mut Kalka, p: &Pointer) {
    match p.act {
        Press::Leave => k.agents.live.pointer = None,
        Press::Hover | Press::Down | Press::Drag => k.agents.live.pointer = Some((p.x, p.y)),
        _ => {}
    }
}

impl Kalka {
    /// Has Pebble listen to these words instead of a voice, for tests: all that was said by now.
    #[doc(hidden)]
    pub fn say_live(&mut self, words: &str) {
        if !self.agents.live.on {
            begin(self);
        }
        self.agents.live.words = words.into()
    }
    /// All the words that were heard, for tests.
    #[doc(hidden)]
    pub fn heard_live(&self) -> &str {
        &self.agents.live.words
    }
    /// How many sentences went to the agent, and how long each gesture took to begin, for tests.
    #[doc(hidden)]
    pub fn lived(&self) -> (u32, &[f64]) {
        (self.agents.live.given, &self.agents.live.took)
    }
    /// Where its pointer is on the canvas, for tests.
    #[doc(hidden)]
    pub fn live_pointer(&self) -> Option<(f32, f32)> {
        self.agents.live.at
    }
}

/// Whether the one the voice leads waits for an answer.
fn is_asked(k: &Kalka, with: Option<u64>) -> bool {
    at_work(k, with).is_some_and(|i| k.agents.chats[i].asks())
}

/// Before each frame.
pub(super) fn follow(k: &mut Kalka, cx: &mut Cx) {
    if !k.agents.live.on {
        return;
    }
    if !is_seen(k) {
        // It never works in a document that is not on screen: what is half done is ended there.
        if let Some(d) = k.agents.live.doing.take()
            && let Some(tab) = k.tabs.iter_mut().find(|t| std::ptr::eq(k.agents.live.files.as_ptr(), Arc::as_ptr(&t.files)))
        {
            finish(tab, d)
        }
        k.agents.live.on = false;
        return;
    }
    let (now, calm) = (cx.time(), cx.is_calm() || k.moves_nothing());
    let mut l = std::mem::take(&mut k.agents.live);
    // Nothing more is said: nothing is waited for either.
    l.voiced |= voice::hears(k, To::Live);
    let over = l.voiced && !voice::hears(k, To::Live);
    if voice::loud(k, To::Live).last().is_some_and(|v| v > SPEAKS) {
        l.spoke = now
    }
    l.listen(k, now);
    if l.act(k, now, calm, over, cx) == Some(Order::Stop) {
        l.words.clear();
        voice::update(k, voice::Msg::Drop);
        l.on = false
    }
    if over && l.doing.is_none() && l.queue.is_empty() && l.read.is_empty() {
        l.on = false
    }
    l.glide(k, now, calm);
    if voice::hears(k, To::Live) || l.at.is_some() && (l.doing.is_some() || !l.read.is_empty()) {
        cx.again_in(if calm { 0.05 } else { 0.0 })
    }
    k.agents.live = l
}

impl State {
    /// Reads what was said since the last sentence.
    fn listen(&mut self, k: &mut Kalka, now: f64) {
        let said = spoken(&self.words).skip(self.from).collect::<Vec<_>>().join(" ");
        if said == self.read {
            return;
        }
        self.changed = now;
        if self.read.is_empty() {
            self.began = Some(Instant::now())
        }
        let names = names(k);
        let mut new = understand(&said, &|w| names.contains(w));
        // What it asks is answered with words, and not with gestures: "yes", "no", "in blue".
        // "No, rather…" is for who works, when no gesture was made since.
        if self.done.is_empty() && !said.is_empty() && !new.halts && is_asked(k, self.with) {
            new.orders.clear();
            new.unknown = Some(false)
        } else if self.group.all.is_empty() && self.done.is_empty() && matches!(new.orders.first(), Some(Order::No(_))) && at_work(k, self.with).is_some() {
            new.orders.clear();
            new.unknown = Some(false)
        }
        let same = self.heard.orders.iter().zip(&new.orders).take_while(|(a, b)| a == b).count();
        self.since.truncate(same);
        self.since.resize(new.orders.len(), now);
        (self.read, self.heard) = (said, new);
        if let Some(w) = self.heard.about.clone()
            && !(w.this && self.heard.open)
            && let Some(id) = self.find(k, &w)
        {
            self.aim = Some(id);
            // Shown as what is selected, unless the person has their hands on something.
            let e = &mut k.now_mut().edit;
            if !e.is_busy() && !e.doc.is_editing() && e.typing().is_none() && e.picked() != [id] {
                e.pick([id])
            }
        }
    }
    /// The layer that is meant, the same all along a sentence.
    fn find(&mut self, k: &Kalka, w: &Which) -> Option<Id> {
        let doc = &k.now().edit.doc;
        if let Some(f) = self.found.iter().find(|f| f.0 == *w) {
            return f.1.filter(|i| doc.page_of(*i).is_some());
        }
        let not = w.other.then(|| self.group.all.last().map(|g| g.0).or(self.aim)).flatten();
        let id = find(k, w, not, self.pointer);
        self.found.push((w.clone(), id));
        id
    }

    /// Does what is settled, one gesture at a time. Gives the order that ends it all.
    fn act(&mut self, k: &mut Kalka, now: f64, calm: bool, over: bool, cx: &mut Cx) -> Option<Order> {
        if self.heard.halts && !self.halted && (over || now - self.changed >= SETTLES) {
            self.halted = true;
            if let Some(i) = at_work(k, self.with) {
                chat::stop(k, i)
            }
        }
        let blocked = self.heard.unknown == Some(false);
        // What the words no longer say is taken back.
        let same = if blocked { 0 } else { self.done.iter().zip(&self.heard.orders).take_while(|(a, b)| a.order == **b).count() };
        if same < self.done.len() {
            if let Some(Doing { .. }) = self.doing.take() {
                k.now_mut().edit.doc.cancel()
            }
            self.queue.clear();
            for d in self.done.split_off(same).into_iter().rev() {
                self.take_back(k, d)
            }
        }
        if let Some(d) = &self.doing {
            let part = if calm { 1.0 } else { ((now - d.start) / TAKES).clamp(0.0, 1.0) as f32 };
            k.now_mut().with_sight(|e, s| d.how.set(e, s, d.id, 1.0 - (1.0 - part).powi(3)));
            if part < 1.0 {
                return None;
            }
            let d = self.doing.take()?;
            k.now_mut().edit.doc.commit();
            self.keep(k, d.id, d.act)
        }
        // Not under the hands of the person.
        if k.now().edit.doc.is_editing() || k.now().edit.is_busy() || k.now().edit.typing().is_some() {
            return None;
        }
        while let Some((id, act)) = (!self.queue.is_empty()).then(|| self.queue.remove(0)) {
            match self.start(k, id, act, now, cx) {
                Some(true) => return None,
                Some(false) => {}
                None => {
                    self.heard.unknown = Some(false);
                    self.queue.clear()
                }
            }
        }
        let n = self.done.len();
        if let Some(o) = self.heard.orders.get(n).filter(|_| self.heard.unknown != Some(false)).cloned() {
            let last = n + 1 == self.heard.orders.len();
            let wait = match (last, self.heard.open) {
                (true, true) => OPEN,
                (true, false) => SETTLES,
                _ => 0.0,
            };
            if !over && now - self.since[n] < wait {
                return None;
            }
            if o == Order::Stop {
                return Some(o);
            }
            self.took.push(now - self.since[n]);
            self.order(k, o);
            // The first frame of the gesture is this one.
            return if self.queue.is_empty() { None } else { self.act(k, now, calm, over, cx) };
        }
        // While the voice goes on, its words are only late; but a loud room is no voice.
        if !self.read.is_empty() && (over || now - self.changed.max(self.spoke.min(self.changed + 2.0)) > PAUSE) {
            if self.heard.unknown.is_some() {
                self.with = give(k, std::mem::take(&mut self.read), self.with, self.halted, self.began);
                self.given += 1
            }
            self.from = spoken(&self.words).count();
            (self.read, self.heard) = (String::new(), Heard::default());
            self.done.clear();
            self.found.clear();
            self.since.clear();
            self.halted = false
        }
        None
    }
    /// What an order is made of.
    fn order(&mut self, k: &mut Kalka, o: Order) {
        let mut d = Done { order: o.clone(), steps: vec![], took: None };
        let mut fails = false;
        match &o {
            Order::Do(w, a) => {
                let id = match w {
                    Some(w) => self.find(k, w),
                    None => {
                        let e = &k.now().edit;
                        e.one().or(self.aim.filter(|i| e.doc.page_of(*i).is_some())).or(e.hover)
                    }
                };
                match id {
                    Some(id) => {
                        // Another sentence about the same layer is another thing to take back.
                        if self.done.is_empty() || self.group.all.first().is_some_and(|g| g.0 != id) {
                            self.group = Group::default()
                        }
                        self.queue = vec![(id, a.clone())]
                    }
                    None => fails = true,
                }
            }
            Order::No(w) => {
                let other = w.as_ref().map(|w| self.find(k, w));
                let g = std::mem::take(&mut self.group);
                let took = g.all;
                for s in g.steps.iter().rev() {
                    undo_to(k, *s)
                }
                match other {
                    Some(Some(id)) if !took.is_empty() => self.queue = took.iter().map(|t| (id, t.1.clone())).collect(),
                    Some(None) => fails = true,
                    _ => {}
                }
                d.took = Some(took)
            }
            Order::Again => match self.group.all.last().cloned() {
                Some(g) => self.queue = vec![g],
                None => fails = true,
            },
            Order::Undo => drop(k.now_mut().edit.undo()),
            Order::Redo => drop(k.now_mut().edit.redo()),
            Order::Stop => {}
        }
        if fails {
            self.heard.unknown = Some(false);
            return;
        }
        self.done.push(d)
    }
    fn take_back(&mut self, k: &mut Kalka, d: Done) {
        match d.order {
            Order::Undo => drop(k.now_mut().edit.redo()),
            Order::Redo => drop(k.now_mut().edit.undo()),
            _ => {
                for s in d.steps.iter().rev() {
                    undo_to(k, *s)
                }
                let n = d.steps.len();
                self.group.steps.truncate(self.group.steps.len().saturating_sub(n));
                self.group.all.truncate(self.group.all.len().saturating_sub(n))
            }
        }
        if let Some(took) = d.took {
            // The next "no" is about the same.
            self.group = Group { all: took, steps: vec![] }
        }
    }
    /// A gesture is done.
    fn keep(&mut self, k: &Kalka, id: Id, act: Act) {
        let n = k.now().edit.doc.steps();
        if let Some(d) = self.done.last_mut() {
            d.steps.push(n)
        }
        if self.group.steps.is_empty() {
            self.group.all.clear()
        }
        self.group.all.push((id, act));
        self.group.steps.push(n)
    }
    /// Begins a gesture. `true` when it takes a while, `None` when this layer cannot have it.
    fn start(&mut self, k: &mut Kalka, id: Id, act: Act, now: f64, cx: &mut Cx) -> Option<bool> {
        let calm = k.moves_nothing();
        self.aim = Some(id);
        let tab = k.now_mut();
        let e = &mut tab.edit;
        if e.doc.page_of(id) != Some(e.page) || e.is_locked(id) {
            return None;
        }
        if e.picked() != [id] {
            e.pick([id])
        }
        let canvas = tab.canvas.as_ref()?;
        if act == Act::Show {
            tab.fly(cx, calm, crate::fly::NOTCH.max(0.4), |t| t.with_sight(|e, s| e.zoom_to_picked(s)));
            return Some(false);
        }
        let how = match &act {
            Act::Scale(by) => Some(How::Pull(e.hold_pull(canvas)?, *by)),
            Act::Color(c) => {
                let (prop, from) = painted(&e.doc, id)?;
                Some(How::Color(prop, from, Rgba::parse(c)?))
            }
            Act::Round(more) => {
                let r = canvas.rect_of(&e.doc, id)?;
                let is = px(&e.doc.look(id, "border-radius")).unwrap_or(0.0);
                Some(How::Round(is, if *more { (is * 2.0).max(12.0).min(r.w.min(r.h) / 2.0).max(is.min(r.h / 2.0)) } else { 0.0 }))
            }
            Act::Write(s) => Some(How::Write(words_in(&e.doc, id)?, s.clone())),
            _ => None,
        };
        if let Some(how) = how {
            e.doc.begin("Pebble");
            how.set(e, canvas, id, 0.02);
            self.doing = Some(Doing { id, act, start: now, how });
            return Some(true);
        }
        let before = e.doc.steps();
        match &act {
            Act::Bold if e.can_dress() => {
                if !e.is_dressed(Dress::Bold) {
                    e.flip_dress(Dress::Bold)
                }
            }
            Act::Align(side) if e.doc.is_text_layer(id) => {
                e.doc.begin("Pebble");
                restyle(&mut e.doc, id, &[("text-align", match side { Side::Left => "left", Side::Middle => "center", Side::Right => "right" })]);
                e.doc.commit()
            }
            Act::Align(side) if kalka_edit::floats(&e.doc, id) => e.align(canvas, Axis::X, match side { Side::Left => kalka_edit::Side::Start, Side::Middle => kalka_edit::Side::Middle, Side::Right => kalka_edit::Side::End }),
            Act::Duplicate => e.duplicate(canvas),
            Act::Delete => e.delete(canvas),
            Act::Hide => {
                e.doc.begin("Pebble");
                if !e.doc.has_attr(id, name::HIDDEN) {
                    e.hide(id)
                }
                e.doc.commit()
            }
            _ => return None,
        }
        if e.doc.steps() > before {
            self.keep(k, id, act)
        }
        Some(false)
    }

    /// Moves Pebble: to the corner it pulls, to what is named, else where it waits.
    fn glide(&mut self, k: &Kalka, now: f64, calm: bool) {
        let e = &k.now().edit;
        let Some(c) = &k.now().canvas else { return };
        let (w, h) = e.view;
        let (left, right) = e.under;
        let rest = e.camera.to_canvas(left + (w - left - right) / 2.0, h - 170.0);
        let home = e.camera.to_canvas(left + (w - left - right) / 2.0, h - 40.0);
        let to = self.aim.and_then(|i| c.rect_of(&e.doc, i)).filter(|r| !r.is_empty()).map_or(rest, |r| match self.doing.as_ref().map(|d| &d.how) {
            Some(How::Pull(..)) => (r.right(), r.bottom()),
            _ if self.heard.orders.iter().any(|o| matches!(o, Order::Do(_, Act::Scale(_)))) => (r.right(), r.bottom()),
            _ => (r.x + r.w * 0.62, r.y + r.h * 0.6),
        });
        let from = self.at.unwrap_or(home);
        self.at = Some(if calm { to } else { self.flight.go(from, to, now, now - self.time, GLIDE, e.camera.zoom) });
        self.time = now
    }
}
/// Takes back the last step when it is still the one that was made then: not what the person did since.
/// The words, without the signs that stand alone: they come and go.
fn spoken(s: &str) -> impl Iterator<Item = &str> {
    s.split_whitespace().filter(|w| w.contains(char::is_alphanumeric))
}
fn undo_to(k: &mut Kalka, steps: usize) {
    let e = &mut k.now_mut().edit;
    if e.doc.steps() == steps {
        e.undo();
    }
}
fn finish(tab: &mut crate::Tab, d: Doing) {
    tab.with_sight(|e, s| d.how.set(e, s, d.id, 1.0));
    tab.edit.doc.commit()
}
impl How {
    /// As it is after this part of the gesture, in the step that is open.
    fn set(&self, e: &mut Editor, s: &Canvas, id: Id, part: f32) {
        match self {
            How::Pull(p, k) => e.pull_to(s, p, 1.0 + (k - 1.0) * part),
            How::Color(prop, from, to) => {
                let c = if part >= 1.0 { *to } else { from.mix(*to, part) }.css();
                if *prop == "background-color" && !e.doc.look(id, "background-image").is_empty() {
                    restyle(&mut e.doc, id, &[("background-image", "none")])
                }
                restyle(&mut e.doc, id, &[(*prop, c)]);
                // Its words stay readable on it.
                if part >= 1.0 && *prop == "background-color" && e.doc.is_text_layer(id) {
                    let ink = e.doc.up(id).find_map(|u| Rgba::parse(&e.doc.solve(u, &e.doc.look(u, "color")))).unwrap_or(Rgba::of(255));
                    let (white, black) = (Rgba::of(u32::MAX), Rgba::of(0x111111ff));
                    if super::moods::contrast(ink, *to) < READS {
                        let ink = if super::moods::contrast(white, *to) > super::moods::contrast(black, *to) { white } else { black };
                        restyle(&mut e.doc, id, &[("color", ink.css())])
                    }
                }
            }
            How::Round(from, to) => restyle(&mut e.doc, id, &[("border-radius", px_text((from + (to - from) * part).round()))]),
            How::Write(on, s) => {
                let n = s.chars().count();
                let some: String = s.chars().take(((n as f32 * part).ceil() as usize).max(1)).collect();
                e.doc.set_words(*on, &some)
            }
        }
    }
}

/// What gets the colour of a layer, and the one it has: its ground, else its letters.
fn painted(d: &Doc, id: Id) -> Option<(&'static str, Rgba)> {
    let of = |p: &str| Rgba::parse(&d.solve(id, &d.look(id, p))).filter(|c| c.a > 0.0);
    let is_bare = d.look(id, "background-color").is_empty() && d.look(id, "background-image").is_empty() && d.look(id, "background").is_empty();
    if d.node(id).tag_name() == name::SVG || matches!(d.node(id).tag(), "img" | "video" | "picture") {
        return None;
    }
    if is_bare && d.is_text_layer(id) {
        return Some(("color", d.up(id).find_map(|u| Rgba::parse(&d.solve(u, &d.look(u, "color")))).unwrap_or(Rgba::parse("#111111")?)));
    }
    Some(("background-color", of("background-color").or_else(|| of("background")).unwrap_or(Rgba::parse("#ffffff")?)))
}
/// The one text of a layer.
fn words_in(d: &Doc, id: Id) -> Option<Id> {
    let mut all = d.walk(id).filter(|i| d.is_layer(*i) && d.is_text_layer(*i));
    all.next().filter(|_| all.next().is_none())
}

/// The layers of the page that are near enough to be meant, those of the frames in sight first.
fn near(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    let Some(c) = &k.now().canvas else { return vec![] };
    let seen = |b: &Id| c.rect_of(&e.doc, *b).is_some_and(|r| {
        let v = e.camera.rect_to_view(r);
        v.right() > 0.0 && v.bottom() > 0.0 && v.x < e.view.0 && v.y < e.view.1
    });
    let boards: Vec<Id> = e.doc.layers(e.body()).filter(seen).collect();
    boards.iter().flat_map(|b| e.doc.walk(*b)).filter(|i| e.doc.is_layer(*i)).take(MOST).collect()
}
fn names(k: &Kalka) -> HashSet<String> {
    let d = &k.now().edit.doc;
    near(k).into_iter().flat_map(|i| words_of(&d.layer_name(i)).collect::<Vec<_>>()).collect()
}
fn is_kind(d: &Doc, id: Id, kind: Kind) -> bool {
    let tag = d.node(id).tag();
    let called = |all: &[&str]| {
        let s = format!("{} {}", d.attr(id, name::KALKA_NAME), d.attr(id, name::CLASS)).to_lowercase();
        s.split(|c: char| !c.is_alphanumeric()).any(|w| all.contains(&w))
    };
    match kind {
        Kind::Button => tag == "button" || called(&["button", "btn", "cta", "bouton"]) || tag == "a" && !d.look(id, "background-color").is_empty(),
        Kind::Title => matches!(tag, "h1" | "h2" | "h3" | "h4") || d.is_text_layer(id) && called(&["title", "titre", "heading", "headline"]),
        Kind::Text => d.is_text_layer(id) && tag != "button",
        Kind::Image => matches!(tag, "img" | "picture" | "video") || called(&["image", "photo", "picture"]) && !d.is_text_layer(id),
        Kind::Card => called(&["card", "carte"]) || tag == "article",
        Kind::Icon => tag == "svg" || called(&["icon", "logo", "icone"]),
        Kind::Menu => tag == "nav" || called(&["nav", "navbar", "menu", "navigation"]),
        Kind::Field => matches!(tag, "input" | "textarea" | "select") || called(&["input", "field", "champ"]),
        Kind::Link => tag == "a",
        Kind::Section => matches!(tag, "section" | "header" | "footer" | "main") || called(&["section", "block", "bloc"]),
        Kind::Screen => d.is_artboard(id),
    }
}
/// The layer that is meant: what the person points at, else what is nearest to it, to the selection or to the middle.
fn find(k: &Kalka, w: &Which, not: Option<Id>, pointer: Option<(f32, f32)>) -> Option<Id> {
    let e = &k.now().edit;
    let (d, c) = (&e.doc, k.now().canvas.as_ref()?);
    let here = pointer.map(|p| e.camera.to_canvas(p.0, p.1));
    if w.this && w.kind.is_none() && w.names.is_empty() && !w.other {
        return here.and_then(|(x, y)| e.layer_at(c, x, y, false)).or(e.one());
    }
    let same = |i: Id| match (w.kind, not) {
        (Some(kind), _) => is_kind(d, i, kind),
        // "The other one": of the same kind.
        (None, Some(n)) if w.names.is_empty() => [Kind::Button, Kind::Title, Kind::Card, Kind::Image, Kind::Icon, Kind::Field, Kind::Text].into_iter().find(|kind| is_kind(d, n, *kind)).map_or(d.node(i).tag_name() == d.node(n).tag_name(), |kind| is_kind(d, i, kind)),
        _ => true,
    };
    let named = |i: Id| if w.names.is_empty() { 0 } else {
        let words: Vec<String> = words_of(&format!("{} {}", d.layer_name(i), if d.is_text_layer(i) { d.text_of(i) } else { String::new() })).collect();
        w.names.iter().filter(|n| words.contains(n)).count()
    };
    let from = not.and_then(|n| c.rect_of(d, n)).map(|r| r.center()).or(here.filter(|_| pointer.is_some())).or(e.bounds(c).map(|r| r.center())).unwrap_or_else(|| e.camera.to_canvas(e.view.0 / 2.0, e.view.1 / 2.0));
    let all: Vec<Id> = near(k).into_iter().filter(|i| Some(*i) != not && !not.is_some_and(|n| d.is_inside(*i, n) || d.is_inside(n, *i)) && !e.is_locked(*i) && same(*i)).collect();
    let set: HashSet<Id> = all.iter().copied().collect();
    let best = |i: &Id| {
        let r = c.rect_of(d, *i).filter(|r| !r.is_empty())?;
        let (x, y) = ((from.0 - r.x).min(0.0).abs().max(from.0 - r.right()).max(0.0), (from.1 - r.y).min(0.0).abs().max(from.1 - r.bottom()).max(0.0));
        let far = x.hypot(y);
        // "The title": the first of the page before those of its cards.
        let rank = if w.kind == Some(Kind::Title) && !w.this { d.node(*i).tag().strip_prefix('h').and_then(|n| n.parse::<f32>().ok()).unwrap_or(5.0) * 600.0 } else { 0.0 };
        Some((*i, far + rank - 1e6 * named(*i) as f32))
    };
    // A button, not what is in it.
    let outer = |i: &Id| w.kind.is_none() || w.kind == Some(Kind::Text) || !d.up(*i).skip(1).any(|u| set.contains(&u)) || w.kind == Some(Kind::Card);
    all.iter().filter(|i| outer(i) && (w.names.is_empty() || named(**i) > 0)).filter_map(best).min_by(|a, b| a.1.total_cmp(&b.1)).map(|b| b.0)
}
/// The conversation of the voice, when it works in the document on screen.
fn at_work(k: &Kalka, with: Option<u64>) -> Option<usize> {
    let tab = k.tabs.get(k.tab)?;
    k.agents.chats.iter().position(|c| Some(c.number) == with && c.is_of(tab) && c.is_busy())
}
/// What is more than an order goes to who draws, with what is selected. Who works on the last thing said hears this one
/// too, at once. Gives who that is.
fn give(k: &mut Kalka, words: String, with: Option<u64>, halted: bool, began: Option<Instant>) -> Option<u64> {
    if let Some(i) = at_work(k, with) {
        // It asked something: this is the answer.
        let c = &mut k.agents.chats[i];
        if c.asks_right() {
            // Leave is never given by what was said before the question was on screen.
            if c.asks_since().zip(began).is_none_or(|(asked, began)| began <= asked) && leave(&words).is_some() {
                return with;
            }
            let labels: Vec<String> = c.choices().iter().map(|o| o.label.clone()).collect();
            let said = match leave(&words) {
                Some(Leave::Yes) => labels.first().cloned(),
                // What cannot be given for good is given this once.
                Some(Leave::Always) => labels.get(labels.len().saturating_sub(2)).cloned(),
                Some(Leave::No) => labels.last().cloned(),
                None => None,
            };
            c.reply(Some(said.unwrap_or(words)), "")
        } else if c.asks() {
            c.reply(Some(words), "")
        } else {
            // "Yes, go ahead" to who works already.
            if matches!(leave(&words), Some(Leave::Yes | Leave::Always)) {
                return with;
            }
            chat::say_with(k, i, words, vec![], format!("{ALOUD}\n\n{MEANWHILE}"));
            chat::interrupt(k, i)
        }
        k.agents.chats[i].aside = true;
        return with;
    }
    // One that "wait" stopped goes on from there.
    let tab = &k.tabs[k.tab];
    let same = halted.then(|| k.agents.chats.iter().position(|c| Some(c.number) == with && c.is_of(tab))).flatten();
    let i = same.or_else(|| here::free(k))?;
    super::finished::anew(k, i);
    chat::say_with(k, i, words, vec![], if same.is_some() { format!("{ALOUD}\n\n{MEANWHILE}") } else { ALOUD.into() });
    k.agents.chats[i].aside = true;
    Some(k.agents.chats[i].number)
}

/// Pebble, and its voice ring while it listens. `r` is the view.
pub(super) fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    if !is_seen(k) {
        return;
    }
    let l = &k.agents.live;
    let Some((x, y)) = l.at else { return };
    let (x, y) = k.now().edit.camera.to_view(x, y);
    let (x, y) = (r.x + x, r.y + y);
    let color = crew::color(0);
    // Nothing is meant yet: it listens.
    let loud = voice::loud(k, To::Live).last().unwrap_or(0.0).min(1.0);
    if l.aim.is_none() || l.read.is_empty() {
        let side = 26.0 + 22.0 * loud;
        p.round(Rect::new(x + 6.0 - side / 2.0, y + 6.0 - side / 2.0, side, side), side / 2.0, color.fade(0.18))
    }
    if let Some(Doing { how: How::Color(_, _, to), .. }) = &l.doing {
        // What it paints with.
        let c = to.bits();
        p.round(Rect::new(x - 17.0, y - 17.0, 16.0, 16.0), 8.0, kalka_ui::Ink::WHITE);
        p.round(Rect::new(x - 15.0, y - 15.0, 12.0, 12.0), 6.0, kalka_ui::Ink::same(c))
    }
    let camera = &k.now().edit.camera;
    l.flight.paint(p, l.time, color, |x, y| { let v = camera.to_view(x, y); (r.x + v.0, r.y + v.1) });
    seen::leaning(p, x, y, l.flight.leans(camera.zoom), crew::name(0), kalka_ui::Ink { dark: color.light, ..color }, "")
}
/// One line over the tools: the voice and its last words.
pub(crate) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, spot: Rect) {
    if !is_seen(k) {
        return;
    }
    let sight = k.now().panes.sight(spot);
    let l = &k.agents.live;
    let most = 56;
    let n = l.read.chars().count();
    let words: String = if n > most { format!("…{}", l.read.chars().skip(n - most).collect::<String>()) } else { l.read.clone() };
    let w = 460.0_f32.min(sight.w - 24.0);
    let at = Float::At(sight.x - spot.x + (sight.w - w) / 2.0, sight.y - spot.y + sight.h - crate::tool_bar::foot(k, spot) - 44.0);
    let loud: Vec<f32> = voice::loud(k, To::Live).collect();
    let loud: Vec<f32> = loud[loud.len().saturating_sub(5)..].to_vec();
    ui.row("live", bx().w(w).h(44.0).mid().gap(10.0).pads(12.0, 0.0, 8.0, 0.0).round(12.0).bg(PANEL).border(EDGE).shadow(10.0, 24.0, 0.35).float(at).enter(Enter::From(0.0, 8.0, 0.0)), |ui| {
        super::panel::creature(ui, 20.0);
        ui.paint("voice", bx().size(27.0, 20.0), move |p, r| {
            for i in 0..5 {
                let h = 3.0 + loud.get(i).copied().unwrap_or(0.0).min(1.0) * 15.0;
                p.round(Rect::new(r.x + i as f32 * 6.0, r.y + (r.h - h) / 2.0, 3.0, h), 1.5, ACCENT_TEXT)
            }
        });
        let empty = words.is_empty();
        ui.row("words", bx().fill_w().clip(), |ui| drop(ui.text(if empty { t("Say what to change").to_string() } else { words }, txt(13.0).color(if empty { INK_MUTED } else { INK }).fill())));
        ui.icon_button("stop", Icon::Close, 28.0, false, crate::Msg::Do(crate::Command::Live)).tip(t("Stop listening"), "");
    });
}
