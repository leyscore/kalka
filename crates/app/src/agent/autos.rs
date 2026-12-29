// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Automatic agents: what the person hands over once, and an agent then does in any document, on a frame marked
//! ready, on the days and at the hour they chose, or when they press play.
//!
//! They are the person's and stay on this computer. None is ever read from a document: a file someone else made
//! must not set this person's agents to work.
use super::chat::{self, Chat, Turn};
use super::crew;
use super::daily::Stand;
use crate::bell::Tone;
use crate::files::Files;
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, person, state, t, when};
use kalka_doc::Id;
use kalka_prefs::{Access, Automatic, Fate, OwnWeb, Prefs, Web, When};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Face, Field, Float, Icon, Item, Key, Mods, Ui, bx, txt};
use std::borrow::Cow;
use std::sync::{Arc, Weak};

pub(crate) const POP: Pop = Pop::Setting("autos");
const NAME_MOST: usize = 24;
const TASK_MOST: usize = 2000;
/// Working days, as [`Automatic::days`] has them, and every one.
const WORK_DAYS: i64 = 0b11111;
const EVERY_DAY: i64 = 0b111_1111;
/// The hours offered: the first one, then every half hour.
const FIRST_HOUR: i64 = 5 * 60;
/// Documents offered to work in.
const PLACES: usize = 8;

/// To begin from, in the words of `words/agent.txt`.
const EXAMPLES: [(&str, &str, bool, When); 7] = [
    ("Checker", "Check the contrast, the spacing and the texts, and note what to fix.", false, When::Ready),
    ("Translator", "Make a copy of the frame in English and one in Spanish.", true, When::Ready),
    ("Resizer", "Make a square, a story and a banner of the frame.", true, When::Ready),
    ("Keeper", "Note every color, font and space that is not of the design system.", false, When::Asked),
    ("Muse", "Draw one new idea for a home page, in a style you have not tried yet.", true, When::Daily),
    ("Trainer", "Draw one screen of an app I could practise on, with real content.", true, When::Daily),
    ("Palette", "Make one palette and one pair of fonts, shown on a small poster.", true, When::Daily),
];

/// What it is told, around where its work goes.
const HOW: &str = "You work alone: the person set you up once for the task below and may not be there. Decide as a careful designer would, and ask nothing.
- Never change a frame you did not make: copy it with clone_node and work on the copy, or draw a new one.
";
const BESIDE: &str = "- All you make goes in one section named “Drafts for” and the name of the frame, to its right with a clear gap (data-kalka-type=\"section\"). When it is there already, add to it, after what it holds.
";
const END: &str = "- Keep the variables, classes, components and fonts of the design.
- Never mark a frame ready.
At the end say in two or three short sentences what you made and what someone must look at.";

#[derive(Default)]
pub(crate) struct State {
    /// The one being made or changed.
    card: Option<Automatic>,
    /// Its field is another one each time a card opens.
    turn: u32,
    /// The list open on the card.
    list: Option<&'static str>,
    /// The card is on Home, in the place of the row, and shows what few people change.
    home: bool,
    more: bool,
    /// The first card of the row.
    from: usize,
    line: Vec<Run>,
}
impl State {
    /// This agent has work that waits for its place.
    pub(super) fn waits(&self, id: &str) -> bool {
        self.line.iter().any(|r| r.agent.id == id)
    }
    pub(super) fn wait(&mut self, r: Run) {
        self.line.push(r)
    }
}
/// Work that waits for its place.
pub(super) struct Run {
    pub agent: Automatic,
    pub files: Weak<Files>,
    /// The frame that is ready, when it is about one.
    pub frame: Option<Id>,
    /// The person asked for this one alone, and looks at it.
    pub shown: bool,
    /// It works whatever document is on screen.
    pub apart: bool,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Open,
    /// The card of one of them, or a new one.
    Card(Option<String>),
    Back,
    From(usize),
    Name(String),
    Task(String),
    When(When),
    Draws(bool),
    List(Option<&'static str>),
    Model(String),
    Web(OwnWeb),
    Save,
    Delete,
    Run(String),
    /// The card on Home: of one of them, or a new one.
    AtHome(Option<String>),
    /// What a daily one made, or its question.
    See(String),
    Hour(i64),
    /// Puts a day in or out, Monday being 0.
    Day(i64),
    Place(String),
    More,
    /// The row of Home goes on, or back.
    Row(usize),
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(chat::Msg::Auto(m))
}

/// A name that `@Name` can say: "Text checker!" is `Text-checker`.
fn plain(name: &str) -> String {
    let words: Vec<String> = name.split_whitespace().map(|w| w.chars().filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_')).collect()).filter(|w: &String| !w.is_empty()).collect();
    words.join("-").chars().take(NAME_MOST).collect::<String>().trim_matches('-').into()
}
fn is_taken(p: &Prefs, a: &Automatic) -> bool {
    let name = plain(&a.name).to_lowercase();
    crew::is_ours(&name) || p.automatic.iter().any(|x| x.id != a.id && x.name.to_lowercase() == name)
}
/// One that only looks needs something to look at.
fn has_a_sight(a: &Automatic) -> bool {
    a.when != When::Daily || a.draws || !a.place.is_empty()
}
fn is_whole(p: &Prefs, a: &Automatic) -> bool {
    has_a_sight(a) && !plain(&a.name).is_empty() && !a.task.trim().is_empty() && !is_taken(p, a)
}
impl Chat {
    /// It looks at what others made, and changes nothing.
    pub(super) fn judges(&self) -> bool {
        self.who == crew::REVIEWER || self.auto.as_ref().is_some_and(|a| !a.draws)
    }
    /// The settings, with the rights this agent has of its own.
    pub(super) fn prefs<'a>(&self, p: &'a Prefs) -> Cow<'a, Prefs> {
        let mut own = match (&self.auto, self.rights) {
            (None, None) => return Cow::Borrowed(p),
            _ => p.clone(),
        };
        let Some(a) = &self.auto else {
            if let Some(r) = self.rights {
                (own.access, own.web) = (r.access, r.web)
            }
            return Cow::Owned(own);
        };
        own.access = if a.draws { Access::Ask } else { Access::Look };
        match a.web {
            OwnWeb::Chat => {}
            OwnWeb::Off => own.web = Web::Off,
            OwnWeb::On => own.web = Web::On,
        }
        // Nobody may be there to answer.
        own.tools_off.extend([kalka_agent::ASK, kalka_agent::SHARE].map(String::from));
        Cow::Owned(own)
    }
}

