//! What an open page says about itself: place of each letter and computed values of the styles.
use crate::maths::Maths;
use crate::color::Hue;
use crate::color::{Color, Sp};
use crate::fonts::{SFont, Seg};
use crate::geom::{H, Rect};
use crate::layout::L;
use crate::paint::Written;
use crate::raster::{Clip, Layer};
use crate::inline::central;
use crate::text::{Glyphs, axes, line_h, outline, place};
use crate::css::to_text;
use crate::layout::{Frag, FK};
use crate::style::*;
use crate::svg::{Laid, Run};
use std::rc::Rc;

/// A piece of text on one line.
#[derive(Clone, Debug, PartialEq)]
pub struct TextLine {
    /// Text node; on an empty line, the `<br>` or the element without text
    pub node: usize,
    /// Characters of the node, counted as in the document
    pub from: u32,
    pub to: u32,
    /// Place before transforms: x, y, width, height
    pub rect: [f32; 4],
    /// From the space of `rect` to the page
    pub matrix: [f32; 9],
    /// Edge before each character, then the final edge, from the start of `rect`
    pub xs: Vec<f32>,
    /// Right to left: `xs` decreases
    pub rtl: bool,
    /// Vertical writing: `xs` counts downwards
    pub vertical: bool,
}

/// Edges of a piece, before each character of the node from `from` to `to`.
pub(crate) fn edges(f: &Frag) -> Option<(u32, u32, u32, Vec<f32>, bool)> {
    let FK::Text(t) = &f.k else { return None };
    let bx = f.bx.as_ref().filter(|b| b.src.0 != u32::MAX)?;
    let (a, b) = t.at;
    if b <= a {
        return None;
    }
    let w = *t.pos.last()?;
    // Start of each cluster of characters, in text order
    let mut g: Vec<(u32, f32, f32)> = vec![];
    for (x, p) in t.gl.iter().zip(t.pos.iter()).filter(|(x, _)| (a..b).contains(&x.cl)) {
        match g.iter_mut().rev().take(4).find(|k| k.0 == x.cl) {
            Some(k) => (k.1, k.2) = (k.1.min(*p), k.2.max(p + x.adv)),
            None => g.push((x.cl, *p, p + x.adv)),
        }
    }
    g.sort_by_key(|k| k.0);
    // Edge before each character of the line
    let start = if t.rtl { w } else { 0.0 };
    let mut e = vec![start; (b - a) as usize + 1];
    let mut last = start;
    for (i, k) in g.iter().enumerate() {
        let end = g.get(i + 1).map_or(b, |n| n.0);
        let steps = steps(&t.text[k.0 as usize..end as usize]);
        let n = *steps.last().unwrap() as f32;
        for (j, s) in steps.iter().enumerate() {
            let q = *s as f32 / n;
            last = if t.rtl { k.2 - (k.2 - k.1) * q } else { k.1 + (k.2 - k.1) * q };
            e[(k.0 - a) as usize + j] = last
        }
    }
    if g.is_empty() {
        last = start
    }
    e[(b - a) as usize] = last;
    // To the numbers of the node: collapsed spaces keep the previous edge
    let (from, to) = (t.text.from(a), t.text.from(b - 1) + 1);
    let mut xs = Vec::with_capacity((to - from) as usize + 1);
    for i in a..b {
        let s = t.text.from(i).saturating_sub(from) as usize;
        let prev = e[(i - a) as usize];
        while xs.len() < s {
            xs.push(prev)
        }
        if xs.len() == s {
            xs.push(prev)
        }
    }
    xs.push(last);
    Some((bx.src.0, from, to, xs, t.rtl))
}
/// Edges of a letter of `n` characters of the document, distributed among those it shows.
pub(crate) fn spread(text: &str, w: f32, n: usize, rtl: bool) -> Vec<f32> {
    let c: Vec<char> = text.chars().collect();
    let s = steps(&c);
    let all = *s.last().unwrap() as f32;
    (0..=n).map(|i| s.get(i).map_or(w, |k| w * *k as f32 / all)).map(|x| if rtl { w - x } else { x }).collect()
}
/// Number of visible characters before each character of a cluster, then in all (at least one).
fn steps(t: &[char]) -> Vec<u32> {
    if t.len() < 2 {
        return vec![0, 1];
    }
    let s: String = t.iter().collect();
    let cut: Vec<usize> = icu_segmenter::GraphemeClusterSegmenter::new().segment_str(&s).collect();
    let mut o: Vec<u32> = s.char_indices().map(|(i, _)| cut.iter().filter(|c| **c > 0 && **c <= i).count() as u32).collect();
    // In the middle of a composed letter: its end edge
    for (k, (i, _)) in s.char_indices().enumerate() {
        if !cut.contains(&i) {
            o[k] += 1
        }
    }
    o.push((cut.len() as u32 - 1).max(1));
    o
}
/// The piece of the document that an element shows.
pub(crate) fn find(f: &Rc<Frag>, n: usize) -> Option<Rc<Frag>> {
    if f.bx.as_ref().is_some_and(|b| b.node == Some(n)) && matches!(f.k, FK::Box | FK::Repl | FK::Inline(..) | FK::Bare) {
        return Some(f.clone());
    }
    f.kids.iter().find_map(|k| find(&k.f, n))
}

