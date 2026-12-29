// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A conversation with a model, on a thread of its own. The window gives it what the person says, and
//! takes the news between two frames.
//!
//! ```text
//! Mind::Key     we ask the service ourselves; a tool it calls comes as News::Call, for the window to run
//! Mind::Claude  Claude Code, with the person's subscription ┐ it runs its tools itself,
//! Mind::Codex   Codex, the same                            │ through `kalka --mcp`
//! Mind::Gemini  Gemini CLI, with its key or its company     │
//! Mind::Pi      Pi, with all it was signed in to            ┘
//! ```
//!
//! News::Writing gives the HTML of a tool while the model is still writing it: the window draws it.
//! Codex and Gemini CLI do not show it, and draw all at once.
mod codex;
pub use codex::{models as codex_models, picture as codex_picture};
mod claude;
mod gemini;
mod key;
mod leave;
mod partial;
mod pi;
pub use pi::models as pi_models;
mod program;
mod service;
mod speech;

pub use kalka_agent::Answer;
pub use partial::Partial;
pub use speech::is_told_how_much;

pub use service::{Reach, Service};

use kalka_net::Net;
use kalka_prefs::Served;
use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};

/// Who answers.
#[derive(Clone)]
pub enum Mind {
    Key { served: Served, key: Option<String> },
    /// The program, and the model asked of it, empty for the one it is set to.
    Claude { program: PathBuf, model: String },
    Codex { program: PathBuf, model: String },
    Gemini { program: PathBuf, model: String },
    Pi { program: PathBuf, model: String },
}

pub struct How {
    /// What it is told before anything.
    pub system: String,
    /// The tools, as MCP lists them; null for a program that is to have none.
    pub tools: Value,
    /// `low` to `max`, or empty for the usual.
    pub effort: String,
    /// How many answers it may give in a turn, tools between them; 0 for no limit.
    pub steps: u32,
    /// A folder with nothing in it, where programs start.
    pub folder: PathBuf,
    /// The app, for programs to call as `kalka --mcp`.
    pub kalka: PathBuf,
    /// Told to `kalka --mcp`, which tells the app: the calls of a program are then known to be this
    /// conversation's.
    pub talk: u64,
    /// The program's own name for a conversation to go on with.
    pub resume: Option<String>,
    /// Claude Code brings the skills and helpers the person gave it.
    pub skills: bool,
    /// Who looks at pictures for a model asked with a key that cannot.
    pub eyes: Option<Mind>,
    pub hands: Hands,
    /// The servers a program can call beside the app. For a model asked with a key, the app calls them itself and
    /// lists their tools with its own.
    pub services: Vec<Service>,
}

/// What a program may do beside the design. A model asked with a key has none of it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Hands {
    /// The project's folder, when it has one: without it, no file and no command.
    pub folder: Option<PathBuf>,
    pub acts: Acts,
    /// It has a way to the web, and needs no leave for it.
    pub web: bool,
    pub web_free: bool,
}
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Acts {
    #[default]
    Reads,
    /// Asks before each change.
    Asks,
    /// Changes the project's files, asks for the rest.
    Safe,
    All,
}

/// JPEG, PNG, WebP or GIF.
#[derive(Clone)]
pub struct Picture {
    pub kind: &'static str,
    pub bytes: Vec<u8>,
}

/// What the person says.
#[derive(Clone, Default)]
pub struct Ask {
    pub text: String,
    pub pictures: Vec<Picture>,
    /// What the app adds: the state of the document.
    pub around: String,
}
impl Ask {
    /// All of it in one text, for a program that takes one. At its start, a slash would be an order to the program.
    fn whole(&self) -> String {
        match self.around.trim() {
            "" if self.text.starts_with('/') => format!(" {}", self.text),
            "" => self.text.clone(),
            a => format!("<kalka>\n{a}\n</kalka>\n\n{}", self.text),
        }
    }
}

