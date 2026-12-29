// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The threads that hold the engine: one for each core but one. An artboard always goes to the same.
use crate::ground::{Hole, settle};
use crate::page::{BASE, LAYER};
use kalka_doc::{Id, Word, WordTree, read_words};
use kalka_gfx::{Face, Rect};
use kalka_here::BROWSER;
use kalka_here::line::Turn;
use kalka_vector::{Join, Loop, Matrix, Path, Pen, Seg, Shape, join, outline, pt};
use std::collections::{HashMap, VecDeque};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex};

/// Gives the bytes of a file of the document, by its path in the folder. Called on the workers.
pub type Load = Arc<dyn Fn(&str) -> Option<Data> + Send + Sync>;
pub use moteur::Data;
/// All the bytes of a file, for what wants them here.
pub fn whole(load: &Load, file: &str) -> Option<Vec<u8>> {
    Some(load(file)?.bytes().into_owned())
}
/// Says that something is ready.
pub type Wake = Arc<dyn Fn() + Send + Sync>;

pub(crate) const TILE: i32 = 512;

/// A layer as the engine laid it out, in CSS pixels from its artboard's corner. In the order they are
/// painted.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Layer {
    pub id: Id,
    /// What it covers, upright, whatever it is turned.
    pub rect: Rect,
}

/// A piece of a line of words: where the caret stands before each of its characters. The characters
/// are counted from the start of the layer that was asked for, a `<br>` being one.
#[derive(Clone, Debug, PartialEq)]
pub struct Letters {
    pub from: usize,
    pub to: usize,
    /// Its place before it is turned.
    pub rect: Rect,
    /// From there to the artboard's corner, by rows.
    pub matrix: [f32; 9],
    /// `to - from + 1` places from the start of the rectangle; they go down where words read leftwards.
    pub xs: Vec<f32>,
    /// They follow the height.
    pub upright: bool,
}

/// Which tile: its column and its row, then 0 for the page itself, or 1 and up for what is under that hole.
pub(crate) type At = (i32, i32, usize);

/// What of a page is painted as soon as it is open, before the window has seen it: the scale, and the part of the
/// artboard that is in sight, from its corner.
#[derive(Clone, Copy)]
pub(crate) struct Then {
    pub scale: f32,
    pub sight: Rect,
}
/// More tiles than that are asked for by the window, those in the middle first.
pub(crate) const AHEAD: usize = 6;

/// All an artboard draws, from its corner: its own box and what goes past its edges.
pub(crate) fn reach(own: Rect, ink: Rect) -> Rect {
    let r = if ink.is_empty() { own } else { own.around(&ink) };
    // A text with no words yet has no size, and a caret to show.
    Rect::new(r.x, r.y, r.w.max(1.0), r.h.max(1.0))
}
/// The pixels an artboard draws in, at a scale: left, top, right, bottom.
pub(crate) fn pixels(reach: Rect, scale: f32) -> [i32; 4] {
    let r = reach.scaled(scale);
    [r.x.floor() as i32, r.y.floor() as i32, r.right().ceil() as i32, r.bottom().ceil() as i32]
}
/// The columns and the rows of the tiles that show a part of it, `[x0, y0, x1, y1]`, the last ones included.
pub(crate) fn tiles_in(all: [i32; 4], part: Rect) -> [i32; 4] {
    let near = |v: f32, from: i32, to: i32| (v.clamp(from as f32, to as f32) as i32 - from).div_euclid(TILE);
    [near(part.x, all[0], all[2]), near(part.y, all[1], all[3]), near(part.right(), all[0], all[2] - 1), near(part.bottom(), all[1], all[3] - 1)]
}
/// Left, top, width and height of a tile, in pixels from the artboard's corner.
pub(crate) fn tile(all: [i32; 4], at: At) -> [i32; 4] {
    let (x, y) = (all[0] + at.0 * TILE, all[1] + at.1 * TILE);
    [x, y, (all[2] - x).clamp(1, TILE), (all[3] - y).clamp(1, TILE)]
}

