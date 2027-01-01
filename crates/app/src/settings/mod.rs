// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The settings: a list of pages on the left, a page on the right, in the place of the document.
//! Each page is a function; what several share is in `bricks`.
mod agent;
pub(crate) mod bricks;
mod brain_window;
mod brain_marks;
mod brains;
pub(crate) use brain_marks::{library, pile, tile};
pub(crate) use brains::{Choice, logo, offered};
mod device;
pub(crate) use device::{price, short};
mod far;
mod general;
mod jobs;
mod key_window;
pub(crate) mod links;
mod market;
mod phone;
pub(crate) mod server;
mod skills;
pub(crate) mod storage;
mod team;
pub(crate) mod tools;

pub(crate) use device::save_diary;
pub(crate) use jobs::{Known, ears, face};

use crate::bell::Tone;
use crate::shell::Pop;
use crate::{Kalka, keys, state::now, t};
use kalka_prefs::{Animations, Prefs, Theme};
use kalka_ui::theme::*;
use kalka_ui::{App, Cx, Icon, Key, Mods, Ui, bx, txt};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Page {
    #[default]
    Account,
    Team,
    Preferences,
    Shortcuts,
    Agent,
    Skills,
    Models,
    Mcp,
    Activity,
}

struct Entry {
    page: Page,
    icon: Icon,
    words: &'static str,
    /// Under the title of the page.
    about: &'static str,
    /// The page it is reached from. Those that have none are in the list.
    under: Option<Page>,
}
const fn entry(page: Page, icon: Icon, words: &'static str, about: &'static str) -> Entry {
    Entry { page, icon, words, about, under: None }
}
const fn under(of: Page, page: Page, icon: Icon, words: &'static str, about: &'static str) -> Entry {
    Entry { page, icon, words, about, under: Some(of) }
}
const PAGES: [Entry; 9] = [
    entry(Page::Account, Icon::User, "Account", "Who you are for the people you work with, and where you share files with them."),
    entry(Page::Team, Icon::People, "Team", "The people of your server, and how they get in."),
    entry(Page::Preferences, Icon::Palette, "Preferences", "How the app looks, speaks and answers to your hand."),
    under(Page::Preferences, Page::Shortcuts, Icon::Keyboard, "Shortcuts", "Every command and its keys."),
    // Its face is drawn instead.
    entry(Page::Agent, Icon::Smile, "Agent", "How far it goes by itself, how many of them work, and what it adds at the end."),
    under(Page::Agent, Page::Skills, Icon::Wand, "Skills", "Ways of working you teach the agent once. Type a slash in the chat to use one."),
    entry(Page::Models, Icon::Brain, "Models", "Connect an AI, then give each job to the one you want."),
    entry(Page::Mcp, Icon::Plug, "MCP connections", "What your agent can look into, and the apps that can draw here with you."),
    entry(Page::Activity, Icon::Activity, "Activity", "What the AI used, and how the app is doing."),
];
/// These pages are only about AI: they are not there for someone who wants none.
fn is_of_ai(p: Page) -> bool {
    matches!(p, Page::Agent | Page::Skills | Page::Models | Page::Mcp)
}
/// In a page of a browser, who answers and whose account it is are not the app's to say.
fn is_left_out(k: &Kalka, p: Page) -> bool {
    kalka_here::BROWSER && (is_of_ai(p) || matches!(p, Page::Account | Page::Team | Page::Activity)) || is_of_ai(p) && !k.has_ai()
}
/// What a page says of itself.
fn about(k: &Kalka, e: &Entry) -> &'static str {
    t(if e.page == Page::Activity && !k.has_ai() { "How the app is doing." } else { e.about })
}
fn of(p: Page) -> &'static Entry {
    PAGES.iter().find(|e| e.page == p).expect("every page is in the list")
}

#[derive(Default)]
pub struct State {
    open: bool,
    page: Page,
    /// What few people change is shown, on the page that is open.
    advanced: bool,
    /// The page is opened at its end, once for each number.
    end: u64,
    /// The computer asks for fewer animations.
    calm: Arc<AtomicBool>,
    device: device::State,
    key: Option<key_window::Window>,
    brains: brains::State,
    brain: Option<brain_window::Window>,
    storage: Option<storage::Window>,
    pub(crate) links: links::State,
    pub(crate) server: server::State,
    tools: tools::State,
    team: team::State,
    agent: agent::State,
    skills: skills::State,
}

