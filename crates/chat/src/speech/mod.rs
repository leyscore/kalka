// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The three ways services are spoken to: what is sent, and how the answer is read as it comes.
mod completions;
mod messages;
mod responses;

pub(crate) use messages::Ear as MessagesEar;

use crate::key::Fail;
use crate::{Answer, Ask, How, News, Partial, Picture, Tell, Used, base64};
use kalka_prefs::{Served, Speech};
use serde_json::{Value, json};
use kalka_here::Instant;
use std::time::Duration;

/// Between two looks at what is being written: the eye sees no more, and each is laid out and drawn.
const LOOK: Duration = Duration::from_millis(70);

/// What a service would not hear of, and is not told again.
#[derive(Clone, Copy, Default)]
pub struct Options {
    /// Nothing about how it thinks.
    pub plain: bool,
}

pub struct Called {
    pub id: String,
    pub tool: String,
    /// What was written instead, when it is no JSON.
    pub args: Result<Value, String>,
}
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum End {
    Done,
    Tools,
    /// At the longest size an answer may have. Its calls must not run: the last may be half of one.
    Cut,
    Refused,
}
/// An answer, whole.
pub struct Heard {
    /// To add to the conversation.
    pub items: Vec<Value>,
    pub calls: Vec<Called>,
    pub end: End,
    pub used: Used,
}

pub trait Listen {
    /// Reads an event; `true` after the last one.
    fn hear(&mut self, v: &Value, tell: &Tell) -> Result<bool, Fail>;
    fn end(self: Box<Self>, tell: &Tell) -> Result<Heard, Fail>;
}

/// The input of a call, while it is written.
pub struct Pen {
    pub call: String,
    pub tool: String,
    pub partial: Partial,
    last: Option<Instant>,
}
impl Pen {
    pub fn new(call: &str, tool: &str, tell: &Tell) -> Pen {
        tell.say(News::Calling { call: call.into(), tool: tool.into() });
        Pen { call: call.into(), tool: tool.into(), partial: Partial::default(), last: None }
    }
    pub fn push(&mut self, more: &str, tell: &Tell) {
        self.partial.push(more);
        if self.partial.has("html") && self.last.is_none_or(|l| l.elapsed() > LOOK) {
            self.look(tell)
        }
    }
    fn look(&mut self, tell: &Tell) {
        self.last = Some(Instant::now());
        tell.say(News::Writing { call: self.call.clone(), tool: self.tool.clone(), args: self.partial.so_far("html") })
    }
    /// The input is whole.
    pub fn done(&mut self, tell: &Tell) {
        if self.partial.has("html") {
            self.look(tell)
        }
    }
    pub fn called(&self) -> Called {
        Called { id: self.call.clone(), tool: self.tool.clone(), args: self.partial.whole().ok_or_else(|| self.partial.raw().into()) }
    }
}

/// Anthropic itself, not one who speaks as it does.
fn is_claude(s: &Served) -> bool {
    s.maker == "anthropic"
}
/// Whether it is told how much to think: a server nobody knows could refuse the whole question for it.
pub fn is_told_how_much(s: &Served) -> bool {
    match s.maker.as_str() {
        "anthropic" => messages::adapts(&s.model),
        m => matches!(m, "openai" | "openrouter" | "google"),
    }
}
pub fn sees(s: &Served) -> bool {
    s.sees || s.maker().and_then(|m| m.model(&s.model)).is_some_and(|m| m.sees)
}

pub fn ear(s: &Served) -> Box<dyn Listen> {
    match s.speech() {
        Speech::Messages => Box::new(messages::Ear::new(is_claude(s))),
        Speech::Completions => Box::<completions::Ear>::default(),
        Speech::Responses => Box::<responses::Ear>::default(),
    }
}
/// The tools, from what MCP lists.
pub fn tools(s: &Served, list: &Value) -> Value {
    let one = |t: &Value| {
        let (name, about, input) = (&t["name"], &t["description"], &t["inputSchema"]);
        match s.speech() {
            Speech::Messages => {
                let mut v = json!({ "name": name, "description": about, "input_schema": input });
                if is_claude(s) {
                    // Else a page of HTML comes all at once, when it is finished.
                    v["eager_input_streaming"] = true.into()
                }
                v
            }
            Speech::Completions => json!({ "type": "function", "function": { "name": name, "description": about, "parameters": input } }),
            Speech::Responses => json!({ "type": "function", "name": name, "description": about, "parameters": input, "strict": false }),
        }
    };
    list.as_array().into_iter().flatten().map(one).collect()
}
pub fn body(s: &Served, how: &How, tools: &Value, past: &[Value], o: Options) -> Value {
    let mut b = match s.speech() {
        Speech::Messages => messages::body(s, how, tools, past),
        Speech::Completions => completions::body(s, how, tools, past, o),
        Speech::Responses => responses::body(s, how, tools, past, o),
    };
    // Some refuse an empty list.
    if tools.as_array().is_some_and(Vec::is_empty)
        && let Some(b) = b.as_object_mut()
    {
        b.remove("tools");
    }
    b
}
pub fn beta(s: &Served) -> &'static [(&'static str, &'static str)] {
    if is_claude(s) && messages::falls_back(&s.model) { &[("anthropic-beta", "server-side-fallback-2026-07-01")] } else { &[] }
}
/// Leaves out what a service may have refused; `false` when there is nothing more to leave out.
pub fn simpler(s: &Served, o: &mut Options) -> bool {
    !is_claude(s) && s.speech() != Speech::Messages && !std::mem::replace(&mut o.plain, true)
}

