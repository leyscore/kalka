// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Local styles: their list on the page, the card that changes one, and in a section of the right
//! panel the button that gives one and the line of the one in use.
use super::Pick;
use super::bits::*;
use crate::design::{Cards, one_list, swatch};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id};
use kalka_parts::styles::{self as model, StyleUse};
use kalka_style::{Rules, Said, paint};
use kalka_ui::theme::*;
use kalka_ui::{Act, Align, Cursor, Field, Float, Icon, Ink, Item, Key, Mods, bx, title, txt};

const ROW: f32 = 28.0;

#[derive(Clone, Debug)]
pub enum Msg {
    Find(String),
    /// Asks for the name of a new style, or no more.
    New(bool),
    Name(String),
    /// Makes one of what the selection has.
    Create(StyleUse),
    /// The selection uses it, or none.
    Use(StyleUse, Option<Id>),
    /// Opens the card of one, from a section or from the list.
    Card(Option<(Id, Option<StyleUse>)>),
    /// One is named in the list.
    Naming(Option<Id>),
    Rename(Id, String),
    Describe(Id, String),
    Duplicate(Id),
    Delete(Id),
    /// Puts one before another of its list, or last.
    Move(Id, Option<Id>),
    /// Carried down by so much from its place, and whether it is let go.
    Carry(Id, f32, bool),
}
fn say_it(m: Msg) -> crate::Msg {
    msg(super::Msg::Style(m))
}

#[derive(Default)]
pub struct State {
    find: String,
    /// The name of a style being made.
    new: Option<String>,
    /// Where the open card was opened from: a section, or the list. The style is the right panel's to know.
    from: Option<StyleUse>,
    naming: Option<Id>,
    carried: Option<(Id, f32)>,
}

/// How a list calls them, a section, and none of them.
fn names(u: StyleUse) -> (&'static str, &'static str) {
    match u.kind() {
        "FILL" => ("Color styles", "No color style yet"),
        "TEXT" => ("Text styles", "No text style yet"),
        "EFFECT" => ("Effect styles", "No effect style yet"),
        _ => ("Grid styles", "No grid style yet"),
    }
}
/// The folder of a style and its name in it.
fn split(name: &str) -> (&str, &str) {
    name.rsplit_once('/').map_or(("", name), |(a, b)| (a.trim(), b.trim()))
}
/// The styles used one way as the lists show them: those outside any folder, then folder by folder.
fn shown(d: &Doc, u: StyleUse, find: &str) -> Vec<(Id, String)> {
    let find = find.trim().to_lowercase();
    let all: Vec<_> = model::styles(d, u).into_iter().map(|i| (i, d.layer_name(i))).filter(|s| find.is_empty() || s.1.to_lowercase().contains(&find)).collect();
    let mut folders = vec![""];
    for (_, n) in &all {
        if !folders.contains(&split(n).0) {
            folders.push(split(n).0)
        }
    }
    folders.iter().flat_map(|f| all.iter().filter(move |s| split(&s.1).0 == *f).cloned()).collect()
}

