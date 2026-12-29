//! Anchor positioning: anchor(), anchor-size(), position-area, fallbacks and visibility.
use crate::boxes::B;
use crate::css::T;
use crate::geom::*;
use crate::layout::*;
use crate::style::*;
use std::rc::Rc;

/// Fragments already placed in the containing block, with their position.
pub type Seen<'a> = &'a dyn Fn() -> Vec<(f32, f32, Rc<Frag>)>;

/// What the anchor changes in the placement of an element.
#[derive(Clone, Copy, Default)]
pub struct Place {
    /// Default anchor, in the container's space
    pub anchor: Option<Rect>,
    /// Chosen position-area: start, center, end bits of each axis
    pub area: Option<(u8, u8)>,
    /// Original containing block, the limit for overflows
    pub limit: Rect,
    pub on: bool,
}

pub fn concerned(b: &Bx) -> bool {
    let s = &b.st;
    !s.anchored.is_empty() || s.pos_area.is_some() || !s.pos_try.0.is_empty() || s.pos_vis != 0 || s.js.k == Al::AnchorCenter || s.as_.k == Al::AnchorCenter
}
use crate::boxes::Bx;

fn tf(f: &Frag) -> H {
    let st = &f.st;
    if !st.has_transform() || matches!(f.k, FK::Inline(..)) {
        return H::ID;
    }
    let (ox, oy) = (st.torigin.0.raw(f.w), st.torigin.1.raw(f.h));
    let mut m = M4::translate(ox, oy, st.torigin.2);
    if let Some(t) = &st.translate {
        m = m.mul(&M4::translate(t.0.raw(f.w), t.1.raw(f.h), t.2))
    }
    if let Some(r) = st.rotate {
        m = m.mul(&M4::rotate(r.0, r.1, r.2, r.3))
    }
    if let Some(s) = st.scale {
        m = m.mul(&M4::scale(s.0, s.1, s.2))
    }
    m.mul(&list_matrix(&st.transform, f.w, f.h)).mul(&M4::translate(-ox, -oy, -st.torigin.2)).h()
}
enum Key<'a> {
    Name(&'a str),
    Node(usize),
}
struct Search<'a, 'b> {
    l: &'a L<'b>,
    key: Key<'a>,
    /// Target element, for the scope of names
    from: Option<usize>,
    skip: u64,
    /// Parent's content, in the space of the visited box
    room: Rect,
    /// (box, rank in the tree, rectangle, visible)
    hit: Option<(u64, usize, Rect, bool)>,
    /// Visited column: only what falls in it counts
    slab: Option<Rect>,
}
impl Search<'_, '_> {
    fn scope(&self, n: Option<usize>, name: &str) -> Option<usize> {
        let mut n = n;
        while let Some(k) = n {
            if let Some(s) = &self.l.c.styles[k] {
                if s.anchor_scope.iter().any(|x| &**x == name || &**x == "all") {
                    return Some(k);
                }
            }
            n = self.l.c.dom.parent(k)
        }
        None
    }
    fn go(&mut self, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: Option<Rect>, top: bool) {
        let st = &f.st;
        let (mut x, mut y) = (x, y);
        let own = !matches!(f.k, FK::Text(_) | FK::Line | FK::Bare | FK::Col(..));
        if own && st.pos == Pos::Relative && !top {
            let o = self.l.rel_offset(st, f.w, None, Wm::Htb, Dir::Ltr);
            x += o.0;
            y += o.1
        }
        let m = m.mul(&H::tr(x, y)).mul(&tf(f));
        let mut clip = clip;
        if let Some(b) = f.bx.as_ref().filter(|b| own && b.id != self.skip) {
            // A block that splits an inline box is also part of it
            let me = b.id;
            for b in b.wrap.iter().chain([b]) {
                let node = b.node.or(b.of);
                let ok = match self.key {
                    Key::Name(n) => b.st.anchor_name.iter().any(|x| &**x == n) && self.scope(node, n) == self.scope(self.from, n),
                    Key::Node(n) => b.node == Some(n),
                };
                if !ok {
                    continue;
                }
                let all = Rect::new(0.0, 0.0, f.w, f.h);
                let all = if b.id == me { all } else if b.st.wm.vertical() { Rect { y: self.room.y, h: self.room.h, ..all } } else { Rect { x: self.room.x, w: self.room.w, ..all } };
                let r = crate::svg::map_rect(&all, &m);
                let r = match self.slab {
                    Some(s) => {
                        let i = Rect { w: (r.r().min(s.r()) - r.x.max(s.x)).max(0.0), h: (r.b().min(s.b()) - r.y.max(s.y)).max(0.0), x: r.x.max(s.x), y: r.y.max(s.y) };
                        // Nothing of this box in this column
                        if r.w > 0.0 && i.w < 0.01 || r.h > 0.0 && i.h < 0.01 || i.x > s.r() - 0.01 || i.y > s.b() - 0.01 || r.r() < s.x || r.b() < s.y {
                            continue;
                        }
                        i
                    }
                    None => r,
                };
                let vis = clip.is_none_or(|c| {
                    let i = r.inter(&c);
                    i.w > 0.0 && i.h > 0.0 || (r.w == 0.0 || r.h == 0.0)
                }) && st.vis == Vis::Visible;
                let rank = node.map(|n| n * 4 + b.of.is_some() as usize * 2).unwrap_or(0);
                self.hit = match self.hit {
                    // Box split into several pieces: merge them
                    Some((id, k, q, v)) if id == b.id || b.node.is_some() && k == rank => Some((id, k, q.union(&r), v || vis)),
                    Some(h) if h.1 > rank => Some(h),
                    _ => Some((b.id, rank, r, vis)),
                }
            }
            if !top && (st.ovx != Overflow::Visible || st.ovy != Overflow::Visible) {
                let r = crate::svg::map_rect(&Rect::new(0.0, 0.0, f.w, f.h).inset(f.bor), &m);
                clip = Some(clip.map(|c| c.inter(&r)).unwrap_or(r))
            }
        }
        let was = self.slab;
        if let FK::Col(_, first, _) = f.k {
            let r = match (st.wm.vertical(), st.wm.flipped()) {
                (false, _) => Rect::new(-1e6, if first { -1e6 } else { 0.0 }, 2e6, f.h + if first { 1e6 } else { 0.0 }),
                (_, false) => Rect::new(if first { -1e6 } else { 0.0 }, -1e6, f.w + if first { 1e6 } else { 0.0 }, 2e6),
                _ => Rect::new(0.0, -1e6, f.w + if first { 1e6 } else { 0.0 }, 2e6),
            };
            let r = crate::svg::map_rect(&r, &m);
            self.slab = Some(was.map_or(r, |s| s.inter(&r)))
        }
        for k in &f.kids {
            let e = [0, 1, 2, 3].map(|i| f.bor[i] + f.pad[i]);
            self.room = Rect::new(0.0, 0.0, f.w, f.h).inset(e).off(-k.x, -k.y);
            self.go(&k.f, k.x, k.y, &m, clip, false)
        }
        self.slab = was
    }
}
/// Side asked of an anchor.
fn side(t: &T, prop: &str, r: &Rect, st: &Style, cwm: Wm, cdir: Dir) -> Option<f32> {
    let hz = matches!(prop, "left" | "right");
    let (a, b) = if hz { (r.x, r.r()) } else { (r.y, r.b()) };
    let rev = |wm: Wm, dir: Dir| {
        let ax = Ax::new(wm, dir);
        if hz { ax.is == 1 || ax.bs == 1 } else { ax.is == 2 || ax.bs == 2 }
    };
    let c = rev(cwm, cdir);
    let own = rev(st.wm, st.dir);
    let pick = |s: bool, r: bool| Some(if s != r { a } else { b });
    match t {
        T::Pct(p) => {
            let (s, e) = if c { (b, a) } else { (a, b) };
            Some(s + (e - s) * p / 100.0)
        }
        t => match &*t.ident()?.to_ascii_lowercase() {
            "left" if hz => Some(a),
            "right" if hz => Some(b),
            "top" if !hz => Some(a),
            "bottom" if !hz => Some(b),
            "start" => pick(true, c),
            "end" => pick(false, c),
            "self-start" => pick(true, own),
            "self-end" => pick(false, own),
            "center" => Some((a + b) / 2.0),
            "inside" => Some(if matches!(prop, "left" | "top") { a } else { b }),
            "outside" => Some(if matches!(prop, "left" | "top") { b } else { a }),
            _ => None,
        },
    }
}
struct Env<'a, 'b> {
    /// Content of the containing block
    room: Rect,
    l: &'a L<'b>,
    b: &'a Bx,
    seen: Seen<'a>,
    cwm: Wm,
    cdir: Dir,
}
impl Env<'_, '_> {
    fn find(&self, key: Key) -> Option<(Rect, bool)> {
        let mut s = Search { l: self.l, key, from: self.b.node.or(self.b.of), skip: self.b.id, room: self.room, hit: None, slab: None };
        for (x, y, f) in (self.seen)() {
            s.room = self.room.off(-x, -y);
            s.go(&f, x, y, &H::ID, None, false)
        }
        s.hit.map(|h| (h.2, h.3))
    }
    /// Place where an overflow stays visible: the whole page if it scrolls.
    fn limit(&self, cb: Rect) -> Rect {
        (self.seen)().iter().filter(|(_, _, f)| f.bx.as_ref().is_some_and(|b| b.root)).fold(self.l.wide.get().map_or(cb, |w| w.union(&cb)), |r, (x, y, f)| r.union(&Rect::new(*x, *y, f.w, f.h)))
    }
    /// Default anchor (position-anchor, or the element that carries the pseudo-element).
    fn default(&self, st: &Style) -> Option<(Rect, bool)> {
        match st.pos_anchor.as_deref() {
            Some("none") => None,
            Some("auto") => self.find(Key::Node(self.b.of?)),
            Some(n) => self.find(Key::Name(n)),
            None if st.pos_area.is_some() || st.js.k == Al::AnchorCenter || st.as_.k == Al::AnchorCenter => self.find(Key::Node(self.b.of?)),
            None => None,
        }
    }
    /// Replaces anchor() and anchor-size() with lengths. None: an anchor is missing, without a fallback value.
    fn subst(&self, t: &[T], prop: &str, cb: &Rect, st: &Style, z: f32) -> Option<Vec<T>> {
        let mut o = vec![];
        for x in t {
            match x {
                T::Func(n, a) if &**n == "anchor" || &**n == "anchor-size" => {
                    let k = a.iter().position(|x| matches!(x, T::Comma));
                    let (args, back) = (&a[..k.unwrap_or(a.len())], k.map(|k| &a[k + 1..]));
                    let args: Vec<&T> = args.iter().filter(|x| !matches!(x, T::Ws)).collect();
                    let name = args.iter().find_map(|t| t.ident().filter(|i| i.starts_with("--")));
                    let arg = args.iter().find(|t| !t.ident().is_some_and(|i| i.starts_with("--")));
                    let r = match name {
                        Some(n) => self.find(Key::Name(n)),
                        None => self.default(st),
                    }
                    .map(|r| r.0);
                    let v = r.and_then(|r| {
                        if &**n == "anchor" {
                            let p = side(arg?, prop, &r, st, self.cwm, self.cdir)?;
                            Some(match prop {
                                "left" => p - cb.x,
                                "right" => cb.r() - p,
                                "top" => p - cb.y,
                                "bottom" => cb.b() - p,
                                _ => return None,
                            })
                        } else {
                            let (cv, sv) = (self.cwm.vertical(), st.wm.vertical());
                            let hz = match arg.and_then(|t| t.ident()) {
                                None => matches!(prop, "width" | "min-width" | "max-width" | "left" | "right" | "margin-left" | "margin-right"),
                                Some("width") => true,
                                Some("height") => false,
                                Some("inline") => !cv,
                                Some("block") => cv,
                                Some("self-inline") => !sv,
                                Some("self-block") => sv,
                                _ => return None,
                            };
                            Some(if hz { r.w } else { r.h })
                        }
                    });
                    match (v, back) {
                        (Some(v), _) => o.push(T::Dim(v / z, "px".into())),
                        (None, Some(b)) => o.extend(self.subst(crate::css::trim(b), prop, cb, st, z)?),
                        _ => return None,
                    }
                }
                T::Func(n, a) => o.push(T::Func(n.clone(), Rc::new(self.subst(a, prop, cb, st, z)?))),
                T::Block(c, a) => o.push(T::Block(*c, Rc::new(self.subst(a, prop, cb, st, z)?))),
                x => o.push(x.clone()),
            }
        }
        Some(o)
    }
    /// Style and containing block once the anchors are known.
    fn resolve(&self, st: &Rc<Style>, cb: Rect) -> (Rc<Style>, Rect, Place) {
        let mut st = st.clone();
        let d = self.default(&st);
        let mut p = Place { anchor: d.map(|d| d.0), area: None, limit: self.limit(cb), on: true };
        let mut nb = cb;
        if let (Some((x, y)), Some((a, _))) = (st.pos_area.map(|p| (p.0 & 7, p.1 & 7)), d) {
            let cut = |k: u8, c0: f32, c1: f32, a0: f32, a1: f32| {
                let e = [c0.min(a0), a0, a1, c1.max(a1)];
                let lo = k.trailing_zeros() as usize;
                let hi = 8 - k.leading_zeros() as usize;
                (e[lo.min(2)], e[hi.clamp(1, 3)])
            };
            let (x0, x1) = cut(x, cb.x, cb.r(), a.x, a.r());
            let (y0, y1) = cut(y, cb.y, cb.b(), a.y, a.b());
            nb = Rect::new(x0, y0, x1 - x0, y1 - y0);
            p.area = Some((x, y))
        }
        if !st.anchored.is_empty() {
            let mut s = (*st).clone();
            let l = std::mem::take(&mut s.anchored);
            for (n, t) in l.iter() {
                let v = self.subst(t, n, &nb, &st, s.zoom);
                self.l.c.set(&mut s, n, v.as_deref().unwrap_or(&[T::Ident("unset".into())]))
            }
            st = Rc::new(s)
        }
        (st, nb, p)
    }
}
/// Swaps the two sides of an axis, or the two axes.
fn flip(st: &Style, how: &str, cv: bool) -> Style {
    let mut s = st.clone();
    let (x, y) = match how {
        "flip-x" => (true, false),
        "flip-y" => (false, true),
        "flip-inline" => (!cv, cv),
        "flip-block" => (cv, !cv),
        _ => (false, false),
    };
    let bits = |b: u8| (b & 2) | (b & 1) << 2 | (b >> 2 & 1);
    fn names(t: &[T], m: &dyn Fn(&str) -> Option<&'static str>, pct: bool) -> Vec<T> {
        t.iter()
            .map(|x| match x {
                T::Ident(i) => m(i).map(|v| T::Ident(v.into())).unwrap_or(x.clone()),
                T::Pct(p) if pct => T::Pct(100.0 - p),
                T::Func(n, a) => T::Func(n.clone(), Rc::new(names(a, m, &**n == "anchor"))),
                x => x.clone(),
            })
            .collect()
    }
    let mut map = |f: &dyn Fn(&str) -> Option<&'static str>, pct: &dyn Fn(&str) -> bool| {
        s.anchored = Rc::new(s.anchored.iter().map(|(n, t)| (f(n).map(|v| v.into()).unwrap_or(n.clone()), Rc::new(if pct(n) { names(t, f, false) } else { t.to_vec() }))).collect())
    };
    let swap_al = |a: &mut Align| {
        a.k = match a.k {
            Al::Start => Al::End,
            Al::End => Al::Start,
            Al::SelfStart => Al::SelfEnd,
            Al::SelfEnd => Al::SelfStart,
            Al::FlexStart => Al::FlexEnd,
            Al::FlexEnd => Al::FlexStart,
            Al::Left => Al::Right,
            Al::Right => Al::Left,
            k => k,
        }
    };
    if x {
        map(&|n| Some(match n { "left" => "right", "right" => "left", "margin-left" => "margin-right", "margin-right" => "margin-left", "start" => "end", "end" => "start", "self-start" => "self-end", "self-end" => "self-start", _ => return None }), &|n| n == "left" || n == "right");
        s.inset.swap(1, 3);
        s.margin.swap(1, 3);
        s.pos_area = s.pos_area.map(|p| (bits(p.0), p.1));
        swap_al(if cv { &mut s.as_ } else { &mut s.js })
    }
    if y {
        let mut map = |f: &dyn Fn(&str) -> Option<&'static str>, pct: &dyn Fn(&str) -> bool| {
            s.anchored = Rc::new(s.anchored.iter().map(|(n, t)| (f(n).map(|v| v.into()).unwrap_or(n.clone()), Rc::new(if pct(n) { names(t, f, false) } else { t.to_vec() }))).collect())
        };
        map(&|n| Some(match n { "top" => "bottom", "bottom" => "top", "margin-top" => "margin-bottom", "margin-bottom" => "margin-top", "start" => "end", "end" => "start", "self-start" => "self-end", "self-end" => "self-start", _ => return None }), &|n| n == "top" || n == "bottom");
        s.inset.swap(0, 2);
        s.margin.swap(0, 2);
        s.pos_area = s.pos_area.map(|p| (p.0, bits(p.1)));
        swap_al(if cv { &mut s.js } else { &mut s.as_ })
    }
    if how == "flip-start" {
        // Mirror around the diagonal
        let f = |n: &str| Some(match n { "left" => "top", "top" => "left", "right" => "bottom", "bottom" => "right", "width" => "height", "height" => "width", "margin-left" => "margin-top", "margin-top" => "margin-left", "margin-right" => "margin-bottom", "margin-bottom" => "margin-right", "min-width" => "min-height", "min-height" => "min-width", "max-width" => "max-height", "max-height" => "max-width", _ => return None });
        s.anchored = Rc::new(s.anchored.iter().map(|(n, t)| (f(n).map(|v| v.into()).unwrap_or(n.clone()), Rc::new(names(t, &f, false)))).collect());
        s.inset.swap(0, 3);
        s.inset.swap(1, 2);
        s.margin.swap(0, 3);
        s.margin.swap(1, 2);
        std::mem::swap(&mut s.width, &mut s.height);
        std::mem::swap(&mut s.min_w, &mut s.min_h);
        std::mem::swap(&mut s.max_w, &mut s.max_h);
        std::mem::swap(&mut s.js, &mut s.as_);
        s.pos_area = s.pos_area.map(|p| (p.1, p.0))
    }
    s
}

