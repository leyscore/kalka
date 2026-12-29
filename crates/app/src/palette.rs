// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The command palette: every command of the menus, and the pages, a few letters away.
use crate::commands::{self, Command, Entry, MENUS, OTHERS, TOOLS};
use crate::{Kalka, t};
use kalka_ui::theme::*;
use kalka_ui::{Act, Cx, Field, Float, Icon, Key, Mods, Ui, bx, sheet, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    Type(String),
    /// Up or down the list, past its ends.
    By(isize),
    Over(usize),
    Run(usize),
    /// The one the arrows are on.
    Enter,
    /// The list of pages, and back.
    Pages(bool),
    Close,
}

#[derive(Default)]
pub struct State {
    text: String,
    /// The line Enter runs, among those that can be chosen.
    at: usize,
    pages: bool,
    /// Counts what must bring that line in sight.
    moved: u64,
}

const WIDE: f32 = 640.0;
const HEAD: f32 = 56.0;
const ROW: f32 = 32.0;
/// How many are listed at once.
const MOST: usize = 12;

#[derive(Clone, Copy)]
enum Does {
    Command(Command),
    Page(usize),
    Pages,
}
struct Found<'a> {
    group: &'static str,
    icon: Icon,
    words: &'a str,
    /// The menu inside a menu it is of: `PNG` says little without it.
    of: Option<&'static str>,
    does: Does,
}

/// In lower case and without accents, as people type them in a hurry.
fn plain(s: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    s.to_lowercase().nfd().filter(|c| !unicode_normalization::char::is_combining_mark(*c)).nfc().collect()
}
/// How well a name answers what was typed: 0 when it starts with it, then one of its words does, then
/// it holds it, then it has its letters in order. `typed` is [`plain`].
fn rank(name: &str, typed: &str) -> Option<u8> {
    let name = plain(name);
    if name.starts_with(typed) {
        return Some(0);
    }
    if name.split([' ', '/', '(']).any(|w| w.starts_with(typed)) || name.contains(&format!(" {typed}")) {
        return Some(1);
    }
    if name.contains(typed) {
        return Some(2);
    }
    let mut letters = name.chars();
    (typed.chars().count() > 2 && typed.chars().all(|c| letters.any(|n| n == c))).then_some(3)
}

