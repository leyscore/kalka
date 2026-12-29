// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pins of the comments: a drop on the canvas whose point is where the comment is. In the preview they
//! are on the layers as it shows them, which move and scroll.
use super::{Card, Msg, NEW, update};
use crate::bell::{self, Pill, Tone};
use crate::{Kalka, Tab, t};
use kalka_ui::{Sign, Ui, Act, Button, Cursor, Cx, Painter, Pointer, Rect, theme::*, txt};
use kalka_film::Show;
use kalka_notes::{Anchor, Thread};
use std::collections::HashMap;

const SIDE: f32 = 16.0;
/// Pointed at, open, or being written.
const WIDE: f32 = 28.0;
/// A press that moved less than this opens the pin rather than moves it.
const STILL: f32 = 3.0;

/// How a pin is drawn as it comes, grows under the pointer or is resolved.
#[derive(Clone, Copy)]
pub(super) struct Pose {
    side: f32,
    alpha: f32,
    /// How far above its place it still is.
    up: f32,
    /// How much of its tick is drawn, once it is resolved.
    tick: Option<f32>,
}

/// Before the canvas is drawn: where each pin is on its way.
pub(super) fn pose(k: &Kalka, ui: &mut Ui<crate::Msg>, spot: Rect) {
    let mut all = HashMap::new();
    for (t, _) in pins(k) {
        // The one just written was there while it was.
        let key = ("pin", &t.id);
        let v = if is_open(k, t) { ui.ease(key, 1.0, 0.32) } else { ui.comes(key, 0.32) };
        let side = ui.ease(("pin side", &t.id), side_of(k, t), 0.18);
        let mut p = Pose { side: side * (0.4 + 0.6 * v), alpha: v, up: 10.0 * (1.0 - v), tick: None };
        if t.resolved && !is_open(k, t) {
            let Some(past) = super::settling(k, ui, &t.id) else { continue };
            // It turns green, is ticked, then goes back into its point.
            let left = ((super::SETTLES - past) / 0.22).min(1.0);
            p = Pose { side: WIDE * left, alpha: left, up: 0.0, tick: Some((past - 0.06) / 0.4) }
        }
        all.insert(t.id.clone(), p);
    }
    if matches!(k.people.card, Some(Card::Draft(_))) {
        let v = ui.comes("pin draft", 0.32);
        all.insert(String::new(), Pose { side: WIDE * (0.4 + 0.6 * v), alpha: v, up: 10.0 * (1.0 - v), tick: None });
    }
    *k.people.poses.borrow_mut() = all;
    let on = k.people.placing && k.people.card.is_none();
    let a = bell::enters(ui, "placing", on);
    if on || a > 0.01 {
        let drawn = ui.comes("placing-mark", 0.8);
        // Those are places of the window, and it is drawn in the canvas.
        let (mid, top, room) = bell::place(k, ui.window());
        let (mid, top) = (mid - spot.x, top - spot.y + bell::under(k, ui, "placing", &[bell::now(k)]));
        let words = t("Click a layer or a spot to comment");
        bell::pill(ui, (mid, top, room), Pill { key: "placing", words, tone: Tone::Hint, a, drawn, turn: 0, act: None, close: on.then_some(super::msg(Msg::Place)) }).on_pointer(|_| None);
    }
}

/// A pin being moved, and how far.
#[derive(Clone, Debug)]
pub(super) struct Pulled {
    id: String,
    by: (f32, f32),
}

impl Tab {
    /// Where a comment left at a point of the canvas is pinned: to the layer under it, or to the page.
    pub(super) fn anchor_at(&mut self, x: f32, y: f32) -> Option<Anchor> {
        let page = self.edit.doc.pages()[self.edit.page].id.clone();
        self.with_sight(|e, c| {
            let on = e.layer_at(c, x, y, true).and_then(|l| Some((l, c.rect_of(&e.doc, l)?)));
            match on {
                Some((l, r)) => Anchor { page, layer: e.doc.lasting_id(l), x: x - r.x, y: y - r.y },
                None => Anchor { page, layer: String::new(), x, y },
            }
        })
    }
    /// The top right corner of the layer picked.
    pub(super) fn corner_of_picked(&mut self) -> Option<Anchor> {
        let page = self.edit.doc.pages()[self.edit.page].id.clone();
        self.with_sight(|e, c| {
            let l = e.one()?;
            let r = c.rect_of(&e.doc, l)?;
            Some(Anchor { page, layer: e.doc.lasting_id(l), x: r.w, y: 0.0 })
        })?
    }
    /// Where that is on the canvas. `None` on another page, or once its layer is gone.
    pub(crate) fn place_of(&self, at: &Anchor) -> Option<(f32, f32)> {
        let e = &self.edit;
        if at.page != e.doc.pages()[e.page].id {
            return None;
        }
        if at.layer.is_empty() {
            return Some((at.x, at.y));
        }
        let r = self.canvas.as_ref()?.rect_of(&e.doc, e.doc.by_kalka_id(&at.layer)?)?;
        Some((r.x + at.x, r.y + at.y))
    }
}

