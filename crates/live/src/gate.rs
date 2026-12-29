// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The only way out for `kalka-page`: a proxy on this computer, held by the app while a page is read.
//!
//! The web view asks it for hosts by name. It resolves them itself, refuses those of this computer and
//! of its network, and connects to the very address it checked: a name that changes its mind between
//! the check and the connection gains nothing. It holds for redirects, scripts, pictures and sockets
//! alike, whatever the page does, and `https` stays closed to it: it only passes bytes along.
use crate::address::{host_port, is_public, may_be_public};
use crate::talk::{Answer, App, Request};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;

/// Connections at once, and bytes brought in for one page.
const CONNECTIONS: usize = 256;
const BYTES: usize = 1 << 30;
const PATIENCE: Duration = Duration::from_secs(10);

pub struct Gate {
    port: u16,
    inner: Arc<Inner>,
}

struct Inner {
    closed: AtomicBool,
    open: AtomicUsize,
    left: AtomicUsize,
    /// The proxy this computer has to go through, in some companies.
    beyond: Option<Beyond>,
    public: fn(IpAddr) -> bool,
    /// The one host and port of this computer or its network that is open: the person typed it.
    own: Option<(String, u16)>,
    /// Nothing at all is open, but the app itself if it answers.
    shut: bool,
    app: Option<App>,
}

struct Beyond {
    host: String,
    port: u16,
    pass: Option<String>,
}

impl Gate {
    pub fn open(own: Option<(String, u16)>) -> io::Result<Gate> {
        let beyond = ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"].iter().find_map(|n| beyond(&std::env::var(n).ok()?));
        Gate::start(Inner::new(beyond, is_public, own))
    }

    /// For a page that has no business on the web: whatever it asks for is refused.
    pub fn shut() -> io::Result<Gate> {
        Gate::start(Inner { shut: true, ..Inner::new(None, is_public, None) })
    }

    /// For a page that speaks with the app, and with nothing else. `host` is the app's name for it.
    pub fn to_app(host: String, answer: impl Fn(Request) -> Answer + Send + Sync + 'static) -> io::Result<Gate> {
        Gate::start(Inner { shut: true, app: Some(App { host, answer: Box::new(answer) }), ..Inner::new(None, is_public, None) })
    }

    fn start(inner: Inner) -> io::Result<Gate> {
        let door = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let port = door.local_addr()?.port();
        let inner = Arc::new(inner);
        let i = inner.clone();
        std::thread::Builder::new().name("gate".into()).spawn(move || {
            for c in door.incoming() {
                if i.closed.load(Ordering::Relaxed) {
                    return;
                }
                let Ok(c) = c else { continue };
                if i.open.fetch_add(1, Ordering::Relaxed) >= CONNECTIONS {
                    i.open.fetch_sub(1, Ordering::Relaxed);
                    continue;
                }
                let j = i.clone();
                let started = std::thread::Builder::new().name("gate".into()).stack_size(if j.app.is_some() { 2 << 20 } else { 256 << 10 }).spawn(move || {
                    let _ = j.serve(c);
                    j.open.fetch_sub(1, Ordering::Relaxed);
                });
                if started.is_err() {
                    i.open.fetch_sub(1, Ordering::Relaxed);
                }
            }
        })?;
        Ok(Gate { port, inner })
    }

    pub fn port(&self) -> u16 {
        self.port
    }
}

impl Drop for Gate {
    fn drop(&mut self) {
        self.inner.closed.store(true, Ordering::Relaxed);
        // Wakes the thread that waits at the door.
        let _ = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port));
    }
}

impl Inner {
    fn new(beyond: Option<Beyond>, public: fn(IpAddr) -> bool, own: Option<(String, u16)>) -> Inner {
        Inner { closed: AtomicBool::new(false), open: AtomicUsize::new(0), left: AtomicUsize::new(BYTES), beyond, public, own, shut: false, app: None }
    }

