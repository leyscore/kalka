// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is known of each artboard, and which tiles show it.
use crate::camera::Camera;
use crate::ground::{Grounds, Hole};
use crate::look::{Look, Outlines, TRIED};
use crate::movie::Movies;
use crate::page::{Extra, Films, asked_size, movie_of, page_with};
pub use crate::work::Layer;
use crate::work::{AHEAD, At, Done, Job, Letters, Load, Then, Wake, Workers, pixels, reach, tile, tiles_in};
use kalka_doc::{Change, Cursor, Doc, Id, Sheet};
use kalka_gfx::{Gpu, Picture, Rect, Scene};
use kalka_shade::{Shade, said};
use kalka_vector::Path;
use std::cell::RefCell;
use foldhash::{HashMap, HashMapExt, HashSet, HashSetExt};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use kalka_here::Instant;
use std::time::Duration;

/// Tiles of one scale.
struct Level {
    /// Physical pixels for a CSS pixel.
    scale: f32,
    rev: u64,
    /// `None` where there is nothing to see.
    tiles: HashMap<At, Option<Picture>>,
    /// Those nothing is seen through.
    solid: HashSet<At>,
}

/// A live background behind the page of an artboard.
struct Live {
    hole: Hole,
    /// What the layer says, and what that asks for.
    says: String,
    shade: Option<Shade>,
    /// Something under it shows: it has tiles of its own.
    clear: bool,
    /// The content of its artboard since which the page has this hole: tiles of before still have the object.
    since: u64,
}

impl Live {
    fn new(hole: Hole, since: u64) -> Live {
        Live { hole, says: String::new(), shade: None, clear: true, since }
    }
    /// Follows the layer. What changes shows at once, before its page is opened again.
    fn follow(&mut self, d: &Doc) {
        if self.hole.film.is_some() {
            return;
        }
        let says = said(d, self.hole.layer).unwrap_or_default();
        if says != self.says {
            self.says = says.into();
            self.shade = Shade::read(says).or(self.shade.take());
            self.clear = self.shade.as_ref().is_none_or(|s| s.ground((1.0, 1.0), 0.0).lets_through())
        }
    }
}

/// The background of a layer, or the one tried on it.
fn shown_in<'a>(g: &'a Live, look: &'a Look) -> Option<&'a Shade> {
    look.tried.as_ref().filter(|t| t.0 == g.hole.layer).map(|t| &t.1).or(g.shade.as_ref())
}

struct Board {
    id: Id,
    /// Goes up when its content changes.
    rev: u64,
    /// The content of the page on its worker.
    opened: u64,
    /// The page asked for, until it comes.
    html: Option<(u64, Arc<str>)>,
    failed: bool,
    layers: Box<[Layer]>,
    /// Where its hidden layers would stand, and for which content that is.
    unseen: (u64, Box<[Layer]>),
    /// What it draws, shadows and what goes past its edges included.
    ink: Rect,
    /// Its box from the place it has: a turned one is around it.
    own: Rect,
    place: (f32, f32),
    grounds: Vec<Live>,
    /// The files of the objects that move in it.
    films: Vec<(Id, String)>,
    /// The one wanted now, after those shown meanwhile.
    levels: Vec<Level>,
    /// The frame it was last on screen.
    seen: u64,
}

impl Board {
    /// Has the level wanted be the one of this scale. Back at a zoom left a moment ago, what was drawn then
    /// serves: there is one level for each scale and content, as what workers send back is kept by these two.
    fn aim(&mut self, scale: f32, rev: u64) {
        if self.levels.last().is_some_and(|l| l.scale == scale && l.rev == rev) {
            return;
        }
        let known = self.levels.iter().position(|l| l.scale == scale && l.rev == rev);
        let l = known.map_or_else(|| Level { scale, rev, tiles: HashMap::new(), solid: HashSet::new() }, |i| self.levels.remove(i));
        self.levels.push(l)
    }
    /// Its page is of a moment ago, with more to paint than its worker does by itself, and that is not done.
    fn lasts(&self, scale: f32, sight: &Rect) -> bool {
        let long = !self.grounds.is_empty() || tiles_of(self, scale, sight).count() > AHEAD;
        self.opened != 0 && long && !self.levels.iter().any(|l| l.rev == self.opened && l.scale == scale && is_whole(self, l, sight))
    }
    fn rect(&self) -> Rect {
        self.own.moved(self.place.0, self.place.1)
    }
    /// All it draws, on the canvas.
    fn reach(&self) -> Rect {
        reach(self.own, self.ink).moved(self.place.0, self.place.1)
    }
}

/// What to draw, in physical pixels from the view's corner.
#[derive(Clone, Copy, Debug)]
enum Shown {
    /// A tile, and what cuts it when it is under a hole.
    Tile { rect: Rect, picture: Picture, cut: Option<Rect> },
    /// A live background: the place of its artboard and its own in it.
    Ground { board: usize, of: usize, corner: (f32, f32), zoom: f32 },
}

pub type Sheets = Arc<RwLock<Vec<Sheet>>>;
/// The font that is tried, and its number.
type Tried = Arc<RwLock<(u64, Option<Arc<Vec<u8>>>)>>;

