// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Starts `kalka-page` for one page, reads its answer, and makes sure it ends.
use crate::gate::Gate;
use crate::talk::{Answer, Request};
use crate::{address, wire};
use std::fmt;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// The longest a page may take, whatever happens in the program.
const PATIENCE: Duration = Duration::from_secs(75);

pub struct Ask {
    pub address: String,
    /// The window the page believes it has, in CSS pixels.
    pub width: u32,
    pub height: u32,
    /// The person typed this address themselves. Then alone may it be of this computer or its network,
    /// `localhost:3000`, and that host and port alone are open. Never for one an agent or a file gave.
    pub typed: bool,
    /// Its scripts are told the person wants little movement: the page then shows how each movement ends.
    pub calm: bool,
}

/// A prototype with scripts of its own, in a window of its own.
pub struct Show {
    pub title: String,
    /// The file to start with, one of `files`.
    pub start: String,
    pub width: u32,
    pub height: u32,
    /// Everything it is made of, each by its path. What it uses of the web comes through the gate.
    pub files: Vec<File>,
}

#[derive(Debug)]
pub enum Event {
    /// Out of 1.
    Progress(f32),
    Page(Box<Page>),
    Shown,
    /// The person closed the window of a prototype.
    Closed,
    Failed(Why),
}

/// A page as it stood once its scripts had run, without them. Everything here was written by a stranger.
#[derive(Debug, Default)]
pub struct Page {
    /// Where it ended, after its redirects. Relative addresses in `html` start from `base`.
    pub address: String,
    pub base: String,
    pub title: String,
    pub html: String,
    /// The size of the whole page.
    pub width: f32,
    pub height: f32,
    /// Its style sheets, pictures and fonts, as they came.
    pub files: Vec<File>,
}

#[derive(Debug, PartialEq)]
pub struct File {
    pub address: String,
    pub kind: String,
    pub bytes: Vec<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    /// Not an address of the public web.
    Address,
    /// This computer has no web view, or not one that can be kept apart.
    NoWebView,
    /// The site did not answer, or refused.
    Unreachable,
    TooLong,
    TooLarge,
    /// The program ended without an answer.
    Broken,
}

impl Why {
    pub const ALL: [Why; 6] = [Why::Address, Why::NoWebView, Why::Unreachable, Why::TooLong, Why::TooLarge, Why::Broken];

    pub fn word(self) -> &'static str {
        match self {
            Why::Address => "address",
            Why::NoWebView => "no-web-view",
            Why::Unreachable => "unreachable",
            Why::TooLong => "too-long",
            Why::TooLarge => "too-large",
            Why::Broken => "broken",
        }
    }
}

impl fmt::Display for Why {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(match self {
            Why::Address => "This is not the address of a website.",
            Why::NoWebView => "This computer has no web view that Kalka can use safely.",
            Why::Unreachable => "The site did not answer.",
            Why::TooLong => "The site took too long to open.",
            Why::TooLarge => "The page is too large.",
            Why::Broken => "The page could not be read.",
        })
    }
}

/// A page being read. Dropping it stops everything.
pub struct Run {
    _stop: Sender<()>,
}

/// `kalka-page`, beside the app's own program.
pub fn program() -> Option<PathBuf> {
    let p = std::env::current_exe().ok()?.with_file_name(if cfg!(windows) { "kalka-page.exe" } else { "kalka-page" });
    p.is_file().then_some(p)
}

/// The address, and the one place of this computer or its network that is open to it.
fn where_to(ask: &Ask) -> Result<(String, Option<(String, u16)>), Why> {
    match address::clean(&ask.address) {
        Some(a) => Ok((a, None)),
        None => address::local(&ask.address).filter(|_| ask.typed).map(|(a, host, port)| (a, Some((host, port)))).ok_or(Why::Address),
    }
}

/// Reads a page. `on` is called from another thread; [`Event::Page`] or [`Event::Failed`] is the last,
/// and nothing comes after the [`Run`] is dropped.
pub fn read(program: &Path, ask: &Ask, on: impl Fn(Event) + Send + 'static) -> Result<Run, Why> {
    let (address, own) = where_to(ask)?;
    let ask = serde_json::json!({ "address": address, "own": own, "calm": ask.calm, "width": ask.width.clamp(200, 4000), "height": ask.height.clamp(200, 4000) });
    launch(program, ask, Gate::open(own), Vec::new(), Some(PATIENCE), on)
}

