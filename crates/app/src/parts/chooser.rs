// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The list a component is chosen from: those the place prefers first, then all.
use super::bits::*;
use super::{For, Msg, Pick};
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, name};
use kalka_parts as parts;
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Key, Mods, bx, txt};

/// The components and sets of the document, by name.
pub(super) fn all(k: &Kalka) -> Vec<Id> {
    let d = &k.now().edit.doc;
    // Another document just came on screen: what is known is not of it yet.
    if k.parts.of != k.now().care.id {
        return vec![];
    }
    let mut out: Vec<Id> = k.parts.links.components(d).map(|c| parts::set_of(d, c).unwrap_or(c)).collect();
    out.sort_unstable();
    out.dedup();
    out.sort_by_cached_key(|c| d.layer_name(*c).to_lowercase());
    out
}

/// A field that shows a component and opens the list.
pub(super) fn field(ui: &mut U, k: &Kalka, what: For, now: Option<Id>) {
    let d = &k.now().edit.doc;
    let pick = Pick::Component(what);
    ui.stack(("component", what), bx().fill_w().h(28.0), |ui| {
        let m = open(k, pick);
        ui.row("v", bx().fill_w().h(28.0).mid().gap(6.0).pads(4.0, 0.0, 9.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            match now {
                Some(c) => {
                    k.parts.previews.show(ui, 0, c, 20.0);
                    ui.text(parts::component_name(d, c), txt(13.0).fill());
                }
                None => {
                    ui.space(0.0);
                    ui.text(t("Choose a component"), txt(13.0).color(INK_FAINT).fill());
                }
            }
            ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
        })
        .on_press(move |_| m.clone());
        if is_open(k, pick) {
            list(ui, k, what, Float::Under(4.0), now)
        }
    });
}

fn can_go(d: &Doc, what: For, c: Id) -> bool {
    let Some(c) = parts::default_variant(d, c) else { return true };
    match what {
        For::Swap(i) | For::Slot(i) => parts::component_of(d, i) == Some(c) || parts::can_show(d, i, c),
        For::Default(owner, _) | For::Preferred(owner, _) => !d.walk(owner).any(|v| parts::is_component(d, v) && !parts::can_hold(d, v, c)),
        For::Value(i, _) => parts::component_of(d, i).is_none_or(|m| parts::can_hold(d, m, c)) && parts::can_show(d, i, c),
    }
}
/// The list, beside what is being filled.
pub(super) fn list(ui: &mut U, k: &Kalka, what: For, at: Float, now: Option<Id>) {
    const ROW: f32 = 32.0;
    let d = &k.now().edit.doc;
    let q = k.parts.find.trim().to_lowercase();
    let liked: Vec<Id> = match what {
        For::Value(i, n) => parts::component_of(d, i).and_then(|m| parts::properties(d, m).into_iter().nth(n)).map(|p| p.preferred()).unwrap_or_default(),
        For::Slot(f) => slot_property(k, f).map(|p| p.preferred()).unwrap_or_default(),
        _ => vec![],
    }
    .iter()
    .filter_map(|id| d.by_kalka_id(id))
    .map(|c| parts::set_of(d, c).unwrap_or(c))
    .collect();
    let only = matches!(what, For::Slot(f) if slot_property(k, f).is_some_and(|p| parts::slot_rules(&p).preferred_only));
    let mut rows: Vec<Id> = liked.clone();
    if !only {
        rows.extend(all(k).into_iter().filter(|c| !liked.contains(c)))
    }
    // One that would end up inside itself cannot be chosen.
    rows.retain(|c| can_go(d, what, *c));
    rows.retain(|c| q.is_empty() || d.layer_name(*c).to_lowercase().contains(&q));
    let now = now.map(|c| parts::set_of(d, c).unwrap_or(c));
    let first = rows.first().copied();
    ui.popover("choose", at, bx().w(260.0).pad(6.0).gap(4.0), CLOSE, |ui| {
        ui.row("find", bx().fill_w().h(30.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD), |ui| {
            ui.icon(Icon::Search, 14.0, INK_FAINT);
            let f = ui.field("words", &k.parts.find, Field::new(txt(13.0)).hint(t("Find a component")).auto().at(bx().fill())).on_text(|s| msg(Msg::Find(s)));
            if let Some(c) = first {
                f.on_key(Key::Enter, Mods::NONE, msg(Msg::Chosen(what, c)));
            }
        });
        if rows.is_empty() {
            ui.row("none", bx().fill_w().h(48.0).center(), |ui| {
                ui.text(t(if q.is_empty() { "No component yet" } else { "No component has this name" }), txt(13.0).color(INK_FAINT));
            });
            return;
        }
        let high = (rows.len() as f32 * ROW).min(320.0);
        ui.list("all", bx().fill_w().h(high), rows.len(), ROW, None, |ui, i| {
            let c = rows[i];
            ui.row(c, bx().fill_w().h(ROW).mid().gap(8.0).pad_xy(6.0, 0.0).round(6.0).hover(MENU_HOVER), |ui| {
                k.parts.previews.show(ui, 0, parts::default_variant(d, c).unwrap_or(c), 24.0);
                ui.text(d.layer_name(c), txt(13.0).fill());
                if now == Some(c) {
                    ui.icon(Icon::Tick, 14.0, INK);
                }
            })
            .on_click(msg(Msg::Chosen(what, c)));
        });
    });
}

/// What a slot of an instance is there for.
pub(super) fn slot_property(k: &Kalka, frame: Id) -> Option<parts::Property> {
    let d = &k.now().edit.doc;
    let p = parts::slot_of(d, frame)?;
    let i = d.up(frame).find(|u| parts::is_instance(d, *u))?;
    parts::properties(d, parts::component_of(d, i)?).into_iter().find(|q| q.id == p)
}

pub(super) fn by_id(k: &Kalka, id: &str) -> Option<Id> {
    let d = &k.now().edit.doc;
    d.by_kalka_id(id).filter(|c| d.has_attr(*c, name::KALKA_TYPE))
}
