// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The agents of a document one under the other, at the top of the chat: who, on what, and whether they work, wait
//! or have something to show. And the card that adds one, with its first task, its model and its rights.
use super::chat::{self, Chat, Part};
use super::panel::{EDGE_W, FREE};
use super::{crew, finished};
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, t};
use kalka_prefs::{Access, Web};
use kalka_ui::theme::*;
use kalka_ui::{Face, Field, Float, Icon, Item, Key, Mods, Ui, bx, txt};

pub(super) const POP: Pop = Pop::Setting("join");
const LINE_H: f32 = 40.0;
/// Lines seen at once.
const SEEN: f32 = 5.0;
const WEB: [(Web, &str); 3] = [(Web::Ask, "Ask first"), (Web::Off, "Blocked"), (Web::On, "Allowed")];

/// What one of a team may do, when it is not what the settings say.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Rights {
    pub access: Access,
    pub web: Web,
}

/// The card being filled.
#[derive(Default)]
pub(crate) struct State {
    task: String,
    /// Empty for the one the settings give to a team.
    model: String,
    rights: Option<Rights>,
    list: Option<&'static str>,
    /// Its field is another one each time the card opens.
    turn: u32,
}
#[derive(Clone, Debug)]
pub enum Msg {
    Open,
    Task(String),
    List(Option<&'static str>),
    Model(String),
    Free(Access),
    Web(Web),
    Add,
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(chat::Msg::Team(m))
}
fn most(k: &Kalka) -> usize {
    k.own.prefs.agents_at_once.clamp(2, 6) as usize
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    k.pop = Some(POP);
    let now = rights(k);
    let s = &mut k.agents.team;
    match m {
        Msg::Open => *s = State { turn: s.turn + 1, ..State::default() },
        Msg::Task(w) => s.task = w,
        Msg::List(l) => s.list = l,
        Msg::Model(id) => (s.model, s.list) = (id, None),
        Msg::Free(access) => (s.rights, s.list) = (Some(Rights { access, ..now }), None),
        Msg::Web(web) => (s.rights, s.list) = (Some(Rights { web, ..now }), None),
        Msg::Add => {
            k.pop = None;
            match crew::add(k, k.tab) {
                Ok(i) => {
                    k.agents.asked += 1;
                    let s = std::mem::take(&mut k.agents.team);
                    k.agents.team.turn = s.turn;
                    let c = &mut k.agents.chats[i];
                    (c.own, c.rights) = (s.model, s.rights);
                    chat::send(k, i, s.task, vec![])
                }
                Err(why) => k.notice = Some(why),
            }
        }
    }
}
fn rights(k: &Kalka) -> Rights {
    k.agents.team.rights.unwrap_or(Rights { access: k.own.prefs.access, web: k.own.prefs.web })
}

/// Where one of them stands: the words, whether the person is waited for, and whether it went wrong.
fn stand(k: &Kalka, c: Option<&Chat>, busy: bool) -> (&'static str, bool, bool) {
    let ended = |c: &Chat| c.turns.last().is_some_and(|t| matches!(t.parts.last(), Some(Part::End(_))));
    match c {
        Some(c) if c.asks() => ("To answer", true, false),
        _ if busy => ("Working", false, false),
        Some(c) if finished::waits(k, c.number) => ("To review", true, false),
        Some(c) if ended(c) => ("Stopped", false, true),
        _ => ("Ready", false, false),
    }
}

pub(super) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, crew: &[usize], on: usize) {
    let tab = k.now();
    let busy = crew.iter().filter(|w| k.agents.is_busy(tab, **w)).count();
    ui.col("team", bx().fill_w().pads(EDGE_W - 8.0, 0.0, EDGE_W - 8.0, 8.0), |ui| {
        ui.row("count", bx().fill_w().h(28.0).mid().gap(6.0).pads(8.0, 0.0, 3.0, 0.0), |ui| {
            ui.text(t("Agents at work"), txt(12.0).color(INK_MUTED).fill());
            ui.text(format!("{busy}/{}", most(k)), txt(12.0).color(INK_MUTED));
            ui.small_button("add", Icon::Plus, k.pop == Some(POP), msg(Msg::Open)).tip(t("Add an agent"), "");
        });
        ui.col("all", bx().fill_w().gap(2.0).max_h(SEEN * (LINE_H + 2.0) - 2.0).scroll(), |ui| crew.iter().for_each(|w| line(k, ui, *w, *w == on)));
    });
}
fn line<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, who: usize, on: bool) {
    let (tab, name) = (k.now(), crew::name(who));
    let busy = k.agents.is_busy(tab, who);
    // The one at work, when it has another conversation on screen.
    let c = k.agents.chats_of(tab).filter(|c| c.who == who && (!busy || c.is_busy())).max_by_key(|c| c.looked);
    let (words, waits, wrong) = stand(k, c, busy);
    let doing = c.filter(|c| c.is_busy()).map_or("", |c| c.worker.doing.as_str());
    let note = if doing.is_empty() { c.and_then(|c| c.turns.last()).map_or("", |t| t.asked.lines().next().unwrap_or("")) } else { doing };
    let b = bx().fill_w().h(LINE_H).mid().gap(9.0).pads(8.0, 0.0, 6.0, 0.0).round(8.0);
    let row = ui.row(name, if on { b.bg(FIELD) } else { b.hover(FIELD) }, |ui| {
        ui.stack("face", bx().size(22.0, 22.0).mid(), |ui| super::panel::face(ui, who, 22.0));
        ui.col("words", bx().fill_w(), |ui| {
            ui.text(name, txt(13.0).medium().line(17.0).fill());
            if !note.is_empty() {
                ui.text(note, txt(12.0).color(INK_MUTED).line(16.0).fill());
            }
        });
        // Pebble stays.
        if who != 0 && ui.hot() {
            ui.small_button("close", Icon::Close, false, crate::Msg::Chat(chat::Msg::Dismiss(who))).tip(say("Remove {0}", &[&name]), "");
            return;
        }
        ui.row("state", bx().mid().gap(6.0).pads(0.0, 0.0, 4.0, 0.0), |ui| {
            if busy && !waits {
                ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(crew::color(who)));
            }
            ui.text(t(words), txt(12.0).color(if waits { ACCENT_TEXT } else if wrong { DANGER } else { INK_MUTED }));
        });
    });
    row.on_click(crate::Msg::Chat(chat::Msg::Meet(who)));
}

