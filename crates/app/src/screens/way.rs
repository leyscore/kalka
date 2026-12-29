// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The way of an arrow a hand has shaped: held to a side of a screen, pulled through places, straight or curved. One
//! nobody touched takes the way of `route`. In units of the canvas.
use super::route::{Pt, Route, route};
use kalka_notes::about::{Arrow, Shape, Side, Spot};
use kalka_ui::Rect;

/// The part of a long page people look at, as in `route`.
const HEAD: f32 = 800.0;
/// How far an arrow leaves a screen before it turns, and how far it stays from those it goes around.
const STUB: f32 = 48.0;
const AWAY: f32 = 48.0;
/// What a way costs beside its length: a turn, one right at a place it was pulled to, going back on itself, a screen
/// crossed, and an end moved off the middle of its side.
const TURN: f32 = 80.0;
const TURN_THERE: f32 = 30.0;
const BACK: f32 = 5000.0;
const CROSSED: f32 = 700.0;
const MOVED: f32 = 20.0;
/// An end that follows the hand along its side stops before the corner.
const CORNER: f32 = 12.0;
/// How far from its screen a part pushed towards it stops.
const LEAST: f32 = 12.0;
/// Corners this near to one line are on it.
const LEVEL: f32 = 0.6;
/// With more screens than this around it, it no longer looks for a way between them.
const MANY: usize = 60;

#[derive(Clone, PartialEq, Debug)]
pub struct Way {
    /// Corners to round, or a curve already drawn point by point.
    pub points: Vec<Pt>,
    pub curved: bool,
    /// The part where its label sits, by its first point; `None` for the middle of the way.
    pub part: Option<usize>,
    /// Every corner of it was put there by hand.
    pub drawn: bool,
    /// The sides it leaves and reaches.
    #[cfg(test)]
    sides: (Side, Side),
}

pub fn out_of(s: Side) -> Pt {
    match s {
        Side::Top => (0.0, -1.0),
        Side::Right => (1.0, 0.0),
        Side::Bottom => (0.0, 1.0),
        Side::Left => (-1.0, 0.0),
    }
}
pub fn place(r: &Rect, s: Spot) -> Pt {
    match s.side {
        Side::Top => (r.x + r.w * s.along, r.y),
        Side::Bottom => (r.x + r.w * s.along, r.bottom()),
        Side::Left => (r.x, r.y + r.h * s.along),
        Side::Right => (r.right(), r.y + r.h * s.along),
    }
}
/// The middle of a side; on the sides of a long page, of the part people look at.
pub fn usual(r: &Rect, side: Side, lane: f32) -> Pt {
    let along = match side {
        Side::Top | Side::Bottom => lane,
        _ => lane * r.h.min(HEAD) / r.h.max(1.0),
    };
    place(r, Spot { side, along })
}
/// The side nearest to a point.
pub fn nearest(r: &Rect, p: Pt) -> Spot {
    let far = [(p.1 - r.y).abs(), (p.0 - r.right()).abs(), (p.1 - r.bottom()).abs(), (p.0 - r.x).abs()];
    let side = Side::ALL[(0..4).min_by(|a, b| far[*a].total_cmp(&far[*b])).unwrap_or(0)];
    let along = match side {
        Side::Top | Side::Bottom => (p.0 - r.x) / r.w.max(1.0),
        _ => (p.1 - r.y) / r.h.max(1.0),
    };
    Spot { side, along: along.clamp(0.0, 1.0) }
}
/// Where on a box a way is that leaves it by `p` for `next`.
pub fn spot(r: &Rect, p: Pt, next: Pt) -> Spot {
    let side = side_toward(p, next);
    let along = match side {
        Side::Top | Side::Bottom => (p.0 - r.x) / r.w.max(1.0),
        _ => (p.1 - r.y) / r.h.max(1.0),
    };
    Spot { side, along: along.clamp(0.0, 1.0) }
}
/// The side a way that starts with these two points leaves by.
fn side_toward(a: Pt, b: Pt) -> Side {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    if dx.abs() >= dy.abs() { if dx > 0.0 { Side::Right } else { Side::Left } } else if dy > 0.0 { Side::Bottom } else { Side::Top }
}
/// From where the places of an arrow are counted: they follow its screens, and stay when a page gets longer.
pub fn origin(a: &Rect, b: &Rect) -> Pt {
    ((a.x + b.x) / 2.0, (a.y + b.y) / 2.0)
}
pub fn length(a: Pt, b: Pt) -> f32 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

