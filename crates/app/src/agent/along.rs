// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The view goes along with an agent: once to where it begins what the person just asked for, and with each
//! of its steps when the settings say so. The person who moves the view has it back.
use super::seen::{self, Who};
use crate::Kalka;
use crate::files::Files;
use kalka_canvas::Camera;
use kalka_doc::Id;
use kalka_ui::{Cx, Rect};

/// How long the view takes to be there, in seconds.
const LASTS: f64 = 0.26;
/// The room left around what the view goes to, in points.
const MARGIN: f32 = 80.0;
/// How far from the middle the work may be, as a part of half the view, before the view goes along.
const REACH: f32 = 0.6;

#[derive(Default)]
pub(crate) struct State {
    /// Where the view was left, and in which document.
    last: Option<(*const Files, Camera)>,
    /// From where, to where, and since when.
    flight: Option<(Camera, Camera, f64)>,
    /// The person moved the view while agents work: it stays theirs until these are done.
    left: bool,
    /// The conversation whose work is to be shown once it begins.
    awaits: Option<u64>,
    /// What it wrote, when it was over before the canvas could show where.
    wrote: Option<Id>,
}
impl State {
    /// The person asked for something in this conversation.
    pub fn await_work(&mut self, chat: u64) {
        (self.awaits, self.left, self.wrote) = (Some(chat), false, None)
    }
    /// The answer is over, and this is the last artboard it wrote in.
    pub fn ended(&mut self, chat: u64, wrote: Option<Id>) {
        if self.awaits == Some(chat) {
            (self.awaits, self.wrote) = (wrote.and(self.awaits), wrote)
        }
    }
}

/// Before a frame: where the canvas laid things out is known from the last one.
pub(crate) fn follow(k: &mut Kalka, cx: &mut Cx) {
    let goes = k.own.prefs.follow_agents;
    let calm = k.own.prefs.still_agents || k.settings.is_calm(&k.own.prefs);
    let at = seen::places(k);
    let begun = k.agents.along.awaits.and_then(|n| work_of(k, n));
    let s = &mut k.agents.along;
    let t = &mut k.tabs[k.tab];
    let here = std::sync::Arc::as_ptr(&t.files);
    let now = t.edit.camera;
    match s.last {
        Some((f, c)) if std::ptr::eq(f, here) => {
            if c != now {
                s.flight = None;
                // Looking closer is not leaving.
                if c.zoom == now.zoom {
                    (s.left, s.awaits) = (true, None)
                }
            }
        }
        _ => (s.flight, s.left) = (None, false),
    }
    s.last = Some((here, now));
    if at.is_empty() {
        s.left = false
    }
    // Shown whole while it is drawn, or held by the person.
    if t.placed.is_none_or(|c| c == now) || t.edit.is_busy() || t.edit.typing().is_some() {
        s.flight = None;
        return;
    }
    let view = t.edit.view;
    if s.flight.is_none()
        && let Some(to) = wanted(s, begun, &at, now, view, goes)
    {
        s.flight = Some((now, to, cx.time()))
    }
    let Some((from, to, since)) = s.flight else { return };
    let part = if calm { 1.0 } else { ((cx.time() - since) / LASTS).clamp(0.0, 1.0) as f32 };
    let next = if part >= 1.0 { to } else { between(from, to, view, part * part * (3.0 - 2.0 * part)) };
    if part >= 1.0 { s.flight = None } else { cx.again_in(0.0) }
    t.edit.camera = next;
    s.last = Some((here, next))
}

/// Where that conversation works, or what it wrote last: a design may come in one go.
fn work_of(k: &Kalka, chat: u64) -> Option<Rect> {
    let (c, t) = (k.agents.chats.iter().find(|c| c.number == chat)?, k.now());
    let canvas = t.canvas.as_ref().filter(|_| c.is_of(t))?;
    let last = c.worker.on.last().or(c.worker.wrote.last()).copied().or(k.agents.along.wrote)?;
    canvas.rect_of(&t.edit.doc, last)
}

