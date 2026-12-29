// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Drawings as vectors: their points and lines, and the outline that is filled.
use super::Writer;
use super::layer::{Kid, Made};
use super::paint::{matrix, paint, solid, vector};
use super::rec::{Rec, V, rec};
use super::seen::*;
use kalka_doc::{Id, name};
use kalka_export::ground;
use kalka_export::look::Paper;
use kalka_export::outline::{Outline, SAME, outlines};
use kalka_style::props::member;
use kalka_style::swell::{BRUSH, POINTS, read_brush, read_points};
use kalka_style::{Stroke, value};
use kalka_vector::{Cap, Corner, Loop, Matrix, Path, Pt, Seg, pt};
use std::collections::HashMap;

fn turned(t: &[f32; 6]) -> Matrix {
    let [a, b, c, d, e, f] = t.map(f64::from);
    Matrix { a, b, c, d, e, f }
}
/// An outline in the place of the drawing.
fn path(o: &Outline) -> Path {
    let m = turned(&o.turn);
    let mut out = Path::default();
    let (mut start, mut at) = (pt(0.0, 0.0), pt(0.0, 0.0));
    let on = |x: f32, y: f32| m.on(pt(x, y));
    for s in &o.path {
        let to = match *s {
            moteur::Seg::M(x, y) => {
                start = on(x, y);
                at = start;
                out.loops.push(Loop::default());
                continue;
            }
            moteur::Seg::Z => {
                if let Some(l) = out.loops.last_mut().filter(|l| !l.segs.is_empty()) {
                    if at.dist(start) > 1e-4 {
                        l.segs.push(Seg::line(at, start))
                    }
                    l.closed = true
                }
                at = start;
                // What follows without a move starts there.
                out.loops.push(Loop::default());
                continue;
            }
            moteur::Seg::L(x, y) => vec![Seg::line(at, on(x, y))],
            moteur::Seg::Q(a, b, x, y) => {
                let (c, d) = (on(a, b), on(x, y));
                vec![Seg::curve(at, at.mix(c, 2.0 / 3.0), d.mix(c, 2.0 / 3.0), d)]
            }
            moteur::Seg::C(a, b, c, d, x, y) => vec![Seg::curve(at, on(a, b), on(c, d), on(x, y))],
            moteur::Seg::K(a, b, w, x, y) => Seg::bow(at, on(a, b), w.into(), on(x, y)),
        };
        at = to.last().map_or(at, |s| s.d);
        if out.loops.is_empty() {
            out.loops.push(Loop::default())
        }
        if let Some(l) = out.loops.last_mut() {
            l.segs.extend(to)
        }
    }
    out.loops.retain(|l| !l.segs.is_empty());
    out
}
fn moved(p: &Path, by: Pt) -> Path {
    let on = |q: Pt| q - by;
    Path { loops: p.loops.iter().map(|l| Loop { closed: l.closed, segs: l.segs.iter().map(|s| Seg { a: on(s.a), b: on(s.b), c: on(s.c), d: on(s.d), line: s.line }).collect() }).collect() }
}
/// The box of an outline, its curves told by a few of their points.
fn bounds(p: &Path) -> Option<(Pt, Pt)> {
    let all = p.loops.iter().flat_map(|l| &l.segs).flat_map(|s| (0..=if s.line { 1 } else { 16 }).map(move |i| s.at(f64::from(i) / if s.line { 1.0 } else { 16.0 })));
    let b = kalka_vector::Bounds::of(all)?;
    Some((b.min, b.max))
}

