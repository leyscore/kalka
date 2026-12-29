// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The sounds of the film: files read apart, what is done to them on their lines, and how they are heard while it
//! plays. The picture has the only clock: a sound that is not where the picture is goes there.
use super::scenes::{keep, started};
use super::timeline::{self, Grip, Line, Watch};
use crate::Kalka;
use crate::bell::Tone;
use crate::files::Files;
use kalka_files::sha1_hex;
use kalka_proto::scenes::{FAR, Scenes, Sound};
use kalka_sound::{Pcm, RATE, aac, opus};
use kalka_sys::sound::Player;
use kalka_ui::{Act, Cx, Edit, Pointer};
use kalka_video::{Kind, Sound as Packed};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use kalka_here::Instant;
use std::time::Duration;

/// What their files end with.
pub(crate) const ENDS: [&str; 11] = ["mp3", "m4a", "aac", "wav", "aif", "aiff", "flac", "ogg", "oga", "opus", "caf"];
const MOST_BYTES: u64 = 200 << 20;
/// All that is read of a film is no longer than this together, in milliseconds: it is kept whole in memory.
const MOST: u32 = 40 * 60_000;
/// A part is never shorter, in milliseconds.
const SHORTEST: u32 = 100;
const SLACK: f32 = 3.0;
/// How near an edge has to come to be drawn to another, in points.
const NEAR: f32 = 6.0;
/// How long a sound that the film cuts takes to leave.
const LEAVES: u32 = 1000;
/// How loud one can be, and how high that is on its line for what is as loud as its file.
const LOUDEST: f32 = 2.0;
const AS_IS: f32 = 0.8;

/// What of a sound is dragged.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Part {
    Whole,
    Start,
    End,
    Loud,
    Rise,
    Fall,
}
#[derive(Clone, Debug)]
pub enum Msg {
    /// A file is asked for.
    Ask,
    /// A sound by its place, and what a point is: so many milliseconds across, such a part of its height down, and
    /// how many of them a line is high.
    Drag(usize, Part, Pointer, f32, (f32, f32)),
    Loud(Edit),
    Rise(Edit),
    Fall(Edit),
    /// Cuts it where the playhead is.
    Split(usize),
    Remove(usize),
}

/// How high the line of a loudness is, from 0 to 1, and the other way.
pub(super) fn height_of(loud: f32) -> f32 {
    if loud <= 1.0 { loud * AS_IS } else { AS_IS + (loud - 1.0) / (LOUDEST - 1.0) * (1.0 - AS_IS) }
}
fn loud_of(height: f32) -> f32 {
    let h = height.clamp(0.0, 1.0);
    let v = if h <= AS_IS { h / AS_IS } else { 1.0 + (h - AS_IS) / (1.0 - AS_IS) * (LOUDEST - 1.0) };
    if (v - 1.0).abs() < 0.06 { 1.0 } else { (v * 20.0).round() / 20.0 }
}

/// A file that was read.
pub(crate) struct Heard {
    pub pcm: Pcm,
    /// What is drawn of it: how loud each hundredth of a second is.
    pub wave: Vec<u8>,
}
#[derive(Clone)]
pub(super) enum Known {
    Waits,
    /// It is no sound, or there is no room for it.
    Not,
    Is(Arc<Heard>),
}
/// A file to read: one of the document, or one that comes to it, by its place on the disk.
struct Job {
    of: Arc<Files>,
    file: String,
    from: Option<PathBuf>,
}
struct Done {
    of: Arc<Files>,
    file: String,
    /// What the document gets, and how the person calls it.
    new: Option<(Vec<u8>, String)>,
    is: Result<Heard, &'static str>,
}
#[derive(Default)]
pub(super) struct State {
    line: Option<(Sender<Job>, Receiver<Done>)>,
    /// The document the files are of.
    of: Option<Arc<Files>>,
    known: HashMap<String, Known>,
    /// Those that wait for a film to be in.
    came: Vec<(Arc<Files>, Sound)>,
    out: Option<Out>,
}
impl State {
    pub fn known(&self, file: &str) -> Option<&Known> {
        self.known.get(file)
    }
    fn ask(&mut self, j: Job, wake: &kalka_canvas::Wake) {
        let line = self.line.get_or_insert_with(|| {
            let ((tell, jobs), (done, got)) = (channel(), channel());
            let wake = wake.clone();
            kalka_here::line::each(kalka_here::thread::Builder::new(), jobs, move || work(done, wake)).ok();
            (tell, got)
        });
        line.0.send(j).ok();
    }
}

