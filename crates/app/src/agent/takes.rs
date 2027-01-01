// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Versions of a request side by side, and the states of a screen. The app makes the frames at once, the agents
//! that are free share them, and a bar under them lets the person keep one, keep them all, or mix some.
use super::after::Boards;
use super::{chat, crew, here};
use crate::bell::{self, Tone};
use crate::files::Files;
use crate::words::say;
use crate::{Kalka, Tab, person, t};
use kalka_chat::Picture;
use kalka_doc::{Doc, Id, NONE, name, px};
use kalka_edit::Sight;
use kalka_notes::memory::{self, Decision, List};
use kalka_notes::takes::{self, Set, Take};
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Ink, Key, Mods, Painter, Rect, Ui, bx, txt};
use std::sync::{Arc, Weak};

/// What a new version is made for: its theme, and its word on screen.
const LOOKS: [(&str, &str); 3] = [("classic", "Classic"), ("bold", "Daring"), ("minimal", "Minimal")];
pub(super) const STATES: [(&str, &str); 4] = [("empty", "Empty"), ("loading", "Loading"), ("error", "Error"), ("long-text", "Long text")];
/// Between two versions, and between them and what the page has.
const GAP: f32 = 120.0;
const MARGIN: f32 = 200.0;
/// The first size of a version of nothing, on a wide screen and on a phone.
const WIDE: (f32, f32) = (1440.0, 1024.0);
const PHONE_H: f32 = 844.0;
const BAR_H: f32 = 42.0;
/// From the frames, from the edges, and over the tools.
const NEAR: f32 = 16.0;
const EDGE_GAP: f32 = 12.0;
const FOOT: f32 = 84.0;
const MIX_W: f32 = 300.0;

/// Frames that agents are writing.
struct Run {
    files: Weak<Files>,
    /// The body of their page.
    page: Id,
    set: Set,
    /// They are the states of a screen: there is nothing to choose.
    states: bool,
    lanes: Vec<Lane>,
}
/// What one conversation writes of them, and in which of its turns.
struct Lane {
    chat: u64,
    turn: usize,
    takes: Vec<String>,
}
/// A choice, and what the project remembers of it for as long as it is not undone.
struct Choice {
    files: Weak<Files>,
    set: String,
    decision: Decision,
    noted: bool,
    /// The document when that was looked at last.
    rev: u64,
}
/// The versions to mix, and what to take from them.
#[derive(Default)]
struct Mix {
    set: String,
    from: Vec<String>,
    wish: String,
}
#[derive(Default)]
pub(crate) struct State {
    runs: Vec<Run>,
    choices: Vec<Choice>,
    /// The version whose button the pointer is on.
    over: String,
    mix: Option<Mix>,
    /// How many versions the next message asks for, when more than one.
    count: usize,
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// How many versions the next message asks for.
    Count(usize),
    /// One state of the screen, by its place, or all of them.
    State(Option<usize>),
    Over(String, bool),
    /// The set, and the version.
    Keep(String, String),
    KeepAll(String),
    Dismiss(String),
    /// Opens what mixes the versions of a set, or closes it.
    Mix(Option<String>),
    From(String),
    Wish(String),
    Go,
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(chat::Msg::Takes(m))
}

fn is_written(d: &Doc, f: Id) -> bool {
    d.layers(f).next().is_some()
}
fn sets(t: &Tab) -> Vec<Set> {
    takes::sets(&t.edit.doc, t.edit.page)
}
/// This screen is one of the versions the person chooses from, or an agent writes it.
pub(super) fn holds(k: &Kalka, id: Id) -> bool {
    let tab = k.now();
    let is = |s: &Set| s.there(&tab.edit.doc, tab.edit.page).any(|f| f.0 == id);
    k.agents.takes.runs.iter().filter(|r| r.page == tab.edit.body() && std::ptr::eq(r.files.as_ptr(), Arc::as_ptr(&tab.files))).any(|r| is(&r.set)) || sets(tab).iter().any(is)
}
fn found(k: &Kalka, id: &str) -> Option<Set> {
    sets(k.now()).into_iter().find(|s| s.id == id)
}
fn labels<'a>(all: impl Iterator<Item = &'a Take>) -> String {
    all.map(|t| t.label.as_str()).collect::<Vec<_>>().join(", ")
}

// ---- making the frames

