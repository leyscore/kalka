// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The timeline under the canvas: when the layers of a screen move, and their keys. While it is not at its
//! start, the canvas shows the screen at that moment (`kalka_film::Held`). `timeline_view` draws the panel.
use crate::Kalka;
use crate::design::seen::Seen;
use crate::design::write::Spot;
use crate::files::Files;
use kalka_doc::{Cursor, Doc, Id};
use kalka_film::{Place, Reel};
use kalka_gfx::Gpu;
use kalka_proto::ready;
use kalka_proto::scenes::{Into, Moment, Scene, Scenes};
use kalka_proto::keys::{LAST, Pace, Track, Value, What, one as single, two};
use kalka_proto::line::{self, Row, SHORTEST};
use kalka_style::{Fill, Measure, Rgba};
use kalka_ui::{Act, Cx, Edit, Key, Mods, Painter, Pointer, Rect};
use std::collections::HashMap;
use std::sync::Arc;

/// Times land on these, in milliseconds, and on the finer ones with Alt.
const STEP: f32 = 50.0;
const FINE: f32 = 10.0;
/// How far the pointer goes before a press is a drag.
const SLACK: f32 = 3.0;

#[derive(Clone, Debug)]
pub enum Msg {
    Open,
    /// Open, with this layer picked.
    OpenOn(Id),
    Close,
    Pick(Id),
    ToStart,
    /// Plays, or stops there.
    Play,
    Seek(f32),
    /// A key of the picked layer, by its moment. The last number of these two is how many milliseconds a point is.
    Key(What, u32, Pointer, f32),
    /// The bar of a layer, or its end.
    Bar(Id, bool, Pointer, f32),
    /// The end of the band of what moves by itself: its pace.
    Film(Id, Pointer, f32),
    /// The first or the second number of a property where the playhead is.
    Number(What, usize, Edit),
    /// Puts a key there, or takes it away.
    Toggle(What),
    /// How the way in the curve panel goes.
    Pace(Pace),
    /// Something is done to its curve at a point, across and up: the nearest handle comes there.
    Curve(Act, (f32, f32)),
    /// How much a spring swings, or how many steps there are, from 0 to 1.
    Amount(f32, bool),
    /// Gives a property its first key, or takes all of them.
    Add(What),
    /// The picked layer goes along this drawn one.
    Along(Id),
    Remove(What),
    Again,
    /// The next gesture on the canvas is how the layer moves.
    Record,
    Speed(f32),
    /// A press in the panel, or elsewhere: whom the keyboard speaks to.
    Hand(bool),
}

/// A part of the film.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Grip {
    Scene(Id),
    /// The way to a scene.
    Way(Id),
    Sound(usize),
}

/// A layer being changed by a gesture: the document only gets the end of it.
struct Draft {
    was: Row,
    now: Row,
    /// The key dragged, by its property and its moment before.
    key: Option<(What, u32)>,
}
/// A layer moved by hand while the time goes on.
#[derive(Default)]
struct Take {
    /// Where it is over time, once the button is down: its moment, then how far from its place.
    hand: Vec<(u32, f32, f32)>,
}
pub(crate) struct Line {
    /// The document it is of.
    of: Arc<Files>,
    screen: Option<Id>,
    ms: f32,
    /// Since when it plays, and from where.
    plays: Option<(f64, f32)>,
    rows: Vec<Row>,
    /// What the rows were read for.
    read: Option<(Cursor, Option<Id>, bool)>,
    chosen: Option<(What, u32)>,
    /// It starts over when it ends.
    again: bool,
    speed: f32,
    /// Which of the two handles of the curve is dragged.
    handle: usize,
    draft: Option<Draft>,
    take: Option<Take>,
    /// How long the films are, by their files.
    films: HashMap<String, u32>,
    /// How long a band was when its end was taken.
    pull: u32,
    /// The band being pulled, and how long it is by then. It stays so until its film is made.
    pulled: Option<(Id, u32, String)>,
    held: Option<Reel>,
    /// The film of the page, and as it is while a gesture changes it.
    pub(super) film: Scenes,
    pub(super) cut: Option<Scenes>,
    /// What of the film was pressed last: it is what the keyboard and the panel are about.
    pub(super) grip: Option<Grip>,
    /// Where the film is in the view. The scene that comes goes there: `turns`.
    area: Option<Rect>,
    turns: bool,
    /// Where it stops by itself, when only a part is played.
    pub(super) until: Option<f32>,
    /// The last press was in the panel.
    hand: bool,
    /// The screen is to be brought in sight, now that there is less room.
    look: bool,
    /// The film has just begun, or is to be watched: it takes the room there is.
    pub(super) watch: Option<Watch>,
}
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Watch {
    /// As large as it can be.
    Fit,
    /// The same, but only when a part of it is out of sight.
    See,
}
/// The room of the canvas that nothing is over, in the view.
fn free(k: &Kalka, sight: Rect) -> Rect {
    /// Around it, and what the tools take under it.
    const EDGE: f32 = 40.0;
    const TOOLS: f32 = 84.0;
    let r = if k.is_wide() {
        let s = crate::layout::Spots::of(k, (sight.w, sight.h));
        let (x, end) = (s.left.map_or(0.0, |r| r.right()), s.right.map_or(sight.w, |r| r.x));
        Rect::new(x, 0.0, end - x, s.foot.map_or(sight.h - TOOLS, |r| r.y))
    } else {
        Rect::new(0.0, 0.0, sight.w, sight.h - TOOLS + EDGE)
    };
    // The name of the frame, and the bar over the wide canvas.
    let up = if k.is_wide() { 76.0 } else { EDGE + 12.0 };
    Rect::new(r.x + EDGE, r.y + up, (r.w - 2.0 * EDGE).max(40.0), (r.h - EDGE - up).max(40.0))
}

