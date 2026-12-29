// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Corners made round by a radius each, the way design apps draw them.
use kalka_vector::{Loop, Pt, Seg};

/// Sides one after the other, the corner where side `i` starts rounded by `radius(i)`.
pub fn rounded(mut segs: Vec<Seg>, closed: bool, radius: impl Fn(usize) -> f64) -> Loop {
    let mut curves = vec![];
    let whole = segs.clone();
    for i in 0..segs.len() {
        if !closed && i + 1 == whole.len() {
            break;
        }
        // The corner at the end of this side.
        let j = (i + 1) % whole.len();
        if let Some((cut, curve, from)) = round(&whole[i], &whole[j], radius(j)) {
            segs[i] = Seg::line(segs[i].a, cut);
            segs[j] = Seg::line(from, segs[j].d);
            curves.push((i, curve))
        }
    }
    let mut all = vec![];
    for (i, s) in segs.into_iter().enumerate() {
        if s.a.dist(s.d) > 1e-6 {
            all.push(s)
        }
        all.extend(curves.iter().filter(|c| c.0 == i).map(|c| c.1))
    }
    Loop { segs: all, closed }
}
/// A corner between two straight sides made round: where the first side ends, the curve, where the second begins.
fn round(a: &Seg, b: &Seg, radius: f64) -> Option<(Pt, Seg, Pt)> {
    // Its handles go no way round.
    let straight = |s: &Seg| s.a.dist(s.b) + s.b.dist(s.c) + s.c.dist(s.d) - s.a.dist(s.d) < 1e-6;
    if radius <= 0.0 || !straight(a) || !straight(b) {
        return None;
    }
    let corner = a.d;
    let (back, on) = ((a.a - corner).unit(), (b.d - corner).unit());
    let half = back.dot(on).clamp(-1.0, 1.0).acos() / 2.0;
    if !(1e-3..std::f64::consts::FRAC_PI_2 - 1e-3).contains(&half) {
        return None;
    }
    // Two corners share a side.
    let far = (radius / half.tan()).min(a.a.dist(corner) / 2.0).min(b.d.dist(corner) / 2.0);
    let pull = far - 4.0 / 3.0 * ((std::f64::consts::PI - 2.0 * half) / 4.0).tan() * far * half.tan();
    let (from, to) = (corner + back * far, corner + on * far);
    Some((from, Seg::curve(from, corner + back * pull, corner + on * pull, to), to))
}
