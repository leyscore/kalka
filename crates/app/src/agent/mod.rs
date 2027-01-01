// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! AI agents in the window: what they ask is done here, between two frames, in the document they began in.
pub(crate) mod after;
pub(crate) mod brief;
pub(crate) mod along;
pub(crate) mod autos;
pub(crate) mod daily;
pub(crate) mod craft;
mod documents;
pub(crate) mod chat;
pub(crate) mod comments;
pub(crate) mod copy;
pub(crate) mod crew;
pub(crate) mod fade;
pub(crate) mod finished;
pub(crate) mod here;
mod kept;
pub(crate) use kept::{bring_talks, has_talks, talks, MOST_CHATS as MOST_KEPT, add as add_kept, read_again as read_kept_again, settle as settle_kept};
mod linked;
mod links;
pub(crate) mod live;
pub(crate) mod look;
mod changes;
pub(crate) mod minds;
mod moods;
mod past;
pub(crate) mod phone;
pub(crate) mod photos;
pub(crate) mod rights;
pub(crate) mod project;
pub(crate) mod panel;
pub(crate) mod plays;
pub(crate) mod point;
pub(crate) mod ready;
pub(crate) mod remote;
pub(crate) mod seen;
pub(crate) mod skills;
pub(crate) mod takes;
pub(crate) mod team;
mod title;
mod told;
pub(crate) mod trace;
pub(crate) mod under;

use crate::build::agents as sites;
use crate::{Kalka, Tab, draw};
use kalka_agent::{Address, Call, Choice, Desk, Server, Studio, Worker};
use kalka_canvas::{Load, Wake};
use kalka_doc::{Doc, Id, name, px};
use kalka_gfx::Rect;
use kalka_ui::Cx;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};
use kalka_here::Instant;
use std::time::Duration;

/// For agents, out of the time of one frame: the rest waits for the next.
const A_FRAME: Duration = Duration::from_millis(8);
/// While nobody touches the window, an agent that makes call after call is answered without a frame in between:
/// each would cost it the time to the screen's next one.
const BURST: Duration = Duration::from_millis(100);
/// How long its next call is waited for.
const LINGER: Duration = Duration::from_millis(12);
/// Someone who scrolls or draws leaves the window alone no longer than this between two moves.
const HANDS_OFF: Duration = Duration::from_millis(500);
/// An agent waits while the person is in the middle of a change, but not for ever.
const PATIENCE: Duration = Duration::from_secs(60);

#[derive(Default)]
pub(crate) struct State {
    server: Option<Server>,
    /// What wakes the window for them, once they may come at all.
    wake: Option<Wake>,
    /// The person wants no AI, and what there was of it was stopped.
    shut: bool,
    pub(crate) phone: phone::State,
    studio: Studio,
    fits: Vec<after::Asked>,
    /// What the server was last told of the settings.
    choice: Option<Choice>,
    sessions: HashMap<u64, Session>,
    waiting: VecDeque<(Instant, Call)>,
    /// The last look at the calls answered one.
    answered: bool,
    pub(crate) chats: Vec<chat::Chat>,
    /// Their pictures that are on the graphics card.
    drawn: Vec<kalka_ui::Picture>,
    kept: kept::State,
    past: past::State,
    /// Documents one of whose conversations was deleted since they were written.
    gone: Vec<Weak<crate::files::Files>>,
    /// Numbers the conversations, and when they were looked at.
    count: u64,
    /// Those that go with what is in the field.
    pub(crate) pictures: crate::home::pictures::Pictures,
    pub(super) seen: seen::State,
    pub(super) along: along::State,
    pub(super) fade: fade::State,
    pub(crate) finished: finished::State,
    here: here::State,
    pub(crate) live: live::State,
    autos: autos::State,
    team: team::State,
    daily: daily::State,
    documents: documents::State,
    craft: craft::State,
    point: point::State,
    look: look::State,
    project: project::State,
    pub(crate) remote: remote::State,
    skills: skills::State,
    takes: takes::State,
    minds: minds::State,
    plays: plays::State,
    /// A conversation on its way to its file.
    saving: Option<std::sync::mpsc::Receiver<Result<(), String>>>,
    /// How many times the person asked for the field to write in.
    asked: u32,
    /// The app's own folder.
    pub(crate) home: PathBuf,
}

