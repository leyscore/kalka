// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where each layer of a frame is drawn once it has scrolled, moved or been hovered, and the fewest
//! pictures that let it be there. Geometry only.
use crate::turn::Turn;
use kalka_doc::{Doc, Id, name};
use kalka_gfx::Rect;
use kalka_proto::frame::{self, Overflow, Stays};
use kalka_proto::keys::Moves;
use kalka_proto::motion::{self, Drawn, Hover, Preset, Press};
use kalka_proto::pieces;
use kalka_proto::player::reactions;
use kalka_proto::{Do, Move, On, model};
use kalka_shade::Shade;
use kalka_style::video::Painted;
use std::collections::HashMap;

/// What the engine says of a layer.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Laid {
    pub id: Id,
    pub rect: Rect,
    /// When it is painted, among the others.
    pub order: u32,
    pub clips: bool,
    pub radius: f32,
    pub opacity: f32,
    /// The point it grows and turns around, from its middle: its `transform-origin`.
    pub hinge: (f32, f32),
    pub turn: Option<Turn>,
}

/// A layer of a frame, as it is when nothing plays.
#[derive(Clone, PartialEq, Debug)]
pub(crate) struct Cell {
    pub id: Id,
    /// The one around it; the frame is around itself.
    pub up: usize,
    /// Past the last layer in it.
    pub end: usize,
    pub rect: Rect,
    /// What it and those in it cover.
    pub reach: Rect,
    pub order: u32,
    pub clips: bool,
    pub radius: f32,
    /// Its own, and that of all those around it.
    pub opacity: f32,
    pub around: f32,
    /// How far what it holds goes past it, when it scrolls that way.
    pub slack: (f32, f32),
    pub stays: Stays,
    /// Its style says it stays, this far from the top and no further than what holds it.
    pub sticks: Option<f32>,
    pub moves: Option<Moves>,
    /// What its animation grows and turns it around, from its middle.
    pub hinge: (f32, f32),
    /// A piece of a text: the layer it is of, and how much later than that one it moves, in milliseconds.
    pub piece: Option<(Id, f32)>,
    pub hover: Hover,
    pub press: Press,
    /// How it changes when its page does.
    pub turn: Option<Turn>,
    /// It may leave its place while the frame is shown: it has a picture of its own from the start.
    pub loose: bool,
    /// The pointer leads it, as far as it goes.
    pub led: bool,
    /// The video it is painted with: it plays under what the layer holds.
    pub video: Option<Painted>,
    /// Its live background, there too.
    pub ground: Option<Shade>,
    /// The file of the object it shows, when that one moves by itself.
    pub movie: Option<String>,
    /// The names that lead to it: two screens' layers with the same ones match.
    pub path: u64,
}
impl Cell {
    /// The layer of the document.
    pub fn layer(&self) -> Id {
        self.piece.map_or(self.id, |p| p.0)
    }
    pub fn late(&self) -> f32 {
        self.piece.map_or(0.0, |p| p.1)
    }
    pub fn scrolls(&self) -> bool {
        self.slack != (0.0, 0.0)
    }
    /// What it holds has a picture apart from its own.
    fn is_split(&self) -> bool {
        self.scrolls() || self.video.is_some() || self.ground.is_some() || self.movie.is_some()
    }
    /// All it may cover while it plays, `within` being what is around it.
    fn sweep(&self, within: Rect) -> Rect {
        if self.led {
            return self.reach.around(&within);
        }
        let Some(m) = &self.moves else {
            return self.reach.grown(4.0 + 0.03 * self.reach.w.max(self.reach.h));
        };
        // How far plain CSS takes it is not known before it is painted.
        if m.preset() == Some(Preset::Marquee) || matches!(m, Moves::Own(_)) {
            return self.reach.around(&within);
        }
        let mut out = self.reach;
        for t in m.moments() {
            let x = m.drawn(t, self.rect.w);
            let mut p = Put::at(within, 0.0, 0.0, 1.0);
            p.then(&Nudge::of(&x, self.hinge), self.rect);
            // Three times the blur is all that is seen of it.
            out = out.around(&p.map(self.reach.grown(m.spill(t, self.rect.w, self.rect.h))).grown(3.0 * x.blur))
        }
        out.grown(4.0 + 0.03 * self.reach.w.max(self.reach.h))
    }
}

