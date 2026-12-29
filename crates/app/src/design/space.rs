// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Space: layers tilted out of the page, and objects one can turn, placed as layers.
//!
//! A tilt is the CSS any browser knows. An object is a picture of itself, drawn on a thread of its own each time it
//! is turned, with what it was drawn from in an attribute: a page shows it without any script.
use super::bits::*;
use super::pictures::name_of;
use super::write::{Act as Do, List, Pen, Prop, Spot};
use super::{Pop, paints, seen::Seen};
use crate::bell::Tone;
use crate::files::Files;
use crate::{Kalka, spot, t};
use image::{ImageEncoder, codecs::png};
use kalka_doc::{Doc, Id, escape_attr, name, px_text};
use kalka_edit::Sight;
use kalka_gfx::{Gpu, Picture};
use kalka_solid::{FASTEST, Finish, LENS, Look, Motion, Of, Ready, SLOWEST, Shape, Solid, Trouble};
use kalka_style::look::{Tilt, set_tilt};
use kalka_style::{Fill, Rgba};
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Cursor, Icon, Ink, Item, Key, Mods, Painter, Pointer, Rect, Ui, bx, txt};
use kalka_vector::pt;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, OnceLock};

/// A number of the section.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Part {
    X,
    Y,
    Z,
    /// How near the eye is, in pixels for a layer, in degrees for an object.
    Lens,
    Lift,
    Around,
    Above,
    Shadow,
    /// How fast it moves by itself, in hundredths.
    Speed,
}
impl Part {
    pub fn of(self, s: &Seen) -> Option<f32> {
        if let Some(Some(o)) = &s.solid {
            let l = &o.look;
            return Some(match self {
                Part::X => l.turn[0],
                Part::Y => l.turn[1],
                Part::Z => l.turn[2],
                Part::Lens | Part::Lift => l.lens,
                Part::Around => l.light[0],
                Part::Above => l.light[1],
                Part::Shadow => (l.shadow * 100.0).round(),
                Part::Speed => (l.speed * 100.0).round(),
            });
        }
        let t = s.tilt.as_ref()?;
        Some(match self {
            Part::X => t.x,
            Part::Y => t.y,
            Part::Lens => t.lens.unwrap_or(0.0),
            Part::Lift => t.lift,
            _ => return None,
        })
    }
}
/// The object a layer shows.
pub fn of(d: &Doc, id: Id) -> Option<Solid> {
    let v = d.attr(id, name::KALKA_SOLID);
    if v.is_empty() { None } else { Solid::read(v) }
}
/// The pace of an object that moves: 1 is its own. `None` for one that stays still.
pub(crate) fn speed_of(d: &Doc, id: Id) -> Option<f32> {
    of(d, id).filter(|s| s.look.motion != Motion::Still).map(|s| s.look.speed)
}
/// Changes the pace, in the step that is open. What is shown stays as it was filmed until the step is over and the
/// layer is picked: then it is filmed again.
pub(crate) fn set_speed(d: &mut Doc, id: Id, speed: f32) {
    let Some(mut s) = of(d, id).filter(|s| s.look.motion != Motion::Still) else { return };
    s.look.speed = speed.clamp(SLOWEST, FASTEST);
    d.set_attr(id, name::KALKA_SOLID, &s.write())
}
pub(super) fn paint_of(s: &Solid) -> Option<Fill> {
    let [r, g, b] = s.look.color?.map(|v| v as f32 / 255.0);
    Some(Fill::solid(Rgba { r, g, b, a: 1.0 }))
}
pub(super) fn color_in(f: &Fill) -> [u8; 3] {
    let c = f.ink();
    [c.r, c.g, c.b].map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)
}
/// From -180 to 180.
fn round(v: f32) -> f32 {
    let v = v.rem_euclid(360.0);
    if v > 180.0 { v - 360.0 } else { v }
}

// ---- what changes them

/// How a layer first tilts: enough to be seen, and to be seen whole.
const FIRST: (f32, f32) = (12.0, -24.0);
/// A layer lifted this near the eye would go through it.
const NEAREST: f32 = 0.9;

/// How something was before a gesture.
#[derive(Clone, Debug)]
enum Was {
    Tilt(Tilt),
    Turn([f32; 3]),
}
impl Pen<'_> {
    fn tilt(&mut self, id: Id, f: impl FnOnce(&mut Tilt)) {
        let was = self.say(id, kalka_style::look::tilt);
        let mut to = was.clone();
        f(&mut to);
        if was.is_flat() && to.lens.is_none() {
            to = to.seen_from(self.size(id))
        }
        if let Some(l) = to.lens {
            to.lift = to.lift.min(l * NEAREST)
        }
        set_tilt(&mut self.e.doc, id, &to)
    }
    pub(super) fn tilt_all(&mut self, on: bool) {
        for id in self.ids() {
            self.tilt(id, |t| *t = if on { Tilt { x: FIRST.0, y: FIRST.1, ..Tilt::default() } } else { Tilt::default() })
        }
    }
    /// Changes how the objects in hand are seen.
    pub(super) fn look(&mut self, f: impl Fn(&mut Look)) {
        for id in self.ids() {
            self.look_one(id, &f)
        }
    }
    fn look_one(&mut self, id: Id, f: impl FnOnce(&mut Look)) {
        let Some(mut s) = of(&self.e.doc, id) else { return };
        f(&mut s.look);
        self.show(id, &s)
    }
    fn show(&mut self, id: Id, s: &Solid) {
        let was = of(&self.e.doc, id);
        let said = s.write();
        self.e.doc.set_attr(id, name::KALKA_SOLID, &said);
        // Only its pace changes: it goes on moving as it did until it is filmed again.
        if was.is_some_and(|w| w.look.motion != Motion::Still && Solid { look: Look { speed: s.look.speed, ..w.look }, ..w } == *s) {
            return;
        }
        let j = Job::new(id, s.clone(), self.size(id), self.quick);
        if self.files.has(&j.name) {
            self.e.doc.set_attr(id, name::SRC, &format!("../{}", j.name))
        } else {
            self.solids.push(j)
        }
    }
    pub(super) fn space(&mut self, id: Id, p: Part, v: f32) {
        if of(&self.e.doc, id).is_some() {
            return self.look_one(id, |l| match p {
                Part::X => l.turn[0] = round(v),
                Part::Y => l.turn[1] = round(v),
                Part::Z => l.turn[2] = round(v),
                Part::Lens | Part::Lift => l.lens = v.clamp(0.0, LENS),
                Part::Around => l.light[0] = round(v),
                Part::Above => l.light[1] = v.clamp(-90.0, 90.0),
                Part::Shadow => l.shadow = v.clamp(0.0, 100.0) / 100.0,
                Part::Speed => l.speed = (v / 100.0).clamp(SLOWEST, FASTEST),
            });
        }
        self.tilt(id, |t| match p {
            Part::X => t.x = round(v),
            Part::Y => t.y = round(v),
            Part::Lens => t.lens = Some(v.clamp(0.0, 20000.0)),
            Part::Lift => t.lift = v,
            _ => {}
        })
    }
    fn turn_by(&mut self, all: &[(Id, Was)], (dx, dy): (f32, f32), steps: bool) {
        let unit = if steps { 15.0 } else { 1.0 };
        // As if the pointer had it by its front.
        let to = |x: f32, y: f32| (round(((x - dy) / unit).round() * unit), round(((y + dx) / unit).round() * unit));
        for (id, was) in all {
            match was {
                Was::Tilt(w) => self.tilt(*id, |t| (t.x, t.y) = to(w.x, w.y)),
                Was::Turn([x, y, _]) => self.look_one(*id, |l| (l.turn[0], l.turn[1]) = to(*x, *y)),
            }
        }
    }
}