/// An agent, and the document it works in, whatever tab the person looks at.
struct Session {
    files: Weak<crate::files::Files>,
    worker: Worker,
    /// Its last call.
    last: Instant,
    /// The app it is of.
    client: String,
}

impl State {
    /// Lets agents in, from now on or once the person wants AI.
    pub fn start(&mut self, home: &Path, wake: Wake, has_ai: bool) -> std::io::Result<()> {
        (self.home, self.wake, self.shut) = (home.into(), Some(wake), !has_ai);
        if has_ai { self.serve() } else { Ok(()) }
    }
    fn serve(&mut self) -> std::io::Result<()> {
        // No other app can reach a page.
        if kalka_here::BROWSER {
            return Ok(());
        }
        if let Some(w) = &self.wake {
            let mut server = Server::start(&self.home, w.clone())?;
            // A trial stays out of the way of the Kalka that is installed, and a test out of that of the person.
            if !kalka_ui::TRIAL
                && kalka_sys::own_folder().as_ref() == Some(&self.home)
                && let Some(at) = kalka_sys::former::note_for_agents()
                && let Err(e) = server.is_found(at)
            {
                eprintln!("Agents connected to an older Kalka will not find this one: {e}")
            }
            self.server = Some(server);
            // The new one was told nothing yet.
            self.choice = None
        }
        Ok(())
    }
    /// Changes what is in the field of a conversation, and gives it the keyboard.
    pub(crate) fn hear(&mut self, chat: u64, takes: bool, change: impl FnOnce(&mut String)) {
        if let Some(c) = self.chats.iter_mut().find(|c| c.number == chat) {
            change(&mut c.typing);
            self.asked += takes as u32
        }
    }
    /// A conversation is waiting for its agent.
    pub(crate) fn is_at_work(&self, chat: u64) -> bool {
        self.chats.iter().any(|c| c.number == chat && c.is_busy())
    }
    /// The agent of a conversation, or of another app's session, to do something in its name.
    pub(crate) fn worker_of(&mut self, chat: Option<u64>, session: Option<u64>) -> Option<&mut Worker> {
        let files = match (chat, session) {
            (Some(n), _) => self.chats.iter().find(|c| c.number == n)?.files(),
            (_, Some(n)) => self.sessions.get(&n)?.files.as_ptr(),
            _ => return None,
        };
        let taken = self.taken(files, chat, session);
        let w = match (chat, session) {
            (Some(n), _) => &mut self.chats.iter_mut().find(|c| c.number == n)?.worker,
            _ => &mut self.sessions.get_mut(&session?)?.worker,
        };
        w.taken = taken;
        Some(w)
    }
    /// The place among the tabs of the document that agent works in.
    pub(crate) fn tab_of(&self, tabs: &[Tab], chat: Option<u64>, session: Option<u64>) -> Option<usize> {
        let files = match (chat, session) {
            (Some(n), _) => self.chats.iter().find(|c| c.number == n)?.files(),
            _ => self.sessions.get(&session?)?.files.as_ptr(),
        };
        tabs.iter().position(|t| std::ptr::eq(Arc::as_ptr(&t.files), files))
    }
    /// Another app's agent works in this document from now on.
    pub(crate) fn send_to(&mut self, session: u64, t: &Tab) {
        if let Some(s) = self.sessions.get_mut(&session) {
            (s.files, s.worker) = (Arc::downgrade(&t.files), Worker::default())
        }
    }
    /// Another page of a site is in the tab that had these files: who worked there goes on with it.
    pub(crate) fn moved(&mut self, from: *const crate::files::Files, to: &Arc<crate::files::Files>) {
        let to = Arc::downgrade(to);
        for s in self.sessions.values_mut().filter(|s| std::ptr::eq(s.files.as_ptr(), from)) {
            s.files = to.clone();
            s.worker.start_over()
        }
        self.chats.iter_mut().filter(|c| std::ptr::eq(c.files(), from)).for_each(|c| c.goes_to(to.clone()));
        self.finished.leave(from)
    }
    /// Its place in the crew, for its face.
    pub(crate) fn who_of(&self, chat: Option<u64>) -> usize {
        self.chats.iter().find(|c| Some(c.number) == chat).map_or(0, |c| c.who)
    }
    pub(crate) fn studio(&mut self) -> &mut Studio {
        &mut self.studio
    }
    /// What that agent is called.
    pub(crate) fn name_of(&self, chat: Option<u64>, session: Option<u64>) -> Option<String> {
        match chat {
            Some(n) => self.chats.iter().find(|c| c.number == n).map(|c| crew::name(c.who).to_string()),
            None => self.sessions.get(&session?).map(|s| s.client.clone()),
        }
    }
    pub fn address(&self) -> Option<&Address> {
        self.server.as_ref().map(|s| &s.address)
    }
}

