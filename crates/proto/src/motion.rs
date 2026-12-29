// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A layer's own animation and its effects under the pointer. They are plain CSS and classes, `kalka-*`,
//! that the official app and exported pages play as they are.
use crate::ease::curve_at;
use crate::model::Way;
use crate::words;
use kalka_doc::{Doc, Id, name, px_text};
use kalka_style::value::{self, show};

words! {
    Preset {
        Appear "kalka-appear" "Appear",
        Slide "kalka-slide" "Slide",
        Zoom "kalka-zoom" "Zoom",
        Blur "kalka-blur" "Blur in",
        Rotate "kalka-rotate" "Turn in",
        // A slide on each layer inside: `of` never finds it.
        Cascade "kalka-cascade" "Cascade",
        Marquee "kalka-marquee" "Infinite scroll",
        Parallax "kalka-parallax" "Parallax",
    }
}
impl Preset {
    pub fn slides(self) -> bool {
        matches!(self, Preset::Slide | Preset::Cascade)
    }
    /// Plays once and rests, rather than again and again or with the scroll.
    pub fn rests(self) -> bool {
        !matches!(self, Preset::Marquee | Preset::Parallax)
    }
}

/// How far a slide comes from.
const DISTANCE: f32 = 24.0;
/// How much later each layer of a cascade starts, in milliseconds.
pub(crate) const CASCADE: f32 = 80.0;

/// Times are in milliseconds here, as in the CSS.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Motion {
    pub preset: Preset,
    pub duration: f32,
    pub delay: f32,
    /// 0 is an even pace, 1 starts fast and settles softly.
    pub smooth: f32,
    pub bounce: f32,
    /// Where a slide goes.
    pub way: Way,
    pub distance: f32,
}

/// A layer drawn beside its place: larger or turned around its middle, fainter or blurred.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Drawn {
    pub x: f32,
    pub y: f32,
    pub scale: f32,
    pub opacity: f32,
    /// Degrees.
    pub turn: f32,
    /// Pixels.
    pub blur: f32,
}
impl Drawn {
    pub const REST: Drawn = Drawn { x: 0.0, y: 0.0, scale: 1.0, opacity: 1.0, turn: 0.0, blur: 0.0 };
}

impl Motion {
    pub fn new(preset: Preset) -> Motion {
        let (duration, smooth) = match preset {
            Preset::Zoom => (500.0, 0.8),
            Preset::Blur => (700.0, 0.6),
            Preset::Cascade => (500.0, 0.7),
            Preset::Marquee => (20000.0, 0.0),
            Preset::Parallax => (1200.0, 0.0),
            _ => (600.0, 0.7),
        };
        Motion { preset, duration, delay: 0.0, smooth, bounce: 0.0, way: Way::Top, distance: DISTANCE }
    }
    /// How far it is, some milliseconds after its screen came.
    pub fn at(&self, ms: f32) -> f32 {
        let long = self.duration.max(1.0);
        if self.preset == Preset::Marquee {
            return (ms / long).rem_euclid(1.0);
        }
        let t = ((ms - self.delay) / long).clamp(0.0, 1.0);
        if self.bounce > 0.0 {
            bounced(self.bounce, t)
        } else if self.smooth <= 0.0 {
            t
        } else {
            curve_at(curve(self.smooth), t)
        }
    }
    /// When it has nothing more to show; never for one that goes on.
    pub fn ends(&self) -> f32 {
        match self.preset {
            Preset::Marquee => f32::INFINITY,
            Preset::Parallax => 0.0,
            _ => self.delay + self.duration,
        }
    }
    /// The layer, `w` wide, when its animation is at `t`.
    pub fn drawn(&self, t: f32, w: f32) -> Drawn {
        let left = 1.0 - t;
        let opacity = t.clamp(0.0, 1.0);
        let grows = |by| Drawn { scale: 1.0 - by * left, opacity, ..Drawn::REST };
        match self.preset {
            Preset::Appear => grows(0.04),
            Preset::Zoom => grows(0.2),
            Preset::Rotate => Drawn { turn: -8.0 * left, ..grows(0.06) },
            Preset::Blur => Drawn { blur: (12.0 * left).max(0.0), ..grows(0.0) },
            Preset::Marquee => Drawn { x: -0.5 * w * t, ..Drawn::REST },
            Preset::Parallax => Drawn::REST,
            Preset::Slide | Preset::Cascade => {
                let (x, y) = self.start();
                Drawn { x: x * left, y: y * left, opacity, ..Drawn::REST }
            }
        }
    }
    /// Where a slide starts: below the layer to go up.
    fn start(&self) -> (f32, f32) {
        let (x, y) = self.way.step();
        let d = self.distance.round();
        (-x * d, -y * d)
    }

