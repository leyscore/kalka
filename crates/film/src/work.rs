// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The threads that paint. Each opens the frames it needs for itself, so that one large frame is painted
//! on several cores at once.
use kalka_here::BROWSER;
use kalka_here::line::Turn;
use crate::pose::{Cuts, Laid, Put, turned};
use crate::turn;
use kalka_canvas::{BASE, Letters, Load, Wake, letters_of};
use kalka_doc::Id;
use kalka_gfx::Rect;
use std::collections::{HashMap, VecDeque};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex};

/// A frame as the engine reads it.
#[derive(Debug)]
pub(crate) struct Source {
    pub frame: Id,
    pub rev: u64,
    pub html: String,
    pub size: (f32, f32),
    /// What it is drawn as if, under the pointer.
    pub on: Vec<(Id, String)>,
    /// Those that keys move: the engine is not to leave them where their CSS ends.
    pub still: Vec<Id>,
    /// The texts whose pieces move in turn.
    pub cuts: Cuts,
}

/// A layer as it looks for a part of its animation: what the graphics card cannot do to a picture.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub(crate) enum Look {
    Plain,
    Bright,
    /// Tenths of a pixel.
    Blur(u16),
    /// As its keys have it painted at so many milliseconds: `Cut::css` says how.
    At(u32),
    /// Turned and sized by the engine, once it stays that way: `Cut::css` says how.
    Rest,
}
impl Look {
    fn css(self) -> String {
        match self {
            Look::Plain | Look::At(_) | Look::Rest => String::new(),
            Look::Bright => ";filter:brightness(1.08)!important".into(),
            Look::Blur(n) => format!(";filter:blur({}px)!important", f32::from(n) / 10.0),
        }
    }
}

/// What a picture shows of a frame.
#[derive(Clone, PartialEq, Eq, Hash, Debug)]
pub(crate) struct Cut {
    /// The layers painted, one over the other: one, or all that a scrolling layer holds.
    pub show: Vec<Id>,
    pub without: Vec<Id>,
    pub hollow: Vec<Id>,
    pub look: Look,
    pub css: String,
    /// For `Look::Rest`.
    pub rest: Option<Rest>,
}

/// How a layer is turned and sized where it stays, as bits.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub(crate) struct Rest {
    turn: u32,
    sx: u32,
    sy: u32,
}
impl Rest {
    pub fn of(p: &Put) -> Rest {
        Rest { turn: p.turn.to_bits(), sx: p.sx.to_bits(), sy: p.sy.to_bits() }
    }
    fn get(self) -> (f32, f32, f32) {
        (f32::from_bits(self.turn), f32::from_bits(self.sx), f32::from_bits(self.sy))
    }
    pub fn css(self) -> String {
        let (turn, sx, sy) = self.get();
        format!(";rotate:{turn}rad!important;scale:{sx} {sy}!important")
    }
}

/// A picture: of a frame's version, a cut of it, at a scale.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub(crate) struct Key {
    pub frame: Id,
    pub rev: u64,
    pub cut: u64,
    /// Bits of the physical pixels in a pixel of the frame.
    pub scale: u32,
}
impl Key {
    pub fn scale(&self) -> f32 {
        f32::from_bits(self.scale)
    }
}

