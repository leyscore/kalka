// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The shapes of a layer: paths, what changes them, and what they are painted with.
use crate::value::{Anim, num, shape};
use crate::{Move, Out, css_color};
use kalka_vector::{Loop, Matrix, Path, Seg, pt};
use serde_json::Value as Json;
use std::fmt::Write;

#[derive(Clone, Debug)]
pub enum Item {
    Group(Vec<Item>, Box<Move>),
    /// And whether it is closed, in old files that say it beside.
    Path(Anim, Option<bool>),
    Rect { at: Anim, size: Anim, round: Anim, back: bool },
    Ellipse { at: Anim, size: Anim, back: bool },
    Star { at: Anim, points: Anim, turn: Anim, outer: Anim, inner: Option<Anim>, round: [Anim; 2], back: bool },
    Paint(Box<Paint>),
    Trim { from: Anim, to: Anim, shift: Anim, one_after_other: bool },
    Round(Anim),
    Repeat { count: Anim, shift: Anim, by: Box<Move> },
}
#[derive(Clone, Debug)]
pub struct Paint {
    ink: Ink,
    opacity: Anim,
    /// A line, and not the inside.
    line: Option<Line>,
    odd: bool,
}
#[derive(Clone, Debug)]
enum Ink {
    Color(Anim),
    Ramp { stops: Anim, count: usize, from: Anim, to: Anim, round: bool, toward: Anim, turn: Anim },
}
#[derive(Clone, Debug)]
struct Line {
    width: Anim,
    cap: &'static str,
    join: &'static str,
    miter: f64,
    /// Lengths of the dashes and of the gaps, and where they begin.
    dashes: Vec<Anim>,
    shift: Option<Anim>,
}

/// How deep groups go at most.
const DEEP: usize = 40;
/// The most copies of a shape.
const COPIES: f64 = 200.0;

pub fn read(list: &Json, deep: usize) -> Vec<Item> {
    let all = list.as_array().map_or(&[][..], |a| a);
    all.iter().filter(|j| j["hd"] != true && deep < DEEP).filter_map(|j| one(j, deep)).collect()
}
fn one(j: &Json, deep: usize) -> Option<Item> {
    let a = |n: &str| Anim::read(&j[n]);
    let back = num(&j["d"]) == Some(3.0);
    Some(match j["ty"].as_str()? {
        "gr" => {
            let by = j["it"].as_array()?.iter().find(|i| i["ty"] == "tr").map(Move::read).unwrap_or_default();
            Item::Group(read(&j["it"], deep + 1), Box::new(by))
        }
        "sh" => Item::Path(a("ks"), j["closed"].as_bool()),
        "rc" => Item::Rect { at: a("p"), size: a("s"), round: a("r"), back },
        "el" => Item::Ellipse { at: a("p"), size: a("s"), back },
        "sr" => Item::Star { at: a("p"), points: a("pt"), turn: a("r"), outer: a("or"), inner: (num(&j["sy"]) != Some(2.0)).then(|| a("ir")), round: [a("os"), a("is")], back },
        kind @ ("fl" | "st" | "gf" | "gs") => {
            let ink = if kind.starts_with('g') {
                Ink::Ramp { stops: Anim::read(&j["g"]["k"]), count: num(&j["g"]["p"]).unwrap_or(0.0).clamp(0.0, 256.0) as usize, from: a("s"), to: a("e"), round: num(&j["t"]) == Some(2.0), toward: a("h"), turn: a("a") }
            } else {
                Ink::Color(a("c"))
            };
            let line = (kind == "st" || kind == "gs").then(|| {
                let dash = |n: &'static str| j["d"].as_array().into_iter().flatten().filter(move |d| if n == "o" { d["n"] == "o" } else { d["n"] != "o" }).map(|d| Anim::read(&d["v"]));
                Line {
                    width: a("w"),
                    cap: ["butt", "round", "square"][num(&j["lc"]).map_or(1, |v| v.clamp(1.0, 3.0) as usize - 1)],
                    join: ["miter", "round", "bevel"][num(&j["lj"]).map_or(1, |v| v.clamp(1.0, 3.0) as usize - 1)],
                    miter: num(&j["ml"]).unwrap_or(4.0).max(1.0),
                    dashes: dash("d").collect(),
                    shift: dash("o").next(),
                }
            });
            Item::Paint(Box::new(Paint { ink, opacity: a("o"), line, odd: line_rule(j) }))
        }
        "tm" => Item::Trim { from: a("s"), to: a("e"), shift: a("o"), one_after_other: num(&j["m"]) == Some(2.0) },
        "rd" => Item::Round(a("r")),
        "rp" => Item::Repeat { count: a("c"), shift: a("o"), by: Box::new(Move::read(&j["tr"])) },
        _ => return None,
    })
}
fn line_rule(j: &Json) -> bool {
    num(&j["r"]) == Some(2.0) && matches!(j["ty"].as_str(), Some("fl" | "gf"))
}

