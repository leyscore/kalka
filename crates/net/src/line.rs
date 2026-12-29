// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A line that stays open both ways: a WebSocket, as rooms use. One thread waits in [`Line::hear`]
//! while others say things; nothing wakes up to look whether something came.
use crate::address::host_of;
use crate::signin::base64;
use crate::{CONNECT, Error};
use aws_lc_rs::{digest, rand};
use rustls::{ClientConfig, ClientConnection, pki_types::ServerName};
use rustls_platform_verifier::BuilderVerifierExt;
use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use ureq::Proxy;
use ureq::http::Uri;

/// Without anything, not even an answer to a ping: the other side is gone. Ping more often.
const SILENCE: Duration = Duration::from_secs(45);
/// More than any document in a room.
const MOST: usize = 64 << 20;

#[derive(Debug, PartialEq)]
pub enum Heard {
    Bytes(Vec<u8>),
    Text(String),
    /// The answer to a ping: what was said before it has arrived.
    Pong,
    /// The other side ended it, with its reason as a number: 1005 without one.
    Closed(u16),
}

pub struct Line {
    host: String,
    tcp: TcpStream,
    tls: Option<Mutex<ClientConnection>>,
    /// One message at a time.
    saying: Mutex<()>,
    /// What came and was not read yet.
    came: Mutex<Vec<u8>>,
    closed: AtomicBool,
}

impl Line {
    /// Opens a `ws:` or `wss:` address. It holds a key, most often: only a near one may be `ws:`.
    pub fn open(address: &str) -> Result<Line, Error> {
        Line::open_for(address, None)
    }
    /// The same for a server that wants to be told what will be spoken: `mqtt`, for one.
    pub fn open_for(address: &str, speech: Option<&str>) -> Result<Line, Error> {
        let web = address.strip_prefix("ws").filter(|r| r.starts_with("://") || r.starts_with("s://")).map(|r| format!("http{r}")).ok_or(Error::Address)?;
        let host = host_of(&web, true)?;
        let uri: Uri = web.parse().map_err(|_| Error::Address)?;
        let safe = uri.scheme_str() == Some("https");
        let port = uri.port_u16().unwrap_or(if safe { 443 } else { 80 });
        let of = |e| Error::of_io(e, &host);
        let tcp = reach(&uri, host.trim_matches(['[', ']']), port).map_err(of)?;
        tcp.set_nodelay(true).map_err(of)?;
        tcp.set_read_timeout(Some(CONNECT)).map_err(of)?;
        tcp.set_write_timeout(Some(SILENCE)).map_err(of)?;
        let tls = if safe {
            let mut c = secure(host.trim_matches(['[', ']'])).map_err(|e| Error::Unsure(host.clone(), e))?;
            c.set_buffer_limit(None);
            while c.is_handshaking() {
                c.complete_io(&mut &tcp).map_err(of)?;
            }
            Some(Mutex::new(c))
        } else {
            None
        };
        let line = Line { host, tcp, tls, saying: Mutex::new(()), came: Mutex::new(vec![]), closed: AtomicBool::new(false) };
        line.agree(&uri, speech)?;
        line.tcp.set_read_timeout(Some(SILENCE)).map_err(|e| line.why(e))?;
        Ok(line)
    }
    fn agree(&self, uri: &Uri, speech: Option<&str>) -> Result<(), Error> {
        let broken = |why: &str| Error::Broken(self.host.clone(), why.into());
        let mut key = [0; 16];
        rand::fill(&mut key).map_err(|_| broken("no chance"))?;
        let key = padded(&key);
        let path = uri.path_and_query().map_or("/", |p| p.as_str());
        let at = uri.authority().map_or("", |a| a.as_str());
        let speech = speech.map_or(String::new(), |s| format!("Sec-WebSocket-Protocol: {s}\r\n"));
        let ask = format!("GET {path} HTTP/1.1\r\nHost: {at}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n{speech}User-Agent: Kalka/{}\r\n\r\n", env!("CARGO_PKG_VERSION"));
        self.write(ask.as_bytes()).map_err(|e| self.why(e))?;
        let mut came = lock(&self.came);
        let end = loop {
            if let Some(i) = came.windows(4).position(|w| w == b"\r\n\r\n") {
                break i;
            }
            if came.len() > 1 << 16 {
                return Err(broken("no end to its answer"));
            }
            self.read(&mut came).map_err(|e| self.why(e))?
        };
        let head = String::from_utf8_lossy(&came[..end]).into_owned();
        came.drain(..end + 4);
        let mut lines = head.lines();
        let status: u16 = lines.next().and_then(|l| l.split(' ').nth(1)?.parse().ok()).unwrap_or(0);
        if status != 101 {
            return Err(Error::Status(status, String::new()));
        }
        let yes = padded(digest::digest(&digest::SHA1_FOR_LEGACY_USE_ONLY, format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes()).as_ref());
        if !lines.filter_map(|l| l.split_once(':')).any(|(n, v)| n.eq_ignore_ascii_case("sec-websocket-accept") && v.trim() == yes) {
            return Err(broken("not a WebSocket"));
        }
        Ok(())
    }

