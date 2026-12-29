// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A frame as a film: its clock is stopped at each picture, which is drawn whole, so that none is ever missed
//! however slow the computer is. A video in the frame shows its poster. The film of a page is its scenes one after the
//! other, with its sounds.
use kalka_canvas::Load;
use kalka_doc::{Doc, Id};
use kalka_export::{Failed, Format, LONGEST, Quality, Setting, TOO_LARGE};
use crate::proto::sounds::Later;
use kalka_film::{Place, Reel};
use kalka_gfx::{Color, Gpu, Rect, Scene, Text};
use kalka_proto::line;
use kalka_proto::scenes::{Into, Moment, Scene as Shot, Scenes};
use kalka_video::{Film, Kind};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use kalka_here::Instant;
use std::time::Duration;

/// Someone stopped it: nothing to say.
pub const STOPPED: Failed = Failed("");
pub const ONLY_FRAMES: Failed = Failed("Only a frame can become a video.");
const FAILED: Failed = Failed("The video could not be drawn.");
/// A document can ask for one that was set in the app.
pub const IN_THE_APP: Failed = Failed("Videos and GIFs are made in the Kalka app.");
/// How long the last moment stays, in seconds, and a film where nothing ends.
const AFTER: f32 = 0.5;
const ENDLESS: f32 = 5.0;
/// The engine and the pictures of a page never take this long.
const PATIENCE: Duration = Duration::from_secs(30);

/// How far the films of an export are, and whether they are still wanted.
pub struct Progress {
    all: AtomicU32,
    done: AtomicU32,
    stopped: AtomicBool,
    wake: kalka_canvas::Wake,
}
impl Default for Progress {
    fn default() -> Progress {
        Progress::new(Arc::new(|| {}))
    }
}
impl Progress {
    pub fn new(wake: kalka_canvas::Wake) -> Progress {
        Progress { all: AtomicU32::new(0), done: AtomicU32::new(0), stopped: AtomicBool::new(false), wake }
    }
    pub fn awaits(&self, pictures: u32) {
        self.all.fetch_add(pictures, Relaxed);
    }
    /// From 0 to 1; none without a film.
    pub fn share(&self) -> Option<f32> {
        let all = self.all.load(Relaxed);
        (all > 0).then(|| self.done.load(Relaxed) as f32 / all as f32)
    }
    pub fn stop(&self) {
        self.stopped.store(true, Relaxed)
    }
    fn step(&self) {
        let (n, all) = (self.done.fetch_add(1, Relaxed) + 1, self.all.load(Relaxed).max(1));
        // The window is only drawn again when there is something to read.
        if n * 100 / all != (n - 1) * 100 / all {
            (self.wake)()
        }
    }
}

/// When a layer has nothing more to show, in milliseconds, whether keys say how it moves or only its own CSS does.
fn over(r: &line::Row) -> f32 {
    let own = r.own.iter().map(|p| p.ends());
    own.chain(r.moves().map(|m| m.ends())).filter(|e| e.is_finite()).fold(r.ends() as f32, f32::max)
}
/// How long the film of a frame is, in seconds.
pub fn length(d: &Doc, frame: Id, s: Setting) -> f32 {
    if s.length > 0.0 {
        return s.length;
    }
    let ends = line::rows(d, frame, &[], |_| None).iter().filter(|r| !r.is_endless()).map(over).fold(0.0, f32::max);
    if ends > 0.0 { (ends / 1000.0 + AFTER).min(LONGEST) } else { ENDLESS }
}
pub fn pictures(d: &Doc, frame: Id, s: Setting) -> u32 {
    (length(d, frame, s) * s.fps as f32).round().max(1.0) as u32
}
fn kind(f: Format) -> Kind {
    match f {
        Format::Gif => Kind::Gif,
        Format::Webm => Kind::Webm,
        _ => Kind::Mp4,
    }
}
/// The pixels of the film of a frame of this size; none when no film has so many.
pub fn size(frame: [f32; 2], s: Setting) -> Option<(u32, u32)> {
    let [w, h] = frame.map(|v| Film::even(kind(s.format), (v * s.scale).round().max(2.0) as u32));
    (w.max(h) <= kalka_video::LARGEST).then_some((w, h))
}

