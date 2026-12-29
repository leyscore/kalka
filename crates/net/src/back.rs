// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the browser of the person comes back at the end of a sign-in: an address of this computer, open for that time
//! only.
use crate::signin::{MOST, base64};
use crate::{Error, Net, Refusal, decoded};
use aws_lc_rs::digest;
use kalka_here::Instant;
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

const BACK: &str = "/signed-in";
/// What the browser brings back; it waits there for a page.
type Back = (Browser, Vec<(String, String)>);

pub struct Desk(TcpListener);
impl Desk {
    pub fn open() -> Result<Desk, Refusal> {
        TcpListener::bind("127.0.0.1:0").and_then(|l| l.set_nonblocking(true).map(|_| Desk(l))).map_err(|_| Refusal::NoReturn)
    }
    pub fn address(&self) -> Result<String, Refusal> {
        Ok(format!("http://127.0.0.1:{}{BACK}", self.0.local_addr().map_err(|_| Refusal::NoReturn)?.port()))
    }
    pub fn wait(&self, net: &Net, state: &str) -> Result<Back, Refusal> {
        let start = Instant::now();
        while start.elapsed() < MOST {
            if net.is_stopped() {
                return Err(Error::Stopped.into());
            }
            match self.0.accept() {
                Ok((s, _)) => {
                    if let Some(came) = heard(s, state) {
                        return Ok(came);
                    }
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => kalka_here::thread::sleep(Duration::from_millis(50)),
                Err(_) => return Err(Refusal::NoReturn),
            }
        }
        Err(Refusal::Late)
    }
}
pub struct Browser(TcpStream);
impl Browser {
    /// The browser may be closed by now.
    pub fn leave(self, page: &str) {
        leave(self.0, "200 OK", page)
    }
}
/// Browsers also open connections they do not use, and other programs may knock: only the return that
/// knows `state` counts.
fn heard(mut s: TcpStream, state: &str) -> Option<Back> {
    s.set_nonblocking(false).ok()?;
    s.set_read_timeout(Some(Duration::from_millis(700))).ok()?;
    s.set_write_timeout(Some(Duration::from_secs(2))).ok()?;
    let (mut head, mut some) = (Vec::new(), [0; 2048]);
    while head.len() < 32 * 1024 && !head.windows(4).any(|w| w == b"\r\n\r\n") {
        match s.read(&mut some) {
            Ok(n) if n > 0 => head.extend(&some[..n]),
            _ => break,
        }
    }
    let head = String::from_utf8_lossy(&head);
    let asked = head.strip_prefix("GET ").and_then(|h| h.split(' ').next()).and_then(|a| a.strip_prefix(BACK)?.strip_prefix('?'));
    let came: Option<Vec<_>> = asked.map(|q| q.split('&').filter_map(|p| p.split_once('=')).map(|(n, v)| (decoded(n), decoded(v))).collect());
    match came.filter(|c| c.iter().any(|p| p.0 == "state" && p.1 == state)) {
        Some(c) => Some((Browser(s), c)),
        None => {
            leave(s, "404 Not Found", "");
            None
        }
    }
}
/// A page that asks nothing of anyone. All it runs is this: the code of the sign-in leaves the address, so that it is
/// neither on the screen nor in what the browser remembers.
const TIDY: &str = "history.replaceState(null,'',location.pathname)";
fn leave(mut s: TcpStream, status: &str, page: &str) {
    let page = if page.is_empty() { String::new() } else { format!("{page}<script>{TIDY}</script>") };
    let sum = standard(digest::digest(&digest::SHA256, TIDY.as_bytes()).as_ref());
    let _ = write!(
        s,
        "HTTP/1.1 {status}\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\ncontent-security-policy: default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'sha256-{sum}'\r\nreferrer-policy: no-referrer\r\ncache-control: no-store\r\nconnection: close\r\n\r\n{page}",
        page.len()
    );
}
/// As the rules of a page write a sum: the usual signs, with the `=` at its end.
fn standard(b: &[u8]) -> String {
    let s = base64(b).replace('-', "+").replace('_', "/");
    let end = "=".repeat((4 - s.len() % 4) % 4);
    s + &end
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sum_is_written_as_pages_want_it() {
        assert_eq!((standard(b"a").as_str(), standard(b"abc").as_str(), standard(&[251, 255]).as_str()), ("YQ==", "YWJj", "+/8="));
    }
}