    fn serve(&self, mut from: TcpStream) -> io::Result<()> {
        from.set_read_timeout(Some(PATIENCE))?;
        from.set_nodelay(true)?;
        let mut read = BufReader::new(from.try_clone()?);
        let head = head(&mut read)?;
        let mut lines = head.split("\r\n");
        let first = lines.next().unwrap_or("");
        let mut words = first.split(' ');
        let (Some(verb), Some(target), Some(version), None) = (words.next(), words.next(), words.next(), words.next()) else {
            return refuse(&from, "400 Bad Request");
        };
        let mut to;
        if verb == "CONNECT" {
            let Some((host, port)) = host_port(target, 443) else { return refuse(&from, "400 Bad Request") };
            if let Some(app) = self.app.as_ref().filter(|a| a.is(&host, port)) {
                from.write_all(b"HTTP/1.1 200 OK\r\n\r\n")?;
                from.set_read_timeout(None)?;
                return app.talk(None, &mut read, &from);
            }
            to = match self.reach(&host, port) {
                Ok(to) => to,
                Err(e) => return refuse(&from, refusal(&e)),
            };
            from.write_all(b"HTTP/1.1 200 OK\r\n\r\n")?;
        } else {
            // A whole address, as only a program that knows it speaks to a proxy sends: a page open in the
            // person's own browser cannot use this door.
            let Some(rest) = target.get(..7).filter(|s| s.eq_ignore_ascii_case("http://")).map(|_| &target[7..]) else {
                return refuse(&from, "403 Forbidden");
            };
            let cut = rest.find(['/', '?']).unwrap_or(rest.len());
            let Some((host, port)) = host_port(&rest[..cut], 80) else { return refuse(&from, "400 Bad Request") };
            if let Some(app) = self.app.as_ref().filter(|a| a.is(&host, port)) {
                from.set_read_timeout(None)?;
                return app.talk(Some(head), &mut read, &from);
            }
            to = match self.reach(&host, port) {
                Ok(to) => to,
                Err(e) => return refuse(&from, refusal(&e)),
            };
            let path = &rest[cut..];
            let mut ask = format!("{verb} {}{path} {version}\r\n", if path.starts_with('/') { "" } else { "/" });
            for l in lines.filter(|l| !l.is_empty()) {
                let name = l.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
                if !matches!(&*name, "connection" | "proxy-connection" | "keep-alive" | "proxy-authorization") {
                    ask.push_str(l);
                    ask.push_str("\r\n")
                }
            }
            // One request each: the next one may be for another host, which must be checked too.
            ask.push_str("Connection: close\r\n\r\n");
            to.write_all(ask.as_bytes())?;
        }
        from.set_read_timeout(None)?;
        to.set_nodelay(true)?;
        let (mut out, mut back) = (to.try_clone()?, from.try_clone()?);
        std::thread::scope(|s| {
            let up = std::thread::Builder::new().stack_size(256 << 10).spawn_scoped(s, move || {
                let _ = io::copy(&mut read, &mut out);
                let _ = out.shutdown(Shutdown::Write);
            });
            if up.is_ok() {
                self.bring(&mut to, &mut back);
            }
            let _ = from.shutdown(Shutdown::Both);
            let _ = to.shutdown(Shutdown::Both);
        });
        Ok(())
    }

    /// What the host answers, as long as the page has not had more than its share.
    fn bring(&self, from: &mut TcpStream, to: &mut TcpStream) {
        let mut b = vec![0; 64 << 10];
        while let Ok(n @ 1..) = from.read(&mut b) {
            let enough = self.left.try_update(Ordering::Relaxed, Ordering::Relaxed, |l| l.checked_sub(n)).is_err();
            if enough || to.write_all(&b[..n]).is_err() {
                return;
            }
        }
    }

    fn reach(&self, host: &str, port: u16) -> io::Result<TcpStream> {
        let no = || io::Error::from(io::ErrorKind::PermissionDenied);
        // Mail servers: nothing a page may speak to.
        if self.shut || matches!(port, 25 | 465 | 587) {
            return Err(no());
        }
        if self.own.as_ref().is_some_and(|(h, p)| h == host && *p == port) {
            return connect(&(host, port).to_socket_addrs()?.collect::<Vec<_>>());
        }
        let ip = host.parse::<IpAddr>().ok();
        if ip.map_or(!may_be_public(host), |ip| !(self.public)(ip)) {
            return Err(no());
        }
        let found: io::Result<Vec<SocketAddr>> = (host, port).to_socket_addrs().map(|a| a.collect());
        if let Ok(found) = &found
            && found.iter().any(|a| !(self.public)(a.ip()))
        {
            return Err(no());
        }
        if let Some(b) = &self.beyond {
            return b.reach(host, port);
        }
        connect(&found?)
    }
}

fn connect(to: &[SocketAddr]) -> io::Result<TcpStream> {
    let mut last = io::Error::from(io::ErrorKind::NotFound);
    for a in to {
        match TcpStream::connect_timeout(a, PATIENCE / 2) {
            Ok(s) => return Ok(s),
            Err(e) => last = e,
        }
    }
    Err(last)
}

