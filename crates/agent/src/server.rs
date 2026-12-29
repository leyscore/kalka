// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How agents reach the app: a port of this computer, and `kalka --mcp`, the same program started by an agent,
//! without a window, which passes what they say on to it.
//!
//! The port answers only who knows the key, kept in a file that only the person can read. A page in a
//! browser cannot get through: it knows no key, and a request that names another host or comes from a
//! site is refused before the key is looked at.
use crate::desk::{Answer, Desk, Worker, do_it};
use crate::mcp::{self, Asked};
use crate::read::brief;
use crate::{Reader, Studio, catalog, former};
use kalka_canvas::Wake;
use serde_json::{Value, json};
use std::collections::HashSet;
use kalka_here::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

/// Tried first, so that an app set up by hand with an address keeps working.
pub const PORT: u16 = 7620;
/// The longest message: a picture in a design is long.
const MOST: u64 = 32 << 20;
const AT_ONCE: usize = 64;
const HELLO: &str = "KALKA1";
/// The app gives it to the programs it starts for a conversation of its own; they give it to `kalka --mcp`.
const TALK: &str = "KALKA_TALK";

/// Where the server is, and the key it wants.
#[derive(Clone, Debug, PartialEq)]
pub struct Address {
    pub port: u16,
    pub key: String,
}
impl Address {
    /// For an app that speaks to MCP servers over HTTP.
    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/mcp", self.port)
    }
}

/// What the person decided about tools.
#[derive(Clone, Default)]
pub struct Choice {
    /// Tools switched off.
    pub off: Vec<String>,
    /// Shows agents every tool instead of the usual ones.
    pub whole: bool,
    /// The conversations whose agent only reviews.
    pub reviewers: Vec<u64>,
    /// The conversations about a site made elsewhere, and whether such a one is in front.
    pub on_sites: Vec<u64>,
    pub site: bool,
}

struct Shared {
    key: String,
    port: u16,
    choice: RwLock<Choice>,
    calls: Mutex<Sender<Call>>,
    wake: Wake,
    sessions: AtomicU64,
    open: AtomicUsize,
    stop: AtomicBool,
    /// The agents connected through the program of Kalka 0.3.2.
    former: Mutex<former::Known>,
}

pub struct Server {
    pub address: Address,
    shared: Arc<Shared>,
    calls: Receiver<Call>,
    /// Says which port this process has.
    note: PathBuf,
    former: Option<former::Note>,
}

/// Something an agent asks the window.
pub struct Call {
    /// One conversation of one program.
    pub session: u64,
    /// What the program says it is: `claude-code`. Empty when it did not say.
    pub client: String,
    /// The conversation of the app it is part of, for a program the app started.
    pub talk: Option<u64>,
    /// It is not on this computer: what it is told says nothing of the person's folders.
    pub far: bool,
    what: What,
    reply: Sender<Value>,
}
enum What {
    Hello(Value),
    Tool { id: Value, name: String, args: Value },
    Bye,
}

impl Call {
    /// The program left: what was kept for its session can go.
    pub fn is_goodbye(&self) -> bool {
        matches!(self.what, What::Bye)
    }
    /// The tool it wants to run.
    pub fn tool(&self) -> Option<&str> {
        match &self.what {
            What::Tool { name, .. } => Some(name),
            _ => None,
        }
    }
    /// Does it, on the window's thread. The answer goes to the agent by itself, later when it needs a
    /// picture.
    pub fn run(self, desk: &mut dyn Desk, w: &mut Worker, studio: &mut Studio) {
        match self.what {
            What::Hello(answer) => {
                let _ = self.reply.send(mcp::hello(answer, &brief(desk, mcp::room(desk.site().is_some())), desk.site().is_some()));
            }
            What::Tool { id, name, args } => do_it(desk, w, studio, &name, &args, move |a| drop(self.reply.send(mcp::answer(&id, &a)))),
            What::Bye => {}
        }
    }
    /// What the tool is given.
    pub fn args(&self) -> &Value {
        match &self.what {
            What::Tool { args, .. } => args,
            _ => &Value::Null,
        }
    }
    /// Answers that it cannot be done.
    pub fn refuse(self, why: &str) {
        self.answer(&Answer::refused(why))
    }
    /// Answers for a tool that the window runs itself.
    pub fn answer(self, a: &Answer) {
        let _ = self.reply.send(match self.what {
            What::Hello(answer) => answer,
            What::Tool { id, .. } => mcp::answer(&id, a),
            What::Bye => return,
        });
    }
}

