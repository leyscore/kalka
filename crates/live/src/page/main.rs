// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! `kalka-page`: opens one page in the system's web view and ends with it. Either a site, by its
//! address: its scripts run out of sight, and what they made is written to the output. Or a prototype,
//! by its files: it shows in a window of its own until it is closed. Or a page of the app, which speaks with
//! it until the app ends it. It is given nothing else, see
//! `run.rs`, and what it opens is never trusted, here or there.
#![cfg_attr(windows, windows_subsystem = "windows")]
use kalka_live::address::{host_port, may_be_public};
use kalka_live::{Why, wire};
use std::fs::File;
use std::io::{Read, Write};
use std::sync::OnceLock;

#[cfg(not(any(windows, target_os = "macos")))]
#[path = "linux.rs"]
mod system;
#[cfg(target_os = "macos")]
#[path = "mac.rs"]
mod system;
#[cfg(windows)]
#[path = "windows.rs"]
mod system;
#[cfg(unix)]
mod unix;
#[cfg(windows)]
use system::pipes;
#[cfg(unix)]
use unix::pipes;

/// Runs in any page before its scripts.
const APART: &str = include_str!("apart.js");
/// Runs in a site to read, before its scripts.
const BEFORE: &str = include_str!("before.js");
/// The same, for one to be read as its movements end.
const CALM: &str = include_str!("calm.js");
/// Writes the page down once it stands still.
const READER: &str = include_str!("reader.js");
/// The name of the world [`READER`] runs in, out of the page's sight.
const WORLD: &str = "kalka";
/// When a page still has not finished loading, it is read as it is.
const LOADING: std::time::Duration = std::time::Duration::from_secs(20);

/// The address of a prototype's files, which only this program knows how to open.
const SCHEME: &str = "kalka-page";
const OWN: &str = "kalka-page://prototype/";

struct Ask {
    address: String,
    width: i32,
    height: i32,
    gate: u16,
    /// What the page is made of, when it is not a site.
    show: Option<Show>,
    /// Of its window, for one the person looks at.
    title: Option<String>,
    /// A page that speaks with the app until the app ends it, out of sight and never read.
    stays: bool,
    /// Its scripts are told to move as little as they can.
    calm: bool,
}

impl Ask {
    /// Before its own scripts.
    fn before(&self) -> String {
        if !self.reads() || self.show.is_some() { APART.into() } else { format!("{APART}{}{BEFORE}", if self.calm { CALM } else { "" }) }
    }

    /// Out of sight, for what its scripts make of it.
    fn reads(&self) -> bool {
        self.title().is_none() && !self.stays
    }

    /// The title of the window, when the page has one.
    fn title(&self) -> Option<&str> {
        self.title.as_deref()
    }
}

/// [`READER`], for a page made of files of the app (`own`) or for a site.
fn reader(own: bool) -> String {
    format!("const OWN = {own};\n{READER}")
}

#[derive(Default)]
struct Show {
    /// Path, type, bytes.
    files: Vec<(String, String, Vec<u8>)>,
}

impl Show {
    /// The file an address of [`OWN`] names.
    fn file(&self, address: &str) -> Option<&(String, String, Vec<u8>)> {
        let path = address.strip_prefix(OWN)?.split(['?', '#']).next()?;
        let path = plain(path);
        self.files.iter().find(|f| f.0 == path)
    }
}