/// The path of these numbers.
pub fn closed_as(v: &[f64], closed: Option<bool>) -> Loop {
    match (v, closed) {
        ([_, rest @ ..], Some(c)) => shape(&[&[f64::from(u8::from(c))], rest].concat()),
        _ => shape(v),
    }
}
/// Every path in these, as a letter is drawn.
pub fn outline(items: &[Item]) -> Path {
    let mut out = Path::default();
    for i in items {
        match i {
            Item::Path(a, closed) => out.add(Path::one(closed_as(&a.at(0.0), *closed))),
            Item::Group(all, by) => out.add(outline(all).through(&by.at(0.0))),
            _ => {}
        }
    }
    out
}

/// A path on its way to be painted.
struct Drawn {
    path: Path,
    /// The paints that are for it, and what changes it, by their places.
    paints: Vec<usize>,
    changes: Vec<usize>,
}
struct Style<'a> {
    paint: &'a Paint,
    by: Matrix,
    opacity: f64,
}
enum Change<'a> {
    Trim { from: f64, to: f64, one_after_other: bool },
    Round(f64),
    Repeat { count: f64, shift: f64, by: &'a Move, at: Matrix },
}
#[derive(Default)]
struct Pass<'a> {
    styles: Vec<Style<'a>>,
    changes: Vec<Change<'a>>,
    drawn: Vec<Drawn>,
}

/// Writes them, `by` being where the layer is.
pub fn write(items: &[Item], t: f64, by: Matrix, opacity: f64, out: &mut Out) {
    let mut pass = Pass::default();
    pass.walk(items, t, Matrix::SAME, 1.0, &mut vec![], &mut vec![]);
    for i in (0..pass.changes.len()).rev() {
        change(&mut pass.drawn, i, &pass.changes[i], t)
    }
    for (i, s) in pass.styles.iter().enumerate() {
        let mut path = Path::default();
        let Some(back) = s.by.back() else { continue };
        for d in pass.drawn.iter().rev().filter(|d| d.paints.contains(&i)) {
            path.add(d.path.through(&back))
        }
        if !path.is_empty() {
            s.write(&path, t, by * s.by, opacity, out)
        }
    }
}

