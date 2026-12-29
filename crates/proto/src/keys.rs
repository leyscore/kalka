// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Keys on a timeline: what a layer is at some moments, and how it goes from one to the next.
//!
//! There is no field for them in a file. A track is a CSS animation whose name says all its keys, as the
//! official app has them: `kalka-key-opacity-t0v0eo-t600v1eo 600ms linear 0ms both`. Whoever writes a page
//! makes its `@keyframes` from the name alone.
use crate::css;
use crate::ease::curve_at;
use crate::motion::{self, Drawn, Motion, Preset, bounced};
use crate::words;
use kalka_doc::{Doc, Id};
use kalka_style::value::{self, show};

words! {
    What {
        Opacity "opacity" "Opacity",
        Position "position" "Position",
        Scale "scale" "Scale",
        Rotation "rotation" "Rotation",
        Blur "blur" "Blur",
        Tilt "tilt" "3D tilt",
        Fill "fill" "Color",
        Ink "ink" "Color",
        Size "size" "Size",
        Radius "radius" "Corner radius",
        Shadow "shadow" "Shadow",
        Spacing "spacing" "Letter spacing",
        Draw "draw" "Drawn line",
    }
}
/// A value of a property: as many of these as it has parts, the others are 0.
pub type Value = [f32; 4];
pub const fn one(x: f32) -> Value {
    [x, 0.0, 0.0, 0.0]
}
pub const fn two(x: f32, y: f32) -> Value {
    [x, y, 0.0, 0.0]
}
impl What {
    /// How many numbers a value of it is. A color is red, green and blue to 255, and its opacity to 1. A line is how
    /// much of it is there, and how long it is at most in the units of its drawing.
    pub fn parts(self) -> usize {
        match self {
            What::Fill | What::Ink => 4,
            What::Position | What::Size | What::Tilt | What::Draw => 2,
            _ => 1,
        }
    }
    /// Its value on a layer nothing moves. What is painted goes by the layer: a color, a size.
    pub fn rest(self) -> Value {
        if matches!(self, What::Opacity | What::Scale | What::Draw) { one(1.0) } else { one(0.0) }
    }
    /// It changes how the layer is painted, not only where its picture goes.
    pub fn paints(self) -> bool {
        !matches!(self, What::Opacity | What::Position | What::Scale | What::Rotation | What::Blur)
    }
    pub(crate) fn css(self, v: Value) -> String {
        let n = |i: usize| show(v[i], 3);
        match self {
            What::Opacity => format!("opacity:{}", n(0)),
            What::Position => format!("translate:{}px {}px", n(0), n(1)),
            What::Scale => format!("scale:{}", n(0)),
            What::Rotation => format!("rotate:{}deg", n(0)),
            What::Blur => format!("filter:blur({}px)", show(v[0].max(0.0), 3)),
            What::Tilt => format!("transform:perspective({DEPTH}px) rotateX({}deg) rotateY({}deg)", n(0), n(1)),
            What::Fill | What::Ink => {
                let [r, g, b] = [0, 1, 2].map(|i| v[i].clamp(0.0, 255.0).round());
                format!("{}:rgba({r}, {g}, {b}, {})", if self == What::Fill { "background-color" } else { "color" }, show(v[3].clamp(0.0, 1.0), 3))
            }
            What::Size => format!("width:{}px;height:{}px", show(v[0].max(0.0), 3), show(v[1].max(0.0), 3)),
            What::Radius => format!("border-radius:{}px", show(v[0].max(0.0), 3)),
            What::Shadow => {
                let deep = v[0].max(0.0);
                format!("box-shadow:0px {}px {}px rgba(0, 0, 0, {})", show(deep / 2.0, 3), show(deep, 3), show((deep / 40.0).min(1.0) * 0.4, 3))
            }
            What::Spacing => format!("letter-spacing:{}px", n(0)),
            What::Draw => {
                let long = v[1].max(0.0);
                format!("stroke-dasharray:{0}px {0}px;stroke-dashoffset:{1}px", show(long, 3), show(long * (1.0 - v[0].clamp(0.0, 1.0)), 3))
            }
        }
    }
}
/// How far the eye is from a layer that tilts.
const DEPTH: u32 = 800;

