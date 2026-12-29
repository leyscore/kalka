// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The page of the variables: the collections on one side, the table of one of them on the other.
use super::super::Pick;
use super::super::bits::*;
use super::*;
use crate::design::swatch;
use kalka_style::Fill;
use kalka_ui::theme::*;
use kalka_ui::{Align, Face, Field, Float, Item, Key, Mods, bx, title, txt};

const ROW: f32 = 49.0;
/// The narrowest a mode gets, before some of them go out of sight.
const MODE: f32 = 180.0;

pub(super) fn say_it(m: Msg) -> crate::Msg {
    msg(super::super::Msg::Var(m))
}
pub(super) fn deal(d: Deal) -> crate::Msg {
    say_it(Msg::Do(d))
}
pub(super) fn is(k: &Kalka, w: Tray) -> bool {
    is_open(k, Pick::Var(w))
}
pub(super) fn tray(k: &Kalka, w: Tray) -> crate::Msg {
    super::super::bits::open(k, Pick::Var(w))
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let s = &k.parts.vars;
    ui.col("variables", bx().fill().bg(PANEL), |ui| {
        ui.row("way", bx().fill_w().h(44.0).mid().gap(2.0).pad_xy(12.0, 0.0), |ui| {
            ui.row("back", bx().h(28.0).mid().gap(8.0).pad_xy(6.0, 0.0).round(6.0).hover(HOVER), |ui| {
                ui.icon(Icon::ChevronLeft, 14.0, if ui.hot() { INK } else { INK_MUTED });
                ui.text(t("Variables"), txt(13.0).color(INK_MUTED));
            })
            .on_click(say_it(Msg::Leave))
            .tip(t("Back to design"), "");
            if let Some(c) = s.collection() {
                ui.row("slash", bx().w(12.0).mid().center(), |ui| {
                    ui.text("/", txt(13.0).color(INK_FAINT));
                });
                ui.text(c.name.clone(), txt(13.0).medium().fill());
            }
        });
        ui.hline();
        ui.row("in", bx().fill().clip(), |ui| {
            let theme = super::super::theme::is_on(k);
            // Beside it, the page keeps what is chosen in sight.
            let beside = theme || s.coming.is_some();
            if !beside || ui.window().0 >= 1200.0 {
                ui.col("side", bx().w(240.0).fill_h(), |ui| side(k, ui));
                ui.vline()
            }
            ui.col("main", bx().fill().bg(PAGE), |ui| match s.collection() {
                _ if theme && s.coming.is_none() => super::super::theme::result(k, ui),
                Some(c) => main(k, ui, c),
                None => none(k, ui),
            });
            match &s.coming {
                Some(c) => super::coming::beside(ui, c),
                None if theme => super::super::theme::beside(k, ui),
                None => {}
            }
        });
    })
    .on_key(Key::Esc, Mods::NONE, say_it(Msg::Leave));
}