/// Shows a prototype until its window is closed, or the [`Run`] dropped. [`Event::Closed`] or
/// [`Event::Failed`] is the last.
pub fn show(program: &Path, show: Show, on: impl Fn(Event) + Send + 'static) -> Result<Run, Why> {
    let ask = serde_json::json!({ "address": path(&show.start), "files": true, "title": show.title, "width": show.width.clamp(200, 4000), "height": show.height.clamp(200, 4000) });
    launch(program, ask, Gate::open(None), show.files, None, on)
}

/// Shows a page in a window of its own, its scripts running, until that is closed or the [`Run`] dropped. The address
/// follows the rules of [`Ask::typed`]; `calm` is for pages that are read. [`Event::Closed`] or [`Event::Failed`] is
/// the last.
pub fn visit(program: &Path, title: &str, ask: &Ask, on: impl Fn(Event) + Send + 'static) -> Result<Run, Why> {
    let (address, own) = where_to(ask)?;
    let ask = serde_json::json!({ "address": address, "own": own, "title": title, "width": ask.width.clamp(200, 4000), "height": ask.height.clamp(200, 4000) });
    launch(program, ask, Gate::open(own), Vec::new(), None, on)
}

/// Runs a page of ours, given by its files, out of sight and with no way to the web, and reads it once
/// it stands still. [`Page::html`] is then the page as its scripts left it, scripts included, and there
/// are no [`Page::files`]. `start` is one of `files`; they find each other by their paths.
pub fn read_own(program: &Path, files: Vec<File>, start: &str, width: u32, height: u32, on: impl Fn(Event) + Send + 'static) -> Result<Run, Why> {
    let ask = serde_json::json!({ "address": path(start), "files": true, "width": width.clamp(200, 4000), "height": height.clamp(200, 4000) });
    launch(program, ask, Gate::shut(), files, Some(PATIENCE), on)
}

/// Keeps a page of ours open, out of sight, until the [`Run`] is dropped. The app is its site: `answer`
/// gives the page itself for the path `/`, then all it asks for by relative addresses, and hears what it
/// posts. There is nothing else it can reach. Video and sound play in it without a click.
///
/// `answer` is called on a thread for each connection and may wait before it answers. The page has six
/// connections at most, so it should not leave more than a few waiting; one that waits for ever keeps its
/// thread after the page has gone, so answer with nothing now and then.
///
/// [`Event::Shown`] tells that the page has loaded. [`Event::Closed`] or [`Event::Failed`] comes only if it
/// ends by itself, and is the last.
pub fn stay(program: &Path, width: u32, height: u32, answer: impl Fn(Request) -> Answer + Send + Sync + 'static, on: impl Fn(Event) + Send + 'static) -> Result<Run, Why> {
    // A name nobody else on this computer can guess, as the gate is open to all of it.
    let host = format!("{:016x}.kalka.test", chance());
    let ask = serde_json::json!({ "address": format!("http://{host}/"), "own": (&host, 80), "stays": true, "width": width.clamp(200, 4000), "height": height.clamp(200, 4000) });
    launch(program, ask, Gate::to_app(host, answer), Vec::new(), None, on)
}

fn chance() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    std::hash::RandomState::new().build_hasher().finish()
}

/// The name of a file, as an address has it.
fn path(name: &str) -> String {
    name.replace('%', "%25").replace('?', "%3F").replace('#', "%23").replace(' ', "%20")
}

