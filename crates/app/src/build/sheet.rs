// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! One content of a site as its tool has it, and the way to where it is written.
use super::Open;
use super::contents::{Msg, money, short, told};
use super::table::{on, thumb, whole};
use super::tools::Tool;
use crate::words::say;
use crate::{Kalka, t};
use kalka_sites::model::{Field, Item, Value, Variant};
use kalka_ui::theme::*;
use kalka_ui::{Icon, Press, Ui, bx, title, txt};

type U<'a> = Ui<'a, crate::Msg>;

/// The room of the names, on the left of what each field holds.
const NAMES: f32 = 92.0;
/// The panel, without its edges.
const SIDES: f32 = 28.0;
/// The most a tall picture takes.
const MOST: f32 = 260.0;
/// A longer text is only begun: it is read on its page.
const BEGUN: usize = 220;

pub(super) fn view<'a>(k: &'a Kalka, o: &'a Open, ui: &mut U<'a>) {
    let c = &o.contents;
    let Some(i) = c.sheet() else {
        ui.col("none", bx().fill().center().pad(24.0), |ui| {
            let words = c.problem.clone().unwrap_or_else(|| t(if c.item.is_some() { "Loading…" } else { "Choose a content to see it" }).into());
            ui.text(words, txt(13.0).color(INK_MUTED).line(19.0).wrap().center().fill());
        });
        return;
    };
    ui.row("head", bx().fill_w().h(46.0).mid().gap(2.0).pads(14.0, 0.0, 10.0, 0.0), |ui| {
        ui.text(if i.title.trim().is_empty() { t("Untitled") } else { &i.title }, title().fill());
        if super::has_pages(&o.site) && !i.address.is_empty() {
            ui.small_button("see", Icon::Eye, false, on(Msg::See)).tip(t("See it on its page"), "");
        }
        ui.small_button("close", Icon::Close, false, on(Msg::Item(None))).tip(t("Close"), "Esc");
    });
    ui.col(("fields", &i.id), bx().fill().scroll().pads(14.0, 2.0, 14.0, 20.0).gap(10.0), |ui| {
        if let Some(p) = &c.problem {
            ui.text(p.clone(), txt(13.0).color(DANGER).line(18.0).wrap().fill());
        }
        let mut all: Vec<&Field> = i.fields.iter().filter(|f| !matches!(&f.value, Value::Text(v) if *v == i.title) && holds(&f.value)).collect();
        all.sort_by_key(|f| place(f));
        for f in all {
            field(k, o, i, ui, f)
        }
        if !i.variants.is_empty() {
            variants(i, ui)
        }
    });
    if let Some(tool) = Tool::of(&o.site.tool).filter(|_| !i.edit.is_empty()) {
        ui.col("write", bx().fill_w().pads(14.0, 10.0, 14.0, 14.0), |ui| {
            ui.press("open", Press::new(say("Open in {0}", &[&tool.name()]), on(Msg::Write)));
        });
    }
}
fn holds(v: &Value) -> bool {
    match v {
        Value::Picture(p) => p.is_some(),
        Value::Pictures(all) => !all.is_empty(),
        v => !short(v).trim().is_empty(),
    }
}
/// What one comes for is first, whatever the tool begins with: the picture, the price, the stock.
fn place(f: &Field) -> u8 {
    match &f.value {
        Value::Picture(_) => 0,
        Value::Price(..) => 1,
        Value::Date(_) if f.id.starts_with("sale") => 2,
        _ if f.id.contains("stock") => 3,
        Value::Rich(_) => 5,
        Value::Pictures(_) => 6,
        _ => 4,
    }
}
fn field(k: &Kalka, o: &Open, i: &Item, ui: &mut U, f: &Field) {
    let name = txt(13.0).line(19.0).color(INK_MUTED);
    match &f.value {
        Value::Picture(Some(p)) => {
            if let Some(pic) = whole(k, o, &i.id, &p.address, 640) {
                let wide = crate::layout::Spots::of(k, ui.window()).right.map_or(244.0, |r| r.w - SIDES);
                let high = (wide * pic.h as f32 / pic.w.max(1) as f32).min(MOST);
                ui.image(("pic", &f.id), bx().size(wide, high).round(8.0), pic, 8.0);
            }
        }
        Value::Pictures(all) => {
            ui.col(("pics", &f.id), bx().fill_w().gap(6.0), |ui| {
                ui.text(told(&f.name), name);
                for (n, some) in all.chunks(4).enumerate() {
                    ui.row(("line", n), bx().fill_w().gap(6.0), |ui| {
                        for (j, p) in some.iter().enumerate() {
                            ui.col(("one", j), bx(), |ui| thumb(k, o, ui, &i.id, &p.address, 56.0));
                        }
                    });
                }
            });
        }
        v => {
            let words = short(v);
            let words = words.trim();
            let begun: String = if words.chars().count() > BEGUN { format!("{}…", words.chars().take(BEGUN).collect::<String>().trim_end()) } else { words.into() };
            // A long one goes under its name.
            if words.chars().count() > 60 || words.contains('\n') {
                ui.col(("field", &f.id), bx().fill_w().gap(2.0), |ui| {
                    ui.text(told(&f.name), name);
                    ui.text(begun, txt(13.0).line(19.0).wrap().fill());
                });
            } else {
                line(ui, ("field", &f.id), told(&f.name), begun)
            }
        }
    }
}
fn line(ui: &mut U, key: impl std::hash::Hash, name: &str, words: String) {
    ui.row(key, bx().fill_w().gap(8.0), |ui| {
        ui.col("name", bx().w(NAMES), |ui| {
            ui.text(name, txt(13.0).line(19.0).color(INK_MUTED).wrap().fill());
        });
        ui.text(words, txt(13.0).line(19.0).wrap().fill());
    });
}
/// The forms a product is sold in, each with its price.
fn variants(i: &Item, ui: &mut U) {
    ui.col("variants", bx().fill_w().gap(6.0).pads(0.0, 6.0, 0.0, 0.0), |ui| {
        ui.text(t("Variants"), title());
        for v in &i.variants {
            ui.row(("v", &v.id), bx().fill_w().mid().gap(8.0), |ui| {
                ui.text(called(v), txt(13.0).line(19.0).color(if v.hidden { INK_FAINT } else { INK }).fill());
                ui.text(v.price.as_ref().map(money).unwrap_or_default(), txt(13.0).line(19.0).color(INK_MUTED));
            });
        }
    });
}
fn called(v: &Variant) -> String {
    let all: Vec<&str> = v.options.iter().map(|o| if o.1.is_empty() { t("Any") } else { &*o.1 }).collect();
    if all.is_empty() { v.sku.clone() } else { all.join(", ") }
}
