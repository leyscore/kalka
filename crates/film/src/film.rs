// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pictures of the frames that play: which there are, which are wanted, and drawing them.
use crate::fade::{Fade, How, apart, fit};
use crate::pose::{Cell, Cuts, Frame, Laid, Now, Nudge, Put, Scrolled, hash, sheets, turned};
use crate::reel::Reels;
use crate::work::{Cut, Done, Job, Key, Look, Name, Rest, Source, Workers};
use crate::touch::{State, Touch};
use crate::turn;
use kalka_canvas::{AsIf, Grounds, LAYER, Letters, Load, Sheets, Wake, as_if_sheet, asked_size, page_as, with_sheets};
use kalka_doc::{Change, Cursor, Doc, Id, Sheet};
use kalka_gfx::{Gpu, Picture, Rect, Scene, Spot};
use kalka_proto::keys::Moves;
use kalka_proto::motion::Hover;
use kalka_proto::pieces;
use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

const TILE: i32 = 512;
/// How many times the view the pictures may cover, and what is added to it for a small window: 32 MB.
const KEEP: f32 = 6.0;
const SPARE: u64 = 8 << 20;

/// A picture to place.
#[derive(Clone)]
pub(crate) struct Plate {
    pub at: usize,
    pub inside: bool,
    pub key: Key,
    pub cut: Arc<Cut>,
    /// The same with other looks, for what is not only a matter of place.
    looks: Vec<(Look, Key, Arc<Cut>)>,
}
/// A frame cut into pictures.
pub(crate) struct Cast {
    pub frame: Arc<Frame>,
    /// What it was cut for: the version, the scale, the layers that move.
    pub of: (u64, u32, u64),
    /// The version of its page.
    pub source: Arc<Source>,
    pub plates: Vec<Plate>,
}
struct Roll {
    source: Arc<Source>,
    html: u64,
    /// The document changed since.
    stale: bool,
    laid: Vec<Laid>,
    /// The last version laid out, and its number.
    frame: Option<(u64, Arc<Frame>)>,
    failed: bool,
    /// What it was drawn as if, under the pointer, and the rules it has for that.
    on: Vec<(Id, String)>,
    touch: Option<Touch>,
    now: Option<Cast>,
    next: Option<Cast>,
    /// The letters of the layer typed in, in the versions of the page that show or will.
    letters: Vec<(u64, Id, Vec<Letters>)>,
    /// The next version does not come at once, and how.
    wants: Option<How>,
    /// The layers on their way to it, once it is laid out, and to the one drawn.
    coming: Option<(u64, Vec<Fade>)>,
    fades: Vec<Fade>,
    /// The layers that stay turned or sized, painted that way: a picture that is turned is a little blurred.
    stays: Vec<Stay>,
}
struct Stay {
    /// Of the plates drawn.
    of: Key,
    rest: Rest,
    since: f64,
    key: Key,
    cut: Arc<Cut>,
    there: bool,
    failed: bool,
}
/// How long a layer keeps its turn and its size before it is painted that way, in seconds.
const SETTLES: f64 = 0.1;
#[derive(Default)]
struct Painted {
    /// What it covers at its scale; `None` until it is known.
    ink: Option<[i32; 4]>,
    /// In one picture.
    whole: bool,
    tiles: HashMap<(i32, i32), (Option<Picture>, u64)>,
    failed: bool,
    /// See `Done::Sheet`.
    off: (f32, f32),
}
impl Painted {
    fn tile(&self, at: (i32, i32)) -> [i32; 4] {
        let [x, y, w, h] = self.ink.unwrap_or_default();
        if self.whole {
            return [x, y, w, h];
        }
        let (dx, dy) = (at.0 * TILE, at.1 * TILE);
        [x + dx, y + dy, (w - dx).min(TILE), (h - dy).min(TILE)]
    }
    /// The tiles that touch a part of it, in its pixels.
    fn over(&self, r: &Rect) -> Vec<(i32, i32)> {
        let [x, y, w, h] = self.ink.unwrap_or_default();
        let all = Rect::new(x as f32, y as f32, w as f32, h as f32).cut(r);
        if w <= 0 || h <= 0 || all.is_empty() {
            return vec![];
        }
        if self.whole {
            return vec![(0, 0)];
        }
        let of = |v: f32, from: i32| (v as i32 - from).div_euclid(TILE);
        let (i0, j0, i1, j1) = (of(all.x, x), of(all.y, y), of((all.right() - 0.01).max(all.x), x), of((all.bottom() - 0.01).max(all.y), y));
        (j0..=j1).flat_map(|j| (i0..=i1).map(move |i| (i, j))).collect()
    }
}

/// What a layer is drawn with that no place or opacity says.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Wear {
    /// In pixels.
    Blur(f32),
    /// Painted as at a moment of its keys.
    At(f32),
}
impl Wear {
    pub fn of(m: &Moves, ms: f32, blur: f32) -> Option<Wear> {
        if m.repaints().is_some() { Some(Wear::At(m.folded(ms))) } else { (blur > 0.0).then_some(Wear::Blur(blur)) }
    }
}

/// How a frame is shown, for its pictures.
pub(crate) struct Showing<'a> {
    pub apart: &'a [(usize, Rect)],
    pub scrolls: &'a [Scrolled],
    pub outer: Scrolled,
    /// Where it is, once at rest.
    pub first: Put,
    /// Where its layers are now, of the frame `current` gives.
    pub puts: &'a [Put],
    /// Its animations have not begun or are not over: their looks are wanted.
    pub plays: bool,
    pub now: f64,
}

