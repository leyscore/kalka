// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the person may say of themselves. It goes to the makers of Kalka only when they press the button that
//! says so: these three answers, and nothing else.
use super::{Msg, msg};
use crate::bell::Tone;
use crate::{Kalka, t};
use kalka_net::{Ask, Net};
use kalka_prefs::Prefs;
use kalka_ui::theme::*;
use kalka_ui::{Ui, bx, txt};
use serde_json::json;
use std::sync::mpsc::{Receiver, TryRecvError, channel};
use std::time::Duration;

/// Where the answers go.
const SERVICE: Option<&str> = Some("https://kalka.design/api/hello");

/// Where an answer is kept.
pub type Of = fn(&mut Prefs) -> &mut String;
/// The names the settings keep and the service is sent, and the words.
type Answer = (&'static str, &'static str);
const JOBS: [Answer; 7] =
    [("designer", "Designer"), ("developer", "Developer"), ("product", "Product manager"), ("founder", "Founder"), ("marketing", "Marketing"), ("student", "Student"), ("other", "Something else")];
const TEAMS: [Answer; 5] = [("1", "Just me"), ("2-10", "2 to 10"), ("11-50", "11 to 50"), ("51-200", "51 to 200"), ("201", "More than 200")];
const SOURCES: [Answer; 9] = [
    ("search", "Search"),
    ("x", "X"),
    ("linkedin", "LinkedIn"),
    ("youtube", "YouTube"),
    ("github", "GitHub"),
    ("product-hunt", "Product Hunt"),
    ("friend", "A friend or colleague"),
    ("ai", "An AI assistant"),
    ("other", "Other"),
];

#[derive(Default)]
pub struct State {
    /// Whether they arrived.
    answer: Option<Receiver<bool>>,
    stand_in: Option<String>,
}

impl Kalka {
    /// Has the answers go to this address: for tests.
    pub fn answers_go_to(&mut self, address: String) {
        self.welcome.told.stand_in = Some(address)
    }
}

fn service(k: &Kalka) -> Option<String> {
    k.welcome.told.stand_in.clone().or_else(|| SERVICE.map(String::from))
}
pub fn is_asked(k: &Kalka) -> bool {
    service(k).is_some()
}

pub fn says_something(k: &Kalka) -> bool {
    let p = &k.own.prefs;
    [&p.job, &p.team_size, &p.heard_from].iter().any(|a| !a.is_empty())
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let p = &k.own.prefs;
    ui.text(t("Only if you like. Your answers go to the Kalka team, without your name or your designs."), txt(14.0).color(INK_MUTED).line(20.0).wrap().fill());
    let asks: [(&'static str, &'static [Answer], &str, Of); 3] = [
        ("What do you do?", &JOBS, &p.job, |p| &mut p.job),
        ("Alone or as a team?", &TEAMS, &p.team_size, |p| &mut p.team_size),
        ("How did you hear about Kalka?", &SOURCES, &p.heard_from, |p| &mut p.heard_from),
    ];
    for (words, all, now, of) in asks {
        ui.col(words, bx().fill_w().gap(8.0), |ui| {
            ui.text(t(words), txt(14.0).medium().line(20.0));
            ui.row("answers", bx().fill_w().wrap(6.0).gap(6.0), |ui| {
                for (id, words) in all {
                    let on = now == *id;
                    let b = bx().h(32.0).center().round(16.0).pad_xy(13.0, 0.0);
                    ui.row(id, if on { b.bg(ACCENT) } else { b.bg(FIELD).hover(FIELD_HOVER) }, |ui| {
                        // Names of companies are the same everywhere.
                        let shown = if SOURCES[1..6].iter().any(|s| s.1 == *words) { words } else { t(words) };
                        ui.text(shown, txt(13.0).medium().color(if on { kalka_ui::Ink::WHITE } else { INK_LABEL }));
                    })
                    .on_click(msg(Msg::About(of, id)));
                }
            });
        });
    }
}

pub fn tell(k: &mut Kalka) {
    let Some(to) = service(k) else { return };
    let p = &k.own.prefs;
    let said = json!({ "job": p.job, "team": p.team_size, "source": p.heard_from });
    let (send, answer) = channel();
    let wake = k.waker();
    kalka_here::thread::spawn(move || {
        let ask = Ask::post(to).json(&said).silence(Duration::from_secs(20));
        let _ = send.send(Net::new().send(ask).and_then(|a| a.good()).is_ok());
        wake()
    });
    k.welcome.told.answer = Some(answer)
}

/// Says that they arrived, or not.
pub fn follow(k: &mut Kalka) {
    let Some(answer) = &k.welcome.told.answer else { return };
    let arrived = match answer.try_recv() {
        Ok(a) => a,
        Err(TryRecvError::Empty) => return,
        Err(TryRecvError::Disconnected) => false,
    };
    k.welcome.told.answer = None;
    if arrived {
        k.say_so(Tone::Done, t("Thank you! The Kalka team has your answers.").into())
    } else {
        k.say_so(Tone::Wrong, t("Your answers could not be sent. They stay on this computer.").into())
    }
}
