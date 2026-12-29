// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A review: a second agent looks at frames it did not make, gives them a score and pins numbered notes on
//! their layers. The person has each one fixed by the agent of the chat, or ignores it.
//!
//! The pictures of the frames go with the question, so that the reviewer can answer at once, and its
//! answer is one call. The notes are the document's (`kalka_notes::judge`).
use super::chat::{self, Turn};
use crate::bell::Tone;
use super::{State as Agents, crew};
use crate::files::Files;
use crate::words::say;
use crate::{Kalka, Tab, person, t};
use kalka_agent::Answer;
use kalka_chat::Picture;
use kalka_doc::Id;
use kalka_notes::judge::{self, Fate, Found, Round, Weight, last_round};
use kalka_notes::memory::{self, Decision, List};
use kalka_notes::{Anchor, Stand, Thread};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Key, Mods, Rect, Ui, bx, txt};
use serde_json::Value;
use std::sync::mpsc::{Receiver, TryRecvError, channel};
use std::sync::{Arc, Weak};
use kalka_here::Instant;
use std::time::Duration;

/// More frames would make a list nobody reads.
const MOST_FRAMES: usize = 3;
const MOST_NOTES: usize = 12;
/// What was decided, that a reviewer is told, the latest.
/// An action can be taken back for this long, unless another follows.
const REGRET: Duration = Duration::from_secs(12);

#[derive(Default)]
pub(crate) struct State {
    /// The note open beside its pin.
    open: Option<String>,
    /// The words of the verdict are shown.
    told: bool,
    runs: Vec<Run>,
    back: Option<Back>,
}
/// A review whose agent is at work.
struct Run {
    chat: u64,
    round: String,
    files: Weak<Files>,
    frames: Vec<Id>,
    /// The pictures it is to be given, being made.
    eyes: Option<Receiver<Answer>>,
}
/// What the last action changed.
struct Back {
    files: Weak<Files>,
    threads: Vec<Thread>,
    decision: Option<String>,
    said: String,
    since: Instant,
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// The frames that hold the selection, or those of the page.
    Begin,
    /// The same frames as the last time.
    Again,
    Open(Option<String>),
    Verdict,
    Fix(String),
    FixAll,
    Ignore(String),
    Close,
    Undo,
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(chat::Msg::Review(m))
}

/// What the reviewer is told before anything.
pub(super) const JOB: &str = "You review designs in Kalka, a design app. Another agent made the frames you are shown: you see them fresh, as a demanding design lead would. You change nothing; you judge, and say how to make each thing right.

You are given pictures of the frames, their layers, and what was measured in them. That is most often enough: answer at once with one call of leave_review. Call get_screenshot with large, or get_node, only when something you must judge cannot be read otherwise.

Look for what a person would stumble on, in this order: is the purpose clear at a glance and the first action obvious; can everything be read (contrast, size, cut or overlapping text); hierarchy, alignment, spacing and rhythm; words that say nothing or were made up; what every generated page looks like: the same three cards, a gradient for nothing, a badge above every title; states and touch targets that are missing.

A note is one problem on one layer, with one fix that can be done as it is written, values included. Do not pad: three notes that matter are better than eight. What is good stays, and the verdict says so. Score honestly: 5 works but is ordinary, 7 is good, 9 could ship at a company known for its design. Write in the language of the person. After leave_review, say nothing more.";

impl Kalka {
    /// Changes something beside the design, such as the notes of a review: agents can still take their own
    /// steps back.
    pub(crate) fn beside(&mut self, files: *const Files, f: impl FnOnce(&mut kalka_doc::Doc)) {
        let Some(tab) = self.tabs.iter_mut().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), files)) else { return };
        let d = &mut tab.edit.doc;
        let from = d.rev();
        f(d);
        let to = d.rev();
        self.agents.chats.iter_mut().filter(|c| std::ptr::eq(c.files(), files)).for_each(|c| c.worker.pass_over(from, to));
        self.agents.sessions.values_mut().filter(|s| std::ptr::eq(s.files.as_ptr(), files)).for_each(|s| s.worker.pass_over(from, to))
    }
    /// Where the review on screen is: its score, and each note with where it stands. For tests.
    pub fn review(&self) -> Option<(Option<f32>, Vec<Fate>)> {
        let r = last_round(self.threads())?;
        Some((r.score, r.problems.iter().map(|p| self.fate(p.thread)).collect()))
    }
    /// A note nobody works on any more is open again.
    fn fate(&self, t: &Thread) -> Fate {
        let held = || self.agents.chats.iter().any(|c| c.turns.iter().any(|x| x.fixes.contains(&t.id)));
        if t.fate() == Fate::Fixing && !held() { Fate::Open } else { t.fate() }
    }
}

