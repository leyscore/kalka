// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers carried by the pointer, in their frame, into another, or out on the canvas.
//!
//! What a frame lays out leaves no hole while it is carried about it: it is only shifted, and a line
//! says where it would go. Anywhere else a layer goes at once where it is seen, and is counted from there.
use kalka_element::mover;
use crate::flow::{Flow, flow_of, gaps_of, is_closed, is_frame, is_kept, is_reversed, kind_of, padding_of};
use crate::place::{Axis, Stand, floats, near_by, settle};
use crate::snap::Lines;
use crate::turn::{Held, matrix_of};
use crate::{Editor, Sight};
use kalka_doc::{Id, NONE, name};
use kalka_style::props::restyle;
use kalka_gfx::Rect;
use kalka_vector::{Pt, pt};
use std::collections::HashMap;

/// Where layers carried over a frame that lays out would go in it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Landing {
    pub parent: Id,
    /// The layer it goes before; `NONE` at the end.
    pub(crate) before: Id,
    /// The line that shows it, on the canvas.
    pub line: (Pt, Pt),
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mode {
    /// Where it was, or shifted from there: nothing around it moves.
    Home,
    /// By itself in a frame, or on the canvas.
    In(Id),
}

/// What a layer was when it was taken.
#[derive(Clone, Debug)]
struct Home {
    held: Held,
    parent: Id,
    next: Id,
    css: String,
    place: (f32, f32),
    stand: Stand,
    floats: bool,
    /// How far it was shifted from where its frame laid it out.
    shifted: (f32, f32),
}

#[derive(Clone, Debug)]
pub(crate) struct Carry {
    /// In the order of the page.
    all: Vec<Home>,
    /// The parent each had: thousands of artboards are asked for each other at every move.
    of: HashMap<Id, Id>,
    /// The parent of the layer that was pressed.
    from: Id,
    /// New layers have no place to leave as it is.
    copies: bool,
    mode: Mode,
    pub(crate) landing: Option<Landing>,
    /// The box around them all.
    cover: Rect,
    /// What they line up with, in the frame they are over.
    lines: Option<(Id, Lines)>,
}

/// How far around the frame that lays it out a layer is still only shifted, in points.
const ABOUT: f32 = 40.0;

impl Editor {
    /// Takes the selection. `on` is the layer that was pressed.
    pub(crate) fn take(&mut self, s: &impl Sight, on: Id, copy: bool) -> Carry {
        // A cell has no place of its own: its table is moved.
        let on = mover(&self.doc, on);
        if self.picked.iter().any(|p| mover(&self.doc, *p) != *p) {
            let all: Vec<Id> = self.picked.iter().map(|p| mover(&self.doc, *p)).collect();
            self.pick(all)
        }
        let picked: Vec<Held> = self.hold_all(s).into_iter().filter(|h| !self.is_locked(h.id) && !is_kept(&self.doc, h.id)).collect();
        let from = self.doc.parent(on).unwrap_or(NONE);
        let mut all: Vec<Home> = picked.into_iter().filter_map(|held| self.home(s, held)).collect();
        if copy {
            self.duplicate_in_place();
            // Copies are where the layers they come from are.
            let new = self.in_order();
            let twins: HashMap<Id, Id> = new.iter().filter_map(|c| Some((self.doc.prev(*c)?, *c))).collect();
            for h in &mut all {
                if let Some(c) = twins.get(&h.held.id) {
                    h.held.id = *c;
                    h.next = self.doc.next(*c).unwrap_or(NONE)
                }
            }
        }
        let cover = all.iter().map(|h| h.held.frame.cover()).reduce(|a, b| a.around(&b)).unwrap_or_default();
        Carry { of: all.iter().map(|h| (h.held.id, h.parent)).collect(), all, from, cover, lines: None, copies: copy, mode: Mode::Home, landing: None }
    }
    fn home(&self, s: &impl Sight, held: Held) -> Option<Home> {
        let id = held.id;
        let shifted = |n: &str| kalka_doc::px(&self.doc.look(id, n)).unwrap_or(0.0);
        Some(Home {
            held,
            parent: self.doc.parent(id)?,
            next: self.doc.next(id).unwrap_or(NONE),
            css: self.doc.attr(id, name::STYLE).into(),
            place: self.doc.place(id),
            stand: Stand::of(&self.doc, s, id, self.habits.pixels),
            floats: floats(&self.doc, id),
            shifted: (shifted("left"), shifted("top")),
        })
    }