impl Server {
    /// Opens the port. `home` is the app's own folder; `wake` is called when there is something to
    /// [`take`](Server::take).
    pub fn start(home: &Path, wake: Wake) -> io::Result<Server> {
        let key = key(home)?;
        let line = TcpListener::bind((Ipv4Addr::LOCALHOST, PORT)).or_else(|_| TcpListener::bind((Ipv4Addr::LOCALHOST, 0)))?;
        let port = line.local_addr()?.port();
        let notes = home.join("agents");
        fs::create_dir_all(&notes)?;
        forget_the_gone(&notes);
        let note = notes.join(format!("{}.port", kalka_here::run_number()));
        fs::write(&note, port.to_string())?;
        let (tell, calls) = channel();
        let shared = Arc::new(Shared { key: key.clone(), port, choice: RwLock::default(), calls: Mutex::new(tell), wake, sessions: AtomicU64::new(1), open: AtomicUsize::new(0), stop: AtomicBool::new(false), former: Mutex::default() });
        let s = shared.clone();
        kalka_here::thread::Builder::new().name("agents".into()).spawn(move || {
            for c in line.incoming() {
                if s.stop.load(Ordering::Relaxed) {
                    return;
                }
                let Ok(c) = c else {
                    // Too many files open, most likely: not a reason to spin.
                    kalka_here::thread::sleep(Duration::from_millis(50));
                    continue;
                };
                if s.open.fetch_add(1, Ordering::Relaxed) >= AT_ONCE {
                    s.open.fetch_sub(1, Ordering::Relaxed);
                    continue;
                }
                let t = s.clone();
                let run = move || {
                    let _ = t.serve(c);
                    t.open.fetch_sub(1, Ordering::Relaxed);
                };
                if kalka_here::thread::Builder::new().name("agent".into()).spawn(run).is_err() {
                    s.open.fetch_sub(1, Ordering::Relaxed);
                }
            }
        })?;
        Ok(Server { address: Address { port, key }, shared, calls, note, former: None })
    }
    /// Lets in the agents that were connected to Kalka 0.3.2 through a program of their own, which looks for the app
    /// `at` this place.
    pub fn is_found(&mut self, at: PathBuf) -> io::Result<()> {
        self.former = Some(former::Note::leave(at, self.address.port, &self.address.key)?);
        Ok(())
    }
    /// The next thing asked. In the order each agent asked.
    pub fn take(&self) -> Option<Call> {
        self.calls.try_recv().ok()
    }
    /// The same, after a wait for it.
    pub fn take_in(&self, wait: Duration) -> Option<Call> {
        self.calls.recv_timeout(wait).ok()
    }
    /// For those who come from elsewhere, from any thread.
    pub fn far(&self) -> Far {
        Far { shared: self.shared.clone(), sessions: Mutex::default() }
    }
    pub fn choose(&self, c: Choice) {
        if let Ok(mut now) = self.shared.choice.write() {
            *now = c
        }
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.note);
        self.shared.stop.store(true, Ordering::Relaxed);
        // Lets the thread that waits see it.
        let _ = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, self.address.port)), Duration::from_millis(200));
    }
}