// ---------------------------------------------------------------- styles
/// Six digits at most, without useless zeros.
fn num(v: f32) -> String {
    if v == 0.0 || !v.is_finite() {
        return if v.is_nan() { "none".into() } else if v == 0.0 { "0".into() } else if v > 0.0 { "infinity".into() } else { "-infinity".into() };
    }
    let d = (5 - v.abs().log10_().floor() as i32).clamp(0, 10) as usize;
    let s = format!("{v:.d$}");
    let s = if s.contains('.') { s.trim_end_matches('0').trim_end_matches('.') } else { &s };
    if s == "-0" { "0".into() } else { s.into() }
}
thread_local! {
    /// `zoom` of the element read: lengths are told without it
    static ZOOM: std::cell::Cell<f32> = const { std::cell::Cell::new(1.0) };
}
fn px(v: f32) -> String {
    num(v / ZOOM.get()) + "px"
}
fn lp(l: &LP) -> String {
    match l {
        LP::Px(v) => px(*v),
        LP::Pct(v) => num(*v) + "%",
        LP::Calc(c) => {
            // A sum is written in two parts; a min() or a clamp() too, at both ends
            let (a, b) = (c.eval(0.0), c.eval(100.0));
            let k = b - a;
            format!("calc({}% {} {})", num(k), if a < 0.0 { '-' } else { '+' }, px(a.abs()))
        }
    }
}
fn size(s: &Size, none: bool) -> String {
    match s {
        Size::Auto => "auto".into(),
        Size::None => if none { "none".into() } else { "auto".into() },
        Size::Min => "min-content".into(),
        Size::Max => "max-content".into(),
        Size::Fit => "fit-content".into(),
        Size::FitLen(l) => format!("fit-content({})", lp(l)),
        Size::Stretch => "stretch".into(),
        Size::Content => "content".into(),
        Size::Len(l) => lp(l),
        Size::CalcSize(b, t) => format!("calc-size({}, {})", size(b, none), to_text(t)),
    }
}
pub(crate) fn color(c: &Color) -> String {
    let n = |v: f32| if v.is_nan() { "none".into() } else { num((v * 1e5).round() / 1e5) };
    let tail = |a: f32| if a == 1.0 { String::new() } else { format!(" / {}", n(a)) };
    let [x, y, z] = c.c;
    let name = match c.s {
        Sp::Legacy | Sp::Hsl | Sp::Hwb => {
            let [r, g, b, _] = c.to(Sp::Srgb).c.map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8).into_iter().chain([0]).collect::<Vec<_>>()[..] else { return String::new() };
            // Opacity is written with two digits when they are enough to get the byte back
            let a = c.a.clamp(0.0, 1.0);
            let byte = (a * 255.0).round();
            let two = (byte / 255.0 * 100.0).round() / 100.0;
            let a = if (two * 255.0).round() == byte { two } else { (byte / 255.0 * 1000.0).round() / 1000.0 };
            return if byte == 255.0 { format!("rgb({r}, {g}, {b})") } else { format!("rgba({r}, {g}, {b}, {})", num(a)) };
        }
        Sp::Lab | Sp::Lch | Sp::Oklab | Sp::Oklch => {
            let f = match c.s {
                Sp::Lab => "lab",
                Sp::Lch => "lch",
                Sp::Oklab => "oklab",
                _ => "oklch",
            };
            return format!("{f}({} {} {}{})", n(x), n(y), n(z), tail(c.a));
        }
        Sp::Srgb => "srgb",
        Sp::SrgbLinear => "srgb-linear",
        Sp::P3 => "display-p3",
        Sp::P3Linear => "display-p3-linear",
        Sp::A98 => "a98-rgb",
        Sp::Prophoto => "prophoto-rgb",
        Sp::Rec2020 => "rec2020",
        Sp::XyzD50 => "xyz-d50",
        Sp::XyzD65 => "xyz-d65",
    };
    format!("color({name} {} {} {}{})", n(x), n(y), n(z), tail(c.a))
}
fn join<T>(v: &[T], sep: &str, f: impl Fn(&T) -> String) -> String {
    if v.is_empty() { "none".into() } else { v.iter().map(f).collect::<Vec<_>>().join(sep) }
}
/// Four sides, written in the shortest way.
fn four(v: [String; 4]) -> String {
    let [t, r, b, l] = v;
    if r != l {
        format!("{t} {r} {b} {l}")
    } else if t != b {
        format!("{t} {r} {b}")
    } else if t != r {
        format!("{t} {r}")
    } else {
        t
    }
}
fn two(a: String, b: String) -> String {
    if a == b { a } else { format!("{a} {b}") }
}
fn quote(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}
fn align(a: &Align, normal: &str) -> String {
    let k = match a.k {
        Al::Normal => normal,
        Al::Auto => "auto",
        Al::Stretch => "stretch",
        Al::Start => "start",
        Al::End => "end",
        Al::FlexStart => "flex-start",
        Al::FlexEnd => "flex-end",
        Al::SelfStart => "self-start",
        Al::SelfEnd => "self-end",
        Al::Center => "center",
        Al::Left => "left",
        Al::Right => "right",
        Al::Baseline => "baseline",
        Al::LastBaseline => "last baseline",
        Al::Between => "space-between",
        Al::Around => "space-around",
        Al::Evenly => "space-evenly",
        Al::AnchorCenter => "anchor-center",
    };
    if a.safe { format!("safe {k}") } else { k.into() }
}
fn shadow(s: &Shadow, spread: bool) -> String {
    let mut o = format!("{} {} {} {}", color(&s.color), px(s.x), px(s.y), px(s.blur));
    if spread {
        o += &format!(" {}", px(s.spread))
    }
    if s.inset {
        o += " inset"
    }
    o
}
fn extent(e: &Extent) -> String {
    match e {
        Extent::ClosestSide => "closest-side".into(),
        Extent::FarthestSide => "farthest-side".into(),
        Extent::ClosestCorner => "closest-corner".into(),
        Extent::FarthestCorner => "farthest-corner".into(),
        Extent::Len(l) => lp(l),
    }
}
fn image(i: &Img) -> String {
    match i {
        Img::None => "none".into(),
        Img::Url(u) => format!("url({})", quote(u.trim_end_matches('\0'))),
        Img::Color(c) => format!("image({})", color(c)),
        Img::Dense(i, d) => format!("image-set({} {}dppx)", image(i), num(*d)),
        Img::CrossFade(v) => format!("cross-fade({})", v.iter().map(|x| format!("{} {}%", image(&x.0), num(x.1 * 100.0))).collect::<Vec<_>>().join(", ")),
        Img::Grad(g) => {
            let at = |p: &(LP, LP)| if matches!(p, (LP::Pct(a), LP::Pct(b)) if *a == 50.0 && *b == 50.0) { String::new() } else { format!("at {} {}", lp(&p.0), lp(&p.1)) };
            let mut cone = false;
            let (n, head) = match &g.kind {
                GKind::Angle(a) if *a == 180.0 => ("linear", String::new()),
                GKind::Angle(a) => ("linear", num(*a) + "deg"),
                GKind::Corner(x, y) => ("linear", format!("to {}{}", if *y > 0.0 { "bottom" } else { "top" }, if *x > 0.0 { " right" } else { " left" })),
                GKind::Radial(circle, a, b, p) => {
                    let s = if *circle { if matches!(a, Extent::FarthestCorner) { "circle ".into() } else { format!("circle {} ", extent(a)) } } else if matches!(a, Extent::Len(_)) { format!("{} {} ", extent(a), extent(b)) } else if matches!(a, Extent::FarthestCorner) { String::new() } else { extent(a) + " " };
                    ("radial", s + &at(p))
                }
                GKind::Conic(a, p) => {
                    cone = true;
                    ("conic", if *a == 0.0 { at(p) } else { format!("from {}deg {}", num(*a), at(p)) })
                }
            };
            let stop = |s: &Stop| {
                let p = s.pos.as_ref().map(|p| match p {
                    LP::Pct(v) if cone => num(*v) + "%",
                    p => lp(p),
                });
                match (&s.color, p) {
                    (Some(c), Some(p)) => format!("{} {p}", color(c)),
                    (Some(c), None) => color(c),
                    (None, p) => p.unwrap_or_default(),
                }
            };
            // The mixing space, only if it is not the one the colours give by themselves
            let legacy = g.stops.iter().filter_map(|s| s.color).all(|c| c.s == Sp::Legacy);
            let mut head = head;
            if g.hue != Hue::Shorter || if legacy { !matches!(g.space, Sp::Srgb | Sp::Legacy) } else { g.space != Sp::Oklab } {
                let hue = match g.hue {
                    Hue::Shorter => "",
                    Hue::Longer => " longer hue",
                    Hue::Increasing => " increasing hue",
                    Hue::Decreasing => " decreasing hue",
                };
                let space = match g.space {
                    Sp::Srgb | Sp::Legacy => "srgb",
                    Sp::SrgbLinear => "srgb-linear",
                    Sp::P3 => "display-p3",
                    Sp::P3Linear => "display-p3-linear",
                    Sp::A98 => "a98-rgb",
                    Sp::Prophoto => "prophoto-rgb",
                    Sp::Rec2020 => "rec2020",
                    Sp::XyzD50 => "xyz-d50",
                    Sp::XyzD65 => "xyz-d65",
                    Sp::Lab => "lab",
                    Sp::Lch => "lch",
                    Sp::Oklab => "oklab",
                    Sp::Oklch => "oklch",
                    Sp::Hsl => "hsl",
                    Sp::Hwb => "hwb",
                };
                head = head.trim().into();
                head = format!("{}{}in {space}{hue}", head, if head.is_empty() { "" } else { " " })
            }
            let mut v = vec![];
            if !head.trim().is_empty() {
                v.push(head.trim().to_string())
            }
            v.extend(g.stops.iter().map(stop));
            format!("{}{n}-gradient({})", if g.repeating { "repeating-" } else { "" }, v.join(", "))
        }
    }
}
/// A clipping shape. `shape()` only gives its commands, without their words.
fn shape(s: &Shape) -> String {
    let at = |p: &Option<(LP, LP)>| p.as_ref().map_or(String::new(), |p| format!("at {} {}", lp(&p.0), lp(&p.1)));
    let ext = |e: &Extent| if *e == Extent::ClosestSide { String::new() } else { extent(e) + " " };
    let rule = |even: bool| if even { "evenodd, " } else { "" };
    match s {
        Shape::Inset(v, r) => {
            let (a, b) = (four([0, 1, 2, 3].map(|i| lp(&r[i].0))), four([0, 1, 2, 3].map(|i| lp(&r[i].1))));
            let round = if r.iter().all(|r| r.0.is_zero() && r.1.is_zero()) { String::new() } else if a == b { format!(" round {a}") } else { format!(" round {a} / {b}") };
            format!("inset({}{round})", four([0, 1, 2, 3].map(|i| lp(&v[i]))))
        }
        Shape::Circle(e, p) => format!("circle({})", (ext(e) + &at(p)).trim()),
        Shape::Ellipse(a, b, p) => {
            let e = if (a, b) == (&Extent::ClosestSide, &Extent::ClosestSide) { String::new() } else { format!("{} {} ", extent(a), extent(b)) };
            format!("ellipse({})", (e + &at(p)).trim())
        }
        Shape::Polygon(e, v, r) => format!("polygon({}{}{})", rule(*e), if r.is_zero() { String::new() } else { format!("round {}, ", lp(r)) }, v.iter().map(|p| format!("{} {}", lp(&p.0), lp(&p.1))).collect::<Vec<_>>().join(", ")),
        Shape::Path(e, d, _) => format!("path({}{})", rule(*e), quote(d)),
        Shape::Cmds(e, v) => format!("shape({}{})", rule(*e), v.iter().map(|c| format!("{} {}", c.0, c.1.iter().map(lp).collect::<Vec<_>>().join(" "))).collect::<Vec<_>>().join(", ")),
    }
}
/// Shape of a corner: kept as an exponent, written as a power of two.
fn curve(v: f32) -> String {
    let k = v.log2_();
    format!("superellipse({})", if k.is_infinite() || k.abs() > 40.0 { if k > 0.0 { "infinity".into() } else { "-infinity".into() } } else { num((k * 1e4).round() / 1e4) })
}
fn repeat(r: &(Rep, Rep)) -> String {
    let n = |r: Rep| match r {
        Rep::Repeat => "repeat",
        Rep::No => "no-repeat",
        Rep::Space => "space",
        Rep::Round => "round",
    };
    match r {
        (Rep::Repeat, Rep::No) => "repeat-x".into(),
        (Rep::No, Rep::Repeat) => "repeat-y".into(),
        (a, b) => two(n(*a).into(), n(*b).into()),
    }
}
fn bg_size(s: &BgSize) -> String {
    let l = |l: &Option<LP>| l.as_ref().map_or("auto".into(), lp);
    match s {
        BgSize::Cover => "cover".into(),
        BgSize::Contain => "contain".into(),
        BgSize::Len(a, None) => l(a),
        BgSize::Len(a, b) => format!("{} {}", l(a), l(b)),
    }
}
fn filters(v: &[Filter]) -> String {
    join(v, " ", |f| match f {
        Filter::Blur(v) => format!("blur({})", px(*v)),
        Filter::Brightness(v) => format!("brightness({})", num(*v)),
        Filter::Contrast(v) => format!("contrast({})", num(*v)),
        Filter::Grayscale(v) => format!("grayscale({})", num(*v)),
        Filter::Hue(v) => format!("hue-rotate({}deg)", num(*v)),
        Filter::Invert(v) => format!("invert({})", num(*v)),
        Filter::Opacity(v) => format!("opacity({})", num(*v)),
        Filter::Saturate(v) => format!("saturate({})", num(*v)),
        Filter::Sepia(v) => format!("sepia({})", num(*v)),
        Filter::Drop(s) => format!("drop-shadow({})", shadow(s, false)),
        Filter::Url(u) => format!("url({})", quote(u)),
    })
}
fn track(t: &Track) -> String {
    let one = |s: &Ts| match s {
        Ts::Auto => "auto".into(),
        Ts::Min => "min-content".into(),
        Ts::Max => "max-content".into(),
        Ts::Len(l) => lp(l),
        Ts::Fr(v) => num(*v) + "fr",
    };
    if let Some(l) = &t.fit {
        return format!("fit-content({})", lp(l));
    }
    if t.min == t.max || matches!((&t.min, &t.max), (Ts::Auto, Ts::Fr(_))) { one(&t.max) } else { format!("minmax({}, {})", one(&t.min), one(&t.max)) }
}
fn template(v: &[Tl]) -> String {
    join(v, " ", |t| match t {
        Tl::Names(n) => format!("[{}]", n.iter().map(|x| &**x).collect::<Vec<_>>().join(" ")),
        Tl::Track(t) => track(t),
        Tl::Repeat(n, v) => format!("repeat({}, {})", match n { 0 => "auto-fill".into(), -1 => "auto-fit".into(), n => n.to_string() }, template(v)),
    })
}
fn grid(t: &Template) -> String {
    if t.subgrid {
        return if t.list.is_empty() { "subgrid".into() } else { format!("subgrid {}", template(&t.list)) };
    }
    template(&t.list)
}
fn line(l: &GridLine) -> String {
    if l.is_auto() {
        return "auto".into();
    }
    let mut v = vec![];
    if l.span {
        v.push("span".to_string())
    }
    if l.n != 0 && !(l.span && l.n == 1 && l.name.is_some()) {
        v.push(l.n.to_string())
    }
    v.extend(l.name.iter().map(|n| n.to_string()));
    v.join(" ")
}
const SIDES: [&str; 4] = ["top", "right", "bottom", "left"];

