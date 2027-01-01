// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers made paths: flattened, their strokes made shapes, a path further out, and what a whole path can
//! be put through.
use crate::drawn::{path_in, read_transform, view_of};
use crate::flow::is_kept;
use crate::joined::has_outline;
use crate::outlines::{one, Part, grey, line_in, outline_of, paint_of, path_of};
use crate::place::{PLACE, floats};
use crate::turn::{Frame, Held};
use crate::{Editor, Sight, has_points};
use kalka_doc::{Id, NONE, Name, name, px_text};
use kalka_gfx::Rect;
use kalka_style::paint::set_fills;
use kalka_style::props::restyle;
use kalka_style::stroke::{Align, side_of, set_strokes, strokes};
use kalka_style::{Fill, Rules, Said};
use kalka_vector::{Corner, Matrix, Path, Shape, offset, simplify};

impl Editor {
    /// The texts in the selection whose letters have to be known as paths before it is joined, flattened or
    /// put further out.
    pub fn texts_to_trace(&self) -> Vec<Id> {
        let d = &self.doc;
        self.picked.iter().flat_map(|p| d.walk(*p)).filter(|i| d.is_text_layer(*i) && !d.up(*i).any(|u| d.has_attr(u, name::HIDDEN))).collect()
    }
    /// Tells the letters of texts as paths, each from the corner of its artboard.
    pub fn set_traces(&mut self, s: &impl Sight, all: Vec<(Id, Path)>) {
        let one = |(id, p): (Id, Path)| {
            let board = s.rect_of(&self.doc, self.doc.artboard_of(id)?)?;
            let f = s.frame_of(&self.doc, id)?;
            let back = (f.m * Matrix::moved(f.r.x.into(), f.r.y.into())).back()?;
            Some((id, p.through(&(back * Matrix::moved(board.x.into(), board.y.into())))))
        };
        self.inks = all.into_iter().filter_map(one).collect()
    }
    /// Whether it is texts alone, which can be made vectors.
    pub fn can_outline_text(&self) -> bool {
        self.can_flatten() && self.picked.iter().all(|p| self.doc.is_text_layer(*p))
    }
    pub(crate) fn may_change(&self, id: Id) -> bool {
        !self.is_locked(id) && !is_kept(&self.doc, id)
    }
    pub fn can_flatten(&self) -> bool {
        !self.picked.is_empty() && self.picked.iter().all(|p| self.may_change(*p) && has_outline(&self.doc, *p) && !self.hides_in_one(*p) && !(self.picked.len() == 1 && has_points(&self.doc, *p)))
    }
    /// A frame that is painted, with layers over it: made one path, what it holds would be nowhere to be seen.
    fn hides_in_one(&self, id: Id) -> bool {
        let d = &self.doc;
        !d.is_joined(id) && d.node(id).tag_name() != name::SVG && d.layers(id).next().is_some() && kalka_style::paint::fills(Said::of(d), id).iter().any(|f| f.shown)
    }
    pub fn can_outline_stroke(&self) -> bool {
        self.picked.iter().any(|p| self.may_change(*p) && line_in(&self.doc, *p).is_some())
    }
    pub fn can_offset(&self) -> bool {
        self.picked.iter().any(|p| self.offsets(*p))
    }
    fn offsets(&self, id: Id) -> bool {
        self.may_change(id) && has_outline(&self.doc, id) && self.doc.layers(id).all(|k| self.doc.is_source(k))
    }
    /// Whether the paths of the selection can be written again.
    pub fn can_rewrite(&self) -> bool {
        self.picked.iter().any(|p| self.may_change(*p) && has_points(&self.doc, *p))
    }

