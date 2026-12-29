// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a drawing is painted with besides a colour: a gradient, a picture or a tile, that SVG keeps in a
//! `<defs>` and that `fill` and `stroke` name, as in `url(#paint-…)`.
use crate::paint::{Fill, Kind, Scale, Stop, ink, shapes};
use crate::props::num_of;
use crate::value::{call, number, px, share, show, words};
use crate::{Rgba, Said};
use kalka_doc::{Doc, Id, Name, name};
use kalka_vector::{Matrix, pt};
use std::fmt::Write;
use std::hash::{DefaultHasher, Hash, Hasher};

/// How the names of what is written here start: the rest belongs to the drawing and is left alone.
const OURS: &str = "paint-";

/// An attribute SVG spells with capitals, which reading a page may have taken away.
fn said<'a>(d: &'a Doc, id: Id, n: &str) -> &'a str {
    let v = d.attr(id, Name::of(n));
    if v.is_empty() { d.attr(id, Name::of(&n.to_ascii_lowercase())) } else { v }
}
/// The whole drawing a layer is or is in.
fn root(d: &Doc, id: Id) -> Option<Id> {
    d.up(id).filter(|i| d.node(*i).tag_name() == name::SVG).last()
}
/// The name in `url(#name)`. Any other address is not in the page.
fn named(v: &str) -> Option<&str> {
    let ("url", inside) = call(v.trim())? else { return None };
    let n = inside.trim().trim_matches(['"', '\'']).strip_prefix('#')?;
    (!n.is_empty() && !n.contains(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '(' | ')' | '<' | '>' | ';'))).then_some(n)
}
fn target(d: &Doc, id: Id, name: &str) -> Option<Id> {
    d.walk(root(d, id)?).find(|i| d.attr(*i, name::ID) == name)
}
/// How large a drawing is in its own units.
fn extent(d: &Doc, id: Id) -> Option<(f64, f64)> {
    let r = root(d, id)?;
    let v: Vec<f64> = said(d, r, "viewBox").split([' ', ',']).filter(|p| !p.is_empty()).map_while(|p| p.parse().ok()).collect();
    if let &[_, _, w, h] = &v[..] {
        return Some((w, h));
    }
    let side = |n: &str| number(d.attr(r, Name::of(n))).or_else(|| number(d.style(r, n))).map(|v| f64::from(v.0));
    Some((side("width")?, side("height")?))
}
fn unit(d: &Doc, id: Id) -> f32 {
    let wide = root(d, id).and_then(|r| px(d.style(r, "width")));
    wide.zip(extent(d, id)).map(|(px, e)| px / e.0 as f32).filter(|k| k.is_finite() && *k > 0.0).unwrap_or(1.0)
}
/// A line lying flat: what is laid in shares of its box has nowhere to be, and a browser paints nothing.
fn is_flat(d: &Doc, id: Id) -> bool {
    extent(d, id).is_some_and(|(w, h)| w.min(h) < 0.5)
        || shapes(d, id).iter().any(|i| {
            let at = |n: &str| d.attr(*i, Name::of(n));
            d.node(*i).tag_name() == name::LINE && (at("x1") == at("x2") || at("y1") == at("y2"))
        })
}

// ---- read

