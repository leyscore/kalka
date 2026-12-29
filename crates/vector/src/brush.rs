// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Brushes: a stroke drawn as shapes stretched along its path, or as copies of one scattered on it.
use crate::{Loop, Matrix, Path, Pen, Pt, Rail, Swell, corners, fit, rails};
use std::f64::consts::{PI, TAU};

/// The ready-made brushes: those that stretch, then those that scatter.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Tip {
    Calligraphy,
    Ink,
    Ribbon,
    Strands,
    Dots,
    Stars,
    Leaves,
    Confetti,
}
impl Tip {
    pub const ALL: [Tip; 8] = [Tip::Calligraphy, Tip::Ink, Tip::Ribbon, Tip::Strands, Tip::Dots, Tip::Stars, Tip::Leaves, Tip::Confetti];
    pub fn scatters(self) -> bool {
        matches!(self, Tip::Dots | Tip::Stars | Tip::Leaves | Tip::Confetti)
    }
    /// What a file calls it.
    pub fn id(self) -> &'static str {
        match self {
            Tip::Calligraphy => "calligraphy",
            Tip::Ink => "ink",
            Tip::Ribbon => "ribbon",
            Tip::Strands => "strands",
            Tip::Dots => "dots",
            Tip::Stars => "stars",
            Tip::Leaves => "leaves",
            Tip::Confetti => "confetti",
        }
    }
    /// The one a file says; the first of its kind for one that is not known.
    pub fn of(id: &str, scatters: bool) -> Tip {
        Tip::ALL.into_iter().find(|t| t.id() == id && t.scatters() == scatters).unwrap_or(if scatters { Tip::Dots } else { Tip::Calligraphy })
    }
}

/// A brush with its settings. `gap` and `wiggle` are counted in widths of the stroke, the jitters go from 0
/// to 1, `rotation` is in degrees. One `seed` always gives the same copies.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Brush {
    pub tip: Tip,
    /// From one copy to the next.
    pub gap: f64,
    /// How far off the path copies may go.
    pub wiggle: f64,
    pub size_jitter: f64,
    pub angle_jitter: f64,
    pub rotation: f64,
    /// A shape that stretches goes from the end of the path to its start.
    pub reverse: bool,
    pub seed: u32,
}
impl Brush {
    /// One as it starts.
    pub fn new(tip: Tip) -> Brush {
        let lively = if tip == Tip::Confetti { (0.6, 0.4, 1.0) } else { (0.0, 0.0, 0.0) };
        Brush { tip, gap: if tip.scatters() { 1.5 } else { 0.0 }, wiggle: lively.0, size_jitter: lively.1, angle_jitter: lively.2, rotation: 0.0, reverse: false, seed: 1 }
    }
}

/// Copies along one path, at most.
const MOST: usize = 5000;
/// Places where a stretched shape is bent.
const STEPS: usize = 160;

/// How far a stretched shape reaches at `u`, from 0 to 1 along the path: its edge on the left and the one
/// on the right, for a stroke one wide.
type Band = Box<dyn Fn(f64) -> (f64, f64)>;
fn bands(tip: Tip) -> Vec<(f64, f64, Band)> {
    // Rises from nothing at both ends.
    let ends = |u: f64, head: f64, tail: f64| (u / head).min((1.0 - u) / tail).clamp(0.0, 1.0).sqrt();
    let arch = |u: f64, k: f64| (PI * u).sin().max(0.0).powf(k);
    match tip {
        // A wet stroke whose edges swell and pull back unevenly.
        Tip::Ink => vec![(0.0, 1.0, Box::new(move |u| {
            let w = 0.5 * ends(u, 0.05, 0.14);
            (-w * (0.78 + 0.22 * (TAU * (3.3 * u + 0.1)).sin()), w * (0.82 + 0.18 * (TAU * (5.1 * u + 0.4)).sin()))
        }))],
        // A flat ribbon that twists three times.
        Tip::Ribbon => vec![(0.0, 1.0, Box::new(|u| {
            let w = 0.06 + 0.44 * (PI * (3.0 * u + 0.5)).sin().abs();
            (-w, w)
        }))],
        // Thin strands side by side, each starting and ending a little apart.
        Tip::Strands => (0..5)
            .map(|i| {
                let (mid, thick) = (f64::from(i) * 0.2 - 0.4, 0.05 + 0.02 * f64::from(i * 7 % 3));
                let (from, to) = (0.02 * f64::from(i * 3 % 5), 1.0 - 0.025 * f64::from(i * 2 % 5));
                let band: Band = Box::new(move |u| {
                    let w = thick * ends((u - from) / (to - from), 0.08, 0.08);
                    (mid - w, mid + w)
                });
                (from, to, band)
            })
            .collect(),
        // A broad nib: full in the middle, thin at both ends, fuller on one side.
        _ => vec![(0.0, 1.0, Box::new(move |u| (-0.5 * arch(u, 0.45), 0.5 * arch(u, 0.9) * (0.65 + 0.35 * u))))],
    }
}
/// What is scattered: about the origin, one wide.
fn copy(tip: Tip) -> Path {
    let middle = |p: Path| p.through(&Matrix::moved(-0.5, -0.5));
    match tip {
        Tip::Stars => middle(Path::one(Loop::polygon(&corners(1.0, 1.0, 5, Some(0.42))))),
        // Two arcs that meet in points, one side a little fuller.
        Tip::Leaves => Path::read("M-.5 0C-.2 -.3 .2 -.3 .5 0C.2 .21 -.2 .21 -.5 0Z"),
        Tip::Confetti => Path::read("M-.5 -.22L.5 -.22L.5 .22L-.5 .22Z"),
        _ => middle(Path::ellipse(1.0, 1.0)),
    }
}