    /// Carries them this far from where they were, the pointer being at `at`. `free` ignores layouts.
    pub(crate) fn carry(&mut self, s: &impl Sight, c: &mut Carry, at: (f32, f32), by: (f32, f32), free: bool) {
        let over = self.over(s, c, at, free);
        let laid = c.all.iter().any(|h| !h.floats && h.parent == over);
        let mode = if over == c.from && !(laid && (free || c.copies)) { Mode::Home } else { Mode::In(over) };
        if mode != c.mode {
            self.put_back(c);
            c.mode = mode
        }
        c.landing = None;
        self.lined.clear();
        // What will be laid out goes where its frame says.
        let lands = !free && !is_closed(&self.doc, over) && flow_of_others(self, over, c) != Flow::Free && (mode != Mode::Home || laid);
        let mut by = by;
        if !free && !lands {
            if c.lines.as_ref().is_none_or(|l| l.0 != over) {
                c.lines = Some((over, self.lines_in(s, over, &|i| c.of.contains_key(&i))))
            }
            if let Some((_, lines)) = &c.lines {
                let (dx, dy) = self.snap(lines, &c.cover.moved(by.0, by.1), [None, None]);
                by = (if by.0 == 0.0 && by.1 != 0.0 { 0.0 } else { by.0 + dx }, if by.1 == 0.0 && by.0 != 0.0 { 0.0 } else { by.1 + dy })
            }
        }
        for h in &c.all {
            match mode {
                Mode::Home => self.shift_home(h, by),
                Mode::In(p) => {
                    let to = h.held.frame.center() + pt(by.0, by.1);
                    if self.doc.parent(h.held.id) == Some(p) && floats(&self.doc, h.held.id) { self.center_at(s, &h.held, p, to) } else { self.adopt(s, &h.held, p, NONE, to, true); }
                }
            }
        }
        if lands {
            c.landing = self.slot(s, over, &|i| c.of.contains_key(&i), pt(at.0, at.1));
            // Where it is already.
            if mode == Mode::Home && let [one] = &c.all[..] && c.landing.is_some_and(|l| self.layer_from(l.before) == self.layer_from(one.next)) {
                c.landing = None
            }
        }
    }
    fn shift_home(&mut self, h: &Home, by: (f32, f32)) {
        let id = h.held.id;
        if self.doc.is_artboard(id) {
            return self.doc.set_place(id, self.near(h.place.0, by.0), self.near(h.place.1, by.1));
        }
        // The way it goes for what holds it.
        let by = h.held.up.back().unwrap_or_default().bend(pt(by.0, by.1));
        let by = (by.x as f32, by.y as f32);
        if h.floats {
            restyle(&mut self.doc, id, &h.stand.moved([(by.0, by.0), (by.1, by.1)]))
        } else {
            let to = [("position", "relative".to_string()), ("left", kalka_doc::px_text(self.near(h.shifted.0, by.0))), ("top", kalka_doc::px_text(self.near(h.shifted.1, by.1))), ("right", String::new()), ("bottom", String::new())];
            restyle(&mut self.doc, id, &to)
        }
    }
    /// Where a side lands when it is moved, by the habits of the person.
    fn near(&self, from: f32, by: f32) -> f32 {
        if self.habits.pixels && by != 0.0 { near_by(from, by) } else { from + by }
    }
    fn put_back(&mut self, c: &Carry) {
        // The last first: each goes before one that is already back.
        for h in c.all.iter().rev() {
            let id = h.held.id;
            if self.doc.parent(id) != Some(h.parent) || self.doc.next(id).unwrap_or(NONE) != h.next {
                self.doc.move_to(id, h.parent, h.next);
            }
            self.doc.set_css(id, &h.css);
            self.doc.set_place(id, h.place.0, h.place.1)
        }
    }

