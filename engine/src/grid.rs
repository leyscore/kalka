//! Grids.
use crate::boxes::*;
use crate::flex::spread;
use crate::geom::Rect;
use crate::layout::*;
use crate::style::*;
use std::rc::Rc;

type Names = Vec<Vec<Rc<str>>>;
/// Tracks received from the parent by a subgrid.
#[derive(Clone, Default)]
pub struct Sub {
    pub ax: [Option<(Vec<f32>, f32, Names)>; 2],
    /// Baselines shared with the grid above, in the tracks here
    base: [Vec<Joint>; 2],
    /// What each track lacks for its edges and gap: the following ones start earlier
    lack: [Vec<f32>; 2],
    /// Number and names of the tracks whose size is not known yet
    count: [Option<(usize, Names)>; 2],
    pub ver: u32,
}
/// Shared baseline: (track, side, distance to the edge of that side).
type Joint = (i32, bool, f32);
struct Axis {
    tracks: Vec<Track>,
    names: Names,
    /// Tracks of an auto-fit: (start, end)
    fit: Option<(usize, usize)>,
    sub: bool,
    /// Names written after "subgrid" without a parent to take from: only the subgrids here see them
    lost: Names,
}
#[derive(Clone)]
struct Gi {
    b: B,
    /// For each axis (0 rows, 1 columns): start and length
    s: [i32; 2],
    n: [i32; 2],
}
struct Placed {
    ax: [Axis; 2],
    items: Vec<Gi>,
    /// Number of tracks and offset of the explicit grid
    cnt: [i32; 2],
    off: [i32; 2],
}
struct C {
    s: usize,
    n: usize,
    min: f32,
    minc: f32,
    maxc: f32,
    j: Option<Joint>,
    /// Margins, borders and padding: the minimum does not go below
    pad: f32,
    /// Comes from a subgrid
    deep: bool,
    /// Written size or minimum: a track with a fixed limit does not reduce them
    hard: bool,
}
/// Enlarges the children pushed by a shared baseline.
fn level(c: &mut [C]) {
    if c.iter().any(|x| x.j.is_some()) {
        let v: Vec<_> = c.iter().map(|x| x.j).collect();
        for (x, s) in c.iter_mut().zip(crate::flex::shims(&v)) {
            x.min += s;
            x.minc += s;
            x.maxc += s
        }
    }
}
/// Axis of `k` that lies along axis `i` of its parent.
fn along(k: &Style, p: &Style, i: usize) -> usize {
    if k.wm.vertical() == p.wm.vertical() { i } else { 1 - i }
}
/// Does the child take its parent's tracks along axis `i` of the parent?
fn takes(k: &Style, p: &Style, i: usize) -> bool {
    k.display.is_grid() && k.contain & (2 | 4) == 0 && k.ctype == 0 && [&k.trows, &k.tcols][along(k, p, i)].subgrid
}
/// Is this axis travelled in the opposite direction to the parent?
fn against(k: &Style, p: &Style, i: usize) -> bool {
    let (ka, a) = (Ax::of(k), Ax::of(p));
    [ka.bs, ka.is][along(k, p, i)] == [a.be, a.ie][i]
}
#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Def(f32),
    Min,
    Max,
    /// Rows of a grid without a known height
    Rows,
}
const AUTO: Track = Track { min: Ts::Auto, max: Ts::Auto, fit: None, grp: 0 };

fn expand(t: &Template, avail: Option<f32>, gap: f32, at_least: bool, count: Option<usize>) -> Axis {
    let mut tr = vec![];
    let mut nm: Names = vec![vec![]];
    let mut fit = None;
    let sz = |t: &Track| -> f32 {
        let g = |s: &Ts| if let Ts::Len(l) = s { l.opt(avail) } else { None };
        match (g(&t.min), g(&t.max)) {
            (Some(a), Some(b)) => b.max(a),
            (Some(a), _) => a,
            (_, Some(b)) => b,
            _ => 0.0,
        }
    };
    fn group(tr: &mut [Track], l: &[Tl], s: usize) {
        let n = l.iter().filter(|x| matches!(x, Tl::Track(_))).count().max(1);
        for (i, t) in tr.iter_mut().enumerate() {
            t.grp = ((s as u32 + 1) << 12) + (i % n) as u32
        }
    }
    fn flat(l: &[Tl], tr: &mut Vec<Track>, nm: &mut Names) {
        for x in l {
            match x {
                Tl::Names(n) => nm.last_mut().unwrap().extend(n.iter().cloned()),
                Tl::Track(t) => {
                    tr.push(t.clone());
                    nm.push(vec![])
                }
                Tl::Repeat(n, l) => {
                    let s = tr.len();
                    for _ in 0..(*n).max(1).min(10000) {
                        flat(l, tr, nm)
                    }
                    group(&mut tr[s..], l, s)
                }
            }
        }
    }
    if t.subgrid {
        // Line names only; the automatic repetition takes what remains
        let mut v: Names = vec![];
        let mut auto = None;
        for x in &t.list {
            match x {
                Tl::Names(n) => v.push(n.clone()),
                Tl::Repeat(k, l) => {
                    let one: Vec<_> = l.iter().filter_map(|y| if let Tl::Names(n) = y { Some(n.clone()) } else { None }).collect();
                    if *k <= 0 {
                        auto = Some((v.len(), one))
                    } else {
                        for _ in 0..(*k).min(10000) {
                            v.extend(one.iter().cloned())
                        }
                    }
                }
                _ => {}
            }
        }
        if let Some((at, one)) = auto {
            let n = (count.map_or(0, |c| c + 1)).saturating_sub(v.len()) / one.len().max(1);
            v.splice(at..at, (0..n).flat_map(|_| one.clone()));
        }
        v.push(vec![]);
        return Axis { tracks: tr, names: v, fit, sub: true, lost: vec![] };
    }
    for x in &t.list {
        match x {
            Tl::Repeat(k, l) if *k <= 0 => {
                // Automatic repetition
                let (mut a, mut b) = (vec![], vec![vec![]]);
                let rest: Vec<Tl> = t.list.iter().filter(|y| !matches!(y, Tl::Repeat(k, _) if *k <= 0)).cloned().collect();
                flat(&rest, &mut a, &mut b);
                let used: f32 = a.iter().map(|t| sz(t) + gap).sum();
                let (mut a, mut b) = (vec![], vec![vec![]]);
                flat(l, &mut a, &mut b);
                let n = {
                    let one: f32 = a.iter().map(|t| sz(t).max(1.0 * (sz(t) == 0.0) as u8 as f32) + gap).sum();
                    match avail {
                        Some(w) if one > 0.0 => {
                            let r = (w + gap - used) / one;
                            (if at_least { (r - 0.001).ceil() } else { (r + 0.001).floor() }).clamp(1.0, 5000.0) as usize
                        }
                        _ => 1,
                    }
                };
                let s = tr.len();
                for _ in 0..n {
                    flat(l, &mut tr, &mut nm)
                }
                group(&mut tr[s..], l, s);
                if *k == -1 {
                    fit = Some((s, tr.len()))
                }
            }
            x => flat(std::slice::from_ref(x), &mut tr, &mut nm),
        }
    }
    Axis { tracks: tr, names: nm, fit, sub: false, lost: vec![] }
}

