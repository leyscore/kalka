// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The arrows between the screens of a page, over the canvas: drawn, picked, pulled from one screen to
//! another, and their labels typed in place. One chosen is pulled where the hand wants it: its ends to another side or
//! another screen, its line through any place; `bar` holds its look.
mod bar;
mod route;
#[cfg(test)]
mod tests;
mod way;
use crate::marks::Seen;
use crate::shell::Pop;
use crate::{Kalka, t};
use kalka_canvas::Canvas;
use kalka_doc::{Doc, Id};
use kalka_edit::{Editor, Tool};
use kalka_gfx::Path;
use kalka_notes::about::{self, Arrow, LONGEST_LABEL, MOST_THROUGH, Shape, Side, Spot};
use kalka_notes::arrows;
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Cursor, Field, Float, Key, Mods, Painter, Pointer, Rect, Ui, bx, txt};
use route::Pt;
pub use bar::view as bar;

/// Neither the blue of the selection and of the prototype nor the purple of components.
const ARROW: Ink = Ink::same(0xc2570cff);
const WIDE: f32 = 1.5;
const WIDE_PICKED: f32 = 3.0;
/// The radius of the corners.
const TURN: f32 = 8.0;
const HEAD: f32 = 9.0;
/// In the same place as the numbers of the icons, above all the others.
const HEADS: u64 = 8 << 32;
const LABEL_H: f32 = 20.0;
const LABEL_PAD: f32 = 7.0;
/// The most of a label that shows.
const LABEL_W: f32 = 160.0;
/// How near a press takes the line, and how near its ends it belongs to the screen.
const REACH: f32 = 6.0;
const END: f32 = 10.0;
/// The same for the arrow chosen, and how wide the part under the pointer lights up.
const REACH_PICKED: f32 = 9.0;
const LIT: f32 = 11.0;
/// How near one takes an end or a place it was pulled to, and how far the hand goes before anything moves.
const GRIP: f32 = 9.0;
const END_GRIP: f32 = 12.0;
const STILL: f32 = 3.0;
/// How near a place falls in line with the screens and its neighbours.
const SNAP: f32 = 6.0;
/// The same for a part pushed aside, with those that go its way.
const LEVEL: f32 = 4.0;
/// How far out of a screen an end still holds to its side.
const NEAR: f32 = 28.0;
/// The part of a screen, from its edges, where an end takes the side; further in, the arrow finds its own.
const RIM: f32 = 0.3;
/// How much longer its places may make an arrow whose end was moved.
const DETOUR: f32 = 1.35;
/// Seen from further than this, a label shows only where it hides nothing: neither the name of a screen nor another
/// label, nor more than this part of a screen's width. It comes back under the pointer.
const FAR: f32 = 0.75;
const HIDES: f32 = 0.15;
/// The place of a screen's name, over it.
const NAME_H: f32 = 22.0;
/// How many files are remembered to have their arrows hidden.
const MOST_HIDDEN: usize = 200;
const DASH: (f32, f32) = (7.0, 5.0);

#[derive(Default)]
pub struct State {
    /// The arrow chosen, in this tab and on this page.
    picked: Option<(u64, usize, String)>,
    pull: Option<Pull>,
    held: Option<Held>,
    /// How the last arrow was made to look: the next one looks the same.
    look: Option<Look>,
    typed: Typing,
    /// The corner of the view in the window, at the last press.
    corner: Pt,
}
/// From a screen to a point of the view, over a screen it can go to.
#[derive(Clone, Copy)]
struct Pull {
    from: Id,
    at: Pt,
    over: Option<Id>,
}
/// What the hand has of an arrow.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Grip {
    Start,
    End,
    /// A place it goes through, by its rank.
    Place(usize),
    /// The line itself, where a place of this rank comes with the first move.
    Line(usize),
    /// A part between two right angles: it alone moves, across itself.
    Part(usize),
}
/// An arrow being pulled: it is drawn from here, and the document has it when the hand lets go.
#[derive(Clone)]
struct Held {
    grip: Grip,
    /// Where the hand came down, in the view, and what it holds from there, on the canvas.
    down: Pt,
    off: Pt,
    moved: bool,
    was: Arrow,
    now: Arrow,
    ends: (Id, Id),
    /// Its corners when the hand came down, on the canvas, and the part its label was on.
    path: Vec<Pt>,
    on: usize,
    /// The part in the hand, as the arrow now is.
    part: usize,
    /// Where the end in the hand is, on the canvas, while it holds to nothing.
    loose: Option<Pt>,
}
#[derive(Clone, PartialEq, Default)]
struct Look {
    shape: Shape,
    dashed: bool,
    color: String,
}
#[derive(Default)]
struct Typing {
    id: String,
    was: String,
    now: String,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Typed(String),
    Leave { keep: bool },
    Shape(Shape),
    Dash,
    /// `#rrggbb`, or nothing for the colour of all arrows.
    Color(String),
    Turn,
    Delete,
}

