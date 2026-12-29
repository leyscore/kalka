// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! OpenAI's older way, which most others speak: each adds something of its own.
use super::{CUT, End, Heard, Listen, Options, Pen, failed, number};
use crate::key::Fail;
use crate::{How, News, Tell, Used};
use kalka_prefs::Served;
use serde_json::{Map, Value, json};

pub fn body(s: &Served, how: &How, tools: &Value, past: &[Value], o: Options) -> Value {
    let mut messages = vec![json!({ "role": "system", "content": how.system })];
    messages.extend_from_slice(past);
    let mut b = json!({ "model": s.model, "stream": true, "messages": messages, "tools": tools });
    if s.most > 0 {
        b["max_tokens"] = s.most.into()
    }
    if o.plain {
        return b;
    }
    b["stream_options"] = json!({ "include_usage": true });
    if !how.effort.is_empty() {
        // The two highest are only Anthropic's.
        let effort = if matches!(how.effort.as_str(), "xhigh" | "max") { "high" } else { &how.effort };
        match s.maker.as_str() {
            "openrouter" => b["reasoning"] = json!({ "effort": effort }),
            "google" => b["reasoning_effort"] = effort.into(),
            _ => {}
        }
    }
    b
}

#[derive(Default)]
pub struct Ear {
    text: String,
    /// Under the name it came with: it goes back under the same.
    thought: Option<(&'static str, String)>,
    details: Vec<Value>,
    calls: Vec<(u64, Pen, Map<String, Value>)>,
    stop: String,
    used: Used,
    /// Within `<think>`, which some write among their words.
    aside: Aside,
}
#[derive(Default, PartialEq)]
enum Aside {
    #[default]
    Unknown,
    In,
    Out,
}

impl Ear {
    fn words(&mut self, more: &str, tell: &Tell) {
        const OPEN: &str = "<think>";
        const CLOSE: &str = "</think>";
        let from = self.text.len();
        self.text.push_str(more);
        match self.aside {
            Aside::Out => tell.say(News::Said(more.into())),
            Aside::Unknown => {
                let t = self.text.trim_start();
                if t.len() < OPEN.len() && OPEN.starts_with(t) {
                    return;
                }
                if let Some(rest) = t.strip_prefix(OPEN) {
                    self.aside = Aside::In;
                    if let Some((thought, said)) = rest.split_once(CLOSE) {
                        self.aside = Aside::Out;
                        tell.say(News::Thought(thought.into()));
                        if !said.trim().is_empty() {
                            tell.say(News::Said(said.trim_start().into()))
                        }
                    } else if !rest.is_empty() {
                        tell.say(News::Thought(rest.into()))
                    }
                } else {
                    self.aside = Aside::Out;
                    tell.say(News::Said(self.text.clone()))
                }
            }
            Aside::In => match self.text.find(CLOSE) {
                Some(at) => {
                    self.aside = Aside::Out;
                    let said = self.text[at + CLOSE.len()..].trim_start();
                    if at > from {
                        tell.say(News::Thought(self.text[from..at].into()))
                    }
                    if !said.is_empty() {
                        tell.say(News::Said(said.into()))
                    }
                }
                None => tell.say(News::Thought(more.into())),
            },
        }
    }
    fn call(&mut self, c: &Value, n: usize, tell: &Tell) {
        let id = c["id"].as_str().filter(|i| !i.is_empty());
        // Some give no index, and each call whole.
        let at = c["index"].as_u64().unwrap_or_else(|| match self.calls.iter().position(|k| id.is_some_and(|i| i == k.1.call)) {
            Some(i) => self.calls[i].0,
            None if id.is_none() && !self.calls.is_empty() => self.calls[self.calls.len() - 1].0,
            None => (self.calls.len() + n) as u64,
        });
        let f = &c["function"];
        let i = match self.calls.iter().position(|k| k.0 == at) {
            Some(i) => i,
            None => {
                let made = format!("call_{}", self.calls.len());
                self.calls.push((at, Pen::new(id.unwrap_or(&made), f["name"].as_str().unwrap_or(""), tell), Map::new()));
                self.calls.len() - 1
            }
        };
        let (_, pen, more) = &mut self.calls[i];
        // A signature, for some, that must come back with the call.
        for (k, v) in c.as_object().into_iter().flatten() {
            if !matches!(k.as_str(), "id" | "index" | "function" | "type") {
                more.insert(k.clone(), v.clone());
            }
        }
        match &f["arguments"] {
            Value::String(s) => pen.push(s, tell),
            Value::Object(o) => pen.push(&Value::Object(o.clone()).to_string(), tell),
            _ => {}
        }
    }
    /// What OpenRouter keeps of what was thought: pieces, to be put together again by their number.
    fn detail(&mut self, d: &Value) {
        let same = self.details.iter_mut().find(|o| o["index"] == d["index"] && o["type"] == d["type"] && !d["index"].is_null());
        let (Some(o), Some(d)) = (same, d.as_object()) else {
            self.details.push(d.clone());
            return;
        };
        for (k, v) in d {
            match (&mut o[k.as_str()], v) {
                (Value::String(a), Value::String(b)) if matches!(k.as_str(), "text" | "summary" | "data") => a.push_str(b),
                (_, Value::Null) => {}
                (a, v) => *a = v.clone(),
            }
        }
    }
}

impl Listen for Ear {
    fn hear(&mut self, v: &Value, tell: &Tell) -> Result<bool, Fail> {
        if !v["error"].is_null() {
            return Err(failed(&v["error"]));
        }
        let u = &v["usage"];
        if u.is_object() {
            self.used = Used {
                read: number(&u["prompt_tokens"]),
                cached: number(&u["prompt_tokens_details"]["cached_tokens"]).max(number(&u["prompt_cache_hit_tokens"])),
                written: number(&u["completion_tokens"]),
                cost: u["cost"].as_f64().map(|c| c as f32),
            }
        }
        let c = &v["choices"][0];
        let d = &c["delta"];
        for name in ["reasoning_content", "reasoning"] {
            if let Some(t) = d[name].as_str().filter(|t| !t.is_empty()) {
                self.thought.get_or_insert((name, String::new())).1.push_str(t);
                tell.say(News::Thought(t.into()));
                break;
            }
        }
        for r in d["reasoning_details"].as_array().into_iter().flatten() {
            self.detail(r)
        }
        if let Some(t) = d["content"].as_str().filter(|t| !t.is_empty()) {
            self.words(t, tell)
        }
        for (n, k) in d["tool_calls"].as_array().into_iter().flatten().enumerate() {
            self.call(k, n, tell)
        }
        if let Some(s) = c["finish_reason"].as_str() {
            self.stop = s.into();
            for k in &mut self.calls {
                k.1.done(tell)
            }
        }
        // What was used comes after the end: the stream is read to `[DONE]`.
        Ok(false)
    }

