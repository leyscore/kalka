// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pages, and the layers of the page on screen: both are renamed and moved by hand.
use crate::words::say;
use crate::{Kalka, shell::Pop, t};
use kalka_doc::{Change, Cursor, Doc, Id, NONE, Page, name};
use kalka_edit::{Editor, Regular, regular_of};
use kalka_ui::theme::*;
use kalka_ui::{Act, Cx, Field, Icon, Item, Key, Mods, On, Pointer, Ui, bx, title, txt};
use std::collections::HashSet;

#[derive(Clone, Debug)]
pub enum Msg {
    Page(usize),
    AddPage,
    PageMenu(usize, f32, f32),
    RenamePage(usize),
    PageNamed(usize, String),
    CopyPage(usize),
    DeletePage(usize),
    /// The line under the pages is dragged: how high they are, and whether it was let go.
    Tall(f32, bool),
    /// A row is dragged: which list, and the row it was taken at.
    Take(List, f32),
    /// And let go at this row.
    Drop(f32),
    NotDropped,
    /// Looks for layers by their names, or stops.
    Find(Option<String>),
    Pick(Id),
    /// A click on one of several selected layers, that did not become a drag.
    Only(Id),
    Fold(Id),
    Menu(Id, f32, f32),
    Hide(Id),
    Lock(Id),
    Rename(Id),
    Renamed(Id, String),
    RenameNot,
    /// The field of a name has the keyboard, or lost it.
    Naming(bool),
    Hover(Option<Id>),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum List {
    Pages,
    Layers,
}

#[derive(Clone, Copy)]
struct Row {
    id: Id,
    depth: u16,
    folds: bool,
}

/// Where layers let go in the list go.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Spot {
    parent: Id,
    before: Id,
    /// The row that shows it, and where on it: the line over it, the line under it, or all around.
    row: usize,
    side: Side,
    depth: u16,
}
#[derive(Clone, Copy, PartialEq, Debug)]
enum Side {
    Over,
    Under,
    In,
}

const ROW: f32 = 28.0;
/// A page and the point under it.
const PAGE: f32 = 29.0;

/// The rows of the layers' list, read again only when the tree or what is unfolded changes.
#[derive(Default)]
pub struct State {
    open: HashSet<Id>,
    rows: Vec<Row>,
    read: Option<(Cursor, Id)>,
    stale: bool,
    renaming: Option<Id>,
    renaming_page: Option<usize>,
    /// What is looked for among the layers' names: the rows are then those found.
    find: Option<String>,
    /// The list a row is dragged in, with the row.
    held: Option<(List, usize)>,
    /// How high the pages are while their line is dragged.
    tall: Option<f32>,
    /// The layer to bring in sight, once for each number.
    show: Option<(usize, u64)>,
    picked: Vec<Id>,
}

