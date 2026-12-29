// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The choice of who answers: the models by who serves them, found by a few letters, and beside them how much
//! the chosen one thinks. Under the chat's field, on Home, and in Settings for each job.
use super::chat::Msg as Chat;
use crate::settings::{Choice, logo};
use crate::shell::Pop;
use crate::{Kalka, t};
use kalka_prefs::{Maker, Prefs};
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Item, Key, Mods, Ui, bx, txt};

const POP: &str = "chat-model";
/// How much a model can be asked to think, in the words of who makes it. They are names, as those of the models:
/// they stay as they are in every language.
const LEVELS: [(&str, &str); 4] = [("Auto", ""), ("Low", "low"), ("Medium", "medium"), ("High", "high")];
const OF_CLAUDE: [(&str, &str); 2] = [("xHigh", "xhigh"), ("Max", "max")];
const OF_OPENAI: [(&str, &str); 1] = [("Extra High", "xhigh")];
/// Fewer than that are seen at once: there is nothing to look for.
const MANY: usize = 7;
const LINE_H: f32 = 30.0;

#[derive(Default)]
pub struct State {
    /// The button that opened it.
    of: &'static str,
    find: String,
    /// The line the arrows went to, among those shown. Before that it is who answers now, or the first found.
    at: Option<usize>,
    /// How many times it was opened: each time, the one chosen is in sight.
    times: u64,
}
#[derive(Clone, Debug)]
pub enum Msg {
    /// For the button of this name.
    Open(&'static str),
    Close,
    Find(String),
    /// To this line.
    Go(usize),
    Take(String),
    Think(&'static str),
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(Chat::Mind(m))
}

/// Who serves a model: its logo and its name, then what this model is good at.
fn origin(p: &Prefs, id: &str) -> (String, &'static str, &'static str) {
    match id.split_once(':') {
        Some(("claude", m)) => {
            let good = match m {
                "" => "The one set there",
                "opus" => "Deep reasoning",
                "sonnet" => "Best for design",
                "haiku" => "Fast",
                "fable" => "Most capable",
                _ => "",
            };
            ("claude".into(), "Claude Code", good)
        }
        Some(("codex", m)) => ("codex".into(), "Codex", if m.is_empty() { "The one set there" } else { "" }),
        Some(("gemini", m)) => ("gemini".into(), "Gemini CLI", if m.is_empty() { "The one set there" } else { "" }),
        // The same model can be had by two ways: who serves it tells them apart.
        Some(("pi", m)) => ("pi".into(), "Pi", if m.is_empty() { "The one set there" } else { "" }),
        Some((_, id)) if crate::cloud::is_kalka_ai(id) => ("kalka".into(), "Kalka AI", ""),
        Some((_, id)) => {
            let s = p.served.iter().find(|s| s.id == id);
            match s.and_then(|s| Maker::of(&s.maker).map(|m| (m, m.model(&s.model)))) {
                Some((m, known)) => (m.id.into(), m.name, known.map_or("", |o| o.tag)),
                None => (String::new(), "Your own server", ""),
            }
        }
        None => Default::default(),
    }
}
struct Line<'m> {
    model: &'m Choice,
    mark: String,
    from: &'static str,
    good: &'static str,
}
/// Those that hold every word looked for, in their name, in who serves them or in what they are good at. One
/// who serves several has them together.
fn found<'m>(p: &Prefs, models: &'m [Choice], find: &str) -> Vec<Line<'m>> {
    let words: Vec<String> = find.split_whitespace().map(str::to_lowercase).collect();
    let mut all: Vec<Line> = vec![];
    for model in models {
        let (mark, from, good) = origin(p, &model.id);
        let whole = format!("{} {from} {}", model.name, t(good)).to_lowercase();
        if words.iter().all(|w| whole.contains(w)) {
            let after = all.iter().rposition(|l| l.from == from).map_or(all.len(), |i| i + 1);
            all.insert(after, Line { model, mark, from, good })
        }
    }
    all
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    if crate::cloud::no_agents() {
        return;
    }
    // It stays open while the person looks, and once they said how much to think.
    if let Msg::Open(of) = m {
        k.agents.minds = State { of, times: k.agents.minds.times + 1, ..State::default() }
    }
    k.pop = Some(Pop::Setting(k.agents.minds.of));
    match m {
        Msg::Open(_) => {}
        Msg::Close => k.pop = None,
        Msg::Find(s) => (k.agents.minds.find, k.agents.minds.at) = (s, None),
        Msg::Go(to) => k.agents.minds.at = Some(to),
        Msg::Take(id) => {
            k.pop = None;
            k.own.prefs.set(|p| p.design_model = id)
        }
        Msg::Think(e) => k.own.prefs.set(|p| p.effort = e.into()),
    }
}

