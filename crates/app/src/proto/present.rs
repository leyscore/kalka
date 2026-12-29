// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The preview: the prototype played over the whole window, under the tabs. `apart` plays the same in a
//! window of its own.
use super::{apart, codes, edits::Pick};
use crate::files::Files;
use crate::shell::{Pop, TOP_H};
use crate::{Command, Kalka, commands, people, t};
use kalka_doc::{Doc, Id};
use kalka_film::{Playing, Show};
use kalka_proto::persona::Persona;
use kalka_proto::{device, links, player};
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Bx, Cursor, Cx, Enter, Float, Icon, Item, Key, Mods, Painter, Pointer, Rect, Typed, Ui, bx, sheet, txt};
use std::sync::Arc;

#[derive(Clone, Debug)]
pub enum Msg {
    /// From a screen, or from where the page starts.
    Open(Option<Id>),
    /// The same, in a window of its own.
    Apart(Option<Id>),
    Leave,
    Reset,
    /// As someone else sees it.
    As(Persona),
    /// The menu of the flows: open or not.
    Flows(bool),
    /// Another flow, from its first screen.
    Flow(Id),
    Pointer(Pointer),
    /// Words typed in a field of the prototype.
    Write(String),
    /// Letters being composed in it.
    Compose(String),
    /// What the buttons of a video ask, in the words of the actions: which, what, and where to.
    Media(Id, &'static str, f32),
}

/// What is being played.
pub(crate) struct Present {
    show: Show,
    /// Those of the document it is of. Tabs change places, and layers of two documents have the same ids.
    of: Arc<Files>,
}

impl Kalka {
    /// The preview of the document on screen.
    pub fn playing(&self) -> Option<&Show> {
        if self.is_home() {
            return None;
        }
        let t = self.tabs.get(self.tab)?;
        self.proto.play.as_ref().filter(|p| Arc::ptr_eq(&p.of, &t.files) && p.show.page() == t.edit.page).map(|p| &p.show)
    }
}

pub(super) fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Open(at) => return open(k, at, cx),
        Msg::Leave => return leave(k),
        Msg::Apart(at) => return apart::open(k, at),
        Msg::Flows(open) => return k.pop = open.then_some(Pop::Proto(Pick::Flow)),
        _ => {}
    }
    if k.playing().is_none() {
        return;
    }
    if !matches!(m, Msg::Pointer(p) if p.act != Act::Down) {
        k.pop = None
    }
    // The comments are over what plays.
    if let Msg::Pointer(p) = &m
        && people::pointer(k, p, cx)
    {
        return;
    }
    let Some(p) = &mut k.proto.play else { return };
    act(&mut p.show, &k.tabs[k.tab].edit.doc, m);
    follow_address(k)
}
/// What the pointer and the bar do to what plays.
pub(super) fn act(s: &mut Show, d: &Doc, m: Msg) {
    match m {
        Msg::Reset => s.reset(d),
        Msg::As(who) => s.see_as(d, who, crate::words::now(), crate::when::today()),
        Msg::Flow(at) => s.start_at(d, at),
        Msg::Write(w) => s.write(&w),
        Msg::Compose(w) => s.compose(&w),
        Msg::Media(on, what, to) => s.media(on, what, to),
        Msg::Pointer(e) => match e.act {
            Act::Down if e.button == Button::Left => s.press(d, e.x, e.y, e.clicks),
            Act::Drag | Act::Hover => s.moved(d, e.x, e.y),
            Act::Up if e.button == Button::Left => s.release(d, e.x, e.y),
            Act::Leave => s.leave(d),
            Act::Wheel { dx, dy, smooth } => {
                // A mouse has one wheel: Shift turns it on its side.
                let (dx, dy) = if e.mods.shift && !smooth && dx == 0.0 { (dy, 0.0) } else { (dx, dy) };
                s.wheel(e.x, e.y, -dx, -dy)
            }
            _ => {}
        },
        _ => {}
    }
}
/// The screen to start from, said when there is none.
pub(super) fn start_of(k: &mut Kalka, at: Option<Id>) -> Option<Id> {
    k.pop = None;
    let e = &mut k.now_mut().edit;
    e.stop();
    let start = at.and_then(|i| e.doc.artboard_of(i)).or_else(|| player::starts_at(&e.doc, e.page, e.picked()));
    k.notice = start.is_none().then(|| t("Draw a frame first: the preview starts from one.").into());
    start
}
fn open(k: &mut Kalka, at: Option<Id>, cx: &mut Cx) {
    leave(k);
    cx.blur();
    let Some(start) = start_of(k, at) else { return };
    let tab = k.now();
    let (d, page) = (&tab.edit.doc, tab.edit.page);
    let files = tab.files.clone();
    let show = Show::new(d, page, start, Arc::new(move |f| files.data(f)), k.wake.clone());
    k.proto.play = Some(Present { show, of: tab.files.clone() })
}
pub(crate) fn leave(k: &mut Kalka) {
    if let Some(p) = k.proto.play.take() {
        k.proto.over.push(p.show)
    }
}
/// Opens what a link of the prototype asked for: a page of the web, never a program.
fn follow_address(k: &mut Kalka) {
    let asked = k.proto.play.as_mut().and_then(|p| p.show.take_address());
    if let Some(a) = asked
        && !kalka_sys::open_page(&a)
    {
        k.notice = Some(t("This link does not lead to a page of the web.").into())
    }
}

