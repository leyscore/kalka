// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! OpenAI's own way.
use super::{CUT, Called, End, Heard, Listen, Options, Pen, failed, number};
use crate::key::Fail;
use crate::{How, News, Tell, Used};
use kalka_prefs::Served;
use serde_json::{Value, json};

pub fn body(s: &Served, how: &How, tools: &Value, past: &[Value], o: Options) -> Value {
    // Nothing is left at the service: what it thought comes here sealed, and goes back.
    let mut b = json!({ "model": s.model, "stream": true, "store": false, "instructions": how.system, "tools": tools, "input": past, "include": ["reasoning.encrypted_content"] });
    if s.most > 0 {
        b["max_output_tokens"] = s.most.into()
    }
    let mut r = json!({});
    if !o.plain {
        // Refused to those whose name OpenAI did not check.
        r["summary"] = "auto".into()
    }
    if !how.effort.is_empty() {
        r["effort"] = if how.effort == "max" { "xhigh" } else { &how.effort }.into()
    }
    if s.maker == "openai" && r.as_object().is_some_and(|r| !r.is_empty()) {
        b["reasoning"] = r
    }
    b
}

#[derive(Default)]
pub struct Ear {
    items: Vec<Value>,
    pens: Vec<(Value, Pen)>,
    calls: Vec<Called>,
    end: Option<End>,
    used: Used,
    refused: bool,
}

impl Listen for Ear {
    fn hear(&mut self, v: &Value, tell: &Tell) -> Result<bool, Fail> {
        let more = || v["delta"].as_str().unwrap_or("").to_string();
        let at = &v["output_index"];
        match v["type"].as_str().unwrap_or("") {
            "response.output_text.delta" => tell.say(News::Said(more())),
            "response.reasoning_summary_text.delta" | "response.reasoning_text.delta" => tell.say(News::Thought(more())),
            // Between two paragraphs of it.
            "response.reasoning_summary_part.added" if v["summary_index"].as_u64() > Some(0) => tell.say(News::Thought("\n\n".into())),
            "response.refusal.delta" => {
                self.refused = true;
                tell.say(News::Said(more()))
            }
            "response.output_item.added" if v["item"]["type"] == "function_call" => {
                let i = &v["item"];
                self.pens.push((at.clone(), Pen::new(i["call_id"].as_str().unwrap_or(""), i["name"].as_str().unwrap_or(""), tell)))
            }
            "response.function_call_arguments.delta" => {
                if let Some(p) = self.pens.iter_mut().find(|p| p.0 == *at) {
                    p.1.push(&more(), tell)
                }
            }
            "response.output_item.done" => {
                let mut i = v["item"].clone();
                if i["type"] == "function_call" {
                    let raw = i["arguments"].as_str().unwrap_or("").to_string();
                    let mut p = match self.pens.iter().position(|p| p.0 == *at) {
                        Some(n) => self.pens.remove(n).1,
                        None => Pen::new(i["call_id"].as_str().unwrap_or(""), i["name"].as_str().unwrap_or(""), tell),
                    };
                    if p.partial.raw() != raw {
                        p.partial = Default::default();
                        p.push(&raw, tell)
                    }
                    p.done(tell);
                    let c = p.called();
                    if c.args.is_err() || raw.trim().is_empty() {
                        i["arguments"] = "{}".into()
                    }
                    self.calls.push(c)
                }
                // Names of things the service did not keep.
                if let Some(o) = i.as_object_mut() {
                    o.shift_remove("id");
                    o.shift_remove("status");
                }
                self.items.push(i)
            }
            kind @ ("response.completed" | "response.incomplete") => {
                let r = &v["response"];
                let u = &r["usage"];
                self.used = Used { read: number(&u["input_tokens"]), cached: number(&u["input_tokens_details"]["cached_tokens"]), written: number(&u["output_tokens"]), cost: None };
                self.end = Some(match r["incomplete_details"]["reason"].as_str() {
                    _ if kind == "response.completed" && self.refused => End::Refused,
                    _ if kind == "response.completed" => if self.calls.is_empty() { End::Done } else { End::Tools },
                    Some("content_filter") => End::Refused,
                    _ => End::Cut,
                });
                return Ok(true);
            }
            "response.failed" => return Err(failed(&v["response"]["error"])),
            "error" => return Err(failed(if v["error"].is_object() { &v["error"] } else { v })),
            _ => {}
        }
        Ok(false)
    }

    fn end(mut self: Box<Self>, _: &Tell) -> Result<Heard, Fail> {
        let end = self.end.ok_or_else(|| Fail::cut(CUT))?;
        if end == End::Cut {
            // What was thought goes with what came of it.
            self.items.retain(|i| i["type"] == "message");
            for (_, p) in &self.pens {
                self.calls.push(p.called())
            }
        }
        Ok(Heard { items: self.items, calls: self.calls, end, used: self.used })
    }
}