    /// Says something, and waits until the system has taken it.
    pub fn say(&self, b: &[u8]) -> Result<(), Error> {
        self.frame(2, b)
    }
    /// The same with words, for who only reads those.
    pub fn tell(&self, words: &str) -> Result<(), Error> {
        self.frame(1, words.as_bytes())
    }
    /// Asks whether the other side is still there.
    pub fn ping(&self) -> Result<(), Error> {
        self.frame(9, b"")
    }
    /// Ends it, from any thread: `hear` comes back with [`Error::Stopped`].
    pub fn close(&self) {
        if !self.closed.swap(true, Ordering::SeqCst) {
            // Whoever is saying something is cut, not waited for.
            if let Ok(_free) = self.saying.try_lock() {
                let _ = self.tcp.set_write_timeout(Some(Duration::from_millis(200)));
                let _ = self.write(&framed(8, &1000u16.to_be_bytes(), [0; 4]));
            }
            let _ = self.tcp.shutdown(Shutdown::Both);
        }
    }
    pub fn is_closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }
    fn frame(&self, kind: u8, b: &[u8]) -> Result<(), Error> {
        let mut mask = [0; 4];
        rand::fill(&mut mask).map_err(|_| Error::Broken(self.host.clone(), "no chance".into()))?;
        let whole = framed(kind, b, mask);
        let _one = lock(&self.saying);
        self.write(&whole).map_err(|e| self.why(e))
    }

    /// Waits for the next thing said. For one thread.
    pub fn hear(&self) -> Result<Heard, Error> {
        let mut came = lock(&self.came);
        let mut whole: Option<(u8, Vec<u8>)> = None;
        loop {
            let (last, kind, b) = loop {
                if let Some(f) = self.take(&mut came)? {
                    break f;
                }
                self.read(&mut came).map_err(|e| self.why(e))?
            };
            match kind {
                0 => {
                    let (_, all) = whole.as_mut().ok_or_else(|| self.wrong())?;
                    if all.len() + b.len() > MOST {
                        return Err(Error::TooBig(self.host.clone()));
                    }
                    all.extend(b)
                }
                1 | 2 if whole.is_none() => whole = Some((kind, b)),
                8 => {
                    let code = b.get(..2).map_or(1005, |c| u16::from_be_bytes([c[0], c[1]]));
                    let _ = self.frame(8, &b[..b.len().min(2)]);
                    return Ok(Heard::Closed(code));
                }
                9 => {
                    self.frame(10, &b)?;
                    continue;
                }
                10 => return Ok(Heard::Pong),
                _ => return Err(self.wrong()),
            }
            if last && let Some((kind, all)) = whole.take() {
                return if kind == 2 { Ok(Heard::Bytes(all)) } else { String::from_utf8(all).map(Heard::Text).map_err(|_| self.wrong()) };
            }
        }
    }
    /// The next frame, when all of it came: whether it is the last of its message, its kind, its bytes.
    fn take(&self, came: &mut Vec<u8>) -> Result<Option<(bool, u8, Vec<u8>)>, Error> {
        let [a, b, ..] = came[..] else { return Ok(None) };
        let more = match b & 127 {
            126 => 2,
            127 => 8,
            _ => 0,
        };
        let Some(size) = came.get(2..2 + more) else { return Ok(None) };
        let size = if more == 0 { u64::from(b & 127) } else { size.iter().fold(0, |n, b| n << 8 | u64::from(*b)) };
        // A server never masks, and nothing was agreed on beyond the usual.
        if b & 128 != 0 || a & 0x70 != 0 || a & 8 != 0 && (a & 128 == 0 || size > 125) {
            return Err(self.wrong());
        }
        let size = usize::try_from(size).ok().filter(|s| *s <= MOST).ok_or_else(|| Error::TooBig(self.host.clone()))?;
        let end = 2 + more + size;
        if came.len() < end {
            came.reserve(end - came.len());
            return Ok(None);
        }
        let b = came[2 + more..end].to_vec();
        came.drain(..end);
        Ok(Some((a & 128 != 0, a & 15, b)))
    }
    fn wrong(&self) -> Error {
        Error::Broken(self.host.clone(), "not what a WebSocket says".into())
    }
    fn why(&self, e: io::Error) -> Error {
        if self.is_closed() { Error::Stopped } else { Error::of_io(e, &self.host) }
    }

    // ---- bytes

    fn write(&self, b: &[u8]) -> io::Result<()> {
        let Some(tls) = &self.tls else { return (&self.tcp).write_all(b) };
        let mut c = lock(tls);
        c.writer().write_all(b)?;
        while c.wants_write() {
            c.write_tls(&mut &self.tcp)?;
        }
        Ok(())
    }
    /// Waits for more. The connection is only held while what came is made out, so that others can write.
    fn read(&self, out: &mut Vec<u8>) -> io::Result<()> {
        let mut some = [0; 16 << 10];
        let before = out.len();
        while out.len() == before {
            let n = match (&self.tcp).read(&mut some) {
                Ok(0) => return Err(io::ErrorKind::UnexpectedEof.into()),
                Ok(n) => n,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(e),
            };
            let Some(tls) = &self.tls else {
                out.extend_from_slice(&some[..n]);
                continue;
            };
            let mut c = lock(tls);
            let mut rest = &some[..n];
            while !rest.is_empty() {
                c.read_tls(&mut rest)?;
                let state = c.process_new_packets().map_err(io::Error::other)?;
                let from = out.len();
                out.resize(from + state.plaintext_bytes_to_read(), 0);
                c.reader().read_exact(&mut out[from..])?
            }
            while c.wants_write() {
                c.write_tls(&mut &self.tcp)?;
            }
        }
        Ok(())
    }
}
impl Drop for Line {
    fn drop(&mut self) {
        self.close()
    }
}

