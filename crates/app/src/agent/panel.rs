// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The chat, in the left panel: who answers, what was said, and where to write.
use super::copy::{self, Msg as Copy};
use super::{crew, minds, past, team};
use super::moods::Choice;
use super::chat::{Chat, Did, Msg, Part, Step, Turn};
use crate::home::pictures;
use crate::shell::Pop;
use crate::voice::{self, To};
use crate::words::say;
use crate::{Kalka, feel, person, t};
use kalka_prefs::{Access, Reasoning};
use kalka_ui::theme::*;
use kalka_ui::{Align, Enter, Face, Field, Float, Icon, Item, Key, Mods, Ui, bx, txt};

pub(super) const EDGE_W: f32 = 14.0;
/// The one who answers, whatever its model.
pub(crate) const FACE: &str = "Pebble";
pub(crate) const CLAY: kalka_ui::Ink = kalka_ui::Ink::new(0xd97757, 0xc4613f);

/// What to begin with: they are put in the field, to be changed or sent.
const BLANK: [&str; 3] = ["A home page for a bakery", "A sign-up screen for a phone app", "A pricing page with three plans"];
const BEGUN: [&str; 3] = ["Add a page in the same style", "Make the phone version of the first screen", "Say what is hard to read, and correct it"];

fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(m)
}
fn open(k: &Kalka, name: &'static str) -> crate::Msg {
    crate::Msg::Pop((k.pop != Some(Pop::Setting(name))).then_some(Pop::Setting(name)))
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(tab) = k.tabs.get(k.tab) else { return };
    let chat = k.agents.chat_of(tab);
    let models = k.models();
    // Another document has another field: it does not slide from the place of this one.
    ui.col(("chat", std::sync::Arc::as_ptr(&tab.files) as usize), bx().fill(), |ui| {
        head(k, ui, chat, !models.is_empty());
        let crew = k.agents.crew(tab);
        if crew.len() > 1 {
            team::view(k, ui, &crew, chat.map_or(0, |c| c.who))
        }
        ui.hline();
        if models.is_empty() && chat.is_none_or(|c| c.turns.is_empty()) {
            connect(ui);
            return;
        }
        let begun = chat.filter(|c| !c.turns.is_empty());
        // It is in the middle until something is said, then goes down to make room for it.
        let at = if begun.is_some() { 1.0 } else { 0.0 };
        let slides = ui.ease("down", at, SLIDES) != at;
        let open = ui.ease("open", if k.sees_all_past() { 1.0 } else { 0.0 }, 0.3);
        match begun {
            Some(c) => said(k, ui, c),
            None => _ = ui.col("title", bx().fill_w().share_h(1.0 - 0.6 * open).justify(Align::End).pads(EDGE_W + 10.0, 14.0, EDGE_W + 10.0, 18.0).enter(Enter::Fade), |ui| {
                ui.text(asks(tab), txt(20.0).face(Face::Display).line(26.0).balanced().center());
            }),
        }
        composer(k, ui, chat, &models, if slides { SLIDES } else { 0.0 });
        if begun.is_none() {
            ui.col("under", bx().fill_w().share_h(1.3 + 0.6 * open).scroll().pads(EDGE_W, 6.0, EDGE_W, 14.0), |ui| {
                // Someone who began something goes on with it: the examples are for the first time.
                if past::view(k, ui) {
                    return;
                }
                let e = &tab.edit;
                for (i, s) in if e.doc.layers(e.body()).next().is_none() { BLANK } else { BEGUN }.into_iter().enumerate() {
                    past::line(ui, s, i, |ui| _ = ui.text(t(s), txt(13.0).fill())).on_click(msg(Msg::Start(s)));
                }
            });
        }
    });
}
/// How long the field takes from the middle of the panel to its foot.
const SLIDES: f32 = 0.44;
/// What the panel asks where nothing was said yet, about the document it is of.
fn asks(tab: &crate::Tab) -> String {
    if tab.path.is_none() && matches!(tab.edit.doc.name.as_str(), "" | "Untitled") {
        return t("What shall we design?").into();
    }
    let name = tab.name();
    let short: String = name.chars().take(32).collect();
    say("What shall we do in {0}?", &[&if short.len() < name.len() { short + "…" } else { short }])
}

/// The first agent, in person, wherever the app proposes to ask one.
pub(crate) fn creature<M>(ui: &mut Ui<'_, M>, side: f32) {
    ui.paint("creature", bx().size(side, side), |p, r| person::paint_creature(p, r, FACE, CLAY));
}
pub(crate) fn face(ui: &mut Ui<'_, crate::Msg>, who: usize, side: f32) {
    person::face(ui, crew::name(who), crew::color(who), side)
}