/// Every key is the prototype's while it plays; Esc leaves when it has no use for it.
pub(super) fn key(k: &mut Kalka, key: Key, mods: Mods, cx: &mut Cx) -> bool {
    if k.playing().is_none() {
        return false;
    }
    let Some(p) = &mut k.proto.play else { return false };
    let d = &k.tabs[k.tab].edit.doc;
    let taken = clip(&mut p.show, d, key, mods, cx) || p.show.keys(d, &codes(key, mods));
    follow_address(k);
    if !taken && people::key(k, key, mods) {
        return true;
    }
    if !taken && key == Key::Esc {
        if k.pop.take().is_none() {
            leave(k)
        }
        return true;
    }
    // The commands that make sense while it plays go on.
    taken || !matches!(commands::asked(k, key, mods), Some(Command::Play | Command::Comment | Command::New | Command::Open | Command::Save | Command::CloseTab | Command::Settings))
}

/// Copy, cut and paste in the field typed in. Says whether it was one of them.
pub(super) fn clip(s: &mut Show, d: &Doc, key: Key, mods: Mods, cx: &mut Cx) -> bool {
    if !mods.cmd || mods.alt || s.caret(d).is_none() {
        return false;
    }
    match key {
        Key::Char('v') => {
            if let Some(w) = cx.paste() {
                s.write(&w)
            }
        }
        Key::Char(c @ ('c' | 'x')) => {
            if let Some(w) = s.copy_words(c == 'x').filter(|w| !w.is_empty()) {
                cx.copy(&w)
            }
        }
        _ => return false,
    }
    true
}

