// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The look of the arrow chosen, in one row beside it: its line, its colour, the way it goes.
use super::{ARROW, Placed, LABEL_H, Msg, Pt, can_turn, ink, picked, placed, way};
use crate::shell::{Pop, Spots};
use crate::{Kalka, t};
use kalka_notes::about::Shape;
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Edit, Float, Icon, Ink, Look, Painter, Rect, Ui, bx, sheet};

type U<'a> = Ui<'a, crate::Msg>;
const W: f32 = 226.0;
const H: f32 = 36.0;
/// From the line, and from the edges of the canvas.
const GAP: f32 = 16.0;
const EDGE_GAP: f32 = 12.0;
const RULER: f32 = 24.0;
/// How much further from its label it would rather be than over a screen, or over a point of its own line.
const OVER_SCREEN: f32 = 600.0;
const OVER_LINE: f32 = 150.0;
/// White words are read on each of them. The first is the colour of all arrows.
const INKS: [&str; 8] = ["", "#d92d20", "#a16207", "#15803d", "#0e7490", "#2f5bea", "#7c3aed", "#5f6068"];

fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Screens(m)
}

/// Where it hides the least; `None` when the arrow is out of sight or in the hand.
fn spot(k: &Kalka, window: (f32, f32)) -> Option<(super::Placed, Pt)> {
    let id = picked(k)?;
    if k.settings.is_open() || k.welcome.is_open() || k.playing().is_some() || k.bare || k.screens.held.as_ref().is_some_and(|h| h.moved) || !matches!(k.pop, None | Some(Pop::ArrowInk)) {
        return None;
    }
    let t = k.now();
    let mut all = placed(&t.edit.doc, t.canvas.as_ref()?, t.edit.page, &t.edit.camera, None);
    let a = all.iter().position(|p| p.arrow.id == id).map(|i| Placed { tight: false, ..all.swap_remove(i) })?;
    let others: Vec<Rect> = all.iter().filter_map(|p| p.label(super::wide(&p.arrow.label))).collect();
    let stage = Spots::of(k, window).stage;
    let sight = t.panes.sight(stage);
    let foot = crate::tool_bar::foot(k, stage);
    let least = EDGE_GAP + RULER;
    let seen = Rect::new(RULER, RULER, sight.w - RULER, sight.h - RULER);
    // Beside its line, as near to its label as it can be, and over the screens as little as it can.
    let on = |p: Pt| seen.holds(p.0, p.1);
    let long = way::total(&a.points);
    let steps = (long / 24.0).clamp(1.0, 200.0) as usize;
    let line: Vec<Pt> = (0..=steps).map(|i| way::at(&a.points, long * i as f32 / steps as f32)).filter(|p| on(*p)).collect();
    let label = Rect::new(a.label_at.0, a.label_at.1, 0.0, 0.0).grown(LABEL_H / 2.0);
    let label = a.label(super::wide(&a.arrow.label)).unwrap_or(label);
    let screens: Vec<Rect> = super::boxes(&t.edit.doc, t.canvas.as_ref()?, t.edit.page).into_iter().map(|b| t.edit.camera.rect_to_view(b.1)).filter(|b| b.touches(&seen)).collect();
    let (right, foot) = ((sight.w - W - EDGE_GAP).max(least), (sight.h - foot - H).max(least));
    let cost = |r: &Rect| {
        let shared = |b: &Rect| (r.right().min(b.right()) - r.x.max(b.x)).max(0.0) * (r.bottom().min(b.bottom()) - r.y.max(b.y)).max(0.0);
        let hidden = screens.iter().map(shared).sum::<f32>() / (W * H);
        let near = r.grown(GAP / 2.0);
        let line = line.iter().filter(|p| near.holds(p.0, p.1)).count() as f32;
        let tips = [a.tips().0, a.tips().1].iter().filter(|p| near.holds(p.0, p.1)).count() as f32;
        way::length(r.center(), a.label_at) + hidden * OVER_SCREEN + (line + 2.0 * tips) * OVER_LINE + others.iter().chain([&label]).filter(|b| shared(b) > 0.0).count() as f32 * OVER_SCREEN
    };
    let beside = |p: Pt, (w, h): (f32, f32)| {
        [(p.0 + w + GAP, p.1 - H / 2.0), (p.0 - w - GAP - W, p.1 - H / 2.0), (p.0 - W / 2.0, p.1 - h - GAP - H), (p.0 - W / 2.0, p.1 + h + GAP)]
    };
    let mut spots: Vec<Pt> = line.iter().flat_map(|p| beside(*p, (0.0, 0.0))).collect();
    if line.is_empty() {
        return None;
    }
    if on(a.label_at) {
        spots.extend(beside(a.label_at, (label.w / 2.0, label.h / 2.0)))
    }
    let spots = spots.into_iter().map(|p| Rect::new(p.0.clamp(least, right), p.1.clamp(least, foot), W, H));
    let Rect { x, y, .. } = spots.min_by(|a, b| cost(a).total_cmp(&cost(b)))?;
    Some((a, ((sight.x + x).round(), (sight.y + y).round())))
}