impl State {
    pub fn rename(&mut self, id: Option<Id>) {
        self.renaming = id
    }
    /// Folds everything, but what leads to the selection stays in sight the next time it changes.
    pub fn collapse(&mut self) {
        self.open.clear();
        self.stale = true
    }
    /// Before each frame: follows the document and the selection.
    pub fn follow(&mut self, e: &Editor) {
        let page = e.body();
        let moved = match self.read {
            Some((c, p)) if p == page => e.doc.changes_since(c).iter().any(|c| match c {
                Change::Inserted { .. } | Change::Removed { .. } | Change::All => true,
                // The names of the layers.
                Change::Attr(_, n) => self.find.is_some() && *n == name::KALKA_NAME,
                Change::Text(_) => self.find.is_some(),
                _ => false,
            }),
            _ => true,
        };
        let picked = self.picked != e.picked();
        if picked {
            self.picked = e.picked().to_vec();
            for p in &self.picked {
                for up in e.doc.up(*p).skip(1).take_while(|u| *u != page) {
                    self.stale |= self.open.insert(up)
                }
            }
        }
        if moved || self.stale {
            self.rows.clear();
            match self.find.as_ref().map(|f| f.trim().to_lowercase()).filter(|f| !f.is_empty()) {
                Some(f) => {
                    let found = e.doc.walk(page).skip(1).filter(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i).to_lowercase().contains(&f));
                    self.rows.extend(found.map(|id| Row { id, depth: 0, folds: false }))
                }
                None => self.fill(&e.doc, page, 0),
            }
            self.stale = false
        }
        self.read = Some((e.doc.cursor(), page));
        if picked && let Some(first) = self.picked.first() && let Some(i) = self.rows.iter().position(|r| r.id == *first) {
            self.show = Some((i, self.show.map_or(1, |s| s.1 + 1)))
        }
    }
    fn fill(&mut self, d: &Doc, of: Id, depth: u16) {
        // The last one is over the others: it comes first.
        let layers: Vec<Id> = d.children_back(of).filter(|c| d.is_layer(*c)).collect();
        for id in layers {
            let folds = !d.is_text_layer(id) && d.layers(id).next().is_some();
            self.rows.push(Row { id, depth, folds });
            if folds && self.open.contains(&id) {
                self.fill(d, id, depth + 1)
            }
        }
    }
    /// Where the selection goes when it is let go at this row of the layers.
    fn spot(&self, e: &Editor, at: f32) -> Option<Spot> {
        let d = &e.doc;
        let last = self.rows.len().checked_sub(1)?;
        let i = at.max(0.0) as usize;
        let s = if i > last {
            // Under everything.
            Spot { parent: e.body(), before: d.layers(e.body()).next()?, row: last, side: Side::Under, depth: 0 }
        } else {
            let Row { id, depth, folds } = self.rows[i];
            let (parent, part) = (d.parent(id)?, at.max(0.0).fract());
            let holds = !d.is_text_layer(id) && !matches!(d.node(id).tag_name(), name::SVG) && !kalka_doc::is_void(d.node(id).tag());
            let edge = if holds { 0.25 } else { 0.5 };
            // The list goes from the front to the back: over a row is after it in the document.
            let over = |id: Id| std::iter::successors(d.next(id), |n| d.next(*n)).find(|n| d.is_layer(*n)).unwrap_or(NONE);
            if part < edge {
                Spot { parent, before: over(id), row: i, side: Side::Over, depth }
            } else if part < 1.0 - edge {
                Spot { parent: id, before: NONE, row: i, side: Side::In, depth }
            } else if folds && self.open.contains(&id) {
                Spot { parent: id, before: NONE, row: i, side: Side::Under, depth: depth + 1 }
            } else {
                Spot { parent, before: id, row: i, side: Side::Under, depth }
            }
        };
        // Not in what is dragged.
        e.picked().iter().all(|p| *p != s.parent && !d.is_inside(s.parent, *p)).then_some(s)
    }
}

