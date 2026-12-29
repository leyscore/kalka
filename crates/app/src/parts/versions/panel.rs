// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The panel of versions: a name for the one of now, then those there are.
use super::super::Pick;
use super::super::bits::*;
use super::{Msg, Which, called, git, name_of, since};
use crate::ghost::{self, Ghost};
use crate::{Kalka, t, when};
use kalka_gfx::Picture;
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Item, Key, Mods, bx, title, txt};
use kalka_versions::{Commit, KeptKind, KeptVersion, bursts};

pub(super) fn msg(m: Msg) -> crate::Msg {
    super::super::bits::msg(super::super::Msg::Version(m))
}
const LINE_H: f32 = 44.0;
/// A line with the picture of its version.
const SHEET_H: f32 = 62.0;

/// The design as it was, and a mark on it for one with a name or kept before going back.
fn sheet(ui: &mut U, p: Option<Picture>, (icon, ink): (Icon, Ink)) {
    ui.stack("sheet", bx().size(80.0, 50.0).round(6.0).bg(FIELD), |ui| {
        match p {
            Some(p) => drop(ui.image("picture", bx().fill(), p, 6.0)),
            None => drop(ui.row("wait", bx().fill().center(), |ui| drop(ui.icon(Icon::Clock, 14.0, INK_FAINT)))),
        }
        ui.paint("edge", bx().fill(), |p, r| p.scene.rounded(r, [6.0; 4], Ink::CLEAR.of(p.light), 1.0, LINE.of(p.light)));
        if icon != Icon::Clock {
            ui.row("mark", bx().size(18.0, 18.0).center().round(9.0).bg(PANEL).float(Float::At(58.0, 28.0)), |ui| drop(ui.icon(icon, 11.0, ink)));
        }
    });
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let v = &k.parts.versions;
    ui.row("head", bx().fill_w().h(42.0).mid().pads(16.0, 6.0, 10.0, 0.0), |ui| {
        ui.text(t("Versions"), title());
    });
    ui.col("new", bx().fill_w().gap(8.0).pads(16.0, 2.0, 16.0, 14.0), |ui| {
        // The button comes with the first letter.
        ui.row(("name", v.turn), bx().fill_w().h(36.0).mid().gap(8.0).pads(10.0, 0.0, 3.0, 0.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.icon(Icon::Star, 14.0, INK_FAINT);
            let f = Field::new(txt(13.0)).hint(t("Name this version")).at(bx().fill());
            ui.field("v", &v.name, if v.focus { f.auto() } else { f }).on_text(|s| msg(Msg::Name(s))).on_key(Key::Enter, Mods::NONE, msg(Msg::Save));
            if !v.name.trim().is_empty() {
                ui.text_button("save", t("Keep"), true, msg(Msg::Save)).tip(t("Save version"), "");
            }
        });
    });
    git::view(k, ui);
    let in_git = v.git.repo.as_ref().is_some_and(|r| !r.log.is_empty());
    let words = if kalka_here::BROWSER {
        "While you edit, Kalka keeps one every few minutes until you close this page. Go back to any of them, or take only a part of it."
    } else {
        "While you edit, Kalka keeps one every few minutes on this computer. Go back to any of them, or take only a part of it."
    };
    let (first, words) = (t("The first version comes with your first change"), t(words));
    if v.list.is_empty() && !in_git {
        ghost::view(ui, Ghost::Versions, first, words, |_| {});
        return git::offer(k, ui);
    }
    ui.col("all", bx().fill().pads(8.0, 0.0, 8.0, 12.0).scroll(), |ui| {
        if let Some(r) = v.git.repo.as_ref().filter(|r| !r.log.is_empty()) {
            head(ui, "In Git");
            let mut from = 0;
            for n in bursts(&r.log) {
                let part = &r.log[from..from + n];
                hands(ui, from, &part[0]);
                for (i, c) in part.iter().enumerate() {
                    commit(k, ui, from + i, c)
                }
                from += n
            }
            head(ui, crate::settings::HERE);
        }
        if v.list.is_empty() {
            ui.col("none", bx().fill_w().mid().pad_xy(8.0, 0.0), |ui| ghost::scene(ui, Ghost::Versions, first, words, |_| {}));
        }
        for (i, x) in v.list.iter().enumerate() {
            kept(k, ui, i, x)
        }
    });
    git::offer(k, ui)
}