/// The key, made once: 32 bytes of chance, readable by the person alone.
fn key(home: &Path) -> io::Result<String> {
    let at = home.join("agents.key");
    if let Ok(k) = fs::read_to_string(&at)
        && k.len() == 64
        && k.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Ok(k);
    }
    fs::create_dir_all(home)?;
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(io::Error::other)?;
    let k: String = b.iter().map(|b| format!("{b:02x}")).collect();
    write_alone(&at, k.as_bytes())?;
    Ok(k)
}
/// A file that the person alone can read, there at once and whole.
pub(crate) fn write_alone(at: &Path, what: &[u8]) -> io::Result<()> {
    let mut new = at.as_os_str().to_owned();
    new.push(format!(".{}", kalka_here::run_number()));
    let new = PathBuf::from(new);
    let _ = fs::remove_file(&new);
    let mut o = fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(&new)?.write_all(what)?;
    fs::rename(&new, at)
}
fn ports(notes: &Path) -> Vec<(PathBuf, u16)> {
    let mut all: Vec<_> = fs::read_dir(notes).into_iter().flatten().flatten().filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path(), fs::read_to_string(e.path()).ok()?.trim().parse().ok()?))).collect();
    all.sort_by_key(|a| std::cmp::Reverse(a.0));
    all.into_iter().map(|(_, p, n)| (p, n)).collect()
}
fn reach(port: u16) -> io::Result<TcpStream> {
    let c = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), Duration::from_millis(500))?;
    c.set_nodelay(true)?;
    Ok(c)
}
/// Notes of apps that stopped without a word.
fn forget_the_gone(notes: &Path) {
    for (p, port) in ports(notes) {
        if reach(port).is_err() {
            let _ = fs::remove_file(p);
        }
    }
}

/// Compared whole, whatever the first letter that differs.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |n, (a, b)| n | (a ^ b)) == 0
}

/// Who is at the other end.
#[derive(Default)]
struct Who {
    session: u64,
    client: String,
    talk: Option<u64>,
    far: bool,
}

impl Shared {
    fn serve(self: &Arc<Self>, c: TcpStream) -> io::Result<()> {
        c.set_nodelay(true)?;
        c.set_read_timeout(Some(Duration::from_secs(10)))?;
        let mut r = BufReader::new(c.try_clone()?);
        let first = line(&mut r, 1024)?;
        match first.strip_prefix(HELLO) {
            Some(rest) => {
                let (key, client) = rest.trim().split_once(' ').unwrap_or((rest.trim(), ""));
                let (talk, client) = client.split_once(' ').and_then(|(t, c)| Some((t.strip_prefix("talk=")?.parse().ok(), c))).unwrap_or((None, client));
                if !same(key, &self.key) {
                    return Ok(());
                }
                self.talk(r, c, Who { session: self.session(), client: client.chars().take(60).collect(), talk, far: false })
            }
            None => self.http(r, c, first),
        }
    }
    fn session(&self) -> u64 {
        self.sessions.fetch_add(1, Ordering::Relaxed)
    }
    fn ask(&self, who: &Who, what: What, reply: Sender<Value>) {
        if let Ok(t) = self.calls.lock() {
            let _ = t.send(Call { session: who.session, client: who.client.clone(), talk: who.talk, far: who.far, what, reply });
        }
        (self.wake)()
    }
    /// Reads one message; what needs the window goes to it, and all answers go to `reply`. `false` when
    /// no answer will come.
    fn hear(&self, message: &str, who: &mut Who, reply: &Sender<Value>) -> bool {
        let choice = self.choice.read().map(|c| c.clone()).unwrap_or_default();
        let to = match who.talk {
            None => Reader::Other,
            Some(n) if choice.reviewers.contains(&n) => Reader::Reviewer,
            Some(_) => Reader::Chat,
        };
        let site = who.talk.map_or(choice.site, |n| choice.on_sites.contains(&n));
        match mcp::read(message, &choice.off, choice.whole, to, site) {
            Asked::Nothing => return false,
            Asked::Answered(v) => drop(reply.send(v)),
            Asked::Hello { answer, client: c, .. } => {
                // What one from elsewhere says of itself is not whom the person let in.
                if !who.far {
                    who.client = c.chars().take(60).collect()
                }
                self.ask(who, What::Hello(answer), reply.clone())
            }
            Asked::Tool { id, name, args } => self.ask(who, What::Tool { id, name, args }, reply.clone()),
        }
        true
    }