fn head<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, chat: Option<&'a Chat>, can: bool) {
    let who = chat.map_or(0, |c| c.who);
    ui.row("head", bx().fill_w().h(54.0).mid().gap(10.0).pads(EDGE_W, 0.0, EDGE_W - 5.0, 0.0), |ui| {
        // In the rail, it stands right beside its name.
        if k.is_wide() {
            ui.row("face", bx().size(30.0, 30.0).center().round(8.0).bg(FIELD), |ui| face(ui, who, 20.0));
        }
        ui.col("who", bx().fill_w().gap(1.0), |ui| {
            ui.row("name", bx().mid().gap(4.0), |ui| {
                ui.text(crew::name(who), txt(13.0).medium());
                ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
                if k.pop == Some(Pop::Setting("chats"))
                    && let Some(tab) = k.tabs.get(k.tab)
                {
                    ui.menu("menu", Float::Under(6.0), 220.0, chats(k, tab, chat), crate::Msg::Pop(None))
                }
            })
            .on_click(open(k, "chats"));
            ui.row("state", bx().fill_w().mid().gap(6.0), |ui| {
                let busy = chat.is_some_and(Chat::is_busy);
                let (dot, words) = match (can, busy) {
                    _ if chat.is_some_and(Chat::asks) => (ACCENT, t("Waiting for your answer")),
                    (false, _) => (INK_OFF, t("Not connected")),
                    (_, true) => (ACCENT, t("Working")),
                    _ => (kalka_ui::Ink::new(0x4fb477, 0x2f9e5f), t("Ready")),
                };
                ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(dot));
                ui.text(words, txt(12.0).color(INK_MUTED));
                if let Some(c) = chat.filter(|c| c.tokens > 0 && k.own.prefs.keep_usage) {
                    used(ui, c)
                }
            });
        });
        ui.stack("more", bx(), |ui| {
            ui.small_button("button", Icon::More, k.pop == Some(Pop::Setting("chat")), open(k, "chat")).tip(t("More"), "");
            if k.pop == Some(Pop::Setting("chat")) {
                let mut all = vec![Item::new(t("Add an agent…"), msg(Msg::Team(team::Msg::Open))).icon(Icon::User), Item::new(t("Automatic agents…"), msg(Msg::Auto(super::autos::Msg::Open))).icon(Icon::Clock), Item::LINE, Item::new(t("How agents work…"), msg(Msg::Rules)).icon(Icon::Sliders), Item::new(t("Models…"), msg(Msg::Connect)).icon(Icon::Plug)];
                if let Some(c) = chat.filter(|c| !c.turns.is_empty()) {
                    all.extend([Item::LINE, Item::new(t("Copy the conversation"), msg(Msg::Copy(Copy::All(c.number)))).icon(Icon::Copy), Item::new(t("Export the conversation…"), msg(Msg::Copy(Copy::Export(c.number)))).icon(Icon::Download), Item::new(t("Save the trace…"), msg(Msg::Trace(c.number))).icon(Icon::Code), Item::new(t("Delete this conversation"), msg(Msg::Forget(c.number))).icon(Icon::Trash).danger()])
                }
                if who != 0 {
                    all.push(Item::new(say("Remove {0}", &[&crew::name(who)]), msg(Msg::Dismiss(who))).icon(Icon::Close).danger())
                }
                ui.menu("menu", Float::UnderRight(4.0), 210.0, all, crate::Msg::Pop(None))
            }
        });
        ui.small_button("new", Icon::Plus, false, msg(Msg::New)).tip(t("New conversation"), "");
        team::card(k, ui)
    });
}
/// What the conversation took so far; the rest is where all is counted.
fn used(ui: &mut Ui<'_, crate::Msg>, c: &Chat) {
    let tokens = crate::settings::short(c.tokens);
    let about = match c.cost {
        Some(cost) => say("This conversation so far, about {0} at the prices the makers publish", &[&crate::settings::price(cost)]),
        None => t("This conversation so far").into(),
    };
    ui.row("used", bx().round(4.0).hover(FIELD).pad_xy(4.0, 0.0), |ui| {
        ui.text(say("{0} tokens", &[&tokens]), txt(12.0).color(INK_FAINT));
    })
    .on_click(msg(Msg::Usage))
    .tip(about, "");
}
fn chats(k: &Kalka, tab: &crate::Tab, now: Option<&Chat>) -> Vec<Item<crate::Msg>> {
    let mut all: Vec<Item<crate::Msg>> = vec![Item::title(t("Conversations"))];
    let mut list: Vec<&Chat> = k.agents.chats_of(tab).filter(|c| !c.turns.is_empty() && c.who == now.map_or(0, |n| n.who)).collect();
    list.reverse();
    all.extend(list.iter().map(|c| Item::new(c.title().chars().take(40).collect::<String>(), msg(Msg::Look(c.number))).on(now.is_some_and(|n| n.number == c.number))));
    if list.is_empty() {
        all.push(Item::new(t("None yet"), msg(Msg::New)).off(true))
    }
    all.push(Item::LINE);
    all.push(Item::new(t("New conversation"), msg(Msg::New)).icon(Icon::Plus));
    all
}

