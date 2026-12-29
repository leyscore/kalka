// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What CSS has no function for, written as an SVG filter in the value itself: noise, texture, glass and
//! a blur that grows. The filters are those of Kalka's files, so that a layer looks the same in the
//! official app, here and in a browser.
use crate::Rgba;
use crate::effect::{Effect, EffectKind, blur_css};
use crate::props::color_of;
use crate::value::show;
use std::fmt::Write;

/// What an effect adds to `filter`, to `backdrop-filter` and to `box-shadow`.
#[derive(Default)]
pub struct Css {
    pub front: Option<String>,
    pub behind: Option<String>,
    pub light: Option<String>,
}

pub fn css(e: &Effect, seed: u32, size: (f32, f32)) -> Css {
    let blur = || match &e.follows[2] {
        _ if e.is_progressive() => Some(growing(e, size)),
        Some(v) if e.kind != EffectKind::Glass => Some(format!("blur(calc(var({v}) / 2))")),
        _ => blur_css(e.radius),
    };
    match e.kind {
        EffectKind::Blur | EffectKind::Front => Css { front: blur(), ..Css::default() },
        EffectKind::Backdrop => Css { behind: blur(), ..Css::default() },
        EffectKind::Noise => Css { front: noise(e, seed), ..Css::default() },
        EffectKind::Texture => Css { front: texture(e, seed), ..Css::default() },
        EffectKind::Glass => {
            let all: Vec<String> = [lens(e, size), blur()].into_iter().flatten().collect();
            Css { behind: (!all.is_empty()).then(|| all.join(" ")), light: rim(e), ..Css::default() }
        }
        _ => Css::default(),
    }
}

fn n(v: f32) -> String {
    show(v, 3)
}
fn unit(e: &Effect, key: &str, other: f32) -> f32 {
    e.number(key, other).clamp(0.0, 1.0)
}
/// As `encodeURIComponent` does.
fn encoded(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { out.push(b as char) } else { let _ = write!(out, "%{b:02X}"); }
    }
    out
}
const SVG: &str = "<svg xmlns='http://www.w3.org/2000/svg'";
fn filter(body: &str, attrs: &str) -> String {
    let svg = format!("{SVG}><filter id='f' color-interpolation-filters='sRGB'{attrs}>{body}</filter></svg>");
    format!("url(\"data:image/svg+xml,{}#f\")", encoded(&svg))
}
/// A picture in a filter: its address stands between quotes of its own.
fn picture(svg: &str) -> String {
    format!("data:image/svg+xml,{}", encoded(svg).replace('\'', "%27"))
}

fn flood(c: Rgba, name: &str) -> String {
    format!("<feFlood flood-color='#{}' flood-opacity='{}' result='{name}'/>", c.digits(), n(c.a))
}
/// A grain is about twice its size across.
fn frequency(e: &Effect) -> String {
    n(1.0 / (2.0 * e.number("noiseSize", 0.5).max(0.25)))
}
fn turbulence(e: &Effect, seed: u32, name: &str) -> String {
    format!("<feTurbulence type='fractalNoise' baseFrequency='{}' numOctaves='1' seed='{seed}' result='{name}'/>", frequency(e))
}
/// The share `density` of the grains, as a mask.
fn grains(e: &Effect, seed: u32, density: f32, name: &str) -> String {
    let level = 0.5 + 0.4 * (0.5 - density);
    let table: Vec<&str> = (0..32).map(|i| if (i as f32 + 0.5) / 32.0 > level { "1" } else { "0" }).collect();
    format!(
        "{}<feColorMatrix in='{name}n' type='matrix' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0' result='{name}r'/><feComponentTransfer in='{name}r' result='{name}'><feFuncA type='discrete' tableValues='{}'/></feComponentTransfer>",
        turbulence(e, seed, &format!("{name}n")),
        table.join(" ")
    )
}

fn noise(e: &Effect, seed: u32) -> Option<String> {
    let density = unit(e, "density", 0.5);
    if density == 0.0 {
        return None;
    }
    let inked = |c: Rgba, name: &str, mask: &str, out: &str| format!("{}<feComposite in='{name}' in2='{mask}' operator='in' result='{out}'/>", flood(c, name));
    let all = match e.word("noiseType") {
        "MULTITONE" => format!(
            "{}{}<feColorMatrix in='c' type='matrix' values='3 0 0 0 -1 0 3 0 0 -1 0 0 3 0 -1 0 0 0 0 {}' result='cc'/><feComposite in='cc' in2='m' operator='in' result='g'/>",
            grains(e, seed, density, "m"),
            turbulence(e, seed + 7, "c"),
            n(unit(e, "opacity", 1.0))
        ),
        "DUOTONE" => format!(
            "{}{}{}{}<feMerge result='g'><feMergeNode in='g2'/><feMergeNode in='g1'/></feMerge>",
            grains(e, seed, density / 2.0, "m"),
            grains(e, seed + 1, density / 2.0, "m2"),
            inked(e.color, "c1", "m", "g1"),
            inked(color_of(e.more.get("secondaryColor"), Rgba::WHITE), "c2", "m2", "g2")
        ),
        _ => format!("{}{}", grains(e, seed, density, "m"), inked(e.color, "c", "m", "g")),
    };
    let mode = if e.blend.is_plain() { "normal" } else { e.blend.css() };
    Some(filter(&format!("{all}<feComposite in='g' in2='SourceAlpha' operator='in' result='k'/><feBlend in='k' in2='SourceGraphic' mode='{mode}' result='b'/><feComposite in='b' in2='SourceAlpha' operator='in'/>"), ""))
}

