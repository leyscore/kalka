// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the canvas shows for developers: kept measures, notes beside their layers, where frames stand.
use super::pins::css_of;
use super::{CHANGED, DONE, MEASURE, Msg, READY, is_note, msg};
use crate::words::say;
use crate::{Kalka, t};
use kalka_notes::Status;
use kalka_style::value;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Float, Painter, Sign, Rect, Ui, bx, txt};

const BADGE: f32 = 20.0;
/// The words of a note on the canvas.
const WIDEST: f32 = 208.0;

pub fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let tab = k.now();
    let (e, Some(c)) = (&tab.edit, &tab.canvas) else { return };
    if k.bare {
        return;
    }
    let page = &e.doc.pages()[e.page].id;
    let seen = |(x, y): (f32, f32)| {
        let (x, y) = e.camera.to_view(x, y);
        ((r.x + x).round(), (r.y + y).round())
    };
    let come = k.people.hand.comes.borrow();
    let here = |id: &str| come.get(id).copied().unwrap_or(1.0);
    for th in k.people.threads.iter().filter(|t| !k.people.hand.hidden && t.measure.is_some() && t.at.page == *page) {
        let Some(s) = super::span_of(k.now(), th) else { continue };
        let (a, b) = (seen(s.from), seen(s.to));
        // It is drawn from one end to the other.
        let v = here(&th.id);
        let b = (a.0 + (b.0 - a.0) * v, a.1 + (b.1 - a.1) * v);
        p.line(a, b, 1.0, MEASURE);
        let across = a.1 == b.1;
        for (x, y) in [a, b] {
            let (dx, dy) = if across { (0.0, 4.0) } else { (4.0, 0.0) };
            p.line((x - dx, y - dy), (x + dx, y + dy), 1.0, MEASURE)
        }
        let (words, style) = (value::show(s.far, 2), txt(11.0).medium().color(Ink::WHITE).line(16.0));
        let w = p.width(&words, style) + 8.0;
        let at = Rect::new(((a.0 + b.0 - w) / 2.0).round(), ((a.1 + b.1) / 2.0).round() - 8.0, w, 16.0);
        p.round(at, 4.0, MEASURE);
        p.words(&words, style, at.x + 4.0, at.y);
    }
    for v in kalka_notes::reviews(&e.doc) {
        let Some(id) = e.doc.by_kalka_id(&v.layer).filter(|i| e.doc.page_of(*i) == Some(e.page)) else { continue };
        let Some(b) = c.rect_of(&e.doc, id).map(|b| e.camera.rect_to_view(b).moved(r.x, r.y)) else { continue };
        if !b.grown(BADGE * 2.0).touches(&r) {
            continue;
        }
        let (sign, bg, words) = match v.status {
            Status::Ready => (Sign::Done, READY, say("Ready for dev: {0}", &[&v.by])),
            Status::Completed => (Sign::Done, DONE, say("Completed: {0}", &[&v.by])),
            Status::Changed => (Sign::Asks, CHANGED, t("Changed, needs review").into()),
        };
        let style = txt(12.0).medium().color(Ink::WHITE).line(BADGE);
        let w = p.width(&words, style) + 32.0;
        // The name of the frame is on the same line: over a small one there is only the sign.
        let name = p.width(&e.doc.layer_name(id), txt(12.0)) + 12.0;
        let whole = b.w >= w + name;
        // The disc comes, then unrolls over its words.
        let v = here(&v.layer);
        let part = ((v - 0.4) / 0.6).clamp(0.0, 1.0);
        let w = if whole { BADGE + (w - BADGE) * part } else { BADGE };
        let at = Rect::new((b.right() - w).round(), (b.y - BADGE - 4.0).round(), w, BADGE);
        let small = at.grown(-BADGE / 2.0 * (1.0 - (v / 0.4).min(1.0)) * 0.6);
        p.round(small, small.h / 2.0, bg.fade((v / 0.4).min(1.0)));
        p.sign(sign, Rect::new(at.x + if whole { 3.0 * part } else { 0.0 }, at.y, BADGE, BADGE), 1.0, part);
        if whole {
            p.scene.push_clip(at);
            p.words(&words, style.color(Ink::WHITE.fade(part)), at.x + 23.0, at.y);
            p.scene.pop_clip()
        }
    }
}

