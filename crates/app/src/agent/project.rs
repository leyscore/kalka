// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The panel Project: the brief, the rules, what was decided and what to look at, which every agent is told
//! before it draws. It is the document's (`kalka_notes::memory`); agents write in it too.
use super::chat;
use crate::files::Files;
use crate::{Kalka, person, t, when, words::say};
use kalka_agent::Answer;
use kalka_notes::memory::{self, Decision, List, Reference, Taken};
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Key, Mods, Txt, Ui, bx, title, txt};
use serde_json::Value;
use std::sync::{Arc, Weak};

/// The tool that writes in it, which the window runs itself.
pub(super) const TOOL: &str = "update_project_memory";

#[derive(Default)]
pub(super) struct State {
    /// What is typed at the end of each list.
    typed: [String; 3],
    /// The document it is typed for.
    of: Weak<Files>,
    /// What was taken off last, to put it back.
    taken: Option<(Weak<Files>, Taken)>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Brief(&'static str, String),
    Type(List, String),
    Add(List),
    /// The words of a rule, or why something was decided.
    Say(List, String, String),
    Take(List, String),
    PutBack,
    Visit(String),
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(chat::Msg::Project(m))
}

/// An agent notes what the person said.
pub(super) fn learned(k: &mut Kalka, files: *const Files, by: &str, args: &Value) -> Answer {
    let mut done = Err("The document was closed.".to_string());
    k.beside(files, |d| done = memory::learn(d, args, by, person::clock()));
    done.map_or_else(Answer::refused, Answer::said)
}

/// The address of a page as a person writes it: `stripe.com` is one, a file is not.
fn address(s: &str) -> Option<String> {
    let s = s.trim();
    let host = host(s);
    let (name, port) = host.split_once(':').map_or((host, None), |(n, p)| (n, Some(p)));
    // A site one is making stands on this computer.
    let here = name == "localhost" || name.parse::<std::net::Ipv4Addr>().is_ok_and(|a| a.is_loopback() || a.is_private());
    let whole = if s.starts_with("https://") || s.starts_with("http://") { s.to_string() } else { format!("{}://{s}", if here { "http" } else { "https" }) };
    let named = here || name.contains('.') && !name.starts_with('.') && !name.ends_with('.');
    (named && !name.contains(char::is_whitespace) && port.is_none_or(|p| p.parse::<u16>().is_ok()) && !whole.contains(char::is_whitespace)).then_some(whole)
}
fn host(address: &str) -> &str {
    let s = address.split_once("://").map_or(address, |s| s.1);
    let s = s.split(['/', '?', '#']).next().unwrap_or(s);
    s.strip_prefix("www.").unwrap_or(s)
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    if crate::cloud::no_agents() {
        return;
    }
    let files = Arc::as_ptr(&k.now().files);
    if !std::ptr::eq(k.agents.project.of.as_ptr(), files) {
        (k.agents.project.typed, k.agents.project.of) = (Default::default(), Arc::downgrade(&k.now().files))
    }
    let now = person::clock();
    match m {
        Msg::Brief(key, s) => k.beside(files, |d| memory::set_brief(d, key, &s)),
        Msg::Type(l, s) => k.agents.project.typed[l as usize] = s,
        Msg::Add(l) => {
            let s = std::mem::take(&mut k.agents.project.typed[l as usize]).trim().to_string();
            if s.is_empty() {
                return;
            }
            let by = k.my_name();
            match l {
                List::Rules => k.beside(files, |d| {
                    memory::add_rule(d, &s, now);
                }),
                List::Decisions => {
                    let x = Decision { id: person::fresh().0, title: s.clone(), chosen: s, source: "person".into(), by, at: now, ..Decision::default() };
                    k.beside(files, |d| memory::decide(d, &x))
                }
                List::References => match address(&s) {
                    Some(a) => k.beside(files, |d| {
                        memory::add_link(d, host(&a), &a, now);
                    }),
                    None => {
                        k.agents.project.typed[l as usize] = s;
                        k.notice = Some(t("This is not the address of a page.").into())
                    }
                },
            }
        }
        // A rule that says nothing is no rule.
        Msg::Say(List::Rules, id, s) if s.trim().is_empty() => update(k, Msg::Take(List::Rules, id)),
        Msg::Say(l, id, s) => k.beside(files, |d| memory::say(d, l, &id, if l == List::Rules { "text" } else { "why" }, &s)),
        Msg::Take(l, id) => {
            let mut taken = None;
            k.beside(files, |d| taken = memory::take(d, l, &id));
            let files = Arc::downgrade(&k.now().files);
            k.agents.project.taken = taken.map(|t| (files, t))
        }
        Msg::PutBack => {
            if let Some((_, t)) = k.agents.project.taken.take_if(|t| std::ptr::eq(t.0.as_ptr(), files)) {
                k.beside(files, |d| memory::put_back(d, t))
            }
        }
        // Only a page: a file could say anything.
        Msg::Visit(a) => {
            if let Some(a) = address(&a) {
                kalka_sys::open_page(&a);
            }
        }
    }
}

const WORDS: Txt = txt(13.0).line(19.0);

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let (tab, s) = (k.now(), &k.agents.project);
    let typed = |i: usize| if std::ptr::eq(s.of.as_ptr(), Arc::as_ptr(&tab.files)) { s.typed[i].as_str() } else { "" };
    let d = &tab.edit.doc;
    ui.row("head", bx().fill_w().h(42.0).mid().pads(16.0, 6.0, 10.0, 0.0), |ui| {
        ui.text(t("Project"), title());
    });
    // The fields of a document are not those of another.
    ui.col(("all", Arc::as_ptr(&tab.files) as usize), bx().fill().gap(20.0).pads(16.0, 0.0, 14.0, 20.0).scroll(), |ui| {
        if k.has_ai() {
            ui.text(t("What agents read before they draw, and add to when you tell them something that lasts."), WORDS.color(INK_MUTED).wrap().fill());
        }
        // One sheet to read, that is written on.
        ui.col("brief", bx().fill_w().pad_xy(0.0, 4.0).round(10.0).bg(FIELD), |ui| {
            for ((key, _), (words, hint)) in memory::BRIEF.into_iter().zip([("Who it is for", "Bike shops, at the counter"), ("The problem", "Booking a repair takes five minutes by phone"), ("The goal", "A repair booked in under a minute")]) {
                if words != "Who it is for" {
                    ui.row((key, "line"), bx().fill_w().pad_xy(14.0, 0.0), |ui| ui.hline());
                }
                ui.col(key, bx().fill_w().gap(2.0).pad_xy(14.0, 9.0), |ui| {
                    ui.text(t(words), txt(12.0).color(INK_MUTED));
                    ui.field("f", &memory::brief(d, key), Field::new(txt(14.0).line(20.0)).multi().hint(t(hint)).at(bx().fill_w())).on_commit(move |s| msg(Msg::Brief(key, s)));
                });
            }
        });
        let rules = memory::rules(d);
        ui.col("rules", bx().fill_w().gap(4.0), |ui| {
            head(ui, "Rules", rules.len());
            for (id, words) in &rules {
                line(ui, id, |ui| {
                    let to = id.clone();
                    ui.col("words", bx().fill().pad_xy(10.0, 5.0).round(6.0).hover(HOVER), |ui| {
                        ui.field("f", words, Field::new(WORDS).multi().at(bx().fill_w())).on_commit(move |s| msg(Msg::Say(List::Rules, to.clone(), s)));
                    });
                    off(ui, List::Rules, id)
                });
            }
            more(ui, List::Rules, typed(0), "Add a rule")
        });
        let decided = memory::decisions(d);
        ui.col("decisions", bx().fill_w().gap(10.0), |ui| {
            head(ui, "Decisions", decided.len());
            for x in decided.iter().rev() {
                decision(ui, x)
            }
            more(ui, List::Decisions, typed(1), "Note a decision")
        });
        let seen = memory::references(d);
        ui.col("references", bx().fill_w().gap(4.0), |ui| {
            head(ui, "References", seen.len());
            for r in &seen {
                reference(ui, r)
            }
            more(ui, List::References, typed(2), "Add the address of a page")
        });
        if k.has_ai() {
            super::skills::section(k, ui)
        }
    });
    if let Some((_, x)) = s.taken.as_ref().filter(|x| std::ptr::eq(x.0.as_ptr(), Arc::as_ptr(&tab.files))) {
        ui.row("taken", bx().fill_w().h(44.0).mid().gap(8.0).pads(16.0, 0.0, 10.0, 0.0), |ui| {
            let what = match x.list() {
                List::Rules => "Rule removed",
                List::Decisions => "Decision removed",
                List::References => "Reference removed",
            };
            ui.text(t(what), txt(13.0).color(INK_MUTED).fill());
            ui.text_button("back", t("Undo"), false, msg(Msg::PutBack));
        });
    }
}

