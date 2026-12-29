// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A client of an MCP server of the web: one session, its tools, and what they answer.
use crate::Trouble;
use kalka_net::{Answer, Ask, Error, Net};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read};

/// The version of the protocol this speaks. A server that only knows an older one says so.
const VERSION: &str = "2025-06-18";
/// The most an answer can weigh.
const MOST: u64 = 24 << 20;

pub struct Tool {
    pub name: String,
    /// What it is for, in its server's words.
    pub about: String,
    /// What it takes, as a JSON Schema.
    pub takes: Value,
}

pub struct Mcp {
    net: Net,
    url: String,
    token: Option<String>,
    version: String,
    session: String,
    asked: u64,
    /// What a server gives to be told again at each call, beside its session.
    pub(crate) thread: String,
    pub tools: Vec<Tool>,
}

impl Mcp {
    /// Opens a session, and learns the tools there are.
    pub fn open(net: &Net, url: &str, token: Option<String>) -> Result<Mcp, Trouble> {
        let mut m = Mcp { net: net.clone(), url: url.into(), token, version: VERSION.into(), session: String::new(), asked: 0, thread: String::new(), tools: vec![] };
        let hello = m.ask("initialize", json!({ "protocolVersion": VERSION, "capabilities": {}, "clientInfo": { "name": "Kalka", "version": env!("CARGO_PKG_VERSION") } }))?;
        if let Some(v) = hello["protocolVersion"].as_str() {
            m.version = v.into()
        }
        m.send(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))?.good()?;
        let mut next = Value::Null;
        // A server that never ends its list is left at this.
        for _ in 0..50 {
            let page = m.ask("tools/list", if next.is_null() { json!({}) } else { json!({ "cursor": next }) })?;
            for t in page["tools"].as_array().into_iter().flatten() {
                if let Some(name) = t["name"].as_str() {
                    m.tools.push(Tool { name: name.into(), about: t["description"].as_str().unwrap_or("").into(), takes: t["inputSchema"].clone() })
                }
            }
            next = page["nextCursor"].clone();
            if !next.is_string() {
                break;
            }
        }
        Ok(m)
    }
    pub fn net(&self) -> &Net {
        &self.net
    }
    pub fn tool(&self, name: &str) -> Option<&Tool> {
        self.tools.iter().find(|t| t.name == name)
    }
    /// What a tool answers: its data when it gives some, else its words, read as data when they are.
    pub fn call(&mut self, tool: &str, with: Value) -> Result<Value, Trouble> {
        let mut v = self.ask("tools/call", json!({ "name": tool, "arguments": with }))?;
        let words: Vec<&str> = v["content"].as_array().into_iter().flatten().filter(|c| c["type"] == "text").filter_map(|c| c["text"].as_str()).collect();
        if v["isError"] == true {
            let said = words.join(" ").chars().take(300).collect();
            return Err(match v["structuredContent"]["error"].as_str() {
                Some(e) => Trouble::Refused(e.into(), v["structuredContent"]["message"].as_str().map_or(said, |m| m.chars().take(300).collect())),
                None => Trouble::Said(said),
            });
        }
        if v["structuredContent"].is_object() {
            return Ok(v["structuredContent"].take());
        }
        // Several texts are several answers: one piece of data each.
        let mut all: Vec<Value> = words.iter().map(|w| serde_json::from_str(w).unwrap_or_else(|_| json!(w))).collect();
        Ok(if all.len() == 1 { all.remove(0) } else { Value::Array(all) })
    }

    /// What a tool answers, as its server wrote it: its pieces, and whether it failed.
    pub fn pieces(&mut self, tool: &str, with: Value) -> Result<(Vec<Value>, bool), Trouble> {
        let mut v = self.ask("tools/call", json!({ "name": tool, "arguments": with }))?;
        let failed = v["isError"] == true;
        let mut all = v["content"].as_array_mut().map(std::mem::take).unwrap_or_default();
        if all.is_empty() && v["structuredContent"].is_object() {
            all.push(json!({ "type": "text", "text": v["structuredContent"].to_string() }))
        }
        Ok((all, failed))
    }

    fn send(&self, body: &Value) -> Result<Answer, Trouble> {
        let mut a = Ask::post(&*self.url).header("accept", "application/json, text/event-stream").header("mcp-protocol-version", &*self.version);
        if !self.session.is_empty() {
            a = a.header("mcp-session-id", &*self.session)
        }
        if let Some(t) = &self.token {
            a = a.secret("authorization", format!("Bearer {t}"));
            // Some hosts keep that header from WordPress: our plugin also takes the key by its own.
            if self.url.ends_with(crate::wordpress::DOOR) {
                a = a.secret("x-kalka-key", &**t)
            }
        }
        Ok(self.net.send(a.json(body))?)
    }
    fn ask(&mut self, method: &str, params: Value) -> Result<Value, Trouble> {
        self.asked += 1;
        let id = self.asked;
        let a = self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))?.good()?;
        if let Some(s) = Some(a.header("mcp-session-id")).filter(|s| !s.is_empty()) {
            self.session = s.into()
        }
        let v = if a.header("content-type").starts_with("text/event-stream") { told(a, id)? } else { a.json(MOST as usize)? };
        if let Some(e) = v.get("error").filter(|e| !e.is_null()) {
            return Err(Trouble::Said(e["message"].as_str().unwrap_or("?").chars().take(300).collect()));
        }
        Ok(v.get("result").cloned().unwrap_or_default())
    }
}
/// The answer to a question among the events of a stream, which can tell of other things before.
fn told(a: Answer, id: u64) -> Result<Value, Trouble> {
    let mut data = String::new();
    let mut lines = BufReader::new(a.take(MOST));
    let mut line = Vec::new();
    loop {
        line.clear();
        let read = lines.read_until(b'\n', &mut line).map_err(|e| e.downcast::<Error>().map_or_else(|e| Trouble::Said(e.to_string()), Trouble::from))?;
        let text = String::from_utf8_lossy(&line);
        let text = text.trim_end_matches(['\r', '\n']);
        if let Some(d) = text.strip_prefix("data:") {
            if !data.is_empty() {
                data.push('\n')
            }
            data.push_str(d.strip_prefix(' ').unwrap_or(d))
        } else if text.is_empty() && !data.is_empty() {
            if let Ok(v) = serde_json::from_str::<Value>(&data)
                && v["id"] == id
            {
                return Ok(v);
            }
            data.clear()
        }
        if read == 0 {
            return Err(Trouble::Said(String::new()));
        }
    }
}
