// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Lining layers up, spreading them and tidying them. What a frame lays out stays where it says.
use crate::place::{Axis, floats};
use crate::turn::Held;
use crate::{Editor, Sight};
use kalka_gfx::Rect;
use kalka_vector::pt;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Side {
    Start,
    Middle,
    End,
}

/// A layer that can be moved, and the upright box it is seen in.
pub(crate) type Loose = (Held, Rect);

pub(crate) fn bounds(all: &[Loose]) -> Option<Rect> {
    all.iter().map(|l| l.1).reduce(|a, b| a.around(&b))
}

impl Editor {
    pub(crate) fn loose(&self, s: &impl Sight) -> Vec<Loose> {
        self.hold_all(s).into_iter().filter(|h| floats(&self.doc, h.id) && !self.is_locked(h.id)).map(|h| (h, h.frame.cover())).collect()
    }
    /// There are enough free layers in the selection to have a room between them to share.
    pub fn can_spread(&self) -> bool {
        self.picked.iter().filter(|p| floats(&self.doc, **p) && !self.is_locked(**p)).count() > 2
    }
    /// Has the box a layer is seen in start at `to` on an axis.
    fn start_at(&mut self, s: &impl Sight, (h, r): &Loose, a: Axis, to: f32) {
        let by = to - a.from(r);
        if by.abs() > 0.005 {
            let c = h.frame.center();
            self.recenter(s, h, if a == Axis::X { pt(c.x + f64::from(by), c.y) } else { pt(c.x, c.y + f64::from(by)) })
        }
    }

    /// Lines the selection up on a side of the box around it; one layer alone, of what holds it.
    pub fn align(&mut self, s: &impl Sight, a: Axis, side: Side) {
        if self.align_points(s, a, side) {
            return;
        }
        let all = self.loose(s);
        let to = match &all[..] {
            [] => return,
            [(h, _)] => self.doc.parent(h.id).filter(|p| self.doc.is_layer(*p)).and_then(|p| s.rect_of(&self.doc, p)),
            _ => bounds(&all),
        };
        let Some(to) = to else { return };
        self.step("Align", |e| {
            for l in &all {
                let left = a.long(&to) - a.long(&l.1);
                let part = match side {
                    Side::Start => 0.0,
                    Side::Middle => 0.5,
                    Side::End => 1.0,
                };
                e.start_at(s, l, a, a.from(&to) + left * part)
            }
            e.refit_around(s, all.iter().map(|l| l.0.id))
        })
    }

    /// Leaves the same room between layers, the first and the last staying.
    pub fn distribute(&mut self, s: &impl Sight, a: Axis) {
        let mut all = self.loose(s);
        let Some(around) = bounds(&all).filter(|_| all.len() > 2) else { return };
        all.sort_by(|x, y| a.from(&x.1).total_cmp(&a.from(&y.1)));
        // The one that ends last may not be the last to start.
        let gap = (a.long(&around) - all.iter().map(|l| a.long(&l.1)).sum::<f32>()) / (all.len() - 1) as f32;
        self.step("Distribute", |e| {
            let mut at = a.from(&around);
            for l in &all {
                e.start_at(s, l, a, at);
                at += a.long(&l.1) + gap
            }
            e.refit_around(s, all.iter().map(|l| l.0.id))
        })
    }

    /// Puts layers that are about in lines in straight ones, the same room between them all.
    pub fn tidy_up(&mut self, s: &impl Sight) {
        let all = self.loose(s);
        let Some(around) = bounds(&all).filter(|_| all.len() > 1) else { return };
        let mut lines = lines(all, Axis::Y);
        let gap = usual_gap(&lines, Axis::X);
        let between = {
            let covers: Vec<Rect> = lines.iter().filter_map(|l| bounds(l)).collect();
            middle(covers.windows(2).map(|w| w[1].y - w[0].bottom()).collect())
        };
        // Lines share their columns.
        let columns = lines.iter().map(Vec::len).max().unwrap_or(0);
        let grid = lines.len() > 1;
        let wide: Vec<f32> = (0..columns).map(|c| lines.iter().filter_map(|l| l.get(c)).map(|l| l.1.w).fold(0.0, f32::max)).collect();
        self.step("Tidy up", |e| {
            let mut y = around.y;
            for line in &mut lines {
                let mut x = around.x;
                let tall = line.iter().map(|l| l.1.h).fold(0.0, f32::max);
                for (i, l) in line.iter_mut().enumerate() {
                    // Both ways at once: each is counted from where the layer was.
                    let to = pt(x + l.1.w / 2.0, y + l.1.h / 2.0);
                    e.recenter(s, &l.0, to);
                    x += if grid { wide[i] } else { l.1.w } + gap
                }
                y += tall + between
            }
            e.refit_around(s, lines.iter().flatten().map(|l| l.0.id).collect::<Vec<_>>())
        })
    }
}

/// Layers by line: those whose middles are at the height of one another, each line from left to right.
pub(crate) fn lines(mut all: Vec<Loose>, a: Axis) -> Vec<Vec<Loose>> {
    all.sort_by(|x, y| a.mid(&x.1).total_cmp(&a.mid(&y.1)));
    let mut out: Vec<Vec<Loose>> = vec![];
    // Beside another one: its middle is, or a good part of the smaller of the two.
    let beside = |l: &Rect, o: &Rect| a.mid(l) < a.to(o) || a.to(l).min(a.to(o)) - a.from(l).max(a.from(o)) >= a.long(l).min(a.long(o)) / 3.0;
    for l in all {
        match out.last_mut() {
            Some(line) if line.iter().all(|o| beside(&l.1, &o.1)) => line.push(l),
            _ => out.push(vec![l]),
        }
    }
    for line in &mut out {
        line.sort_by(|x, y| a.other().from(&x.1).total_cmp(&a.other().from(&y.1)))
    }
    out
}
fn usual_gap(lines: &[Vec<Loose>], a: Axis) -> f32 {
    middle(lines.iter().flat_map(|l| l.windows(2).map(|w| a.from(&w[1].1) - a.to(&w[0].1))).collect())
}
/// The one in the middle: one layer far off does not spread the others. Layers over one another get none.
fn middle(mut v: Vec<f32>) -> f32 {
    v.sort_by(f32::total_cmp);
    v.get(v.len() / 2).map_or(0.0, |g| g.round().max(0.0))
}