    fn end(self: Box<Self>, _: &Tell) -> Result<Heard, Fail> {
        let calls: Vec<_> = self.calls.iter().map(|c| c.1.called()).collect();
        let end = match self.stop.as_str() {
            "" => return Err(Fail::cut(CUT)),
            "length" => End::Cut,
            "content_filter" => End::Refused,
            "error" => return Err(Fail::cut(CUT)),
            _ if !calls.is_empty() => End::Tools,
            _ => End::Done,
        };
        let mut m = json!({ "role": "assistant", "content": if self.text.is_empty() { Value::Null } else { self.text.into() } });
        if let Some((name, t)) = self.thought {
            m[name] = t.into()
        }
        if !self.details.is_empty() {
            m["reasoning_details"] = self.details.into()
        }
        if end == End::Tools {
            let one = |(_, pen, more): &(u64, Pen, Map<String, Value>)| {
                let raw = if pen.partial.whole().is_some() && !pen.partial.raw().trim().is_empty() { pen.partial.raw() } else { "{}" };
                let mut c = json!({ "id": pen.call, "type": "function", "function": { "name": pen.tool, "arguments": raw } });
                for (k, v) in more {
                    c[k.as_str()] = v.clone()
                }
                c
            };
            m["tool_calls"] = self.calls.iter().map(one).collect()
        }
        // An answer of nothing is refused when it comes back.
        let items = if m["content"].is_null() && m["tool_calls"].is_null() { vec![] } else { vec![m] };
        Ok(Heard { items, calls, end, used: self.used })
    }
}
