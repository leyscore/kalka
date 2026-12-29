//! Reading CSS properties and applying them to a style.
use crate::maths::Maths;
use crate::color::{self, Cc, Color, Hue, Sp};
use crate::css::*;
use crate::style::*;
use std::rc::Rc;

pub struct Cx<'a> {
    pub parent: &'a Style,
    pub init: &'a Style,
    pub root_fs: f32,
    pub root_lh: f32,
    pub vw: f32,
    pub vh: f32,
    pub cq: (f32, f32),
    pub quirks: bool,
    /// (ex, ch, cap, ic, normal line height) for a style
    pub metrics: &'a dyn Fn(&Style) -> [f32; 5],
    pub svg: bool,
    /// Page viewed in dark theme
    pub night: bool,
    /// Factor of "font-size: math"
    pub script: f32,
}

/// Token reader that skips white space.
#[derive(Clone)]
pub struct P<'a> {
    pub t: &'a [T],
    pub i: usize,
}
impl<'a> P<'a> {
    pub fn new(t: &'a [T]) -> P<'a> {
        let mut p = P { t, i: 0 };
        p.skip();
        p
    }
    fn skip(&mut self) {
        while matches!(self.t.get(self.i), Some(T::Ws)) {
            self.i += 1
        }
    }
    pub fn peek(&self) -> Option<&'a T> {
        self.t.get(self.i)
    }
    pub fn next(&mut self) -> Option<&'a T> {
        let r = self.t.get(self.i);
        if r.is_some() {
            self.i += 1;
            self.skip()
        }
        r
    }
    pub fn end(&self) -> bool {
        self.i >= self.t.len()
    }
    pub fn eat(&mut self, s: &str) -> bool {
        if self.peek().is_some_and(|t| t.is(s)) {
            self.next();
            true
        } else {
            false
        }
    }
    pub fn delim(&mut self, c: char) -> bool {
        if self.peek() == Some(&T::Delim(c)) {
            self.next();
            true
        } else {
            false
        }
    }
    pub fn try_<R>(&mut self, f: impl FnOnce(&mut Self) -> Option<R>) -> Option<R> {
        let s = self.i;
        let r = f(self);
        if r.is_none() {
            self.i = s
        }
        r
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Ty {
    Num,
    Len,
    Pct,
    Ang,
    Time,
    Res,
}

thread_local! {
    /// Metrics of the root font: x, 0, capital, ideograph
    pub static ROOT_M: std::cell::Cell<[f32; 4]> = const { std::cell::Cell::new([8.0, 8.0, 12.0, 16.0]) };
}
impl<'a> Cx<'a> {
    fn unit(&self, st: &Style, v: f32, u: &str) -> Option<(f32, Ty)> {
        let z = st.zoom;
        // Products are made in double precision from the number as written, as in Chromium:
        // `9.9vw` of 390 is 38.61, not 38.609997, and fonts are cut to a hundredth of a pixel
        let w = {
            let x = (v as f64 * 1e5).round() / 1e5;
            if x as f32 == v { x } else { v as f64 }
        };
        let by = |x: f32| (w * x as f64) as f32;
        let abs = |x: f32| Some((x * z, Ty::Len));
        let pc = |x: f32| Some(((w * (x as f64 / 100.0) * z as f64) as f32, Ty::Len));
        let fm = |i: usize, s: &Style| (self.metrics)(s)[i];
        match u {
            "px" => abs(v),
            "em" | "__qem" => Some((by(st.font_size), Ty::Len)),
            "rem" => Some((by(self.root_fs * z), Ty::Len)),
            "ex" => Some((by(fm(0, st)), Ty::Len)),
            "ch" => Some((by(fm(1, st)), Ty::Len)),
            "cap" => Some((by(fm(2, st)), Ty::Len)),
            "ic" => Some((by(fm(3, st)), Ty::Len)),
            "lh" => Some((by(self.lh(st)), Ty::Len)),
            "rlh" => Some((by(self.root_lh), Ty::Len)),
            "rex" => Some((by(ROOT_M.get()[0] * z), Ty::Len)),
            "rch" => Some((by(ROOT_M.get()[1] * z), Ty::Len)),
            "rcap" => Some((by(ROOT_M.get()[2] * z), Ty::Len)),
            "ric" => Some((by(ROOT_M.get()[3] * z), Ty::Len)),
            "vw" | "svw" | "lvw" | "dvw" => pc(self.vw),
            "vh" | "svh" | "lvh" | "dvh" => pc(self.vh),
            "vi" | "svi" | "lvi" | "dvi" => pc(if st.wm.vertical() { self.vh } else { self.vw }),
            "vb" | "svb" | "lvb" | "dvb" => pc(if st.wm.vertical() { self.vw } else { self.vh }),
            "vmin" | "svmin" | "lvmin" | "dvmin" => pc(self.vw.min(self.vh)),
            "vmax" | "svmax" | "lvmax" | "dvmax" => pc(self.vw.max(self.vh)),
            "cqw" => pc(self.cq.0),
            "cqh" => pc(self.cq.1),
            "cqi" => pc(if st.wm.vertical() { self.cq.1 } else { self.cq.0 }),
            "cqb" => pc(if st.wm.vertical() { self.cq.0 } else { self.cq.1 }),
            "cqmin" => pc(self.cq.0.min(self.cq.1)),
            "cqmax" => pc(self.cq.0.max(self.cq.1)),
            "cm" => abs((w * 96.0 / 2.54) as f32),
            "mm" => abs((w * 96.0 / 25.4) as f32),
            "q" => abs((w * 96.0 / 101.6) as f32),
            "in" => abs((w * 96.0) as f32),
            "pt" => abs((w * 96.0 / 72.0) as f32),
            "pc" => abs((w * 16.0) as f32),
            "deg" => Some((v, Ty::Ang)),
            "grad" => Some((v * 0.9, Ty::Ang)),
            "rad" => Some((v.to_degrees(), Ty::Ang)),
            "turn" => Some((v * 360.0, Ty::Ang)),
            "s" => Some((v, Ty::Time)),
            "ms" => Some((v / 1000.0, Ty::Time)),
            "dppx" | "x" => Some((v, Ty::Res)),
            "dpi" => Some((v / 96.0, Ty::Res)),
            "dpcm" => Some((v * 2.54 / 96.0, Ty::Res)),
            _ => None,
        }
    }
    pub fn lh(&self, st: &Style) -> f32 {
        match st.line_height {
            // The natural height is rounded before zooming
            Lh::Normal if st.zoom != 1.0 => (self.metrics)(&Style { font_size: st.font_size / st.zoom, ..st.clone() })[4] * st.zoom,
            Lh::Normal => (self.metrics)(st)[4],
            Lh::Num(n) => n * st.font_size,
            Lh::Px(v) => v,
        }
    }
    fn atom(&self, st: &Style, t: &T, kw: &[(&str, f32)]) -> Option<(Calc, Ty)> {
        match t {
            T::Num(v, _) => Some((Calc::Num(*v), Ty::Num)),
            // A zero percentage remains a percentage
            T::Pct(v) => Some((Calc::Lp(0.0, if *v == 0.0 { f32::MIN_POSITIVE } else { *v }), Ty::Pct)),
            T::Dim(v, u) => {
                let (x, ty) = self.unit(st, *v, u)?;
                Some((if ty == Ty::Len { Calc::Lp(x, 0.0) } else { Calc::Num(x) }, ty))
            }
            T::Ident(i) => {
                if let Some(k) = kw.iter().find(|k| k.0.eq_ignore_ascii_case(i)) {
                    return Some((Calc::Num(k.1), Ty::Num));
                }
                let v = match i.to_ascii_lowercase().as_str() {
                    "pi" => std::f32::consts::PI,
                    "e" => std::f32::consts::E,
                    "infinity" => f32::INFINITY,
                    "-infinity" => f32::NEG_INFINITY,
                    "nan" => f32::NAN,
                    _ => return None,
                };
                Some((Calc::Num(v), Ty::Num))
            }
            T::Block('(', a) => self.sum(st, a, kw),
            T::Func(n, a) => {
                let args = || -> Option<(Vec<Calc>, Ty)> {
                    let mut v = vec![];
                    let mut ty: Option<Ty> = None;
                    for x in split_comma(a) {
                        let (c, t) = self.sum(st, x, kw)?;
                        ty = Some(match ty {
                            None => t,
                            Some(o) => join(o, t)?,
                        });
                        v.push(c)
                    }
                    Some((v, ty?))
                };
                match &**n {
                    "calc" | "-webkit-calc" => self.sum(st, a, kw),
                    "min" | "max" => {
                        let (v, t) = args()?;
                        Some((fold(Calc::Fn(if &**n == "min" { "min" } else { "max" }, v)), t))
                    }
                    "clamp" => {
                        let p = split_comma(a);
                        if p.len() != 3 {
                            return None;
                        }
                        let mut v = vec![];
                        let mut ty = None;
                        for (i, x) in p.iter().enumerate() {
                            if x.len() == 1 && x[0].is("none") && i != 1 {
                                v.push(Calc::Num(if i == 0 { f32::NEG_INFINITY } else { f32::INFINITY }));
                                continue;
                            }
                            let (c, t) = self.sum(st, x, kw)?;
                            ty = Some(match ty {
                                None => t,
                                Some(o) => join(o, t)?,
                            });
                            v.push(c)
                        }
                        Some((fold(Calc::Fn("clamp", v)), ty?))
                    }
                    "abs" => {
                        let (v, t) = args()?;
                        (v.len() == 1).then(|| (fold(Calc::Fn("abs", v)), t))
                    }
                    "sign" => {
                        let (v, _) = args()?;
                        (v.len() == 1).then(|| (fold(Calc::Fn("sign", v)), Ty::Num))
                    }
                    "mod" | "rem" => {
                        let (v, t) = args()?;
                        (v.len() == 2).then(|| (fold(Calc::Fn(if &**n == "mod" { "mod" } else { "rem" }, v)), t))
                    }
                    "round" => {
                        let mut p = split_comma(a);
                        let mut k = "nearest";
                        if let [T::Ident(i)] = p[0] {
                            k = match &**i {
                                "nearest" => "nearest",
                                "up" => "up",
                                "down" => "down",
                                "to-zero" => "to-zero",
                                _ => return None,
                            };
                            p.remove(0);
                        }
                        let (x, t) = self.sum(st, p.first()?, kw)?;
                        let y = match p.get(1) {
                            Some(y) => {
                                let (y, t2) = self.sum(st, y, kw)?;
                                join(t, t2)?;
                                y
                            }
                            None if t == Ty::Num => Calc::Num(1.0),
                            None => return None,
                        };
                        Some((fold(Calc::Fn(k, vec![x, y])), t))
                    }
                    "sin" | "cos" | "tan" => {
                        let (v, t) = args()?;
                        let v = if t == Ty::Num { vec![fold(Calc::Prod(vec![v.into_iter().next()?, Calc::Num(180.0 / std::f32::consts::PI)]))] } else { v };
                        let k = match &**n {
                            "sin" => "sin",
                            "cos" => "cos",
                            _ => "tan",
                        };
                        Some((fold(Calc::Fn(k, v)), Ty::Num))
                    }
                    "asin" | "acos" | "atan" | "atan2" => {
                        let (v, _) = args()?;
                        let k = match &**n {
                            "asin" => "asin",
                            "acos" => "acos",
                            "atan" => "atan",
                            _ => "atan2",
                        };
                        if (k == "atan2") != (v.len() == 2) {
                            return None;
                        }
                        Some((fold(Calc::Fn(k, v)), Ty::Ang))
                    }
                    "pow" | "sqrt" | "log" | "exp" | "hypot" => {
                        let (v, t) = args()?;
                        let k = match &**n {
                            "pow" => "pow",
                            "sqrt" => "sqrt",
                            "log" => "log",
                            "exp" => "exp",
                            _ => "hypot",
                        };
                        if k != "hypot" && t != Ty::Num {
                            return None;
                        }
                        Some((fold(Calc::Fn(k, v)), t))
                    }
                    "sibling-index" | "sibling-count" => kw.iter().find(|k| k.0 == &**n).map(|k| (Calc::Num(k.1), Ty::Num)).or(Some((Calc::Num(1.0), Ty::Num))),
                    _ => None,
                }
            }
            _ => None,
        }
    }
    fn sum(&self, st: &Style, t: &[T], kw: &[(&str, f32)]) -> Option<(Calc, Ty)> {
        // Splits on + and - surrounded by spaces, then on * and /
        let t = trim(t);
        let mut terms: Vec<(f32, Vec<T>)> = vec![(1.0, vec![])];
        for (i, x) in t.iter().enumerate() {
            let ws = |k: Option<&T>| matches!(k, Some(T::Ws));
            match x {
                T::Delim(c @ ('+' | '-')) => {
                    if !(i > 0 && ws(t.get(i - 1)) && ws(t.get(i + 1))) {
                        return None;
                    }
                    terms.push((if *c == '+' { 1.0 } else { -1.0 }, vec![]))
                }
                T::Ws => {}
                _ => terms.last_mut().unwrap().1.push(x.clone()),
            }
        }
        let mut out = vec![];
        let mut ty: Option<Ty> = None;
        for (sg, tm) in terms {
            let (c, tt) = self.prod(st, &tm, kw)?;
            ty = Some(match ty {
                None => tt,
                Some(o) => join(o, tt)?,
            });
            out.push(if sg < 0.0 { fold(Calc::Prod(vec![c, Calc::Num(-1.0)])) } else { c })
        }
        Some((if out.len() == 1 { out.pop()? } else { fold(Calc::Sum(out)) }, ty?))
    }
    fn prod(&self, st: &Style, t: &[T], kw: &[(&str, f32)]) -> Option<(Calc, Ty)> {
        let mut it = t.iter();
        let (mut c, mut ty) = self.atom(st, it.next()?, kw)?;
        let mut den: i32 = 0;
        while let Some(op) = it.next() {
            let (d, dt) = self.atom(st, it.next()?, kw)?;
            match op {
                T::Delim('*') => {
                    if ty != Ty::Num && dt != Ty::Num {
                        if den == 0 {
                            return None;
                        }
                        den -= 1;
                    } else if ty == Ty::Num {
                        ty = dt
                    }
                    c = fold(Calc::Prod(vec![c, d]))
                }
                T::Delim('/') => {
                    if dt != Ty::Num {
                        if ty == dt || join(ty, dt).is_some() {
                            ty = Ty::Num
                        } else {
                            den += 1
                        }
                    }
                    c = fold(Calc::Prod(vec![c, Calc::Inv(Box::new(d))]))
                }
                _ => return None,
            }
        }
        Some((c, ty))
    }
    pub fn len_(&self, st: &Style, t: &T, pct: bool) -> Option<LP> {
        match t {
            T::Num(v, _) if *v == 0.0 || self.svg => Some(LP::Px(*v * st.zoom)),
            T::Pct(v) if pct => Some(LP::Pct(*v)),
            T::Dim(v, u) => match self.unit(st, *v, u)? {
                (x, Ty::Len) => Some(LP::Px(far(x))),
                _ => None,
            },
            T::Func(..) => {
                let (c, ty) = self.atom(st, t, &[])?;
                match ty {
                    Ty::Len if !c.has_pct() || pct => Some(match LP::from_calc(c) {
                        LP::Px(x) => LP::Px(far(x)),
                        l => l,
                    }),
                    Ty::Pct if pct => Some(LP::from_calc(c)),
                    _ => None,
                }
            }
            _ => None,
        }
    }
    pub fn px(&self, st: &Style, t: &T) -> Option<f32> {
        match self.len_(st, t, false)? {
            LP::Px(v) => Some(v),
            _ => None,
        }
    }
    pub fn num(&self, st: &Style, t: &T) -> Option<f32> {
        match t {
            T::Num(v, _) => Some(*v),
            T::Func(..) => match self.atom(st, t, &[])? {
                (c, Ty::Num) => Some(c.eval(0.0)),
                _ => None,
            },
            _ => None,
        }
    }
    pub fn num_pct(&self, st: &Style, t: &T) -> Option<f32> {
        match t {
            T::Pct(v) => Some(v / 100.0),
            T::Func(..) => match self.atom(st, t, &[])? {
                (c, Ty::Num) => Some(c.eval(0.0)),
                (c, Ty::Pct) => Some(c.eval(1.0)),
                _ => None,
            },
            _ => self.num(st, t),
        }
    }
    pub fn int(&self, st: &Style, t: &T) -> Option<i32> {
        match t {
            T::Num(_, Some(n)) => Some(*n),
            T::Func(..) => self.num(st, t).map(|x| (x + 0.5).floor() as i32),
            _ => None,
        }
    }
    pub fn angle(&self, st: &Style, t: &T) -> Option<f32> {
        match t {
            T::Num(v, _) if *v == 0.0 || self.svg => Some(*v),
            T::Dim(..) | T::Func(..) => match self.atom(st, t, &[])? {
                (c, Ty::Ang) => Some(c.eval(0.0)),
                _ => None,
            },
            _ => None,
        }
    }
    fn time(&self, st: &Style, t: &T) -> Option<f32> {
        match self.atom(st, t, &[])? {
            (c, Ty::Time) => Some(c.eval(0.0)),
            _ => None,
        }
    }
    pub fn color(&self, st: &Style, t: &T) -> Option<Color> {
        let f = |t: &T, base: f32, kw: &[(&str, f32)]| {
            let (c, ty) = self.atom(st, t, kw)?;
            match ty {
                Ty::Num | Ty::Ang | Ty::Pct => Some(c.eval(base)),
                _ => None,
            }
        };
        let c = color::parse(t, &Cc { current: st.color, dark: st.dark, num: &f });
        if c.is_none() && self.quirks {
            // Colours without # in quirks mode
            if let T::Ident(i) = t {
                if i.len() == 6 && i.chars().all(|c| c.is_ascii_hexdigit()) {
                    return color::parse(&T::Hash(i.clone(), false), &Cc { current: st.color, dark: st.dark, num: &f });
                }
            }
        }
        c
    }
    /// Colour, with currentColor returned as None.
    fn ocolor(&self, st: &Style, t: &T) -> Option<Option<Color>> {
        if t.is("currentcolor") { Some(None) } else { self.color(st, t).map(Some) }
    }

    fn position(&self, st: &Style, p: &mut P) -> Option<(LP, LP)> {
        // Up to four components
        #[derive(Clone, Debug)]
        enum C {
            K(u8),
            L(LP),
        }
        let mut v: Vec<C> = vec![];
        while v.len() < 4 {
            let Some(t) = p.peek() else { break };
            let k = match t.ident().map(|x| x.to_ascii_lowercase()).as_deref() {
                Some("left" | "x-start" | "inline-start") => Some(0),
                Some("right" | "x-end") => Some(1),
                Some("top" | "y-start" | "block-start") => Some(2),
                Some("bottom" | "y-end") => Some(3),
                Some("center") => Some(4),
                _ => None,
            };
            if let Some(k) = k {
                v.push(C::K(k))
            } else if let Some(l) = self.len_(st, t, true) {
                v.push(C::L(l))
            } else {
                break;
            }
            p.next();
        }
        let from = |k: u8, l: LP| if k == 1 || k == 3 { LP::Pct(100.0).add(&l.scale(-1.0)) } else { l };
        let kv = |k: u8| {
            LP::Pct(match k {
                0 | 2 => 0.0,
                1 | 3 => 100.0,
                _ => 50.0,
            })
        };
        Some(match v.as_slice() {
            [C::K(k)] => match k {
                2 | 3 => (LP::Pct(50.0), kv(*k)),
                _ => (kv(*k), LP::Pct(50.0)),
            },
            [C::L(l)] => (l.clone(), LP::Pct(50.0)),
            [C::K(a), C::K(b)] => {
                if (*a == 2 || *a == 3) && (*b == 0 || *b == 1 || *b == 4) || (*a == 4 && (*b == 0 || *b == 1)) {
                    (kv(*b), kv(*a))
                } else if (*a == 0 || *a == 1 || *a == 4) && *b >= 2 {
                    (kv(*a), kv(*b))
                } else {
                    return None;
                }
            }
            [C::K(a), C::L(l)] if *a != 2 && *a != 3 => (kv(*a), l.clone()),
            [C::L(l), C::K(b)] if *b >= 2 => (l.clone(), kv(*b)),
            [C::L(a), C::L(b)] => (a.clone(), b.clone()),
            [C::K(a), C::L(l), C::K(b), C::L(m)] if *a < 4 && *b < 4 => {
                if *a < 2 && *b >= 2 {
                    (from(*a, l.clone()), from(*b, m.clone()))
                } else if *a >= 2 && *b < 2 {
                    (from(*b, m.clone()), from(*a, l.clone()))
                } else {
                    return None;
                }
            }
            [C::K(a), C::L(l), C::K(b)] if *a < 4 => {
                if *a < 2 { (from(*a, l.clone()), kv(*b)) } else { (kv(*b), from(*a, l.clone())) }
            }
            [C::K(a), C::K(b), C::L(l)] if *b < 4 => {
                if *b >= 2 { (kv(*a), from(*b, l.clone())) } else { (from(*b, l.clone()), kv(*a)) }
            }
            _ => return None,
        })
    }

    pub fn image(&self, st: &Style, t: &T) -> Option<Img> {
        match t {
            T::Ident(_) if t.is("none") => Some(Img::None),
            T::Func(n, a) if &**n == "light-dark" => {
                let p: Vec<Vec<T>> = split_comma(a).iter().map(|x| no_ws(x)).collect();
                let [l, d] = &p[..] else { return None };
                let ([l], [d]) = (&l[..], &d[..]) else { return None };
                let (l, d) = (self.image(st, l)?, self.image(st, d)?);
                Some(match if st.dark { d } else { l } {
                    // "none" becomes an empty image there: it replaces the marker of a list
                    Img::None => Img::Color(Color::CLEAR),
                    i => i,
                })
            }
            T::Url(u) => Some(Img::Url(match crate::res::themed(u, st.dark) {
                std::borrow::Cow::Borrowed(_) => u.clone(),
                u => u.into(),
            })),
            T::Func(n, a) => {
                let n = n.strip_prefix("-webkit-").map(|x| (x, true)).unwrap_or((n, false));
                match n.0 {
                    "image-set" => {
                        let mut best: Option<(Img, f32)> = None;
                        for o in split_comma(a) {
                            let mut p = P::new(o);
                            let t = p.next()?;
                            let im = match t {
                                T::Str(s) => Img::Url(s.clone()),
                                _ => self.image(st, t)?,
                            };
                            let mut d = 1.0;
                            let mut ok = true;
                            while let Some(t) = p.next() {
                                match t {
                                    T::Dim(..) => d = self.atom(st, t, &[])?.0.eval(0.0),
                                    T::Func(f, a) if &**f == "type" => {
                                        ok = matches!(a.first(), Some(T::Str(s)) if matches!(&**s, "image/png"|"image/jpeg"|"image/gif"|"image/webp"|"image/svg+xml"|"image/avif"|"image/bmp"))
                                    }
                                    T::Func(..) => d = self.atom(st, t, &[])?.0.eval(0.0),
                                    _ => return None,
                                }
                            }
                            if d < 0.0 {
                                return None;
                            }
                            if !ok {
                                continue;
                            }
                            let better = match &best {
                                None => true,
                                Some((_, b)) => (*b < 1.0 && d > *b) || (*b > 1.0 && d >= 1.0 && d < *b),
                            };
                            if better {
                                best = Some((im, d))
                            }
                        }
                        Some(match best {
                            Some((i, d)) if d != 1.0 => Img::Dense(Rc::new(i), d),
                            Some((i, _)) => i,
                            None => Img::None,
                        })
                    }
                    "image" => Some(Img::Color(self.color(st, trim(a).first()?)?)),
                    "cross-fade" => {
                        let mut v = vec![];
                        for x in split_comma(a) {
                            let mut im = None;
                            let mut pc = None;
                            for t in no_ws(x) {
                                match &t {
                                    T::Pct(p) => pc = Some(p / 100.0),
                                    T::Num(p, _) => pc = Some(*p),
                                    _ => im = Some(self.image(st, &t).or_else(|| self.color(st, &t).map(Img::Color))?),
                                }
                            }
                            v.push((im, pc))
                        }
                        if n.1 {
                            let p = v.pop()?.1?;
                            let b = v.pop()?.0?;
                            let a = v.pop()?.0?;
                            return Some(Img::CrossFade(Rc::new(vec![(a, 1.0 - p), (b, p)])));
                        }
                        let known: f32 = v.iter().filter_map(|x| x.1).sum();
                        let miss = v.iter().filter(|x| x.1.is_none()).count().max(1) as f32;
                        let l: Option<Vec<(Img, f32)>> = v.into_iter().map(|(i, p)| Some((i?, p.unwrap_or((1.0 - known).max(0.0) / miss)))).collect();
                        Some(Img::CrossFade(Rc::new(l?)))
                    }
                    _ => self.gradient(st, n.0, n.1, a).map(|g| Img::Grad(Rc::new(g))),
                }
            }
            _ => None,
        }
    }
    fn gradient(&self, st: &Style, n: &str, webkit: bool, a: &[T]) -> Option<Grad> {
        let rep = n.starts_with("repeating-");
        let n = n.trim_start_matches("repeating-");
        let mut parts = split_comma(a);
        if n == "gradient" {
            // Old syntax -webkit-gradient(linear, …)
            let ty = parts.first()?.first()?.ident()?.to_string();
            let pt = |p: &[T]| -> Option<(LP, LP)> {
                let mut q = P::new(p);
                let mut g = || {
                    let t = q.next()?;
                    match t.ident() {
                        Some("left" | "top") => Some(LP::Pct(0.0)),
                        Some("right" | "bottom") => Some(LP::Pct(100.0)),
                        Some("center") => Some(LP::Pct(50.0)),
                        _ => match t {
                            T::Num(v, _) => Some(LP::Px(*v)),
                            _ => self.len_(st, t, true),
                        },
                    }
                };
                Some((g()?, g()?))
            };
            if ty != "linear" {
                return None;
            }
            let (p0, p1) = (pt(parts.get(1)?)?, pt(parts.get(2)?)?);
            let mut stops = vec![];
            for p in &parts[3..] {
                let T::Func(f, a) = p.first()? else { return None };
                let q = split_comma(a);
                let (o, c) = match &**f {
                    "from" => (0.0, q.first()?),
                    "to" => (1.0, q.first()?),
                    "color-stop" => (self.num_pct(st, q.first()?.first()?)?, q.get(1)?),
                    _ => return None,
                };
                stops.push(Stop { color: Some(self.color(st, c.first()?)?), pos: Some(LP::Pct(o * 100.0)) })
            }
            stops.sort_by(|a, b| a.pos.as_ref().unwrap().raw(1.0).total_cmp(&b.pos.as_ref().unwrap().raw(1.0)));
            let d = |a: &LP, b: &LP| b.raw(100.0) - a.raw(100.0);
            let (dx, dy) = (d(&p0.0, &p1.0), d(&p0.1, &p1.1));
            let kind = if dx != 0.0 && dy != 0.0 { GKind::Corner(dx.signum(), dy.signum()) } else { GKind::Angle(dx.atan2_(-dy).to_degrees()) };
            return Some(Grad { kind, repeating: false, stops, space: Sp::Srgb, hue: Hue::Shorter });
        }
        let mut space = None;
        let first = no_ws(parts.first()?);
        // Removes "in <space>" wherever it is
        let mut head = first.clone();
        if let Some(k) = head.iter().position(|x| x.is("in")) {
            let (s, h, c) = color::interp(&head[k..])?;
            space = Some((s, h));
            head.drain(k..k + c);
        }
        let mut p = P::new(&head);
        let mut used = space.is_some();
        let kind = match n {
            "linear-gradient" => {
                let mut k = GKind::Angle(180.0);
                if let Some(a) = p.peek().and_then(|t| self.angle(st, t)) {
                    p.next();
                    used = true;
                    k = GKind::Angle(if webkit { 90.0 - a } else { a })
                } else if p.eat("to") || webkit {
                    let (mut x, mut y) = (0.0, 0.0);
                    let mut any = false;
                    while let Some(t) = p.peek() {
                        match t.ident() {
                            Some("left") => x = -1.0,
                            Some("right") => x = 1.0,
                            Some("top") => y = -1.0,
                            Some("bottom") => y = 1.0,
                            _ => break,
                        }
                        any = true;
                        p.next();
                    }
                    if any {
                        used = true;
                        if webkit {
                            x = -x;
                            y = -y
                        }
                        k = if x != 0.0 && y != 0.0 { GKind::Corner(x, y) } else { GKind::Angle(crate::maths::Maths::atan2_(x, -y).to_degrees()) };
                    } else if !webkit {
                        return None;
                    }
                }
                k
            }
            "radial-gradient" => {
                let mut circle = None;
                let mut ext = None;
                let mut lens = vec![];
                let mut at = (LP::Pct(50.0), LP::Pct(50.0));
                while let Some(t) = p.peek() {
                    match t.ident() {
                        Some("circle") => circle = Some(true),
                        Some("ellipse") => circle = Some(false),
                        Some("closest-side" | "contain") => ext = Some(Extent::ClosestSide),
                        Some("farthest-side") => ext = Some(Extent::FarthestSide),
                        Some("closest-corner") => ext = Some(Extent::ClosestCorner),
                        Some("farthest-corner" | "cover") => ext = Some(Extent::FarthestCorner),
                        Some("at") => {
                            p.next();
                            at = self.position(st, &mut p)?;
                            used = true;
                            continue;
                        }
                        _ => match self.len_(st, t, true) {
                            Some(l) => lens.push(l),
                            None => break,
                        },
                    }
                    used = true;
                    p.next();
                }
                let c = circle.unwrap_or(lens.len() == 1);
                let (x, y) = match lens.len() {
                    0 => {
                        let e = ext.unwrap_or(Extent::FarthestCorner);
                        (e.clone(), e)
                    }
                    1 if c => (Extent::Len(lens[0].clone()), Extent::Len(lens[0].clone())),
                    2 if circle != Some(true) => (Extent::Len(lens[0].clone()), Extent::Len(lens[1].clone())),
                    _ => return None,
                };
                GKind::Radial(c, x, y, at)
            }
            "conic-gradient" => {
                let mut from = 0.0;
                let mut at = (LP::Pct(50.0), LP::Pct(50.0));
                if p.eat("from") {
                    from = self.angle(st, p.next()?)?;
                    used = true
                }
                if p.eat("at") {
                    at = self.position(st, &mut p)?;
                    used = true
                }
                GKind::Conic(from, at)
            }
            _ => return None,
        };
        if used {
            if !p.end() {
                return None;
            }
            parts.remove(0);
        }
        let conic = matches!(kind, GKind::Conic(..));
        let mut stops = vec![];
        let mut legacy = true;
        for s in &parts {
            let mut q = P::new(s);
            let mut col = None;
            let mut pos = vec![];
            while let Some(t) = q.next() {
                let l = if conic {
                    match self.angle(st, t) {
                        Some(a) => Some(LP::Pct(a / 3.6)),
                        None => match t {
                            // A calculation can mix angles and percentages of a turn
                            T::Func(..) => self.atom(st, &turns(t), &[]).filter(|c| c.1 == Ty::Pct).map(|c| LP::from_calc(c.0)),
                            T::Pct(v) => Some(LP::Pct(*v)),
                            _ => None,
                        },
                    }
                } else {
                    self.len_(st, t, true)
                };
                if let Some(l) = l {
                    pos.push(l)
                } else if col.is_none() {
                    let c = self.color(st, t)?;
                    legacy &= c.is_legacy();
                    col = Some(c)
                } else {
                    return None;
                }
            }
            if col.is_none() {
                if pos.len() != 1 || stops.is_empty() {
                    return None;
                }
                stops.push(Stop { color: None, pos: pos.pop() });
                continue;
            }
            if pos.len() > 2 {
                return None;
            }
            let mut it = pos.into_iter();
            stops.push(Stop { color: col, pos: it.next() });
            if let Some(l) = it.next() {
                stops.push(Stop { color: col, pos: Some(l) })
            }
        }
        if stops.is_empty() || stops.last()?.color.is_none() {
            return None;
        }
        let (space, hue) = space.unwrap_or((if legacy { Sp::Srgb } else { Sp::Oklab }, Hue::Shorter));
        Some(Grad { kind, repeating: rep, stops, space, hue })
    }

    fn shadow(&self, st: &Style, t: &[T], text: bool) -> Option<Shadow> {
        let mut s = Shadow { x: 0.0, y: 0.0, blur: 0.0, spread: 0.0, color: st.color, own: true, inset: false };
        let mut l = vec![];
        let mut col = false;
        let mut brk = false;
        for x in no_ws(t) {
            if x.is("inset") && !text && !s.inset {
                s.inset = true;
                brk = !l.is_empty()
            } else if let Some(v) = self.px(st, &x) {
                if brk {
                    return None;
                }
                l.push(v)
            } else {
                if col {
                    return None;
                }
                s.color = self.color(st, &x)?;
                s.own = x.is("currentcolor");
                col = true;
                brk = !l.is_empty()
            }
        }
        if l.len() < 2 || l.len() > if text { 3 } else { 4 } {
            return None;
        }
        s.x = l[0];
        s.y = l[1];
        if let Some(b) = l.get(2) {
            if *b < 0.0 {
                return None;
            }
            s.blur = *b
        }
        if let Some(b) = l.get(3) {
            s.spread = *b
        }
        Some(s)
    }

    pub fn size(&self, st: &Style, t: &T, neg: bool) -> Option<Size> {
        if let T::Ident(i) = t {
            return Some(match i.to_ascii_lowercase().as_str() {
                "auto" => Size::Auto,
                "none" => Size::None,
                "min-content" | "-webkit-min-content" => Size::Min,
                "max-content" | "-webkit-max-content" | "intrinsic" => Size::Max,
                "fit-content" | "-webkit-fit-content" => Size::Fit,
                "stretch" | "-webkit-fill-available" => Size::Stretch,
                "content" => Size::Content,
                _ => return None,
            });
        }
        if let T::Func(n, a) = t {
            if &**n == "fit-content" {
                return Some(Size::FitLen(self.len_(st, trim(a).first()?, true)?));
            }
            if &**n == "calc-size" {
                let p = split_comma(a);
                let b = match p.first()?.first()? {
                    x if x.is("any") => Size::Len(LP::ZERO),
                    x => self.size(st, x, true)?,
                };
                let e = trim(p.get(1)?);
                // "size" alone: the keyword as is
                return Some(if !self.quirks && matches!(e, [x] if x.is("size")) && !matches!(b, Size::Len(_)) { b } else { Size::CalcSize(Box::new(b), Rc::new(e.to_vec())) });
            }
        }
        if let T::Num(v, _) = t {
            if self.quirks && *v != 0.0 {
                return Some(Size::Len(LP::Px(*v)));
            }
        }
        let l = self.len_(st, t, true)?;
        match &l {
            LP::Px(v) | LP::Pct(v) if *v < 0.0 && !neg => {
                if matches!(t, T::Func(..)) {
                    return Some(Size::Len(LP::ZERO));
                }
                None
            }
            _ => Some(Size::Len(l)),
        }
    }

    pub fn align(&self, p: &mut P, justify: bool, content: bool) -> Option<Align> {
        let mut a = al(Al::Normal);
        let mut t = p.next()?.ident()?.to_ascii_lowercase();
        if t == "safe" || t == "unsafe" {
            a.safe = t == "safe";
            a.hard = !a.safe;
            t = p.next()?.ident()?.to_ascii_lowercase();
            if matches!(t.as_str(), "normal" | "auto" | "stretch" | "first" | "last" | "baseline" | "legacy" | "space-between" | "space-around" | "space-evenly") {
                return None;
            }
        }
        if t == "first" || t == "last" {
            let l = t == "last";
            if !p.eat("baseline") {
                return None;
            }
            a.k = if l { Al::LastBaseline } else { Al::Baseline };
            return Some(a);
        }
        a.k = match t.as_str() {
            "normal" => Al::Normal,
            "auto" if !content => Al::Auto,
            "stretch" => Al::Stretch,
            "start" => Al::Start,
            "end" => Al::End,
            "flex-start" | "flow-start" => Al::FlexStart,
            "flex-end" | "flow-end" => Al::FlexEnd,
            "self-start" if !content => Al::SelfStart,
            "self-end" if !content => Al::SelfEnd,
            "center" => Al::Center,
            "left" if justify => Al::Left,
            "right" if justify => Al::Right,
            "baseline" => Al::Baseline,
            "space-between" if content => Al::Between,
            "space-around" if content => Al::Around,
            "space-evenly" if content => Al::Evenly,
            "anchor-center" if !content => Al::AnchorCenter,
            "legacy" if justify => {
                a.legacy = true;
                match p.peek().and_then(|x| x.ident()) {
                    Some("left") => {
                        p.next();
                        Al::Left
                    }
                    Some("right") => {
                        p.next();
                        Al::Right
                    }
                    Some("center") => {
                        p.next();
                        Al::Center
                    }
                    _ => Al::Normal,
                }
            }
            _ => return None,
        };
        Some(a)
    }

    fn track_breadth(&self, st: &Style, t: &T) -> Option<Ts> {
        match t {
            T::Dim(v, u) if &**u == "fr" => {
                if *v < 0.0 { None } else { Some(Ts::Fr(*v)) }
            }
            T::Ident(i) => match &*i.to_ascii_lowercase() {
                "auto" => Some(Ts::Auto),
                "min-content" => Some(Ts::Min),
                "max-content" => Some(Ts::Max),
                _ => None,
            },
            _ => {
                let l = self.len_(st, t, true)?;
                if matches!(&l, LP::Px(v)|LP::Pct(v) if *v<0.0) { None } else { Some(Ts::Len(l)) }
            }
        }
    }
    fn track(&self, st: &Style, t: &T) -> Option<Track> {
        if let T::Func(n, a) = t {
            if &**n == "minmax" {
                let p = split_comma(a);
                if p.len() != 2 {
                    return None;
                }
                let min = self.track_breadth(st, p[0].first()?)?;
                if matches!(min, Ts::Fr(_)) {
                    return None;
                }
                return Some(Track { min, max: self.track_breadth(st, p[1].first()?)?, fit: None, grp: 0 });
            }
            if &**n == "fit-content" {
                return Some(Track { min: Ts::Auto, max: Ts::Max, fit: Some(self.len_(st, trim(a).first()?, true)?), grp: 0 });
            }
        }
        let b = self.track_breadth(st, t)?;
        Some(match b {
            Ts::Fr(_) => Track { min: Ts::Auto, max: b, fit: None, grp: 0 },
            _ => Track { min: b.clone(), max: b, fit: None, grp: 0 },
        })
    }
    fn track_list(&self, st: &Style, t: &[T], sub: bool) -> Option<Vec<Tl>> {
        let mut out = vec![];
        for x in no_ws(t) {
            match &x {
                T::Block('[', n) => out.push(Tl::Names(layer_idents(n))),
                T::Func(n, a) if &**n == "repeat" => {
                    let p = a.iter().position(|x| matches!(x, T::Comma))?;
                    let c = match trim(&a[..p]).first()? {
                        t if t.is("auto-fill") => 0,
                        t if t.is("auto-fit") => -1,
                        t => {
                            let c = self.int(st, t)?;
                            if c < 1 {
                                return None;
                            }
                            c
                        }
                    };
                    out.push(Tl::Repeat(c, self.track_list(st, &a[p + 1..], sub)?))
                }
                _ if sub => return None,
                _ => out.push(Tl::Track(self.track(st, &x)?)),
            }
        }
        Some(out)
    }
    fn template(&self, st: &Style, t: &[T]) -> Option<Template> {
        let t = trim(t);
        if t.len() == 1 && t[0].is("none") {
            return Some(Template::default());
        }
        if t.first()?.is("subgrid") {
            return Some(Template { list: self.track_list(st, &t[1..], true)?, subgrid: true, masonry: false });
        }
        if t.len() == 1 && t[0].is("masonry") {
            return Some(Template { masonry: true, ..Default::default() });
        }
        let l = self.track_list(st, t, false)?;
        if !l.iter().any(|x| !matches!(x, Tl::Names(_))) {
            return None;
        }
        Some(Template { list: l, subgrid: false, masonry: false })
    }
    fn grid_line(&self, st: &Style, t: &[T]) -> Option<GridLine> {
        let mut g = GridLine::AUTO;
        let mut any = false;
        for x in no_ws(t) {
            any = true;
            if x.is("span") {
                g.span = true
            } else if x.is("auto") {
                if g != GridLine::AUTO {
                    return None;
                }
                return if no_ws(t).len() == 1 { Some(g) } else { None };
            } else if let T::Ident(n) = &x {
                if g.name.is_some() {
                    return None;
                }
                g.name = Some(n.clone())
            } else {
                let n = self.int(st, &x)?;
                if n == 0 || g.n != 0 {
                    return None;
                }
                g.n = n.clamp(-10000, 10000)
            }
        }
        if !any || (g.span && g.n < 0) {
            return None;
        }
        if g.span && g.n == 0 {
            if g.name.is_none() {
                return None;
            }
            g.n = 1
        }
        Some(g)
    }
    fn areas(t: &[T]) -> Option<Vec<Vec<Rc<str>>>> {
        let mut r: Vec<Vec<Rc<str>>> = vec![];
        for x in no_ws(t) {
            let T::Str(s) = &x else { return None };
            let mut row: Vec<Rc<str>> = vec![];
            let mut cur = String::new();
            let mut it = s.chars().peekable();
            while let Some(c) = it.next() {
                if c == '.' {
                    while it.peek() == Some(&'.') {
                        it.next();
                    }
                    row.push("".into())
                } else if c.is_whitespace() {
                } else {
                    cur.push(c);
                    while let Some(&d) = it.peek() {
                        if d.is_whitespace() || d == '.' {
                            break;
                        }
                        cur.push(d);
                        it.next();
                    }
                    row.push(std::mem::take(&mut cur).into())
                }
            }
            if row.is_empty() || r.first().is_some_and(|f| f.len() != row.len()) {
                return None;
            }
            r.push(row)
        }
        // Each area must be a rectangle
        let mut seen: Vec<(Rc<str>, [usize; 4])> = vec![];
        for (y, row) in r.iter().enumerate() {
            for (x, n) in row.iter().enumerate() {
                if n.is_empty() {
                    continue;
                }
                match seen.iter_mut().find(|s| s.0 == *n) {
                    Some(s) => s.1 = [s.1[0].min(x), s.1[1].min(y), s.1[2].max(x), s.1[3].max(y)],
                    None => seen.push((n.clone(), [x, y, x, y])),
                }
            }
        }
        for (n, b) in &seen {
            for row in &r[b[1]..=b[3]] {
                if row[b[0]..=b[2]].iter().any(|z| z != n) {
                    return None;
                }
            }
        }
        if r.is_empty() { None } else { Some(r) }
    }

    pub fn transform_list(&self, st: &Style, t: &[T]) -> Option<Vec<Tf>> {
        let t = no_ws(t);
        if t.len() == 1 && t[0].is("none") {
            return Some(vec![]);
        }
        let mut out = vec![];
        for x in &t {
            if self.svg && matches!(x, T::Comma) {
                continue;
            }
            let T::Func(n, a) = x else { return None };
            let nw: Vec<T> = no_ws(a);
            let args: Vec<&T> = nw.iter().filter(|x| !matches!(x, T::Comma)).collect();
            let g = |i: usize| args.get(i).copied();
            let l = |i: usize| g(i).and_then(|t| self.len_(st, t, true));
            let f = |i: usize| g(i).and_then(|t| self.num_pct(st, t));
            let px = |i: usize| g(i).and_then(|t| self.px(st, t));
            let an = |i: usize| g(i).and_then(|t| self.angle(st, t));
            let c = args.len();
            let x = match (&**n, c) {
                ("translate", 1) => Tf::Translate(l(0)?, LP::ZERO, 0.0),
                ("translate", 2) => Tf::Translate(l(0)?, l(1)?, 0.0),
                ("translatex", 1) => Tf::Translate(l(0)?, LP::ZERO, 0.0),
                ("translatey", 1) => Tf::Translate(LP::ZERO, l(0)?, 0.0),
                ("translatez", 1) => Tf::Translate(LP::ZERO, LP::ZERO, px(0)?),
                ("translate3d", 3) => Tf::Translate(l(0)?, l(1)?, px(2)?),
                ("scale", 1) => Tf::Scale(f(0)?, f(0)?, 1.0),
                ("scale", 2) => Tf::Scale(f(0)?, f(1)?, 1.0),
                ("scalex", 1) => Tf::Scale(f(0)?, 1.0, 1.0),
                ("scaley", 1) => Tf::Scale(1.0, f(0)?, 1.0),
                ("scalez", 1) => Tf::Scale(1.0, 1.0, f(0)?),
                ("scale3d", 3) => Tf::Scale(f(0)?, f(1)?, f(2)?),
                ("rotate", 3) if self.svg => {
                    let (x, y) = (f(1)? * st.zoom, f(2)? * st.zoom);
                    out.push(Tf::Translate(LP::Px(x), LP::Px(y), 0.0));
                    out.push(Tf::Rotate(0.0, 0.0, 1.0, an(0)?));
                    Tf::Translate(LP::Px(-x), LP::Px(-y), 0.0)
                }
                ("rotate" | "rotatez", 1) => Tf::Rotate(0.0, 0.0, 1.0, an(0)?),
                ("rotatex", 1) => Tf::Rotate(1.0, 0.0, 0.0, an(0)?),
                ("rotatey", 1) => Tf::Rotate(0.0, 1.0, 0.0, an(0)?),
                ("rotate3d", 4) => Tf::Rotate(f(0)?, f(1)?, f(2)?, an(3)?),
                ("skew", 1) => Tf::Skew(an(0)?, 0.0),
                ("skew", 2) => Tf::Skew(an(0)?, an(1)?),
                ("skewx", 1) => Tf::Skew(an(0)?, 0.0),
                ("skewy", 1) => Tf::Skew(0.0, an(0)?),
                ("matrix", 6) => {
                    let v: Vec<f32> = (0..6).map(f).collect::<Option<_>>()?;
                    Tf::Matrix([v[0], v[1], 0.0, 0.0, v[2], v[3], 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, v[4] * st.zoom, v[5] * st.zoom, 0.0, 1.0])
                }
                ("matrix3d", 16) => {
                    let mut v: Vec<f32> = (0..16).map(f).collect::<Option<_>>()?;
                    v[12..15].iter_mut().for_each(|x| *x *= st.zoom);
                    [3, 7, 11].iter().for_each(|i| v[*i] /= st.zoom);
                    Tf::Matrix(v.try_into().ok()?)
                }
                ("perspective", 1) => {
                    if args[0].is("none") {
                        Tf::Perspective(None)
                    } else {
                        let v = px(0)?;
                        if v < 0.0 {
                            return None;
                        }
                        Tf::Perspective(Some(v))
                    }
                }
                _ => return None,
            };
            out.push(x)
        }
        Some(out)
    }
    fn filters(&self, st: &Style, t: &[T]) -> Option<Vec<Filter>> {
        let t = no_ws(t);
        if t.len() == 1 && t[0].is("none") {
            return Some(vec![]);
        }
        let mut out = vec![];
        for x in &t {
            if let T::Url(u) = x {
                out.push(Filter::Url(u.clone()));
                continue;
            }
            let T::Func(n, a) = x else { return None };
            let a = no_ws(a);
            let v = || -> Option<f32> {
                match a.first() {
                    None => Some(1.0),
                    Some(t) => self.num_pct(st, t).filter(|x| *x >= 0.0),
                }
            };
            out.push(match &**n {
                "blur" => Filter::Blur(match a.first() {
                    None => 0.0,
                    Some(t) => self.px(st, t).filter(|x| *x >= 0.0)?,
                }),
                "brightness" => Filter::Brightness(v()?),
                "contrast" => Filter::Contrast(v()?),
                "grayscale" => Filter::Grayscale(v()?.min(1.0)),
                "invert" => Filter::Invert(v()?.min(1.0)),
                "opacity" => Filter::Opacity(v()?.min(1.0)),
                "saturate" => Filter::Saturate(v()?),
                "sepia" => Filter::Sepia(v()?.min(1.0)),
                "hue-rotate" => Filter::Hue(match a.first() {
                    None => 0.0,
                    Some(t) => self.angle(st, t)?,
                }),
                "drop-shadow" => Filter::Drop(self.shadow(st, &a, true)?),
                _ => return None,
            })
        }
        Some(out)
    }
    fn radii(&self, st: &Style, t: &[T]) -> Option<[(LP, LP); 4]> {
        let k = t.iter().position(|x| matches!(x, T::Delim('/')));
        let (a, b) = match k {
            Some(k) => (&t[..k], Some(&t[k + 1..])),
            None => (t, None),
        };
        let four = |t: &[T]| -> Option<[LP; 4]> {
            let v: Vec<LP> = no_ws(t).iter().map(|x| self.len_(st, x, true).filter(|l| matches!(x, T::Func(..)) || !matches!(l, LP::Px(v)|LP::Pct(v) if *v<0.0)).map(|l| match l {
                LP::Px(v) | LP::Pct(v) if v < 0.0 => LP::Px(0.0),
                l => l,
            })).collect::<Option<_>>()?;
            Some(match v.len() {
                1 => [v[0].clone(), v[0].clone(), v[0].clone(), v[0].clone()],
                2 => [v[0].clone(), v[1].clone(), v[0].clone(), v[1].clone()],
                3 => [v[0].clone(), v[1].clone(), v[2].clone(), v[1].clone()],
                4 => v.try_into().ok()?,
                _ => return None,
            })
        };
        let x = four(a)?;
        let y = match b {
            Some(b) => four(b)?,
            None => x.clone(),
        };
        let mut i = 0;
        Some(x.map(|a| {
            i += 1;
            (a, y[i - 1].clone())
        }))
    }
    /// ray(angle size? contain? at place?)
    fn ray(&self, st: &Style, a: &[T]) -> Option<crate::motion::Ray> {
        use crate::motion::*;
        let mut p = P::new(a);
        let (mut angle, mut size, mut contain, mut at) = (None, None, false, None);
        while let Some(t) = p.peek() {
            if at.is_some() {
                return None;
            }
            if let Some(v) = self.angle(st, t).filter(|_| angle.is_none()) {
                angle = Some(v)
            } else if t.is("contain") && !contain {
                contain = true
            } else if t.is("at") {
                p.next();
                at = Some(self.position(st, &mut p)?);
                continue;
            } else {
                let k = match t.ident()? {
                    "closest-side" => Reach::ClosestSide,
                    "farthest-side" => Reach::FarthestSide,
                    "closest-corner" => Reach::ClosestCorner,
                    "farthest-corner" => Reach::FarthestCorner,
                    "sides" => Reach::Sides,
                    _ => return None,
                };
                if size.replace(k).is_some() {
                    return None;
                }
            }
            p.next();
        }
        Some(Ray { angle: angle?, size: size.unwrap_or(Reach::ClosestSide), contain, at })
    }
    pub fn shape(&self, st: &Style, t: &T) -> Option<Shape> {
        let T::Func(n, a) = t else { return None };
        match &**n {
            "inset" | "xywh" | "rect" => {
                let nw = no_ws(a);
                let k = nw.iter().position(|x| x.is("round")).unwrap_or(nw.len());
                let r = if k < nw.len() { self.radii(st, &nw[k + 1..])? } else { no_radii() };
                let auto = &**n == "rect";
                let v: Vec<LP> = nw[..k]
                    .iter()
                    .enumerate()
                    .map(|(i, x)| if auto && x.is("auto") { Some(LP::Pct(if i == 0 || i == 3 { 0.0 } else { 100.0 })) } else { self.len_(st, x, true) })
                    .collect::<Option<_>>()?;
                let full = LP::Pct(100.0);
                let neg = |l: &LP| full.add(&l.scale(-1.0));
                let ins = match (&**n, v.len()) {
                    ("inset", 1) => [v[0].clone(), v[0].clone(), v[0].clone(), v[0].clone()],
                    ("inset", 2) => [v[0].clone(), v[1].clone(), v[0].clone(), v[1].clone()],
                    ("inset", 3) => [v[0].clone(), v[1].clone(), v[2].clone(), v[1].clone()],
                    ("inset", 4) => v.try_into().ok()?,
                    ("xywh", 4) => [v[1].clone(), neg(&v[0].add(&v[2])), neg(&v[1].add(&v[3])), v[0].clone()],
                    ("rect", 4) => [v[0].clone(), neg(&v[1]), neg(&v[2]), v[3].clone()],
                    _ => return None,
                };
                Some(Shape::Inset(ins, r))
            }
            "circle" | "ellipse" => {
                let mut p = P::new(a);
                let mut r = vec![];
                while let Some(t) = p.peek() {
                    if t.is("at") {
                        break;
                    }
                    r.push(match t.ident() {
                        Some("closest-side") => Extent::ClosestSide,
                        Some("farthest-side") => Extent::FarthestSide,
                        Some("closest-corner") => Extent::ClosestCorner,
                        Some("farthest-corner") => Extent::FarthestCorner,
                        _ => Extent::Len(self.len_(st, t, true).filter(|l| !matches!(l, LP::Px(v)|LP::Pct(v) if *v<0.0))?),
                    });
                    p.next();
                }
                let at = if p.eat("at") { Some(self.position(st, &mut p)?) } else { None };
                if !p.end() {
                    return None;
                }
                if &**n == "circle" {
                    if r.len() > 1 {
                        return None;
                    }
                    Some(Shape::Circle(r.pop().unwrap_or(Extent::ClosestSide), at))
                } else {
                    let (x, y) = match r.len() {
                        0 => (Extent::ClosestSide, Extent::ClosestSide),
                        2 => (r[0].clone(), r[1].clone()),
                        _ => return None,
                    };
                    Some(Shape::Ellipse(x, y, at))
                }
            }
            "polygon" => {
                let mut p = split_comma(a);
                let mut even = false;
                let mut r = LP::ZERO;
                if let [T::Ident(i), l @ ..] = &no_ws(p.first()?)[..] {
                    let mut l = l;
                    even = i.eq_ignore_ascii_case("evenodd");
                    if let (true, [k, z @ ..]) = (even || i.eq_ignore_ascii_case("nonzero"), l) {
                        if !k.is("round") {
                            return None;
                        }
                        l = z
                    }
                    match l {
                        [] => {}
                        [x] => r = self.len_(st, x, false).filter(|l| !matches!(l, LP::Px(v) if *v < 0.0))?,
                        _ => return None,
                    }
                    p.remove(0);
                }
                let mut v = vec![];
                for q in p {
                    let q = no_ws(q);
                    if q.len() != 2 {
                        return None;
                    }
                    v.push((self.len_(st, &q[0], true)?, self.len_(st, &q[1], true)?))
                }
                Some(Shape::Polygon(even, v, r))
            }
            "path" => {
                let p = split_comma(a);
                let even = p.len() > 1 && p[0].first()?.is("evenodd");
                let T::Str(s) = p.last()?.first()? else { return None };
                Some(Shape::Path(even, s.clone(), st.zoom))
            }
            "shape" => {
                let parts = split_comma(a);
                let mut p = P::new(parts.first()?);
                let mut even = false;
                if p.eat("evenodd") {
                    even = true
                } else {
                    p.eat("nonzero");
                }
                let mut cmds: Vec<(char, Vec<LP>, bool)> = vec![];
                if !p.eat("from") {
                    return None;
                }
                let (x, y) = self.position(st, &mut p)?;
                cmds.push(('M', vec![x, y], false));
                for c in &parts[1..] {
                    let mut p = P::new(c);
                    let k = p.next()?.ident()?.to_ascii_lowercase();
                    if k == "close" {
                        cmds.push(('Z', vec![], false));
                        continue;
                    }
                    let rel = match p.next()?.ident()? {
                        "to" => false,
                        "by" => true,
                        _ => return None,
                    };
                    let pt = |p: &mut P| -> Option<(LP, LP)> {
                        p.try_(|p| self.position(st, p))
                    };
                    match k.as_str() {
                        "move" | "line" => {
                            let (x, y) = pt(&mut p)?;
                            cmds.push((if k == "move" { 'M' } else { 'L' }, vec![x, y], rel))
                        }
                        "hline" | "vline" => {
                            let t = p.next()?;
                            let l = match (rel, k.as_str(), t.ident()) {
                                (false, _, Some("center")) => LP::Pct(50.0),
                                (false, "hline", Some("left" | "x-start")) | (false, "vline", Some("top" | "y-start")) => LP::Pct(0.0),
                                (false, "hline", Some("right" | "x-end")) | (false, "vline", Some("bottom" | "y-end")) => LP::Pct(100.0),
                                _ => self.len_(st, t, true)?,
                            };
                            cmds.push((if k == "hline" { 'H' } else { 'V' }, vec![l], rel))
                        }
                        "curve" | "smooth" => {
                            let (x, y) = pt(&mut p)?;
                            let (mut v, mut o) = (vec![], vec![]);
                            if p.eat("with") {
                                loop {
                                    let (a, b) = pt(&mut p)?;
                                    v.extend([a, b]);
                                    o.push(LP::Px(if p.eat("from") {
                                        match p.next()?.ident()? {
                                            "start" => 1.0,
                                            "end" => 2.0,
                                            "origin" => 3.0,
                                            _ => return None,
                                        }
                                    } else {
                                        0.0
                                    }));
                                    if o.len() == 2 || !p.delim('/') {
                                        break;
                                    }
                                }
                            }
                            v.extend([x, y]);
                            let ch = match (k.as_str(), v.len()) {
                                ("curve", 4) => 'Q',
                                ("curve", 6) => 'C',
                                ("smooth", 2) => 'T',
                                ("smooth", 4) => 'S',
                                _ => return None,
                            };
                            v.extend(o);
                            cmds.push((ch, v, rel))
                        }
                        "arc" => {
                            let (x, y) = pt(&mut p)?;
                            if !p.eat("of") {
                                return None;
                            }
                            let rx = self.len_(st, p.next()?, true)?;
                            let ry = p.peek().and_then(|t| self.len_(st, t, true));
                            if ry.is_some() {
                                p.next();
                            }
                            let (mut large, mut sweep, mut rot) = (0.0, 0.0, 0.0);
                            while let Some(t) = p.next() {
                                match t.ident()? {
                                    "cw" => sweep = 1.0,
                                    "ccw" => sweep = 0.0,
                                    "large" => large = 1.0,
                                    "small" => large = 0.0,
                                    "rotate" => rot = self.angle(st, p.next()?)?,
                                    _ => return None,
                                }
                            }
                            let one = ry.is_none();
                            let ry = ry.unwrap_or(rx.clone());
                            let mut v = vec![rx, ry, LP::Px(rot), LP::Px(large), LP::Px(sweep), x, y];
                            if one {
                                v.push(LP::ZERO)
                            }
                            cmds.push(('A', v, rel))
                        }
                        _ => return None,
                    }
                }
                Some(Shape::Cmds(even, Rc::new(cmds)))
            }
            _ => None,
        }
    }
    fn svg_paint(&self, st: &Style, t: &[T]) -> Option<SvgPaint> {
        let t = no_ws(t);
        match t.as_slice() {
            [x] if x.is("none") => Some(SvgPaint::None),
            [x] if x.is("currentcolor") => Some(SvgPaint::Current),
            [x] if x.is("context-fill") => Some(SvgPaint::Context(true)),
            [x] if x.is("context-stroke") => Some(SvgPaint::Context(false)),
            [T::Url(u)] => Some(SvgPaint::Url(u.clone(), None)),
            [T::Url(u), x] => Some(SvgPaint::Url(u.clone(), if x.is("none") { None } else if x.is("currentcolor") { Some(Color { c: [f32::NAN; 3], a: f32::NAN, ..Color::BLACK }) } else { Some(self.color(st, x)?) })),
            [x] => Some(SvgPaint::Color(self.color(st, x)?)),
            _ => None,
        }
    }
    fn vals4<R: Clone>(t: &[T], f: impl Fn(&T) -> Option<R>) -> Option<[R; 4]> {
        let v: Vec<R> = no_ws(t).iter().map(f).collect::<Option<_>>()?;
        Some(match v.len() {
            1 => [v[0].clone(), v[0].clone(), v[0].clone(), v[0].clone()],
            2 => [v[0].clone(), v[1].clone(), v[0].clone(), v[1].clone()],
            3 => [v[0].clone(), v[1].clone(), v[2].clone(), v[1].clone()],
            4 => v.try_into().ok()?,
            _ => return None,
        })
    }
    fn border_w(&self, st: &Style, t: &T) -> Option<f32> {
        if let T::Ident(i) = t {
            return match &*i.to_ascii_lowercase() {
                "thin" => Some(1.0 * st.zoom),
                "medium" => Some(3.0 * st.zoom),
                "thick" => Some(5.0 * st.zoom),
                _ => None,
            };
        }
        if let T::Num(v, _) = t {
            if self.quirks && *v >= 0.0 {
                return Some(v.floor());
            }
        }
        let v = self.px(st, t)?;
        if v < 0.0 {
            return if matches!(t, T::Func(..)) { Some(0.0) } else { None };
        }
        // Width brought to the pixel: at least 1, otherwise rounded down
        Some(if v > 0.0 && v < 1.0 { 1.0 } else { v.floor() })
    }
    fn border_one(&self, st: &Style, t: &[T]) -> Option<Border> {
        let mut b = Border { w: 3.0 * st.zoom, s: BStyle::None, c: None };
        let (mut hw, mut hs, mut hc) = (false, false, false);
        for x in no_ws(t) {
            if let Some(w) = self.border_w(st, &x).filter(|_| !hw) {
                b.w = w;
                hw = true
            } else if let Some(s) = BStyle::parse(&x).filter(|_| !hs && !x.is("auto")) {
                b.s = s;
                hs = true
            } else if !hc {
                b.c = self.ocolor(st, &x)?;
                hc = true
            } else {
                return None;
            }
        }
        (hw || hs || hc).then_some(b)
    }
    /// Properties of the gap rules: column-rule-*, row-rule-*, rule-*.
    fn gap_rule(&self, st: &mut Style, name: &str, v: &[T]) -> Option<()> {
        use crate::gaps::Rep;
        fn list<X>(v: &[T], f: &dyn Fn(&[T]) -> Option<X>) -> Option<Rep<X>> {
            let mut r = Rep::default();
            let mut auto = false;
            for p in split_comma(v) {
                let p = trim(p);
                if let [T::Func(n, a)] = p {
                    if &**n == "repeat" {
                        let l = split_comma(a);
                        let k = trim(l.first()?);
                        let x = |_: usize| l[1..].iter().map(|x| f(trim(x))).collect::<Option<Vec<X>>>();
                        if l.len() < 2 {
                            return None;
                        }
                        if k.len() == 1 && k[0].is("auto") {
                            if auto {
                                return None;
                            }
                            auto = true;
                            r.auto = x(0)?
                        } else {
                            let T::Num(n, Some(_)) = k.first()? else { return None };
                            if *n < 1.0 {
                                return None;
                            }
                            for i in 0..(*n as usize).min(1000) {
                                let o = x(i)?;
                                if auto { r.post.extend(o) } else { r.pre.extend(o) }
                            }
                        }
                        continue;
                    }
                }
                let o = f(p)?;
                if auto { r.post.push(o) } else { r.pre.push(o) }
            }
            Some(r)
        }
        let (ax, rest) = if let Some(r) = name.strip_prefix("column-") { (0..1, r) } else if let Some(r) = name.strip_prefix("row-") { (1..2, r) } else { (0..2, name) };
        let one = |t: &[T]| if t.len() == 1 { Some(t[0].clone()) } else { None };
        let (mut w, mut s, mut c) = (None, None, None);
        match rest {
            "rule" => {
                let l = list(v, &|t| self.border_one(st, t))?;
                w = Some(l.map(|b| b.w));
                s = Some(l.map(|b| b.s));
                c = Some(l.map(|b| b.c))
            }
            "rule-width" => w = Some(list(v, &|t| self.border_w(st, &one(t)?))?),
            "rule-style" => s = Some(list(v, &|t| BStyle::parse(&one(t)?))?),
            "rule-color" => c = Some(list(v, &|t| self.ocolor(st, &one(t)?))?),
            _ => {}
        }
        fn first<X: Clone>(r: &Rep<X>) -> X {
            r.pre.first().or(r.auto.first()).unwrap().clone()
        }
        if w.is_some() || s.is_some() || c.is_some() {
            for k in ax {
                let o = &mut *st.own;
                let b = if k == 0 { &mut o.col_rule } else { &mut o.row_rule };
                let g = &mut Rc::make_mut(&mut o.gaps).ax[k];
                if let Some(w) = &w {
                    b.w = first(w);
                    g.w = w.clone()
                }
                if let Some(s) = &s {
                    b.s = first(s);
                    g.s = s.clone()
                }
                if let Some(c) = &c {
                    b.c = first(c);
                    g.c = c.clone()
                }
            }
            return Some(());
        }
        let nw = no_ws(v);
        let id = if nw.len() == 1 { nw[0].ident() } else { None };
        if rest == "rule-break" || rest == "rule-visibility-items" {
            let l: &[&str] = if rest == "rule-break" { &["normal", "none", "intersection"] } else { &["normal", "all", "around", "between"] };
            let x = l.iter().position(|x| Some(*x) == id)? as u8;
            for k in ax {
                let g = &mut Rc::make_mut(&mut st.gaps).ax[k];
                if rest == "rule-break" { g.brk = x } else { g.vis = x }
            }
            return Some(());
        }
        let r = rest.strip_prefix("rule-inset")?;
        let val = |t: &T| -> Option<Option<LP>> { if t.is("overlap-join") { Some(None) } else { self.len_(st, t, true).map(Some) } };
        let l: Vec<Option<LP>> = nw.iter().filter(|t| !matches!(t, T::Delim('/'))).map(val).collect::<Option<_>>()?;
        let a = l.first()?.clone();
        let b = l.get(1).cloned().unwrap_or(a.clone());
        for k in ax {
            let g = &mut Rc::make_mut(&mut st.gaps).ax[k].inset;
            match r {
                "" => {
                    let c = l.get(2).cloned().unwrap_or(a.clone());
                    let d = l.get(3).cloned().unwrap_or(if l.len() > 2 { c.clone() } else { b.clone() });
                    *g = [a.clone(), b.clone(), c, d]
                }
                "-cap" => {
                    g[0] = a.clone();
                    g[1] = b.clone()
                }
                "-junction" => {
                    g[2] = a.clone();
                    g[3] = b.clone()
                }
                "-start" => {
                    g[0] = a.clone();
                    g[2] = a.clone()
                }
                "-end" => {
                    g[1] = a.clone();
                    g[3] = a.clone()
                }
                "-cap-start" => g[0] = a.clone(),
                "-cap-end" => g[1] = a.clone(),
                "-junction-start" => g[2] = a.clone(),
                "-junction-end" => g[3] = a.clone(),
                _ => return None,
            }
        }
        Some(())
    }
    fn bg_repeat(t: &[T]) -> Option<((Rep, Rep), usize)> {
        let one = |x: &T| {
            Some(match x.ident()?.to_ascii_lowercase().as_str() {
                "repeat" => Rep::Repeat,
                "no-repeat" => Rep::No,
                "space" => Rep::Space,
                "round" => Rep::Round,
                _ => return None,
            })
        };
        let f = t.first()?;
        if f.is("repeat-x") {
            return Some(((Rep::Repeat, Rep::No), 1));
        }
        if f.is("repeat-y") {
            return Some(((Rep::No, Rep::Repeat), 1));
        }
        let a = one(f)?;
        match t.get(1).and_then(one) {
            Some(b) => Some(((a, b), 2)),
            None => Some(((a, a), 1)),
        }
    }
    fn bg_size(&self, st: &Style, t: &[T]) -> Option<(BgSize, usize)> {
        let f = t.first()?;
        if f.is("cover") {
            return Some((BgSize::Cover, 1));
        }
        if f.is("contain") {
            return Some((BgSize::Contain, 1));
        }
        let one = |x: &T| if x.is("auto") { Some(None) } else { self.len_(st, x, true).filter(|l| !matches!(l, LP::Px(v)|LP::Pct(v) if *v<0.0)).map(Some) };
        let a = one(f)?;
        match t.get(1).and_then(one) {
            Some(b) => Some((BgSize::Len(a, b), 2)),
            None => Some((BgSize::Len(a, None), 1)),
        }
    }
    /// background or mask shorthand.
    fn bg_short(&self, st: &Style, t: &[T], mask: bool) -> Option<(Vec<BgLayer>, Color)> {
        let parts = split_comma(t);
        let mut out = vec![];
        let mut col = Color::CLEAR;
        for (i, p) in parts.iter().enumerate() {
            let nw = no_ws(p);
            if nw.is_empty() {
                return None;
            }
            let mut l = if mask { BgLayer { origin: BoxRef::Border, ..Default::default() } } else { BgLayer::default() };
            let mut boxes = vec![];
            let mut k = 0;
            let (mut hi, mut hp, mut hr) = (false, false, false);
            let (mut ha, mut hc, mut hm, mut ho) = (false, false, false, false);
            while k < nw.len() {
                let x = &nw[k];
                if !hi {
                    if let Some(im) = self.image(st, x) {
                        l.image = im;
                        hi = true;
                        k += 1;
                        continue;
                    }
                }
                if !hr {
                    if let Some((r, n)) = Self::bg_repeat(&nw[k..]) {
                        l.repeat = r;
                        hr = true;
                        k += n;
                        continue;
                    }
                }
                if !hp {
                    let mut q = P { t: &nw, i: k };
                    let before = q.i;
                    if let Some(ps) = self.position(st, &mut q).filter(|_| q.i > before) {
                        l.pos = ps;
                        hp = true;
                        k = q.i;
                        if nw.get(k) == Some(&T::Delim('/')) {
                            let (s, n) = self.bg_size(st, &nw[k + 1..])?;
                            l.size = s;
                            k += 1 + n;
                        }
                        continue;
                    }
                }
                if !mask && !ha && (x.is("scroll") || x.is("local")) {
                    ha = true;
                    l.local = x.is("local");
                    k += 1;
                    continue;
                }
                if !mask && !ha && x.is("fixed") {
                    ha = true;
                    l.fixed = true;
                    k += 1;
                    continue;
                }
                if mask {
                    if let Some(c) = MaskComp::parse(x).filter(|_| !ho) {
                        ho = true;
                        l.comp = c;
                        k += 1;
                        continue;
                    }
                    if !hm && (x.is("alpha") || x.is("luminance") || x.is("match-source")) {
                        hm = true;
                        l.lum = if x.is("match-source") { None } else { Some(x.is("luminance")) };
                        k += 1;
                        continue;
                    }
                }
                if let Some(b) = BoxRef::parse(x) {
                    boxes.push(b);
                    k += 1;
                    continue;
                }
                if !mask && !hc && i + 1 == parts.len() {
                    hc = true;
                    col = self.color(st, x)?;
                    k += 1;
                    continue;
                }
                return None;
            }
            if boxes.contains(&BoxRef::BorderArea) && boxes.contains(&BoxRef::Text) {
                boxes.retain(|b| *b != BoxRef::BorderArea && *b != BoxRef::Text);
                boxes.push(BoxRef::BorderText)
            }
            match boxes.as_slice() {
                [] => {}
                [b] => {
                    if matches!(b, BoxRef::Text | BoxRef::BorderArea | BoxRef::BorderText | BoxRef::NoClip) {
                        l.clip = *b
                    } else {
                        l.origin = *b;
                        l.clip = *b
                    }
                }
                [a, b] => {
                    if *a == BoxRef::Text {
                        l.origin = *b;
                        l.clip = *a
                    } else {
                        l.origin = *a;
                        l.clip = *b
                    }
                }
                _ => return None,
            }
            out.push(l)
        }
        Some((out, col))
    }
}

pub fn no_radii() -> [(LP, LP); 4] {
    [(LP::ZERO, LP::ZERO), (LP::ZERO, LP::ZERO), (LP::ZERO, LP::ZERO), (LP::ZERO, LP::ZERO)]
}

fn layer_idents(t: &[T]) -> Vec<Rc<str>> {
    t.iter().filter_map(|x| if let T::Ident(i) = x { Some(i.clone()) } else { None }).collect()
}

fn join(a: Ty, b: Ty) -> Option<Ty> {
    match (a, b) {
        _ if a == b => Some(a),
        (Ty::Len, Ty::Pct) | (Ty::Pct, Ty::Len) => Some(Ty::Len),
        _ => None,
    }
}
fn fold(c: Calc) -> Calc {
    // Reduces the constant parts
    let lin = |c: &Calc| match c {
        Calc::Num(v) => Some((*v, 0.0, true)),
        Calc::Lp(a, b) => Some((*a, *b, false)),
        _ => None,
    };
    match &c {
        Calc::Sum(v) => {
            if let Some(l) = v.iter().map(lin).collect::<Option<Vec<_>>>() {
                let n = l.iter().all(|x| x.2);
                let (a, b) = l.iter().fold((0.0, 0.0), |s, x| (s.0 + x.0, s.1 + x.1));
                // Percentages that cancel out remain a percentage value
                let b = if b == 0.0 && l.iter().any(|x| x.1 != 0.0) { 1e-12 } else { b };
                return if n { Calc::Num(a) } else { Calc::Lp(a, b) };
            }
        }
        Calc::Prod(v) if v.len() == 2 => {
            let g = |x: &Calc| match x {
                Calc::Num(k) => Some(*k),
                Calc::Inv(i) => match &**i {
                    Calc::Num(k) => Some(1.0 / k),
                    _ => None,
                },
                _ => None,
            };
            if let (Some(k), Some((a, b, n))) = (g(&v[1]), lin(&v[0])) {
                let m = |x: f32| if x == 0.0 && !k.is_finite() { 0.0 } else { x * k };
                return if n { Calc::Num(a * k) } else { Calc::Lp(m(a), m(b)) };
            }
            if let (Some(k), Some((a, b, false))) = (g(&v[0]), lin(&v[1])) {
                let m = |x: f32| if x == 0.0 && !k.is_finite() { 0.0 } else { x * k };
                return Calc::Lp(m(a), m(b));
            }
            if let (Calc::Lp(a, b), Calc::Inv(i)) = (&v[0], &v[1]) {
                if let Calc::Lp(c, d) = **i {
                    if *b == 0.0 && d == 0.0 {
                        return Calc::Num(a / c);
                    }
                }
            }
        }
        Calc::Fn(n, v) => {
            let l: Option<Vec<_>> = v.iter().map(lin).collect();
            if let Some(l) = l {
                if l.iter().all(|x| x.1 == 0.0) {
                    let r = c.eval(0.0);
                    let num = l.iter().all(|x| x.2) || matches!(*n, "sign" | "atan2");
                    return if num { Calc::Num(r) } else { Calc::Lp(r, 0.0) };
                }
            }
        }
        _ => {}
    }
    c
}

/// Physical name of a logical property, according to the writing mode.
pub fn physical(n: &str, st: &Style) -> Option<String> {
    let v = st.wm.vertical();
    // Sides: 0 top, 1 right, 2 bottom, 3 left
    let bs = if !v { 0 } else if st.wm.flipped() { 1 } else { 3 };
    let ltr = (st.dir == Dir::Ltr) != (st.wm == Wm::Slr);
    let is = if !v { if ltr { 3 } else { 1 } } else if ltr { 0 } else { 2 };
    let side = |s: usize| ["top", "right", "bottom", "left"][s];
    let opp = |s: usize| (s + 2) % 4;
    let lg = |x: &str| match x {
        "block-start" => Some(bs),
        "block-end" => Some(opp(bs)),
        "inline-start" => Some(is),
        "inline-end" => Some(opp(is)),
        _ => None,
    };
    let (w, h) = ("width", "height");
    let ax = |inl: bool| if inl != v { w } else { h };
    match n {
        "inline-size" => return Some(ax(true).into()),
        "block-size" => return Some(ax(false).into()),
        "min-inline-size" | "max-inline-size" => return Some(format!("{}{}", &n[..4], ax(true))),
        "min-block-size" | "max-block-size" => return Some(format!("{}{}", &n[..4], ax(false))),
        "contain-intrinsic-inline-size" => return Some(format!("contain-intrinsic-{}", ax(true))),
        "contain-intrinsic-block-size" => return Some(format!("contain-intrinsic-{}", ax(false))),
        "overflow-inline" => return Some(if v { "overflow-y" } else { "overflow-x" }.into()),
        "overflow-block" => return Some(if v { "overflow-x" } else { "overflow-y" }.into()),
        _ => {}
    }
    for p in ["margin-", "padding-", "inset-", "scroll-margin-", "scroll-padding-"] {
        if let Some(r) = n.strip_prefix(p) {
            if let Some(s) = lg(r) {
                return Some(if p == "inset-" { side(s).into() } else { format!("{p}{}", side(s)) });
            }
        }
    }
    if let Some(r) = n.strip_prefix("-webkit-margin-") {
        let s = match r {
            "start" => is,
            "end" => opp(is),
            "before" => bs,
            "after" => opp(bs),
            _ => return None,
        };
        return Some(format!("margin-{}", side(s)));
    }
    if let Some(r) = n.strip_prefix("-webkit-padding-") {
        let s = match r {
            "start" => is,
            "end" => opp(is),
            "before" => bs,
            "after" => opp(bs),
            _ => return None,
        };
        return Some(format!("padding-{}", side(s)));
    }
    if let Some(r) = n.strip_prefix("border-") {
        for (b, i) in [("start", "start"), ("start", "end"), ("end", "start"), ("end", "end")] {
            if r.starts_with(b) && r == format!("{b}-{i}-radius") {
                let x = if b == "start" { bs } else { opp(bs) };
                let y = if i == "start" { is } else { opp(is) };
                let (tb, lr) = if x % 2 == 0 { (x, y) } else { (y, x) };
                return Some(format!("border-{}-{}-radius", side(tb), side(lr)));
            }
        }
        for l in ["block-start", "block-end", "inline-start", "inline-end"] {
            if let Some(x) = r.strip_prefix(l) {
                if x.is_empty() || x.starts_with('-') {
                    return Some(format!("border-{}{}", side(lg(l).unwrap()), x));
                }
            }
        }
    }
    None
}


fn try_order(s: &str) -> Option<u8> {
    Some(match s {
        "normal" => 0,
        "most-width" => 1,
        "most-height" => 2,
        "most-inline-size" => 3,
        "most-block-size" => 4,
        _ => return None,
    })
}
/// Each fallback: rule name, flips, or area (words joined by a space).
fn try_list(v: &[T]) -> Option<Vec<Vec<Rc<str>>>> {
    split_comma(v)
        .iter()
        .map(|p| {
            let w: Vec<Rc<str>> = no_ws(p).iter().map(|t| t.ident().map(|i| i.into())).collect::<Option<_>>()?;
            let side = |x: &str| {
                let x = x.strip_prefix("span-").unwrap_or(x);
                matches!(x, "left" | "right" | "top" | "bottom" | "center" | "all" | "none")
                    || ["", "x-", "y-", "inline-", "block-", "self-", "self-inline-", "self-block-", "x-self-", "y-self-"].iter().any(|k| x.strip_prefix(k).is_some_and(|e| e == "start" || e == "end"))
            };
            let named = w.iter().filter(|x| x.starts_with("--")).count();
            let flips = w.iter().filter(|x| x.starts_with("flip-")).count();
            if w.is_empty() || !(named <= 1 && named + flips == w.len() || w.len() <= 2 && w.iter().all(|x| side(x))) {
                return None;
            }
            if w.iter().all(|x| x.starts_with("--") || x.starts_with("flip-")) { Some(w) } else { Some(vec![w.join(" ").into()]) }
        })
        .collect()
}
fn has_anchor(t: &[T]) -> bool {
    t.iter().any(|x| match x {
        T::Func(n, a) => &**n == "anchor" || &**n == "anchor-size" || has_anchor(a),
        T::Block(_, a) => has_anchor(a),
        _ => false,
    })
}

pub fn shape_box(b: BoxRef) -> bool {
    !matches!(b, BoxRef::Text | BoxRef::BorderArea | BoxRef::BorderText | BoxRef::NoClip | BoxRef::HalfBorder)
}

/// What Chromium 159 does not recognise yet. Our code exists: KALKA_EXPERIMENTS=1 turns it on.
fn absent(name: &str, v: &[T]) -> bool {
    let has = |k: &str| v.iter().any(|t| t.is(k));
    match name {
        "hanging-punctuation" | "line-clamp" | "font-width" | "inset-area" => true,
        "display" => has("grid-lanes") || has("inline-grid-lanes"),
        "text-align" => has("match-parent"),
        "text-spacing-trim" => has("trim-both"),
        _ => name.starts_with("mask-border"),
    }
}
/// Keyword properties: does the value follow the rule? The others are checked when read.
fn sound(st: &Style, name: &str, v: &[T], cx: &Cx) -> bool {
    let name = name.strip_prefix("-webkit-").unwrap_or(name);
    let word = |l: &[&str]| matches!(no_ws(v).as_slice(), [t] if l.iter().any(|k| t.is(k)));
    // Each word only once, each in a different family
    let each = |t: &[T], l: &[&[&str]]| {
        let mut used = 0u32;
        !t.is_empty() && t.iter().all(|x| l.iter().position(|k| k.iter().any(|k| x.is(k))).is_some_and(|i| {
            let new = used >> i & 1 == 0;
            used |= 1 << i;
            new
        }))
    };
    let wide = |i: &str| ["inherit", "initial", "unset", "revert", "revert-layer", "default"].iter().any(|k| i.eq_ignore_ascii_case(k));
    // Name chosen by the author, reserved words excluded
    let named = |t: &T, no: &[&str]| t.ident().is_some_and(|i| !wide(i) && !no.iter().any(|k| i.eq_ignore_ascii_case(k)));
    let dashed = |t: &T| t.ident().is_some_and(|i| i.starts_with("--"));
    let list = |f: &dyn Fn(&[T]) -> bool| split_comma(v).iter().all(|p| f(&no_ws(p)));
    match name {
        "pointer-events" => word(&["auto", "none", "visiblepainted", "visiblefill", "visiblestroke", "visible", "painted", "fill", "stroke", "all", "bounding-box"]),
        "user-select" => word(&["auto", "none", "text", "all"]),
        "scroll-snap-type" => {
            let t = no_ws(v);
            word(&["none"]) || t.len() <= 2 && each(&t[..1.min(t.len())], &[&["x", "y", "block", "inline", "both"]]) && t.get(1).is_none_or(|x| x.is("mandatory") || x.is("proximity"))
        }
        "cursor" => {
            let l = split_comma(v);
            let (last, imgs) = l.split_last().unwrap();
            let k = "auto default none context-menu help pointer progress wait cell crosshair text vertical-text alias copy move no-drop not-allowed grab grabbing all-scroll col-resize row-resize n-resize e-resize s-resize w-resize ne-resize nw-resize se-resize sw-resize ew-resize ns-resize nesw-resize nwse-resize zoom-in zoom-out -webkit-grab -webkit-grabbing -webkit-zoom-in -webkit-zoom-out";
            matches!(no_ws(last).as_slice(), [T::Ident(i)] if k.split(' ').any(|k| i.eq_ignore_ascii_case(k)))
                && imgs.iter().all(|p| {
                    let p = no_ws(p);
                    !matches!(p[..], [] | [T::Ident(_), ..]) && matches!(p.len(), 1 | 3) && p[1..].iter().all(|x| cx.num(st, x).is_some())
                })
        }
        "caret-color" => word(&["auto"]) || matches!(no_ws(v).as_slice(), [t] if cx.color(st, t).is_some()),
        "scrollbar-color" => word(&["auto"]) || matches!(no_ws(v).as_slice(), [a, b] if cx.color(st, a).is_some() && cx.color(st, b).is_some()),
        "ruby-position" => word(&["over", "under", "before", "after"]),
        "interpolate-size" => word(&["numeric-only", "allow-keywords"]),
        "offset-rotate" => {
            let t = no_ws(v);
            let k = t.iter().filter(|x| x.is("auto") || x.is("reverse")).count();
            let a = t.iter().filter(|x| cx.angle(st, x).is_some() && !matches!(x, T::Num(..))).count();
            !t.is_empty() && k <= 1 && a <= 1 && k + a == t.len()
        }
        "transition" => {
            let n = split_comma(v).len();
            list(&|p| {
                let (mut times, mut ease, mut kind, mut prop) = (0, 0, 0, 0);
                for x in p {
                    if cx.time(st, x).is_some() {
                        times += 1
                    } else if timing(cx, st, x).is_some() {
                        ease += 1
                    } else if x.is("normal") || x.is("allow-discrete") {
                        kind += 1
                    } else if named(x, if n > 1 { &["none"] } else { &[] }) {
                        prop += 1
                    } else {
                        return false;
                    }
                }
                !p.is_empty() && times <= 2 && ease <= 1 && kind <= 1 && prop <= 1
            })
        }
        "text-emphasis-position" => {
            let t = no_ws(v);
            each(&t, &[&["over", "under"], &["left", "right"]]) && t.iter().any(|x| x.is("over") || x.is("under"))
        }
        "scrollbar-gutter" => {
            let t = no_ws(v);
            word(&["auto"]) || each(&t, &[&["stable"], &["both-edges"]]) && t.iter().any(|x| x.is("stable"))
        }
        "offset-path" => {
            let t = no_ws(v);
            let k = t.iter().filter(|x| BoxRef::parse(x).is_some()).count();
            let f = t.iter().filter(|x| matches!(x, T::Func(..) | T::Url(..))).count();
            word(&["none"]) || !t.is_empty() && k <= 1 && f <= 1 && k + f == t.len()
        }
        "color-scheme" => {
            let t = no_ws(v);
            let only = t.iter().filter(|x| x.is("only")).count();
            word(&["normal"]) || only <= 1 && t.len() > only && t.iter().all(|x| named(x, &["normal"])) && (only == 0 || t[0].is("only") || t[t.len() - 1].is("only"))
        }
        "will-change" => word(&["auto"]) || list(&|p| matches!(p, [t] if named(t, &["auto", "none", "all", "will-change"]))),
        "anchor-name" => word(&["none"]) || list(&|p| matches!(p, [t] if dashed(t))),
        "position-anchor" => word(&["normal", "none", "auto"]) || matches!(no_ws(v).as_slice(), [t] if dashed(t)),
        "mask-mode" => list(&|p| each(p, &[&["alpha", "luminance", "match-source"]]) && p.len() == 1),
        "container-name" | "container" => {
            let t = no_ws(v);
            let k = if name == "container" { t.iter().position(|x| matches!(x, T::Delim('/'))) } else { None };
            let t = &t[..k.unwrap_or(t.len())];
            matches!(t, [x] if x.is("none")) || !t.is_empty() && t.iter().all(|x| named(x, &["none", "and", "or", "not"]))
        }
        "animation-name" => list(&|p| matches!(p, [T::Str(_)]) || matches!(p, [t] if named(t, &[]))),
        "column-span" => word(&["none", "all"]),
        "column-fill" => word(&["auto", "balance"]),
        "field-sizing" => word(&["fixed", "content"]),
        "backface-visibility" => word(&["visible", "hidden"]),
        "resize" => word(&["none", "both", "horizontal", "vertical", "block", "inline", "auto"]),
        "empty-cells" => word(&["show", "hide"]),
        "table-layout" => word(&["auto", "fixed"]),
        "fill-rule" | "clip-rule" => word(&["nonzero", "evenodd"]),
        "box-orient" => word(&["horizontal", "vertical", "inline-axis", "block-axis"]),
        "mask-type" => word(&["luminance", "alpha"]),
        "text-combine-upright" => word(&["none", "all"]),
        "text-combine" => word(&["none", "horizontal"]),
        "transform-style" => word(&["flat", "preserve-3d"]),
        "box-decoration-break" => word(&["slice", "clone"]),
        "appearance" => word(&["none", "auto", "button", "checkbox", "radio", "searchfield", "textfield", "textarea", "menulist", "menulist-button", "listbox", "meter", "progress-bar", "push-button", "square-button", "slider-horizontal", "slider-vertical", "searchfield-cancel-button", "inner-spin-button", "base-select", "base"]),
        _ => true,
    }
}
/// Recognised, but without effect on a still image: nothing to copy for "inherit" and the others.
pub fn inert(name: &str) -> bool {
    matches!(name.strip_prefix("-webkit-").unwrap_or(name), "cursor" | "caret-color" | "interpolate-size" | "scrollbar-color" | "transition" | "user-select" | "pointer-events" | "scroll-behavior" | "touch-action" | "position-try-fallbacks" | "animation-duration" | "animation-timing-function" | "image-orientation" | "text-size-adjust" | "offset")
}
fn experiments() -> bool {
    static E: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *E.get_or_init(|| std::env::var_os("KALKA_EXPERIMENTS").is_some())
}

/// Applies a declaration. Returns false, without changing anything, if the value is not valid.
pub fn apply(st: &mut Style, name: &str, v: &[T], cx: &Cx) -> bool {
    if !experiments() && absent(name, v) || !sound(st, name, v, cx) {
        return false;
    }
    let phys = physical(name, st);
    let name = phys.as_deref().unwrap_or(name);
    apply2(st, name, trim(v), cx).is_some()
}

fn apply2(st: &mut Style, name: &str, v: &[T], cx: &Cx) -> Option<()> {
    let nw = no_ws(v);
    let one = if nw.len() == 1 { nw.first() } else { None };
    let id = one.and_then(|t| t.ident()).map(|s| s.to_ascii_lowercase());
    let ids = id.as_deref();
    let _s = &*st;
    macro_rules! set { ($($f:tt)+) => { { st.$($f)+; Some(()) } }; }
    macro_rules! kwf { ($k:ident) => { $k::parse(one?)? }; }
    let nonneg = |l: LP| -> Option<LP> {
        match (&l, one) {
            (LP::Px(v) | LP::Pct(v), t) if *v < 0.0 => {
                if matches!(t, Some(T::Func(..))) { Some(LP::ZERO) } else { None }
            }
            _ => Some(l),
        }
    };
    if has_anchor(v) {
        let l = Rc::make_mut(&mut st.anchored);
        l.retain(|x| &*x.0 != name);
        l.push((name.into(), Rc::new(v.to_vec())));
        return Some(());
    }
    if !st.anchored.is_empty() && st.anchored.iter().any(|x| &*x.0 == name || (name == "inset" && matches!(&*x.0, "left" | "right" | "top" | "bottom"))) {
        Rc::make_mut(&mut st.anchored).retain(|x| &*x.0 != name && !(name == "inset" && matches!(&*x.0, "left" | "right" | "top" | "bottom")))
    }
    let s = &*st;
    match name {
        "color" => {
            let c = if ids == Some("currentcolor") { cx.parent.color } else { cx.color(&Style { color: cx.parent.color, ..s.clone() }, one?)? };
            set!(color = c)
        }
        "font-size" => {
            let p = cx.parent.font_size;
            let pz = p;
            let base = Style { font_size: p, line_height: cx.parent.line_height.clone(), ..s.clone() };
            let z = s.zoom;
            let kw = |k: &str| ["xx-small", "x-small", "small", "medium", "large", "x-large", "xx-large", "xxx-large"].iter().position(|x| *x == k.trim_start_matches("-webkit-")).map(|p| p as u8 + 1).unwrap_or(0);
            let mut key = ids.map(kw).unwrap_or(0);
            let mut ab = false;
            if ids == Some("smaller") || ids == Some("larger") {
                key = 0;
                ab = cx.parent.fabs
            }
            let r = match ids {
                Some(k) => match k {
                    "xx-small" => 9.0 * z,
                    "x-small" => 10.0 * z,
                    "small" => 13.0 * z,
                    "medium" => 16.0 * z,
                    "large" => 18.0 * z,
                    "x-large" => 24.0 * z,
                    "xx-large" => 32.0 * z,
                    "xxx-large" | "-webkit-xxx-large" => 48.0 * z,
                    "smaller" => (pz as f64 / 1.2) as f32,
                    "larger" => (pz as f64 * 1.2) as f32,
                    "math" => {
                        key = 0;
                        ab = cx.parent.fabs;
                        pz * cx.script
                    }
                    _ => return None,
                },
                None => {
                    if let (T::Num(v, _), true) = (one?, cx.quirks) {
                        if *v < 0.0 {
                            return None;
                        }
                        ab = true;
                        *v
                    } else {
                        ab = cx.parent.fabs || !matches!(one?, T::Pct(..)) && !matches!(one?, T::Dim(_, u, ..) if matches!(&*u.to_ascii_lowercase(), "em" | "ex" | "ch" | "ic" | "cap" | "lh"));
                        nonneg(cx.len_(&base, one?, true)?)?.raw(p)
                    }
                }
            };
            st.fkw = key;
            st.fabs = ab;
            set!(font_size = r.min(10000.0))
        }
        "font-weight" => {
            let w = match ids {
                Some("normal") => 400.0,
                Some("bold") => 700.0,
                Some("bolder") => match cx.parent.weight {
                    w if w < 350.0 => 400.0,
                    w if w < 550.0 => 700.0,
                    w => w.max(900.0),
                },
                Some("lighter") => match cx.parent.weight {
                    w if w < 100.0 => w,
                    w if w < 550.0 => 100.0,
                    w if w < 750.0 => 400.0,
                    _ => 700.0,
                },
                Some(_) => return None,
                None => cx.num(s, one?).filter(|x| (1.0..=1000.0).contains(x))?,
            };
            set!(weight = w)
        }
        "font-style" => {
            let f = match nw.as_slice() {
                [t] if t.is("normal") => FontStyle::Normal,
                [t] if t.is("italic") => FontStyle::Italic,
                [t] if t.is("oblique") => FontStyle::Oblique(14.0),
                [t, a] if t.is("oblique") => FontStyle::Oblique(cx.angle(s, a)?),
                _ => return None,
            };
            set!(fstyle = f)
        }
        "font-stretch" | "font-width" => {
            let f = match ids {
                Some(k) => match k {
                    "ultra-condensed" => 50.0,
                    "extra-condensed" => 62.5,
                    "condensed" => 75.0,
                    "semi-condensed" => 87.5,
                    "normal" => 100.0,
                    "semi-expanded" => 112.5,
                    "expanded" => 125.0,
                    "extra-expanded" => 150.0,
                    "ultra-expanded" => 200.0,
                    _ => return None,
                },
                None => cx.num_pct(s, one?).filter(|x| *x >= 0.0)? * 100.0,
            };
            set!(stretch = f)
        }
        "font-family" => {
            let f = parse_family(v)?;
            set!(family = Rc::new(f))
        }
        "font" => {
            if let Some(k) = ids {
                if matches!(k, "caption" | "icon" | "menu" | "message-box" | "small-caption" | "status-bar" | "-webkit-small-control" | "-webkit-mini-control" | "-webkit-control") {
                    st.family = Rc::new(vec![Family::Generic("system-ui")]);
                    st.font_size = 13.3333333 * st.zoom;
                    st.weight = 400.0;
                    st.fstyle = FontStyle::Normal;
                    st.line_height = Lh::Normal;
                    return Some(());
                }
                return None;
            }
            // Looks for the size: the first token that is one
            let mut t = st.clone();
            for p in ["font-style", "font-weight", "font-stretch", "font-variant", "line-height", "font-size-adjust", "font-kerning", "font-feature-settings", "font-variation-settings", "font-optical-sizing"] {
                crate::copy::copy(&mut t, cx.init, p);
            }
            let mut p = P::new(v);
            loop {
                let x = p.peek()?;
                let one = std::slice::from_ref(x);
                if x.is("normal") {
                    p.next();
                } else if x.is("oblique") {
                    p.next();
                    t.fstyle = FontStyle::Oblique(14.0);
                    if let Some(a) = p.peek().filter(|t| matches!(t, T::Dim(..))).and_then(|a| cx.angle(s, a)) {
                        t.fstyle = FontStyle::Oblique(a);
                        p.next();
                    }
                } else if x.is("italic") {
                    t.fstyle = FontStyle::Italic;
                    p.next();
                } else if x.is("small-caps") {
                    t.caps = 1;
                    p.next();
                } else if apply2(&mut t, "font-weight", one, cx).is_some()
                    || (matches!(x, T::Ident(_)) && apply2(&mut t, "font-stretch", one, cx).is_some())
                {
                    p.next();
                } else {
                    break;
                }
            }
            apply2(&mut t, "font-size", std::slice::from_ref(p.next()?), cx)?;
            if p.delim('/') {
                apply2(&mut t, "line-height", std::slice::from_ref(p.next()?), cx)?;
            }
            apply2(&mut t, "font-family", &v[p.i..], cx)?;
            *st = t;
            Some(())
        }
        "line-height" => {
            let l = match one? {
                t if t.is("normal") => Lh::Normal,
                T::Num(v, _) => {
                    if *v < 0.0 {
                        return None;
                    }
                    Lh::Num(*v)
                }
                t => {
                    if let Some(n) = cx.num(s, t) {
                        Lh::Num(n.max(0.0))
                    } else {
                        let base = Style { line_height: cx.parent.line_height.clone(), ..s.clone() };
                        // lh: the line height of the parent
                        if let T::Dim(v, u) = t {
                            if &**u == "lh" {
                                return if *v < 0.0 { None } else { set!(line_height = Lh::Px(v * cx.lh(cx.parent))) };
                            }
                        }
                        Lh::Px(nonneg(cx.len_(&base, t, true)?)?.raw(s.font_size))
                    }
                }
            };
            set!(line_height = l)
        }
        "font-feature-settings" => {
            let mut l = vec![];
            if ids != Some("normal") {
                for p in split_comma(v) {
                    let p = no_ws(p);
                    let T::Str(t) = p.first()? else { return None };
                    let tag: [u8; 4] = t.as_bytes().try_into().ok()?;
                    let v = match p.get(1) {
                        None => 1,
                        Some(x) if x.is("on") => 1,
                        Some(x) if x.is("off") => 0,
                        Some(x) => cx.int(s, x).filter(|x| *x >= 0)? as u32,
                    };
                    l.push((tag, v))
                }
            }
            set!(features = Rc::new(l))
        }
        "font-variation-settings" => {
            let mut l = vec![];
            if ids != Some("normal") {
                for p in split_comma(v) {
                    let p = no_ws(p);
                    let T::Str(t) = p.first()? else { return None };
                    l.push((t.as_bytes().try_into().ok()?, cx.num(s, p.get(1)?)?))
                }
            }
            set!(variations = Rc::new(l))
        }
        "font-variant" | "font-variant-caps" | "font-variant-ligatures" | "font-variant-numeric" | "font-variant-east-asian" | "font-variant-position"
        | "font-variant-alternates" | "font-variant-emoji" => {
            let mut t = st.clone();
            crate::copy::copy(&mut t, cx.init, name);
            if ids == Some("none") {
                t.ligatures = Rc::new(["liga", "clig", "dlig", "hlig", "calt"].iter().map(|x| (x.as_bytes().try_into().unwrap(), 0)).collect());
                *st = t;
                return Some(());
            }
            if ids != Some("normal") {
                for x in &nw {
                    if let T::Func(f, a) = x {
                        let k: Rc<str> = f.to_ascii_lowercase().into();
                        let many = matches!(&*k, "styleset" | "character-variant");
                        if !many && !matches!(&*k, "stylistic" | "swash" | "ornaments" | "annotation") {
                            return None;
                        }
                        let l = split_comma(a).iter().map(|p| if let [T::Ident(n)] = trim(p) { Some((k.clone(), n.clone())) } else { None }).collect::<Option<Vec<_>>>()?;
                        if l.is_empty() || (l.len() > 1 && !many) {
                            return None;
                        }
                        Rc::make_mut(&mut t.alt_names).extend(l);
                        continue;
                    }
                    let k = x.ident()?.to_ascii_lowercase();
                    let push = |l: &mut Rc<Vec<([u8; 4], u32)>>, g: &[(&str, u32)]| {
                        for (n, v) in g {
                            Rc::make_mut(l).push((n.as_bytes().try_into().unwrap(), *v))
                        }
                    };
                    match k.as_str() {
                        "small-caps" => t.caps = 1,
                        "all-small-caps" => t.caps = 2,
                        "petite-caps" => t.caps = 3,
                        "all-petite-caps" => t.caps = 4,
                        "unicase" => t.caps = 5,
                        "titling-caps" => t.caps = 6,
                        "sub" => t.font_pos = 1,
                        "super" => t.font_pos = 2,
                        "text" => t.emoji_variant = 1,
                        "emoji" => t.emoji_variant = 2,
                        "unicode" => t.emoji_variant = 3,
                        "common-ligatures" => push(&mut t.ligatures, &[("liga", 1), ("clig", 1)]),
                        "no-common-ligatures" => push(&mut t.ligatures, &[("liga", 0), ("clig", 0)]),
                        "discretionary-ligatures" => push(&mut t.ligatures, &[("dlig", 1)]),
                        "no-discretionary-ligatures" => push(&mut t.ligatures, &[("dlig", 0)]),
                        "historical-ligatures" => push(&mut t.ligatures, &[("hlig", 1)]),
                        "no-historical-ligatures" => push(&mut t.ligatures, &[("hlig", 0)]),
                        "contextual" => push(&mut t.ligatures, &[("calt", 1)]),
                        "no-contextual" => push(&mut t.ligatures, &[("calt", 0)]),
                        "lining-nums" => push(&mut t.numeric, &[("lnum", 1)]),
                        "oldstyle-nums" => push(&mut t.numeric, &[("onum", 1)]),
                        "proportional-nums" => push(&mut t.numeric, &[("pnum", 1)]),
                        "tabular-nums" => push(&mut t.numeric, &[("tnum", 1)]),
                        "diagonal-fractions" => push(&mut t.numeric, &[("frac", 1)]),
                        "stacked-fractions" => push(&mut t.numeric, &[("afrc", 1)]),
                        "ordinal" => push(&mut t.numeric, &[("ordn", 1)]),
                        "slashed-zero" => push(&mut t.numeric, &[("zero", 1)]),
                        "historical-forms" => push(&mut t.alternates, &[("hist", 1)]),
                        "jis78" => push(&mut t.east_asian, &[("jp78", 1)]),
                        "jis83" => push(&mut t.east_asian, &[("jp83", 1)]),
                        "jis90" => push(&mut t.east_asian, &[("jp90", 1)]),
                        "jis04" => push(&mut t.east_asian, &[("jp04", 1)]),
                        "simplified" => push(&mut t.east_asian, &[("smpl", 1)]),
                        "traditional" => push(&mut t.east_asian, &[("trad", 1)]),
                        "full-width" => push(&mut t.east_asian, &[("fwid", 1)]),
                        "proportional-width" => push(&mut t.east_asian, &[("pwid", 1)]),
                        "ruby" => push(&mut t.east_asian, &[("ruby", 1)]),
                        _ => return None,
                    }
                }
            }
            *st = t;
            Some(())
        }
        "font-kerning" => set!(kerning = ids? != "none"),
        "font-optical-sizing" => set!(optical = ids? != "none"),
        "font-synthesis-weight" => set!(synth_weight = ids? != "none"),
        "font-synthesis-style" => set!(synth_style = ids? != "none"),
        "text-rendering" => set!(geometric = ids? == "geometricprecision"),
        "font-synthesis-small-caps" => set!(synth_caps = ids? != "none"),
        "font-synthesis" => {
            st.synth_weight = nw.iter().any(|x| x.is("weight"));
            st.synth_style = nw.iter().any(|x| x.is("style"));
            st.synth_caps = nw.iter().any(|x| x.is("small-caps"));
            Some(())
        }
        "font-size-adjust" => {
            if ids == Some("none") {
                return set!(size_adjust = None);
            }
            let (k, t) = match nw.as_slice() {
                [t] => (0, t),
                [m, t] => (
                    match m.ident()? {
                        "ex-height" => 0,
                        "cap-height" => 1,
                        "ch-width" => 2,
                        "ic-width" => 3,
                        "ic-height" => 4,
                        _ => return None,
                    },
                    t,
                ),
                _ => return None,
            };
            let v = if t.is("from-font") { -1.0 } else { cx.num(s, t).filter(|x| *x >= 0.0)? };
            set!(size_adjust = Some((k, v)))
        }
        "font-language-override" => {
            let v: Rc<str> = match one? {
                T::Str(s) if s.len() <= 4 && s.is_ascii() => s.clone(),
                t if t.is("normal") => "".into(),
                _ => return None,
            };
            set!(lang_ov = v)
        }
        "font-palette" => set!(palette = match one? {
            t @ T::Func(f, a) if &**f == "palette-mix" => {
                let p = split_comma(a);
                if p.len() != 3 || crate::color::interp(&no_ws(p[0])).is_none() {
                    return None;
                }
                to_text(std::slice::from_ref(t)).into()
            }
            t => t.ident()?.into(),
        }),
        "letter-spacing" => {
            let l = if ids == Some("normal") { LP::ZERO } else { cx.len_(s, one?, true)? };
            set!(letter = l)
        }
        "word-spacing" => {
            let l = if ids == Some("normal") { LP::ZERO } else { cx.len_(s, one?, true)? };
            set!(word = l)
        }
        "white-space" => {
            let (w, n) = match ids {
                Some("normal") => (WsCollapse::Collapse, false),
                Some("nowrap") => (WsCollapse::Collapse, true),
                Some("pre") => (WsCollapse::Preserve, true),
                Some("pre-wrap") => (WsCollapse::Preserve, false),
                Some("pre-line") => (WsCollapse::PreserveBreaks, false),
                Some("break-spaces") => (WsCollapse::BreakSpaces, false),
                _ => {
                    let (mut w, mut n) = (WsCollapse::Collapse, false);
                    for x in &nw {
                        if x.is("nowrap") {
                            n = true
                        } else if x.is("wrap") {
                        } else {
                            w = WsCollapse::parse(x)?
                        }
                    }
                    (w, n)
                }
            };
            st.ws = w;
            st.nowrap = n;
            Some(())
        }
        "white-space-collapse" => set!(ws = kwf!(WsCollapse)),
        "text-wrap-mode" => set!(nowrap = match ids? {
            "wrap" => false,
            "nowrap" => true,
            _ => return None,
        }),
        "text-wrap-style" => set!(wrap_style = kwf!(WrapStyle)),
        "text-wrap" => {
            let (mut n, mut w) = (false, WrapStyle::Auto);
            for x in &nw {
                if x.is("nowrap") {
                    n = true
                } else if !x.is("wrap") {
                    w = WrapStyle::parse(x)?
                }
            }
            st.nowrap = n;
            st.wrap_style = w;
            Some(())
        }
        "word-break" => set!(word_break = kwf!(WordBreak)),
        "overflow-wrap" | "word-wrap" => set!(ov_wrap = kwf!(OvWrap)),
        "line-break" | "-webkit-line-break" => set!(line_break = if ids == Some("after-white-space") { LineBreak::Auto } else { kwf!(LineBreak) }),
        "hyphens" | "-webkit-hyphens" => set!(hyphens = kwf!(Hyphens)),
        "hyphenate-limit-chars" => {
            let mut l = [0u16; 3];
            if nw.is_empty() || nw.len() > 3 {
                return None;
            }
            for (i, t) in nw.iter().enumerate() {
                l[i] = match t {
                    t if t.is("auto") => 0,
                    T::Num(v, _) if *v >= 1.0 && v.fract() == 0.0 => *v as u16,
                    _ => return None,
                }
            }
            if nw.len() == 2 {
                l[2] = l[1]
            }
            for (x, d) in l.iter_mut().zip([5, 2, 2]) {
                if *x == 0 {
                    *x = d
                }
            }
            set!(hyph_lim = l)
        }
        "hyphenate-character" | "-webkit-hyphenate-character" => set!(hyphen_char = match one? {
            T::Str(x) => Some(x.clone()),
            t if t.is("auto") => None,
            _ => return None,
        }),
        "tab-size" | "-moz-tab-size" => {
            let t = match one? {
                T::Num(v, _) => Ok(*v),
                t => match cx.num(s, t) {
                    Some(n) => Ok(n),
                    None => Err(cx.px(s, t)?),
                },
            };
            if matches!(t, Ok(v)|Err(v) if v<0.0) {
                return None;
            }
            set!(tab_size = t)
        }
        "text-align" => {
            let mut a = kwf!(TAlign);
            if a == TAlign::Auto {
                return None;
            }
            if a == TAlign::ICenter {
                a = if cx.parent.talign == TAlign::Start { TAlign::Center } else { cx.parent.talign }
            }
            if a == TAlign::MatchParent && std::ptr::eq(cx.parent, cx.init) {
                a = TAlign::Start
            }
            if a == TAlign::MatchParent {
                a = match cx.parent.talign {
                    TAlign::Start => if cx.parent.rtl() { TAlign::Right } else { TAlign::Left },
                    TAlign::End => if cx.parent.rtl() { TAlign::Left } else { TAlign::Right },
                    x => x,
                }
            }
            set!(talign = a)
        }
        "text-align-last" => set!(talign_last = kwf!(TAlign)),
        "text-justify" => set!(tjustify = kwf!(TJustify)),
        "text-indent" => {
            let mut r = (LP::ZERO, false, false);
            let mut any = false;
            for x in &nw {
                if x.is("hanging") {
                    r.1 = true
                } else if x.is("each-line") {
                    r.2 = true
                } else {
                    r.0 = cx.len_(s, x, true)?;
                    any = true
                }
            }
            if !any {
                return None;
            }
            set!(indent = r)
        }
        "text-transform" => {
            let mut r = (0, false, false);
            for x in &nw {
                match x.ident()?.to_ascii_lowercase().as_str() {
                    "none" => {}
                    "capitalize" => r.0 = 1,
                    "uppercase" => r.0 = 2,
                    "lowercase" => r.0 = 3,
                    "math-auto" => r.0 = 4,
                    // Chromium accepts this word without changing anything in the text
                    "full-width" => {}
                    "full-size-kana" => r.2 = true,
                    _ => return None,
                }
            }
            set!(ttransform = r)
        }
        "direction" => set!(dir = kwf!(Dir)),
        "writing-mode" | "-webkit-writing-mode" => set!(wm = kwf!(Wm)),
        "text-orientation" | "-webkit-text-orientation" => set!(orient = kwf!(TextOrient)),
        "text-combine-upright" | "-webkit-text-combine" => set!(combine = matches!(ids?, "all" | "horizontal")),
        "visibility" => set!(vis = kwf!(Vis)),
        "list-style-type" => set!(lst = list_type(one?)?),
        "list-style-position" => set!(lst_in = match ids? {
            "inside" => true,
            "outside" => false,
            _ => return None,
        }),
        "list-style-image" => set!(lst_img = cx.image(s, one?)?),
        "list-style" => {
            let (mut ty, mut pos, mut im, mut none) = (None, None, None, 0);
            for x in &nw {
                if x.is("none") {
                    none += 1
                } else if x.is("inside") || x.is("outside") {
                    pos = Some(x.is("inside"))
                } else if let Some(i) = cx.image(s, x).filter(|_| im.is_none()) {
                    im = Some(i)
                } else if ty.is_none() {
                    ty = Some(list_type(x)?)
                } else {
                    return None;
                }
            }
            // Each "none" stands for a place still free
            if none > 2 - ty.is_some() as i32 - im.is_some() as i32 {
                return None;
            }
            if none > 0 && ty.is_none() {
                ty = Some(ListStyle::None)
            }
            st.lst = ty.unwrap_or(ListStyle::Name("disc".into()));
            st.lst_in = pos.unwrap_or(false);
            st.lst_img = im.unwrap_or(Img::None);
            Some(())
        }
        "quotes" => {
            if ids == Some("none") {
                return set!(quotes = Some(Rc::new(vec![])));
            }
            if ids == Some("auto") {
                return set!(quotes = None);
            }
            if nw.len() % 2 == 1 || nw.is_empty() {
                return None;
            }
            let mut l = vec![];
            for c in nw.chunks(2) {
                let (T::Str(a), T::Str(b)) = (&c[0], &c[1]) else { return None };
                l.push((a.clone(), b.clone()))
            }
            set!(quotes = Some(Rc::new(l)))
        }
        "border-collapse" => set!(bcollapse = kwf!(BorderCollapse)),
        "border-spacing" => {
            let v: Vec<f32> = nw.iter().map(|t| cx.px(s, t).filter(|x| *x >= 0.0)).collect::<Option<_>>()?;
            set!(bspacing = match v.as_slice() {
                [a] => (*a, *a),
                [a, b] => (*a, *b),
                _ => return None,
            })
        }
        "caption-side" => set!(caption_bottom = match ids? {
            "top" | "block-start" => false,
            "bottom" | "block-end" => true,
            _ => return None,
        }),
        "empty-cells" => set!(empty_hide = ids? == "hide"),
        "text-shadow" => {
            if ids == Some("none") {
                return set!(tshadow = Rc::default());
            }
            let l: Vec<Shadow> = split_comma(v).iter().map(|x| cx.shadow(s, x, true)).collect::<Option<_>>()?;
            set!(tshadow = Rc::new(l))
        }
        "-webkit-text-fill-color" => set!(fill_color = cx.ocolor(s, one?)?),
        "-webkit-text-stroke-width" => set!(text_stroke.0 = cx.border_w(s, one?).map(|_| match one { Some(T::Ident(i)) => match &**i {"thin"=>1.0,"medium"=>3.0,_=>5.0}, Some(t) => cx.px(s, t).unwrap_or(0.0), None => 0.0 })?),
        "-webkit-text-stroke-color" => set!(text_stroke.1 = cx.ocolor(s, one?)?),
        "-webkit-text-stroke" => {
            let mut r = (0.0, None);
            for x in &nw {
                if let Some(p) = cx.px(s, x) {
                    if p < 0.0 {
                        return None;
                    }
                    r.0 = p
                } else if let Some(w) = cx.border_w(s, x) {
                    r.0 = w
                } else {
                    r.1 = cx.ocolor(s, x)?
                }
            }
            set!(text_stroke = r)
        }
        "text-emphasis" | "-webkit-text-emphasis" | "text-emphasis-style" | "-webkit-text-emphasis-style" => {
            let mut e = Emphasis { mark: None, color: if name.ends_with("style") { s.emphasis.as_ref().and_then(|e| e.color) } else { None }, under: false };
            let (mut open, mut sh) = (false, None);
            let mut any = false;
            for x in &nw {
                match x {
                    T::Str(m) => e.mark = Some(m.chars().next().map(String::from).unwrap_or_default().into()),
                    T::Ident(i) => match &*i.to_ascii_lowercase() {
                        "none" => {}
                        "filled" => any = true,
                        "open" => {
                            open = true;
                            any = true
                        }
                        k @ ("dot" | "circle" | "double-circle" | "triangle" | "sesame") => sh = Some(k.to_string()),
                        _ if name.ends_with("style") => return None,
                        _ => e.color = cx.ocolor(s, x)?,
                    },
                    _ if name.ends_with("style") => return None,
                    _ => e.color = cx.ocolor(s, x)?,
                }
            }
            if any || sh.is_some() {
                let k = sh.unwrap_or(if s.wm.vertical() { "sesame".into() } else { "circle".into() });
                e.mark = Some(
                    match (k.as_str(), open) {
                        ("dot", false) => "•",
                        ("dot", true) => "◦",
                        ("circle", false) => "●",
                        ("circle", true) => "○",
                        ("double-circle", false) => "◉",
                        ("double-circle", true) => "◎",
                        ("triangle", false) => "▲",
                        ("triangle", true) => "△",
                        (_, false) => "﹅",
                        (_, true) => "﹆",
                    }
                    .into(),
                );
            }
            set!(emphasis = Some(Rc::new(e)))
        }
        "text-emphasis-color" | "-webkit-text-emphasis-color" => {
            let c = cx.ocolor(s, one?)?;
            let mut e = s.emphasis.as_deref().cloned().unwrap_or(Emphasis { mark: None, color: None, under: false });
            e.color = c;
            set!(emphasis = Some(Rc::new(e)))
        }
        "text-emphasis-position" | "-webkit-text-emphasis-position" => {
            let v = s.wm.vertical();
            let u = nw.iter().any(|x| if v { x.is("left") } else { x.is("under") });
            set!(emph_under = u)
        }
        "text-underline-position" => {
            let mut b = 0;
            for x in &nw {
                b |= match x.ident()? {
                    "auto" => 0,
                    "under" => 1,
                    "left" => 2,
                    "right" => 4,
                    "from-font" => 8,
                    _ => return None,
                }
            }
            set!(under_pos = b)
        }
        "text-underline-offset" => set!(under_off = if ids == Some("auto") { None } else { Some(cx.len_(s, one?, true)?) }),
        "text-decoration-skip-ink" => set!(skip_ink = match ids? {
            "none" => 0,
            "all" => 2,
            _ => 1,
        }),
        "image-rendering" => set!(img_render = kwf!(ImgRender)),
        "color-scheme" => {
            let d = nw.iter().any(|x| x.is("dark"));
            let l = nw.iter().any(|x| x.is("light"));
            set!(dark = if ids == Some("normal") { cx.init.dark } else { d && (!l || cx.night) })
        }
        "accent-color" => set!(accent = if ids == Some("auto") { None } else { Some(cx.color(s, one?)?) }),
        "orphans" => set!(orphans = cx.int(s, one?).filter(|x| *x > 0)?),
        "widows" => set!(widows = cx.int(s, one?).filter(|x| *x > 0)?),
        "hanging-punctuation" => set!(hanging = nw.iter().any(|x| x.is("first")) as u8),
        "ruby-position" | "-webkit-ruby-position" => set!(ruby_under = nw.iter().any(|x| x.is("under") || x.is("after"))),
        "ruby-overhang" => set!(ruby_over = match ids? {
            "auto" => 0,
            "none" => 1,
            "spaces" => 2,
            _ => return None,
        }),
        "ruby-align" => set!(ruby_align = match ids? {
            "space-around" => 0,
            "start" => 1,
            "center" => 2,
            "space-between" => 3,
            _ => return None,
        }),
        "text-box-edge" => set!(text_box_edge = box_edge(&nw)?),
        "margin-trim" => {
            let mut v = [false; 4];
            for x in &nw {
                if x.is("block") {
                    (v[0], v[2]) = (true, true)
                } else if x.is("inline") {
                    (v[1], v[3]) = (true, true)
                } else if x.is("block-start") {
                    v[0] = true
                } else if x.is("inline-end") {
                    v[1] = true
                } else if x.is("block-end") {
                    v[2] = true
                } else if x.is("inline-start") {
                    v[3] = true
                } else if !x.is("none") {
                    return None;
                }
            }
            set!(mtrim = v)
        }
        "text-box-trim" => set!(box_trim = match ids? {
            "none" => (false, false),
            "trim-start" => (true, false),
            "trim-end" => (false, true),
            "trim-both" => (true, true),
            _ => return None,
        }),
        "text-box" => {
            if ids == Some("normal") {
                st.box_trim = (false, false);
                st.text_box_edge = (0, 0);
                return Some(());
            }
            let mut tr = (true, true);
            let mut rest = vec![];
            for x in &nw {
                match x.ident()? {
                    "none" => tr = (false, false),
                    "trim-start" => tr = (true, false),
                    "trim-end" => tr = (false, true),
                    "trim-both" => {}
                    _ => rest.push(x.clone()),
                }
            }
            let e = if rest.is_empty() { (0, 0) } else { box_edge(&rest)? };
            st.box_trim = tr;
            st.text_box_edge = e;
            Some(())
        }
        "math-style" => set!(math_style = match ids? { "normal" => true, "compact" => false, _ => return None }),
        "math-shift" => set!(math_shift = match ids? { "normal" => true, "compact" => false, _ => return None }),
        "math-depth" => {
            let up = cx.parent.math_depth;
            let v = match one? {
                T::Num(v, _) if v.fract() == 0.0 => *v,
                T::Ident(_) if ids == Some("auto-add") => (up + !cx.parent.math_style as i32) as f32,
                T::Func(n, a) if n.eq_ignore_ascii_case("add") => match trim(a) {
                    [T::Num(v, _)] if v.fract() == 0.0 => up as f32 + v,
                    _ => return None,
                },
                _ => return None,
            };
            set!(math_depth = v.clamp(-32768.0, 32767.0) as i32)
        }
        "text-fit" => {
            // none | [grow | shrink] [consistent | per-line | per-line-all]? <percentage>?
            let mut v = (0u8, 0u8, 0f32);
            let mut w = nw.iter().peekable();
            let word = |t: Option<&&T>| if let Some(T::Ident(i)) = t { Some(i.to_ascii_lowercase()) } else { None };
            v.0 = match &*word(w.next().as_ref())? {
                "none" => 0,
                "grow" => 1,
                "shrink" => 2,
                _ => return None,
            };
            if v.0 > 0 {
                if let Some(m) = word(w.peek()).and_then(|m| ["consistent", "per-line", "per-line-all"].iter().position(|x| *x == m)) {
                    v.1 = m as u8;
                    w.next();
                }
                if let Some(T::Pct(p)) = w.peek() {
                    if *p < 0.0 {
                        return None;
                    }
                    v.2 = p / 100.0;
                    w.next();
                }
            }
            if w.next().is_some() {
                return None;
            }
            set!(text_fit = v)
        }
        "text-autospace" => set!(autospace = ids != Some("no-autospace")),
        "text-spacing-trim" => set!(spacing_trim = match ids? {
            "normal" => 0,
            "space-all" => 1,
            "space-first" => 2,
            "trim-start" => 3,
            _ => return None,
        }),
        "pointer-events" => Some(()),
        "zoom" => {
            let z = match ids {
                Some("normal" | "reset") => 1.0,
                _ => cx.num_pct(s, one?).filter(|x| *x >= 0.0)?,
            };
            let z = if z == 0.0 { 1.0 } else { z };
            st.zoom = cx.parent.zoom * z;
            Some(())
        }

        // ---------------------------------------------------- box
        "display" => {
            let d = match nw.as_slice() {
                [t] if t.is("flow") => Disp::Block,
                [t] => Disp::parse(t)?,
                l => {
                    let h = |k: &str| l.iter().any(|x| x.is(k));
                    let inl = h("inline");
                    if !l.iter().all(|x| ["inline", "block", "flow", "flow-root", "list-item", "flex", "grid", "table", "ruby", "math", "grid-lanes"].iter().any(|k| x.is(k))) {
                        return None;
                    }
                    if h("list-item") {
                        if inl && h("flow-root") { Disp::InlineRootListItem } else if inl { Disp::InlineListItem } else if h("flow-root") { Disp::RootListItem } else { Disp::ListItem }
                    } else if h("flex") {
                        if inl { Disp::InlineFlex } else { Disp::Flex }
                    } else if h("grid") {
                        if inl { Disp::InlineGrid } else { Disp::Grid }
                    } else if h("table") {
                        if inl { Disp::InlineTable } else { Disp::Table }
                    } else if h("ruby") {
                        if h("block") { Disp::BlockRuby } else { Disp::Ruby }
                    } else if h("math") {
                        if h("block") { Disp::BlockMath } else { Disp::Math }
                    } else if h("flow-root") {
                        if inl { Disp::InlineBlock } else { Disp::FlowRoot }
                    } else if inl {
                        Disp::Inline
                    } else {
                        Disp::Block
                    }
                }
            };
            set!(display = d)
        }
        "position" => set!(pos = kwf!(Pos)),
        "float" => set!(float = kwf!(FloatK)),
        "clear" => set!(clear = kwf!(ClearK)),
        "overflow-x" => set!(ovx = kwf!(Overflow)),
        "overflow-y" => set!(ovy = kwf!(Overflow)),
        "overflow" => {
            let a = Overflow::parse(nw.first()?)?;
            let b = match nw.get(1) {
                Some(t) => Overflow::parse(t)?,
                None => a,
            };
            if nw.len() > 2 {
                return None;
            }
            st.ovx = a;
            st.ovy = b;
            Some(())
        }
        "scroll-snap-type" => {
            let axis = match nw.first()?.ident()?.to_ascii_lowercase().as_str() {
                "none" => 0,
                "x" => 1,
                "y" => 2,
                "both" => 3,
                "block" => 4,
                "inline" => 8,
                _ => return None,
            };
            let must = match nw.get(1) {
                None => 0,
                Some(t) if axis != 0 && t.is("mandatory") => 16,
                Some(t) if axis != 0 && t.is("proximity") => 0,
                _ => return None,
            };
            if nw.len() > 2 {
                return None;
            }
            set!(snap.kind = axis | must)
        }
        "scroll-snap-align" => {
            let k = |t: &T| ["none", "start", "end", "center"].iter().position(|k| t.is(k)).map(|i| i as u8);
            if nw.len() > 2 {
                return None;
            }
            let a = k(nw.first()?)?;
            let b = nw.get(1).map_or(Some(a), |t| k(t))?;
            set!(snap.align = [a, b])
        }
        "scroll-margin-top" | "scroll-margin-right" | "scroll-margin-bottom" | "scroll-margin-left" => {
            let x = cx.px(s, one?)?;
            set!(snap.margin[side(&name[14..])] = x)
        }
        "scroll-margin" => {
            let r = Cx::vals4(v, |t| cx.px(s, t))?;
            set!(snap.margin = r)
        }
        "scroll-padding-top" | "scroll-padding-right" | "scroll-padding-bottom" | "scroll-padding-left" => {
            let x = match cx.size(s, one?, false)? {
                Size::Auto => None,
                Size::Len(l) => Some(l),
                _ => return None,
            };
            set!(snap.pad[side(&name[15..])] = x)
        }
        "scroll-padding" => {
            let r = Cx::vals4(v, |t| match cx.size(s, t, false) {
                Some(Size::Auto) => Some(None),
                Some(Size::Len(l)) => Some(Some(l)),
                _ => None,
            })?;
            set!(snap.pad = r)
        }
        "overflow-clip-margin" => {
            let (mut b, mut m) = (None, None);
            for t in nw.iter() {
                let k = match t {
                    T::Ident(i) => Some(match i.to_ascii_lowercase().as_str() {
                        "content-box" => BoxRef::Content,
                        "padding-box" => BoxRef::Padding,
                        "border-box" => BoxRef::Border,
                        _ => return None,
                    }),
                    _ => None,
                };
                match k {
                    Some(k) if b.is_none() => b = Some(k),
                    None if m.is_none() => m = Some(cx.px(s, t)?),
                    _ => return None,
                }
            }
            set!(ov_clip_margin = (b.unwrap_or(BoxRef::Padding), m.unwrap_or(0.0)))
        }
        "top" | "right" | "bottom" | "left" => {
            let z = cx.size(s, one?, true)?;
            if !matches!(z, Size::Auto | Size::Len(_)) {
                return None;
            }
            set!(inset[side(name)] = z)
        }
        "margin-top" | "margin-right" | "margin-bottom" | "margin-left" => {
            let z = cx.size(s, one?, true)?;
            if !matches!(z, Size::Auto | Size::Len(_)) {
                return None;
            }
            let i = side(&name[7..]);
            let q = matches!(one, Some(T::Dim(_, u, ..)) if &**u == "__qem");
            st.quirky[i] = q;
            set!(margin[i] = z)
        }
        "inset" | "margin" => {
            let r = Cx::vals4(v, |t| cx.size(s, t, true).filter(|z| matches!(z, Size::Auto | Size::Len(_))))?;
            if name == "inset" { set!(inset = r) } else { st.quirky = [false; 4]; set!(margin = r) }
        }
        "padding-top" | "padding-right" | "padding-bottom" | "padding-left" => {
            let z = cx.size(s, one?, false)?;
            let Size::Len(l) = z else { return None };
            set!(padding[side(&name[8..])] = l)
        }
        "padding" => {
            let r = Cx::vals4(v, |t| match cx.size(s, t, false) {
                Some(Size::Len(l)) => Some(l),
                _ => None,
            })?;
            set!(padding = r)
        }
        "margin-inline" | "margin-block" | "padding-inline" | "padding-block" | "scroll-margin-inline" | "scroll-margin-block" | "scroll-padding-inline" | "scroll-padding-block" | "inset-inline" | "inset-block" | "border-inline-width" | "border-block-width"
        | "border-inline-style" | "border-block-style" | "border-inline-color" | "border-block-color" => {
            if nw.len() > 2 {
                return None;
            }
            let (a, b) = (nw.first()?, nw.get(1).or(nw.first())?);
            let mut t = st.clone();
            let (p, q) = if let Some(k) = name.strip_prefix("border-") {
                let (ax, r) = k.split_once('-')?;
                (format!("border-{ax}-start-{r}"), format!("border-{ax}-end-{r}"))
            } else {
                (format!("{name}-start"), format!("{name}-end"))
            };
            if !apply(&mut t, &p, std::slice::from_ref(a), cx) || !apply(&mut t, &q, std::slice::from_ref(b), cx) {
                return None;
            }
            *st = t;
            Some(())
        }
        "border-inline" | "border-block" => {
            let mut t = st.clone();
            for e in ["start", "end"] {
                if !apply(&mut t, &format!("{name}-{e}"), v, cx) {
                    return None;
                }
            }
            *st = t;
            Some(())
        }
        "border" => {
            let b = cx.border_one(s, v)?;
            st.border = [b.clone(), b.clone(), b.clone(), b];
            st.bimage = Rc::default();
            Some(())
        }
        "border-top" | "border-right" | "border-bottom" | "border-left" => set!(border[side(&name[7..])] = cx.border_one(s, v)?),
        "border-width" => {
            let r = Cx::vals4(v, |t| cx.border_w(s, t))?;
            for i in 0..4 {
                st.border[i].w = r[i]
            }
            Some(())
        }
        "border-style" => {
            let r = Cx::vals4(v, BStyle::parse)?;
            for i in 0..4 {
                st.border[i].s = r[i]
            }
            Some(())
        }
        "border-color" => {
            let r = Cx::vals4(v, |t| cx.ocolor(s, t))?;
            for i in 0..4 {
                st.border[i].c = r[i]
            }
            Some(())
        }
        "border-top-width" | "border-right-width" | "border-bottom-width" | "border-left-width" => {
            set!(border[side(name[7..].strip_suffix("-width")?)].w = cx.border_w(s, one?)?)
        }
        "border-top-style" | "border-right-style" | "border-bottom-style" | "border-left-style" => {
            set!(border[side(name[7..].strip_suffix("-style")?)].s = kwf!(BStyle))
        }
        "border-top-color" | "border-right-color" | "border-bottom-color" | "border-left-color" => {
            set!(border[side(name[7..].strip_suffix("-color")?)].c = cx.ocolor(s, one?)?)
        }
        "border-radius" | "-webkit-border-radius" => set!(radius = cx.radii(s, v)?),
        "border-top-left-radius" | "border-top-right-radius" | "border-bottom-right-radius" | "border-bottom-left-radius" => {
            let i = ["top-left", "top-right", "bottom-right", "bottom-left"].iter().position(|x| name[7..].starts_with(x))?;
            let l: Vec<LP> = nw.iter().map(|t| cx.len_(s, t, true).filter(|l| !matches!(l, LP::Px(v)|LP::Pct(v) if *v<0.0))).collect::<Option<_>>()?;
            set!(radius[i] = match l.as_slice() {
                [a] => (a.clone(), a.clone()),
                [a, b] => (a.clone(), b.clone()),
                _ => return None,
            })
        }
        "corner-shape" | "corner-top-left-shape" | "corner-top-right-shape" | "corner-bottom-right-shape" | "corner-bottom-left-shape" => {
            let f = |t: &T| match t {
                T::Ident(i) => Some(match &**i {
                    "round" => 2.0,
                    "squircle" => 4.0,
                    "square" => f32::INFINITY,
                    "bevel" => 1.0,
                    "scoop" => 0.5,
                    "notch" => 0.0,
                    _ => return None,
                }),
                T::Func(n, a) if &**n == "superellipse" => {
                    let a = trim(a).first()?;
                    if a.is("infinity") {
                        return Some(f32::INFINITY);
                    }
                    if a.is("-infinity") {
                        return Some(0.0);
                    }
                    Some(2f32.powf_(cx.num(s, a)?))
                }
                _ => None,
            };
            if name == "corner-shape" {
                set!(corner = Cx::vals4(v, f)?)
            } else {
                let i = ["top-left", "top-right", "bottom-right", "bottom-left"].iter().position(|x| name[7..].starts_with(x))?;
                set!(corner[i] = f(one?)?)
            }
        }
        "border-image" | "-webkit-border-image" | "mask-border" | "-webkit-mask-box-image" | "border-image-source" | "border-image-slice" | "border-image-width" | "border-image-outset"
        | "border-image-repeat" => {
            let mask = name.contains("mask");
            let mut b = if name.ends_with("image") || mask { BorderImage::default() } else { (*s.bimage).clone() };
            if mask {
                b.slice = [LP::Px(0.0), LP::Px(0.0), LP::Px(0.0), LP::Px(0.0)];
                b.width = [None, None, None, None]
            }
            let slice = |t: &T| match t {
                T::Num(v, _) if *v >= 0.0 => Some(LP::Px(*v)),
                T::Pct(v) if *v >= 0.0 => Some(LP::Pct(*v)),
                T::Func(..) => cx.num(s, t).map(LP::Px).or_else(|| cx.len_(s, t, true)),
                _ => None,
            };
            let width = |t: &T| match t {
                T::Num(v, _) if *v >= 0.0 => Some(Some(Err(*v))),
                _ if t.is("auto") => Some(None),
                _ => cx.len_(s, t, true).map(|l| Some(Ok(l))),
            };
            let outset = |t: &T| match t {
                T::Num(v, _) if *v >= 0.0 => Some(Err(*v)),
                _ => cx.len_(s, t, false).map(Ok),
            };
            let do_slice = |b: &mut BorderImage, t: &[T]| {
                let l: Vec<T> = t.iter().filter(|x| !x.is("fill")).cloned().collect();
                b.fill = l.len() != t.len();
                b.slice = Cx::vals4(&l, slice)?;
                Some(())
            };
            let rep = |b: &mut BorderImage, t: &[T]| {
                let f = |x: &T| {
                    Some(match x.ident()? {
                        "stretch" => (Rep::No, true),
                        "repeat" => (Rep::Repeat, false),
                        "round" => (Rep::Round, false),
                        "space" => (Rep::Space, false),
                        _ => return None,
                    })
                };
                let x = f(t.first()?)?;
                let y = match t.get(1) {
                    Some(t) => f(t)?,
                    None => x,
                };
                b.repeat = (x.0, y.0, x.1, y.1);
                Some(())
            };
            match name {
                "border-image-source" => b.src = cx.image(s, one?)?,
                "border-image-slice" => do_slice(&mut b, &nw)?,
                "border-image-width" => b.width = Cx::vals4(v, width)?,
                "border-image-outset" => b.outset = Cx::vals4(v, outset)?,
                "border-image-repeat" => rep(&mut b, &nw)?,
                _ => {
                    let mut k = 0;
                    while k < nw.len() {
                        let x = &nw[k];
                        if let Some(i) = cx.image(s, x) {
                            b.src = i;
                            k += 1
                        } else if x.is("fill") || slice(x).is_some() {
                            let e = (k..nw.len()).find(|&j| !(nw[j].is("fill") || slice(&nw[j]).is_some())).unwrap_or(nw.len());
                            do_slice(&mut b, &nw[k..e])?;
                            k = e;
                            if nw.get(k) == Some(&T::Delim('/')) {
                                k += 1;
                                let e = (k..nw.len()).find(|&j| width(&nw[j]).is_none()).unwrap_or(nw.len());
                                if e > k {
                                    b.width = Cx::vals4(&nw[k..e], width)?
                                }
                                k = e;
                                if nw.get(k) == Some(&T::Delim('/')) {
                                    k += 1;
                                    let e = (k..nw.len()).find(|&j| outset(&nw[j]).is_none()).unwrap_or(nw.len());
                                    b.outset = Cx::vals4(&nw[k..e], outset)?;
                                    k = e
                                }
                            }
                        } else if x.is("alpha") || x.is("luminance") {
                            k += 1
                        } else {
                            let e = if nw.get(k + 1).is_some_and(|t| matches!(t.ident(), Some("stretch" | "repeat" | "round" | "space"))) { k + 2 } else { k + 1 };
                            rep(&mut b, &nw[k..e])?;
                            k = e
                        }
                    }
                }
            }
            if mask { set!(mask_border = Rc::new(b)) } else { set!(bimage = Rc::new(b)) }
        }
        "width" | "height" | "min-width" | "min-height" | "max-width" | "max-height" => {
            let z = cx.size(s, one?, false)?;
            if matches!(z, Size::Content) || (z == Size::None) != (ids == Some("none") && name.starts_with("max")) || (z == Size::Auto && name.starts_with("max")) {
                return None;
            }
            match name {
                "width" => st.width = z,
                "height" => st.height = z,
                "min-width" => st.min_w = z,
                "min-height" => st.min_h = z,
                "max-width" => st.max_w = z,
                _ => st.max_h = z,
            }
            Some(())
        }
        "box-sizing" | "-webkit-box-sizing" => set!(border_box = match ids? {
            "border-box" => true,
            "content-box" => false,
            _ => return None,
        }),
        "aspect-ratio" => {
            let auto = nw.iter().any(|x| x.is("auto"));
            let l: Vec<&T> = nw.iter().filter(|x| !x.is("auto")).collect();
            let r = match l.as_slice() {
                [] => None,
                [a] => Some((cx.num(s, a)?, 1.0)),
                [a, T::Delim('/'), b] => Some((cx.num(s, a)?, cx.num(s, b)?)),
                _ => return None,
            };
            if r.is_some_and(|r| r.0 < 0.0 || r.1 < 0.0) {
                return None;
            }
            let ratio = r.filter(|r| r.0 > 0.0 && r.1 > 0.0).map(|r| r.0 / r.1);
            set!(aspect = if auto && l.is_empty() { None } else if ratio.is_none() { None } else { Some((auto, ratio)) })
        }
        "flex-direction" | "-webkit-flex-direction" => set!(fdir = kwf!(FlexDir)),
        "flex-wrap" | "-webkit-flex-wrap" => set!(fwrap = FlexWrap::words(&nw.iter().map(|x| x.ident().unwrap_or("")).collect::<Vec<_>>())?),
        "flex-line-count" => set!(flines = cx.int(s, one?).filter(|n| *n > 0)? as u32),
        "flex-flow" | "-webkit-flex-flow" => {
            let (mut d, mut w) = (FlexDir::Row, vec![]);
            for x in &nw {
                if let Some(k) = FlexDir::parse(x) {
                    d = k
                } else {
                    w.push(x.ident()?)
                }
            }
            let w = if w.is_empty() { FlexWrap::No } else { FlexWrap::words(&w)? };
            st.fdir = d;
            st.fwrap = w;
            Some(())
        }
        "flex-grow" | "-webkit-flex-grow" => set!(grow = cx.num(s, one?).filter(|x| *x >= 0.0)?),
        "flex-shrink" | "-webkit-flex-shrink" => set!(shrink = cx.num(s, one?).filter(|x| *x >= 0.0)?),
        "flex-basis" | "-webkit-flex-basis" => set!(basis = cx.size(s, one?, false).filter(|z| *z != Size::None)?),
        "flex" | "-webkit-flex" => {
            if ids == Some("none") {
                st.grow = 0.0;
                st.shrink = 0.0;
                st.basis = Size::Auto;
                return Some(());
            }
            let (mut g, mut sh, mut b) = (None, None, None);
            for x in &nw {
                if let Some(n) = cx.num(s, x).filter(|_| !(g.is_some() && sh.is_some())) {
                    if n < 0.0 {
                        return None;
                    }
                    if g.is_none() { g = Some(n) } else { sh = Some(n) }
                } else if b.is_none() {
                    b = Some(cx.size(s, x, false)?)
                } else {
                    return None;
                }
            }
            st.grow = g.unwrap_or(1.0);
            st.shrink = sh.unwrap_or(1.0);
            st.basis = b.unwrap_or(Size::Len(LP::Pct(0.0)));
            Some(())
        }
        "order" => set!(order = cx.int(s, one?)?),
        "justify-content" | "align-content" | "justify-items" | "align-items" | "justify-self" | "align-self" | "-webkit-justify-content" | "-webkit-align-items"
        | "-webkit-align-self" | "-webkit-align-content" => {
            let n = name.trim_start_matches("-webkit-");
            let mut p = P::new(v);
            let mut a = cx.align(&mut p, n.starts_with("justify"), n.ends_with("content"))?;
            if !p.end() {
                // "legacy" can follow
                if p.eat("legacy") {
                    a.legacy = true
                } else {
                    return None;
                }
            }
            if a.k == Al::Auto && !n.ends_with("self") {
                return None;
            }
            if n == "justify-content" && (a.legacy || matches!(a.k, Al::Baseline | Al::LastBaseline)) {
                return None;
            }
            match n {
                "justify-content" => st.jc = a,
                "align-content" => st.ac = a,
                "justify-items" => st.ji = a,
                "align-items" => st.ai = a,
                "justify-self" => st.js = a,
                _ => st.as_ = a,
            }
            Some(())
        }
        "place-content" | "place-items" | "place-self" => {
            let ct = name == "place-content";
            let mut p = P::new(v);
            let a = cx.align(&mut p, false, ct)?;
            let b = if p.end() {
                if ct && matches!(a.k, Al::Baseline | Al::LastBaseline) { al(Al::Start) } else { a }
            } else {
                cx.align(&mut p, true, ct)?
            };
            if !p.end() {
                return None;
            }
            match name {
                "place-content" => {
                    st.ac = a;
                    st.jc = b
                }
                "place-items" => {
                    st.ai = a;
                    st.ji = b
                }
                _ => {
                    st.as_ = a;
                    st.js = b
                }
            }
            Some(())
        }
        "row-gap" | "column-gap" | "grid-row-gap" | "grid-column-gap" | "gap" | "grid-gap" | "-webkit-column-gap" => {
            let f = |t: &T| if t.is("normal") { Some(None) } else { cx.len_(s, t, true).filter(|l| !matches!(l, LP::Px(v)|LP::Pct(v) if *v<0.0)).map(Some) };
            if name.ends_with("row-gap") {
                set!(gap.0 = f(one?)?)
            } else if name.ends_with("column-gap") {
                set!(gap.1 = f(one?)?)
            } else {
                let a = f(nw.first()?)?;
                let b = match nw.get(1) {
                    Some(t) => f(t)?,
                    None => a.clone(),
                };
                set!(gap = (a, b))
            }
        }
        "grid-template-columns" => set!(tcols = Rc::new(cx.template(s, v)?)),
        "grid-template-rows" => set!(trows = Rc::new(cx.template(s, v)?)),
        "grid-auto-columns" => set!(acols = Rc::new(nw.iter().map(|t| cx.track(s, t)).collect::<Option<_>>()?)),
        "grid-auto-rows" => set!(arows = Rc::new(nw.iter().map(|t| cx.track(s, t)).collect::<Option<_>>()?)),
        "grid-template-areas" => set!(areas = Rc::new(if ids == Some("none") { vec![] } else { Cx::areas(v)? })),
        "grid-auto-flow" => {
            let (mut c, mut d) = (false, false);
            for x in &nw {
                match x.ident()? {
                    "row" | "normal" => {}
                    "column" => c = true,
                    "dense" => d = true,
                    _ => return None,
                }
            }
            st.gflow_col = c;
            st.gdense = d;
            Some(())
        }
        "grid-template" | "grid" => {
            let mut t = st.clone();
            crate::copy::copy(&mut t, cx.init, name);
            if ids != Some("none") {
                let slash = v.iter().position(|x| matches!(x, T::Delim('/')));
                let auto = |p: &[T]| p.iter().any(|x| x.is("auto-flow"));
                if v.iter().any(|x| matches!(x, T::Str(_))) {
                    let (l, c) = match slash {
                        Some(k) => (&v[..k], Some(&v[k + 1..])),
                        None => (v, None),
                    };
                    let mut areas = vec![];
                    let mut rows: Vec<Tl> = vec![];
                    let l = no_ws(l);
                    let mut k = 0;
                    while k < l.len() {
                        match &l[k] {
                            T::Block('[', n) => rows.push(Tl::Names(layer_idents(n))),
                            T::Str(_) => {
                                areas.push(l[k].clone());
                                match l.get(k + 1).and_then(|t| cx.track(s, t)) {
                                    Some(tr) => {
                                        rows.push(Tl::Track(tr));
                                        k += 1
                                    }
                                    None => rows.push(Tl::Track(Track { min: Ts::Auto, max: Ts::Auto, fit: None, grp: 0 })),
                                }
                            }
                            _ => return None,
                        }
                        k += 1
                    }
                    t.areas = Rc::new(Cx::areas(&areas)?);
                    t.trows = Rc::new(Template { list: rows, ..std::default::Default::default() });
                    if let Some(c) = c {
                        t.tcols = Rc::new(cx.template(s, c)?)
                    }
                } else {
                    let k = slash?;
                    let (a, b) = (trim(&v[..k]), trim(&v[k + 1..]));
                    if name == "grid" && (auto(a) || auto(b)) {
                        let col = auto(b);
                        let (flow, tpl) = if col { (b, a) } else { (a, b) };
                        t.gflow_col = col;
                        t.gdense = flow.iter().any(|x| x.is("dense"));
                        let r: Vec<T> = no_ws(flow).into_iter().filter(|x| !x.is("auto-flow") && !x.is("dense")).collect();
                        let tr: Vec<Track> = r.iter().map(|x| cx.track(s, x)).collect::<Option<_>>()?;
                        let tp = Rc::new(cx.template(s, tpl)?);
                        if col {
                            t.acols = Rc::new(tr);
                            t.trows = tp
                        } else {
                            t.arows = Rc::new(tr);
                            t.tcols = tp
                        }
                    } else {
                        t.trows = Rc::new(cx.template(s, a)?);
                        t.tcols = Rc::new(cx.template(s, b)?)
                    }
                }
            }
            *st = t;
            Some(())
        }
        "grid-row-start" => set!(gline[0] = cx.grid_line(s, v)?),
        "grid-column-start" => set!(gline[1] = cx.grid_line(s, v)?),
        "grid-row-end" => set!(gline[2] = cx.grid_line(s, v)?),
        "grid-column-end" => set!(gline[3] = cx.grid_line(s, v)?),
        "grid-row" | "grid-column" | "grid-area" => {
            let p: Vec<GridLine> = v.split(|x| matches!(x, T::Delim('/'))).map(|x| cx.grid_line(s, x)).collect::<Option<_>>()?;
            let dup = |g: &GridLine| if g.name.is_some() && g.n == 0 && !g.span { g.clone() } else { GridLine::AUTO };
            if name == "grid-area" {
                if p.len() > 4 {
                    return None;
                }
                let a = p[0].clone();
                let b = p.get(1).cloned().unwrap_or(dup(&a));
                let c = p.get(2).cloned().unwrap_or(dup(&a));
                let d = p.get(3).cloned().unwrap_or(dup(&b));
                st.gline = [a, b, c, d];
            } else {
                if p.len() > 2 {
                    return None;
                }
                let i = (name == "grid-column") as usize;
                let e = p.get(1).cloned().unwrap_or(dup(&p[0]));
                st.gline[i] = p[0].clone();
                st.gline[i + 2] = e;
            }
            Some(())
        }
        "z-index" => set!(z = if ids == Some("auto") { ZIndex::Auto } else { ZIndex::N(cx.int(s, one?)?) }),
        "opacity" => set!(opacity = cx.num_pct(s, one?)?.clamp(0.0, 1.0)),
        "transform" | "-webkit-transform" => set!(transform = Rc::new(cx.transform_list(s, v)?)),
        "translate" => {
            if ids == Some("none") {
                return set!(translate = None);
            }
            let l = |i: usize| nw.get(i).map(|t| cx.len_(s, t, true));
            let r = (l(0)??, l(1).unwrap_or(Some(LP::ZERO))?, match nw.get(2) {
                Some(t) => cx.px(s, t)?,
                None => 0.0,
            });
            set!(translate = Some(r))
        }
        "rotate" => {
            if ids == Some("none") {
                return set!(rotate = None);
            }
            let r = match nw.as_slice() {
                [a] => (0.0, 0.0, 1.0, cx.angle(s, a)?),
                [T::Ident(k), a] | [a, T::Ident(k)] => {
                    let a = cx.angle(s, a)?;
                    match &**k {
                        "x" => (1.0, 0.0, 0.0, a),
                        "y" => (0.0, 1.0, 0.0, a),
                        "z" => (0.0, 0.0, 1.0, a),
                        _ => return None,
                    }
                }
                [x, y, z, a] => match cx.angle(s, a) {
                    Some(a) => (cx.num(s, x)?, cx.num(s, y)?, cx.num(s, z)?, a),
                    None => (cx.num(s, y)?, cx.num(s, z)?, cx.num(s, a)?, cx.angle(s, x)?),
                },
                _ => return None,
            };
            set!(rotate = Some(r))
        }
        "scale" => {
            if ids == Some("none") {
                return set!(scale = None);
            }
            let l: Vec<f32> = nw.iter().map(|t| cx.num_pct(s, t)).collect::<Option<_>>()?;
            set!(scale = Some(match l.as_slice() {
                [a] => (*a, *a, 1.0),
                [a, b] => (*a, *b, 1.0),
                [a, b, c] => (*a, *b, *c),
                _ => return None,
            }))
        }
        "transform-origin" | "-webkit-transform-origin" | "perspective-origin" | "-webkit-perspective-origin" => {
            let mut p = P::new(&nw);
            // The third value is a depth
            let (a, z) = if nw.len() == 3 { (P::new(&nw[..2]), cx.px(s, &nw[2])?) } else { (p.clone(), 0.0) };
            p = a;
            let (x, y) = cx.position(s, &mut p)?;
            if !p.end() {
                return None;
            }
            if name.contains("perspective") { set!(porigin = (x, y)) } else { set!(torigin = (x, y, z)) }
        }
        "transform-box" => set!(tbox = kwf!(BoxRef)),
        "perspective" | "-webkit-perspective" => set!(perspective = if ids == Some("none") { None } else { Some(cx.px(s, one?).filter(|x| *x >= 0.0)?) }),
        "transform-style" | "-webkit-transform-style" => set!(preserve3d = ids? == "preserve-3d"),
        "backface-visibility" | "-webkit-backface-visibility" => set!(backface_hidden = ids? == "hidden"),
        "filter" | "-webkit-filter" => set!(filter = Rc::new(cx.filters(s, v)?)),
        "backdrop-filter" | "-webkit-backdrop-filter" => set!(backdrop = Rc::new(cx.filters(s, v)?)),
        "mix-blend-mode" => set!(blend = kwf!(Blend)),
        "isolation" => set!(isolate = kwf!(Isolation)),
        "-kalka-mask" => set!(kmask = kwf!(KMask)),
        "-kalka-hole" => set!(khole = match ids? {
            "open" => true,
            "none" => false,
            _ => return None,
        }),
        "will-change" => {
            let (mut sc, mut cb) = (false, st.will_cb & 16);
            for i in split_comma(v).iter().filter_map(|x| x.first().and_then(|t| t.ident())) {
                match i.strip_prefix("-webkit-").unwrap_or(i) {
                    "transform" | "rotate" | "scale" | "perspective" | "transform-style" => (sc, cb) = (true, cb | 33),
                    "translate" | "offset-path" | "contain" => (sc, cb) = (true, cb | 1),
                    "filter" | "backdrop-filter" => (sc, cb) = (true, cb | 2),
                    "position" => (sc, cb) = (true, cb | 4),
                    "z-index" => cb |= 8,
                    "opacity" | "mix-blend-mode" | "clip-path" | "mask" | "mask-image" | "mask-border" | "isolation" | "view-transition-name" => sc = true,
                    _ => {}
                }
            }
            st.will_cb = cb;
            set!(will_sc = sc)
        }

        // ---------------------------------------------------- backgrounds
        "background-color" => set!(bgc = cx.color(s, one?)?),
        "background" => {
            let (l, c) = cx.bg_short(s, v, false)?;
            st.bg = Rc::new(l);
            st.bgc = c;
            Some(())
        }
        "mask" | "-webkit-mask" => {
            let (l, _) = cx.bg_short(s, v, true)?;
            st.mask = Rc::new(l);
            st.mask_border = Rc::default();
            Some(())
        }
        _ if name.starts_with("background-") || name.starts_with("mask-") || name.starts_with("-webkit-mask-") || name == "-webkit-background-clip" || name == "-webkit-background-size" || name == "-webkit-background-origin" => {
            let mask = name.contains("mask");
            let sub = name.trim_start_matches("-webkit-").trim_start_matches("background-").trim_start_matches("mask-");
            if sub == "type" {
                return set!(mask_lum = ids? == "luminance");
            }
            let parts = split_comma(v);
            let mut fs: Vec<Box<dyn Fn(&mut BgLayer)>> = vec![];
            for p in &parts {
                let p = no_ws(p);
                let t = p.first()?.clone();
                fs.push(match sub {
                    "image" => {
                        if p.len() != 1 {
                            return None;
                        }
                        let i = cx.image(s, &t)?;
                        Box::new(move |l| l.image = i.clone())
                    }
                    "size" => {
                        let (z, n) = cx.bg_size(s, &p)?;
                        if n != p.len() {
                            return None;
                        }
                        Box::new(move |l| l.size = z.clone())
                    }
                    "repeat" => {
                        let (r, n) = Cx::bg_repeat(&p)?;
                        if n != p.len() {
                            return None;
                        }
                        Box::new(move |l| l.repeat = r)
                    }
                    "attachment" => {
                        let f = match t.ident()? {
                            "fixed" => (true, false),
                            "scroll" => (false, false),
                            "local" => (false, true),
                            _ => return None,
                        };
                        Box::new(move |l| (l.fixed, l.local) = f)
                    }
                    "origin" | "clip" => {
                        let b = match t.ident()? {
                            "border" => BoxRef::Border,
                            "padding" => BoxRef::Padding,
                            "content" => BoxRef::Content,
                            _ => BoxRef::parse(&t)?,
                        };
                        let b = match p.get(1).map(BoxRef::parse) {
                            None => b,
                            Some(Some(o)) if sub == "clip" && p.len() == 2 && matches!((b, o), (BoxRef::Text, BoxRef::BorderArea) | (BoxRef::BorderArea, BoxRef::Text)) => BoxRef::BorderText,
                            _ => return None,
                        };
                        if sub == "origin" { Box::new(move |l| l.origin = b) } else { Box::new(move |l| l.clip = b) }
                    }
                    "position" => {
                        let mut q = P::new(&p);
                        let r = cx.position(s, &mut q)?;
                        if !q.end() {
                            return None;
                        }
                        Box::new(move |l| l.pos = r.clone())
                    }
                    "position-x" | "position-y" => {
                        let mut q = P::new(&p);
                        let x = sub.ends_with('x');
                        // A single dimension: completed with 0
                        let r = if p.len() == 1 && cx.len_(s, &t, true).is_some() {
                            cx.len_(s, &t, true)?
                        } else if p.len() == 2 {
                            // A side and its distance
                            let zero = T::Num(0.0, Some(0));
                            let k = |a: &str| T::Ident(a.into());
                            let v = if x { vec![p[0].clone(), p[1].clone(), k("top"), zero] } else { vec![k("left"), zero, p[0].clone(), p[1].clone()] };
                            let mut q = P::new(&v);
                            let r = cx.position(s, &mut q)?;
                            if !q.end() || !p[0].ident().is_some_and(|i| if x { matches!(i, "left" | "right") } else { matches!(i, "top" | "bottom") }) {
                                return None;
                            }
                            if x { r.0 } else { r.1 }
                        } else {
                            let r = cx.position(s, &mut q)?;
                            if !q.end() {
                                return None;
                            }
                            if t.is("center") { LP::Pct(50.0) } else if x { r.0 } else { r.1 }
                        };
                        if x { Box::new(move |l| l.pos.0 = r.clone()) } else { Box::new(move |l| l.pos.1 = r.clone()) }
                    }
                    "blend-mode" => {
                        let b = Blend::parse(&t)?;
                        Box::new(move |l| l.blend = b)
                    }
                    "composite" => {
                        let b = MaskComp::parse(&t)?;
                        Box::new(move |l| l.comp = b)
                    }
                    "mode" | "source-type" => {
                        let b = match t.ident()? {
                            "alpha" => Some(false),
                            "luminance" => Some(true),
                            _ => None,
                        };
                        Box::new(move |l| l.lum = b)
                    }
                    _ => return None,
                })
            }
            let ls = Rc::make_mut(if mask { &mut st.mask } else { &mut st.bg });
            // The number of layers follows background-image; extra values are kept for the image to come
            if sub == "image" {
                let old = ls.clone();
                ls.clear();
                for (i, f) in fs.iter().enumerate() {
                    let mut l = old[i % old.len()].clone();
                    f(&mut l);
                    ls.push(l)
                }
            } else {
                if ls.len() < fs.len() && ls.iter().all(|l| l.image == Img::None) {
                    let b = ls[0].clone();
                    ls.resize(fs.len(), b)
                }
                for (i, l) in ls.iter_mut().enumerate() {
                    fs[i % fs.len()](l)
                }
            }
            Some(())
        }
        "clip-path" | "-webkit-clip-path" => {
            let r = match nw.as_slice() {
                [t] if t.is("none") => ClipPath::None,
                [T::Url(u)] => ClipPath::Url(u.clone()),
                [t @ T::Ident(_)] => ClipPath::Box(BoxRef::parse(t).filter(|b| shape_box(*b))?),
                [t @ T::Func(..)] => ClipPath::Shape(cx.shape(s, t)?, BoxRef::Border),
                [t @ T::Func(..), b] | [b, t @ T::Func(..)] => ClipPath::Shape(cx.shape(s, t)?, BoxRef::parse(b).filter(|b| shape_box(*b))?),
                _ => return None,
            };
            set!(clip_path = Rc::new(r))
        }
        "shape-outside" => {
            let r = match nw.as_slice() {
                [t] if t.is("none") => ShapeOut::None,
                [t @ T::Ident(_)] => ShapeOut::Box(BoxRef::parse(t)?),
                [t] => match cx.shape(s, t) {
                    Some(x) => ShapeOut::Shape(x, BoxRef::Margin),
                    None => ShapeOut::Image(cx.image(s, t)?),
                },
                [t @ T::Func(..), b] | [b, t @ T::Func(..)] => ShapeOut::Shape(cx.shape(s, t)?, BoxRef::parse(b)?),
                _ => return None,
            };
            set!(shape = Rc::new(r))
        }
        "shape-margin" => set!(shape_margin = nonneg(cx.len_(s, one?, true)?)?),
        "shape-image-threshold" => set!(shape_thresh = cx.num_pct(s, one?)?.clamp(0.0, 1.0)),
        "clip" => {
            if ids == Some("auto") {
                return set!(clip = None);
            }
            let T::Func(n, a) = one? else { return None };
            if &**n != "rect" {
                return None;
            }
            let a = no_ws(a);
            // Commas everywhere or nowhere
            let commas = a.iter().filter(|x| matches!(x, T::Comma)).count();
            if commas != 0 && (commas != 3 || a.len() != 7) {
                return None;
            }
            let l: Vec<Option<f32>> = a.iter().filter(|x| !matches!(x, T::Comma)).map(|t| if t.is("auto") { Some(None) } else { cx.px(s, t).map(Some) }).collect::<Option<_>>()?;
            set!(clip = Some(l.try_into().ok()?))
        }
        "box-shadow" | "-webkit-box-shadow" => {
            if ids == Some("none") {
                return set!(bshadow = Rc::default());
            }
            let l: Vec<Shadow> = split_comma(v).iter().map(|x| cx.shadow(s, x, false)).collect::<Option<_>>()?;
            set!(bshadow = Rc::new(l))
        }
        "outline" => {
            let l: Vec<T> = nw.iter().filter(|x| !x.is("auto")).cloned().collect();
            let mut b = if l.is_empty() { Border { w: 3.0, s: BStyle::None, c: None } } else { cx.border_one(s, &l)? };
            let auto = l.len() != nw.len();
            if auto {
                b.s = BStyle::Solid
            }
            st.outline = b;
            st.outline_auto = auto;
            Some(())
        }
        "outline-width" => set!(outline.w = cx.border_w(s, one?)?),
        "outline-style" => {
            if ids == Some("hidden") {
                return None;
            }
            st.outline_auto = ids == Some("auto");
            set!(outline.s = kwf!(BStyle))
        }
        "outline-color" => set!(outline.c = if ids == Some("auto") { None } else { cx.ocolor(s, one?)? }),
        "outline-offset" => set!(outline_off = cx.px(s, one?)?),
        "text-decoration" | "text-decoration-line" | "-webkit-text-decoration" => {
            let mut d = if name.ends_with("line") { Deco { under: false, over: false, through: false, ..s.deco.clone() } } else { cx.init.deco.clone() };
            for x in &nw {
                match x.ident().map(|i| i.to_ascii_lowercase()).as_deref() {
                    Some("none" | "blink" | "spelling-error" | "grammar-error") => {}
                    Some("underline") => d.under = true,
                    Some("overline") => d.over = true,
                    Some("line-through") => d.through = true,
                    _ if name.ends_with("line") => return None,
                    Some("auto") => d.thick = None,
                    Some("from-font") => d.thick = Some(None),
                    _ => {
                        if let Some(k) = DecoStyle::parse(x) {
                            d.style = k
                        } else if let Some(l) = cx.len_(s, x, true) {
                            d.thick = Some(Some(l))
                        } else {
                            d.color = cx.ocolor(s, x)?
                        }
                    }
                }
            }
            set!(deco = d)
        }
        "text-decoration-inset" => {
            if ids == Some("auto") {
                set!(deco.inset = None)
            } else {
                let a = cx.len_(s, nw.first()?, true)?;
                let b = match nw.get(1) {
                    Some(t) => cx.len_(s, t, true)?,
                    None => a.clone(),
                };
                if nw.len() > 2 {
                    return None;
                }
                set!(deco.inset = Some([a, b]))
            }
        }
        "text-decoration-style" | "-webkit-text-decoration-style" => set!(deco.style = kwf!(DecoStyle)),
        "text-decoration-color" | "-webkit-text-decoration-color" => set!(deco.color = cx.ocolor(s, one?)?),
        "text-decoration-thickness" => set!(deco.thick = match ids {
            Some("auto") => None,
            Some("from-font") => Some(None),
            _ => Some(Some(cx.len_(s, one?, true)?)),
        }),
        "vertical-align" | "alignment-baseline" | "baseline-shift" => {
            let k = match ids {
                Some("baseline" | "auto") => VAlign::Baseline,
                Some("sub") => VAlign::Sub,
                Some("super") => VAlign::Super,
                Some("text-top" | "text-before-edge") => VAlign::TextTop,
                Some("text-bottom" | "text-after-edge") => VAlign::TextBottom,
                Some("middle") => VAlign::Middle,
                Some("top") => VAlign::Top,
                Some("bottom") => VAlign::Bottom,
                Some("-webkit-baseline-middle" | "center" | "central") => VAlign::Center,
                Some(_) => return None,
                None => VAlign::Len(cx.len_(s, one?, true)?),
            };
            if name == "alignment-baseline" { set!(alt_base = k) } else { set!(valign = k) }
        }
        "content" => {
            let c = match ids {
                Some("normal") => ContentV::Normal,
                Some("none") => ContentV::None,
                _ => {
                    let mut l = vec![];
                    for x in &nw {
                        l.push(match x {
                            T::Delim('/') => break,
                            T::Str(x) => Content::Str(x.clone()),
                            T::Ident(i) => match &*i.to_ascii_lowercase() {
                                "open-quote" => Content::OpenQuote,
                                "close-quote" => Content::CloseQuote,
                                "no-open-quote" => Content::NoOpen,
                                "no-close-quote" => Content::NoClose,
                                _ => return None,
                            },
                            T::Func(n, a) if &**n == "counter" || &**n == "counters" => {
                                let p = split_comma(a);
                                let T::Ident(c) = p.first()?.first()? else { return None };
                                if matches!(&*c.to_ascii_lowercase(), "none" | "inherit" | "initial" | "unset" | "default" | "revert" | "revert-layer") {
                                    return None;
                                }
                                let k = if &**n == "counters" { 2 } else { 1 };
                                if p.len() > k + 1 || p.iter().any(|x| x.iter().filter(|t| !matches!(t, T::Ws)).count() != 1) {
                                    return None;
                                }
                                let sty: Rc<str> = match p.get(k).and_then(|x| x.first()) {
                                    None => "decimal".into(),
                                    Some(T::Str(_)) => return None,
                                    Some(t) => counter_style_name(t)?,
                                };
                                if k == 2 {
                                    let T::Str(sep) = trim(p.get(1)?).first()? else { return None };
                                    Content::Counters(c.clone(), sep.clone(), sty)
                                } else {
                                    Content::Counter(c.clone(), sty)
                                }
                            }
                            T::Func(n, a) if &**n == "attr" => {
                                let T::Ident(c) = trim(a).first()? else { return None };
                                Content::Attr(c.clone())
                            }
                            _ => Content::Image(cx.image(s, x)?),
                        })
                    }
                    if l.is_empty() {
                        return None;
                    }
                    ContentV::List(l)
                }
            };
            set!(content = Rc::new(c))
        }
        "counter-reset" | "counter-increment" | "counter-set" => {
            let mut l = vec![];
            if ids != Some("none") {
                let mut k = 0;
                while k < nw.len() {
                    let (n, rev) = match &nw[k] {
                        T::Ident(n) if !["none", "inherit", "initial", "unset", "revert", "revert-layer", "default"].contains(&n.to_ascii_lowercase().as_str()) => (n.clone(), false),
                        T::Func(f, a) if &**f == "reversed" => (trim(a).first()?.ident()?.into(), true),
                        _ => return None,
                    };
                    let d = nw.get(k + 1).and_then(|t| cx.int(s, t));
                    k += 1 + d.is_some() as usize;
                    l.push((n, d.unwrap_or(if name == "counter-increment" { 1 } else { 0 }), rev && d.is_none()))
                }
            }
            match name {
                "counter-reset" => set!(c_reset = Rc::new(l)),
                "counter-increment" => set!(c_inc = Rc::new(l.into_iter().map(|x| (x.0, x.1)).collect())),
                _ => set!(c_set = Rc::new(l.into_iter().map(|x| (x.0, x.1)).collect())),
            }
        }
        "table-layout" => set!(tfixed = ids? == "fixed"),
        "column-count" | "-webkit-column-count" => set!(col_count = if ids == Some("auto") { None } else { Some(cx.int(s, one?).filter(|x| *x > 0)? as u32) }),
        "column-width" | "-webkit-column-width" => set!(col_width = if ids == Some("auto") { None } else { Some(cx.px(s, one?).filter(|x| *x >= 0.0)?) }),
        "columns" | "-webkit-columns" => {
            let (mut c, mut w) = (None, None);
            let mut ch = None;
            let cut = nw.iter().position(|x| matches!(x, T::Delim('/')));
            if let Some(k) = cut {
                if nw.len() != k + 2 {
                    return None;
                }
                if !nw[k + 1].is("auto") {
                    ch = Some(cx.px(s, &nw[k + 1]).filter(|x| *x >= 0.0)?)
                }
            }
            let l = &nw[..cut.unwrap_or(nw.len())];
            if l.is_empty() || l.len() > 2 {
                return None;
            }
            for x in l {
                if x.is("auto") {
                } else if matches!(x, T::Num(..)) && (cx.int(s, x) != Some(0) || cx.px(s, x).is_none()) {
                    if c.is_some() {
                        return None;
                    }
                    c = Some(cx.int(s, x).filter(|x| *x > 0)? as u32)
                } else {
                    if w.is_some() {
                        return None;
                    }
                    w = Some(cx.px(s, x).filter(|x| *x >= 0.0)?)
                }
            }
            st.col_count = c;
            st.col_height = ch;
            st.col_width = w;
            Some(())
        }
"rule-overlap" => {
            Rc::make_mut(&mut st.gaps).over = match ids? {
                "column-over-row" => true,
                "row-over-column" => false,
                _ => return None,
            };
            Some(())
        }
        "-webkit-column-rule" => cx.gap_rule(st, "column-rule", v),
        _ if name.starts_with("column-rule") || name.starts_with("row-rule") || name.starts_with("rule") => cx.gap_rule(st, name, v),
        "column-height" => set!(col_height = if ids == Some("auto") { None } else { Some(cx.px(s, one?).filter(|x| *x >= 0.0)?) }),
        "column-wrap" => set!(col_wrap = match ids? { "auto" => 0, "wrap" => 1, "nowrap" => 2, _ => return None }),
        "column-fill" => set!(col_fill_auto = ids? == "auto"),
        "column-span" | "-webkit-column-span" => set!(col_span = ids? == "all"),
        "break-before" | "page-break-before" | "-webkit-column-break-before" => set!(br_before = brk(name, one?)?),
        "break-after" | "page-break-after" | "-webkit-column-break-after" => set!(br_after = brk(name, one?)?),
        "break-inside" | "page-break-inside" | "-webkit-column-break-inside" => set!(br_inside = brk(name, one.filter(|x| ["auto", "avoid", "avoid-page", "avoid-column"].iter().any(|k| x.is(k)))?)?),
        "object-fit" => set!(fit = kwf!(Fit)),
        "object-view-box" => {
            let t = one?;
            let r = if t.is("none") { None } else { Some(Rc::new(cx.shape(s, t).filter(|s| matches!(s, Shape::Inset(..)))?)) };
            set!(oview = r)
        }
        "object-position" => {
            let mut p = P::new(v);
            let r = cx.position(s, &mut p)?;
            if !p.end() {
                return None;
            }
            set!(opos = r)
        }
        "contain" => {
            let mut b = 0;
            for x in &nw {
                b |= match x.ident()? {
                    "none" | "strict" | "content" if nw.len() > 1 => return None,
                    "none" => 0,
                    "strict" => 1 | 2 | 4 | 16,
                    "content" => 2 | 4 | 16,
                    "size" => 1,
                    "inline-size" => 8,
                    "layout" => 2,
                    "paint" => 4,
                    "style" => 16,
                    _ => return None,
                }
            }
            set!(contain = b)
        }
        "container-type" => set!(ctype = match () {
            _ if nw.is_empty() || nw.len() > 2 || !nw.iter().all(|x| ["normal", "size", "inline-size", "scroll-state"].iter().any(|k| x.is(k))) => return None,
            _ if nw.iter().any(|x| x.is("size")) => 2,
            _ if nw.iter().any(|x| x.is("inline-size")) => 1,
            _ if nw.iter().all(|x| x.is("normal") || x.is("scroll-state")) => 0,
            _ => return None,
        }),
        "container-name" => set!(cname = Rc::new(if ids == Some("none") { vec![] } else { layer_idents(&nw) })),
        "container" => {
            let k = nw.iter().position(|x| matches!(x, T::Delim('/'))).unwrap_or(nw.len());
            st.cname = Rc::new(layer_idents(&nw[..k]).into_iter().filter(|x| &**x != "none").collect());
            st.ctype = 0;
            if k + 1 < nw.len() {
                return apply2(st, "container-type", &nw[k + 1..], cx);
            }
            Some(())
        }
        "contain-intrinsic-width" | "contain-intrinsic-height" | "contain-intrinsic-size" => {
            let mut l: Vec<Option<Option<f32>>> = vec![];
            for x in &nw {
                if x.is("auto") {
                    continue;
                }
                l.push(if x.is("none") { None } else { Some(Some(cx.px(s, x)?)) })
            }
            let a = (*l.first()?)?;
            let a = Some(a);
            let b = l.get(1).copied().unwrap_or(a);
            match name {
                "contain-intrinsic-width" => st.ci_size.0 = a,
                "contain-intrinsic-height" => st.ci_size.1 = a,
                _ => st.ci_size = (a, b),
            }
            Some(())
        }
        "content-visibility" => set!(content_vis = match ids? {
            "visible" => 0,
            "auto" => 1,
            "hidden" => 2,
            _ => return None,
        }),
        "unicode-bidi" => set!(ubidi = kwf!(UBidi)),
        "animation" | "-webkit-animation" => {
            let mut l = vec![];
            for p in split_comma(v) {
                let mut a = Anim { name: "".into(), dur: 0.0, delay: 0.0, iter: 1.0, dir: 0, fill: 0, paused: false, timing: Timing::Bezier(0.25, 0.1, 0.25, 1.0) };
                let mut nt = 0;
                let mut hn = false;
                // Each kind of value only once
                let mut seen = 0u32;
                let mut once = |k: u32| {
                    let new = seen >> k & 1 == 0;
                    seen |= 1 << k;
                    new.then_some(())
                };
                for x in no_ws(p) {
                    if let Some(t) = cx.time(s, &x) {
                        if nt == 2 {
                            return None;
                        }
                        if nt == 0 { a.dur = t } else { a.delay = t }
                        nt += 1;
                        continue;
                    }
                    if let Some(t) = timing(cx, s, &x) {
                        once(0)?;
                        a.timing = t;
                        continue;
                    }
                    if let Some(n) = cx.num(s, &x).filter(|n| *n >= 0.0) {
                        once(1)?;
                        a.iter = n;
                        continue;
                    }
                    if let T::Ident(i) = &x {
                        match &**i {
                            "infinite" => once(1)?,
                            "normal" | "reverse" | "alternate" | "alternate-reverse" => once(2)?,
                            "forwards" | "backwards" | "both" => once(3)?,
                            "none" if hn => once(3)?,
                            "running" | "paused" => once(4)?,
                            _ => once(5)?,
                        }
                    } else {
                        once(5)?
                    }
                    match &x {
                        T::Ident(i) => match &**i {
                            "infinite" => a.iter = f32::INFINITY,
                            "normal" | "running" => {}
                            "reverse" => a.dir = 1,
                            "alternate" => a.dir = 2,
                            "alternate-reverse" => a.dir = 3,
                            "none" if hn => a.fill = 0,
                            "forwards" => a.fill |= 1,
                            "backwards" => a.fill |= 2,
                            "both" => a.fill = 3,
                            "paused" => a.paused = true,
                            _ => {
                                if &**i != "none" {
                                    a.name = i.clone()
                                }
                                hn = true
                            }
                        },
                        T::Str(i) if !i.is_empty() => a.name = i.clone(),
                        _ => return None,
                    }
                }
                l.push(a)
            }
            set!(anims = Rc::new(l))
        }
        _ if name.starts_with("animation-") || name.starts_with("-webkit-animation-") => {
            let sub = name.trim_start_matches("-webkit-").trim_start_matches("animation-");
            let parts = split_comma(v);
            if ["name", "duration", "delay", "iteration-count", "direction", "fill-mode", "play-state", "timing-function"].contains(&sub) && parts.iter().any(|p| no_ws(p).len() != 1) {
                return None;
            }
            let base = Anim { name: "".into(), dur: 0.0, delay: 0.0, iter: 1.0, dir: 0, fill: 0, paused: false, timing: Timing::Bezier(0.25, 0.1, 0.25, 1.0) };
            let mut l = (*s.anims).clone();
            if l.is_empty() {
                l.push(base.clone())
            }
            if sub == "name" {
                let b = l.clone();
                l = parts.iter().enumerate().map(|(i, _)| b[i % b.len()].clone()).collect()
            }
            if l.len() < parts.len() && l.iter().all(|a| a.name.is_empty()) {
                let b = l[0].clone();
                l.resize(parts.len(), b)
            }
            for (i, a) in l.iter_mut().enumerate() {
                let x = parts[i % parts.len()].first()?;
                match sub {
                    "name" => {
                        a.name = match x {
                            T::Ident(i) if &**i == "none" => "".into(),
                            T::Ident(i) if &**i != "default" => i.clone(),
                            T::Str(i) if !i.is_empty() => i.clone(),
                            _ => return None,
                        }
                    }
                    "duration" => a.dur = if x.is("auto") { 0.0 } else { cx.time(s, x)? },
                    "delay" => a.delay = cx.time(s, x)?,
                    "iteration-count" => a.iter = if x.is("infinite") { f32::INFINITY } else { cx.num(s, x).filter(|n| *n >= 0.0)? },
                    "direction" => {
                        a.dir = match x.ident()? {
                            "normal" => 0,
                            "reverse" => 1,
                            "alternate" => 2,
                            "alternate-reverse" => 3,
                            _ => return None,
                        }
                    }
                    "fill-mode" => {
                        a.fill = match x.ident()? {
                            "none" => 0,
                            "forwards" => 1,
                            "backwards" => 2,
                            "both" => 3,
                            _ => return None,
                        }
                    }
                    "play-state" => a.paused = x.is("paused"),
                    "timing-function" => a.timing = timing(cx, s, x)?,
                    _ => return Some(()),
                }
            }
            set!(anims = Rc::new(l))
        }
        "transition" | "transition-property" | "transition-duration" | "transition-delay" | "transition-timing-function" | "transition-behavior" => Some(()),
        "-webkit-line-clamp" | "line-clamp" => set!(line_clamp = if ids == Some("none") { None } else { Some(cx.int(s, one?).filter(|x| *x > 0)? as u32) }),
        "text-overflow" => set!(text_overflow = match one? {
            t if t.is("clip") => None,
            t if t.is("ellipsis") => Some("\u{2026}".into()),
            T::Str(x) => Some(x.clone()),
            _ => return None,
        }),
        "resize" => set!(resize = ids? != "none"),
        "border-shape" => {
            if matches!(nw.as_slice(), [t] if t.is("none")) {
                return set!(border_shape = None);
            }
            let mut v: Vec<(Shape, Option<BoxRef>)> = vec![];
            let mut i = nw.iter().peekable();
            while let Some(t) = i.next() {
                let h = cx.shape(s, t)?;
                let b = match i.peek() {
                    Some(b @ T::Ident(_)) => {
                        let b = BoxRef::parse(b).filter(|b| shape_box(*b) || *b == BoxRef::HalfBorder)?;
                        i.next();
                        Some(b)
                    }
                    _ => None,
                };
                v.push((h, b))
            }
            let base = match v.len() {
                1 => [BoxRef::HalfBorder; 2],
                2 => [BoxRef::Border, BoxRef::Padding],
                _ => return None,
            };
            set!(border_shape = Some(Rc::new(v.into_iter().zip(base).map(|((s, b), d)| (s, b.unwrap_or(d))).collect())))
        }
        "scroll-marker-group" => set!(marks = match ids? {
            "none" => 0,
            "before" => 1,
            "after" => 2,
            _ => return None,
        }),
        "scroll-target-group" => set!(targets = match ids? {
            "none" => false,
            "auto" => true,
            _ => return None,
        }),
        "scrollbar-gutter" => set!(gutter = nw.iter().any(|x| x.is("stable")) as u8 + nw.iter().any(|x| x.is("both-edges")) as u8),
        "scrollbar-width" => set!(sb_width = match ids? {
            "auto" => 0,
            "thin" => 1,
            "none" => 2,
            _ => return None,
        }),
        "appearance" | "-webkit-appearance" | "-moz-appearance" => {
            let v = ids?;
            set!(appearance = v != "none");
            if st.bare_sel != (v == "base-select") {
                st.bare_sel = v == "base-select"
            }
            Some(())
        }
        "-webkit-text-security" => set!(veil = match ids? {
            "none" => None,
            "disc" => Some('•'),
            "circle" => Some('◦'),
            "square" => Some('■'),
            _ => return None,
        }),
        "baseline-source" => set!(base_src = match ids? {
            "auto" => 0,
            "first" => 1,
            "last" => 2,
            _ => return None,
        }),
        "field-sizing" => set!(field_content = ids? == "content"),
        "initial-letter" => {
            if ids == Some("normal") {
                return set!(initial_letter = None);
            }
            let a = cx.num(s, nw.first()?).filter(|x| *x >= 1.0)?;
            let b = match nw.get(1) {
                None => a.floor(),
                Some(t) if t.is("raise") => 1.0,
                Some(t) if t.is("drop") => a.floor(),
                Some(t) => cx.int(s, t)? as f32,
            };
            set!(initial_letter = Some((a, b)))
        }
        "anchor-name" => set!(anchor_name = Rc::new(layer_idents(&nw).into_iter().filter(|x| &**x != "none").collect())),
        "anchor-scope" => set!(anchor_scope = Rc::new(layer_idents(&nw).into_iter().filter(|x| &**x != "none").collect())),
        "position-anchor" => set!(pos_anchor = one?.ident().filter(|x| *x != "normal").map(|x| x.into())),
        "position-try-fallbacks" => {
            if ids == Some("none") {
                return set!(pos_try.0 = Rc::default());
            }
            let l = try_list(v)?;
            set!(pos_try.0 = Rc::new(l))
        }
        "position-try-order" => set!(pos_try.1 = try_order(ids?)?),
        "position-try" => {
            if ids == Some("none") {
                return set!(pos_try = Default::default());
            }
            let k = nw.first()?.ident().and_then(try_order);
            let l = try_list(if k.is_some() { &nw[1..] } else { v })?;
            set!(pos_try = (Rc::new(l), k.unwrap_or(0)))
        }
        "position-visibility" => {
            let mut b = 0;
            for t in &nw {
                b |= match t.ident()? {
                    "always" => 8,
                    "no-overflow" => 1,
                    "anchors-visible" | "anchor-visible" => 2,
                    "anchors-valid" | "anchor-valid" => 4,
                    _ => return None,
                }
            }
            set!(pos_vis = b)
        }
        "position-area" | "inset-area" => {
            if ids == Some("none") {
                return set!(pos_area = None);
            }
            // Bits: 1 start, 2 center, 4 end; then the axis (0 either, 1 x, 2 y, 3 inline, 4 block, 5 and 6
            // x and y in the writing direction); 64: writing mode of the element itself. Resolved at placement.
            let f = |x: &str| -> Option<u8> {
                let (span, r) = x.strip_prefix("span-").map_or((false, x), |r| (true, r));
                if r == "all" && span {
                    return Some(7);
                }
                let (own, r) = r.strip_prefix("self-").map_or((0, r), |r| (64, r));
                let (own, ax, end) = match r {
                    "left" => (0, 1, false),
                    "right" => (0, 1, true),
                    "top" => (0, 2, false),
                    "bottom" => (0, 2, true),
                    "x-start" => (0, 5, false),
                    "x-end" => (0, 5, true),
                    "y-start" => (0, 6, false),
                    "y-end" => (0, 6, true),
                    // The old word order puts "self" after the axis
                    "x-self-start" => (64, 5, false),
                    "x-self-end" => (64, 5, true),
                    "y-self-start" => (64, 6, false),
                    "y-self-end" => (64, 6, true),
                    "inline-start" => (own, 3, false),
                    "inline-end" => (own, 3, true),
                    "block-start" => (own, 4, false),
                    "block-end" => (own, 4, true),
                    "start" => (own, 0, false),
                    "end" => (own, 0, true),
                    "center" if !span && own == 0 => return Some(2),
                    _ => return None,
                };
                Some(own | ax << 3 | if end { 4 } else { 1 } | if span { 2 } else { 0 })
            };
            let a = f(nw.first()?.ident()?)?;
            let b = match nw.get(1) {
                Some(t) => f(t.ident()?)?,
                None => if a >> 3 & 7 == 0 { a } else { 7 },
            };
            let (x, y) = (a, b);
            set!(pos_area = Some((x, y)))
        }
        "-webkit-box-orient" => set!(box_orient_v = matches!(ids?, "vertical" | "block-axis")),
        "-webkit-box-flex" => set!(box_flex = cx.num(s, one?)?),
        "-webkit-box-pack" | "-webkit-box-align" => {
            let k = match ids? {
                "start" => 1,
                "center" => 2,
                "end" => 3,
                "justify" => 4,
                "stretch" => 0,
                "baseline" => 5,
                _ => return None,
            };
            if name.ends_with("pack") { set!(box_pack = k) } else { set!(box_align = k) }
        }
        "-webkit-box-direction" => set!(box_reverse = ids? == "reverse"),
        "-webkit-box-ordinal-group" => set!(order = cx.int(s, one?)?),
        "box-decoration-break" | "-webkit-box-decoration-break" => set!(box_deco_clone = ids? == "clone"),

        // ---------------------------------------------------- SVG
        "fill" => set!(fill = cx.svg_paint(s, v)?),
        "stroke" => set!(stroke = cx.svg_paint(s, v)?),
        "fill-opacity" => set!(fill_op = cx.num_pct(s, one?)?.clamp(0.0, 1.0)),
        "stroke-opacity" => set!(stroke_op = cx.num_pct(s, one?)?.clamp(0.0, 1.0)),
        "stop-opacity" => set!(stop_op = cx.num_pct(s, one?)?.clamp(0.0, 1.0)),
        "flood-opacity" => set!(flood_op = cx.num_pct(s, one?)?.clamp(0.0, 1.0)),
        "stop-color" => set!(stop_color = cx.color(s, one?)?),
        "flood-color" => {
            let t = has_cur(v);
            let c = cx.color(s, one?)?;
            st.taint = t;
            set!(flood = c)
        },
        "lighting-color" => {
            let t = has_cur(v);
            let c = cx.color(s, one?)?;
            st.taint = t;
            set!(lighting = c)
        },
        "fill-rule" => set!(fill_even = ids? == "evenodd"),
        "clip-rule" => set!(clip_even = ids? == "evenodd"),
        "stroke-width" => set!(stroke_w = match one? {
            T::Num(v, _) if *v >= 0.0 => LP::Px(*v * s.zoom),
            t => nonneg(cx.len_(s, t, true)?)?,
        }),
        "stroke-linecap" => set!(line_cap = match ids? {
            "butt" => 0,
            "round" => 1,
            "square" => 2,
            _ => return None,
        }),
        "stroke-linejoin" => set!(line_join = match ids? {
            "miter" | "miter-clip" => 0,
            "round" => 1,
            "bevel" => 2,
            _ => return None,
        }),
        "stroke-miterlimit" => set!(miter = cx.num(s, one?).filter(|x| *x >= 1.0)?),
        "stroke-dasharray" => {
            if ids == Some("none") {
                return set!(dash = Rc::default());
            }
            let l: Vec<LP> = nw
                .iter()
                .filter(|x| !matches!(x, T::Comma))
                .map(|t| match t {
                    T::Num(v, _) => Some(LP::Px(*v)),
                    _ => cx.len_(s, t, true),
                })
                .collect::<Option<_>>()?;
            if l.iter().any(|x| matches!(x, LP::Px(v) | LP::Pct(v) if *v < 0.0)) {
                return None;
            }
            set!(dash = Rc::new(l))
        }
        "stroke-dashoffset" => set!(dash_off = match one? {
            T::Num(v, _) => LP::Px(*v),
            t => cx.len_(s, t, true)?,
        }),
        "marker-start" | "marker-mid" | "marker-end" | "marker" => {
            let m: Option<Rc<str>> = match one? {
                T::Url(u) => Some(u.clone()),
                t if t.is("none") => None,
                _ => return None,
            };
            match name {
                "marker-start" => st.marker[0] = m,
                "marker-mid" => st.marker[1] = m,
                "marker-end" => st.marker[2] = m,
                _ => st.marker = [m.clone(), m.clone(), m],
            }
            Some(())
        }
        "paint-order" => {
            let mut o: Vec<u8> = vec![];
            for x in &nw {
                o.push(match x.ident()? {
                    "normal" => 0,
                    "fill" => 0,
                    "stroke" => 1,
                    "markers" => 2,
                    _ => return None,
                })
            }
            for k in 0..3 {
                if !o.contains(&k) {
                    o.push(k)
                }
            }
            set!(paint_order = o[..3].try_into().ok()?)
        }
        "text-anchor" => set!(anchor = match ids? {
            "start" => 0,
            "middle" => 1,
            "end" => 2,
            _ => return None,
        }),
        "dominant-baseline" => set!(dom_base = match ids? {
            "auto" | "alphabetic" | "use-script" | "no-change" | "reset-size" => 0,
            "middle" => 1,
            "central" => 2,
            "hanging" => 3,
            "text-before-edge" => 4,
            "text-after-edge" => 5,
            "ideographic" => 6,
            "mathematical" => 7,
            _ => return None,
        }),
        "color-interpolation-filters" => set!(cif_linear = ids? != "srgb"),
        "color-interpolation" => set!(ci_linear = ids? == "linearrgb"),
        "x" | "y" | "cx" | "cy" | "r" | "rx" | "ry" => {
            let l = match ids {
                Some("auto") if name.len() == 2 && name.starts_with('r') => None,
                _ => Some(match one? {
                    T::Num(v, _) if cx.svg || *v == 0.0 => LP::Px(*v),
                    t => cx.len_(s, t, true)?,
                }),
            };
            if name.starts_with('r') && matches!(&l, Some(LP::Px(v) | LP::Pct(v)) if *v < 0.0) {
                return None;
            }
            match name {
                "x" => st.x = l,
                "y" => st.y = l,
                "cx" => st.cx = l,
                "cy" => st.cy = l,
                "r" => st.r = l,
                "rx" => st.rx = l,
                _ => st.ry = l,
            }
            Some(())
        }
        "d" => {
            if ids == Some("none") {
                return set!(d = Some("".into()));
            }
            let T::Func(n, a) = one? else { return None };
            let Some(T::Str(p)) = trim(a).last() else { return None };
            if &**n != "path" {
                return None;
            }
            set!(d = Some(p.clone()))
        }
        "vector-effect" => set!(vec_effect = ids? == "non-scaling-stroke"),
        "offset-path" => {
            if ids == Some("none") {
                return set!(offset_path = None);
            }
            use crate::motion::*;
            let mut way = Way::Box;
            let mut b = BoxRef::Border;
            for x in &nw {
                if let Some(k) = BoxRef::parse(x) {
                    if !matches!(k, BoxRef::Border | BoxRef::Padding | BoxRef::Content | BoxRef::Fill | BoxRef::Stroke | BoxRef::View) {
                        return None;
                    }
                    b = k
                } else if let T::Url(u) = x {
                    way = Way::Url(u.to_string().into())
                } else if let T::Func(n, a) = x {
                    way = if &**n == "ray" { Way::Ray(cx.ray(s, a)?) } else { Way::Shape(cx.shape(s, x)?) }
                }
            }
            set!(offset_path = Some(Rc::new((way, b))))
        }
        "offset-position" => {
            use crate::motion::OffPos;
            let mut p = P::new(v);
            set!(offset_pos = match ids {
                Some("normal") => OffPos::Normal,
                Some("auto") => OffPos::Auto,
                _ => {
                    let (x, y) = cx.position(s, &mut p)?;
                    if !p.end() {
                        return None;
                    }
                    OffPos::At(x, y)
                }
            })
        }
        "offset" => {
            let k = nw.iter().position(|x| matches!(x, T::Delim('/'))).unwrap_or(nw.len());
            let t = &nw[..k];
            let of = |f: &dyn Fn(&T) -> bool| -> Vec<T> { t.iter().filter(|x| f(x)).cloned().collect() };
            let is_path = |x: &T| matches!(x, T::Url(..)) || matches!(x, T::Func(n, _) if !matches!(&**n, "calc" | "min" | "max" | "clamp")) || BoxRef::parse(x).is_some();
            let is_turn = |x: &T| x.is("auto") || x.is("reverse") || cx.angle(s, x).is_some() && !matches!(x, T::Num(..));
            let from = t.iter().position(is_path);
            let (path, turn) = (of(&is_path), if from.is_some() { of(&is_turn) } else { vec![] });
            // Before the path: the starting place; after: the distance travelled
            let (mut place, mut dist) = (vec![], vec![]);
            for (i, x) in t.iter().enumerate() {
                if from.is_some_and(|f| i > f) {
                    if !is_path(x) && !is_turn(x) {
                        dist.push(x.clone())
                    }
                } else if Some(i) != from {
                    place.push(x.clone())
                }
            }
            let none = place.last().is_some_and(|x| x.is("none"));
            if none {
                place.pop();
            }
            if t.is_empty() || dist.len() > 1 || none && from.is_some() || !(place.is_empty() || matches!(&place[..], [x] if x.is("normal") || x.is("auto")) || {
                let mut p = P::new(&place);
                cx.position(s, &mut p).is_some() && p.end()
            }) {
                return None;
            }
            let mut n = st.clone();
            for (p, t) in [("offset-position", &place[..]), ("offset-path", &path[..]), ("offset-rotate", &turn), ("offset-distance", &dist), ("offset-anchor", &nw[(k + 1).min(nw.len())..])] {
                if !t.is_empty() {
                    if !sound(st, p, t, cx) {
                        return None;
                    }
                    apply2(&mut n, p, t, cx)?
                } else if p == "offset-anchor" && k < nw.len() {
                    return None;
                } else {
                    crate::copy::copy(&mut n, cx.init, p);
                }
            }
            *st = n;
            Some(())
        }
        "offset-distance" => set!(offset_dist = cx.len_(s, one?, true)?),
        "offset-rotate" => {
            let auto = nw.iter().any(|x| x.is("auto") || x.is("reverse"));
            let rev = nw.iter().any(|x| x.is("reverse"));
            let a = nw.iter().find_map(|x| cx.angle(s, x)).unwrap_or(0.0);
            set!(offset_rot = (auto, a + if rev { 180.0 } else { 0.0 }))
        }
        "offset-anchor" => {
            if ids == Some("auto") {
                return set!(offset_anchor = None);
            }
            let mut p = P::new(v);
            set!(offset_anchor = Some(cx.position(s, &mut p)?))
        }
        "view-transition-name" => {
            st.will_cb = st.will_cb & !16 | if ids == Some("none") { 0 } else { 16 };
            Some(())
        }
        // Recognised but without effect on a still image
        "cursor" | "user-select" | "-webkit-user-select" | "scroll-behavior" | "touch-action" | "-webkit-font-smoothing" | "caret-color"
        | "overscroll-behavior" | "-webkit-tap-highlight-color" | "overflow-anchor"
        | "print-color-adjust" | "-webkit-print-color-adjust" | "shape-rendering" | "scrollbar-color" | "timeline-scope"
        | "interpolate-size" | "animation-timeline" | "color-adjust" | "speak" | "size" | "page"
        | "overlay" => Some(()),
        _ => None,
    }
}

fn side(n: &str) -> usize {
    match n {
        "top" => 0,
        "right" => 1,
        "bottom" => 2,
        _ => 3,
    }
}
fn brk(name: &str, t: &T) -> Option<BreakK> {
    let k = BreakK::parse(t)?;
    Some(if name.contains("column") {
        match k {
            BreakK::Always => BreakK::Column,
            k => k,
        }
    } else if name.starts_with("page") {
        match k {
            BreakK::Always => BreakK::Page,
            k => k,
        }
    } else {
        k
    })
}
fn box_edge(nw: &[T]) -> Option<(u8, u8)> {
    // 0 auto, 1 text, 2 cap, 3 ex, 4 alphabetic
    let f = |t: &T| {
        Some(match t.ident()? {
            "auto" => 0,
            "text" => 1,
            "cap" => 2,
            "ex" => 3,
            "alphabetic" => 4,
            "ideographic" | "ideographic-ink" => 1,
            _ => return None,
        })
    };
    let a = f(nw.first()?)?;
    Some((a, match nw.get(1) {
        Some(t) => f(t)?,
        None => if a <= 1 { a } else { 1 },
    }))
}
pub fn counter_style_name(t: &T) -> Option<Rc<str>> {
    match t {
        T::Ident(i) => Some(i.clone()),
        T::Str(s) => Some(format!("\0s{s}").into()),
        T::Func(n, a) if &**n == "symbols" => {
            let mut o = String::from("\0y");
            let mut ty = "symbolic".to_string();
            let mut l = vec![];
            for (k, x) in no_ws(a).iter().enumerate() {
                match x {
                    T::Ident(i) if k == 0 => ty = i.to_ascii_lowercase(),
                    T::Str(s) => l.push(s.to_string()),
                    _ => return None,
                }
            }
            let min = match &*ty {
                "cyclic" | "fixed" | "symbolic" => 1,
                "alphabetic" | "numeric" => 2,
                _ => return None,
            };
            if l.len() < min {
                return None;
            }
            o.push_str(&ty);
            for s in l {
                o.push('\0');
                o.push_str(&s)
            }
            Some(o.into())
        }
        _ => None,
    }
}
fn list_type(t: &T) -> Option<ListStyle> {
    Some(match t {
        t if t.is("none") => ListStyle::None,
        T::Ident(i) => ListStyle::Name(i.clone()),
        T::Str(s) => ListStyle::Str(s.clone()),
        T::Func(..) => ListStyle::Name(counter_style_name(t)?),
        _ => return None,
    })
}
pub fn parse_family(v: &[T]) -> Option<Vec<Family>> {
    let mut l = vec![];
    for p in split_comma(v) {
        match p {
            [T::Str(s)] => l.push(Family::Name(s.clone())),
            [T::Ident(i)] => {
                let g = match &*i.to_ascii_lowercase() {
                    "serif" => "serif",
                    "sans-serif" => "sans-serif",
                    "monospace" => "monospace",
                    "cursive" => "cursive",
                    "fantasy" => "fantasy",
                    "system-ui" | "-apple-system" | "blinkmacsystemfont" => "system-ui",
                    "ui-sans-serif" if cfg!(any(not(windows), feature = "linux-fonts")) => "system-ui",
                    // Chromium only knows these three names on Mac
                    "ui-rounded" if cfg!(all(target_os = "macos", not(feature = "linux-fonts"))) => "system-ui",
                    "ui-serif" if cfg!(all(target_os = "macos", not(feature = "linux-fonts"))) => "serif",
                    "ui-monospace" if cfg!(all(target_os = "macos", not(feature = "linux-fonts"))) => "monospace",
                    "math" => "math",
                    // These words do not name a font: the whole declaration is dropped
                    "inherit" | "initial" | "unset" | "revert" | "revert-layer" | "revert-rule" | "default" => return None,
                    _ => {
                        l.push(Family::Name(i.clone()));
                        continue;
                    }
                };
                l.push(Family::Generic(g))
            }
            [] => return None,
            _ => {
                let w: Vec<&str> = p.iter().filter(|x| !matches!(x, T::Ws)).map(|x| x.ident()).collect::<Option<_>>()?;
                l.push(Family::Name(w.join(" ").into()))
            }
        }
    }
    Some(l)
}
fn timing(cx: &Cx, s: &Style, t: &T) -> Option<Timing> {
    Some(match t {
        T::Ident(i) => match &**i {
            "linear" => Timing::Bezier(0.0, 0.0, 1.0, 1.0),
            "ease" => Timing::Bezier(0.25, 0.1, 0.25, 1.0),
            "ease-in" => Timing::Bezier(0.42, 0.0, 1.0, 1.0),
            "ease-out" => Timing::Bezier(0.0, 0.0, 0.58, 1.0),
            "ease-in-out" => Timing::Bezier(0.42, 0.0, 0.58, 1.0),
            "step-start" => Timing::Steps(1, 0),
            "step-end" => Timing::Steps(1, 1),
            _ => return None,
        },
        T::Func(n, a) => {
            let p = split_comma(a);
            match &**n {
                "cubic-bezier" => {
                    let v: Vec<f32> = p.iter().map(|x| x.first().and_then(|t| cx.num(s, t))).collect::<Option<_>>()?;
                    if v.len() != 4 {
                        return None;
                    }
                    Timing::Bezier(v[0], v[1], v[2], v[3])
                }
                "steps" => {
                    let n = cx.int(s, p.first()?.first()?)? as u32;
                    let k = match p.get(1).and_then(|x| x.first()).and_then(|x| x.ident()) {
                        Some("start" | "jump-start") => 0,
                        Some("jump-none") => 2,
                        Some("jump-both") => 3,
                        _ => 1,
                    };
                    Timing::Steps(n, k)
                }
                "linear" => {
                    let mut v: Vec<(f32, Option<f32>)> = vec![];
                    for q in &p {
                        let q = no_ws(q);
                        let y = q.iter().find_map(|t| cx.num(s, t))?;
                        let xs: Vec<f32> = q.iter().filter_map(|t| if let T::Pct(p) = t { Some(p / 100.0) } else { None }).collect();
                        if xs.is_empty() {
                            v.push((y, None))
                        }
                        for x in xs {
                            v.push((y, Some(x)))
                        }
                    }
                    let n = v.len();
                    let l = v.iter().enumerate().map(|(i, x)| (x.1.unwrap_or(i as f32 / (n - 1).max(1) as f32), x.0)).collect();
                    Timing::Linear(Rc::new(l))
                }
                _ => return None,
            }
        }
        _ => return None,
    })
}

fn has_cur(t: &[T]) -> bool {
    t.iter().any(|x| match x {
        T::Func(_, a) => has_cur(a),
        x => x.is("currentcolor"),
    })
}
/// Length brought within Chromium's bounds.
/// The angles of a calculation, written as percentages of a turn.
fn turns(t: &T) -> T {
    match t {
        T::Dim(v, u) => {
            let k = match &*u.to_ascii_lowercase() {
                "deg" => 360.0,
                "grad" => 400.0,
                "rad" => std::f32::consts::TAU,
                "turn" => 1.0,
                _ => return t.clone(),
            };
            T::Pct(v / k * 100.0)
        }
        T::Func(n, a) => T::Func(n.clone(), Rc::new(a.iter().map(turns).collect())),
        T::Block(c, a) => T::Block(*c, Rc::new(a.iter().map(turns).collect())),
        _ => t.clone(),
    }
}
fn far(x: f32) -> f32 {
    x.clamp(-33554400.0, 33554400.0)
}