/// What `url(#…)` names in the drawing of a layer, as a fill.
pub(crate) fn read(s: Said, id: Id, v: &str) -> Option<Fill> {
    let d = s.doc;
    let at = target(d, id, named(v)?)?;
    match d.node(at).tag_name() {
        name::PATTERN => Some(pattern(d, at).unwrap_or_else(|| Fill { kind: Kind::Other, shape: v.trim().into(), ..Fill::default() })),
        name::LINEAR => gradient(s, id, at, Kind::Linear),
        name::RADIAL => gradient(s, id, at, Kind::Radial),
        _ => None,
    }
}
/// A tile that is a picture and nothing else is one of ours. Any other is the drawing's own.
fn pattern(d: &Doc, at: Id) -> Option<Fill> {
    let mut inside = d.children(at).filter(|k| !d.node(*k).tag().is_empty());
    let (Some(k), None) = (inside.next(), inside.next()) else { return None };
    let from = Some(d.attr(k, Name::of("href"))).filter(|h| !h.is_empty()).unwrap_or(d.attr(k, Name::of("xlink:href")));
    let scale = if said(d, at, "patternUnits") == "userSpaceOnUse" {
        Scale::Tile
    } else if said(d, at, "preserveAspectRatio").contains("meet") {
        Scale::Fit
    } else {
        Scale::Fill
    };
    if d.node(k).tag_name() != name::IMAGE || from.is_empty() {
        return None;
    }
    let mut f = Fill::default();
    let side = |n: &str| px(d.attr(k, Name::of(n))).filter(|v| *v > 1.0);
    f.set_image(from.into(), side("width").zip(side("height")));
    f.scale = scale;
    Some(f)
}
fn gradient(s: Said, id: Id, at: Id, kind: Kind) -> Option<Fill> {
    let d = s.doc;
    // One gradient may take the colours of another.
    let from = |i: Id| d.children(i).any(|k| d.node(k).tag_name() == name::STOP);
    let other = || [Name::of("href"), Name::of("xlink:href")].iter().find_map(|n| d.attr(at, *n).strip_prefix('#')).and_then(|n| target(d, id, n));
    let holder = if from(at) { at } else { other()? };
    let of = |k: Id, n: &str| Some(s.get(k, n)).filter(|v| !v.is_empty()).unwrap_or_else(|| s.solve(k, d.attr(k, Name::of(n)))).into_owned();
    let stops = d.children(holder).filter(|k| d.node(*k).tag_name() == name::STOP).take(256);
    let stops: Vec<Stop> = stops
        .map(|k| {
            let c = Rgba::parse(&of(k, "stop-color")).unwrap_or(Rgba::BLACK);
            Stop { at: share(d.attr(k, Name::of("offset"))).unwrap_or(0.0).clamp(0.0, 1.0), color: c.with_alpha(c.a * share(&of(k, "stop-opacity")).unwrap_or(1.0).clamp(0.0, 1.0)) }
        })
        .collect();
    if stops.is_empty() {
        return None;
    }
    // It is laid over the unit square, or in the drawing's own units.
    let (w, h) = if said(d, at, "gradientUnits") == "userSpaceOnUse" { extent(d, id)? } else { (1.0, 1.0) };
    let (w, h) = (w.max(1e-3), h.max(1e-3));
    let m = Matrix::read(said(d, at, "gradientTransform"));
    let n = |k: &str, other: f64| share(d.attr(at, Name::of(k))).map_or(other, f64::from);
    let mut f = Fill { kind, stops, ..Fill::default() };
    if kind == Kind::Linear {
        let (a, b) = (m.on(pt(n("x1", 0.0), n("y1", 0.0))), m.on(pt(n("x2", 1.0), n("y2", 0.0))));
        f.angle = ((((b.x - a.x) / w).atan2((a.y - b.y) / h).to_degrees().rem_euclid(360.0) * 100.0).round() / 100.0) as f32
    } else {
        let (c, r) = (m.on(pt(n("cx", 0.5), n("cy", 0.5))), n("r", 0.5));
        let all = [r * m.a.hypot(m.b) / w, r * m.c.hypot(m.d) / h, c.x / w, c.y / h].map(|v| show(v as f32 * 100.0, 2));
        f.shape = format!("{}% {}% at {}% {}%", all[0], all[1], all[2], all[3])
    }
    Some(f)
}

// ---- several paints as one

