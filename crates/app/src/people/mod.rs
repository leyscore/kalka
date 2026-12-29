// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! People around a design: what they say on it. The threads are the document's (`kalka-notes`); here is
//! where one is being written, the one open on the canvas, and what was read.
//!
//! - `pins`: a drop where each thread is.
//! - `card`: the open thread, or the one being written, beside its pin.
//! - `panel`: the threads of the document, in the left panel.
//! - `handoff`: what the design tells developers.
//! - `presence`: where the others in it are, and the view that follows one of them.
//! - `share`: who else gets the document, and the public link of its prototype.
//! - `brief`: what the person says aloud while they show layers, for the agent.
//! - `room`: a document of the server that several people have open; `sync` is its line.
mod brief;
mod card;
pub mod direct;
mod emoji;
mod handoff;
pub(crate) use handoff::{pin_value, span_of};
mod panel;
mod pins;
pub mod presence;
mod reads;
mod remarks;
pub mod room;
mod share;
mod sync;

use crate::agent::comments;
use crate::{Kalka, Tab, person, person::clock, t, words::say};
use kalka_files::{COMMENTS, DEV_NOTES};
use kalka_notes::{AGENTS, Anchor, Author, Message, Stand, Thread};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Key, Mods, Ui, bx};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::sync::Arc;

pub use handoff::{Pop as Hand, beside, is_aside, section as for_developers, view as notes};
pub use panel::view as panel;
pub(crate) use presence::faces;
pub use share::{show_room, alone as prototype_file, ask_to_join, button as share, is_joining, join, quiet_button as share_quietly};
pub use pins::{cursor, paint, pointer};

/// The red of what is not read.
const NEW: Ink = Ink::same(0xe5484dff);

/// What the panel lists.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum List {
    #[default]
    Open,
    ForYou,
    Resolved,
}

/// The card on the canvas.
#[derive(Clone, PartialEq, Debug)]
enum Card {
    Draft(Anchor),
    Thread(String),
}

#[derive(Default)]
pub struct State {
    /// The next press on the canvas leaves a comment.
    pub placing: bool,
    /// The pins are not shown.
    hidden: bool,
    card: Option<Card>,
    /// What is typed in it. The field is another one, its caret at the end, each time the app changes the words.
    typed: String,
    turn: u32,
    /// What was typed and not posted, by the document and the thread; that of a new comment has no thread.
    kept: HashMap<(u64, String), String>,
    /// The message a reaction is being chosen for.
    choosing: Option<String>,
    list: List,
    threads: Vec<Thread>,
    /// The tab and the texts the threads were read from.
    read: Option<(u64, Arc<str>, Arc<str>)>,
    reads: reads::Reads,
    pulled: Option<pins::Pulled>,
    hot: Option<String>,
    /// The pin to bring in the middle, once its page is laid out.
    going: Option<Anchor>,
    emoji: emoji::Emoji,
    hand: handoff::State,
    share: share::State,
    remarks: remarks::State,
    brief: brief::State,
    /// How high the card was drawn last.
    tall: Cell<f32>,
    /// It was just opened.
    fresh: Cell<bool>,
    /// The thread just resolved, and when: it is ticked before their eyes, then goes.
    settled: Option<(String, f64)>,
    /// How each pin is drawn in this frame.
    poses: RefCell<HashMap<String, pins::Pose>>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// Comments are left by a press on the canvas, or no more.
    Place,
    Pins,
    Open(String),
    /// What was typed waits there.
    Close,
    /// Without it.
    Cancel,
    Type(String),
    Post,
    /// The agent is asked, before what is typed.
    Ask,
    /// A person's name, in place of the one being typed.
    Name(String),
    Resolve(String, bool),
    Delete(String),
    Choose(String),
    /// A reaction to a message of a thread, given or taken back.
    React(String, String, String),
    /// The agent is to do what a thread asks.
    HandTo(String),
    List(List),
    ReadAll,
    /// To its page, in the middle of the canvas.
    Reveal(String),
    /// For developers.
    Hand(handoff::Msg),
    Share(share::Msg),
    Brief(brief::Msg),
    /// To a thread of a document, which opens if it is closed.
    GoTo(String, String),
    /// The view goes where that window's goes, or no longer.
    Follow(String),
}

fn msg(m: Msg) -> crate::Msg {
    crate::Msg::People(m)
}

