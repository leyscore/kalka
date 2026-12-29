// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is selected.
use crate::flow::kind_of;
use crate::{Editor, Sight};
use kalka_doc::{Cursor, Id, name};
use kalka_gfx::Rect;
use kalka_vector::{Pt, pt};
use std::cell::RefCell;

/// What a selection of several covers, asked many times for a frame: the canvas and the document it is
/// for, and the layers.
pub(crate) type Covered = RefCell<Option<((u64, Cursor), Vec<Id>, Option<Rect>)>>;

impl Editor {
    /// The selected layers, in the order they were picked. None is inside another.
    pub fn picked(&self) -> &[Id] {
        &self.picked
    }
    pub fn is_picked(&self, id: Id) -> bool {
        self.picked.contains(&id)
    }
    /// The one layer selected, if there is only one.
    pub fn one(&self) -> Option<Id> {
        (self.picked.len() == 1).then(|| self.picked[0])
    }
    pub fn unpick(&mut self) {
        self.end_typing();
        self.points = None;
        self.picked.clear();
        self.inside = None
    }
    pub fn pick(&mut self, ids: impl IntoIterator<Item = Id>) {
        let ids: Vec<Id> = ids.into_iter().collect();
        if self.typing().is_some_and(|t| ids != [t]) {
            self.end_typing()
        }
        if self.points.as_ref().is_some_and(|p| ids != [p.id]) {
            self.points = None
        }
        let all: std::collections::HashSet<Id> = ids.iter().copied().collect();
        let mut taken = std::collections::HashSet::new();
        self.picked.clear();
        for id in ids {
            // What holds it goes with it.
            if !self.doc.up(id).skip(1).any(|a| all.contains(&a)) && taken.insert(id) {
                self.picked.push(id)
            }
        }
        self.enter()
    }
    /// What holds the selection is entered: a click there is for what stands beside it.
    pub(crate) fn enter(&mut self) {
        let mut all = self.picked.iter().map(|i| self.doc.parent(*i));
        let first = all.next().flatten();
        self.inside = first.filter(|p| self.doc.is_layer(*p) && all.all(|o| o == first))
    }
    /// Adds a layer to the selection, or takes it out.
    pub fn pick_more(&mut self, id: Id) {
        self.end_typing();
        self.points = None;
        if let Some(i) = self.picked.iter().position(|p| *p == id) {
            self.picked.remove(i);
        } else {
            self.picked.retain(|p| !self.doc.is_inside(*p, id) && !self.doc.is_inside(id, *p));
            self.picked.push(id)
        }
    }
    /// All the layers beside the selection, or every artboard.
    pub fn pick_all(&mut self) {
        if self.pick_all_points() {
            return;
        }
        let from = self.picked.first().and_then(|p| self.doc.parent(*p)).unwrap_or(self.body());
        let v: Vec<Id> = self.doc.layers(from).filter(|l| self.is_free(*l)).collect();
        self.pick(v)
    }
    /// Forgets the layers that something else than the person took out of the page: an undo, an agent.
    pub fn tidy(&mut self) {
        let d = &self.doc;
        let body = d.pages()[self.page.min(d.pages().len() - 1)].body;
        self.picked.retain(|p| d.up(*p).last() == Some(body));
        self.inside = self.inside.filter(|p| d.up(*p).last() == Some(body));
        self.hover = self.hover.filter(|p| d.up(*p).last() == Some(body));
        self.page = self.page.min(d.pages().len() - 1)
    }

    pub fn is_locked(&self, id: Id) -> bool {
        self.doc.up(id).any(|i| self.doc.has_attr(i, name::KALKA_LOCKED))
    }
    pub(crate) fn is_free(&self, id: Id) -> bool {
        !self.is_locked(id) && !self.doc.up(id).any(|i| self.doc.has_attr(i, name::HIDDEN))
    }

    /// What is under a point. A line is hit from a little beside it, and not from the rest of the box a
    /// slanted one has around it.
    fn hits(&self, s: &impl Sight, x: f32, y: f32) -> Vec<Id> {
        let reach = 4.0 / self.camera.zoom;
        let on = |i: Id| {
            let Some(f) = s.frame_of(&self.doc, i) else { return false };
            f.back(pt(x, y)).is_some_and(|p| f.r.grown(reach).holds(p.x as f32, p.y as f32))
        };
        let mut all = vec![];
        for i in s.hits(x, y, reach) {
            self.sources_at(s, i, pt(x, y), &mut all);
            all.push(i)
        }
        all.retain(|i| self.doc.is_layer(*i) && (crate::regular_of(&self.doc, *i) != Some(crate::Regular::Line) || on(*i)));
        // A mask hides what is out of it, though its box is there.
        if !self.marked().masks.is_empty() {
            all.retain(|i| self.doc.up(*i).filter(|u| self.doc.is_layer(*u)).all(|u| self.mask_over(u).is_none_or(&on)))
        }
        self.look_through(s, pt(x, y), reach.into(), &mut all);
        all
    }
    /// Lets what is seen under a drawing or an ellipse be hit where only the box of that one is. With nothing else
    /// there the box is enough, else thin drawings would be hard to take.
    fn look_through(&self, s: &impl Sight, p: Pt, reach: f64, all: &mut Vec<Id>) {
        let d = &self.doc;
        let mut missed: Vec<bool> = all.iter().map(|i| crate::outlines::misses(d, *i, s, p, reach)).collect();
        if !missed.contains(&true) {
            return;
        }
        // A group is there with one of its layers.
        let grouped = |i: Id| kind_of(d, i) == "group" || d.is_joined(i);
        for n in 0..all.len() {
            if grouped(all[n]) {
                missed[n] = !(0..all.len()).any(|k| k != n && !missed[k] && d.is_inside(all[k], all[n]))
            }
        }
        let gone: Vec<Id> = (0..all.len()).filter(|n| missed[*n] && (n + 1..all.len()).any(|k| !missed[k] && !grouped(all[k]) && !d.is_inside(all[*n], all[k]))).map(|n| all[n]).collect();
        all.retain(|i| !gone.contains(i))
    }