pub struct Canvas {
    workers: Workers,
    boards: Vec<Board>,
    index: HashMap<Id, usize>,
    page: Option<Id>,
    cursor: Cursor,
    /// Changes when a layer may be somewhere else. No two canvases have the same.
    laid: u64,
    /// The fonts that had come to the engine when the pages were opened.
    fonts: usize,
    /// Goes up when stylesheets change.
    styles: u64,
    /// The document's stylesheets, for the workers: its folder has them as they were saved.
    sheets: Sheets,
    tried: Tried,
    look: Look,
    turn: u64,
    /// The scale tiles are drawn at, the one the zoom asks for, and since when the zoom is what it is.
    scale: f32,
    zoom: (f32, Instant),
    /// Tiles of another scale serve until the zoom rests.
    put_off: bool,
    /// Something in sight was still being drawn at the end of the last frame.
    behind: bool,
    /// Where the view is on its way to, and the zoom it had when it was drawn for that.
    goes: Option<Camera>,
    goal: f32,
    /// The zoom of the last frame.
    near: f32,
    shown: Vec<Shown>,
    /// How long each live background has run, its speed taken into account, and when that was.
    clocks: HashMap<Id, f32>,
    tick: Instant,
    /// One in sight moves: another frame follows.
    moving: bool,
    movies: Movies,
    /// When one of them shows its next picture.
    next: Option<Instant>,
    /// Artboards still without a page, in a colour of their own.
    waiting: Vec<Rect>,
    /// Came while there was no time to put them on the card.
    late: VecDeque<(usize, Done)>,
    missing: Vec<String>,
    busy: bool,
    /// The text being typed in, and its letters with the content they are of.
    text: Option<Id>,
    letters: (u64, Vec<Letters>),
    /// The texts whose letters are wanted as paths, and those that came.
    tracing: Vec<Id>,
    traces: HashMap<Id, (u64, Path)>,
}

/// How long the zoom has to stay the same before tiles are drawn at it.
const REST: Duration = Duration::from_millis(120);
/// How many times larger than drawn a page may be shown while the zoom goes on.
const MOST_BLURRED: f32 = 4.0;
/// The same once words can be read, from this zoom on: they are drawn again on the way, each time as soon as
/// the time before is done.
const LEAST_BLURRED: f32 = 1.2;
const READABLE: f32 = 0.6;
/// How long a frame may spend making pages and sending tiles to the card.
const BUDGET: Duration = Duration::from_millis(5);
/// How much HTML a worker is given to open at once: about half of what it has room for.
const AT_ONCE: usize = 300_000;
/// How many times the view the tiles may cover, those out of sight counted, and what is added to it for a
/// small window: 16 MB.
const KEEP: f32 = 3.0;
const SPARE: u64 = 4 << 20;

/// Gives a document's stylesheets as they are now, and its other files as `load` does.
pub fn with_sheets(load: Load, sheets: Sheets) -> Load {
    Arc::new(move |file| match sheets.read().ok()?.iter().find(|s| s.file == file) {
        Some(s) => Some(s.css.as_bytes().to_vec().into()),
        None => load(file),
    })
}

fn stamp() -> u64 {
    static LAST: AtomicU64 = AtomicU64::new(1);
    LAST.fetch_add(1, Ordering::Relaxed)
}

impl Canvas {
    pub fn new(load: Load, wake: Wake) -> Canvas {
        let sheets = Sheets::default();
        let tried = Tried::default();
        let (all, one) = (with_sheets(load.clone(), sheets.clone()), tried.clone());
        let files: Load = Arc::new(move |file| match file.strip_prefix(TRIED) {
            Some(n) => one.read().ok().filter(|t| n.parse() == Ok(t.0))?.1.as_ref().map(|b| b.to_vec().into()),
            None => all(file),
        });
        Canvas {
            movies: Movies::new(load, wake.clone()),
            next: None,
            workers: Workers::new(files, wake),
            sheets,
            tried,
            boards: vec![],
            laid: stamp(),
            index: HashMap::new(),
            page: None,
            cursor: Cursor::default(),
            fonts: moteur::late::turn(),
            styles: 0,
            look: Look::default(),
            turn: 0,
            scale: 0.0,
            zoom: (0.0, Instant::now()),
            put_off: false,
            behind: false,
            goes: None,
            goal: 0.0,
            near: 0.0,
            shown: vec![],
            clocks: HashMap::new(),
            tick: Instant::now(),
            moving: false,
            waiting: vec![],
            late: VecDeque::new(),
            missing: vec![],
            busy: false,
            text: None,
            letters: (0, vec![]),
            tracing: vec![],
            traces: HashMap::new(),
        }
    }

    // ---- following the document

    /// Follows the document, on the page whose body is `page`.
    fn follow(&mut self, d: &Doc, page: Id, gpu: &mut Gpu) {
        let changes = d.changes_since(self.cursor);
        let restyled = changes.iter().any(|c| matches!(c, Change::All | Change::TextFile)) && self.take_sheets(d);
        let again = self.page != Some(page) || restyled || changes.contains(&Change::All);
        if again || !changes.is_empty() {
            self.laid = stamp()
        }
        let mut list = again;
        self.page = Some(page);
        for c in changes {
            let node = match *c {
                Change::Attr(n, _) | Change::Text(n) => n,
                Change::Inserted { parent, .. } | Change::Removed { parent, .. } => {
                    if parent == page {
                        list = true;
                        continue;
                    }
                    parent
                }
                Change::Placed(n) => {
                    if let Some(i) = self.index.get(&n) {
                        self.boards[*i].place = d.place(n)
                    }
                    continue;
                }
                Change::All | Change::Pages | Change::TextFile => continue,
            };
            if let Some(i) = d.artboard_of(node).and_then(|a| self.index.get(&a)) {
                self.boards[*i].rev += 1
            }
        }
        self.cursor = d.cursor();
        if !list {
            return;
        }
        let mut old: HashMap<Id, Board> = self.boards.drain(..).map(|b| (b.id, b)).collect();
        self.index.clear();
        for id in d.layers(page) {
            let mut b = old.remove(&id).unwrap_or_else(|| {
                let (w, h) = asked_size(d, id);
                Board { id, rev: 1, opened: 0, html: None, failed: false, layers: Box::new([]), unseen: (0, Box::new([])), ink: Rect::default(), own: Rect::new(0.0, 0.0, w.unwrap_or(400.0), h.unwrap_or(300.0)), place: (0.0, 0.0), grounds: vec![], films: vec![], levels: vec![], seen: 0 }
            });
            b.place = d.place(id);
            if again {
                b.rev += 1
            }
            self.index.insert(id, self.boards.len());
            self.boards.push(b)
        }
        old.keys().for_each(|id| self.workers.forget(*id));
        free(old.into_values().flat_map(|b| b.levels), gpu)
    }

