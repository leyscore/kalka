// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A frame that plays in the chat, over its picture: when its animation is what an answer changed, a picture at rest
//! shows nothing. One plays at a time: the one under the pointer, else one that was not seen yet.
use crate::Kalka;
use kalka_doc::{Doc, Id};
use kalka_export::Excerpt;
use kalka_film::{Place, Reel};
use kalka_gfx::{Gpu, Rect};
use kalka_proto::keys::LAST;
use kalka_proto::scenes::{Into, Moment, Scene, Scenes};
use kalka_ui::{Cx, Painter};
use std::cell::Cell;

/// How long its last moment stays before it plays again under the pointer, in milliseconds.
const REST: f32 = 900.0;

/// The frame as the answer left it, whatever happens to it later.
pub(super) struct Film {
    pub part: Excerpt,
    /// Once through, in milliseconds.
    pub long: f32,
    /// It played by itself once.
    pub seen: bool,
}
/// Which picture: its conversation, its answer, its frame.
pub(super) type Which = (u64, usize, Id);
/// What a picture asks when it is drawn.
#[derive(Clone, Copy)]
pub(super) struct Wish {
    pub of: Which,
    /// The frame's corner on the window, how many points one of its pixels takes, and its size.
    pub at: (f32, f32),
    pub zoom: f32,
    pub size: (f32, f32),
    pub sight: Rect,
    pub hot: bool,
}
struct On {
    of: Which,
    doc: Doc,
    frame: Id,
    long: f32,
    reel: Reel,
    /// When it began: once its first picture is ready.
    since: Option<f64>,
}
#[derive(Default)]
pub(super) struct State {
    on: Option<On>,
    wish: Cell<Option<Wish>>,
}
impl State {
    /// A picture that could play is drawn. `new`: it never played.
    pub fn wants(&self, w: Wish, new: bool) {
        let plays = |of: Which| self.on.as_ref().is_some_and(|o| o.of == of);
        let rank = |w: &Wish| (w.hot, plays(w.of));
        if (w.hot || new || plays(w.of)) && self.wish.get().is_none_or(|o| rank(&w) > rank(&o)) {
            self.wish.set(Some(w))
        }
    }
    /// It has something to show in place of the picture at rest.
    pub fn is_on(&self, of: Which) -> bool {
        self.on.as_ref().is_some_and(|o| o.of == of && o.since.is_some() && o.reel.is_on() && !o.reel.has_failed())
    }
    pub fn draw(&self, p: &mut Painter, bend: f32) {
        if let Some(o) = &self.on {
            o.reel.draw_round(p.scene, bend)
        }
    }
    /// How far it is, from 0 to 1.
    pub fn share(&self, of: Which, now: f64) -> Option<f32> {
        let o = self.on.as_ref().filter(|o| o.of == of)?;
        Some(((now - o.since?) as f32 * 1000.0 / o.long).clamp(0.0, 1.0))
    }
}

pub(crate) fn before_frame(k: &mut Kalka, gpu: &mut Gpu, cx: &mut Cx) {
    let mut s = std::mem::take(&mut k.agents.plays);
    let calm = cx.is_calm() || k.settings.is_calm(&k.own.prefs);
    let wish = s.wish.take().filter(|_| !calm);
    if s.on.as_ref().is_some_and(|o| wish.is_none_or(|w| w.of != o.of) || o.reel.has_failed())
        && let Some(mut o) = s.on.take()
    {
        o.reel.clear(gpu)
    }
    if let Some(w) = wish {
        if s.on.is_none() {
            s.on = begin(k, w.of)
        }
        if let Some(o) = &mut s.on {
            let mut ms = o.since.map_or(0.0, |t| (cx.time() - t) as f32 * 1000.0);
            let is_over = ms > o.long + REST;
            if is_over && w.hot {
                (o.since, ms) = (Some(cx.time()), 0.0)
            }
            let alone = Scenes { all: vec![Scene { frame: o.frame, long: LAST, into: Into::default() }], sounds: vec![] };
            let place = Place { x: w.at.0, y: w.at.1, zoom: w.zoom, scale: cx.scale(), sight: w.sight };
            o.reel.prepare(&o.doc, &alone, Moment { scene: 0, ms: ms.min(o.long), into: None }, false, &[], w.size, place, gpu);
            if o.since.is_none() && o.reel.is_ready() {
                o.since = Some(cx.time())
            }
            // The engine wakes the window when it has its first picture.
            if o.since.is_some() {
                cx.again_in(0.0)
            }
            if is_over && !w.hot {
                o.reel.clear(gpu);
                s.on = None
            }
        }
    }
    k.agents.plays = s
}
fn begin(k: &mut Kalka, of: Which) -> Option<On> {
    let (load, wake) = (k.load(), k.wake.clone());
    let film = k.agents.chats.iter_mut().find(|c| c.number == of.0)?.changes.film(of.1, of.2)?;
    film.seen = true;
    let (doc, roots) = film.part.open();
    Some(On { of, frame: roots.first()?.id, doc, long: film.long, reel: Reel::new(load, wake), since: None })
}