/// Something for a worker to do. What is wanted most comes first.
pub(crate) enum Job {
    /// Opens the page of an artboard.
    Open { board: Id, rev: u64, html: Arc<str>, size: (f32, f32), then: Option<Then> },
    Paint { board: Id, rev: u64, scale: f32, at: At, rect: [i32; 4] },
    /// Lays out a page where hidden layers stand, and keeps nothing of it.
    Unseen { board: Id, rev: u64, html: Arc<str>, size: (f32, f32) },
    /// Finds the letters of a layer.
    Read { board: Id, rev: u64, layer: Id },
    /// Draws the letters of a layer as one path.
    Trace { board: Id, rev: u64, layer: Id },
}

/// What a job is about, to know the ones that are under way.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Key {
    Open(Id, u64),
    Paint(Id, u64, f32, At),
    Unseen(Id, u64),
    Read(Id, u64, Id),
    Trace(Id, u64, Id),
}
impl Job {
    fn key(&self) -> Key {
        match self {
            Job::Open { board, rev, .. } => Key::Open(*board, *rev),
            Job::Paint { board, rev, scale, at, .. } => Key::Paint(*board, *rev, *scale, *at),
            Job::Unseen { board, rev, .. } => Key::Unseen(*board, *rev),
            Job::Read { board, rev, layer } => Key::Read(*board, *rev, *layer),
            Job::Trace { board, rev, layer } => Key::Trace(*board, *rev, *layer),
        }
    }
}

pub(crate) enum Done {
    Opened { board: Id, rev: u64, layers: Box<[Layer]>, ink: Rect, missing: Vec<String>, holes: Vec<Hole> },
    /// Pixels of a tile; `None` when nothing is in it.
    Painted { board: Id, rev: u64, scale: f32, at: At, w: u32, h: u32, pixels: Option<Vec<u8>> },
    Unseen { board: Id, rev: u64, layers: Box<[Layer]> },
    Read { board: Id, rev: u64, layer: Id, letters: Vec<Letters> },
    Traced { board: Id, rev: u64, layer: Id, path: Path },
    /// The worker let this page go to make room: it has to be opened again.
    Gone { board: Id, job: Key },
    /// The engine failed on this page.
    Failed { board: Id, rev: u64, job: Key },
}

impl Done {
    pub fn key(&self) -> (Id, Key) {
        match *self {
            Done::Opened { board, rev, .. } => (board, Key::Open(board, rev)),
            Done::Painted { board, rev, scale, at, .. } => (board, Key::Paint(board, rev, scale, at)),
            Done::Unseen { board, rev, .. } => (board, Key::Unseen(board, rev)),
            Done::Read { board, rev, layer, .. } => (board, Key::Read(board, rev, layer)),
            Done::Traced { board, rev, layer, .. } => (board, Key::Trace(board, rev, layer)),
            Done::Gone { board, job } | Done::Failed { board, job, .. } => (board, job),
        }
    }
}

#[derive(Default)]
struct Queue {
    jobs: VecDeque<Job>,
    /// Begun, their answer not read by the window yet: asked again, they would be done twice.
    begun: Vec<Key>,
    stop: bool,
}

type Line = Arc<(Mutex<Queue>, Condvar)>;

/// Gives the engine the font of the pages that ask for none and those of the app: the same on every computer.
/// To call before a page is opened, here or elsewhere.
pub fn app_fonts() {
    static FONTS: std::sync::Once = std::sync::Once::new();
    FONTS.call_once(|| {
        moteur::builtin(include_bytes!("../fonts/inter.ttf"));
        for f in [Face::Regular, Face::Mono, Face::Display].into_iter().flat_map(Face::files) {
            moteur::builtin(f);
        }
    });
}

pub(crate) struct Workers {
    lines: Vec<Line>,
    /// Which worker did it, and what.
    pub done: Receiver<(usize, Done)>,
    /// The worker of each artboard and how much HTML it is.
    homes: HashMap<Id, (usize, usize)>,
    loads: Vec<usize>,
}

