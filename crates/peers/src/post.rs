// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where computers that do not know each other yet leave each other a word: a topic of public MQTT
//! servers. Only what is closed with the key of the room goes there. MQTT 3.1.1, the little of it that
//! this takes.
use crate::Event;
use crate::code::some;
use kalka_net::{Heard, Line};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, PoisonError};
use kalka_here::thread;
use kalka_here::Instant;
use std::time::Duration;

/// A server closes a line that says nothing for longer than `ALIVE`.
const PING: Duration = Duration::from_secs(20);
const ALIVE: u16 = 60;

/// One server. The line opens again when it breaks.
pub(crate) struct Post {
    line: Arc<Mutex<Option<Arc<Line>>>>,
    topic: String,
    stopped: Arc<AtomicBool>,
}
impl Post {
    pub fn open(address: String, topic: String, tell: Sender<Event>) -> Post {
        let (line, stopped) = (Arc::new(Mutex::new(None)), Arc::new(AtomicBool::new(false)));
        let (l, s, t) = (line.clone(), stopped.clone(), topic.clone());
        let _ = thread::Builder::new().name("post".into()).spawn(move || {
            let mut wait = 1;
            while !s.load(Ordering::SeqCst) {
                let since = Instant::now();
                hear(&address, &t, &l, &tell, &s);
                if let Some(l) = lock(&l).take() {
                    l.close()
                }
                let _ = tell.send(Event::Post(false));
                wait = if since.elapsed() > PING { 1 } else { (wait * 2).min(30) };
                let until = Instant::now() + Duration::from_secs(wait);
                while !s.load(Ordering::SeqCst) && Instant::now() < until {
                    thread::park_timeout(until.saturating_duration_since(Instant::now()).min(Duration::from_millis(500)))
                }
            }
        });
        Post { line, topic, stopped }
    }
    pub fn say(&self, what: &[u8]) {
        let line = lock(&self.line).clone();
        if let Some(l) = line {
            let _ = l.say(&packet(0x30, &[&text(&self.topic)[..], what].concat()));
        }
    }
    /// The server stays silent when nobody says anything.
    pub fn ping(&self) {
        let line = lock(&self.line).clone();
        if let Some(l) = line {
            let _ = l.say(&[0xc0, 0]);
        }
    }
    pub const EVERY: Duration = PING;
}
impl Drop for Post {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::SeqCst);
        if let Some(l) = lock(&self.line).take() {
            let _ = l.say(&[0xe0, 0]);
            l.close()
        }
    }
}
fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One line, from its beginning to its end.
fn hear(address: &str, topic: &str, place: &Mutex<Option<Arc<Line>>>, tell: &Sender<Event>, stopped: &AtomicBool) -> Option<()> {
    let line = Arc::new(Line::open_for(address, Some("mqtt")).ok()?);
    let id: String = some::<10>().iter().map(|b| format!("{b:02x}")).collect();
    // A new session, without a name nor a password.
    let hello = [&text("MQTT")[..], &[4, 2], &ALIVE.to_be_bytes(), &text(&id)].concat();
    line.say(&packet(0x10, &hello)).ok()?;
    let mut came = vec![];
    while !stopped.load(Ordering::SeqCst) {
        let Heard::Bytes(b) = line.hear().ok()? else { continue };
        came.extend(b);
        while let Some((kind, body)) = take(&mut came)? {
            match kind >> 4 {
                2 if body.get(1) == Some(&0) => line.say(&packet(0x82, &[&[0, 1][..], &text(topic), &[0]].concat())).ok()?,
                2 => return None,
                9 if body.get(2).is_some_and(|b| *b < 128) => {
                    *lock(place) = Some(line.clone());
                    // Dropped just now: nobody will close it.
                    if stopped.load(Ordering::SeqCst) {
                        return None;
                    }
                    tell.send(Event::Post(true)).ok()?
                }
                9 => return None,
                3 => {
                    let (n, rest) = body.split_first_chunk::<2>()?;
                    let rest = rest.get(usize::from(u16::from_be_bytes(*n))..)?;
                    // With a number when the server wants an answer, which was not agreed on.
                    if kind & 6 == 0 {
                        tell.send(Event::Said(rest.to_vec())).ok()?
                    }
                }
                _ => {}
            }
        }
    }
    None
}

fn text(s: &str) -> Vec<u8> {
    let mut b = (s.len() as u16).to_be_bytes().to_vec();
    b.extend(s.as_bytes());
    b
}
fn packet(kind: u8, body: &[u8]) -> Vec<u8> {
    let mut out = vec![kind];
    let mut n = body.len();
    loop {
        out.push((n % 128) as u8 | if n > 127 { 128 } else { 0 });
        n /= 128;
        if n == 0 {
            break;
        }
    }
    out.extend(body);
    out
}
/// The next one, when all of it came. `None` for what is not MQTT.
#[allow(clippy::type_complexity)]
fn take(came: &mut Vec<u8>) -> Option<Option<(u8, Vec<u8>)>> {
    let mut size = 0;
    for i in 0..4 {
        let Some(b) = came.get(1 + i) else { return Some(None) };
        size |= usize::from(b & 127) << (7 * i);
        if b & 128 == 0 {
            // What meets here is small.
            if size > 1 << 18 {
                return None;
            }
            let (from, end) = (2 + i, 2 + i + size);
            if came.len() < end {
                return Some(None);
            }
            let (kind, body) = (came[0], came[from..end].to_vec());
            came.drain(..end);
            return Some(Some((kind, body)));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packets_whole_and_in_pieces() {
        for n in [0, 5, 127, 128, 20_000] {
            let p = packet(0x30, &vec![7; n]);
            let mut came = p[..p.len() - 1].to_vec();
            assert_eq!(take(&mut came), Some(None));
            came = [&p[..], &[0xd0, 0]].concat();
            assert_eq!(take(&mut came), Some(Some((0x30, vec![7; n]))));
            assert_eq!(take(&mut came), Some(Some((0xd0, vec![]))));
            assert!(came.is_empty())
        }
        assert_eq!(take(&mut vec![0x30, 255, 255, 255, 255, 1]), None);
        assert_eq!(take(&mut vec![0x30, 255, 255, 255, 127]), None)
    }
}
