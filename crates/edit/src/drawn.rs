// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Vectors: layers drawn as one path, read on the canvas and written back.
use crate::place::{floats, ground};
use crate::turn::{Frame, Held, matrix_of};
use crate::{Editor, Sight};
use kalka_doc::{Doc, Id, NONE, Name, name, px, px_text};
use kalka_gfx::Rect;
use kalka_style::paint::{ink, set_ink};
use kalka_style::props::{self, restyle};
use kalka_style::Said;
use kalka_vector::{Matrix, Path, pt};

/// The path of a layer drawn as one path alone.
pub(crate) fn path_in(d: &Doc, id: Id) -> Option<Id> {
    if d.node(id).tag_name() != name::SVG {
        return None;
    }
    let mut all = d.children(id).filter(|k| d.node(*k).tag_name().is_ink() && d.node(*k).tag() != "defs" && !d.has_attr(*k, name::KALKA_SWELL));
    let one = all.next().filter(|k| d.node(*k).tag_name() == name::PATH)?;
    all.next().is_none().then_some(one)
}
/// Whether the points of a layer are its own, to be edited one by one.
pub fn has_points(d: &Doc, id: Id) -> bool {
    path_in(d, id).is_some() && d.attr(id, name::KALKA_TYPE) != "boolean-operation"
}

/// The transform an attribute says.
pub(crate) fn read_transform(v: &str) -> Matrix {
    Matrix::read(v)
}
/// From a drawing's own units to its box, `w` by `h`.
pub(crate) fn view_of(d: &Doc, id: Id, w: f64, h: f64) -> Matrix {
    let said = |n: [&str; 2]| n.map(|n| d.attr(id, Name::of(n))).into_iter().find(|v| !v.is_empty()).unwrap_or("");
    let v: Vec<f64> = said(["viewBox", "viewbox"]).split([' ', ',']).filter(|p| !p.is_empty()).map_while(|p| p.parse().ok()).collect();
    let &[x, y, wide, high] = &v[..] else { return Matrix::SAME };
    if !(wide > 0.0 && high > 0.0) {
        return Matrix::SAME;
    }
    let (kx, ky) = (w / wide, h / high);
    if said(["preserveAspectRatio", "preserveaspectratio"]) == "none" {
        return Matrix::scale(kx, ky) * Matrix::moved(-x, -y);
    }
    let k = kx.min(ky);
    Matrix::moved((w - wide * k) / 2.0, (h - high * k) / 2.0) * Matrix::scale(k, k) * Matrix::moved(-x, -y)
}
/// The official app keeps the points of a drawing beside it and believes them first: they go once the
/// drawing is another.
pub(crate) fn forget_points(d: &mut Doc, id: Id) {
    props::set(d, id, [("vectorNetwork", None), ("fillGeometry", None), ("strokeGeometry", None)])
}
fn round(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

impl Editor {
    /// Where a vector is and its path, both on the canvas.
    pub(crate) fn path_on_canvas(&self, s: &impl Sight, id: Id) -> Option<(Held, Path)> {
        let path = path_in(&self.doc, id)?;
        let h = self.hold(s, id)?;
        let r = h.frame.r;
        let m = h.frame.m * Matrix::moved(r.x.into(), r.y.into()) * view_of(&self.doc, id, r.w.into(), r.h.into()) * read_transform(self.doc.attr(path, Name::of("transform")));
        Some((h, Path::read(self.doc.attr(path, Name::of("d"))).through(&m)))
    }

    /// The path of a vector on the canvas, for another layer to go along.
    pub fn track_of(&self, s: &impl Sight, id: Id) -> Option<Path> {
        self.path_on_canvas(s, id).map(|p| p.1).filter(|p| !p.is_empty())
    }

    /// Gives a vector another path, told on the canvas. Its box follows. `h` is where the layer was when
    /// the canvas last showed it.
    pub(crate) fn write_path(&mut self, s: &impl Sight, h: &Held, p: &Path) {
        let (Some(path), Some(back), Some(up)) = (path_in(&self.doc, h.id), h.frame.m.back(), h.up.back()) else { return };
        let flat = p.through(&back);
        let Some(b) = flat.bounds() else { return };
        // The path is in pixels from now on, and so is its line.
        let own = |n: &str, seen: f32| f64::from(px(&self.doc.look(h.id, n)).unwrap_or(seen));
        let view = view_of(&self.doc, h.id, own("width", h.frame.r.w), own("height", h.frame.r.h));
        let k = view.det().abs().sqrt();
        if (k - 1.0).abs() > 0.001 && k > 0.0 && !matches!(&*ink(Said::of(&self.doc), path, "stroke"), "" | "none") {
            let wide = px_or_number(&ink(Said::of(&self.doc), path, "stroke-width")).unwrap_or(1.0);
            set_ink(&mut self.doc, path, "stroke-width", &format!("{}", round(wide * k)))
        }
        let (x0, y0) = (f64::from(h.frame.r.x), f64::from(h.frame.r.y));
        let (x, y) = (x0 + round(b.min.x - x0), y0 + round(b.min.y - y0));
        // A line lying flat has no height of its own, and a drawing needs one.
        let (w, high) = (round(b.max.x - x).max(0.01), round(b.max.y - y).max(0.01));
        let d = &mut self.doc;
        forget_points(d, h.id);
        d.set_attr(path, Name::of("d"), &flat.through(&Matrix::moved(-x, -y)).write());
        d.remove_attr(path, Name::of("transform"));
        for n in ["width", "height", "viewbox", "preserveaspectratio"] {
            d.remove_attr(h.id, Name::of(n))
        }
        d.set_attr(h.id, Name::of("viewBox"), &format!("0 0 {w} {high}"));
        d.set_attr(h.id, Name::of("preserveAspectRatio"), "none");
        if !d.is_artboard(h.id) && !floats(d, h.id) {
            return restyle(d, h.id, &[("width", px_text(w as f32)), ("height", px_text(high as f32))]);
        }
        // It is turned about its middle: that is what has to land right.
        let c = up.on(h.frame.m.on(pt(x + w / 2.0, y + high / 2.0))) - h.drift();
        self.put(s, h.id, &Rect::new((c.x - w / 2.0) as f32, (c.y - high / 2.0) as f32, w as f32, high as f32), (true, true))
    }

    /// A new vector with a path told on the canvas, painted as `look` says.
    pub(crate) fn new_path(&mut self, s: &impl Sight, parent: Id, before: Id, p: &Path, called: &str, look: &[(&str, &str)]) -> Option<Id> {
        let id = self.doc.create("svg");
        if p.bounds().is_none() || !self.may_go_in(id, parent) {
            return None;
        }
        self.doc.set_attr(id, name::KALKA_NAME, called);
        self.doc.set_attr(id, name::STYLE, "position: relative; display: block; overflow: visible");
        let path = self.doc.create("path");
        self.doc.remove_attr(path, name::KALKA_ID);
        for (n, v) in look {
            self.doc.set_attr(path, Name::of(n), v)
        }
        self.doc.insert(path, id, NONE);
        self.doc.insert(id, parent, before);
        if self.doc.is_layer(parent) {
            restyle(&mut self.doc, id, &[("position", "absolute")]);
            ground(&mut self.doc, parent)
        }
        let up = matrix_of(&self.doc, s, parent);
        self.write_path(s, &Held { id, frame: Frame::new(Rect::default(), up), up }, p);
        Some(id)
    }
}

pub(crate) fn px_or_number(v: &str) -> Option<f64> {
    v.trim().trim_end_matches("px").parse().ok().filter(|n: &f64| n.is_finite())
}
