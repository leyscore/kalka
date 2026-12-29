// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The components a project has, in the place of those of the design: one is put on the page beside what is selected,
//! or where it is let go. It is written in the copy the page is drawn from, and waits there as any other change.
use super::changes::{self, look_of};
use super::view::on;
use super::{Open, send_all};
use crate::parts::{self, bits};
use crate::{Kalka, Tab, t};
use kalka_doc::{Doc, Id};
use kalka_sites::model::{Component, Edit, Origin, Platform, Side, What};
use kalka_ui::theme::*;
use kalka_ui::{Act, Float, Icon, Ink, Key, Mods, Ui, bx, title, txt};
use std::collections::HashMap;

type U<'a> = Ui<'a, crate::Msg>;
const LINE_H: f32 = 36.0;
const WORDS: f32 = 34.0;

#[derive(Clone, Debug)]
pub enum Msg {
    Search(String),
    /// Beside what is selected.
    Put(String),
    Carry(String, (f32, f32), bool),
    NotCarried,
}
#[derive(Default)]
pub struct State {
    search: String,
    carried: Option<(String, (f32, f32))>,
    /// The one on its way to the page: its name, and what it goes beside.
    going: Option<(String, Origin, Side)>,
    /// What shows each on this page, and the state of the document it was looked for in.
    shown: HashMap<String, Id>,
    seen: Option<u64>,
    /// What was asked while the site had not said yet where it goes: it is asked again when it has.
    then: Option<(Msg, (f32, f32))>,
}
impl State {
    pub(super) fn is_going(&self) -> bool {
        self.going.is_some()
    }
    pub(super) fn stop(&mut self) {
        self.going = None
    }
}
fn msg(m: Msg) -> crate::Msg {
    on(super::Msg::Pieces(m))
}

impl Kalka {
    pub(crate) fn has_pieces(&self) -> bool {
        self.site().is_some_and(|o| o.is_ready() && !o.site.components.is_empty())
    }
}

/// The name its code calls the component this layer comes from.
fn kind<'a>(o: &'a Open, d: &Doc, id: Id) -> Option<&'a str> {
    Some(changes::piece(&o.leaf.page, &look_of(d, id))?.kind.as_str()).filter(|k| k.starts_with(char::is_uppercase))
}
/// Before a frame: which layer shows each, for its picture.
pub(super) fn follow(tab: &mut Tab) {
    let Some(o) = tab.site.as_deref() else { return };
    let e = &tab.edit;
    let rev = e.doc.rev();
    if o.site.components.is_empty() || o.pieces.seen == Some(rev) || e.doc.is_editing() || e.typing().is_some() {
        return;
    }
    let mut shown = HashMap::new();
    for id in e.doc.walk(e.body()) {
        if let Some(k) = kind(o, &e.doc, id) {
            shown.entry(k.to_string()).or_insert(id);
        }
    }
    if let Some(o) = tab.site.as_deref_mut() {
        (o.pieces.shown, o.pieces.seen) = (shown, Some(rev))
    }
}

