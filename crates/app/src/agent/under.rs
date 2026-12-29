// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Under the one screen selected, what is done most with it, in reach of the hand: a change asked for, versions, its
//! states, its phone version, examples in it, a review, a comment. It comes once the screen rests, and leaves its
//! place to whatever else speaks for that screen.
use super::{after, chat, here, takes};
use crate::voice::{self, To};
use crate::with_ai::{self, Wish};
use crate::{Command, Kalka, commands, fill, t};
use kalka_doc::Id;
use kalka_edit::Device;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Float, Icon, Item, Rect, Ui, bx, txt};

/// Its menus.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Pop {
    States,
    Examples,
}

const H: f32 = 40.0;
/// From the screen, whose size is written under it, and from the edges.
const GAP: f32 = 36.0;
const EDGE_GAP: f32 = 12.0;
/// A screen fitted to the canvas leaves less room than that: the bar then stands over its end, by this at most.
const OVER: f32 = 64.0;
/// How long the screen stays where it is before it comes: it never trails what moves.
const RESTS: f32 = 0.18;
/// Narrower than this, a canvas only has room for the icons, then for nothing.
const WORDS: f32 = 740.0;
const LEAST: f32 = 320.0;

/// The screen it is about, when nothing else speaks for it.
fn screen(k: &Kalka) -> Option<Id> {
    let e = &k.now().edit;
    let id = e.one()?;
    let quiet = !e.is_busy() && e.tool.picks() && e.typing().is_none() && !here::is_open(k) && !crate::draw::is_open(k) && !k.is_reading();
    let choosing = || takes::holds(k, id);
    (quiet && e.doc.is_artboard(id) && !e.is_locked(id) && !choosing()).then_some(id)
}
/// A phone version is offered once, on a wider screen that is not one itself.
fn lacks_phone(k: &Kalka, id: Id) -> bool {
    let d = &k.now().edit.doc;
    d.layers(id).next().is_some() && kalka_edit::missing(d, id).contains(&Device::Phone) && after::making(k).is_none()
}
pub(super) fn phone(k: &mut Kalka) {
    if let Some(id) = screen(k).filter(|id| lacks_phone(k, *id)) {
        after::one(k, id, Device::Phone)
    }
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, spot: Rect) {
    let (Some(id), Some(c)) = (screen(k), &k.now().canvas) else { return };
    let e = &k.now().edit;
    let sight = k.now().panes.sight(spot);
    let Some(b) = e.bounds(c).map(|b| e.camera.rect_to_view(b)).filter(|_| sight.w >= LEAST) else { return };
    let lowest = sight.h - crate::tool_bar::foot(spot) - H;
    // Nothing to stand under once the foot of the screen is out of view.
    if b.bottom() < 0.0 || b.bottom() > lowest + OVER || b.right() < 0.0 || b.x > sight.w {
        return;
    }
    let y = (b.bottom() + GAP).min(lowest);
    let middle = b.x + b.w / 2.0;
    let there = ("rests", id, middle as i32, b.bottom() as i32);
    if let Some(left) = ui.since(there).map(|s| RESTS - s).filter(|l| *l > 0.0) {
        return ui.again_in(left + 0.001);
    }
    let me = ui.id_of("under");
    let w = ui.was_at(me).map_or(0.0, |r| r.w);
    ui.watch(me);
    if w == 0.0 {
        ui.again_in(0.0)
    }
    let low = EDGE_GAP + 24.0;
    let x = (middle - w / 2.0).clamp(low, (sight.w - w - EDGE_GAP).max(low));
    let at = Float::At(sight.x - spot.x + x, sight.y - spot.y + y);
    let long = sight.w >= WORDS;
    ui.row("under", bx().h(H).mid().gap(2.0).pad_xy(6.0, 0.0).round(12.0).bg(PANEL).border(EDGE).shadow(2.0, 10.0, 0.22).float(at).enter(Enter::From(0.0, -8.0, 0.0)), |ui| {
        if k.has_ai() {
            one(ui, "Ask", Icon::Agent, long, "Ask for a change here", crate::Msg::Do(Command::Ask));
            voice::button(ui, To::Here);
            ui.rect("line", bx().size(1.0, 18.0).bg(LINE));
        }
        if with_ai::can(k, Wish::Versions) {
            one(ui, "3 versions", Icon::Layers, long, "Make 3 versions of this", crate::Msg::Do(Command::WithAi(Wish::Versions)));
            several(k, ui, "States", Icon::Grid, long, "This screen in its other states", Pop::States, states);
        }
        if lacks_phone(k, id) {
            one(ui, "Phone", Icon::Phone, long, "Make its phone version", crate::Msg::Chat(chat::Msg::Phone));
        }
        several(k, ui, "Examples", Icon::Database, long, "Fill with examples", Pop::Examples, fill::menu);
        if k.has_ai() {
            one(ui, "Review", Icon::Review, long, "Review the design with a second agent", crate::Msg::Do(Command::Review));
        }
        if commands::can(k, Command::CommentOnLayer) {
            one(ui, "Comment", Icon::Comment, long, "Leave comment on layer", crate::Msg::Do(Command::CommentOnLayer));
        }
    });
}
fn states(_: &Kalka) -> Vec<Item<crate::Msg>> {
    let ask = |n| crate::Msg::Chat(chat::Msg::Takes(takes::Msg::State(n)));
    let mut v: Vec<_> = takes::STATES.iter().enumerate().map(|(i, s)| Item::new(t(s.1), ask(Some(i)))).collect();
    v.extend([Item::LINE, Item::new(t("All of them"), ask(None))]);
    v
}
fn one<'a, 'u>(ui: &'u mut Ui<'a, crate::Msg>, key: &'static str, icon: Icon, long: bool, tip: &'static str, m: crate::Msg) -> kalka_ui::On<'u, 'a, crate::Msg> {
    let b = bx().h(28.0).mid().gap(6.0).pad_xy(if long { 9.0 } else { 7.0 }, 0.0).round(8.0).hover(FIELD);
    ui.row(key, b, |ui| {
        ui.icon(icon, 14.0, INK_LABEL);
        if long {
            ui.text(t(key), txt(12.0).medium().color(INK_LABEL));
        }
    })
    .on_click(m)
    .tip(t(tip), "")
}
#[allow(clippy::too_many_arguments)]
fn several<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, key: &'static str, icon: Icon, long: bool, tip: &'static str, pop: Pop, items: fn(&Kalka) -> Vec<Item<crate::Msg>>) {
    let pop = crate::shell::Pop::Under(pop);
    let open = k.pop.as_ref() == Some(&pop);
    ui.stack((key, "at"), bx(), |ui| {
        one(ui, key, icon, long, tip, crate::Msg::Pop(if open { None } else { Some(pop) }));
        if open {
            ui.menu("menu", Float::Above(8.0), 180.0, items(k), crate::Msg::Pop(None))
        }
    });
}
