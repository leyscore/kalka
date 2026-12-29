// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the controls of the Prototype tab change.
use crate::bell::Tone;
use super::Msg;
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id};
use kalka_proto::keys::Turns;
use kalka_proto::line::Row;
use kalka_proto::pieces::{self, By};
use kalka_proto::ready::{self, Ready};
use kalka_proto::css::{self, Turning};
use kalka_proto::ease::{self, Kind};
use kalka_proto::frame::{self, Overflow, Place, Stays};
use kalka_proto::links::{self, Link};
use kalka_proto::keys::Pace;
use kalka_proto::motion::{self, Hover, Motion, Preset, Press};
use kalka_proto::{Action, Block, Do, Move, On, Play, Reaction, Transition, Way, device, guess, model};
use kalka_style::Rgba;
use kalka_parts::variables::{Collection, VariableKind, Variables};
use kalka_proto::formula;
use serde_json::{Value, json};
use kalka_ui::{Act, Edit};

/// Where an action is: its interaction, its place there, then a branch and a place in it for each
/// conditional around. Ends with a branch, it is that list of actions.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct At {
    long: u8,
    way: [u8; 8],
}
impl At {
    pub fn reaction(r: usize) -> At {
        At { long: 0, way: [0; 8] }.then(r)
    }
    pub fn then(self, i: usize) -> At {
        let mut a = self;
        if a.can_go_on() {
            a.way[a.long as usize] = i.min(255) as u8;
            a.long += 1
        }
        a
    }
    pub fn can_go_on(self) -> bool {
        (self.long as usize) < self.way.len()
    }
    /// There is room for a branch and an action in it.
    pub fn can_branch(self) -> bool {
        self.long as usize + 2 <= self.way.len()
    }
    /// It is a branch, not an action.
    pub fn is_branch(self) -> bool {
        self.long % 2 == 1
    }
    fn split(self) -> (At, usize) {
        let long = self.long.max(1) - 1;
        (At { long, ..self }, self.way[long as usize] as usize)
    }
    fn steps(&self) -> &[u8] {
        &self.way[..self.long as usize]
    }
}
/// The actions of an interaction, or of a branch.
fn list_at(all: &mut [Reaction], at: At) -> Option<&mut Vec<Action>> {
    let (r, rest) = at.steps().split_first()?;
    let mut list = &mut all.get_mut(*r as usize)?.actions;
    for step in rest.chunks(2) {
        let [a, b] = step else { return None };
        list = &mut list.get_mut(*a as usize)?.blocks.get_mut(*b as usize)?.actions
    }
    Some(list)
}
pub(super) fn action_at(all: &mut [Reaction], at: At) -> Option<&mut Action> {
    let (list, i) = at.split();
    list_at(all, list)?.get_mut(i)
}

/// A choice of the panel whose menu is open.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Pick {
    On(usize),
    Do(At),
    To(At),
    /// The layer an action is about.
    Layer(At),
    Play(At),
    /// The properties a change of style may have.
    Look(At),
    Swipe(usize),
    /// The variable whose change starts it.
    Changed(usize),
    Move(At),
    Way(At),
    Ease(At),
    /// The variable an action sets.
    Variable(At),
    Collection(At),
    Mode(At),
    /// What it does to a video.
    Media(At),
    Overflow,
    Stays,
    Place,
    Hover,
    Press,
    /// How the layer goes to the look it has while it is used.
    Turning,
    Device,
    Map,
    /// Another flow, while one plays.
    Flow,
    /// How a value goes to the next key of the timeline.
    Pace,
    /// The properties a layer has no key for yet.
    Property,
    Repeat,
    Speed,
    /// What may follow the scenes of the film.
    AddScene,
    /// What may be done to one.
    Scene(Id),
    /// What can be done with a sound of the film.
    Sound(usize),
}

