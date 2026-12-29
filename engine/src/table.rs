//! Tables.
use crate::boxes::*;
use crate::geom::Rect;
use crate::layout::*;
use crate::style::*;
use std::rc::Rc;

pub struct Row {
    pub b: B,
    pub sec: usize,
}
pub struct TCell {
    pub b: B,
    pub r: usize,
    pub c: usize,
    pub rs: usize,
    pub cs: usize,
    pub bor: [f32; 4],
}
/// Thickness, style, colour, priority (rank of the element, then order in the page)
type Edge = (f32, BStyle, crate::color::Color, u32);
pub struct Info {
    pub secs: Vec<B>,
    pub rows: Vec<Row>,
    pub cells: Vec<TCell>,
    pub n: usize,
    /// For each column: column box and group box
    pub cols: Vec<(Option<B>, Option<B>)>,
    pub caps: Vec<B>,
    pub edge: Option<[f32; 4]>,
    /// Collapsed borders: vertical [row][column 0..=n], horizontal [row 0..=r][column]
    vb: Vec<Vec<Edge>>,
    hb: Vec<Vec<Edge>>,
}
const NONE: Edge = (0.0, BStyle::None, crate::color::Color::CLEAR, 0);

fn rank(level: u32, k: usize) -> u32 {
    level << 24 | (0xff_ffff - k.min(0xff_ffff) as u32)
}
fn better(a: &Edge, b: &Edge) -> bool {
    // does b win over a?
    if a.1 == BStyle::Hidden {
        return false;
    }
    if b.1 == BStyle::Hidden {
        return true;
    }
    if b.1 == BStyle::None {
        return false;
    }
    if a.1 == BStyle::None {
        return true;
    }
    if a.0 != b.0 {
        return b.0 > a.0;
    }
    let o = |s: BStyle| match s {
        BStyle::Double => 8,
        BStyle::Solid => 7,
        BStyle::Dashed => 6,
        BStyle::Dotted => 5,
        // "inset" is drawn like "ridge", "outset" like "groove"
        BStyle::Ridge | BStyle::Inset => 4,
        BStyle::Groove | BStyle::Outset => 2,
        _ => 0,
    };
    if o(a.1) != o(b.1) {
        return o(b.1) > o(a.1);
    }
    b.3 > a.3
}

struct Col {
    min: f32,
    max: f32,
    pct: Option<f32>,
    fix: bool,
    /// Borders and padding added to the percentage (fixed table)
    bp: f32,
}

