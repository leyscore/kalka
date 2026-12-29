// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! As little of HTTP as this needs: one question for each connection, from the one server in front of it.
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;

/// Names and lines of a question, all together.
const HEAD: usize = 64 << 10;
const BODY: usize = 256 << 20;

pub struct Asked {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}
impl Asked {
    pub fn header(&self, name: &str) -> Option<&str> {
        of(&self.headers, name)
    }
}
fn of<'a>(all: &'a [(String, String)], name: &str) -> Option<&'a str> {
    all.iter().find(|h| h.0.eq_ignore_ascii_case(name)).map(|h| h.1.as_str())
}
fn bad() -> io::Error {
    io::ErrorKind::InvalidData.into()
}
/// The first line and the headers; nothing when the other side left.
fn head(from: &mut impl BufRead) -> io::Result<Option<(String, Vec<(String, String)>)>> {
    let (mut first, mut all, mut had) = (String::new(), vec![], 0);
    loop {
        let mut line = String::new();
        had += from.by_ref().take(HEAD as u64).read_line(&mut line)?;
        if had > HEAD {
            return Err(bad());
        }
        if line.is_empty() {
            return Ok(None);
        }
        let line = line.trim_end();
        match (first.is_empty(), line.is_empty()) {
            (true, true) => {}
            (true, false) => first = line.into(),
            (false, true) => return Ok(Some((first, all))),
            (false, false) => {
                let (n, v) = line.split_once(':').ok_or_else(bad)?;
                all.push((n.trim().into(), v.trim().into()))
            }
        }
    }
}
fn body(from: &mut impl BufRead, headers: &[(String, String)], ends: bool) -> io::Result<Vec<u8>> {
    let mut out = vec![];
    if of(headers, "transfer-encoding").is_some_and(|t| t.eq_ignore_ascii_case("chunked")) {
        loop {
            let mut line = String::new();
            from.by_ref().take(1024).read_line(&mut line)?;
            let n = usize::from_str_radix(line.trim().split(';').next().unwrap_or_default(), 16).map_err(|_| bad())?;
            if n == 0 {
                while from.by_ref().take(1024).read_line(&mut line)? > 2 {}
                return Ok(out);
            }
            if out.len() + n > BODY {
                return Err(bad());
            }
            let had = out.len();
            out.resize(had + n, 0);
            from.read_exact(&mut out[had..])?;
            line.clear();
            from.by_ref().take(2).read_line(&mut line)?;
        }
    }
    match of(headers, "content-length").map(|n| n.parse::<usize>()) {
        Some(Ok(n)) if n <= BODY => {
            out.resize(n, 0);
            from.read_exact(&mut out)?
        }
        Some(_) => return Err(bad()),
        None if ends => drop(from.by_ref().take(BODY as u64).read_to_end(&mut out)?),
        None => {}
    }
    Ok(out)
}
pub fn read(from: &mut TcpStream) -> io::Result<Option<Asked>> {
    let mut from = BufReader::new(from);
    let Some((first, headers)) = head(&mut from)? else { return Ok(None) };
    let mut words = first.split(' ');
    let (Some(method), Some(path)) = (words.next(), words.next().filter(|p| p.starts_with('/'))) else { return Err(bad()) };
    let body = body(&mut from, &headers, false)?;
    Ok(Some(Asked { method: method.into(), path: path.into(), headers, body }))
}
pub fn answer(mut to: TcpStream, status: u16, headers: &[(&str, &str)], body: &[u8]) -> io::Result<()> {
    let mut head = format!("HTTP/1.1 {status} \r\nconnection: close\r\n");
    for (n, v) in headers {
        head += &format!("{n}: {v}\r\n")
    }
    if status != 204 {
        head += &format!("content-length: {}\r\n", body.len())
    }
    to.write_all(format!("{head}\r\n").as_bytes())?;
    to.write_all(body)?;
    to.flush()
}
/// Gives a question to the tool of the site at `host`, and its answer back. Where it says its own address, the window is
/// told the name it knows: `names`.
pub fn pass(q: Asked, host: &str, names: (&str, &str), to: TcpStream) -> io::Result<()> {
    let Ok(mut there) = TcpStream::connect(host) else { return answer(to, 502, &[], b"") };
    let mut head_ = format!("{} {} HTTP/1.1\r\nhost: {host}\r\nconnection: close\r\naccept-encoding: identity\r\n", q.method, q.path);
    for (n, v) in &q.headers {
        let low = n.to_ascii_lowercase();
        // Those of the way here are not for the site.
        if matches!(low.as_str(), "accept" | "accept-language" | "content-type" | "range" | "if-none-match" | "user-agent") {
            head_ += &format!("{n}: {v}\r\n")
        }
    }
    head_ += &format!("content-length: {}\r\n\r\n", q.body.len());
    there.write_all(head_.as_bytes())?;
    there.write_all(&q.body)?;
    let mut there = BufReader::new(there);
    let Some((first, headers)) = head(&mut there)? else { return answer(to, 502, &[], b"") };
    let status = first.split(' ').nth(1).and_then(|s| s.parse::<u16>().ok()).unwrap_or(502);
    let came = if q.method == "HEAD" || status == 204 || status == 304 { vec![] } else { body(&mut there, &headers, true)? };
    let location = of(&headers, "location").map(|l| l.replace(names.0, names.1));
    let mut out: Vec<(&str, &str)> = headers.iter().filter(|h| matches!(h.0.to_ascii_lowercase().as_str(), "content-type" | "cache-control" | "etag" | "content-range")).map(|h| (h.0.as_str(), h.1.as_str())).collect();
    if let Some(l) = &location {
        out.push(("location", l))
    }
    answer(to, status, &out, &came)
}