/// The scenes of a page, and what is heard over them.
#[derive(Clone)]
pub struct Whole {
    pub film: Scenes,
    pub sounds: Later,
}
/// How many pictures there are of a film of scenes.
pub fn pictures_of(film: &Scenes, s: Setting) -> u32 {
    (film.ends() as f32 / 1000.0 * s.fps as f32).round().max(1.0) as u32
}
fn alone(frame: Id) -> Scenes {
    Scenes { all: vec![Shot { frame, long: u32::MAX, into: Into::default() }], sounds: vec![] }
}
pub fn make(d: &Doc, frame: Id, s: Setting, load: Load, progress: &Progress) -> Result<Vec<u8>, Failed> {
    if !d.is_artboard(frame) {
        return Err(ONLY_FRAMES);
    }
    draw(d, &alone(frame), pictures(d, frame, s), s, load, progress)?.end().ok_or(FAILED)
}
/// The film of a page: its scenes are frames of `d`.
pub fn make_whole(d: &Doc, w: Whole, s: Setting, load: Load, progress: &Progress) -> Result<Vec<u8>, Failed> {
    let Whole { film, sounds } = w;
    if film.all.is_empty() {
        return Err(ONLY_FRAMES);
    }
    kalka_here::thread::scope(|t| {
        // Its sounds are packed meanwhile.
        let heard = t.spawn(|| if s.mute { None } else { sounds.pack(kind(s.format), || progress.stopped.load(Relaxed)) });
        let drawn = draw(d, &film, pictures_of(&film, s), s, load, progress);
        if drawn.is_err() {
            progress.stop()
        }
        let heard = heard.join().ok().flatten();
        let mut f = drawn?;
        if let Some(h) = heard {
            f.hear(h)
        }
        f.end().ok_or(FAILED)
    })
}
fn draw(d: &Doc, scenes: &Scenes, count: u32, s: Setting, load: Load, progress: &Progress) -> Result<Film, Failed> {
    let mut to = Easel::new(d, scenes, s, load)?;
    let mut film = to.film(s)?;
    for n in 0..count {
        film.add(&to.picture(d, scenes, n, progress)?);
        progress.step()
    }
    Ok(film)
}

/// Where the pictures of a film are drawn.
struct Easel {
    told: Receiver<()>,
    gpu: Gpu,
    scene: Scene,
    text: Text,
    reel: Reel,
    place: Place,
    /// Of the frame, in its own pixels; then of the film.
    frame: (f32, f32),
    size: (u32, u32),
    fps: u32,
}
impl Easel {
    fn new(d: &Doc, scenes: &Scenes, s: Setting, load: Load) -> Result<Easel, Failed> {
        let (tell, told) = channel();
        let wake: kalka_canvas::Wake = Arc::new(move || _ = tell.send(()));
        let area = kalka_export::Studio::new(d, load.clone()).roots(d, &[scenes.all[0].frame]).first().ok_or(FAILED)?.rect;
        let (w, h) = size([area[2], area[3]], s).ok_or(Failed(TOO_LARGE))?;
        let gpu = Gpu::plain((w, h)).map_err(|_| FAILED)?;
        let place = Place { x: 0.0, y: 0.0, zoom: 1.0, scale: s.scale, sight: Rect::new(0.0, 0.0, w as f32 / s.scale, h as f32 / s.scale) };
        Ok(Easel { told, gpu, scene: Scene::new(s.scale), text: Text::new(), reel: Reel::new(load, wake), place, frame: (area[2], area[3]), size: (w, h), fps: s.fps })
    }
    fn film(&self, s: Setting) -> Result<Film, Failed> {
        let quality = match s.quality {
            Quality::Light => kalka_video::Quality::Light,
            Quality::Good => kalka_video::Quality::Good,
            Quality::Best => kalka_video::Quality::Best,
        };
        let mut film = Film::new(kind(s.format), self.size.0, self.size.1, s.fps, quality).ok_or(FAILED)?;
        if s.once {
            film.once()
        }
        Ok(film)
    }
    /// The picture of a place in the film, once all that is in it is there.
    fn picture(&mut self, d: &Doc, scenes: &Scenes, n: u32, progress: &Progress) -> Result<Vec<u8>, Failed> {
        let ms = n as f32 * 1000.0 / self.fps as f32;
        let at = scenes.at(ms).unwrap_or(Moment { scene: 0, ms, into: None });
        let from = Instant::now();
        loop {
            if progress.stopped.load(Relaxed) {
                return Err(STOPPED);
            }
            self.reel.prepare(d, scenes, at, true, &[], self.frame, self.place, &mut self.gpu);
            if self.reel.has_failed() || from.elapsed() > PATIENCE {
                return Err(FAILED);
            }
            if self.reel.is_ready() {
                break;
            }
            if let Err(RecvTimeoutError::Disconnected) = self.told.recv_timeout(Duration::from_millis(50)) {
                return Err(FAILED);
            }
        }
        self.scene.clear(self.place.scale);
        self.reel.draw(&mut self.scene);
        // What the frame lets through is white, as on paper: no film is clear.
        self.gpu.draw(&self.scene, &mut self.text, Color::WHITE);
        self.gpu.read().ok_or(FAILED)
    }
}

