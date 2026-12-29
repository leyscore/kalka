// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The sky of kalka.design, where the opening goes on: the first question is asked in it. It lifts from the window
//! behind, as a curtain.
use kalka_ui::{Color, Float, Painter, Rect, Ui, bx};

/// From the top.
const SKY: [Color; 3] = [Color(0x1c2f9cff), Color(0x2f5beaff), Color(0xb4c8fbff)];
/// Where the middle colour stands.
const MIDDLE: f32 = 0.52;
/// Under its edge while it lifts, it is only haze.
const HAZE: f32 = 260.0;
/// Between the dots a cloud is made of.
const DOTS: f32 = 7.0;
/// Balls that make a cloud: where each is and how large, for a cloud that is 1 wide.
const PUFFS: [[(f32, f32, f32); 5]; 2] =
    [[(0.18, 0.36, 0.17), (0.36, 0.24, 0.21), (0.56, 0.28, 0.2), (0.76, 0.36, 0.17), (0.5, 0.42, 0.2)], [(0.16, 0.38, 0.15), (0.32, 0.32, 0.18), (0.6, 0.22, 0.24), (0.82, 0.36, 0.16), (0.48, 0.42, 0.18)]];
/// Each cloud: its middle in the window, how wide, which one, how far it goes in a second.
const CLOUDS: [(f32, f32, f32, usize, f32); 6] =
    [(0.13, 0.2, 190.0, 0, 2.6), (0.66, 0.1, 230.0, 1, 2.0), (0.9, 0.27, 170.0, 0, 3.0), (0.07, 0.8, 420.0, 1, 4.6), (0.94, 0.78, 460.0, 0, 5.2), (0.5, 1.02, 520.0, 1, 3.8)];

/// The same before dawn.
const NIGHT: [Color; 3] = [Color(0x0b0e20ff), Color(0x141b40ff), Color(0x27336bff)];
/// Between the dots of the wave, and how far it goes in its first second, in points.
const RIPPLES: f32 = 15.0;
const PACE: f32 = 1500.0;

/// What the opening does to it.
pub struct Air {
    /// 0 is the night, 1 the day.
    pub dawn: f32,
    /// How far under their place the clouds still are.
    pub rise: f32,
    /// Dots light up in a ring that opens, since so long, from there.
    pub wave: Option<(f32, (f32, f32))>,
}
impl Default for Air {
    fn default() -> Air {
        Air { dawn: 1.0, rise: 0.0, wave: None }
    }
}
impl Air {
    /// How much of the wave is there.
    fn lit(&self, x: f32, y: f32) -> f32 {
        let Some((since, from)) = self.wave else { return 0.0 };
        let (far, at) = ((x - from.0).hypot(y - from.1), PACE * since.powf(0.8));
        let band = 110.0 + at * 0.3;
        let off = (far - at) / band;
        // Sharp in front, long behind.
        let ring = if off > 0.0 { (1.0 - off * 3.0).max(0.0) } else { (1.0 + off).max(0.0) };
        ring.powf(1.5) * (1.0 - since / 1.3).max(0.0)
    }
}

pub fn mixed(a: Color, b: Color, t: f32) -> Color {
    let of = |s: u32| ((a.0 >> s & 255) as f32 + ((b.0 >> s & 255) as f32 - (a.0 >> s & 255) as f32) * t.clamp(0.0, 1.0)).round() as u32;
    Color(of(24) << 24 | of(16) << 16 | of(8) << 8 | of(0))
}