/// What a review looks at.
pub(super) fn frames(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    let mut out: Vec<Id> = vec![];
    for f in e.picked().iter().filter_map(|p| e.doc.artboard_of(*p)) {
        if !out.contains(&f) {
            out.push(f)
        }
    }
    if out.is_empty() {
        // The last made are the last written.
        out = e.doc.layers(e.body()).filter(|l| e.doc.is_artboard(*l) && !e.doc.has_attr(*l, kalka_doc::name::HIDDEN)).collect();
        out.drain(..out.len().saturating_sub(MOST_FRAMES));
    }
    out.truncate(MOST_FRAMES);
    out
}
pub(super) fn is_running(k: &Kalka) -> bool {
    k.agents.look.runs.iter().any(|r| std::ptr::eq(r.files.as_ptr(), Arc::as_ptr(&k.now().files)))
}

pub(crate) fn begin(k: &mut Kalka) {
    let f = frames(k);
    start(k, f, crew::REVIEWER, None);
}
/// `auto` is what the person handed over, when an automatic agent looks.
pub(super) fn start(k: &mut Kalka, frames: Vec<Id>, who: usize, auto: Option<Arc<kalka_prefs::Automatic>>) -> Option<u64> {
    if frames.is_empty() {
        k.notice = Some(t("Draw a frame first: a review looks at frames.").into());
        return None;
    }
    if is_running(k) {
        k.notice = Some(t("A review is already under way.").into());
        return None;
    }
    let e = &k.now().edit;
    let all = e.doc.layers(e.body()).filter(|l| e.doc.is_artboard(*l) && !e.doc.has_attr(*l, kalka_doc::name::HIDDEN)).count();
    if e.picked().is_empty() && all > frames.len() {
        k.notice = Some(say(t("Only the last {0} screens are looked at. Select others to have them reviewed."), &[&frames.len().to_string()]))
    }
    // The person goes on with the conversation they were in.
    k.agents.on_screen(&k.tabs[k.tab]);
    let n = k.agents.new_chat(&k.tabs[k.tab], who);
    let c = &mut k.agents.chats[n];
    if let Some(a) = &auto {
        c.own.clone_from(&a.model)
    }
    c.auto = auto;
    (c.looked, c.worker.on, c.worker.doing) = (0, frames.clone(), t("Reviewing…").into());
    let (chat, round, files) = (c.number, person::fresh().0, Arc::downgrade(&k.tabs[k.tab].files));
    super::choose(k);
    let model = k.model_of(&k.agents.chats[n]);
    let sees = k.models().iter().any(|m| m.id == model && m.sees);
    let d = &mut k.tabs[k.tab].edit.doc;
    let from = d.rev();
    let ids: Vec<String> = frames.iter().map(|f| d.lasting_id(*f)).collect();
    let page = d.page_of(frames[0]).map_or(k.tabs[k.tab].edit.page, |p| p);
    let to = k.tabs[k.tab].edit.doc.rev();
    let page = k.tabs[k.tab].edit.doc.pages()[page].id.clone();
    k.agents.chats.iter_mut().for_each(|c| c.worker.pass_over(from, to));
    k.beside(files.as_ptr(), |d| judge::begin_round(d, &round, Anchor { page, layer: ids[0].clone(), x: 0.0, y: 0.0 }, ids, crew::name(who), person::clock()));

    // The road to the model is opened while the pictures are made.
    chat::near(k, n);
    let (tell, eyes) = channel();
    let wake = k.waker();
    kalka_agent::portray(&k.tabs[k.tab], &frames, &mut k.agents.studio, move |mut a| {
        if !sees {
            a.pictures.clear()
        }
        let _ = tell.send(a);
        wake()
    });
    let s = &mut k.agents.look;
    (s.open, s.told, s.back) = (None, false, None);
    s.runs.push(Run { chat, round, files, frames, eyes: Some(eyes) });
    Some(chat)
}