/// A panic elsewhere leaves nothing half done here that matters.
fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}
fn padded(b: &[u8]) -> String {
    let mut s = base64(b).replace('-', "+").replace('_', "/");
    while !s.len().is_multiple_of(4) {
        s.push('=')
    }
    s
}
fn framed(kind: u8, b: &[u8], mask: [u8; 4]) -> Vec<u8> {
    let mut out = Vec::with_capacity(b.len() + 14);
    out.push(128 | kind);
    match b.len() {
        n @ 0..126 => out.push(128 | n as u8),
        n @ 126..0x1_0000 => {
            out.push(128 | 126);
            out.extend((n as u16).to_be_bytes())
        }
        n => {
            out.push(128 | 127);
            out.extend((n as u64).to_be_bytes())
        }
    }
    out.extend(mask);
    out.extend(b.iter().zip(mask.iter().cycle()).map(|(b, m)| b ^ m));
    out
}
/// The certificates the computer trusts, as for everything else.
fn secure(host: &str) -> Result<ClientConnection, String> {
    let of = |e: rustls::Error| e.to_string();
    let config = ClientConfig::builder_with_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider())).with_safe_default_protocol_versions().map_err(of)?;
    let config = config.with_platform_verifier().map_err(of)?.with_no_client_auth();
    let name = ServerName::try_from(host.to_string()).map_err(|e| e.to_string())?;
    ClientConnection::new(Arc::new(config), name).map_err(of)
}

