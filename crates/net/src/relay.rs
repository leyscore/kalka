// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The way to this app from elsewhere, through the Kalka server of the person: agents they let in ask there, and
//! the server passes it on by a line the app opened. Nothing of this computer listens to the outside. What is
//! asked is a path and a body, so that others than agents can come by the same way.
use crate::server::line;
use crate::team::list;
use crate::{Heard, Line, Net, Refused, Server, Verb};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// Someone the person let in on their server.
#[derive(Clone, Debug, PartialEq)]
pub struct Guest {
    pub id: String,
    pub name: String,
    /// When it asked something last, in seconds since 1970.
    pub used: Option<i64>,
}
impl Server {
    /// The address to give an agent, and those that are let in. `NotThere` for a server without this.
    pub fn guests(&self, net: &Net) -> Result<(String, Vec<Guest>), Refused> {
        let v = self.call(net, Verb::GET, "/api/me/agents", None)?;
        let url = v["mcpUrl"].as_str().filter(|u| (u.starts_with("https://") || u.starts_with("http://")) && !u.chars().any(char::is_control)).ok_or(Refused::NotThere)?;
        Ok((url.into(), list(&v["grants"], |v, id| Guest { id, name: line(&v["clientName"], "Agent"), used: v["lastUsedAt"].as_i64().map(|t| t / 1000) })))
    }
    /// It is not let in any more.
    pub fn send_away(&self, net: &Net, guest: &str) -> Result<(), Refused> {
        self.call(net, Verb::DELETE, &format!("/api/me/agents/{guest}"), None).map(drop)
    }
    /// Where the line opens, good once and for a moment.
    fn door(&self, net: &Net, me: Option<&Device>) -> Result<String, Refused> {
        let me = me.map_or(json!({}), |d| json!({ "device": { "id": d.id, "name": d.name, "platform": match std::env::consts::OS { "macos" => "mac", o => o } } }));
        let v = self.call(net, Verb::POST, "/api/agents/relay-ticket", Some(me))?;
        let ticket = v["ticket"].as_str().filter(|t| !t.is_empty() && t.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.~".contains(&b))).ok_or(Refused::NotThere)?;
        Ok(format!("ws{}/agents/relay?ticket={ticket}", self.url.strip_prefix("http").ok_or(Refused::NotThere)?))
    }
}

/// This computer among those of the person, for a phone to choose one. Without it, the last one that opened a line
/// is the only one.
#[derive(Clone, Debug, PartialEq)]
pub struct Device {
    /// 16 to 64 letters and digits, always the same.
    pub id: String,
    pub name: String,
}
/// A phone of the person, as their server knows it.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Default)]
pub struct Phone {
    pub id: String,
    pub name: String,
    /// Four digits it shows, for the person to know it by.
    pub code: String,
}

/// Something asked from elsewhere.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Wanted {
    /// `GET`, `POST` or `DELETE`.
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: String,
    /// The guest, as the server knows it.
    pub guest: String,
    pub name: String,
    /// It comes from a phone, not from a guest.
    pub phone: Option<Phone>,
}
impl Wanted {
    pub fn header(&self, name: &str) -> &str {
        self.headers.iter().find(|h| h.0.eq_ignore_ascii_case(name)).map_or("", |h| &h.1)
    }
}
/// What it is answered.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Reply {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: String,
    /// The body is a file, written in Base64.
    pub coded: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Stand {
    #[default]
    Connecting,
    Connected,
    /// It was cut, and tries again by itself.
    Again,
    /// Another Kalka of the same person has the line now.
    Elsewhere,
    /// The session on the server ended.
    Ended,
    /// The server has no such thing, or turned it off.
    Missing,
    /// This computer does not give the key of the session.
    Locked,
}

/// The line, for as long as it is held.
pub struct Relay(Arc<Shared>);
#[derive(Default)]
struct Shared {
    now: Mutex<Now>,
    changed: Condvar,
    busy: AtomicUsize,
}
#[derive(Default)]
struct Now {
    stand: Stand,
    line: Option<Arc<Line>>,
    stopped: bool,
}
type Answers = dyn Fn(Wanted) -> Reply + Send + Sync;

