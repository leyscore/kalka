// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Lottie animations as layers. The file itself stays with the document; what the layer shows is a film of it, which
//! moves in any browser without a script. It is filmed again, on threads of its own, when its size or its pace
//! changes.
use crate::Kalka;
use crate::design::space::{self, in_the_last_step};
use crate::files::Files;
use image::{ImageEncoder, codecs::png};
use kalka_canvas::{Drawer, STACK};
use kalka_doc::{Doc, Id, escape_attr, name, px_text};
use kalka_edit::Sight;
use kalka_files::sha1_hex;
use kalka_lottie::Lottie;
use kalka_solid::Strip;
use serde_json::{Value as Json, json};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;

/// What their files end with.
pub(crate) const ENDS: [&str; 2] = ["json", "lottie"];
const MOST_BYTES: u64 = 40 << 20;
/// How long the sides of a new one are at most.
const SIDE: f32 = 400.0;
/// How many pixels stand for a point, the longest side of a film, and by how much one grows before it is made again.
const SHARP: f32 = 2.0;
const FILMED: f32 = 800.0;
const STEP: f32 = 80.0;
/// How many pictures a second, and in all.
const PACE: f64 = 60.0;
const MOST: usize = 300;
/// The slowest and the fastest it goes, 1 being its own pace.
const SPEEDS: std::ops::RangeInclusive<f32> = 0.05..=20.0;

/// What a layer says of its animation.
#[derive(Clone, PartialEq, Debug)]
struct Said {
    /// From the page.
    file: String,
    speed: f32,
}
impl Said {
    fn read(d: &Doc, id: Id) -> Option<Said> {
        let j: Json = serde_json::from_str(d.attr(id, name::KALKA_LOTTIE)).ok()?;
        let speed = j["speed"].as_f64().map_or(1.0, |v| v as f32);
        Some(Said { file: j["file"].as_str()?.into(), speed: if speed.is_finite() { speed.clamp(*SPEEDS.start(), *SPEEDS.end()) } else { 1.0 } })
    }
    fn write(&self) -> String {
        let mut j = json!({ "file": self.file });
        if self.speed != 1.0 {
            j["speed"] = json!((f64::from(self.speed) * 1000.0).round() / 1000.0)
        }
        j.to_string()
    }
    /// Its film in this size, named after what it shows.
    fn film(&self, (w, h): (f32, f32)) -> (String, u32, u32) {
        let long = ((w.max(h) * SHARP / STEP).ceil() * STEP).clamp(STEP, FILMED);
        let of = |v: f32| ((v / w.max(h).max(1.0) * long).round() as u32).max(1);
        let (w, h) = (of(w), of(h));
        (format!("assets/images/{}-{w}x{h}.webp", sha1_hex(self.write().as_bytes())), w, h)
    }
}
/// Whether a film there is does as well: of the same, neither smaller nor of another shape.
fn is_met(name: &str, (w, h): (u32, u32), there: &str) -> bool {
    let read = || {
        let (of, size) = there.strip_suffix(".webp")?.rsplit_once('-')?;
        let (a, b) = size.split_once('x')?;
        let (a, b): (f32, f32) = (a.parse().ok()?, b.parse().ok()?);
        Some(name.starts_with(&format!("{of}-")) && (a / b / (w as f32 / h as f32) - 1.0).abs() < 0.02 && w as f32 <= a * 1.25)
    };
    read().unwrap_or(false)
}

/// The pace of what moves by itself, an object or an animation: 1 is its own.
pub(super) fn speed_of(d: &Doc, id: Id) -> Option<f32> {
    Said::read(d, id).map(|s| s.speed).or_else(|| space::speed_of(d, id))
}
/// Changes it, in the step that is open.
pub(super) fn set_speed(d: &mut Doc, id: Id, speed: f32) {
    match Said::read(d, id) {
        Some(s) => {
            let new = Said { speed: speed.clamp(*SPEEDS.start(), *SPEEDS.end()), ..s };
            d.set_attr(id, name::KALKA_LOTTIE, &new.write())
        }
        None => space::set_speed(d, id, speed),
    }
}

/// A film to make, and one that is made.
struct Film {
    tab: u64,
    id: Id,
    said: Said,
    name: String,
    w: u32,
    h: u32,
    files: Arc<Files>,
    stop: Arc<AtomicBool>,
}
#[derive(Default)]
pub(super) struct State {
    line: Option<(Sender<Film>, Receiver<(Film, Option<Vec<u8>>)>)>,
    /// Those asked for: whose, their name, and what stops them. One that failed stays, not to be asked again.
    asked: Vec<(Id, String, Arc<AtomicBool>)>,
    made: Vec<(Film, Vec<u8>)>,
}