#[derive(Clone, Debug)]
pub enum Change {
    AddReaction,
    RemoveReaction(usize),
    On(usize, On),
    Keys(usize, Vec<u32>),
    /// Adds an action to a list.
    Add(At),
    Remove(At),
    Do(At, Do),
    To(At, Id),
    Url(At, String),
    NewTab(At),
    KeepScroll(At),
    Move(At, Option<Move>),
    Way(At, Way),
    Matching(At),
    Ease(At, Kind),
    /// The variable an action sets, by its id.
    Variable(At, String),
    /// What it sets it to, or, for a branch, its condition.
    Formula(At, Option<Value>),
    Collection(At, String),
    Mode(At, String),
    /// The layer it is about, or its own.
    Layer(At, Option<Id>),
    Play(At, Play),
    /// A property of a change of style, with its value or without it any more.
    Look(At, String, Option<String>),
    Swipe(usize, Way),
    Changed(usize, String),
    Media(At, &'static str),
    /// Adds a branch to a conditional before its Else.
    ElseIf(At),
    /// Adds the Else of a conditional, or takes one of its branches away.
    Else(At),
    RemoveBranch(At),
    Flow(bool),
    FlowName(String),
    FlowAbout(String),
    Overflow(Overflow),
    Stays(Stays),
    Place(Place),
    Outside,
    Veil,
    Hover(Hover),
    Press(Press),
    Turning(Option<Pace>),
    Motion(Option<Preset>),
    /// A loop or a way to leave, taken away when it is there.
    Ready(Ready),
    /// How many times its keys play.
    Repeat(Turns),
    /// A text moves whole, or its words or letters do in turn.
    Pieces(Option<By>),
    MotionWay(Way),
    Device(Option<usize>),
    Turn,
    Backdrop(String),
}

/// A number of the panel, in the unit it is shown in.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Num {
    Delay(usize),
    MediaHit(usize),
    Duration(At),
    /// A number of a curve or of a spring made by hand.
    Ease(At, u8),
    /// Across, or down.
    Offset(At, bool),
    /// How far a video skips, or where to, in seconds.
    Skip(At),
    /// How long an action waits.
    Wait(At),
    /// How far a layer goes with the pointer, in hundredths.
    By(At),
    Motion(OfMotion),
    /// How long the layer takes to the look it has while it is used.
    Turning,
}
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum OfMotion {
    Duration,
    Delay,
    Distance,
    Bounce,
    Smooth,
}

impl Num {
    /// What one press of an arrow adds.
    fn step(self) -> f32 {
        match self {
            Num::Delay(_) | Num::Duration(_) | Num::Wait(_) | Num::Turning | Num::Motion(OfMotion::Duration | OfMotion::Delay) => 10.0,
            Num::MediaHit(_) | Num::Skip(_) => 0.1,
            Num::Ease(..) => 0.05,
            _ => 1.0,
        }
    }
}

/// What a layer that changed at once starts from: enough to be seen, not to be waited for.
const TURNING: Turning = Turning { ms: 200.0, pace: Pace::Out };

/// How high a layer is: overlays placed by hand open under it at first.
fn high(k: &Kalka, id: Id) -> f32 {
    let t = k.now();
    t.canvas.as_ref().and_then(|c| c.rect_of(&t.edit.doc, id)).map_or(0.0, |r| r.h.round())
}

