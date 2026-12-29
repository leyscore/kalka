// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The opening: dawn breaks, a star falls and is Pebble's cursor, which draws the mark. Its two shapes then become
//! the field and the button of the first question, in the same sky. All of it is drawn as it goes, on the
//! moments of the sound. A click or a key passes it.
use super::{cursor, sky};
use crate::Kalka;
use kalka_sys::sound::Sound;
use kalka_ui::{Color, Float, Ink, Painter, Rect, Ui, bx};
use std::cell::{Cell, RefCell};
use std::f32::consts::{FRAC_PI_2, TAU};

const SOUND: &[u8] = include_bytes!("opening.pcm");
const SOUND_RATE: u32 = 32_000;

/// Moments, in seconds from the beginning. The sound swells until `STRIKES`, then dies away.
const STAR: f32 = 0.5;
const COMES: f32 = 0.95;
const STEM_DONE: f32 = 1.4;
const WEDGE: f32 = 1.55;
const STRIKES: f32 = 2.45;
const OVER: f32 = 3.35;
/// The mark becomes the question in this time, and the last of the sound is heard after.
const TURNS: f32 = 0.85;
const ENDS: f32 = 1.2;
/// The mark, as a part of the height of the window.
const TALL: f32 = 0.38;
/// Pebble's cursor is nearer to us than on a canvas.
const NEAR: f32 = 1.7;
/// The wedge is seen in this many directions while it changes.
const POINTS: usize = 64;

#[derive(Default)]
pub struct State {
    on: Cell<bool>,
    now: Cell<f64>,
    began: Cell<Option<f64>>,
    /// When it was over, or passed, and how far it was.
    over: Cell<Option<(f64, f32)>>,
    sound: RefCell<Option<Sound>>,
}

pub fn play(k: &mut Kalka) {
    if !k.settings.is_calm(&k.own.prefs) {
        k.welcome.opening = State::default();
        k.welcome.opening.on.set(true)
    }
}

impl State {
    /// Nothing else is to be seen, nor to be typed in.
    pub fn is_alone(&self) -> bool {
        self.on.get() && self.over.get().is_none()
    }
    /// The shapes are not yet what they become.
    pub fn is_turning(&self) -> bool {
        self.on.get() && self.over.get().is_some_and(|(at, _)| self.now.get() < at + TURNS as f64)
    }
    pub fn is_on(&self) -> bool {
        self.on.get()
    }
    pub fn pass(&self) {
        if self.is_alone() {
            self.over.set(Some((self.now.get(), self.time())))
        }
    }
    fn time(&self) -> f32 {
        self.began.get().map_or(0.0, |b| (self.now.get() - b) as f32)
    }
    /// Its sound begins with it, and not with a window that is not shown yet.
    pub fn give(&self, open: bool) {
        let mut sound = self.sound.borrow_mut();
        if !open || !self.on.get() {
            self.on.set(false);
            *sound = None
        } else if sound.is_none() && self.began.get().is_some() {
            *sound = Some(Sound::play(SOUND, SOUND_RATE))
        }
    }
    /// The time of this frame.
    pub fn tick(&self, now: f64) {
        // The first frame of an app is slow: the opening begins with the second.
        if self.on.get() && self.now.replace(now) > 0.0 && self.began.get().is_none() {
            self.began.set(Some(now))
        }
        if self.time() >= OVER {
            self.pass()
        }
        if self.over.get().is_some_and(|(at, _)| now >= at + ENDS as f64) {
            self.on.set(false)
        }
    }
    /// How far the mark is from the question it becomes.
    fn turned(&self) -> f32 {
        self.over.get().map_or(0.0, |(at, _)| (self.now.get() - at) as f32 / TURNS)
    }
    /// The sky at this moment.
    pub fn air(&self, wide: f32, high: f32) -> sky::Air {
        if !self.on.get() {
            return sky::Air::default();
        }
        let t = self.time();
        // Passed early, the day comes at once.
        let hurry = smooth(self.turned() * 1.4);
        let to_day = |part: f32| part + (1.0 - part) * hurry;
        sky::Air { dawn: to_day(smooth((t - 0.25) / 1.5)), rise: 1.0 - to_day(out((t - 0.55) / 2.1)), wave: (t > STRIKES).then_some((t - STRIKES, (wide / 2.0, high / 2.0))) }
    }
}

