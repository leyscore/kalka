// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a box is painted with, read from the values the engine worked out: colours, gradients and pictures, with
//! their place, in the words SVG and PDF have for them.
use kalka_style::Rgba;
use kalka_style::value::{call, list, number, words};
use std::rc::Rc;

/// x, y, width, height.
pub type Rect = [f32; 4];
pub type Stop = (f32, Rgba);

#[derive(Clone, Debug, PartialEq)]
pub enum Paint {
    Color(Rgba),
    /// The stops go from 0 at `from` to 1 at `to`, mixed as plain sRGB with the alpha apart.
    Linear { from: [f32; 2], to: [f32; 2], stops: Vec<Stop> },
    Radial { at: [f32; 2], radii: [f32; 2], stops: Vec<Stop> },
    Image(Rc<Image>),
}
impl Paint {
    /// The same, more clear.
    pub fn faded(&self, by: f32) -> Paint {
        let mut p = self.clone();
        match &mut p {
            Paint::Color(c) => c.a *= by,
            Paint::Linear { stops, .. } | Paint::Radial { stops, .. } => stops.iter_mut().for_each(|s| s.1.a *= by),
            Paint::Image(_) => {}
        }
        p
    }
}
/// A picture of the document, as its file.
#[derive(Debug, PartialEq)]
pub struct Image {
    pub bytes: Vec<u8>,
    pub mime: &'static str,
    pub w: f32,
    pub h: f32,
}

/// A colour as the engine writes it.
pub fn color(v: &str) -> Option<Rgba> {
    if let Some(("color", inside)) = call(v) {
        let mut parts = inside.split([' ', '/']).filter(|p| !p.is_empty());
        let space = parts.next()?;
        let c: Vec<f32> = parts.map(|p| kalka_style::value::share(p).or((p == "none").then_some(0.0))).collect::<Option<_>>()?;
        let ([r, g, b], a) = (<[f32; 3]>::try_from(c.get(..3)?).ok()?, c.get(3).copied().unwrap_or(1.0));
        let [r, g, b] = match space {
            "srgb" => [r, g, b],
            "srgb-linear" => [r, g, b].map(curved),
            "display-p3" => {
                let [r, g, b] = [r, g, b].map(straight);
                [1.2249 * r - 0.2247 * g, -0.0420 * r + 1.0419 * g, -0.0197 * r - 0.0786 * g + 1.0979 * b].map(curved)
            }
            _ => return None,
        };
        return Some(Rgba { r: r.clamp(0.0, 1.0), g: g.clamp(0.0, 1.0), b: b.clamp(0.0, 1.0), a: a.clamp(0.0, 1.0) });
    }
    Rgba::parse(v)
}
fn straight(c: f32) -> f32 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}
fn curved(c: f32) -> f32 {
    if c <= 0.003_130_8 { c * 12.92 } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 }
}
fn to_oklab(c: Rgba) -> [f32; 3] {
    let [r, g, b] = [c.r, c.g, c.b].map(straight);
    let l = (0.412_221_46 * r + 0.536_332_55 * g + 0.051_445_995 * b).cbrt();
    let m = (0.211_903_5 * r + 0.680_699_5 * g + 0.107_396_96 * b).cbrt();
    let s = (0.088_302_46 * r + 0.281_718_85 * g + 0.629_978_7 * b).cbrt();
    [0.210_454_26 * l + 0.793_617_8 * m - 0.004_072_047 * s, 1.977_998_5 * l - 2.428_592_2 * m + 0.450_593_7 * s, 0.025_904_037 * l + 0.782_771_77 * m - 0.808_675_77 * s]
}
fn from_oklab([l, a, b]: [f32; 3], alpha: f32) -> Rgba {
    let c = (l + 0.396_337_78 * a + 0.215_803_76 * b).powi(3);
    let m = (l - 0.105_561_346 * a - 0.063_854_17 * b).powi(3);
    let s = (l - 0.089_484_18 * a - 1.291_485_5 * b).powi(3);
    let rgb = [4.076_741_7 * c - 3.307_711_6 * m + 0.230_969_94 * s, -1.268_438 * c + 2.609_757_4 * m - 0.341_319_4 * s, -0.004_196_086_3 * c - 0.703_418_6 * m + 1.707_614_7 * s];
    let [r, g, b] = rgb.map(|c| curved(c).clamp(0.0, 1.0));
    Rgba { r, g, b, a: alpha }
}

