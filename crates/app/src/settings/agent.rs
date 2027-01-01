// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agent: what it may do, how many work at once, and what the app adds to their work.
use super::bricks::{HANGS, choose, column, creature, field, fold, grid, hint, line_button, part, part_with, press, row, switch, way};
use super::{Msg as All, Page, msg};
use crate::words::say;
use crate::{Kalka, t};
use kalka_prefs::{Access, Pictures, Prefs, Reasoning, Web, WithAi};
use kalka_ui::theme::*;
use kalka_ui::{Icon, Ui, bx, txt};

#[derive(Default)]
pub struct State {
    /// The steps are typed rather than picked.
    pub typing_steps: bool,
}

#[derive(Clone, Debug)]
pub enum Msg {
    TypeSteps,
    Steps(String),
}
pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::TypeSteps => {
            k.pop = None;
            k.settings.agent.typing_steps = true
        }
        Msg::Steps(s) => {
            if let Ok(n) = s.trim().parse::<u32>()
                && n > 0
            {
                k.own.prefs.set(|p| p.agent_steps = n.min(1000))
            }
        }
    }
}

type Set = fn(&mut Prefs);
/// The numbers of steps one can pick.
const STEPS: [(&str, u32, Set); 4] = [("25", 25, |p| p.agent_steps = 25), ("50", 50, |p| p.agent_steps = 50), ("100", 100, |p| p.agent_steps = 100), ("200", 200, |p| p.agent_steps = 200)];

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let p = &k.own.prefs;
    part(ui, "What it may do alone", "You can also change this below the chat.", |ui| {
        const WAYS: [(Access, Icon, &str, &str, Set); 4] = [
            (Access::Look, Icon::Eye, "Look only", "Reads the design and answers you, without touching it.", |p| p.access = Access::Look),
            (Access::Ask, Icon::Comment, "Ask first", "Works on the design by itself, and checks with you before it changes a file.", |p| p.access = Access::Ask),
            (Access::Auto, Icon::CheckCircle, "Auto", "Goes ahead with what is safe, and stops for the rest.", |p| p.access = Access::Auto),
            (Access::Full, Icon::Open, "Full access", "Does everything by itself, your files and the commands of this computer included.", |p| p.access = Access::Full),
        ];
        let w = column(wide, 4.0, 180.0);
        grid(ui, |ui| {
            for (to, icon, name, about, set) in WAYS {
                let on = p.access == to;
                way(ui, w, 160.0, on, |ui| _ = ui.icon(icon, 20.0, if on { ACCENT_TEXT } else { INK_LABEL }), name, about, All::Set(set))
            }
        })
    });
    part_with(ui, "How many work together", "Counting the one you talk to. More of them cost more.", |ui| _ = ui.text(say("{0} agents", &[&p.agents_at_once]), txt(14.0).medium().line(20.0)), |ui| {
        const TEAMS: [Set; 6] = [|p| p.agents_at_once = 2, |p| p.agents_at_once = 2, |p| p.agents_at_once = 3, |p| p.agents_at_once = 4, |p| p.agents_at_once = 5, |p| p.agents_at_once = 6];
        ui.row("team", bx().gap(4.0).pads(HANGS - 6.0, 0.0, 0.0, 0.0), |ui| {
            for (who, set) in TEAMS.into_iter().enumerate() {
                ui.row(who, bx().size(48.0, 48.0).center().round(12.0).hover(HOVER), |ui| {
                    creature(ui, who, 36.0, who < p.agents_at_once as usize);
                })
                .on_click(msg(All::Set(set)))
                .tip(say("{0} agents", &[&(who + 1).max(2)]), "");
            }
        });
    });
    part(ui, "When it finishes", "Extra work Kalka does once an agent is done.", |ui| {
        switch(ui, "Tablet and phone versions", "A new desktop screen also gets a tablet one and a phone one, placed next to it.", p.add_small_screens, All::Flip(|p| &mut p.add_small_screens));
        switch(ui, "Prototype from the screens", "The new screens can be clicked through: a button named after a screen opens it.", p.add_links, All::Flip(|p| &mut p.add_links));
    });
    part_with(ui, "Skills", "Ways of working you teach the agent once. Type a slash in the chat to use one.", |ui| _ = line_button(ui, "skills", "All skills", All::Show(Page::Skills)), |ui| {
        grid(ui, |ui| {
            for s in p.skills() {
                ui.row(s.name.as_str(), bx().h(28.0).mid().pad_xy(12.0, 0.0).round(14.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                    ui.text(format!("/{}", s.name), txt(13.0));
                })
                .on_click(msg(All::Show(Page::Skills)));
            }
        })
    });
    if !kalka_here::BROWSER {
        part(ui, "Control by voice", "Say what to change, and Pebble does it on the canvas while you speak.", |ui| {
            let m = msg(All::Flip(|p| &mut p.voice_control));
            let about = t("Adds a microphone next to “Ask Pebble”. You can also press Shift+J. Your voice also answers its questions and gives it permissions.");
            press(
                ui,
                t("Talk to Pebble"),
                about,
                |ui| {
                    beta(ui);
                    ui.toggle("switch", p.voice_control, m.clone());
                },
                m.clone(),
            )
        });
    }
    fold(ui, k, |ui| more(k, ui));
}

/// What still changes, and may fail.
fn beta(ui: &mut Ui<'_, crate::Msg>) {
    ui.row("beta", bx().h(20.0).center().pad_xy(7.0, 0.0).round(6.0).bg(FIELD), |ui| _ = ui.text(t("Beta"), txt(11.0).medium().color(INK_LABEL)));
}