pub(super) fn read(k: &Kalka, id: Id, n: Num) -> Option<f32> {
    let d = &k.now().edit.doc;
    if let Num::Motion(m) = n {
        let now = motion::read(d, id)?;
        return Some(match m {
            OfMotion::Duration => now.duration,
            OfMotion::Delay => now.delay,
            OfMotion::Distance => now.distance,
            OfMotion::Bounce => now.bounce * 100.0,
            OfMotion::Smooth => now.smooth * 100.0,
        });
    }
    if n == Num::Turning {
        return Some(css::turning(d, id)?.ms);
    }
    let mut all = model::read(d, id);
    Some(match n {
        Num::Delay(r) => all.get(r)?.trigger.delay * 1000.0,
        Num::MediaHit(r) => all.get(r)?.trigger.at,
        Num::Duration(at) => action_at(&mut all, at)?.transition?.seconds * 1000.0,
        Num::Ease(at, i) => action_at(&mut all, at)?.transition?.ease.by_hand[i as usize & 3],
        Num::Offset(at, across) => {
            let o = action_at(&mut all, at)?.offset.unwrap_or((0.0, high(k, id)));
            if across { o.0 } else { o.1 }
        }
        Num::Wait(at) => action_at(&mut all, at)?.time * 1000.0,
        Num::By(at) => action_at(&mut all, at)?.by * 100.0,
        Num::Skip(at) => {
            let a = action_at(&mut all, at)?;
            if a.media == "SKIP_TO" { a.time } else { a.skip }
        }
        Num::Motion(_) | Num::Turning => return None,
    })
}
fn write(d: &mut Doc, id: Id, n: Num, to: f32, high: f32) {
    if let Num::Motion(m) = n {
        let Some(mut now) = motion::read(d, id) else { return };
        match m {
            OfMotion::Duration => now.duration = to.clamp(1.0, 600_000.0),
            OfMotion::Delay => now.delay = to.clamp(0.0, 600_000.0),
            OfMotion::Distance => now.distance = to.clamp(0.0, 10_000.0),
            OfMotion::Bounce => now.bounce = (to / 100.0).clamp(0.0, 1.0),
            OfMotion::Smooth => now.smooth = (to / 100.0).clamp(0.0, 1.0),
        }
        return motion::write(d, id, Some(now));
    }
    if n == Num::Turning {
        let was = css::turning(d, id).unwrap_or(TURNING);
        return css::set_turning(d, id, Some(Turning { ms: to.clamp(1.0, 10_000.0), ..was }));
    }
    let mut all = model::read(d, id);
    let done = (|| {
        match n {
            Num::Delay(r) => all.get_mut(r)?.trigger.delay = (to / 1000.0).clamp(0.0, 600.0),
            Num::MediaHit(r) => all.get_mut(r)?.trigger.at = to.max(0.0),
            Num::Duration(at) => action_at(&mut all, at)?.transition.as_mut()?.seconds = (to / 1000.0).clamp(0.001, 60.0),
            Num::Ease(at, i) => {
                let e = &mut action_at(&mut all, at)?.transition.as_mut()?.ease;
                e.by_hand[i as usize & 3] = match (e.is_spring(), i) {
                    (true, 0) => to.clamp(0.01, 100.0),
                    (true, 1) => to.clamp(1.0, 10_000.0),
                    (true, _) => to.clamp(0.0, 1000.0),
                    (false, 0 | 2) => to.clamp(0.0, 1.0),
                    _ => to.clamp(-1.0, 2.0),
                }
            }
            Num::Offset(at, across) => {
                let a = action_at(&mut all, at)?;
                let o = a.offset.get_or_insert((0.0, high));
                if across { o.0 = to.round() } else { o.1 = to.round() }
            }
            Num::Wait(at) => action_at(&mut all, at)?.time = (to / 1000.0).clamp(0.0, 600.0),
            Num::By(at) => action_at(&mut all, at)?.by = (to / 100.0).clamp(-10.0, 10.0),
            Num::Skip(at) => {
                let a = action_at(&mut all, at)?;
                *(if a.media == "SKIP_TO" { &mut a.time } else { &mut a.skip }) = to.max(0.0)
            }
            Num::Motion(_) | Num::Turning => {}
        }
        Some(())
    })();
    if done.is_some() {
        model::write(d, id, &all)
    }
}

/// Pulls the nearest of the two handles of a curve.
pub fn bend(k: &mut Kalka, at: At, act: Act, (x, y): (f32, f32)) {
    let Some(id) = k.now().edit.one() else { return };
    if act == Act::Down {
        let far = |i: u8| (read(k, id, Num::Ease(at, i)).unwrap_or(0.0) - x).hypot(read(k, id, Num::Ease(at, i + 1)).unwrap_or(0.0) - y);
        k.proto.handle = Some(if far(2) < far(0) { 2 } else { 0 });
        return;
    }
    let Some(i) = k.proto.handle else { return };
    let d = &mut k.now_mut().edit.doc;
    if act == Act::Drag {
        if !d.is_editing() {
            d.begin("Change the prototype")
        }
        for (i, v) in [(i, x), (i + 1, y)] {
            write(d, id, Num::Ease(at, i), (v * 100.0).round() / 100.0, 0.0)
        }
    } else {
        k.proto.handle = None;
        // A press that moved nothing leaves no step.
        if k.now().edit.doc.is_editing() {
            k.now_mut().edit.doc.commit()
        }
    }
}