impl Workers {
    pub fn new(load: Load, wake: Wake) -> Workers {
        app_fonts();
        let n = kalka_here::thread::available_parallelism().map_or(2, |n| n.get().saturating_sub(1).clamp(1, 8));
        let (tell, done) = channel();
        let lines: Vec<Line> = (0..n)
            .map(|i| {
                let line: Line = Arc::default();
                let (l, tell, load, wake) = (line.clone(), tell.clone(), load.clone(), wake.clone());
                kalka_here::line::turns(kalka_here::thread::Builder::new().name(format!("page {i}")).stack_size(moteur::STACK), move || run(i, l, tell, load, wake, ROOM / n)).expect("a thread starts");
                line
            })
            .collect();
        Workers { loads: vec![0; lines.len()], lines, done, homes: HashMap::new() }
    }
    pub fn count(&self) -> usize {
        self.lines.len()
    }
    /// The worker that holds an artboard: at first, the one with the least to do.
    pub fn of(&mut self, board: Id) -> usize {
        if let Some(h) = self.homes.get(&board) {
            return h.0;
        }
        let i = (0..self.loads.len()).min_by_key(|i| self.loads[*i]).unwrap_or(0);
        // Until it is written it counts as one like the others: a document that opens has them all come at once.
        let guess = (self.loads.iter().sum::<usize>() / self.homes.len().max(1)).max(1);
        self.homes.insert(board, (i, guess));
        self.loads[i] += guess;
        i
    }
    /// How much HTML an artboard is, once it is written.
    pub fn weigh(&mut self, board: Id, html: usize) {
        if let Some((i, old)) = self.homes.get_mut(&board) {
            self.loads[*i] = self.loads[*i] - *old + html;
            *old = html
        }
    }
    /// The artboard is gone.
    pub fn forget(&mut self, board: Id) {
        if let Some((i, old)) = self.homes.remove(&board) {
            self.loads[i] -= old
        }
    }
    /// Replaces everything a worker has not begun.
    pub fn give(&self, worker: usize, mut jobs: VecDeque<Job>) {
        let (queue, bell) = &*self.lines[worker];
        let mut q = queue.lock().expect("a worker does not panic with its queue");
        jobs.retain(|j| !q.begun.contains(&j.key()));
        // Tiles before pages: opening one lets others go, and those not painted yet would be opened again,
        // each in turn, without end.
        jobs.make_contiguous().sort_by_key(|j| !matches!(j, Job::Paint { .. }));
        q.jobs = jobs;
        if !q.jobs.is_empty() {
            bell.notify_one()
        }
    }
    pub fn is_idle(&self, worker: usize) -> bool {
        self.lines[worker].0.lock().is_ok_and(|q| q.jobs.is_empty())
    }
    /// The window has read the answer to a job.
    pub fn read(&self, worker: usize, k: Key) {
        if let Ok(mut q) = self.lines[worker].0.lock() {
            q.begun.retain(|b| *b != k)
        }
    }
}

impl Drop for Workers {
    fn drop(&mut self) {
        for l in &self.lines {
            if let Ok(mut q) = l.0.lock() {
                q.stop = true
            }
            l.1.notify_one()
        }
    }
}

struct Open {
    board: Id,
    rev: u64,
    page: moteur::Page,
    weight: usize,
    /// The nodes of its holes.
    holes: Vec<usize>,
}

/// How many boxes the open pages may hold together, all workers counted: about 50 MB. The last page a
/// worker used stays whatever its size.
const ROOM: usize = 12_000;
/// What a page costs beside its boxes, in boxes.
const PAGE: usize = 60;

