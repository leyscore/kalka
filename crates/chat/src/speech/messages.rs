// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Anthropic's Messages, which others speak too.
use super::{CUT, Called, End, Heard, Listen, Pen, failed, is_claude, number};
use crate::key::Fail;
use crate::{How, News, Tell, Used};
use kalka_prefs::Served;
use serde_json::{Map, Value, json};

/// The longest answer: a page of HTML is long, and what is thought counts too.
const MOST: u32 = 64_000;

/// Whether a model thinks as much as it finds useful, and takes an effort. Those before 4.6 do not.
pub fn adapts(model: &str) -> bool {
    !["-3-", "-4-0", "-4-1", "-4-5", "-4-2025"].iter().any(|old| model.contains(old))
}
/// Those whose refusals another model may take over, at the service itself.
pub fn falls_back(model: &str) -> bool {
    ["claude-opus-5", "claude-sonnet-5-", "claude-fable-5"].iter().any(|m| model.starts_with(m))
}

pub fn body(s: &Served, how: &How, tools: &Value, past: &[Value]) -> Value {
    let most = if s.most > 0 { s.most } else { MOST };
    let mut b = json!({ "model": s.model, "max_tokens": most, "stream": true, "system": [{ "type": "text", "text": how.system }], "tools": tools, "messages": past });
    if !is_claude(s) {
        return b;
    }
    let kept = json!({ "type": "ephemeral" });
    // What never changes, for every conversation; then this one up to its last word.
    b["system"][0]["cache_control"] = kept.clone();
    b["cache_control"] = kept;
    if adapts(&s.model) {
        b["thinking"] = json!({ "type": "adaptive", "display": "summarized" });
        b["output_config"] = json!({ "effort": if how.effort.is_empty() { "medium" } else { &how.effort } })
    }
    if falls_back(&s.model) {
        b["fallbacks"] = "default".into()
    }
    b
}

struct Block {
    v: Value,
    pen: Option<Pen>,
}

/// Claude Code relays the same events: it listens with this as well.
pub struct Ear {
    /// Holds the service to its own rules.
    strict: bool,
    blocks: Vec<(u64, Block)>,
    stop: String,
    used: Used,
    over: bool,
}
impl Ear {
    pub fn new(strict: bool) -> Ear {
        Ear { strict, blocks: vec![], stop: String::new(), used: Used::default(), over: false }
    }
    fn block(&mut self, v: &Value) -> Option<&mut Block> {
        let i = v["index"].as_u64()?;
        self.blocks.iter_mut().find(|b| b.0 == i).map(|b| &mut b.1)
    }
    fn count(&mut self, u: &Value) {
        if u["input_tokens"].is_i64() {
            let (cached, new) = (number(&u["cache_read_input_tokens"]), number(&u["cache_creation_input_tokens"]));
            self.used.cached = cached;
            self.used.read = number(&u["input_tokens"]) + cached + new
        }
        if u["output_tokens"].is_i64() {
            self.used.written = number(&u["output_tokens"])
        }
    }
}
fn add(to: &mut Value, more: &str) {
    match to {
        Value::String(s) => s.push_str(more),
        v => *v = more.into(),
    }
}