/// Computed value of a property, written as `getComputedStyle` does. `f`: the box, for the real sizes.
pub(crate) fn value(st: &Style, f: Option<&Frag>, name: &str) -> Option<String> {
    ZOOM.set(if st.zoom > 0.0 { st.zoom } else { 1.0 });
    if name.starts_with("--") {
        return st.vars.get(name).map(|t| to_text(t).trim().into());
    }
    let cur = |c: &Option<Color>| color(c.as_ref().unwrap_or(&st.color));
    let sides = |g: &dyn Fn(usize) -> String| four([0, 1, 2, 3].map(g));
    let inline = f.is_some_and(|f| matches!(f.k, FK::Inline(..)));
    // A real size, edges removed if the box is measured by its content
    let used = |s: &Size, wide: bool| match f.filter(|_| !inline) {
        Some(f) => {
            let i = if wide { [1, 3] } else { [0, 2] };
            let e: f32 = if st.border_box { 0.0 } else { i.iter().map(|k| f.bor[*k] + f.pad[*k]).sum() };
            px((if wide { f.w } else { f.h } - e).max(0.0))
        }
        None => size(s, false),
    };
    let pad = |i: usize| match f {
        Some(f) if matches!(f.k, FK::Box | FK::Repl) || st.padding[i].has_pct() => px(f.pad[i]),
        _ => lp(&st.padding[i]),
    };
    let gap = |g: &Option<LP>| g.as_ref().map_or("normal".into(), lp);
    let bor = |b: &Border| px(b.width());
    // border-top-width, margin-left, ...
    if let Some((k, i)) = SIDES.iter().enumerate().find_map(|(i, s)| {
        let r = name.strip_prefix("margin-").filter(|x| x == s).map(|_| "margin");
        let r = r.or(name.strip_prefix("padding-").filter(|x| x == s).map(|_| "padding"));
        let r = r.or(name.strip_prefix("border-").and_then(|x| x.strip_prefix(s)).filter(|x| matches!(*x, "" | "-width" | "-style" | "-color")));
        r.or((name == *s).then_some("inset")).map(|r| (r, i))
    }) {
        let b = &st.border[i];
        return Some(match k {
            "margin" => size(&st.margin[i], false),
            "padding" => pad(i),
            "inset" => size(&st.inset[i], false),
            "-width" => bor(b),
            "-style" => b.s.name().into(),
            "-color" => cur(&b.c),
            _ => format!("{} {} {}", bor(b), b.s.name(), cur(&b.c)),
        });
    }
    let radius = |i: usize| two(lp(&st.radius[i].0), lp(&st.radius[i].1));
    let bg = |f: &dyn Fn(&BgLayer) -> String| if st.bg.is_empty() { f(&BgLayer::default()) } else { st.bg.iter().map(f).collect::<Vec<_>>().join(", ") };
    let deco = || {
        let v: Vec<&str> = [(st.deco.under, "underline"), (st.deco.over, "overline"), (st.deco.through, "line-through")].iter().filter(|x| x.0).map(|x| x.1).collect();
        if v.is_empty() { "none".into() } else { v.join(" ") }
    };
    Some(match name {
        "display" => st.display.name().split('|').next().unwrap().into(),
        "position" => st.pos.name().into(),
        "float" => st.float.name().into(),
        "clear" => st.clear.name().into(),
        "visibility" => st.vis.name().into(),
        "box-sizing" => if st.border_box { "border-box" } else { "content-box" }.into(),
        "width" => used(&st.width, true),
        "height" => used(&st.height, false),
        "min-width" => size(&st.min_w, false),
        "min-height" => size(&st.min_h, false),
        "max-width" => size(&st.max_w, true),
        "max-height" => size(&st.max_h, true),
        "aspect-ratio" => match &st.aspect {
            None => "auto".into(),
            Some((a, r)) => {
                let r = r.map(|r| format!("{} / 1", num(r)));
                match (a, r) {
                    (true, Some(r)) => format!("auto {r}"),
                    (_, Some(r)) => r,
                    _ => "auto".into(),
                }
            }
        },
        "inset" => sides(&|i| size(&st.inset[i], false)),
        "margin" => sides(&|i| size(&st.margin[i], false)),
        "padding" => sides(&pad),
        "border-width" => sides(&|i| bor(&st.border[i])),
        "border-style" => sides(&|i| st.border[i].s.name().into()),
        "border-color" => sides(&|i| cur(&st.border[i].c)),
        "border" => {
            let v = [0, 1, 2, 3].map(|i| format!("{} {} {}", bor(&st.border[i]), st.border[i].s.name(), cur(&st.border[i].c)));
            if v.iter().all(|x| *x == v[0]) { v[0].clone() } else { String::new() }
        }
        "border-radius" => {
            let (a, b) = (sides(&|i| lp(&st.radius[i].0)), sides(&|i| lp(&st.radius[i].1)));
            if a == b { a } else { format!("{a} / {b}") }
        }
        "border-top-left-radius" => radius(0),
        "border-top-right-radius" => radius(1),
        "border-bottom-right-radius" => radius(2),
        "border-bottom-left-radius" => radius(3),
        "border-collapse" => st.bcollapse.name().into(),
        "border-spacing" => two(px(st.bspacing.0), px(st.bspacing.1)),
        "outline-width" => px(st.outline.w),
        "outline-style" => if st.outline_auto { "auto".into() } else { st.outline.s.name().into() },
        "outline-color" => cur(&st.outline.c),
        "outline-offset" => px(st.outline_off),
        "overflow-x" => st.ovx.name().into(),
        "overflow-y" => st.ovy.name().into(),
        "overflow" => two(st.ovx.name().into(), st.ovy.name().into()),
        "z-index" => match st.z {
            ZIndex::Auto => "auto".into(),
            ZIndex::N(n) => n.to_string(),
        },
        "opacity" => num(st.opacity),
        "mix-blend-mode" => st.blend.name().into(),
        "corner-shape" => four([0, 1, 2, 3].map(|i| curve(st.corner[i]))),
        "corner-top-left-shape" => curve(st.corner[0]),
        "corner-top-right-shape" => curve(st.corner[1]),
        "corner-bottom-right-shape" => curve(st.corner[2]),
        "corner-bottom-left-shape" => curve(st.corner[3]),
        "isolation" => st.isolate.name().into(),
        "-kalka-mask" => st.kmask.name().into(),
        "-kalka-hole" => if st.khole { "open" } else { "none" }.into(),
        "pointer-events" => if st.pointer_none { "none" } else { "auto" }.into(),
        // Aligned children
        "flex-direction" => st.fdir.name().into(),
        "flex-line-count" => st.flines.to_string(),
        "flex-wrap" => st.fwrap.name().into(),
        "flex-grow" => num(st.grow),
        "flex-shrink" => num(st.shrink),
        "flex-basis" => size(&st.basis, false),
        "flex" => format!("{} {} {}", num(st.grow), num(st.shrink), size(&st.basis, false)),
        "order" => st.order.to_string(),
        "justify-content" => align(&st.jc, "normal"),
        "align-content" => align(&st.ac, "normal"),
        "justify-items" => align(&st.ji, "normal"),
        "align-items" => align(&st.ai, "normal"),
        "justify-self" => align(&st.js, "normal"),
        "align-self" => align(&st.as_, "normal"),
        "row-gap" => gap(&st.gap.0),
        "column-gap" => gap(&st.gap.1),
        "gap" => two(gap(&st.gap.0), gap(&st.gap.1)),
        "grid-template-columns" => grid(&st.tcols),
        "grid-template-rows" => grid(&st.trows),
        "grid-auto-columns" => if st.acols.is_empty() { "auto".into() } else { join(&st.acols, " ", track) },
        "grid-auto-rows" => if st.arows.is_empty() { "auto".into() } else { join(&st.arows, " ", track) },
        "grid-auto-flow" => match (st.gflow_col, st.gdense) {
            (false, false) => "row",
            (false, true) => "row dense",
            (true, false) => "column",
            (true, true) => "column dense",
        }
        .into(),
        "grid-template-areas" => join(&st.areas, " ", |r| quote(&r.join(" "))),
        "grid-row-start" => line(&st.gline[0]),
        "grid-column-start" => line(&st.gline[1]),
        "grid-row-end" => line(&st.gline[2]),
        "grid-column-end" => line(&st.gline[3]),
        // Text
        "color" => color(&st.color),
        "font-family" => join(&st.family, ", ", |f| match f {
            Family::Name(n) if n.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_') && !n.starts_with(|c: char| c.is_ascii_digit()) => n.to_string(),
            Family::Name(n) => quote(n),
            Family::Generic(g) => g.to_string(),
        }),
        "font-size" => px(st.font_size),
        "font-weight" => num(st.weight),
        "font-style" => match st.fstyle {
            FontStyle::Normal => "normal".into(),
            FontStyle::Italic => "italic".into(),
            FontStyle::Oblique(a) => if a == 14.0 { "oblique".into() } else { format!("oblique {}deg", num(a)) },
        },
        "font-stretch" => num(st.stretch) + "%",
        "line-height" => match st.line_height {
            Lh::Normal => "normal".into(),
            Lh::Num(n) => px(n * st.font_size),
            Lh::Px(v) => px(v),
        },
        "letter-spacing" => if st.letter.is_zero() { "normal".into() } else { lp(&st.letter) },
        "word-spacing" => lp(&st.word),
        "white-space-collapse" => st.ws.name().into(),
        "text-wrap-mode" => if st.nowrap { "nowrap" } else { "wrap" }.into(),
        "text-wrap-style" => st.wrap_style.name().into(),
        "hyphens" => st.hyphens.name().into(),
        "container-type" => ["normal", "inline-size", "size"][st.ctype.min(2) as usize].into(),
        "content-visibility" => ["visible", "auto", "hidden"][st.content_vis.min(2) as usize].into(),
        "contain" => match st.contain & if st.ctype > 0 { !(8 | 16 | 1) } else { !0 } {
            0 => "none".into(),
            23 => "strict".into(),
            22 => "content".into(),
            b => [(1, "size"), (8, "inline-size"), (2, "layout"), (16, "style"), (4, "paint")].iter().filter(|x| b & x.0 != 0).map(|x| x.1).collect::<Vec<_>>().join(" "),
        },
        "font-feature-settings" if st.features.is_empty() => "normal".into(),
        "font-feature-settings" => st.features.iter().map(|(t, v)| format!("\"{}\"{}", String::from_utf8_lossy(t), if *v == 1 { String::new() } else { format!(" {v}") })).collect::<Vec<_>>().join(", "),
        "font-variation-settings" if st.variations.is_empty() => "normal".into(),
        "font-variation-settings" => st.variations.iter().map(|(t, v)| format!("\"{}\" {}", String::from_utf8_lossy(t), num(*v))).collect::<Vec<_>>().join(", "),
        "text-align" => st.talign.name().into(),
        "text-indent" => lp(&st.indent.0),
        "text-transform" => ["none", "capitalize", "uppercase", "lowercase", "math-auto"].get(st.ttransform.0 as usize).copied().unwrap_or("none").into(),
        "text-decoration-line" => deco(),
        "text-decoration-style" => st.deco.style.name().into(),
        "text-decoration-color" => cur(&st.deco.color),
        "text-decoration-thickness" => match &st.deco.thick {
            None => "auto".into(),
            Some(None) => "from-font".into(),
            Some(Some(l)) => lp(l),
        },
        "text-decoration" => {
            let mut v = vec![deco()];
            if st.deco.style != DecoStyle::Solid {
                v.push(st.deco.style.name().into())
            }
            if let Some(c) = &st.deco.color {
                v.push(color(c))
            }
            v.join(" ")
        }
        "text-overflow" => match &st.text_overflow {
            None => "clip".into(),
            Some(s) if &**s == "\u{2026}" => "ellipsis".into(),
            Some(s) => quote(s),
        },
        "text-shadow" => join(&st.tshadow, ", ", |s| shadow(s, false)),
        "white-space" => match (st.ws, st.nowrap) {
            (WsCollapse::Collapse, false) => "normal",
            (WsCollapse::Collapse, true) => "nowrap",
            (WsCollapse::Preserve, true) => "pre",
            (WsCollapse::Preserve, false) => "pre-wrap",
            (WsCollapse::PreserveBreaks, false) => "pre-line",
            (w, false) => w.name(),
            (w, true) => return Some(format!("{} nowrap", w.name())),
        }
        .into(),
        "word-break" => st.word_break.name().into(),
        "overflow-wrap" | "word-wrap" => st.ov_wrap.name().into(),
        "vertical-align" => match &st.valign {
            VAlign::Baseline => "baseline".into(),
            VAlign::Sub => "sub".into(),
            VAlign::Super => "super".into(),
            VAlign::TextTop => "text-top".into(),
            VAlign::TextBottom => "text-bottom".into(),
            VAlign::Middle => "middle".into(),
            VAlign::Top => "top".into(),
            VAlign::Bottom => "bottom".into(),
            VAlign::Center => "center".into(),
            VAlign::Len(l) => lp(l),
        },
        "direction" => st.dir.name().into(),
        "writing-mode" => st.wm.name().into(),
        "list-style-type" => match &st.lst {
            ListStyle::None => "none".into(),
            ListStyle::Name(n) => n.to_string(),
            ListStyle::Str(s) => quote(s),
            ListStyle::Symbols(k, v) => format!("symbols({k} {})", v.iter().map(|s| quote(s)).collect::<Vec<_>>().join(" ")),
        },
        "list-style-position" => if st.lst_in { "inside" } else { "outside" }.into(),
        "-webkit-line-clamp" => st.line_clamp.map_or("none".into(), |n| n.to_string()),
        // Backgrounds and effects
        "background-color" => color(&st.bgc),
        "background-image" => bg(&|l| image(&l.image)),
        "background-position" => bg(&|l| format!("{} {}", lp(&l.pos.0), lp(&l.pos.1))),
        "background-size" => bg(&|l| bg_size(&l.size)),
        "background-repeat" => bg(&|l| repeat(&l.repeat)),
        "background-attachment" => bg(&|l| if l.fixed { "fixed" } else { "scroll" }.into()),
        "background-origin" => bg(&|l| l.origin.name().into()),
        "background-clip" => bg(&|l| l.clip.name().into()),
        "background-blend-mode" => bg(&|l| l.blend.name().into()),
        "box-shadow" => join(&st.bshadow, ", ", |s| shadow(s, true)),
        "border-image-source" => image(&st.bimage.src),
        "mask-image" | "-webkit-mask-image" => if st.mask.is_empty() { "none".into() } else { join(&st.mask, ", ", |l| image(&l.image)) },
        "border-shape" => match &st.border_shape {
            None => "none".into(),
            Some(v) => {
                let base = if v.len() == 1 { [BoxRef::HalfBorder; 2] } else { [BoxRef::Border, BoxRef::Padding] };
                v.iter().zip(base).map(|((s, b), d)| if *b == d { shape(s) } else { format!("{} {}", shape(s), b.name()) }).collect::<Vec<_>>().join(" ")
            }
        },
        "clip-path" => match &*st.clip_path {
            ClipPath::None => "none".into(),
            ClipPath::Url(u) => format!("url({})", quote(u)),
            ClipPath::Box(b) => b.name().into(),
            ClipPath::Shape(s, b) if *b == BoxRef::Border => shape(s),
            ClipPath::Shape(s, b) => format!("{} {}", shape(s), b.name()),
        },
        "-webkit-text-stroke-width" => px(st.text_stroke.0),
        "-webkit-text-stroke-color" => cur(&st.text_stroke.1),
        "perspective" => st.perspective.map_or("none".into(), px),
        "filter" => filters(&st.filter),
        "backdrop-filter" => filters(&st.backdrop),
        "transform" => {
            if st.transform.is_empty() {
                return Some("none".into());
            }
            let (w, h) = f.map_or((0.0, 0.0), |f| (f.w, f.h));
            let m = crate::geom::list_matrix(&st.transform, w, h).0;
            // A tiny value is only a rounding leftover
            let n = |i: &usize| num(if m[*i].abs() < 1e-6 { 0.0 } else { m[*i] });
            if [2, 3, 6, 7, 8, 9, 11, 14].iter().all(|i| m[*i] == 0.0) && m[10] == 1.0 && m[15] == 1.0 {
                format!("matrix({})", [0, 1, 4, 5, 12, 13].iter().map(n).collect::<Vec<_>>().join(", "))
            } else {
                format!("matrix3d({})", (0..16).map(|i| n(&i)).collect::<Vec<_>>().join(", "))
            }
        }
        "translate" => match &st.translate {
            None => "none".into(),
            Some((x, y, z)) if *z == 0.0 => if y.is_zero() { lp(x) } else { format!("{} {}", lp(x), lp(y)) },
            Some((x, y, z)) => format!("{} {} {}", lp(x), lp(y), px(*z)),
        },
        "rotate" => match st.rotate {
            None => "none".into(),
            Some((x, y, z, a)) if x == 0.0 && y == 0.0 && z > 0.0 => num(a) + "deg",
            Some((x, y, z, a)) => format!("{} {} {} {}deg", num(x), num(y), num(z), num(a)),
        },
        "scale" => match st.scale {
            None => "none".into(),
            Some((x, y, z)) if z == 1.0 => two(num(x), num(y)),
            Some((x, y, z)) => format!("{} {} {}", num(x), num(y), num(z)),
        },
        "transform-origin" => {
            let (w, h) = f.map_or((0.0, 0.0), |f| (f.w, f.h));
            if f.is_none() {
                return Some(format!("{} {}", lp(&st.torigin.0), lp(&st.torigin.1)));
            }
            let o = format!("{} {}", px(st.torigin.0.raw(w)), px(st.torigin.1.raw(h)));
            if st.torigin.2 == 0.0 { o } else { format!("{o} {}", px(st.torigin.2)) }
        }
        "object-fit" => st.fit.name().into(),
        "object-view-box" => st.oview.as_ref().map_or("none".into(), |s| shape(s)),
        "object-position" => format!("{} {}", lp(&st.opos.0), lp(&st.opos.1)),
        "column-count" => st.col_count.map_or("auto".into(), |n| n.to_string()),
        "column-width" => st.col_width.map_or("auto".into(), px),
        "fill" | "stroke" => match if name == "fill" { &st.fill } else { &st.stroke } {
            SvgPaint::None => "none".into(),
            SvgPaint::Color(c) => color(c),
            SvgPaint::Current => color(&st.color),
            SvgPaint::Url(u, _) => format!("url({})", quote(u)),
            SvgPaint::Context(f) => if *f { "context-fill" } else { "context-stroke" }.into(),
        },
        "fill-opacity" => num(st.fill_op),
        "stroke-opacity" => num(st.stroke_op),
        "stroke-width" => lp(&st.stroke_w),
        _ => return None,
    })
}

