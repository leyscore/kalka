// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The way round for two computers that do not reach each other: a server lends an address, and passes on what
//! comes there (TURN, RFC 8656). It is spoken to over TCP, which goes out of about any network. What it passes on
//! is closed for it, as on a straight way.
use crate::Event;
use crate::code::some;
use aws_lc_rs::hmac;
use md5::{Digest, Md5};
use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, PoisonError};
use kalka_here::thread;
use kalka_here::Instant;
use std::time::Duration;

/// A server that relays, and the name and word it wants.
#[derive(Clone, Default)]
pub struct Relay {
    /// `host:port`.
    pub at: String,
    pub user: String,
    pub word: String,
}
/// Without the word.
impl std::fmt::Debug for Relay {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Relay({})", self.at)
    }
}

const COOKIE: [u8; 4] = [0x21, 0x12, 0xa4, 0x42];
const ALLOCATE: u16 = 3;
const REFRESH: u16 = 4;
const PERMIT: u16 = 8;
/// Said without waiting for an answer.
const SEND: u16 = 0x16;
const DATA: u16 = 0x17;
const YES: u16 = 0x100;
const NO: u16 = 0x110;

const WAIT: Duration = Duration::from_secs(10);
/// The address is lent for ten minutes, and each computer let in for five.
const AGAIN: Duration = Duration::from_secs(240);
/// Computers let in: only those that have the code are told of the address.
const MOST: usize = 200;

/// An address lent by a server, until it is dropped.
pub(crate) struct Lent {
    at: Arc<Inner>,
}
struct Inner {
    line: Mutex<TcpStream>,
    who: Mutex<Who>,
    /// Those that may write to it, and since when.
    let_in: Mutex<Vec<(IpAddr, Instant)>>,
    over: AtomicBool,
}
/// What proves to the server who asks.
#[derive(Clone, Default)]
struct Who {
    user: String,
    word: String,
    realm: Vec<u8>,
    nonce: Vec<u8>,
}
fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Lent {
    /// Asks for one, on a thread. What comes to it is told as packets of the socket `socket`, once
    /// [`Event::Lent`] said where it is.
    pub fn ask(r: Relay, socket: usize, tell: Sender<Event>) {
        let _ = thread::Builder::new().name("peers-relay".into()).spawn(move || {
            let Ok((lent, mut line, at)) = open(&r) else { return drop(tell.send(Event::Lent(socket, None))) };
            let inner = lent.at.clone();
            if tell.send(Event::Lent(socket, Some((lent, at)))).is_err() {
                return;
            }
            let mine = inner.clone();
            let _ = thread::Builder::new().name("peers-relay-keeps".into()).spawn(move || mine.keep());
            while let Ok(m) = hear(&mut line) {
                match m.kind {
                    DATA => {
                        if let (Some(from), Some(b)) = (m.part(0x12).and_then(|b| address(b, &m.id)), m.part(0x13))
                            && tell.send(Event::Packet(socket, from, b.to_vec())).is_err()
                        {
                            break;
                        }
                    }
                    k if k & NO == NO && m.code() == Some(438) => {
                        lock(&inner.who).nonce = m.part(0x15).unwrap_or_default().to_vec();
                        inner.renew()
                    }
                    _ => {}
                }
            }
            inner.over.store(true, Ordering::SeqCst);
            let _ = tell.send(Event::Lent(socket, None));
        });
    }
    /// Passes a packet to a computer, which may answer from then on.
    pub fn send(&self, to: SocketAddr, b: &[u8]) {
        let is_new = {
            let mut l = lock(&self.at.let_in);
            let is_new = l.iter().all(|a| a.0 != to.ip()) && l.len() < MOST;
            if is_new {
                l.push((to.ip(), Instant::now()))
            }
            is_new
        };
        if is_new {
            self.at.permit(&[to.ip()])
        }
        let id = some();
        self.at.write(&message(SEND, &id, &[(0x12, written(to, &id)), (0x13, b.to_vec())], None))
    }
}
impl Drop for Lent {
    fn drop(&mut self) {
        self.at.over.store(true, Ordering::SeqCst);
        self.at.ask(REFRESH, &[(0x0d, vec![0; 4])]);
        let _ = lock(&self.at.line).shutdown(std::net::Shutdown::Both);
    }
}
impl Inner {
    fn write(&self, b: &[u8]) {
        let _ = lock(&self.line).write_all(b);
    }
    fn ask(&self, kind: u16, parts: &[(u16, Vec<u8>)]) {
        let who = lock(&self.who).clone();
        self.write(&message(kind, &some(), parts, Some(&who)))
    }
    fn permit(&self, all: &[IpAddr]) {
        // One wrong address refuses all that are asked with it.
        for ip in all {
            let id = some();
            let who = lock(&self.who).clone();
            self.write(&message(PERMIT, &id, &[(0x12, written(SocketAddr::new(*ip, 0), &id))], Some(&who)))
        }
    }
    fn renew(&self) {
        self.ask(REFRESH, &[(0x0d, 600u32.to_be_bytes().to_vec())]);
        let all: Vec<IpAddr> = lock(&self.let_in).iter().map(|a| a.0).collect();
        self.permit(&all)
    }
    fn keep(&self) {
        let mut last = Instant::now();
        while !self.over.load(Ordering::SeqCst) {
            thread::sleep(Duration::from_millis(500));
            if last.elapsed() > AGAIN {
                last = Instant::now();
                self.renew()
            }
        }
    }
}

