// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The modes variables are read in: the theme of the file and of a frame, and any other collection's.
//! A theme is a mode of a collection that holds colours.
use super::bits::*;
use super::{Msg, Pop};
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, Name};
use kalka_edit::Editor;
use kalka_parts::variables::{Collection, VariableKind, Variables};
use kalka_style::flow;
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Item, bx, txt};

/// What the picked layers ask of one collection.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Asked {
    /// The mode they set themselves; the inner `None` is "the one around", the outer one says that they differ.
    pub own: Option<Option<usize>>,
    /// The mode they would have without their own, when it is the same for all.
    around: Option<usize>,
}

/// The variables of the document shown, and what the picked layers ask of each collection. Kept from one
/// frame to the next.
#[derive(Default)]
pub struct Modes {
    pub vars: Variables,
    asked: Vec<Asked>,
    of: (u64, usize, Vec<Id>),
    /// The frame whose choices show though it follows the page.
    shown_on: Option<Id>,
}

impl Modes {
    pub fn follow(&mut self, tab: usize, e: &Editor) {
        if self.of.0 == e.doc.rev() && self.of.1 == tab && self.of.2 == e.picked() {
            return;
        }
        if self.of.1 != tab || !self.vars.is_of(&e.doc) {
            self.vars = Variables::of(&e.doc)
        }
        if self.of.1 != tab || self.of.2 != e.picked() {
            self.shown_on = None
        }
        self.asked = self.vars.collections.iter().map(|c| self.asked_of(&e.doc, e.picked(), c)).collect();
        self.of = (e.doc.rev(), tab, e.picked().to_vec())
    }
    fn asked_of(&self, d: &Doc, picked: &[Id], c: &Collection) -> Asked {
        if c.modes.len() < 2 {
            return Asked::default();
        }
        let (switch, words) = (Name::of(&c.switch()), c.words());
        let own = |id: Id| d.node(id).attr(switch).and_then(|w| words.iter().position(|x| x == w));
        let around = |id: Id| d.parent(id).and_then(|p| self.vars.mode_on(d, p, c)).unwrap_or(c.shown);
        let same = |f: &dyn Fn(Id) -> Option<usize>| {
            let first = f(*picked.first()?);
            picked.iter().all(|i| f(*i) == first).then_some(first)
        };
        Asked { own: same(&own), around: same(&|i| Some(around(i))).flatten() }
    }
    fn many(&self) -> impl Iterator<Item = (usize, &Collection)> {
        self.vars.collections.iter().enumerate().filter(|c| c.1.modes.len() > 1)
    }
    fn themes(&self) -> impl Iterator<Item = (usize, &Collection)> {
        self.many().filter(|c| c.1.variables.iter().any(|v| v.kind == VariableKind::Color))
    }
}

/// Shows a mode on the canvas, wherever a layer does not ask for its own.
pub fn show(k: &mut Kalka, collection: usize, mode: usize) {
    k.pop = None;
    k.follow_design();
    let doc = &mut k.tabs[k.tab].edit.doc;
    k.design.modes.vars.show_mode(doc, collection, mode)
}
/// Gives the picked layers a mode of their own, or the one around them.
pub fn set(k: &mut Kalka, collection: usize, mode: Option<usize>) {
    k.pop = None;
    k.follow_design();
    // The choices of a frame stay in sight when it goes back to the page's.
    k.design.modes.shown_on = k.now().edit.picked().first().copied();
    let Some(c) = k.design.modes.vars.collections.get(collection) else { return };
    let (switch, word) = (Name::of(&c.switch()), mode.and_then(|m| c.words().get(m).cloned()));
    k.redesign("Set variable mode", false, |p| {
        for id in p.e.picked().to_vec() {
            match &word {
                Some(w) => p.e.doc.set_attr(id, switch, w),
                None => p.e.doc.remove_attr(id, switch),
            }
        }
    })
}
/// Shows the choices of a frame that follows the page.
pub fn open_theme(k: &mut Kalka) {
    k.design.modes.shown_on = k.now().edit.picked().first().copied()
}

/// Up to this many choices are side by side; more are a menu.
const ABREAST: usize = 4;

fn new_theme(ui: &mut U) {
    small(ui, Icon::Plus, "Create theme", false, crate::Msg::Parts(crate::parts::Msg::Theme))
}
fn all_variables(ui: &mut U) {
    small(ui, Icon::External, "Open variables", false, crate::Msg::Parts(crate::parts::Msg::Variables))
}
/// The names of the theme and of the variables of a page that has none, for the first ones to be made.
pub fn none_yet(ui: &mut U, c: Cards) {
    let m = &c.k.design.modes;
    if m.themes().next().is_none() {
        empty(ui, "Theme", new_theme)
    }
    if m.vars.is_empty() {
        empty(ui, "Variables", all_variables)
    }
}