/// The way of an arrow between two screens. `through` are its places on the canvas, and `step` how long the parts of
/// a curve are.
pub fn way(arrow: &Arrow, a: &Rect, b: &Rect, through: &[Pt], all: &[Rect], lane: f32, step: f32) -> Way {
    if arrow.shape == Shape::Straight {
        let points = straight(arrow, a, b, through, lane);
        return Way {
            #[cfg(test)]
            sides: (nearest(a, points[0]).side, nearest(b, points[points.len() - 1]).side),
            points,
            curved: false,
            part: None,
            drawn: false,
        };
    }
    if let Some(points) = drawn(arrow, a, b, through) {
        let part = arrow.label_on.filter(|i| i + 1 < points.len()).unwrap_or_else(|| longest(&points));
        return Way {
            #[cfg(test)]
            sides: (side_toward(points[0], points[1]), side_toward(points[points.len() - 1], points[points.len() - 2])),
            points,
            curved: false,
            part: Some(part),
            drawn: true,
        };
    }
    let touched = arrow.start.is_some() || arrow.end.is_some() || !through.is_empty();
    let Route { points, part } = if touched { elbow(arrow, a, b, through, all, lane) } else { route(a, b, all, lane) };
    let n = points.len();
    let sides = (side_toward(points[0], points[1]), side_toward(points[n - 1], points[n - 2]));
    if arrow.shape == Shape::Elbow {
        return Way {
            points,
            curved: false,
            part: Some(part),
            drawn: false,
            #[cfg(test)]
            sides,
        };
    }
    let bent = match through {
        [by] => {
            // The way it had before it was pulled there, from the same ends.
            let (first, last) = (points[0], points[n - 1]);
            let same = |r: &Route| length(r.points[0], first) < LEVEL && r.points.last().is_some_and(|p| length(*p, last) < LEVEL);
            let was = Some(route(a, b, all, lane)).filter(same).unwrap_or_else(|| elbow(arrow, a, b, &[], all, lane)).points;
            let m = was.len();
            (same(&Route { points: was.clone(), part: 0 }) && m <= 4).then(|| bend(&was, (side_toward(was[0], was[1]), side_toward(was[m - 1], was[m - 2])), *by, step))
        }
        _ => None,
    };
    Way {
        points: bent.unwrap_or_else(|| curve(&points, sides, through, step)),
        curved: true,
        part: None,
        drawn: false,
        #[cfg(test)]
        sides,
    }
}