/// What a film will weigh, in bytes, and how long it takes to make, in seconds.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Guess {
    pub weight: f32,
    pub seconds: f32,
}
/// Places of a film where it is tried.
const TRIES: u32 = 8;
/// What a second of sound weighs, in bytes.
const HEARD: f32 = 20_000.0;

/// From a few of its pictures, each with the one that follows: a film says little of what does not change.
pub fn guess(d: &Doc, frame: Id, whole: Option<Scenes>, s: Setting, load: Load, progress: &Progress) -> Result<Guess, Failed> {
    let count = whole.as_ref().map_or_else(|| pictures(d, frame, s), |w| pictures_of(w, s));
    let heard = whole.as_ref().is_some_and(|w| !w.sounds.is_empty()) && !s.mute && s.format != Format::Gif;
    let scenes = whole.unwrap_or_else(|| alone(frame));
    let begun = Instant::now();
    let mut to = Easel::new(d, &scenes, s, load)?;
    let tries = TRIES.min(count.div_ceil(2));
    let (mut alone, mut next, mut time) = (0, 0, 0.0);
    let mut start = 0.0;
    for n in 0..tries {
        let at = (count.saturating_sub(2) as f32 * n as f32 / tries.saturating_sub(1).max(1) as f32) as u32;
        let first = to.picture(d, &scenes, at, progress)?;
        if n == 0 {
            // The engine lays the page out and paints its layers once.
            start = begun.elapsed().as_secs_f32()
        }
        let from = Instant::now();
        let second = to.picture(d, &scenes, (at + 1).min(count - 1), progress)?;
        let drawn = from.elapsed().as_secs_f32();
        let weigh = |all: &[&[u8]]| {
            let from = Instant::now();
            let mut f = to.film(s)?;
            all.iter().for_each(|p| f.add(p));
            Ok((f.end().ok_or(FAILED)?.len(), from.elapsed().as_secs_f32()))
        };
        let (one, two) = (weigh(&[&first])?, weigh(&[&first, &second])?);
        alone += one.0;
        next += two.0.saturating_sub(one.0);
        time += drawn + (two.1 - one.1).max(0.0)
    }
    let tries = tries as f32;
    let wholes = Film::wholes(kind(s.format), s.fps, count) as f32;
    let sound = if heard { count as f32 / s.fps as f32 * HEARD } else { 0.0 };
    Ok(Guess { weight: wholes * alone as f32 / tries + (count as f32 - wholes) * next as f32 / tries + sound, seconds: start + count as f32 * time / tries })
}