    fn easing(&self) -> String {
        if self.bounce > 0.0 {
            return spring_css(self.bounce);
        }
        if self.smooth <= 0.0 {
            return "linear".into();
        }
        let c = curve(self.smooth).map(|n| show(n, 2));
        format!("cubic-bezier({})", c.join(", "))
    }
    fn css(&self, delay: f32) -> Css {
        let mut out = CLEAR.map(|n| (n, String::new()));
        let word = if self.preset == Preset::Cascade { Preset::Slide } else { self.preset }.word();
        out[0].1 = match self.preset {
            Preset::Parallax => format!("{word} linear both"),
            Preset::Marquee => format!("{word} {}ms linear infinite", self.duration.round()),
            _ => format!("{word} {}ms {} {}ms both", self.duration.round(), self.easing(), delay.round()),
        };
        if self.preset == Preset::Parallax {
            out[1].1 = "view()".into()
        }
        if self.preset.slides() {
            let (x, y) = self.start();
            if x != 0.0 {
                out[3].1 = px_text(x)
            }
            if y != DISTANCE {
                out[4].1 = if y == 0.0 { "0".into() } else { px_text(y) }
            }
        }
        if self.bounce > 0.0 {
            out[5].1 = show(self.bounce, 2)
        }
        out
    }
}