/// An arrow where it is drawn, in the view.
struct Placed {
    arrow: Arrow,
    ends: (Id, Id),
    /// Its line, corners rounded.
    points: Vec<Pt>,
    /// Its corners, in the view and on the canvas, and the part its label is on; none for a curve.
    corners: Vec<Pt>,
    path: Vec<Pt>,
    on: usize,
    /// Each corner was put by hand.
    drawn: bool,
    /// The places it goes through.
    through: Vec<Pt>,
    label_at: Pt,
    /// Its label would hide what is around it.
    tight: bool,
}
impl Placed {
    /// Its label's box, as wide as `wide` says its words are.
    fn label(&self, wide: f32) -> Option<Rect> {
        (!self.tight && !self.arrow.label.is_empty()).then(|| self.pill(wide))
    }
    fn pill(&self, wide: f32) -> Rect {
        let w = wide.min(LABEL_W) + 2.0 * LABEL_PAD;
        Rect::new(self.label_at.0 - w / 2.0, self.label_at.1 - LABEL_H / 2.0, w, LABEL_H)
    }
    /// Near its ends the press is for the screen, but for the arrow chosen, whose ends are gripped.
    fn is_on_line(&self, x: f32, y: f32, picked: bool) -> bool {
        let near = |p: Option<&Pt>| !picked && p.is_some_and(|p| (p.0 - x).hypot(p.1 - y) < END);
        !near(self.points.first()) && !near(self.points.last()) && way::along(&self.points, (x, y)).1 < if picked { REACH_PICKED } else { REACH }
    }
    fn tips(&self) -> (Pt, Pt) {
        (self.points[0], self.points[self.points.len() - 1])
    }
    /// What a press on the chosen arrow takes, its label being this wide.
    fn grip(&self, x: f32, y: f32, wide: f32) -> Option<Grip> {
        let near = |p: Pt| (p.0 - x).hypot(p.1 - y) < GRIP;
        let (start, end) = self.tips();
        if near(end) {
            return Some(Grip::End);
        }
        if near(start) {
            return Some(Grip::Start);
        }
        let label = self.label(wide).is_some_and(|b| b.holds(x, y));
        if self.arrow.shape == Shape::Elbow {
            // Its label is pushed with the part it is on.
            let part = if label { Some(self.on) } else { self.part(x, y) };
            return part.map(Grip::Part);
        }
        if let Some(i) = self.through.iter().position(|p| near(*p)) {
            return Some(Grip::Place(i));
        }
        if let Some(i) = self.through.iter().position(|p| label && way::length(*p, self.label_at) < 1.0) {
            return Some(Grip::Place(i));
        }
        (label || self.is_on_line(x, y, true)).then(|| Grip::Line(self.rank(if label { self.label_at } else { (x, y) })))
    }
    /// The part between two right angles this point is on.
    fn part(&self, x: f32, y: f32) -> Option<usize> {
        let far = |i: &usize| way::along(&self.corners[*i..i + 2], (x, y)).1;
        (0..self.corners.len().saturating_sub(1)).min_by(|i, j| far(i).total_cmp(&far(j))).filter(|_| self.is_on_line(x, y, true))
    }
    fn is_upright(&self, part: usize) -> bool {
        let (p, q) = (self.corners[part], self.corners[part + 1]);
        (p.0 - q.0).abs() < (p.1 - q.1).abs()
    }
    /// The pointer over what it would take: the ways it can move.
    fn cursor(&self, grip: Grip, at: Pt) -> Cursor {
        match grip {
            Grip::Start | Grip::End => Cursor::Grab,
            Grip::Place(_) => Cursor::Move,
            Grip::Part(i) => if self.is_upright(i) { Cursor::SizeX } else { Cursor::SizeY },
            Grip::Line(_) => {
                let far = way::along(&self.points, at).0;
                let (p, q) = (way::at(&self.points, (far - 6.0).max(0.0)), way::at(&self.points, far + 6.0));
                // Across the line there, to the nearest of the four ways.
                let turn = (q.1 - p.1).atan2(q.0 - p.0) / std::f32::consts::FRAC_PI_4;
                match (turn.round() as i32).rem_euclid(4) {
                    0 => Cursor::SizeY,
                    1 => Cursor::SizeNeSw,
                    2 => Cursor::SizeX,
                    _ => Cursor::SizeNwSe,
                }
            }
        }
    }
    /// How many of its places come before this point of its line.
    fn rank(&self, p: Pt) -> usize {
        let far = way::along(&self.points, p).0;
        self.through.iter().filter(|t| way::along(&self.points, **t).0 < far).count()
    }
}

/// The boxes of the screens of the page.
fn boxes(d: &Doc, c: &Canvas, page: usize) -> Vec<(Id, Rect)> {
    fn inside(d: &Doc, c: &Canvas, section: Id, out: &mut Vec<(Id, Rect)>) {
        for (id, b) in c.rects_in(d, section) {
            if arrows::is_section(d, id) { inside(d, c, id, out) } else { out.push((id, b)) }
        }
    }
    let mut out = vec![];
    for id in d.pages().get(page).into_iter().flat_map(|p| d.layers(p.body)) {
        if arrows::is_section(d, id) { inside(d, c, id, &mut out) } else { out.extend(c.rect_of(d, id).map(|b| (id, b))) }
    }
    out
}
/// Every arrow of a page. The one in the hand is where the hand has it.
fn placed(d: &Doc, c: &Canvas, page: usize, camera: &kalka_canvas::Camera, held: Option<&Held>) -> Vec<Placed> {
    let mut all = arrows::arrows(d, page);
    if all.is_empty() {
        return vec![];
    }
    let held = held.filter(|h| h.moved);
    if let Some((h, a)) = held.and_then(|h| Some((h, all.iter_mut().find(|a| a.0.id == h.now.id)?))) {
        *a = (h.now.clone(), h.ends.0, h.ends.1)
    }
    let at = boxes(d, c, page);
    let rects: Vec<Rect> = at.iter().map(|b| b.1).collect();
    let of = |id: Id| at.iter().find(|b| b.0 == id).map(|b| b.1);
    let mut out = vec![];
    for (arrow, from, to) in &all {
        let (Some(mut a), Some(mut b)) = (of(*from), of(*to)) else { continue };
        if let Some((h, p)) = held.filter(|h| h.now.id == arrow.id).and_then(|h| Some((h, h.loose?))) {
            *if h.grip == Grip::Start { &mut a } else { &mut b } = Rect::new(p.0, p.1, 0.0, 0.0)
        }
        // Two screens that lead to each other have their arrows side by side.
        let both = all.iter().any(|o| o.1 == *to && o.2 == *from);
        let lane = if !both { 0.5 } else if arrow.from < arrow.to { 1.0 / 3.0 } else { 2.0 / 3.0 };
        out.push(place(arrow.clone(), (*from, *to), (&a, &b), &rects, lane, camera))
    }
    if camera.zoom < FAR {
        let screens = at.iter().map(|(id, b)| {
            let r = camera.rect_to_view(*b);
            (r, Rect::new(r.x, r.y - NAME_H, wide(&d.layer_name(*id)).min(r.w), NAME_H - 2.0))
        });
        make_room(&mut out, &screens.collect::<Vec<_>>())
    }
    out
}
/// Leaves out the labels that would hide something. The screens come with the boxes of their names.
fn make_room(all: &mut [Placed], screens: &[(Rect, Rect)]) {
    let mut taken: Vec<Rect> = vec![];
    for a in all {
        let Some(b) = a.label(wide(&a.arrow.label)) else { continue };
        let over = |r: &Rect| r.touches(&b) && b.right().min(r.right()) - b.x.max(r.x) > r.w * HIDES;
        a.tight = screens.iter().any(|(r, name)| over(r) || name.touches(&b)) || taken.iter().any(|t| t.grown(2.0).touches(&b));
        if !a.tight {
            taken.push(b)
        }
    }
}
fn place(arrow: Arrow, ends: (Id, Id), (a, b): (&Rect, &Rect), all: &[Rect], lane: f32, camera: &kalka_canvas::Camera) -> Placed {
    let o = way::origin(a, b);
    let through: Vec<Pt> = arrow.through.iter().map(|p| (p.0 + o.0, p.1 + o.1)).collect();
    let w = way::way(&arrow, a, b, &through, all, lane, 10.0 / camera.zoom);
    let corners: Vec<Pt> = w.points.iter().map(|p| view(camera, *p)).collect();
    let through: Vec<Pt> = through.iter().map(|p| view(camera, *p)).collect();
    let points = if w.curved { corners.clone() } else { rounded(&corners) };
    let middle = way::total(&points) / 2.0;
    // Where it was pulled to, so that the label is where the hand left it.
    let there = through.iter().filter(|_| !w.drawn).copied().min_by(|p, q| (way::along(&points, *p).0 - middle).abs().total_cmp(&(way::along(&points, *q).0 - middle).abs()));
    let mut on = w.part.unwrap_or(0);
    let label_at = match (there, w.part) {
        (Some(p), _) => {
            on = (0..corners.len() - 1).min_by(|i, j| way::along(&corners[*i..i + 2], p).1.total_cmp(&way::along(&corners[*j..j + 2], p).1)).unwrap_or(0);
            p
        }
        (None, None) => way::at(&points, middle),
        (None, Some(part)) => {
            // On the part of its own, unless its words would hide that one whole: then on the longest.
            let long = |i: usize| way::length(corners[i], corners[i + 1]);
            let lies = (corners[part].1 - corners[part + 1].1).abs() < 1.0;
            let needs = if lies { wide(&arrow.label).min(LABEL_W) + 2.0 * LABEL_PAD } else { LABEL_H } + 3.0 * HEAD;
            let part = if arrow.label.is_empty() || w.drawn && arrow.label_on.is_some() || long(part) >= needs { part } else { (0..corners.len() - 1).max_by(|a, b| long(*a).total_cmp(&long(*b))).unwrap_or(part) };
            on = part;
            let (p, q) = (corners[part], corners[part + 1]);
            // Over a short arrow it would hide it all, its point too.
            let up = if lies && long(part) < needs && !w.drawn { LABEL_H / 2.0 + 7.0 } else { 0.0 };
            ((p.0 + q.0) / 2.0, (p.1 + q.1) / 2.0 - up)
        }
    };
    let (corners, path) = if w.curved { (vec![], vec![]) } else { (corners, w.points) };
    Placed { arrow, ends, points, corners, path, on, drawn: w.drawn, through, label_at, tight: false }
}

