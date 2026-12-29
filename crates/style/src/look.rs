// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is said once for a whole layer: how it is turned, seen, cut and held between two sizes.
use crate::flow::{Sizing, Where, set_sizing, sizing};
use crate::letters::Extent;
use crate::paint::Blend;
use crate::props::{member, num, num_of, restyle, set};
use crate::value::{calls, number, px, share, show, to_px};
use crate::{Rules, Said};
use kalka_doc::{Doc, Id};

/// How far a layer is turned, in degrees, clockwise.
pub fn turn(s: Said, id: Id) -> f32 {
    let degrees = |v: &str| number(v).map(|_| angle(v));
    let transform = s.get(id, "transform");
    let own = calls(&transform).find(|c| matches!(c.0, "rotate" | "rotateZ")).and_then(|c| degrees(c.1));
    own.or_else(|| degrees(&s.get(id, "rotate"))).unwrap_or(0.0)
}
/// The transform of a layer without one of its functions.
fn without(s: Said, id: Id, gone: impl Fn(&str, &str) -> bool) -> Vec<String> {
    calls(&s.get(id, "transform")).filter(|c| !gone(c.0, c.1)).map(|c| format!("{}({})", c.0, c.1)).collect()
}
/// Turns a layer around its middle. The angle is kept between -180 and 180.
pub fn set_turn(d: &mut Doc, rules: &Rules, id: Id, degrees: f32) {
    let s = Said { doc: d, rules };
    let mut a = degrees.rem_euclid(360.0);
    if a > 180.0 {
        a -= 360.0
    }
    let a = show(a, 2);
    let mut all = without(s, id, |f, _| matches!(f, "rotate" | "rotateZ"));
    if a != "0" {
        // It turns in its own plane: after what tilts it.
        let after = all.iter().rposition(|f| SPACE.iter().any(|n| f.split('(').next() == Some(n))).map_or(0, |i| i + 1);
        all.insert(after, format!("rotate({a}deg)"))
    }
    let mut css = vec![("transform", all.join(" "))];
    if !s.get(id, "rotate").is_empty() {
        css.push(("rotate", String::new()))
    }
    restyle(d, id, &css)
}
/// What takes a layer out of the page.
const SPACE: [&str; 5] = ["perspective", "rotateX", "rotateY", "translateZ", "rotate3d"];

/// How a layer is tilted in space.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Tilt {
    /// Degrees about the line across it, then about the one down it, as CSS counts them.
    pub x: f32,
    pub y: f32,
    /// How near the eye is, in pixels. `None` from infinitely far, where lines stay parallel.
    pub lens: Option<f32>,
    /// How much nearer than the page it is, in pixels.
    pub lift: f32,
}
impl Tilt {
    pub fn is_flat(&self) -> bool {
        self.x == 0.0 && self.y == 0.0 && self.lift == 0.0
    }
    /// With an eye that suits a layer of this size, when it was flat until now.
    pub fn seen_from(self, (w, h): (f32, f32)) -> Tilt {
        let lens = self.lens.unwrap_or(((w.max(h) * 2.5 / 100.0).round() * 100.0).clamp(400.0, 5000.0));
        Tilt { lens: Some(lens), ..self }
    }
}
pub fn tilt(s: Said, id: Id) -> Tilt {
    let v = s.get(id, "transform");
    let mut t = Tilt::default();
    for (f, a) in calls(&v) {
        match f {
            "perspective" => t.lens = px(a),
            "rotateX" => t.x += angle(a),
            "rotateY" => t.y += angle(a),
            "translateZ" => t.lift += px(a).unwrap_or(0.0),
            _ => {}
        }
    }
    t
}
/// Tilts a layer about its middle; what else moves, turns or scales it stays.
pub fn set_tilt(d: &mut Doc, id: Id, to: &Tilt) {
    let s = Said::of(d);
    let mut all = without(s, id, |f, _| matches!(f, "perspective" | "rotateX" | "rotateY" | "translateZ"));
    // What moves it on the page comes first: the eye goes with it.
    let after = all.iter().take_while(|f| f.starts_with("translate")).count();
    let mut new = vec![];
    if !to.is_flat() {
        if let Some(l) = to.lens.filter(|l| *l > 0.0) {
            new.push(format!("perspective({}px)", show(l, 0)))
        }
        if to.lift != 0.0 {
            new.push(format!("translateZ({}px)", show(to.lift, 0)))
        }
        for (n, v) in [("rotateX", to.x), ("rotateY", to.y)] {
            if v != 0.0 {
                new.push(format!("{n}({}deg)", show(v, 2)))
            }
        }
    }
    all.splice(after..after, new);
    restyle(d, id, &[("transform", all.join(" "))])
}
fn angle(v: &str) -> f32 {
    number(v).map_or(0.0, |(n, u)| match u {
        "turn" => n * 360.0,
        "rad" => n.to_degrees(),
        "grad" => n * 0.9,
        _ => n,
    })
}
/// Mirrors a layer in its place; a second time brings it back.
pub fn flip(d: &mut Doc, rules: &Rules, id: Id, across: bool) {
    let s = Said { doc: d, rules };
    let name = if across { "scaleX" } else { "scaleY" };
    let is_mirror = |f: &str, v: &str| f == name && v.trim() == "-1";
    let was = calls(&s.get(id, "transform")).any(|c| is_mirror(c.0, c.1));
    let mut all = without(s, id, is_mirror);
    if !was {
        all.push(format!("{name}(-1)"))
    }
    restyle(d, id, &[("transform", all.join(" "))])
}