fn none(k: &Kalka, ui: &mut U) {
    ui.col("none", bx().fill().center().gap(14.0).pad(24.0), |ui| {
        let make = super::super::Deed::MakeSystem;
        let colors = if super::super::can(k, make) { k.design.made_colors(k.now().care.id) } else { &[] };
        if !colors.is_empty() {
            return found(ui, k, colors, crate::Msg::Do(crate::Command::Part(make)));
        }
        ui.icon(Icon::Palette, 28.0, INK_FAINT);
        ui.text(t("No variable yet"), txt(16.0).face(Face::Display));
        ui.row("words", bx().max_w(380.0).fill_w(), |ui| {
            ui.text(t("Keep a color, a size or a word in one place, and change it everywhere at once."), txt(13.0).line(19.0).color(INK_MUTED).center().fill().wrap());
        });
        ui.row("buttons", bx().gap(8.0), |ui| {
            ui.stack("new", bx(), |ui| {
                ui.text_button("button", t("Create variable"), true, tray(k, Tray::New));
                kinds(k, ui)
            });
            ui.text_button("import", t("Import a file"), false, say_it(Msg::Import));
            if super::super::can(k, make) {
                ui.text_button("screens", t("From your screens"), false, crate::Msg::Do(crate::Command::Part(make)));
            }
        });
    });
}
/// The design has colours of its own: they are the first variables it could have.
fn found(ui: &mut U, k: &Kalka, colors: &[kalka_style::Rgba], make: crate::Msg) {
    ui.row("colors", bx().h(72.0), |ui| {
        let all: Vec<_> = colors.iter().take(9).copied().collect();
        let wide = 72.0 + (all.len() as f32 - 1.0) * 44.0;
        ui.paint("fan", bx().size(wide, 72.0), move |p, r| {
            // Each on the one before, as chips in a hand.
            for (i, c) in all.iter().enumerate() {
                let at = kalka_gfx::Rect::new(r.x + i as f32 * 44.0, r.y, 72.0, 72.0);
                p.round(at, 36.0, PAGE);
                p.scene.rounded(at.grown(-3.0), [33.0; 4], swatch::color(*c), 1.0, LINE.of(p.light))
            }
        });
    });
    ui.space(4.0);
    ui.text(t("Your design already has its colors"), txt(20.0).face(Face::Display));
    ui.row("words", bx().max_w(400.0).fill_w(), |ui| {
        ui.text(t("Turn them into variables, with its text sizes and spaces: change one, and every screen follows."), txt(13.0).line(19.0).color(INK_MUTED).center().fill().wrap());
    });
    ui.space(2.0);
    ui.row("buttons", bx().gap(8.0), |ui| {
        ui.text_button("screens", t("Make my variables"), true, make);
        ui.stack("new", bx(), |ui| {
            ui.text_button("button", t("Start from nothing"), false, tray(k, Tray::New));
            kinds(k, ui)
        });
    });
}
/// The menu of the kinds, under what it was opened from.
fn kinds(k: &Kalka, ui: &mut U) {
    if is(k, Tray::New) {
        ui.menu("kinds", Float::Under(4.0), 170.0, KINDS.iter().map(|v| Item::new(t(kind_name(*v)), deal(Deal::New(*v))).icon(icon_of(*v))).collect(), CLOSE)
    }
}
/// A field in place of a name.
fn naming(ui: &mut U, now: &str, style: kalka_ui::Txt, done: impl Fn(String) -> Deal + 'static) {
    let was = now.to_string();
    ui.row("naming", bx().fill_w().h(style.line_height() + 8.0).mid().pad_xy(6.0, 0.0).round(4.0).bg(FIELD).border(ACCENT), |ui| {
        ui.field("name", now, Field::new(style).auto().select_all().at(bx().fill()))
            .on_commit(move |to| if to == was { say_it(Msg::Name(None)) } else { deal(done(to)) })
            .on_focus(|on| if on { msg(super::super::Msg::Typing) } else { say_it(Msg::Name(None)) })
            .on_key(Key::Esc, Mods::NONE, say_it(Msg::Name(None)));
    });
}

// ---- the collections

