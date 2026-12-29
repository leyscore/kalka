// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What waits for the person: the artboards an agent finished, with its name on them until they are looked at,
//! and the questions of those that wait. The bar says how many there are of each.
use super::seen::Who;
use super::{chat, crew};
use crate::files::Files;
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, state, t, when};
use kalka_canvas::Canvas;
use kalka_doc::{Doc, Id};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Float, Icon, Ink, Painter, Rect, Ui, bx, txt};
use std::cell::RefCell;
use std::sync::{Arc, Weak};
use std::time::Duration;

/// An agent of another app never says that it is done: it is once it is quiet for so long, or for the longer
/// while it still says what it is doing.
const QUIET: Duration = Duration::from_secs(5);
const MOST: usize = 20;
const TAG_H: f32 = 22.0;

struct Done {
    /// Its own among those of this run.
    n: u64,
    files: Weak<Files>,
    who: Who,
    name: String,
    color: Ink,
    boards: Vec<Id>,
    since: i64,
    /// The hour, as the person reads it.
    at: String,
}
#[derive(Default)]
pub(crate) struct State {
    done: Vec<Done>,
    count: u64,
    /// Where each tag was drawn last, in the view.
    tags: RefCell<Vec<(Id, Rect)>>,
    /// What was selected, and in which document: selecting an artboard is looking at it.
    picked: (Weak<Files>, Vec<Id>),
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// Goes to these artboards.
    See(Vec<Id>),
    /// Goes to the conversation that waits for an answer.
    Answer(u64),
    /// All of them were looked at.
    All,
}

impl State {
    fn add(&mut self, files: Weak<Files>, who: Who, name: String, color: Ink, boards: Vec<Id>) {
        if boards.is_empty() {
            return;
        }
        self.look_at(&files, &boards);
        self.count += 1;
        self.done.push(Done { n: self.count, since: state::now(), files, who, name, color, boards, at: when::hour(state::now()) });
        if self.done.len() > MOST {
            self.done.remove(0);
        }
    }
    fn look_at(&mut self, files: &Weak<Files>, boards: &[Id]) {
        self.done.iter_mut().filter(|d| d.files.ptr_eq(files)).for_each(|d| d.boards.retain(|b| !boards.contains(b)));
        self.done.retain(|d| !d.boards.is_empty())
    }
    /// The artboard whose tag is there, in the view.
    fn at(&self, x: f32, y: f32) -> Option<Id> {
        self.tags.borrow().iter().rev().find(|t| t.1.holds(x, y)).map(|t| t.0)
    }
}
/// Those of the document on screen, but for artboards that are gone or worked on again.
fn here(k: &Kalka) -> impl Iterator<Item = (&Done, Vec<Id>)> {
    of(k, k.now())
}
/// The same for any document.
fn of<'a>(k: &'a Kalka, t: &'a crate::Tab) -> impl Iterator<Item = (&'a Done, Vec<Id>)> {
    let files = Arc::downgrade(&t.files);
    k.agents.finished.done.iter().filter(move |d| d.files.ptr_eq(&files)).filter_map(|d| {
        let again = |b: &Id| k.agents.chats_of(t).filter(|c| c.is_busy()).any(|c| c.worker.wrote.contains(b) || c.worker.on.contains(b));
        let boards: Vec<Id> = d.boards.iter().copied().filter(|b| is_there(&t.edit.doc, *b) && !again(b)).collect();
        (!boards.is_empty()).then_some((d, boards))
    })
}
/// All the artboards that wait for a look.
pub(super) fn boards(k: &Kalka) -> Vec<Id> {
    here(k).flat_map(|d| d.1).collect()
}
/// This conversation made artboards that wait for a look.
pub(super) fn waits(k: &Kalka, chat: u64) -> bool {
    here(k).any(|d| d.0.who == (true, chat))
}
/// What waits for a look in a document, for someone who is not at this window.
pub(super) struct Waits<'a> {
    pub n: u64,
    /// The conversation it came from, when it is one of the app's.
    pub chat: Option<u64>,
    pub name: &'a str,
    pub since: i64,
    pub boards: Vec<Id>,
}
pub(super) fn waiting<'a>(k: &'a Kalka, t: &'a crate::Tab) -> impl Iterator<Item = Waits<'a>> {
    of(k, t).map(|(d, boards)| Waits { n: d.n, chat: d.who.0.then_some(d.who.1), name: &d.name, since: d.since, boards })
}
/// It was looked at.
pub(super) fn looked(k: &mut Kalka, n: u64) {
    k.agents.finished.done.retain(|d| d.n != n)
}
fn is_there(d: &Doc, b: Id) -> bool {
    d.has(b) && d.is_artboard(b)
}