/// Makes a version for each plan, a theme, a letter and a label, right of what the page has: copies of `screen`, in
/// which `target` is what is meant, or empty frames that grow. It is one step, which keeps the set with the page.
fn make(k: &mut Kalka, plans: Vec<(&str, String, String)>, screen: Option<Id>, target: Id, mut set: Set, states: bool) -> Set {
    let tab = &mut k.tabs[k.tab];
    let (there, page, body) = (Boards::of(tab), tab.edit.page, tab.edit.body());
    let picked = tab.edit.picked().first().and_then(|p| tab.edit.doc.artboard_of(*p));
    let d = &mut tab.edit.doc;
    let all: Vec<(Id, Rect)> = there.boards().into_iter().filter(|b| d.parent(b.0) == Some(body)).collect();
    let rect = |id: Id| all.iter().find(|b| b.0 == id).map(|b| b.1);
    // As wide as the frame the person is at, else as the widest.
    let wide = screen.or(picked).and_then(rect).map(|r| r.w).or_else(|| all.iter().map(|b| b.1.w).reduce(f32::max)).unwrap_or(WIDE.0);
    let around = all.iter().map(|b| b.1).reduce(|a, b| a.around(&b));
    let mut x = around.map_or(0.0, |r| r.right() + MARGIN);
    let y = screen.map(|s| d.place(s).1).or(around.map(|r| r.y)).unwrap_or(0.0);
    d.begin(if states { "Make states" } else { "Make versions" });
    for (theme, letter, label) in plans {
        let (new, aim) = match screen {
            Some(s) => {
                let new = d.copy(s);
                let at = d.walk(s).position(|n| n == target).unwrap_or(0);
                (new, d.walk(new).nth(at).unwrap_or(new))
            }
            None => {
                let new = d.create("div");
                let tall = if wide < 600.0 { PHONE_H } else { WIDE.1 };
                d.set_attr(new, name::STYLE, &format!("position: relative; width: {wide}px; min-height: {tall}px; display: flex; flex-direction: column; background-color: #ffffff; overflow: hidden"));
                (new, new)
            }
        };
        d.set_attr(new, name::KALKA_NAME, &label);
        d.set_place(new, x, y);
        d.insert(new, body, NONE);
        x += wide + GAP;
        let id = d.lasting_id(new);
        set.takes.push(Take { target: if aim == new { id.clone() } else { d.lasting_id(aim) }, id, letter, theme: theme.into(), label });
    }
    if !states {
        takes::put(d, page, &set)
    }
    d.commit();
    let made: Vec<Id> = set.there(d, page).map(|t| t.0).collect();
    tab.edit.pick([]);
    kalka_agent::Desk::show(tab, &made);
    set
}
fn letter(n: usize) -> String {
    char::from(b'A' + (n % 26) as u8).to_string()
}
fn label(letter: &str, look: &'static str) -> String {
    say("Version {0} ({1})", &[&letter, &t(look)])
}

// ---- what the agents are told

fn brief(theme: &str) -> &'static str {
    match theme {
        "classic" => "Classic: the answer the person most likely has in mind, done very well. A layout people know, calm type, colour used sparingly.",
        "bold" => "Bold: the answer they did not expect. One strong idea carried through: very large type, a full field of colour, a composition off its axis. It still does its job.",
        "minimal" => "Minimal: only what the request cannot do without. Space does the work of lines and boxes; one typeface, one accent, nothing decorative.",
        "empty" => "Empty: nothing is there yet. Say in one line what will come here, and offer the first step.",
        "loading" => "Loading: the content is on its way. Quiet shapes where it will be, of its size and in its place.",
        "error" => "Error: it could not be loaded. Say what went wrong in simple words and offer a way to try again. The navigation stays.",
        "long-text" => "Long text: the longest believable names and titles, large numbers, a full list, so that it shows how the words wrap and where they are cut.",
        _ => "Mix: one new design from the parts the person names of several versions, made to belong together.",
    }
}
/// What goes with the request to one agent: the frames it writes, and those the others write meanwhile.
fn orders(set: &Set, states: bool, mine: &[String]) -> String {
    let (own, others): (Vec<&Take>, Vec<&Take>) = set.takes.iter().partition(|t| mine.contains(&t.id));
    let mut s = if states { "The app made a copy of the screen for each of its states, side by side.".to_string() } else { format!("The app made {} frames side by side, one for each version of this request. The person compares them and keeps one.", set.takes.len()) };
    s.push_str(" Yours, finished one after the other:\n");
    for t in own {
        let inside = if t.target == t.id { String::new() } else { format!(", in it only the layer {}", t.target) };
        s.push_str(&format!("- frame {} “{}”{inside}. {}\n", t.id, t.label, brief(&t.theme)))
    }
    s.push_str(if set.original.is_empty() {
        "The frames are empty and grow with what they hold: write the whole design in each, with write_html and parent_id. "
    } else {
        "The frames are copies: rework them where they are, and keep what they say. Where a layer is named, change nothing outside it. Leave the original alone. "
    });
    s.push_str(if states { "Change only what the state changes. " } else { "The versions must differ at first sight, in layout, type and colour, not in their words alone. " });
    s.push_str("Keep the names and the places of the frames, and make no other frame.");
    if !others.is_empty() {
        s.push_str(" Other agents write these now, leave them alone: ");
        s.push_str(&others.iter().map(|t| format!("{} “{}”", t.id, t.label)).collect::<Vec<_>>().join(", "))
    }
    s
}