/// Which line Enter takes.
fn lit(s: &State, all: &[Line], now: &str) -> usize {
    s.at.or_else(|| all.iter().position(|l| l.model.id == now)).unwrap_or(0)
}
/// Who answers what is on screen.
fn answers(k: &Kalka) -> String {
    let chat = k.tabs.get(k.tab).filter(|_| !k.is_home()).and_then(|t| k.agents.chat_of(t));
    chat.map_or_else(|| k.chosen_model(), |c| k.model_of(c))
}

/// What the button that shows the model says when it is pressed.
pub(crate) fn turn(k: &Kalka) -> crate::Msg {
    turn_of(k, POP)
}
pub(crate) fn is_open(k: &Kalka) -> bool {
    k.pop == Some(Pop::Setting(POP))
}
/// The same for the button of a job in Settings.
pub(crate) fn turn_of(k: &Kalka, name: &'static str) -> crate::Msg {
    msg(if k.pop == Some(Pop::Setting(name)) { Msg::Close } else { Msg::Open(name) })
}

/// The two sides, in the button that opened them. `rest` ends the narrow one.
pub(crate) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, at: Float, take: impl Fn(String) -> crate::Msg, rest: Vec<Item<crate::Msg>>) {
    if is_open(k) {
        sides(k, ui, at, k.models(), &answers(k), true, take, rest)
    }
}
/// For a job in Settings: `usual` is the choice of nobody in particular, where the job has one. How much to think is
/// asked once, with the agent.
pub(crate) fn for_job(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, name: &'static str, mut models: Vec<Choice>, now: &str, usual: &'static str, take: impl Fn(String) -> crate::Msg) {
    if k.pop != Some(Pop::Setting(name)) {
        return;
    }
    if !usual.is_empty() {
        models.insert(0, Choice { id: String::new(), name: t(usual).into(), sees: true, thinks: false })
    }
    sides(k, ui, Float::UnderRight(4.0), models, now, usual.is_empty(), take, vec![])
}
#[allow(clippy::too_many_arguments)]
fn sides(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, at: Float, models: Vec<Choice>, now: &str, thinks: bool, take: impl Fn(String) -> crate::Msg, rest: Vec<Item<crate::Msg>>) {
    let s = &k.agents.minds;
    let all = found(&k.own.prefs, &models, &s.find);
    let at_line = lit(s, &all, now);
    let go = |by: usize| msg(Msg::Go((at_line + by) % all.len().max(1)));
    let thinks = thinks && models.iter().any(|m| m.id == now && m.thinks);
    let two = thinks || !rest.is_empty();
    ui.popover("minds", at, bx().w(if two { 546.0 } else { 348.0 }), msg(Msg::Close), |ui| {
        ui.row("sides", bx().fill_w(), |ui| {
            ui.col("models", bx().fill_w(), |ui| {
                if models.len() >= MANY {
                    ui.row("find", bx().fill_w().h(40.0).mid().gap(8.0).pad_xy(14.0, 0.0), |ui| {
                        ui.icon(Icon::Search, 14.0, INK_MUTED);
                        let first = all.get(at_line).map_or(go(0), |l| take(l.model.id.clone()));
                        ui.field("q", &s.find, Field::new(txt(13.0)).hint(t("Search models…")).auto().at(bx().fill()))
                            .on_text(|s| msg(Msg::Find(s)))
                            .on_key(Key::Down, Mods::NONE, go(1))
                            .on_key(Key::Up, Mods::NONE, go(all.len().max(1) - 1))
                            .on_key(Key::Enter, Mods::NONE, first)
                            .on_key(Key::Esc, Mods::NONE, msg(Msg::Close));
                    });
                    ui.hline();
                }
                // As high as all of them, whatever is looked for: the field would jump under the letters.
                let begins = |all: &[Line], i: usize| !all[i].from.is_empty() && (i == 0 || all[i - 1].from != all[i].from);
                let heads = |all: &[Line]| (0..all.len()).filter(|i| begins(all, *i)).count();
                let whole = found(&k.own.prefs, &models, "");
                let high = ((whole.len() + heads(&whole)) as f32 * LINE_H + 10.0).min(300.0);
                if !all.is_empty() {
                    let at = at_line.min(all.len() - 1);
                    let top = 5.0 + (at + heads(&all[..(at + 1).min(all.len())])) as f32 * LINE_H;
                    ui.show_part("list", top - LINE_H, top + LINE_H, s.times << 32 | at as u64)
                }
                ui.col("list", bx().fill_w().h(high).pad(5.0).scroll(), |ui| {
                    if all.is_empty() {
                        ui.row("none", bx().fill_w().h(LINE_H).center(), |ui| _ = ui.text(t("No results"), txt(13.0).color(INK_FAINT)));
                    }
                    for (i, l) in all.iter().enumerate() {
                        if begins(&all, i) {
                            ui.row(("from", l.from), bx().fill_w().h(LINE_H).mid().gap(8.0).pad_xy(9.0, 0.0), |ui| {
                                logo(ui, &l.mark, l.from, 18.0);
                                ui.text(t(l.from), txt(12.0).color(INK_MUTED).fill());
                            });
                        }
                        let (on, lit) = (l.model.id == now, i == at_line && models.len() >= MANY);
                        ui.row(l.model.id.as_str(), bx().fill_w().h(LINE_H).mid().gap(8.0).pad_xy(9.0, 0.0).round(6.0).bg(if lit { MENU_HOVER } else { Ink::CLEAR }).hover(MENU_HOVER), |ui| {
                            // Under the name of who serves it.
                            ui.space(18.0);
                            // The name is whole, what is said of it when there is room.
                            ui.text(l.model.name.clone(), txt(13.0).color(INK));
                            ui.text(t(l.good), txt(12.0).color(INK_FAINT).fill().right());
                            ui.row("on", bx().size(14.0, 14.0), |ui| {
                                if on {
                                    ui.icon(Icon::Tick, 14.0, INK);
                                }
                            });
                        })
                        .on_click(take(l.model.id.clone()));
                    }
                });
            });
            if !two {
                return;
            }
            ui.vline();
            ui.col("thinks", bx().w(198.0).pad(5.0), |ui| {
                let mut lines = vec![];
                if thinks {
                    lines.push(Item::title(t("Thinks")));
                    let all = levels(&k.own.prefs, now);
                    // One chosen for another model is, for this one, the most it does.
                    let on = all.iter().position(|l| l.1 == k.own.prefs.effort).unwrap_or(all.len() - 1);
                    lines.extend(all.into_iter().enumerate().map(|(i, (name, e))| Item::new(name, msg(Msg::Think(e))).on(i == on)));
                    if !rest.is_empty() {
                        lines.push(Item::LINE)
                    }
                }
                lines.extend(rest);
                ui.menu_lines(lines)
            });
        });
    });
}
/// Those that change something for this model.
pub(super) fn levels(p: &Prefs, model: &str) -> Vec<(&'static str, &'static str)> {
    let maker = model.strip_prefix("key:").and_then(|id| p.served.iter().find(|s| s.id == id)).map_or("", |s| s.maker.as_str());
    let more: &[_] = match model.split(':').next() {
        Some("claude" | "pi") => &OF_CLAUDE,
        Some("codex") => &OF_OPENAI,
        _ if maker == "anthropic" => &OF_CLAUDE,
        _ if maker == "openai" => &OF_OPENAI,
        _ => &[],
    };
    [&LEVELS, more].concat()
}
/// Takes a model on Home, for what is begun there.
pub(crate) fn at_home(id: String) -> crate::Msg {
    msg(Msg::Take(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_prefs::Served;

    #[test]
    fn models_are_found_by_name_by_who_serves_them_and_by_what_they_do() {
        let one = |id: &str, name: &str| Choice { id: id.into(), name: name.into(), sees: true, thinks: true };
        let p = Prefs { served: vec![Served { id: "a".into(), maker: "openai".into(), model: "gpt-6-luna".into(), ..Default::default() }, Served { id: "b".into(), ..Default::default() }, Served { id: "c".into(), maker: "openai".into(), ..Default::default() }], ..Default::default() };
        let models = [one("claude:", "Claude Code"), one("claude:sonnet", "Claude Sonnet"), one("key:a", "GPT-6 Luna"), one("key:b", "Mine"), one("key:c", "Other")];
        let ids = |find: &str| found(&p, &models, find).iter().map(|l| l.model.id.clone()).collect::<Vec<_>>();
        assert_eq!(ids(""), ["claude:", "claude:sonnet", "key:a", "key:c", "key:b"]);
        assert_eq!((ids("design"), ids("openai fast"), ids("SERVER")), (vec!["claude:sonnet".into()], vec!["key:a".into()], vec!["key:b".into()]));
        assert!(ids("sonnet openai").is_empty());
        let most = |id: &str| levels(&p, id).last().unwrap().0;
        assert_eq!(["claude:sonnet", "codex:x", "key:a", "key:b"].map(most), ["Max", "Extra High", "Extra High", "High"]);
    }
}
