// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pi, with the subscriptions and the keys the person gave it. One program serves the whole conversation, and says a
//! tool's input while it is written: the page is drawn as it comes, as with Claude Code.
//!
//! It has the tools of Kalka and what [`crate::Hands`] gives it. Its person's own extensions, skills and notes are left
//! out; the servers they gave it are not called.
use crate::leave::{Waits, reads_there};
use crate::program::{Line, Program};
use crate::service;
use crate::speech::Pen;
use crate::{Acts, Ask, Halt, How, News, Tell, Turn, Used, Why, base64};
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};
use kalka_here::Instant;
use std::time::Duration;

const PATIENCE: Duration = Duration::from_secs(4);
const EXTENSION: &str = include_str!("pi.js");

pub struct Pi {
    program: PathBuf,
    model: String,
    how: How,
    at_work: Option<Program>,
}

/// The models it can ask, by what they are asked by and their name. It starts the program, and waits for it.
pub fn models(program: &Path) -> Vec<(String, String)> {
    let folder = std::env::temp_dir();
    let args = ["--mode", "rpc", "--no-session", "--offline", "-ne", "-ns", "-np", "-nc", "--no-mcp", "--no-approve"].map(String::from);
    let Ok(p) = Program::start(program, &args, &[], &folder) else { return vec![] };
    let _ = p.say(&json!({ "type": "get_available_models" }).to_string());
    let until = Instant::now() + Duration::from_secs(20);
    while Instant::now() < until {
        match p.line(Duration::from_millis(200)) {
            Line::Said(v) if v["command"] == "get_available_models" => return offered(&v["data"]["models"]),
            Line::Gone => break,
            _ => {}
        }
    }
    vec![]
}
fn offered(all: &Value) -> Vec<(String, String)> {
    let one = |m: &Value| {
        let id = format!("{}/{}", m["provider"].as_str()?, m["id"].as_str()?);
        // It goes on a command line: nothing there may look like an option.
        let plain = id.len() < 120 && id.starts_with(|c: char| c.is_ascii_alphanumeric()) && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_./:@".contains(c));
        let name = m["name"].as_str().map(str::trim).filter(|n| !n.is_empty() && n.chars().count() < 60).unwrap_or(m["id"].as_str()?);
        plain.then(|| (id, name.to_string()))
    };
    let mut kept: Vec<(String, String)> = vec![];
    for m in all.as_array().into_iter().flatten().filter_map(one) {
        // Some serve a hundred: the first are those it puts forward.
        let who = m.0.split('/').next().unwrap_or("").to_string() + "/";
        if kept.len() < 80 && kept.iter().filter(|k| k.0.starts_with(&who)).count() < 20 {
            kept.push(m)
        }
    }
    // The same model by two ways is told by who serves it.
    let twice: Vec<bool> = kept.iter().map(|m| kept.iter().filter(|o| o.1 == m.1).count() > 1).collect();
    for (m, _) in kept.iter_mut().zip(twice).filter(|m| m.1) {
        m.1 = format!("{} ({})", m.1, m.0.split('/').next().unwrap_or(""))
    }
    kept
}

fn named(tool: &str) -> &str {
    tool.strip_prefix("mcp__kalka__").unwrap_or(tool)
}
/// What it wants to do, in the words the window knows.
fn wants(tool: &str, args: &Value) -> (String, Value) {
    let path = json!({ "file_path": args["path"] });
    match tool {
        "bash" => ("Bash".into(), args.clone()),
        "edit" => ("Edit".into(), path),
        "write" => ("Write".into(), path),
        "read" | "grep" | "find" | "ls" => ("Read".into(), path),
        _ => (tool.into(), args.clone()),
    }
}

