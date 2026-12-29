// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How the film shows: its scenes under the ruler of the timeline, each with its small picture, a button where two
//! meet and, in the Prototype tab, the way that was chosen.
use super::edits::Pick;
use super::panel::{beside, section, tiles};
use super::scenes::{self, Msg};
use super::timeline::{Grip, Line};
use super::timeline_view::{Lane, gesture};
use crate::shell::Pop;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_proto::Way;
use kalka_proto::scenes::{Aside, How, Into};
use kalka_ui::theme::*;
use kalka_ui::{Button, Cursor, Edit, Enter, Float, Icon, Item, Look, Painter, Rect, Ui, bx, txt};

type U<'a> = Ui<'a, crate::Msg>;
const fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Proto(super::Msg::Scenes(m))
}

pub(super) const HIGH: f32 = 62.0;
const CLIP: f32 = 50.0;
const JOIN: f32 = 22.0;

/// The scenes one after the other.
pub(super) fn strip<'a>(k: &'a Kalka, ui: &mut U<'a>, l: &'a Line, lane: Lane) {
    ui.row("scenes", bx().fill_w().h(HIGH), |ui| {
        ui.row("name", bx().w(lane.names).fill_h().mid().pads(12.0, 0.0, 8.0, 0.0), |ui| _ = ui.text(t("Scenes"), txt(13.0).fill()));
        ui.stack("lane", bx().fill(), |ui| {
            let s = l.film();
            let drags = l.cut.is_some();
            let mut joins = vec![];
            for (i, x) in s.all.iter().enumerate() {
                let (a, b) = (lane.x(s.start(i) as f32), lane.x((s.start(i) + x.long) as f32));
                // They make room for the one that is dragged.
                let at = if drags { ui.ease(("at", x.frame), a, 0.14) } else { a };
                if i > 0 {
                    joins.push((x.frame, at, x.into.how))
                }
                clip(k, ui, l, x.frame, at, b - a, lane)
            }
            for (id, x, how) in joins {
                let on = l.grip == Some(Grip::Way(id));
                let ground = if on { ACCENT } else { PANEL };
                ui.paint(("join", id), bx().size(JOIN, JOIN).round(8.0).bg(ground).border_w(2.0).border(PANEL).hover(if on { ACCENT_HOVER } else { FIELD_HOVER }).float(Float::At(x - JOIN / 2.0, (HIGH - JOIN) / 2.0)), move |p, r| {
                    sign(p, r, if on { Ink::WHITE } else if how == How::Cut { INK_OFF } else { INK })
                })
                .tip(t("Transition"), t(how.label()))
                .on_press(move |_| msg(Msg::Way(id)));
            }
            let end = lane.x(s.ends() as f32) + 8.0;
            let open = k.pop == Some(Pop::Proto(Pick::AddScene));
            ui.stack("add", bx().size(28.0, 28.0).float(Float::At(end, (HIGH - 28.0) / 2.0)), |ui| {
                ui.row("on", bx().fill().center().round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| _ = ui.icon(Icon::Plus, 12.0, INK_MUTED)).tip(t("Add a scene"), "").on_click(crate::Msg::Pop((!open).then_some(Pop::Proto(Pick::AddScene))));
                if open {
                    choose(k, ui)
                }
            });
        });
    });
    ui.hline()
}
/// Two scenes that meet.
fn sign(p: &mut Painter, r: Rect, ink: Ink) {
    let (x, y) = r.center();
    // Slices of half a point: as fine as a sharp screen shows.
    for i in 0..10 {
        let far = 0.5 + i as f32 * 0.5;
        let half = 0.6 + far * 0.72;
        p.fill(Rect::new(x - far - 0.5, y - half, 0.5, 2.0 * half), ink);
        p.fill(Rect::new(x + far, y - half, 0.5, 2.0 * half), ink)
    }
}
fn clip<'a>(k: &'a Kalka, ui: &mut U<'a>, l: &Line, id: Id, x: f32, w: f32, lane: Lane) {
    let (on, by) = (l.grip == Some(Grip::Scene(id)), lane.by());
    let thumb = k.proto.thumbs.get(id);
    let name = k.now().edit.doc.layer_name(id);
    let at = Pop::Proto(Pick::Scene(id));
    ui.stack(("scene", id), bx().size((w - 2.0).max(6.0), CLIP).float(Float::At(x + 1.0, (HIGH - CLIP) / 2.0)), |ui| {
        let hot = ui.hot() || ui.held();
        let ground = thumb.map_or(FIELD, |t| t.ground);
        ui.paint("picture", bx().fill().round(8.0).bg(ground).clip(), move |p, r| {
            let Some(t) = thumb else { return };
            let wide = t.wide * r.h;
            p.scene.push_round_clip(r, 8.0);
            p.scene.image(Rect::new(r.x + (r.w - wide) / 2.0, r.y, wide, r.h), t.picture, 0.0, 1.0);
            p.scene.pop_clip()
        })
        .tip(name, "")
        .cursor(Cursor::Grab)
        .on_right(move |_| crate::Msg::Pop(Some(at)))
        .on_pointer(move |p| (p.button == Button::Left && gesture(p.act)).then(|| msg(Msg::Scene(id, p, by))));
        let ring = if on { ACCENT } else if hot { INK_OFF } else { EDGE };
        ui.rect("ring", bx().fill().round(8.0).border_w(if on { 2.0 } else { 1.0 }).border(ring).float(Float::At(0.0, 0.0)));
        ui.row("end", bx().size(8.0, CLIP).center().float(Float::At((w - 10.0).max(0.0), 0.0)), |_| {}).cursor(Cursor::SizeX).on_pointer(move |p| (p.button == Button::Left && gesture(p.act)).then(|| msg(Msg::End(id, p, by))));
        if k.pop == Some(at) {
            let all = vec![Item::new(t("Copy this scene"), msg(Msg::Twice)).off(l.screen() != Some(id)), Item::LINE, Item::new(t("Remove from the film"), msg(Msg::Remove(id))).danger()];
            ui.menu("menu", Float::Under(4.0), 184.0, all, crate::Msg::Pop(None))
        }
    });
}
/// What can follow.
pub(super) fn choose(k: &Kalka, ui: &mut U) {
    const MOST: usize = 30;
    let d = &k.now().edit.doc;
    let left = scenes::left(k);
    let mut all: Vec<_> = left.iter().take(MOST).map(|f| Item::new(d.layer_name(*f), msg(Msg::Add(*f))).icon(Icon::Frame)).collect();
    if left.len() > 1 {
        all.push(Item::LINE);
        all.push(Item::new(t("All the frames"), msg(Msg::AddAll)))
    }
    if k.timeline().is_some_and(|l| l.screen().is_some()) {
        if left.len() == 1 {
            all.push(Item::LINE)
        }
        all.push(Item::new(t("A copy of this scene"), msg(Msg::Twice)))
    }
    ui.menu("menu", Float::Above(4.0), 184.0, all, crate::Msg::Pop(None))
}