fn head(ui: &mut Ui<'_, crate::Msg>, words: &'static str, n: usize) {
    ui.row("head", bx().fill_w().h(24.0).mid().gap(6.0), |ui| {
        ui.text(t(words), title());
        if n > 0 {
            ui.text(n.to_string(), txt(12.0).color(INK_FAINT));
        }
    });
}
/// A row of a list: its words, and what takes it off when the pointer is over it.
fn line<'a>(ui: &mut Ui<'a, crate::Msg>, id: &str, body: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    ui.row(("line", id), bx().fill_w().gap(2.0), body);
}
fn off(ui: &mut Ui<'_, crate::Msg>, l: List, id: &str) {
    let on = ui.hot();
    ui.row("off", bx().w(24.0).h(29.0).mid(), |ui| {
        if on {
            ui.small_button("x", Icon::Close, false, msg(Msg::Take(l, id.into()))).tip(t("Remove"), "");
        }
    });
}
/// The field at the end of a list.
fn more(ui: &mut Ui<'_, crate::Msg>, l: List, typed: &str, hint: &'static str) {
    ui.row("more", bx().fill_w().h(30.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).hover(FIELD), |ui| {
        ui.icon(Icon::Plus, 12.0, INK_FAINT);
        ui.field("f", typed, Field::new(txt(13.0)).hint(t(hint)).at(bx().fill())).on_text(move |s| msg(Msg::Type(l, s))).on_key(Key::Enter, Mods::NONE, msg(Msg::Add(l)));
    });
}
fn decision(ui: &mut Ui<'_, crate::Msg>, x: &Decision) {
    ui.col(("decision", &x.id), bx().fill_w().gap(4.0), |ui| {
        let on = ui.hot();
        ui.row("who", bx().fill_w().h(24.0).mid().gap(6.0), |ui| {
            let from = match x.source.as_str() {
                "review" => "Review",
                "versions" => "Versions",
                "compare" => "Comparison",
                "agent" => "Told to an agent",
                _ => "",
            };
            if !from.is_empty() {
                ui.row("from", bx().h(18.0).mid().pad_xy(6.0, 0.0).round(4.0).bg(FIELD), |ui| {
                    ui.text(t(from), txt(11.0).color(INK_MUTED));
                });
            }
            let day = when::day(x.at / 1000);
            ui.text(if x.by.is_empty() { day } else { say("{0}, {1}", &[&x.by, &day]) }, txt(12.0).color(INK_FAINT).fill());
            if on {
                ui.small_button("x", Icon::Close, false, msg(Msg::Take(List::Decisions, x.id.clone()))).tip(t("Remove"), "");
            }
        });
        ui.text(x.title.as_str(), WORDS.medium().wrap().fill());
        let fact = |ui: &mut Ui<'_, crate::Msg>, name: &'static str, words: String, ink| {
            ui.row(name, bx().fill_w().gap(8.0), |ui| {
                ui.row("name", bx().w(72.0), |ui| drop(ui.text(t(name), WORDS.color(INK_FAINT))));
                ui.text(words, WORDS.color(ink).wrap().fill());
            });
        };
        if x.chosen != x.title {
            fact(ui, "Kept", x.chosen.clone(), INK)
        }
        if !x.rejected.is_empty() {
            fact(ui, "Set aside", x.rejected.join(", "), INK_MUTED)
        }
        ui.row("why", bx().fill_w().gap(8.0), |ui| {
            if !x.why.is_empty() {
                ui.row("name", bx().w(72.0), |ui| drop(ui.text(t("Why"), WORDS.color(INK_FAINT))));
            }
            let id = x.id.clone();
            ui.field("f", &x.why, Field::new(WORDS).multi().hint(t("Say why")).at(bx().fill())).on_commit(move |s| msg(Msg::Say(List::Decisions, id.clone(), s)));
        });
    });
}
fn reference(ui: &mut Ui<'_, crate::Msg>, r: &Reference) {
    line(ui, &r.id, |ui| {
        let icon = match r.kind.as_str() {
            "site" => Icon::Globe,
            "image" => Icon::Image,
            _ => Icon::Link,
        };
        let page = address(&r.address).is_some();
        let row = ui.row("words", bx().fill().h(29.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).hover(if page { HOVER } else { Ink::CLEAR }), |ui| {
            ui.icon(icon, 14.0, INK_FAINT);
            ui.text(if r.title.is_empty() { host(&r.address) } else { &r.title }, txt(13.0).fill());
        });
        if page {
            row.on_click(msg(Msg::Visit(r.address.clone()))).tip(r.address.as_str(), "");
        }
        off(ui, List::References, &r.id)
    });
}

#[test]
fn an_address_is_that_of_a_page() {
    assert_eq!(address(" stripe.com/fr ").as_deref(), Some("https://stripe.com/fr"));
    assert_eq!(address("http://www.linear.app?a=1").as_deref(), Some("http://www.linear.app?a=1"));
    assert_eq!(host("http://www.linear.app?a=1"), "linear.app");
    for no in ["", "hello", "two words.com", "file:///etc/passwd", "javascript:alert(1).x", "https://", "."] {
        assert_eq!(address(no), None, "{no}")
    }
}