// ---- turned by hand

/// The colour an object is first given.
const TINT: [u8; 3] = [0x5b, 0x6c, 0xff];
/// How far the pointer goes for a degree, in points.
const DRAG: f32 = 2.0;

struct Held {
    all: Vec<(Id, Was)>,
    from: (f32, f32),
    moved: bool,
}
/// Layers turned on the canvas, until Escape or a press beside them.
struct Turning {
    tab: u64,
    ids: Vec<Id>,
}
#[derive(Default)]
pub struct State {
    turning: Option<Turning>,
    held: Option<Held>,
    line: Option<(Sender<Ask>, Receiver<Made>)>,
    /// The final pictures not there yet: the step of undo stays open for them.
    waiting: Vec<(Id, String)>,
    /// The picture shown while a gesture goes on.
    quick: Vec<(Id, String)>,
    /// The shapes, for the sheet.
    drawn: Option<Vec<image::RgbaImage>>,
    asked: bool,
    shapes: Vec<Picture>,
    /// The last picture asked for a new size: one that fails is not asked for again.
    fitted: Option<(Id, String)>,
    /// The animations of the files that were asked about, by their addresses.
    clips: HashMap<String, Vec<String>>,
    films: Option<(Sender<Film>, Receiver<(u64, Job, Option<Vec<u8>>)>)>,
    /// What is filmed now or waits for it, and those that cannot be.
    filming: Vec<Reel>,
    /// Films that came while something else was being changed.
    filmed: Vec<(u64, Job, Vec<u8>)>,
}
struct Reel {
    id: Id,
    name: String,
    stop: Arc<AtomicBool>,
    /// In hundredths; past them, it failed.
    done: Arc<AtomicU8>,
}
struct Film {
    tab: u64,
    job: Job,
    files: Arc<Files>,
    stop: Arc<AtomicBool>,
    done: Arc<AtomicU8>,
}
#[derive(Clone, Debug)]
pub enum Msg {
    /// Turns the selection on the canvas, or stops.
    Hand,
    /// A drag on the small picture of the section.
    Pad(Pointer),
    Place(Shape, bool),
    Import(bool),
    Sheet,
    /// Gives it one colour, to start from the accent of the app.
    Tint,
}

