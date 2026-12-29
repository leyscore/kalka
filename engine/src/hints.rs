//! HTML and SVG attributes that act as style.
use crate::css::*;
use crate::dom::*;
use std::rc::Rc;

fn d(o: &mut Vec<Decl>, n: &str, v: &str) {
    let t = trim(&tokenize(v)).to_vec();
    o.push(Decl { name: n.into(), has_var: has_var(&t), value: Rc::new(t), important: false })
}
/// The SVG attribute only accepts bare numbers; the slightest mistake makes it worthless.
fn svg_transform(v: &str) -> bool {
    let mut s = v.trim_matches(|c: char| c.is_ascii_whitespace());
    let ws = |s: &str| s.len() - s.trim_start_matches(|c: char| c.is_ascii_whitespace()).len();
    while !s.is_empty() {
        let Some((n, r)) = s.split_once('(') else { return false };
        let Some((a, r)) = r.split_once(')') else { return false };
        let ok: &[usize] = match n.trim_end() {
            "matrix" => &[6],
            "translate" | "scale" => &[1, 2],
            "rotate" => &[1, 3],
            "skewX" | "skewY" => &[1],
            _ => return false,
        };
        let (mut k, mut a) = (0, a.trim());
        let mut comma = false;
        while !a.is_empty() {
            let l = number(a);
            if l == 0 {
                return false;
            }
            k += 1;
            a = &a[l..];
            a = &a[ws(a)..];
            comma = a.starts_with(',');
            if comma {
                a = &a[1..];
                a = &a[ws(a)..]
            }
        }
        if comma || !ok.contains(&k) {
            return false;
        }
        s = &r[ws(r)..];
        if let Some(x) = s.strip_prefix(',') {
            s = &x[ws(x)..];
            if s.is_empty() {
                return false;
            }
        }
    }
    true
}
/// Length of the leading number, or 0.
fn number(s: &str) -> usize {
    let b = s.as_bytes();
    let dig = |mut i: usize| {
        while b.get(i).is_some_and(|c| c.is_ascii_digit()) {
            i += 1
        }
        i
    };
    let i = matches!(b.first(), Some(b'+' | b'-')) as usize;
    let mut e = dig(i);
    let mut any = e > i;
    if b.get(e) == Some(&b'.') {
        let f = dig(e + 1);
        if f > e + 1 {
            any = true;
            e = f
        }
    }
    if !any {
        return 0;
    }
    if matches!(b.get(e), Some(b'e' | b'E')) {
        let k = e + 1 + matches!(b.get(e + 1), Some(b'+' | b'-')) as usize;
        let f = dig(k);
        if f > k {
            e = f
        }
    }
    e
}
/// Old style length: "50", "50%".
pub fn dim(v: &str) -> Option<String> {
    let v = v.trim_start();
    let mut e = 0;
    let mut dot = false;
    for c in v.chars() {
        if c.is_ascii_digit() || (c == '.' && !dot) {
            dot |= c == '.';
            e += 1
        } else {
            break;
        }
    }
    let n: f32 = v[..e].trim_end_matches('.').parse().ok()?;
    Some(if v[e..].starts_with('%') { format!("{n}%") } else { format!("{n}px") })
}
pub fn int(v: &str) -> Option<i32> {
    let v = v.trim();
    let e = v.char_indices().find(|(i, c)| !(c.is_ascii_digit() || (*i == 0 && (*c == '-' || *c == '+')))).map(|x| x.0).unwrap_or(v.len());
    v[..e].parse().ok()
}
/// Old style colour.
pub fn color(v: &str) -> Option<String> {
    let v = v.trim();
    if v.is_empty() || v.eq_ignore_ascii_case("transparent") {
        return None;
    }
    let l = v.to_ascii_lowercase();
    if crate::color::NAMED.iter().any(|n| n.0 == l) {
        return Some(l);
    }
    if let Some(h) = v.strip_prefix('#') {
        if h.len() == 3 && h.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(v.into());
        }
    }
    let s = v.strip_prefix('#').unwrap_or(v);
    let mut s: Vec<char> = s.chars().take(128).map(|c| if c.is_ascii_hexdigit() { c } else { '0' }).collect();
    while s.is_empty() || s.len() % 3 != 0 {
        s.push('0')
    }
    let n = s.len() / 3;
    let mut p: Vec<Vec<char>> = s.chunks(n).map(|c| c[n.saturating_sub(8)..].to_vec()).collect();
    while p[0].len() > 2 && p.iter().all(|x| x[0] == '0') {
        p.iter_mut().for_each(|x| {
            x.remove(0);
        })
    }
    Some(format!("#{}", p.iter().map(|x| if x.len() == 1 { format!("0{}", x[0]) } else { x[..2].iter().collect() }).collect::<String>()))
}