/// Automatic margin at the top or bottom: the child keeps the height of its content.
fn tall_ma(k: &Style, p: &Style) -> bool {
    let a = Ax::of(p);
    k.margin[a.bs].is_auto() || k.margin[a.be].is_auto()
}
impl L<'_> {
    fn sub_of(&self, b: &Bx) -> Option<Sub> {
        self.grid_sub.borrow().get(&(b.id & ((1 << 39) - 1))).cloned()
    }
    /// Finds the place of each child. `sp`: number of tracks imposed by a parent (rows, columns).
    fn grid_place(&self, b: &Bx, aw: [Option<f32>; 2], gap: [f32; 2], least: [bool; 2], sp: [Option<usize>; 2], pn: [Option<&Names>; 2]) -> Placed {
        let st = &b.st;
        let tpl = [&st.trows, &st.tcols];
        let mut ax: Vec<Axis> = (0..2).map(|i| expand(tpl[i], aw[i], gap[i], least[i], sp[i])).collect();
        for i in 0..2 {
            if ax[i].sub {
                match sp[i] {
                    Some(n) => {
                        ax[i].tracks = vec![AUTO; n];
                        ax[i].names.resize(n + 1, vec![]);
                        if let Some(p) = pn[i] {
                            for (k, v) in p.iter().enumerate().take(n + 1) {
                                ax[i].names[k].extend(v.iter().cloned())
                            }
                        }
                    }
                    None => {
                        ax[i].tracks.clear();
                        ax[i].lost = std::mem::replace(&mut ax[i].names, vec![vec![]]);
                        ax[i].sub = false
                    }
                }
            }
        }
        // Named areas
        let ar = &st.areas;
        let expl0 = [ax[0].tracks.len(), ax[1].tracks.len()];
        let an = [ar.len(), ar.first().map(|r| r.len()).unwrap_or(0)];
        let autos = [&st.arows, &st.acols];
        for i in 0..2 {
            if an[i] > expl0[i] && !ax[i].sub {
                for k in expl0[i]..an[i] {
                    let m = (k - expl0[i]) % autos[i].len().max(1);
                    let t = autos[i].get(m).map_or(AUTO, |t| Track { grp: (1 << 31) + m as u32, ..t.clone() });
                    ax[i].tracks.push(t);
                    ax[i].names.push(vec![])
                }
            }
        }
        let mut seen: Vec<Rc<str>> = vec![];
        for (r, row) in ar.iter().enumerate() {
            for (c, n) in row.iter().enumerate() {
                if &**n == "." || &**n == "" || seen.contains(n) {
                    continue;
                }
                seen.push(n.clone());
                let r1 = (r..ar.len()).take_while(|k| ar[*k].get(c) == Some(n)).last().unwrap_or(r) + 1;
                let c1 = (c..row.len()).take_while(|k| row[*k] == *n).last().unwrap_or(c) + 1;
                let (s, e): (Rc<str>, Rc<str>) = (format!("{n}-start").into(), format!("{n}-end").into());
                for (i, a, z) in [(0, r, r1), (1, c, c1)] {
                    // An area longer than the subgrid stops at its last line
                    let end = if ax[i].sub { ax[i].tracks.len() } else { usize::MAX };
                    let (a, z) = (a.min(end), z.min(end));
                    if let Some(x) = ax[i].names.get_mut(a) {
                        x.push(s.clone())
                    }
                    if let Some(x) = ax[i].names.get_mut(z) {
                        x.push(e.clone())
                    }
                }
            }
        }
        let expl = [ax[0].tracks.len() as i32, ax[1].tracks.len() as i32];
        // Line targeted by a property
        let line = |i: usize, g: &GridLine, end: bool| -> Option<i32> {
            if g.is_auto() || g.span {
                return None;
            }
            let nm = &ax[i].names;
            if let Some(n) = &g.name {
                let full: Rc<str> = format!("{n}-{}", if end { "end" } else { "start" }).into();
                if g.n == 0 {
                    if let Some(k) = nm.iter().position(|v| v.contains(&full)) {
                        return Some(k as i32);
                    }
                }
                let want = if g.n == 0 { 1 } else { g.n };
                let v: Vec<i32> = nm.iter().enumerate().filter(|(_, v)| v.contains(n)).map(|(k, _)| k as i32).collect();
                return Some(if want > 0 {
                    v.get(want as usize - 1).copied().unwrap_or(expl[i] + want - v.len() as i32)
                } else {
                    let k = v.len() as i32 + want;
                    if k >= 0 { v[k as usize] } else { k }
                });
            }
            Some(if g.n > 0 { g.n - 1 } else { expl[i] + 1 + g.n })
        };
        let span = |i: usize, g: &GridLine, from: i32, back: bool| -> (i32, i32) {
            // Length; with a name, counts the lines with that name
            let n = g.n.max(1);
            if let Some(nm) = &g.name {
                let mut left = n;
                let mut k = from;
                loop {
                    k += if back { -1 } else { 1 };
                    let inside = k >= 0 && k <= expl[i];
                    if !inside && ax[i].sub {
                        // No extra line in a subgrid: a single track
                        return (if back { from - 1 } else { from + 1 }, 1);
                    }
                    if !inside || ax[i].names.get(k as usize).is_some_and(|v| v.contains(nm)) {
                        left -= 1
                    }
                    if left == 0 {
                        return (k, (k - from).abs());
                    }
                }
            }
            (if back { from - n } else { from + n }, n)
        };
        let resolve = |i: usize, st: &Style| -> (Option<i32>, i32) {
            let (s, e) = (&st.gline[i], &st.gline[i + 2]);
            let (mut a, mut z) = (line(i, s, false), line(i, e, true));
            if let Some(n) = sp[i].filter(|_| ax[i].sub) {
                a = a.map(|a| a.clamp(0, n as i32));
                z = z.map(|z| z.clamp(0, n as i32))
            }
            let r = match (a, z) {
                (Some(a), Some(z)) => if a == z { (Some(a), 1) } else { (Some(a.min(z)), (a - z).abs()) },
                (Some(a), None) => if e.span { (Some(a), span(i, e, a, false).1) } else { (Some(a), 1) },
                (None, Some(z)) => if s.span { let (k, n) = span(i, s, z, true); (Some(k), n) } else { (Some(z - 1), 1) },
                _ => {
                    let g = if s.span { s } else { e };
                    let auto_name = g.span && g.name.is_some();
                    (None, if g.span && !auto_name { g.n.max(1) } else { 1 })
                }
            };
            match sp[i].filter(|_| ax[i].sub) {
                Some(n) => {
                    // A subgrid has no extra tracks
                    let n = n as i32;
                    match r {
                        (Some(a), l) => {
                            let s = a.clamp(0, n - 1);
                            (Some(s), (a + l).clamp(s + 1, n) - s)
                        }
                        (None, l) => (None, l.min(n)),
                    }
                }
                None => r,
            }
        };
        let kids = self.ordered(b);
        let mut pos: Vec<([Option<i32>; 2], [i32; 2])> = kids
            .iter()
            .map(|k| {
                let mut r = resolve(0, &k.st);
                let mut c = resolve(1, &k.st);
                // Subgrid without a length: as many as line names
                let kt = [&k.st.trows, &k.st.tcols];
                for (i, x) in [(0usize, &mut r), (1, &mut c)] {
                    if kt[i].subgrid && k.st.display.is_grid() && !k.st.gline[i].span && !k.st.gline[i + 2].span && x.1 == 1 && (k.st.gline[i].is_auto() || k.st.gline[i + 2].is_auto()) {
                        let e = expand(kt[i], None, 0.0, false, None);
                        x.1 = (e.names.len() as i32 - 2).max(1)
                    }
                }
                ([r.0, c.0], [r.1, c.1])
            })
            .collect();
        // Bounds of the implicit grid
        let mut lo = [0i32; 2];
        let mut hi = expl;
        for p in &pos {
            for i in 0..2 {
                if let Some(a) = p.0[i] {
                    lo[i] = lo[i].min(a);
                    hi[i] = hi[i].max(a + p.1[i])
                }
            }
        }
        // Major axis: rows (0) unless grid-auto-flow: column
        let (mj, mn) = if st.gflow_col { (1, 0) } else { (0, 1) };
        for p in &pos {
            if p.0[mn].is_none() {
                hi[mn] = hi[mn].max(lo[mn] + p.1[mn])
            }
        }
        hi[mn] = hi[mn].max(lo[mn] + if kids.is_empty() { 0 } else { 1 });
        let mut occ: std::collections::HashSet<(i32, i32)> = Default::default();
        let free = |o: &std::collections::HashSet<(i32, i32)>, a: i32, b: i32, la: i32, lb: i32| (a..a + la).all(|x| (b..b + lb).all(|y| !o.contains(&(x, y))));
        let fill = |o: &mut std::collections::HashSet<(i32, i32)>, a: i32, b: i32, la: i32, lb: i32| {
            if (la as i64) * (lb as i64) > 4_000_000 {
                return;
            }
            for x in a..a + la {
                for y in b..b + lb {
                    o.insert((x, y));
                }
            }
        };
        for p in &pos {
            if let (Some(a), Some(b)) = (p.0[mj], p.0[mn]) {
                fill(&mut occ, a, b, p.1[mj], p.1[mn])
            }
        }
        let mut curs: crate::hash::HashMap<i32, i32> = Default::default();
        for p in pos.iter_mut() {
            if let (Some(a), None) = (p.0[mj], p.0[mn]) {
                let mut b = if st.gdense { lo[mn] } else { curs.get(&a).copied().unwrap_or(lo[mn]) };
                while !free(&occ, a, b, p.1[mj], p.1[mn]) {
                    b += 1
                }
                p.0[mn] = Some(b);
                hi[mn] = hi[mn].max(b + p.1[mn]);
                fill(&mut occ, a, b, p.1[mj], p.1[mn]);
                curs.insert(a, b + p.1[mn]);
            }
        }
        let (mut ca, mut cb) = (lo[mj], lo[mn]);
        for p in pos.iter_mut() {
            if p.0[mj].is_some() {
                continue;
            }
            if st.gdense {
                (ca, cb) = (lo[mj], lo[mn])
            }
            if let Some(b) = p.0[mn] {
                if b < cb && !st.gdense {
                    ca += 1
                }
                cb = b;
                while !free(&occ, ca, b, p.1[mj], p.1[mn]) {
                    ca += 1
                }
            } else {
                loop {
                    if cb + p.1[mn] > hi[mn] {
                        ca += 1;
                        cb = lo[mn];
                        continue;
                    }
                    if free(&occ, ca, cb, p.1[mj], p.1[mn]) {
                        break;
                    }
                    cb += 1
                }
                p.0[mn] = Some(cb)
            }
            p.0[mj] = Some(ca);
            fill(&mut occ, ca, cb, p.1[mj], p.1[mn]);
            hi[mj] = hi[mj].max(ca + p.1[mj])
        }
        for i in 0..2 {
            if let Some(n) = sp[i].filter(|_| ax[i].sub) {
                for p in pos.iter_mut() {
                    let s = p.0[i].unwrap().clamp(0, n as i32 - 1);
                    p.0[i] = Some(s);
                    p.1[i] = p.1[i].min(n as i32 - s).max(1)
                }
                lo[i] = 0;
                hi[i] = n as i32
            }
        }
        // Implicit tracks before and after
        for i in 0..2 {
            let au = autos[i];
            let pre = (-lo[i]) as usize;
            let post = (hi[i] - expl[i]).max(0) as usize;
            let pre = pre.min(20000);
            let post = post.min(20000);
            if pre > 0 {
                let n = au.len();
                let v: Vec<Track> = (0..pre).map(|k| if n == 0 { AUTO } else { au[(n - pre % n + k) % n].clone() }).collect();
                ax[i].tracks.splice(0..0, v);
                ax[i].names.splice(0..0, vec![vec![]; pre]);
                if let Some(f) = ax[i].fit.as_mut() {
                    f.0 += pre;
                    f.1 += pre
                }
            }
            for k in 0..post {
                ax[i].tracks.push(if au.is_empty() { AUTO } else { au[k % au.len()].clone() });
                ax[i].names.push(vec![])
            }
        }
        let items = kids.into_iter().zip(&pos).map(|(b, p)| Gi { b, s: [p.0[0].unwrap() - lo[0], p.0[1].unwrap() - lo[1]], n: p.1 }).collect();
        let c = ax.pop().unwrap();
        let r = ax.pop().unwrap();
        Placed { cnt: [hi[0] - lo[0], hi[1] - lo[1]], ax: [r, c], items, off: [-lo[0], -lo[1]] }
    }
    /// Orthogonal flow: the height of a child is a line length, from the longest word to the whole line. `m`: its margins.
    fn across(&self, k: &B, p: &Style, aw: f32, base: Option<f32>, m: f32) -> Option<(f32, f32)> {
        let (ks, v) = (&k.st, p.wm.vertical());
        if ks.wm.vertical() == v || k.is_repl() || self.ratio(k).is_some() && !sz(ks, v).is_auto() || !sz(ks, !v).is_auto() && (base.is_some() || !matches!(sz(ks, !v), Size::Len(l) if l.has_pct())) {
            return None;
        }
        let a = Ax::of(p);
        let (bo, pa) = (self.border(k), self.padding(k, aw));
        let e = sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be);
        let lim = |z: &Size| self.item_size(p, k, z, false, base, aw, None);
        let (lo, hi) = (lim(sz_min(ks, !v)).unwrap_or(0.0), lim(sz_max(ks, !v)).unwrap_or(f32::MAX));
        let x = self.mm(k);
        Some(((x.0 + e).min(hi).max(lo) + m, (x.1 + e).min(hi).max(lo) + m))
    }
    /// Estimated rows of a grid of known height `h`, for the children whose width depends on it.
    fn guess_rows(&self, b: &Bx, pl: &Placed, gap: f32, h: f32) -> Option<Vec<Track>> {
        let st = &b.st;
        let (v, a) = (st.wm.vertical(), Ax::of(st));
        let turned = |k: &B| !k.is_repl() && k.st.wm.vertical() != v && sz(&k.st, v).is_auto() || (self.ratio(k).is_some() || !k.is_repl() && self.tall(k, true)) && sz(&k.st, v).is_auto();
        let t = &pl.ax[0].tracks;
        if !pl.items.iter().any(|g| turned(&g.b)) || pl.items.iter().any(|g| takes(&g.b.st, st, 0)) {
            return None;
        }
        let mut c = vec![];
        for g in &pl.items {
            let k = &g.b;
            let w = self.mm_outer(k, st).1;
            let ma = self.margin(&k.st, w);
            let m = sum(&ma, a.bs, a.be);
            let x = self.across(k, st, w, None, m).unwrap_or_else(|| {
                let x = self.lay_item(st, k, w, None, None, None, false, false).bs(st.wm) + m;
                (x, x)
            });
            c.push(C { s: g.s[0] as usize, n: g.n[0] as usize, min: x.0, minc: x.0, maxc: x.1, j: None, pad: 0.0, deep: false, hard: false })
        }
        Some(given(&tracks(t, &c, Mode::Def(h), &vec![gap; t.len()], matches!(st.ac.k, Al::Normal | Al::Stretch), 0.0, &[])))
    }
    /// Rows of a grid of known height, when their content changes nothing.
    fn known_rows(&self, b: &Bx, pl: &Placed, gap: f32, h: Option<f32>) -> Option<Vec<Track>> {
        let t = &pl.ax[0].tracks;
        let h = h.or_else(|| {
            let h = self.bsize_def(b, &Cs { ph: None, ..Cs::new(0.0, None) })?;
            let (bo, pa, a) = (self.border(b), self.padding(b, 0.0), Ax::of(&b.st));
            Some((h - sum(&bo, a.bs, a.be) - sum(&pa, a.bs, a.be)).max(0.0))
        })?;
        let own = |t: &Track| matches!((&t.min, &t.max), (Ts::Len(_), Ts::Len(_)) | (_, Ts::Fr(_)));
        if t.iter().any(|t| matches!(t.max, Ts::Fr(_))) && t.iter().all(own) {
            return Some(given(&tracks(t, &[], Mode::Def(h), &vec![gap; t.len()], false, 0.0, &[])));
        }
        self.guess_rows(b, pl, gap, h)
    }
    fn gaps(&self, st: &Style, w: f32, h: Option<f32>) -> [f32; 2] {
        [st.gap.0.as_ref().map(|g| g.get(h.unwrap_or(0.0))).unwrap_or(0.0), st.gap.1.as_ref().map(|g| g.get(w)).unwrap_or(0.0)]
    }
    /// Does a child get its width from a row that is not known yet?
    fn by_rows(&self, b: &Bx, pl: &Placed, gap: f32) -> bool {
        let (st, v) = (&b.st, b.st.wm.vertical());
        pl.items.iter().any(|g| {
            let k = &g.b;
            let al = if k.st.as_.k == Al::Auto { st.ai.k } else { k.st.as_.k };
            self.ratio(k).is_some() && sz(&k.st, v).is_auto() && sz(&k.st, !v).is_auto() && !tall_ma(&k.st, st) && (al == Al::Stretch || al == Al::Normal && !k.is_repl()) && fixed_area(pl, g, gap).is_none()
        })
    }
    /// Width of a child that gets it from its height, when its rows have a fixed height.
    fn by_height(&self, k: &B, p: &Style, w: f32, area: Option<f32>) -> Option<(f32, f32)> {
        let (h, ks, v) = (area?, &k.st, p.wm.vertical());
        if !sz(ks, v).is_auto() {
            return None;
        }
        let ax = Ax::of(p);
        let (bo, pa, ma) = (self.border(k), self.padding(k, 0.0), self.margin(ks, 0.0));
        let m = sum(&ma, ax.is, ax.ie);
        let room = (h - sum(&ma, ax.bs, ax.be)).max(0.0);
        let hs = sz(ks, !v);
        let al = if ks.as_.k == Al::Auto { p.ai.k } else { ks.as_.k };
        let fill = hs.is_auto() && !tall_ma(ks, p) && (al == Al::Stretch || al == Al::Normal && !k.is_repl());
        let bh = if fill { Some(room) } else { self.item_size(p, k, hs, false, Some(h), w, Some(h)) };
        if let Some((r, bb)) = self.ratio(k) {
            let lim = |s: &Size| self.item_size(p, k, s, false, Some(h), w, Some(h));
            let bh = bh?;
            let bh = lim(sz_max(ks, !v)).map_or(bh, |x| bh.min(x));
            let bh = lim(sz_min(ks, !v)).map_or(bh, |x| bh.max(x));
            let x = if ks.wm.vertical() == v { self.ratio_is(k, bh, r, bb, &bo, &pa) } else { self.ratio_bs(k, bh, r, bb, &bo, &pa) };
            let lim = |s: &Size| self.item_size(p, k, s, true, None, w, None);
            let x = lim(sz_max(ks, v)).map_or(x, |y| x.min(y));
            let x = lim(sz_min(ks, v)).map_or(x, |y| x.max(y)) + m;
            return Some((x, x));
        }
        let pct = |s: &Size| matches!(s, Size::Len(l) if l.has_pct());
        if ks.wm.vertical() != v && !k.is_repl() && !pct(sz(ks, v)) && !pct(sz_max(ks, v)) && !pct(sz_min(ks, v)) {
            let f = self.lay_item(p, k, w, Some(h), None, None, true, false);
            let x = f.is(p.wm) + m;
            return Some((x, x));
        }
        if !k.is_repl() && ks.wm.vertical() == v && self.tall(k, true) {
            // A descendant gets its width from this height
            let inner = (bh? - sum(&bo, ax.bs, ax.be) - sum(&pa, ax.bs, ax.be)).max(0.0);
            let c = self.mm_in(k, Some(inner));
            let pb = sum(&bo, ax.is, ax.ie) + sum(&pa, ax.is, ax.ie) + m;
            return Some((c.0 + pb, c.1 + pb));
        }
        None
    }
    /// Width contributions of the children (those of subgrids included).
    /// `gap`: gap between columns, and what each inner side already takes from the starting grid's gap.
    #[allow(clippy::too_many_arguments)]
    fn col_contrib(&self, p: &Style, pl: &Placed, w: f32, out: &mut Vec<C>, base: usize, edge: (f32, f32), cnt: usize, gap: (f32, f32), rg: f32) {
        for g in &pl.items {
            let k = &g.b;
            let (s, n) = (g.s[1] as usize, g.n[1] as usize);
            let (es, ee) = (if s == 0 { edge.0 } else { -gap.1 }, if s + n == cnt { edge.1 } else { -gap.1 });
            let e = es + ee;
            let ks = &k.st;
            if takes(ks, p, 1) {
                self.descend(p, pl, g, 1, w, fixed_area(pl, g, rg), out, base, (es, ee), gap);
                continue;
            }
            if takes(ks, p, 0) {
                self.set_sub(p, pl, g, w, None, None, [&[], &[]])
            }
            let c = self.mm_outer(k, p);
            let v = p.wm.vertical();
            let ax = Ax::of(p);
            let c = self.by_height(k, p, w, fixed_area(pl, g, rg)).unwrap_or(c);
            let (bo, pa, ma) = (self.border(k), self.padding(k, 0.0), self.margin(ks, 0.0));
            let mbp = sum(&bo, ax.is, ax.ie) + sum(&pa, ax.is, ax.ie) + sum(&ma, ax.is, ax.ie);
            let c0_auto = sz(ks, v).is_auto() || *sz(ks, v) == Size::Fit || matches!(sz(ks, v), Size::Len(l) if l.has_pct());
            let min = if c0_auto {
                match sz_min(ks, v) {
                    Size::Auto if ks.scrolls() || loose(pl, 1, s, n) => mbp,
                    Size::Auto => c.0,
                    m => self.item_size(p, k, m, true, None, w, None).map(|x| x + sum(&ma, ax.is, ax.ie)).unwrap_or(mbp),
                }
            } else {
                c.0
            };
            let j = self.grid_joint(pl, g, p, true, None, w).map(|j| (j.0 + base as i32, j.1, j.2 + if j.1 { ee } else { es }));
            out.push(C { s: base + s, n, min: min + e, minc: c.0 + e, maxc: c.1 + e, j, pad: mbp + e, deep: false, hard: !c0_auto || !sz_min(ks, v).is_auto() })
        }
    }
    /// Contributions of the children of a subgrid along axis `i` of its parent. `aw`: its area on the other axis if `i` = 1, otherwise on the inline axis.
    #[allow(clippy::too_many_arguments)]
    fn descend(&self, p: &Style, pl: &Placed, g: &Gi, i: usize, w: f32, aw: Option<f32>, out: &mut Vec<C>, base: usize, edge: (f32, f32), gap: (f32, f32)) {
        let k = &g.b;
        let ks = &k.st;
        let a = Ax::of(p);
        let (bo, pa, ma) = (self.border(k), self.padding(k, w), self.margin(ks, w));
        let mbp = |x: usize| bo[x] + pa[x] + ma[x];
        let (i0, i1) = if i == 1 { (a.is, a.ie) } else { (a.bs, a.be) };
        let (x, y) = (mbp(i0), mbp(i1));
        let (s, n) = (g.s[i] as usize, g.n[i] as usize);
        let back = against(ks, p, i);
        let e = if back { (y + edge.1, x + edge.0) } else { (x + edge.0, y + edge.1) };
        let ci = along(ks, p, i);
        let ka = Ax::of(ks);
        let iw = aw.map(|v| (v - mbp(ka.is) - mbp(ka.ie)).max(0.0));
        let kg = self.gaps(ks, if ci == 1 { w } else { iw.unwrap_or(0.0) }, None);
        let own = if [&ks.gap.0, &ks.gap.1][ci].is_some() { kg[ci] } else { gap.0 };
        let mut sp = [None; 2];
        let mut nm: [Option<Names>; 2] = [None, None];
        for q in 0..2 {
            if takes(ks, p, q) {
                let c = along(ks, p, q);
                sp[c] = Some(g.n[q] as usize);
                nm[c] = Some(names_for(pl, g, q, against(ks, p, q)))
            }
        }
        let mut kp = self.grid_place(k, [None, if ci == 0 { iw } else { None }], if ci == 0 { kg } else { [0.0; 2] }, [false; 2], sp, [nm[0].as_ref(), nm[1].as_ref()]);
        // Tracks of the other axis already known in the parent
        let q = 1 - i;
        if ci == 1 && takes(ks, p, q) {
            let t: Vec<&Track> = pl.ax[q].tracks.iter().skip(g.s[q] as usize).take(g.n[q] as usize).collect();
            let v: Vec<f32> = t.iter().filter_map(|t| match (&t.min, &t.max) {
                (Ts::Len(x), Ts::Len(y)) if x == y && !x.has_pct() => Some(x.get(0.0)),
                _ => None,
            }).collect();
            if v.len() == t.len() && !v.is_empty() {
                let mut v = v;
                let l = v.len() - 1;
                v[0] -= mbp(if q == 1 { a.is } else { a.bs });
                v[l] -= mbp(if q == 1 { a.ie } else { a.be });
                if against(ks, p, q) {
                    v.reverse()
                }
                kp.ax[0].tracks = given(&v)
            }
        }
        let ngap = (own, gap.1 + (gap.0 - own) / 2.0);
        let mut c = vec![];
        if ci == 1 {
            if let Some(t) = self.known_rows(k, &kp, kg[0], aw.filter(|_| sz(ks, !ks.wm.vertical()).is_auto()).map(|h| (h - mbp(ka.bs) - mbp(ka.be)).max(0.0))).filter(|_| sp[0].is_none()) {
                kp.ax[0].tracks = t
            }
            self.col_contrib(ks, &kp, w, &mut c, 0, e, n, ngap, kg[0])
        } else {
            // Its columns: the parent's, or its own
            let (cols, cg) = match self.sub_of(k).filter(|_| i == 0).and_then(|s| s.ax[1].clone()) {
                Some(x) => (x.0, x.1),
                None => {
                    let mut c = vec![];
                    self.col_contrib(ks, &kp, iw.unwrap_or(0.0), &mut c, 0, (0.0, 0.0), kp.cnt[1] as usize, (kg[1], 0.0), kg[0]);
                    level(&mut c);
                    let g = vec![kg[1]; kp.ax[1].tracks.len()];
                    (tracks(&kp.ax[1].tracks, &c, iw.map_or(Mode::Max, Mode::Def), &g, iw.is_some(), 0.0, &[]), kg[1])
                }
            };
            self.row_contrib(k, &kp, iw.unwrap_or(0.0), &cols, cg, &mut c, e, n, ngap)
        }
        // Each edge counts in its track, even without a child in it
        let (e0, e1) = (x + edge.0, y + edge.1);
        for (at, t) in if n == 1 { vec![(0, e0 + e1)] } else { vec![(0, e0), (n - 1, e1)] } {
            out.push(C { s: base + s + at, n: 1, min: t, minc: t, maxc: t, j: None, pad: 0.0, deep: true, hard: false })
        }
        for mut x in c {
            if back {
                x.s = n.saturating_sub(x.s + x.n);
                x.j = x.j.map(|j| (n as i32 - 1 - j.0, !j.1, j.2))
            }
            x.s += base + s;
            x.j = x.j.map(|j| (j.0 + (base + s) as i32, j.1, j.2));
            x.deep = true;
            out.push(x)
        }
    }
    /// Height contributions of the children of subgrid `b`, at the widths `cols`.
    #[allow(clippy::too_many_arguments)]
    fn row_contrib(&self, b: &B, pl: &Placed, w: f32, cols: &[f32], cg: f32, out: &mut Vec<C>, edge: (f32, f32), cnt: usize, gap: (f32, f32)) {
        let st = &b.st;
        let a = Ax::of(st);
        for g in &pl.items {
            let k = &g.b;
            let (s, m) = (g.s[1] as usize, g.n[1] as usize);
            let aw = cols.iter().skip(s).take(m).sum::<f32>() + cg * (m as f32 - 1.0);
            let (rs, rn) = (g.s[0] as usize, g.n[0] as usize);
            let (es, ee) = (if rs == 0 { edge.0 } else { -gap.1 }, if rs + rn == cnt { edge.1 } else { -gap.1 });
            self.set_sub(st, pl, g, w, Some((cols, &vec![cg; cols.len()])), None, [&[], &[]]);
            if takes(&k.st, st, 0) {
                self.descend(st, pl, g, 0, w, Some(aw), out, 0, (es, ee), gap);
                continue;
            }
            let im = self.margin(&k.st, aw);
            let fill = takes(&k.st, st, 1) || sz(&k.st, st.wm.vertical()).is_auto() && !k.is_repl();
            let f = self.lay_item(st, k, aw, None, fill.then(|| (aw - sum(&im, a.is, a.ie)).max(0.0)), None, false, false);
            let m = sum(&im, a.bs, a.be);
            let h = f.bs(st.wm) + m;
            let (h, hmax) = self.across(k, st, aw, None, m).unwrap_or((h, h));
            let (h, hmax) = (h + es + ee, hmax + es + ee);
            let j = self.grid_joint(pl, g, st, false, Some(&f), aw).map(|j| (j.0, j.1, j.2 + if j.1 { ee } else { es }));
            out.push(C { s: rs, n: rn, min: h, minc: h, maxc: hmax, j, pad: 0.0, deep: false, hard: false })
        }
    }
    /// Gives a subgrid its parent's tracks: columns, and rows when they are known.
    #[allow(clippy::too_many_arguments)]
    fn set_sub(&self, st: &Style, pl: &Placed, g: &Gi, cw: f32, cols: Option<(&[f32], &[f32])>, rows: Option<(&[f32], &[f32])>, base: [&[Joint]; 2]) {
        let ks = &g.b.st;
        if !takes(ks, st, 0) && !takes(ks, st, 1) {
            return;
        }
        let a = Ax::of(st);
        let kg = self.gaps(ks, cw, None);
        let (kb, kp, km) = (self.border(&g.b), self.padding(&g.b, cw), self.margin(ks, cw));
        self.mmc.borrow_mut().remove(&g.b.id);
        let mut m = self.grid_sub.borrow_mut();
        let e = m.entry(g.b.id).or_default();
        e.ver += 1;
        for i in 0..2 {
            let c = along(ks, st, i);
            e.ax[c] = None;
            e.count[c] = takes(ks, st, i).then(|| (g.n[i] as usize, names_for(pl, g, i, against(ks, st, i))));
            e.base[c].clear();
            let Some((sizes, gaps)) = (if i == 1 { cols } else { rows }).filter(|_| takes(ks, st, i)) else { continue };
            let (i0, i1) = if i == 1 { (a.is, a.ie) } else { (a.bs, a.be) };
            let (e0, e1) = (kb[i0] + kp[i0] + km[i0], kb[i1] + kp[i1] + km[i1]);
            let (s, n) = (g.s[i] as usize, g.n[i] as usize);
            let mut v: Vec<f32> = sizes[s.min(sizes.len())..(s + n).min(sizes.len())].to_vec();
            let pg = gaps.get(s).copied().unwrap_or(0.0);
            let own = match [&ks.gap.0, &ks.gap.1][c] {
                Some(g) if g.has_pct() => {
                    let t = v.iter().sum::<f32>() + gaps.iter().skip(s).take(n.saturating_sub(1)).sum::<f32>();
                    g.get((t - e0 - e1).max(0.0))
                }
                Some(_) => kg[c],
                None => pg,
            };
            // The difference between gaps is taken from the neighbouring tracks
            let d = (pg - own) / 2.0;
            let m = v.len();
            for (k, x) in v.iter_mut().enumerate() {
                if k > 0 {
                    *x += d
                }
                if k + 1 < m {
                    *x += d
                }
            }
            if let Some(x) = v.first_mut() {
                *x -= e0
            }
            if let Some(x) = v.last_mut() {
                *x -= e1
            }
            let back = against(ks, st, i);
            if back {
                v.reverse()
            }
            e.lack[c] = v.iter().map(|x| (-x).max(0.0)).collect();
            v.iter_mut().for_each(|x| *x = x.max(0.0));
            let (s, n) = (s as i32, n as i32);
            e.base[c].extend(base[i].iter().filter(|j| j.0 >= s && j.0 < s + n).map(|j| {
                let t = j.0 - s;
                let x = j.2 - if j.1 { if t == n - 1 { e1 } else { -d } } else if t == 0 { e0 } else { -d };
                if back { (n - 1 - t, !j.1, x) } else { (t, j.1, x) }
            }));
            e.ax[c] = Some((v, own, names_for(pl, g, i, back)))
        }
    }
    /// Shared baseline of a child on one of the axes: (track, side, distance to the edge of that side).
    fn grid_joint(&self, pl: &Placed, g: &Gi, p: &Style, inline: bool, f: Option<&Frag>, aw: f32) -> Option<(i32, bool, f32)> {
        let (k, a, i) = (&g.b, Ax::of(p), inline as usize);
        let ks = &k.st;
        if takes(ks, p, i) {
            return None;
        }
        let al = match (if inline { ks.js.k } else { ks.as_.k }, inline) {
            (Al::Auto, true) => p.ji.k,
            (Al::Auto, false) => p.ai.k,
            (x, _) => x,
        };
        // A percentage size of a track that depends on its content: no sharing
        let soft = |t: &Track| !matches!((&t.min, &t.max), (Ts::Len(_), Ts::Len(_)));
        if matches!(sz(ks, p.wm.vertical() == inline), Size::Len(l) if l.has_pct()) && pl.ax[i].tracks.iter().skip(g.s[i] as usize).take(g.n[i] as usize).any(soft) {
            return None;
        }
        let (b0, b1) = if inline { (a.is, a.ie) } else { (a.bs, a.be) };
        if !matches!(al, Al::Baseline | Al::LastBaseline) || ks.margin[b0].is_auto() || ks.margin[b1].is_auto() {
            return None;
        }
        let own;
        let f = match f {
            Some(f) => f,
            None => {
                own = self.lay_item(p, k, aw, None, None, None, false, false);
                &own
            }
        };
        let ma = self.margin(ks, aw);
        let (d, far) = self.joint(f, k, p, inline, al == Al::LastBaseline);
        let len = if inline { f.is(p.wm) } else { f.bs(p.wm) };
        Some(if far { (g.s[i] + g.n[i] - 1, true, ma[b1] + len - d) } else { (g.s[i], false, ma[b0] + d) })
    }
    /// Width bounds of a grid with automatic repetition that only its container makes known.
    pub fn grid_lim(&self, b: &Bx, cs: &Cs, pb: f32, m: f32, wide: bool) -> Option<(f32, f32)> {
        let st = &b.st;
        if !st.display.is_grid() || !st.tcols.list.iter().any(|x| matches!(x, Tl::Repeat(k, _) if *k <= 0)) {
            return None;
        }
        let v = st.wm.vertical();
        let far = |s: &Size| matches!(s, Size::Len(l) if l.has_pct()) || matches!(s, Size::Stretch);
        let (hi, lo) = (sz_max(st, v), sz_min(st, v));
        let g = |s: &Size, t: &Size| {
            if wide && far(s) {
                return self.is_of(b, s, cs, pb, m).map(|w| (w - pb).max(0.0));
            }
            // Share of the container's height, transferred through the aspect ratio
            let (r, bb) = self.ratio(b).filter(|_| far(t))?;
            let h = self.bs_of(b, t, cs, None)?;
            Some((self.ratio_is(b, h, r, bb, &self.border(b), &self.padding(b, cs.mp)) - pb).max(0.0))
        };
        let (hi, lo) = (g(hi, sz_max(st, !v)), g(lo, sz_min(st, !v)));
        if hi.is_none() && lo.is_none() {
            return None;
        }
        Some(self.mm_grid_in(b, hi, lo))
    }
    pub fn mm_grid(&self, b: &Bx) -> (f32, f32) {
        self.mm_grid_in(b, None, None)
    }
    pub fn mm_grid_in(&self, b: &Bx, hi: Option<f32>, lo: Option<f32>) -> (f32, f32) {
        let st = &b.st;
        let g = self.gaps(st, 0.0, None);
        let sub = self.sub_of(b);
        if let Some((v, gap, _)) = sub.as_ref().and_then(|s| s.ax[1].as_ref()) {
            let t = v.iter().sum::<f32>() + gap * (v.len() as f32 - 1.0).max(0.0);
            return (t, t);
        }
        // Rows received from the parent: their number and names change the place of the children
        let rows = sub.as_ref().and_then(|s| s.ax[0].as_ref());
        let g = [rows.map_or(g[0], |r| r.1), g[1]];
        let count = sub.as_ref().and_then(|s| s.count[0].as_ref());
        let lim = |s: &Size| match s {
            Size::Len(l) if !l.has_pct() => {
                let (a, bo, pa) = (Ax::of(st), self.border(b), self.padding(b, 0.0));
                Some((l.get(0.0) - if st.border_box { sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie) } else { 0.0 }).max(0.0))
            }
            _ => None,
        };
        let v = st.wm.vertical();
        // A height bound goes through the aspect ratio
        let via = |s: &Size| match (s, self.ratio(b)) {
            (Size::Len(l), Some((r, bb))) if !l.has_pct() => {
                let (a, bo, pa) = (Ax::of(st), self.border(b), self.padding(b, 0.0));
                let h = l.get(0.0) + if st.border_box { 0.0 } else { sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be) };
                Some((self.ratio_is(b, h, r, bb, &bo, &pa) - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie)).max(0.0))
            }
            _ => None,
        };
        let most = hi.or(lim(sz_max(st, v))).or_else(|| via(sz_max(st, !v)));
        let least = lo.or(lim(sz_min(st, v))).filter(|x| *x > 0.0).or_else(|| via(sz_min(st, !v))).filter(|x| *x > 0.0);
        let mut pl = self.grid_place(b, [None, most.or(least)], g, [false, most.is_none()], [count.map(|r| r.0), None], [count.map(|r| &r.1), None]);
        if let Some(r) = rows {
            pl.ax[0].tracks = given(&r.0)
        } else if let Some(t) = self.known_rows(b, &pl, g[0], None) {
            pl.ax[0].tracks = t
        }
        let mut c = vec![];
        self.col_contrib(st, &pl, 0.0, &mut c, 0, (0.0, 0.0), pl.cnt[1] as usize, (g[1], 0.0), g[0]);
        level(&mut c);
        let tr = &pl.ax[1].tracks;
        let f = |m, c: &[C]| {
            let mut gp = vec![g[1]; tr.len()];
            let fit = collapse(&pl, 1, &mut gp);
            let r = tracks(tr, c, m, &gp, false, 0.0, &fit);
            r.iter().sum::<f32>() + total_gap(&gp, r.len())
        };
        let (x, y) = (f(Mode::Min, &c), f(Mode::Max, &c));
        if sub.is_none() && self.by_rows(b, &pl, g[0]) {
            // Same second pass as layout: the rows found at this width give the columns again
            let (a, bo, pa) = (Ax::of(st), self.border(b), self.padding(b, 0.0));
            let pb = sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie);
            let again = |w: f32, m: Mode| {
                self.grid(b, &Cs { fw: Some(w + pb), ..Cs::new(w + pb, None) });
                let rows = given(&std::mem::take(&mut *self.rows1.borrow_mut()));
                if rows.len() != pl.ax[0].tracks.len() {
                    return w;
                }
                let mut pl = self.grid_place(b, [None, most.or(least)], g, [false, most.is_none()], [None, None], [None, None]);
                pl.ax[0].tracks = rows;
                let mut c = vec![];
                self.col_contrib(st, &pl, 0.0, &mut c, 0, (0.0, 0.0), pl.cnt[1] as usize, (g[1], 0.0), g[0]);
                level(&mut c);
                f(m, &c)
            };
            return (again(x, Mode::Min), again(y, Mode::Max));
        }
        (x, y)
    }
    pub fn grid(&self, b: &Bx, cs: &Cs) -> Frag {
        let st = &b.st;
        let a = Ax::of(st);
        let wm = st.wm;
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let w = self.isize(b, cs);
        let cw = (w - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie)).max(0.0);
        let (top, bot, start) = (bo[a.bs] + pa[a.bs], bo[a.be] + pa[a.be], bo[a.is] + pa[a.is]);
        let hdef = self.bsize_def(b, cs).map(|h| (h - top - bot).max(0.0)).or_else(|| self.ratio(b).filter(|_| !b.is_repl()).map(|(r, bb)| (self.ratio_bs(b, w, r, bb, &bo, &pa) - top - bot).max(0.0))).or_else(|| (if wm.vertical() { st.ci_size.0 } else { st.ci_size.1 }).flatten().filter(|_| st.contain & 1 != 0));
        let hmin = (self.clamp_bs(b, 0.0, cs, None) - top - bot).max(0.0);
        let hmax = {
            let m = self.clamp_bs(b, 1e7, cs, None);
            if m < 1e6 { Some((m - top - bot).max(0.0)) } else { None }
        };
        let gap = self.gaps(st, cw, hdef);
        let sub = self.sub_of(b).unwrap_or_default();
        let sp = [sub.ax[0].as_ref().map(|x| x.0.len()), sub.ax[1].as_ref().map(|x| x.0.len())];
        let (ha, least) = match (hdef, hmax, hmin) {
            (Some(h), ..) => (Some(h), false),
            (_, Some(m), _) => (Some(m), false),
            (_, _, m) if m > 0.0 => (Some(m), true),
            _ => (None, false),
        };
        let pl = self.grid_place(b, [ha, Some(cw)], gap, [least, false], sp, [sub.ax[0].as_ref().map(|x| &x.2), sub.ax[1].as_ref().map(|x| &x.2)]);
        let mut pl = pl;
        let mut gap = gap;
        for i in 0..2 {
            if let Some(x) = &sub.ax[i] {
                pl.ax[i].tracks = given(&x.0);
                gap[i] = x.1
            }
        }
        let lanes = matches!(st.display, Disp::GridLanes | Disp::InlineGridLanes);
        // Columns
        let nc = pl.ax[1].tracks.len();
        let nr = pl.ax[0].tracks.len();
        let mut gc = vec![gap[1]; nc];
        let mut gr = vec![gap[0]; nr];
        let str_ = |x: Align| matches!(x.k, Al::Normal | Al::Stretch);
        // Shared baselines: all of them, and those that come from subgrids
        let (mut all, mut deep) = ([vec![], vec![]], [vec![], vec![]]);
        for i in 0..2 {
            if sub.ax[i].is_some() {
                all[i] = sub.base[i].clone();
                deep[i] = sub.base[i].clone()
            }
        }
        let gather = |c: &[C]| -> (Vec<Joint>, Vec<Joint>) { (c.iter().filter_map(|c| c.j).collect(), c.iter().filter(|c| c.deep).filter_map(|c| c.j).collect()) };
        let mut second = None;
        let cols = match &sub.ax[1] {
            Some(x) => {
                gc = vec![x.1; nc];
                x.0.clone()
            }
            None => {
                let mut c = vec![];
                let mut all_rows = self.known_rows(b, &pl, gap[0], hdef).filter(|_| sub.ax[0].is_none() && hdef.is_some());
                let seen = self.guess.borrow_mut().take_if(|x| x.0 == b.id);
                second = seen.as_ref().map(|x| x.2);
                if let Some(x) = seen.filter(|_| all_rows.is_none()) {
                    all_rows = Some(given(&x.1))
                }
                if let Some(t) = &mut all_rows {
                    std::mem::swap(&mut pl.ax[0].tracks, t)
                }
                self.col_contrib(st, &pl, cw, &mut c, 0, (0.0, 0.0), nc, (gap[1], 0.0), gap[0]);
                if let Some(t) = all_rows {
                    pl.ax[0].tracks = t
                }
                (all[1], deep[1]) = gather(&c);
                level(&mut c);
                let fit = collapse(&pl, 1, &mut gc);
                tracks(&pl.ax[1].tracks, &c, Mode::Def(cw), &gc, str_(st.jc), 0.0, &fit)
            }
        };
        let mut jc = st.jc;
        jc.k = match jc.k {
            Al::Left => if st.rtl() { Al::End } else { Al::Start },
            Al::Right => if st.rtl() { Al::Start } else { Al::End },
            x => x,
        };
        let real = |g: &[f32], i: usize, n: usize| -> Vec<(f32, f32)> {
            let _ = (g, i, n);
            vec![]
        };
        let _ = real;
        let pos = |sizes: &[f32], gaps: &[f32], al: Align, space: f32, ax: usize| -> Vec<(f32, f32)> {
            let t = sizes.iter().sum::<f32>() + total_gap(gaps, sizes.len());
            let gone = collapse(&pl, ax, &mut gaps.to_vec());
            let live = sizes.len() - gone.len();
            let mut seen = 0;
            let (mut x, g) = spread(al, space - t, live, false, true);
            let mut v = vec![];
            for (i, s) in sizes.iter().enumerate() {
                v.push((x, *s));
                let ok = !gone.contains(&i);
                seen += ok as usize;
                x += s + if i + 1 < sizes.len() { gaps[i] } else { 0.0 } + if ok && seen < live { g } else { 0.0 }
            }
            v
        };
        let early = |mut v: Vec<(f32, f32)>, i: usize| {
            if sub.ax[i].is_some() {
                let mut t = 0.0;
                for (p, l) in v.iter_mut().zip(&sub.lack[i]) {
                    p.0 -= t;
                    t += l
                }
            }
            v
        };
        let cp = early(pos(&cols, &gc, if sub.ax[1].is_some() { al(Al::Start) } else { jc }, cw, 1), 1);
        let area = |p: &[(f32, f32)], s: usize, n: usize| -> (f32, f32) {
            if p.is_empty() {
                return (0.0, 0.0);
            }
            let s = s.min(p.len() - 1);
            let e = (s + n - 1).min(p.len() - 1);
            (p[s].0, p[e].0 + p[e].1 - p[s].0)
        };
        if lanes {
            return self.lanes(b, cs, &pl, &cp, w, top, bot, start, gap[0]);
        }
        // Rows
        // A subgrid always fills its area along the tracks it receives
        let held = |k: &Bx, inline: bool| {
            takes(&k.st, st, inline as usize)
        };
        let known = std::cell::Cell::new(false);
        let self_al = |k: &Bx, inline: bool| -> Align {
            let ks = &k.st;
            if held(k, inline) {
                return al(Al::Stretch);
            }
            let mut x = if inline { if ks.js.k == Al::Auto { st.ji } else { ks.js } } else if ks.as_.k == Al::Auto { st.ai } else { ks.as_ };
            if matches!(x.k, Al::Normal | Al::Auto) {
                let ratio = self.ratio(k).is_some();
                let other = if ks.as_.k == Al::Auto { st.ai.k } else { ks.as_.k };
                let row = || k.is_repl() || k.st.scrolls() && hdef.is_some() || pl.items.iter().find(|g| std::ptr::eq(&*g.b, k)).is_none_or(|g| fixed_area(&pl, g, 0.0).is_some());
                if inline && ratio && other == Al::Stretch && sz(ks, !wm.vertical()).is_auto() && row() {
                    // Stretched in height only, in a fixed row: the width follows
                    return al(Al::Start);
                }
                if !inline && ratio && !k.is_repl() && sz(ks, wm.vertical()).is_auto() && sz(ks, !wm.vertical()).is_auto() {
                    // The width is not stretched: the height is
                    let j = if ks.js.k == Al::Auto { st.ji.k } else { ks.js.k };
                    x.k = if matches!(j, Al::Normal | Al::Auto | Al::Stretch) { Al::Start } else { Al::Stretch };
                    return x;
                }
                x.k = if k.is_repl() || ratio && {
                    let v = wm.vertical();
                    // A percentage of a row not known yet means auto
                    let auto = |s: &Size| s.is_auto() || !k.is_repl() && matches!(s, Size::Min | Size::Max | Size::Fit) || !known.get() && matches!(s, Size::Len(l) if l.has_pct());
                    !(sz(ks, v).is_auto() && auto(sz(ks, !v))) || !inline
                } { Al::Start } else { Al::Stretch }
            }
            x
        };
        let kid_ma = |k: &Bx, aw: f32| self.margin(&k.st, aw);
        let v = wm.vertical();
        // Width imposed by stretching
        let fi = |k: &B, aw: f32, ah: Option<f32>| -> Option<f32> {
            let ks = &k.st;
            let al = self_al(k, true);
            if held(k, true) || al.k == Al::Stretch && sz(ks, v).is_auto() && !ks.margin[a.is].is_auto() && !ks.margin[a.ie].is_auto() {
                let ma = kid_ma(k, aw);
                let (bo, pa) = (self.border(k), self.padding(k, aw));
                let pb = sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie);
                let mut x = (aw - sum(&ma, a.is, a.ie)).max(0.0);
                if held(k, true) {
                    return Some(x.max(pb));
                }
                // Default stretching: the height bounds go through the aspect ratio
                let ja = if ks.js.k == Al::Auto { st.ji.k } else { ks.js.k };
                if ja == Al::Normal && ks.wm.vertical() == v {
                    x = self.carried(k, x, &self.child_cs(st, ks, aw, ah, None), &bo, &pa, pb)
                }
                if let Some(m) = self.item_size(st, k, sz_max(ks, v), true, Some(aw), aw, Some(aw)) {
                    x = x.min(m)
                }
                if let Some(m) = self.item_size(st, k, sz_min(ks, v), true, Some(aw), aw, Some(aw)) {
                    x = x.max(m)
                }
                return Some(x.max(pb));
            }
            None
        };
        let mut rows: Vec<f32>;
                let mut ih;
        match &sub.ax[0] {
            Some(x) => {
                gr = vec![x.1; nr];
                rows = x.0.clone();
                for g in &pl.items {
                    self.set_sub(st, &pl, g, cw, Some((&cols, &gc)), None, [&all[0], &all[1]])
                }
                ih = rows.iter().sum::<f32>() + total_gap(&gr, nr)
            }
            None => {
                // Heights of the children at the width of their area
                let mut c: Vec<C> = vec![];
                let fit = collapse(&pl, 0, &mut gr);
                for g in &pl.items {
                    self.set_sub(st, &pl, g, cw, Some((&cols, &gc)), None, [&[], &all[1]]);
                    let (s, n) = (g.s[0] as usize, g.n[0] as usize);
                    let aw = area(&cp, g.s[1] as usize, g.n[1] as usize).1;
                    let k = &g.b;
                    let ks = &k.st;
                    if takes(ks, st, 0) {
                        self.descend(st, &pl, g, 0, cw, Some(aw), &mut c, 0, (0.0, 0.0), (gap[0], 0.0));
                        continue;
                    }
                    let ma = kid_ma(k, aw);
                    let m = sum(&ma, a.bs, a.be);
                    // Fixed rows: the height of the area is known
                    let ahd = {
                        let t = &pl.ax[0].tracks;
                        let mut tot = Some(0.0);
                        for i in s..(s + n).min(t.len()) {
                            tot = match (&t[i].min, &t[i].max, tot) {
                                (Ts::Len(x), Ts::Len(y), Some(z)) if x == y && !fit.contains(&i) => x.opt(hdef).map(|x| z + x + if i > s { gap[0] } else { 0.0 }),
                                _ => None,
                            }
                        }
                        tot
                    };
                    let f = self.lay_item(st, k, aw, ahd, fi(k, aw, ahd), None, false, false);
                    let h = f.bs(wm) + m;
                    let across = self.across(k, st, aw, ahd, m);
                    let (h, hmax) = across.unwrap_or((h, h));
                    let (bo, pa) = (self.border(k), self.padding(k, aw));
                    let mbp = sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be) + m;
                    let h0_auto = sz(ks, !v).is_auto() || *sz(ks, !v) == Size::Fit || ahd.is_none() && matches!(sz(ks, !v), Size::Len(l) if l.has_pct());
                    let min = if h0_auto {
                        match sz_min(ks, !v) {
                            Size::Auto if ks.scrolls() || loose(&pl, 0, s, n) => mbp,
                            Size::Auto | Size::Min | Size::Max | Size::Fit | Size::Content => h,
                            z => self.item_size(st, k, z, false, None, aw, None).map(|x| x + m).unwrap_or(mbp),
                        }
                    } else {
                        h
                    };
                    let j = self.grid_joint(&pl, g, st, false, Some(&f), aw);
                    c.push(C { s, n, min, minc: h, maxc: hmax, j, pad: mbp, deep: false, hard: !h0_auto || !sz_min(ks, !v).is_auto() })
                }
                // Shared baselines
                (all[0], deep[0]) = gather(&c);
                level(&mut c);
                let t = &pl.ax[0].tracks;
                match hdef {
                    Some(h) => {
                        rows = tracks(t, &c, Mode::Def(h), &gr, str_(st.ac), 0.0, &fit);
                        ih = h
                    }
                    None => {
                        rows = tracks(t, &c, Mode::Rows, &gr, false, hmin, &fit);
                        let tot = rows.iter().sum::<f32>() + total_gap(&gr, nr);
                        let tot = if tot == 0.0 && self.typed(b) { self.lh(st) } else { tot };
                        let h = (self.bsize(b, cs, w, tot + top + bot) - top - bot).max(0.0);
                        ih = h;
                        let pct = t.iter().any(|t| [&t.min, &t.max].iter().any(|x| matches!(x, Ts::Len(l) if l.has_pct())));
                        // Shares whose sum is not 1 are computed again on the height found
                        let parts: f32 = t.iter().map(|t| if let Ts::Fr(f) = t.max { f } else { 0.0 }).sum();
                        if pct || h > tot + 0.01 || parts > 0.0 && (parts < 1.0 || h < tot - 0.01) {
                            rows = tracks(t, &c, Mode::Def(h), &gr, str_(st.ac), 0.0, &fit)
                        }
                    }
                }
            }
        }
        if second.is_none() && hdef.is_none() && sub.ax[0].is_none() && sub.ax[1].is_none() {
            // A child stretched by its row can get another width from it: the columns are redone with these rows
            if self.by_rows(b, &pl, gap[0]) {
                self.rows1.borrow_mut().clone_from(&rows);
                *self.guess.borrow_mut() = Some((b.id, rows.clone(), ih));
                return self.grid(b, cs);
            }
        }
        if cs.fh.is_none() && sub.ax[0].is_none() {
            // Final height of the container
            let tot = rows.iter().sum::<f32>() + total_gap(&gr, nr);
            // The height of the grid stays that of the first pass
            ih = hdef.or(second).unwrap_or(ih.max(0.0));
            let _ = tot;
        }
        let h = match cs.fh {
            Some(h) => h,
            None if hdef.is_some() && self.bsize_def(b, cs).is_none() => {
                let tot = rows.iter().sum::<f32>() + total_gap(&gr, nr);
                self.bsize(b, cs, w, tot + top + bot)
            }
            None if [sz_min(st, !v), sz_max(st, !v)].iter().any(|s| matches!(s, Size::Min | Size::Max | Size::Fit)) => {
                let tot = rows.iter().sum::<f32>() + total_gap(&gr, nr);
                self.bsize(b, cs, w, tot + top + bot)
            }
            None => self.bsize(b, cs, w, ih + top + bot).max(self.quirk_fill(b, cs).unwrap_or(0.0)),
        };
        // Height found: the percentages of the rows and their gaps follow it
        let pct = |t: &Track| [&t.min, &t.max].iter().any(|s| matches!(s, Ts::Len(l) if l.has_pct())) || t.fit.as_ref().is_some_and(|l| l.has_pct());
        if hdef.is_none() && cs.fh.is_none() && sub.ax[0].is_none() && (st.gap.0.as_ref().is_some_and(|g| g.has_pct()) || pl.ax[0].tracks.iter().any(pct)) {
            return self.grid(b, &Cs { fh: Some(h), fdef: true, ..*cs });
        }
        let ih = (h - top - bot).max(0.0);
        let mut rp = early(pos(&rows, &gr, if sub.ax[0].is_some() { al(Al::Start) } else { st.ac }, ih, 0), 0);
        let rp0 = rp.clone();
        known.set(true);
        let mut asm = Asm::new(st);
        let mut fb: Vec<(i32, i32, f32, bool)> = vec![];
        let mut joints = [vec![], vec![]];
        let mut raw = vec![];
        for g in &pl.items {
            let k = &g.b;
            let ks = &k.st;
            let (ax, aw) = area(&cp, g.s[1] as usize, g.n[1] as usize);
            let (ay, ah) = area(&rp, g.s[0] as usize, g.n[0] as usize);
            self.set_sub(st, &pl, g, cw, Some((&cols, &gc)), Some((&rows, &gr)), [&all[0], &all[1]]);
            let mut ma = kid_ma(k, aw);
            let (ja, aa) = (self_al(k, true), self_al(k, false));
            let fw = fi(k, aw, Some(ah));
            let fh = if held(k, false) {
                let (bo, pa) = (self.border(k), self.padding(k, aw));
                Some((ah - sum(&ma, a.bs, a.be)).max(sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be)))
            } else if aa.k == Al::Stretch && sz(ks, !v).is_auto() && !ks.margin[a.bs].is_auto() && !ks.margin[a.be].is_auto() {
                let (bo, pa) = (self.border(k), self.padding(k, aw));
                let pb = sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be);
                let mut x = (ah - sum(&ma, a.bs, a.be)).max(0.0);
                if let Some(m) = self.item_size(st, k, sz_max(ks, !v), false, Some(ah), aw, Some(ah)) {
                    x = x.min(m)
                }
                if let Some(m) = self.item_size(st, k, sz_min(ks, !v), false, Some(ah), aw, Some(ah)) {
                    x = x.max(m)
                }
                Some(x.max(pb))
            } else {
                None
            };
            let f = self.lay_item(st, k, aw, Some(ah), fw, fh, true, false);
            let (fw, fh) = (f.is(wm), f.bs(wm));
            let place = |room: f32, al: Align, i0: usize, i1: usize, ma: &mut [f32; 4], inline: bool| -> f32 {
                let au = (ks.margin[i0].is_auto(), ks.margin[i1].is_auto());
                if au.0 || au.1 {
                    let r = room.max(0.0);
                    return match au {
                        (true, true) => r / 2.0,
                        (true, false) => r,
                        _ => ma[i0],
                    };
                }
                let k = if al.safe && room < 0.0 { Al::Start } else { al.k };
                let ka = Ax::of(ks);
                let own = ka.is == i0 || ka.bs == i0;
                ma[i0]
                    + match k {
                        Al::Center | Al::AnchorCenter => room / 2.0,
                        Al::End | Al::FlexEnd => room,
                        Al::SelfStart => if own { 0.0 } else { room },
                        Al::SelfEnd => if own { room } else { 0.0 },
                        Al::Left if inline && st.rtl() => room,
                        Al::Right if inline && !st.rtl() => room,
                        _ => 0.0,
                    }
            };
            let x = place(aw - fw - sum(&ma, a.is, a.ie), ja, a.is, a.ie, &mut ma, true);
            let y = place(ah - fh - sum(&ma, a.bs, a.be), aa, a.bs, a.be, &mut ma, false);
            for (i, v) in joints.iter_mut().enumerate() {
                v.push(self.grid_joint(&pl, g, st, i == 1, Some(&f), aw).map(|j| (j, if i == 1 { aw - fw - sum(&ma, a.is, a.ie) } else { ah - fh - sum(&ma, a.bs, a.be) })))
            }
            raw.push((ax + x, ay + y, f))
        }
        // Shared baselines
        for (i, v) in joints.iter().enumerate().filter(|(_, v)| v.iter().any(|j| j.is_some())) {
            let s = crate::flex::shims(&v.iter().map(|j| j.map(|j| j.0)).chain(deep[i].iter().map(|j| Some(*j))).collect::<Vec<_>>());
            for ((r, j), s) in raw.iter_mut().zip(v).zip(s) {
                if let Some((j, room)) = j {
                    let e = if j.1 { room - s } else { s };
                    if i == 1 { r.0 += e } else { r.1 += e }
                }
            }
        }
        for (g, (x, y, f)) in pl.items.iter().zip(raw) {
            let (x, y) = (q(start + x), q(top + y));
            fb.push((g.s[0], g.s[1], y + self.item_base(&f, &g.b, st, true, false), self_al(&g.b, false).k == Al::Baseline));
            asm.v.push((x, y, crate::layout::reuse(&f)))
        }
        // In columns: rows pushed or enlarged
        let mut h = h;
        if let Some(fr) = cs.frag.filter(|_| !st.scrolls() && st.contain & 1 == 0) {
            let fr = (fr.0, fr.1 + top);
            let mut dl = 0f32;
            let n = rp.len();
            let mut grown = vec![0f32; n + 1];
            let orig: Vec<(f32, Rc<Frag>)> = asm.v.iter().map(|k| (k.1, k.2.clone())).collect();
            // Row whose height comes from its content: the break can enlarge it
            let soft = |r: usize| pl.ax[0].tracks.get(r).is_none_or(|t| matches!(t.min, Ts::Auto | Ts::Min | Ts::Max) || hdef.is_none() && cs.fh.is_none() && !matches!(t.max, Ts::Len(_)));
            let mut loose: Vec<usize> = vec![];
            let mut seq: Vec<crate::brk::Seq> = vec![];
            let mut early: Vec<usize> = if cs.tail && n > 1 { vec![n - 1] } else { vec![] };
            let mut r = 0;
            while r < n {
                let at = |i: i32| pl.items.iter().filter(|g| (if i == 0 { g.s[0] } else { g.s[0] + g.n[0] }) as usize == r).map(|g| crate::brk::edge(&g.b, i == 0)).fold((false, false), |a, b| (a.0 || b.0, a.1 || b.1));
                let (eb, ea) = (at(0), at(1));
                let must = eb.0 || ea.0 || early.contains(&r);
                let s0 = rp0[r].0;
                let g0 = if r > 0 { (s0 - rp0[r - 1].0 - rp0[r - 1].1).max(0.0).min(if sub.ax[0].is_some() { f32::MAX } else { gap[0] }) } else { 0.0 };
                // An item that spans this gap carries it into the next column
                let subg = |k: &Bx| k.st.display.is_grid() && k.st.trows.subgrid;
                let over = |sub: bool| pl.items.iter().any(|g| subg(&g.b) == sub && (g.s[0] as usize) < r && r < (g.s[0] + g.n[0]) as usize);
                // The neighbours of a spanning item move up to the break, the tracks stay
                let p = s0 + dl - g0;
                let lift = if g0 > 0.0 && (over(true) || over(false)) && crate::brk::within(fr, p) == 0.0 && fr.1 + p > 0.01 { g0 } else { 0.0 };
                let g0 = if over(true) || over(false) { 0.0 } else { g0 };
                let mut dl_ = dl;
                crate::brk::skip_gap(fr, s0, g0, must, false, &mut dl_);
                dl = dl_;
                let mine: Vec<usize> = (0..pl.items.len()).filter(|z| pl.items[*z].s[0] as usize == r).collect();
                let lay_all = |dl: f32| -> Vec<(usize, f32, f32, Rc<Frag>)> {
                    mine.iter().map(|z| {
                        let g = &pl.items[*z];
                        let k = &g.b;
                        let (_, aw) = area(&cp, g.s[1] as usize, g.n[1] as usize);
                        let (_, ah) = area(&rp0, g.s[0] as usize, g.n[0] as usize);
                        let old = orig[*z].1.clone();
                        let y0 = orig[*z].0 - top + dl - lift;
                        let sub_ = k.st.display.is_grid() && k.st.trows.subgrid;
                        let auto = sz(&k.st, !v).is_auto() && !sub_;
                        let hard = (g.s[0]..g.s[0] + g.n[0]).all(|r| !soft(r as usize));
                        let auto = auto && !(hard && self_al(k, false).k == Al::Stretch);
                        let str_ = self_al(k, false).k == Al::Stretch && !k.st.margin[a.bs].is_auto() && !k.st.margin[a.be].is_auto();
                        let (fw, fh) = (old.is(wm), old.bs(wm) + if str_ && sz(&k.st, !v).is_auto() && !sub_ { lift } else { 0.0 });
                        let (y, f) = self.lay_brk(k, wm, fr, y0, fh, auto, str_, &old, &|b, at| {
                            self.item_frag.set(at);
                            self.lay_item(st, k, aw, Some(ah), Some(fw), b, true, false)
                        });
                        (*z, y0, y, f)
                    }).collect()
                };
                let was = self.loose.replace(loose.contains(&r));
                let mut l = lay_all(dl);
                if l.iter().any(|x| x.2 > x.1 + 0.01 && crate::brk::within(fr, s0 + dl) > 0.0) {
                    // A child does not fit: the whole row goes to the next column
                    dl = Self::next_col(fr, s0 + dl) - s0;
                    l = lay_all(dl)
                }
                self.loose.set(was);
                rp[r].0 = s0 + dl;
                // Unbreakable items taller than their column only take its height there: the row gets shorter
                let mut less = 0f32;
                if soft(r) && hdef.is_none() && cs.fh.is_none() && !pl.items.iter().any(|g| g.n[0] > 1 && g.s[0] as usize <= r && r < (g.s[0] + g.n[0]) as usize) && l.iter().any(|x| self.mono(&pl.items[x.0].b, wm) || x.3.kids.iter().any(|k| k.f.bx.as_ref().is_some_and(|b| self.mono(b, wm)))) {
                    let mut e = 0f32;
                    for (z, _, y, f) in &l {
                        let k = &pl.items[*z].b;
                        let ma = kid_ma(k, cw);
                        let h = if self.mono(k, wm) {
                            crate::brk::taken(fr, *y, f.bs(wm))
                        } else if sz(&k.st, !v).is_auto() {
                            let (_, aw) = area(&cp, pl.items[*z].s[1] as usize, pl.items[*z].n[1] as usize);
                            self.item_frag.set(Some((fr.0, fr.1 + y)));
                            self.lay_item(st, k, aw, None, Some(f.is(wm)), None, true, false).bs(wm)
                        } else {
                            f.bs(wm)
                        };
                        e = e.max(y + h + ma[a.be])
                    }
                    less = (rp0[r].0 + rp0[r].1 + dl - e).max(0.0);
                    if less > 0.02 {
                        // Stretched ones follow the new height
                        for x in l.iter_mut() {
                            let k = &pl.items[x.0].b;
                            if !self.solid2(k, wm) && self_al(k, false).k == Al::Stretch && sz(&k.st, !v).is_auto() {
                                let (_, aw) = area(&cp, pl.items[x.0].s[1] as usize, pl.items[x.0].n[1] as usize);
                                self.item_frag.set(Some((fr.0, fr.1 + x.2)));
                                x.3 = self.lay_item(st, k, aw, None, Some(x.3.is(wm)), Some((e - x.2 - kid_ma(k, cw)[a.be]).max(0.0)), true, false)
                            }
                        }
                    } else {
                        less = 0.0
                    }
                }
                for (z, _, y, f) in l {
                    let g = &pl.items[z];
                    let e = ((g.s[0] + g.n[0]) as usize).clamp(r + 1, n);
                    let k = &g.b;
                    let mb = kid_ma(k, cw)[a.be];
                    let over = y + f.bs(wm) + mb - (rp0[e - 1].0 + rp0[e - 1].1 + dl);
                    if f.bs(wm) > orig[z].1.bs(wm) + 0.01 || y > orig[z].0 - top + dl + 0.01 {
                        grown[e - 1] = grown[e - 1].max(over)
                    }
                    asm.v[z].1 = top + y;
                    asm.v[z].2 = f
                }
                if less > 0.0 {
                    grown[r] = -less
                }
                rp[r].1 = rp0[r].1 + if less > 0.0 { -less } else { grown[r].max(0.0) };
                dl += rp[r].1 - rp0[r].1;
                seq.push((rp[r].0, eb.1 || ea.1, must, false));
                if let Some((j, _)) = crate::brk::back(&seq, fr).filter(|j| !early.contains(&j.0)) {
                    early.push(j);
                    seq.clear();
                    self.short.set(self.short.get().min(rp[r].1));
                    grown.fill(0.0);
                    dl = 0.0;
                    r = 0;
                    continue;
                }
                if crate::brk::viol(&seq, fr) && !loose.contains(&r) {
                    // Better too few lines than a break to avoid
                    loose.push(r);
                    seq.clear();
                    grown.fill(0.0);
                    dl = 0.0;
                    r = 0;
                    continue;
                }
                if crate::brk::viol(&seq, fr) {
                    self.tied.set(true)
                }
                r += 1
            }
            // Stretched children follow their enlarged rows
            for (z, g) in pl.items.iter().enumerate() {
                let k = &g.b;
                let (_, o) = area(&rp0, g.s[0] as usize, g.n[0] as usize);
                let (_, ah) = area(&rp, g.s[0] as usize, g.n[0] as usize);
                let f = &asm.v[z].2;
                if ah > o + 0.01 && self_al(k, false).k == Al::Stretch && sz(&k.st, !v).is_auto() && !self.solid(k) {
                    let (_, aw) = area(&cp, g.s[1] as usize, g.n[1] as usize);
                    self.item_frag.set(Some((fr.0, fr.1 + asm.v[z].1 - top)));
                    let fh = (f.bs(wm)).max(ah - sum(&kid_ma(k, aw), a.bs, a.be));
                    asm.v[z].2 = self.lay_item(st, k, aw, Some(ah), Some(f.is(wm)), Some(fh), true, false)
                }
            }
            if dl.abs() > 0.01 && hdef.is_none() && cs.fh.is_none() {
                h = self.bsize(b, cs, w, ih + dl + top + bot)
            } else if dl < -0.01 && sub.ax[0].is_some() {
                h += dl
            }
        }
        let ih = (h - top - bot).max(0.0);
        let base = {
            let r0 = fb.iter().map(|f| f.0).min();
            fb.iter().filter(|f| Some(f.0) == r0).min_by_key(|f| (!f.3, f.1)).map(|f| f.2)
        };
        let lastb = {
            let r1 = fb.iter().map(|f| f.0).max();
            fb.iter().filter(|f| Some(f.0) == r1).max_by_key(|f| f.1).map(|f| f.2)
        };
        // Area targeted by a positioned box; auto = padding edge
        let edge = |ks: &Style, i: usize, p: &[(f32, f32)], lo: f32, hi: f32, o: f32| -> (f32, f32) {
            let find = |g: &GridLine, end: bool| -> Option<i32> {
                if g.is_auto() || g.span {
                    return None;
                }
                let names = &pl.ax[i].names;
                let ln = if let Some(n) = &g.name {
                    let full: Rc<str> = format!("{n}-{}", if end { "end" } else { "start" }).into();
                    let v: Vec<usize> = names.iter().enumerate().filter(|(_, v)| v.contains(n) || (g.n == 0 && v.contains(&full))).map(|x| x.0).collect();
                    let want = if g.n == 0 { 1 } else { g.n };
                    *(if want > 0 { v.get(want as usize - 1) } else { v.len().checked_sub((-want) as usize).and_then(|k| v.get(k)) })? as i32
                } else {
                    let ex = pl.off[i];
                    let tpl = if pl.ax[i].sub { pl.ax[i].tracks.len() as i32 } else { expand(if i == 0 { &st.trows } else { &st.tcols }, if i == 0 { hdef } else { Some(cw) }, gap[i], false, sp[i]).tracks.len().max(if i == 0 { st.areas.len() } else { st.areas.first().map(|r| r.len()).unwrap_or(0) }) as i32 };
                    if g.n > 0 { ex + g.n - 1 } else { ex + tpl + 1 + g.n }
                };
                Some(ln)
            };
            let place = |ln: i32, end: bool| -> Option<f32> {
                if ln == 0 && p.is_empty() {
                    return Some(o);
                }
                if ln < 0 || ln as usize > p.len() || p.is_empty() {
                    return None;
                }
                let ln = ln as usize;
                if pl.ax[i].sub && ln == p.len() {
                    // The last line stays at the inner edge, even if the margins eat the track
                    return Some(o + if i == 1 { cw } else { ih });
                }
                Some(o + if end && ln > 0 || ln == p.len() { p[ln - 1].0 + p[ln - 1].1 } else { p[ln].0 })
            };
            let (gs, ge) = (&ks.gline[i], &ks.gline[i + 2]);
            let (mut s, mut e) = (find(gs, false), find(ge, true));
            // A span is counted from the other edge, if it is given
            let names = &pl.ax[i].names;
            let far = |g: &GridLine, from: i32, d: i32| match &g.name {
                None => from + d * g.n.max(1),
                Some(n) => {
                    let mut left = g.n.max(1);
                    let mut k = from;
                    while left > 0 {
                        k += d;
                        if k < 0 || k as usize >= names.len() || names[k as usize].contains(n) {
                            left -= 1
                        }
                    }
                    k
                }
            };
            if ge.span {
                e = s.map(|s| far(ge, s, 1))
            } else if gs.span {
                s = e.map(|e| far(gs, e, -1))
            }
            let (s, e) = (s.and_then(|l| place(l, false)), e.and_then(|l| place(l, true)));
            let (a, z) = (s.unwrap_or(lo), e.unwrap_or(hi));
            if let (Some(_), Some(_)) = (s, e) {
                if z < a {
                    return (z, a - z);
                }
            }
            (a, (z - a).max(0.0))
        };
        let zone = |ks: &Style| -> (f32, f32, f32, f32) {
            let (x, aw) = edge(ks, 1, &cp, bo[a.is], w - bo[a.ie], start);
            let (y, ah) = edge(ks, 0, &rp, bo[a.bs], h - bo[a.be], top);
            (x, aw, y, ah)
        };
        let holds = |ks: &Style| if ks.pos == Pos::Fixed { Self::fixed_cb(st) } else { Self::abs_cb(st, &FK::Box, false) };
        let owns = |ks: &Style| holds(ks) && ks.gline.iter().any(|g| !g.is_auto());
        let rect = |(x, aw, y, ah): (f32, f32, f32, f32)| {
            let (px, py) = Asm::phys(wm, st.dir, x, y, aw, ah, w, h);
            if v { Rect::new(px, py, ah, aw) } else { Rect::new(px, py, aw, ah) }
        };
        for k in b.kids.iter().filter(|k| k.oof()) {
            let ks = &k.st;
            let (x, aw, y, ah) = zone(ks);
            let (sx, sw, sy, sh) = if holds(ks) { (x, aw, y, ah) } else { (start, cw, top, ih) };
            let at = |al: Align, i0: usize| static_side(al, ks, i0, st.rtl());
            let (ja, aa) = (at(self_al(k, true), a.is), at(self_al(k, false), a.bs));
            let p = |k: u8, s: f32| [0.0, s / 2.0, s][k as usize];
            let mut o = Oof { bx: k.clone(), x: 0.0, y: 0.0, ax: ja, ay: aa, inl: vec![], wm, dir: st.dir, area: None, safe: Default::default() };
            o.area = owns(ks).then(|| rect((x, aw, y, ah)));
            asm.oof.push((sx + p(ja, sw), sy + p(aa, sh), o))
        }
        // Positioned boxes from further down also target the lines of this grid
        for (i, bb, f) in asm.v.iter() {
            let (x, y) = Asm::phys(wm, st.dir, *i, *bb, f.is(wm), f.bs(wm), w, h);
            for o in f.oof.borrow_mut().iter_mut().filter(|o| owns(&o.bx.st)) {
                o.area = Some(rect(zone(&o.bx.st)).off(-x, -y))
            }
        }
        let mut f = self.make(b, FK::Box, w, h, asm, cs, base.map(|x| (x, lastb.unwrap_or(x))));
        // Rules between the tracks
        if crate::gaps::any(st) {
            let it: Vec<_> = pl.items.iter().map(|g| (g.s[1] as usize, g.n[1] as usize, g.s[0] as usize, g.n[0] as usize)).collect();
            let l = crate::gaps::grid(st, &cp, &rp, [gap[1], gap[0]], &it, &crate::gaps::cut(cs.frag.map(|f| (f.0, f.1 + top))), None);
            self.put_bars(&mut f, st, l, start, top)
        }
        f
    }
    /// Masonry columns: each child goes into the shortest column.
    #[allow(clippy::too_many_arguments)]
    fn lanes(&self, b: &Bx, cs: &Cs, pl: &Placed, cp: &[(f32, f32)], w: f32, top: f32, bot: f32, start: f32, gap: f32) -> Frag {
        let st = &b.st;
        let wm = st.wm;
        let n = cp.len().max(1);
        let mut hs = vec![0f32; n];
        let mut asm = Asm::new(st);
        let a = Ax::of(st);
        let mut base = None;
        for g in &pl.items {
            let k = &g.b;
            let sp = (g.n[1] as usize).clamp(1, n);
            let fixed = !k.st.gline[1].is_auto() && !k.st.gline[1].span;
            let at = |s: usize| hs[s..s + sp].iter().copied().fold(0f32, f32::max);
            let mut best = if fixed { (g.s[1] as usize).min(n - sp) } else { 0 };
            if !fixed {
                for s in 1..=n - sp {
                    if at(s) < at(best) - 0.5 {
                        best = s
                    }
                }
            }
            let y = at(best);
            let aw = if cp.is_empty() { 0.0 } else { cp[best + sp - 1].0 + cp[best + sp - 1].1 - cp[best].0 };
            let ma = self.margin(&k.st, aw);
            let auto = sz(&k.st, wm.vertical()).is_auto() && !k.is_repl();
            let f = self.lay_item(st, k, aw, None, auto.then(|| (aw - sum(&ma, a.is, a.ie)).max(0.0)), None, false, false);
            let h = f.bs(wm) + sum(&ma, a.bs, a.be);
            if base.is_none() {
                base = Some(top + y + ma[a.bs] + self.item_base(&f, k, st, true, false))
            }
            // Alignment in the column
            let ks = &k.st;
            let al = if ks.js.k == Al::Auto { st.ji } else { ks.js };
            let room = aw - f.is(wm) - sum(&ma, a.is, a.ie);
            let au = (ks.margin[a.is].is_auto(), ks.margin[a.ie].is_auto());
            let away = if au.0 || au.1 {
                room.max(0.0) * if au.0 && au.1 { 0.5 } else { au.0 as u8 as f32 }
            } else if al.safe && room < 0.0 {
                0.0
            } else {
                let turn = ks.dir != st.dir;
                match al.k {
                    Al::Center => room / 2.0,
                    Al::End | Al::FlexEnd => room,
                    Al::SelfEnd if !turn => room,
                    Al::SelfStart if turn => room,
                    Al::Right if !st.rtl() => room,
                    Al::Left if st.rtl() => room,
                    _ => 0.0,
                }
            };
            asm.v.push((start + cp.get(best).map(|c| c.0).unwrap_or(0.0) + ma[a.is] + away, top + y + ma[a.bs], crate::layout::reuse(&f)));
            for x in &mut hs[best..best + sp] {
                *x = y + h + gap
            }
        }
        let c = (hs.iter().copied().fold(0f32, f32::max) - gap).max(0.0);
        let h = self.bsize(b, cs, w, c + top + bot);
        self.make(b, FK::Box, w, h, asm, cs, base.map(|x| (x, x)))
    }
}
/// Received tracks, already measured.
fn given(v: &[f32]) -> Vec<Track> {
    v.iter().map(|x| Track { min: Ts::Len(LP::Px(*x)), max: Ts::Len(LP::Px(*x)), fit: None, grp: 0 }).collect()
}
/// Line names of the area of a subgrid, in its reading direction.
fn names_for(pl: &Placed, g: &Gi, i: usize, back: bool) -> Names {
    let (s, n, l) = (g.s[i] as usize, g.n[i] as usize, pl.ax[i].names.len());
    let mut v = pl.ax[i].names[s.min(l)..(s + n + 1).min(l)].to_vec();
    for (k, x) in pl.ax[i].lost.iter().enumerate() {
        if let Some(y) = (k + pl.off[i] as usize).checked_sub(s).and_then(|k| v.get_mut(k)) {
            y.extend(x.iter().cloned())
        }
    }
    if back {
        v.reverse()
    }
    v
}
/// True if a child covers several tracks, one of them flexible: its content does not set their minimum.
fn loose(pl: &Placed, ax: usize, s: usize, n: usize) -> bool {
    n > 1 && pl.ax[ax].tracks.iter().skip(s).take(n).any(|t| matches!(t.max, Ts::Fr(_)))
}
/// Height of a child's area when all its rows have a written length.
fn fixed_area(pl: &Placed, g: &Gi, gap: f32) -> Option<f32> {
    let t = &pl.ax[0].tracks;
    let (s, n) = (g.s[0] as usize, g.n[0] as usize);
    let mut h = gap * (n as f32 - 1.0);
    for i in s..s + n {
        match t.get(i).map(|t| (&t.min, &t.max)) {
            Some((Ts::Len(x), Ts::Len(y))) if x == y && !x.has_pct() => h += x.get(0.0),
            _ => return None,
        }
    }
    Some(h)
}
/// Shares space between tracks, in equal parts and without going past the room of each one. Returns what remains.
/// The shares fall on 64ths of a pixel; what rounding leaves goes to the next ones.
fn share(space: f32, mut v: Vec<(usize, f32)>, to: &mut [f32]) -> f32 {
    v.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut left = (space as f64 * 64.0 + 0.01).floor();
    let mut n = v.len() as f64;
    for (i, room) in v {
        let x = (left / n).floor().min((room as f64 * 64.0).round());
        to[i] += (x / 64.0) as f32;
        left -= x;
        n -= 1.0
    }
    (left / 64.0) as f32
}
fn total_gap(g: &[f32], n: usize) -> f32 {
    if n == 0 { 0.0 } else { g[..n - 1].iter().sum() }
}
/// Empty tracks of an auto-fit: they and their gap disappear.
fn collapse(pl: &Placed, i: usize, gaps: &mut [f32]) -> Vec<usize> {
    let Some((s, e)) = pl.ax[i].fit else { return vec![] };
    let n = pl.ax[i].tracks.len();
    let v: Vec<usize> = (s..e).filter(|k| !pl.items.iter().any(|g| (g.s[i] as usize) <= *k && *k < (g.s[i] + g.n[i]) as usize)).collect();
    for k in &v {
        if *k < n {
            gaps[*k] = 0.0
        }
    }
    // The gap before an empty run at the end of the grid disappears too
    let mut k = n;
    while k > 0 && v.contains(&(k - 1)) {
        k -= 1
    }
    if k > 0 && k < n {
        gaps[k - 1] = 0.0
    }
    v
}

