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
pub(crate) struct State(RefCell<HashMap<Who, (f32, f32, f64)>>);

impl State {
    pub fn all(&self) -> Vec<(f32, f32)> {
        self.0.borrow().values().map(|p| (p.0, p.1)).collect()
    }
}

/// How soon it is there, in seconds, and how near is there.
const GLIDE: f64 = 0.12;
const THERE: f32 = 0.5;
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
        let at = match all.get(&m.who) {
            Some(&(x, y, then)) if !still => {
                let part = 1.0 - (-(now - then).max(0.0) / GLIDE).exp() as f32;
                let next = (x + (to.0 - x) * part, y + (to.1 - y) * part);
                if (next.0 - to.0).abs().max((next.1 - to.1).abs()) * e.camera.zoom < THERE { to } else { next }
            }
            _ => to,
        };
        moves |= at != to;
        kept.insert(m.who, (at.0, at.1, now));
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
        let Some(&(x, y, _)) = spots.get(&m.who) else { continue };
        let v = to(Rect::new(x, y, 0.0, 0.0));
        if r.holds(v.x, v.y) {
            // White words are read on the deeper of its two colours.
            pointer(p, v.x, v.y, m.name, Ink { dark: m.color.light, ..m.color }, &m.worker.doing)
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
    let color = deep.of(p.light);
    p.text.drawing(p.scene, ARROW, Rect::new(x, y, 14.0, 14.0), color, |side| kalka_ui::filled("0 0 46 134 72 78 130 56", 140.0, side));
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
