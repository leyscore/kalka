// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Animations ready made that keys say: those that go on again and again, and those a layer leaves by. A layer
//! has one of each at most, beside the way it came.
use crate::keys::{Key, Pace, Track, Turns, Value, What, of_preset, one, two};
use crate::line::Row;
use crate::motion::{Motion, Preset};
use kalka_doc::Doc;
use kalka_vector::Path;

/// How long a layer stays before it leaves, and how long that takes, in milliseconds.
const STAYS: u32 = 1000;
const LEAVES: u32 = 400;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Ready {
    Float,
    Pulse,
    Spin,
    Swing,
    Blink,
    Shake,
    FadeOut,
    SlideOut,
    Shrink,
    BlurOut,
    TurnOut,
}
impl Ready {
    pub const LOOPS: [Ready; 6] = [Ready::Float, Ready::Pulse, Ready::Spin, Ready::Swing, Ready::Blink, Ready::Shake];
    pub const EXITS: [Ready; 5] = [Ready::FadeOut, Ready::SlideOut, Ready::Shrink, Ready::BlurOut, Ready::TurnOut];

    pub fn label(self) -> &'static str {
        match self {
            Ready::Float => "Float",
            Ready::Pulse => "Pulse",
            Ready::Spin => "Spin",
            Ready::Swing => "Swing",
            Ready::Blink => "Blink",
            Ready::Shake => "Shake",
            Ready::FadeOut => "Fade out",
            Ready::SlideOut => "Slide out",
            Ready::Shrink => "Shrink",
            Ready::BlurOut => "Blur out",
            Ready::TurnOut => "Turn out",
        }
    }
    /// The track of one that goes on, from 0.
    fn turn(self) -> Option<Track> {
        let (what, pace, keys): (What, Pace, Vec<(u32, Value)>) = match self {
            Ready::Float => (What::Position, Pace::Both, vec![(0, two(0.0, 0.0)), (1500, two(0.0, -10.0)), (3000, two(0.0, 0.0))]),
            Ready::Pulse => (What::Scale, Pace::Both, vec![(0, one(1.0)), (800, one(1.06)), (1600, one(1.0))]),
            Ready::Spin => (What::Rotation, Pace::Even, vec![(0, one(0.0)), (4000, one(360.0))]),
            Ready::Swing => (What::Rotation, Pace::Both, vec![(0, one(0.0)), (600, one(6.0)), (1800, one(-6.0)), (2400, one(0.0))]),
            Ready::Blink => (What::Opacity, Pace::Both, vec![(0, one(1.0)), (700, one(0.3)), (1400, one(1.0))]),
            Ready::Shake => (What::Position, Pace::Both, vec![(0, two(0.0, 0.0)), (80, two(-5.0, 0.0)), (160, two(5.0, 0.0)), (240, two(-5.0, 0.0)), (320, two(5.0, 0.0)), (400, two(0.0, 0.0)), (2000, two(0.0, 0.0))]),
            _ => return None,
        };
        let keys = keys.into_iter().map(|(at, v)| Key { at, v, pace }).collect();
        Some(Track::new(what, keys)?.turning(Turns { count: f32::INFINITY, back: false }))
    }
    /// What a layer that leaves has become.
    fn gone(self) -> Vec<(What, Value)> {
        let more = match self {
            Ready::SlideOut => vec![(What::Position, two(0.0, -24.0))],
            Ready::Shrink => vec![(What::Scale, one(0.8))],
            Ready::BlurOut => vec![(What::Blur, one(12.0))],
            Ready::TurnOut => vec![(What::Rotation, one(8.0)), (What::Scale, one(0.94))],
            _ => vec![],
        };
        [(What::Opacity, one(0.0))].into_iter().chain(more).collect()
    }
    /// Whether these keys have it, at any pace and length.
    pub fn is_on(self, all: &[Track]) -> bool {
        match self.turn() {
            Some(t) => all.iter().any(|o| o.what == t.what && o.turns.is_endless() && o.keys.iter().map(|k| k.v).eq(t.keys.iter().map(|k| k.v))),
            None => leaving(all).is_some_and(|x| x.0 == self),
        }
    }
    /// The keys with it in the place of the one of its kind, or without it when they have it.
    pub fn put(self, all: &[Track]) -> Vec<Track> {
        let on = self.is_on(all);
        let is_loop = Ready::LOOPS.contains(&self);
        let mut out: Vec<Track> = if is_loop { all.iter().filter(|t| !Ready::LOOPS.iter().any(|r| r.is_on(std::slice::from_ref(t)))).cloned().collect() } else { without_exit(all) };
        if on {
            return out;
        }
        let came = without_exit(&out).iter().filter(|t| !t.turns.is_endless()).map(Track::last).max().unwrap_or(0);
        if let Some(t) = self.turn() {
            out.retain(|o| o.what != t.what);
            let keys = t.keys.iter().map(|k| Key { at: k.at + came, ..*k }).collect();
            out.extend(Track::new(t.what, keys).map(|n| n.turning(t.turns)));
            return ordered(out);
        }
        // What goes on is seen once at least.
        let turn = out.iter().filter(|t| t.turns.is_endless()).map(Track::last).max().unwrap_or(0);
        let from = (came + STAYS).max(turn);
        for (what, v) in self.gone() {
            let mut keys = out.iter().find(|t| t.what == what && !t.turns.is_endless()).map(|t| t.keys.clone()).unwrap_or_default();
            let was = keys.last().map_or(what.rest(), |k| k.v);
            keys.extend([Key { at: from, v: was, pace: Pace::In }, Key { at: from + LEAVES, v, pace: Pace::In }]);
            out.retain(|t| t.what != what);
            out.extend(Track::new(what, keys))
        }
        ordered(out)
    }
}
fn ordered(mut all: Vec<Track>) -> Vec<Track> {
    all.sort_by_key(|t| What::ALL.iter().position(|w| *w == t.what));
    all
}