/// The pages the person sees, by their place in the document.
pub(crate) fn seen(d: &Doc) -> Vec<usize> {
    d.pages().iter().enumerate().filter(|p| !p.1.internal).map(|p| p.0).collect()
}
/// The page after the one on screen, or before.
pub(crate) fn beside(e: &Editor, after: bool) -> Option<usize> {
    let v = seen(&e.doc);
    let i = v.iter().position(|p| *p == e.page)?;
    if after { v.get(i + 1).copied() } else { i.checked_sub(1).map(|i| v[i]) }
}
/// Changes the list of pages, and stays on the one on screen.
fn set_pages(e: &mut Editor, label: &str, f: impl FnOnce(&mut Vec<Page>)) {
    let body = e.body();
    let mut all = e.doc.pages().to_vec();
    f(&mut all);
    e.doc.set_pages(label, all);
    stay(e, body)
}
/// After the list of pages changed: the page is known by its body, not by its place.
pub(crate) fn stay(e: &mut Editor, body: Id) {
    if let Some(i) = e.doc.pages().iter().position(|p| p.body == body) {
        e.page = i
    }
}
/// A copy of a page after it, and shown.
fn copy_page(tab: &mut crate::Tab, i: usize) {
    let e = &mut tab.edit;
    let Some(from) = e.doc.pages().get(i).cloned() else { return };
    e.doc.begin("Duplicate page");
    let body = e.doc.copy(from.body);
    let boards: Vec<(Id, Id)> = e.doc.layers(from.body).zip(e.doc.layers(body)).collect();
    for (old, new) in boards {
        let (x, y) = e.doc.place(old);
        e.doc.set_place(new, x, y)
    }
    kalka_notes::about::copy_arrows(&mut e.doc, from.body, body);
    let last = e.doc.add_page(&say("{0} copy", &[&from.name]));
    let mut all = e.doc.pages().to_vec();
    let mut new = all.remove(last);
    (new.body, new.head) = (body, from.head);
    all.insert(i + 1, new);
    e.doc.set_pages("Duplicate page", all);
    e.doc.commit();
    tab.show_page(i + 1)
}
fn delete_page(tab: &mut crate::Tab, i: usize) {
    let pages = seen(&tab.edit.doc);
    let Some(at) = pages.iter().position(|p| *p == i).filter(|_| pages.len() > 1) else { return };
    if tab.edit.page == i {
        tab.show_page(pages[if at + 1 < pages.len() { at + 1 } else { at - 1 }])
    }
    set_pages(&mut tab.edit, "Delete page", |v| {
        v.remove(i);
    })
}

pub fn page_menu(k: &Kalka, i: usize) -> Vec<Item<crate::Msg>> {
    let one = |icon, words, m| Item::new(t(words), crate::Msg::Left(m)).icon(icon);
    vec![
        one(Icon::Pencil, "Rename", Msg::RenamePage(i)),
        one(Icon::Copy, "Duplicate", Msg::CopyPage(i)),
        Item::LINE,
        one(Icon::Trash, "Delete", Msg::DeletePage(i)).danger().off(seen(&k.now().edit.doc).len() < 2),
    ]
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let mods = cx.mods();
    let tab = k.now_mut();
    let (e, s) = (&mut tab.edit, &mut tab.left);
    match m {
        Msg::Page(i) => tab.show_page(i),
        Msg::AddPage => {
            let i = e.doc.add_page(&say("Page {0}", &[&(seen(&e.doc).len() + 1)]));
            tab.show_page(i)
        }
        Msg::PageMenu(i, x, y) => k.pop = Some(Pop::Page(i, x, y)),
        Msg::RenamePage(i) => {
            s.renaming_page = Some(i);
            k.pop = None
        }
        Msg::PageNamed(i, to) => {
            if s.renaming_page.take().is_some() && !to.trim().is_empty() {
                set_pages(e, "Rename page", |v| v[i].name = to.trim().into())
            }
        }
        Msg::CopyPage(i) => {
            copy_page(tab, i);
            k.pop = None
        }
        Msg::DeletePage(i) => {
            delete_page(tab, i);
            k.pop = None
        }
        Msg::Tall(h, done) => {
            s.tall = (!done).then_some(h);
            if done {
                k.own.prefs.set(|p| p.pages_height = h)
            }
        }
        Msg::Take(list, at) => {
            let there = match list {
                List::Pages => at < seen(&e.doc).len() as f32,
                List::Layers => at < s.rows.len() as f32 && s.find.is_none(),
            };
            s.held = (at >= 0.0 && there && s.renaming.is_none() && s.renaming_page.is_none()).then_some((list, at as usize))
        }
        Msg::Drop(at) => match s.held.take() {
            Some((List::Layers, _)) => {
                if let Some(to) = s.spot(e, at) {
                    if to.side == Side::In {
                        s.open.insert(to.parent);
                    }
                    tab.with_sight(|e, c| e.move_layers(c, to.parent, to.before));
                }
            }
            Some((List::Pages, from)) => {
                let pages = seen(&e.doc);
                let to = slot(at, pages.len());
                if to != from && to != from + 1 {
                    set_pages(e, "Move page", |v| {
                        let p = v.remove(pages[from]);
                        let at = pages.get(to).copied().unwrap_or(v.len() + 1);
                        v.insert(if at > pages[from] { at - 1 } else { at }, p)
                    })
                }
            }
            None => {}
        },
        Msg::NotDropped => s.held = None,
        Msg::Find(f) => {
            if f.is_none() {
                cx.blur()
            }
            s.find = f;
            s.stale = true;
            // What was found and picked is brought in sight among all the others.
            s.picked.clear()
        }
        Msg::Pick(id) if mods.cmd => e.pick_more(id),
        Msg::Pick(id) if mods.shift => {
            // From the one selected to this one.
            let at = |i: Id| s.rows.iter().position(|r| r.id == i);
            if let (Some(a), Some(b)) = (e.picked().first().and_then(|p| at(*p)), at(id)) {
                let v: Vec<Id> = s.rows[a.min(b)..=a.max(b)].iter().map(|r| r.id).collect();
                e.pick(v)
            }
        }
        // One of several: they may be about to be dragged together.
        Msg::Pick(id) if e.is_picked(id) => {}
        Msg::Pick(id) => e.pick([id]),
        Msg::Only(id) => {
            if !mods.cmd && !mods.shift && e.one().is_none() && e.is_picked(id) {
                e.pick([id])
            }
        }
        Msg::Fold(id) => {
            if !s.open.remove(&id) {
                s.open.insert(id);
            }
            s.stale = true
        }
        Msg::Menu(id, x, y) => {
            if !e.is_picked(id) {
                e.pick([id])
            }
            k.pop = Some(Pop::Context(x, y))
        }
        Msg::Hide(id) => e.hide(id),
        Msg::Lock(id) => e.lock(id),
        Msg::Rename(id) => s.renaming = Some(id),
        Msg::Renamed(id, to) => {
            if s.renaming.take().is_some() {
                e.rename(id, &to)
            }
        }
        Msg::RenameNot => {
            s.renaming = None;
            s.renaming_page = None;
            cx.blur()
        }
        Msg::Naming(true) => {}
        Msg::Naming(false) => (s.renaming, s.renaming_page) = (None, None),
        Msg::Hover(id) => e.hover = id,
    }
}

