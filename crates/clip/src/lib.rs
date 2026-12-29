// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Videos. Kalka decodes none itself: a clip is opened by the web view that comes with the system, which
//! knows those of its computer and plays their sound, in the program apart that runs pages. This side holds
//! the clip, says what to show, and gets pictures back.
pub use kalka_live::program;

use kalka_live::{Answer, Event, Request, Run};
use std::collections::VecDeque;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use kalka_here::Instant;
use std::time::Duration;

const PAGE: &str = include_str!("clip.html");
/// How long the page waits for an order before it asks again.
const WAIT: Duration = Duration::from_secs(20);
/// The longest side of a picture.
pub const LARGEST: u32 = 4096;

/// A picture of a clip: four bytes a pixel, colours not multiplied by what they let through.
#[derive(Clone, PartialEq, Debug)]
pub struct Frame {
    pub ask: u32,
    /// Its moment, in seconds.
    pub at: f32,
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

#[derive(Clone, PartialEq, Debug)]
pub enum News {
    Ready { seconds: f32, width: u32, height: u32 },
    Frame(Frame),
    /// The part that plays came to its end; one that loops starts over.
    End(u32),
    /// This computer cannot read the clip, or the program is gone. The last news.
    Bad,
}

/// How a clip plays.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Play {
    /// Where it starts now, and the part it plays; `to` is `None` for the clip's own end.
    pub at: f32,
    pub from: f32,
    pub to: Option<f32>,
    pub again: bool,
    pub muted: bool,
    /// No side of its pictures is longer.
    pub side: u32,
}

/// A clip open in its page. It closes when this is dropped.
pub struct Projector {
    shared: Arc<Shared>,
    asks: u32,
}

struct Shared {
    clip: OnceLock<Arc<[u8]>>,
    orders: Mutex<Orders>,
    come: Condvar,
    run: Mutex<Option<Run>>,
    tell: Box<dyn Fn(News) + Send + Sync>,
}
#[derive(Default)]
struct Orders {
    line: VecDeque<Order>,
    closed: bool,
}
struct Order {
    json: String,
    /// It only matters until another of these comes.
    replaced: bool,
}

impl Projector {
    /// Opens a clip on a thread of its own, where `read` finds it too: a clip is large. What is asked
    /// before it is there waits for it. `tell` is called from other threads.
    pub fn open(program: Option<PathBuf>, read: impl FnOnce() -> Option<Vec<u8>> + Send + 'static, tell: impl Fn(News) + Send + Sync + 'static) -> Projector {
        let shared = Arc::new(Shared { clip: OnceLock::new(), orders: Mutex::default(), come: Condvar::new(), run: Mutex::default(), tell: Box::new(tell) });
        let s = shared.clone();
        kalka_here::thread::spawn(move || {
            if program.zip(read()).and_then(|(p, clip)| s.start(&p, clip)).is_none() {
                (s.tell)(News::Bad)
            }
        });
        Projector { shared, asks: 0 }
    }
    /// Asks for the picture at a moment. A later one takes the place of one not begun. Gives its number.
    pub fn look(&mut self, at: f32, side: u32) -> u32 {
        self.asks += 1;
        self.order(serde_json::json!({ "do": "look", "ask": self.asks, "at": at, "side": side.clamp(16, LARGEST) }), true);
        self.asks
    }
    pub fn play(&mut self, p: Play) -> u32 {
        self.asks += 1;
        self.order(serde_json::json!({ "do": "play", "ask": self.asks, "at": p.at, "from": p.from, "to": p.to.unwrap_or(0.0), "again": p.again, "muted": p.muted, "side": p.side.clamp(16, LARGEST) }), true);
        self.asks
    }
    pub fn stop(&mut self) {
        self.order(serde_json::json!({ "do": "stop" }), true)
    }
    pub fn mute(&mut self, muted: bool) {
        self.order(serde_json::json!({ "do": "mute", "muted": muted }), false)
    }
    fn order(&self, json: serde_json::Value, replaces: bool) {
        let mut o = self.shared.orders();
        if replaces {
            o.line.retain(|o| !o.replaced)
        }
        o.line.push_back(Order { json: json.to_string(), replaced: replaces });
        self.shared.come.notify_all()
    }
}
impl Drop for Projector {
    fn drop(&mut self) {
        self.shared.orders().closed = true;
        self.shared.come.notify_all();
        self.shared.run().take();
    }
}

/// How long a clip has to show its first picture.
const PATIENCE: Duration = Duration::from_secs(25);

/// A clip's length in seconds and its first picture. Waits for them: not for the window's thread.
pub fn first(program: Option<PathBuf>, clip: Vec<u8>) -> Option<(f32, Frame)> {
    let (tell, news) = channel();
    let mut p = Projector::open(program, move || Some(clip), move |n| drop(tell.send(n)));
    p.look(0.0, LARGEST);
    let until = Instant::now() + PATIENCE;
    let mut long = 0.0;
    loop {
        match news.recv_timeout(until.saturating_duration_since(Instant::now())).ok()? {
            News::Ready { seconds, .. } => long = seconds,
            News::Frame(f) => return Some((long, f)),
            News::End(_) => {}
            News::Bad => return None,
        }
    }
}