impl Kalka {
    /// Before each frame: a card of a style that is gone closes.
    pub(super) fn follow_styles(&mut self) {
        let d = &self.tabs[self.tab].edit.doc;
        if self.design.style().is_some_and(|s| d.page_of(s).is_none()) {
            self.design.set_style(None)
        }
        if !matches!(self.pop, Some(crate::shell::Pop::Parts(Pick::Styles(_)))) {
            self.parts.styles.find.clear();
            self.parts.styles.new = None
        }
    }
    /// Changes the styles of the picked layers that can have one, in one step.
    fn restyle(&mut self, label: &str, u: StyleUse, f: impl FnOnce(&mut Doc, &[Id])) {
        let e = &mut self.now_mut().edit;
        e.end_typing();
        let ids: Vec<Id> = e.picked().iter().copied().filter(|i| model::takes_style(&e.doc, *i, u)).collect();
        if !ids.is_empty() {
            e.doc.begin(label);
            f(&mut e.doc, &ids);
            e.doc.commit()
        }
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Find(s) => k.parts.styles.find = s,
        Msg::New(on) => k.parts.styles.new = on.then(String::new),
        Msg::Name(s) => k.parts.styles.new = Some(s),
        Msg::Create(u) => {
            let name = k.parts.styles.new.take().unwrap_or_default();
            if name.trim().is_empty() {
                return k.parts.styles.new = Some(name);
            }
            k.pop = None;
            k.restyle("Create style", u, |d, ids| {
                let s = model::add_style(d, u, &name, Some(ids[0]));
                for i in &ids[1..] {
                    model::use_style(d, *i, u, Some(s))
                }
            })
        }
        Msg::Use(u, s) => {
            k.pop = None;
            k.design.set_style(None);
            k.restyle(if s.is_some() { "Apply style" } else { "Detach style" }, u, |d, ids| ids.iter().for_each(|i| model::use_style(d, *i, u, s)))
        }
        Msg::Card(to) => {
            k.pop = None;
            k.now_mut().edit.end_typing();
            k.parts.styles.from = to.and_then(|t| t.1);
            k.design.set_style(to.map(|t| t.0))
        }
        Msg::Naming(id) => (k.pop, k.parts.styles.naming) = (None, id),
        Msg::Rename(id, to) => {
            k.parts.styles.naming = None;
            model::rename_style(&mut k.now_mut().edit.doc, id, &to)
        }
        Msg::Describe(id, to) => model::describe_style(&mut k.now_mut().edit.doc, id, &to),
        Msg::Duplicate(id) => {
            k.pop = None;
            model::duplicate_style(&mut k.now_mut().edit.doc, id);
        }
        Msg::Delete(id) => {
            k.pop = None;
            k.design.set_style(None);
            model::remove_style(&mut k.now_mut().edit.doc, id)
        }
        Msg::Move(id, before) => {
            k.pop = None;
            model::move_style(&mut k.now_mut().edit.doc, id, before)
        }
        Msg::Carry(id, by, false) => k.parts.styles.carried = (by.abs() > 3.0 || k.parts.styles.carried.is_some()).then_some((id, by)),
        Msg::Carry(id, by, true) => {
            if k.parts.styles.carried.take().is_none() {
                return;
            }
            let d = &k.now().edit.doc;
            let Some((all, from, to)) = spot(d, id, by) else { return };
            if from != to {
                // Before the one now there, or after it when it goes down.
                let before = if to < from { Some(all[to]) } else { after(d, all[to]) };
                model::move_style(&mut k.now_mut().edit.doc, id, before)
            }
        }
    }
}
fn use_of(d: &Doc, id: Id) -> Option<StyleUse> {
    let kind = model::style_kind(d, id)?;
    StyleUse::ALL.into_iter().find(|u| u.kind() == kind)
}
fn after(d: &Doc, id: Id) -> Option<Id> {
    let all = model::styles(d, use_of(d, id)?);
    all.get(all.iter().position(|i| *i == id)? + 1).copied()
}
/// Those of the folder of a style, where it is among them, and where it would be carried down by this.
fn spot(d: &Doc, id: Id, by: f32) -> Option<(Vec<Id>, usize, usize)> {
    let name = d.layer_name(id);
    let all: Vec<Id> = shown(d, use_of(d, id)?, "").into_iter().filter(|s| split(&s.1).0 == split(&name).0).map(|s| s.0).collect();
    let from = all.iter().position(|i| *i == id)?;
    let to = (from as f32 + (by / ROW).round()).clamp(0.0, all.len() as f32 - 1.0) as usize;
    Some((all, from, to))
}

// ---- what one looks like