fn run(me: usize, line: Line, tell: Sender<(usize, Done)>, load: Load, wake: Wake, room: usize) -> impl FnMut() -> Turn {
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
                        q.begun.push(j.key());
                        break j;
                    }
                    None if BROWSER => return Turn::Idle,
                    None => q = line.1.wait(q).expect("the window does not panic with the queue"),
                }
            }
        };
        let key = job.key();
        // Tiles to paint right after, all of the last page opened.
        let mut ahead: Vec<(At, [i32; 4])> = vec![];
        let mut scale = 0.0;
        let done = match job {
            Job::Open { board, rev, html, size, then } => {
                open.retain(|o| o.board != board);
                let made = catch_unwind(AssertUnwindSafe(|| {
                    let (page, holes) = open_page(&engine, &html, size);
                    let (layers, weight) = layers_of(&page);
                    let i = page.ink();
                    let missing = page.missing().to_vec();
                    (page, layers, weight, Rect::new(i[0], i[1], i[2], i[3]), missing, holes)
                }));
                match made {
                    Ok((page, layers, weight, ink, missing, holes)) => {
                        if let Some(t) = then.filter(|_| holes.is_empty()) {
                            let own = layers.iter().find(|l| l.id == board).map_or(Rect::new(0.0, 0.0, size.0, size.1), |l| l.rect);
                            let all = pixels(reach(own, ink), t.scale);
                            let [x0, y0, x1, y1] = tiles_in(all, t.sight.scaled(t.scale));
                            ahead = (y0..=y1).flat_map(|y| (x0..=x1).map(move |x| (x, y, 0))).take(AHEAD + 1).map(|at| (at, tile(all, at))).collect();
                            if ahead.len() > AHEAD {
                                ahead.clear()
                            }
                            scale = t.scale
                        }
                        open.push(Open { board, rev, page, weight, holes: holes.iter().map(|h| h.node).collect() });
                        let mut all: usize = open.iter().map(|o| o.weight).sum();
                        while all > room && open.len() > 1 {
                            all -= open.remove(0).weight
                        }
                        since += 1;
                        if since > 200 {
                            engine.sweep();
                            since = 0
                        }
                        Done::Opened { board, rev, layers, ink, missing, holes }
                    }
                    Err(_) => Done::Failed { board, rev, job: key },
                }
            }
            Job::Unseen { board, rev, html, size } => {
                let made = catch_unwind(AssertUnwindSafe(|| layers_of(&open_page(&engine, &html, size).0).0));
                match made {
                    Ok(layers) => Done::Unseen { board, rev, layers },
                    Err(_) => Done::Failed { board, rev, job: key },
                }
            }
            Job::Read { board, rev, layer } => match open.iter().find(|o| o.board == board && o.rev == rev) {
                None => Done::Gone { board, job: key },
                // Without its letters a page is still shown.
                Some(o) => Done::Read { board, rev, layer, letters: catch_unwind(AssertUnwindSafe(|| letters_of(&o.page, layer))).unwrap_or_default() },
            },
            Job::Trace { board, rev, layer } => match open.iter().find(|o| o.board == board && o.rev == rev) {
                None => Done::Gone { board, job: key },
                Some(o) => Done::Traced { board, rev, layer, path: catch_unwind(AssertUnwindSafe(|| trace_of(&o.page, layer))).unwrap_or_default() },
            },
            Job::Paint { board, rev, scale, at, rect: [x, y, w, h] } => match open.iter().position(|o| o.board == board && o.rev == rev) {
                None => Done::Gone { board, job: key },
                Some(i) => {
                    let o = open.remove(i);
                    let done = paint(&o, scale, at, [x, y, w, h]);
                    open.push(o);
                    done
                }
            },
        };
        // Before the window hears of the page: it must not ask for them too.
        if let (false, Key::Open(board, rev)) = (ahead.is_empty(), key) {
            line.0.lock().expect("the window does not panic with the queue").begun.extend(ahead.iter().map(|a| Key::Paint(board, rev, scale, a.0)))
        }
        if tell.send((me, done)).is_err() {
            return Turn::Over;
        }
        wake();
        for (at, r) in ahead {
            let Some(o) = open.last() else { break };
            if tell.send((me, paint(o, scale, at, r))).is_err() {
                return Turn::Over;
            }
            wake()
        }
        Turn::Did
    }
}