pub(crate) fn open(k: &mut Kalka) {
    update(k, Msg::Open)
}
pub(super) fn update(k: &mut Kalka, m: Msg) {
    if kalka_here::BROWSER {
        return;
    }
    // The window stays, whatever is done in it.
    let at_home = k.is_home() && k.pop != Some(POP) && !matches!(m, Msg::Open);
    k.pop = (!at_home).then_some(POP);
    let s = &mut k.agents.autos;
    let list = s.list.take();
    match m {
        Msg::Open => (s.card, s.home) = (None, false),
        Msg::AtHome(id) => {
            let one = id.and_then(|id| k.own.prefs.automatic.iter().find(|a| a.id == id).cloned());
            s.card = Some(one.unwrap_or_else(|| Automatic { when: When::Daily, draws: true, ..Default::default() }));
            (s.home, s.more, s.turn) = (true, false, s.turn + 1)
        }
        Msg::See(id) => super::daily::see(k, &id),
        Msg::Row(from) => s.from = from,
        Msg::Card(id) => {
            s.card = Some(id.and_then(|id| k.own.prefs.automatic.iter().find(|a| a.id == id).cloned()).unwrap_or_default());
            s.turn += 1
        }
        Msg::Back => (s.card, s.home) = (None, false),
        Msg::From(i) => {
            let (name, task, draws, when) = EXAMPLES[i % EXAMPLES.len()];
            // On Home the hour already chosen stays.
            let was = s.card.take().filter(|_| s.home).unwrap_or_default();
            s.card = Some(Automatic { name: plain(t(name)), task: t(task).into(), draws, when, ..was });
            s.turn += 1
        }
        Msg::Run(id) => {
            let Some(a) = k.own.prefs.automatic.iter().find(|a| a.id == id).cloned() else { return };
            if a.when == When::Daily {
                return super::daily::begin(k, a, None);
            }
            k.pop = None;
            start(k, vec![a], None, true)
        }
        Msg::Delete => {
            let Some(id) = s.card.take().map(|c| c.id) else { return };
            s.home = false;
            s.line.retain(|r| r.agent.id != id);
            k.own.prefs.set(|p| p.automatic.retain(|a| a.id != id))
        }
        Msg::Save => {
            let Some(mut a) = s.card.clone().filter(|c| is_whole(&k.own.prefs, c)) else { return };
            (s.card, s.home) = (None, false);
            (a.name, a.task) = (plain(&a.name), a.task.trim().chars().take(TASK_MOST).collect());
            // An hour that is past when it is chosen is one of the next day.
            let was = k.own.prefs.automatic.iter().find(|x| x.id == a.id && x.when == a.when);
            if was.is_none_or(|w| (w.at, w.days) != (a.at, a.days)) {
                a.begun = state::now()
            }
            if a.id.is_empty() {
                a.id = person::fresh().0
            }
            k.own.prefs.set(|p| match p.automatic.iter_mut().find(|x| x.id == a.id) {
                Some(x) => *x = a,
                None => p.automatic.push(a),
            })
        }
        m => {
            let Some(c) = &mut s.card else { return };
            match m {
                Msg::Name(n) => c.name = n,
                Msg::Task(w) => c.task = w,
                Msg::When(w) => {
                    c.when = w;
                    // One that only looks has nothing to look at in a document of its own.
                    c.draws |= w == When::Daily && c.place.is_empty()
                }
                Msg::Hour(m) => c.at = m,
                Msg::Day(d) => c.days ^= 1 << d,
                Msg::Place(p) => {
                    c.draws |= p.is_empty();
                    c.place = p
                }
                Msg::More => s.more ^= true,
                Msg::Draws(on) => c.draws = on,
                Msg::Model(m) => c.model = m,
                Msg::Web(w) => c.web = w,
                Msg::List(l) => s.list = l.filter(|_| l != list),
                _ => {}
            }
        }
    }
}