/// Where a pin is in the view.
pub(super) fn spot(k: &Kalka, at: &Anchor) -> Option<(f32, f32)> {
    if let Some(s) = k.playing() {
        return played(k.now(), s, at);
    }
    let (x, y) = k.now().place_of(at)?;
    Some(k.now().edit.camera.to_view(x, y))
}
/// Where a pin is in the preview. `None` when its layer is on no screen shown, or scrolled out of sight.
fn played(t: &Tab, s: &Show, at: &Anchor) -> Option<(f32, f32)> {
    let d = &t.edit.doc;
    if at.page != d.pages()[s.page()].id {
        return None;
    }
    let (on, x, y) = if at.layer.is_empty() {
        // Left on the page: on the screen that is there.
        let c = t.canvas.as_ref()?;
        s.shown().rev().find_map(|f| c.rect_of(d, f).filter(|r| r.holds(at.x, at.y)).map(|r| (f, at.x - r.x, at.y - r.y)))?
    } else {
        (d.by_kalka_id(&at.layer)?, at.x, at.y)
    };
    let (whole, seen) = s.rect_of(on)?;
    let zoom = s.stage().zoom;
    let p = (whole.x + x * zoom, whole.y + y * zoom);
    // One beside its layer stays as long as all of the layer is seen.
    let cut = seen.w < whole.w - 0.5 || seen.h < whole.h - 0.5;
    (!cut || seen.grown(1.0).holds(p.0, p.1)).then_some(p)
}
/// What a comment left there would be pinned to.
fn anchor(k: &mut Kalka, x: f32, y: f32) -> Option<Anchor> {
    let Some(s) = k.playing() else {
        let (x, y) = k.now().edit.camera.to_canvas(x, y);
        return k.now_mut().anchor_at(x, y);
    };
    let (on, zoom, page) = (s.hit(x, y)?, s.stage().zoom, s.page());
    let (r, _) = s.rect_of(on)?;
    let d = &mut k.now_mut().edit.doc;
    Some(Anchor { page: d.pages()[page].id.clone(), layer: d.lasting_id(on), x: (x - r.x) / zoom, y: (y - r.y) / zoom })
}
fn drop_at((x, y): (f32, f32), side: f32) -> Rect {
    Rect::new(x, y - side, side, side)
}
fn shows(k: &Kalka) -> bool {
    !k.people.hidden && !k.bare
}
fn is_open(k: &Kalka, t: &Thread) -> bool {
    k.people.open().is_some_and(|o| o.id == t.id)
}
/// Each pin shown and where, the open one last: it is over the others.
fn pins(k: &Kalka) -> Vec<(&Thread, (f32, f32))> {
    if !shows(k) {
        return vec![];
    }
    let shown = |t: &&Thread| t.is_talk() && (!t.resolved || is_open(k, t) || k.people.settled.as_ref().is_some_and(|s| s.0 == t.id));
    let pulled = |t: &Thread| k.people.pulled.as_ref().filter(|p| p.id == t.id).map_or((0.0, 0.0), |p| p.by);
    let mut all: Vec<_> = k.people.threads.iter().filter(shown).filter_map(|t| spot(k, &t.at).map(|p| (t, (p.0 + pulled(t).0, p.1 + pulled(t).1)))).collect();
    all.sort_by_key(|(t, _)| is_open(k, t));
    all
}
fn side_of(k: &Kalka, t: &Thread) -> f32 {
    if is_open(k, t) || k.people.hot.as_ref() == Some(&t.id) { WIDE } else { SIDE }
}
fn under(k: &Kalka, x: f32, y: f32) -> Option<String> {
    let on = pins(k).into_iter().rev().find(|(t, p)| (!t.resolved || is_open(k, t)) && drop_at(*p, side_of(k, t)).holds(x, y));
    on.map(|(t, _)| t.id.clone())
}