/// Without AI nothing of it is at work, nor can come from another app; it is back as soon as it is wanted.
fn heed(k: &mut Kalka) {
    if k.agents.shut != k.has_ai() {
        return;
    }
    k.agents.shut = !k.has_ai();
    if k.has_ai() {
        if let Err(e) = k.agents.serve() {
            k.log("Agents", "The port for agents did not open", &e.to_string(), true)
        }
        if k.agents.wake.is_some() && !kalka_here::BROWSER {
            crate::settings::look_at_programs(k)
        }
        return;
    }
    k.agents.server = None;
    k.agents.waiting.clear();
    for n in std::mem::take(&mut k.agents.sessions).into_keys() {
        finished::left(k, n)
    }
    for i in 0..k.agents.chats.len() {
        if k.agents.chats[i].is_busy() {
            chat::stop(k, i)
        }
    }
}

/// This tab closes: the answers being written in its conversations end there, and are kept.
pub(crate) fn leave(k: &mut Kalka, tab: usize) {
    let mut some = false;
    for i in 0..k.agents.chats.len() {
        if k.agents.chats[i].is_busy() && k.agents.chats[i].is_of(&k.tabs[tab]) {
            chat::leave(k, i);
            some = true
        }
    }
    if some {
        kept::follow(k)
    }
}

/// Does what agents asked since the last time.
pub(crate) fn serve(k: &mut Kalka, cx: &mut Cx) {
    if crate::cloud::no_agents() {
        return;
    }
    let start = Instant::now();
    heed(k);
    follow(k, start, cx);
    answer(k, start, start + A_FRAME, cx);
    point::follow(k);
    finished::follow(k, cx);
    phone::follow(k, cx)
}

/// The same when an agent woke the window: its next calls too, for a while.
pub(crate) fn serve_on(k: &mut Kalka, cx: &mut Cx) {
    if crate::cloud::no_agents() {
        return;
    }
    let start = Instant::now();
    serve(k, cx);
    if cx.hands_off() < HANDS_OFF {
        return;
    }
    // One that waits for something else than the window would be asked again without end.
    while k.agents.answered && k.agents.waiting.is_empty() && start.elapsed() < BURST {
        let Some(c) = k.agents.server.as_ref().and_then(|s| s.take_in(LINGER)) else { return };
        k.agents.waiting.push_back((Instant::now(), c));
        answer(k, Instant::now(), start + BURST, cx)
    }
}

fn follow(k: &mut Kalka, start: Instant, cx: &mut Cx) {
    k.agents.studio.rules = crate::parts::rules(&k.own.prefs);
    // First what is drawn while it is written: the call that ends it may come at the same time.
    chat::follow(k, start + A_FRAME, cx);
    kept::follow(k);
    past::follow(k);
    draw::follow(k);
    documents::follow(k);
    craft::follow(k);
    remote::follow(k);
    crate::voice::follow(k, cx.time(), cx.is_calm());
    live::follow(k, cx);
    look::follow(k);
    skills::follow(k);
    after::follow(k);
    title::follow(k);
    photos::follow(k);
    moods::follow(k);
    changes::follow(k);
    trace::follow(k);
    daily::follow(k, cx);
    autos::follow(k, cx);
    takes::follow(k);
    sites::follow(k, cx);
    choose(k)
}

/// Answers the calls that came, until `end`.
fn answer(k: &mut Kalka, start: Instant, end: Instant, cx: &mut Cx) {
    k.agents.answered = false;
    if let Some(s) = &k.agents.server {
        while let Some(c) = s.take() {
            k.agents.waiting.push_back((start, c))
        }
    }
    let mut later = VecDeque::new();
    // Each agent's calls stay in order.
    let mut held = HashSet::new();
    while let Some((since, c)) = k.agents.waiting.pop_front() {
        if c.is_goodbye() && !held.contains(&c.session) {
            finished::left(k, c.session);
            k.agents.sessions.remove(&c.session);
            continue;
        }
        if held.contains(&c.session) || Instant::now() > end {
            held.insert(c.session);
            later.push_back((since, c));
            continue;
        }
        if let Some(c) = one(k, since, c) {
            held.insert(c.session);
            later.push_back((since, c))
        } else {
            k.agents.answered = true
        }
    }
    if !later.is_empty() {
        cx.again_in(0.01)
    }
    k.agents.waiting = later
}

