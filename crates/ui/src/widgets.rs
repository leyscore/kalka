// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What every part of the app shares: buttons, fields with a label, strips, menus.
use crate::theme::*;
use crate::tree::{Bx, Float, Txt, bx, txt};
use crate::ui::{Field, On, Ui};
use crate::{Act, Cursor, Enter, Face, Icon, Ink, Key, Mods, Rect, Sign};
use std::hash::Hash;

/// A line of a menu.
pub struct Item<M> {
    label: String,
    icon: Option<Icon>,
    keys: String,
    on: bool,
    /// Its tick stands before the words, in a column all the lines of the menu leave free.
    tick: Option<bool>,
    off: bool,
    ink: Option<Ink>,
    away: bool,
    does: Does<M>,
}

enum Does<M> {
    Say(M),
    Open(Vec<Item<M>>),
    /// The name of what follows.
    Title,
    Line,
}

impl<M> Item<M> {
    /// Between two groups.
    pub const LINE: Item<M> = Item { label: String::new(), icon: None, keys: String::new(), on: false, tick: None, off: false, ink: None, away: false, does: Does::Line };

    pub fn new(label: impl Into<String>, msg: M) -> Item<M> {
        Item { label: label.into(), does: Does::Say(msg), ..Item::LINE }
    }
    /// One that opens a menu beside it.
    pub fn sub(label: impl Into<String>, items: Vec<Item<M>>) -> Item<M> {
        Item { label: label.into(), does: Does::Open(items), ..Item::LINE }
    }
    pub fn title(label: impl Into<String>) -> Item<M> {
        Item { label: label.into(), does: Does::Title, ..Item::LINE }
    }
    pub fn icon(self, i: Icon) -> Item<M> {
        Item { icon: Some(i), ..self }
    }
    /// The shortcut, as it is shown.
    pub fn keys(self, s: impl Into<String>) -> Item<M> {
        Item { keys: s.into(), ..self }
    }
    /// With a tick at its end.
    pub fn on(self, v: bool) -> Item<M> {
        Item { on: v, ..self }
    }
    /// With a tick before it, or the room of one.
    pub fn tick(self, v: bool) -> Item<M> {
        Item { tick: Some(v), ..self }
    }
    /// Shown but not for now.
    pub fn off(self, v: bool) -> Item<M> {
        Item { off: v, ..self }
    }
    pub fn ink(self, c: Ink) -> Item<M> {
        Item { ink: Some(c), ..self }
    }
    pub fn danger(self) -> Item<M> {
        self.ink(DANGER)
    }
    /// It leaves the app, for the browser.
    pub fn away(self) -> Item<M> {
        Item { away: true, ..self }
    }
}

impl<M> Item<M> {
    /// Something to choose, not what separates or names the others.
    fn is_line(&self) -> bool {
        matches!(self.does, Does::Say(_) | Does::Open(_))
    }
    fn high(&self) -> f32 {
        match self.does {
            Does::Line => 9.0,
            Does::Title => 26.0,
            _ => LINE_H,
        }
    }
}
/// How high a line of a menu is.
const LINE_H: f32 = 28.0;
/// How many a long list of choices shows.
const SEEN: usize = 12;
/// More than these, and one types to find.
const MANY: usize = 20;

/// Letters without their case or their accents: « é » is found with an « e ».
fn plain(s: &str) -> String {
    let bare = |c| match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ą' => 'a',
        'ç' | 'ć' => 'c',
        'è' | 'é' | 'ê' | 'ë' | 'ę' | 'ė' => 'e',
        'ì' | 'í' | 'î' | 'ï' => 'i',
        'ł' => 'l',
        'ñ' | 'ń' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o',
        'ś' => 's',
        'ù' | 'ú' | 'û' | 'ü' => 'u',
        'ý' | 'ÿ' => 'y',
        'ź' | 'ż' => 'z',
        'ё' => 'е',
        c => c,
    };
    s.to_lowercase().chars().map(bare).collect()
}

