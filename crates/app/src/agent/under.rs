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

/// What a review is, before one asks for it.
pub(super) const REVIEWS: &str = "A second agent looks at the design and notes what could be better. You choose what to fix";

const H: f32 = 40.0;
/// From the screen, whose size is written under it, and from the edges.
const GAP: f32 = 36.0;
const EDGE_GAP: f32 = 12.0;
/// A screen fitted to the canvas leaves less room than that: the bar then stands over its end, by this at most.
const OVER: f32 = 64.0;
/// How long the screen stays where it is before it comes: it never trails what moves.
const RESTS: f32 = 0.18;
/// Narrower than this, a canvas has no room even for the icons.
const LEAST: f32 = 320.0;

/// Without room for every word, those whose icon says enough leave first; what one could not guess keeps its own.
const LEAVE: [&str; 7] = ["Comment", "Phone", "Ask", "Examples", "States", "Review design", "Try 3 versions"];

/// How many of `LEAVE` go without their word.
fn wordless(ui: &mut Ui<'_, crate::Msg>, there: [bool; 7], room: f32) -> usize {
    let words: Vec<f32> = LEAVE.iter().zip(there).map(|(w, is)| if is { ui.width(t(w), txt(12.0).medium()) + 10.0 } else { 0.0 }).collect();
    // The icons, the voice and the line beside "Ask", and the edges.
    let icons = there.iter().filter(|is| **is).count() as f32 * 30.0 + if there[2] { 36.0 } else { 0.0 } + 14.0;
    (0..LEAVE.len()).find(|n| icons + words[*n..].iter().sum::<f32>() <= room).unwrap_or(LEAVE.len())
}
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
    d.layers(id).next().is_some() && !with_ai::is_piece(d, id) && kalka_edit::missing(d, id).contains(&Device::Phone) && after::making(k).is_none()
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
    let lowest = sight.h - crate::tool_bar::foot(k, spot) - H;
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
    let (ai, versions, states_too) = (k.has_ai(), with_ai::can(k, Wish::Versions), with_ai::can(k, Wish::States));
    let (phone_too, comment) = (lacks_phone(k, id), commands::can(k, Command::CommentOnLayer));
    let gone = &LEAVE[..wordless(ui, [comment, phone_too, ai, true, states_too, ai, versions], sight.w - low - EDGE_GAP)];
    let long = |key: &str| !gone.contains(&key);
    ui.row("under", bx().h(H).mid().gap(2.0).pad_xy(6.0, 0.0).round(12.0).bg(PANEL).border(EDGE).shadow(2.0, 10.0, 0.22).float(at).enter(Enter::From(0.0, -8.0, 0.0)), |ui| {
        if ai {
            one(ui, "Ask", Icon::Agent, long("Ask"), "Ask for a change here", crate::Msg::Do(Command::Ask));
            voice::button(ui, To::Here);
            ui.rect("line", bx().size(1.0, 18.0).bg(LINE));
        }
        if versions {
            one(ui, "Try 3 versions", Icon::Layers, long("Try 3 versions"), "Three other designs of this side by side: you keep the one you like", crate::Msg::Do(Command::WithAi(Wish::Versions)));
        }
        if states_too {
            several(k, ui, "States", Icon::Grid, long("States"), "This screen in its other states", Pop::States, states);
        }
        if phone_too {
            one(ui, "Phone", Icon::Phone, long("Phone"), "Make its phone version", crate::Msg::Chat(chat::Msg::Phone));
        }
        several(k, ui, "Examples", Icon::Database, long("Examples"), "Fill with examples", Pop::Examples, fill::menu);
        if ai {
            one(ui, "Review design", Icon::Review, long("Review design"), REVIEWS, crate::Msg::Do(Command::Review));
        }
        if comment {
            one(ui, "Comment", Icon::Comment, long("Comment"), "Leave comment on layer", crate::Msg::Do(Command::CommentOnLayer));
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