pub fn opacity(s: Said, id: Id) -> f32 {
    share(&s.get(id, "opacity")).unwrap_or(1.0).clamp(0.0, 1.0)
}
pub fn set_opacity(d: &mut Doc, id: Id, to: f32) {
    let to = to.clamp(0.0, 1.0);
    restyle(d, id, &[("opacity", if to == 1.0 { String::new() } else { show(to, 4) })])
}
pub fn blend(s: Said, id: Id) -> Blend {
    match Blend::of(&s.get(id, "mix-blend-mode")) {
        Some(b) if b != Blend::Normal => b,
        _ if member(s.doc, id, "blendMode").is_some_and(|m| m == "NORMAL") => Blend::Normal,
        _ => Blend::Pass,
    }
}
pub fn set_blend(d: &mut Doc, id: Id, to: Blend) {
    restyle(d, id, &[("mix-blend-mode", if to.is_plain() { "" } else { to.css() })]);
    if to == Blend::Normal {
        // CSS says the same of both: a frame that does not let its layers through is told apart here.
        set(d, id, [("blendMode", Some("NORMAL".into()))])
    }
}
pub fn clips(s: Said, id: Id) -> bool {
    matches!(&*s.get(id, "overflow"), "hidden" | "clip")
}
pub fn set_clips(d: &mut Doc, id: Id, on: bool) {
    restyle(d, id, &[("overflow", if on { "hidden" } else { "" })])
}
/// How much corners ease into the sides, from 0 to 1.
pub fn smoothing(d: &Doc, id: Id) -> f32 {
    num_of(member(d, id, "cornerSmoothing").as_ref(), 0.0)
}
pub fn set_smoothing(d: &mut Doc, id: Id, to: f32) {
    let to = to.clamp(0.0, 1.0);
    set(d, id, [("cornerSmoothing", (to > 0.0).then(|| num(to)))])
}

/// The least and the most of the width and of the height, in this order.
pub const LIMITS: [&str; 4] = ["min-width", "max-width", "min-height", "max-height"];
pub fn limits(s: Said, id: Id) -> [Option<f32>; 4] {
    LIMITS.map(|n| px(&s.get(id, n)))
}
pub fn set_limit(d: &mut Doc, id: Id, which: usize, to: Option<f32>) {
    restyle(d, id, &[(LIMITS[which.min(3)], to.map(|n| to_px(n.max(0.0))).unwrap_or_default())])
}

pub fn extent(s: Said, id: Id) -> Extent {
    match [true, false].map(|a| sizing(s, id, a)) {
        [Sizing::Hug, Sizing::Hug] => Extent::Width,
        [_, Sizing::Hug] => Extent::Height,
        _ => Extent::Fixed,
    }
}
pub fn set_extent(d: &mut Doc, rules: &Rules, id: Id, to: Extent, at: Where) {
    restyle(d, id, &[("white-space", if to == Extent::Width { "pre" } else { "pre-wrap" })]);
    for across in [true, false] {
        let hug = match to {
            Extent::Width => true,
            Extent::Height => !across,
            Extent::Fixed => false,
        };
        let now = sizing(Said { doc: d, rules }, id, across);
        if hug != (now == Sizing::Hug) {
            set_sizing(d, rules, id, across, if hug { Sizing::Hug } else { Sizing::Fixed }, at)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_doc::name;

    fn one(style: &str) -> (Doc, Id, Rules) {
        let mut d = Doc::new();
        let (page, _) = d.read_page(&format!("<body><section><div style='{style}'></div></section></body>"));
        let id = d.layers(d.layers(page).next().unwrap()).next().unwrap();
        (d, id, Rules::default())
    }

    #[test]
    fn a_turn_and_a_mirror_live_together() {
        let (mut d, id, r) = one("transform: scaleX(-1)");
        set_turn(&mut d, &r, id, 270.0);
        assert_eq!(d.style(id, "transform"), "rotate(-90deg) scaleX(-1)");
        assert_eq!(turn(Said { doc: &d, rules: &r }, id), -90.0);
        flip(&mut d, &r, id, true);
        flip(&mut d, &r, id, false);
        assert_eq!(d.style(id, "transform"), "rotate(-90deg) scaleY(-1)");
        flip(&mut d, &r, id, false);
        set_turn(&mut d, &r, id, 0.0);
        assert_eq!(d.style(id, "transform"), "");
        let (d, id, r) = one("rotate: .25turn");
        assert_eq!(turn(Said { doc: &d, rules: &r }, id), 90.0);
    }

    #[test]
    fn plain_values_leave_nothing_behind() {
        let (mut d, id, r) = one("");
        set_opacity(&mut d, id, 0.4);
        set_blend(&mut d, id, Blend::Multiply);
        set_clips(&mut d, id, true);
        let s = Said { doc: &d, rules: &r };
        assert_eq!((opacity(s, id), blend(s, id), clips(s, id)), (0.4, Blend::Multiply, true));
        set_opacity(&mut d, id, 1.0);
        set_blend(&mut d, id, Blend::Pass);
        set_clips(&mut d, id, false);
        assert_eq!((d.attr(id, name::STYLE), blend(Said { doc: &d, rules: &r }, id)), ("", Blend::Pass));
        set_blend(&mut d, id, Blend::Normal);
        assert_eq!(blend(Said { doc: &d, rules: &r }, id), Blend::Normal);
    }
}