fn side<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let s = &k.parts.vars;
    ui.space(12.0);
    ui.row("head", bx().fill_w().h(28.0).mid().pads(22.0, 0.0, 14.0, 0.0), |ui| {
        ui.text(t("Collections"), txt(12.0).color(INK_MUTED).fill());
        small(ui, Icon::Plus, "Add a collection", deal(Deal::NewCollection))
    });
    let mut lines = vec![];
    for (i, c) in s.all.collections.iter().enumerate() {
        lines.push((i, None));
        let mut seen = std::collections::HashSet::new();
        lines.extend(c.variables.iter().filter_map(|v| v.name.split_once('/')).filter(|g| seen.insert(g.0)).map(|g| (i, Some(g.0))))
    }
    let shown = s.shown();
    ui.list("all", bx().fill().pads(12.0, 2.0, 12.0, 8.0), lines.len(), 34.0, None, |ui, at| {
        let (i, group) = lines[at];
        let c = &s.all.collections[i];
        let whole = group.is_none();
        let on = i == shown && s.group.as_deref() == group;
        ui.stack(("line", i, group), bx().fill_w().h(34.0), |ui| {
            ui.row("in", bx().fill().mid().gap(10.0).pads(if group.is_some() { 34.0 } else { 10.0 }, 0.0, 10.0, 0.0).round(8.0).bg(if on { FIELD } else { Ink::CLEAR }).hover(HOVER), |ui| {
                let n = match group {
                    Some(g) => c.variables.iter().filter(|v| is_in(&v.name, g)).count(),
                    None => c.variables.len(),
                };
                if group.is_none() {
                    ui.icon(icon_of(c.variables.first().map_or(VariableKind::Color, |v| v.kind)), 14.0, INK_MUTED);
                    if s.naming == Some(Naming::Collection(i)) {
                        return naming(ui, &c.name, txt(13.0), move |to| Deal::NameCollection(i, to));
                    }
                }
                ui.text(group.unwrap_or(&c.name).to_string(), txt(13.0).color(if group.is_none() || on { INK } else { INK_MUTED }).fill());
                ui.text(n.to_string(), txt(12.0).color(INK_FAINT));
            })
            .on_click(say_it(Msg::Go(i, group.map(String::from))))
            .on_double(if group.is_none() { say_it(Msg::Name(Some(Naming::Collection(i)))) } else { CLOSE })
            .on_right(move |_| crate::Msg::Pop(whole.then(|| super::open(Tray::Listed(i)))));
            if group.is_none() && is(k, Tray::Listed(i)) {
                ui.menu("menu", Float::Under(2.0), 200.0, collection_menu(i), CLOSE)
            }
        });
    });
    ui.row("foot", bx().fill_w().h(56.0).mid().pad_xy(10.0, 0.0), |ui| {
        ui.row("button", bx().fill_w().h(32.0).mid().gap(10.0).pad_xy(10.0, 0.0).round(8.0).hover(HOVER), |ui| {
            ui.icon(Icon::FileImport, 14.0, INK_MUTED);
            ui.text(t("Import a file"), txt(13.0).fill());
        })
        .on_click(say_it(Msg::Import));
    });
}
fn collection_menu(i: usize) -> Vec<Item<crate::Msg>> {
    vec![
        Item::new(t("Rename"), say_it(Msg::Name(Some(Naming::Collection(i))))),
        Item::LINE,
        Item::new(t("Copy all as CSS"), say_it(Msg::Css)),
        Item::new(t("Copy all for Tailwind"), say_it(Msg::Tailwind)),
        Item::new(t("Export with the styles"), say_it(Msg::Export)),
        Item::LINE,
        Item::new(t("Delete"), deal(Deal::DropCollection(i))),
    ]
}

// ---- the table

enum Line {
    Head(String, usize),
    /// A variable, and whether it is the first and the last of its card.
    One(usize, bool, bool),
    Foot,
}

fn lines(s: &State, c: &Collection) -> Vec<(Line, f32)> {
    let q = s.find.trim().to_lowercase();
    let fits = |v: &Variable| {
        s.kind.is_none_or(|k| v.kind == k) && s.group.as_deref().is_none_or(|g| is_in(&v.name, g)) && (q.is_empty() || v.name.to_lowercase().contains(&q) || v.prop.contains(&q) || v.values.iter().any(|x| x.to_lowercase().contains(&q)))
    };
    // Those of a group stand together, whatever is between them in the file.
    let mut groups: Vec<(&str, Vec<usize>)> = vec![];
    let mut at: HashMap<&str, usize> = HashMap::new();
    for (i, v) in c.variables.iter().enumerate().filter(|v| fits(v.1)) {
        let g = split(&v.name).0;
        let n = *at.entry(g).or_insert_with(|| {
            groups.push((g, vec![]));
            groups.len() - 1
        });
        groups[n].1.push(i)
    }
    // Those in no group come first.
    groups.sort_by_key(|g| !g.0.is_empty());
    let mut out = vec![];
    for (g, all) in groups {
        if !g.is_empty() {
            out.push((Line::Head(g.into(), all[0]), 48.0))
        }
        let n = all.len();
        out.extend(all.into_iter().enumerate().map(|(k, i)| (Line::One(i, k == 0, k + 1 == n), ROW)))
    }
    out.push((Line::Foot, 70.0));
    out
}