impl State {
    fn thread(&self, id: &str) -> Option<&Thread> {
        self.threads.iter().find(|t| t.id == id)
    }
    /// The thread open on the canvas.
    fn open(&self) -> Option<&Thread> {
        match &self.card {
            Some(Card::Thread(id)) => self.thread(id),
            _ => None,
        }
    }
    /// Under what the words of a card wait, in the document on screen.
    fn key_of(&self, card: &Option<Card>) -> Option<(u64, String)> {
        let id = match card.as_ref()? {
            Card::Draft(_) => String::new(),
            Card::Thread(id) => id.clone(),
        };
        Some((self.read.as_ref()?.0, id))
    }
    fn say(&mut self, words: String) {
        self.typed = words;
        self.turn += 1
    }
    fn show(&mut self, card: Option<Card>) {
        if self.card != card {
            self.fresh.set(true);
            if let Some(at) = self.key_of(&self.card) {
                let words = std::mem::take(&mut self.typed);
                if words.trim().is_empty() { self.kept.remove(&at) } else { self.kept.insert(at, words) };
            }
            let words = self.key_of(&card).and_then(|at| self.kept.remove(&at)).unwrap_or_default();
            self.say(words)
        }
        self.card = card;
        self.choosing = None
    }
}

/// How long a resolved thread stays in sight, and since when it goes away.
const SETTLES: f32 = 1.0;

/// Seconds since this thread was resolved here, while it is still in sight.
fn settling(k: &Kalka, ui: &mut Ui<crate::Msg>, id: &str) -> Option<f32> {
    let (_, at) = k.people.settled.as_ref().filter(|s| s.0 == id && !ui.is_calm())?;
    let past = (ui.time() - at) as f32;
    (past < SETTLES).then(|| {
        ui.again_in(0.0);
        past
    })
}

/// What a document's reads are kept under.
fn name_of(t: &Tab) -> String {
    t.path.as_ref().map_or_else(|| format!("tab:{}", t.care.id), |p| p.to_string_lossy().into_owned())
}

impl Kalka {
    /// Takes back what was read before.
    pub(crate) fn remember_reads(&mut self) {
        self.people.reads = reads::Reads::load(&self.own.disk)
    }
    /// Those of the document on screen, notes for developers and reviews with them.
    pub(crate) fn threads(&self) -> &[Thread] {
        &self.people.threads
    }
    fn is_unread(&self, t: &Thread) -> bool {
        !t.resolved && t.is_talk() && t.unread(self.people.reads.at(&name_of(self.now()), &t.id), &self.my_name()).next().is_some()
    }
    fn unread(&self) -> usize {
        self.people.threads.iter().filter(|t| self.is_unread(t)).count()
    }
    /// The threads the panel lists, the last said first for those that are for someone.
    fn listed(&self, what: List) -> Vec<&Thread> {
        let me = self.my_name();
        let doc = name_of(self.now());
        let for_me = |t: &Thread| t.unread(self.people.reads.at(&doc, &t.id), &me).any(|m| t.reason(m, &me).is_some());
        let on = |t: &&Thread| match what {
            List::Open => !t.resolved,
            List::Resolved => t.resolved,
            List::ForYou => !t.resolved && for_me(t),
        };
        let mut all: Vec<&Thread> = self.people.threads.iter().filter(|t| t.is_talk()).filter(on).collect();
        if what == List::ForYou {
            all.sort_by_key(|t| -t.latest())
        }
        all
    }
    fn mark_read(&mut self, which: impl Fn(&Thread) -> bool) {
        let doc = name_of(self.now());
        let s = &mut self.people;
        s.reads.read(&doc, s.threads.iter().filter(|t| which(t)), &self.own.disk)
    }
    /// Reads the threads again when they changed, whoever changed them.
    fn read_threads(&mut self) {
        let tab = self.now();
        let d = &tab.edit.doc;
        let now = (tab.care.id, d.text_file(COMMENTS), d.text_file(DEV_NOTES));
        let s = &self.people;
        if s.read.as_ref().is_some_and(|r| r.0 == now.0 && Arc::ptr_eq(&r.1, &now.1) && Arc::ptr_eq(&r.2, &now.2)) {
            return;
        }
        let threads = kalka_notes::threads(d);
        let s = &mut self.people;
        if s.read.as_ref().is_none_or(|r| r.0 != now.0) {
            // Another document is on screen.
            (s.placing, s.pulled, s.going, s.hot) = (false, None, None, None);
            s.show(None)
        }
        s.threads = threads;
        s.read = Some(now);
        if let Some(Card::Thread(id)) = s.card.clone() {
            if s.thread(&id).is_none() {
                s.show(None)
            }
            // It is before their eyes.
            self.mark_read(|t| t.id == id)
        }
    }
    /// Brings a thread to the middle of the canvas, open.
    fn reveal_thread(&mut self, id: String) {
        let Some(at) = self.people.thread(&id).map(|t| t.at.clone()) else { return };
        let tab = self.now_mut();
        if let Some(p) = tab.edit.doc.pages().iter().position(|p| p.id == at.page).filter(|p| *p != tab.edit.page) {
            tab.show_page(p)
        }
        let s = &mut self.people;
        s.hidden = false;
        s.going = Some(at);
        s.show(Some(Card::Thread(id.clone())));
        self.mark_read(|t| t.id == id)
    }
    /// A thread is open on the canvas.
    pub(crate) fn reads_thread(&self, id: &str) -> bool {
        self.people.open().is_some_and(|t| t.id == id)
    }
    /// One that was deleted, as it was.
    pub(crate) fn put_thread_back(&mut self, t: Thread) {
        let files = Arc::as_ptr(&self.now().files);
        self.beside(files, |d| kalka_notes::judge::put_back(d, vec![t]));
        self.read_threads()
    }
    fn change_thread(&mut self, id: &str, f: impl FnOnce(&mut Thread)) {
        // An agent can still take back what it drew before.
        let files = Arc::as_ptr(&self.now().files);
        self.beside(files, |d| _ = kalka_notes::change(d, id, f));
        self.read_threads()
    }
    /// A comment is written there.
    fn start_comment(&mut self, at: Anchor) {
        let s = &mut self.people;
        // One moved elsewhere keeps its words.
        match &mut s.card {
            Some(Card::Draft(was)) => *was = at,
            _ => s.show(Some(Card::Draft(at))),
        }
        s.hidden = false;
        s.turn += 1
    }
    /// A comment is written where the last menu was asked for.
    pub(crate) fn comment_here(&mut self) {
        let (x, y) = self.stage.asked;
        if let Some(at) = self.now_mut().anchor_at(x, y) {
            self.start_comment(at)
        }
    }
    pub(crate) fn comment_on_layer(&mut self) {
        if let Some(at) = self.now_mut().corner_of_picked() {
            self.start_comment(at)
        }
    }
}