fn longest(points: &[Pt]) -> usize {
    (0..points.len() - 1).max_by(|i, j| length(points[*i], points[i + 1]).total_cmp(&length(points[*j], points[j + 1]))).unwrap_or(0)
}
/// Whether a part goes up or down, as the side it starts from says, then one part after the other.
fn is_upright(start: Side, part: usize) -> bool {
    matches!(start, Side::Top | Side::Bottom) == (part % 2 == 0)
}
/// The way whose every part a hand can push aside: both ends held, and at its places the corners in between. When its
/// screens move, the parts next to them follow. `None` when the places are only some it goes by.
fn drawn(arrow: &Arrow, a: &Rect, b: &Rect, through: &[Pt]) -> Option<Vec<Pt>> {
    let (start, end) = (arrow.start?, arrow.end?);
    let last = through.len();
    if arrow.shape != Shape::Elbow || last == 0 || is_upright(start.side, last) != is_upright(end.side, 0) {
        return None;
    }
    let mut points = vec![place(a, start)];
    points.extend(through);
    points.push(place(b, end));
    // Across a part, both its ends are at the same place.
    let across = |p: Pt, part: usize| if is_upright(start.side, part) { p.0 } else { p.1 };
    let in_line = |points: &[Pt], part: usize| (across(points[part], part) - across(points[part + 1], part)).abs() < LEVEL;
    if (1..last).any(|i| !in_line(&points, i)) || last == 1 && !(in_line(&points, 0) && in_line(&points, 1)) {
        return None;
    }
    let mut level = |from: usize, to: usize, part: usize| {
        let p = points[from];
        if is_upright(start.side, part) { points[to].0 = p.0 } else { points[to].1 = p.1 }
    };
    (1..last).for_each(|i| level(i, i + 1, i));
    level(0, 1, 0);
    level(last + 1, last, last);
    let leaves = |from: Pt, to: Pt, side: Side| (to.0 - from.0) * out_of(side).0 + (to.1 - from.1) * out_of(side).1 > 0.0;
    (leaves(points[0], points[1], start.side) && leaves(points[last + 1], points[last], end.side)).then_some(points)
}
/// The corners of a way once one of its parts is pushed aside to `to`, across it: the ends stay, the parts beside it get
/// longer or shorter. A part that touches a screen leaves a short one there. Also which part the pushed one now is.
pub fn pushed(points: &[Pt], part: usize, to: f32) -> (Vec<Pt>, usize) {
    let mut out = points.to_vec();
    let mut part = part;
    let (p, q) = (out[part], out[part + 1]);
    let upright = (p.0 - q.0).abs() < (p.1 - q.1).abs();
    let across = |p: Pt| if upright { p.0 } else { p.1 };
    if (to - across(p)).abs() < 0.01 {
        return (out, part);
    }
    let long = length(p, q);
    let on = |from: Pt, to: Pt| {
        let by = STUB.min(long / 3.0) / long.max(0.01);
        (from.0 + (to.0 - from.0) * by, from.1 + (to.1 - from.1) * by)
    };
    if part + 2 == out.len() {
        out.splice(part + 1..part + 1, [on(q, p); 2]);
    }
    if part == 0 {
        out.splice(1..1, [on(p, q); 2]);
        part = 2
    }
    // Next to a screen it stops before going into it.
    let mut to = to;
    for (end, near) in [(0, 1), (out.len() - 1, out.len() - 2)] {
        if near == part || near == part + 1 {
            let (end, near) = (across(out[end]), across(out[near]));
            let least = LEAST.min((near - end).abs());
            to = if near > end { to.max(end + least) } else { to.min(end - least) }
        }
    }
    for i in [part, part + 1] {
        if upright { out[i].0 = to } else { out[i].1 = to }
    }
    (out, part)
}
/// Without the corners that no longer turn, and where `part` then is.
pub fn plain(points: &[Pt], mut part: usize) -> (Vec<Pt>, usize) {
    let mut out = points.to_vec();
    let mut i = 1;
    while i + 2 < out.len() {
        if length(out[i], out[i + 1]) < LEVEL {
            // The parts on both sides of it become one.
            out.drain(i..i + 2);
            part = if part > i { part - 2 } else { part.min(i - 1) };
            i = i.saturating_sub(1).max(1)
        } else {
            i += 1
        }
    }
    (out, part)
}