impl State {
    /// Each window has its own.
    pub(crate) fn shown(&mut self) -> &mut bool {
        &mut self.open
    }
    pub fn is_open(&self) -> bool {
        self.open
    }
    pub fn close(&mut self) {
        self.open = false;
        self.key = None;
        self.put_away()
    }
    /// Closes what is beside the page.
    fn put_away(&mut self) {
        self.brain = None;
        self.storage = None;
        self.end = 0;
        self.links.form = None;
        (self.tools.open, self.tools.setup) = (false, false);
        self.team.close()
    }
    /// Asks the computer what it says of animations; the answer comes later.
    pub fn look_at_system(&self, wake: Arc<dyn Fn() + Send + Sync>) {
        let calm = self.calm.clone();
        kalka_here::thread::spawn(move || {
            calm.store(kalka_sys::wants_calm(), Ordering::Relaxed);
            wake()
        });
    }
    pub fn is_calm(&self, p: &Prefs) -> bool {
        p.animations == Animations::Off || self.calm.load(Ordering::Relaxed)
    }
}

/// A setting that is on or off.
type Switch = fn(&mut Prefs) -> &mut bool;
/// A setting that is one of several words.
type Pick = fn(&mut Prefs) -> &mut String;

#[derive(Clone, Debug)]
pub enum Msg {
    Show(Page),
    Back,
    /// Closes the panel beside the page.
    Aside,
    Flip(Switch),
    /// One of the few choices of a setting.
    Set(fn(&mut Prefs)),
    /// One of the names a setting takes.
    Pick(Pick, String),
    /// The same for one that needs a key first: its window opens.
    Need(Pick, String, &'static key_window::Service, &'static str),
    /// Folds or unfolds the end of the page.
    Advanced,
    Key(key_window::Msg),
    Brain(brain_window::Msg),
    Storage(storage::Msg),
    Link(links::Msg),
    Server(server::Msg),
    Tools(tools::Msg),
    Team(team::Msg),
    Agent(agent::Msg),
    Skill(skills::Msg),
    Voice(crate::voice::Msg),
    Theme(Theme),
    Animations(Animations),
    Language(&'static str),
    Name(String),
    Creature,
    Photo,
    NoPhoto,
    /// `true` for the one with Shift.
    Nudge(bool, String),
    /// A page of the web.
    Web(&'static str),
    Device(device::Msg),
    Phone(crate::agent::phone::Msg),
    Renew(crate::renew::Msg),
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Settings(m)
}

/// Opens the panel of a new model, over any screen.
/// Opens a page in the browser.
pub(crate) fn page_of(address: &'static str) -> crate::Msg {
    crate::Msg::Settings(Msg::Web(address))
}
/// Opens the window of a key.
pub(crate) fn key_of(s: &'static Known) -> crate::Msg {
    crate::Msg::Settings(jobs::key_of(s, s.service.id))
}
pub(crate) use key_window::{Hidden, ask_for as ask_for_key, this_computer, under as key_under};
pub(crate) fn add_a_model() -> crate::Msg {
    msg(Msg::Brain(brain_window::Msg::Add(kalka_prefs::MAKERS[0].id)))
}

/// Shows the settings, at the page they were left on.
pub fn open(k: &mut Kalka) {
    if !k.settings.open {
        if let Some(t) = k.tabs.get_mut(k.tab) {
            t.edit.stop()
        }
        k.settings.open = true;
        leave_ai(k);
        // Known by the time the page of the models is asked for.
        brains::look(k);
        arrive(k)
    }
}

/// Shows this page of the settings.
pub fn open_at(k: &mut Kalka, p: Page) {
    k.settings.put_away();
    (k.settings.page, k.settings.advanced) = (p, false);
    leave_ai(k);
    if k.settings.open { arrive(k) } else { open(k) }
}
/// Without AI, its pages give way to the one that brings it back.
fn leave_ai(k: &mut Kalka) {
    if is_left_out(k, k.settings.page) {
        k.settings.page = Page::Preferences
    }
}
/// At what is under the person's hand, the last of the preferences.
pub fn open_at_hand(k: &mut Kalka) {
    static TIMES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    open_at(k, Page::Preferences);
    k.settings.end = TIMES.fetch_add(1, Ordering::Relaxed)
}
/// Looks which agents of the command line this computer has.
pub fn look_at_programs(k: &Kalka) {
    brains::look(k)
}

/// Closes the windows of a key or of a model that stand open over a page: the page is left.
pub fn shut_windows(k: &mut Kalka) {
    (k.settings.key, k.settings.brain) = (None, None)
}

/// Looks at what the page on screen shows of the computer: it may have changed since.
fn arrive(k: &mut Kalka) {
    match k.settings.page {
        Page::Account => server::look(k),
        Page::Team => team::look(k),
        Page::Models | Page::Agent => brains::look(k),
        Page::Skills => skills::look(k),
        _ => {}
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let was = k.settings.page;
    let s = &mut k.settings;
    match m {
        Msg::Show(p) if p == s.page => {}
        Msg::Show(p) => {
            s.put_away();
            s.page = p
        }
        Msg::Back => s.close(),
        Msg::Aside => s.put_away(),
        Msg::Flip(of) => k.own.prefs.set(|p| {
            let v = of(p);
            *v = !*v
        }),
        Msg::Pick(of, to) => {
            k.pop = None;
            k.own.prefs.set(|p| *of(p) = to)
        }
        Msg::Need(of, to, service, at) => {
            k.pop = None;
            k.own.prefs.set(|p| *of(p) = to);
            key_window::update(k, key_window::Msg::Open(service, at))
        }
        Msg::Advanced => s.advanced = !s.advanced,
        Msg::Set(f) => {
            k.pop = None;
            s.agent.typing_steps = false;
            k.own.prefs.set(f)
        }
        Msg::Link(m) => links::update(k, m),
        Msg::Server(m) => server::update(k, m),
        Msg::Tools(m) => tools::update(k, m, cx),
        Msg::Team(m) => team::update(k, m, cx),
        Msg::Agent(m) => agent::update(k, m),
        Msg::Skill(m) => skills::update(k, m),
        Msg::Voice(m) => {
            k.pop = None;
            crate::voice::update(k, m)
        }
        Msg::Key(key_window::Msg::GoOn) => {
            if let Some(m) = key_window::go_on(k) {
                k.update(m, cx)
            }
        }
        Msg::Key(m) => key_window::update(k, m),
        Msg::Brain(m) => brain_window::update(k, m),
        Msg::Storage(m) => storage::update(k, m),
        Msg::Theme(t) => k.own.prefs.set(|p| p.theme = t),
        Msg::Animations(a) => {
            k.pop = None;
            k.own.prefs.set(|p| p.animations = a)
        }
        Msg::Language(l) => {
            k.pop = None;
            k.own.prefs.set(|p| p.language = l.into())
        }
        Msg::Name(n) => k.own.prefs.set(|p| p.name = n.trim().chars().take(60).collect()),
        Msg::Creature => {
            k.own.prefs.set(|p| (p.seed, p.color) = crate::person::fresh());
            if k.photo.is_some() {
                k.photo.forget(&k.own.disk)
            }
        }
        Msg::Photo => k.ask_photo(),
        Msg::NoPhoto => k.photo.forget(&k.own.disk),
        Msg::Nudge(big, s) => {
            if let Ok(v) = s.trim().replace(',', ".").parse::<f32>()
                && v.is_finite()
                && v > 0.0
            {
                let v = v.clamp(0.01, 10_000.0);
                k.own.prefs.set(|p| if big { p.big_nudge = v } else { p.nudge = v })
            }
        }
        Msg::Web(a) => {
            if !(k.browse)(a) {
                k.say_so(Tone::Wrong, t("Your browser could not be opened.").into())
            }
        }
        Msg::Phone(m) => crate::agent::phone::update(k, m),
        Msg::Device(m) => device::update(k, m, cx),
        Msg::Renew(m) => crate::renew::update(k, m, cx),
    }
    if k.settings.page != was {
        k.settings.advanced = false;
        arrive(k)
    }
}

pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    if k.settings.page == Page::Shortcuts && keys::key(k, key, mods) {
        return true;
    }
    if key == Key::Esc {
        if skills::leaves(k) {
            return true;
        }
        k.settings.close();
        return true;
    }
    false
}

const TOP_H: f32 = 43.0;
const SIDE_W: f32 = 250.0;
/// The widest a page gets.
const PAGE_W: f32 = 820.0;
/// And the narrowest.
const LEAST_W: f32 = 300.0;

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    ui.col("settings", bx().fill().bg(GROUND), |ui| {
        bar(k, ui);
        ui.row("main", bx().fill().pads(8.0, 0.0, 8.0, 8.0), |ui| {
            ui.row("sheet", bx().fill().bg(PANEL).border(LINE).round(12.0).pad(1.0), |ui| {
                let beside = k.settings.brain.is_some() || k.settings.storage.is_some() || k.settings.links.form.is_some() || k.settings.tools.open || k.settings.tools.setup;
                let taken = if beside { bricks::BESIDE + 1.0 } else { 0.0 };
                let room = ui.window().0 - 19.0 - taken - 64.0;
                // In a small window, the list of the pages makes room for the panel.
                let listed = !beside || room - SIDE_W >= LEAST_W;
                if listed {
                    ui.col("side", bx().w(SIDE_W).fill_h().gap(2.0).pads(9.0, 12.0, 10.0, 12.0).scroll(), |ui| side(k, ui));
                    ui.vline();
                }
                let wide = (room - if listed { SIDE_W } else { 0.0 }).min(PAGE_W);
                // The corners on the right are those of the sheet.
                ui.col("page", bx().fill().bg(PAGE).rounds(if beside { [0.0; 4] } else { [0.0, 11.0, 11.0, 0.0] }), |ui| {
                    // Each page scrolls by itself, from its top.
                    if k.settings.end > 0 {
                        ui.show_end(k.settings.page as u8, k.settings.end)
                    }
                    ui.stack(k.settings.page as u8, bx().fill().scroll().justify(kalka_ui::Align::Center).pads(0.0, 46.0, 0.0, 48.0), |ui| {
                        // Rows and logos stand on the lines of the words, their ground around them.
                        ui.col("in", bx().w(wide + bricks::HANGS * 2.0), |ui| page(k, ui, wide));
                    });
                    skills::bar(k, ui)
                });
                brain_window::view(k, ui);
                storage::panel(k, ui);
                links::panel(k, ui);
                tools::panel(k, ui);
                tools::setup_panel(k, ui)
            });
        });
    }).holds_window(TOP_H);
    team::window(k, ui)
}

/// A panel asked for from elsewhere stands over what asked for it.
pub fn over<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    if !k.settings.is_open() {
        key_window::asked(k, ui)
    }
    if k.settings.is_open() || k.settings.storage.is_none() && k.settings.brain.is_none() {
        return;
    }
    let (w, h) = ui.window();
    let wide = bricks::BESIDE;
    let top = crate::layout::TOP_H;
    ui.row("beside", kalka_ui::sheet().size(wide, h - top - 8.0).float(kalka_ui::Float::Window(w - wide - 8.0, top)).level(12), |ui| {
        brain_window::view(k, ui);
        storage::panel(k, ui)
    });
}

