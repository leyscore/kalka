// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers tilted in space.
//!
//! A tilted layer is still flat: a point of it falls on the canvas after a division, by how far it is. Around
//! its middle, a [`Frame`] keeps that as a matrix and a lens.
use crate::place::length;
use crate::turn::{Frame, degrees, own_matrix, parts};
use kalka_doc::{Doc, Id};
use kalka_gfx::Rect;
use kalka_vector::{Matrix, Pt, pt};

/// From a flat plane to another as seen from a point: `x' = (a x + b y + c) / (g x + h y + i)`.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Sheet([f64; 9]);
impl Sheet {
    pub(crate) const SAME: Sheet = Sheet([1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
    fn times(&self, o: &Sheet) -> Sheet {
        let mut m = [0.0; 9];
        for (i, v) in m.iter_mut().enumerate() {
            *v = (0..3).map(|k| self.0[i / 3 * 3 + k] * o.0[k * 3 + i % 3]).sum()
        }
        Sheet(m)
    }
    fn moved(x: f64, y: f64) -> Sheet {
        Sheet([1.0, 0.0, x, 0.0, 1.0, y, 0.0, 0.0, 1.0])
    }
    /// What a frame of this flat box says.
    pub(crate) fn frame(&self, r: Rect) -> Frame {
        let m = &self.0;
        let (x, y) = (f64::from(r.center().0), f64::from(r.center().1));
        // What is level with the eye or behind it has no place.
        let w = m[6] * x + m[7] * y + m[8];
        let w = if w.abs() < 1e-3 { 1e-3 } else { w };
        let p = pt((m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w);
        let (a, c, b, d) = ((m[0] - p.x * m[6]) / w, (m[1] - p.x * m[7]) / w, (m[3] - p.y * m[6]) / w, (m[4] - p.y * m[7]) / w);
        Frame { r, m: Matrix { a, b, c, d, e: p.x - a * x - c * y, f: p.y - b * x - d * y }, lens: pt(m[6] / w, m[7] / w) }
    }
    pub(crate) fn of(f: &Frame) -> Sheet {
        let (c, g, m) = (pt(f.r.center().0, f.r.center().1), f.lens, &f.m);
        let at = m.on(c);
        // Counted from the middle, then from the corner.
        Sheet([m.a + at.x * g.x, m.c + at.x * g.y, at.x, m.b + at.y * g.x, m.d + at.y * g.y, at.y, g.x, g.y, 1.0]).times(&Sheet::moved(-c.x, -c.y))
    }
}

/// Four rows of four, for points in space.
#[derive(Clone, Copy)]
struct Space([[f64; 4]; 4]);
impl Space {
    const SAME: Space = Space([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]);
    fn times(&self, o: &Space) -> Space {
        let mut m = [[0.0; 4]; 4];
        for (r, row) in m.iter_mut().enumerate() {
            for (c, v) in row.iter_mut().enumerate() {
                *v = (0..4).map(|k| self.0[r][k] * o.0[k][c]).sum()
            }
        }
        Space(m)
    }
    fn flat(m: &Matrix) -> Space {
        Space([[m.a, m.c, 0.0, m.e], [m.b, m.d, 0.0, m.f], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]])
    }
    fn moved(x: f64, y: f64, z: f64) -> Space {
        Space([[1.0, 0.0, 0.0, x], [0.0, 1.0, 0.0, y], [0.0, 0.0, 1.0, z], [0.0, 0.0, 0.0, 1.0]])
    }
    fn lens(d: f64) -> Space {
        let mut m = Space::SAME;
        m.0[3][2] = -1.0 / d.max(1.0);
        m
    }
    fn turn(axis: [f64; 3], degrees: f64) -> Space {
        let l = (axis[0] * axis[0] + axis[1] * axis[1] + axis[2] * axis[2]).sqrt();
        if l < 1e-9 {
            return Space::SAME;
        }
        let ([x, y, z], (s, c)) = (axis.map(|v| v / l), degrees.to_radians().sin_cos());
        let t = 1.0 - c;
        Space([
            [t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0.0],
            [t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0.0],
            [t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ])
    }
    /// What it does to what lies flat.
    fn sheet(&self) -> Sheet {
        let m = &self.0;
        Sheet([m[0][0], m[0][1], m[0][3], m[1][0], m[1][1], m[1][3], m[3][0], m[3][1], m[3][3]])
    }
}

/// Whether its transform takes a layer out of the page.
pub(crate) fn is_tilted(d: &Doc, id: Id) -> bool {
    let v = d.look(id, "transform");
    v.contains(['X', 'Y', 'Z', '3']) && parts(&v).any(|(n, _)| matches!(n, "rotateX" | "rotateY" | "rotate3d" | "matrix3d" | "translateZ" | "translate3d"))
}
/// What a layer's own transform does in space, about its middle.
fn own_space(d: &Doc, id: Id, w: f32, h: f32) -> Space {
    let turn = d.look(id, "rotate");
    let mut m = if matches!(&*turn, "" | "none") { Space::SAME } else { Space::flat(&Matrix::turn(degrees(&turn))) };
    for (n, a) in parts(&d.look(id, "transform")) {
        let v: Vec<&str> = a.split(',').map(str::trim).collect();
        let k = |i: usize| v.get(i).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite());
        let long = |i: usize, all: f32| f64::from(v.get(i).and_then(|v| length(v, all)).unwrap_or(0.0));
        m = m.times(&match n {
            "perspective" => length(a, 0.0).map_or(Space::SAME, |d| Space::lens(d.into())),
            "rotateX" => Space::turn([1.0, 0.0, 0.0], degrees(a)),
            "rotateY" => Space::turn([0.0, 1.0, 0.0], degrees(a)),
            "rotate3d" => Space::turn([0, 1, 2].map(|i| k(i).unwrap_or(0.0)), v.get(3).map_or(0.0, |v| degrees(v))),
            "translateZ" => Space::moved(0.0, 0.0, long(0, 0.0)),
            "translate3d" => Space::moved(long(0, w), long(1, h), long(2, 0.0)),
            "matrix3d" => {
                let mut s = Space::SAME;
                for i in 0..16 {
                    s.0[i % 4][i / 4] = k(i).unwrap_or(s.0[i % 4][i / 4])
                }
                s
            }
            _ => Space::flat(&crate::turn::part_matrix(n, a, w, h)),
        })
    }
    m
}

/// Where a layer is when it, or what holds it, is tilted. The engine gives the upright box around it; `up` is
/// what holds it.
pub(crate) fn tilted(d: &Doc, id: Id, up: Option<&Frame>, seen: &Rect, said: (Option<f32>, Option<f32>)) -> Option<Frame> {
    let over = up.map_or(Sheet::SAME, Sheet::of);
    // The eye may be set on what holds it.
    let eye = up.zip(d.parent(id)).and_then(|(f, p)| {
        let far = length(&d.look(p, "perspective"), 0.0).filter(|v| *v > 0.0)?;
        let (o, r) = (d.look(p, "perspective-origin").into_owned(), f.r);
        let mut w = o.split_whitespace();
        let mut at = |all: f32| w.next().and_then(|v| length(v, all)).unwrap_or(all / 2.0);
        Some((pt(r.x + at(r.w), r.y + at(r.h)), f64::from(far)))
    });
    let lay = |c: Pt, w: f32, h: f32| {
        let own = own_space(d, id, w, h);
        let own = eye.map_or(own, |(o, far)| Space::moved(o.x - c.x, o.y - c.y, 0.0).times(&Space::lens(far)).times(&Space::moved(c.x - o.x, c.y - o.y, 0.0)).times(&own));
        let s = over.times(&Sheet::moved(c.x, c.y)).times(&own.sheet()).times(&Sheet::moved(-c.x, -c.y));
        s.frame(Rect::new(c.x as f32 - w / 2.0, c.y as f32 - h / 2.0, w, h))
    };
    let on = pt(seen.center().0, seen.center().1);
    let mut c = up.map_or(Some(on), |f| f.back(on))?;
    let (mut w, mut h) = (said.0.unwrap_or(seen.w), said.1.unwrap_or(seen.h));
    let mut f = lay(c, w, h);
    // Its box on the canvas is known, where it lies is not: a few steps bring one to the other.
    for _ in 0..24 {
        let now = f.cover();
        let off = on - pt(now.center().0, now.center().1);
        let (kw, kh) = (seen.w / now.w.max(0.01), seen.h / now.h.max(0.01));
        let sized = (said.0.is_some() || (kw - 1.0).abs() < 1e-5) && (said.1.is_some() || (kh - 1.0).abs() < 1e-5);
        if off.len() < 0.002 && sized {
            break;
        }
        let near = up.map_or(Matrix::SAME, |f| f.tangent(c));
        c = c + near.back().unwrap_or_default().bend(off);
        // Turned by about a quarter, its width is what is seen as high.
        let across = f.m.b.abs() > f.m.a.abs();
        let (kw, kh) = if across { (kh, kw) } else { (kw, kh) };
        if said.0.is_none() {
            w = (w * kw.clamp(0.5, 2.0)).clamp(0.01, 1e6)
        }
        if said.1.is_none() {
            h = (h * kh.clamp(0.5, 2.0)).clamp(0.01, 1e6)
        }
        f = lay(c, w, h)
    }
    // The steps end beside it by a hair: 559.98 is 560.
    let whole = |v: f32| if (v * 2.0 - (v * 2.0).round()).abs() < 0.12 { (v * 2.0).round() / 2.0 } else { v };
    let (x0, y0) = up.map_or((0.0, 0.0), |f| (f.r.x, f.r.y));
    let (w, h) = (whole(w), whole(h));
    let (x, y) = (whole(c.x as f32 - w / 2.0 - x0) + x0, whole(c.y as f32 - h / 2.0 - y0) + y0);
    Some(lay(pt(x + w / 2.0, y + h / 2.0), w, h))
}
/// The same for one that says its own place, in a flat box of `up`.
pub(crate) fn laid(d: &Doc, id: Id, up: &Frame, r: Rect) -> Frame {
    if !is_tilted(d, id) && up.lens == Pt::default() {
        return Frame::new(r, up.m * own_matrix(d, id, r.w, r.h).about(pt(r.center().0, r.center().1)));
    }
    let c = pt(r.center().0, r.center().1);
    Sheet::of(up).times(&Sheet::moved(c.x, c.y)).times(&own_space(d, id, r.w, r.h).sheet()).times(&Sheet::moved(-c.x, -c.y)).frame(r)
}
