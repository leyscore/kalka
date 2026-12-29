// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A conversation as a file, for the one who wants to know why an agent did what it did: what was said, each
//! tool with what it was given and what it answered, and the settings it worked with. No key is ever in it.
use super::chat::{Chat, Did, Part, Turn};
use super::crew;
use crate::bell::Tone;
use crate::words::say;
use crate::{Kalka, t};
use kalka_prefs::Kept;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::path::PathBuf;
use kalka_here::Instant;
use std::time::Duration;

/// The most kept of one answer of a tool, in letters.
const MOST: usize = 40_000;

struct Call {
    given: Value,
    said: Option<String>,
    from: Instant,
    took: Option<Duration>,
}
/// What went by since the app began. Conversations of before have their steps alone.
#[derive(Default)]
pub(super) struct Calls(HashMap<String, Call>);
impl Calls {
    /// What a tool is given, as far as it is written.
    pub fn given(&mut self, call: String, args: Value) {
        self.0.entry(call).or_insert_with(|| Call { given: Value::Null, said: None, from: Instant::now(), took: None }).given = args
    }
    /// The same for one that came whole.
    pub fn asked(&mut self, call: &str, args: &Value) {
        if !self.0.contains_key(call) {
            self.given(call.into(), args.clone())
        }
    }
    pub fn said(&mut self, call: &str, text: String) {
        let Some(c) = self.0.get_mut(call) else { return };
        let end = text.char_indices().nth(MOST).map(|c| c.0);
        c.said = Some(end.map_or(text.clone(), |e| format!("{}…", &text[..e])));
        c.took = Some(c.from.elapsed())
    }
}

fn part(calls: &Calls, p: &Part) -> Value {
    match p {
        Part::Words(w) => json!({ "words": w }),
        Part::Thought { words, .. } => json!({ "thought": words }),
        Part::Question { text, picked, .. } => json!({ "question": text, "answer": picked }),
        Part::End(w) => json!({ "end": w }),
        Part::Step(s) => {
            let mut v = json!({ "tool": s.tool, "state": match s.state { Did::Doing => "doing", Did::Done => "done", Did::Failed => "failed" } });
            if let Some(c) = calls.0.get(&s.call) {
                v["input"] = c.given.clone();
                v["output"] = json!(c.said);
                v["milliseconds"] = json!(c.took.map(|d| d.as_millis() as u64))
            }
            v
        }
    }
}
fn all(k: &Kalka, c: &Chat) -> Value {
    let p = c.prefs(&k.own.prefs);
    let turn = |t: &Turn| json!({ "asked": t.asked, "told_beside": t.beside, "pictures": t.pictured, "answer": t.parts.iter().map(|p| part(&c.calls, p)).collect::<Vec<_>>(), "milliseconds": t.took.map(|d| d.as_millis() as u64) });
    let model = k.model_of(c);
    let name = k.models().into_iter().find(|m| m.id == model).map(|m| m.name);
    let mut settings = Map::new();
    settings.insert("reasoning".into(), json!(p.effort));
    settings.insert("access".into(), p.access.write());
    settings.insert("web".into(), p.web.write());
    settings.insert("most_steps".into(), json!(p.agent_steps));
    settings.insert("most_minutes".into(), json!(p.agent_minutes));
    json!({
        "format": "kalka-chat-trace", "version": 1, "app": crate::VERSION, "saved": crate::state::now(),
        "agent": crew::name(c.who), "title": c.title(),
        "model": { "id": model, "name": name },
        "settings": settings,
        "messages": c.turns.iter().filter(|t| !t.waits).map(turn).collect::<Vec<_>>(),
    })
}

/// What a file of a conversation is called: its title, without what a system refuses.
pub(super) fn name(c: &Chat) -> String {
    let title: String = c.title().chars().map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { ' ' } else { c }).take(60).collect();
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() { crew::name(c.who).into() } else { title }
}
/// Asks where it goes.
pub(super) fn ask(k: &mut Kalka, number: u64) {
    let Some(c) = k.agents.chats.iter().find(|c| c.number == number) else { return };
    let name = format!("{} trace.json", name(c));
    k.ask_trace(number, name)
}
/// Written on a thread: a long conversation holds whole pages.
pub(crate) fn save(k: &mut Kalka, number: u64, to: PathBuf) {
    if kalka_here::BROWSER {
        return;
    }
    let Some(c) = k.agents.chats.iter().find(|c| c.number == number) else { return };
    let all = all(k, c);
    k.agents.saving = Some(k.apart(move || kalka_here::fs::write(to, serde_json::to_vec_pretty(&all).unwrap_or_default()).map_err(|e| e.to_string())))
}
pub(super) fn follow(k: &mut Kalka) {
    let Some(end) = k.agents.saving.as_ref().and_then(|s| s.try_recv().ok()) else { return };
    k.agents.saving = None;
    match end {
        Ok(()) => k.say_so(Tone::Done, t("The file is saved.").into()),
        Err(e) => k.say_so(Tone::Wrong, say("The conversation could not be saved: {0}", &[&crate::words::why(&e)])),
    }
}

impl Kalka {
    /// For tests: a dialog cannot be answered there.
    #[doc(hidden)]
    pub fn trace_to(&mut self, to: PathBuf) {
        if let Some(n) = self.agents.chats.first().map(|c| c.number) {
            save(self, n, to)
        }
    }
    #[doc(hidden)]
    pub fn talk_to(&mut self, to: PathBuf) {
        if let Some(n) = self.agents.chats.first().map(|c| c.number) {
            super::copy::save(self, n, to)
        }
    }
}
