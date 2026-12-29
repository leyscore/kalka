// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Shape builder: the selected shapes cut each other into regions. Dragging over some makes one shape of
//! them, or with Alt takes them away.
use crate::gesture::{Gesture, Press};
use crate::outlines::{Inks, Part, line_in, outline_of};
use crate::turn::Held;
use crate::{Editor, Sight, Tool};
use kalka_doc::{Id, NONE, name};
use kalka_style::paint::fills;
use kalka_style::props::restyle;
use kalka_style::{Fill, Said};
use kalka_vector::{Join, Path, Pt, Shape, faces, inside_at, join};
use std::collections::HashSet;

/// What a layer gives to cut: its inside, or what its line covers.
struct Cut {
    id: Id,
    paint: Vec<Fill>,
    path: Path,
}
pub struct Region {
    pub path: Path,
    /// The cuts over each other there, the lowest first.
    of: Vec<usize>,
    flat: Vec<(Pt, Pt)>,
}
/// The regions of the selection, on the canvas.
#[derive(Default)]
pub struct Regions {
    cuts: Vec<Cut>,
    pub all: Vec<Region>,
    pub under: Option<usize>,
    pub picked: Vec<usize>,
    /// They are taken away rather than made one.
    pub removing: bool,
    from: Vec<Held>,
    rev: u64,
}

/// Shapes cut at once, at most: sixty piled up take half a second.
const MOST: usize = 60;
/// How far apart places on the way of the pointer are looked at, on screen.
const STEP: f64 = 3.0;

impl Regions {
    fn at(&self, p: Pt) -> Option<usize> {
        // The last cut are those on top.
        self.all.iter().rposition(|r| inside_at(&r.flat, p.y).iter().any(|(a, b)| *a <= p.x && p.x < *b))
    }
    /// The regions picked, as one path.
    fn whole(&self) -> Path {
        let all: Vec<Shape> = self.picked.iter().map(|i| self.all[*i].path.clone().into()).collect();
        if all.is_empty() { Path::default() } else { join(&all, Join::Union) }
    }
    /// The shape on top where the first region is: what they make looks like it.
    fn like(&self) -> Option<&Cut> {
        self.cuts.get(*self.all.get(*self.picked.first()?)?.of.last()?)
    }
}