fn hold(k: &mut Kalka, from: (f32, f32)) {
    k.follow_design();
    let d = &k.now().edit.doc;
    let rules = &k.design.hand().rules;
    let all = k.in_hand().into_iter().map(|i| (i, of(d, i).map_or_else(|| Was::Tilt(kalka_style::look::tilt(kalka_style::Said { doc: d, rules }, i)), |s| Was::Turn(s.look.turn)))).collect();
    k.design.space.held = Some(Held { all, from, moved: false })
}
fn drag(k: &mut Kalka, (x, y): (f32, f32), steps: bool, last: bool) {
    let Some(mut h) = k.design.space.held.take() else { return };
    let by = ((x - h.from.0) / DRAG, (y - h.from.1) / DRAG);
    h.moved |= by.0.hypot(by.1) >= 1.0;
    if h.moved {
        k.redesign("Turn in 3D", !last, |p| p.turn_by(&h.all, by, steps))
    }
    if !last {
        k.design.space.held = Some(h)
    }
}
pub fn is_on(k: &Kalka) -> bool {
    k.design.space.turning.as_ref().is_some_and(|s| s.tab == k.now().care.id && s.ids == k.now().edit.picked())
}
fn can(k: &Kalka) -> bool {
    let e = &k.now().edit;
    !e.picked().is_empty() && k.design.style().is_none() && e.tool.picks() && e.typing().is_none() && e.points().is_none() && e.picked().iter().all(|i| !e.is_locked(*i) && !e.doc.is_artboard(*i))
}
fn over(k: &Kalka, x: f32, y: f32) -> bool {
    let e = &k.now().edit;
    let at = e.camera.to_canvas(x, y);
    let Some(c) = &k.now().canvas else { return false };
    e.picked().iter().any(|i| c.frame_of(&e.doc, *i).and_then(|f| Some((f.back(pt(at.0, at.1))?, f.r))).is_some_and(|(p, r)| r.holds(p.x as f32, p.y as f32)))
}
/// Twice on an object, it is there to be turned.
pub fn press_twice(k: &mut Kalka, x: f32, y: f32) -> bool {
    let is = matches!(k.now().edit.picked(), [one] if of(&k.now().edit.doc, *one).is_some());
    if !is || is_on(k) || !can(k) || !over(k, x, y) {
        return false;
    }
    start(k);
    true
}
fn start(k: &mut Kalka) {
    k.design.space.turning = can(k).then(|| Turning { tab: k.now().care.id, ids: k.now().edit.picked().to_vec() })
}
/// What the pointer does while layers are turned. `false` leaves it to the canvas.
pub fn pointer(k: &mut Kalka, p: &Pointer) -> bool {
    if !is_on(k) {
        return false;
    }
    match p.act {
        Act::Down if p.button == Button::Left && over(k, p.x, p.y) => hold(k, (p.x, p.y)),
        Act::Down => {
            k.design.space.turning = None;
            return false;
        }
        Act::Drag | Act::Up if k.design.space.held.is_some() => drag(k, (p.x, p.y), p.mods.shift, p.act == Act::Up),
        Act::Hover => k.now_mut().edit.hover = None,
        _ => return false,
    }
    true
}
pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    if !is_on(k) || mods.cmd || mods.alt {
        return false;
    }
    let by = if mods.shift { 15.0 } else { 1.0 };
    let by = match key {
        Key::Esc | Key::Enter => {
            k.design.space.turning = None;
            return true;
        }
        Key::Left => (-by, 0.0),
        Key::Right => (by, 0.0),
        Key::Up => (0.0, -by),
        Key::Down => (0.0, by),
        _ => return false,
    };
    hold(k, (0.0, 0.0));
    if let Some(h) = k.design.space.held.take() {
        k.redesign("Turn in 3D", false, |p| p.turn_by(&h.all, by, false))
    }
    true
}
pub fn cursor(k: &Kalka, x: f32, y: f32) -> Option<Cursor> {
    if !is_on(k) {
        return None;
    }
    if k.design.space.held.is_some() { Some(Cursor::Grabbing) } else { over(k, x, y).then_some(Cursor::Grab) }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Hand if is_on(k) => k.design.space.turning = None,
        Msg::Hand => {
            // A flat layer first shows that it can.
            let flat = k.in_hand().iter().all(|i| of(&k.now().edit.doc, *i).is_none()) && k.design.reader.seen.as_ref().is_some_and(|s| s.tilt.as_ref().is_some_and(Tilt::is_flat));
            if flat {
                k.redesign("Tilt in 3D", false, |p| p.tilt_all(true))
            }
            start(k)
        }
        Msg::Pad(p) => match p.act {
            Act::Down => hold(k, (p.x, p.y)),
            Act::Drag | Act::Up => drag(k, (p.x, p.y), p.mods.shift, p.act == Act::Up),
            _ => {}
        },
        Msg::Place(s, true) => k.swap_solid(From::Shape(s)),
        Msg::Place(s, false) => {
            k.pop = None;
            k.place_shape(s)
        }
        Msg::Import(swaps) => {
            k.pop = None;
            k.ask_solid(swaps)
        }
        Msg::Sheet => open(k, true),
        Msg::Tint => k.redesign("Change the design", false, |p| p.look(|l| l.color = Some(TINT))),
    }
}
pub fn open(k: &mut Kalka, swaps: bool) {
    if !std::mem::replace(&mut k.design.space.asked, true) {
        k.solids().send(Ask::Shapes).ok();
    }
    k.pop = Some(crate::Pop::Solid(swaps))
}

// ---- drawn

/// What an object comes from.
#[derive(Clone, Debug)]
pub enum From {
    Shape(Shape),
    File(PathBuf),
}
/// How long a new object is, and how many pixels stand for a point of it.
const SIDE: f32 = 320.0;
const SHARP: f32 = 2.0;
/// The longest sides of a picture: the one that stays, and the one of a gesture.
const MOST: f32 = 2400.0;
const QUICK: f32 = 420.0;
/// The same for one that moves, and by how much one grows before it is filmed again.
const FILMED: f32 = 720.0;
const STEP: f32 = 80.0;

type File = (String, Vec<u8>);

/// Reads what an object comes from: what it is, and the file to keep with the document. On another thread than the
/// window's. Last, whether its long side goes away from the eye.
fn bring(from: &From) -> Result<(Of, Option<File>, Ready, bool), &'static str> {
    let p = match from {
        From::Shape(s) => return Ok((Of::Shape(*s), None, Ready::new(&s.model()), false)),
        From::File(p) => p,
    };
    const UNREADABLE: &str = "This 3D file cannot be read";
    const HEAVY: &str = "This 3D object is too heavy";
    if kalka_here::fs::metadata(p).map_err(|_| "This file cannot be read")?.len() > kalka_solid::MOST_BYTES as u64 {
        return Err(HEAVY);
    }
    let bytes = kalka_here::fs::read(p).map_err(|_| "This file cannot be read")?;
    // What it names lies beside it or in a folder there, and nowhere else.
    let beside = |n: &str| {
        let n = n.replace('\\', "/");
        let plain = std::path::Path::new(&n).components().all(|c| matches!(c, std::path::Component::Normal(_) | std::path::Component::CurDir));
        let f = p.parent()?.join(&n);
        let small = kalka_here::fs::metadata(&f).is_ok_and(|m| m.is_file() && m.len() <= kalka_solid::MOST_BYTES as u64);
        (plain && small).then(|| kalka_here::fs::read(f).ok()).flatten()
    };
    let m = kalka_solid::read(&p.to_string_lossy(), &bytes, &beside).map_err(|e| match e {
        Trouble::Unreadable => UNREADABLE,
        Trouble::TooBig => HEAVY,
        Trouble::Packed => "This 3D file is compressed. Export it again without Draco or meshopt compression.",
        Trouble::Missing(_) => "A file this 3D object needs is not beside it. Export it as one GLB file.",
        Trouble::Empty => "There is nothing to show in this 3D file",
    })?;
    // One file that holds all of it, whatever it came as.
    let bytes = if bytes.starts_with(b"glTF") { bytes } else { m.moves.as_ref().and_then(|_| kalka_solid::pack(&bytes, &beside)).unwrap_or_else(|| kalka_solid::write(&m)) };
    let file = format!("assets/models/{}.glb", name_of(&[&bytes]));
    Ok((Of::File(format!("../{file}")), Some((file, bytes)), Ready::new(&m), m.size().z > 1.3 * m.size().x))
}
/// What a new object does: what its file has it do.
fn by_itself(r: &Ready) -> Motion {
    if r.clips().is_empty() { Motion::Still } else { Motion::Clip(0) }
}
/// A new object as a layer: its HTML, how long its sides are, and its files.
pub(crate) fn layer(from: From, title: &str) -> Result<(String, f32, Vec<File>), &'static str> {
    let (of, file, mut ready, long) = bring(&from)?;
    let mut look = Look { motion: by_itself(&ready), ..Look::default() };
    if long {
        // What is long, a fish or a car, is first seen from its side.
        look.turn[1] += 90.0
    }
    let j = Job::new(kalka_doc::NONE, Solid { of, look }, (SIDE, SIDE), false);
    let png = j.draw(&mut ready).ok_or("This 3D file cannot be read")?;
    let (mut called, mut said) = (String::new(), String::new());
    escape_attr(&mut called, title);
    escape_attr(&mut said, &j.solid.write());
    let side = px_text(SIDE);
    let html = format!("<img {}=\"{called}\" {}=\"{said}\" src=\"../{}\" alt=\"{called}\" style=\"display: block; width: {side}; height: {side}; object-fit: contain\">", name::KALKA_NAME.text(), name::KALKA_SOLID.text(), j.name);
    Ok((html, SIDE, file.into_iter().chain([(j.name, png)]).collect()))
}