/// What is around the value of a field of a panel.
#[derive(Clone, Copy, Default)]
pub struct Look {
    /// One or two letters before the value, or an icon: dragging it changes a number.
    pub label: &'static str,
    pub icon: Option<Icon>,
    /// After the value.
    pub unit: &'static str,
    /// Words rather than a number.
    pub prose: bool,
    /// It takes the keyboard when it appears, with its words chosen.
    pub auto: bool,
    pub hint: &'static str,
    /// The colour of its label, when there is something to say of the value.
    pub tag: Option<Ink>,
    /// The colour of a value that comes from elsewhere.
    pub ink: Option<Ink>,
    /// Room kept at its end for what stands over it.
    pub room: f32,
}

/// How much a button says.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Voice {
    #[default]
    Quiet,
    /// What the person most likely came for. One at a time.
    Strong,
    /// It destroys something, for good.
    Danger,
}

/// A button at the foot of a window or of a panel. Its words are the verb of what it does.
pub struct Press<M> {
    words: String,
    msg: M,
    voice: Voice,
    aside: bool,
    /// Why it cannot be pressed now.
    off: Option<String>,
}
impl<M> Press<M> {
    pub fn new(words: impl Into<String>, msg: M) -> Press<M> {
        Press { words: words.into(), msg, voice: Voice::Quiet, aside: false, off: None }
    }
    pub fn strong(self) -> Press<M> {
        Press { voice: Voice::Strong, ..self }
    }
    pub fn danger(self) -> Press<M> {
        Press { voice: Voice::Danger, ..self }
    }
    /// On the other side, away from the likely one.
    pub fn aside(self) -> Press<M> {
        Press { aside: true, ..self }
    }
    /// Grey while there is a reason, which is read when the pointer is on it.
    pub fn off(self, why: Option<impl Into<String>>) -> Press<M> {
        Press { off: why.map(Into::into), ..self }
    }
}

/// What was done to a field of a panel.
#[derive(Clone, Debug, PartialEq)]
pub enum Edit {
    /// Each letter typed.
    Typing(String),
    /// Enter, or the keyboard gone elsewhere.
    Done(String),
    /// Up or down by 1, or by 10 with Shift.
    Step(f32),
    /// The label dragged so far since the press, one for a point; `true` once let go.
    Scrub(f32, bool),
}

/// How high the picture of a question is.
pub const QUESTION_H: f32 = 136.0;

/// The ground of menus and popovers.
pub const fn sheet() -> Bx {
    bx().bg(MENU).border(EDGE).round(10.0).floats().enter(Enter::Pop)
}