/// A frame laid out.
#[derive(Default, PartialEq, Debug)]
pub(crate) struct Frame {
    /// In the order of the document: the frame first, a layer before those in it.
    pub cells: Vec<Cell>,
    index: HashMap<Id, usize>,
}
/// The texts that are cut in pieces, with the first of the numbers their pieces go by and how many there are.
pub(crate) type Cuts = Vec<(Id, Id, usize)>;
impl Frame {
    pub fn new(d: &Doc, id: Id, laid: &[Laid], cuts: &Cuts) -> Frame {
        let known: HashMap<Id, &Laid> = laid.iter().map(|l| (l.id, l)).collect();
        let mut f = Frame::default();
        let leads = |(from, r): (Id, kalka_proto::Reaction)| model::every(&r.actions).into_iter().filter(|a| a.is(Do::Follow)).map(|a| d.by_kalka_id(&a.to).unwrap_or(from)).collect::<Vec<_>>();
        let led: Vec<Id> = if known.is_empty() { vec![] } else { reactions(d, id).into_iter().flat_map(leads).collect() };
        f.add(d, id, 0, 0, &known, &led, cuts);
        for i in 0..f.cells.len() {
            f.index.insert(f.cells[i].id, i);
        }
        f
    }
    fn add(&mut self, d: &Doc, id: Id, up: usize, path: u64, known: &HashMap<Id, &Laid>, led: &[Id], cuts: &Cuts) {
        let Some(l) = known.get(&id) else { return };
        let me = self.cells.len();
        let around = if me == 0 { 1.0 } else { self.cells[up].around * self.cells[up].opacity };
        // A cascade is the animations of the layers in it.
        let moves = Moves::shown(d, id, Some((l.rect.w, l.rect.h))).filter(|m| m.preset() != Some(Preset::Cascade));
        let pieces = moves.as_ref().and_then(|m| Some((cuts.iter().find(|c| c.0 == id)?, pieces::playing(d, id, m)?)));
        // They move, and it stays.
        let (moves, theirs) = if pieces.is_some() { (None, moves) } else { (moves, None) };
        let (hover, press, stays) = (motion::hover(d, id), motion::press(d, id), frame::stays(d, id));
        let sticks = (stays == Stays::No && me > 0).then(|| frame::sticks(d, id)).flatten();
        let stays = if sticks.is_some() { Stays::Sticky } else { stays };
        let pulled = model::read(d, id).iter().any(|r| r.trigger.on == Some(On::Drag) && r.actions.first().and_then(|a| a.transition).is_some_and(|t| t.kind == Move::Smart));
        let led_too = led.contains(&id);
        let loose = led_too || moves.as_ref().is_some_and(|m| m.preset() != Some(Preset::Parallax)) || hover != Hover::None || press != Press::None || stays != Stays::No || pulled;
        self.cells.push(Cell { id, up, end: 0, rect: l.rect, reach: l.rect, order: l.order, clips: l.clips, radius: l.radius, opacity: l.opacity, around, slack: (0.0, 0.0), stays, sticks, moves, hinge: l.hinge, piece: None, hover, press, turn: l.turn, loose, led: led_too, video: Painted::of(d, id), ground: Shade::of(d, id), movie: kalka_canvas::movie_of(d, id).map(str::to_string), path });
        if let Some(((_, first, n), p)) = pieces {
            let around = around * l.opacity;
            for i in 0..*n {
                let Some(l) = known.get(&(first + i as Id)) else { continue };
                let end = self.cells.len() + 1;
                self.cells.push(Cell { id: l.id, up: me, end, rect: l.rect, reach: l.rect, order: l.order, clips: false, radius: 0.0, opacity: l.opacity, around, slack: (0.0, 0.0), stays: Stays::No, sticks: None, moves: theirs.clone(), hinge: l.hinge, piece: Some((id, (i as u32 * p.step) as f32)), hover: Hover::None, press: Press::None, turn: None, loose: true, led: false, video: None, ground: None, movie: None, path: hash(&(path, i)) });
                self.cells[me].reach = self.cells[me].reach.around(&l.rect)
            }
        }
        let mut seen: HashMap<String, u32> = HashMap::new();
        let (mut right, mut low) = (l.rect.right(), l.rect.bottom());
        for k in d.layers(id) {
            if d.has_attr(k, name::HIDDEN) {
                continue;
            }
            let name = d.layer_name(k);
            let nth = seen.entry(name.clone()).and_modify(|n| *n += 1).or_insert(0);
            let path = hash(&(path, name, *nth));
            let at = self.cells.len();
            self.add(d, k, me, path, known, led, cuts);
            if let Some(c) = self.cells.get(at) {
                let (r, reach) = (c.rect, c.reach);
                if c.stays != Stays::Fixed {
                    (right, low) = (right.max(r.right()), low.max(r.bottom()))
                }
                if !l.clips {
                    self.cells[me].reach = self.cells[me].reach.around(&reach)
                }
            }
        }
        let way = frame::overflow(d, id);
        let end = self.cells.len();
        let c = &mut self.cells[me];
        c.end = end;
        let past = |on: bool, by: f32| if on && by >= 1.0 { by } else { 0.0 };
        c.slack = (past(matches!(way, Overflow::Across | Overflow::Both), right - l.rect.right()), past(matches!(way, Overflow::Down | Overflow::Both), low - l.rect.bottom()));
        c.clips |= way != Overflow::None
    }
    /// How far down a layer that sticks goes, once `past` of the page went over its top.
    pub fn stuck(&self, i: usize, past: f32) -> f32 {
        let c = &self.cells[i];
        let Some(top) = c.sticks else { return past.max(0.0) };
        let up = &self.cells[c.up];
        let end = if c.up == 0 { up.reach.bottom().max(up.rect.bottom()) } else { up.rect.bottom() };
        (past + top).min(end - c.rect.bottom()).max(0.0)
    }
    /// A background in it moves by itself.
    pub fn lives(&self) -> bool {
        self.cells.iter().any(|c| c.ground.as_ref().is_some_and(Shade::moves))
    }
    pub fn at(&self, id: Id) -> Option<usize> {
        self.index.get(&id).copied()
    }
    pub fn size(&self) -> (f32, f32) {
        self.cells.first().map_or((0.0, 0.0), |c| (c.rect.w, c.rect.h))
    }
    /// The size with what goes past the frame, when it does not hide it.
    pub fn whole(&self) -> (f32, f32) {
        self.cells.first().map_or((0.0, 0.0), |c| (c.reach.right().max(c.rect.w), c.reach.bottom().max(c.rect.h)))
    }
    /// When nothing moves by itself any more, in milliseconds after it appeared.
    pub fn ends(&self) -> f32 {
        self.cells.iter().filter_map(|c| Some(c.moves.as_ref()?.ends() + c.late())).fold(0.0, f32::max)
    }
    /// The same of a layer, or of its pieces.
    pub fn ends_of(&self, id: Id) -> f32 {
        let Some(i) = self.at(id) else { return 0.0 };
        self.cells[i..self.cells[i].end].iter().filter(|c| c.layer() == id).filter_map(|c| Some(c.moves.as_ref()?.ends() + c.late())).fold(0.0, f32::max)
    }
}
pub(crate) fn hash(v: &impl std::hash::Hash) -> u64 {
    use std::hash::{DefaultHasher, Hasher};
    let mut h = DefaultHasher::new();
    v.hash(&mut h);
    h.finish()
}

