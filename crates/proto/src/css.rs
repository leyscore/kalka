// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Animations written in plain CSS, by an agent or by the page that was imported: `@keyframes` and `animation`
//! become the keys of the timeline. The file stays as it was written until someone changes them there.
//!
//! What keys cannot say is not lost: it keeps its CSS, that the timeline only moves and stretches.
use crate::keys::{Key, LAST, Pace, Track, Turns, Value, What, one, two};
use crate::motion;
use kalka_element::moving;
use kalka_doc::{Doc, Id, Kind, decls};
use kalka_style::Rgba;
use kalka_style::value::{self, show};
use std::borrow::Cow;

/// One item of `animation`.
#[derive(Clone, PartialEq, Debug)]
pub struct Played {
    pub name: String,
    /// In milliseconds, one turn.
    pub long: f32,
    pub wait: f32,
    pub turns: Turns,
    ease: String,
    /// It starts from its end.
    from_end: bool,
    /// What it is before and after, when it says so.
    before: bool,
    after: bool,
    /// Kept as written: `paused`.
    more: String,
}
impl Played {
    fn read(css: &str) -> Played {
        let mut p = Played { name: String::new(), long: 0.0, wait: 0.0, turns: Turns::ONCE, ease: "ease".into(), from_end: false, before: false, after: false, more: String::new() };
        let mut timed = false;
        for w in value::words(css) {
            if let Some(t) = time(w) {
                *(if timed { &mut p.wait } else { &mut p.long }) = t;
                timed = true
            } else if is_ease(w) {
                p.ease = w.into()
            } else if !p.direct(w) && !p.fill(w) && !p.count(w) {
                match w {
                    "paused" => p.more = w.into(),
                    "running" | "none" => {}
                    _ => p.name = w.trim_matches(['"', '\'']).into(),
                }
            }
        }
        p
    }
    fn direct(&mut self, w: &str) -> bool {
        (self.from_end, self.turns.back) = match w {
            "normal" => (false, false),
            "reverse" => (true, false),
            "alternate" => (false, true),
            "alternate-reverse" => (true, true),
            _ => return false,
        };
        true
    }
    fn fill(&mut self, w: &str) -> bool {
        (self.before, self.after) = match w {
            "both" => (true, true),
            "backwards" => (true, false),
            "forwards" => (false, true),
            _ => return false,
        };
        true
    }
    fn count(&mut self, w: &str) -> bool {
        self.turns.count = match value::number(w) {
            _ if w == "infinite" => f32::INFINITY,
            Some((n, "")) if n >= 0.0 => n,
            _ => return false,
        };
        true
    }
    fn css(&self) -> String {
        let mut out = format!("{} {}ms {} {}ms", self.name, show(self.long, 0), self.ease, show(self.wait, 0));
        if self.turns.is_endless() {
            out += " infinite"
        } else if self.turns.count != 1.0 {
            out += &format!(" {}", show(self.turns.count, 2))
        }
        out += match (self.from_end, self.turns.back) {
            (false, false) => "",
            (true, false) => " reverse",
            (false, true) => " alternate",
            (true, true) => " alternate-reverse",
        };
        out += match (self.before, self.after) {
            (false, false) => "",
            (true, false) => " backwards",
            (false, true) => " forwards",
            (true, true) => " both",
        };
        if !self.more.is_empty() {
            out += " ";
            out += &self.more
        }
        out
    }
}

fn time(w: &str) -> Option<f32> {
    match value::number(w)? {
        (n, "ms") => Some(n),
        (n, "s") => Some(n * 1000.0),
        _ => None,
    }
}
fn is_ease(w: &str) -> bool {
    matches!(w, "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out" | "step-start" | "step-end") || value::call(w).is_some_and(|c| matches!(c.0, "cubic-bezier" | "steps" | "linear"))
}

/// The properties `animation` says all at once, but for its name.
const LONG: [&str; 9] = ["animation-name", "animation-duration", "animation-delay", "animation-timing-function", "animation-iteration-count", "animation-direction", "animation-fill-mode", "animation-play-state", "animation-timeline"];

