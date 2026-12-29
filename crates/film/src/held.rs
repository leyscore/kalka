// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A frame held at one moment of its animations, for the timeline: over the page it is drawn on, or for a
//! film of it. Nothing answers in it, and its clock is the one it is given.
use crate::film::{Film, Showing, Wear};
use crate::pose::{Frame, Now, Nudge, Put, Scrolled, Was, by_name};
use crate::reel::Reels;
use kalka_canvas::{Load, Wake};
use kalka_doc::{Doc, Id};
use kalka_gfx::{Gpu, Rect, Scene};
use kalka_proto::keys::Moves;
use std::time::Duration;

/// Where it goes and how: its corner in points, the points one of its pixels takes, the physical pixels in a
/// point and the part of the window it is seen in.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Place {
    pub x: f32,
    pub y: f32,
    pub zoom: f32,
    pub scale: f32,
    pub sight: Rect,
}

/// How the frame is placed while it comes or leaves, in its own pixels.
pub(crate) struct Stand {
    pub x: f32,
    pub y: f32,
    pub scale: f32,
    pub opacity: f32,
    /// Where the layers of the frame before were, and how far those that both have are on their way from there.
    pub from: Option<(Vec<Was>, f32)>,
}
impl Default for Stand {
    fn default() -> Stand {
        Stand { x: 0.0, y: 0.0, scale: 1.0, opacity: 1.0, from: None }
    }
}

