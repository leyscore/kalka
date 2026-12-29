// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Several agents in a document: Pebble, whom the person talks to first, and those they add or Pebble calls.
//! Each has a name, a colour, a model and conversations of its own, and builds where no other does.
use super::State;
use super::chat::{self, Chat};
use crate::words::say;
use crate::{Kalka, Tab, t};
use kalka_agent::{Answer, Worker};
use kalka_doc::Id;
use kalka_ui::Ink;
use serde_json::Value;
use std::sync::RwLock;
use std::time::Duration;

/// Their names, which are also what their faces are drawn from.
const NAMES: [&str; 12] = ["Pebble", "Moss", "Clover", "Ripple", "Cedar", "Poppy", "Wisp", "Aspen", "Cove", "Thistle", "Marlow", "Dew"];
/// The one that looks at what others made. It comes when it is asked for, and is not counted with them.
pub(crate) const REVIEWER: usize = NAMES.len();
const COLORS: [Ink; 6] = [Ink::new(0xd97757, 0xc4613f), Ink::new(0x5fb37a, 0x2f8f55), Ink::new(0x6c9bf2, 0x3f73d9), Ink::new(0xb58af0, 0x8a5bd6), Ink::new(0xe0a63c, 0xb57a14), Ink::new(0xe57fa6, 0xc9507f)];
/// An agent of another app that was not heard of for so long leaves what it was building to the others.
pub(super) const RELEASE: Duration = Duration::from_secs(60);

/// The names of automatic agents, each numbered after the reviewer when it is first said. There are as many as
/// the person ever wrote, and none is forgotten while the app runs.
static OWN: RwLock<Vec<&'static str>> = RwLock::new(vec![]);

pub(crate) fn name(who: usize) -> &'static str {
    match who.checked_sub(REVIEWER) {
        None => NAMES[who],
        Some(0) => "Reviewer",
        Some(n) => OWN.read().unwrap_or_else(|e| e.into_inner()).get(n - 1).copied().unwrap_or("Agent"),
    }
}
pub(crate) fn color(who: usize) -> Ink {
    match who {
        REVIEWER => COLORS[3],
        w if w > REVIEWER => COLORS[name(w).bytes().fold(5usize, |h, b| h.wrapping_mul(31).wrapping_add(b as usize)) % COLORS.len()],
        w => COLORS[w % COLORS.len()],
    }
}
/// The automatic agent of this name.
pub(crate) fn of(name: &str) -> usize {
    let mut all = OWN.write().unwrap_or_else(|e| e.into_inner());
    let n = all.iter().position(|n| *n == name).unwrap_or_else(|| {
        all.push(String::from(name).leak());
        all.len() - 1
    });
    REVIEWER + 1 + n
}
/// The one of the app's that draws and has this name.
pub(super) fn maker(name: &str) -> Option<usize> {
    NAMES.iter().position(|n| n.eq_ignore_ascii_case(name))
}
/// A name one of those of the app has.
pub(super) fn is_ours(name: &str) -> bool {
    NAMES.iter().chain(&["Reviewer"]).any(|n| n.eq_ignore_ascii_case(name))
}

/// The agent a message begins by naming, "@Moss make it blue", and what is asked of it.
pub(super) fn named(words: &str) -> Option<(usize, &str)> {
    let (first, rest) = words.trim_start().strip_prefix('@')?.split_once(char::is_whitespace)?;
    let first = first.trim_end_matches([',', ':']).to_lowercase();
    let own = || Some(REVIEWER + 1 + OWN.read().ok()?.iter().position(|n| n.to_lowercase() == first)?);
    let who = NAMES.iter().position(|n| n.to_lowercase() == first).or_else(own)?;
    (!rest.trim().is_empty()).then(|| (who, rest.trim()))
}

impl State {
    /// The agents of a document. Pebble is always one.
    pub(super) fn crew(&self, t: &Tab) -> Vec<usize> {
        let mut all: Vec<usize> = self.chats_of(t).map(|c| c.who).chain([0]).collect();
        all.sort();
        all.dedup();
        all
    }
    /// Those that draw when they are asked to.
    pub(super) fn makers(&self, t: &Tab) -> Vec<usize> {
        self.crew(t).into_iter().filter(|w| *w < REVIEWER).collect()
    }
    pub(super) fn is_busy(&self, t: &Tab, who: usize) -> bool {
        self.chats_of(t).any(|c| c.who == who && c.is_busy())
    }
    /// The conversation with one of them that the person saw last.
    pub(super) fn last_with(&self, t: &Tab, who: usize) -> Option<&Chat> {
        self.chats_of(t).filter(|c| c.who == who).max_by_key(|c| c.looked)
    }
    /// What the others build now in a document, for the worker of a conversation or of a session.
    pub(super) fn taken(&self, files: *const crate::files::Files, chat: Option<u64>, session: Option<u64>) -> Vec<(Id, String)> {
        let of = |w: &Worker, name: &str| w.on.iter().map(|i| (*i, name.to_string())).collect::<Vec<_>>();
        let chats = self.chats.iter().filter(|c| c.is_busy() && !c.judges() && Some(c.number) != chat && std::ptr::eq(c.files(), files)).flat_map(|c| of(&c.worker, name(c.who)));
        let others = self.sessions.iter().filter(|(n, s)| Some(**n) != session && std::ptr::eq(s.files.as_ptr(), files) && s.last.elapsed() < RELEASE).flat_map(|(_, s)| of(&s.worker, "An agent of another app"));
        chats.chain(others).collect()
    }
}

