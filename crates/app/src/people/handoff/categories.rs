// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The categories a document adds to its notes for developers.
use super::{Msg, ink_of, msg};
use crate::{Kalka, t};
use kalka_notes::develop::{COLORS, categories};
use kalka_ui::theme::*;
use kalka_ui::{Enter, Field, Float, Icon, Item, Key, Look, Mods, Edit, Ui, bx, txt};

pub fn view(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let s = &k.people.hand;
    let list = categories(&k.now().edit.doc);
    ui.col("list", bx().fill_w().gap(6.0), |ui| {
        for (i, c) in list.iter().enumerate() {
            ui.row(&c.id, bx().fill_w().h(28.0).mid().gap(6.0).enter(Enter::From(0.0, -6.0, 0.0)).settles(), |ui| {
                ui.stack("color", bx().size(28.0, 28.0), |ui| {
                    let open = s.coloring == Some(i);
                    ui.row("dot", bx().size(28.0, 28.0).center().round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                        ui.rect("ink", bx().size(12.0, 12.0).round(6.0).bg(ink_of(c)));
                    })
                    .on_click(msg(Msg::Coloring((!open).then_some(i))))
                    .tip(t("Color"), "");
                    if open {
                        let items = COLORS.map(|x| Item::new(t(x.1), msg(Msg::Color(i, x.0))).on(x.0 == c.color));
                        ui.menu("menu", Float::Under(4.0), 140.0, items.into(), msg(Msg::Coloring(None)))
                    }
                });
                let look = Look { prose: true, hint: t("Untitled category"), ..Look::default() };
                ui.value("name", &c.label, look, move |e| match e {
                    Edit::Done(w) => msg(Msg::Rename(i, w)),
                    _ => msg(Msg::Coloring(None)),
                });
                ui.small_button("drop", Icon::Trash, false, msg(Msg::Drop(i))).tip(t("Delete"), "");
            });
        }
        ui.row("new", bx().fill_w().h(28.0).mid().gap(6.0).settles(), |ui| {
            ui.row("field", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.field(("fresh", s.turn), &s.fresh, Field::new(txt(13.0)).auto().hint(t("New category")).at(bx().fill()))
                    .on_text(|w| msg(Msg::Fresh(w)))
                    .on_key(Key::Enter, Mods::NONE, msg(Msg::Add));
            });
            let some = !s.fresh.trim().is_empty();
            let (bg, over, ink) = if some { (ACCENT, ACCENT_HOVER, Ink::WHITE) } else { (FIELD, FIELD, INK_OFF) };
            ui.row("add", bx().h(28.0).center().pad_xy(12.0, 0.0).round(6.0).bg(bg).hover(over), |ui| {
                ui.text(t("Add"), txt(13.0).medium().color(ink));
            })
            .on_click(msg(Msg::Add));
        });
    });
}