/// Asks once the pictures are there, and settles the reviews whose agent has ended.
pub(super) fn follow(k: &mut Kalka) {
    for i in (0..k.agents.look.runs.len()).rev() {
        let r = &k.agents.look.runs[i];
        let Some(n) = k.agents.chats.iter().position(|c| c.number == r.chat) else {
            over(k, i);
            continue;
        };
        if let Some(eyes) = &r.eyes {
            let a = match eyes.try_recv() {
                Ok(a) => a,
                Err(TryRecvError::Empty) => continue,
                Err(TryRecvError::Disconnected) => Answer::refused("There is no picture: look with get_screenshot."),
            };
            k.agents.look.runs[i].eyes = None;
            ask(k, n, a)
        } else if !k.agents.chats[n].is_busy() {
            over(k, i)
        }
    }
    if k.agents.look.back.as_ref().is_some_and(|b| b.since.elapsed() > REGRET) {
        k.agents.look.back = None
    }
}
fn ask(k: &mut Kalka, n: usize, a: Answer) {
    let c = &k.agents.chats[n];
    let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)) else { return };
    let d = &tab.edit.doc;
    let frames = k.agents.look.runs.iter().find(|r| r.chat == c.number).map(|r| r.frames.as_slice()).unwrap_or_default();
    let named: Vec<String> = frames.iter().map(|f| format!("“{}”", d.layer_name(*f))).collect();
    let mut beside = String::new();
    if let Some(p) = k.agents.last_with(tab, 0) {
        let asked: Vec<&str> = p.turns.iter().filter(|t| t.fixes.is_empty() && !t.asked.is_empty()).map(|t| t.asked.as_str()).collect();
        let last = asked[asked.len().saturating_sub(4)..].join("\n");
        if !last.is_empty() {
            beside.push_str(&format!("What the person asked of the agent that made it:\n{}\n\n", last.chars().take(3000).collect::<String>()))
        }
    }
    if let Some(a) = &c.auto {
        beside.push_str(&format!("The person handed this over to you, once for every design. Look for this, and leave the rest: {}\n\n", a.task))
    }
    beside.push_str(&format!("The layers of the frames:\n{}", a.text));
    let pictures = a.pictures.into_iter().filter(|p| !p.is_empty()).map(|bytes| Picture { kind: "image/jpeg", bytes }).collect();
    chat::send_turn(k, n, Turn { asked: say("Review {0}", &[&named.join(", ")]), pictures, beside, ..Turn::default() })
}
/// What the reviewer of this conversation said of it all, while its review is not settled.
pub(super) fn verdict(k: &Kalka, chat: u64) -> Option<String> {
    let r = k.agents.look.runs.iter().find(|r| r.chat == chat)?;
    let tab = k.tabs.iter().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), r.files.as_ptr()))?;
    let all = kalka_notes::threads(&tab.edit.doc);
    all.iter().find(|t| t.id == r.round)?.messages.first().map(|m| m.text.clone()).filter(|w| !w.is_empty())
}
/// The agent of a review has ended. One that gave no score is said to have stopped.
fn over(k: &mut Kalka, i: usize) {
    let r = k.agents.look.runs.remove(i);
    let (who, why) = k.agents.chats.iter().find(|c| c.number == r.chat).map_or((crew::REVIEWER, None), |c| (c.who, c.why()));
    let mut failed = false;
    let (files, round) = (r.files.as_ptr(), r.round);
    let Some(tab) = k.tabs.iter().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), files)) else { return };
    let is_working = kalka_notes::threads(&tab.edit.doc).iter().any(|t| t.id == round && t.agent.as_ref().is_some_and(|a| a.1 == Stand::Working));
    if is_working {
        k.beside(files, |d| failed = kalka_notes::change(d, &round, |t| if let Some(a) = &mut t.agent { a.1 = Stand::Failed }))
    }
    if let Some(w) = why.filter(|_| failed) {
        k.say_and_keep(Tone::Agent(who), format!("{}: {w}", crew::name(who)))
    }
}

