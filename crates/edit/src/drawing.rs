// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Drawings told by their numbers: lines, arrows, polygons and stars. Each is an `<svg>` drawn again for
//! the size it has, so that its strokes keep their width.
use crate::turn::{Held, set_turn};
use crate::{Editor, Sight, Tool};
use kalka_doc::{Change, Doc, Id, Name, name, px};
use kalka_gfx::Rect;
use kalka_style::props::{self, member, num, num_of};
use kalka_vector::{Pt, corners, pt};
use serde_json::json;
use std::sync::LazyLock;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Regular {
    /// An arrow too.
    Line,
    Polygon,
    Star,
}
pub fn regular_of(d: &Doc, id: Id) -> Option<Regular> {
    if d.node(id).tag_name() != name::SVG {
        return None;
    }
    match d.attr(id, name::KALKA_TYPE) {
        "line" => Some(Regular::Line),
        "polygon" => Some(Regular::Polygon),
        "star" => Some(Regular::Star),
        _ => None,
    }
}

pub(crate) static VIEW: LazyLock<Name> = LazyLock::new(|| Name::of("viewBox"));

/// The size of what a drawing was last drawn for.
pub(crate) fn drawn_for(d: &Doc, id: Id) -> Option<(f32, f32)> {
    let v = [*VIEW, Name::of("viewbox")].map(|n| d.attr(id, n)).into_iter().find(|v| !v.is_empty())?;
    let n: Vec<f32> = v.split([' ', ',']).filter(|p| !p.is_empty()).map_while(|p| p.parse().ok()).collect();
    if let [_, _, w, h] = n[..] { Some((w, h)) } else { None }
}
pub(crate) fn text(v: f64) -> String {
    let v = (v * 100.0).round() / 100.0;
    format!("{}", if v == 0.0 { 0.0 } else { v })
}

/// How many corners a polygon or a star has, and how far out the inner ones of a star are, from 0 to 1.
pub fn corners_of(d: &Doc, id: Id) -> (usize, Option<f32>) {
    let star = regular_of(d, id) == Some(Regular::Star);
    let count = num_of(member(d, id, "pointCount").as_ref(), if star { 5.0 } else { 3.0 });
    (count.clamp(3.0, 60.0) as usize, star.then(|| num_of(member(d, id, "starInnerRadius").as_ref(), 0.38).clamp(0.0, 1.0)))
}

/// Draws one again when it is no longer as its numbers say. Inside a step that is open.
pub(crate) fn redraw(d: &mut Doc, id: Id) {
    let Some(kind) = regular_of(d, id) else { return };
    // A size its frame gives it is not known here: it is stretched.
    let was = drawn_for(d, id);
    let own = |d: &Doc, n: &str, was: Option<f32>| px(&d.look(id, n)).or(was);
    let (Some(w), Some(h)) = (own(d, "width", was.map(|w| w.0)), own(d, "height", was.map(|w| w.1))) else { return };
    if w <= 0.0 || h <= 0.0 {
        return;
    }
    let (wide, high) = (f64::from(w), f64::from(h));
    match kind {
        Regular::Line => {
            let lines: Vec<Id> = d.walk(id).filter(|i| d.node(*i).tag_name() == name::LINE).collect();
            // One from elsewhere, with other ends, is only stretched.
            let (1 | 3) = lines.len() else { return };
            let thick = d.attr(lines[0], Name::of("stroke-width")).trim_end_matches("px").parse::<f32>().ok().filter(|n| n.is_finite()).unwrap_or(1.0);
            // The sides of the head are four times as long as the line is thick, 30 degrees away from it.
            let (back, side) = (f64::from(thick) * 4.0 * 0.75f64.sqrt(), f64::from(thick) * 2.0);
            let y = high / 2.0;
            let full = d.children(id).find(|i| d.node(*i).tag_name() == name::POLYGON);
            if let Some(head) = full {
                let at = [(wide, y), (wide - back, y + side), (wide - back, y - side)].map(|(x, y)| format!("{},{}", text(x), text(y)));
                d.set_attr(head, Name::of("points"), &at.join(" "))
            }
            // Under a full head the line stops short of the tip, which it would blunt.
            let end = if full.is_some() { (wide - back * 0.9).max(0.0) } else { wide };
            for (line, ends) in lines.into_iter().zip([[0.0, y, end, y], [wide, y, wide - back, y + side], [wide, y, wide - back, y - side]]) {
                for (n, v) in ["x1", "y1", "x2", "y2"].into_iter().zip(ends) {
                    d.set_attr(line, Name::of(n), &text(v))
                }
            }
        }
        _ => {
            let Some(shape) = d.children(id).find(|i| d.node(*i).tag_name() == name::POLYGON) else { return };
            let (count, inner) = corners_of(d, id);
            let all: Vec<String> = corners(wide, high, count, inner.map(f64::from)).into_iter().map(|p| format!("{},{}", text(p.x), text(p.y))).collect();
            d.set_attr(shape, Name::of("points"), &all.join(" "))
        }
    }
    d.set_attr(id, *VIEW, &format!("0 0 {} {}", text(wide), text(high)))
}

/// What a step changed is drawn again: a size, a number of corners, the width of an arrow's line.
pub(crate) fn tend(d: &mut Doc, changes: &[Change]) {
    let mut all: Vec<Id> = vec![];
    for c in changes {
        let Change::Attr(id, _) = *c else { continue };
        let id = if d.node(id).tag_name().is_ink() { d.up(id).find(|u| d.node(*u).tag_name() == name::SVG) } else { Some(id) };
        all.extend(id.filter(|i| regular_of(d, *i).is_some()))
    }
    all.sort_unstable();
    all.dedup();
    for id in all {
        redraw(d, id)
    }
}

