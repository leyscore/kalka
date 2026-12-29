// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agents that are not on this computer, with a server of the tests that passes on what they ask, as the official
//! one does. `KALKA_SHOTS=folder` writes pictures.
mod service;

use kalka_app::{Kalka, Tab};
use kalka_prefs::{Recent, Theme};
use kalka_ui::{Harness, Key, Mods};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// What WebSocket makes of a key.
fn accepts(key: &str) -> String {
    let mut m = format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").into_bytes();
    let bits = m.len() as u64 * 8;
    m.push(0x80);
    while m.len() % 64 != 56 {
        m.push(0)
    }
    m.extend(bits.to_be_bytes());
    let mut h: [u32; 5] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
    for part in m.chunks(64) {
        let mut w: Vec<u32> = part.chunks(4).map(|b| u32::from_be_bytes(b.try_into().unwrap())).collect();
        for i in 16..80 {
            w.push((w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1))
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, w) in w.iter().enumerate() {
            let (f, k) = match i {
                0..20 => (b & c | !b & d, 0x5a827999),
                20..40 => (b ^ c ^ d, 0x6ed9eba1),
                40..60 => (b & c | b & d | c & d, 0x8f1bbcdc),
                _ => (b ^ c ^ d, 0xca62c1d6u32),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*w);
            (e, d, c, b, a) = (d, c, b.rotate_left(30), a, t)
        }
        for (h, n) in h.iter_mut().zip([a, b, c, d, e]) {
            *h = h.wrapping_add(n)
        }
    }
    let b: Vec<u8> = h.iter().flat_map(|h| h.to_be_bytes()).collect();
    const ALL: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in b.chunks(3) {
        let n = c.iter().fold(0, |n, b| n << 8 | u32::from(*b)) << (8 * (3 - c.len()));
        for i in 0..4 {
            out.push(if i > c.len() { '=' } else { ALL[(n >> (18 - 6 * i) & 63) as usize] as char })
        }
    }
    out
}
fn say(s: &mut TcpStream, kind: u8, b: &[u8]) {
    let mut f = vec![0x80 | kind];
    match b.len() {
        n if n < 126 => f.push(n as u8),
        n if n < 1 << 16 => {
            f.push(126);
            f.extend((n as u16).to_be_bytes())
        }
        n => {
            f.push(127);
            f.extend((n as u64).to_be_bytes())
        }
    }
    f.extend(b);
    let _ = s.write_all(&f);
}
fn hear(s: &mut impl Read) -> Option<(u8, Vec<u8>)> {
    let mut h = [0; 2];
    s.read_exact(&mut h).ok()?;
    let mut n = u64::from(h[1] & 127);
    if n > 125 {
        let mut b = vec![0; if n == 126 { 2 } else { 8 }];
        s.read_exact(&mut b).ok()?;
        n = b.iter().fold(0, |n, b| n << 8 | u64::from(*b))
    }
    let mut mask = [0; 4];
    s.read_exact(&mut mask).ok()?;
    let mut b = vec![0; n as usize];
    s.read_exact(&mut b).ok()?;
    b.iter_mut().enumerate().for_each(|(i, b)| *b ^= mask[i % 4]);
    Some((h[0] & 15, b))
}