/// `leave_review`: pins what the reviewer found.
pub(super) fn left(k: &mut Kalka, chat: u64, args: &Value) -> Answer {
    let Some(r) = k.agents.look.runs.iter().find(|r| r.chat == chat) else { return Answer::refused("No review is asked of you now.") };
    let (files, round, frame) = (r.files.as_ptr(), r.round.clone(), r.frames[0]);
    let word = |v: &Value| v.as_str().unwrap_or("").trim().to_string();
    let Some(score) = args["score"].as_f64().or_else(|| args["score"].as_str()?.trim().trim_end_matches("/10").parse().ok()) else { return Answer::refused("score is missing: a number out of 10.") };
    let Some(tab) = k.tabs.iter_mut().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), files)) else { return Answer::refused("The document was closed.") };
    let from = tab.edit.doc.rev();
    let mut found = vec![];
    for n in args["notes"].as_array().into_iter().flatten().take(MOST_NOTES) {
        let (problem, fix) = (word(&n["problem"]), word(&n["fix"]));
        if problem.is_empty() {
            continue;
        }
        // One whose layer is not there is still worth reading: it goes on the frame.
        let on = kalka_agent::find_by_name(tab, &word(&n["layer"])).ok().or(Some(frame).filter(|f| tab.edit.doc.has(*f)));
        let Some(on) = on else { continue };
        let inset = tab.canvas.as_ref().and_then(|c| c.rect_of(&tab.edit.doc, on)).map_or((12.0, 12.0), |r| (12f32.min(r.w / 2.0), 12f32.min(r.h / 2.0)));
        let d = &mut tab.edit.doc;
        let page = d.page_of(on).map_or(String::new(), |p| d.pages()[p].id.clone());
        found.push(Found { at: Anchor { page, layer: d.lasting_id(on), x: inset.0, y: inset.1 }, weight: Weight::named(&word(&n["severity"])), problem, fix })
    }
    let to = tab.edit.doc.rev();
    k.agents.chats.iter_mut().filter(|c| std::ptr::eq(c.files(), files)).for_each(|c| c.worker.pass_over(from, to));
    let mut there = false;
    k.beside(files, |d| there = judge::end_round(d, &round, score as f32, &word(&args["verdict"]), found, person::clock()));
    if !there {
        return Answer::refused("The person closed this review.");
    }
    // Its marks leave the canvas at once: what is left of its turn is of no use to the person.
    if let Some(c) = k.agents.chats.iter_mut().find(|c| c.number == chat) {
        c.worker.on.clear();
        c.worker.doing.clear()
    }
    Answer::said("It is on the canvas, before the person's eyes. End here, without a word.")
}

/// A turn that was to fix notes has ended.
pub(super) fn settle(k: &mut Kalka, files: *const Files, ids: Vec<String>, whole: bool) {
    // What is done is undone in the chat.
    if k.agents.look.back.as_ref().is_some_and(|b| b.threads.iter().any(|t| ids.contains(&t.id))) {
        k.agents.look.back = None
    }
    k.beside(files, |d| {
        for id in ids {
            kalka_notes::change(d, &id, |t| match &mut t.agent {
                Some(a) if whole => a.1 = Stand::Answered,
                a => *a = None,
            });
        }
    })
}