impl Kalka {
    /// Where the skills of this computer's agents are, for tests.
    #[doc(hidden)]
    pub fn skills_at(&mut self, home: PathBuf) {
        self.agents.skills.home = Some(home)
    }
    /// An agent of another app is at work here, or was.
    pub(crate) fn has_agents(&self) -> bool {
        !self.agents.sessions.is_empty()
    }
}

/// Tells the server which tools each may have, when that changed.
fn choose(k: &mut Kalka) {
    let (p, reviewers) = (&k.own.prefs, k.agents.reviewers());
    let has_site = |t: &&Tab| t.site.is_some();
    let on_sites: Vec<u64> = k.agents.chats.iter().filter(|c| k.tabs.iter().filter(has_site).any(|t| c.is_of(t))).map(|c| c.number).collect();
    let site = k.tabs.get(k.tab).as_ref().is_some_and(has_site);
    let Some(s) = &k.agents.server else { return };
    if k.agents.choice.as_ref().is_none_or(|c| c.off != p.tools_off || c.whole != p.every_tool || c.reviewers != reviewers || c.on_sites != on_sites || c.site != site) {
        let c = Choice { off: p.tools_off.clone(), whole: p.every_tool, reviewers, on_sites, site };
        s.choose(c.clone());
        k.agents.choice = Some(c)
    }
}

