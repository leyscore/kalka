// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The videos of what is on show. Each plays in the system's web view, its sound with it, and gives its
//! pictures as they come; the poster stays until the first one.
use crate::pose::{Put, turned};
use kalka_canvas::{Load, Movies, Wake};
use kalka_clip::{Frame, News, Play, Projector};
use kalka_doc::Id;
use kalka_gfx::{Gpu, Picture, Rect, Scene};
use kalka_style::video::{Painted, clip_files};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, channel};

/// Each is a program of its own: past these, a video stays on its poster until another leaves.
const MOST: usize = 6;
/// No side of the pictures is longer: larger ones do not come in time.
const SIDE: f32 = 1920.0;
/// The side of what the card keeps at once, and what two such parts share: nothing shows between them.
const TILE: u32 = 1024;
const SHARED: u32 = 2;

/// What happened in a video that an interaction may wait for.
pub(crate) enum Mark {
    /// It went over this part, in seconds.
    Went(f32, f32),
    Over,
}

struct Reel {
    on: Id,
    video: Painted,
    news: Receiver<News>,
    run: Projector,
    size: (f32, f32),
    seconds: f32,
    at: f32,
    going: bool,
    muted: bool,
    /// The number of the last order: pictures of those before are late.
    ask: u32,
    side: u32,
    shown: Vec<(Rect, Picture)>,
    failed: bool,
}

/// A video as its controls show it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Playing {
    pub on: Id,
    pub at: f32,
    pub seconds: f32,
    pub going: bool,
    pub muted: bool,
    /// It shows buttons over itself.
    pub controls: bool,
}

pub(crate) struct Reels {
    pub program: Option<PathBuf>,
    load: Load,
    wake: Wake,
    all: Vec<Reel>,
    /// The objects that move by themselves.
    pub movies: Movies,
    /// How long the films are, in milliseconds, by their names.
    longs: HashMap<String, f32>,
    /// Pictures to free.
    over: Vec<Picture>,
}