#[derive(Debug)]
pub enum News {
    /// The program's name for this conversation, to resume it.
    Named(String),
    /// More words of the answer.
    Said(String),
    /// More words of what it thinks.
    Thought(String),
    /// It begins to call a tool.
    Calling { call: String, tool: String },
    /// What the tool will be given, as far as it is written: whole values, but for `html`, which grows.
    Writing { call: String, tool: String, args: Map<String, Value> },
    /// The window must run this, and answer.
    Call { call: String, tool: String, args: Value, reply: Sender<Answer> },
    /// A program wants to use a tool of its own, and waits for leave: why not, when it is no.
    May { tool: String, args: Value, reply: Sender<Result<(), String>> },
    /// A tool answered.
    Did { call: String, failed: bool, text: String },
    /// The connection was cut and the answer begins again: its words and its calls so far go.
    Again,
    /// These calls will not be made after all: what was drawn of them goes.
    Forget(Vec<String>),
    Used(Used),
    /// The turn is over: why, when it did not end by itself.
    Over(Option<Why>),
}

/// Why a turn stopped.
#[derive(Debug, PartialEq)]
pub enum Why {
    /// The person stopped it.
    Stopped,
    /// It reached the most answers a turn may have.
    Steps,
    /// The model would not.
    Refused,
    Failed(String),
}

/// What an answer cost, in tokens.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Used {
    /// Those read from the cache included.
    pub read: i64,
    pub cached: i64,
    pub written: i64,
    /// In dollars, when it is said.
    pub cost: Option<f32>,
}

enum Order {
    /// The person is about to ask: get ready.
    Warm,
    Say(Ask),
}

/// What the thread of a conversation has to stop on.
#[derive(Default)]
struct Halt {
    stop: AtomicBool,
    busy: AtomicBool,
    net: Mutex<Net>,
    /// How to interrupt a program.
    program: Mutex<Option<program::Interrupt>>,
}
impl Halt {
    fn asked(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }
    fn net(&self) -> Net {
        self.net.lock().map(|n| n.clone()).unwrap_or_default()
    }
}

/// To tell the window; it is woken each time.
#[derive(Clone)]
struct Tell {
    to: Sender<News>,
    wake: Arc<dyn Fn() + Send + Sync>,
}
impl Tell {
    fn say(&self, n: News) {
        if self.to.send(n).is_ok() {
            (self.wake)()
        }
    }
}

/// Dropping it stops the model and ends its program.
pub struct Talk {
    orders: Option<Sender<Order>>,
    news: Receiver<News>,
    halt: Arc<Halt>,
}
impl Talk {
    pub fn start(mind: Mind, how: How, wake: Arc<dyn Fn() + Send + Sync>) -> std::io::Result<Talk> {
        let (orders, inbox) = channel();
        let (to, news) = channel();
        let halt = Arc::new(Halt::default());
        let (h, tell) = (halt.clone(), Tell { to, wake });
        kalka_here::thread::Builder::new().name("chat".into()).spawn(move || {
            let mut mind = turns(mind, how);
            while let Some(o) = kalka_here::next(&inbox, &*h) {
                match o {
                    Order::Warm => mind.warm(&h, &tell),
                    Order::Say(ask) => {
                        // A stopped `Net` is stopped for good.
                        if let Ok(mut n) = h.net.lock()
                            && n.is_stopped()
                            && !h.asked()
                        {
                            *n = Net::new()
                        }
                        let end = if h.asked() { Err(Why::Stopped) } else { mind.turn(ask, &h, &tell) };
                        h.busy.store(false, Ordering::SeqCst);
                        tell.say(News::Over(end.err()))
                    }
                }
            }
        })?;
        Ok(Talk { orders: Some(orders), news, halt })
    }
    /// The person begins to write: what takes time before the first word is done now. Asks no model.
    pub fn warm(&self) {
        if let Some(o) = &self.orders {
            let _ = o.send(Order::Warm);
            kalka_here::said(&*self.halt)
        }
    }
    /// Said once the last turn is over.
    pub fn say(&self, ask: Ask) {
        self.halt.stop.store(false, Ordering::SeqCst);
        self.halt.busy.store(true, Ordering::SeqCst);
        if let Some(o) = &self.orders {
            let _ = o.send(Order::Say(ask));
            kalka_here::said(&*self.halt)
        }
    }
    pub fn is_busy(&self) -> bool {
        self.halt.busy.load(Ordering::SeqCst)
    }
    /// It was told to stop, and has not yet.
    pub fn is_stopping(&self) -> bool {
        self.halt.asked()
    }
    /// Ends the turn; `News::Over` still comes.
    pub fn stop(&self) {
        if !self.is_busy() {
            return;
        }
        self.halt.stop.store(true, Ordering::SeqCst);
        self.halt.net().stop();
        if let Ok(p) = self.halt.program.lock()
            && let Some(p) = &*p
        {
            p.now()
        }
    }
    pub fn news(&self) -> Option<News> {
        self.news.try_recv().ok()
    }
    /// Waits for the next news, for tests and programs without a window.
    pub fn wait(&self, most: std::time::Duration) -> Option<News> {
        self.news.recv_timeout(most).ok()
    }
}
impl Drop for Talk {
    fn drop(&mut self) {
        self.stop();
        self.orders = None;
        kalka_here::said(&*self.halt)
    }
}

