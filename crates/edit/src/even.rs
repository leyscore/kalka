// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers that stand even: in a row, a column or a grid, the same room between them all. That room can be
//! pulled, and they can change places.
use crate::arrange::{Loose, bounds, lines};
use crate::place::Axis;
use crate::{Editor, Sight, Tool};
use kalka_doc::Id;
use kalka_gfx::Rect;
use kalka_vector::{Pt, pt};

/// How far off a place still counts as even, on the canvas.
const UNEVEN: f32 = 0.5;
/// They are looked at each time the pointer moves.
const MOST: usize = 250;

#[derive(Clone, Debug)]
pub struct Even {
    /// From left to right in each row, rows from the top.
    rows: Vec<Vec<Loose>>,
    /// Between columns, then between rows.
    pub gaps: [f32; 2],
}

/// How the selected layers stand.
#[derive(Clone, Debug)]
pub enum Stand {
    /// Too few of them can be moved about.
    Few,
    Even(Even),
    /// They could stand even and do not.
    Uneven,
}

/// How a selection stands, asked several times for a frame: what it is for as in `Covered`.
pub(crate) type Standing = std::cell::RefCell<Option<((u64, kalka_doc::Cursor), Vec<Id>, Stand)>>;

impl Even {
    pub(crate) fn of(all: Vec<Loose>) -> Option<Even> {
        if all.len() < 3 {
            return None;
        }
        let rows = lines(all, Axis::Y);
        let mut gaps = [None; 2];
        let mut same = |a: usize, g: f32| g >= -UNEVEN && (*gaps[a].get_or_insert(g) - g).abs() <= UNEVEN;
        let is_even = if rows.len() == 1 {
            rows[0].windows(2).all(|w| same(0, w[1].1.x - w[0].1.right()))
        } else if rows.iter().all(|r| r.len() == 1) {
            rows.windows(2).all(|w| same(1, w[1][0].1.y - w[0][0].1.bottom()))
        } else {
            // A grid: each column as wide as its widest layer, each row as high as its highest.
            let covers: Vec<Rect> = rows.iter().filter_map(|r| bounds(r)).collect();
            let (wide, left) = (widths(&rows), covers.iter().map(|c| c.x).fold(f32::MAX, f32::min));
            covers.windows(2).all(|w| same(1, w[1].y - w[0].bottom()))
                && rows.iter().zip(&covers).all(|(r, c)| r[0].1.x - left <= UNEVEN && r.iter().all(|l| l.1.y - c.y <= UNEVEN))
                && rows.iter().all(|r| r.windows(2).zip(&wide).all(|(w, wide)| same(0, w[1].1.x - w[0].1.x - wide)))
        };
        is_even.then(|| Even { rows, gaps: gaps.map(|g| g.unwrap_or(0.0).max(0.0)) })
    }
    fn is_grid(&self) -> bool {
        self.rows.len() > 1 && self.rows.iter().any(|r| r.len() > 1)
    }
    fn all(&self) -> impl Iterator<Item = &Loose> {
        self.rows.iter().flatten()
    }
    /// The middle of each layer, to take it by.
    pub fn middles(&self) -> impl Iterator<Item = (Id, Pt)> {
        self.all().map(|l| (l.0.id, middle(&l.1)))
    }
    /// The room between neighbours, and which way it is.
    pub fn rooms(&self) -> Vec<(Axis, Rect)> {
        // What both reach, else all they cover.
        let shared = |a: (f32, f32), b: (f32, f32)| {
            let (from, to) = (a.0.max(b.0), a.1.min(b.1));
            if to > from { (from, to) } else { (a.0.min(b.0), a.1.max(b.1)) }
        };
        let mut out = vec![];
        for w in self.rows.iter().flat_map(|r| r.windows(2)) {
            let (a, b) = (w[0].1, w[1].1);
            let (y, to) = shared((a.y, a.bottom()), (b.y, b.bottom()));
            out.push((Axis::X, Rect::new(a.right(), y, b.x - a.right(), to - y)))
        }
        for w in self.rows.windows(2) {
            let (Some(a), Some(b)) = (bounds(&w[0]), bounds(&w[1])) else { continue };
            let (x, to) = if self.is_grid() { (a.x.min(b.x), a.right().max(b.right())) } else { shared((a.x, a.right()), (b.x, b.right())) };
            out.push((Axis::Y, Rect::new(x, a.bottom(), to - x, b.y - a.bottom())))
        }
        out
    }
    /// Where the middles go with these gaps, the layers in this order.
    fn places(&self, order: &[Loose], gaps: [f32; 2]) -> Vec<(Loose, Pt)> {
        let Some(from) = bounds(&self.all().copied().collect::<Vec<_>>()) else { return vec![] };
        let mut left = order.iter().copied();
        let rows: Vec<Vec<Loose>> = self.rows.iter().map(|r| left.by_ref().take(r.len()).collect()).collect();
        let (wide, grid) = (if self.is_grid() { widths(&rows) } else { vec![] }, self.is_grid());
        let mut out = vec![];
        let mut y = from.y;
        for r in &rows {
            let mut x = from.x;
            for (i, l) in r.iter().enumerate() {
                // In a row or a column, only the place along it changes.
                let at = Rect::new(if self.rows.len() > 1 && !grid { l.1.x } else { x }, if self.rows.len() > 1 { y } else { l.1.y }, l.1.w, l.1.h);
                out.push((*l, middle(&at)));
                x += wide.get(i).copied().unwrap_or(l.1.w) + gaps[0]
            }
            y += r.iter().map(|l| l.1.h).fold(0.0, f32::max) + gaps[1]
        }
        out
    }
    /// The layers once one of them is where the pointer is among the others.
    fn with_at(&self, id: Id, at: Pt) -> Vec<Loose> {
        let mut all: Vec<Loose> = self.all().copied().collect();
        let Some(from) = all.iter().position(|l| l.0.id == id) else { return all };
        let to = if self.is_grid() {
            let far = |l: &Loose| middle(&l.1).dist(at);
            (0..all.len()).min_by(|a, b| far(&all[*a]).total_cmp(&far(&all[*b]))).unwrap_or(from)
        } else {
            let before = |p: Pt| if self.rows.len() == 1 { p.x < at.x } else { p.y < at.y };
            all.iter().filter(|l| l.0.id != id && before(middle(&l.1))).count()
        };
        let one = all.remove(from);
        all.insert(to, one);
        all
    }
}
fn middle(r: &Rect) -> Pt {
    pt(r.center().0, r.center().1)
}
fn widths(rows: &[Vec<Loose>]) -> Vec<f32> {
    let columns = rows.iter().map(Vec::len).max().unwrap_or(0);
    (0..columns).map(|c| rows.iter().filter_map(|r| r.get(c)).map(|l| l.1.w).fold(0.0, f32::max)).collect()
}