pub(crate) struct Film {
    workers: Workers,
    rolls: HashMap<Id, Roll>,
    painted: HashMap<Key, Painted>,
    cursor: Option<Cursor>,
    /// A frame came to be shown during this turn, after it was said where its layers go.
    came: bool,
    /// The document's stylesheets as they are now, for the workers, and how often they changed.
    sheets: Sheets,
    /// The same as the document has them.
    given: Vec<Sheet>,
    styles: u64,
    turn: u64,
    /// What is wanted first, then what may be soon.
    jobs: VecDeque<Job>,
    later: VecDeque<Job>,
}

impl Film {
    pub fn new(load: Load, wake: Wake) -> Film {
        let sheets = Sheets::default();
        Film { workers: Workers::new(with_sheets(load, sheets.clone()), wake), sheets, given: vec![], rolls: HashMap::new(), painted: HashMap::new(), cursor: None, came: false, styles: 0, turn: 0, jobs: VecDeque::new(), later: VecDeque::new() }
    }

    fn take_sheets(&mut self, d: &Doc) {
        if let Ok(mut had) = self.sheets.write()
            && self.given != d.shown_sheets()
        {
            self.given = d.shown_sheets().to_vec();
            // Read for the layers under the pointer: they say so by an attribute.
            *had = d.shown_sheets().iter().map(|s| Sheet { file: s.file.clone(), css: turn::named(&as_if_sheet(&s.css)).into() }).collect();
            self.styles += 1;
        }
    }
    /// Another document comes, with the same layers under the same ids: every frame is read again. One
    /// that is the same keeps its pictures.
    pub fn read_again(&mut self) {
        self.cursor = None;
        self.rolls.values_mut().for_each(|r| (r.stale, r.touch) = (true, None))
    }
    /// The document as it was last read.
    pub fn has_read(&self, d: &Doc) -> bool {
        self.cursor == Some(d.cursor())
    }
    /// Starts a turn: follows the document and takes what the workers did.
    pub fn begin(&mut self, d: &Doc, gpu: &mut Gpu) {
        self.turn += 1;
        self.came = false;
        let now = d.cursor();
        if self.cursor != Some(now) {
            let changes = self.cursor.map_or(&[][..], |c| d.changes_since(c));
            if self.cursor.is_none() || changes.iter().any(|c| matches!(c, Change::All | Change::TextFile)) {
                self.take_sheets(d)
            }
            if changes.iter().any(|c| !matches!(c, Change::Placed(_))) {
                self.rolls.values_mut().for_each(|r| (r.stale, r.touch) = (true, None))
            }
            self.cursor = Some(now)
        }
        while let Ok((name, done)) = self.workers.done.try_recv() {
            self.workers.read(name);
            self.take(d, name, done, gpu)
        }
    }
    fn take(&mut self, d: &Doc, name: Name, done: Done, gpu: &mut Gpu) {
        match name {
            Name::Lay(id, rev) => {
                let Some(r) = self.rolls.get_mut(&id).filter(|r| r.source.rev == rev) else { return };
                match done {
                    Done::Laid(laid) => {
                        r.laid = laid;
                        r.lay_out(d, id)
                    }
                    _ => r.failed = true,
                }
            }
            Name::Read(id, rev, layer) => {
                let Some(r) = self.rolls.get_mut(&id).filter(|r| r.source.rev == rev) else { return };
                let shown = r.now.as_ref().map(|c| c.source.rev);
                r.letters.retain(|l| Some(l.0) == shown && l.0 != rev);
                // An engine that failed on it is not asked again.
                r.letters.push((rev, layer, if let Done::Letters(l) = done { l } else { vec![] }))
            }
            Name::Sheet(k) => {
                let p = self.painted.entry(k).or_default();
                match done {
                    Done::Sheet { ink, whole, off } => {
                        (p.ink, p.off) = (Some(ink), off);
                        if let Some(px) = whole {
                            p.whole = true;
                            let pic = px.and_then(|px| gpu.add(ink[2] as u32, ink[3] as u32, &px));
                            if let Some((Some(old), _)) = p.tiles.insert((0, 0), (pic, self.turn)) {
                                gpu.free(old)
                            }
                        }
                    }
                    _ => p.failed = true,
                }
            }
            Name::Tile(k, at) => {
                let Some(p) = self.painted.get_mut(&k) else { return };
                let pic = match done {
                    Done::Tile { size, pixels } => pixels.and_then(|px| gpu.add(size.0 as u32, size.1 as u32, &px)),
                    _ => None,
                };
                if let Some((Some(old), _)) = p.tiles.insert(at, (pic, self.turn)) {
                    gpu.free(old)
                }
            }
        }
    }