/// The frame a note is in.
fn frame_of(tab: &Tab, t: &Thread) -> Option<Id> {
    let d = &tab.edit.doc;
    d.artboard_of(d.by_kalka_id(&t.at.layer)?)
}
fn fix(k: &mut Kalka, only: Option<String>) {
    let all = k.threads().to_vec();
    let Some(r) = last_round(&all) else { return };
    let chosen: Vec<_> = r.problems.iter().filter(|p| only.as_ref().is_none_or(|o| *o == p.thread.id) && k.fate(p.thread) == Fate::Open).collect();
    let Some(first) = chosen.first() else { return };
    let tab = &k.tabs[k.tab];
    let d = &tab.edit.doc;
    let mut beside = String::from("A review found these problems. Fix each one as its note says, all in one batch_update when you can, and keep what works. The reviewer can be wrong: when a note does not match what you see, or goes against what the person asked, leave that layer as it is and say so in one short sentence.\n");
    for p in &chosen {
        let on = d.by_kalka_id(&p.thread.at.layer).map(|l| format!(" on {:?} ({})", d.layer_name(l), p.thread.at.layer)).unwrap_or_default();
        beside.push_str(&format!("{}. {}{on}: {} Fix: {}\n", p.number, p.weight.word(), p.thread.messages[0].text, p.fix))
    }
    let asked = if let [one] = chosen[..] { say("Fix note {0} of the review", &[&one.number]) } else { say("Fix {0} notes of the review", &[&chosen.len()]) };
    let ids: Vec<String> = chosen.iter().map(|p| p.thread.id.clone()).collect();
    let decision = Decision {
        chosen: chosen.iter().map(|p| format!("Fix note {}: {}", p.number, p.fix)).collect::<Vec<_>>().join("; "),
        ..about(k, first.thread)
    };
    let back: Vec<Thread> = chosen.iter().map(|p| p.thread.clone()).collect();
    let i = match k.agents.last_with(tab, 0).map(|c| c.number) {
        Some(n) => k.agents.chats.iter().position(|c| c.number == n).unwrap_or(0),
        None => k.agents.new_chat(tab, 0),
    };
    let (files, name) = (k.agents.chats[i].files(), crew::name(0));
    k.beside(files, |d| {
        for id in &ids {
            kalka_notes::change(d, id, |t| t.agent = Some((name.into(), Stand::Working)));
        }
        memory::decide(d, &decision)
    });
    did(k, back, Some(decision.id), say("Sent to {0}", &[&name]));
    k.agents.chats[i].aside = true;
    chat::send_turn(k, i, Turn { asked, beside, fixes: ids, ..Turn::default() })
}
fn about(k: &Kalka, t: &Thread) -> Decision {
    let tab = k.now();
    let frame = frame_of(tab, t);
    let d = &tab.edit.doc;
    let title = frame.map_or("Review".into(), |f| format!("Review of “{}”", d.layer_name(f)));
    Decision { id: person::fresh().0, title, layers: frame.map(|f| d.attr(f, kalka_doc::name::KALKA_ID).to_string()).into_iter().filter(|i| !i.is_empty()).collect(), source: "review".into(), by: k.my_name(), at: person::clock(), ..Decision::default() }
}
fn did(k: &mut Kalka, threads: Vec<Thread>, decision: Option<String>, said: String) {
    let files = Arc::downgrade(&k.now().files);
    k.agents.look.open = None;
    k.agents.look.back = Some(Back { files, threads, decision, said, since: Instant::now() })
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    if crate::cloud::no_agents() {
        return;
    }
    let files = Arc::as_ptr(&k.now().files);
    match m {
        Msg::Begin => begin(k),
        Msg::Again => {
            let f = last_round(k.threads()).map(|r| r.frames).unwrap_or_default();
            let d = &k.now().edit.doc;
            let f = f.iter().filter_map(|i| d.by_kalka_id(i)).collect();
            start(k, f, crew::REVIEWER, None);
        }
        Msg::Open(id) => {
            let s = &mut k.agents.look;
            s.open = id.filter(|i| s.open.as_ref() != Some(i))
        }
        Msg::Verdict => k.agents.look.told ^= true,
        Msg::Fix(id) => fix(k, Some(id)),
        Msg::FixAll => fix(k, None),
        Msg::Ignore(id) => {
            let all = k.threads().to_vec();
            let Some(p) = last_round(&all).and_then(|r| r.problems.into_iter().find(|p| p.thread.id == id)) else { return };
            let x = Decision { chosen: format!("Keep it as it is (note {})", p.number), rejected: vec![p.fix.clone()], why: p.thread.messages[0].text.clone(), ..about(k, p.thread) };
            let me = k.my_name();
            k.beside(files, |d| {
                kalka_notes::change(d, &id, |t| t.resolve(true, &me));
                memory::decide(d, &x)
            });
            did(k, vec![p.thread.clone()], Some(x.id), t("Note ignored").into())
        }
        Msg::Close => {
            let Some(id) = last_round(k.threads()).map(|r| r.verdict.id.clone()) else { return };
            if let Some(i) = k.agents.look.runs.iter().position(|r| r.round == id) {
                // Its reviewer stops, and its conversation goes: nobody asked to read it.
                let r = k.agents.look.runs.remove(i);
                k.agents.chats.retain(|c| c.number != r.chat);
                k.beside(files, |d| drop(judge::drop_round(d, &id)));
                return;
            }
            let mut gone = vec![];
            k.beside(files, |d| gone = judge::drop_round(d, &id));
            did(k, gone, None, t("Review closed").into())
        }
        Msg::Undo => {
            let Some(b) = k.agents.look.back.take().filter(|b| std::ptr::eq(b.files.as_ptr(), files)) else { return };
            let ids: Vec<String> = b.threads.iter().map(|t| t.id.clone()).collect();
            // The agent is told no more, or stops: what it changed already is undone in the chat.
            for c in k.agents.chats.iter_mut().filter(|c| std::ptr::eq(c.files(), files)) {
                c.forget_fixes(&ids)
            }
            k.beside(files, |d| {
                judge::put_back(d, b.threads);
                if let Some(x) = &b.decision {
                    memory::take(d, List::Decisions, x);
                }
            })
        }
    }
}