    /// The text whose letters are wanted, for a caret.
    pub fn read(&mut self, text: Option<Id>) {
        if self.text != text {
            self.text = text;
            self.letters = (0, vec![])
        }
    }
    /// The letters of these texts as paths, each from the corner of its artboard, once all are there: they
    /// come some frames after they are first asked for. A text whose page cannot be shown has none.
    pub fn trace(&mut self, d: &Doc, texts: &[Id]) -> Option<Vec<(Id, Path)>> {
        self.tracing = texts.to_vec();
        self.traces.retain(|i, _| texts.contains(i));
        let one = |t: &Id| {
            let Some(b) = d.artboard_of(*t).and_then(|b| self.index.get(&b)).map(|i| &self.boards[*i]) else { return Some((*t, Path::default())) };
            if b.failed {
                return Some((*t, Path::default()));
            }
            self.traces.get(t).filter(|p| p.0 == b.rev).map(|p| (*t, p.1.clone()))
        };
        let all: Option<Vec<_>> = texts.iter().map(one).collect();
        if all.is_some() {
            self.tracing.clear();
            self.traces.clear()
        }
        all
    }
    /// Hands the workers the stylesheets as they are now. False when they had them.
    fn take_sheets(&mut self, d: &Doc) -> bool {
        let Ok(mut had) = self.sheets.write() else { return false };
        let same = *had == d.shown_sheets();
        if !same {
            *had = d.shown_sheets().to_vec();
            self.styles += 1
        }
        !same
    }

    /// Shows the design another way. Costs nothing when it is the same as before.
    pub fn set_look(&mut self, d: &Doc, look: &Look) {
        if self.look == *look {
            return;
        }
        let old = std::mem::replace(&mut self.look, look.clone());
        if old.as_if != look.as_if {
            for b in &mut self.boards {
                if old.as_if.within(d, b.id) != look.as_if.within(d, b.id) {
                    b.rev += 1
                }
            }
        }
        if old.font != look.font {
            if let Ok(mut t) = self.tried.write() {
                *t = (stamp(), look.font.as_ref().and_then(|f| f.file.clone()))
            }
            for f in old.font.iter().chain(&look.font) {
                let on: HashSet<Id> = f.of.iter().filter_map(|i| d.artboard_of(*i)).collect();
                self.boards.iter_mut().filter(|b| on.contains(&b.id)).for_each(|b| b.rev += 1)
            }
        }
        let old = old.outlines;
        if old != look.outlines {
            self.outline_again(d, old.as_ref());
            let new = self.look.outlines.take();
            self.outline_again(d, new.as_ref());
            self.look.outlines = new
        }
    }
    /// The pages these lines are on have to be opened again.
    fn outline_again(&mut self, d: &Doc, lines: Option<&Outlines>) {
        let Some(o) = lines else { return };
        for b in &mut self.boards {
            if o.concerns(|i| d.artboard_of(i) == Some(b.id)) {
                b.rev += 1
            }
        }
    }

    // ---- a frame

    /// Where the view is on its way to, for the next frame alone: it is drawn for there, to be sharp once there.
    pub fn heads_to(&mut self, to: Option<Camera>) {
        self.goes = to
    }