fn launch(program: &Path, mut ask: serde_json::Value, gate: std::io::Result<Gate>, files: Vec<File>, patience: Option<Duration>, on: impl Fn(Event) + Send + 'static) -> Result<Run, Why> {
    let gate = gate.map_err(|_| Why::Broken)?;
    ask["gate"] = gate.port().into();
    let home = Home::new().map_err(|_| Why::Broken)?;
    let mut child = start(program, &home.0).map_err(|_| Why::Broken)?;
    let mut to = child.stdin.take().ok_or(Why::Broken)?;
    let from = child.stdout.take().ok_or(Why::Broken)?;
    let child = Arc::new(Mutex::new(child));
    let (stop, stopped) = channel();
    let (done, ended) = channel();
    let late = {
        let child = child.clone();
        std::thread::spawn(move || watch(&child, patience, &stopped, &ended))
    };
    std::thread::spawn(move || {
        let sent = files.iter().try_for_each(|f| wire::send_file(&mut to, &f.address, &f.kind, &f.bytes));
        drop(files);
        let end = match sent.and_then(|()| wire::send(&mut to, wire::ASK, &[ask.to_string().as_bytes()])) {
            Ok(()) => gather(from, &on),
            Err(e) if e.kind() == std::io::ErrorKind::InvalidInput => Err(Why::TooLarge),
            Err(_) => Err(Why::Broken),
        };
        let _ = done.send(());
        let how = late.join().unwrap_or(End::Itself);
        // The program goes first, then its way out, then its folder.
        drop((to, gate, home));
        match (how, end) {
            (End::Dropped, _) => {}
            (_, Ok(last)) => on(last),
            (End::Late, _) => on(Event::Failed(Why::TooLong)),
            (End::Itself, Err(w)) => on(Event::Failed(w)),
        }
    });
    Ok(Run { _stop: stop })
}

enum End {
    Itself,
    Late,
    Dropped,
}

/// Waits for the page to be read, for the app to give up, or for too long, then ends the program.
fn watch(child: &Mutex<Child>, patience: Option<Duration>, stopped: &Receiver<()>, ended: &Receiver<()>) -> End {
    let step = Duration::from_millis(50);
    let mut waited = Duration::ZERO;
    let end = loop {
        match ended.recv_timeout(step) {
            Err(RecvTimeoutError::Timeout) => {}
            _ => break End::Itself,
        }
        if stopped.try_recv() == Err(std::sync::mpsc::TryRecvError::Disconnected) {
            break End::Dropped;
        }
        waited += step;
        if patience.is_some_and(|p| waited >= p) {
            break End::Late;
        }
    };
    if let Ok(mut c) = child.lock() {
        let _ = c.kill();
        let _ = c.wait();
    }
    end
}

/// Reads what the program says, until its last word.
fn gather(from: impl std::io::Read, on: &impl Fn(Event)) -> Result<Event, Why> {
    let mut from = BufReader::new(from);
    let mut room = wire::MOST;
    let (mut files, mut shown) = (Vec::new(), false);
    loop {
        let (kind, body) = match wire::receive(&mut from, &mut room) {
            Ok(Some(m)) => m,
            Err(e) if e.kind() == std::io::ErrorKind::FileTooLarge => return Err(Why::TooLarge),
            Ok(None) if shown => return Ok(Event::Closed),
            _ => return Err(Why::Broken),
        };
        match kind {
            wire::PROGRESS => on(Event::Progress(body.first().map_or(0.0, |p| f32::from(*p.min(&100)) / 100.0))),
            wire::FILE if files.len() < wire::MOST_FILES => {
                let (address, kind, bytes) = wire::file_of(body).ok_or(Why::Broken)?;
                files.push(File { address, kind, bytes: settled(bytes) })
            }
            wire::FILE => return Err(Why::TooLarge),
            wire::PAGE => {
                let j: serde_json::Value = serde_json::from_slice(&body).map_err(|_| Why::Broken)?;
                let s = |k: &str| j[k].as_str().unwrap_or("").to_string();
                let n = |k: &str| j[k].as_f64().filter(|n| (0.0..1e6).contains(n)).unwrap_or(0.0) as f32;
                return Ok(Event::Page(Box::new(Page { address: s("address"), base: s("base"), title: s("title"), html: s("html"), width: n("width"), height: n("height"), files })));
            }
            // Said again when the prototype goes to another of its pages.
            wire::SHOWN => {
                if !std::mem::replace(&mut shown, true) {
                    on(Event::Shown)
                }
            }
            wire::FAILED => return Err(Why::ALL.into_iter().find(|w| w.word().as_bytes() == body).unwrap_or(Why::Broken)),
            _ => return Err(Why::Broken),
        }
    }
}

/// Sites hide their own elements until a script has made them. It had: without scripts they would stay
/// hidden for ever. As long as before, so that nothing else moves.
fn settled(mut css: Vec<u8>) -> Vec<u8> {
    const HIDDEN: &[u8] = b":not(:defined)";
    const NEVER: &[u8] = b":not(*)       ";
    let mut i = 0;
    while i + HIDDEN.len() <= css.len() {
        if css[i] == b':' && css[i..].starts_with(HIDDEN) {
            css[i..i + HIDDEN.len()].copy_from_slice(NEVER);
            i += HIDDEN.len()
        } else {
            i += 1
        }
    }
    css
}

