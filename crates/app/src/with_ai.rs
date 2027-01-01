// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is asked of the agent without a word to write, and the island of the agents on the wide canvas.
use crate::layout::{GAP, isle};
use crate::rail::Panel;
use crate::{Command, Kalka, agent, person, rail, t};
use kalka_prefs::Access;
use kalka_ui::theme::*;
use kalka_ui::{Cx, Enter, Float, Icon, Ink, Ui, bx};

/// Faces on the island: the chat lists the other conversations.
const MOST: usize = 3;
const ISLAND_H: f32 = 48.0;

/// Asked from the menu of a layer.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Wish {
    Versions,
    States,
}

#[derive(Clone, Copy, Debug)]
pub enum Msg {
    /// The conversation with one agent; asked again, the panel closes.
    Face(Option<u64>),
    New,
}

/// The screen what is picked belongs to.
fn screen(k: &Kalka) -> Option<kalka_doc::Id> {
    let e = &k.now().edit;
    e.picked().iter().find_map(|p| e.doc.artboard_of(*p))
}

/// A component or an instance laid on the page, which is no screen.
pub(crate) fn is_piece(d: &kalka_doc::Doc, id: kalka_doc::Id) -> bool {
    kalka_parts::is_component(d, id) || kalka_parts::is_set(d, id) || kalka_parts::is_instance(d, id)
}

/// The conversation on screen, when the chat is.
fn shown(k: &Kalka) -> Option<Option<u64>> {
    (k.panel == Some(Panel::Agent)).then(|| k.agents.chat_of(k.now()).filter(|c| !c.turns.is_empty()).map(|c| c.number))
}

/// An agent that may only look makes nothing.
pub fn can(k: &Kalka, w: Wish) -> bool {
    k.has_ai()
        && k.own.prefs.access != Access::Look
        && match w {
            Wish::Versions => screen(k).is_some(),
            // Empty, loading, error: those of a screen. A component says its own.
            Wish::States => screen(k).is_some_and(|s| !is_piece(&k.now().edit.doc, s)),
        }
}

pub fn wish(k: &mut Kalka, w: Wish) {
    if !can(k, w) {
        return;
    }
    agent::takes::wish(k, (w == Wish::States).then_some(0..usize::MAX))
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    k.pop = None;
    match m {
        Msg::Face(n) if shown(k) == Some(n) => rail::update(k, rail::Msg::Open(Panel::Agent)),
        Msg::Face(Some(n)) => k.show_agent(n),
        Msg::Face(None) => agent::ask(k),
        Msg::New => {
            agent::chat::update(k, agent::chat::Msg::New, cx);
            agent::ask(k)
        }
    }
}

/// What the islands of the bottom take from the left, with their margin.
pub fn width(k: &Kalka) -> f32 {
    let help = GAP + 12.0 + 32.0 * 2.0 + 2.0;
    // The faces, or Pebble alone, then the button for one more.
    let agents = GAP + 12.0 + (k.agents().len().clamp(1, MOST) as f32) * 38.0 + 34.0;
    help + if k.has_ai() { agents } else { 0.0 } + 2.0
}

/// At the bottom left of the wide canvas: help and the settings, then who is there, and one more.
pub fn islands<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    if k.playing().is_some() {
        return;
    }
    let y = ui.window().1 - GAP - ISLAND_H;
    ui.row("foot", bx().gap(GAP).float(Float::At(GAP, y)), |ui| {
        ui.row("help", isle(BAR).enter(Enter::From(0.0, 14.0, 0.06)).h(ISLAND_H).mid().gap(2.0).pad_xy(6.0, 0.0), |ui| crate::rail::foot(k, ui, Float::Above(8.0)));
        if k.has_ai() {
            agents(k, ui)
        }
    });
}
fn agents<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let mut all = k.agents();
    // The faces keep their places when another conversation is looked at.
    all.truncate(MOST);
    all.sort_by_key(|a| a.number);
    let on = shown(k);
    ui.row("agents", isle(BAR).enter(Enter::From(0.0, 14.0, 0.09)).h(ISLAND_H).mid().gap(4.0).pad_xy(6.0, 0.0), |ui| {
        if all.is_empty() {
            face(ui, None, on == Some(None), agent::panel::CLAY, false, t("Show or hide AI"))
        }
        for a in all {
            let words = if a.title.is_empty() { a.name.to_string() } else { a.title.chars().take(60).collect() };
            face(ui, Some(a.number), on == Some(Some(a.number)), a.color, a.busy, &words)
        }
        ui.icon_button("new", Icon::Plus, 34.0, false, crate::Msg::WithAi(Msg::New)).tip(t("New conversation"), "");
    });
}

fn face(ui: &mut Ui<crate::Msg>, number: Option<u64>, on: bool, color: Ink, busy: bool, tip: &str) {
    let keys = if number.is_none() { crate::commands::keys_of(Command::Agent) } else { String::new() };
    ui.stack(("face", number.unwrap_or(0)), bx().size(34.0, 34.0).round(8.0).bg(if on { FIELD } else { Ink::CLEAR }).hover(FIELD), |ui| {
        ui.row("at", bx().size(34.0, 34.0).center(), |ui| person::face(ui, agent::panel::FACE, color, 26.0));
        if busy {
            ui.rect("busy", bx().size(10.0, 10.0).round(5.0).bg(ACCENT).border(BAR).border_w(2.0).float(Float::At(22.0, 22.0)));
        }
    })
    .on_click(crate::Msg::WithAi(Msg::Face(number)))
    .tip(tip, keys);
}