/// The animations of a layer: what it says itself, or its classes.
fn played(d: &Doc, id: Id) -> Vec<Played> {
    // Said by the layer or by a class, and not undone by an `animation` that comes later.
    let long = |name: &str| -> Option<String> { moving(d, id, &["animation", name]).filter(|f| f.0 == name).map(|f| d.solve(id, &f.1).into_owned()) };
    let all = moving(d, id, &["animation"]).map(|f| d.solve(id, &f.1).into_owned());
    let mut out: Vec<Played> = all.as_deref().into_iter().flat_map(value::list).map(Played::read).collect();
    if let Some(names) = long(LONG[0]) {
        let old = std::mem::take(&mut out);
        out = value::list(&names).enumerate().map(|(i, n)| Played { name: n.trim_matches(['"', '\'']).into(), ..old.get(i % old.len().max(1)).cloned().unwrap_or_else(|| Played::read("")) }).collect()
    }
    if out.is_empty() {
        return out;
    }
    for name in &LONG[1..] {
        let Some(all) = long(name) else { continue };
        let all: Vec<&str> = value::list(&all).collect();
        for (i, p) in out.iter_mut().enumerate() {
            let Some(v) = (!all.is_empty()).then(|| all[i % all.len()]) else { continue };
            match *name {
                "animation-duration" => p.long = time(v).unwrap_or(0.0),
                "animation-delay" => p.wait = time(v).unwrap_or(0.0),
                "animation-timing-function" => p.ease = v.into(),
                "animation-iteration-count" => _ = p.count(v),
                "animation-direction" => _ = p.direct(v),
                "animation-fill-mode" => _ = p.fill(v),
                _ if !matches!(v, "auto" | "running") => p.more = v.into(),
                _ => {}
            }
        }
    }
    out.retain(|p| !matches!(p.name.as_str(), "" | "none"));
    out
}

impl Played {
    /// When it has nothing more to show; never for one that goes on.
    pub fn ends(&self) -> f32 {
        (self.wait + self.long * self.turns.count).max(0.0)
    }
    /// When all it shows has been seen once.
    pub(crate) fn through(&self) -> f32 {
        if self.turns.is_endless() { (self.wait + self.round()).max(0.0) } else { self.ends() }
    }
    /// How long it is before it says the same again.
    fn round(&self) -> f32 {
        self.long * if self.turns.back { 2.0 } else { 1.0 }
    }
    /// The moment of its first time through that is as this one.
    pub(crate) fn folded(&self, ms: f32) -> f32 {
        if ms <= self.wait { ms } else { self.wait + (ms - self.wait) % self.round().max(1.0) }
    }
    /// What holds a layer as these have it at a moment: an animation that is paused is shown where its delay puts it.
    pub(crate) fn held(all: &[Played], ms: f32) -> String {
        let delays: Vec<String> = all.iter().map(|p| format!("{}ms", show(p.wait - ms, 2))).collect();
        format!(";animation-play-state:paused!important;animation-delay:{}!important", delays.join(","))
    }
    /// The same from another moment, for another time.
    pub fn at(&self, wait: f32, long: f32) -> Played {
        Played { wait: wait.round(), long: long.round().max(1.0), ..self.clone() }
    }
}

/// Whether anything moves a layer: quick, for those that nothing does.
pub fn is_there(d: &Doc, id: Id) -> bool {
    moving(d, id, &["animation", "animation-name"]).is_some_and(|f| !matches!(f.1.trim(), "" | "none"))
}
/// Gives a layer this `animation`, and nothing else that says how it plays. A class that has one is told no.
pub(crate) fn give(d: &mut Doc, id: Id, css: &str) {
    clear(d, id);
    d.set_style(id, "animation", css);
    if css.is_empty() && is_there(d, id) {
        d.set_style(id, "animation", "none")
    }
}
/// Takes away what a layer says of its animation by the longer names, which would go on saying it of another one.
pub(crate) fn clear(d: &mut Doc, id: Id) {
    let clear: Vec<(&str, String)> = LONG.iter().filter(|n| !d.style(id, n).is_empty()).map(|n| (*n, String::new())).collect();
    d.set_styles(id, &clear)
}
/// Writes animations read from a layer, played at other times.
pub fn write(d: &mut Doc, id: Id, all: &[Played]) {
    let own = !d.is_editing();
    if own {
        d.begin("Animate a layer")
    }
    let css: Vec<String> = all.iter().map(Played::css).collect();
    give(d, id, &css.join(", "));
    if own {
        d.commit()
    }
}