/// Esc closes the open note.
pub(crate) fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    key == Key::Esc && mods == Mods::NONE && k.agents.look.open.take().is_some()
}

const PIN: f32 = 22.0;
const CARD_W: f32 = 296.0;
const BAR_W: f32 = 460.0;
/// What the tools take under the bar, or what a section on its way to a site does.
const FOOT: f32 = 84.0;
/// Under it on a page of a site, which has no tools there.
const BARE_FOOT: f32 = 20.0;
const EDGE_GAP: f32 = 8.0;
const FIXED: Ink = Ink::same(0x22a35aff);

fn color(w: Weight) -> Ink {
    Ink::same(match w {
        Weight::Blocking => 0xe5484dff,
        Weight::Important => 0xc2620aff,
        Weight::Minor => 0x7c5cd6ff,
    })
}

pub(crate) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, spot: Rect) {
    let tab = k.now();
    let sight = tab.panes.sight(spot);
    let back = k.agents.look.back.as_ref().filter(|b| std::ptr::eq(b.files.as_ptr(), Arc::as_ptr(&tab.files)));
    if back.is_some() {
        ui.again_in(1.0)
    }
    let shown = last_round(k.threads()).filter(|r| r.verdict.at.page == tab.edit.doc.pages()[tab.edit.page].id);
    if let Some(r) = &shown {
        let mut open = None;
        let mut before: Vec<&str> = vec![];
        for p in &r.problems {
            let fate = k.fate(p.thread);
            // Beside the layer, not over its first letters; one under the other on the same.
            let edge = Anchor { x: 0.0, ..p.thread.at.clone() };
            let Some((x, y)) = tab.place_of(&edge).map(|(x, y)| tab.edit.camera.to_view(x, y)).filter(|_| fate != Fate::Ignored) else { continue };
            let same = before.iter().filter(|l| **l == p.thread.at.layer).count();
            before.push(&p.thread.at.layer);
            let (x, y) = (x - PIN / 2.0 - 4.0, y + same as f32 * (PIN + 3.0));
            // Half a pin out of the canvas would lie over the panels.
            if x < PIN / 2.0 || y < PIN / 2.0 || x > sight.w - PIN / 2.0 || y > sight.h - PIN / 2.0 {
                continue;
            }
            let on = k.agents.look.open.as_ref() == Some(&p.thread.id);
            let side = if on { PIN + 4.0 } else { PIN };
            let ink = if fate == Fate::Fixed { FIXED } else { color(p.weight) };
            let at = Float::At(sight.x - spot.x + x - side / 2.0, sight.y - spot.y + y - side / 2.0);
            ui.row(("note", p.number), bx().size(side, side).center().round(side / 2.0).bg(if fate == Fate::Fixing { ink.fade(0.6) } else { ink }).border(Ink::WHITE).border_w(2.0).shadow(2.0, 6.0, 0.3).float(at), |ui| {
                if fate == Fate::Fixed {
                    ui.icon(Icon::Tick, 12.0, Ink::WHITE);
                } else {
                    ui.text(p.number.to_string(), txt(11.0).semibold().color(Ink::WHITE));
                }
            })
            .on_click(msg(Msg::Open(Some(p.thread.id.clone()))));
            if on {
                open = Some((p, x, y))
            }
        }
        if let Some((p, x, y)) = open {
            card(k, ui, p, (x, y), spot, sight)
        }
    }
    if (shown.is_some() || back.is_some()) && !super::here::is_open(k) {
        bar(k, ui, shown.as_ref(), back, spot, sight)
    }
}

