// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Appearance: how much a layer lets through, how it mixes, its corners.
use super::bits::*;
use super::own::Part;
use super::write::{Act, Prop};
use super::{Msg, Pop};
use crate::t;
use kalka_edit::Regular;
use kalka_style::Blend;
use kalka_ui::{Float, Icon, Item, Look, bx};

/// Blend modes in their families.
pub fn blends(now: Option<Blend>, pass: bool, a: impl Fn(Blend) -> Act) -> Vec<Item<crate::Msg>> {
    let mut v = vec![];
    for b in Blend::ALL {
        if *b == Blend::Pass && !pass {
            continue;
        }
        if matches!(b, Blend::Darken | Blend::Lighten | Blend::Overlay | Blend::Difference | Blend::Hue) {
            v.push(Item::LINE)
        }
        v.push(Item::new(t(b.name()), act(a(*b))).on(now == Some(*b)))
    }
    v
}

pub fn appearance(ui: &mut U, c: Cards) {
    let s = c.s;
    ui.col("appearance", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head_of(ui, c, Part::Look, "Appearance", |ui| {
            super::modes::button(ui, c);
            ui.stack("blend", bx(), |ui| {
                let plain = s.blend.is_some_and(Blend::is_plain);
                mode(ui, Icon::Drop, "Blend mode", !plain, open(c, Pop::Blend));
                if c.is_open(Pop::Blend) {
                    ui.menu("menu", Float::UnderRight(4.0), 180.0, blends(s.blend, true, Act::Blend), CLOSE)
                }
            });
            let hidden = s.hidden == Some(true);
            small(ui, if hidden { Icon::EyeOff } else { Icon::Eye }, if hidden { "Show" } else { "Hide" }, false, act(Act::Hide))
        });
        let corners = s.has_corners();
        let four = corners && (c.k.design.four_corners || Prop::Radius.of(s).is_none());
        line(ui, "opacity", |ui| {
            number(ui, c, Prop::Opacity, Look { unit: "%", ..with(Icon::Opacity) });
            if corners && !four {
                number(ui, c, Prop::Radius, with(Icon::RoundCorner))
            } else if let Some(Some(r)) = s.regular {
                ui.row("points", bx().fill_w(), |ui| number(ui, c, Prop::Points, with(if r == Regular::Star { Icon::Star } else { Icon::Hexagon }))).tip(t("Corners"), "");
            } else {
                ui.rect("none", bx().fill_w().h(28.0));
            }
            if corners {
                ends(ui, 1, |ui| mode(ui, Icon::RoundCorner, "Independent corners", four, msg(Msg::FourCorners)))
            }
        });
        if s.regular == Some(Some(Regular::Star)) {
            line(ui, "inner", |ui| {
                ui.row("ratio", bx().fill_w(), |ui| number(ui, c, Prop::Inner, Look { unit: "%", ..with(Icon::Radius) })).tip(t("Inner radius"), "");
                ui.rect("none", bx().fill_w().h(28.0));
            })
        }
        if four {
            for (key, two) in [("top", [(0, "TL"), (1, "TR")]), ("bottom", [(3, "BL"), (2, "BR")])] {
                line(ui, key, |ui| {
                    for (i, name) in two {
                        number(ui, c, Prop::Corner(i), letter(name))
                    }
                })
            }
            line(ui, "smooth", |ui| {
                number(ui, c, Prop::Smoothing, Look { unit: "%", ..with(Icon::Smooth) });
                ui.rect("none", bx().fill_w().h(28.0));
            })
        }
        super::modes::rows(ui, c)
    });
}
