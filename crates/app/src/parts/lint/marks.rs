// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The layers with an error or a warning, marked on the canvas: how many, at their corner. Those out of
//! sight are told at the edge of the view.
use super::panel::face;
use super::{Laid, Lint};
use crate::{Kalka, t, words::say};
use kalka_canvas::Camera;
use kalka_doc::{Doc, Id};
use kalka_edit::Sight;
use kalka_lint::{Issue, Level};
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Painter, Pointer, Rect, txt};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

const HIGH: f32 = 18.0;
/// Marks closer than this are one, in the view and at its edge.
const NEAR: f32 = 26.0;
const NEAR_EDGE: f32 = 64.0;
/// From the edge of the view.
const EDGE_IN: f32 = 22.0;
/// The most layers marked: the worst are first.
const MOST: usize = 20_000;

/// A layer with a problem, and what shows of it on the canvas.
pub(super) struct Spot {
    node: Id,
    level: Level,
    count: usize,
    rect: Rect,
}
/// What the canvas shows for one layer or several.
pub(crate) struct Mark {
    rect: Rect,
    level: Level,
    count: usize,
    nodes: Vec<Id>,
    /// Which way the layers are, when they are out of sight.
    away: Option<(f32, f32)>,
}

type Key = (usize, Camera, (f32, f32), bool);
#[derive(Default)]
pub(super) struct State {
    /// The marks of the last view.
    made: RefCell<Option<(Key, Rc<Vec<Mark>>)>>,
    /// The layers of the mark under the pointer.
    hot: Vec<Id>,
}
impl State {
    pub(super) fn forget(&mut self) {
        *self.made.get_mut() = None;
        self.hot.clear()
    }
}

pub(super) fn spots(d: &Doc, laid: &Laid, issues: &[Issue]) -> Vec<Spot> {
    let mut all: Vec<Spot> = vec![];
    let mut at: HashMap<Id, Option<usize>> = HashMap::new();
    for i in issues.iter().filter(|i| i.is_problem()) {
        if let Some(n) = at.get(&i.node) {
            if let Some(n) = n {
                all[*n].count += 1;
                all[*n].level = all[*n].level.min(i.level)
            }
            continue;
        }
        let rect = seen(d, laid, i.node);
        at.insert(i.node, rect.map(|_| all.len()));
        all.extend(rect.map(|rect| Spot { node: i.node, level: i.level, count: 1, rect }))
    }
    all.sort_by_key(|s| s.level);
    all.truncate(MOST);
    all
}
/// What the layers that cut leave of one.
fn seen(d: &Doc, laid: &Laid, id: Id) -> Option<Rect> {
    let mut r = laid.rect_of(d, id)?;
    for up in d.up(id).skip(1).take_while(|i| d.is_layer(*i)) {
        if matches!(&*d.look(up, "overflow"), "hidden" | "clip") {
            let by = laid.rect_of(d, up)?;
            if !r.touches(&by) {
                return None;
            }
            r = r.cut(&by)
        }
    }
    Some(r)
}
/// The layers with a problem and those that hold them, as a code editor marks a file and its folders.
pub(super) fn flags(d: &Doc, issues: &[Issue]) -> HashMap<Id, (Level, bool)> {
    let mut out: HashMap<Id, (Level, bool)> = HashMap::new();
    let mut put = |id, level: Level, own| {
        let was = out.get(&id).copied();
        let now = was.map_or((level, own), |(l, o)| (l.min(level), o || own));
        out.insert(id, now);
        was != Some(now)
    };
    for i in issues.iter().filter(|i| i.is_problem()) {
        put(i.node, i.level, true);
        for up in d.up(i.node).skip(1).take_while(|i| d.is_layer(*i)) {
            if !put(up, i.level, false) {
                break;
            }
        }
    }
    out
}