/// A colour, the letters of a text, or a drawing for the others.
fn picture(ui: &mut U, d: &Doc, id: Id, u: StyleUse) {
    match u.kind() {
        "FILL" => {
            let rules = Rules::default();
            // The highest that shows.
            let f = paint::fills(Said { doc: d, rules: &rules }, id).into_iter().rfind(|f| f.shown);
            ui.paint("paint", bx().size(16.0, 16.0), move |p, r| match &f {
                Some(f) => swatch::swatch(p, r, 8.0, f),
                None => p.round(r, 8.0, FIELD_HOVER),
            });
        }
        "TEXT" => {
            ui.row("letters", bx().size(18.0, 18.0).center(), |ui| {
                let bold = d.style(id, "font-weight").parse::<f32>().is_ok_and(|w| w >= 600.0);
                let look = txt(12.0).color(INK_MUTED);
                ui.text("Ag", if bold { look.semibold() } else { look });
            });
        }
        "EFFECT" => {
            ui.icon(Icon::Drop, 14.0, INK_MUTED);
        }
        _ => {
            ui.icon(Icon::GuideColumns, 14.0, INK_MUTED);
        }
    }
}
/// `16/24`, `16/1.5`: the size of a text and its lines.
fn measure(d: &Doc, id: Id) -> String {
    let bare = |n: &str| d.style(id, n).trim_end_matches("px").to_string();
    match (bare("font-size"), bare("line-height")) {
        (s, l) if l.is_empty() || l == "normal" => s,
        (s, l) => format!("{s}/{l}"),
    }
}
fn line(ui: &mut U, d: &Doc, id: Id, u: StyleUse, name: &str) {
    picture(ui, d, id, u);
    ui.text(name, txt(13.0).fill());
    if u == StyleUse::Text {
        ui.text(measure(d, id), txt(12.0).color(INK_FAINT));
    }
}
fn folder(ui: &mut U, name: &str) {
    ui.row(("folder", name), bx().fill_w().h(24.0).mid(), |ui| {
        ui.text(name.replace('/', " / "), txt(12.0).color(INK_FAINT).fill());
    });
}

// ---- the list of the page

