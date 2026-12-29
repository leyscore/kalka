// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What commands do to the selected layers.
use crate::flow::{flow_around, is_closed, is_reversed};
use crate::place::{Axis, floats};
use crate::{Editor, Order, Sight};
use kalka_doc::{Id, NONE, name};

impl Editor {
    /// While typing, words come back a few at a time and no further than where it began.
    pub fn undo(&mut self) -> Option<String> {
        if self.typing().is_some() {
            return self.type_back(false);
        }
        // The pen's points go back one by one.
        if self.step_back_pen() {
            return None;
        }
        self.stop();
        let from = self.doc.cursor();
        let s = self.doc.undo();
        self.tidy();
        self.pick_back(from);
        s
    }
    /// What an undo put back in the page is picked: one goes on with what was deleted.
    fn pick_back(&mut self, from: kalka_doc::Cursor) {
        let d = &self.doc;
        let back: Vec<Id> = d.changes_since(from).iter().filter_map(|c| match c {
            kalka_doc::Change::Inserted { node, .. } => Some(*node),
            _ => None,
        }).collect();
        // Not those inside another that came back or that is picked, as the lines of a text, nor what is on another page.
        let body = self.body();
        let mut top = vec![];
        for i in &back {
            if !top.contains(i) && d.is_layer(*i) && *i != body && d.is_inside(*i, body) && !back.iter().chain(&self.picked).any(|b| b != i && d.is_inside(*i, *b)) {
                top.push(*i)
            }
        }
        if !top.is_empty() {
            self.picked = top
        }
    }
    pub fn redo(&mut self) -> Option<String> {
        if self.typing().is_some() {
            return self.type_back(true);
        }
        self.stop();
        let s = self.doc.redo();
        self.tidy();
        s
    }

    /// The selection, in the order of the page.
    pub(crate) fn in_order(&self) -> Vec<Id> {
        if self.picked.len() < 2 {
            return self.picked.clone();
        }
        self.doc.in_order(self.body(), &self.picked)
    }

    /// Moves the selection by the keys. A layer its parent lays out takes a step among those beside it.
    pub fn nudge(&mut self, s: &impl Sight, dx: f32, dy: f32) {
        if self.nudge_points(s, dx, dy) {
            return;
        }
        self.step("Move", |e| {
            e.shift(s, dx, dy);
            let Some(id) = e.one().filter(|i| !e.is_locked(*i) && !floats(&e.doc, *i)) else { return };
            let by = if flow_around(&e.doc, id).axis() == Axis::X { dx } else { dy };
            if by != 0.0 {
                let reversed = e.doc.parent(id).is_some_and(|p| is_reversed(&e.doc, p));
                e.reorder(if (by > 0.0) != reversed { Order::Forward } else { Order::Backward })
            }
        })
    }
    /// Moves what stands by itself in the selection, in the step that is open.
    pub fn shift(&mut self, s: &impl Sight, dx: f32, dy: f32) {
        let all: Vec<Id> = self.in_order().into_iter().filter(|i| !self.is_locked(*i) && floats(&self.doc, *i)).collect();
        for id in &all {
            self.slide(s, *id, dx, dy)
        }
        self.refit_around(s, all)
    }

    /// Takes away the guide that was clicked, or the selection.
    pub fn delete(&mut self, s: &impl Sight) {
        if self.delete_guide() {
            return;
        }
        if self.delete_width() {
            return;
        }
        if self.points.is_some() {
            return self.mend(s, crate::Mend::Delete);
        }
        if let Some((t, cells)) = self.cells() {
            // Every cell is the table.
            if cells.len() == t.cells.len() {
                self.pick([t.id])
            } else {
                self.step("Delete", |e| kalka_element::delete_cells(&mut e.doc, &t, &cells));
                return self.tidy();
            }
        }
        self.step("Delete", |e| {
            for id in std::mem::take(&mut e.picked) {
                let from = e.doc.parent(id);
                // A component says what its copies hold.
                if e.is_locked(id) || from.is_some_and(|p| is_closed(&e.doc, p)) {
                    continue;
                }
                e.doc.remove(id);
                if let Some(p) = from {
                    e.refit(s, p)
                }
            }
        });
        self.tidy()
    }

    /// The table whose cells or rows are the selection, rather than something in them.
    pub(crate) fn cells(&self) -> Option<(kalka_element::Table, Vec<usize>)> {
        let (t, cells) = kalka_element::table_around(&self.doc, &self.picked)?;
        let own: std::collections::HashSet<Id> = t.cells.iter().map(|c| c.id).chain(t.rows.iter().map(|r| r.id)).collect();
        (!cells.is_empty() && self.picked.iter().all(|p| own.contains(p) && !self.is_locked(*p)) && !is_closed(&self.doc, t.id)).then_some((t, cells))
    }

    pub fn order(&mut self, o: Order) {
        self.step("Change the order", |e| e.reorder(o))
    }
    fn reorder(&mut self, o: Order) {
        let mut ids = self.in_order();
        if matches!(o, Order::Forward | Order::Back) {
            ids.reverse()
        }
        for id in ids {
            let Some(parent) = self.doc.parent(id).filter(|p| !kalka_element::is_shut(&self.doc, *p)) else { continue };
            let beside: Vec<Id> = self.doc.layers(parent).collect();
            let Some(i) = beside.iter().position(|b| *b == id) else { continue };
            let before = match o {
                Order::Front => NONE,
                Order::Back => beside[0],
                Order::Forward => match beside.get(i + 1) {
                    Some(n) if !self.is_picked(*n) => beside.get(i + 2).copied().unwrap_or(NONE),
                    _ => continue,
                },
                Order::Backward => match i.checked_sub(1).map(|i| beside[i]) {
                    Some(p) if !self.is_picked(p) => p,
                    _ => continue,
                },
            };
            if before != id {
                self.doc.move_to(id, parent, before);
            }
        }
    }

    pub fn rename(&mut self, id: Id, to: &str) {
        if to.trim() != self.doc.layer_name(id) {
            self.doc.set_attr(id, name::KALKA_NAME, to.trim())
        }
    }
    /// Hides a layer, or shows it.
    pub fn hide(&mut self, id: Id) {
        self.toggle(id, name::HIDDEN)
    }
    pub fn lock(&mut self, id: Id) {
        self.toggle(id, name::KALKA_LOCKED)
    }
    /// Hides what is beside the selection, or shows it all again when it is all hidden.
    pub fn hide_others(&mut self) {
        let all = self.in_order();
        let mut beside: Vec<Id> = vec![];
        for p in all.iter().filter_map(|i| self.doc.parent(*i)) {
            for c in self.doc.layers(p) {
                if !all.contains(&c) && !beside.contains(&c) {
                    beside.push(c)
                }
            }
        }
        let shown = beside.iter().any(|i| !self.doc.has_attr(*i, name::HIDDEN));
        self.step("Hide other layers", |e| {
            for id in beside {
                if e.doc.has_attr(id, name::HIDDEN) != shown {
                    e.hide(id)
                }
            }
        })
    }
    fn toggle(&mut self, id: Id, n: kalka_doc::Name) {
        if self.doc.has_attr(id, n) { self.doc.remove_attr(id, n) } else { self.doc.set_attr(id, n, "") }
    }
}