/// How far what a layer holds is scrolled; `None` is the screen itself.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub(crate) struct Scrolled {
    pub on: Option<Id>,
    pub x: f32,
    pub y: f32,
}

/// A layer drawn beside its place, larger, turned or fainter: around its middle, or from its corner.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Nudge {
    pub x: f32,
    pub y: f32,
    pub sx: f32,
    pub sy: f32,
    /// Radians.
    pub turn: f32,
    pub opacity: f32,
    pub corner: bool,
}
impl Nudge {
    pub const NONE: Nudge = Nudge { x: 0.0, y: 0.0, sx: 1.0, sy: 1.0, turn: 0.0, opacity: 1.0, corner: false };
    /// Its blur is another picture: see `Look`.
    /// `hinge` is the point of the layer that growing and turning leave in place, from its middle.
    pub fn of(x: &Drawn, hinge: (f32, f32)) -> Nudge {
        let to = turned((hinge.0 * x.scale, hinge.1 * x.scale), x.turn.to_radians());
        Nudge { x: x.x + hinge.0 - to.0, y: x.y + hinge.1 - to.1, sx: x.scale, sy: x.scale, turn: x.turn.to_radians(), opacity: x.opacity, corner: false }
    }
    /// On its way to its own place.
    pub fn settled(&self, t: f32) -> Nudge {
        let (left, to) = (1.0 - t, |v: f32| v + (1.0 - v) * t);
        Nudge { x: self.x * left, y: self.y * left, sx: to(self.sx), sy: to(self.sy), turn: self.turn * left, opacity: to(self.opacity).clamp(0.0, 1.0), corner: self.corner }
    }
}

