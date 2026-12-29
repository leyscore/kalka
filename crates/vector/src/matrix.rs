// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use std::ops::{Add, Mul, Neg, Sub};

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Pt {
    pub x: f64,
    pub y: f64,
}
pub fn pt(x: impl Into<f64>, y: impl Into<f64>) -> Pt {
    Pt { x: x.into(), y: y.into() }
}
impl Add for Pt {
    type Output = Pt;
    fn add(self, o: Pt) -> Pt {
        Pt { x: self.x + o.x, y: self.y + o.y }
    }
}
impl Sub for Pt {
    type Output = Pt;
    fn sub(self, o: Pt) -> Pt {
        Pt { x: self.x - o.x, y: self.y - o.y }
    }
}
impl Mul<f64> for Pt {
    type Output = Pt;
    fn mul(self, k: f64) -> Pt {
        Pt { x: self.x * k, y: self.y * k }
    }
}
impl Neg for Pt {
    type Output = Pt;
    fn neg(self) -> Pt {
        self * -1.0
    }
}
impl Pt {
    pub fn dot(self, o: Pt) -> f64 {
        self.x * o.x + self.y * o.y
    }
    /// Positive when `o` is clockwise from here, `y` going down.
    pub fn cross(self, o: Pt) -> f64 {
        self.x * o.y - self.y * o.x
    }
    pub fn len(self) -> f64 {
        self.x.hypot(self.y)
    }
    pub fn dist(self, o: Pt) -> f64 {
        (self - o).len()
    }
    /// Between two points, `t` of the way.
    pub fn mix(self, o: Pt, t: f64) -> Pt {
        self + (o - self) * t
    }
    /// One long, the same way; nothing for no way at all.
    pub fn unit(self) -> Pt {
        let l = self.len();
        if l < 1e-12 { Pt::default() } else { self * (1.0 / l) }
    }
    /// A quarter turn clockwise.
    pub fn side(self) -> Pt {
        Pt { x: -self.y, y: self.x }
    }
}

/// `x' = a x + c y + e`, `y' = b x + d y + f`, as CSS writes it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Matrix {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub e: f64,
    pub f: f64,
}
impl Default for Matrix {
    fn default() -> Matrix {
        Matrix::SAME
    }
}
impl Matrix {
    pub const SAME: Matrix = Matrix { a: 1.0, b: 0.0, c: 0.0, d: 1.0, e: 0.0, f: 0.0 };

    pub fn moved(x: f64, y: f64) -> Matrix {
        Matrix { e: x, f: y, ..Matrix::SAME }
    }
    pub fn scale(x: f64, y: f64) -> Matrix {
        Matrix { a: x, d: y, ..Matrix::SAME }
    }
    /// Clockwise, in degrees.
    pub fn turn(degrees: f64) -> Matrix {
        // Quarter turns are exact.
        let (s, c) = match degrees.rem_euclid(360.0) {
            0.0 => (0.0, 1.0),
            90.0 => (1.0, 0.0),
            180.0 => (0.0, -1.0),
            270.0 => (-1.0, 0.0),
            v => v.to_radians().sin_cos(),
        };
        Matrix { a: c, b: s, c: -s, d: c, e: 0.0, f: 0.0 }
    }
    /// The same, done about a point.
    pub fn about(self, p: Pt) -> Matrix {
        Matrix::moved(p.x, p.y) * self * Matrix::moved(-p.x, -p.y)
    }
    /// The transform an attribute says, as `matrix(1 0 0 1 5 5)` or `translate(5, 5)`.
    pub fn read(v: &str) -> Matrix {
        let mut m = Matrix::SAME;
        for part in v.split_inclusive(')') {
            let Some((what, inner)) = part.trim_start_matches([' ', ',']).strip_suffix(')').and_then(|p| p.split_once('(')) else { continue };
            let n: Vec<f64> = inner.split([' ', ',']).filter(|p| !p.is_empty()).map_while(|p| p.trim_end_matches("px").trim_end_matches("deg").parse().ok()).collect();
            let k = |i: usize| n.get(i).copied();
            m = m * match (what.trim(), &n[..]) {
                ("matrix", &[a, b, c, d, e, f]) => Matrix { a, b, c, d, e, f },
                ("translate", [x, ..]) => Matrix::moved(*x, k(1).unwrap_or(0.0)),
                ("translateX", [x]) => Matrix::moved(*x, 0.0),
                ("translateY", [y]) => Matrix::moved(0.0, *y),
                ("scale", [x, ..]) => Matrix::scale(*x, k(1).unwrap_or(*x)),
                ("rotate", [a]) => Matrix::turn(*a),
                ("rotate", [a, x, y]) => Matrix::turn(*a).about(crate::pt(*x, *y)),
                ("skewX", [a]) => Matrix { c: a.to_radians().tan(), ..Matrix::SAME },
                ("skewY", [a]) => Matrix { b: a.to_radians().tan(), ..Matrix::SAME },
                _ => Matrix::SAME,
            }
        }
        m
    }
    pub fn on(&self, p: Pt) -> Pt {
        Pt { x: self.a * p.x + self.c * p.y + self.e, y: self.b * p.x + self.d * p.y + self.f }
    }
    /// On a way, not a place.
    pub fn bend(&self, p: Pt) -> Pt {
        Pt { x: self.a * p.x + self.c * p.y, y: self.b * p.x + self.d * p.y }
    }
    pub fn det(&self) -> f64 {
        self.a * self.d - self.b * self.c
    }
    /// What takes back what this one does; `None` when it flattens everything.
    pub fn back(&self) -> Option<Matrix> {
        let k = self.det();
        if k.abs() < 1e-12 || !k.is_finite() {
            return None;
        }
        let (a, b, c, d) = (self.d / k, -self.b / k, -self.c / k, self.a / k);
        Some(Matrix { a, b, c, d, e: -(a * self.e + c * self.f), f: -(b * self.e + d * self.f) })
    }
    pub fn is_same(&self) -> bool {
        *self == Matrix::SAME
    }
    /// How far it turns, in degrees.
    pub fn angle(&self) -> f64 {
        self.b.atan2(self.a).to_degrees()
    }
}
/// `a * b` does `b` first.
impl Mul for Matrix {
    type Output = Matrix;
    fn mul(self, o: Matrix) -> Matrix {
        let (p, q, r) = (self.bend(Pt { x: o.a, y: o.b }), self.bend(Pt { x: o.c, y: o.d }), self.on(Pt { x: o.e, y: o.f }));
        Matrix { a: p.x, b: p.y, c: q.x, d: q.y, e: r.x, f: r.y }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_matrix_is_taken_back() {
        let m = Matrix::turn(30.0).about(pt(10.0, 5.0)) * Matrix::scale(2.0, -3.0);
        let p = pt(4.0, 7.0);
        assert!(m.back().unwrap().on(m.on(p)).dist(p) < 1e-9);
        assert_eq!(Matrix::scale(0.0, 1.0).back(), None);
        assert_eq!(Matrix::turn(90.0).about(pt(1.0, 1.0)).on(pt(2.0, 1.0)), pt(1.0, 2.0));
        assert!((Matrix::turn(-40.0).angle() + 40.0).abs() < 1e-9);
    }
}
