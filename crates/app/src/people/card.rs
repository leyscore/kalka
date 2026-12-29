// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The open thread, or the comment being written, beside its pin.
use super::{Card, Msg, asked, client_mark, face, msg, pins, stand, who_typed};
use crate::{Kalka, t, words::say};
use kalka_notes::{Message, REACTIONS, Thread, same_name};
use kalka_ui::theme::*;
use kalka_ui::{Enter, Field, Float, Icon, Key, Mods, Rect, Ui, bx, txt};

const W: f32 = 288.0;
/// From the point of the pin to the card, and how far the card begins above it.
const BESIDE: f32 = 36.0;
const RISE: f32 = 28.0;
const EDGE_GAP: f32 = 8.0;
/// Longer talks scroll.
const TALK: f32 = 256.0;

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, spot: Rect) {
    let s = &k.people;
    let (at, thread) = match &s.card {
        Some(Card::Draft(at)) => (at, None),
        Some(Card::Thread(_)) => match s.open() {
            Some(t) => (&t.at, Some(t)),
            None => return,
        },
        None => return,
    };
    if s.hidden || k.bare {
        return;
    }
    // One whose layer is gone, or that is on another page, is still read: in the corner.
    let playing = k.playing().is_some();
    let sight = if playing { spot } else { k.now().panes.sight(spot) };
    let pin = pins::spot(k, at).filter(|_| s.going.is_none());
    // In the preview it comes back with its screen.
    if s.going.is_some() || playing && pin.is_none() {
        return;
    }
    let (x, y) = pin.unwrap_or((sight.w, 0.0));
    let left = if x + BESIDE + W + EDGE_GAP <= sight.w { x + BESIDE } else { x - BESIDE - W };
    let left = left.min(sight.w - W - EDGE_GAP).max(EDGE_GAP);
    // As high as it was in the last frame: what is in it says how high it is.
    let id = ui.id_of("comment");
    let tall = ui.was_at(id).map_or(s.tall.get().max(160.0), |r| r.h);
    s.tall.set(tall);
    ui.watch(id);
    let top = (y - RISE).min(sight.h - tall - EDGE_GAP).max(EDGE_GAP);
    let float = Float::At(sight.x - spot.x + left, sight.y - spot.y + top);
    ui.col("comment", bx().w(W).bg(PANEL).border(EDGE).round(12.0).shadow(10.0, 24.0, 0.35).pad(12.0).gap(8.0).float(float).enter(Enter::Pop), |ui| {
        if let Some(t) = thread {
            head(k, ui, t);
            // Opened at what was said last, and there when more is said.
            ui.stay_at_end(("talk", &t.id), s.fresh.take());
            ui.col(("talk", &t.id), bx().fill_w().max_h(TALK).gap(10.0).scroll(), |ui| {
                ui.about("messages", |ui| t.messages.iter().for_each(|m| message(k, ui, t, m)))
            });
            if let Some(words) = stand(t) {
                ui.row("stand", bx().fill_w().h(24.0).mid().gap(8.0), |ui| {
                    ui.text(words, txt(12.0).color(INK_MUTED).fill());
                    if super::can_retry(k, t) {
                        button(ui, "retry", crate::t("Retry"), Look::Soft, Msg::HandTo(t.id.clone()))
                    }
                });
            }
        }
        words(k, ui, thread.is_some());
        let people = who_typed(k);
        if !people.is_empty() {
            ui.col("people", bx().fill_w().round(8.0).bg(FIELD).pad(4.0).enter(Enter::Pop), |ui| {
                for p in people {
                    ui.row(&p, bx().fill_w().h(26.0).mid().pad_xy(8.0, 0.0).round(6.0).hover(FIELD_HOVER), |ui| {
                        ui.text(format!("@{p}"), txt(13.0));
                    })
                    .on_click(msg(Msg::Name(p.clone())));
                }
            });
        }
        foot(k, ui, thread.is_none())
    });
}

fn head(k: &Kalka, ui: &mut Ui<crate::Msg>, th: &Thread) {
    let gone = !th.at.layer.is_empty() && k.now().edit.doc.by_kalka_id(&th.at.layer).is_none();
    // The drawing of the last button ends on the line of the words.
    ui.row("head", bx().fill_w().h(24.0).mid().gap(2.0), |ui| {
        ui.text(if gone { t("Layer deleted") } else { "" }, txt(12.0).color(INK_MUTED).fill());
        let (icon, tip) = if th.resolved { (Icon::Undo, t("Reopen")) } else { (Icon::CheckCircle, t("Resolve")) };
        ui.small_button("resolve", icon, false, msg(Msg::Resolve(th.id.clone(), !th.resolved))).tip(tip, "");
        ui.small_button("delete", Icon::Trash, false, msg(Msg::Delete(th.id.clone()))).tip(t("Delete"), "");
        ui.small_button("close", Icon::Close, false, msg(Msg::Close)).tip(t("Close"), "Esc");
    });
}