fn floats(out: &mut Vec<u8>, all: &[f64]) {
    all.iter().for_each(|x| out.extend((*x as f32).to_le_bytes()))
}
fn counts(out: &mut Vec<u8>, all: &[u32]) {
    all.iter().for_each(|x| out.extend(x.to_le_bytes()))
}
/// The points, the lines between them, and the one region they close.
pub fn network(p: &Path, even: bool) -> Vec<u8> {
    let (mut points, mut lines): (Vec<Pt>, Vec<(u32, Pt, u32, Pt)>) = (vec![], vec![]);
    let mut rings: Vec<Vec<u32>> = vec![];
    for l in &p.loops {
        let first = points.len() as u32;
        let Some(start) = l.segs.first() else { continue };
        points.push(start.a);
        let mut ring = vec![];
        for (i, s) in l.segs.iter().enumerate() {
            let from = points.len() as u32 - 1;
            let to = if l.closed && i + 1 == l.segs.len() {
                first
            } else {
                points.push(s.d);
                from + 1
            };
            let (out, into) = if s.line { (pt(0.0, 0.0), pt(0.0, 0.0)) } else { (s.b - s.a, s.c - s.d) };
            ring.push(lines.len() as u32);
            lines.push((from, out, to, into))
        }
        if l.closed {
            rings.push(ring)
        }
    }
    let mut out = vec![];
    counts(&mut out, &[points.len() as u32, lines.len() as u32, u32::from(!rings.is_empty())]);
    for q in &points {
        counts(&mut out, &[0]);
        floats(&mut out, &[q.x, q.y])
    }
    for (from, o, to, i) in &lines {
        counts(&mut out, &[0, *from]);
        floats(&mut out, &[o.x, o.y]);
        counts(&mut out, &[*to]);
        floats(&mut out, &[i.x, i.y])
    }
    if !rings.is_empty() {
        counts(&mut out, &[u32::from(!even), rings.len() as u32]);
        for r in &rings {
            counts(&mut out, &[r.len() as u32]);
            counts(&mut out, r)
        }
    }
    out
}
/// An outline as drawing commands.
pub fn commands(p: &Path) -> Vec<u8> {
    let mut out = vec![];
    for l in &p.loops {
        let Some(s) = l.segs.first() else { continue };
        out.push(1);
        floats(&mut out, &[s.a.x, s.a.y]);
        for s in &l.segs {
            if s.line {
                out.push(2);
                floats(&mut out, &[s.d.x, s.d.y])
            } else {
                out.push(4);
                floats(&mut out, &[s.b.x, s.b.y, s.c.x, s.c.y, s.d.x, s.d.y])
            }
        }
        if l.closed {
            out.push(0)
        }
    }
    out
}