    /// `kalka --mcp`: a message a line, both ways, for as long as the agent lives.
    fn talk(&self, mut r: BufReader<TcpStream>, mut c: TcpStream, mut who: Who) -> io::Result<()> {
        c.set_read_timeout(None)?;
        c.write_all(b"OK\n")?;
        let (reply, answers) = channel::<Value>();
        // The window never writes to an agent itself: one that does not listen would stop it.
        kalka_here::thread::Builder::new().name("agent answers".into()).spawn(move || {
            for a in answers {
                let mut l = a.to_string();
                l.push('\n');
                if c.write_all(l.as_bytes()).is_err() {
                    return;
                }
            }
        })?;
        while let Ok(l) = line(&mut r, MOST) {
            if self.stop.load(Ordering::Relaxed) {
                break;
            }
            if !l.trim().is_empty() {
                self.hear(&l, &mut who, &reply);
            }
        }
        self.ask(&who, What::Bye, reply);
        Ok(())
    }

    /// MCP over HTTP: a message in the body of a POST, its answer in the body of the response.
    fn http(&self, mut r: BufReader<TcpStream>, mut c: TcpStream, mut first: String) -> io::Result<()> {
        loop {
            let q = Request::read(&first, &mut r)?;
            let (status, session, body) = self.answer(&q);
            let mut head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n", body.len());
            if let Some(s) = session {
                head.push_str(&format!("Mcp-Session-Id: {s}\r\n"))
            }
            if status.starts_with("405") {
                head.push_str("Allow: POST, DELETE\r\n")
            }
            head.push_str("\r\n");
            c.write_all(head.as_bytes())?;
            c.write_all(body.as_bytes())?;
            if q.close || !status.starts_with('2') {
                return Ok(());
            }
            c.set_read_timeout(Some(Duration::from_secs(120)))?;
            first = line(&mut r, 8192)?
        }
    }
    fn answer(&self, q: &Request) -> (&'static str, Option<u64>, String) {
        let ours = |h: &str| [format!("127.0.0.1:{}", self.port), format!("localhost:{}", self.port)].iter().any(|o| o == h);
        if !ours(&q.host) || !q.origin.is_empty() && !q.origin.strip_prefix("http://").is_some_and(ours) {
            return ("403 Forbidden", None, String::new());
        }
        // Whether Kalka is open is no secret.
        if q.path == "/health" {
            return ("200 OK", None, json!({ "status": "ok", "version": env!("CARGO_PKG_VERSION"), "authRequired": true }).to_string());
        }
        if !same(q.key.trim(), &self.key) {
            return ("401 Unauthorized", None, String::new());
        }
        if q.path == "/rpc" && q.method == "POST" {
            return ("200 OK", None, self.former(&q.body).to_string());
        }
        if q.path != "/mcp" {
            return ("404 Not Found", None, String::new());
        }
        let known = q.session.parse::<u64>().ok().filter(|s| *s < self.sessions.load(Ordering::Relaxed));
        let (reply, answers) = channel();
        match (q.method.as_str(), known) {
            ("POST", _) => {
                let session = known.unwrap_or_else(|| self.session());
                let mut who = Who { session, client: q.agent.split(['/', ' ']).next().unwrap_or("").into(), talk: None, far: false };
                if !self.hear(&q.body, &mut who, &reply) {
                    return ("202 Accepted", None, String::new());
                }
                drop(reply);
                match answers.recv() {
                    Ok(v) => ("200 OK", Some(session), v.to_string()),
                    Err(_) => ("500 Internal Server Error", None, String::new()),
                }
            }
            ("DELETE", Some(s)) => {
                self.ask(&Who { session: s, ..Who::default() }, What::Bye, reply);
                ("200 OK", None, String::new())
            }
            _ => ("405 Method Not Allowed", None, String::new()),
        }
    }
}

