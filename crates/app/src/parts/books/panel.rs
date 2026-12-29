// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the panel of the assets shows of the libraries: their updates, a line for each, and what else to do.
use super::super::bits::*;
use super::{Msg, RETIRED, say_it};
use crate::words::say;
use crate::{Kalka, t};
use kalka_parts::library;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Icon, Item, bx, title, txt};

const LINE_H: f32 = 40.0;

/// A library that can be offered, or that the document uses.
pub struct Line {
    pub id: String,
    pub name: String,
    /// `None` when it is not on this computer.
    pub n: Option<usize>,
    pub on: bool,
    /// The version the document takes from.
    pub version: String,
    /// Its place among those of this computer.
    at: Option<usize>,
}

/// All of them, the preferred ones first. One keeps its place as it is turned on or off.
pub fn lines(k: &Kalka) -> Vec<Line> {
    let b = &k.parts.books;
    let used = library::used(&k.now().edit.doc);
    let of = |id: &str| used.iter().find(|u| u.on && u.library == id);
    let mut all: Vec<Line> = b
        .latest()
        .enumerate()
        .map(|(at, i)| {
            let u = of(&i.library);
            let version = u.map_or(&i.id, |u| &u.version).clone();
            let n = if b.is_lost(&i.library, &version) { None } else { Some(b.book(&i.library, &version).map_or(i.assets.len(), |b| b.version.info.assets.len())) };
            Line { id: i.library.clone(), name: i.name.clone(), n, on: u.is_some(), version, at: Some(at) }
        })
        .collect();
    // One the document was made with elsewhere.
    for u in used.iter().filter(|u| u.on && u.library != RETIRED && b.shelf.is_some() && b.latest_of(&u.library).is_none()) {
        all.push(Line { id: u.library.clone(), name: u.library.clone(), n: None, on: true, version: u.version.clone(), at: None })
    }
    let first = &k.own.prefs.libraries_first;
    all.sort_by_key(|l| first.iter().position(|f| *f == l.id).unwrap_or(usize::MAX));
    all
}

/// The line of a library: its name folds it, its switch offers its components or not.
pub fn line(ui: &mut U, k: &Kalka, l: &Line, shut: bool) {
    let b = &k.parts.books;
    let opens = l.on && l.n.is_some();
    let made = ui.row(("library", &l.id), bx().fill_w().h(LINE_H).mid().gap(6.0).pad_xy(4.0, 0.0).hover(Ink::CLEAR), |ui| {
        ui.fold_mark(opens && !shut, 12.0, if opens { INK_FAINT } else { Ink::CLEAR });
        ui.text(l.name.clone(), txt(13.0).color(if l.on { INK } else { INK_MUTED }).fill());
        let shared = b.is_shared(&l.id);
        if shared == Some(true) {
            ui.row("shared", bx().size(16.0, 24.0).center(), |ui| {
                ui.icon(Icon::Cloud, 12.0, INK_FAINT);
            })
            .tip(t("In your shared storage"), "");
        }
        let menu = l.at.map(super::Pick::Library);
        match menu.filter(|m| ui.hot() || is_open(k, *m)) {
            Some(m) => small_menu(ui, k, Icon::More, "More", m, || items(k, l, shared)),
            None => {
                ui.row("n", bx().h(24.0).min_w(24.0).center(), |ui| {
                    ui.text(l.n.map_or(t("Not on this computer").into(), |n| n.to_string()), txt(12.0).color(INK_FAINT));
                });
            }
        }
        ui.toggle("on", l.on, say_it(Msg::Toggle(l.id.clone()))).tip(t(if l.on { "Stop using" } else { "Use in this document" }), "");
    });
    if opens {
        made.on_click(msg(super::super::Msg::Folder(key(&l.id))));
    } else if l.n.is_none() {
        made.tip(t("Not on this computer. What the document already uses still works."), "");
    }
}
/// What a library is called among the folders that are shut.
pub fn key(library: &str) -> String {
    format!("library {library}")
}

fn items(k: &Kalka, l: &Line, shared: Option<bool>) -> Vec<Item<crate::Msg>> {
    let mut all = vec![];
    if k.parts.books.behind(&k.now().edit.doc).contains(&l.id) {
        all.push(Item::new(t("Update library"), say_it(Msg::UpdateLibrary(l.id.clone()))).icon(Icon::Refresh))
    }
    let star = k.own.prefs.libraries_first.first() == Some(&l.id);
    all.push(Item::new(t(if star { "No longer first" } else { "Show first" }), say_it(Msg::Prefer(l.id.clone()))).icon(Icon::Star));
    if shared == Some(false) {
        all.push(Item::new(t("Share with your team"), say_it(Msg::Share(l.id.clone()))).icon(Icon::Share))
    }
    all
}

