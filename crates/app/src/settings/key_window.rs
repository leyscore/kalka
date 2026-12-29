// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the key of a service is typed: a small sheet against what asks for it.
use super::bricks::{field, hint, icon_word};
use super::jobs::{self, Known};
use super::msg;
use crate::voice::{self, local::{self, Local}};
use crate::{Kalka, spot, t};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Ink, Press, Ui, bx, txt};
use std::fmt;
use std::sync::mpsc::Receiver;

/// A service with a key.
#[derive(PartialEq, Debug)]
pub struct Service {
    /// The key's name in the system's store and in `prefs.keys`: it never changes.
    pub id: &'static str,
    pub name: &'static str,
    /// Where the person gets one.
    pub page: &'static str,
}

/// What is typed, which no log must show.
#[derive(Clone, Default)]
pub struct Hidden(pub String);
impl fmt::Debug for Hidden {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("…")
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// Against what: the name of the line or of the tile, which draws it.
    Open(&'static Service, &'static str),
    Close,
    /// A press beside: what was typed stays.
    Beside,
    Type(Hidden),
    Save,
    Remove,
    /// Another of the services that can do what was asked.
    Turn(&'static Service),
    /// The person has what they needed: what they had asked for is done.
    GoOn,
}
fn on(m: Msg) -> crate::Msg {
    msg(super::Msg::Key(m))
}

/// The sheet that is open.
pub struct Window {
    service: &'static Service,
    at: &'static str,
    typed: Hidden,
    problem: Option<String>,
    /// The system's store is at work; it says how that went, and whether there is a key now.
    busy: Option<Receiver<Result<bool, String>>>,
    asked: Option<Asked>,
}
/// What the person pressed that wants a key. It is done once there is one.
struct Asked {
    title: &'static str,
    can: Vec<&'static Known>,
    /// This computer can do it too: it is about the voice.
    voice: bool,
    then: crate::Msg,
}

/// Asks for a key where the person is, for one of the services that can do what they pressed; `then` does it.
pub(crate) fn ask_for(k: &mut Kalka, title: &'static str, can: &[&str], voice: bool, then: crate::Msg) {
    let can: Vec<_> = can.iter().filter_map(|id| jobs::of(id)).collect();
    let Some(first) = can.first() else { return };
    k.pop = None;
    k.settings.key = Some(Window { service: &first.service, at: "", typed: Hidden::default(), problem: None, busy: None, asked: Some(Asked { title, can, voice, then }) })
}

pub fn update(k: &mut Kalka, m: Msg) {
    if let Msg::Open(service, at) = m {
        // A press on its ground is one on what holds it too.
        if k.settings.key.as_ref().is_some_and(|w| w.service == service && w.at == at) {
            return;
        }
        k.settings.key = Some(Window { service, at, typed: Hidden::default(), problem: None, busy: None, asked: None });
        return;
    }
    let Some(w) = &mut k.settings.key else { return };
    match m {
        Msg::Open(..) => {}
        Msg::Beside if !w.typed.0.is_empty() => {}
        // What the store was asked goes on, and its answer is still read.
        Msg::Close | Msg::Beside if w.busy.is_some() => {}
        Msg::Close | Msg::Beside => k.settings.key = None,
        Msg::Turn(s) if w.busy.is_none() => (w.service, w.problem) = (s, None),
        Msg::Turn(_) => {}
        Msg::GoOn => {}
        Msg::Type(s) => (w.typed, w.problem) = (s, None),
        Msg::Save => {
            let key = w.typed.0.trim().to_string();
            if key.chars().any(|c| c.is_control() || c.is_whitespace()) {
                w.problem = Some(t("A key has no space and no line break.").into())
            } else if !key.is_empty() {
                ask(k, Some(key))
            }
        }
        Msg::Remove => ask(k, None),
    }
}
/// Asks the store, on a thread: it may ask the person to unlock it.
fn ask(k: &mut Kalka, key: Option<String>) {
    let Some(id) = k.settings.key.as_ref().filter(|w| w.busy.is_none()).map(|w| w.service.id) else { return };
    let secrets = k.secrets.clone();
    let told = k.apart(move || secrets.write(id, key.as_deref()).map(|()| key.is_some()).map_err(|e| e.to_string()));
    if let Some(w) = &mut k.settings.key {
        (w.busy, w.problem) = (Some(told), None)
    }
}
/// Reads what the store said.
pub fn woken(k: &mut Kalka) -> Option<crate::Msg> {
    let w = k.settings.key.as_mut()?;
    let answer = w.busy.as_ref().and_then(|b| b.try_recv().ok())?;
    w.busy = None;
    match answer {
        Ok(there) => {
            let id = w.service.id;
            let asked = k.settings.key.take().and_then(|w| w.asked).filter(|_| there);
            k.own.prefs.set(|p| {
                p.keys.retain(|n| n != id);
                if there {
                    p.keys.push(id.into())
                }
                // They had said that no sound goes out, and gave a key for it to.
                if asked.as_ref().is_some_and(|a| a.voice) && p.dictation == "computer" {
                    p.dictation.clear()
                }
            });
            asked.map(|a| a.then)
        }
        Err(e) => {
            w.problem = Some(crate::words::why(&e));
            None
        }
    }
}

/// Closes the sheet, and gives back what was asked for.
pub fn go_on(k: &mut Kalka) -> Option<crate::Msg> {
    Some(k.settings.key.take()?.asked?.then)
}

/// Called by what the sheet is against, while it is being filled.
pub fn under<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, at: &str, side: Float) {
    let Some(w) = k.settings.key.as_ref().filter(|w| w.at == at) else { return };
    let there = k.has_key(w.service.id);
    ui.popover("key", side, bx().w(320.0).pad(14.0).gap(10.0), on(Msg::Beside), |ui| {
        ui.row("head", bx().fill_w().h(20.0).mid(), |ui| {
            ui.text(w.service.name, txt(14.0).medium().fill());
            icon_word(ui, Icon::External, "Get a key", INK_MUTED, msg(super::Msg::Web(w.service.page)));
        });
        typed(ui, w, if there { "There is a key already. What you type here replaces it." } else { "Paste your key" });
        match &w.problem {
            Some(p) => wrong(ui, p),
            None => _ = ui.text(t("Kept by your computer, with its own passwords. Only this service receives it."), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill()),
        }
        ui.row("buttons", bx().fill_w().h(28.0).mid().gap(8.0), |ui| {
            if there {
                icon_word(ui, Icon::Trash, "Remove", DANGER, on(Msg::Remove))
            }
            ui.push();
            ui.text_button("no", t("Cancel"), false, on(Msg::Close));
            ui.text_button("save", t(if w.busy.is_some() { "Saving…" } else { "Save" }), true, on(Msg::Save));
        });
    })
    .on_key(kalka_ui::Key::Esc, kalka_ui::Mods::NONE, on(Msg::Close));
}

