// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Spots of the canvas the person shows to the agent: "put the button here". Each has its number, on the canvas
//! and over the field, and goes with the next message as the layer it is on and where in it.
use super::chat;
use crate::files::Files;
use crate::{Kalka, t};
use kalka_canvas::Canvas;
use kalka_doc::{Doc, Id};
use kalka_edit::Tool;
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Cx, Icon, Ink, Key, Mods, Painter, Pointer, Rect, Ui, bx, txt};
use std::fmt::Write;
use std::sync::{Arc, Weak};

/// More of them on one message are no longer told apart.
const MOST: usize = 9;
/// The mark, whose corner below on the left is the spot.
const SIDE: f32 = 24.0;

struct Spot {
    files: Weak<Files>,
    /// The body of its page, and the layer it is on; the spot is counted from the corner of the layer, or on the page.
    page: Id,
    on: Option<Id>,
    x: f32,
    y: f32,
}
#[derive(Default)]
pub(crate) struct State {
    all: Vec<Spot>,
    /// The next press on the canvas is a spot.
    placing: bool,
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// Waits for a press on the canvas, or no longer.
    Begin,
    Remove(usize),
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(chat::Msg::Point(m))
}

pub(super) fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Begin => {
            if !k.agents.point.placing {
                cx.blur()
            }
            begin(k)
        }
        Msg::Remove(n) => {
            let Some(at) = here(k).nth(n).map(|s| s.0) else { return };
            k.agents.point.all.remove(at);
        }
    }
}
/// The chat is there to write in, and the canvas waits for a press; done again, it no longer does.
pub(crate) fn begin(k: &mut Kalka) {
    let on = !k.agents.point.placing && here(k).count() < MOST;
    k.agents.point.placing = on;
    if on {
        k.people.placing = false;
        k.now_mut().edit.tool = Tool::Move;
        if k.panel != Some(crate::Panel::Agent) {
            super::ask(k)
        }
    }
}

/// Those of the document on screen whose layer is still there, with their place in the list.
fn here(k: &Kalka) -> impl Iterator<Item = (usize, &Spot)> {
    let t = k.now();
    let files = Arc::as_ptr(&t.files);
    k.agents.point.all.iter().enumerate().filter(move |(_, s)| std::ptr::eq(s.files.as_ptr(), files) && t.edit.doc.page_of(s.on.unwrap_or(s.page)).is_some())
}

/// What the pointer does while a spot is waited for. `false` when it is for the rest of the canvas.
pub(crate) fn pointer(k: &mut Kalka, p: &Pointer) -> bool {
    if !k.agents.point.placing {
        return false;
    }
    match p.act {
        Act::Down if p.button == Button::Left => {
            put(k, p.x, p.y);
            // With Shift, another one follows.
            if !p.mods.shift || here(k).count() >= MOST {
                k.agents.point.placing = false;
                super::ask(k)
            }
            true
        }
        // What would be shown to the agent is outlined.
        Act::Hover => {
            k.now_mut().with_sight(|e, c| {
                let (x, y) = e.camera.to_canvas(p.x, p.y);
                e.hover = e.layer_at(c, x, y, true)
            });
            true
        }
        Act::Drag | Act::Up => true,
        _ => false,
    }
}
fn put(k: &mut Kalka, x: f32, y: f32) {
    let t = k.now_mut();
    let (files, page) = (Arc::downgrade(&t.files), t.edit.body());
    let spot = t.with_sight(|e, c| {
        let (x, y) = e.camera.to_canvas(x, y);
        e.hover = None;
        match e.layer_at(c, x, y, true).and_then(|l| Some((l, c.rect_of(&e.doc, l)?))) {
            Some((l, r)) => Spot { files, page, on: Some(l), x: x - r.x, y: y - r.y },
            None => Spot { files, page, on: None, x, y },
        }
    });
    k.agents.point.all.extend(spot)
}
/// Esc gives the canvas back.
pub(crate) fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    key == Key::Esc && mods == Mods::NONE && std::mem::take(&mut k.agents.point.placing)
}
/// Before each frame: a tool that is taken ends it, and closed documents take their spots with them.
pub(super) fn follow(k: &mut Kalka) {
    let other = k.tabs.get(k.tab).is_none_or(|t| t.edit.tool != Tool::Move);
    let gone = other || k.people.placing || k.panel != Some(crate::Panel::Agent) || !k.has_ai();
    let s = &mut k.agents.point;
    s.placing &= !gone;
    s.all.retain(|s| s.files.strong_count() > 0)
}
pub(crate) fn is_placing(k: &Kalka) -> bool {
    k.agents.point.placing
}

