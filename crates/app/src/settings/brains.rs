// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Models: the AI the app can use, and which one does what.
use super::brain_marks::{has_mark, library};
use super::bricks::{column, drop_down, fold, grid, part, row};
use crate::agent::minds;
use super::links::{entry, letter, nothing, sign};
use super::{Pick, brain_window, jobs, key_window, msg};
use crate::{Kalka, t};
use kalka_prefs::{MAKERS, Prefs, Served};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, On, Ui, bx, txt};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

/// An agent of the command line, with the person's subscription.
pub struct Program {
    /// Its file, and its name before the colon in the settings.
    pub id: &'static str,
    pub name: &'static str,
    /// Where it is had.
    page: &'static str,
    /// What it takes as a model, and its name. The first is the one it is set to.
    models: &'static [(&'static str, &'static str)],
    /// What pays for it.
    paid: &'static str,
}
const PROGRAMS: [Program; 4] = [
    Program {
        id: "claude",
        name: "Claude Code",
        page: "https://claude.com/product/claude-code",
        models: &[("", "Claude Code"), ("opus", "Claude Opus"), ("sonnet", "Claude Sonnet"), ("haiku", "Claude Haiku"), ("fable", "Claude Fable")],
        paid: "Your subscription",
    },
    Program { id: "codex", name: "Codex", page: "https://openai.com/codex/", models: &[("", "Codex")], paid: "Your subscription" },
    // Google closed it to personal subscriptions in June 2026.
    Program {
        id: "gemini",
        name: "Gemini CLI",
        page: "https://geminicli.com",
        models: &[("", "Gemini CLI"), ("pro", "Gemini Pro"), ("flash", "Gemini Flash")],
        paid: "Your key or your company",
    },
    Program { id: "pi", name: "Pi", page: "https://pi.dev", models: &[("", "Pi")], paid: "Your subscriptions and keys" },
];
/// Those that say themselves which models they have.
type Lists = BTreeMap<&'static str, Vec<(String, String)>>;

#[derive(Default)]
pub struct State {
    /// The programs this computer has, by their `id`, once it was looked.
    here: Arc<Mutex<Option<Vec<&'static str>>>>,
    /// The models its Codex and its Pi offer, by what they are asked by and their name.
    lists: Arc<Mutex<Lists>>,
}

/// Looks which programs this computer has: one may have been installed since.
pub fn look(k: &Kalka) {
    let (here, lists, wake) = (k.settings.brains.here.clone(), k.settings.brains.lists.clone(), k.waker());
    kalka_here::thread::spawn(move || {
        let found: Vec<_> = PROGRAMS.iter().filter_map(|p| Some((p.id, kalka_sys::programs::find(p.id)?))).collect();
        let list = |id, all| _ = lists.lock().map(|mut l| l.insert(id, all));
        if found.iter().any(|f| f.0 == "codex") {
            list("codex", kalka_chat::codex_models())
        }
        if let Ok(mut h) = here.lock() {
            *h = Some(found.iter().map(|f| f.0).collect())
        }
        wake();
        // It has to be started to say them: the others do not wait for it.
        if let Some((id, program)) = found.iter().find(|f| f.0 == "pi") {
            list(id, kalka_chat::pi_models(program));
            wake()
        }
    });
}

