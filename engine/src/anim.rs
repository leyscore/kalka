//! Interpolation between two styles.
use crate::color::{mix, Color, Hue, Sp};
use crate::copy::copy;
use crate::style::*;
use std::rc::Rc;

pub fn ease(t: &Timing, x: f32) -> f32 {
    match t {
        Timing::Bezier(a, b, c, d) => {
            if x <= 0.0 || x >= 1.0 {
                return x;
            }
            let f = |p: f32, q: f32, t: f32| 3.0 * p * t * (1.0 - t) * (1.0 - t) + 3.0 * q * t * t * (1.0 - t) + t * t * t;
            let (mut lo, mut hi) = (0.0f32, 1.0f32);
            for _ in 0..40 {
                let m = (lo + hi) / 2.0;
                if f(*a, *c, m) < x {
                    lo = m
                } else {
                    hi = m
                }
            }
            f(*b, *d, (lo + hi) / 2.0)
        }
        Timing::Steps(n, k) => {
            let n = *n as f32;
            let s = (x * n).floor();
            match k {
                0 => ((s + 1.0) / n).min(1.0),
                2 => (s / (n - 1.0).max(1.0)).min(1.0),
                3 => ((s + 1.0) / (n + 1.0)).min(1.0),
                _ => (s / n).min(1.0),
            }
        }
        Timing::Linear(l) => {
            for w in l.windows(2) {
                if x <= w[1].0 {
                    let d = w[1].0 - w[0].0;
                    return if d <= 0.0 { w[1].1 } else { w[0].1 + (w[1].1 - w[0].1) * (x - w[0].0) / d };
                }
            }
            l.last().map(|v| v.1).unwrap_or(x)
        }
    }
}
fn n(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
fn col(a: &Color, b: &Color, t: f32) -> Color {
    let s = if a.is_legacy() && b.is_legacy() { Sp::Srgb } else { Sp::Oklab };
    mix(a, b, t, s, Hue::Shorter)
}
fn ocol(a: Option<Color>, b: Option<Color>, t: f32, x: &Style, y: &Style) -> Option<Color> {
    if a.is_none() && b.is_none() {
        return None;
    }
    Some(col(&a.unwrap_or(x.color), &b.unwrap_or(y.color), t))
}
fn size(a: &Size, b: &Size, t: f32) -> Option<Size> {
    match (a, b) {
        (Size::Len(x), Size::Len(y)) => Some(Size::Len(x.lerp(y, t))),
        _ => None,
    }
}
fn pair(a: &(LP, LP), b: &(LP, LP), t: f32) -> (LP, LP) {
    (a.0.lerp(&b.0, t), a.1.lerp(&b.1, t))
}
fn no_shadow(inset: bool) -> Shadow {
    Shadow { x: 0.0, y: 0.0, blur: 0.0, spread: 0.0, color: Color::CLEAR, own: false, inset }
}
pub fn shadows(a: &[Shadow], b: &[Shadow], t: f32) -> Option<Vec<Shadow>> {
    (0..a.len().max(b.len()))
        .map(|i| {
            let x = a.get(i).cloned().unwrap_or_else(|| no_shadow(b[i].inset));
            let y = b.get(i).cloned().unwrap_or_else(|| no_shadow(a[i].inset));
            (x.inset == y.inset).then(|| Shadow { x: n(x.x, y.x, t), y: n(x.y, y.y, t), blur: n(x.blur, y.blur, t), spread: n(x.spread, y.spread, t), color: col(&x.color, &y.color, t), own: x.own && y.own, inset: x.inset })
        })
        .collect()
}
fn ident(t: &Tf) -> Tf {
    match t {
        Tf::Translate(..) => Tf::Translate(LP::ZERO, LP::ZERO, 0.0),
        Tf::Scale(..) => Tf::Scale(1.0, 1.0, 1.0),
        Tf::Rotate(x, y, z, _) => Tf::Rotate(*x, *y, *z, 0.0),
        Tf::Skew(..) => Tf::Skew(0.0, 0.0),
        Tf::Matrix(_) => Tf::Matrix(crate::geom::M4::ID.0),
        Tf::Perspective(_) => Tf::Perspective(None),
    }
}
pub fn transforms(a: &[Tf], b: &[Tf], t: f32) -> Vec<Tf> {
    let mut o = vec![];
    for i in 0..a.len().max(b.len()) {
        let x = a.get(i).cloned().unwrap_or_else(|| ident(&b[i]));
        let y = b.get(i).cloned().unwrap_or_else(|| ident(&a[i]));
        let r = match (&x, &y) {
            (Tf::Translate(a, b, c), Tf::Translate(d, e, f)) => Tf::Translate(a.lerp(d, t), b.lerp(e, t), n(*c, *f, t)),
            (Tf::Scale(a, b, c), Tf::Scale(d, e, f)) => Tf::Scale(n(*a, *d, t), n(*b, *e, t), n(*c, *f, t)),
            (Tf::Rotate(a, b, c, d), Tf::Rotate(e, f, g, h)) if (a, b, c) == (e, f, g) => Tf::Rotate(*a, *b, *c, n(*d, *h, t)),
            (Tf::Skew(a, b), Tf::Skew(c, d)) => Tf::Skew(n(*a, *c, t), n(*b, *d, t)),
            (Tf::Perspective(a), Tf::Perspective(b)) => {
                let f = |x: &Option<f32>| x.map(|v| 1.0 / v.max(1.0)).unwrap_or(0.0);
                let v = n(f(a), f(b), t);
                Tf::Perspective(if v == 0.0 { None } else { Some(1.0 / v) })
            }
            _ => {
                // The rest goes through the decomposition of a matrix
                let ma = crate::geom::list_matrix(&a[i.min(a.len())..], 0.0, 0.0);
                let mb = crate::geom::list_matrix(&b[i.min(b.len())..], 0.0, 0.0);
                o.push(Tf::Matrix(crate::geom::mix(&ma, &mb, t).0));
                return o;
            }
        };
        o.push(r)
    }
    o
}
fn filters(a: &[Filter], b: &[Filter], t: f32) -> Option<Vec<Filter>> {
    use Filter::*;
    let z = |f: &Filter| match f {
        Blur(_) => Blur(0.0),
        Brightness(_) => Brightness(1.0),
        Contrast(_) => Contrast(1.0),
        Grayscale(_) => Grayscale(0.0),
        Hue(_) => Hue(0.0),
        Invert(_) => Invert(0.0),
        Opacity(_) => Opacity(1.0),
        Saturate(_) => Saturate(1.0),
        Sepia(_) => Sepia(0.0),
        Drop(_) => Drop(no_shadow(false)),
        Url(u) => Url(u.clone()),
    };
    (0..a.len().max(b.len()))
        .map(|i| {
            let x = a.get(i).cloned().unwrap_or_else(|| z(&b[i]));
            let y = b.get(i).cloned().unwrap_or_else(|| z(&a[i]));
            Some(match (x, y) {
                (Blur(p), Blur(q)) => Blur(n(p, q, t)),
                (Brightness(p), Brightness(q)) => Brightness(n(p, q, t)),
                (Contrast(p), Contrast(q)) => Contrast(n(p, q, t)),
                (Grayscale(p), Grayscale(q)) => Grayscale(n(p, q, t)),
                (Hue(p), Hue(q)) => Hue(n(p, q, t)),
                (Invert(p), Invert(q)) => Invert(n(p, q, t)),
                (Opacity(p), Opacity(q)) => Opacity(n(p, q, t)),
                (Saturate(p), Saturate(q)) => Saturate(n(p, q, t)),
                (Sepia(p), Sepia(q)) => Sepia(n(p, q, t)),
                (Drop(p), Drop(q)) => Drop(shadows(&[p], &[q], t)?.pop()?),
                _ => return None,
            })
        })
        .collect()
}
fn shape(a: &Shape, b: &Shape, t: f32) -> Option<Shape> {
    let c = (LP::Pct(50.0), LP::Pct(50.0));
    Some(match (a, b) {
        (Shape::Inset(a, r), Shape::Inset(b, s)) => Shape::Inset(std::array::from_fn(|i| a[i].lerp(&b[i], t)), std::array::from_fn(|i| pair(&r[i], &s[i], t))),
        (Shape::Circle(Extent::Len(a), p), Shape::Circle(Extent::Len(b), q)) => Shape::Circle(Extent::Len(a.lerp(b, t)), Some(pair(p.as_ref().unwrap_or(&c), q.as_ref().unwrap_or(&c), t))),
        (Shape::Ellipse(Extent::Len(a), Extent::Len(b), p), Shape::Ellipse(Extent::Len(d), Extent::Len(e), q)) => Shape::Ellipse(Extent::Len(a.lerp(d, t)), Extent::Len(b.lerp(e, t)), Some(pair(p.as_ref().unwrap_or(&c), q.as_ref().unwrap_or(&c), t))),
        (Shape::Polygon(e, p, r), Shape::Polygon(f, q, s)) if e == f && p.len() == q.len() => Shape::Polygon(*e, p.iter().zip(q).map(|(x, y)| pair(x, y, t)).collect(), r.lerp(s, t)),
        (Shape::Path(e, p, z), Shape::Path(f, q, _)) if e == f => Shape::Path(*e, crate::svg::path_mix(p, q, t)?.into(), *z),
        (Shape::Cmds(e, p), Shape::Cmds(f, q)) if e == f && p.len() == q.len() && p.iter().zip(q.iter()).all(|(a, b)| a.0 == b.0 && a.2 == b.2 && a.1.len() == b.1.len()) => {
            Shape::Cmds(*e, Rc::new(p.iter().zip(q.iter()).map(|(a, b)| (a.0, a.1.iter().zip(&b.1).map(|(x, y)| x.lerp(y, t)).collect(), a.2)).collect()))
        }
        _ => return None,
    })
}

/// Writes in d the value of property k at fraction t between a and b.
pub fn lerp(d: &mut Style, a: &Style, b: &Style, k: &str, t: f32) {
    // By default: jump halfway
    copy(d, if t < 0.5 { a } else { b }, k);
    if t == 0.0 || t == 1.0 {
        return;
    }
    macro_rules! sz {
        ($f:ident) => {
            if let Some(x) = size(&a.$f, &b.$f, t) {
                d.$f = x
            }
        };
        ($f:ident, $i:expr) => {
            if let Some(x) = size(&a.$f[$i], &b.$f[$i], t) {
                d.$f[$i] = x
            }
        };
    }
    macro_rules! num { ($f:ident $($g:tt)*) => { d.$f $($g)* = n(a.$f $($g)*, b.$f $($g)*, t) }; }
    let side = |s: &str| ["top", "right", "bottom", "left"].iter().position(|x| s.contains(x)).unwrap_or(0);
    match k {
        "opacity" => num!(opacity),
        "color" => d.color = col(&a.color, &b.color, t),
        "background-color" => d.bgc = col(&a.bgc, &b.bgc, t),
        "width" => sz!(width),
        "height" => sz!(height),
        "min-width" => sz!(min_w),
        "min-height" => sz!(min_h),
        "max-width" => sz!(max_w),
        "max-height" => sz!(max_h),
        "flex-basis" => sz!(basis),
        "top" | "right" | "bottom" | "left" => sz!(inset, side(k)),
        "margin-top" | "margin-right" | "margin-bottom" | "margin-left" => sz!(margin, side(k)),
        "padding-top" | "padding-right" | "padding-bottom" | "padding-left" => {
            let i = side(k);
            d.padding[i] = a.padding[i].lerp(&b.padding[i], t)
        }
        "border-top-width" | "border-right-width" | "border-bottom-width" | "border-left-width" => {
            let i = side(k);
            d.border[i].w = n(a.border[i].w, b.border[i].w, t)
        }
        "border-top-color" | "border-right-color" | "border-bottom-color" | "border-left-color" => {
            let i = side(k);
            d.border[i].c = ocol(a.border[i].c, b.border[i].c, t, a, b)
        }
        "border-top-left-radius" => d.radius[0] = pair(&a.radius[0], &b.radius[0], t),
        "border-top-right-radius" => d.radius[1] = pair(&a.radius[1], &b.radius[1], t),
        "border-bottom-right-radius" => d.radius[2] = pair(&a.radius[2], &b.radius[2], t),
        "border-bottom-left-radius" => d.radius[3] = pair(&a.radius[3], &b.radius[3], t),
        "outline-color" => d.outline.c = ocol(a.outline.c, b.outline.c, t, a, b),
        "outline-width" => num!(outline.w),
        "outline-offset" => num!(outline_off),
        "font-size" => num!(font_size),
        "font-weight" => num!(weight),
        "flex-grow" => num!(grow),
        "flex-shrink" => num!(shrink),
        "letter-spacing" => d.letter = a.letter.lerp(&b.letter, t),
        "word-spacing" => d.word = a.word.lerp(&b.word, t),
        "text-indent" => d.indent.0 = a.indent.0.lerp(&b.indent.0, t),
        "line-height" => match (&a.line_height, &b.line_height) {
            (Lh::Num(x), Lh::Num(y)) => d.line_height = Lh::Num(n(*x, *y, t)),
            (Lh::Px(x), Lh::Px(y)) => d.line_height = Lh::Px(n(*x, *y, t)),
            _ => {}
        },
        "z-index" => {
            if let (ZIndex::N(x), ZIndex::N(y)) = (&a.z, &b.z) {
                d.z = ZIndex::N(n(*x as f32, *y as f32, t).round() as i32)
            }
        }
        "transform" => d.transform = Rc::new(transforms(&a.transform, &b.transform, t)),
        "translate" => {
            let z = (LP::ZERO, LP::ZERO, 0.0);
            let (x, y) = (a.translate.as_ref().unwrap_or(&z), b.translate.as_ref().unwrap_or(&z));
            d.translate = Some((x.0.lerp(&y.0, t), x.1.lerp(&y.1, t), n(x.2, y.2, t)))
        }
        "scale" => {
            let (x, y) = (a.scale.unwrap_or((1.0, 1.0, 1.0)), b.scale.unwrap_or((1.0, 1.0, 1.0)));
            d.scale = Some((n(x.0, y.0, t), n(x.1, y.1, t), n(x.2, y.2, t)))
        }
        "rotate" => {
            let (x, y) = match (a.rotate, b.rotate) {
                (Some(x), Some(y)) => (x, y),
                (Some(x), None) => (x, (x.0, x.1, x.2, 0.0)),
                (None, Some(y)) => ((y.0, y.1, y.2, 0.0), y),
                _ => return,
            };
            if (x.0, x.1, x.2) == (y.0, y.1, y.2) {
                d.rotate = Some((x.0, x.1, x.2, n(x.3, y.3, t)))
            }
        }
        "transform-origin" => d.torigin = (a.torigin.0.lerp(&b.torigin.0, t), a.torigin.1.lerp(&b.torigin.1, t), n(a.torigin.2, b.torigin.2, t)),
        "perspective" => {
            if let (Some(x), Some(y)) = (a.perspective, b.perspective) {
                d.perspective = Some(n(x, y, t))
            }
        }
        "filter" => {
            if let Some(f) = filters(&a.filter, &b.filter, t) {
                d.filter = Rc::new(f)
            }
        }
        "backdrop-filter" => {
            if let Some(f) = filters(&a.backdrop, &b.backdrop, t) {
                d.backdrop = Rc::new(f)
            }
        }
        "box-shadow" => {
            if let Some(f) = shadows(&a.bshadow, &b.bshadow, t) {
                d.bshadow = Rc::new(f)
            }
        }
        "text-shadow" => {
            if let Some(f) = shadows(&a.tshadow, &b.tshadow, t) {
                d.tshadow = Rc::new(f)
            }
        }
        "clip-path" => {
            if let (ClipPath::Shape(x, m), ClipPath::Shape(y, o)) = (&*a.clip_path, &*b.clip_path) {
                if m == o {
                    if let Some(s) = shape(x, y, t) {
                        d.clip_path = Rc::new(ClipPath::Shape(s, *m))
                    }
                }
            }
        }
        "background-position-x" | "background-position-y" | "background-size" => {
            if a.bg.len() == b.bg.len() {
                let mut v = (*d.bg).clone();
                for (i, l) in v.iter_mut().enumerate().take(a.bg.len()) {
                    let (x, y) = (&a.bg[i], &b.bg[i]);
                    match k {
                        "background-position-x" => l.pos.0 = x.pos.0.lerp(&y.pos.0, t),
                        "background-position-y" => l.pos.1 = x.pos.1.lerp(&y.pos.1, t),
                        _ => {
                            if let (BgSize::Len(Some(p), q), BgSize::Len(Some(r), s)) = (&x.size, &y.size) {
                                let h = match (q, s) {
                                    (Some(q), Some(s)) => Some(q.lerp(s, t)),
                                    _ => None,
                                };
                                l.size = BgSize::Len(Some(p.lerp(r, t)), h)
                            }
                        }
                    }
                }
                d.bg = Rc::new(v)
            }
        }
        "fill" => {
            if let (SvgPaint::Color(x), SvgPaint::Color(y)) = (&a.fill, &b.fill) {
                d.fill = SvgPaint::Color(col(x, y, t))
            }
        }
        "stroke" => {
            if let (SvgPaint::Color(x), SvgPaint::Color(y)) = (&a.stroke, &b.stroke) {
                d.stroke = SvgPaint::Color(col(x, y, t))
            }
        }
        "fill-opacity" => num!(fill_op),
        "stroke-opacity" => num!(stroke_op),
        "stop-opacity" => num!(stop_op),
        "stroke-width" => d.stroke_w = a.stroke_w.lerp(&b.stroke_w, t),
        "stroke-dashoffset" => d.dash_off = a.dash_off.lerp(&b.dash_off, t),
        "offset-distance" => d.offset_dist = a.offset_dist.lerp(&b.offset_dist, t),
        "row-gap" => {
            if let (Some(x), Some(y)) = (&a.gap.0, &b.gap.0) {
                d.gap.0 = Some(x.lerp(y, t))
            }
        }
        "column-gap" => {
            if let (Some(x), Some(y)) = (&a.gap.1, &b.gap.1) {
                d.gap.1 = Some(x.lerp(y, t))
            }
        }
        _ => {}
    }
}