impl<'a> Pass<'a> {
    /// From the last to the first: a paint, or what changes a path, is for all that come before it, in the groups
    /// before it too. The last paint is under the others.
    fn walk(&mut self, items: &'a [Item], t: f64, by: Matrix, opacity: f64, paints: &mut Vec<usize>, changes: &mut Vec<usize>) {
        let had = (paints.len(), changes.len());
        for i in items.iter().rev() {
            let path = match i {
                Item::Group(all, m) => {
                    self.walk(all, t, by * m.at(t), opacity * m.opacity(t), paints, changes);
                    continue;
                }
                Item::Paint(p) => {
                    paints.push(self.styles.len());
                    self.styles.push(Style { paint: p, by, opacity });
                    continue;
                }
                Item::Trim { from, to, shift, one_after_other } => {
                    let shift = shift.one(t, 0.0) / 360.0;
                    let (a, b) = (from.one(t, 0.0) / 100.0, to.one(t, 100.0) / 100.0);
                    let (a, b) = (a.min(b).clamp(0.0, 1.0) + shift, a.max(b).clamp(0.0, 1.0) + shift);
                    self.put(Change::Trim { from: a, to: b, one_after_other: *one_after_other }, changes);
                    continue;
                }
                Item::Round(r) => {
                    self.put(Change::Round(r.one(t, 0.0)), changes);
                    continue;
                }
                Item::Repeat { count, shift, by: m } => {
                    self.put(Change::Repeat { count: count.one(t, 0.0).clamp(0.0, COPIES), shift: shift.one(t, 0.0), by: m, at: by }, changes);
                    continue;
                }
                Item::Path(a, closed) => Path::one(closed_as(&a.at(t), *closed)),
                Item::Rect { at, size, round, back } => {
                    let ((x, y), (w, h)) = (at.two(t, 0.0), size.two(t, 0.0));
                    let (w, h) = (w.abs(), h.abs());
                    let r = round.one(t, 0.0).clamp(0.0, w.min(h) / 2.0);
                    // It begins at its top right, where a trim starts.
                    let mut p = Path::rounded(w, h, [r; 4]).through(&Matrix::moved(x - w / 2.0, y - h / 2.0));
                    if let Some(l) = p.loops.first_mut().filter(|l| !l.segs.is_empty()) {
                        l.segs.rotate_left(1)
                    }
                    if *back { p.back() } else { p }
                }
                Item::Ellipse { at, size, back } => {
                    let ((x, y), (w, h)) = (at.two(t, 0.0), size.two(t, 0.0));
                    let p = Path::ellipse(w.abs(), h.abs()).through(&Matrix::moved(x - w.abs() / 2.0, y - h.abs() / 2.0));
                    if *back { p.back() } else { p }
                }
                Item::Star { at, points, turn, outer, inner, round, back } => {
                    let p = star(points.one(t, 5.0), outer.one(t, 0.0), inner.as_ref().map(|i| i.one(t, 0.0)), [round[0].one(t, 0.0), round[1].one(t, 0.0)]);
                    let (x, y) = at.two(t, 0.0);
                    let p = p.through(&(Matrix::moved(x, y) * Matrix::turn(turn.one(t, 0.0))));
                    if *back { p.back() } else { p }
                }
            };
            if !path.is_empty() {
                self.drawn.push(Drawn { path: path.through(&by), paints: paints.clone(), changes: changes.clone() })
            }
        }
        // The paints of a group are not for what comes before the group.
        paints.truncate(had.0);
        changes.truncate(had.1)
    }
    fn put(&mut self, c: Change<'a>, changes: &mut Vec<usize>) {
        changes.push(self.changes.len());
        self.changes.push(c)
    }
}

/// Points around a middle, from the top; every second one on the inner circle of a star.
fn star(points: f64, outer: f64, inner: Option<f64>, round: [f64; 2]) -> Path {
    let n = points.floor().clamp(0.0, 500.0) as usize;
    if n < 2 {
        return Path::default();
    }
    let all = if inner.is_some() { n * 2 } else { n };
    let step = std::f64::consts::TAU / all as f64;
    // How far the handles of a wholly round point go.
    let far = |r: f64, k: f64| r * k / 100.0 * std::f64::consts::TAU / (all as f64 * if inner.is_some() { 2.0 } else { 4.0 });
    let point = |i: usize| {
        let (r, k) = match inner {
            Some(r) if i % 2 == 1 => (r, round[1]),
            _ => (outer, round[0]),
        };
        let (s, c) = (i as f64 * step - std::f64::consts::FRAC_PI_2).sin_cos();
        (pt(c * r, s * r), pt(-s, c) * far(r, k))
    };
    let mut l = Loop { segs: vec![], closed: true };
    for i in 0..all {
        let ((a, o), (d, b)) = (point(i), point((i + 1) % all));
        l.segs.push(if round == [0.0; 2] { Seg::line(a, d) } else { Seg::curve(a, a + o, d - b, d) })
    }
    Path::one(l)
}

