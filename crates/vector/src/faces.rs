// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The regions that shapes over each other cut themselves into.
use crate::{Join, Path, Shape, join};

/// One region, in one piece.
#[derive(Clone, Debug)]
pub struct Face {
    pub path: Path,
    /// The shapes over each other there, the lowest first.
    pub of: Vec<usize>,
}

/// A region whose box is smaller than this, in square pixels, is only a crumb of the cutting.
const CRUMB: f64 = 0.5;

/// The regions of shapes told from the lowest up. Each shape in turn cuts the regions found so far in what it
/// covers and what it does not, and adds what it covers alone.
pub fn faces(shapes: &[Shape]) -> Vec<Face> {
    let mut found: Vec<Face> = vec![];
    for (i, shape) in shapes.iter().enumerate() {
        let mut next = vec![];
        let mut keep = |p: Path, of: Vec<usize>| {
            if has_room(&p) {
                next.push(Face { path: p, of })
            }
        };
        let around = shape.path.bounds();
        // What nothing below it covers.
        let mut alone = vec![shape.clone()];
        for f in found {
            if !f.path.bounds().zip(around).is_some_and(|(a, b)| a.meets(&b, 0.0)) {
                keep(f.path, f.of);
                continue;
            }
            let two = [f.path.into(), shape.clone()];
            let (over, rest) = (join(&two, Join::Intersect), join(&two, Join::Subtract));
            keep(rest, f.of.clone());
            keep(over, f.of.into_iter().chain([i]).collect());
            let [below, _] = two;
            alone.push(below)
        }
        keep(join(&alone, Join::Subtract), vec![i]);
        found = next
    }
    found.into_iter().flat_map(|f| f.path.pieces().into_iter().filter(has_room).map(move |path| Face { path, of: f.of.clone() })).collect()
}
fn has_room(p: &Path) -> bool {
    p.bounds().is_some_and(|b| b.size().x * b.size().y >= CRUMB)
}

impl Path {
    /// The separate pieces of what `join` made, each with its holes: an edge has its inside on the right, so
    /// a hole goes the other way around.
    pub fn pieces(self) -> Vec<Path> {
        let (mut whole, holes): (Vec<_>, Vec<_>) = self.loops.into_iter().partition(|l| l.area() > 0.0);
        // The smallest first: a hole is in the smallest piece around it.
        whole.sort_by(|a, b| a.area().total_cmp(&b.area()));
        let mut out: Vec<Path> = whole.into_iter().map(Path::one).collect();
        let solid = out.clone();
        for h in holes {
            let Some(at) = h.segs.first().map(|s| s.at(0.5) - s.heading(0.5).side() * 1e-3) else { continue };
            if let Some(i) = solid.iter().position(|p| p.holds(at)) {
                out[i].loops.push(h)
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Matrix, pt};

    fn square(x: f64, y: f64, side: f64) -> Shape {
        Path::rounded(side, side, [0.0; 4]).through(&Matrix::moved(x, y)).into()
    }
    #[test]
    fn shapes_cut_each_other_in_regions() {
        let all = faces(&[square(0.0, 0.0, 100.0), square(50.0, 50.0, 100.0), square(300.0, 0.0, 10.0)]);
        let of = |x: f64, y: f64| all.iter().filter(|f| f.path.holds(pt(x, y))).map(|f| f.of.clone()).collect::<Vec<_>>();
        assert_eq!((all.len(), of(20.0, 20.0), of(70.0, 70.0), of(120.0, 120.0), of(305.0, 5.0)), (4, vec![vec![0]], vec![vec![0, 1]], vec![vec![1]], vec![vec![2]]));
        // One in the middle leaves a region with a hole; a band across, two pieces.
        let ring = faces(&[square(0.0, 0.0, 100.0), square(30.0, 30.0, 20.0)]);
        assert_eq!(ring.iter().map(|f| (f.of.clone(), f.path.loops.len())).collect::<Vec<_>>(), [(vec![0], 2), (vec![0, 1], 1)]);
        let band: Shape = Path::read("M-10 40L110 40L110 60L-10 60Z").into();
        assert_eq!(faces(&[square(0.0, 0.0, 100.0), band]).len(), 5);
        // The same shape twice is one region.
        assert_eq!(faces(&[square(0.0, 0.0, 9.0), square(0.0, 0.0, 9.0)]).len(), 1)
    }
}