/// Takes the spots of the document on screen, in the words of the model; empty without any.
pub(super) fn taken(k: &mut Kalka) -> String {
    let t = k.now();
    let mut s = String::new();
    for (n, (_, spot)) in here(k).enumerate() {
        if n == 0 {
            s.push_str("The person marked spots on the canvas for this message. “Here”, “there” or a number means one of them:")
        }
        write!(s, "\n{}. {}", n + 1, told(&t.edit.doc, t.canvas.as_ref(), spot)).ok();
    }
    let files = Arc::as_ptr(&t.files);
    k.agents.point.all.retain(|s| !std::ptr::eq(s.files.as_ptr(), files));
    s
}
fn told(d: &Doc, c: Option<&Canvas>, s: &Spot) -> String {
    let Some(on) = s.on else {
        return format!("On the empty canvas, at x {:.0}, y {:.0}.", s.x, s.y);
    };
    let name = |l: Id| format!("{:?} (id {})", d.layer_name(l), kalka_agent::id_of(d, l));
    let mut w = format!("On {}", name(on));
    let Some((c, r)) = c.and_then(|c| Some((c, c.rect_of(d, on)?))) else { return w + "." };
    write!(w, ", {:.0} px from its left and {:.0} px from its top; it is {:.0} × {:.0}", s.x, s.y, r.w, r.h).ok();
    if let Some(a) = d.artboard_of(on).filter(|a| *a != on) {
        write!(w, ", in the frame {}", name(a)).ok();
    }
    // In a layer that holds others, what comes before and after says where a new one goes.
    let (x, y) = (r.x + s.x, r.y + s.y);
    let all: Vec<(Id, Rect)> = d.layers(on).filter_map(|l| Some((l, c.rect_of(d, l)?))).filter(|l| !l.1.is_empty()).collect();
    let last = |f: &dyn Fn(&Rect) -> bool| all.iter().rev().find(|l| f(&l.1)).map(|l| l.0);
    let next = |f: &dyn Fn(&Rect) -> bool| all.iter().find(|l| f(&l.1)).map(|l| l.0);
    let level = |b: &Rect| b.y <= y && y <= b.bottom();
    let (before, after) = if all.iter().any(|l| level(&l.1)) { (last(&|b| level(b) && b.right() <= x), next(&|b| level(b) && b.x >= x)) } else { (last(&|b| b.bottom() <= y), next(&|b| b.y >= y)) };
    for (l, word) in [(before, "after"), (after, "before")] {
        if let Some(l) = l {
            write!(w, ", {word} {}", name(l)).ok();
        }
    }
    w + "."
}

/// The spots that go with the message, over the field.
pub(super) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    if here(k).next().is_none() {
        return;
    }
    ui.row("spots", bx().fill_w().gap(6.0).wrap(6.0).pads(12.0, 10.0, 12.0, 0.0), |ui| {
        for (n, (_, s)) in here(k).enumerate() {
            let name = s.on.map_or_else(|| t("Canvas").to_string(), |l| k.now().edit.doc.layer_name(l).chars().take(18).collect());
            ui.row(n, bx().h(24.0).mid().gap(6.0).pads(4.0, 0.0, 4.0, 0.0).round(12.0).bg(PILL), |ui| {
                ui.row("number", bx().size(16.0, 16.0).center().round(8.0).bg(ACCENT), |ui| {
                    ui.text((n + 1).to_string(), txt(10.0).semibold().color(Ink::WHITE));
                });
                ui.text(name, txt(12.0));
                ui.row("off", bx().size(16.0, 16.0).center().round(8.0).hover(FIELD_HOVER), |ui| {
                    ui.icon(Icon::Close, 10.0, INK_MUTED);
                })
                .on_click(msg(Msg::Remove(n)))
                .tip(t("Remove"), "");
            });
        }
    });
}
/// The marks, over all else of the agents. `r` is the view.
pub(super) fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let (Some(c), e) = (&k.now().canvas, &k.now().edit) else { return };
    for (n, (_, s)) in here(k).enumerate() {
        let from = match s.on {
            Some(l) => c.rect_of(&e.doc, l).filter(|_| e.doc.page_of(l) == Some(e.page)),
            None => Some(Rect::default()).filter(|_| s.page == e.body()),
        };
        let Some(from) = from else { continue };
        let (x, y) = e.camera.to_view(from.x + s.x, from.y + s.y);
        let b = Rect::new(r.x + x, r.y + y - SIDE, SIDE, SIDE);
        if !b.touches(&r) {
            continue;
        }
        let half = SIDE / 2.0;
        p.scene.shadow(b.moved(0.0, 2.0), half, 6.0, Ink::BLACK.fade(0.25).of(p.light));
        p.scene.rounded(b, [half, half, half, 0.0], ACCENT.of(p.light), 2.0, Ink::WHITE.of(p.light));
        let (words, look) = ((n + 1).to_string(), txt(12.0).semibold().color(Ink::WHITE).line(SIDE));
        let w = p.width(&words, look);
        p.words(&words, look, b.x + (SIDE - w) / 2.0, b.y);
    }
    if k.agents.point.placing {
        let (s, style) = (t("Click what you mean. Hold Shift to show several."), txt(13.0).color(INK).line(28.0));
        let w = p.width(s, style) + 24.0;
        let top = if k.has_rulers() { crate::stage::RULER } else { 0.0 } + 12.0;
        let b = Rect::new(r.x + (r.w - w) / 2.0, r.y + top, w, 28.0);
        p.scene.shadow(b.moved(0.0, 2.0), 14.0, 8.0, Ink::BLACK.fade(0.25).of(p.light));
        p.round(b, 14.0, PANEL);
        p.words(s, style, b.x + 12.0, b.y);
    }
}
