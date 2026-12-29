// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The clock, the pointer and the keys of a prototype being played.
use crate::drive::LONG;
use crate::fade::How;
use crate::film::{Film, Showing, Wear};
use crate::live::{Copy, Followed, Live};
use crate::pose::{Frame, Now, Nudge, Put, Scrolled, Was, by_name};
use crate::reel::{Mark, Playing, Reels};
use crate::touch::{State, is_written_in, takes_focus};
use crate::stage::{Aside, Change, Stage, open_at};
use kalka_canvas::{Letters, Load, Wake, asked_size};
use kalka_doc::{Doc, Id};
use kalka_gfx::{Color, Gpu, Rect, Scene};
use kalka_proto::control::{Plays, With};
use kalka_proto::ease::curve_at;
use kalka_proto::motion::{self, Hover, Press};
use kalka_proto::persona::{self, Persona};
use kalka_proto::player::{Over, reactions};
use std::time::Duration;
use kalka_proto::{Device, Do, Move, On, Player, Reaction, Run, Step, Transition, Way, device, frame};

/// How far the pointer goes, in points, before it drags.
const DRAG: f32 = 6.0;
/// And before it is a swipe.
const SWIPE: f32 = 30.0;
/// How long a layer takes to light up under the pointer, and the hints of a click that did nothing.
const LIGHT: f64 = 0.2;
const HINT: f64 = 0.7;
const HINT_FADES: f64 = 0.4;
/// The longest a change waits for its pictures.
const PATIENCE: f64 = 1.5;
/// How long the caret of a field shows, then hides.
const BLINK: f64 = 0.53;
const CHOSEN: Color = Color(0x0d99ff40);
const RING: Color = Color(0x0d99ffff);

/// A frame on show, placed: from the back to the front.
struct Seen {
    id: Id,
    puts: Vec<Put>,
    /// Drawn on a colour that covers what is under it.
    veil: Option<(Color, f32)>,
    lit: Vec<(usize, f32)>,
    looks: Vec<(usize, Wear)>,
    /// It is leaving: it no longer answers.
    gone: bool,
}

/// A step on its way.
struct Moving {
    step: Step,
    run: Option<Run>,
    /// When it started; not before what comes is painted.
    since: Option<f64>,
    asked: f64,
    /// Where the layers were, for smart animate, then where each new one starts.
    was: Vec<Was>,
    matched: Option<Vec<Nudge>>,
    apart: Vec<(usize, Rect)>,
    /// How far the screen left behind was scrolled.
    outer: Scrolled,
    /// A scroll: from where to where.
    slides: Vec<(Scrolled, Scrolled)>,
}
impl Moving {
    fn transition(&self) -> Option<&Transition> {
        match &self.step {
            Step::Screen { transition, .. } | Step::Scroll { transition, .. } => transition.as_ref(),
            Step::Open { over, .. } | Step::Shut(over) => over.transition.as_ref(),
            _ => None,
        }
    }
    /// The frame it brings.
    fn brings(&self) -> Option<Id> {
        match &self.step {
            Step::Screen { to, .. } => Some(*to),
            Step::Open { over, .. } => Some(over.frame),
            _ => None,
        }
    }
}

/// Something that happens later.
struct Wait {
    at: f64,
    from: Id,
    reaction: Reaction,
    /// It is of a hover or a press, and is forgotten with it.
    held: bool,
}
/// A layer lit by the pointer, on its way in or out.
#[derive(Clone, Copy)]
struct Lit {
    id: Id,
    press: bool,
    on: bool,
    since: f64,
    from: f32,
}
impl Lit {
    fn at(&self, now: f64) -> f32 {
        let t = curve_at([0.2, 0.8, 0.2, 1.0], ((now - self.since) / LIGHT).clamp(0.0, 1.0) as f32);
        self.from + (if self.on { 1.0 } else { 0.0 } - self.from) * t
    }
}
struct Pressed {
    x: f32,
    y: f32,
    on: Option<Id>,
    dragged: bool,
    /// How many times it was pressed there in a row.
    clicks: u8,
    /// When it becomes a long press, and what that does.
    long: Option<(f64, Id, Reaction)>,
    /// The layers under it, from the inside out: a control may have new ones when it is let go.
    under: Vec<Id>,
    control: Option<(usize, Plays)>,
    /// What the pointer moves instead of dragging: a slider, or the caret of a field.
    slides: Option<usize>,
    types: bool,
}

/// What to do with the caret where the pointer is.
#[derive(Clone, Copy, PartialEq)]
enum Aim {
    Put,
    /// Only the end of the selection.
    Extend,
    Word,
    Line,
}

pub struct Show {
    /// Live backgrounds stay still: the person wants fewer animations.
    pub calm: bool,
    /// In how long an object that moves shows its next picture.
    next_movie: Option<f32>,
    pub player: Player,
    page: usize,
    film: Film,
    pub(crate) reels: Reels,
    stage: Stage,
    device: Option<Device>,
    pub(crate) now: f64,
    view: (f32, f32),
    seen: Vec<Seen>,
    moving: Option<Moving>,
    /// How far the view is scrolled over a screen taller than it, in points.
    down: f32,
    scrolls: Vec<Scrolled>,
    outer: Scrolled,
    /// When each frame came; not before it is painted.
    born: Vec<(Id, Option<f64>)>,
    waits: Vec<Wait>,
    lit: Vec<Lit>,
    under: Vec<Id>,
    pressed: Option<Pressed>,
    /// A layer that follows the pointer: which, from where, and how far.
    follows: Option<(Id, f32, f32)>,
    hint: Option<f64>,
    address: Option<String>,
    /// What is on show is drawn as the document says.
    settled: bool,
    /// The document that plays, when it is not the one given: `live` lends it.
    pub(crate) copy: Option<Box<Copy>>,
    pub(crate) followed: Option<Followed>,
    /// Who it is seen as, then the language and the day of what an account shows.
    pub(crate) persona: Persona,
    pub(crate) speaks: (usize, i64),
    pub(crate) has_dark: bool,
    /// Where in the view the caret was asked to go; whether it only moves the end of the selection.
    aims: Option<(f32, f32, Aim)>,
    /// The words typed in, and how far they went under the edge of their field for the caret to be seen.
    slid: Option<(Id, f32, f32)>,
    /// When the caret last moved.
    typed: f64,
    /// The element of a written page that has the keyboard, and whether it shows it.
    focus: Option<(Id, bool)>,
    pub(crate) drive: crate::drive::Drive,
    /// How many variables were set since the last frame.
    pub(crate) sets: u32,
}