/// A picture to draw.
#[derive(Clone, Debug)]
pub struct Job {
    id: Id,
    solid: Solid,
    /// The file it goes to.
    name: String,
    w: usize,
    h: usize,
    quick: bool,
}
impl Job {
    fn new(id: Id, solid: Solid, (w, h): (f32, f32), quick: bool) -> Job {
        let (w, h) = if w >= 1.0 && h >= 1.0 { (w, h) } else { (SIDE, SIDE) };
        let k = SHARP.min(if quick { QUICK } else { MOST } / w.max(h));
        let (w, h) = (((w * k).round() as usize).max(1), ((h * k).round() as usize).max(1));
        let name = format!("assets/images/{}.png", name_of(&[still(&solid).write().as_bytes(), &w.to_le_bytes(), &h.to_le_bytes()]));
        Job { id, solid, name, w, h, quick }
    }
    /// The film of one that moves. Its name says what it shows, then its size.
    fn film(id: Id, solid: Solid, (w, h): (f32, f32)) -> Job {
        let (w, h) = if w >= 1.0 && h >= 1.0 { (w, h) } else { (SIDE, SIDE) };
        let long = ((w.max(h) * SHARP / STEP).ceil() * STEP).min(FILMED);
        let of = |v: f32| ((v / w.max(h) * long).round() as usize).max(1);
        let (w, h) = (of(w), of(h));
        let name = format!("assets/images/{}-{w}x{h}.webp", name_of(&[solid.write().as_bytes()]));
        Job { id, solid, name, w, h, quick: false }
    }
    /// Whether a film there is does as well as this one: of the same object, and neither much smaller nor cut.
    fn is_met_by(&self, file: &str) -> bool {
        let read = || {
            let (of, size) = file.strip_suffix(".webp")?.rsplit_once('-')?;
            let (w, h) = size.split_once('x')?;
            let (w, h): (f32, f32) = (w.parse().ok()?, h.parse().ok()?);
            let same = self.name.starts_with(of) && self.name[of.len()..].starts_with('-');
            Some(same && ((w / h) / (self.w as f32 / self.h as f32) - 1.0).abs() < 0.02 && self.w as f32 <= w * 1.25)
        };
        read().unwrap_or(false)
    }
    fn draw(&self, r: &mut Ready) -> Option<Vec<u8>> {
        let look = r.moment(&self.solid.look, 0.0);
        let p = r.draw(&look, self.w, self.h, &AtomicBool::new(false))?;
        let mut out = vec![];
        let how = if self.quick { png::CompressionType::Fast } else { png::CompressionType::Default };
        png::PngEncoder::new_with_quality(&mut out, how, png::FilterType::Adaptive).write_image(&p, self.w as u32, self.h as u32, image::ExtendedColorType::Rgba8).ok()?;
        Some(out)
    }
}
/// What the still picture of an object depends on.
fn still(s: &Solid) -> Solid {
    let motion = if s.look.motion == Motion::Turn { Motion::Still } else { s.look.motion };
    Solid { look: Look { motion, speed: 1.0, ..s.look.clone() }, ..s.clone() }
}
enum Ask {
    /// The names of the animations of a file.
    Clips(u64, String, Arc<Files>),
    Draw(u64, Job, Arc<Files>),
    Swap(u64, Vec<Id>, From),
    Shapes,
}
enum Made {
    Clips(String, Vec<String>),
    Drawn(u64, Job, Option<Vec<u8>>),
    Swap(u64, Vec<Id>, Result<(Of, Option<File>, Motion), &'static str>),
    Shapes(Vec<image::RgbaImage>),
}

fn work(done: Sender<Made>, wake: kalka_canvas::Wake) -> impl FnMut(Ask, &Receiver<Ask>) -> bool {
    // The last objects drawn, the latest at the end: a gesture asks for the same ones many times.
    let mut open: Vec<(u64, Of, Ready)> = vec![];
    const MOST_OPEN: usize = 6;
    fn at<T>(open: &mut Vec<(u64, Of, Ready)>, tab: u64, of: &Of, files: &Files, f: &mut dyn FnMut(&mut Ready) -> T) -> Option<T> {
        let i = open.iter().position(|o| (o.0, &o.1) == (tab, of));
        let mut r = match i {
            Some(i) => open.remove(i).2,
            None => ready(of, files)?,
        };
        let out = f(&mut r);
        open.push((tab, of.clone(), r));
        while open.len() > MOST_OPEN || open.len() > 1 && open.iter().map(|o| o.2.weight()).sum::<usize>() > 400 << 20 {
            open.remove(0);
        }
        Some(out)
    }
    move |first, jobs| {
        let mut next = vec![first];
        next.extend(jobs.try_iter());
        // Of what a gesture asks for an object, only the last matters.
        let late: Vec<bool> = (0..next.len()).map(|i| matches!(&next[i], Ask::Draw(_, j, _) if j.quick && next[i + 1..].iter().any(|n| matches!(n, Ask::Draw(_, o, _) if o.id == j.id)))).collect();
        for (a, late) in next.into_iter().zip(late) {
            let made = match a {
                Ask::Draw(..) if late => continue,
                Ask::Draw(tab, j, files) => {
                    let png = at(&mut open, tab, &j.solid.of, &files, &mut |r| j.draw(r)).flatten();
                    Made::Drawn(tab, j, png)
                }
                Ask::Clips(tab, f, files) => {
                    let names = at(&mut open, tab, &Of::File(f.clone()), &files, &mut |r| r.clips().iter().map(|c| c.name.clone()).collect());
                    Made::Clips(f, names.unwrap_or_default())
                }
                Ask::Swap(tab, ids, from) => Made::Swap(tab, ids, bring(&from).map(|(of, file, r, _)| (of, file, by_itself(&r)))),
                Ask::Shapes => Made::Shapes(shapes()),
            };
            if done.send(made).is_err() {
                return false;
            }
            wake()
        }
        true
    }
}
/// Films those that move, one after the other.
fn shoot(done: Sender<(u64, Job, Option<Vec<u8>>)>, wake: kalka_canvas::Wake) -> impl FnMut(Film, &Receiver<Film>) -> bool {
    move |f, _| {
        let tell = |v: f32| {
            f.done.store((v * 100.0) as u8, Relaxed);
            wake()
        };
        let made = || kalka_solid::film(&mut ready(&f.job.solid.of, &f.files)?, &f.job.solid.look, f.job.w, f.job.h, &f.stop, &tell);
        let made = if f.stop.load(Relaxed) { None } else { made() };
        let heard = done.send((f.tab, f.job, made)).is_ok();
        if heard {
            wake()
        }
        heard
    }
}
fn ready(of: &Of, files: &Files) -> Option<Ready> {
    Some(match of {
        Of::Shape(s) => Ready::new(&s.model()),
        Of::File(f) => Ready::new(&kalka_solid::read("a.glb", &files.read(f.trim_start_matches("../"))?, &|_| None).ok()?),
    })
}
/// The side of a shape on the sheet, in points, and in pixels.
const TILE: f32 = 72.0;
const TILE_DRAWN: usize = 168;
fn shapes() -> Vec<image::RgbaImage> {
    static ONCE: OnceLock<Vec<image::RgbaImage>> = OnceLock::new();
    ONCE.get_or_init(|| {
        let n = TILE_DRAWN;
        let one = |s: Shape| image::RgbaImage::from_raw(n as u32, n as u32, Ready::new(&s.model()).draw(&Look { finish: Finish::Clay, ..Look::default() }, n, n, &AtomicBool::new(false))?);
        Shape::ALL.into_iter().filter_map(one).collect()
    })
    .clone()
}

/// The same step as what asked for it, unless some were taken back: they stay to be done again.
pub(crate) fn in_the_last_step(d: &mut Doc, id: Id, src: &str) {
    let alone = d.can_redo() || !d.can_undo();
    let steps = d.steps();
    d.begin("Turn in 3D");
    d.set_attr(id, name::SRC, src);
    if !alone {
        d.reopen(steps - 1)
    }
    d.commit()
}

impl Kalka {
    fn solids(&mut self) -> &Sender<Ask> {
        let wake = self.wake.clone();
        &self
            .design
            .space
            .line
            .get_or_insert_with(|| {
                let (tell, jobs) = channel();
                let (done, got) = channel();
                kalka_here::line::each(kalka_here::thread::Builder::new(), jobs, move || work(done, wake)).ok();
                (tell, got)
            })
            .0
    }
    /// Has the objects a change turned drawn again. The step of undo ends with the last of them.
    pub(super) fn draw_solids(&mut self, all: Vec<Job>, held: bool) {
        if all.is_empty() && self.design.space.waiting.is_empty() && self.design.space.quick.is_empty() {
            return;
        }
        for j in &all {
            self.design.space.waiting.retain(|w| w.0 != j.id);
            if !held {
                self.design.space.waiting.push((j.id, j.name.clone()))
            }
        }
        let (files, tab) = (self.now().files.clone(), self.now().care.id);
        for j in all {
            self.solids().send(Ask::Draw(tab, j, files.clone())).ok();
        }
        if !held && self.design.space.waiting.is_empty() {
            self.forget_quick(None)
        }
    }
    pub(crate) fn swap_solid(&mut self, from: From) {
        self.pop = None;
        let (tab, ids) = (self.now().care.id, self.now().edit.picked().to_vec());
        self.solids().send(Ask::Swap(tab, ids, from)).ok();
    }
    /// The pictures of a gesture are for that gesture only.
    fn forget_quick(&mut self, id: Option<Id>) {
        let files = self.now().files.clone();
        let gone = |q: &(Id, String)| id.is_none_or(|i| i == q.0);
        for q in self.design.space.quick.extract_if(.., |q| gone(q)) {
            files.forget(&q.1)
        }
    }
    pub(crate) fn take_solids(&mut self) {
        let made: Vec<Made> = self.design.space.line.as_ref().map(|l| l.1.try_iter().collect()).unwrap_or_default();
        for m in made {
            match m {
                Made::Shapes(s) => self.design.space.drawn = Some(s),
                Made::Swap(_, _, Err(words)) => self.say_so(Tone::Wrong, t(words).into()),
                Made::Clips(f, names) => {
                    self.design.space.clips.insert(f, names);
                }
                Made::Swap(tab, ids, Ok((of, file, motion))) => {
                    // Something else was picked in between: it has no place any more.
                    if self.tabs.is_empty() || self.now().care.id != tab || self.now().edit.picked() != ids {
                        continue;
                    }
                    if let Some((name, bytes)) = file {
                        self.now().files.add(&name, &bytes)
                    }
                    self.redesign("Swap 3D object", false, |p| {
                        for id in p.ids() {
                            if let Some(s) = self::of(&p.e.doc, id) {
                                let motion = if motion == Motion::Still && s.look.motion == Motion::Turn { Motion::Turn } else { motion };
                                p.show(id, &Solid { of: of.clone(), look: Look { motion, ..s.look } })
                            }
                        }
                    })
                }
                Made::Drawn(tab, j, png) => self.show_solid(tab, j, png),
            }
        }
    }
    fn show_solid(&mut self, tab: u64, j: Job, png: Option<Vec<u8>>) {
        let held = self.design.space.held.is_some() || self.design.from.is_some();
        self.design.space.waiting.retain(|w| w.1 != j.name);
        let over = self.design.space.waiting.is_empty() && !held;
        let Some(at) = self.tabs.iter().position(|t| t.care.id == tab) else { return };
        let here = at == self.tab;
        let edit = &mut self.tabs[at].edit;
        let d = &mut edit.doc;
        let is_said = d.has(j.id) && of(d, j.id).as_ref() == Some(&j.solid);
        // A picture of a gesture that is over, or of what was taken back since.
        let wanted = if j.quick { here && held && d.has(j.id) } else { is_said };
        if let Some(png) = png.filter(|_| wanted) {
            self.tabs[at].files.add(&j.name, &png);
            let d = &mut self.tabs[at].edit.doc;
            let src = format!("../{}", j.name);
            if d.is_editing() {
                d.set_attr(j.id, name::SRC, &src);
                d.tend()
            } else if !j.quick {
                in_the_last_step(d, j.id, &src)
            }
            if here {
                self.forget_quick(Some(j.id));
                if j.quick {
                    self.design.space.quick.push((j.id, j.name))
                }
            }
        }
        let d = &mut self.tabs[at].edit.doc;
        if over && here && d.is_editing() {
            d.commit()
        }
    }
    /// Before each frame: the shapes go to the card, and an object that was resized is drawn at its new size.
    pub(crate) fn follow_space(&mut self, gpu: &mut Gpu) {
        if let Some(all) = self.design.space.drawn.take() {
            self.design.space.shapes = all.iter().filter_map(|i| gpu.add(i.width(), i.height(), i)).collect()
        }
        if self.design.space.turning.is_some() && (self.tabs.is_empty() || !is_on(self) || !can(self)) {
            self.design.space.turning = None
        }
        self.fit_solid();
        self.know_clips();
        self.film_solids()
    }
    fn fit_solid(&mut self) {
        let Some(tab) = self.tabs.get(self.tab) else { return };
        let (e, [id]) = (&tab.edit, tab.edit.picked()) else { return };
        let id = *id;
        if e.is_busy() || e.doc.is_editing() || !self.design.space.waiting.is_empty() || self.design.space.held.is_some() {
            return;
        }
        let (Some(Some(s)), Some(w), Some(h)) = (self.design.reader.seen.as_ref().map(|s| s.solid.clone().flatten()), self.design.reader.seen.as_ref().and_then(|s| s.w), self.design.reader.seen.as_ref().and_then(|s| s.h)) else { return };
        let j = Job::new(id, s, (w, h), false);
        // Only one of our own pictures, whose size tells how it was drawn.
        let src = e.doc.attr(id, name::SRC).trim_start_matches("../").to_string();
        // A film is made at the size it needs.
        if src == j.name || src.ends_with(".webp") || self.design.space.fitted.as_ref() == Some(&(id, j.name.clone())) {
            return;
        }
        self.design.space.fitted = Some((id, j.name.clone()));
        let Some((pw, ph)) = tab.files.read(&src).and_then(|b| super::pictures::size_of(&b)) else { return self.draw_solids(vec![j], false) };
        let (pw, ph) = (pw as f32, ph as f32);
        let (w, h) = (j.w as f32, j.h as f32);
        // One a little larger or smaller does as well.
        if (pw / ph / (w / h) - 1.0).abs() > 0.02 || w > pw * 1.25 || w < pw * 0.4 {
            self.draw_solids(vec![j], false)
        }
    }
}

/// The most layers in hand that are looked at for a film.
const LOOKED: usize = 24;
impl Kalka {
    /// Asks which animations the file of the object in hand has.
    fn know_clips(&mut self) {
        let Some(Some(Solid { of: Of::File(f), .. })) = self.design.reader.seen.as_ref().and_then(|s| s.solid.as_ref()) else { return };
        if self.tabs.is_empty() || self.design.space.clips.contains_key(f) {
            return;
        }
        let (f, tab, files) = (f.clone(), self.now().care.id, self.now().files.clone());
        self.design.space.clips.insert(f.clone(), vec![]);
        self.solids().send(Ask::Clips(tab, f, files)).ok();
    }
    /// Has the objects in hand that move by themselves filmed, once nobody turns them any more, and puts the films
    /// that came in their places.
    fn film_solids(&mut self) {
        let came: Vec<_> = self.design.space.films.as_ref().map(|f| f.1.try_iter().collect()).unwrap_or_default();
        for (tab, j, film) in came {
            match film {
                Some(f) => self.design.space.filmed.push((tab, j, f)),
                // Not asked for again.
                None => self.design.space.filming.iter().filter(|r| r.name == j.name).for_each(|r| r.done.store(FAILED, Relaxed)),
            }
        }
        for (tab, j, film) in std::mem::take(&mut self.design.space.filmed) {
            let Some(t) = self.tabs.iter_mut().find(|t| t.care.id == tab) else { continue };
            if t.edit.doc.is_editing() {
                self.design.space.filmed.push((tab, j, film));
                continue;
            }
            self.design.space.filming.retain(|r| (r.id, &r.name) != (j.id, &j.name));
            let d = &mut t.edit.doc;
            if d.has(j.id) && of(d, j.id).as_ref() == Some(&j.solid) {
                t.files.add(&j.name, &film);
                in_the_last_step(d, j.id, &format!("../{}", j.name))
            }
        }
        let Some(tab) = self.tabs.get(self.tab) else { return };
        let (e, space) = (&tab.edit, &self.design.space);
        // A film added to steps taken back would lose those that can be done again.
        if e.is_busy() || e.doc.is_editing() || e.doc.can_redo() || !space.waiting.is_empty() || space.held.is_some() || self.design.from.is_some() {
            return;
        }
        let Some(canvas) = &tab.canvas else { return };
        let mut all = vec![];
        for id in e.picked().iter().take(LOOKED) {
            let Some(s) = of(&e.doc, *id).filter(|s| s.look.motion != Motion::Still) else { continue };
            let Some(r) = canvas.frame_of(&e.doc, *id).map(|f| f.r) else { continue };
            let j = Job::film(*id, s, (r.w, r.h));
            if !j.is_met_by(e.doc.attr(*id, name::SRC).trim_start_matches("../")) && !space.filming.iter().any(|f| (f.id, &f.name) == (*id, &j.name)) {
                all.push(j)
            }
        }
        if all.is_empty() {
            return;
        }
        let (tab, files, wake) = (tab.care.id, tab.files.clone(), self.wake.clone());
        for j in all {
            let space = &mut self.design.space;
            // What it was a moment ago no longer matters.
            space.filming.iter().filter(|r| r.id == j.id).for_each(|r| r.stop.store(true, Relaxed));
            space.filming.retain(|r| r.id != j.id);
            if files.has(&j.name) {
                in_the_last_step(&mut self.tabs[self.tab].edit.doc, j.id, &format!("../{}", j.name));
                continue;
            }
            let (stop, done) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicU8::new(0)));
            space.filming.push(Reel { id: j.id, name: j.name.clone(), stop: stop.clone(), done: done.clone() });
            let wake = wake.clone();
            let line = space.films.get_or_insert_with(|| {
                let (tell, jobs) = channel();
                let (made, got) = channel();
                kalka_here::line::each(kalka_here::thread::Builder::new(), jobs, move || shoot(made, wake)).ok();
                (tell, got)
            });
            line.0.send(Film { tab, job: j, files: files.clone(), stop, done }).ok();
        }
    }
    /// How much of the film of the object in hand is made, while it is.
    fn filmed(&self) -> Option<f32> {
        let [id] = self.now().edit.picked() else { return None };
        let r = self.design.space.filming.iter().find(|r| r.id == *id)?;
        Some(r.done.load(Relaxed)).filter(|d| *d != FAILED).map(|d| f32::from(d) / 100.0)
    }
}
const FAILED: u8 = u8::MAX;