/// The answer of a conversation begins: what its agent wrote until now was told.
pub(super) fn begin(k: &mut Kalka, i: usize) {
    k.agents.chats[i].worker.tell();
}
pub(super) fn ended(k: &mut Kalka, i: usize) {
    let c = &mut k.agents.chats[i];
    let mut boards = c.worker.tell();
    let Some(t) = k.tabs.iter().find(|t| c.is_of(t)) else { return };
    boards.retain(|b| is_there(&t.edit.doc, *b));
    let (files, who) = (Arc::downgrade(&t.files), (true, c.number));
    k.agents.along.ended(c.number, boards.last().copied());
    let (name, color) = (crew::name(c.who).to_string(), crew::color(c.who));
    k.agents.finished.add(files, who, name, color, boards)
}
/// What an answer changed was taken back or done again by the person, who saw it then.
pub(super) fn forget(k: &mut Kalka, chat: u64) {
    k.agents.finished.done.retain(|d| d.who != (true, chat))
}
/// The person asks this conversation for something else: only what comes of it is told next, not once more what
/// was done before.
pub(super) fn anew(k: &mut Kalka, i: usize) {
    let number = k.agents.chats[i].number;
    forget(k, number)
}
impl State {
    /// These files are of a page of a site that is not there any more.
    pub(super) fn leave(&mut self, files: *const Files) {
        self.done.retain(|d| !std::ptr::eq(d.files.as_ptr(), files))
    }
}
/// The session of an agent of another app is over.
pub(super) fn left(k: &mut Kalka, n: u64) {
    let Some(s) = k.agents.sessions.get_mut(&n) else { return };
    let mut boards = s.worker.tell();
    let Some(tab) = k.tabs.iter().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), s.files.as_ptr())) else { return };
    boards.retain(|b| is_there(&tab.edit.doc, *b));
    let (files, name) = (s.files.clone(), if s.client.is_empty() { t("Agent").into() } else { s.client.clone() });
    k.agents.finished.add(files, (false, n), name, crew::color(n as usize), boards)
}

