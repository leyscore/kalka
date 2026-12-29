// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The distances between two boxes, as they show with Alt held.
use kalka_gfx::Rect;

/// A distance along one axis.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Gap {
    pub across: bool,
    pub from: f32,
    pub to: f32,
    /// Where it is on the other axis.
    pub cross: f32,
}

/// Around the inner one when one holds the other, else between them on each axis where they are apart.
pub fn distances(a: Rect, b: Rect) -> Vec<Gap> {
    let holds = |o: &Rect, r: &Rect| o.x <= r.x && o.y <= r.y && o.right() >= r.right() && o.bottom() >= r.bottom();
    let within = holds(&b, &a);
    if !within && holds(&a, &b) {
        return distances(b, a);
    }
    let side = |r: &Rect, across: bool| if across { (r.x, r.right()) } else { (r.y, r.bottom()) };
    let mut out = vec![];
    for across in [true, false] {
        let ((a0, a1), (b0, b1)) = (side(&a, across), side(&b, across));
        let ((c0, c1), (d0, d1)) = (side(&a, !across), side(&b, !across));
        let mut add = |from: f32, to: f32, cross: f32| {
            if to > from {
                out.push(Gap { across, from, to, cross })
            }
        };
        if within {
            let cross = (c0 + c1) / 2.0;
            add(b0, a0, cross);
            add(a1, b1, cross);
            continue;
        }
        // In the middle of what both share, else where the two lines of a corner join in an L.
        let cross = if c1 < d0 {
            if across { d0 } else { c1 }
        } else if d1 < c0 {
            if across { d1 } else { c0 }
        } else {
            (c0.max(d0) + c1.min(d1)) / 2.0
        };
        add(a1, b0, cross);
        add(b1, a0, cross)
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(a: Rect, b: Rect) -> Vec<(bool, f32, f32)> {
        distances(a, b).iter().map(|g| (g.across, g.to - g.from, g.cross)).collect()
    }
    #[test]
    fn inside_beside_and_at_a_corner() {
        let out = Rect::new(0.0, 0.0, 100.0, 100.0);
        assert_eq!(seen(Rect::new(10.0, 20.0, 40.0, 40.0), out), [(true, 10.0, 40.0), (true, 50.0, 40.0), (false, 20.0, 30.0), (false, 40.0, 30.0)]);
        assert_eq!(seen(out, Rect::new(130.0, 50.0, 10.0, 100.0)), [(true, 30.0, 75.0)]);
        assert_eq!(seen(out, Rect::new(130.0, 120.0, 10.0, 10.0)), [(true, 30.0, 120.0), (false, 20.0, 100.0)]);
        assert_eq!(seen(out, Rect::new(50.0, 50.0, 100.0, 100.0)), [])
    }
}
