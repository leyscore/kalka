// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A room without a server: computers that have the same code find each other and talk straight to one
//! another, over WebRTC. Public servers only introduce them, with words closed by the code; what is said
//! in the room never goes through them, and each line between two computers has a key of its own.
//!
//! Two computers whose networks both let nobody in meet through a server that passes on what they say, closed
//! for it as for anybody else. It is asked only once a straight way was tried and not found.
mod code;
mod link;
mod post;
mod stun;
mod turn;

pub use code::Code;
pub use turn::Relay;

use code::{Key, some};
use link::{Did, Link, Locals, Way};
use post::Post;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::net::{SocketAddr, ToSocketAddrs, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use kalka_here::thread;
use kalka_here::Instant;
use std::time::Duration;
use stun::Question;
use turn::Lent;

/// Someone's window in the room.
pub type Peer = String;

/// Who introduces computers to each other. Several, as one may be away: one that all share is enough.
#[derive(Clone, Default, Debug)]
pub struct Ways {
    /// MQTT servers, by the address of their WebSocket.
    pub posts: Vec<String>,
    /// STUN servers, `host:port`.
    pub stun: Vec<String>,
    /// TURN servers, for those who find no straight way.
    pub relays: Vec<Relay>,
    /// Nothing leaves this computer: for trials.
    pub near: bool,
    /// No straight way is tried: for trials.
    pub round: bool,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Heard {
    /// Whether others can be met: nobody that introduces answers, or one does.
    Meets(bool),
    Came(Peer),
    Left(Peer),
    Said(Peer, Vec<u8>),
}

pub(crate) enum Event {
    /// A server that introduces answers, or no more.
    Post(bool),
    /// Something was left there.
    Said(Vec<u8>),
    /// Where a STUN server is.
    Stun(SocketAddr),
    Packet(usize, SocketAddr, Vec<u8>),
    /// A relay lends an address, or not any more.
    Lent(usize, Option<(Lent, SocketAddr)>),
    Say { to: Option<Peer>, what: Vec<u8>, kept: bool },
    Stop,
}

/// While nobody is there, and once somebody is.
const ALONE: Duration = Duration::from_secs(5);
const TOGETHER: Duration = Duration::from_secs(20);
/// How long the address from outside is waited for before the first word.
const OUTSIDE: Duration = Duration::from_secs(2);
/// Two that try longer do not reach each other: they begin again.
const TRY: Duration = Duration::from_secs(20);
/// The same while there is still a way round to ask for.
const FIRST_TRY: Duration = Duration::from_secs(8);
/// A line without a sign of life ends.
const LOST: Duration = Duration::from_secs(8);
/// What was said may take this long to arrive once the room is left.
const LAST: Duration = Duration::from_secs(5);
/// More would be somebody playing tricks.
const MOST: usize = 50;

/// This window's place in a room. Dropped, it leaves once what it said arrived.
pub struct Room {
    tell: Sender<Event>,
    done: Receiver<()>,
    me: Peer,
}
impl Room {
    /// `hear` is called from a thread of the room, and must not wait.
    pub fn open(code: &Code, ways: Ways, hear: impl Fn(Heard) + Send + 'static) -> Room {
        let (tell, told) = channel();
        let (end, done) = channel();
        let (code, mine) = (code.clone(), tell.clone());
        let me: Peer = some::<8>().iter().map(|b| format!("{b:02x}")).collect();
        let name = me.clone();
        let _ = thread::Builder::new().name("peers".into()).spawn(move || {
            Work::new(name, &code, ways, mine, hear).run(&told);
            let _ = end.send(());
        });
        Room { tell, done, me }
    }
    /// How the others call this window.
    pub fn me(&self) -> &str {
        &self.me
    }
    /// To one of those who are there, or to all.
    pub fn say(&self, to: Option<&str>, what: Vec<u8>) {
        let _ = self.tell.send(Event::Say { to: to.map(Into::into), what, kept: true });
    }
    /// To all, now or never: only the last of its kind matters.
    pub fn show(&self, what: Vec<u8>) {
        let _ = self.tell.send(Event::Say { to: None, what, kept: false });
    }
    /// Leaves, and waits until what was said arrived, so long at most.
    pub fn leave(self, most: Duration) {
        let _ = self.tell.send(Event::Stop);
        let _ = self.done.recv_timeout(most);
    }
}
impl Drop for Room {
    fn drop(&mut self) {
        let _ = self.tell.send(Event::Stop);
    }
}

struct Work<H> {
    me: Peer,
    key: Key,
    hear: H,
    posts: Vec<Post>,
    near: bool,
    /// The threads that wait at the sockets go at the next packet.
    over: Arc<AtomicBool>,
    /// How many of them answer.
    answering: usize,
    sockets: Vec<Arc<UdpSocket>>,
    /// STUN servers, with what each was asked.
    stun: Vec<(SocketAddr, Question)>,
    /// What this computer is called from outside, for each socket.
    outside: Vec<Option<SocketAddr>>,
    links: HashMap<Peer, Link>,
    /// Each with whether it was asked, and what it lends.
    relays: Vec<(Relay, bool)>,
    lent: Vec<Option<(Arc<Lent>, SocketAddr)>>,
    round: bool,
    tell: Sender<Event>,
    /// Who was told that this one is here, and when.
    greeted: HashMap<Peer, Instant>,
    ready: Instant,
    next: Instant,
    pinged: Instant,
    stopping: Option<Instant>,
}

/// The address this computer has towards the rest of the world, without a word to anybody.
fn towards(out: &str) -> Option<std::net::IpAddr> {
    let any = if out.starts_with('[') { "[::]:0" } else { "0.0.0.0:0" };
    let s = UdpSocket::bind(any).ok()?;
    s.connect(out).ok()?;
    Some(s.local_addr().ok()?.ip()).filter(|i| !i.is_unspecified())
}

impl<H: Fn(Heard)> Work<H> {
    fn new(me: Peer, code: &Code, ways: Ways, tell: Sender<Event>, hear: H) -> Work<H> {
        let now = Instant::now();
        // One for each kind of address, where the computer has it.
        let sockets: Vec<_> = (if ways.near { &["127.0.0.1:0"][..] } else { &["0.0.0.0:0", "[::]:0"] }).iter().filter_map(|a| UdpSocket::bind(a).ok()).map(Arc::new).collect();
        let over = Arc::new(AtomicBool::new(false));
        for (i, s) in sockets.iter().enumerate() {
            let (s, tell, over) = (s.clone(), tell.clone(), over.clone());
            let _ = thread::Builder::new().name("peers-in".into()).spawn(move || {
                let mut b = vec![0; 2048];
                loop {
                    match s.recv_from(&mut b) {
                        _ if over.load(Ordering::SeqCst) => return,
                        Ok((n, from)) => {
                            if tell.send(Event::Packet(i, from, b[..n].to_vec())).is_err() {
                                return;
                            }
                        }
                        // Windows says here that somebody it wrote to is not there.
                        Err(e) if matches!(e.kind(), std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::Interrupted) => {}
                        Err(_) => return,
                    }
                }
            });
        }
        for s in &ways.stun {
            let (s, tell) = (s.clone(), tell.clone());
            thread::spawn(move || {
                let mut seen = [false; 2];
                for a in s.to_socket_addrs().into_iter().flatten() {
                    if !std::mem::replace(&mut seen[usize::from(a.is_ipv6())], true) {
                        let _ = tell.send(Event::Stun(a));
                    }
                }
            });
        }
        Work {
            me,
            key: code.key(),
            hear,
            posts: ways.posts.into_iter().map(|a| Post::open(a, format!("kalka/{}", code.place()), tell.clone())).collect(),
            near: ways.near,
            over,
            answering: 0,
            outside: vec![None; sockets.len()],
            sockets,
            stun: vec![],
            links: HashMap::new(),
            lent: vec![None; ways.relays.len()],
            relays: ways.relays.into_iter().map(|r| (r, false)).collect(),
            round: ways.round,
            tell,
            greeted: HashMap::new(),
            ready: if ways.stun.is_empty() { now } else { now + OUTSIDE },
            next: now,
            pinged: now,
            stopping: None,
        }
    }

    fn run(mut self, told: &Receiver<Event>) {
        loop {
            let now = Instant::now();
            if self.has_ended(now) {
                break;
            }
            let until = self.links.values().map(|l| l.until).chain([self.next.max(self.ready), self.pinged + Post::EVERY]).chain(self.stopping).min();
            // Something looks at the clock at least this often: a line that is lost, a room that ends.
            let wait = until.map_or(ALONE, |u| u.saturating_duration_since(now)).min(if self.stopping.is_some() { Duration::from_millis(20) } else { Duration::from_secs(1) });
            match told.recv_timeout(wait) {
                Ok(e) => self.take(e),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            self.tend();
        }
        if !self.links.is_empty() {
            self.leave_word(&json!({ "is": "gone" }))
        }
        self.posts.clear();
        self.over.store(true, Ordering::SeqCst);
        for s in &self.sockets {
            if let Ok(a) = s.local_addr() {
                let at = if a.is_ipv6() { "[::1]:0" } else { "127.0.0.1:0" };
                let to: SocketAddr = SocketAddr::new(if a.is_ipv6() { std::net::Ipv6Addr::LOCALHOST.into() } else { std::net::Ipv4Addr::LOCALHOST.into() }, a.port());
                let _ = UdpSocket::bind(at).and_then(|s| s.send_to(&[], to));
            }
        }
    }
    fn has_ended(&mut self, now: Instant) -> bool {
        self.stopping.is_some_and(|until| now >= until || self.links.values_mut().all(|l| !l.is_open() || l.has_said_all()))
    }

    fn take(&mut self, e: Event) {
        match e {
            Event::Post(on) => {
                let before = self.answering;
                self.answering = if on { before + 1 } else { before.saturating_sub(1) };
                if on {
                    // Whoever is there answers.
                    self.next = Instant::now()
                }
                if (before == 0) != (self.answering == 0) || !on && before == 0 {
                    (self.hear)(Heard::Meets(self.answering > 0))
                }
            }
            Event::Said(b) => {
                if let Some(v) = self.key.open(&b).and_then(|b| serde_json::from_slice(&b).ok()) {
                    self.word(&v)
                }
            }
            Event::Stun(a) => {
                self.stun.push((a, Question::new()));
                self.ask_outside()
            }
            Event::Lent(i, at) => {
                let i = i.wrapping_sub(self.sockets.len());
                if let (Some(l), Some(r)) = (self.lent.get_mut(i), self.relays.get_mut(i)) {
                    // Whoever is there is called again, with the new address.
                    self.next = self.next.min(Instant::now());
                    r.1 = at.is_some();
                    *l = at.map(|(l, a)| (Arc::new(l), a))
                }
            }
            Event::Packet(i, from, b) => {
                if let Some(a) = self.stun.iter().find_map(|(_, q)| q.answer(&b)) {
                    if let Some(o) = self.outside.get_mut(i) {
                        if o.is_none() {
                            self.ready = Instant::now()
                        }
                        *o = Some(a)
                    }
                    return;
                }
                let did = self.links.iter_mut().find_map(|(p, l)| Some((p.clone(), l.packet(i, from, &b)?)));
                if let Some((p, did)) = did {
                    self.did(&p, did)
                }
            }
            Event::Say { to, what, kept } => {
                let all: Vec<Peer> = match to {
                    Some(p) => vec![p],
                    None => self.links.keys().cloned().collect(),
                };
                for p in all {
                    if let Some(l) = self.links.get_mut(&p).filter(|l| l.is_open()) {
                        let did = l.say(&what, kept);
                        self.did(&p, did)
                    }
                }
            }
            Event::Stop => self.stopping = Some(Instant::now() + LAST),
        }
    }
    /// What is due by the clock.
    fn tend(&mut self) {
        let now = Instant::now();
        let due: Vec<Peer> = self.links.iter().filter(|(_, l)| l.until <= now).map(|(p, _)| p.clone()).collect();
        for p in due {
            if let Some(l) = self.links.get_mut(&p) {
                let did = l.tick(now);
                self.did(&p, did)
            }
        }
        let most = if self.relays.iter().all(|r| r.1) { TRY } else { FIRST_TRY };
        if self.links.values().any(|l| !l.is_open() && now > l.since + most) {
            self.go_round()
        }
        let gone: Vec<Peer> = self.links.iter().filter(|(_, l)| !l.is_open() && now > l.since + most || l.lost.is_some_and(|s| now > s + LOST)).map(|(p, _)| p.clone()).collect();
        gone.iter().for_each(|p| self.drop_link(p));
        if self.pinged + Post::EVERY <= now {
            self.pinged = now;
            self.posts.iter().for_each(Post::ping);
        }
        if self.next.max(self.ready) <= now {
            let open: Vec<_> = self.links.iter().filter(|(_, l)| l.is_open()).map(|(p, _)| p).collect();
            self.next = now + if open.is_empty() { ALONE } else { TOGETHER };
            if self.answering > 0 && self.stopping.is_none() {
                self.leave_word(&json!({ "is": "here", "with": open }));
                // The router forgets the way after a while.
                self.ask_outside()
            }
            self.greeted.retain(|_, at| *at + TOGETHER > now)
        }
    }
    /// Somebody is there and no straight way was found.
    fn go_round(&mut self) {
        for (i, (r, asked)) in self.relays.iter_mut().enumerate() {
            if !std::mem::replace(asked, true) {
                Lent::ask(r.clone(), self.sockets.len() + i, self.tell.clone())
            }
        }
    }
    fn ask_outside(&self) {
        for (to, q) in &self.stun {
            for s in &self.sockets {
                if s.local_addr().is_ok_and(|a| a.is_ipv6() == to.is_ipv6()) {
                    let _ = s.send_to(&q.bytes(), to);
                }
            }
        }
    }

    // ---- words left for others

    fn leave_word(&self, v: &Value) {
        let mut v = v.clone();
        v["from"] = self.me.clone().into();
        let b = self.key.close(v.to_string().as_bytes());
        self.posts.iter().for_each(|p| p.say(&b))
    }
    /// The same word comes once from each server.
    fn word(&mut self, v: &Value) {
        let Some(from) = v["from"].as_str().filter(|f| *f != self.me && f.len() == 16) else { return };
        if v["to"].as_str().is_some_and(|t| t != self.me) || self.stopping.is_some() {
            return;
        }
        let now = Instant::now();
        let (from, id) = (from.to_string(), v["id"].as_u64().unwrap_or(0));
        match v["is"].as_str() {
            Some("here") => {
                if let Some(l) = self.links.get(&from) {
                    // It lost the line this one still believes in.
                    let forgot = v["with"].as_array().is_some_and(|w| w.iter().all(|w| w.as_str() != Some(&self.me)));
                    if !(forgot && l.is_open() && now > l.since + TRY) {
                        return;
                    }
                    self.drop_link(&from)
                }
                if self.links.len() >= MOST || now < self.ready {
                    return;
                }
                // One of the two calls, the same for both.
                if self.me > from {
                    if let Some((l, words)) = Link::call(self.locals()) {
                        self.leave_word(&json!({ "is": "call", "to": from, "id": l.id, "words": words }));
                        self.links.insert(from, l);
                    }
                } else if self.greeted.get(&from).is_none_or(|at| *at + Duration::from_secs(2) < now) {
                    self.greeted.insert(from.clone(), now);
                    self.leave_word(&json!({ "is": "here", "to": from }))
                }
            }
            Some("call") if from > self.me => {
                if self.links.get(&from).is_some_and(|l| l.id == id) || self.links.len() >= MOST {
                    return;
                }
                if let Some((l, words)) = v["words"].as_str().and_then(|w| Link::answer(self.locals(), id, w)) {
                    self.drop_link(&from);
                    self.leave_word(&json!({ "is": "answer", "to": from, "id": id, "words": words }));
                    self.links.insert(from, l);
                }
            }
            Some("answer") => {
                if let Some(l) = self.links.get_mut(&from).filter(|l| l.id == id)
                    && let Some(w) = v["words"].as_str()
                {
                    let did = l.answered(w);
                    self.did(&from, did)
                }
            }
            Some("gone") => self.drop_link(&from),
            _ => {}
        }
    }
    fn locals(&self) -> Locals {
        let of = |(i, s): (usize, &Arc<UdpSocket>)| {
            let a = s.local_addr().ok()?;
            let ip = if self.near { a.ip() } else if a.is_ipv6() { towards("[2606:4700:4700::1111]:53")? } else { towards("1.1.1.1:53").unwrap_or(std::net::Ipv4Addr::LOCALHOST.into()) };
            Some((Way::Socket(s.clone()), SocketAddr::new(ip, a.port()), self.outside[i])).filter(|_| !self.round)
        };
        let lent = self.lent.iter().map(|l| l.as_ref().map(|(l, a)| (Way::Lent(l.clone()), *a, None)));
        self.sockets.iter().enumerate().map(of).chain(lent).collect()
    }

    fn drop_link(&mut self, p: &Peer) {
        if let Some(l) = self.links.remove(p) {
            if l.is_open() {
                (self.hear)(Heard::Left(p.clone()))
            }
            // It may come back at once.
            self.next = self.next.min(Instant::now() + Duration::from_secs(1))
        }
    }
    fn did(&mut self, p: &Peer, all: Vec<Did>) {
        for d in all {
            match d {
                Did::Open => (self.hear)(Heard::Came(p.clone())),
                Did::Said(b) => (self.hear)(Heard::Said(p.clone(), b)),
                Did::Ended => self.drop_link(p),
            }
        }
    }
}