/// The preset that a layer of keys comes by, beside what it does next.
pub fn coming(all: &[Track]) -> Option<Preset> {
    let came: Vec<Track> = without_exit(all).into_iter().filter(|t| !t.turns.is_endless()).collect();
    let same = |a: &Track, b: &Track| a.what == b.what && a.keys.iter().map(|k| k.v).eq(b.keys.iter().map(|k| k.v));
    Preset::ALL.iter().copied().find(|p| of_preset(&Motion::new(*p)).is_some_and(|new| new.len() == came.len() && new.iter().all(|n| came.iter().any(|c| same(c, n)))))
}
/// The keys coming by a preset, or no more when they do already. What they do next follows. `None` when they do
/// nothing else, or when keys cannot say it: the preset is then better by itself.
pub fn come(all: &[Track], p: Preset) -> Option<Vec<Track>> {
    let next: Vec<Ready> = Ready::LOOPS.into_iter().filter(|r| r.is_on(all)).chain(leaving(all).map(|x| x.0)).collect();
    if next.is_empty() {
        return None;
    }
    let came = of_preset(&Motion::new(p))?;
    let from = if coming(all) == Some(p) { vec![] } else { came };
    Some(next.into_iter().fold(from, |all, r| r.put(&all)))
}
/// The way a layer leaves, and from when.
pub fn leaving(all: &[Track]) -> Option<(Ready, u32)> {
    let end = |w: What, v: Value| {
        let t = all.iter().find(|t| t.what == w && t.turns == Turns::ONCE)?;
        let [.., a, b] = &t.keys[..] else { return None };
        (b.v == v && a.v != v).then_some(a.at)
    };
    // The one that says most: they all fade.
    Ready::EXITS.into_iter().rev().find_map(|r| {
        let at: Option<Vec<u32>> = r.gone().into_iter().map(|(w, v)| end(w, v)).collect();
        Some((r, at?.into_iter().min()?))
    })
}
fn without_exit(all: &[Track]) -> Vec<Track> {
    let Some((r, _)) = leaving(all) else { return all.to_vec() };
    let gone = r.gone();
    let cut = |t: &Track| {
        if !gone.iter().any(|g| g.0 == t.what) {
            return Some(t.clone());
        }
        let keys = &t.keys[..t.keys.len() - 2];
        if keys.is_empty() { None } else { Track::new(t.what, keys.to_vec()) }
    };
    all.iter().filter_map(cut).collect()
}

/// The keys playing so many times, all together: those that begin later or end sooner wait for the others.
pub fn repeat(all: &[Track], turns: Turns) -> Vec<Track> {
    let (Some(from), Some(to)) = (all.iter().map(Track::first).min(), all.iter().map(Track::last).max()) else { return vec![] };
    let whole = |t: &Track| {
        let (Some(a), Some(b)) = (t.keys.first().copied(), t.keys.last().copied()) else { return t.clone() };
        let mut keys = t.keys.clone();
        if turns != Turns::ONCE {
            if a.at > from {
                keys.insert(0, Key { at: from, v: a.v, pace: Pace::Even })
            }
            if b.at < to {
                keys.push(Key { at: to, v: b.v, pace: Pace::Even })
            }
        }
        Track { what: t.what, keys, turns }
    };
    all.iter().map(whole).collect()
}