// ---------------------------------------------------------------- texts to export
/// A displayed text: one line, one style.
#[derive(Clone, Debug)]
pub struct TextRun {
    /// Text node of the document, or the element that carries a marker, a field or a `::before`
    pub node: usize,
    /// Number of boxes of `boxes()` painted before this text: it goes just in front of box `after - 1`
    pub after: usize,
    /// Text as displayed
    pub text: String,
    /// Place before transforms: x, y, width, height
    pub rect: [f32; 4],
    /// Height (or abscissa, in vertical writing) of the baseline
    pub baseline: f32,
    pub matrix: [f32; 9],
    /// Area of the page where it stays visible
    pub clip: [f32; 4],
    /// Family really used by the first letter
    pub family: String,
    pub size: f32,
    pub weight: f32,
    pub italic: bool,
    /// Red, green, blue, opacity, from 0 to 1, in sRGB
    pub color: [f32; 4],
    pub letter_spacing: f32,
    /// Colour of each line that is present
    pub underline: Option<[f32; 4]>,
    pub overline: Option<[f32; 4]>,
    pub strike: Option<[f32; 4]>,
    pub letters: Vec<Letter>,
    /// Drawn marker (disc, square, triangle): its outline, in the same space as `rect`
    pub shape: Vec<Seg>,
}
#[derive(Clone, Debug)]
pub struct Letter {
    pub font: u32,
    pub glyph: u32,
    /// Origin on the baseline, in the same space as `rect`
    pub x: f32,
    pub y: f32,
    /// Axes of the glyph: (a, b, c, d), that is (1, 0, 0, 1) except in vertical writing
    pub axes: [f32; 4],
    pub advance: f32,
    /// What the letter stands for; empty for the following pieces of the same cluster
    pub text: String,
}
/// Shape of a glyph, in thousandths of the text size, y pointing down.
#[derive(Clone, Debug)]
pub enum GlyphShape {
    /// Outline to fill (non-zero rule), slanted if needed. `bold`: stroke to add around it, for synthetic bold.
    Contour { path: Vec<Seg>, bold: f32 },
    /// Colour letter: PNG image, x, y, width, height
    Image { png: Vec<u8>, rect: [f32; 4] },
}
fn map(p: &[Seg], f: &dyn Fn(f32, f32) -> (f32, f32)) -> Vec<Seg> {
    p.iter()
        .map(|s| match *s {
            Seg::M(x, y) => {
                let p = f(x, y);
                Seg::M(p.0, p.1)
            }
            Seg::L(x, y) => {
                let p = f(x, y);
                Seg::L(p.0, p.1)
            }
            Seg::Q(a, b, x, y) => {
                let (p, q) = (f(a, b), f(x, y));
                Seg::Q(p.0, p.1, q.0, q.1)
            }
            Seg::C(a, b, c, d, x, y) => {
                let (p, q, r) = (f(a, b), f(c, d), f(x, y));
                Seg::C(p.0, p.1, q.0, q.1, r.0, r.1)
            }
            Seg::K(a, b, w, c, d) => {
                let (p, q) = (f(a, b), f(c, d));
                Seg::K(p.0, p.1, w, q.0, q.1)
            }
            Seg::Z => Seg::Z,
        })
        .collect()
}
pub(crate) fn run(w: &Written, l: &L, fonts: &mut Vec<Rc<SFont>>) -> Option<TextRun> {
    let f = &w.f;
    let FK::Text(t) = &f.k else { return None };
    let st = &f.st;
    let lh = line_h(st.wm, &Rect::new(w.x, w.y, f.w, f.h));
    let node = f.bx.as_ref().filter(|b| b.src.0 != u32::MAX).map_or(w.owner, |b| b.src.0 as usize);
    let first = l.f.primary(st);
    let base = |f: &SFont| axes(central(st), t.asc, &first, f);
    let mut letters: Vec<Letter> = vec![];
    let mut last = u32::MAX;
    // End of each cluster of characters: the start of the next one in the text
    let mut cuts: Vec<u32> = t.gl.iter().map(|g| g.cl).collect();
    cuts.sort_unstable();
    cuts.dedup();
    let stop = if t.at.1 > t.at.0 { t.at.1 } else { t.text.len() as u32 };
    for (g, u) in t.gl.iter().zip(t.pos.iter()) {
        let (gm, gx, gy) = place(g, *u, base(&g.font));
        let m = if g.up { lh.mul(&gm) } else { lh };
        let (x, y) = m.at(gx, gy);
        let font = number(fonts, &g.font);
        let text = if g.cl == last {
            String::new()
        } else {
            let e = cuts.get(cuts.partition_point(|c| *c <= g.cl)).copied().unwrap_or(stop.max(g.cl + 1));
            t.text.get(g.cl as usize..(e as usize).min(t.text.len())).map(|c| c.iter().collect()).unwrap_or_default()
        };
        last = g.cl;
        letters.push(Letter { font, glyph: g.id, x, y, axes: [m.0[0], m.0[3], m.0[1], m.0[4]], advance: g.adv, text })
    }
    let mut order: Vec<(u32, &str)> = t.gl.iter().zip(&letters).map(|(g, l)| (g.cl, &*l.text)).collect();
    order.sort_by_key(|x| x.0);
    let text = order.iter().map(|x| x.1).collect();
    let b = lh.at(0.0, base(&first).1);
    let [under, over, through] = w.deco.map(|c| c.map(|c| c.srgb()));
    Some(TextRun {
        node,
        after: w.after,
        text,
        rect: [w.x, w.y, f.w, f.h],
        baseline: if st.wm.vertical() { b.0 } else { b.1 },
        matrix: w.m.0,
        clip: w.clip.arr(),
        family: family(t.gl.first().map_or(&first, |g| &g.font)),
        size: st.font_size,
        weight: st.weight,
        italic: st.fstyle != FontStyle::Normal,
        color: st.fill_color.unwrap_or(st.color).srgb(),
        letter_spacing: st.letter.raw(st.font_size),
        underline: under,
        overline: over,
        strike: through,
        letters,
        shape: t.sym.map(|k| map(&crate::paint::symbol(st, first.asc, t.asc, k), &|x, y| lh.at(x, y))).unwrap_or_default(),
    })
}
/// The letters of an SVG `<text>`, grouped by node and by style.
pub(crate) fn svg_runs(t: &Laid, after: usize, clip: Rect, fonts: &mut Vec<Rc<SFont>>) -> Vec<TextRun> {
    let mut o: Vec<TextRun> = vec![];
    let mut last: Option<&Run> = None;
    let mut order: Vec<Vec<(u32, String)>> = vec![];
    for (r, ink) in t.runs.iter().zip(&t.ink).filter(|(r, _)| r.st.vis == Vis::Visible) {
        let st = &r.st;
        let bb = r.bounds();
        if last.is_none_or(|l| l.src.0 != r.src.0 || !Rc::ptr_eq(&l.st, st)) {
            let of = |on: &dyn Fn(&Deco) -> bool| r.decos.iter().rev().find(|d| on(&d.deco)).map(|d| d.deco.color.or(if let SvgPaint::Color(c) = &d.fill { Some(*c) } else { None }).unwrap_or(d.color).srgb());
            o.push(TextRun {
                node: r.src.0,
                after,
                text: String::new(),
                rect: bb.arr(),
                baseline: r.m.at(0.0, 0.0).1,
                matrix: t.m.0,
                clip: clip.arr(),
                family: family(&r.g.font),
                size: st.font_size,
                weight: st.weight,
                italic: st.fstyle != FontStyle::Normal,
                color: ink.map_or([0.0; 4], |c| c.srgb()),
                letter_spacing: st.letter.raw(st.font_size),
                underline: of(&|d| d.under),
                overline: of(&|d| d.over),
                strike: of(&|d| d.through),
                letters: vec![],
                shape: vec![],
            });
            order.push(vec![])
        }
        let l = o.last_mut().unwrap();
        let [x, y, w, h] = l.rect;
        let (x0, y0) = (x.min(bb.x), y.min(bb.y));
        l.rect = [x0, y0, (x + w).max(bb.r()) - x0, (y + h).max(bb.b()) - y0];
        let text = if last.is_some_and(|l| l.src == r.src) { String::new() } else { r.text.clone() };
        let (gx, gy) = r.m.at(0.0, 0.0);
        let m = r.m.0;
        order.last_mut().unwrap().push((r.src.1, text.clone()));
        l.letters.push(Letter { font: number(fonts, &r.g.font), glyph: r.g.id, x: gx, y: gy, axes: [m[0], m[3], m[1], m[4]], advance: r.g.adv, text });
        last = Some(r)
    }
    for (l, mut v) in o.iter_mut().zip(order) {
        v.sort_by_key(|x| x.0);
        l.text = v.into_iter().map(|x| x.1).collect()
    }
    o
}
/// Number of a font for this page.
fn number(fonts: &mut Vec<Rc<SFont>>, f: &Rc<SFont>) -> u32 {
    fonts.iter().position(|k| k.face.id == f.face.id && k.skew == f.skew && k.bold == f.bold && (!k.bold || k.size == f.size)).unwrap_or_else(|| {
        fonts.push(f.clone());
        fonts.len() - 1
    }) as u32
}
pub(crate) fn family(f: &SFont) -> String {
    use skrifa::{MetadataProvider, string::StringId};
    [StringId::TYPOGRAPHIC_FAMILY_NAME, StringId::FAMILY_NAME].iter().find_map(|i| f.face.fref.localized_strings(*i).english_or_first()).map(|s| s.to_string()).unwrap_or_default()
}
pub(crate) fn letter(f: &Rc<SFont>, id: u32, g: &Glyphs) -> Option<GlyphShape> {
    let unit = SFont { size: 1000.0, fine: 1000.0, key: u64::MAX, ..(**f).clone() };
    if f.face.bitmap || f.face.color {
        // Drawn once in large, then trimmed
        let s = 128.0;
        let big = Rc::new(SFont { size: s, fine: s, key: f.key | 1 << 40, ..unit.clone() });
        let mut l = Layer::new([-64, -192, 320, 128]);
        let c = Clip { r: l.bounds(), m: None };
        let k = Color::BLACK;
        g.glyph(&mut l, &H::ID, &big, id, 0.0, 0.0, &c, &crate::raster::solid(&k), &k, Blend::Normal);
        let on = |x: i32, y: i32| l.px[((y * l.w + x) * 4 + 3) as usize] > 0;
        let (mut a, mut b) = ((l.w, l.h), (0, 0));
        let mut tint = false;
        for y in 0..l.h {
            for x in 0..l.w {
                if on(x, y) {
                    a = (a.0.min(x), a.1.min(y));
                    b = (b.0.max(x + 1), b.1.max(y + 1));
                    let i = ((y * l.w + x) * 4) as usize;
                    tint |= l.px[i..i + 3] != [0; 3]
                }
            }
        }
        // A letter without its own colour keeps its outline
        if tint && b.0 > a.0 {
            let (w, h) = (b.0 - a.0, b.1 - a.1);
            let mut px = Vec::with_capacity((w * h * 4) as usize);
            for y in a.1..b.1 {
                for x in a.0..b.0 {
                    let i = ((y * l.w + x) * 4) as usize;
                    let p = &l.px[i..i + 4];
                    let k = p[3] as u32;
                    px.extend([0, 1, 2].map(|i| if k == 0 { 0 } else { ((p[i] as u32 * 255 + k / 2) / k).min(255) as u8 }));
                    px.push(p[3])
                }
            }
            let mut png = vec![];
            use image::ImageEncoder;
            image::codecs::png::PngEncoder::new(&mut png).write_image(&px, w as u32, h as u32, image::ExtendedColorType::Rgba8).ok()?;
            let k = 1000.0 / s;
            return Some(GlyphShape::Image { png, rect: [(a.0 + l.x) as f32 * k, (a.1 + l.y) as f32 * k, w as f32 * k, h as f32 * k] });
        }
    }
    Some(GlyphShape::Contour { path: outline(&unit, id), bold: if f.bold { crate::text::embolden(f.size) / f.size * 1000.0 } else { 0.0 } })
}