/// The person marked a frame of the document on screen ready.
pub(crate) fn ready(k: &mut Kalka, frame: Id) {
    let all = waiting_for(k, When::Ready);
    start(k, all, Some(frame), false)
}
fn waiting_for(k: &Kalka, when: When) -> Vec<Automatic> {
    k.own.prefs.automatic.iter().filter(|a| a.when == when).cloned().collect()
}
/// Puts them in the line for the document on screen.
fn start(k: &mut Kalka, all: Vec<Automatic>, frame: Option<Id>, shown: bool) {
    if all.is_empty() || k.tabs.get(k.tab).is_none() || !k.has_ai() {
        return;
    }
    if !k.has_model() {
        k.notice = Some(t("Connect an AI first, for your agents to work.").into());
        return super::ask(k);
    }
    let names: Vec<&str> = all.iter().map(|a| a.name.as_str()).collect();
    let who = crew::of(names[0]);
    k.say_so(Tone::Agent(who), say("At work: {0}", &[&names.join(", ")]));
    let files = Arc::downgrade(&k.tabs[k.tab].files);
    for agent in all {
        // Asked for twice while it waits, it works once.
        let line = &mut k.agents.autos.line;
        if !line.iter().any(|r| r.agent.id == agent.id && r.frame == frame && r.files.ptr_eq(&files)) {
            line.push(Run { agent, files: files.clone(), frame, shown, apart: false })
        }
    }
}

/// Every frame: the first of the line that has a place.
pub(super) fn follow(k: &mut Kalka, cx: &mut Cx) {
    k.agents.autos.line.retain(|r| r.files.strong_count() > 0);
    if k.agents.autos.line.is_empty() {
        return;
    }
    for i in 0..k.agents.autos.line.len() {
        let r = &k.agents.autos.line[i];
        let Some(n) = k.tabs.iter().position(|t| std::ptr::eq(Arc::as_ptr(&t.files), r.files.as_ptr())) else { continue };
        if n != k.tab && !r.apart {
            continue;
        }
        // It begins as if its document were on screen, then what was there is there again.
        let was = std::mem::replace(&mut k.tab, n);
        let begins = has_place(k, &k.agents.autos.line[i]);
        if begins {
            let r = k.agents.autos.line.remove(i);
            run(k, r)
        }
        k.tab = was;
        if begins {
            return cx.again_in(0.0);
        }
    }
    cx.again_in(0.5)
}
fn has_place(k: &Kalka, r: &Run) -> bool {
    let tab = &k.tabs[k.tab];
    if k.agents.is_busy(tab, crew::of(&r.agent.name)) {
        return false;
    }
    let at_work = k.agents.chats_of(tab).filter(|c| c.is_busy() && !c.judges()).count();
    if r.agent.draws { at_work < k.own.prefs.agents_at_once.clamp(2, 6) as usize } else { !super::look::is_running(k) }
}

fn run(k: &mut Kalka, r: Run) {
    let e = &k.tabs[k.tab].edit;
    let frames = match r.frame {
        Some(f) if e.doc.has(f) && e.doc.is_layer(f) => vec![f],
        // It was deleted since.
        Some(_) => return,
        None => super::look::frames(k),
    };
    let (who, a) = (crew::of(&r.agent.name), Arc::new(r.agent));
    if frames.is_empty() && !a.draws {
        return super::daily::nothing(k, &a);
    }
    // The person goes on with the conversation they were in.
    k.agents.on_screen(&k.tabs[k.tab]);
    let number = if a.draws {
        let i = k.agents.new_chat(&k.tabs[k.tab], who);
        let d = &mut k.tabs[k.tab].edit.doc;
        let from = d.rev();
        let named: Vec<String> = frames.iter().map(|f| format!("{:?} ({})", d.layer_name(*f).to_string(), d.lasting_id(*f))).collect();
        let to = d.rev();
        k.agents.chats.iter_mut().for_each(|c| c.worker.pass_over(from, to));
        let about = if named.is_empty() { String::new() } else { format!("\n\nThe frames it is about: {}", named.join(", ")) };
        let c = &mut k.agents.chats[i];
        (c.looked, c.aside, c.own, c.auto) = (0, true, a.model.clone(), Some(a.clone()));
        let number = c.number;
        chat::send_turn(k, i, Turn { asked: a.task.clone(), beside: format!("{HOW}{}{END}{about}", if a.when == When::Daily { super::daily::place(&a) } else { BESIDE.into() }), ..Turn::default() });
        number
    } else {
        match super::look::start(k, frames, who, Some(a)) {
            Some(n) => n,
            None => return,
        }
    };
    if r.shown {
        k.show_agent(number)
    }
}