/// One more agent in the document on screen, or the reason there is not.
pub(super) fn add(k: &mut Kalka, t: usize) -> Result<usize, String> {
    let (crew, most) = (k.agents.makers(&k.tabs[t]), k.own.prefs.agents_at_once.clamp(2, 6) as usize);
    if crew.len() >= most {
        return Err(say("This document has {0} agents, the most your settings allow.", &[&crew.len()]));
    }
    let who = (0..NAMES.len()).find(|w| !crew.contains(w)).unwrap_or(0);
    let i = k.agents.new_chat(&k.tabs[t], who);
    Ok(i)
}

/// Pebble shares its work: each task goes to an agent that is free, or to a new one.
pub(super) fn share(k: &mut Kalka, i: usize, args: &Value) -> Answer {
    let c = &k.agents.chats[i];
    if c.who != 0 {
        return Answer::refused("Only Pebble shares work. Do yours yourself.");
    }
    let Some(t) = k.tabs.iter().position(|t| c.is_of(t)) else { return Answer::refused("The document was closed.") };
    let tasks: Vec<String> = args["tasks"].as_array().into_iter().flatten().filter_map(|t| t.as_str().or(t["task"].as_str())).map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect();
    if tasks.is_empty() {
        return Answer::refused("tasks is missing: a list of texts.");
    }
    let shown = k.agents.chats[i].looked;
    let (mut began, mut left) = (vec![], vec![]);
    for task in tasks {
        let free = k.agents.makers(&k.tabs[t]).into_iter().find(|w| *w != 0 && !k.agents.is_busy(&k.tabs[t], *w));
        let j = match free {
            Some(w) => k.agents.new_chat(&k.tabs[t], w),
            None => match add(k, t) {
                Ok(j) => j,
                Err(_) => {
                    left.push(task);
                    continue;
                }
            },
        };
        // The person goes on looking at Pebble.
        k.agents.chats[j].looked = 0;
        began.push(name(k.agents.chats[j].who));
        chat::send(k, j, task, vec![])
    }
    k.agents.chats[i].looked = shown;
    k.agents.chats[i].shared(&began.join(", "));
    let mut said = if began.is_empty() { "No agent is free.".to_string() } else { format!("{} began. They work beside you and answer to the person, not to you: do not wait for them nor touch their frames.", began.join(", ")) };
    if !left.is_empty() {
        said.push_str(&format!(" No agent is left for these, do them yourself: {}", left.join("; ")))
    }
    Answer { failed: began.is_empty(), ..Answer::said(said) }
}

/// What an agent is told of the others with each message.
pub(super) fn around(k: &Kalka, i: usize) -> String {
    let c = &k.agents.chats[i];
    let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)) else { return String::new() };
    let mut s = String::new();
    if c.who != 0 {
        s.push_str(&format!("You are {}, one of several agents in this document. Do what you are asked and nothing beside it.\n", name(c.who)))
    }
    for o in k.agents.chats_of(tab).filter(|o| o.is_busy() && !o.judges() && o.number != c.number) {
        s.push_str(&format!("{} is working on: {}\n", name(o.who), o.title().chars().take(120).collect::<String>()))
    }
    s
}

/// One of them leaves, with its conversations.
pub(super) fn dismiss(k: &mut Kalka, who: usize) {
    let files = std::sync::Arc::downgrade(&k.tabs[k.tab].files);
    k.agents.chats.retain(|c| !(c.who == who && c.is_in(&files)));
    k.agents.gone.push(files);
    k.log("Agents", t("An agent left"), name(who), false);
    super::kept::follow(k)
}

#[test]
fn a_message_names_who_it_is_for() {
    assert_eq!(named("@moss, make it blue"), Some((1, "make it blue")));
    assert_eq!((named("@media print"), named("@Moss"), named("Moss draw")), (None, None, None))
}