/// Between which pages this is, from 0 for the top.
fn slot(at: f32, pages: usize) -> usize {
    (at.max(0.0).round() as usize).min(pages)
}

/// Tells of a drag in a list by rows: where it starts, where it ends.
fn drags<'u, 'a>(on: On<'u, 'a, crate::Msg>, list: List, row: f32, from: f32) -> On<'u, 'a, crate::Msg> {
    let at = move |y: f32| (y - 2.0 + from) / row;
    on.on_drag(move |p: Pointer| match p.act {
        Act::Down => Some(crate::Msg::Left(Msg::Take(list, at(p.y - p.dy)))),
        Act::Up => Some(crate::Msg::Left(Msg::Drop(at(p.y)))),
        _ => None,
    })
}
/// The line where what is dragged would go, over the row that shows it.
fn mark(ui: &mut Ui<crate::Msg>, side: Side, left: f32, row: f32) {
    let whole = bx().fill();
    match side {
        Side::In => ui.rect("mark", whole.round(6.0).border(ACCENT)),
        _ => ui.col("mark", whole.pads(left, if side == Side::Over { 0.0 } else { row - 2.0 }, 0.0, 0.0), |ui| {
            ui.rect("line", bx().fill_w().h(2.0).round(1.0).bg(ACCENT));
        }),
    };
}