/// A colour over another, both of which may be seen through.
fn over(top: Rgba, under: Rgba) -> Rgba {
    let a = top.a + under.a * (1.0 - top.a);
    if a <= 0.0 { top.with_alpha(0.0) } else { under.opaque().mix(top.opaque(), top.a / a).with_alpha(a) }
}
/// Paints as one, that looks as they do one over the other: a shape takes a single paint. Two that are
/// both a gradient or a picture cannot be one, and the top one hides the other.
pub(crate) fn fold<'a>(all: impl Iterator<Item = &'a Fill>) -> Option<Fill> {
    let faded = |f: &Fill| -> Vec<Stop> { f.stops.iter().map(|s| Stop { color: s.color.with_alpha(s.color.a * f.opacity), ..*s }).collect() };
    all.filter(|f| f.shown && (f.layer_css().is_some() || f.kind == Kind::Other && named(&f.shape).is_some())).fold(None, |under: Option<Fill>, f| {
        let Some(u) = under else { return Some(f.clone()) };
        Some(match (f.kind, u.kind) {
            (Kind::Solid, Kind::Solid) if f.opacity < 1.0 => Fill::solid(over(f.ink(), u.ink())),
            (k, Kind::Solid) if k.is_gradient() => Fill { stops: faded(f).into_iter().map(|s| Stop { color: over(s.color, u.ink()), ..s }).collect(), opacity: 1.0, ..f.clone() },
            (Kind::Solid, k) if k.is_gradient() && f.opacity < 1.0 => Fill { stops: faded(&u).into_iter().map(|s| Stop { color: over(f.ink(), s.color), ..s }).collect(), opacity: 1.0, ..u },
            (Kind::Solid, _) if f.opacity < 1.0 => u,
            _ => f.clone(),
        })
    })
}

// ---- written

/// An element of a `<defs>`.
struct Def {
    /// As documents name it, without capitals.
    tag: &'static str,
    attrs: Vec<(&'static str, String)>,
    inside: Vec<Def>,
}
impl Def {
    fn new(tag: &'static str, attrs: Vec<(&'static str, String)>) -> Def {
        Def { tag, attrs, inside: vec![] }
    }
    fn text(&self, out: &mut String) {
        write!(out, "{}{:?}", self.tag, self.attrs).ok();
        self.inside.iter().for_each(|d| d.text(out))
    }
    /// Named by what it says: two drawings of a page that share a name then share the paint too.
    fn name(&self) -> String {
        let mut said = String::new();
        self.text(&mut said);
        let mut h = DefaultHasher::new();
        said.hash(&mut h);
        format!("{OURS}{:x}", h.finish())
    }
    fn make(&self, d: &mut Doc) -> Id {
        let id = d.create(self.tag);
        d.remove_attr(id, name::KALKA_ID);
        self.attrs.iter().for_each(|(k, v)| d.set_attr(id, Name::of(k), v));
        for one in &self.inside {
            let k = one.make(d);
            d.insert(k, id, kalka_doc::NONE)
        }
        id
    }
    /// Puts it in the element that says another paint of the same shape: a slider makes no new ones.
    fn fit(&self, d: &mut Doc, id: Id) -> bool {
        fn alike(a: &Def, d: &Doc, id: Id) -> bool {
            let k: Vec<Id> = d.children(id).collect();
            d.node(id).tag() == a.tag
                && d.node(id).attrs().iter().filter(|x| x.name != name::ID).count() == a.attrs.len()
                && a.attrs.iter().all(|(n, _)| !d.attr(id, Name::of(n)).is_empty())
                && k.len() == a.inside.len()
                && k.iter().zip(&a.inside).all(|(k, a)| alike(a, d, *k))
        }
        fn put(a: &Def, d: &mut Doc, id: Id) {
            a.attrs.iter().for_each(|(k, v)| d.set_attr(id, Name::of(k), v));
            let k: Vec<Id> = d.children(id).collect();
            k.iter().zip(&a.inside).for_each(|(k, a)| put(a, d, *k))
        }
        let same = alike(self, d, id);
        if same {
            put(self, d, id)
        }
        same
    }
}