/// A path without its `%20`.
fn plain(s: &str) -> String {
    let (b, mut out, mut i) = (s.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        let hex = b.get(i + 1..i + 3).filter(|_| b[i] == b'%').and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        out.push(hex.unwrap_or(b[i]));
        i += if hex.is_some() { 3 } else { 1 }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The pipe to the app.
struct Out(File);

impl Out {
    fn progress(&mut self, percent: u8) {
        sent(wire::send(&mut self.0, wire::PROGRESS, &[&[percent]]))
    }
    fn file(&mut self, address: &str, kind: &str, bytes: &[u8]) {
        // One too large is left out: the page still shows.
        if bytes.len() < wire::LONGEST / 2 {
            sent(wire::send_file(&mut self.0, address, kind, bytes))
        }
    }
    /// What [`READER`] returned.
    fn page(&mut self, json: &[u8]) -> ! {
        if json == b"nothing" {
            self.failed(Why::Unreachable)
        }
        if json.len() > wire::LONGEST {
            self.failed(Why::TooLarge)
        }
        sent(wire::send(&mut self.0, wire::PAGE, &[json]));
        leave()
    }
    /// The page is in its window, or there to speak with.
    fn shown(&mut self) {
        sent(wire::send(&mut self.0, wire::SHOWN, &[]))
    }
    fn failed(&mut self, why: Why) -> ! {
        sent(wire::send(&mut self.0, wire::FAILED, &[why.word().as_bytes()]));
        leave()
    }
}

/// When it was not, the app is gone, and so is the reason to be here.
fn sent(how: std::io::Result<()>) {
    if how.is_err() {
        leave()
    }
}

/// Ends at once. The web view has nothing worth saving.
fn leave() -> ! {
    let _ = std::io::stdout().flush();
    std::process::exit(0)
}

/// The one host and port of this computer or its network that is open: the person typed it.
static OWN_SITE: OnceLock<(String, u16)> = OnceLock::new();

/// Whether a page may be opened here: the web, and what a page makes by itself. A prototype's own
/// window stays with its files, and frames in it may be of the web.
fn allowed(address: &str, show: bool, frame: bool) -> bool {
    let a = address.trim_start().to_ascii_lowercase();
    if show && (a.starts_with(OWN) || !frame) {
        return a.starts_with(OWN);
    }
    if let Some(rest) = a.strip_prefix("https://").or(a.strip_prefix("http://")) {
        // The gate looks at where a name leads. This only spares it what can be told from the name.
        let host = rest.split(['/', '?', '#']).next().and_then(|h| h.rsplit('@').next());
        let port = if a.starts_with("https") { 443 } else { 80 };
        return host.and_then(|h| host_port(h, port)).is_some_and(|h| may_be_public(&h.0) || OWN_SITE.get() == Some(&h));
    }
    ["about:", "blob:", "data:"].iter().any(|s| a.starts_with(s))
}

/// The files a page is drawn with.
fn useful(kind: &str) -> bool {
    let k = kind.to_ascii_lowercase();
    k.starts_with("image/") || k.starts_with("font/") || k.starts_with("text/css") || k.contains("font")
}

fn main() {
    let (mut from, out) = pipes();
    let mut out = Out(out);
    // The files of a prototype come before what to do with them.
    let (mut files, mut room) = (Vec::new(), wire::MOST);
    let j = loop {
        match wire::receive(&mut from, &mut room) {
            Ok(Some((wire::FILE, body))) => files.extend(wire::file_of(body)),
            Ok(Some((wire::ASK, body))) => break serde_json::from_slice::<serde_json::Value>(&body).unwrap_or_default(),
            _ => out.failed(Why::Broken),
        }
    };
    let n = |k: &str| j[k].as_u64().unwrap_or(0) as i32;
    let show = j["files"].as_bool().unwrap_or(false).then_some(Show { files });
    let address = j["address"].as_str().unwrap_or("");
    let address = if show.is_some() { format!("{OWN}{address}") } else { address.to_string() };
    let ask = Ask { address, width: n("width"), height: n("height"), gate: n("gate") as u16, show, title: j["title"].as_str().map(str::to_string), stays: j["stays"].as_bool().unwrap_or(false), calm: j["calm"].as_bool().unwrap_or(false) };
    if let Ok(Some(own)) = serde_json::from_value(j["own"].clone()) {
        let _ = OWN_SITE.set(own);
    }
    // Nothing more is said on this pipe. It closes when the app ends or gives the page up.
    std::thread::spawn(move || {
        let _ = from.read(&mut [0]);
        leave()
    });
    system::run(ask, out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn where_pages_may_go() {
        assert!(allowed("https://a.com", false, false) && allowed("about:blank", false, true));
        assert!(allowed("http://a@93.184.216.34:81?x", false, false) && !allowed("http://a@127.0.0.1:81/x", false, false));
        assert!(!allowed("http://localhost", false, true) && !allowed("https://[::1]/", true, true));
        assert!(!allowed("file:///etc/passwd", false, false) && !allowed("kalka-page://prototype/a", false, false));
        assert!(allowed("kalka-page://prototype/a.html", true, false) && allowed("https://a.com", true, true));
        assert!(!allowed("https://a.com", true, false) && !allowed("file:///etc/passwd", true, true));
    }

    #[test]
    fn a_file_by_its_address() {
        let s = Show { files: vec![("pages/a b.html".into(), "text/html".into(), vec![1])] };
        assert!(s.file("kalka-page://prototype/pages/a%20b.html?x#y").is_some());
        assert!(s.file("kalka-page://prototype/pages/").is_none() && s.file("https://a.com/pages/a%20b.html").is_none());
    }
}