const SVG_PRES: &[&str] = &[
    "alignment-baseline", "baseline-shift", "clip-path", "clip-rule", "color", "color-interpolation", "color-interpolation-filters", "direction", "display",
    "dominant-baseline", "fill", "fill-opacity", "fill-rule", "filter", "flood-color", "flood-opacity", "font-family", "font-size", "font-size-adjust",
    "font-stretch", "font-style", "font-variant", "font-weight", "image-rendering", "letter-spacing", "lighting-color", "marker-end", "marker-mid",
    "marker-start", "mask", "mask-type", "opacity", "overflow", "paint-order", "pointer-events", "shape-rendering", "stop-color", "stop-opacity", "stroke",
    "stroke-dasharray", "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-opacity", "stroke-width", "text-anchor",
    "text-decoration", "text-overflow", "text-rendering", "transform-origin", "unicode-bidi", "vector-effect", "visibility", "white-space", "word-spacing", "writing-mode",
];

/// Presentation attributes of an SVG element.
fn drawn(nm: &str, attrs: &[(String, String)]) -> Vec<Decl> {
    let mut o = vec![];
    for (k, v) in attrs {
        let k = k.as_str();
        if SVG_PRES.contains(&k) {
            d(&mut o, k, v)
        } else if (k == "transform" && !matches!(nm, "linearGradient" | "radialGradient" | "pattern")) || (k == "gradientTransform" && nm.ends_with("Gradient")) || (k == "patternTransform" && nm == "pattern") {
            if svg_transform(v) {
                d(&mut o, "transform", v)
            }
        } else if matches!(k, "x" | "y" | "cx" | "cy" | "r" | "rx" | "ry") && matches!(nm, "rect" | "circle" | "ellipse" | "image" | "use" | "svg" | "foreignObject") {
            d(&mut o, k, v)
        } else if matches!(k, "width" | "height") && matches!(nm, "rect" | "image" | "svg" | "foreignObject") {
            let t = v.trim();
            if t.parse::<f32>().is_ok() {
                d(&mut o, k, &format!("{t}px"))
            } else {
                d(&mut o, k, t)
            }
        } else if k == "d" && nm == "path" {
            o.push(Decl { name: "d".into(), value: Rc::new(vec![T::Func("path".into(), Rc::new(vec![T::Str(v.as_str().into())]))]), important: false, has_var: false })
        }
    }
    o
}
/// Attributes replaced by an animation: they come before the author's rules.
pub fn moved(dom: &Dom, n: NodeId) -> Vec<Decl> {
    match dom.over.as_ref().and_then(|o| o.get(&n)) {
        Some(l) => drawn(&dom.elem(n).unwrap().name, l),
        None => vec![],
    }
}
/// Length written in a formula, without math, and without a percentage or minus sign if asked.
pub fn math_len(v: &str, strict: bool) -> bool {
    match trim(&tokenize(v)) {
        [T::Dim(v, ..)] => *v >= 0.0 || !strict,
        [T::Num(v, _)] => *v == 0.0,
        [T::Pct(_)] => !strict,
        _ => false,
    }
}
fn math(o: &mut Vec<Decl>, e: &Elem) {
    let nm = e.name.as_str();
    let len = |k: &str| e.attr(k).filter(|v| math_len(v, true));
    for (k, v) in e.attrs.iter() {
        let is = |x: &str| v.eq_ignore_ascii_case(x);
        match &**k {
            "dir" if is("ltr") || is("rtl") => d(o, "direction", v),
            "mathsize" => {
                let l = v.to_ascii_lowercase();
                if !(matches!(&*l, "medium" | "smaller" | "larger" | "math") || l.ends_with("large") || l.ends_with("small")) {
                    d(o, "font-size", v)
                }
            }
            "mathbackground" => d(o, "background-color", v),
            "mathcolor" => d(o, "color", v),
            "scriptlevel" => {
                let n = v.strip_prefix(['+', '-']).unwrap_or(v);
                if !n.is_empty() && n.bytes().all(|c| c.is_ascii_digit()) {
                    if n.len() < v.len() { d(o, "math-depth", &format!("add({v})")) } else { d(o, "math-depth", v) }
                }
            }
            "displaystyle" if is("true") => d(o, "math-style", "normal"),
            "displaystyle" if is("false") => d(o, "math-style", "compact"),
            "mathvariant" if nm == "mi" && is("normal") => d(o, "text-transform", "none"),
            "width" if matches!(nm, "mspace" | "mpadded") && math_len(v, true) => d(o, "width", v),
            "height" | "depth" if nm == "mspace" => match (len("height"), len("depth")) {
                (Some(a), Some(b)) => d(o, "height", &format!("calc({a} + {b})")),
                _ if math_len(v, true) => d(o, "height", v),
                _ => {}
            },
            _ => {}
        }
    }
}
/// In a `<picture>`, the `<source>` that gives the image: the first that suits the page.
pub fn picture_source(dom: &Dom, n: NodeId, env: &crate::css::Env) -> Option<NodeId> {
    let p = dom.parent_elem(n).filter(|&p| dom.is_html(p, "picture"))?;
    dom.nodes[p].children.iter().copied().take_while(|&c| c != n).find(|&c| {
        dom.elem(c).filter(|s| s.name == "source").is_some_and(|s| {
            !s.attr("type").is_some_and(|t| !matches!(t, "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "image/avif" | "image/svg+xml" | "image/bmp"))
                && !s.attr("media").is_some_and(|m| !crate::css::media_query(&crate::css::tokenize(m), env))
                && s.attr("srcset").is_some_and(|x| !x.trim().is_empty())
        })
    })
}
/// `pic`: the `<source>` that gives the image; its own dimensions replace those of `<img>`.
pub fn hints(dom: &Dom, n: NodeId, pic: Option<NodeId>) -> Vec<Decl> {
    let e = dom.elem(n).unwrap();
    let mut o = vec![];
    let nm = e.name.as_str();
    if e.ns == Ns::Svg {
        return drawn(nm, &e.attrs);
    }
    if e.ns == Ns::MathMl {
        math(&mut o, e);
        return o;
    }
    if e.ns != Ns::Html {
        return o;
    }
    let pic = pic.and_then(|s| dom.elem(s)).filter(|s| s.attr("width").is_some() || s.attr("height").is_some());
    let a = |k: &str| pic.filter(|_| matches!(k, "width" | "height")).unwrap_or(e).attr(k);
    let low = |k: &str| e.attr(k).map(|x| x.trim().to_ascii_lowercase());
    let dimh = |o: &mut Vec<Decl>, k: &str, p: &str| {
        if let Some(v) = a(k).and_then(dim) {
            d(o, p, &v)
        }
    };
    let col = |o: &mut Vec<Decl>, k: &str, p: &str| {
        if let Some(c) = a(k).and_then(color) {
            d(o, p, &c)
        }
    };
    let bgi = |o: &mut Vec<Decl>| {
        if let Some(b) = a("background").filter(|b| !b.is_empty()) {
            d(o, "background-image", &format!("url(\"{b}\")"))
        }
    };
    let table = || {
        let mut p = dom.parent_elem(n);
        while let Some(x) = p {
            if dom.is_html(x, "table") {
                return Some(x);
            }
            p = dom.parent_elem(x)
        }
        None
    };
    match nm {
        "body" => {
            col(&mut o, "bgcolor", "background-color");
            col(&mut o, "text", "color");
            bgi(&mut o);
            for (k, ps) in [
                ("marginheight", &["margin-top", "margin-bottom"][..]),
                ("topmargin", &["margin-top"]),
                ("bottommargin", &["margin-bottom"]),
                ("marginwidth", &["margin-left", "margin-right"]),
                ("leftmargin", &["margin-left"]),
                ("rightmargin", &["margin-right"]),
            ] {
                for p in ps {
                    dimh(&mut o, k, p)
                }
            }
        }
        "table" => {
            if a("width").and_then(dim).is_some_and(|w| w != "0px" && w != "0%") {
                dimh(&mut o, "width", "width")
            }
            dimh(&mut o, "height", "height");
            col(&mut o, "bgcolor", "background-color");
            col(&mut o, "bordercolor", "border-color");
            bgi(&mut o);
            if let Some(b) = a("border") {
                let w = if b.trim().is_empty() { 1 } else { int(b).filter(|v| *v >= 0).unwrap_or(1) };
                if w > 0 {
                    d(&mut o, "border-width", &format!("{w}px"));
                    d(&mut o, "border-style", if a("bordercolor").is_some() { "solid" } else { "outset" })
                }
            }
            if low("rules").is_some_and(|r| matches!(&*r, "none" | "groups" | "rows" | "cols" | "all")) {
                d(&mut o, "border-collapse", "collapse");
                if a("border").is_none() {
                    d(&mut o, "border-style", "hidden")
                }
            }
            if let Some(f) = low("frame") {
                let s = match &*f {
                    "void" => "hidden",
                    "above" => "outset hidden hidden hidden",
                    "below" => "hidden hidden outset hidden",
                    "hsides" => "outset hidden",
                    "vsides" => "hidden outset",
                    "lhs" => "hidden hidden hidden outset",
                    "rhs" => "hidden outset hidden hidden",
                    "box" | "border" => "outset",
                    _ => "",
                };
                if !s.is_empty() {
                    d(&mut o, "border-width", "thin");
                    d(&mut o, "border-style", s)
                }
            }
            dimh(&mut o, "cellspacing", "border-spacing");
            for (k, p) in [("hspace", "margin-left"), ("hspace", "margin-right"), ("vspace", "margin-top"), ("vspace", "margin-bottom")] {
                dimh(&mut o, k, p)
            }
            match low("align").as_deref() {
                Some("left") => d(&mut o, "float", "left"),
                Some("right") => d(&mut o, "float", "right"),
                Some("center") => d(&mut o, "margin-inline", "auto"),
                _ => {}
            }
        }
        "td" | "th" | "tr" | "tbody" | "thead" | "tfoot" | "col" | "colgroup" => {
            if let Some(t) = table() {
                let r = dom.attr(t, "rules").map(|r| r.to_ascii_lowercase());
                let r = r.as_deref();
                if matches!(nm, "td" | "th") {
                    if let Some(p) = dom.attr(t, "cellpadding").and_then(dim) {
                        d(&mut o, "padding", &p)
                    }
                    let b = dom.attr(t, "border").map(|b| if b.trim().is_empty() { 1 } else { int(b).filter(|v| *v >= 0).unwrap_or(1) }).unwrap_or(0);
                    let s = match r {
                        Some("all") => "solid",
                        Some("cols") => "none solid",
                        Some("rows" | "groups" | "none") => "",
                        _ if b > 0 => "inset",
                        _ => "",
                    };
                    if !s.is_empty() {
                        d(&mut o, "border-width", "1px");
                        d(&mut o, "border-style", if s == "inset" && dom.attr(t, "bordercolor").is_some() { "solid" } else { s });
                        d(&mut o, "border-color", "inherit")
                    }
                } else if (r == Some("rows") && nm == "tr") || (r == Some("groups") && matches!(nm, "tbody" | "thead" | "tfoot")) {
                    d(&mut o, "border-block-width", "1px");
                    d(&mut o, "border-block-style", "solid")
                } else if r == Some("groups") && nm == "colgroup" {
                    d(&mut o, "border-inline-width", "1px");
                    d(&mut o, "border-inline-style", "solid")
                }
            }
            if matches!(nm, "td" | "th") && a("nowrap").is_some() {
                d(&mut o, "white-space", "nowrap")
            }
            if nm != "tr" && a("width").and_then(dim).is_some_and(|w| w != "0px" && w != "0%") {
                dimh(&mut o, "width", "width")
            }
            if nm == "tr" || a("height").and_then(dim).is_some_and(|w| w != "0px" && w != "0%") {
                dimh(&mut o, "height", "height")
            }
            col(&mut o, "bgcolor", "background-color");
            bgi(&mut o);
            if let Some(v) = low("valign") {
                d(&mut o, "vertical-align", &v)
            }
            align(&mut o, low("align"))
        }
        "caption" => {
            if low("align").as_deref() == Some("bottom") {
                d(&mut o, "caption-side", "bottom")
            }
        }
        "div" | "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "legend" => align(&mut o, low("align")),
        "hr" => {
            dimh(&mut o, "width", "width");
            let solid = a("noshade").is_some() || a("color").is_some();
            if let Some(s) = a("size").and_then(int) {
                if s <= 1 {
                    d(&mut o, "border-bottom-width", "0")
                } else {
                    d(&mut o, "height", &format!("{}px", s - 2))
                }
            }
            if solid {
                let c = a("color").and_then(color).unwrap_or("gray".into());
                d(&mut o, "border-style", "solid");
                d(&mut o, "border-color", &c);
                d(&mut o, "background-color", &c)
            }
            let m = match low("align").as_deref() {
                Some("left") => ("0", "auto"),
                Some("right") => ("auto", "0"),
                Some("center") => ("auto", "auto"),
                _ => return o,
            };
            d(&mut o, "margin-left", m.0);
            d(&mut o, "margin-right", m.1)
        }
        "img" | "iframe" | "embed" | "object" | "video" | "input" | "canvas" | "marquee" => {
            if nm == "input" && low("type").as_deref() != Some("image") {
                return o;
            }
            if nm != "canvas" {
                for (k, p) in [("width", "width"), ("height", "height"), ("hspace", "margin-left"), ("hspace", "margin-right"), ("vspace", "margin-top"), ("vspace", "margin-bottom")] {
                    dimh(&mut o, k, p)
                }
            }
            if matches!(nm, "img" | "video" | "canvas" | "input") {
                if let (Some(w), Some(h)) = (a("width").and_then(dim), a("height").and_then(dim)) {
                    if let (Some(w), Some(h)) = (w.strip_suffix("px"), h.strip_suffix("px")) {
                        d(&mut o, "aspect-ratio", &format!("auto {w} / {h}"))
                    }
                }
            }
            if matches!(nm, "img" | "object" | "input" | "embed") {
                if let Some(b) = a("border").and_then(int) {
                    d(&mut o, "border-width", &format!("{b}px"));
                    d(&mut o, "border-style", if b > 0 { "solid" } else { "none" })
                }
            }
            if nm == "iframe" && a("frameborder").is_some_and(|f| int(f) == Some(0) || f.eq_ignore_ascii_case("no")) {
                d(&mut o, "border", "0 none")
            }
            let v = match low("align").as_deref() {
                Some(f @ ("left" | "right")) => {
                    d(&mut o, "float", f);
                    "top"
                }
                Some("top") => "top",
                Some("bottom" | "baseline") => "baseline",
                Some("middle") => "-webkit-baseline-middle",
                Some("center" | "absmiddle" | "abscenter") => "middle",
                Some("texttop") => "text-top",
                Some("absbottom") => "bottom",
                _ => return o,
            };
            d(&mut o, "vertical-align", v)
        }
        "font" => {
            col(&mut o, "color", "color");
            if let Some(f) = a("face") {
                d(&mut o, "font-family", f)
            }
            if let Some(s) = a("size") {
                let s = s.trim();
                if let Some(v) = int(s) {
                    let v = if s.starts_with(['+', '-']) { 3 + v } else { v };
                    d(&mut o, "font-size", ["x-small", "small", "medium", "large", "x-large", "xx-large", "-webkit-xxx-large"][(v.clamp(1, 7) - 1) as usize])
                }
            }
        }
        "br" => match low("clear").as_deref() {
            Some("all" | "both") => d(&mut o, "clear", "both"),
            Some(c @ ("left" | "right")) => d(&mut o, "clear", c),
            _ => {}
        },
        "ol" | "ul" | "li" => {
            let v = match a("type") {
                // A numbered list does not take a bullet, and a bulleted list does not take a number
                Some("1" | "a" | "A" | "i" | "I") if nm == "ul" => return o,
                Some(_) if nm == "ol" && matches!(low("type").as_deref(), Some("disc" | "circle" | "square" | "round" | "none")) => return o,
                Some("1") => "decimal",
                Some("a") => "lower-alpha",
                Some("A") => "upper-alpha",
                Some("i") => "lower-roman",
                Some("I") => "upper-roman",
                Some(_) => match low("type").as_deref() {
                    Some("disc") => "disc",
                    Some("circle") => "circle",
                    Some("square" | "round") => "square",
                    Some("none") => "none",
                    _ => return o,
                },
                None => return o,
            };
            d(&mut o, "list-style-type", v)
        }
        "textarea" if low("wrap").as_deref() == Some("off") => d(&mut o, "white-space", "pre"),
        "pre" if a("wrap").is_some() => d(&mut o, "white-space", "pre-wrap"),
        _ => {}
    }
    o
}
fn align(o: &mut Vec<Decl>, v: Option<String>) {
    let Some(v) = v else { return };
    let v = match v.as_str() {
        "center" | "middle" => "-webkit-center",
        "left" => "-webkit-left",
        "right" => "-webkit-right",
        "absmiddle" => "center",
        _ => &v,
    };
    d(o, "text-align", v)
}