fn main(k: &Kalka, ui: &mut U, c: &Collection) {
    let s = &k.parts.vars;
    let at = s.shown();
    ui.row("top", bx().fill_w().h(96.0).pads(24.0, 22.0, 24.0, 0.0), |ui| {
        ui.col("names", bx().fill_w().gap(6.0), |ui| {
            ui.row("name", bx().fill_w().h(30.0).mid().gap(8.0), |ui| {
                ui.text(c.name.clone(), txt(24.0).face(Face::Display).line(30.0));
                small_menu(ui, k, Icon::More, "More", Pick::Var(Tray::Collection), || collection_menu(at));
            });
            let n = c.variables.len();
            ui.text(if n == 1 { t("1 variable").to_string() } else { say("{0} variables", &[&n]) }, txt(13.0).color(INK_MUTED));
        });
        ui.row("tools", bx().h(60.0).align(Align::End).gap(8.0), |ui| {
            ui.row("find", bx().size(176.0, 28.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.icon(Icon::Search, 14.0, INK_FAINT);
                ui.field("words", &s.find, Field::new(txt(13.0)).hint(t("Find a variable")).at(bx().fill())).on_text(|w| say_it(Msg::Find(w))).on_key(Key::Esc, Mods::NONE, say_it(Msg::Find(String::new())));
            });
            ui.stack("filter", bx().size(28.0, 28.0).center(), |ui| {
                ui.small_button("button", Icon::Filter, s.kind.is_some() || is(k, Tray::Filter), tray(k, Tray::Filter)).tip(t("Show one kind"), "");
                if is(k, Tray::Filter) {
                    let mut all = vec![Item::new(t("All kinds"), say_it(Msg::Kind(None))).on(s.kind.is_none()), Item::LINE];
                    all.extend(KINDS.iter().map(|v| Item::new(t(kind_name(*v)), say_it(Msg::Kind(Some(*v)))).icon(icon_of(*v)).on(s.kind == Some(*v))));
                    ui.menu("menu", Float::UnderRight(4.0), 170.0, all, CLOSE)
                }
            });
            ui.stack("code", bx().size(28.0, 28.0).center(), |ui| {
                ui.small_button("button", Icon::Code, s.code, say_it(Msg::Code)).tip(t("Names in the code"), "");
            });
        });
    });
    let spot = ui.id_of("table");
    ui.watch(spot);
    let place = ui.was_at(spot);
    let wide = place.map_or(900.0, |r| r.w) - 48.0 - 60.0;
    let fit = ((wide - 200.0) / MODE).floor().max(1.0) as usize;
    let n = fit.min(c.modes.len());
    let from = s.from.min(c.modes.len() - n);
    ui.row("modes", bx().fill_w().h(52.0).mid().pads(40.0, 0.0, 24.0, 0.0), |ui| {
        ui.row("name", bx().fill_w().mid(), |ui| {
            ui.text(t("Name"), txt(12.0).color(INK_MUTED).fill());
        });
        for m in from..from + n {
            mode(k, ui, c, m)
        }
        ui.row("more", bx().w(60.0).mid().justify(Align::End).gap(2.0), |ui| {
            if n < c.modes.len() {
                let to = if from + n < c.modes.len() { from + 1 } else { 0 };
                small(ui, Icon::Chevron, "See the other modes", say_it(Msg::Modes(to)))
            }
            small(ui, Icon::Plus, "Add a mode", deal(Deal::NewMode(c.default_mode)))
        });
    });
    let all = lines(s, c);
    let sight = place.map_or(ui.window().1, |r| r.h);
    let seen = ui.scrolled("table");
    ui.col("table", bx().fill().pads(24.0, 0.0, 24.0, 16.0).scroll(), |ui| {
        let (mut y, mut before, mut after) = (0.0, 0.0, 0.0);
        let mut shown = vec![];
        for (l, h) in &all {
            if y + h < seen - 100.0 { before += h } else if y > seen + sight + 100.0 { after += h } else { shown.push((l, *h)) }
            y += h
        }
        ui.rect("before", bx().fill_w().h(before));
        for (l, h) in shown {
            match l {
                Line::Head(g, first) => group(k, ui, g, *first),
                Line::One(i, first, last) => one(k, ui, c, *i, (*first, *last), from..from + n),
                Line::Foot => {
                    ui.col("foot", bx().fill_w().h(h).pads(0.0, 18.0, 0.0, 0.0).gap(10.0), |ui| {
                        if all.len() == 1 && !c.variables.is_empty() {
                            note(ui, t("No variable fits what you look for."))
                        }
                        ui.stack("new", bx(), |ui| {
                            ui.row("button", bx().h(28.0).mid().gap(6.0).pad_xy(9.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                                ui.icon(Icon::Plus, 12.0, INK);
                                ui.text(t("Create variable"), txt(13.0));
                            })
                            .on_click(tray(k, Tray::New));
                            kinds(k, ui)
                        });
                    });
                }
            }
        }
        ui.rect("after", bx().fill_w().h(after));
    });
}

