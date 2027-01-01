// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Shapes made of others: a union, a subtraction, an intersection or an exclusion. The layers stay in the
//! shape, which is drawn again when one of them changes.
use crate::drawing::{VIEW, drawn_for, redraw as redraw_regular, regular_of, text};
use crate::drawn::{forget_points, path_in};
use crate::flow::{is_closed, is_kept};
use crate::outlines::{Inks, Part, grey, outline_of, paint_of};
use crate::place::{Axis, floats, just, moved, room};
use crate::turn::{Frame, Held, own_matrix, placed};
use crate::{Editor, Sight};
use kalka_doc::{Change, Doc, Id, NONE, Name, name, px, px_text};
use kalka_gfx::Rect;
use kalka_style::Rules;
use kalka_style::paint::set_fills;
use kalka_style::props::{self, member, restyle};
use kalka_vector::{Join, Matrix, Shape, join, pt};

const WAYS: [(Join, &str, &str); 4] = [(Join::Union, "UNION", "Union"), (Join::Subtract, "SUBTRACT", "Subtract"), (Join::Intersect, "INTERSECT", "Intersect"), (Join::Exclude, "EXCLUDE", "Exclude")];

/// How a joined shape joins its layers; `None` for another layer.
pub fn join_of(d: &Doc, id: Id) -> Option<Join> {
    let said = member(d, id, "booleanOperation").filter(|_| d.is_joined(id));
    d.is_joined(id).then(|| WAYS.iter().find(|w| said.as_ref().is_some_and(|v| v == w.1)).map_or(Join::Union, |w| w.0))
}
fn name_of(how: Join) -> &'static str {
    WAYS.iter().find(|w| w.0 == how).map_or("Union", |w| w.2)
}

/// What a joined shape is made of, as its styles place it in a shape `w` by `h`. `None` when no path says
/// one of the layers.
fn parts(d: &Doc, id: Id, w: f32, h: f32) -> Option<Vec<Shape>> {
    let f = Frame::new(Rect::new(0.0, 0.0, w, h), Matrix::SAME);
    let at = |i: Id, up: &Frame| placed(d, i, up);
    d.layers(id).filter(|k| !d.has_attr(*k, name::HIDDEN)).map(|k| Some(outline_of(d, &Inks::new(), k, &at(k, &f)?, &at, Part::Whole)?.into())).collect()
}

/// Draws a joined shape again. While a gesture goes on its box stays, since the gesture counts from it.
fn redraw(d: &mut Doc, id: Id, again: bool, ends: bool) {
    let (Some(path), Some(how)) = (path_in(d, id), join_of(d, id)) else { return };
    let was = drawn_for(d, id);
    let own = |n: &str, was: Option<f32>| px(&d.look(id, n)).or(was);
    let (Some(w), Some(h)) = (own("width", was.map(|w| w.0)), own("height", was.map(|w| w.1))) else { return };
    // Pulled since it was last drawn: what it is made of is pulled too.
    let pulled = was.filter(|(w0, h0)| (w - w0).abs() > 0.02 || (h - h0).abs() > 0.02).filter(|(w0, h0)| *w0 > 0.0 && *h0 > 0.0 && w > 0.0 && h > 0.0);
    if !again && pulled.is_none() || pulled.is_some() && !ends || d.layers(id).next().is_none() {
        return;
    }
    if let Some((w0, h0)) = pulled {
        for k in d.layers(id).collect::<Vec<_>>() {
            stretch(d, k, (w / w0, h / h0))
        }
    }
    let Some(parts) = parts(d, id, w, h) else {
        // As it was drawn before, in its box: words are not known here.
        return;
    };
    let p = join(&parts, how);
    let d_name = Name::of("d");
    if !ends {
        return d.set_attr(path, d_name, &p.write());
    }
    let near = |v: f64| if v.abs() < 0.02 { 0.0 } else { (v * 100.0).round() / 100.0 };
    let b = p.bounds();
    let (x, y) = b.map_or((0.0, 0.0), |b| (near(b.min.x), near(b.min.y)));
    let (wide, high) = b.map_or((w.into(), h.into()), |b| (near(b.max.x - x).max(0.01), near(b.max.y - y).max(0.01)));
    forget_points(d, id);
    d.remove_attr(path, Name::of("transform"));
    for n in ["width", "height", "viewbox", "preserveaspectratio"] {
        d.remove_attr(id, Name::of(n))
    }
    d.set_attr(path, d_name, &p.through(&Matrix::moved(-x, -y)).write());
    d.set_attr(id, *VIEW, &format!("0 0 {} {}", text(wide), text(high)));
    d.set_attr(id, Name::of("preserveAspectRatio"), "none");
    if (x, y) != (0.0, 0.0) {
        let f = Frame::new(Rect::new(0.0, 0.0, w, h), Matrix::SAME);
        for k in d.layers(id).collect::<Vec<_>>() {
            if let Some(r) = placed(d, k, &f).map(|f| f.r) {
                restyle(d, k, &[("left", px_text(r.x - x as f32)), ("top", px_text(r.y - y as f32)), ("right", String::new()), ("bottom", String::new())])
            }
        }
    }
    // It is turned about its middle: that is what has to land right.
    let mid = own_matrix(d, id, w, h).bend(pt(x + wide / 2.0 - f64::from(w) / 2.0, y + high / 2.0 - f64::from(h) / 2.0));
    let by = (mid.x as f32 - (wide as f32 - w) / 2.0, mid.y as f32 - (high as f32 - h) / 2.0);
    let mut css = vec![];
    for (a, size, was, by) in [(Axis::X, wide as f32, w, by.0), (Axis::Y, high as f32, h, by.1)] {
        if (size - was).abs() > 0.001 {
            css.push((a.size(), px_text(size)))
        }
        if floats(d, id) && !d.is_artboard(id) {
            for (side, by) in [(a.near(), by), (a.far(), -by - (size - was))] {
                let said = d.look(id, side).into_owned();
                if by.abs() > 0.001 && !said.ends_with('%') && let Some(v) = moved(&said, 0.0, by, just) {
                    css.push((side, v))
                }
            }
        }
    }
    restyle(d, id, &css);
    if d.is_artboard(id) && by != (0.0, 0.0) {
        let at = d.place(id);
        d.set_place(id, at.0 + by.0, at.1 + by.1)
    }
}
/// Pulls a layer in a joined shape with all it holds.
fn stretch(d: &mut Doc, id: Id, k: (f32, f32)) {
    let said = ["left", "top", "width", "height"].map(|n| (n, px(&d.look(id, n))));
    let css: Vec<(&str, String)> = said.into_iter().zip([k.0, k.1, k.0, k.1]).filter_map(|((n, v), k)| Some((n, px_text(v? * k)))).collect();
    restyle(d, id, &css);
    if d.is_joined(id) {
        redraw(d, id, false, true)
    } else if regular_of(d, id).is_some() {
        redraw_regular(d, id)
    } else if d.node(id).tag_name() != name::SVG {
        for c in d.layers(id).filter(|c| floats(d, *c)).collect::<Vec<_>>() {
            stretch(d, c, k)
        }
    }
}