/// A length, or a part of `whole`, sums included; `None` for what is neither.
pub fn len(v: &str, whole: f32) -> Option<f32> {
    if let Some(("calc", inside)) = call(v) {
        let mut sum = 0.0;
        let mut sign = 1.0;
        for w in words(inside) {
            match w {
                "+" => sign = 1.0,
                "-" => sign = -1.0,
                w => sum += sign * len(w, whole)?,
            }
        }
        return Some(sum);
    }
    match number(v)? {
        (n, "%") => Some(n / 100.0 * whole),
        (n, "px") => Some(n),
        (0.0, "") => Some(0.0),
        _ => None,
    }
}
/// Where a thing goes along a side with `free` room left, from a word or a length.
fn along(v: &str, free: f32) -> Option<f32> {
    match v {
        "left" | "top" => Some(0.0),
        "center" => Some(free / 2.0),
        "right" | "bottom" => Some(free),
        v => len(v, free),
    }
}
/// `object-position` or `background-position`, in the room left.
pub fn place(v: &str, free: [f32; 2]) -> Option<[f32; 2]> {
    let all: Vec<&str> = words(v).collect();
    match all[..] {
        [x] => Some([along(x, free[0])?, free[1] / 2.0]),
        [x, y] => Some([along(x, free[0])?, along(y, free[1])?]),
        _ => None,
    }
}

