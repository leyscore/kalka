//! Scroll snap: an area opens on the target nearest to its start.
use crate::geom::Rect;
use crate::layout::{Ax, Frag};
use crate::style::{Style, LP};

/// Target: its box with scroll-margin, and the edge aligned on each axis (0 none, 1 low coordinates, 2 high, 3 middle).
struct Aim {
    lo: [f32; 2],
    hi: [f32; 2],
    side: [u8; 2],
}

fn side(st: &Style, wm: &Style, axis: usize) -> u8 {
    let a = Ax::of(wm);
    // The line axis is horizontal when the text is
    let inline = (axis == 0) != wm.wm.vertical();
    let start = if inline { a.is } else { a.bs };
    let low = start == 0 || start == 3;
    match st.snap.align[inline as usize] {
        1 => 2 - low as u8,
        2 => 1 + low as u8,
        k => k,
    }
}

/// Targets and extent of the content, without entering the areas that scroll themselves.
fn walk(f: &Frag, x: f32, y: f32, port: [f32; 2], own: &Style, aims: &mut Vec<Aim>, ext: &mut [f32; 4]) {
    for k in &f.kids {
        let (x, y, f) = (x + k.x, y + k.y, &k.f);
        let st = &f.st;
        *ext = [ext[0].min(x), ext[1].min(y), ext[2].max(x + f.w), ext[3].max(y + f.h)];
        if f.bx.is_some() && st.snap.align != [0; 2] {
            let m = &st.snap.margin;
            let (lo, hi) = ([x - m[3], y - m[0]], [x + f.w + m[1], y + f.h + m[2]]);
            // Larger than the area: its own writing direction counts
            let s = |a: usize| side(st, if hi[a] - lo[a] > port[a] { st } else { own }, a);
            aims.push(Aim { lo, hi, side: [s(0), s(1)] })
        }
        if !st.scrolls() {
            walk(f, x, y, port, own, aims, ext)
        }
    }
}

/// Places the content where the area opens.
pub fn start(f: &mut Frag) {
    let st = f.st.clone();
    let kind = st.snap.kind;
    let v = st.wm.vertical();
    let on = [kind & 1 != 0 || kind & if v { 4 } else { 8 } != 0, kind & 2 != 0 || kind & if v { 8 } else { 4 } != 0];
    let view = Rect::new(f.bor[3], f.bor[0], f.w - f.bor[1] - f.bor[3], f.h - f.bor[0] - f.bor[2]);
    let p = |i: usize| st.snap.pad[i].as_ref().map_or(0.0, |l: &LP| l.get(if i % 2 == 1 { view.w } else { view.h }));
    let lo = [view.x + p(3), view.y + p(0)];
    let hi = [view.x + view.w - p(1), view.y + view.h - p(2)];
    let size = [hi[0] - lo[0], hi[1] - lo[1]];
    let mut ext = [view.x, view.y, view.x + view.w, view.y + view.h];
    let mut aims = vec![];
    walk(f, 0.0, 0.0, size, &st, &mut aims, &mut ext);
    if aims.is_empty() {
        return;
    }
    let a = Ax::of(&st);
    let goes = |s: usize| a.ie == s || a.be == s;
    let range = |i: usize| {
        let (e0, e1, v0, v1) = if i == 0 { (ext[0], ext[2], view.x, view.x + view.w) } else { (ext[1], ext[3], view.y, view.y + view.h) };
        if goes(if i == 0 { 1 } else { 2 }) { (0.0, e1 - v1) } else { (e0 - v0, 0.0) }
    };
    let seen = |t: &Aim, i: usize, at: f32| t.hi[i] - at > lo[i] && t.lo[i] - at < hi[i];
    // Nearest target on an axis, visible on the other at the given place
    let find = |i: usize, other: f32| {
        let (r0, r1) = range(i);
        let mut best: [Option<(f32, usize)>; 2] = [None; 2];
        for (n, t) in aims.iter().enumerate() {
            let at = match t.side[i] {
                1 => t.lo[i] - lo[i],
                2 => t.hi[i] - hi[i],
                3 => (t.lo[i] + t.hi[i] - lo[i] - hi[i]) / 2.0,
                _ => continue,
            };
            // Larger than the area: any place where it covers it suits, the first one met is taken
            let (c0, c1) = (t.lo[i] - lo[i], t.hi[i] - hi[i]);
            let at = if c1 > c0 { 0f32.clamp(c0, c1) } else { at }.clamp(r0, r1);
            let b = &mut best[!seen(t, 1 - i, other) as usize];
            if b.is_none_or(|b| at.abs() < b.0.abs()) {
                *b = Some((at, n))
            }
        }
        // A mandatory area also looks for a target out of sight
        if kind & 16 != 0 { best[0].or(best[1]) } else { best[0].filter(|b| b.0.abs() <= size[i] / 3.0) }
    };
    let mut to = [0, 1].map(|i| on[i].then(|| find(i, 0.0)).flatten());
    if let [Some(x), Some(y)] = to {
        if !seen(&aims[x.1], 1, y.0) || !seen(&aims[y.1], 0, x.0) {
            // The two targets are not seen together: the nearest one decides
            if x.0.abs() <= y.0.abs() { to[1] = find(1, x.0) } else { to[0] = find(0, y.0) }
        }
    }
    let [dx, dy] = to.map(|t| t.map_or(0.0, |t| t.0));
    if dx != 0.0 || dy != 0.0 {
        for k in &mut f.kids {
            k.x -= dx;
            k.y -= dy
        }
    }
}
