//! Rules drawn in the gaps between tracks, lines and columns (css-gaps).
use crate::color::Color;
use crate::style::*;
use std::rc::Rc;

/// List of values with a repeated part in the middle.
#[derive(Clone, Debug, PartialEq)]
pub struct Rep<T> {
    pub pre: Vec<T>,
    pub auto: Vec<T>,
    pub post: Vec<T>,
}
impl<T> Default for Rep<T> {
    fn default() -> Self {
        Rep { pre: vec![], auto: vec![], post: vec![] }
    }
}
impl<T: Clone> Rep<T> {
    pub fn get(&self, i: usize, n: usize, d: T) -> T {
        let (b, a) = (self.pre.len(), self.post.len());
        if self.auto.is_empty() {
            return if b == 0 { d } else { self.pre[i % b].clone() };
        }
        if i < b {
            self.pre[i].clone()
        } else if n - i <= a {
            self.post[(a - (n - i)).min(i - b)].clone()
        } else {
            self.auto[(i - b) % self.auto.len()].clone()
        }
    }
    pub fn map<U>(&self, f: impl Fn(&T) -> U) -> Rep<U> {
        Rep { pre: self.pre.iter().map(&f).collect(), auto: self.auto.iter().map(&f).collect(), post: self.post.iter().map(&f).collect() }
    }
}
/// Settings of a direction: 0 column rules, 1 row rules.
#[derive(Clone, Debug, Default)]
pub struct Axis {
    pub w: Rep<f32>,
    pub s: Rep<BStyle>,
    pub c: Rep<Option<Color>>,
    /// 0 normal, 1 none, 2 intersection
    pub brk: u8,
    /// 0 normal, 1 all, 2 around, 3 between
    pub vis: u8,
    /// Insets: start end, finish end, start crossing, finish crossing; None = overlap-join
    pub inset: [Option<LP>; 4],
}
#[derive(Clone, Debug, Default)]
pub struct Deco {
    pub ax: [Axis; 2],
    pub over: bool,
}
impl Deco {
    pub fn new() -> Deco {
        let z = || Axis { inset: [Some(LP::ZERO), Some(LP::ZERO), Some(LP::ZERO), Some(LP::ZERO)], ..Default::default() };
        Deco { ax: [z(), z()], over: false }
    }
}
/// Piece of a gap, between two crossings.
#[derive(Clone, Copy, Debug, Default)]
pub struct Seg {
    pub a: f32,
    pub b: f32,
    pub show: bool,
    /// Covered by a spanning item
    pub shut: bool,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Cross {
    /// Width of the crossed gap and of its rule
    pub w: f32,
    pub rw: f32,
    /// A gap starts here; its rule is seen
    pub open: bool,
    pub deco: bool,
    /// Column break that falls inside
    pub at: Option<f32>,
}
#[derive(Clone, Debug, Default)]
pub struct Line {
    pub pos: f32,
    pub i: usize,
    pub n: usize,
    pub segs: Vec<Seg>,
    /// A column break falls in this gap: no rule
    pub cut: bool,
    /// Crossings between two pieces
    pub x: Vec<Cross>,
    /// Crossings at both ends (flexible box)
    pub ends: [Option<Cross>; 2],
    /// Clipped for a single column, which it can overflow
    pub own: bool,
}
/// Rule ready to paint, in logical coordinates: along the axis, position, direction.
pub struct Bar {
    pub ax: usize,
    pub a: f32,
    pub b: f32,
    pub pos: f32,
    pub st: Border,
    pub own: bool,
}
/// Column edge that falls in the gap [a, b], if there is one.
pub fn cut(fr: Option<(f32, f32)>) -> impl Fn(f32, f32) -> Option<f32> {
    move |a, b| {
        let f = fr?;
        let c = crate::brk::col_at(f, b + 0.02);
        let e = c.1 - f.1;
        (c.0 > 0 && e >= a - 0.02).then_some(e)
    }
}
pub fn any(st: &Style) -> bool {
    let on = |k: usize| {
        let x = &st.gaps.ax[k];
        let s = &x.s;
        let b = if k == 0 { &st.col_rule } else { &st.row_rule };
        b.width() > 0.0 || [&s.pre, &s.auto, &s.post].iter().any(|v| v.iter().any(|s| !matches!(s, BStyle::None | BStyle::Hidden)))
    };
    on(0) || on(1)
}
pub fn border(st: &Style, ax: usize, i: usize, n: usize) -> Border {
    let b = if ax == 0 { &st.col_rule } else { &st.row_rule };
    let x = &st.gaps.ax[ax];
    Border { w: x.w.get(i, n, b.w), s: x.s.get(i, n, b.s), c: x.c.get(i, n, b.c) }
}
pub fn bars(st: &Style, ax: usize, l: &[Line]) -> Vec<Bar> {
    let g = &st.gaps.ax[ax];
    let mut out = vec![];
    for l in l {
        let b = border(st, ax, l.i, l.n);
        if l.cut || b.width() <= 0.0 {
            continue;
        }
        let none = g.brk == 1;
        let on = |s: &Seg| s.show && !s.shut || none && s.shut;
        let n = l.segs.len();
        let mut i = 0;
        while i < n {
            if !on(&l.segs[i]) {
                i += 1;
                continue;
            }
            let mut j = i;
            while j + 1 < n && on(&l.segs[j + 1]) && !(g.brk == 2 && l.x[j].open) {
                j += 1
            }
            let off = |x: Option<Cross>, k: usize| {
                let c = x.filter(|x| x.deco);
                match (&g.inset[if c.is_some() { k + 2 } else { k }], c) {
                    (Some(v), _) => v.raw(x.map_or(0.0, |c| c.w)),
                    (None, Some(c)) => -(c.w + c.rw) / 2.0,
                    _ => 0.0,
                }
            };
            // End that opens on a column break: the rule goes up to it
            let end = if j + 1 < n { l.x[j].at } else { None };
            let a = match i.checked_sub(1).and_then(|k| l.x[k].at) {
                Some(e) => e + off(Some(Cross { deco: false, ..l.x[i - 1] }), 0),
                None => l.segs[i].a + off(if i > 0 { Some(l.x[i - 1]) } else { l.ends[0] }, 0),
            };
            let z = end.unwrap_or(l.segs[j].b) - off(if j + 1 < n { Some(l.x[j]) } else { l.ends[1] }, 1);
            if z > a {
                out.push(Bar { ax, a, b: z, pos: l.pos, st: b.clone(), own: l.own })
            }
            i = j + 1
        }
    }
    out
}
pub fn both(st: &Style, l: [Vec<Line>; 2]) -> Vec<Bar> {
    let (mut a, mut b) = (bars(st, 0, &l[0]), bars(st, 1, &l[1]));
    if st.gaps.over {
        b.append(&mut a);
        b
    } else {
        a.append(&mut b);
        a
    }
}
/// Grid: tracks (start, size) per axis, items (start and number of tracks per axis).
/// `cols` and `rows` are the tracks; an item is (column, count, row, count).
pub fn grid(st: &Style, cols: &[(f32, f32)], rows: &[(f32, f32)], gap: [f32; 2], items: &[(usize, usize, usize, usize)], cut: &dyn Fn(f32, f32) -> Option<f32>, tall: Option<f32>) -> Vec<Bar> {
    // Collapsed tracks: their gaps are one
    let keep = |t: &[(f32, f32)], g: f32| -> Vec<usize> {
        let ok = |k: usize| t[k].1 > 0.0 || g <= 0.0 || !((k > 0 && (t[k].0 - t[k - 1].0 - t[k - 1].1).abs() < 0.01) || (k == 0 && t.len() > 1 && (t[1].0 - t[0].0 - t[0].1).abs() < 0.01) || (k + 1 < t.len() && (t[k + 1].0 - t[k].0).abs() < 0.01));
        (0..t.len()).filter(|k| ok(*k)).collect()
    };
    let (ck, rk) = (keep(cols, gap[0]), keep(rows, gap[1]));
    let (nc, nr) = (ck.len(), rk.len());
    if nc == 0 || nr == 0 {
        return vec![];
    }
    let mut occ = vec![vec![false; nc]; nr];
    let mut shut = [vec![vec![false; nr]; nc], vec![vec![false; nc]; nr]];
    for &(c, cn, r, rn) in items {
        let cs: Vec<usize> = (0..nc).filter(|k| ck[*k] >= c && ck[*k] < c + cn).collect();
        let rs: Vec<usize> = (0..nr).filter(|k| rk[*k] >= r && rk[*k] < r + rn).collect();
        for &r in &rs {
            for &c in &cs {
                occ[r][c] = true;
                if cs.contains(&(c + 1)) {
                    shut[0][c][r] = true
                }
                if rs.contains(&(r + 1)) {
                    shut[1][r][c] = true
                }
            }
        }
    }
    let mut l: [Vec<Line>; 2] = [vec![], vec![]];
    for ax in 0..2 {
        let (t, o, tk, ok) = if ax == 0 { (cols, rows, &ck, &rk) } else { (rows, cols, &rk, &ck) };
        for k in 0..tk.len().saturating_sub(1) {
            let (p, q) = (t[tk[k]], t[tk[k + 1]]);
            let segs = (0..ok.len())
                .map(|j| {
                    let cell = |k: usize| if ax == 0 { occ[j][k] } else { occ[k][j] };
                    let (a, b) = (cell(k), cell(k + 1));
                    let show = match st.gaps.ax[ax].vis {
                        2 => a || b,
                        3 => a && b,
                        _ => true,
                    };
                    Seg { a: o[ok[j]].0, b: o[ok[j]].0 + o[ok[j]].1, show, shut: shut[ax][k][j] }
                })
                .collect();
            l[ax].push(Line { pos: (p.0 + p.1 + q.0) / 2.0, i: k, n: tk.len() - 1, segs, cut: ax == 1 && cut(p.0 + p.1, q.0).is_some(), x: vec![], ends: [None, None], own: false })
        }
    }
    if let Some(tall) = tall {
        // A row of columns broken in two has no gap between its pieces
        let mut done = 0.0;
        let real: Vec<bool> = (0..l[1].len()).map(|k| {
            let r = rows[rk[k]];
            done += r.1;
            let real = rows[rk[k + 1]].0 - r.0 - r.1 > 0.02 || done > tall - 0.02;
            if real { done = 0.0 }
            real
        }).collect();
        let n = real.iter().filter(|r| **r).count().max(1);
        let mut i = 0;
        for (x, r) in l[1].iter_mut().zip(real) {
            (x.i, x.n) = (i.min(n - 1), n);
            i += r as usize
        }
    }
    // Crossings: what the other direction shows on either side
    for ax in 0..2 {
        let other = l[1 - ax].clone();
        let none = st.gaps.ax[1 - ax].brk == 1;
        for (k, li) in l[ax].iter_mut().enumerate() {
            li.x = other
                .iter()
                .enumerate()
                .map(|(j, o)| {
                    let s = [o.segs[k], o.segs[k + 1]];
                    let w = li.segs[j + 1].a - li.segs[j].b;
                    Cross { at: if ax == 0 { cut(li.segs[j].b, li.segs[j + 1].a) } else { None }, w, rw: border(st, 1 - ax, o.i, o.n).width(), open: s.iter().any(|s| !s.shut), deco: !o.cut && s.iter().any(|s| s.show && !s.shut || none && s.shut) }
                })
                .collect()
        }
    }
    let mut v = both(st, l);
    let cap = |k: usize| st.gaps.ax[0].inset[k].as_ref().map_or(0.0, |v| v.raw(0.0));
    let (c0, c1) = (cap(0), cap(1));
    if tall.is_none() && (c0 != 0.0 || c1 != 0.0) {
        // A rule cut by a column has an end on each side
        let mut out = vec![];
        for b in v {
            let (mut hi, mut end) = (b.b, b.b);
            while let Some(e) = cut(b.a, hi - 0.05).filter(|e| b.ax == 0 && *e > b.a + 0.02) {
                if end > e + c0 {
                    out.push(Bar { ax: 0, a: e + c0, b: end, pos: b.pos, st: b.st.clone(), own: b.own })
                }
                (hi, end) = (e, e - c1)
            }
            if end > b.a {
                out.push(Bar { b: end, ..b })
            }
        }
        v = out
    }
    v
}
/// Flexible box: a line = (start, end on the cross axis, items (start, end) in placement order).
pub fn flex(st: &Style, row: bool, inner: f32, lines: &[(f32, f32, Vec<(f32, f32)>)], fr: Option<(f32, f32)>, spans: &[Vec<(f32, f32, bool)>]) -> Vec<Bar> {
    let cut = &cut(fr);
    let (ia, la) = if row { (0, 1) } else { (1, 0) };
    let nl = lines.len();
    let ng: usize = lines.iter().map(|l| l.2.len().saturating_sub(1)).sum();
    let mut out: [Vec<Line>; 2] = [vec![], vec![]];
    let mut g = 0;
    // Lines in screen order
    let cross = |a: usize, b: usize| {
        let (p, q) = if lines[a].0 <= lines[b].0 { (a, b) } else { (b, a) };
        (lines[p].1, lines[q].0)
    };
    let gaps: Vec<Vec<(f32, f32)>> = lines.iter().map(|l| l.2.windows(2).map(|w| if w[0].1 <= w[1].0 + 0.01 { (w[0].1, w[1].0) } else { (w[1].1, w[0].0) }).collect()).collect();
    for (k, l) in lines.iter().enumerate() {
        let near = |o: Option<usize>| -> Option<Cross> {
            let o = o.filter(|o| *o < nl)?;
            let (a, b) = cross(k, o);
            Some(Cross { at: None, w: b - a, rw: border(st, la, k.min(o), nl - 1).width(), open: true, deco: !(row && cut(a, b).is_some()) })
        };
        let (mut p, mut n) = (near(k.checked_sub(1)), near(Some(k + 1)));
        let rev = nl > 1 && lines[0].0 > lines[nl - 1].0;
        if rev {
            std::mem::swap(&mut p, &mut n)
        }
        // The rules of a line go up to the break that follows or precedes it
        let (mut l0, mut l1) = (l.0, l.1);
        if row {
            for o in [k.checked_sub(1), Some(k + 1)].into_iter().flatten().filter(|o| *o < nl) {
                let (a, b) = cross(k, o);
                if let Some(e) = cut(a, b) {
                    if lines[o].0 > l.0 { l1 = l1.max(e) } else { l0 = l0.min(e) }
                }
            }
        }
        if let Some(fr) = fr.filter(|_| row && !spans.is_empty()) {
            // Column by column: a rule before each item found in it, except the first of the line on screen
            let back = l.2.len() > 1 && l.2[0].0 > l.2[1].0;
            let (c0, c1) = (crate::brk::col_at(fr, l.0).0, crate::brk::col_at(fr, (l.1 - 0.03).max(l.0)).0);
            for c in c0..=c1 {
                let (s, h) = crate::brk::col_n(fr.0, c);
                let (s, e) = (s - fr.1, s + h - fr.1);
                let mut z = l.1.min(e);
                let here: Vec<usize> = (0..spans[k].len())
                    .filter(|i| {
                        let v = spans[k][*i];
                        let top = crate::brk::col_at(fr, v.0).0;
                        if v.2 && top == c {
                            z = z.max(v.1)
                        }
                        if v.2 { top == c } else { v.0 < e - 0.02 && v.1 > s + 0.02 }
                    })
                    .collect();
                for i in here.iter().filter_map(|i| if back { Some(*i) } else { i.checked_sub(1) }).filter(|i| *i < gaps[k].len()) {
                    let (a, b) = gaps[k][i];
                    let ends = [if c == c0 { p } else { None }.filter(|x| x.deco), if c == c1 { n } else { None }.filter(|x| x.deco)];
                    out[ia].push(Line { pos: (a + b) / 2.0, i: g + i, n: ng, segs: vec![Seg { a: l.0.max(s), b: z, show: true, shut: false }], cut: false, x: vec![], ends, own: true })
                }
            }
            g += gaps[k].len();
            continue;
        }
        for (a, b) in &gaps[k] {
            out[ia].push(Line { pos: (a + b) / 2.0, i: g, n: ng, segs: vec![Seg { a: l0, b: l1, show: true, shut: false }], cut: !row && cut(*a, *b).is_some(), x: vec![], ends: [p, n], own: false });
            g += 1
        }
    }
    // Pieces that join at the crossings are a single rule
    let brk = st.gaps.ax[la].brk == 2 && !(st.gaps.ax[la].inset[2].is_none() && st.gaps.ax[la].inset[3].is_none());
    for k in 0..nl.saturating_sub(1) {
        let (a, b) = cross(k, k + 1);
        let mut segs = vec![];
        let mut x = vec![];
        let mut at = 0.0;
        if brk {
            let base: Vec<usize> = (0..=k + 1).scan(0, |s, i| { let r = *s; *s += gaps[i].len(); Some(r) }).collect();
            let mut v: Vec<(f32, f32, usize)> = [k, k + 1].iter().flat_map(|i| { let b = base[*i]; gaps[*i].iter().enumerate().map(move |(j, g)| (g.0, g.1, b + j)) }).collect();
            v.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
            let mut m: Vec<(f32, f32, usize)> = vec![];
            for g in v {
                match m.last_mut() {
                    Some(l) if g.0 < l.1 => l.1 = l.1.max(g.1),
                    _ => m.push(g),
                }
            }
            for g in m {
                segs.push(Seg { a: at, b: g.0, show: true, shut: false });
                x.push(Cross { at: None, w: g.1 - g.0, rw: border(st, ia, g.2, ng).width(), open: true, deco: true });
                at = g.1
            }
        }
        segs.push(Seg { a: at, b: inner, show: true, shut: false });
        out[la].push(Line { pos: (a + b) / 2.0, i: k, n: nl - 1, segs, cut: row && cut(a, b).is_some(), x, ends: [None, None], own: false })
    }
    both(st, out)
}
pub type G = Rc<Deco>;
