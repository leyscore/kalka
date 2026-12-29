// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Servers of this computer that answer as the real ones do.
use serde_json::Value;
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::{Arc, Mutex};

pub type Said = (u16, Vec<(&'static str, String)>, String);
pub fn ok(v: Value) -> Said {
    (200, vec![("content-type", "application/json".into())], v.to_string())
}
/// A server that answers a line such as `GET /a?b=1` and its body; what it was asked is kept, headers too.
pub fn server(answer: impl Fn(&str, &Value, &str) -> Said + Send + 'static) -> (String, Arc<Mutex<Vec<String>>>) {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let asked = Arc::new(Mutex::new(vec![]));
    let log = asked.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") && r.read_line(&mut head).unwrap() > 0 {}
            let low = head.to_ascii_lowercase();
            let size = low.lines().find_map(|l| l.strip_prefix("content-length: ")?.parse().ok()).unwrap_or(0);
            let mut body = vec![0; size];
            r.read_exact(&mut body).unwrap();
            let line = head.lines().next().unwrap_or_default().trim_end_matches(" HTTP/1.1").to_string();
            let body: Value = serde_json::from_slice(&body).unwrap_or_default();
            log.lock().unwrap().push(format!("{line}\n{low}\n{body}"));
            let (status, more, said) = answer(&line, &body, &low);
            let more: String = more.iter().map(|(n, v)| format!("{n}: {v}\r\n")).collect();
            let _ = write!(s, "HTTP/1.1 {status} X\r\n{more}content-length: {}\r\nconnection: close\r\n\r\n{said}", said.len());
        }
    });
    if std::env::var_os("KALKA_SERVE").is_some() {
        println!("serves {at}")
    }
    (at, asked)
}
/// `KALKA_SERVE=1`, with `--nocapture`: stays there for the screens of the app, whose trials say how to ask.
pub fn stays<T>(open: impl FnOnce() -> T) {
    if std::env::var_os("KALKA_SERVE").is_some() {
        let _held = open();
        loop {
            std::thread::park()
        }
    }
}