/// Connects, by the way out of a company when the computer has one.
fn reach(uri: &Uri, host: &str, port: u16) -> io::Result<TcpStream> {
    let by = Proxy::try_from_env().filter(|p| !p.is_no_proxy(uri) && p.uri().scheme_str() == Some("http"));
    let (to, at) = by.as_ref().map_or((host, port), |p| (p.host(), p.port()));
    let mut why = io::Error::from(io::ErrorKind::HostUnreachable);
    for a in (to, at).to_socket_addrs().map_err(|_| io::Error::from(io::ErrorKind::HostUnreachable))? {
        match TcpStream::connect_timeout(&a, CONNECT) {
            Ok(tcp) => {
                if let Some(p) = &by {
                    through(&tcp, p, host, port)?
                }
                return Ok(tcp);
            }
            Err(e) => why = e,
        }
    }
    Err(why)
}
fn through(mut tcp: &TcpStream, by: &Proxy, host: &str, port: u16) -> io::Result<()> {
    let at = if host.contains(':') { format!("[{host}]:{port}") } else { format!("{host}:{port}") };
    let who = by.username().map_or(String::new(), |u| format!("Proxy-Authorization: Basic {}\r\n", padded(format!("{u}:{}", by.password().unwrap_or("")).as_bytes())));
    tcp.set_read_timeout(Some(CONNECT))?;
    tcp.write_all(format!("CONNECT {at} HTTP/1.1\r\nHost: {at}\r\n{who}\r\n").as_bytes())?;
    // One byte at a time: what comes after is not for here.
    let (mut head, mut one) = (vec![], [0]);
    while !head.ends_with(b"\r\n\r\n") && head.len() < 1 << 14 {
        tcp.read_exact(&mut one)?;
        head.push(one[0])
    }
    if head.split(|b| *b == b' ').nth(1).is_some_and(|s| s.starts_with(b"2")) { Ok(()) } else { Err(io::ErrorKind::HostUnreachable.into()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use kalka_here::thread;

    /// A server for one connection.
    fn serve(f: impl FnOnce(TcpStream) + Send + 'static) -> String {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("ws://{}/room?ticket=x", l.local_addr().unwrap());
        thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut head = String::new();
            let mut r = BufReader::new(s.try_clone().unwrap());
            while !head.ends_with("\r\n\r\n") {
                r.read_line(&mut head).unwrap();
            }
            assert!(head.starts_with("GET /room?ticket=x HTTP/1.1"));
            let key = head.lines().find_map(|l| l.strip_prefix("Sec-WebSocket-Key: ")).unwrap();
            let yes = padded(digest::digest(&digest::SHA1_FOR_LEGACY_USE_ONLY, format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes()).as_ref());
            write!(s, "HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nSEC-WebSocket-Accept: {yes}\r\n\r\n").unwrap();
            f(s)
        });
        address
    }
    /// What a client's frame holds.
    fn frame(s: &mut TcpStream) -> (u8, Vec<u8>) {
        let mut two = [0; 2];
        s.read_exact(&mut two).unwrap();
        assert!(two[1] & 128 != 0, "a client masks");
        let mut size = u64::from(two[1] & 127);
        if size > 125 {
            let mut more = vec![0; if size == 126 { 2 } else { 8 }];
            s.read_exact(&mut more).unwrap();
            size = more.iter().fold(0, |n, b| n << 8 | u64::from(*b))
        }
        let (mut mask, mut b) = ([0; 4], vec![0; size as usize]);
        s.read_exact(&mut mask).unwrap();
        s.read_exact(&mut b).unwrap();
        (two[0], b.iter().zip(mask.iter().cycle()).map(|(b, m)| b ^ m).collect())
    }

    #[test]
    fn both_sides_speak() {
        let a = serve(|mut s| {
            for n in [3, 300, 70_000] {
                assert_eq!(frame(&mut s), (0x82, vec![7; n]));
            }
            // In pieces, with a ping between them.
            s.write_all(&[0x02, 1, 5, 0x89, 1, 9]).unwrap();
            assert_eq!(frame(&mut s), (0x8a, vec![9]));
            s.write_all(&[0x80, 2, 6]).unwrap();
            s.write_all(&[7, 0x81, 1, b'a', 0x8a, 0]).unwrap();
            s.write_all(&[0x88, 2, 0x11, 0x33]).unwrap();
            assert_eq!(frame(&mut s), (0x88, vec![0x11, 0x33]));
        });
        let l = Line::open(&a).unwrap();
        for n in [3, 300, 70_000] {
            l.say(&vec![7; n]).unwrap()
        }
        assert_eq!(l.hear().unwrap(), Heard::Bytes(vec![5, 6, 7]));
        assert_eq!(l.hear().unwrap(), Heard::Text("a".into()));
        assert_eq!(l.hear().unwrap(), Heard::Pong);
        assert_eq!(l.hear().unwrap(), Heard::Closed(4403));
        assert!(l.hear().is_err());
    }

    #[test]
    fn closing_ends_the_wait() {
        let a = serve(|mut s| {
            let _ = s.read(&mut [0]);
            thread::sleep(Duration::from_secs(5))
        });
        let l = Arc::new(Line::open(&a).unwrap());
        let other = l.clone();
        let t = thread::spawn(move || other.hear());
        thread::sleep(Duration::from_millis(50));
        l.close();
        assert!(matches!(t.join().unwrap(), Err(Error::Stopped)));
        assert!(l.say(b"x").is_err());
    }

    #[test]
    fn nothing_strange_is_taken() {
        for bad in [&[0x82, 0x81, 0, 0, 0, 0, 1][..], &[0xc2, 0], &[0x80, 0], &[0x82, 127, 1, 0, 0, 0, 0, 0, 0, 0], &[0x81, 1, 0xff], &[0x09, 0]] {
            let a = serve(move |mut s| {
                s.write_all(bad).unwrap();
                let _ = s.read(&mut [0]);
            });
            assert!(Line::open(&a).unwrap().hear().is_err(), "{bad:?}")
        }
        for a in ["http://localhost/", "ws://example.com/", "wss://a@b.c/", "ws"] {
            assert!(matches!(Line::open(a).err(), Some(Error::Address | Error::Clear(_))), "{a}")
        }
    }
}
