// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The side of the comments panel for developers: the notes, then the frames by where they stand.
use super::{Msg, is_note, msg, stands};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_notes::Status;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Ui, bx, title, txt};

type U<'a> = Ui<'a, crate::Msg>;

pub fn view(k: &Kalka, ui: &mut U) {
    ui.about("lists", |ui| all(k, ui))
}
fn all(k: &Kalka, ui: &mut U) {
    let d = &k.now().edit.doc;
    let page = |id: Id| d.page_of(id).map(|p| d.pages()[p].name.as_str());
    ui.col("developers", bx().fill().gap(14.0).pads(8.0, 0.0, 8.0, 12.0).scroll(), |ui| {
        ui.col("notes", bx().fill_w().gap(2.0), |ui| {
            head(ui, "Annotations");
            let mut any = false;
            for th in k.people.threads.iter().filter(|t| is_note(t)) {
                let Some((id, page)) = d.by_kalka_id(&th.at.layer).and_then(|i| Some((i, page(i)?))) else { continue };
                any = true;
                let words = Some(th.messages[0].text.as_str()).filter(|w| !w.is_empty()).unwrap_or(t("No words yet"));
                row(ui, &th.id, &d.layer_name(id), &say("On {0}", &[&page]), words, Msg::Show(th.id.clone()))
            }
            if !any {
                none(ui, "No annotations yet. Select a layer and press Shift+T to annotate it.")
            }
        });
        ui.col("frames", bx().fill_w().gap(2.0), |ui| {
            head(ui, "Dev status");
            ui.row("filters", bx().fill_w().gap(2.0).wrap(2.0).pads(0.0, 0.0, 0.0, 4.0), |ui| {
                for (words, f) in [("All", None), ("Ready for dev", Some(Status::Ready)), ("Changed", Some(Status::Changed)), ("Completed", Some(Status::Completed))] {
                    let on = k.people.hand.filter == f;
                    let look = bx().h(24.0).mid().pad_xy(8.0, 0.0).round(6.0);
                    ui.row(words, if on { look.glides(PILL) } else { look.hover(HOVER) }, |ui| {
                        ui.text(t(words), txt(12.0).color(if on { INK } else { INK_MUTED }));
                    })
                    .on_click(msg(Msg::Filter(f)));
                }
            });
            let mut any = false;
            for r in kalka_notes::reviews(d) {
                let Some((id, page)) = d.by_kalka_id(&r.layer).and_then(|i| Some((i, page(i)?))) else { continue };
                if k.people.hand.filter.is_some_and(|f| f != r.status) {
                    continue;
                }
                any = true;
                let under = if r.by.is_empty() { say("On {0}", &[&page]) } else { say("On {0}, by {1}", &[&page, &r.by]) };
                row(ui, &r.layer, &d.layer_name(id), t(stands(Some(&r))), &under, Msg::Go(r.layer.clone()))
            }
            if !any {
                let words = match k.people.hand.filter {
                    None => "Nothing has a dev status yet. Mark a frame or section ready for dev from its context menu or the Code panel.",
                    Some(_) => "Nothing here.",
                };
                none(ui, words)
            }
        });
    });
}
fn head(ui: &mut U, words: &'static str) {
    ui.row("head", bx().fill_w().h(28.0).mid().pad_xy(8.0, 0.0), |ui| {
        ui.text(t(words), title());
    });
}
fn none(ui: &mut U, words: &'static str) {
    ui.row("none", bx().fill_w().pad_xy(8.0, 2.0), |ui| {
        ui.text(t(words), txt(12.0).line(17.0).color(INK_MUTED).wrap().fill());
    });
}
fn row(ui: &mut U, key: &str, name: &str, side: &str, under: &str, m: Msg) {
    ui.col(key, bx().fill_w().gap(3.0).pad_xy(8.0, 7.0).round(8.0).hover(HOVER).enter(Enter::From(0.0, 8.0, 0.0)).settles(), |ui| {
        ui.row("name", bx().fill_w().h(18.0).mid().gap(8.0), |ui| {
            ui.text(name, txt(13.0).medium().fill());
            ui.text(side, txt(12.0).color(INK_FAINT));
        });
        ui.text(under, txt(12.0).line(17.0).color(INK_MUTED).wrap().lines(3).fill());
    })
    .on_click(msg(m));
}