fn view(c: &kalka_canvas::Camera, p: Pt) -> Pt {
    let r = c.rect_to_view(Rect::new(p.0, p.1, 0.0, 0.0));
    (r.x, r.y)
}
/// About as wide as a label is drawn, where nothing can measure it.
fn wide(words: &str) -> f32 {
    words.chars().map(|c| if c.is_ascii() { 6.2 } else { 11.0 }).sum()
}

fn shows(k: &Kalka) -> bool {
    !k.is_home() && are_shown(k)
}
/// Whether the arrows of the file show: as chosen in its tab, else as the last time it was open.
pub fn are_shown(k: &Kalka) -> bool {
    if k.is_home() {
        return true;
    }
    let t = k.now();
    let hidden = |p: &std::path::PathBuf| k.own.prefs.arrows_hidden.iter().any(|h| std::path::Path::new(h) == p);
    t.arrows.unwrap_or_else(|| !t.path.as_ref().is_some_and(hidden))
}
pub fn show(k: &mut Kalka, on: bool) {
    if !k.is_home() {
        k.now_mut().arrows = Some(on);
        keep_choice(k)
    }
}
/// A choice is kept with the path of the file, which a new one only gets when it is saved.
fn keep_choice(k: &mut Kalka) {
    let t = k.now();
    let (Some(on), Some(path)) = (t.arrows, t.path.as_ref().map(|p| p.to_string_lossy().into_owned())) else { return };
    if k.own.prefs.arrows_hidden.contains(&path) == on {
        k.own.prefs.set(|p| {
            p.arrows_hidden.retain(|h| *h != path);
            if !on {
                p.arrows_hidden.push(path)
            }
            let more = p.arrows_hidden.len().saturating_sub(MOST_HIDDEN);
            p.arrows_hidden.drain(..more);
        })
    }
}
/// Whether the page on screen has arrows, hidden or not.
pub fn has_some(k: &Kalka) -> bool {
    let e = &k.now().edit;
    e.doc.pages().get(e.page).is_some_and(|p| !about::arrows(&e.doc, p.body).is_empty())
}
/// The arrow a point of the view takes. A label always does; with Move, a line over a layer leaves the press
/// to the layer.
fn at(k: &Kalka, x: f32, y: f32) -> Option<Placed> {
    let e = &k.now().edit;
    let c = k.now().canvas.as_ref().filter(|_| shows(k) && matches!(e.tool, Tool::Move | Tool::Link) && e.points().is_none() && e.typing().is_none() && !e.is_busy())?;
    let mut all = placed(&e.doc, c, e.page, &e.camera, None);
    // The one chosen is over the others, and over the layers.
    let own = picked(k);
    all.iter_mut().filter(|p| own == Some(&p.arrow.id)).for_each(|p| p.tight = false);
    if let Some(i) = all.iter().position(|p| own == Some(&p.arrow.id) && p.grip(x, y, wide(&p.arrow.label)).is_some()) {
        return Some(all.swap_remove(i));
    }
    if let Some(i) = all.iter().rposition(|p| p.label(wide(&p.arrow.label)).is_some_and(|b| b.holds(x, y))) {
        return Some(all.swap_remove(i));
    }
    let i = all.iter().rposition(|p| p.is_on_line(x, y, false))?;
    if e.tool == Tool::Move {
        let on = e.camera.to_canvas(x, y);
        if e.grip_at(c, x, y).is_some() || e.knob_at(c, x, y).is_some() || e.layer_at(c, on.0, on.1, false).is_some() {
            return None;
        }
    }
    Some(all.swap_remove(i))
}
fn screen_at(e: &Editor, c: &Canvas, x: f32, y: f32) -> Option<(Id, Rect)> {
    let on = e.camera.to_canvas(x, y);
    boxes(&e.doc, c, e.page).into_iter().rev().find(|b| b.1.holds(on.0, on.1))
}