/// position-area as physical sides: start, center, end bits on x then on y (128: already done).
fn area(p: (u8, u8), own: (Wm, Dir), cb: (Wm, Dir)) -> (u8, u8) {
    if p.0 & 128 != 0 {
        return (p.0 & 7, p.1 & 7);
    }
    let v = cb.0.vertical();
    let kind = |p: u8| p >> 3 & 7;
    // 0: x axis, 1: y axis
    let axis = |p: u8| match kind(p) {
        1 | 5 => Some(0),
        2 | 6 => Some(1),
        3 => Some(v as u8),
        4 => Some(!v as u8),
        _ => None,
    };
    let (ax, ay) = (axis(p.0), axis(p.1));
    // Without an axis: block then inline
    let first = ax.unwrap_or(ay.map_or(!v as u8, |a| 1 - a));
    let one = |p: u8, ax: u8| -> u8 {
        let b = p & 7;
        if matches!(kind(p), 1 | 2) || b & 5 == 5 || b & 5 == 0 {
            return b;
        }
        let w = if p & 64 != 0 { own } else { cb };
        let a = Ax::new(w.0, w.1);
        let far = if ax == 0 { a.is == 1 || a.bs == 1 } else { a.is == 2 || a.bs == 2 };
        if far { b & 2 | (b & 1) << 2 | (b & 4) >> 2 } else { b }
    };
    let (f, s) = (one(p.0, first), one(p.1, 1 - first));
    if first == 0 { (f, s) } else { (s, f) }
}
/// Places an element that uses anchors. None: it must not be seen.
pub fn absolute(l: &L, o: &Oof, cb: Rect, cst: &Style, seen: Seen) -> Option<(f32, f32, Rc<Frag>)> {
    let base = &o.bx;
    let px = |i: usize| if let LP::Px(v) = &cst.padding[i] { *v } else { 0.0 };
    let room = Rect::new(cb.x + px(3), cb.y + px(0), cb.w - px(1) - px(3), cb.h - px(0) - px(2));
    let e = Env { room, l, b: base, seen, cwm: cst.wm, cdir: cst.dir };
    let cv = cst.wm.vertical();
    let mk = |s: Rc<Style>, k: usize| -> B {
        let mut x = crate::boxes::clone(base);
        x.st = s;
        x.id |= (k as u64 + 1) << 43;
        Rc::new(x)
    };
    let flat = |s: &mut Style| s.pos_area = s.pos_area.map(|p| {
        let r = area(p, (s.wm, s.dir), (cst.wm, cst.dir));
        (r.0 | 128, r.1)
    });
    let raw = base.st.clone();
    let mut first = raw.clone();
    if raw.pos_area.is_some() {
        flat(Rc::make_mut(&mut first))
    }
    let mut opts: Vec<Rc<Style>> = vec![first];
    for t in base.st.pos_try.0.iter() {
        let mut s = (*base.st).clone();
        for x in t.iter() {
            match &**x {
                n if n.starts_with("--") => l.c.fallback(&mut s, n, base.node.or(base.of)),
                n if n.starts_with("flip-") => {
                    flat(&mut s);
                    s = flip(&s, n, cv);
                    s.pos_area = s.pos_area.map(|p| (p.0 | 128, p.1))
                }
                n => l.c.set(&mut s, "position-area", &n.split(' ').flat_map(|w| [T::Ident(w.into()), T::Ws]).collect::<Vec<_>>()),
            }
        }
        flat(&mut s);
        opts.push(Rc::new(s))
    }
    let mut r = vec![];
    for (i, s) in opts.iter().enumerate() {
        let (st, nb, p) = e.resolve(s, cb);
        let g = |i: usize, b: f32| if let Size::Len(l) = &st.inset[i] { l.raw(b) } else { 0.0 };
        let room = (nb.w - g(1, nb.w) - g(3, nb.w), nb.h - g(0, nb.h) - g(2, nb.h));
        r.push((i, st, nb, p, room))
    }
    let key = |x: &(f32, f32)| match base.st.pos_try.1 {
        1 => x.0,
        2 => x.1,
        3 => if cv { x.1 } else { x.0 },
        4 => if cv { x.0 } else { x.1 },
        _ => 0.0,
    };
    if base.st.pos_try.1 > 0 {
        r.sort_by(|a, b| key(&b.4).partial_cmp(&key(&a.4)).unwrap())
    }
    let only = r.len() == 1;
    let mut first = None;
    for (i, st, nb, p, _) in r {
        let b = mk(st.clone(), i);
        let (x, y, f, fits) = l.place_abs(&b, o, nb, cst, &p);
        // Drawing order follows the original number
        let mut f = Rc::try_unwrap(dup(&f)).ok().unwrap();
        let mut own = crate::boxes::clone(base);
        own.st = st.clone();
        f.bx = Some(Rc::new(own));
        let f = Rc::new(f);
        if fits || only {
            return (fits || base.st.pos_vis & 1 == 0).then_some(()).and_then(|_| visible(&e, &st, &opts[i])).map(|_| (x, y, f));
        }
        if i == 0 {
            first = Some((x, y, f, st))
        }
    }
    let (x, y, f, st) = first?;
    (base.st.pos_vis & 1 == 0).then_some(()).and_then(|_| visible(&e, &st, &opts[0])).map(|_| (x, y, f))
}
/// position-visibility: anchors-visible (default) and anchors-valid.
fn visible(e: &Env, st: &Style, raw: &Style) -> Option<()> {
    let v = st.pos_vis;
    if v & 8 != 0 {
        return Some(());
    }
    let d = e.default(st);
    // The default anchor only counts if something refers to it
    fn uses(t: &[T]) -> bool {
        t.iter().any(|t| match t {
            T::Func(n, a) if &**n == "anchor" || &**n == "anchor-size" => {
                let k = a.iter().position(|x| matches!(x, T::Comma)).unwrap_or(a.len());
                !a[..k].iter().any(|t| t.ident().is_some_and(|i| i.starts_with("--"))) || uses(&a[k..])
            }
            T::Func(_, a) | T::Block(_, a) => uses(a),
            _ => false,
        })
    }
    if v & 4 != 0 && d.is_none() && (raw.pos_area.is_some() || raw.js.k == Al::AnchorCenter || raw.as_.k == Al::AnchorCenter || raw.anchored.iter().any(|a| uses(&a.1))) {
        return None;
    }
    if (v == 0 || v & 2 != 0) && d.is_some_and(|d| !d.1) {
        return None;
    }
    Some(())
}