    /// A vector with a path told on the canvas, painted with these fills, before a layer.
    pub(crate) fn put_vector(&mut self, s: &impl Sight, parent: Id, before: Id, p: &Path, called: &str, paint: &[Fill]) -> Option<Id> {
        let id = self.new_path(s, parent, before, p, called, &[])?;
        let size = p.bounds().map_or((1.0, 1.0), |b| (b.size().x as f32, b.size().y as f32));
        let spare = grey();
        set_fills(&mut self.doc, &Rules::default(), id, if paint.is_empty() { &spare[..] } else { paint }, size, &mut |f| f.image.clone());
        Some(id)
    }
    /// The same where layers were, in the place of the lowest.
    fn replace_by(&mut self, s: &impl Sight, all: &[Held], p: &Path, called: &str, paint: &[Fill]) -> Option<Id> {
        let low = all.first()?.id;
        let parent = self.doc.parent(low)?;
        let id = self.put_vector(s, parent, low, p, called, paint)?;
        self.take_over(s, all, parent, id);
        Some(id)
    }
    /// Has a layer beside the lowest of others stand for them all.
    fn take_over(&mut self, s: &impl Sight, all: &[Held], parent: Id, id: Id) {
        if self.doc.is_layer(parent) && !floats(&self.doc, all[0].id) {
            // Laid out as it was.
            restyle(&mut self.doc, id, &PLACE);
            restyle(&mut self.doc, id, &[("position", "relative")])
        }
        let left: Vec<Id> = all.iter().filter_map(|h| self.doc.parent(h.id)).collect();
        for h in all {
            self.doc.remove(h.id)
        }
        for p in left {
            if self.doc.page_of(p).is_some() {
                self.refit(s, p)
            }
        }
        self.pick([id])
    }

    /// Whether the selection can become one picture: layers side by side, that can change.
    pub fn can_rasterize(&self) -> bool {
        let up = self.picked.first().and_then(|p| self.doc.parent(*p));
        up.is_some() && self.picked.iter().all(|p| self.may_change(*p) && self.doc.parent(*p) == up)
    }
    /// Puts a picture of the selection in its place. `file` is its address, `r` the part of the canvas it shows.
    pub fn rasterize(&mut self, s: &impl Sight, file: &str, r: Rect) {
        let all = self.hold_all(s);
        let Some((low, parent)) = all.first().and_then(|h| Some((h.id, self.doc.parent(h.id)?))).filter(|_| self.can_rasterize()) else { return };
        self.step("Rasterize selection", |e| {
            let id = e.doc.create("div");
            e.doc.set_attr(id, name::KALKA_TYPE, "rectangle");
            e.doc.set_attr(id, name::KALKA_NAME, "Image");
            let image = format!("url({file})");
            restyle(&mut e.doc, id, &[("width", &*px_text(r.w)), ("height", &px_text(r.h)), ("background-image", &image), ("background-size", "cover"), ("background-position", "center"), ("background-repeat", "no-repeat")]);
            let frame = Frame::new(r, Matrix::SAME);
            e.adopt(s, &Held { id, frame, up: Matrix::SAME }, parent, low, frame.center(), false);
            e.take_over(s, &all, parent, id)
        })
    }

    /// One path that covers what the selection does, `words` being what that is called. A drawing of one
    /// shape keeps its line as a line.
    pub fn flatten(&mut self, s: &impl Sight, words: &str) {
        if !self.can_flatten() {
            return;
        }
        let all = self.hold_all(s);
        self.step(words, |e| {
            if let [h] = &all[..] {
                let called = e.doc.layer_name(h.id);
                if let Some(p) = e.only_shape(h) {
                    let (paint, line) = (kalka_style::paint::fills(Said::of(&e.doc), h.id), strokes(Said::of(&e.doc), h.id));
                    if let Some(id) = e.replace_by(s, &all, &p, &called, &paint) {
                        if paint.is_empty() {
                            set_fills(&mut e.doc, &Rules::default(), id, &[], (1.0, 1.0), &mut |f| f.image.clone())
                        }
                        set_strokes(&mut e.doc, &Rules::default(), id, &line)
                    }
                    return;
                }
                let line = strokes(Said::of(&e.doc), h.id);
                // A box with a line all around keeps it as a line, along the middle of where it was.
                let around = match line.list.iter().rev().find(|l| l.paint.shown && l.weight > 0.0) {
                    Some(l) if line.sides.is_none() && e.doc.layers(h.id).next().is_none() && !e.doc.is_text_layer(h.id) => Some(match l.align {
                        Align::Inside => l.weight / -2.0,
                        Align::Center => 0.0,
                        Align::Outside => l.weight / 2.0,
                    }),
                    _ => None,
                };
                let whole = if around.is_some() { Part::Inside } else { Part::Whole };
                let Some(mut p) = e.cover(s, &all, whole) else { return };
                if let Some(by) = around.filter(|b| *b != 0.0) {
                    p = offset(&p.into(), by.into(), Corner::Miter)
                }
                let paint = paint_of(&e.doc, h.id);
                let bare = around.is_some() && kalka_style::paint::fills(Said::of(&e.doc), h.id).iter().all(|f| !f.shown);
                if let Some(id) = e.replace_by(s, &all, &p, &called, &paint).filter(|_| around.is_some()) {
                    if bare {
                        set_fills(&mut e.doc, &Rules::default(), id, &[], (1.0, 1.0), &mut |f| f.image.clone())
                    }
                    let mut line = line;
                    line.list.iter_mut().for_each(|l| l.align = Align::Center);
                    set_strokes(&mut e.doc, &Rules::default(), id, &line)
                }
                return;
            }
            let (Some(p), Some(low)) = (e.cover(s, &all, Part::Whole), all.first()) else { return };
            let paint = paint_of(&e.doc, low.id);
            e.replace_by(s, &all, &p, words, &paint);
        })
    }
    /// The path of a drawing that has one shape, on the canvas.
    fn only_shape(&self, h: &Held) -> Option<Path> {
        let d = &self.doc;
        let r = h.frame.r;
        // What a brush covers is a shape as well; a line on one side of its edge is told again.
        let sided = side_of(d, h.id) != Align::Center;
        let mut inks = d.children(h.id).filter(|k| d.node(*k).tag_name().is_ink() && d.node(*k).tag_name() != name::DEFS && !(sided && d.has_attr(*k, name::KALKA_SWELL)));
        let one = inks.next().filter(|k| d.node(h.id).tag_name() == name::SVG && d.node(*k).tag_name() != name::G)?;
        if inks.next().is_some() {
            return None;
        }
        let m = h.frame.m * Matrix::moved(r.x.into(), r.y.into()) * view_of(d, h.id, r.w.into(), r.h.into()) * read_transform(d.attr(one, Name::of("transform")));
        Some(path_of(d, one).through(&m)).filter(|p| !p.is_empty())
    }
    fn cover(&self, s: &impl Sight, all: &[Held], part: Part) -> Option<Path> {
        let parts: Option<Vec<Shape>> = all.iter().map(|h| Some(outline_of(&self.doc, &self.inks, h.id, &h.frame, &|i, _| s.frame_of(&self.doc, i), part)?.into())).collect();
        Some(one(parts?)).filter(|p| !p.is_empty())
    }

