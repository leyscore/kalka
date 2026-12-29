// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! `kalka-machine <port> <folder>`: holds one project of code for a Kalka that is in a browser. The project is opened by
//! the same crate as on a computer (`kalka_sites::code`); this program only speaks for it.
//!
//! What it answers, to the one server in front of it, which knows who asks:
//!
//! - `POST /.kalka/do` and `GET /.kalka/job?<n>`: the calls of `kalka_sites::far`;
//! - `GET /.kalka/room`: all that is worth keeping when the machine goes, as one file; `PUT /.kalka/room` gives it back
//!   to a new one, before anything else;
//! - anything else is for the site as its own tool serves it.
//!
//! The machine is thrown away with all it has: the libraries are brought again, and the copy is made again.
mod http;
mod project;

use http::{Asked, answer, read};
use kalka_sites::far::{Call, DO, Desk, FILE, JOB, KEEP, Reply, Said};
use project::Opened;
use std::collections::HashMap;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// How long one waits for a work before asking again: what is between us may cut a line that says nothing.
const TURN: Duration = Duration::from_secs(15);
/// What is not kept, wherever it is: it is brought or made again.
const LEFT: [&str; 4] = ["node_modules", ".git", ".next", ".astro"];
/// The same, by its place in the room: a project may have folders of these names.
const OURS: [&str; 2] = ["./room/native", "./room/copy"];