fn bar<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.settings;
    ui.row("top", bx().fill_w().h(TOP_H).mid().gap(2.0).pads(ui.frame_buttons().0 + 10.0, 0.0, 8.0, 0.0), |ui| {
        // The only way out: a page has one arrow, beside its name.
        ui.icon_button("back", Icon::ChevronLeft, 28.0, false, msg(Msg::Back)).tip(t(if k.is_home() { "Back to Home" } else { "Back to design" }), "");
        ui.row("path", bx().fill_h().mid().gap(8.0).pads(4.0, 0.0, 0.0, 0.0), |ui| {
            let t14 = txt(14.0).color(INK_MUTED);
            ui.text(t("Settings"), t14);
            ui.text("/", t14);
            if let Some(p) = of(s.page).under {
                ui.row("under", bx().fill_h().mid(), |ui| {
                    let ink = if ui.hot() { INK } else { INK_MUTED };
                    ui.text(t(of(p).words), txt(14.0).color(ink));
                })
                .on_click(msg(Msg::Show(p)));
                ui.text("/", t14);
            }
            ui.text(t(of(s.page).words), txt(14.0).medium());
        });
    });
}

/// Where the person's own things are, without a server.
pub const HERE: &str = if kalka_here::BROWSER { "In your browser" } else { "On this computer" };