/// Numbers from 0 to 1 in a row that a seed decides: Mulberry32, which Tommy Ettinger gave to the public
/// domain.
struct Chance(u32);
impl Chance {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = (self.0 ^ self.0 >> 15).wrapping_mul(self.0 | 1);
        t ^= t.wrapping_add((t ^ t >> 7).wrapping_mul(t | 61));
        f64::from(t ^ t >> 14) / 4_294_967_296.0
    }
    /// From -1 to 1.
    fn either(&mut self) -> f64 {
        self.next() * 2.0 - 1.0
    }
}

/// What a stroke drawn with a brush covers. Its widths make it broader and narrower on the way.
pub fn brushed(p: &Path, b: &Brush, w: &Swell, pen: Pen) -> Path {
    let mut out = Path::default();
    for r in rails(p) {
        if b.tip.scatters() { scatter(&r, b, w, pen, &mut out) } else { stretch(&r, b, w, pen, &mut out) }
    }
    out
}
fn broad(r: &Rail, w: &Swell, pen: Pen, far: f64) -> f64 {
    let (left, right) = w.at(far / r.long());
    (left + right) * pen.width
}
fn stretch(r: &Rail, b: &Brush, w: &Swell, pen: Pen, out: &mut Path) {
    for (from, to, band) in bands(b.tip) {
        let at = |i: usize| {
            let u = from + (to - from) * i as f64 / STEPS as f64;
            let far = r.long() * if b.reverse { 1.0 - u } else { u };
            let ((at, way), wide, (left, right)) = (r.at(far), broad(r, w, pen, far), band(u));
            // Turned around, its left is the path's right.
            let side = way.side() * if b.reverse { -wide } else { wide };
            (at + side * left, at + side * right)
        };
        let (left, right): (Vec<Pt>, Vec<Pt>) = (0..=STEPS).map(at).unzip();
        let mut segs = fit(&right, 0.04);
        let back: Vec<_> = fit(&left, 0.04).iter().rev().map(crate::Seg::back).collect();
        let (Some(a), Some(z), Some(b), Some(y)) = (segs.first(), segs.last(), back.first(), back.last()) else { continue };
        let (over, home) = (crate::Seg::line(z.d, b.a), crate::Seg::line(y.d, a.a));
        segs.extend(std::iter::once(over).chain(back).chain([home]).filter(|s| !s.is_dot()));
        out.turned(Loop { segs, closed: true })
    }
}
fn scatter(r: &Rail, b: &Brush, w: &Swell, pen: Pen, out: &mut Path) {
    let one = copy(b.tip);
    let mut chance = Chance(b.seed);
    let gap = b.gap.max(0.1);
    let mut far = gap * broad(r, w, pen, 0.0).max(1e-3) / 2.0;
    for _ in 0..MOST {
        if far > r.long() {
            break;
        }
        let ((at, way), wide) = (r.at(far), broad(r, w, pen, far));
        let size = wide * (1.0 + b.size_jitter * chance.either() * 0.6).max(0.05);
        let turn = way.y.atan2(way.x).to_degrees() + b.rotation + b.angle_jitter * chance.either() * 180.0;
        let at = at + way.side() * (b.wiggle * wide * chance.either());
        out.add(one.through(&(Matrix::moved(at.x, at.y) * Matrix::turn(turn) * Matrix::scale(size, size))));
        // A stroke that thins to nothing would have no end of copies.
        far += gap * wide.max(pen.width * 0.02).max(1e-3)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pt;

    #[test]
    fn a_stretched_brush_goes_along_the_path_and_back() {
        let line = Path::read("M0 0L200 0");
        let pen = Pen { width: 20.0, ..Pen::default() };
        for t in Tip::ALL.into_iter().filter(|t| !t.scatters()) {
            let p = brushed(&line, &Brush::new(t), &Swell::default(), pen);
            let b = p.bounds().unwrap();
            assert!(b.min.x > -0.5 && b.max.x < 200.5 && b.size().x > 180.0 && b.min.y >= -10.6 && b.max.y <= 10.6, "{t:?} {b:?}");
            assert!(p.segs().count() < 200, "{t:?} {}", p.segs().count())
        }
        // The nib is fuller on the right, going there: on the left once turned around.
        let area = |b: Brush, y: f64| (0..100).filter(|i| brushed(&line, &b, &Swell::default(), pen).holds(pt(f64::from(*i) * 2.0, y))).count();
        let nib = Brush::new(Tip::Calligraphy);
        let there = (area(nib, -7.0), area(nib, 7.0));
        let back = Brush { reverse: true, ..nib };
        assert!(there.0 > there.1 && (area(back, 7.0), area(back, -7.0)) == there)
    }
    #[test]
    fn copies_stand_a_gap_apart_and_a_seed_repeats() {
        let line = Path::read("M0 0L100 0");
        let pen = Pen { width: 10.0, ..Pen::default() };
        let dots = brushed(&line, &Brush::new(Tip::Dots), &Swell::default(), pen);
        assert_eq!(dots.loops.len(), 7);
        assert!(dots.holds(pt(7.5, 4.0)) && !dots.holds(pt(15.0, 0.0)) && dots.holds(pt(22.5, 0.0)));
        let c = Brush::new(Tip::Confetti);
        let make = |b: &Brush| brushed(&line, b, &Swell::default(), pen);
        assert_eq!(make(&c), make(&c));
        assert!(make(&c) != make(&Brush { seed: 2, ..c }));
        // Nothing never ends.
        let thin = Swell::new(&[crate::Width { at: 0.0, left: 0.0, right: 0.0 }]);
        assert!(brushed(&line, &c, &thin, pen).loops.len() <= MOST);
        assert!((Chance(1).next() - 0.627_073_940_588_161_3).abs() < 1e-12)
    }
}
