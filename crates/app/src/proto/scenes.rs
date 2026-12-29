// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is done to the film of the page: scenes added, put in another order, made longer, and the way from one to
//! the next. A gesture is on a copy, and the document takes its end.
use super::timeline::{self, Grip, Line};
use crate::Kalka;
use kalka_doc::{Doc, Id};
use kalka_proto::Way;
use kalka_proto::keys::Pace;
use kalka_proto::links::in_order;
use kalka_proto::scenes::{How, Into, LONGEST, SHORTEST, SLOWEST, Scene, Scenes, natural};
use kalka_ui::{Act, Cx, Edit, Pointer};

/// How much of the scene before is played ahead of a way that was just chosen, and what comes after it.
const AHEAD: f32 = 400.0;
const AFTER: f32 = 300.0;
const SLACK: f32 = 3.0;

#[derive(Clone, Debug)]
pub enum Msg {
    /// A frame comes last.
    Add(Id),
    AddAll,
    /// A copy of the scene on screen follows it, and its layers go from one to the other.
    Twice,
    /// A scene pressed, and dragged among the others. The last number is how many milliseconds a point is.
    Scene(Id, Pointer, f32),
    /// The end of a scene.
    End(Id, Pointer, f32),
    /// The way to a scene is pressed.
    Way(Id),
    How(How),
    Toward(Way),
    /// How long the way takes.
    Long(Edit),
    Remove(Id),
}

/// Changes the film by one step of the undo.
pub(super) fn keep(l: &mut Line, d: &mut Doc, page: usize, to: Scenes) {
    l.cut = None;
    if to != l.film {
        d.begin("Change the film");
        to.write(d, page);
        d.commit();
        if l.film.all.is_empty() {
            l.watch = Some(timeline::Watch::Fit)
        }
        l.film = to
    }
}
fn scene(d: &Doc, frame: Id) -> Scene {
    Scene { frame, long: natural(d, frame), into: Into::default() }
}
/// The film with the frame on screen in it: a film starts with that one.
pub(super) fn started(l: &Line, d: &Doc) -> Scenes {
    let mut s = l.film.clone();
    if s.all.is_empty() && let Some(f) = l.screen() {
        s.all.push(scene(d, f))
    }
    s
}
/// The frames that can still be added.
pub(super) fn left(k: &Kalka) -> Vec<Id> {
    let (e, Some(l)) = (&k.now().edit, k.timeline()) else { return vec![] };
    let first = l.film().all.is_empty().then(|| l.screen()).flatten();
    in_order(&e.doc, e.page).into_iter().filter(|f| l.film().place_of(*f).is_none() && Some(*f) != first).collect()
}
/// How the way that is chosen goes, when it is seen at all.
pub(super) fn pace(l: &Line) -> Option<Pace> {
    let Some(Grip::Way(id)) = l.grip else { return None };
    let s = l.film();
    s.all.get(s.place_of(id)?).filter(|s| s.into.how != How::Cut).map(|s| s.into.pace)
}
/// Changes it. The document is told once it is `last`.
pub(super) fn repace(l: &mut Line, d: &mut Doc, page: usize, to: Pace, last: bool) {
    let Some(Grip::Way(id)) = l.grip else { return };
    let mut s = l.film.clone();
    let Some(i) = s.place_of(id) else { return };
    s.all[i].into.pace = to;
    if last { keep(l, d, page, s) } else { l.cut = Some(s) }
}
/// Plays the way to a scene.
fn show(l: &mut Line, scene: usize, now: f64) {
    let from = l.film.start(scene) as f32;
    l.play((from - AHEAD).max(0.0), Some(from + l.film.way_to(scene) + AFTER), now)
}
/// What was pressed last leaves the film: a scene, or the way between two, which becomes a cut. `false` when there is
/// nothing of the kind.
pub(super) fn delete(l: &mut Line, d: &mut Doc, page: usize) -> bool {
    let mut s = l.film.clone();
    match l.grip.take() {
        Some(Grip::Scene(id)) => s.all.retain(|s| s.frame != id),
        Some(Grip::Way(id)) => {
            let Some(i) = s.place_of(id) else { return false };
            s.all[i].into = Into::default()
        }
        Some(Grip::Sound(i)) if i < s.sounds.len() => {
            s.sounds.remove(i);
            s.close_up()
        }
        _ => return false,
    }
    keep(l, d, page, s);
    true
}