fn button(ui: &mut Ui<'_, crate::Msg>, key: &str, icon: Option<Icon>, words: &str, strong: bool, m: Msg) {
    let (bg, hover, ink) = if strong { (ACCENT, ACCENT_HOVER, Ink::WHITE) } else { (FIELD, FIELD_HOVER, INK) };
    ui.row(key, bx().h(26.0).center().gap(5.0).pad_xy(10.0, 0.0).round(7.0).bg(bg).hover(hover), |ui| {
        if let Some(i) = icon {
            ui.icon(i, 13.0, ink);
        }
        ui.text(words, txt(12.0).medium().color(ink));
    })
    .on_click(msg(m));
}

/// Over the tools: the score, what is left to answer, and what was just done.
fn bar(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, r: Option<&Round>, back: Option<&Back>, spot: Rect, sight: Rect) {
    let id = ui.id_of("review");
    let was = ui.was_at(id).map_or((300.0, 42.0), |r| (r.w, r.h));
    ui.watch(id);
    let told = k.agents.look.told && r.is_some_and(|r| r.score.is_some() && !r.verdict.messages[0].text.is_empty());
    let x = sight.x - spot.x + ((sight.w - was.0) / 2.0).max(EDGE_GAP);
    let foot = if k.site().is_some() && k.sending.is_none() { BARE_FOOT } else { FOOT };
    let y = sight.y - spot.y + (sight.h - foot - was.1).max(EDGE_GAP);
    let b = bx().round(12.0).bg(PANEL).border(EDGE).shadow(10.0, 24.0, 0.35).float(Float::At(x, y));
    let b = if told { b.w(BAR_W.min(sight.w - 2.0 * EDGE_GAP)) } else { b };
    ui.col("review", b, |ui| {
        if let Some(r) = r.filter(|_| told) {
            ui.col("verdict", bx().fill_w().pads(14.0, 12.0, 14.0, 10.0), |ui| {
                ui.text(r.verdict.messages[0].text.as_str().to_string(), txt(13.0).line(19.0).wrap().fill());
            });
            ui.hline()
        }
        let row = bx().h(42.0).mid().gap(10.0).pads(12.0, 0.0, 8.0, 0.0);
        ui.row("row", if told { row.fill_w() } else { row }, |ui| {
            if let Some(b) = back {
                ui.text(b.said.clone(), txt(12.0).color(INK_MUTED));
                button(ui, "undo", Some(Icon::Undo), t("Undo"), false, Msg::Undo)
            }
            let Some(r) = r else { return };
            let notes = |n: usize| say("Notes: {0}", &[&n]);
            match r.score {
                None if k.agents.look.runs.iter().any(|x| x.round == r.verdict.id) => {
                    person::face(ui, crew::name(crew::REVIEWER), crew::color(crew::REVIEWER), 18.0);
                    ui.text(t("Reviewing…"), txt(12.0).medium());
                }
                None => {
                    ui.icon(Icon::AlertCircle, 14.0, INK_MUTED);
                    ui.text(t("The review stopped before its score"), txt(12.0).color(INK_MUTED));
                    if k.has_ai() {
                        button(ui, "again", None, t("Review again"), false, Msg::Again)
                    }
                }
                Some(s) => {
                    ui.row("score", bx().h(28.0).mid().gap(8.0).pad_xy(4.0, 0.0).round(7.0).hover(FIELD), |ui| {
                        ui.text(format!("{s}/10"), txt(13.0).semibold());
                        // Between two panels of a small window there is no room for it.
                        if sight.w > BAR_W {
                            ui.text(notes(r.problems.len()), txt(12.0).color(INK_MUTED));
                        }
                        ui.fold_mark(told, 12.0, INK_FAINT);
                    })
                    .on_click(msg(Msg::Verdict))
                    .tip(t("What the reviewer says"), "");
                    if told {
                        ui.push()
                    }
                    let left = |f: Fate| r.problems.iter().any(|p| k.fate(p.thread) == f);
                    if left(Fate::Open) {
                        button(ui, "fix", Some(Icon::Magic), t("Fix all"), true, Msg::FixAll)
                    } else if left(Fate::Fixing) {
                        ui.text(t("Being fixed"), txt(12.0).color(INK_MUTED));
                    } else if k.has_ai() {
                        button(ui, "again", None, t("Review again"), false, Msg::Again)
                    }
                }
            }
            ui.small_button("close", Icon::Close, false, msg(Msg::Close)).tip(t("Close the review"), "");
        });
    });
}