fn work(done: Sender<Done>, wake: kalka_canvas::Wake) -> impl FnMut(Job, &Receiver<Job>) -> bool {
    const NOT: &str = "This file has no sound Kalka can read";
    const CANNOT: &str = "This file cannot be read";
    let heard = |bytes: Vec<u8>| {
        let pcm = kalka_sound::read(bytes).map_err(|_| NOT)?;
        Ok(Heard { wave: pcm.wave(), pcm })
    };
    move |Job { of, file, from }, _| {
        let d = match from {
            None => Done { is: of.read(&file).ok_or(CANNOT).and_then(heard), of, file, new: None },
            Some(p) => {
                let bytes = match kalka_here::fs::metadata(&p) {
                    Ok(m) if m.len() > MOST_BYTES => Err("This sound is too large"),
                    Ok(_) => kalka_here::fs::read(&p).map_err(|_| CANNOT),
                    Err(_) => Err(CANNOT),
                };
                let words = |s: Option<&std::ffi::OsStr>| s.unwrap_or_default().to_string_lossy().into_owned();
                let (name, end) = (words(p.file_stem()), words(p.extension()).to_ascii_lowercase());
                match bytes {
                    Err(e) => Done { of, file, new: None, is: Err(e) },
                    Ok(b) => Done { of, file: format!("assets/sounds/{}.{end}", sha1_hex(&b)), is: heard(b.clone()), new: Some((b, name)) },
                }
            }
        };
        let heard = done.send(d).is_ok();
        if heard {
            wake()
        }
        heard
    }
}

/// All that is heard of a film.
pub(crate) struct Mix {
    all: Vec<(Sound, Arc<Heard>)>,
    ends: u32,
}
impl Mix {
    pub fn new(s: &Scenes, of: impl Fn(&str) -> Option<Arc<Heard>>) -> Mix {
        Mix { all: s.sounds.iter().filter_map(|x| Some((x.clone(), of(&x.file)?))).collect(), ends: s.ends() }
    }
    fn is_same(&self, s: &Scenes, n: usize) -> bool {
        self.ends == s.ends() && self.all.len() == n && self.all.iter().zip(&s.sounds).all(|(a, b)| a.0 == *b)
    }
    /// Both sides at a moment, in milliseconds.
    pub fn at(&self, ms: f64) -> [f32; 2] {
        let mut out = [0.0; 2];
        for (s, h) in &self.all {
            let loud = s.loud_at(ms as f32, self.ends);
            if loud > 0.0 {
                let v = h.pcm.at((ms - f64::from(s.at) + f64::from(s.from)) * f64::from(RATE) / 1000.0);
                out = [out[0] + loud * v[0], out[1] + loud * v[1]]
            }
        }
        out.map(|v| v.clamp(-1.0, 1.0))
    }
}

/// A film whose sounds are still to be read, some of them.
#[derive(Clone)]
pub(crate) struct Later {
    film: Scenes,
    known: HashMap<String, Arc<Heard>>,
    files: Arc<Files>,
}
impl Later {
    pub fn new(k: &Kalka, film: Scenes) -> Later {
        let is_of = |f: &Arc<Files>| Arc::ptr_eq(f, &k.now().files);
        let known = k.proto.sounds.known.iter().filter(|_| k.proto.sounds.of.as_ref().is_some_and(is_of));
        let known = known.filter_map(|(f, x)| if let Known::Is(h) = x { Some((f.clone(), h.clone())) } else { None }).collect();
        Later { film, known, files: k.now().files.clone() }
    }
    /// What is heard of it, packed for a video of this kind. Not on the window's thread.
    pub fn pack(mut self, kind: Kind, stop: impl Fn() -> bool) -> Option<Packed> {
        for s in &self.film.sounds {
            if !self.known.contains_key(&s.file)
                && let Some(pcm) = self.files.read(&s.file).and_then(|b| kalka_sound::read(b).ok())
            {
                self.known.insert(s.file.clone(), Arc::new(Heard { pcm, wave: vec![] }));
            }
        }
        let mix = Mix::new(&self.film, |f| self.known.get(f).cloned());
        if mix.all.is_empty() {
            return None;
        }
        let long = u64::from(mix.ends) * u64::from(RATE) / 1000;
        let at = |i: u64| mix.at(i as f64 * 1000.0 / f64::from(RATE));
        let mut packets = vec![];
        match kind {
            Kind::Gif => None,
            Kind::Mp4 => {
                let mut to = aac::Packer::default();
                // One is heard when the next is there.
                for n in 0..=long.div_ceil(aac::PACKET as u64) {
                    if stop() {
                        return None;
                    }
                    packets.push(to.add(&std::array::from_fn(|i| at(n * aac::PACKET as u64 + i as u64))))
                }
                Some(Packed { about: aac::ABOUT.to_vec(), packets, each: aac::PACKET as u32, late: aac::PACKET as u32 })
            }
            Kind::Webm => {
                let mut to = opus::Packer::new()?;
                let (late, about) = (to.late(), to.about());
                for n in 0..(long + late as u64).div_ceil(opus::PACKET as u64) {
                    if stop() {
                        return None;
                    }
                    packets.push(to.add(&std::array::from_fn(|i| at(n * opus::PACKET as u64 + i as u64)))?)
                }
                Some(Packed { about, packets, each: opus::PACKET as u32, late: late as u32 })
            }
        }
    }
}