/// `up` of it is gone. `time` moves the clouds.
pub fn view<M: Clone + 'static>(ui: &mut Ui<'_, M>, up: f32, time: f32, air: Air) {
    let (w, h) = ui.window();
    let gone = up * (h + HAZE);
    let sky: [Color; 3] = std::array::from_fn(|i| mixed(NIGHT[i], SKY[i], air.dawn));
    ui.paint("sky", bx().size(w, h).float(Float::At(0.0, 0.0)), move |p, all| {
        let r = all.moved(0.0, -gone);
        let mid = (h * MIDDLE).round();
        let square = [0.0; 4];
        p.scene.gradient(Rect { h: mid, ..r }, square, (sky[0], sky[1]), 0.0, Color::CLEAR);
        p.scene.gradient(Rect::new(r.x, r.y + mid, w, h - mid), square, (sky[1], sky[2]), 0.0, Color::CLEAR);
        if up > 0.0 {
            p.scene.gradient(Rect::new(r.x, r.y + h, w, HAZE), square, (SKY[2], SKY[2].fade(0.0)), 0.0, Color::CLEAR)
        }
        let night = (1.0 - air.dawn * 1.8).max(0.0);
        if night > 0.0 {
            stars(p, r, night, time)
        }
        if air.wave.is_some() {
            for j in 0..(h / RIPPLES) as usize + 1 {
                for i in 0..(w / RIPPLES) as usize + 1 {
                    let (x, y) = ((i as f32 + 0.5) * RIPPLES, (j as f32 + 0.5) * RIPPLES);
                    let lit = air.lit(x, y);
                    if lit > 0.02 {
                        let side = 1.5 + lit * 5.5;
                        p.scene.rounded(Rect::new(r.x + x - side / 2.0, r.y + y - side / 2.0, side, side), [side / 2.0; 4], Color::WHITE.fade(lit * 0.75), 0.0, Color::CLEAR)
                    }
                }
            }
        }
        for (x, y, wide, which, pace) in CLOUDS {
            let far = (time * pace + x * w + wide) % (w + wide * 2.0) - wide;
            cloud(p, (r.x + far - wide / 2.0, r.y + y * h - wide * 0.3 + air.rise * (h * 0.5 + wide * 1.6)), wide, &PUFFS[which], 0.25 + 0.75 * air.dawn, &air)
        }
    });
}

fn stars(p: &mut Painter, r: Rect, night: f32, time: f32) {
    for i in 0..70u32 {
        // Anywhere, and always there.
        let of = |k: u32| (i.wrapping_add(7).wrapping_mul(k) ^ (i * i).wrapping_mul(2_654_435)) % 1009;
        let (x, y, kind) = (of(7919) as f32 / 1009.0, of(104_729) as f32 / 1009.0, of(1301) as f32 / 1009.0);
        let blink = 0.7 + 0.3 * (time * (1.0 + kind * 2.0) + kind * 40.0).sin();
        let side = if kind > 0.88 { 4.4 } else { 1.8 + kind * 1.4 };
        p.scene.rounded(Rect::new(r.x + x * r.w, r.y + y * y.sqrt() * r.h * 0.9, side, side), [side / 2.0; 4], Color::WHITE.fade(night * blink * (0.5 + kind * 0.5)), 0.0, Color::CLEAR)
    }
}

fn cloud(p: &mut Painter, at: (f32, f32), wide: f32, puffs: &[(f32, f32, f32)], seen: f32, air: &Air) {
    let (across, down) = ((wide / DOTS) as usize, (wide * 0.56 / DOTS) as usize);
    for j in 0..down {
        // Flat underneath.
        let foot = ((down - j) as f32 / down as f32 * 4.0).min(1.0);
        for i in 0..across {
            let (x, y) = (i as f32 * DOTS / wide, j as f32 * DOTS / wide);
            let thick = puffs.iter().map(|b| 1.0 - (x - b.0).hypot(y - b.1) / b.2).fold(0.0, f32::max) * foot;
            if thick > 0.04 {
                let (x, y) = (at.0 + i as f32 * DOTS, at.1 + j as f32 * DOTS);
                let lit = if air.wave.is_some() { air.lit(x, y) } else { 0.0 };
                let side = 1.6 + (thick * 6.0).min(1.0) * 3.0 + lit * 2.2;
                let to = Rect::new(x - side / 2.0, y - side / 2.0, side, side);
                p.scene.rounded(to, [side / 2.0; 4], Color::WHITE.fade(((0.22 + (thick * 2.2).min(1.0) * 0.5) * seen + lit * 0.4).min(1.0)), 0.0, Color::CLEAR)
            }
        }
    }
}