/// Nobody can answer yet.
fn connect(ui: &mut Ui<'_, crate::Msg>) {
    ui.col("connect", bx().fill().gap(12.0).pad(EDGE_W), |ui| {
        ui.text(t("To chat, connect an AI provider first."), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
        for (key, icon, name, about) in [
            ("programs", Icon::Monitor, "Coding agents installed here", "Claude Code, Codex, Gemini CLI or Pi. Install one and sign in once in a terminal: it shows up here."),
            ("keys", Icon::Key, "API accounts", "Paste a key from Anthropic, OpenAI, Google, OpenRouter, or the address of your own server."),
        ] {
            ui.row(key, bx().fill_w().mid().gap(10.0).pad(12.0).round(10.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.row("icon", bx().size(32.0, 32.0).center().round(8.0).bg(FIELD), |ui| {
                    ui.icon(icon, 16.0, INK_LABEL);
                });
                ui.col("words", bx().fill_w().gap(2.0), |ui| {
                    ui.text(t(name), txt(13.0).medium().line(18.0).wrap().fill());
                    ui.text(t(about), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
                });
                ui.icon(Icon::Chevron, 14.0, INK_FAINT);
            })
            .on_click(msg(Msg::Connect));
        }
        ui.push();
        ui.row("rules", bx().fill_w().h(28.0).center().round(6.0).hover(FIELD), |ui| {
            ui.text(t("Advanced settings"), txt(13.0).color(INK_MUTED));
        })
        .on_click(msg(Msg::Rules));
    });
}

fn said<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, c: &'a Chat) {
    let key = ("said", c.number);
    ui.stay_at_end(key, c.at_end.take());
    ui.col(key, bx().fill().scroll().gap(14.0).pads(EDGE_W, 14.0, EDGE_W, 14.0), |ui| {
        for (i, turn) in c.turns.iter().enumerate() {
            let asked = !copy::has_answer(turn);
            ui.col(i, bx().fill_w().gap(10.0), |ui| one(k, ui, c, i, turn)).on_right(move |(x, y)| crate::Msg::Pop(Some(Pop::Said(i, asked, x, y))));
        }
    })
    .reads();
    if let Some(Pop::Said(i, asked, x, y)) = k.pop {
        let mut all = vec![Item::new(t("Copy the message"), msg(Msg::Copy(Copy::Message(i, asked)))).icon(Icon::Copy)];
        if !ui.chosen_words().is_empty() {
            all.insert(0, Item::new(t("Copy"), msg(Msg::Copy(Copy::Chosen))).icon(Icon::Copy))
        }
        ui.menu("said-menu", Float::Window(x, y), 190.0, all, crate::Msg::Pop(None))
    }
}
/// The button that copies a message: there when the pointer is on it, without moving anything.
fn copies(ui: &mut Ui<'_, crate::Msg>, key: &'static str, i: usize, asked: bool) {
    ui.small_button(key, Icon::Copy, false, msg(Msg::Copy(Copy::Message(i, asked)))).tip(t("Copy the message"), "");
}
fn one<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, c: &'a Chat, i: usize, turn: &'a Turn) {
    let hot = ui.hot();
    if !turn.asked.is_empty() {
        // What was just sent goes up from the field: the first message from the middle of the panel.
        let b = bx().fill_w().align(Align::End).pads(28.0, 0.0, 0.0, 0.0);
        let sent = c.is_busy() && i + 1 == c.turns.len();
        ui.col("asked", if sent { b.enter(Enter::From(0.0, if i == 0 { 180.0 } else { 28.0 }, 0.0)) } else { b }, |ui| {
            ui.col("words", bx().pad_xy(12.0, 8.0).round(12.0).bg(if turn.waits { HOVER } else { PILL }), |ui| {
                ui.text(turn.asked.as_str(), txt(13.0).line(19.0).color(if turn.waits { INK_MUTED } else { INK }).wrap());
                if hot {
                    ui.stack("copy", bx().float(Float::At(-28.0, 5.0)).pads(0.0, 0.0, 4.0, 0.0), |ui| copies(ui, "button", i, true));
                }
            })
            .on_right(move |(x, y)| crate::Msg::Pop(Some(Pop::Said(i, true, x, y))));
        });
    }
    if turn.pictured > 0 {
        ui.row("pictures", bx().fill_w().justify(Align::End).mid().gap(6.0), |ui| {
            ui.icon(Icon::Image, 14.0, INK_FAINT);
            ui.text(say("Pictures: {0}", &[&turn.pictured]), txt(12.0).color(INK_FAINT));
        });
    }
    if turn.waits {
        ui.row("waits", bx().fill_w().justify(Align::End), |ui| {
            ui.text(t("Sent when this answer ends"), txt(12.0).color(INK_FAINT));
        });
        return;
    }
    let busy = c.is_busy() && c.turns[i + 1..].iter().all(|t| t.waits);
    let going = busy && !c.asks();
    let goes = c.goes_back().filter(|_| i + 1 == c.turns.len());
    let (can_go, is_back) = (goes.is_some(), goes == Some(true));
    let room = crate::Spots::of(k, ui.window()).left.map_or(304.0, |r| r.w) - 30.0;
    let mut from = 0;
    // A question parts the answer: what came before it, then what its choice brought.
    while from <= turn.parts.len() {
        let asks = turn.parts[from..].iter().position(|p| matches!(p, Part::Question { .. })).map(|n| from + n);
        let to = asks.unwrap_or(turn.parts.len());
        // The first message goes by there on its way up.
        let b = bx().fill_w().gap(10.0);
        let b = if i == 0 && going { b.enter(Enter::From(0.0, 8.0, 0.3)) } else { b };
        ui.col(("stretch", from), b, |ui| stretch(k, ui, c, i, from..to, going && asks.is_none()));
        // Last, by the field: what is looked at first is not under all that is said of it.
        if asks.is_none() && !going {
            c.changes.view(ui, &k.agents.plays, c.number, i, is_back, room)
        }
        let Some(n) = asks else { break };
        if let Part::Question { text, options, picked } = &turn.parts[n] {
            question(ui, n, c, text, options, picked.as_deref(), i + 1 == c.turns.len())
        }
        from = n + 1
    }
    if can_go {
        ui.row("after", bx().fill_w().h(30.0).gap(4.0).pads(0.0, 2.0, 0.0, 0.0), |ui| {
            // Not before the pictures: they would push these buttons from under the pointer.
            if c.changes.are_coming() {
                return;
            }
            if is_back { small(ui, "back", Icon::Redo, "Redo changes", msg(Msg::Back(false))) } else { small(ui, "back", Icon::Undo, "Undo changes", msg(Msg::Back(true))) }
            if !is_back {
                // In a narrow panel, one word, then its sign alone: the words of the first come first, then the copy at the end.
                let first = ui.width(t("Undo changes"), txt(12.0)) + 2.0 * 38.0 + 3.0 * 4.0 + 28.0;
                let words = ["Review design", "Review"].into_iter().find(|w| first + ui.width(t(w), txt(12.0)) <= room);
                let ask = crate::Msg::Do(crate::Command::Review);
                if let Some(words) = words {
                    small_with(ui, "review", Icon::Review, words, ask).tip(t(super::under::REVIEWS), "");
                } else {
                    ui.row("review", bx().h(28.0).mid(), |ui| drop(ui.small_button("ask", Icon::Review, false, ask).tip(t(super::under::REVIEWS), "")));
                }
            }
            if copy::has_answer(turn) {
                ui.push();
                ui.row("copy", bx().h(28.0).mid(), |ui| copies(ui, "button", i, false));
            }
        });
    } else if !going && copy::has_answer(turn) {
        ui.row("copy", bx().fill_w().h(24.0).pads(0.0, 0.0, 0.0, 0.0), |ui| {
            if hot || i + 1 == c.turns.len() {
                ui.stack("moved", bx().float(Float::At(-5.0, 0.0)), |ui| copies(ui, "button", i, false));
            }
        });
    }
}
fn small(ui: &mut Ui<'_, crate::Msg>, key: &str, icon: Icon, words: &'static str, m: crate::Msg) {
    small_with(ui, key, icon, words, m);
}
fn small_with<'a, 'u>(ui: &'u mut Ui<'a, crate::Msg>, key: &str, icon: Icon, words: &'static str, m: crate::Msg) -> kalka_ui::On<'u, 'a, crate::Msg> {
    ui.row(key, bx().h(28.0).mid().gap(6.0).pad_xy(9.0, 0.0).round(8.0).bg(FIELD).hover(FIELD_HOVER).enter(Enter::From(0.0, 4.0, 0.0)), |ui| {
        ui.icon(icon, 14.0, INK_LABEL);
        ui.text(t(words), txt(12.0));
    })
    .on_click(m)
}
/// A part of an answer without a question in it: what it says, then how it got there, folded in a line, then
/// what it is doing now.
fn stretch<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, c: &'a Chat, i: usize, at: std::ops::Range<usize>, going: bool) {
    let turn = &c.turns[i];
    let parts = &turn.parts[at.clone()];
    let done = |p: &Part| matches!(p, Part::Step(s) if s.state != Did::Doing);
    let said = copy::said(parts);
    // What it is at: steps not done yet, or a thought being written.
    let thinks = going && matches!(parts.last(), Some(Part::Thought { .. }));
    let now: Vec<usize> = (0..parts.len()).filter(|n| going && (matches!(&parts[*n], Part::Step(s) if s.state == Did::Doing) || thinks && n + 1 == parts.len())).collect();
    let folded: Vec<usize> = (0..parts.len()).filter(|n| !said.contains(n) && !now.contains(n) && !matches!(parts[*n], Part::End(_))).collect();
    for n in &said {
        if let Part::Words(w) = &parts[*n] {
            words(ui, at.start + n, w)
        }
    }
    let line = |ui: &mut Ui<'a, crate::Msg>, n: usize| match &parts[n] {
        Part::Words(w) => words(ui, at.start + n, w),
        Part::Thought { words, open } => thought(ui, (i, at.start + n), words, open.unwrap_or(k.own.prefs.reasoning == Reasoning::Open)),
        Part::Step(s) => step(ui, c, at.start + n, s),
        _ => {}
    };
    match folded.as_slice() {
        [] => {}
        [n] => line(ui, *n),
        all => {
            let open = turn.open.unwrap_or(k.own.prefs.reasoning == Reasoning::Open);
            let steps: Vec<&Step> = all.iter().filter_map(|n| if let Part::Step(s) = &parts[*n] { Some(s) } else { None }).collect();
            ui.col(("steps", at.start), bx().fill_w().gap(8.0), |ui| {
                ui.row("line", bx().h(20.0).mid().gap(6.0), |ui| {
                    match steps.as_slice() {
                        [] => drop(ui.text(t("Thought"), txt(13.0).color(INK_MUTED))),
                        [s] => {
                            ui.text(doing(c, &s.tool).1, txt(13.0).color(INK_MUTED));
                            if !s.on.is_empty() {
                                ui.text(s.on.chars().take(24).collect::<String>(), txt(13.0).color(INK_FAINT));
                            }
                        }
                        all => {
                            ui.text(say("{0} steps", &[&all.len()]), txt(13.0).color(INK_MUTED));
                        }
                    }
                    if let Some(d) = turn.took.filter(|d| !going && d.as_secs() > 0 && at.end == turn.parts.len()) {
                        ui.text(long(d.as_secs()), txt(13.0).color(INK_FAINT));
                    }
                    ui.fold_mark(open, 12.0, INK_FAINT);
                })
                .on_click(msg(Msg::Steps(i, !open)));
                if open {
                    ui.row("all", bx().fill_w(), |ui| {
                        // A line beside them, as they are one thing.
                        ui.col("side", bx().w(15.0).fill_h(), |ui| {
                            ui.rect("line", bx().w(1.0).fill_h().bg(EDGE));
                        });
                        ui.col("list", bx().fill_w().gap(8.0), |ui| all.iter().for_each(|n| line(ui, *n)));
                    });
                }
            });
        }
    }
    if going {
        if now.is_empty() {
            alive(ui, "now", if parts.last().is_none_or(done) { (Icon::Brain, t("Thinking").into()) } else { (Icon::Pencil, t("Writing").into()) }, "", Some(c.seconds()));
        }
        for (x, n) in now.iter().enumerate() {
            let seconds = (x + 1 == now.len()).then(|| c.seconds());
            match &parts[*n] {
                Part::Step(s) => alive(ui, ("now", *n), doing(c, &s.tool), &s.on, seconds),
                Part::Thought { words, open } => {
                    let shown = open.unwrap_or(k.own.prefs.reasoning != Reasoning::Folded);
                    ui.col(("now", *n), bx().fill_w().gap(8.0), |ui| {
                        ui.stack("line", bx().fill_w(), |ui| alive(ui, "now", (Icon::Brain, t("Thinking").into()), "", seconds)).on_click(msg(Msg::Unfold(i, at.start + n)));
                        if shown {
                            ui.text(words.trim(), txt(12.0).color(INK_MUTED).line(18.0).wrap().fill());
                        }
                    });
                }
                _ => {}
            }
        }
    }
    for (n, p) in parts.iter().enumerate() {
        let Part::End(why) = p else { continue };
        ui.col(("end", n), bx().fill_w().gap(10.0).pad(12.0).round(10.0).bg(FIELD), |ui| {
            ui.row("why", bx().fill_w().gap(8.0), |ui| {
                ui.row("icon", bx().h(18.0).mid(), |ui| {
                    ui.icon(Icon::AlertCircle, 14.0, INK_LABEL);
                });
                ui.text(why.as_str(), txt(13.0).line(18.0).wrap().fill());
            });
            if !c.is_busy() && i + 1 == c.turns.len() {
                ui.row("again", bx().pads(22.0, 0.0, 0.0, 0.0), |ui| small(ui, "button", Icon::Redo, "Try again", msg(Msg::Again)));
            }
        });
    }
}
/// A time, as short as it can be said.
pub(super) fn long(s: u64) -> String {
    if s < 60 { say("{0} s", &[&s]) } else { say("{0} min {1} s", &[&(s / 60), &(s % 60)]) }
}
/// What it is doing at this moment.
fn alive(ui: &mut Ui<'_, crate::Msg>, key: impl std::hash::Hash, (icon, what): (Icon, std::borrow::Cow<'static, str>), on: &str, seconds: Option<u64>) {
    ui.row(key, bx().fill_w().h(40.0).mid().gap(8.0).pads(11.0, 0.0, 12.0, 0.0).round(10.0).bg(FIELD), |ui| {
        // It breathes, once a second.
        let a = ui.ease("breath", 0.4 + 0.6 * (seconds.unwrap_or(0) % 2) as f32, 0.8);
        ui.icon(icon, 16.0, ACCENT_TEXT.fade(a));
        ui.text(what, txt(13.0).medium());
        ui.text(on, txt(13.0).color(INK_MUTED).fill());
        if let Some(s) = seconds {
            ui.text(long(s), txt(12.0).color(INK_FAINT));
        }
    });
}
fn thought<'a>(ui: &mut Ui<'a, crate::Msg>, (i, n): (usize, usize), words: &'a str, shown: bool) {
    ui.col(n, bx().fill_w().gap(6.0), |ui| {
        ui.row("line", bx().h(20.0).mid().gap(6.0), |ui| {
            ui.icon(Icon::Brain, 14.0, INK_FAINT);
            ui.text(t("Thought"), txt(13.0).color(INK_MUTED));
            ui.fold_mark(shown, 12.0, INK_FAINT);
        })
        .on_click(msg(Msg::Unfold(i, n)));
        if shown {
            ui.row("words", bx().fill_w().pads(20.0, 0.0, 0.0, 0.0), |ui| {
                ui.text(words.trim(), txt(12.0).color(INK_MUTED).line(18.0).wrap().fill());
            });
        }
    });
}