    /// Lets go: layers over a frame that lays out go in it where the line shows.
    pub(crate) fn drop(&mut self, s: &impl Sight, c: Carry) {
        if c.mode == Mode::Home && (c.landing.is_some() || c.all.iter().any(|h| !h.floats)) {
            // A layer that did not leave its frame has no place of its own.
            for h in c.all.iter().filter(|h| !h.floats) {
                self.doc.set_css(h.held.id, &h.css)
            }
        }
        if let Some(l) = c.landing {
            for h in &c.all {
                self.doc.move_to(h.held.id, l.parent, l.before);
                settle(&mut self.doc, h.held.id)
            }
        }
        let mut around: Vec<Id> = vec![];
        for h in &c.all {
            for p in [Some(h.parent), self.doc.parent(h.held.id)].into_iter().flatten() {
                if !around.contains(&p) {
                    around.push(p)
                }
            }
        }
        for p in around {
            if self.doc.has(p) {
                self.refit(s, p)
            }
        }
        self.enter()
    }

    /// The frame, or the canvas, that would hold the layers let go at a point.
    fn over(&self, s: &impl Sight, c: &Carry, at: (f32, f32), free: bool) -> Id {
        let d = &self.doc;
        // Layers in a row change places there: they do not fall in the one they pass over.
        let laid = c.all.iter().any(|h| !h.floats && h.parent == c.from);
        if laid && !free && s.rect_of(d, c.from).is_some_and(|r| r.grown(ABOUT / self.camera.zoom).holds(at.0, at.1)) {
            return c.from;
        }
        let carried = |i: Id| d.up(i).any(|u| c.of.contains_key(&u));
        let mut hits = s.hits(at.0, at.1, 0.0);
        hits.retain(|i| !carried(*i));
        if hits.is_empty() && let Some((b, _)) = s.boards().into_iter().rev().find(|b| b.1.holds(at.0, at.1) && !carried(b.0)) {
            // An artboard that is carried hides those under it.
            hits = s.layers_of(b).into_iter().rev().filter(|l| l.1.holds(at.0, at.1)).map(|l| l.0).collect();
            hits.push(b)
        }
        let fits = |p: Id| {
            // An artboard goes in what is larger than it.
            let room = c.all.iter().filter(|h| d.is_layer(p) && !d.is_layer(h.parent)).all(|h| s.rect_of(d, p).is_some_and(|r| h.held.frame.r.w <= r.w && h.held.frame.r.h <= r.h));
            room && c.all.iter().all(|h| self.may_go_in(h.held.id, p))
        };
        let good = |p: Id| p == c.from || is_frame(d, p) && kind_of(d, p) != "group" && self.is_free(p) && fits(p);
        let found = hits.first().and_then(|top| d.up(*top).filter(|u| d.is_layer(*u)).find(|u| good(*u))).unwrap_or(self.body());
        if found == c.from || !d.is_inside(c.from, found) {
            return found;
        }
        // Out of a group is still in it, up to the frame that holds the group.
        let grouped = |u: Id| kind_of(d, u) == "group" || d.is_joined(u);
        let whole = d.up(c.from).find(|u| !grouped(*u)) == Some(found);
        if whole && grouped(c.from) || !c.all.iter().all(|h| self.may_go_in(h.held.id, found)) { c.from } else { found }
    }

