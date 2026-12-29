// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Shapes no box looks like, as `<svg>`: vectors, stars, polygons, joined shapes, arcs and arrows.
use crate::boxes::{Kind, Layer};
use crate::css::*;
use crate::html::Html;
use crate::kiwi::{Key, Val, key};
use crate::paint::{gradient_space, kind, opacity, paints, stop};
use crate::record::{Fields, Fig};
use std::collections::HashMap;
use std::f64::consts::{PI, TAU};
use std::fmt::Write;

/// A path's coordinates, to a thousandth.
fn point(x: f64, y: f64) -> String {
    format!("{} {}", trimmed(x, 3), trimmed(y, 3))
}
fn u32_at(b: &[u8], at: usize) -> usize {
    b.get(at..at + 4).map_or(0, |b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize)
}
fn f32_at(b: &[u8], at: usize) -> f64 {
    let x = f32::from_bits(u32_at(b, at) as u32) as f64;
    if x.is_finite() { x } else { 0.0 }
}

/// An outline as Figma computed it: a byte for the command, then its points.
fn outline(b: &[u8]) -> String {
    let mut d = String::new();
    let mut at = 0;
    while let Some(c) = b.get(at) {
        at += 1;
        let (letter, points) = match c {
            0 => ("Z", 0),
            1 => ("M", 1),
            2 => ("L", 1),
            3 => ("Q", 2),
            4 => ("C", 3),
            _ => return d,
        };
        if at + points * 8 > b.len() {
            return d;
        }
        d.push_str(letter);
        for i in 0..points {
            let _ = write!(d, "{}{}", if i > 0 { " " } else { "" }, point(f32_at(b, at), f32_at(b, at + 4)));
            at += 8
        }
    }
    d
}

struct Outline {
    d: String,
    /// Inside is where an odd number of lines are crossed.
    odd: bool,
    /// The style that paints it apart, 0 for the layer's own.
    style: u32,
}