/// What it asks, and the choices; once answered, only the answer.
fn question<'a>(ui: &mut Ui<'a, crate::Msg>, n: usize, c: &'a Chat, text: &'a str, options: &'a [Choice], picked: Option<&'a str>, open: bool) {
    ui.col(n, bx().fill_w().gap(8.0), |ui| {
        let (first, rest) = text.split_once('\n').unwrap_or((text, ""));
        if let Some(p) = picked {
            ui.text(first, txt(13.0).line(19.0).color(INK_MUTED).wrap().fill());
            ui.row("answer", bx().fill_w().gap(8.0), |ui| {
                ui.row("icon", bx().h(19.0).mid(), |ui| {
                    ui.icon(if p.is_empty() { Icon::Close } else { Icon::Tick }, 14.0, INK_LABEL);
                });
                ui.text(if p.is_empty() { t("Not answered") } else { p }, txt(13.0).medium().line(19.0).wrap().fill());
            });
            return;
        }
        ui.text(first, txt(14.0).semibold().line(20.0).wrap().fill());
        if !rest.is_empty() {
            ui.col("rest", bx().fill_w().pad_xy(10.0, 8.0).round(8.0).bg(FIELD), |ui| {
                ui.text(rest, txt(12.0).mono().line(18.0).wrap().fill());
            });
        }
        // Past the last turn, the answer is the message that follows.
        for (i, o) in options.iter().enumerate().filter(|_| open) {
            let lit = picked.is_none() && c.lit() == Some(i);
            let b = bx().fill_w().round(12.0).bg(if lit { FIELD_HOVER } else { FIELD }).hover(FIELD_HOVER).border(if lit { ACCENT } else { kalka_ui::Ink::CLEAR });
            ui.col(("option", i), if o.mood.is_some() { b.pad(5.0).gap(0.0) } else { b.pad_xy(12.0, 10.0).gap(2.0) }, |ui| {
                if let Some(m) = &o.mood {
                    c.moods.view(ui, o, m)
                } else {
                    c.photos.view(ui, i);
                    ui.text(o.label.as_str(), txt(13.0).medium().line(18.0).wrap().fill());
                }
                if !o.about.is_empty() {
                    let b = if o.mood.is_some() { bx().fill_w().pads(9.0, 7.0, 9.0, 5.0) } else { bx().fill_w() };
                    ui.col("about", b, |ui| {
                        ui.text(o.about.as_str(), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
                    });
                }
            })
            .on_click(msg(Msg::Pick(o.label.clone())));
        }
    });
}

/// What a step does, in a word or two.
pub(super) fn doing(c: &Chat, tool: &str) -> (Icon, std::borrow::Cow<'static, str>) {
    if let Some(s) = super::linked::name(c, tool) {
        return (Icon::Globe, s.into());
    }
    let (icon, what) = match tool {
        "write_html" => (Icon::Frame, "Draw"),
        "edit_html" | "batch_update" => (Icon::Pencil, "Change"),
        "get_screenshot" => (Icon::Eye, "Look at the design"),
        "clone_node" => (Icon::Duplicate, "Copy"),
        "delete_node" => (Icon::Trash, "Delete layers"),
        "set_variable" => (Icon::Palette, "Change variables"),
        "update_css_class" => (Icon::Palette, "Change a class"),
        "write_component" => (Icon::Component, "Write a component"),
        "use_component" => (Icon::Component, "Use components"),
        "generate_image" => (Icon::AiImage, "Generate an image"),
        "generate_svg" => (Icon::AiDrawing, "Generate an SVG"),
        "vectorize_image" => (Icon::AiDrawing, "Vectorize image"),
        "find_photo" => (Icon::Image, "Add a photo"),
        "find_icons" => (Icon::Search, "Look for icons"),
        "Read" | "Glob" | "Grep" => (Icon::Folder, "Read files"),
        "Edit" | "Write" | "NotebookEdit" => (Icon::Pencil, "Change a file"),
        "Bash" => (Icon::Code, "Run a command"),
        "WebFetch" => (Icon::Globe, "Look at a site"),
        "WebSearch" => (Icon::Globe, "Search the web"),
        "arrange_layers" => (Icon::Frame, "Arrange layers"),
        "check_design" => (Icon::Eye, "Check the design"),
        "get_code" => (Icon::Code, "Read the code"),
        "export_layers" => (Icon::Download, "Export"),
        "find_fonts" => (Icon::Search, "Look for fonts"),
        "add_font" => (Icon::Letter, "Add a font"),
        "add_screen_sizes" => (Icon::Phone, "Tablet and phone versions"),
        "find_library_components" => (Icon::Search, "Search the libraries"),
        "add_library_component" => (Icon::Component, "Add a component"),
        "import_website" => (Icon::Globe, "Import a web page"),
        "delete_variables" | "import_tokens" => (Icon::Palette, "Change variables"),
        "undo" | "redo" => (Icon::Undo, "Go back"),
        kalka_agent::SHARE => (Icon::User, "Share the work"),
        "reply_to_comment" => (Icon::Comment, "Answer a comment"),
        super::project::TOOL => (Icon::Brief, "Note in the project"),
        "animate_layers" => (Icon::Play, "Animate"),
        "set_interactions" => (Icon::Click, "Set interactions"),
        super::after::LINKS => (Icon::Link, "Link screens"),
        super::after::WIDTHS => (Icon::Phone, "Tablet and phone versions"),
        kalka_agent::REVIEW => (Icon::Review, "Pin its notes"),
        "set_launch_details" => (Icon::Globe, "Change launch details"),
        "add_comment" => (Icon::Comment, "Leave a comment on a layer"),
        "get_site" => (Icon::Globe, "Look at your site"),
        "open_site_page" => (Icon::Globe, "Open a page"),
        "get_site_contents" => (Icon::Folder, "Read the contents"),
        "bind_to_data" => (Icon::Link, "Change the data"),
        "style_whole_site" => (Icon::Palette, "Change the whole site"),
        "get_site_changes" => (Icon::Search, "Check the changes"),
        "drop_site_changes" => (Icon::Undo, "Take back changes"),
        "create_site_page" => (Icon::Plus, "Ask for a new page"),
        kalka_agent::PROJECT => (Icon::Folder, "Make a project"),
        "review_site_changes" => (Icon::Eye, "Show the changes"),
        t if kalka_agent::changing().any(|c| c == t) => (Icon::Pencil, "Change"),
        _ => (Icon::Search, "Read the document"),
    };
    (icon, t(what).into())
}
fn step(ui: &mut Ui<'_, crate::Msg>, c: &Chat, n: usize, s: &Step) {
    let (icon, what) = doing(c, &s.tool);
    ui.row(n, bx().fill_w().h(20.0).mid().gap(6.0), |ui| {
        ui.icon(icon, 14.0, if s.state == Did::Doing { ACCENT_TEXT } else { INK_FAINT });
        ui.text(what, txt(13.0).color(if s.state == Did::Doing { INK } else { INK_MUTED }));
        ui.text(s.on.as_str(), txt(13.0).color(INK_FAINT).fill());
        match s.state {
            Did::Doing => {}
            Did::Done => drop(ui.icon(Icon::Tick, 12.0, INK_FAINT)),
            Did::Failed => drop(ui.icon(Icon::Close, 12.0, INK_FAINT)),
        }
    });
}

/// The answer's words: paragraphs, titles, lists and code, without the signs that mark them.
fn words(ui: &mut Ui<'_, crate::Msg>, n: usize, all: &str) {
    ui.col(n, bx().fill_w().gap(8.0), |ui| {
        let mut code: Option<String> = None;
        let mut quote = String::new();
        let plain = |s: &str| s.replace("**", "").replace("__", "").replace('`', "");
        let mut run = String::new();
        let flush = |ui: &mut Ui<'_, crate::Msg>, run: &mut String| {
            if !run.trim().is_empty() {
                ui.text(plain(run.trim()), txt(13.0).line(20.0).wrap().fill());
            }
            run.clear()
        };
        for l in all.trim().lines() {
            let at = l.as_ptr() as usize - all.as_ptr() as usize;
            // Words to be used elsewhere are often given as a quote.
            if code.is_none() {
                if let Some(q) = l.trim_start().strip_prefix('>') {
                    flush(ui, &mut run);
                    quote.push_str(q.strip_prefix(' ').unwrap_or(q));
                    quote.push('\n');
                    continue;
                }
                if !quote.is_empty() {
                    block(ui, at, plain(&std::mem::take(&mut quote)), false)
                }
            }
            if l.trim_start().starts_with("```") {
                flush(ui, &mut run);
                match code.take() {
                    Some(c) => block(ui, at, c, true),
                    None => code = Some(String::new()),
                }
                continue;
            }
            if let Some(c) = &mut code {
                c.push_str(l);
                c.push('\n');
                continue;
            }
            let s = l.trim();
            let item = s.strip_prefix("- ").or_else(|| s.strip_prefix("* ")).or_else(|| s.strip_prefix("• "));
            if let Some(i) = item {
                flush(ui, &mut run);
                ui.row(("item", at), bx().fill_w().gap(8.0), |ui| {
                    ui.row("mark", bx().size(4.0, 20.0).center(), |ui| {
                        ui.rect("dot", bx().size(4.0, 4.0).round(2.0).bg(INK_FAINT));
                    });
                    ui.text(plain(i), txt(13.0).line(20.0).wrap().fill());
                });
            } else if s.starts_with('#') {
                flush(ui, &mut run);
                ui.text(plain(s.trim_start_matches('#').trim()), txt(13.0).semibold().line(20.0).wrap().fill());
            } else if s.is_empty() {
                flush(ui, &mut run)
            } else {
                if !run.is_empty() {
                    run.push('\n')
                }
                run.push_str(s)
            }
        }
        flush(ui, &mut run);
        if let Some(c) = code {
            block(ui, all.len(), c, true)
        }
        if !quote.is_empty() {
            block(ui, all.len(), plain(&quote), false)
        }
    });
}
/// Code, or words given apart: what is there to be taken, in one click.
fn block(ui: &mut Ui<'_, crate::Msg>, at: usize, c: String, code: bool) {
    let c = c.trim_end();
    ui.row(("block", at), bx().fill_w().gap(4.0).pads(10.0, 4.0, 4.0, 4.0).round(8.0).bg(FIELD).clip(), |ui| {
        ui.col("words", bx().fill_w().pad_xy(0.0, if code { 4.0 } else { 3.0 }), |ui| {
            ui.text(c, if code { txt(12.0).mono().line(18.0) } else { txt(13.0).line(20.0) }.wrap().fill());
        });
        ui.small_button("copy", Icon::Copy, false, msg(Msg::Copy(Copy::Words(c.into())))).tip(t("Copy"), "");
    });
}