/// How a layer goes from one look to another, as its `transition` says: that of the longest, for all it changes.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Turning {
    pub ms: f32,
    pub pace: Pace,
}
impl Turning {
    /// The pace of ours that feels the same: the words of CSS are curves too.
    pub fn kind(&self) -> Pace {
        [("ease", Pace::Both), ("ease-in", Pace::In), ("ease-out", Pace::Out), ("ease-in-out", Pace::Both)].into_iter().find(|w| pace(w.0) == Some(self.pace)).map_or(self.pace, |w| w.1)
    }
}
/// A property of a transition, `""` when nothing says it.
fn way(d: &Doc, id: Id, name: &str) -> String {
    moving(d, id, &[name]).map_or(String::new(), |f| d.solve(id, &f.1).into_owned())
}
/// Nothing for a layer that changes at once.
pub fn turning(d: &Doc, id: Id) -> Option<Turning> {
    let said = way(d, id, "transition");
    let mut all: Vec<(f32, Pace)> = value::list(&said).filter(|t| *t != "none").map(|t| {
        let ms = value::words(t).find_map(time).unwrap_or(0.0);
        (ms, value::words(t).find_map(pace).unwrap_or(EASE))
    }).collect();
    let (long, paces) = (way(d, id, "transition-duration"), way(d, id, "transition-timing-function"));
    if let Some(ms) = value::list(&long).filter_map(time).reduce(f32::max) {
        let first = value::list(&paces).next().and_then(pace).or(all.first().map(|a| a.1)).unwrap_or(EASE);
        all = vec![(ms, first)]
    }
    all.into_iter().filter(|a| a.0 > 0.0).max_by(|a, b| a.0.total_cmp(&b.0)).map(|(ms, pace)| Turning { ms, pace })
}
/// Gives it another time and pace; what it was said of stays, or it is all that changes.
pub fn set_turning(d: &mut Doc, id: Id, to: Option<Turning>) {
    let names: Vec<String> = {
        let (said, own) = (way(d, id, "transition"), way(d, id, "transition-property"));
        let of = |t: &str| value::words(t).find(|w| time(w).is_none() && pace(w).is_none() && *w != "none").unwrap_or("all").to_string();
        if own.is_empty() { value::list(&said).map(of).collect() } else { value::list(&own).map(str::to_string).collect() }
    };
    for n in ["transition-property", "transition-duration", "transition-delay", "transition-timing-function"] {
        if !d.style(id, n).is_empty() {
            d.set_style(id, n, "")
        }
    }
    d.set_style(id, "transition", "");
    let Some(t) = to else {
        // A class may say one.
        if turning(d, id).is_some() {
            d.set_style(id, "transition", "none")
        }
        return;
    };
    let one = |n: &str| format!("{n} {}ms {}", show(t.ms.max(1.0), 0), t.pace.css());
    let css = if names.is_empty() { one("all") } else { names.iter().map(|n| one(n)).collect::<Vec<_>>().join(", ") };
    d.set_style(id, "transition", &css)
}

/// What a layer plays that is written in plain CSS.
#[derive(Clone, PartialEq, Debug)]
pub struct Own {
    pub played: Vec<Played>,
    /// Its keys; `None` when some of it is more than keys can say.
    pub tracks: Option<Vec<Track>>,
}
impl Own {
    /// Two animations share a property, each in its time. They play, but have no line of keys to be on.
    pub fn is_mixed(&self) -> bool {
        self.tracks.iter().flatten().enumerate().any(|(i, t)| self.tracks.iter().flatten().take(i).any(|o| o.what == t.what))
    }
}
/// `size` is that of the layer, for what is said in parts of it. Nothing for a layer that plays none, or one of ours.
pub fn read(d: &Doc, id: Id, size: Option<(f32, f32)>) -> Option<Own> {
    if !is_there(d, id) || crate::keys::read(d, id).is_some() || motion::read(d, id).is_some() {
        return None;
    }
    let played = played(d, id);
    if played.is_empty() {
        return None;
    }
    let layer = Layer { d, id, size };
    let tracks: Option<Vec<Vec<Track>>> = played.iter().map(|p| layer.tracks(p)).collect();
    Some(Own { played, tracks: tracks.map(|t| t.concat()).filter(|t| !t.is_empty()) })
}

/// Whether a layer plays plain CSS that is read as keys.
pub fn is_keyed(d: &Doc, id: Id) -> bool {
    // Any size: only whether it can be read is asked.
    read(d, id, Some((1.0, 1.0))).is_some_and(|o| o.tracks.is_some())
}

/// The inside of the last `@keyframes` of a name that a layer can see.
fn frames<'a>(d: &'a Doc, id: Id, name: &str) -> Option<&'a str> {
    let styles = d.up(id).flat_map(|i| d.children(i)).filter(|i| d.node(*i).kind() == Kind::Raw).map(|i| d.node(i).text()).filter(|t| t.starts_with("<style"));
    styles.chain(d.shown_sheets().iter().map(|s| &*s.css)).find_map(|css| named(css, name))
}
fn named<'a>(css: &'a str, name: &str) -> Option<&'a str> {
    let found = css.rmatch_indices("keyframes").find_map(|(at, word)| {
        let (head, body) = css[at + word.len()..].split_once('{')?;
        (head.trim().trim_matches(['"', '\'']) == name).then_some(body)
    })?;
    Some(&found[..end(found)])
}
/// Where the braces around a text close.
fn end(css: &str) -> usize {
    let mut open = 0;
    let at = css.bytes().position(|c| {
        open += i32::from(c == b'{') - i32::from(c == b'}');
        open < 0
    });
    at.unwrap_or(css.len())
}