/// The section of the page that lists the styles of the document.
pub(crate) fn local_styles<'a>(ui: &mut U<'a>, k: &'a Kalka) {
    let d = &k.now().edit.doc;
    if [StyleUse::Text, StyleUse::Fill, StyleUse::Effect, StyleUse::Grid].iter().all(|u| shown(d, *u, "").is_empty()) {
        return;
    }
    ui.col("local styles", bx().fill_w().pads(0.0, 0.0, 0.0, 10.0), |ui| {
        ui.row("head", bx().fill_w().h(36.0).mid(), |ui| {
            ui.text(t("Local styles"), title());
        });
        for u in [StyleUse::Text, StyleUse::Fill, StyleUse::Effect, StyleUse::Grid] {
            let all = shown(d, u, "");
            if all.is_empty() {
                continue;
            }
            ui.row(("kind", u), bx().fill_w().h(26.0).mid(), |ui| {
                ui.text(t(names(u).0), txt(12.0).color(INK_MUTED));
            });
            let mut last = String::new();
            for (id, name) in all {
                let (f, name) = split(&name);
                if f != last {
                    folder(ui, f);
                    last = f.into()
                }
                listed(ui, k, id, u, name)
            }
        }
    });
}
fn listed<'a>(ui: &mut U<'a>, k: &'a Kalka, id: Id, u: StyleUse, name: &str) {
    let d = &k.now().edit.doc;
    let s = &k.parts.styles;
    ui.stack(("style", id), bx().fill_w().h(ROW), |ui| {
        if s.naming == Some(id) {
            let was = d.layer_name(id);
            ui.row("naming", bx().fill().mid().pad_xy(6.0, 0.0).round(6.0).bg(FIELD).border(ACCENT), |ui| {
                ui.field("name", &was, Field::new(txt(13.0)).auto().select_all().at(bx().fill()))
                    .on_commit(move |to| say_it(Msg::Rename(id, to)))
                    .on_focus(|on| if on { msg(super::Msg::Typing) } else { say_it(Msg::Naming(None)) })
                    .on_key(Key::Esc, Mods::NONE, say_it(Msg::Naming(None)));
            });
            return;
        }
        let card = k.design.style() == Some(id) && s.from.is_none();
        let menu = is_open(k, Pick::StyleMenu(id));
        let lit = card || menu || s.carried.is_some_and(|c| c.0 == id);
        // 6 over the edges: what is in the line stays on the line of the fields.
        ui.row("line", bx().w(k.parts.wide).h(ROW).float(Float::At(-6.0, 0.0)), |ui| {
            ui.row("in", bx().fill_w().h(ROW).mid().gap(8.0).pad_xy(6.0, 0.0).round(6.0).bg(if lit { FIELD } else { Ink::CLEAR }).hover(FIELD), |ui| {
                line(ui, d, id, u, name);
                if ui.hot() || menu {
                    small(ui, Icon::More, "More", open(k, Pick::StyleMenu(id)))
                }
            })
            .on_click(say_it(Msg::Card(Some((id, None)))))
            .on_double(say_it(Msg::Naming(Some(id))))
            .on_right(move |_| crate::Msg::Pop(Some(crate::shell::Pop::Parts(Pick::StyleMenu(id)))))
            .on_drag(move |p| Some(say_it(Msg::Carry(id, p.dy, p.act == Act::Up))))
            .cursor(Cursor::Arrow);
        });
        if let Some((held, by)) = s.carried
            && let Some((all, from, to)) = spot(d, held, by)
            && from != to
            && all[to] == id
        {
            ui.rect("there", bx().fill_w().h(2.0).round(1.0).bg(ACCENT).float(Float::At(0.0, if to > from { ROW - 1.0 } else { -1.0 })));
        }
        if menu {
            ui.menu("menu", Float::UnderRight(2.0), 180.0, choices(d, id, u), CLOSE)
        }
        if card {
            open_card(ui, k, id, u)
        }
    });
}
fn choices(d: &Doc, id: Id, u: StyleUse) -> Vec<Item<crate::Msg>> {
    let name = d.layer_name(id);
    // Up and down among those of its folder.
    let all: Vec<Id> = shown(d, u, "").into_iter().filter(|s| split(&s.1).0 == split(&name).0).map(|s| s.0).collect();
    let at = all.iter().position(|i| *i == id).unwrap_or(0);
    let up = at.checked_sub(1).map(|i| all[i]);
    let down = all.get(at + 1).copied();
    vec![
        Item::new(t("Edit style"), say_it(Msg::Card(Some((id, None))))),
        Item::new(t("Rename"), say_it(Msg::Naming(Some(id)))),
        Item::new(t("Duplicate"), say_it(Msg::Duplicate(id))),
        Item::LINE,
        Item::new(t("Move up"), say_it(Msg::Move(id, up))).off(up.is_none()),
        Item::new(t("Move down"), say_it(Msg::Move(id, down.and_then(|i| after(d, i))))).off(down.is_none()),
        Item::LINE,
        Item::new(t("Delete"), say_it(Msg::Delete(id))),
    ]
}

// ---- the card of one