impl Beyond {
    fn reach(&self, host: &str, port: u16) -> io::Result<TcpStream> {
        let mut s = TcpStream::connect((&*self.host, self.port))?;
        s.set_read_timeout(Some(PATIENCE))?;
        let host = if host.contains(':') { format!("[{host}]") } else { host.to_string() };
        let pass = self.pass.as_ref().map(|p| format!("Proxy-Authorization: Basic {p}\r\n")).unwrap_or_default();
        s.write_all(format!("CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n{pass}\r\n").as_bytes())?;
        // A byte at a time: what follows the answer belongs to the page.
        let h = head(&mut BufReader::with_capacity(1, s.try_clone()?))?;
        s.set_read_timeout(None)?;
        match h.split(' ').nth(1) {
            Some("200") => Ok(s),
            _ => Err(io::ErrorKind::ConnectionRefused.into()),
        }
    }
}

/// `http://name:password@host:port`, as the usual variable has it.
fn beyond(s: &str) -> Option<Beyond> {
    let s = s.strip_prefix("http://").unwrap_or(s).trim_end_matches('/');
    let (pass, at) = match s.rsplit_once('@') {
        Some((p, a)) => (Some(p), a),
        None => (None, s),
    };
    let (host, port) = host_port(at, 80)?;
    Some(Beyond { host, port, pass: pass.map(|p| base64(&percent(p))) })
}

fn percent(s: &str) -> Vec<u8> {
    let (b, mut out, mut i) = (s.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        let hex = b.get(i + 1..i + 3).filter(|_| b[i] == b'%').and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        out.push(hex.unwrap_or(b[i]));
        i += if hex.is_some() { 3 } else { 1 }
    }
    out
}

fn base64(b: &[u8]) -> String {
    let set = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in b.chunks(3) {
        let n = (c[0] as usize) << 16 | (*c.get(1).unwrap_or(&0) as usize) << 8 | *c.get(2).unwrap_or(&0) as usize;
        for k in 0..4 {
            out.push(if k > c.len() { '=' } else { set[n >> (18 - 6 * k) & 63] as char })
        }
    }
    out
}

/// The lines before the empty one, 64 KB at most.
pub(crate) fn head(from: &mut impl BufRead) -> io::Result<String> {
    let mut out = Vec::new();
    let mut from = from.take(64 << 10);
    loop {
        let start = out.len();
        if from.read_until(b'\n', &mut out)? == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        if matches!(&out[start..], b"\r\n" | b"\n") {
            return String::from_utf8(out).map_err(|_| io::ErrorKind::InvalidData.into());
        }
    }
}

fn refusal(e: &io::Error) -> &'static str {
    if e.kind() == io::ErrorKind::PermissionDenied { "403 Forbidden" } else { "502 Bad Gateway" }
}