    /// Prepares a frame: takes what the workers did, asks them for what is missing, and chooses the
    /// tiles to show. `view` is the size of the view and `scale` the physical pixels in a point. `true`
    /// when another frame should follow at once.
    pub fn prepare(&mut self, d: &Doc, page: Id, cam: &Camera, view: (f32, f32), scale: f32, gpu: &mut Gpu) -> bool {
        let start = Instant::now();
        self.turn += 1;
        let fonts = moteur::late::turn();
        if std::mem::replace(&mut self.fonts, fonts) != fonts {
            self.reload()
        }
        self.follow(d, page, gpu);
        let more = self.receive(gpu, start);

        let zoom = level_of(cam.zoom * scale);
        let zoom = self.look.pixels.map_or(zoom, |p| zoom.min(p));
        // A command goes far at once: nobody sees the tiles of before go by.
        let jumped = self.near > 0.0 && !(0.6..1.7).contains(&(cam.zoom / self.near));
        // Far away words cannot be read: it can wait until it is there.
        let goes = self.goes.take().map(|to| (to, level_of(to.zoom * scale))).filter(|g| g.1 >= READABLE && self.look.pixels.is_none());
        let landed = goes.is_none() && self.goal == cam.zoom;
        self.goal = goes.map_or(if landed { self.goal } else { 0.0 }, |g| g.0.zoom);
        // Far away the scale stays the same over a part of the way: it is the zoom itself that has to rest.
        if jumped || landed {
            self.zoom.1 = start.checked_sub(REST).unwrap_or(start)
        } else if self.near != cam.zoom || self.zoom.0 != zoom {
            self.zoom.1 = start
        }
        (self.near, self.zoom.0) = (cam.zoom, zoom);
        let rested = start - self.zoom.1 >= REST;
        let blurred = most_blurred(zoom);
        let stretch = zoom / self.scale;
        // What is drawn for: where the view goes when it is known.
        let to = goes.map_or(zoom, |g| g.1);
        // Too blurred to wait, much finer than what can be seen, or never drawn.
        if goes.is_some() && !self.behind || rested || self.scale == 0.0 || !(0.5..=MOST_BLURRED).contains(&stretch) || stretch > blurred && !self.behind {
            let other = self.scale != to;
            self.scale = to;
            // A line is one pixel wide at one scale only.
            if other && let Some(o) = self.look.outlines.take() {
                self.outline_again(d, Some(&o));
                self.look.outlines = Some(o)
            }
        }
        let sight = cam.sight(view.0, view.1);
        // Nearby, all that is seen on the way there too.
        let ahead = goes.map_or(sight, |(to, _)| if to.zoom <= cam.zoom * 1.5 { both(&sight, &to.sight(view.0, view.1)) } else { to.sight(view.0, view.1) });
        let middle = sight.center();
        let traced: Vec<(Id, Id)> = self.tracing.iter().filter_map(|t| Some((*t, d.artboard_of(*t)?))).collect();
        let mut visible: Vec<(f32, usize)> = vec![];
        for (i, b) in self.boards.iter_mut().enumerate() {
            if b.reach().touches(&sight) || goes.is_some() && b.reach().touches(&ahead) || traced.iter().any(|t| t.1 == b.id) {
                let c = b.rect().center();
                visible.push(((c.0 - middle.0).hypot(c.1 - middle.1), i))
            }
        }
        visible.sort_by(|a, b| a.0.total_cmp(&b.0));
        self.leave_covered(&mut visible, &both(&sight, &ahead), |id| traced.iter().any(|t| t.1 == id) || self.text.is_some_and(|t| d.artboard_of(t) == Some(id)));
        visible.iter().for_each(|v| self.boards[v.1].seen = self.turn);
        self.run_grounds(d, &visible, start);
        self.run_movies(&visible, start, gpu);

        let tried = self.tried.read().map_or(0, |t| t.0);
        let mut jobs: Vec<VecDeque<Job>> = (0..self.workers.count()).map(|_| VecDeque::new()).collect();
        let mut asked = vec![0; jobs.len()];
        (self.busy, self.put_off) = (false, false);
        let mut out_of_time = false;
        let text = self.text.and_then(|t| Some((t, d.artboard_of(t)?)));
        for &(_, i) in &visible {
            let scale = self.scale;
            let w = self.workers.of(self.boards[i].id);
            let b = &mut self.boards[i];
            if b.opened != b.rev && !b.failed {
                self.busy = true;
                // Each step of a gesture is another content: a large one is seen to its end before the next is opened,
                // or none would ever be. Where words are typed the caret goes first.
                if b.lasts(scale, &ahead) && text.is_none_or(|t| t.1 != b.id) {
                    want(b, scale, b.opened, &ahead, &mut jobs[w]);
                    continue;
                }
                if asked[w] > AT_ONCE {
                    // Its worker would let go of the first ones before they are painted.
                    continue;
                }
                if start.elapsed() < BUDGET || jobs[w].is_empty() {
                    let size = ask(b, d, self.styles, tried, &self.look, &self.movies, self.scale, Some(&ahead), &mut jobs[w]);
                    self.workers.weigh(b.id, size);
                    asked[w] += size
                } else {
                    out_of_time = true
                }
                continue;
            }
            if let Some((layer, _)) = text.filter(|t| t.1 == b.id && self.letters.0 != b.rev && !b.failed) {
                self.busy = true;
                jobs[w].push_back(Job::Read { board: b.id, rev: b.rev, layer })
            }
            for &(layer, _) in traced.iter().filter(|t| t.1 == b.id && !b.failed && self.traces.get(&t.0).is_none_or(|p| p.0 != b.rev)) {
                self.busy = true;
                jobs[w].push_back(Job::Trace { board: b.id, rev: b.rev, layer })
            }
            // While the zoom goes on, a page drawn whole at another scale is stretched: each scale on the way
            // would be drawn for a few frames only.
            if goes.is_none() && !rested && b.levels.iter().any(|l| l.rev == b.rev && l.scale * blurred >= zoom && is_whole(b, l, &sight)) {
                self.put_off |= b.levels.last().is_some_and(|l| l.scale != scale);
            } else {
                self.busy |= want(b, scale, b.rev, &ahead, &mut jobs[w])
            }
            if self.look.outlines.as_ref().is_some_and(|o| o.hidden) && b.unseen.0 != b.rev {
                self.busy = true;
                let (w0, h0) = asked_size(d, b.id);
                let html = page_with(d, b.id, self.styles, &Extra { unhide: true, as_if: self.look.as_if.within(d, b.id), ..Extra::default() }).into();
                jobs[w].push_back(Job::Unseen { board: b.id, rev: b.rev, html, size: (w0.unwrap_or(1440.0), h0.unwrap_or(900.0)) })
            }
        }
        // Then the others, a few at a time, so that everything can be pointed at and found.
        if !self.busy {
            let free: Vec<bool> = (0..jobs.len()).map(|w| self.workers.is_idle(w)).collect();
            if free.contains(&true) {
                for b in self.boards.iter_mut().filter(|b| b.opened != b.rev && (b.layers.is_empty() || b.opened != 0) && !b.failed) {
                    if start.elapsed() > BUDGET {
                        break;
                    }
                    let w = self.workers.of(b.id);
                    if free[w] && jobs[w].len() < 4 {
                        let size = ask(b, d, self.styles, tried, &self.look, &self.movies, self.scale, None, &mut jobs[w]);
                        self.workers.weigh(b.id, size)
                    }
                }
            }
            for (w, j) in jobs.into_iter().enumerate().filter(|(w, _)| free[*w]) {
                self.workers.give(w, j)
            }
        } else {
            for (w, j) in jobs.into_iter().enumerate() {
                self.workers.give(w, j)
            }
        }

        self.choose(cam, scale, &visible, &sight);
        self.behind = self.busy;
        self.busy |= !rested && (self.scale != zoom || self.put_off);
        self.let_go(&visible, &sight, view.0 * view.1 * scale * scale, gpu);
        more || out_of_time
    }

