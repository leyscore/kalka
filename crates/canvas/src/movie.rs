// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures that move, as a browser plays them: over and over, each at its own pace. Each is read on a thread of its
//! own, a few pictures ahead of what is shown, and the card holds one of them at a time. A layer can also be put at
//! a moment of its own, as the playhead of a timeline asks.
use crate::webp::Webp;
use crate::work::{Load, Wake};
use kalka_doc::Id;
use kalka_gfx::{Gpu, Picture, Rect, Scene};
use std::collections::HashMap;
use std::sync::mpsc::{Receiver, SyncSender, TryRecvError, TrySendError, channel, sync_channel};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use kalka_here::line::{self, Turn};
use kalka_here::{BROWSER, Instant};
use std::time::Duration;

/// How many are read at once. Those that left the screen the longest ago go first.
const MOST: usize = 24;
/// How many pictures wait to be shown.
const AHEAD: usize = 3;

/// One picture of a movement, and the moments it stands for: from the first, up to the second.
pub struct Moment {
    pub w: u32,
    pub h: u32,
    /// Red, green, blue, already times how much is there, and how much is there.
    pub pixels: Vec<u8>,
    pub from: Duration,
    pub to: Duration,
}
/// Something that moves, whatever its file is. It is only ever asked on a thread of its own.
pub trait Moving: Send {
    /// How long it is, once through.
    fn long(&self) -> Duration;
    /// How it is at a moment before its end.
    fn at(&mut self, at: Duration) -> Option<Moment>;
}
/// Opens a file, by its name and what is in it. `None` for one that does not move, or cannot be read.
pub type Open = fn(&str, Vec<u8>) -> Option<Box<dyn Moving>>;

/// An animated WebP.
pub fn open_webp(_: &str, bytes: Vec<u8>) -> Option<Box<dyn Moving>> {
    Some(Box::new(Webp::read(bytes)?))
}

struct Movie {
    shots: Receiver<Moment>,
    shown: Option<Picture>,
    /// When what is shown has been seen long enough.
    until: Instant,
    /// When it was last on show.
    seen: Instant,
    over: bool,
}
/// The moment a layer is wanted at: only the last one counts. `Err` once nobody waits for it.
type Wanted = Arc<(Mutex<Result<Option<Duration>, ()>>, Condvar)>;
/// A layer that is put at a moment.
struct Placed {
    file: String,
    at: Duration,
    wanted: Wanted,
    /// The moment that was asked, and a picture when it is another one.
    shots: Receiver<(Duration, Option<Moment>)>,
    shown: Option<Picture>,
    /// What is shown is that of the moment asked.
    right: bool,
    /// It is to go on by itself, once the others have a picture to show.
    leaves: bool,
}
impl Drop for Placed {
    fn drop(&mut self) {
        *self.wanted.0.lock().unwrap_or_else(PoisonError::into_inner) = Err(());
        self.wanted.1.notify_one()
    }
}

pub struct Movies {
    load: Load,
    wake: Wake,
    open: Open,
    all: HashMap<String, Movie>,
    placed: HashMap<Id, Placed>,
    /// The card takes these back when it is there.
    left: Vec<Picture>,
}