/// A server with one agent let in.
#[derive(Clone)]
struct House {
    at: String,
    line: Arc<Mutex<Option<TcpStream>>>,
    heard: Arc<Mutex<Receiver<Value>>>,
    asked: Arc<Mutex<Vec<String>>>,
}
fn house() -> House {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let (tell, heard) = channel();
    let house = House { at: format!("http://{}", l.local_addr().unwrap()), line: Arc::default(), heard: Arc::new(Mutex::new(heard)), asked: Arc::default() };
    let h = house.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let (h, tell) = (h.clone(), tell.clone());
            std::thread::spawn(move || h.serve(s.unwrap(), tell));
        }
    });
    house
}
impl House {
    fn serve(&self, mut s: TcpStream, tell: Sender<Value>) -> Option<()> {
        let mut r = BufReader::new(s.try_clone().unwrap());
        let mut head = String::new();
        while !head.ends_with("\r\n\r\n") && r.read_line(&mut head).ok()? > 0 {}
        let of = |name: &str| head.lines().find_map(|l| l.split_once(": ").filter(|h| h.0.eq_ignore_ascii_case(name)).map(|h| h.1.to_string()));
        let mut body = vec![0; of("content-length").map_or(0, |n| n.parse().unwrap())];
        r.read_exact(&mut body).ok()?;
        let line = head.lines().next()?.trim_end_matches(" HTTP/1.1").to_string();
        self.asked.lock().unwrap().push(line.clone());
        if line == "GET /agents/relay?ticket=t1" {
            let _ = write!(s, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n", accepts(&of("sec-websocket-key")?));
            if let Some(mut old) = self.line.lock().unwrap().replace(s) {
                say(&mut old, 8, &4000u16.to_be_bytes())
            }
            while let Some((kind, b)) = hear(&mut r) {
                if kind == 1 {
                    tell.send(serde_json::from_slice(&b).unwrap()).ok()?
                }
            }
            return None;
        }
        let gone = self.asked.lock().unwrap().iter().any(|a| a.starts_with("DELETE /api/me/agents"));
        let me = json!({ "id": "u1", "email": "ada@example.com", "name": "Ada", "role": "editor" });
        let is_in = of("authorization").is_some_and(|a| a == "Bearer s3ssion");
        let answer = match line.as_str() {
            "GET /api/server" => json!({ "kalkaServer": true, "name": "Studio North", "setupRequired": false, "auth": { "password": true, "sso": null } }),
            "POST /api/auth/login" => json!({ "token": "s3ssion", "user": me }),
            "GET /phone" => json!("The page of the phone"),
            "GET /api/me" if is_in => me,
            "POST /api/agents/relay-ticket" if is_in => json!({ "ticket": "t1" }),
            "GET /api/me/agents" if is_in => json!({ "mcpUrl": format!("{}/mcp", self.at), "connected": true, "grants": if gone { json!([]) } else { json!([{ "id": "g1", "clientName": "Claude", "createdAt": 1, "lastUsedAt": null }]) } }),
            "DELETE /api/me/agents/g1" if is_in => json!({}),
            _ => Value::Null,
        };
        let status = if answer.is_null() { "404 Not Found" } else { "200 OK" };
        let answer = answer.to_string();
        let _ = write!(s, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len());
        None
    }
    /// The same for a phone. Gives back the body as it was sent when it is a file.
    fn phone(&self, h: &mut Harness<Kalka>, who: &str, method: &str, path: &str, body: Value) -> (u64, Value) {
        static N: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let id = format!("p{}", N.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
        self.send(&id, who, method, path, &body);
        self.hear(h, &id)
    }
    fn send(&self, id: &str, who: &str, method: &str, path: &str, body: &Value) {
        let q = json!({ "type": "request", "id": id, "method": method, "path": format!("/remote/v1/{path}"), "headers": {}, "body": if body.is_null() { String::new() } else { body.to_string() }, "phone": { "id": who, "name": "iPhone of Ada", "code": "0471" } });
        say(self.line.lock().unwrap().as_mut().unwrap(), 1, q.to_string().as_bytes())
    }
    fn hear(&self, h: &mut Harness<Kalka>, id: &str) -> (u64, Value) {
        let (start, mut head, mut parts) = (Instant::now(), Value::Null, vec![]);
        loop {
            assert!(start.elapsed().as_secs() < 30, "no answer to {id}");
            live(h);
            while let Ok(v) = self.heard.lock().unwrap().try_recv() {
                assert_eq!(v["id"], id);
                if v["type"] == "response" { head = v } else { parts.push(v["data"].as_str().unwrap().to_string()) }
            }
            if head.is_null() || head["parts"].as_u64().is_some_and(|n| n > parts.len() as u64) {
                continue;
            }
            let body = head["body"].as_str().map_or(parts.concat(), String::from);
            return (head["status"].as_u64().unwrap(), if head["base64"] == true { body.into() } else { serde_json::from_str(&body).unwrap_or_default() });
        }
    }
    /// Asks how something stands until it is so.
    #[track_caller]
    fn phone_sees(&self, h: &mut Harness<Kalka>, path: &str, so: impl Fn(&Value) -> bool) -> Value {
        let (start, mut rev, mut last) = (Instant::now(), 0, Value::Null);
        loop {
            let (status, v) = self.phone(h, "p1", "GET", &format!("{path}?after={rev}&wait=2"), Value::Null);
            if status == 200 {
                rev = v["rev"].as_u64().unwrap();
                if so(&v) {
                    return v;
                }
                last = v
            }
            assert!(start.elapsed().as_secs() < 15, "{path} never came so: {last}")
        }
    }
    /// Asks by the line, and lets the window live until the answer is whole: its status, its session, its body.
    fn ask(&self, h: &mut Harness<Kalka>, id: &str, method: &str, path: &str, session: &str, body: &str) -> (u64, String, Value) {
        let q = json!({ "type": "request", "id": id, "method": method, "path": path, "headers": { "mcp-session-id": session }, "body": body, "agent": { "id": "g1", "name": "Claude" } });
        say(self.line.lock().unwrap().as_mut().unwrap(), 1, q.to_string().as_bytes());
        let (start, mut head, mut parts) = (Instant::now(), Value::Null, vec![]);
        loop {
            assert!(start.elapsed().as_secs() < 20, "no answer to {body}");
            live(h);
            while let Ok(v) = self.heard.lock().unwrap().try_recv() {
                assert_eq!(v["id"], id);
                if v["type"] == "response" { head = v } else { parts.push(v["data"].as_str().unwrap().to_string()) }
            }
            if head.is_null() || head["parts"].as_u64().is_some_and(|n| n > parts.len() as u64) {
                continue;
            }
            let body = head["body"].as_str().map_or(parts.concat(), String::from);
            return (head["status"].as_u64().unwrap(), head["headers"]["mcp-session-id"].as_str().unwrap_or_default().into(), serde_json::from_str(&body).unwrap_or_default());
        }
    }
}
fn live(h: &mut Harness<Kalka>) {
    std::thread::sleep(Duration::from_millis(5));
    kalka_ui::App::woken(&mut h.app, &mut h.host.cx());
    h.wait(0.01);
    h.frame()
}
#[track_caller]
fn shows(h: &mut Harness<Kalka>, words: &str) {
    let start = Instant::now();
    while !h.sees(words) {
        if start.elapsed().as_secs() >= 20 {
            h.shot("/tmp/never.png");
            panic!("{words:?} never came")
        }
        live(h)
    }
}
fn call(tool: &str, args: Value) -> String {
    json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": { "name": tool, "arguments": args } }).to_string()
}
fn shots(h: &mut Harness<Kalka>, name: &str) {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    h.scale = 2.0;
    for (theme, code) in [(Theme::Light, "en"), (Theme::Dark, "fr")] {
        h.app.own.prefs.set(|p| (p.theme, p.language) = (theme, code.into()));
        h.wait(0.3);
        h.shot(&format!("{to}/far-{name}-{code}.png"))
    }
    h.app.own.prefs.set(|p| p.language = "en".into());
    h.wait(0.3)
}

#[test]
fn an_agent_elsewhere_draws_here_once_it_is_let_in() {
    let house = house();
    let home = std::env::temp_dir().join(format!("kalka-remote-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    let mut k = Kalka::new(Arc::new(|| {}));
    k.serve_agents(&home).unwrap();
    k.add(Tab::new(kalka_files::blank(), None));
    let (w, high) = if std::env::var("KALKA_SMALL").is_ok() { (900.0, 560.0) } else { (1440.0, 900.0) };
    let mut h = Harness::new(k, w, high);
    if !h.open_gpu() {
        return;
    }
    h.key(Key::Char(','), Mods::CMD);
    h.click_text("MCP connections");
    h.event(kalka_ui::Event::Move { x: w * 0.6, y: high / 2.0 });
    h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: -4000.0, smooth: false });
    shows(&mut h, "An agent elsewhere");
    h.click_text("An agent elsewhere");
    shows(&mut h, "Off");
    shots(&mut h, "out");
    // Signing in turns it on: that is what the button was for.
    h.click_text("Sign in");
    h.type_text(&house.at);
    h.click_text("Continue");
    shows(&mut h, "Password");
    h.type_text("ada@example.com");
    h.key(Key::Tab, Mods::NONE);
    h.type_text("the right one");
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Agents elsewhere can reach Kalka");
    shows(&mut h, "Never used");
    assert!(h.sees("Claude") && h.sees(&format!("{}/mcp", house.at)) && h.app.own.prefs.remote_agents);

    let hello = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "somebody else", "version": "1" } } }).to_string();
    let (status, session, v) = house.ask(&mut h, "a", "POST", "/mcp", "", &hello);
    assert!(status == 200 && session.len() == 32 && v["result"]["serverInfo"].is_object(), "{status} {session} {v}");
    let (status, _, v) = house.ask(&mut h, "b", "POST", "/mcp", &session, &call("write_html", json!({ "html": "<div style=\"width:390px;height:200px\"><h1>From afar 😀</h1></div>" })));
    assert!(status == 200 && v["result"]["isError"] != true, "{v}");
    let doc = &h.app.tabs[0].edit.doc;
    assert!(doc.outer_html(doc.pages()[0].body).contains("From afar 😀"));
    // It is called what the person let in, not what it says it is.
    assert!(!h.sees("somebody else"));
    shows(&mut h, "Draw a screen or a piece of one");

    // It learns the names of documents, never where they are.
    h.app.own.prefs.set(|p| p.recent.push(Recent { path: home.join("Secret place/Shop.kalka").to_string_lossy().into(), ..Default::default() }));
    let (_, _, v) = house.ask(&mut h, "c", "POST", "/mcp", &session, &call("run_tool", json!({ "name": "open_file", "arguments": {} })));
    assert!(v.to_string().contains("Shop") && !v.to_string().contains("Secret place"), "{v}");
    shows(&mut h, "Open a document you opened before");

    // A picture is long, and goes in parts.
    let (_, _, v) = house.ask(&mut h, "d", "POST", "/mcp", &session, &call("get_screenshot", json!({})));
    assert!(v["result"]["content"].to_string().contains("image/"), "{v}");
    shots(&mut h, "in");
    // Sessions cannot be guessed, and a port of this computer has others.
    for bad in ["1", "2", "0"] {
        assert_eq!(house.ask(&mut h, "e", "POST", "/mcp", bad, &hello).0, 404)
    }
    // Only a phone goes there, and an agent is none.
    assert_eq!(house.ask(&mut h, "f", "GET", "/remote/v1/state", "", "").0, 403);
    assert_eq!(house.ask(&mut h, "g", "DELETE", "/mcp", &session, "").0, 200);
    assert_eq!(house.ask(&mut h, "h", "POST", "/mcp", &session, &hello).0, 404);

    h.click_text("Remove");
    shows(&mut h, "None yet");
    // Another Kalka of the same person takes the line, and this one does not fight for it.
    say(house.line.lock().unwrap().as_mut().unwrap(), 8, &4000u16.to_be_bytes());
    shows(&mut h, "Another Kalka of yours answers them");
    let tickets = || house.asked.lock().unwrap().iter().filter(|a| a.ends_with("relay-ticket")).count();
    assert_eq!(tickets(), 1);
    h.click_text("Answer here");
    shows(&mut h, "Agents elsewhere can reach Kalka");
    // Cut: it comes back by itself.
    house.line.lock().unwrap().take().unwrap().shutdown(std::net::Shutdown::Both).unwrap();
    shows(&mut h, "The connection was cut. Kalka tries again.");
    shows(&mut h, "Agents elsewhere can reach Kalka");
    assert_eq!(tickets(), 3);
    h.click_text("Let them in");
    shows(&mut h, "Off");
    drop(h);
    let _ = std::fs::remove_dir_all(home);
}

