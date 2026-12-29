// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A room without a server: the computers of those who are in it talk straight to each other, and each has
//! the whole document. Whoever comes gets it from one who is there. Everyone tells everyone what they do;
//! what somebody missed, because two of them do not reach each other or a line broke, comes from any who has it.
use super::sync::{Joined, Told, number};
use kalka_canvas::Wake;
use kalka_files::Added;
use kalka_peers::{Code, Heard, Relay, Ways};
use kalka_room::wire::Peer;
use kalka_room::{Change, Mirror, UpTo, pack, unpack};
use std::collections::HashMap;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use kalka_here::thread;
use kalka_here::Instant;
use std::time::Duration;

/// Who introduces computers to each other. Nothing of a document goes there, only words closed with the code
/// of the room; they see the address of who asks. Two that find no straight way have what they say passed on by the
/// relay, which cannot read it either. The only place of the app that names them, so that
/// servers of our own can take their place.
pub fn public_ways() -> Ways {
    let of = |all: &[&str]| all.iter().map(|s| s.to_string()).collect();
    Ways {
        posts: of(&["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt"]),
        stun: of(&["stun.l.google.com:19302", "stun.cloudflare.com:3478"]),
        // The same as the official app: open to anyone, its name and word are published.
        relays: vec![Relay { at: "openrelay.metered.ca:443".into(), user: "openrelayproject".into(), word: "openrelayproject".into() }],
        near: false,
        round: false,
    }
}

/// What this app says to another. One that says something else is another version of it.
const VERSION: u8 = 1;
const HELLO: u8 = 1;
const WANT: u8 = 2;
const MISSED: u8 = 3;
const EDITS: u8 = 4;
const FACE: u8 = 5;
const HEARD: u8 = 6;

/// How often each says what it heard of, so that who has more tells it.
const ROUND: Duration = Duration::from_secs(5);

enum In {
    Heard(Heard),
    Edits(Vec<Change>),
    Face(Vec<u8>),
    /// What one of them misses, with all that was heard when it was looked up.
    Missed(Peer, UpTo, Vec<Change>),
    Stop(Sender<()>),
}

/// The window's end. Dropped, it leaves the room once what was said arrived.
pub struct Direct {
    tell: Sender<In>,
}
impl Direct {
    /// `doc` is who this copy is and what it says of its document, for who opens the room. Others get theirs from it.
    pub fn open(code: &Code, ways: Ways, name: String, doc: Option<(u32, Vec<Change>)>, wake: Wake) -> (Direct, Receiver<Told>) {
        let (tell, heard) = channel();
        let (out, told) = channel();
        let (code, back) = (code.clone(), tell.clone());
        let _ = thread::Builder::new().name("direct".into()).spawn(move || {
            let room = kalka_peers::Room::open(&code, ways, move |h| _ = back.send(In::Heard(h)));
            let mut known = UpTo::default();
            let (by, has) = doc.map_or((number(), false), |(by, all)| {
                known.hear(&all);
                (by, true)
            });
            Work { room, name, by, has, known, others: HashMap::new(), from: None, tell: out, wake }.run(&heard)
        });
        (Direct { tell }, told)
    }
    pub fn edits(&self, all: &[Change]) {
        let _ = self.tell.send(In::Edits(all.to_vec()));
    }
    pub fn face(&self, what: &[u8]) {
        let _ = self.tell.send(In::Face(what.to_vec()));
    }
    pub fn missed(&self, to: Peer, mine: UpTo, all: Vec<Change>) {
        let _ = self.tell.send(In::Missed(to, mine, all));
    }
    /// Leaves, and waits until what was said arrived, until then at most.
    pub fn leave(&self, until: Instant) {
        let (done, end) = channel();
        let _ = self.tell.send(In::Stop(done));
        let _ = end.recv_timeout(until.saturating_duration_since(Instant::now()));
    }
}
impl Drop for Direct {
    fn drop(&mut self) {
        let _ = self.tell.send(In::Stop(channel().0));
    }
}

#[derive(Default)]
struct Other {
    /// It speaks as this one does.
    speaks: bool,
    has: bool,
    known: UpTo,
    name: String,
    /// All it had when we met is here: what it says since makes sense.
    is_heard: bool,
    /// How many times in a row it missed something, and how many are waited before it is told again.
    behind: u32,
    patience: u32,
}