fn typed(ui: &mut Ui<'_, crate::Msg>, w: &Window, words: &'static str) {
    // One for each service: the hand is in it again when another is chosen.
    field(ui, w.service.id, &w.typed.0, hint(t(words)).secret().auto(), 0.0, |s| super::Msg::Key(Msg::Type(Hidden(s))), true).on_key(kalka_ui::Key::Enter, kalka_ui::Mods::NONE, on(Msg::Save));
}
fn wrong(ui: &mut Ui<'_, crate::Msg>, why: &str) {
    ui.text(why, txt(13.0).color(DANGER).line(18.0).wrap().fill());
}

/// The sheet of something that was pressed: against what is selected, or in the middle for the voice, which is
/// asked for from many places.
pub fn asked<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some((w, a)) = k.settings.key.as_ref().and_then(|w| Some((w, w.asked.as_ref()?))) else { return };
    let held = !w.typed.0.is_empty();
    if a.voice {
        ui.dialog_held("key", HEARS, on(Msg::Close), held, |ui| {
            ui.dialog_head(t(a.title), "", on(Msg::Close));
            ui.col("in", bx().fill_w().gap(10.0).pads(20.0, 0.0, 20.0, 20.0), |ui| {
                this_computer(k, ui, HEARS - 40.0);
                choice(k, ui, w, a, HEARS - 40.0)
            });
        });
    } else {
        spot::view(k, ui, t(a.title), (WIDE, 190.0), on(Msg::Close), (!held).then(|| on(Msg::Close)), |ui| choice(k, ui, w, a, WIDE - 24.0))
    }
}
const WIDE: f32 = 440.0;
/// The one about the voice, where the longest words of a language hold beside the download.
const HEARS: f32 = 480.0;

