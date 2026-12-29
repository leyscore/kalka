// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A model of the tests, that says what it is told to.
#![allow(dead_code)]
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};

/// Answers each request with the next of these: pieces, each sent once the test says so.
pub fn service(all: Vec<Vec<Value>>) -> (String, Receiver<Value>, Sender<()>) {
    let mut all = all.into_iter();
    service_of(move |_| all.next())
}
/// Answers each request with what this says of it.
pub fn service_of(all: impl FnMut(&Value) -> Option<Vec<Value>> + Send + 'static) -> (String, Receiver<Value>, Sender<()>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}/v1", l.local_addr().unwrap());
    let ((tell, asked), (go, going)) = (channel(), channel::<()>());
    let shared = Arc::new((Mutex::new(all), Mutex::new(going)));
    std::thread::spawn(move || {
        for mut c in l.incoming().flatten() {
            let (tell, shared) = (tell.clone(), shared.clone());
            std::thread::spawn(move || {
                let mut r = BufReader::new(c.try_clone().unwrap());
                loop {
                    let mut long = 0;
                    loop {
                        let mut line = String::new();
                        if r.read_line(&mut line).unwrap_or(0) == 0 {
                            return;
                        }
                        if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                            long = n.trim().parse().unwrap()
                        }
                        if line == "\r\n" {
                            break;
                        }
                    }
                    if long == 0 {
                        // Only the road to it, opened before it is needed.
                        write!(c, "HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\n{{}}").unwrap();
                        continue;
                    }
                    let mut body = vec![0; long];
                    r.read_exact(&mut body).unwrap();
                    let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                    let pieces = (shared.0.lock().unwrap())(&body);
                    let _ = tell.send(body);
                    let Some(pieces) = pieces else { return };
                    write!(c, "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n").unwrap();
                    for p in pieces {
                        if p["type"] == "WAIT" {
                            let _ = shared.1.lock().unwrap().recv();
                            continue;
                        }
                        if p["type"] == "PAUSE" {
                            std::thread::sleep(std::time::Duration::from_millis(250));
                            continue;
                        }
                        let p = format!("event: {}\ndata: {p}\n\n", p["type"].as_str().unwrap());
                        if write!(c, "{:x}\r\n{p}\r\n", p.len()).and_then(|_| c.flush()).is_err() {
                            return;
                        }
                    }
                    if write!(c, "0\r\n\r\n").is_err() {
                        return;
                    }
                }
            });
        }
    });
    (at, asked, go)
}
pub fn hold() -> Vec<Value> {
    vec![json!({ "type": "WAIT" })]
}
pub fn begin() -> Vec<Value> {
    vec![json!({ "type": "message_start", "message": { "usage": { "input_tokens": 5, "output_tokens": 1 } } })]
}
pub fn block(i: u64, what: Value, kind: &str, key: &str, pieces: &[&str]) -> Vec<Value> {
    let mut v = vec![json!({ "type": "content_block_start", "index": i, "content_block": what })];
    v.extend(pieces.iter().map(|p| if matches!(*p, "WAIT" | "PAUSE") { json!({ "type": p }) } else { json!({ "type": "content_block_delta", "index": i, "delta": { "type": kind, key: p } }) }));
    v.push(json!({ "type": "content_block_stop", "index": i }));
    v
}
pub fn words(i: u64, w: &[&str]) -> Vec<Value> {
    block(i, json!({ "type": "text", "text": "" }), "text_delta", "text", w)
}
pub fn thought(i: u64, w: &str) -> Vec<Value> {
    block(i, json!({ "type": "thinking", "thinking": "" }), "thinking_delta", "thinking", &[w])
}
pub fn tool(i: u64, id: &str, name: &str, json: &[&str]) -> Vec<Value> {
    block(i, json!({ "type": "tool_use", "id": id, "name": name, "input": {} }), "input_json_delta", "partial_json", json)
}
pub fn stop(why: &str) -> Vec<Value> {
    vec![json!({ "type": "message_delta", "delta": { "stop_reason": why }, "usage": { "output_tokens": 7 } }), json!({ "type": "message_stop" })]
}