fn wanted(s: &mut State, begun: Option<Rect>, at: &[(Who, Rect)], now: Camera, view: (f32, f32), goes: bool) -> Option<Camera> {
    if let Some(r) = begun {
        s.awaits = None;
        return shows(r, now, view);
    }
    let r = at.first().filter(|_| goes && !s.left)?.1;
    let (x, y) = now.to_view(r.x, r.y);
    let beyond = |at: f32, half: f32| (at - half - half * REACH).max(0.0) + (at - half + half * REACH).min(0.0);
    let (dx, dy) = (beyond(x, view.0 / 2.0), beyond(y, view.1 / 2.0));
    // Less than a point would never end.
    (dx.abs().max(dy.abs()) > 1.0).then(|| Camera { x: now.x + dx / now.zoom, y: now.y + dy / now.zoom, ..now })
}
/// A view that shows `r`, when this one does not. It never comes closer than the person chose. Of a tall page,
/// the top is what has to show.
fn shows(r: Rect, now: Camera, (w, h): (f32, f32)) -> Option<Camera> {
    let v = now.rect_to_view(r);
    if v.x >= 0.0 && v.y >= 0.0 && v.right() <= w && v.y + v.h.min(h / 2.0) <= h {
        return None;
    }
    let zoom = now.zoom.min((w - 2.0 * MARGIN) / r.w.max(1.0)).max(Camera::MIN);
    let tall = r.h.min((h - 2.0 * MARGIN) / zoom);
    Some(Camera { x: r.x + r.w / 2.0 - w / 2.0 / zoom, y: r.y + tall / 2.0 - h / 2.0 / zoom, zoom })
}
/// On the way from one view to the other: the middle goes straight, and the zoom grows by the same ratio.
fn between(a: Camera, b: Camera, (w, h): (f32, f32), part: f32) -> Camera {
    let middle = |c: Camera| (c.x + w / 2.0 / c.zoom, c.y + h / 2.0 / c.zoom);
    let ((ax, ay), (bx, by)) = (middle(a), middle(b));
    let zoom = a.zoom * (b.zoom / a.zoom).powf(part);
    Camera { x: ax + (bx - ax) * part - w / 2.0 / zoom, y: ay + (by - ay) * part - h / 2.0 / zoom, zoom }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIEW: (f32, f32) = (1000.0, 800.0);
    const FAR: Rect = Rect { x: 5000.0, y: 100.0, w: 1440.0, h: 4000.0 };

    #[test]
    fn it_goes_to_what_was_asked_only_out_of_sight() {
        let now = Camera::default();
        assert_eq!(shows(Rect::new(10.0, 10.0, 300.0, 3000.0), now, VIEW), None);
        let to = shows(FAR, now, VIEW).unwrap();
        let v = to.rect_to_view(FAR);
        assert!(v.x >= MARGIN - 1.0 && v.right() <= 1000.0 - MARGIN + 1.0 && (v.y - MARGIN).abs() < 1.0, "{v:?}");
        // Never closer than it was.
        assert_eq!(shows(Rect::new(5000.0, 0.0, 10.0, 10.0), now, VIEW).unwrap().zoom, 1.0)
    }
    #[test]
    fn it_goes_along_by_steps_and_stops_there() {
        let mut s = State::default();
        let now = Camera::default();
        let one = |x: f32| [((true, 1), Rect::new(x, 400.0, 10.0, 10.0))];
        assert_eq!(wanted(&mut s, None, &one(5000.0), now, VIEW, false), None);
        assert_eq!(wanted(&mut s, None, &one(700.0), now, VIEW, true), None);
        let to = wanted(&mut s, None, &one(5000.0), now, VIEW, true).unwrap();
        assert_eq!((to.x, to.y), (4200.0, 0.0));
        assert_eq!(wanted(&mut s, None, &one(5000.0), to, VIEW, true), None);
        s.left = true;
        assert_eq!(wanted(&mut s, None, &one(5000.0), now, VIEW, true), None)
    }
    #[test]
    fn the_way_begins_and_ends_where_it_should() {
        let (a, b) = (Camera { x: 0.0, y: 0.0, zoom: 1.0 }, Camera { x: 300.0, y: 50.0, zoom: 0.25 });
        let near = |a: Camera, b: Camera| (a.x - b.x).abs() < 0.01 && (a.y - b.y).abs() < 0.01 && (a.zoom - b.zoom).abs() < 1e-4;
        assert!(near(between(a, b, VIEW, 0.0), a) && near(between(a, b, VIEW, 1.0), b));
        assert!((between(a, b, VIEW, 0.5).zoom - 0.5).abs() < 1e-4)
    }
}