/// The number of a property as the panel shows it: how many of its units there are in 1.
pub(super) fn shows(w: What) -> f32 {
    if matches!(w, What::Opacity | What::Scale | What::Draw) { 100.0 } else { 1.0 }
}
fn snap(ms: f32, step: f32) -> f32 {
    (ms / step).round() * step
}

impl Line {
    /// The layers as the panel shows them, one of them perhaps on its way.
    pub(super) fn rows(&self) -> impl ExactSizeIterator<Item = &Row> {
        self.rows.iter().map(|r| self.draft.as_ref().map(|d| &d.now).filter(|n| n.id == r.id).unwrap_or(r))
    }
    pub(crate) fn screen(&self) -> Option<Id> {
        self.screen
    }
    /// How far it is in the scene.
    pub(super) fn ms(&self) -> f32 {
        self.ms
    }
    pub(super) fn film(&self) -> &Scenes {
        self.cut.as_ref().unwrap_or(&self.film)
    }
    /// The place of the screen in the film.
    pub(crate) fn scene(&self) -> Option<usize> {
        self.film().place_of(self.screen?)
    }
    /// When the screen starts, on the ruler.
    pub(super) fn base(&self) -> f32 {
        self.scene().map_or(0.0, |i| self.film().start(i) as f32)
    }
    /// Where the playhead is on the ruler.
    pub(super) fn time(&self) -> f32 {
        self.base() + self.ms
    }
    pub(super) fn is_playing(&self) -> bool {
        self.plays.is_some()
    }
    pub(super) fn chosen(&self) -> Option<(What, u32)> {
        self.chosen
    }
    pub(super) fn is_again(&self) -> bool {
        self.again
    }
    pub(super) fn is_recording(&self) -> bool {
        self.take.is_some()
    }
    pub(super) fn speed(&self) -> f32 {
        self.speed
    }
    /// The way the curve panel shows, by the key it leaves from: that of the key chosen, or the one the playhead is
    /// on. Nothing for a layer whose keys lead nowhere.
    pub(super) fn segment(&self, one: Option<Id>) -> Option<(What, u32, Pace)> {
        let r = self.rows().find(|r| Some(r.id) == one)?;
        let leads = |w: What, at: u32| {
            let keys = &r.track(w)?.keys;
            // The last key ends the way that leads to it.
            let i = keys.iter().rposition(|k| k.at <= at).unwrap_or(0).min(keys.len().checked_sub(2)?);
            Some((w, keys[i].at, keys[i].pace))
        };
        self.chosen.and_then(|(w, at)| leads(w, at)).or_else(|| r.tracks.iter().find_map(|t| leads(t.what, self.ms as u32)))
    }
    /// How what the curve is about goes: the way between two scenes, or that of a key.
    fn pace(&self, one: Option<Id>) -> Option<Pace> {
        super::scenes::pace(self).or_else(|| self.segment(one).map(|s| s.2))
    }
    /// The key dragged and where it was: it stays the same one to the pointer.
    pub(super) fn dragged(&self) -> Option<(What, u32)> {
        self.draft.as_ref().and_then(|d| d.key)
    }
    /// How long the ruler is. It stays while something is dragged, or it would run from the pointer.
    pub(super) fn long(&self) -> f32 {
        // The gesture that makes a scene longer is on the film as it was.
        if self.scene().is_some() { (self.film.ends() as f32 * 1.06 / 500.0).ceil() * 500.0 } else { line::ruler(&self.rows) as f32 }
    }
    pub(super) fn ends(&self) -> f32 {
        if self.scene().is_some() {
            return self.film().ends() as f32;
        }
        self.rows().map(Row::ends).max().unwrap_or(0) as f32
    }
    pub(super) fn row(&self, id: Id) -> Option<&Row> {
        self.rows.iter().find(|r| r.id == id)
    }
    /// The canvas shows the screen at a moment, not as it is drawn.
    fn is_moving(&self) -> bool {
        self.ms > 0.0 || self.plays.is_some() || self.draft.is_some() || self.chosen.is_some()
    }
    /// Goes to a moment of the screen.
    fn seek(&mut self, ms: f32) {
        (self.plays, self.until) = (None, None);
        self.ms = ms.clamp(0.0, self.long())
    }
    /// Goes to a moment of the ruler, in another scene perhaps.
    pub(super) fn go(&mut self, ms: f32) {
        let ms = ms.clamp(0.0, self.long());
        let Some((was, to)) = self.scene().zip(self.film().at(ms)) else { return self.seek(ms) };
        (self.plays, self.until) = (None, None);
        if to.scene != was {
            self.turn_to(self.film().all[to.scene].frame)
        }
        self.ms = to.ms
    }
    /// Another scene comes, where the last one was.
    pub(super) fn turn_to(&mut self, frame: Id) {
        (self.screen, self.read, self.chosen, self.draft, self.turns) = (Some(frame), None, None, None, true)
    }
    /// It stops there, whatever it was doing.
    pub(super) fn stop(&mut self) {
        (self.plays, self.until) = (None, None)
    }
    /// The film is pressed: the keyboard is about it.
    pub(super) fn press(&mut self) {
        (self.hand, self.chosen) = (true, None)
    }
    /// The Prototype tab is about something of the film.
    pub(crate) fn asks_panel(&self) -> bool {
        matches!(self.grip, Some(Grip::Way(_) | Grip::Sound(_)))
    }
    /// How much higher the panel is for the sounds.
    pub(crate) fn sounds_high(&self) -> f32 {
        super::sounds_view::high(self.film())
    }
    /// Plays from a moment of the ruler, as far as another.
    pub(super) fn play(&mut self, from: f32, until: Option<f32>, now: f64) {
        self.go(from);
        (self.plays, self.until) = (Some((now, self.ms)), until);
        self.watch = self.watch.or(Some(Watch::See))
    }
    /// The film goes on by itself: the scenes take their turns.
    fn step(&mut self, now: f64) {
        let (Some((since, mut from)), Some(mut i)) = (self.plays, self.scene()) else { return };
        let all = &self.film.all;
        let first = i;
        let mut ms = from + (now - since) as f32 * 1000.0 * self.speed;
        while i + 1 < all.len() && ms >= all[i].long as f32 {
            (ms, from, i) = (ms - all[i].long as f32, from - all[i].long as f32, i + 1)
        }
        let stops = self.until.is_some_and(|u| self.film.start(i) as f32 + ms >= u);
        let ends = ms >= all[i].long as f32;
        let (to, last) = (all[i].frame, all[i].long as f32);
        self.ms = if ends { last } else { ms };
        self.plays = Some((since, from));
        if i != first {
            self.turn_to(to)
        }
        if stops || ends && !self.again {
            (self.plays, self.until) = (None, None)
        } else if ends {
            self.play(0.0, None, now)
        }
    }
    /// The film plays: there is nothing else to see on the canvas.
    pub(crate) fn hides_page(&self) -> bool {
        self.plays.is_some() && self.take.is_none() && self.scene().is_some() && self.film.all.len() > 1 && self.held.as_ref().is_some_and(Reel::is_on)
    }
}