/// A gradient of CSS over a box; `None` for one SVG has no word for.
pub fn gradient(v: &str, [x, y, w, h]: Rect) -> Option<Paint> {
    let (name, inside) = call(v)?;
    let (kind, again) = name.strip_prefix("repeating-").map_or((name, false), |k| (k, true));
    let mut args: Vec<&str> = list(inside).collect();
    let head = args.first().copied().filter(|a| color(words(a).next().unwrap_or("")).is_none()).unwrap_or("");
    if !head.is_empty() {
        args.remove(0);
    }
    // `in oklab`, among the words of the shape.
    let mut head: Vec<&str> = words(head).collect();
    let mut space = None;
    if let Some(i) = head.iter().position(|w| *w == "in") {
        let end = (i + 2).min(head.len());
        space = head.drain(i..end).nth(1)
    }
    // Colours of the new kinds mix the new way unless told.
    let new = |a: &&str| ["ok", "color(", "lab(", "lch("].iter().any(|n| a.starts_with(n));
    let even = match space {
        Some("oklab") => true,
        Some("srgb") => false,
        None => args.iter().any(new),
        Some(_) => return None,
    };
    match kind {
        "linear-gradient" => {
            let (dx, dy) = match head[..] {
                [] => (0.0, 1.0),
                [a] => {
                    let a = angle(a)?;
                    (a.sin(), -a.cos())
                }
                ["to", side] => match side {
                    "top" => (0.0, -1.0),
                    "bottom" => (0.0, 1.0),
                    "left" => (-1.0, 0.0),
                    "right" => (1.0, 0.0),
                    _ => return None,
                },
                ["to", a, b] => {
                    let has = |s| a == s || b == s;
                    // The middle line goes through the two other corners.
                    let (dx, dy) = (if has("left") { -h } else { h }, if has("top") { -w } else { w });
                    let l = dx.hypot(dy).max(1e-6);
                    (dx / l, dy / l)
                }
                _ => return None,
            };
            let length = ((w * dx).abs() + (h * dy).abs()).max(1e-3);
            let mut stops = stops(&args, length, even)?;
            if again {
                stops = repeated(stops, 1.0)?
            }
            let at = |t: f32| [x + w / 2.0 + dx * length * (t - 0.5), y + h / 2.0 + dy * length * (t - 0.5)];
            let (lo, hi) = (stops[0].0.min(0.0), stops[stops.len() - 1].0.max(1.0));
            stops.iter_mut().for_each(|s| s.0 = (s.0 - lo) / (hi - lo));
            Some(Paint::Linear { from: at(lo), to: at(hi), stops })
        }
        "radial-gradient" => {
            let split = head.iter().position(|w| *w == "at").unwrap_or(head.len());
            let at = if split < head.len() { place(&head[split + 1..].join(" "), [w, h])? } else { [w / 2.0, h / 2.0] };
            let shape = &head[..split];
            let sizes: Vec<&str> = shape.iter().filter(|w| !matches!(**w, "circle" | "ellipse")).copied().collect();
            let circle = shape.contains(&"circle") || sizes.len() == 1 && number(sizes[0]).is_some();
            let near = |i: usize, far: bool| {
                let (a, b) = (at[i].abs(), ([w, h][i] - at[i]).abs());
                if far { a.max(b) } else { a.min(b) }
            };
            let radii = match sizes[..] {
                [r] if number(r).is_some() => [len(r, w)?; 2],
                [a, b] => [len(a, w)?, len(b, h)?],
                [] | [_] => {
                    let word = sizes.first().copied().unwrap_or("farthest-corner");
                    let far = word.starts_with("farthest");
                    let r = [near(0, far), near(1, far)];
                    match (word.ends_with("corner"), circle) {
                        (true, true) => [r[0].hypot(r[1]); 2],
                        (true, false) => r.map(|r| r * std::f32::consts::SQRT_2),
                        (false, true) => [if far { r[0].max(r[1]) } else { r[0].min(r[1]) }; 2],
                        (false, false) => r,
                    }
                }
                _ => return None,
            }
            .map(|r| r.max(1e-3));
            let mut stops = stops(&args, radii[0], even)?;
            if again {
                let far = (near(0, true) / radii[0]).hypot(near(1, true) / radii[1]);
                stops = repeated(stops, far)?
            }
            // Nothing is nearer than the middle.
            if stops[0].0 < 0.0 {
                let first = at_zero(&stops);
                stops.retain(|s| s.0 >= 0.0);
                stops.insert(0, (0.0, first))
            }
            let far = stops[stops.len() - 1].0.max(1.0);
            stops.iter_mut().for_each(|s| s.0 /= far);
            Some(Paint::Radial { at: [x + at[0], y + at[1]], radii: radii.map(|r| r * far), stops })
        }
        _ => None,
    }
}

/// In radians, 0 up and then clockwise.
pub fn angle(v: &str) -> Option<f32> {
    Some(match number(v)? {
        (n, "deg") => n.to_radians(),
        (n, "rad") => n,
        (n, "turn") => n * std::f32::consts::TAU,
        (n, "grad") => (n * 0.9).to_radians(),
        (0.0, "") => 0.0,
        _ => return None,
    })
}

