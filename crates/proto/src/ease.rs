// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a move speeds up and slows down.
use crate::words;
use kalka_style::props::{Members, num, num_of, text_of};
use serde_json::{Value, json};

words! {
    Kind {
        In "EASE_IN" "Ease in",
        Out "EASE_OUT" "Ease out",
        InOut "EASE_IN_AND_OUT" "Ease in and out",
        Linear "LINEAR" "Linear",
        InBack "EASE_IN_BACK" "Ease in back",
        OutBack "EASE_OUT_BACK" "Ease out back",
        InOutBack "EASE_IN_AND_OUT_BACK" "Ease in and out back",
        Curve "CUSTOM_CUBIC_BEZIER" "Custom bezier",
        Gentle "GENTLE" "Gentle",
        Quick "QUICK" "Quick",
        Bouncy "BOUNCY" "Bouncy",
        Slow "SLOW" "Slow",
        Spring "CUSTOM_SPRING" "Custom spring",
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Ease {
    pub kind: Kind,
    /// Of a curve made by hand: x1, y1, x2, y2. Of a spring: mass, stiffness, damping, first speed.
    pub by_hand: [f32; 4],
}

impl Ease {
    pub const OUT: Ease = Ease::of(Kind::Out);
    pub const fn of(kind: Kind) -> Ease {
        Ease { kind, by_hand: [0.0; 4] }
    }
    pub fn is_spring(self) -> bool {
        matches!(self.kind, Kind::Gentle | Kind::Quick | Kind::Bouncy | Kind::Slow | Kind::Spring)
    }
    /// The curve it follows; ease out for a spring.
    pub fn curve(self) -> [f32; 4] {
        match self.kind {
            Kind::In => [0.42, 0.0, 1.0, 1.0],
            Kind::InOut => [0.42, 0.0, 0.58, 1.0],
            Kind::Linear => [0.0, 0.0, 1.0, 1.0],
            Kind::InBack => [0.3, -0.05, 0.7, -0.5],
            Kind::OutBack => [0.45, 1.45, 0.8, 1.0],
            Kind::InOutBack => [0.7, -0.4, 0.4, 1.4],
            Kind::Curve => self.by_hand,
            _ => [0.0, 0.0, 0.58, 1.0],
        }
    }
    /// The spring it follows; gentle for a curve.
    pub fn spring(self) -> [f32; 4] {
        match self.kind {
            Kind::Quick => [1.0, 300.0, 20.0, 0.0],
            Kind::Bouncy => [1.0, 600.0, 15.0, 0.0],
            Kind::Slow => [1.0, 80.0, 20.0, 0.0],
            Kind::Spring => self.by_hand,
            _ => [1.0, 100.0, 15.0, 0.0],
        }
    }
    /// Another kind; one made by hand starts from what there was.
    pub fn become_a(self, kind: Kind) -> Ease {
        let by_hand = match kind {
            Kind::Curve => self.curve(),
            Kind::Spring => self.spring(),
            _ => [0.0; 4],
        };
        Ease { kind, by_hand }
    }

    pub(crate) fn read(m: &Members) -> Ease {
        let kind = Kind::of(text_of(m, "type")).unwrap_or(Kind::Out);
        let part = |key: &str, names: [&str; 4], other: [f32; 4]| {
            let of = m.get(key).and_then(Value::as_object);
            std::array::from_fn(|i| of.map_or(other[i], |o| num_of(o.get(names[i]), other[i])))
        };
        let by_hand = match kind {
            Kind::Curve => part("bezier", ["x1", "y1", "x2", "y2"], [0.0, 0.0, 0.58, 1.0]),
            Kind::Spring => part("spring", ["mass", "stiffness", "damping", "initialVelocity"], [1.0, 100.0, 15.0, 0.0]),
            _ => [0.0; 4],
        };
        Ease { kind, by_hand }
    }
    pub(crate) fn json(self) -> Value {
        let [a, b, c, d] = self.by_hand.map(num);
        let curve = (self.kind == Kind::Curve).then(|| json!({"x1": a, "x2": c, "y1": b, "y2": d}));
        let spring = (self.kind == Kind::Spring).then(|| {
            let mut m = json!({"damping": c, "mass": a, "stiffness": b});
            if self.by_hand[3] != 0.0 {
                m = json!({"damping": c, "initialVelocity": d, "mass": a, "stiffness": b})
            }
            m
        });
        json!({"bezier": curve, "spring": spring, "type": self.kind.word()})
    }
}

/// A CSS `cubic-bezier` at `x`, from 0 to 1.
pub fn curve_at([x1, y1, x2, y2]: [f32; 4], x: f32) -> f32 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let along = |a: f32, b: f32, t: f32| {
        let u = 1.0 - t;
        3.0 * u * u * t * a + 3.0 * u * t * t * b + t * t * t
    };
    // Always between two points that go up, so halving never misses, even where the curve stands still.
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..24 {
        let mid = (lo + hi) / 2.0;
        if along(x1, x2, mid) < x { lo = mid } else { hi = mid }
    }
    along(y1, y2, (lo + hi) / 2.0)
}

/// How often a spring's way is noted.
const STEP: f32 = 1.0 / 120.0;
/// The longest a spring goes on.
const LONGEST: f32 = 4.0;

/// An ease ready to be played.
pub struct Run {
    ease: Ease,
    /// A spring's way, worked out once.
    way: Vec<f32>,
    pub seconds: f32,
}
impl Run {
    /// A spring lasts as long as it needs, whatever `seconds` says.
    pub fn new(ease: Ease, seconds: f32) -> Run {
        if !ease.is_spring() {
            return Run { ease, way: vec![], seconds: seconds.max(0.0) };
        }
        let way = swing(ease.spring());
        let seconds = way.len() as f32 * STEP;
        Run { ease, way, seconds }
    }
    /// How far it is: 0 at first and 1 in the end, sometimes past them between.
    pub fn at(&self, seconds: f32) -> f32 {
        if seconds >= self.seconds {
            return 1.0;
        }
        if self.way.is_empty() {
            return curve_at(self.ease.curve(), seconds / self.seconds);
        }
        let i = (seconds / STEP).max(0.0);
        let n = i as usize;
        let from = if n == 0 { 0.0 } else { self.way[n - 1] };
        from + (self.way[n.min(self.way.len() - 1)] - from) * i.fract()
    }
    /// The way as a `transition` writes it.
    pub fn css(&self) -> String {
        if self.way.is_empty() {
            let [a, b, c, d] = self.ease.curve();
            return format!("cubic-bezier({a}, {b}, {c}, {d})");
        }
        const PARTS: usize = 40;
        let all: Vec<String> = (0..=PARTS).map(|i| ((self.at(self.seconds * i as f32 / PARTS as f32) * 1000.0).round() / 1000.0).to_string()).collect();
        format!("linear({})", all.join(", "))
    }
}
fn swing([mass, stiffness, damping, first]: [f32; 4]) -> Vec<f32> {
    let (mut out, mut at, mut speed, mut still) = (vec![], 0.0f32, first, 0);
    while out.len() < (LONGEST / STEP) as usize && still <= 6 {
        speed += (stiffness * (1.0 - at) - damping * speed) / mass.max(0.01) * STEP;
        at += speed * STEP;
        // Numbers typed by hand can throw it out of sight.
        if !at.is_finite() || at.abs() > 100.0 {
            break;
        }
        out.push(at);
        still = if (at - 1.0).abs() < 0.001 && speed.abs() < 0.01 { still + 1 } else { 0 }
    }
    out.push(1.0);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_start_and_end_where_they_should() {
        for k in Kind::ALL {
            let r = Run::new(Ease::OUT.become_a(*k), 0.3);
            assert_eq!((r.at(0.0), r.at(r.seconds), r.at(99.0)), (0.0, 1.0, 1.0), "{k:?}")
        }
        let mid = Run::new(Ease::OUT, 0.3).at(0.15);
        assert!(mid > 0.65 && mid < 0.72, "{mid}");
        let quick = Run::new(Ease::of(Kind::Quick), 0.3);
        assert!(quick.seconds > 0.4 && quick.seconds < 1.5 && quick.way.iter().any(|x| *x > 1.0));
        let wild = Run::new(Ease { kind: Kind::Spring, by_hand: [0.0, 1e9, -5.0, 1e9] }, 0.0);
        assert!((0..400).all(|i| wild.at(i as f32 * STEP).is_finite()))
    }
}