/// Slow at both ends.
fn smooth(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}
/// Quick at first.
fn out(t: f32) -> f32 {
    1.0 - (1.0 - t.clamp(0.0, 1.0)).powi(3)
}
fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
fn between(a: (f32, f32), b: (f32, f32), t: f32) -> (f32, f32) {
    (mix(a.0, b.0, t), mix(a.1, b.1, t))
}

/// Where the parts of the question are, once they are known.
pub struct Places {
    pub pebble: Option<Rect>,
    pub field: Option<Rect>,
    pub send: Option<Rect>,
}

/// The mark as it is drawn, then as it becomes the field of the question.
pub fn view<M: Clone + 'static>(s: &State, ui: &mut Ui<'_, M>, to: Places) {
    let (w, h) = ui.window();
    ui.again_in(0.0);
    let turned = s.turned();
    // What was not drawn yet when it was passed is drawn at once.
    let t = s.time();
    let t = s.over.get().map_or(t, |(_, was)| if was < STRIKES { mix(was, STRIKES + 0.3, out(turned * 2.5)) } else { t });
    ui.paint("mark", bx().size(w, h).float(Float::At(0.0, 0.0)), move |p, _| {
        let struck = (t - STRIKES).max(0.0);
        // It comes slowly nearer as the sound swells, and is a little larger as it strikes.
        let near = mix(0.9, 1.0, smooth(t / STRIKES)) + if t > STRIKES { 0.05 * (-7.0 * struck).exp() + 0.02 * struck } else { 0.0 };
        let unit = h.min(w) * TALL * near / 72.0;
        let at = |x: f32, y: f32| (w / 2.0 + (x - 50.0) * unit, h / 2.0 + (y - 50.0) * unit);
        let (corner, apex) = (at(14.0, 14.0), at(40.0, 50.0));
        let solid = if t > STRIKES { 1.0 } else { 0.0 };

        // The stem is pulled from its corner.
        let pull = smooth((t - COMES) / (STEM_DONE - COMES));
        let end = between(corner, at(36.0, 86.0), pull);
        let stem = Rect::between(corner, end);
        // Round the other shape goes the pen: two lines, then a curve.
        let wedge = wedge(&at);
        let pen = smooth((t - WEDGE) / (STRIKES - 0.08 - WEDGE));

        let go = smooth(turned);
        if t >= COMES {
            let (r, radius) = to.field.map_or((stem, 0.0), |f| (lies(stem, f, turned), 16.0 * go));
            if go > 0.0 {
                p.scene.shadow(r.moved(0.0, 16.0), radius, 44.0, Color(0x000000ff).fade(0.26 * go))
            }
            p.scene.rounded(r, [radius; 4], Color::WHITE.fade(mix(0.24, 1.0, solid)), 0.0, Color::CLEAR);
            if solid == 0.0 {
                p.outline(r, 2.0, LINE);
                for c in [(r.x, r.y), (r.right(), r.y), (r.right(), r.bottom()), (r.x, r.bottom())] {
                    handle(p, c)
                }
            }
        }
        if solid > 0.0 {
            let late = smooth(turned / 0.8);
            let (shape, ink) = to.send.map_or((wedge.clone(), Color::WHITE), |b| (turn(&wedge, b, late), sky::mixed(Color::WHITE, Color(0xededeeff), smooth(late * 2.0 - 1.0))));
            fill(p, &shape, ink)
        } else if pen > 0.0 {
            let long: f32 = around(&wedge).map(|(a, b)| far(a, b)).sum();
            let mut left = long * pen;
            fill(p, &wedge, Color::WHITE.fade(0.24 * smooth(pen * 4.0 - 3.0)));
            for (a, b) in around(&wedge) {
                if left <= 0.0 {
                    break;
                }
                let one = far(a, b);
                p.line(a, between(a, b, (left / one.max(0.01)).min(1.0)), 2.0, LINE);
                left -= one
            }
            handle(p, apex);
            let (top, foot) = (at(86.0, 14.0), at(86.0, 86.0));
            for (q, there) in [(top, far(apex, top)), (foot, far(apex, top) + far(top, foot))] {
                if long * pen >= there {
                    handle(p, q)
                }
            }
        }

        // The star that falls is the cursor.
        let from = (w * 0.86, h * -0.04);
        let fall = ((t - STAR) / (COMES - STAR)).clamp(0.0, 1.0);
        let path = |f: f32| between(from, corner, f * f * (2.0 - f));
        if t > STAR && t < COMES + 0.25 {
            let gone = ((t - COMES) / 0.25).clamp(0.0, 1.0);
            for i in 0..40 {
                let back = i as f32 / 40.0;
                let (x, y) = path((fall - back * 0.3 * (1.0 - gone)).max(0.0));
                let side = mix(4.5, 1.0, back);
                p.scene.rounded(Rect::new(x - side / 2.0, y - side / 2.0, side, side), [side / 2.0; 4], Color::WHITE.fade((1.0 - back).powi(2) * 0.8 * (1.0 - gone)), 0.0, Color::CLEAR)
            }
        }
        if t < COMES - 0.12 {
            return;
        }
        let tip = if t < COMES {
            path(fall)
        } else if t < STEM_DONE {
            end
        } else if t < WEDGE {
            between(at(36.0, 86.0), apex, smooth((t - STEM_DONE) / (WEDGE - STEM_DONE)))
        } else if t < STRIKES {
            along(&wedge, pen)
        } else {
            // It stands aside, and looks.
            between(apex, at(97.0, 74.0), smooth(struck / 0.6))
        };
        // In the end it is the face that asks.
        let home = to.pebble.map_or(tip, |r| r.center());
        let tip = between(tip, home, go);
        let seen = out((t - COMES + 0.12) / 0.2) * (1.0 - smooth(turned * 3.0 - 1.7));
        if seen > 0.0 {
            cursor(p, tip, super::PEBBLE.fade(seen), crate::agent::panel::FACE, true, mix(NEAR, 1.0, go))
        }
    });
}