/// A moment of `@keyframes`, from 0 to 1, with what it says.
struct Stop<'a> {
    at: f32,
    says: Vec<(&'a str, Cow<'a, str>)>,
}
impl Stop<'_> {
    fn get(&self, names: &[&str]) -> Option<&str> {
        self.says.iter().rfind(|s| names.contains(&s.0)).map(|s| &*s.1)
    }
}

struct Layer<'a> {
    d: &'a Doc,
    id: Id,
    size: Option<(f32, f32)>,
}
impl<'a> Layer<'a> {
    fn stops(&self, css: &'a str) -> Option<Vec<Stop<'a>>> {
        let mut out: Vec<Stop> = vec![];
        let mut rest = css;
        while let Some((heads, more)) = rest.split_once('{') {
            let long = end(more);
            // What a comment says is no property; one between two stops is passed over.
            let heads = heads.rsplit("*/").next().unwrap_or(heads);
            for h in heads.split(',') {
                let at = match h.trim() {
                    "from" => 0.0,
                    "to" => 1.0,
                    h => value::number(h).filter(|n| n.1 == "%" && (0.0..=100.0).contains(&n.0))?.0 / 100.0,
                };
                let says = decls(&more[..long]).map(|(n, v)| (n, self.d.solve(self.id, v)));
                match out.iter_mut().find(|s| s.at == at) {
                    Some(s) => s.says.extend(says),
                    None => out.push(Stop { at, says: says.collect() }),
                }
            }
            rest = more.get(long + 1..).unwrap_or("")
        }
        out.sort_by(|a, b| a.at.total_cmp(&b.at));
        (!out.is_empty()).then_some(out)
    }
    /// What the layer says when nothing plays.
    fn base(&self, names: &[&str]) -> Option<Cow<'a, str>> {
        self.d.last_look(self.id, names).map(|f| self.d.solve(self.id, f.1)).filter(|v| !matches!(v.trim(), "" | "none"))
    }

    fn tracks(&self, p: &Played) -> Option<Vec<Track>> {
        if !p.more.is_empty() || p.long <= 0.0 || p.wait < 0.0 || p.wait + p.long > LAST as f32 || p.turns.count < 1.0 || p.turns.count.is_finite() && p.turns.count.fract() != 0.0 {
            return None;
        }
        let stops = self.stops(frames(self.d, self.id, &p.name)?)?;
        const KNOWN: [&[&str]; 13] = [
            &["opacity"],
            &["transform"],
            &["translate"],
            &["scale"],
            &["rotate"],
            &["filter"],
            &["background-color", "background"],
            &["color"],
            &["width", "height"],
            &["border-radius"],
            &["box-shadow"],
            &["letter-spacing"],
            &["stroke-dashoffset", "stroke-dasharray"],
        ];
        let is_known = |n: &str| n == "animation-timing-function" || n.starts_with("-webkit-") || KNOWN.iter().any(|k| k.contains(&n));
        if stops.iter().flat_map(|s| &s.says).any(|s| !is_known(s.0)) {
            return None;
        }
        let mut out = vec![];
        for names in KNOWN {
            let said: Vec<&Stop> = stops.iter().filter(|s| s.get(names).is_some()).collect();
            if !said.is_empty() {
                self.follow(p, names, &said, &mut out)?
            }
        }
        // Each property once: `scale` and `transform: scale()` would both be it.
        let twice = |i: usize, t: &Track| out[..i].iter().any(|o: &Track| o.what == t.what);
        (!out.is_empty() && !out.iter().enumerate().any(|(i, t)| twice(i, t))).then_some(out)
    }
    /// The tracks of a property, from the stops that say it.
    fn follow(&self, p: &Played, names: &[&str], said: &[&Stop], out: &mut Vec<Track>) -> Option<()> {
        let mut at: Vec<(f32, Vec<(What, Value)>, Pace)> = vec![];
        for s in said {
            let ease = s.get(&["animation-timing-function"]).unwrap_or(&p.ease);
            at.push((s.at, self.values(names, s)?, pace(ease)?))
        }
        let rest = || self.rest(names, said);
        // What the ends do not say is what the layer is.
        if at[0].0 > 0.0 {
            at.insert(0, (0.0, rest()?, pace(&p.ease)?))
        }
        if at.last()?.0 < 1.0 {
            at.push((1.0, rest()?, Pace::Even))
        }
        let mut all: Vec<What> = vec![];
        for w in at.iter().flat_map(|a| &a.1).map(|v| v.0) {
            if !all.contains(&w) {
                all.push(w)
            }
        }
        // Around it, a layer that moves is not itself: what stays turned or placed would be so twice.
        if names == ["transform"]
            && let Some(own) = self.base(names)
        {
            let own = self.moved(&own)?;
            let only = |v: &[(What, Value)]| v.iter().all(|v| v.0 == What::Position);
            if !only(&own) || at.iter().any(|a| !only(&a.1)) {
                return None;
            }
            let [x, y, ..] = own.first()?.1;
            for v in at.iter_mut().flat_map(|a| &mut a.1) {
                v.1 = two(v.1[0] - x, v.1[1] - y)
            }
        }
        for what in all {
            let value = |v: &[(What, Value)]| v.iter().find(|v| v.0 == what).map_or(what.rest(), |v| v.1);
            let mut keys: Vec<Key> = at.iter().map(|(at, v, pace)| Key { at: (p.wait + p.long * at).round() as u32, v: value(v), pace: *pace }).collect();
            if p.from_end {
                let paces: Vec<Pace> = keys.iter().map(|k| k.pace).collect();
                let (from, to) = (keys.first()?.at, keys.last()?.at);
                keys.iter_mut().for_each(|k| k.at = from + to - k.at);
                keys.reverse();
                for (i, k) in keys.iter_mut().enumerate() {
                    k.pace = if i + 1 < paces.len() { paces[paces.len() - 2 - i].back()? } else { Pace::Even }
                }
            }
            // A turn stays what it was at its end; one that says nothing of it goes back at once.
            if p.turns == Turns::ONCE && !(p.before && p.after) {
                let still = rest().map(|r| value(&r));
                let (first, last) = (*keys.first()?, *keys.last()?);
                if let Some(v) = still.filter(|v| !p.after && *v != last.v) {
                    keys.push(Key { at: last.at + 1, v, pace: Pace::Even })
                }
                if let Some(v) = still.filter(|v| !p.before && first.at > 0 && *v != first.v) {
                    keys.insert(0, Key { at: first.at - 1, v, pace: Pace::Hold })
                }
            }
            out.push(Track::new(what, keys)?.turning(p.turns))
        }
        Some(())
    }