/// The stops with their places, those mixed another way than SVG does cut in smaller ones.
fn stops(args: &[&str], length: f32, even: bool) -> Option<Vec<Stop>> {
    let mut said: Vec<(Option<f32>, Rgba)> = vec![];
    for a in args {
        let mut w = words(a);
        let c = color(w.next()?)?;
        let places: Vec<f32> = w.map(|p| len(p, length).map(|v| v / length)).collect::<Option<_>>()?;
        match places[..] {
            [] => said.push((None, c)),
            [a] => said.push((Some(a), c)),
            [a, b] => said.extend([(Some(a), c), (Some(b), c)]),
            _ => return None,
        }
    }
    let last = said.len().checked_sub(1)?;
    said[0].0.get_or_insert(0.0);
    said[last].0.get_or_insert(1.0);
    let mut most = f32::MIN;
    for s in &mut said {
        if let Some(v) = &mut s.0 {
            most = most.max(*v);
            *v = most
        }
    }
    let mut placed: Vec<Stop> = vec![];
    for i in 0..said.len() {
        let at = said[i].0.unwrap_or_else(|| {
            let next = (i..said.len()).find_map(|k| said[k].0.map(|v| (k, v))).unwrap_or((last, 1.0));
            let (k, from) = (i - 1, placed[i - 1].0);
            from + (next.1 - from) / (next.0 - k) as f32
        });
        placed.push((at, said[i].1))
    }
    let mut out = vec![placed[0]];
    for p in placed.windows(2) {
        let (a, b) = (p[0], p[1]);
        let differ = [a.1.r - b.1.r, a.1.g - b.1.g, a.1.b - b.1.b].iter().any(|d| d.abs() > 0.004);
        if b.0 > a.0 && differ && (even || a.1.a != b.1.a) {
            const PARTS: u8 = 12;
            for i in 0..=PARTS {
                let t = f32::from(i) / f32::from(PARTS);
                // A clear end has no colour of its own: it is the one it fades from.
                let c = mix(a.1, b.1, t.clamp(0.002, 0.998), even);
                out.push((a.0 + (b.0 - a.0) * t, Rgba { a: a.1.a + (b.1.a - a.1.a) * t, ..c }))
            }
        }
        out.push(b)
    }
    out.dedup();
    Some(out)
}
fn mix(a: Rgba, b: Rgba, t: f32, even: bool) -> Rgba {
    let alpha = a.a + (b.a - a.a) * t;
    let (p, q) = if even { (to_oklab(a), to_oklab(b)) } else { ([a.r, a.g, a.b], [b.r, b.g, b.b]) };
    let one: [f32; 3] = std::array::from_fn(|i| (p[i] * a.a * (1.0 - t) + q[i] * b.a * t) / alpha.max(1e-6));
    if even { from_oklab(one, alpha) } else { Rgba { r: one[0], g: one[1], b: one[2], a: alpha } }
}
/// The colour of a gradient at 0.
fn at_zero(all: &[Stop]) -> Rgba {
    let Some(i) = all.iter().position(|s| s.0 >= 0.0) else { return all[all.len() - 1].1 };
    if i == 0 {
        return all[0].1;
    }
    let (a, b) = (all[i - 1], all[i]);
    a.1.mix(b.1, -a.0 / (b.0 - a.0).max(1e-6))
}
/// A gradient that starts again, from 0 to `most`, written out.
fn repeated(all: Vec<Stop>, most: f32) -> Option<Vec<Stop>> {
    let first = all[0].0;
    let step = all[all.len() - 1].0 - first;
    if step <= 1e-4 {
        return Some(vec![(0.0, all[all.len() - 1].1)]);
    }
    let start = (-first / step).floor() as i32;
    let end = ((most - first) / step).ceil() as i32;
    if (end - start) as usize * all.len() > 600 {
        return None;
    }
    Some((start..end).flat_map(|k| all.iter().map(move |s| (s.0 + k as f32 * step, s.1))).collect())
}