/// What Pebble draws with.
const LINE: Ink = Ink::same(0xffb596ff);

fn handle(p: &mut Painter, at: (f32, f32)) {
    let r = Rect::new(at.0 - 4.0, at.1 - 4.0, 8.0, 8.0);
    p.scene.rounded(r, [2.0; 4], Color::WHITE, 2.0, LINE.of(true))
}
/// The stem becomes the field: it gets lower first, then longer, and is never a large block.
fn lies(a: Rect, b: Rect, t: f32) -> Rect {
    let (low, long) = (smooth(t / 0.62), smooth((t - 0.3) / 0.7));
    Rect::new(mix(a.x, b.x, long), mix(a.y, b.y, low), mix(a.w, b.w, long), mix(a.h, b.h, low))
}
fn far(a: (f32, f32), b: (f32, f32)) -> f32 {
    (a.0 - b.0).hypot(a.1 - b.1)
}
/// The second shape of the mark, from its point on the left, as a pen goes round it.
fn wedge(at: &impl Fn(f32, f32) -> (f32, f32)) -> Vec<(f32, f32)> {
    let mut all = vec![at(40.0, 50.0), at(86.0, 14.0)];
    all.extend((0..=32).map(|i| {
        let (s, c) = ((1.0 - i as f32 / 32.0) * FRAC_PI_2).sin_cos();
        at(86.0 - 46.0 * c, 50.0 + 36.0 * s)
    }));
    all
}
fn around(shape: &[(f32, f32)]) -> impl Iterator<Item = ((f32, f32), (f32, f32))> {
    shape.iter().copied().zip(shape.iter().copied().cycle().skip(1))
}
/// The point at this part of the way round.
fn along(shape: &[(f32, f32)], part: f32) -> (f32, f32) {
    let mut left = around(shape).map(|(a, b)| far(a, b)).sum::<f32>() * part;
    for (a, b) in around(shape) {
        let one = far(a, b);
        if left <= one {
            return between(a, b, left / one.max(0.01));
        }
        left -= one
    }
    shape[0]
}
/// The same shape, on its way to a round button.
fn turn(shape: &[(f32, f32)], to: Rect, t: f32) -> Vec<(f32, f32)> {
    if t <= 0.0 {
        return shape.to_vec();
    }
    let n = shape.len() as f32;
    let middle = shape.iter().fold((0.0, 0.0), |m, q| (m.0 + q.0 / n, m.1 + q.1 / n));
    let (c, half) = (to.center(), to.w / 2.0);
    let (round, flat) = (11.0, half - 11.0);
    // All round, and at its own corners.
    let mut ways: Vec<f32> = (0..POINTS).map(|i| i as f32 / POINTS as f32 * TAU).chain(shape.iter().map(|q| (q.1 - middle.1).atan2(q.0 - middle.0).rem_euclid(TAU))).collect();
    ways.sort_by(f32::total_cmp);
    ways.into_iter()
        .map(|way| {
            let (s, k) = way.sin_cos();
            // The edge of each, seen from its middle in the same direction.
            let from = edge(shape, middle, (k, s));
            let (mut near, mut far) = (0.0, half * 1.5);
            for _ in 0..12 {
                let d = (near + far) / 2.0;
                let (x, y) = (((k * d).abs() - flat).max(0.0), ((s * d).abs() - flat).max(0.0));
                if x.hypot(y) < round { near = d } else { far = d }
            }
            between(from, (c.0 + k * near, c.1 + s * near), t)
        })
        .collect()
}
fn edge(shape: &[(f32, f32)], from: (f32, f32), way: (f32, f32)) -> (f32, f32) {
    let cross = |a: (f32, f32), b: (f32, f32)| a.0 * b.1 - a.1 * b.0;
    let mut best = 0.0f32;
    for (a, b) in around(shape) {
        let (side, to) = ((b.0 - a.0, b.1 - a.1), (a.0 - from.0, a.1 - from.1));
        let d = cross(way, side);
        if d.abs() > 1e-6 {
            let (far, on) = (cross(to, side) / d, cross(to, way) / d);
            if far > 0.0 && (-1e-4..=1.0001).contains(&on) {
                best = best.max(far)
            }
        }
    }
    (from.0 + way.0 * best, from.1 + way.1 * best)
}
/// Fills a shape without a hollow, line of the screen after line.
fn fill(p: &mut Painter, shape: &[(f32, f32)], ink: Color) {
    let step = 1.0 / p.scene.scale;
    let (top, foot) = shape.iter().fold((f32::MAX, f32::MIN), |(a, b), q| (a.min(q.1), b.max(q.1)));
    let mut y = (top / step).floor() * step;
    while y < foot {
        let mid = (y + step / 2.0).clamp(top, foot);
        let (mut left, mut right) = (f32::MAX, f32::MIN);
        for (a, b) in around(shape) {
            if (a.1 <= mid) != (b.1 <= mid) {
                let x = mix(a.0, b.0, (mid - a.1) / (b.1 - a.1));
                (left, right) = (left.min(x), right.max(x))
            }
        }
        if right > left {
            p.scene.fill(Rect::new(left, y, right - left, step), ink)
        }
        y += step
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pen_goes_round_and_the_shape_becomes_the_button() {
        let shape = wedge(&|x, y| (x, y));
        assert!(far(along(&shape, 0.0), (40.0, 50.0)) < 0.1 && far(along(&shape, 1.0), (40.0, 50.0)) < 0.1);
        let to = Rect::new(100.0, 100.0, 44.0, 44.0);
        let turned = turn(&shape, to, 1.0);
        assert!(turned.iter().all(|q| to.grown(0.1).holds(q.0, q.1)));
        // Its corners are round.
        assert!(turned.iter().all(|q| far(*q, (100.0, 100.0)) > 4.0));
        let half = turn(&shape, to, 0.5);
        assert!(half.iter().all(|q| q.0.is_finite() && q.1.is_finite()));
    }

    #[test]
    fn the_sound_strikes_with_the_mark() {
        assert!((SOUND.len() as f32 / 4.0 / SOUND_RATE as f32 - (OVER + ENDS)).abs() < 0.12);
        // The loudest jump between two twentieths of a second.
        let all: Vec<f32> = SOUND.chunks_exact(4).map(|s| i16::from_le_bytes([s[0], s[1]]) as f32).collect();
        let loud: Vec<f32> = all.chunks(1600).map(|c| c.iter().map(|s| s * s).sum::<f32>().sqrt()).collect();
        let at = (1..loud.len()).max_by(|a, b| (loud[*a] - loud[a - 1]).total_cmp(&(loud[*b] - loud[b - 1]))).unwrap();
        assert!((at as f32 * 0.05 - STRIKES).abs() < 0.06, "{at}");
    }
}