/// Over the canvas.
pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, spot: kalka_ui::Rect) {
    presence::view(k, ui, spot);
    brief::view(k, ui, spot);
    pins::pose(k, ui, spot);
    card::view(k, ui, spot)
}

/// Over the preview, whose bar is under `spot`.
pub(crate) fn over_preview<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, spot: kalka_ui::Rect) {
    pins::pose(k, ui, spot);
    ui.paint("pins", bx().fill(), move |p, r| pins::paint(k, p, r));
    card::view(k, ui, spot)
}
/// Before each frame of the preview.
pub(crate) fn follow_preview(k: &mut Kalka, gpu: &mut kalka_gfx::Gpu, cx: &mut Cx) {
    k.read_threads();
    if k.people.emoji.give(gpu) {
        cx.again_in(0.0)
    }
}

/// Before each frame, whatever is on screen.
pub fn tend(k: &mut Kalka, cx: &mut Cx) {
    share::follow(k, cx);
    remarks::follow(k, cx);
    brief::follow(k)
}

/// Takes what other threads brought.
pub fn woken(k: &mut Kalka, cx: &mut Cx) {
    handoff::woken(k);
    k.rooms_woken();
    remarks::woken(k, cx)
}

/// Before each frame of the canvas.
pub fn follow(k: &mut Kalka, gpu: &mut kalka_gfx::Gpu, cx: &mut Cx) {
    k.read_threads();
    handoff::follow(k);
    k.follow_plan();
    if presence::glide(k.now_mut(), cx.time()) {
        cx.again_in(0.0)
    }
    if k.people.placing && k.now().edit.tool != kalka_edit::Tool::Move {
        k.people.placing = false
    }
    if k.people.emoji.give(gpu) {
        cx.again_in(0.0)
    }
    if let Some(at) = k.people.going.take() {
        let t = k.now_mut();
        if t.placed.is_none() || t.canvas.as_ref().is_none_or(|c| c.is_waiting()) {
            k.people.going = Some(at);
            cx.again_in(0.03)
        } else if let Some((x, y)) = t.place_of(&at) {
            let zoom = t.edit.camera.zoom.max(1.0);
            let (w, h) = t.edit.view;
            t.edit.camera = kalka_canvas::Camera { x: x - w / 2.0 / zoom, y: y - h / 2.0 / zoom, zoom }
        }
    }
}