/// Where one picture of a background goes: its first tile, and whether it goes on beside and below.
/// `area` is what it is placed in; `own` the picture's own size, if it has one. `None` for spaced tiles.
pub fn tile(area: Rect, own: Option<[f32; 2]>, size: &str, position: &str, repeat: &str) -> Option<(Rect, [bool; 2])> {
    let room = [area[2], area[3]];
    let ratio = own.filter(|o| o[0] > 0.0 && o[1] > 0.0);
    let mut two = words(size);
    let (a, b) = (two.next().unwrap_or("auto"), two.next().unwrap_or("auto"));
    let mut got = match (a, ratio) {
        ("cover" | "contain", None) => room,
        ("cover" | "contain", Some(o)) => {
            let (x, y) = (room[0] / o[0], room[1] / o[1]);
            let k = if a == "cover" { x.max(y) } else { x.min(y) };
            [o[0] * k, o[1] * k]
        }
        _ => match (if a == "auto" { None } else { Some(len(a, room[0])?) }, if b == "auto" { None } else { Some(len(b, room[1])?) }) {
            (Some(w), Some(h)) => [w, h],
            (Some(w), None) => [w, ratio.map_or(room[1], |o| w * o[1] / o[0])],
            (None, Some(h)) => [ratio.map_or(room[0], |o| h * o[0] / o[1]), h],
            (None, None) => ratio.unwrap_or(room),
        },
    };
    let mut ways = words(repeat);
    let first = ways.next().unwrap_or("repeat");
    let ways = match (first, ways.next()) {
        ("repeat-x", _) => ["repeat", "no-repeat"],
        ("repeat-y", _) => ["no-repeat", "repeat"],
        (a, b) => [a, b.unwrap_or(a)],
    };
    for i in 0..2 {
        match ways[i] {
            "space" => return None,
            "round" if got[i] > 0.0 => {
                let k = (room[i] / got[i]).round().max(1.0);
                got[i] = room[i] / k
            }
            _ => {}
        }
    }
    let at = place(position, [room[0] - got[0], room[1] - got[1]])?;
    Some(([area[0] + at[0], area[1] + at[1], got[0], got[1]], ways.map(|w| w != "no-repeat")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_goes_from_side_to_side() {
        let Some(Paint::Linear { from, to, stops }) = gradient("linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255) 20px, rgb(0, 0, 0))", [10.0, 0.0, 100.0, 50.0]) else { panic!() };
        assert_eq!((from[0].round(), to[0].round(), from[1].round()), (10.0, 110.0, 25.0));
        assert_eq!(stops.iter().map(|s| s.0).collect::<Vec<_>>(), [0.0, 0.2, 1.0])
    }
    #[test]
    fn a_corner_is_the_end_of_a_line() {
        let Some(Paint::Linear { from, to, .. }) = gradient("linear-gradient(to right bottom, red, blue)", [0.0, 0.0, 200.0, 100.0]) else { panic!() };
        // The line at half goes through the corners it does not lead to.
        let (d, m) = ([to[0] - from[0], to[1] - from[1]], [200.0 - 100.0, -50.0]);
        assert!((d[0] * m[0] + d[1] * m[1]).abs() < 0.01)
    }
    #[test]
    fn stripes_are_written_out() {
        let Some(Paint::Linear { stops, .. }) = gradient("repeating-linear-gradient(90deg, red 0px, red 10px, blue 10px, blue 20px)", [0.0, 0.0, 40.0, 10.0]) else { panic!() };
        assert_eq!(stops.len(), 8);
        assert_eq!(stops[4], (0.5, Rgba::of(0xff0000ff)))
    }
    #[test]
    fn what_fades_keeps_its_colour() {
        let Some(Paint::Linear { stops, .. }) = gradient("linear-gradient(rgb(255, 0, 0), rgba(0, 0, 0, 0))", [0.0, 0.0, 10.0, 10.0]) else { panic!() };
        assert!(stops.iter().rev().skip(1).all(|s| s.1.r > 0.99));
        assert!(color("color(srgb 1 0.5 0 / 0.5)").is_some_and(|c| c == Rgba::of(0xff800080)))
    }
    #[test]
    fn circles_reach_their_corner() {
        let Some(Paint::Radial { at, radii, .. }) = gradient("radial-gradient(circle at 0px 0px, red, blue)", [5.0, 5.0, 30.0, 40.0]) else { panic!() };
        assert_eq!((at, radii), ([5.0, 5.0], [50.0, 50.0]))
    }
    #[test]
    fn tiles_find_their_place() {
        let t = tile([0.0, 0.0, 100.0, 50.0], Some([10.0, 10.0]), "cover", "50% 50%", "no-repeat").unwrap();
        assert_eq!(t, ([0.0, -25.0, 100.0, 100.0], [false, false]));
        let t = tile([0.0, 0.0, 100.0, 50.0], None, "20px 10px", "calc(100% - 10px) 0px", "repeat-x").unwrap();
        assert_eq!(t, ([70.0, 0.0, 20.0, 10.0], [true, false]))
    }
}