impl Movies {
    pub fn new(load: Load, wake: Wake) -> Movies {
        Movies::with(load, wake, open_webp)
    }
    /// For files of other kinds too.
    pub fn with(load: Load, wake: Wake, open: Open) -> Movies {
        Movies { load, wake, open, all: HashMap::new(), placed: HashMap::new(), left: vec![] }
    }
    /// Puts a layer at a moment of its movement, counted from its start; past the end, it starts over. `None` lets it
    /// go on by itself with the others. What it showed stays until the right picture is there, which wakes the window.
    pub fn place(&mut self, layer: Id, file: &str, at: Option<Duration>) {
        let Some(at) = at else {
            if let Some(p) = self.placed.get_mut(&layer) {
                p.leaves = true
            }
            return;
        };
        if self.placed.get(&layer).is_some_and(|p| p.file != file) {
            self.left.extend(self.placed.remove(&layer).and_then(|mut p| p.shown.take()))
        }
        if let Some(p) = self.placed.get_mut(&layer) {
            p.leaves = false;
            if p.at != at {
                (p.at, p.right) = (at, false);
                *p.wanted.0.lock().unwrap_or_else(PoisonError::into_inner) = Ok(Some(at));
                p.wanted.1.notify_one()
            }
            return;
        }
        let wanted: Wanted = Arc::new((Mutex::new(Ok(Some(at))), Condvar::new()));
        let (tell, shots) = channel();
        let (load, wake, open, name, ask) = (self.load.clone(), self.wake.clone(), self.open, file.to_string(), wanted.clone());
        let work = move || {
            let (mut m, mut last) = (None, Duration::ZERO..Duration::ZERO);
            move || {
                let at = {
                    let mut w = ask.0.lock().unwrap_or_else(PoisonError::into_inner);
                    if !BROWSER {
                        w = ask.1.wait_while(w, |w| matches!(w, Ok(None))).unwrap_or_else(PoisonError::into_inner)
                    }
                    match &mut *w {
                        Ok(None) => return Turn::Idle,
                        Ok(at) => at.take().unwrap_or_default(),
                        Err(()) => return Turn::Over,
                    }
                };
                if m.is_none() {
                    m = load(&name).and_then(|b| open(&name, b.bytes().into_owned()))
                }
                let Some(m) = &mut m else { return Turn::Over };
                let asked = at;
                let at = within(at, m.long());
                // What is shown may be right already.
                let new = if last.contains(&at) { None } else { m.at(at).inspect(|s| last = s.from..s.to) };
                if tell.send((asked, new)).is_err() {
                    return Turn::Over;
                }
                wake();
                Turn::Did
            }
        };
        line::turns(kalka_here::thread::Builder::new().name("moment".into()), work).ok();
        self.placed.insert(layer, Placed { file: file.into(), at, wanted, shots, shown: None, right: false, leaves: false });
    }
    /// Moves on those that are on show: each layer, and the name of its file. Answers in how long to come back. `calm`
    /// leaves each on the picture it shows.
    pub fn follow<'a>(&mut self, there: impl IntoIterator<Item = (Id, &'a str)>, calm: bool, gpu: &mut Gpu) -> Option<Duration> {
        self.left.drain(..).for_each(|p| gpu.free(p));
        let now = Instant::now();
        let mut next: Option<Duration> = None;
        for (layer, file) in there {
            if let Some(p) = self.placed.get_mut(&layer).filter(|p| p.file == file) {
                let mut new = None;
                loop {
                    match p.shots.try_recv() {
                        Ok((of, s)) => (p.right, new) = (of == p.at, s.or(new)),
                        // One that cannot be read is as right as it will ever be.
                        Err(e) => break p.right |= e == TryRecvError::Disconnected,
                    }
                }
                if let Some(s) = new {
                    if let Some(old) = p.shown.take() {
                        gpu.free(old)
                    }
                    p.shown = gpu.add(s.w, s.h, &s.pixels)
                }
                if !p.leaves {
                    continue;
                }
                if self.all.get(file).is_some_and(|m| m.shown.is_some()) {
                    self.placed.remove(&layer).and_then(|mut p| p.shown.take()).into_iter().for_each(|p| gpu.free(p))
                }
            }
            if !self.all.contains_key(file) {
                self.make_room(now, gpu);
                if self.all.len() >= MOST {
                    continue;
                }
                self.all.insert(file.into(), Movie { shots: self.start(file), shown: None, until: now, seen: now, over: false });
            }
            let Some(m) = self.all.get_mut(file) else { continue };
            // On show twice, it moves once.
            let first = m.seen != now || m.shown.is_none();
            m.seen = now;
            if m.over || !first || calm && m.shown.is_some() {
                continue;
            }
            if m.until <= now {
                match m.shots.try_recv() {
                    Ok(s) => {
                        if let Some(old) = m.shown.take() {
                            gpu.free(old)
                        }
                        m.shown = gpu.add(s.w, s.h, &s.pixels);
                        // A late picture does not hurry those after it, unless it is hardly late.
                        let long = s.to - s.from;
                        m.until = if now - m.until < long { m.until + long } else { now + long }
                    }
                    // The reader wakes the window for the first; after it, one looks again soon.
                    Err(TryRecvError::Empty) if m.shown.is_none() => continue,
                    Err(TryRecvError::Empty) => m.until = now + Duration::from_millis(4),
                    Err(TryRecvError::Disconnected) => {
                        m.over = true;
                        continue;
                    }
                }
            }
            let left = m.until.saturating_duration_since(now);
            next = Some(next.map_or(left, |n| n.min(left)))
        }
        next
    }
    fn make_room(&mut self, now: Instant, gpu: &mut Gpu) {
        while self.all.len() >= MOST {
            let Some(old) = self.all.iter().filter(|m| m.1.seen != now).min_by_key(|m| m.1.seen).map(|m| m.0.clone()) else { return };
            if let Some(p) = self.all.remove(&old).and_then(|m| m.shown) {
                gpu.free(p)
            }
        }
    }
    fn start(&self, file: &str) -> Receiver<Moment> {
        let (tell, shots) = sync_channel(AHEAD);
        let (load, wake, open, file) = (self.load.clone(), self.wake.clone(), self.open, file.to_string());
        let work = move || {
            let m = load(&file).and_then(|b| open(&file, b.bytes().into_owned()));
            m.map_or_else(|| Box::new(|| Turn::Over) as Box<dyn FnMut() -> Turn>, |m| Box::new(play(m, tell, wake)))
        };
        // Without a thread it stays on its first picture, as one that cannot be read.
        line::turns(kalka_here::thread::Builder::new().name("movie".into()), work).ok();
        shots
    }
    fn shown(&self, layer: Id, file: &str) -> Option<Picture> {
        let own = self.placed.get(&layer).filter(|p| p.file == file).and_then(|p| p.shown);
        own.or_else(|| self.all.get(file)?.shown)
    }
    /// There is a picture of it to show.
    pub fn is_ready(&self, layer: Id, file: &str) -> bool {
        self.shown(layer, file).is_some()
    }
    /// A layer shows the moment it was put at, not one from before.
    pub fn is_right(&self, layer: Id) -> bool {
        self.placed.get(&layer).is_none_or(|p| p.right)
    }
    /// Draws it whole in the middle of `r`, turned by `angle` about there.
    pub fn draw(&self, scene: &mut Scene, (layer, file): (Id, &str), r: Rect, alpha: f32, angle: f32) {
        let Some(p) = self.shown(layer, file) else { return };
        let k = (r.w / p.w as f32).min(r.h / p.h as f32);
        let (w, h) = (p.w as f32 * k, p.h as f32 * k);
        let at = Rect::new(r.x + (r.w - w) / 2.0, r.y + (r.h - h) / 2.0, w, h);
        if angle == 0.0 { scene.image(at, p, 0.0, alpha) } else { scene.image_turned(at, p, alpha, angle) }
    }
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.left.extend(self.placed.drain().filter_map(|mut p| p.1.shown.take()));
        self.left.extend(self.all.drain().filter_map(|m| m.1.shown));
        self.left.drain(..).for_each(|p| gpu.free(p))
    }
}

/// A moment before the end.
fn within(at: Duration, long: Duration) -> Duration {
    let n = long.as_nanos().max(1);
    Duration::from_nanos((at.as_nanos() % n) as u64)
}
/// Reads it over and over, until nobody listens: a picture at each turn.
fn play(mut m: Box<dyn Moving>, tell: SyncSender<Moment>, wake: Wake) -> impl FnMut() -> Turn {
    let (mut at, mut first, mut held) = (Duration::ZERO, true, None);
    move || {
        let s = match held.take() {
            Some(s) => s,
            None => {
                let Some(s) = m.at(at) else { return Turn::Over };
                // One that says no time would take all of it.
                let to = s.to.max(at + Duration::from_millis(1));
                at = if to >= m.long() { Duration::ZERO } else { to };
                s
            }
        };
        if BROWSER {
            match tell.try_send(s) {
                Ok(()) => {}
                Err(TrySendError::Full(s)) => {
                    held = Some(s);
                    return Turn::Idle;
                }
                Err(TrySendError::Disconnected(_)) => return Turn::Over,
            }
        } else if tell.send(s).is_err() {
            return Turn::Over;
        }
        if std::mem::take(&mut first) {
            wake()
        }
        Turn::Did
    }
}