/// A model that can do a job, by the name the settings keep it under.
#[derive(Clone)]
pub struct Choice {
    pub id: String,
    pub name: String,
    pub sees: bool,
    /// It can be told how much to think.
    pub thinks: bool,
}
impl Kalka {
    fn is_ready(&self, s: &Served) -> bool {
        !s.needs_key() || self.has_key(&s.key_name())
    }
    /// It is known which programs this computer has.
    pub fn looked(&self) -> bool {
        self.settings.brains.here.lock().is_ok_and(|h| h.is_some())
    }
    fn programs(&self) -> Vec<&'static Program> {
        let here = self.settings.brains.here.lock().ok().and_then(|h| h.clone()).unwrap_or_default();
        PROGRAMS.iter().filter(|p| here.contains(&p.id)).collect()
    }
    pub(crate) fn has_program(&self, id: &str) -> bool {
        self.programs().iter().any(|p| p.id == id)
    }
    /// All that can work now: the programs first.
    pub(crate) fn models(&self) -> Vec<Choice> {
        let of = |p: &'static Program| p.models.iter().map(|m| Choice { id: format!("{}:{}", p.id, m.0), name: m.1.into(), sees: true, thinks: p.id != "gemini" });
        let mut all: Vec<Choice> = self.programs().into_iter().flat_map(of).collect();
        let lists = self.settings.brains.lists.lock().map_or_else(|_| Lists::new(), |l| l.clone());
        for (program, more) in lists {
            let Some(i) = all.iter().position(|c| c.id.strip_suffix(':') == Some(program)) else { continue };
            all.splice(i + 1..i + 1, more.into_iter().map(|(id, name)| Choice { id: format!("{program}:{id}"), name, sees: true, thinks: true }));
        }
        // Pi takes a second to say what it has: the one chosen before is not another meanwhile.
        let want = &self.own.prefs.design_model;
        if let Some(i) = all.iter().position(|c| c.id == "pi:")
            && let Some(id) = want.strip_prefix("pi:")
            && self.settings.brains.lists.lock().is_ok_and(|l| !l.contains_key("pi"))
            && !id.is_empty()
        {
            let name = id.rsplit('/').next().unwrap_or(id).to_string();
            all.insert(i + 1, Choice { id: want.clone(), name, sees: true, thinks: true })
        }
        all.extend(self.own.prefs.served.iter().filter(|s| self.is_ready(s)).map(|s| Choice { id: format!("key:{}", s.id), name: s.shown().into(), sees: s.sees, thinks: kalka_chat::is_told_how_much(s) }));
        all
    }
    /// There is an AI to ask.
    pub(crate) fn has_model(&self) -> bool {
        !self.models().is_empty()
    }
    /// The one that draws, by its name.
    pub(crate) fn model_name(&self) -> String {
        let all = self.models();
        all.iter().find(|c| c.id == self.own.prefs.design_model).or(all.first()).map(|c| c.name.clone()).unwrap_or_default()
    }
}

/// An AI as the first questions offer it.
pub(crate) struct Offer {
    pub mark: String,
    pub name: String,
    /// Who makes it, for one the person gave a key of.
    pub maker: Option<&'static str>,
    /// What the settings call it, when it can be chosen.
    pub id: Option<String>,
    /// It draws.
    pub on: bool,
    /// Where a program is had.
    pub page: Option<&'static str>,
}
/// The programs Kalka knows, on this computer or not, then what the person connected.
pub(crate) fn offered(k: &Kalka) -> Vec<Offer> {
    let all = k.models();
    let draws = all.iter().find(|c| c.id == k.own.prefs.design_model).or(all.first()).map(|c| c.id.clone()).unwrap_or_default();
    let here = k.programs();
    let programs = PROGRAMS.iter().map(|p| {
        let of = format!("{}:", p.id);
        let there = here.iter().any(|h| h.id == p.id);
        Offer { mark: p.id.into(), name: p.name.into(), maker: None, on: there && draws.starts_with(&of), id: there.then_some(of), page: Some(p.page) }
    });
    let served = k.own.prefs.served.iter().filter(|s| k.is_ready(s)).map(|s| {
        let id = format!("key:{}", s.id);
        Offer { mark: s.maker.clone(), name: s.shown().into(), maker: Some(s.maker().map_or(t("Your own server"), |m| m.name)), on: draws == id, id: Some(id), page: None }
    });
    programs.chain(served).collect()
}

const LOGO: f32 = 40.0;

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    // A page that said "nothing yet" for the time of a look would jump under the pointer.
    if !k.looked() {
        return;
    }
    let some = !k.programs().is_empty() || !k.own.prefs.served.is_empty() || jobs::others(k, true).next().is_some();
    crate::former::offer(k, ui, false);
    connected(k, ui, some);
    // Who does what means nothing before there is someone.
    if some {
        who(k, ui)
    }
    more(k, ui, wide);
    if !some {
        who(k, ui)
    }
}