/// How a value goes to the next key.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Pace {
    Even,
    In,
    Out,
    Both,
    /// How much it swings past its end, from 0 to 1.
    Spring(f32),
    /// Falls and bounces back, as a ball.
    Bounces,
    /// So many jumps of one length.
    Steps(u8),
    Hold,
    /// Made by hand: a CSS `cubic-bezier`.
    Curve([f32; 4]),
}
impl Pace {
    /// The same way seen from its end.
    pub(crate) fn back(self) -> Option<Pace> {
        match self {
            Pace::Even => Some(Pace::Even),
            _ => self.curve().map(|[a, b, c, d]| Pace::Curve([1.0 - c, 1.0 - d, 1.0 - a, 1.0 - b])),
        }
    }
    /// One of each kind, as it is when it is chosen.
    pub const ALL: [Pace; 9] = [Pace::Out, Pace::Both, Pace::In, Pace::Even, Pace::Spring(BOUNCE), Pace::Bounces, Pace::Steps(4), Pace::Hold, Pace::Curve([0.4, 0.0, 0.2, 1.0])];
    pub fn label(self) -> &'static str {
        match self {
            Pace::Even => "Even",
            Pace::In => "Speeds up",
            Pace::Out => "Slows down",
            Pace::Both => "Smooth",
            Pace::Spring(_) => "Spring",
            Pace::Bounces => "Bounces",
            Pace::Steps(_) => "In steps",
            Pace::Hold => "Hold, then jump",
            Pace::Curve(_) => "By hand",
        }
    }
    pub fn is_same_kind(self, o: Pace) -> bool {
        std::mem::discriminant(&self) == std::mem::discriminant(&o)
    }
    /// The curve it follows, for those that follow one: where one made by hand starts from.
    pub fn curve(self) -> Option<[f32; 4]> {
        match self {
            Pace::Even => Some([0.25, 0.25, 0.75, 0.75]),
            Pace::In => Some([0.7, 0.0, 0.84, 0.0]),
            Pace::Both => Some([0.65, 0.0, 0.35, 1.0]),
            Pace::Out => Some([0.16, 1.0, 0.3, 1.0]),
            Pace::Curve(c) => Some(c),
            _ => None,
        }
    }
    /// How much of the way is done at a share of its time.
    pub fn at(self, t: f32) -> f32 {
        let t = t.max(0.0);
        match self {
            _ if t >= 1.0 => 1.0,
            Pace::Even => t,
            Pace::Hold => 0.0,
            Pace::Spring(b) => bounced(b, t),
            Pace::Bounces => falls(t),
            Pace::Steps(n) => (t * f32::from(n)).floor() / f32::from(n.max(1)),
            _ => self.curve().map_or(t, |c| curve_at(c, t)),
        }
    }
    pub(crate) fn css(self) -> String {
        match self {
            Pace::Even => "linear".into(),
            Pace::Hold => "step-end".into(),
            Pace::Spring(b) => motion::spring_css(b),
            Pace::Bounces => {
                let all: Vec<String> = (0..=44).map(|i| show(falls(i as f32 / 44.0), 3)).collect();
                format!("linear({})", all.join(", "))
            }
            Pace::Steps(n) => format!("steps({})", n.max(1)),
            _ => format!("cubic-bezier({})", self.curve().unwrap_or_default().map(|n| show(n, 2)).join(", ")),
        }
    }
    /// In the name of an animation. The first six are those of the official app.
    pub(crate) fn word(self) -> String {
        match self {
            Pace::Even => "l".into(),
            Pace::In => "i".into(),
            Pace::Out => "o".into(),
            Pace::Both => "b".into(),
            Pace::Spring(BOUNCE) => "s".into(),
            Pace::Hold => "h".into(),
            Pace::Spring(b) => format!("s{}", written(b, 2)),
            Pace::Bounces => "r".into(),
            Pace::Steps(n) => format!("k{n}"),
            Pace::Curve(c) => format!("c{}", c.map(|n| written(n, 2)).join("w")),
        }
    }
    pub(crate) fn read(s: &str) -> Option<Pace> {
        let kind = s.chars().next()?;
        let rest = &s[kind.len_utf8()..];
        Some(match (kind, rest) {
            ('l', "") => Pace::Even,
            ('i', "") => Pace::In,
            ('o', "") => Pace::Out,
            ('b', "") => Pace::Both,
            ('s', "") => Pace::Spring(BOUNCE),
            ('h', "") => Pace::Hold,
            ('r', "") => Pace::Bounces,
            ('s', n) => Pace::Spring(number(n)?.clamp(0.0, 1.0)),
            ('k', n) => Pace::Steps(number(n)?.clamp(1.0, 60.0) as u8),
            ('c', n) => {
                let all: Vec<f32> = n.split('w').map(number).collect::<Option<_>>()?;
                let [a, b, c, d] = all[..] else { return None };
                Pace::Curve([a.clamp(0.0, 1.0), b.clamp(-2.0, 3.0), c.clamp(0.0, 1.0), d.clamp(-2.0, 3.0)])
            }
            _ => return None,
        })
    }
}
/// How far past its end the spring of the official app goes at first.
const BOUNCE: f32 = 0.5;
/// A ball that falls to 1 and bounces three times, each lower than the last.
fn falls(t: f32) -> f32 {
    // Where each bounce is highest, how long after the first touch, and what it lacks of 1 there.
    const FIRST: f32 = 4.0 / 11.0;
    let k = 1.0 / (FIRST * FIRST);
    for (middle, low) in [(6.0 / 11.0, 0.75), (9.0 / 11.0, 0.9375), (10.5 / 11.0, 0.984_375)] {
        if t < FIRST {
            return k * t * t;
        }
        let half = ((1.0f32 - low) / k).sqrt();
        if t < middle + half {
            return k * (t - middle) * (t - middle) + low;
        }
    }
    1.0
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Key {
    /// Milliseconds after its screen came.
    pub at: u32,
    /// An opacity goes to 1, a position is how far from its place in pixels, a rotation is in degrees.
    pub v: Value,
    pub pace: Pace,
}
/// What one property is over time. Its keys are in order, one at a moment, and there is one at least.
#[derive(Clone, PartialEq, Debug)]
pub struct Track {
    pub what: What,
    pub keys: Vec<Key>,
    pub turns: Turns,
}
/// How many times a track plays.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Turns {
    /// Whole, or without an end.
    pub count: f32,
    /// One turn out of two goes back.
    pub back: bool,
}
impl Turns {
    pub const ONCE: Turns = Turns { count: 1.0, back: false };
    pub fn is_endless(self) -> bool {
        self.count.is_infinite()
    }
    fn css(self) -> String {
        let count = match self.count {
            1.0 => String::new(),
            n if n.is_infinite() => " infinite".into(),
            n => format!(" {}", show(n, 0)),
        };
        count + if self.back { " alternate" } else { "" }
    }
}
/// The last moment of a timeline.
pub const LAST: u32 = 60_000;
/// The largest number a file can ask for: nothing further shows.
const MOST: f32 = 1e6;