/// Before each frame.
pub(super) fn follow(k: &mut Kalka, cx: &mut Cx) {
    let mut over = vec![];
    for (n, s) in k.agents.sessions.iter().filter(|(_, s)| !s.worker.wrote.is_empty()) {
        let wait = if s.worker.is_working() { crew::RELEASE } else { QUIET };
        match wait.checked_sub(s.last.elapsed()) {
            Some(d) if !d.is_zero() => cx.again_in(d.as_secs_f32() + 0.01),
            _ => over.push(*n),
        }
    }
    over.into_iter().for_each(|n| left(k, n));
    let Some(t) = k.tabs.get(k.tab) else { return };
    let s = &mut k.agents.finished;
    let files = Arc::downgrade(&t.files);
    if s.picked.0.ptr_eq(&files) && s.picked.1 == t.edit.picked() {
        return;
    }
    let is_new = s.picked.0.ptr_eq(&files);
    s.picked = (files.clone(), t.edit.picked().to_vec());
    // In a document just shown again, nothing was selected now.
    if is_new && !s.done.is_empty() {
        let d = &t.edit.doc;
        let seen: Vec<Id> = t.edit.picked().iter().filter(|i| d.has(**i)).filter_map(|i| d.artboard_of(*i)).collect();
        s.look_at(&files, &seen)
    }
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    k.pop = None;
    match m {
        Msg::See(boards) => see(k, boards),
        Msg::Answer(n) => k.show_agent(n),
        Msg::All => {
            let files = Arc::downgrade(&k.now().files);
            k.agents.finished.done.retain(|d| !d.files.ptr_eq(&files))
        }
    }
}
fn see(k: &mut Kalka, mut boards: Vec<Id>) {
    let t = k.now_mut();
    let d = &t.edit.doc;
    boards.retain(|b| is_there(d, *b));
    let Some(page) = boards.first().and_then(|b| d.page_of(*b)) else { return };
    boards.retain(|b| d.page_of(*b) == Some(page));
    if page != t.edit.page {
        t.show_page(page)
    }
    t.edit.pick(boards.clone());
    t.look = true;
    // Also when it was selected before.
    let files = Arc::downgrade(&t.files);
    k.agents.finished.look_at(&files, &boards)
}
/// The artboard whose tag is seen there, in the view.
pub(crate) fn tag_at(k: &Kalka, x: f32, y: f32) -> Option<Id> {
    k.agents.finished.at(x, y).filter(|_| k.own.prefs.agents_on_canvas)
}
/// A press on a tag goes to its artboard.
pub(crate) fn press(k: &mut Kalka, x: f32, y: f32) -> bool {
    let Some(b) = tag_at(k, x, y) else { return false };
    see(k, vec![b]);
    true
}

/// An outline and a tag on each artboard that is finished. `r` is the view.
pub(super) fn paint(k: &Kalka, c: &Canvas, p: &mut Painter, r: Rect) {
    let mut drawn = vec![];
    let e = &k.now().edit;
    for (f, boards) in here(k) {
        // White words are read on the deeper of its two colours.
        let deep = Ink { dark: f.color.light, ..f.color };
        let words = say("{0} finished", &[&f.name.chars().take(24).collect::<String>()]);
        for b in boards {
            let Some(v) = c.rect_of(&e.doc, b).map(|b| e.camera.rect_to_view(b)) else { continue };
            if !v.grown(TAG_H + 8.0).touches(&Rect::new(0.0, 0.0, r.w, r.h)) {
                continue;
            }
            p.outline(v.moved(r.x, r.y).grown(4.0), 2.0, f.color);
            let look = txt(12.0).medium().color(Ink::WHITE);
            let full = p.width(&words, look) + 32.0;
            // Its name is at the other end: where both have no room, the sign alone.
            let is_short = v.w < full + 48.0;
            let w = if is_short { TAG_H } else { full };
            let at = Rect::new(v.right() + 4.0 - w, v.y - TAG_H - 8.0, w, TAG_H);
            let on = at.moved(r.x, r.y);
            p.round(on, TAG_H / 2.0, deep);
            p.icon(Icon::Check, Rect::new(on.x + 5.0, on.y + 5.0, 12.0, 12.0), Ink::WHITE);
            if !is_short {
                p.words(&words, look, on.x + 22.0, on.y + (TAG_H - look.line_height()) / 2.0);
            }
            drawn.push((b, at))
        }
    }
    k.agents.finished.tags.replace(drawn);
}

/// Those that wait for an answer: who, and what is asked.
fn questions(k: &Kalka) -> Vec<(u64, usize, String)> {
    k.agents.chats_of(k.now()).filter(|c| c.asks()).map(|c| (c.number, c.who, c.question_asked().lines().next().unwrap_or("").to_string())).collect()
}