/// Where a layer is drawn, in the screen's pixels: a point `x` of the frame goes to `x * sx + tx`, and is turned
/// around `tx`, `ty` in between.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Put {
    pub r: Rect,
    pub clip: Rect,
    /// The rounded corners of `clip`.
    pub bend: f32,
    pub tx: f32,
    pub ty: f32,
    pub sx: f32,
    pub sy: f32,
    /// Radians, clockwise.
    pub turn: f32,
    pub opacity: f32,
    /// Fixed layers, and what they hold, are over the rest.
    pub over: bool,
}
impl Put {
    pub fn at(clip: Rect, tx: f32, ty: f32, opacity: f32) -> Put {
        Put { r: Rect::default(), clip, bend: 0.0, tx, ty, sx: 1.0, sy: 1.0, turn: 0.0, opacity, over: false }
    }
    pub fn map(&self, r: Rect) -> Rect {
        let r = Rect::new(r.x * self.sx, r.y * self.sy, r.w * self.sx, r.h * self.sy);
        self.turned(r).moved(self.tx, self.ty)
    }
    /// What a rectangle covers once turned around the corner of the picture.
    fn turned(&self, r: Rect) -> Rect {
        if self.turn == 0.0 {
            return r;
        }
        let ((x, y), (s, c)) = (turned(r.center(), self.turn), self.turn.sin_cos());
        let (w, h) = (r.w * c.abs() + r.h * s.abs(), r.w * s.abs() + r.h * c.abs());
        Rect::new(x - w / 2.0, y - h / 2.0, w, h)
    }
    fn then(&mut self, n: &Nudge, r: Rect) {
        let (cx, cy) = if n.corner { (r.x, r.y) } else { r.center() };
        // What the point it grows and turns around keeps still, in the scale and the angle of what is around.
        let (kx, ky) = turned((cx * n.sx, cy * n.sy), n.turn);
        let (x, y) = turned((self.sx * (cx - kx + n.x), self.sy * (cy - ky + n.y)), self.turn);
        self.tx += x;
        self.ty += y;
        self.sx *= n.sx;
        self.sy *= n.sy;
        self.turn += n.turn;
        self.opacity *= n.opacity
    }
}

/// A point turned around the corner of the frame.
pub(crate) fn turned((x, y): (f32, f32), by: f32) -> (f32, f32) {
    if by == 0.0 {
        return (x, y);
    }
    let (s, c) = by.sin_cos();
    (x * c - y * s, x * s + y * c)
}

/// How the layers of a frame are now: the same length as its cells, or empty.
#[derive(Default)]
pub(crate) struct Now<'a> {
    pub matched: &'a [Nudge],
    pub nudges: &'a [Nudge],
    pub scrolls: &'a [Scrolled],
}