struct Work {
    room: kalka_peers::Room,
    name: String,
    by: u32,
    /// The window has the document.
    has: bool,
    known: UpTo,
    others: HashMap<Peer, Other>,
    /// Who was asked for the document.
    from: Option<Peer>,
    tell: Sender<Told>,
    wake: Wake,
}
impl Work {
    fn run(mut self, heard: &Receiver<In>) {
        let mut next = Instant::now() + ROUND;
        if self.has {
            self.tell(Told::Here(self.room.me().into(), vec![]))
        }
        loop {
            match heard.recv_timeout(next.saturating_duration_since(Instant::now())) {
                Ok(In::Stop(done)) => {
                    self.room.leave(Duration::from_secs(5));
                    let _ = done.send(());
                    return;
                }
                Ok(i) => self.take(i),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if Instant::now() >= next {
                next = Instant::now() + ROUND;
                if self.has && !self.others.is_empty() {
                    self.room.say(None, said(HEARD, &[&self.known.bytes()]))
                }
            }
        }
    }
    fn tell(&self, t: Told) {
        if self.tell.send(t).is_ok() {
            (self.wake)()
        }
    }
    fn hello(&self, to: Option<&str>) {
        let name = self.name.as_bytes();
        let name = &name[..name.len().min(usize::from(u16::MAX))];
        self.room.say(to, said(HELLO, &[&[VERSION, u8::from(self.has)], &(name.len() as u16).to_be_bytes(), name, &self.known.bytes()]))
    }
    /// The window looks up what one of them misses.
    fn look_up(&self, p: &Peer, known: UpTo) {
        self.tell(Told::Misses(p.clone(), known, self.known.clone()))
    }
    fn take(&mut self, i: In) {
        match i {
            In::Stop(_) => {}
            In::Edits(all) => {
                self.known.hear(&all);
                self.room.say(None, said(EDITS, &[&packed(&all)]))
            }
            In::Face(b) => self.room.show(said(FACE, &[&b])),
            In::Missed(p, mut mine, all) => {
                // What this person did went out before.
                mine.join_one(&self.known, self.by);
                let known = mine.bytes();
                self.room.say(Some(&p), said(MISSED, &[&(known.len() as u32).to_be_bytes(), &known, &packed(&all)]))
            }
            In::Heard(Heard::Meets(on)) => self.tell(Told::Meets(on)),
            In::Heard(Heard::Came(p)) => {
                self.hello(Some(&p));
                self.others.insert(p.clone(), Other::default());
                self.tell(Told::Came(p))
            }
            In::Heard(Heard::Left(p)) => {
                self.others.remove(&p);
                if self.from.as_ref() == Some(&p) {
                    self.from = None;
                    self.ask()
                }
                self.tell(Told::Left(p))
            }
            // What makes no sense is passed over.
            In::Heard(Heard::Said(p, b)) => _ = self.said(p, &b),
        }
    }
    /// Asks one of those who have the document for it.
    fn ask(&mut self) {
        if self.has || self.from.is_some() {
            return;
        }
        if let Some((p, _)) = self.others.iter().find(|o| o.1.has) {
            self.room.say(Some(p), vec![WANT]);
            self.from = Some(p.clone())
        }
    }
    fn said(&mut self, p: Peer, b: &[u8]) -> Option<()> {
        let (kind, b) = b.split_first()?;
        let o = self.others.get_mut(&p)?;
        if *kind == HELLO {
            let ([version, has, a, z], rest) = b.split_first_chunk::<4>()?;
            if *version != VERSION {
                return None;
            }
            let (name, known) = rest.split_at_checked(usize::from(u16::from_be_bytes([*a, *z])))?;
            (o.known, o.name) = (UpTo::read(known)?, String::from_utf8_lossy(name).into_owned());
            (o.speaks, o.has) = (true, *has == 1);
            if self.has && o.has {
                let known = o.known.clone();
                self.look_up(&p, known)
            }
            self.ask();
            return Some(());
        }
        if !o.speaks {
            return None;
        }
        match *kind {
            WANT if self.has => self.look_up(&p, UpTo::default()),
            MISSED => {
                let (n, rest) = b.split_first_chunk::<4>()?;
                let (known, all) = rest.split_at_checked(usize::try_from(u32::from_be_bytes(*n)).ok()?)?;
                let (known, all) = (UpTo::read(known)?, unpacked(all));
                if self.has {
                    let all = all?;
                    o.is_heard = true;
                    self.known.join(&known);
                    self.known.hear(&all);
                    return Some(self.tell(Told::Edits(all)));
                }
                if self.from.as_ref() != Some(&p) {
                    return None;
                }
                let Some((mut doc, mirror)) = all.and_then(|a| Mirror::open(&a, self.by)) else {
                    // Another may have it whole.
                    o.has = false;
                    self.from = None;
                    self.ask();
                    return None;
                };
                o.is_heard = true;
                doc.name = o.name.clone();
                (self.name, self.known, self.has) = (o.name.clone(), known, true);
                let added: Added = mirror.pictures().map(|(f, b)| (f.to_string(), b.clone())).collect();
                self.tell(Told::Doc(Box::new(Joined { doc, mirror, added, first: vec![] })));
                self.tell(Told::Here(self.room.me().into(), self.others.keys().cloned().collect()));
                self.hello(None);
                let all: Vec<(Peer, UpTo)> = self.others.iter().filter(|o| o.1.has).map(|(p, o)| (p.clone(), o.known.clone())).collect();
                for (p, known) in all {
                    self.look_up(&p, known)
                }
            }
            EDITS if self.has && o.is_heard => {
                let all = unpack(b)?;
                self.known.hear(&all);
                self.tell(Told::Edits(all))
            }
            FACE => self.tell(Told::Face(p, b.to_vec())),
            HEARD if self.has && o.has => {
                let known = UpTo::read(b)?;
                if !self.known.is_past(&known, self.by) {
                    (o.behind, o.patience) = (0, 2);
                    return Some(());
                }
                // It may still be on its way from who said it: a picture takes a while.
                o.behind += 1;
                if o.behind >= o.patience.max(2) {
                    (o.behind, o.patience) = (0, (o.patience.max(2) * 2).min(24));
                    self.look_up(&p, known)
                }
            }
            _ => {}
        }
        Some(())
    }
}
fn said(kind: u8, parts: &[&[u8]]) -> Vec<u8> {
    [&[kind][..], &parts.concat()].concat()
}
/// One message: what is said at once is heard at once.
fn packed(all: &[Change]) -> Vec<u8> {
    pack(all, usize::MAX).pop().unwrap_or_default()
}
fn unpacked(b: &[u8]) -> Option<Vec<Change>> {
    if b.is_empty() { Some(vec![]) } else { unpack(b) }
}
