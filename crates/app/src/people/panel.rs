// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The panel of comments: the threads of the document, open, for the person, or resolved.
use super::card::{Look, button};
use super::{Card, List, Msg, NEW, ago, client_mark, face, msg, settling, stand};
use crate::ghost::{self, Ghost};
use crate::{Kalka, t, words::say};
use kalka_notes::Thread;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Icon, Sign, Ui, bx, title, txt};

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let new = k.unread();
    ui.row("head", bx().fill_w().h(42.0).mid().gap(4.0).pads(16.0, 6.0, 10.0, 0.0), |ui| {
        ui.text(t("Comments"), title());
        if new > 0 {
            ui.space(4.0);
            ui.row("new", bx().h(16.0).mid().pad_xy(6.0, 0.0).round(8.0).bg(NEW), |ui| {
                ui.text(say("{0} unread", &[&new]), txt(11.0).medium().color(Ink::WHITE));
            });
        }
        ui.push();
        if new > 0 {
            ui.small_button("read", Icon::Tick, false, msg(Msg::ReadAll)).tip(t("Mark all as read"), "");
        }
        let (icon, tip) = if k.people.hidden { (Icon::EyeOff, t("Show comments")) } else { (Icon::Eye, t("Hide comments")) };
        ui.small_button("pins", icon, false, msg(Msg::Pins)).tip(tip, "");
        let on = k.people.hand.listing;
        ui.small_button("developers", Icon::SourceCode, on, msg(Msg::Hand(super::handoff::Msg::List))).tip(t("For developers"), "");
    });
    if k.people.hand.listing {
        return super::handoff::lists(k, ui);
    }
    ui.row("lists", bx().fill_w().gap(2.0).pads(10.0, 0.0, 10.0, 8.0), |ui| {
        for (words, l) in [("Unresolved", List::Open), ("For you", List::ForYou), ("Resolved", List::Resolved)] {
            let on = k.people.list == l;
            let look = bx().h(28.0).mid().pad_xy(8.0, 0.0).round(6.0);
            ui.row(words, if on { look.glides(PILL) } else { look.hover(HOVER) }, |ui| {
                let t = txt(13.0).color(if on { INK } else { INK_MUTED });
                ui.text(crate::t(words), if on { t.medium() } else { t });
            })
            .on_click(msg(Msg::List(l)));
        }
    });
    let mut all = k.listed(k.people.list);
    // The one just resolved is ticked where it is, then goes.
    if k.people.list != List::Resolved
        && let Some(th) = k.people.settled.as_ref().and_then(|s| k.people.thread(&s.0)).filter(|t| t.resolved)
        && settling(k, ui, &th.id).is_some()
    {
        let at = |t: &Thread| k.people.threads.iter().position(|x| x.id == t.id);
        let i = all.iter().position(|t| at(t) > at(th)).unwrap_or(all.len());
        all.insert(i, th)
    }
    if all.is_empty() {
        let (name, words) = match k.people.list {
            List::Open if !k.has_ai() => (t("No comments yet"), t("Press C and click the design to leave one.")),
            List::Open => (t("No comments yet"), t("Press C and click the design to leave one. Write @agent and Pebble does what it says.")),
            List::ForYou => (t("Nothing for you yet"), t("Mentions of you and replies to your comments show here.")),
            List::Resolved => (t("Nothing resolved yet"), t("A comment you resolve is kept here, with what was said.")),
        };
        ghost::view(ui, Ghost::Comments, name, words, |_| {});
        return;
    }
    ui.col("list", bx().fill().gap(2.0).pads(8.0, 0.0, 8.0, 12.0).scroll(), |ui| {
        for (i, th) in all.into_iter().enumerate() {
            row(k, ui, th, i)
        }
    });
}

fn row(k: &Kalka, ui: &mut Ui<crate::Msg>, th: &Thread, i: usize) {
    let first = &th.messages[0];
    let on = matches!(&k.people.card, Some(Card::Thread(id)) if *id == th.id);
    let to = |m: fn(String) -> Msg| m(th.id.clone());
    let settled = k.people.list != List::Resolved && th.resolved;
    // One list after the other: the first ones come in turn.
    let enter = if settled { Enter::Fade } else { Enter::From(0.0, 8.0, i.min(8) as f32 * 0.03) };
    let look = bx().fill_w().enter(enter).settles().gap(4.0).pad(8.0).round(8.0).bg(if on { FIELD } else { Ink::CLEAR }).hover(if on { FIELD } else { HOVER });
    ui.col((k.people.list as u8, &th.id), look, |ui| {
        ui.row("who", bx().fill_w().h(18.0).mid().gap(6.0), |ui| {
            if k.is_unread(th) {
                ui.rect("new", bx().size(6.0, 6.0).round(3.0).bg(NEW));
            }
            face(k, ui, &first.by, 16.0);
            ui.text(first.by.name.as_str(), txt(13.0).semibold());
            if first.by.client {
                client_mark(ui)
            }
            ui.push();
            ui.text(ago(first.at), txt(12.0).color(INK_FAINT));
        });
        ui.text(first.text.as_str(), txt(13.0).line(19.0).wrap().lines(3).fill());
        let page = k.now().edit.doc.pages().iter().find(|p| p.id == th.at.page).map_or("", |p| p.name.as_str());
        let under = match th.messages.len() - 1 {
            0 => say("On {0}", &[&page]),
            1 => say("On {0}, 1 reply", &[&page]),
            n => say("On {0}, {1} replies", &[&page, &n]),
        };
        ui.text(under, txt(12.0).color(INK_FAINT).fill());
        if let Some(words) = stand(th) {
            ui.text(words, txt(12.0).color(INK_MUTED).fill());
        }
        ui.row("acts", bx().fill_w().h(24.0).mid().gap(4.0), |ui| {
            if !th.resolved {
                button(ui, "reply", t("Reply"), Look::Soft, to(Msg::Reveal));
                if th.agent.is_none() {
                    button(ui, "ask", &say("Ask {0}", &[&kalka_notes::AGENTS[1]]), Look::Bare, to(Msg::HandTo))
                }
            }
            ui.push();
            let (icon, tip) = if th.resolved { (Icon::Undo, t("Reopen")) } else { (Icon::CheckCircle, t("Resolve")) };
            if settled {
                ui.row("ticked", bx().size(24.0, 24.0).center(), |ui| ui.sign_drawn("sign", Sign::Done, 16.0));
                return;
            }
            ui.small_button("resolve", icon, false, msg(Msg::Resolve(th.id.clone(), !th.resolved))).tip(tip, "");
        });
    })
    .on_click(msg(Msg::Reveal(th.id.clone())));
}