fn head(ui: &mut U, words: &'static str) {
    ui.row(words, bx().fill_w().h(36.0).mid().pad_xy(8.0, 0.0), |ui| {
        ui.text(t(words), title().fill());
    });
}
/// Who made the versions that follow, and the agents that worked on them.
fn hands(ui: &mut U, i: usize, c: &Commit) {
    ui.row(("hands", i), bx().fill_w().h(24.0).mid().gap(6.0).pad_xy(8.0, 0.0), |ui| {
        let mut who = c.author.clone();
        if !c.agents.is_empty() {
            who = format!("{who}, {}", c.agents.join(", "))
        }
        ui.text(who, txt(12.0).color(INK_FAINT).fill());
        ui.text(since(c.at), txt(12.0).color(INK_FAINT));
    });
}

/// A line with a menu under its button, that a press compares.
fn line<'a>(k: &'a Kalka, ui: &mut U<'a>, key: Pick, face: Option<Option<Picture>>, (icon, ink): (Icon, Ink), (name, more): (String, String), look: Msg, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    let on = is_open(k, key);
    ui.row(key, bx().fill_w().h(if face.is_some() { SHEET_H } else if more.is_empty() { 32.0 } else { LINE_H }).mid().gap(if face.is_some() { 12.0 } else { 8.0 }).pads(8.0, 0.0, 4.0, 0.0).round(6.0).bg(if on { FIELD } else { Ink::CLEAR }).hover(HOVER), |ui| {
        match face {
            Some(p) => sheet(ui, p, (icon, ink)),
            None => drop(ui.icon(icon, 14.0, ink)),
        }
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(name, txt(13.0).color(INK_LABEL).fill());
            if !more.is_empty() {
                ui.text(more, txt(12.0).color(INK_FAINT).fill());
            }
        });
        if ui.hot() || on {
            ui.stack("more", bx().size(24.0, 24.0), |ui| {
                ui.small_button("open", Icon::More, on, open(k, key)).tip(t("More"), "");
                if on {
                    ui.menu("menu", Float::UnderRight(4.0), 190.0, items(), CLOSE)
                }
            });
        }
    })
    .on_click(msg(look));
}

fn commit<'a>(k: &'a Kalka, ui: &mut U<'a>, i: usize, c: &'a Commit) {
    let which = Which::Commit(c.hash.clone());
    let name = c.subject.clone();
    let as_tab = msg(Msg::Open(which.clone(), called(&name, c.at)));
    line(k, ui, Pick::Commit(i), None, (Icon::Branch, INK_FAINT), (name.clone(), String::new()), Msg::Look(which.clone(), name.clone()), || {
        vec![Item::new(t("Compare"), msg(Msg::Look(which, name))), Item::new(t("Open in a new tab"), as_tab)]
    })
}

fn kept<'a>(k: &'a Kalka, ui: &mut U<'a>, i: usize, x: &'a KeptVersion) {
    let at = x.at as i64;
    if k.parts.versions.renaming.as_ref() == Some(&x.id) {
        ui.row(("naming", i), bx().fill_w().h(LINE_H).mid().pad_xy(4.0, 0.0), |ui| {
            ui.row("box", bx().fill_w().h(28.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(FIELD).border(ACCENT), |ui| {
                let id = x.id.clone();
                ui.field("v", &x.name, Field::new(txt(13.0)).auto().select_all().at(bx().fill())).on_commit(move |s| msg(Msg::Renamed(id.clone(), s))).on_key(Key::Esc, Mods::NONE, msg(Msg::RenameNot));
            });
        });
        return;
    }
    let which = Which::Kept(x.id.clone());
    let own = if x.kind == KeptKind::Named { x.name.as_str() } else { "" };
    let name = called(own, at);
    let (icon, ink) = match x.kind {
        KeptKind::Named => (Icon::Star, ACCENT_TEXT),
        KeptKind::Auto => (Icon::Clock, INK_FAINT),
        KeptKind::Before => (Icon::Undo, INK_FAINT),
    };
    let (first, more) = if own.is_empty() { (when::moment(at), name_of(x)) } else { (x.name.clone(), when::moment(at)) };
    let v = &k.parts.versions;
    let face = v.shelf.as_ref().and_then(|s| v.pictures.of(&s.place(&v.key, &x.id))?.picture());
    line(k, ui, Pick::Kept(i), Some(face), (icon, ink), (first, more), Msg::Look(which.clone(), name.clone()), || {
        vec![
            Item::new(t("Compare"), msg(Msg::Look(which.clone(), name.clone()))),
            Item::new(t("Open in a new tab"), msg(Msg::Open(which, name))),
            Item::new(t(if own.is_empty() { "Name it" } else { "Rename" }), msg(Msg::Rename(x.id.clone()))),
            Item::LINE,
            Item::new(t("Delete"), msg(Msg::Forget(x.id.clone()))).danger(),
        ]
    })
}