pub fn cursor(k: &Kalka, x: f32, y: f32) -> Option<Cursor> {
    if under(k, x, y).is_some() {
        return Some(Cursor::Hand);
    }
    k.people.placing.then_some(Cursor::Cross)
}

/// What the pointer does to the comments. `false` when it is for the rest of the canvas.
pub fn pointer(k: &mut Kalka, p: &Pointer, cx: &mut Cx) -> bool {
    match p.act {
        Act::Down if p.button == Button::Left => {
            if let Some(id) = under(k, p.x, p.y) {
                k.people.pulled = Some(Pulled { id, by: (0.0, 0.0) });
                return true;
            }
            if k.people.placing {
                if let Some(at) = anchor(k, p.x, p.y) {
                    k.start_comment(at)
                }
                return true;
            }
            // Beside the card: it goes, but for the words typed in it.
            if k.people.typed.trim().is_empty() {
                k.people.show(None)
            }
            false
        }
        Act::Drag => {
            let Some(pin) = &mut k.people.pulled else { return k.people.placing };
            pin.by = (p.dx, p.dy);
            true
        }
        Act::Up => {
            let Some(Pulled { id, by }) = k.people.pulled.take() else { return k.people.placing };
            if by.0.hypot(by.1) <= STILL {
                update(k, Msg::Open(id), cx);
                return true;
            }
            let Some((x, y)) = k.people.thread(&id).and_then(|t| spot(k, &t.at)) else { return true };
            if let Some(at) = anchor(k, x + by.0, y + by.1) {
                k.change_thread(&id, |t| t.at = at)
            }
            true
        }
        Act::Hover => {
            k.people.hot = under(k, p.x, p.y);
            if k.people.hot.is_some() {
                k.now_mut().edit.hover = None
            }
            k.people.hot.is_some()
        }
        Act::Leave => {
            k.people.hot = None;
            false
        }
        _ => false,
    }
}

pub fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    if k.playing().is_none() {
        super::handoff::paint(k, p, r);
        super::presence::paint(k, p, r)
    }
    for (th, at) in pins(k) {
        let Some(&Pose { side, alpha, up, tick }) = k.people.poses.borrow().get(&th.id) else { continue };
        let b = drop_at(at, side).moved(r.x, r.y - up);
        if !b.grown(WIDE).touches(&r) {
            continue;
        }
        drop(p, b, if tick.is_some() { Sign::Done.ground() } else { ACCENT }, alpha);
        if let Some(part) = tick {
            p.sign(Sign::Done, b.grown(-side * 0.1), alpha, part);
            continue;
        }
        // Whose it is, once there is room for it.
        let seen = ((side - WIDE) / 5.0 + 1.0).clamp(0.0, 1.0) * alpha;
        if seen > 0.0 {
            if th.agent.is_some() {
                crate::person::paint_creature(p, b.grown((18.0 - side) / 2.0), crate::agent::panel::FACE, Ink::WHITE.fade(seen))
            } else {
                let first = th.messages[0].by.name.trim().chars().next().map_or("?".into(), |c| c.to_uppercase().to_string());
                let words = txt(13.0).semibold().color(Ink::WHITE.fade(seen)).line(side);
                let w = p.width(&first, words);
                p.words(&first, words, b.x + (side - w) / 2.0, b.y);
            }
        }
        if k.is_unread(th) {
            let dot = Rect::new(b.right() - 6.0, b.y - 2.0, 8.0, 8.0);
            p.round(dot, 4.0, Ink::WHITE.fade(alpha));
            p.round(dot.grown(-1.0), 3.0, NEW.fade(alpha))
        }
    }
    if let Some(Card::Draft(at)) = &k.people.card
        && shows(k)
        && let Some(at) = spot(k, at)
        && let Some(d) = k.people.poses.borrow().get("")
    {
        drop(p, drop_at(at, d.side).moved(r.x, r.y - d.up), ACCENT, d.alpha)
    }
}

fn drop(p: &mut Painter, b: Rect, ink: Ink, alpha: f32) {
    let half = b.w / 2.0;
    p.scene.shadow(b.moved(0.0, 2.0), half, 6.0, Ink::BLACK.fade(0.25 * alpha).of(p.light));
    p.scene.rounded(b, [half, half, half, 0.0], ink.fade(alpha).of(p.light), 2.0, Ink::WHITE.fade(alpha).of(p.light))
}
