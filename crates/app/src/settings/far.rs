// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agents on the web or on another computer: the panel that lets them in, beside the page of MCP.
use super::bricks::{line_button, side_and, switch_of};
use super::msg;
use super::tools::words_of;
use crate::agent::remote;
use crate::when::ago;
use crate::words::say;
use crate::{Kalka, t};
use kalka_net::{Refused, Stand};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Ui, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    Turn(bool),
    Copy,
    Again,
    /// Not let in any more, by its id.
    Away(String),
}
fn on(m: Msg) -> super::Msg {
    super::Msg::Tools(super::tools::Msg::Far(m))
}

/// Gives back whether the address was copied.
pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) -> bool {
    match m {
        Msg::Turn(to) => k.own.prefs.set(|p| p.remote_agents = to),
        Msg::Again => k.agents.remote.again(),
        Msg::Away(id) => remote::send_away(k, id),
        Msg::Copy => {
            if let Some(Ok((url, _))) = &k.agents.remote.guests {
                cx.copy(url);
                return true;
            }
        }
    }
    false
}

fn heading(ui: &mut Ui<'_, crate::Msg>, words: &'static str) {
    ui.text(t(words), txt(14.0).semibold().line(20.0).fill());
}
fn quiet(ui: &mut Ui<'_, crate::Msg>, words: &str) {
    ui.text(words, txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
}

pub fn panel<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, copied: &'static str) {
    let (is_in, s) = (k.server().is_some(), &k.agents.remote);
    let stand = s.stand();
    let foot = |ui: &mut Ui<'a, crate::Msg>| {
        let (ink, words) = match stand {
            None => (INK_OFF, "Off"),
            Some(Stand::Connecting) => (INK_OFF, "Connecting…"),
            Some(Stand::Connected) => (WORKS, "Agents elsewhere can reach Kalka"),
            Some(Stand::Again) => (DANGER, "The connection was cut. Kalka tries again."),
            Some(Stand::Elsewhere) => (INK_OFF, "Another Kalka of yours answers them"),
            Some(Stand::Missing) => (DANGER, "This server does not offer this"),
            Some(Stand::Locked | Stand::Ended) => (DANGER, "Kalka could not read the key of your session"),
        };
        ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(ink));
        ui.text(t(words), txt(13.0).color(INK_MUTED).fill());
        match stand {
            Some(Stand::Elsewhere) => _ = line_button(ui, "again", "Answer here", on(Msg::Again)),
            Some(Stand::Locked | Stand::Missing) => _ = line_button(ui, "again", "Try again", on(Msg::Again)),
            _ => {}
        }
    };
    side_and(ui, t("An agent elsewhere"), msg(super::Msg::Aside), foot, |ui| {
        quiet(ui, t("An agent on the web or on another computer draws here through your Kalka server, while Kalka is open."));
        if !is_in {
            ui.row("in", bx().fill_w(), |ui| {
                ui.text_button("go", t("Sign in"), true, crate::Msg::SignedIn(Box::new(msg(on(Msg::Turn(true))))));
            });
            return;
        }
        let a = &k.own.prefs.account;
        let host = a.url.split_once("://").map_or(a.url.as_str(), |u| u.1);
        switch_of(ui, t("Let them in"), &say("Through {0}", &[&host]), k.own.prefs.remote_agents, on(Msg::Turn(!k.own.prefs.remote_agents)));
        if stand.is_none() {
            return;
        }
        match &s.guests {
            None if s.is_asking() => quiet(ui, t("Loading…")),
            None => {}
            Some(Err(Refused::NotThere)) => quiet(ui, t("This server does not offer this")),
            Some(Err(_)) => quiet(ui, t("The server did not answer. Try again in a moment.")),
            Some(Ok((url, guests))) => {
                ui.row("address", bx().fill_w().mid().gap(12.0), |ui| {
                    ui.col("words", bx().fill_w().gap(1.0), |ui| {
                        ui.text(t("Address"), txt(14.0).medium().line(20.0).fill());
                        quiet(ui, url)
                    });
                    line_button(ui, "copy", copied, on(Msg::Copy));
                });
                quiet(ui, t("Add it as an MCP connector in Claude, ChatGPT or another app. It asks you to sign in to your server, once."));
                ui.col("guests", bx().fill_w().gap(8.0), |ui| {
                    heading(ui, "Allowed agents");
                    if guests.is_empty() {
                        quiet(ui, t("None yet"))
                    }
                    for g in guests {
                        ui.row(("guest", &g.id), bx().fill_w().mid().gap(12.0), |ui| {
                            ui.col("words", bx().fill_w().gap(1.0), |ui| {
                                ui.text(&g.name, txt(14.0).medium().line(20.0).fill());
                                quiet(ui, &g.used.map_or(t("Never used").into(), ago))
                            });
                            line_button(ui, "away", "Remove", on(Msg::Away(g.id.clone())));
                        });
                    }
                });
            }
        }
        let last = s.last();
        if last.is_empty() {
            return;
        }
        ui.col("last", bx().fill_w().gap(6.0), |ui| {
            heading(ui, "What they did");
            for (i, u) in last.iter().enumerate() {
                ui.row(("used", i), bx().fill_w().gap(12.0), |ui| {
                    let words = words_of(&u.tool);
                    ui.col("words", bx().fill_w(), |ui| {
                        ui.text(if words.is_empty() { &u.tool } else { t(words) }, txt(13.0).line(18.0).fill());
                        ui.text(&u.by, txt(13.0).color(INK_MUTED).line(18.0).fill());
                    });
                    let (words, ink) = if u.failed { (t("Failed").into(), DANGER) } else { (ago(u.at), INK_MUTED) };
                    ui.text(words, txt(13.0).color(ink).line(18.0));
                });
            }
        });
    })
}