impl L<'_> {
    pub fn tinfo(&self, t: &Bx) -> Rc<Info> {
        if let Some(i) = self.tables.borrow().get(&t.id) {
            return i.clone();
        }
        let i = Rc::new(self.tinfo2(t));
        for c in &i.cells {
            let v = t.st.wm.vertical();
            if !sz(&t.st, !v).is_auto() || matches!(sz(&c.b.st, !v), Size::Len(l) if !l.has_pct()) {
                self.tight.borrow_mut().insert(c.b.id);
            }
            if i.edge.is_some() {
                self.cbor.borrow_mut().insert(c.b.id, c.bor);
            }
        }
        self.tables.borrow_mut().insert(t.id, i.clone());
        i
    }
    fn tinfo2(&self, t: &Bx) -> Info {
        let (mut head, mut foot, mut body) = (vec![], vec![], vec![]);
        let mut caps = vec![];
        let mut cols: Vec<(Option<B>, Option<B>)> = vec![];
        let attr = |b: &B, n: &str| b.node.and_then(|x| self.c.dom.attr(x, n)).and_then(crate::hints::int);
        for k in &t.kids {
            if k.oof() {
                continue;
            }
            match k.st.display {
                Disp::HeaderGroup if head.is_empty() => head.push(k.clone()),
                Disp::FooterGroup if foot.is_empty() => foot.push(k.clone()),
                Disp::RowGroup | Disp::HeaderGroup | Disp::FooterGroup => body.push(k.clone()),
                Disp::Caption => caps.push(k.clone()),
                Disp::Column => {
                    for _ in 0..attr(k, "span").unwrap_or(1).clamp(1, 1000) {
                        cols.push((Some(k.clone()), None))
                    }
                }
                Disp::ColumnGroup => {
                    if k.kids.is_empty() {
                        for _ in 0..attr(k, "span").unwrap_or(1).clamp(1, 1000) {
                            cols.push((None, Some(k.clone())))
                        }
                    }
                    for c in &k.kids {
                        for _ in 0..attr(c, "span").unwrap_or(1).clamp(1, 1000) {
                            cols.push((Some(c.clone()), Some(k.clone())))
                        }
                    }
                }
                _ => {}
            }
        }
        let secs: Vec<B> = head.into_iter().chain(body).chain(foot).collect();
        let mut rows: Vec<Row> = vec![];
        let mut cells: Vec<TCell> = vec![];
        let mut n = cols.len();
        for (si, s) in secs.iter().enumerate() {
            let rw: Vec<B> = s.kids.iter().filter(|r| !r.oof() && r.st.display == Disp::Row).cloned().collect();
            let r0 = rows.len();
            let nr = rw.len();
            // Columns taken by rowspans: remaining rows
            let mut busy: Vec<usize> = vec![];
            for (ri, r) in rw.into_iter().enumerate() {
                let mut c = 0;
                for k in r.kids.iter().filter(|k| !k.oof() && k.st.display == Disp::Cell) {
                    while busy.get(c).copied().unwrap_or(0) > 0 {
                        c += 1
                    }
                    let cs = attr(k, if k.node.is_some_and(|x| self.c.dom.elem(x).is_some_and(|e| e.ns == crate::dom::Ns::MathMl)) { "columnspan" } else { "colspan" }).filter(|v| *v > 0).unwrap_or(1).min(1000) as usize;
                    let rs = match attr(k, "rowspan") {
                        Some(0) => nr - ri,
                        Some(v) if v > 0 => (v as usize).min(nr - ri),
                        _ => 1,
                    };
                    if busy.len() < c + cs {
                        busy.resize(c + cs, 0)
                    }
                    for b in &mut busy[c..c + cs] {
                        *b = (*b).max(rs)
                    }
                    cells.push(TCell { b: k.clone(), r: r0 + ri, c, rs, cs, bor: [0.0; 4] });
                    c += cs;
                    n = n.max(c)
                }
                for b in busy.iter_mut() {
                    *b = b.saturating_sub(1)
                }
                rows.push(Row { b: r, sec: si })
            }
        }
        // Columns only used by colspans: merged by Chromium if no cell starts there
        if cols.is_empty() && !self.is_fixed(t) {
            let mut on = vec![0usize; n + 1];
            cells.iter().for_each(|x| on[x.c] = 1);
            let mut at = 0;
            // Rank of each column among those that remain
            on.iter_mut().for_each(|x| at += std::mem::replace(x, at));
            for x in cells.iter_mut().filter(|_| at < n) {
                (x.c, x.cs) = (on[x.c], on[x.c + x.cs] - on[x.c])
            }
            n = at
        }
        cols.resize(n, (None, None));
        let mut i = Info { secs, rows, cells, n, cols, caps, edge: None, vb: vec![], hb: vec![] };
        if t.st.bcollapse == BorderCollapse::Collapse {
            self.collapse(t, &mut i)
        }
        i
    }
    fn collapse(&self, t: &Bx, i: &mut Info) {
        let a = Ax::of(&t.st);
        let (nr, n) = (i.rows.len(), i.n);
        let mut vb = vec![vec![NONE; n + 1]; nr];
        let mut hb = vec![vec![NONE; n]; nr + 1];
        let e = |s: &Style, side: usize, p: u32| -> Edge {
            let b = &s.border[side];
            (b.width(), b.s, b.c.unwrap_or(s.color), p)
        };
        let put = |x: &mut Edge, y: Edge| {
            if better(x, &y) {
                *x = y
            }
        };
        let taken: Vec<Vec<usize>> = {
            let mut g = vec![vec![usize::MAX; n]; nr];
            for (k, c) in i.cells.iter().enumerate() {
                for r in c.r..c.r + c.rs {
                    for x in c.c..(c.c + c.cs).min(n) {
                        g[r][x] = k
                    }
                }
            }
            g
        };
        for (k, c) in i.cells.iter().enumerate() {
            let s = &c.b.st;
            let p = rank(6, k);
            for r in c.r..c.r + c.rs {
                put(&mut vb[r][c.c], e(s, a.is, p));
                put(&mut vb[r][(c.c + c.cs).min(n)], e(s, a.ie, p))
            }
            for x in c.c..(c.c + c.cs).min(n) {
                put(&mut hb[c.r][x], e(s, a.bs, p));
                put(&mut hb[c.r + c.rs][x], e(s, a.be, p))
            }
        }
        // A row or a column does not draw inside a spanning cell
        let cut_h = |r: usize, x: usize| r > 0 && r < nr && taken[r - 1][x] != usize::MAX && taken[r - 1][x] == taken[r][x];
        let cut_v = |r: usize, x: usize| x > 0 && x < n && taken[r][x - 1] != usize::MAX && taken[r][x - 1] == taken[r][x];
        for (r, w) in i.rows.iter().enumerate() {
            let s = &w.b.st;
            let p = rank(5, r);
            if n > 0 {
                put(&mut vb[r][0], e(s, a.is, p));
                put(&mut vb[r][n], e(s, a.ie, p))
            }
            for x in 0..n {
                if !cut_h(r, x) {
                    put(&mut hb[r][x], e(s, a.bs, p))
                }
                if !cut_h(r + 1, x) {
                    put(&mut hb[r + 1][x], e(s, a.be, p))
                }
            }
        }
        for (k, sc) in i.secs.iter().enumerate() {
            let rs: Vec<usize> = (0..nr).filter(|r| i.rows[*r].sec == k).collect();
            let (Some(&r0), Some(&r1)) = (rs.first(), rs.last()) else { continue };
            let s = &sc.st;
            let p = rank(4, k);
            for r in rs {
                put(&mut vb[r][0], e(s, a.is, p));
                put(&mut vb[r][n], e(s, a.ie, p))
            }
            for x in 0..n {
                put(&mut hb[r0][x], e(s, a.bs, p));
                put(&mut hb[r1 + 1][x], e(s, a.be, p))
            }
        }
        for x in 0..n {
            for (which, p) in [(0, rank(3, x)), (1, rank(2, x))] {
                let b = if which == 0 { &i.cols[x].0 } else { &i.cols[x].1 };
                let Some(b) = b else { continue };
                let same = |y: usize| -> bool {
                    let o = if which == 0 { &i.cols[y].0 } else { &i.cols[y].1 };
                    which == 1 && o.as_ref().is_some_and(|o| o.id == b.id)
                };
                let s = &b.st;
                for r in 0..nr {
                    if !(x > 0 && same(x - 1)) && !cut_v(r, x) {
                        put(&mut vb[r][x], e(s, a.is, p))
                    }
                    if !(x + 1 < n && same(x + 1)) && !cut_v(r, x + 1) {
                        put(&mut vb[r][x + 1], e(s, a.ie, p))
                    }
                }
                if nr > 0 {
                    put(&mut hb[0][x], e(s, a.bs, p));
                    put(&mut hb[nr][x], e(s, a.be, p))
                }
            }
        }
        for r in 0..nr {
            put(&mut vb[r][0], e(&t.st, a.is, rank(1, 0)));
            put(&mut vb[r][n], e(&t.st, a.ie, rank(1, 0)))
        }
        if nr > 0 {
            for x in 0..n {
                put(&mut hb[0][x], e(&t.st, a.bs, rank(1, 0)));
                put(&mut hb[nr][x], e(&t.st, a.be, rank(1, 0)))
            }
        }
        let mut ed = [0f32; 4];
        if nr == 0 || n == 0 {
            for k in 0..4 {
                ed[k] = t.st.border[k].width() / 2.0
            }
        } else {
            for r in 0..nr {
                ed[a.is] = ed[a.is].max(vb[r][0].0 / 2.0);
                ed[a.ie] = ed[a.ie].max(vb[r][n].0 / 2.0)
            }
            for x in 0..n {
                ed[a.bs] = ed[a.bs].max(hb[0][x].0 / 2.0);
                ed[a.be] = ed[a.be].max(hb[nr][x].0 / 2.0)
            }
        }
        for c in i.cells.iter_mut() {
            let m = |v: &mut dyn Iterator<Item = f32>| v.fold(0f32, f32::max) / 2.0;
            let ce = (c.c + c.cs).min(n);
            c.bor[a.is] = m(&mut (c.r..c.r + c.rs).map(|r| vb[r][c.c].0));
            c.bor[a.ie] = m(&mut (c.r..c.r + c.rs).map(|r| vb[r][ce].0));
            c.bor[a.bs] = m(&mut (c.c..ce).map(|x| hb[c.r][x].0));
            c.bor[a.be] = m(&mut (c.c..ce).map(|x| hb[c.r + c.rs][x].0))
        }
        i.edge = Some(ed);
        i.vb = vb;
        i.hb = hb
    }
    fn spacing(&self, t: &Bx) -> (f32, f32) {
        if t.st.bcollapse == BorderCollapse::Collapse { (0.0, 0.0) } else if t.st.wm.vertical() { (t.st.bspacing.0, t.st.bspacing.1) } else { t.st.bspacing }
    }
    /// Columns: minimum, maximum, percentage, fixed size.
    fn cols(&self, t: &Bx, i: &Info, fixed: bool) -> Vec<Col> {
        let v = t.st.wm.vertical();
        let sp = self.spacing(t).0;
        let mut c: Vec<Col> = (0..i.n).map(|_| Col { min: 0.0, max: 0.0, pct: None, fix: false, bp: 0.0 }).collect();
        for (k, (cb, gb)) in i.cols.iter().enumerate() {
            if let Some(b) = cb.as_ref().or(gb.as_ref()) {
                // A column without a width takes that of its group, except in fixed layout
                let own = match (sz(&b.st, v), gb) {
                    (Size::Auto, Some(g)) if !fixed => sz(&g.st, v),
                    (s, _) => s,
                };
                match own {
                    Size::Len(LP::Pct(p)) => c[k].pct = Some(*p),
                    Size::Len(l) if !l.has_pct() => {
                        let w = l.get(0.0);
                        c[k].max = c[k].max.max(w);
                        c[k].fix = true;
                        if fixed {
                            c[k].min = w
                        }
                    }
                    _ => {}
                }
                let mw = if let Size::Len(l) = sz_min(&b.st, v) { if l.has_pct() { 0.0 } else { l.get(0.0) } } else { 0.0 };
                c[k].min = c[k].min.max(mw);
                c[k].max = c[k].max.max(mw);
            }
        }
        if fixed && i.cols.iter().any(|_| true) {
            // First row only
            for x in i.cells.iter().filter(|x| x.r == 0) {
                let s = sz(&x.b.st, v);
                if (x.c..x.c + x.cs).any(|k| c[k].fix || c[k].pct.is_some()) {
                    continue;
                }
                let n = x.cs as f32;
                match s {
                    Size::Len(LP::Pct(p)) => {
                        let (bo, pa) = (self.border(&x.b), self.padding(&x.b, 0.0));
                        let a = Ax::of(&t.st);
                        let pb = if x.b.st.border_box { 0.0 } else { sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie) };
                        for k in x.c..x.c + x.cs {
                            c[k].bp = pb / n;
                            c[k].pct = Some(p / n)
                        }
                    }
                    Size::Len(l) if !l.has_pct() => {
                        let (bo, pa) = (self.border(&x.b), self.padding(&x.b, 0.0));
                        let a = Ax::of(&t.st);
                        let pb = sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie);
                        let w = if x.b.st.border_box { l.get(0.0).max(pb) } else { l.get(0.0) + pb };
                        let w = ((w - sp * (n - 1.0)) / n).max(0.0);
                        for k in x.c..x.c + x.cs {
                            c[k].min = w;
                            c[k].max = w;
                            c[k].fix = true
                        }
                    }
                    _ => {}
                }
            }
            return c;
        }
        let of = |x: &TCell| -> (f32, f32, Option<f32>, bool) {
            let s = sz(&x.b.st, v);
            let a = Ax::of(&t.st);
            let (bo, pa) = (self.border(&x.b), self.padding(&x.b, 0.0));
            let pb = sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie);
            let m = if x.b.st.wm.vertical() == v {
                let m = self.mm(&x.b);
                (m.0 + pb, m.1 + pb)
            } else {
                self.mm_border(&x.b, &t.st)
            };
            let g = |s: &Size| if let Size::Len(l) = s { if l.has_pct() { None } else { Some(if x.b.st.border_box { l.get(0.0).max(pb) } else { l.get(0.0) + pb }) } } else { None };
            // A maximum width also cuts the content that cannot shrink
            let top = g(sz_max(&x.b.st, v)).unwrap_or(f32::MAX);
            let mut mn = m.0.min(top);
            if let Some(w) = g(sz_min(&x.b.st, v)) {
                mn = mn.max(w)
            }
            let mut mx = m.1.max(mn);
            let mut fix = false;
            let mut pct = None;
            match s {
                Size::Len(LP::Pct(p)) => pct = Some(*p),
                _ => {
                    if let Some(w) = g(s) {
                        mx = w.max(mn);
                        fix = w > 0.0
                    }
                }
            }
            mx = mx.min(top).max(mn);
            (mn, mx, pct, fix)
        };
        for x in i.cells.iter().filter(|x| x.cs == 1) {
            let (mn, mx, p, f) = of(x);
            let k = &mut c[x.c];
            k.min = k.min.max(mn);
            if f && !k.fix {
                k.max = k.min.max(mx);
                k.fix = true
            } else if f || !k.fix {
                k.max = k.max.max(mx)
            }
            k.max = k.max.max(k.min);
            if let Some(p) = p {
                k.pct = Some(k.pct.unwrap_or(0.0).max(p))
            }
        }
        let mut sp_: Vec<&TCell> = i.cells.iter().filter(|x| x.cs > 1).collect();
        sp_.sort_by_key(|x| x.cs);
        for x in sp_ {
            let (mn, mx, p, _) = of(x);
            let r = x.c..x.c + x.cs;
            let gaps = sp * (x.cs as f32 - 1.0);
            if let Some(p) = p {
                let have: f32 = r.clone().filter_map(|k| c[k].pct).sum();
                let left = (p - have).max(0.0);
                let non: Vec<usize> = r.clone().filter(|k| c[*k].pct.is_none()).collect();
                let tot: f32 = non.iter().map(|k| c[*k].max).sum();
                if left > 0.0 && !non.is_empty() {
                    for k in &non {
                        c[*k].pct = Some(if tot > 0.0 { left * c[*k].max / tot } else { left / non.len() as f32 })
                    }
                }
            }
            // The covered columns share the cell like a small table
            for min in [true, false] {
                let want = (if min { mn } else { mx }) - gaps;
                let w = self.share(&c[r.clone()], want.max(0.0), false);
                for (k, w) in r.clone().zip(w) {
                    if min { c[k].min = c[k].min.max(w) } else { c[k].max = c[k].max.max(w) }
                    c[k].max = c[k].max.max(c[k].min)
                }
            }
        }
        // The total of the percentages does not go past 100
        let mut left = 100.0;
        for k in c.iter_mut() {
            if let Some(p) = k.pct.as_mut() {
                *p = p.min(left);
                left -= *p
            }
        }
        c
    }
    fn is_fixed(&self, t: &Bx) -> bool {
        t.st.tfixed && !matches!(sz(&t.st, t.st.wm.vertical()), Size::Auto | Size::Max | Size::Fit | Size::Content)
    }
    /// The column percentages do not widen a table placed in a cell, a flex or a grid container.
    fn sizes_by_pct(&self, t: &Bx) -> bool {
        let mut n = t.node;
        while let Some(p) = n.and_then(|n| self.c.dom.parent_elem(n)) {
            let Some(s) = &self.c.styles[p] else { return true };
            if s.display == Disp::Cell || s.display.is_flex() || s.display.is_grid() {
                return false;
            }
            if !sz(s, s.wm.vertical()).is_auto() {
                return true;
            }
            n = Some(p)
        }
        true
    }
    pub fn mm_table(&self, t: &Bx) -> (f32, f32) {
        let i = self.tinfo(t);
        let c = self.cols(t, &i, self.is_fixed(t));
        let sp = self.spacing(t).0;
        let gaps = if i.n > 0 { sp * (i.n as f32 + 1.0) } else { 0.0 };
        let min: f32 = c.iter().map(|c| c.min).sum::<f32>() + gaps;
        let mut max: f32 = c.iter().map(|c| c.max).sum::<f32>();
        // Percentages: the table widens to respect them
        let free = c.iter().any(|c| c.pct.is_some()) && self.sizes_by_pct(t);
        let p: f32 = if free { c.iter().filter_map(|c| c.pct).sum() } else { 0.0 };
        for c in c.iter().filter(|_| free) {
            if let Some(q) = c.pct {
                if q > 0.0 {
                    max = max.max(c.max * 100.0 / q)
                }
            }
        }
        let rest: f32 = c.iter().filter(|c| c.pct.is_none()).map(|c| c.max).sum();
        if p > 0.0 && rest > 0.0 {
            max = max.max(if p < 100.0 { rest * 100.0 / (100.0 - p) } else { 1e6 })
        }
        if self.is_fixed(t) && matches!(sz(&t.st, t.st.wm.vertical()), Size::Len(l) if l.has_pct()) {
            max = max.max(1e6)
        }
        let max = max + gaps;
        let mut cap = 0f32;
        let a = Ax::of(&t.st);
        let (bo, pa) = (self.border(t), self.padding(t, 0.0));
        for k in &i.caps {
            cap = cap.max(self.mm_outer(k, &t.st).0)
        }
        let cap = cap - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie);
        (min.max(cap), max.max(min).max(cap))
    }
    /// Distributes the width between the columns.
    fn share(&self, c: &[Col], w: f32, fixed: bool) -> Vec<f32> {
        let n = c.len();
        if n == 0 {
            return vec![];
        }
        let pc = |k: &Col| k.pct.map(|p| q(w * p / 100.0 + 0.002).max(k.min));
        if fixed {
            let mut o: Vec<f32> = c.iter().map(|k| k.pct.map(|p| q(w * p / 100.0 + 0.002) + k.bp).unwrap_or(if k.fix { k.max } else { 0.0 })).collect();
            let used: f32 = o.iter().sum();
            let auto: Vec<usize> = (0..n).filter(|k| !c[*k].fix && c[*k].pct.is_none()).collect();
            let left = w - used;
            if !auto.is_empty() {
                for k in &auto {
                    o[*k] = (left / auto.len() as f32).max(0.0)
                }
            } else if left > 0.0 {
                // Fixed columns stretch, then percentages
                let f: Vec<usize> = (0..n).filter(|k| c[*k].fix && c[*k].pct.is_none()).collect();
                let g = if f.is_empty() { (0..n).collect() } else { f };
                let t: f32 = g.iter().map(|k| o[*k]).sum();
                for k in &g {
                    o[*k] += if t > 0.0 { left * o[*k] / t } else { left / g.len() as f32 }
                }
            }
            return o;
        }
        let g0: Vec<f32> = c.iter().map(|k| k.min).collect();
        let g1: Vec<f32> = c.iter().map(|k| pc(k).unwrap_or(k.min)).collect();
        let g2: Vec<f32> = c.iter().map(|k| pc(k).unwrap_or(if k.fix { k.max } else { k.min })).collect();
        let g3: Vec<f32> = c.iter().map(|k| pc(k).unwrap_or(k.max)).collect();
        let s = |v: &[f32]| v.iter().sum::<f32>();
        if w <= s(&g0) {
            return g0;
        }
        for (a, b) in [(&g0, &g1), (&g1, &g2), (&g2, &g3)] {
            let (sa, sb) = (s(a), s(b));
            if w <= sb && sb > sa {
                let t = (w - sa) / (sb - sa);
                return a.iter().zip(b).map(|(x, y)| x + (y - x) * t).collect();
            }
        }
        let mut o = g3;
        let extra = w - s(&o);
        let auto: Vec<usize> = (0..n).filter(|k| !c[*k].fix && c[*k].pct.is_none()).collect();
        let fix: Vec<usize> = (0..n).filter(|k| c[*k].fix && c[*k].pct.is_none()).collect();
        let pct: Vec<usize> = (0..n).filter(|k| c[*k].pct.is_some_and(|p| p > 0.0)).collect();
        let g = if !auto.is_empty() { auto } else if !fix.is_empty() { fix } else if !pct.is_empty() { pct } else { (0..n).collect() };
        let usep = c[g[0]].pct.is_some();
        let wt = |k: usize| if usep { c[k].pct.unwrap_or(0.0) } else { c[k].max };
        let t: f32 = g.iter().map(|k| wt(*k)).sum();
        for k in &g {
            o[*k] += if t > 0.0 { extra * wt(*k) / t } else { extra / g.len() as f32 }
        }
        o
    }

    pub fn table(&self, b: &Bx, cs: &Cs) -> Frag {
        let st = &b.st;
        let wm = st.wm;
        let v = wm.vertical();
        let a = Ax::of(st);
        let i = self.tinfo(b);
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let fixed = self.is_fixed(b);
        let pbi = sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie);
        let w = self.isize(b, cs).max(self.mm(b).0 + pbi);
        let (six, sbl) = self.spacing(b);
        let n = i.n;
        let c = self.cols(b, &i, fixed);
        let mut cw = {
            let inner = w - pbi - if n > 0 { six * (n as f32 + 1.0) } else { 0.0 };
            self.share(&c, inner, fixed)
        };
        // Each column is rounded down; the last flexible column receives what remains
        if !cw.is_empty() {
            let all = q(cw.iter().sum::<f32>() + 0.002);
            cw.iter_mut().for_each(|x| *x = q(*x + 0.002));
            let kind = |k: &Col| if k.pct.is_some() { 0 } else { 2 - k.fix as i32 };
            let k = (0..cw.len()).filter(|k| cw[*k] > 0.0).max_by_key(|k| kind(&c[*k])).unwrap_or(cw.len() - 1);
            cw[k] += (all - cw.iter().sum::<f32>()).max(0.0)
        }
        for (k, c) in i.cols.iter().enumerate() {
            if [&c.0, &c.1].iter().any(|b| b.as_ref().is_some_and(|b| b.st.vis == Vis::Collapse)) {
                cw[k] = 0.0
            }
        }
        let (top, bot, start) = (bo[a.bs] + pa[a.bs], bo[a.be] + pa[a.be], bo[a.is] + pa[a.is]);
        let mut cx = vec![start + six];
        for x in &cw {
            let l = *cx.last().unwrap();
            cx.push(l + x + six)
        }
        let span_w = |c: usize, s: usize| cx[(c + s).min(n)] - six - cx[c.min(n)];
        let nr = i.rows.len();
        // Natural heights
        let tab_h = self.bsize_def(b, cs);
        let mut rh = vec![0f32; nr];
        let mut ra = vec![0f32; nr];
        let mut hard = vec![false; nr];
        let mut pcts: Vec<Option<f32>> = vec![None; nr];
        for (r, x) in i.rows.iter().enumerate() {
            match sz(&x.b.st, !v) {
                Size::Len(l) if !l.has_pct() => {
                    rh[r] = l.get(0.0).max(0.0);
                    hard[r] = true
                }
                Size::Len(LP::Pct(p)) => pcts[r] = Some(*p),
                _ => {}
            }
            if let Size::Len(l) = sz_min(&x.b.st, !v) {
                if !l.has_pct() {
                    rh[r] = rh[r].max(l.get(0.0))
                }
            }
        }
        let mut nat = vec![];
        for c in &i.cells {
            let k = &c.b;
            let cwid = span_w(c.c, c.cs);
            self.cell_asc.set(None);
            let mut kc = self.child_cs(st, &k.st, cwid, None, None);
            if k.st.wm.vertical() == v { kc.fw = Some(cwid) } else { kc.fh = Some(cwid) }
            kc.mp = w;
            let f = self.layout_new(k, &kc);
            let h = f.bs(wm);
            // An empty cell has no baseline
            let base = !f.kids.is_empty() && matches!(k.st.valign, VAlign::Baseline | VAlign::Sub | VAlign::Super | VAlign::TextTop | VAlign::TextBottom | VAlign::Len(_)) && k.st.wm.vertical() == v;
            let (kb, kp) = (self.border(k), self.padding(k, w));
            // Bottom of the content, without the requested height
            let foot = |from: f32| f.kids.iter().filter(|k| !k.f.st.is_abs()).map(|k| if v { if wm.flipped() { f.w - k.x } else { k.x + k.f.w } } else { k.y + k.f.h }).fold(from, f32::max);
            let end = h - kb[a.be] - kp[a.be];
            let asc = f.base.map(|b| b.0).unwrap_or_else(|| if sz(&k.st, !v).is_auto() { end } else { foot(kb[a.bs] + kp[a.bs]).min(end) });
            if base && c.rs >= 1 && k.st.wm.vertical() == v {
                ra[c.r] = ra[c.r].max(asc)
            }
            if let Size::Len(LP::Pct(p)) = sz(&k.st, !v) {
                if c.rs == 1 {
                    pcts[c.r] = Some(pcts[c.r].unwrap_or(0.0).max(*p))
                }
            }
            if c.rs == 1 && matches!(sz(&k.st, !v), Size::Len(l) if !l.has_pct() && l.get(0.0) > 0.0) {
                hard[c.r] = true
            }
            // Below the baseline only the content counts, not the requested height
            let low = if base && !sz(&k.st, !v).is_auto() {
                foot(asc).max(kb[a.bs] + kp[a.bs]) + kb[a.be] + kp[a.be]
            } else {
                h
            };
            nat.push((h, asc, base, low.min(h)))
        }
        for (c, x) in i.cells.iter().zip(&nat) {
            if c.rs == 1 {
                rh[c.r] = rh[c.r].max(if x.2 { (x.3 - x.1 + ra[c.r]).max(x.0) } else { x.0 })
            }
        }
        let gone = |r: usize| i.rows[r].b.st.vis == Vis::Collapse || i.secs[i.rows[r].sec].st.vis == Vis::Collapse;
        let empty_row = |r: usize| !i.cells.iter().any(|c| c.r == r && c.rs == 1);
        let mut sp: Vec<(usize, usize)> = i.cells.iter().enumerate().filter(|x| x.1.rs > 1).map(|x| (x.1.rs, x.0)).collect();
        sp.sort();
        for (_, k) in sp {
            let c = &i.cells[k];
            let need = if nat[k].2 { (nat[k].3 - nat[k].1 + ra[c.r]).max(nat[k].0) } else { nat[k].0 };
            let r = c.r..c.r + c.rs;
            let shown = r.clone().filter(|x| !gone(*x)).count();
            let have: f32 = r.clone().map(|x| rh[x]).sum::<f32>() + sbl * (shown as f32 - 1.0).max(0.0);
            let extra = need - have;
            if extra > 0.0 {
                let soft: Vec<usize> = r.clone().filter(|x| !hard[*x] && rh[*x] > 0.0).collect();
                let all: Vec<usize> = r.clone().filter(|x| rh[*x] > 0.0).collect();
                let g = if !soft.is_empty() { soft } else { all };
                let t: f32 = g.iter().map(|x| rh[*x]).sum();
                if t > 0.0 {
                    for x in &g {
                        rh[*x] += extra * rh[*x] / t
                    }
                } else {
                    // All rows empty: the last one takes everything
                    let e: Vec<usize> = r.clone().filter(|x| empty_row(*x)).collect();
                    let l = e.last().copied().unwrap_or(c.r + c.rs - 1);
                    rh[l] += extra
                }
            }
        }
        for (r, h) in rh.iter_mut().enumerate() {
            if gone(r) {
                *h = 0.0
            }
        }
        // Height of the table
        let gaps = if nr > 0 { sbl * ((0..nr).filter(|r| !gone(*r)).count() as f32 + 1.0) } else { 0.0 };
        // Captions
        let mut caps = vec![];
        let mut cap_h = [0f32; 2];
        for k in &i.caps {
            let kc = self.child_cs(st, &k.st, w, None, None);
            let f = self.layout_new(k, &Cs { stretch: true, ..kc });
            let ma = self.margin(&k.st, w);
            let bottom = k.st.caption_bottom;
            let h = f.bs(wm) + ma[a.bs] + ma[a.be];
            let free = w - f.is(wm) - ma[a.is] - ma[a.ie];
            let x = match (k.st.margin[a.is].is_auto(), k.st.margin[a.ie].is_auto()) {
                (true, true) => (free / 2.0).max(0.0),
                (true, false) => free,
                _ => ma[a.is],
            };
            caps.push((bottom, x, cap_h[bottom as usize] + ma[a.bs], f));
            cap_h[bottom as usize] += h
        }
        let caph = cap_h[0] + cap_h[1];
        let sumh: f32 = rh.iter().sum();
        let want = tab_h.map(|h| if cs.fh.is_some() { h - caph } else { h }).unwrap_or_else(|| self.clamp_bs(b, 0.0, cs, None));
        let mut extra = want - top - bot - gaps - sumh;
        // Row percentages on a known height
        if tab_h.is_some() && extra > 0.0 {
            let inner = want - top - bot - gaps;
            for r in 0..nr {
                if let Some(p) = pcts[r] {
                    let t = (inner * p / 100.0).max(rh[r]);
                    let d = (t - rh[r]).min(extra.max(0.0));
                    rh[r] += d;
                    extra -= d
                }
            }
        }
        if extra > 0.0 && nr > 0 {
            let live: Vec<usize> = (0..nr).filter(|r| i.rows[*r].b.st.vis != Vis::Collapse).collect();
            // Body sections first
            let body: Vec<usize> = live.iter().copied().filter(|r| i.secs[i.rows[*r].sec].st.display == Disp::RowGroup).collect();
            let live = if body.is_empty() { live } else { body };
            let auto: Vec<usize> = live.iter().copied().filter(|r| !hard[*r] && pcts[*r].is_none() && rh[*r] > 0.0).collect();
            let g: Vec<usize> = if !auto.is_empty() { auto } else {
                let z: Vec<usize> = live.iter().copied().filter(|r| rh[*r] == 0.0 && !hard[*r]).collect();
                if !z.is_empty() && live.iter().all(|r| rh[*r] == 0.0 || hard[*r]) { z } else { live }
            };
            let t: f32 = g.iter().map(|r| rh[*r]).sum();
            for r in &g {
                rh[*r] += if t > 0.0 { extra * rh[*r] / t } else { extra / g.len() as f32 }
            }
        }
        let mut ry = vec![top + sbl];
        // A collapsed row takes neither height nor space
        let mut re: Vec<f32> = vec![];
        for (r, h) in rh.iter().enumerate() {
            let l = *ry.last().unwrap();
            if gone(r) {
                ry.push(l);
                re.push(l)
            } else {
                ry.push(q(l + h + sbl));
                re.push(ry[r + 1] - sbl)
            }
        }
        // Bottom of a cell: that of its last visible row
        let foot = |c: &TCell, re: &[f32], ry: &[f32]| (c.r..c.r + c.rs).rev().find(|r| !gone(*r)).map_or(ry[c.r], |r| re[r]);
        let cell_def = tab_h.is_some();
        // Layout of a cell at a given height and place
        let cell = |k: usize, ch: Option<f32>, at: Option<(f32, f32)>| -> Rc<Frag> {
            let c = &i.cells[k];
            let cb = &c.b;
            let cwid = span_w(c.c, c.cs);
            self.cell_asc.set(if nat[k].2 { Some(ra[c.r]) } else { None });
            let mut kc = self.child_cs(st, &cb.st, cwid, None, None);
            kc.mp = w;
            if cb.st.wm.vertical() == v {
                kc.fw = Some(cwid);
                kc.fh = ch;
                kc.fdef = cell_def || matches!(sz(&cb.st, !v), Size::Len(l) if !l.has_pct()) || !sz(&i.rows[c.r].b.st, !v).is_auto()
            } else {
                kc.fw = ch;
                kc.fh = Some(cwid)
            }
            kc.frag = at;
            let f = self.layout_new(cb, &kc);
            self.cell_asc.set(None);
            f
        };
        // In columns: rows pushed or enlarged
        let capfr = cs.frag.filter(|_| !st.scrolls() && st.contain & 1 == 0);
        // Caption placed after `from`: pushed or broken like a block
        let set_cap = |k: &B, old: &Rc<Frag>, from: f32, fr: (f32, f32), first: bool| -> (f32, Rc<Frag>, f32) {
            let ma = self.margin(&k.st, w);
            let mut y = from + ma[a.bs];
            if !first && crate::brk::within(fr, from) > 0.0 && Self::next_col(fr, from) <= y + 0.01 {
                y = Self::next_col(fr, from)
            }
            let kc = self.child_cs(st, &k.st, w, None, None);
            let (y, f) = self.lay_brk(k, wm, fr, y, old.bs(wm), sz(&k.st, !v).is_auto(), false, old, &|h, at| self.layout_new(k, &Cs { stretch: true, fh: h, frag: at, ..kc }));
            let e = y + f.bs(wm);
            (y, f, e + ma[a.be])
        };
        if let Some(fr) = capfr.filter(|_| !i.caps.is_empty()) {
            let mut at = 0f32;
            for (z, k) in i.caps.iter().enumerate().filter(|c| !c.1.st.caption_bottom) {
                let (y, f, e) = set_cap(k, &caps[z].3, at, fr, at == 0.0 && z == 0);
                caps[z].2 = y;
                caps[z].3 = f;
                at = e
            }
            cap_h[0] = at
        }
        let mut frag = capfr.filter(|_| nr > 0).map(|f| (f.0, f.1 + cap_h[0]));
        if let Some(mut fr) = frag {
            let (ry0, re0) = (ry.clone(), re.clone());
            let mut moved = i.caps.iter().all(|k| k.st.caption_bottom);
            let mut seq: Vec<crate::brk::Seq> = vec![];
            let mut early: Vec<usize> = vec![];
            let (mut dl, mut x, mut prev) = (0f32, 0, (false, false));
            let mut need = vec![0f32; nr];
            while x < nr {
                let row = &i.rows[x];
                let sec = &i.secs[row.sec];
                let (first, last) = (x == 0 || i.rows[x - 1].sec != row.sec, x + 1 == nr || i.rows[x + 1].sec != row.sec);
                let mut eb = crate::brk::edge(&row.b, true);
                let mut ea = crate::brk::edge(&row.b, false);
                let own = |b: BreakK| (crate::brk::forced(b), crate::brk::avoid(b));
                if first {
                    let s = own(sec.st.br_before);
                    eb = (eb.0 || s.0, eb.1 || s.1)
                }
                if last {
                    let s = own(sec.st.br_after);
                    ea = (ea.0 || s.0, ea.1 || s.1)
                }
                for c in i.cells.iter().filter(|c| c.r == x) {
                    let (p, z) = (crate::brk::edge(&c.b, true), crate::brk::edge(&c.b, false));
                    eb = (eb.0 || p.0, eb.1 || p.1);
                    ea = (ea.0 || z.0, ea.1 || z.1)
                }
                let must = eb.0 || prev.0 || early.contains(&x);
                let stay = eb.1 || prev.1 || (!first && sec.st.br_inside != BreakK::Auto);
                prev = ea;
                let mut y = ry0[x] + dl;
                if must && crate::brk::within(fr, y) > 0.0 && (x > 0 || fr.1 > 0.01) {
                    y = Self::next_col(fr, y)
                }
                let h = re0[x] - ry0[x];
                if first && sec.st.br_inside != BreakK::Auto {
                    let e = (x..nr).take_while(|r| i.rows[*r].sec == row.sec).last().unwrap();
                    let sh = re0[e] - ry0[x];
                    if Self::crosses(fr, y, sh) {
                        y = Self::push(fr, y, sh)
                    }
                }
                let mine: Vec<usize> = (0..i.cells.len()).filter(|k| i.cells[*k].r == x).collect();
                let solid = row.b.st.br_inside != BreakK::Auto || mine.iter().any(|k| self.solid(&i.cells[*k].b) || i.cells[*k].b.st.wm.vertical() != v);
                if solid && Self::crosses(fr, y, h) {
                    y = Self::push(fr, y, h)
                }
                let lay = |y: f32| -> Vec<(usize, Rc<Frag>)> { mine.iter().filter(|k| i.cells[**k].b.st.wm.vertical() == v).map(|k| (*k, cell(*k, None, Some((fr.0, fr.1 + y))))).collect() };
                let mut l = lay(y);
                if l.iter().any(|f| self.stuck(&f.1, wm, fr, y, false)) {
                    y = Self::next_col(fr, y);
                    l = lay(y)
                }
                if x == 0 && !moved && y > ry0[0] + 0.01 && crate::brk::within(fr, 0.0) > 0.0 {
                    // The top edge follows the first row, we break after the caption
                    moved = true;
                    let d = Self::next_col(fr, 0.0);
                    cap_h[0] += d;
                    fr.1 += d;
                    frag = Some(fr);
                    early.clear();
                    prev = (false, false);
                    continue;
                }
                for (k, f) in l {
                    let e = i.cells[k].r + i.cells[k].rs - 1;
                    let more = f.bs(wm) - nat[k].0.max(cell(k, None, None).bs(wm));
                    if more > 0.01 {
                        let base = if nat[k].2 { ra[x] - nat[k].1 } else { 0.0 };
                        need[e] = need[e].max(y + f.bs(wm) + base)
                    }
                }
                ry[x] = y;
                re[x] = q((y + h).max(need[x]));
                dl = re[x] - re0[x];
                seq.push((y, stay, must, false));
                if let Some((j, _)) = crate::brk::back(&seq, fr).filter(|j| !early.contains(&j.0)) {
                    early.push(j);
                    seq.clear();
                    need.fill(0.0);
                    (dl, x, prev) = (0.0, 0, (false, false));
                    continue;
                }
                // The bottom edge no longer fits: the last row follows it
                if x + 1 == nr && x > 0 && bot > 0.0 && solid && !early.contains(&x) && crate::brk::within(fr, y) > 0.0 && re[x] + sbl + bot > Self::next_col(fr, y) + 0.02 {
                    early.push(x);
                    seq.clear();
                    need.fill(0.0);
                    (dl, x, prev) = (0.0, 0, (false, false));
                    continue;
                }
                x += 1
            }
            ry[nr] = re[nr - 1] + sbl
        }
        let grid_h = if nr > 0 { ry[nr] - sbl + sbl + bot } else { top + bot };
        let grid_h = grid_h.max(want.max(top + bot));
        // Fragments: sections, rows, cells
        let rows_w = if n > 0 { cx[n] - six - cx[0] } else { (w - pbi).max(0.0) };
        let mut asm = Asm::new(st);
        let mut base: Option<(f32, f32)> = None;
        let mut r = 0;
        let physr = |i: f32, b: f32, wi: f32, wb: f32, is: f32, bs: f32| {
            let (x, y) = Asm::phys(wm, st.dir, i, b, wi, wb, is, bs);
            if v { Rect::new(x, y, wb, wi) } else { Rect::new(x, y, wi, wb) }
        };
        let has_bg = |s: &Style| !s.bgc.is_clear() || s.bg.iter().any(|l| l.image != Img::None);
        let mut colbg: Vec<(Rect, Rect, Rc<Style>)> = vec![];
        for which in [1, 0] {
            for c in &i.cells {
                for x in c.c..c.c + 1 {
                    let b = if which == 0 { &i.cols[x].0 } else { &i.cols[x].1 };
                    let Some(cb) = b else { continue };
                    if !has_bg(&cb.st) {
                        continue;
                    }
                    let same = |k: usize| if which == 0 { &i.cols[k].0 } else { &i.cols[k].1 }.as_ref().is_some_and(|o| o.id == cb.id);
                    let s = (0..n).find(|k| same(*k)).unwrap();
                    let e = (0..n).rev().find(|k| same(*k)).unwrap() + 1;
                    let (s, e) = if which == 0 { (x, x + 1) } else { (s, e) };
                    let pos = physr(cx[s], ry[0], cx[e] - six - cx[s], re[nr - 1] - ry[0], w, grid_h);
                    let cell = physr(cx[c.c], ry[c.r], span_w(c.c, c.cs), re[c.r + c.rs - 1] - ry[c.r], w, grid_h);
                    colbg.push((pos, cell, cb.st.clone()))
                }
            }
        }
        for (si, s) in i.secs.iter().enumerate() {
            let r0 = r;
            while r < nr && i.rows[r].sec == si {
                r += 1
            }
            let r1 = r;
            let sy = ry[r0];
            let sh = if r1 > r0 { re[r1 - 1] - sy } else { 0.0 };
            let mut sa = Asm::new(st);
            let mut sbg = vec![];
            for x in r0..r1 {
                let row = &i.rows[x].b;
                let h = re[x] - ry[x];
                let mut rasm = Asm::new(st);
                let mut rbg = vec![];
                let mut rbase: Option<f32> = None;
                // Without text, the row sits on the bottom of the content of its cells
                let mut low: Option<f32> = None;
                for (k, c) in i.cells.iter().enumerate().filter(|c| c.1.r == x) {
                    let cb = &c.b;
                    let cwid = span_w(c.c, c.cs);
                    let ch = foot(c, &re, &ry) - ry[c.r];
                    let f = cell(k, Some(ch), frag.map(|f| (f.0, f.1 + ry[c.r])));
                    let mut f = Rc::try_unwrap(dup(&f)).ok().unwrap();
                    if cb.st.empty_hide && st.bcollapse == BorderCollapse::Separate && cb.kids.iter().all(|k| blank(k)) {
                        f.hide = true
                    }
                    if c.rs == 1 && nat[k].2 {
                        rbase = Some(ra[c.r])
                    } else if c.rs == 1 && rbase.is_none() && f.base.is_none() {
                        let e = ch - f.bor[a.be] - f.pad[a.be];
                        low = Some(low.map_or(e, |l| l.max(e)))
                    } else if rbase.is_none() {
                        if let Some(z) = f.base {
                            rbase = Some(z.0)
                        }
                    }
                    let cell_r = |oy: f32, oh: f32| physr(cx[c.c] - cx[0], ry[c.r] - oy, cwid, ch, rows_w, oh);
                    if has_bg(&s.st) && !f.hide {
                        sbg.push((physr(0.0, 0.0, rows_w, sh, rows_w, sh), cell_r(sy, sh), s.st.clone()))
                    }
                    if has_bg(&row.st) && !f.hide {
                        rbg.push((physr(0.0, 0.0, rows_w, h, rows_w, h), cell_r(ry[x], h), row.st.clone()))
                    }
                    rasm.v.push((cx[c.c] - cx[0], 0.0, Rc::new(f)))
                }
                for o in row.kids.iter().filter(|k| k.oof()) {
                    rasm.oof.push((0.0, 0.0, Oof { bx: o.clone(), x: 0.0, y: 0.0, ax: 0, ay: 0, inl: vec![], wm, dir: st.dir, area: None, safe: Default::default() }))
                }
                if base.is_none() && x == 0 {
                    base = if rbase.is_some() || st.display == Disp::InlineTable {
                        let y = ry[x] + rbase.or(low).unwrap_or(h);
                        Some((y, y))
                    } else {
                        None
                    }
                } else if let Some(b) = &mut base {
                    b.1 = ry[x] + rbase.or(low).unwrap_or(h)
                }
                let mut rf = self.make(row, FK::Box, rows_w, h, rasm, &Cs { frag: frag.map(|f| (f.0, f.1 + ry[x])), ..*cs }, rbase.map(|b| (b, b)));
                rf.cellbg = rbg.into();
                if row.st.vis == Vis::Collapse {
                    rf.hide = true
                }
                sa.v.push((0.0, ry[x] - sy, Rc::new(rf)))
            }
            for (z, o) in s.kids.iter().enumerate().filter(|k| k.1.oof()) {
                // Static position: under the previous row
                let at = s.kids[..z].iter().rev().find_map(|k| (r0..r1).find(|r| i.rows[*r].b.id == k.id)).map_or(0.0, |r| re[r] - sy);
                sa.oof.push((0.0, at, Oof { bx: o.clone(), x: 0.0, y: 0.0, ax: 0, ay: 0, inl: vec![], wm, dir: st.dir, area: None, safe: Default::default() }))
            }
            let mut sf = self.make(s, FK::Box, rows_w, sh, sa, &Cs { frag: frag.map(|f| (f.0, f.1 + sy)), ..*cs }, None);
            sf.cellbg = sbg.into();
            asm.v.push((cx[0], sy, Rc::new(sf)))
        }
        for (z, o) in b.kids.iter().enumerate().filter(|k| k.1.oof()) {
            let at = b.kids[..z].iter().rev().find_map(|k| i.secs.iter().position(|s| s.id == k.id)).and_then(|s| (0..nr).rev().find(|r| i.rows[*r].sec == s)).map_or(top, |r| re[r]);
            asm.oof.push((start, at, Oof { bx: o.clone(), x: 0.0, y: 0.0, ax: 0, ay: 0, inl: vec![], wm, dir: st.dir, area: None, safe: Default::default() }))
        }
        // The middle of a formula table is on the axis
        if b.node.is_some_and(|x| self.c.dom.elem(x).is_some_and(|e| e.ns == crate::dom::Ns::MathMl && e.name == "mtable")) {
            let y = q(grid_h / 2.0 + self.math_axis(st));
            base = Some((y, y))
        }
        let mut g = self.make(b, FK::Box, w, grid_h, asm, &Cs { frag, ..*cs }, base);
        g.cellbg = colbg.into();
        if i.edge.is_some() && nr > 0 {
            self.edges(&i, &cx, &ry, w, grid_h, st, &mut g)
        }
        if i.caps.is_empty() {
            return g;
        }
        let mut wa = Asm::new(st);
        let mut at = cap_h[0] + grid_h;
        for ((bottom, x, y, f), k) in caps.into_iter().zip(&i.caps) {
            match capfr.filter(|_| bottom) {
                Some(fr) => {
                    let (y, f, e) = set_cap(k, &f, at, fr, false);
                    at = e;
                    wa.v.push((x, y, f))
                }
                None => wa.v.push((x, if bottom { cap_h[0] + grid_h + y } else { y }, f)),
            }
        }
        let caph = if capfr.is_some() { at - grid_h } else { caph };
        wa.v.push((0.0, cap_h[0], Rc::new(g)));
        let mut f = self.make(b, FK::Bare, w, grid_h + caph, wa, cs, base.map(|x| (x.0 + cap_h[0], x.1 + cap_h[0])));
        f.bor = [0.0; 4];
        f.pad = [0.0; 4];
        if Self::abs_cb(st, &FK::Box, false) {
            // The table is also the reference for what its captions contain
            let (mine, rest): (Vec<_>, Vec<_>) = f.oof.take().into_vec().into_iter().partition(|o| o.bx.st.pos != Pos::Fixed || Self::fixed_cb(st));
            f.oof.borrow_mut().extend(rest);
            if !mine.is_empty() {
                let cb = Rect::new(0.0, 0.0, f.w, f.h);
                self.put_all(&mut f, mine, |_| cb, st, cs.frag)
            }
        }
        f
    }
    /// Collapsed borders, segment by segment.
    #[allow(clippy::too_many_arguments)]
    fn edges(&self, i: &Info, cx: &[f32], ry: &[f32], w: f32, h: f32, st: &Style, g: &mut Frag) {
        let wm = st.wm;
        let (nr, n) = (i.rows.len(), i.n);
        let mut out: Vec<((usize, usize, u8), (f32, f32, f32, f32), Edge, bool)> = vec![];
        let ok = |e: &Edge| e.0 > 0.0 && !matches!(e.1, BStyle::None | BStyle::Hidden);
        // At a crossing, a single border passes: the widest, then the most marked, then that of the first element
        let vert = |r: isize, x: usize| if r < 0 || r as usize >= nr { NONE } else { i.vb[r as usize][x] };
        let hori = |r: usize, x: isize| if x < 0 || x as usize >= n { NONE } else { i.hb[r][x as usize] };
        // Winner: 0 on the right, 1 below, 2 on the left, 3 above
        let win = |r: usize, x: usize| -> usize {
            let v = [hori(r, x as isize), vert(r as isize, x), hori(r, x as isize - 1), vert(r as isize - 1, x)];
            let mut w = 0;
            for k in 1..4 {
                if ok(&v[k]) && (!ok(&v[w]) || better(&v[w], &v[k])) {
                    w = k
                }
            }
            w
        };
        // On a tie (two sides of the same cell), both lines cover the crossing
        let top = |e: &Edge, r: usize, x: usize| {
            let v = [hori(r, x as isize), vert(r as isize, x), hori(r, x as isize - 1), vert(r as isize - 1, x)];
            !better(e, &v[win(r, x)])
        };
        for r in 0..=nr {
            let mut x = 0;
            while x < n {
                let e = i.hb[r][x];
                if !ok(&e) {
                    x += 1;
                    continue;
                }
                let s = x;
                x += 1;
                let half = |c: usize| vert(r as isize - 1, c).0.max(vert(r as isize, c).0) / 2.0;
                let a = if top(&e, r, s) { half(s) } else { -half(s) };
                let b = if top(&i.hb[r][x - 1], r, x) { half(x) } else { -half(x) };
                out.push(((r, s, 1), (cx[s] - a, ry[r] - e.0 / 2.0, cx[x] - cx[s] + a + b, e.0), e, true))
            }
        }
        for x in 0..=n {
            let mut r = 0;
            while r < nr {
                let e = i.vb[r][x];
                if !ok(&e) {
                    r += 1;
                    continue;
                }
                let s = r;
                r += 1;
                let half = |c: usize| hori(c, x as isize - 1).0.max(hori(c, x as isize).0) / 2.0;
                let a = if top(&e, s, x) { half(s) } else { -half(s) };
                let b = if top(&i.vb[r - 1][x], r, x) { half(r) } else { -half(r) };
                out.push(((s, x, 0), (cx[x] - e.0 / 2.0, ry[s] - a, e.0, ry[r] - ry[s] + a + b), e, false))
            }
        }
// Row by row, column by column: the vertical line then the horizontal one
        out.sort_by_key(|x| x.0);
        for (_, r, e, hz) in out {
            let (px, py) = Asm::phys(wm, st.dir, r.0, r.1, r.2, r.3, w, h);
            let rc = if wm.vertical() { Rect::new(px, py, r.3, r.2) } else { Rect::new(px, py, r.2, r.3) };
            g.cborders.push((rc, Border { w: e.0, s: e.1, c: None }, e.2, hz != wm.vertical()))
        }
    }
}
