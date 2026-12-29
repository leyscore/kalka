//! Common outline of several rectangles: lines of the same link, content that sticks out of its box.
use crate::border::dashes;
use crate::geom::*;
use crate::layout::*;
use crate::fonts::Seg;
use crate::paint::{Painter, snap};
use crate::raster::*;
use crate::stroke::Stroke;
use crate::style::*;
use std::collections::HashMap;
use std::rc::Rc;

type P = (f32, f32);

/// Edges of the union, each one closed, the inside on the right of the direction of travel.
pub fn loops(rs: &[Rect]) -> Vec<Vec<P>> {
    let axis = |f: &dyn Fn(&Rect) -> [f32; 2]| {
        let mut v: Vec<f32> = rs.iter().flat_map(f).collect();
        v.sort_by(f32::total_cmp);
        v.dedup_by(|a, b| (*a - *b).abs() < 0.01);
        v
    };
    let (xs, ys) = (axis(&|r| [r.x, r.r()]), axis(&|r| [r.y, r.b()]));
    let (w, h) = (xs.len().max(1) - 1, ys.len().max(1) - 1);
    let full = |i: i32, j: i32| {
        if i < 0 || j < 0 || i as usize >= w || j as usize >= h {
            return false;
        }
        let (x, y) = ((xs[i as usize] + xs[i as usize + 1]) / 2.0, (ys[j as usize] + ys[j as usize + 1]) / 2.0);
        rs.iter().any(|r| r.x < x && x < r.r() && r.y < y && y < r.b())
    };
    // Edges that leave each vertex
    let mut from: HashMap<(i32, i32), Vec<(i32, i32)>> = HashMap::default();
    let mut order = vec![];
    for j in 0..h as i32 {
        for i in 0..w as i32 {
            if !full(i, j) {
                continue;
            }
            for (open, a, b) in [
                (!full(i, j - 1), (i, j), (i + 1, j)),
                (!full(i + 1, j), (i + 1, j), (i + 1, j + 1)),
                (!full(i, j + 1), (i + 1, j + 1), (i, j + 1)),
                (!full(i - 1, j), (i, j + 1), (i, j)),
            ] {
                if open {
                    from.entry(a).or_default().push(b);
                    order.push(a)
                }
            }
        }
    }
    let mut out = vec![];
    for s in order {
        let Some(b) = from.get_mut(&s).and_then(|v| if v.is_empty() { None } else { Some(v.remove(0)) }) else { continue };
        let mut v = vec![s];
        let (mut a, mut b) = (s, b);
        while b != s {
            let d = (b.0 - a.0, b.1 - a.1);
            // Where two corners touch, we stay on the same rectangle
            let Some(e) = from.get_mut(&b).filter(|e| !e.is_empty()) else { break };
            let n = (0..e.len()).max_by_key(|n| d.0 * (e[*n].1 - b.1) - d.1 * (e[*n].0 - b.0)).unwrap();
            let c = e.remove(n);
            if (c.0 - b.0, c.1 - b.1) != d {
                v.push(b)
            }
            (a, b) = (b, c)
        }
        // The start can fall in the middle of a side
        let d = |p: (i32, i32), q: (i32, i32)| ((q.0 - p.0).signum(), (q.1 - p.1).signum());
        if v.len() > 2 && d(v[v.len() - 1], v[0]) == d(v[0], v[1]) {
            v.remove(0);
        }
        out.push(v.into_iter().map(|p| (xs[p.0 as usize], ys[p.1 as usize])).collect())
    }
    out
}
/// Path of these edges, with rounded corners: `out` outwards, `inn` in the hollows.
pub fn path(l: &[Vec<P>], out: f32, inn: f32) -> Path {
    let mut p = vec![];
    for v in l {
        let n = v.len();
        let side = |i: usize| {
            let (a, b) = (v[i % n], v[(i + 1) % n]);
            ((b.0 - a.0).abs() + (b.1 - a.1).abs(), (b.0 - a.0).signum() * ((b.0 - a.0).abs() > 0.001) as i32 as f32, (b.1 - a.1).signum() * ((b.1 - a.1).abs() > 0.001) as i32 as f32)
        };
        for i in 0..n {
            let (a, b) = (side(i + n - 1), side(i));
            let turn = a.1 * b.2 - a.2 * b.1;
            let r = if turn > 0.0 { out } else { inn }.min(a.0 / 2.0).min(b.0 / 2.0).max(0.0);
            let q = v[i];
            let (s, e) = ((q.0 - a.1 * r, q.1 - a.2 * r), (q.0 + b.1 * r, q.1 + b.2 * r));
            p.push(if i == 0 { Seg::M(s.0, s.1) } else { Seg::L(s.0, s.1) });
            if r > 0.0 {
                let k = r * 0.447_715_25;
                p.push(Seg::C(q.0 - a.1 * k, q.1 - a.2 * k, q.0 + b.1 * k, q.1 + b.2 * k, e.0, e.1))
            }
        }
        p.push(Seg::Z)
    }
    p
}
/// Length of the edges.
fn long(l: &[Vec<P>]) -> f32 {
    l.iter().map(|v| (0..v.len()).map(|i| (v[i].0 - v[(i + 1) % v.len()].0).abs() + (v[i].1 - v[(i + 1) % v.len()].1).abs()).sum::<f32>()).sum()
}
impl Painter<'_> {
    /// Rectangles surrounded by the outline of a fragment. An automatic outline also follows its content.
    pub fn ringed(&self, f: &Frag, x: f32, y: f32) -> Vec<Rect> {
        fn go(f: &Frag, x: f32, y: f32, d: u32, v: &mut Vec<Rect>) {
            for k in f.kids.iter().filter(|k| !k.f.st.is_abs() && !k.f.hide) {
                let (x, y) = (x + k.x, y + k.y);
                let line = matches!(k.f.k, FK::Line | FK::Bare | FK::Col(..));
                if !line && k.f.w > 0.0 && k.f.h > 0.0 {
                    v.push(Rect::new(x, y, k.f.w, k.f.h))
                }
                if d < 40 && v.len() < 300 && (line || !k.f.st.clips()) {
                    go(&k.f, x, y, d + 1, v)
                }
            }
        }
        let mut v = vec![Rect::new(x, y, f.w, f.h)];
        if f.st.outline_auto && !f.st.clips() && !matches!(f.k, FK::Repl) && f.bx.as_ref().is_none_or(|b| b.ctl.is_none()) {
            go(f, x, y, 0, &mut v)
        }
        v
    }
    /// Draws the common outline, `main` being the boxes themselves; false if each rectangle keeps its own.
    pub fn ring_all(&self, out: &mut Layer, st: &Rc<Style>, rs: &[Rect], main: &[Rect], edge: bool, m: &H, clip: &Clip) -> bool {
        let rs: Vec<Rect> = rs.iter().map(snap).filter(|r| r.w > 0.0 && r.h > 0.0).collect();
        let w = if st.outline_auto { 2.0 } else { st.outline.width() };
        let least = rs.iter().map(|r| r.w.min(r.h)).fold(f32::MAX, f32::min);
        let off = st.outline_off.max(-least / 2.0) - if st.outline_auto && edge { 1.0 } else { 0.0 };
        let grown = |d: f32| loops(&rs.iter().map(|r| r.grow(d)).collect::<Vec<_>>());
        // Without contact between them, they each keep their outline and rounding
        let far = if st.outline_auto { off } else { off + w };
        let one = grown(far);
        let own = |l: &[Vec<P>]| l.iter().all(|v| v.len() == 4 && {
            let (a, b) = (v[0], v[2]);
            main.iter().any(|r| {
                let r = snap(r).grow(far);
                (r.x - a.0.min(b.0)).abs() + (r.y - a.1.min(b.1)).abs() + (r.r() - a.0.max(b.0)).abs() + (r.b() - a.1.max(b.1)).abs() < 0.05
            })
        });
        if one.is_empty() || own(&one) {
            return false;
        }
        let col = solid(&st.outline.c.unwrap_or(st.color));
        if st.outline_auto {
            let s = Stroke::new(2.0);
            out.stroke(m, &path(&grown(off + 1.0), 4.0, 2.0), &s, clip, &solid(&crate::paint::HALO), Blend::Normal);
            out.stroke(m, &path(&one, 3.0, 3.0), &s, clip, &col, Blend::Normal);
            return true;
        }
        let rad = st.radius[0].0.get(least).max(0.0);
        let at = |d: f32| if rad > 0.0 { path(&grown(d), rad + d, (rad - d).max(0.0)) } else { path(&grown(d), 0.0, 0.0) };
        let mut ring = |a: f32, z: f32| {
            let mut p = at(z);
            p.extend(at(a));
            out.fill(m, &p, true, clip, &col, Blend::Normal)
        };
        match st.outline.s {
            BStyle::Double if w >= 3.0 => {
                let t = (w / 3.0).ceil();
                ring(off, off + t);
                ring(off + w - t, off + w)
            }
            BStyle::Dashed | BStyle::Dotted => {
                let l = grown(off + w / 2.0);
                let mut s = Stroke::new(w);
                if let Some((d, cap)) = dashes(st.outline.s, w, long(&l) / l.len().max(1) as f32, true) {
                    (s.dash, s.cap) = (d, cap)
                }
                out.stroke(m, &at(off + w / 2.0), &s, clip, &col, Blend::Normal)
            }
            _ => ring(off, off + w),
        }
        true
    }
}