/// What few people change.
fn more<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let p = &k.own.prefs;
    let about = match p.web {
        Web::Off => "Kalka gives it no way to the web. Its commands may still have one.",
        Web::Ask => "You say yes or no to each site.",
        Web::On => "It looks up whatever it needs.",
    };
    row(ui, "Internet access", about, |ui| {
        let all: [(_, _, Set); 3] = [("Blocked", Web::Off, |p| p.web = Web::Off), ("Ask", Web::Ask, |p| p.web = Web::Ask), ("Allowed", Web::On, |p| p.web = Web::On)];
        choose(ui, k, "web", p.web, &all)
    });
    super::tools::allowed(k, ui);
    switch(
        ui,
        "What your coding agents already have",
        "Skills and helpers you set up for Claude Code or Codex. Each reply costs a little more, from your next chat on.",
        p.computer_skills,
        All::Flip(|p| &mut p.computer_skills),
    );
    row(ui, "Time limit", "After that it stops, and you say what comes next.", |ui| {
        let all: [(_, _, Set); 3] = [("No limit", 0, |p| p.agent_minutes = 0), ("Stop after 2 min", 2, |p| p.agent_minutes = 2), ("Stop after 10 min", 10, |p| p.agent_minutes = 10)];
        choose(ui, k, "minutes", p.agent_minutes, &all)
    });
    row(ui, "Steps allowed per message", "The most calls to the model for one of your messages. This is for Kalka’s agent: the programs of your computer have a limit of their own.", |ui| steps(k, ui));
    row(ui, "Reasoning display", "", |ui| {
        let all: [(_, _, Set); 3] = [
            ("Collapsed by default", Reasoning::Folded, |p| p.reasoning = Reasoning::Folded),
            ("Expand while thinking", Reasoning::WhileThinking, |p| p.reasoning = Reasoning::WhileThinking),
            ("Expanded by default", Reasoning::Open, |p| p.reasoning = Reasoning::Open),
        ];
        choose(ui, k, "reasoning", p.reasoning, &all)
    });
    row(ui, "Change previews", "How large the before and after pictures in the chat are.", |ui| {
        let all: [(_, _, Set); 4] = [
            ("Off, structure only", Pictures::Off, |p| p.change_pictures = Pictures::Off),
            ("Small (240 px)", Pictures::Small, |p| p.change_pictures = Pictures::Small),
            ("Medium (640 px)", Pictures::Medium, |p| p.change_pictures = Pictures::Medium),
            ("Large (960 px)", Pictures::Large, |p| p.change_pictures = Pictures::Large),
        ];
        choose(ui, k, "pictures", p.change_pictures, &all)
    });
    switch(
        ui,
        "Pictures in agent questions",
        "A question about style comes with photos to choose from. It takes a key from Pexels or Unsplash.",
        p.pictures_in_questions,
        All::Flip(|p| &mut p.pictures_in_questions),
    );
    switch(ui, "Agents on the canvas", "The pointer of each agent, the outline of what it builds and the mark on what it finished.", p.agents_on_canvas, All::Flip(|p| &mut p.agents_on_canvas));
    switch(ui, "Keep working agents in view", "The canvas goes to where an agent draws, until you move it yourself.", p.follow_agents, All::Flip(|p| &mut p.follow_agents));
    switch(ui, "Reduce agent animations", "What an agent draws is there at once, without fading in.", p.still_agents, All::Flip(|p| &mut p.still_agents));
}

fn steps<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let now = k.own.prefs.agent_steps;
    let typed = k.settings.agent.typing_steps || !STEPS.iter().any(|s| s.1 == now);
    ui.row("both", bx().gap(8.0), |ui| {
        if typed {
            field(ui, "typed", &now.to_string(), hint("").select_all(), 64.0, |s| All::Agent(Msg::Steps(s)), false);
        }
        let shown = STEPS.iter().find(|s| s.1 == now && !typed).map_or(t("Custom…"), |s| s.0);
        super::bricks::drop(ui, k, "steps", shown, 0.0, || {
            let all = STEPS.iter().map(|s| kalka_ui::Item::new(s.0, msg(All::Set(s.2))).on(!typed && s.1 == now));
            all.chain([kalka_ui::Item::new(t("Custom…"), msg(All::Agent(Msg::TypeSteps))).on(typed)]).collect()
        })
    });
}

/// How much of the editor is for the AI, on the page of the preferences.
pub fn place(ui: &mut Ui<'_, crate::Msg>, now: WithAi, wide: f32) {
    const PLACES: [(WithAi, &[Option<usize>], &str, &str, Set); 3] = [
        (WithAi::Without, &[None], "Design without AI", "Only the design tools. Nothing about AI is on screen.", |p| p.with_ai = WithAi::Without),
        (WithAi::Balanced, &[None, Some(0)], "Balanced", "You draw, and the chat is one click away. A file opens on the layers.", |p| p.with_ai = WithAi::Balanced),
        (WithAi::First, &[Some(0)], "AI-centered", "You describe, the agent draws. A file opens on the chat.", |p| p.with_ai = WithAi::First),
    ];
    let w = column(wide, 3.0, 200.0);
    grid(ui, |ui| {
        for (to, hands, name, about, set) in PLACES {
            // The hand of the person, the agent, or both.
            let drawing = |ui: &mut Ui<'_, crate::Msg>| {
                for h in hands {
                    match h {
                        Some(who) => creature(ui, *who, 24.0, true),
                        None => _ = ui.row("hand", bx().size(24.0, 24.0).center(), |ui| _ = ui.icon(Icon::Pencil, 18.0, INK)),
                    }
                }
            };
            way(ui, w, 142.0, now == to, drawing, name, about, All::Set(set))
        }
    })
}