impl Track {
    /// With its keys in order, the last given of those at one moment. `None` without any.
    pub fn new(what: What, mut keys: Vec<Key>) -> Option<Track> {
        keys.reverse();
        keys.sort_by_key(|k| k.at);
        keys.dedup_by_key(|k| k.at);
        (!keys.is_empty()).then_some(Track { what, keys, turns: Turns::ONCE })
    }
    pub fn turning(self, turns: Turns) -> Track {
        Track { turns, ..self }
    }
    pub(crate) fn first(&self) -> u32 {
        self.keys.first().map_or(0, |k| k.at)
    }
    /// The end of its first turn.
    pub(crate) fn last(&self) -> u32 {
        self.keys.last().map_or(0, |k| k.at)
    }
    /// How long it plays; a key by itself still needs a moment.
    fn long(&self) -> u32 {
        (self.last() - self.first()).max(1)
    }
    /// When it has nothing more to show.
    fn ends(&self) -> f32 {
        self.first() as f32 + self.long() as f32 * self.turns.count
    }
    /// The moment of its first turn that shows the same.
    fn folded(&self, ms: f32) -> f32 {
        let (from, long) = (self.first() as f32, self.long() as f32);
        if self.turns == Turns::ONCE || ms < from + long && self.turns.count > 0.0 {
            return ms;
        }
        let turn = ((ms - from) / long).floor();
        let (turn, part) = if turn >= self.turns.count { (self.turns.count - 1.0, 1.0) } else { (turn, (ms - from) / long - turn) };
        from + long * if self.turns.back && turn % 2.0 == 1.0 { 1.0 - part } else { part }
    }
    pub fn value(&self, ms: f32) -> Value {
        let ms = self.folded(ms);
        let next = self.keys.iter().position(|k| k.at as f32 > ms);
        let from = match next {
            Some(0) => return self.keys[0].v,
            Some(i) => &self.keys[i - 1],
            None => return self.keys.last().map_or(self.what.rest(), |k| k.v),
        };
        let to = &self.keys[next.unwrap_or(0)];
        let t = from.pace.at((ms - from.at as f32) / (to.at - from.at) as f32);
        std::array::from_fn(|i| from.v[i] + (to.v[i] - from.v[i]) * t)
    }