/// What is listed: the first commands, or the best matches, each group together.
fn found(k: &Kalka) -> Vec<Found<'_>> {
    let s = &k.palette;
    let e = &k.now().edit;
    let typed = plain(s.text.trim());
    let mut all = vec![];
    if s.pages || !typed.is_empty() {
        let group = if s.pages { "Go to page…" } else { "Pages" };
        all.extend(e.doc.pages().iter().enumerate().filter(|(i, _)| *i != e.page).map(|(i, p)| Found { group, icon: Icon::Page, words: &p.name, of: None, does: Does::Page(i) }))
    }
    if !s.pages {
        if e.doc.pages().len() > 1 {
            all.insert(0, Found { group: "Pages", icon: Icon::Files, words: t("Go to page…"), of: None, does: Does::Pages })
        }
        for (group, entries) in MENUS {
            under(k, group, icon_of(group), None, entries, &mut all)
        }
        // Those of buttons and of the menus of a click; the palette itself is one.
        let had = all.len();
        under(k, "Commands", Icon::Sparkles, None, OTHERS, &mut all);
        let known: Vec<Command> = all[..had].iter().filter_map(|f| if let Does::Command(c) = f.does { Some(c) } else { None }).collect();
        let mut i = 0;
        all.retain(|f| {
            i += 1;
            i <= had || !matches!(f.does, Does::Command(c) if c == Command::Palette || known.contains(&c))
        });
        for (icon, l) in TOOLS.iter().flat_map(|g| *g) {
            if commands::can(k, l.command) {
                all.push(Found { group: "Tools", icon: *icon, words: t(l.words), of: None, does: Does::Command(l.command) })
            }
        }
    }
    if typed.is_empty() {
        all.truncate(if s.pages { usize::MAX } else { MOST });
        return all;
    }
    let english = |f: &Found| if let Does::Command(c) = f.does { commands::line_of(c).map_or("", |l| l.words) } else { "" };
    let mut best: Vec<(u8, usize)> = all.iter().enumerate().filter_map(|(i, f)| Some((rank(f.words, &typed).into_iter().chain(rank(english(f), &typed)).chain(f.of.and_then(|o| rank(t(o), &typed).or(rank(o, &typed))).map(|r| r + 1)).min()?, i))).collect();
    best.sort();
    best.truncate(MOST);
    // The group of the best match first, and in each one the best first.
    let order = best.clone();
    let first = |g: &str| order.iter().position(|(_, i)| all[*i].group == g);
    best.sort_by_key(|(r, i)| (first(all[*i].group), *r, *i));
    let mut all: Vec<Option<Found>> = all.into_iter().map(Some).collect();
    best.into_iter().filter_map(|(_, i)| all[i].take()).collect()
}
/// What can be done now under a menu, the menus inside it laid flat.
fn under<'a>(k: &'a Kalka, group: &'static str, icon: Icon, of: Option<&'static str>, entries: &'static [Entry], out: &mut Vec<Found<'a>>) {
    for e in entries {
        match e {
            Entry::Do(l) if commands::can(k, l.command) => out.push(Found { group, icon, words: t(l.words), of, does: Does::Command(l.command) }),
            Entry::Sub(name, v) => under(k, group, icon, Some(name), v, out),
            _ => {}
        }
    }
}
fn icon_of(group: &str) -> Icon {
    match group {
        "File" => Icon::Page,
        "Edit" | "Vector" => Icon::Pencil,
        "View" => Icon::Eye,
        "Text" => Icon::Letter,
        _ => Icon::LayersTwo,
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let s = &mut k.palette;
    match m {
        Msg::Type(text) => {
            s.text = text;
            s.at = 0;
            s.moved += 1
        }
        Msg::By(n) => {
            let count = found(k).len();
            let s = &mut k.palette;
            if count > 0 {
                s.at = (s.at as isize + n).rem_euclid(count as isize) as usize;
                s.moved += 1
            }
        }
        Msg::Over(i) => s.at = i,
        Msg::Enter => run(k, k.palette.at, cx),
        Msg::Run(i) => run(k, i, cx),
        Msg::Pages(on) => *s = State { pages: on, moved: s.moved + 1, ..Default::default() },
        Msg::Close => k.pop = None,
    }
}
fn run(k: &mut Kalka, i: usize, cx: &mut Cx) {
    let Some(does) = found(k).get(i).map(|f| f.does) else { return };
    match does {
        Does::Pages => update(k, Msg::Pages(true), cx),
        Does::Page(i) => {
            k.pop = None;
            k.now_mut().show_page(i)
        }
        Does::Command(c) => {
            k.pop = None;
            commands::run(k, c, cx)
        }
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.palette;
    let list = found(k);
    // The names of groups are rows like the others, so that the list scrolls by whole rows.
    let mut rows: Vec<Result<usize, &'static str>> = vec![];
    for (i, f) in list.iter().enumerate() {
        if i == 0 || list[i - 1].group != f.group {
            rows.push(Err(f.group))
        }
        rows.push(Ok(i))
    }
    let (w, h) = ui.window();
    let wide = WIDE.min(w * 0.94);
    let tall = if rows.is_empty() { 84.0 } else { rows.len() as f32 * ROW + 8.0 }.min((h * 0.7).min(512.0) - HEAD);
    let shown = rows.iter().position(|r| *r == Ok(s.at)).map(|i| (if i == 1 { 0 } else { i }, s.moved));
    let veil = bx().fill().mid().pads(0.0, (h * 0.15).round(), 0.0, 0.0).bg(VEIL).float(Float::Middle).level(20);
    ui.col("veil", veil, |ui| sheet_of(s, ui, wide, tall, &list, &rows, shown));
}

fn sheet_of<'a>(s: &State, ui: &mut Ui<'a, crate::Msg>, wide: f32, tall: f32, list: &[Found], rows: &[Result<usize, &'static str>], shown: Option<(usize, u64)>) {
    let msg = crate::Msg::Palette;
    ui.col("palette", sheet().w(wide).round(16.0).clip(), |ui| {
        ui.row("head", bx().fill_w().h(HEAD - 1.0).mid().pads(16.0, 0.0, 14.0, 0.0), |ui| {
            if s.pages {
                ui.icon_button("back", Icon::ChevronLeft, 28.0, false, msg(Msg::Pages(false)));
            } else {
                ui.row("search", bx().size(28.0, 28.0).center(), |ui| {
                    ui.icon(Icon::Search, 18.0, INK_MUTED);
                });
            }
            ui.space(8.0);
            let hint = t(if s.pages { "Go to page…" } else { "Find or run a command…" });
            ui.field(("typed", s.pages), &s.text, Field::new(txt(14.0)).hint(hint).auto().at(bx().fill()))
                .on_text(move |t| msg(Msg::Type(t)))
                .on_key(Key::Enter, Mods::NONE, msg(Msg::Enter))
                .on_key(Key::Down, Mods::NONE, msg(Msg::By(1)))
                .on_key(Key::Up, Mods::NONE, msg(Msg::By(-1)));
            ui.icon_button("close", Icon::Close, 28.0, false, msg(Msg::Close));
        });
        ui.hline();
        if rows.is_empty() {
            ui.row("none", bx().fill_w().h(84.0).center(), |ui| {
                ui.text(t("No commands found."), txt(13.0).color(INK_MUTED));
            });
            return;
        }
        ui.list("list", bx().fill_w().h(tall).pads(7.0, 0.0, 7.0, 8.0), rows.len(), ROW, shown, |ui, i| match rows[i] {
            Err(group) => {
                ui.row(("group", group), bx().fill_w().h(ROW).pads(9.0, 10.0, 0.0, 0.0), |ui| {
                    ui.text(t(group), txt(12.0).medium().color(INK_MUTED));
                });
            }
            Ok(i) => {
                let f = &list[i];
                ui.row(i, bx().fill_w().h(ROW).mid().pads(10.0, 0.0, 6.0, 0.0).round(8.0).bg(if i == s.at { MENU_HOVER } else { Ink::CLEAR }), |ui| {
                    ui.icon(f.icon, 16.0, INK_MUTED);
                    ui.space(12.0);
                    match f.of {
                        None => {
                            ui.text(f.words, txt(14.0).fill());
                        }
                        Some(o) => {
                            ui.text(f.words, txt(14.0));
                            ui.space(8.0);
                            ui.text(t(o).trim_end_matches('…'), txt(13.0).color(INK_FAINT).fill());
                        }
                    }
                    if let Does::Command(c) = f.does {
                        for (n, cap) in commands::caps(commands::line_of(c).map_or("", |l| l.keys.split(' ').next().unwrap_or(""))).into_iter().enumerate() {
                            ui.space(4.0);
                            ui.row(("cap", n), bx().h(18.0).min_w(20.0).center().pad_xy(5.0, 0.0).round(5.0).bg(FIELD_HOVER), |ui| {
                                ui.key_words(cap, txt(11.0).color(INK_LABEL));
                            });
                        }
                    }
                })
                .on_pointer(move |p| (p.act == Act::Hover).then_some(msg(Msg::Over(i))))
                .on_click(msg(Msg::Run(i)));
            }
        });
    })
    .on_outside(msg(Msg::Close))
    .on_key(Key::Esc, Mods::NONE, msg(Msg::Close));
}

#[cfg(test)]
mod tests {
    use super::rank;

    #[test]
    fn the_start_of_a_name_counts_most() {
        assert_eq!(["Zoom in", "Reset zoom", "Unzoomed", "Zero or one map", "Open"].map(|n| rank(n, "zoom")), [Some(0), Some(1), Some(2), Some(3), None]);
        assert_eq!(rank("Show/Hide", "hi"), Some(1));
        // Two letters are in order in nearly everything.
        assert_eq!(rank("Save as", "va"), None)
    }
}
