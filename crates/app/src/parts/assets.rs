// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The panel of the assets: the components of the document, in the pages they are on, then those of the libraries.
use super::bits::*;
use super::{Change, Msg, Pick, Piece, books, chooser};
use crate::ghost::{self, Ghost};
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_parts as parts;
use kalka_ui::theme::*;
use books::panel;
use kalka_ui::{Act, Float, Icon, Key, Mods, bx, title, txt};

const HEAD: f32 = 32.0;
const LINE_H: f32 = 36.0;
/// The words under a picture, with the room around them.
const WORDS: f32 = 34.0;

enum Row {
    /// A page of the document, and how many it holds.
    Folder(String, usize),
    /// The name over the libraries, and one of them, folded or not.
    Libraries,
    Library(panel::Line, bool),
    Tiles(Vec<Piece>),
    Line(Piece),
}

/// The lines of the panel, each with its height.
fn rows(k: &Kalka, across: usize, tile: f32) -> Vec<(Row, f32)> {
    let d = &k.now().edit.doc;
    let q = k.parts.search.trim().to_lowercase();
    let mut by_page: Vec<Vec<Id>> = vec![vec![]; d.pages().len()];
    for c in chooser::all(k) {
        if !parts::is_borrowed(d, c) && (q.is_empty() || d.layer_name(c).to_lowercase().contains(&q) || parts::note(d, c).to_lowercase().contains(&q)) {
            by_page[d.page_of(c).unwrap_or(0)].push(c)
        }
    }
    let mut out = vec![];
    let put = |out: &mut Vec<(Row, f32)>, all: Vec<Piece>| {
        if k.own.prefs.assets_list {
            out.extend(all.into_iter().map(|c| (Row::Line(c), LINE_H)))
        } else {
            out.extend(all.chunks(across).map(|c| (Row::Tiles(c.to_vec()), tile + WORDS)))
        }
    };
    for (p, all) in d.pages().iter().zip(by_page).filter(|x| !x.1.is_empty()) {
        out.push((Row::Folder(p.name.clone(), all.len()), HEAD));
        if !k.parts.shut.contains(&p.name) || !q.is_empty() {
            put(&mut out, all.into_iter().map(Piece::Own).collect())
        }
    }
    let mut named = false;
    for mut l in panel::lines(k) {
        let mut all = vec![];
        if let Some(b) = k.parts.books.book(&l.id, &l.version).filter(|_| l.on) {
            let found = |a: &parts::library::Asset| q.is_empty() || a.name.to_lowercase().contains(&q) || a.note.to_lowercase().contains(&q);
            all.extend(b.version.info.assets.iter().filter(|a| found(a)).filter_map(|a| Some(Piece::Lent(b.key, b.version.doc.by_kalka_id(&a.source)?))))
        }
        // A search leaves what has nothing to show.
        if !q.is_empty() {
            if all.is_empty() {
                continue;
            }
            l.n = Some(all.len())
        }
        if !std::mem::replace(&mut named, true) {
            out.push((Row::Libraries, 36.0))
        }
        let shut = q.is_empty() && k.parts.shut.contains(&panel::key(&l.id));
        out.push((Row::Library(l, shut), 40.0));
        if !shut {
            put(&mut out, all)
        }
    }
    out
}