impl Frame {
    /// Places every layer. `first` is where the frame itself goes, `outer` how far the screen around has
    /// scrolled it.
    pub fn pose(&self, now: &Now, outer: Scrolled, first: Put) -> Vec<Put> {
        let mut out: Vec<Put> = Vec::with_capacity(self.cells.len());
        // For each layer, what its content is scrolled by, and by which layer.
        let mut near: Vec<(Option<usize>, Scrolled)> = Vec::with_capacity(self.cells.len());
        for (i, c) in self.cells.iter().enumerate() {
            let (mut p, by) = if i == 0 {
                (Put { tx: first.tx - outer.x, ty: first.ty - outer.y, ..first }, (None, outer))
            } else {
                let (u, up) = (out[c.up], &self.cells[c.up]);
                let by = near[c.up];
                let mut p = u;
                if up.clips {
                    p.clip = u.clip.cut(&u.r);
                    p.bend = if p.clip == u.r && u.turn == 0.0 { up.radius * u.sx.min(u.sy) } else if p.clip == u.clip { u.bend } else { 0.0 }
                }
                if by.0 == Some(c.up) {
                    p.tx -= by.1.x * p.sx;
                    p.ty -= by.1.y * p.sy
                }
                match c.stays {
                    Stays::Fixed => {
                        p.tx += by.1.x * p.sx;
                        p.ty += by.1.y * p.sy;
                        p.over = true
                    }
                    Stays::Sticky => {
                        let top = by.0.map_or(0.0, |s| self.cells[s].rect.y);
                        p.ty += self.stuck(i, by.1.y - (c.rect.y - top)) * p.sy
                    }
                    Stays::No => {}
                }
                (p, by)
            };
            for n in [now.matched.get(i), now.nudges.get(i)].into_iter().flatten() {
                p.then(n, c.rect)
            }
            p.r = p.map(c.rect);
            out.push(p);
            near.push(if c.scrolls() { (Some(i), now.scrolls.iter().find(|s| s.on == Some(c.id)).copied().unwrap_or(Scrolled { on: Some(c.id), x: 0.0, y: 0.0 })) } else { by })
        }
        out
    }
    /// The layer on top at a point of the screen.
    pub fn hit(&self, puts: &[Put], x: f32, y: f32) -> Option<usize> {
        let there = |i: &usize| puts[*i].r.holds(x, y) && puts[*i].clip.holds(x, y);
        (0..puts.len()).filter(there).max_by_key(|i| (puts[*i].over, self.cells[*i].order))
    }
}

/// What is drawn as one picture: a layer with all it holds, but for the layers that have their own.
#[derive(Clone, PartialEq, Eq, Hash, Debug)]
pub(crate) struct Sheet {
    pub at: usize,
    /// Only what the layer holds: it scrolls, the layer around does not.
    pub inside: bool,
    /// Drawn elsewhere, and the layers whose content is.
    pub without: Vec<Id>,
    pub hollow: Vec<Id>,
}