fn open(r: &Relay) -> io::Result<(Lent, TcpStream, SocketAddr)> {
    let mut line = None;
    for a in r.at.to_socket_addrs()? {
        if let Ok(l) = TcpStream::connect_timeout(&a, WAIT) {
            line = Some(l);
            break;
        }
    }
    let mut line = line.ok_or(io::ErrorKind::NotConnected)?;
    line.set_nodelay(true)?;
    line.set_read_timeout(Some(WAIT))?;
    line.set_write_timeout(Some(WAIT))?;
    let mut who = Who { user: r.user.clone(), word: r.word.clone(), ..Who::default() };
    // UDP on the far side.
    let wants = [(0x19, vec![17, 0, 0, 0])];
    line.write_all(&message(ALLOCATE, &some(), &wants, None))?;
    for _ in 0..3 {
        let m = hear(&mut line)?;
        if m.kind == ALLOCATE | YES {
            let at = m.part(0x16).and_then(|b| address(b, &m.id)).ok_or(io::ErrorKind::InvalidData)?;
            line.set_read_timeout(None)?;
            let mine = line.try_clone()?;
            return Ok((Lent { at: Arc::new(Inner { line: Mutex::new(mine), who: Mutex::new(who), let_in: Mutex::default(), over: AtomicBool::new(false) }) }, line, at));
        }
        // It says who it is, for the proof to be made for it.
        if !matches!(m.code(), Some(401 | 438)) {
            break;
        }
        (who.realm, who.nonce) = (m.part(0x14).unwrap_or(&who.realm).to_vec(), m.part(0x15).unwrap_or_default().to_vec());
        line.write_all(&message(ALLOCATE, &some(), &wants, Some(&who)))?
    }
    Err(io::ErrorKind::PermissionDenied.into())
}