impl Shared {
    fn start(self: &Arc<Shared>, program: &Path, clip: Vec<u8>) -> Option<()> {
        kind_of(&clip)?;
        self.clip.set(clip.into()).ok()?;
        let (answers, ends) = (self.clone(), self.clone());
        let run = kalka_live::stay(program, 640, 360, move |r| answers.answer(&r), move |e| {
            if matches!(e, Event::Failed(_) | Event::Closed) {
                (ends.tell)(News::Bad)
            }
        });
        let mut there = self.run();
        *there = Some(run.ok()?);
        if self.orders().closed {
            // It was let go of in between.
            there.take();
        }
        Some(())
    }
    fn run(&self) -> MutexGuard<'_, Option<Run>> {
        self.run.lock().unwrap_or_else(PoisonError::into_inner)
    }
    fn orders(&self) -> MutexGuard<'_, Orders> {
        self.orders.lock().unwrap_or_else(PoisonError::into_inner)
    }
    /// What the page asks for. It runs what a stranger's clip may have broken: nothing it says is believed
    /// before it is checked.
    fn answer(&self, r: &Request) -> Answer {
        let (what, said) = r.path.split_once('?').unwrap_or((&r.path, ""));
        let number = |name: &str| said.split('&').find_map(|p| p.strip_prefix(name)?.strip_prefix('=')?.parse::<f32>().ok()).filter(|n| n.is_finite() && *n >= 0.0);
        let whole = |name: &str| said.split('&').find_map(|p| p.strip_prefix(name)?.strip_prefix('=')?.parse::<u32>().ok());
        let news = match what {
            "/" => return Answer::new(200, "text/html", PAGE.into()),
            "/clip" => return self.piece(r.range),
            "/order" => return self.next(),
            "/ready" => number("seconds").zip(whole("w").zip(whole("h"))).map(|(seconds, (width, height))| News::Ready { seconds, width, height }),
            "/frame" => frame(whole("ask"), number("at"), whole("w"), whole("h"), &r.body).map(News::Frame),
            "/end" => whole("ask").map(News::End),
            "/none" => None,
            "/bad" => Some(News::Bad),
            _ => return Answer::new(404, "text/plain", vec![]),
        };
        if let Some(n) = news {
            (self.tell)(n)
        }
        Answer::new(200, "text/plain", vec![])
    }
    fn piece(&self, range: Option<(u64, Option<u64>)>) -> Answer {
        let Some(clip) = self.clip.get() else { return Answer::new(404, "text/plain", vec![]) };
        let (long, kind) = (clip.len(), kind_of(clip).map_or("video/mp4", |k| k.0));
        let Some((from, to)) = range else { return Answer::new(200, kind, clip.to_vec()) };
        let from = usize::try_from(from).unwrap_or(long).min(long);
        let to = to.and_then(|t| usize::try_from(t).ok()?.checked_add(1)).unwrap_or(long).clamp(from, long);
        let (mut rest, part) = (Cursor::new(clip.clone()), (to - from) as u64);
        rest.set_position(from as u64);
        Answer::part(kind, rest.take(part), part, long as u64)
    }
    fn next(&self) -> Answer {
        let line = self.orders();
        let (mut o, _) = self.come.wait_timeout_while(line, WAIT, |o| o.line.is_empty() && !o.closed).unwrap_or_else(PoisonError::into_inner);
        let json = o.line.pop_front().map_or("{}".into(), |o| o.json);
        Answer::new(200, "application/json", json.into_bytes())
    }
}

fn frame(ask: Option<u32>, at: Option<f32>, width: Option<u32>, height: Option<u32>, body: &[u8]) -> Option<Frame> {
    let (width, height) = (width?, height?);
    let fits = (1..=LARGEST).contains(&width) && (1..=LARGEST).contains(&height) && body.len() == width as usize * height as usize * 4;
    fits.then(|| Some(Frame { ask: ask?, at: at?, width, height, pixels: body.to_vec() }))?
}

/// What a clip is by its first bytes, and how its file ends; `None` for what is no clip.
pub fn kind_of(b: &[u8]) -> Option<(&'static str, &'static str)> {
    match b {
        [0x1a, 0x45, 0xdf, 0xa3, ..] => Some(("video/webm", "webm")),
        [b'O', b'g', b'g', b'S', ..] => Some(("video/ogg", "ogv")),
        [_, _, _, _, b'f', b't', b'y', b'p', b'q', b't', ..] => Some(("video/quicktime", "mov")),
        // Pictures and songs come in the same box.
        [_, _, _, _, b'f', b't', b'y', b'p', brand @ ..] if ![b"avif", b"avis", b"mif1", b"msf1", b"heic", b"heix", b"hevc", b"M4A "].iter().any(|n| brand.starts_with(*n)) => Some(("video/mp4", "mp4")),
        _ => None,
    }
}