    /// Leaves out the artboards that others hide whole, or that lie under more than `DEEP` see-through ones: a pile of
    /// them would ask for more pictures than there is room for, and never be done. `kept` ones are worked on.
    fn leave_covered(&self, visible: &mut Vec<(f32, usize)>, sight: &Rect, kept: impl Fn(Id) -> bool) {
        let seen = |i: usize| self.boards[i].reach().cut(sight);
        // Side by side they cannot take more than the view.
        if visible.iter().map(|v| seen(v.1)).map(|r| r.w * r.h).sum::<f32>() < sight.w * sight.h * 1.5 {
            return;
        }
        // The one on top first: once it is drawn the others may have nothing to do.
        visible.sort_by_key(|v| std::cmp::Reverse(v.1));
        let mut above: Vec<(Rect, bool)> = vec![];
        visible.retain(|&(_, i)| {
            let (b, r) = (&self.boards[i], seen(i));
            let mut over = above.iter().filter(|(c, _)| c.x <= r.x && c.y <= r.y && c.right() >= r.right() && c.bottom() >= r.bottom()).enumerate();
            if !kept(b.id) && over.any(|(n, (_, solid))| *solid || n >= DEEP) {
                return false;
            }
            let solid = b.grounds.is_empty() && level_shown(b, self.scale, sight).is_some_and(|l| tiles_of(b, l.scale, sight).all(|t| l.solid.contains(&t)));
            above.push((r, solid));
            true
        })
    }

    /// Moves the live backgrounds in sight on. Those out of sight wait where they are.
    fn run_grounds(&mut self, d: &Doc, visible: &[(f32, usize)], now: Instant) {
        // After a while without a frame they go on from where they were.
        let past = (now - self.tick).as_secs_f32().min(0.1);
        self.tick = now;
        self.moving = false;
        for &(_, i) in visible {
            for g in &mut self.boards[i].grounds {
                g.follow(d);
                let Some(s) = shown_in(g, &self.look).filter(|s| s.moves() && !self.look.calm) else { continue };
                self.moving = true;
                *self.clocks.entry(g.hole.layer).or_default() += past * s.speed
            }
        }
    }

    /// Puts an object that moves at a moment of its movement, counted from its start, until it is let go with `None`.
    pub fn place_movie(&mut self, d: &Doc, layer: Id, at: Option<Duration>) {
        if let Some(f) = movie_of(d, layer) {
            self.movies.place(layer, f, at)
        }
    }
    fn run_movies(&mut self, visible: &[(f32, usize)], now: Instant, gpu: &mut Gpu) {
        let there: Vec<(Id, &str)> = visible.iter().flat_map(|v| &self.boards[v.1].films).map(|f| (f.0, f.1.as_str())).collect();
        self.next = None;
        if there.is_empty() {
            return;
        }
        let new: Vec<bool> = there.iter().map(|f| !self.movies.is_ready(f.0, f.1)).collect();
        self.next = self.movies.follow(there.iter().copied(), self.look.calm, gpu).map(|s| now + s);
        // Its page showed its first picture: from now on it is a hole.
        let come: Vec<Id> = there.iter().zip(new).filter(|(f, new)| *new && self.movies.is_ready(f.0, f.1)).map(|(f, _)| f.0).collect();
        for b in self.boards.iter_mut().filter(|b| b.films.iter().any(|f| come.contains(&f.0))) {
            b.rev += 1
        }
    }