impl Kalka {
    /// The timeline of the document on screen, when it is open.
    pub(crate) fn timeline(&self) -> Option<&Line> {
        let t = self.tabs.get(self.tab)?;
        self.proto.line.as_ref().filter(|l| Arc::ptr_eq(&l.of, &t.files) && !self.bare)
    }
}

impl Kalka {
    /// The color of the timeline that the picker changes, as it is at the playhead.
    pub(crate) fn keyed_color(&self) -> Option<(What, u32, Rgba)> {
        let Some(crate::shell::Pop::Design(crate::design::Pop::Paint(x))) = self.pop else { return None };
        let what = [What::Fill, What::Ink].into_iter().find(|w| Spot::key(*w) == x)?;
        let l = self.timeline()?;
        let r = l.row(self.now().edit.one()?)?;
        r.track(what)?;
        let ms = l.ms.round();
        Some((what, ms as u32, to_color(r.value(what, ms))))
    }
}
/// Gives a layer a color at a moment.
pub(crate) fn key_color(d: &mut Doc, id: Id, what: What, ms: u32, c: Rgba) {
    let r = Row::read(d, id, None);
    if !r.whole {
        r.keyed(line::put(&r.tracks, what, ms, of_color(c))).write(d)
    }
}

pub(crate) fn open(k: &mut Kalka) {
    close(k);
    let of = k.now().files.clone();
    k.proto.line = Some(Line { of, screen: None, ms: 0.0, plays: None, rows: vec![], read: None, chosen: None, again: false, speed: 1.0, handle: 0, draft: None, take: None, films: HashMap::new(), pull: 0, pulled: None, held: None, film: Scenes::default(), cut: None, grip: None, area: None, turns: false, until: None, hand: false, look: true, watch: Some(Watch::See) })
}
pub(crate) fn close(k: &mut Kalka) {
    super::sounds::quiet(&mut k.proto.sounds);
    if let Some(h) = k.proto.line.take().and_then(|l| l.held) {
        k.proto.held.push(h)
    }
}