    /// Has a frame asked for look as its rules say for what the pointer and the keyboard are on.
    pub fn touch(&mut self, d: &Doc, id: Id, now: &State) {
        let Some(r) = self.rolls.get_mut(&id) else { return };
        let on = if now.under.is_empty() && now.focus.is_none() { vec![] } else { r.touch.get_or_insert_with(|| Touch::of(d, id)).on(d, now) };
        if on != r.on {
            r.on = on;
            r.stale = true;
            r.wants.get_or_insert(How::Rules);
        }
    }
    /// The page of a frame says itself how this one looks with the keyboard.
    pub fn shows_focus(&self, d: &Doc, frame: Id, id: Id) -> bool {
        self.rolls.get(&frame).and_then(|r| r.touch.as_ref()).is_some_and(|t| t.shows_focus(d, id))
    }
    /// What changes in a frame follows the transitions of its page.
    pub fn soften(&mut self, id: Id) {
        if let Some(r) = self.rolls.get_mut(&id) {
            r.wants.get_or_insert(How::Rules);
        }
    }
    /// Asks for a frame, or for its new version.
    pub fn ask(&mut self, d: &Doc, id: Id) {
        let styles = self.styles;
        let r = match self.rolls.get_mut(&id) {
            Some(r) if !r.stale => {
                // What it wanted another way has come.
                if self.cursor == Some(d.cursor()) && r.is_drawn() {
                    r.wants = None
                }
                r
            }
            had => {
                let as_if = AsIf { on: had.as_ref().map_or(vec![], |r| r.on.clone()), ..AsIf::default() };
                let (html, cuts) = in_pieces(d, id, page_as(d, id, styles, Grounds::Apart, &as_if));
                let of = hash(&html);
                match had {
                    // Perhaps only what the page does not say: how it scrolls, what it does under the pointer.
                    Some(r) if r.html == of => {
                        r.stale = false;
                        if !r.laid.is_empty() {
                            r.lay_out(d, id)
                        }
                        r
                    }
                    had => {
                        let (w, h) = asked_size(d, id);
                        let rev = had.as_ref().map_or(1, |r| r.source.rev + 1);
                        let source = Arc::new(Source { frame: id, rev, html, size: (w.unwrap_or(1440.0), h.unwrap_or(900.0)), on: as_if.on, still: d.walk(id).filter(|i| kalka_proto::css::is_keyed(d, *i)).collect(), cuts });
                        match had {
                            Some(r) => {
                                (r.source, r.html, r.stale, r.failed) = (source, of, false, false);
                                r.laid.clear();
                                r
                            }
                            None => self.rolls.entry(id).or_insert(Roll { source, html: of, stale: false, laid: vec![], frame: None, failed: false, on: vec![], touch: None, now: None, next: None, letters: vec![], wants: None, coming: None, fades: vec![], stays: vec![] }),
                        }
                    }
                }
            }
        };
        if r.laid.is_empty() && !r.failed {
            self.jobs.push_back(Job::Lay(r.source.clone()))
        }
    }
    /// Asks for the letters of a layer of a frame.
    pub fn read_letters(&mut self, id: Id, layer: Id) {
        if let Some(r) = self.rolls.get(&id).filter(|r| !r.failed && !r.letters.iter().any(|l| (l.0, l.1) == (r.source.rev, layer))) {
            self.jobs.push_back(Job::Read(r.source.clone(), layer))
        }
    }
    /// The letters of a layer in the version drawn, or in the one before while they are read.
    pub fn letters(&self, id: Id, layer: Id) -> Option<&[Letters]> {
        let r = self.rolls.get(&id)?;
        let shown = r.now.as_ref()?.source.rev;
        let mut all = r.letters.iter().filter(|l| l.1 == layer);
        all.clone().find(|l| l.0 == shown).or_else(|| all.next_back()).map(|l| &*l.2)
    }
    /// The letters of the last version are known, or never will be.
    pub fn has_letters(&self, id: Id, layer: Id) -> bool {
        self.rolls.get(&id).is_some_and(|r| r.failed || r.letters.iter().any(|l| (l.0, l.1) == (r.source.rev, layer)))
    }
    /// The last version of a frame laid out.
    pub fn laid(&self, id: Id) -> Option<&Arc<Frame>> {
        Some(&self.rolls.get(&id)?.frame.as_ref()?.1)
    }
    /// The version drawn.
    pub fn current(&self, id: Id) -> Option<&Arc<Frame>> {
        Some(&self.rolls.get(&id)?.now.as_ref()?.frame)
    }
    /// The layout of a frame as it was last asked for.
    pub fn laid_now(&self, id: Id) -> Option<&Arc<Frame>> {
        let r = self.rolls.get(&id).filter(|r| !r.stale && !r.failed)?;
        r.frame.as_ref().filter(|f| f.0 == r.source.rev).map(|f| &f.1)
    }
    /// The version drawn is the last one.
    pub fn is_fresh(&self, id: Id) -> bool {
        self.rolls.get(&id).is_some_and(|r| r.failed || !r.stale && r.now.as_ref().is_some_and(|c| c.source.rev == r.source.rev) && r.fades.is_empty())
    }
    pub fn has_failed(&self, id: Id) -> bool {
        self.rolls.get(&id).is_some_and(|r| r.failed)
    }

    /// The next version of a frame comes as said, not at once.
    pub fn change(&mut self, id: Id, how: How) {
        if let Some(r) = self.rolls.get_mut(&id) {
            r.wants = Some(how)
        }
    }
    /// A layer of a frame is on its way to its new look.
    pub fn is_turning(&self) -> bool {
        self.rolls.values().any(|r| !r.fades.is_empty())
    }
    /// How far the layers of a frame are from their place; empty when they are there.
    pub fn nudges(&self, id: Id, now: f64) -> Vec<Nudge> {
        let Some((r, c)) = self.rolls.get(&id).and_then(|r| Some((r, r.now.as_ref()?))).filter(|r| !r.0.fades.is_empty()) else { return vec![] };
        let mut out = vec![Nudge::NONE; c.frame.cells.len()];
        for f in &r.fades {
            if let Some(i) = c.frame.at(f.id) {
                out[i] = f.nudge(now)
            }
        }
        out
    }