/// The way that was chosen, in the Prototype tab. `false` when none is.
pub(super) fn chosen<'a>(k: &'a Kalka, ui: &mut U<'a>) -> bool {
    let Some(l) = k.timeline() else { return false };
    let Some(Grip::Way(id)) = l.grip else { return false };
    let Some(x) = l.film().place_of(id).map(|i| l.film().all[i].into) else { return false };
    ui.about(("way", id), |ui| {
        section(ui, "Transition", |_| {}, |ui| {
            tiles(ui, How::ALL, |ui, how| tile(ui, how, x));
            if x.how == How::Cut {
                return;
            }
            if x.how.has_way() {
                beside(ui, "Direction", |ui| {
                    ui.segments("ways", |ui| {
                        for (w, icon) in [(Way::Top, Icon::ArrowUp), (Way::Bottom, Icon::ArrowDown), (Way::Left, Icon::ArrowLeft), (Way::Right, Icon::ArrowRight)] {
                            ui.icon_segment(w, icon, x.way == w, msg(Msg::Toward(w))).tip(t(w.label()), "");
                        }
                    });
                })
            }
            beside(ui, "Duration", |ui| _ = ui.value("long", &x.long.to_string(), Look { unit: "ms", ..Look::default() }, |e: Edit| msg(Msg::Long(e))));
            super::curve::parts(ui, x.pace)
        })
    });
    true
}
fn tile(ui: &mut U, how: How, now: Into) {
    let on = how == now.how;
    let ink = if on { ACCENT_TEXT } else { INK_MUTED };
    ui.col(how, bx().fill_w().h(56.0).center().gap(5.0).round(6.0).bg(if on { ACCENT_SOFT } else { FIELD }).hover(if on { ACCENT_SOFT } else { FIELD_HOVER }), |ui| {
        // At rest it is on its way; under the pointer it goes there.
        let v = if ui.hot() { ui.comes("plays", 0.8) } else { 0.5 };
        let v = v * v * (3.0 - 2.0 * v);
        ui.paint("small", bx().size(48.0, 26.0).clip(), move |p, r| picture(p, r, Into { how, ..now }, ink, v));
        ui.text(t(how.label()), txt(11.0).color(ink));
    })
    .on_click(msg(Msg::How(how)));
}
/// The two scenes as cards, one pale and one full.
fn picture(p: &mut Painter, r: Rect, x: Into, ink: Ink, v: f32) {
    let (cx, cy) = r.center();
    let screen = Rect::new(cx - 17.0, cy - 11.0, 34.0, 22.0);
    if x.how == How::Follow {
        let (side, at) = (8.0 + 6.0 * v, |v: f32| (cx - 11.0 + 20.0 * v, cy + 5.0 - 8.0 * v));
        let (a, b, c) = (at(0.0), at(1.0), at(v));
        p.round(Rect::new(a.0 - 4.0, a.1 - 4.0, 8.0, 8.0), 2.0, ink.fade(0.35));
        p.round(Rect::new(b.0 - 7.0, b.1 - 7.0, 14.0, 14.0), 3.0, ink.fade(0.35));
        return p.round(Rect::new(c.0 - side / 2.0, c.1 - side / 2.0, side, side), 2.5, ink);
    }
    p.scene.push_clip(if x.how == How::Cut { r } else { screen });
    let card = |p: &mut Painter, a: Aside, full: f32| {
        let (w, h) = (screen.w * a.scale, screen.h * a.scale);
        p.round(Rect::new(cx + a.x * screen.w - w / 2.0, cy + a.y * screen.h - h / 2.0, w, h), 3.0, ink.fade(full * a.opacity))
    };
    if x.how == How::Cut {
        p.round(Rect::new(screen.x, screen.y, 16.0, 22.0), 3.0, ink.fade(if v > 0.5 { 0.35 } else { 0.9 }));
        p.round(Rect::new(cx + 1.0, screen.y, 16.0, 22.0), 3.0, ink.fade(if v >= 0.5 { 0.9 } else { 0.35 }))
    } else {
        let (leaves, comes) = x.at(v);
        card(p, leaves, 0.35);
        card(p, comes, 0.9)
    }
    p.scene.pop_clip()
}
/// What can be added to the film: a sound, and the first scene.
pub(super) fn add<'a>(k: &'a Kalka, ui: &mut U<'a>, l: &Line) {
    let open = k.pop == Some(Pop::Proto(Pick::AddScene));
    if l.scene().is_none() {
        ui.hline()
    }
    ui.row("more", bx().h(36.0).pads(8.0, 4.0, 0.0, 4.0).enter(Enter::Fade), |ui| {
        let one = |ui: &mut U<'a>, words: &'static str, m: crate::Msg| {
            ui.row(words, bx().h(28.0).mid().gap(6.0).pads(6.0, 0.0, 10.0, 0.0).round(8.0).hover(HOVER), |ui| {
                ui.icon(Icon::Plus, 12.0, INK_MUTED);
                ui.text(t(words), txt(12.0).color(INK_MUTED));
            })
            .on_click(m);
        };
        if l.scene().is_none() {
            ui.stack("first", bx().h(28.0), |ui| {
                one(ui, "Add a scene", crate::Msg::Pop((!open).then_some(Pop::Proto(Pick::AddScene))));
                if open {
                    choose(k, ui)
                }
            });
        }
        one(ui, "Add a sound", crate::Msg::Proto(super::Msg::Sounds(super::sounds::Msg::Ask)))
    });
}