/// The pages, and the line one draws to give them more room.
fn pages_box<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, high: f32, least: f32, most: f32, pages: &[usize]) {
    let msg = crate::Msg::Left;
    let tab = k.now();
    let (e, s) = (&tab.edit, &tab.left);
    ui.col("pages", bx().fill_w().h(high - 1.0).pads(0.0, 6.0, 0.0, 0.0), |ui| {
        if k.site().is_some() {
            return crate::build::pages(k, ui, ROW, PAGE);
        }
        head(ui, t("Pages"), |ui| {
            ui.small_button("add", Icon::Plus, false, msg(Msg::AddPage)).tip(t("Add a page"), "");
        });
        let from = ui.scrolled("list");
        let to = row_under(ui, "list", PAGE, from).filter(|_| matches!(s.held, Some((List::Pages, _)))).map(|at| slot(at, pages.len()));
        let list = ui.list("list", bx().fill().pad_xy(8.0, 2.0), pages.len(), PAGE, None, |ui, n| {
            let i = pages[n];
            let on = i == e.page;
            let look = txt(13.0).fill();
            let name = &e.doc.pages()[i].name;
            ui.stack(e.doc.pages()[i].body, bx().fill_w().h(PAGE), |ui| {
                ui.row("page", bx().fill_w().h(ROW).mid().pad_xy(8.0, 0.0).round(6.0).bg(if on && s.renaming_page.is_none() { PILL } else { Ink::CLEAR }).hover(if on { PILL } else { HOVER }), |ui| {
                    if s.renaming_page == Some(i) {
                        rename(ui, name, move |to| Msg::PageNamed(i, to));
                        return;
                    }
                    ui.text(name.clone(), if on { look.medium() } else { look.color(INK_LABEL) });
                    dot(ui, k.parts.issue_page_flag(k, e.doc.pages()[i].body));
                })
                .on_click(msg(Msg::Page(i)))
                .on_double(msg(Msg::RenamePage(i)))
                .on_right(move |(x, y)| msg(Msg::PageMenu(i, x, y)));
                if to == Some(n) {
                    mark(ui, Side::Over, 0.0, PAGE)
                } else if to == Some(pages.len()) && n + 1 == pages.len() {
                    mark(ui, Side::Under, 0.0, PAGE)
                }
            });
        });
        let list = drags(list, List::Pages, PAGE, from);
        if to.is_some() {
            list.on_key(Key::Esc, Mods::NONE, msg(Msg::NotDropped));
        }
    });
    ui.col("line", bx().fill_w().h(7.0).pads(12.0, 3.0, 12.0, 0.0), |ui| ui.hline()).cursor(kalka_ui::Cursor::SizeY).on_drag(move |p| match p.act {
        Act::Drag | Act::Up => Some(msg(Msg::Tall((high + p.dy).clamp(least, most), p.act == Act::Up))),
        _ => None,
    });
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let msg = crate::Msg::Left;
    let tab = k.now();
    let (e, s) = (&tab.edit, &tab.left);
    // The layers keep some room in a low window.
    let most = (ui.window().1 - 260.0).max(90.0);
    let pages = seen(&e.doc);
    // No higher than what is in it: the room is for the layers.
    let many = k.site().map_or(pages.len(), crate::build::rows);
    let kinds = crate::build::kinds_high(k, ROW, PAGE);
    let most = (most - kinds).max(90.0).min(ROW + PAGE * many as f32 + 18.0);
    let least = most.min(90.0);
    let high = s.tall.unwrap_or(k.own.prefs.pages_height).clamp(least, most);
    if k.has_pages() {
        pages_box(k, ui, high, least, most, &pages)
    }
    if kinds > 0.0 {
        let whole = k.sees_contents();
        ui.col("kinds", if whole { bx().fill() } else { bx().fill_w().h(kinds) }, |ui| crate::build::kinds(k, ui, ROW, PAGE));
        // The layers are those of a page.
        if whole {
            return;
        }
        ui.row("line-kinds", bx().fill_w().h(7.0).pads(12.0, 3.0, 12.0, 0.0), |ui| ui.hline());
    }
    ui.col("layers", bx().fill(), |ui| {
        match &s.find {
            None => head(ui, t("Layers"), |ui| {
                ui.small_button("find", Icon::Search, false, msg(Msg::Find(Some(String::new())))).tip(t("Find a layer"), "");
            }),
            Some(f) => {
                ui.row("finding", bx().fill_w().h(ROW).mid().pads(12.0, 0.0, 10.0, 0.0).gap(6.0), |ui| {
                    ui.row("box", bx().fill_w().h(ROW).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                        ui.icon(Icon::Search, 14.0, INK_FAINT);
                        ui.field("words", f, Field::new(txt(13.0)).hint(t("Find a layer")).auto().at(bx().fill()))
                            .on_text(move |f| msg(Msg::Find(Some(f))))
                            .on_key(Key::Esc, Mods::NONE, msg(Msg::Find(None)));
                    });
                    ui.small_button("close", Icon::Close, false, msg(Msg::Find(None))).tip(t("Close"), "Esc");
                });
            }
        }
        if s.rows.is_empty() {
            let words = if s.find.is_some() { "No layer has this name" } else { "Draw a frame with F to start" };
            ui.row("none", bx().fill_w().h(40.0).center(), |ui| {
                ui.text(t(words), txt(13.0).color(INK_FAINT));
            });
            return;
        }
        let from = ui.scrolled("list");
        let to = row_under(ui, "list", ROW, from).filter(|_| matches!(s.held, Some((List::Layers, _)))).and_then(|at| s.spot(e, at));
        let list = ui.list("list", bx().fill().pad_xy(8.0, 2.0), s.rows.len(), ROW, s.show, |ui, i| layer(ui, e, s, i, to.filter(|t| t.row == i), k.parts.issue_flag(k, s.rows[i].id)));
        let list = drags(list, List::Layers, ROW, from);
        if s.held.is_some() {
            list.on_key(Key::Esc, Mods::NONE, msg(Msg::NotDropped));
        }
    });
}
/// The row of a list the pointer is at, wherever it is on its left or its right.
fn row_under(ui: &mut Ui<crate::Msg>, key: &str, row: f32, from: f32) -> Option<f32> {
    let id = ui.id_of(key);
    ui.watch(id);
    ui.was_at(id).map(|r| (ui.pointer().1 - r.y - 2.0 + from) / row)
}

