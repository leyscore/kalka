//! Flexible boxes.
use crate::boxes::*;
use crate::brk::*;
use crate::layout::*;
use crate::style::*;
use std::rc::Rc;

struct It {
    b: B,
    /// Margins: start and end of the main axis, then of the other
    m: [f32; 4],
    auto: [bool; 4],
    base: f32,
    hypo: f32,
    min: f32,
    max: f32,
    main: f32,
    cross: f32,
    pb: f32,
    /// Base known without measuring the content: the final size counts as definite
    known: bool,
    grow: f32,
    shrink: f32,
    al: Align,
    f: Option<Rc<Frag>>,
    frozen: bool,
    asc: f32,
    /// The baseline group is aligned on the end edge
    far: bool,
}
struct Dirs {
    row: bool,
    rev: bool,
    wrap: FlexWrap,
    jc: Align,
    ai: Align,
    /// Requested lines, in a balanced flex container
    lines: Option<usize>,
}
/// Number of lines without balancing: each one is filled.
fn filled(v: &[f32], gap: f32, limit: f32) -> usize {
    let (mut n, mut x) = (0, f32::INFINITY);
    for o in v {
        x += gap + o;
        if x > limit + 0.01 {
            n += 1;
            x = *o
        }
    }
    n
}
/// Smallest line length that fits in `n` lines.
fn tightest(v: &[f32], gap: f32, n: usize) -> f32 {
    let mut lo = v.iter().copied().fold(0.0, f32::max);
    let mut hi = v.iter().sum::<f32>() + gap * v.len().saturating_sub(1) as f32;
    if filled(v, gap, lo) <= n {
        return lo;
    }
    while hi - lo > 0.004 {
        let m = (lo + hi) / 2.0;
        if filled(v, gap, m) <= n { hi = m } else { lo = m }
    }
    // The longest line formed this way, without the error of the search
    let (mut x, mut max) = (f32::INFINITY, 0f32);
    for o in v {
        x += gap + o;
        if x > hi + 0.01 {
            x = *o
        }
        max = max.max(x)
    }
    max
}
/// Balanced lines: the smallest sum of squared free spaces; on a tie, the fullest first lines.
fn balanced(v: &[f32], gap: f32, limit: f32, n: usize) -> Vec<std::ops::Range<usize>> {
    let k = v.len();
    let n = n.min(k);
    // best[l][i]: cost of the items from i on in l lines, and end of the first
    let mut best = vec![vec![(f64::INFINITY, k); k + 1]; n + 1];
    best[0][k].0 = 0.0;
    for l in 1..=n {
        for i in (0..k).rev() {
            let mut x = -gap;
            let mut b = (f64::INFINITY, k);
            for j in i..k {
                x += gap + v[j];
                if j > i && x > limit + 0.01 {
                    break;
                }
                let c = best[l - 1][j + 1].0 + ((limit - x) as f64).powi(2);
                if c <= b.0 + 1e-3 && c.is_finite() {
                    b = (c.min(b.0), j + 1)
                }
            }
            best[l][i] = b
        }
    }
    let (mut o, mut i) = (vec![], 0);
    for l in (1..=n).rev() {
        let e = best[l][i].1;
        o.push(i..e);
        i = e
    }
    o
}
impl L<'_> {
    fn flex_dirs(&self, st: &Style) -> Dirs {
        if matches!(st.display, Disp::WebkitBox | Disp::WebkitInlineBox) {
            return Dirs {
                row: !st.box_orient_v,
                rev: st.box_reverse,
                wrap: FlexWrap::No,
                jc: al([Al::Start, Al::Start, Al::Center, Al::End, Al::Between][st.box_pack.min(4) as usize]),
                lines: None,
                ai: al([Al::Stretch, Al::Start, Al::Center, Al::End, Al::Baseline][st.box_align.min(4) as usize]),
            };
        }
        Dirs { row: matches!(st.fdir, FlexDir::Row | FlexDir::RowRev), rev: matches!(st.fdir, FlexDir::RowRev | FlexDir::ColRev), wrap: st.fwrap, jc: st.jc, ai: st.ai, lines: st.fwrap.balanced().then_some(st.flines as usize) }
    }
    /// Children in display order.
    pub fn ordered(&self, b: &Bx) -> Vec<B> {
        let mut v: Vec<B> = b.kids.iter().filter(|k| !k.oof()).cloned().collect();
        v.sort_by_key(|k| k.st.order);
        v
    }
    pub fn mm_flex(&self, b: &Bx) -> (f32, f32) {
        let st = &b.st;
        let d = self.flex_dirs(st);
        let v: Vec<_> = self.ordered(b);
        let gap = st.gap.1.as_ref().map(|g| g.get(0.0)).unwrap_or(0.0);
        let ax = Ax::of(st);
        let mut r = (0f32, 0f32);
        let mut each = vec![];
        if !d.row {
            for k in &v {
                let c = self.mm_signed(k, st);
                r = (r.0.max(c.0), r.1.max(c.1))
            }
            if d.wrap != FlexWrap::No && v.len() > 1 {
                // Several columns: they are formed at the width of the largest child
                let (bo, pa) = (self.border(b), self.padding(b, 0.0));
                // Balanced: the room of each column is a share of the width
                let n = d.lines.unwrap_or(1).min(v.len()) as f32;
                let w = r.1 * n + gap * (n - 1.0) + sum(&bo, ax.is, ax.ie) + sum(&pa, ax.is, ax.ie);
                let fh = self.mm_ph.get().map(|h| h + sum(&bo, ax.bs, ax.be) + sum(&pa, ax.bs, ax.be));
                self.flex(b, &Cs { fw: Some(w), fh, ph: None, ..Cs::new(w, None) });
                r.1 = r.1.max(self.lines_w.get())
            }
            return (r.0.max(0.0), r.1.max(0.0));
        }
        // Known height of the container: a stretched child gets its width from it through its aspect ratio
        let hint = self.given_h.get().filter(|g| g.0 == b.id).map(|g| g.1);
        let cross = hint.or_else(|| self.bsize_def(b, &Cs { ph: None, ..Cs::new(0.0, None) })).filter(|_| d.wrap == FlexWrap::No).map(|h| {
            let (bo, pa) = (self.border(b), self.padding(b, 0.0));
            (h - sum(&bo, ax.bs, ax.be) - sum(&pa, ax.bs, ax.be)).max(0.0)
        });
        let old = matches!(st.display, Disp::WebkitBox | Disp::WebkitInlineBox);
        for (i, k) in v.iter().enumerate() {
            let ks = &k.st;
            let pv = st.wm.vertical();
            // A drawing with proportions only fills the room, still unknown here: a keyword sets it no bound
            let free = |s: &Size| k.only_ratio() && matches!(s, Size::Min | Size::Max | Size::Fit | Size::Content);
            let mut c = self.mm_signed(k, st);
            let (bo, pa, ma) = (self.border(k), self.padding(k, 0.0), self.margin(ks, 0.0));
            let pb = sum(&bo, ax.is, ax.ie) + sum(&pa, ax.is, ax.ie);
            let m = sum(&ma, ax.is, ax.ie);
            let (s, mn, mx) = (sz(ks, pv), sz_min(ks, pv), sz_max(ks, pv));
            let mut tied = false;
            if let (Some(h), Some((r, bb)), true) = (cross, self.ratio(k), s.is_auto() && sz(ks, !pv).is_auto()) {
                let al = if ks.as_.k == Al::Auto { d.ai.k } else { ks.as_.k };
                if matches!(al, Al::Stretch | Al::Normal) && !ks.margin[ax.bs].is_auto() && !ks.margin[ax.be].is_auto() {
                    let h = self.clamp_bs(k, (h - sum(&ma, ax.bs, ax.be)).max(0.0), &Cs { ph: None, ..Cs::new(0.0, None) }, None);
                    let w = if ks.wm.vertical() == pv { self.ratio_is(k, h, r, bb, &bo, &pa) } else { self.ratio_bs(k, h, r, bb, &bo, &pa) };
                    let lim = |s: &Size| if free(s) { None } else { self.item_size(st, k, s, true, None, 0.0, None) };
                    let w = lim(mx).map_or(w, |x| w.min(x));
                    let w = lim(mn).map_or(w, |x| w.max(x));
                    c = if k.is_repl() { (w + m, w + m) } else { ((c.0).max(w + m), (c.1).max(w + m)) };
                    tied = true
                }
            }
            if !old && !tied {
                // Wrapped row: the base does not change the minimum contribution
                let least = (d.wrap != FlexWrap::No).then_some(c.0);
                // The flex base limits the contribution of a child that does not grow, or does not shrink
                let basis = if ks.basis.is_auto() { s } else { &ks.basis };
                let base = match basis {
                    Size::Len(l) if !l.has_pct() => Some(self.item_size(st, k, basis, true, None, 0.0, None).unwrap_or(pb)),
                    _ => None,
                };
                if let Some(x) = base.map(|x| x + m) {
                    if ks.shrink == 0.0 {
                        c = (c.0.max(x), c.1.max(x))
                    }
                    if ks.grow == 0.0 {
                        let lo = if mn.is_auto() && !ks.scrolls() && ks.wm.vertical() == pv { (self.mm(k).0 + pb).min(self.item_size(st, k, s, true, None, 0.0, None).unwrap_or(f32::MAX)) + m } else { 0.0 };
                        c = (c.0.min(x).max(lo), c.1.min(x).max(lo))
                    }
                    let lim = |s: &Size| if free(s) || matches!(s, Size::Len(l) if l.has_pct()) { None } else { self.item_size(st, k, s, true, None, 0.0, None) };
                    if let Some(x) = lim(mx) {
                        c = (c.0.min(x + m), c.1.min(x + m))
                    }
                    if let Some(x) = lim(mn) {
                        c = (c.0.max(x + m), c.1.max(x + m))
                    }
                }
                c.0 = least.unwrap_or(c.0);
            }
            let g = if i > 0 { gap } else { 0.0 };
            r.1 += c.1 + g;
            each.push(c.1.max(0.0));
            if d.wrap == FlexWrap::No { r.0 += c.0 + g } else { r.0 = r.0.max(c.0) }
        }
        if let Some(n) = d.lines.filter(|n| *n > 1) {
            r.1 = tightest(&each, gap, n)
        }
        (r.0.max(0.0), r.1.max(0.0))
    }
    /// Lays out a child with sizes given on the container's axes.
    #[allow(clippy::too_many_arguments)]
    pub fn lay_item(&self, p: &Style, k: &B, w: f32, h: Option<f32>, fi: Option<f32>, fb: Option<f32>, fdef: bool, stretch: bool) -> Rc<Frag> {
        let mut c = self.child_cs(p, &k.st, w, h, None);
        c.fdef = fdef;
        c.frag = self.item_frag.take();
        c.tail = self.item_tail.take();
        if p.wm.vertical() == k.st.wm.vertical() {
            c.fw = fi;
            c.fh = fb;
            c.shrink = !stretch;
            c.stretch = stretch
        } else {
            c.fw = fb;
            c.fh = fi;
            c.fdef = true;
            c.shrink = true;
            c.hstretch = stretch && fi.is_none()
        }
        self.layout_new(k, &c)
    }
    /// Written size of a child on the inline (true) or block axis of the container, as a border box.
    pub fn item_size(&self, p: &Style, k: &Bx, s: &Size, inline: bool, base: Option<f32>, w: f32, avail: Option<f32>) -> Option<f32> {
        let a = Ax::of(p);
        let (bo, pa) = (self.border(k), self.padding(k, w));
        let pb = if inline { sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie) } else { sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be) };
        let bx = |v: f32| if k.st.border_box { v.max(pb) } else { v.max(0.0) + pb };
        let same = p.wm.vertical() == k.st.wm.vertical();
        // A drawing without a size, only proportions: its natural width is the available room
        let bare = || k.only_ratio();
        match s {
            Size::Len(l) => l.opt(base).map(bx),
            Size::Min | Size::Max | Size::Fit | Size::Content if same && inline && bare() => {
                let ma = self.margin(&k.st, w);
                Some((avail.unwrap_or(w) - sum(&ma, a.is, a.ie)).max(pb))
            }
            Size::Min if same && inline => Some(self.mm(k).0 + pb),
            Size::Max | Size::Content if same && inline => Some(self.mm(k).1 + pb),
            Size::Fit if same && inline => {
                let m = self.mm(k);
                let ma = self.margin(&k.st, w);
                Some((avail.unwrap_or(w) - sum(&ma, a.is, a.ie)).max(m.0 + pb).min(m.1 + pb))
            }
            Size::FitLen(l) if same && inline => {
                let m = self.mm(k);
                Some(bx(l.get(w)).max(m.0 + pb).min(m.1 + pb))
            }
            Size::Stretch => {
                let ma = self.margin(&k.st, w);
                avail.or(base).map(|v| (v - if inline { sum(&ma, a.is, a.ie) } else { sum(&ma, a.bs, a.be) }).max(pb))
            }
            Size::CalcSize(z, e) => {
                let v = match &**z {
                    Size::Auto if same && inline => self.item_size(p, k, &Size::Fit, inline, base, w, avail),
                    z => self.item_size(p, k, z, inline, base, w, avail),
                }?;
                Some(self.resized(k, e, v, pb, base))
            }
            _ => None,
        }
    }
    pub fn flex(&self, b: &Bx, cs: &Cs) -> Frag {
        let st = &b.st;
        let a = Ax::of(st);
        let wm = st.wm;
        let v = wm.vertical();
        let d = self.flex_dirs(st);
        let old = matches!(st.display, Disp::WebkitBox | Disp::WebkitInlineBox);
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let w = self.isize(b, cs);
        let cw = (w - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie)).max(0.0);
        let (top, bot, start) = (bo[a.bs] + pa[a.bs], bo[a.be] + pa[a.be], bo[a.is] + pa[a.is]);
        let hdef = self.bsize_def(b, cs).map(|h| (h - top - bot).max(0.0));
        let ratio_h = if hdef.is_none() { self.ratio(b).map(|(r, bb)| (self.ratio_bs(b, w, r, bb, &bo, &pa) - top - bot).max(0.0)) } else { None };
        let hd = hdef.or(ratio_h);
        // Height bounds of the container
        let hmax = {
            let m = self.clamp_bs(b, 1e7, cs, None);
            if m < 1e6 { Some((m - top - bot).max(0.0)) } else { None }
        };
        let hmin = (self.clamp_bs(b, 0.0, cs, None) - top - bot).max(0.0);
        let (gm, gc) = {
            let g = |g: &Option<LP>, b: f32| g.as_ref().map(|g| g.get(b)).unwrap_or(0.0);
            let (r, c) = (g(&st.gap.0, hd.unwrap_or(0.0)), g(&st.gap.1, cw));
            if d.row { (c, r) } else { (r, c) }
        };
        // Edges: start and end of the main axis, then of the other, before reversal
        let e = if d.row { [a.is, a.ie, a.bs, a.be] } else { [a.bs, a.be, a.is, a.ie] };
        let main_avail = if d.row { Some(cw) } else { hd };
        let cross_def = if d.row { hd } else { Some(cw) };
        let mut items: Vec<It> = vec![];
        let kids = self.ordered(b);
        // Balanced: each child is measured in the share of a line
        let share = |v: f32| match d.lines.map(|n| n.min(kids.len()).max(1) as f32) {
            Some(n) if n > 1.0 => ((v - gc * (n - 1.0)) / n).max(0.0),
            _ => v,
        };
        let (cw1, hd1) = if d.row { (cw, hd.map(share)) } else { (share(cw), hd) };
        for k in kids.iter().cloned() {
            let ks = &k.st;
            let ma = self.margin(ks, cw);
            let (kb, kp) = (self.border(&k), self.padding(&k, cw));
            let pb = kb[e[0]] + kb[e[1]] + kp[e[0]] + kp[e[1]];
            let cpb = kb[e[2]] + kb[e[3]] + kp[e[2]] + kp[e[3]];
            let m = [ma[e[0]], ma[e[1]], ma[e[2]], ma[e[3]]];
            let auto = [ks.margin[e[0]].is_auto(), ks.margin[e[1]].is_auto(), ks.margin[e[2]].is_auto(), ks.margin[e[3]].is_auto()];
            let same = ks.wm.vertical() == v;
            let mut alg = if ks.as_.k == Al::Auto || old { d.ai } else { ks.as_ };
            if alg.k == Al::Normal {
                alg.k = Al::Stretch
            }
            // Size properties on each axis of the container
            let mv = d.row == v; // vertical main axis?
            let (ms, mn, mx) = (sz(ks, mv), sz_min(ks, mv), sz_max(ks, mv));
            let (cz, cn, cx) = (sz(ks, !mv), sz_min(ks, !mv), sz_max(ks, !mv));
            let msize = |s: &Size| self.item_size(st, &k, s, d.row, main_avail, cw, main_avail);
            let csize = |s: &Size| self.item_size(st, &k, s, !d.row, cross_def, cw, cross_def);
            let single = d.wrap == FlexWrap::No;
            let cclamp = |c: f32| {
                let c = csize(cx).map(|x| c.min(x)).unwrap_or(c);
                csize(cn).map(|x| c.max(x)).unwrap_or(c).max(cpb)
            };
            // Definite cross size: written, or stretched in a single-line container
            let cdef = csize(cz).map(cclamp).or_else(|| {
                if alg.k == Al::Stretch && single && cz.is_auto() && !auto[2] && !auto[3] {
                    cross_def.map(|c| cclamp(c - m[2] - m[3]))
                } else {
                    None
                }
            });
            let basis = if matches!(ks.basis, Size::Auto) || old { ms.clone() } else { ks.basis.clone() };
            let ratio = self.ratio(&k);
            // Main length obtained from the aspect ratio
            let via = |c: f32| -> Option<f32> {
                let (r, bb) = ratio?;
                // r = physical width/height
                let r = if mv { 1.0 / r } else { r };
                Some(if bb { (c * r).max(pb) } else { (c - cpb).max(0.0) * r + pb })
            };
            // The child without its written sizes on the main axis
            let bare = || -> B {
                if matches!(ms, Size::Auto) && matches!(mn, Size::Auto) && matches!(mx, Size::None) {
                    return k.clone();
                }
                let mut x = crate::boxes::clone(&k);
                let mut z = (*k.st).clone();
                if mv {
                    z.height = Size::Auto;
                    z.min_h = Size::Auto;
                    z.max_h = Size::None
                } else {
                    z.width = Size::Auto;
                    z.min_w = Size::Auto;
                    z.max_w = Size::None
                }
                x.st = Rc::new(z);
                x.id |= 1 << 39;
                Rc::new(x)
            };
            let content = |min: bool| -> f32 {
                // Content size on the main axis
                if let Some(x) = cdef.filter(|_| k.is_repl() && !d.row && same).and_then(via) {
                    return x;
                }
                if k.is_repl() {
                    let c = self.child_cs(st, ks, cw, None, None);
                    let mut x = crate::boxes::clone(&k);
                    let mut z = (*k.st).clone();
                    if mv { z.height = Size::Auto } else { z.width = Size::Auto }
                    if mv { z.min_h = Size::Auto; z.max_h = Size::None } else { z.min_w = Size::Auto; z.max_w = Size::None }
                    x.st = Rc::new(z);
                    let r = self.repl_size(&x, &c);
                    let r = if same { r } else { (r.1, r.0) };
                    return if d.row { r.0 } else { r.1 };
                }
                if d.row {
                    if same {
                        let r = self.mm_in(&k, cdef.map(|c| (c - cpb).max(0.0)));
                        // Automatic repetitions: their number follows the percentage bounds
                        let far = |s: &Size| matches!(s, Size::Len(l) if l.has_pct());
                        let r = if ks.display.is_grid() && main_avail.is_some() && (far(mn) || far(mx)) {
                            let lim = |s: &Size| far(s).then(|| msize(s)).flatten().map(|x| (x - pb).max(0.0));
                            self.mm_grid_in(&k, lim(mx), lim(mn))
                        } else {
                            r
                        };
                        if let Some(x) = cdef.and_then(via) {
                            return x.max(r.0 + pb);
                        }
                        let r = if min { r.0 } else { r.1 } + pb;
                        let r = csize(cx).and_then(via).map_or(r, |x| r.min(x));
                        return csize(cn).and_then(via).map_or(r, |x| r.max(x));
                    }
                    let f = self.lay_item(st, &bare(), cw, hd1, None, cdef, true, false);
                    return f.is(wm);
                }
                // Column: height of the content at the cross width
                let kk = bare();
                if !same {
                    let r = self.mm(&kk);
                    return if min { r.0 } else { r.1 } + pb;
                }
                self.lay_item(st, &kk, if cdef.is_some() { cw } else { cw1 }, hd, cdef, None, false, false).bs(wm)
            };
            let base = match &basis {
                Size::Len(l) if l.has_pct() && main_avail.is_none() => None,
                Size::Auto | Size::Content => None,
                // A drawing that only has proportions follows the height of its line
                Size::Min | Size::Max | Size::Fit if cdef.is_some() && matches!(&k.k, crate::boxes::K::Repl(r) if r.w.is_none() && r.h.is_none() && r.ratio.is_some()) => None,
                s => msize(s),
            };
            // A table counts its caption on top of its written height
            let base = if !d.row && same && matches!(ks.display, Disp::Table) && base.is_some() && k.kids.iter().any(|x| x.st.display == Disp::Caption) {
                let f = self.lay_item(st, &k, cw, hd, cdef, None, false, false);
                let caption: f32 = f.kids.iter().filter(|x| x.f.st.display == Disp::Caption).map(|x| x.f.bs(wm)).sum();
                base.map(|b| b + caption)
            } else {
                base
            };
            let known = base.is_some() && !matches!(basis, Size::Min | Size::Max | Size::Fit) || cdef.is_some() && ratio.is_some();
            let base = base.unwrap_or_else(|| {
                if let (Some(c), Some(_)) = (cdef, ratio) {
                    if let Some(x) = via(c) {
                        return x;
                    }
                }
                let x = content(matches!(basis, Size::Min));
                if d.row || !same || k.is_repl() || ratio.is_none() {
                    return x;
                }
                // Width bounds carried over to the height
                let x = csize(cx).and_then(via).map_or(x, |y| x.min(y));
                csize(cn).and_then(via).map_or(x, |y| x.max(y))
            });
            // A keyword on the child's block axis: the height of its content
            let block = d.row != same;
            let msize = |s: &Size| msize(s).or_else(|| (block && matches!(s, Size::Min | Size::Max | Size::Fit | Size::FitLen(_) | Size::Content)).then(|| content(false)));
            let mut max = msize(mx).unwrap_or(f32::MAX);
            // calc-size(auto, …) starts from the automatic minimum
            let (mn, post) = match mn {
                Size::CalcSize(z, e) if z.is_auto() => (&**z, Some(e)),
                s => (s, None),
            };
            let mut min = match mn {
                Size::Auto => {
                    let scroll = ks.scrolls();
                    if scroll || (old && false) {
                        0.0
                    } else {
                        let drawn = matches!(&k.k, crate::boxes::K::Repl(r) if r.w.is_none() && r.h.is_none()) && matches!(ms, Size::Min | Size::Max | Size::Fit | Size::Content);
                        let spec = msize(ms).filter(|_| !matches!(ms, Size::Auto) && !drawn);
                        let trans = if ratio.is_some() { cdef.filter(|_| csize(cz).is_some() || k.is_repl()).and_then(via) } else { None };
                        let mut c = match cdef.filter(|_| k.is_repl() && ratio.is_some()).and_then(via) {
                            Some(c) => c,
                            _ => content(true),
                        };
                        if ratio.is_some() {
                            // Transferred cross bounds
                            if let Some(x) = csize(cx).and_then(via) {
                                c = c.min(x)
                            }
                            if let Some(x) = csize(cn).and_then(via) {
                                c = c.max(x)
                            }
                        }
                        let c = c.min(max);
                        match (spec, trans) {
                            (Some(s), _) => s.min(c),
                            (None, Some(t)) if k.is_repl() => t.min(c),
                            _ => c,
                        }
                    }
                }
                s => msize(s).unwrap_or(0.0),
            }
            .max(pb);
            if let Some(e) = post {
                min = self.resized(&k, e, min, pb, main_avail)
            }
            if matches!(ks.display, Disp::Table) && d.row {
                min = min.max(self.mm(&k).0 + pb)
            }
            max = max.max(min);
            let (grow, shrink) = if old { (ks.box_flex, if ks.box_flex > 0.0 { 1.0 } else { 0.0 }) } else { (ks.grow, ks.shrink) };
            items.push(It { b: k.clone(), m, auto, base: base.max(pb), hypo: base.max(min).min(max).max(min), min, max, main: 0.0, cross: 0.0, pb, known, grow, shrink, al: alg, f: None, frozen: false, asc: 0.0, far: false })
        }
        // Lines
        let limit = if d.row { cw } else { hd.or(hmax).unwrap_or(f32::MAX) };
        let mut lines: Vec<std::ops::Range<usize>> = vec![];
        if d.wrap == FlexWrap::No {
            if !items.is_empty() {
                lines.push(0..items.len())
            }
        } else if let Some(n) = d.lines.filter(|_| !items.is_empty() && items.len() < 2000) {
            let v: Vec<f32> = items.iter().map(|t| (t.hypo + t.m[0] + t.m[1]).max(0.0)).collect();
            let n = filled(&v, gm, limit).max(n).min(v.len());
            lines = balanced(&v, gm, if limit > 1e7 { tightest(&v, gm, n) } else { limit }, n)
        } else {
            let mut s = 0;
            let mut x = 0f32;
            for (i, t) in items.iter().enumerate() {
                let o = t.hypo + t.m[0] + t.m[1];
                if i > s && x + gm + o > limit + 0.01 {
                    lines.push(s..i);
                    s = i;
                    x = 0.0
                }
                x += o + if i > s { gm } else { 0.0 }
            }
            if s < items.len() {
                lines.push(s..items.len())
            }
        }
        // Main size of the container
        let mut inner = match main_avail.or(cs.fh.map(|h| (h - top - bot).max(0.0))) {
            Some(m) => m,
            None => {
                let mut m = 0f32;
                for l in &lines {
                    let t: f32 = items[l.clone()].iter().map(|t| t.hypo + t.m[0] + t.m[1]).sum::<f32>() + gm * (l.len() as f32 - 1.0).max(0.0);
                    m = m.max(t)
                }
                let m = if !d.row && matches!(sz(st, !v), Size::CalcSize(..)) { self.bsize(b, cs, w, m + top + bot) - top - bot } else { m };
                let m = m.max(hmin);
                hmax.map(|x| m.min(x)).unwrap_or(m).max(hmin)
            }
        };
        // Height obtained from the aspect ratio: the content remains its automatic minimum
        let roomy = ratio_h.is_some() && !matches!(sz(st, !v), Size::Len(l) if l.has_pct()) && cs.fh.is_none() && sz_min(st, !v).is_auto() && !st.scrolls();
        if !d.row && roomy {
            for l in &lines {
                let t: f32 = items[l.clone()].iter().map(|t| t.hypo + t.m[0] + t.m[1]).sum::<f32>() + gm * (l.len() as f32 - 1.0).max(0.0);
                inner = inner.max(hmax.map_or(t, |x| t.min(x)))
            }
        }
        for l in &lines {
            resolve(&mut items[l.clone()], inner, gm)
        }
        // Cross sizes
        let col_def = !d.row && hd.is_some();
        for t in items.iter_mut() {
            let k = &t.b;
            let mv = d.row == v;
            let cz = sz(&k.st, !mv);
            let f = if d.row {
                self.lay_item(st, k, cw, if v == k.st.wm.vertical() { hd } else { hd1 }, Some(t.main), None, true, false)
            } else {
                // Width: fitted to the content (stretching comes later)
                let str_ = t.al.k == Al::Stretch && cz.is_auto() && !t.auto[2] && !t.auto[3] && d.wrap == FlexWrap::No;
                self.lay_item(st, k, if cz.is_auto() { cw1 } else { cw }, hd, None, Some(t.main), col_def || t.known, str_)
            };
            t.cross = if d.row { f.bs(wm) } else { f.is(wm) };
            (t.asc, t.far) = self.joint(&f, k, st, !d.row, t.al.k == Al::LastBaseline);
            t.f = Some(f)
        }
        // Height of each line
        let mut lc: Vec<f32> = vec![];
        for l in &lines {
            let (mut c, mut up, mut dn) = (0f32, [f32::MIN; 2], [f32::MIN; 2]);
            for t in &items[l.clone()] {
                let o = t.cross + t.m[2] + t.m[3];
                if matches!(t.al.k, Al::Baseline | Al::LastBaseline) && !t.auto[2] && !t.auto[3] {
                    let i = t.far as usize;
                    up[i] = up[i].max(t.asc + t.m[2]);
                    dn[i] = dn[i].max(o - t.asc - t.m[2])
                } else {
                    c = c.max(o)
                }
            }
            lc.push(c.max(up[0] + dn[0]).max(up[1] + dn[1]))
        }
        let single = d.wrap == FlexWrap::No;
        if single && lines.len() == 1 {
            if let Some(c) = cross_def.or(cs.fh.filter(|_| d.row).map(|h| (h - top - bot).max(0.0))) {
                // A stretched child takes this height, it does not enlarge it
                    let t = items.iter().filter(|t| t.al.k != Al::Stretch || t.auto[2] || t.auto[3] || !sz(&t.b.st, !v).is_auto()).map(|t| t.cross + t.m[2] + t.m[3]).fold(0.0, f32::max);
                    lc[0] = if roomy && d.row { c.max(hmax.map_or(t, |x| t.min(x))) } else { c }
            } else if d.row {
                lc[0] = lc[0].max(hmin).min(hmax.unwrap_or(f32::MAX)).max(hmin)
            }
        }
        self.lines_w.set(lc.iter().sum::<f32>() + gc * (lc.len() as f32 - 1.0).max(0.0));
        let sumc: f32 = lc.iter().sum::<f32>() + gc * (lc.len() as f32 - 1.0).max(0.0);
        let content_h = if d.row { sumc } else { inner };
        let content_h = if lines.is_empty() && self.typed(b) { content_h.max(self.lh(st)) } else { content_h };
        let h = self.bsize(b, cs, w, content_h + top + bot).max(self.quirk_fill(b, cs).unwrap_or(0.0));
        let ih = (h - top - bot).max(0.0);
        let total_c = if d.row { ih } else { cw };
        if !d.row {
            // The final height can exceed the content
            if hd.is_none() && (ih - inner).abs() > 0.01 {
                inner = ih
            }
        }
        // Lines between themselves
        let mut ac = st.ac;
        if ac.k == Al::Normal {
            ac.k = Al::Stretch
        }
        let mut free = total_c - sumc;
        let nl = lines.len() as f32;
        if ac.k == Al::Stretch && !single && free > 0.0 {
            for c in lc.iter_mut() {
                *c += free / nl
            }
            free = 0.0
        }
        let rev_c = d.wrap.rev();
        let (mut y, gapx) = if single { (0.0, 0.0) } else { spread(ac, free, lines.len(), rev_c, false) };
        let mut asm = Asm::new(st);
        let mut base = None;
        let mut lastb = None;
        let mut order: Vec<usize> = (0..lines.len()).collect();
        let _ = &mut order;
        let mut marks: Vec<(f32, f32, Vec<(f32, f32)>)> = vec![];
        let mut put: Vec<(usize, usize, f32)> = vec![];
        for (li, l) in lines.iter().enumerate() {
            let c = lc[li];
            let lpos = if rev_c { total_c - y - c } else { y };
            marks.push((lpos, lpos + c, vec![]));
            // Stretching
            for t in items[l.clone()].iter_mut() {
                let k = &t.b;
                let mv = d.row == v;
                if t.al.k == Al::Stretch && sz(&k.st, !mv).is_auto() && !t.auto[2] && !t.auto[3] {
                    let cz = |s: &Size| self.item_size(st, k, s, !d.row, cross_def, cw, cross_def);
                    let (kb, kp) = (self.border(k), self.padding(k, cw));
                    let cpb = kb[e[2]] + kb[e[3]] + kp[e[2]] + kp[e[3]];
                    let mut x = (c - t.m[2] - t.m[3]).max(0.0);
                    x = cz(sz_max(&k.st, !mv)).map(|m| x.min(m)).unwrap_or(x);
                    x = cz(sz_min(&k.st, !mv)).map(|m| x.max(m)).unwrap_or(x).max(cpb);
                    let same_h = (x - t.cross).abs() < 0.005;
                    if !same_h || d.row {
                        // Even at the same size, the height becomes definite for percentages
                        let f = if d.row { self.lay_item(st, k, cw, hd, Some(t.main), Some(x), true, false) } else { self.lay_item(st, k, cw, hd, Some(x), Some(t.main), true, false) };
                        t.f = Some(f);
                        t.cross = x
                    }
                }
            }
            // Wrapped columns: a child fitted to its content is measured again in the width of its line
            if !d.row && !single && (c - cw).abs() > 0.005 {
                for t in items[l.clone()].iter_mut() {
                    let k = &t.b;
                    let stretched = t.al.k == Al::Stretch && !t.auto[2] && !t.auto[3];
                    if !stretched && sz(&k.st, !(d.row == v)).is_auto() && k.st.wm.vertical() == v && !k.is_repl() {
                        let mut f = self.lay_item(st, k, c, hd, None, Some(t.main), true, false);
                        // Its percentage bounds remain shares of the container
                        let lim = |s: &Size| matches!(s, Size::Len(l) if l.has_pct()).then(|| self.item_size(st, k, s, true, Some(cw), cw, None)).flatten();
                        let x = lim(sz_max(&k.st, v)).map_or(f.is(wm), |x| x.min(f.is(wm)));
                        let x = lim(sz_min(&k.st, v)).map_or(x, |y| x.max(y));
                        if (x - f.is(wm)).abs() > 0.005 {
                            f = self.lay_item(st, k, cw, hd, Some(x), Some(t.main), true, false)
                        }
                        t.cross = f.is(wm);
                        t.f = Some(f)
                    }
                }
            }
            // Automatic margins and distribution
            let its = &mut items[l.clone()];
            let used: f32 = its.iter().map(|t| t.main + t.m[0] + t.m[1]).sum::<f32>() + gm * (its.len() as f32 - 1.0);
            let mut free = inner - used;
            let autos = its.iter().map(|t| t.auto[0] as u32 + t.auto[1] as u32).sum::<u32>();
            if autos > 0 && free > 0.0 {
                // Each one takes its share of what remains, to a 64th of a pixel
                let (mut left, mut n) = ((free * 64.0).round(), autos as f32);
                let mut take = || {
                    let e = (left / n + 0.5).floor();
                    left -= e;
                    n -= 1.0;
                    e / 64.0
                };
                for t in its.iter_mut() {
                    if t.auto[0] {
                        t.m[0] = take()
                    }
                    if t.auto[1] {
                        t.m[1] = take()
                    }
                }
                free = 0.0
            }
            let mut jc = d.jc;
            jc.k = side(st, d.row, jc.k);
            let (mut x, gx) = spread(jc, free, its.len(), d.rev, true);
            // Children whose lines progress the opposite way form a second group, aligned on the other edge
            let group = |o: bool| {
                let g = || its.iter().filter(|t| matches!(t.al.k, Al::Baseline | Al::LastBaseline) && !t.auto[2] && !t.auto[3] && t.far == o);
                (g().map(|t| t.asc + t.m[2]).fold(f32::MIN, f32::max), g().map(|t| t.cross + t.m[3] - t.asc).fold(f32::MIN, f32::max))
            };
            let groups = [group(false), group(true)];
            let mut first_b: Option<f32> = None;
            let mut any_b: Option<f32> = None;
            let mut last_b: Option<f32> = None;
            for (ti, t) in its.iter_mut().enumerate() {
                let room = c - t.cross - t.m[2] - t.m[3];
                let cy = if (t.auto[2] || t.auto[3]) && room > 0.0 {
                    match (t.auto[2], t.auto[3]) {
                        (true, true) => room / 2.0,
                        (true, false) => room,
                        _ => 0.0,
                    }
                } else if t.auto[2] || t.auto[3] {
                    0.0
                } else {
                    let ks = &t.b.st;
                    let mut k = t.al.k;
                    if t.al.safe && room < 0.0 {
                        k = Al::Start
                    }
                    match k {
                        Al::Center | Al::AnchorCenter => room / 2.0,
                        Al::FlexEnd => if rev_c { 0.0 } else { room },
                        Al::End => room,
                        Al::FlexStart | Al::Stretch => if rev_c { room } else { 0.0 },
                        Al::SelfStart | Al::SelfEnd => {
                            // Start edge of the child itself
                            let ka = Ax::of(ks);
                            let s0 = if ka.is == e[2] || ka.bs == e[2] { 0.0 } else { room };
                            if k == Al::SelfStart { s0 } else { room - s0 }
                        }
                        Al::Baseline | Al::LastBaseline => {
                            // Start and end swapped: the group is aligned on the other edge
                            let (up, dn) = groups[t.far as usize];
                            up - t.asc - t.m[2] + if rev_c != t.far { c - up - dn } else { 0.0 }
                        }
                        _ => 0.0,
                    }
                };
                let mpos = ((x + t.m[d.rev as usize]) as f64 * 64.0 - 0.5 - 1e-3).ceil() as f32 / 64.0;
                x += t.main + t.m[0] + t.m[1] + gm + gx;
                let mpos = if d.rev { inner - mpos - t.main } else { mpos };
                marks[li].2.push((mpos - t.m[0], mpos + t.main + t.m[1]));
                let cpos = if rev_c { total_c - y - c + cy + t.m[2] } else { y + cy + t.m[2] };
                let (mpos, cpos) = (q(mpos), q(cpos));
                let (i, bb) = if d.row { (mpos, cpos) } else { (cpos, mpos) };
                let f = t.f.clone().unwrap();
                let asc = self.item_base(&f, &t.b, st, true, false);
                let abl = top + bb + asc;
                if t.al.k == Al::Baseline && first_b.is_none() && d.row {
                    first_b = Some(abl)
                }
                // Reversed direction: the first child on screen is the last one placed
                if any_b.is_none() || d.rev {
                    any_b = Some(abl)
                }
                if last_b.is_none() || !d.rev {
                    last_b = Some(top + bb + self.item_base(&f, &t.b, st, true, true))
                }
                put.push((li, l.start + ti, bb));
                asm.v.push((start + i, top + bb, crate::layout::reuse(&f)))
            }
            // Lines stacked in reverse: the last one gives the first baseline
            let one = first_b.or(any_b);
            let end = if d.row { one } else { last_b };
            if rev_c {
                base = one.or(base);
                lastb = lastb.or(end)
            } else {
                base = base.or(one);
                lastb = end.or(lastb)
            }
            y += c + gc + gapx
        }
        // In columns: lines and children broken or pushed
        let mut h = h;
        if let Some(fr) = cs.frag.filter(|_| !st.scrolls() && st.contain & 1 == 0) {
            let fr = (fr.0, fr.1 + top);
            let cv = d.row == v;
            let relay = |t: &It, fb: Option<f32>, at: Option<(f32, f32)>| -> Rc<Frag> {
                self.item_frag.set(at);
                let mut own = None;
                if !d.row && fb.is_none() && !t.b.st.basis.is_auto() && !sz(&t.b.st, !v).is_auto() {
                    // Starting size taken from the content: the written height no longer counts
                    let mut k = crate::boxes::clone(&t.b);
                    let mut s = (*k.st).clone();
                    if v { s.width = Size::Auto } else { s.height = Size::Auto }
                    k.st = Rc::new(s);
                    own = Some(Rc::new(k))
                }
                if let Some(k) = &own {
                    return self.lay_item(st, k, cw, hd, Some(t.cross), fb, true, false)
                }
                if d.row { self.lay_item(st, &t.b, cw, hd, Some(t.main), fb, true, false) } else { self.lay_item(st, &t.b, cw, hd, Some(t.cross), fb, true, false) }
            };
            let auto = |t: &It| {
                let s = sz(&t.b.st, !v);
                let s = if d.row || hd.is_some() || s.is_auto() || t.b.st.basis.is_auto() { s } else { &t.b.st.basis };
                (s.is_auto() || matches!(s, Size::Min | Size::Max | Size::Fit | Size::Content)) && (d.row || !(hd.is_some() && t.shrink > 0.0 && !sz_min(&t.b.st, !v).is_auto()))
            };
            let _ = cv;
            let orig: Vec<Rc<Frag>> = asm.v.iter().map(|k| k.2.clone()).collect();
            let mut end = 0f32;
            if d.row {
                let mut lo: Vec<usize> = (0..lines.len()).collect();
                lo.sort_by(|a, b| marks[*a].0.total_cmp(&marks[*b].0));
                let mut dl = 0f32;
                let mut after = false;
                let mut nob = false;
                let mut seq: Vec<Seq> = vec![];
                let mut early: Vec<usize> = if cs.tail && lo.len() > 1 { vec![lo.len() - 1] } else { vec![] };
                let marks0 = marks.clone();
                let mut n = 0;
                while n < lo.len() {
                    let li = lo[n];
                    let l = lines[li].clone();
                    let (s0, e0) = (marks0[li].0, marks0[li].1);
                    let must = after || early.contains(&n) || items[l.clone()].iter().any(|t| edge(&t.b, true).0);
                    let stay = nob || items[l.clone()].iter().any(|t| edge(&t.b, true).1);
                    nob = items[l.clone()].iter().any(|t| edge(&t.b, false).1);
                    let g0 = if n > 0 { (s0 - marks0[lo[n - 1]].1).max(0.0) } else { 0.0 };
                    skip_gap(fr, s0, g0, must, false, &mut dl);
                    after = items[l.clone()].iter().any(|t| edge(&t.b, false).0);
                    let mut ex;
                    // End of the line when the bottom margin stops at the column
                    let mut cut;
                    let mut first;
                    loop {
                    ex = e0 + dl;
                    cut = f32::MAX;
                    first = f32::MAX;
                    let mut pushed = false;
                    for (z, p) in put.iter().enumerate().filter(|p| p.1.0 == li) {
                        let t = &items[p.1];
                        let y0 = p.2 + dl;
                        let old = orig[z].clone();
                        let str_ = t.al.k == Al::Stretch && sz(&t.b.st, !v).is_auto() && !t.auto[2] && !t.auto[3];
                        let (y, f) = self.lay_brk(&t.b, wm, fr, y0, t.cross, auto(t) && !(str_ && lines.len() == 1 && hdef.is_some()), str_, &old, &|b, at| relay(t, b, at));
                        // The bottom margin does not pass the end of the column; what already overflowed the line does not enlarge it
                        let b = y + f.bs(wm);
                        let m = if t.m[3] > 0.0 && b > 0.03 { t.m[3].min((Self::next_col(fr, b - 0.03) - b).max(0.0)) } else { t.m[3] };
                        if t.m[3] > m && lines.len() == 1 && hdef.is_none() && cs.fh.is_none() {
                            cut = cut.min(b + m)
                        }
                        ex = ex.max(b + m - (p.2 + t.cross + t.m[3] - e0).max(0.0));
                        first = first.min(y);
                        // A top margin is lost in the break: the child leaves alone
                        pushed |= y > y0 + 0.01 && y0 < s0 + dl + t.m[2] + 0.01 && t.m[2] <= 0.0;
                        asm.v[z].1 = top + y;
                        asm.v[z].2 = f
                    }
                    if !pushed || within(fr, s0 + dl) == 0.0 {
                        break;
                    }
                    // A child does not fit: the whole line goes to the next column
                    dl = Self::next_col(fr, s0 + dl) - s0
                    }
                    if cut < ex {
                        ex = cut.max((0..put.len()).filter(|z| put[*z].0 == li).map(|z| asm.v[z].1 - top + asm.v[z].2.bs(wm)).fold(0.0, f32::max))
                    }
                    // Stretched children follow the enlarged line
                    if ex > e0 + dl + 0.01 {
                        for (z, p) in put.iter().enumerate().filter(|p| p.1.0 == li) {
                            let t = &items[p.1];
                            let y = asm.v[z].1 - top;
                            let x = ex - y - t.m[3];
                            if t.al.k == Al::Stretch && sz(&t.b.st, !v).is_auto() && !t.auto[2] && !t.auto[3] && !self.solid(&t.b) && matches!(sz_max(&t.b.st, !v), Size::None) && x > asm.v[z].2.bs(wm) + 0.01 {
                                asm.v[z].2 = relay(t, Some(x), Some((fr.0, fr.1 + y)))
                            }
                        }
                    }
                    marks[li].0 = s0 + dl;
                    dl = ex - e0;
                    marks[li].1 = ex;
                    end = end.max(ex);
                    seq.push((first.max(marks[li].0), stay, must, false));
                    if let Some((j, _)) = back(&seq, fr).filter(|j| !early.contains(&j.0)) {
                        early.push(j);
                        seq.clear();
                        self.short.set(self.short.get().min(ex - marks[li].0));
                        (n, dl, after, nob, end) = (0, 0.0, false, false, 0.0);
                        continue;
                    }
                    if viol(&seq, fr) {
                        self.tied.set(true)
                    }
                    n += 1
                }
                end = end.max(content_h + dl)
            } else {
                for li in 0..lines.len() {
                    let mut zs: Vec<usize> = (0..put.len()).filter(|z| put[*z].0 == li).collect();
                    zs.sort_by(|a, b| put[*a].2.total_cmp(&put[*b].2));
                    let mut dl = 0f32;
                    let mut after = false;
                    let mut nob = false;
                    let mut seq: Vec<Seq> = vec![];
                    let mut early: Vec<(usize, bool)> = vec![];
                    if cs.tail && !zs.is_empty() {
                        let l = zs.len() - 1;
                        early.push((l, self.can_tail(&items[put[zs[l]].1].b)))
                    }
                    let m0 = marks[li].2.clone();
                    let mut n = 0;
                    while n < zs.len() {
                        let z = zs[n];
                        let (_, i, bb) = put[z];
                        let t = &items[i];
                        let (eb, ea) = (edge(&t.b, true), edge(&t.b, false));
                        let must = after || eb.0 && (n > 0 || li > 0) || early.contains(&(n, false));
                        let stay = nob || eb.1;
                        nob = ea.1;
                        // The start margin comes after the break, the gap between two children is lost there
                        let mut dl2 = dl;
                        // The space distributed between two children counts too
                        let g0 = if n > 0 {
                            let p = zs[n - 1];
                            let u = &items[put[p].1];
                            (bb - t.m[0] - put[p].2 - u.main - u.m[1]).max(0.0)
                        } else { 0.0 };
                        skip_gap(fr, bb - t.m[0], g0, must, n == 0 && li > 0 && t.m[0] > 0.0, &mut dl2);
                        let y0 = bb + dl2;
                        let tl = early.contains(&(n, true));
                        after = ea.0;
                        let old = orig[z].clone();
                        let (y, f) = self.lay_brk(&t.b, wm, fr, y0, t.main, auto(t), true, &old, &|b, at| {
                            self.item_tail.set(tl);
                            relay(t, b, at)
                        });
                        let i0 = i - lines[li].start;
                        if let Some(m) = marks[li].2.get_mut(i0) {
                            m.0 = m0[i0].0 + y - bb;
                            m.1 = m0[i0].1 + y + f.bs(wm) - bb - t.main
                        }
                        dl = y + f.bs(wm) - bb - t.main;
                        asm.v[z].1 = top + y;
                        asm.v[z].2 = f;
                        seq.push((y, stay, must, self.can_tail(&t.b)));
                        if let Some(j) = back(&seq, fr).filter(|j| !early.contains(j)) {
                            early.push(j);
                            seq.clear();
                            self.short.set(self.short.get().min(t.main));
                            (n, dl, after, nob) = (0, 0.0, false, false);
                            continue;
                        }
                        if viol(&seq, fr) {
                            self.tied.set(true)
                        }
                        n += 1;
                        // A bottom edge that does not fit under the last child takes it along
                        if n == zs.len() && n > 1 && bot > 0.0 && lines.len() == 1 && hdef.is_none() && cs.fh.is_none() {
                            let b = content_h + dl;
                            let e = Self::next_col(fr, (b - 0.03).max(0.0));
                            let j = (n - 1, false);
                            if b <= e + 0.02 && b + bot > e + 0.02 && !stay && within(fr, y) > 0.0 && !early.contains(&j) {
                                early.push(j);
                                seq.clear();
                                (n, dl, after, nob) = (0, 0.0, false, false)
                            }
                        }
                    }
                    end = end.max(content_h + dl)
                }
            }
            if (end - content_h).abs() > 0.01 && hdef.is_none() && cs.fh.is_none() {
                h = self.bsize(b, cs, w, end + top + bot)
            }
        }
        let ih = if cs.frag.is_some() && hdef.is_none() && cs.fh.is_none() { (h - top - bot).max(0.0) } else { ih };
        let place: Vec<(f32, f32)> = if cs.frag.is_some() && crate::gaps::any(st) { asm.v.iter().take(put.len()).map(|k| (k.1 - top, k.2.bs(wm))).collect() } else { vec![] };
        // Reversed rows and lines are painted in screen order
        if cs.frag.is_none() && (d.rev || rev_c) && put.len() > 1 {
            let mut o: Vec<usize> = (0..put.len()).collect();
            o.sort_by_key(|i| {
                let (l, t) = (put[*i].0 as isize, put[*i].1 as isize);
                (if rev_c { -l } else { l }, if d.rev { -t } else { t })
            });
            let v: Vec<_> = o.iter().map(|i| asm.v[*i].clone()).collect();
            asm.v.splice(..put.len(), v);
        }
        // Positioned boxes: static place from the alignments
        for k in b.kids.iter().filter(|k| k.oof()) {
            let ks = &k.st;
            let jc = side(st, d.row, d.jc.k);
            let mut m = match jc {
                Al::Center | Al::Around | Al::Evenly => 1,
                Al::FlexEnd => 2,
                Al::End => if d.rev { 0 } else { 2 },
                Al::Start => if d.rev { 2 } else { 0 },
                _ => 0,
            };
            if d.rev {
                m = 2 - m
            }
            let ala = if ks.as_.k == Al::Auto { d.ai } else { ks.as_ };
            let (jc_safe, al_safe) = (d.jc.safe, ala.safe);
            let alk = ala.k;
            let mut c = match alk {
                Al::Center | Al::AnchorCenter => 1,
                Al::FlexEnd | Al::LastBaseline => 2,
                Al::End | Al::SelfEnd => if rev_c { 0 } else { 2 },
                Al::Start | Al::SelfStart => if rev_c { 2 } else { 0 },
                _ => 0,
            };
            if rev_c {
                c = 2 - c
            }
            let at = |k: u8, s: f32| [0.0, s / 2.0, s][k as usize];
            let ((ai, ab), (i, bb)) = if d.row { ((m, c), (at(m, cw), at(c, ih))) } else { ((c, m), (at(c, cw), at(m, ih))) };
            asm.oof.push((start + i, top + bb, Oof { bx: k.clone(), x: 0.0, y: 0.0, ax: ai, ay: ab, inl: vec![], wm, dir: st.dir, area: None, safe: if d.row { (jc_safe.then_some(cw), al_safe.then_some(ih)) } else { (al_safe.then_some(cw), jc_safe.then_some(ih)) } }))
        }
        if let Some(m) = &b.marker {
            let mut bs = base.map(|b| (b, b));
            let mut hh = h;
            self.put_marker(b, m, &mut asm, start, top, &mut bs, &mut hh, cs)
        }
        let mut f = self.make(b, FK::Box, w, h, asm, cs, base.map(|x| (x, lastb.unwrap_or(x))));
        if crate::gaps::any(st) {
            let mut spans: Vec<Vec<(f32, f32, bool)>> = vec![];
            if cs.frag.is_some() && d.row {
                spans = vec![vec![]; marks.len()];
                for (z, p) in put.iter().enumerate() {
                    let (y, f) = &place[z];
                    spans[p.0].push((*y, y + f, self.solid2(&items[p.1].b, wm)))
                }
            }
            let l = crate::gaps::flex(st, d.row, inner, &marks, cs.frag.map(|f| (f.0, f.1 + top)), &spans);
            self.put_bars(&mut f, st, l, start, top)
        }
        f
    }
    /// Baseline of a child on the block axis of the container, from its border edge.
    pub fn item_base(&self, f: &Frag, k: &Bx, p: &Style, _row: bool, last: bool) -> f32 {
        let h = f.bs(p.wm);
        // Without a baseline, the edge below, or the middle when the letters are centred
        let none = if crate::inline::central(p) { q(h / 2.0) } else if p.wm == Wm::Vlr { 0.0 } else { h };
        if k.st.wm.vertical() != p.wm.vertical() || k.is_repl() {
            return none;
        }
        match f.base {
            Some(b) => {
                let b = if last { b.1 } else { b.0 };
                // A scrolling box keeps its own within its edges
                let b = if k.st.scrolls() { b.clamp(0.0, h) } else { b };
                if k.st.wm.flipped() != p.wm.flipped() { h - b } else { b }
            }
            None => none,
        }
    }
    /// Place of a child's shared baseline on an axis of the container, from its start edge, and the side its group is aligned on (true: the end).
    pub fn joint(&self, f: &Frag, k: &Bx, p: &Style, inline: bool, last: bool) -> (f32, bool) {
        let ks = &k.st;
        let cross = ks.wm.vertical() != p.wm.vertical();
        if !inline {
            return (self.item_base(f, k, p, true, last), last != (!cross && ks.wm != p.wm));
        }
        let far = match p.wm {
            Wm::Htb if p.rtl() => matches!(ks.wm, Wm::Vlr | Wm::Slr),
            Wm::Htb => matches!(ks.wm, Wm::Vrl | Wm::Srl),
            _ => p.rtl(),
        };
        let w = f.is(p.wm);
        let d = match f.base.filter(|_| cross && !k.is_repl()) {
            Some(b) => {
                let b = if last { b.1 } else { b.0 };
                let same = match p.wm {
                    Wm::Htb => ks.wm.flipped() == p.rtl(),
                    _ => !p.rtl(),
                };
                if same { b } else { w - b }
            }
            // Left edge, middle or top edge of the letters
            None => match p.wm {
                _ if crate::inline::central(p) => q(w / 2.0),
                Wm::Htb => if p.rtl() != (ks.wm == Wm::Slr) { w } else { 0.0 },
                _ => if p.rtl() { 0.0 } else { w },
            },
        };
        (d, last != far)
    }
}
/// Offsets that align the baselines of a same group: (track, side, distance to the edge of that side).
pub fn shims(v: &[Option<(i32, bool, f32)>]) -> Vec<f32> {
    let top = |a: &(i32, bool, f32)| v.iter().flatten().filter(|b| (b.0, b.1) == (a.0, a.1)).map(|b| b.2).fold(f32::MIN, f32::max);
    v.iter().map(|x| x.as_ref().map_or(0.0, |a| top(a) - a.2)).collect()
}
/// "left" and "right" mean a physical edge, or the start when the axis is vertical.
fn side(st: &Style, row: bool, k: Al) -> Al {
    if !matches!(k, Al::Left | Al::Right) {
        return k;
    }
    let far = if row { st.rtl() } else if st.wm.vertical() { st.wm.flipped() } else { return Al::Start };
    if (k == Al::Right) != far { Al::End } else { Al::Start }
}
fn its_h(up: f32, t: &It) -> f32 {
    up + t.cross - t.asc
}
/// Distributes the free space: (starting offset, added gap).
pub fn spread(a: Align, free: f32, n: usize, rev: bool, _main: bool) -> (f32, f32) {
    let n = n as f32;
    let k = if a.safe && free < 0.0 { Al::Start } else { a.k };
    match k {
        Al::Center => ((free * 32.0).trunc() / 64.0, 0.0),
        Al::FlexEnd => (free, 0.0),
        Al::End | Al::LastBaseline => (if rev { 0.0 } else { free }, 0.0),
        Al::Start => (if rev { free } else { 0.0 }, 0.0),
        Al::Between if n > 1.0 && free > 0.0 => (0.0, free / (n - 1.0)),
        Al::Around if free > 0.0 => (free / n / 2.0, free / n),
        Al::Evenly if free > 0.0 => (free / (n + 1.0), free / (n + 1.0)),
        Al::Around | Al::Evenly if free < 0.0 => (if rev { free } else { 0.0 }, 0.0),
        _ => (0.0, 0.0),
    }
}
/// An item's share of space is rounded to the nearest 64th.
fn near64(v: f64) -> f32 {
    if v.is_finite() { ((v * 64.0).round() / 64.0) as f32 } else { 0.0 }
}
/// Flexible lengths (§ 9.7).
fn resolve(v: &mut [It], inner: f32, gap: f32) {
    let gaps = gap * (v.len() as f32 - 1.0).max(0.0);
    let sum: f32 = v.iter().map(|t| t.hypo + t.m[0] + t.m[1]).sum::<f32>() + gaps;
    let growing = sum < inner;
    for t in v.iter_mut() {
        t.main = t.base;
        t.frozen = false;
        (t.grow, t.shrink) = (t.grow.min(1e15), t.shrink.min(1e15));
        let k = if growing { t.grow } else { t.shrink };
        if k == 0.0 || (growing && t.base > t.hypo) || (!growing && t.base < t.hypo) {
            t.main = t.hypo;
            t.frozen = true
        }
    }
    let free = |v: &[It]| (inner as f64 - gaps as f64 - v.iter().map(|t| (if t.frozen { t.main } else { t.base } + t.m[0] + t.m[1]) as f64).sum::<f64>()) as f32;
    let init = free(v);
    while v.iter().any(|t| !t.frozen) {
        let mut f = free(v);
        let ks: f32 = v.iter().filter(|t| !t.frozen).map(|t| if growing { t.grow } else { t.shrink }).sum();
        if ks < 1.0 && (init * ks).abs() < f.abs() {
            f = init * ks
        }
        let sc: f32 = v.iter().filter(|t| !t.frozen).map(|t| t.shrink * (t.base - t.pb)).sum();
        let mut viol = 0f32;
        let mut set = vec![];
        // From last to first, each one takes its share of what remains: the total always comes out right
        let (mut left, mut parts) = (f as f64 * 64.0, if growing { ks as f64 } else { sc as f64 });
        for (i, t) in v.iter_mut().enumerate().rev() {
            if t.frozen {
                continue;
            }
            let k = if growing { t.grow as f64 } else { (t.shrink * (t.base - t.pb)) as f64 };
            let mut x = t.base;
            if f != 0.0 && parts > 0.0 && k > 0.0 {
                let y = left * k / parts;
                let y = (y + 1e-6 * y.signum()).round();
                left -= y;
                parts -= k;
                x += (y / 64.0) as f32
            }
            let c = x.min(t.max).max(t.min);
            viol += c - x;
            set.push((i, (c - x).partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal)));
            t.main = c
        }
        for (i, o) in set {
            use std::cmp::Ordering::*;
            if viol.abs() < 1e-4 || (viol > 0.0 && o == Greater) || (viol < 0.0 && o == Less) {
                v[i].frozen = true
            }
        }
    }
    for t in v.iter_mut() {
        t.main = q(t.main + 0.0005)
    }
}