/// The pill of the bar, only while something waits.
pub(crate) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    let (ask, done) = (questions(k), here(k).collect::<Vec<_>>());
    let review: usize = done.iter().map(|d| d.1.len()).sum();
    if ask.is_empty() && review == 0 || !k.has_ai() {
        return;
    }
    const POP: Pop = Pop::Setting("inbox");
    let (ground, ink) = if ask.is_empty() { (FIELD, INK) } else { (ACCENT, Ink::WHITE) };
    ui.row("inbox", bx().h(26.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(13.0).bg(ground), |ui| {
        ui.icon(if ask.is_empty() { Icon::Check } else { Icon::Comment }, 12.0, ink);
        let look = txt(12.0).medium().color(ink);
        if !ask.is_empty() {
            ui.text(say("{0} to answer", &[&ask.len()]), look);
        }
        if !ask.is_empty() && review > 0 {
            ui.rect("line", bx().size(1.0, 12.0).bg(ink.fade(0.35)));
        }
        if review > 0 {
            ui.text(say("{0} to review", &[&review]), look);
        }
        if k.pop == Some(POP) {
            ui.popover("list", Float::UnderRight(6.0), bx().w(320.0).max_h(ui.window().1 * 0.7).pad(5.0), crate::Msg::Pop(None), |ui| list(k, ui, &ask, &done));
        }
    })
    .on_click(crate::Msg::Pop(Some(POP)));
    ui.space(8.0)
}
fn list(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, ask: &[(u64, usize, String)], done: &[(&Done, Vec<Id>)]) {
    let msg = |m| crate::Msg::Chat(chat::Msg::Finished(m));
    let head = |ui: &mut Ui<'_, crate::Msg>, key: &'static str, words: &'static str, all: bool| {
        ui.row(key, bx().fill_w().h(30.0).mid().pads(8.0, 0.0, 2.0, 0.0), |ui| {
            ui.text(t(words), txt(12.0).medium().color(INK_MUTED).fill());
            if all {
                ui.row("all", bx().h(24.0).center().round(6.0).pad_xy(8.0, 0.0).hover(FIELD), |ui| _ = ui.text(t("Mark all as reviewed"), txt(12.0).color(INK_MUTED))).on_click(msg(Msg::All));
            }
        });
    };
    let line = |ui: &mut Ui<'_, crate::Msg>, key: (&'static str, usize), color: Ink, who: String, what: String, at: &str, m: Msg| {
        ui.row(key, bx().fill_w().gap(8.0).pad_xy(8.0, 6.0).round(8.0).hover(FIELD), |ui| {
            ui.col("dot", bx().pads(0.0, 5.0, 0.0, 0.0), |ui| {
                ui.rect("dot", bx().size(8.0, 8.0).round(4.0).bg(color));
            });
            ui.col("words", bx().fill_w().gap(1.0), |ui| {
                ui.text(who, txt(13.0).medium().line(18.0).fill());
                ui.text(what, txt(12.0).line(17.0).color(INK_MUTED).wrap().fill());
            });
            if !at.is_empty() {
                ui.text(at.to_string(), txt(12.0).line(18.0).color(INK_FAINT));
            }
        })
        .on_click(msg(m));
    };
    if !ask.is_empty() {
        head(ui, "to-answer", "To answer", false)
    }
    for (n, who, what) in ask {
        line(ui, ("ask", *n as usize), crew::color(*who), say("{0} asks", &[&crew::name(*who)]), what.clone(), "", Msg::Answer(*n))
    }
    if !done.is_empty() {
        head(ui, "to-review", "To review", true)
    }
    let d = &k.now().edit.doc;
    for (i, (f, boards)) in done.iter().enumerate().rev() {
        let names: Vec<String> = boards.iter().map(|b| d.layer_name(*b).to_string()).collect();
        line(ui, ("done", i), f.color, say("{0} finished", &[&f.name]), names.join(", "), &f.at, Msg::See(boards.clone()))
    }
}

impl Kalka {
    /// The artboards of the document on screen that wait for the person's look, for tests.
    #[doc(hidden)]
    pub fn finished(&self) -> Vec<(String, Vec<Id>)> {
        here(self).map(|(d, b)| (d.name.clone(), b)).collect()
    }
    /// The artboards agents of other apps wrote in and did not leave yet, by name, for tests.
    #[cfg(test)]
    pub(crate) fn finished_soon(&self) -> Vec<String> {
        let d = &self.now().edit.doc;
        self.agents.sessions.values().flat_map(|s| s.worker.wrote.iter().filter(|b| is_there(d, **b)).map(|b| d.layer_name(*b).to_string())).collect()
    }
}