fn choice(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, w: &Window, a: &Asked, wide: f32) {
    let empty = w.typed.0.trim().is_empty();
    // This computer hears by now: no key is needed any more.
    if a.voice && empty && w.busy.is_none() && local::state(k) == Local::Ready {
        return ui.foot(wide, vec![Press::new(t("Dictate"), on(Msg::GoOn)).strong()]);
    }
    ui.row("who", bx().fill_w().gap(6.0), |ui| {
        for s in &a.can {
            // Four are as wide as their names, to hold on one line; one alone only says whose key it is.
            let b = if matches!(a.can.len(), 2 | 3) { bx().fill_w() } else { bx().pad_xy(12.0, 0.0) };
            let b = b.h(38.0).center().gap(7.0).round(9.0).bg(FIELD).border(if a.can.len() > 1 && w.service == &s.service { ACCENT } else { Ink::CLEAR }).border_w(2.0);
            ui.row(s.service.id, if a.can.len() > 1 { b.hover(FIELD_HOVER) } else { b }, |ui| {
                jobs::face(ui, s, 16.0);
                ui.text(s.service.name, txt(13.0).medium());
            })
            .on_click(on(Msg::Turn(&s.service)));
        }
    });
    typed(ui, w, "Paste your key");
    match &w.problem {
        Some(p) => wrong(ui, p),
        None => _ = ui.text(t("You pay this service for what you use. Your computer keeps the key with its own passwords."), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill()),
    }
    let go = Press::new(t(if w.busy.is_some() { "Saving…" } else { "Save" }), on(Msg::Save)).strong().off(empty.then(|| t("Paste your key")));
    ui.foot(wide, vec![Press::new(t("Get a key"), msg(super::Msg::Web(w.service.page))).aside(), go]);
}

/// The model that hears without a key, as something to press. It goes on coming while the person does other things.
pub(crate) fn this_computer(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, wide: f32) {
    let is = local::state(k);
    if is == Local::Never {
        return;
    }
    let there = is == Local::Ready;
    let b = bx().fill_w().h(60.0).mid().gap(12.0).round(13.0).pads(12.0, 0.0, 14.0, 0.0).clip().bg(FIELD).border(if there { ACCENT } else { Ink::CLEAR }).border_w(2.0);
    let r = ui.row("here", if there { b } else { b.hover(FIELD_HOVER) }, |ui| {
        if let Local::Coming(part) = is {
            // What came of it, behind the words.
            let w = ui.ease("part", wide * part, 0.24);
            ui.rect("came", bx().size(w, 60.0).float(Float::At(0.0, 0.0)).bg(ACCENT_SOFT));
        }
        ui.icon(Icon::Mic, 22.0, INK);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(t("This computer only"), txt(15.0).medium().line(20.0).fill());
            ui.text(t("No sound goes out."), txt(13.0).color(INK_MUTED).line(18.0).fill());
        });
        match is {
            Local::Ready => _ = ui.icon(Icon::Tick, 18.0, ACCENT_TEXT),
            Local::Coming(part) => {
                ui.text(&format!("{} %", (part * 100.0) as u32), txt(14.0).medium().color(ACCENT_TEXT));
                ui.icon(Icon::Close, 16.0, INK_MUTED);
            }
            // Why it did not come is said in a notice.
            Local::Never | Local::Absent | Local::Failed(_) => {
                ui.text(voice::weight(k, local::language(k)), txt(14.0).medium().color(ACCENT_TEXT));
                ui.icon(Icon::Download, 16.0, ACCENT_TEXT);
            }
        }
    });
    match is {
        Local::Ready => {}
        Local::Coming(_) => _ = r.tip(t("Stop the download"), "").on_click(crate::Msg::Voice(voice::Msg::Stop)),
        _ => _ = r.on_click(crate::Msg::Voice(voice::Msg::Fetch)),
    }
}