pub fn number(k: &mut Kalka, n: Num, edit: Edit) {
    let Some(id) = k.now().edit.one() else { return };
    let now = read(k, id, n).unwrap_or(0.0);
    let (to, held) = match edit {
        Edit::Typing(_) => return,
        Edit::Done(s) => match s.trim().replace(',', ".").parse::<f32>() {
            Ok(v) if v.is_finite() && v != now => (v, false),
            _ => return,
        },
        Edit::Step(by) => (now + by * n.step(), false),
        Edit::Scrub(by, last) => {
            let from = *k.proto.from.get_or_insert(now);
            if last {
                k.proto.from = None
            }
            (from + by * n.step(), !last)
        }
    };
    let high = high(k, id);
    let d = &mut k.now_mut().edit.doc;
    if !d.is_editing() {
        d.begin("Change the prototype")
    }
    write(d, id, n, to, high);
    if !held {
        d.commit()
    }
    if let Num::Duration(at) | Num::Ease(at, _) = n {
        remember(k, at)
    }
}

/// The picked layers that move, in the order of the page.
pub(super) fn moving(k: &Kalka) -> Vec<Row> {
    let e = &k.now().edit;
    let Some(top) = e.picked().first().and_then(|i| e.doc.artboard_of(*i)) else { return vec![] };
    e.doc.walk(top).filter(|i| e.picked().contains(i)).map(|i| Row::read(&e.doc, i, None)).filter(|r| r.span.is_some()).collect()
}
/// How much later each picked layer starts than the one before.
pub fn stagger(k: &mut Kalka, edit: Edit) {
    const STEP: f32 = 10.0;
    let all = moving(k);
    // The words or the letters of one layer, or several layers.
    let cut = if let [r] = &all[..] { pieces::read(&k.now().edit.doc, r.id).map(|p| (r.id, p)) } else { None };
    let now = cut.map_or_else(|| ready::stagger(&all), |c| c.1.step) as f32;
    let (to, held) = match edit {
        Edit::Typing(_) => return,
        Edit::Done(s) => match s.trim().replace(',', ".").parse::<f32>() {
            Ok(v) if v.is_finite() && v != now => (v, false),
            _ => return,
        },
        Edit::Step(by) => (now + by * STEP, false),
        Edit::Scrub(by, last) => {
            let from = *k.proto.from.get_or_insert(now);
            if last {
                k.proto.from = None
            }
            (from + by * STEP, !last)
        }
    };
    let d = &mut k.now_mut().edit.doc;
    if !d.is_editing() {
        d.begin("Change the prototype")
    }
    let to = to.clamp(0.0, 10_000.0).round() as u32;
    match cut {
        Some((id, p)) => pieces::write(d, id, Some(pieces::Pieces { step: to, ..p })),
        None => ready::set_stagger(d, &all, to),
    }
    if !held {
        d.commit()
    }
}

