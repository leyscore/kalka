// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document as the folder it is: a back with its tab, the sheets inside, and a front with the name. The
//! paper takes the main colour of the design. Pointed at, the front leans forward and the sheet comes up.
use super::look;
use super::shelf::Cover;
use kalka_gfx::Line;
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Color, Float, Icon, Path, Rect, Ui, bx};

/// The colour of a design's folder: how strong it is and its hue, in OKLCH. No strength is grey.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Tint {
    chroma: f32,
    hue: f32,
}

/// Hues this many degrees apart are one colour, and below this strength a pixel is a grey.
const STEP: f32 = 30.0;
const GREY: f32 = 0.04;

impl Tint {
    /// The colour a picture shows most, from its pixels.
    pub fn of(rgba: &[u8]) -> Tint {
        // For each step of the wheel: how much, and the direction of its hues, so that 350 and 10 meet at 0.
        let mut wheel = [(0.0f32, 0.0f32, 0.0f32); (360.0 / STEP) as usize];
        // A few hundred pixels say it.
        let every = (rgba.len() / 4 / 900).max(1);
        let (mut all, mut seen) = (0.0, 0.0);
        for p in rgba.chunks_exact(4).step_by(every) {
            seen += 1.0;
            let (a, b) = chroma_of(p);
            let c = a.hypot(b);
            if c < GREY {
                continue;
            }
            let part = &mut wheel[(b.atan2(a).to_degrees().rem_euclid(360.0) / STEP) as usize % (360.0 / STEP) as usize];
            *part = (part.0 + c, part.1 + a, part.2 + b);
            all += c
        }
        let Some(most) = wheel.iter().max_by(|a, b| a.0.total_cmp(&b.0)).filter(|m| m.0 > 0.0) else { return Tint::default() };
        // A few coloured pixels on a grey page tint its folder a little, a coloured page fully.
        Tint { chroma: (all / seen * 1.6).min(look::STRONGEST), hue: most.2.atan2(most.1).to_degrees().rem_euclid(360.0) }
    }
    /// At these lightnesses, of the dark theme and of the light one.
    fn at(self, light: (f32, f32)) -> Ink {
        let of = |l: f32| Color(Rgba::parse(&format!("oklch({l} {} {})", self.chroma, self.hue)).unwrap_or(Rgba::BLACK).bits());
        Ink { dark: of(light.0), light: of(light.1) }
    }
}

/// `a` and `b` of OKLab, after Björn Ottosson's matrices.
fn chroma_of(p: &[u8]) -> (f32, f32) {
    let line = |v: u8| {
        let v = v as f32 / 255.0;
        if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    };
    let (r, g, b) = (line(p[0]), line(p[1]), line(p[2]));
    let l = (0.41222147 * r + 0.53633254 * g + 0.051445995 * b).cbrt();
    let m = (0.2119035 * r + 0.6806995 * g + 0.10739696 * b).cbrt();
    let s = (0.08830246 * r + 0.28171884 * g + 0.6299787 * b).cbrt();
    (1.9779985 * l - 2.4285922 * m + 0.4505937 * s, 0.025904037 * l + 0.78277177 * m - 0.80867577 * s)
}

/// The tab, on a square as wide as it: it goes down to the back in a soft curve.
fn tab(side: f32) -> Path {
    let k = side / look::TAB.0;
    let mut p = Path::default();
    p.move_to(0.0, 15.0 * k);
    p.line_to(0.0, 10.0 * k);
    p.curve_to(0.0, 4.5 * k, 4.5 * k, 0.0, 10.0 * k, 0.0);
    p.line_to(76.0 * k, 0.0);
    p.curve_to(82.0 * k, 0.0, 84.5 * k, 2.5 * k, 88.0 * k, 7.0 * k);
    p.curve_to(91.5 * k, 11.5 * k, 95.0 * k, 14.0 * k, 104.0 * k, 14.0 * k);
    p.line_to(104.0 * k, 15.0 * k);
    p.close();
    p
}
/// Above the numbers of the icons and of the marks, which are kept in the same place.
const TAB: u64 = 4 << 32;

/// Room around the folder for what comes out of it.
const OUT: f32 = 12.0;

/// The document a question is about, coming out of its folder: the picture of `ui.question`.
pub fn asked(k: &crate::Kalka, ui: &mut Ui<crate::Msg>, path: Option<&std::path::Path>) {
    const W: f32 = 176.0;
    let cover = path.and_then(|p| k.home.shelf.of(p));
    // Closed for a moment, then it opens.
    let since = ui.since("asked").unwrap_or(1.0);
    if since < 0.18 {
        ui.again_in(0.0)
    }
    ui.stack("folder", bx().size(W, (W * look::FOLDER).round()).float(Float::At(112.0, 26.0)), |ui| view(ui, W, since >= 0.18, cover));
}