/// How much a model thinks, as the services name it.
pub(super) const FREE: [(&str, Access); 4] = [("Look only", Access::Look), ("Ask first", Access::Ask), ("Auto", Access::Auto), ("Full access", Access::Full)];

fn composer<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, chat: Option<&'a Chat>, models: &[crate::settings::Choice], slides: f32) {
    let typing = chat.map_or("", |c| c.typing.as_str());
    let busy = chat.is_some_and(Chat::is_busy);
    let picked = k.now().edit.picked().len();
    let to = To::Chat(chat.map_or(0, |c| c.number));
    let voiced = voice::keys(k, to);
    let offer = super::skills::offer(k, typing);
    ui.col("foot", bx().fill_w().pads(10.0, 0.0, 10.0, 10.0).settles_in(slides), |ui| {
        voice::other(k, ui, to, 10.0);
        super::linked::offer(k, ui, chat.is_some_and(|c| !c.turns.is_empty()));
        let (lit, pale) = (voice::lights(k, ui, to), voice::pale(k, ui, to));
        ui.col("box", feel::lit(bx().fill_w().round(12.0), lit), |ui| {
            feel::room(ui, "of", if picked > 0 { 26.0 } else { 0.0 }, |ui| {
                if picked == 0 {
                    return;
                }
                ui.row("on", bx().fill_w().h(26.0).mid().gap(6.0).pads(12.0, 6.0, 12.0, 0.0), |ui| {
                    ui.icon(Icon::Cursor, 12.0, ACCENT_TEXT);
                    let one = k.now().edit.picked()[0];
                    let words = if picked == 1 { k.now().edit.doc.layer_name(one).to_string() } else { say("{0} layers", &[&picked]) };
                    ui.text(words, txt(12.0).color(INK_MUTED).fill());
                });
            });
            if let Some(o) = &offer {
                o.view(ui)
            }
            pictures::view(&k.agents.pictures, ui, 12.0, |i| msg(Msg::TakeOff(i)));
            super::point::view(k, ui);
            super::takes::chip(k, ui);
            ui.col("scroll", bx().fill_w().min_h(48.0).max_h(180.0).pads(12.0, 10.0, 12.0, 6.0).scroll(), |ui| {
                // Another field for each message: the last one keeps what was typed while it has the keyboard.
                let n = (k.agents.asked, chat.map_or((0, 0), |c| (c.number, c.turns.len())));
                let f = ui.field(("ask", n), typing, { let f = Field::new(txt(13.0).line(20.0)).lines().coming(pale); if k.welcome.is_open() { f } else { f.auto() } }.hint(t(if chat.is_some_and(Chat::asks) { "Or answer in your words…" } else { "Ask for a design or a change…" })).at(bx().fill_w().min_h(32.0)))
                    .on_text(|s| msg(Msg::Typed(s)))
                    .on_paste(msg(Msg::Paste))
                    .on_held(crate::Msg::Voice(voice::Msg::Listen(to)), crate::Msg::Voice(voice::Msg::Done))
                    .on_focus(|here| msg(Msg::Near(here)));
                let enter = voiced.as_ref().map_or(msg(Msg::Send), |v| v.0.clone());
                let f = if let Some((_, leave)) = &voiced { f.on_key(Key::Esc, Mods::NONE, leave.clone()) } else { f };
                match &offer {
                    Some(o) => o.keys(f, enter),
                    None => {
                        // With nothing typed, the arrows and Enter answer by a choice.
                        let choices = chat.filter(|_| typing.is_empty()).map_or(&[][..], Chat::choices);
                        let lit = chat.and_then(Chat::lit).and_then(|l| choices.get(l));
                        let f = if choices.is_empty() { f } else { f.on_key(Key::Up, Mods::NONE, msg(Msg::Lit(-1))).on_key(Key::Down, Mods::NONE, msg(Msg::Lit(1))) };
                        f.on_key(Key::Enter, Mods::NONE, lit.map_or(enter, |o| msg(Msg::Pick(o.label.clone()))))
                    }
                };
            });
            let bar = ui.row("bar", bx().fill_w().h(40.0).mid().gap(6.0).pads(8.0, 0.0, 8.0, 4.0), |ui| {
                if voice::bar(k, ui, to, 36.0) {
                    return;
                }
                super::linked::plus(k, ui, chat);
                let now = chat.map_or_else(|| k.chosen_model(), |c| k.model_of(c));
                let name = models.iter().find(|m| m.id == now).map_or("", |m| m.name.as_str());
                let style = txt(12.0).color(INK_MUTED);
                // A long name leaves their room to the other buttons, which take this much.
                let others = if busy { 234.0 } else { 200.0 };
                let room = (crate::Spots::of(k, ui.window()).left.map_or(300.0, |r| r.w) - others).max(36.0);
                let whole = ui.width(name, style).ceil();
                let wide = whole.min(room);
                let look = bx().h(26.0).mid().gap(4.0).pad_xy(6.0, 0.0).round(6.0).hover(FIELD);
                let model = ui.row("model", if minds::is_open(k) { look.bg(FIELD) } else { look }, |ui| {
                    ui.row("name", bx().w(wide), |ui| _ = ui.text(name, style.fill()));
                    ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
                    minds::view(k, ui, Float::Above(6.0), |id| msg(Msg::Model(id)), vec![super::takes::choices(k), Item::new(t("Models…"), msg(Msg::Connect))])
                })
                .on_click(minds::turn(k));
                if whole > room && !minds::is_open(k) {
                    model.tip(name, "");
                }
                let free = chat.map_or(k.own.prefs.access, |c| c.prefs(&k.own.prefs).access);
                let button = ui.row("free", bx().size(26.0, 26.0).center().round(6.0).hover(FIELD), |ui| {
                    let icon = |a| match a {
                        Access::Look => Icon::Eye,
                        Access::Full => Icon::Open,
                        _ => Icon::Shield,
                    };
                    ui.icon(icon(free), 14.0, INK_MUTED);
                    if k.pop == Some(Pop::Setting("chat-free")) {
                        let all = FREE.map(|(words, a)| Item::new(t(words), msg(Msg::Free(a))).icon(icon(a)).on(a == free));
                        let mut all = Vec::from(all);
                        all.extend([Item::LINE, Item::new(t("How agents work…"), msg(Msg::Rules))]);
                        ui.menu("menu", Float::Above(6.0), 190.0, all, crate::Msg::Pop(None))
                    }
                })
                .on_click(open(k, "chat-free"));
                // Its words would lie over the menu.
                if k.pop != Some(Pop::Setting("chat-free")) {
                    button.tip(t("How free the agent is"), "");
                }
                ui.push();
                voice::button(ui, to);
                let ready = !typing.trim().is_empty() || !k.agents.pictures.is_empty();
                if busy {
                    feel::stop(ui, msg(Msg::Stop)).tip(t("Stop"), "");
                }
                if ready || !busy {
                    feel::send(ui, ready, 8.0, msg(Msg::Send)).tip(t("Send"), "⏎");
                }
            });
            if let Some((done, leave)) = voiced.clone() {
                bar.on_key(Key::Enter, Mods::NONE, done).on_key(Key::Esc, Mods::NONE, leave);
            }
        })
        .on_files(|f| msg(Msg::Let(f)));
    });
}