// ---- asking

/// Whether what is sent now in this conversation is asked as versions.
pub(super) fn wanted(k: &Kalka, i: usize) -> bool {
    k.agents.takes.count > 1 && k.agents.chats[i].who < crew::REVIEWER && k.has_model()
}
/// A message of the chat, answered in as many versions as were asked for: of the screen that is selected, else of
/// nothing. The message after it is asked once.
pub(super) fn ask(k: &mut Kalka, i: usize, asked: String, pictures: Vec<Picture>, beside: String) {
    let count = std::mem::take(&mut k.agents.takes.count).min(LOOKS.len());
    let e = &k.now().edit;
    let on = e.picked().first().copied();
    versions(k, i, count, on, asked, pictures, beside)
}
fn versions(k: &mut Kalka, i: usize, count: usize, on: Option<Id>, asked: String, pictures: Vec<Picture>, beside: String) {
    let d = &mut k.tabs[k.tab].edit.doc;
    let screen = on.and_then(|p| d.artboard_of(p));
    let plans = LOOKS.iter().take(count).enumerate().map(|(n, (theme, look))| (*theme, letter(n), label(&letter(n), look))).collect();
    let mut set = Set { id: person::fresh().0, request: asked.clone(), ..Set::default() };
    if let Some(s) = screen {
        // A name for what has none is no change to undo.
        k.beside(Arc::as_ptr(&k.now().files.clone()), |d| set.original = d.lasting_id(s))
    }
    let set = make(k, plans, screen, on.unwrap_or(NONE), set, false);
    share(k, i, set, false, asked, pictures, beside)
}
/// The versions of what is selected, or the states of its screen, without a word to write.
pub(crate) fn wish(k: &mut Kalka, states: Option<std::ops::Range<usize>>) {
    let e = &k.now().edit;
    let Some((on, screen)) = e.picked().iter().find_map(|p| Some((*p, e.doc.artboard_of(*p)?))) else { return };
    let name = e.doc.layer_name(if states.is_some() { screen } else { on }).to_string();
    if !k.has_model() {
        // The panel is where one is connected.
        return super::ask(k);
    }
    let Some(i) = here::free(k) else {
        k.notice = Some(t("Every agent is at work. Ask again when one is done.").into());
        return;
    };
    let Some(states) = states else {
        return versions(k, i, LOOKS.len(), Some(on), say("Make versions of “{0}”", &[&name]), vec![], String::new());
    };
    let states = STATES.get(states).unwrap_or(&STATES);
    let asked = match states {
        [(_, one)] => say("Make this state of “{0}”: {1}", &[&name, &t(one)]),
        _ => say("Make the states of “{0}”", &[&name]),
    };
    let mut set = Set { id: person::fresh().0, request: asked.clone(), ..Set::default() };
    k.beside(Arc::as_ptr(&k.now().files.clone()), |d| set.original = d.lasting_id(screen));
    let plans = states.iter().map(|(theme, word)| (*theme, String::new(), format!("{name} ({})", t(word)))).collect();
    let set = make(k, plans, Some(screen), screen, set, true);
    share(k, i, set, true, asked, vec![], String::new())
}
/// Each frame goes to an agent that rests, or to a new one; what is left over is shared among those.
fn share(k: &mut Kalka, i: usize, set: Set, states: bool, asked: String, pictures: Vec<Picture>, beside: String) {
    let mut who = vec![i];
    while who.len() < set.takes.len() {
        let tab = &k.tabs[k.tab];
        let has = |k: &Kalka, w: usize| who.iter().any(|j: &usize| k.agents.chats[*j].who == w);
        let free = k.agents.makers(tab).into_iter().find(|w| !has(k, *w) && !k.agents.is_busy(tab, *w));
        let Some(j) = free.map(|w| k.agents.new_chat(&k.tabs[k.tab], w)).or_else(|| crew::add(k, k.tab).ok()) else { break };
        // The person goes on looking at the first.
        k.agents.chats[j].looked = 0;
        who.push(j)
    }
    super::ask(k);
    let numbers: Vec<u64> = who.iter().map(|j| k.agents.chats[*j].number).collect();
    let mine = |n: usize| set.takes.iter().skip(n).step_by(numbers.len()).map(|t| t.id.clone()).collect::<Vec<_>>();
    let lanes = numbers.iter().enumerate().map(|(n, c)| (*c, mine(n))).collect::<Vec<_>>();
    k.agents.takes.runs.push(Run { files: Arc::downgrade(&k.now().files), page: k.now().edit.body(), set: set.clone(), states, lanes: vec![] });
    for (c, mine) in lanes {
        let beside = format!("{beside}\n\n{}", orders(&set, states, &mine));
        give(k, &set.id, c, mine, chat::Turn { asked: asked.clone(), beside, pictured: pictures.len(), pictures: pictures.clone(), ..Default::default() })
    }
}
/// One agent begins with its frames, or will after what it is doing.
fn give(k: &mut Kalka, set: &str, chat: u64, takes: Vec<String>, turn: chat::Turn) {
    let Some(i) = k.agents.chats.iter().position(|c| c.number == chat) else { return };
    let lane = Lane { chat, turn: k.agents.chats[i].turns.len(), takes };
    if let Some(r) = k.agents.takes.runs.iter_mut().find(|r| r.set.id == set) {
        r.lanes.push(lane)
    }
    chat::send_turn(k, i, turn)
}
/// A conversation finished a turn. What it could not write goes to another that did better.
pub(super) fn ended(k: &mut Kalka, i: usize, failed: bool) {
    let c = &k.agents.chats[i];
    let (number, turn) = (c.number, c.turns.iter().rposition(|t| !t.waits));
    let is_it = |l: &Lane| l.chat == number && Some(l.turn) == turn;
    let Some(at) = k.agents.takes.runs.iter().position(|r| r.lanes.iter().any(is_it)) else { return };
    let r = &mut k.agents.takes.runs[at];
    let Some(l) = r.lanes.iter().position(is_it).map(|l| r.lanes.remove(l)) else { return };
    if failed && let Some(other) = r.lanes.first().map(|l| l.chat) {
        let (set, states) = (r.set.clone(), r.states);
        let names = labels(set.takes.iter().filter(|t| l.takes.contains(&t.id)));
        let beside = format!("The request: {}\n\n{}", set.request, orders(&set, states, &l.takes));
        return give(k, &set.id, other, l.takes, chat::Turn { asked: say("Next: {0}", &[&names]), beside, ..Default::default() });
    }
    if !r.lanes.is_empty() {
        return;
    }
    let r = k.agents.takes.runs.remove(at);
    if let Some(tab) = k.tabs.iter().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), r.files.as_ptr()))
        && let Some(page) = tab.edit.doc.pages().iter().position(|p| p.body == r.page)
        && !failed
    {
        let n = r.set.there(&tab.edit.doc, page).filter(|f| is_written(&tab.edit.doc, f.0)).count();
        if n > 0 {
            let words = if r.states { say("The states are ready: {0}", &[&n]) } else { say("Versions ready: {0}. Keep the one you like.", &[&n]) };
            k.say_and_keep(Tone::Agent(k.agents.chats[i].who), words)
        }
    }
}