/// Gives the call back when it has to wait.
fn one(k: &mut Kalka, since: Instant, c: Call) -> Option<Call> {
    if c.talk.is_none()
        && let Some(tool) = c.tool().filter(|t| documents::TOOLS.contains(t)).map(String::from)
    {
        // It changes what is on screen: not under the hands of the person.
        if k.tabs.get(k.tab).is_some_and(|t| t.edit.doc.is_editing()) && since.elapsed() < PATIENCE {
            return Some(c);
        }
        let (from, args) = (documents::From { session: c.session, client: c.client.clone(), far: c.far }, c.args().clone());
        documents::of_session(k, from, &tool, &args, chat::Asker::Program(c));
        return None;
    }
    let Some(front) = k.tabs.get(k.tab) else {
        c.refuse("No document is open in Kalka. With run_tool, open_file opens one the person had before and new_document makes one.");
        return None;
    };
    let (here, name) = (Arc::downgrade(&front.files), front.name());
    if let Some(n) = c.talk {
        return of_chat(k, since, n, c);
    }
    if !k.agents.sessions.contains_key(&c.session) {
        k.log("Agents", "An agent connected", &c.client, false);
        k.agents.sessions.insert(c.session, Session { files: here.clone(), worker: Worker::default(), last: since, client: c.client.clone() });
    }
    let taken = k.agents.sessions.get(&c.session).map(|s| k.agents.taken(s.files.as_ptr(), None, Some(c.session))).unwrap_or_default();
    let s = k.agents.sessions.get_mut(&c.session)?;
    let Some(t) = k.tabs.iter_mut().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), s.files.as_ptr())) else {
        *s = Session { files: here, worker: Worker::default(), last: since, client: c.client.clone() };
        c.refuse(&format!("The document you worked in was closed. From your next call on you work in {name:?}, which is open now: look at it first."));
        return None;
    };
    if t.edit.doc.is_editing() {
        if since.elapsed() < PATIENCE {
            return Some(c);
        }
        c.refuse("The person is in the middle of a change. Nothing was done: try again later.");
        return None;
    }
    s.last = Instant::now();
    let c = match of_a_site(k, sites::Who { chat: None, session: Some(c.session) }, c) {
        Ok(c) => c,
        Err(waits) => return waits,
    };
    let s = k.agents.sessions.get_mut(&c.session)?;
    let t = k.tabs.iter_mut().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), s.files.as_ptr()))?;
    if let Some(tool) = c.tool().filter(|t| draw::TOOLS.contains(t)).map(String::from) {
        let (n, args) = (c.session, c.args().clone());
        let i = k.tabs.iter().position(|t| std::ptr::eq(Arc::as_ptr(&t.files), k.agents.sessions[&n].files.as_ptr()))?;
        draw::asked(k, i, &tool, &args, draw::By::Session(n, chat::Asker::Program(c)));
        return None;
    }
    if let Some(tool) = c.tool().filter(|t| craft::TOOLS.contains(t)).map(String::from) {
        let (args, files, n, far) = (c.args().clone(), s.files.as_ptr(), c.session, c.far);
        craft::asked(k, files, &tool, &args, draw::By::Session(n, chat::Asker::Program(c)), far);
        return None;
    }
    if c.tool() == Some(project::TOOL) {
        let (args, by, files) = (c.args().clone(), c.client.clone(), s.files.as_ptr());
        c.answer(&project::learned(k, files, &by, &args));
        return None;
    }
    if let Some(tool) = c.tool().filter(|t| comments::TOOLS.contains(t)).map(String::from) {
        let (args, files, n) = (c.args().clone(), s.files.as_ptr(), c.session);
        c.answer(&comments::tool(k, files, None, Some(n), &tool, &args));
        return None;
    }
    let (was_empty, rev) = (t.edit.doc.layers(t.edit.body()).next().is_none(), t.edit.doc.rev());
    (s.worker.taken, s.last) = (taken, Instant::now());
    c.run(t, &mut s.worker, &mut k.agents.studio);
    t.worked(&s.client, rev);
    shown(t, was_empty);
    None
}
/// What is about a site made elsewhere is done there. `Ok` gives back what is not; `Err` what has to wait, if anything.
fn of_a_site(k: &mut Kalka, who: sites::Who, c: Call) -> Result<Call, Option<Call>> {
    let Some((tool, at)) = c.tool().map(String::from).zip(k.agents.tab_of(&k.tabs, who.chat, who.session)) else { return Ok(c) };
    if !sites::is_there(k, at, &tool) {
        return Ok(c);
    }
    if sites::waits(k, at, who) {
        return Err(Some(c));
    }
    let args = c.args().clone();
    if sites::goes_on(k, at, who, &tool, &args) {
        return match sites::refuses(k, at, who, &tool, &args) {
            Some(why) => {
                c.refuse(&why);
                Err(None)
            }
            None => Ok(c),
        };
    }
    sites::call(k, at, who, &tool, &args, Box::new(move |a| c.answer(&a)));
    Err(None)
}
/// The same for a program the app started for a conversation.
fn of_chat(k: &mut Kalka, since: Instant, n: u64, c: Call) -> Option<Call> {
    let off = k.agents.chats.iter().find(|h| h.number == n).map(|h| chat::off(&h.prefs(&k.own.prefs), h.judges())).unwrap_or_default();
    if c.tool() == Some(kalka_agent::REVIEW) {
        let args = c.args().clone();
        c.answer(&look::left(k, n, &args));
        return None;
    }
    if c.tool() == Some(kalka_agent::SHARE)
        && let Some(i) = k.agents.chats.iter().position(|h| h.number == n)
    {
        let args = c.args().clone();
        c.answer(&crew::share(k, i, &args));
        return None;
    }
    let taken = k.agents.chats.iter().find(|h| h.number == n).map(|h| k.agents.taken(h.files(), Some(n), None)).unwrap_or_default();
    let State { chats, .. } = &mut k.agents;
    let (Some(h), tabs) = (chats.iter_mut().find(|h| h.number == n), &mut k.tabs) else {
        c.refuse("This conversation is over.");
        return None;
    };
    let Some(t) = tabs.iter_mut().find(|t| h.is_of(t)) else {
        c.refuse("The document was closed.");
        return None;
    };
    if c.tool() == Some(kalka_agent::ASK) {
        if off.iter().any(|o| o == kalka_agent::ASK) {
            c.refuse("Nobody is there to answer: decide yourself.");
            return None;
        }
        let args = c.args().clone();
        h.question(&args, chat::Asker::Program(c));
        return None;
    }
    if c.tool().is_some_and(|t| off.iter().any(|o| o == t)) {
        c.refuse("The person lets you look, not change.");
        return None;
    }
    if t.edit.doc.is_editing() && c.tool().is_some() {
        if since.elapsed() < PATIENCE {
            return Some(c);
        }
        c.refuse("The person is in the middle of a change. Nothing was done: try again later.");
        return None;
    }
    let c = match of_a_site(k, sites::Who { chat: Some(n), session: None }, c) {
        Ok(c) => c,
        Err(waits) => return waits,
    };
    let State { chats, studio, .. } = &mut k.agents;
    let h = chats.iter_mut().find(|h| h.number == n)?;
    let t = k.tabs.iter_mut().find(|t| h.is_of(t))?;
    if let Some(tool) = c.tool().filter(|t| draw::TOOLS.contains(t)).map(String::from) {
        let (args, h) = (c.args().clone(), k.agents.chats.iter().find(|h| h.number == n)?);
        let i = k.tabs.iter().position(|t| h.is_of(t))?;
        draw::asked(k, i, &tool, &args, draw::By::Chat(n, chat::Asker::Program(c)));
        return None;
    }
    if let Some(tool) = c.tool().filter(|t| craft::TOOLS.contains(t)).map(String::from) {
        let (args, files) = (c.args().clone(), h.files());
        craft::asked(k, files, &tool, &args, draw::By::Chat(n, chat::Asker::Program(c)), false);
        return None;
    }
    if c.tool() == Some(project::TOOL) {
        let (args, by, files) = (c.args().clone(), crew::name(h.who), h.files());
        c.answer(&project::learned(k, files, by, &args));
        return None;
    }
    if let Some(tool) = c.tool().filter(|t| comments::TOOLS.contains(t)).map(String::from) {
        let (args, files) = (c.args().clone(), h.files());
        c.answer(&comments::tool(k, files, Some(n), None, &tool, &args));
        return None;
    }
    if let Some(tool) = c.tool().filter(|t| documents::TOOLS.contains(t)).map(String::from) {
        let files = h.files();
        documents::of_chat(k, files, &tool, chat::Asker::Program(c));
        return None;
    }
    let (was_empty, rev) = (t.edit.doc.layers(t.edit.body()).next().is_none(), t.edit.doc.rev());
    h.worker.taken = taken;
    if let (Some(tool), Some(args)) = (c.tool(), c.args().as_object()) {
        h.changes.touches(t, &h.had, tool, args)
    }
    c.run(t, &mut h.worker, studio);
    t.worked(crew::name(h.who), rev);
    shown(t, was_empty);
    None
}
/// After an agent changed a document.
fn shown(t: &mut Tab, was_empty: bool) {
    t.edit.tidy();
    if was_empty && t.edit.doc.layers(t.edit.body()).next().is_some() {
        // The first thing on a page is shown whole.
        t.placed = None
    }
}

