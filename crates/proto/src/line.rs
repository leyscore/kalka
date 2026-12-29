// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The timeline of a screen: which of its layers move and when, and the changes its panel makes.
use crate::css;
use crate::keys::{self, Key, LAST, Moves, Pace, Track, Turns, Value, What};
use crate::motion::{self, CASCADE, Motion, Preset};
use crate::pieces;
use kalka_doc::{Doc, Id, name};
use std::ops::Range;

/// The shortest an animation is made by pulling its end.
pub const SHORTEST: u32 = 50;

/// A layer of a timeline.
#[derive(Clone, PartialEq, Debug)]
pub struct Row {
    pub id: Id,
    /// The keys it has, or those its preset amounts to.
    pub tracks: Vec<Track>,
    pub preset: Option<Motion>,
    /// It plays whole: it goes on, or moves the layers in it, which keys cannot say.
    pub whole: bool,
    /// An animation written by hand that keys cannot say either: it is only moved and stretched.
    pub own: Vec<css::Played>,
    /// When it plays, in milliseconds. Nothing for a still layer, and for one that follows the scroll.
    pub span: Option<Range<u32>>,
    /// How much later the last of its words or letters ends, when they play in turn.
    pub tail: u32,
    /// How long what it shows moves by itself, an object or an animation: over and over, from the start. Who has the
    /// files says it; 0 for the others.
    pub film: u32,
}
impl Row {
    pub fn read(d: &Doc, id: Id, size: Option<(f32, f32)>) -> Row {
        let mut own = css::read(d, id, size).filter(|o| o.tracks.is_none() || o.is_mixed()).map(|o| o.played).unwrap_or_default();
        let moves = Moves::read(d, id, size).filter(|_| own.is_empty());
        let preset = if let Some(Moves::Preset(m)) = &moves { Some(*m) } else { None };
        let tracks = match moves {
            Some(Moves::Keys(all)) => Some(all),
            Some(Moves::Preset(m)) => keys::of_preset(&m),
            Some(Moves::Own(_)) | None => Some(vec![]),
        };
        own.retain(|p| p.long > 0.0);
        let mut r = Row { id, whole: tracks.is_none() || !own.is_empty(), own, tracks: tracks.unwrap_or_default(), preset, span: None, tail: 0, film: 0 };
        r.span = match preset {
            None if !r.own.is_empty() => {
                let ends = |p: &css::Played| (p.wait + p.long).max(0.0);
                let from = r.own.iter().map(|p| p.wait.max(0.0)).fold(f32::MAX, f32::min);
                Some(from.round() as u32..r.own.iter().map(ends).fold(from, f32::max).round() as u32)
            }
            None => span(&r.tracks),
            Some(m) if m.preset == Preset::Parallax => None,
            Some(m) => {
                let items = if m.preset == Preset::Cascade { d.layers(id).filter(|c| !d.has_attr(*c, name::HIDDEN)).count() } else { 1 };
                let from = m.delay.max(0.0).round() as u32;
                Some(from..from + (m.duration + CASCADE * items.saturating_sub(1) as f32).max(1.0).round() as u32)
            }
        };
        if r.span.is_some() && r.moves().is_some_and(|m| pieces::playing(d, id, &m).is_some()) {
            r.tail = pieces::tail(d, id)
        }
        r
    }
    /// When it is over, or has been through once.
    pub fn ends(&self) -> u32 {
        self.span.as_ref().map_or(0, |s| s.end + self.tail).max(self.film)
    }
    /// It plays again and again.
    pub fn is_endless(&self) -> bool {
        self.preset.is_some_and(|m| m.preset == Preset::Marquee) || self.tracks.iter().any(|t| t.turns.is_endless()) || self.own.iter().any(|p| p.turns.is_endless())
    }
    /// What moves it.
    pub fn moves(&self) -> Option<Moves> {
        match self.preset {
            Some(m) => Some(Moves::Preset(m)),
            None => (!self.tracks.is_empty()).then(|| Moves::Keys(self.tracks.clone())),
        }
    }
    /// The same layer with these keys, and no preset any more.
    pub fn keyed(&self, tracks: Vec<Track>) -> Row {
        Row { id: self.id, span: span(&tracks), tracks, preset: None, whole: false, own: vec![], tail: self.tail, film: self.film }
    }
    /// The same playing from a moment to another. A preset stays one.
    pub fn played(&self, to: Range<u32>) -> Row {
        if let Some(was) = self.span.as_ref().filter(|_| !self.own.is_empty()) {
            let k = to.end.saturating_sub(to.start) as f32 / was.end.saturating_sub(was.start).max(1) as f32;
            let own = self.own.iter().map(|p| p.at(to.start as f32 + (p.wait - was.start as f32) * k, p.long * k)).collect();
            return Row { own, tracks: vec![], span: Some(to), ..*self };
        }
        let Some((m, was)) = self.preset.zip(self.span.as_ref()) else { return self.keyed(fit(&self.tracks, &to)) };
        let k = (to.end.saturating_sub(to.start)) as f32 / (was.end - was.start).max(1) as f32;
        let m = Motion { delay: to.start as f32, duration: (m.duration * k).round().max(SHORTEST as f32), ..m };
        Row { preset: Some(m), tracks: keys::of_preset(&m).unwrap_or_default(), span: Some(to), own: vec![], ..*self }
    }
    pub fn write(&self, d: &mut Doc) {
        match self.preset {
            None if !self.own.is_empty() => css::write(d, self.id, &self.own),
            Some(m) => motion::write(d, self.id, Some(m)),
            None => keys::write(d, self.id, &self.tracks),
        }
    }
    pub fn track(&self, what: What) -> Option<&Track> {
        self.tracks.iter().find(|t| t.what == what)
    }
    /// What a property is at a moment, moved or not.
    pub fn value(&self, what: What, ms: f32) -> Value {
        self.track(what).map_or(what.rest(), |t| t.value(ms))
    }
}