pub fn change(k: &mut Kalka, c: Change) {
    if let (Change::AddReaction | Change::RemoveReaction(_), Some(id)) = (&c, k.now().edit.one()) {
        let last = model::read(&k.now().edit.doc, id).len();
        k.proto.card = Some((id, matches!(c, Change::AddReaction).then_some(last)));
        k.design.states.close()
    }
    let moved = match c {
        Change::Move(at, _) | Change::Way(at, _) | Change::Matching(at) | Change::Ease(at, _) => Some(at),
        _ => None,
    };
    let last = k.proto.last;
    let page = k.now().edit.page;
    let e = &mut k.now_mut().edit;
    let picked = e.one();
    let d = &mut e.doc;
    d.begin("Change the prototype");
    match (c, picked) {
        (Change::Device(to), _) => {
            let to = to.and_then(|i| device::PRESETS.get(i)).map(|p| kalka_proto::Device { turned: device::read(d, page).is_some_and(|x| x.turned), ..(*p).into() });
            device::write(d, page, to.as_ref())
        }
        (Change::Turn, _) => {
            if let Some(x) = device::read(d, page) {
                device::write(d, page, Some(&kalka_proto::Device { turned: !x.turned, ..x }))
            }
        }
        (Change::Backdrop(s), _) => {
            if let Some((c, _)) = Rgba::typed(&s) {
                device::set_backdrop(d, page, c.opaque())
            }
        }
        (c, Some(id)) => of_layer(d, page, id, c, last),
        (c @ (Change::Motion(_) | Change::Ready(_) | Change::Repeat(_)), None) => {
            for id in e.picked().to_vec() {
                of_layer(&mut e.doc, page, id, c.clone(), last)
            }
            return e.doc.commit();
        }
        _ => {}
    }
    d.commit();
    if let Some(at) = moved {
        remember(k, at)
    }
}
/// The next link moves as this one does.
fn remember(k: &mut Kalka, at: At) {
    let e = &k.now().edit;
    let Some(mut all) = e.one().map(|id| model::read(&e.doc, id)) else { return };
    if let Some(a) = action_at(&mut all, at).filter(|a| a.kind.is_some_and(Do::goes)) {
        k.proto.last = a.transition
    }
}
fn of_layer(d: &mut Doc, page: usize, id: Id, c: Change, last: Option<Transition>) {
    match c {
        Change::Flow(true) => return links::add_flow(d, page, id),
        Change::Flow(false) => return links::remove_flow(d, id),
        Change::FlowName(name) => return change_flow(d, id, |f| f.name = name),
        Change::FlowAbout(about) => return change_flow(d, id, |f| f.about = about),
        Change::Overflow(to) => return frame::set_overflow(d, id, to),
        Change::Stays(to) => return frame::set_stays(d, id, to),
        Change::Place(to) => return frame::set_place(d, id, to),
        Change::Outside => return frame::set_closes_outside(d, id, !frame::closes_outside(d, id)),
        Change::Veil => return frame::set_veil(d, id, frame::veil(d, id).is_none()),
        Change::Hover(to) => return motion::set_hover(d, id, to),
        Change::Press(to) => return motion::set_press(d, id, to),
        Change::Turning(to) => {
            let was = css::turning(d, id).unwrap_or(TURNING);
            return css::set_turning(d, id, to.map(|pace| Turning { pace, ..was }));
        }
        Change::Motion(None) => return kalka_proto::keys::write(d, id, &[]),
        Change::Motion(Some(p)) => {
            let row = Row::read(d, id, None);
            if let Some(all) = ready::come(&row.tracks, p).filter(|_| row.preset.is_none()) {
                return row.keyed(all).write(d);
            }
            let new = Motion::new(p);
            // Another one keeps how it feels; its duration is its own.
            let to = motion::read(d, id).map_or(new, |was| Motion { preset: p, duration: new.duration, smooth: if was.smooth > 0.0 && p.rests() { was.smooth } else { new.smooth }, ..was });
            return motion::write(d, id, Some(to));
        }
        Change::Ready(r) => {
            let row = Row::read(d, id, None);
            return row.keyed(r.put(&row.tracks)).write(d);
        }
        Change::Repeat(turns) => {
            let row = Row::read(d, id, None);
            return row.keyed(ready::repeat(&row.tracks, turns)).write(d);
        }
        Change::Pieces(by) => return pieces::write(d, id, by.map(pieces::Pieces::new)),
        Change::MotionWay(way) => {
            if let Some(m) = motion::read(d, id) {
                motion::write(d, id, Some(Motion { way, ..m }))
            }
            return;
        }
        _ => {}
    }
    let mut all = model::read(d, id);
    if of_reactions(d, &mut all, c, last).is_some() {
        model::write(d, id, &all)
    }
}
fn change_flow(d: &mut Doc, id: Id, f: impl FnOnce(&mut links::Flow)) {
    if let Some(mut flow) = links::flow_at(d, id) {
        f(&mut flow);
        links::set_flow(d, &flow)
    }
}
/// Changes the interactions of a layer; a new link moves as the `last` one. `None` when what was meant is no
/// more there.
fn of_reactions(d: &mut Doc, all: &mut Vec<Reaction>, c: Change, last: Option<Transition>) -> Option<()> {
    let moving = |a: &mut Action, f: &dyn Fn(&mut Transition)| {
        let mut t = a.transition.unwrap_or_default();
        f(&mut t);
        a.transition = Some(t)
    };
    match c {
        Change::AddReaction => all.push(Reaction::to("")),
        Change::RemoveReaction(r) if r < all.len() => drop(all.remove(r)),
        Change::On(r, on) => {
            let r = all.get_mut(r)?;
            let was = r.trigger.on.replace(on);
            r.trigger.delay = match on {
                On::Delay => 0.8,
                On::Long => 0.5,
                _ => 0.0,
            };
            // What goes with the pointer or the scroll does nothing that is done once.
            let first = |on: Option<On>| match on {
                Some(On::Follow) => Action::new(Do::Follow),
                Some(On::Scroll) => Action::new(Do::Animate),
                _ => Action::default(),
            };
            if matches!(&r.actions[..], [a] if a.to.is_empty() && *a == first(was)) {
                r.actions = vec![first(Some(on))]
            }
            if on == On::Changed && r.trigger.variable.is_empty() {
                r.trigger.variable = Variables::of(d).all().next().map(|v| v.1.id.clone()).unwrap_or_default()
            }
        }
        Change::Keys(r, keys) => all.get_mut(r)?.trigger.keys = keys,
        Change::Add(at) => list_at(all, at)?.push(Action::default()),
        Change::Remove(at) => {
            let (list, i) = at.split();
            let list = list_at(all, list)?;
            (i < list.len()).then(|| list.remove(i))?;
        }
        Change::Do(at, kind) => {
            let a = action_at(all, at)?;
            if a.is(kind) {
                return None;
            }
            a.become_a(kind);
            match kind {
                Do::If => a.blocks = vec![Block { condition: Some(first_condition(d)), actions: vec![] }],
                Do::SetMode => {
                    let v = Variables::of(d);
                    if let Some(c) = v.collections.iter().find(|c| c.modes.len() > 1) {
                        (a.to, a.mode) = (c.id.clone(), other_mode(c))
                    }
                }
                _ => {}
            }
        }
        Change::Variable(at, id) => {
            let a = action_at(all, at)?;
            let v = Variables::of(d);
            let kind = |id: &str| v.get(id).map(|v| v.kind);
            if kind(&a.to) != kind(&id) {
                a.value = None
            }
            a.to = id
        }
        Change::Formula(at, to) => match at.split() {
            (a, b) if at.is_branch() => action_at(all, a)?.blocks.get_mut(b)?.condition = to,
            _ => action_at(all, at)?.value = to,
        },
        Change::Collection(at, id) => {
            let a = action_at(all, at)?;
            a.mode = Variables::of(d).collections.iter().find(|c| c.id == id).map(other_mode)?;
            a.to = id
        }
        Change::Mode(at, id) => action_at(all, at)?.mode = id,
        Change::Layer(at, to) => {
            let to = to.map(|i| links::id_of(d, i)).unwrap_or_default();
            action_at(all, at)?.to = to
        }
        Change::Play(at, p) => action_at(all, at)?.play = p,
        Change::Look(at, name, to) => look_of(action_at(all, at)?, &name, to.as_deref()),
        Change::Swipe(r, w) => all.get_mut(r)?.trigger.way = w,
        Change::Changed(r, v) => all.get_mut(r)?.trigger.variable = v,
        Change::Media(at, what) => action_at(all, at)?.media = what.into(),
        Change::ElseIf(at) => {
            let blocks = &mut action_at(all, at)?.blocks;
            let end = blocks.len() - usize::from(blocks.len() > 1 && blocks.last().is_some_and(|b| b.condition.is_none()));
            blocks.insert(end, Block { condition: Some(first_condition(d)), actions: vec![] })
        }
        Change::To(at, to) => {
            let id = links::id_of(d, to);
            let a = action_at(all, at)?;
            if a.to.is_empty() && a.transition.is_none() && a.kind.is_some_and(Do::goes) {
                a.transition = last
            }
            a.to = id;
            if a.is(Do::Overlay) {
                first_time_over(d, to)
            }
        }
        Change::Url(at, url) => action_at(all, at)?.url = url.trim().into(),
        Change::NewTab(at) => action_at(all, at)?.new_tab ^= true,
        Change::KeepScroll(at) => action_at(all, at)?.keep_scroll ^= true,
        Change::Move(at, None) => action_at(all, at)?.transition = None,
        Change::Move(at, Some(m)) => moving(action_at(all, at)?, &|t| t.kind = m),
        Change::Way(at, w) => moving(action_at(all, at)?, &|t| t.way = w),
        Change::Matching(at) => moving(action_at(all, at)?, &|t| t.matching ^= true),
        Change::Ease(at, k) => moving(action_at(all, at)?, &|t| t.ease = t.ease.become_a(k)),
        Change::Else(at) => action_at(all, at)?.blocks.push(Block::default()),
        Change::RemoveBranch(at) => {
            let (a, b) = at.split();
            let blocks = &mut action_at(all, a)?.blocks;
            (b < blocks.len()).then(|| blocks.remove(b))?;
        }
        _ => return None,
    }
    Some(())
}

