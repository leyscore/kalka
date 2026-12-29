// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the app says: over the canvas for a few seconds, and gone. Only what comes by itself waits behind the
//! bell, for who was looking elsewhere: an answer to a click was seen, or no longer matters.
use crate::shell::{Pop, TOP_H};
use crate::stage::RULER;
use crate::{Kalka, Spots, t};
use kalka_ui::theme::*;
use kalka_ui::{Bx, Cx, Float, Icon, On, Sign, Ui, bx, txt};
use kalka_here::Instant;
use std::time::Duration;

#[derive(Clone, Copy, Debug)]
pub enum Msg {
    /// What is shown was read.
    Read,
    Clear,
    /// To what this one is about.
    Go(usize),
    /// Takes back what was just done.
    Undo,
    /// The pointer came over what is shown, or left it.
    Hold(bool),
}

/// What the words are about.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Tone {
    /// Something to know, or to do first.
    #[default]
    Hint,
    Done,
    Wrong,
    /// Something waits for the person to choose; its card stays until then (`design/lacks.rs`).
    Asks,
    /// One of the agents says it.
    Agent(usize),
    /// Someone wrote a comment.
    Said,
}

struct Told {
    words: String,
    tone: Tone,
    /// The hour, as the person reads it.
    at: String,
    read: bool,
    /// Where a click on it goes.
    to: Option<crate::Msg>,
}

/// What stands over the canvas, or stood there last: it is still drawn while it leaves.
struct Shown {
    words: String,
    tone: Tone,
    since: Instant,
    held: bool,
}

/// The last one said at the end.
#[derive(Default)]
pub struct State {
    told: Vec<Told>,
    shown: Option<Shown>,
    /// `shown` is on its way out.
    leaves: bool,
    /// How the words that come next are said. Without it they are a hint.
    how: Option<(String, Tone)>,
    /// How many times something came where nothing was.
    came: u32,
    /// What the last words tell can be undone.
    undo: Option<Back>,
}

/// How to undo what these words tell, in the document of this tab.
struct Back {
    words: String,
    tab: u64,
    what: Undone,
}
enum Undone {
    /// By its history, while the document stays at this `rev`.
    Step(u64),
    /// A thread of comments, which is beside the history.
    Thread(Box<kalka_notes::Thread>),
}

/// Left to read after the pointer goes away.
const AFTER: Duration = Duration::from_secs(2);
const MOST: usize = 50;

/// Long enough to read it twice: a success is seen at a glance, what went wrong is not.
fn stays(words: &str, tone: Tone) -> Duration {
    let least = match tone {
        Tone::Done => 2200,
        Tone::Hint | Tone::Agent(_) => 3500,
        Tone::Wrong | Tone::Asks | Tone::Said => 6000,
    };
    Duration::from_millis(least + 45 * words.chars().count().min(160) as u64)
}

