// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an agent adds appears softly: what is behind it is laid over it, and goes. Only over a plain colour,
//! which is all that can be laid there without drawing the page twice.
use super::{finished, seen};
use crate::Kalka;
use crate::files::Files;
use kalka_canvas::Canvas;
use kalka_doc::{Change, Cursor, Doc, Id};
use kalka_style::Rgba;
use kalka_ui::{Color, Cx, Painter, Rect};
use std::collections::HashSet;
use std::sync::{Arc, Weak};

/// How long it takes, and how long one waits to be drawn at most, in seconds.
const LASTS: f64 = 0.2;
const WAITS: f64 = 0.25;
/// More at once are a page that opens: it is there at once.
const MOST: usize = 60;

struct New {
    id: Id,
    /// What is behind it; none for the page's own colour.
    over: Option<Rgba>,
    came: f64,
    /// Since when it is drawn.
    since: Option<f64>,
}
#[derive(Default)]
pub(crate) struct State {
    followed: Option<(Weak<Files>, Cursor)>,
    new: Vec<New>,
    /// The moment of the frame.
    now: f64,
}

/// Before each frame, once the agents did what they had to.
pub(crate) fn follow(k: &mut Kalka, cx: &mut Cx) {
    let still = k.own.prefs.still_agents || k.settings.is_calm(&k.own.prefs);
    let t = &k.tabs[k.tab];
    let d = &t.edit.doc;
    let files = Arc::downgrade(&t.files);
    let from = k.agents.fade.followed.take().filter(|f| f.0.ptr_eq(&files)).map(|f| f.1);
    let mut new = match from {
        Some(c) if !still && d.cursor() != c => came(d, c, &boards(k)),
        _ => vec![],
    };
    let now = cx.time();
    let drawn = t.canvas.as_ref().is_some_and(|c| !c.is_busy());
    let s = &mut k.agents.fade;
    s.now = now;
    s.followed = Some((files, d.cursor()));
    if from.is_none() || still {
        s.new.clear()
    }
    // One drawn in a frame that was just asked for is not there yet: it counts from the next one.
    for n in s.new.iter_mut().filter(|n| n.since.is_none() && (drawn || now - n.came > WAITS)) {
        n.since = Some(now)
    }
    s.new.retain(|n| n.since.is_none_or(|t| now - t < LASTS));
    if s.new.len() + new.len() <= MOST {
        s.new.extend(new.drain(..).map(|(id, over)| New { id, over, came: now, since: None }))
    }
    if !s.new.is_empty() {
        cx.again_in(0.0)
    }
}

/// The artboards agents write in, or just did.
fn boards(k: &Kalka) -> Vec<Id> {
    seen::boards(k).into_iter().chain(finished::boards(k)).collect()
}
/// The layers put in these artboards since, but for those in another new one, with what is behind each.
fn came(d: &Doc, since: Cursor, boards: &[Id]) -> Vec<(Id, Option<Rgba>)> {
    let put: HashSet<Id> = d.changes_since(since).iter().filter_map(|c| if let Change::Inserted { node, .. } = c { Some(*node) } else { None }).collect();
    if put.is_empty() || boards.is_empty() {
        return vec![];
    }
    let mut all: Vec<Id> = put.iter().copied().filter(|i| d.is_layer(*i) && !d.up(*i).skip(1).any(|p| put.contains(&p)) && d.artboard_of(*i).is_some_and(|b| boards.contains(&b))).take(MOST + 1).collect();
    all.sort_unstable();
    all.into_iter().filter_map(|i| if d.is_artboard(i) { Some((i, None)) } else { Some((i, Some(behind(d, i)?))) }).collect()
}
/// The one colour behind a layer.
fn behind(d: &Doc, id: Id) -> Option<Rgba> {
    for p in d.up(id).skip(1) {
        let is_plain = matches!(&*d.look(p, "background-image"), "" | "none");
        let all = d.look(p, "background");
        let one = Rgba::parse(&all).or_else(|| Rgba::parse(&d.look(p, "background-color")));
        match one {
            Some(c) if is_plain && c.a >= 1.0 => return Some(c),
            Some(c) if is_plain && c.a <= 0.0 => {}
            None if is_plain && matches!(all.trim(), "" | "none" | "transparent") => {}
            _ => return None,
        }
        if d.is_artboard(p) {
            return None;
        }
    }
    None
}

/// Right over the design. `r` is the view.
pub(crate) fn paint(k: &Kalka, c: &Canvas, p: &mut Painter, r: Rect) {
    let (e, now) = (&k.now().edit, k.agents.fade.now);
    for n in &k.agents.fade.new {
        let Some(b) = c.rect_of(&e.doc, n.id).map(|b| e.camera.rect_to_view(b).moved(r.x, r.y)).filter(|b| b.touches(&r)) else { continue };
        let ground = n.over.map_or_else(|| crate::design::ground(k).of(p.light), |c| Color(c.bits()));
        let left = n.since.map_or(1.0, |t| 1.0 - ((now - t) / LASTS).clamp(0.0, 1.0) as f32);
        p.scene.rounded(b, [0.0; 4], ground.fade(left * left), 0.0, Color::CLEAR)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_what_stands_on_one_colour_appears_softly() {
        let mut d = kalka_files::blank();
        let body = d.pages()[0].body;
        kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 400.0));
        let board = d.layers(body).next().unwrap();
        d.begin("Draw");
        d.read_inner("<div style='background:#112233'></div><div style='background:linear-gradient(red,blue)'></div><div></div>", board);
        d.commit();
        let all: Vec<Id> = d.layers(board).collect();
        let c = d.cursor();
        d.begin("Draw");
        for i in &all {
            let (p, b) = (d.create("p"), d.create("b"));
            d.insert(p, *i, kalka_doc::NONE);
            d.insert(b, p, kalka_doc::NONE)
        }
        d.commit();
        let got = came(&d, c, &[board]);
        let one = |i: usize| got.iter().find(|g| d.parent(g.0) == Some(all[i])).map(|g| g.1.unwrap().bits());
        assert_eq!((one(0), one(1)), (Some(0x112233ff), None), "{got:?}");
        // The white of the artboard is behind the last one.
        assert_eq!(one(2), Some(0xffffffff));
        assert!(came(&d, c, &[]).is_empty() && came(&d, d.cursor(), &[board]).is_empty())
    }
}