fn change(drawn: &mut Vec<Drawn>, i: usize, c: &Change, t: f64) {
    match c {
        Change::Round(r) if *r > 0.0 => drawn.iter_mut().filter(|d| d.changes.contains(&i)).for_each(|d| d.path.loops.iter_mut().for_each(|l| rounded(l, *r))),
        Change::Round(_) => {}
        Change::Trim { from, to, .. } if to - from >= 1.0 - 1e-6 => {}
        Change::Trim { from, to, one_after_other } => {
            let mine = || 0..drawn.len();
            let lens: Vec<f64> = mine().map(|n| if drawn[n].changes.contains(&i) { drawn[n].path.segs().map(Seg::long).sum() } else { 0.0 }).collect();
            let all: f64 = lens.iter().sum();
            let mut before = 0.0;
            // The first of the file is the last one drawn.
            for n in mine().rev() {
                if !drawn[n].changes.contains(&i) {
                    continue;
                }
                let long = lens[n];
                let mut out = Path::default();
                if *one_after_other {
                    for turn in -2..=2 {
                        let (a, b) = ((from + f64::from(turn)) * all - before, (to + f64::from(turn)) * all - before);
                        out.add(cut(&drawn[n].path, a, b, false))
                    }
                    before += long
                } else {
                    let (a, b) = (from.rem_euclid(1.0) * long, from.rem_euclid(1.0) * long + (to - from) * long);
                    let round = matches!(&drawn[n].path.loops[..], [l] if l.closed);
                    if b > long && round {
                        // Past where it begins, in one line.
                        out.add(cut(&drawn[n].path, a, b, true))
                    } else {
                        out.add(cut(&drawn[n].path, a, b, false));
                        out.add(cut(&drawn[n].path, a - long, b - long, false))
                    }
                }
                drawn[n].path = out
            }
        }
        Change::Repeat { count, shift, by, at } => {
            let Some(back) = at.back() else { return };
            let mut new = vec![];
            for d in drawn.iter_mut().filter(|d| d.changes.contains(&i)) {
                let own = std::mem::take(&mut d.path);
                for n in 0..count.ceil() as usize {
                    let m = *at * by.times(t, n as f64 + shift) * back;
                    new.push(own.through(&m))
                }
                for p in new.drain(..) {
                    d.path.add(p)
                }
            }
        }
    }
}
/// The part of a path between two lengths of it. `around` goes on from its end to its beginning.
fn cut(p: &Path, from: f64, to: f64, around: bool) -> Path {
    let mut out = Path::default();
    let mut at = 0.0;
    for l in &p.loops {
        let mut part = Loop::default();
        for s in l.segs.iter().chain(l.segs.iter().filter(|_| around)) {
            let long = s.long();
            let (a, b) = ((from - at).max(0.0), (to - at).min(long));
            if long > 0.0 && b - a > 1e-6 {
                part.segs.push(if a <= 0.0 && b >= long { *s } else { s.part(time_at(s, a / long), time_at(s, b / long)) })
            }
            at += long
        }
        if !part.segs.is_empty() {
            out.loops.push(part)
        }
    }
    out
}
/// Where on a curve a part of its length is.
fn time_at(s: &Seg, part: f64) -> f64 {
    if s.line || part <= 0.0 || part >= 1.0 {
        return part.clamp(0.0, 1.0);
    }
    const STEPS: usize = 32;
    let mut long = [0.0; STEPS + 1];
    let mut was = s.a;
    for i in 1..=STEPS {
        let p = s.at(i as f64 / STEPS as f64);
        long[i] = long[i - 1] + was.dist(p);
        was = p
    }
    let want = part * long[STEPS];
    let n = long.partition_point(|l| *l < want).clamp(1, STEPS);
    ((n - 1) as f64 + (want - long[n - 1]) / (long[n] - long[n - 1]).max(1e-12)) / STEPS as f64
}
/// Corners between straight lines get round.
fn rounded(l: &mut Loop, r: f64) {
    let n = l.segs.len();
    if n < 2 {
        return;
    }
    let sharp = |i: usize| l.segs[i].line && l.segs[(i + 1) % n].line && (l.closed || i + 1 < n);
    let far = |i: usize| (r / l.segs[i].a.dist(l.segs[i].d).max(1e-9)).min(0.5);
    let mut out = vec![];
    for i in 0..n {
        let (s, before) = (l.segs[i], (i + n - 1) % n);
        let a = if sharp(before) && (l.closed || i > 0) { s.a.mix(s.d, far(i)) } else { s.a };
        let d = if sharp(i) { s.d.mix(s.a, far(i)) } else { s.d };
        out.push(if s.line { Seg::line(a, d) } else { s });
        if sharp(i) {
            let next = l.segs[(i + 1) % n];
            let to = next.a.mix(next.d, far((i + 1) % n));
            const K: f64 = 0.552;
            out.push(Seg::curve(d, d.mix(s.d, K), to.mix(s.d, K), to))
        }
    }
    l.segs = out
}