/// Draws a tile of an open page.
fn paint(o: &Open, scale: f32, at: At, [x, y, w, h]: [i32; 4]) -> Done {
    let (board, rev) = (o.board, o.rev);
    let (w, h) = (w as u32, h as u32);
    let mut pixels = vec![0u8; (w * h * 4) as usize];
    let ok = catch_unwind(AssertUnwindSafe(|| match at.2.checked_sub(1).map(|i| o.holes[i]) {
        None => o.page.paint(x, y, w, h, scale, &mut pixels),
        Some(n) => o.page.paint_under(n, x, y, w, h, scale, &mut pixels),
    }))
    .is_ok();
    if !ok {
        return Done::Failed { board, rev, job: Key::Paint(board, rev, scale, at) };
    }
    let empty = pixels.iter().all(|p| *p == 0);
    Done::Painted { board, rev, scale, at, w, h, pixels: (!empty).then_some(pixels) }
}

pub(crate) fn open_page(engine: &moteur::Engine, html: &str, size: (f32, f32)) -> (moteur::Page, Vec<Hole>) {
    let mut page = moteur::Page::open(engine, html, &format!("{BASE}pages/board.html"), size.0, size.1);
    let holes = settle(engine, &mut page);
    (page, holes)
}

/// The layers of a page, one for each element whatever the pieces it is in, and how much the page weighs.
pub fn layers_of(page: &moteur::Page) -> (Box<[Layer]>, usize) {
    let mut out: Vec<Layer> = vec![];
    let mut at = std::collections::HashMap::new();
    let boxes = page.boxes();
    let weight = boxes.len() + PAGE;
    for b in boxes {
        if !matches!(b.kind, moteur::Kind::Element) {
            continue;
        }
        let i = *at.entry(b.node).or_insert_with(|| {
            let id = page.attr(b.node, LAYER).and_then(|v| v.parse().ok())?;
            out.push(Layer { id, rect: Rect::new(f32::NAN, 0.0, 0.0, 0.0) });
            Some(out.len() - 1)
        });
        if let Some(i) = i {
            let r = upright(b.rect, &b.matrix);
            out[i].rect = if out[i].rect.x.is_nan() { r } else { out[i].rect.around(&r) }
        }
    }
    (out.into(), weight)
}

struct Tree<'a>(&'a moteur::Page);
impl WordTree for Tree<'_> {
    type Node = usize;
    fn tag(&self, n: usize) -> &str {
        self.0.name(n)
    }
    fn text(&self, n: usize) -> Option<String> {
        self.0.name(n).is_empty().then(|| self.0.text(n).into())
    }
    fn kids(&self, n: usize) -> Vec<usize> {
        self.0.children(n).to_vec()
    }
}
/// The letters of a layer, in the order they are read.
pub fn letters_of(page: &moteur::Page, layer: Id) -> Vec<Letters> {
    let Some(top) = page.query(&format!("[{LAYER}=\"{layer}\"]")) else { return vec![] };
    if matches!(page.name(top), "input" | "textarea") {
        return letters_of_field(page, top);
    }
    // The character each node starts at.
    let (mut starts, mut at) = (std::collections::HashMap::new(), 0);
    read_words(&Tree(page), top, &mut |n, w| match w {
        Word::Text(t) => {
            starts.insert(n, at);
            at += t.chars().count()
        }
        Word::Break if page.name(n) == "br" => {
            starts.insert(n, at);
            at += 1
        }
        // A paragraph starts after what ends the one before.
        Word::Break => {
            at += 1;
            starts.insert(n, at);
        }
        Word::Nothing => {
            starts.insert(n, at);
        }
    });
    let lines = page.lines(top).into_iter();
    lines
        .filter_map(|l| {
            let start = starts.get(&l.node)?;
            let [x, y, w, h] = l.rect;
            Some(Letters { from: start + l.from as usize, to: start + l.to as usize, rect: Rect::new(x, y, w, h), matrix: l.matrix, xs: l.xs, upright: l.vertical })
        })
        .collect()
}