fn mode(k: &Kalka, ui: &mut U, c: &Collection, m: usize) {
    let s = &k.parts.vars;
    ui.row(("mode", m), bx().fill_w().h(44.0).mid().gap(4.0).pads(0.0, 0.0, 8.0, 0.0), |ui| {
        ui.col("words", bx().fill_w().gap(2.0), |ui| {
            if s.naming == Some(Naming::Mode(m)) {
                return naming(ui, &c.modes[m].name, txt(13.0).semibold(), move |to| Deal::NameMode(m, to));
            }
            ui.row("name", bx().fill_w().h(18.0).mid().gap(6.0), |ui| {
                ui.text(c.modes[m].name.clone(), txt(13.0).semibold());
                if c.shown == m && c.modes.len() > 1 {
                    ui.stack("eye", bx().size(14.0, 14.0), |ui| {
                        ui.icon(Icon::Eye, 12.0, INK_MUTED);
                    })
                    .tip(t("The canvas shows this mode"), "");
                }
            })
            .on_double(say_it(Msg::Name(Some(Naming::Mode(m)))));
            if s.naming == Some(Naming::Condition(m)) {
                return naming(ui, &c.modes[m].condition, txt(12.0).mono(), move |to| Deal::Condition(m, to));
            }
            ui.text(super::when(c, m), txt(12.0).color(INK_FAINT).fill());
        });
        small_menu(ui, k, Icon::ChevronDown, "What to do with this mode", Pick::Var(Tray::Mode(m)), || {
            let mut all = vec![Item::new(t("Rename"), say_it(Msg::Name(Some(Naming::Mode(m)))))];
            if m != c.default_mode {
                all.push(Item::new(t("When it applies"), say_it(Msg::Name(Some(Naming::Condition(m))))));
                all.extend([("When the person prefers dark", "@media (prefers-color-scheme: dark)"), ("When the person prefers light", "@media (prefers-color-scheme: light)"), ("With the class “dark”", ".dark"), ("With its attribute", "")].map(|(words, css)| Item::new(t(words), deal(Deal::Condition(m, css.into()))).on(c.modes[m].condition == css)));
            }
            all.push(Item::LINE);
            all.push(Item::new(t("Show on the canvas"), say_it(Msg::Look(m))).on(c.shown == m));
            if m != c.default_mode {
                all.push(Item::new(t("Make it the default"), deal(Deal::FirstMode(m))))
            }
            all.push(Item::new(t("Duplicate"), deal(Deal::NewMode(m))));
            if c.modes.len() > 1 {
                all.extend([Item::LINE, Item::new(t("Delete"), deal(Deal::DropMode(m)))])
            }
            all
        })
    });
}

fn group(k: &Kalka, ui: &mut U, g: &str, first: usize) {
    let s = &k.parts.vars;
    ui.row(("group", g), bx().fill_w().h(48.0).align(Align::End).pads(2.0, 0.0, 0.0, 6.0), |ui| {
        if s.naming == Some(Naming::Group(first)) {
            let was = g.to_string();
            ui.row("field", bx().w(240.0), |ui| naming(ui, g, title(), move |to| Deal::NameGroup(was.clone(), to)));
            return;
        }
        ui.row("name", bx().h(24.0).mid().gap(4.0), |ui| {
            ui.text(g.replace('/', " / "), title());
            if ui.hot() || is(k, Tray::Group(first)) {
                small_menu(ui, k, Icon::More, "What to do with this group", Pick::Var(Tray::Group(first)), || {
                    vec![Item::new(t("Rename"), say_it(Msg::Name(Some(Naming::Group(first))))), Item::new(t("Delete"), deal(Deal::DropGroup(g.into())))]
                })
            }
        })
        .on_double(say_it(Msg::Name(Some(Naming::Group(first)))));
    });
}