impl Pi {
    pub fn new(program: PathBuf, model: String, how: How) -> Pi {
        Pi { program, model, how, at_work: None }
    }
    /// What it is started with, and its servers, whose keys are in there.
    fn args(&self) -> (Vec<String>, Value) {
        let h = &self.how;
        let at = |f: &str| h.folder.join(f).to_string_lossy().into_owned();
        let mut a: Vec<String> = ["--mode", "rpc", "-ne", "-e", "builtin:mcp", "-ns", "-np", "-nc", "--no-themes", "--no-approve"].map(Into::into).into();
        let mut two = |k: &str, v: &str| a.extend([k.into(), v.into()]);
        two("-e", &at("pi.js"));
        // Kept apart from the conversations they have in a terminal.
        two("--session-dir", &at("pi"));
        two("--system-prompt", &h.system);
        let mut servers = Map::new();
        let mut may: Vec<String> = vec![];
        if !h.tools.is_null() {
            servers.insert("kalka".into(), json!({ "command": h.kalka, "args": ["--mcp"], "env": { "KALKA_TALK": h.talk.to_string() } }));
            may.push("mcp__kalka__*".into())
        }
        for s in &h.services {
            if let Some(v) = service::plain(s) {
                servers.insert(s.key.clone(), v);
                may.push(format!("mcp__{}__*", s.key))
            }
        }
        if h.hands.folder.is_some() {
            may.extend(["read", "grep", "find", "ls"].map(Into::into));
            if h.hands.acts != Acts::Reads {
                may.extend(["edit", "write", "bash"].map(Into::into))
            }
        }
        if may.is_empty() { a.extend(["--no-tools".into(), "--no-mcp".into()]) } else { a.extend(["--tools".into(), may.join(",")]) }
        if !self.model.is_empty() {
            a.extend(["--model".into(), self.model.clone()])
        }
        if !h.effort.is_empty() {
            a.extend(["--thinking".into(), h.effort.clone()])
        }
        match &h.resume {
            Some(r) => a.extend(["--session-id".into(), r.clone()]),
            None if h.tools.is_null() => a.push("--no-session".into()),
            None => {}
        }
        (a, servers.into())
    }
    fn ready(&mut self) -> Result<(), Why> {
        if self.at_work.as_ref().is_some_and(Program::is_there) {
            return Ok(());
        }
        let failed = |e: std::io::Error| Why::Failed(format!("Pi did not start: {e}"));
        std::fs::create_dir_all(&self.how.folder).and_then(|()| std::fs::write(self.how.folder.join("pi.js"), EXTENSION)).map_err(failed)?;
        let (args, servers) = self.args();
        // It looks for its news on the internet when it starts.
        let vars = [("KALKA_SERVERS", servers.to_string()), ("PI_OFFLINE", "1".into())];
        let p = Program::start(&self.program, &args, &vars, &self.how.folder).map_err(failed)?;
        let _ = p.say(&json!({ "type": "get_state" }).to_string());
        self.at_work = Some(p);
        Ok(())
    }