impl Editor {
    /// The selected layers, when all can be moved about.
    fn free_ones(&self, s: &impl Sight) -> Vec<Loose> {
        let n = self.picked().len();
        if !(2..=MOST).contains(&n) || self.tool != Tool::Move || self.points().is_some() {
            return vec![];
        }
        Some(self.loose(s)).filter(|l| l.len() == n).unwrap_or_default()
    }
    /// The selection, when it stands even.
    pub fn even(&self, s: &impl Sight) -> Option<Even> {
        Even::of(self.free_ones(s))
    }
    /// How the selected layers stand among them. It asks where each is, once for each frame.
    pub fn stand(&self, s: &impl Sight) -> Stand {
        // Nothing here to work out twice, and layers may have moved where a canvas does not say.
        let Some(laid) = s.laid().filter(|_| self.tool == Tool::Move && self.points().is_none() && self.picked().len() > 2) else { return self.stand_now(s) };
        let now = (laid, self.doc.cursor());
        if let Some((at, of, stand)) = &*self.standing.borrow()
            && *at == now
            && of == self.picked()
        {
            return stand.clone();
        }
        let stand = self.stand_now(s);
        *self.standing.borrow_mut() = Some((now, self.picked().to_vec(), stand.clone()));
        stand
    }
    fn stand_now(&self, s: &impl Sight) -> Stand {
        let all = self.free_ones(s);
        // Two layers have only one room between them.
        if all.len() < 3 {
            return Stand::Few;
        }
        Even::of(all).map_or(Stand::Uneven, Stand::Even)
    }
    /// Has the room between layers be `to`, from how they stood.
    pub(crate) fn set_room(&mut self, s: &impl Sight, was: &Even, a: Axis, to: f32) {
        let mut gaps = was.gaps;
        gaps[(a == Axis::Y) as usize] = to.round().max(0.0);
        let order: Vec<Loose> = was.all().copied().collect();
        for (l, at) in was.places(&order, gaps) {
            self.recenter(s, &l.0, at)
        }
    }
    /// Has a layer go where the pointer is among those it stood even with. In hand, it follows the pointer,
    /// which went `by`; let go, it takes its place.
    pub(crate) fn change_places(&mut self, s: &impl Sight, was: &Even, id: Id, at: Pt, by: Option<Pt>) {
        for (l, to) in was.places(&was.with_at(id, at), was.gaps) {
            let to = by.filter(|_| l.0.id == id).map_or(to, |by| middle(&l.1) + by);
            self.recenter(s, &l.0, to)
        }
    }
}
