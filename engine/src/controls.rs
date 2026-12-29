//! Form fields drawn by the browser.
use crate::boxes::Ctl;
use crate::color::Color;
use crate::dom::{Dom, NodeId};
use crate::fonts::Seg;
use crate::geom::*;
use crate::layout::*;
use crate::paint::{Painter, snap};
use crate::raster::*;
use crate::stroke::*;
use crate::style::*;
use std::rc::Rc;

/// Stroke of width `w` placed just inside a box with corners of radius `rad`.
fn rim(out: &mut Layer, m: &H, r: &Rect, rad: f32, w: f32, clip: &Clip, c: &Color) {
    let rad = (rad - w / 2.0).max(0.0);
    let q = RRect { r: r.inset([w / 2.0; 4]), rad: [(rad, rad); 4], shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.fit();
    out.stroke(m, &q.path(), &Stroke::new(w), clip, &solid(c), Blend::Normal)
}
fn icon(d: &str, x: f32, y: f32, k: f32) -> Vec<Seg> {
    let f = |a: f32, b: f32| (x + a * k, y + b * k);
    crate::svg::path(d)
        .into_iter()
        .map(|s| match s {
            Seg::M(a, b) => {
                let p = f(a, b);
                Seg::M(p.0, p.1)
            }
            Seg::L(a, b) => {
                let p = f(a, b);
                Seg::L(p.0, p.1)
            }
            Seg::Q(a, b, c, d) => {
                let (p, q) = (f(a, b), f(c, d));
                Seg::Q(p.0, p.1, q.0, q.1)
            }
            Seg::C(a, b, c, d, e, g) => {
                let (p, q, r) = (f(a, b), f(c, d), f(e, g));
                Seg::C(p.0, p.1, q.0, q.1, r.0, r.1)
            }
            Seg::K(a, b, w, c, d) => {
                let (p, q) = (f(a, b), f(c, d));
                Seg::K(p.0, p.1, w, q.0, q.1)
            }
            s => s,
        })
        .collect()
}
/// Part of a slider covered by its thumb.
/// Tick marks of a slider, from 0 to 1: the allowed values of its list. None without a list.
pub fn marks(dom: &Dom, n: NodeId) -> Option<Vec<f32>> {
    let e = dom.elem(n)?;
    let id = e.attr("list").filter(|i| !i.is_empty())?;
    let list = dom.by_id(id).filter(|&x| dom.is_html(x, "datalist"))?;
    let num = |v: Option<&str>| v.and_then(|v| v.trim().parse::<f64>().ok()).filter(|v| v.is_finite());
    let lo = num(e.attr("min")).unwrap_or(0.0);
    let hi = num(e.attr("max")).unwrap_or(100.0);
    let step = if e.attr("step").is_some_and(|s| s.eq_ignore_ascii_case("any")) { 0.0 } else { num(e.attr("step")).filter(|s| *s > 0.0).unwrap_or(1.0) };
    let mut r = vec![];
    dom.walk_tree(list, &mut |x| {
        if !dom.is_html(x, "option") || dom.attr(x, "disabled").is_some() {
            return;
        }
        let Some(v) = num(dom.attr(x, "value")).filter(|v| *v >= lo && *v <= hi && hi > lo) else { return };
        let k = (v - lo) / if step > 0.0 { step } else { 1.0 };
        if step == 0.0 || (k - k.round()).abs() < 1e-6 {
            r.push(((v - lo) / (hi - lo)) as f32)
        }
    });
    Some(r)
}
pub fn slide(e: &crate::dom::Elem) -> f32 {
    let num = |k: &str| e.attr(k).and_then(|v| v.trim().parse::<f32>().ok());
    let lo = num("min").unwrap_or(0.0);
    let hi = num("max").unwrap_or(100.0).max(lo);
    let v = num("value").unwrap_or((lo + hi) / 2.0).clamp(lo, hi);
    if hi > lo { (v - lo) / (hi - lo) } else { 0.0 }
}
/// Filled part of a bar or gauge (none: unknown duration), and its zone: good, medium, bad.
pub fn gauge(e: &crate::dom::Elem, bar: bool) -> (Option<f32>, usize) {
    let num = |k: &str| e.attr(k).and_then(|v| v.trim().parse::<f32>().ok());
    let (lo, hi) = (if bar { 0.0 } else { num("min").unwrap_or(0.0) }, num("max").filter(|v| !bar || *v > 0.0).unwrap_or(1.0));
    let hi = hi.max(lo);
    let Some(v) = num("value").or((!bar).then_some(0.0)) else { return (None, 0) };
    let v = v.clamp(lo, hi);
    let t = if hi > lo { (v - lo) / (hi - lo) } else { 0.0 };
    let l = num("low").unwrap_or(lo).clamp(lo, hi);
    let g = num("high").unwrap_or(hi).clamp(l, hi);
    let o = num("optimum").unwrap_or((lo + hi) / 2.0).clamp(lo, hi);
    let zone = |x: f32| if x < l { 0i32 } else if x > g { 2 } else { 1 };
    (Some(t), (zone(v) - zone(o)).unsigned_abs() as usize)
}
/// Original frame of a field whose background and border the page has not changed. False: ordinary CSS drawing.
pub fn frame(p: &Painter, out: &mut Layer, f: &Rc<Frag>, r: &Rect, m: &H, clip: &Clip) -> bool {
    let st = &f.st;
    // These fields keep the system look whatever their background and border
    if st.appearance && matches!(f.k, FK::Box) && matches!(f.bx.as_ref().and_then(|b| b.ctl), Some((Ctl::Check | Ctl::Radio | Ctl::Range | Ctl::Thumb, ..))) {
        return true;
    }
    let Some((k, ..)) = f.bx.as_ref().and_then(|b| b.ctl).filter(|_| matches!(f.k, FK::Box) && st.appearance && !st.themed) else { return false };
    let off = f.bx.as_ref().and_then(|b| b.node).is_some_and(|n| p.l.c.disabled(n)) || k == Ctl::Button && st.color.a < 0.5 && f.bx.as_ref().is_some_and(|b| b.of.is_some());
    let g = |v: u8| Color::rgb8(v, v, v);
    let line = match (off, st.dark) {
        (true, true) => g(if k == Ctl::Button { 0x36 } else { 0x62 }),
        (true, _) => g(0xd0),
        (_, true) => g(if k == Ctl::Button { 0x6b } else { 0x85 }),
        _ => g(0x76),
    };
    let z = st.zoom.max(1.0).floor();
    match k {
        Ctl::Button | Ctl::Color => {
            let fill = if off { g(if st.dark { 0x36 } else { 0xee }) } else { st.bgc };
            out.fill(m, &RRect { r: r.inset([z / 2.0; 4]), rad: [(2.0 * z, 2.0 * z); 4], shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.fit().path(), false, clip, &solid(&fill), Blend::Normal);
            rim(out, m, r, 2.5 * z, z, clip, &line);
            true
        }
        Ctl::Text | Ctl::Area | Ctl::Select => {
            let fill = if k == Ctl::Select { if st.dark { g(0x3b) } else { g(0xff) } } else if off { g(if st.dark { 0x3b } else { 0xf8 }) } else { st.bgc };
            out.frect(m, &r.inset([z; 4]), clip, &solid(&fill), Blend::Normal);
            for q in [Rect::new(r.x + z, r.y, r.w - 2.0 * z, z), Rect::new(r.x + z, r.b() - z, r.w - 2.0 * z, z), Rect::new(r.x, r.y + z, z, r.h - 2.0 * z), Rect::new(r.r() - z, r.y + z, z, r.h - 2.0 * z)] {
                out.frect(m, &q, clip, &solid(&line), Blend::Normal)
            }
            true
        }
        _ => false,
    }
}

pub fn draw(p: &Painter, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip) {
    let st = &f.st;
    let b = f.bx.as_ref().unwrap();
    let Some((k, ..)) = b.ctl else { return };
    let r = snap(&Rect::new(x, y, f.w, f.h));
    // A checkbox keeps its size wherever it falls between two pixels
    let r = if matches!(k, Ctl::Check | Ctl::Radio) { Rect::new((x + 0.5).floor(), (y + 0.5).floor(), (f.w + 0.5).floor(), (f.h + 0.5).floor()) } else { r };
    let dom = p.l.c.dom;
    let at = |n: &str| b.node.and_then(|e| dom.attr(e, n));
    let off = b.node.is_some_and(|n| p.l.c.disabled(n));
    let rgb = Color::rgb8;
    let (white, ash) = (rgb(255, 255, 255), rgb(59, 59, 59));
    // An accent colour too close to the background switches what surrounds it from light to dark, or the reverse
    let lit = !off && match k {
        Ctl::Check | Ctl::Radio => at("checked").is_some(),
        _ => true,
    };
    let night = match &st.accent {
        Some(c) if lit => {
            let (near, far) = if st.dark { (&ash, &white) } else { (&white, &ash) };
            let (x, y) = (crate::border::contrast(c, near), crate::border::contrast(c, far));
            st.dark != (x < 3.0 && y > x)
        }
        _ => st.dark,
    };
    let grey = |v: u8| rgb(v, v, v);
    let choice = matches!(k, Ctl::Check | Ctl::Radio);
    let accent = match (off, night) {
        (true, false) => grey(if choice { 209 } else { 203 }),
        (true, true) => grey(117),
        (_, false) => st.accent.unwrap_or(rgb(0, 117, 255)),
        _ => st.accent.unwrap_or(rgb(153, 200, 255)),
    };
    let line = match (off, night) {
        (true, false) => grey(118).with_alpha(0.3),
        (true, true) => grey(98),
        (_, false) => grey(118),
        _ => grey(133),
    };
    let half = if night { line } else { grey(118).with_alpha(if off && k == Ctl::Range { 0.3 } else { 0.5 }) };
    let paper = if night { ash } else if off { grey(248) } else { white };
    let tick = if night { ash } else if off { grey(237) } else { white };
    let rail = match (off, night) {
        (true, false) => grey(239).with_alpha(0.3),
        (true, true) => grey(54),
        (_, false) => grey(239),
        _ => ash,
    };
    let n = Blend::Normal;
    let z = st.zoom;
    let sink = std::cell::RefCell::new(out);
    let edge = |q: &Rect, rad: f32, c: &Color| self::rim(&mut sink.borrow_mut(), m, q, rad, 1.0, clip, c);
    let rr = |q: &Rect, rad: f32, c: &Color| {
        let v = RRect { r: *q, rad: [(rad, rad); 4], shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.fit();
        sink.borrow_mut().fill(m, &v.path(), false, clip, &solid(c), n)
    };
    if !st.appearance && k != Ctl::Range {
        return;
    }
    let bare = !st.appearance;
    match k {
        Ctl::Check => {
            let s = r.w.min(r.h);
            let q = Rect::new(r.x + (r.w - s) / 2.0, r.y + (r.h - s) / 2.0, s, s);
            if at("checked").is_some() {
                rr(&q, 2.0 * z, &accent);
                let v = vec![Seg::M(q.x + 0.2 * s, q.y + 0.5 * s), Seg::L(q.x + 0.4 * s, q.y + 0.7 * s), Seg::L(q.x + 0.8 * s, q.y + 0.2 * s)];
                sink.borrow_mut().stroke(m, &v, &Stroke::new(0.16 * s), clip, &solid(&tick), n)
            } else {
                rr(&q.inset([0.5; 4]), 2.0 * z, &paper);
                edge(&q, 2.5 * z, &line)
            }
        }
        Ctl::Radio => {
            let s = r.w.min(r.h);
            let q = Rect::new(r.x + (r.w - s) / 2.0, r.y + (r.h - s) / 2.0, s, s);
            let on = at("checked").is_some();
            rr(&q.inset([0.5; 4]), s, &paper);
            edge(&q, s, if on { &accent } else { &line });
            if on {
                rr(&q.inset([s * 0.2; 4]), s, &accent)
            }
        }
        Ctl::Range => {
            let t = b.node.and_then(|n| dom.elem(n)).map_or(0.5, slide);
            if let Some(l) = b.node.filter(|_| !bare).and_then(|n| marks(dom, n)) {
                let c = solid(&if off { rgb(197, 197, 197) } else { rgb(157, 150, 142) });
                let v = st.wm.vertical();
                let (at, len, mid) = if v { (r.y, r.h, r.x + r.w / 2.0) } else { (r.x, r.w, r.y + r.h / 2.0) };
                for t in l {
                    let t = if st.rtl() { 1.0 - t } else { t };
                    let p = at + ((16.0 * z - z) / 2.0).trunc() + ((len - 16.0 * z) * t).round();
                    let q = (mid + 7.0 * z).floor();
                    let q = if v { Rect::new(q, p, 4.0 * z, z) } else { Rect::new(p, q, z, 4.0 * z) };
                    sink.borrow_mut().frect(m, &q, clip, &c, n)
                }
            }
            // The thumb is then a separate box
            let knob = b.kids.is_empty();
            let v = st.wm.vertical();
            let d = 16.0 * z;
            let rim = |q: &Rect, rad: f32| self::rim(&mut sink.borrow_mut(), m, q, rad, z.floor().max(1.0), clip, &half);
            if v {
                let c = r.x + r.w / 2.0;
                let (l, h) = (y + f.bor[0] + f.pad[0], f.h - f.bor[0] - f.bor[2] - f.pad[0] - f.pad[2]);
                let t = if st.rtl() { 1.0 - t } else { t };
                let y = (l + (h - d) * t + 0.5).floor();
                let q = Rect::new(c - 4.0 * z, r.y + 1.0, 8.0 * z, r.h - 2.0);
                if !bare {
                    rr(&q, 4.0 * z, &rail);
                    rr(&if st.rtl() { Rect { y: y + d / 2.0, h: q.b() - y - d / 2.0, ..q } } else { Rect { h: y + d / 2.0 - q.y, ..q } }, 4.0 * z, &accent);
                    rim(&q, 4.0 * z);
                }
                if knob {
                    rr(&Rect::new(c - d / 2.0, y, d, d).inset([0.5; 4]), d, &accent)
                }
                return;
            }
            let c = r.y + r.h / 2.0;
            let t = if st.rtl() { 1.0 - t } else { t };
            // The thumb is placed in the exact interior, then falls on a whole pixel
            let (l, h) = (x + f.bor[3] + f.pad[3], f.w - f.bor[1] - f.bor[3] - f.pad[1] - f.pad[3]);
            let ty = (y + f.bor[0] + f.pad[0] + (f.h - f.bor[0] - f.bor[2] - f.pad[0] - f.pad[2] - d) / 2.0 + 0.5).floor();
            let x = (l + (h - d) * t + 0.5).floor();
            let q = Rect::new(r.x + 1.0, c - 4.0 * z, r.w - 2.0, 8.0 * z);
            if !bare {
            rr(&q, 4.0 * z, &rail);
            let e = if st.rtl() { Rect { x: x + d / 2.0, w: q.r() - x - d / 2.0, ..q } } else { Rect { w: x + d / 2.0 - q.x, ..q } };
            rr(&e, 4.0 * z, &accent);
            rim(&q, 4.0 * z);
            }
            if knob {
                rr(&Rect::new(x, ty, d, d).inset([0.5; 4]), d, &accent)
            }
        }
        Ctl::Thumb => rr(&r.inset([0.5; 4]), r.w, &accent),
        Ctl::Progress | Ctl::Meter | Ctl::Color if !b.kids.is_empty() => {}
        Ctl::Progress | Ctl::Meter => {
            // The progress bar keeps its half pixels, the gauge falls on whole pixels
            let q = if k == Ctl::Progress {
                Rect::new(r.x, r.y + r.h * 0.25, r.w, r.h * 0.5)
            } else {
                let h = (r.h * 0.5).round().max(1.0);
                Rect::new(r.x, r.y + ((r.h - h) / 2.0).round(), r.w, h)
            };
            let h = q.h;
            let (t, zone) = b.node.and_then(|n| dom.elem(n)).map_or((None, 0), |e| gauge(e, k == Ctl::Progress));
            rr(&q, 40.0, &if k == Ctl::Progress { rail } else if st.dark { ash } else { grey(239) });
            // The edge of the gauge goes under its value
            let ring = if k == Ctl::Progress { half } else if st.dark { grey(133) } else { grey(203) };
            if k == Ctl::Meter {
                let round = |q: Rect, rad: f32| RRect { r: q, rad: [(rad, rad); 4], shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.fit().path();
                let mut v = round(q, h / 2.0);
                v.extend(round(q.inset([1.0; 4]), h / 2.0 - 1.0));
                sink.borrow_mut().fill(m, &v, true, clip, &solid(&ring), n)
            }
            let (q0, q) = (q, if k == Ctl::Progress { q } else { q.inset([1.0; 4]) });
            let h = q.h;
            if let Some(t) = t {
                let c = if k == Ctl::Progress { accent } else if st.dark { [rgb(116, 179, 116), rgb(242, 200, 18), rgb(233, 143, 109)][zone] } else { [rgb(16, 124, 16), rgb(255, 185, 0), rgb(216, 59, 1)][zone] };
                let w = if k == Ctl::Progress { (r.w * t).floor() } else { ((f.w - f.bor[1] - f.bor[3] - f.pad[1] - f.pad[3] - 2.0) * t).round() };
                let e = if st.rtl() { Rect { x: q.r() - w, w, ..q } } else { Rect { w, ..q } };
                let cl = clip.path(m, &RRect { r: q, rad: [(h / 2.0, h / 2.0); 4], shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.fit().path(), false);
                sink.borrow_mut().frect(m, &e, &cl, &solid(&c), n)
            }
            // Without a value: a pill a fifth of the width, at the start of the bar
            if k == Ctl::Progress && t.is_none() {
                let w = (r.w * 0.2).floor();
                rr(&Rect { x: if st.rtl() { r.r() - w } else { r.x }, w, ..q }, 40.0, &accent)
            }
            if k == Ctl::Progress {
                // The edge does not leave the bar: its shared pixels fade twice
                let cl = clip.path(m, &RRect { r: q0, rad: [(h / 2.0, h / 2.0); 4], shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.fit().path(), false);
                self::rim(&mut sink.borrow_mut(), m, &q0, h / 2.0, 1.0, &cl, &ring)
            }
        }
        Ctl::Select => {
            // Arrow
            let cx = if st.rtl() { r.x + 9.0 * z } else { r.r() - 9.0 * z };
            let cy = (r.y + r.h / 2.0).floor();
            let v = vec![Seg::M(cx - 4.0 * z, cy - 2.0 * z), Seg::L(cx, cy + 2.0 * z), Seg::L(cx + 4.0 * z, cy - 2.0 * z)];
            sink.borrow_mut().stroke(m, &v, &Stroke::new(2.0 * z), clip, &solid(&st.color), n)
        }
        Ctl::Color => {
            let q = snap(&Rect::new(x, y, f.w, f.h).inset(f.bor).inset(f.pad)).inset([4.0 * z, 2.0 * z, 4.0 * z, 2.0 * z]);
            let c = at("value").and_then(|v| u32::from_str_radix(v.trim_start_matches('#'), 16).ok()).unwrap_or(0);
            let mut out = sink.borrow_mut();
            out.frect(m, &q, clip, &solid(&rgb(119, 119, 119)), n);
            out.frect(m, &q.inset([1.0; 4]), clip, &solid(&rgb((c >> 16) as u8, (c >> 8) as u8, c as u8)), n)
        }
        Ctl::Cal | Ctl::Clock => {
            let (d, pad) = if k == Ctl::Cal {
                ("M20 3h-1V1h-2v2H7V1H5v2H4c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 18H4V8h16v13z", 2.0)
            } else {
                ("M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zM12.5 7H11v6l5.25 3.15.75-1.23-4.5-2.67z", 3.0)
            };
            // A "contain" background image in the content, snapped to pixels
            let q = Rect::new(x, y, f.w, f.h).inset([pad * z; 4]);
            // The calendar one is 16 by 15
            let near = |v: f32| (v + 0.5).floor();
            let w = near(q.r()) - near(q.x);
            let q = Rect::new(near(q.x), near(q.y), w, if k == Ctl::Cal { (w * 0.9375 - 0.01).round() } else { q.h.round() });
            let s = q.w.min(q.h);
            let c = if st.dark { rgb(255, 255, 255) } else { rgb(0, 0, 0) };
            sink.borrow_mut().fill(m, &icon(d, q.x + (q.w - s) / 2.0, q.y + (q.h - s) / 2.0, s / 24.0), true, clip, &solid(&c), n)
        }
        Ctl::Area if st.resize && st.ovy != Overflow::Clip => {
            // Resize handle
            let (a, b) = (r.r() - f.bor[1], r.b() - f.bor[2]);
            // A dark line, then a light one a pixel lower
            let mut out = sink.borrow_mut();
            for (v, d) in [(0, 0.0), (255, 1.0)] {
                let c = Color { a: 0.6, ..rgb(v, v, v) };
                for (n0, k0) in [(3, 7), (3, 3)] {
                    for i in 0..k0 {
                        let q = Rect::new(a - (n0 + i) as f32, b - (k0 + 2 - i) as f32 + d, 1.0, 1.0);
                        out.frect(m, &q, clip, &solid(&c), n)
                    }
                }
            }
        }
        _ => {}
    }
}