pub(super) fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Open => return if k.timeline().is_some() { close(k) } else { open(k) },
        Msg::OpenOn(id) => {
            k.now_mut().edit.pick([id]);
            k.pop = None;
            return if k.timeline().is_none() { open(k) };
        }
        Msg::Close => return close(k),
        _ if k.timeline().is_none() => return,
        _ => {}
    }
    if !matches!(m, Msg::Hand(_)) {
        k.pop = None
    }
    if let Msg::Along(way) = m {
        return along(k, way)
    }
    let rest = if let Msg::Add(what) = m { k.design.picked().zip(k.now().edit.one()).map_or(what.rest(), |(s, id)| rest(&k.now().edit.doc, id, s, what)) } else { Value::default() };
    let e = &mut k.tabs[k.tab].edit;
    let Some(l) = &mut k.proto.line else { return };
    let one = e.one();
    let now = l.ms.round() as u32;
    l.hand = true;
    if !matches!(m, Msg::Hand(_) | Msg::Play | Msg::Seek(_) | Msg::ToStart | Msg::Again | Msg::Speed(_) | Msg::Pace(_) | Msg::Curve(..) | Msg::Amount(..)) {
        l.grip = None
    }
    match m {
        Msg::Open | Msg::OpenOn(_) | Msg::Close | Msg::Along(_) => {}
        Msg::Hand(on) => {
            l.hand = on;
            if on {
                super::sounds::wanted(&mut k.proto.sounds, l, cx.time())
            }
        }
        Msg::Pick(id) => e.pick([id]),
        Msg::ToStart => l.go(0.0),
        Msg::Seek(ms) => l.go(snap(ms, FINE)),
        Msg::Play if l.plays.is_some() => l.seek(l.ms.round()),
        Msg::Play if l.scene().is_some() => {
            let from = if l.time() >= l.ends() { 0.0 } else { l.time() };
            l.play(from, None, cx.time())
        }
        Msg::Play => {
            let from = if l.ms >= l.ends() && !l.rows().any(Row::is_endless) || l.ms >= l.long() { 0.0 } else { l.ms };
            l.ms = from;
            l.plays = (l.ends() > 0.0).then_some((cx.time(), from))
        }
        Msg::Key(what, at, p, by) => match p.act {
            Act::Down => {
                l.chosen = Some((what, at));
                l.seek(at as f32)
            }
            Act::Drag | Act::Up => {
                let Some(was) = one.and_then(|i| l.row(i)).cloned() else { return };
                let to = dragged(at as f32, p, by).round() as u32;
                let to = to.min(l.long() as u32);
                if p.act == Act::Drag && (l.draft.is_some() || to != at && p.dx.abs() > SLACK) {
                    let now = was.keyed(line::shift(&was.tracks, what, at, to));
                    l.draft = Some(Draft { was, now, key: Some((what, at)) });
                    l.chosen = Some((what, to));
                    l.ms = to as f32
                }
                if p.act == Act::Up {
                    drop(l, &mut e.doc)
                }
            }
            _ => {}
        },
        Msg::Bar(id, end, p, by) => match p.act {
            Act::Down => {
                l.plays = None;
                e.pick([id])
            }
            Act::Drag | Act::Up => {
                let Some(was) = l.row(id).cloned() else { return };
                let Some(s) = was.span.clone() else { return };
                let to = if end {
                    s.start..(dragged(s.end as f32, p, by).round() as u32).clamp(s.start + SHORTEST, LAST.max(s.start + SHORTEST))
                } else {
                    let at = (dragged(s.start as f32, p, by).round() as u32).min(LAST.saturating_sub(s.end - s.start));
                    at..at + (s.end - s.start)
                };
                if p.act == Act::Drag && (l.draft.is_some() || to != s && p.dx.abs() > SLACK) {
                    l.draft = Some(Draft { now: was.played(to), was, key: None })
                }
                if p.act == Act::Up {
                    drop(l, &mut e.doc)
                }
            }
            _ => {}
        },
        Msg::Film(id, p, by) => {
            let (Some(film), Some(file), Some(speed)) = (l.row(id).map(|r| r.film), kalka_canvas::movie_of(&e.doc, id).map(String::from), super::lottie::speed_of(&e.doc, id)) else { return };
            let own = l.films.get(&file).copied().unwrap_or(film);
            match p.act {
                Act::Down => {
                    l.plays = None;
                    e.pick([id]);
                    l.pull = film
                }
                Act::Drag | Act::Up if p.dx.abs() > SLACK || l.pulled.is_some() => {
                    let to = (dragged(l.pull as f32, p, by).round() as u32).clamp(SHORTEST, LAST);
                    if let Some(r) = l.rows.iter_mut().find(|r| r.id == id) {
                        r.film = to
                    }
                    l.pulled = Some((id, to, file));
                    if p.act == Act::Up {
                        e.doc.begin("Change speed");
                        super::lottie::set_speed(&mut e.doc, id, speed * own as f32 / to as f32);
                        e.doc.commit()
                    }
                }
                _ => {}
            }
        }
        Msg::Number(what, i, edit) => {
            let Some(was) = one.and_then(|i| l.row(i)).filter(|r| !r.whole).cloned() else { return };
            let k = shows(what);
            let mut v = was.value(what, now as f32);
            let is = v[i] * k;
            let (to, held) = match edit {
                Edit::Typing(_) => return,
                Edit::Done(s) => match s.trim().replace(',', ".").parse::<f32>() {
                    // What it shows is rounded: the same number is no change.
                    Ok(x) if x.is_finite() && (x - is).abs() >= 0.05 => (x, false),
                    _ => return,
                },
                Edit::Step(by) => (is + by, false),
                Edit::Scrub(by, last) => (is + by.round(), !last),
            };
            v[i] = match what {
                What::Opacity | What::Draw => to.clamp(0.0, 100.0),
                What::Scale | What::Blur | What::Size | What::Radius | What::Shadow => to.max(0.0),
                _ => to,
            }
            .clamp(-1e5, 1e5)
                / k;
            l.plays = None;
            l.chosen = Some((what, now));
            let to = was.keyed(line::put(&was.tracks, what, now, v));
            l.draft = Some(Draft { was, now: to, key: None });
            if !held {
                drop(l, &mut e.doc)
            }
        }
        Msg::Toggle(what) => {
            let Some(r) = one.and_then(|i| l.row(i)).filter(|r| !r.whole) else { return };
            let is = r.track(what).is_some_and(|t| t.keys.iter().any(|x| x.at == now));
            let to = if is { line::take(&r.tracks, what, now) } else { line::put(&r.tracks, what, now, r.value(what, now as f32)) };
            l.chosen = (!is).then_some((what, now));
            change(l, &mut e.doc, one, to)
        }
        Msg::Pace(to) => {
            // One made by hand starts from the curve there was.
            let to = match (to, l.pace(one).and_then(Pace::curve)) {
                (Pace::Curve(_), Some(c)) => Pace::Curve(c),
                _ => to,
            };
            repace(l, e, one, to, true)
        }
        Msg::Curve(act, (x, y)) => {
            let Some(mut c) = l.pace(one).and_then(Pace::curve) else { return };
            if act == Act::Down {
                let far = |i: usize| (c[2 * i] - x).hypot(c[2 * i + 1] - y);
                l.handle = usize::from(far(1) < far(0));
                return;
            }
            let (i, round) = (2 * l.handle, |v: f32| (v * 100.0).round() / 100.0);
            if act == Act::Drag {
                (c[i], c[i + 1]) = (round(x), round(y))
            } else if l.draft.is_none() && l.cut.is_none() {
                // A press that moved nothing.
                return;
            }
            repace(l, e, one, Pace::Curve(c), act == Act::Up)
        }
        Msg::Amount(v, last) => {
            let to = match l.pace(one) {
                Some(Pace::Spring(_)) => Pace::Spring((v.clamp(0.0, 1.0) * 20.0).round() / 20.0),
                Some(Pace::Steps(_)) => Pace::Steps(steps_at(v)),
                _ => return,
            };
            repace(l, e, one, to, last)
        }
        Msg::Add(what) => {
            let Some(r) = one.and_then(|i| l.row(i)).filter(|r| !r.whole) else { return };
            let to = line::put(&r.tracks, what, now, rest);
            l.chosen = Some((what, now));
            change(l, &mut e.doc, one, to)
        }
        Msg::Remove(what) => {
            let Some(r) = one.and_then(|i| l.row(i)) else { return };
            let to = r.tracks.iter().filter(|t| t.what != what).cloned().collect();
            l.chosen = None;
            change(l, &mut e.doc, one, to)
        }
        Msg::Again => l.again = !l.again,
        Msg::Record => l.take = if l.take.is_none() { Some(Take::default()) } else { None },
        Msg::Speed(to) => {
            // What has played has played at the speed before.
            if let Some((since, from)) = &mut l.plays {
                (*since, *from) = (cx.time(), l.ms)
            }
            l.speed = to
        }
    }
}
/// The drawn layers of the screen the picked one can go along.
pub(super) fn ways(k: &Kalka) -> Vec<(Id, String)> {
    const MOST: usize = 8;
    let (d, one) = (&k.now().edit.doc, k.now().edit.one());
    let Some(s) = k.timeline().and_then(Line::screen) else { return vec![] };
    d.walk(s).filter(|i| Some(*i) != one && kalka_edit::has_points(d, *i)).take(MOST).map(|i| (i, d.layer_name(i))).collect()
}
/// From the playhead, for as long as it already moves or two seconds.
fn along(k: &mut Kalka, way: Id) {
    const LONG: u32 = 2000;
    let Some(one) = k.now().edit.one() else { return };
    let Some((path, r)) = k.now_mut().with_sight(|e, s| Some((e.track_of(s, way)?, kalka_edit::Sight::rect_of(s, &e.doc, one)?))).flatten() else { return };
    let d = &mut k.tabs[k.tab].edit.doc;
    let Some(l) = &mut k.proto.line else { return };
    let Some(row) = l.row(one).filter(|r| !r.whole) else { return };
    let from = (l.ms.round() as u32).min(LAST - LONG);
    let to = ready::along(&row.tracks, &path, r.center(), from..from + LONG);
    change(l, d, Some(one), to);
    l.chosen = Some((What::Position, from))
}
/// The pointer on the canvas while a gesture is recorded: the picked layer goes with it from where it is, and all
/// the others play meanwhile.
pub(super) fn record(k: &mut Kalka, p: &Pointer, now: f64) -> bool {
    if k.timeline().is_none_or(|l| l.take.is_none()) {
        return false;
    }
    let e = &mut k.tabs[k.tab].edit;
    let zoom = e.camera.zoom.max(0.01);
    let Some(l) = &mut k.proto.line else { return false };
    let Some(was) = e.one().and_then(|i| l.row(i)).filter(|r| !r.whole).cloned() else {
        l.take = None;
        return false;
    };
    let Some(take) = &mut l.take else { return false };
    if p.act == Act::Down {
        let from = l.ms.round();
        l.plays = Some((now, from));
        let [x, y, ..] = was.value(What::Position, from);
        take.hand = vec![(from as u32, x, y)];
        return true;
    }
    let (Some((since, from)), Some(first)) = (l.plays, take.hand.first().copied()) else { return matches!(p.act, Act::Drag | Act::Up) };
    let ms = (from + (now - since) as f32 * 1000.0 * l.speed).round().min(LAST as f32) as u32;
    if matches!(p.act, Act::Drag | Act::Up) && ms >= take.hand.last().map_or(0, |h| h.0) {
        let at = (ms, first.1 + p.dx / zoom, first.2 + p.dy / zoom);
        match take.hand.last_mut().filter(|h| h.0 == ms) {
            Some(h) => *h = at,
            None => take.hand.push(at),
        }
        let ends = p.act == Act::Up;
        // On its way it is only where the hand is: the keys are found once it is all there.
        let hand = if ends { &take.hand[..] } else { &take.hand[take.hand.len() - 1..] };
        l.draft = Some(Draft { now: was.keyed(ready::recorded(&was.tracks, hand)), was, key: None });
    }
    if p.act == Act::Up {
        l.take = None;
        l.plays = None;
        l.ms = ms as f32;
        drop(l, &mut e.doc)
    }
    true
}
/// Changes how the way in the curve panel goes; the document is told once it is `last`.
fn repace(l: &mut Line, e: &mut kalka_edit::Editor, one: Option<Id>, to: Pace, last: bool) {
    if super::scenes::pace(l).is_some() {
        return super::scenes::repace(l, &mut e.doc, e.page, to, last);
    }
    let (Some((what, at, _)), Some(now)) = (l.segment(one), one.and_then(|i| l.row(i)).cloned()) else { return };
    // `row` is the document's: a draft may be there already.
    l.draft = Some(Draft { now: now.keyed(line::pace(&now.tracks, what, at, to)), was: now, key: None });
    if last {
        drop(l, &mut e.doc)
    }
}
/// The most steps the panel makes.
const STEPS: f32 = 12.0;
fn steps_at(v: f32) -> u8 {
    (2.0 + v.clamp(0.0, 1.0) * (STEPS - 2.0)).round() as u8
}
/// Where the slider of a pace is, for those that have one.
pub(super) fn amount(p: Pace) -> Option<f32> {
    match p {
        Pace::Spring(b) => Some(b),
        Pace::Steps(n) => Some(((f32::from(n) - 2.0) / (STEPS - 2.0)).clamp(0.0, 1.0)),
        _ => None,
    }
}