/// Track sizes (CSS Grid § 12).
fn tracks(t: &[Track], items: &[C], mode: Mode, gaps: &[f32], stretch: bool, min_total: f32, gone: &[usize]) -> Vec<f32> {
    let n = t.len();
    if n == 0 {
        return vec![];
    }
    let avail = if let Mode::Def(w) = mode { Some(w) } else { None };
    const INF: f32 = f32::MAX;
    #[derive(Clone, Copy, PartialEq, Debug)]
    enum K {
        Fix,
        Auto,
        Min,
        Max,
        Fr,
    }
    let mut base = vec![0f32; n];
    let mut lim = vec![INF; n];
    let mut kmin = vec![K::Fix; n];
    let mut kmax = vec![K::Fix; n];
    let mut fr = vec![0f32; n];
    let mut cap = vec![INF; n];
    for i in 0..n {
        if gone.contains(&i) {
            lim[i] = 0.0;
            continue;
        }
        let x = &t[i];
        kmin[i] = match &x.min {
            Ts::Len(l) => match l.opt(avail) {
                Some(v) => {
                    base[i] = v.max(0.0);
                    K::Fix
                }
                None => K::Auto,
            },
            Ts::Min => K::Min,
            Ts::Max => K::Max,
            _ => K::Auto,
        };
        kmax[i] = match &x.max {
            Ts::Len(l) => match l.opt(avail) {
                Some(v) => {
                    lim[i] = v.max(base[i]);
                    K::Fix
                }
                None => K::Auto,
            },
            Ts::Min => K::Min,
            Ts::Max => K::Max,
            Ts::Fr(f) => {
                fr[i] = *f;
                K::Fr
            }
            Ts::Auto => K::Auto,
        };
        if let Some(l) = &x.fit {
            kmin[i] = K::Auto;
            kmax[i] = K::Max;
            lim[i] = INF;
            base[i] = 0.0;
            if let Some(v) = l.opt(avail) {
                cap[i] = v
            }
        }
    }
    let gsum = |s: usize, e: usize| -> f32 { if e > s + 1 { gaps[s..e - 1].iter().sum() } else { 0.0 } };
    let mut groups: Vec<Vec<&C>> = vec![];
    let mut spans: Vec<usize> = items.iter().filter(|c| (c.s..(c.s + c.n).min(n)).all(|i| kmax[i] != K::Fr)).map(|c| c.n).collect();
    spans.sort();
    spans.dedup();
    for s in spans {
        groups.push(items.iter().filter(|c| c.n == s && (c.s..(c.s + c.n).min(n)).all(|i| kmax[i] != K::Fr)).collect())
    }
    let nf = groups.len();
    let fl: Vec<&C> = items.iter().filter(|c| (c.s..(c.s + c.n).min(n)).any(|i| kmax[i] == K::Fr)).collect();
    if !fl.is_empty() {
        groups.push(fl)
    }
    for (gi, g) in groups.iter().enumerate() {
        let flex = gi >= nf;
        // Limits that became finite at step 3: they stay open at the next one
        let mut opened = vec![false; n];
        // Step: 0 minimum, 1 min-content, 2 max-content, 3 and 4 growth limits
        for step in 0..5 {
            if flex && step > 2 {
                break;
            }
            let hit = |i: usize| -> bool {
                (!flex || kmax[i] == K::Fr)
                    && match step {
                        0 => kmin[i] != K::Fix,
                        1 => matches!(kmin[i], K::Min | K::Max),
                        2 => kmin[i] == K::Max,
                        3 => matches!(kmax[i], K::Auto | K::Min | K::Max),
                        _ => matches!(kmax[i], K::Auto | K::Max),
                    }
            };
            let mut plan = vec![0f32; n];
            let mut inf_was = vec![false; n];
            for c in g {
                let (s, e) = (c.s.min(n), (c.s + c.n).min(n));
                let tr: Vec<usize> = (s..e).filter(|i| hit(*i)).collect();
                if tr.is_empty() {
                    continue;
                }
                let want = match step {
                    0 => match mode {
                        Mode::Def(_) | Mode::Rows => {
                            // The automatic minimum does not go past tracks with a fixed limit
                            let mut m = c.min;
                            if (s..e).all(|i| kmax[i] == K::Fix) {
                                m = m.min(((s..e).map(|i| lim[i]).sum::<f32>() + gsum(s, e)).max(c.pad)).max(0.0)
                            }
                            m
                        }
                        Mode::Min => c.min.min(if (s..e).all(|i| kmax[i] == K::Fix) { ((s..e).map(|i| lim[i]).sum::<f32>() + gsum(s, e)).max(c.pad) } else { INF }).max(0.0),
Mode::Max => c.min.min(if (s..e).all(|i| kmax[i] == K::Fix) { ((s..e).map(|i| lim[i]).sum::<f32>() + gsum(s, e)).max(c.pad) } else { INF }).max(0.0),
                    },
                    1 | 3 => c.minc,
                    _ => {
                        if step == 4 && c.n == 1 && cap[s] < INF { c.maxc.min(cap[s]).max(c.minc) } else { c.maxc }
                    }
                };
                let want = if step == 0 && c.hard { want.max(c.min) } else { want };
                let limits = step >= 3;
                let cur = |i: usize| if limits { if lim[i] == INF { base[i] } else { lim[i] } } else { base[i] };
                let mut space = want - (s..e).map(cur).sum::<f32>() - gsum(s, e);
                if space <= 0.0 && !limits {
                    continue;
                }
                space = space.max(0.0);
                let mut add = vec![0f32; e - s];
                if flex {
                    let f: f32 = tr.iter().map(|i| fr[*i]).sum();
                    for i in &tr {
                        add[i - s] = if f > 0.0 { space * fr[*i] / f } else { space / tr.len() as f32 }
                    }
                } else {
                    // Up to the limits, in equal parts
                    let room = |i: usize| {
                        let l = if limits { if lim[i] == INF || opened[i] { INF } else { lim[i] } } else { lim[i] };
                        let l = if cap[i] < INF && lim[i] == INF { cap[i].max(base[i]) } else { l };
                        (l - cur(i)).max(0.0)
                    };
                    let v: Vec<(usize, f32)> = tr.iter().map(|i| (i - s, room(*i))).collect();
                    space = share(space, v, &mut add);
                    if space > 1e-4 {
                        // Past the limits
                        let b: Vec<usize> = if limits {
                            tr.clone()
                        } else {
                            let v: Vec<usize> = tr.iter().copied().filter(|i| if step == 2 { matches!(kmax[*i], K::Max | K::Auto) } else { kmax[*i] != K::Fix }).collect();
                            if v.is_empty() { tr.clone() } else { v }
                        };
                        share(space, b.iter().map(|i| (i - s, if limits && cap[*i] < INF { (cap[*i] - cur(*i)).max(0.0) } else { INF })).collect(), &mut add);
                    }
                }
                for i in &tr {
                    plan[*i] = plan[*i].max(add[i - s]);
                    if limits && lim[*i] == INF {
                        inf_was[*i] = true
                    }
                }
            }
            if step == 3 {
                opened.clone_from(&inf_was)
            }
            for i in 0..n {
                if step >= 3 {
                    if inf_was[i] {
                        lim[i] = base[i] + plan[i]
                    } else if plan[i] > 0.0 && lim[i] < INF {
                        lim[i] += plan[i]
                    }
                } else {
                    base[i] += plan[i];
                    if lim[i] < base[i] {
                        lim[i] = base[i]
                    }
                }
            }
        }
    }
    for i in 0..n {
        if lim[i] == INF && kmax[i] != K::Fr {
            lim[i] = base[i]
        }
        if cap[i] < INF {
            lim[i] = lim[i].min(cap[i]).max(base[i])
        }
    }
    let gt = total_gap(gaps, n);
    // Grow up to the limits
    match mode {
        Mode::Max | Mode::Rows => {
            for i in 0..n {
                if kmax[i] != K::Fr {
                    base[i] = lim[i].max(base[i])
                }
            }
        }
        Mode::Def(w) => {
            let free = w - gt - base.iter().sum::<f32>();
            let open: Vec<(usize, f32)> = (0..n).filter(|i| kmax[*i] != K::Fr && lim[*i] > base[*i]).map(|i| (i, lim[i] - base[i])).collect();
            if free > 0.0 {
                share(free, open, &mut base);
            }
        }
        _ => {}
    }
    // Flexible tracks
    if fr.iter().any(|f| *f > 0.0) {
        let find = |s: usize, e: usize, space: f32, base: &[f32]| -> f64 {
            let mut inflex: Vec<bool> = (s..e).map(|i| fr[i] == 0.0).collect();
            loop {
                let left = space - (s..e).filter(|i| inflex[i - s]).map(|i| base[i]).sum::<f32>();
                let f: f32 = (s..e).filter(|i| !inflex[i - s]).map(|i| fr[i]).sum::<f32>().max(1.0);
                // A single precision quotient, like Chromium: 1112 / 30 × 30 thus loses a 64th
                let h = (left / f) as f64;
                let mut again = false;
                for i in s..e {
                    if !inflex[i - s] && h as f32 * fr[i] < base[i] - 1e-3 {
                        inflex[i - s] = true;
                        again = true
                    }
                }
                if !again {
                    return h.max(0.0);
                }
            }
        };
        let f = match mode {
            Mode::Def(w) => find(0, n, w - gt, &base),
            Mode::Min => 0.0,
            Mode::Max | Mode::Rows => {
                let mut f = 0f64;
                for i in 0..n {
                    if fr[i] > 0.0 {
                        f = f.max(base[i] as f64 / fr[i].max(1.0) as f64)
                    }
                }
                for c in items {
                    let (s, e) = (c.s.min(n), (c.s + c.n).min(n));
                    if (s..e).any(|i| fr[i] > 0.0) {
                        f = f.max(find(s, e, c.maxc - gsum(s, e), &base))
                    }
                }
                if min_total > 0.0 {
                    let t: f32 = (0..n).map(|i| base[i].max(f as f32 * fr[i])).sum::<f32>() + gt;
                    if t < min_total {
                        f = find(0, n, min_total - gt, &base)
                    }
                }
                f
            }
        };
        // Tracks that nothing separates are rounded together; what remains goes to the next
        let mut cut = vec![false; n + 1];
        for c in items {
            cut[c.s.min(n)] = true;
            cut[(c.s + c.n).min(n)] = true
        }
        // All in single precision, like Chromium: its rare lost 64ths fall at the same widths
        let raw = f as f32 * 64.0;
        let mut left = 0f32;
        let mut done = vec![false; n];
        for i in 0..n {
            if done[i] || fr[i] <= 0.0 {
                continue;
            }
            let mut set = vec![i];
            for j in i + 1..n {
                if cut[j] || t[j].grp >> 12 != t[i].grp >> 12 || t[i].grp == 0 {
                    break;
                }
                if t[j].grp == t[i].grp && base[j] == base[i] {
                    set.push(j);
                    done[j] = true
                }
            }
            let k = set.len();
            let part = raw * (fr[i] * k as f32) + left;
            let whole = part.floor();
            if whole >= base[i] * k as f32 * 64.0 {
                let each = (whole / k as f32).floor();
                for j in &set {
                    base[*j] = each / 64.0
                }
                base[set[k - 1]] = (whole - each * (k - 1) as f32) / 64.0;
                left = part - whole
            }
        }
    }
    // Stretch the auto tracks
    if stretch {
        if let Mode::Def(w) = mode {
            let free = w - gt - base.iter().sum::<f32>();
            let a: Vec<usize> = (0..n).filter(|i| kmax[*i] == K::Auto && !gone.contains(i)).collect();
            if free > 0.0 && !a.is_empty() {
                share(free, a.iter().map(|i| (*i, INF)).collect(), &mut base);
            }
        }
    }
    base.iter().map(|b| q(*b + 0.0005)).collect()
}
