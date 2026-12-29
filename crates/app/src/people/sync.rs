// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The line to a shared document: a thread that opens it, hears what the others say, and opens it again each
//! time it breaks. What this window says waits here until the server has it.
use super::direct::Direct;
use crate::server::Place;
use kalka_canvas::Wake;
use kalka_doc::Doc;
use kalka_files::{Added, from_bytes};
use kalka_net::{Error, Heard, Line, Net, Refused, Server, Ticket};
use kalka_room::wire::{self, Frame, Load, Peer, Queued};
use kalka_room::{Change, Mirror, UpTo, pack, unpack};
use std::collections::VecDeque;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use kalka_here::{Instant, ring, thread, wait};
use std::time::Duration;

/// The server hears about us this often, and tells that what was said arrived.
const PING: Duration = Duration::from_secs(20);
/// Between two questions whether what was said arrived.
const SURE: Duration = Duration::from_millis(500);
/// Under what the server and those on the way take as one message.
const PIECE: usize = 900_000;
/// How long what was said may take to arrive once its document is closed.
const LAST: Duration = Duration::from_secs(20);

pub enum Told {
    /// The document as the room has it.
    Doc(Box<Joined>),
    /// All of it, again, after the line broke.
    Again(Vec<Change>),
    Edits(Vec<Change>),
    /// Who is there, this window by its first name.
    Here(Peer, Vec<Peer>),
    Came(Peer),
    Left(Peer),
    Face(Peer, Vec<u8>),
    Comment(Queued),
    /// A version of the file waits to be put in place.
    Pending,
    /// The server wants the whole, which counts what came before this number.
    Compact(u32),
    /// Whether this person may only look, as each line begins.
    Looks(bool),
    /// One of those in a room without a server misses something: what it heard, and what was heard here.
    Misses(Peer, UpTo, UpTo),
    /// Whether others can find this room, when it has no server.
    Meets(bool),
    /// The line broke. It is being opened again.
    Away,
    Ended(End),
}
pub struct Joined {
    pub doc: Doc,
    pub mirror: Mirror,
    /// The pictures and fonts of its file.
    pub added: Added,
    /// What the room does not know yet.
    pub first: Vec<Change>,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum End {
    /// Nobody is signed in there any more.
    SignedOut,
    /// It was deleted.
    Gone,
    /// This person may not open it any more.
    NotAllowed,
    /// People have it open in the official app, whose rooms hold a document in another way.
    Foreign,
    /// What is there is no document.
    Broken,
}

#[derive(Default)]
struct Queue {
    /// What the server may not have yet, the first said first. `sent` went out on the line there is.
    waiting: VecDeque<Arc<[u8]>>,
    sent: usize,
    /// How many of them had gone when the server was last asked, which it did not answer yet.
    asked: Option<usize>,
    /// Where this person is. Only the last matters.
    face: Option<Vec<u8>>,
    stopped: bool,
    /// The document is closing: whether all arrived is asked at once.
    leaving: bool,
}
struct Shared {
    queue: Mutex<Queue>,
    more: Condvar,
    line: Mutex<Option<Arc<Line>>>,
    net: Net,
}
/// A panic elsewhere leaves nothing half done here that matters.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}
impl Shared {
    fn stop(&self) {
        lock(&self.queue).stopped = true;
        self.net.stop();
        if let Some(l) = &*lock(&self.line) {
            l.close()
        }
        ring(&self.more)
    }
    fn flush(&self, until: Instant) -> bool {
        let mut q = lock(&self.queue);
        q.leaving = true;
        ring(&self.more);
        while let Some(left) = until.checked_duration_since(Instant::now()).filter(|_| !q.waiting.is_empty() && !q.stopped) {
            q = wait(&self.more, &self.queue, q, left)
        }
        q.waiting.is_empty()
    }
    fn is_stopped(&self) -> bool {
        lock(&self.queue).stopped
    }
}

/// The window's end. Dropped, the line closes.
pub struct Sync {
    way: Way,
    pub told: Receiver<Told>,
}
enum Way {
    Server(Arc<Shared>),
    /// Straight to the others.
    Direct(Direct),
}
impl Sync {
    /// `had` is all this computer knew of the room, with what never arrived there.
    pub fn open(place: Place, id: String, had: Option<Vec<Change>>, wake: Wake) -> Sync {
        let shared = Arc::new(Shared { queue: Mutex::default(), more: Condvar::new(), line: Mutex::new(None), net: Net::new() });
        let (tell, told) = channel();
        let w = Worker { shared: shared.clone(), place, id, had, opened: false, tell, wake };
        let _ = thread::Builder::new().name("room".into()).spawn(move || w.run());
        Sync { way: Way::Server(shared), told }
    }
    pub fn direct((d, told): (Direct, Receiver<Told>)) -> Sync {
        Sync { way: Way::Direct(d), told }
    }
    pub fn edits(&self, all: &[Change]) {
        match &self.way {
            Way::Server(_) => self.keep(pack(all, PIECE).iter().map(|b| wire::say(wire::EDITS, "", b))),
            Way::Direct(d) => d.edits(all),
        }
    }
    /// What one of those in a room without a server misses.
    pub fn missed(&self, to: Peer, mine: UpTo, all: Vec<Change>) {
        if let Way::Direct(d) = &self.way {
            d.missed(to, mine, all)
        }
    }
    pub fn comment(&self, ops: &str) {
        self.keep([wire::say(wire::COMMENT, wire::SERVER, ops.as_bytes())])
    }
    /// These comments are in the document: call it after the edits that put them there.
    pub fn comments_done(&self, ids: &[String]) {
        self.keep([wire::say(wire::COMMENT_DONE, wire::SERVER, ids.join("\n").as_bytes())])
    }
    pub fn whole(&self, number: u32, all: &[Change]) {
        self.keep(pack(all, usize::MAX).iter().map(|b| wire::snapshot(number, b)))
    }
    /// For the server.
    fn keep(&self, all: impl IntoIterator<Item = Vec<u8>>) {
        if let Way::Server(s) = &self.way {
            lock(&s.queue).waiting.extend(all.into_iter().map(Arc::from));
            ring(&s.more)
        }
    }
    pub fn face(&self, what: &[u8]) {
        match &self.way {
            Way::Server(s) => {
                lock(&s.queue).face = Some(wire::say(wire::PEOPLE, "", what));
                ring(&s.more)
            }
            Way::Direct(d) => d.face(what),
        }
    }
    /// The server has everything that was said.
    pub fn has_all(&self) -> bool {
        match &self.way {
            Way::Server(s) => lock(&s.queue).waiting.is_empty(),
            Way::Direct(_) => true,
        }
    }
    /// Waits until everything arrived, until then at most.
    pub fn flush(&self, until: Instant) -> bool {
        match &self.way {
            Way::Server(s) => s.flush(until),
            Way::Direct(d) => {
                d.leave(until);
                true
            }
        }
    }
}
impl Drop for Sync {
    /// What was said still arrives.
    fn drop(&mut self) {
        let Way::Server(shared) = &self.way else { return };
        let shared = shared.clone();
        if self.has_all() {
            return shared.stop();
        }
        thread::spawn(move || {
            shared.flush(Instant::now() + LAST);
            shared.stop()
        });
    }
}

/// Why a line ended.
enum Over {
    /// It may work again in a moment.
    Broke,
    For(End),
}
impl From<Error> for Over {
    fn from(_: Error) -> Over {
        Over::Broke
    }
}
impl From<Refused> for Over {
    fn from(r: Refused) -> Over {
        match r {
            Refused::Ended => Over::For(End::SignedOut),
            Refused::NotAllowed | Refused::Off => Over::For(End::NotAllowed),
            Refused::NotThere => Over::For(End::Gone),
            _ => Over::Broke,
        }
    }
}

struct Worker {
    shared: Arc<Shared>,
    place: Place,
    id: String,
    had: Option<Vec<Change>>,
    /// The window has the document.
    opened: bool,
    tell: Sender<Told>,
    wake: Wake,
}
impl Worker {
    fn tell(&self, t: Told) {
        if self.tell.send(t).is_ok() {
            (self.wake)()
        }
    }
    fn run(mut self) {
        let mut rest = 1;
        while !self.shared.is_stopped() {
            let since = Instant::now();
            let over = self.once();
            *lock(&self.shared.line) = None;
            if self.shared.is_stopped() {
                return;
            }
            match over {
                Over::For(e) => return self.tell(Told::Ended(e)),
                Over::Broke => self.tell(Told::Away),
            }
            if since.elapsed() > PING {
                rest = 1
            }
            let until = Instant::now() + Duration::from_secs(rest);
            let mut q = lock(&self.shared.queue);
            while let Some(left) = until.checked_duration_since(Instant::now()).filter(|_| !q.stopped) {
                q = wait(&self.shared.more, &self.shared.queue, q, left)
            }
            rest = (rest * 2).min(30)
        }
    }
    /// One line, from its beginning to its end.
    fn once(&mut self) -> Over {
        match self.talk() {
            Ok(never) => match never {},
            Err(o) => o,
        }
    }
    fn talk(&mut self) -> Result<std::convert::Infallible, Over> {
        let server = self.place.open().map_err(|_| Over::For(End::SignedOut))?;
        let Ticket { url, looks } = server.ticket(&self.shared.net, &self.id)?;
        let line = Arc::new(Line::open(&url)?);
        *lock(&self.shared.line) = Some(line.clone());
        if self.shared.is_stopped() {
            return Err(Over::Broke);
        }
        // What the room is. Whatever else comes meanwhile is for after.
        let (mut whole, mut later, mut after) = (vec![], vec![], vec![]);
        loop {
            let Heard::Bytes(b) = self.hear(&line)? else { continue };
            match wire::read(&b) {
                Some(Frame::Said { channel, what, .. }) if channel == wire::LOAD => match wire::load(&what) {
                    Some(Load::Snapshot(b)) => whole.extend_from_slice(b),
                    Some(Load::Edits(b)) => later.extend(unpack(b).ok_or(Over::For(End::Foreign))?),
                    Some(Load::Done) => break,
                    None => {}
                },
                Some(f) => after.push(f),
                None => {}
            }
        }
        let mut all = if whole.is_empty() { vec![] } else { wire::whole(&whole).and_then(|b| unpack(&b)).ok_or(Over::For(End::Foreign))? };
        all.extend(later);
        self.tell(Told::Looks(looks));
        if self.opened {
            self.tell(Told::Again(all))
        } else {
            let joined = self.join(&server, &all, looks)?;
            self.tell(Told::Doc(Box::new(joined)))
        }
        self.opened = true;
        for f in after {
            self.frame(f)?
        }
        {
            let mut q = lock(&self.shared.queue);
            (q.sent, q.asked) = (0, None)
        }
        let shared = &*self.shared;
        // Not a scope: in a browser, one does each piece of its work as it is given.
        let (also, of) = (self.shared.clone(), line.clone());
        let writes = thread::spawn(move || write(&also, &of));
        let over = loop {
            match self.hear(&line) {
                Ok(Heard::Bytes(b)) => {
                    if let Some(Err(o)) = wire::read(&b).map(|f| self.frame(f)) {
                        break o;
                    }
                }
                Ok(Heard::Pong) => {
                    let mut q = lock(&shared.queue);
                    if let Some(n) = q.asked.take() {
                        q.waiting.drain(..n);
                        q.sent -= n;
                        if q.waiting.is_empty() {
                            // The window may be waiting for it to close.
                            (self.wake)()
                        }
                    }
                    drop(q);
                    ring(&shared.more)
                }
                Ok(_) => {}
                Err(o) => break o,
            }
        };
        line.close();
        // Whoever writes is waiting, or about to look.
        drop(lock(&shared.queue));
        ring(&shared.more);
        let _ = writes.join();
        Err(over)
    }
    fn hear(&self, line: &Line) -> Result<Heard, Over> {
        match line.hear()? {
            Heard::Closed(4401) => Err(Over::For(End::NotAllowed)),
            Heard::Closed(4404) => Err(Over::For(End::Gone)),
            Heard::Closed(_) => Err(Over::Broke),
            h => Ok(h),
        }
    }
    fn frame(&self, f: Frame) -> Result<(), Over> {
        let of = match f {
            Frame::Welcome { me, others } => Told::Here(me, others.into_iter().filter(|o| o != wire::SERVER).collect()),
            Frame::Came(p) => Told::Came(p),
            Frame::Left(p) => Told::Left(p),
            Frame::Said { channel, by, what } => {
                // The server alone speaks on these.
                let server = by == wire::SERVER;
                match channel.as_str() {
                    wire::EDITS => match unpack(&what) {
                        Some(c) => Told::Edits(c),
                        None => return Err(Over::For(End::Foreign)),
                    },
                    wire::PEOPLE => Told::Face(by, what),
                    wire::COMMENT if server => match wire::queued(&what) {
                        Some(q) => Told::Comment(q),
                        None => return Ok(()),
                    },
                    wire::PENDING if server => Told::Pending,
                    wire::COMPACT if server => match what.try_into() {
                        Ok(n) => Told::Compact(u32::from_be_bytes(n)),
                        Err(_) => return Ok(()),
                    },
                    _ => return Ok(()),
                }
            }
        };
        self.tell(of);
        Ok(())
    }