/// The window: the list, or the card of one.
pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    if k.pop != Some(POP) || k.agents.autos.home {
        return;
    }
    let close = crate::Msg::Pop(None);
    let s = &k.agents.autos;
    // What was written on a card is not lost by a press beside it.
    ui.dialog_held("autos", 460.0, close.clone(), s.card.is_some(), |ui| match &s.card {
        Some(c) => card(k, ui, c),
        None => {
            ui.dialog_head(t("Automatic agents"), t("Hand over what comes back in every design."), close);
            list(k, ui)
        }
    })
}
fn face(ui: &mut Ui<'_, crate::Msg>, name: &str, side: f32) {
    person::face(ui, name, crew::color(crew::of(name)), side)
}
fn when_words(w: When) -> &'static str {
    t(match w {
        When::Ready => "When a frame is ready",
        When::Daily => "Every day",
        When::Asked => "On request",
    })
}

fn list<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let all = &k.own.prefs.automatic;
    ui.col("in", bx().fill_w().gap(2.0).max_h(ui.window().1 * 0.6).scroll().pads(12.0, 0.0, 12.0, 12.0), |ui| {
        for a in all {
            ui.row(a.id.as_str(), bx().fill_w().mid().gap(12.0).pad_xy(8.0, 8.0).round(8.0).hover(FIELD), |ui| {
                face(ui, &a.name, 28.0);
                ui.col("words", bx().fill_w().gap(1.0), |ui| {
                    ui.text(a.name.as_str(), txt(13.0).medium());
                    ui.text(if a.when == When::Daily { plan(a) } else { when_words(a.when).into() }, txt(12.0).color(INK_MUTED));
                });
                ui.icon_button("run", Icon::Play, 28.0, false, msg(Msg::Run(a.id.clone()))).tip(t("Run now"), "");
            })
            .on_click(msg(Msg::Card(Some(a.id.clone()))));
        }
        if all.is_empty() {
            examples(ui)
        }
    });
    if !all.is_empty() {
        ui.row("foot", bx().fill_w().pads(20.0, 0.0, 20.0, 20.0), |ui| {
            ui.push();
            ui.text_button("new", t("New agent"), true, msg(Msg::Card(None)));
        });
    }
}
/// The first time: what they are good for, each a card half filled.
fn examples(ui: &mut Ui<'_, crate::Msg>) {
    for (i, (name, task, ..)) in EXAMPLES.iter().enumerate().filter(|(_, e)| e.3 != When::Daily) {
        ui.row(("from", i), bx().fill_w().mid().gap(12.0).pad_xy(8.0, 8.0).round(8.0).hover(FIELD), |ui| {
            face(ui, &plain(t(name)), 28.0);
            ui.col("words", bx().fill_w().gap(1.0), |ui| {
                ui.text(t(name), txt(13.0).medium());
                ui.text(t(task), txt(12.0).line(17.0).color(INK_MUTED).wrap().fill());
            });
            ui.icon(Icon::Chevron, 14.0, INK_FAINT);
        })
        .on_click(msg(Msg::From(i)));
    }
    ui.row("own", bx().fill_w().mid().gap(12.0).pad_xy(8.0, 8.0).round(8.0).hover(FIELD), |ui| {
        ui.row("sign", bx().size(28.0, 28.0).center().round(14.0).bg(FIELD), |ui| _ = ui.icon(Icon::Plus, 14.0, INK_MUTED));
        ui.text(t("Something else"), txt(13.0).medium());
    })
    .on_click(msg(Msg::Card(None)));
}