/// What is behind the screens, and behind the tabs too.
pub(crate) fn backdrop(k: &Kalka) -> Ink {
    behind(&k.now().edit.doc, k.now().edit.page)
}
pub(super) fn behind(d: &Doc, page: usize) -> Ink {
    Ink::same(device::backdrop(d, page).bits())
}
/// The part of the window it plays in.
fn spot(window: (f32, f32)) -> Rect {
    Rect::new(0.0, TOP_H, window.0, (window.1 - TOP_H).max(1.0))
}
/// A frame of the window while it plays. `false` when nothing does.
pub(crate) fn before_frame(k: &mut Kalka, gpu: &mut kalka_gfx::Gpu, cx: &mut Cx) -> bool {
    if let Some(s) = apart::follow(k, cx.time()) {
        cx.again_in(s)
    }
    if k.playing().is_none() {
        leave(k)
    }
    for mut s in k.proto.over.drain(..) {
        s.clear(gpu)
    }
    let calm = k.settings.is_calm(&k.own.prefs);
    let Some(p) = &mut k.proto.play else { return false };
    p.show.calm = calm;
    let at = spot(cx.window());
    if let Some(s) = p.show.prepare(&k.tabs[k.tab].edit.doc, (at.w, at.h), cx.scale(), cx.time(), gpu) {
        cx.again_in(s)
    }
    follow_address(k);
    people::follow_preview(k, gpu, cx);
    true
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(s) = k.playing() else { return };
    let (d, at) = (&k.now().edit.doc, spot(ui.window()));
    let msg = |m| crate::Msg::Proto(super::Msg::Present(m));
    ui.stack("present", bx().fill().clip(), |ui| {
        let (x, y) = ui.pointer();
        stage(ui, d, s, at, people::cursor(k, x - at.x, y - at.y), msg);
        let more = move |ui: &mut Ui<'a, crate::Msg>| {
            if !kalka_here::BROWSER {
                people::share_quietly(k, ui, word_button());
            }
            ui.small_button("comment", Icon::Comment, k.people.placing, crate::Msg::Do(Command::Comment)).tip(t("Comment"), "C");
            if !kalka_here::BROWSER {
                ui.small_button("apart", Icon::External, false, msg(Msg::Apart(Some(s.player.start())))).tip(t("Preview in New Window"), "");
            }
            ui.small_button("leave", Icon::Close, false, msg(Msg::Leave)).tip(t("Leave the preview"), "Esc");
        };
        people::over_preview(k, ui, Rect::new(0.0, 0.0, at.w, at.h - BAR));
        bar(ui, k.now().name(), d, s, at, k.pop == Some(Pop::Proto(Pick::Flow)), more, msg)
    });
}
/// The prototype itself, `at` a place of the window. `over` is the cursor of what is over it.
pub(super) fn stage<'a, M: Clone + 'static>(ui: &mut Ui<'a, M>, d: &'a Doc, s: &'a Show, at: Rect, over: Option<Cursor>, msg: impl Fn(Msg) -> M + Copy + 'static) {
    let (px, py) = ui.pointer();
    let cursor = match at.holds(px, py).then(|| s.answers(d, px - at.x, py - at.y)).flatten() {
        Some(true) => Cursor::Text,
        Some(false) => Cursor::Hand,
        None => Cursor::Arrow,
    };
    let stage = ui.paint("stage", bx().fill(), move |c, r| paint(d, s, c, r)).on_pointer(move |p| Some(msg(Msg::Pointer(p)))).cursor(over.unwrap_or(cursor));
    if let Some(r) = s.caret(d) {
        // Keys go to the prototype by themselves.
        stage.on_type(r.moved(at.x, at.y), move |t| match t {
            Typed::Text(w) => Some(msg(Msg::Write(w))),
            Typed::Compose(w) => Some(msg(Msg::Compose(w))),
            Typed::Key(..) => None,
        });
    }
    for v in s.videos().filter(|v| v.controls) {
        if let Some((_, r)) = s.rect_of(v.on) {
            let r = r.moved(at.x, at.y).cut(&at);
            if r.w >= 90.0 && r.h >= 40.0 {
                controls(ui, v, r.moved(-at.x, -at.y), msg)
            }
        }
    }
}
/// The buttons over a video that shows them, at its bottom.
fn controls<M: Clone + 'static>(ui: &mut Ui<M>, v: Playing, r: Rect, msg: impl Fn(Msg) -> M + Copy + 'static) {
    let button = |ui: &mut Ui<M>, icon, tip, what| {
        ui.row(tip, bx().size(22.0, 22.0).center().round(4.0).hover(Ink::same(0xffffff30)), |ui| {
            ui.icon(icon, 14.0, Ink::WHITE);
        })
        .tip(t(tip), "")
        .on_click(msg(Msg::Media(v.on, what, 0.0)));
    };
    let clock = |s: f32| format!("{}:{:02}", s as u32 / 60, s as u32 % 60);
    let words = || txt(11.0).color(Ink::WHITE);
    ui.row(("video", v.on), bx().size(r.w - 12.0, 32.0).mid().gap(8.0).pad_xy(6.0, 0.0).round(6.0).bg(Ink::same(0x000000a0)).float(Float::At(r.x + 6.0, r.bottom() - 38.0)), |ui| {
        let (icon, tip) = if v.going { (Icon::Pause, "Pause") } else { (Icon::Play, "Play") };
        button(ui, icon, tip, "TOGGLE_PLAY_PAUSE");
        ui.text(clock(v.at), words());
        ui.paint("way", bx().fill_w().h(16.0), move |p, r| {
            let line = |to: f32| Rect::new(r.x, r.y + 6.0, r.w * to, 4.0);
            p.round(line(1.0), 2.0, Ink::same(0xffffff50));
            p.round(line((v.at / v.seconds).clamp(0.0, 1.0)), 2.0, Ink::WHITE)
        })
        .on_pointer(move |p| matches!(p.act, Act::Down | Act::Drag).then(|| msg(Msg::Media(v.on, "SKIP_TO", (p.x / p.rect.w.max(1.0)).clamp(0.0, 1.0) * v.seconds))));
        ui.text(clock(v.seconds), words());
        let (icon, tip) = if v.muted { (Icon::SoundOff, "Unmute") } else { (Icon::Sound, "Mute") };
        button(ui, icon, tip, "TOGGLE_MUTE_UNMUTE")
    });
}
fn paint(d: &Doc, s: &Show, p: &mut Painter, r: Rect) {
    p.scene.push_clip(r);
    s.draw(d, p.scene, r.x, r.y);
    let (hints, there) = s.hints(d);
    for h in hints {
        let h = h.moved(r.x, r.y);
        p.fill(h, Ink::same(0x0d99ff40).fade(there));
        p.outline(h, 1.0, Ink::same(0x0d99ffff).fade(there))
    }
    p.scene.pop_clip()
}