/// One way to get answers.
trait Turn {
    fn warm(&mut self, halt: &Halt, tell: &Tell);
    fn turn(&mut self, ask: Ask, halt: &Halt, tell: &Tell) -> Result<(), Why>;
}

fn turns(mind: Mind, how: How) -> Box<dyn Turn> {
    match mind {
        Mind::Key { served, key } => Box::new(key::Key::new(served, key, how)),
        Mind::Claude { program, model } => Box::new(claude::Claude::new(program, model, how)),
        Mind::Codex { program, model } => Box::new(codex::Codex::new(program, model, how)),
        Mind::Gemini { program, model } => Box::new(gemini::Gemini::new(program, model, how)),
        Mind::Pi { program, model } => Box::new(pi::Pi::new(program, model, how)),
    }
}

/// Asks one thing, without tools or a conversation, and waits for the answer: never on the window's thread.
/// `folder` is where a program starts.
pub fn once(mind: Mind, system: &str, ask: Ask, folder: PathBuf) -> Result<(String, Used), Why> {
    one(mind, system, ask, folder, &Halt::default())
}
fn one(mind: Mind, system: &str, ask: Ask, folder: PathBuf, halt: &Halt) -> Result<(String, Used), Why> {
    // Codex names its pictures after the conversation.
    static NUMBER: AtomicU64 = AtomicU64::new(1 << 40);
    let how = How { system: system.into(), tools: Value::Null, effort: "low".into(), steps: 1, folder, kalka: PathBuf::new(), talk: NUMBER.fetch_add(1, Ordering::Relaxed), resume: None, skills: false, eyes: None, hands: Hands::default(), services: vec![] };
    let (to, news) = channel();
    let end = turns(mind, how).turn(ask, halt, &Tell { to, wake: Arc::new(|| {}) });
    let (mut said, mut used) = (String::new(), Used::default());
    for n in news.try_iter() {
        match n {
            News::Said(w) => said.push_str(&w),
            News::Again => said.clear(),
            News::Used(u) => used = Used { read: used.read + u.read, cached: used.cached + u.cached, written: used.written + u.written, cost: u.cost.map(|c| c + used.cost.unwrap_or(0.0)).or(used.cost) },
            _ => {}
        }
    }
    end.map(|()| (said.trim().to_string(), used))
}

fn base64(b: &[u8]) -> String {
    kalka_agent::base64(b)
}
/// What a service is first asked, for tests.
#[doc(hidden)]
pub fn request(s: &Served, how: &How) -> Value {
    speech::body(s, how, &speech::tools(s, &how.tools), &[], Default::default())
}
