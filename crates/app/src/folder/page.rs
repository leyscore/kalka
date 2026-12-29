// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How the panel looks, and the file that takes the canvas's place.
use super::tree::{Row, ink_of, look};
use super::{Msg, Open, note};
use crate::layout::{Side, Spots, TOP_H};
use crate::{Kalka, code, t};
use kalka_prefs::Stand;
use kalka_ui::theme::*;
use kalka_ui::{Align, Icon, Rect, Ui, bx, title, txt};

type U<'a> = Ui<'a, crate::Msg>;
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Folder(m)
}

const ROW: f32 = 28.0;
const HEAD: f32 = 44.0;
/// Between a file and the islands around it.
const GAP: f32 = 12.0;

pub fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let s = &k.folder;
    ui.row("head", bx().fill_w().h(48.0).mid().pads(16.0, 0.0, 10.0, 0.0), |ui| {
        ui.text(t("Folder"), title().fill());
        ui.small_button("again", Icon::Again, false, msg(Msg::Refresh)).tip(t("Read the folder again"), "");
    });
    if !s.on_disk {
        ui.col("none", bx().fill_w().gap(10.0).pads(16.0, 0.0, 16.0, 14.0), |ui| {
            ui.text(t("The folder Kalka writes when this document is saved as one."), txt(13.0).line(19.0).color(INK_MUTED).wrap());
            ui.text_button("save", t("Save as folder…"), false, msg(Msg::SaveAsFolder));
        });
    }
    if let Some(p) = &s.problem {
        ui.row("problem", bx().fill_w().pads(16.0, 0.0, 16.0, 10.0), |ui| {
            ui.text(p.as_str(), txt(12.0).line(17.0).color(DANGER).wrap());
        });
    }
    let at = s.asked.as_ref().map(|a| a.1.as_str()).or(s.open.as_ref().map(|o| o.path.as_str()));
    ui.list("files", bx().fill().pads(8.0, 0.0, 8.0, 8.0), s.rows.len(), ROW, None, |ui, i| {
        if let Some(r) = s.rows.get(i) {
            row(ui, r, at == Some(r.path.as_str()))
        }
    });
}
fn row<'a>(ui: &mut U<'a>, r: &'a Row, on: bool) {
    let (icon, ink) = look(r);
    let gone = r.mark == Some(kalka_versions::Mark::Deleted);
    let place = bx().fill_w().h(ROW).mid().gap(6.0).pads(8.0 + r.depth.min(8) as f32 * 12.0, 0.0, 8.0, 0.0).round(6.0).bg(if on { PILL } else { Ink::CLEAR }).hover(if on { PILL } else { HOVER });
    let line = ui.row(&r.path, place, |ui| {
        ui.row("fold", bx().w(12.0).mid(), |ui| {
            if r.folder {
                ui.fold_mark(!r.shut, 12.0, INK_MUTED);
            }
        });
        ui.icon(icon, 14.0, ink);
        let t = txt(13.0).color(r.mark.map_or(INK, ink_of)).fill();
        ui.text(r.name(), if gone { t.strike() } else { t });
        match r.mark {
            Some(_) if r.folder => {
                ui.row("mark", bx().w(12.0).center(), |ui| {
                    ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(ACCENT_TEXT));
                });
            }
            Some(m) => {
                ui.row("mark", bx().w(12.0).center(), |ui| {
                    ui.text(kalka_versions::letter(m), txt(12.0).mono().color(ink_of(m)));
                });
            }
            None => {}
        }
    });
    if r.folder {
        line.on_click(msg(Msg::Toggle(r.path.clone())));
    } else if !gone {
        line.on_click(msg(Msg::Open(r.path.clone())));
    }
}