// ---- in the panel

fn msg(m: Msg) -> crate::Msg {
    super::bits::msg(super::Msg::Space(m))
}
fn hand(ui: &mut U, c: Cards) {
    if can(c.k) {
        mode(ui, Icon::Orbit, "Turn on the canvas", is_on(c.k), msg(Msg::Hand))
    }
}
/// The section of an object.
pub fn object(ui: &mut U, c: Cards) {
    let Some(Some(o)) = c.s.solid.as_ref().filter(|_| !c.style) else { return };
    ui.col("solid", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "3D object", |ui| {
            small(ui, Icon::Refresh, "Swap 3D object", false, msg(Msg::Sheet));
            hand(ui, c)
        });
        let l = &o.look;
        around(ui, c, l.turn, true, [(Part::X, "X", "°"), (Part::Y, "Y", "°"), (Part::Z, "Z", "°"), (Part::Lens, "", "°")]);
        let colored = c.s.paint(Spot::new(List::Solid, 0));
        beside(ui, "Material", |ui| choice(ui, c, t(l.finish.label()), Pop::Finish, || one_of(&Finish::ALL, Some(l.finish), Finish::label, Do::Finish)));
        beside(ui, "Color", |ui| match &colored {
            Some(f) => {
                let x = Spot::new(List::Solid, 0);
                if c.is_open(Pop::Paint(x)) {
                    super::picker::view(ui, c, x, f)
                }
                paints::plate(ui, c, x, f);
                ends(ui, 1, |ui| small(ui, Icon::Minus, "Own colors", false, act(Do::OwnColors)))
            }
            None => {
                ui.row("own", bx().fill_w().h(28.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                    ui.text(t("Own colors"), txt(13.0).color(INK_LABEL).fill());
                    ui.icon(Icon::Plus, 14.0, INK_FAINT);
                })
                .on_click(msg(Msg::Tint));
            }
        });
        beside(ui, "Lighting", |ui| {
            ui.row("two", bx().fill_w().gap(6.0), |ui| {
                named(ui, "Around", |ui| number(ui, c, Prop::Space(Part::Around), look("↔", "°")));
                named(ui, "Height", |ui| number(ui, c, Prop::Space(Part::Above), look("↕", "°")))
            });
        });
        beside(ui, "Shadow", |ui| number(ui, c, Prop::Space(Part::Shadow), look("", "%")));
        beside(ui, "Animation", |ui| motion(ui, c, o))
    });
}
/// What it does by itself, how fast, and how far the making of it is.
fn motion(ui: &mut U, c: Cards, o: &Solid) {
    let l = &o.look;
    let names = if let Of::File(f) = &o.of { c.k.design.space.clips.get(f).map_or(&[][..], Vec::as_slice) } else { &[] };
    let name = |i: usize| match names.get(i).map(|n| n.trim()) {
        Some(n) if !n.is_empty() => n.to_string(),
        _ if names.len() < 2 => t("Animation").into(),
        _ => format!("{} {}", t("Animation"), i + 1),
    };
    let shown = match l.motion {
        Motion::Still => t("None").into(),
        Motion::Turn => t("Spins").into(),
        Motion::Clip(i) => name(i),
    };
    let done = c.k.filmed();
    ui.stack("motion", bx().fill_w().h(28.0), |ui| {
        ui.row("two", bx().fill_w().gap(6.0), |ui| {
            choice(ui, c, &shown, Pop::Motion, || {
                let one = |m: Motion, words: String| Item::new(words, act(Do::Motion(m))).on(m == l.motion);
                let own = (0..names.len()).map(|i| one(Motion::Clip(i), name(i)));
                [one(Motion::Still, t("None").into())].into_iter().chain(own).chain([one(Motion::Turn, t("Spins").into())]).collect()
            });
            if l.motion != Motion::Still {
                ui.row("speed", bx().w(64.0), |ui| named(ui, "Speed", |ui| number(ui, c, Prop::Space(Part::Speed), look("", "%"))));
            }
        });
        if let Some(d) = done {
            ui.paint("made", bx().fill_w().h(28.0), move |p, r| p.round(Rect::new(r.x + 6.0, r.bottom() - 2.0, (r.w - 12.0) * d.max(0.04), 2.0), 1.0, ACCENT));
        }
    });
}
fn look(label: &'static str, unit: &'static str) -> kalka_ui::Look {
    kalka_ui::Look { label, unit, ..kalka_ui::Look::default() }
}
/// Whether these are layers a page can tilt.
fn tilts(c: Cards) -> bool {
    !c.style && c.s.tilts == Some(true) && matches!(c.s.solid, Some(None))
}
fn is_tilted(c: Cards) -> bool {
    tilts(c) && c.s.tilt.as_ref().is_none_or(|t| !t.is_flat())
}
/// Beside the name of the position: what tilts a layer out of the page, and lays it flat again.
pub fn buttons(ui: &mut U, c: Cards) {
    if tilts(c) && can(c.k) {
        mode(ui, Icon::Orbit, "Tilt in 3D", is_on(c.k), msg(Msg::Hand))
    }
    if is_tilted(c) {
        small(ui, Icon::Minus, "Lay flat", false, act(Do::Flat))
    }
}
/// How a tilted layer stands.
pub fn angles(ui: &mut U, c: Cards) {
    if is_tilted(c) {
        let now = c.s.tilt.clone().unwrap_or_default();
        around(ui, c, [now.x, now.y, 0.0], false, [(Part::X, "X", "°"), (Part::Y, "Y", "°"), (Part::Lens, "", ""), (Part::Lift, "Z", "")])
    }
}
/// How it stands, to be turned by hand, beside its numbers.
fn around(ui: &mut U, c: Cards, turn: [f32; 3], cube: bool, all: [(Part, &'static str, &'static str); 4]) {
    let shape = match (c.s.w, c.s.h) {
        (Some(w), Some(h)) if w > 0.0 && h > 0.0 => (w / w.max(h), h / w.max(h)),
        _ => (1.0, 0.7),
    };
    ui.row("around", bx().fill_w().gap(6.0), |ui| {
        ui.paint("pad", bx().size(78.0, 62.0), move |p, r| stands(p, r, turn, if cube { None } else { Some(shape) }))
            .on_drag(|p| matches!(p.act, Act::Down | Act::Drag | Act::Up).then_some(msg(Msg::Pad(p))))
            .cursor(Cursor::Grab)
            .tip(t("Drag to turn"), "");
        ui.col("numbers", bx().fill_w().gap(6.0), |ui| {
            for (i, two) in all.chunks(2).enumerate() {
                line(ui, i, |ui| {
                    for (part, label, unit) in two {
                        let tip = match part {
                            Part::X => "Tilt up and down",
                            Part::Y => "Turn left and right",
                            Part::Z => "Roll",
                            Part::Lens => "Perspective",
                            _ => "Distance from the page",
                        };
                        let l = look(label, unit);
                        let l = if *part == Part::Lens { kalka_ui::Look { icon: Some(Icon::Eye), ..l } } else { l };
                        named(ui, tip, |ui| number(ui, c, Prop::Space(*part), l))
                    }
                })
            }
        });
    });
}
/// A sheet of these sides, or a cube, turned as what is selected.
fn stands(p: &mut Painter, r: Rect, turn: [f32; 3], sheet: Option<(f32, f32)>) {
    p.round(r, 6.0, FIELD);
    let m = kalka_solid::M4::turned(turn);
    let (mid, k) = (r.center(), if sheet.is_some() { 25.0 } else { 14.5 });
    let at = |x: f32, y: f32, z: f32| {
        let q = m.on(kalka_solid::v3(x, y, z));
        let near = 3.6 / (3.6 - q.z * 0.8);
        ((mid.0 + q.x * k * near, mid.1 - q.y * k * near), q.z)
    };
    let mut edge = |a: ((f32, f32), f32), b: ((f32, f32), f32), ink: Ink| p.line(a.0, b.0, 1.5, ink);
    let round = [(-1.0, 1.0), (1.0, 1.0), (1.0, -1.0), (-1.0, -1.0)];
    if let Some((w, h)) = sheet {
        let c = round.map(|(x, y)| at(x * w, y * h, 0.0));
        for i in 0..4 {
            edge(c[i], c[(i + 1) % 4], INK_MUTED)
        }
        // Its top, to tell its front from its back.
        edge(c[0], c[1], ACCENT);
        return;
    }
    let faces = [([0, 1, 2, 3], (0.0, 0.0, 1.0)), ([5, 4, 7, 6], (0.0, 0.0, -1.0)), ([4, 0, 3, 7], (-1.0, 0.0, 0.0)), ([1, 5, 6, 2], (1.0, 0.0, 0.0)), ([4, 5, 1, 0], (0.0, 1.0, 0.0)), ([3, 2, 6, 7], (0.0, -1.0, 0.0))];
    let c: Vec<_> = [1.0, -1.0].into_iter().flat_map(|z| round.map(|(x, y)| at(x, y, z))).collect();
    // What is behind first, then what faces us over it, its front in blue.
    for front in [false, true] {
        for (i, (f, n)) in faces.iter().enumerate() {
            let faces = m.on(kalka_solid::v3(n.0, n.1, n.2)).z > 0.15;
            if faces == front {
                for j in 0..4 {
                    edge(c[f[j]], c[f[(j + 1) % 4]], if !front { INK_FAINT.fade(0.35) } else if i == 0 { ACCENT } else { INK_MUTED })
                }
            }
        }
    }
}