impl Writer<'_> {
    /// An `<svg>`: one vector when it is a single shape, a frame of vectors, or its picture when it holds more
    /// than shapes.
    pub fn drawing(&mut self, b: &Board, paper: &Paper, id: Id, s: &Seen, r: &mut Rec) -> Vec<Kid> {
        self.lights(id, s, false, r);
        let shapes = outlines(paper, b.page_of(s), s.node, [0.0, 0.0, s.w as f32, s.h as f32]);
        let Some(shapes) = shapes else {
            r.put("type", "ROUNDED_RECTANGLE");
            let picture = self.painted(b, s, false);
            r.put("fillPaints", picture.into_iter().collect::<Vec<_>>());
            r.0.retain(|f| f.0 != "effects");
            return vec![];
        };
        let grounds = self.grounds(b, id, s);
        let drawn = member(self.d, id, "fills").is_some();
        let names: HashMap<usize, String> = self.shape_names(id);
        let brushed = self.brush_line(id).and_then(|(path, line)| self.brushed(id, &shapes, path, &line));
        let mut all: Vec<Rec> = brushed.map(|v| vec![v]).unwrap_or_else(|| shapes.iter().enumerate().filter_map(|(i, o)| self.vector(o, names.get(&i).map_or("Vector", |n| n))).collect());
        let one = all.len() == 1 && (drawn || grounds.is_empty()) && !matches!(s.css.get(OVERFLOW), "auto" | "scroll");
        if one && let Some(v) = all.pop() {
            // The drawing is its only shape: it stands where that does.
            let (V::Of(at), Some(size)) = (v.get("transform").cloned().unwrap_or(V::Num(0.0)), v.get("size").cloned()) else { return vec![] };
            let n = |k: &str| if let Some(V::Num(n)) = at.get(k) { *n } else { 0.0 };
            let faded = if let (Some(V::Num(a)), Some(V::Num(b))) = (r.get("opacity"), v.get("opacity")) { a * b } else { 1.0 };
            for (k, x) in v.0 {
                if !matches!(k, "name" | "visible" | "blendMode" | "horizontalConstraint" | "verticalConstraint") {
                    r.put(k, x)
                }
            }
            r.put("type", "VECTOR");
            r.put("opacity", faded);
            r.put("size", size);
            r.put("transform", matrix(s.at * Matrix::moved(n("m02"), n("m12"))));
            return vec![];
        }
        r.put("type", "FRAME");
        r.put("fillPaints", if drawn { vec![] } else { grounds });
        r.put("frameMaskDisabled", s.css.get(OVERFLOW) == "visible");
        self.corners(id, s, r);
        all.into_iter().map(|rec| Kid::Own(Made { rec, kids: vec![] })).collect()
    }
    /// A plain box cut to a polygon is that polygon.
    pub fn cut_out(&mut self, b: &Board, id: Id, s: &Seen, r: &mut Rec) -> bool {
        let Some(("polygon", inside)) = value::call(s.css.get(CUT)) else { return false };
        let mut all: Vec<&str> = value::list(inside).collect();
        let even = all.first() == Some(&"evenodd");
        all.retain(|p| !matches!(*p, "evenodd" | "nonzero"));
        let point = |p: &&str| {
            let (x, y) = p.split_once(' ')?;
            Some(pt(ground::len(x, s.w as f32)?, ground::len(y, s.h as f32)?))
        };
        let Some(points) = all.iter().map(point).collect::<Option<Vec<Pt>>>().filter(|p| p.len() > 2) else { return false };
        let segs = (0..points.len()).map(|i| Seg::line(points[i], points[(i + 1) % points.len()])).collect();
        let p = Path { loops: vec![Loop { closed: true, segs }] };
        let Some((min, max)) = bounds(&p) else { return false };
        let (w, h) = (max.x - min.x, max.y - min.y);
        // Its paints are those of the whole box: they would move on a part of it.
        let fills = self.grounds(b, id, s);
        if ((w - s.w).abs() > 0.5 || (h - s.h).abs() > 0.5) && fills.iter().any(|f| f.text("type") != "SOLID") {
            return false;
        }
        let p = moved(&p, min);
        r.put("type", "VECTOR");
        r.put("size", vector(w, h));
        r.put("transform", matrix(s.at * Matrix::moved(min.x, min.y)));
        r.put("fillPaints", fills);
        r.put("vectorData", rec! { "vectorNetworkBlob": V::Blob(network(&p, even)), "normalizedSize": vector(w, h) });
        r.put("fillGeometry", vec![rec! { "windingRule": if even { "ODD" } else { "NONZERO" }, "commandsBlob": V::Blob(commands(&p)), "styleID": 0.0 }]);
        true
    }
    /// The names people gave to the shapes of a drawing, by their order.
    fn shape_names(&self, id: Id) -> HashMap<usize, String> {
        let shapes = self.d.walk(id).filter(|i| matches!(self.d.node(*i).tag_name(), name::PATH | name::RECT | name::CIRCLE | name::ELLIPSE | name::LINE | name::POLYGON | name::POLYLINE));
        shapes.enumerate().filter_map(|(i, k)| Some((i, Some(self.d.attr(k, name::KALKA_NAME)).filter(|n| !n.is_empty()).or(Some(self.d.attr(k, name::ID)).filter(|n| !n.is_empty()))?.to_string()))).collect()
    }

    /// The path a brush follows, from the corner of its layer, and the line it is drawn for.
    pub fn brush_line(&self, id: Id) -> Option<(Path, Stroke)> {
        read_brush(&member(self.d, id, BRUSH)?)?;
        let line = Stroke::of_json(member(self.d, id, "strokes")?.get(0)?)?;
        Some((read_points(&member(self.d, id, POINTS)?), line)).filter(|l| !l.0.is_empty())
    }
    /// A stroke drawn with a brush: the path it follows with a line of its width, whose outline is what the
    /// brush covers. That is the last shape of the drawing, over the inside of the path.
    fn brushed(&self, id: Id, shapes: &[Outline], points: Path, line: &Stroke) -> Option<Rec> {
        let ours = self.d.children(id).any(|k| self.d.has_attr(k, name::KALKA_SWELL));
        // The path of one of ours is there, as large as it is seen.
        if shapes.len() > 2 || ours && shapes.len() < 2 {
            return None;
        }
        let cover = shapes.last()?;
        let inside = shapes.first().filter(|_| shapes.len() == 2);
        let p = inside.filter(|_| ours).map_or(points, path);
        let bare = Outline { path: vec![], turn: SAME, fill: None, fill_turn: SAME, even: false, stroke: None, opacity: 1.0 };
        let mut r = self.vector_of(p, inside.unwrap_or(&bare), "Vector")?;
        let (min, max) = bounds(&path(cover))?;
        let (w, h) = (max.x - min.x, max.y - min.y);
        let ink = paint(cover.fill.as_ref()?, Matrix::moved(-min.x, -min.y) * turned(&cover.turn) * turned(&cover.fill_turn), w.max(1e-3), h.max(1e-3))?;
        let V::Of(at) = r.get("transform")? else { return None };
        let n = |k: &str| if let Some(V::Num(n)) = at.get(k) { *n } else { 0.0 };
        let made = moved(&path(cover), pt(n("m02"), n("m12")));
        r.put("strokeGeometry", vec![rec! { "windingRule": if cover.even { "ODD" } else { "NONZERO" }, "commandsBlob": V::Blob(commands(&made)), "styleID": 0.0 }]);
        r.put("strokePaints", vec![ink]);
        r.put("strokeWeight", line.weight);
        r.put("strokeAlign", "CENTER");
        r.put("strokeCap", if matches!(line.cap.json(), "ROUND" | "SQUARE") { line.cap.json() } else { "NONE" });
        r.put("strokeJoin", line.join.json());
        r.put("opacity", cover.opacity);
        Some(r)
    }

    fn vector(&self, o: &Outline, name: &str) -> Option<Rec> {
        self.vector_of(path(o), o, name)
    }
    /// A vector along this path, with the paints of the outline.
    fn vector_of(&self, p: Path, o: &Outline, name: &str) -> Option<Rec> {
        let (min, max) = bounds(&p)?;
        let (w, h) = (max.x - min.x, max.y - min.y);
        let p = moved(&p, min);
        let mut r = rec! {
            "name": name, "type": "VECTOR", "visible": true, "opacity": o.opacity, "blendMode": "PASS_THROUGH",
            "size": vector(w, h), "transform": matrix(Matrix::moved(min.x, min.y)),
            "horizontalConstraint": "SCALE", "verticalConstraint": "SCALE",
            "vectorData": rec! { "vectorNetworkBlob": V::Blob(network(&p, o.even)), "normalizedSize": vector(w, h) },
        };
        let place = Matrix::moved(-min.x, -min.y) * turned(&o.turn) * turned(&o.fill_turn);
        let fill = o.fill.as_ref().and_then(|f| paint(f, place, w.max(1e-3), h.max(1e-3)));
        if fill.is_some() {
            r.put("fillGeometry", vec![rec! { "windingRule": if o.even { "ODD" } else { "NONZERO" }, "commandsBlob": V::Blob(commands(&p)), "styleID": 0.0 }])
        }
        r.put("fillPaints", fill.into_iter().collect::<Vec<_>>());
        if let Some(pen) = &o.stroke {
            // A drawing stretched one way more than the other has lines of the middle width.
            let width = f64::from(pen.width) * turned(&o.turn).det().abs().sqrt();
            r.put("strokePaints", vec![solid(pen.color)]);
            r.put("strokeWeight", width);
            r.put("strokeAlign", "CENTER");
            r.put("strokeCap", ["NONE", "ROUND", "SQUARE"][usize::from(pen.cap.min(2))]);
            r.put("strokeJoin", ["MITER", "ROUND", "BEVEL"][usize::from(pen.join.min(2))]);
            r.put("miterLimit", pen.sharp);
            let k = width / f64::from(pen.width);
            if pen.dashes.is_empty() {
                let made = kalka_vector::outline(&p, kalka_vector::Pen { width, cap: [Cap::Butt, Cap::Round, Cap::Square][usize::from(pen.cap.min(2))], corner: [Corner::Miter, Corner::Round, Corner::Bevel][usize::from(pen.join.min(2))], miter: pen.sharp.into() });
                r.put("strokeGeometry", vec![rec! { "windingRule": "NONZERO", "commandsBlob": V::Blob(commands(&made)), "styleID": 0.0 }])
            } else {
                r.put("dashPattern", pen.dashes.iter().map(|d| f64::from(*d) * k).collect::<Vec<_>>())
            }
        }
        Some(r)
    }
}