fn head<'a>(ui: &mut Ui<'a, crate::Msg>, words: &str, does: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    ui.row(words, bx().fill_w().h(ROW).mid().pads(16.0, 0.0, 10.0, 0.0), |ui| {
        ui.text(words, title().fill());
        does(ui)
    });
}
/// A name being changed, in the place of the name.
fn rename(ui: &mut Ui<crate::Msg>, name: &str, done: impl Fn(String) -> Msg + 'static) {
    let msg = crate::Msg::Left;
    ui.row("naming", bx().fill_w().h(22.0).mid().pad_xy(5.0, 0.0).round(4.0).bg(FIELD).border(ACCENT), |ui| {
        ui.field("name", name, Field::new(txt(13.0)).auto().select_all().at(bx().fill()))
            .on_commit(move |to| msg(done(to)))
            .on_focus(move |v| msg(Msg::Naming(v)))
            .on_key(Key::Esc, Mods::NONE, msg(Msg::RenameNot));
    });
}

/// It has design issues, or something in it does.
fn dot(ui: &mut Ui<crate::Msg>, flag: Option<Ink>) {
    if let Some(ink) = flag {
        ui.row("issues", bx().size(16.0, 16.0).center(), |ui| {
            ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(ink));
        });
    }
}

fn layer(ui: &mut Ui<crate::Msg>, e: &Editor, s: &State, i: usize, drop: Option<Spot>, flag: Option<Ink>) {
    let msg = crate::Msg::Left;
    let r = s.rows[i];
    let (d, id) = (&e.doc, r.id);
    let on = e.is_picked(id);
    let hidden = d.has_attr(id, name::HIDDEN);
    let locked = d.has_attr(id, name::KALKA_LOCKED);
    let bg = if on { ACCENT_SOFT } else if e.hover == Some(id) { HOVER } else { Ink::CLEAR };
    let indent = |depth: u16| 2.0 + f32::from(depth) * 14.0;
    ui.stack(id, bx().fill_w().h(ROW), |ui| {
        ui.row("row", bx().fill().mid().pads(indent(r.depth), 0.0, 4.0, 0.0).round(6.0).bg(bg), |ui| {
            let fold = ui.row("fold", bx().size(12.0, ROW).center(), |ui| {
                if r.folds {
                    ui.fold_mark(s.open.contains(&id), 12.0, INK_FAINT);
                }
            });
            if r.folds {
                fold.on_click(msg(Msg::Fold(id)));
            }
            ui.space(8.0);
            let part = matches!(d.attr(id, name::KALKA_TYPE), "component" | "component-set" | "instance");
            let ink = if hidden { INK_OFF } else if part { COMPONENT } else if on { INK } else { INK_MUTED };
            ui.icon(icon_of(d, id), 14.0, ink);
            if s.renaming == Some(id) {
                ui.space(1.0);
                rename(ui, &d.layer_name(id), move |to| Msg::Renamed(id, to));
                return;
            }
            ui.space(7.0);
            ui.text(d.layer_name(id), txt(13.0).color(if hidden { INK_OFF } else if part { COMPONENT } else { INK }).fill());
            dot(ui, flag);
            if ui.hot() || locked {
                ui.small_button("lock", if locked { Icon::Lock } else { Icon::Open }, false, msg(Msg::Lock(id))).tip(t("Lock/Unlock"), "");
                // It stays where it was pressed when the pointer goes.
                if !ui.hot() && !hidden {
                    ui.space(24.0)
                }
            }
            if ui.hot() || hidden {
                ui.small_button("hide", if hidden { Icon::EyeOff } else { Icon::Eye }, false, msg(Msg::Hide(id))).tip(t("Show/Hide"), "");
            }
        })
        .on_press(move |_| msg(Msg::Pick(id)))
        .on_click(msg(Msg::Only(id)))
        .on_double(msg(Msg::Rename(id)))
        .on_right(move |(x, y)| msg(Msg::Menu(id, x, y)))
        .on_hover(move |v| msg(Msg::Hover(v.then_some(id))));
        if let Some(to) = drop {
            mark(ui, to.side, indent(to.depth), ROW)
        }
    });
}