    /// Asks for the pictures of a frame, where they are seen. Says whether it shows as it should.
    /// `soon` is for one that may only be shown later.
    pub fn tend(&mut self, id: Id, s: &Showing, scale: f32, sight: Rect, soon: bool) -> bool {
        let Some(mut r) = self.rolls.remove(&id) else { return false };
        let Some((rev, frame)) = r.frame.clone() else {
            self.rolls.insert(id, r);
            return false;
        };
        if r.fades.iter().all(|f| f.is_over(s.now)) {
            r.fades.clear()
        }
        r.turn(rev, &frame, s.now);
        let fades = r.coming.as_ref().filter(|c| c.0 == rev).map_or(&r.fades, |c| &c.1);
        let mut cuts = apart(&frame, fades);
        cuts.extend(s.apart.iter().filter(|a| fades.is_empty() || !fades.iter().any(|f| frame.at(f.id) == Some(a.0))));
        cuts.sort_by_key(|a| a.0);
        let of = (rev, scale.to_bits(), hash(&cuts.iter().map(|a| a.0).collect::<Vec<_>>()));
        if r.now.as_ref().is_some_and(|c| c.of == of) {
            r.next = None
        } else if r.next.as_ref().is_none_or(|c| c.of != of) && (r.wants.is_none() || !r.laid.is_empty()) {
            // One that comes in its own way waits for its layout: its pictures would be ahead of it.
            r.next = Some(cast(&frame, &r.source, of, &cuts))
        }
        let mut set = r.next.is_none();
        if let Some(c) = &r.next {
            let rest = c.frame.pose(&Now { scrolls: s.scrolls, ..Now::default() }, s.outer, s.first);
            let mut there = self.want(&r.source, c, &rest, s, sight, soon);
            if let (Some((_, fades)), Some(old)) = (&r.coming, &r.now) {
                let was = old.frame.pose(&Now { scrolls: s.scrolls, ..Now::default() }, s.outer, s.first);
                there &= self.want_old(fades, &old.frame, &was, sight, soon)
            }
            if there {
                r.now = r.next.take();
                self.came = true;
                // Without a new version, those on their way go on.
                match r.coming.take() {
                    Some((_, fades)) => {
                        r.fades = fades;
                        r.fades.iter_mut().filter(|f| f.since.is_none()).for_each(|f| f.since = Some(s.now))
                    }
                    None if r.now.as_ref().is_some_and(|c| r.fades.iter().any(|f| c.frame.at(f.id).is_none_or(|i| c.frame.cells[i].rect != f.to()))) => r.fades.clear(),
                    None => {}
                }
                if !r.stale && r.is_drawn() {
                    r.wants = None
                }
                set = true
            }
        }
        // The puts given are of the frame drawn before.
        if let Some(c) = r.now.as_ref().filter(|c| c.plates.iter().all(|p| p.key.rev == r.source.rev) && s.puts.len() == c.frame.cells.len()) {
            self.want(&r.source, c, s.puts, s, sight, soon);
            let mut had = std::mem::take(&mut r.stays);
            for (p, put) in c.plates.iter().filter(|p| !p.inside).map(|p| (p, p.put(&c.frame, s.puts, s.scrolls))) {
                let size = f32::from_bits(p.key.scale) / scale;
                let plain = put.turn == 0.0 && (put.sx - size).abs() < 1e-3 && (put.sy - size).abs() < 1e-3;
                if plain || put.opacity <= 0.001 || put.clip.is_empty() || put.sx <= 0.01 || put.sy <= 0.01 || p.looks.iter().any(|l| matches!(l.0, Look::At(_))) {
                    continue;
                }
                let rest = Rest::of(&put);
                let mut stay = match had.iter().position(|h| h.of == p.key && h.rest == rest) {
                    Some(i) => had.swap_remove(i),
                    None => {
                        let cut = Cut { look: Look::Rest, css: rest.css(), rest: Some(rest), ..(*p.cut).clone() };
                        let key = Key { cut: hash(&cut), scale: scale.to_bits(), ..p.key };
                        Stay { of: p.key, rest, since: s.now, key, cut: Arc::new(cut), there: false, failed: false }
                    }
                };
                if s.now - stay.since >= SETTLES && !stay.failed {
                    let put = self.stayed(&stay.key, &put);
                    let see = if put.clip.cut(&sight).is_empty() { sight } else { put.clip.cut(&sight) };
                    stay.there = self.need(&r.source, stay.key, &stay.cut, &put, see, false, true);
                    stay.failed = self.painted.get(&stay.key).is_some_and(|p| p.failed)
                }
                r.stays.push(stay)
            }
        }
        self.rolls.insert(id, r);
        set
    }
    /// Where the picture of a layer that stays turned goes: the turn and the size are in it.
    fn stayed(&self, key: &Key, put: &Put) -> Put {
        let (x, y) = self.painted.get(key).map_or((0.0, 0.0), |p| p.off);
        Put { tx: put.tx - x, ty: put.ty - y, sx: 1.0, sy: 1.0, turn: 0.0, ..*put }
    }
    /// What came during this turn is only drawn at the next one.
    pub fn has_come(&self) -> bool {
        self.came
    }
    /// A layer has just stopped: its picture is on its way.
    pub fn is_settling(&self) -> bool {
        self.rolls.values().flat_map(|r| &r.stays).any(|s| !s.there && !s.failed)
    }
    /// Asks for what is missing of the pictures in sight. Says whether nothing was.
    fn want(&mut self, source: &Arc<Source>, c: &Cast, puts: &[Put], s: &Showing, sight: Rect, soon: bool) -> bool {
        let mut there = true;
        for p in &c.plates {
            let put = p.put(&c.frame, puts, s.scrolls);
            let see = if put.clip.cut(&sight).is_empty() { sight } else { put.clip.cut(&sight) };
            there &= self.need(source, p.key, &p.cut, &put, see, false, soon);
            // What scrolls into sight next.
            self.need(source, p.key, &p.cut, &put, see, true, true);
            if s.plays {
                for (look, key, cut) in &p.looks {
                    let all = self.need(source, *key, cut, &put, see, false, soon || *look == Look::Bright);
                    there &= all || *look == Look::Bright
                }
            }
        }
        there
    }
    /// The same for the old pictures of the layers on their way.
    fn want_old(&mut self, fades: &[Fade], f: &Frame, puts: &[Put], sight: Rect, soon: bool) -> bool {
        let mut there = true;
        for a in fades.iter().filter(|a| a.since.is_none()) {
            let put = f.at(a.id).and_then(|i| puts.get(i)).or(puts.first());
            for (_, key, cut) in &a.plates {
                there &= put.is_none_or(|p| self.need(&a.source, *key, cut, p, sight, false, soon))
            }
        }
        there
    }
    #[expect(clippy::too_many_arguments)]
    fn need(&mut self, source: &Arc<Source>, key: Key, cut: &Arc<Cut>, put: &Put, see: Rect, wider: bool, soon: bool) -> bool {
        let jobs = if soon { &mut self.later } else { &mut self.jobs };
        let p = self.painted.entry(key).or_default();
        if p.failed {
            return true;
        }
        if p.ink.is_none() {
            if !wider {
                jobs.push_back(Job::Sheet(source.clone(), key, cut.clone()))
            }
            return false;
        }
        let k = key.scale();
        let see = if wider { see.grown(see.h * 0.6) } else { see };
        let (sx, sy) = (put.sx.max(0.01), put.sy.max(0.01));
        let here = Rect::new((see.x - put.tx) / sx * k, (see.y - put.ty) / sy * k, see.w / sx * k, see.h / sy * k);
        // A turned one is not cut finely: all of it.
        let here = if put.turn == 0.0 { here } else { Rect::new(-1e7, -1e7, 2e7, 2e7) };
        let mut there = true;
        for at in p.over(&here) {
            match p.tiles.get_mut(&at) {
                Some(t) => t.1 = self.turn,
                None => {
                    there = false;
                    // A whole picture let go is painted again as one.
                    jobs.push_back(if p.whole { Job::Sheet(source.clone(), key, cut.clone()) } else { Job::Tile(source.clone(), key, cut.clone(), at, p.tile(at)) })
                }
            }
        }
        there
    }