    fn listen(&mut self, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        let mut pen: Option<Pen> = None;
        let mut waits = Waits::default();
        let mut stopping: Option<Instant> = None;
        let (mut steps, mut ends) = (0, Ok(()));
        let hands = self.how.hands.clone();
        loop {
            let Some(p) = &self.at_work else { return Err(Why::Stopped) };
            waits.answered(halt.asked(), |id, said| {
                let _ = p.say(&json!({ "type": "extension_ui_response", "id": id, "value": said.err().unwrap_or("yes".into()) }).to_string());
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
                    return Err(if halt.asked() { Why::Stopped } else { Why::Failed(if why.is_empty() { "Pi stopped before the end.".into() } else { format!("Pi stopped before the end: {why}") }) });
                }
            };
            let word = |v: &Value| v.as_str().unwrap_or("").to_string();
            match v["type"].as_str().unwrap_or("") {
                "response" if v["success"] == false && v["command"] == "prompt" => return Err(Why::Failed(word(&v["error"]).chars().take(600).collect())),
                "response" if v["command"] == "get_state" => {
                    if let Some(id) = v["data"]["sessionId"].as_str()
                        && self.how.resume.as_deref() != Some(id)
                        && !self.how.tools.is_null()
                    {
                        self.how.resume = Some(id.into());
                        tell.say(News::Named(id.into()))
                    }
                }
                // Nothing was asked of a model.
                "response" if v["command"] == "prompt" && v["data"]["disposition"] == "handled" => return Ok(()),
                "turn_start" => {
                    steps += 1;
                    if self.how.steps > 0 && steps > self.how.steps && ends.is_ok() {
                        ends = Err(Why::Steps);
                        let _ = p.say(&json!({ "type": "abort" }).to_string());
                    }
                }
                "message_update" => {
                    let e = &v["assistantMessageEvent"];
                    match e["type"].as_str().unwrap_or("") {
                        "text_delta" => tell.say(News::Said(word(&e["delta"]))),
                        "text_end" => tell.say(News::Said("\n\n".into())),
                        "thinking_delta" => tell.say(News::Thought(word(&e["delta"]))),
                        "thinking_end" => tell.say(News::Thought("\n\n".into())),
                        "toolcall_start" => pen = Some(Pen::new(&word(&e["id"]), named(&word(&e["toolName"])), tell)),
                        "toolcall_delta" => {
                            if let Some(p) = &mut pen {
                                p.push(&word(&e["delta"]), tell)
                            }
                        }
                        "toolcall_end" => {
                            if let Some(mut p) = pen.take() {
                                p.done(tell)
                            }
                        }
                        _ => {}
                    }
                }
                "message_end" if v["message"]["role"] == "assistant" => {
                    let (m, n) = (&v["message"], |v: &Value| v.as_i64().unwrap_or(0));
                    let u = &m["usage"];
                    let cached = n(&u["cacheRead"]);
                    let cost = u["cost"]["total"].as_f64().filter(|c| *c > 0.0).map(|c| c as f32);
                    tell.say(News::Used(Used { read: n(&u["input"]) + n(&u["cacheWrite"]) + cached, cached, written: n(&u["output"]), cost }));
                    // It may ask again by itself: what counts is how the last one ends.
                    if m["stopReason"] == "error" {
                        let said = word(&m["errorMessage"]);
                        ends = Err(Why::Failed(if said.is_empty() { "Pi stopped before the end.".into() } else { said.chars().take(600).collect() }))
                    } else if matches!(ends, Err(Why::Failed(_))) {
                        ends = Ok(())
                    }
                }
                "extension_ui_request" if v["method"] == "input" => {
                    let args: Value = serde_json::from_str(v["placeholder"].as_str().unwrap_or("")).unwrap_or_default();
                    let tool = word(&v["title"]);
                    let free = self.how.services.iter().any(|s| s.free && tool.starts_with(&format!("mcp__{}__", s.key)));
                    if free || matches!(&*tool, "read" | "grep" | "find" | "ls") && reads_there(&hands, args["path"].as_str().unwrap_or("")) {
                        let _ = p.say(&json!({ "type": "extension_ui_response", "id": v["id"], "value": "yes" }).to_string());
                    } else {
                        let (tool, args) = wants(&tool, &args);
                        waits.ask(v["id"].clone(), tool, args, tell)
                    }
                }
                "tool_execution_end" => {
                    let text = v["result"]["content"].as_array().into_iter().flatten().filter_map(|t| t["text"].as_str()).collect::<Vec<_>>().join("\n");
                    tell.say(News::Did { call: word(&v["toolCallId"]), failed: v["isError"] == true, text })
                }
                "agent_settled" => return if halt.asked() { Err(Why::Stopped) } else { ends },
                _ => {}
            }
        }
    }
}

impl Turn for Pi {
    fn warm(&mut self, _: &Halt, _: &Tell) {
        // What goes wrong is said when the person asks.
        let _ = self.ready();
    }
    fn turn(&mut self, ask: Ask, halt: &Halt, tell: &Tell) -> Result<(), Why> {
        self.ready()?;
        let pictures: Vec<Value> = ask.pictures.iter().map(|p| json!({ "type": "image", "mimeType": p.kind, "data": base64(&p.bytes) })).collect();
        let Some(p) = &self.at_work else { return Err(Why::Stopped) };
        if let Ok(mut i) = halt.program.lock() {
            *i = Some(p.asks(json!({ "type": "abort" }).to_string()))
        }
        // One that stopped at once is told apart by what it complained of, when it is listened to.
        let _ = p.say(&json!({ "type": "prompt", "message": ask.whole(), "images": pictures }).to_string());
        let end = self.listen(halt, tell);
        if let Ok(mut i) = halt.program.lock() {
            *i = None
        }
        end
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn its_models_are_offered_by_who_serves_them() {
        let all = json!([{ "provider": "openai", "id": "gpt-9", "name": "GPT-9" }, { "provider": "x", "id": "a b" }, { "provider": "--x", "id": "y" }, { "provider": "local", "id": "m:1" }, { "provider": "far", "id": "m:1" }, { "id": "z" }]);
        assert_eq!(offered(&all), [("openai/gpt-9".into(), "GPT-9".into()), ("local/m:1".into(), "m:1 (local)".into()), ("far/m:1".into(), "m:1 (far)".into())]);
    }
}