/// What a style is: its name, what it is for, and its values, changed like those of a layer.
fn open_card<'a>(ui: &mut U<'a>, k: &'a Kalka, id: Id, u: StyleUse) {
    let d = &k.now().edit.doc;
    let close = say_it(Msg::Card(None));
    ui.popover("card", Float::BesideLeft(18.0), bx().w(268.0), close.clone(), |ui| {
        ui.row("title", bx().fill_w().h(40.0).mid().pads(14.0, 0.0, 9.0, 0.0), |ui| {
            ui.text(t("Edit style"), title().fill());
            small(ui, Icon::Trash, "Delete style", say_it(Msg::Delete(id)));
            ui.small_button("close", Icon::Close, false, close).tip(t("Close"), "Esc");
        });
        ui.hline();
        ui.col("body", bx().fill_w().gap(6.0).pads(14.0, 10.0, 14.0, 4.0), |ui| {
            let was = d.layer_name(id);
            named(ui, "name", t("Name"), |ui| {
                ui.row("box", bx().fill().mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                    ui.field("v", &was, Field::new(txt(13.0)).select_all().at(bx().fill())).on_commit(move |s| say_it(Msg::Rename(id, s)));
                });
            });
            ui.col("said", bx().fill_w().pad_xy(10.0, 5.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                let f = Field::new(txt(13.0).line(18.0)).multi().hint(t("What it is for")).at(bx().fill_w().min_h(18.0));
                ui.field("words", &model::about_style(d, id), f).on_commit(move |s| say_it(Msg::Describe(id, s)));
            });
            if let Some(seen) = k.design.style_seen() {
                one_list(ui, Cards { k, s: seen, style: true }, u)
            }
            let n = model::style_users(d, model::style_id(d, id)).len();
            ui.row("users", bx().fill_w().pads(0.0, 0.0, 0.0, 8.0), |ui| {
                note(ui, &match n {
                    0 => t("No layer uses it").to_string(),
                    1 => t("1 layer uses it").to_string(),
                    _ => say("{0} layers use it", &[&n]),
                })
            });
        });
    });
}

// ---- in the sections of the selection

/// What the selection uses this way: `None` when its layers differ.
fn used(k: &Kalka, u: StyleUse) -> Option<Option<String>> {
    let e = &k.now().edit;
    let mut all = e.picked().iter().filter(|i| model::takes_style(&e.doc, **i, u)).map(|i| model::style_used(&e.doc, *i, u));
    let first = all.next().flatten();
    all.all(|s| s == first).then_some(first)
}

/// The button of a section that opens the styles it can take.
pub(crate) fn style_button<'a>(ui: &mut U<'a>, c: Cards<'a>, u: StyleUse) {
    let (k, e) = (c.k, &c.k.now().edit);
    if c.style || !e.picked().iter().any(|i| model::takes_style(&e.doc, *i, u)) {
        return;
    }
    let p = Pick::Styles(u);
    ui.stack("styles", bx().size(24.0, 24.0), |ui| {
        let on = is_open(k, p);
        ui.small_button("button", Icon::Styles, on, open(k, p)).tip(t("Styles"), "");
        if on {
            ui.popover("choose", Float::UnderRight(4.0), bx().w(258.0), CLOSE, |ui| choose(ui, k, u));
        }
    });
}

/// The line of the style the selection uses, in place of the values it gives. `false` when it uses none.
pub(crate) fn style_line<'a>(ui: &mut U<'a>, c: Cards<'a>, u: StyleUse) -> bool {
    let k = c.k;
    if c.style {
        return false;
    }
    let d = &k.now().edit.doc;
    let what = match used(k, u) {
        Some(None) => return false,
        Some(Some(s)) => Some(s),
        None => None,
    };
    let style = what.as_deref().and_then(|s| model::style_named(d, s));
    ui.stack(("used", u), bx().fill_w().h(ROW), |ui| {
        ui.row("line", bx().fill().mid().gap(4.0), |ui| {
            ui.row("style", bx().fill_w().h(ROW).mid().gap(8.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| match style {
                Some(id) => line(ui, d, id, u, &d.layer_name(id)),
                None => {
                    ui.text(t(if what.is_some() { "The style is missing" } else { "Mixed" }), txt(13.0).color(INK_MUTED).fill());
                }
            })
            .on_click(open(k, Pick::Styles(u)));
            ui.row("ends", bx().h(ROW).mid().gap(2.0), |ui| {
                // A style of a library is changed in its own document.
                if let Some(id) = style.filter(|i| model::styles(d, u).contains(i)) {
                    small(ui, Icon::Sliders, "Edit style", say_it(Msg::Card(Some((id, Some(u))))))
                }
                small(ui, Icon::Unlink, "Detach style", say_it(Msg::Use(u, None)))
            });
        });
        if let Some(id) = style.filter(|i| k.design.style() == Some(*i) && k.parts.styles.from == Some(u)) {
            open_card(ui, k, id, u)
        }
    });
    true
}