impl Editor {
    pub fn regions(&self) -> Option<&Regions> {
        self.regions.as_ref()
    }
    /// Whether a layer can be cut: a shape or a drawing, not a frame, a text or a picture. Right on the page, only one that
    /// was drawn as a shape: an empty frame there is a screen.
    pub(crate) fn can_cut(&self, id: Id) -> bool {
        let d = &self.doc;
        let screen = || d.is_artboard(id) && d.node(id).tag_name() != name::SVG && !matches!(crate::flow::kind_of(d, id), "rectangle" | "ellipse");
        self.is_free(id) && !screen() && !d.is_text_layer(id) && crate::joined::has_outline(d, id) && (d.node(id).tag_name() == name::SVG || d.layers(id).next().is_none())
    }
    /// Cuts the regions again when the selection or the document changed. The canvas has to show the document
    /// as it is now.
    pub fn follow_regions(&mut self, s: &impl Sight) {
        if self.tool != Tool::Builder {
            self.regions = None;
            return;
        }
        if self.is_busy() || !s.is_settled() {
            return;
        }
        let from = self.hold_all(s);
        if self.regions.as_ref().is_some_and(|r| r.rev == self.doc.rev() && r.from == from) {
            return;
        }
        let mut cuts = vec![];
        for h in from.iter().filter(|h| self.can_cut(h.id)) {
            let part = |p: Part| outline_of(&self.doc, &Inks::new(), h.id, &h.frame, &|i, _| s.frame_of(&self.doc, i), p).filter(|p| !p.is_empty());
            let paint: Vec<Fill> = fills(Said::of(&self.doc), h.id).into_iter().filter(|f| f.shown).collect();
            if let Some(path) = part(Part::Inside).filter(|_| !paint.is_empty()) {
                cuts.push(Cut { id: h.id, paint, path })
            }
            if let (Some(path), Some(paint)) = (part(Part::Line), line_in(&self.doc, h.id)) {
                cuts.push(Cut { id: h.id, paint: vec![paint], path })
            }
        }
        if cuts.len() > MOST {
            cuts.clear()
        }
        let shapes: Vec<Shape> = cuts.iter().map(|c| c.path.clone().into()).collect();
        let all = faces(&shapes).into_iter().map(|f| Region { flat: f.path.flat(0.05), path: f.path, of: f.of }).collect();
        self.regions = Some(Regions { cuts, all, from, rev: self.doc.rev(), ..Regions::default() })
    }
    pub(crate) fn point_region(&mut self, at: Pt, alt: bool) {
        if let Some(r) = &mut self.regions {
            r.under = r.at(at);
            r.removing = alt
        }
    }
    /// A press on a region picks it. `false` when there is none there.
    pub(crate) fn press_region(&mut self, s: &impl Sight, at: Pt, p: &Press) -> bool {
        self.follow_regions(s);
        self.point_region(at, p.alt);
        let Some(r) = self.regions.as_mut().filter(|r| r.under.is_some()) else { return false };
        r.picked = r.under.into_iter().collect();
        self.gesture = Gesture::Build(at);
        true
    }
    /// Picks what is on the way from one point to another.
    pub(crate) fn pick_regions(&mut self, from: Pt, to: Pt) {
        let n = (from.dist(to) / self.reach(STEP)).ceil().clamp(1.0, 400.0) as usize;
        let Some(r) = &mut self.regions else { return };
        for i in 1..=n {
            r.under = r.at(from.mix(to, i as f64 / n as f64));
            if let Some(i) = r.under.filter(|i| !r.picked.contains(i)) {
                r.picked.push(i)
            }
        }
    }
    pub(crate) fn drop_regions(&mut self) {
        if let Some(r) = &mut self.regions {
            r.picked.clear()
        }
    }
    /// Makes one shape of the regions picked, or takes them away. The shapes they were in keep the rest, what
    /// is left of a line being a shape of its own.
    pub(crate) fn build(&mut self, s: &impl Sight) {
        let Some(r) = self.regions.take() else { return };
        let whole = r.whole();
        let Some(like) = r.like().filter(|_| !whole.is_empty()) else { return };
        let touched: HashSet<Id> = r.picked.iter().flat_map(|i| &r.all[*i].of).map(|c| r.cuts[*c].id).collect();
        self.step("Shape builder", |e| {
            let mut now: Vec<Id> = e.picked().iter().copied().filter(|i| !touched.contains(i)).collect();
            if !r.removing {
                let over = e.doc.next(like.id).unwrap_or(NONE);
                now.extend(e.put_cut(s, like, &whole, over))
            }
            for c in r.cuts.iter().filter(|c| touched.contains(&c.id)) {
                let rest = join(&[c.path.clone().into(), whole.clone().into()], Join::Subtract);
                if !rest.is_empty() {
                    now.extend(e.put_cut(s, c, &rest, c.id))
                }
            }
            let around: HashSet<Id> = touched.iter().filter_map(|i| e.doc.parent(*i)).collect();
            for id in &touched {
                e.doc.remove(*id)
            }
            for p in around {
                if e.doc.is_layer(p) {
                    e.refit(s, p)
                }
            }
            e.pick(now)
        })
    }
    /// A new vector painted like a cut and let through like its layer, before a layer beside that one.
    fn put_cut(&mut self, s: &impl Sight, c: &Cut, p: &Path, before: Id) -> Option<Id> {
        let (parent, called) = (self.doc.parent(c.id)?, self.doc.layer_name(c.id));
        let id = self.put_vector(s, parent, before, p, &called, &c.paint)?;
        for n in ["opacity", "mix-blend-mode", "filter"] {
            let v = self.doc.look(c.id, n).into_owned();
            if !v.is_empty() {
                restyle(&mut self.doc, id, &[(n, v)])
            }
        }
        Some(id)
    }
}