/// The arrow chosen, as long as it is there and no layer is.
pub fn picked(k: &Kalka) -> Option<&str> {
    // Without a document there is nothing to look at.
    let (tab, page, id) = k.screens.picked.as_ref().filter(|_| !k.is_home())?;
    let t = k.now();
    let there = shows(k) && *tab == t.care.id && *page == t.edit.page && t.edit.picked().is_empty() && matches!(t.edit.tool, Tool::Move | Tool::Link);
    (there && arrows::arrows(&t.edit.doc, *page).iter().any(|a| a.0.id == *id)).then_some(id)
}
fn pick(k: &mut Kalka, id: &str) {
    let t = k.now_mut();
    t.edit.unpick();
    let at = (t.care.id, t.edit.page, id.to_string());
    k.screens.picked = Some(at)
}
/// After each event: what took its place unpicks it for good.
pub fn settle(k: &mut Kalka) {
    if !k.is_home() {
        keep_choice(k)
    }
    if k.screens.picked.is_some() && (k.is_home() || picked(k).is_none()) {
        (k.screens.picked, k.screens.held) = (None, None)
    }
}
/// Takes the chosen arrow away. `false` when there is none.
pub fn delete(k: &mut Kalka) -> bool {
    let Some(id) = picked(k).map(String::from) else { return false };
    let e = &mut k.now_mut().edit;
    e.doc.begin("Delete screen arrow");
    arrows::remove(&mut e.doc, e.page, &id);
    e.doc.commit();
    k.screens.picked = None;
    true
}
pub fn key(k: &mut Kalka, key: Key, _: Mods) -> bool {
    if key != Key::Esc {
        return false;
    }
    k.screens.pull.take().is_some() || k.screens.held.take().is_some() || k.screens.picked.take().is_some()
}

fn write(k: &mut Kalka, id: String, was: String) {
    k.screens.typed = Typing { id, now: was.clone(), was };
    k.pop = Some(Pop::Arrow)
}

/// What the pointer does to the arrows. `false` when it is for the editor.
pub fn pointer(k: &mut Kalka, p: &Pointer) -> bool {
    let linking = k.now().edit.tool == Tool::Link;
    k.screens.corner = (p.rect.x, p.rect.y);
    match p.act {
        Act::Down if p.button == Button::Left => {
            (k.screens.pull, k.screens.held) = (None, None);
            if let Some(a) = at(k, p.x, p.y) {
                pick(k, &a.arrow.id);
                if p.clicks == 2 {
                    write(k, a.arrow.id, a.arrow.label)
                } else {
                    k.screens.held = hold(&a, (p.x, p.y), k.now().edit.camera.zoom)
                }
                return true;
            }
            k.screens.picked = None;
            if linking {
                let t = k.now_mut();
                t.edit.unpick();
                let from = t.canvas.as_ref().and_then(|c| screen_at(&t.edit, c, p.x, p.y));
                k.screens.pull = from.map(|f| Pull { from: f.0, at: (p.x, p.y), over: None })
            }
            linking
        }
        Act::Drag if k.screens.held.is_some() => {
            drag(k, (p.x, p.y));
            true
        }
        Act::Up if k.screens.held.is_some() => {
            let_go(k);
            true
        }
        Act::Drag => {
            let Some(from) = k.screens.pull.map(|p| p.from) else { return linking };
            let t = k.now_mut();
            let e = &mut t.edit;
            follow(e, (p.x, p.y));
            let over = t.canvas.as_ref().and_then(|c| screen_at(e, c, p.x, p.y)).map(|b| b.0).filter(|b| *b != from);
            k.screens.pull = Some(Pull { from, at: (p.x, p.y), over });
            true
        }
        Act::Up => {
            let Some(Pull { from, over: Some(to), .. }) = k.screens.pull.take() else { return linking };
            let look = k.screens.look.clone().unwrap_or_default();
            let e = &mut k.now_mut().edit;
            let had = arrows::arrows(&e.doc, e.page).len();
            e.doc.begin("Link screens");
            let id = arrows::link(&mut e.doc, e.page, from, to, "");
            let all = arrows::arrows(&e.doc, e.page);
            if let Some((a, ..)) = all.into_iter().skip(had).find(|a| Some(&a.0.id) == id.as_ref()) {
                arrows::set(&mut e.doc, e.page, Arrow { shape: look.shape, dashed: look.dashed, color: look.color, ..a });
            }
            e.doc.commit();
            if let Some(id) = id {
                pick(k, &id);
                let t = k.now();
                let was = arrows::arrows(&t.edit.doc, t.edit.page).into_iter().find(|a| a.0.id == id).map(|a| a.0.label);
                write(k, id, was.unwrap_or_default())
            }
            true
        }
        Act::Hover | Act::Leave if linking => {
            k.now_mut().edit.hover = None;
            true
        }
        // The press would be for the arrow: no layer lights up under it.
        Act::Hover if at(k, p.x, p.y).is_some() => {
            k.now_mut().edit.hover = None;
            true
        }
        _ => false,
    }
}
pub fn cursor(k: &Kalka, x: f32, y: f32) -> Option<Cursor> {
    if let Some(h) = k.screens.held.as_ref().filter(|h| h.moved) {
        let Grip::Part(i) = h.grip else { return Some(Cursor::Grabbing) };
        let (p, q) = (h.path[i], h.path[i + 1]);
        return Some(if (p.0 - q.0).abs() < (p.1 - q.1).abs() { Cursor::SizeX } else { Cursor::SizeY });
    }
    let a = at(k, x, y)?;
    Some(a.grip(x, y, wide(&a.arrow.label)).map_or(Cursor::Hand, |g| a.cursor(g, (x, y))))
}
/// Near an edge the canvas follows the hand.
fn follow(e: &mut Editor, at: Pt) {
    let by = |at: f32, long: f32| if at < 40.0 { 14.0 } else if at > long - 40.0 { -14.0 } else { 0.0 };
    e.camera.pan(by(at.0, e.view.0), by(at.1, e.view.1))
}