/// How much later each of these layers starts than the one before. 0 when it is not the same for all.
pub fn stagger(all: &[Row]) -> u32 {
    let at: Vec<u32> = all.iter().filter_map(|r| Some(r.span.as_ref()?.start)).collect();
    let by: Vec<Option<u32>> = at.windows(2).map(|w| w[1].checked_sub(w[0])).collect();
    match by.first() {
        Some(Some(n)) if by.iter().all(|b| b == &Some(*n)) => *n,
        _ => 0,
    }
}
/// Has each of these layers start that much later than the one before, the soonest where it is.
pub fn set_stagger(d: &mut Doc, all: &[Row], by: u32) {
    let all: Vec<_> = all.iter().filter_map(|r| Some((r, r.span.clone()?))).collect();
    let from = all.iter().map(|x| x.1.start).min().unwrap_or(0);
    for (i, (r, s)) in all.into_iter().enumerate() {
        let at = (from + by * i as u32).min(crate::keys::LAST);
        r.played(at..at + (s.end - s.start)).write(d)
    }
}

/// How far a recorded gesture may be from the hand, in pixels.
const NEAR: f32 = 1.5;
/// The most keys one makes: its name says them all.
const MOST: usize = 24;

/// The keys of a layer that was moved by hand: where it was, and when. Those it had at those moments go.
pub fn recorded(all: &[Track], hand: &[(u32, f32, f32)]) -> Vec<Track> {
    let (Some(first), Some(last)) = (hand.first(), hand.last()) else { return all.to_vec() };
    let mut near = NEAR;
    let kept = loop {
        let mut keep = vec![0, hand.len() - 1];
        thin(hand, 0, hand.len() - 1, near, &mut keep);
        keep.sort_unstable();
        keep.dedup();
        if keep.len() <= MOST {
            break keep;
        }
        near *= 1.5
    };
    let round = |v: f32| (v * 10.0).round() / 10.0;
    let mut out = all.to_vec();
    let mut keys: Vec<Key> = out.iter().find(|t| t.what == What::Position).map(|t| t.keys.iter().filter(|k| k.at < first.0 || k.at > last.0).copied().collect()).unwrap_or_default();
    keys.extend(kept.into_iter().map(|i| Key { at: hand[i].0, v: two(round(hand[i].1), round(hand[i].2)), pace: Pace::Even }));
    out.retain(|t| t.what != What::Position);
    out.extend(Track::new(What::Position, keys));
    ordered(out)
}
/// The keys of a layer that goes along a path at an even speed, its middle on it. `middle` is where that is at rest, in
/// the units of the path.
pub fn along(all: &[Track], path: &Path, middle: (f32, f32), when: std::ops::Range<u32>) -> Vec<Track> {
    const STEPS: u32 = 24;
    let Some(l) = path.loops.first() else { return all.to_vec() };
    let mut far = 0.0;
    let mut hand: Vec<(f64, f32, f32)> = vec![];
    for s in &l.segs {
        for i in 0..=STEPS {
            let p = s.at(f64::from(i) / f64::from(STEPS));
            let at = (p.x as f32 - middle.0, p.y as f32 - middle.1);
            far += hand.last().map_or(0.0, |h| f64::from((at.0 - h.1).hypot(at.1 - h.2)));
            hand.push((far, at.0, at.1))
        }
    }
    let long = f64::from(when.end.saturating_sub(when.start));
    let hand: Vec<(u32, f32, f32)> = hand.into_iter().map(|h| (when.start + (h.0 / far.max(1e-6) * long).round() as u32, h.1, h.2)).collect();
    recorded(all, &hand)
}
/// Keeps the point that is farthest from where it would be without it, then the same on both sides.
fn thin(hand: &[(u32, f32, f32)], a: usize, b: usize, near: f32, keep: &mut Vec<usize>) {
    let (p, q) = (hand[a], hand[b]);
    let long = (q.0 - p.0).max(1) as f32;
    let off = |i: usize| {
        let t = (hand[i].0 - p.0) as f32 / long;
        (hand[i].1 - p.1 - (q.1 - p.1) * t).hypot(hand[i].2 - p.2 - (q.2 - p.2) * t)
    };
    let Some((i, far)) = (a + 1..b).map(|i| (i, off(i))).max_by(|x, y| x.1.total_cmp(&y.1)) else { return };
    if far > near {
        keep.push(i);
        thin(hand, a, i, near, keep);
        thin(hand, i, b, near, keep)
    }
}