impl State {
    /// Before each frame: shows what is said, and takes it away in time. Gives the seconds left to it.
    pub fn follow(&mut self, notice: &mut Option<String>) -> Option<f32> {
        let Some(words) = notice else {
            self.leaves = true;
            return None;
        };
        if self.leaves || self.shown.as_ref().is_none_or(|s| s.words != *words) {
            let tone = self.how.take().filter(|h| h.0 == *words).map_or_else(Default::default, |h| h.1);
            // Words that take the place of others are under the same pointer.
            let held = !self.leaves && self.shown.as_ref().is_some_and(|s| s.held);
            if self.leaves || self.shown.is_none() {
                self.came += 1
            }
            self.shown = Some(Shown { words: words.clone(), tone, since: Instant::now(), held });
            self.leaves = false;
        }
        let s = self.shown.as_ref()?;
        if s.held {
            return None;
        }
        let left = stays(&s.words, s.tone).saturating_sub(s.since.elapsed());
        if left.is_zero() {
            *notice = None;
            self.leaves = true;
            return None;
        }
        Some(left.as_secs_f32() + 0.01)
    }
    /// Kept at once: other words may take the place of these before the next frame.
    fn keep(&mut self, words: &str, tone: Tone, to: Option<crate::Msg>) {
        if self.told.len() == MOST {
            self.told.remove(0);
        }
        let at = crate::when::hour(crate::state::now());
        self.told.push(Told { words: words.into(), tone, at, read: false, to })
    }
    /// Where a click on these words goes, while they are the last that were kept.
    fn leads(&self, words: &str) -> Option<&crate::Msg> {
        self.told.last().filter(|x| x.words == words)?.to.as_ref()
    }
    fn hold(&mut self, on: bool) {
        if let Some(s) = &mut self.shown {
            s.held = on;
            let whole = stays(&s.words, s.tone);
            if !on && whole.saturating_sub(s.since.elapsed()) < AFTER {
                s.since = Instant::now() - (whole - AFTER)
            }
        }
    }
    /// The bell was opened: everything in it is read, and shown as new until it closes.
    pub fn read(&mut self) {
        self.told.iter_mut().for_each(|x| x.read = true)
    }
    /// It takes room only when there is something to read, or when it is asked for.
    pub fn shows(&self, k: &Kalka) -> bool {
        self.new() > 0 || k.pop == Some(Pop::Bell)
    }
    fn new(&self) -> usize {
        self.told.iter().filter(|x| !x.read).count()
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Read => {
            if let Some(words) = k.notice.take()
                && let Some(x) = k.bell.told.last_mut().filter(|x| x.words == words)
            {
                x.read = true
            }
        }
        Msg::Clear => k.bell.told.clear(),
        Msg::Go(i) => {
            k.pop = None;
            if let Some(x) = k.bell.told.get_mut(i) {
                x.read = true;
                let to = x.to.clone();
                if k.notice.as_ref() == Some(&x.words) {
                    k.notice = None
                }
                if let Some(m) = to {
                    kalka_ui::App::update(k, m, cx)
                }
            }
        }
        Msg::Undo => {
            if k.notice.as_ref().is_some_and(|n| can_undo(k, n)) {
                k.notice = None;
                match k.bell.undo.take().map(|b| b.what) {
                    Some(Undone::Thread(t)) => k.put_thread_back(*t),
                    _ => _ = k.now_mut().edit.undo(),
                }
            }
        }
        Msg::Hold(on) => k.bell.hold(on),
    }
}

/// What failed often says so in the words of another crate.
fn told(tone: Tone, words: String) -> String {
    if tone == Tone::Wrong { crate::words::why(&words) } else { words }
}

impl Kalka {
    /// Says how something the person asked for went. `notice` alone is for a hint.
    pub fn say_so(&mut self, tone: Tone, words: String) {
        self.say_as(tone, words)
    }
    /// Says what came by itself, or long after it was asked: it waits behind the bell too.
    pub fn say_and_keep(&mut self, tone: Tone, words: String) {
        let words = told(tone, words);
        self.bell.keep(&words, tone, None);
        self.say_as(tone, words)
    }
    /// The same, and a click on it goes somewhere.
    pub fn say_and_lead(&mut self, tone: Tone, words: String, to: crate::Msg) {
        let words = told(tone, words);
        self.bell.keep(&words, tone, Some(to));
        self.say_as(tone, words)
    }
    fn say_as(&mut self, tone: Tone, words: String) {
        let words = told(tone, words);
        // The same words again are new ones.
        if self.notice.as_ref() == Some(&words) {
            self.bell.shown = None
        }
        self.bell.how = Some((words.clone(), tone));
        self.notice = Some(words)
    }
}

/// Says what was just done to the document on screen, with a button to undo it.
pub fn done(k: &mut Kalka, words: String) {
    let t = k.now();
    k.bell.undo = Some(Back { words: words.clone(), tab: t.care.id, what: Undone::Step(t.edit.doc.rev()) });
    k.say_so(Tone::Done, words)
}
/// Says that a thread of comments is gone, with a button to have it again.
pub fn deleted(k: &mut Kalka, words: String, t: kalka_notes::Thread) {
    k.bell.undo = Some(Back { words: words.clone(), tab: k.now().care.id, what: Undone::Thread(Box::new(t)) });
    k.say_so(Tone::Done, words)
}
fn can_undo(k: &Kalka, words: &str) -> bool {
    let Some(b) = k.bell.undo.as_ref().filter(|b| b.words == words) else { return false };
    let Some(t) = k.tabs.get(k.tab).filter(|t| t.care.id == b.tab) else { return false };
    match &b.what {
        Undone::Step(rev) => t.edit.doc.rev() == *rev,
        Undone::Thread(_) => true,
    }
}