const PAGE: &str = "<div style=\"width:390px;height:300px;background:#fff\"><h1>Bread</h1></div>";

#[test]
fn a_phone_follows_the_agents_and_writes_to_them() {
    use service::{begin, stop, tool, words};
    let house = house();
    let home = std::env::temp_dir().join(format!("kalka-phone-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    let draw = json!({ "html": PAGE }).to_string();
    let ask = json!({ "question": "Which color?", "options": [{ "label": "Green", "about": "Calm" }, { "label": "Red" }] }).to_string();
    let (model, _heard, _go) = service::service(vec![
        [begin(), words(0, &["I draw **it**."]), tool(1, "t1", "write_html", &[&draw]), stop("tool_use")].concat(),
        [begin(), tool(0, "t2", kalka_agent::ASK, &[&ask]), stop("tool_use")].concat(),
        [begin(), words(0, &["Green it is."]), stop("end_turn")].concat(),
        [begin(), words(0, &["One moment."]), service::hold(), stop("end_turn")].concat(),
    ]);
    let mut k = Kalka::new(Arc::new(|| {}));
    k.serve_agents(&home).unwrap();
    k.add(Tab::new(kalka_files::blank(), None));
    k.own.prefs.set(|p| {
        p.access = kalka_prefs::Access::Full;
        p.served = vec![kalka_prefs::Served { id: "a".into(), name: "Test model".into(), address: model, speech: kalka_prefs::Speech::Messages, model: "m".into(), sees: true, ..Default::default() }];
        p.design_model = "key:a".into();
        p.recent.push(Recent { path: home.join("Secret place/Old.kalka").to_string_lossy().into(), at: 7 })
    });
    let (w, high) = if std::env::var("KALKA_SMALL").is_ok() { (900.0, 560.0) } else { (1440.0, 900.0) };
    let mut h = Harness::new(k, w, high);
    if !h.open_gpu() {
        return;
    }
    h.key(Key::Char(','), Mods::CMD);
    h.wait(0.5);
    h.event(kalka_ui::Event::Move { x: w * 0.6, y: high / 2.0 });
    h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: -4000.0, smooth: false });
    shows(&mut h, "Let my phone in");
    shots(&mut h, "phone-out");
    // The one beside the phone: that of the account is above it.
    let at = h.find_all("Sign in").pop().unwrap().center();
    h.click(at.0, at.1);
    h.type_text(&house.at);
    h.click_text("Continue");
    shows(&mut h, "Password");
    h.type_text("ada@example.com");
    h.key(Key::Tab, Mods::NONE);
    h.type_text("the right one");
    h.key(Key::Enter, Mods::NONE);
    let words = "Point your phone’s camera at this square, then sign in as you did here.";
    let start = Instant::now();
    while !h.app.own.prefs.remote_phone || house.line.lock().unwrap().is_none() {
        assert!(start.elapsed().as_secs() < 20);
        live(&mut h)
    }
    h.event(kalka_ui::Event::Move { x: w * 0.6, y: high / 2.0 });
    h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: -4000.0, smooth: false });
    shows(&mut h, words);
    assert!(h.sees(&format!("{}/phone", house.at)) && !h.app.own.prefs.remote_agents);
    shots(&mut h, "phone");
    // Letting a phone in lets no agent in, and an agent is no phone.
    assert_eq!(house.ask(&mut h, "z", "POST", "/mcp", "", "{}").0, 404);

    // Nothing is told, and nothing done, before the person said yes here.
    let (status, v) = house.phone(&mut h, "p1", "GET", "state", Value::Null);
    assert!(status == 403 && v["error"] == "not_allowed" && v["documents"].is_null(), "{v}");
    let (status, _) = house.phone(&mut h, "p1", "POST", "talk", json!({ "key": "k0", "new": "Sneaky", "words": "Draw" }));
    assert!(status == 403 && h.app.tabs.len() == 1);
    shows(&mut h, "Allow this phone?");
    assert!(h.sees("iPhone of Ada") && h.sees("0 4 7 1"));
    shots(&mut h, "phone-ask");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("Allow this phone?") && h.app.own.prefs.phones.is_empty());
    h.click_text("Do not allow");
    let (status, v) = house.phone(&mut h, "p1", "GET", "state", Value::Null);
    assert!(status == 403 && v["error"] == "refused" && !h.sees("Allow this phone?"), "{v}");
    assert_eq!(house.phone(&mut h, "p2", "GET", "state", Value::Null).0, 403);
    shows(&mut h, "Allow this phone?");
    h.click_text("Do not allow");
    // Off and on again, it may ask once more.
    h.click_text("Let my phone in");
    live(&mut h);
    house.line.lock().unwrap().take();
    h.click_text("Let my phone in");
    let start = Instant::now();
    while house.line.lock().unwrap().is_none() {
        assert!(start.elapsed().as_secs() < 20);
        live(&mut h)
    }
    assert_eq!(house.phone(&mut h, "p1", "GET", "state", Value::Null).0, 403);
    shows(&mut h, "Allow this phone?");
    h.click_text("Allow");
    live(&mut h);
    h.event(kalka_ui::Event::Move { x: w * 0.6, y: high / 2.0 });
    h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: -4000.0, smooth: false });
    shows(&mut h, "iPhone of Ada");
    shots(&mut h, "phone-in");
    h.key(Key::Esc, Mods::NONE);

    // Everything there is, and no place on the disk.
    let (_, v) = house.phone(&mut h, "p1", "GET", "state", Value::Null);
    let documents = v["documents"].as_array().unwrap();
    assert!(documents.len() == 2 && documents[1]["name"] == "Old" && documents[1]["open"] == false, "{v}");
    assert!(v["models"].as_array().unwrap().iter().any(|m| m["name"] == "Test model") && !v.to_string().contains("Secret place") && v["talks"] == json!([]), "{v}");
    let document = documents[0]["id"].clone();
    // Told once: the next answer waits for something new.
    let quiet = format!("state?after={}&wait=1", v["rev"]);
    assert_eq!(house.phone(&mut h, "p1", "GET", &quiet, Value::Null).0, 204);

    let begins = |key: &str, access: &str| json!({ "key": key, "document": document, "words": "Draw a shop", "access": access });
    assert_eq!(house.phone(&mut h, "p1", "POST", "talk", begins("k1", "king")).1["error"], "unclear");
    // Full access is not given from there.
    let (status, v) = house.phone(&mut h, "p1", "POST", "talk", begins("k2", "full"));
    let talk = v["talk"].as_str().unwrap_or_else(|| panic!("{status} {v}")).to_string();
    // The same thing asked again, by a phone that did not hear, is done once.
    let (_, again) = house.phone(&mut h, "p1", "POST", "talk", begins("k2", "full"));
    assert_eq!(again["talk"], talk);
    let at = format!("talk/{talk}");
    let v = house.phone_sees(&mut h, &at, |v| v["state"] == "asking");
    let parts = v["turns"][0]["parts"].as_array().unwrap();
    let q = parts.iter().find(|p| p["kind"] == "question").unwrap();
    assert!(q["text"] == "Which color?" && q["options"][0]["about"] == "Calm" && q["right"] == false && q["open"] == true, "{v}");
    assert!(parts.iter().any(|p| p["kind"] == "step" && p["state"] == "done") && v["turns"][0]["asked"] == "Draw a shop", "{v}");
    let v = house.phone(&mut h, "p1", "GET", "state", Value::Null).1;
    assert!(v["talks"].as_array().unwrap().len() == 1 && v["talks"][0]["access"] == "auto" && v["waits"][0]["kind"] == "question", "{v}");

    // What it drew, as a picture.
    let canvas = format!("canvas/{}", document.as_str().unwrap());
    let v = house.phone_sees(&mut h, &canvas, |v| v["frames"].as_array().unwrap().iter().any(|f| f["w"] == 390.0));
    let frame = v["frames"].as_array().unwrap().iter().find(|f| f["w"] == 390.0).unwrap();
    assert!(frame["h"] == 300.0, "{frame}");
    let (status, file) = house.phone(&mut h, "p1", "GET", &format!("image/{}?w=300", frame["image"].as_str().unwrap()), Value::Null);
    assert!(status == 200 && file.as_str().is_some_and(|f| f.starts_with("/9j/")), "{status}");
    assert_eq!(house.phone(&mut h, "p1", "GET", "image/b9-9-9", Value::Null).0, 404);

    let answer = |key: &str, question: &Value, label: &str| json!({ "key": key, "question": question, "label": label });
    let to = format!("{at}/answer");
    assert_eq!(house.phone(&mut h, "p1", "POST", &to, answer("k3", &"q9-9".into(), "Green")).1["error"], "answered");
    assert_eq!(house.phone(&mut h, "p1", "POST", &to, answer("k4", &q["id"], "Blue")).1["error"], "unclear");
    assert_eq!(house.phone(&mut h, "p1", "POST", &to, answer("k5", &q["id"], "Green")).0, 200);
    let v = house.phone_sees(&mut h, &at, |v| v["state"] == "rest");
    assert!(v.to_string().contains("Green it is.") && v["turns"][0]["back"] == "can", "{v}");
    assert_eq!(house.phone(&mut h, "p1", "POST", &to, answer("k6", &q["id"], "Red")).1["error"], "answered");

    let turns = |undo: bool, key: &str| json!({ "key": key, "turn": v["turns"][0]["id"], "undo": undo });
    let is_drawn = |h: &Harness<Kalka>| h.app.tabs[0].edit.doc.outer_html(h.app.tabs[0].edit.doc.pages()[0].body).contains("Bread");
    let back = format!("{at}/back");
    assert!(is_drawn(&h));
    assert_eq!(house.phone(&mut h, "p1", "POST", &back, turns(true, "k7")).0, 200);
    assert!(!is_drawn(&h));
    assert_eq!(house.phone(&mut h, "p1", "POST", &back, turns(false, "k8")).0, 200);
    assert!(is_drawn(&h));

    // It writes on, and stops it. Whoever waits hears of it at once.
    let rev = house.phone(&mut h, "p1", "GET", "state", Value::Null).1["rev"].clone();
    assert_eq!(house.phone(&mut h, "p1", "POST", &at, json!({ "key": "k9", "words": "Now a cafe" })).0, 200);
    let (status, v) = house.phone(&mut h, "p1", "GET", &format!("state?after={rev}&wait=20"), Value::Null);
    assert!(status == 200 && v["talks"][0]["state"] == "working", "{v}");
    house.phone_sees(&mut h, &at, |v| v.to_string().contains("One moment."));
    assert_eq!(house.phone(&mut h, "p1", "POST", &format!("{at}/stop"), json!({ "key": "k10" })).0, 200);
    house.phone_sees(&mut h, &at, |v| v["state"] == "rest");

    for (path, body, error) in [("talk/t99", json!({ "key": "a", "words": "Hi" }), "gone"), ("talk", json!({ "words": "no key" }), "unclear"), ("hear", json!({ "key": "b", "audio": "AAAA" }), "unclear"), ("wait/f99", json!({ "key": "c", "do": "seen" }), "gone")] {
        assert_eq!(house.phone(&mut h, "p1", "POST", path, body).1["error"], error, "{path}")
    }
    // A new document, without taking the person away from theirs.
    let (status, v) = house.phone(&mut h, "p1", "POST", "talk", json!({ "key": "k11", "new": "Bakery", "words": "Hello" }));
    assert!(status == 200 && v["document"] != document && h.app.tabs.len() == 2 && h.app.tabs[1].name() == "Bakery" && h.app.tab == 0, "{v}");

    // Sent away, it hears nothing more.
    h.key(Key::Char(','), Mods::CMD);
    h.wait(0.5);
    h.event(kalka_ui::Event::Move { x: w * 0.6, y: high / 2.0 });
    h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: -4000.0, smooth: false });
    shows(&mut h, "Remove");
    h.click_text("Remove");
    assert!(h.app.own.prefs.phones.is_empty());
    assert_eq!(house.phone(&mut h, "p1", "GET", "state", Value::Null).0, 403);
    drop(h);
    let _ = std::fs::remove_dir_all(home);
}