fn card<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, c: &'a Automatic) {
    let (s, name) = (&k.agents.autos, plain(&c.name));
    let taken = is_taken(&k.own.prefs, c);
    let small = |ui: &mut Ui<'_, crate::Msg>, words: &'static str| _ = ui.text(t(words), txt(12.0).color(INK_MUTED));
    let hint = |ui: &mut Ui<'_, crate::Msg>, words: &'static str| _ = ui.text(t(words), txt(12.0).line(17.0).color(INK_FAINT).wrap().fill());
    ui.row("head", bx().fill_w().h(56.0).mid().gap(6.0).pads(14.0, 0.0, 16.0, 0.0), |ui| {
        ui.icon_button("back", Icon::ChevronLeft, 28.0, false, msg(Msg::Back)).tip(t("Back"), "");
        let title = if c.id.is_empty() { t("New agent") } else { t("Automatic agent") };
        ui.text(title, txt(16.0).face(Face::Display).fill());
    });
    ui.col("in", bx().fill_w().gap(18.0).max_h(ui.window().1 - 220.0).scroll().pads(20.0, 4.0, 20.0, 20.0), |ui| {
        ui.row("who", bx().fill_w().mid().gap(12.0), |ui| {
            face(ui, if name.is_empty() { "?" } else { &name }, 40.0);
            ui.col("name", bx().fill_w().gap(4.0), |ui| {
                ui.row("box", bx().fill_w().h(32.0).mid().round(6.0).bg(FIELD).hover(FIELD_HOVER).pad_xy(10.0, 0.0), |ui| {
                    let look = Field::new(txt(14.0).medium()).hint(t("Name it")).at(bx().fill());
                    ui.field(("name", s.turn), &c.name, look).on_text(|w| msg(Msg::Name(w))).on_key(Key::Enter, Mods::NONE, msg(Msg::Save));
                });
                if taken {
                    ui.text(t("Another agent has this name."), txt(12.0).color(DANGER));
                }
            });
        });
        ui.col("what", bx().fill_w().gap(6.0), |ui| {
            small(ui, "What it does");
            ui.col("box", bx().fill_w().round(6.0).bg(FIELD).hover(FIELD_HOVER).pad_xy(10.0, 8.0), |ui| {
                let look = Field::new(txt(13.0).line(18.0)).multi().hint(t("For example: make a dark version"));
                ui.field(("task", s.turn), &c.task, look.at(bx().fill_w().min_h(72.0))).on_text(|w| msg(Msg::Task(w)));
            });
        });
        ui.col("when", bx().fill_w().gap(6.0), |ui| {
            small(ui, "When it works");
            ui.segments("all", |ui| {
                for (i, w) in [When::Ready, When::Daily, When::Asked].into_iter().enumerate() {
                    ui.segment(i, when_words(w), c.when == w, msg(Msg::When(w)));
                }
            });
            hint(ui, match c.when {
                When::Ready => "It begins when you mark a frame ready for development.",
                When::Daily => CLOSED,
                When::Asked => "It begins when you press play beside its name.",
            })
        });
        if c.when == When::Daily {
            schedule(k, ui, c)
        }
        ui.col("rights", bx().fill_w().gap(6.0), |ui| {
            small(ui, "Rights");
            ui.segments("all", |ui| {
                ui.segment("look", t("Look only"), !c.draws, msg(Msg::Draws(false)));
                ui.segment("draw", t("Draw"), c.draws, msg(Msg::Draws(true)));
            });
            hint(ui, if c.draws { "It works in frames of its own, beside yours." } else if !has_a_sight(c) { "To look, it needs one of your documents: choose it above." } else { "It leaves its notes on the design and changes nothing." })
        });
        ui.row("pair", bx().fill_w().gap(12.0), |ui| model_and_web(k, ui, c));
    });
    ui.row("foot", bx().fill_w().mid().gap(8.0).pads(20.0, 0.0, 20.0, 20.0), |ui| {
        if !c.id.is_empty() {
            ui.text_button("delete", t("Delete"), false, msg(Msg::Delete));
        }
        ui.push();
        let is_whole = is_whole(&k.own.prefs, c);
        ui.text_button("save", t(if c.id.is_empty() { "Create" } else { "Save" }), is_whole, msg(Msg::Save));
    });
}
fn model_and_web<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, c: &'a Automatic) {
    let (s, models) = (&k.agents.autos, k.models());
    let model = models.iter().find(|m| m.id == c.model);
    pick(s, ui, "Model", model.map_or(t("As in the chat"), |m| m.name.as_str()), || {
        let own = |id: &str, name: String, on| Item::new(name, msg(Msg::Model(id.into()))).on(on);
        [own("", t("As in the chat").into(), model.is_none())].into_iter().chain(models.iter().map(|m| own(&m.id, m.name.clone(), m.id == c.model))).collect()
    });
    const WEB: [(OwnWeb, &str); 3] = [(OwnWeb::Chat, "As in the chat"), (OwnWeb::Off, "Blocked"), (OwnWeb::On, "Allowed")];
    let shown = WEB.iter().find(|w| w.0 == c.web).map_or("", |w| t(w.1));
    pick(s, ui, "Internet access", shown, || WEB.iter().map(|w| Item::new(t(w.1), msg(Msg::Web(w.0))).on(w.0 == c.web)).collect())
}
fn pick<'a>(s: &State, ui: &mut Ui<'a, crate::Msg>, name: &'static str, shown: &str, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.col(name, bx().fill_w().gap(6.0), |ui| {
        ui.text(t(name), txt(12.0).color(INK_MUTED));
        ui.stack("at", bx().fill_w(), |ui| {
            ui.choice("choice", shown, msg(Msg::List(Some(name))));
            if s.list == Some(name) {
                ui.menu("list", Float::Under(4.0), 200.0, items(), msg(Msg::List(None)))
            }
        });
    });
}

// ---- the hour, the days and the document

const CLOSED: &str = "If Kalka is closed at that hour, it begins as soon as you open it again.";