impl<'a, M: Clone + 'static> Ui<'a, M> {
    pub fn hline(&mut self) {
        let n = self.tree.nodes.len();
        self.rect(("hline", n), bx().fill_w().h(1.0).bg(LINE));
    }
    pub fn vline(&mut self) {
        let n = self.tree.nodes.len();
        self.rect(("vline", n), bx().w(1.0).fill_h().bg(LINE));
    }

    /// The colour of what is in a control: it follows the ground, which does not jump either.
    pub fn lit(&mut self, on: bool, dim: Ink, full: Ink) -> Ink {
        let v = self.ease("lit", if on { 1.0 } else { 0.0 }, 0.12);
        dim.toward(full, v)
    }
    /// A square button with one icon.
    pub fn icon_button(&mut self, key: impl Hash, icon: Icon, side: f32, on: bool, msg: M) -> On<'_, 'a, M> {
        let (bg, hover) = if on { (PILL, PILL) } else { (Ink::CLEAR, FIELD) };
        self.row(key, bx().size(side, side).center().round(6.0).bg(bg).hover(hover), |ui| {
            let ink = ui.lit(on || ui.hot(), INK_MUTED, INK);
            ui.icon(icon, 16.0, ink);
        })
        .on_click(msg)
    }
    /// The one of panels: an icon of 14 in a button of 24. At the end of a row that stops 5 before the
    /// edge, it is the drawing that ends on the line of the fields.
    pub fn small_button(&mut self, key: impl Hash, icon: Icon, on: bool, msg: M) -> On<'_, 'a, M> {
        let (bg, hover) = if on { (PILL, PILL) } else { (Ink::CLEAR, FIELD) };
        self.row(key, bx().size(24.0, 24.0).center().round(6.0).bg(bg).hover(hover), |ui| {
            let ink = ui.lit(on || ui.hot(), INK_MUTED, INK);
            ui.icon(icon, 14.0, ink);
        })
        .on_click(msg)
    }
    /// A button with a word.
    pub fn text_button(&mut self, key: impl Hash, label: &str, strong: bool, msg: M) -> On<'_, 'a, M> {
        self.button(key, label, if strong { Voice::Strong } else { Voice::Quiet }, msg)
    }
    pub fn button(&mut self, key: impl Hash, label: &str, voice: Voice, msg: M) -> On<'_, 'a, M> {
        self.button_in(key, bx(), label, voice, false).on_click(msg)
    }
    fn button_in(&mut self, key: impl Hash, b: Bx, label: &str, voice: Voice, off: bool) -> On<'_, 'a, M> {
        let (bg, hover, ink) = match voice {
            _ if off => (FIELD, FIELD, INK_OFF),
            Voice::Quiet => (FIELD, FIELD_HOVER, INK_LABEL),
            Voice::Strong => (ACCENT, ACCENT_HOVER, Ink::WHITE),
            Voice::Danger => (RED, RED_HOVER, Ink::WHITE),
        };
        self.row(key, b.h(30.0).center().round(8.0).pad_xy(12.0, 0.0).bg(bg).hover(hover), |ui| {
            ui.text(label, txt(13.0).medium().color(ink));
        })
    }
    /// One of them alone, at the end of a field.
    pub fn press(&mut self, key: impl Hash, a: Press<M>) {
        self.press_in(key, bx(), a)
    }
    pub fn press_in(&mut self, key: impl Hash, b: Bx, a: Press<M>) {
        let on = self.button_in(key, b, &a.words, a.voice, a.off.is_some());
        match a.off {
            Some(why) => on.tip(&why, ""),
            None => on.on_click(a.msg),
        };
    }
    /// The buttons at the end of a window or of a panel, the likeliest last. Where their words are too long for
    /// one line of `room`, they stand one under the other, the likeliest first.
    pub fn foot(&mut self, room: f32, answers: Vec<Press<M>>) {
        const GAP: f32 = 8.0;
        let wide: f32 = answers.iter().map(|a| self.width(&a.words, txt(13.0).medium()).ceil() + 24.0 + GAP).sum::<f32>() - GAP;
        let one = |ui: &mut Self, i: usize, b: Bx, a: Press<M>| ui.press_in(("press", i), b, a);
        if wide > room {
            self.col("foot", bx().fill_w().gap(GAP), |ui| {
                for (i, a) in answers.into_iter().enumerate().rev() {
                    one(ui, i, bx().fill_w(), a)
                }
            });
            return;
        }
        self.row("foot", bx().fill_w().h(30.0).mid().gap(GAP), |ui| {
            let (left, right): (Vec<_>, Vec<_>) = answers.into_iter().enumerate().partition(|a| a.1.aside);
            left.into_iter().for_each(|(i, a)| one(ui, i, bx(), a));
            ui.push();
            right.into_iter().for_each(|(i, a)| one(ui, i, bx(), a));
        });
    }
    /// A strip of buttons, one of them on. Words keep the same margin in all of them; in a box as large as
    /// its content, the strip is as wide as its words.
    pub fn segments(&mut self, key: impl Hash, body: impl FnOnce(&mut Self)) -> On<'_, 'a, M> {
        self.row(key, bx().fill_w().h(28.0).gap(2.0).pad(2.0).round(6.0).bg(SEGMENT), body)
    }
    pub fn segment(&mut self, key: impl Hash, label: &str, on: bool, msg: M) -> On<'_, 'a, M> {
        self.row(key, segment_box(on).airy(2.0 * SEGMENT_AIR), |ui| {
            let ink = ui.lit(on || ui.hot(), INK_MUTED, INK);
            ui.text(label, txt(12.0).color(ink));
        })
        .on_click(msg)
    }
    pub fn icon_segment(&mut self, key: impl Hash, icon: Icon, on: bool, msg: M) -> On<'_, 'a, M> {
        self.row(key, segment_box(on), |ui| {
            let ink = ui.lit(on || ui.hot(), INK_MUTED, INK);
            ui.icon(icon, 14.0, ink);
        })
        .on_click(msg)
    }
    /// A square to tick, and what it is for.
    pub fn check(&mut self, key: impl Hash, label: &str, on: bool, msg: M) -> On<'_, 'a, M> {
        self.row(key, bx().h(24.0).mid().gap(8.0), |ui| {
            let full = ui.ease("full", if on { 1.0 } else { 0.0 }, 0.16);
            // A pen draws the tick; it goes with its ground.
            let pen = ui.ease("pen", if on { 1.0 } else { 0.0 }, if on { 0.26 } else { 0.0 });
            let part = if on { pen } else { 1.0 };
            let edge = INK.fade(if ui.hot() { 0.4 } else { 0.25 });
            ui.paint("box", bx().size(16.0, 16.0).round(4.0).bg(Ink::CLEAR.toward(ACCENT, full)).border(edge.toward(ACCENT, full)), move |p, r| {
                if full > 0.0 {
                    p.sign(Sign::Done, r.grown(1.0), full, part)
                }
            });
            ui.text(label, txt(13.0).color(INK));
        })
        .on_click(msg)
    }
    /// A switch.
    pub fn toggle(&mut self, key: impl Hash, on: bool, msg: M) -> On<'_, 'a, M> {
        let at = self.ease(("at", self.id_of(&key)), if on { 1.0 } else { 0.0 }, 0.2);
        self.stack(key, bx().size(28.0, 16.0).round(8.0).bg(PILL.toward(ACCENT, at)), |ui| {
            // It stretches on its way.
            let more = 12.0 * at * (1.0 - at);
            // And under the finger.
            let held = ui.held();
            let more = more.max(3.0 * ui.ease("held", if held { 1.0 } else { 0.0 }, 0.12));
            ui.rect("dot", bx().size(12.0 + more, 12.0).round(6.0).bg(INK_MUTED.toward(Ink::WHITE, at)).float(Float::At(2.0 + at * (12.0 - more), 2.0)));
        })
        .on_click(msg)
    }

    /// A field of a panel: 28 high, its label before the value. On a number, the arrows step it and
    /// dragging the label changes it.
    pub fn value(&mut self, key: impl Hash, value: &str, look: Look, f: impl Fn(Edit) -> M + Clone + 'static) -> On<'_, 'a, M> {
        let number = !look.prose && value.trim().parse::<f32>().is_ok_and(f32::is_finite);
        self.row(key, bx().fill_w().h(28.0).mid().pads(if look.label.is_empty() && look.icon.is_none() { 10.0 } else { 0.0 }, 0.0, if look.unit.is_empty() { 0.0 } else { look.room.max(8.0) }, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER).clip(), |ui| {
            if !look.label.is_empty() || look.icon.is_some() {
                // A place of its own, so that the values of a column start on one line.
                let tag = ui.row("tag", bx().w(28.0).fill_h().center(), |ui| {
                    let ink = look.tag.unwrap_or(INK_FAINT);
                    match look.icon {
                        Some(i) => ui.icon(i, 14.0, ink),
                        None => ui.text(look.label, txt(13.0).color(ink)),
                    };
                });
                if number {
                    let f = f.clone();
                    tag.cursor(Cursor::SizeX).on_drag(move |p| match p.act {
                        Act::Drag => Some(f(Edit::Scrub(p.dx, false))),
                        Act::Up => Some(f(Edit::Scrub(p.dx, true))),
                        _ => None,
                    });
                }
            }
            let t = txt(13.0).color(look.ink.unwrap_or(INK));
            let (typing, done) = (f.clone(), f.clone());
            // A press at its end, where a menu or a diamond may come, is in the field too.
            let end = if look.unit.is_empty() { look.room.max(8.0) } else { 0.0 };
            let field = ui
                .field("v", value, { let f = Field::new(t).hint(look.hint).select_all(); if look.auto { f.auto() } else { f } }.at(bx().fill().pads(0.0, 0.0, end, 0.0)))
                .on_text(move |s| typing(Edit::Typing(s)))
                .on_commit(move |s| done(Edit::Done(s)));
            if number {
                field
                    .on_key(Key::Up, Mods::NONE, f(Edit::Step(1.0)))
                    .on_key(Key::Down, Mods::NONE, f(Edit::Step(-1.0)))
                    .on_key(Key::Up, Mods::SHIFT, f(Edit::Step(10.0)))
                    .on_key(Key::Down, Mods::SHIFT, f(Edit::Step(-10.0)));
            }
            if !look.unit.is_empty() {
                ui.space(4.0);
                ui.text(look.unit, txt(13.0).color(INK_FAINT));
            }
        })
    }
    /// A field that only opens its choices.
    pub fn choice(&mut self, key: impl Hash, shown: &str, open: M) -> On<'_, 'a, M> {
        self.row(key, bx().fill_w().h(28.0).mid().gap(4.0).pads(10.0, 0.0, 9.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.text(shown, txt(13.0).fill());
            let ink = ui.lit(ui.hot(), INK_FAINT, INK_LABEL);
            ui.icon(Icon::ChevronDown, 12.0, ink);
        })
        .on_press(move |_| open.clone())
    }

    /// A menu, placed beside what is being filled. A press outside, or Esc, says `close`.
    pub fn menu(&mut self, key: impl Hash, at: Float, min_w: f32, items: Vec<Item<M>>, close: M) {
        self.popover(key, at, bx().min_w(min_w).pad(5.0), close, |ui| ui.menu_lines(items));
    }
    /// The lines of a menu, in a popover that has something else too. A long list of choices shows [`SEEN`] of
    /// them, from the one that is chosen, and scrolls; a longer one is looked through by typing.
    pub fn menu_lines(&mut self, items: Vec<Item<M>>) {
        let menu = self.id();
        let from = self.tree.nodes[self.tree.find(menu).expect("it is being filled") as usize].parent;
        let from = self.tree.nodes[from as usize].id;
        let ticks = items.iter().any(|i| i.tick.is_some());
        let icons = items.iter().any(|i| i.icon.is_some());
        let mut items: Vec<(usize, Item<M>)> = items.into_iter().enumerate().collect();
        let count = items.iter().filter(|i| i.1.is_line()).count();
        // Commands are seen whole: a menu has twenty of them at most.
        let long = count > MANY || count > SEEN && items.iter().any(|i| i.1.on);
        if !long {
            self.core.menus.menu(menu, from);
            for (i, item) in items {
                self.menu_line(i, item, ticks, icons)
            }
            return;
        }
        let mut list = bx().fill_w();
        let mut find = String::new();
        if count > MANY {
            // As wide with what is found as with all of them.
            let beside = if ticks { 18.0 } else { 0.0 } + if icons { 23.0 } else { 0.0 } + 20.0;
            let wide = items.iter().map(|(_, i)| {
                let keys = if i.keys.is_empty() { 0.0 } else { 18.0 + self.width(&i.keys, txt(12.0)) };
                self.width(&i.label, txt(13.0)) + keys + if i.on { 32.0 } else { 0.0 }
            });
            list = list.min_w((wide.fold(0.0, f32::max) + beside).ceil());
            let (hint, none) = self.core.menus.words;
            self.row("find", bx().fill_w().h(32.0).mid().gap(8.0).pads(10.0, 0.0, 10.0, 4.0), |ui| {
                ui.icon(Icon::Search, 14.0, INK_MUTED);
                let id = ui.id_of("words");
                find = ui.core.typed(id);
                ui.core.menus.find = id;
                ui.field("words", &find, Field::new(txt(13.0)).hint(hint).auto().at(bx().fill()));
            });
            self.hline();
            self.space(5.0);
            let want = plain(find.trim());
            if !want.is_empty() {
                items.retain(|i| i.1.is_line() && plain(&i.1.label).contains(&want));
                // Those that begin with it come first.
                items.sort_by_key(|i| !plain(&i.1.label).starts_with(&want));
                if items.is_empty() {
                    items.push((usize::MAX, Item::title(none)))
                }
            }
        }
        // Once looked through, it is as high as what was found.
        let whole = items.iter().map(|i| i.1.high()).sum::<f32>().min(SEEN as f32 * LINE_H);
        self.col("lines", list.h(whole).scroll(), |ui| {
            let id = ui.id();
            ui.core.menus.menu(id, from);
            let first = items.iter().find(|i| i.1.is_line() && !i.1.off).map_or(0, |i| ui.id_of(i.0));
            let was = ui.core.menus.at();
            let (l, new) = ui.core.menus.long(id);
            let (typed, shown) = (l.find != find, l.shown);
            l.find.clone_from(&find);
            let at = if !typed { was } else if find.trim().is_empty() { 0 } else { first };
            l.shown = at;
            ui.core.menus.go(at);
            let mut top = 0.0;
            let mut seen = None;
            for (i, item) in items {
                let high = item.high();
                if new && item.on || at != 0 && at != shown && ui.id_of(i) == at {
                    seen = Some(top)
                }
                top += high;
                ui.menu_line(i, item, ticks, icons)
            }
            let s = ui.core.scrolls.entry(id).or_default();
            // It opens with the chosen one in the middle; the arrows then move it no more than they need.
            if new {
                (s.at, s.to) = (seen.map_or(0.0, |y| (y - (whole - LINE_H) / 2.0).max(0.0)), None)
            } else if typed {
                (s.at, s.to) = (0.0, None)
            } else if let Some(y) = seen {
                (s.at, s.to) = (s.at.min(y).max(y + LINE_H - whole), None)
            }
        });
    }
    /// What a long menu says in the field that looks through it, and when nothing is found.
    pub fn menu_words(&mut self, find: &'static str, none: &'static str) {
        self.core.menus.words = (find, none)
    }
    /// A sheet over the rest, that a press outside or Esc closes.
    pub fn popover(&mut self, key: impl Hash, at: Float, b: Bx, close: M, body: impl FnOnce(&mut Self)) -> On<'_, 'a, M> {
        let s = sheet();
        let b = Bx { bg: s.bg, border: s.border, border_w: s.border_w, radii: s.radii, shadow: s.shadow, enter: s.enter, ..b }.float(at).scroll();
        self.col(key, b, body).on_outside(close.clone()).on_key(Key::Esc, Mods::NONE, close)
    }
    fn menu_line(&mut self, i: usize, item: Item<M>, ticks: bool, icons: bool) {
        let b = bx().fill_w().h(LINE_H).mid().pad_xy(10.0, 0.0).round(6.0);
        let Item { label, icon, keys, on, tick, off, ink, away, does } = item;
        if let Does::Line = does {
            self.row(("line", i), bx().fill_w().pads(7.0, 4.0, 7.0, 4.0), |ui| ui.hline());
            return;
        }
        if let Does::Title = does {
            self.row(("title", i), b.h(26.0), |ui| {
                ui.text(label, txt(12.0).color(INK_FAINT));
            });
            return;
        }
        let id = self.id_of(i);
        let (mut lit, mut open) = (false, false);
        if !off {
            let (menu, hot, now) = (self.id(), self.core.hover.contains(&id), self.core.now);
            let again;
            (lit, open, again) = self.core.menus.line(menu, id, matches!(does, Does::Open(_)), hot, now);
            if let Some(s) = again {
                self.again_in(s)
            }
        }
        let (say, items) = match does {
            Does::Say(m) => (Some(m), None),
            Does::Open(v) => (None, Some(v)),
            _ => (None, None),
        };
        let words = if off { INK_OFF } else { ink.unwrap_or(INK) };
        let soft = if off { INK_OFF } else { ink.unwrap_or(INK_MUTED) };
        let ground = if lit { MENU_HOVER } else { Ink::CLEAR };
        // The ground under the pointer is told too, so that the line feels it even with nothing to say.
        let row = self.row(i, b.bg(ground).hover(ground), |ui| {
            if ticks {
                ui.row("tick", bx().size(18.0, 28.0).mid(), |ui| {
                    if tick == Some(true) {
                        ui.icon(Icon::Tick, 12.0, words);
                    }
                });
            }
            if icons {
                ui.row("icon", bx().size(23.0, 28.0).mid(), |ui| {
                    if let Some(i) = icon {
                        ui.icon(i, 14.0, soft);
                    }
                });
            }
            ui.text(label, txt(13.0).color(words).fill());
            if !keys.is_empty() {
                ui.space(18.0);
                ui.text(keys, txt(12.0).color(if off { INK_OFF } else { ink.unwrap_or(INK_FAINT) }));
            }
            if on {
                ui.space(18.0);
                ui.icon(Icon::Tick, 14.0, words);
            }
            if away {
                ui.space(18.0);
                ui.icon(Icon::External, 13.0, INK_FAINT);
            }
            if let Some(items) = items {
                ui.space(18.0);
                ui.icon(Icon::Chevron, 12.0, if off { INK_OFF } else { INK_FAINT });
                if open {
                    // Its edge covers the one of the menu it comes from.
                    ui.col("sub", Bx { min_w: 176.0, ..sheet() }.pad(5.0).float(Float::Beside(4.0)).scroll(), |ui| ui.menu_lines(items));
                }
            }
        });
        if let Some(m) = say.filter(|_| !off) {
            row.on_click(m);
        }
    }
    /// A window in the middle of the screen, over a veil.
    pub fn dialog(&mut self, key: impl Hash, w: f32, close: M, body: impl FnOnce(&mut Self)) {
        self.dialog_held(key, w, close, false, body)
    }
    /// The same; while it is `held` a press beside it does not close it, so that what was typed is not lost.
    pub fn dialog_held(&mut self, key: impl Hash, w: f32, close: M, held: bool, body: impl FnOnce(&mut Self)) {
        self.stack(key, bx().fill().center().bg(VEIL).float(Float::Middle).level(20).enter(Enter::Fade), |ui| {
            let s = sheet();
            let sheet = ui.col("sheet", Bx { w: crate::Size::Px(w), ..s }.bg(PAGE).round(14.0).enter(Enter::Rise), body).on_key(Key::Esc, Mods::NONE, close.clone());
            if !held {
                sheet.on_outside(close);
            }
        });
    }

    /// The top of a dialog: its name, a line under it when there is one, and its cross.
    pub fn dialog_head(&mut self, name: &str, more: &str, close: M) {
        self.row("head", bx().fill_w().h(if more.is_empty() { 56.0 } else { 76.0 }).mid().pads(20.0, 0.0, 16.0, 0.0), |ui| {
            ui.col("words", bx().fill_w().gap(3.0), |ui| {
                ui.text(name, txt(16.0).face(Face::Display));
                if !more.is_empty() {
                    ui.text(more, txt(13.0).color(INK_MUTED));
                }
            });
            ui.icon_button("close", Icon::Close, 28.0, false, close);
        });
    }
    /// A window that asks before something is lost: what it is about, in a picture, its name, what happens, and the
    /// answers. Enter gives the strong one, never one that destroys.
    pub fn question(&mut self, key: impl Hash, name: &str, words: &str, close: M, picture: impl FnOnce(&mut Self), answers: Vec<Press<M>>) {
        const W: f32 = 400.0;
        const PAD: f32 = 20.0;
        let enter = answers.iter().find(|a| a.voice == Voice::Strong && a.off.is_none()).map(|a| a.msg.clone());
        self.dialog(key, W, close.clone(), |ui| {
            ui.stack("about", bx().fill_w().h(QUESTION_H).bg(FIELD).rounds([13.0, 13.0, 0.0, 0.0]).clip(), |ui| {
                picture(ui);
                ui.row("x", bx().float(Float::At(W - 28.0 - 12.0, 12.0)), |ui| _ = ui.icon_button("close", Icon::Close, 28.0, false, close));
            });
            let mut all = ui.col("in", bx().fill_w().gap(6.0).pads(PAD, 18.0, PAD, PAD), |ui| {
                ui.text(name, txt(16.0).face(Face::Display).line(22.0).wrap().fill());
                ui.text(words, txt(13.0).color(INK_MUTED).line(19.0).wrap().fill());
                ui.space(12.0);
                ui.foot(W - PAD * 2.0, answers)
            });
            if let Some(m) = enter {
                all = all.on_key(Key::Enter, Mods::NONE, m)
            }
            let _ = all;
        })
    }
    /// What is written on a key. The letters have no sign for the one that erases.
    pub fn key_words(&mut self, key: &str, t: Txt) {
        if key == "⌫" {
            self.icon(Icon::Backspace, 14.0, t.color);
        } else {
            self.text(key, t);
        }
    }

    /// The app's tile: the mark in white on the accent.
    pub fn tile(&mut self, side: f32) {
        self.paint("tile", bx().size(side, side), move |c, r| {
            c.round(r, side * 0.25, ACCENT);
            mark(c, r.grown(-side * 0.17), Ink::WHITE)
        });
    }
}

