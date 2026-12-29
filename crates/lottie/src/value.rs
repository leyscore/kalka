// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Values that change over time: a number, a point, a color or a path, all lists of numbers.
use kalka_vector::{Loop, Seg, pt};
use serde_json::Value as Json;

/// One moment of it, and how it goes to the next.
#[derive(Clone, Debug, Default)]
struct Key {
    at: f64,
    v: Vec<f64>,
    /// Where the way to the next ends, when that is not where the next begins.
    end: Option<Vec<f64>>,
    /// The two handles of its curve, for all its numbers or for each.
    out: Vec<(f64, f64)>,
    into: Vec<(f64, f64)>,
    hold: bool,
    /// Handles of the way itself, for a place that goes along a curve.
    bend: Option<([f64; 2], [f64; 2])>,
}
#[derive(Clone, Debug, Default)]
pub struct Anim {
    keys: Vec<Key>,
    /// Goes on after its last key: from the start, or back and forth.
    again: Option<bool>,
}

pub fn num(j: &Json) -> Option<f64> {
    // Some files say yes and no.
    let v = j.as_f64().or_else(|| j.as_bool().map(f64::from));
    v.or_else(|| j.as_array()?.first()?.as_f64()).filter(|v| v.is_finite())
}
fn nums(j: &Json) -> Vec<f64> {
    match j {
        Json::Array(a) => match a.first() {
            // The path of a key is alone in a list.
            Some(Json::Object(_)) => path_nums(&a[0]),
            _ => a.iter().map(|v| num(v).unwrap_or(0.0)).collect(),
        },
        Json::Object(_) => path_nums(j),
        _ => num(j).into_iter().collect(),
    }
}
/// A path as numbers: whether it is closed, then six for each of its points, its two handles first told from it.
fn path_nums(j: &Json) -> Vec<f64> {
    let list = |n: &str| j[n].as_array().map_or(&[][..], |a| a);
    let (v, i, o) = (list("v"), list("i"), list("o"));
    let mut out = vec![f64::from(j["c"].as_bool().unwrap_or(false) || j["c"].as_f64() == Some(1.0))];
    for (n, p) in v.iter().enumerate() {
        for l in [Some(p), i.get(n), o.get(n)] {
            for k in 0..2 {
                out.push(l.and_then(|l| l[k].as_f64()).unwrap_or(0.0))
            }
        }
    }
    out
}
/// The path some numbers say.
pub fn shape(v: &[f64]) -> Loop {
    let closed = v.first().is_some_and(|c| *c > 0.5);
    let all: Vec<&[f64]> = v.get(1..).unwrap_or(&[]).chunks_exact(6).collect();
    let mut out = Loop { segs: vec![], closed };
    let ways = if closed { all.len() } else { all.len().saturating_sub(1) };
    for n in 0..ways {
        let (p, q) = (all[n], all[(n + 1) % all.len()]);
        let (a, d) = (pt(p[0], p[1]), pt(q[0], q[1]));
        let straight = p[4] == 0.0 && p[5] == 0.0 && q[2] == 0.0 && q[3] == 0.0;
        out.segs.push(if straight { Seg::line(a, d) } else { Seg::curve(a, a + pt(p[4], p[5]), d + pt(q[2], q[3]), d) })
    }
    out
}

fn handles(j: &Json) -> Vec<(f64, f64)> {
    let list = |v: &Json| match v {
        Json::Array(a) => a.iter().map(|v| num(v).unwrap_or(0.0)).collect(),
        v => num(v).into_iter().collect::<Vec<_>>(),
    };
    list(&j["x"]).into_iter().zip(list(&j["y"])).collect()
}
/// How far along a curve through 0 and 1 is, with these handles, at a moment.
pub fn eased(o: (f64, f64), i: (f64, f64), t: f64) -> f64 {
    let at = |a: f64, b: f64, s: f64| ((1.0 - 3.0 * b + 3.0 * a) * s + (3.0 * b - 6.0 * a)) * s * s + 3.0 * a * s;
    let (ox, ix) = (o.0.clamp(0.0, 1.0), i.0.clamp(0.0, 1.0));
    if (ox - o.1).abs() < 1e-9 && (ix - i.1).abs() < 1e-9 {
        return t;
    }
    let (mut a, mut b) = (0.0, 1.0);
    for _ in 0..24 {
        let m = (a + b) / 2.0;
        if at(ox, ix, m) < t { a = m } else { b = m }
    }
    at(o.1, i.1, (a + b) / 2.0)
}