/// The hand comes down on an arrow.
fn hold(a: &Placed, at: Pt, zoom: f32) -> Option<Held> {
    let grip = a.grip(at.0, at.1, wide(&a.arrow.label))?;
    // From the label, what is pulled is where the label is; from the line, the point under the hand.
    let from = match grip {
        Grip::Start => a.tips().0,
        Grip::End => a.tips().1,
        Grip::Place(i) => a.through[i],
        Grip::Part(_) => at,
        Grip::Line(_) if a.label(wide(&a.arrow.label)).is_some_and(|b| b.holds(at.0, at.1)) => a.label_at,
        Grip::Line(_) => way::at(&a.points, way::along(&a.points, at).0),
    };
    let mut off = ((from.0 - at.0) / zoom, (from.1 - at.1) / zoom);
    if let Grip::Part(i) = grip {
        // How far the hand is from the middle of the line, which stays as far from it.
        let p = a.corners[i];
        off = ((p.0 - at.0) / zoom, (p.1 - at.1) / zoom)
    }
    Some(Held { grip, down: at, off, moved: false, was: a.arrow.clone(), now: a.arrow.clone(), ends: a.ends, path: a.path.clone(), on: a.on, part: if let Grip::Part(i) = grip { i } else { 0 }, loose: None })
}
fn drag(k: &mut Kalka, at: Pt) {
    let Some(mut h) = k.screens.held.take() else { return };
    if !h.moved && (at.0 - h.down.0).hypot(at.1 - h.down.1) < STILL {
        k.screens.held = Some(h);
        return;
    }
    if let (false, Grip::Line(i)) = (h.moved, h.grip) {
        if h.now.through.len() == MOST_THROUGH {
            return;
        }
        h.now.through.insert(i, (0.0, 0.0));
        // The ends stay where they are, whatever is done to the line.
        if let Some(c) = k.now().canvas.as_ref() {
            keep_ends(&mut h, &k.now().edit, c)
        }
        h.grip = Grip::Place(i)
    }
    h.moved = true;
    let t = k.now_mut();
    follow(&mut t.edit, at);
    let e = &t.edit;
    if let Some(c) = t.canvas.as_ref() {
        let on = e.camera.to_canvas(at.0, at.1);
        let on = (on.0 + h.off.0, on.1 + h.off.1);
        match h.grip {
            Grip::Place(i) => pull_place(&mut h, i, on, &e.doc, c, e.camera.zoom),
            Grip::Part(i) => push_part(&mut h, i, on, &e.doc, c, e.camera.zoom),
            _ => pull_end(&mut h, on, e, c),
        }
    }
    k.screens.held = Some(h)
}
/// Holds both ends to where they were when the hand came down.
fn keep_ends(h: &mut Held, e: &Editor, c: &Canvas) {
    let was = Held { now: h.was.clone(), moved: true, ..h.clone() };
    let all = placed(&e.doc, c, e.page, &e.camera, Some(&was));
    let (Some(p), Some(a), Some(b)) = (all.iter().find(|p| p.arrow.id == h.was.id), c.rect_of(&e.doc, h.ends.0), c.rect_of(&e.doc, h.ends.1)) else { return };
    let on = |p: Pt| e.camera.to_canvas(p.0, p.1);
    h.now.start = h.now.start.or(Some(way::nearest(&a, on(p.tips().0))));
    h.now.end = h.now.end.or(Some(way::nearest(&b, on(p.tips().1))))
}
/// A part of the line goes across itself with the hand, and nothing else moves but what joins it to its neighbours.
fn push_part(h: &mut Held, i: usize, to: Pt, d: &Doc, c: &Canvas, zoom: f32) {
    let (Some(a), Some(b)) = (c.rect_of(d, h.ends.0), c.rect_of(d, h.ends.1)) else { return };
    let (p, q) = (h.path[i], h.path[i + 1]);
    let upright = (p.0 - q.0).abs() < (p.1 - q.1).abs();
    let across = |p: Pt| if upright { p.0 } else { p.1 };
    // It falls in line with the parts that go its way before and after it.
    let last = h.path.len() - 1;
    let lines = [i.checked_sub(1), Some(i + 2).filter(|n| *n <= last)].into_iter().flatten().map(|n| across(h.path[n]));
    let to = across(to);
    let to = lines.filter(|l| (l - to).abs() < LEVEL / zoom).min_by(|l, m| (l - to).abs().total_cmp(&(m - to).abs())).unwrap_or(to);
    let (path, part) = way::pushed(&h.path, i, to);
    if path == h.path {
        (h.now, h.part) = (h.was.clone(), i);
        return;
    }
    // Two corners more where it touches the first screen, and its label stays on the part it was on.
    let more = part - i;
    let on = if h.on >= i { h.on + more } else { h.on };
    h.part = way::plain(&path, part).1;
    let (path, on) = way::plain(&path, on);
    let last = path.len() - 1;
    if last - 1 > MOST_THROUGH {
        return;
    }
    let o = way::origin(&a, &b);
    h.now.start = Some(way::spot(&a, path[0], path[1]));
    h.now.end = Some(way::spot(&b, path[last], path[last - 1]));
    h.now.through = path[1..last].iter().map(|p| (p.0 - o.0, p.1 - o.1)).collect();
    h.now.label_on = Some(on)
}
/// A place of the line goes where the hand is, in line with the screens and its neighbours when it is near.
fn pull_place(h: &mut Held, i: usize, mut to: Pt, d: &Doc, c: &Canvas, zoom: f32) {
    let (Some(a), Some(b)) = (c.rect_of(d, h.ends.0), c.rect_of(d, h.ends.1)) else { return };
    let o = way::origin(&a, &b);
    if h.now.shape != Shape::Curve {
        let mut lines: Vec<Pt> = vec![];
        for (r, held) in [(&a, h.now.start), (&b, h.now.end)] {
            match held {
                Some(s) => lines.push(way::place(r, s)),
                None => lines.push((way::usual(r, Side::Top, 0.5).0, way::usual(r, Side::Left, 0.5).1)),
            }
        }
        let others = h.now.through.iter().enumerate().filter(|p| p.0 != i).map(|p| (p.1.0 + o.0, p.1.1 + o.1));
        lines.extend(others);
        let near = |v: f32, all: &mut dyn Iterator<Item = f32>| all.filter(|l| (l - v).abs() < SNAP / zoom).min_by(|a, b| (a - v).abs().total_cmp(&(b - v).abs())).unwrap_or(v);
        to = (near(to.0, &mut lines.iter().map(|p| p.0)), near(to.1, &mut lines.iter().map(|p| p.1)))
    }
    h.now.through[i] = (to.0 - o.0, to.1 - o.1)
}
/// An end holds to the side of the screen the hand is nearest to; well inside a screen, the arrow finds its side.
fn pull_end(h: &mut Held, to: Pt, e: &Editor, c: &Canvas) {
    let first = h.grip == Grip::Start;
    let other = if first { h.ends.1 } else { h.ends.0 };
    let zoom = e.camera.zoom;
    let linked = arrows::arrows(&e.doc, e.page);
    let free = |id: Id| id != other && !linked.iter().any(|a| a.0.id != h.now.id && (a.1, a.2) == if first { (id, other) } else { (other, id) });
    let all = boxes(&e.doc, c, e.page);
    let inside = all.iter().rev().find(|b| b.1.holds(to.0, to.1));
    let on = match inside {
        Some(b) => Some(b),
        None => all.iter().rev().find(|b| b.1.grown(NEAR / zoom).holds(to.0, to.1)),
    };
    let Some((id, r)) = on.filter(|b| free(b.0)).copied() else {
        h.loose = Some(to);
        *if first { &mut h.now.start } else { &mut h.now.end } = None;
        return;
    };
    h.loose = None;
    let mut spot = way::nearest(&r, to);
    let point = way::place(&r, spot);
    let far = way::length(point, to);
    let middle = way::usual(&r, spot.side, 0.5);
    if way::length(point, middle) < 2.0 * SNAP / zoom {
        spot.along = match spot.side {
            Side::Top | Side::Bottom => 0.5,
            _ => (middle.1 - r.y) / r.h.max(1.0),
        }
    }
    let own = inside.is_some() && far > r.w.min(r.h) * RIM;
    let held: Option<Spot> = (!own).then_some(spot);
    let was = if first { &mut h.ends.0 } else { &mut h.ends.1 };
    *was = id;
    *if first { &mut h.now.start } else { &mut h.now.end } = held;
    h.now.through = vec![];
    if h.was.through.is_empty() || arrows_ends(&linked, &h.now.id) != Some(h.ends) {
        return;
    }
    // Its places stay, unless they now lead it a long way round.
    let long = |h: &Held| placed(&e.doc, c, e.page, &e.camera, Some(h)).iter().find(|p| p.arrow.id == h.now.id).map_or(0.0, |p| way::total(&p.points));
    let without = long(h);
    h.now.through = h.was.through.clone();
    if long(h) > without * DETOUR {
        h.now.through = vec![]
    }
}
fn arrows_ends(all: &[(Arrow, Id, Id)], id: &str) -> Option<(Id, Id)> {
    all.iter().find(|a| a.0.id == id).map(|a| (a.1, a.2))
}
/// The hand lets go: one step, or nothing when the end holds to no screen.
fn let_go(k: &mut Kalka) {
    let Some(mut h) = k.screens.held.take().filter(|h| h.moved && h.loose.is_none()) else { return };
    let t = k.now_mut();
    if let (Grip::Place(i), Some(c)) = (h.grip, t.canvas.as_ref()) {
        smooth(&mut h, i, &t.edit, c)
    }
    let e = &mut t.edit;
    e.doc.begin("Move screen arrow");
    h.now.from = arrows::id_of(&mut e.doc, h.ends.0);
    h.now.to = arrows::id_of(&mut e.doc, h.ends.1);
    if h.now != h.was {
        arrows::set(&mut e.doc, e.page, h.now);
    }
    e.doc.commit()
}
/// A place without which the arrow would go the same way, its label staying there, says nothing: it is forgotten.
fn smooth(h: &mut Held, i: usize, e: &Editor, c: &Canvas) {
    let find = |h: &Held| placed(&e.doc, c, e.page, &e.camera, Some(h)).into_iter().find(|p| p.arrow.id == h.now.id);
    let mut without = h.clone();
    without.now.through.remove(i);
    let (Some(with), Some(plain)) = (find(h), find(&without)) else { return };
    let label = plain.arrow.label.is_empty() || way::length(plain.label_at, with.label_at) < 2.0 * SNAP;
    let long = way::total(&with.points);
    if label && (0..=32).all(|k| way::along(&plain.points, way::at(&with.points, long * k as f32 / 32.0)).1 < SNAP) {
        *h = without
    }
}