/// When everything a tile knows of a layer is over: its entrance, then what goes on, then how it leaves.
pub fn parts(r: &Row) -> Vec<(std::ops::Range<u32>, Part)> {
    let Some(span) = r.span.clone() else { return vec![] };
    let goes = |t: &&Track| t.turns.is_endless();
    let endless = r.tracks.iter().filter(goes).map(|t| t.first()..t.last()).reduce(|a, b| a.start.min(b.start)..a.end.max(b.end));
    let out = leaving(&r.tracks).map(|x| x.1);
    let came = without_exit(&r.tracks).iter().filter(|t| !goes(t)).filter(|t| t.first() < t.last()).map(|t| t.first()..t.last()).reduce(|a, b| a.start.min(b.start)..a.end.max(b.end));
    if endless.is_none() && out.is_none() {
        return vec![(span, if r.is_endless() { Part::Loop } else { Part::Entrance })];
    }
    let end = r.tracks.iter().filter(|t| !goes(t)).map(Track::last).max().unwrap_or(0);
    [came.map(|s| (s, Part::Entrance)), endless.map(|s| (s, Part::Loop)), out.map(|o| (o..end, Part::Exit))].into_iter().flatten().collect()
}
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Part {
    Entrance,
    Loop,
    Exit,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn came() -> Vec<Track> {
        of_preset(&Motion::new(Preset::Zoom)).unwrap()
    }

    #[test]
    fn a_layer_comes_goes_on_and_leaves() {
        let end = came().iter().map(Track::last).max().unwrap();
        let all = Ready::Float.put(&came());
        assert!(Ready::Float.is_on(&all) && all.len() == 3);
        let float = all.iter().find(|t| t.what == What::Position).unwrap();
        assert_eq!((float.keys[0].at, float.turns.is_endless()), (end, true));
        // Another takes its place, and the same again takes it away.
        let other = Ready::Swing.put(&all);
        assert!(Ready::Swing.is_on(&other) && !Ready::Float.is_on(&other));
        assert_eq!(Ready::Swing.put(&other), came());
        for r in Ready::EXITS {
            let out = r.put(&all);
            assert_eq!(leaving(&out).map(|x| x.0), Some(r));
            assert_eq!(out.iter().find(|t| t.what == What::Opacity).unwrap().keys.last().unwrap().v, one(0.0));
            if r != Ready::SlideOut {
                assert_eq!(r.put(&out), all, "{r:?}")
            }
        }
        // The way it came changes alone.
        let turned = come(&all, Preset::Rotate).unwrap();
        assert!(coming(&turned) == Some(Preset::Rotate) && Ready::Float.is_on(&turned) && coming(&all) == Some(Preset::Zoom));
        assert_eq!((come(&turned, Preset::Rotate).unwrap().len(), come(&came(), Preset::Blur)), (1, None));
        // By itself on a still layer.
        let out = Ready::Shrink.put(&[]);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].keys[0].at, STAYS);
        assert_eq!(Ready::Shrink.put(&out), [])
    }

    #[test]
    fn what_repeats_stays_together() {
        let mut all = came();
        all[0].keys.iter_mut().for_each(|k| k.at += 300);
        let end = all.iter().map(Track::last).max().unwrap();
        let turns = Turns { count: f32::INFINITY, back: true };
        let out = repeat(&all, turns);
        assert!(out.iter().all(|t| t.keys[0].at == 0 && t.last() == end && t.turns == turns), "{out:?}");
    }

    #[test]
    fn a_layer_goes_around_a_circle() {
        let all = along(&came(), &Path::ellipse(300.0, 300.0), (10.0, 20.0), 500..2500);
        let t = all.iter().find(|t| t.what == What::Position).unwrap();
        assert!((12..=MOST).contains(&t.keys.len()) && t.keys.last().unwrap().at == 2500, "{:?}", t.keys);
        let at = |ms: f32| {
            let [x, y, ..] = t.value(ms);
            (x + 10.0 - 150.0, y + 20.0 - 150.0)
        };
        for ms in (500..=2500).step_by(50) {
            let (x, y) = at(ms as f32);
            assert!((x.hypot(y) - 150.0).abs() < 3.0, "{ms}: {x} {y}")
        }
        // At an even speed: half of the way is on the other side.
        let (a, b) = (at(500.0), at(1500.0));
        assert!((a.0 + b.0).hypot(a.1 + b.1) < 6.0);
        assert_eq!(along(&came(), &Path::default(), (0.0, 0.0), 0..100), came())
    }
    #[test]
    fn a_gesture_is_a_few_keys_near_the_hand() {
        let hand: Vec<(u32, f32, f32)> = (0..=120).map(|i| (500 + i * 16, i as f32 * 2.0, (i as f32 / 12.0).sin() * 60.0)).collect();
        let all = recorded(&came(), &hand);
        let t = all.iter().find(|t| t.what == What::Position).unwrap();
        assert!((5..=MOST).contains(&t.keys.len()), "{}", t.keys.len());
        for (ms, x, y) in hand {
            let [a, b, ..] = t.value(ms as f32);
            assert!((a - x).hypot(b - y) < 8.0, "{ms}: {a} {b} for {x} {y}")
        }
        // Held still, it is two keys.
        let still = recorded(&[], &[(0, 0.0, 0.0), (16, 0.2, 0.0), (400, 0.0, 0.0)]);
        assert_eq!(still[0].keys.len(), 2)
    }
}