fn straight(arrow: &Arrow, a: &Rect, b: &Rect, through: &[Pt], lane: f32) -> Vec<Pt> {
    let middle = |r: &Rect| (r.x + r.w / 2.0, r.y + r.h.min(HEAD) / 2.0);
    let (mut from, mut to) = (middle(a), middle(b));
    // Two screens that lead to each other have their arrows side by side.
    let long = length(from, to).max(1.0);
    let by = (lane - 0.5) * 120.0;
    let off = (-(to.1 - from.1).abs() / long * by, (to.0 - from.0).abs() / long * by);
    (from, to) = ((from.0 + off.0, from.1 + off.1), (to.0 + off.0, to.1 + off.1));
    let held = (arrow.start.map(|s| place(a, s)), arrow.end.map(|s| place(b, s)));
    let first = held.0.unwrap_or_else(|| edge(a, from, through.first().copied().or(held.1).unwrap_or(to)));
    let last = held.1.unwrap_or_else(|| edge(b, to, through.last().copied().or(held.0).unwrap_or(from)));
    let mut out = vec![first];
    out.extend(through);
    out.push(last);
    out
}
/// Where the line from a point of a box to another goes out of it.
fn edge(r: &Rect, from: Pt, to: Pt) -> Pt {
    let part = |from: f32, to: f32, low: f32, high: f32| {
        let by = to - from;
        if by > 0.001 { (high - from) / by } else if by < -0.001 { (low - from) / by } else { f32::MAX }
    };
    let k = part(from.0, to.0, r.x, r.right()).min(part(from.1, to.1, r.y, r.bottom())).clamp(0.0, 1.0);
    (from.0 + (to.0 - from.0) * k, from.1 + (to.1 - from.1) * k)
}

/// A way being walked, right angles only.
#[derive(Clone)]
struct Walk {
    points: Vec<Pt>,
    toward: Side,
    cost: f32,
    /// It stands at a place it was pulled to.
    there: bool,
}
impl Walk {
    fn go(mut self, to: Pt, near: &[Rect]) -> Walk {
        let last = self.points.len() - 1;
        let from = self.points[last];
        let long = length(from, to);
        if long < 0.01 {
            return self;
        }
        let toward = side_toward(from, to);
        let (was, now) = (out_of(self.toward), out_of(toward));
        let same = was.0 * now.0 + was.1 * now.1;
        let crossed = near.iter().filter(|r| crosses(from, to, r)).count();
        self.cost += long + crossed as f32 * CROSSED;
        if same < -0.5 {
            self.cost += BACK
        } else if same < 0.5 {
            self.cost += TURN + if self.there { TURN_THERE } else { 0.0 }
        }
        if same > 0.5 && last > 0 { self.points[last] = to } else { self.points.push(to) }
        self.toward = toward;
        self.there = false;
        self
    }
    /// To a point, by either of the two right angles, the way it goes on being kept for each.
    fn angles(self, to: Pt, near: &[Rect]) -> [Walk; 2] {
        let at = self.points[self.points.len() - 1];
        [self.clone().go((to.0, at.1), near).go(to, near), self.go((at.0, to.1), near).go(to, near)]
    }
}
/// Along an edge is not over it.
fn crosses(a: Pt, b: Pt, r: &Rect) -> bool {
    a.0.max(b.0) > r.x + 1.0 && a.0.min(b.0) < r.right() - 1.0 && a.1.max(b.1) > r.y + 1.0 && a.1.min(b.1) < r.bottom() - 1.0
}