/// The properties a layer can have keys for: those of its movement, then those of its look.
pub(super) fn offered(s: &Seen) -> [Vec<What>; 2] {
    let (text, drawing) = (s.is_text(), s.drawing == Some(true));
    let mut moves = vec![What::Position, What::Scale, What::Rotation, What::Tilt];
    // Elsewhere it would push those beside it, which its own keys do not say.
    if !drawing && !text && s.floats == Some(true) {
        moves.push(What::Size)
    }
    let mut looks = vec![What::Opacity, What::Blur];
    if text {
        looks.extend([What::Ink, What::Spacing])
    } else if drawing {
        looks.push(What::Draw)
    } else {
        looks.extend([What::Fill, What::Radius, What::Shadow])
    }
    // A screen stays where it is.
    if s.is_board() {
        moves.clear()
    }
    [moves, looks]
}
/// What a property is on a layer no key moves.
fn rest(d: &Doc, id: Id, s: &Seen, what: What) -> Value {
    match what {
        What::Fill | What::Ink => {
            let c = s.fills.iter().flatten().rfind(|f: &&Fill| f.shown).map_or(Rgba { a: 0.0, ..Rgba::WHITE }, Fill::ink);
            of_color(c)
        }
        What::Size => two(s.w.unwrap_or(0.0), s.h.unwrap_or(0.0)),
        What::Radius => single(s.corners[0].unwrap_or(0.0)),
        What::Spacing => single(match s.spacing {
            Some((v, Measure::Pixels)) => v,
            Some((v, Measure::Percent)) => v / 100.0 * s.size.unwrap_or(16.0),
            _ => 0.0,
        }),
        What::Draw => two(1.0, kalka_proto::css::longest(d, id)),
        _ => what.rest(),
    }
}
pub(super) fn of_color(c: Rgba) -> Value {
    [c.r * 255.0, c.g * 255.0, c.b * 255.0, c.a]
}
pub(super) fn to_color([r, g, b, a]: Value) -> Rgba {
    Rgba { r: r / 255.0, g: g / 255.0, b: b / 255.0, a }
}

