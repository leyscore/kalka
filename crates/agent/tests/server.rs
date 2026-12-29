// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! From the lines of an agent to the document, and back.
mod common;
use common::Table;
use kalka_agent::{Server, Studio, Worker, bridge};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{BufReader, Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

fn home(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("kalka-agent-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&p);
    std::fs::create_dir_all(&p).unwrap();
    p
}
/// The window: serves until told to stop, then gives the document's HTML.
fn app(home: PathBuf) -> (kalka_agent::Address, Sender<()>, thread::JoinHandle<String>) {
    let (wake, woken) = channel::<()>();
    let (at, told) = channel();
    let stop = wake.clone();
    let (quit, quits) = channel();
    let h = thread::spawn(move || {
        let wake = Mutex::new(wake);
        let s = Server::start(&home, Arc::new(move || {
            let _ = wake.lock().unwrap().send(());
        })).unwrap();
        at.send(s.address.clone()).unwrap();
        let (mut t, mut studio, mut all) = (Table::new(), Studio::default(), HashMap::<u64, Worker>::new());
        while woken.recv().is_ok() && quits.try_recv().is_err() {
            while let Some(c) = s.take() {
                if c.is_goodbye() { drop(all.remove(&c.session)) } else { let w = all.entry(c.session).or_default(); c.run(&mut t, w, &mut studio) }
            }
        }
        t.html()
    });
    let (end, ends) = channel();
    thread::spawn(move || {
        if ends.recv().is_ok() {
            let _ = quit.send(());
            let _ = stop.send(());
        }
    });
    (told.recv().unwrap(), end, h)
}

/// An agent's end of `kalka --mcp`.
struct Agent {
    to: Option<Sender<Vec<u8>>>,
    from: Receiver<Vec<u8>>,
    h: thread::JoinHandle<()>,
}
struct In(Receiver<Vec<u8>>, Vec<u8>);
impl Read for In {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        if self.1.is_empty() {
            self.1 = self.0.recv().unwrap_or_default()
        }
        let n = self.1.len().min(b.len());
        b[..n].copy_from_slice(&self.1[..n]);
        self.1.drain(..n);
        Ok(n)
    }
}
struct Out(Sender<Vec<u8>>, Vec<u8>);
impl Write for Out {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.1.extend(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        let _ = self.0.send(std::mem::take(&mut self.1));
        Ok(())
    }
}
impl Agent {
    fn new(home: PathBuf) -> Agent {
        let ((to, a), (b, from)) = (channel(), channel());
        let h = thread::spawn(move || bridge(&home, BufReader::new(In(a, vec![])), Out(b, vec![])).unwrap());
        Agent { to: Some(to), from, h }
    }
    fn say(&self, v: Value) {
        self.to.as_ref().unwrap().send(format!("{v}\n").into_bytes()).unwrap()
    }
    fn ask(&self, v: Value) -> Value {
        self.say(v);
        serde_json::from_slice(&self.from.recv_timeout(Duration::from_secs(20)).expect("an answer")).unwrap()
    }
    fn call(&self, name: &str, args: Value) -> Value {
        self.ask(json!({ "jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": { "name": name, "arguments": args } }))
    }
    fn leave(mut self) {
        self.to = None;
        self.h.join().unwrap()
    }
}
fn hello() -> Value {
    json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "claude-code", "version": "2" } } })
}

#[test]
fn an_agent_draws_through_the_bridge() {
    let home = home("bridge");
    let a = Agent::new(home.clone());
    // Started before the app: it knows the tools, and is told why they do not run.
    assert!(a.ask(hello())["result"]["instructions"].as_str().unwrap().contains("write_html"));
    assert!(!a.ask(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }))["result"]["tools"].as_array().unwrap().is_empty());
    let r = a.call("get_page_tree", json!({}));
    assert_eq!(r["result"]["isError"], true, "{r}");

    let (_, stop, h) = app(home.clone());
    let r = a.call("write_html", json!({ "html": "<div style=\"width:300px;height:200px\"><p>Hi</p></div>", "done": true }));
    assert_ne!(r["result"]["isError"], true, "{r}");
    let c = r["result"]["content"].as_array().unwrap();
    assert!(c.iter().any(|c| c["type"] == "image" && c["mimeType"] == "image/jpeg"), "{r}");
    stop.send(()).unwrap();
    assert!(h.join().unwrap().contains("Hi"));

    // The app left; another one is found.
    thread::sleep(Duration::from_millis(100));
    assert_eq!(a.call("get_page_tree", json!({}))["result"]["isError"], true);
    let (_, stop, h) = app(home.clone());
    assert_ne!(a.call("get_page_tree", json!({}))["result"]["isError"], true);
    a.leave();
    stop.send(()).unwrap();
    h.join().unwrap();
    std::fs::remove_dir_all(home).unwrap();
}