/// The mark of a tone: its sign, or the face of the agent who speaks. `a` is how much of it is there, `drawn` how far
/// its drawing went.
pub fn mark(ui: &mut Ui<crate::Msg>, tone: Tone, side: f32, a: f32, drawn: f32) {
    let sign = match tone {
        Tone::Agent(who) => return crate::agent::panel::face(ui, who, side),
        Tone::Done => Sign::Done,
        Tone::Wrong => Sign::Wrong,
        Tone::Hint => Sign::Hint,
        Tone::Asks => Sign::Asks,
        Tone::Said => {
            ui.row("mark", bx().size(side, side).center().round(side / 2.0).bg(ACCENT.fade(a)), |ui| _ = ui.icon(Icon::Comment, side * 0.6, Ink::WHITE.fade(a)));
            return;
        }
    };
    ui.sign("mark", sign, side, a, drawn);
}

/// How high what is said stands, on one line.
pub const HIGH: f32 = 40.0;
const LINE_H: f32 = 18.0;

/// Where everything the app says by itself comes: the middle, the top and the room there is. The middle is the canvas's
/// while there is one, not the window's.
pub fn place(k: &Kalka, window: (f32, f32)) -> (f32, f32, f32) {
    if k.is_home() || k.settings.is_open() || k.playing().is_some() {
        return (window.0 / 2.0, TOP_H + 12.0, window.0);
    }
    let stage = Spots::of(k, window).stage;
    let ruler = if k.has_rulers() { RULER } else { 0.0 };
    (stage.x + (stage.w + ruler) / 2.0, stage.y + ruler + 12.0, stage.w - ruler)
}
/// Its ground, `a` of the way in.
pub fn ground(a: f32) -> Bx {
    bx().min_h(HIGH).round(HIGH / 2.0).bg(MENU.fade(a)).border(EDGE.fade(a)).shadow(2.0, 10.0, 0.22 * a).clip()
}
/// How far something that is `on` is on its way in, or out. Asked in each frame, so that the way in starts from nothing.
pub fn enters(ui: &mut Ui<crate::Msg>, key: &str, on: bool) -> f32 {
    ui.ease((key, "in"), if on { 1.0 } else { 0.0 }, if on { 0.32 } else { 0.18 })
}
/// It slides down as it comes.
pub fn slides(top: f32, a: f32) -> f32 {
    top - 14.0 * (1.0 - a)
}

/// Something said, on its pill.
pub struct Pill<'a> {
    pub key: &'static str,
    pub words: &'a str,
    pub tone: Tone,
    /// How far it is on its way in or out, and how far its mark is drawn.
    pub a: f32,
    pub drawn: f32,
    /// Words that take the place of others keep the pill they are in: it grows or shrinks to them.
    pub turn: u32,
    /// What it offers to do about it.
    pub act: Option<(&'static str, crate::Msg)>,
    pub close: Option<crate::Msg>,
}

/// How long and how high a pill is with these words, and how much of it is not for them.
fn size(ui: &mut Ui<crate::Msg>, room: f32, words: &str, act: Option<&str>, closes: bool) -> (f32, f32, f32, bool) {
    let more = act.map_or(0.0, |u| ui.width(u, txt(13.0).medium()) + 20.0 + 6.0) + if closes { 24.0 + 2.0 } else { 0.0 };
    // After the words.
    let around = 10.0 + 20.0 + 9.0 + if more > 0.0 { 10.0 } else { 16.0 } + more;
    let whole = ui.width(words, txt(13.0).medium()).ceil() + 1.0;
    let most = (room - 32.0).clamp(200.0, 520.0);
    let wide = (whole + around).min(most);
    let long = whole + around > most;
    // A little more than the words alone, for the ends of the lines.
    let lines = if long { (whole * 1.08 / (most - around)).ceil().clamp(2.0, 3.0) } else { 1.0 };
    (wide, HIGH + LINE_H * (lines - 1.0), around, long)
}