    /// In how long to come back although nothing happens: the zoom has to rest a while, a background moves.
    pub fn again_in(&self) -> Option<f32> {
        if self.moving {
            return Some(0.0);
        }
        let rest = (self.scale != self.zoom.0 || self.put_off).then(|| (REST.saturating_sub(self.zoom.1.elapsed())).as_secs_f32() + 0.002);
        let next = self.next.map(|n| n.saturating_duration_since(Instant::now()).as_secs_f32());
        rest.into_iter().chain(next).reduce(f32::min)
    }
    /// Something on screen is not what it will be.
    pub fn is_busy(&self) -> bool {
        self.busy
    }
    /// Something on screen is still being drawn, a zoom that goes on left aside.
    pub fn is_behind(&self) -> bool {
        self.behind
    }
    /// Artboards on screen have not been opened once: their size is a guess.
    pub fn is_waiting(&self) -> bool {
        !self.waiting.is_empty()
    }
    /// Files the pages asked for that are not in the document, since the last time.
    pub fn take_missing(&mut self) -> Vec<String> {
        std::mem::take(&mut self.missing)
    }
    /// Gives the card back every tile: for a document that leaves the screen.
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.index.keys().for_each(|id| self.workers.forget(*id));
        free(self.boards.drain(..).flat_map(|b| b.levels), gpu);
        self.movies.clear(gpu);
        self.index.clear();
        self.laid = stamp();
        self.shown.clear();
        self.page = None
    }
    /// Files arrived: pages are opened again with them.
    pub fn reload(&mut self) {
        self.styles += 1;
        for b in &mut self.boards {
            b.rev += 1;
            b.failed = false
        }
    }

    fn receive(&mut self, gpu: &mut Gpu, start: Instant) -> bool {
        self.late.extend(self.workers.done.try_iter());
        while let Some((worker, done)) = self.late.pop_front() {
            let (id, job) = done.key();
            self.workers.read(worker, job);
            let Some(&i) = self.index.get(&id) else { continue };
            match done {
                Done::Opened { rev, layers, ink, missing, holes, .. } => {
                    let b = &mut self.boards[i];
                    if rev >= b.opened {
                        self.laid = stamp();
                        if let Some(l) = layers.iter().find(|l| l.id == id) {
                            b.own = l.rect
                        }
                        (b.opened, b.layers, b.ink) = (rev, layers, ink);
                        let old = std::mem::take(&mut b.grounds);
                        let since = |h: &Hole| old.iter().find(|o| o.hole.layer == h.layer && o.hole.film == h.film).map_or(rev, |o| o.since);
                        b.grounds = holes.into_iter().map(|h| { let since = since(&h); Live::new(h, since) }).collect();
                        b.html = b.html.take().filter(|h| h.0 != rev)
                    }
                    self.missing.extend(missing)
                }
                Done::Painted { rev, scale, at, w, h, pixels, .. } => {
                    let solid = pixels.as_ref().is_some_and(|p| is_solid(p, w as usize));
                    let picture = match pixels {
                        None => None,
                        Some(p) => {
                            let mut made = gpu.add(w, h, &p);
                            while made.is_none() && self.make_room(gpu) {
                                made = gpu.add(w, h, &p)
                            }
                            // No room at all: it is asked again when some is made.
                            let Some(made) = made else { continue };
                            Some(made)
                        }
                    };
                    let b = &mut self.boards[i];
                    // Painted with its page, before anything asked for it.
                    if scale == self.scale && (rev == b.rev || rev == b.opened) {
                        b.aim(scale, rev)
                    }
                    match b.levels.iter_mut().find(|l| l.rev == rev && l.scale == scale) {
                        Some(l) => {
                            if solid {
                                l.solid.insert(at);
                            } else {
                                l.solid.remove(&at);
                            }
                            if let Some(old) = l.tiles.insert(at, picture).flatten() {
                                gpu.free(old)
                            }
                        }
                        // The zoom or the content went on.
                        None => {
                            if let Some(p) = picture {
                                gpu.free(p)
                            }
                        }
                    }
                }
                Done::Unseen { rev, layers, .. } => {
                    let b = &mut self.boards[i];
                    let shown: HashSet<Id> = b.layers.iter().map(|l| l.id).collect();
                    b.unseen = (rev, layers.iter().filter(|l| !shown.contains(&l.id)).copied().collect())
                }
                Done::Read { rev, layer, letters, .. } => {
                    if self.text == Some(layer) {
                        self.letters = (rev, letters)
                    }
                }
                Done::Traced { rev, layer, path, .. } => {
                    if self.tracing.contains(&layer) {
                        self.traces.insert(layer, (rev, path));
                    }
                }
                Done::Gone { .. } => {
                    let b = &mut self.boards[i];
                    b.opened = 0
                }
                Done::Failed { rev, .. } => {
                    let b = &mut self.boards[i];
                    b.failed = b.rev == rev
                }
            }
            if start.elapsed() > BUDGET {
                return !self.late.is_empty();
            }
        }
        false
    }

    /// Frees the tiles of the artboard that has been out of sight the longest.
    fn make_room(&mut self, gpu: &mut Gpu) -> bool {
        let old = self.boards.iter_mut().filter(|b| b.seen + 1 < self.turn && b.levels.iter().any(|l| l.tiles.values().any(Option::is_some))).min_by_key(|b| b.seen);
        let Some(b) = old else { return false };
        free(b.levels.drain(..), gpu);
        true
    }

    /// Frees the tiles that will not serve: those of another scale or content once the new ones are all
    /// there, then what is out of sight past `KEEP` times the view.
    fn let_go(&mut self, visible: &[(f32, usize)], sight: &Rect, view: f32, gpu: &mut Gpu) {
        for &(_, i) in visible {
            let b = &mut self.boards[i];
            if b.levels.len() > 2 {
                // While the content goes on, what was begun and left would fill the card.
                let shown = level_shown(b, self.scale, sight).map(|l| (l.scale, l.rev));
                let (last, rev) = (b.levels.len() - 1, b.rev);
                let mut i = 0;
                let gone = b.levels.extract_if(.., |l| {
                    i += 1;
                    i <= last && l.rev != rev && Some((l.scale, l.rev)) != shown
                });
                free(gone, gpu)
            }
            let Some(l) = b.levels.last() else { continue };
            if b.levels.len() == 1 || l.rev != b.rev || l.scale != self.scale || !is_whole(b, l, sight) {
                continue;
            }
            let old = b.levels.len() - 1;
            free(b.levels.drain(..old), gpu)
        }
        let keep = (view * KEEP) as u64 + SPARE;
        while gpu.picture_texels() > keep && self.make_room(gpu) {}
        if self.busy {
            return;
        }
        // A long artboard: its tiles far from what is in sight.
        if gpu.picture_texels() > keep {
            let near = sight.grown(sight.w.max(sight.h) / 2.0);
            for &(_, i) in visible {
                let b = &mut self.boards[i];
                let mut levels = std::mem::take(&mut b.levels);
                for l in &mut levels {
                    let stay: HashSet<_> = tiles_of(b, l.scale, &near).collect();
                    l.tiles.retain(|at, t| {
                        let stays = stay.contains(at);
                        if let (false, Some(p)) = (stays, &t) {
                            gpu.free(*p)
                        }
                        stays
                    })
                }
                b.levels = levels
            }
        }
        gpu.tidy()
    }

    /// The tiles that show each artboard, in physical pixels.
    fn choose(&mut self, cam: &Camera, scale: f32, visible: &[(f32, usize)], sight: &Rect) {
        self.shown.clear();
        self.waiting.clear();
        let k = cam.zoom * scale;
        let mut order: Vec<usize> = visible.iter().map(|v| v.1).collect();
        order.sort_unstable();
        let mut layered: Vec<(usize, Shown)> = vec![];
        for i in order {
            let b = &self.boards[i];
            let corner = (((b.place.0 - cam.x) * k).round(), ((b.place.1 - cam.y) * k).round());
            if b.opened == 0 && b.levels.is_empty() {
                self.waiting.push(Rect::new(corner.0, corner.1, b.own.w * k, b.own.h * k));
                continue;
            }
            let Some(l) = level_shown(b, self.scale, sight) else { continue };
            let stretch = k / l.scale;
            for (at, t) in &l.tiles {
                let Some(p) = t else { continue };
                let [x, y, _, _] = tile_rect(b, l.scale, *at);
                let cut = at.2.checked_sub(1).and_then(|i| b.grounds.get(i)).map(|g| behind(g.hole.seen.scaled(k), stretch).moved(corner.0, corner.1));
                let rect = Rect::new(corner.0 + x as f32 * stretch, corner.1 + y as f32 * stretch, p.w as f32 * stretch, p.h as f32 * stretch);
                layered.push((if at.2 == 0 { usize::MAX } else { at.2 * 2 }, Shown::Tile { rect, picture: *p, cut }))
            }
            // Each background over what is under it, then the page, which leaves them seen.
            layered.extend((0..b.grounds.len()).filter(|of| b.grounds[*of].hole.film.is_none() || b.grounds[*of].since <= l.rev).map(|of| (of * 2 + 3, Shown::Ground { board: i, of, corner, zoom: k })));
            if !b.grounds.is_empty() {
                layered.sort_by_key(|s| s.0)
            }
            self.shown.extend(layered.drain(..).map(|s| s.1))
        }
    }

    /// Draws what `prepare` chose, the view's corner at `(x, y)` in points.
    pub fn draw(&self, scene: &mut Scene, x: f32, y: f32, paper: kalka_gfx::Color) {
        let k = 1.0 / scene.scale;
        let (x, y) = ((x * scene.scale).round() * k, (y * scene.scale).round() * k);
        for r in &self.waiting {
            scene.fill(r.scaled(k).moved(x, y), paper)
        }
        for s in &self.shown {
            match *s {
                Shown::Tile { rect, picture, cut } => {
                    let r = rect.scaled(k).moved(x, y);
                    if let Some(c) = cut {
                        scene.push_clip(c.scaled(k).moved(x, y))
                    }
                    if self.look.pixels.is_some() { scene.pixels(r, picture) } else { scene.image(r, picture, 0.0, 1.0) }
                    if cut.is_some() {
                        scene.pop_clip()
                    }
                }
                Shown::Ground { board, of, corner, zoom } => {
                    let g = &self.boards[board].grounds[of];
                    if g.hole.film.is_some() {
                        g.hole.play(scene, &self.movies, (x + corner.0 * k, y + corner.1 * k), zoom * k)
                    } else if let Some(shade) = shown_in(g, &self.look) {
                        let time = if self.look.calm { 0.0 } else { self.clocks.get(&g.hole.layer).copied().unwrap_or(0.0) };
                        g.hole.draw(scene, shade, time, (x + corner.0 * k, y + corner.1 * k), zoom * k)
                    }
                }
            }
        }
    }

    // ---- reading

    /// Every artboard and where it is on the canvas, the last over the others.
    pub fn boards(&self) -> impl DoubleEndedIterator<Item = (Id, Rect)> + '_ {
        self.boards.iter().map(|b| (b.id, b.rect()))
    }
    /// The layers of an artboard in the order they are painted, from its corner.
    pub fn layers(&self, board: Id) -> &[Layer] {
        self.index.get(&board).map_or(&[], |i| &self.boards[*i].layers)
    }
    /// Where the hidden layers in sight would stand on the canvas, while outlines ask for them.
    pub fn unseen(&self) -> impl Iterator<Item = Layer> + '_ {
        let on = self.look.outlines.as_ref().is_some_and(|o| o.hidden);
        self.boards.iter().filter(move |b| on && b.seen == self.turn).flat_map(|b| b.unseen.1.iter().map(|l| Layer { id: l.id, rect: l.rect.moved(b.place.0, b.place.1) }))
    }
    /// The letters of the text given to `read`, from the corner of its artboard: those of a moment ago
    /// until the last ones come.
    pub fn letters(&self) -> &[Letters] {
        &self.letters.1
    }
    /// Another number when a layer may be somewhere else.
    pub fn laid(&self) -> u64 {
        self.laid
    }
    /// Where a layer is on the canvas.
    pub fn rect_of(&self, d: &Doc, id: Id) -> Option<Rect> {
        let b = &self.boards[*self.index.get(&d.artboard_of(id)?)?];
        if b.id == id {
            return Some(b.rect());
        }
        Some(b.layers.iter().find(|l| l.id == id)?.rect.moved(b.place.0, b.place.1))
    }
    /// The layers right in another, with where they stand on the canvas: at once, as `rect_of` looks for its
    /// layer through the whole artboard.
    pub fn rects_in<'a>(&'a self, d: &'a Doc, parent: Id) -> impl Iterator<Item = (Id, Rect)> + 'a {
        let board = d.artboard_of(parent).and_then(|b| self.index.get(&b)).map(|i| &self.boards[*i]);
        board.into_iter().flat_map(move |b| b.layers.iter().filter(move |l| d.node(l.id).parent() == parent).map(|l| (l.id, l.rect.moved(b.place.0, b.place.1))))
    }
    /// The layers under a point of the canvas, the one on top first. Those thinner than a hand is steady
    /// are hit from as far as `thin`.
    pub fn hits(&self, x: f32, y: f32, thin: f32) -> Vec<Id> {
        let near = |r: Rect, x: f32, y: f32| r.holds(x, y) || r.w.min(r.h) < thin && r.grown(thin).holds(x, y);
        for b in self.boards.iter().rev() {
            if !near(b.reach(), x, y) {
                continue;
            }
            let (px, py) = (x - b.place.0, y - b.place.1);
            let v: Vec<Id> = b.layers.iter().rev().filter(|l| near(l.rect, px, py)).map(|l| l.id).collect();
            if !v.is_empty() {
                return v;
            }
            if near(b.rect(), x, y) {
                return vec![b.id];
            }
        }
        vec![]
    }
    /// All there is, on the canvas.
    pub fn bounds(&self) -> Option<Rect> {
        self.boards.iter().map(Board::rect).reduce(|a, b| a.around(&b))
    }
}