/// Draws again the joined shapes around what a step changed, the innermost first.
pub(crate) fn tend(d: &mut Doc, changes: &[Change], ends: bool) {
    // How deep, which, and whether it is what it is made of that changed.
    let mut all: Vec<(usize, Id, bool)> = vec![];
    let mut left = vec![];
    for c in changes {
        let (from, how) = match *c {
            Change::Attr(i, n) => (i, Some(n)),
            Change::Text(i) => (i, None),
            Change::Inserted { parent, .. } => (parent, None),
            Change::Removed { parent, .. } => {
                left.push(parent);
                (parent, None)
            }
            _ => continue,
        };
        // Its own drawing is not what it is made of.
        let ink = d.node(from).tag_name().is_ink();
        let Some(top) = d.up(from).find(|u| !d.node(*u).tag_name().is_ink()) else { continue };
        for u in d.up(top).filter(|u| d.is_joined(*u)) {
            let again = match how {
                _ if u != top => true,
                Some(name::STYLE) => false,
                Some(name::KALKA_PROPS | name::KALKA_TYPE | name::NOTHING) if !ink => true,
                Some(_) => continue,
                None => !ink,
            };
            all.push((d.up(u).count(), u, again))
        }
    }
    all.sort_unstable_by(|a, b| b.cmp(a));
    // The first of the same one says whether to join again.
    all.dedup_by_key(|a| a.1);
    for (_, id, again) in all {
        if d.page_of(id).is_none() {
            continue;
        }
        if ends && left.contains(&id) && d.layers(id).next().is_none() { d.remove(id) } else { redraw(d, id, again, ends) }
    }
}

/// Whether the selection can be joined: several layers that a path says, or a joined shape.
pub fn can_join(e: &Editor) -> bool {
    let d = &e.doc;
    let free = |i: Id| !e.is_locked(i) && !is_kept(d, i);
    match e.picked() {
        [one] => d.is_joined(*one) && free(*one) && !is_closed(d, *one),
        all => all.len() > 1 && all.iter().all(|i| free(*i) && has_outline(d, *i)),
    }
}
/// Whether a path says what a layer covers, once the letters of its texts are known.
pub(crate) fn has_outline(d: &Doc, id: Id) -> bool {
    !is_closed(d, id) && !kalka_doc::is_void(d.node(id).tag()) && !matches!(d.node(id).tag(), "video" | "canvas" | "iframe") && !matches!(crate::flow::kind_of(d, id), "section" | "component" | "component-set" | "slot")
        && (d.node(id).tag_name() == name::SVG || d.is_text_layer(id) || d.layers(id).all(|k| d.has_attr(k, name::HIDDEN) || has_outline(d, k)))
}