/// The layers of a screen that move, itself included, and those picked: the first drawn is the last, as in the
/// layers panel.
pub fn rows(d: &Doc, screen: Id, picked: &[Id], size: impl Fn(Id) -> Option<(f32, f32)>) -> Vec<Row> {
    let mut out = vec![];
    // Those still to see, the next one last.
    let mut left = vec![screen];
    while let Some(id) = left.pop() {
        left.extend(d.layers(id));
        let moves = css::is_there(d, id) || !d.style(id, "--kalka-cascade").is_empty();
        let films = [name::KALKA_SOLID, name::KALKA_LOTTIE].iter().any(|n| !d.attr(id, *n).is_empty());
        let picked = picked.contains(&id);
        if moves || films || picked {
            let r = Row::read(d, id, size(id));
            if r.span.is_some() || films || picked {
                out.push(r)
            }
        }
    }
    out
}

/// From the first key to the last.
fn span(all: &[Track]) -> Option<Range<u32>> {
    let times = || all.iter().flat_map(|t| &t.keys).map(|k| k.at);
    Some(times().min()?..times().max()?)
}
/// When everything has played.
pub fn last(all: &[Row]) -> u32 {
    all.iter().map(Row::ends).max().unwrap_or(0)
}
/// How long the ruler over them is, with room to go further.
pub fn ruler(all: &[Row]) -> u32 {
    let far = last(all) as f32 * 1.2;
    ((far / 500.0).ceil() as u32 * 500).clamp(2000, LAST)
}