/// As the server closes a line another one took the place of.
const REPLACED: u16 = 4000;
const PING: Duration = Duration::from_secs(20);
const FIRST: Duration = Duration::from_secs(1);
const LAST: Duration = Duration::from_secs(60);
/// Asked at the same time.
const AT_ONCE: usize = 48;
/// A message of the server has a size; longer bodies come and go in parts.
const PART: usize = 200 << 10;
const PARTS: u64 = 64;
const LONGEST: usize = 24 << 20;

impl Relay {
    /// `server` gives the person's server with its key; `answer` is called for each thing asked, on a thread of its
    /// own; `wake` when the stand changed.
    pub fn open(me: Option<Device>, server: impl Fn() -> Option<Server> + Send + 'static, answer: impl Fn(Wanted) -> Reply + Send + Sync + 'static, wake: impl Fn() + Send + 'static) -> Relay {
        let s = Arc::new(Shared::default());
        let mine = s.clone();
        let answer: Arc<Answers> = Arc::new(answer);
        kalka_here::thread::spawn(move || {
            let net = Net::new();
            let mut wait = FIRST;
            loop {
                let end = match server().map(|s| s.door(&net, me.as_ref())) {
                    None => Some(Stand::Locked),
                    Some(Err(Refused::Ended | Refused::Wrong)) => Some(Stand::Ended),
                    Some(Err(Refused::NotThere | Refused::NotAllowed)) => Some(Stand::Missing),
                    Some(Err(_)) => None,
                    Some(Ok(door)) => Line::open(&door).ok().and_then(|l| {
                        let l = Arc::new(l);
                        if !mine.holds(&l) {
                            return None;
                        }
                        wake();
                        wait = FIRST;
                        let code = mine.listen(&l, &answer);
                        (code == REPLACED).then_some(Stand::Elsewhere)
                    }),
                };
                if !mine.ends(end.unwrap_or(Stand::Again)) {
                    return;
                }
                wake();
                if end.is_some() || !mine.rest(wait) {
                    return;
                }
                wait = (wait * 2).min(LAST)
            }
        });
        Relay(s)
    }
    pub fn stand(&self) -> Stand {
        self.0.lock().stand
    }
}
impl Drop for Relay {
    fn drop(&mut self) {
        let line = {
            let mut now = self.0.lock();
            now.stopped = true;
            now.line.take()
        };
        self.0.changed.notify_all();
        if let Some(l) = line {
            l.close()
        }
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Now> {
        self.now.lock().unwrap_or_else(PoisonError::into_inner)
    }
    /// Keeps the line, unless nobody wants it any more.
    fn holds(&self, l: &Arc<Line>) -> bool {
        let mut now = self.lock();
        if !now.stopped {
            (now.line, now.stand) = (Some(l.clone()), Stand::Connected)
        }
        !now.stopped
    }
    fn ends(&self, stand: Stand) -> bool {
        let mut now = self.lock();
        (now.line, now.stand) = (None, stand);
        !now.stopped
    }
    /// Waits, and says whether to go on.
    fn rest(&self, long: Duration) -> bool {
        let now = self.changed.wait_timeout_while(self.lock(), long, |n| !n.stopped);
        !now.unwrap_or_else(PoisonError::into_inner).0.stopped
    }
    /// Until the line ends: the code it ended with.
    fn listen(self: &Arc<Self>, l: &Arc<Line>, answer: &Arc<Answers>) -> u16 {
        let (alive, me) = (Arc::downgrade(l), self.clone());
        // Held weakly: it ends with the line.
        kalka_here::thread::spawn(move || while me.rest(PING) && alive.upgrade().is_some_and(|l| l.ping().is_ok()) {});
        let mut parts = Parts::default();
        loop {
            let said = match l.hear() {
                Ok(Heard::Text(t)) => t,
                Ok(Heard::Closed(code)) => return code,
                Ok(_) => continue,
                Err(_) => return 0,
            };
            let Some((id, w)) = parts.take(&said) else { continue };
            let (l, answer, me) = (l.clone(), answer.clone(), self.clone());
            if self.busy.fetch_add(1, Ordering::Relaxed) >= AT_ONCE {
                self.busy.fetch_sub(1, Ordering::Relaxed);
                say(&l, &id, &problem(503, "Kalka is answering too much at once. Try again in a moment."));
                continue;
            }
            kalka_here::thread::spawn(move || {
                say(&l, &id, &answer(w));
                me.busy.fetch_sub(1, Ordering::Relaxed)
            });
        }
    }
}
/// An answer that says what is wrong, as the server passes it on.
pub fn problem(status: u16, why: &str) -> Reply {
    Reply { status, headers: vec![("content-type".into(), "application/json".into())], body: json!({ "error": why }).to_string(), coded: false }
}

/// Says an answer, in parts when it is long. The server answers by itself when the line was cut meanwhile.
fn say(l: &Line, id: &str, r: &Reply) {
    let headers: serde_json::Map<String, Value> = r.headers.iter().map(|(n, v)| (n.clone(), v.as_str().into())).collect();
    let mut head = json!({ "type": "response", "id": id, "status": r.status, "headers": headers, "base64": r.coded });
    let parts = cut(&r.body);
    match parts[..] {
        [] => head["body"] = "".into(),
        [one] => head["body"] = one.into(),
        _ => head["parts"] = parts.len().into(),
    }
    let _ = l.tell(&head.to_string()).and_then(|_| match parts.len() {
        0 | 1 => Ok(()),
        _ => parts.iter().enumerate().try_for_each(|(i, p)| l.tell(&json!({ "type": "part", "id": id, "index": i, "data": p }).to_string())),
    });
}
fn cut(mut s: &str) -> Vec<&str> {
    let mut all = vec![];
    while !s.is_empty() {
        let (one, rest) = s.split_at(s.floor_char_boundary(PART));
        all.push(one);
        s = rest
    }
    all
}

fn phone(v: &Value) -> Option<Phone> {
    let id = v["id"].as_str().filter(|i| (1..=128).contains(&i.len()) && !i.chars().any(char::is_control))?;
    let code = v["code"].as_str().filter(|c| c.len() == 4 && c.bytes().all(|b| b.is_ascii_digit())).unwrap_or_default();
    Some(Phone { id: id.into(), name: line(&v["name"], "Phone").chars().take(60).collect(), code: code.into() })
}

/// What comes in parts, until all of it is there.
#[derive(Default)]
struct Parts(HashMap<String, Coming>);
struct Coming {
    what: Wanted,
    parts: Vec<Option<Part>>,
    size: usize,
}
#[derive(Clone, Default, Debug, PartialEq)]
struct Part {
    words: String,
    /// Half a letter, at each end: a server cuts where it falls.
    from: Option<u16>,
    to: Option<u16>,
}
impl Parts {
    /// What is whole now, with its number.
    fn take(&mut self, said: &str) -> Option<(String, Wanted)> {
        let (whole, from, to) = without_halves(said);
        let mut v: Value = serde_json::from_str(&whole).ok()?;
        let id = v["id"].as_str().filter(|i| i.len() <= 64)?.to_string();
        let word = |v: &Value| v.as_str().unwrap_or_default().to_string();
        match v["type"].as_str()? {
            "request" => {
                let method = v["method"].as_str().filter(|m| ["GET", "POST", "DELETE"].contains(m))?.into();
                let headers = v["headers"].as_object().into_iter().flatten().filter_map(|(n, v)| Some((n.clone(), v.as_str()?.to_string()))).collect();
                let mut what = Wanted { method, path: word(&v["path"]), headers, body: String::new(), guest: word(&v["agent"]["id"]), name: line(&v["agent"]["name"], ""), phone: phone(&v["phone"]) };
                let Some(n) = v["parts"].as_u64() else {
                    if let Value::String(b) = v["body"].take() {
                        what.body = b
                    }
                    return Some((id, what));
                };
                if (1..=PARTS).contains(&n) && self.0.len() < AT_ONCE {
                    self.0.insert(id, Coming { what, parts: vec![None; n as usize], size: 0 });
                }
                None
            }
            "part" => {
                let c = self.0.get_mut(&id)?;
                let one = c.parts.get_mut(usize::try_from(v["index"].as_u64()?).ok()?)?;
                let Value::String(words) = v["data"].take() else { return None };
                c.size += words.len();
                *one = Some(Part { words, from, to });
                if c.size > LONGEST {
                    self.0.remove(&id);
                    return None;
                }
                if c.parts.iter().any(Option::is_none) {
                    return None;
                }
                let Coming { mut what, parts, .. } = self.0.remove(&id)?;
                let mut half = None;
                for p in parts.into_iter().flatten() {
                    if half.is_some() || p.from.is_some() {
                        what.body.extend(char::decode_utf16(half.into_iter().chain(p.from)).map(|c| c.unwrap_or('\u{fffd}')))
                    }
                    what.body.push_str(&p.words);
                    half = p.to
                }
                Some((id, what))
            }
            _ => None,
        }
    }
}
/// A letter outside the usual ones is two numbers in JavaScript, and a text cut between them is no text here: takes
/// the halves away from both ends of a part.
fn without_halves(said: &str) -> (String, Option<u16>, Option<u16>) {
    const DATA: &str = "\"data\":\"";
    let half = |s: &str, low: bool| {
        let n = u16::from_str_radix(s.strip_prefix("\\u").filter(|h| h.len() == 4)?, 16).ok()?;
        (if low { 0xdc00..=0xdfff } else { 0xd800..=0xdbff }).contains(&n).then_some(n)
    };
    let mut s = said.to_string();
    // In a head, what a guest wrote is whole.
    let Some(at) = s.find(DATA).map(|i| i + DATA.len()).filter(|_| s.starts_with("{\"type\":\"part\"")) else { return (s, None, None) };
    let from = s.get(at..at + 6).and_then(|h| half(h, true));
    if from.is_some() {
        s.replace_range(at..at + 6, "")
    }
    let mut to = None;
    if s.ends_with("\"}") && s.len() >= at + 8 {
        let end = s.len() - 2;
        to = s.get(end - 6..end).and_then(|h| half(h, false));
        // An even number of bars before it: it is not a bar that someone wrote, then `ud83d`.
        if s[at..end.max(6) - 6].bytes().rev().take_while(|b| *b == b'\\').count() % 2 != 0 {
            to = None
        }
        if to.is_some() {
            s.replace_range(end - 6..end, "")
        }
    }
    (s, from, to)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_comes_in_parts_is_put_together() {
        let mut p = Parts::default();
        let head = |n: &str| format!(r#"{{"type":"request","id":"a1","method":"POST","path":"/mcp","headers":{{"mcp-session-id":"s"}},"agent":{{"id":"g","name":"Claude"}},{n}}}"#);
        let (id, w) = p.take(&head(r#""body":"{}""#)).unwrap();
        assert_eq!((id.as_str(), w.path.as_str(), w.body.as_str(), w.header("Mcp-Session-Id"), w.name.as_str()), ("a1", "/mcp", "{}", "s", "Claude"));
        assert_eq!(p.take(&head(r#""parts":3"#)), None);
        // Cut in the middle of a letter, and the last one before the others.
        assert_eq!(p.take(r#"{"type":"part","id":"a1","index":2,"data":"\ude00 end \\ud83d"}"#), None);
        assert_eq!(p.take(r#"{"type":"part","id":"a1","index":0,"data":"one "}"#), None);
        assert_eq!(p.take(r#"{"type":"part","id":"a1","index":7,"data":"no"}"#), None);
        assert_eq!(p.take(r#"{"type":"part","id":"a1","index":1,"data":"two \ud83d"}"#).unwrap().1.body, "one two 😀 end \\ud83d");
        assert_eq!(p.take(r#"{"type":"part","id":"a1","index":1,"data":"again"}"#), None);
        for bad in ["", "{}", "[]", r#"{"type":"request","id":"x","method":"PUT","path":"/"}"#, r#"{"type":"part","id":"zz","index":0,"data":"a"}"#, r#"{"type":"part","id":"a1","index":0,"data":"}"#] {
            assert_eq!(p.take(bad), None, "{bad}")
        }
    }
    #[test]
    fn a_phone_is_known_by_its_id_and_shows_four_digits() {
        let of = |s: &str| Parts::default().take(&format!(r#"{{"type":"request","id":"a","method":"GET","path":"/remote/v1/state","body":"","phone":{s}}}"#)).unwrap().1.phone;
        assert_eq!(of(r#"{"id":"p1","name":"iPhone","code":"0471"}"#), Some(Phone { id: "p1".into(), name: "iPhone".into(), code: "0471".into() }));
        assert_eq!(of(r#"{"id":"p1","code":"<b>1"}"#).unwrap().code, "");
        assert_eq!((of("null"), of(r#"{"id":""}"#), of(r#"{"name":"x"}"#)), (None, None, None))
    }
    #[test]
    fn a_long_answer_is_cut_between_letters() {
        let long = format!("a{}", "é".repeat(PART));
        let parts = cut(&long);
        assert!(parts.len() == 3 && parts.iter().all(|p| p.len() <= PART) && parts.concat() == long);
        assert!(cut("").is_empty())
    }
}
