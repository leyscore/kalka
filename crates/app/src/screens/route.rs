// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The way an arrow takes from one screen to another: right angles only, through the space between the
//! screens and not over them. In units of the canvas.
use kalka_ui::Rect;

pub type Pt = (f32, f32);
#[derive(Clone, PartialEq, Debug)]
pub struct Route {
    pub points: Vec<Pt>,
    /// The part its label sits on, by the place of its first point.
    pub part: usize,
}

/// Arrows from side to side stay in the part of a long page people look at.
const HEAD: f32 = 800.0;
/// How far from the screens it goes around.
const AWAY: f32 = 80.0;

/// A box along the way an arrow leaves by, and across it.
#[derive(Clone, Copy)]
struct Span {
    a: f32,
    b: f32,
    low: f32,
    high: f32,
}
fn span(down: bool, r: &Rect) -> Span {
    if down { Span { a: r.y, b: r.bottom(), low: r.x, high: r.right() } } else { Span { a: r.x, b: r.right(), low: r.y, high: r.bottom() } }
}
fn pt(down: bool, along: f32, across: f32) -> Pt {
    if down { (across, along) } else { (along, across) }
}
/// A place on a side, a part of the way along it.
fn on_side(down: bool, low: f32, high: f32, part: f32) -> f32 {
    let long = high - low;
    low + part * if down { long } else { long.min(HEAD) }
}
/// Below zero when they are over or beside each other there.
fn gap(down: bool, a: &Rect, b: &Rect) -> f32 {
    let (a, b) = (span(down, a), span(down, b));
    (b.a - a.b).max(a.a - b.b)
}

/// Across the space between the two: straight when they face each other enough, else with one step.
fn across(down: bool, from: &Rect, to: &Rect, lane: f32) -> Option<Route> {
    if gap(down, from, to) < 0.0 {
        return None;
    }
    let (f, t) = (span(down, from), span(down, to));
    let (start, end) = if t.a >= f.b { (f.b, t.a) } else { (f.a, t.b) };
    let (low, high) = (f.low.max(t.low), f.high.min(t.high));
    if high - low >= (f.high - f.low).min(t.high - t.low) / 2.0 {
        let at = on_side(down, low, high, lane);
        return Some(Route { points: vec![pt(down, start, at), pt(down, end, at)], part: 0 });
    }
    let (out, into) = (on_side(down, f.low, f.high, lane), on_side(down, t.low, t.high, lane));
    let step = start + (end - start) * lane;
    Some(Route { points: vec![pt(down, start, out), pt(down, step, out), pt(down, step, into), pt(down, end, into)], part: 2 })
}
/// Out by the same side of both, past all that stands between.
fn around(down: bool, before: bool, from: &Rect, to: &Rect, all: &[Rect], lane: f32) -> Route {
    let (f, t) = (span(down, from), span(down, to));
    let (out, into) = (on_side(down, f.low, f.high, lane), on_side(down, t.low, t.high, lane));
    let (a, b) = (f.a.min(t.a), f.b.max(t.b));
    let passed = all.iter().map(|r| span(down, r)).filter(|s| s.a < b && s.b > a && s.low < out.max(into) && s.high > out.min(into));
    let away = AWAY * 2.0 * lane;
    let at = if before { passed.fold(a, |v, s| v.min(s.a)) - away } else { passed.fold(b, |v, s| v.max(s.b)) + away };
    let side = |s: Span| if before { s.a } else { s.b };
    Route { points: vec![pt(down, side(f), out), pt(down, at, out), pt(down, at, into), pt(down, side(t), into)], part: 1 }
}
/// How many times it goes over a screen; along an edge is not over it.
fn over(r: &Route, all: &[Rect]) -> usize {
    let one = |w: &[Pt]| {
        let way = Rect::between((w[0].0.min(w[1].0), w[0].1.min(w[1].1)), (w[0].0.max(w[1].0), w[0].1.max(w[1].1)));
        all.iter().filter(|s| way.right() > s.x + 1.0 && way.x < s.right() - 1.0 && way.bottom() > s.y + 1.0 && way.y < s.bottom() - 1.0).count()
    };
    r.points.windows(2).map(one).sum()
}

/// The way over the fewest screens, the most natural first: across the narrower space, then around.
/// `lane`, from 0 to 1, keeps apart the two arrows of screens that lead to each other.
pub fn route(from: &Rect, to: &Rect, all: &[Rect], lane: f32) -> Route {
    let (beside, over_it) = (gap(false, from, to), gap(true, from, to));
    let first = !(beside >= 0.0 && (over_it < 0.0 || beside < over_it));
    // Under the last row of a map nothing passes; elsewhere people look at the top of screens.
    let (top, foot) = (from.y.min(to.y), from.bottom().max(to.bottom()));
    let last_row = all.iter().any(|s| s.bottom() <= top) && !all.iter().any(|s| s.y >= foot);
    let ways = [
        across(first, from, to, lane),
        across(!first, from, to, lane),
        Some(around(true, !last_row, from, to, all, lane)),
        Some(around(true, last_row, from, to, all, lane)),
        Some(around(false, true, from, to, all, lane)),
        Some(around(false, false, from, to, all, lane)),
    ];
    let mut best: Option<(usize, Route)> = None;
    for r in ways.into_iter().flatten() {
        let n = over(&r, all);
        if best.as_ref().is_none_or(|b| n < b.0) {
            best = Some((n, r))
        }
        if n == 0 {
            break;
        }
    }
    best.expect("one can always go around").1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: f32, y: f32) -> Rect {
        Rect::new(x, y, 400.0, 300.0)
    }

    #[test]
    fn screens_that_face_each_other_have_a_straight_arrow() {
        let (a, b) = (at(0.0, 0.0), at(500.0, 0.0));
        assert_eq!(route(&a, &b, &[a, b], 0.5).points, [(400.0, 150.0), (500.0, 150.0)]);
        assert_eq!(route(&b, &a, &[a, b], 0.5).points, [(500.0, 150.0), (400.0, 150.0)]);
        // On a long page, not halfway down.
        let (a, b) = (Rect::new(0.0, 0.0, 400.0, 5000.0), Rect::new(500.0, 0.0, 400.0, 5000.0));
        assert_eq!(route(&a, &b, &[a, b], 0.5).points[0].1, 400.0)
    }

    #[test]
    fn a_level_below_is_reached_with_one_step() {
        let (a, b) = (at(0.0, 0.0), at(600.0, 500.0));
        let r = route(&a, &b, &[a, b], 0.5);
        assert_eq!(r.points, [(200.0, 300.0), (200.0, 400.0), (800.0, 400.0), (800.0, 500.0)]);
        assert_eq!(r.part, 2)
    }

    #[test]
    fn it_goes_around_what_stands_between() {
        let all = [at(0.0, 0.0), at(500.0, -50.0), at(1000.0, 0.0)];
        let r = route(&all[0], &all[2], &all, 0.5);
        assert_eq!((over(&r, &all), r.points[1].1, r.part), (0, -130.0, 1));
        // On the last row of a map, by below.
        let mut map = all.to_vec();
        map.push(at(500.0, -600.0));
        assert_eq!(route(&map[0], &map[2], &map, 0.5).points[1].1, 380.0);
        // Two screens over each other still have a way.
        let r = route(&all[0], &at(50.0, 50.0), &all, 0.5);
        assert!(r.points.len() == 4)
    }
}