    /// Ends a turn: gives the workers what is wanted and lets go what is not. `view` is how many physical
    /// pixels it covers.
    pub fn finish(&mut self, view: f32, gpu: &mut Gpu) {
        self.jobs.append(&mut self.later);
        self.workers.give(std::mem::take(&mut self.jobs));
        let rolls = &self.rolls;
        // Pictures of a version or a scale nothing shows any more.
        self.painted.retain(|k, p| {
            let live = rolls.get(&k.frame).is_some_and(|r| [&r.now, &r.next].into_iter().flatten().any(|c| c.plates.iter().any(|x| x.key == *k || x.looks.iter().any(|l| l.1 == *k))) || r.stays.iter().any(|s| s.key == *k) || r.coming.iter().flat_map(|c| &c.1).chain(&r.fades).any(|f| f.plates.iter().any(|p| p.1 == *k)));
            if !live {
                p.tiles.drain().filter_map(|t| t.1.0).for_each(|t| gpu.free(t))
            }
            live
        });
        let keep = (view * KEEP) as u64 + SPARE;
        if gpu.picture_texels() > keep {
            let turn = self.turn;
            let mut old: Vec<(u64, Key, (i32, i32), u64)> = self.painted.iter().flat_map(|(k, p)| p.tiles.iter().filter_map(move |(at, t)| Some((t.1, *k, *at, t.0.map(|p| u64::from(p.w * p.h))?)))).filter(|t| t.0 < turn).collect();
            old.sort_unstable_by_key(|t| t.0);
            let mut over = gpu.picture_texels() - keep;
            for (_, k, at, size) in old {
                if let Some((Some(t), _)) = self.painted.get_mut(&k).and_then(|p| p.tiles.remove(&at)) {
                    gpu.free(t)
                }
                over = over.saturating_sub(size);
                if over == 0 {
                    break;
                }
            }
        }
    }
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.painted.drain().flat_map(|p| p.1.tiles).filter_map(|t| t.1.0).for_each(|t| gpu.free(t));
        self.rolls.clear()
    }

    /// Draws a frame where its layers are. `lit` and `looks` are, for some of its layers, how lit they are
    /// and by how many pixels they are blurred; the screen's corner is at `x`, `y`, `zoom` points for one
    /// of its pixels. `time` is that of the live backgrounds.
    #[expect(clippy::too_many_arguments)]
    pub fn draw(&self, scene: &mut Scene, id: Id, puts: &[Put], scrolls: &[Scrolled], lit: &[(usize, f32)], looks: &[(usize, Wear)], (x, y): (f32, f32), zoom: f32, glass: (Rect, f32), reels: &Reels, time: f32, now: f64) {
        let Some((c, fades, stays)) = self.rolls.get(&id).and_then(|r| Some((r.now.as_ref()?, &r.fades, &r.stays))).filter(|c| c.0.frame.cells.len() == puts.len()) else { return };
        for p in &c.plates {
            let put = p.put(&c.frame, puts, scrolls);
            let cell = c.frame.cells[p.at].id;
            let turns = fades.iter().find(|f| f.id == cell && !f.is_over(now)).and_then(|f| Some((f, &f.plates.iter().find(|o| o.0 == p.inside)?.1)));
            if put.opacity <= 0.001 && turns.is_none() {
                continue;
            }
            let clip = put.clip.scaled(zoom).moved(x, y).cut(&glass.0);
            // The screen's own corners, unless something in it clips first.
            let bend = if clip == glass.0 { glass.1 } else { put.bend * zoom };
            if clip.is_empty() {
                continue;
            }
            if p.inside {
                p.play(scene, &c.frame, puts, (x, y), zoom, glass, reels, time)
            }
            scene.push_round_clip(clip, bend);
            let wears = looks.iter().find(|l| l.0 == p.at && !p.inside).map(|l| l.1);
            let blur = if let Some(Wear::Blur(b)) = wears { (b * 10.0).round() as i32 } else { 0 };
            let look = |l: &&(Look, Key, Arc<Cut>)| if let Look::Blur(n) = l.0 { i32::from(n) } else { 0 };
            if let Some((f, old)) = turns {
                let before = f.put(&puts[p.at], p.inside, scrolls.iter().find(|s| s.on == Some(cell)));
                self.turning(scene, [(old, before), (&p.key, put)], (x, y), zoom, f.at(now).clamp(0.0, 1.0));
                scene.pop_clip();
                continue;
            }
            if let Some(Wear::At(ms)) = wears
                && let Some((a, b, t)) = self.between(&p.looks, ms, c.frame.cells[p.at].moves.as_ref().is_some_and(Moves::reshapes))
            {
                if put.turn == 0.0 && t > 0.0 {
                    self.turning(scene, [(a, put), (b, put)], (x, y), zoom, t)
                } else {
                    self.plate(scene, if t < 0.5 { a } else { b }, &put, (x, y), zoom, put.opacity)
                }
                scene.pop_clip();
                continue;
            }
            // The nearest of the pictures there are.
            let blurred = (blur != 0 && !p.inside).then(|| p.looks.iter().filter(|l| look(l) != 0 && self.is_there(&l.1)).min_by_key(|l| (look(l) - blur).abs())).flatten();
            // The one it was drawn with is as near when it hardly is.
            let blurred = blurred.filter(|l| blur * 2 > look(l));
            let stay = stays.iter().find(|s| blur == 0 && !p.inside && s.there && !s.failed && s.of == p.key && s.rest == Rest::of(&put));
            match stay {
                Some(s) => self.plate(scene, &s.key, &self.stayed(&s.key, &put), (x, y), zoom, put.opacity),
                None => self.plate(scene, blurred.map_or(&p.key, |l| &l.1), &put, (x, y), zoom, put.opacity),
            }
            if let Some((_, k)) = lit.iter().find(|l| l.0 == p.at)
                && let Some(l) = p.looks.iter().find(|l| l.0 == Look::Bright)
            {
                self.plate(scene, &l.1, &put, (x, y), zoom, put.opacity * k)
            }
            scene.pop_clip()
        }
    }
    /// The pictures of a layer on both sides of a moment, of those there are, and how far it is from the first. The
    /// `nearest` alone for a layer whose shape changes: two shapes at once are a ghost.
    fn between<'a>(&self, looks: &'a [(Look, Key, Arc<Cut>)], ms: f32, nearest: bool) -> Option<(&'a Key, &'a Key, f32)> {
        let all = || looks.iter().filter_map(|l| if let Look::At(t) = l.0 { Some((t as f32, &l.1)) } else { None }).filter(|l| self.is_there(l.1));
        let (a, b) = (all().rfind(|l| l.0 <= ms), all().find(|l| l.0 > ms));
        match (a, b) {
            (Some(a), Some(b)) if nearest => Some(if ms - a.0 < b.0 - ms { a } else { b }).map(|l| (l.1, l.1, 0.0)),
            (Some(a), Some(b)) => Some((a.1, b.1, (ms - a.0) / (b.0 - a.0))),
            (a, b) => a.or(b).map(|l| (l.1, l.1, 0.0)),
        }
    }
    fn is_there(&self, k: &Key) -> bool {
        self.painted.get(k).is_some_and(|p| p.tiles.values().any(|t| t.0.is_some()))
    }
    fn plate(&self, scene: &mut Scene, key: &Key, put: &Put, (x, y): (f32, f32), zoom: f32, opacity: f32) {
        for (r, pic) in self.spots(scene.scale, key, put, (x, y), zoom) {
            if put.turn == 0.0 { scene.image(r, pic, 0.0, opacity) } else { scene.image_turned(r, pic, opacity, put.turn) }
        }
    }
    /// A picture on its way to another, `t` of it done.
    fn turning(&self, scene: &mut Scene, [(old, before), (new, after)]: [(&Key, Put); 2], at: (f32, f32), zoom: f32, t: f32) {
        let (a, b) = (self.spots(scene.scale, old, &before, at, zoom), self.spots(scene.scale, new, &after, at, zoom));
        let (gone, there) = (before.opacity * (1.0 - t), after.opacity * t);
        match (&*a, &*b) {
            ([a], [b]) => scene.blend([(a.0, a.1, gone), (b.0, b.1, there)]),
            // In several tiles: the old one over the new, whole. Such a large layer hides what is behind it.
            ([_, ..], [_, ..]) => {
                b.iter().for_each(|b| scene.image(b.0, b.1, 0.0, after.opacity));
                a.iter().for_each(|a| scene.image(a.0, a.1, 0.0, gone))
            }
            _ => {
                b.iter().for_each(|b| scene.image(b.0, b.1, 0.0, there));
                a.iter().for_each(|a| scene.image(a.0, a.1, 0.0, gone))
            }
        }
    }
    /// The tiles of a picture that are painted, and where they go: each is turned around its own middle, which is
    /// where the turn of the whole puts it.
    fn spots(&self, s: f32, key: &Key, put: &Put, (x, y): (f32, f32), zoom: f32) -> Vec<(Rect, Picture)> {
        let Some(p) = self.painted.get(key) else { return vec![] };
        // On whole pixels, so that a picture at its own size is not blurred.
        let whole = |v: f32| if put.turn == 0.0 { v.round() } else { v };
        let (ox, oy) = (whole((x + put.tx * zoom) * s), whole((y + put.ty * zoom) * s));
        let (kx, ky) = (put.sx * zoom * s / key.scale(), put.sy * zoom * s / key.scale());
        let tiles = p.tiles.iter().filter_map(|(at, (pic, _))| {
            let (pic, [tx, ty, _, _]) = ((*pic)?, p.tile(*at));
            let r = Rect::new(tx as f32 * kx, ty as f32 * ky, pic.w as f32 * kx, pic.h as f32 * ky);
            let (cx, cy) = turned(r.center(), put.turn);
            let r = if put.turn == 0.0 { r } else { Rect::new(cx - r.w / 2.0, cy - r.h / 2.0, r.w, r.h) };
            Some((r.moved(ox, oy).scaled(1.0 / s), pic))
        });
        tiles.collect()
    }
}