impl Fields<'_> {
    fn outlines(self, field: Key) -> Vec<Outline> {
        let of = |x: Val| Outline { d: outline(self.f.blob(x.get(key::commandsBlob))), odd: x.get(key::windingRule).word() == "ODD", style: x.get(key::styleID).num(0.0) as u32 };
        self.get(field).items().map(of).filter(|o| !o.d.is_empty()).collect()
    }

    /// The points and lines a vector was drawn with, as one path; empty when it has none. The blob counts
    /// its points, its lines and its regions, then has 12 bytes for a point (style, x, y) and 28 for a
    /// line (style, then for each end its point and its handle).
    pub fn network(self, me: &Layer) -> String {
        let data = self.get(key::vectorData);
        let b = self.f.blob(data.get(key::vectorNetworkBlob));
        let (points, lines) = (u32_at(b, 0), u32_at(b, 4));
        if b.len() < 12 || points > b.len() || lines > b.len() || 12 + points * 12 + lines * 28 > b.len() {
            return String::new();
        }
        let drawn = data.get(key::normalizedSize);
        let scale = |long: f64, drawn: f64| if drawn > 0.0 && long > 0.0 { long / drawn } else { 1.0 };
        let (sx, sy) = (scale(me.w, drawn.get(key::x).num(0.0)), scale(me.h, drawn.get(key::y).num(0.0)));
        let put = |x: f64, y: f64| point(x * sx, y * sy);
        let spot = |i: usize| (f32_at(b, 16 + i * 12), f32_at(b, 20 + i * 12));
        let mut d = String::new();
        let (mut start, mut now) = (0, points);
        for l in (0..lines).map(|i| 12 + points * 12 + i * 28) {
            let (from, to) = (u32_at(b, l + 4), u32_at(b, l + 16));
            if from >= points || to >= points {
                return String::new();
            }
            let ((ax, ay), (bx, by)) = (spot(from), spot(to));
            let [ox, oy, ix, iy] = [8, 12, 20, 24].map(|o| f32_at(b, l + o));
            if from != now {
                d += &format!("M{}", put(ax, ay));
                start = from
            }
            let straight = [ox, oy, ix, iy] == [0.0; 4];
            let closes = to == start;
            if !straight {
                d += &format!("C{} {} {}", put(ax + ox, ay + oy), put(bx + ix, by + iy), put(bx, by))
            } else if !closes || from == to {
                d += &format!("L{}", put(bx, by))
            }
            if closes && (!straight || from != to) {
                d.push('Z')
            }
            // After a closed shape the pen starts again.
            now = if closes { points } else { to }
        }
        d
    }

    /// A slice or a ring of an ellipse; empty for a whole one.
    pub fn arc(self, me: &Layer) -> String {
        let a = self.get(key::arcData);
        if !a.is() {
            return String::new();
        }
        let (from, to) = (a.get(key::startingAngle).num(0.0), a.get(key::endingAngle).num(TAU));
        let inner = a.get(key::innerRadius).num(0.0).clamp(0.0, 1.0);
        let whole = (to - from).abs() > TAU - 0.001;
        let hole = inner >= 0.001;
        let (rx, ry) = (me.w / 2.0, me.h / 2.0);
        let radii = |q: f64| point(rx * q, ry * q);
        let on = |angle: f64, q: f64| point(rx + rx * q * angle.cos(), ry + ry * q * angle.sin());
        if whole {
            let turn = |q: f64| format!("M{0}A{1} 0 1 1 {2}A{1} 0 1 1 {0}Z", on(0.0, q), radii(q), on(PI, q));
            return if hole { turn(1.0) + &turn(inner) } else { String::new() };
        }
        let far = ((to - from).abs() > PI) as u8;
        let (way, back) = if to > from { (1, 0) } else { (0, 1) };
        let edge = format!("M{}A{} 0 {far} {way} {}", on(from, 1.0), radii(1.0), on(to, 1.0));
        if hole { format!("{edge}L{}A{} 0 {far} {back} {}Z", on(to, inner), radii(inner), on(from, inner)) } else { format!("{edge}L{}Z", point(rx, ry)) }
    }

    /// The ends of a line are more than its stroke's own: arrows and dots.
    pub fn has_heads(self) -> bool {
        !matches!(self.word(key::strokeCap), "" | "NONE" | "ROUND" | "SQUARE")
    }

    /// Draws a layer's paints and lines in the `<svg>` just opened.
    pub fn draw(self, me: &Layer, out: &mut Html) {
        let table: HashMap<u32, _> = self.get(key::vectorData).get(key::styleOverrideTable).items().map(|x| (x.get(key::styleID).num(0.0) as u32, self.f.slots_of(x))).collect();
        let arc = if me.kind == Kind::Ellipse { self.arc(me) } else { String::new() };
        let net = self.network(me);
        let mut shapes = self.outlines(key::fillGeometry);
        if !arc.is_empty() {
            shapes = vec![Outline { d: arc, odd: true, style: 0 }]
        } else if shapes.is_empty() && net.contains('Z') {
            // A file from before outlines were saved has only its lines.
            shapes.push(Outline { d: net.clone(), odd: true, style: 0 })
        }
        let usual = paints(self.get(key::fillPaints));
        for s in &shapes {
            let own = table.get(&s.style).map(|slots| Fields { f: self.f, slots }.get(key::fillPaints)).filter(|v| v.is()).map(paints);
            for p in own.as_ref().unwrap_or(&usual) {
                self.f.fill_path(s, *p, me, out)
            }
        }
        let lines = paints(self.get(key::strokePaints));
        let w = self.num(key::strokeWeight, 1.0);
        if lines.is_empty() || w <= 0.0 {
            return;
        }
        let made = self.outlines(key::strokeGeometry);
        let centred = !matches!(self.word(key::strokeAlign), "INSIDE" | "OUTSIDE");
        let one = if !net.is_empty() {
            net
        } else if me.kind == Kind::Line {
            format!("M0 0L{} 0", trimmed(me.w, 3))
        } else {
            shapes.iter().map(|s| &*s.d).collect()
        };
        // Lines stay lines when CSS draws them the same; else the outline Figma saved is exact.
        if !made.is_empty() && (!centred || one.is_empty() || self.has_heads()) {
            for (s, p) in made.iter().flat_map(|s| lines.iter().map(move |p| (s, p))) {
                self.f.fill_path(s, *p, me, out)
            }
            return;
        }
        for p in lines {
            let ink = self.f.ink(p, me, out);
            if ink.is_empty() {
                continue;
            }
            out.open("path");
            out.attr("d", &one);
            out.attr("fill", "none");
            out.attr("stroke", &ink);
            out.attr("stroke-width", &or(self.bound("STROKE_WEIGHT"), || n(w)));
            if let cap @ ("ROUND" | "SQUARE") = self.word(key::strokeCap) {
                out.attr("stroke-linecap", &cap.to_ascii_lowercase())
            }
            if let join @ ("ROUND" | "BEVEL") = self.word(key::strokeJoin) {
                out.attr("stroke-linejoin", &join.to_ascii_lowercase())
            }
            let dashes: Vec<String> = self.get(key::dashPattern).items().map(|x| n(x.num(0.0))).collect();
            out.attr("stroke-dasharray", &dashes.join(" "));
            out.close("path")
        }
    }
}