/// Changes the arrow chosen, in one step.
fn change(k: &mut Kalka, name: &'static str, f: impl FnOnce(&mut Arrow)) {
    let Some(id) = picked(k).map(String::from) else { return };
    let e = &mut k.now_mut().edit;
    let Some((was, ..)) = arrows::arrows(&e.doc, e.page).into_iter().find(|a| a.0.id == id) else { return };
    let mut now = was.clone();
    f(&mut now);
    if now == was {
        return;
    }
    e.doc.begin(name);
    arrows::set(&mut e.doc, e.page, now.clone());
    e.doc.commit();
    k.screens.look = Some(Look { shape: now.shape, dashed: now.dashed, color: now.color })
}
/// Whether the arrow chosen can go the other way: not when another already does.
fn can_turn(k: &Kalka) -> bool {
    let e = &k.now().edit;
    let all = arrows::arrows(&e.doc, e.page);
    picked(k).and_then(|id| arrows_ends(&all, id)).is_some_and(|(a, b)| !all.iter().any(|o| (o.1, o.2) == (b, a)))
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Typed(s) => k.screens.typed.now = s.chars().take(LONGEST_LABEL).collect(),
        Msg::Leave { keep } => {
            k.pop = None;
            let s = std::mem::take(&mut k.screens.typed);
            let e = &mut k.now_mut().edit;
            if keep && s.now.trim() != s.was && !s.id.is_empty() {
                e.doc.begin("Label screen arrow");
                arrows::set_label(&mut e.doc, e.page, &s.id, &s.now);
                e.doc.commit()
            }
        }
        Msg::Shape(to) => {
            // Corners put by hand would be bends of a curve: it goes by the middle of its parts instead.
            let id = picked(k).map(String::from);
            let t = k.now();
            let all = t.canvas.as_ref().map_or(vec![], |c| placed(&t.edit.doc, c, t.edit.page, &t.edit.camera, None));
            let drawn = all.iter().find(|p| Some(&p.arrow.id) == id.as_ref()).is_some_and(|p| p.drawn);
            change(k, "Change arrow line", |a| {
                if drawn && a.shape != to {
                    a.through = a.through.windows(2).map(|w| ((w[0].0 + w[1].0) / 2.0, (w[0].1 + w[1].1) / 2.0)).collect();
                    a.label_on = None
                }
                a.shape = to
            })
        }
        Msg::Dash => change(k, "Change arrow line", |a| a.dashed = !a.dashed),
        Msg::Color(to) => change(k, "Change arrow color", |a| a.color = to),
        Msg::Turn if can_turn(k) => change(k, "Turn arrow around", |a| *a = std::mem::take(a).turned()),
        Msg::Turn => {}
        Msg::Delete => {
            k.pop = None;
            delete(k);
        }
    }
}
/// The label being typed, in its place.
pub fn field<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let (s, t_) = (&k.screens.typed, k.now());
    let Some(a) = t_.canvas.as_ref().and_then(|c| placed(&t_.edit.doc, c, t_.edit.page, &t_.edit.camera, None).into_iter().find(|p| p.arrow.id == s.id)) else { return };
    let words = txt(11.0).medium().color(on_ink(&a.arrow));
    let hint = t("Arrow label");
    let wide = ui.width(if s.now.is_empty() { &hint } else { &s.now }, words) + 6.0;
    let r = a.pill(wide).moved(k.screens.corner.0, k.screens.corner.1);
    let msg = |keep| crate::Msg::Screens(Msg::Leave { keep });
    ui.row("arrow-label", bx().size(r.w, r.h).mid().pads(LABEL_PAD, 0.0, LABEL_PAD, 0.0).round(LABEL_H / 2.0).bg(ink(&a.arrow)).border(Ink::WHITE).float(Float::Window(r.x, r.y)), |ui| {
        ui.field("f", &s.now, Field::new(words).hint(hint).auto().select_all().at(bx().fill())).on_text(|s| crate::Msg::Screens(Msg::Typed(s))).on_key(Key::Enter, Mods::NONE, msg(true));
    })
    .on_outside(msg(true))
    .on_key(Key::Esc, Mods::NONE, msg(false));
}