/// The Kalka mark.
pub fn mark(c: &mut crate::Painter, r: Rect, ink: Ink) {
    let light = c.light;
    c.text.drawing(c.scene, 1 << 32, r, ink.of(light), |side| {
        let k = side / 72.0;
        let at = |x: f32, y: f32| ((x - 14.0) * k, (y - 14.0) * k);
        let mut p = crate::Path::default();
        let mut shape = |points: &[(f32, f32)]| {
            for (i, q) in points.iter().enumerate() {
                let q = at(q.0, q.1);
                if i == 0 { p.move_to(q.0, q.1) } else { p.line_to(q.0, q.1) }
            }
            p.close()
        };
        shape(&[(14.0, 14.0), (36.0, 14.0), (36.0, 86.0), (14.0, 86.0)]);
        shape(&[(40.0, 50.0), (86.0, 14.0), (86.0, 50.0)]);
        let arc: Vec<(f32, f32)> = (0..=24).map(|i| (i as f32 / 24.0 * std::f32::consts::FRAC_PI_2).sin_cos()).map(|(s, c)| (86.0 - 46.0 * c, 50.0 + 36.0 * s)).collect();
        shape(&[&[(86.0, 50.0)], &arc[..]].concat().into_iter().rev().collect::<Vec<_>>());
        p
    })
}

/// Beside the words of a segment, on each side.
const SEGMENT_AIR: f32 = 12.0;

fn segment_box(on: bool) -> Bx {
    let b = bx().fill().center().round(4.0);
    if on { b.glides(SEGMENT_ON) } else { b.hover(FIELD_HOVER) }
}

/// The style of a section's title.
pub const fn title() -> Txt {
    txt(13.0).medium()
}
