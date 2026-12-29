// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How something went, at a glance: a white sign that a pen draws on a disc full of its colour.
use crate::theme::ACCENT;
use crate::tree::bx;
use crate::ui::{Painter, Ui};
use crate::{Ink, Path, Rect};
use kalka_gfx::Color;
use std::hash::Hash;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sign {
    /// A tick on green.
    Done,
    /// An exclamation mark on red.
    Wrong,
    /// An i on blue: something to know.
    Hint,
    /// An exclamation mark on orange: the person is to choose.
    Asks,
}

impl Sign {
    /// True colours, that white is read on.
    pub fn ground(self) -> Ink {
        match self {
            Sign::Done => Ink::new(0x20a958, 0x1a9f50),
            Sign::Wrong => Ink::new(0xe5484d, 0xd93a40),
            Sign::Hint => ACCENT,
            Sign::Asks => Ink::new(0xd9860a, 0xcf7c05),
        }
    }
    /// The part of the sign that the pen has drawn, for a disc of `side`.
    fn written(self, part: f32, side: f32) -> Path {
        let k = side / 20.0;
        let width = 1.9 * k;
        // A line from the top down, then the dot.
        let post = |top: f32, dot: f32| {
            let mut p = Path::stroke(&[(10.0 * k, top * k), (10.0 * k, (top + 5.2 * (part / 0.7).min(1.0)) * k)], width);
            if part > 0.7 {
                p.add(Path::stroke(&[(10.0 * k, dot * k)], 2.3 * k * (part - 0.7) / 0.3))
            }
            p
        };
        match self {
            Sign::Hint => post(9.2, 5.8),
            Sign::Wrong | Sign::Asks => post(5.6, 14.2),
            Sign::Done => {
                let (a, b, c) = ((6.1, 10.4), (8.9, 13.1), (14.0, 7.5));
                // The short side is a third of the way.
                let to = |a: (f32, f32), b: (f32, f32), t: f32| ((a.0 + (b.0 - a.0) * t) * k, (a.1 + (b.1 - a.1) * t) * k);
                let mut points = vec![to(a, b, 0.0), to(a, b, (part / 0.34).min(1.0))];
                if part > 0.34 {
                    points.push(to(b, c, (part - 0.34) / 0.66))
                }
                Path::stroke(&points, width)
            }
        }
    }
}

impl Painter<'_> {
    /// The white of a sign alone, as far as the pen has come.
    pub fn sign(&mut self, sign: Sign, r: Rect, alpha: f32, part: f32) {
        self.written(sign, r, Color::WHITE.fade(alpha), part)
    }
    /// A tick of another colour, without its disc.
    pub fn tick(&mut self, r: Rect, ink: Ink, part: f32) {
        self.written(Sign::Done, r, ink.of(self.light), part)
    }
    fn written(&mut self, sign: Sign, r: Rect, color: Color, part: f32) {
        // In steps, each drawn once and kept.
        let step = (part.min(1.0) * 24.0).round();
        if step > 0.0 {
            let id = 0x7ec_0000 + ((sign as u64) << 8) + step as u64;
            self.text.drawing(self.scene, id, r, color, |px| sign.written(step / 24.0, px))
        }
    }
}

impl<'a, M: Clone + 'static> Ui<'a, M> {
    /// The sign as it comes: `alpha` is how much of it is there, `drawn` how far its drawing went, both up to 1.
    pub fn sign(&mut self, key: impl Hash, sign: Sign, side: f32, alpha: f32, drawn: f32) {
        self.paint(key, bx().size(side, side), move |p, r| {
            // The disc grows a little too far and comes back; the white line starts before it is still.
            let disc = (drawn * 1.5).min(1.0);
            let half = side / 2.0 * (0.4 + 0.6 * disc + 0.14 * (disc * std::f32::consts::PI).sin());
            let (x, y) = (r.x + side / 2.0, r.y + side / 2.0);
            p.round(Rect::new(x - half, y - half, half * 2.0, half * 2.0), half, sign.ground().fade(alpha * disc));
            p.sign(sign, r, alpha, (drawn - 0.45) / 0.55)
        });
    }
    /// The same, that draws itself the first time it is in sight.
    pub fn sign_drawn(&mut self, key: &str, sign: Sign, side: f32) {
        let drawn = self.comes((key, "drawn"), 0.8);
        self.sign(key, sign, side, 1.0, drawn)
    }
}