/// The theme the canvas shows, when nothing is picked.
pub fn of_page(ui: &mut U, c: Cards) {
    let m = &c.k.design.modes;
    if m.themes().next().is_none() {
        return;
    }
    ui.col("theme", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Theme", new_theme);
        for (i, k) in m.themes() {
            let all = (0..k.modes.len()).map(|m| (k.modes[m].name.clone(), k.shown == m, Msg::ShowMode(i, m))).collect();
            choices(ui, c, i, m.themes().nth(1).map(|_| k.name.as_str()), all)
        }
        hint(ui, "Shown on every layer without a theme of its own.")
    });
}
/// The theme of a frame, for all it holds. `lined`: names of empty sections come before; it says so for
/// what follows.
pub fn of_frame(ui: &mut U, c: Cards, lined: bool) -> bool {
    let m = &c.k.design.modes;
    let e = &c.k.now().edit;
    let [id] = e.picked() else { return lined };
    if m.themes().next().is_none() || !flow::is_frame(&e.doc, *id) {
        return lined;
    }
    let own = |i: usize| m.asked[i].own.flatten();
    if m.shown_on != Some(*id) && m.themes().all(|(i, _)| own(i).is_none()) {
        if !lined {
            super::hair(ui, "Theme")
        }
        empty(ui, "Theme", |ui| {
            ui.row("same", bx().h(24.0).mid().pads(0.0, 0.0, 5.0, 0.0), |ui| {
                let ink = if ui.hot() { INK } else { INK_MUTED };
                ui.text(t("same as the page"), txt(13.0).color(ink));
            })
            .on_click(msg(Msg::OpenTheme));
        });
        return true;
    }
    ui.col("theme", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Theme", |_| {});
        for (i, k) in m.themes() {
            let mut all = vec![(t("Auto").to_string(), own(i).is_none(), Msg::Mode(i, None))];
            all.extend((0..k.modes.len()).map(|m| (k.modes[m].name.clone(), own(i) == Some(m), Msg::Mode(i, Some(m)))));
            choices(ui, c, i, m.themes().nth(1).map(|_| k.name.as_str()), all)
        }
        hint(ui, "This frame and everything inside it.")
    });
    false
}
fn choices(ui: &mut U, c: Cards, i: usize, name: Option<&str>, all: Vec<(String, bool, Msg)>) {
    ui.col(("theme", i), bx().fill_w().gap(4.0), |ui| {
        if let Some(n) = name {
            ui.text(n, txt(12.0).line(18.0).color(INK_MUTED).fill());
        }
        if all.len() > ABREAST {
            let now = all.iter().find(|a| a.1).map_or("", |a| a.0.as_str()).to_string();
            return choice(ui, c, &now, Pop::Mode(i), || all.into_iter().map(|(n, on, m)| Item::new(n, msg(m)).on(on)).collect());
        }
        ui.segments("modes", |ui| {
            for (j, (name, on, m)) in all.into_iter().enumerate() {
                ui.segment(j, &name, on, msg(m));
            }
        });
    });
}
pub fn hint(ui: &mut U, words: &'static str) {
    ui.text(t(words), txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
}

/// The button beside "Appearance" with the modes of every collection.
pub fn button(ui: &mut U, c: Cards) {
    let m = &c.k.design.modes;
    if m.many().next().is_none() {
        return;
    }
    ui.stack("modes", bx(), |ui| {
        small(ui, Icon::Hexagon, "Variable modes", c.is_open(Pop::Modes), open(c, Pop::Modes));
        if c.is_open(Pop::Modes) {
            let mut items = vec![];
            for (i, k) in m.many() {
                if !items.is_empty() {
                    items.push(Item::LINE)
                }
                items.push(Item::title(k.name.clone()));
                items.extend(modes_of(m, i, k).skip(1))
            }
            ui.menu("menu", Float::UnderRight(4.0), 180.0, items, CLOSE)
        }
    });
}
/// "Auto", then each mode, as the picked layers have them.
fn modes_of<'a>(m: &'a Modes, i: usize, k: &'a Collection) -> impl Iterator<Item = Item<crate::Msg>> + 'a {
    let a = m.asked[i];
    let around = a.around.map_or(t("Mixed"), |m| &k.modes[m].name);
    let auto = Item::new(format!("{} ({around})", t("Auto")), msg(Msg::Mode(i, None))).on(a.own == Some(None));
    std::iter::once(auto).chain(k.modes.iter().enumerate().map(move |(n, x)| Item::new(x.name.clone(), msg(Msg::Mode(i, Some(n)))).on(a.own == Some(Some(n)))))
}
/// A line for each collection the picked layers ask a mode of. The theme of a frame has its own section.
pub fn rows(ui: &mut U, c: Cards) {
    let m = &c.k.design.modes;
    let e = &c.k.now().edit;
    let has_theme = matches!(e.picked(), [id] if flow::is_frame(&e.doc, *id));
    for (i, k) in m.many() {
        let own = m.asked[i].own;
        if own == Some(None) || has_theme && m.themes().any(|t| t.0 == i) {
            continue;
        }
        line(ui, ("mode", i), |ui| {
            ui.row("name", bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
                ui.icon(Icon::Hexagon, 12.0, INK_MUTED);
                ui.text(&k.name, txt(12.0).color(INK_MUTED).fill());
            });
            let now = own.flatten().map_or(t("Mixed"), |n| &k.modes[n].name);
            choice(ui, c, now, Pop::Mode(i), || modes_of(m, i, k).collect())
        })
    }
}

/// How many variables the file has.
pub fn variables(ui: &mut U, c: Cards) {
    let v = &c.k.design.modes.vars;
    if v.is_empty() {
        return;
    }
    ui.col("variables", bx().fill_w().pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Variables", all_variables);
        for (name, n) in [("Variables", v.len()), ("Collections", v.collections.len())] {
            ui.row(("count", name), bx().fill_w().h(20.0).mid(), |ui| {
                ui.text(t(name), txt(12.0).color(INK_MUTED).fill());
                ui.text(n.to_string(), txt(12.0).color(INK_MUTED));
            });
        }
    });
}
