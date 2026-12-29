// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Few curves through many points: a hand's line made smooth, an outline made simple. The method is
//! Philip J. Schneider's, from Graphics Gems (1990).
use crate::{Loop, Path, Pt, Seg};

/// Curves that pass within `near` of every point.
pub fn fit(points: &[Pt], near: f64) -> Vec<Seg> {
    let mut ps = points.to_vec();
    ps.dedup_by(|a, b| a.dist(*b) <= 1e-6);
    let mut out = vec![];
    if let [a, b, ..] = ps[..] {
        let n = ps.len();
        run(&ps, (b - a).unit(), (ps[n - 2] - ps[n - 1]).unit(), near, &mut out)
    }
    out
}

fn run(ps: &[Pt], from: Pt, to: Pt, near: f64, out: &mut Vec<Seg>) {
    let (a, d) = (ps[0], ps[ps.len() - 1]);
    let third = a.dist(d) / 3.0;
    if ps.len() == 2 {
        return out.push(straight(Seg::curve(a, a + from * third, d + to * third, d)));
    }
    let mut us = vec![0.0];
    for w in ps.windows(2) {
        us.push(us[us.len() - 1] + w[0].dist(w[1]))
    }
    let whole = us[us.len() - 1];
    us.iter_mut().for_each(|u| *u /= whole);
    let mut split = ps.len() / 2;
    for _ in 0..5 {
        let s = best(ps, &us, from, to);
        let mut worst = 0.0;
        for k in 1..ps.len() - 1 {
            let miss = s.at(us[k]).dist(ps[k]);
            if miss > worst {
                (worst, split) = (miss, k)
            }
        }
        if worst <= near {
            return out.push(straight(s));
        }
        if worst > near * 6.0 {
            break;
        }
        for k in 1..ps.len() - 1 {
            us[k] = nearer(&s, ps[k], us[k])
        }
    }
    let mut way = (ps[split - 1] - ps[split + 1]).unit();
    if way.len() == 0.0 {
        way = (ps[split - 1] - ps[split]).unit()
    }
    run(&ps[..=split], from, way, near, out);
    run(&ps[split..], -way, to, near, out)
}

/// The lengths of the handles that miss the points least.
fn best(ps: &[Pt], us: &[f64], from: Pt, to: Pt) -> Seg {
    let (a, d) = (ps[0], ps[ps.len() - 1]);
    let (mut vv, mut vw, mut ww, mut vm, mut wm) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for (p, &t) in ps.iter().zip(us) {
        let u = 1.0 - t;
        let (b, c) = (3.0 * u * u * t, 3.0 * u * t * t);
        let (v, w) = (from * b, to * c);
        let miss = *p - a * (u * u * u + b) - d * (t * t * t + c);
        vv += v.dot(v);
        vw += v.dot(w);
        ww += w.dot(w);
        vm += v.dot(miss);
        wm += w.dot(miss)
    }
    let (det, long) = (vv * ww - vw * vw, a.dist(d));
    let (mut l, mut r) = ((vm * ww - wm * vw) / det, (vv * wm - vw * vm) / det);
    // Few points far apart would let the handles run past each other, in a hook. Those of half a circle are 0.42 of it.
    let most = ps.windows(2).map(|w| w[0].dist(w[1])).sum::<f64>() / 2.0;
    if det.abs() < 1e-12 || l < long * 1e-3 || r < long * 1e-3 || l > most || r > most {
        (l, r) = (long / 3.0, long / 3.0)
    }
    Seg::curve(a, a + from * l, d + to * r, d)
}

/// One step of Newton's towards the place nearest to a point.
fn nearer(s: &Seg, p: Pt, t: f64) -> f64 {
    let u = 1.0 - t;
    let miss = s.at(t) - p;
    let v = (s.b - s.a) * (3.0 * u * u) + (s.c - s.b) * (6.0 * u * t) + (s.d - s.c) * (3.0 * t * t);
    let w = (s.c - s.b * 2.0 + s.a) * (6.0 * u) + (s.d - s.c * 2.0 + s.b) * (6.0 * t);
    let k = v.dot(v) + miss.dot(w);
    if k.abs() < 1e-12 { t } else { (t - miss.dot(v) / k).clamp(0.0, 1.0) }
}

/// A curve that is a line in all but name becomes one.
fn straight(s: Seg) -> Seg {
    let v = s.d - s.a;
    let way = v.unit();
    let off = way.cross(s.b - s.a).abs().max(way.cross(s.c - s.a).abs());
    let ahead = v.dot(s.b - s.a) >= 0.0 && v.dot(s.d - s.c) >= 0.0;
    if v.len() > 1e-9 && off < 1e-3 && ahead { Seg::line(s.a, s.d) } else { s }
}

/// The same outline with fewer points, never further than `near` from where it was. Corners stay.
pub fn simplify(p: &Path, near: f64) -> Path {
    let is_corner = |s: &Seg, next: &Seg| s.heading(1.0).dot(next.heading(0.0)) < 0.9;
    let one = |l: &Loop| {
        let n = l.segs.len();
        // A closed one begins at a corner, if it has one.
        let start = (0..n).find(|i| l.closed && is_corner(&l.segs[(i + n - 1) % n], &l.segs[*i])).unwrap_or(0);
        let (mut segs, mut held) = (vec![], vec![]);
        for k in 0..n {
            let s = &l.segs[(start + k) % n];
            if held.is_empty() {
                held.push(s.a)
            }
            let steps = if s.line { 1 } else { 12 };
            held.extend((1..=steps).map(|i| s.at(i as f64 / steps as f64)));
            if k + 1 == n || is_corner(s, &l.segs[(start + k + 1) % n]) {
                segs.extend(fit(&held, near));
                held.clear()
            }
        }
        Loop { segs, closed: l.closed }
    };
    Path { loops: p.loops.iter().map(one).filter(|l| !l.segs.is_empty()).collect() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pt;

    #[test]
    fn a_line_drawn_by_hand_becomes_a_few_curves() {
        let points: Vec<Pt> = (0..=100).map(|i| pt(i as f64 * 2.0, (i as f64 / 15.0).sin() * 40.0)).collect();
        let made = fit(&points, 1.0);
        assert!(made.len() <= 6 && made[0].a == points[0]);
        assert!(points.iter().all(|p| made.iter().any(|s| s.nearest(*p).1 <= 1.01)));
        assert_eq!(simplify(&Path::read("M0 0L10 0L20 0L30 0L30 30L0 30Z"), 0.5).segs().count(), 4);
        assert!(fit(&[pt(1.0, 1.0); 5], 1.0).is_empty())
    }
    #[test]
    fn a_quick_line_has_no_hook() {
        let points = [pt(0.0, 50.0), pt(50.0, 0.0), pt(110.0, 80.0), pt(200.0, 50.0)];
        let made = fit(&points, 1.0);
        let on = |s: &Seg| (0..20).all(|i| s.heading(i as f64 / 20.0).x >= 0.0);
        assert!(made.iter().all(on), "{}", Path { loops: vec![Loop { segs: made, closed: false }] }.write())
    }
}