impl Roll {
    /// The last version asked for is the one drawn.
    fn is_drawn(&self) -> bool {
        self.now.as_ref().zip(self.frame.as_ref()).is_some_and(|(c, f)| c.of.0 == f.0 && c.source.rev == self.source.rev)
    }
    /// Works out how a new version comes, once it is laid out.
    fn turn(&mut self, n: u64, f: &Frame, now: f64) {
        let Some(old) = self.now.as_ref().filter(|c| c.of.0 != n) else {
            self.coming = None;
            return;
        };
        if self.coming.as_ref().is_none_or(|c| c.0 != n) {
            let fades = self.wants.as_ref().map(|how| fit(old, f, &self.source.on, how, &self.fades, now)).filter(|f| !f.is_empty());
            self.coming = fades.map(|f| (n, f))
        }
    }
    fn lay_out(&mut self, d: &Doc, id: Id) {
        let new = Frame::new(d, id, &self.laid, &self.source.cuts);
        let n = self.frame.as_ref().map_or(0, |f| f.0);
        if self.frame.as_ref().is_none_or(|f| *f.1 != new) || [&self.now, &self.next].into_iter().flatten().any(|c| c.plates.iter().any(|p| p.key.rev != self.source.rev)) {
            self.frame = Some((n + 1, Arc::new(new)))
        }
    }
}