type Css = [(&'static str, String); 6];
const CLEAR: [&str; 6] = ["animation", "animation-timeline", "--kalka-cascade", "--kalka-from-x", "--kalka-from-y", "--kalka-bounce"];

fn curve(smooth: f32) -> [f32; 4] {
    [0.25 - 0.09 * smooth, smooth, 1.0 - 0.7 * smooth, 1.0]
}
/// A spring from 0 to 1 that rests at the end.
pub(crate) fn bounced(bounce: f32, t: f32) -> f32 {
    if t >= 1.0 {
        return 1.0;
    }
    let damping = 1.0 - 0.75 * bounce.clamp(0.0, 1.0);
    // It has a thousandth of its way left at the end.
    let f = 6.9 / damping;
    let w = f * (1.0 - damping * damping).sqrt();
    1.0 - (-damping * f * t).exp() * ((w * t).cos() + damping * f / w * (w * t).sin())
}

pub(crate) fn spring_css(bounce: f32) -> String {
    let all: Vec<String> = (0..=32).map(|i| show(bounced(bounce, i as f32 / 32.0), 3)).collect();
    format!("linear({})", all.join(", "))
}

fn ms(word: &str) -> Option<f32> {
    let (n, unit) = value::number(word)?;
    match unit {
        "ms" => Some(n),
        "s" => Some(n * 1000.0),
        _ => None,
    }
}
fn read_css(d: &Doc, id: Id) -> Option<Motion> {
    let mut words = value::words(d.style(id, "animation"));
    let first = words.next()?;
    let mut m = Motion::new(Preset::of(first).filter(|p| *p != Preset::Cascade)?);
    let mut times = 0;
    for w in words {
        if let Some(t) = ms(w) {
            if times == 0 { m.duration = t } else { m.delay = t }
            times += 1
        } else if w == "linear" {
            m.smooth = 0.0
        } else if let Some(("cubic-bezier", inner)) = value::call(w) {
            m.smooth = value::list(inner).nth(1).and_then(|n| n.trim().parse().ok()).unwrap_or(0.7f32).clamp(0.0, 1.0)
        }
    }
    let number = |k, other| value::number(d.style(id, k)).map_or(other, |n| n.0);
    m.bounce = number("--kalka-bounce", 0.0).clamp(0.0, 1.0);
    if m.preset.slides() {
        let (x, y) = (number("--kalka-from-x", 0.0), number("--kalka-from-y", DISTANCE));
        (m.way, m.distance) = match (x, y) {
            (x, _) if x > 0.0 => (Way::Left, x),
            (x, _) if x < 0.0 => (Way::Right, -x),
            (_, y) if y < 0.0 => (Way::Bottom, -y),
            (_, y) => (Way::Top, y),
        }
    }
    Some(m)
}
/// The animation a layer plays, read from its CSS. A cascade is on the layers inside.
pub fn read(d: &Doc, id: Id) -> Option<Motion> {
    if d.style(id, "--kalka-cascade").is_empty() {
        return read_css(d, id);
    }
    let first = d.layers(id).find_map(|k| read_css(d, k)).unwrap_or(Motion::new(Preset::Cascade));
    Some(Motion { preset: Preset::Cascade, ..first })
}
/// Gives a layer an animation, or takes it away.
pub fn write(d: &mut Doc, id: Id, m: Option<Motion>) {
    let own = !d.is_editing();
    if own {
        d.begin("Animate a layer")
    }
    crate::css::clear(d, id);
    let none = CLEAR.map(|n| (n, String::new()));
    let cascade = m.filter(|m| m.preset == Preset::Cascade);
    if cascade.is_some() || !d.style(id, "--kalka-cascade").is_empty() {
        let mut n = 0.0;
        for k in d.layers(id).collect::<Vec<_>>() {
            match cascade.filter(|_| !d.has_attr(k, name::HIDDEN)) {
                Some(m) => {
                    d.set_styles(k, &m.css(m.delay + n * CASCADE));
                    n += 1.0
                }
                None => d.set_styles(k, &none),
            }
        }
    }
    match m {
        Some(m) if cascade.is_none() => d.set_styles(id, &m.css(m.delay)),
        _ => {
            let mut to = none;
            if cascade.is_some() {
                to[2].1 = format!("{CASCADE}ms")
            }
            d.set_styles(id, &to)
        }
    }
    if own {
        d.commit()
    }
}

// ---- effects under the pointer

words! {
    Hover {
        None "none" "Nothing",
        Grow "grow" "Grow",
        Lift "lift" "Lift",
        Brighten "brighten" "Brighten",
    }
}
words! {
    Press {
        None "none" "Nothing",
        Shrink "shrink" "Push in",
    }
}

const HOVER: &str = "kalka-hover-";
const PRESS: &str = "kalka-press-";

fn effect<'a>(d: &'a Doc, id: Id, start: &str) -> &'a str {
    d.attr(id, name::CLASS).split_whitespace().find_map(|c| c.strip_prefix(start)).unwrap_or("none")
}
fn set_effect(d: &mut Doc, id: Id, start: &str, to: &str) {
    let mut all: Vec<String> = d.attr(id, name::CLASS).split_whitespace().filter(|c| !c.starts_with(start)).map(str::to_string).collect();
    if to != "none" {
        all.push(format!("{start}{to}"))
    }
    if all.is_empty() { d.remove_attr(id, name::CLASS) } else { d.set_attr(id, name::CLASS, &all.join(" ")) }
}
pub fn hover(d: &Doc, id: Id) -> Hover {
    Hover::of(effect(d, id, HOVER)).unwrap_or(Hover::None)
}
pub fn press(d: &Doc, id: Id) -> Press {
    Press::of(effect(d, id, PRESS)).unwrap_or(Press::None)
}
pub fn set_hover(d: &mut Doc, id: Id, to: Hover) {
    set_effect(d, id, HOVER, to.word())
}
pub fn set_press(d: &mut Doc, id: Id, to: Press) {
    set_effect(d, id, PRESS, to.word())
}

