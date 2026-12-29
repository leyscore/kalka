// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Gemini CLI, with the key or the company's account it was set up with: Google closed it to its own subscriptions on
//! 18 June 2026. It is spoken to as an editor would, by the Agent Client Protocol: JSON-RPC, a message a line. One program
//! serves the whole conversation. It says what it calls once it is whole, so nothing is drawn while it writes.
//!
//! Rules given when it starts say what it can use. A command it finds harmless is run without a word to us, and a page
//! of the web is asked for in a sentence: without full rights, it has neither.
use crate::leave::Waits;
use crate::program::{Line, Program};
use crate::service;
use crate::{Acts, Ask, Halt, How, News, Tell, Turn, Used, Why, base64};
use serde_json::{Value, json};
use std::path::PathBuf;
use kalka_here::Instant;
use std::time::Duration;

const PATIENCE: Duration = Duration::from_secs(4);
/// To start, and to find a conversation again.
const START: Duration = Duration::from_secs(60);
/// What it answers when nobody signed in.
const WHO: i64 = -32000;

pub struct Gemini {
    program: PathBuf,
    model: String,
    how: How,
    at_work: Option<Program>,
    asked: i64,
}

impl Gemini {
    pub fn new(program: PathBuf, model: String, how: How) -> Gemini {
        Gemini { program, model, how, at_work: None, asked: 0 }
    }
    /// What it can use: the last rule that has a tool counts.
    fn rules(&self) -> String {
        let h = &self.how.hands;
        let mut all = String::new();
        let mut rule = |of: &str, what: &str| all.push_str(&format!("[[rule]]\n{of}\ndecision = \"{what}\"\npriority = {}\n\n", all.matches("[[rule]]").count() + 1));
        rule("toolName = \"*\"", "deny");
        if h.folder.is_some() {
            rule(r#"toolName = ["read_file", "read_many_files", "list_directory", "glob", "grep_search"]"#, "allow");
            match h.acts {
                Acts::Reads => {}
                Acts::All => rule(r#"toolName = ["write_file", "replace", "run_shell_command"]"#, "allow"),
                Acts::Asks | Acts::Safe => rule(r#"toolName = ["write_file", "replace"]"#, "ask_user"),
            }
        }
        if h.web && h.web_free {
            rule(r#"toolName = ["web_fetch", "google_web_search"]"#, "allow")
        }
        // It gets the name of a server wrong when it checks its rules (0.74): it asks for all, and we know which.
        rule(r#"toolName = "mcp_*""#, "ask_user");
        all
    }
    fn servers(&self) -> Vec<Value> {
        let mut all = vec![];
        if !self.how.tools.is_null() {
            all.push(json!({ "name": "kalka", "command": self.how.kalka, "args": ["--mcp"], "env": [{ "name": "KALKA_TALK", "value": self.how.talk.to_string() }] }))
        }
        // It is told of them on its input, where nobody else can read.
        all.extend(self.how.services.iter().map(service::acp));
        all
    }
    fn say(&mut self, method: &str, params: Value) -> i64 {
        self.asked += 1;
        if let Some(p) = &self.at_work {
            let _ = p.say(&json!({ "jsonrpc": "2.0", "id": self.asked, "method": method, "params": params }).to_string());
        }
        self.asked
    }
    /// Waits for an answer while it starts: what it says besides is of the past.
    fn answer(&mut self, id: i64, halt: &Halt) -> Result<Value, Why> {
        let until = Instant::now() + START;
        loop {
            let Some(p) = &self.at_work else { return Err(Why::Stopped) };
            match p.line(Duration::from_millis(50)) {
                Line::Said(v) if v["id"] == id && v["method"].is_null() => return if v["error"].is_null() { Ok(v["result"].clone()) } else { Err(refused(&v["error"])) },
                Line::Gone => {
                    let why = p.trouble();
                    self.at_work = None;
                    return Err(Why::Failed(if why.is_empty() { "Gemini CLI stopped before the end.".into() } else { format!("Gemini CLI stopped before the end: {why}") }));
                }
                _ if halt.asked() => return Err(Why::Stopped),
                _ if Instant::now() > until => {
                    self.at_work = None;
                    return Err(Why::Failed("Gemini CLI takes too long to start.".into()));
                }
                _ => {}
            }
        }
    }
    fn ready(&mut self, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        if self.at_work.as_ref().is_some_and(Program::is_there) {
            return Ok(());
        }
        let failed = |e: std::io::Error| Why::Failed(format!("Gemini CLI did not start: {e}"));
        let own = |end: &str| self.how.folder.join(format!("gemini-{}.{end}", self.how.talk));
        let (rules, system) = (own("toml"), own("md"));
        std::fs::create_dir_all(&self.how.folder).and_then(|()| std::fs::write(&rules, self.rules())).and_then(|()| std::fs::write(&system, &self.how.system)).map_err(failed)?;
        let names = self.how.services.iter().fold("kalka".to_string(), |all, s| format!("{all},{}", s.key));
        let mut args: Vec<String> = ["--acp", "--skip-trust", "-e", "none", "--allowed-mcp-server-names", &names, "--admin-policy", &rules.to_string_lossy()].map(Into::into).into();
        if let Some(f) = &self.how.hands.folder {
            args.extend(["--include-directories".into(), f.to_string_lossy().into()])
        }
        if !self.model.is_empty() {
            args.extend(["-m".into(), self.model.clone()])
        }
        let vars = [("GEMINI_SYSTEM_MD", system.to_string_lossy().into_owned())];
        self.at_work = Some(Program::start(&self.program, &args, &vars, &self.how.folder).map_err(failed)?);
        let begun = self.begin(halt, tell);
        let _ = (std::fs::remove_file(rules), std::fs::remove_file(system));
        if begun.is_err() {
            self.at_work = None
        }
        begun
    }
    fn begin(&mut self, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        let id = self.say("initialize", json!({ "protocolVersion": 1, "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false } }));
        self.answer(id, halt)?;
        let mut place = json!({ "cwd": self.how.folder, "mcpServers": self.servers() });
        if let Some(r) = self.how.resume.clone() {
            place["sessionId"] = r.into();
            let id = self.say("session/load", place.clone());
            match self.answer(id, halt) {
                Ok(_) => return Ok(()),
                Err(Why::Stopped) => return Err(Why::Stopped),
                // It forgot this conversation: another begins.
                Err(_) => _ = place.as_object_mut().map(|p| p.remove("sessionId")),
            }
        }
        let id = self.say("session/new", place);
        let named = self.answer(id, halt)?["sessionId"].as_str().unwrap_or("").to_string();
        self.how.resume = Some(named.clone());
        if !self.how.tools.is_null() {
            tell.say(News::Named(named))
        }
        Ok(())
    }
    /// A tool by its name, with the server's before it when it is not the app's.
    fn named(&self, call: &str, title: &str) -> String {
        let tool = call.split("__").next().filter(|_| call.contains("__")).unwrap_or(title);
        if let Some(t) = tool.strip_prefix("mcp_kalka_") {
            return t.into();
        }
        let of = |s: &&service::Service| tool.strip_prefix("mcp_").is_some_and(|t| t.strip_prefix(&*s.key).is_some_and(|t| t.starts_with('_')));
        match self.how.services.iter().find(of) {
            Some(s) => format!("mcp__{}__{}", s.key, &tool[5 + s.key.len()..]),
            None => tool.into(),
        }
    }

    fn listen(&mut self, id: i64, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        let mut waits = Waits::default();
        let mut stopping: Option<Instant> = None;
        let (mut steps, mut too_many) = (0, false);
        loop {
            let Some(p) = &self.at_work else { return Err(Why::Stopped) };
            waits.answered(halt.asked(), |id, said| _ = p.say(&leave(id, said.is_ok())));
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
                    return Err(if halt.asked() { Why::Stopped } else { Why::Failed(if why.is_empty() { "Gemini CLI stopped before the end.".into() } else { format!("Gemini CLI stopped before the end: {why}") }) });
                }
            };
            let word = |v: &Value| v.as_str().unwrap_or("").to_string();
            match v["method"].as_str() {
                None if v["id"] == id => {
                    if !v["error"].is_null() {
                        return Err(if halt.asked() { Why::Stopped } else { refused(&v["error"]) });
                    }
                    let (u, n) = (&v["result"]["usage"], |v: &Value| v.as_i64().unwrap_or(0));
                    tell.say(News::Used(Used { read: n(&u["inputTokens"]), cached: n(&u["cachedReadTokens"]), written: n(&u["outputTokens"]), cost: None }));
                    return match v["result"]["stopReason"].as_str().unwrap_or("") {
                        _ if halt.asked() => Err(Why::Stopped),
                        "max_turn_requests" => Err(Why::Steps),
                        "cancelled" if too_many => Err(Why::Steps),
                        "refusal" => Err(Why::Refused),
                        _ => Ok(()),
                    };
                }
                Some("session/update") => {
                    let u = &v["params"]["update"];
                    let call = word(&u["toolCallId"]);
                    match u["sessionUpdate"].as_str().unwrap_or("") {
                        "agent_message_chunk" => tell.say(News::Said(word(&u["content"]["text"]))),
                        "agent_thought_chunk" => tell.say(News::Thought(word(&u["content"]["text"]))),
                        "tool_call" => {
                            tell.say(News::Calling { tool: self.named(&call, &word(&u["title"])), call });
                            steps += 1;
                            if self.how.steps > 0 && steps > self.how.steps && !too_many {
                                too_many = true;
                                let _ = p.say(&self.cancel());
                            }
                        }
                        "tool_call_update" if u["status"] == "completed" || u["status"] == "failed" => {
                            let text = u["content"].as_array().into_iter().flatten().filter_map(|t| t["content"]["text"].as_str()).collect::<Vec<_>>().join("\n");
                            tell.say(News::Did { call, failed: u["status"] == "failed", text });
                            // What it says after is another paragraph.
                            tell.say(News::Said("\n\n".into()))
                        }
                        _ => {}
                    }
                }
                Some("session/request_permission") => {
                    let (r, c) = (&v["params"], &v["params"]["toolCall"]);
                    let of = |kind: &str| r["options"].as_array().into_iter().flatten().find(|o| o["kind"] == kind).map_or(Value::Null, |o| o["optionId"].clone());
                    let id = json!({ "id": v["id"], "yes": of("allow_once"), "no": of("reject_once") });
                    let server = &c["_meta"]["gemini-cli"]["mcp"];
                    if server["server_name"].as_str().is_some_and(|s| s == "kalka" || self.how.services.iter().any(|o| o.free && o.key == s)) {
                        let _ = p.say(&leave(&id, true));
                        continue;
                    }
                    let (tool, args) = match (server["server_name"].as_str(), c["kind"].as_str().unwrap_or("")) {
                        (Some(s), _) => (format!("mcp__{s}__{}", word(&server["tool_name"])), if c["rawInput"].is_object() { c["rawInput"].clone() } else { json!({ "": c["title"] }) }),
                        (None, "edit") => ("Edit".into(), json!({ "file_path": c["locations"][0]["path"] })),
                        // The rules give it nothing else that asks.
                        _ => (word(&c["title"]), Value::Null),
                    };
                    waits.ask(id, tool, args, tell)
                }
                Some(_) if !v["id"].is_null() => _ = p.say(&json!({ "jsonrpc": "2.0", "id": v["id"], "error": { "code": -32601, "message": "Not here." } }).to_string()),
                _ => {}
            }
        }
    }
    fn cancel(&self) -> String {
        json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": self.how.resume } }).to_string()
    }
}
/// It asked with the names of its answers: the one for this time, or no.
fn leave(asked: &Value, yes: bool) -> String {
    json!({ "jsonrpc": "2.0", "id": asked["id"], "result": { "outcome": { "outcome": "selected", "optionId": asked[if yes { "yes" } else { "no" }] } } }).to_string()
}
fn refused(e: &Value) -> Why {
    let said = e["data"]["details"].as_str().or(e["message"].as_str()).unwrap_or("");
    Why::Failed(match e["code"].as_i64() {
        Some(WHO) => "Gemini CLI does not know who you are. Open it once in a terminal and sign in.".into(),
        _ if said.is_empty() => "Gemini CLI stopped before the end.".into(),
        _ => said.chars().take(600).collect(),
    })
}

impl Turn for Gemini {
    fn warm(&mut self, halt: &Halt, tell: &Tell) {
        // What goes wrong is said when the person asks.
        let _ = self.ready(halt, tell);
    }
    fn turn(&mut self, ask: Ask, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        self.ready(halt, tell)?;
        let mut parts: Vec<Value> = ask.pictures.iter().map(|p| json!({ "type": "image", "mimeType": p.kind, "data": base64(&p.bytes) })).collect();
        parts.push(json!({ "type": "text", "text": ask.whole() }));
        if let (Some(p), Ok(mut i)) = (&self.at_work, halt.program.lock()) {
            *i = Some(p.asks(self.cancel()))
        }
        let id = self.say("session/prompt", json!({ "sessionId": self.how.resume, "prompt": parts }));
        let end = self.listen(id, halt, tell);
        if let Ok(mut i) = halt.program.lock() {
            *i = None
        }
        end
    }
}