#[derive(Clone)]
pub(crate) enum Job {
    Lay(Arc<Source>),
    /// Finds the letters of a layer that is typed in.
    Read(Arc<Source>, Id),
    /// What a picture covers, and the picture itself when it is small.
    Sheet(Arc<Source>, Key, Arc<Cut>),
    Tile(Arc<Source>, Key, Arc<Cut>, (i32, i32), [i32; 4]),
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Name {
    Lay(Id, u64),
    Read(Id, u64, Id),
    Sheet(Key),
    Tile(Key, (i32, i32)),
}
impl Job {
    pub fn name(&self) -> Name {
        match self {
            Job::Lay(s) => Name::Lay(s.frame, s.rev),
            Job::Read(s, layer) => Name::Read(s.frame, s.rev, *layer),
            Job::Sheet(_, k, _) => Name::Sheet(*k),
            Job::Tile(_, k, _, at, _) => Name::Tile(*k, *at),
        }
    }
    fn source(&self) -> &Arc<Source> {
        match self {
            Job::Lay(s) | Job::Read(s, _) | Job::Sheet(s, ..) | Job::Tile(s, ..) => s,
        }
    }
}

/// `None` when nothing is in it.
pub(crate) type Pixels = Option<Vec<u8>>;
pub(crate) enum Done {
    Laid(Vec<Laid>),
    Letters(Vec<Letters>),
    /// `off` is how far from the corner of the frame one at rest is painted, beyond its turn and its size.
    Sheet { ink: [i32; 4], whole: Option<Pixels>, off: (f32, f32) },
    Tile { size: (i32, i32), pixels: Pixels },
    /// The engine failed on it.
    Failed,
}

#[derive(Default)]
struct Queue {
    jobs: VecDeque<Job>,
    /// Begun, their answer not read by the window yet.
    begun: Vec<Name>,
    stop: bool,
}
type Line = Arc<(Mutex<Queue>, Condvar)>;

pub(crate) struct Workers {
    line: Line,
    pub done: Receiver<(Name, Done)>,
}
impl Workers {
    pub fn new(load: Load, wake: Wake) -> Workers {
        kalka_canvas::app_fonts();
        // The canvas has its own, idle while a prototype plays.
        let n = kalka_here::thread::available_parallelism().map_or(2, |n| n.get().saturating_sub(1).clamp(1, 4));
        let (tell, done) = channel();
        let line = Line::default();
        for i in 0..n {
            let (l, tell, load, wake) = (line.clone(), tell.clone(), load.clone(), wake.clone());
            kalka_here::line::turns(kalka_here::thread::Builder::new().name(format!("film {i}")).stack_size(moteur::STACK), move || run(l, tell, load, wake)).expect("a thread starts");
        }
        Workers { line, done }
    }
    /// Replaces everything that is not begun. What is wanted most comes first.
    pub fn give(&self, mut jobs: VecDeque<Job>) {
        let mut q = self.line.0.lock().expect("a worker does not panic with the queue");
        jobs.retain(|j| !q.begun.contains(&j.name()));
        q.jobs = jobs;
        if !q.jobs.is_empty() {
            self.line.1.notify_all()
        }
    }
    /// The window has read the answer to a job.
    pub fn read(&self, n: Name) {
        if let Ok(mut q) = self.line.0.lock() {
            q.begun.retain(|b| *b != n)
        }
    }
}
impl Drop for Workers {
    fn drop(&mut self) {
        if let Ok(mut q) = self.line.0.lock() {
            q.stop = true
        }
        self.line.1.notify_all()
    }
}

/// The pages a worker keeps open.
const OPEN: usize = 5;
/// The largest side of a picture painted at once.
pub(crate) const SMALL: i32 = 1024;

fn run(line: Line, tell: Sender<(Name, Done)>, load: Load, wake: Wake) -> impl FnMut() -> Turn {
    let engine = moteur::Engine::with(move |url| {
        let file = url.strip_prefix(BASE)?;
        load(file.split(['?', '#']).next()?)
    });
    // The last used at the end.
    let mut open: Vec<Open> = vec![];
    let mut since = 0;
    move || {
        let job = {
            let mut q = line.0.lock().expect("the window does not panic with the queue");
            loop {
                if q.stop {
                    return Turn::Over;
                }
                match q.jobs.pop_front() {
                    Some(j) => {
                        q.begun.push(j.name());
                        break j;
                    }
                    None if BROWSER => return Turn::Idle,
                    None => q = line.1.wait(q).expect("the window does not panic with the queue"),
                }
            }
        };
        let s = job.source();
        let was = open.iter().position(|o| o.frame == s.frame && o.rev == s.rev).map(|i| open.remove(i));
        let made = catch_unwind(AssertUnwindSafe(|| {
            let mut page = was.unwrap_or_else(|| Open::new(&engine, s));
            let done = page.answer(&job);
            (page, done)
        }));
        let done = match made {
            Ok((page, done)) => {
                // The version before is still there while one turns into the other.
                open.retain(|o| o.frame != page.frame || o.rev + 1 == page.rev);
                open.push(page);
                if open.len() > OPEN {
                    open.remove(0);
                }
                done
            }
            Err(_) => Done::Failed,
        };
        since += 1;
        if since > 2000 {
            engine.sweep();
            since = 0
        }
        if tell.send((job.name(), done)).is_err() {
            return Turn::Over;
        }
        wake();
        Turn::Did
    }
}

/// What a page has beside the document, to take layers out of a picture.
const CSS: &str = "<style>[data-off],[data-hollow]>*{opacity:0!important}[data-hollow]{color:transparent!important}</style>";

struct Open {
    frame: Id,
    rev: u64,
    page: moteur::Page,
    nodes: HashMap<Id, moteur::Node>,
    /// What is hidden now, with its attribute.
    off: Vec<(moteur::Node, &'static str)>,
    /// The layer that has another look, and its own style.
    look: Option<(moteur::Node, Look, String, String)>,
}
impl Open {
    fn new(e: &moteur::Engine, s: &Source) -> Open {
        // From the start: the engine leaves a layer where an animation had put it, were it taken off later.
        let still: Vec<String> = s.still.iter().map(|i| format!("[data-n=\"{i}\"]")).collect();
        let still = if still.is_empty() { String::new() } else { still.join(",") + "{animation:none!important}" };
        let html = s.html.replacen("</head>", &format!("{CSS}<style>{}{still}</style></head>", turn::rules()), 1);
        let html = turn::named_page(&html);
        let page = moteur::Page::open(e, &html, &format!("{BASE}pages/film.html"), s.size.0, s.size.1);
        let mut nodes = HashMap::new();
        for n in page.query_all("[data-n]") {
            if let Some(id) = page.attr(n, "data-n").and_then(|v| v.parse().ok()) {
                nodes.insert(id, n);
            }
        }
        Open { frame: s.frame, rev: s.rev, page, nodes, off: vec![], look: None }
    }
    fn answer(&mut self, j: &Job) -> Done {
        match j {
            Job::Lay(_) => Done::Laid(self.lay()),
            Job::Read(_, layer) => Done::Letters(letters_of(&self.page, *layer)),
            Job::Sheet(_, k, c) => {
                let off = match c.rest {
                    Some(rest) => match self.off_of(c, rest) {
                        Some(off) => off,
                        None => return Done::Failed,
                    },
                    None => (0.0, 0.0),
                };
                self.dress(c);
                let ink = self.ink(c, k.scale());
                let small = ink[2] <= SMALL && ink[3] <= SMALL;
                Done::Sheet { ink, whole: small.then(|| self.paint(c, k.scale(), ink)), off }
            }
            Job::Tile(_, k, c, _, r) => {
                self.dress(c);
                Done::Tile { size: (r[2], r[3]), pixels: self.paint(c, k.scale(), *r) }
            }
        }
    }
    fn lay(&self) -> Vec<Laid> {
        let of: HashMap<moteur::Node, Id> = self.nodes.iter().map(|(i, n)| (*n, *i)).collect();
        let mut at: HashMap<Id, usize> = HashMap::new();
        let mut out: Vec<Laid> = vec![];
        for (order, b) in self.page.boxes().enumerate() {
            let Some(id) = of.get(&b.node).filter(|_| matches!(b.kind, moteur::Kind::Element)) else { continue };
            let r = upright(b.rect, &b.matrix);
            if let Some(i) = at.get(id) {
                out[*i].rect = out[*i].rect.around(&r);
                continue;
            }
            let s = self.page.styles(b.node, &["overflow-x", "overflow-y", "border-top-left-radius", "opacity", "transform-origin"]);
            let turn = turn::read(&self.page.styles(b.node, &turn::NAMES));
            let word = |i: usize| s.get(i).and_then(|v| v.as_deref()).unwrap_or("");
            let clips = [0, 1].iter().any(|i| !matches!(word(*i), "" | "visible"));
            let radius = word(2).split(' ').next().and_then(|v| v.trim_end_matches("px").parse().ok()).unwrap_or(0.0);
            let mut hinge = word(4).split(' ').map(|v| v.trim_end_matches("px").parse::<f32>().unwrap_or(0.0));
            let hinge = match (hinge.next(), hinge.next()) {
                (Some(x), Some(y)) => (x - b.rect[2] / 2.0, y - b.rect[3] / 2.0),
                _ => (0.0, 0.0),
            };
            // As it lies: a layer may be turned already.
            let hinge = (b.matrix[0] * hinge.0 + b.matrix[1] * hinge.1, b.matrix[3] * hinge.0 + b.matrix[4] * hinge.1);
            at.insert(*id, out.len());
            out.push(Laid { id: *id, rect: r, order: order as u32, clips, radius, opacity: word(3).parse().unwrap_or(1.0), hinge, turn })
        }
        out
    }
    /// Where the engine puts a layer it turns and sizes itself, from where the graphics card does: they do not turn it
    /// around the same point. `None` when it is not turned the same, by a page that has its own say.
    fn off_of(&mut self, c: &Cut, rest: Rest) -> Option<(f32, f32)> {
        let node = *self.nodes.get(c.show.first()?)?;
        let of = |o: &Open| o.page.boxes().find(|b| b.node == node && matches!(b.kind, moteur::Kind::Element)).map(|b| b.matrix);
        self.dress(&Cut { look: Look::Plain, css: String::new(), rest: None, ..c.clone() });
        let plain = of(self)?;
        self.dress(c);
        let own = of(self)?;
        let (turn, sx, sy) = rest.get();
        let through = |i: usize| turned((plain[i] * sx, plain[i + 3] * sy), turn);
        let same = [0, 1].iter().all(|i| {
            let (x, y) = through(*i);
            (x - own[*i]).abs() < 1e-3 && (y - own[*i + 3]).abs() < 1e-3
        });
        let flat = [plain, own].iter().all(|m| m[6] == 0.0 && m[7] == 0.0);
        let (x, y) = through(2);
        (same && flat).then_some((own[2] - x, own[5] - y))
    }
    /// Hides what the picture does not show, and shows what the last one hid.
    fn dress(&mut self, c: &Cut) {
        let mut off: Vec<(moteur::Node, &'static str)> = vec![];
        for (list, attr) in [(&c.without, "data-off"), (&c.hollow, "data-hollow")] {
            off.extend(list.iter().filter_map(|i| self.nodes.get(i)).map(|n| (*n, attr)))
        }
        let look = c.show.first().and_then(|i| self.nodes.get(i)).copied().filter(|_| c.look != Look::Plain);
        let same = off == self.off && look.map(|n| (n, c.look, &c.css)) == self.look.as_ref().map(|l| (l.0, l.1, &l.2));
        if same {
            return;
        }
        for (n, a) in &self.off {
            if !off.contains(&(*n, *a)) {
                self.page.remove_attr(*n, a)
            }
        }
        for (n, a) in &off {
            if !self.off.contains(&(*n, *a)) {
                self.page.set_attr(*n, a, "")
            }
        }
        self.off = off;
        if let Some((n, _, _, own)) = self.look.take() {
            self.page.set_attr(n, "style", &own)
        }
        if let Some(n) = look {
            let own = self.page.attr(n, "style").unwrap_or("").to_string();
            self.page.set_attr(n, "style", &format!("{own}{}{}", c.look.css(), c.css));
            self.look = Some((n, c.look, c.css.clone(), own))
        }
        self.page.update();
    }
    fn shown<'a>(&'a self, c: &'a Cut) -> impl Iterator<Item = (moteur::Node, Rect)> + 'a {
        let all = c.show.iter().filter_map(|i| self.nodes.get(i).copied());
        all.map(|n| (n, self.page.ink_of(n))).filter(|(_, i)| i[2] > 0.0 && i[3] > 0.0).map(|(n, i)| (n, Rect::new(i[0], i[1], i[2], i[3]).grown(1.0)))
    }
    /// What it covers, in physical pixels.
    fn ink(&self, c: &Cut, scale: f32) -> [i32; 4] {
        let Some(r) = self.shown(c).map(|s| s.1).reduce(|a, b| a.around(&b)) else { return [0; 4] };
        let (x, y) = ((r.x * scale).floor(), (r.y * scale).floor());
        [x as i32, y as i32, ((r.right() * scale).ceil() - x) as i32, ((r.bottom() * scale).ceil() - y) as i32]
    }
    fn paint(&self, c: &Cut, scale: f32, [x, y, w, h]: [i32; 4]) -> Pixels {
        if w <= 0 || h <= 0 {
            return None;
        }
        let here = Rect::new(x as f32, y as f32, w as f32, h as f32).scaled(1.0 / scale);
        let mut out: Pixels = None;
        for (n, _) in self.shown(c).filter(|(_, r)| r.touches(&here)) {
            let mut px = vec![0u8; (w * h * 4) as usize];
            self.page.paint_node(n, x, y, w as u32, h as u32, scale, &mut px);
            match &mut out {
                None => out = Some(px),
                Some(under) => over(under, &px),
            }
        }
        out.filter(|p| p.iter().any(|b| *b != 0))
    }
}
/// Puts a picture over another of the same size, both multiplied by their opacity.
fn over(under: &mut [u8], top: &[u8]) {
    for (u, t) in under.chunks_exact_mut(4).zip(top.chunks_exact(4)) {
        match t[3] {
            0 => {}
            255 => u.copy_from_slice(t),
            a => {
                let left = 255 - u32::from(a);
                for (u, t) in u.iter_mut().zip(t) {
                    *u = (u32::from(*t) + (u32::from(*u) * left + 127) / 255).min(255) as u8
                }
            }
        }
    }
}

/// What a rectangle covers once its matrix is applied.
pub(crate) fn upright(r: [f32; 4], m: &[f32; 9]) -> Rect {
    let of = |x: f32, y: f32| {
        let w = m[6] * x + m[7] * y + m[8];
        let w = if w.abs() < 1e-6 { 1.0 } else { w };
        ((m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w)
    };
    let one = |a, b| Rect::between(a, b);
    let (x, y, right, low) = (r[0], r[1], r[0] + r[2], r[1] + r[3]);
    one(of(x, y), of(right, low)).around(&one(of(right, y), of(x, low)))
}