struct Work {
    said: Option<Said>,
    writes: bool,
}
#[derive(Default)]
struct Works {
    last: u64,
    all: HashMap<u64, Work>,
}
struct Machine {
    room: PathBuf,
    desk: Mutex<Option<Desk>>,
    works: Mutex<Works>,
    bell: Condvar,
    /// Where the tool of the site serves it: known once a page was opened.
    site: Mutex<Option<String>>,
    folder: Mutex<Option<PathBuf>>,
}
fn held<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Machine {
    fn work(self: &Arc<Self>, body: Vec<u8>, name: &str) -> Option<u64> {
        // The window knows the site by the name of this machine.
        let words = String::from_utf8(body).ok()?;
        let here = held(&self.site).clone();
        let words = here.map_or(words.clone(), |h| words.replace(name, &h));
        let call: Call = serde_json::from_str(&words).ok()?;
        let id = {
            let mut w = held(&self.works);
            w.last += 1;
            let id = w.last;
            w.all.insert(id, Work { said: None, writes: call.writes() });
            id
        };
        let me = self.clone();
        std::thread::spawn(move || {
            let one = me.clone();
            let run = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || one.run(call)));
            let said = run.unwrap_or_else(|_| Err(kalka_sites::Trouble::Refused("file".into(), String::new()).into()));
            if let Some(w) = held(&me.works).all.get_mut(&id) {
                w.said = Some(said)
            }
            me.bell.notify_all()
        });
        Some(id)
    }
    fn run(&self, call: Call) -> Said {
        let mut desk = held(&self.desk);
        if let Call::Start(how) = call {
            if desk.is_none() {
                match project::open(&self.room, &how)? {
                    Opened::Ready(p, at) => {
                        *desk = Some(Desk::new(p, Box::new(|at| project::look(at, true).ok())));
                        *held(&self.folder) = at.canonicalize().ok()
                    }
                    Opened::Several(all) => return serde_json::to_value(kalka_sites::far::Started::Several(all)).map_err(|_| kalka_sites::far::No::NoShop),
                }
            }
            return serde_json::to_value(kalka_sites::far::Started::Ready).map_err(|_| kalka_sites::far::No::NoShop);
        }
        let disk = |e: std::io::Error| kalka_sites::far::No::from(kalka_sites::Trouble::Refused("file".into(), e.to_string()));
        if let Call::Put(files) = call {
            if desk.is_some() {
                return Err(kalka_sites::Trouble::Refused("file".into(), String::new()).into());
            }
            return project::put(&self.room, files).map_err(disk).map(|()| serde_json::Value::Null);
        }
        // It is a new one, and nobody told it which project it is for.
        let Some(d) = desk.as_mut() else { return Err(kalka_sites::Trouble::Refused("asleep".into(), String::new()).into()) };
        if let (Call::Take(from), Some(at)) = (&call, &*held(&self.folder)) {
            return project::take(at, *from).map_err(disk).and_then(|all| serde_json::to_value(all).map_err(|_| kalka_sites::far::No::NoShop));
        }
        let said = d.answer(call);
        if let Some(at) = d.serves().and_then(origin) {
            *held(&self.site) = Some(at)
        }
        said
    }
    /// A file of the project, and nothing beside it: links are followed first.
    fn file(&self, name: &str) -> Option<Vec<u8>> {
        let folder = held(&self.folder).clone()?;
        let at = folder.join(kalka_net::decoded(name).trim_start_matches('/')).canonicalize().ok()?;
        (at.starts_with(&folder) && at.is_file()).then(|| std::fs::read(at).ok()).flatten()
    }
    fn wait(&self, id: u64, name: &str, to: TcpStream) -> std::io::Result<()> {
        let from = Instant::now();
        let mut w = held(&self.works);
        loop {
            match w.all.get(&id) {
                None => {
                    drop(w);
                    return answer(to, 404, &[], b"");
                }
                Some(k) if k.said.is_some() => break,
                _ => {}
            }
            let left = TURN.saturating_sub(from.elapsed());
            if left.is_zero() {
                drop(w);
                let body = serde_json::to_vec(&Reply::Working(id)).unwrap_or_default();
                return answer(to, 200, &[("content-type", "application/json")], &body);
            }
            w = self.bell.wait_timeout(w, left).unwrap_or_else(PoisonError::into_inner).0
        }
        let Some(Work { said: Some(said), writes }) = w.all.remove(&id) else { return Ok(()) };
        drop(w);
        let good = said.is_ok();
        let mut body = serde_json::to_string(&Reply::Done(said)).unwrap_or_default();
        if let Some(h) = &*held(&self.site) {
            body = body.replace(h, name)
        }
        let mut head = vec![("content-type", "application/json")];
        if writes && good {
            head.push((KEEP, "1"))
        }
        answer(to, 200, &head, body.as_bytes())
    }
    fn serve(self: Arc<Self>, mut from: TcpStream) -> std::io::Result<()> {
        from.set_read_timeout(Some(Duration::from_secs(120)))?;
        let Some(q) = read(&mut from)? else { return Ok(()) };
        // What the window calls this machine, `https://` and all.
        let name = q.header("x-kalka-name").unwrap_or_default().to_string();
        let (path, rest) = q.path.split_once('?').unwrap_or((&q.path, ""));
        match (q.method.as_str(), path) {
            ("GET", "/.kalka/ready") => answer(from, 200, &[], b"ready"),
            ("POST", DO) => match self.work(q.body, &name) {
                Some(id) => self.wait(id, &name, from),
                None => answer(from, 400, &[], b""),
            },
            ("GET", JOB) => self.wait(rest.parse().unwrap_or(0), &name, from),
            ("GET", FILE) => match self.file(rest) {
                Some(b) => answer(from, 200, &[("content-type", "application/octet-stream")], &b),
                None => answer(from, 404, &[], b""),
            },
            ("GET", "/.kalka/room") => {
                // Nothing moves meanwhile.
                let _desk = held(&self.desk);
                match pack(&self.room) {
                    Ok(b) => answer(from, 200, &[("content-type", "application/gzip")], &b),
                    Err(_) => answer(from, 500, &[], b""),
                }
            }
            ("PUT", "/.kalka/room") => {
                let desk = held(&self.desk);
                let done = desk.is_none() && unpack(&self.room, &q.body).is_ok();
                answer(from, if done { 204 } else { 409 }, &[], b"")
            }
            _ if path.starts_with("/.kalka/") => answer(from, 404, &[], b""),
            _ => {
                let site = held(&self.site).clone();
                match site {
                    Some(at) => pass(q, &at, &name, from),
                    None => answer(from, 503, &[], b""),
                }
            }
        }
    }
}
/// `http://127.0.0.1:4321` of an address there.
fn origin(at: &str) -> Option<String> {
    let rest = at.strip_prefix("http://")?;
    let host = rest.split(['/', '?', '#']).next()?;
    let name = host.rsplit_once(':').map_or(host, |h| h.0);
    kalka_net::is_here(name).then(|| format!("http://{host}"))
}
fn pass(q: Asked, at: &str, name: &str, to: TcpStream) -> std::io::Result<()> {
    http::pass(q, at.trim_start_matches("http://"), (at, name), to)
}
/// All the room but what is made again.
fn pack(room: &Path) -> std::io::Result<Vec<u8>> {
    let mut c = Command::new("tar");
    c.arg("-czf").arg("-");
    for l in LEFT {
        c.arg(format!("--exclude={l}"));
    }
    c.arg("--anchored");
    for l in OURS {
        c.arg(format!("--exclude={l}"));
    }
    let out = c.arg("-C").arg(room).arg(".").stdin(Stdio::null()).stderr(Stdio::null()).output()?;
    // 1: a file moved while it was read, which is no matter here.
    if out.status.code().is_some_and(|c| c < 2) { Ok(out.stdout) } else { Err(std::io::Error::other("tar")) }
}
fn unpack(room: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    std::fs::create_dir_all(room)?;
    let mut c = Command::new("tar").args(["-xzf", "-", "--no-same-owner", "-C"]).arg(room).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
    if let Some(mut i) = c.stdin.take() {
        i.write_all(bytes)?
    }
    if c.wait()?.success() { Ok(()) } else { Err(std::io::Error::other("tar")) }
}

fn main() {
    let mut args = std::env::args().skip(1);
    let port: u16 = args.next().and_then(|p| p.parse().ok()).unwrap_or(8080);
    let room = args.next().map_or_else(|| PathBuf::from("/kalka/room"), PathBuf::from);
    // `KALKA_HOST` for the trials: a machine is alone behind what asks it.
    let host = std::env::var("KALKA_HOST").unwrap_or_else(|_| "0.0.0.0".into());
    let door = match std::fs::create_dir_all(&room).and_then(|()| TcpListener::bind((host.as_str(), port))) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("kalka-machine: {e}");
            std::process::exit(1)
        }
    };
    println!("ready {port}");
    let me = Arc::new(Machine { room, desk: Mutex::new(None), works: Mutex::default(), bell: Condvar::new(), site: Mutex::new(None), folder: Mutex::new(None) });
    for from in door.incoming().flatten() {
        let me = me.clone();
        std::thread::spawn(move || {
            let _ = me.serve(from);
        });
    }
}