impl Show {
    pub fn new(d: &Doc, page: usize, start: Id, load: Load, wake: Wake) -> Show {
        let mut s = Show {
            calm: false,
            player: Player::new(page, start),
            page,
            film: Film::new(load.clone(), wake.clone()),
            reels: Reels::new(load, wake),
            next_movie: None,
            stage: Stage::default(),
            device: None,
            now: 0.0,
            view: (0.0, 0.0),
            seen: vec![],
            moving: None,
            down: 0.0,
            scrolls: vec![],
            outer: Scrolled::default(),
            born: vec![],
            waits: vec![],
            lit: vec![],
            under: vec![],
            pressed: None,
            follows: None,
            hint: None,
            address: None,
            settled: false,
            copy: None,
            followed: None,
            persona: Persona::Designed,
            speaks: (0, 0),
            has_dark: false,
            aims: None,
            focus: None,
            slid: None,
            typed: 0.0,
            drive: Default::default(),
            sets: 0,
        };
        s.live(d, |s, l| s.start(l));
        s
    }
    pub fn stage(&self) -> Stage {
        self.stage
    }
    pub fn page(&self) -> usize {
        self.page
    }
    pub fn device(&self) -> Option<&Device> {
        self.device.as_ref()
    }
    /// Shows something of the prototype already.
    pub fn is_on(&self) -> bool {
        !self.seen.is_empty()
    }
    /// The last step is over, and all it changed is painted.
    pub fn is_still(&self) -> bool {
        self.is_on() && self.settled && self.moving.is_none() && self.born.iter().all(|b| b.1.is_some())
    }
    /// The address a link asked for.
    pub fn take_address(&mut self) -> Option<String> {
        self.address.take()
    }
    /// Frees its pictures. It is over.
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.reels.clear(gpu);
        self.film.clear(gpu)
    }

    // ---- what plays

    /// Back to the first screen, as if nothing had happened.
    pub fn reset(&mut self, d: &Doc) {
        self.player.restart();
        self.on_phone(d);
        self.anew(d)
    }
    /// From the first screen, as someone else sees it. `language` is one of the app's, `today` in days
    /// since 1970: for what an account shows.
    pub fn see_as(&mut self, d: &Doc, who: Persona, language: usize, today: i64) {
        self.persona = who;
        self.speaks = (language, today);
        self.reset(d)
    }
    pub fn persona(&self) -> Persona {
        self.persona
    }
    /// The document has a dark mode to be seen in.
    pub fn has_dark(&self) -> bool {
        self.has_dark
    }
    /// A phone starts on the screen drawn for it.
    fn on_phone(&mut self, d: &Doc) {
        if self.persona == Persona::Mobile
            && let Some(s) = persona::on_phone(d, self.page, self.player.screen())
        {
            self.player.go_on(s)
        }
    }
    /// How wide a screen can be, on a phone that shows what was drawn for a larger one.
    fn room(&self) -> Option<f32> {
        self.device.as_ref().filter(|_| self.persona == Persona::Mobile).map(|d| d.size().0)
    }
    /// It has to be narrowed before it shows.
    fn is_too_wide(&self, d: &Doc, id: Id) -> bool {
        self.room().is_some_and(|r| asked_size(d, id).0.unwrap_or(f32::MAX) > r + 0.5)
    }
    /// From another screen.
    pub fn start_at(&mut self, d: &Doc, screen: Id) {
        self.player.start_at(screen);
        self.on_phone(d);
        self.anew(d)
    }
    /// On a screen the flow went to already: the document was read again.
    pub fn go_on(&mut self, d: &Doc, screen: Id) {
        self.player.go_on(screen);
        self.anew(d)
    }
    /// From the document as designed: no control was used, no variable set.
    fn anew(&mut self, d: &Doc) {
        if self.copy.take().is_some() {
            self.film.read_again()
        }
        self.followed = None;
        self.live(d, |s, l| s.start(l))
    }
    /// The document that plays is another one, with the same layers.
    pub(crate) fn changed_hands(&mut self, l: &Live) {
        self.film.read_again();
        self.player.let_go();
        self.under.clear();
        self.lit.clear();
        self.pressed = None;
        self.follows = None;
        self.aims = None;
        self.arm(l)
    }
    /// Everything at rest on the screen the player is on.
    fn start(&mut self, d: &Doc) {
        self.reels.restart();
        self.scrolls.clear();
        self.outer = Scrolled::default();
        self.born.clear();
        self.moving = None;
        self.lit.clear();
        self.under.clear();
        self.pressed = None;
        self.follows = None;
        self.hint = None;
        self.focus = None;
        self.down = 0.0;
        self.aims = None;
        self.drive.clear();
        self.comes(d, self.player.screen())
    }
    /// A frame comes on screen: its animations start when it is painted, and so do its delays.
    fn comes(&mut self, d: &Doc, id: Id) {
        self.born.retain(|b| b.0 != id);
        self.born.push((id, None));
        // Its inner lists are at their top again.
        self.scrolls.retain(|s| s.on.and_then(|o| d.artboard_of(o)) != Some(id));
        self.drive.arm(d, id, true, self.now);
        self.arm(d)
    }
    /// Starts the delays of what is on show.
    fn arm(&mut self, d: &Doc) {
        self.waits.clear();
        for f in self.player.shown().collect::<Vec<_>>() {
            self.drive.arm(d, f, false, self.now);
            self.wait_in(d, f)
        }
    }
    fn wait_in(&mut self, d: &Doc, layer: Id) {
        for (from, r) in reactions(d, layer).into_iter().filter(|(_, r)| r.trigger.on == Some(On::Delay)) {
            self.waits.push(Wait { at: self.now + f64::from(r.trigger.delay), from, reaction: r, held: false })
        }
    }
    pub(crate) fn run(&mut self, from: Id, r: Reaction) {
        if r.trigger.delay > 0.0 && r.trigger.on != Some(On::Delay) {
            self.waits.push(Wait { at: self.now + f64::from(r.trigger.delay), from, reaction: r, held: false })
        } else {
            self.player.run(from, &r)
        }
    }
    /// Runs what a trigger starts on a layer. Says whether there was something.
    fn fire(&mut self, d: &Doc, on: On, id: Option<Id>) -> bool {
        let found = id.filter(|i| d.has(*i)).and_then(|i| self.player.found(d, on, i));
        let any = found.is_some();
        if let Some((from, r)) = found {
            self.run(from, r)
        }
        any
    }

    /// What time brings: the end of a step, and what was waiting.
    fn pass(&mut self, d: &Doc) {
        let now = self.now;
        if self.moving.as_ref().is_some_and(|m| m.since.is_some_and(|s| m.run.as_ref().is_none_or(|r| now - s >= f64::from(r.seconds)))) {
            self.settle()
        }
        if self.hint.is_some_and(|h| now - h >= HINT) {
            self.hint = None
        }
        self.lit.retain(|l| l.on || now - l.since < LIGHT);
        let (ready, rest) = std::mem::take(&mut self.waits).into_iter().partition(|w| w.at <= now);
        self.waits = rest;
        if let Some(p) = &mut self.pressed
            && !p.dragged
            && p.long.as_ref().is_some_and(|l| l.0 <= now)
            && let Some((_, from, r)) = p.long.take()
        {
            // It is no click any more.
            p.dragged = true;
            if d.has(from) {
                self.player.run(from, &r)
            }
        }
        for w in ready {
            // A new variant takes the place of what waited.
            if d.has(w.from) && d.artboard_of(w.from).is_some() {
                self.player.run(w.from, &w.reaction)
            }
        }
    }
    fn settle(&mut self) {
        if let Some(m) = self.moving.take() {
            for s in m.slides {
                self.scroll_to(s.1)
            }
        }
    }
    /// Plays what is lined up until something takes time.
    fn pump(&mut self, d: &mut Live) {
        while self.moving.is_none() {
            let Some(s) = self.player.next(d) else { return };
            self.begin(d, s)
        }
    }
    fn begin(&mut self, d: &mut Live, step: Step) {
        let mut m = Moving { step: step.clone(), run: None, since: None, asked: self.now, was: vec![], matched: None, apart: vec![], outer: self.outer, slides: vec![] };
        m.run = m.transition().map(|t| Run::new(t.ease, t.seconds));
        match step {
            Step::Screen { from, to, transition, keep_scroll, .. } => {
                if transition.is_some_and(|t| t.kind == Move::Smart || t.matching) {
                    m.was = self.places_of(from)
                }
                if !keep_scroll {
                    self.outer = Scrolled::default();
                    self.down = 0.0
                }
                self.comes(d, to);
                self.moving = Some(m)
            }
            Step::Open { over, .. } => {
                self.comes(d, over.frame);
                self.moving = Some(m)
            }
            Step::Shut(_) => {
                self.arm(d);
                m.since = Some(self.now);
                self.moving = m.run.is_some().then_some(m)
            }
            Step::Scroll { to, .. } => {
                m.slides = self.ways_to(d, to);
                m.since = Some(self.now);
                self.moving = Some(m);
                if self.moving.as_ref().is_some_and(|m| m.run.is_none()) {
                    self.settle()
                }
            }
            Step::Address(a) => self.address = Some(a),
            Step::Media { on, what, by } => self.reels.ask(on, &what, by),
            Step::Change { instance, transition, .. } => {
                if self.play(d, &step) {
                    if let Some((t, frame)) = transition.zip(d.artboard_of(instance)) {
                        self.film.change(frame, How::By { run: Run::new(t.ease, t.seconds).into(), smart: t.kind == Move::Smart })
                    }
                    // The delays of the old variant are over, those of the new one start.
                    self.waits.retain(|w| d.up(w.from).all(|i| i != instance) && d.artboard_of(w.from).is_some());
                    self.wait_in(d, instance)
                }
            }
            Step::Set { .. } | Step::Mode { .. } => {
                if self.play(d, &step) {
                    self.soften();
                    if let Step::Set { variable, .. } = &step {
                        self.variable_changed(d, variable)
                    }
                }
            }
            Step::Animate { on, play } => self.animate(d, on, play),
            Step::Dress { on, transition, .. } => {
                if self.play(d, &step) && let Some(frame) = d.artboard_of(on) {
                    self.turn(frame, transition)
                }
            }
            Step::Later { from, actions, seconds, held } => self.waits.push(Wait { at: self.now + f64::from(seconds), from, reaction: Reaction::new(On::Delay, actions), held }),
            Step::Restored { transition, .. } => {
                if self.play(d, &step)
                    && let Some(c) = &mut d.copy
                {
                    c.all.redraw()
                }
                for f in self.player.shown().collect::<Vec<_>>() {
                    self.turn(f, transition)
                }
                for f in self.player.shown().collect::<Vec<_>>() {
                    if !self.born.iter().any(|b| b.0 == f) {
                        self.born.push((f, None))
                    }
                }
                self.arm(d)
            }
        }
    }
    /// A frame goes to its new look as an action says.
    fn turn(&mut self, frame: Id, how: Option<Transition>) {
        if let Some(t) = how {
            self.film.change(frame, How::By { run: Run::new(t.ease, t.seconds).into(), smart: true })
        }
    }
    /// The layer under the pointer is hovered or pressed, or none is any more.
    fn hold(&mut self, d: &Doc, on: On, id: Option<Id>) {
        self.player.hold(d, on, id);
        if !self.player.holds() {
            self.waits.retain(|w| !w.held)
        }
    }
    pub(crate) fn painted(&self, frame: Id) -> Option<&Frame> {
        self.film.current(frame).map(|f| &**f)
    }
    pub(crate) fn scrolls(&self) -> &[Scrolled] {
        &self.scrolls
    }
    /// How far the view of a frame is scrolled, and what part of all it can be.
    pub(crate) fn scrolled(&self, frame: Id) -> (Scrolled, f32) {
        if frame != self.player.screen() {
            return Default::default();
        }
        let (now, slack) = (self.scroll_of(None), self.slack_of(None).1);
        let own = self.scroll_of(Some(frame)).y / self.slack_of(Some(frame)).1.max(1.0);
        (now, if slack > 0.0 { now.y / slack } else { own }.clamp(0.0, 1.0))
    }
    /// What the view shows of a frame that came, in the pixels of the screen.
    pub(crate) fn sight_of(&self, frame: Id) -> Option<Rect> {
        self.born.iter().find(|b| b.0 == frame)?.1?;
        let k = self.stage.zoom.max(0.01);
        Some(if self.device.is_some() { Rect::new(0.0, 0.0, self.stage.w, self.stage.h) } else { Rect::new(0.0, 0.0, self.view.0 / k, self.view.1 / k) })
    }
    /// Does what a step does to the document. Without a copy it does nothing: the design is not to be played with.
    fn play(&self, d: &mut Live, step: &Step) -> bool {
        d.copy.as_mut().is_some_and(|c| step.play(&mut c.doc, self.page))
    }
    fn places_of(&self, frame: Id) -> Vec<Was> {
        let seen = self.seen.iter().find(|s| s.id == frame);
        seen.and_then(|s| Some(self.film.current(frame)?.places(&s.puts))).unwrap_or_default()
    }

    // ---- scrolling

    fn scroll_of(&self, on: Option<Id>) -> Scrolled {
        match on {
            None if self.device.is_some() => self.outer,
            None => Scrolled { on: None, x: 0.0, y: self.down / self.stage.zoom.max(0.01) },
            Some(_) => self.scrolls.iter().find(|s| s.on == on).copied().unwrap_or(Scrolled { on, x: 0.0, y: 0.0 }),
        }
    }
    /// Scrolls a layer, or the screen, as far as its content goes.
    fn scroll_to(&mut self, to: Scrolled) {
        let (across, down) = self.slack_of(to.on);
        let s = Scrolled { x: to.x.clamp(0.0, across), y: to.y.clamp(0.0, down), ..to };
        match s.on {
            None if self.device.is_some() => self.outer = s,
            None => self.down = s.y * self.stage.zoom,
            on => {
                self.scrolls.retain(|x| x.on != on);
                self.scrolls.push(s)
            }
        }
    }
    pub(crate) fn frame_with(&self, id: Id) -> Option<(&Frame, usize)> {
        self.seen.iter().rev().find_map(|s| {
            let f = self.film.current(s.id)?;
            Some((&**f, f.at(id)?))
        })
    }
    fn slack_of(&self, on: Option<Id>) -> (f32, f32) {
        match on {
            Some(id) => self.frame_with(id).map_or((0.0, 0.0), |(f, i)| f.cells[i].slack),
            None if self.device.is_none() => (0.0, self.stage.slack / self.stage.zoom.max(0.01)),
            None => {
                let Some(f) = self.film.current(self.player.screen()) else { return (0.0, 0.0) };
                // What a frame clips or scrolls by itself is not the screen's to scroll.
                let (w, h) = if f.cells.first().is_some_and(|c| c.clips) { f.size() } else { f.whole() };
                ((w - self.stage.w).max(0.0), (h - self.stage.h).max(0.0))
            }
        }
    }
    /// What scrolls around a layer, from the inside out: its frames that do, then the screen.
    fn scrollers(&self, id: Option<Id>) -> Vec<Option<Id>> {
        let mut out = vec![];
        if let Some((f, mut i)) = id.and_then(|i| self.frame_with(i)) {
            loop {
                if f.cells[i].scrolls() {
                    out.push(Some(f.cells[i].id))
                }
                if i == 0 {
                    break;
                }
                i = f.cells[i].up
            }
        }
        out.push(None);
        out
    }
    /// The wheel over a point of the view.
    pub fn wheel(&mut self, x: f32, y: f32, dx: f32, dy: f32) {
        let k = self.stage.zoom.max(0.01);
        for on in self.scrollers(self.hit(x, y)) {
            // An overlay does not scroll the screen under it.
            if on.is_none() && !self.player.overs().is_empty() && self.device.is_some() {
                return;
            }
            let now = self.scroll_of(on);
            let (across, down) = self.slack_of(on);
            let to = Scrolled { on, x: (now.x + dx / k).clamp(0.0, across), y: (now.y + dy / k).clamp(0.0, down) };
            if to != now {
                return self.scroll_to(to);
            }
        }
    }
    /// The scrolls that bring a layer to the top of what shows it.
    fn ways_to(&self, d: &Doc, to: Id) -> Vec<(Scrolled, Scrolled)> {
        let Some((f, i)) = self.frame_with(to).filter(|_| d.has(to)) else { return vec![] };
        let mut r = f.cells[i].rect;
        let mut out = vec![];
        for on in self.scrollers(Some(to)).into_iter().filter(|s| *s != Some(to)) {
            let from = on.and_then(|s| f.at(s)).map_or(Rect::default(), |s| f.cells[s].rect);
            let (across, down) = self.slack_of(on);
            out.push((self.scroll_of(on), Scrolled { on, x: (r.x - from.x).clamp(0.0, across), y: (r.y - from.y).clamp(0.0, down) }));
            // The next one out brings this one to its top.
            r = from
        }
        out
    }

    // ---- the pointer and the keys, in points from the view's corner

    /// The layer under a point. An open overlay covers what is under it.
    pub fn hit(&self, x: f32, y: f32) -> Option<Id> {
        let (x, y) = self.stage.inside(x, y);
        if x < 0.0 || y < 0.0 || x >= self.stage.w || y >= self.stage.h {
            return None;
        }
        let top = self.seen.iter().rev().find(|s| !s.gone)?;
        let f = self.film.current(top.id)?;
        f.hit(&top.puts, x, y).map(|i| f.cells[i].layer())
    }
    /// Where a layer is in the view, and where it is seen, when it is on show.
    pub fn rect_of(&self, id: Id) -> Option<(Rect, Rect)> {
        let k = self.stage.zoom;
        self.seen.iter().rev().filter(|s| !s.gone).find_map(|s| {
            let p = s.puts.get(self.film.current(s.id)?.at(id)?)?;
            let on = |r: Rect| r.scaled(k).moved(self.stage.x, self.stage.y);
            Some((on(p.r), on(p.r.cut(&p.clip))))
        })
    }
    /// The screens and overlays on show, the last on top.
    pub fn shown(&self) -> impl DoubleEndedIterator<Item = Id> + '_ {
        self.seen.iter().filter(|s| !s.gone).map(|s| s.id)
    }
    /// The layers under a point that are in the document still, from the inside out: what is drawn may be
    /// a moment late.
    fn under_at(&self, d: &Doc, x: f32, y: f32) -> Vec<Id> {
        let there = |i: &Id| d.has(*i) && d.artboard_of(*i).is_some();
        let Some((f, mut i)) = self.hit(x, y).and_then(|h| self.frame_with(h)) else { return vec![] };
        while !there(&f.cells[i].id) {
            if i == 0 {
                return vec![];
            }
            i = f.cells[i].up
        }
        let id = f.cells[i].id;
        let frame = d.artboard_of(id);
        let mut out: Vec<Id> = d.up(id).collect();
        // Not the page around it.
        out.truncate(out.iter().position(|i| Some(*i) == frame).map_or(0, |n| n + 1));
        out
    }
    /// What a click does something to under a point: `Some(true)` for a field, to type in.
    pub fn answers(&self, d: &Doc, x: f32, y: f32) -> Option<bool> {
        let d = self.doc(d);
        let under = self.under_at(d, x, y);
        let control = self.copy.as_ref().and_then(|c| c.all.at(d, &under).filter(|f| c.all.is_usable(f.0)).map(|f| c.all.takes_words(f)));
        let clicked = || [On::Click, On::Double, On::Long, On::Press, On::Down, On::Up].into_iter().any(|on| under.first().is_some_and(|i| self.player.found(d, on, *i).is_some()));
        control.or_else(|| clicked().then_some(false))
    }
    /// `clicks` is 2 for the second one of a double click.
    pub fn press(&mut self, d: &Doc, x: f32, y: f32, clicks: u8) {
        self.live(d, |s, d| {
            let under = s.under_at(d, x, y);
            let on = under.first().copied();
            let mut p = Pressed { x, y, on, clicks, long: None, dragged: false, under: under.clone(), control: None, slides: None, types: false };
            if let Some(c) = &mut d.copy {
                p.control = c.all.at(&c.doc, &under);
                p.slides = c.all.slider(&under);
                p.types = p.control.is_some_and(|f| c.all.is_usable(f.0) && c.all.takes_words(f));
                c.all.aim(p.control);
                c.all.point(&under, true)
            }
            if p.types {
                s.aims = Some((x, y, [Aim::Put, Aim::Word, Aim::Line][usize::from(clicks.clamp(1, 3)) - 1]));
                s.typed = s.now
            }
            let of_page = p.control.is_none_or(|f| d.copy.as_ref().is_some_and(|c| c.all.is_of_page(f.0)));
            s.focus = of_page.then(|| under.iter().find(|i| takes_focus(d, **i, false))).flatten().map(|i| (*i, is_written_in(d, *i)));
            let slides = p.slides;
            if slides.is_none() && !p.types {
                let long = on.and_then(|i| s.player.found(d, On::Long, i));
                p.long = long.map(|(from, r)| (s.now + f64::from(if r.trigger.delay > 0.0 { r.trigger.delay } else { LONG }), from, r))
            }
            s.pressed = Some(p);
            if let Some(i) = slides {
                s.slide(d, i, x)
            }
            s.fire(d, On::Down, on);
            s.hold(d, On::Press, on);
            s.under = under;
            s.light(d, true);
            s.pump(d)
        })
    }
    /// Puts a slider where the pointer is along its track.
    fn slide(&self, d: &mut Live, i: usize, x: f32) {
        if let Some(c) = &mut d.copy
            && let Some((r, _)) = self.rect_of(c.all.track(&c.doc, i)).filter(|r| r.0.w > 0.0)
        {
            c.all.slide(i, (x - r.x) / r.w)
        }
    }
    pub fn moved(&mut self, d: &Doc, x: f32, y: f32) {
        self.live(d, |s, d| s.moves(d, x, y))
    }
    fn moves(&mut self, d: &mut Live, x: f32, y: f32) {
        let now = self.under_at(d, x, y);
        let was = self.under.clone();
        self.mouse_leads(d, x, y, &was, &now);
        if now != self.under {
            let on = now.first().copied();
            let was = std::mem::replace(&mut self.under, now.clone());
            let own = |id: Id, on| kalka_proto::model::read(d, id).into_iter().find(|r| r.trigger.on == Some(on));
            let left = was.iter().filter(|i| !now.contains(i) && d.has(**i)).filter_map(|i| Some((*i, own(*i, On::Leave)?)));
            let come = now.iter().filter(|i| !was.contains(i)).filter_map(|i| Some((*i, own(*i, On::Enter)?)));
            for (id, r) in left.chain(come).collect::<Vec<_>>() {
                self.run(id, r)
            }
            self.light(d, self.pressed.is_some());
            if let Some(c) = &mut d.copy {
                c.all.point(&now, self.pressed.is_some())
            }
            self.hold(d, On::Hover, on)
        }
        if let Some(i) = self.pressed.as_ref().and_then(|p| p.slides) {
            return self.slide(d, i, x);
        }
        if self.pressed.as_ref().is_some_and(|p| p.types && (x - p.x).hypot(y - p.y) > 2.0) {
            self.aims = Some((x, y, Aim::Extend));
            return;
        }
        let k = self.stage.zoom.max(0.01);
        if let Some(p) = self.pressed.as_mut().filter(|p| !p.dragged && (x - p.x).hypot(y - p.y) > DRAG) {
            p.dragged = true;
            if let Some((from, r)) = p.on.filter(|i| d.has(*i)).and_then(|i| self.player.found(d, On::Drag, i)) {
                // With smart animate the layer follows the pointer until it is let go.
                if r.actions.first().and_then(|a| a.transition).is_some_and(|t| t.kind == Move::Smart) {
                    self.follows = Some((from, 0.0, 0.0));
                    p.on = Some(from)
                } else {
                    self.run(from, r)
                }
            }
        }
        if let (Some(f), Some(p)) = (&mut self.follows, &self.pressed) {
            (f.1, f.2) = ((x - p.x) / k, (y - p.y) / k)
        }
        self.pump(d)
    }
    pub fn release(&mut self, d: &Doc, x: f32, y: f32) {
        self.live(d, |s, d| s.lets_go(d, x, y))
    }
    fn lets_go(&mut self, d: &mut Live, x: f32, y: f32) {
        let Some(was) = self.pressed.take() else { return };
        let under = self.under_at(d, x, y);
        let on = under.first().copied();
        self.hold(d, On::Press, None);
        if let Some((id, ..)) = self.follows {
            self.fire(d, On::Drag, Some(id));
            // The step starts from where the layer was dragged to.
            self.pump(d);
            self.follows = None
        }
        self.fire(d, On::Up, on);
        let (dx, dy) = (x - was.x, y - was.y);
        if was.dragged && dx.hypot(dy) > SWIPE {
            let way = if dx.abs() > dy.abs() { if dx > 0.0 { Way::Right } else { Way::Left } } else if dy > 0.0 { Way::Bottom } else { Way::Top };
            let found = was.on.filter(|i| d.has(*i)).and_then(|i| self.player.found_by(d, i, |r| r.trigger.on == Some(On::Swipe) && r.trigger.way == way));
            if let Some((from, r)) = found {
                self.run(from, r)
            }
        }
        self.light(d, false);
        let mut used = was.slides.is_some() || was.types;
        if let Some(c) = &mut d.copy {
            c.all.point(&under, false);
            if let Some((i, what)) = was.control.filter(|f| c.all.is_usable(f.0) && c.all.at(&c.doc, &under) == Some(*f)) {
                c.all.tap(i, what);
                self.soften();
                used = true
            }
        }
        // What was pressed may be a variant that is gone: the click is then for what held both.
        let same = on == was.on || was.on.is_some_and(|i| d.artboard_of(i).is_none());
        let clicked = if on == was.on { on } else { was.under.iter().find(|i| under.contains(i)).copied() };
        let fired = !was.dragged && same && self.fire(d, On::Click, clicked);
        if !was.dragged && same && was.clicks == 2 {
            self.fire(d, On::Double, clicked);
        }
        if !was.dragged && !used && !fired && !clicked.is_some_and(|i| self.has_gesture(d, i)) {
            match self.player.overs().last() {
                // Beside the overlay, or on nothing of it.
                Some(o) if on.is_none() => {
                    if frame::closes_outside(d, o.frame) { self.player.close() } else { self.hint = Some(self.now) }
                }
                _ => self.hint = Some(self.now),
            }
        }
        self.pump(d)
    }
    /// The pointer left the view.
    pub fn leave(&mut self, d: &Doc) {
        self.live(d, |s, d| {
            let was = std::mem::take(&mut s.under);
            s.mouse_leads(d, 0.0, 0.0, &was, &[]);
            s.light(d, false);
            if let Some(c) = &mut d.copy {
                c.all.point(&[], false)
            }
            s.hold(d, On::Hover, None);
            s.pump(d)
        })
    }
    /// Keys pressed together, as browsers number them, the last one last. Says whether the prototype has
    /// a use for them: a control that has the keyboard is asked first.
    pub fn keys(&mut self, d: &Doc, keys: &[u32]) -> bool {
        self.live(d, |s, d| {
            if s.key_for_control(d, keys) || s.key_for_page(d, keys) {
                s.typed = s.now;
                s.pump(d);
                return true;
            }
            let Some((from, r)) = s.player.for_keys(d, keys) else { return false };
            s.run(from, r);
            s.pump(d);
            true
        })
    }
    fn key_for_control(&mut self, d: &mut Live, keys: &[u32]) -> bool {
        let shown: Vec<Id> = self.player.shown().collect();
        let Some(c) = &mut d.copy else { return false };
        let types = c.all.typing(&c.doc, &shown).is_some();
        // A letter no browser has a number for comes as words.
        let Some((key, held)) = keys.split_last() else { return types };
        let (mac, has) = (cfg!(target_os = "macos"), |k: &[u32]| held.iter().any(|h| k.contains(h)));
        let with = With { shift: has(&[16]), command: has(if mac { &[91, 93] } else { &[17] }), words: has(if mac { &[18] } else { &[17] }) };
        // On a PC, the third signs of the keys are typed with Ctrl and Alt.
        let with = if !mac && has(&[18]) { With { command: false, words: false, ..with } } else { with };
        // From one element to the next, and out of them all, is for the page.
        if matches!(key, 9 | 27) && c.all.is_in_page() {
            return false;
        }
        let on = c.all.focused(&c.doc, &shown);
        let took = c.all.key(&c.doc, *key, with, &shown);
        if !types && matches!(key, 13 | 32) && held.is_empty() && on.is_some() {
            // As a click would.
            return self.fire(d, On::Click, on) || took;
        }
        took || *key == 27 && c.all.blur()
    }

    /// The keyboard on a written page: Tab goes from one element to the next, Enter and Space are a click.
    fn key_for_page(&mut self, d: &mut Live, keys: &[u32]) -> bool {
        let shift = matches!(keys, [16, _]);
        match (keys.last(), self.focus) {
            (Some(9), _) if keys.len() == 1 || shift => {
                let Some(frame) = self.player.shown().last() else { return false };
                let there = |i: Id| self.film.laid(frame).is_some_and(|f| f.at(i).is_some());
                let all: Vec<Id> = d.walk(frame).filter(|i| takes_focus(d, *i, true) && there(*i)).collect();
                let at = self.focus.and_then(|f| all.iter().position(|i| *i == f.0));
                let next = match (at, shift) {
                    (None, false) => all.first(),
                    (None, true) => all.last(),
                    (Some(n), false) => all.get(n + 1),
                    (Some(n), true) => n.checked_sub(1).map(|n| &all[n]),
                };
                // Past the last one it leaves the page, as in a browser.
                self.focus = next.map(|i| (*i, true));
                if let Some(c) = &mut d.copy {
                    c.all.follow_page(self.focus.map(|f| f.0))
                }
                !all.is_empty()
            }
            // The preview closes with the same key, once nothing shows it has the keyboard.
            (Some(27), Some((_, true))) => {
                self.focus = None;
                if let Some(c) = &mut d.copy {
                    c.all.follow_page(None)
                }
                true
            }
            (Some(13 | 32), Some((id, _))) if keys.len() == 1 && !is_written_in(d, id) => self.fire(d, On::Click, Some(id)),
            _ => false,
        }
    }
    /// What changes now follows the transitions of the page.
    fn soften(&mut self) {
        for f in self.player.shown().collect::<Vec<_>>() {
            self.film.soften(f)
        }
    }

    // ---- typing

    /// Where the caret of the field typed in is in the view, for the system's own window of letters.
    pub fn caret(&self, d: &Doc) -> Option<Rect> {
        let d = self.doc(d);
        let (layer, _) = self.typing(d)?;
        Some(self.marks(d).1.or_else(|| self.rect_of(layer).map(|r| r.0)).unwrap_or_default())
    }
    fn typing<'a>(&'a self, d: &Doc) -> Option<(Id, &'a kalka_proto::control::Field)> {
        self.copy.as_ref()?.all.typing(d, &self.player.shown().collect::<Vec<_>>())
    }
    /// Writes in the field, over what is selected.
    pub fn write(&mut self, words: &str) {
        self.typed = self.now;
        self.settled = false;
        if let Some(c) = &mut self.copy {
            c.all.write(words);
        }
    }
    /// Letters being composed, as for Japanese: they show where they will be.
    pub fn compose(&mut self, letters: &str) {
        self.typed = self.now;
        self.settled = false;
        if let Some(c) = &mut self.copy {
            c.all.compose(letters)
        }
    }
    /// Keeps the caret in sight: words longer than their field go under its edge.
    fn slide_words(&mut self, d: &Live) {
        let had = self.slid.take();
        let shown: Vec<Id> = self.player.shown().collect();
        let Some((layer, f)) = d.copy.as_ref().and_then(|c| c.all.typing(d, &shown)) else { return };
        let Some((l, _)) = self.letters(d, layer) else { return };
        let Some((frame, i)) = self.frame_with(layer) else { return };
        // What cuts them, but the frame itself.
        let mut up = frame.cells[i].up;
        while up != 0 && !frame.cells[up].clips {
            up = frame.cells[up].up
        }
        if up == 0 {
            return;
        }
        let (edge, words) = (frame.cells[up].rect, frame.cells[i].rect);
        // As much room at the end as before the words.
        let (dx, dy) = ((words.x - edge.x).clamp(0.0, edge.w / 4.0), (words.y - edge.y).clamp(0.0, edge.h / 4.0));
        let view = Rect::new(edge.x + dx, edge.y + dy, edge.w - dx * 2.0, edge.h - dy * 2.0);
        let all = l.iter().map(|l| placed(l, 0.0, l.xs.iter().fold(0.0, |a: f32, b| a.max(*b)))).reduce(|a, b| a.around(&b)).unwrap_or(words);
        let Some(c) = caret_in(l, f.text[..f.caret].chars().count()) else { return };
        let (_, x, y) = had.filter(|s| s.0 == layer).unwrap_or((layer, 0.0, 0.0));
        let fit = |by: f32, (from, to): (f32, f32), (low, high): (f32, f32), end: f32| {
            let by = if to - by > high { to - high } else { by };
            let by = if from - by < low { from - low } else { by };
            by.min((end - high).max(0.0)).max(0.0)
        };
        let x = fit(x, (c.x, c.x + 1.5), (view.x, view.right()), all.right() + 1.5);
        let y = if all.h > view.h + 1.0 { fit(y, (c.y, c.bottom()), (view.y, view.bottom()), all.bottom()) } else { 0.0 };
        self.slid = Some((layer, x, y))
    }
    /// What is selected in the field, for the clipboard; `cut` takes it away. `None` outside a field.
    pub fn copy_words(&mut self, cut: bool) -> Option<String> {
        self.copy.as_mut()?.all.copy(cut)
    }
    /// The letters of the field typed in, as drawn, with where their frame puts a point of them.
    fn letters(&self, d: &Doc, layer: Id) -> Option<(&[Letters], Put)> {
        let frame = d.artboard_of(layer)?;
        let l = self.film.letters(frame, layer)?;
        let seen = self.seen.iter().find(|s| s.id == frame && !s.gone)?;
        Some((l, *seen.puts.get(self.film.current(frame)?.at(layer)?)?))
    }
    /// What is selected in the field typed in and its caret, in the view.
    fn marks(&self, d: &Doc) -> (Vec<Rect>, Option<Rect>) {
        let Some((layer, f)) = self.typing(d) else { return (vec![], None) };
        let Some((l, p)) = self.letters(d, layer) else { return (vec![], None) };
        let k = self.stage.zoom;
        let on = |r: Rect| p.map(r).cut(&p.clip.grown(1.0)).scaled(k).moved(self.stage.x, self.stage.y);
        let count = |b: usize| f.text[..b].chars().count();
        let chosen = f.chosen();
        let (from, to) = (count(chosen.start), count(chosen.end));
        let bands = l.iter().filter(|l| l.from < to && from < l.to).map(|l| {
            let (a, b) = (across(l, from.max(l.from)), across(l, to.min(l.to)));
            on(placed(l, a.min(b), (b - a).abs()))
        });
        let at = count(f.caret);
        let caret = caret_in(l, at).map(|r| {
            let r = on(r);
            Rect::new(r.x - 0.5, r.y, r.w.max(1.5), r.h)
        });
        // A line under the letters being composed.
        let (from, to) = (count(f.composed.start), count(f.composed.end));
        let under = l.iter().filter(|l| l.from < to && from < l.to).map(|l| {
            let (a, b) = (across(l, from.max(l.from)), across(l, to.min(l.to)));
            let r = on(placed(l, a.min(b), (b - a).abs()));
            Rect::new(r.x, r.bottom() - 1.0, r.w, 1.0)
        });
        (bands.chain(under).collect(), caret)
    }
    /// Puts the caret where it was asked to go, once the letters are known.
    fn aim(&mut self, d: &mut Live) {
        let Some((x, y, what)) = self.aims else { return };
        let Some((l, p)) = self.typing_in(d).and_then(|i| self.letters(d, i)) else { return };
        let (x, y) = self.stage.inside(x, y);
        let (x, y) = ((x - p.tx) / p.sx.max(0.01), (y - p.ty) / p.sy.max(0.01));
        let far = |l: &&Letters| {
            let r = placed(l, 0.0, l.xs.iter().fold(0.0, |a: f32, b| a.max(*b)));
            let out = |v: f32, a: f32, b: f32| (a - v).max(v - b).max(0.0);
            // The line first, then the piece of it.
            out(y, r.y, r.bottom()) * 1000.0 + out(x, r.x, r.right())
        };
        let near = l.iter().min_by(|a, b| far(a).total_cmp(&far(b))).map(|l| {
            let gap = |i: &usize| (placed(l, l.xs[*i], 0.0).x - x).abs();
            l.from + (0..l.xs.len()).min_by(|a, b| gap(a).total_cmp(&gap(b))).unwrap_or(0)
        });
        if let (Some(at), Some(c)) = (near, &mut d.copy) {
            c.all.put_caret(at, what == Aim::Extend);
            if matches!(what, Aim::Word | Aim::Line) {
                c.all.choose(what == Aim::Line)
            }
        }
        self.aims = None
    }

    /// Lights the layers with an effect that are under the pointer, and lets the others go out.
    fn light(&mut self, d: &Doc, press: bool) {
        let now = self.now;
        for l in &mut self.lit {
            let still = self.under.contains(&l.id) && (!l.press || press);
            if still != l.on {
                *l = Lit { on: still, since: now, from: l.at(now), ..*l }
            }
        }
        for id in &self.under {
            let new = [(false, motion::hover(d, *id) != Hover::None), (true, press && motion::press(d, *id) != Press::None)];
            for (press, _) in new.into_iter().filter(|n| n.1) {
                if !self.lit.iter().any(|l| l.id == *id && l.press == press) {
                    self.lit.push(Lit { id: *id, press, on: true, since: now, from: 0.0 })
                }
            }
        }
    }

    // ---- a frame of the window

    /// Follows the document and the clock, places every layer and asks for the pictures that are missing.
    /// `scale` is the physical pixels in a point. Answers in how long to come back, if something is to
    /// happen by itself: at once while something moves.
    pub fn prepare(&mut self, d: &Doc, view: (f32, f32), scale: f32, now: f64, gpu: &mut Gpu) -> Option<f32> {
        if self.now == 0.0 {
            // Its delays were counted before there was a clock.
            self.waits.iter_mut().for_each(|w| w.at += now)
        }
        self.now = now;
        self.view = view;
        self.live(d, |s, l| s.prepares(l, scale, gpu))
    }
    fn prepares(&mut self, d: &mut Live, scale: f32, gpu: &mut Gpu) -> Option<f32> {
        self.sets = 0;
        let again = self.follow(d);
        if self.player.check(d) {
            self.start(d)
        }
        self.pass(d);
        self.pump(d);
        d.draw(&self.player.shown().collect::<Vec<_>>());
        self.film.begin(d, gpu);
        self.device = device::read(d, self.page);
        if self.persona == Persona::Mobile && self.device.as_ref().is_none_or(|d| d.size().0 > persona::PHONE) {
            self.device = Some(device::PRESETS[0].into())
        }

        for id in self.drawn() {
            let under: &[Id] = if self.under.last() == Some(&id) { &self.under } else { &[] };
            let control = || d.copy.as_ref().and_then(|c| c.all.focused(&c.doc, &[id])).map(|i| (i, true));
            let focus = self.focus.or_else(control).filter(|f| d.has(f.0) && d.artboard_of(f.0) == Some(id));
            self.film.touch(d, id, &State { under, held: self.pressed.is_some(), focus });
            self.film.ask(d, id);
            if let Some(wide) = self.room().filter(|_| self.is_too_wide(d, id))
                && let Some(f) = self.film.laid_now(id)
                && let Some(c) = &mut d.copy
            {
                let tall = self.device.as_ref().filter(|_| id == self.player.screen()).map_or(0.0, |d| d.size().1);
                persona::narrow(&mut c.doc, id, wide, tall, &|i| f.at(i).map(|i| (f.cells[i].rect.x, f.cells[i].rect.w)))
            }
        }
        if let Some(layer) = self.typing_in(d)
            && let Some(frame) = d.artboard_of(layer)
        {
            self.film.read_letters(frame, layer)
        }
        self.make_ready();
        self.fit(scale);
        let sharp = self.stage.zoom * scale;
        let gone = self.progress();
        for s in self.moving.as_ref().map_or(vec![], |m| m.slides.clone()) {
            let m = |a: f32, b: f32| a + (b - a) * gone;
            self.scroll_to(Scrolled { on: s.0.on, x: m(s.0.x, s.1.x), y: m(s.0.y, s.1.y) })
        }
        self.see(d, gone);
        self.look_around(d);
        self.pump(d);
        self.roll(d, sharp, gpu);
        self.tend(d, sharp);
        self.film.finish(self.view.0 * self.view.1 * scale * scale, gpu);
        self.aim(d);
        let slid = self.slid;
        self.slide_words(d);
        self.settled &= slid == self.slid;
        // A video that ended may have changed the document since it was read.
        let late = (!self.film.has_read(d)).then_some(0.0);
        let reads = self.typing_in(d).is_some_and(|l| d.artboard_of(l).is_some_and(|f| self.aims.is_some() || !self.film.has_letters(f, l)));
        self.settled &= late.is_none() && !reads;
        let blink = self.typing_in(d).map(|_| (BLINK - (self.now - self.typed).rem_euclid(BLINK)) as f32);
        let slides = (slid != self.slid).then_some(0.0);
        [again, late, slides, blink, self.next_in()].into_iter().flatten().min_by(f32::total_cmp)
    }
    fn typing_in(&self, d: &Live) -> Option<Id> {
        let shown: Vec<Id> = self.player.shown().collect();
        d.copy.as_ref()?.all.typing(&**d, &shown).map(|t| t.0)
    }
    /// The videos on show, and what waits for a moment of one.
    fn roll(&mut self, d: &mut Live, sharp: f32, gpu: &mut Gpu) {
        let film = &self.film;
        let on_show = self.seen.iter().filter(|s| !s.gone).filter_map(|s| Some((film.current(s.id)?, &s.puts)));
        let there: Vec<_> = on_show.flat_map(|(f, puts)| f.cells.iter().zip(puts).filter_map(|(c, p)| Some((c.id, c.video.as_ref()?, p.r)))).collect();
        let marks = self.reels.follow(&there, sharp, gpu);
        let turns = self.seen.iter().filter(|s| !s.gone).filter_map(|s| film.current(s.id)).flat_map(|f| f.cells.iter().filter_map(|c| Some((c.id, c.movie.as_deref()?))));
        for (id, file) in turns.clone() {
            // One that an interaction drives is where that says, and stays on its last picture.
            let at = self.drive.time(id, self.now).map(|ms| if self.drive.is_endless(id) { ms } else { ms.min(self.reels.long_of(file) - 1.0).max(0.0) });
            self.reels.movies.place(id, file, at.map(|ms| Duration::from_secs_f32(ms / 1000.0)))
        }
        self.next_movie = self.reels.movies.follow(turns, self.calm, gpu).map(|s| s.as_secs_f32());
        for (id, m) in marks {
            for r in kalka_proto::model::read(d, id) {
                let now = match (&m, r.trigger.on) {
                    (Mark::Went(from, to), Some(On::MediaHit)) => (*from < r.trigger.at) && r.trigger.at <= *to,
                    (Mark::Over, Some(On::MediaEnd)) => true,
                    _ => false,
                };
                if now {
                    self.run(id, r)
                }
            }
        }
        self.pump(d)
    }
    /// The videos on show, for their controls.
    pub fn videos(&self) -> impl Iterator<Item = Playing> + '_ {
        self.reels.playing()
    }
    /// What the controls of a video ask, in the words of the actions.
    pub fn media(&mut self, on: Id, what: &str, by: f32) {
        self.reels.ask(on, what, by)
    }
    /// The program that plays videos, when it is not beside the app.
    pub fn play_with(&mut self, program: std::path::PathBuf) {
        self.reels.program = Some(program)
    }
    /// The frames that have to be painted: those on show, and one that is leaving.
    fn drawn(&self) -> Vec<Id> {
        let mut out: Vec<Id> = self.player.shown().collect();
        let gone = match self.moving.as_ref().map(|m| &m.step) {
            Some(Step::Screen { from, .. }) => Some(*from),
            Some(Step::Shut(o)) => Some(o.frame),
            Some(Step::Open { instead: Some(o), .. }) => Some(o.frame),
            _ => None,
        };
        out.extend(gone);
        let mut seen = vec![];
        out.retain(|i| !seen.contains(i) && { seen.push(*i); true });
        out
    }
    /// What comes is laid out: works out where its layers start from.
    fn make_ready(&mut self) {
        let sight = Rect::new(0.0, 0.0, self.stage.w, self.stage.h);
        let Some(m) = self.moving.as_mut().filter(|m| m.since.is_none() && m.matched.is_none() && !m.was.is_empty()) else { return };
        let Some(f) = m.brings().and_then(|i| self.film.laid(i)) else { return };
        let puts = f.pose(&Now { scrolls: &self.scrolls, ..Now::default() }, self.outer, Put::at(sight, 0.0, 0.0, 1.0));
        let from = f.matched(&puts, by_name(f, &m.was));
        let old = |i: usize| m.was.iter().find(|w| w.path == f.cells[i].path).map_or(puts[i].r, |w| w.r);
        m.apart = from.iter().enumerate().skip(1).filter(|(_, n)| **n != Nudge::NONE).map(|(i, _)| (i, old(i))).collect();
        m.matched = Some(from)
    }
    /// The screen that decides the size of the stage: the last one, until the new one is painted.
    fn main(&self) -> Id {
        match self.moving.as_ref() {
            Some(Moving { step: Step::Screen { from, .. }, since: None, .. }) => *from,
            _ => self.player.screen(),
        }
    }
    fn fit(&mut self, scale: f32) {
        let size = match &self.device {
            Some(d) => Some(d.size()),
            None => self.film.current(self.main()).or_else(|| self.film.laid(self.main())).map(|f| f.size()),
        };
        let Some(size) = size else { return };
        self.stage = Stage::fit(size, self.device.is_some(), self.device.as_ref().and_then(Device::case), self.view, self.down, scale);
        self.down = self.down.clamp(0.0, self.stage.slack)
    }
    /// How far the step is, by its own curve.
    fn progress(&self) -> f32 {
        let Some(m) = &self.moving else { return 1.0 };
        match (m.since, &m.run) {
            (None, _) => 0.0,
            (Some(s), Some(r)) => r.at((self.now - s) as f32),
            (Some(_), None) => 1.0,
        }
    }

    /// Puts every layer where it is now.
    fn see(&mut self, d: &Doc, gone: f32) {
        let mut out: Vec<Seen> = vec![];
        let size = (self.stage.w, self.stage.h);
        let screen = self.player.screen();
        let mut change = Change { from: Aside::NONE, to: Aside::NONE, old_on_top: false };
        let mut waits = false;
        if let Some(m) = &self.moving {
            waits = m.since.is_none();
            if let Step::Screen { from, back, transition, .. } = &m.step {
                if let Some(t) = transition {
                    change = Change::of(t, *back, size)
                }
                if *from != screen {
                    out.extend(self.seen_as(*from, self.beside(*from, Aside::NONE.toward(change.to, gone)), m.outer, None, true))
                }
            }
        }
        let comes = matches!(self.moving.as_ref().map(|m| &m.step), Some(Step::Screen { .. })) && waits && !out.is_empty();
        if !comes && let Some(new) = self.seen_as(screen, self.beside(screen, change.from.toward(Aside::NONE, gone)), self.outer, None, false) {
            if change.old_on_top { out.insert(0, new) } else { out.push(new) }
        }
        // The overlays, those that are leaving on top of the ones that stay.
        let mut overs: Vec<(Over, f32, bool)> = self.player.overs().iter().map(|o| (*o, 1.0, false)).collect();
        match self.moving.as_ref().map(|m| &m.step) {
            Some(Step::Shut(o)) => overs.push((*o, 1.0 - gone, true)),
            Some(Step::Open { instead, .. }) => {
                if let Some(last) = overs.last_mut() {
                    last.1 = if waits { -1.0 } else { gone }
                }
                if let Some(o) = instead {
                    let at = overs.len().saturating_sub(1);
                    overs.insert(at, (*o, 1.0, true))
                }
            }
            _ => {}
        }
        for (o, there, leaves) in overs {
            if there < 0.0 {
                continue;
            }
            let Some(f) = self.film.current(o.frame).or_else(|| self.film.laid(o.frame)) else { continue };
            let opener = out.iter().find_map(|s| s.puts.get(self.film.current(s.id)?.at(o.opener)?).map(|p| p.r));
            let (x, y) = open_at(frame::place(d, o.frame), f.size(), size, opener, o.offset);
            let from = o.transition.map_or(Aside::NONE, |t| Change::of(&t, false, size).from);
            let a = from.toward(Aside::NONE, there);
            let veil = frame::veil(d, o.frame).map(|c| (Color(c.bits()), there.clamp(0.0, 1.0)));
            // Without a colour it still covers what is under it: clicks do not go through.
            let veil = veil.unwrap_or((Color::CLEAR, 1.0));
            out.extend(self.seen_as(o.frame, Aside { x: a.x + x, y: a.y + y, ..a }, Scrolled::default(), Some(veil), leaves))
        }
        self.seen = out
    }
    /// A screen smaller than the device stands in its middle: in the corner it would come out of a round case.
    fn beside(&self, id: Id, at: Aside) -> Aside {
        let Some((w, h)) = self.device.as_ref().and_then(|_| self.film.current(id)).map(|f| f.size()) else { return at };
        let free = |stage: f32, own: f32| ((stage - own) / 2.0).max(0.0);
        // One as wide as the device begins at its top, as a page does.
        let x = free(self.stage.w, w);
        Aside { x: at.x + x, y: at.y + if x > 0.0 { free(self.stage.h, h) } else { 0.0 }, ..at }
    }
    fn seen_as(&self, id: Id, at: Aside, outer: Scrolled, veil: Option<(Color, f32)>, gone: bool) -> Option<Seen> {
        let f = self.film.current(id)?;
        let sight = Rect::new(0.0, 0.0, self.stage.w, self.stage.h);
        let since = self.born.iter().find(|b| b.0 == id).and_then(|b| b.1).map_or(0.0, |s| ((self.now - s) * 1000.0) as f32);
        let mut nudges = vec![Nudge::NONE; f.cells.len()];
        let (mut lit, mut looks) = (vec![], vec![]);
        // How much of the screen went over the top of the view: the room above it goes first.
        let down = if self.device.is_none() && id == self.player.screen() { (-self.stage.y / self.stage.zoom.max(0.01)).max(0.0) } else { 0.0 };
        for (i, c) in f.cells.iter().enumerate() {
            let n = &mut nudges[i];
            if let Some(m) = c.moves.as_ref().filter(|_| !gone) {
                let since = self.drive.time(c.layer(), self.now).unwrap_or(since) - c.late();
                let x = m.drawn(since, c.rect.w);
                *n = Nudge::of(&x, c.hinge);
                looks.extend(Wear::of(m, since, x.blur).map(|w| (i, w)));
            }
            for l in self.lit.iter().filter(|l| l.id == c.id) {
                let k = l.at(self.now);
                match (l.press, c.hover) {
                    (true, _) => {
                        n.sx *= 1.0 - 0.04 * k;
                        n.sy *= 1.0 - 0.04 * k
                    }
                    (_, Hover::Grow) => {
                        n.sx *= 1.0 + 0.04 * k;
                        n.sy *= 1.0 + 0.04 * k
                    }
                    (_, Hover::Lift) => n.y -= 4.0 * k,
                    (_, Hover::Brighten) => lit.push((i, k)),
                    _ => {}
                }
            }
            if let Some((_, x, y)) = self.follows.filter(|w| w.0 == c.id) {
                n.x += x;
                n.y += y
            }
            if let Some((_, x, y)) = self.slid.filter(|w| w.0 == c.id) {
                n.x -= x;
                n.y -= y
            }
            if let Some((x, y)) = self.drive.pull(c.id, self.now) {
                n.x += x;
                n.y += y
            }
            // Without a device the whole stage goes up: what stays goes down as much.
            if down > 0.0 && i > 0 && c.up == 0 {
                match c.stays {
                    frame::Stays::Fixed => n.y += down,
                    frame::Stays::Sticky => n.y += f.stuck(i, down - c.rect.y),
                    frame::Stays::No => {}
                }
            }
        }
        let m = self.moving.as_ref().filter(|m| m.brings() == Some(id) && !gone);
        let matched: Vec<Nudge> = match m.and_then(|m| m.matched.as_ref()).filter(|x| x.len() == f.cells.len()) {
            Some(x) => {
                let t = self.progress();
                x.iter().map(|n| n.settled(t)).collect()
            }
            None => self.film.nudges(id, self.now),
        };
        let first = Put::at(sight, at.x, at.y, at.opacity);
        let puts = f.pose(&Now { matched: &matched, nudges: &nudges, scrolls: &self.scrolls }, outer, first);
        Some(Seen { id, puts, veil, lit, looks, gone })
    }

    /// Asks for the pictures, and starts what was waiting for them.
    fn tend(&mut self, d: &Doc, sharp: f32) {
        let sight = Rect::new(0.0, 0.0, self.stage.w, self.stage.h);
        // The part of a tall screen that the view shows.
        let k = self.stage.zoom.max(0.01);
        let (sx, sy) = (self.stage.x / k, self.stage.y / k);
        let seen = sight.cut(&Rect::new(-sx, -sy, self.view.0 / k, self.view.1 / k));
        let mut ready = vec![];
        let brings = self.moving.as_ref().filter(|m| m.since.is_none()).and_then(Moving::brings);
        for id in self.drawn() {
            if self.is_too_wide(d, id) && !self.film.has_failed(id) {
                ready.push((id, false));
                continue;
            }
            let on = self.seen.iter().find(|s| s.id == id);
            let over = self.player.overs().iter().find(|o| o.frame == id);
            let at = match (over, self.film.laid(id)) {
                (Some(o), Some(f)) => {
                    let opener = self.seen.iter().find_map(|s| s.puts.get(self.film.current(s.id)?.at(o.opener)?).map(|p| p.r));
                    open_at(frame::place(d, id), f.size(), (self.stage.w, self.stage.h), opener, o.offset)
                }
                _ => (0.0, 0.0),
            };
            // A new screen may not be as tall as the one that sizes the stage.
            let sight = if brings == Some(id) && over.is_none() && self.device.is_none() { Rect::new(seen.x, 0.0, 1e5, self.view.1 / k) } else { seen };
            let mine = self.moving.as_ref().filter(|m| m.brings() == Some(id));
            let born = self.born.iter().find(|b| b.0 == id).and_then(|b| b.1);
            let plays = self.drive.has_clocks() || self.film.laid(id).is_some_and(|f| born.is_none_or(|s| ((self.now - s) * 1000.0) as f32 <= f.ends()));
            // The words typed in go by themselves under the edge of their field.
            let mut apart = mine.map_or(vec![], |m| m.apart.clone());
            if let Some((i, r)) = self.slid.and_then(|s| self.film.laid(id).and_then(|f| f.at(s.0).map(|i| (i, f.cells[i].rect))))
                && !apart.iter().any(|a| a.0 == i)
            {
                apart.push((i, r))
            }
            let showing = Showing {
                apart: &apart,
                scrolls: &self.scrolls,
                outer: if over.is_some() { Scrolled::default() } else { self.outer },
                first: Put::at(sight.around(&Rect::new(0.0, 0.0, self.stage.w, self.stage.h)), at.0, at.1, 1.0),
                puts: on.map_or(&[], |s| &s.puts),
                plays,
                now: self.now,
            };
            let set = self.film.tend(id, &showing, sharp, sight, false);
            ready.push((id, set || self.film.has_failed(id)))
        }
        let now = self.now;
        let is_ready = |id: Id| ready.iter().any(|r| r.0 == id && r.1);
        if let Some(m) = &mut self.moving
            && m.since.is_none()
            && m.brings().is_none_or(|i| is_ready(i) || now - m.asked > PATIENCE)
        {
            m.since = Some(now)
        }
        let starting = self.moving.as_ref().is_none_or(|m| m.since.is_some());
        let mut came = vec![];
        for b in self.born.iter_mut().filter(|b| b.1.is_none()) {
            if starting && is_ready(b.0) {
                b.1 = Some(now);
                came.push(b.0)
            }
        }
        for f in came {
            self.opens(d, f)
        }
        self.settled = ready.iter().all(|r| r.1 && self.film.is_fresh(r.0));
        if self.moving.is_none() && self.settled {
            self.look_ahead(d, sharp, seen)
        }
    }
    /// Something is on its way to a new look.
    pub fn is_turning(&self) -> bool {
        self.film.is_turning()
    }
    /// Paints the screens one click away, so that they come at once.
    fn look_ahead(&mut self, d: &Doc, sharp: f32, sight: Rect) {
        let goes = |k: Option<Do>| matches!(k, Some(Do::Navigate | Do::Overlay | Do::Swap));
        let shown: Vec<Id> = self.drawn();
        let mut next: Vec<Id> = vec![];
        for f in &shown {
            for (_, r) in reactions(d, *f) {
                for a in kalka_proto::model::every(&r.actions).into_iter().filter(|a| goes(a.kind)) {
                    if let Some(to) = d.by_kalka_id(&a.to).and_then(|i| d.artboard_of(i)).filter(|t| !shown.contains(t) && !next.contains(t)) {
                        next.push(to)
                    }
                }
            }
        }
        for id in next.into_iter().filter(|i| !self.is_too_wide(d, *i)).take(3).collect::<Vec<_>>() {
            self.film.ask(d, id);
            let s = Showing { apart: &[], scrolls: &[], outer: Scrolled::default(), first: Put::at(sight, 0.0, 0.0, 1.0), puts: &[], plays: true, now: self.now };
            self.film.tend(id, &s, sharp, sight, true);
        }
    }
    fn next_in(&self) -> Option<f32> {
        let now = self.now;
        let plays = self.seen.iter().filter(|s| !s.gone).any(|s| {
            let since = self.born.iter().find(|b| b.0 == s.id).and_then(|b| b.1);
            since.zip(self.film.current(s.id)).is_some_and(|(b, f)| ((now - b) * 1000.0) as f32 <= f.ends())
        });
        let moves = self.moving.as_ref().is_some_and(|m| m.since.is_some());
        let lives = !self.calm && self.seen.iter().filter_map(|s| self.film.current(s.id)).any(|f| f.lives());
        if self.drive.is_going(now) || self.moving.is_none() && self.player.is_busy() || lives || plays || moves || self.film.is_turning() || self.film.is_settling() || self.film.has_come() || self.hint.is_some() || self.lit.iter().any(|l| now - l.since < LIGHT) {
            return Some(0.0);
        }
        let waits = self.waits.iter().map(|w| ((w.at - now) as f32).max(0.0));
        let patience = self.moving.as_ref().map(|m| ((m.asked + PATIENCE - now) as f32).max(0.05));
        let long = self.pressed.as_ref().and_then(|p| p.long.as_ref()).map(|l| ((l.0 - now) as f32).max(0.0));
        waits.chain(patience).chain(long).chain(self.next_movie).min_by(f32::total_cmp)
    }

    /// Draws the prototype, the view's corner at `x`, `y` in points: the device, the screen, its overlays.
    pub fn draw(&self, d: &Doc, scene: &mut Scene, x: f32, y: f32) {
        let s = self.stage;
        let k = s.zoom;
        let glass = s.rect().moved(x, y);
        let mut corner = 0.0;
        let time = if self.calm { 0.0 } else { (self.now % 36000.0) as f32 };
        if let Some(c) = self.device.as_ref().and_then(Device::case) {
            let rim = c.rim * k;
            corner = (c.radius - c.rim) * k;
            let shell = glass.grown(rim);
            if c.base > 0.0 {
                let w = shell.w * 1.16;
                let r = c.base * k;
                scene.rounded(Rect::new(glass.center().0 - w / 2.0, glass.bottom() + rim, w, r), [0.0, 0.0, r, r], Color(0x2c2c2eff), 0.0, Color::CLEAR)
            }
            scene.shadow(shell.moved(0.0, 24.0 * k), c.radius * k, 60.0 * k, Color(0x00000073));
            scene.rounded(shell, [c.radius * k; 4], Color(0x1d1d1fff), 2.0 * k, Color(0x3a3a3cff));
        }
        for f in &self.seen {
            if let Some((c, there)) = f.veil {
                scene.rounded(glass, [corner; 4], c.fade(there), 0.0, Color::CLEAR)
            }
            self.film.draw(scene, f.id, &f.puts, &self.scrolls, &f.lit, &f.looks, (glass.x, glass.y), k, (glass, corner), &self.reels, time, self.now)
        }
        let d = self.doc(d);
        let (chosen, caret) = self.marks(d);
        for r in chosen {
            scene.rounded(r.moved(x, y).cut(&glass), [0.0; 4], CHOSEN, 0.0, Color::CLEAR)
        }
        if let Some(r) = caret.filter(|_| ((self.now - self.typed) / BLINK) as i64 % 2 == 0) {
            scene.rounded(r.moved(x, y).cut(&glass), [0.0; 4], RING, 0.0, Color::CLEAR)
        }
        // A control the keys went to, that was not drawn for it.
        if let Some((r, _)) = self.copy.as_ref().and_then(|c| c.all.bare_focus(d)).and_then(|i| self.rect_of(i)) {
            scene.rounded(r.moved(x, y).grown(3.0), [6.0; 4], Color::CLEAR, 2.0, RING)
        }
        // The same for an element its page says nothing of.
        let bare = self.focus.filter(|f| f.1 && d.has(f.0)).filter(|f| d.artboard_of(f.0).is_some_and(|a| !self.film.shows_focus(d, a, f.0)));
        if let Some((r, _)) = bare.and_then(|f| self.rect_of(f.0)) {
            scene.rounded(r.moved(x, y).grown(1.0), [3.0; 4], Color::CLEAR, 2.0, RING)
        }
    }
    /// The layers that do something, for a moment after a click that did nothing: where they are in the
    /// view, and how strongly to show it.
    pub fn hints(&self, d: &Doc) -> (Vec<Rect>, f32) {
        let d = self.doc(d);
        let Some(since) = self.hint else { return (vec![], 0.0) };
        let left = 1.0 - ((self.now - since - HINT_FADES) / (HINT - HINT_FADES)).clamp(0.0, 1.0) as f32;
        let top = self.player.shown().last();
        let mut out: Vec<Rect> = vec![];
        for (id, r) in top.map_or(vec![], |f| reactions(d, f)) {
            // Keys and delays are nowhere on the screen.
            if matches!(r.trigger.on, Some(On::Key | On::Delay)) {
                continue;
            }
            if let Some((_, r)) = self.rect_of(id).filter(|r| !r.1.is_empty() && !out.contains(&r.1)) {
                out.push(r)
            }
        }
        for id in self.copy.iter().zip(top).flat_map(|(c, f)| c.all.used_in(d, f)) {
            if let Some((_, r)) = self.rect_of(id).filter(|r| !r.1.is_empty() && !out.contains(&r.1)) {
                out.push(r)
            }
        }
        (out, left)
    }
}

/// How far from the start of its piece of line a character stands.
fn across(l: &Letters, at: usize) -> f32 {
    l.xs.get(at.saturating_sub(l.from)).or(l.xs.last()).copied().unwrap_or(0.0)
}
/// A part of a piece of line in its frame: from `at`, `wide` along it. Turned words give the box around.
fn placed(l: &Letters, at: f32, wide: f32) -> Rect {
    let r = if l.upright { Rect::new(l.rect.x, l.rect.y + at, l.rect.w, wide) } else { Rect::new(l.rect.x + at, l.rect.y, wide, l.rect.h) };
    crate::work::upright([r.x, r.y, r.w, r.h], &l.matrix)
}
/// Where the caret is before a letter. Letters just typed are not there yet; a line that ends gives the caret
/// to the next one.
fn caret_in(l: &[Letters], at: usize) -> Option<Rect> {
    let line = l.iter().rfind(|l| l.from <= at && at <= l.to).or_else(|| l.iter().rfind(|l| l.from <= at)).or(l.first())?;
    Some(placed(line, across(line, at.min(line.to)), 0.0))
}