/// Where what was at a moment is dragged to, on a round one.
pub(super) fn dragged(from: f32, p: Pointer, by: f32) -> f32 {
    (from + snap(p.dx * by, if p.mods.alt { FINE } else { STEP })).max(0.0)
}
/// A gesture ends: the document takes what it did.
fn drop(l: &mut Line, d: &mut Doc) {
    if let Some(x) = l.draft.take().filter(|x| x.was != x.now) {
        x.now.write(d)
    }
}
fn change(l: &mut Line, d: &mut Doc, id: Option<Id>, to: Vec<Track>) {
    if let Some(r) = id.and_then(|i| l.row(i)) {
        r.keyed(to).write(d)
    }
}

/// A press on the canvas: the panel is no longer about the film.
pub(super) fn leave_film(k: &mut Kalka) {
    if let Some(l) = &mut k.proto.line {
        l.grip = None
    }
}

/// The keys while the last press was in the panel. `true` when it was one of them.
pub(super) fn key(k: &mut Kalka, key: Key, mods: Mods, cx: &mut Cx) -> bool {
    if k.timeline().is_none_or(|l| !l.hand) || k.pop.is_some() || mods.cmd || mods.ctrl {
        return false;
    }
    let (one, page) = (k.now().edit.one(), k.now().edit.page);
    let d = &mut k.tabs[k.tab].edit.doc;
    let Some(l) = &mut k.proto.line else { return false };
    let row = one.and_then(|i| l.row(i)).cloned();
    let chosen = l.chosen.zip(row).filter(|(c, r)| r.track(c.0).is_some_and(|t| t.keys.iter().any(|x| x.at == c.1)));
    let step = if mods.alt { FINE } else { STEP };
    match (key, chosen) {
        (Key::Space, _) => update(k, Msg::Play, cx),
        (Key::Home, _) => l.go(0.0),
        (Key::Esc, _) if l.take.is_some() => {
            // What the hand did until then is forgotten.
            (l.take, l.draft, l.plays) = (None, None, None)
        }
        (Key::Esc, Some(_)) => l.chosen = None,
        (Key::Esc, None) if l.grip.is_some() => l.grip = None,
        (Key::Esc, None) => close(k),
        (Key::Left | Key::Right, chosen) => {
            let by = if key == Key::Left { -step } else { step };
            match chosen {
                Some(((what, at), r)) => {
                    let to = (at as f32 + by).max(0.0) as u32;
                    if to != at {
                        r.keyed(line::shift(&r.tracks, what, at, to)).write(d);
                        l.chosen = Some((what, to.min(LAST)));
                        l.plays = None;
                        l.ms = to.min(LAST) as f32
                    }
                }
                None => l.go(l.time().round() + by),
            }
        }
        (Key::Delete | Key::Backspace, Some(((what, at), r))) => {
            r.keyed(line::take(&r.tracks, what, at)).write(d);
            l.chosen = None
        }
        (Key::Delete | Key::Backspace, None) if super::scenes::delete(l, d, page) => {}
        // The layer itself is not what someone in the panel means to delete.
        (Key::Delete | Key::Backspace, None) => {}
        _ => return false,
    }
    true
}