impl Style<'_> {
    fn write(&self, path: &Path, t: f64, by: Matrix, opacity: f64, out: &mut Out) {
        let p = self.paint;
        let seen = (p.opacity.one(t, 100.0) / 100.0).clamp(0.0, 1.0) * self.opacity * opacity;
        if seen <= 0.0 {
            return;
        }
        let ink = match &p.ink {
            Ink::Color(c) => css_color(&c.at(t)),
            Ink::Ramp { stops, count, from, to, round, toward, turn } => {
                let id = out.id();
                let (a, b) = (from.two(t, 0.0), to.two(t, 0.0));
                let head = if *round {
                    let r = (b.0 - a.0).hypot(b.1 - a.1).max(0.001);
                    let way = (b.1 - a.1).atan2(b.0 - a.0) + turn.one(t, 0.0).to_radians();
                    let h = (toward.one(t, 0.0) / 100.0).clamp(-0.99, 0.99) * r;
                    format!("<radialGradient id=\"{id}\" gradientUnits=\"userSpaceOnUse\" cx=\"{:.3}\" cy=\"{:.3}\" r=\"{r:.3}\" fx=\"{:.3}\" fy=\"{:.3}\">", a.0, a.1, a.0 + way.cos() * h, a.1 + way.sin() * h)
                } else {
                    format!("<linearGradient id=\"{id}\" gradientUnits=\"userSpaceOnUse\" x1=\"{:.3}\" y1=\"{:.3}\" x2=\"{:.3}\" y2=\"{:.3}\">", a.0, a.1, b.0, b.1)
                };
                out.defs.push_str(&head);
                for (at, color, seen) in ramp(&stops.at(t), *count) {
                    let _ = write!(out.defs, "<stop offset=\"{at:.4}\" stop-color=\"{color}\" stop-opacity=\"{seen:.3}\"/>");
                }
                out.defs.push_str(if *round { "</radialGradient>" } else { "</linearGradient>" });
                format!("url(#{id})")
            }
        };
        let Matrix { a, b, c, d, e, f } = by;
        let _ = write!(out.body, "<path transform=\"matrix({a:.5} {b:.5} {c:.5} {d:.5} {e:.3} {f:.3})\" d=\"{}\"", path.write());
        match &p.line {
            None => {
                let _ = write!(out.body, " fill=\"{ink}\" fill-opacity=\"{seen:.3}\"{}/>", if p.odd { " fill-rule=\"evenodd\"" } else { "" });
            }
            Some(l) => {
                let wide = l.width.one(t, 0.0).max(0.0);
                let _ = write!(out.body, " fill=\"none\" stroke=\"{ink}\" stroke-opacity=\"{seen:.3}\" stroke-width=\"{wide:.3}\" stroke-linecap=\"{}\" stroke-linejoin=\"{}\" stroke-miterlimit=\"{}\"", l.cap, l.join, l.miter);
                let dashes: Vec<f64> = l.dashes.iter().map(|d| d.one(t, 0.0).max(0.0)).collect();
                if dashes.iter().sum::<f64>() > 0.1 {
                    let all: Vec<String> = dashes.iter().map(|d| format!("{d:.3}")).collect();
                    let _ = write!(out.body, " stroke-dasharray=\"{}\" stroke-dashoffset=\"{:.3}\"", all.join(" "), l.shift.as_ref().map_or(0.0, |s| s.one(t, 0.0)));
                }
                out.body.push_str("/>")
            }
        }
    }
}
/// The stops of a gradient: `count` of a place and a color each, then of a place and an opacity each, at other places.
fn ramp(v: &[f64], count: usize) -> Vec<(f64, String, f64)> {
    let (colors, seen) = v.split_at((count * 4).min(v.len()));
    let colors: Vec<&[f64]> = colors.chunks_exact(4).collect();
    let seen: Vec<(f64, f64)> = seen.chunks_exact(2).map(|p| (p[0], p[1])).collect();
    let between = |x: f64, all: &dyn Fn(usize) -> Option<(f64, Vec<f64>)>| -> Vec<f64> {
        let mut last: Option<(f64, Vec<f64>)> = None;
        for i in 0.. {
            match (all(i), last.take()) {
                (Some(n), Some(l)) if n.0 >= x => {
                    let t = ((x - l.0) / (n.0 - l.0).max(1e-9)).clamp(0.0, 1.0);
                    return l.1.iter().zip(&n.1).map(|(a, b)| a + (b - a) * t).collect();
                }
                (Some(n), None) if n.0 >= x => return n.1,
                (Some(n), _) => last = Some(n),
                (None, l) => return l.map_or(vec![], |l| l.1),
            }
        }
        vec![]
    };
    let mut places: Vec<f64> = colors.iter().map(|c| c[0]).chain(seen.iter().map(|s| s.0)).collect();
    places.sort_by(f64::total_cmp);
    places.dedup();
    let one = |x: f64| {
        let c = between(x, &|i| colors.get(i).map(|c| (c[0], c[1..].to_vec())));
        let s = if seen.is_empty() { 1.0 } else { between(x, &|i| seen.get(i).map(|s| (s.0, vec![s.1]))).first().copied().unwrap_or(1.0) };
        (x, css_color(&c), s)
    };
    places.into_iter().map(one).collect()
}