/// All of its pictures, drawn a few at once.
fn film(l: &Lottie, speed: f32, (w, h): (u32, u32), stop: &AtomicBool) -> Option<Vec<u8>> {
    let long = l.long().as_secs_f64();
    let shown = long / f64::from(speed);
    let n = ((shown * l.rate.clamp(1.0, PACE)).round() as usize).clamp(2, MOST);
    let ms = |i: usize| (shown * 1000.0 * i as f64 / n as f64).round() as u32;
    let hands = kalka_here::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 6));
    let mut out = Strip::new(w as usize, h as usize);
    // What waits to be written takes room.
    let part = hands * 6;
    let mut from = 0;
    while from < n {
        let all: Vec<usize> = (from..(from + part).min(n)).collect();
        from += part;
        let each = all.len().div_ceil(hands);
        let one = |some: &[usize]| {
            let pen = Drawer::default();
            some.iter().map_while(|i| (!stop.load(Relaxed)).then(|| (pen.draw(&l.svg(Duration::from_secs_f64(long * *i as f64 / n as f64), f64::from(w)), w, h), ms(i + 1) - ms(*i)))).collect::<Vec<_>>()
        };
        let one = &one;
        let drawn: Vec<_> = kalka_here::thread::scope(|s| {
            let work: Vec<_> = all.chunks(each).filter_map(|c| kalka_here::thread::Builder::new().stack_size(STACK).spawn_scoped(s, move || one(c)).ok()).collect();
            work.into_iter().filter_map(|w| w.join().ok()).flatten().collect()
        });
        if drawn.len() < all.len() {
            return None;
        }
        out.add(&drawn, stop)?
    }
    Some(out.end())
}
fn work(done: Sender<(Film, Option<Vec<u8>>)>, wake: kalka_canvas::Wake) -> impl FnMut(Film, &Receiver<Film>) -> bool {
    move |f, _| {
        let made = || film(&Lottie::read(&f.files.read(f.said.file.trim_start_matches("../"))?)?, f.said.speed, (f.w, f.h), &f.stop);
        let made = if f.stop.load(Relaxed) { None } else { made() };
        let heard = done.send((f, made)).is_ok();
        if heard {
            wake()
        }
        heard
    }
}

/// A file as a layer: its HTML, its size, and the files it needs. On another thread than the window's.
pub(crate) fn layer(p: &Path, title: &str) -> Result<(String, (f32, f32), Vec<(String, Vec<u8>)>), &'static str> {
    const NOT: &str = "This file is not a Lottie animation";
    if kalka_here::fs::metadata(p).map_err(|_| "This file cannot be read")?.len() > MOST_BYTES {
        return Err("This animation is too large");
    }
    let bytes = kalka_here::fs::read(p).map_err(|_| "This file cannot be read")?;
    let bytes = if kalka_files::is_zip(&bytes) { unpacked(&bytes) } else { kalka_lottie::whole(&bytes, &|n| beside(p, n)) }.ok_or(NOT)?;
    let l = Lottie::read(&bytes).ok_or(NOT)?;
    let (w, h) = (l.w as f32, l.h as f32);
    let k = (SIDE / w.max(h)).min(1.0);
    let (w, h) = ((w * k).round().max(1.0), (h * k).round().max(1.0));
    let file = format!("assets/lottie/{}.json", sha1_hex(&bytes));
    let said = Said { file: format!("../{file}"), speed: 1.0 };
    // The middle shows more of it than the start, where all is often still to come.
    let (pw, ph) = ((w * SHARP) as u32, (h * SHARP) as u32);
    let draw = move || Drawer::default().draw(&l.svg(l.long() / 2, f64::from(pw)), pw, ph);
    let px = kalka_here::thread::Builder::new().stack_size(STACK).spawn(draw).ok().and_then(|t| t.join().ok()).ok_or(NOT)?;
    let mut still = vec![];
    png::PngEncoder::new(&mut still).write_image(&px, pw, ph, image::ExtendedColorType::Rgba8).map_err(|_| NOT)?;
    let shown = format!("assets/images/{}.png", sha1_hex(&still));
    let (mut called, mut says) = (String::new(), String::new());
    escape_attr(&mut called, title);
    escape_attr(&mut says, &said.write());
    let html = format!("<img {}=\"{called}\" {}=\"{says}\" src=\"../{shown}\" alt=\"{called}\" style=\"display: block; width: {}; height: {}; object-fit: contain\">", name::KALKA_NAME.text(), name::KALKA_LOTTIE.text(), px_text(w), px_text(h));
    Ok((html, (w, h), vec![(file, bytes), (shown, still)]))
}
/// What a file names lies beside it or in a folder there, and nowhere else.
fn beside(p: &Path, n: &str) -> Option<Vec<u8>> {
    let n = n.replace('\\', "/");
    let plain = Path::new(&n).components().all(|c| matches!(c, std::path::Component::Normal(_) | std::path::Component::CurDir));
    let f = p.parent()?.join(&n);
    (plain && kalka_here::fs::metadata(&f).is_ok_and(|m| m.is_file() && m.len() <= MOST_BYTES)).then(|| kalka_here::fs::read(f).ok()).flatten()
}
/// The first animation of a dotLottie file, with its pictures. <https://dotlottie.io/spec/2.0/>
fn unpacked(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut r = std::io::Cursor::new(bytes);
    let z = kalka_files::Index::open(&mut r).ok()?;
    let is_one = |n: &&str| (n.starts_with("a/") || n.starts_with("animations/")) && n.ends_with(".json");
    // The first that its list names, or else by name.
    let list: Json = z.read(&mut r, "manifest.json").and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let first = list["animations"][0]["id"].as_str().map(|i| [format!("a/{i}.json"), format!("animations/{i}.json")]);
    let name = first.into_iter().flatten().find(|n| z.has(n)).or_else(|| z.names().filter(is_one).min().map(String::from))?;
    let one = z.read(&mut r, &name)?;
    let r = std::cell::RefCell::new(r);
    let picture = |n: &str| {
        let bare = n.rsplit('/').next()?;
        [format!("i/{bare}"), format!("images/{bare}")].iter().find_map(|n| z.read(&mut *r.borrow_mut(), n))
    };
    kalka_lottie::whole(&one, &picture)
}