pub(crate) fn refuse(mut to: &TcpStream, what: &str) -> io::Result<()> {
    to.write_all(format!("HTTP/1.1 {what}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(g: &Gate, what: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", g.port())).unwrap();
        s.write_all(what.as_bytes()).unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        out
    }

    /// A server that answers each connection with what it was asked.
    fn echo() -> u16 {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for c in l.incoming() {
                let mut c = c.unwrap();
                let h = head(&mut BufReader::new(c.try_clone().unwrap())).unwrap();
                c.write_all(format!("HTTP/1.1 200 OK\r\n\r\n{h}").as_bytes()).unwrap();
            }
        });
        port
    }

    #[test]
    fn this_computer_is_closed() {
        let port = echo();
        let g = Gate::start(Inner::new(None, is_public, None)).unwrap();
        for host in ["127.0.0.1", "localhost", "[::1]", "10.0.0.1", "169.254.169.254", "127.1", "a.localhost", "[::ffff:127.0.0.1]"] {
            assert!(ask(&g, &format!("CONNECT {host}:{port} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 403"), "{host}");
            assert!(ask(&g, &format!("GET http://{host}:{port}/ HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 403"), "{host}");
        }
        // What a page in the person's own browser could send.
        assert!(ask(&g, &format!("GET / HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n\r\n", g.port())).starts_with("HTTP/1.1 403"));
        assert!(ask(&g, "nonsense\r\n\r\n").starts_with("HTTP/1.1 400"));
    }

    #[test]
    fn what_the_person_typed_is_open_and_nothing_beside_it() {
        let (port, other) = (echo(), echo());
        let g = Gate::start(Inner::new(None, is_public, Some(("127.0.0.1".into(), port)))).unwrap();
        assert!(ask(&g, &format!("GET http://127.0.0.1:{port}/ HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 200"));
        for at in [format!("127.0.0.1:{other}"), format!("localhost:{port}"), format!("127.0.0.1:{}", g.port())] {
            assert!(ask(&g, &format!("GET http://{at}/ HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 403"), "{at}")
        }
    }

    #[test]
    fn an_open_host_is_passed_along() {
        let port = echo();
        let g = Gate::start(Inner::new(None, |_| true, None)).unwrap();
        let a = ask(&g, &format!("GET http://127.0.0.1:{port}/a?b HTTP/1.1\r\nHost: x\r\nProxy-Connection: keep-alive\r\nConnection: keep-alive\r\n\r\n"));
        assert_eq!(a, "HTTP/1.1 200 OK\r\n\r\nGET /a?b HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
        let a = ask(&g, &format!("CONNECT 127.0.0.1:{port} HTTP/1.1\r\n\r\nhello\r\n\r\n"));
        assert_eq!(a, "HTTP/1.1 200 OK\r\n\r\nHTTP/1.1 200 OK\r\n\r\nhello\r\n\r\n");
        let shut = Gate::start(Inner { shut: true, ..Inner::new(None, |_| true, None) }).unwrap();
        assert!(ask(&shut, &format!("CONNECT 127.0.0.1:{port} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 403"));
        // Through another proxy.
        let far = Gate::start(Inner::new(beyond(&format!("http://me:p%40ss@127.0.0.1:{}/", g.port())), |_| true, None)).unwrap();
        assert_eq!(far.inner.beyond.as_ref().unwrap().pass.as_deref(), Some("bWU6cEBzcw=="));
        assert!(ask(&far, &format!("CONNECT 127.0.0.1:{port} HTTP/1.1\r\n\r\nhello\r\n\r\n")).ends_with("hello\r\n\r\n"));
    }

    #[test]
    fn the_app_answers_for_itself_alone() {
        let g = Gate::to_app("a.kalka.test".into(), |r| match r.range {
            Some((start, end)) => Answer::part("text/plain", &b"0123456789"[start as usize..], end.map_or(10, |e| e + 1) - start, 10),
            None => Answer::new(200, "text/plain", [r.path.as_bytes(), b"<", &r.body, b">"].concat()),
        })
        .unwrap();
        // Two on one connection, then one for another host.
        let mut s = TcpStream::connect(("127.0.0.1", g.port())).unwrap();
        s.write_all(b"POST http://a.kalka.test/x?y HTTP/1.1\r\nContent-Length: 2\r\n\r\nhiGET http://a.kalka.test/ HTTP/1.1\r\nRange: bytes=2-4\r\n\r\nGET http://b.com/ HTTP/1.1\r\n\r\n").unwrap();
        let mut all = String::new();
        let _ = s.read_to_string(&mut all);
        assert!(all.contains("\r\n\r\n/x?y<hi>HTTP/1.1 206 ") && all.contains("Content-Range: bytes 2-4/10\r\n\r\n234HTTP/1.1 403 "), "{all}");
        let mut s = TcpStream::connect(("127.0.0.1", g.port())).unwrap();
        s.write_all(b"CONNECT a.kalka.test:80 HTTP/1.1\r\n\r\nGET /in HTTP/1.1\r\nTransfer-Encoding: x\r\n\r\n").unwrap();
        let mut all = String::new();
        let _ = s.read_to_string(&mut all);
        assert!(all.starts_with("HTTP/1.1 200 OK\r\n\r\nHTTP/1.1 411 "), "{all}");
        for other in ["a.kalka.test:443", "b.com:80", "127.0.0.1:80"] {
            assert!(ask(&g, &format!("CONNECT {other} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 403"), "{other}")
        }
        // Not to be asked as a plain server, as a page of the person's own browser would.
        assert!(ask(&g, "GET / HTTP/1.1\r\nHost: a.kalka.test\r\n\r\n").starts_with("HTTP/1.1 403"));
    }

    #[test]
    fn a_page_has_its_share() {
        let port = echo();
        let g = Gate::start(Inner::new(None, |_| true, None)).unwrap();
        g.inner.left.store(10, Ordering::Relaxed);
        assert_eq!(ask(&g, &format!("GET http://127.0.0.1:{port}/ HTTP/1.1\r\n\r\n")), "");
    }
}