fn one(k: &Kalka, ui: &mut U, c: &Collection, i: usize, (first, last): (bool, bool), modes: std::ops::Range<usize>) {
    let s = &k.parts.vars;
    let v = &c.variables[i];
    let r = |on: bool| if on { 10.0 } else { 0.0 };
    ui.stack(("one", &v.id), bx().fill_w().h(ROW), |ui| {
        let lit = is(k, Tray::Card(i)) || is(k, Tray::Row(i)) || is(k, Tray::Beside(i));
        ui.row("line", bx().fill().mid().pads(16.0, 0.0, 0.0, 0.0).rounds([r(first), r(first), r(last), r(last)]).bg(if lit { FIELD_HOVER } else { FIELD }).hover(FIELD_HOVER), |ui| {
            ui.stack("name", bx().fill_w().fill_h(), |ui| {
                ui.row("words", bx().fill().mid().gap(8.0).pads(0.0, 0.0, 12.0, 0.0), |ui| {
                    ui.text(split(&v.name).1.to_string(), txt(13.0));
                    if v.hidden {
                        ui.icon(Icon::EyeOff, 12.0, INK_FAINT);
                    }
                    if s.code {
                        ui.text(v.prop.clone(), txt(12.0).mono().color(INK_FAINT).fill());
                    }
                })
                .on_click(tray(k, Tray::Card(i)))
                .on_right(move |_| crate::Msg::Pop(Some(super::open(Tray::Beside(i)))));
                if is(k, Tray::Card(i)) {
                    ui.popover("card", Float::Under(2.0), bx().w(320.0), CLOSE, |ui| cell::card(k, ui, c, i));
                } else if is(k, Tray::Scopes(i)) {
                    cell::places(k, ui, c, i)
                } else if is(k, Tray::Beside(i)) {
                    ui.menu("menu", Float::Under(2.0), 180.0, row_menu(c, i), CLOSE)
                }
            });
            for m in modes {
                value(k, ui, c, i, m)
            }
            ui.row("end", bx().w(60.0).fill_h().mid().justify(Align::End).pads(0.0, 0.0, 12.0, 0.0), |ui| {
                small(ui, Icon::More, "More", crate::Msg::Pop(Some(super::open(Tray::Row(i)))));
                if is(k, Tray::Row(i)) {
                    ui.menu("menu", Float::UnderRight(-8.0), 180.0, row_menu(c, i), CLOSE)
                }
            });
        });
        if !last {
            ui.rect("under", bx().fill_w().h(1.0).bg(LINE).float(Float::At(0.0, ROW - 1.0)));
        }
    });
}
fn row_menu(c: &Collection, i: usize) -> Vec<Item<crate::Msg>> {
    // Up and down among those of its group.
    let of = split(&c.variables[i].name).0;
    let near = |mut all: Box<dyn Iterator<Item = usize>>| all.find(|j| split(&c.variables[*j].name).0 == of);
    let mut v = vec![Item::new(t("Edit"), crate::Msg::Pop(Some(super::open(Tray::Card(i))))), Item::new(t("Duplicate"), deal(Deal::Twin(i))), Item::LINE];
    if let Some(j) = near(Box::new((0..i).rev())) {
        v.push(Item::new(t("Move up"), deal(Deal::Move(i, j))))
    }
    if let Some(j) = near(Box::new(i + 1..c.variables.len())) {
        v.push(Item::new(t("Move down"), deal(Deal::Move(i, j))))
    }
    v.push(Item::new(t("Delete"), deal(Deal::Drop(i))));
    v
}

fn value(k: &Kalka, ui: &mut U, c: &Collection, i: usize, m: usize) {
    let s = &k.parts.vars;
    let v = &c.variables[i];
    let css = c.value(v, m);
    let link = s.linked(css);
    ui.stack(("value", m), bx().fill_w().fill_h(), |ui| {
        ui.row("in", bx().fill().mid().gap(8.0).pads(0.0, 0.0, 10.0, 0.0), |ui| {
            let end = if link.is_some() { s.worth(s.shown(), v, m) } else { css };
            match v.kind {
                VariableKind::Color => {
                    if let Some(color) = Rgba::parse(end) {
                        ui.paint("square", bx().size(18.0, 18.0), move |p, r| swatch::swatch(p, r, 5.0, &Fill::solid(color)));
                    }
                }
                VariableKind::Flag if link.is_none() => {
                    ui.toggle("on", css == "true", deal(Deal::Set(i, m, (css != "true").to_string())));
                }
                _ => {}
            }
            match link {
                Some(to) => {
                    ui.row("link", bx().h(22.0).mid().pad_xy(7.0, 0.0).round(5.0).bg(PILL), |ui| {
                        ui.text(to.name.clone(), txt(12.0).fill());
                    });
                }
                None => {
                    ui.text(told(v.kind, css), txt(13.0).color(if css.is_empty() { INK_FAINT } else { INK }).fill());
                }
            }
        })
        .on_click(tray(k, Tray::Cell(i, m)));
        if is(k, Tray::Cell(i, m)) {
            ui.popover("cell", Float::Under(2.0), bx().w(264.0), CLOSE, |ui| cell::view(k, ui, c, i, m));
        }
    });
}