/// The styles to choose from, or the name of the one to make.
fn choose(ui: &mut U, k: &Kalka, u: StyleUse) {
    let (d, s) = (&k.now().edit.doc, &k.parts.styles);
    if let Some(name) = &s.new {
        popover_head(ui, t("Create style"), |_| {});
        ui.col("new", bx().fill_w().gap(10.0).pads(14.0, 0.0, 14.0, 14.0), |ui| {
            ui.row("box", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.field("name", name, Field::new(txt(13.0)).auto().hint(t("Name, or Folder/Name")).at(bx().fill())).on_text(|s| say_it(Msg::Name(s))).on_key(Key::Enter, Mods::NONE, say_it(Msg::Create(u)));
            });
            ui.row("buttons", bx().fill_w().gap(8.0).justify(Align::End), |ui| {
                ui.text_button("cancel", t("Cancel"), false, say_it(Msg::New(false)));
                ui.text_button("create", t("Create"), true, say_it(Msg::Create(u)));
            });
        });
        return;
    }
    let (called, none) = names(u);
    popover_head(ui, t(called), |ui| small(ui, Icon::Plus, "Create style", say_it(Msg::New(true))));
    ui.hline();
    let all = shown(d, u, &s.find);
    if all.is_empty() && s.find.is_empty() {
        ui.row("none", bx().fill_w().pads(14.0, 14.0, 14.0, 16.0), |ui| note(ui, t(none)));
        return;
    }
    ui.row("find", bx().fill_w().h(38.0).mid().gap(6.0).pad_xy(14.0, 0.0), |ui| {
        ui.icon(Icon::Search, 14.0, INK_FAINT);
        ui.field("words", &s.find, Field::new(txt(13.0)).auto().hint(t("Find a style")).at(bx().fill())).on_text(|w| say_it(Msg::Find(w))).on_key(Key::Esc, Mods::NONE, CLOSE);
    });
    if all.is_empty() {
        ui.row("none", bx().fill_w().pads(14.0, 2.0, 14.0, 16.0), |ui| note(ui, t("No style has this name")));
        return;
    }
    let now = used(k, u).flatten();
    // A folder has a line of its own.
    let mut rows: Vec<Result<(Id, &str), &str>> = vec![];
    let mut last = "";
    for (id, name) in &all {
        let (f, name) = split(name);
        if f != last {
            rows.push(Err(f));
            last = f
        }
        rows.push(Ok((*id, name)))
    }
    let high = (rows.len() as f32 * 30.0).min(300.0) + 8.0;
    ui.list("all", bx().fill_w().h(high).pads(6.0, 0.0, 6.0, 8.0), rows.len(), 30.0, None, |ui, i| match rows[i] {
        Err(f) => {
            ui.row("folder", bx().fill_w().h(30.0).mid().pad_xy(8.0, 0.0), |ui| {
                ui.text(f.replace('/', " / "), txt(12.0).color(INK_FAINT).fill());
            });
        }
        Ok((id, name)) => {
            let on = now.as_deref() == Some(model::style_id(d, id));
            ui.row(id, bx().fill_w().h(30.0).mid().gap(8.0).pad_xy(8.0, 0.0).round(6.0).hover(MENU_HOVER), |ui| {
                line(ui, d, id, u, name);
                if on {
                    ui.icon(Icon::Tick, 14.0, INK);
                }
            })
            .on_click(say_it(Msg::Use(u, Some(id))));
        }
    });
}
