// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Model Context Protocol, as far as a server of tools goes: JSON-RPC messages in, JSON out.
use crate::desk::Answer;
use crate::{catalog, guide};
use serde_json::{Value, json};

/// The name agents know this server by.
pub const SERVER: &str = "kalka";
const VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
/// How much of the instructions Claude Code keeps.
pub const HEARD: usize = 2048;

#[derive(Debug, PartialEq)]
pub enum Asked {
    /// Nothing to answer.
    Nothing,
    Answered(Value),
    /// The first message: the answer is better with the state of the document in it.
    Hello { id: Value, answer: Value, client: String },
    Tool { id: Value, name: String, args: Value },
}

/// `off` are the tools the person switched off; `whole` lists every tool; `site`: what is open is one made elsewhere.
pub fn read(message: &str, off: &[String], whole: bool, to: catalog::Reader, site: bool) -> Asked {
    let Ok(mut m) = serde_json::from_str::<Value>(message) else { return Asked::Answered(problem(&Value::Null, -32700, "This is not JSON.")) };
    if !m.get("method").is_some_and(Value::is_string) {
        // An answer to something we never asked.
        return if m.get("result").is_some() || m.get("error").is_some() { Asked::Nothing } else { Asked::Answered(problem(&Value::Null, -32600, "This is not a request.")) };
    }
    let Some(id) = m.get("id").filter(|i| !i.is_null()).cloned() else { return Asked::Nothing };
    // Taken, not copied: a design is megabytes.
    let mut p = m.get_mut("params").map(Value::take).unwrap_or_default();
    let method = m["method"].as_str().unwrap_or("");
    let word = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    match method {
        "initialize" => {
            let want = word(&p, "protocolVersion");
            let version = if VERSIONS.contains(&want.as_str()) { want.as_str() } else { VERSIONS[0] };
            let answer = json!({ "jsonrpc": "2.0", "id": id, "result": {
                "protocolVersion": version, "capabilities": { "tools": {} },
                "serverInfo": { "name": SERVER, "title": "Kalka", "version": env!("CARGO_PKG_VERSION") },
                "instructions": guide::HOW,
            } });
            Asked::Hello { id, answer, client: word(p.get("clientInfo").unwrap_or(&Value::Null), "name") }
        }
        "ping" => Asked::Answered(result(&id, json!({}))),
        "tools/list" => Asked::Answered(result(&id, json!({ "tools": catalog::list(off, whole, to, site) }))),
        "tools/call" => {
            let (mut name, mut args) = (word(&p, "name"), p.get_mut("arguments").map_or_else(|| json!({}), Value::take));
            // What it runs is asked for by its own name, so that what the person switched off stays off.
            if name == catalog::RUN {
                name = word(&args, "name");
                args = args.get_mut("arguments").map_or_else(|| json!({}), Value::take)
            }
            if off.contains(&name) {
                return Asked::Answered(answer(&id, &Answer::refused(format!("The person switched {name} off in Kalka's settings."))));
            }
            Asked::Tool { id, name, args }
        }
        _ => Asked::Answered(problem(&id, -32601, &format!("There is no method {method}."))),
    }
}
/// What `initialize` answers, with the document's state at the end.
pub fn hello(mut answer: Value, state: &str, site: bool) -> Value {
    if !state.is_empty() {
        answer["result"]["instructions"] = format!("{}\n\n{state}", how(site)).into()
    }
    answer
}
fn how(site: bool) -> &'static str {
    if site { guide::ON_A_SITE } else { guide::HOW }
}
/// How long the state may be for the instructions to be heard whole.
pub fn room(site: bool) -> usize {
    HEARD.saturating_sub(how(site).len() + 2)
}

fn result(id: &Value, r: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": r })
}
fn problem(id: &Value, code: i32, why: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": why } })
}
/// The answer to a tool's call.
pub fn answer(id: &Value, a: &Answer) -> Value {
    let mut content: Vec<Value> = vec![json!({ "type": "text", "text": a.text })];
    content.extend(a.pictures.iter().map(|p| json!({ "type": "image", "mimeType": "image/jpeg", "data": base64(p) })));
    result(id, json!({ "content": content, "isError": a.failed }))
}

pub fn base64(b: &[u8]) -> String {
    const SIGNS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(b.len().div_ceil(3) * 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            out.push(if i <= c.len() { SIGNS[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' })
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_are_answered() {
        let ask = |s: &str| read(s, &["undo".into()], false, catalog::Reader::Other, false);
        assert_eq!(ask(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#), Asked::Nothing);
        let Asked::Hello { answer, client, .. } = ask(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"claude-code"}}}"#) else { panic!() };
        assert_eq!((answer["result"]["protocolVersion"].as_str(), client.as_str()), (Some("2025-06-18"), "claude-code"));
        let Asked::Answered(l) = ask(r#"{"jsonrpc":"2.0","id":"a","method":"tools/list"}"#) else { panic!() };
        assert_eq!(l["result"]["tools"].as_array().unwrap().len(), catalog::LISTED.len());
        assert_eq!(ask(r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"run_tool","arguments":{"name":"redo"}}}"#), Asked::Tool { id: json!(2), name: "redo".into(), args: json!({}) });
        let Asked::Answered(off) = ask(r#"{"id":2,"method":"tools/call","params":{"name":"run_tool","arguments":{"name":"undo"}}}"#) else { panic!() };
        assert_eq!(off["result"]["isError"], json!(true));
        for s in ["", "[]", "{", "null", "{\"id\":1}", "{\"id\":1,\"method\":\"x\"}"] {
            assert!(matches!(ask(s), Asked::Answered(v) if v.get("error").is_some()), "{s}")
        }
    }

    /// What an agent carries at each step of its work, in characters.
    #[test]
    fn little_is_said_before_the_work_begins() {
        for site in [false, true] {
            let tools = catalog::list(&[], false, catalog::Reader::Other, site).to_string().len();
            println!("instructions {}, tools {tools}, every tool {}", how(site).len(), catalog::list(&[], true, catalog::Reader::Other, site).to_string().len());
            assert!(room(site) >= 400, "{} characters are left for the document", room(site));
            assert!(tools < if site { 12_000 } else { 9_000 }, "{tools}")
        }
        for t in catalog::tools() {
            assert!(t.about.len() < 260 && t.schema()["properties"].is_object(), "{}", t.name)
        }
    }

    #[test]
    fn bytes_as_text() {
        for (b, s) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foob", "Zm9vYg==")] {
            assert_eq!(base64(b.as_bytes()), s)
        }
    }
}