/// Cuts a frame into the fewest pictures that let its layers move, in the order they are drawn, those
/// that stay in place last. `apart` are the layers that move for now, with where they go.
pub(crate) fn sheets(f: &Frame, apart: &[(usize, Rect)]) -> Vec<Sheet> {
    let n = f.cells.len();
    if n == 0 {
        return vec![];
    }
    let c = &f.cells;
    let mut cut = vec![false; n];
    let mut over = vec![false; n];
    // What still has to push what is painted after it out of the pictures around: the layer it leaves
    // from, when it is painted and what it covers.
    let mut left: Vec<(usize, u32, Rect)> = vec![];
    cut[0] = true;
    for i in 1..n {
        let up = c[i].up;
        over[i] = over[up] || c[i].stays == Stays::Fixed;
        let moves = apart.iter().find(|a| a.0 == i);
        if c[i].loose || moves.is_some() {
            cut[i] = true;
            let mut r = c[i].sweep(c[up].rect);
            if let Some(a) = moves {
                r = r.around(&a.1)
            }
            if c[i].stays == Stays::Sticky {
                r = r.around(&Rect::new(r.x, r.y, r.w, c[up].reach.bottom() - r.y))
            }
            if !over[i] {
                left.push((i, c[i].order, r))
            }
        }
        if c[i].is_split() {
            left.push((i, c[i].order, c[i].reach))
        }
    }
    while let Some((i, order, r)) = left.pop() {
        let mut at = i;
        while at != 0 {
            let up = c[at].up;
            let mut k = up + 1;
            while k < c[up].end {
                if k != at && !cut[k] && !over[k] && c[k].order > order && c[k].reach.touches(&r) {
                    cut[k] = true;
                    left.push((k, c[k].order, c[k].reach))
                }
                k = c[k].end
            }
            // What has a picture of its own pushes for itself, and covers what is in it.
            if cut[up] || c[up].is_split() {
                break;
            }
            at = up
        }
    }
    let mut out: Vec<Sheet> = vec![];
    // The picture each layer is in, and the one of what it holds.
    let mut own = vec![0; n];
    let mut held = vec![0; n];
    let new = |out: &mut Vec<Sheet>, at, inside| {
        out.push(Sheet { at, inside, without: vec![], hollow: vec![] });
        out.len() - 1
    };
    for i in 0..n {
        let around = if i == 0 { 0 } else { held[c[i].up] };
        own[i] = if cut[i] {
            if i > 0 {
                out[around].without.push(c[i].id)
            }
            new(&mut out, i, false)
        } else {
            around
        };
        held[i] = if c[i].is_split() {
            out[own[i]].hollow.push(c[i].id);
            new(&mut out, i, true)
        } else {
            own[i]
        }
    }
    out.sort_by_key(|s| (over[s.at], c[s.at].order, s.inside));
    out
}