fn linear(f: &Fill) -> Def {
    let (s, c) = f.angle.to_radians().sin_cos();
    let spots = [("x1", 0.5 - s / 2.0), ("y1", 0.5 + c / 2.0), ("x2", 0.5 + s / 2.0), ("y2", 0.5 - c / 2.0)];
    Def::new("lineargradient", spots.map(|(k, v)| (k, show(v, 4))).into())
}
fn radial(f: &Fill) -> Def {
    // `50% 50% at 50% 50%`: two radii, then the middle.
    let mut n = [0.5; 4];
    words(&f.shape).filter(|w| w.ends_with('%')).filter_map(share).zip(&mut n).for_each(|(v, n)| *n = v);
    let [w, h, x, y] = n.map(|v| show(v, 4));
    Def::new("radialgradient", vec![("cx", "0".into()), ("cy", "0".into()), ("r", "1".into()), ("gradientTransform", format!("matrix({w} 0 0 {h} {x} {y})"))])
}
/// A picture that covers what it paints. The tile has the picture's own size inside, so that it keeps its
/// proportions whatever the drawing's become. When that size is not known, its middle square is shown.
/// `unit` is how many pixels a unit of the drawing takes.
fn picture(f: &Fill, address: &str, unit: f32) -> Def {
    let side = |k: &str| Some(num_of(f.raw.get(k), 0.0)).filter(|v| *v > 0.0);
    let own = side(SIZE[0]).zip(side(SIZE[1]));
    let (w, h) = own.unwrap_or((1.0, 1.0));
    let crop = f.crop().filter(|_| f.scale == Scale::Crop);
    let around = if f.scale == Scale::Fit { "xMidYMid meet" } else { "xMidYMid slice" };
    let mut attrs = if f.scale == Scale::Tile && own.is_some() {
        vec![("patternUnits", "userSpaceOnUse".into()), ("width", show(w / unit, 3)), ("height", show(h / unit, 3))]
    } else {
        vec![("width", "1".into()), ("height", "1".into()), ("preserveAspectRatio", if crop.is_some() { "none" } else { around }.into())]
    };
    // A crop is the part of the picture that is in the box.
    let [x, y, k, l] = crop.map_or([0.0, 0.0, w, h], |[x, y, k, l]| [-x / k * w, -y / l * h, w / k, h / l]).map(|v| show(v, 3));
    attrs.push(("viewBox", format!("{x} {y} {k} {l}")));
    let mut image = vec![("href", address.into()), ("width", show(w, 2)), ("height", show(h, 2))];
    if own.is_none() || crop.is_some() {
        image.push(("preserveAspectRatio", if crop.is_some() { "none" } else { around }.into()))
    }
    Def { tag: "pattern", attrs, inside: vec![Def::new("image", image)] }
}
/// Where a paint keeps the size of its picture, as in a `.fig`.
pub(crate) const SIZE: [&str; 2] = ["originalImageWidth", "originalImageHeight"];

fn def(d: &Doc, id: Id, f: &Fill, address: &str) -> Option<Def> {
    let mut out = match f.kind {
        // SVG has no gradient that turns.
        Kind::Linear | Kind::Radial | Kind::Diamond if !is_flat(d, id) => if f.kind == Kind::Linear { linear(f) } else { radial(f) },
        Kind::Image | Kind::Video if !address.is_empty() && !is_flat(d, id) => return Some(picture(f, address, unit(d, id))),
        _ => return None,
    };
    out.inside = f.stops.iter().map(|s| Def::new("stop", vec![("offset", show(s.at, 4)), ("stop-color", s.color.with_alpha(s.color.a * f.opacity).css())])).collect();
    Some(out)
}