/// How many artboards of a pile are drawn when each lets the next be seen, by its round corners say.
const DEEP: usize = 16;
/// Nothing is seen through a tile. Its outer pixels do not count: an artboard rarely ends on a whole one.
fn is_solid(pixels: &[u8], w: usize) -> bool {
    let rows = pixels.len() / (w * 4);
    pixels.chunks_exact(w * 4).take(rows.saturating_sub(1)).skip(1).all(|r| r.chunks_exact(4).take(w.saturating_sub(1)).skip(1).all(|p| p[3] == 255))
}
/// The level wanted once it is whole, what there was meanwhile.
fn level_shown<'a>(b: &'a Board, scale: f32, sight: &Rect) -> Option<&'a Level> {
    let now = b.levels.last().filter(|l| l.rev == b.rev && l.scale == scale && is_whole(b, l, sight));
    now.or_else(|| b.levels.iter().rev().find(|l| is_whole(b, l, sight))).or_else(|| b.levels.iter().rev().max_by_key(|l| l.tiles.len()))
}
fn is_whole(b: &Board, l: &Level, sight: &Rect) -> bool {
    tiles_of(b, l.scale, sight).all(|t| l.tiles.contains_key(&t))
}
fn free(levels: impl IntoIterator<Item = Level>, gpu: &mut Gpu) {
    for p in levels.into_iter().flat_map(|l| l.tiles.into_values()).flatten() {
        gpu.free(p)
    }
}