impl Lint {
    /// The colour a layer is marked with in the list of layers; lighter when what has the problem is in it.
    pub(crate) fn flag(&self, id: Id) -> Option<Ink> {
        let (level, own) = *self.sheets.get(self.page)?.flags.get(&id)?;
        let ink = face(level).1;
        Some(if own { ink } else { ink.fade(0.45) })
    }
    /// The colour of a page.
    pub(crate) fn page_flag(&self, body: Id) -> Option<Ink> {
        let s = self.sheets.iter().find(|s| s.body == body)?;
        s.spots.first().map(|s| face(s.level).1)
    }
}

fn wide(count: usize) -> f32 {
    12.0 + 6.5 * count.to_string().len() as f32
}

fn marks(k: &Kalka) -> Rc<Vec<Mark>> {
    let (e, l) = (&k.now().edit, &k.parts.lint);
    let Some(s) = l.sheets.get(e.page).filter(|_| k.marks_issues() && l.of == k.now().care.id && l.page == e.page && e.points().is_none()) else { return Rc::default() };
    // Where a layer being changed is, the last check does not know.
    let moving = s.is_stale();
    let key = (e.page, e.camera, e.view, moving);
    if let Some((of, all)) = &*l.marks.made.borrow()
        && *of == key
    {
        return all.clone();
    }
    let from = if k.has_rulers() { crate::stage::RULER } else { 0.0 };
    let sight = Rect::new(from, from, (e.view.0 - from).max(1.0), (e.view.1 - from).max(1.0));
    let picked: HashSet<Id> = if moving { e.picked().iter().copied().collect() } else { HashSet::new() };
    let all = Rc::new(place(s.spots.iter().filter(|s| !moving || e.doc.has(s.node) && !e.doc.up(s.node).any(|i| picked.contains(&i))), &e.camera, sight));
    *l.marks.made.borrow_mut() = Some((key, all.clone()));
    all
}

/// Puts the marks in a view, those close to each other as one. The worst come first.
fn place<'a>(all: impl Iterator<Item = &'a Spot>, cam: &Camera, sight: Rect) -> Vec<Mark> {
    let edge = sight.grown(-EDGE_IN);
    let mut out: Vec<Mark> = vec![];
    // The marks by squares as large as what joins them, those of the edge apart.
    let mut squares: HashMap<(bool, i32, i32), Vec<usize>> = HashMap::new();
    for s in all {
        let r = cam.rect_to_view(s.rect);
        let w = wide(s.count);
        let shown = Rect::new(r.x, r.y, r.w.max(1.0), r.h.max(1.0)).touches(&sight);
        let (x, y, away) = if shown {
            let x = (r.right() - w / 2.0).clamp(sight.x + w / 2.0 + 2.0, (sight.right() - w / 2.0 - 2.0).max(sight.x + w / 2.0 + 2.0));
            let y = (r.y).clamp(sight.y + HIGH / 2.0 + 2.0, (sight.bottom() - HIGH / 2.0 - 2.0).max(sight.y + HIGH / 2.0 + 2.0));
            (x, y, None)
        } else {
            let (mid, to) = (edge.center(), r.center());
            let (dx, dy) = (to.0 - mid.0, to.1 - mid.1);
            let far = dx.hypot(dy).max(1.0);
            let (dx, dy) = (dx / far, dy / far);
            let reach = (edge.w / 2.0 / dx.abs().max(1e-6)).min(edge.h / 2.0 / dy.abs().max(1e-6));
            (mid.0 + dx * reach, mid.1 + dy * reach, Some((dx, dy)))
        };
        let near = if shown { NEAR } else { NEAR_EDGE };
        let square = ((x / near).floor() as i32, (y / near).floor() as i32);
        let around = (-1..=1).flat_map(|i| (-1..=1).map(move |j| (i, j)));
        let same = around.filter_map(|(i, j)| squares.get(&(shown, square.0 + i, square.1 + j))).flatten().copied().find(|m| {
            let c = out[*m].rect.center();
            (c.0 - x).abs() < near && (c.1 - y).abs() < near.min(if shown { 20.0 } else { near })
        });
        match same {
            Some(m) => {
                let m = &mut out[m];
                m.count += s.count;
                m.nodes.push(s.node);
                let c = m.rect.center();
                let w = wide(m.count);
                m.rect = Rect::new(c.0 - w / 2.0, m.rect.y, w, HIGH)
            }
            None => {
                squares.entry((shown, square.0, square.1)).or_default().push(out.len());
                out.push(Mark { rect: Rect::new(x - w / 2.0, y - HIGH / 2.0, w, HIGH), level: s.level, count: s.count, nodes: vec![s.node], away })
            }
        }
    }
    out
}