fn side<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("me", bx().fill_w().h(54.0).mid().gap(10.0).pads(10.0, 0.0, 0.0, 0.0), |ui| {
        k.my_face(ui, 32.0);
        ui.col("who", bx().fill_w(), |ui| {
            ui.text(k.my_name(), txt(15.0).semibold().line(20.0).fill());
            let place = if k.server().is_some() { k.own.prefs.account.server.as_str() } else { t(HERE) };
            ui.text(place, txt(13.0).color(INK_MUTED).line(19.0).fill());
        });
    });
    ui.space(10.0);
    // A page reached from another keeps that one marked.
    let at = of(k.settings.page).under.unwrap_or(k.settings.page);
    for e in PAGES.iter().filter(|e| e.under.is_none() && !is_left_out(k, e.page) && (e.page != Page::Team || at == Page::Team || team::is_for(k))) {
        let face = |ui: &mut Ui<'a, crate::Msg>| if e.page == Page::Agent { bricks::creature(ui, 0, 17.0, true) } else { _ = ui.icon(e.icon, 16.0, INK) };
        side_row_of(ui, e.words, face, t(e.words), at == e.page, false, msg(Msg::Show(e.page)))
    }
}

/// Shows the names of the column, or only its icons.
pub(crate) fn fold() -> crate::Msg {
    msg(Msg::Flip(|p| &mut p.folded))
}
/// A line of the column, here and on Home.
pub(crate) fn side_row(ui: &mut Ui<'_, crate::Msg>, key: &str, icon: Icon, words: &str, on: bool, folded: bool, m: crate::Msg) {
    side_row_of(ui, key, |ui| _ = ui.icon(icon, 16.0, INK), words, on, folded, m)
}
fn side_row_of<'a>(ui: &mut Ui<'a, crate::Msg>, key: &str, icon: impl FnOnce(&mut Ui<'a, crate::Msg>), words: &str, on: bool, folded: bool, m: crate::Msg) {
    let b = bx().fill_w().h(32.0).mid().gap(10.0).pads(if folded { 8.0 } else { 10.0 }, 0.0, 8.0, 0.0).round(8.0);
    let b = if on { b.glides(PILL) } else { b.hover(FIELD) };
    let r = ui.row(key, b, |ui| {
        ui.row("icon", bx().size(17.0, 17.0).center(), icon);
        if !folded {
            ui.text(words, txt(14.0).fill());
        }
    });
    let r = r.on_click(m);
    if folded {
        r.tip(words, "");
    }
}