/// Those of a field of a page: its words are no node, they are what it holds.
fn letters_of_field(page: &moteur::Page, field: usize) -> Vec<Letters> {
    let said = if page.name(field) == "input" { page.attr(field, "value").unwrap_or("").to_string() } else { page.text(field) };
    let runs = page.text_runs().into_iter().filter(|r| r.node == field || page.children(field).contains(&r.node));
    let (mut out, mut at) = (vec![], 0);
    for r in runs {
        let marks: Vec<_> = r.letters.iter().filter(|l| !l.text.is_empty()).collect();
        let leftwards = marks.len() > 1 && marks[0].x > marks[marks.len() - 1].x;
        let [x, y, w, h] = r.rect;
        let start = if leftwards { w } else { 0.0 };
        if said.is_empty() {
            // What shows is only what it asks for.
            return vec![Letters { from: 0, to: 0, rect: Rect::new(x, y, w, h), matrix: r.matrix, xs: vec![start], upright: false }];
        }
        // What ends a line is not in it.
        let words = r.text.trim_end();
        let found = said[at..].find(words).map(|n| at + n);
        let from = found.unwrap_or(at);
        at = found.map_or(said.len(), |f| f + words.len());
        let from = said[..from].chars().count();
        let mut xs = vec![start];
        for l in marks {
            let n = l.text.chars().count();
            let (a, b) = if leftwards { (l.x + l.advance - x, l.x - x) } else { (l.x - x, l.x + l.advance - x) };
            xs.extend((1..=n).map(|i| a + (b - a) * i as f32 / n as f32))
        }
        out.push(Letters { from, to: from + xs.len() - 1, rect: Rect::new(x, y, w, h), matrix: r.matrix, xs, upright: false })
    }
    if out.is_empty() {
        out.extend(page.lines(field).into_iter().map(|l| Letters { from: 0, to: 0, rect: Rect::new(l.rect[0], l.rect[1], l.rect[2], l.rect[3]), matrix: l.matrix, xs: vec![0.0], upright: l.vertical }))
    }
    out
}

/// What the letters of a layer cover, their underlines too, from the corner of its artboard. Letters that
/// are pictures are left out.
fn trace_of(page: &moteur::Page, layer: Id) -> Path {
    let Some(top) = page.query(&format!("[{LAYER}=\"{layer}\"]")) else { return Path::default() };
    let mut within = std::collections::HashSet::new();
    let mut todo = vec![top];
    while let Some(n) = todo.pop() {
        within.insert(n);
        todo.extend(page.children(n))
    }
    // Each letter in thousandths of its size, once.
    let mut known: std::collections::HashMap<(u32, u32), Path> = Default::default();
    let mut all: Vec<Shape> = vec![];
    let (flat, drawn) = (page.text_runs(), page.svg_text_runs());
    for (r, turned) in flat.iter().map(|r| (r, false)).chain(drawn.iter().map(|r| (r, true))).filter(|r| within.contains(&r.0.node)) {
        let m = &r.matrix;
        let onto = Matrix { a: m[0].into(), b: m[3].into(), c: m[1].into(), d: m[4].into(), e: m[2].into(), f: m[5].into() };
        let k = f64::from(r.size) / 1000.0;
        for l in &r.letters {
            let shape = known.entry((l.font, l.glyph)).or_insert_with(|| match page.letter(l.font, l.glyph) {
                Some(moteur::Forme::Contour { path, bold }) => {
                    let p = path_of(&path);
                    let mut parts: Vec<Shape> = vec![p.clone().into()];
                    if bold > 0.0 {
                        parts.push(outline(&p, Pen { width: bold.into(), ..Pen::default() }).into())
                    }
                    // Fonts whose weight changes have strokes that cross.
                    join(&parts, Join::Union)
                }
                _ => Path::default(),
            });
            let [a, b, c, d] = l.axes.map(|n| f64::from(n) * k);
            all.push(shape.through(&(onto * Matrix { a, b, c, d, e: l.x.into(), f: l.y.into() })).into())
        }
        all.push(path_of(&r.shape).through(&onto).into());
        // As thick and as far as browsers draw them.
        let thick = (r.size / 10.0).round().max(1.0);
        for y in [r.underline.map(|_| (thick / 2.0).ceil()), r.overline.map(|_| -r.size * 0.95), r.strike.map(|_| -r.size * 0.3 - thick / 2.0)].into_iter().flatten() {
            let mut line = |on: Matrix, x: f32, y: f32, w: f32| all.push(Path::rounded(w.into(), thick.into(), [0.0; 4]).through(&(onto * on * Matrix::moved(x.into(), y.into()))).into());
            if turned {
                // The letters of a drawing each stand their own way, and so does the line under them.
                for l in &r.letters {
                    let [a, b, c, d] = l.axes.map(f64::from);
                    line(Matrix { a, b, c, d, e: l.x.into(), f: l.y.into() }, 0.0, y, l.advance)
                }
            } else {
                line(Matrix::SAME, r.rect[0], r.baseline + y, r.rect[2])
            }
        }
    }
    join(&all, Join::Union)
}
fn path_of(segs: &[moteur::Seg]) -> Path {
    let mut out = Path::default();
    let (mut at, mut start) = (pt(0.0, 0.0), pt(0.0, 0.0));
    let mut now: Vec<Seg> = vec![];
    let end = |now: &mut Vec<Seg>, closed: bool, out: &mut Path| {
        if !now.is_empty() {
            out.loops.push(Loop { segs: std::mem::take(now), closed })
        }
    };
    for s in segs {
        let to = match *s {
            moteur::Seg::M(x, y) => {
                end(&mut now, true, &mut out);
                start = pt(x, y);
                start
            }
            moteur::Seg::L(x, y) => {
                now.push(Seg::line(at, pt(x, y)));
                pt(x, y)
            }
            moteur::Seg::Q(a, b, x, y) => {
                let (q, to) = (pt(a, b), pt(x, y));
                now.push(Seg::curve(at, at.mix(q, 2.0 / 3.0), to.mix(q, 2.0 / 3.0), to));
                to
            }
            moteur::Seg::C(a, b, c, d, x, y) => {
                now.push(Seg::curve(at, pt(a, b), pt(c, d), pt(x, y)));
                pt(x, y)
            }
            moteur::Seg::K(a, b, w, x, y) => {
                now.extend(Seg::bow(at, pt(a, b), w.into(), pt(x, y)));
                pt(x, y)
            }
            moteur::Seg::Z => {
                if at.dist(start) > 1e-6 {
                    now.push(Seg::line(at, start))
                }
                end(&mut now, true, &mut out);
                start
            }
        };
        at = to
    }
    end(&mut now, true, &mut out);
    out
}