/// Esc: the card first, then the mode, then the view that follows someone. `true` when there was one to leave.
pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    if key != Key::Esc || mods != Mods::NONE {
        return false;
    }
    let s = &mut k.people;
    if s.card.is_none() && !s.placing {
        return k.playing().is_none() && k.stop_following();
    }
    if s.card.is_some() { s.show(None) } else { s.placing = false }
    true
}

/// The name being typed after an `@` at the end of the words.
fn name_typed(s: &str) -> Option<&str> {
    let from = s.rfind('@')?;
    let name = &s[from + 1..];
    let alone = s[..from].chars().next_back().is_none_or(char::is_whitespace);
    (alone && !name.contains(char::is_whitespace)).then_some(name)
}
/// Whom that can be.
fn who_typed(k: &Kalka) -> Vec<String> {
    let Some(typed) = name_typed(&k.people.typed) else { return vec![] };
    let low = typed.to_lowercase();
    let mut all = kalka_notes::people_in(&k.people.threads, &k.my_name());
    all.retain(|p| p.to_lowercase().starts_with(&low) && !kalka_notes::same_name(p, typed));
    all.truncate(5);
    all
}
/// The agent some words ask.
fn asked(words: &str) -> Option<String> {
    kalka_notes::mentioned(words, &AGENTS.map(String::from)).into_iter().next()
}

fn post(k: &mut Kalka) {
    let words = k.people.typed.trim().to_string();
    if words.is_empty() {
        return;
    }
    let me = k.my_name();
    let agent = asked(&words);
    let mut m = Message::new(person::fresh().0, Author { name: me.clone(), ..Author::default() }, &words, clock());
    m.mentions = kalka_notes::mentioned(&words, &kalka_notes::people_in(&k.people.threads, &me));
    let asks = agent.is_some();
    let id = match k.people.card.clone() {
        Some(Card::Draft(at)) => {
            let mut t = Thread::new(person::fresh().0, at, m);
            t.agent = agent.map(|a| (a, Stand::Waiting));
            k.people.card = Some(Card::Thread(t.id.clone()));
            let id = t.id.clone();
            let files = Arc::as_ptr(&k.now().files);
            k.beside(files, |d| kalka_notes::add(d, t));
            k.read_threads();
            id
        }
        Some(Card::Thread(id)) => {
            k.change_thread(&id, |t| t.reply(m, agent.as_deref()));
            id
        }
        None => return,
    };
    k.people.say(String::new());
    if asks {
        comments::hand(k, &id);
        k.read_threads()
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Hand(m) => handoff::update(k, m),
        Msg::Share(m) => share::update(k, m, cx),
        Msg::Brief(m) => brief::update(k, m),
        Msg::Place => {
            let s = &mut k.people;
            s.placing = !s.placing;
            s.show(None);
            if s.placing {
                s.hidden = false;
                k.now_mut().edit.tool = kalka_edit::Tool::Move
            }
        }
        Msg::Pins => {
            k.people.hidden = !k.people.hidden;
            k.people.show(None)
        }
        Msg::Open(id) => {
            let same = matches!(&k.people.card, Some(Card::Thread(t)) if *t == id);
            k.people.show((!same).then(|| Card::Thread(id.clone())));
            k.mark_read(|t| !same && t.id == id)
        }
        Msg::Close => {
            k.people.show(None);
            cx.blur()
        }
        Msg::Cancel => {
            k.people.typed.clear();
            k.people.show(None);
            cx.blur()
        }
        Msg::Type(s) => k.people.typed = s,
        Msg::Post => post(k),
        Msg::Ask => {
            let words = format!("@{} {}", AGENTS[0], k.people.typed.trim_start());
            k.people.say(words)
        }
        Msg::Name(n) => {
            let s = &mut k.people;
            if let Some(typed) = name_typed(&s.typed) {
                let words = format!("{}{n} ", &s.typed[..s.typed.len() - typed.len()]);
                s.say(words)
            }
        }
        Msg::Resolve(id, on) => {
            let me = k.my_name();
            k.change_thread(&id, |t| t.resolve(on, &me));
            k.people.settled = on.then(|| (id.clone(), cx.time()));
            if on && k.people.card == Some(Card::Thread(id)) {
                k.people.show(None)
            }
        }
        Msg::Delete(id) => {
            let Some(gone) = k.people.thread(&id).cloned() else { return };
            let files = Arc::as_ptr(&k.now().files);
            k.beside(files, |d| kalka_notes::drop(d, &id));
            k.read_threads();
            crate::bell::deleted(k, t("Comment deleted").into(), gone)
        }
        Msg::Choose(id) => k.people.choosing = (k.people.choosing.as_ref() != Some(&id)).then_some(id),
        Msg::React(thread, message, emoji) => {
            let me = k.my_name();
            k.change_thread(&thread, |t| {
                if let Some(m) = t.messages.iter_mut().find(|m| m.id == message) {
                    m.react(&emoji, &me)
                }
            });
            k.people.choosing = None
        }
        Msg::HandTo(id) => {
            k.change_thread(&id, |t| {
                let who = t.agent.take().map_or(AGENTS[0].into(), |a| a.0);
                t.agent = Some((who, Stand::Waiting))
            });
            comments::hand(k, &id);
            k.read_threads()
        }
        Msg::List(l) => k.people.list = l,
        Msg::ReadAll => k.mark_read(|_| true),
        Msg::Follow(peer) => k.follow_peer(peer),
        Msg::Reveal(id) => k.reveal_thread(id),
        Msg::GoTo(id, thread) => remarks::go(k, id, thread),
    }
}