/// The shapes one starts from, and the way to one's own objects.
pub fn sheet<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, swaps: bool) {
    const GAP: f32 = 8.0;
    let wide = 4.0 * TILE + 3.0 * GAP + 24.0;
    let name = if swaps { "Swap 3D object" } else { "3D object" };
    spot::view(k, ui, t(name), (wide, 36.0 + 2.0 * TILE + GAP + 10.0 + 30.0 + 16.0), CLOSE, Some(CLOSE), |ui| {
        ui.col("shapes", bx().fill_w().gap(GAP), |ui| {
            for (i, four) in Shape::ALL.chunks(4).enumerate() {
                ui.row(i, bx().fill_w().gap(GAP), |ui| {
                    for s in four {
                        let shown = k.design.space.shapes.get(*s as usize).copied();
                        ui.stack(s.name(), bx().size(TILE, TILE).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                            let hot = ui.hot();
                            ui.paint("p", bx().size(TILE, TILE), move |p, r| {
                                if let Some(i) = shown {
                                    p.scene.image(r.grown(if hot { -7.0 } else { -10.0 }), i, 0.0, 1.0)
                                }
                            });
                        })
                        .tip(t(s.label()), "")
                        .on_click(msg(Msg::Place(*s, swaps)));
                    }
                });
            }
        });
        ui.row("import", bx().fill_w().h(30.0).center().gap(8.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.icon(Icon::FileImport, 14.0, INK_MUTED);
            ui.text(t("Import a file…"), txt(13.0).medium().color(INK_LABEL));
        })
        .tip("GLB, glTF, OBJ, STL", "")
        .on_click(msg(Msg::Import(swaps)));
    })
}
