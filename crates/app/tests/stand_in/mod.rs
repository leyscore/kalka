// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A service of our own, in the place of one that is paid.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::mpsc::{Receiver, channel};

/// What a request said: its path, its key, its body.
pub type Said = (String, String, Vec<u8>);

/// Answers by the path that is asked.
#[allow(dead_code)]
pub fn service(answer: impl Fn(&str, &str) -> Option<Vec<u8>> + Send + 'static) -> (String, Receiver<Said>) {
    service_of(move |path, here, _| answer(path, here))
}
fn service_of(answer: impl Fn(&str, &str, &[u8]) -> Option<Vec<u8>> + Send + 'static) -> (String, Receiver<Said>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let (tell, told) = channel();
    let here = at.clone();
    std::thread::spawn(move || {
        for mut c in l.incoming().flatten() {
            let mut r = BufReader::new(c.try_clone().unwrap());
            let (mut path, mut key, mut long) = (String::new(), String::new(), 0);
            loop {
                let mut line = String::new();
                if r.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                let low = line.to_lowercase();
                if path.is_empty() {
                    path = line.split(' ').nth(1).unwrap_or("").into()
                } else if let Some(n) = ["authorization:", "xi-api-key:"].iter().find(|n| low.starts_with(**n)) {
                    key = line[n.len()..].trim().into()
                } else if let Some(n) = low.strip_prefix("content-length:") {
                    long = n.trim().parse().unwrap()
                }
            }
            let mut body = vec![0; long];
            r.read_exact(&mut body).unwrap();
            let said = answer(&path, &here, &body);
            let _ = tell.send((path, key, body));
            let (code, b) = said.map_or((401, b"{\"error\":{\"message\":\"No such key\"}}".to_vec()), |b| (200, b));
            let _ = write!(c, "HTTP/1.1 {code} X\r\nconnection: close\r\ncontent-length: {}\r\n\r\n", b.len()).and_then(|_| c.write_all(&b));
        }
    });
    (at, told)
}

/// A service that writes down what it hears, by the sound that is sent. None: it fails.
#[allow(dead_code)]
pub fn listener(write: impl Fn(&[u8]) -> Option<String> + Send + 'static) -> (String, Receiver<Said>) {
    service_of(move |_, _, body| Some(serde_json::json!({ "text": write(body)? }).to_string().into()))
}

/// An MCP server with a tool, `find`, that answers with what this gives of its arguments.
#[allow(dead_code)]
pub fn mcp(find: impl Fn(&serde_json::Value) -> serde_json::Value + Send + 'static) -> (String, Receiver<Said>) {
    use serde_json::{Value, json};
    let (at, told) = service_of(move |_, _, body| {
        let v: Value = serde_json::from_slice(body).ok()?;
        let result = match v["method"].as_str()? {
            "initialize" => json!({ "protocolVersion": "2025-06-18", "capabilities": { "tools": {} }, "serverInfo": { "name": "x", "version": "1" } }),
            "tools/list" => json!({ "tools": [{ "name": "find", "description": "Looks for a note", "inputSchema": { "type": "object", "properties": { "query": { "type": "string" } } } }] }),
            "tools/call" => find(&v["params"]["arguments"]),
            _ => return Some(vec![]),
        };
        Some(json!({ "jsonrpc": "2.0", "id": v["id"], "result": result }).to_string().into())
    });
    (format!("{at}/mcp"), told)
}