/// The menu of the panel.
pub fn menu(ui: &mut U, k: &Kalka) {
    small_menu(ui, k, Icon::More, "Libraries", super::Pick::Libraries, || {
        vec![
            Item::new(t("Publish this document…"), say_it(Msg::Form)).icon(Icon::Library),
            Item::new(t("Look for updates"), say_it(Msg::Again)).icon(Icon::Refresh),
        ]
    })
}

/// The storage of the team does not answer.
pub fn storage(ui: &mut U, k: &Kalka) {
    let Some(problem) = &k.parts.books.team.problem else { return };
    ui.row("storage", bx().fill_w().mid().gap(8.0).pads(14.0, 0.0, 10.0, 8.0), |ui| {
        ui.icon(Icon::Cloud, 14.0, INK_FAINT);
        ui.text(problem.clone(), txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
        small(ui, Icon::Refresh, "Try again", say_it(Msg::Again))
    });
}

/// Says that libraries have a new version, above all the rest: one button takes it, another lists what it changes.
pub fn news<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let b = &k.parts.books;
    let behind = b.behind(&k.now().edit.doc);
    let mut libraries = behind.clone();
    for o in b.outdated_in(k) {
        if !libraries.contains(&o.library) {
            libraries.push(o.library.clone())
        }
    }
    let Some(info) = libraries.first().and_then(|l| b.latest_of(l)) else { return };
    let listed: Vec<_> = b.listed(k).collect();
    ui.col("news", bx().fill_w().pads(10.0, 0.0, 10.0, 10.0), |ui| {
        ui.col("card", bx().fill_w().gap(10.0).pad(12.0).round(12.0).border(LINE).enter(Enter::From(0.0, -8.0, 0.0)), |ui| {
            let words = if libraries.len() == 1 { say("“{0}” has a new version", &[&info.name]) } else { say("{0} libraries have a new version", &[&libraries.len().to_string()]) };
            ui.text(words, txt(13.0).line(18.0).medium().fill().wrap());
            let about = info.about.trim();
            if libraries.len() == 1 && !about.is_empty() {
                note(ui, about)
            }
            if b.unfolded {
                changes(k, ui, &listed, !b.this_page && !behind.is_empty())
            }
            ui.row("do", bx().fill_w().h(30.0).mid().gap(6.0), |ui| {
                button(ui, "go", t("Update"), !listed.is_empty() || !b.this_page && !behind.is_empty(), say_it(Msg::UpdateAll));
                ui.text_button("see", t(if b.unfolded { "Hide" } else { "What changes" }), false, say_it(Msg::Unfold(!b.unfolded)));
            });
        });
    });
}

fn changes<'a>(k: &'a Kalka, ui: &mut U<'a>, listed: &[(usize, &'a super::Outdated, Vec<kalka_doc::Id>)], more: bool) {
    if listed.is_empty() {
        note(ui, t(if more { "Nothing you placed changes; new components may be offered." } else { "Everything is up to date" }))
    } else {
        ui.col("changes", bx().fill_w().max_h(240.0).scroll(), |ui| {
            for (i, o, all) in listed {
                let i = *i;
                ui.row(("one", i), bx().fill_w().h(44.0).mid().gap(8.0), |ui| {
                    ui.row("picture", bx().size(32.0, 32.0).center().round(6.0).bg(FIELD), |ui| k.parts.previews.show(ui, 0, o.now, 26.0));
                    ui.col("words", bx().fill_w().gap(1.0), |ui| {
                        ui.text(o.name.clone(), txt(13.0).fill());
                        ui.text(if all.len() == 1 { t("1 instance").into() } else { say("{0} instances", &[&all.len().to_string()]) }, txt(12.0).color(INK_MUTED).fill());
                    });
                    small(ui, Icon::Eye, "Compare", say_it(Msg::Review(i)));
                    small(ui, Icon::Refresh, "Update this one", say_it(Msg::Update(i)));
                });
            }
        });
    }
    ui.check("here", t("Only this page"), k.parts.books.this_page, say_it(Msg::ThisPage(!k.parts.books.this_page)));
}

/// The name over the libraries.
pub fn head(ui: &mut U) {
    ui.row("libraries", bx().fill_w().h(36.0).mid().pads(4.0, 8.0, 4.0, 0.0), |ui| {
        ui.text(t("Libraries"), title().color(INK_MUTED).fill());
    });
}