impl Kalka {
    /// Before each frame: the animations in hand whose film is no longer right are filmed, and the films that came
    /// take their places.
    pub(crate) fn follow_lotties(&mut self) {
        let s = &mut self.proto.lottie;
        let came: Vec<_> = s.line.as_ref().map(|l| l.1.try_iter().collect()).unwrap_or_default();
        for (f, made) in came {
            if let Some(b) = made {
                s.made.push((f, b))
            }
        }
        for (f, bytes) in std::mem::take(&mut s.made) {
            let Some(t) = self.tabs.iter_mut().find(|t| t.care.id == f.tab) else { continue };
            if t.edit.doc.is_editing() {
                self.proto.lottie.made.push((f, bytes));
                continue;
            }
            self.proto.lottie.asked.retain(|a| (a.0, &a.1) != (f.id, &f.name));
            let d = &mut t.edit.doc;
            if d.has(f.id) && Said::read(d, f.id).as_ref() == Some(&f.said) {
                t.files.add(&f.name, &bytes);
                in_the_last_step(d, f.id, &format!("../{}", f.name))
            }
        }
        let Some(t) = self.tabs.get(self.tab) else { return };
        let (e, Some(canvas)) = (&t.edit, &t.canvas) else { return };
        // A film added to steps taken back would lose those that can be done again.
        if e.is_busy() || e.doc.is_editing() || e.doc.can_redo() {
            return;
        }
        let one = |id: &Id| {
            let said = Said::read(&e.doc, *id)?;
            let r = canvas.frame_of(&e.doc, *id)?.r;
            let (name, w, h) = said.film((r.w, r.h));
            let is_there = is_met(&name, (w, h), e.doc.attr(*id, name::SRC).trim_start_matches("../")) || self.proto.lottie.asked.iter().any(|a| (a.0, &a.1) == (*id, &name));
            (!is_there).then(|| Film { tab: t.care.id, id: *id, said, name, w, h, files: t.files.clone(), stop: Arc::default() })
        };
        let all: Vec<Film> = e.picked().iter().take(24).filter_map(one).collect();
        for f in all {
            let s = &mut self.proto.lottie;
            // What it was a moment ago no longer matters.
            s.asked.iter().filter(|a| a.0 == f.id).for_each(|a| a.2.store(true, Relaxed));
            s.asked.retain(|a| a.0 != f.id);
            if f.files.has(&f.name) {
                in_the_last_step(&mut self.tabs[self.tab].edit.doc, f.id, &format!("../{}", f.name));
                continue;
            }
            s.asked.push((f.id, f.name.clone(), f.stop.clone()));
            let wake = self.wake.clone();
            let line = s.line.get_or_insert_with(|| {
                let (tell, jobs) = channel();
                let (done, got) = channel();
                kalka_here::line::each(kalka_here::thread::Builder::new(), jobs, move || work(done, wake)).ok();
                (tell, got)
            });
            line.0.send(f).ok();
        }
    }
}