/// The tracks with other keys for a property; without any, it is still.
fn with(all: &[Track], what: What, change: impl FnOnce(&mut Vec<Key>)) -> Vec<Track> {
    let mut keys = all.iter().find(|t| t.what == what).map(|t| t.keys.clone()).unwrap_or_default();
    change(&mut keys);
    let turns = all.iter().find(|t| t.what == what).map_or(Turns::ONCE, |t| t.turns);
    let new = Track::new(what, keys).map(|t| t.turning(turns));
    What::ALL.iter().filter_map(|w| if *w == what { new.clone() } else { all.iter().find(|t| t.what == *w).cloned() }).collect()
}
/// Gives a property a value at a moment. A new key goes on as the one before it does.
pub fn put(all: &[Track], what: What, at: u32, v: Value) -> Vec<Track> {
    with(all, what, |keys| {
        let pace = keys.iter().rfind(|k| k.at <= at).map_or(Pace::Out, |k| k.pace);
        keys.push(Key { at: at.min(LAST), v, pace })
    })
}
pub fn take(all: &[Track], what: What, at: u32) -> Vec<Track> {
    with(all, what, |keys| keys.retain(|k| k.at != at))
}
/// Moves a key to another moment, over the one already there.
pub fn shift(all: &[Track], what: What, from: u32, to: u32) -> Vec<Track> {
    with(all, what, |keys| {
        if let Some(i) = keys.iter().position(|k| k.at == from) {
            let k = keys.remove(i);
            keys.push(Key { at: to.min(LAST), ..k })
        }
    })
}
pub fn pace(all: &[Track], what: What, at: u32, to: Pace) -> Vec<Track> {
    with(all, what, |keys| keys.iter_mut().filter(|k| k.at == at).for_each(|k| k.pace = to))
}
/// Moves and stretches the keys to play from a moment to another.
fn fit(all: &[Track], to: &Range<u32>) -> Vec<Track> {
    let Some(was) = span(all) else { return all.to_vec() };
    let long = |r: &Range<u32>| f64::from(r.end.saturating_sub(r.start));
    let k = if long(&was) > 0.0 { long(to) / long(&was) } else { 1.0 };
    let at = |t: u32| (f64::from(to.start) + f64::from(t - was.start) * k).round() as u32;
    all.iter().filter_map(|t| Some(Track::new(t.what, t.keys.iter().map(|x| Key { at: at(x.at).min(LAST), ..*x }).collect())?.turning(t.turns))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keys::two;
    use crate::guess::tests::{at, page};

    fn times(all: &[Track], what: What) -> Vec<u32> {
        all.iter().find(|t| t.what == what).map(|t| t.keys.iter().map(|k| k.at).collect()).unwrap_or_default()
    }

    #[test]
    fn a_key_is_put_moved_and_taken() {
        let all = put(&[], What::Position, 0, two(-40.0, 0.0));
        let all = pace(&put(&all, What::Position, 600, [0.0; 4]), What::Position, 0, Pace::Spring(0.5));
        // Between two, it goes on as the first did; put again, it keeps its own way.
        let more = put(&all, What::Position, 300, two(5.0, 5.0));
        assert_eq!((times(&more, What::Position), more[0].keys[1].pace), (vec![0, 300, 600], Pace::Spring(0.5)));
        assert_eq!(times(&shift(&more, What::Position, 300, 600), What::Position), [0, 600]);
        assert_eq!(shift(&more, What::Position, 300, 600)[0].keys[1].v, two(5.0, 5.0), "it takes the place of the other");
        assert_eq!(times(&fit(&more, &(100..400)), What::Position), [100, 250, 400]);
        assert!(take(&take(&all, What::Position, 0), What::Position, 600).is_empty());
        assert_eq!(shift(&all, What::Position, 0, 90_000)[0].keys[1].at, LAST)
    }

    #[test]
    fn a_preset_moved_in_time_stays_one() {
        let mut d = page("<div data-kalka-id='home'><p>One</p><p>Two</p><p>Three</p></div>");
        let home = at(&d, "home");
        let all: Vec<Id> = d.layers(home).collect();
        motion::write(&mut d, all[0], Some(Motion { delay: 100.0, duration: 400.0, ..Motion::new(Preset::Slide) }));
        let r = Row::read(&d, all[0], None);
        assert_eq!((r.span.clone(), r.whole), (Some(100..500), false));
        r.played(300..1100).write(&mut d);
        assert!(motion::read(&d, all[0]).is_some_and(|m| (m.preset, m.delay, m.duration) == (Preset::Slide, 300.0, 800.0)));
        // Its items play one after the other.
        motion::write(&mut d, home, Some(Motion { delay: 0.0, duration: 500.0, ..Motion::new(Preset::Cascade) }));
        let all = rows(&d, home, &[], |_| None);
        assert_eq!((all.len(), all[0].span.clone(), all[0].whole), (4, Some(0..660), true));
        assert_eq!((last(&all), ruler(&all)), (660, 2000))
    }

    #[test]
    fn a_still_layer_is_there_while_it_is_picked() {
        let d = page("<div data-kalka-id='home'><p>One</p><p>Two</p></div>");
        let home = at(&d, "home");
        let one = d.layers(home).next().unwrap();
        assert!(rows(&d, home, &[], |_| None).is_empty());
        let all = rows(&d, home, &[one], |_| None);
        assert_eq!((all[0].id, all[0].span.clone(), all[0].value(What::Scale, 50.0)), (one, None, two(1.0, 0.0)))
    }
}