/// The short names of the days, Monday first.
fn day_names() -> Vec<&'static str> {
    t("Mon Tue Wed Thu Fri Sat Sun").split(' ').collect()
}
/// `Every day, 8:00 AM`.
fn plan(a: &Automatic) -> String {
    let days = match a.days & EVERY_DAY {
        0 => return t("Paused").into(),
        EVERY_DAY => t("Every day").to_string(),
        WORK_DAYS => t("Weekdays").to_string(),
        d => day_names().iter().enumerate().filter(|(i, _)| d >> i & 1 == 1).map(|(_, n)| *n).collect::<Vec<_>>().join(", "),
    };
    format!("{days}, {}", when::written_hour(a.at * 60))
}
/// The next time it works: `Tomorrow, 8:00 AM`.
fn comes(a: &Automatic) -> String {
    let Some(at) = super::daily::next(a, state::now()) else { return t("Paused").into() };
    let day = when::local(at).0;
    let names = day_names();
    let name = match day - when::today() {
        0 => t("Today"),
        1 => t("Tomorrow"),
        _ => names.get(when::weekday(day) as usize).copied().unwrap_or_default(),
    };
    format!("{name}, {}", when::hour(at))
}
fn stem(path: &str) -> String {
    std::path::Path::new(path).file_stem().unwrap_or_default().to_string_lossy().into_owned()
}
/// The documents of this computer it could work in, the last ones opened.
fn places(k: &Kalka) -> impl Iterator<Item = &str> {
    let ours = |p: &std::path::Path| p.extension().is_none_or(|e| e.eq_ignore_ascii_case("kalka"));
    let is_own = |p: &str| k.own.prefs.automatic.iter().any(|a| a.own == p);
    k.own.prefs.recent.iter().map(|r| r.path.as_str()).filter(move |p| ours(p.as_ref()) && k.copy_of(p.as_ref()).is_none() && !is_own(p)).take(PLACES)
}
fn schedule<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, c: &'a Automatic) {
    let s = &k.agents.autos;
    let line = bx().fill_w().gap(12.0);
    ui.row("schedule", if s.home { line } else { line.wrap(12.0) }, |ui| {
        ui.col("hour", bx().w(116.0).gap(6.0), |ui| {
            ui.text(t("Hour"), txt(12.0).color(INK_MUTED));
            drop_list(s, ui, "Hour", &when::written_hour(c.at * 60), || {
                (0..48).map(|n| (FIRST_HOUR + n * 30) % (24 * 60)).map(|m| Item::new(when::written_hour(m * 60), msg(Msg::Hour(m))).on(m == c.at)).collect()
            })
        });
        ui.col("days", bx().gap(6.0), |ui| {
            ui.text(t("Days"), txt(12.0).color(INK_MUTED));
            ui.row("all", bx().h(28.0).mid().gap(4.0), |ui| {
                for (i, name) in day_names().into_iter().enumerate() {
                    let on = c.days >> i & 1 == 1;
                    let look = bx().h(28.0).min_w(34.0).center().pad_xy(6.0, 0.0).round(6.0);
                    ui.row(i, if on { look.bg(ACCENT_SOFT) } else { look.bg(FIELD).hover(FIELD_HOVER) }, |ui| {
                        ui.text(name, txt(12.0).medium().color(if on { INK } else { INK_FAINT }));
                    })
                    .on_click(msg(Msg::Day(i as i64)));
                }
            });
        });
        ui.col("place", bx().fill_w().gap(6.0), |ui| {
            ui.text(t("Where it works"), txt(12.0).color(INK_MUTED));
            let shown = if c.place.is_empty() { t("A document of its own").to_string() } else { stem(&c.place) };
            drop_list(s, ui, "Where it works", &shown, || {
                let own = Item::new(t("A document of its own"), msg(Msg::Place(String::new()))).on(c.place.is_empty());
                [own].into_iter().chain(places(k).map(|p| Item::new(stem(p), msg(Msg::Place(p.into()))).on(p == c.place))).collect()
            })
        });
    });
}
fn drop_list<'a>(s: &State, ui: &mut Ui<'a, crate::Msg>, name: &'static str, shown: &str, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.stack("at", bx().fill_w(), |ui| {
        ui.choice("choice", shown, msg(Msg::List(Some(name))));
        if s.list == Some(name) {
            ui.menu("list", Float::Under(4.0), 140.0, items(), msg(Msg::List(None)))
        }
    });
}

// ---- on Home

