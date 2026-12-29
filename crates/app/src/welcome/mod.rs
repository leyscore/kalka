// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The first launch: Pebble asks for a name in the sky, which lifts from the window itself. There the person
//! says how they want to work, and the window arranges itself at once; then the first design. After it, once,
//! the [`tour`] of the editor.
mod about;
mod opening;
mod questions;
pub(crate) mod sample;
mod sky;
pub(crate) mod tour;
mod ways;

use crate::rail::Panel;
use crate::settings::{self, links};
use crate::{Kalka, Tab, files, home, t};
use kalka_prefs::WithAi;
use kalka_ui::{Bx, Color, Cx, Enter, Float, Icon, Ink, Key, Painter, Path, Rect, Ui, bx, txt};
use std::cell::Cell;

/// What Pebble asks, in order.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Step {
    #[default]
    Name,
    How,
    Ai,
    /// Who writes down what they say.
    Voice,
    /// What they may tell the makers of Kalka.
    About,
    First,
}

#[derive(Default)]
pub struct State {
    open: bool,
    step: Step,
    /// As it is typed. It becomes theirs when they go on.
    name: String,
    /// The library that asks for nothing is wanted. It is only connected when they go on, and nothing asks for it: it is a line under the field.
    free: bool,
    /// They begin from a site: its address is what they type.
    site: bool,
    /// The idea put in the field, which another one takes the place of.
    idea: String,
    /// Another number is another field: its caret goes to the end of the new words.
    turn: u32,
    /// The time of the last frame.
    time: Cell<f64>,
    sample: sample::State,
    opening: opening::State,
    told: about::State,
    pub(crate) tour: tour::State,
}
impl State {
    pub fn is_open(&self) -> bool {
        self.open
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Name(String),
    Next,
    Back,
    /// Leaves the questions, for good.
    Done,
    /// Without AI, mostly by hand, or mostly with the AI.
    Way(WithAi),
    /// Who draws, as the settings name it.
    Ai(String),
    /// What they say of themselves, and where it is kept.
    About(about::Of, &'static str),
    /// Those answers go to the makers of Kalka.
    Tell,
    Free,
    /// The beginning of a request.
    Idea(&'static str),
    Site,
    /// The first design is a page with nothing on it.
    Blank,
    /// Or a frame of this size.
    Size(&'static home::Size),
    Tour(tour::Msg),
    /// The opening was seen enough.
    Pass,
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Welcome(m)
}

impl Kalka {
    /// Shows the first questions to someone who never saw them.
    pub fn offer_welcome(&mut self) {
        if self.own.prefs.welcomed {
            return;
        }
        let name = self.own.prefs.name.clone();
        self.welcome = State { open: true, name, ..State::default() };
        settings::look_at_programs(self);
        sample::put(self)
    }
    /// The same, with the opening before them.
    pub fn open_welcome(&mut self) {
        self.offer_welcome();
        if self.welcome.open {
            opening::play(self)
        }
    }
    /// Something else is to be seen. The questions come back at the next launch.
    pub(crate) fn set_welcome_aside(&mut self) {
        keep_name(self);
        if std::mem::take(&mut self.welcome.open) {
            sample::take_away(self);
            self.take_layout()
        }
    }
}

fn keep_name(k: &mut Kalka) {
    let name: String = k.welcome.name.trim().chars().take(40).collect();
    if k.welcome.open && !name.is_empty() {
        k.own.prefs.set(|p| p.name = name)
    }
}
fn leave(k: &mut Kalka) {
    if std::mem::take(&mut k.welcome.free) {
        links::update(k, links::Msg::Connect(questions::FREE))
    }
    k.set_welcome_aside();
    k.own.prefs.set(|p| p.welcomed = true)
}

/// They said they work mostly with the AI: the canvas has the whole window, and the chat is open.
fn is_with_ai(k: &Kalka) -> bool {
    k.is_wide() && k.own.prefs.with_ai == WithAi::First
}
/// The window behind arranges itself at once.
fn choose(k: &mut Kalka, way: WithAi) {
    let ai = way == WithAi::First;
    k.own.prefs.set(|p| (p.wide, p.with_ai) = (ai, way));
    k.panel = Some(if ai { Panel::Agent } else { Panel::Layers });
    // Only an agent looks into it, and the line that takes it back is not shown any more.
    k.welcome.free &= k.has_ai()
}
/// The ways to work, from the least AI to the most.
const WAYS: [WithAi; 3] = [WithAi::Without, WithAi::Balanced, WithAi::First];

const STEPS: [Step; 6] = [Step::Name, Step::How, Step::Ai, Step::Voice, Step::About, Step::First];
/// Someone who wants no AI is asked nothing about it.
fn is_asked(k: &Kalka, s: Step) -> bool {
    match s {
        Step::Ai | Step::Voice => k.has_ai(),
        Step::About => about::is_asked(k),
        _ => true,
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Name(n) => k.welcome.name = n,
        Msg::Next => {
            keep_name(k);
            crate::settings::shut_windows(k);
            let now = k.welcome.step;
            // They came back from their first request, which waits in its field.
            let back = now == Step::Ai && !k.home.words_mut().is_empty();
            let next = STEPS.into_iter().skip_while(|s| *s != now).skip(1).find(|s| is_asked(k, *s));
            k.welcome.step = next.filter(|_| !back).unwrap_or(Step::First)
        }
        Msg::Back => {
            crate::settings::shut_windows(k);
            let now = k.welcome.step;
            k.welcome.step = STEPS.into_iter().take_while(|s| *s != now).filter(|s| is_asked(k, *s)).last().unwrap_or_default()
        }
        Msg::Done => leave(k),
        Msg::Way(way) => choose(k, way),
        Msg::Ai(id) => k.own.prefs.set(|p| p.design_model = id),
        Msg::About(of, answer) => k.own.prefs.set(|p| {
            let now = of(p);
            // The same again takes it back.
            *now = if now == answer { String::new() } else { answer.into() }
        }),
        Msg::Tell => {
            about::tell(k);
            update(k, Msg::Next, cx)
        }
        Msg::Free => k.welcome.free = !k.welcome.free,
        Msg::Idea(words) => {
            let words = t(words);
            // What follows is typed after a space, where the language has any.
            let words = if words.ends_with(|c: char| c >= '\u{2e80}') { words.into() } else { format!("{words} ") };
            propose(k, words, false)
        }
        Msg::Site => propose(k, String::new(), true),
        Msg::Blank => {
            leave(k);
            k.add(Tab::new(kalka_files::blank(), None))
        }
        Msg::Size(s) => {
            leave(k);
            home::begin(k, s)
        }
        Msg::Tour(m) => tour::update(k, m, cx),
        Msg::Pass => k.welcome.opening.pass(),
    }
}
/// Nothing behind the questions hears the keys.
pub(crate) fn key(k: &mut Kalka, key: Key, cx: &mut Cx) {
    if k.welcome.opening.is_alone() {
        return k.welcome.opening.pass();
    }
    let step = k.welcome.step;
    let m = match key {
        Key::Left | Key::Right if step == Step::How => {
            let i = WAYS.iter().position(|w| *w == k.own.prefs.with_ai).unwrap_or(1);
            Msg::Way(WAYS[if key == Key::Right { (i + 1).min(2) } else { i.saturating_sub(1) }])
        }
        // There is no field to send, then.
        Key::Enter if step == Step::First && !k.has_ai() => Msg::Blank,
        Key::Enter if step == Step::About && !about::says_something(k) => Msg::Next,
        Key::Enter if matches!(step, Step::How | Step::Ai | Step::Voice) => Msg::Next,
        Key::Esc if step != Step::Name => Msg::Back,
        _ => return,
    };
    update(k, m, cx)
}
/// Puts an idea in the field, in the place of the last one; after what the person wrote themselves.
fn propose(k: &mut Kalka, idea: String, site: bool) {
    let w = &mut k.welcome;
    let typed = k.home.words_mut();
    if typed.trim() == w.idea.trim() {
        *typed = idea.clone()
    } else if !idea.is_empty() {
        *typed = format!("{} {idea}", typed.trim_end())
    }
    (w.idea, w.site) = (idea, site);
    w.turn += 1
}

/// The first design: from a site when the words are its address, else by the AI.
pub(crate) fn send(k: &mut Kalka, cx: &mut Cx) {
    let words = k.home.words_mut().trim().to_string();
    if let Some(address) = address_in(&words, k.welcome.site) {
        k.home.words_mut().clear();
        leave(k);
        for m in [files::Web::Address, files::Web::Typed(address), files::Web::Go] {
            files::update(k, files::Msg::Web(m), cx)
        }
    } else if !k.has_model() {
        // Their words wait in the field.
        k.welcome.step = Step::Ai
    } else {
        // What it draws comes in a document of its own, even when a picture is still on its way.
        leave(k);
        home::send(k);
        // Pebble draws at last: this is what is to be seen. The tour waits for another document.
        tour::put_off(k)
    }
}
/// The page these words are the address of. Someone who begins `from` a site may leave out its `https://`.
fn address_in(words: &str, from: bool) -> Option<String> {
    let low = words.to_ascii_lowercase();
    let whole = low.starts_with("https://") || low.starts_with("http://");
    if words.is_empty() || words.contains(char::is_whitespace) {
        return None;
    }
    let host = low.split(['/', '?', '#']).next()?;
    let bare = from && !low.contains("://") && host.split_once('.').is_some_and(|(a, b)| !a.is_empty() && !b.is_empty());
    if whole { Some(words.into()) } else { bare.then(|| format!("https://{words}")) }
}

/// Shows the document behind, and lets the opening be heard.
pub(crate) fn before_frame(k: &mut Kalka, cx: &mut Cx) {
    tour::follow(k);
    let open = k.welcome.open;
    k.welcome.opening.give(open);
    if open {
        sample::follow(k, cx)
    }
}
/// Another thread has something.
pub(crate) fn woken(k: &mut Kalka) {
    about::follow(k)
}
pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    questions::view(k, ui)
}

impl Kalka {
    /// A part of the window that comes to its place, from so far, while the person chooses how it is arranged.
    pub(crate) fn arrives(&self, b: Bx, right: f32, down: f32) -> Bx {
        if self.welcome.open { b.enter(Enter::From(right, down, 0.0)) } else { b }
    }
    /// The same for parts that say themselves where they are.
    pub(crate) fn arrive<'a>(&'a self, ui: &mut Ui<'a, crate::Msg>, key: &'static str, right: f32, down: f32, body: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
        if !self.welcome.open {
            return body(ui);
        }
        let (w, h) = ui.window();
        ui.stack(key, self.arrives(bx().size(w, h).float(Float::At(0.0, 0.0)), right, down), body);
    }
}

/// Beside the numbers of the marks, which are kept in the same place.
const ARROW: u64 = 3 << 32;
/// The ink of Pebble's cursor: white is read on it.
pub(crate) const PEBBLE: Ink = Ink::same(0xc4602fff);
/// A cursor as the canvas draws people and agents, its tip at `at`; without a name, a smaller one. `k` times as
/// large as there.
pub(crate) fn cursor(p: &mut Painter, at: (f32, f32), ink: Ink, name: &str, agent: bool, k: f32) {
    let side = if name.is_empty() { 12.0 } else { 15.0 } * k;
    let r = Rect::new(at.0, at.1, side, side);
    let fade = ink.of(p.light).alpha();
    for (dx, dy) in [(-1.0, 0.0), (1.0, 0.0), (0.0, -1.0), (0.0, 1.0), (-0.7, -0.7), (0.7, 0.7), (-0.7, 0.7), (0.7, -0.7)] {
        p.text.drawing(p.scene, ARROW, r.moved(dx, dy), Color::WHITE.fade(fade), arrow)
    }
    p.text.drawing(p.scene, ARROW, r, ink.of(p.light), arrow);
    if name.is_empty() {
        return;
    }
    let style = txt(12.0 * k).medium().color(Ink::WHITE.fade(fade)).line(12.0 * k);
    let icon = if agent { 14.0 * k } else { 0.0 };
    let tag = Rect::new(at.0 + 10.0 * k, at.1 + 17.0 * k, p.width(name, style) + icon + 16.0 * k, 20.0 * k);
    p.scene.shadow(tag.moved(0.0, 4.0), 7.0 * k, 12.0, Color(0x00000038).fade(fade));
    p.round(tag, 7.0 * k, ink);
    if agent {
        p.icon(Icon::Agent, Rect::new(tag.x + 8.0 * k, tag.y + 5.0 * k, 10.0 * k, 10.0 * k), Ink::WHITE.fade(fade))
    }
    p.words(name, style, tag.x + 8.0 * k + icon, tag.y + 4.0 * k);
}
fn arrow(side: f32) -> Path {
    let mut p = Path::default();
    p.move_to(0.0, 0.0);
    p.line_to(0.97 * side, 0.48 * side);
    p.line_to(0.54 * side, 0.59 * side);
    p.line_to(0.34 * side, side);
    p.close();
    p
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_told_from_a_request() {
        assert_eq!(address_in("https://kalka.design/a b", true), None);
        assert_eq!(address_in("HTTPS://kalka.design", false).as_deref(), Some("HTTPS://kalka.design"));
        assert_eq!(address_in("kalka.design/blog", true).as_deref(), Some("https://kalka.design/blog"));
        for (words, from) in [("kalka.design", false), ("", true), ("Bakery", true), ("file:///etc/passwd", true), ("javascript://a.b", true), (".design", true)] {
            assert_eq!(address_in(words, from), None, "{words}")
        }
    }

    /// Without an AI, that question comes, and the words wait.
    #[test]
    fn a_first_design_waits_for_an_ai() {
        let mut k = Kalka::new(std::sync::Arc::new(|| {}));
        // Not offered, which would look for the programs of this computer.
        k.welcome = State { open: true, step: Step::First, ..State::default() };
        sample::put(&mut k);
        let mut h = kalka_ui::Harness::new(k, 1440.0, 900.0);
        h.wait(1.0);
        h.type_text("A bakery");
        h.key(Key::Enter, kalka_ui::Mods::NONE);
        assert!(h.app.welcome.step == Step::Ai && h.app.welcome.is_open() && h.app.tabs.len() == 1);
        let s = kalka_prefs::Served { id: "1".into(), name: "Mine".into(), model: "m".into(), address: "http://localhost:9/v1".into(), ..Default::default() };
        h.app.own.prefs.set(|p| (p.served, p.design_model) = (vec![s], "key:1".into()));
        // The island takes its new size first, picture after picture.
        (0..20).for_each(|_| h.wait(0.1));
        h.click_text("Continue");
        h.wait(0.5);
        assert!(h.app.welcome.step == Step::First && h.app.home.words_mut() == "A bakery");
        h.key(Key::Enter, kalka_ui::Mods::NONE);
        assert!(!h.app.welcome.is_open() && h.app.own.prefs.welcomed);
        // The document behind is gone, and Pebble is at work with nothing in front.
        assert!(h.app.tabs.len() == 1 && h.app.now().name() != "Escale" && !h.app.welcome.tour.is_on() && !h.app.is_home());
    }

    /// Each question and each stop of the tour is shown in French: what is looked up and missing is said.
    #[test]
    fn every_word_is_translated() {
        let at = std::env::temp_dir().join(format!("kalka-welcome-words-{}", kalka_here::run_number()));
        let mut k = Kalka::new(std::sync::Arc::new(|| {}));
        k.remember(at.clone());
        k.own.prefs.set(|p| p.language = "fr".into());
        k.offer_welcome();
        let mut h = kalka_ui::Harness::new(k, 1440.0, 900.0);
        for step in [Step::Name, Step::How, Step::Ai, Step::Voice, Step::First] {
            h.app.welcome.step = step;
            for _ in 0..4 {
                h.wait(1.0)
            }
        }
        h.send(crate::Msg::Welcome(Msg::Way(WithAi::Without)));
        h.wait(1.0);
        h.wait(1.0);
        h.send(crate::Msg::Welcome(Msg::Way(WithAi::Balanced)));
        h.send(crate::Msg::Welcome(Msg::Blank));
        while h.app.welcome.tour.is_on() {
            h.wait(1.0);
            h.send(crate::Msg::Welcome(Msg::Tour(tour::Msg::Show)));
            // Nothing is looked at before a frame when there is no graphics card.
            tour::follow(&mut h.app);
            h.wait(1.0);
            if h.app.welcome.tour.is_made() {
                h.send(crate::Msg::Welcome(Msg::Tour(tour::Msg::Next)))
            }
        }
        let _ = kalka_here::fs::remove_dir_all(at);
        let missed: Vec<_> = crate::words::MISSED.take().into_iter().filter(|w| w.contains(' ') && !w.contains(|c: char| c.is_ascii_digit())).collect();
        assert!(missed.is_empty(), "no translation for {missed:#?}")
    }
}