    fn name(&self) -> String {
        let mut out = format!("{NAME}{}", self.what.word());
        for k in &self.keys {
            let v: Vec<String> = k.v[..self.what.parts()].iter().map(|n| written(*n, 3)).collect();
            out += &format!("-t{}v{}e{}", k.at - self.first(), v.join("w"), k.pace.word())
        }
        out
    }
    fn css(&self) -> String {
        format!("{} {}ms linear {}ms{} both", self.name(), self.long(), self.first(), self.turns.css())
    }
    /// The track a name says, from 0.
    fn named(name: &str) -> Option<Track> {
        let mut parts = name.strip_prefix(NAME)?.split('-');
        let what = What::of(parts.next()?)?;
        let keys: Option<Vec<Key>> = parts.map(|p| key(what, p)).collect();
        Track::new(what, keys?)
    }
    fn read(css: &str) -> Option<Track> {
        let mut words = value::words(css);
        let mut t = Track::named(words.next()?)?;
        let long: u32 = words.next()?.strip_suffix("ms")?.parse().ok()?;
        if words.next()? != "linear" {
            return None;
        }
        let (mut wait, mut turns, mut both) = (0, Turns::ONCE, false);
        for w in words {
            match w {
                "both" => both = true,
                "infinite" => turns.count = f32::INFINITY,
                "alternate" => turns.back = true,
                w => match w.strip_suffix("ms") {
                    Some(n) => wait = n.parse::<u32>().ok()?,
                    None => turns.count = w.parse::<u16>().ok()?.max(1).into(),
                },
            }
        }
        if !both {
            return None;
        }
        // A duration changed by hand stretches the keys, as it does in a browser.
        let k = if t.keys.len() > 1 { f64::from(long) / f64::from(t.long()) } else { 1.0 };
        t.keys.iter_mut().for_each(|x| x.at = (f64::from(wait) + f64::from(x.at) * k).round() as u32);
        // So short that two keys are at one moment.
        Some(Track::new(t.what, t.keys)?.turning(turns))
    }
    fn keyframes(&self, name: &str) -> String {
        let mut keys = self.keys.clone();
        if let [one] = keys[..] {
            keys.push(Key { at: one.at + 1, ..one })
        }
        let mut out = format!("@keyframes {name}{{");
        for k in &keys {
            let css = self.what.css(k.v);
            let share = 100.0 * (k.at - self.first()) as f32 / self.long() as f32;
            out += &format!("{}%{{{css};animation-timing-function:{}}}", show(share, 3), k.pace.css())
        }
        out + "}"
    }
}
const NAME: &str = "kalka-key-";

/// A number in a name, that has neither signs nor points.
fn written(n: f32, digits: usize) -> String {
    show(n, digits).replace('-', "n").replace('.', "p")
}
fn number(s: &str) -> Option<f32> {
    let (sign, s) = s.strip_prefix('n').map_or((1.0, s), |s| (-1.0, s));
    let plain = s.starts_with(|c: char| c.is_ascii_digit()) && s.chars().all(|c| c.is_ascii_digit() || c == 'p');
    plain.then(|| s.replacen('p', ".", 1).parse::<f32>().ok()).flatten().map(|n| (sign * n).clamp(-MOST, MOST))
}
/// One key of a name: `t600v1p5wn2eo`, with a `w` before each number but the first, and at an even pace without `e`.
fn key(what: What, s: &str) -> Option<Key> {
    let (s, pace) = match s.split_once('e') {
        Some((s, e)) => (s, Pace::read(e)?),
        None => (s, Pace::Even),
    };
    let (at, v) = s.strip_prefix('t')?.split_once('v')?;
    let mut all = [0.0; 4];
    for (i, n) in v.split('w').enumerate() {
        let n = number(n)?;
        if i < what.parts() {
            all[i] = n
        }
    }
    let at = at.bytes().all(|b| b.is_ascii_digit()).then(|| at.parse::<u32>().ok()).flatten()?;
    Some(Key { at, v: all, pace })
}