/// Between two frames: conversations that are gone, and choices that were undone or done again.
pub(super) fn follow(k: &mut Kalka) {
    let busy: Vec<u64> = k.agents.chats.iter().filter(|c| c.is_busy()).map(|c| c.number).collect();
    let runs = &mut k.agents.takes.runs;
    runs.iter_mut().for_each(|r| r.lanes.retain(|l| busy.contains(&l.chat)));
    runs.retain(|r| !r.lanes.is_empty());
    for n in (0..k.agents.takes.choices.len()).rev() {
        let c = &k.agents.takes.choices[n];
        let files = c.files.as_ptr();
        let Some(tab) = k.tabs.iter().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), files)) else {
            k.agents.takes.choices.remove(n);
            continue;
        };
        let d = &tab.edit.doc;
        if d.rev() == c.rev || d.is_editing() {
            continue;
        }
        let waits = (0..d.pages().len()).any(|p| takes::sets(d, p).iter().any(|s| s.id == c.set));
        if waits == c.noted {
            let x = c.decision.clone();
            k.beside(files, |d| {
                if waits {
                    memory::take(d, List::Decisions, &x.id);
                } else {
                    memory::decide(d, &x)
                }
            })
        }
        let rev = k.tabs.iter().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), files)).map_or(0, |t| t.edit.doc.rev());
        let c = &mut k.agents.takes.choices[n];
        (c.noted, c.rev) = (!waits, rev)
    }
}

