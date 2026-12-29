// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a page asks for: got from the web, many at a time, with a limit to everything.
use crate::address;
use kalka_net::{Ask, Error, Net};
use std::sync::Mutex;
use kalka_here::Instant;
use std::time::Duration;

/// The most one file may weigh, all of a page's together, and how many a page may ask for.
const ONE: usize = 32 << 20;
const ALL: usize = 256 << 20;
const MANY: usize = 600;
const AT_ONCE: usize = 12;
/// A site that says nothing, and one that never ends.
const SILENCE: Duration = Duration::from_secs(20);
const LONGEST: Duration = Duration::from_secs(60);

pub(crate) struct Got {
    /// Where it came from, redirects followed.
    pub address: String,
    /// What the site says it is.
    pub kind: String,
    pub bytes: Vec<u8>,
}

pub(crate) struct Site {
    net: Net,
    until: Instant,
    left: usize,
    files: usize,
}

impl Site {
    /// The way to the files of a page. One on this computer may use what is on it, any other only what
    /// is out on the web, whatever names and redirects say.
    pub fn new(here: bool) -> Site {
        let net = if here { Net::new() } else { Net::only(kalka_live::address::is_public) };
        Site { net, until: Instant::now() + LONGEST, left: ALL, files: MANY }
    }

    pub fn page(&self, url: &str) -> Result<Got, Error> {
        self.one(url, "text/html,application/xhtml+xml,*/*;q=0.8")
    }

    fn one(&self, url: &str, accept: &str) -> Result<Got, Error> {
        // Some sites answer nothing to a program they do not know.
        let ask = Ask::get(url).header("accept", accept).header("user-agent", concat!("Mozilla/5.0 (compatible; Kalka/", env!("CARGO_PKG_VERSION"), ")")).silence(SILENCE);
        let answer = self.net.send(ask)?.good()?;
        let (address, kind) = (answer.address().to_string(), answer.header("content-type").to_ascii_lowercase());
        Ok(Got { address, kind, bytes: answer.bytes(ONE)? })
    }

    /// What came of these addresses, each with its own.
    pub fn all(&mut self, want: Vec<String>) -> Vec<(String, Vec<u8>)> {
        let want: Vec<String> = want.into_iter().filter(|u| !address::host(u).is_empty()).take(self.files).collect();
        self.files -= want.len();
        let room = Mutex::new((want.iter(), self.left, vec![]));
        kalka_here::thread::scope(|s| {
            for _ in 0..AT_ONCE.min(want.len()) {
                s.spawn(|| {
                    loop {
                        let next = match room.lock() {
                            Ok(mut r) if r.1 > 0 && Instant::now() < self.until => r.0.next(),
                            _ => None,
                        };
                        let Some(url) = next else { return };
                        if let (Ok(got), Ok(mut r)) = (self.one(url, "*/*"), room.lock()) {
                            r.1 = r.1.saturating_sub(got.bytes.len());
                            r.2.push((url.clone(), got.bytes))
                        }
                    }
                });
            }
        });
        let (_, left, came) = room.into_inner().unwrap_or_else(|e| e.into_inner());
        self.left = left;
        came
    }
}