/// The card, under the panel's head.
pub(super) fn card<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    if k.pop != Some(POP) {
        return;
    }
    let (s, models, now) = (&k.agents.team, k.models(), rights(k));
    let full = k.agents.makers(k.now()).len() >= most(k);
    ui.popover("join", Float::Under(0.0), bx().w(292.0).pad(14.0).gap(12.0), crate::Msg::Pop(None), |ui| {
        ui.col("head", bx().fill_w().gap(2.0), |ui| {
            ui.text(t("Add an agent"), txt(15.0).face(Face::Display).line(20.0).fill());
            ui.text(t("It works beside the others, in frames of its own."), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
        });
        if full {
            ui.text(say("This document has {0} agents, the most your settings allow.", &[&most(k)]), txt(13.0).line(18.0).wrap().fill());
            return;
        }
        ui.col("task", bx().fill_w().round(8.0).bg(FIELD).hover(FIELD_HOVER).pad_xy(10.0, 8.0), |ui| {
            let look = Field::new(txt(13.0).line(18.0)).lines().auto().hint(t("What should it do?")).at(bx().fill_w().min_h(54.0));
            ui.field(("task", s.turn), &s.task, look).on_text(|w| msg(Msg::Task(w))).on_key(Key::Enter, Mods::NONE, msg(Msg::Add));
        });
        let named = |id: &str| models.iter().find(|m| m.id == id).map(|m| m.name.as_str());
        ui.col("rights", bx().fill_w().gap(6.0), |ui| {
            pick(s, ui, "Model", named(&s.model).unwrap_or(t("As in the chat")), || {
                let own = |id: &str, name: String| Item::new(name, msg(Msg::Model(id.into()))).on(id == s.model);
                [own("", t("As in the chat").into())].into_iter().chain(models.iter().map(|m| own(&m.id, m.name.clone()))).collect()
            });
            let word = |a: Access| FREE.iter().find(|f| f.1 == a).map_or("", |f| t(f.0));
            pick(s, ui, "Rights", word(now.access), || FREE.map(|(_, a)| Item::new(word(a), msg(Msg::Free(a))).on(a == now.access)).into());
            let word = |w: Web| WEB.iter().find(|x| x.0 == w).map_or("", |x| t(x.1));
            pick(s, ui, "Internet access", word(now.web), || WEB.map(|(w, _)| Item::new(word(w), msg(Msg::Web(w))).on(w == now.web)).into());
        });
        ui.row("foot", bx().fill_w().gap(8.0), |ui| {
            ui.push();
            ui.text_button("no", t("Cancel"), false, crate::Msg::Pop(None));
            ui.text_button("add", t("Add"), true, msg(Msg::Add));
        });
    });
}
fn pick<'a>(s: &State, ui: &mut Ui<'a, crate::Msg>, name: &'static str, shown: &str, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.row(name, bx().fill_w().mid().gap(10.0), |ui| {
        ui.text(t(name), txt(13.0).fill());
        ui.stack("at", bx().w(150.0), |ui| {
            ui.choice("choice", shown, msg(Msg::List(Some(name))));
            if s.list == Some(name) {
                ui.menu("list", Float::UnderRight(4.0), 190.0, items(), msg(Msg::List(None)))
            }
        });
    });
}