/// Over the design. `pointed` is where the pointer is in the view of the editor; nothing in another pane.
pub fn paint(k: &Kalka, e: &Seen, page: usize, c: &Canvas, p: &mut Painter, r: Rect, pointed: Option<Pt>) {
    if !shows(k) {
        return;
    }
    let own = &k.now().edit;
    let linking = own.tool == Tool::Link;
    if linking && pointed.is_none() && k.screens.pull.is_none() && about::arrows(e.doc, e.doc.pages()[page].body).is_empty() {
        return;
    }
    let picked = picked(k);
    let held = k.screens.held.as_ref();
    let mut all = placed(e.doc, c, page, &e.camera, held);
    let under = pointed.and_then(|(x, y)| at(k, x, y)).map(|a| a.arrow.id);
    // The one chosen and the one under the pointer say what they are, over the others.
    let is_front = |a: &Placed| picked == Some(&a.arrow.id) || under.as_ref() == Some(&a.arrow.id);
    all.iter_mut().filter(|a| is_front(a)).for_each(|a| a.tight = false);
    let moved = |v: &[Pt]| v.iter().map(|p| (p.0 + r.x, p.1 + r.y)).collect::<Vec<Pt>>();
    let to = |b: Rect| e.camera.rect_to_view(b).moved(r.x, r.y);
    for a in &all {
        let own = picked == Some(&a.arrow.id);
        // The head stays in sight before the grip of its end.
        let points = if own { way::shorter(&a.points, END_GRIP / 2.0 - 1.0) } else { a.points.clone() };
        let hot = match held.filter(|h| h.moved) {
            Some(h) => own.then_some(if let Grip::Part(_) = h.grip { Grip::Part(h.part) } else { h.grip }),
            None => pointed.filter(|_| under.as_ref() == Some(&a.arrow.id)).and_then(|at| a.grip(at.0, at.1, wide(&a.arrow.label))),
        };
        // What the hand has, or would take, lights up.
        match hot {
            Some(Grip::Part(i)) if i + 1 < a.corners.len() => {
                // Up to where its corners turn.
                let (c, turn) = (&a.corners, |at: usize| if at == 0 || at + 1 == a.corners.len() { 0.0 } else { TURN });
                light(p, &moved(&[toward(c[i], c[i + 1], turn(i)), toward(c[i + 1], c[i], turn(i + 1))]), ink(&a.arrow))
            }
            Some(Grip::Line(_) | Grip::Place(_)) => light(p, &moved(&a.points), ink(&a.arrow)),
            _ => {}
        }
        line(p, &moved(&points), if own { WIDE_PICKED } else { WIDE }, a.arrow.dashed, ink(&a.arrow))
    }
    for a in all.iter().filter(|a| !is_front(a)).chain(all.iter().filter(|a| is_front(a))) {
        let typed = k.pop == Some(Pop::Arrow) && k.screens.typed.id == a.arrow.id;
        let words = txt(11.0).medium().color(on_ink(&a.arrow)).line(LABEL_H);
        let label = a.label(p.width(&a.arrow.label, words));
        if picked == Some(&a.arrow.id) && !typed {
            grips(p, a, label, held.filter(|h| h.moved), pointed, (r.x, r.y));
            // The screen an end in the hand holds to.
            if let Some(h) = held.filter(|h| h.moved && h.loose.is_none() && matches!(h.grip, Grip::Start | Grip::End)) {
                let id = if h.grip == Grip::Start { h.ends.0 } else { h.ends.1 };
                if let Some(b) = c.rect_of(e.doc, id) {
                    p.outline(to(b), 2.0, ink(&a.arrow))
                }
            }
        }
        let Some(b) = label.filter(|_| !typed) else { continue };
        let b = b.moved(r.x, r.y);
        if picked == Some(&a.arrow.id) {
            p.round(b.grown(2.0), LABEL_H / 2.0 + 2.0, Ink::WHITE)
        }
        p.round(b, LABEL_H / 2.0, ink(&a.arrow));
        p.words_in(&a.arrow.label, words, b.x + LABEL_PAD, b.y, LABEL_W + 1.0);
    }
    let Some(pointed) = pointed.filter(|_| linking) else { return };
    match k.screens.pull {
        None => {
            if let Some((_, b)) = screen_at(own, c, pointed.0, pointed.1).filter(|_| at(k, pointed.0, pointed.1).is_none() && k.pop.is_none()) {
                p.outline(to(b), 2.0, ARROW)
            }
        }
        Some(l) => {
            let Some(from) = c.rect_of(e.doc, l.from) else { return };
            let look = k.screens.look.clone().unwrap_or_default();
            let new = Arrow { shape: look.shape, color: look.color, ..Arrow::default() };
            let ink = ink(&new);
            let a = match l.over.and_then(|o| c.rect_of(e.doc, o)) {
                Some(b) => {
                    p.outline(to(b), 2.0, ink);
                    let all: Vec<Rect> = boxes(e.doc, c, page).into_iter().map(|b| b.1).collect();
                    place(new, (l.from, l.from), (&from, &b), &all, 0.5, &e.camera)
                }
                None => {
                    let at = e.camera.to_canvas(l.at.0, l.at.1);
                    place(new, (l.from, l.from), (&from, &Rect::new(at.0, at.1, 0.0, 0.0)), &[], 0.5, &e.camera)
                }
            };
            line(p, &moved(&a.points), WIDE, look.dashed, ink)
        }
    }
}

