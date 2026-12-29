// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the sections of the panel are made of.
use super::bind::{self, Slot};
use super::own::{self, Part};
use super::seen::Seen;
use super::write::{Act, Prop};
use super::{Inner, Msg, Pop};
use crate::{Kalka, shell, t};
use kalka_style::value::show;
use kalka_ui::theme::*;
use kalka_ui::{Align, Edit, Enter, Float, Icon, Item, Look, Ui, bx, title, txt};

pub type U<'a> = Ui<'a, crate::Msg>;

pub fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Design(m)
}
pub fn act(a: Act) -> crate::Msg {
    msg(Msg::Do(a))
}

/// What a section is filled from.
#[derive(Clone, Copy)]
pub struct Cards<'a> {
    pub k: &'a Kalka,
    pub s: &'a Seen,
    /// On the card of a style, over the panel.
    pub style: bool,
}
impl<'a> Cards<'a> {
    /// What the panel says of the selection, or of the page.
    pub fn new(k: &'a Kalka, s: &'a Seen) -> Self {
        Cards { k, s, style: false }
    }
    /// Whether what is open is open here: the panel under a card has the same buttons.
    pub fn here(&self) -> bool {
        self.style == self.k.design.style.is_some()
    }
    pub fn is_open(&self, p: Pop) -> bool {
        self.here() && self.k.pop == Some(shell::Pop::Design(p))
    }
    pub fn is_open_in(&self, i: Inner) -> bool {
        self.here() && self.k.design.inner == Some(i)
    }
}

/// Opens a menu or a popover, or closes it.
pub fn open(c: Cards, p: Pop) -> crate::Msg {
    crate::Msg::Pop((!c.is_open(p)).then_some(shell::Pop::Design(p)))
}
pub const CLOSE: crate::Msg = crate::Msg::Pop(None);
pub fn close_inner() -> crate::Msg {
    msg(Msg::Inner(None))
}

/// The name of a section and its buttons, whose drawings end on the line of the fields.
pub fn head<'a>(ui: &mut U<'a>, name: &'static str, buttons: impl FnOnce(&mut U<'a>)) {
    head_with(ui, name, |_| {}, buttons)
}
/// The same for a section with values that a layer may have of its own at one size of its screen.
pub fn head_of<'a>(ui: &mut U<'a>, c: Cards, part: Part, name: &'static str, buttons: impl FnOnce(&mut U<'a>)) {
    head_with(ui, name, |ui| own::dot(ui, c, part), buttons)
}
fn head_with<'a>(ui: &mut U<'a>, name: &'static str, sign: impl FnOnce(&mut U<'a>), buttons: impl FnOnce(&mut U<'a>)) {
    // 4 over 36, less the gap that follows.
    ui.stack(("head", name), bx().fill_w().h(34.0), |ui| {
        ui.row("words", bx().fill().mid().pads(0.0, 10.0, 0.0, 0.0), |ui| {
            ui.text(t(name), title());
            sign(ui)
        });
        // 5 over the edge: a button is 24 around a drawing of 14.
        ui.row("buttons", bx().fill().mid().justify(Align::End).gap(2.0).pads(0.0, 10.0, 0.0, 0.0).float(Float::At(5.0, 0.0)), buttons);
    });
}
/// A section with nothing in it yet: its name steps back.
pub fn empty<'a>(ui: &mut U<'a>, name: &'static str, buttons: impl FnOnce(&mut U<'a>)) {
    empty_with(ui, name, |_| {}, buttons)
}
/// The same for one a layer may have emptied at one size of its screen.
pub fn empty_of<'a>(ui: &mut U<'a>, c: Cards, part: Part, name: &'static str, buttons: impl FnOnce(&mut U<'a>)) {
    empty_with(ui, name, |ui| own::dot(ui, c, part), buttons)
}
fn empty_with<'a>(ui: &mut U<'a>, name: &'static str, sign: impl FnOnce(&mut U<'a>), buttons: impl FnOnce(&mut U<'a>)) {
    ui.stack(("empty", name), bx().fill_w().h(36.0).settles(), |ui| {
        ui.row("words", bx().fill().mid(), |ui| {
            ui.text(t(name), title().color(INK_MUTED));
            sign(ui)
        });
        ui.row("buttons", bx().fill().mid().justify(Align::End).gap(2.0).float(Float::At(5.0, 0.0)), buttons);
    });
}
pub fn line<'a>(ui: &mut U<'a>, key: impl std::hash::Hash, body: impl FnOnce(&mut U<'a>)) {
    ui.row(key, bx().fill_w().mid().gap(6.0).settles(), body);
}
/// How what a press adds to a section comes: from under what was pressed. When the panel turns to another
/// layer, all of it is there at once.
pub const COMES: Enter = Enter::From(0.0, -8.0, 0.0);
/// What opens under a line: its settings, or what is folded in it.
pub fn opened<'a>(ui: &mut U<'a>, body: impl FnOnce(&mut U<'a>)) {
    ui.col("opened", bx().fill_w().gap(6.0).enter(COMES), body);
}
/// The end of a line of fields: room for one button of 14, or two.
pub fn ends<'a>(ui: &mut U<'a>, buttons: usize, body: impl FnOnce(&mut U<'a>)) {
    let w = buttons as f32 * 26.0 - 12.0 + 4.0;
    ui.stack("ends", bx().w(w).h(28.0), |ui| {
        ui.row("in", bx().w(w + 5.0).h(28.0).mid().justify(Align::End).gap(2.0).float(Float::At(0.0, 0.0)), body);
    });
}
pub fn label(ui: &mut U, words: &'static str) {
    ui.text(t(words), txt(12.0).line(18.0).color(INK_MUTED));
}
/// A name over a field.
pub fn under<'a>(ui: &mut U<'a>, words: &'static str, body: impl FnOnce(&mut U<'a>)) {
    ui.col(words, bx().fill_w().gap(4.0), |ui| {
        label(ui, words);
        body(ui)
    });
}