// ---- the choice

/// Keeps one version: the others, and the screen they are versions of, go to a page aside, so that nothing is
/// lost, and it takes the place and the name of that screen. One step.
fn keep(k: &mut Kalka, set: &Set, id: &str) {
    let tab = &mut k.tabs[k.tab];
    let (there, page, body) = (Boards::of(tab), tab.edit.page, tab.edit.body());
    let d = &mut tab.edit.doc;
    let Some((kept, take)) = set.there(d, page).find(|t| t.1.id == id).map(|(f, t)| (f, t.clone())) else { return };
    let old = d.by_kalka_id(&set.original).filter(|o| d.parent(*o) == Some(body));
    let others: Vec<(Id, String)> = set.there(d, page).filter(|t| t.0 != kept).map(|(f, t)| (f, t.label.clone())).collect();
    let mut rejected: Vec<String> = others.iter().map(|o| o.1.clone()).collect();
    let away: Vec<Id> = old.into_iter().chain(others.iter().map(|o| o.0)).collect();
    let aside = t("Set-aside versions");
    let size = |id: Id| there.rect_of_board(id).unwrap_or_default();
    d.begin("Keep version");
    if let Some(o) = old {
        let (name, (x, y)) = (d.layer_name(o).to_string(), d.place(o));
        d.set_attr(kept, name::KALKA_NAME, &name);
        d.set_place(kept, x, y);
        rejected.push(say("{0}, as it was before", &[&name]))
    }
    if !away.is_empty() {
        let to = d.pages().iter().position(|p| p.name == aside && p.body != body).unwrap_or_else(|| d.add_page(aside));
        let to = d.pages()[to].body;
        let low = d.layers(to).map(|l| size(l).bottom() + MARGIN).fold(0.0, f32::max);
        let mut x = 0.0;
        for f in away.iter().copied() {
            d.move_to(f, to, NONE);
            d.set_place(f, x, low);
            x += size(f).w + GAP
        }
    }
    takes::drop(d, page, &set.id);
    d.commit();
    tab.edit.tidy();
    tab.edit.pick([kept]);
    kalka_agent::Desk::show(tab, &[kept]);
    chose(k, set, take.label.clone(), rejected, String::new(), vec![take.id]);
    let said = if away.is_empty() { say("{0} kept.", &[&take.label]) } else { say("{0} kept. The others are on the page “{1}”.", &[&take.label, &aside]) };
    bell::done(k, said)
}
/// The frames stay where they are, all of them, or all but those nothing was written in.
fn settle(k: &mut Kalka, set: &Set, clear: bool) {
    let e = &mut k.now_mut().edit;
    let (d, page) = (&mut e.doc, e.page);
    d.begin(if clear { "Dismiss versions" } else { "Keep all versions" });
    if clear {
        for f in set.there(d, page).map(|t| t.0).filter(|f| !is_written(d, *f)).collect::<Vec<_>>() {
            d.remove(f)
        }
    }
    takes::drop(d, page, &set.id);
    d.commit();
    e.tidy()
}
/// The project remembers it, for agents not to go back on.
fn chose(k: &mut Kalka, set: &Set, chosen: String, rejected: Vec<String>, why: String, layers: Vec<String>) {
    let decision = Decision { id: person::fresh().0, title: say("Versions of “{0}”", &[&set.request]), chosen, rejected, why, layers, source: "versions".into(), by: k.my_name(), at: person::clock() };
    let files = k.now().files.clone();
    k.beside(Arc::as_ptr(&files), |d| memory::decide(d, &decision));
    let rev = k.now().edit.doc.rev();
    k.agents.takes.over.clear();
    k.agents.takes.choices.retain(|c| c.set != set.id);
    k.agents.takes.choices.push(Choice { files: Arc::downgrade(&files), set: set.id.clone(), decision, noted: true, rev })
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    if crate::cloud::no_agents() {
        return;
    }
    if let Msg::State(one) = m {
        if crate::with_ai::can(k, crate::with_ai::Wish::States) {
            wish(k, Some(one.map_or(0..STATES.len(), |i| i..i + 1)))
        }
        return;
    }
    let s = &mut k.agents.takes;
    match m {
        Msg::State(_) => {}
        Msg::Count(n) => s.count = n,
        Msg::Over(id, true) => s.over = id,
        Msg::Over(id, false) => {
            if s.over == id {
                s.over.clear()
            }
        }
        Msg::Keep(set, id) => {
            if let Some(s) = found(k, &set) {
                keep(k, &s, &id)
            }
        }
        Msg::KeepAll(set) => {
            let Some(s) = found(k, &set) else { return };
            let e = &k.now().edit;
            let there: Vec<Take> = s.there(&e.doc, e.page).map(|t| t.1.clone()).collect();
            settle(k, &s, false);
            chose(k, &s, labels(there.iter()), vec![], t("Every version kept, to go on with them.").into(), there.into_iter().map(|t| t.id).collect());
            bell::done(k, t("Every version kept.").into())
        }
        Msg::Dismiss(set) => {
            if let Some(s) = found(k, &set) {
                settle(k, &s, true)
            }
        }
        Msg::Mix(None) => s.mix = None,
        Msg::Mix(Some(set)) => {
            let Some(s) = found(k, &set) else { return };
            let e = &k.now().edit;
            let from = s.there(&e.doc, e.page).filter(|t| is_written(&e.doc, t.0)).take(2).map(|t| t.1.id.clone()).collect();
            k.agents.takes.mix = Some(Mix { set, from, wish: String::new() })
        }
        Msg::From(id) => {
            let Some(x) = &mut s.mix else { return };
            match x.from.iter().position(|f| *f == id) {
                Some(i) => _ = x.from.remove(i),
                None => x.from.push(id),
            }
        }
        Msg::Wish(w) => {
            if let Some(x) = &mut s.mix {
                x.wish = w
            }
        }
        Msg::Go => mix(k),
    }
}
/// One agent makes a version out of others, beside them.
fn mix(k: &mut Kalka) {
    let Some(x) = k.agents.takes.mix.take_if(|x| x.from.len() > 1 && !x.wish.trim().is_empty()) else { return };
    let Some(mut set) = found(k, &x.set).filter(|_| k.has_model()) else { return };
    let Some(i) = here::free(k) else {
        k.notice = Some(t("Every agent is at work. Ask again when one is done.").into());
        k.agents.takes.mix = Some(x);
        return;
    };
    let e = &k.now().edit;
    let screen = e.doc.by_kalka_id(&set.original).filter(|o| e.doc.parent(*o) == Some(e.body()));
    if screen.is_none() {
        set.original.clear()
    }
    let from: Vec<String> = set.takes.iter().filter(|t| x.from.contains(&t.id)).map(|t| format!("{} “{}”", t.id, t.label)).collect();
    let l = letter(set.takes.len());
    let made = make(k, vec![("mix", l.clone(), label(&l, "Mix"))], screen, screen.unwrap_or(NONE), set, false);
    let Some(new) = made.takes.last().cloned() else { return };
    let alone = Set { takes: vec![new.clone()], ..made.clone() };
    let beside = format!("Take from these versions, which you read first and leave as they are: {}.\n\n{}", from.join(", "), orders(&alone, false, std::slice::from_ref(&new.id)));
    let number = k.agents.chats[i].number;
    super::ask(k);
    k.agents.look(number);
    k.agents.takes.runs.push(Run { files: Arc::downgrade(&k.now().files), page: k.now().edit.body(), set: made.clone(), states: false, lanes: vec![] });
    give(k, &made.id, number, vec![new.id], chat::Turn { asked: x.wish.trim().into(), beside, ..Default::default() })
}