impl Listen for Ear {
    fn hear(&mut self, v: &Value, tell: &Tell) -> Result<bool, Fail> {
        match v["type"].as_str().unwrap_or("") {
            "message_start" => self.count(&v["message"]["usage"]),
            "content_block_start" => {
                let b = v["content_block"].clone();
                let pen = match b["type"].as_str() {
                    Some("tool_use") => {
                        let tool = b["name"].as_str().unwrap_or("");
                        Some(Pen::new(b["id"].as_str().unwrap_or(""), tool.strip_prefix("mcp__kalka__").unwrap_or(tool), tell))
                    }
                    Some("text") => {
                        say(&b["text"], News::Said, tell);
                        None
                    }
                    Some("fallback") => {
                        // Another model takes over: it does not make the calls of the first.
                        let gone: Vec<String> = self.blocks.iter_mut().filter_map(|b| b.1.pen.take()).map(|p| p.call).collect();
                        if !gone.is_empty() {
                            tell.say(News::Forget(gone))
                        }
                        self.blocks.retain(|b| matches!(b.1.v["type"].as_str(), Some("text" | "fallback")));
                        None
                    }
                    _ => None,
                };
                self.blocks.push((v["index"].as_u64().unwrap_or(self.blocks.len() as u64), Block { v: b, pen }))
            }
            "content_block_delta" => {
                let d = &v["delta"];
                let Some(b) = self.block(v) else { return Ok(false) };
                match d["type"].as_str().unwrap_or("") {
                    "text_delta" => {
                        add(&mut b.v["text"], d["text"].as_str().unwrap_or(""));
                        say(&d["text"], News::Said, tell)
                    }
                    "thinking_delta" => {
                        add(&mut b.v["thinking"], d["thinking"].as_str().unwrap_or(""));
                        say(&d["thinking"], News::Thought, tell)
                    }
                    "signature_delta" => add(&mut b.v["signature"], d["signature"].as_str().unwrap_or("")),
                    "input_json_delta" => {
                        if let Some(p) = &mut b.pen {
                            p.push(d["partial_json"].as_str().unwrap_or(""), tell)
                        }
                    }
                    _ => {}
                }
            }
            "content_block_stop" => {
                if let Some(b) = self.block(v)
                    && let Some(p) = &mut b.pen
                {
                    // Some give the whole input at the start.
                    if p.partial.raw().is_empty() && b.v["input"].as_object().is_some_and(|i| !i.is_empty()) {
                        p.push(&b.v["input"].to_string(), tell)
                    }
                    p.done(tell)
                }
            }
            "message_delta" => {
                if let Some(s) = v["delta"]["stop_reason"].as_str() {
                    self.stop = s.into()
                }
                self.count(&v["usage"])
            }
            "message_stop" => {
                self.over = true;
                return Ok(true);
            }
            "error" => return Err(failed(&v["error"])),
            _ => {}
        }
        Ok(false)
    }

    fn end(self: Box<Self>, _: &Tell) -> Result<Heard, Fail> {
        if !self.over {
            return Err(Fail::cut(CUT));
        }
        let mut calls: Vec<Called> = vec![];
        let mut items = vec![];
        for (_, b) in self.blocks {
            let mut v = b.v;
            if let Some(p) = b.pen {
                let c = p.called();
                v["input"] = c.args.clone().unwrap_or_else(|_| Value::Object(Map::new()));
                calls.push(c)
            }
            // An empty text is refused when it comes back.
            if v["type"] != "text" || v["text"].as_str().is_some_and(|t| !t.is_empty()) {
                items.push(v)
            }
        }
        let end = match self.stop.as_str() {
            "tool_use" if !calls.is_empty() => End::Tools,
            "max_tokens" | "model_context_window_exceeded" => End::Cut,
            "refusal" => End::Refused,
            "end_turn" | "stop_sequence" | "tool_use" if calls.is_empty() => End::Done,
            _ if !self.strict && !calls.is_empty() => End::Tools,
            other => return Err(Fail::cut(format!("The answer ended in a way that is not known: {other}."))),
        };
        if end == End::Cut {
            items.retain(|i| i["type"] != "tool_use");
            // What was thought cannot stand alone.
            if items.iter().all(|i| i["type"] != "text") {
                items.clear()
            }
        }
        let items = if items.is_empty() { vec![] } else { vec![json!({ "role": "assistant", "content": items })] };
        Ok(Heard { items, calls, end, used: self.used })
    }
}
fn say(v: &Value, how: fn(String) -> News, tell: &Tell) {
    if let Some(t) = v.as_str().filter(|t| !t.is_empty()) {
        tell.say(how(t.into()))
    }
}