fn connected<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, some: bool) {
    let works = |ui: &mut Ui<'a, crate::Msg>| _ = ui.icon(Icon::Tick, 14.0, WORKS);
    part(ui, "Connected", "", |ui| {
        if !some {
            return nothing(ui, "Your agent has no model yet", "It needs one to draw. Connect the one you already pay for, or a key.");
        }
        for p in k.programs() {
            let end = |ui: &mut Ui<'a, crate::Msg>| {
                works(ui);
                ui.space(14.0)
            };
            entry(ui, p.id, |ui| logo(ui, p.id, p.name, LOGO), p.name, t(p.paid), None, false, end, None)
        }
        for s in &k.own.prefs.served {
            let by = s.maker().map_or(t("Your own server"), |m| m.name);
            let open = k.settings.brain.as_ref().is_some_and(|w| w.is_of(&s.id));
            let end = |ui: &mut Ui<'a, crate::Msg>| {
                if k.is_ready(s) { works(ui) } else { to_set_up(ui) }
                ui.icon(Icon::Chevron, 14.0, INK_MUTED);
            };
            entry(ui, &s.id, |ui| logo(ui, &s.maker, by, LOGO), s.shown(), by, None, open, end, Some(msg(super::Msg::Brain(brain_window::Msg::Edit(s.id.clone())))))
        }
        for s in jobs::others(k, true) {
            let end = |ui: &mut Ui<'a, crate::Msg>| {
                works(ui);
                ui.icon(Icon::Chevron, 14.0, INK_MUTED);
                key_window::under(k, ui, s.service.id, Float::UnderRight(18.0));
            };
            entry(ui, s.service.id, |ui| jobs::face(ui, s, LOGO), s.service.name, t(s.does), None, false, end, Some(msg(jobs::key_of(s, s.service.id))))
        }
    })
}

fn who<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let p = &k.own.prefs;
    part(ui, "Who does what", "A change counts from your next message.", |ui| {
        role(k, ui, "Design agent", "The one you talk to", "", &p.design_model, |p| &mut p.design_model);
        jobs::view(k, ui);
        ui.space(8.0);
        fold(ui, k, |ui| {
            role(k, ui, "Added agents", "Those the first one calls to share the work", "Same as the agent", &p.team_model, |p| &mut p.team_model);
            role(k, ui, "Review", "Checks the work when you ask", "Same as the agent", &p.review_model, |p| &mut p.review_model);
            role(k, ui, "Small tasks", "Titles, names and other quick work", "Same as the agent", &p.small_model, |p| &mut p.small_model);
            role(k, ui, "Reading images", "Looks at pictures for an agent that cannot see them", "None", &p.reading_model, |p| &mut p.reading_model)
        })
    });
}

/// All that is not connected, by its logo. A press on one asks for its key.
fn more<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let add = |maker: &'static str| super::Msg::Brain(brain_window::Msg::Add(maker));
    let w = column(wide, 4.0, 180.0);
    part(ui, "Connect more", "A subscription you have, or a key. You pay each service for what you use.", |ui| {
        grid(ui, |ui| {
            let here = k.programs();
            for p in PROGRAMS.iter().filter(|p| !here.iter().any(|o| o.id == p.id)) {
                small(k, ui, w, p.id, p.id, p.name, p.paid, super::Msg::Web(p.page)).tip(t("Install it, open it once to sign in, and it appears here"), "");
            }
            for m in MAKERS.iter().filter(|m| !k.own.prefs.served.iter().any(|s| s.maker == m.id)) {
                small(k, ui, w, m.id, m.id, m.name, "Models for the agent", add(m.id));
            }
            for s in jobs::others(k, false) {
                small(k, ui, w, s.service.id, s.mark, s.service.name, s.does, jobs::key_of(s, s.service.id));
            }
            small(k, ui, w, "more", PLUS, t("Another model"), "By its ID", add(MAKERS[0].id));
            small(k, ui, w, "server", PLUS, t("Your server"), "Ollama, LM Studio…", add(""));
        });
    });
}
/// Something to connect: its logo, its name and the job it is for.
fn small<'u, 'a>(k: &'a Kalka, ui: &'u mut Ui<'a, crate::Msg>, w: f32, key: &str, mark: &str, name: &str, does: &'static str, m: super::Msg) -> On<'u, 'a, crate::Msg> {
    // A maker and a service can have the same name.
    ui.row(("connect", key, does), bx().size(w, 60.0).mid().gap(12.0).pad_xy(12.0, 0.0).round(12.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        logo(ui, mark, name, 32.0);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(name, txt(14.0).medium().line(20.0).fill());
            ui.text(t(does), txt(13.0).color(INK_MUTED).line(17.0).wrap().lines(2).fill());
        });
        key_window::under(k, ui, key, Float::Under(6.0))
    })
    .on_click(msg(m))
}