/// The program's folder for one run: its home, and all it may write.
struct Home(PathBuf);

impl Home {
    fn new() -> std::io::Result<Home> {
        let p = std::env::temp_dir().join(format!("kalka-page-{:016x}", chance()));
        #[cfg(unix)]
        let private = |b: &mut std::fs::DirBuilder| {
            std::os::unix::fs::DirBuilderExt::mode(b, 0o700);
        };
        // On Windows the person's temporary folder is closed to others already.
        #[cfg(not(unix))]
        let private = |_: &mut std::fs::DirBuilder| {};
        let mut b = std::fs::DirBuilder::new();
        private(&mut b);
        // Fails if it is there already: nobody prepares it for us.
        b.create(&p)?;
        Ok(Home(p))
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        // The web view's own programs may take a moment to end, and hold files open on Windows.
        for wait in [0, 50, 200, 1000] {
            std::thread::sleep(Duration::from_millis(wait));
            if std::fs::remove_dir_all(&self.0).is_ok() || !self.0.exists() {
                return;
            }
        }
    }
}

/// What the web view needs of the person's surroundings, and nothing else: no key, no token, no path.
#[cfg(target_os = "macos")]
const KEPT: &[&str] = &["LANG", "__CF_USER_TEXT_ENCODING"];
#[cfg(windows)]
const KEPT: &[&str] = &["SystemRoot", "SystemDrive", "windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "LOCALAPPDATA", "USERPROFILE", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE"];
#[cfg(not(any(windows, target_os = "macos")))]
const KEPT: &[&str] = &["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "LANG", "LC_ALL"];

fn start(program: &Path, home: &Path) -> std::io::Result<Child> {
    let mut c = Command::new(program);
    c.env_clear().current_dir(home).stdin(Stdio::piped()).stdout(Stdio::piped());
    c.envs(KEPT.iter().filter_map(|n| Some((n, std::env::var_os(n)?))));
    if cfg!(windows) {
        c.env("TEMP", home).env("TMP", home);
    } else {
        c.env("HOME", home).env("TMPDIR", home).env("PATH", "/usr/bin:/bin");
    }
    // What a page says must not reach a log.
    c.stderr(if cfg!(debug_assertions) { Stdio::inherit() } else { Stdio::null() });
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
    c.spawn()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sent(f: impl Fn(&mut Vec<u8>)) -> Result<Page, Why> {
        let mut b = Vec::new();
        f(&mut b);
        gather(&b[..], &|_| {}).map(|e| if let Event::Page(p) = e { *p } else { Page::default() })
    }

    #[test]
    fn a_page_is_put_together() {
        let p = sent(|b| {
            wire::send(b, wire::PROGRESS, &[&[200]]).unwrap();
            wire::send_file(b, "https://a.com/a.css", "text/css", b"x-y:not(:defined){}").unwrap();
            wire::send(b, wire::PAGE, &[br#"{"address":"https://a.com/","title":"A","html":"<html>","width":1440,"height":-3}"#]).unwrap();
        });
        let p = p.unwrap();
        assert_eq!((&*p.address, &*p.title, &*p.html, p.width, p.height), ("https://a.com/", "A", "<html>", 1440.0, 0.0));
        assert_eq!(p.files, [File { address: "https://a.com/a.css".into(), kind: "text/css".into(), bytes: b"x-y:not(*)       {}".to_vec() }]);
    }

    #[test]
    fn what_does_not_hold_is_refused() {
        assert_eq!(sent(|_| {}).unwrap_err(), Why::Broken);
        assert_eq!(sent(|b| wire::send(b, 77, &[]).unwrap()).unwrap_err(), Why::Broken);
        assert_eq!(sent(|b| wire::send(b, wire::PAGE, &[b"nonsense"]).unwrap()).unwrap_err(), Why::Broken);
        assert_eq!(sent(|b| wire::send(b, wire::FAILED, &[b"unreachable"]).unwrap()).unwrap_err(), Why::Unreachable);
        assert_eq!(sent(|b| wire::send(b, wire::FAILED, &[b"<b>anything</b>"]).unwrap()).unwrap_err(), Why::Broken);
    }
}
