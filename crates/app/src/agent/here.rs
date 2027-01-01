// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Asking on the spot: a field under the selection, so that a change is asked for without going to the chat.
use super::{ask, chat, crew};
use crate::Kalka;
use crate::t;
use crate::voice::{self, To};
use kalka_doc::Id;
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Ink, Key, Mods, Rect, Ui, bx, txt};

#[derive(Default)]
pub(crate) struct State {
    /// What it is about: when something else is selected, it is gone.
    on: Vec<Id>,
    typing: String,
    turn: u32,
}
#[derive(Clone, Debug)]
pub enum Msg {
    Type(String),
    Send,
    Close,
    /// What is written goes on in the chat.
    Chat,
}

const W: f32 = 380.0;
const H: f32 = 44.0;
/// From the selection, whose size may be written there, and from the edges with the tools.
const GAP: f32 = 36.0;
const EDGE_GAP: f32 = 12.0;

/// Opens it under the selection. Without one, or when the chat is there already, that is where one writes.
pub(crate) fn open(k: &mut Kalka) {
    let e = &k.now().edit;
    if e.picked().is_empty() || e.typing().is_some() || !k.has_ai() || k.bare || k.panel == Some(crate::Panel::Agent) {
        return ask(k);
    }
    let on = e.picked().to_vec();
    let h = &mut k.agents.here;
    (h.on, h.typing, h.turn) = (on, String::new(), h.turn + 1);
    k.pop = None
}
pub(crate) fn is_open(k: &Kalka) -> bool {
    !k.agents.here.on.is_empty() && k.now().edit.picked() == k.agents.here.on
}

/// What is said comes in it. `takes`: it is another field, which takes the keyboard.
pub(crate) fn hear(k: &mut Kalka, takes: bool, how: impl FnOnce(&mut String)) {
    if is_open(k) {
        let h = &mut k.agents.here;
        how(&mut h.typing);
        h.turn += takes as u32
    }
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    if !is_open(k) {
        return;
    }
    match m {
        Msg::Type(s) => k.agents.here.typing = s,
        Msg::Close => k.agents.here.on.clear(),
        Msg::Chat => {
            let words = std::mem::take(&mut k.agents.here).typing;
            k.write_to_agent(&words)
        }
        Msg::Send => {
            let words = k.agents.here.typing.trim().to_string();
            if words.is_empty() {
                return;
            }
            let Some(i) = free(k) else { return update(k, Msg::Chat) };
            k.agents.here.on.clear();
            super::finished::anew(k, i);
            chat::send(k, i, words, vec![]);
            k.agents.chats[i].aside = true
        }
    }
}
/// Who can begin now: a message that waits would be about another selection by then.
pub(super) fn free(k: &mut Kalka) -> Option<usize> {
    let i = k.agents.on_screen(&k.tabs[k.tab]);
    if !k.agents.chats[i].is_busy() {
        return Some(i);
    }
    let crew = k.agents.makers(&k.tabs[k.tab]);
    match crew.into_iter().find(|w| !k.agents.is_busy(&k.tabs[k.tab], *w)) {
        Some(w) => Some(k.agents.new_chat(&k.tabs[k.tab], w)),
        None => crew::add(k, k.tab).ok(),
    }
}

pub(crate) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, spot: Rect) {
    if !is_open(k) || k.bare {
        return;
    }
    let (Some(c), e) = (&k.now().canvas, &k.now().edit) else { return };
    let Some(b) = e.bounds(c) else { return };
    let sight = k.now().panes.sight(spot);
    let b = e.camera.rect_to_view(b);
    // Under it, else over it, else in it: always where it is seen.
    let under = b.bottom() + GAP;
    let foot = crate::tool_bar::foot(k, spot);
    let y = if under + H <= sight.h - foot { under } else { b.y - GAP - H };
    let y = y.clamp(EDGE_GAP + 24.0, (sight.h - foot - H).max(EDGE_GAP + 24.0));
    let x = (b.x + (b.w - W) / 2.0).clamp(EDGE_GAP + 24.0, (sight.w - W - EDGE_GAP).max(EDGE_GAP + 24.0));
    let msg = |m| crate::Msg::Chat(chat::Msg::Here(m));
    let h = &k.agents.here;
    let ready = !h.typing.trim().is_empty();
    let voiced = voice::keys(k, To::Here);
    let (enter, esc) = voiced.clone().unwrap_or((msg(Msg::Send), msg(Msg::Close)));
    let sheet = bx().w(W).round(12.0).bg(PANEL).border(EDGE).shadow(10.0, 24.0, 0.35).float(Float::At(sight.x - spot.x + x, sight.y - spot.y + y));
    ui.col("ask-here", sheet, |ui| {
        ui.row("row", bx().fill_w().min_h(H).mid().gap(6.0).pads(14.0, 7.0, 8.0, 7.0), |ui| {
            super::panel::creature(ui, 20.0);
            let pale = voice::pale(k, ui, To::Here);
            ui.col("scroll", bx().fill_w().max_h(96.0).pads(4.0, 0.0, 0.0, 0.0).scroll(), |ui| {
                ui.field(("words", h.turn), &h.typing, Field::new(txt(13.0).line(19.0)).lines().auto().coming(pale).hint(t("What should change here?")).at(bx().fill_w()))
                    .on_text(move |s| msg(Msg::Type(s)))
                    .on_held(crate::Msg::Voice(voice::Msg::Listen(To::Here)), crate::Msg::Voice(voice::Msg::Done))
                    .on_key(Key::Enter, Mods::NONE, enter)
                    .on_key(Key::Esc, Mods::NONE, esc);
            });
            if voiced.is_some() {
                return;
            }
            voice::button(ui, To::Here);
            ui.icon_button("chat", Icon::Comment, 28.0, false, msg(Msg::Chat)).tip(t("Go on in the chat"), "");
            let b = bx().size(28.0, 28.0).center().round(8.0);
            ui.row("send", if ready { b.bg(ACCENT).hover(ACCENT_HOVER) } else { b.bg(PILL) }, |ui| {
                ui.icon(Icon::ArrowUp, 16.0, if ready { Ink::WHITE } else { INK_OFF });
            })
            .on_click(msg(Msg::Send))
            .tip(t("Send"), "⏎");
        });
        if voiced.is_some() {
            ui.row("voice", bx().fill_w().h(36.0).mid().pads(8.0, 0.0, 8.0, 6.0), |ui| _ = voice::bar(k, ui, To::Here, 30.0));
        }
    });
}