/// What a rectangle covers once its matrix is applied.
pub(crate) fn upright(r: [f32; 4], m: &[f32; 9]) -> Rect {
    let (mut a, mut b) = ((f32::MAX, f32::MAX), (f32::MIN, f32::MIN));
    for (x, y) in [(r[0], r[1]), (r[0] + r[2], r[1]), (r[0], r[1] + r[3]), (r[0] + r[2], r[1] + r[3])] {
        let w = m[6] * x + m[7] * y + m[8];
        let w = if w.abs() < 1e-6 { 1.0 } else { w };
        let p = ((m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w);
        a = (a.0.min(p.0), a.1.min(p.1));
        b = (b.0.max(p.0), b.1.max(p.1))
    }
    Rect::between(a, b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_large_artboard_has_a_worker_to_itself_first() {
        let mut w = Workers::new(Arc::new(|_: &str| None), Arc::new(|| {}));
        w.lines.truncate(2);
        w.loads = vec![0; 2];
        let big = w.of(1);
        w.weigh(1, 1000);
        for i in 2..10 {
            assert_ne!(w.of(i), big);
            w.weigh(i, 100)
        }
        // Written again, it is counted once; gone, no more.
        w.weigh(1, 300);
        assert_eq!((w.of(1), w.of(20)), (big, big));
        (1..21).for_each(|i| w.forget(i));
        assert_eq!(w.loads, [0, 0])
    }

    #[test]
    fn a_document_that_opens_is_shared_out() {
        let mut w = Workers::new(Arc::new(|_: &str| None), Arc::new(|| {}));
        let n = w.count();
        let mut has = vec![0; n];
        (0..n as Id * 10).for_each(|i| has[w.of(i)] += 1);
        assert_eq!(has, vec![10; n])
    }
}