/// A pill at this height, that slides down as it comes. `mid` and `room` are those of `place`.
pub fn pill<'u, 'a>(ui: &'u mut Ui<'a, crate::Msg>, (mid, top, room): (f32, f32, f32), p: Pill) -> On<'u, 'a, crate::Msg> {
    let Pill { key, words, tone, a, drawn, turn, act, close } = p;
    let (wide, _, around, long) = size(ui, room, words, act.as_ref().map(|x| x.0), close.is_some());
    let w = ui.ease((key, "wide", turn), wide, 0.22);
    let look = txt(13.0).medium().line(LINE_H).color(INK.fade(a));
    let after = if act.is_some() || close.is_some() { 10.0 } else { 16.0 };
    ui.row(key, ground(a).w(w).pads(10.0, 0.0, 6.0, 0.0).mid().float(Float::At((mid - w / 2.0).round(), slides(top, a))), |ui| {
        mark(ui, tone, 20.0, a, drawn);
        // As wide as it will be: the lines do not break anew while it grows.
        ui.row("words", bx().w((wide - around).max(1.0) + 9.0 + after).pads(9.0, 11.0, after, 11.0), |ui| {
            ui.text(words.to_string(), if long { look.wrap().lines(3).fill() } else { look });
        });
        if let Some((words, msg)) = act {
            ui.row("act", bx().h(28.0).center().round(14.0).pad_xy(10.0, 0.0).bg(FIELD.fade(a)).hover(FIELD_HOVER), |ui| {
                ui.text(words, txt(13.0).medium().color(INK_LABEL.fade(a)));
            })
            .on_click(msg);
        }
        if let Some(msg) = close {
            ui.row("x", bx().size(24.0, 24.0).center().round(12.0).hover(FIELD), |ui| {
                ui.icon(Icon::Close, 12.0, INK_MUTED.fade(a));
            })
            .on_click(msg)
            .tip(t("Close"), "");
        }
    })
}

/// How much lower something that stays is, while the app says this above it.
pub fn under(k: &Kalka, ui: &mut Ui<crate::Msg>, key: &str, said: &[Option<(&str, Option<&str>, bool)>]) -> f32 {
    let room = place(k, ui.window()).2;
    let low = said.iter().flatten().map(|(w, act, x)| size(ui, room, w, *act, *x).1 + 8.0).sum();
    ui.ease((key, "down"), low, 0.26)
}
/// What is said now, for `under`.
pub fn now(k: &Kalka) -> Option<(&str, Option<&'static str>, bool)> {
    let w = k.notice.as_deref().filter(|_| k.is_ahead())?;
    let wrong = k.bell.shown.as_ref().is_some_and(|s| s.words == w && s.tone == Tone::Wrong);
    let act = if k.bell.leads(w).is_some() { Some(t("Open")) } else { can_undo(k, w).then(|| t("Undo")) };
    Some((w, act, wrong))
}

/// Over the canvas, under the menus: it slides down as it appears, and fades as it goes.
pub fn said(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let b = &k.bell;
    let on = k.notice.is_some() && k.is_ahead();
    let a = enters(ui, "notice", on);
    if a <= 0.01 && !on || !k.is_ahead() {
        return;
    }
    let last = b.shown.as_ref().map(|s| (&s.words, s.tone));
    let (words, tone) = match &k.notice {
        Some(w) => (w, last.filter(|l| l.0 == w).map(|l| l.1).or_else(|| b.how.as_ref().filter(|h| h.0 == *w).map(|h| h.1)).unwrap_or_default()),
        None => match last {
            Some(l) => l,
            None => return,
        },
    };
    // Drawn anew for each thing said, even over another.
    let drawn = b.shown.as_ref().filter(|s| s.words == *words).map_or(0.0, |s| ui.comes(("notice-mark", s.since), 0.8));
    let leads = on && b.leads(words).is_some();
    let go = crate::Msg::Bell(Msg::Go(b.told.len().saturating_sub(1)));
    let act = if leads { Some((t("Open"), go)) } else { (on && can_undo(k, words)).then(|| (t("Undo"), crate::Msg::Bell(Msg::Undo))) };
    let close = (tone == Tone::Wrong).then_some(crate::Msg::Bell(Msg::Read));
    let at = place(k, ui.window());
    pill(ui, at, Pill { key: "notice", words, tone, a, drawn, turn: b.came, act, close })
        .on_click(crate::Msg::Bell(Msg::Read))
        .on_hover(|on| crate::Msg::Bell(Msg::Hold(on)));
}

/// The bell in the window's bar, with how many things it has that were not read.
pub fn view(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let new = k.bell.new();
    let open = k.pop == Some(Pop::Bell);
    ui.stack("bell", bx().size(28.0, 28.0), |ui| {
        ui.icon_button("button", Icon::Bell, 28.0, open, crate::Msg::Pop(Some(Pop::Bell))).tip(t("Notifications"), "");
        if new > 0 {
            ui.row("new", bx().h(14.0).min_w(14.0).center().pad_xy(4.0, 0.0).round(7.0).bg(ACCENT).float(Float::At(15.0, 0.0)).enter(kalka_ui::Enter::Pop), |ui| {
                ui.text(if new > 9 { "9+".into() } else { new.to_string() }, txt(10.0).semibold().color(Ink::WHITE));
            })
            .on_click(crate::Msg::Pop(Some(Pop::Bell)));
        }
        if open {
            ui.popover("list", Float::UnderRight(6.0), bx().w(320.0).max_h(ui.window().1 * 0.7).pad(5.0), crate::Msg::Pop(None), |ui| list(k, ui));
        }
    });
}

