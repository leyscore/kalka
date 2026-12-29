// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a page of the app's own and the app say to each other, see [`crate::stay`]. For the page the app is
//! the site it comes from: plain requests, that a `<video>` and `fetch` know how to make.
use crate::address::host_port;
use crate::gate::{head, refuse};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::net::TcpStream;

/// The largest body a page may send: a picture of 4096 × 4096.
const LONGEST: u64 = 64 << 20;

#[derive(Debug, Default, PartialEq)]
pub struct Request {
    /// With what follows a `?`, as the page wrote it.
    pub path: String,
    /// The first byte asked for, and the last one if it was said. None for the whole.
    pub range: Option<(u64, Option<u64>)>,
    pub body: Vec<u8>,
}

pub struct Answer {
    status: u16,
    kind: String,
    /// Of `body`.
    length: u64,
    /// Of the whole file, when this is a part of it.
    total: Option<u64>,
    body: Box<dyn Read + Send>,
}

impl Answer {
    pub fn new(status: u16, kind: &str, bytes: Vec<u8>) -> Answer {
        Answer { status, kind: kind.into(), length: bytes.len() as u64, total: None, body: Box::new(io::Cursor::new(bytes)) }
    }

    /// The part of a file that a [`Request::range`] asked for: `length` bytes read from `body`, which
    /// already stands at the first one, out of `total`. It is read as the page takes it, so answer to the
    /// end of what was asked, however long: a player drops the rest when it has enough.
    pub fn part(kind: &str, body: impl Read + Send + 'static, length: u64, total: u64) -> Answer {
        Answer { status: 206, kind: kind.into(), length, total: Some(total), body: Box::new(body) }
    }
}

pub(crate) struct App {
    /// The name the page knows the app by, on port 80. It exists nowhere else.
    pub host: String,
    pub answer: Box<dyn Fn(Request) -> Answer + Send + Sync>,
}

impl App {
    pub fn is(&self, host: &str, port: u16) -> bool {
        host == self.host && port == 80
    }

    /// Answers one request after the other. `first` is the head of one already read.
    pub fn talk(&self, mut first: Option<String>, from: &mut BufReader<TcpStream>, to: &TcpStream) -> io::Result<()> {
        let mut out = BufWriter::with_capacity(256 << 10, to);
        loop {
            let head = match first.take() {
                Some(h) => h,
                None => head(from)?,
            };
            let mut lines = head.split("\r\n");
            let Some(path) = lines.next().and_then(|l| l.split(' ').nth(1)).and_then(|t| self.path(t)) else { return refuse(to, "403 Forbidden") };
            let (mut range, mut length) = (None, 0);
            for (name, value) in lines.filter_map(|l| l.split_once(':')) {
                match &*name.trim().to_ascii_lowercase() {
                    "range" => range = range_of(value.trim()),
                    "content-length" => length = value.trim().parse().unwrap_or(u64::MAX),
                    "transfer-encoding" => return refuse(to, "411 Length Required"),
                    _ => {}
                }
            }
            if length > LONGEST {
                return refuse(to, "413 Content Too Large");
            }
            let mut body = Vec::with_capacity(length as usize);
            if from.take(length).read_to_end(&mut body)? as u64 != length {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            let a = (self.answer)(Request { path, range, body });
            write!(out, "HTTP/1.1 {} -\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\n", a.status, a.kind, a.length)?;
            if let (Some(total), Some((start, _))) = (a.total, range) {
                write!(out, "Content-Range: bytes {start}-{}/{total}\r\n", (start + a.length).saturating_sub(1))?
            }
            out.write_all(b"\r\n")?;
            if io::copy(&mut a.body.take(a.length), &mut out)? != a.length {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            out.flush()?
        }
    }

    /// Asked as of a proxy, or as of the site itself in a tunnel.
    fn path(&self, target: &str) -> Option<String> {
        if target.starts_with('/') {
            return Some(target.into());
        }
        let rest = target.strip_prefix("http://")?;
        let (host, path) = rest.split_at(rest.find('/')?);
        host_port(host, 80).filter(|(h, p)| self.is(h, *p)).map(|_| path.into())
    }
}

/// `bytes=1-2` or `bytes=1-`. Another one may be answered with the whole file, so it is as if not said.
fn range_of(s: &str) -> Option<(u64, Option<u64>)> {
    let (start, end) = s.strip_prefix("bytes=")?.split_once('-')?;
    let start = start.parse().ok()?;
    if end.is_empty() {
        return Some((start, None));
    }
    let end = end.parse().ok()?;
    (end >= start).then_some((start, Some(end)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_part_is_asked() {
        assert_eq!(range_of("bytes=5-"), Some((5, None)));
        assert_eq!(range_of("bytes=5-9"), Some((5, Some(9))));
        for s in ["bytes=-5", "bytes=9-5", "bytes=1-2,4-5", "lines=1-2", "bytes=a-"] {
            assert_eq!(range_of(s), None, "{s}")
        }
    }
}