pub fn update(k: &mut Kalka, m: Msg, window: (f32, f32)) {
    let Some(o) = k.site_mut() else { return };
    o.pieces.then = None;
    match m {
        Msg::Search(s) => o.pieces.search = s,
        Msg::Put(id) => {
            let to = k.now().edit.picked().last().copied();
            if waits(k, to, &id) {
                return later(k, Msg::Put(id), window);
            }
            put(k, &id, to, Side::After)
        }
        Msg::Carry(id, at, false) => o.pieces.carried = Some((id, at)),
        Msg::Carry(id, at, true) => {
            if o.pieces.carried.take().is_none() {
                return;
            }
            let spots = crate::Spots::of(k, window);
            let over = |r: Option<kalka_ui::Rect>| r.is_some_and(|r| r.holds(at.0, at.1));
            if !spots.stage.holds(at.0, at.1) || over(spots.left) || over(spots.right) {
                return;
            }
            let tab = k.now();
            let (x, y) = tab.edit.camera.to_canvas(at.0 - spots.stage.x, at.1 - spots.stage.y);
            let Some(c) = &tab.canvas else { return };
            let Some(top) = c.hits(x, y, 0.0).first().copied() else { return };
            let wide = o_wide(k, &id);
            if waits(k, Some(top), &id) {
                if let Some(o) = k.site_mut() {
                    o.pieces.carried = Some((id.clone(), at))
                }
                return later(k, Msg::Carry(id, at, true), window);
            }
            let near = places(k, Some(top), &id, wide);
            // Over its middle or under it, whatever it is beside.
            let side = near.and_then(|n| c.rect_of(&tab.edit.doc, n)).map_or(Side::After, |r| if y < r.y + r.h / 2.0 { Side::Before } else { Side::After });
            put(k, &id, Some(top), side)
        }
        Msg::NotCarried => o.pieces.carried = None,
    }
}
/// Whether the site is still to say where this one can go.
fn waits(k: &Kalka, from: Option<Id>, part: &str) -> bool {
    places(k, from, part, o_wide(k, part));
    k.site().and_then(|o| o.platform.as_ref()?.try_lock().ok().map(|p| p.pending())).unwrap_or(false)
}
fn later(k: &mut Kalka, m: Msg, window: (f32, f32)) {
    if let Some(o) = k.site_mut() {
        o.pieces.then = Some((m, window))
    }
}
/// Before a frame: what waited for the site.
pub(super) fn again(k: &mut Kalka) {
    if let Some((m, window)) = k.site_mut().and_then(|o| o.pieces.then.take()) {
        update(k, m, window)
    }
}
fn o_wide(k: &Kalka, id: &str) -> bool {
    k.site().and_then(|o| o.site.components.iter().find(|c| c.id == id)).is_some_and(|c| c.wide)
}
fn is(d: &Doc, id: Id, tags: &[&str]) -> bool {
    tags.contains(&d.node(id).tag())
}
/// The last thing of the page, before what ends it.
fn last(d: &Doc, body: Id) -> Option<Id> {
    if let Some(m) = d.walk(body).find(|i| is(d, *i, &["main"])) {
        return Some(d.layers(m).last().unwrap_or(m));
    }
    let mut at = body;
    loop {
        let all: Vec<Id> = d.layers(at).collect();
        match all[..] {
            [] => return (at != body).then_some(at),
            [one] => at = one,
            _ => return all.iter().rev().copied().find(|i| !is(d, *i, &["footer"])).or(all.last().copied()),
        }
    }
}
/// Where one goes, from a layer of the page: beside it or the nearest around it the code has room beside, and for what
/// is as wide as the page, beside a whole part of the page.
fn places(k: &Kalka, from: Option<Id>, part: &str, wide: bool) -> Option<Id> {
    let (o, e) = (k.site()?, &k.now().edit);
    let d = &e.doc;
    let p = o.platform.as_ref()?.try_lock().ok()?;
    let Some(from) = from.filter(|i| d.is_layer(*i) && !d.parent(*i).is_some_and(|p| p == e.body())) else {
        // The last thing that has room beside it: what ends the page can be a piece this one can't be in.
        let last = last(d, e.body())?;
        let all: Vec<Id> = d.parent(last).map(|p| d.layers(p).collect()).unwrap_or_default();
        let to = all.iter().position(|i| *i == last)?;
        return all[..=to].iter().rev().find_map(|i| around(&**p, o, d, *i, part, wide));
    };
    around(&**p, o, d, from, part, wide)
}
fn around(p: &dyn Platform, o: &Open, d: &Doc, from: Id, part: &str, wide: bool) -> Option<Id> {
    let mut found = None;
    for id in d.up(from) {
        if is(d, id, &["main", "body", "html"]) && found.is_some() {
            break;
        }
        let near = look_of(d, id);
        if near == Origin::Unknown {
            continue;
        }
        let one = Edit { on: near, what: What::Place { part: part.into(), side: Side::After } };
        if p.plan(&o.leaf.page, &[one]).first().is_some_and(Result::is_ok) {
            found = Some(id);
            if !wide {
                break;
            }
        }
    }
    found
}
fn put(k: &mut Kalka, part: &str, from: Option<Id>, side: Side) {
    let Some(o) = k.site().filter(|o| o.busy.is_none() && o.shows_page()) else { return };
    let (Some(p), Some(c)) = (o.platform.clone(), o.site.components.iter().find(|c| c.id == part).cloned()) else { return };
    let Some(near) = places(k, from, part, c.wide) else {
        k.notice = Some(t("This component has no place there. Select another part of the page.").into());
        return;
    };
    let near = look_of(&k.now().edit.doc, near);
    let Some(o) = k.site_mut() else { return };
    // What was changed before goes with it: the page is read again once it is there.
    let mut edits: Vec<Edit> = o.good().iter().map(|g| g.0.edit.clone()).collect();
    edits.push(Edit { on: near.clone(), what: What::Place { part: part.into(), side } });
    o.pieces.going = Some((c.name, near, side));
    send_all(k, p, edits, false)
}
/// The page is there with the new one: it is selected, ready for its words.
pub(super) fn came(tab: &mut Tab) {
    let Some(o) = tab.site.as_deref_mut() else { return };
    o.pieces.seen = None;
    let Some((name, Origin::Piece { item, at }, side)) = o.pieces.going.take() else { return };
    let o = &*o;
    let d = &tab.edit.doc;
    let number = |at: &str| at.split('.').map(|n| n.parse().unwrap_or(0)).collect::<Vec<usize>>();
    // It took the place of the one it is before, or the next.
    let there = number(&at);
    let mut all: Vec<(Vec<usize>, Id)> = d.walk(tab.edit.body()).filter(|i| kind(o, d, *i) == Some(name.as_str())).filter_map(|i| match look_of(d, i) {
        Origin::Piece { item: of, at } if of == item => Some((number(&at), i)),
        _ => None,
    }).collect();
    all.sort();
    let found = all.iter().find(|a| if side == Side::Before { a.0 >= there } else { a.0 > there }).or(all.last()).map(|a| a.1);
    if let Some(id) = found {
        tab.edit.pick([id]);
        tab.look = true
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let Some(o) = k.site() else { return };
    let grid = !k.own.prefs.assets_list;
    let q = o.pieces.search.trim().to_lowercase();
    ui.row("find", bx().fill_w().h(48.0).mid().gap(6.0).pad_xy(10.0, 0.0), |ui| {
        bits::finder(ui, &o.pieces.search, |s| msg(Msg::Search(s)), None);
        bits::shape(ui, grid)
    });
    let mut folders: Vec<(&str, Vec<&Component>)> = vec![];
    for c in o.site.components.iter().filter(|c| c.name.to_lowercase().contains(&q)) {
        match folders.iter_mut().find(|f| f.0 == c.folder) {
            Some(f) => f.1.push(c),
            None => folders.push((&c.folder, vec![c])),
        }
    }
    if folders.is_empty() {
        ui.col("none", bx().fill_w().pads(16.0, 4.0, 16.0, 0.0), |ui| bits::note(ui, t("No component has this name")));
        return;
    }
    let spot = ui.id_of("all");
    ui.watch(spot);
    let wide = ui.was_at(spot).map_or(260.0, |r| r.w) - 20.0;
    let across = ((wide + 8.0) / 116.0).floor().max(1.0) as usize;
    let tile = ((wide + 8.0) / across as f32 - 8.0).floor();
    ui.col("all", bx().fill().pads(10.0, 0.0, 10.0, 12.0).scroll(), |ui| {
        for (name, all) in &folders {
            let shut = q.is_empty() && k.parts.shut.contains(*name);
            ui.row(("folder", *name), bx().fill_w().h(32.0).mid().gap(6.0).pad_xy(4.0, 0.0), |ui| {
                ui.fold_mark(!shut, 12.0, INK_FAINT);
                ui.text(*name, title().color(INK_MUTED).fill());
                ui.text(all.len().to_string(), txt(12.0).color(INK_FAINT));
            })
            .on_click(bits::msg(parts::Msg::Folder((*name).into())));
            if shut {
                continue;
            }
            if !grid {
                all.iter().for_each(|c| one(o, k, ui, c, None));
                continue;
            }
            for (i, row) in all.chunks(across).enumerate() {
                ui.row(("tiles", *name, i), bx().fill_w().h(tile + WORDS).gap(8.0), |ui| row.iter().for_each(|c| one(o, k, ui, c, Some(tile))));
            }
        }
    });
}
/// One that is on this page is seen as it is there.
fn picture(o: &Open, k: &Kalka, ui: &mut U, name: &str, side: f32) {
    match o.pieces.shown.get(name) {
        Some(id) => k.parts.previews.show(ui, 0, *id, side),
        None => _ = ui.row("preview", bx().size(side, side).center(), |ui| _ = ui.icon(Icon::Component, (side / 3.0).clamp(14.0, 20.0), INK_FAINT)),
    }
}
fn one(o: &Open, k: &Kalka, ui: &mut U, c: &Component, tile: Option<f32>) {
    let goes = o.pieces.going.as_ref().is_some_and(|g| g.0 == c.name);
    let ink = if goes { INK_FAINT } else { INK };
    let made = match tile {
        Some(w) => ui.col(("piece", &c.id), bx().w(w).h(w + WORDS).gap(6.0), |ui| {
            let lit = goes || ui.hot();
            ui.row("picture", bx().size(w, w).center().round(8.0).bg(if lit { FIELD_HOVER } else { FIELD }), |ui| picture(o, k, ui, &c.name, w - 24.0));
            ui.text(&*c.name, txt(12.0).color(ink).fill().center());
        }),
        None => ui.row(("piece", &c.id), bx().fill_w().h(LINE_H).mid().gap(10.0).pad_xy(6.0, 0.0).round(6.0).bg(if goes { FIELD } else { Ink::CLEAR }).hover(HOVER), |ui| {
            picture(o, k, ui, &c.name, 26.0);
            ui.text(&*c.name, txt(13.0).color(ink).fill());
        }),
    };
    if o.busy.is_some() {
        return;
    }
    let id = c.id.clone();
    made.tip(t("Put it on the page"), "").on_click(msg(Msg::Put(c.id.clone()))).on_drag(move |p| {
        let at = (p.rect.x + p.x, p.rect.y + p.y);
        match p.act {
            Act::Drag => Some(msg(Msg::Carry(id.clone(), at, false))),
            Act::Up => Some(msg(Msg::Carry(id.clone(), at, true))),
            _ => None,
        }
    });
}
/// The one carried, under the pointer.
pub fn ghost(k: &Kalka, ui: &mut U) {
    let Some(o) = k.site() else { return };
    let Some((id, (x, y))) = &o.pieces.carried else { return };
    let Some(c) = o.site.components.iter().find(|c| c.id == *id) else { return };
    ui.col("carried-piece", bx().size(88.0, 88.0).center().round(8.0).bg(MENU.fade(0.85)).border(COMPONENT).float(Float::Window(x - 44.0, y - 44.0)), |ui| picture(o, k, ui, &c.name, 72.0)).on_key(Key::Esc, Mods::NONE, msg(Msg::NotCarried));
}