fn under(k: &Kalka, x: f32, y: f32) -> Option<Vec<Id>> {
    marks(k).iter().find(|m| m.rect.grown(2.0).holds(x, y)).map(|m| m.nodes.clone())
}
pub(crate) fn is_on(k: &Kalka, x: f32, y: f32) -> bool {
    marks(k).iter().any(|m| m.rect.grown(2.0).holds(x, y))
}

/// What the pointer does to the marks. `false` when it is for the rest of the canvas.
pub(crate) fn pointer(k: &mut Kalka, p: &Pointer) -> bool {
    if !k.marks_issues() || k.now().edit.is_busy() {
        return false;
    }
    match p.act {
        Act::Down if p.button == Button::Left => {
            let Some(nodes) = under(k, p.x, p.y) else { return false };
            open(k, nodes);
            true
        }
        Act::Hover => {
            k.parts.lint.marks.hot = under(k, p.x, p.y).unwrap_or_default();
            let on = !k.parts.lint.marks.hot.is_empty();
            if on {
                k.now_mut().edit.hover = None
            }
            on
        }
        Act::Leave => {
            k.parts.lint.marks.hot.clear();
            false
        }
        _ => false,
    }
}

/// Selects the layers of a mark; the panel shows the worst of their issues.
fn open(k: &mut Kalka, mut nodes: Vec<Id>) {
    let tab = k.now_mut();
    nodes.retain(|i| tab.edit.doc.page_of(*i) == Some(tab.edit.page));
    if nodes.is_empty() {
        return;
    }
    tab.edit.end_typing();
    tab.edit.pick(nodes.clone());
    tab.look = true;
    let nodes: HashSet<Id> = nodes.into_iter().collect();
    let l = &mut k.parts.lint;
    let page = l.page;
    let Some(i) = l.sheets.get(page).and_then(|s| s.issues.iter().filter(|i| nodes.contains(&i.node)).min_by_key(|i| i.level)) else { return };
    let (node, rule, level) = (i.node, i.rule, i.level);
    l.shut[level as usize] = false;
    l.folds.insert(rule, true);
    l.reveal = Some(node);
    l.late = true
}

/// The layers pointed at, in the panel or by a mark, with the colour to show them in.
pub(crate) fn pointed(k: &Kalka) -> Vec<(Id, Ink)> {
    let (e, l) = (&k.now().edit, &k.parts.lint);
    if l.of != k.now().care.id {
        return vec![];
    }
    let ink = |level: Level| if level == Level::Info { ACCENT } else { face(level).1 };
    let mut out: Vec<(Id, Ink)> = vec![];
    if let Some(i) = l.over.filter(|o| o.0 == e.page && k.panel == Some(crate::rail::Panel::Lint)).and_then(|o| l.issue(o)) {
        out.push((i.node, ink(i.level)))
    }
    if k.marks_issues()
        && let Some(s) = l.sheets.get(e.page)
    {
        out.extend(l.marks.hot.iter().take(50).filter_map(|h| Some((*h, ink(s.flags.get(h)?.0)))))
    }
    out.retain(|(i, _)| e.doc.has(*i));
    out
}