/// Where a layer was, by the names that lead to it: what smart animate starts from.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Was {
    pub path: u64,
    pub r: Rect,
}
/// Where the layers of a frame were, for its cells to be found by their names.
pub(crate) fn by_name<'a>(f: &'a Frame, was: &[Was]) -> impl Fn(usize) -> Option<Rect> + 'a {
    let was: HashMap<u64, Rect> = was.iter().map(|w| (w.path, w.r)).collect();
    move |i| was.get(&f.cells[i].path).copied()
}
impl Frame {
    pub fn places(&self, puts: &[Put]) -> Vec<Was> {
        self.cells.iter().zip(puts).map(|(c, p)| Was { path: c.path, r: p.r }).collect()
    }
    /// Smart animate: where each layer starts from. One the last screen had too, by names, moves and grows
    /// from there inside its parent's own motion; the others fade in with all they hold. `was` gives where a
    /// cell was.
    pub fn matched(&self, puts: &[Put], was: impl Fn(usize) -> Option<Rect>) -> Vec<Nudge> {
        let mut out: Vec<Nudge> = vec![];
        // For each layer: where it was, or nothing once something around it fades in.
        let mut old: Vec<Option<Rect>> = vec![];
        for (i, c) in self.cells.iter().enumerate() {
            let new = puts[i].r;
            if i > 0 && old[c.up].is_none() {
                out.push(Nudge::NONE);
                old.push(None);
                continue;
            }
            let Some(o) = was(i) else {
                out.push(Nudge { opacity: 0.0, ..Nudge::NONE });
                old.push(None);
                continue;
            };
            old.push(Some(o));
            if new.w <= 0.0 || new.h <= 0.0 {
                out.push(Nudge::NONE);
                continue;
            }
            let mut n = Nudge { corner: true, turn: 0.0, sx: o.w / new.w, sy: o.h / new.h, x: o.x - new.x, y: o.y - new.y, opacity: 1.0 };
            let around = (i > 0).then(|| puts[c.up].r).filter(|r| r.w > 0.0 && r.h > 0.0);
            if let Some((pn, po)) = around.zip(old.get(c.up).copied().flatten()) {
                let (kx, ky) = ((po.w / pn.w).max(0.001), (po.h / pn.h).max(0.001));
                n = Nudge { sx: n.sx / kx, sy: n.sy / ky, x: (o.x - po.x) / kx - (new.x - pn.x), y: (o.y - po.y) / ky - (new.y - pn.y), ..n }
            }
            let near = |a: f32, b: f32| (a - b).abs() < 0.001;
            // Those that keep their place stay in the picture around them.
            out.push(if near(n.sx, 1.0) && near(n.sy, 1.0) && n.x.abs() < 0.01 && n.y.abs() < 0.01 { Nudge::NONE } else { n })
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Layers with where they are, each `(name, up, x, y, w, h, attributes)`, the frame first.
    fn frame(layers: &[(&str, usize, [f32; 4], &str)]) -> (Doc, Frame) {
        let mut d = Doc::new();
        let at = d.add_page("Page");
        let body = d.pages()[at].body;
        let mut ids: Vec<Id> = vec![];
        for (n, up, _, more) in layers {
            let to = if ids.is_empty() { body } else { ids[*up] };
            d.read_nodes(&format!(r##"<div data-kalka-name="{n}" {more}></div>"##), to);
            ids.push(d.layers(to).last().unwrap())
        }
        let laid: Vec<Laid> = layers
            .iter()
            .zip(&ids)
            .enumerate()
            .map(|(i, (l, id))| Laid { id: *id, rect: Rect::new(l.2[0], l.2[1], l.2[2], l.2[3]), order: i as u32, clips: i == 0, radius: 0.0, opacity: 1.0, hinge: (0.0, 0.0), turn: None })
            .collect();
        let f = Frame::new(&d, ids[0], &laid, &vec![]);
        (d, f)
    }
    fn props(json: &str) -> String {
        format!("data-kalka-props='{json}'")
    }
    fn rest(f: &Frame) -> Vec<Put> {
        let (w, h) = f.size();
        f.pose(&Now::default(), Scrolled::default(), Put::at(Rect::new(0.0, 0.0, w, h), 0.0, 0.0, 1.0))
    }

    #[test]
    fn a_frame_where_nothing_moves_is_one_picture() {
        let (_, f) = frame(&[("Home", 0, [0.0, 0.0, 300.0, 400.0], ""), ("A", 0, [10.0, 10.0, 50.0, 50.0], ""), ("B", 1, [20.0, 20.0, 5.0, 5.0], "")]);
        assert_eq!(sheets(&f, &[]), [Sheet { at: 0, inside: false, without: vec![], hollow: vec![] }])
    }

    #[test]
    fn what_moves_takes_out_only_what_is_over_it() {
        let at = |x, y| [x, y, 50.0, 50.0];
        let (_, f) = frame(&[("Home", 0, [0.0, 0.0, 400.0, 400.0], ""), ("Under", 0, at(10.0, 10.0), ""), ("Moves", 0, at(20.0, 10.0), ""), ("Over", 0, at(100.0, 20.0), ""), ("Far", 0, at(300.0, 300.0), "")]);
        // It slides over the third one, never near the fourth.
        let cut: Vec<usize> = sheets(&f, &[(2, Rect::new(110.0, 10.0, 50.0, 50.0))]).iter().map(|s| s.at).collect();
        assert_eq!(cut, [0, 2, 3])
    }

    #[test]
    fn a_video_plays_between_its_layer_and_what_it_holds() {
        let film = props(r#"{"fills":[{"type":"VIDEO","videoHash":"c1ed","imageHash":"a"}]}"#);
        let (_, f) = frame(&[("Home", 0, [0.0, 0.0, 400.0, 400.0], ""), ("Film", 0, [0.0, 0.0, 400.0, 200.0], &film), ("Title", 1, [20.0, 150.0, 200.0, 100.0], ""), ("Beside", 0, [30.0, 220.0, 50.0, 50.0], ""), ("Far", 0, [0.0, 350.0, 9.0, 9.0], "")]);
        // What comes after it and touches what it holds is over it all.
        let cut: Vec<(usize, bool)> = sheets(&f, &[]).iter().map(|s| (s.at, s.inside)).collect();
        assert_eq!(cut, [(0, false), (1, true), (3, false)])
    }

    #[test]
    fn layers_scroll_stay_and_stick() {
        let (_, f) = frame(&[
            ("Home", 0, [0.0, 0.0, 300.0, 400.0], &props(r#"{"overflowDirection":"VERTICAL"}"#)),
            ("Long", 0, [0.0, 0.0, 300.0, 1000.0], ""),
            ("Bar", 0, [0.0, 350.0, 300.0, 50.0], &props(r#"{"scrollBehavior":"FIXED"}"#)),
            ("Head", 0, [0.0, 100.0, 300.0, 20.0], &props(r#"{"scrollBehavior":"STICKY_SCROLLS"}"#)),
        ]);
        assert_eq!(f.cells[0].slack, (0.0, 600.0));
        let by = [Scrolled { on: Some(f.cells[0].id), x: 0.0, y: 150.0 }];
        let puts = f.pose(&Now { scrolls: &by, ..Now::default() }, Scrolled::default(), Put::at(Rect::new(0.0, 0.0, 300.0, 400.0), 0.0, 0.0, 1.0));
        assert_eq!(puts.iter().map(|p| p.r.y).collect::<Vec<_>>(), [0.0, -150.0, 350.0, 0.0]);
        assert!(puts[2].over && !puts[3].over);
        // The bar is on top of what scrolled under it.
        assert_eq!(f.hit(&puts, 10.0, 360.0), Some(2))
    }

    #[test]
    fn what_its_style_says_is_sticky_stays_as_long_as_what_holds_it() {
        let (_, f) = frame(&[
            ("Home", 0, [0.0, 0.0, 300.0, 400.0], &props(r#"{"overflowDirection":"VERTICAL"}"#)),
            ("Part", 0, [0.0, 0.0, 300.0, 200.0], ""),
            ("Head", 1, [0.0, 0.0, 300.0, 20.0], r#"style="position: sticky; top: 10px""#),
            ("Long", 0, [0.0, 200.0, 300.0, 1000.0], ""),
        ]);
        let at = |y: f32| {
            let by = [Scrolled { on: Some(f.cells[0].id), x: 0.0, y }];
            f.pose(&Now { scrolls: &by, ..Now::default() }, Scrolled::default(), Put::at(Rect::new(0.0, 0.0, 300.0, 400.0), 0.0, 0.0, 1.0))[2].r.y
        };
        assert_eq!([at(100.0), at(190.0)], [10.0, -10.0])
    }

    #[test]
    fn smart_animate_starts_where_the_same_names_were() {
        let (_, old) = frame(&[("A", 0, [0.0, 0.0, 300.0, 400.0], ""), ("Card", 0, [10.0, 10.0, 100.0, 50.0], ""), ("Dot", 1, [20.0, 20.0, 10.0, 10.0], "")]);
        let (_, new) = frame(&[("B", 0, [0.0, 0.0, 300.0, 400.0], ""), ("Card", 0, [50.0, 200.0, 200.0, 100.0], ""), ("Dot", 1, [70.0, 220.0, 20.0, 20.0], ""), ("New", 0, [0.0, 0.0, 9.0, 9.0], "")]);
        let was = old.places(&rest(&old));
        let from = new.matched(&rest(&new), by_name(&new, &was));
        assert_eq!(from[0], Nudge::NONE);
        assert_eq!(from[3].opacity, 0.0);
        let sight = Rect::new(0.0, 0.0, 300.0, 400.0);
        let start = new.pose(&Now { matched: &from, ..Now::default() }, Scrolled::default(), Put::at(sight, 0.0, 0.0, 1.0));
        let near = |a: Rect, b: Rect| (a.x - b.x).abs() + (a.y - b.y).abs() + (a.w - b.w).abs() + (a.h - b.h).abs() < 0.01;
        assert!(near(start[1].r, was[1].r) && near(start[2].r, was[2].r), "{start:?}")
    }
}