/// The rules a page needs to move its layers by itself, going by the CSS and the classes given: the `@keyframes` of the
/// presets and of the keys, what `:hover` and `:active` do. The canvas does without, so nothing moves while one draws.
pub fn rules(source: &str) -> String {
    const FROM: &str = "translate: var(--kalka-from-x, 0) var(--kalka-from-y, 24px)";
    let says = |name: &str| {
        let ends = |c: Option<char>| !c.is_some_and(|c| c.is_alphanumeric() || c == '-');
        source.match_indices(name).any(|(at, _)| ends(source[..at].chars().next_back()) && ends(source[at + name.len()..].chars().next()))
    };
    let mut out = String::new();
    for (p, from, to) in [
        (Preset::Appear, "opacity: 0; scale: 0.96", ""),
        (Preset::Slide, &format!("opacity: 0; {FROM}"), ""),
        (Preset::Zoom, "opacity: 0; scale: 0.8", ""),
        (Preset::Blur, "opacity: 0; filter: blur(12px)", ""),
        (Preset::Rotate, "opacity: 0; rotate: -8deg; scale: 0.94", ""),
        (Preset::Marquee, "translate: 0 0", "to { translate: -50% 0 }"),
        (Preset::Parallax, "translate: 0 -12%", "to { translate: 0 12% }"),
    ] {
        if says(p.word()) {
            out.push_str(&format!("@keyframes {} {{ from {{ {from} }} {to} }}\n", p.word()))
        }
    }
    out.push_str(&crate::keys::keyframes(source));
    let effects: Vec<(&str, &str)> = [
        ("kalka-hover-grow", ":hover { scale: 1.04 }"),
        ("kalka-hover-lift", ":hover { translate: 0 -4px }"),
        ("kalka-hover-brighten", ":hover { filter: brightness(1.08) }"),
        ("kalka-press-shrink", ":active { scale: 0.96 }"),
    ]
    .into_iter()
    .filter(|e| says(e.0))
    .collect();
    if !effects.is_empty() {
        let all: Vec<String> = effects.iter().map(|e| format!(".{}", e.0)).collect();
        const EASE: &str = "200ms cubic-bezier(0.2, 0.8, 0.2, 1)";
        out.push_str(&format!("{} {{ transition: scale {EASE}, translate {EASE}, filter 200ms ease }}\n", all.join(", ")));
        effects.iter().for_each(|(name, does)| out.push_str(&format!(".{name}{does}\n")))
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guess::tests::{at, site};

    #[test]
    fn an_animation_reads_back_as_it_was() {
        let mut d = site();
        let id = at(&d, "t");
        let m = Motion { way: Way::Left, distance: 40.0, delay: 100.0, ..Motion::new(Preset::Slide) };
        write(&mut d, id, Some(m));
        assert_eq!(d.style(id, "animation"), "kalka-slide 600ms cubic-bezier(0.19, 0.7, 0.51, 1) 100ms both");
        assert_eq!(d.style(id, "--kalka-from-x"), "40px");
        assert_eq!(read(&d, id), Some(m));
        for p in Preset::ALL.iter().filter(|p| **p != Preset::Cascade) {
            let m = Motion { bounce: if p.rests() { 0.5 } else { 0.0 }, ..Motion::new(*p) };
            write(&mut d, id, Some(m));
            let back = read(&d, id).unwrap();
            assert_eq!((back.preset, back.bounce), (*p, m.bounce));
            assert_eq!(m.at(m.duration), if *p == Preset::Marquee { 0.0 } else { 1.0 })
        }
        write(&mut d, id, None);
        assert!(!d.has_attr(id, name::STYLE));
        set_hover(&mut d, id, Hover::Grow);
        set_press(&mut d, id, Press::Shrink);
        assert_eq!(d.attr(id, name::CLASS), "kalka-hover-grow kalka-press-shrink");
        set_hover(&mut d, id, Hover::None);
        assert_eq!((hover(&d, id), press(&d, id)), (Hover::None, Press::Shrink))
    }

    #[test]
    fn a_cascade_is_on_the_layers_inside() {
        let mut d = site();
        let (home, nav, h) = (at(&d, "home"), at(&d, "nav"), at(&d, "h"));
        write(&mut d, home, Some(Motion::new(Preset::Cascade)));
        assert_eq!((d.style(home, "--kalka-cascade"), d.style(home, "animation")), ("80ms", ""));
        assert!(d.style(nav, "animation").ends_with(" 0ms both") && d.style(h, "animation").ends_with(" 80ms both"));
        assert_eq!(read(&d, home), Some(Motion::new(Preset::Cascade)));
        d.undo();
        assert_eq!((d.style(home, "--kalka-cascade"), read(&d, h)), ("", None))
    }
}