pub fn icon_of(d: &Doc, id: Id) -> Icon {
    if d.is_text_layer(id) {
        return Icon::Letter;
    }
    match d.attr(id, name::KALKA_TYPE) {
        "component-set" => return Icon::Component,
        "component" | "instance" => return Icon::Diamond,
        _ => {}
    }
    let n = d.node(id);
    if n.tag_name() == name::IMG {
        return if !d.attr(id, name::KALKA_SOLID).is_empty() {
            Icon::Cube
        } else if d.attr(id, name::KALKA_LOTTIE).is_empty() {
            Icon::Image
        } else {
            Icon::Play
        };
    }
    if n.tag_name() == name::SVG {
        return match regular_of(d, id) {
            Some(Regular::Line) if d.children(id).count() == 3 => Icon::ArrowUpRight,
            Some(Regular::Line) => Icon::Minus,
            Some(Regular::Polygon) => Icon::Triangle,
            Some(Regular::Star) => Icon::Star,
            None => Icon::Shapes,
        };
    }
    if matches!(d.style(id, "display"), "flex" | "inline-flex") {
        return if d.style(id, "flex-direction").starts_with("column") { Icon::RowLayout } else { Icon::ColumnLayout };
    }
    if d.style(id, "display") == "grid" {
        return Icon::GridLayout;
    }
    if d.is_artboard(id) || d.layers(id).next().is_some() {
        return Icon::Frame;
    }
    if d.style(id, "border-radius") == "50%" { Icon::Circle } else { Icon::Square }
}