/// Instead of a logo, for what is not among those shown.
const PLUS: &str = "+";

/// The logo of a maker or of a service: a server for one of the person's own, the first letter of one whose
/// logo is not here.
pub fn logo(ui: &mut Ui<'_, crate::Msg>, mark: &str, name: &str, side: f32) {
    match mark {
        PLUS => _ = ui.row("plus", bx().size(side, side).center(), |ui| _ = ui.icon(Icon::Plus, side * 0.6, INK)),
        "" => sign(ui, Icon::Server, side),
        m if has_mark(m) => library(ui, m, side),
        _ => letter(ui, name, side),
    }
}
/// A job, with the logo of who does it, or its own drawing while nobody does.
pub fn doer<'a>(ui: &mut Ui<'a, crate::Msg>, title: &'static str, by: Option<&str>, none: Icon, about: &str, end: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    let face = |ui: &mut Ui<'a, crate::Msg>| match by {
        Some(m) => logo(ui, m, m, LOGO),
        None => sign(ui, none, LOGO),
    };
    entry(ui, title, face, t(title), about, None, false, end, None)
}

/// Something that waits for the person before it works.
pub fn to_set_up(ui: &mut Ui<'_, crate::Msg>) {
    ui.row("tag", bx().h(22.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(PILL), |ui| {
        ui.text(t("Set up"), txt(12.0).medium());
    });
}

/// Who does a job. `usual` is the choice of nobody in particular; the design agent has none, it is the
/// first there is.
#[allow(clippy::too_many_arguments)]
fn role<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, title: &'static str, about: &'static str, usual: &'static str, now: &str, of: Pick) {
    let (reads, models) = (title == "Reading images", k.models());
    let models: Vec<Choice> = models.into_iter().filter(|m| !reads || m.sees).collect();
    // One that is gone gives its place to the usual one.
    let there = models.iter().find(|m| m.id == now).or(models.first().filter(|_| usual.is_empty()));
    let mark = there.map(|m| match m.id.split_once(':') {
        Some(("key", id)) => k.own.prefs.served.iter().find(|s| s.id == id).map_or("", |s| &s.maker),
        Some((program, _)) => program,
        None => "",
    });
    let end = |ui: &mut Ui<'a, crate::Msg>| {
        if models.is_empty() {
            ui.text(t("None"), txt(13.0).color(INK_MUTED));
            return;
        }
        // The same choice as in the chat.
        let (shown, now) = there.map_or((t(usual).to_string(), String::new()), |m| (m.name.clone(), m.id.clone()));
        drop_down(ui, title, &shown, 0.0, |ui| minds::for_job(k, ui, title, models.clone(), &now, usual, |id| msg(super::Msg::Pick(of, id)))).on_click(minds::turn_of(k, title));
    };
    // Those that few people set are lines like the others there; the agent has its logo.
    if usual.is_empty() { doer(ui, title, mark, Icon::Brain, t(about), end) } else { row(ui, title, about, end) }
}

/// Forgets a model that is gone, wherever it had a job.
pub fn dismiss(p: &mut Prefs, id: &str) {
    p.served.retain(|s| s.id != id);
    let id = format!("key:{id}");
    for job in [&mut p.design_model, &mut p.team_model, &mut p.review_model, &mut p.small_model, &mut p.reading_model] {
        if *job == id {
            job.clear()
        }
    }
}