pub(super) fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    if k.timeline().is_none() {
        return;
    }
    k.pop = None;
    let all = if matches!(m, Msg::AddAll) { left(k) } else { vec![] };
    let page = k.now().edit.page;
    let t = &mut k.tabs[k.tab];
    let Some(l) = &mut k.proto.line else { return };
    l.press();
    match m {
        Msg::Add(id) => {
            let mut s = started(l, &t.edit.doc);
            if s.place_of(id).is_none() {
                s.all.push(scene(&t.edit.doc, id))
            }
            keep(l, &mut t.edit.doc, page, s)
        }
        Msg::AddAll => {
            let mut s = started(l, &t.edit.doc);
            s.all.extend(all.into_iter().map(|f| scene(&t.edit.doc, f)));
            keep(l, &mut t.edit.doc, page, s)
        }
        Msg::Twice => {
            let Some(from) = l.screen() else { return };
            let mut s = started(l, &t.edit.doc);
            let Some(i) = s.place_of(from) else { return };
            let steps = t.edit.doc.steps();
            t.edit.pick([from]);
            t.with_sight(|e, c| e.duplicate(c));
            let Some(new) = t.edit.one().filter(|n| *n != from) else { return };
            s.all.insert(i + 1, Scene { frame: new, long: s.all[i].long, into: Into { how: How::Follow, long: 800, ..Into::default() } });
            let d = &mut t.edit.doc;
            keep(l, d, page, s);
            // The copy and its place in the film are one step.
            d.begin("Copy a scene");
            d.reopen(steps);
            d.commit();
            l.turn_to(new);
            l.go(l.film.start(i + 1) as f32)
        }
        Msg::Scene(id, p, by) => match p.act {
            Act::Down => {
                l.grip = Some(Grip::Scene(id));
                l.stop();
                if l.screen() != Some(id) && let Some(i) = l.film.place_of(id) {
                    l.go(l.film.start(i) as f32)
                }
                t.edit.pick([id])
            }
            Act::Drag if l.cut.is_some() || p.dx.abs() > SLACK => {
                let Some(i) = l.film.place_of(id) else { return };
                // Its middle, among those of the others as if it was not there.
                let middle = l.film.start(i) as f32 + l.film.all[i].long as f32 / 2.0 + p.dx * by;
                let (mut from, mut to) = (0.0, 0);
                for s in l.film.all.iter().filter(|s| s.frame != id) {
                    to += usize::from(from + s.long as f32 / 2.0 < middle);
                    from += s.long as f32
                }
                let mut s = l.film.clone();
                s.shift(i, to);
                l.cut = Some(s)
            }
            Act::Up => end(l, &mut t.edit.doc, page),
            _ => {}
        },
        Msg::End(id, p, by) => match p.act {
            Act::Down => {
                l.grip = Some(Grip::Scene(id));
                l.stop()
            }
            Act::Drag if l.cut.is_some() || p.dx.abs() > SLACK => {
                let mut s = l.film.clone();
                let Some(i) = s.place_of(id) else { return };
                s.all[i].long = (timeline::dragged(s.all[i].long as f32, p, by) as u32).clamp(SHORTEST, LONGEST);
                l.cut = Some(s)
            }
            Act::Up => end(l, &mut t.edit.doc, page),
            _ => {}
        },
        Msg::Way(id) => {
            let Some(i) = l.film.place_of(id) else { return };
            t.edit.pick([]);
            l.go(l.film.start(i) as f32);
            l.grip = Some(Grip::Way(id));
            k.design.prototype = true
        }
        Msg::How(how) => {
            let Some(i) = change(l, &mut t.edit.doc, page, |x| x.how = how) else { return };
            show(l, i, cx.time())
        }
        Msg::Toward(way) => {
            let Some(i) = change(l, &mut t.edit.doc, page, |x| x.way = way) else { return };
            show(l, i, cx.time())
        }
        Msg::Long(e) => {
            let Some(was) = way(l).map(|i| l.film.all[i].into.long as f32) else { return };
            let (to, last) = match e {
                Edit::Typing(_) => return,
                Edit::Done(s) => match s.trim().parse::<f32>() {
                    Ok(v) if v.is_finite() => (v, true),
                    _ => return,
                },
                Edit::Step(by) => (was + 10.0 * by, true),
                Edit::Scrub(by, last) => (was + 10.0 * by.round(), last),
            };
            let to = to.clamp(0.0, SLOWEST as f32).round() as u32;
            if last {
                change(l, &mut t.edit.doc, page, |x| x.long = to);
            } else if let Some(i) = way(l) {
                let mut s = l.film.clone();
                s.all[i].into.long = to;
                l.cut = Some(s)
            }
        }
        Msg::Remove(id) => {
            l.grip = Some(Grip::Scene(id));
            delete(l, &mut t.edit.doc, page);
        }
    }
}
/// The place of the scene whose way is chosen.
fn way(l: &Line) -> Option<usize> {
    let Some(Grip::Way(id)) = l.grip else { return None };
    l.film.place_of(id)
}
fn change(l: &mut Line, d: &mut Doc, page: usize, f: impl FnOnce(&mut Into)) -> Option<usize> {
    let i = way(l)?;
    let mut s = l.film.clone();
    f(&mut s.all[i].into);
    keep(l, d, page, s);
    Some(i)
}
/// A gesture ends.
fn end(l: &mut Line, d: &mut Doc, page: usize) {
    if let Some(s) = l.cut.take() {
        keep(l, d, page, s)
    }
}