    /// What a stop says of a property.
    fn values(&self, names: &[&str], s: &Stop) -> Option<Vec<(What, Value)>> {
        let v = s.get(names)?.trim();
        let v = v.strip_suffix("!important").unwrap_or(v).trim();
        match names[0] {
            // Each side has its own word, and the layer the one that is not said.
            "width" => {
                let side = |n: &str| s.get(&[n]).map_or_else(|| self.side(n), value::px);
                Some(vec![(What::Size, two(side("width")?, side("height")?))])
            }
            "stroke-dashoffset" => {
                // A line that is drawn: its dash as long as itself, let in little by little.
                let long = self.dash(s)?;
                let left = s.get(&["stroke-dashoffset"]).map_or(Some(0.0), value::px)?;
                (0.0..=long).contains(&left).then(|| vec![(What::Draw, two(1.0 - left / long, long))])
            }
            name => self.value(name, v),
        }
    }
    fn dash(&self, s: &Stop) -> Option<f32> {
        let own = s.get(&["stroke-dasharray"]).map(str::to_owned).or_else(|| self.base(&["stroke-dasharray"]).map(Cow::into_owned));
        let own = own.or_else(|| Some(self.d.attr(self.id, kalka_doc::Name::of("stroke-dasharray")).to_owned()))?;
        value::px(own.split([' ', ',']).next()?).filter(|n| *n > 0.0)
    }
    fn side(&self, name: &str) -> Option<f32> {
        let said = self.base(&[name]).and_then(|v| value::px(&v));
        said.or_else(|| self.size.map(|s| if name == "width" { s.0 } else { s.1 }))
    }
    fn value(&self, name: &str, v: &str) -> Option<Vec<(What, Value)>> {
        let color = |v: &str| Rgba::parse(v).map(|c| [c.r * 255.0, c.g * 255.0, c.b * 255.0, c.a]);
        let none = v == "none";
        Some(match name {
            "opacity" => vec![(What::Opacity, one(value::share(v)?))],
            "transform" => self.moved(v)?,
            "translate" => {
                let mut w = value::words(v).filter(|_| !none);
                vec![(What::Position, two(w.next().map_or(Some(0.0), |x| self.length(x, false))?, w.next().map_or(Some(0.0), |y| self.length(y, true))?))]
            }
            "scale" => {
                let all: Vec<f32> = value::words(v).filter(|_| !none).map(value::share).collect::<Option<_>>()?;
                vec![(What::Scale, one(same(&all, 1.0)?))]
            }
            "rotate" => vec![(What::Rotation, one(if none { 0.0 } else { turn(v)? }))],
            "filter" => match (none, value::calls(v).collect::<Vec<_>>()[..].split_first()) {
                (true, _) => vec![(What::Blur, one(0.0))],
                (_, Some((("blur", n), []))) => vec![(What::Blur, one(if n.trim().is_empty() { 0.0 } else { value::px(n)? }))],
                _ => return None,
            },
            "background-color" => vec![(What::Fill, color(v)?)],
            "color" => vec![(What::Ink, color(v)?)],
            "border-radius" => vec![(What::Radius, one(self.radius(v)?))],
            "letter-spacing" => vec![(What::Spacing, one(if v == "normal" { 0.0 } else { value::px(v)? }))],
            // Only a shadow as ours are has one number.
            "box-shadow" => {
                let deep = if none { 0.0 } else { value::words(v).nth(2).and_then(value::px)? };
                let ours = What::Shadow.css(one(deep));
                let tidy = |s: &str| s.replace(", ", ",");
                if !none && !ours.strip_prefix("box-shadow:").is_some_and(|o| tidy(o) == tidy(v)) {
                    return None;
                }
                vec![(What::Shadow, one(deep))]
            }
            _ => return None,
        })
    }
    fn radius(&self, v: &str) -> Option<f32> {
        match value::number(v)? {
            (n, "%") => self.size.map(|s| n / 100.0 * s.0.min(s.1)),
            (n, "px" | "") => Some(n),
            _ => None,
        }
    }
    /// What the layer is for the same properties, when nothing plays.
    fn rest(&self, names: &[&str], said: &[&Stop]) -> Option<Vec<(What, Value)>> {
        match names[0] {
            "width" => Some(vec![(What::Size, two(self.side("width")?, self.side("height")?))]),
            "stroke-dashoffset" => {
                let long = self.dash(said.first()?)?;
                let left = self.base(&["stroke-dashoffset"]).map_or(Some(0.0), |v| value::px(&v))?;
                Some(vec![(What::Draw, two((1.0 - left / long).clamp(0.0, 1.0), long))])
            }
            name => match self.base(names) {
                Some(v) => self.value(name, &v),
                // Still, a layer is nowhere else, as large as it is and not painted.
                None => Some(match name {
                    "opacity" => vec![(What::Opacity, one(1.0))],
                    "translate" => vec![(What::Position, one(0.0))],
                    "scale" => vec![(What::Scale, one(1.0))],
                    "rotate" => vec![(What::Rotation, one(0.0))],
                    "filter" => vec![(What::Blur, one(0.0))],
                    "border-radius" => vec![(What::Radius, one(0.0))],
                    "box-shadow" => vec![(What::Shadow, one(0.0))],
                    "letter-spacing" => vec![(What::Spacing, one(0.0))],
                    "background-color" => vec![(What::Fill, [255.0, 255.0, 255.0, 0.0])],
                    "transform" => vec![],
                    _ => return None,
                }),
            },
        }
    }
    fn length(&self, v: &str, down: bool) -> Option<f32> {
        match value::number(v)? {
            (n, "px" | "") => Some(n),
            (n, "rem") => Some(n * 16.0),
            (n, "%") => self.size.map(|s| n / 100.0 * if down { s.1 } else { s.0 }),
            _ => None,
        }
    }
    /// What a `transform` amounts to, when its functions are in the order that ours are applied in.
    fn moved(&self, v: &str) -> Option<Vec<(What, Value)>> {
        let mut out: Vec<(What, Value)> = vec![];
        if v == "none" {
            return Some(out);
        }
        // Moved, then turned, then larger, then tilted.
        const ORDER: [What; 4] = [What::Position, What::Rotation, What::Scale, What::Tilt];
        let rank = |w: What| ORDER.iter().position(|o| *o == w);
        let mut words = 0;
        for w in value::words(v) {
            let (name, inside) = value::call(w)?;
            words += 1;
            let args: Vec<&str> = value::list(inside).collect();
            let arg = |i: usize| args.get(i).copied();
            let (what, v) = match name {
                "translate" | "translate3d" => (What::Position, two(self.length(arg(0)?, false)?, arg(1).map_or(Some(0.0), |a| self.length(a, true))?)),
                "translateX" => (What::Position, two(self.length(arg(0)?, false)?, 0.0)),
                "translateY" => (What::Position, two(0.0, self.length(arg(0)?, true)?)),
                "translateZ" => continue,
                "scale" | "scale3d" => (What::Scale, one(same(&args.iter().take(2).map(|a| value::share(a)).collect::<Option<Vec<_>>>()?, 1.0)?)),
                "rotate" | "rotateZ" => (What::Rotation, one(turn(arg(0)?)?)),
                // Another depth than ours is near enough.
                "perspective" => continue,
                "rotateX" => (What::Tilt, two(turn(arg(0)?)?, 0.0)),
                "rotateY" => (What::Tilt, two(0.0, turn(arg(0)?)?)),
                _ => return None,
            };
            match out.iter_mut().find(|o| o.0 == what) {
                Some(o) if matches!(what, What::Position | What::Tilt) => (o.1[0], o.1[1]) = (o.1[0] + v[0], o.1[1] + v[1]),
                Some(_) => return None,
                None => out.push((what, v)),
            }
        }
        // A layer turned as much as it is large does not mind which comes first.
        let is_free = |a: What, b: What| matches!((a, b), (What::Rotation, What::Scale) | (What::Scale, What::Rotation));
        let ordered = out.windows(2).all(|w| rank(w[0].0) < rank(w[1].0) || is_free(w[0].0, w[1].0));
        (words > 0 && ordered).then_some(out)
    }
}
/// The one number that all of them are.
fn same(all: &[f32], none: f32) -> Option<f32> {
    let first = all.first().copied().unwrap_or(none);
    all.iter().all(|n| *n == first).then_some(first)
}
fn turn(v: &str) -> Option<f32> {
    match value::number(v)? {
        (n, "deg") => Some(n),
        (n, "turn") => Some(n * 360.0),
        (n, "rad") => Some(n.to_degrees()),
        (n, "") if n == 0.0 => Some(0.0),
        _ => None,
    }
}
/// The pace a timing function is.
/// What CSS does when nothing is said.
const EASE: Pace = Pace::Curve([0.25, 0.1, 0.25, 1.0]);
/// How long the longest line of a drawing is, in its own units.
pub fn longest(d: &Doc, id: Id) -> f32 {
    let long = |i: Id| -> f64 { kalka_vector::Path::read(d.attr(i, kalka_doc::Name::of("d"))).loops.iter().flat_map(|l| &l.segs).map(kalka_vector::Seg::long).sum() };
    d.walk(id).filter(|i| d.node(*i).tag() == "path").map(long).fold(1.0, f64::max).ceil() as f32
}
/// A timing function of CSS.
pub fn pace(v: &str) -> Option<Pace> {
    let curve = |c: [f32; 4]| [Pace::In, Pace::Out, Pace::Both].into_iter().find(|p| p.curve() == Some(c)).unwrap_or(Pace::Curve(c));
    Some(match v.trim() {
        "linear" => Pace::Even,
        "ease" => EASE,
        "ease-in" => Pace::Curve([0.42, 0.0, 1.0, 1.0]),
        "ease-out" => Pace::Curve([0.0, 0.0, 0.58, 1.0]),
        "ease-in-out" => Pace::Curve([0.42, 0.0, 0.58, 1.0]),
        "step-end" => Pace::Hold,
        v => match value::call(v)? {
            ("cubic-bezier", inside) => {
                let all: Vec<f32> = value::list(inside).map(value::share).collect::<Option<_>>()?;
                let [a, b, c, d] = all[..] else { return None };
                curve([a.clamp(0.0, 1.0), b.clamp(-2.0, 3.0), c.clamp(0.0, 1.0), d.clamp(-2.0, 3.0)])
            }
            ("steps", inside) => {
                let mut all = value::list(inside);
                let n = value::number(all.next()?)?.0;
                if !matches!(all.next(), None | Some("end" | "jump-end")) || !(1.0..=60.0).contains(&n) {
                    return None;
                }
                Pace::Steps(n as u8)
            }
            _ => return None,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guess::tests::{at, page};
    use crate::keys::Moves;
    use crate::line::Row;

    const SHEET: &str = "<style>@keyframes rise { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: none } }
@keyframes float { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-12px); animation-timing-function: linear } }
@keyframes slide { to { transform: translateX(-50%) } }
@keyframes spin { to { rotate: 1turn } }
@keyframes wipe { from { clip-path: inset(0 100% 0 0) } to { clip-path: inset(0) } }</style>";
    fn doc(style: &str) -> (Doc, Id) {
        let d = page(&format!("<div data-kalka-id='home'>{SHEET}<p data-kalka-id='one' style=\"{style}\">One</p></div>"));
        let id = at(&d, "one");
        (d, id)
    }
    fn row(style: &str) -> Row {
        let (d, id) = doc(style);
        Row::read(&d, id, Some((200.0, 50.0)))
    }

    #[test]
    fn plain_animations_are_keys() {
        let r = row("animation: rise .6s cubic-bezier(0.16, 1, 0.3, 1) both; animation-delay: 200ms");
        assert_eq!((r.whole, r.span.clone(), r.tracks.len()), (false, Some(200..800), 2));
        assert_eq!((r.value(What::Position, 0.0), r.value(What::Position, 800.0)), (two(0.0, 24.0), two(0.0, 0.0)));
        assert_eq!(r.tracks[0].keys[0].pace, Pace::Out);
        // Without a fill, it is itself before and after.
        let r = row("animation: rise 1s ease .5s");
        assert_eq!((r.value(What::Opacity, 100.0)[0], r.value(What::Opacity, 500.0)[0]), (1.0, 0.0));
        // The end that is not said is what the layer is, and a part of its size is so many pixels.
        let r = row("animation: slide 4s linear infinite");
        assert_eq!((r.value(What::Position, 2000.0), r.value(What::Position, 6000.0)), (two(-50.0, 0.0), two(-50.0, 0.0)));
        assert_eq!(row("rotate: 90deg; animation: spin 1s linear").value(What::Rotation, 500.0)[0], 225.0)
    }
    #[test]
    fn turns_go_on_and_come_back() {
        let r = row("animation: spin 1s linear 100ms infinite alternate-reverse both");
        let v = |ms| r.value(What::Rotation, ms)[0];
        assert_eq!((v(0.0), v(350.0).round(), v(1100.0), v(1600.0).round(), v(2100.0)), (360.0, 270.0, 0.0, 180.0, 360.0));
        let r = row("animation: spin 1s linear 2 alternate forwards");
        assert_eq!((r.value(What::Rotation, 1500.0)[0], r.value(What::Rotation, 5000.0)[0]), (180.0, 0.0))
    }
    #[test]
    fn a_transition_is_read_and_changed() {
        let mut d = page("<p data-kalka-id='a' class='b'>x</p><p data-kalka-id='c' class='c'>x</p><p data-kalka-id='n'>x</p>");
        d.set_sheet("styles/classes.css", ".b { transition: color .2s ease, opacity 100ms linear 50ms } .c { transition-duration: 300ms }");
        let (a, c, n) = (at(&d, "a"), at(&d, "c"), at(&d, "n"));
        assert_eq!(turning(&d, a), Some(Turning { ms: 200.0, pace: EASE }));
        assert_eq!((turning(&d, c).map(|t| t.ms), turning(&d, n)), (Some(300.0), None));
        set_turning(&mut d, a, Some(Turning { ms: 350.0, pace: Pace::Even }));
        assert_eq!(d.style(a, "transition"), "color 350ms linear, opacity 350ms linear");
        set_turning(&mut d, a, None);
        assert_eq!((turning(&d, a), d.style(a, "transition")), (None, "none"));
        set_turning(&mut d, n, Some(Turning { ms: 200.0, pace: Pace::Out }));
        assert_eq!(d.style(n, "transition"), "all 200ms cubic-bezier(0.16, 1, 0.3, 1)");
        set_turning(&mut d, n, None);
        assert_eq!(d.style(n, "transition"), "")
    }
    #[test]
    fn what_keys_cannot_say_keeps_its_css() {
        let (mut d, id) = doc("animation: wipe 1s ease 200ms both");
        let r = Row::read(&d, id, None);
        assert_eq!((r.whole, r.span.clone()), (true, Some(200..1200)));
        assert!(Moves::read(&d, id, None).is_none());
        r.played(400..900).write(&mut d);
        assert_eq!(d.style(id, "animation"), "wipe 500ms ease 400ms both");
        // One after the other on a property: they play, the second from when it comes.
        let (d, id) = doc("animation: rise 1s linear both, float 2s linear 1s infinite");
        let m = Moves::read(&d, id, None).unwrap();
        assert_eq!((m.drawn(0.0, 0.0).y, m.drawn(1500.0, 0.0).y, m.drawn(2000.0, 0.0).y), (24.0, -6.0, -12.0));
        assert!(Row::read(&d, id, None).whole && !m.ends().is_finite())
    }
    #[test]
    fn a_change_is_written_over_the_class_that_says_it() {
        let mut d = page(&format!("<div data-kalka-id='home'>{SHEET}<p data-kalka-id='one' class='up' style='animation-delay:100ms'>One</p></div>"));
        d.set_sheet("styles/classes.css", ".up { animation: rise 400ms linear both }");
        let id = at(&d, "one");
        let r = Row::read(&d, id, None);
        assert_eq!(r.span, Some(100..500));
        r.keyed(crate::line::put(&r.tracks, What::Opacity, 300, one(1.0))).write(&mut d);
        assert_eq!(d.style(id, "animation-delay"), "");
        let r = Row::read(&d, id, None);
        assert_eq!((r.span.clone(), r.track(What::Opacity).unwrap().keys.len()), (Some(100..500), 3));
        r.keyed(vec![]).write(&mut d);
        assert_eq!((d.style(id, "animation"), Row::read(&d, id, None).span), ("none", None))
    }
    #[test]
    fn what_is_broken_is_left_alone() {
        for s in ["animation: rise", "animation: gone 1s", "animation: , ,", "animation: rise 1s infinite 1s 1s 0", "animation: rise 1s steps(", "animation: rise 1s cubic-bezier(1)", "animation-name: rise", "animation: rise -1s", "animation: rise 1e30s"] {
            let (d, id) = doc(s);
            _ = Row::read(&d, id, None);
            _ = Moves::read(&d, id, Some((0.0, 0.0)))
        }
    }
}