fn picture(s: &Served, kind: &str, bytes: &[u8]) -> Value {
    let url = || format!("data:{kind};base64,{}", base64(bytes));
    match s.speech() {
        Speech::Messages => json!({ "type": "image", "source": { "type": "base64", "media_type": kind, "data": base64(bytes) } }),
        Speech::Completions => json!({ "type": "image_url", "image_url": { "url": url() } }),
        Speech::Responses => json!({ "type": "input_image", "image_url": url() }),
    }
}
fn words(s: &Served, text: &str) -> Value {
    json!({ "type": if s.speech() == Speech::Responses { "input_text" } else { "text" }, "text": text })
}
const BLIND: &str = "(There is a picture, which this model cannot look at.)";

pub fn user(s: &Served, a: &Ask) -> Value {
    let mut all: Vec<Value> = vec![];
    for Picture { kind, bytes } in &a.pictures {
        all.push(if sees(s) { picture(s, kind, bytes) } else { words(s, BLIND) })
    }
    if !a.around.is_empty() {
        all.push(words(s, &format!("<kalka>\n{}\n</kalka>", a.around.trim())))
    }
    if !a.text.is_empty() || all.is_empty() {
        all.push(words(s, if a.text.is_empty() { "Go on." } else { &a.text }))
    }
    json!({ "role": "user", "content": all })
}
/// Adds what tools answered to the conversation, all at once.
pub fn results(s: &Served, all: &[(String, Answer)], past: &mut Vec<Value>) {
    let blind = |a: &Answer| if a.pictures.is_empty() || sees(s) { a.text.clone() } else { format!("{}\n{BLIND}", a.text) };
    let shown = |a: &Answer| -> Vec<Value> { if sees(s) { a.pictures.iter().map(|p| picture(s, "image/jpeg", p)).collect() } else { vec![] } };
    match s.speech() {
        Speech::Messages => {
            let one = |(id, a): &(String, Answer)| {
                let mut content = vec![words(s, &blind(a))];
                content.extend(shown(a));
                json!({ "type": "tool_result", "tool_use_id": id, "content": content, "is_error": a.failed })
            };
            past.push(json!({ "role": "user", "content": all.iter().map(one).collect::<Vec<_>>() }))
        }
        Speech::Responses => past.extend(all.iter().map(|(id, a)| {
            let mut out = vec![words(s, &blind(a))];
            out.extend(shown(a));
            json!({ "type": "function_call_output", "call_id": id, "output": out })
        })),
        Speech::Completions => {
            past.extend(all.iter().map(|(id, a)| json!({ "role": "tool", "tool_call_id": id, "content": blind(a) })));
            // An answer of a tool is only words there: the pictures come after them all.
            let mut seen: Vec<Value> = all.iter().flat_map(|(_, a)| shown(a)).collect();
            if !seen.is_empty() {
                seen.insert(0, words(s, "The pictures the tools took:"));
                past.push(json!({ "role": "user", "content": seen }))
            }
        }
    }
}

/// What a service says went wrong in the middle of an answer.
fn failed(e: &Value) -> Fail {
    let said = e["message"].as_str().or(e.as_str()).unwrap_or("The service stopped its answer.").chars().take(600).collect::<String>();
    let kind = e["type"].as_str().or(e["code"].as_str()).unwrap_or("");
    if ["invalid", "authentication", "permission", "billing", "not_found", "context_length", "insufficient_quota"].iter().any(|k| kind.contains(k)) { Fail::last(said) } else { Fail::cut(said) }
}
fn number(v: &Value) -> i64 {
    v.as_i64().unwrap_or(0)
}
const CUT: &str = "The connection was cut in the middle of an answer.";