/// A field that says by itself what it is: its name waits for the pointer to stay on it.
pub fn named<'a>(ui: &mut U<'a>, words: &'static str, body: impl FnOnce(&mut U<'a>)) {
    ui.row(words, bx().fill_w(), body).tip(t(words), "");
}
/// A name, and its field on the same line.
pub fn beside<'a>(ui: &mut U<'a>, words: &'static str, body: impl FnOnce(&mut U<'a>)) {
    ui.row(words, bx().fill_w().min_h(28.0).mid().gap(8.0), |ui| {
        ui.row("name", bx().w(84.0).mid(), |ui| {
            ui.text(t(words), txt(13.0).color(INK_MUTED));
        });
        ui.row("field", bx().fill_w(), body);
    });
}

/// The same in a panel that opens beside: the names take the room they need, the fields stand in one column.
pub fn across<'a>(ui: &mut U<'a>, words: &'static str, body: impl FnOnce(&mut U<'a>)) {
    ui.row(words, bx().fill_w().min_h(28.0).mid().gap(8.0), |ui| {
        ui.text(t(words), txt(13.0).fill());
        ui.row("field", bx().w(128.0), body);
    });
}

/// A field with a number.
pub fn number(ui: &mut U, c: Cards, p: Prop, look: Look) {
    let look = own::dress(c, p, look);
    let slot = Slot::Number(p);
    if !bind::can(c, slot) {
        return number_as(ui, p, p.of(c.s), look);
    }
    ui.stack(("bound", p), bx().fill_w().h(28.0).justify(Align::End), |ui| {
        let (shown, look) = bind::dress(ui, c, slot, look);
        let shown = shown.unwrap_or_else(|| p.of(c.s).map(|v| show(v, 2)).unwrap_or_default());
        ui.value(p, &shown, Look { hint: t("Mixed"), ..look }, move |e| msg(Msg::Set(p, e)));
        bind::button(ui, c, slot)
    });
}
pub fn number_as(ui: &mut U, p: Prop, v: Option<f32>, look: Look) {
    let shown = v.map(|v| show(v, 2)).unwrap_or_default();
    ui.value(p, &shown, Look { hint: t("Mixed"), ..look }, move |e| msg(Msg::Set(p, e)));
}
pub fn letter(label: &'static str) -> Look {
    Look { label, ..Look::default() }
}
pub fn with(icon: Icon) -> Look {
    Look { icon: Some(icon), ..Look::default() }
}
/// A field with a menu at its end.
pub fn number_menu<'a>(ui: &mut U<'a>, c: Cards, p: Prop, shown: Option<String>, look: Look, pop: Pop, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.stack(("menu", p), bx().fill_w().h(28.0).justify(Align::End), |ui| {
        let look = own::dress(c, p, look);
        let slot = Slot::Number(p);
        let binds = bind::can(c, slot);
        let (name, look) = if binds { bind::dress(ui, c, slot, look) } else { (None, look) };
        let words = name.or(shown).unwrap_or_else(|| p.of(c.s).map(|v| show(v, 2)).unwrap_or_default());
        // How it is worked out gives way to the number itself, in a narrow panel.
        let unit = ui.width(look.unit, txt(13.0));
        ui.watch(ui.id());
        let wide = ui.was_at(ui.id()).map_or(200.0, |r| r.w);
        let fits = ui.width(&words, txt(13.0)) + unit + 62.0 <= wide;
        let look = Look { unit: if fits { look.unit } else { "" }, room: look.room + if fits { unit } else { 0.0 }, ..look };
        ui.value("v", &words, Look { hint: t("Mixed"), unit: "", room: look.room + 26.0, ..look }, move |e: Edit| msg(Msg::Set(p, e)));
        ui.row("end", bx().h(28.0).mid(), |ui| {
            ui.text(look.unit, txt(13.0).color(INK_FAINT));
            if binds {
                bind::button(ui, c, slot)
            }
            chevron(ui, open(c, pop))
        });
        if c.is_open(pop) {
            ui.menu("menu", Float::UnderRight(4.0), 180.0, items(), CLOSE)
        }
    });
}
fn chevron(ui: &mut U, m: crate::Msg) {
    ui.row("more", bx().size(26.0, 28.0).center(), |ui| {
        ui.icon(Icon::ChevronDown, 12.0, if ui.hot() { INK } else { INK_FAINT });
    })
    .on_press(move |_| m.clone());
}
/// A field that opens a menu.
pub fn choice<'a>(ui: &mut U<'a>, c: Cards, shown: &str, pop: Pop, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.stack(("choice", pop), bx().fill_w().h(28.0), |ui| {
        ui.choice("v", shown, open(c, pop));
        if c.is_open(pop) {
            ui.menu("menu", Float::Under(4.0), 160.0, items(), CLOSE)
        }
    });
}
/// The same, in a popover.
pub fn choice_in<'a>(ui: &mut U<'a>, c: Cards, shown: &str, i: Inner, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.stack(("choice", i), bx().fill_w().h(28.0), |ui| {
        ui.choice("v", shown, msg(Msg::Inner((!c.is_open_in(i)).then_some(i))));
        if c.is_open_in(i) {
            ui.menu("menu", Float::Under(4.0), 140.0, items(), close_inner())
        }
    });
}
/// One word of several, for a menu.
pub fn one_of<T: Copy + PartialEq>(all: &[T], now: Option<T>, name: impl Fn(T) -> &'static str, a: impl Fn(T) -> Act) -> Vec<Item<crate::Msg>> {
    all.iter().map(|v| Item::new(t(name(*v)), act(a(*v))).on(now == Some(*v))).collect()
}
/// Icons side by side on the ground of a field.
pub fn group<'a>(ui: &mut U<'a>, key: &'static str, body: impl FnOnce(&mut U<'a>)) {
    ui.row(key, bx().fill_w().h(28.0).round(6.0).bg(FIELD).clip(), body);
}
pub fn in_group(ui: &mut U, icon: Icon, tip: &'static str, on: bool, m: crate::Msg) {
    ui.row(tip, bx().fill().center().round(6.0).bg(if on { PILL } else { Ink::CLEAR }).hover(FIELD), |ui| {
        ui.icon(icon, 14.0, if on || ui.hot() { INK } else { INK_MUTED });
    })
    .tip(t(tip), "")
    .on_click(m);
}
/// A button of 24 with a drawing of 14.
pub fn small(ui: &mut U, icon: Icon, tip: &'static str, on: bool, m: crate::Msg) {
    ui.small_button(tip, icon, on, m).tip(t(tip), "");
}
/// One that says that a way of working is on.
pub fn mode(ui: &mut U, icon: Icon, tip: &'static str, on: bool, m: crate::Msg) {
    if !on {
        return small(ui, icon, tip, false, m);
    }
    ui.row(tip, bx().size(24.0, 24.0).center().round(6.0).bg(ACCENT_SOFT), |ui| {
        ui.icon(icon, 14.0, ACCENT_TEXT);
    })
    .tip(t(tip), "")
    .on_click(m);
}
/// The name of a popover, and what closes it.
pub fn popover_title(ui: &mut U, words: &'static str) {
    ui.row("title", bx().fill_w().h(40.0).mid().pads(14.0, 0.0, 10.0, 0.0), |ui| {
        ui.text(t(words), title().fill());
        ui.small_button("close", Icon::Close, false, CLOSE);
    });
    ui.hline()
}
use kalka_ui::Ink;
