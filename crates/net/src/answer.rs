// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::{Error, Net};
use std::io::{self, Read};
#[cfg(target_arch = "wasm32")]
type BodyReader<'a> = crate::page::Flow;
#[cfg(not(target_arch = "wasm32"))]
use ureq::BodyReader;
#[cfg(not(target_arch = "wasm32"))]
use ureq::ResponseExt;
use ureq::http::Response;
use ureq::http::response::Parts;

/// What is kept of what a service says is wrong.
const WORDS: usize = 600;

/// An answer. Its body is read from it as it comes; dropping it lets the rest go.
pub struct Answer {
    head: Parts,
    body: BodyReader<'static>,
    size: Option<u64>,
    host: String,
    address: String,
    net: Net,
}

impl Answer {
    #[cfg(target_arch = "wasm32")]
    pub(crate) fn of_page(got: crate::page::Got, address: String, host: String, net: Net) -> Answer {
        let (mut head, ()) = Response::new(()).into_parts();
        head.status = ureq::http::StatusCode::from_u16(got.status).unwrap_or_default();
        for (n, v) in &got.headers {
            if let (Ok(n), Ok(v)) = (ureq::http::HeaderName::from_bytes(n.as_bytes()), v.parse()) {
                head.headers.append(n, v);
            }
        }
        // The browser unpacks what comes: the size said is not always what is read.
        let size = head.headers.get("content-length").filter(|_| !head.headers.contains_key("content-encoding")).and_then(|v| v.to_str().ok()?.parse().ok());
        Answer { head, address, size, body: got.body, host, net }
    }
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn new(r: Response<ureq::Body>, host: String, net: Net) -> Answer {
        let address = r.get_uri().to_string();
        let (head, body) = r.into_parts();
        Answer { head, address, size: body.content_length(), body: body.into_with_config().limit(u64::MAX).reader(), host, net }
    }
    pub fn status(&self) -> u16 {
        self.head.status.as_u16()
    }
    /// Where it came from in the end, redirects followed.
    pub fn address(&self) -> &str {
        &self.address
    }
    /// Empty when there is none, or when it is not text.
    pub fn header(&self, name: &str) -> &str {
        self.head.headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or_default()
    }
    /// How much there is to read, when it was said.
    pub fn size(&self) -> Option<u64> {
        self.size
    }
    /// Itself when the status is a good one, else what the service said.
    pub fn good(mut self) -> Result<Answer, Error> {
        if self.head.status.is_success() {
            return Ok(self);
        }
        let mut v = Vec::new();
        // What it says is only a help: cut or not, the status is the error.
        let _ = (&mut self.body).take(64 * 1024).read_to_end(&mut v);
        Err(Error::Status(self.status(), said(&v)))
    }
    /// All of it, `most` bytes at most.
    pub fn bytes(mut self, most: usize) -> Result<Vec<u8>, Error> {
        let mut v = Vec::with_capacity(self.size.map_or(0, |s| s.min(most as u64) as usize));
        let host = self.host.clone();
        self.by_ref().take(most as u64 + 1).read_to_end(&mut v).map_err(|e| match e.downcast::<Error>() {
            Ok(e) => e,
            Err(e) => Error::of_io(e, &host),
        })?;
        if v.len() > most { Err(Error::TooBig(host)) } else { Ok(v) }
    }
    pub fn json(self, most: usize) -> Result<serde_json::Value, Error> {
        let host = self.host.clone();
        serde_json::from_slice(&self.bytes(most)?).map_err(|e| Error::Broken(host, e.to_string()))
    }
}

/// The errors inside are ours: `e.downcast::<kalka_net::Error>()`.
impl Read for Answer {
    fn read(&mut self, to: &mut [u8]) -> io::Result<usize> {
        let r = self.body.read(to);
        // Once stopped, the end of the connection must not pass for the end of the answer.
        if self.net.is_stopped() {
            return Err(io::Error::other(Error::Stopped));
        }
        match r {
            Err(e) if e.kind() == io::ErrorKind::Interrupted => Err(e),
            r => r.map_err(|e| io::Error::other(Error::of_io(e, &self.host))),
        }
    }
}

/// The message of a service's error. Most put it in `error.message`, `error` or `message`.
fn said(body: &[u8]) -> String {
    let text = String::from_utf8_lossy(body);
    let v: serde_json::Value = serde_json::from_slice(body).unwrap_or_default();
    let words = [&v["error"]["message"], &v["error"], &v["message"], &v["detail"]].into_iter().find_map(|v| v.as_str());
    match words {
        Some(w) => w.chars().take(WORDS).collect(),
        // A page made for browsers says nothing here.
        None if text.trim_start().starts_with('<') => String::new(),
        None => text.trim().chars().take(WORDS).collect(),
    }
}