/// Before the canvas is drawn: what is new on it is on its way.
fn come(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let mut all = k.people.hand.comes.borrow_mut();
    all.clear();
    for t in k.people.threads.iter().filter(|t| t.measure.is_some()) {
        all.insert(t.id.clone(), ui.comes(("measure", &t.id), 0.32));
    }
    for v in kalka_notes::reviews(&k.now().edit.doc) {
        // Another status is another badge.
        all.insert(v.layer.clone(), ui.comes(("stand", &v.layer, v.status as u8), 0.6));
    }
}

/// What is around the words of a note.
const SIDES: f32 = 5.0 + 3.0 + 7.0 + 8.0;
fn said() -> kalka_ui::Txt {
    txt(12.0).line(17.0)
}
fn code() -> kalka_ui::Txt {
    txt(11.0).mono()
}
/// What a note shows, and how wide that is.
struct Said<'a> {
    words: &'a str,
    ink: Ink,
    pins: Vec<(&'a str, String)>,
    wide: f32,
}
impl<'a> Said<'a> {
    fn of(k: &'a Kalka, ui: &mut Ui<crate::Msg>, id: kalka_doc::Id, th: &'a kalka_notes::Thread) -> Option<Said<'a>> {
        let n = th.note.as_ref()?;
        let words = th.messages[0].text.trim();
        let words = if words.is_empty() && n.pins.is_empty() { t("Annotation") } else { words };
        let pins: Vec<(&str, String)> = n.pins.iter().map(|p| (css_of(p), super::pins::pin_value(k.now(), id, p))).collect();
        // As wide as its longest line.
        let lines = words.lines().map(|l| ui.width(l, said())).fold(0.0, f32::max);
        let wide = pins.iter().map(|p| ui.width(p.0, code()) + ui.width(&p.1, code()) + 8.0).fold(lines, f32::max);
        Some(Said { words, ink: k.category(&n.category).1.unwrap_or(INK_MUTED), pins, wide: wide.min(WIDEST).ceil() + 1.0 })
    }
}

/// The notes of each layer, one under the other beside its top right corner.
pub fn view(k: &Kalka, ui: &mut Ui<crate::Msg>, spot: Rect) {
    come(k, ui);
    let tab = k.now();
    let (e, Some(c)) = (&tab.edit, &tab.canvas) else { return };
    if k.people.hand.hidden || k.bare {
        return;
    }
    let sight = tab.panes.sight(spot);
    let page = &e.doc.pages()[e.page].id;
    let mut done: Vec<&str> = vec![];
    for first in k.people.threads.iter().filter(|t| is_note(t) && t.at.page == *page) {
        let layer = first.at.layer.as_str();
        if done.contains(&layer) {
            continue;
        }
        done.push(layer);
        let Some(id) = e.doc.by_kalka_id(layer) else { continue };
        let Some(b) = c.rect_of(&e.doc, id) else { continue };
        let (x, y) = e.camera.to_view(b.right(), b.y);
        let (x, y) = (x + 8.0, y);
        // As long as the right side of the layer is there.
        if x < 0.0 || y < 0.0 || x > sight.w + 8.0 || y > sight.h - 24.0 {
            continue;
        }
        // Those of a layer near the edge of the canvas come back over it: cut, no one could read them.
        let notes: Vec<_> = k.told_on(id, true).into_iter().filter_map(|th| Some((th, Said::of(k, ui, id, th)?))).collect();
        let most = notes.iter().map(|n| n.1.wide + SIDES).fold(0.0, f32::max);
        let x = x.min(sight.w - most - 8.0).max(8.0);
        let at = Float::At((sight.x - spot.x + x).round(), (sight.y - spot.y + y).round());
        ui.col(("notes", layer), bx().gap(4.0).float(at), |ui| {
            for (th, Said { words, ink, pins, wide }) in &notes {
                ui.row(&th.id, bx().round(6.0).bg(PANEL).border(EDGE).shadow(2.0, 8.0, 0.25).pads(5.0, 5.0, 8.0, 5.0).gap(7.0).enter(Enter::Pop), |ui| {
                    ui.rect("side", bx().w(3.0).fill_h().round(1.5).bg(*ink));
                    ui.col("in", bx().w(*wide), |ui| {
                        if !words.is_empty() {
                            ui.text(*words, said().wrap().lines(3).fill());
                        }
                        for (css, now) in pins {
                            ui.row(css, bx().fill_w().h(18.0).mid().gap(8.0), |ui| {
                                ui.text(*css, code().color(INK_MUTED));
                                ui.text(now.as_str(), code().fill());
                            });
                        }
                    });
                })
                .on_click(msg(Msg::Show(th.id.clone())));
            }
        });
    }
}