/// One is made or changed there.
pub(crate) fn is_at_home(k: &Kalka) -> bool {
    k.agents.autos.home && k.agents.autos.card.is_some()
}
/// The daily agents under the field of Home, as wide as it is given: one row, whatever their number. What waits
/// for the person comes first. `gap` is what is left between its neighbours when there is nothing.
pub(crate) fn at_home<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, gap: f32) {
    if !k.has_ai() {
        return ui.space(gap);
    }
    let s = &k.agents.autos;
    if let Some(c) = s.card.as_ref().filter(|_| s.home) {
        ui.space(gap / 2.0);
        at_home_card(k, ui, c);
        return ui.space(gap / 2.0);
    }
    let all = super::daily::all(k);
    if all.is_empty() {
        // One line, in the room there is: the documents stay where they were.
        ui.row("daily", bx().fill_w().h(gap).center(), |ui| {
            ui.row("begin", bx().h(36.0).mid().gap(10.0).pad_xy(12.0, 0.0).round(8.0).hover(FIELD), |ui| {
                face(ui, "Muse", 20.0);
                let ink = if ui.hot() { INK } else { INK_MUTED };
                ui.text(t("Give an agent a task to do every day"), txt(14.0).color(ink));
                ui.icon(Icon::Plus, 14.0, ink);
            })
            .on_click(msg(Msg::AtHome(None)));
        });
        return;
    }
    // Three where their words have room, else two.
    let room = ui.window().0 - if k.own.prefs.folded { 52.0 } else { 250.0 };
    let in_row = if room < 760.0 { 2 } else { 3 };
    let count = all.len();
    let from = s.from.min(count.saturating_sub(1)) / in_row * in_row;
    ui.space(gap / 2.0);
    ui.col("daily", bx().fill_w().gap(12.0), |ui| {
        ui.row("head", bx().fill_w().h(28.0).mid().gap(4.0), |ui| {
            ui.text(t("Daily agents"), txt(15.0).semibold().fill());
            if count > in_row {
                if from > 0 {
                    ui.icon_button("back", Icon::ChevronLeft, 28.0, false, msg(Msg::Row(from - in_row))).tip(t("Back"), "");
                }
                ui.text(format!("{}–{} / {count}", from + 1, (from + in_row).min(count)), txt(12.0).color(INK_FAINT));
                if from + in_row < count {
                    ui.icon_button("next", Icon::Chevron, 28.0, false, msg(Msg::Row(from + in_row))).tip(t("Next"), "");
                }
            }
            ui.icon_button("new", Icon::Plus, 28.0, false, msg(Msg::AtHome(None))).tip(t("New agent"), "");
        });
        ui.row("cards", bx().fill_w().gap(12.0), |ui| {
            for (n, (a, stand)) in all.into_iter().skip(from).take(in_row).enumerate() {
                one(k, ui, a, stand, n)
            }
            // A card alone is not stretched over the row.
            for n in count.saturating_sub(from)..in_row {
                ui.rect(("none", n), bx().fill_w());
            }
        });
    });
    ui.space(gap / 2.0)
}
fn one<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, a: &'a Automatic, stand: Stand, n: usize) {
    let cut = a.fate == Fate::Began && stand == Stand::Rests;
    let (words, ink) = match stand {
        Stand::Asks(_) => (t("It has a question").to_string(), ACCENT_TEXT),
        Stand::Working => (t("At work…").into(), INK_MUTED),
        Stand::New if a.fate == Fate::Failed => (a.said.clone(), DANGER),
        Stand::New if a.said.is_empty() => (t("Done").into(), INK),
        Stand::New => (a.said.clone(), INK),
        Stand::Rests if cut => (t("Stopped when Kalka closed").into(), INK_MUTED),
        Stand::Rests => (comes(a), INK_MUTED),
    };
    let has_work = matches!(stand, Stand::Asks(_) | Stand::New | Stand::Working) || !a.boards.is_empty();
    let does = msg(if has_work { Msg::See(a.id.clone()) } else { Msg::AtHome(Some(a.id.clone())) });
    let come = kalka_ui::Enter::From(0.0, 10.0, n as f32 * 0.03);
    ui.row(a.id.as_str(), bx().fill_w().h(72.0).mid().gap(10.0).pads(12.0, 0.0, 12.0, 0.0).round(12.0).bg(CARD).hover(FIELD_HOVER).enter(come), |ui| {
        let hot = ui.hot();
        face(ui, &a.name, 32.0);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.row("name", bx().fill_w().mid().gap(6.0), |ui| {
                ui.text(a.name.as_str(), txt(14.0).medium().line(20.0));
                if matches!(stand, Stand::Asks(_) | Stand::New) {
                    ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(if a.fate == Fate::Failed { DANGER } else { ACCENT }));
                }
            });
            ui.text(words, txt(12.0).line(17.0).color(ink).wrap().lines(2).fill());
        });
        if hot {
            ui.col("do", bx().gap(2.0), |ui| {
                if !matches!(stand, Stand::Asks(_) | Stand::Working) {
                    ui.icon_button("run", Icon::Play, 26.0, false, msg(Msg::Run(a.id.clone()))).tip(t("Run now"), "");
                }
                ui.icon_button("change", Icon::Sliders, 26.0, false, msg(Msg::AtHome(Some(a.id.clone())))).tip(t("Change"), "");
            });
        } else if let Some(p) = super::daily::picture(k, a) {
            let (w, h) = super::daily::PICTURE;
            ui.image("picture", bx().size(w as f32 / 2.0, h as f32 / 2.0), p, 6.0);
        }
    })
    .on_click(does)
    // The whole of it, when the card has only its beginning.
    .tip(if a.said.chars().count() > 50 { a.said.clone() } else { String::new() }, "");
}