/// Where an end can be: where it is held, else the middle of each side, and on a side in front of `aim`, right there.
fn ends(r: &Rect, held: Option<Spot>, aim: Option<Pt>, lane: f32) -> Vec<(Pt, Side, f32)> {
    if let Some(s) = held {
        return vec![(place(r, s), s.side, 0.0)];
    }
    let mut out: Vec<(Pt, Side, f32)> = Side::ALL.iter().map(|s| (usual(r, *s, lane), *s, 0.0)).collect();
    if let Some(p) = aim {
        if p.0 > r.x + CORNER && p.0 < r.right() - CORNER {
            out.extend([((p.0, r.y), Side::Top, MOVED), ((p.0, r.bottom()), Side::Bottom, MOVED)])
        }
        if p.1 > r.y + CORNER && p.1 < r.bottom() - CORNER {
            out.extend([((r.x, p.1), Side::Left, MOVED), ((r.right(), p.1), Side::Right, MOVED)])
        }
    }
    out
}
fn elbow(arrow: &Arrow, a: &Rect, b: &Rect, through: &[Pt], all: &[Rect], lane: f32) -> Route {
    let mut room = Rect::between((a.x.min(b.x), a.y.min(b.y)), (a.right().max(b.right()), a.bottom().max(b.bottom())));
    for p in through {
        room = Rect::between((room.x.min(p.0), room.y.min(p.1)), (room.right().max(p.0), room.bottom().max(p.1)))
    }
    let near: Vec<Rect> = all.iter().copied().filter(|r| r.x < room.right() && r.right() > room.x && r.y < room.bottom() && r.bottom() > room.y).collect();
    let near = if near.len() > MANY { &[*a, *b][..] } else { &near };
    let aim = |p: Option<&Pt>, r: &Rect, held: Option<Spot>| p.copied().or(held.map(|s| place(r, s)));
    let starts = ends(a, arrow.start, aim(through.first(), b, arrow.end), lane);
    let stops = ends(b, arrow.end, aim(through.last(), a, arrow.start), lane);
    // Past all that stands around it.
    let round = near.iter().fold(room, |v, r| Rect::between((v.x.min(r.x), v.y.min(r.y)), (v.right().max(r.right()), v.bottom().max(r.bottom()))));
    let mut best: Option<Walk> = None;
    let mut offer = |w: Walk| {
        if best.as_ref().is_none_or(|b| w.cost < b.cost - 0.01) {
            best = Some(w)
        }
    };
    for (p, side, more) in &starts {
        for (q, into, more_too) in &stops {
            // Out of a screen before any turn, but not past what it goes to.
            let stub = |from: Pt, side: Side, to: Pt, part: f32| {
                let o = out_of(side);
                let ahead = ((to.0 - from.0) * o.0 + (to.1 - from.1) * o.1) * part;
                let by = if ahead > 0.0 { STUB.min(ahead) } else { STUB };
                (from.0 + o.0 * by, from.1 + o.1 * by)
            };
            let part = if through.is_empty() { 0.5 } else { 1.0 };
            let s = stub(*p, *side, *through.first().unwrap_or(q), part);
            let e = stub(*q, *into, *through.last().unwrap_or(p), part);
            let walk = Walk { points: vec![*p], toward: *side, cost: more + more_too, there: false }.go(s, near);
            if through.is_empty() {
                for x in [s.0, e.0, (s.0 + e.0) / 2.0, round.x - AWAY, round.right() + AWAY] {
                    offer(walk.clone().go((x, s.1), near).go((x, e.1), near).go(e, near).go(*q, near))
                }
                for y in [s.1, e.1, (s.1 + e.1) / 2.0, round.y - AWAY, round.bottom() + AWAY] {
                    offer(walk.clone().go((s.0, y), near).go((e.0, y), near).go(e, near).go(*q, near))
                }
                continue;
            }
            // The best walk so far for each way it can be heading.
            let mut walks = vec![walk];
            for (i, to) in through.iter().chain([&e]).enumerate() {
                let mut next: Vec<Walk> = vec![];
                for mut w in walks.into_iter().flat_map(|w| w.angles(*to, near)) {
                    w.there = i < through.len();
                    match next.iter_mut().find(|n| n.toward == w.toward) {
                        Some(n) if n.cost <= w.cost => {}
                        Some(n) => *n = w,
                        None => next.push(w),
                    }
                }
                walks = next
            }
            walks.into_iter().for_each(|w| offer(w.go(*q, near)))
        }
    }
    let mut points = best.map(|w| w.points).unwrap_or_default();
    if points.len() < 2 {
        points = vec![starts[0].0, stops[0].0]
    }
    let part = longest(&points);
    Route { points, part }
}

