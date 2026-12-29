// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The map of the page's flows: its screens in columns, as many clicks from the start as their column.
use super::{Msg, panel};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_proto::map::{self, Map, Path};
use kalka_ui::theme::*;
use kalka_ui::{Icon, Ui, bx, title, txt};

const COLUMN: f32 = 232.0;

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let e = &k.now().edit;
    let m = map::map(&e.doc, e.page);
    let mut far: Vec<Option<u32>> = m.stops.iter().map(|s| s.clicks).collect();
    // Those nothing leads to come last.
    far.sort_by_key(|c| c.unwrap_or(u32::MAX));
    far.dedup();
    let (w, h) = ui.window();
    let wide = (far.len() as f32 * (COLUMN + 24.0) + 24.0).clamp(560.0, (w - 80.0).max(560.0));
    ui.dialog("flow map", wide, crate::Msg::Pop(None), |ui| {
        ui.dialog_head(t("Flow map"), t("The screens of this page, by how many clicks they are from the start."), crate::Msg::Pop(None));
        ui.col("columns", bx().fill_w().max_h(h - 220.0).pads(20.0, 4.0, 20.0, 20.0).scroll(), |ui| {
            ui.row("in", bx().fill_w().wrap(24.0).gap(24.0), |ui| {
                for c in far {
                    ui.col(("clicks", c), bx().w(COLUMN).gap(12.0), |ui| {
                        let words = match c {
                            Some(0) => t("Start").to_string(),
                            Some(1) => t("1 click").into(),
                            Some(n) => say("{0} clicks", &[&n]),
                            None => t("Nothing leads here").into(),
                        };
                        ui.text(words, txt(12.0).medium().color(INK_MUTED));
                        for s in m.stops.iter().filter(|s| s.clicks == c) {
                            card(k, ui, &m, s.screen)
                        }
                    });
                }
            });
        });
    })
}

fn card(k: &Kalka, ui: &mut Ui<crate::Msg>, m: &Map, screen: Id) {
    let d = &k.now().edit.doc;
    let show = |id| crate::Msg::Proto(Msg::Show(id));
    ui.col(("screen", screen), bx().fill_w().pad(10.0).gap(6.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.row("name", bx().fill_w().mid().gap(8.0), |ui| {
            ui.icon(if m.starts.contains(&screen) { Icon::Play } else { Icon::Frame }, 14.0, INK_MUTED);
            ui.text(d.layer_name(screen), title().fill());
            ui.text(panel::width_of(k, screen), txt(11.0).color(INK_FAINT));
        });
        let ways: Vec<&Path> = m.paths.iter().filter(|p| p.from == screen).collect();
        for (i, p) in ways.iter().enumerate() {
            ui.row(("way", i), bx().fill_w().h(24.0).mid().gap(6.0).pad_xy(6.0, 0.0).round(4.0).hover(FIELD), |ui| {
                ui.text(p.says.clone(), txt(12.0).color(INK_LABEL).fill());
                ui.icon(if p.overlay { Icon::LayersTwo } else { Icon::ArrowRight }, 12.0, INK_FAINT);
                ui.text(d.layer_name(p.to), txt(12.0).color(INK_MUTED).fill());
            })
            .on_click(show(p.layer));
        }
    })
    .on_click(show(screen));
}