/// One being made or changed, in the place of the row.
fn at_home_card<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, c: &'a Automatic) {
    let (s, name) = (&k.agents.autos, plain(&c.name));
    let come = kalka_ui::Enter::From(0.0, 10.0, 0.0);
    let card = ui.col("daily-card", bx().fill_w().gap(14.0).pads(16.0, 14.0, 16.0, 16.0).round(12.0).bg(CARD).enter(come), |ui| {
        ui.row("who", bx().fill_w().mid().gap(10.0), |ui| {
            face(ui, if name.is_empty() { "?" } else { &name }, 32.0);
            ui.row("box", bx().w(220.0).h(28.0).mid().round(6.0).bg(FIELD).hover(FIELD_HOVER).pad_xy(10.0, 0.0), |ui| {
                let look = Field::new(txt(13.0).medium()).hint(t("Name it")).at(bx().fill());
                ui.field(("name", s.turn), &c.name, look).on_text(|w| msg(Msg::Name(w))).on_key(Key::Enter, Mods::NONE, msg(Msg::Save));
            });
            if is_taken(&k.own.prefs, c) {
                ui.text(t("Another agent has this name."), txt(12.0).color(DANGER));
            }
        });
        ui.col("box", bx().fill_w().round(8.0).bg(FIELD).hover(FIELD_HOVER).pad_xy(12.0, 10.0), |ui| {
            let look = Field::new(txt(14.0).line(20.0)).multi().auto().hint(t("What should it do each time?"));
            ui.field(("task", s.turn), &c.task, look.at(bx().fill_w().min_h(40.0))).on_text(|w| msg(Msg::Task(w)));
        });
        if c.id.is_empty() && c.task.trim().is_empty() {
            ui.row("ideas", bx().fill_w().mid().gap(6.0).wrap(6.0), |ui| {
                ui.text(t("For example"), txt(12.0).line(28.0).color(INK_FAINT));
                let is_new = |name: &'static str| !k.own.prefs.automatic.iter().any(|a| a.name == plain(t(name)));
                for (i, (name, task, ..)) in EXAMPLES.iter().enumerate().filter(|(_, e)| e.3 == When::Daily && is_new(e.0)) {
                    ui.row(i, bx().h(28.0).mid().gap(6.0).pads(6.0, 0.0, 10.0, 0.0).round(14.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                        face(ui, &plain(t(name)), 18.0);
                        ui.text(t(name), txt(13.0));
                    })
                    .on_click(msg(Msg::From(i)))
                    .tip(t(task), "");
                }
            });
        }
        schedule(k, ui, c);
        if s.more {
            ui.row("more-in", bx().fill_w().gap(12.0), |ui| {
                if !c.place.is_empty() {
                    ui.col("rights", bx().fill_w().gap(6.0), |ui| {
                        ui.text(t("Rights"), txt(12.0).color(INK_MUTED));
                        ui.segments("all", |ui| {
                            ui.segment("look", t("Look only"), !c.draws, msg(Msg::Draws(false)));
                            ui.segment("draw", t("Draw"), c.draws, msg(Msg::Draws(true)));
                        });
                    });
                }
                model_and_web(k, ui, c)
            });
        }
        ui.text(t(CLOSED), txt(12.0).line(17.0).color(INK_FAINT).wrap().fill());
        ui.row("foot", bx().fill_w().mid().gap(8.0), |ui| {
            if !c.id.is_empty() {
                ui.text_button("delete", t("Delete"), false, msg(Msg::Delete));
            }
            if !s.more {
                ui.text_button("more", t("More options"), false, msg(Msg::More));
            }
            ui.push();
            ui.text_button("cancel", t("Cancel"), false, msg(Msg::Back));
            ui.text_button("save", t(if c.id.is_empty() { "Create" } else { "Save" }), is_whole(&k.own.prefs, c), msg(Msg::Save));
        });
    });
    card.on_key(Key::Esc, Mods::NONE, msg(Msg::Back));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_can_be_called() {
        assert_eq!((plain(" Text  checker! "), plain("Été 2"), plain("!!")), ("Text-checker".into(), "Été-2".into(), String::new()));
        assert_eq!(crew::named("@text-checker look again"), None);
        let who = crew::of("Text-checker");
        assert!(who > crew::REVIEWER && crew::of("Text-checker") == who && crew::name(who) == "Text-checker");
        assert_eq!(crew::named("@text-checker look again"), Some((who, "look again")));
        let (mut p, mut a) = (Prefs::default(), Automatic { name: "pebble".into(), task: "x".into(), ..Default::default() });
        assert!(!is_whole(&p, &a));
        a.name = "Checker".into();
        assert!(is_whole(&p, &a));
        p.automatic.push(Automatic { id: "1".into(), ..a.clone() });
        assert!(!is_whole(&p, &a))
    }
}