/// How much of the height the bar takes.
const BAR: f32 = 48.0 + 24.0;
/// A button of the bar with a word.
fn word_button() -> Bx {
    bx().h(28.0).mid().gap(6.0).pad_xy(9.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER)
}
/// What can be done with it, at the bottom. `open` is the menu of the flows, `more` the buttons at the end.
#[allow(clippy::too_many_arguments)]
pub(super) fn bar<'a, M: Clone + 'static>(ui: &mut Ui<'a, M>, name: String, d: &'a Doc, s: &'a Show, at: Rect, open: bool, more: impl FnOnce(&mut Ui<'a, M>), msg: impl Fn(Msg) -> M + Copy + 'static) {
    let pill = sheet().h(48.0).mid().gap(8.0).pad_xy(8.0, 0.0).round(12.0);
    let words = |ui: &mut Ui<'a, M>| {
        ui.tile(24.0);
        ui.row("name", bx().max_w(200.0), |ui| {
            ui.text(name, txt(13.0).medium());
        });
        ui.row("badge", bx().h(20.0).mid().gap(4.0).pad_xy(6.0, 0.0).round(4.0).bg(ACCENT_SOFT), |ui| {
            ui.icon(Icon::Play, 11.0, ACCENT_TEXT);
            ui.text(t("Previewing"), txt(11.0).medium().color(ACCENT_TEXT));
        });
        let flows = links::flows(d, s.page());
        if flows.len() > 1 {
            let now = flows.iter().find(|f| f.at == s.player.start()).map_or(t("Flows").into(), |f| f.name.clone());
            ui.stack("flow", bx().w(132.0).h(28.0), |ui| {
                ui.choice("v", &now, msg(Msg::Flows(!open)));
                if open {
                    let items = flows.iter().map(|f| Item::new(f.name.clone(), msg(Msg::Flow(f.at))).on(f.at == s.player.start())).collect();
                    ui.menu("menu", Float::Above(4.0), 180.0, items, msg(Msg::Flows(false)))
                }
            });
        }
        ui.text(t("View as"), txt(12.0).color(INK_MUTED));
        ui.row("as", bx().h(28.0).mid().gap(2.0).pad(2.0).round(6.0).bg(SEGMENT), |ui| {
            for who in Persona::ALL {
                let (on, can) = (who == s.persona(), who != Persona::Dark || s.has_dark());
                let one = bx().h(24.0).mid().pad_xy(6.0, 0.0).round(4.0);
                let one = if on { one.bg(SEGMENT_ON) } else if can { one.hover(HOVER) } else { one };
                let row = ui.row(who, one, |ui| {
                    ui.text(t(who.label()), txt(12.0).color(if on { INK } else if can { INK_MUTED } else { INK_OFF }));
                });
                if can {
                    row.on_click(msg(Msg::As(who)));
                } else {
                    row.tip(t("No collection of variables has a dark mode."), "");
                }
            }
        });
        ui.row("reset", word_button(), |ui| {
            ui.icon(Icon::Restart, 12.0, INK_LABEL);
            ui.text(t("Reset"), txt(12.0).medium());
        })
        .on_click(msg(Msg::Reset));
        more(ui)
    };
    ui.row("bar", bx().size(at.w, 48.0).center().float(Float::At(0.0, at.h - BAR)), |ui| {
        ui.row("pill", pill.enter(Enter::From(0.0, 14.0, 0.1)), words);
    });
}