fn texture(e: &Effect, seed: u32) -> Option<String> {
    if e.radius <= 0.0 {
        return None;
    }
    let cut = if e.more.get("clipToShape").is_some_and(|v| v == false) { "" } else { "<feComposite in='d' in2='SourceAlpha' operator='in'/>" };
    let move_by = format!("<feDisplacementMap in='SourceGraphic' in2='n' scale='{}' xChannelSelector='R' yChannelSelector='G' result='d'/>", n(e.radius * 2.0));
    Some(filter(&format!("{}{move_by}{cut}", turbulence(e, seed, "n")), ""))
}

/// Two blurs, one shown through the other along a line.
fn growing(e: &Effect, (w, h): (f32, f32)) -> String {
    let first = e.number("startRadius", 0.0).max(0.0);
    let at = |k: &str, c: &str, other: f32| crate::props::num_of(e.more.get(k).and_then(|o| o.get(c)), other);
    let room = (e.radius.max(first) * 1.5).ceil();
    let (from, wide, high) = (n(-room), n(w + room * 2.0), n(h + room * 2.0));
    let ramp = format!(
        "{SVG} width='{wide}' height='{high}' viewBox='{from} {from} {wide} {high}'><linearGradient id='r' gradientUnits='userSpaceOnUse' x1='{}' y1='{}' x2='{}' y2='{}'><stop offset='0' stop-color='#fff' stop-opacity='0'/><stop offset='1' stop-color='#fff'/></linearGradient><rect x='{from}' y='{from}' width='{wide}' height='{high}' fill='url(#r)'/></svg>",
        n(at("startOffset", "x", 0.5) * w),
        n(at("startOffset", "y", 0.0) * h),
        n(at("endOffset", "x", 0.5) * w),
        n(at("endOffset", "y", 1.0) * h)
    );
    let area = format!("x='{from}' y='{from}' width='{wide}' height='{high}'");
    let blur = |r: f32, name: &str| format!("<feGaussianBlur in='SourceGraphic' stdDeviation='{}' result='{name}'/>", n(r / 2.0));
    let body = format!(
        "{}{}<feImage href='{}' {area} preserveAspectRatio='none' result='m'/><feComposite in='b' in2='m' operator='in' result='bm'/><feComposite in='a' in2='m' operator='out' result='am'/><feComposite in='bm' in2='am' operator='arithmetic' k2='1' k3='1'/>",
        blur(first, "a"),
        blur(e.radius, "b"),
        picture(&ramp)
    );
    filter(&body, &format!(" filterUnits='userSpaceOnUse' primitiveUnits='userSpaceOnUse' {area}"))
}

/// What is behind a glass, pulled in from its edges; with dispersion, each colour by its own amount.
fn lens(e: &Effect, (w, h): (f32, f32)) -> Option<String> {
    let bend = unit(e, "refraction", 0.0);
    if bend == 0.0 || w <= 0.0 || h <= 0.0 {
        return None;
    }
    let band = e.number("depth", 20.0).min(w / 2.0).min(h / 2.0).max(1.0);
    let size = format!("width='{}' height='{}'", n(w), n(h));
    let mut body = String::new();
    // How far each point moves: red across, green down, half is not at all.
    for (name, long, to, all, half) in [("x", w, "x2='1' y2='0'", "#FF0000", "#800000"), ("y", h, "x2='0' y2='1'", "#00FF00", "#008000")] {
        let (near, far) = (n(band / long), n(1.0 - band / long));
        let map = format!(
            "{SVG} {size}><linearGradient id='l' x1='0' y1='0' {to}><stop offset='0' stop-color='{all}'/><stop offset='{near}' stop-color='{half}'/><stop offset='{far}' stop-color='{half}'/><stop offset='1' stop-color='#000000'/></linearGradient><rect {size} fill='url(#l)'/></svg>"
        );
        let _ = write!(body, "<feImage href='{}' x='0' y='0' {size} preserveAspectRatio='none' result='{name}'/>", picture(&map));
    }
    body.push_str("<feComposite in='x' in2='y' operator='arithmetic' k2='1' k3='1' result='m'/>");
    let scale = band * 2.0 * bend;
    let spread = 0.5 * unit(e, "dispersion", 0.0);
    let moved = |by: f32, more: &str| format!("<feDisplacementMap in='SourceGraphic' in2='m' scale='{}' xChannelSelector='R' yChannelSelector='G'{more}/>", n(scale * by));
    if spread <= 0.0 {
        body.push_str(&moved(1.0, ""))
    } else {
        for (i, (name, by)) in [("r", 1.0 - spread), ("g", 1.0), ("b", 1.0 + spread)].into_iter().enumerate() {
            // One colour of each, and the alpha.
            let keep: Vec<&str> = (0..20).map(|k| if k == i * 6 || k == 18 { "1" } else { "0" }).collect();
            let _ = write!(body, "{}<feColorMatrix in='d{name}' type='matrix' values='{}' result='{name}'/>", moved(by, &format!(" result='d{name}'")), keep.join(" "));
        }
        body.push_str("<feComposite in='r' in2='g' operator='arithmetic' k2='1' k3='1' result='rg'/><feComposite in='rg' in2='b' operator='arithmetic' k2='1' k3='1'/>")
    }
    Some(filter(&body, " primitiveUnits='userSpaceOnUse'"))
}

/// The light on a glass: a bright rim where it comes from, a faint one across.
fn rim(e: &Effect) -> Option<String> {
    let light = unit(e, "lightIntensity", 0.0);
    let a = e.number("lightAngle", -45.0).to_radians();
    let (x, y) = (-a.cos() * 1.5, a.sin() * 1.5);
    let one = |k: f32, a: f32| format!("inset {}px {}px 1px rgba(255, 255, 255, {})", n(x * k), n(y * k), n(light * a));
    (light > 0.0).then(|| format!("{}, {}", one(1.0, 0.8), one(-1.0, 0.3)))
}
