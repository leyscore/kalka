//! `zoom`: the lengths of a style are kept enlarged; a child that has its own
//! zoom therefore receives those of its parent brought back to its scale.
use crate::motion::{OffPos, Way};
use crate::style::*;
use std::rc::Rc;

fn calc(c: &Calc, k: f32) -> Calc {
    let all = |v: &Vec<Calc>| v.iter().map(|x| calc(x, k)).collect();
    match c {
        Calc::Num(v) => Calc::Num(*v),
        Calc::Lp(a, b) => Calc::Lp(a * k, *b),
        Calc::Sum(v) => Calc::Sum(all(v)),
        Calc::Prod(v) => Calc::Prod(all(v)),
        Calc::Inv(v) => Calc::Inv(Box::new(calc(v, k))),
        Calc::Fn(n, v) => Calc::Fn(n, all(v)),
    }
}
fn lp(l: &mut LP, k: f32) {
    match l {
        LP::Px(v) => *v *= k,
        LP::Pct(_) => {}
        LP::Calc(c) => *c = Rc::new(calc(c, k)),
    }
}
fn two(p: &mut (LP, LP), k: f32) {
    lp(&mut p.0, k);
    lp(&mut p.1, k)
}
fn size(s: &mut Size, k: f32) {
    if let Size::Len(l) | Size::FitLen(l) = s {
        lp(l, k)
    }
}
fn extent(e: &mut Extent, k: f32) {
    if let Extent::Len(l) = e {
        lp(l, k)
    }
}
fn shadow(s: &mut Shadow, k: f32) {
    s.x *= k;
    s.y *= k;
    s.blur *= k;
    s.spread *= k
}
fn img(i: &mut Img, k: f32) {
    match i {
        Img::Grad(g) => {
            let g = Rc::make_mut(g);
            match &mut g.kind {
                GKind::Radial(_, a, b, at) => {
                    extent(a, k);
                    extent(b, k);
                    two(at, k)
                }
                GKind::Conic(_, at) => two(at, k),
                _ => {}
            }
            g.stops.iter_mut().filter_map(|s| s.pos.as_mut()).for_each(|p| lp(p, k))
        }
        Img::Dense(i, _) => img(Rc::make_mut(i), k),
        _ => {}
    }
}
fn layers(l: &mut Rc<Vec<BgLayer>>, k: f32) {
    for b in Rc::make_mut(l) {
        img(&mut b.image, k);
        two(&mut b.pos, k);
        if let BgSize::Len(x, y) = &mut b.size {
            x.iter_mut().chain(y).for_each(|l| lp(l, k))
        }
    }
}
fn shape(s: &mut Shape, k: f32) {
    match s {
        Shape::Inset(a, r) => {
            a.iter_mut().for_each(|l| lp(l, k));
            r.iter_mut().for_each(|p| two(p, k))
        }
        Shape::Circle(e, at) => {
            extent(e, k);
            at.iter_mut().for_each(|p| two(p, k))
        }
        Shape::Ellipse(a, b, at) => {
            extent(a, k);
            extent(b, k);
            at.iter_mut().for_each(|p| two(p, k))
        }
        Shape::Polygon(_, v, r) => {
            v.iter_mut().for_each(|p| two(p, k));
            lp(r, k)
        }
        Shape::Path(_, _, z) => *z *= k,
        // The angles and the flags of an arc are written there as numbers: left as is
        Shape::Cmds(..) => {}
    }
}
fn track(t: &mut Track, k: f32) {
    for s in [&mut t.min, &mut t.max] {
        if let Ts::Len(l) = s {
            lp(l, k)
        }
    }
    t.fit.iter_mut().for_each(|l| lp(l, k))
}
fn tracks(l: &mut [Tl], k: f32) {
    for t in l {
        match t {
            Tl::Track(t) => track(t, k),
            Tl::Repeat(_, l) => tracks(l, k),
            Tl::Names(_) => {}
        }
    }
}
fn filters(l: &mut Rc<Vec<Filter>>, k: f32) {
    for f in Rc::make_mut(l) {
        match f {
            Filter::Blur(v) => *v *= k,
            Filter::Drop(s) => shadow(s, k),
            _ => {}
        }
    }
}
fn bimage(b: &mut Rc<BorderImage>, k: f32) {
    if b.src == Img::None && **b == BorderImage::default() {
        return;
    }
    let b = Rc::make_mut(b);
    img(&mut b.src, k);
    b.width.iter_mut().flatten().chain(&mut b.outset).filter_map(|w| w.as_mut().ok()).for_each(|l| lp(l, k))
}