pub fn view(k: &Kalka, ui: &mut U) {
    let Some((a, (x, y))) = spot(k, ui.window()) else { return };
    let a = a.arrow;
    ui.row("arrow-bar", sheet().size(W, H).round(12.0).mid().center().gap(2.0).float(Float::Window(x, y)), |ui| {
        for (shape, tip) in [(Shape::Elbow, "Right angles"), (Shape::Curve, "Curved line"), (Shape::Straight, "Straight line")] {
            sign(ui, tip, a.shape == shape, true, Msg::Shape(shape), move |p, r, ink| of_shape(p, r, shape, ink))
        }
        ui.space(4.0);
        sign(ui, "Dashed line", a.dashed, true, Msg::Dash, |p, r, ink| {
            for i in 0..3 {
                let x = r.x + 1.0 + i as f32 * 5.5;
                p.line((x, r.y + r.h / 2.0), (x + 3.0, r.y + r.h / 2.0), 1.5, ink)
            }
        });
        let (open, now) = (k.pop == Some(Pop::ArrowInk), ink(&a));
        ui.stack("ink", bx().size(28.0, 28.0), |ui| {
            let on = ui.row("chip", bx().fill().center().round(6.0).bg(if open { PILL } else { Ink::CLEAR }).hover(FIELD), |ui| {
                ui.paint("round", bx().size(14.0, 14.0), move |p, r| p.round(r, 7.0, now));
            });
            on.tip(t("Color"), "").on_click(crate::Msg::Pop((!open).then_some(Pop::ArrowInk)));
            if open {
                inks(ui, &a.color)
            }
        });
        ui.space(4.0);
        let can = can_turn(k);
        sign(ui, if can { "Turn it around" } else { "An arrow already goes the other way" }, false, can, Msg::Turn, |p, r, ink| {
            // Two arrows, one each way.
            for (y, tip, tail) in [(5.0, 15.0, 1.0), (11.0, 1.0, 15.0)] {
                let (y, tip, tail) = (r.y + y, r.x + tip, r.x + tail);
                let back = if tip > tail { -3.0 } else { 3.0 };
                p.line((tail, y), (tip, y), 1.5, ink);
                p.line((tip + back, y - 3.0), (tip, y), 1.5, ink);
                p.line((tip + back, y + 3.0), (tip, y), 1.5, ink)
            }
        });
        ui.icon_button("delete", Icon::Trash, 28.0, false, msg(Msg::Delete)).tip(t("Delete"), "");
    });
}
/// A button whose drawing is the line it gives.
fn sign<'a>(ui: &mut U<'a>, tip: &'static str, on: bool, can: bool, m: Msg, draw: impl Fn(&mut Painter, Rect, Ink) + 'a) {
    let (bg, hover) = if on { (PILL, PILL) } else { (Ink::CLEAR, if can { FIELD } else { Ink::CLEAR }) };
    let b = ui.row(tip, bx().size(28.0, 28.0).center().round(6.0).bg(bg).hover(hover), |ui| {
        let ink = if can { ui.lit(on || ui.hot(), INK_MUTED, INK) } else { INK_OFF };
        ui.paint("sign", bx().size(16.0, 16.0), move |p, r| draw(p, r, ink));
    });
    let b = b.tip(t(tip), "");
    if can {
        b.on_click(msg(m));
    }
}
fn of_shape(p: &mut Painter, r: Rect, shape: Shape, ink: Ink) {
    let (from, to) = ((1.0, 13.0), (15.0, 3.0));
    let points: Vec<Pt> = match shape {
        Shape::Straight => vec![from, to],
        Shape::Elbow => vec![from, (8.0, from.1), (8.0, to.1), to],
        Shape::Curve => (0..=16).map(|i| i as f32 / 16.0).map(|t| (from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t * t * (3.0 - 2.0 * t))).collect(),
    };
    for w in points.windows(2) {
        p.line((r.x + w[0].0, r.y + w[0].1), (r.x + w[1].0, r.y + w[1].1), 1.5, ink)
    }
}
fn inks(ui: &mut U, now: &str) {
    ui.popover("inks", Float::Under(8.0), bx().pad(10.0).gap(10.0), crate::Msg::Pop(None), |ui| {
        ui.row("rounds", bx().mid().gap(4.0), |ui| {
            for c in INKS {
                let own = ink(&kalka_notes::about::Arrow { color: c.into(), ..Default::default() });
                let on = now == c;
                ui.paint(c, bx().size(22.0, 22.0), move |p, r| {
                    if on {
                        p.round(r, 11.0, own);
                        p.round(r.grown(-2.0), 9.0, MENU)
                    }
                    p.round(r.grown(-4.0), 7.0, own)
                })
                .on_click(msg(Msg::Color(c.into())));
            }
        });
        let shown = if now.is_empty() { format!("#{:06x}", ARROW.of(true).0 >> 8) } else { now.to_string() };
        ui.value("code", &shown.to_uppercase(), Look { prose: true, ..Look::default() }, {
            let was = now.to_string();
            move |e| {
                let typed = match e {
                    Edit::Done(s) => Rgba::typed(&s).map(|c| format!("#{:06x}", c.0.opaque().bits() >> 8)),
                    _ => None,
                };
                msg(Msg::Color(typed.unwrap_or_else(|| was.clone())))
            }
        });
    });
}