pub(super) fn view(ui: &mut Ui<crate::Msg>, w: f32, hot: bool, cover: Option<&Cover>) {
    let open = ui.ease("open", if hot { 1.0 } else { 0.0 }, look::OPENS_IN);
    let h = (w * look::FOLDER).round();
    let tint = cover.map(|c| c.tint).unwrap_or_default();
    let picture = cover.and_then(Cover::picture);
    let (back, front) = (tint.at(look::BACK_LIGHT), tint.at(look::FRONT_LIGHT));
    ui.paint("folder", bx().size(w + OUT * 2.0, h + OUT * 2.0).float(Float::At(-OUT, -OUT)), move |p, r| {
        let (x, y) = (r.x + OUT, r.y + OUT);
        let round = look::FOLDER_ROUND;
        let light = p.light;
        p.text.drawing(p.scene, TAB, Rect::new(x, y, look::TAB.0, look::TAB.0), back.of(light), tab);
        p.scene.rounded(Rect::new(x, y + 14.0, w, h - 14.0), [0.0, round, round, round], back.of(light), 0.0, Color::CLEAR);

        // An empty sheet behind, a little askew: a line as thick as it is high can lean.
        let lean = (1.5 + 1.5 * open).to_radians();
        let (sw, sh) = (w - 32.0, h * 0.5);
        let (cx, cy) = (x + w / 2.0, y + 24.0 + sh / 2.0 - 7.0 * open);
        let (dx, dy) = (lean.cos() * sw / 2.0, -lean.sin() * sw / 2.0);
        p.scene.line((cx - dx, cy - dy), (cx + dx, cy + dy), Line { width: sh, color: SPARE.of(light), dash: (0.0, 0.0) });

        let sheet = Rect::new(x + 12.0, y + 28.0 - look::RISE * open, w - 24.0, ((w - 24.0) * 10.0 / 16.0).round());
        p.scene.shadow(sheet.moved(0.0, 1.0), 6.0, 3.0, Color::BLACK.fade(0.22));
        p.round(sheet, 6.0, SHEET);
        match picture {
            Some(i) => p.scene.image(sheet, i, 6.0, 1.0),
            None => p.icon(Icon::Picture, Rect::new(sheet.x + sheet.w / 2.0 - 12.0, sheet.y + (h - look::FRONT - 28.0) / 2.0 - 12.0, 24.0, 24.0), SHEET_MARK),
        }

        // Leaning towards the eye, the front is shorter and its top is wider.
        let (top, wider) = leans(w, open * look::LEAN);
        let all = Rect::new(x, y + h - top, w, top);
        p.scene.shadow(Rect::new(all.x, all.y - 3.0, all.w, 24.0), round, 10.0, Color::BLACK.fade(0.14));
        let color = front.of(light);
        if wider > 0.2 {
            let brim = Rect::new(x - wider, all.y, w + wider * 2.0, round + 0.5);
            p.scene.rounded(brim, [round, round, 0.0, 0.0], color, 0.0, Color::CLEAR);
            // The two slanted sides, over the corners the brim leaves square.
            for side in [-1.0, 1.0] {
                let edge = |out: f32| x + w / 2.0 + side * (w / 2.0 + out - 5.0);
                p.scene.line((edge(wider), all.y + round), (edge(0.0), y + h - round), Line { width: 10.0, color, dash: (0.0, 0.0) })
            }
            p.scene.rounded(Rect::new(x, all.y + round, w, top - round), [0.0, 0.0, round, round], color, 0.0, Color::CLEAR)
        } else {
            p.round(all, round, front)
        }
        p.fill(Rect::new(x - wider + round, all.y, w + (wider - round) * 2.0, 1.0), FOLDER_EDGE);
    });
}

/// How high the front looks once it leans this many degrees, and how much wider its top is on each side,
/// for an eye 900 points away.
fn leans(w: f32, degrees: f32) -> (f32, f32) {
    const EYE: f32 = 900.0;
    let a = degrees.to_radians();
    let near = EYE / (EYE - look::FRONT * a.sin());
    (look::FRONT * a.cos() * near, w / 2.0 * (near - 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_takes_the_main_colour_of_its_design() {
        let page = |c: [u8; 3], share: usize| -> Vec<u8> { (0..1000).flat_map(|i| if i % 10 < share { [c[0], c[1], c[2], 255] } else { [250, 250, 250, 255] }).collect() };
        let grey = Tint::of(&page([128, 128, 128], 10));
        assert_eq!(grey, Tint::default());
        let red = Tint::of(&page([255, 0, 0], 10));
        assert!((red.hue - 29.2).abs() < 1.0 && red.chroma == look::STRONGEST, "{red:?}");
        // Less of it is a paler folder, of the same hue.
        let some = Tint::of(&page([255, 0, 0], 1));
        assert!((some.hue - red.hue).abs() < 1.0 && some.chroma < red.chroma && some.chroma > 0.0, "{some:?}");
        let c = red.at(look::FRONT_LIGHT);
        assert!(c.light.0 >> 24 > c.light.0 >> 8 & 255 && c.dark != c.light);
        assert_eq!(Tint::of(&[]), Tint::default())
    }

    #[test]
    fn the_front_leans_towards_the_eye() {
        assert_eq!(leans(240.0, 0.0), (look::FRONT, 0.0));
        let (h, wider) = leans(240.0, look::LEAN);
        assert!(h < look::FRONT && h > 55.0 && wider > 2.0 && wider < 5.0, "{h} {wider}")
    }
}