impl Style {
    /// The same style seen at another scale.
    pub fn scaled(&self, k: f32) -> Style {
        let mut s = self.clone();
        let l = |x: &mut LP| lp(x, k);
        s.zoom *= k;
        // Inherited
        s.font_size *= k;
        if let Lh::Px(v) = &mut s.line_height {
            *v *= k
        }
        l(&mut s.letter);
        l(&mut s.word);
        l(&mut s.indent.0);
        if let Err(v) = &mut s.tab_size {
            *v *= k
        }
        s.bspacing = (s.bspacing.0 * k, s.bspacing.1 * k);
        if !s.tshadow.is_empty() {
            Rc::make_mut(&mut s.tshadow).iter_mut().for_each(|x| shadow(x, k))
        }
        {
            let i: &mut Inh = &mut s.own.inh;
            i.text_stroke.0 *= k;
            i.under_off.iter_mut().for_each(l);
            l(&mut i.stroke_w);
            l(&mut i.dash_off);
            if !i.dash.is_empty() {
                Rc::make_mut(&mut i.dash).iter_mut().for_each(l)
            }
        }
        // Not inherited: for `inherit` and the starting values
        for x in s.inset.iter_mut().chain(&mut s.margin) {
            size(x, k)
        }
        s.padding.iter_mut().for_each(l);
        s.border.iter_mut().for_each(|b| b.w *= k);
        s.radius.iter_mut().for_each(|r| two(r, k));
        for x in [&mut s.width, &mut s.height, &mut s.min_w, &mut s.min_h, &mut s.max_w, &mut s.max_h, &mut s.basis] {
            size(x, k)
        }
        s.gap.0.iter_mut().chain(&mut s.gap.1).for_each(l);
        if !s.transform.is_empty() {
            for t in Rc::make_mut(&mut s.transform) {
                match t {
                    Tf::Translate(x, y, z) => {
                        l(x);
                        l(y);
                        *z *= k
                    }
                    Tf::Matrix(m) => {
                        m[12..15].iter_mut().for_each(|v| *v *= k);
                        [3, 7, 11].iter().for_each(|i| m[*i] /= k);
                    }
                    Tf::Perspective(Some(v)) => *v *= k,
                    _ => {}
                }
            }
        }
        if !s.bg.is_empty() {
            layers(&mut s.bg, k)
        }
        if !s.bshadow.is_empty() {
            Rc::make_mut(&mut s.bshadow).iter_mut().for_each(|x| shadow(x, k))
        }
        if let VAlign::Len(x) = &mut s.valign {
            l(x)
        }
        let o: &mut Own = &mut s.own;
        o.ov_clip_margin.1 *= k;
        o.snap.margin.iter_mut().for_each(|m| *m *= k);
        o.snap.pad.iter_mut().flatten().for_each(|p| l(p));
        bimage(&mut o.bimage, k);
        bimage(&mut o.mask_border, k);
        for t in [&mut o.tcols, &mut o.trows] {
            if !t.list.is_empty() {
                tracks(&mut Rc::make_mut(t).list, k)
            }
        }
        for t in [&mut o.acols, &mut o.arows] {
            if !t.is_empty() {
                Rc::make_mut(t).iter_mut().for_each(|t| track(t, k))
            }
        }
        if let Some(t) = &mut o.translate {
            l(&mut t.0);
            l(&mut t.1);
            t.2 *= k
        }
        l(&mut o.torigin.0);
        l(&mut o.torigin.1);
        o.torigin.2 *= k;
        two(&mut o.porigin, k);
        two(&mut o.opos, k);
        o.perspective.iter_mut().chain(&mut o.col_width).chain(&mut o.col_height).for_each(|v| *v *= k);
        for f in [&mut o.filter, &mut o.backdrop] {
            if !f.is_empty() {
                filters(f, k)
            }
        }
        if !o.mask.is_empty() {
            layers(&mut o.mask, k)
        }
        if let ClipPath::Shape(..) = *o.clip_path {
            if let ClipPath::Shape(x, _) = Rc::make_mut(&mut o.clip_path) {
                shape(x, k)
            }
        }
        if let Some(c) = &mut o.clip {
            c.iter_mut().flatten().for_each(|v| *v *= k)
        }
        for b in [&mut o.outline, &mut o.col_rule, &mut o.row_rule] {
            b.w *= k
        }
        o.outline_off *= k;
        if let Some(Some(t)) = &mut o.deco.thick {
            l(t)
        }
        o.deco.inset.iter_mut().flatten().for_each(l);
        let g = Rc::make_mut(&mut o.gaps);
        for a in &mut g.ax {
            a.w.pre.iter_mut().chain(&mut a.w.auto).chain(&mut a.w.post).for_each(|v| *v *= k);
            a.inset.iter_mut().flatten().for_each(l)
        }
        o.ci_size.0.iter_mut().chain(&mut o.ci_size.1).flatten().for_each(|v| *v *= k);
        match &*o.shape {
            ShapeOut::Shape(..) | ShapeOut::Image(_) => match Rc::make_mut(&mut o.shape) {
                ShapeOut::Shape(x, _) => shape(x, k),
                ShapeOut::Image(i) => img(i, k),
                _ => {}
            },
            _ => {}
        }
        l(&mut o.shape_margin);
        for x in [&mut o.x, &mut o.y, &mut o.cx, &mut o.cy, &mut o.r, &mut o.rx, &mut o.ry].into_iter().flatten() {
            l(x)
        }
        if let Some(p) = &mut o.offset_path {
            match &mut Rc::make_mut(p).0 {
                Way::Shape(x) => shape(x, k),
                Way::Ray(r) => r.at.iter_mut().for_each(|p| two(p, k)),
                _ => {}
            }
        }
        if let OffPos::At(x, y) = &mut o.offset_pos {
            l(x);
            l(y)
        }
        l(&mut o.offset_dist);
        o.offset_anchor.iter_mut().for_each(|p| two(p, k));
        s
    }
}