impl Plate {
    /// The live background and the video of the layer, between its own picture and that of what it holds.
    #[expect(clippy::too_many_arguments)]
    fn play(&self, scene: &mut Scene, f: &Frame, puts: &[Put], (x, y): (f32, f32), zoom: f32, glass: (Rect, f32), reels: &Reels, time: f32) {
        let c = &f.cells[self.at];
        if c.video.is_none() && c.ground.is_none() && c.movie.is_none() {
            return;
        }
        let mut p = cut_by(puts[self.at], c);
        p.opacity *= c.around * c.opacity;
        let clip = p.clip.scaled(zoom).moved(x, y).cut(&glass.0);
        if clip.is_empty() {
            return;
        }
        scene.push_round_clip(clip, if clip == glass.0 { glass.1 } else { p.bend * zoom });
        if let Some(s) = &c.ground {
            let (s0, c0) = p.turn.sin_cos();
            let (kx, ky) = (p.sx * zoom, p.sy * zoom);
            // The corner of the layer, before the frame is where it goes.
            let (ax, ay) = turned((c.rect.x * p.sx, c.rect.y * p.sy), p.turn);
            let mut g = s.ground((c.rect.w, c.rect.h), time * s.speed);
            g.back[3] *= p.opacity;
            g.colors.iter_mut().for_each(|c| c[3] *= p.opacity);
            scene.ground(&g, Spot { to: [kx * c0, kx * s0, -ky * s0, ky * c0, (ax + p.tx) * zoom + x, (ay + p.ty) * zoom + y], radii: [c.radius; 4], cut: None })
        }
        let (mx, my) = p.r.center();
        let (w, h) = (c.rect.w * p.sx, c.rect.h * p.sy);
        if let Some(m) = &c.movie {
            reels.movies.draw(scene, (c.id, m), Rect::new(mx - w / 2.0, my - h / 2.0, w, h).scaled(zoom).moved(x, y), p.opacity, p.turn)
        }
        reels.draw(scene, c.id, &p, Rect::new(mx - w / 2.0, my - h / 2.0, w, h), (x, y), zoom);
        scene.pop_clip()
    }
    /// Where it goes: with its layer, or with what its layer holds.
    fn put(&self, f: &Frame, puts: &[Put], scrolls: &[Scrolled]) -> Put {
        let (c, mut p) = (&f.cells[self.at], puts[self.at]);
        p.opacity *= c.around;
        if self.inside {
            p.opacity *= c.opacity;
            // Over a video, what the layer holds may go past it.
            if c.clips {
                p = cut_by(p, c)
            }
            if let Some(s) = scrolls.iter().find(|s| s.on == Some(c.id)) {
                p.tx -= s.x * p.sx;
                p.ty -= s.y * p.sy
            }
        }
        p
    }
}