fn look_of(a: &mut Action, name: &str, to: Option<&str>) {
    match (a.look.iter_mut().find(|l| l.0 == name), to) {
        (Some(l), Some(v)) => l.1 = v.into(),
        (None, Some(v)) => a.look.push((name.into(), v.into())),
        (_, None) => a.look.retain(|l| l.0 != name),
    }
}
/// Gives an action of a layer a property to set, while a step is open.
pub fn set_look(d: &mut Doc, id: Id, at: At, name: &str, to: Option<&str>) {
    let mut all = model::read(d, id);
    if let Some(a) = action_at(&mut all, at) {
        look_of(a, name, to);
        model::write(d, id, &all)
    }
}
/// The changes of style of an interaction, with where they are.
pub(super) fn looks(list: &[Action], at: At, out: &mut Vec<(At, (String, String))>) {
    for (i, a) in list.iter().enumerate() {
        let at = at.then(i);
        if a.is(Do::Style) {
            out.extend(a.look.iter().map(|l| (at, l.clone())))
        }
        for (b, x) in a.blocks.iter().enumerate() {
            looks(&x.actions, at.then(b), out)
        }
    }
}

/// What a new branch asks: whether the first variable that is true or false is true.
fn first_condition(d: &Doc) -> Value {
    let v = Variables::of(d);
    let of = v.all().find(|x| x.1.kind == VariableKind::Flag).map(|x| json!({"type": "VARIABLE", "variableId": x.1.id}));
    let yes = json!({"type": "VALUE", "value": true});
    of.map_or(yes.clone(), |v| json!({"type": "EXPRESSION", "operator": "EQUALS", "operands": [v, yes]}))
}
/// The first mode that is not the one screens start in.
fn other_mode(c: &Collection) -> String {
    c.modes.iter().enumerate().find(|(i, _)| *i != c.default_mode).or(c.modes.iter().enumerate().next()).map_or(String::new(), |m| m.1.id.clone())
}