/// The film as the document has it now, and where it is by now.
fn go_on(k: &mut Kalka, cx: &Cx) {
    let (t, Some(l)) = (&k.tabs[k.tab], &mut k.proto.line) else { return };
    if l.read.is_none_or(|r| r.0 != t.edit.doc.cursor()) {
        let had = l.scene().is_some();
        l.film = Scenes::read(&t.edit.doc, t.edit.page);
        if !had && l.scene().is_some() {
            l.watch = Some(Watch::Fit)
        }
    }
    if l.take.is_none() {
        l.step(cx.time())
    }
}

/// Before each frame, once the canvas knows where the layers are. `sight` is where it is in the window.
/// Says whether the view moved.
pub(crate) fn before_frame(k: &mut Kalka, sight: Rect, gpu: &mut Gpu, cx: &mut Cx) -> bool {
    for mut h in k.proto.held.drain(..) {
        h.clear(gpu)
    }
    let on = k.timeline().is_some();
    let frames: Vec<Id> = k.timeline().map(|l| l.film.all.iter().map(|s| s.frame).collect()).unwrap_or_default();
    super::thumbs::follow(k, &frames, gpu);
    let wake = k.wake.clone();
    if on {
        go_on(k, cx);
        super::sounds::follow(k, cx)
    }
    let free = free(k, sight);
    let Some(l) = &mut k.proto.line else { return false };
    if !on {
        // It is of another document, or out of sight.
        l.plays = None;
        super::sounds::quiet(&mut k.proto.sounds);
        if let Some(mut h) = l.held.take() {
            h.clear(gpu)
        }
        if !k.tabs.iter().any(|t| Arc::ptr_eq(&t.files, &l.of)) {
            k.proto.line = None
        }
        return false;
    }
    let t = &mut k.tabs[k.tab];
    let of = |i: &Id| t.edit.doc.artboard_of(*i);
    if l.turns && t.edit.picked().first().is_some_and(|i| of(i) != l.screen) {
        // What was picked has left with its scene.
        t.edit.pick([])
    }
    let (d, one) = (&t.edit.doc, t.edit.one());
    match l.grip {
        // Something else was picked since.
        Some(Grip::Scene(id)) if one != Some(id) => l.grip = None,
        Some(Grip::Sound(i)) if i >= l.film.sounds.len() => l.grip = None,
        Some(Grip::Way(_) | Grip::Sound(_)) if !t.edit.picked().is_empty() => l.grip = None,
        _ => {}
    }
    // The screen of what is picked, and the last one while nothing is.
    let screen = t.edit.picked().first().and_then(|i| d.artboard_of(*i)).or(l.screen).filter(|s| d.parent(*s).is_some());
    if screen != l.screen {
        (l.screen, l.ms, l.plays, l.read, l.chosen, l.draft, l.take) = (screen, 0.0, None, None, None, None, None)
    }
    let rect = |i: Id| t.canvas.as_ref().and_then(|c| c.rect_of(d, i));
    // Some animations go by the size of their layer: they are read again once it is known.
    let of = (d.cursor(), one, screen.is_some_and(|s| rect(s).is_some()));
    let size = |i: Id| rect(i).map(|r| (r.w, r.h));
    if l.read != Some(of) {
        if l.read.is_some_and(|r| r.1 != one) {
            l.chosen = None
        }
        l.read = Some(of);
        // While a gesture changes the document, only what is known is read again.
        l.rows = match screen {
            None => vec![],
            Some(_) if d.is_editing() => l.rows.iter().map(|r| Row::read(d, r.id, size(r.id))).collect(),
            Some(s) => line::rows(d, s, one.as_slice(), size),
        };
        let (films, files) = (&mut l.films, &t.files);
        for r in &mut l.rows {
            let Some(f) = kalka_canvas::movie_of(d, r.id) else { continue };
            r.film = *films.entry(f.into()).or_insert_with(|| files.read(f).and_then(|b| kalka_canvas::long_of(&b)).map_or(0, |l| l.as_millis() as u32));
            match &l.pulled {
                Some((id, long, was)) if *id == r.id && was == f => r.film = *long,
                Some((id, ..)) if *id == r.id => l.pulled = None,
                _ => {}
            }
        }
        // Without a film yet, only what is picked has a line.
        l.rows.retain(|r| r.film > 0 || r.span.is_some() || one == Some(r.id))
    }
    if l.plays.is_some() && l.scene().is_some() && l.take.is_none() {
        cx.again_in(0.0)
    } else if let Some((since, from)) = l.plays {
        l.ms = from + (cx.time() - since) as f32 * 1000.0 * l.speed;
        // What never ends goes on as far as the ruler does.
        let recorded = l.take.as_ref().is_some_and(|t| !t.hand.is_empty());
        let ends = if recorded { LAST as f32 } else if l.rows().any(|r| r.is_endless() || r.film > 0) { l.long() } else { l.ends() };
        if l.ms >= ends {
            (l.ms, l.plays) = if l.again { (0.0, Some((cx.time(), 0.0))) } else { (ends, None) }
        }
        cx.again_in(0.0)
    }
    let Some((c, s)) = t.canvas.as_ref().zip(screen) else { return false };
    let Some(r) = c.rect_of(d, s) else { return false };
    if l.look && !c.is_waiting() {
        l.look = false;
        let seen = t.edit.camera.sight(t.edit.view.0, t.edit.view.1);
        if r.x < seen.x || r.y < seen.y || r.right() > seen.right() || r.bottom() > seen.bottom() {
            t.edit.show(r);
            return true;
        }
    }
    // A film has the size of its first scene, and the others are as large as they fit in it.
    let scene = l.film.place_of(s);
    let first = scene.and_then(|_| c.rect_of(d, l.film.all[0].frame)).unwrap_or(r);
    let size = (first.w.max(1.0), first.h.max(1.0));
    let fit = (size.0 / r.w.max(1.0)).min(size.1 / r.h.max(1.0));
    if std::mem::take(&mut l.turns) && let Some(a) = l.area {
        let zoom = a.w / size.0 * fit;
        let ((x, y), (ax, ay)) = (r.center(), a.center());
        let to = kalka_canvas::Camera { x: x - ax / zoom, y: y - ay / zoom, zoom };
        if to != t.edit.camera {
            t.edit.camera = to;
            return true;
        }
    }
    if let Some(watch) = l.watch.take().filter(|_| scene.is_some()) {
        let (at, (w, h)) = (t.edit.camera.rect_to_view(r), (size.0 / fit, size.1 / fit));
        let seen = at.x >= free.x - 1.0 && at.y >= free.y - 1.0 && at.right() <= free.right() + 1.0 && at.bottom() <= free.bottom() + 1.0;
        let zoom = (free.w / w).min(free.h / h).min(1.0);
        let ((x, y), (fx, fy)) = (r.center(), free.center());
        let to = kalka_canvas::Camera { x: x - fx / zoom, y: y - fy / zoom, zoom };
        if (watch == Watch::Fit || !seen) && to != t.edit.camera {
            t.edit.camera = to;
            return true;
        }
    }
    let at = t.edit.camera.rect_to_view(r);
    let zoom = t.edit.camera.zoom / fit;
    let ((x, y), (w, h)) = (at.center(), (size.0 * zoom, size.1 * zoom));
    let area = Rect::new(x - w / 2.0, y - h / 2.0, w, h);
    l.area = Some(area);
    if !l.is_moving() {
        if let Some(mut h) = l.held.take() {
            h.clear(gpu)
        }
        return false;
    }
    let files = t.files.clone();
    let held = l.held.get_or_insert_with(|| Reel::new(Arc::new(move |f| files.data(f)), wake));
    let moves: Vec<_> = l.draft.iter().filter_map(|x| Some((x.now.id, x.now.moves()?))).collect();
    let place = Place { x: area.x + sight.x, y: area.y + sight.y, zoom, scale: cx.scale(), sight };
    match scene {
        Some(i) => held.prepare(d, &l.film, l.film.within(i, l.ms), l.plays.is_some(), &moves, size, place, gpu),
        None => {
            let alone = Scenes { all: vec![Scene { frame: s, long: LAST, into: Into::default() }], sounds: vec![] };
            held.prepare(d, &alone, Moment { scene: 0, ms: l.ms, into: None }, false, &moves, size, place, gpu)
        }
    }
    false
}

/// The screen at the moment of the playhead, over the same as it is drawn.
pub(crate) fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let Some(l) = k.timeline() else { return };
    let Some(h) = l.held.as_ref().filter(|h| h.is_on() && !h.has_failed()) else { return };
    // What it lets through is the page, not itself at rest.
    p.fill(if l.hides_page() { r } else { h.area() }, crate::design::ground(k));
    h.draw(p.scene)
}
