// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How the stroke of a vector swells along its path, and the brush it is drawn with, in the settings of the
//! strokes. `kalka_edit` draws them; each choice here is a picture of what it does.
use super::bits::*;
use super::write::{Act, BrushPart, Prop};
use crate::t;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Look, bx, txt};
use kalka_vector::{Brush, Cap, Corner, Loop, Path, Pen, Profile, Pt, Seg, Swell, Tip, brushed, swollen};

const BRUSHES: [(Tip, &str); 8] = [
    (Tip::Calligraphy, "Calligraphy"),
    (Tip::Ink, "Ink"),
    (Tip::Ribbon, "Ribbon"),
    (Tip::Strands, "Strands"),
    (Tip::Dots, "Dots"),
    (Tip::Stars, "Stars"),
    (Tip::Leaves, "Leaves"),
    (Tip::Confetti, "Confetti"),
];
fn name_of(p: Profile) -> &'static str {
    match p {
        Profile::Uniform => "Uniform",
        Profile::Wedge => "Wedge",
        Profile::Taper => "Taper",
        Profile::Eye => "Eye",
        Profile::Rounded => "Rounded",
        Profile::Pinch => "Pinch",
    }
}

/// How wide and high the pictures are, and how wide the strokes below are drawn.
const W: f32 = 60.0;
const H: f32 = 32.0;
const DRAWN: f32 = 52.0;

/// A stroke across its picture, in physical pixels: `side` is how wide the picture is there.
fn picture(side: f32, p: Profile, b: Option<Tip>) -> kalka_gfx::Path {
    let k = f64::from(side / DRAWN);
    let at = |x: f64, y: f64| Pt { x: x * k, y: y * k };
    let curve = |a, b, c, d| Seg { a, b, c, d, line: false };
    let straight = Seg::line(at(8.0, 14.0), at(44.0, 14.0));
    let wave = vec![curve(at(8.0, 16.0), at(17.0, 5.0), at(22.0, 8.0), at(26.0, 14.0)), curve(at(26.0, 14.0), at(30.0, 20.0), at(36.0, 22.0), at(44.0, 11.0))];
    let path = Path { loops: vec![Loop { segs: if b.is_some() { wave } else { vec![straight] }, closed: false }] };
    let pen = |width: f64| Pen { width: width * k, cap: Cap::Butt, corner: Corner::Round, miter: 4.0 };
    let widths = Swell::new(&p.widths());
    let covers = match b {
        Some(tip) => brushed(&path, &Brush { gap: if tip.scatters() { 1.6 } else { 0.0 }, ..Brush::new(tip) }, &widths, pen(if tip.scatters() { 4.5 } else { 6.0 })),
        None => swollen(&path, &widths, pen(if p == Profile::Uniform { 2.0 } else { 8.0 })),
    };
    let mut out = kalka_gfx::Path::default();
    for l in covers.loops {
        let Some(first) = l.segs.first() else { continue };
        out.move_to(first.a.x as f32, first.a.y as f32);
        for s in &l.segs {
            if s.line { out.line_to(s.d.x as f32, s.d.y as f32) } else { out.curve_to(s.b.x as f32, s.b.y as f32, s.c.x as f32, s.c.y as f32, s.d.x as f32, s.d.y as f32) }
        }
        out.close()
    }
    out
}
fn tile(ui: &mut U, tip: &'static str, look: (Profile, Option<Tip>), on: bool, a: Act) {
    // No icon has a number that high.
    let key = 0x5353_0000 + look.0 as u64 + look.1.map_or(0, |b| 16 + b as u64);
    ui.stack(tip, bx().size(W, H).round(6.0).bg(if on { PILL } else { FIELD }).hover(FIELD_HOVER).border(if on { ACCENT } else { kalka_ui::Ink::CLEAR }), |ui| {
        let ink = if on || ui.hot() { INK } else { INK_MUTED };
        ui.paint("stroke", bx().size(W, H), move |p, r| {
            let color = ink.of(p.light);
            p.text.drawing(p.scene, key, r, color, |side| picture(side, look.0, look.1))
        });
    })
    .tip(t(tip), "")
    .on_click(act(a));
}

/// The profiles and the brushes, and what the brush chosen can be told.
pub fn view(ui: &mut U, c: Cards) {
    let grid = |ui: &mut U, body: &mut dyn FnMut(&mut U)| {
        ui.row("grid", bx().fill_w().gap(6.0).wrap(6.0), |ui| body(ui));
    };
    let now = c.s.brush.flatten();
    ui.col("profiles", bx().fill_w().gap(4.0), |ui| {
        label(ui, "Width profile");
        grid(ui, &mut |ui| {
            for p in Profile::ALL {
                tile(ui, name_of(p), (p, None), c.s.profile == Some(Some(p)), Act::Profile(p))
            }
        });
        if c.s.profile == Some(None) {
            ui.text(t("This stroke has widths of its own."), txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
        }
    });
    ui.col("brushes", bx().fill_w().gap(4.0), |ui| {
        ui.row("head", bx().fill_w().h(18.0).mid(), |ui| {
            ui.text(t("Brush"), txt(12.0).line(18.0).color(INK_MUTED).fill());
            if c.s.brush != Some(None) {
                ui.row("plain", bx().h(18.0).mid(), |ui| {
                    ui.text(t("Remove"), txt(12.0).line(18.0).color(if ui.hot() { INK } else { INK_MUTED }));
                })
                .on_click(act(Act::Brush(None)));
            }
        });
        grid(ui, &mut |ui| {
            for (tip, name) in BRUSHES {
                tile(ui, name, (Profile::Uniform, Some(tip)), now.is_some_and(|b| b.tip == tip), Act::Brush(Some(tip)))
            }
        })
    });
    let Some(b) = now else { return };
    if !b.tip.scatters() {
        return super::paints::switch(ui, "Reverse direction", b.reverse, act(Act::BrushBack));
    }
    let percent = Look { unit: "%", ..Look::default() };
    let one = |ui: &mut U, name: &'static str, p: BrushPart, look: Look| under(ui, name, |ui| number(ui, c, Prop::Brush(p), look));
    line(ui, "spread", |ui| {
        one(ui, "Gap", BrushPart::Gap, percent);
        one(ui, "Wiggle", BrushPart::Wiggle, percent)
    });
    line(ui, "jitter", |ui| {
        one(ui, "Size jitter", BrushPart::Size, percent);
        one(ui, "Angle jitter", BrushPart::Angle, percent)
    });
    line(ui, "turn", |ui| {
        one(ui, "Rotation", BrushPart::Turn, Look { unit: "°", ..Look::default() });
        ui.row("shuffle", bx().fill_w().h(50.0).pads(0.0, 22.0, 0.0, 0.0), |ui| {
            ui.row("b", bx().fill_w().h(28.0).center().gap(6.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.icon(Icon::Refresh, 12.0, INK_MUTED);
                ui.text(t("Shuffle"), txt(13.0));
            })
            .on_click(act(Act::BrushSeed));
        });
    })
}