/// What is typed in a field that takes an expression. It is kept once it makes sense.
pub fn formula(k: &mut Kalka, at: At, edit: Edit) {
    let Some(id) = k.now().edit.one() else { return };
    let (typed, done) = match edit {
        Edit::Typing(s) => (s, false),
        Edit::Done(s) => (s, true),
        _ => return,
    };
    let left = if done { Some(typed.clone()) } else { k.proto.draft.take().filter(|x| x.id == id && x.at == at).and_then(|x| x.left) };
    k.proto.draft = Some(Draft { id, at, typed, left });
    if !done {
        return;
    }
    let vars = Variables::of(&k.now().edit.doc);
    let now = formula_at(&k.now().edit.doc, id, at);
    let Some(d) = &k.proto.draft else { return };
    let is_same = d.typed.trim() == now.as_ref().and_then(|e| formula::show(&vars, e)).unwrap_or_default();
    let to = match formula::read(&vars, &d.typed) {
        _ if is_same => None,
        Ok(v) => Some(Some(v)),
        // A condition is never empty: that would be an Else.
        Err(_) if d.typed.trim().is_empty() => (!at.is_branch()).then_some(None),
        Err(_) => return,
    };
    k.proto.draft = None;
    if let Some(to) = to {
        change(k, Change::Formula(at, to))
    }
}
fn formula_at(d: &Doc, id: Id, at: At) -> Option<Value> {
    let mut all = model::read(d, id);
    let (a, b) = at.split();
    if at.is_branch() { action_at(&mut all, a)?.blocks.get(b)?.condition.clone() } else { action_at(&mut all, at)?.value.clone() }
}
/// What is typed there, not kept yet.
pub(super) struct Draft {
    pub id: Id,
    pub at: At,
    pub typed: String,
    /// What the field shows by itself: what was typed when the keyboard left, and made no sense.
    pub left: Option<String>,
}