/// How long ago, in few words.
fn ago(at: i64) -> String {
    let s = (clock() - at).max(0) / 1000;
    match s {
        0..60 => t("now").into(),
        60..120 => t("1 minute ago").into(),
        120..3600 => say("{0} minutes ago", &[&(s / 60)]),
        3600..7200 => t("1 hour ago").into(),
        7200..86400 => say("{0} hours ago", &[&(s / 3600)]),
        86400..172_800 => t("yesterday").into(),
        _ => say("{0} days ago", &[&(s / 86400)]),
    }
}
/// An agent that never came back, as when its app was closed, has stopped.
const LOST: i64 = 60 * 60 * 1000;
fn stands(t: &Thread) -> Option<Stand> {
    let at = t.agent.as_ref()?.1;
    Some(if at == Stand::Working && clock() - t.latest() > LOST { Stand::Failed } else { at })
}
/// What it asks can be asked of an agent of this app: nobody took it, or the one that did is gone.
fn can_retry(k: &Kalka, t: &Thread) -> bool {
    match (&t.agent, stands(t)) {
        _ if k.is_answering(&t.id) => false,
        (_, Some(Stand::Waiting | Stand::Failed)) => true,
        // One of ours, before the app was closed. In a shared document it can be at work elsewhere.
        (Some((who, _)), Some(Stand::Working)) => k.now().room.is_none() && comments::is_ours(who),
        _ => false,
    }
}
/// Where an agent is with a thread.
fn stand(t: &Thread) -> Option<String> {
    let (who, _) = t.agent.as_ref().filter(|_| !t.resolved)?;
    let words = match stands(t)? {
        Stand::Waiting => "Waiting for {0}",
        Stand::Working => "{0} is on it",
        Stand::Answered => "{0} answered",
        Stand::Failed => "{0} stopped",
    };
    Some(say(words, &[who]))
}
/// Their picture: the person's own, or the creature of their name.
fn face(k: &Kalka, ui: &mut Ui<crate::Msg>, by: &Author, side: f32) {
    if !by.agent && !by.client && kalka_notes::same_name(&by.name, &k.my_name()) {
        k.my_face(ui, side)
    } else {
        person::face(ui, &by.name, person::color_of(&by.name), side)
    }
}
/// On who wrote from a client link, without an account.
fn client_mark(ui: &mut Ui<crate::Msg>) {
    ui.row("client", kalka_ui::bx().h(16.0).mid().pad_xy(6.0, 0.0).round(8.0).bg(FIELD), |ui| {
        ui.text(t("Client"), kalka_ui::txt(11.0).medium().color(INK_LABEL));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_typed_after_an_at_that_begins_a_word() {
        assert_eq!(["@", "hey @Ad", "a@b", "@Ada hey", "one\n@", "none"].map(name_typed), [Some(""), Some("Ad"), None, None, Some(""), None]);
        assert_eq!((asked("@Agent shorter"), asked("an agent")), (Some("agent".into()), None))
    }
}