fn card(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, p: &judge::Problem, (x, y): (f32, f32), spot: Rect, sight: Rect) {
    let id = ui.id_of("problem");
    // As high as it was in the last frame.
    let tall = ui.was_at(id).map_or(200.0, |r| r.h);
    ui.watch(id);
    let left = if x + 24.0 + CARD_W + EDGE_GAP <= sight.w { x + 24.0 } else { x - 24.0 - CARD_W };
    let left = left.min(sight.w - CARD_W - EDGE_GAP).max(EDGE_GAP);
    let top = (y - 14.0).min(sight.h - tall - EDGE_GAP).max(EDGE_GAP);
    let fate = k.fate(p.thread);
    let of = p.thread.id.clone();
    ui.col("problem", bx().w(CARD_W).bg(PANEL).border(EDGE).round(12.0).shadow(10.0, 24.0, 0.35).pad(12.0).gap(10.0).float(Float::At(sight.x - spot.x + left, sight.y - spot.y + top)), |ui| {
        ui.row("head", bx().fill_w().h(22.0).mid().gap(8.0), |ui| {
            ui.rect("dot", bx().size(8.0, 8.0).round(4.0).bg(color(p.weight)));
            ui.text(t(match p.weight { Weight::Blocking => "Blocking", Weight::Important => "Important", Weight::Minor => "Minor" }), txt(12.0).medium());
            let stands = match fate { Fate::Fixing => t("Being fixed"), Fate::Fixed => t("Corrected"), _ => "" };
            ui.text(stands, txt(12.0).color(INK_MUTED).fill());
            ui.small_button("close", Icon::Close, false, msg(Msg::Open(None))).tip(t("Close"), "Esc");
        });
        ui.text(p.thread.messages[0].text.clone(), txt(13.0).line(19.0).wrap().fill());
        if !p.fix.is_empty() {
            ui.col("fix", bx().fill_w().gap(2.0).pad_xy(10.0, 8.0).round(8.0).bg(FIELD), |ui| {
                ui.text(t("How to fix it"), txt(12.0).medium().color(INK_MUTED));
                ui.text(p.fix.clone(), txt(12.0).line(18.0).wrap().fill());
            });
        }
        if fate == Fate::Open {
            ui.row("foot", bx().fill_w().h(26.0).mid().gap(6.0), |ui| {
                ui.push();
                button(ui, "ignore", None, t("Ignore"), false, Msg::Ignore(of.clone()));
                if k.has_ai() {
                    button(ui, "yes", Some(Icon::Magic), t("Fix"), true, Msg::Fix(of))
                }
            });
        }
    });
}

impl Agents {
    /// The conversations whose agent only reviews.
    pub(super) fn reviewers(&self) -> Vec<u64> {
        self.chats.iter().filter(|c| c.judges()).map(|c| c.number).collect()
    }
}