impl Desk for Tab {
    fn doc(&self) -> &Doc {
        &self.edit.doc
    }
    fn doc_mut(&mut self) -> &mut Doc {
        &mut self.edit.doc
    }
    fn page(&self) -> usize {
        self.edit.page
    }
    fn open_page(&mut self, page: usize) {
        self.show_page(page)
    }
    fn picked(&self) -> &[Id] {
        self.edit.picked()
    }
    fn pick(&mut self, ids: Vec<Id>) {
        self.edit.pick(ids)
    }
    fn rect_of(&self, id: Id) -> Option<Rect> {
        self.canvas.as_ref()?.rect_of(&self.edit.doc, id)
    }
    fn show(&mut self, ids: &[Id]) {
        // A frame written a moment ago has no place on the canvas yet, but says it.
        let d = &self.edit.doc;
        let said = |id: Id| {
            let (x, y) = d.place(id);
            let size = |n, other| px(d.style(id, n)).unwrap_or(other);
            d.is_artboard(id).then(|| Rect::new(x, y, size("width", 1440.0), size("height", 900.0)))
        };
        let all = ids.iter().filter(|i| !d.has_attr(**i, name::HIDDEN)).filter_map(|i| Desk::rect_of(self, *i).or_else(|| said(*i)));
        if let Some(r) = all.reduce(|a, b| a.around(&b)) {
            self.edit.show(r)
        }
    }
    fn load(&self) -> Load {
        let files = self.files.clone();
        Arc::new(move |f| files.data(f))
    }
    fn site(&self) -> Option<String> {
        sites::told(self, 12)
    }
}

/// Shows the chat, ready to be written in.
pub(crate) fn ask(k: &mut Kalka) {
    if crate::cloud::no_agents() {
        return;
    }
    if k.panel != Some(crate::Panel::Agent) {
        crate::rail::update(k, crate::rail::Msg::Open(crate::Panel::Agent))
    }
    k.agents.asked += 1
}
