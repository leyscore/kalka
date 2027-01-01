// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The conversations of the person with an agent: what was said, the model that answers, and what it draws.
use crate::bell::Tone;
use crate::build::agents as sites;
use super::moods::Choice;
use super::{State, crew};
use crate::words::say;
use crate::files::Files;
use crate::{Kalka, Tab, draw, settings, t};
use kalka_agent::{ASK, Call, REVIEW, Reader, SHARE, Worker, about, changing, do_it, listed, meant};
use kalka_chat::{Answer, Ask, Hands, How, Mind, News, Picture, Talk, Used, Why};
use kalka_notes::memory::told;
use kalka_prefs::{Access, Prefs, Reply, Served, Skill};
use kalka_ui::{Cx, Ink};
use serde_json::{Map, Value};
use std::sync::mpsc::{Receiver, TryRecvError};
use std::sync::{Arc, Weak};
use kalka_here::Instant;
use std::time::Duration;

/// What is said to a model of the app's own chat, after how to design here.
const CHAT: &str = "You are in the chat of the app, beside the canvas. The person watches what you draw: say little, in their language, without a list of what you did. What is between <kalka> tags comes from the app, not from them.";

/// One thing of an answer, in the order they came.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Part {
    Words(String),
    Thought { words: String, open: Option<bool> },
    Step(Step),
    /// It asked the person: the choices with a few words on each, and what they answered.
    Question { text: String, options: Vec<Choice>, picked: Option<String> },
    /// It stopped, and why.
    End(String),
}
/// Who waits for the person's answer.
pub(crate) enum Asker {
    Key(std::sync::mpsc::Sender<Answer>),
    Program(Call),
    /// It asks for a right.
    Right(super::rights::Waits),
}
impl Asker {
    pub(crate) fn answer(self, a: Answer) {
        match self {
            Asker::Key(s) => drop(s.send(a)),
            Asker::Program(c) => c.answer(&a),
            Asker::Right(w) => w.answer(None, &mut Default::default()),
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Step {
    pub call: String,
    pub tool: String,
    /// What it is about: the name of a design, the words looked for.
    pub on: String,
    pub state: Did,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Did {
    Doing,
    Done,
    Failed,
}
#[derive(Default)]
pub(crate) struct Turn {
    pub asked: String,
    /// What the app says with it, that the person is not shown.
    pub beside: String,
    /// The notes of a review it is to fix.
    pub fixes: Vec<String>,
    /// The sites the person names in it, until they are read.
    pub links: Vec<String>,
    /// The comment it answers.
    pub answers: String,
    /// The pictures it was asked with.
    pub pictures: Vec<Picture>,
    /// How many there were: they are not kept with it.
    pub pictured: usize,
    pub parts: Vec<Part>,
    /// It waits for the answer before it.
    pub waits: bool,
    pub took: Option<Duration>,
    /// How many steps of the agent's were in the document before it and after it.
    pub steps: (usize, usize),
    /// All its steps are shown, or folded in a line; else as the settings say.
    pub open: Option<bool>,
}

/// What an agent is started with: when one of these changes, it is started again.
#[derive(Default, PartialEq)]
struct Rules {
    /// What it may not use.
    off: Vec<String>,
    every_tool: bool,
    steps: u32,
    effort: String,
    /// It brings the person's own skills.
    skills: bool,
    /// Who looks at pictures for it.
    eyes: String,
    hands: Hands,
    /// The servers it can call.
    links: Vec<kalka_prefs::Link>,
}

pub(crate) struct Chat {
    /// The agent it is with: its place in `crew`.
    pub who: usize,
    /// What the person handed over to it, for an automatic one.
    pub(super) auto: Option<Arc<kalka_prefs::Automatic>>,
    /// The model the person gave that agent, empty for the one of the settings.
    pub(super) own: String,
    /// What the person lets that agent do, when it is not what the settings say.
    pub(super) rights: Option<super::team::Rights>,
    /// What a program the app starts says it is part of.
    pub number: u64,
    /// The same from one run of the app to the next.
    pub(super) id: u64,
    /// When something was last said in it, in seconds since 1970.
    pub(super) at: i64,
    /// The document it is about.
    files: Weak<Files>,
    /// The person looked at it after those with a smaller one.
    pub(super) looked: u64,
    pub typing: String,
    /// It was asked beside the chat: how it ends, or what it asks, is said where the person looks.
    pub(super) aside: bool,
    /// The choice of its question the keyboard is on.
    pub(super) lit: Option<usize>,
    pub turns: Vec<Turn>,
    /// The tokens it took so far, read and written, and what they are worth in dollars when that is said.
    pub tokens: i64,
    pub cost: Option<f32>,
    /// Who answers, as the settings name it.
    pub model: String,
    /// That model as the settings had it when it was looked for.
    served: Option<Served>,
    talk: Option<Talk>,
    /// What it may use, as it was told when it began.
    rules: Rules,
    finding: Option<Receiver<Result<(Mind, Option<Mind>, super::linked::Found), String>>>,
    /// Its title, when a model gave it one, and the one on its way.
    pub(super) name: String,
    pub(super) naming: Option<Receiver<Option<(String, kalka_chat::Used)>>>,
    /// The one asked before is gone: the next is told what was said.
    pub(super) recall: bool,
    /// What it was last told of the project, and the skills it was told.
    project: String,
    skills: Vec<Skill>,
    /// The program's own name for it.
    pub(super) resume: Option<String>,
    /// Not written yet as it is now.
    pub(super) changed: bool,
    /// What waits for the person, and since when.
    asks: Option<(Asker, Instant)>,
    /// The sites it looks at before its model is asked.
    pub(super) reading: Option<super::links::Reading>,
    /// What the person let it do until the conversation ends.
    pub(super) given: super::rights::Given,
    /// The servers the person does not want in it, by the settings' names of them.
    pub(super) without: Vec<String>,
    /// The servers it can call.
    pub(super) linked: super::linked::Linked,
    pub worker: Worker,
    pub(super) photos: super::photos::Photos,
    pub(super) moods: super::moods::Moods,
    pub(super) changes: super::changes::Changes,
    pub(super) calls: super::trace::Calls,
    /// The frames there were before the answer, and the new ones the app has still to work on.
    pub(super) had: Vec<kalka_doc::Id>,
    pub(super) after: Option<super::after::After>,
    /// It wants a change while the person is in the middle of one.
    held: Option<News>,
    since: Option<Instant>,
    late: bool,
    /// Its messages are to be shown from the last one.
    pub at_end: std::cell::Cell<bool>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Typed(String),
    /// The person is about to write, or no longer.
    Near(bool),
    Send,
    Stop,
    New,
    /// The agents of the document: one leaves, or comes on screen.
    Team(super::team::Msg),
    Dismiss(usize),
    Meet(usize),
    Look(u64),
    /// Goes on with one begun before, whatever document it is of, or shows all of these.
    Resume(u64),
    Pasts(bool),
    Forget(u64),
    /// Writes the conversation in a file, with all its tools were given and answered.
    Trace(u64),
    /// Puts elsewhere what was said.
    Copy(super::copy::Msg),
    /// Lets the conversation use a server, or not any more.
    Use(String),
    /// Goes where a library of references is connected, or no longer speaks of it.
    Libraries,
    NoLibrary,
    /// This model answers from now on.
    Model(String),
    /// Shows or hides what it thought: the turn and the part.
    Unfold(usize, usize),
    /// Shows the steps of a turn, or folds them.
    Steps(usize, bool),
    /// Puts these words in the field.
    Start(&'static str),
    /// Asks the last thing again, that did not go well.
    Again,
    /// Answers what it asks with one of its choices.
    Pick(String),
    /// The choice the keyboard is on goes down, or up.
    Lit(i32),
    /// Takes back what the last answer changed in the document, or does it again.
    Back(bool),
    /// Shows a frame an answer changed.
    Changed(kalka_doc::Id),
    /// What is seen of what an answer changed.
    Change(super::changes::Msg),
    Connect,
    /// All that the AI used, day after day.
    Usage,
    /// The settings, on how agents work.
    Rules,
    /// How much it thinks, and how free it is, from the next message on.
    Effort(&'static str),
    Free(Access),
    /// Pictures go with the message: the person chooses some, let these go on the field, or takes one off.
    Here(super::here::Msg),
    /// The phone version of the selected screen.
    Phone,
    Finished(super::finished::Msg),
    Auto(super::autos::Msg),
    Mind(super::minds::Msg),
    Point(super::point::Msg),
    Takes(super::takes::Msg),
    Review(super::look::Msg),
    Project(super::project::Msg),
    Skill(super::skills::Msg),
    Attach,
    Let(Vec<std::path::PathBuf>),
    /// What is pasted in the field is no words.
    Paste,
    TakeOff(usize),
}

/// No two of this computer have the same: the moment it began, and its place among those of this run.
fn new_id(number: u64) -> u64 {
    let now = kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
    now.wrapping_add(number)
}
impl Chat {
    pub(super) fn new(number: u64, files: Weak<Files>, looked: u64) -> Chat {
        Chat { number, id: new_id(number), at: crate::state::now(), who: 0, auto: None, own: String::new(), rights: None, files, looked, typing: String::new(), turns: vec![], tokens: 0, cost: None, model: String::new(), served: None, talk: None, rules: Default::default(), finding: None, name: String::new(), naming: None, recall: false, project: String::new(), skills: vec![], resume: None, changed: false, asks: None, reading: None, given: Default::default(), without: vec![], linked: Default::default(), worker: Worker::default(), photos: Default::default(), moods: Default::default(), changes: Default::default(), calls: Default::default(), had: vec![], after: None, held: None, since: None, late: false, aside: false, lit: None, at_end: true.into() }
    }
    pub fn is_busy(&self) -> bool {
        self.since.is_some()
    }
    /// Its first words, unless a model named it.
    pub fn title(&self) -> &str {
        if !self.name.is_empty() {
            return &self.name;
        }
        self.turns.first().map_or("", |t| t.asked.lines().next().unwrap_or(""))
    }
    pub fn seconds(&self) -> u64 {
        let until = self.asks.as_ref().map_or_else(Instant::now, |a| a.1);
        self.since.map_or(0, |s| until.saturating_duration_since(s).as_secs())
    }
    pub(super) fn is_in(&self, files: &Weak<Files>) -> bool {
        self.files.ptr_eq(files)
    }
    pub(super) fn files(&self) -> *const Files {
        self.files.as_ptr()
    }
    /// Its last call gave work to these.
    pub(super) fn shared(&mut self, names: &str) {
        if let Some(Part::Step(s)) = self.now().and_then(|t| t.parts.iter_mut().rev().find(|p| matches!(p, Part::Step(s) if s.tool == SHARE))) {
            s.on = names.into()
        }
    }
    /// Whether its last answer can be taken back, and whether it was.
    pub(super) fn goes_back(&self) -> Option<bool> {
        let (from, to) = self.turns.last().filter(|_| !self.is_busy())?.steps;
        let steps = self.worker.steps();
        (from < to && (from..=to).contains(&steps)).then_some(steps != to)
    }
    /// It asks for a right.
    pub(super) fn asks_right(&self) -> bool {
        matches!(self.asks, Some((Asker::Right(_), _)))
    }
    /// It waits for the person to answer.
    pub fn asks(&self) -> bool {
        self.asks.is_some() || !self.is_busy() && self.turns.last().is_some_and(|t| t.parts.iter().any(|p| matches!(p, Part::Question { picked: None, .. })))
    }
    /// Since when it waits for an answer.
    pub(super) fn asks_since(&self) -> Option<Instant> {
        self.asks.as_ref().map(|a| a.1)
    }
    /// What can be answered to it by a choice.
    pub(super) fn choices(&self) -> &[Choice] {
        let last = self.turns.last().filter(|_| self.asks()).map_or(&[][..], |t| &t.parts);
        last.iter().rev().find_map(|p| if let Part::Question { options, picked: None, .. } = p { Some(options.as_slice()) } else { None }).unwrap_or_default()
    }
    /// The one the keyboard is on.
    pub(super) fn lit(&self) -> Option<usize> {
        self.lit.filter(|l| *l < self.choices().len())
    }
    /// The words of the question it waits on.
    pub(super) fn question_asked(&self) -> &str {
        let parts = self.turns.iter().rev().flat_map(|t| t.parts.iter().rev());
        parts.filter_map(|p| if let Part::Question { text, picked: None, .. } = p { Some(text.as_str()) } else { None }).next().unwrap_or("")
    }
    /// Shows what an agent asks the person.
    pub(super) fn question(&mut self, args: &Value, who: Asker) {
        let word = |v: &Value, most: usize| v.as_str().unwrap_or("").trim().chars().take(most).collect::<String>();
        let text = word(&args["question"], 600);
        if self.asks.is_some() || text.is_empty() || !self.is_busy() {
            return who.answer(Answer::refused(if text.is_empty() { "question is missing." } else { "One question at a time." }));
        }
        let mut options: Vec<Choice> = vec![];
        self.photos.clear();
        self.moods.clear();
        for o in args["options"].as_array().into_iter().flatten().take(6) {
            if let Some(one) = Choice::read(o)
                && options.iter().all(|p| p.label != one.label)
            {
                let photo = word(&o["photo"], 60);
                // Its own look says more than a photo.
                if !photo.is_empty() && one.mood.is_none() {
                    self.photos.wanted.push((options.len(), photo))
                }
                options.push(one)
            }
        }
        // Codex asks its model every few seconds if a call has ended, and each time is paid; Gemini CLI and Pi give
        // up a call after some minutes. Their turn ends instead, and what the person answers begins the next one.
        if ["codex:", "gemini:", "pi:"].iter().any(|p| self.model.starts_with(p)) {
            self.ask_now(text, options);
            return who.answer(Answer::said("The question is on their screen. End your turn now, without a word: their answer is the next message."));
        }
        self.pose(text, options, who)
    }
    fn ask_now(&mut self, text: String, options: Vec<Choice>) {
        if let Some(t) = self.now() {
            t.parts.push(Part::Question { text, options, picked: None })
        }
        self.at_end.set(true)
    }
    /// Asks the person, and `who` waits for what they answer.
    pub(super) fn pose(&mut self, text: String, options: Vec<Choice>, who: Asker) {
        self.ask_now(text, options);
        self.asks = Some((who, Instant::now()))
    }
    pub(super) fn is_asking(&self) -> bool {
        self.asks.is_some()
    }
    pub(super) fn asker(&mut self) -> Option<&mut Asker> {
        self.asks.as_mut().map(|a| &mut a.0)
    }
    /// The person answered, or will not.
    /// `more` is for the agent alone.
    pub(super) fn reply(&mut self, said: Option<String>, more: &str) {
        let Some((who, since)) = self.asks.take() else { return };
        self.photos.clear();
        // The time they took is not the agent's.
        self.since = self.since.map(|s| s + since.elapsed());
        if let Some(Part::Question { picked, .. }) = self.now().and_then(|t| t.parts.iter_mut().rev().find(|p| matches!(p, Part::Question { .. }))) {
            *picked = Some(said.clone().unwrap_or_default())
        }
        if let Asker::Right(w) = who {
            w.answer(said, &mut self.given);
            return self.at_end.set(true);
        }
        who.answer(match said {
            Some(s) => Answer::said(format!("The person answered: {s}\n{more}").trim_end().to_string()),
            None => Answer::refused("The person did not answer."),
        });
        self.at_end.set(true)
    }
    /// The turn being answered.
    pub(super) fn now(&mut self) -> Option<&mut Turn> {
        self.turns.iter_mut().rev().find(|t| !t.waits)
    }
    fn step(&mut self, call: &str) -> Option<&mut Step> {
        self.now()?.parts.iter_mut().rev().find_map(|p| match p {
            Part::Step(s) if s.call == call => Some(s),
            _ => None,
        })
    }
    /// Another page of the site it is about came in the place of the one there was.
    pub(super) fn goes_to(&mut self, files: Weak<Files>) {
        self.files = files;
        self.worker.start_over();
        (self.had, self.after) = (vec![], None);
        self.changes.begin();
        // What was done on that page is not taken back from this one.
        self.turns.iter_mut().for_each(|t| t.steps = (0, 0))
    }
    pub fn is_of(&self, t: &Tab) -> bool {
        std::ptr::eq(self.files.as_ptr(), Arc::as_ptr(&t.files))
    }
    /// Why the last answer stopped, when it did not end by itself.
    pub(super) fn why(&self) -> Option<String> {
        self.turns.last()?.parts.iter().rev().find_map(|p| if let Part::End(w) = p { Some(w.clone()) } else { None })
    }
    /// These notes are not to be fixed after all.
    pub(super) fn forget_fixes(&mut self, ids: &[String]) {
        let about = |t: &Turn| t.fixes.iter().any(|f| ids.contains(f));
        self.turns.retain(|t| !t.waits || !about(t));
        let busy = self.is_busy();
        if let Some(t) = self.now().filter(|t| busy && about(t)) {
            t.fixes.clear();
            if let Some(t) = &self.talk {
                t.stop()
            }
        }
    }
    /// What was said, for a model that was not there.
    fn told(&self) -> String {
        let mut out = String::new();
        for t in self.turns.iter().filter(|t| !t.waits).rev().skip(1) {
            let said: String = t.parts.iter().filter_map(|p| if let Part::Words(w) = p { Some(w.trim()) } else { None }).collect::<Vec<_>>().join("\n");
            let one = format!("They asked: {}\nThe answer was: {}\n", t.asked, said);
            if out.len() + one.len() > 12_000 {
                break;
            }
            out.insert_str(0, &one)
        }
        if out.is_empty() { out } else { format!("Before, in this conversation:\n{out}\n") }
    }
}

/// One agent, for the other parts of the window.
#[derive(Clone, Debug, PartialEq)]
pub struct Agent {
    /// What `Kalka::show_agent` takes.
    pub number: u64,
    pub name: &'static str,
    pub color: Ink,
    /// The first thing it was asked.
    pub title: String,
    pub busy: bool,
}

impl State {
    /// The conversation on screen for a document.
    pub fn chat_of(&self, t: &Tab) -> Option<&Chat> {
        self.chats_of(t).max_by_key(|c| c.looked)
    }
    /// Who the person writes to: Pebble, unless they chose another one of the app's.
    pub(crate) fn speaks(&self, t: &Tab) -> usize {
        self.chat_of(t).map(|c| c.who).filter(|w| *w < crew::REVIEWER).unwrap_or(0)
    }
    pub fn chats_of<'a>(&'a self, t: &Tab) -> impl Iterator<Item = &'a Chat> {
        let files = Arc::as_ptr(&t.files);
        self.chats.iter().filter(move |c| std::ptr::eq(c.files.as_ptr(), files))
    }
    pub(super) fn chat_numbered(&mut self, n: u64) -> Option<&mut Chat> {
        self.chats.iter_mut().find(|c| c.number == n)
    }
    pub(super) fn look(&mut self, number: u64) {
        self.count += 1;
        let now = self.count;
        if let Some(c) = self.chat_numbered(number) {
            c.looked = now;
            c.at_end.set(true)
        }
    }
    pub(super) fn new_chat(&mut self, t: &Tab, who: usize) -> usize {
        self.count += 1;
        let mut c = Chat::new(self.count, Arc::downgrade(&t.files), self.count);
        c.who = who;
        if let Some(o) = self.last_with(t, who) {
            c.own.clone_from(&o.own);
            c.rights = o.rights;
            c.auto.clone_from(&o.auto)
        }
        self.chats.push(c);
        self.chats.len() - 1
    }
    pub(super) fn on_screen(&mut self, t: &Tab) -> usize {
        match self.chat_of(t).map(|c| c.number) {
            Some(n) => self.chats.iter().position(|c| c.number == n).unwrap_or(0),
            None => self.new_chat(t, 0),
        }
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    if crate::cloud::no_agents() {
        return;
    }
    // These are the person's, not of a document: Home has them too.
    if let Msg::Auto(m) = m {
        return super::autos::update(k, m);
    }
    if let Msg::Mind(m) = m {
        super::minds::update(k, m);
        if !k.is_home()
            && let Some(tab) = k.tabs.get(k.tab)
        {
            let i = k.agents.on_screen(tab);
            near(k, i)
        }
        return;
    }
    let Some(tab) = k.tabs.get(k.tab) else { return };
    let i = k.agents.on_screen(tab);
    k.pop = None;
    match m {
        Msg::Typed(s) => {
            let first = k.agents.chats[i].typing.is_empty() && !s.is_empty();
            super::skills::typed(k, &s);
            k.agents.chats[i].typing = s;
            if first {
                near(k, i)
            }
        }
        Msg::Near(here) => {
            if here {
                near(k, i)
            }
        }
        Msg::Send => send_typed(k),
        Msg::Stop => {
            // The field takes the keyboard again.
            k.agents.asked += 1;
            stop(k, i)
        }
        Msg::Lit(by) => {
            let c = &mut k.agents.chats[i];
            let n = c.choices().len();
            if n > 0 {
                c.lit = Some(c.lit.map_or(if by > 0 { 0 } else { n - 1 }, |l| (l as i32 + by).rem_euclid(n as i32) as usize))
            }
        }
        Msg::New => {
            super::past::show_all(k, false);
            let c = &k.agents.chats[i];
            if !c.turns.is_empty() {
                k.agents.new_chat(&k.tabs[k.tab], c.who);
            }
        }
        Msg::Team(m) => super::team::update(k, m),
        Msg::Dismiss(who) => crew::dismiss(k, who),
        Msg::Meet(who) => {
            let n = match k.agents.last_with(&k.tabs[k.tab], who).map(|c| c.number) {
                Some(n) => n,
                None => {
                    let i = k.agents.new_chat(&k.tabs[k.tab], who);
                    k.agents.chats[i].number
                }
            };
            k.agents.look(n)
        }
        Msg::Look(n) => k.agents.look(n),
        Msg::Resume(id) => super::past::resume(k, id),
        Msg::Pasts(yes) => super::past::show_all(k, yes),
        Msg::Libraries => settings::open_at(k, settings::Page::Mcp),
        Msg::Use(id) => {
            k.pop = Some(crate::shell::Pop::Setting(super::linked::POP));
            let c = &mut k.agents.chats[i];
            match c.without.iter().position(|w| *w == id) {
                Some(n) => drop(c.without.remove(n)),
                None => c.without.push(id),
            }
            c.changed = true;
            near(k, i)
        }
        Msg::NoLibrary => k.own.prefs.set(|p| p.libraries_declined = true),
        Msg::Trace(n) => super::trace::ask(k, n),
        Msg::Copy(m) => super::copy::update(k, k.agents.chats[i].number, m, cx),
        Msg::Forget(n) => {
            if let Some(c) = k.agents.chat_numbered(n) {
                let files = c.files.clone();
                k.agents.gone.push(files);
                k.agents.chats.retain(|c| c.number != n);
                super::kept::follow(k)
            }
        }
        Msg::Model(id) => match k.agents.chats[i].who {
            0 => {
                // A phone may have given it another one.
                k.agents.chats[i].own.clear();
                k.own.prefs.set(|p| p.design_model = id)
            }
            w => {
                let files = k.agents.chats[i].files.clone();
                k.agents.chats.iter_mut().filter(|c| c.who == w && c.is_in(&files)).for_each(|c| (c.own, c.changed) = (id.clone(), true))
            }
        },
        Msg::Unfold(turn, part) => {
            if let Some(Part::Thought { open, .. }) = k.agents.chats[i].turns.get_mut(turn).and_then(|t| t.parts.get_mut(part)) {
                *open = Some(!open.unwrap_or(false))
            }
        }
        Msg::Steps(turn, open) => {
            if let Some(t) = k.agents.chats[i].turns.get_mut(turn) {
                t.open = Some(open)
            }
        }
        Msg::Start(s) => {
            k.agents.chats[i].typing = t_(s);
            super::ask(k)
        }
        Msg::Again => {
            let Some(t) = k.agents.chats[i].turns.last().filter(|t| !t.waits) else { return };
            let again = Turn { asked: t.asked.clone(), beside: t.beside.clone(), fixes: t.fixes.clone(), pictures: t.pictures.clone(), pictured: t.pictured.min(t.pictures.len()), ..Turn::default() };
            super::finished::anew(k, i);
            send_turn(k, i, again)
        }
        Msg::Pick(s) => match &k.agents.chats[i].asks {
            Some(_) => {
                k.agents.chats[i].lit = None;
                k.agents.chats[i].reply(Some(s), "")
            }
            None => {
                super::finished::anew(k, i);
                send(k, i, s, vec![])
            }
        },
        Msg::Back(to) => {
            if !k.agents.chats[i].is_busy() && !back(k, i, to) {
                k.notice = Some(t_("The document changed since. Undo goes back one step at a time."))
            }
        }
        Msg::Changed(b) => {
            let tab = &mut k.tabs[k.tab];
            if tab.edit.doc.has(b) && tab.edit.doc.is_layer(b) {
                kalka_agent::Desk::show(tab, &[b]);
                kalka_agent::Desk::pick(tab, vec![b])
            }
        }
        Msg::Change(m) => {
            k.agents.chats[i].changes.update(m);
            if let super::changes::Msg::Look(_, b) = m {
                update(k, Msg::Changed(b), cx)
            }
        }
        Msg::Connect => settings::open_at(k, settings::Page::Models),
        Msg::Usage => settings::open_at(k, settings::Page::Activity),
        Msg::Rules => settings::open_at(k, settings::Page::Agent),
        Msg::Effort(e) => {
            k.own.prefs.set(|p| p.effort = e.into());
            near(k, i)
        }
        Msg::Free(a) => {
            let c = &k.agents.chats[i];
            match c.who {
                0 => {
                    k.agents.chats[i].rights = None;
                    k.own.prefs.set(|p| p.access = a)
                }
                w => {
                    let (files, web) = (c.files.clone(), c.prefs(&k.own.prefs).web);
                    k.agents.chats.iter_mut().filter(|c| c.who == w && c.is_in(&files)).for_each(|c| (c.rights, c.changed) = (Some(super::team::Rights { access: a, web }), true))
                }
            }
            near(k, i)
        }
        Msg::Here(m) => super::here::update(k, m),
        Msg::Phone => super::under::phone(k),
        Msg::Finished(m) => super::finished::update(k, m),
        Msg::Auto(_) | Msg::Mind(_) => {}
        Msg::Point(m) => super::point::update(k, m, cx),
        Msg::Takes(m) => super::takes::update(k, m),
        Msg::Review(m) => super::look::update(k, m),
        Msg::Project(m) => super::project::update(k, m),
        Msg::Skill(m) => super::skills::update(k, m, cx),
        Msg::Attach => k.ask_pictures(),
        Msg::Let(all) => {
            let (pictures, others): (Vec<_>, Vec<_>) = all.into_iter().partition(|p| crate::home::pictures::is_one(p));
            if !others.is_empty() {
                k.notice = Some(t("Only pictures can go with a message.").into())
            }
            crate::home::attach(k, pictures)
        }
        Msg::Paste => crate::home::pictures::paste(k, cx, |all| crate::Msg::Chat(Msg::Let(all))),
        Msg::TakeOff(n) => k.agents.pictures.remove(n),
    }
    cx.again_in(0.0)
}

/// The answer of a conversation stops where it is.
pub(super) fn stop(k: &mut Kalka, i: usize) {
    let c = &mut k.agents.chats[i];
    // Those that waited go back to where they were written.
    let kept: Vec<String> = c.turns.iter().filter(|t| t.waits).map(|t| t.asked.clone()).collect();
    c.turns.retain(|t| !t.waits);
    if !kept.is_empty() {
        c.typing = kept.into_iter().chain(Some(std::mem::take(&mut c.typing)).filter(|t| !t.is_empty())).collect::<Vec<_>>().join("\n")
    }
    interrupt(k, i)
}
/// The same, and what waits is said next.
pub(super) fn interrupt(k: &mut Kalka, i: usize) {
    let c = &mut k.agents.chats[i];
    match &c.talk {
        Some(t) if c.reading.is_none() => t.stop(),
        _ => {
            c.finding = None;
            end(k, i, Some(Why::Stopped))
        }
    }
}
/// The document of this conversation closes: what was said of the answer is kept, and that it stopped there.
pub(super) fn leave(k: &mut Kalka, i: usize) {
    k.agents.chats[i].turns.retain(|t| !t.waits);
    k.agents.chats[i].finding = None;
    end(k, i, Some(Why::Stopped))
}
/// Takes back what the last answer changed in the document, or does it again. False when the document changed since.
pub(super) fn back(k: &mut Kalka, i: usize, back: bool) -> bool {
    let c = &mut k.agents.chats[i];
    let (Some((from, to)), Some(tab)) = (c.turns.last().map(|t| t.steps).filter(|_| !c.is_busy()), k.tabs.iter_mut().find(|t| c.is_of(t))) else { return false };
    if tab.edit.doc.is_editing() || !c.worker.go_to(tab, if back { from } else { to }) {
        return false;
    }
    tab.edit.tidy();
    let n = c.number;
    super::finished::forget(k, n);
    true
}

pub(super) fn send(k: &mut Kalka, i: usize, words: String, pictures: Vec<Picture>) {
    say_with(k, i, words, pictures, String::new())
}
pub(super) fn say_with(k: &mut Kalka, i: usize, words: String, pictures: Vec<Picture>, beside: String) {
    let asked = words.trim().to_string();
    if asked.is_empty() && pictures.is_empty() {
        return;
    }
    let number = k.agents.chats[i].number;
    k.agents.along.await_work(number);
    let links = super::links::named(&asked);
    send_turn(k, i, Turn { asked, beside, links, pictured: pictures.len(), pictures, ..Turn::default() })
}
/// Says something in a conversation, after what is being answered.
pub(super) fn send_turn(k: &mut Kalka, i: usize, mut turn: Turn) {
    if crate::cloud::no_agents() {
        return;
    }
    let c = &mut k.agents.chats[i];
    let waits = c.is_busy();
    if !waits {
        c.photos.clear()
    }
    turn.waits = waits;
    c.turns.push(turn);
    c.at = crate::state::now();
    c.at_end.set(true);
    if !waits {
        ask(k, i)
    }
}

/// The pictures of the field, for the model.
fn taken(k: &mut Kalka) -> Vec<Picture> {
    k.agents.pictures.take().into_iter().filter_map(|bytes| Some(Picture { kind: kind_of(&bytes)?, bytes })).collect()
}
/// Sends what is in the field of the conversation on screen.
pub(crate) fn send_typed(k: &mut Kalka) {
    if crate::cloud::no_agents() {
        return;
    }
    let Some(tab) = k.tabs.get(k.tab) else { return };
    let i = k.agents.on_screen(tab);
    let words = &k.agents.chats[i].typing;
    let answers = k.agents.chats[i].asks.is_some();
    // Those still read are waited for; an answer to a question goes without.
    let some = answers || !words.trim().is_empty() || !k.agents.pictures.is_empty() || k.agents.pictures.are_coming();
    k.agents.pictures.then_send = !answers && some && k.agents.pictures.are_coming();
    if !some || k.agents.pictures.then_send {
        return;
    }
    let c = &mut k.agents.chats[i];
    let asked = std::mem::take(&mut c.typing);
    if c.asks.is_some() {
        match asked.trim() {
            "" => {}
            a => {
                let spots = super::point::taken(k);
                k.agents.chats[i].reply(Some(a.into()), &spots)
            }
        }
        return;
    }
    // A message can name who it is for.
    let Some((who, rest)) = crew::named(&asked).filter(|n| n.0 != c.who) else {
        return send_as_is(k, i, asked);
    };
    let to = match k.agents.last_with(&k.tabs[k.tab], who).map(|c| c.number) {
        Some(n) => k.agents.chats.iter().position(|c| c.number == n).unwrap_or(i),
        // One of these begins by itself, or from its list.
        None if who > crew::REVIEWER => return send_as_is(k, i, asked),
        None if who != 0 && k.agents.makers(&k.tabs[k.tab]).len() >= k.own.prefs.agents_at_once.clamp(2, 6) as usize => {
            k.notice = Some(say("This document has {0} agents, the most your settings allow.", &[&k.agents.makers(&k.tabs[k.tab]).len()]));
            k.agents.chats[i].typing = asked;
            return;
        }
        None => k.agents.new_chat(&k.tabs[k.tab], who),
    };
    let n = k.agents.chats[to].number;
    k.agents.look(n);
    let rest = rest.to_string();
    send_as_is(k, to, rest)
}
fn send_as_is(k: &mut Kalka, i: usize, asked: String) {
    super::finished::anew(k, i);
    let (pictures, beside) = (taken(k), super::point::taken(k));
    if super::takes::wanted(k, i) && !asked.trim().is_empty() {
        return super::takes::ask(k, i, asked.trim().into(), pictures, beside);
    }
    say_with(k, i, asked, pictures, beside)
}
/// Finds who answers, and has them get ready: no model is asked yet.
pub(super) fn near(k: &mut Kalka, i: usize) {
    if crate::cloud::no_agents() {
        return;
    }
    let (wanted, rules) = (k.model_of(&k.agents.chats[i]), rules(k, i));
    let set = wanted.strip_prefix("key:").and_then(|id| k.own.prefs.served.iter().find(|s| s.id == id)).cloned();
    let c = &mut k.agents.chats[i];
    if c.is_busy() || wanted.is_empty() {
        return;
    }
    if c.model != wanted {
        // Another one takes over: it was not there before.
        c.recall = !c.turns.is_empty();
        (c.talk, c.finding, c.resume, c.model) = (None, None, None, wanted)
    }
    // Its settings changed, maybe while it was looked for: that would be the one it was.
    if c.served != set {
        c.recall |= c.talk.is_some() && !c.turns.is_empty() && c.resume.is_none();
        (c.talk, c.finding, c.served) = (None, None, set)
    }
    if c.talk.is_some() && c.rules != rules {
        // A program finds its conversation again by its name.
        c.recall = !c.turns.is_empty() && c.resume.is_none();
        c.talk = None
    }
    // The keys it holds are about to end: it goes on where it was.
    if c.linked.is_old() && c.resume.is_some() {
        c.talk = None
    }
    if c.talk.is_some() || c.finding.is_some() {
        return;
    }
    let (model, served, secrets) = (c.model.clone(), k.own.prefs.served.clone(), k.secrets.clone());
    let eyes = k.own.prefs.reading_model.clone();
    let services = if kalka_here::BROWSER || k.agents.chats[i].judges() { crate::services::Services::none(&secrets) } else { crate::services::Services::of(k.links_of(&k.agents.chats[i]), &secrets) };
    let find = move || {
        // Their keys are read while the program is looked for.
        let found = super::linked::find(services, model.starts_with("key:"), secrets.clone());
        let mind = find(&model, served.clone(), &secrets)?;
        // Without it, the model is told that there was a picture.
        let eyes = if matches!(mind, Mind::Key { .. }) && !eyes.is_empty() { find(&eyes, served, &secrets).ok() } else { None };
        Ok((mind, eyes, super::linked::wait(&found)))
    };
    k.agents.chats[i].finding = Some(k.apart(find))
}
pub(super) fn find(model: &str, served: Vec<Served>, secrets: &crate::secrets::Secrets) -> Result<Mind, String> {
    let (kind, id) = model.split_once(':').unwrap_or((model, ""));
    if kind == "key" {
        let s = served.into_iter().find(|s| s.id == id).ok_or(t("This model was removed from the settings."))?;
        // One that asks for none works where the computer keeps no keys.
        let key = match secrets.read(&s.key_name()) {
            Err(e) if s.needs_key() => return Err(e.to_string()),
            Ok(None) if s.needs_key() => return Err(t("Your computer no longer has the key of this service.").into()),
            read => read.unwrap_or_default(),
        };
        return Ok(Mind::Key { served: s, key });
    }
    let program = kalka_sys::programs::find(kind).ok_or(t("This program is no longer on your computer."))?;
    let model = id.to_string();
    Ok(match kind {
        "codex" => Mind::Codex { program, model },
        "gemini" => Mind::Gemini { program, model },
        "pi" => Mind::Pi { program, model },
        _ => Mind::Claude { program, model },
    })
}

/// Sends the last turn that does not wait.
fn ask(k: &mut Kalka, i: usize) {
    if k.chosen_model().is_empty() {
        end(k, i, Some(Why::Failed(t("To chat, connect an AI provider first.").into())));
        return;
    }
    k.agents.chats[i].since = None;
    near(k, i);
    let c = &mut k.agents.chats[i];
    (c.since, c.late, c.changed) = (Some(Instant::now()), false, true);
    let steps = c.worker.steps();
    if let Some(t) = c.now() {
        t.steps = (steps, steps)
    }
    super::after::before(k, i);
    k.agents.chats[i].changes.begin();
    super::finished::begin(k, i);
    super::links::begin(k, i);
    begin_turn(k, i)
}
/// Says it once there is someone to say it to.
fn begin_turn(k: &mut Kalka, i: usize) {
    let others = crew::around(k, i);
    let skills = k.tabs.iter().find(|t| k.agents.chats[i].is_of(t)).map(|t| super::skills::all(k, t)).unwrap_or_default();
    let c = &mut k.agents.chats[i];
    if c.talk.is_none() || c.reading.is_some() {
        return;
    }
    let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)) else { return };
    let mut around = String::new();
    if std::mem::take(&mut c.recall) {
        around = c.told();
        // Whoever takes over was told none of it.
        c.project.clear();
        c.skills.clear()
    }
    around.push_str(&others);
    around.push_str(&about(tab));
    // Told once: it stays in the conversation.
    let project = told(&tab.edit.doc);
    if project != c.project {
        around.push_str(if project.is_empty() { "\n\nThe person emptied the notes of the project: what they said no longer holds." } else { "\n\nWhat the person wrote of this project. Follow it: it wins over your own taste, and what was decided stays.\n" });
        around.push_str(&project);
        c.project = project
    }
    let asked = c.now().map(|t| t.asked.clone()).unwrap_or_default();
    around.push_str(&super::skills::told(&asked, &skills, &mut c.skills));
    let (text, pictures, beside) = c.now().map(|t| (t.asked.clone(), t.pictures.clone(), t.beside.clone())).unwrap_or_default();
    if !beside.is_empty() {
        around = format!("{around}\n\n{beside}")
    }
    if let Some(t) = &c.talk {
        t.say(Ask { text, pictures, around })
    }
}

/// What an agent may not use.
pub(super) fn off(p: &Prefs, judges: bool) -> Vec<String> {
    let mut off = p.tools_off.clone();
    if judges || p.access == Access::Look {
        off.extend(changing().map(String::from))
    }
    off
}

fn rules(k: &Kalka, i: usize) -> Rules {
    let c = &k.agents.chats[i];
    let (p, judges) = (&*c.prefs(&k.own.prefs), c.judges());
    let hands = super::rights::hands(p, k.tabs.iter().find(|t| c.is_of(t)), judges);
    Rules { off: off(p, judges), every_tool: p.every_tool, steps: p.agent_steps, effort: p.effort.clone(), skills: p.computer_skills && !judges, eyes: p.reading_model.clone(), hands, links: if judges { vec![] } else { k.links_of(c) } }
}

/// Follows every conversation: what its model said since the last time.
pub(super) fn follow(k: &mut Kalka, until: Instant, cx: &mut Cx) {
    if crate::cloud::no_agents() {
        return;
    }
    let tabs: Vec<*const Files> = k.tabs.iter().map(|t| Arc::as_ptr(&t.files)).collect();
    // A closed document takes its conversations with it.
    k.agents.chats.retain(|c| tabs.iter().any(|t| std::ptr::eq(*t, c.files.as_ptr())));
    for i in 0..k.agents.chats.len() {
        begin(k, i);
        if super::links::follow(k, i) {
            begin_turn(k, i)
        }
        while let Some(n) = {
            let c = &mut k.agents.chats[i];
            c.held.take().or_else(|| c.talk.as_ref()?.news())
        } {
            if let Some(n) = hear(k, i, n) {
                k.agents.chats[i].held = Some(n);
                cx.again_in(0.05);
                break;
            }
            if Instant::now() > until {
                cx.again_in(0.0);
                break;
            }
        }
        if k.agents.chats[i].aside {
            beside(k, i)
        }
        let most = k.own.prefs.agent_minutes as u64 * 60;
        let c = &mut k.agents.chats[i];
        if c.is_busy() {
            if most > 0 && c.asks.is_none() && c.seconds() >= most && !c.late {
                c.late = true;
                if let Some(t) = &c.talk {
                    t.stop()
                }
            }
            // Its seconds are shown.
            cx.again_in(0.5)
        }
    }
}
/// The first words, whole, and a sign when there are more.
fn in_short(w: &str, most: usize) -> String {
    let Some((end, _)) = w.char_indices().nth(most) else { return w.into() };
    let cut = w[..end].rfind(char::is_whitespace).unwrap_or(end);
    format!("{}…", w[..cut].trim_end_matches(|c: char| c.is_whitespace() || ",;:.".contains(c)))
}
/// Says what came of something asked beside the chat, unless the person went there.
fn beside(k: &mut Kalka, i: usize) {
    let c = &mut k.agents.chats[i];
    let last = c.turns.last().map(|t| t.parts.as_slice()).unwrap_or_default();
    let asks = c.asks.is_some() || matches!(last.last(), Some(Part::Question { picked: None, .. }));
    if c.is_busy() && !asks {
        return;
    }
    c.aside = false;
    let said = last.iter().rev().find_map(|p| match p {
        Part::End(w) => Some(w.as_str()),
        Part::Words(w) => w.trim().lines().next(),
        _ => None,
    });
    let said = said.map(|w| format!("{}: {}", crew::name(c.who), in_short(w, 160)));
    let (number, who, here) = (c.number, c.who, k.tabs.get(k.tab).is_some_and(|t| c.is_of(t)));
    if k.panel == Some(crate::Panel::Agent) && here {
        return;
    }
    if asks && here { k.show_agent(number) } else if let Some(w) = said { k.say_and_keep(Tone::Agent(who), w) }
}
/// The one that answers was found.
fn begin(k: &mut Kalka, i: usize) {
    let Some(f) = &k.agents.chats[i].finding else { return };
    let found = match f.try_recv() {
        Ok(f) => f,
        Err(TryRecvError::Empty) => return,
        Err(TryRecvError::Disconnected) => Err(t("The agent did not start.").into()),
    };
    let found = found.map(|(mind, eyes, f)| {
        f.lost.into_iter().for_each(|l| k.lost(l));
        for (name, why) in &f.quiet {
            k.log("Agent", &format!("{name} does not answer"), why, true)
        }
        k.agents.chats[i].linked = f.linked;
        (mind, eyes, f.services, f.tools)
    });
    let c = &k.agents.chats[i];
    let judges = c.judges();
    let rules = rules(k, i);
    let site = k.tabs.iter().find(|t| c.is_of(t)).and_then(kalka_agent::Desk::site);
    let how = |eyes, services, more: Vec<Value>| How {
        system: if judges { super::look::JOB.into() } else { format!("{}\n\n{CHAT}{}", if site.is_some() { kalka_agent::ON_A_SITE } else { kalka_agent::HOW }, super::rights::told(&rules.hands) + &super::linked::told(&c.linked)) },
        tools: listed(&rules.off, rules.every_tool, if judges { Reader::Reviewer } else { Reader::Chat }, site.is_some()).as_array().into_iter().flatten().cloned().chain(more).collect(),
        effort: rules.effort.clone(),
        steps: rules.steps,
        folder: k.agents.home.join("agent"),
        kalka: kalka_renew::program().unwrap_or_default(),
        talk: c.number,
        resume: c.resume.clone(),
        skills: rules.skills,
        eyes,
        hands: rules.hands.clone(),
        services,
    };
    let wake = k.waker();
    let begun = found.and_then(|(mind, eyes, services, tools)| Talk::start(mind, how(eyes, services, tools), wake).map_err(|e| e.to_string()));
    let c = &mut k.agents.chats[i];
    (c.finding, c.rules) = (None, rules);
    match begun {
        Ok(t) => {
            if !c.is_busy() && !kalka_here::BROWSER {
                t.warm()
            }
            c.talk = Some(t);
            if c.is_busy() {
                begin_turn(k, i)
            }
        }
        // Said when the person asks, not while they write.
        Err(why) if c.is_busy() => end(k, i, Some(Why::Failed(why))),
        Err(_) => {}
    }
}

/// Gives back what has to wait.
fn hear(k: &mut Kalka, i: usize, n: News) -> Option<News> {
    let taken = if matches!(n, News::Call { .. }) { k.agents.taken(k.agents.chats[i].files(), Some(k.agents.chats[i].number), None) } else { vec![] };
    let c = &mut k.agents.chats[i];
    if let News::May { tool, args, reply } = n {
        if c.talk.as_ref().is_none_or(Talk::is_stopping) {
            return None;
        }
        return super::rights::may(k, i, &tool, &args, reply).map(|reply| News::May { tool, args, reply });
    }
    if let News::Call { tool, .. } = &n
        && tool.starts_with("mcp__")
    {
        return linked(k, i, n);
    }
    let tab = k.tabs.iter_mut().find(|t| c.is_of(t))?;
    match n {
        News::May { .. } => {}
        News::Named(n) => c.resume = Some(n),
        News::Said(w) => {
            let t = c.now()?;
            match t.parts.last_mut() {
                Some(Part::Words(l)) => l.push_str(&w),
                _ if w.trim().is_empty() => {}
                _ => t.parts.push(Part::Words(w)),
            }
        }
        News::Thought(w) => {
            let t = c.now()?;
            match t.parts.last_mut() {
                Some(Part::Thought { words, .. }) => words.push_str(&w),
                _ if w.trim().is_empty() => {}
                _ => t.parts.push(Part::Thought { words: w, open: None }),
            }
        }
        News::Calling { call, tool } => {
            if tool != ASK && c.step(&call).is_none() {
                c.now()?.parts.push(Part::Step(Step { call, tool, on: String::new(), state: Did::Doing }))
            }
        }
        News::Writing { call, tool, args } => {
            name(c, &call, &tool, &args);
            let (was_empty, rev) = (is_empty(tab), tab.edit.doc.rev());
            c.changes.touches(tab, &c.had, &tool, &args);
            // What a site takes is known once the call is whole.
            if tab.site.is_none() && c.worker.draw(tab, &call, &tool, &args) {
                tab.worked(crew::name(c.who), rev);
                super::shown(tab, was_empty)
            }
            c.calls.given(call, args.into())
        }
        News::Call { call, tool, args, reply } => {
            if tab.edit.doc.is_editing() {
                // The person is in the middle of a change.
                return Some(News::Call { call, tool, args, reply });
            }
            c.calls.asked(&call, &args);
            let (tool, args) = meant(tool, args);
            if tool == SHARE {
                let _ = reply.send(crew::share(k, i, &args));
                return None;
            }
            if tool == REVIEW {
                let n = c.number;
                let _ = reply.send(super::look::left(k, n, &args));
                return None;
            }
            if tool == ASK {
                c.question(&args, Asker::Key(reply));
                return None;
            }
            if let Some(a) = args.as_object() {
                name(c, &call, &tool, a)
            }
            if off(&c.prefs(&k.own.prefs), c.judges()).contains(&tool) {
                let _ = reply.send(Answer::refused(format!("The person does not let you use {tool}.")));
                return None;
            }
            let (who, at) = (sites::Who { chat: Some(c.number), session: None }, k.tabs.iter().position(|t| k.agents.chats[i].is_of(t))?);
            if sites::is_there(k, at, &tool) {
                if sites::waits(k, at, who) {
                    return Some(News::Call { call, tool, args, reply });
                }
                if !sites::goes_on(k, at, who, &tool, &args) {
                    sites::call(k, at, who, &tool, &args, Box::new(move |a| drop(reply.send(a))));
                    return None;
                }
                if let Some(why) = sites::refuses(k, at, who, &tool, &args) {
                    let _ = reply.send(Answer::refused(why));
                    return None;
                }
            }
            let c = &mut k.agents.chats[i];
            let tab = k.tabs.get_mut(at)?;
            if tool == super::project::TOOL {
                let (files, by) = (c.files(), crew::name(c.who));
                let _ = reply.send(super::project::learned(k, files, by, &args));
                return None;
            }
            if super::comments::TOOLS.contains(&tool.as_str()) {
                let (files, n) = (c.files(), c.number);
                let _ = reply.send(super::comments::tool(k, files, Some(n), None, &tool, &args));
                return None;
            }
            if super::documents::TOOLS.contains(&tool.as_str()) {
                let files = c.files();
                super::documents::of_chat(k, files, &tool, Asker::Key(reply));
                return None;
            }
            if super::craft::TOOLS.contains(&tool.as_str()) {
                let (files, n) = (c.files(), c.number);
                super::craft::asked(k, files, &tool, &args, draw::By::Chat(n, Asker::Key(reply)), false);
                return None;
            }
            if draw::TOOLS.contains(&tool.as_str()) {
                let (number, at) = (c.number, k.tabs.iter().position(|t| k.agents.chats[i].is_of(t))?);
                draw::asked(k, at, &tool, &args, draw::By::Chat(number, Asker::Key(reply)));
                return None;
            }
            let (was_empty, rev) = (is_empty(tab), tab.edit.doc.rev());
            c.worker.taken = taken;
            if let Some(a) = args.as_object() {
                c.changes.touches(tab, &c.had, &tool, a)
            }
            do_it(tab, &mut c.worker, &mut k.agents.studio, &tool, &args, move |a| drop(reply.send(a)));
            tab.worked(crew::name(c.who), rev);
            super::shown(tab, was_empty)
        }
        News::Did { call, failed, text } => {
            c.calls.said(&call, text);
            // What it drew and did not end otherwise.
            c.worker.forget(tab, Some(std::slice::from_ref(&call)));
            if let Some(s) = c.step(&call) {
                s.state = if failed { Did::Failed } else { Did::Done }
            }
        }
        News::Again => {
            c.worker.forget(tab, None);
            // What came whole before stays: it goes on from the last tool that answered.
            let t = c.now()?;
            while t.parts.last().is_some_and(|p| !matches!(p, Part::Step(Step { state: Did::Done | Did::Failed, .. }))) {
                t.parts.pop();
            }
        }
        News::Forget(calls) => {
            c.worker.forget(tab, Some(&calls));
            c.now()?.parts.retain(|p| !matches!(p, Part::Step(s) if calls.contains(&s.call)))
        }
        News::Used(u) => count(k, i, u),
        News::Over(why) => end(k, i, why),
    }
    None
}
/// A tool of a server the person connected: it changes nothing here, so it goes on beside.
fn linked(k: &mut Kalka, i: usize, n: News) -> Option<News> {
    let News::Call { call, tool, args, reply } = n else { return None };
    let (to, may) = std::sync::mpsc::channel();
    if super::rights::may(k, i, &tool, &args, to).is_some() {
        // Another question is open.
        return Some(News::Call { call, tool, args, reply });
    }
    let c = &mut k.agents.chats[i];
    c.calls.asked(&call, &args);
    if let Some(a) = args.as_object() {
        name(c, &call, &tool, a)
    }
    super::linked::call(c, &tool, args, may, reply);
    None
}
fn is_empty(t: &Tab) -> bool {
    t.edit.doc.layers(t.edit.body()).next().is_none()
}
/// Notes what a step is about, as soon as it is written.
fn name(c: &mut Chat, call: &str, tool: &str, args: &Map<String, Value>) {
    let Some(s) = c.step(call) else { return };
    s.tool = tool.into();
    if s.on.is_empty() {
        let word = |k: &str| args.get(k).and_then(Value::as_str).filter(|w| !w.is_empty());
        let named = || word("html").and_then(|h| h.split_once("data-kalka-name=\"")?.1.split_once('"')).map(|n| n.0);
        s.on = word("name").or_else(named).or_else(|| word("text")).or_else(|| word("prompt")).or_else(|| word("query")).or_else(|| word("url")).or_else(|| word("command")).or_else(|| word("pattern")).or_else(|| Some(word("file_path")?.rsplit(['/', '\\']).next()?)).unwrap_or("").chars().take(60).collect()
    }
}
fn count(k: &mut Kalka, i: usize, u: Used) {
    let agent = k.agents.chats[i].model.split(':').next().unwrap_or("").to_string();
    let c = &mut k.agents.chats[i];
    c.tokens += u.read + u.written;
    c.cost = c.cost.into_iter().chain(u.cost).reduce(|a, b| a + b);
    k.own.count(Reply { at: crate::state::now(), agent, tokens: u.read + u.written, cached: u.cached, cost: u.cost.unwrap_or(-1.0) })
}
/// A turn is over: the next one that waited begins.
fn end(k: &mut Kalka, i: usize, why: Option<Why>) {
    let c = &mut k.agents.chats[i];
    // What it was in the middle of drawing stays when the person stops it: they saw it, and can undo it.
    if why != Some(Why::Stopped)
        && let Some(tab) = k.tabs.iter_mut().find(|t| c.is_of(t))
    {
        c.worker.forget(tab, None)
    }
    if let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)) {
        c.worker.leave(tab)
    }
    c.reply(None, "");
    (c.changed, c.reading, c.at) = (true, None, crate::state::now());
    let steps = c.worker.steps();
    let (took, late) = (c.since.take().map(|s| s.elapsed()), c.late);
    let Some(t) = c.now() else { return };
    t.took = took;
    t.steps.1 = steps;
    for p in &mut t.parts {
        if let Part::Step(s) = p
            && s.state == Did::Doing
        {
            s.state = Did::Failed
        }
    }
    let drew = t.steps.0 < t.steps.1;
    let (fixes, answers) = (std::mem::take(&mut t.fixes), std::mem::take(&mut t.answers));
    let words = t.parts.iter().rev().find_map(|p| if let Part::Words(w) = p { Some(w.clone()) } else { None });
    let (bad, whole) = (matches!(why, Some(Why::Failed(_))), why.is_none());
    let said = match why {
        None => None,
        Some(Why::Stopped) if late => Some(t_("It reached the time limit of the settings.")),
        Some(Why::Stopped) => Some(t_("Stopped")),
        Some(Why::Steps) => Some(t_("It reached the number of steps allowed for one message.")),
        Some(Why::Refused) => Some(t_("The model declined to answer this.")),
        Some(Why::Failed(w)) => Some(crate::words::why(&w)),
    };
    let stopped = said.clone();
    t.parts.extend(said.map(Part::End));
    if bad {
        // One that failed is started again the next time.
        (c.talk, c.recall, c.resume) = (None, true, None)
    }
    if !fixes.is_empty() {
        let files = c.files.as_ptr();
        super::look::settle(k, files, fixes, whole && drew)
    }
    super::daily::ended(k, i, words.as_deref(), stopped);
    if !answers.is_empty() {
        super::comments::settle(k, i, &answers, &words.unwrap_or_default(), whole)
    }
    super::changes::ended(k, i);
    super::finished::ended(k, i);
    super::takes::ended(k, i, bad);
    if whole {
        super::after::ended(k, i);
        super::title::begin(k, i)
    }
    let c = &mut k.agents.chats[i];
    if let Some(w) = c.turns.iter_mut().find(|t| t.waits) {
        w.waits = false;
        ask(k, i)
    }
}
/// The kinds of pictures models read.
pub(super) fn kind_of(b: &[u8]) -> Option<&'static str> {
    match b {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}
fn t_(s: &'static str) -> String {
    t(s).into()
}

impl Kalka {
    /// Shows the chat of the document on screen and says this there, as if the person wrote it. A file that
    /// is no picture is left out.
    pub fn ask_agent(&mut self, words: String, pictures: Vec<Vec<u8>>) {
        let Some(tab) = self.tabs.get(self.tab) else { return };
        let i = self.agents.on_screen(tab);
        super::ask(self);
        let pictures = pictures.into_iter().filter_map(|bytes| Some(Picture { kind: kind_of(&bytes)?, bytes })).collect();
        send(self, i, words, pictures)
    }
    /// Where the pointers of the agents at work are on the canvas.
    pub fn agent_pointers(&self) -> Vec<(f32, f32)> {
        self.agents.seen.all()
    }
    /// How many pictures wait in the field of the chat.
    pub fn pictures_of_chat(&self) -> usize {
        self.agents.pictures.len()
    }
    /// Shows the chat with these words in its field, for the person to go on with. What they had begun
    /// to write stays above.
    pub fn write_to_agent(&mut self, words: &str) {
        let Some(tab) = self.tabs.get(self.tab) else { return };
        let i = self.agents.on_screen(tab);
        super::ask(self);
        let typing = &mut self.agents.chats[i].typing;
        if !typing.is_empty() && !words.is_empty() {
            typing.push('\n')
        }
        typing.push_str(words)
    }
    /// The conversation on screen, begun if there is none.
    pub(crate) fn chat_to_write_in(&mut self) -> Option<u64> {
        let i = self.agents.on_screen(self.tabs.get(self.tab)?);
        Some(self.agents.chats[i].number)
    }
    /// What is written in the field of the chat, for tests.
    pub fn typed_to_agent(&self) -> String {
        self.tabs.get(self.tab).and_then(|t| self.agents.chat_of(t)).map_or(String::new(), |c| c.typing.clone())
    }
    /// How many pictures wait in the field of the chat, for tests.
    pub fn pictures_to_send(&self) -> usize {
        self.agents.pictures.len()
    }
    /// The agents of the document on screen that were asked something, the last one looked at first.
    pub fn agents(&self) -> Vec<Agent> {
        let mut all: Vec<&Chat> = self.tabs.get(self.tab).into_iter().flat_map(|t| self.agents.chats_of(t)).filter(|c| !c.turns.is_empty()).collect();
        all.sort_by_key(|c| std::cmp::Reverse(c.looked));
        all.into_iter().map(|c| Agent { number: c.number, name: crew::name(c.who), color: crew::color(c.who), title: c.title().into(), busy: c.is_busy() }).collect()
    }
    /// Shows the conversation with one of them.
    pub fn show_agent(&mut self, number: u64) {
        super::ask(self);
        self.agents.look(number)
    }
    /// The model of a conversation.
    pub(crate) fn model_of(&self, c: &Chat) -> String {
        let all = self.models();
        let team = match c.who {
            0 => "",
            crew::REVIEWER => self.own.prefs.review_model.as_str(),
            w if w > crew::REVIEWER => "",
            _ => self.own.prefs.team_model.as_str(),
        };
        [c.own.as_str(), team].into_iter().find(|w| all.iter().any(|m| m.id == **w)).map_or_else(|| self.chosen_model(), String::from)
    }
    /// Who answers in the chat, as the settings name it; empty when nobody can.
    pub(crate) fn chosen_model(&self) -> String {
        let all = self.models();
        let want = &self.own.prefs.design_model;
        all.iter().find(|m| m.id == *want).or(all.first()).map(|m| m.id.clone()).unwrap_or_default()
    }
}