/// Paints the shapes of a drawing: `what` is `fill` or `stroke`, `address` where the picture shown is.
/// Inside a step that is open.
pub(crate) fn write(d: &mut Doc, rules: &crate::Rules, id: Id, what: &str, paint: Option<&Fill>, address: &str) {
    let all = shapes(d, id);
    let was = all.first().map(|i| ink(Said { doc: d, rules }, *i, what)).unwrap_or_default();
    let made = paint.and_then(|f| def(d, id, f, address));
    // What this drawing alone was painted with goes, or becomes the new one.
    let old = named(&was).filter(|n| n.starts_with(OURS)).and_then(|n| target(d, id, n).map(|t| (n, t))).and_then(|(n, t)| {
        let says = format!("#{n})");
        let kept = d.walk(root(d, id)?).any(|i| {
            let own = all.contains(&i);
            ["fill", "stroke"].iter().any(|w| (!own || *w != what) && (d.attr(i, Name::of(w)).contains(&says) || d.style(i, w).contains(&says)))
        });
        (!kept).then_some(t)
    });
    let (value, through) = match (paint, made) {
        (Some(_), Some(def)) => {
            let n = def.name();
            match old {
                Some(o) if def.fit(d, o) => d.set_attr(o, name::ID, &n),
                _ => {
                    old.into_iter().for_each(|o| d.remove(o));
                    if let Some(r) = root(d, id)
                        && target(d, id, &n).is_none()
                    {
                        let t = def.make(d);
                        d.set_attr(t, name::ID, &n);
                        let held = d.children(r).find(|k| d.node(*k).tag_name() == name::DEFS);
                        let holder = held.unwrap_or_else(|| {
                            let g = d.create("defs");
                            d.remove_attr(g, name::KALKA_ID);
                            let first = d.children(r).next().unwrap_or(kalka_doc::NONE);
                            d.insert(g, r, first);
                            g
                        });
                        d.insert(t, holder, kalka_doc::NONE)
                    }
                }
            }
            (format!("url(#{n})"), String::new())
        }
        (f, _) => {
            if let Some(o) = old {
                let holder = d.parent(o);
                d.remove(o);
                holder.filter(|h| d.node(*h).tag_name() == name::DEFS && d.children(*h).next().is_none() && d.node(*h).attrs().is_empty()).into_iter().for_each(|h| d.remove(h))
            }
            match f {
                None => ("none".into(), String::new()),
                Some(f) if f.kind == Kind::Solid => (f.color_css(), String::new()),
                Some(f) if f.kind == Kind::Other => (f.shape.clone(), if f.opacity < 1.0 { show(f.opacity, 4) } else { String::new() }),
                // A picture that nothing can show leaves its place grey.
                Some(f) if f.kind.is_media() => (Rgba::of(0xd9d9d9ff).css(), String::new()),
                Some(f) => (f.main_color().with_alpha(f.main_color().a * f.opacity).css(), String::new()),
            }
        }
    };
    let fades = format!("{what}-opacity");
    for shape in all {
        crate::paint::set_ink(d, shape, what, &value);
        crate::paint::set_ink(d, shape, &fades, &through);
        if through.is_empty() && !matches!(&*ink(Said { doc: d, rules }, shape, &fades), "" | "1") {
            // What holds the shape fades it: the paint has said it already.
            crate::paint::set_ink(d, shape, &fades, "1")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Rules;
    use crate::paint::{fills, set_fills};

    const STAR: &str = r##"<body><svg viewBox="0 0 100 50" style="width: 200px; height: 100px"><defs><pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse"><circle r="2" fill="#f00"/></pattern></defs><polygon points="0,0 100,0 50,50" fill="url(#dots)"/></svg></body>"##;
    fn star() -> (Doc, Id) {
        let mut d = Doc::new();
        let (page, _) = d.read_page(STAR);
        let id = d.layers(page).next().unwrap();
        (d, id)
    }
    fn seen(d: &Doc, id: Id) -> Vec<Fill> {
        let r = Rules::read(d.sheets());
        fills(Said { doc: d, rules: &r }, id)
    }
    fn paint(d: &mut Doc, id: Id, f: &[Fill]) -> String {
        let r = Rules::read(d.sheets());
        d.begin("Paint");
        set_fills(d, &r, id, f, (200.0, 100.0), &mut |f| f.image.clone());
        d.commit();
        d.outer_html(id)
    }
    fn plain(d: &mut Doc, id: Id) {
        // As another app would have written it: without what only Kalka reads.
        d.begin("Forget");
        d.remove_attr(id, name::KALKA_PROPS);
        d.commit()
    }

    #[test]
    fn a_tile_stays_until_another_paint_takes_its_place() {
        let (mut d, id) = star();
        let mut f = seen(&d, id);
        assert_eq!((f.len(), f[0].kind), (1, Kind::Other));
        f[0].opacity = 0.4;
        assert!(paint(&mut d, id, &f).contains("fill=\"url(#dots)\" fill-opacity=\"0.4\""));
        f[0].shown = false;
        assert!(paint(&mut d, id, &f).contains("points=\"0,0 100,0 50,50\" fill=\"none\""));
        let mut f = seen(&d, id);
        assert_eq!((f[0].kind, f[0].shape.as_str()), (Kind::Other, "url(#dots)"));
        f[0].become_kind(Kind::Solid);
        f[0].shown = true;
        let html = paint(&mut d, id, &f);
        assert!(html.contains("id=\"dots\"") && !html.contains("url(#dots)"), "{html}")
    }
    #[test]
    fn a_gradient_is_kept_beside_the_shape() {
        let (mut d, id) = star();
        let mut f = Fill::default();
        f.become_kind(Kind::Linear);
        f.angle = 90.0;
        f.stops = vec![Stop { at: 0.0, color: Rgba::of(0xff0000ff) }, Stop { at: 1.0, color: Rgba::of(0x0000ff80) }];
        let html = paint(&mut d, id, std::slice::from_ref(&f));
        assert!(html.contains("x1=\"0\"") && html.contains("fill=\"url(#paint-"), "{html}");
        let count = d.walk(id).count();
        f.angle = 45.0;
        paint(&mut d, id, std::slice::from_ref(&f));
        assert_eq!(d.walk(id).count(), count);
        plain(&mut d, id);
        let back = &seen(&d, id)[0];
        assert_eq!((back.kind, back.angle, back.stops.len(), back.stops[1].color.digits()), (Kind::Linear, 45.0, 2, f.stops[1].color.digits()));
        f.become_kind(Kind::Radial);
        f.shape = "30% 40% at 20% 60%".into();
        paint(&mut d, id, std::slice::from_ref(&f));
        plain(&mut d, id);
        assert_eq!(seen(&d, id)[0].shape, f.shape);
        assert!(!paint(&mut d, id, &[Fill::solid(Rgba::WHITE)]).contains("paint-"));
    }
    #[test]
    fn a_picture_keeps_its_proportions() {
        let (mut d, id) = star();
        let mut f = Fill { kind: Kind::Image, image: "../assets/images/a.png".into(), ..Fill::default() };
        f.raw.insert(SIZE[0].into(), 400.into());
        f.raw.insert(SIZE[1].into(), 200.into());
        let html = paint(&mut d, id, std::slice::from_ref(&f));
        assert!(html.contains("viewBox=\"0 0 400 200\"") && html.contains("href=\"../assets/images/a.png\""), "{html}");
        f.set_crop([-0.5, 0.0, 2.0, 1.0]);
        assert!(paint(&mut d, id, std::slice::from_ref(&f)).contains("viewBox=\"100 0 200 200\""));
        f.scale = Scale::Tile;
        assert!(paint(&mut d, id, std::slice::from_ref(&f)).contains("width=\"200\" height=\"100\""));
        plain(&mut d, id);
        assert_eq!((seen(&d, id)[0].image.as_str(), seen(&d, id)[0].scale), ("../assets/images/a.png", Scale::Tile));
    }
    #[test]
    fn a_shared_paint_and_a_flat_line() {
        let (mut d, id) = star();
        let mut f = Fill::default();
        f.become_kind(Kind::Linear);
        paint(&mut d, id, std::slice::from_ref(&f));
        let shape = shapes(&d, id)[0];
        let named = d.attr(shape, Name::of("fill")).to_string();
        d.begin("Share");
        d.set_attr(shape, Name::of("stroke"), &named);
        d.commit();
        assert!(paint(&mut d, id, &[]).contains("<lineargradient"));
        let (page, _) = d.read_page("<body><svg viewBox='0 0 100 0.01'><path d='M0 0L100 0'/></svg></body>");
        let line = d.layers(page).next().unwrap();
        assert!(!paint(&mut d, line, &[f]).contains("url("));
    }
    #[test]
    fn paints_become_one() {
        let half = Fill::solid(Rgba::BLACK.with_alpha(0.5));
        let one = fold([Fill::solid(Rgba::WHITE), half.clone()].iter()).unwrap();
        assert_eq!(one.ink().css(), "#808080");
        let mut g = Fill::solid(Rgba::WHITE);
        g.become_kind(Kind::Linear);
        g.stops[1].color = Rgba::WHITE;
        let one = fold([g.clone(), half].iter()).unwrap();
        assert_eq!((one.kind, one.stops[0].color.css().as_str()), (Kind::Linear, "#808080"));
        assert_eq!(fold([Fill::solid(Rgba::WHITE), Fill { shown: false, ..g }].iter()).unwrap().kind, Kind::Solid)
    }
}