/// Seen only inside its own layer, rounded corners included.
fn cut_by(p: Put, c: &Cell) -> Put {
    let clip = p.clip.cut(&p.r);
    Put { bend: if clip == p.r && p.turn == 0.0 { c.radius * p.sx.min(p.sy) } else if clip == p.clip { p.bend } else { 0.0 }, clip, ..p }
}

/// A page with the texts cut whose words or letters move in turn.
fn in_pieces(d: &Doc, id: Id, mut html: String) -> (String, Cuts) {
    let mut cuts = Cuts::new();
    // Numbers no layer of a document gets to.
    let mut next = Id::MAX / 2;
    for i in d.walk(id) {
        let Some(p) = pieces::read(d, i).and_then(|_| pieces::playing(d, i, &Moves::read(d, i, None)?)) else { continue };
        let Some(at) = pieces::inside(&html, &format!("{LAYER}={i}")) else { continue };
        if let Some((cut, n)) = pieces::cut(&html[at.clone()], p.by, |k| format!("{LAYER}={}", next + k as Id)) {
            html.replace_range(at, &cut);
            cuts.push((i, next, n));
            next += n as Id
        }
    }
    (html, cuts)
}

/// The looks a layer's animation goes through.
fn looks_of(c: &Cell) -> Vec<(Look, String)> {
    let mut out: Vec<(Look, String)> = vec![];
    if let Some((a, b)) = c.moves.as_ref().and_then(Moves::repaints)
        && let Some(m) = &c.moves
    {
        // So many a second that one turning into the next is all there is to see, fewer of a large layer.
        let most = if c.rect.w * c.rect.h > 400_000.0 { 12.0 } else { 40.0 };
        let (most, pace) = match m {
            // Nothing moves it but its pictures: as many as a screen shows, as long as they are small.
            Moves::Own(_) => ((8e6 / (c.rect.w * c.rect.h).max(1.0)).clamp(12.0, 120.0), 60.0),
            _ if m.reshapes() => (most, 30.0),
            _ => (most, 24.0),
        };
        let steps = ((b - a) / 1000.0 * pace).ceil().clamp(1.0, most);
        // At its keys it is as they say.
        let mut all: Vec<f32> = (0..=steps as u32).map(|i| a + (b - a) * i as f32 / steps).chain(m.repainted_at()).map(f32::round).collect();
        all.sort_by(f32::total_cmp);
        all.dedup();
        for ms in all {
            let css = m.painted(ms);
            // While nothing changes, the first of them and the last are enough.
            if let [.., x, y] = &out[..]
                && x.1 == css
                && y.1 == css
            {
                out.pop();
            }
            out.push((Look::At(ms as u32), css))
        }
    } else if let Some(m) = &c.moves {
        // In so many steps from sharp to the most it is blurred.
        const STEPS: u16 = 8;
        let most = m.moments().into_iter().map(|t| m.drawn(t, c.rect.w).blur).fold(0.0, f32::max).min(1000.0);
        let mut all: Vec<u16> = (1..=STEPS).map(|n| (most * 10.0 * f32::from(n) / f32::from(STEPS)).round() as u16).filter(|n| *n > 0).collect();
        all.dedup();
        out.extend(all.into_iter().map(|n| (Look::Blur(n), String::new())))
    }
    if c.hover == Hover::Brighten {
        out.push((Look::Bright, String::new()))
    }
    out
}

/// How much larger than drawn a layer ends up: it is painted at that size, not to be blurred where it stays.
fn larger(f: &Frame, at: usize) -> f32 {
    let ends = |c: &Cell| c.moves.as_ref().filter(|m| m.ends().is_finite()).map_or(1.0, |m| m.drawn(m.ends(), c.rect.w).scale);
    let all: f32 = std::iter::successors(Some(at), |i| (*i > 0).then(|| f.cells[*i].up)).map(|i| ends(&f.cells[i])).product();
    all.clamp(1.0, 4.0)
}

pub(crate) fn cast(frame: &Arc<Frame>, source: &Arc<Source>, of: (u64, u32, u64), apart: &[(usize, Rect)]) -> Cast {
    let plates = sheets(frame, apart).into_iter().map(|s| {
        let c = &frame.cells[s.at];
        let show = if s.inside {
            let mut all: Vec<&Cell> = vec![];
            let mut k = s.at + 1;
            while k < c.end {
                if !s.without.contains(&frame.cells[k].id) {
                    all.push(&frame.cells[k])
                }
                k = frame.cells[k].end
            }
            all.sort_by_key(|c| c.order);
            all.into_iter().map(|c| c.id).collect()
        } else {
            vec![c.id]
        };
        let looks = if s.inside { vec![] } else { looks_of(c) };
        let scale = (f32::from_bits(of.1) * larger(frame, s.at)).to_bits();
        let cut = |(look, css): (Look, String)| {
            let cut = Cut { show: show.clone(), without: s.without.clone(), hollow: s.hollow.clone(), look, css, rest: None };
            (Key { frame: source.frame, rev: source.rev, cut: hash(&cut), scale }, Arc::new(cut))
        };
        let (key, plain) = cut((Look::Plain, String::new()));
        let looks = looks.into_iter().map(|l| (l.0, cut(l))).map(|(l, (k, c))| (l, k, c)).collect();
        Plate { at: s.at, inside: s.inside, key, cut: plain, looks }
    });
    Cast { frame: frame.clone(), of, source: source.clone(), plates: plates.collect() }
}