/// The shapes of a polygon or a star just made.
pub(crate) fn fill_regular(d: &mut Doc, id: Id) {
    let shape = d.create("polygon");
    d.remove_attr(shape, name::KALKA_ID);
    d.set_attr(shape, Name::of("fill"), "#d9d9d9");
    d.insert(shape, id, kalka_doc::NONE);
    // It stretches where its frame gives it its size.
    d.set_attr(id, Name::of("preserveAspectRatio"), "none");
    let (count, inner) = corners_of(d, id);
    props::set(d, id, [("pointCount", Some(num(count as f32))), ("starInnerRadius", inner.map(num))]);
    redraw(d, id)
}

impl Editor {
    pub fn set_corners(&mut self, count: usize, inner: Option<f32>) {
        self.step("Change the corners", |e| {
            for id in e.picked().to_vec() {
                if matches!(regular_of(&e.doc, id), Some(Regular::Polygon | Regular::Star)) {
                    let star = regular_of(&e.doc, id) == Some(Regular::Star);
                    props::set(&mut e.doc, id, [("pointCount", Some(num(count.clamp(3, 60) as f32))), ("starInnerRadius", inner.filter(|_| star).map(|i| num(i.clamp(0.0, 1.0))))])
                }
            }
        })
    }
    /// Whether a line, or an arrow, is what is selected.
    pub fn is_line(&self) -> bool {
        self.one().is_some_and(|i| regular_of(&self.doc, i) == Some(Regular::Line))
    }

    /// A press that does not move draws a line of a hundred pixels.
    pub(crate) fn draw_line(&mut self, s: &impl Sight, a: Pt, b: Pt) {
        let tool = if self.habits.keep_tool { self.tool } else { std::mem::take(&mut self.tool) };
        let b = if a.dist(b) < 2.0 { a + pt(100.0, 0.0) } else { b };
        let arrow = tool == Tool::Arrow;
        self.doc.commit();
        self.doc.begin(if arrow { "Draw an arrow" } else { "Draw a line" });
        let id = self.doc.create("svg");
        let called = self.next_name(if arrow { "Arrow" } else { "Line" });
        self.doc.set_attr(id, name::KALKA_NAME, &called);
        self.doc.set_attr(id, name::KALKA_TYPE, "line");
        let r = lying(a, b);
        self.doc.set_attr(id, name::STYLE, &format!("position: relative; width: {}px; height: 1px; display: block; overflow: visible", text(r.w.into())));
        for _ in 0..if arrow { 3 } else { 1 } {
            let line = self.doc.create("line");
            self.doc.remove_attr(line, name::KALKA_ID);
            self.doc.set_attr(line, Name::of("fill"), "none");
            self.doc.set_attr(line, Name::of("stroke"), "#000000");
            self.doc.set_attr(line, Name::of("stroke-width"), "1");
            self.doc.insert(line, id, kalka_doc::NONE)
        }
        if arrow {
            // How the official app knows an arrow.
            let network = json!({"regions": [], "segments": [{"start": 0, "end": 1, "tangentStart": {"x": 0, "y": 0}, "tangentEnd": {"x": 0, "y": 0}}], "vertices": [{"x": 0, "y": 0}, {"x": num(r.w), "y": 0, "strokeCap": "ARROW_LINES"}]});
            props::set(&mut self.doc, id, [("vectorNetwork", Some(network))])
        }
        self.place_new(s, id, (a.x as f32, a.y as f32), &r);
        let up = self.doc.parent(id).map_or(0.0, |p| crate::turn::matrix_of(&self.doc, s, p).angle());
        set_turn(&mut self.doc, id, (b - a).y.atan2((b - a).x).to_degrees() - up);
        self.doc.commit();
        self.pick([id])
    }
    /// Where the two ends of a line were put.
    pub(crate) fn ends(&self, line: &Held) -> (Pt, Pt) {
        let (a, b) = (line.frame.at(0.0, 0.5), line.frame.at(1.0, 0.5));
        (a - aside(a, b), b - aside(a, b))
    }
    /// Has a line go from one point of the canvas to another.
    pub(crate) fn lay_line(&mut self, s: &impl Sight, line: &Held, a: Pt, b: Pt) {
        if a.dist(b) < 1.0 {
            return;
        }
        let (by, back) = (aside(a, b), line.up.back().unwrap_or_default());
        let (a, b) = (back.on(a + by), back.on(b + by));
        let (mid, long, h) = (a.mix(b, 0.5), a.dist(b), line.frame.r.h);
        self.put(s, line.id, &Rect::new((mid.x - long / 2.0) as f32, mid.y as f32 - h / 2.0, long as f32, h), (true, false));
        set_turn(&mut self.doc, line.id, (b - a).y.atan2((b - a).x).to_degrees())
    }
}

/// A line stands half a pixel aside, so that a level or an upright one fills whole pixels.
fn aside(a: Pt, b: Pt) -> Pt {
    let way = (b - a).unit();
    pt(way.y.abs(), way.x.abs()) * 0.5
}
/// The flat box of a line one pixel thick between two points: its middle is theirs.
fn lying(a: Pt, b: Pt) -> Rect {
    let (mid, long) = (a.mix(b, 0.5) + aside(a, b), a.dist(b));
    Rect::new((mid.x - long / 2.0) as f32, mid.y as f32 - 0.5, long as f32, 1.0)
}