/// The scale tiles are drawn at for a zoom: the same, so that they are sharp. Far away, where words
/// cannot be read, one scale serves until half of it: the whole page is not drawn again at each zoom.
fn level_of(zoom: f32) -> f32 {
    if zoom >= 0.3 { zoom } else { (zoom / 0.3).log2().ceil().exp2() * 0.3 }
}

/// The rectangle that holds both.
fn both(a: &Rect, b: &Rect) -> Rect {
    let (x, y) = (a.x.min(b.x), a.y.min(b.y));
    Rect::new(x, y, a.right().max(b.right()) - x, a.bottom().max(b.bottom()) - y)
}

/// How many times larger than drawn a page may be shown at a zoom that goes on.
fn most_blurred(zoom: f32) -> f32 {
    if zoom >= READABLE { LEAST_BLURRED } else { MOST_BLURRED }
}

/// Asks for the page of an artboard, and what is in `sight` of it. Gives how much HTML it is.
#[allow(clippy::too_many_arguments)]
fn ask(b: &mut Board, d: &Doc, styles: u64, tried: u64, look: &Look, movies: &Movies, scale: f32, sight: Option<&Rect>, jobs: &mut VecDeque<Job>) -> usize {
    let (w, h) = asked_size(d, b.id);
    let w = look.as_if.wide.filter(|w| w.0 == b.id).map(|w| w.1).or(w);
    let html = match &b.html {
        Some((rev, html)) if *rev == b.rev => html.clone(),
        _ => {
            let lines = look.outlines.as_ref().filter(|o| o.concerns(|i| d.artboard_of(i) == Some(b.id)));
            let films = RefCell::default();
            let ready = |id: Id, f: &str| movies.is_ready(id, f);
            let mut sheet = lines.map(|o| o.sheet(scale)).unwrap_or_default();
            if let Some(f) = look.font.as_ref().filter(|f| f.of.iter().any(|i| d.artboard_of(*i) == Some(b.id))) {
                sheet += &f.sheet(tried)
            }
            let html = page_with(d, b.id, styles, &Extra { sheet, unhide: false, as_if: look.as_if.within(d, b.id), grounds: Grounds::Hole, movies: Films::Holes(&ready, &films) });
            b.films = films.into_inner();
            html.into()
        }
    };
    b.html = Some((b.rev, html.clone()));
    let then = sight.map(|s| Then { scale, sight: s.moved(-b.place.0, -b.place.1) });
    let size = html.len();
    jobs.push_back(Job::Open { board: b.id, rev: b.rev, html, size: (w.unwrap_or(1440.0), h.unwrap_or(900.0)), then });
    size
}

/// Asks for the tiles in sight that are missing. `true` when there are.
fn want(b: &mut Board, scale: f32, rev: u64, sight: &Rect, jobs: &mut VecDeque<Job>) -> bool {
    if b.failed {
        return false;
    }
    b.aim(scale, rev);
    let l = b.levels.last().expect("just aimed at");
    let mut missing = false;
    for at in tiles_of(b, scale, sight) {
        if !l.tiles.contains_key(&at) {
            missing = true;
            jobs.push_back(Job::Paint { board: b.id, rev, scale, at, rect: tile_rect(b, scale, at) })
        }
    }
    missing
}

/// Where what is under a hole is drawn: the edge of the hole is see-through on a pixel of the page, `stretch` of the
/// window, and what is behind the artboard would be seen through it.
fn behind(seen: Rect, stretch: f32) -> Rect {
    let by = stretch.max(1.0) + 1.0;
    let (x, y) = ((seen.x - by).floor(), (seen.y - by).floor());
    Rect::new(x, y, (seen.x + seen.w + by).ceil() - x, (seen.y + seen.h + by).ceil() - y)
}
fn pixels_of(b: &Board, scale: f32) -> [i32; 4] {
    pixels(reach(b.own, b.ink), scale)
}

/// The tiles of an artboard that are in sight, from its first pixel.
fn tiles_of(b: &Board, scale: f32, sight: &Rect) -> impl Iterator<Item = At> + use<> {
    let all = pixels_of(b, scale);
    let s = sight.moved(-b.place.0, -b.place.1).scaled(scale);
    let [x0, y0, x1, y1] = tiles_in(all, s);
    let page = (y0..=y1).flat_map(move |y| (x0..=x1).map(move |x| (x, y, 0)));
    // Under a hole, only where it is seen.
    let of = |(i, g): (usize, &Live)| {
        let [x2, y2, x3, y3] = tiles_in(all, behind(g.hole.seen.scaled(scale), 1.0));
        let (x2, y2, x3, y3) = (x2.max(x0), y2.max(y0), x3.min(x1), y3.min(y1));
        (y2..=y3).flat_map(move |y| (x2..=x3).map(move |x| (x, y, i + 1)))
    };
    let under: Vec<At> = b.grounds.iter().enumerate().filter(|(_, g)| g.clear).flat_map(of).collect();
    page.chain(under)
}

fn tile_rect(b: &Board, scale: f32, at: At) -> [i32; 4] {
    tile(pixels_of(b, scale), at)
}