fn page<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let e = of(k.settings.page);
    ui.row("heading", bx().fill_w().mid().gap(16.0).pads(bricks::HANGS, 0.0, bricks::HANGS, 32.0), |ui| {
        if e.page == Page::Agent {
            bricks::creature(ui, 0, 48.0, true)
        }
        ui.col("words", bx().fill_w().gap(if e.page == Page::Agent { 2.0 } else { 8.0 }), |ui| {
            ui.text(t(e.words), txt(24.0).face(kalka_ui::Face::Display).line(28.0));
            ui.text(about(k, e), txt(15.0).color(INK_MUTED).line(22.0).wrap().fill());
        });
    });
    match e.page {
        Page::Account => general::account(k, ui, wide),
        Page::Team => team::view(k, ui),
        Page::Preferences => general::preferences(k, ui, wide),
        Page::Shortcuts => _ = ui.col("keys", bx().fill_w().pad_xy(bricks::HANGS, 0.0), |ui| keys::view(k, ui, wide)),
        Page::Agent => agent::view(k, ui, wide),
        Page::Skills => skills::view(k, ui),
        Page::Models => brains::view(k, ui, wide),
        Page::Activity => device::view(k, ui, now()),
        Page::Mcp => {
            links::view(k, ui, wide);
            if !k.is_finding_services() {
                tools::apps(k, ui, wide)
            }
        }
    }
}

/// Reads what other threads made. Gives back what waited for the person to sign in.
pub(crate) fn woken(k: &mut Kalka) -> Option<crate::Msg> {
    let asked = key_window::woken(k);
    brain_window::woken(k);
    let then = storage::woken(k);
    links::woken(k);
    skills::woken(k);
    team::woken(k);
    server::woken(k).or(then).or(asked)
}