fn http(port: u16, head: &str, body: &str) -> String {
    let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
    // In one piece, and the server may answer and leave before it has all of it.
    let _ = c.write_all(format!("{head}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}", body.len()).as_bytes());
    let mut s = String::new();
    let _ = c.read_to_string(&mut s);
    s
}

#[test]
fn a_note_says_where_kalka_is_as_long_as_it_is_there() {
    let home = home("note");
    let mut s = Server::start(&home, Arc::new(|| {})).unwrap();
    let at = home.join("Kalka/mcp.json");
    s.is_found(at.clone()).unwrap();
    let said: Value = serde_json::from_slice(&std::fs::read(&at).unwrap()).unwrap();
    assert_eq!((said["httpPort"].as_u64(), said["pid"].as_u64()), (Some(s.address.port as u64), Some(std::process::id() as u64)));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&at).unwrap().permissions().mode() & 0o777, 0o600);
    }
    drop(s);
    assert!(!at.exists());
    std::fs::remove_dir_all(home).unwrap();
}

#[test]
fn only_who_has_the_key_gets_in() {
    let home = home("http");
    let (at, stop, h) = app(home.clone());
    let (p, k) = (at.port, &at.key);
    let post = |host: &str, more: &str| format!("POST /mcp HTTP/1.1\r\nHost: {host}{more}");
    let us = format!("127.0.0.1:{p}");
    let list = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }).to_string();

    let ok = http(p, &post(&us, &format!("\r\nAuthorization: Bearer {k}")), &list);
    assert!(ok.starts_with("HTTP/1.1 200") && ok.contains("write_html"), "{ok}");
    assert!(http(p, &post(&us, ""), &list).starts_with("HTTP/1.1 401"));
    assert!(http(p, &post(&us, "\r\nAuthorization: Bearer 00"), &list).starts_with("HTTP/1.1 401"));
    // A page of a site, and a name that points here.
    assert!(http(p, &post(&us, &format!("\r\nOrigin: https://evil.example\r\nAuthorization: Bearer {k}")), &list).starts_with("HTTP/1.1 403"));
    assert!(http(p, &post(&us, &format!("\r\nOrigin: null\r\nAuthorization: Bearer {k}")), &list).starts_with("HTTP/1.1 403"));
    assert!(http(p, &post("evil.example", &format!("\r\nAuthorization: Bearer {k}")), &list).starts_with("HTTP/1.1 403"));
    assert!(!http(p, "garbage", "").starts_with("HTTP/1.1 200"));

    // The program of Kalka 0.3.2 asks whether Kalka is there before it has the key, and calls with it.
    let get = |host: &str| http(p, &format!("GET /health?tools=0 HTTP/1.1\r\nHost: {host}"), "");
    assert!(get(&us).contains("\"status\":\"ok\"") && !get(&us).contains(k) && get("evil.example").starts_with("HTTP/1.1 403"));
    let rpc = |key: &str, body: Value| http(p, &format!("POST /rpc HTTP/1.1\r\nHost: {us}\r\nAuthorization: Bearer {key}"), &body.to_string());
    let page = json!({ "command": "tool", "args": { "name": "get_design_guide", "args": {}, "agent": { "session": "s", "kind": "mcp", "client": "claude-code" } } });
    assert!(rpc("00", page.clone()).starts_with("HTTP/1.1 401"));
    let r = rpc(k, page);
    assert!(r.contains("\"ok\":true") && r.contains("Designing in Kalka"), "{r}");
    assert!(rpc(k, json!({ "command": "tool", "args": { "name": "ask_user" } })).contains("\"ok\":false"));

    // The bridge's own words, with a wrong key.
    let mut c = TcpStream::connect(("127.0.0.1", p)).unwrap();
    writeln!(c, "KALKA1 {} x", "0".repeat(64)).unwrap();
    let mut s = String::new();
    let _ = c.read_to_string(&mut s);
    assert_eq!(s, "");

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(home.join("agents.key")).unwrap().permissions().mode() & 0o777, 0o600);
    }
    stop.send(()).unwrap();
    h.join().unwrap();
    std::fs::remove_dir_all(home).unwrap();
}