struct Message {
    kind: u16,
    id: [u8; 12],
    parts: Vec<(u16, Vec<u8>)>,
}
impl Message {
    fn part(&self, kind: u16) -> Option<&[u8]> {
        self.parts.iter().find(|p| p.0 == kind).map(|p| &*p.1)
    }
    /// Why it was refused.
    fn code(&self) -> Option<u16> {
        self.part(9).and_then(|b| Some(u16::from(*b.get(2)? & 7) * 100 + u16::from(*b.get(3)?)))
    }
}
/// The next message of a line that says one after the other.
fn hear(line: &mut impl Read) -> io::Result<Message> {
    let mut head = [0; 20];
    line.read_exact(&mut head)?;
    if head[0] > 0x3f || head[4..8] != COOKIE {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut b = vec![0; usize::from(u16::from_be_bytes([head[2], head[3]]))];
    line.read_exact(&mut b)?;
    let (mut parts, mut rest) = (vec![], &b[..]);
    while let Some((h, more)) = rest.split_at_checked(4) {
        let n = usize::from(u16::from_be_bytes([h[2], h[3]]));
        let Some(v) = more.get(..n) else { return Err(io::ErrorKind::InvalidData.into()) };
        parts.push((u16::from_be_bytes([h[0], h[1]]), v.to_vec()));
        rest = more.get(n.next_multiple_of(4)..).unwrap_or_default()
    }
    let mut id = [0; 12];
    id.copy_from_slice(&head[8..]);
    Ok(Message { kind: u16::from_be_bytes([head[0], head[1]]), id, parts })
}
fn message(kind: u16, id: &[u8; 12], parts: &[(u16, Vec<u8>)], who: Option<&Who>) -> Vec<u8> {
    let mut b = [&kind.to_be_bytes()[..], &[0, 0], &COOKIE, id].concat();
    let put = |b: &mut Vec<u8>, kind: u16, v: &[u8]| {
        b.extend(kind.to_be_bytes());
        b.extend((v.len() as u16).to_be_bytes());
        b.extend(v);
        b.resize(b.len().next_multiple_of(4), 0)
    };
    parts.iter().for_each(|(k, v)| put(&mut b, *k, v));
    let sized = |b: &mut Vec<u8>, more: usize| {
        let n = (b.len() - 20 + more) as u16;
        b[2..4].copy_from_slice(&n.to_be_bytes())
    };
    if let Some(w) = who {
        put(&mut b, 6, w.user.as_bytes());
        put(&mut b, 0x14, &w.realm);
        put(&mut b, 0x15, &w.nonce);
        // The proof is of all before it, with the length it has once the proof is there.
        sized(&mut b, 24);
        let key = Md5::digest([w.user.as_bytes(), b":", &w.realm, b":", w.word.as_bytes()].concat());
        let proof = hmac::sign(&hmac::Key::new(hmac::HMAC_SHA1_FOR_LEGACY_USE_ONLY, &key), &b);
        put(&mut b, 8, proof.as_ref())
    }
    sized(&mut b, 0);
    b
}

/// An address, mixed with what is at the head of the message.
fn mask(id: &[u8; 12]) -> Vec<u8> {
    [&COOKIE[..], id].concat()
}
pub(crate) fn address(b: &[u8], id: &[u8; 12]) -> Option<SocketAddr> {
    let mask = mask(id);
    let port = u16::from_be_bytes([*b.get(2)? ^ mask[0], *b.get(3)? ^ mask[1]]);
    let ip: Vec<u8> = b[4..].iter().zip(&mask).map(|(a, b)| a ^ b).collect();
    let ip = match b[1] {
        1 => IpAddr::V4(Ipv4Addr::from(<[u8; 4]>::try_from(ip).ok()?)),
        2 => IpAddr::V6(Ipv6Addr::from(<[u8; 16]>::try_from(ip).ok()?)),
        _ => return None,
    };
    Some(SocketAddr::new(ip, port))
}
fn written(a: SocketAddr, id: &[u8; 12]) -> Vec<u8> {
    let mask = mask(id);
    let (kind, ip) = match a.ip() {
        IpAddr::V4(i) => (1, i.octets().to_vec()),
        IpAddr::V6(i) => (2, i.octets().to_vec()),
    };
    let port = a.port().to_be_bytes();
    [0, kind, port[0] ^ mask[0], port[1] ^ mask[1]].into_iter().chain(ip.iter().zip(&mask).map(|(a, b)| a ^ b)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_request_of_the_standard() {
        // RFC 5769, 2.4: a request with a name, a realm and a word that lasts. Its name is written with letters that
        // the standard says how to simplify beforehand; its word is given here as it is once simplified.
        let who = Who { user: "\u{30de}\u{30c8}\u{30ea}\u{30c3}\u{30af}\u{30b9}".into(), word: "TheMatrIX".into(), realm: b"example.org".to_vec(), nonce: b"f//499k954d6OL34oL9FSTvy64sA".to_vec() };
        let id = *b"\x78\xad\x34\x33\xc6\xad\x72\xc0\x29\xda\x41\x2e";
        let b = message(1, &id, &[], Some(&who));
        // The standard puts the nonce before the realm, so that the proof is another; it is made again here.
        assert_eq!((b.len(), &b[..4], &b[20..24]), (116, &[0u8, 1, 0, 0x60][..], &[0u8, 6, 0, 0x12][..]));
        let m = hear(&mut &b[..]).unwrap();
        assert_eq!((m.kind, m.id, m.part(0x14), m.part(8).unwrap().len()), (1, id, Some(&b"example.org"[..]), 20));
        assert_eq!(format!("{:02x}", Md5::digest(b"user:realm:pass")), "8493fbc53ba582fb4c044c456bdc40eb");
    }
    #[test]
    fn addresses_go_and_come_back() {
        let id = some();
        for a in ["192.0.2.1:32853", "[2001:db8::7]:9"] {
            let a: SocketAddr = a.parse().unwrap();
            assert_eq!(address(&written(a, &id), &id), Some(a))
        }
        for n in 0..8 {
            assert_eq!(address(&vec![1; n], &id), None)
        }
    }
    #[test]
    fn nothing_that_comes_breaks_it() {
        let m = message(DATA, &some(), &[(0x12, vec![0, 1]), (0x13, vec![7; 5])], None);
        for n in 0..m.len() {
            assert!(hear(&mut &m[..n]).is_err())
        }
        assert_eq!(hear(&mut &m[..]).unwrap().part(0x13), Some(&[7u8; 5][..]));
    }
}