pub(crate) fn paint(k: &Kalka, p: &mut Painter, r: Rect) {
    let l = &k.parts.lint;
    let all = marks(k);
    let words = txt(11.0).semibold().line(HIGH);
    // The worst over the others.
    for m in all.iter().rev() {
        let b = m.rect.moved(r.x, r.y);
        let (ground, ink) = if m.level == Level::Error { (Ink::same(0xdc2626ff), Ink::WHITE) } else { (Ink::same(0xf2b63cff), Ink::same(0x2b1d00ff)) };
        if let Some((dx, dy)) = m.away {
            let (x, y) = b.center();
            let out = (b.w / 2.0 / dx.abs().max(1e-6)).min(HIGH / 2.0 / dy.abs().max(1e-6));
            let at = |along: f32, aside: f32| (x + dx * (out + along) - dy * aside, y + dy * (out + along) + dx * aside);
            p.line(at(4.0, -4.0), at(8.0, 0.0), 2.0, ground);
            p.line(at(4.0, 4.0), at(8.0, 0.0), 2.0, ground)
        }
        p.round(b.grown(1.5), HIGH / 2.0 + 1.5, CANVAS);
        p.round(b, HIGH / 2.0, ground);
        let n = m.count.to_string();
        let w = p.width(&n, words);
        p.words(&n, words.color(ink), b.x + (b.w - w) / 2.0, b.y);
    }
    // What the one under the pointer says.
    let Some(m) = l.marks.hot.first().and_then(|h| all.iter().find(|m| m.nodes.contains(h))) else { return };
    let Some(s) = l.sheets.get(l.page) else { return };
    let nodes: HashSet<Id> = m.nodes.iter().copied().collect();
    let Some(i) = s.issues.iter().filter(|i| nodes.contains(&i.node)).min_by_key(|i| i.level) else { return };
    let first = t(i.rule.title());
    let more = match m.count {
        1 => i.name.clone(),
        n => say("{0} and {1} more", &[&i.name, &(n - 1)]),
    };
    let (a, b) = (txt(12.0).medium().color(INK), txt(12.0).color(INK_MUTED));
    let (aw, bw) = (p.width(first, a), p.width(&more, b).min(220.0));
    let w = aw + bw + 26.0;
    let at = m.rect.moved(r.x, r.y);
    let x = (at.center().0 - w / 2.0).clamp(r.x + 4.0, (r.right() - w - 4.0).max(r.x + 4.0));
    let y = if at.bottom() + 34.0 < r.bottom() { at.bottom() + 6.0 } else { at.y - 32.0 };
    let card = Rect::new(x, y, w, 26.0);
    p.round(card.grown(1.0), 7.0, EDGE);
    p.round(card, 6.0, MENU);
    p.words(first, a, x + 9.0, y + 4.0);
    p.words_in(&more, b, x + 17.0 + aw, y + 4.0, bw + 1.0);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spot(node: Id, x: f32, y: f32) -> Spot {
        Spot { node, level: Level::Warning, count: 1, rect: Rect::new(x, y, 40.0, 20.0) }
    }

    #[test]
    fn marks_close_to_each_other_are_one_and_those_out_of_sight_stand_at_the_edge() {
        let sight = Rect::new(0.0, 0.0, 800.0, 600.0);
        let all = [spot(1, 100.0, 100.0), spot(2, 104.0, 108.0), spot(3, 400.0, 300.0), spot(4, 5000.0, 300.0), spot(5, 5400.0, 330.0)];
        let m = place(all.iter(), &Camera { x: 0.0, y: 0.0, zoom: 1.0 }, sight);
        let is: Vec<_> = m.iter().map(|m| (m.nodes.clone(), m.count, m.away.is_some())).collect();
        assert_eq!(is, [(vec![1, 2], 2, false), (vec![3], 1, false), (vec![4, 5], 2, true)]);
        assert!(m.iter().all(|m| sight.around(&m.rect) == sight), "none is cut by the edge")
    }
}