impl Shared {
    /// A call through the program of Kalka 0.3.2.
    fn former(&self, body: &str) -> Value {
        let no = |why: &str| json!({ "ok": false, "error": why });
        let asked = match former::read(serde_json::from_str(body).unwrap_or_default()) {
            Ok(a) => a,
            Err(why) => return no(&why),
        };
        let known = self.former.lock().unwrap_or_else(|e| e.into_inner()).who(&asked, kalka_here::Instant::now(), || self.session());
        let Some((session, client)) = known else {
            return no("Several agents are connected to Kalka through its older connection, which does not say which one asks this. Nothing was done: ask the person to connect you again from Kalka's settings, under MCP.");
        };
        let mut who = Who { session, client, ..Who::default() };
        let (reply, answers) = channel();
        // As any other call, so that what the person switched off stays off.
        let call = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": asked.name, "arguments": asked.args } });
        self.hear(&call.to_string(), &mut who, &reply);
        drop(reply);
        answers.recv().map_or_else(|_| no("Kalka closed before it answered."), |v| former::answer(&v["result"]))
    }
}

/// Agents that are not on this computer, whom something the person trusts let in already.
pub struct Far {
    shared: Arc<Shared>,
    /// The name of each session, which cannot be guessed, whose it is, and its number. The last used last.
    sessions: Mutex<Vec<(String, String, u64)>>,
}
/// Sessions kept for them.
const FAR: usize = 64;
/// Whoever passes on what they ask waits two minutes.
const PATIENCE: Duration = Duration::from_secs(115);
impl Far {
    /// MCP over HTTP, as on the port. `guest` is who it is and `name` what they are called; gives the status, the
    /// session and the body.
    pub fn answer(&self, guest: &str, name: &str, method: &str, session: &str, body: &str) -> (u16, Option<String>, String) {
        let gone = || (404, None, r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Session not found"}}"#.into());
        if !matches!(method, "POST" | "DELETE") {
            return (405, None, String::new());
        }
        let (reply, answers) = channel();
        let mut who = Who { client: name.chars().take(60).collect(), far: true, ..Who::default() };
        let key = {
            let mut all = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            let known = all.iter().position(|s| s.0 == session && s.1 == guest).map(|i| all.remove(i));
            if method == "DELETE" {
                let Some(s) = known else { return gone() };
                who.session = s.2;
                self.shared.ask(&who, What::Bye, reply);
                return (200, None, String::new());
            }
            let one = match known {
                Some(s) => s,
                None if !session.is_empty() => return gone(),
                None => {
                    let mut b = [0u8; 16];
                    if getrandom::fill(&mut b).is_err() {
                        return (500, None, String::new());
                    }
                    (b.iter().map(|b| format!("{b:02x}")).collect(), guest.to_string(), self.shared.session())
                }
            };
            who.session = one.2;
            let key = one.0.clone();
            all.push(one);
            if all.len() > FAR {
                let old = Who { session: all.remove(0).2, far: true, ..Who::default() };
                self.shared.ask(&old, What::Bye, reply.clone())
            }
            key
        };
        if !self.shared.hear(body, &mut who, &reply) {
            return (202, None, String::new());
        }
        drop(reply);
        match answers.recv_timeout(PATIENCE) {
            Ok(v) => (200, Some(key), v.to_string()),
            Err(RecvTimeoutError::Timeout) => (504, None, String::new()),
            Err(_) => (500, None, String::new()),
        }
    }
}

/// A line without its end. An error at the end of the stream, and past `most` bytes.
fn line(r: &mut impl BufRead, most: u64) -> io::Result<String> {
    let mut b = vec![];
    r.take(most).read_until(b'\n', &mut b)?;
    if b.pop() != Some(b'\n') {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    if b.last() == Some(&b'\r') {
        b.pop();
    }
    String::from_utf8(b).map_err(|_| io::ErrorKind::InvalidData.into())
}

#[derive(Default, Debug)]
struct Request {
    method: String,
    path: String,
    host: String,
    origin: String,
    key: String,
    session: String,
    agent: String,
    close: bool,
    body: String,
}
impl Request {
    fn read(first: &str, r: &mut impl BufRead) -> io::Result<Request> {
        let bad = || io::Error::from(io::ErrorKind::InvalidData);
        let mut w = first.split(' ');
        let (Some(method), Some(path), Some("HTTP/1.1")) = (w.next(), w.next(), w.next()) else { return Err(bad()) };
        let mut q = Request { method: method.into(), path: path.split('?').next().unwrap_or("").into(), ..Request::default() };
        let (mut length, mut chunked) = (0, false);
        for n in 0.. {
            let l = line(r, 16 << 10)?;
            if l.is_empty() {
                break;
            }
            if n > 100 {
                return Err(bad());
            }
            let (k, v) = l.split_once(':').ok_or_else(bad)?;
            let v = v.trim();
            match k.to_ascii_lowercase().as_str() {
                "host" => q.host = v.to_ascii_lowercase(),
                "origin" => q.origin = v.to_ascii_lowercase(),
                "authorization" => q.key = v.strip_prefix("Bearer ").unwrap_or("").into(),
                "mcp-session-id" => q.session = v.into(),
                "user-agent" => q.agent = v.chars().take(60).collect(),
                "connection" => q.close = v.eq_ignore_ascii_case("close"),
                "content-length" => length = v.parse::<u64>().map_err(|_| bad())?,
                "transfer-encoding" => chunked = v.eq_ignore_ascii_case("chunked"),
                _ => {}
            }
        }
        if length > MOST {
            return Err(bad());
        }
        let mut body = Vec::with_capacity(if chunked { 0 } else { length as usize + 1 });
        if chunked {
            loop {
                let size = u64::from_str_radix(line(r, 1024)?.split(';').next().unwrap_or("").trim(), 16).map_err(|_| bad())?;
                if size > MOST || size + body.len() as u64 > MOST {
                    return Err(bad());
                }
                if size == 0 {
                    while !line(r, 1024)?.is_empty() {}
                    break;
                }
                r.take(size).read_to_end(&mut body)?;
                line(r, 2)?;
            }
        } else {
            r.take(length).read_to_end(&mut body)?;
            if body.len() as u64 != length {
                return Err(bad());
            }
        }
        q.body = String::from_utf8(body).map_err(|_| bad())?;
        Ok(q)
    }
}

// ---- what agents start

/// What `kalka --mcp` does: passes lines from `from` to the app, and its answers to `to`, until `from`
/// ends. It answers by itself while the app is not there, so that an agent started first still learns
/// what Kalka can do, and finds the app once it opens.
pub fn bridge(home: &Path, from: impl BufRead, to: impl Write + Send + 'static) -> io::Result<()> {
    let to = Arc::new(Mutex::new(to));
    let say = |v: &Value| -> io::Result<()> {
        let mut t = to.lock().map_err(|_| io::ErrorKind::Other)?;
        writeln!(t, "{v}")?;
        t.flush()
    };
    let mut app: Option<TcpStream> = None;
    let mut reader: Option<kalka_here::thread::JoinHandle<()>> = None;
    // What was asked and not answered: when the app closes, the agent must not wait for ever.
    let waiting: Arc<Mutex<HashSet<String>>> = Arc::default();
    let gone = Arc::new(AtomicBool::new(false));
    let mut client = String::from("agent");
    let mut from = from;
    while let Ok(l) = line(&mut from, MOST) {
        if l.trim().is_empty() {
            continue;
        }
        let asked = mcp::read(&l, &[], false, Reader::Other, false);
        if let Asked::Hello { client: c, .. } = &asked {
            client = c.chars().filter(|c| !c.is_control()).collect()
        }
        if app.is_none() || gone.load(Ordering::Acquire) {
            gone.store(false, Ordering::Release);
            app = call(home, &client);
            if let Some(c) = &app {
                let (mut r, to, waiting, gone) = (BufReader::new(c.try_clone()?), to.clone(), waiting.clone(), gone.clone());
                reader = Some(kalka_here::thread::spawn(move || {
                    while let Ok(l) = line(&mut r, 4 * MOST) {
                        if let Ok(v) = serde_json::from_str::<Value>(&l) {
                            waiting.lock().expect("no one panics with it").remove(&v["id"].to_string());
                        }
                        let Ok(mut t) = to.lock() else { return };
                        if writeln!(t, "{l}").and_then(|_| t.flush()).is_err() {
                            return;
                        }
                    }
                    let left = std::mem::take(&mut *waiting.lock().expect("no one panics with it"));
                    gone.store(true, Ordering::Release);
                    for id in left {
                        let id = serde_json::from_str(&id).unwrap_or(Value::Null);
                        let Ok(mut t) = to.lock() else { return };
                        let _ = writeln!(t, "{}", mcp::answer(&id, &Answer::refused("Kalka closed before it answered. Ask the person to open it again, then look at the document before you go on."))).and_then(|_| t.flush());
                    }
                }))
            }
        }
        let id = match &asked {
            Asked::Hello { id, .. } | Asked::Tool { id, .. } => Some(id.clone()),
            Asked::Answered(v) => Some(v["id"].clone()),
            Asked::Nothing => None,
        };
        if let Some(c) = &mut app {
            if let Some(id) = &id {
                waiting.lock().expect("no one panics with it").insert(id.to_string());
            }
            if c.write_all(l.as_bytes()).and_then(|_| c.write_all(b"\n")).is_ok() {
                continue;
            }
            app = None;
            if !id.as_ref().is_some_and(|i| waiting.lock().expect("no one panics with it").remove(&i.to_string())) {
                continue;
            }
        }
        match asked {
            Asked::Nothing => {}
            Asked::Answered(v) => say(&v)?,
            Asked::Hello { answer, .. } => say(&answer)?,
            Asked::Tool { id, .. } => say(&mcp::answer(&id, &Answer::refused("Kalka is not open. Ask the person to open it, then try again.")))?,
        }
    }
    // The agent stopped speaking: what it asked is still answered.
    for _ in 0..600 {
        if app.is_none() || gone.load(Ordering::Acquire) || waiting.lock().expect("no one panics with it").is_empty() {
            break;
        }
        kalka_here::thread::sleep(Duration::from_millis(50))
    }
    if let Some(c) = app {
        let _ = c.shutdown(std::net::Shutdown::Both);
    }
    if let Some(r) = reader {
        let _ = r.join();
    }
    Ok(())
}
/// The app opened last that answers.
fn call(home: &Path, client: &str) -> Option<TcpStream> {
    let key = fs::read_to_string(home.join("agents.key")).ok()?;
    let talk = std::env::var(TALK).ok().filter(|t| t.parse::<u64>().is_ok()).map(|t| format!("talk={t} ")).unwrap_or_default();
    ports(&home.join("agents")).into_iter().find_map(|(_, port)| {
        let mut c = reach(port).ok()?;
        c.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
        writeln!(c, "{HELLO} {} {talk}{client}", key.trim()).ok()?;
        // Two letters and the end of the line, not a byte of what follows.
        let mut ok = [0; 3];
        c.read_exact(&mut ok).ok()?;
        c.set_read_timeout(None).ok()?;
        (&ok == b"OK\n").then_some(c)
    })
}

/// How to connect the usual agents, for the settings to show.
pub fn setup(program: &Path) -> Value {
    let p = program.to_string_lossy();
    json!({
        "claude": format!("claude mcp add --scope user {} -- {p:?} --mcp", mcp::SERVER),
        "codex": format!("codex mcp add {} -- {p:?} --mcp", mcp::SERVER),
        "json": { "mcpServers": { mcp::SERVER: { "command": p, "args": ["--mcp"] } } },
        "tools": catalog::LISTED,
    })
}
