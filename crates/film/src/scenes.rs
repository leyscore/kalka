// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The film of a page at a moment: a scene, or two while one comes after the other. The one that follows is made ready
//! before its time.
use crate::held::{Held, Place, Stand};
use crate::pose::Was;
use kalka_canvas::{Load, Wake};
use kalka_doc::{Doc, Id};
use kalka_gfx::{Gpu, Rect, Scene};
use kalka_proto::keys::Moves;
use kalka_proto::scenes::{Aside, How, Moment, Scenes};

/// How long before its time a scene is asked for, in milliseconds.
const AHEAD: f32 = 2500.0;

pub struct Reel {
    load: Load,
    wake: Wake,
    /// The scenes near the moment, each with its pictures.
    held: Vec<Held>,
    /// Those on show, the one drawn last on top.
    on: Vec<Id>,
    /// The film, on the window.
    area: Rect,
}
impl Reel {
    pub fn new(load: Load, wake: Wake) -> Reel {
        Reel { load, wake, held: vec![], on: vec![], area: Rect::default() }
    }
    /// Frees its pictures. It is over.
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.held.drain(..).for_each(|mut h| h.clear(gpu))
    }
    fn of(&self, frame: Id) -> Option<&Held> {
        self.held.iter().find(|h| h.frame() == frame)
    }
    fn shown(&self) -> impl Iterator<Item = &Held> {
        self.on.iter().filter_map(|f| self.of(*f))
    }
    /// All its pictures are those of the document as it is now.
    pub fn is_ready(&self) -> bool {
        !self.on.is_empty() && self.shown().all(Held::is_ready)
    }
    /// It has something to show, though perhaps not all of it as it is now.
    pub fn is_on(&self) -> bool {
        self.shown().any(Held::is_on)
    }
    /// The engine failed on what it shows.
    pub fn has_failed(&self) -> bool {
        self.shown().any(Held::has_failed)
    }
    pub fn area(&self) -> Rect {
        self.area
    }

    /// Follows the document and shows the film at a moment of one of its scenes. `place` is where the film goes, and
    /// `size` that of its pictures: a frame of another size is as large as it fits, in the middle. `moves` says how the
    /// layers that are being changed go, which the document does not know yet.
    #[expect(clippy::too_many_arguments)]
    pub fn prepare(&mut self, d: &Doc, s: &Scenes, at: Moment, plays: bool, moves: &[(Id, Moves)], size: (f32, f32), place: Place, gpu: &mut Gpu) {
        self.area = Rect::new(place.x, place.y, size.0 * place.zoom, size.1 * place.zoom);
        let Some(now) = s.all.get(at.scene) else { return };
        let before = at.into.and_then(|t| Some((s.all.get(at.scene.checked_sub(1)?)?, t)));
        let next = s.all.get(at.scene + 1).filter(|_| plays && now.long as f32 - at.ms < AHEAD);
        let wanted: Vec<Id> = before.iter().map(|b| b.0.frame).chain([now.frame]).chain(next.map(|n| n.frame)).collect();
        for mut h in self.held.extract_if(.., |h| !wanted.contains(&h.frame())) {
            h.clear(gpu)
        }
        for f in &wanted {
            if self.of(*f).is_none() {
                self.held.push(Held::new(*f, self.load.clone(), self.wake.clone()))
            }
        }
        // Alone, what goes past a frame is seen as on the canvas.
        let sight = if s.all.len() > 1 { place.sight.cut(&self.area) } else { place.sight };
        let area = self.area;
        // Where a frame goes: how many points one of its pixels takes, and its corner.
        let fit = |h: &Held| {
            let (w, height) = h.size().filter(|s| s.0 > 0.0 && s.1 > 0.0).unwrap_or(size);
            let zoom = (area.w / w).min(area.h / height);
            (Place { x: area.x + (area.w - w * zoom) / 2.0, y: area.y + (area.h - height * zoom) / 2.0, zoom, scale: place.scale, sight }, (w, height))
        };
        let stand = |a: Aside, p: &Place, (w, h): (f32, f32)| Stand { x: a.x * area.w / p.zoom + (1.0 - a.scale) * w / 2.0, y: a.y * area.h / p.zoom + (1.0 - a.scale) * h / 2.0, scale: a.scale, opacity: a.opacity, from: None };
        let follows = before.is_some() && now.into.how == How::Follow;
        for h in &mut self.held {
            if !(follows && before.is_some_and(|b| b.0.frame == h.frame())) {
                h.leave(vec![])
            }
        }
        let (mut from, mut comes) = (None, Aside::NONE);
        self.on.clear();
        if let Some((old, t)) = before
            && let Some(h) = self.held.iter_mut().find(|h| h.frame() == old.frame)
        {
            let (p, size) = fit(h);
            let (leaves, c) = now.into.at(t);
            comes = c;
            // It goes on while it leaves.
            h.prepare_as(d, old.long as f32 + at.ms, &[], p, &stand(leaves, &p, size), gpu);
            if follows {
                from = Some((h.places(), p, t))
            }
            self.on.push(old.frame)
        }
        if let Some(h) = self.held.iter_mut().find(|h| h.frame() == now.frame) {
            let (p, size) = fit(h);
            let mut to = stand(comes, &p, size);
            to.from = from.map(|(all, was, t)| {
                // The two frames are perhaps not of the same size.
                let k = was.zoom / p.zoom;
                let (x, y) = ((was.x - p.x) / p.zoom, (was.y - p.y) / p.zoom);
                (all.into_iter().map(|w| Was { r: Rect::new(w.r.x * k + x, w.r.y * k + y, w.r.w * k, w.r.h * k), ..w }).collect(), t)
            });
            h.prepare_as(d, at.ms, moves, p, &to, gpu);
            if let Some((old, _)) = before.filter(|_| follows) {
                let moved = h.moved().to_vec();
                if let Some(o) = self.held.iter_mut().find(|h| h.frame() == old.frame) {
                    o.leave(moved)
                }
            }
            self.on.push(now.frame)
        }
        if let Some(n) = next
            && let Some(h) = self.held.iter_mut().find(|h| h.frame() == n.frame)
        {
            let (p, _) = fit(h);
            h.prepare(d, 0.0, &[], p, gpu)
        }
    }
    pub fn draw(&self, scene: &mut Scene) {
        self.draw_round(scene, 0.0)
    }
    /// The same through a place with round corners.
    pub fn draw_round(&self, scene: &mut Scene, bend: f32) {
        self.shown().for_each(|h| h.draw(scene, bend))
    }
}
