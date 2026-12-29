// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Claude Code, with the subscription of the person. One program serves the whole conversation: starting
//! it takes about a second, spent while the person writes.
//!
//! It has the tools of Kalka, none of the person's own settings, and what [`crate::Hands`] gives it: the
//! project's files, commands, the web. For these it asks before each use, and the window answers. When the
//! settings say so, it has their skills and helpers too.
use crate::program::{Line, Program};
use crate::service::{self, Vars};
use crate::speech::{Listen, MessagesEar};
use crate::{Acts, Ask, Halt, How, News, Tell, Turn, Used, Why, base64};
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, TryRecvError, channel};
use kalka_here::Instant;
use std::time::Duration;

/// For it to stop when it is asked to.
const PATIENCE: Duration = Duration::from_secs(4);

pub struct Claude {
    program: PathBuf,
    model: String,
    how: How,
    at_work: Option<Program>,
    /// It pays with a key, so that what it says of the cost is true.
    pays: bool,
    spent: f64,
}

impl Claude {
    pub fn new(program: PathBuf, model: String, how: How) -> Claude {
        Claude { program, model, how, at_work: None, pays: false, spent: 0.0 }
    }
    /// What it is started with, and the variables that hold the keys.
    fn args(&self) -> (Vec<String>, Vars) {
        let mut servers = json!({ "mcpServers": {} });
        if !self.how.tools.is_null() {
            servers["mcpServers"]["kalka"] = json!({ "command": self.how.kalka, "args": ["--mcp"], "env": { "KALKA_TALK": self.how.talk.to_string() } })
        }
        let mut vars = vec![];
        if let Some(to) = servers["mcpServers"].as_object_mut() {
            service::claude(&self.how.services, to, &mut vars)
        }
        let mut a: Vec<String> = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--strict-mcp-config"].map(Into::into).into();
        if !self.how.skills {
            a.push("--disable-slash-commands".into())
        }
        let mut two = |k: &str, v: &str| a.extend([k.into(), v.into()]);
        two("--mcp-config", &servers.to_string());
        // Its helpers have no more than itself, and ask as it does.
        let (mut own, may, from) = if self.how.skills { (vec!["Skill", "Agent"], "mcp__kalka,Skill,Agent", "user") } else { (vec![], "mcp__kalka", "") };
        let h = &self.how.hands;
        if let Some(f) = &h.folder {
            own.extend(["Read", "Glob", "Grep"]);
            if h.acts != Acts::Reads {
                own.extend(["Edit", "Write", "Bash"])
            }
            two("--add-dir", &f.to_string_lossy())
        }
        if h.web {
            own.extend(["WebFetch", "WebSearch"])
        }
        let may = self.how.services.iter().filter(|s| s.free).fold(may.to_string(), |all, s| format!("{all},mcp__{}", s.key));
        // Without this it refuses by itself what it was not given.
        if h.folder.is_some() || h.web || self.how.services.iter().any(|s| !s.free) { two("--permission-prompt-tool", "stdio") } else { two("--permission-mode", "dontAsk") }
        two("--tools", &own.join(","));
        two("--allowedTools", &may);
        two("--setting-sources", from);
        two("--system-prompt", &self.how.system);
        if !self.model.is_empty() {
            two("--model", &self.model)
        }
        if !self.how.effort.is_empty() {
            two("--effort", &self.how.effort)
        }
        if self.how.steps > 0 {
            two("--max-turns", &self.how.steps.to_string())
        }
        if let Some(r) = &self.how.resume {
            two("--resume", r)
        }
        (a, vars)
    }
    fn ready(&mut self) -> Result<(), Why> {
        if self.at_work.as_ref().is_some_and(Program::is_there) {
            return Ok(());
        }
        let (args, keys) = self.args();
        let mut vars = vec![
            // Else a page of HTML comes all at once, when it is finished.
            ("CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING", "1".into()),
            // Asks for nothing else on the way: updates, news.
            ("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1".into()),
            // A question to the person waits for them.
            ("MCP_TOOL_TIMEOUT", "86400000".into()),
            ("CLAUDECODE", String::new()),
        ];
        vars.extend(keys.iter().map(|v| (&*v.0, v.1.clone())));
        let p = Program::start(&self.program, &args, &vars, &self.how.folder).map_err(|e| Why::Failed(format!("Claude Code did not start: {e}")))?;
        self.spent = 0.0;
        self.at_work = Some(p);
        Ok(())
    }