/// What the picture says: where it is, since when, and how fast it goes. Nothing while it is still.
type Clock = Option<(Instant, f64, f64)>;
enum Order {
    Mix(Arc<Mix>),
    Clock(Clock),
}
/// What makes the sound, on the thread of the device.
struct Voice {
    orders: Receiver<Order>,
    mix: Arc<Mix>,
    clock: Clock,
    /// Where it is, in milliseconds, and how much of it is heard.
    at: f64,
    open: f32,
}
impl Voice {
    /// Further from the picture than this it goes there, in milliseconds. Nearer, it goes a little faster or slower,
    /// which nobody hears.
    const FAR: f64 = 60.0;
    const BEND: f64 = 0.003;
    /// How long it takes to go silent, in seconds: at once would be a click.
    const EDGE: f32 = 0.004;

    fn fill(&mut self, out: &mut [[f32; 2]], rate: u32, late: Duration, now: Instant) {
        for o in self.orders.try_iter() {
            match o {
                Order::Mix(m) => self.mix = m,
                Order::Clock(c) => self.clock = c,
            }
        }
        let goal = self.clock.map(|(since, ms, speed)| (ms + (now + late).saturating_duration_since(since).as_secs_f64() * 1000.0 * speed, speed));
        let mut speed = goal.map_or(1.0, |g| g.1);
        let mut away = goal.map(|g| g.0 - self.at).filter(|a| a.abs() > Self::FAR);
        if let (Some(g), None) = (goal, away) {
            speed *= 1.0 + ((g.0 - self.at) / 5000.0).clamp(-Self::BEND, Self::BEND)
        }
        let (step, edge) = (speed * 1000.0 / f64::from(rate), 1.0 / (Self::EDGE * rate as f32));
        for v in out {
            if away.is_none() && goal.is_some() {
                self.open = (self.open + edge).min(1.0)
            } else {
                self.open = (self.open - edge).max(0.0)
            }
            let heard = if self.open > 0.0 { self.mix.at(self.at) } else { [0.0; 2] };
            *v = heard.map(|x| x * self.open);
            self.at += step;
            if self.open == 0.0 && let Some(by) = away.take() {
                self.at += by
            }
        }
    }
}
/// The way out. It is opened before it is needed, which takes a moment, and let go some time after.
struct Out {
    _player: Player,
    tell: Sender<Order>,
    mix: Arc<Mix>,
    plays: bool,
    used: f64,
}
/// How long it is kept, in seconds.
const KEPT: f64 = 20.0;

/// Someone is about to play.
pub(super) fn wanted(s: &mut State, l: &Line, now: f64) {
    if l.film().sounds.is_empty() {
        return;
    }
    let out = s.out.get_or_insert_with(|| {
        let (tell, orders) = channel();
        let mix = Arc::new(Mix { all: vec![], ends: 0 });
        let mut v = Voice { orders, mix: mix.clone(), clock: None, at: 0.0, open: 0.0 };
        Out { _player: Player::start(move |out, rate, late| v.fill(out, rate, late, Instant::now())), tell, mix, plays: false, used: now }
    });
    out.used = now
}

/// Files that become sounds, where the playhead is. The timeline opens for them.
pub(crate) fn add(k: &mut Kalka, files: Vec<PathBuf>) {
    if k.timeline().is_none() {
        timeline::open(k)
    }
    let of = k.now().files.clone();
    for p in files {
        k.proto.sounds.ask(Job { of: of.clone(), file: String::new(), from: Some(p) }, &k.wake)
    }
}
pub(crate) fn is_one(p: &Path) -> bool {
    p.extension().is_some_and(|e| ENDS.contains(&&*e.to_string_lossy().to_ascii_lowercase())) && !kalka_here::is_dir(&p)
}