    /// Where a layer dropped at a point of the canvas goes among those a frame lays out.
    pub(crate) fn slot(&self, s: &impl Sight, parent: Id, skip: &dyn Fn(Id) -> bool, at: Pt) -> Option<Landing> {
        let d = &self.doc;
        let f = s.frame_of(d, parent)?;
        let p = f.back(at)?;
        let flow = flow_of(d, parent);
        let axis = flow.axis();
        let across = axis.other();
        let (along, side) = if axis == Axis::X { (p.x as f32, p.y as f32) } else { (p.y as f32, p.x as f32) };
        let back = is_reversed(d, parent);
        let laid: Vec<(Id, Rect)> = self.seen_in(s, parent).into_iter().filter(|l| !skip(l.0) && (!floats(d, l.0))).collect();
        // Those of one line: the next starts where one is past the others, across.
        let wraps = flow == Flow::Grid || d.look(parent, "flex-wrap").starts_with("wrap");
        let mut lines: Vec<(usize, usize, f32, f32)> = vec![];
        for (i, (_, r)) in laid.iter().enumerate() {
            match lines.last_mut() {
                Some(l) if !wraps || across.from(r) < l.3 - 0.5 => {
                    l.1 = i + 1;
                    l.2 = l.2.min(across.from(r));
                    l.3 = l.3.max(across.to(r))
                }
                _ => lines.push((i, i + 1, across.from(r), across.to(r))),
            }
        }
        let gaps = gaps_of(d, parent);
        let (gap, between) = if axis == Axis::X { gaps } else { (gaps.1, gaps.0) };
        let [t, r, b, l] = padding_of(d, parent);
        let inner = Rect::new(f.r.x + l, f.r.y + t, (f.r.w - l - r).max(0.0), (f.r.h - t - b).max(0.0));
        let line = lines.iter().find(|l| side < l.3 + between / 2.0).or(lines.last()).copied();
        let (before, x, span) = match line {
            None => {
                let start = if back { axis.to(&inner) } else { axis.from(&inner) };
                (NONE, start, (across.from(&inner), across.to(&inner)))
            }
            Some((from, to, a, b)) => {
                let i = (from..to).find(|i| if back { axis.mid(&laid[*i].1) < along } else { axis.mid(&laid[*i].1) > along }).unwrap_or(to);
                let start = |r: &Rect| if back { axis.to(r) } else { axis.from(r) };
                let end = |r: &Rect| if back { axis.from(r) } else { axis.to(r) };
                let half = if back { -gap / 2.0 } else { gap / 2.0 };
                let x = match (i.checked_sub(1).filter(|p| *p >= from), (i < to).then_some(i)) {
                    (Some(p), Some(n)) => (end(&laid[p].1) + start(&laid[n].1)) / 2.0,
                    (Some(p), None) => end(&laid[p].1) + half,
                    (None, Some(n)) => start(&laid[n].1) - half,
                    (None, None) => start(&inner),
                };
                // After the last one, but before what floats over them all.
                let mut before = laid.get(i).map_or_else(|| d.next(laid[to - 1].0).unwrap_or(NONE), |l| l.0);
                while before != NONE && skip(before) {
                    before = d.next(before).unwrap_or(NONE)
                }
                (before, x, if wraps { (a, b) } else { (across.from(&inner), across.to(&inner)) })
            }
        };
        let end = |v: f32| f.on(if axis == Axis::X { pt(x, v) } else { pt(v, x) });
        Some(Landing { parent, before, line: (end(span.0), end(span.1)) })
    }

    /// The first layer from here on: pages written by hand have line breaks between them.
    fn layer_from(&self, mut id: Id) -> Id {
        while id != NONE && !self.doc.is_layer(id) {
            id = self.doc.next(id).unwrap_or(NONE)
        }
        id
    }

    /// Puts a layer that stands by itself in `parent` so that its middle is at a point of the canvas.
    pub(crate) fn center_at(&mut self, s: &impl Sight, h: &Held, parent: Id, to: Pt) {
        let c = matrix_of(&self.doc, s, parent).back().unwrap_or_default().on(to) - h.drift();
        let r = h.frame.r;
        self.put(s, h.id, &Rect::new(self.whole(c.x as f32 - r.w / 2.0), self.whole(c.y as f32 - r.h / 2.0), r.w, r.h), (false, false))
    }
}

/// How a frame lays out, not counting what is carried over it: a frame with only free layers is free.
fn flow_of_others(e: &Editor, parent: Id, c: &Carry) -> Flow {
    match flow_of(&e.doc, parent) {
        Flow::Block if e.doc.layers(parent).all(|l| floats(&e.doc, l) || c.of.get(&l).is_some_and(|p| *p != parent)) => Flow::Free,
        f => f,
    }
}