/// Opens or closes the choices of a setting.
fn pop(k: &Kalka, name: &'static str) -> crate::Msg {
    let p = Pop::Setting(name);
    crate::Msg::Pop((k.pop != Some(p)).then_some(p))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Tab, words};
    use kalka_ui::Harness;

    /// Words reach `t` through what pages are made of: they are looked for on the screen, not in the code.
    #[test]
    fn every_page_is_said_in_the_language_of_the_person() {
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(Tab::new(kalka_files::blank(), None));
        k.own.prefs.set(|p| {
            p.language = "fr".into();
            // One that is signed out, one that works, one put aside and one of the person's own.
            let link = |id: &str, name: &str, url: &str, on, auth| kalka_prefs::Link { id: id.into(), name: name.into(), url: url.into(), on, auth, ..Default::default() };
            let all = kalka_prefs::LIBRARIES;
            p.links = vec![link("1", "Mobbin", all[1].url, true, kalka_prefs::Auth::Browser), link("2", "Inspo", all[0].url, true, kalka_prefs::Auth::None), link("3", "Refero", all[2].url, false, kalka_prefs::Auth::None), link("4", "Rien", "http://127.0.0.1:9/mcp", true, kalka_prefs::Auth::Browser)];
        });
        k.own.log(kalka_prefs::Event { at: 1_798_000_000, kind: "x".into(), label: "x".into(), detail: "x".into(), bad: true });
        let mut h = Harness::new(k, 1440.0, 3000.0);
        open(&mut h.app);
        h.until(|k| k.looked());
        for e in &PAGES {
            (h.app.settings.page, h.app.settings.advanced) = (e.page, true);
            h.frame()
        }
        let opened = [
            (Page::Models, "Un autre modèle"),
            (Page::Models, "Ton serveur"),
            (Page::Account, "Stockage partagé"),
            (Page::Skills, "Nouvelle compétence"),
            (Page::Models, "Pexels"),
            (Page::Models, "Automatique"),
            (Page::Activity, "Voir le journal"),
            (Page::Activity, "Tout effacer"),
            (Page::Agent, "Demander"),
            (Page::Mcp, "Un autre service"),
            (Page::Mcp, "Claude Code"),
            (Page::Mcp, "Une autre app"),
            (Page::Mcp, "Mobbin"),
            (Page::Mcp, "Inspo"),
            (Page::Agent, "Choisir"),
        ];
        for (page, button) in opened {
            (h.app.settings.page, h.app.settings.advanced) = (page, true);
            h.frame();
            h.click_text(button);
            for more in ["Plus d’options", "Jeton", "Se connecter", "Local (commande)", "Environnement", "Réglages avancés", "Enregistrer", "Supprimer"] {
                // A trial does not leave this computer.
                if h.sees(more) && (page, more) != (Page::Mcp, "Se connecter") {
                    h.click_text(more)
                }
            }
            h.app.settings.put_away();
            (h.app.settings.key, h.app.pop) = (None, None)
        }
        // Signing in, while the browser is waited for, and once the service did not answer.
        h.app.settings.page = Page::Mcp;
        h.send(crate::Msg::Settings(Msg::Link(links::Msg::SignIn("4".into()))));
        h.frame();
        h.wait(0.2);
        // A search, while the directory is asked, and once it did not answer.
        h.app.services_are_in("http://127.0.0.1:9".into());
        market::find(&mut h.app, "zz".into());
        h.frame();
        h.until(|k| !k.is_asking_directory());
        h.frame();
        market::find(&mut h.app, String::new());
        h.app.settings.page = Page::Account;
        for n in 0.. {
            let more = server::show(&mut h.app, n);
            h.frame();
            if !more {
                break;
            }
        }
        h.app.settings.page = Page::Team;
        for n in 0.. {
            let more = team::show(&mut h.app, n);
            h.frame();
            if !more {
                break;
            }
        }
        // Names of services and of models are the same everywhere.
        let missed: Vec<_> = words::MISSED.take().into_iter().filter(|w| w.contains(' ') && !w.contains(|c: char| c.is_ascii_digit())).collect();
        assert!(missed.is_empty(), "no translation in words/settings.txt for {missed:#?}")
    }
}