fn toward(from: Pt, to: Pt, by: f32) -> Pt {
    let long = (to.0 - from.0).hypot(to.1 - from.1).max(0.001);
    (from.0 + (to.0 - from.0) / long * by, from.1 + (to.1 - from.1) / long * by)
}
fn ink(a: &Arrow) -> Ink {
    u32::from_str_radix(a.color.trim_start_matches('#'), 16).map_or(ARROW, |c| Ink::same(c << 8 | 0xff))
}
/// The ink of words on the colour of an arrow: white, unless it is too pale for it.
fn on_ink(a: &Arrow) -> Ink {
    let c = u32::from_str_radix(a.color.trim_start_matches('#'), 16).unwrap_or(0);
    let part = |by: u32| ((c >> by & 0xff) as f32 / 255.0).powf(2.2);
    if 0.2126 * part(16) + 0.7152 * part(8) + 0.0722 * part(0) > 0.36 { Ink::same(0x1b1b1dff) } else { Ink::WHITE }
}

/// What the hand can take of the arrow chosen: its ends, the places it was pulled to, and under the pointer, the point
/// of its line that would come.
fn grips(p: &mut Painter, a: &Placed, label: Option<Rect>, held: Option<&Held>, pointed: Option<Pt>, by: Pt) {
    let ink = self::ink(&a.arrow);
    let mut dot = |at: Pt, side: f32, full: bool| {
        let r = Rect::new(at.0 + by.0 - side / 2.0, at.1 + by.1 - side / 2.0, side, side);
        let (out, inside) = if full { (Ink::WHITE, ink) } else { (ink, Ink::WHITE) };
        p.round(r, side / 2.0, out);
        p.round(r.grown(-2.0), side / 2.0 - 2.0, inside)
    };
    let (start, end) = a.tips();
    let hidden = |at: Pt| label.is_some_and(|b| b.grown(3.0).holds(at.0, at.1));
    if a.arrow.shape != Shape::Elbow {
        a.through.iter().filter(|t| !hidden(**t)).for_each(|t| dot(*t, 10.0, false))
    }
    dot(start, END_GRIP, false);
    dot(end, END_GRIP, false);
    if let (None, Some((x, y))) = (held, pointed)
        && let Some(Grip::Line(_)) = a.grip(x, y, wide(&a.arrow.label))
        && !hidden((x, y))
    {
        dot(way::at(&a.points, way::along(&a.points, (x, y)).0), 10.0, true)
    }
}
/// The corners of a line made round.
fn rounded(points: &[Pt]) -> Vec<Pt> {
    let Some(first) = points.first() else { return vec![] };
    let mut out = vec![*first];
    for w in points.windows(3) {
        let (before, here, next) = (w[0], w[1], w[2]);
        let turn = TURN.min(way::length(before, here).min(way::length(here, next)) / 2.0);
        let (a, b) = (toward(here, before, turn), toward(here, next, turn));
        out.extend((0..=6).map(|s| {
            let t = s as f32 / 6.0;
            let mix = |a: f32, m: f32, b: f32| (1.0 - t).powi(2) * a + 2.0 * t * (1.0 - t) * m + t * t * b;
            (mix(a.0, here.0, b.0), mix(a.1, here.1, b.1))
        }))
    }
    out.extend(points.last().filter(|_| points.len() > 1));
    out
}
/// What the hand would move, as the divider between two panes lights up.
fn light(p: &mut Painter, points: &[Pt], ink: Ink) {
    points.windows(2).for_each(|w| p.line(w[0], w[1], LIT, ink.fade(0.45)))
}
/// A dot, a line and a head.
fn line(p: &mut Painter, points: &[Pt], wide: f32, dashed: bool, ink: Ink) {
    let (Some(start), Some(tip)) = (points.first().copied(), points.last().copied()) else { return };
    let long = way::total(points);
    if long < 1.0 {
        return;
    }
    // The head points as the line comes, and covers its end.
    let before = way::at(points, long - HEAD.min(long));
    let stop = long - (HEAD - 2.0).min(long);
    let mut far = 0.0;
    for w in points.windows(2) {
        let part = way::length(w[0], w[1]);
        let end = (far + part).min(stop);
        let on = |at: f32| toward(w[0], w[1], at - far);
        if dashed {
            let turn = DASH.0 + DASH.1;
            let mut at = far;
            while at < end {
                let (from, to) = ((at / turn).floor() * turn, end);
                let ink_to = (from + DASH.0).min(to);
                if at < ink_to {
                    p.line(on(at), on(ink_to), wide, ink)
                }
                at = (from + turn).max(at + 0.01)
            }
        } else if far < end {
            p.line(w[0], on(end), wide, ink)
        }
        far += part;
        if far >= stop {
            break;
        }
    }
    p.round(Rect::new(start.0 - 3.0, start.1 - 3.0, 6.0, 6.0), 3.0, ink);
    let turn = (tip.1 - before.1).atan2(tip.0 - before.0) / std::f32::consts::TAU;
    let step = (turn * TURNS).round().rem_euclid(TURNS);
    // The tip is in the middle of the square.
    p.text.drawing(p.scene, HEADS + step as u64, Rect::new(tip.0 - HEAD, tip.1 - HEAD, 2.0 * HEAD, 2.0 * HEAD), ink.of(p.light), |side| head(step / TURNS * std::f32::consts::TAU, side))
}
/// As many directions as a head is drawn in.
const TURNS: f32 = 96.0;
fn head(turn: f32, side: f32) -> Path {
    let (sin, cos) = turn.sin_cos();
    let h = side / 2.0;
    let on = |back: f32, across: f32| (h - back * cos - across * sin, h - back * sin + across * cos);
    let mut p = Path::default();
    let (tip, a, b) = (on(0.0, 0.0), on(h, h / 2.0), on(h, -h / 2.0));
    p.move_to(tip.0, tip.1);
    p.line_to(a.0, a.1);
    p.line_to(b.0, b.1);
    p.close();
    p
}