/// A curve pulled to one place: the point of it nearest to there goes there, and the rest follows softly.
fn bend(knots: &[Pt], sides: (Side, Side), by: Pt, step: f32) -> Vec<Pt> {
    let [p, c, d, q] = handles(knots, sides);
    let mix = |a: Pt, b: Pt, t: f32| (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
    // Cut in two at `t`, each half as it was.
    let cut = |t: f32| {
        let (a, m, z) = (mix(p, c, t), mix(c, d, t), mix(d, q, t));
        let (e, f) = (mix(a, m, t), mix(m, z, t));
        (a, e, mix(e, f, t), f, z)
    };
    let far = |t: f32| length(cut(t).2, by);
    let t = (4..=60).map(|i| i as f32 / 64.0).min_by(|t, u| far(*t).total_cmp(&far(*u))).unwrap_or(0.5);
    let t = (-16..=16).map(|i| t + i as f32 / 1024.0).min_by(|t, u| far(*t).total_cmp(&far(*u))).unwrap_or(t);
    let (a, e, m, f, z) = cut(t);
    let off = (by.0 - m.0, by.1 - m.1);
    let moved = |p: Pt| (p.0 + off.0, p.1 + off.1);
    let mut points = vec![p];
    cubic(&mut points, [p, a, moved(e), by], step);
    cubic(&mut points, [by, moved(f), z, q], step);
    points
}
/// The curve between two ends with nothing in between.
fn handles(knots: &[Pt], sides: (Side, Side)) -> [Pt; 4] {
    let n = knots.len();
    let (p, q) = (knots[0], knots[n - 1]);
    let chord = length(p, q);
    let pull = |leg: f32| match n {
        2 => chord / 3.0,
        3 => leg * 0.6,
        _ => (leg * 4.0 / 3.0).max(chord * 0.3),
    };
    let out = |at: Pt, side: Side, by: f32| (at.0 + out_of(side).0 * by, at.1 + out_of(side).1 * by);
    [p, out(p, sides.0, pull(length(knots[0], knots[1]))), out(q, sides.1, pull(length(knots[n - 2], knots[n - 1]))), q]
}
/// Adds the points of a part of a curve after the first.
fn cubic(points: &mut Vec<Pt>, [a, c, d, b]: [Pt; 4], step: f32) {
    let long = length(a, c) + length(c, d) + length(d, b);
    let parts = (long / step.max(0.01)).clamp(8.0, 72.0) as usize;
    points.extend((1..=parts).map(|k| {
        let t = k as f32 / parts as f32;
        let u = 1.0 - t;
        let mix = |a: f32, c: f32, d: f32, b: f32| u * u * u * a + 3.0 * u * u * t * c + 3.0 * u * t * t * d + t * t * t * b;
        (mix(a.0, c.0, d.0, b.0), mix(a.1, c.1, d.1, b.1))
    }))
}
/// A soft line that leaves and arrives square to the screens, by the places in between.
fn curve(knots: &[Pt], sides: (Side, Side), through: &[Pt], step: f32) -> Vec<Pt> {
    let n = knots.len();
    let (p, q) = (knots[0], knots[n - 1]);
    let out = |at: Pt, side: Side, by: f32| {
        let o = out_of(side);
        (at.0 + o.0 * by, at.1 + o.1 * by)
    };
    if through.is_empty() && n > 4 {
        // Around something: it keeps to the way of the right angles, whose corners it cuts wide.
        let half = |i: usize| ((knots[i].0 + knots[i + 1].0) / 2.0, (knots[i].1 + knots[i + 1].1) / 2.0);
        let mut points = vec![p];
        for i in 1..n - 1 {
            let (a, b) = (points[points.len() - 1], if i + 2 == n { q } else { half(i) });
            let parts = ((length(a, knots[i]) + length(knots[i], b)) / step.max(0.01)).clamp(8.0, 48.0) as usize;
            points.extend((1..=parts).map(|k| {
                let t = k as f32 / parts as f32;
                let mix = |a: f32, c: f32, b: f32| (1.0 - t).powi(2) * a + 2.0 * t * (1.0 - t) * c + t * t * b;
                (mix(a.0, knots[i].0, b.0), mix(a.1, knots[i].1, b.1))
            }))
        }
        return points;
    }
    let mut points = vec![p];
    if through.is_empty() {
        cubic(&mut points, handles(knots, sides), step);
        return points;
    }
    let mut all = vec![p];
    all.extend(through);
    all.push(q);
    // At a place in between it heads as from the one before to the one after.
    let heading = |i: usize| {
        let (b, a) = (all[i - 1], all[i + 1]);
        let long = length(b, a).max(0.01);
        ((a.0 - b.0) / long, (a.1 - b.1) / long)
    };
    for i in 0..all.len() - 1 {
        let (a, b) = (all[i], all[i + 1]);
        let chord = length(a, b);
        let c = if i == 0 { out(a, sides.0, chord * 0.4) } else {
            let h = heading(i);
            (a.0 + h.0 * chord / 3.0, a.1 + h.1 * chord / 3.0)
        };
        let d = if i + 2 == all.len() { out(b, sides.1, chord * 0.4) } else {
            let h = heading(i + 1);
            (b.0 - h.0 * chord / 3.0, b.1 - h.1 * chord / 3.0)
        };
        cubic(&mut points, [a, c, d, b], step)
    }
    points
}

/// How far along a line of points the point nearest to `p` is, and how far `p` is from it.
pub fn along(points: &[Pt], p: Pt) -> (f32, f32) {
    let (mut best, mut before) = ((0.0, f32::MAX), 0.0);
    for w in points.windows(2) {
        let (a, b) = (w[0], w[1]);
        let long = length(a, b);
        let t = if long < 0.001 { 0.0 } else { (((p.0 - a.0) * (b.0 - a.0) + (p.1 - a.1) * (b.1 - a.1)) / (long * long)).clamp(0.0, 1.0) };
        let far = length(p, (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t));
        if far < best.1 {
            best = (before + long * t, far)
        }
        before += long
    }
    best
}
pub fn total(points: &[Pt]) -> f32 {
    points.windows(2).map(|w| length(w[0], w[1])).sum()
}
/// The line without this much of its end.
pub fn shorter(points: &[Pt], by: f32) -> Vec<Pt> {
    let mut left = (total(points) - by).max(0.0);
    let end = at(points, left);
    let mut out: Vec<Pt> = points.first().copied().into_iter().collect();
    for w in points.windows(2) {
        left -= length(w[0], w[1]);
        if left <= 0.0 {
            break;
        }
        out.push(w[1])
    }
    out.push(end);
    out
}
/// The point this far along.
pub fn at(points: &[Pt], mut far: f32) -> Pt {
    for w in points.windows(2) {
        let long = length(w[0], w[1]);
        if far <= long && long > 0.0 {
            let t = (far / long).max(0.0);
            return (w[0].0 + (w[1].0 - w[0].0) * t, w[0].1 + (w[1].1 - w[0].1) * t);
        }
        far -= long
    }
    points.last().copied().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(x: f32, y: f32) -> Rect {
        Rect::new(x, y, 400.0, 300.0)
    }
    fn go(arrow: &Arrow, a: &Rect, b: &Rect, through: &[Pt]) -> Way {
        way(arrow, a, b, through, &[*a, *b], 0.5, 10.0)
    }
    fn right_angles(w: &Way) -> bool {
        w.points.windows(2).all(|w| (w[0].0 - w[1].0).abs() < 0.01 || (w[0].1 - w[1].1).abs() < 0.01)
    }

    #[test]
    fn pulled_above_it_leaves_by_the_top() {
        // As in a row of phones whose arrow went under them.
        let (a, b) = (screen(0.0, 0.0), screen(1000.0, 0.0));
        let e = Arrow::default();
        assert_eq!(go(&e, &a, &b, &[(700.0, 420.0)]).points, [(200.0, 300.0), (200.0, 420.0), (1200.0, 420.0), (1200.0, 300.0)]);
        let up = go(&e, &a, &b, &[(700.0, -120.0)]);
        assert_eq!((up.points, up.sides), (vec![(200.0, 0.0), (200.0, -120.0), (1200.0, -120.0), (1200.0, 0.0)], (Side::Top, Side::Top)));
        // Between the two, the whole of it moves and stays straight.
        assert_eq!(go(&e, &a, &b, &[(700.0, 60.0)]).points, [(400.0, 60.0), (1000.0, 60.0)])
    }

    #[test]
    fn an_end_is_held_to_its_side() {
        let (a, b) = (screen(0.0, 0.0), screen(1000.0, 0.0));
        for start in Side::ALL {
            for end in Side::ALL {
                let held = Arrow { start: Some(Spot { side: start, along: 0.25 }), end: Some(Spot { side: end, along: 0.5 }), ..Arrow::default() };
                let w = go(&held, &a, &b, &[]);
                assert_eq!((w.points[0], *w.points.last().unwrap(), w.sides), (place(&a, held.start.unwrap()), place(&b, held.end.unwrap()), (start, end)));
                assert!(right_angles(&w), "{w:?}");
                assert!(w.points.windows(2).all(|p| !crosses(p[0], p[1], &a) && !crosses(p[0], p[1], &b)), "{start:?} {end:?} {w:?}")
            }
        }
    }

    #[test]
    fn it_goes_by_every_place_it_was_pulled_to() {
        let (a, b) = (screen(0.0, 0.0), screen(1000.0, 600.0));
        let by = [(600.0, -100.0), (500.0, 450.0), (800.0, 1100.0)];
        for shape in [Shape::Elbow, Shape::Straight, Shape::Curve] {
            let w = go(&Arrow { shape, ..Arrow::default() }, &a, &b, &by);
            assert!(by.iter().all(|p| along(&w.points, *p).1 < 0.01), "{shape:?} {w:?}");
            assert!(shape != Shape::Elbow || right_angles(&w))
        }
    }

    #[test]
    fn a_way_drawn_by_hand_follows_its_screens() {
        let (a, b) = (screen(0.0, 0.0), screen(1000.0, 600.0));
        let held = |side| Some(Spot { side, along: 0.5 });
        let e = Arrow { start: held(Side::Right), end: held(Side::Left), ..Arrow::default() };
        let by = [(700.0, 150.0), (700.0, 750.0)];
        let w = go(&e, &a, &b, &by);
        assert_eq!((w.drawn, &w.points[..]), (true, &[(400.0, 150.0), by[0], by[1], (1000.0, 750.0)][..]));
        // One goes down: its part goes with it. One goes past the corners: the arrow finds a way again.
        assert_eq!(go(&e, &a, &screen(1000.0, 800.0), &by).points, [(400.0, 150.0), (700.0, 150.0), (700.0, 950.0), (1000.0, 950.0)]);
        assert!(!go(&e, &a, &screen(500.0, 600.0), &by).drawn);
        // Pushed into its screen a part stops before it, and pushed in line with the next, they are one.
        let (p, i) = pushed(&w.points, 1, 0.0);
        assert_eq!((i, p[1].0), (1, 400.0 + LEAST));
        let (p, i) = pushed(&w.points, 0, 750.0);
        assert_eq!((i, plain(&p, i)), (2, (vec![(400.0, 150.0), (448.0, 150.0), (448.0, 750.0), (1000.0, 750.0)], 2)))
    }

    #[test]
    fn a_straight_one_goes_from_edge_to_edge() {
        let (a, b) = (screen(0.0, 0.0), screen(1000.0, 0.0));
        let line = Arrow { shape: Shape::Straight, ..Arrow::default() };
        assert_eq!(go(&line, &a, &b, &[]).points, [(400.0, 150.0), (1000.0, 150.0)]);
        // One over the other: nowhere to go, and nothing breaks.
        for shape in [Shape::Elbow, Shape::Straight, Shape::Curve] {
            for by in [&[][..], &[(200.0, 150.0)][..]] {
                let w = go(&Arrow { shape, ..Arrow::default() }, &a, &a, by);
                assert!(w.points.len() > 1 && w.points.iter().all(|p| p.0.is_finite() && p.1.is_finite()))
            }
        }
    }
}