fn message(k: &Kalka, ui: &mut Ui<crate::Msg>, th: &Thread, m: &Message) {
    let react = |emoji: &str| msg(Msg::React(th.id.clone(), m.id.clone(), emoji.into()));
    ui.col(&m.id, bx().fill_w().gap(4.0).enter(Enter::From(0.0, 10.0, 0.0)), |ui| {
        ui.row("who", bx().fill_w().h(18.0).mid().gap(6.0), |ui| {
            if m.by.agent {
                crate::agent::panel::creature(ui, 16.0)
            } else {
                face(k, ui, &m.by, 16.0)
            }
            ui.text(m.by.name.as_str(), txt(12.0).medium());
            if m.by.client {
                client_mark(ui)
            }
            ui.text(super::ago(m.at), txt(12.0).color(INK_FAINT).fill());
        });
        ui.text(m.text.as_str(), txt(13.0).line(19.0).wrap().fill());
        let choosing = k.people.choosing.as_ref() == Some(&m.id);
        ui.row("reactions", bx().fill_w().mid().gap(4.0).wrap(4.0), |ui| {
            for r in &m.reactions {
                let mine = r.people.iter().any(|p| same_name(p, &k.my_name()));
                let (bg, edge) = if mine { (ACCENT_SOFT, ACCENT) } else { (Ink::CLEAR, EDGE) };
                ui.row(&r.emoji, bx().h(20.0).mid().gap(4.0).pad_xy(7.0, 0.0).round(10.0).bg(bg).border(edge).hover(if mine { bg } else { FIELD }).enter(Enter::Pop), |ui| {
                    k.people.emoji.view(ui, &r.emoji, 13.0);
                    // Another number takes the place of the last.
                    ui.row(("n", r.people.len()), bx().enter(Enter::Pop), |ui| {
                        ui.text(r.people.len().to_string(), txt(11.0));
                    });
                })
                .on_click(react(&r.emoji))
                .tip(r.people.join(", "), "");
            }
            ui.row("add", bx().size(20.0, 20.0).center().round(6.0).bg(if choosing { PILL } else { Ink::CLEAR }).hover(FIELD), |ui| {
                ui.icon(Icon::SmilePlus, 14.0, if choosing || ui.hot() { INK } else { INK_FAINT });
            })
            .on_click(msg(Msg::Choose(m.id.clone())))
            .tip(if choosing { "" } else { t("Add a reaction") }, "");
        });
        if choosing {
            ui.row("choose", bx().fill_w().h(36.0).mid().justify(kalka_ui::Align::Center).gap(4.0).round(8.0).bg(FIELD).enter(Enter::Pop), |ui| {
                for e in REACTIONS {
                    ui.row(e, bx().size(28.0, 28.0).center().round(6.0).hover(FIELD_HOVER), |ui| k.people.emoji.view(ui, e, 18.0)).on_click(react(e));
                }
            });
        }
    });
}

fn words(k: &Kalka, ui: &mut Ui<crate::Msg>, reply: bool) {
    ui.col("field", bx().fill_w().max_h(140.0).round(6.0).bg(FIELD).pad_xy(10.0, 7.0).scroll(), |ui| {
        let look = Field::new(txt(13.0).line(19.0)).multi().auto().hint(if reply { t("Reply…") } else { t("Add a comment…") });
        ui.field(("words", k.people.turn), &k.people.typed, look.at(bx().fill_w().min_h(38.0)))
            .on_text(|s| msg(Msg::Type(s)))
            .on_key(Key::Enter, Mods::NONE, msg(Msg::Post))
            .on_key(Key::Esc, Mods::NONE, msg(Msg::Close));
    });
}

fn foot(k: &Kalka, ui: &mut Ui<crate::Msg>, fresh: bool) {
    let some = !k.people.typed.trim().is_empty();
    ui.row("foot", bx().fill_w().h(24.0).mid().gap(4.0), |ui| {
        match asked(&k.people.typed) {
            Some(who) => {
                ui.text(say("@{0} will pick this up", &[&who]), txt(12.0).color(INK_MUTED).fill());
            }
            None => {
                button(ui, "ask", &say("Ask @{0}", &[&kalka_notes::AGENTS[0]]), Look::Soft, Msg::Ask);
                ui.push()
            }
        }
        if fresh {
            button(ui, "cancel", t("Cancel"), Look::Bare, Msg::Cancel)
        }
        button(ui, "post", t("Post"), if some { Look::Strong } else { Look::Off }, Msg::Post)
    });
}

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Look {
    Bare,
    Soft,
    Strong,
    Off,
}
/// A small button of a card.
pub(super) fn button(ui: &mut Ui<crate::Msg>, key: &str, words: &str, look: Look, m: Msg) {
    let (bg, hover, ink) = match look {
        Look::Bare => (Ink::CLEAR, FIELD, INK_LABEL),
        Look::Soft => (FIELD, FIELD_HOVER, INK),
        Look::Strong => (ACCENT, ACCENT_HOVER, Ink::WHITE),
        Look::Off => (FIELD, FIELD, INK_OFF),
    };
    let on = ui.row(key, bx().h(24.0).center().pad_xy(8.0, 0.0).round(6.0).bg(bg).hover(hover), |ui| {
        ui.text(words, txt(12.0).medium().color(ink));
    });
    if look != Look::Off {
        on.on_click(msg(m));
    }
}
