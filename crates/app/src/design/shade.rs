// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The live background of a layer: which one, its colours, its settings and how fast it goes.
use super::bits::*;
use super::paints::{hair, plate};
use super::write::{Act, List, Prop, Spot};
use super::{Msg, Pop};
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, is_void, name};
use kalka_shade::{Preset, Shade, presets};
use kalka_style::{Fill, Rgba};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Ink, Look, Painter, Rect, bx, txt};

const NAME: &str = "Shader";

/// What paints a box of its own, that a background can fill.
pub(super) fn can_have(d: &Doc, id: Id) -> bool {
    let tag = d.node(id).tag();
    matches!(d.attr(id, name::KALKA_TYPE), "" | "frame" | "rectangle" | "section" | "component" | "instance") && !d.is_text_layer(id) && !is_void(tag) && !matches!(tag, "svg" | "video" | "canvas" | "iframe" | "textarea" | "select")
}

pub(super) fn paint_of(c: [f32; 4]) -> Fill {
    let [r, g, b, a] = c;
    Fill { opacity: a, ..Fill::solid(Rgba { r, g, b, a: 1.0 }) }
}
pub(super) fn channels(f: &Fill) -> [f32; 4] {
    let c = f.ink();
    [c.r, c.g, c.b, c.a]
}

/// `lined`: names of empty sections come before; it says so for what follows.
pub fn view(ui: &mut U, c: Cards, lined: bool) -> bool {
    let Some(now) = c.s.shade.as_ref().filter(|_| c.s.count == 1 && c.s.shades == Some(true) && !c.style) else { return lined };
    let Some(shade) = now else {
        if !lined {
            hair(ui, NAME)
        }
        empty(ui, NAME, |ui| small(ui, Icon::Plus, "Add shader", false, act(Act::Shade(presets().next()))));
        return true;
    };
    ui.col(NAME, bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, NAME, |ui| small(ui, Icon::Minus, "Remove shader", false, act(Act::Shade(None))));
        ui.stack("preset", bx().fill_w().h(28.0), |ui| {
            ui.choice("v", t(shade.preset.label()), open(c, Pop::Shades));
            if c.is_open(Pop::Shades) {
                all(ui, c, shade)
            }
        });
        let params = shade.preset.params();
        // Two by two, the speed last.
        for i in (0..=params.len()).step_by(2) {
            line(ui, ("settings", i), |ui| {
                for i in i..i + 2 {
                    match params.get(i) {
                        Some(p) => {
                            let unit = if p.count.is_some() { "" } else { "%" };
                            under(ui, p.label, |ui| number(ui, c, Prop::Shade(i), Look { unit, ..Look::default() }))
                        }
                        None if i == params.len() => under(ui, "Speed", |ui| number(ui, c, Prop::Pace, Look { unit: "%", ..Look::default() })),
                        None => {
                            ui.rect("none", bx().fill_w().h(28.0));
                        }
                    }
                }
            })
        }
        let (n, least, most) = (shade.colors.len(), shade.preset.least_colors(), shade.preset.most_colors());
        ui.row("colors", bx().fill_w().h(24.0).mid(), |ui| {
            label(ui, "Colors");
            ui.push();
            if n < most {
                ends(ui, 1, |ui| small(ui, Icon::Plus, "Add color", false, act(Act::Add(List::Tints))))
            }
        });
        for i in 0..n {
            let x = Spot::new(List::Tints, i);
            let Some(f) = c.s.paint(x) else { continue };
            line(ui, ("color", i), |ui| {
                if c.is_open(Pop::Paint(x)) {
                    super::picker::view(ui, c, x, &f)
                }
                plate(ui, c, x, &f);
                ends(ui, 1, |ui| {
                    if i == 0 && shade.preset.has_ground() {
                        // The others are drawn on it: it stays.
                        ui.row("under", bx().size(24.0, 24.0).center(), |ui| {
                            ui.icon(Icon::Layers, 14.0, INK_FAINT);
                        })
                        .tip(t("Background"), "");
                    } else if n > least {
                        small(ui, Icon::Minus, "Remove color", false, act(Act::Remove(List::Tints, i)))
                    }
                })
            })
        }
    });
    false
}

/// How large a background is drawn for its picture in the list, and how small it is shown there.
const DRAWN: (f32, f32) = (252.0, 168.0);
const SHOWN: (f32, f32) = (84.0, 56.0);

/// All of them, in the colours of this one. The one under the pointer moves, and shows on the canvas.
fn all(ui: &mut U, c: Cards, now: &Shade) {
    let calm = c.k.settings.is_calm(&c.k.own.prefs);
    ui.popover("all", Float::BesideLeft(18.0), bx().w(3.0 * SHOWN.0 + 2.0 * 8.0 + 24.0).pad(12.0).gap(10.0), CLOSE, |ui| {
        let every: Vec<Preset> = presets().collect();
        for (i, three) in every.chunks(3).enumerate() {
            ui.row(i, bx().fill_w().gap(8.0), |ui| {
                for p in three {
                    let (p, on) = (*p, *p == now.preset);
                    let shade = now.turned(p);
                    ui.col(p.name(), bx().w(SHOWN.0).gap(5.0), |ui| {
                        let hot = ui.hot();
                        let time = if hot && !calm { ui.time() as f32 % 3600.0 } else { 4.0 };
                        if hot && !calm && shade.moves() {
                            ui.again_in(0.0)
                        }
                        ui.paint("picture", bx().size(SHOWN.0, SHOWN.1), move |painter, r| picture(painter, r, &shade, time, on));
                        ui.text(t(p.label()), txt(11.0).line(14.0).color(if on || hot { INK } else { INK_MUTED }).fill());
                    })
                    .on_hover(move |on| msg(Msg::TryShade(p, on)))
                    .on_click(act(Act::Shade(Some(p))));
                }
            });
        }
    });
}

fn picture(p: &mut Painter, r: Rect, shade: &Shade, time: f32, on: bool) {
    let k = SHOWN.0 / DRAWN.0;
    p.round(r, 6.0, FIELD);
    p.scene.ground(&shade.ground(DRAWN, time), kalka_gfx::Spot { to: [k, 0.0, 0.0, k, r.x, r.y], radii: [6.0 / k; 4], cut: None });
    let mut ring = |r: Rect, radius: f32, w: f32, c: Ink| p.scene.rounded(r, [radius; 4], kalka_ui::Color::CLEAR, w, c.of(p.light));
    if on {
        // Its box cuts what goes past it.
        ring(r.grown(-2.0), 4.0, 1.0, MENU);
        ring(r, 6.0, 2.0, ACCENT)
    } else {
        ring(r, 6.0, 1.0, EDGE)
    }
}

/// The one under the pointer in the list, for the canvas to show in place of the layer's own.
pub fn tried(k: &Kalka) -> Option<(Id, Shade)> {
    let p = k.design.trying?;
    let &[id] = k.now().edit.picked() else { return None };
    Some((id, Shade::of(&k.now().edit.doc, id)?.turned(p)))
}