impl Anim {
    pub fn read(j: &Json) -> Anim {
        // The value itself, without the object around it.
        let k = if j.is_object() && j.get("k").is_some() { &j["k"] } else { j };
        let moves = k.as_array().filter(|a| a.first().is_some_and(|f| f.get("t").is_some()));
        let Some(all) = moves else {
            let v = nums(k);
            return Anim { keys: if v.is_empty() { vec![] } else { vec![Key { v, ..Key::default() }] }, again: None };
        };
        let mut keys: Vec<Key> = vec![];
        for k in all {
            let two = |n: &str| k[n].as_array().map(|a| [a.first().and_then(num).unwrap_or(0.0), a.get(1).and_then(num).unwrap_or(0.0)]);
            let bend = two("to").zip(two("ti")).filter(|(a, b)| a.iter().chain(b).any(|v| *v != 0.0));
            let mut new = Key { at: num(&k["t"]).unwrap_or(0.0), v: nums(&k["s"]), end: k.get("e").map(nums).filter(|v| !v.is_empty()), out: handles(&k["o"]), into: handles(&k["i"]), hold: num(&k["h"]) == Some(1.0), bend };
            // The last of an old file only says when: the one before says where.
            if new.v.is_empty() {
                let Some(v) = keys.last().and_then(|l| l.end.clone().or_else(|| Some(l.v.clone()))) else { continue };
                new.v = v
            }
            keys.push(new)
        }
        keys.sort_by(|a, b| a.at.total_cmp(&b.at));
        // The one expression that is everywhere, and no more than a word.
        let bare = |s: &str| s.split("$bm_rt = ").last().unwrap_or("").replace(['"', ' ', ';', '\n'], "'");
        let again = j["x"].as_str().map(bare).and_then(|x| match x.trim_matches('\'') {
            "loopOut('cycle')" | "loopOut()" | "loopOut('cycle',0)" => Some(false),
            "loopOut('pingpong')" | "loopOut('pingpong',0)" => Some(true),
            _ => None,
        });
        Anim { keys, again }
    }
    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }
    pub fn at(&self, t: f64) -> Vec<f64> {
        let t = match (self.again, &self.keys[..]) {
            (Some(back), [first, .., last]) if t > last.at && last.at > first.at => {
                let long = last.at - first.at;
                let (n, rest) = ((t - first.at).div_euclid(long), (t - first.at).rem_euclid(long));
                first.at + if back && n % 2.0 == 1.0 { long - rest } else { rest }
            }
            _ => t,
        };
        let n = self.keys.partition_point(|k| k.at <= t);
        let Some(k) = self.keys.get(n.saturating_sub(1)) else { return vec![] };
        let Some(next) = self.keys.get(n).filter(|_| n > 0 && !k.hold) else { return k.v.clone() };
        let p = (t - k.at) / (next.at - k.at).max(1e-9);
        let to = k.end.as_ref().unwrap_or(&next.v);
        let of = |i: usize| {
            let pick = |l: &[(f64, f64)]| l.get(i).or(l.first()).copied();
            match (pick(&k.out), pick(&k.into)) {
                (Some(o), Some(i)) => eased(o, i, p),
                _ => p,
            }
        };
        if let (Some((o, i)), [x0, y0, ..], [x1, y1, ..]) = (k.bend, &k.v[..], &to[..]) {
            let (a, d) = (pt(*x0, *y0), pt(*x1, *y1));
            let s = Seg::curve(a, a + pt(o[0], o[1]), d + pt(i[0], i[1]), d);
            let at = along(&s, of(0));
            return vec![at.0, at.1];
        }
        let one = if k.out.len() > 1 { None } else { Some(of(0)) };
        k.v.iter().enumerate().map(|(i, a)| to.get(i).map_or(*a, |b| a + (b - a) * one.unwrap_or_else(|| of(i)))).collect()
    }
    pub fn one(&self, t: f64, or: f64) -> f64 {
        self.at(t).first().copied().unwrap_or(or)
    }
    pub fn two(&self, t: f64, or: f64) -> (f64, f64) {
        let v = self.at(t);
        let x = v.first().copied().unwrap_or(or);
        (x, v.get(1).copied().unwrap_or(if v.len() == 1 { x } else { or }))
    }
}
/// The point of a curve after a part of its length, at an even speed; before and past it, straight on.
fn along(s: &Seg, part: f64) -> (f64, f64) {
    const STEPS: usize = 40;
    let long: Vec<f64> = (0..=STEPS)
        .scan((0.0, s.a), |(l, was), i| {
            let p = s.at(i as f64 / STEPS as f64);
            *l += was.dist(p);
            *was = p;
            Some(*l)
        })
        .collect();
    let want = part * long[STEPS];
    if !(0.0..=1.0).contains(&part) {
        let (end, way) = if part < 0.0 { (s.a, s.heading(0.0).unit() * want) } else { (s.d, s.heading(1.0).unit() * (want - long[STEPS])) };
        return (end.x + way.x, end.y + way.y);
    }
    let n = long.partition_point(|l| *l < want).clamp(1, STEPS);
    let t = (n - 1) as f64 + (want - long[n - 1]) / (long[n] - long[n - 1]).max(1e-12);
    let p = s.at(t / STEPS as f64);
    (p.x, p.y)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn values_follow_their_keys() {
        let a = Anim::read(&json!({"a": 1, "k": [{"t": 10, "s": [0, 100], "o": {"x": [0.5], "y": [0]}, "i": {"x": [0.5], "y": [1]}}, {"t": 20, "s": [100, 0], "h": 1}, {"t": 30, "s": [7, 7]}]}));
        assert_eq!((a.at(0.0), a.at(29.0), a.at(99.0)), (vec![0.0, 100.0], vec![100.0, 0.0], vec![7.0, 7.0]));
        let mid = a.at(15.0);
        assert!((mid[0] - 50.0).abs() < 0.01 && a.at(12.0)[0] < 10.0, "{mid:?}");
        // The old way to write them.
        let old = Anim::read(&json!([{"t": 0, "s": [0], "e": [10]}, {"t": 10}]));
        assert_eq!((old.one(5.0, 0.0), old.one(12.0, 0.0)), (5.0, 10.0));
        let round = |x: &str| Anim::read(&json!({"k": [{"t": 0, "s": [0]}, {"t": 10, "s": [10]}], "x": x})).one(13.0, 0.0).round();
        assert_eq!((round("var $bm_rt;\n$bm_rt = loopOut('cycle');"), round("loopOut(\"pingpong\")"), round("wiggle(1, 2)")), (3.0, 7.0, 10.0));
        assert_eq!((Anim::read(&json!({"k": 4})).two(0.0, 1.0), Anim::read(&json!(null)).one(0.0, 3.0)), ((4.0, 4.0), 3.0))
    }
    #[test]
    fn a_place_goes_along_a_curve_at_an_even_speed() {
        let a = Anim::read(&json!([{"t": 0, "s": [0, 0], "to": [0, 55.2], "ti": [-55.2, 0]}, {"t": 10, "s": [100, 100]}]));
        let v = a.at(5.0);
        assert!((v[0] - 29.3).abs() < 0.5 && (v[1] - 70.7).abs() < 0.5, "{v:?}")
    }
    #[test]
    fn a_path_is_read() {
        let a = Anim::read(&json!({"k": {"c": true, "v": [[0, 0], [10, 0], [10, 10]], "i": [[0, 0], [0, 0], [0, 0]], "o": [[0, 0], [0, 5], [0, 0]]}}));
        let l = shape(&a.at(0.0));
        assert!(l.closed && l.segs.len() == 3 && l.segs[0].line && !l.segs[1].line);
        assert!(shape(&[]).segs.is_empty())
    }
}