    fn listen(&mut self, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        let mut ear = MessagesEar::new(false);
        let mut heard = false;
        let mut stopping: Option<Instant> = None;
        // What it asked leave for: the window answers later.
        let mut asked: Vec<(Value, Value, Receiver<Result<(), String>>)> = vec![];
        loop {
            let Some(p) = &self.at_work else { return Err(Why::Stopped) };
            asked.retain(|(id, input, said)| {
                let said = match said.try_recv() {
                    Ok(s) => s,
                    Err(TryRecvError::Empty) if !halt.asked() => return true,
                    Err(_) => Err("Stopped.".into()),
                };
                let _ = p.say(&leave(id, said.map(|()| input.clone())));
                false
            });
            if halt.asked() && stopping.get_or_insert_with(Instant::now).elapsed() > PATIENCE {
                self.at_work = None;
                return Err(Why::Stopped);
            }
            let v = match p.line(Duration::from_millis(50)) {
                Line::Said(v) => v,
                Line::Quiet => continue,
                Line::Gone => {
                    let why = p.trouble();
                    self.at_work = None;
                    return Err(if halt.asked() { Why::Stopped } else { Why::Failed(if why.is_empty() { "Claude Code stopped before the end.".into() } else { format!("Claude Code stopped before the end: {why}") }) });
                }
            };
            match v["type"].as_str().unwrap_or("") {
                "system" if v["subtype"] == "init" => {
                    self.pays = v["apiKeySource"].as_str().is_some_and(|k| k != "none");
                    if let Some(id) = v["session_id"].as_str()
                        && self.how.resume.as_deref() != Some(id)
                    {
                        self.how.resume = Some(id.into());
                        tell.say(News::Named(id.into()))
                    }
                }
                "stream_event" if v["parent_tool_use_id"].is_null() => {
                    let e = &v["event"];
                    if e["type"] == "message_start" {
                        if heard {
                            tell.say(News::Again)
                        }
                        ear = MessagesEar::new(false)
                    }
                    // Its errors are told at the end of the turn, by the program itself.
                    heard = matches!(ear.hear(e, tell), Ok(false))
                }
                "user" => {
                    for r in v["message"]["content"].as_array().into_iter().flatten().filter(|r| r["type"] == "tool_result") {
                        let text = match &r["content"] {
                            Value::String(s) => s.clone(),
                            c => c.as_array().into_iter().flatten().filter_map(|t| t["text"].as_str()).collect::<Vec<_>>().join("\n"),
                        };
                        tell.say(News::Did { call: r["tool_use_id"].as_str().unwrap_or("").into(), failed: r["is_error"] == true, text })
                    }
                }
                "control_request" => {
                    let r = &v["request"];
                    if r["subtype"] == "can_use_tool" {
                        let (reply, said) = channel();
                        asked.push((v["request_id"].clone(), r["input"].clone(), said));
                        tell.say(News::May { tool: r["tool_name"].as_str().unwrap_or("").into(), args: r["input"].clone(), reply })
                    } else {
                        let _ = p.say(&leave(&v["request_id"], Err("Not here.".into())));
                    }
                }
                "result" => {
                    let (u, n) = (&v["usage"], |v: &Value| v.as_i64().unwrap_or(0));
                    let cached = n(&u["cache_read_input_tokens"]);
                    let all = v["total_cost_usd"].as_f64().unwrap_or(self.spent);
                    let cost = self.pays.then_some((all - self.spent).max(0.0) as f32);
                    self.spent = all;
                    tell.say(News::Used(Used { read: n(&u["input_tokens"]) + n(&u["cache_creation_input_tokens"]) + cached, cached, written: n(&u["output_tokens"]), cost }));
                    return match v["subtype"].as_str().unwrap_or("") {
                        _ if halt.asked() => Err(Why::Stopped),
                        "success" if v["stop_reason"] == "refusal" => Err(Why::Refused),
                        "success" if v["is_error"] != true => Ok(()),
                        "error_max_turns" => Err(Why::Steps),
                        other => {
                            let said = v["result"].as_str().or(v["errors"][0].as_str()).unwrap_or("");
                            Err(Why::Failed(if said.is_empty() { format!("Claude Code stopped before the end: {other}.") } else { said.chars().take(600).collect() }))
                        }
                    };
                }
                _ => {}
            }
        }
    }
}

/// Yes, with what it may do as it asked, or no.
fn leave(id: &Value, said: Result<Value, String>) -> String {
    let said = match said {
        Ok(input) => json!({ "behavior": "allow", "updatedInput": input }),
        Err(why) => json!({ "behavior": "deny", "message": why }),
    };
    json!({ "type": "control_response", "response": { "subtype": "success", "request_id": id, "response": said } }).to_string()
}

impl Turn for Claude {
    fn warm(&mut self, _: &Halt, _: &Tell) {
        // What goes wrong is said when the person asks.
        let _ = self.ready();
    }
    fn turn(&mut self, ask: Ask, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        self.ready()?;
        let mut content: Vec<Value> = ask.pictures.iter().map(|p| json!({ "type": "image", "source": { "type": "base64", "media_type": p.kind, "data": base64(&p.bytes) } })).collect();
        if !ask.around.is_empty() {
            content.push(json!({ "type": "text", "text": format!("<kalka>\n{}\n</kalka>", ask.around.trim()) }))
        }
        content.push(json!({ "type": "text", "text": if ask.text.is_empty() { "Go on." } else { &ask.text } }));
        let said = json!({ "type": "user", "message": { "role": "user", "content": content }, "parent_tool_use_id": null, "session_id": self.how.resume.as_deref().unwrap_or("") }).to_string();
        let Some(p) = &self.at_work else { return Err(Why::Stopped) };
        if let Ok(mut i) = halt.program.lock() {
            *i = Some(p.asks(json!({ "type": "control_request", "request_id": "stop", "request": { "subtype": "interrupt" } }).to_string()))
        }
        // One that stopped at once is told apart by what it complained of, when it is listened to.
        let _ = p.say(&said);
        let end = self.listen(halt, tell);
        if let Ok(mut i) = halt.program.lock() {
            *i = None
        }
        end
    }
}