    /// The document, with the pictures and fonts of the file the server keeps.
    fn join(&self, server: &Server, all: &[Change], looks: bool) -> Result<Joined, Over> {
        let net = &self.shared.net;
        let read = |b: &[u8]| from_bytes("", b).map_err(|_| Over::For(End::Broken));
        let file = server.file(net, &self.id)?.map(|b| read(&b)).transpose()?;
        let (saved, added) = file.map_or_else(|| (kalka_files::blank(), Added::new()), |(d, _, a)| (d, a));
        let by = number();
        let had = self.had.clone();
        // A version put there from outside the room: one of its editors makes it the document.
        let pending = |put: &mut dyn FnMut(Doc)| -> Result<(), Over> {
            if !looks
                && let Some((version, b)) = server.pending(net, &self.id)?
                && server.take_pending(net, &self.id, &version)?
            {
                put(read(&b)?.0)
            }
            Ok(())
        };
        if all.is_empty() && had.is_none() {
            pending(&mut |_| {})?;
            let (mirror, first) = Mirror::first(&saved, by);
            return Ok(Joined { doc: saved, mirror, added, first: if looks { vec![] } else { first } });
        }
        let (mut doc, mut mirror) = Mirror::open(had.as_deref().unwrap_or(all), by).ok_or(Over::For(End::Broken))?;
        let mut first = vec![];
        if had.is_some() && !looks {
            mirror.apply(&mut doc, all, None);
            first = mirror.whole(&doc)
        }
        pending(&mut |new| {
            put(&mut doc, &new);
            first.extend(mirror.changes(&doc));
            doc.start_history()
        })?;
        Ok(Joined { doc, mirror, added, first })
    }
}
/// Makes a document what another state of it is.
pub fn put(d: &mut Doc, new: &Doc) {
    let c = kalka_versions::compare(d, new);
    kalka_versions::bring(d, new, &c, None, "Take the version of the server");
}
/// Who this copy is among those in the room: a number nobody else has.
pub(super) fn number() -> u32 {
    use std::hash::{BuildHasher, RandomState};
    (RandomState::new().hash_one(Instant::now()) as u32).max(1)
}

/// Says what waits, until the line ends.
fn write(shared: &Shared, line: &Line) {
    let mut pinged = Instant::now();
    loop {
        let mut q = lock(&shared.queue);
        let next = loop {
            if q.stopped || line.is_closed() {
                return;
            }
            if let Some(b) = q.waiting.get(q.sent).cloned() {
                q.sent += 1;
                break Some(b);
            }
            if let Some(f) = q.face.take() {
                break Some(f.into());
            }
            let due = pinged + if q.sent == 0 || q.asked.is_some() { PING } else if q.leaving { Duration::ZERO } else { SURE };
            let Some(left) = due.checked_duration_since(Instant::now()).filter(|l| !l.is_zero()) else {
                // One question at a time tells what arrived; one that goes unanswered ends the line.
                if q.asked.is_none() {
                    q.asked = Some(q.sent)
                }
                break None;
            };
            q = wait(&shared.more, &shared.queue, q, left)
        };
        drop(q);
        let done = match next {
            Some(b) => line.say(&b),
            None => {
                pinged = Instant::now();
                line.ping()
            }
        };
        if done.is_err() {
            // Whoever hears finds out too.
            return line.close();
        }
    }
}