/// With the official server: `KALKA_SERVER=http://localhost:8787 KALKA_WHO="email password"`. The window is there,
/// and answers whoever its owner let in, until the file `KALKA_UNTIL` exists.
#[test]
fn a_real_server() {
    let (Ok(at), Ok(who), Ok(until)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_WHO"), std::env::var("KALKA_UNTIL")) else { return };
    let (email, password) = who.split_once(' ').unwrap();
    let home = std::env::temp_dir().join(format!("kalka-remote-real-{}", std::process::id()));
    let mut k = Kalka::new(Arc::new(|| {}));
    k.serve_agents(&home).unwrap();
    k.add(Tab::new(kalka_files::blank(), None));
    k.own.prefs.set(|p| p.remote_agents = true);
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu());
    h.key(Key::Char(','), Mods::CMD);
    h.click_text("Sign in");
    h.type_text(&at);
    h.click_text("Continue");
    shows(&mut h, "Password");
    h.type_text(email);
    h.key(Key::Tab, Mods::NONE);
    h.type_text(password);
    h.key(Key::Enter, Mods::NONE);
    let start = Instant::now();
    while !std::path::Path::new(&until).exists() && start.elapsed().as_secs() < 100 {
        live(&mut h)
    }
    let doc = &h.app.tabs[0].edit.doc;
    assert!(doc.outer_html(doc.pages()[0].body).contains("From afar"));
    drop(h);
    let _ = std::fs::remove_dir_all(home);
}