pub struct Held {
    film: Film,
    reels: Reels,
    frame: Id,
    puts: Vec<Put>,
    looks: Vec<(usize, Wear)>,
    place: Place,
    ms: f32,
    /// By the names that lead to them, the layers that have come from the frame before, then those that have gone on to
    /// the next one and are not to be seen twice.
    moved: Vec<u64>,
    gone: Vec<u64>,
    ready: bool,
    /// Its objects that move have had a picture: before that they would leave the canvas for a moment.
    came: bool,
}
impl Held {
    pub fn new(frame: Id, load: Load, wake: Wake) -> Held {
        let place = Place { x: 0.0, y: 0.0, zoom: 1.0, scale: 1.0, sight: Rect::default() };
        Held { film: Film::new(load.clone(), wake.clone()), reels: Reels::new(load, wake), frame, puts: vec![], looks: vec![], place, ms: 0.0, moved: vec![], gone: vec![], ready: false, came: false }
    }
    pub fn frame(&self) -> Id {
        self.frame
    }
    /// All its pictures are those of the document as it is now.
    pub fn is_ready(&self) -> bool {
        self.ready
    }
    /// It has something to show, though perhaps not all of it as it is now.
    pub fn is_on(&self) -> bool {
        self.came && !self.puts.is_empty()
    }
    /// The engine failed on it.
    pub fn has_failed(&self) -> bool {
        self.film.has_failed(self.frame)
    }
    /// Frees its pictures. It is over.
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.reels.clear(gpu);
        self.film.clear(gpu)
    }

    /// Follows the document and places the layers as they are at `ms`. `moves` says it for the layers that are
    /// being changed, which the document does not know yet.
    pub fn prepare(&mut self, d: &Doc, ms: f32, moves: &[(Id, Moves)], place: Place, gpu: &mut Gpu) {
        self.prepare_as(d, ms, moves, place, &Stand::default(), gpu)
    }
    pub(crate) fn prepare_as(&mut self, d: &Doc, ms: f32, moves: &[(Id, Moves)], place: Place, stand: &Stand, gpu: &mut Gpu) {
        (self.place, self.ms) = (place, ms);
        self.film.begin(d, gpu);
        self.film.ask(d, self.frame);
        let k = place.zoom.max(0.001);
        let sight = Rect::new((place.sight.x - place.x) / k, (place.sight.y - place.y) / k, place.sight.w / k, place.sight.h / k);
        // What it cuts, it cuts itself: around it is the page.
        let first = Put { sx: stand.scale, sy: stand.scale, ..Put::at(Rect::new(-1e6, -1e6, 2e6, 2e6), stand.x, stand.y, stand.opacity) };
        // The layers that come from where they were have pictures of their own.
        let (mut starts, mut apart) = (vec![], vec![]);
        if let Some(((was, t), f)) = stand.from.as_ref().zip(self.film.laid(self.frame)) {
            let puts = f.pose(&Now::default(), Scrolled::default(), Put::at(first.clip, 0.0, 0.0, 1.0));
            let from = f.matched(&puts, by_name(f, was));
            let old = |i: usize| was.iter().find(|w| w.path == f.cells[i].path).map_or(puts[i].r, |w| w.r);
            apart = from.iter().enumerate().skip(1).filter(|(_, n)| **n != Nudge::NONE).map(|(i, _)| (i, old(i))).collect();
            self.moved = apart.iter().map(|a| f.cells[a.0].path).filter(|p| was.iter().any(|w| w.path == *p)).collect();
            starts = from.iter().map(|n| n.settled(*t)).collect()
        }
        let goes = |f: &Frame, i: usize| i > 0 && self.gone.contains(&f.cells[i].path);
        if let Some(f) = self.film.laid(self.frame).filter(|_| !self.gone.is_empty()) {
            apart = (0..f.cells.len()).filter(|i| goes(f, *i)).map(|i| (i, f.cells[i].rect)).collect()
        }
        // Those that only start to move, a gesture being recorded or a first key held: the document does not know it, and
        // they are still in the picture of the layer around them.
        if let Some(f) = self.film.laid(self.frame) {
            let new = |i: &usize| f.cells[*i].moves.is_none() && moves.iter().any(|m| m.0 == f.cells[*i].layer()) && apart.iter().all(|a| a.0 != *i);
            let new: Vec<_> = (1..f.cells.len()).filter(new).map(|i| (i, f.cells[i].rect)).collect();
            apart.extend(new)
        }
        // Once for the pictures to be asked where the layers are, once for those that came.
        for turn in 0..2 {
            let mut nudges = vec![];
            self.looks.clear();
            (self.puts, nudges) = match self.film.current(self.frame) {
                None => (vec![], nudges),
                Some(f) => {
                    nudges.resize(f.cells.len(), Nudge::NONE);
                    for (i, c) in f.cells.iter().enumerate() {
                        let Some(m) = moves.iter().find(|m| m.0 == c.layer()).map(|m| &m.1).or(c.moves.as_ref()) else { continue };
                        let ms = ms - c.late();
                        let x = m.drawn(ms, c.rect.w);
                        nudges[i] = Nudge::of(&x, c.hinge);
                        self.looks.extend(Wear::of(m, ms, x.blur).map(|w| (i, w)))
                    }
                    let matched = if starts.len() == f.cells.len() { &starts[..] } else { &[] };
                    (f.pose(&Now { matched, nudges: &nudges, ..Now::default() }, Scrolled::default(), first), nudges)
                }
            };
            if let Some((_, t)) = &stand.from
                && let Some(ground) = self.puts.first_mut()
            {
                // What the last frame alone had is seen until this one covers it.
                ground.opacity *= t.clamp(0.0, 1.0)
            }
            if let Some(f) = self.film.current(self.frame).filter(|_| !self.gone.is_empty()) {
                for i in (0..f.cells.len()).filter(|i| goes(f, *i)) {
                    self.puts[i..f.cells[i].end].iter_mut().for_each(|p| p.opacity = 0.0)
                }
            }
            if turn == 1 {
                break;
            }
            let showing = Showing { apart: &apart, scrolls: &[], outer: Scrolled::default(), first, puts: &self.puts, plays: true, now: 0.0 };
            self.ready = self.film.tend(self.frame, &showing, k * place.scale, sight, false) && self.film.is_fresh(self.frame)
        }
        if let Some(f) = self.film.current(self.frame) {
            let there: Vec<_> = f.cells.iter().zip(&self.puts).filter_map(|(c, p)| Some((c.id, c.video.as_ref()?, p.r))).collect();
            self.reels.follow(&there, k * place.scale, gpu);
            let turns = || f.cells.iter().filter_map(|c| Some((c.id, c.movie.as_deref()?)));
            // Its objects are where they are at that time, whichever way it goes.
            let at = Duration::from_secs_f32(ms.max(0.0) / 1000.0);
            turns().for_each(|(id, file)| self.reels.movies.place(id, file, Some(at)));
            self.reels.movies.follow(turns(), true, gpu);
            let right = turns().all(|t| self.reels.movies.is_right(t.0));
            self.ready &= right;
            self.came |= right
        }
        self.film.finish(place.sight.w * place.sight.h * place.scale * place.scale, gpu)
    }
    /// Its size in its own pixels, and where its layers are, once it has something to show.
    pub(crate) fn size(&self) -> Option<(f32, f32)> {
        Some(self.film.current(self.frame)?.size())
    }
    /// Those layers are drawn by the next frame from now on.
    pub(crate) fn leave(&mut self, gone: Vec<u64>) {
        self.ready &= self.gone == gone;
        self.gone = gone
    }
    pub(crate) fn moved(&self) -> &[u64] {
        &self.moved
    }
    pub(crate) fn places(&self) -> Vec<Was> {
        self.film.current(self.frame).map_or(vec![], |f| f.places(&self.puts))
    }
    /// `bend`: how round the corners of what it is seen through are.
    pub fn draw(&self, scene: &mut Scene, bend: f32) {
        let p = &self.place;
        self.film.draw(scene, self.frame, &self.puts, &[], &[], &self.looks, (p.x, p.y), p.zoom, (p.sight, bend), &self.reels, self.ms / 1000.0, 0.0)
    }
}