/// The first component of the panel, whatever the pictures' size.
pub(super) fn first(k: &Kalka) -> Option<Piece> {
    rows(k, 1, 1.0).into_iter().find_map(|r| match r.0 {
        Row::Folder(..) | Row::Libraries | Row::Library(..) => None,
        Row::Tiles(all) => all.first().copied(),
        Row::Line(p) => Some(p),
    })
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let grid = !k.own.prefs.assets_list;
    ui.row("find", bx().fill_w().h(48.0).mid().gap(6.0).pad_xy(10.0, 0.0), |ui| {
        finder(ui, &k.parts.search, |s| msg(Msg::Search(s)), Some(msg(Msg::FirstAsset)));
        shape(ui, grid);
        panel::menu(ui, k);
    });
    panel::news(k, ui);
    panel::storage(ui, k);
    let spot = ui.id_of("all");
    ui.watch(spot);
    let place = ui.was_at(spot);
    let wide = place.map_or(260.0, |r| r.w) - 20.0;
    let across = ((wide + 8.0) / 116.0).floor().max(1.0) as usize;
    let tile = ((wide + 8.0) / across as f32 - 8.0).floor();
    let rows = rows(k, across, tile);
    if rows.is_empty() {
        if !k.parts.search.trim().is_empty() {
            ui.col("none", bx().fill_w().pads(16.0, 4.0, 16.0, 0.0), |ui| note(ui, t("No component has this name")));
            return;
        }
        ghost::view(ui, Ghost::Components, t("No component yet"), t("Select a frame and make it a component: it will wait here, ready to be used again."), |ui| {
            ui.row("buttons", bx().gap(8.0), |ui| {
                if super::can(k, super::Deed::Create) {
                    ui.text_button("create", t("Create component"), true, crate::Msg::Do(crate::Command::Part(super::Deed::Create)));
                }
            });
        });
        return;
    }
    let walk = Walk::of(k, &rows, if grid { across } else { 1 });
    if let Some((top, bottom, ticket)) = walk.as_ref().map(|w| w.at) {
        ui.show_part("all", top, bottom, ticket)
    }
    // Only what is in sight is declared, and drawn.
    let from = ui.scrolled("all");
    let high = place.map_or(ui.window().1, |r| r.h);
    ui.col("all", bx().fill().pads(10.0, 0.0, 10.0, 12.0).scroll(), |ui| {
        let (mut y, mut before, mut after) = (0.0, 0.0, 0.0);
        let mut shown = vec![];
        for (r, h) in &rows {
            if y + h < from - 200.0 { before += h } else if y > from + high + 200.0 { after += h } else { shown.push((r, *h)) }
            y += h
        }
        ui.rect("before", bx().fill_w().h(before));
        for (r, h) in shown {
            match r {
                Row::Folder(name, n) => folder(ui, k, name, *n),
                Row::Libraries => panel::head(ui),
                Row::Library(l, shut) => panel::line(ui, k, l, *shut),
                Row::Line(c) => component(ui, k, *c, None),
                Row::Tiles(all) => {
                    ui.row(("tiles", all[0]), bx().fill_w().h(h).gap(8.0), |ui| {
                        for c in all {
                            component(ui, k, *c, Some(tile))
                        }
                    });
                }
            }
        }
        ui.rect("after", bx().fill_w().h(after));
        if let Some(w) = walk {
            let mut keys = ui.rect("keys", bx().size(0.0, 0.0));
            for (key, to) in w.to {
                keys = keys.on_key(key, Mods::NONE, to)
            }
        }
    });
}

/// The keyboard while the details of a component are open: the arrows go to those around it, Enter puts it
/// in the design.
struct Walk {
    to: Vec<(Key, crate::Msg)>,
    /// Where its row is, and what stands for it.
    at: (f32, f32, u64),
}
impl Walk {
    fn of(k: &Kalka, rows: &[(Row, f32)], across: usize) -> Option<Walk> {
        let Some(crate::shell::Pop::Parts(Pick::Asset(now))) = k.pop else { return None };
        let mut lines: Vec<(&[Piece], f32, f32)> = vec![];
        let mut y = 0.0;
        for (r, h) in rows {
            match r {
                Row::Folder(..) | Row::Libraries | Row::Library(..) => {}
                Row::Tiles(all) => lines.push((all, y, y + h)),
                Row::Line(p) => lines.push((std::slice::from_ref(p), y, y + h)),
            }
            y += h
        }
        let (i, n) = lines.iter().enumerate().find_map(|(i, l)| Some((i, l.0.iter().position(|p| *p == now)?)))?;
        let go = |p: Piece| crate::Msg::Pop(Some(crate::shell::Pop::Parts(Pick::Asset(p))));
        let beside = |by: isize| {
            let line = lines[i].0;
            match n.checked_add_signed(by) {
                Some(n) if n < line.len() => Some(line[n]),
                Some(_) => lines.get(i + 1).map(|l| l.0[0]),
                None => i.checked_sub(1).and_then(|i| lines[i].0.last().copied()),
            }
        };
        let line = |at: Option<usize>| at.and_then(|i| lines.get(i)).map(|l| l.0[n.min(l.0.len() - 1)]);
        let mut to = vec![(Key::Enter, msg(Msg::Insert(now)))];
        let mut add = |key, p: Option<Piece>| to.extend(p.map(|p| (key, go(p))));
        if across > 1 {
            add(Key::Left, beside(-1));
            add(Key::Right, beside(1))
        }
        add(Key::Up, line(i.checked_sub(1)));
        add(Key::Down, line(Some(i + 1)));
        let ticket = {
            use std::hash::{DefaultHasher, Hash, Hasher};
            let mut h = DefaultHasher::new();
            now.hash(&mut h);
            h.finish() | 1
        };
        Some(Walk { to, at: (lines[i].1, lines[i].2, ticket) })
    }
}

fn folder(ui: &mut U, k: &Kalka, name: &str, n: usize) {
    let shut = k.parts.shut.contains(name);
    ui.row(("folder", name), bx().fill_w().h(HEAD).mid().gap(6.0).pad_xy(4.0, 0.0), |ui| {
        ui.fold_mark(!shut, 12.0, INK_FAINT);
        ui.text(name, title().color(INK_MUTED).fill());
        ui.text(n.to_string(), txt(12.0).color(INK_FAINT));
    })
    .on_click(msg(Msg::Folder(name.into())));
}