    /// The mask that cuts a layer: the closest one under it in its frame.
    fn mask_over(&self, id: Id) -> Option<Id> {
        let d = &self.doc;
        let beside: Vec<Id> = self.marked().masks.iter().copied().filter(|m| d.has(*m) && *m != id && d.parent(*m) == d.parent(id)).collect();
        if beside.is_empty() || crate::is_mask(d, id) {
            return None;
        }
        d.layers(d.parent(id)?).take_while(|l| *l != id).filter(|l| beside.contains(l)).last()
    }

    /// The layers a joined shape is made of under a point: the canvas does not paint them.
    fn sources_at(&self, s: &impl Sight, id: Id, p: Pt, out: &mut Vec<Id>) {
        let d = &self.doc;
        if d.is_joined(id) || d.up(id).any(|i| d.is_source(i)) && !d.is_text_layer(id) {
            for k in d.children_back(id).filter(|k| d.is_layer(*k)) {
                let within = s.frame_of(d, k).and_then(|f| f.back(p).map(|p| (f.r, p))).is_some_and(|(r, p)| r.holds(p.x as f32, p.y as f32));
                if within {
                    self.sources_at(s, k, p, out);
                    out.push(k)
                }
            }
        }
    }

    /// The layer a click at a point of the canvas picks. An artboard with something in it is looked
    /// through to its layers; `deep` goes to the one on top, else to the one beside the selection or
    /// the outermost.
    pub fn layer_at(&self, s: &impl Sight, x: f32, y: f32, deep: bool) -> Option<Id> {
        let top = self.hits(s, x, y).into_iter().find(|h| self.is_free(*h))?;
        if deep {
            return Some(top);
        }
        // From the outermost to the one on top, without the artboard.
        let mut line: Vec<Id> = self.doc.up(top).filter(|i| self.doc.is_layer(*i)).collect();
        line.reverse();
        if line.len() == 1 {
            return Some(line[0]);
        }
        let beside = |of: Id| line.iter().copied().find(|l| self.doc.parent(*l) == Some(of));
        // The layers on the way from what was entered, the closest first.
        let from = self.inside.into_iter().flat_map(|i| self.doc.up(i)).find_map(beside);
        from.filter(|l| !self.doc.is_artboard(*l)).or(Some(line[1]))
    }
    /// Picks what the menu of the other button is for: the layer whose `name` is under the pointer, or the one at that
    /// point of the canvas. A press on what is picked, or in it, keeps all of it; `deep` goes to the one on top.
    pub fn pick_for_menu(&mut self, s: &impl Sight, name: Option<Id>, at: (f32, f32), deep: bool) {
        // The menu is for the words chosen.
        if name.is_none() && self.is_on_words(s, at) {
            return;
        }
        let on = name.or_else(|| self.layer_at(s, at.0, at.1, deep));
        // Locked, nothing on the canvas picks it, but once picked elsewhere its menu is what unlocks it.
        let on_locked = name.is_none() && self.picked.iter().any(|p| {
            self.is_locked(*p) && on.is_none_or(|l| self.doc.is_inside(*p, l)) && s.frame_of(&self.doc, *p).is_some_and(|f| f.back(pt(at.0, at.1)).is_some_and(|q| f.r.holds(q.x as f32, q.y as f32)))
        });
        match on {
            _ if on_locked => {}
            Some(l) if self.is_picked(l) || !deep && self.doc.up(l).any(|u| self.is_picked(u)) => {}
            Some(l) => self.pick([l]),
            None => self.unpick(),
        }
    }
    /// The layer under the one selected, for a double click.
    pub(crate) fn deeper(&self, s: &impl Sight, x: f32, y: f32) -> Option<Id> {
        let top = self.hits(s, x, y).into_iter().find(|h| self.is_free(*h))?;
        let one = self.one()?;
        self.doc.up(top).find(|i| self.doc.parent(*i) == Some(one))
    }

    /// What the selection covers on the canvas.
    pub fn bounds(&self, s: &impl Sight) -> Option<Rect> {
        let work = || self.picked.iter().filter_map(|p| s.frame_of(&self.doc, *p)).map(|f| f.cover()).reduce(|a, b| a.around(&b));
        let Some(laid) = s.laid().filter(|_| self.picked.len() > 1) else { return work() };
        let now = (laid, self.doc.cursor());
        let mut kept = self.covered.borrow_mut();
        if kept.as_ref().is_none_or(|k| k.0 != now || k.1 != self.picked) {
            *kept = Some((now, self.picked.clone(), work()))
        }
        kept.as_ref()?.2
    }

    pub(crate) fn picked_in(&self, s: &impl Sight, r: Rect) -> Vec<Id> {
        let mut out = vec![];
        for (b, at) in s.boards() {
            if !at.touches(&r) || !self.is_free(b) {
                continue;
            }
            // Whole in the box: the artboard. Else what is directly in it.
            let whole = r.cut(&at) == at;
            let inner: Vec<Id> = if whole { vec![] } else { s.layers_of(b).into_iter().filter(|(l, at)| self.doc.parent(*l) == Some(b) && at.touches(&r) && self.is_free(*l)).map(|l| l.0).collect() };
            if whole || inner.is_empty() && !at.holds(r.x, r.y) { out.push(b) } else { out.extend(inner) }
        }
        out
    }
}