// ---- on screen

/// Where these frames are on the canvas.
fn around(t: &Tab, set: &Set) -> Option<Rect> {
    let d = &t.edit.doc;
    let one = |f: Id| {
        let size = |n, other| px(d.style(f, n)).unwrap_or(other);
        let (x, y) = d.place(f);
        kalka_agent::Desk::rect_of(t, f).unwrap_or_else(|| Rect::new(x, y, size("width", WIDE.0), size("min-height", WIDE.1)))
    };
    set.there(d, t.edit.page).map(|f| one(f.0)).reduce(|a, b| a.around(&b))
}
/// Under each set of the page: what is being written, or the choice.
pub(crate) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, spot: Rect) {
    let tab = k.now();
    let here = |r: &&Run| r.page == tab.edit.body() && std::ptr::eq(r.files.as_ptr(), Arc::as_ptr(&tab.files));
    let runs = || k.agents.takes.runs.iter().filter(here);
    for r in runs() {
        let of = |l: &Lane| k.agents.chats.iter().find(|c| c.number == l.chat).map(|c| c.seconds());
        bar(k, ui, &r.set, Some((r.states, r.lanes.iter().filter_map(of).max().unwrap_or(0))), spot)
    }
    if k.is_reading() {
        return;
    }
    for s in sets(tab).iter().filter(|s| !runs().any(|r| r.set.id == s.id)) {
        bar(k, ui, s, None, spot)
    }
}
fn bar(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, set: &Set, writing: Option<(bool, u64)>, spot: Rect) {
    let (tab, key) = (k.now(), ("takes", set.id.clone()));
    let sight = tab.panes.sight(spot);
    let Some(r) = around(tab, set).map(|r| tab.edit.camera.rect_to_view(r)) else { return };
    // Once their foot is out of sight, it stays over the tools for as long as they are seen.
    let low = sight.h - FOOT - BAR_H;
    if r.right() < 0.0 || r.x > sight.w || r.bottom() + NEAR < 0.0 || r.y > low {
        return;
    }
    let id = ui.id_of(key.clone());
    let w = ui.was_at(id).map_or(320.0, |r| r.w);
    ui.watch(id);
    let mid = (r.x.max(0.0) + r.right().min(sight.w)) / 2.0;
    let x = (mid - w / 2.0).min(sight.w - w - EDGE_GAP).max(EDGE_GAP);
    let y = (r.bottom() + NEAR).min(low);
    let (d, page) = (&tab.edit.doc, tab.edit.page);
    let ready: Vec<&Take> = set.there(d, page).filter(|t| is_written(d, t.0)).map(|t| t.1).collect();
    ui.row(key, bx().h(BAR_H).mid().gap(6.0).pads(12.0, 0.0, if writing.is_some() { 14.0 } else { 8.0 }, 0.0).round(12.0).bg(PANEL).border(EDGE).shadow(10.0, 24.0, 0.35).float(Float::At(sight.x - spot.x + x, sight.y - spot.y + y)), |ui| {
        if let Some((states, seconds)) = writing {
            super::panel::creature(ui, 18.0);
            ui.text(if states { t("Writing the states…").to_string() } else { say("Writing {0} versions…", &[&set.takes.len()]) }, txt(12.0).medium());
            // An agent that starts writes nothing at first: the time says that it is at it.
            if seconds > 0 {
                ui.text(super::panel::long(seconds), txt(12.0).color(INK_FAINT));
            }
            ui.again_in(1.0);
            return;
        }
        if ready.is_empty() {
            ui.text(t("Nothing was written in these versions."), txt(12.0).color(INK_MUTED));
        } else {
            ui.text(t("Keep one"), txt(12.0).color(INK_MUTED));
            for f in &ready {
                let (id, on) = (f.id.clone(), f.id.clone());
                button(ui, &f.id, &f.letter, INK, msg(Msg::Keep(set.id.clone(), id)), move |b| msg(Msg::Over(on.clone(), b)), &f.label)
            }
            ui.rect("line", bx().size(1.0, 18.0).bg(LINE));
            let quiet = |_| msg(Msg::Over(String::new(), false));
            button(ui, "all", t("Keep all"), INK, msg(Msg::KeepAll(set.id.clone())), quiet, "");
            if ready.len() > 1 && k.has_ai() {
                let open = k.agents.takes.mix.as_ref().filter(|x| x.set == set.id);
                ui.stack("mix-at", bx(), |ui| {
                    button(ui, "mix", t("Mix…"), INK, msg(Msg::Mix(open.is_none().then(|| set.id.clone()))), quiet, "");
                    if let Some(x) = open {
                        mixer(ui, x, &ready)
                    }
                });
            }
        }
        ui.small_button("close", Icon::Close, false, msg(Msg::Dismiss(set.id.clone()))).tip(t("Leave them as they are"), "");
    });
}
fn button(ui: &mut Ui<'_, crate::Msg>, key: &str, words: &str, ink: Ink, m: crate::Msg, over: impl Fn(bool) -> crate::Msg + 'static, tip: &str) {
    let b = ui.row(key, bx().h(26.0).min_w(28.0).center().pad_xy(10.0, 0.0).round(7.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.text(words, txt(12.0).medium().color(ink));
    });
    let b = b.on_click(m).on_hover(over);
    if !tip.is_empty() {
        b.tip(tip, "");
    }
}
fn mixer(ui: &mut Ui<'_, crate::Msg>, x: &Mix, ready: &[&Take]) {
    ui.popover("mixer", Float::Above(10.0), bx().w(MIX_W).pad(14.0).gap(12.0), msg(Msg::Mix(None)), |ui| {
        ui.text(t("Mix versions"), txt(13.0).medium());
        ui.row("from", bx().fill_w().gap(6.0).wrap(6.0), |ui| {
            for f in ready {
                let on = x.from.contains(&f.id);
                let b = bx().h(26.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(7.0);
                ui.row(&f.id, if on { b.bg(ACCENT.fade(0.2)) } else { b.bg(FIELD).hover(FIELD_HOVER) }, |ui| {
                    ui.text(f.label.clone(), txt(12.0).color(if on { INK } else { INK_MUTED }));
                })
                .on_click(msg(Msg::From(f.id.clone())));
            }
        });
        ui.col("wish", bx().fill_w().min_h(64.0).round(8.0).bg(FIELD).pad_xy(10.0, 8.0), |ui| {
            ui.field("words", &x.wish, Field::new(txt(13.0).line(19.0)).lines().auto().hint(t("The header of A, the cards of C")).at(bx().fill_w()))
                .on_text(|w| msg(Msg::Wish(w)))
                .on_key(Key::Enter, Mods::NONE, msg(Msg::Go));
        });
        ui.row("foot", bx().fill_w().mid(), |ui| {
            ui.push();
            let ready = x.from.len() > 1 && !x.wish.trim().is_empty();
            let b = bx().h(28.0).center().pad_xy(12.0, 0.0).round(7.0);
            ui.row("go", if ready { b.bg(ACCENT).hover(ACCENT_HOVER) } else { b.bg(PILL) }, |ui| {
                ui.text(t("Mix"), txt(12.0).medium().color(if ready { Ink::WHITE } else { INK_OFF }));
            })
            .on_click(msg(Msg::Go));
        });
    });
}
/// Over the field of the chat, once more than one version is asked for.
pub(super) fn chip(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    let n = k.agents.takes.count;
    if n < 2 {
        return;
    }
    ui.row("takes", bx().fill_w().pads(12.0, 10.0, 12.0, 0.0), |ui| {
        ui.row("chip", bx().h(24.0).mid().gap(6.0).pads(10.0, 0.0, 4.0, 0.0).round(12.0).bg(PILL), |ui| {
            ui.text(say("{0} versions", &[&n]), txt(12.0));
            ui.row("off", bx().size(16.0, 16.0).center().round(8.0).hover(FIELD_HOVER), |ui| {
                ui.icon(Icon::Close, 10.0, INK_MUTED);
            })
            .on_click(msg(Msg::Count(1)))
            .tip(t("Remove"), "");
        });
    });
}
/// How many the next message asks for, in the menu of the model.
pub(super) fn choices(k: &Kalka) -> kalka_ui::Item<crate::Msg> {
    let one = |n: usize| kalka_ui::Item::new(n.to_string(), msg(Msg::Count(n))).on(k.agents.takes.count.max(1) == n);
    kalka_ui::Item::sub(t("Versions side by side"), (1..=LOOKS.len()).map(one).collect())
}
/// Around the version whose button the pointer is on.
pub(super) fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let (s, tab) = (&k.agents.takes, k.now());
    if s.over.is_empty() {
        return;
    }
    let Some(b) = tab.edit.doc.by_kalka_id(&s.over).and_then(|f| kalka_agent::Desk::rect_of(tab, f)) else { return };
    p.outline(tab.edit.camera.rect_to_view(b).moved(r.x, r.y).grown(3.0), 2.0, ACCENT)
}
impl Kalka {
    /// The versions of the page that wait for a choice, by their names, and whether they are being written. For tests.
    pub fn versions_side_by_side(&self) -> Vec<(Vec<String>, bool)> {
        let is_written = |s: &Set| self.agents.takes.runs.iter().any(|r| r.set.id == s.id);
        sets(self.now()).iter().map(|s| (s.takes.iter().map(|t| t.label.clone()).collect(), is_written(s))).collect()
    }
}