/// A component: its picture over its name, or both on a line. It is carried to the canvas; a click tells
/// more of it.
fn component(ui: &mut U, k: &Kalka, piece: Piece, tile: Option<f32>) {
    let Some((d, c)) = books::piece(k, piece) else { return };
    let book = piece.book();
    let shown = parts::default_variant(d, c).unwrap_or(c);
    let held = d.layer_name(c).starts_with(['.', '_']);
    let ink = if held { INK_FAINT } else { INK };
    let on = is_open(k, Pick::Asset(piece));
    let b = match tile {
        Some(w) => bx().w(w).h(w + WORDS),
        None => bx().fill_w().h(LINE_H),
    };
    ui.stack(("asset", piece), b, |ui| {
        let made = match tile {
            Some(w) => ui.col("one", bx().fill().gap(6.0), |ui| {
                let lit = on || ui.hot();
                ui.row("picture", bx().size(w, w).center().round(8.0).bg(if lit { FIELD_HOVER } else { FIELD }), |ui| k.parts.previews.show(ui, book, shown, w - 24.0));
                ui.text(d.layer_name(c), txt(12.0).color(ink).fill().center());
            }),
            None => ui.row("one", bx().fill().mid().gap(10.0).pad_xy(6.0, 0.0).round(6.0).bg(if on { FIELD } else { Ink::CLEAR }).hover(HOVER), |ui| {
                k.parts.previews.show(ui, book, shown, 26.0);
                ui.text(d.layer_name(c), txt(13.0).color(ink).fill());
                if parts::is_set(d, c) {
                    ui.text(parts::variants(d, c).len().to_string(), txt(12.0).color(INK_FAINT));
                }
            }),
        };
        made.on_click(open(k, Pick::Asset(piece))).on_double(msg(Msg::Insert(piece))).on_drag(move |p| {
            let at = (p.rect.x + p.x, p.rect.y + p.y);
            match p.act {
                Act::Drag => Some(msg(Msg::Carry(piece, at, false))),
                Act::Up => Some(msg(Msg::Carry(piece, at, true))),
                _ => None,
            }
        });
        if on {
            ui.popover("details", Float::Beside(10.0), bx().w(280.0), CLOSE, |ui| details(ui, k, piece, shown));
        }
    });
}

/// A small picture of a component.
pub(super) fn picture(ui: &mut U, k: &Kalka, p: Piece, side: f32) {
    if let Some((d, c)) = books::piece(k, p) {
        k.parts.previews.show(ui, p.book(), parts::default_variant(d, c).unwrap_or(c), side)
    }
}

fn details(ui: &mut U, k: &Kalka, piece: Piece, shown: Id) {
    let Some((d, c)) = books::piece(k, piece) else { return };
    let book = k.parts.books.get(piece.book());
    popover_head(ui, &d.layer_name(c), |ui| {
        if book.is_none() {
            small(ui, Icon::Crosshair, "Go to main component", msg(Msg::Show(c)))
        }
    });
    ui.col("body", bx().fill_w().gap(10.0).pads(14.0, 0.0, 14.0, 14.0), |ui| {
        ui.row("picture", bx().fill_w().h(160.0).center().round(8.0).bg(FIELD), |ui| k.parts.previews.show(ui, piece.book(), shown, 136.0));
        let words = parts::note(d, c);
        if !words.is_empty() {
            note(ui, &words)
        }
        let used: usize = if parts::is_set(d, c) { parts::variants(d, c) } else { vec![c] }.into_iter().map(|v| k.parts.links.instances(d, v).len()).sum();
        let mut line = |name: &'static str, v: String| {
            ui.row(name, bx().fill_w().h(20.0).mid(), |ui| {
                ui.text(t(name), txt(13.0).color(INK_MUTED).fill());
                ui.text(v, txt(13.0));
            });
        };
        if parts::is_set(d, c) {
            line("Variants", parts::variants(d, c).len().to_string())
        }
        match book {
            Some(b) => line("Library", b.version.info.name.clone()),
            None => {
                line("Instances", used.to_string());
                let held = d.layer_name(c).starts_with(['.', '_']);
                ui.check("hold", t("Hide when publishing"), held, change(Change::Hold(c)));
            }
        }
        ui.text_button("insert", t("Insert instance"), true, msg(Msg::Insert(piece)));
    });
}

/// The component being carried, under the pointer.
pub(crate) fn ghost<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let Some((c, (x, y))) = k.parts.carried else { return };
    ui.col("carried", bx().size(88.0, 88.0).center().round(8.0).bg(MENU.fade(0.85)).border(COMPONENT).float(Float::Window(x - 44.0, y - 44.0)), |ui| {
        picture(ui, k, c, 72.0)
    })
    .on_key(Key::Esc, Mods::NONE, msg(Msg::NotCarried));
}