/// A frame opened over another for the first time closes on a click beside it.
fn first_time_over(d: &mut Doc, to: Id) {
    let Some(page) = d.page_of(to) else { return };
    let known = |l: &Link| l.kind == Do::Overlay && l.to == to;
    if !links::screens(d, page).iter().any(|s| links::links(d, *s).iter().any(known)) {
        frame::set_closes_outside(d, to, true)
    }
}

/// Makes the click of a layer lead to a screen, whatever it led to before.
pub(super) fn lead(k: &mut Kalka, from: Id, to: Id) {
    let last = k.proto.last;
    let d = &mut k.now_mut().edit.doc;
    d.begin("Link to a screen");
    let to = links::id_of(d, to);
    let mut all = model::read(d, from);
    let mut new = Action::to(Do::Navigate, &to);
    new.transition = last;
    match all.iter_mut().find(|r| r.trigger.on == Some(On::Click)) {
        Some(r) => match r.actions.iter_mut().find(|a| a.kind.is_some_and(Do::goes)) {
            Some(a) => a.to = to,
            None => r.actions.push(new),
        },
        None => all.push(Reaction::new(On::Click, vec![new])),
    }
    model::write(d, from, &all);
    d.commit()
}

pub fn link_screens(k: &mut Kalka) {
    let at = k.now().edit.page;
    let found = k.now_mut().with_sight(|e, c| {
        let places: std::collections::HashMap<Id, (f32, f32)> = c.boards().flat_map(|(b, _)| c.layers(b)).map(|l| (l.id, (l.rect.w, l.rect.h))).collect();
        guess::link_screens(&mut e.doc, at, &|id| places.get(&id).copied())
    });
    match found {
        None | Some((0, _)) => k.notice = Some(t("No new link found. Name buttons after the screens they open.").into()),
        Some((1, _)) => k.say_so(Tone::Done, t("1 link added.").into()),
        Some((n, _)) => k.say_so(Tone::Done, say("{0} links added.", &[&n])),
    }
}

/// The easings in the order their menu lists them.
pub(super) const EASES: [Kind; 13] = [
    Kind::Linear,
    Kind::In,
    Kind::Out,
    Kind::InOut,
    Kind::InBack,
    Kind::OutBack,
    Kind::InOutBack,
    Kind::Curve,
    Kind::Gentle,
    Kind::Quick,
    Kind::Bouncy,
    Kind::Slow,
    Kind::Spring,
];
const _: () = assert!(EASES.len() == ease::Kind::ALL.len());

pub(super) fn msg(c: Change) -> crate::Msg {
    crate::Msg::Proto(Msg::Change(c))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_action_is_found_in_the_branches_around_it() {
        let inner = Action::when(vec![Block::default(), Block { condition: None, actions: vec![Action::new(Do::Back), Action::address("here")] }]);
        let mut all = vec![Reaction::to(""), Reaction::new(On::Click, vec![Action::new(Do::Close), Action::when(vec![Block { condition: None, actions: vec![inner] }])])];
        let list = At::reaction(1).then(1).then(0).then(0).then(1);
        assert_eq!(action_at(&mut all, list.then(1)).unwrap().url, "here");
        assert_eq!(list_at(&mut all, list).unwrap().len(), 2);
        assert!(action_at(&mut all, list.then(7)).is_none() && action_at(&mut all, At::reaction(9).then(0)).is_none());
        assert!(list.can_branch() && !list.then(1).then(0).can_branch())
    }
}