impl Editor {
    /// Joins the selection in one shape that keeps the layers in it. One already joined is joined another
    /// way.
    pub fn join(&mut self, s: &impl Sight, how: Join) {
        if !can_join(self) {
            return;
        }
        let said = |d: &mut Doc, id: Id| {
            let word = WAYS.iter().find(|w| w.0 == how).map_or("UNION", |w| w.1);
            props::set(d, id, [("booleanOperation", Some(word.into()))])
        };
        let all = self.hold_all(s);
        self.step(name_of(how), |e| {
            if let [one] = &all[..] {
                // Its name follows, unless it was given another.
                if WAYS.iter().any(|w| w.2 == e.doc.attr(one.id, name::KALKA_NAME)) {
                    e.doc.set_attr(one.id, name::KALKA_NAME, name_of(how))
                }
                return said(&mut e.doc, one.id);
            }
            // Painted like the layer on top, or like what the others are taken from.
            let from = if how == Join::Subtract { all.first() } else { all.last() };
            let paint = from.map(|h| paint_of(&e.doc, h.id)).filter(|p| !p.is_empty()).unwrap_or_else(grey);
            for h in &all {
                e.hold_sizes(s, h)
            }
            let Some(id) = e.enclose(s, &all, name_of(how)) else { return };
            e.draw_texts(id);
            let d = &mut e.doc;
            d.set_attr(id, name::KALKA_NAME, name_of(how));
            d.set_tag(id, "svg");
            d.set_attr(id, name::KALKA_TYPE, "boolean-operation");
            restyle(d, id, &[("display", "block"), ("overflow", "visible")]);
            let path = d.create("path");
            d.remove_attr(path, name::KALKA_ID);
            let first = d.children(id).next().unwrap_or(NONE);
            d.insert(path, id, first);
            said(d, id);
            let size = (px(d.style(id, "width")).unwrap_or(1.0), px(d.style(id, "height")).unwrap_or(1.0));
            set_fills(d, &Rules::default(), id, &paint, size, &mut |f| f.image.clone());
            e.pick([id])
        })
    }
    /// Has the texts in a layer whose size is said be vectors: nothing lays out words in a joined shape.
    fn draw_texts(&mut self, id: Id) {
        let size = |d: &Doc, i: Id| (px(d.style(i, "width")).unwrap_or(0.0), px(d.style(i, "height")).unwrap_or(0.0));
        for t in self.doc.walk(id).filter(|i| self.doc.is_text_layer(*i)).collect::<Vec<_>>() {
            let d = &mut self.doc;
            let Some(up) = d.parent(t) else { continue };
            let (w, h) = size(d, up);
            let at = placed(d, t, &Frame::new(Rect::new(0.0, 0.0, w, h), Matrix::SAME));
            let ink = at.zip(self.inks.get(&t)).map(|(f, p)| p.through(&(f.m * Matrix::moved(f.r.x.into(), f.r.y.into()))));
            // Only spaces, or letters that are pictures.
            if let Some((p, b)) = ink.and_then(|p| p.bounds().map(|b| (p, b))) {
                let (s, of) = (b.size(), paint_of(d, t));
                let new = d.create("svg");
                d.set_attr(new, name::KALKA_NAME, &d.layer_name(t));
                d.set_attr(new, *VIEW, &format!("0 0 {} {}", text(s.x), text(s.y)));
                d.set_attr(new, Name::of("preserveAspectRatio"), "none");
                let css = [("left", b.min.x), ("top", b.min.y), ("width", s.x), ("height", s.y)].map(|(n, v)| (n, px_text(v as f32)));
                restyle(d, new, &[("position", "absolute"), ("display", "block"), ("overflow", "visible")]);
                restyle(d, new, &css);
                let path = d.create("path");
                d.remove_attr(path, name::KALKA_ID);
                d.set_attr(path, Name::of("d"), &p.through(&Matrix::moved(-b.min.x, -b.min.y)).write());
                d.insert(path, new, NONE);
                d.insert(new, up, t);
                set_fills(d, &Rules::default(), new, &of, (s.x as f32, s.y as f32), &mut |f| f.image.clone())
            }
            d.remove(t)
        }
    }
    /// Has a layer, and what it holds, say in pixels where it is and how large: no layout places what a
    /// joined shape is made of.
    pub(crate) fn hold_sizes(&mut self, s: &impl Sight, h: &Held) {
        let (id, r) = (h.id, h.frame.r);
        restyle(&mut self.doc, id, &[("width", px_text(r.w)), ("height", px_text(r.h)), ("min-width", String::new()), ("min-height", String::new()), ("max-width", String::new()), ("max-height", String::new())]);
        if self.doc.node(id).tag_name() == name::SVG {
            return;
        }
        let Some(room) = room(&self.doc, s, id) else { return };
        let kids: Vec<Held> = self.doc.layers(id).filter_map(|k| self.hold(s, k)).collect();
        for k in kids {
            let at = k.frame.r;
            restyle(&mut self.doc, k.id, &[("position", "absolute".to_string()), ("left", px_text(at.x - room.x)), ("top", px_text(at.y - room.y)), ("right", String::new()), ("bottom", String::new())]);
            self.hold_sizes(s, &k)
        }
    }
}