impl Fig {
    /// One paint over one outline.
    fn fill_path(&self, s: &Outline, p: Val, me: &Layer, out: &mut Html) {
        if kind(p) == "IMAGE" {
            let path = self.media(p, key::image);
            if path.is_empty() {
                return;
            }
            let id = out.def_id();
            out.open("defs");
            out.open("clipPath");
            out.attr("id", &id);
            out.open("path");
            out.attr("d", &s.d);
            out.attr("clip-rule", if s.odd { "evenodd" } else { "" });
            ["path", "clipPath", "defs"].iter().for_each(|t| out.close(t));
            out.open("image");
            out.attr("href", &format!("../{path}"));
            out.attr("width", &n(me.w));
            out.attr("height", &n(me.h));
            out.attr("preserveAspectRatio", if p.get(key::imageScaleMode).word() == "FIT" { "xMidYMid meet" } else { "xMidYMid slice" });
            out.attr("clip-path", &format!("url(#{id})"));
            return out.close("image");
        }
        let ink = self.ink(p, me, out);
        if ink.is_empty() {
            return;
        }
        out.open("path");
        out.attr("d", &s.d);
        out.attr("fill-rule", if s.odd { "evenodd" } else { "" });
        out.attr("fill", &ink);
        out.close("path")
    }

    /// What a `fill` or a `stroke` takes for a paint; a gradient is written beside it first.
    pub fn ink(&self, p: Val, me: &Layer, out: &mut Html) -> String {
        let (tag, spots): (_, &[(&str, &str)]) = match kind(p) {
            "GRADIENT_LINEAR" => ("linearGradient", &[("x1", "0"), ("y1", "0.5"), ("x2", "1"), ("y2", "0.5")]),
            "GRADIENT_RADIAL" | "GRADIENT_DIAMOND" => ("radialGradient", &[("cx", "0.5"), ("cy", "0.5"), ("r", "0.5")]),
            _ => return self.flat(p),
        };
        let id = out.def_id();
        out.open("defs");
        out.open(tag);
        out.attr("id", &id);
        out.attr("gradientUnits", "userSpaceOnUse");
        spots.iter().for_each(|(k, v)| out.attr(k, v));
        out.attr("gradientTransform", &gradient_space(p, me.w.max(1.0), me.h.max(1.0)).css());
        for (at, color) in p.get(key::stops).items().map(stop) {
            out.open("stop");
            out.attr("offset", &n(at));
            out.attr("stop-color", &color.css(opacity(p)));
            out.close("stop")
        }
        out.close(tag);
        out.close("defs");
        format!("url(#{id})")
    }
}