impl Reels {
    pub fn new(load: Load, wake: Wake) -> Reels {
        Reels { program: kalka_clip::program(), movies: Movies::new(load.clone(), wake.clone()), longs: HashMap::new(), load, wake, all: vec![], over: vec![] }
    }
    /// How long a film is, in milliseconds: 0 for one that does not move.
    pub fn long_of(&mut self, file: &str) -> f32 {
        if let Some(l) = self.longs.get(file) {
            return *l;
        }
        // Its pictures are only counted, not opened.
        let long = (self.load)(file).and_then(|b| kalka_canvas::long_of(&b.bytes())).map_or(0.0, |l| l.as_secs_f32() * 1000.0);
        self.longs.insert(file.into(), long);
        long
    }
    /// Follows what is on show: the layers with a video, and how many pixels of the screen the longest
    /// side of each takes. Says what happened in them since.
    pub fn follow(&mut self, there: &[(Id, &Painted, Rect)], scale: f32, gpu: &mut Gpu) -> Vec<(Id, Mark)> {
        self.over.drain(..).for_each(|p| gpu.free(p));
        // Another way to play is another start.
        self.all.retain_mut(|r| {
            let stays = there.iter().any(|t| t.0 == r.on && *t.1 == r.video);
            if !stays {
                r.shown.drain(..).for_each(|p| gpu.free(p.1))
            }
            stays
        });
        for (on, video, _) in there {
            if self.all.len() < MOST && !self.all.iter().any(|r| r.on == *on) {
                self.all.push(self.start(*on, video))
            }
        }
        let mut marks = vec![];
        for r in &mut self.all {
            if let Some((_, _, at)) = there.iter().find(|t| t.0 == r.on)
                && r.size.0 > 0.0
            {
                let k = r.within(*at).w * scale / r.size.0;
                r.side = (r.size.0.max(r.size.1) * k.min(1.0)).ceil().min(SIDE) as u32
            }
            r.read(gpu, &mut marks)
        }
        marks
    }
    fn start(&self, on: Id, video: &Painted) -> Reel {
        let (tell, news) = channel();
        let (load, wake, hash, program) = (self.load.clone(), self.wake.clone(), video.clip.clone(), self.program.clone());
        let read = move || clip_files(&hash).find_map(|f| kalka_canvas::whole(&load, &f));
        let run = Projector::open(program, read, move |n| {
            // Nobody listens any more once its layer left.
            if tell.send(ready(n)).is_ok() {
                wake()
            }
        });
        let play = video.play;
        Reel { on, video: video.clone(), news, run, size: (0.0, 0.0), seconds: 0.0, at: play.from, going: play.autoplay, muted: play.muted, ask: 0, side: 1280, shown: vec![], failed: false }
    }
    pub fn playing(&self) -> impl Iterator<Item = Playing> + '_ {
        self.all.iter().filter(|r| r.seconds > 0.0 && !r.failed).map(|r| Playing { on: r.on, at: r.at, seconds: r.seconds, going: r.going, muted: r.muted, controls: r.video.play.controls })
    }
    /// What an action or the controls ask: `PLAY`, `SKIP_TO`…, and by how many seconds or where to.
    pub fn ask(&mut self, on: Id, what: &str, by: f32) {
        let Some(r) = self.all.iter_mut().find(|r| r.on == on) else { return };
        let long = if r.seconds > 0.0 { r.seconds } else { f32::MAX };
        match what {
            "PLAY" => return r.go(true),
            "PAUSE" => return r.go(false),
            "TOGGLE_PLAY_PAUSE" => return r.go(!r.going),
            "MUTE" => return r.mute(true),
            "UNMUTE" => return r.mute(false),
            "TOGGLE_MUTE_UNMUTE" => return r.mute(!r.muted),
            "SKIP_FORWARD" => r.at += by,
            "SKIP_BACKWARD" => r.at -= by,
            "SKIP_TO" => r.at = by,
            _ => return,
        }
        r.at = r.at.clamp(0.0, long);
        r.move_there()
    }
    /// Everything starts over.
    pub fn restart(&mut self) {
        for r in std::mem::take(&mut self.all) {
            self.over.extend(r.shown.into_iter().map(|p| p.1))
        }
    }
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.restart();
        self.movies.clear(gpu);
        self.over.drain(..).for_each(|p| gpu.free(p))
    }
    /// Draws the picture of now over the poster, `put` being where the layer is.
    /// `flat` is where its layer would be if it was not turned.
    pub fn draw(&self, scene: &mut Scene, on: Id, put: &Put, flat: Rect, (x, y): (f32, f32), zoom: f32) {
        let Some(r) = self.all.iter().find(|r| r.on == on && !r.shown.is_empty()) else { return };
        let all = r.within(flat.scaled(zoom).moved(x, y));
        let (cx, cy) = all.center();
        for (part, p) in &r.shown {
            let at = Rect::new(all.x + part.x * all.w, all.y + part.y * all.h, part.w * all.w, part.h * all.h);
            let there = put.opacity * r.video.opacity;
            if put.turn == 0.0 {
                scene.image(at, *p, 0.0, there);
                continue;
            }
            let (ax, ay) = at.center();
            let (tx, ty) = turned((ax - cx, ay - cy), put.turn);
            scene.image_turned(at.moved(cx + tx - ax, cy + ty - ay), *p, there, put.turn)
        }
    }
}
/// The card wants colours that count how much they let through.
fn ready(mut n: News) -> News {
    if let News::Frame(f) = &mut n {
        for p in f.pixels.as_chunks_mut::<4>().0.iter_mut().filter(|p| p[3] != 255) {
            let a = u16::from(p[3]);
            p[..3].iter_mut().for_each(|c| *c = (u16::from(*c) * a / 255) as u8)
        }
    }
    n
}