    /// Puts what the strokes of the selection cover in its place, as a filled shape.
    pub fn outline_stroke(&mut self, s: &impl Sight) {
        let all: Vec<Held> = self.hold_all(s).into_iter().filter(|h| self.may_change(h.id) && line_in(&self.doc, h.id).is_some()).collect();
        let Some(paint) = all.first().and_then(|h| line_in(&self.doc, h.id)) else { return };
        let Some(p) = self.cover(s, &all, Part::Line) else { return };
        self.step("Outline stroke", |e| e.replace_by(s, &all, &p, "Outline stroke", &[paint]));
    }
    /// A path this far around each layer picked, or inside it below zero, over it.
    pub fn offset_path(&mut self, s: &impl Sight, far: f64, corner: Corner) {
        let all: Vec<Held> = self.hold_all(s).into_iter().filter(|h| self.offsets(h.id)).collect();
        if far == 0.0 || !far.is_finite() {
            return;
        }
        self.step("Offset path", |e| {
            let mut made = vec![];
            for h in &all {
                let Some(shape) = e.cover(s, std::slice::from_ref(h), Part::Whole) else { continue };
                let out = offset(&shape.into(), far, corner);
                let (paint, before) = (paint_of(&e.doc, h.id), e.doc.next(h.id).unwrap_or(NONE));
                if let Some(parent) = e.doc.parent(h.id).filter(|_| !out.is_empty()) {
                    made.extend(e.put_vector(s, parent, before, &out, "Offset path", &paint))
                }
            }
            if !made.is_empty() {
                e.pick(made)
            }
        })
    }

    /// Fewer points for paths that stay within `near` of what they were.
    pub fn simplify(&mut self, s: &impl Sight, near: f64) {
        if near > 0.0 && near.is_finite() {
            self.rewrite(s, "Simplify vector", |p| simplify(p, near))
        }
    }
    /// Has paths go the other way.
    pub fn reverse(&mut self, s: &impl Sight) {
        self.rewrite(s, "Reverse path direction", Path::back)
    }
    fn rewrite(&mut self, s: &impl Sight, label: &str, f: impl Fn(&Path) -> Path) {
        let all: Vec<Id> = self.in_order().into_iter().filter(|i| self.may_change(*i) && path_in(&self.doc, *i).is_some() && has_points(&self.doc, *i)).collect();
        self.points = None;
        self.step(label, |e| {
            for id in all {
                if let Some((h, p)) = e.path_on_canvas(s, id) {
                    e.write_path(s, &h, &f(&p))
                }
            }
        })
    }
}