/// Where the file is in the window: the canvas's place, without what floats over it.
pub fn spot(k: &Kalka, s: &Spots) -> Rect {
    let mut r = s.stage;
    if k.is_wide() {
        // On the line of the panel's card.
        let y = s.left.map_or(TOP_H + GAP, |l| l.y);
        (r.y, r.h) = (y, r.h - y - GAP)
    }
    let over = |side| k.is_wide() || k.stand(side) == Stand::Floating;
    // A panel in the middle of the canvas takes no side.
    if let Some(l) = s.left.filter(|l| over(Side::Left) && l.x - r.x < r.w / 3.0) {
        let x = l.right() + GAP;
        (r.x, r.w) = (x, r.right() - x)
    }
    if let Some(l) = s.right.filter(|l| over(Side::Right) && r.right() - l.right() < r.w / 3.0) {
        r.w = l.x - GAP - r.x
    }
    if k.is_wide() && s.right.is_none() {
        r.w -= GAP
    }
    r.w = r.w.max(200.0);
    r
}

/// The file, in the canvas's place. `false` when none is open.
pub fn instead<'a>(k: &'a Kalka, ui: &mut U<'a>, s: &Spots) -> bool {
    let Some(o) = k.folder.open.as_ref().filter(|_| k.is_reading()) else { return false };
    let r = spot(k, s);
    let place = bx().size(r.w, r.h).bg(PANEL).float(kalka_ui::Float::At(r.x - s.stage.x, r.y - s.stage.y));
    ui.col("file", if k.is_wide() { place.round(12.0).border(LINE).clip() } else { place }, |ui| {
        head(ui, o);
        ui.hline();
        match (&o.note, &o.picture) {
            (Some(n), _) if o.preview => note::view(ui, n, |l| msg(Msg::Link(l))),
            (_, Some((p, size))) => {
                // Never larger than it is, and whole.
                let (w, h) = (size.0 as f32, size.1 as f32);
                let part = ((r.w - 64.0) / w).min((r.h - HEAD - 64.0) / h).clamp(0.001, 1.0);
                ui.row("picture", bx().fill().center().bg(CANVAS), |ui| {
                    ui.image("image", bx().size(w * part, h * part), *p, 0.0);
                });
            }
            _ if o.has_words => {
                ui.col("words", bx().fill(), |ui| code::paper(&o.code, ui, o.writes(), |m| msg(Msg::Code(m))));
            }
            _ => {
                ui.col("nothing", bx().fill().center().gap(10.0), |ui| {
                    if k.folder.pixels.is_none() {
                        ui.icon(Icon::File, 18.0, INK_FAINT);
                        ui.text(t("This file has no preview."), txt(13.0).color(INK_MUTED));
                    }
                });
            }
        }
    });
    true
}
fn head<'a>(ui: &mut U<'a>, o: &'a Open) {
    ui.row("head", bx().fill_w().h(HEAD).mid().gap(8.0).pads(10.0, 0.0, 10.0, 0.0), |ui| {
        ui.small_button("close", Icon::ChevronLeft, false, msg(Msg::Close)).tip(t("Back to the canvas"), "Esc");
        ui.row("path", bx().fill_w().mid().gap(6.0).clip(), |ui| {
            let (folder, name) = o.path.rsplit_once('/').map_or(("", o.path.as_str()), |(f, n)| (f, n));
            if !folder.is_empty() {
                ui.text(folder.replace('/', " / ") + " /", txt(13.0).color(INK_FAINT));
            }
            ui.text(name, txt(13.0).medium());
            if o.is_changed() {
                ui.rect("new", bx().size(6.0, 6.0).round(3.0).bg(ACCENT));
            }
        });
        if o.note.is_some() {
            two(ui, (t("Preview"), Msg::Preview(true)), (if o.writes() { t("Write") } else { t("Source") }, Msg::Preview(false)), o.preview)
        }
        if o.is_changed() {
            ui.row("save-at", bx().align(Align::Center), |ui| {
                ui.text_button("save", t("Save"), true, msg(Msg::Save));
            });
        }
        if o.has_words {
            ui.small_button("copy", Icon::Copy, false, msg(Msg::Copy)).tip(t("Copy"), "");
        }
    });
}
fn two(ui: &mut U, a: (&'static str, Msg), b: (&'static str, Msg), first: bool) {
    ui.row("two", bx(), |ui| {
        ui.segments("ways", |ui| {
            ui.segment("a", a.0, first, msg(a.1));
            ui.segment("b", b.0, !first, msg(b.1));
        });
    });
}