fn list(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let told = &k.bell.told;
    ui.row("head", bx().fill_w().h(32.0).mid().pads(8.0, 0.0, 2.0, 0.0), |ui| {
        ui.text(t("Notifications"), txt(13.0).medium().fill());
        if !told.is_empty() {
            ui.row("clear", bx().h(24.0).center().round(6.0).pad_xy(8.0, 0.0).hover(FIELD), |ui| {
                ui.text(t("Clear all"), txt(12.0).color(INK_MUTED));
            })
            .on_click(crate::Msg::Bell(Msg::Clear));
        }
    });
    if told.is_empty() {
        ui.row("none", bx().fill_w().pads(12.0, 14.0, 12.0, 20.0), |ui| {
            ui.text(t("Nothing yet. What happens while you look elsewhere waits here."), txt(13.0).color(INK_MUTED).line(18.0).wrap().center().fill());
        });
    }
    for (i, x) in told.iter().enumerate().rev() {
        let look = bx().fill_w().gap(9.0).pad(8.0).round(8.0);
        let one = ui.row(("told", i), if x.to.is_some() { look.hover(FIELD) } else { look }, |ui| {
            mark(ui, x.tone, 20.0, 1.0, 1.0);
            ui.text(x.words.clone(), txt(13.0).line(20.0).wrap().fill());
            ui.text(x.at.clone(), txt(12.0).line(20.0).color(INK_FAINT));
        });
        if x.to.is_some() {
            one.on_click(crate::Msg::Bell(Msg::Go(i)));
        }
    }
}

/// What this app is, and which one.
pub fn about(ui: &mut Ui<crate::Msg>) {
    let close = crate::Msg::Pop(None);
    ui.dialog("about", 320.0, close.clone(), |ui| {
        ui.stack("about", bx().fill_w().h(148.0).center().bg(FIELD).rounds([13.0, 13.0, 0.0, 0.0]).clip(), |ui| {
            ui.tile(64.0);
            ui.row("x", bx().float(Float::At(320.0 - 28.0 - 12.0, 12.0)), |ui| _ = ui.icon_button("close", Icon::Close, 28.0, false, close));
        });
        ui.col("in", bx().fill_w().mid().pads(20.0, 18.0, 20.0, 22.0), |ui| {
            ui.text("Kalka", txt(16.0).face(kalka_ui::Face::Display));
            ui.space(4.0);
            ui.text(crate::words::say("Version {0}", &[&crate::VERSION]), txt(13.0).color(INK_MUTED));
        });
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keeps(b: &mut State, words: &str) {
        b.how = Some((words.into(), Tone::Done));
        b.keep(words, Tone::Done, None)
    }
    fn is_over(b: &mut State) {
        let s = b.shown.as_mut().unwrap();
        s.since = Instant::now() - stays(&s.words, s.tone)
    }

    #[test]
    fn only_what_is_to_be_kept_stays_behind_the_bell() {
        let (mut b, mut n) = (State::default(), Some("Copied".to_string()));
        assert!(b.follow(&mut n).is_some_and(|s| s > 2.0));
        is_over(&mut b);
        assert!(b.follow(&mut n).is_none() && n.is_none() && b.leaves);
        assert!(b.told.is_empty(), "an answer to a click");
        keeps(&mut b, "Pebble is done");
        n = Some("Pebble is done".into());
        b.follow(&mut n);
        b.follow(&mut n);
        assert_eq!((b.told.len(), b.new()), (1, 1));
        b.read();
        assert_eq!((b.told.len(), b.new()), (1, 0));
        for i in 0..80 {
            keeps(&mut b, &i.to_string());
            b.follow(&mut Some(i.to_string()));
        }
        assert_eq!(b.told.len(), MOST)
    }

    #[test]
    fn it_waits_under_the_pointer() {
        let (mut b, mut n) = (State::default(), Some("Copied".to_string()));
        b.follow(&mut n);
        b.hold(true);
        is_over(&mut b);
        assert!(b.follow(&mut n).is_none() && n.is_some());
        b.hold(false);
        assert!(b.follow(&mut n).is_some_and(|s| s > 1.5 && s < 2.1), "a moment more");
    }
}