/// The tracks a value of `animation` plays. `None` when it plays anything else.
pub fn read_css(animation: &str) -> Option<Vec<Track>> {
    if !animation.contains(NAME) {
        return None;
    }
    value::list(animation).map(Track::read).collect()
}
pub fn read(d: &Doc, id: Id) -> Option<Vec<Track>> {
    read_css(d.style(id, "animation"))
}
/// Gives a layer these keys instead of the animation it had, or none.
pub fn write(d: &mut Doc, id: Id, tracks: &[Track]) {
    let own = !d.is_editing();
    if own {
        d.begin("Animate a layer")
    }
    motion::write(d, id, None);
    let css: Vec<String> = tracks.iter().filter(|t| !t.keys.is_empty()).map(Track::css).collect();
    css::give(d, id, &css.join(", "));
    if own {
        d.commit()
    }
}
/// The `@keyframes` of the tracks that some CSS or HTML names, each once and in order of their names.
pub fn keyframes(source: &str) -> String {
    let end = |s: &str| s.find(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_').unwrap_or(s.len());
    let names: std::collections::BTreeSet<&str> = source
        .match_indices(NAME)
        .filter(|(at, _)| !source[..*at].ends_with(|c: char| c.is_alphanumeric() || c == '-' || c == '_'))
        .map(|(at, _)| &source[at..at + end(&source[at..])])
        .collect();
    names.into_iter().filter_map(|n| Track::named(n).map(|t| t.keyframes(n))).collect()
}

/// The tracks that say what a layer is at a moment. Of two for one property, the second wins once it plays.
fn over(all: &[Track], ms: f32) -> impl Iterator<Item = &Track> {
    all.iter().enumerate().filter(move |(i, t)| t.first() as f32 <= ms || !all[..*i].iter().any(|o| o.what == t.what)).map(|t| t.1)
}

/// What moves a layer by itself.
#[derive(Clone, PartialEq, Debug)]
pub enum Moves {
    Preset(Motion),
    Keys(Vec<Track>),
    /// Plain CSS that is more than keys can say: the engine paints it, one moment after the other.
    Own(Vec<css::Played>),
}
impl Moves {
    /// `size` is that of the layer, for what an animation says in parts of it.
    pub fn read(d: &Doc, id: Id, size: Option<(f32, f32)>) -> Option<Moves> {
        read(d, id).map(Moves::Keys).or_else(|| motion::read(d, id).map(Moves::Preset)).or_else(|| css::read(d, id, size)?.tracks.map(Moves::Keys))
    }
    /// The same, with what only the engine can play: for who shows a layer, not for who changes its keys.
    pub fn shown(d: &Doc, id: Id, size: Option<(f32, f32)>) -> Option<Moves> {
        Moves::read(d, id, size).or_else(|| {
            let mut all = css::read(d, id, size)?.played;
            all.retain(|p| p.long > 0.0);
            (!all.is_empty()).then_some(Moves::Own(all))
        })
    }
    pub fn preset(&self) -> Option<Preset> {
        if let Moves::Preset(m) = self { Some(m.preset) } else { None }
    }
    /// When it has nothing more to show; never for one that goes on.
    pub fn ends(&self) -> f32 {
        match self {
            Moves::Preset(m) => m.ends(),
            Moves::Keys(all) => all.iter().map(Track::ends).fold(0.0, f32::max),
            Moves::Own(all) => all.iter().map(css::Played::ends).fold(0.0, f32::max),
        }
    }
    /// The layer, `w` wide, some milliseconds after its screen came.
    pub fn drawn(&self, ms: f32, w: f32) -> Drawn {
        let all = match self {
            Moves::Preset(m) => return m.drawn(m.at(ms), w),
            Moves::Keys(all) => all,
            // All of it is in its pictures.
            Moves::Own(_) => return Drawn::REST,
        };
        let mut out = Drawn::REST;
        for t in over(all, ms) {
            let [x, y, ..] = t.value(ms);
            match t.what {
                What::Opacity => out.opacity = x.clamp(0.0, 1.0),
                What::Position => (out.x, out.y) = (x, y),
                What::Scale => out.scale = x,
                What::Rotation => out.turn = x,
                What::Blur => out.blur = x.max(0.0),
                _ => {}
            }
        }
        out
    }
    /// How the layer is painted then, as CSS that wins over its own. Nothing for one whose picture only goes somewhere;
    /// its blur is in it otherwise.
    pub fn painted(&self, ms: f32) -> String {
        let all = match self {
            Moves::Keys(all) => all,
            Moves::Own(all) => return css::Played::held(all, ms),
            Moves::Preset(_) => return String::new(),
        };
        let css = over(all, ms).filter(|t| t.what.paints() || t.what == What::Blur).map(|t| t.what.css(t.value(ms)));
        css.flat_map(|c| c.split(';').map(|d| format!(";{d}!important")).collect::<Vec<_>>()).collect()
    }
    /// From when to when that changes, for a layer that has to be painted again on its way.
    pub fn repaints(&self) -> Option<(f32, f32)> {
        let all = match self {
            Moves::Keys(all) => all,
            Moves::Own(all) => {
                // Over and over, one time there and back says all of it.
                let from = all.iter().map(|p| p.wait.max(0.0)).fold(f32::MAX, f32::min);
                return Some((from, all.iter().map(css::Played::through).fold(from, f32::max)));
            }
            Moves::Preset(_) => return None,
        };
        if !all.iter().any(|t| t.what.paints()) {
            return None;
        }
        let all = || all.iter().filter(|t| t.what.paints() || t.what == What::Blur);
        Some((all().map(Track::first).min()? as f32, all().map(Track::last).max()? as f32))
    }
    /// The outline of what is painted changes, not only its colors.
    pub fn reshapes(&self) -> bool {
        match self {
            Moves::Keys(all) => all.iter().any(|t| matches!(t.what, What::Tilt | What::Size | What::Spacing | What::Draw)),
            Moves::Own(_) => true,
            Moves::Preset(_) => false,
        }
    }
    /// The moments of the keys that say how it is painted.
    pub fn repainted_at(&self) -> impl Iterator<Item = f32> {
        let all = if let Moves::Keys(all) = self { &all[..] } else { &[] };
        all.iter().filter(|t| t.what.paints()).flat_map(|t| &t.keys).map(|k| k.at as f32)
    }
    /// The moment in what `repaints` tells that is painted as this one.
    pub fn folded(&self, ms: f32) -> f32 {
        let all = match self {
            Moves::Keys(all) => all,
            Moves::Own(all) => return all.iter().filter(|p| p.turns.is_endless()).max_by(|a, b| a.long.total_cmp(&b.long)).map_or(ms, |p| p.folded(ms)),
            Moves::Preset(_) => return ms,
        };
        // Where turns of several lengths meet, the longest is right and the others are nearly.
        let longest = all.iter().filter(|t| t.what.paints() && t.turns != Turns::ONCE).max_by_key(|t| t.long());
        longest.map_or(ms, |t| t.folded(ms))
    }
    /// How far past its own rectangle, `w` by `h`, that has it go.
    pub fn spill(&self, ms: f32, w: f32, h: f32) -> f32 {
        let Moves::Keys(all) = self else { return 0.0 };
        let of = |t: &Track| {
            let v = t.value(ms);
            match t.what {
                What::Shadow => 1.6 * v[0].max(0.0),
                What::Size => (v[0] - w).max(v[1] - h).max(0.0),
                // What comes nearer is larger.
                What::Tilt => w.max(h) * 0.5 * (v[0].abs().max(v[1].abs()) / 45.0).min(2.0),
                What::Spacing => w * v[0].abs() * 0.1,
                _ => 0.0,
            }
        };
        all.iter().map(of).fold(0.0, f32::max)
    }
    /// Moments close enough to each other to know where it goes and how it looks.
    pub fn moments(&self) -> Vec<f32> {
        const STEPS: u32 = 16;
        let between = |a: f32, b: f32| (0..=STEPS).map(move |i| a + (b - a) * i as f32 / STEPS as f32);
        match self {
            Moves::Preset(m) if m.preset.rests() => between(m.delay, m.ends()).collect(),
            Moves::Preset(_) | Moves::Own(_) => vec![0.0],
            Moves::Keys(all) => {
                let mut out: Vec<f32> = all.iter().flat_map(|t| t.keys.windows(2)).flat_map(|k| between(k[0].at as f32, k[1].at as f32)).collect();
                out.extend(all.iter().flat_map(|t| &t.keys).map(|k| k.at as f32));
                out.sort_by(f32::total_cmp);
                out.dedup();
                out
            }
        }
    }
}

/// The keys that move a layer as a preset does, to change them one by one. `None` for one that keys cannot
/// say: it goes on, follows the scroll or moves the layers inside.
pub fn of_preset(m: &Motion) -> Option<Vec<Track>> {
    if !m.preset.rests() || m.preset == Preset::Cascade {
        return None;
    }
    let pace = if m.bounce > 0.0 { Pace::Spring(m.bounce) } else if m.smooth > 0.0 { Pace::Out } else { Pace::Even };
    let from = m.drawn(0.0, 0.0);
    let starts = [(What::Opacity, one(0.0)), (What::Position, two(from.x, from.y)), (What::Scale, one(from.scale)), (What::Rotation, one(from.turn)), (What::Blur, one(from.blur))];
    let (a, b) = (m.delay.max(0.0).round() as u32, m.ends().max(0.0).round() as u32);
    starts.into_iter().filter(|(w, v)| *v != w.rest()).map(|(what, v)| Track::new(what, vec![Key { at: a, v, pace }, Key { at: b, v: what.rest(), pace }])).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guess::tests::{at, site};

    fn k(at: u32, v: Value, pace: Pace) -> Key {
        Key { at, v, pace }
    }
    fn fade() -> Track {
        Track { what: What::Opacity, keys: vec![k(200, [0.0; 4], Pace::Out), k(800, one(0.25), Pace::Even), k(1200, one(1.0), Pace::Even)], turns: Turns::ONCE }
    }
    fn slide() -> Track {
        Track { what: What::Position, keys: vec![k(0, two(-40.5, 12.0), Pace::Spring(BOUNCE)), k(500, [0.0; 4], Pace::Hold)], turns: Turns::ONCE }
    }

    #[test]
    fn keys_read_back_as_they_were() {
        let mut d = site();
        let id = at(&d, "t");
        motion::write(&mut d, id, Some(Motion { bounce: 0.4, ..Motion::new(Preset::Slide) }));
        write(&mut d, id, &[fade(), slide()]);
        assert_eq!(d.style(id, "animation"), "kalka-key-opacity-t0v0eo-t600v0p25el-t1000v1el 1000ms linear 200ms both, kalka-key-position-t0vn40p5w12es-t500v0w0eh 500ms linear 0ms both");
        assert_eq!(read(&d, id), Some(vec![fade(), slide()]));
        // Nothing of the preset is left, and what plays is not taken for something written by hand.
        assert_eq!((d.style(id, "--kalka-bounce"), motion::read(&d, id)), ("", None));
        assert_eq!(Moves::read(&d, id, None).unwrap().ends(), 1200.0);
        // One step takes it back.
        d.undo();
        assert_eq!(motion::read(&d, id).unwrap().preset, Preset::Slide);
        d.redo();
        motion::write(&mut d, id, Some(Motion::new(Preset::Zoom)));
        assert_eq!(read(&d, id), None);
        write(&mut d, id, &[]);
        assert_eq!(d.style(id, "animation"), "")
    }

    #[test]
    fn what_a_stranger_wrote_is_read_or_left_alone() {
        let one = |s: &str| read_css(s).map(|t| t[0].keys.iter().map(|k| k.at).collect::<Vec<_>>());
        // A longer duration stretches the keys; no delay is none; no pace is an even one.
        assert_eq!(one("kalka-key-opacity-t0v0eo-t600v1el 1200ms linear 100ms both"), Some(vec![100, 1300]));
        assert_eq!(one("kalka-key-blur-t0v4 1ms linear both"), Some(vec![0]));
        for wrong in [
            "kalka-fade 1s linear both",
            "kalka-key-opacity 1ms linear both",
            "kalka-key-colour-t0v1 1ms linear both",
            "kalka-key-opacity-t0v 1ms linear both",
            "kalka-key-opacity-t0vNaN 1ms linear both",
            "kalka-key-opacity-t0v1ex 1ms linear both",
            "kalka-key-opacity-t99999999999v1 1ms linear both",
            "kalka-key-opacity-t0v1 1s linear both",
            "kalka-key-opacity-t0v1 1ms ease both",
            "kalka-key-opacity-t0v1 1ms linear 0ms both, spin 1s",
        ] {
            assert_eq!(read_css(wrong), None, "{wrong}")
        }
        let far = read_css("kalka-key-scale-t0v99999999999999999999999999999999999999999999 4000000000ms linear 4000000000ms both").unwrap();
        assert_eq!(far[0].keys[0].v[0], MOST);
        assert!(read_css("kalka-key-scale-t0v1-t1v2 4294967295ms linear 4294967295ms both").is_some())
    }

    #[test]
    fn a_value_goes_from_key_to_key() {
        let f = fade();
        assert_eq!((f.value(0.0)[0], f.value(5000.0)[0]), (0.0, 1.0));
        assert!((f.value(1000.0)[0] - 0.625).abs() < 1e-4 && f.value(500.0)[0] > 0.2);
        assert_eq!(slide().value(600.0), [0.0; 4]);
        let hold = Track { what: What::Scale, keys: vec![k(0, one(1.0), Pace::Hold), k(100, one(2.0), Pace::Even)], turns: Turns::ONCE };
        assert_eq!((hold.value(99.0)[0], hold.value(100.0)[0]), (1.0, 2.0));
        let same = Track::new(What::Scale, vec![k(500, one(1.0), Pace::Even), k(0, [0.0; 4], Pace::Even), k(500, one(2.0), Pace::Even)]).unwrap();
        assert_eq!(same.keys.iter().map(|k| (k.at, k.v[0])).collect::<Vec<_>>(), [(0, 0.0), (500, 2.0)])
    }

    #[test]
    fn a_page_gets_the_steps_its_names_say() {
        let css = keyframes(&format!("<p style=\"animation:{}\"><p class=\"animate-[{}]\"> xkalka-key-blur-t0v1", fade().css(), fade().css()));
        assert!(css.starts_with("@keyframes kalka-key-opacity-t0v0eo-t600v0p25el-t1000v1el{0%{opacity:0;animation-timing-function:cubic-bezier(0.16, 1, 0.3, 1)}60%{opacity:0.25;"), "{css}");
        assert_eq!(css.matches("@keyframes").count(), 1);
        let css = keyframes(&slide().css());
        assert!(css.contains("0%{translate:-40.5px 12px;animation-timing-function:linear(0, ") && css.ends_with("100%{translate:0px 0px;animation-timing-function:step-end}}"), "{css}")
    }

    #[test]
    fn what_is_painted_and_paces_made_by_hand_are_kept_in_names_too() {
        let all = [
            Track { what: What::Fill, keys: vec![k(0, [255.0, 128.0, 0.0, 0.5], Pace::Curve([0.2, -0.4, 0.6, 1.5])), k(400, [0.0, 0.0, 255.0, 1.0], Pace::Steps(3))], turns: Turns::ONCE },
            Track { what: What::Tilt, keys: vec![k(100, two(-12.5, 30.0), Pace::Spring(0.8)), k(500, two(0.0, 0.0), Pace::Bounces)], turns: Turns::ONCE },
            Track { what: What::Draw, keys: vec![k(0, two(0.0, 240.0), Pace::Both), k(1000, two(1.0, 240.0), Pace::Even)], turns: Turns::ONCE },
        ];
        let css: Vec<String> = all.iter().map(Track::css).collect();
        assert!(css[0].starts_with("kalka-key-fill-t0v255w128w0w0p5ec0p2wn0p4w0p6w1p5-t400v0w0w255w1ek3 ") && css[1].contains("es0p8-t400v0w0er"), "{css:?}");
        assert_eq!(read_css(&css.join(", ")).as_deref(), Some(&all[..]));
        let m = Moves::Keys(all.to_vec());
        assert_eq!(m.repaints(), Some((0.0, 1000.0)));
        assert_eq!(m.painted(1000.0), ";background-color:rgba(0, 0, 255, 1)!important;transform:perspective(800px) rotateX(0deg) rotateY(0deg)!important;stroke-dasharray:240px 240px!important;stroke-dashoffset:0px!important");
        let page = keyframes(&css.join(", "));
        assert!(page.contains("cubic-bezier(0.2, -0.4, 0.6, 1.5)") && page.contains("steps(3)") && page.contains("stroke-dashoffset:240px"), "{page}");
        for wrong in ["ec1w2w3", "ecw", "ek", "esx", "eo1", "ez"] {
            assert_eq!(read_css(&format!("kalka-key-blur-t0v1{wrong} 1ms linear both")), None, "{wrong}")
        }
        // Every pace starts and ends where it should, and a ball never goes past the ground.
        for p in Pace::ALL {
            assert_eq!((p.at(0.0), p.at(1.0)), (0.0, 1.0), "{p:?}");
            assert_eq!(Pace::read(&p.word()), Some(p))
        }
        let ball: Vec<f32> = (0..=200).map(|i| Pace::Bounces.at(i as f32 / 200.0)).collect();
        assert!(ball.iter().all(|x| (0.0..=1.001).contains(x)) && ball.windows(2).all(|w| (w[1] - w[0]).abs() < 0.04), "{ball:?}")
    }

    #[test]
    fn a_preset_becomes_the_keys_that_move_the_same() {
        let m = Motion { delay: 300.0, way: crate::Way::Left, ..Motion::new(Preset::Slide) };
        let all = of_preset(&m).unwrap();
        assert_eq!(all.iter().map(|t| t.what).collect::<Vec<_>>(), [What::Opacity, What::Position]);
        assert_eq!(all[1].keys.iter().map(|k| (k.at, k.v)).collect::<Vec<_>>(), [(300, one(24.0)), (900, one(0.0))]);
        for p in Preset::ALL {
            let keys = of_preset(&Motion::new(*p)).map(Moves::Keys);
            assert_eq!(keys.is_some(), p.rests() && *p != Preset::Cascade);
            if let Some(k) = keys {
                assert_eq!(k.drawn(0.0, 100.0), Moves::Preset(Motion::new(*p)).drawn(0.0, 100.0));
                assert_eq!(k.drawn(9999.0, 100.0), Drawn::REST)
            }
        }
    }
}