impl Reel {
    /// Where the whole picture goes to fill a place, or to fit in it.
    fn within(&self, r: Rect) -> Rect {
        let (kx, ky) = (r.w / self.size.0.max(1.0), r.h / self.size.1.max(1.0));
        let k = if self.video.fits { kx.min(ky) } else { kx.max(ky) };
        let (w, h) = (self.size.0 * k, self.size.1 * k);
        Rect::new(r.x + (r.w - w) / 2.0, r.y + (r.h - h) / 2.0, w, h)
    }
    fn read(&mut self, gpu: &mut Gpu, marks: &mut Vec<(Id, Mark)>) {
        let mut last = None;
        while let Ok(n) = self.news.try_recv() {
            match n {
                News::Ready { seconds, width, height } => {
                    (self.seconds, self.size) = (seconds, (width as f32, height as f32));
                    self.at = self.at.min(seconds);
                    self.begin()
                }
                News::Frame(f) if f.ask == self.ask => {
                    if self.going {
                        // Less than what was there is a new turn, from the start.
                        let was = if f.at < self.at { self.video.play.from - 0.001 } else { self.at };
                        marks.push((self.on, Mark::Went(was, f.at)))
                    }
                    self.at = f.at;
                    last = Some(f)
                }
                News::End(ask) if ask == self.ask => {
                    marks.push((self.on, Mark::Over));
                    let play = self.video.play;
                    if !play.again {
                        self.going = false;
                        // A whole clip stays on its last picture, a part of one goes back to its start.
                        if play.from > 0.0 || play.to.is_some() {
                            self.at = play.from;
                            self.move_there()
                        }
                    }
                }
                News::Bad => self.failed = true,
                _ => {}
            }
        }
        if let Some(f) = last {
            self.shown.drain(..).for_each(|p| gpu.free(p.1));
            self.shown = parts(&f, gpu)
        }
    }
    /// What was asked before it was there.
    fn begin(&mut self) {
        if self.going || self.at > self.video.play.from {
            self.move_there()
        }
    }
    fn go(&mut self, on: bool) {
        self.going = on;
        if !on {
            return self.run.stop();
        }
        if self.seconds > 0.0 && self.at >= self.video.play.part(self.seconds).1 - 0.05 {
            self.at = self.video.play.from
        }
        self.move_there()
    }
    fn mute(&mut self, on: bool) {
        self.muted = on;
        self.run.mute(on)
    }
    fn move_there(&mut self) {
        if self.seconds <= 0.0 {
            return;
        }
        let (p, play) = (&mut self.run, self.video.play);
        self.ask = if self.going { p.play(Play { at: self.at, from: play.from, to: play.to, again: play.again, muted: self.muted, side: self.side }) } else { p.look(self.at, self.side) }
    }
}

/// Gives the card a picture, in parts of the size it keeps: each with its place in the whole, from 0 to 1.
fn parts(f: &Frame, gpu: &mut Gpu) -> Vec<(Rect, Picture)> {
    let cuts = |long: u32| {
        let mut out = vec![(0, long.min(TILE))];
        while let Some((at, l)) = out.last().filter(|c| c.0 + c.1 < long) {
            let next = at + l - SHARED;
            out.push((next, (long - next).min(TILE)))
        }
        out
    };
    let mut out = vec![];
    for (y, h) in cuts(f.height) {
        for (x, w) in cuts(f.width) {
            let own;
            let px = if (w, h) == (f.width, f.height) {
                &f.pixels
            } else {
                let line = |j: u32| ((j * f.width + x) * 4) as usize;
                own = (y..y + h).flat_map(|j| &f.pixels[line(j)..][..(w * 4) as usize]).copied().collect::<Vec<u8>>();
                &own
            };
            let (fw, fh) = (f.width as f32, f.height as f32);
            if let Some(p) = gpu.add(w, h, px) {
                out.push((Rect::new(x as f32 / fw, y as f32 / fh, w as f32 / fw, h as f32 / fh), p))
            }
        }
    }
    out
}