/// Before each frame, once it is known where the picture is: files that were read take their places, and what is
/// heard follows.
pub(super) fn follow(k: &mut Kalka, cx: &mut Cx) {
    let (page, now) = (k.now().edit.page, cx.time());
    let mut wrong = None;
    {
        let (t, s) = (&mut k.tabs[k.tab], &mut k.proto.sounds);
        if s.of.as_ref().is_none_or(|o| !Arc::ptr_eq(o, &t.files)) {
            s.of = Some(t.files.clone());
            s.known.clear()
        }
        let done: Vec<Done> = s.line.iter().flat_map(|l| l.1.try_iter()).collect();
        for d in done {
            let is_here = Arc::ptr_eq(&d.of, &t.files);
            let long = d.is.as_ref().map_or(0, |h| h.pcm.long());
            let known = match d.is {
                Ok(h) => Known::Is(Arc::new(h)),
                Err(e) => {
                    wrong = wrong.or((d.file.is_empty() || d.new.is_some()).then_some(e));
                    Known::Not
                }
            };
            if let (Some((bytes, name)), Known::Is(_)) = (d.new, &known) {
                d.of.add(&d.file, &bytes);
                s.came.push((d.of, Sound { file: d.file.clone(), name, line: 0, at: 0, from: 0, long, loud: 1.0, rise: 0, fall: 0 }))
            }
            if is_here && !d.file.is_empty() {
                s.known.insert(d.file, known);
            }
        }
        if let Some(l) = &mut k.proto.line {
            if l.screen().is_some() && !t.edit.doc.is_editing() && l.cut.is_none() {
                let (here, others) = std::mem::take(&mut s.came).into_iter().partition::<Vec<_>, _>(|c| Arc::ptr_eq(&c.0, &t.files));
                s.came = others;
                if !here.is_empty() {
                    let mut film = started(l, &t.edit.doc);
                    let at = l.time().round() as u32;
                    for (_, mut x) in here {
                        x.at = at.min(film.ends().saturating_sub(SHORTEST));
                        x.fall = if x.ends() > film.ends() { LEAVES.min((film.ends() - x.at) / 3) } else { 0 };
                        film.sounds.push(x);
                        film.settle(film.sounds.len() - 1)
                    }
                    let last = film.sounds.len() - 1;
                    keep(l, &mut t.edit.doc, page, film);
                    t.edit.pick([]);
                    l.grip = Some(Grip::Sound(last));
                    // The panel is higher now.
                    l.watch = Some(Watch::See);
                    k.design.prototype = true
                }
            }
            let mut long: u32 = 0;
            let mut asks = vec![];
            for x in &l.film.sounds {
                match s.known.get(&x.file) {
                    Some(Known::Is(h)) => long = long.saturating_add(h.pcm.long()),
                    None if !asks.contains(&x.file) => asks.push(x.file.clone()),
                    _ => {}
                }
            }
            let waits = s.known.values().any(|x| matches!(x, Known::Waits));
            // One at a time: how much room it takes is only known then.
            if !waits && let Some(file) = asks.into_iter().next() {
                if long > MOST {
                    s.known.insert(file, Known::Not);
                } else {
                    s.known.insert(file.clone(), Known::Waits);
                    s.ask(Job { of: t.files.clone(), file, from: None }, &k.wake)
                }
            }
            hear(s, l, now, cx)
        }
    }
    if let Some(words) = wrong {
        k.say_so(Tone::Wrong, crate::t(words).into())
    }
}
fn hear(s: &mut State, l: &Line, now: f64, cx: &mut Cx) {
    if l.is_playing() {
        wanted(s, l, now)
    }
    let of = |file: &str| match s.known.get(file) {
        Some(Known::Is(h)) => Some(h.clone()),
        _ => None,
    };
    let Some(o) = &mut s.out else { return };
    let film = l.film();
    let n = film.sounds.iter().filter(|x| matches!(s.known.get(&x.file), Some(Known::Is(_)))).count();
    if !o.mix.is_same(film, n) {
        o.mix = Arc::new(Mix::new(film, of));
        o.tell.send(Order::Mix(o.mix.clone())).ok();
    }
    if l.is_playing() {
        o.tell.send(Order::Clock(Some((Instant::now(), f64::from(l.time()), f64::from(l.speed()))))).ok();
    } else if o.plays {
        o.tell.send(Order::Clock(None)).ok();
        cx.again_in(KEPT as f32 + 0.1)
    }
    o.plays = l.is_playing();
    if now - o.used > KEPT {
        s.out = None
    }
}
/// The timeline closes, or another document is shown.
pub(super) fn quiet(s: &mut State) {
    s.out = None
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    if k.timeline().is_none() {
        return;
    }
    k.pop = None;
    if matches!(m, Msg::Ask) {
        return k.ask_sound()
    }
    let page = k.now().edit.page;
    let t = &mut k.tabs[k.tab];
    let Some(l) = &mut k.proto.line else { return };
    l.press();
    let picked = match l.grip {
        Some(Grip::Sound(i)) if i < l.film.sounds.len() => Some(i),
        _ => None,
    };
    let d = &mut t.edit.doc;
    let mut s = l.film.clone();
    match m {
        Msg::Ask => {}
        Msg::Drag(i, part, p, by, (tall, high)) => {
            let Some(was) = l.film.sounds.get(i).cloned() else { return };
            match p.act {
                Act::Down => {
                    l.stop();
                    l.grip = Some(Grip::Sound(i));
                    t.edit.pick([]);
                    k.design.prototype = true
                }
                Act::Drag if l.cut.is_some() || p.dx.hypot(p.dy) > SLACK => {
                    let file = match k.proto.sounds.known(&was.file) {
                        Some(Known::Is(h)) => h.pcm.long(),
                        _ => was.from + was.long,
                    };
                    let mut marks: Vec<u32> = (0..=s.all.len()).map(|i| s.start(i)).collect();
                    marks.push(l.time().round() as u32);
                    marks.extend(s.sounds.iter().enumerate().filter(|x| x.0 != i).flat_map(|x| [x.1.at, x.1.ends()]));
                    let near = |ms: f32| marks.iter().map(|m| *m as f32 - ms).filter(|d| d.abs() < NEAR * by).min_by(|a, b| a.abs().total_cmp(&b.abs()));
                    let near = |ms: f32| if p.mods.alt { None } else { near(ms) };
                    let to = |from: u32| timeline::dragged(from as f32, p, by);
                    let ends = was.ends().min(s.ends());
                    let x = &mut s.sounds[i];
                    match part {
                        Part::Whole => {
                            let at = to(was.at);
                            let at = at + near(at).or_else(|| near(at + was.long as f32)).unwrap_or(0.0);
                            x.at = (at.max(0.0) as u32).min(l.film.ends().saturating_sub(SHORTEST));
                            x.line = (was.line as f32 + (p.dy / high).round()).clamp(0.0, l.film.lines() as f32) as u32
                        }
                        Part::Start => {
                            let at = to(was.at);
                            let at = (at + near(at).unwrap_or(0.0)) as i64;
                            let by = (at - i64::from(was.at)).clamp(-i64::from(was.at.min(was.from)), i64::from(ends.saturating_sub(was.at + SHORTEST)));
                            let moved = |v: u32| (i64::from(v) + by) as u32;
                            (x.at, x.from, x.long) = (moved(was.at), moved(was.from), (i64::from(was.long) - by) as u32)
                        }
                        Part::End => {
                            let end = to(ends);
                            let end = (end + near(end).unwrap_or(0.0)) as u32;
                            x.long = end.saturating_sub(was.at).clamp(SHORTEST, file.saturating_sub(was.from).max(SHORTEST))
                        }
                        Part::Loud => x.loud = loud_of(height_of(was.loud) - p.dy / tall),
                        Part::Rise => x.rise = (to(was.rise) as u32).min((ends - was.at).saturating_sub(was.fall)),
                        Part::Fall => {
                            let at = to(ends.saturating_sub(was.fall)) as u32;
                            x.fall = ends.saturating_sub(at.max(was.at + was.rise))
                        }
                    }
                    l.cut = Some(s)
                }
                Act::Up => {
                    if let Some(mut s) = l.cut.take() {
                        s.settle(i);
                        s.close_up();
                        keep(l, d, page, s)
                    }
                }
                _ => {}
            }
        }
        Msg::Loud(e) => {
            let Some(i) = picked else { return };
            let Some((v, last)) = typed(e, s.sounds[i].loud * 100.0, 5.0) else { return };
            s.sounds[i].loud = (v / 100.0).clamp(0.0, LOUDEST);
            if last { keep(l, d, page, s) } else { l.cut = Some(s) }
        }
        Msg::Rise(ref e) | Msg::Fall(ref e) => {
            let Some(i) = picked else { return };
            let over = s.ends();
            let x = &mut s.sounds[i];
            let long = x.ends().min(over).saturating_sub(x.at);
            let (one, other) = if matches!(m, Msg::Rise(_)) { (&mut x.rise, x.fall) } else { (&mut x.fall, x.rise) };
            let Some((v, last)) = typed(e.clone(), *one as f32, 50.0) else { return };
            *one = (v.clamp(0.0, FAR as f32).round() as u32).min(long.saturating_sub(other));
            if last { keep(l, d, page, s) } else { l.cut = Some(s) }
        }
        Msg::Split(i) => {
            if s.split(i, l.time().round() as u32) {
                keep(l, d, page, s);
                l.grip = Some(Grip::Sound(i + 1))
            }
        }
        Msg::Remove(i) => {
            l.grip = Some(Grip::Sound(i));
            super::scenes::delete(l, d, page);
        }
    }
}
/// What a field of the panel becomes, and whether that is its end.
fn typed(e: Edit, was: f32, step: f32) -> Option<(f32, bool)> {
    let (v, last) = match e {
        Edit::Typing(_) => return None,
        Edit::Done(s) => (s.trim().replace(',', ".").parse::<f32>().ok()?, true),
        Edit::Step(by) => (was + step * by, true),
        Edit::Scrub(by, last) => (was + step * by.round(), last),
    };
    v.is_finite().then_some((v, last))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mix() -> Mix {
        // One second that goes up, left as it is and right the other way.
        let all = (0..RATE).map(|i| [(i / 2) as i16, -((i / 2) as i16)]).collect();
        let h = Arc::new(Heard { pcm: Pcm { all }, wave: vec![] });
        let one = |at, from| Sound { file: "a".into(), name: String::new(), line: 0, at, from, long: 500, loud: 1.0, rise: 0, fall: 0 };
        Mix { all: vec![(one(0, 0), h.clone()), (one(1000, 500), h)], ends: 1400 }
    }
    fn near(v: f32, to: f32) -> bool {
        (v - to).abs() < 0.002
    }

    #[test]
    fn sounds_are_heard_at_their_time() {
        let m = mix();
        let half = 12_000.0 / 32768.0;
        assert!(near(m.at(250.0)[0], half / 2.0) && near(m.at(250.0)[1], -half / 2.0));
        assert_eq!(m.at(700.0), [0.0; 2]);
        assert!(near(m.at(1000.0)[0], half) && m.at(1400.0) == [0.0; 2], "it ends with the film")
    }

    #[test]
    fn the_sound_goes_where_the_picture_is() {
        let (tell, orders) = channel();
        let m = Arc::new(mix());
        let mut v = Voice { orders, mix: m.clone(), clock: None, at: 0.0, open: 0.0 };
        let (now, late) = (Instant::now(), Duration::from_millis(100));
        let mut out = vec![[1.0; 2]; 480];
        v.fill(&mut out, 48_000, late, now);
        assert!(out.iter().all(|s| *s == [0.0; 2]), "nothing plays");
        // What is heard in 100 ms is what the picture shows then.
        tell.send(Order::Clock(Some((now, 200.0, 1.0)))).ok();
        v.fill(&mut out, 48_000, late, now);
        assert!((v.at - 310.0).abs() < 0.5, "{}", v.at);
        assert!(near(out[479][0], m.at(309.97)[0]));
        // A little away it only goes a little faster, and further away it leaves without a click.
        tell.send(Order::Clock(Some((now, 230.0, 1.0)))).ok();
        v.fill(&mut out, 48_000, late, now + Duration::from_millis(10));
        assert!((v.at - 320.03).abs() < 0.02, "{}", v.at);
        tell.send(Order::Clock(Some((now, 1050.0, 1.0)))).ok();
        v.fill(&mut out, 48_000, late, now);
        assert!((v.at - 1160.0).abs() < 0.5, "{}", v.at);
        assert!(out.windows(2).all(|w| (w[1][0] - w[0][0]).abs() < 0.01), "a click");
        tell.send(Order::Clock(None)).ok();
        v.fill(&mut out, 48_000, late, now);
        assert_eq!(out[479], [0.0; 2])
    }

    #[test]
    fn a_line_goes_as_high_as_it_is_loud() {
        for v in [0.0, 0.5, 1.0, 1.5, 2.0] {
            assert!(near(loud_of(height_of(v)), v), "{v}")
        }
    }
}
