// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Prototype tab: what the picked layer does, or, with nothing picked, the page's flows and what it
//! is shown on.
use super::edits::{self, At, Change, Num, OfMotion, Pick, msg};
use super::{Msg, words_of};
use crate::design::bits::{self, Cards};
use crate::design::states;
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id};
use kalka_proto::keys::Turns;
use kalka_proto::line::Row;
use kalka_proto::pieces::{self, By};
use kalka_proto::ready::{Part, Ready};
use kalka_proto::ease::Kind;
use kalka_proto::frame::{self, Overflow, Place, Stays};
use kalka_proto::links::{flow_at, flows, names, screens, targets};
use kalka_proto::keys::Pace;
use kalka_proto::motion::{self, Hover, Preset, Press};
use kalka_proto::formula::{self, Bad};
use kalka_proto::{Action, Do, Move, On, Play, Reaction, Run, Transition, Way, device, model};
use kalka_style::value::show;
use kalka_style::video::Painted;
use kalka_ui::theme::*;
use kalka_ui::{Act, Align, Cursor, Edit, Enter, Float, Icon, Item, Look, Rect, Ui, bx, title, txt};
use serde_json::Value;
use std::hash::Hash;

type U<'a> = Ui<'a, crate::Msg>;
/// What an action asks of a video, and how that reads.
const MEDIA: [(&str, &str); 9] = [
    ("PLAY", "Play"),
    ("PAUSE", "Pause"),
    ("TOGGLE_PLAY_PAUSE", "Play or pause"),
    ("MUTE", "Mute"),
    ("UNMUTE", "Unmute"),
    ("TOGGLE_MUTE_UNMUTE", "Mute or unmute"),
    ("SKIP_FORWARD", "Jump forward"),
    ("SKIP_BACKWARD", "Jump backward"),
    ("SKIP_TO", "Jump to a time"),
];
const CLOSE: crate::Msg = crate::Msg::Pop(None);

pub fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    ui.col("prototype", bx().fill().scroll(), |ui| {
        let e = &k.now().edit;
        if super::scenes_view::chosen(k, ui) || super::sounds_view::chosen(k, ui) {
            return;
        }
        if e.picked().is_empty() {
            return ui.about("page", |ui| page(k, ui));
        }
        let Some(id) = e.one() else {
            return ui.about("some", |ui| animation(k, ui, e.picked()));
        };
        ui.about(id, |ui| layer(k, ui, id))
    });
}

// ---- what it is made of

pub(super) fn section<'a>(ui: &mut U<'a>, name: &'static str, buttons: impl FnOnce(&mut U<'a>), body: impl FnOnce(&mut U<'a>)) {
    ui.col(name, bx().fill_w().gap(6.0).pads(14.0, 0.0, 14.0, 14.0).settles(), |ui| {
        // 4 over 36, less the gap that follows.
        ui.stack("head", bx().fill_w().h(34.0), |ui| {
            ui.row("words", bx().fill().mid().pads(0.0, 10.0, 0.0, 0.0), |ui| {
                ui.text(t(name), title());
            });
            // 5 over the edge: a button is 24 around a drawing of 14, which ends on the line of the fields.
            ui.row("buttons", bx().fill().mid().justify(Align::End).gap(2.0).pads(0.0, 10.0, 0.0, 0.0).float(Float::At(5.0, 0.0)), buttons);
        });
        body(ui)
    });
}
fn note(ui: &mut U, words: &'static str) {
    ui.text(t(words), txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
}
fn line<'a>(ui: &mut U<'a>, key: impl Hash, body: impl FnOnce(&mut U<'a>)) {
    ui.row(key, bx().fill_w().mid().gap(6.0), body);
}
fn small(ui: &mut U, icon: Icon, tip: &'static str, c: Change) {
    ui.small_button(tip, icon, false, msg(c)).tip(t(tip), "");
}
/// A name before a control.
pub(super) fn beside<'a>(ui: &mut U<'a>, words: &'static str, body: impl FnOnce(&mut U<'a>)) {
    ui.row(words, bx().fill_w().h(28.0).mid().gap(8.0), |ui| {
        ui.row("name", bx().w(84.0), |ui| {
            ui.text(t(words), txt(13.0).color(INK_MUTED));
        });
        body(ui)
    });
}
/// A line that does something to the whole page.
fn deed(ui: &mut U, icon: Icon, words: &'static str, tip: &'static str, can: bool, m: crate::Msg) {
    let on = ui.row(words, bx().fill_w().h(32.0).mid().gap(9.0).pad_xy(6.0, 0.0).round(6.0).hover(if can { FIELD } else { Ink::CLEAR }), |ui| {
        ui.icon(icon, 14.0, if can { INK_MUTED } else { INK_OFF });
        ui.text(t(words), txt(13.0).color(if can { INK } else { INK_OFF }).fill());
    });
    let on = if tip.is_empty() { on } else { on.tip(t(tip), "") };
    if can {
        on.on_click(m);
    }
}
/// A quiet button with an icon and a word.
fn button(ui: &mut U, icon: Icon, words: &'static str, strong: bool, wide: bool, can: bool, m: crate::Msg) {
    let b = bx().h(26.0).center().gap(6.0).pad_xy(9.0, 0.0).round(6.0).bg(if strong { FIELD } else { Ink::CLEAR }).hover(if can { FIELD_HOVER } else { FIELD });
    let on = ui.row(words, if wide { b.fill_w() } else { b }, |ui| {
        ui.icon(icon, 12.0, if can { INK_MUTED } else { INK_OFF });
        ui.text(t(words), txt(12.0).medium().color(if can { INK_LABEL } else { INK_OFF }));
    });
    if can {
        on.on_click(m);
    }
}
/// A field that opens a menu.
fn choice(ui: &mut U, k: &Kalka, pick: Pick, shown: &str, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    let open = k.pop == Some(Pop::Proto(pick));
    ui.stack(("choice", pick), bx().fill_w().h(28.0), |ui| {
        ui.choice("v", shown, crate::Msg::Pop((!open).then_some(Pop::Proto(pick))));
        if open {
            let mut all = items();
            if all.is_empty() {
                all.push(Item::new(t("Nothing to choose here"), CLOSE).off(true))
            }
            ui.menu("menu", Float::Under(4.0), 180.0, all, CLOSE)
        }
    });
}
fn one_of<T: Copy + PartialEq>(all: &[T], now: Option<T>, name: impl Fn(T) -> &'static str, c: impl Fn(T) -> Change) -> Vec<Item<crate::Msg>> {
    all.iter().map(|v| Item::new(t(name(*v)), msg(c(*v))).on(now == Some(*v))).collect()
}
fn number(ui: &mut U, k: &Kalka, id: Id, n: Num, look: Look) {
    let now = edits::read(k, id, n).map(|v| show(v, 2)).unwrap_or_default();
    ui.value(n, &now, look, move |e| crate::Msg::Proto(Msg::Number(n, e)));
}
const fn unit(unit: &'static str) -> Look {
    Look { unit, label: "", icon: None, prose: false, auto: false, hint: "", ink: None, tag: None, room: 0.0 }
}
const fn letter(label: &'static str) -> Look {
    Look { unit: "", label, icon: None, prose: false, auto: false, hint: "", ink: None, tag: None, room: 0.0 }
}
/// A line of words, kept once they are done.
fn words(ui: &mut U, key: impl Hash, now: &str, hint: &'static str, c: impl Fn(String) -> Change + Clone + 'static) {
    let was = now.to_string();
    ui.value(key, now, Look { prose: true, hint: t(hint), ..Look::default() }, move |e| match e {
        Edit::Done(s) if s != was => msg(c(s)),
        _ => crate::Msg::Proto(Msg::Typing),
    });
}
fn check(ui: &mut U, name: &'static str, on: bool, c: Change) {
    ui.check(name, t(name), on, msg(c));
}

// ---- the page

fn page<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let e = &k.now().edit;
    let (d, at) = (&e.doc, e.page);
    let count = screens(d, at).len();
    section(ui, "Flows", |_| {}, |ui| {
        let all = flows(d, at);
        if all.is_empty() {
            note(ui, "Select a frame and add a starting point to create a flow.")
        }
        for f in all {
            ui.row(("flow", f.at), bx().fill_w().enter(Enter::From(0.0, -6.0, 0.0)).settles().h(28.0).mid().gap(8.0).pads(8.0, 0.0, 2.0, 0.0).round(6.0).hover(FIELD), |ui| {
                ui.icon(Icon::Flowchart, 14.0, INK_MUTED);
                ui.text(if f.name.is_empty() { d.layer_name(f.at) } else { f.name.clone() }, txt(13.0).fill());
                ui.small_button("play", Icon::Play, false, crate::Msg::Proto(Msg::Present(super::present::Msg::Open(Some(f.at))))).tip(t("Preview"), "");
            })
            .on_click(crate::Msg::Proto(Msg::Show(f.at)));
        }
    });
    section(ui, "Prototype settings", |_| {}, |ui| {
        let now = device::read(d, at);
        beside(ui, "Device", |ui| {
            choice(ui, k, Pick::Device, &now.as_ref().map_or(t("None").into(), |x| x.label()), || {
                let none = Item::new(t("None"), msg(Change::Device(None))).on(now.is_none());
                let of = |(i, p): (usize, &device::Preset)| Item::new(p.label, msg(Change::Device(Some(i)))).keys(format!("{} × {}", p.w, p.h)).on(now.as_ref().is_some_and(|x| x.word == p.word));
                [none, Item::LINE].into_iter().chain(device::PRESETS.iter().enumerate().map(of)).collect()
            });
            if let Some(x) = &now {
                ui.small_button("turn", Icon::Rotate, x.turned, msg(Change::Turn)).tip(t("Turn the device"), "");
            }
        });
        let c = device::backdrop(d, at);
        beside(ui, "Around it", |ui| {
            ui.row("backdrop", bx().fill_w().h(28.0).mid().round(6.0).bg(FIELD).clip(), |ui| {
                ui.row("around", bx().size(28.0, 28.0).center(), |ui| {
                    ui.rect("color", bx().size(16.0, 16.0).round(4.0).bg(Ink::same(c.bits())).border(EDGE));
                });
                words(ui, "hex", &c.digits(), "", Change::Backdrop)
            })
            .tip(t("Color around the prototype"), "");
        })
    });
    ui.hline();
    ui.col("screens", bx().fill_w().pads(8.0, 8.0, 8.0, 8.0), |ui| {
        deed(ui, Icon::Link, "Link screens", "Buttons and links whose words name another screen lead there. Logos lead home.", count > 1, crate::Msg::Proto(Msg::LinkScreens));
        deed(ui, Icon::Flowchart, "Flow map", "", count > 0, crate::Msg::Pop(Some(Pop::Proto(Pick::Map))));
        deed(ui, Icon::Download, "Export as HTML", "", count > 0 && !k.is_making_alone(), crate::people::prototype_file());
    });
}

// ---- a layer

fn layer<'a>(k: &'a Kalka, ui: &mut U<'a>, id: Id) {
    let d = &k.now().edit.doc;
    let (board, text) = (d.is_artboard(id), d.is_text_layer(id));
    let frame = !text && kalka_edit::is_frame(d, id);
    if board && frame {
        start(ui, d, id)
    }
    interactions(k, ui, id);
    animation(k, ui, &[id]);
    section(ui, "Hover and press", |_| {}, |ui| {
        let (h, p) = (motion::hover(d, id), motion::press(d, id));
        beside(ui, "On hover", |ui| choice(ui, k, Pick::Hover, t(h.label()), || one_of(Hover::ALL, Some(h), Hover::label, Change::Hover)));
        beside(ui, "On press", |ui| choice(ui, k, Pick::Press, t(p.label()), || one_of(Press::ALL, Some(p), Press::label, Change::Press)));
    });
    if frame || !board {
        section(ui, "Scroll behavior", |_| {}, |ui| {
            if frame {
                let now = frame::overflow(d, id);
                choice(ui, k, Pick::Overflow, t(now.label()), || one_of(Overflow::ALL, Some(now), Overflow::label, Change::Overflow))
            }
            if !board {
                let now = frame::stays(d, id);
                choice(ui, k, Pick::Stays, t(now.label()), || one_of(Stays::ALL, Some(now), Stays::label, Change::Stays))
            }
        })
    }
    if board && frame {
        section(ui, "Overlay", |_| {}, |ui| {
            let now = frame::place(d, id);
            choice(ui, k, Pick::Place, t(now.label()), || one_of(Place::ALL, Some(now), Place::label, Change::Place));
            check(ui, "Close when clicking outside", frame::closes_outside(d, id), Change::Outside);
            check(ui, "Add background behind overlay", frame::veil(d, id).is_some(), Change::Veil)
        })
    }
}

fn start(ui: &mut U, d: &Doc, id: Id) {
    let flow = flow_at(d, id);
    let has = flow.is_some();
    section(ui, "Flow starting point", |ui| small(ui, if has { Icon::Minus } else { Icon::Plus }, if has { "Remove starting point" } else { "Add starting point" }, Change::Flow(!has)), |ui| {
        if let Some(f) = &flow {
            words(ui, "name", &f.name, "Name", Change::FlowName);
            words(ui, "about", &f.about, "Description", Change::FlowAbout)
        }
    })
}

fn interactions<'a>(k: &'a Kalka, ui: &mut U<'a>, id: Id) {
    let d = &k.now().edit.doc;
    let all = model::read(d, id);
    let states = &k.design.states;
    section(ui, "Interactions", |ui| small(ui, Icon::Plus, "Add interaction", Change::AddReaction), |ui| {
        let open = k.open_card(id);
        for (i, r) in all.iter().enumerate() {
            let on = r.trigger.on;
            let head = Head { icon: icon_of(on), name: on.map_or(t("Unknown"), |o| t(o.label())).into(), says: says(d, r), turn: crate::Msg::Proto(Msg::Card(i)), remove: msg(Change::RemoveReaction(i)) };
            let choose = |ui: &mut U<'a>| grouped(ui, k, Pick::On(i), on.map_or(t("Unknown"), |o| t(o.label())), || STARTS.map(|c| c.iter().flat_map(|(name, all)| of_group(name, all.iter().map(|o| Item::new(t(o.label()), msg(Change::On(i, *o))).icon(icon_of(Some(*o))).on(on == Some(*o))))).collect()));
            card(ui, ("interaction", i), open == Some(i), head, Some(choose), |ui| interaction(k, ui, id, i, r))
        }
        // What the CSS of the layer has it do while it is used: the same, written elsewhere.
        for x in states.uses() {
            let open = states.is_open(x);
            let icon = match x.on.first().map_or("", |o| &*o.name) {
                "hover" => Icon::Hover,
                "active" => Icon::Touch,
                _ => Icon::Keyboard,
            };
            let turn = |key: &str| crate::Msg::Proto(Msg::Use(key.to_string()));
            let head = Head { icon, name: states::name_of(d, id, x), says: states::changes(x), turn: turn(&x.key), remove: states::m(states::Msg::Remove(x.key.clone())) };
            card(ui, ("use", &x.key), open, head, None::<fn(&mut U<'a>)>, |ui| {
                if let Some(s) = k.design.picked() {
                    states::body(ui, Cards::new(k, s), id, x)
                }
                turning(k, ui, id)
            })
        }
    })
}
/// What a card says of an interaction before it is opened.
struct Head {
    icon: Icon,
    name: String,
    says: String,
    turn: crate::Msg,
    remove: crate::Msg,
}
/// An interaction: one line, and all it does once it is opened. `choose` stands for its name then.
fn card<'a>(ui: &mut U<'a>, key: impl Hash, open: bool, h: Head, choose: Option<impl FnOnce(&mut U<'a>)>, body: impl FnOnce(&mut U<'a>)) {
    ui.col(key, bx().fill_w().round(8.0).bg(HOVER).enter(Enter::From(0.0, -8.0, 0.0)).settles(), |ui| {
        let line = bx().fill_w().h(36.0).mid().gap(8.0).pads(10.0, 0.0, 6.0, 0.0).round(8.0);
        let line = ui.row("head", if open { line } else { line.hover(FIELD) }, |ui| {
            if !open {
                ui.icon(h.icon, 15.0, INK_MUTED);
                ui.text(h.name, txt(13.0).medium());
                ui.text(h.says, txt(13.0).color(INK_MUTED).fill());
                return;
            }
            // What is beside a menu closes the card, not the menu.
            let shut = if choose.is_some() { bx() } else { bx().fill_w() };
            let name = h.name;
            ui.row("shut", shut.h(28.0).mid().gap(8.0), |ui| {
                ui.icon(h.icon, 15.0, INK_MUTED);
                if choose.is_none() {
                    ui.text(name, txt(13.0).medium());
                }
            })
            .on_click(h.turn.clone());
            if let Some(f) = choose {
                f(ui)
            }
            ui.small_button("remove", Icon::Minus, false, h.remove).tip(t("Remove interaction"), "");
        });
        if !open {
            line.on_click(h.turn);
        }
        if open {
            ui.col("body", bx().fill_w().gap(6.0).pads(10.0, 0.0, 10.0, 8.0).enter(Enter::From(0.0, -8.0, 0.0)), body);
        }
    });
}
/// What starts an interaction and what it does, as their menus have them: two columns of groups.
const STARTS: [&[(&str, &[On])]; 2] = [
    &[("Mouse and touch", &[On::Click, On::Double, On::Hover, On::Press, On::Long, On::Drag, On::Swipe, On::Follow, On::Enter, On::Leave, On::Down, On::Up])],
    &[("Page", &[On::Opens, On::InView, On::OutView, On::Scroll, On::Delay]), ("Other", &[On::Key, On::Changed, On::MediaHit, On::MediaEnd])],
];
const DOES: [&[(&str, &[Do])]; 2] = [
    &[("Layers", &[Do::Animate, Do::Style, Do::ChangeTo, Do::Follow, Do::Media]), ("Logic", &[Do::Wait, Do::SetVariable, Do::SetMode, Do::If])],
    &[("Go to", &[Do::Navigate, Do::Back, Do::ScrollTo, Do::Url]), ("Overlay", &[Do::Overlay, Do::Swap, Do::Close])],
];
fn of_group(name: &'static str, all: impl Iterator<Item = Item<crate::Msg>>) -> impl Iterator<Item = Item<crate::Msg>> {
    [Item::title(t(name))].into_iter().chain(all)
}
/// A choice whose menu has two columns.
fn grouped(ui: &mut U, k: &Kalka, pick: Pick, shown: &str, columns: impl FnOnce() -> [Vec<Item<crate::Msg>>; 2]) {
    let open = k.pop == Some(Pop::Proto(pick));
    ui.stack(("choice", pick), bx().fill_w().h(28.0), |ui| {
        ui.choice("v", shown, crate::Msg::Pop((!open).then_some(Pop::Proto(pick))));
        if open {
            ui.popover("menu", Float::UnderRight(4.0), bx().pad(5.0), CLOSE, |ui| {
                ui.row("columns", bx().gap(6.0), |ui| {
                    for (i, all) in columns().into_iter().enumerate() {
                        ui.col(i, bx().w(176.0), |ui| ui.menu_lines(all));
                    }
                });
            });
        }
    });
}
fn does(kind: Do) -> Icon {
    match kind {
        Do::Animate => Icon::Diamonds,
        Do::Style => Icon::PaintBrush,
        Do::ChangeTo => Icon::Component,
        Do::Follow => Icon::Follow,
        Do::Media => Icon::Video,
        Do::Wait => Icon::Clock,
        Do::SetVariable => Icon::Variable,
        Do::SetMode => Icon::Swatch,
        Do::If => Icon::Branch,
        Do::Navigate => Icon::ArrowRight,
        Do::Back => Icon::ArrowLeft,
        Do::ScrollTo => Icon::ArrowDown,
        Do::Url => Icon::LinkOut,
        Do::Overlay => Icon::Stack,
        Do::Swap => Icon::Replace,
        Do::Close => Icon::Close,
    }
}
fn icon_of(on: Option<On>) -> Icon {
    match on {
        Some(On::Click | On::Double) => Icon::Mouse,
        Some(On::Long) => Icon::TimeUp,
        Some(On::Swipe) => Icon::Swipe,
        Some(On::Follow) => Icon::Follow,
        Some(On::Opens) => Icon::Phone,
        Some(On::InView) => Icon::Eye,
        Some(On::OutView) => Icon::EyeOff,
        Some(On::Scroll) => Icon::Scroll,
        Some(On::Changed) => Icon::Variable,
        Some(On::Drag) => Icon::Grab,
        Some(On::Hover) => Icon::Hover,
        Some(On::Press | On::Down | On::Up) => Icon::Touch,
        Some(On::Key) => Icon::Keyboard,
        Some(On::Enter | On::Leave) => Icon::Cursor,
        Some(On::Delay) => Icon::Clock,
        Some(On::MediaHit | On::MediaEnd) => Icon::Video,
        None => Icon::Click,
    }
}
/// Its actions in a few words: `Navigate to Login, Back`.
fn says(d: &Doc, r: &Reaction) -> String {
    let one = |a: &Action| {
        let what = a.kind.map_or(t("Unknown"), |k| t(k.label()));
        match d.by_kalka_id(&a.to).filter(|_| a.kind.is_some_and(|k| k.goes() || k.is_about_one())) {
            Some(to) => format!("{what} {}", d.layer_name(to)),
            // What it went to was deleted.
            None if !a.to.is_empty() && a.kind.is_some_and(|k| k.goes() || k.is_about_one()) => format!("{what}, {}", t("leads nowhere")),
            None if a.is(Do::Style) && !a.look.is_empty() => states::properties_of(&a.look),
            None => what.to_string(),
        }
    };
    r.actions.iter().map(one).collect::<Vec<_>>().join(", ")
}
/// How the layer goes to the look it has while it is used, and back.
fn turning(k: &Kalka, ui: &mut U, id: Id) {
    let now = kalka_proto::css::turning(&k.now().edit.doc, id);
    line(ui, "turning", |ui| {
        choice(ui, k, Pick::Turning, now.map_or(t("Instant"), |x| t(x.kind().label())), || {
            let mut all = vec![Pace::Out, Pace::Both, Pace::In, Pace::Even];
            all.extend(now.map(|x| x.kind()).filter(|p| !all.contains(p)));
            let one = |p: &Pace| Item::new(t(p.label()), msg(Change::Turning(Some(*p)))).on(now.is_some_and(|x| x.kind() == *p));
            [Item::new(t("Instant"), msg(Change::Turning(None))).on(now.is_none())].into_iter().chain(all.iter().map(one)).collect()
        });
        if now.is_some() {
            ui.row("time", bx().w(84.0), |ui| number(ui, k, id, Num::Turning, unit("ms")));
        }
    })
}
fn interaction(k: &Kalka, ui: &mut U, id: Id, i: usize, r: &Reaction) {
    let on = r.trigger.on;
    match on {
        Some(On::Delay | On::Enter | On::Leave | On::Down | On::Up) => beside(ui, "Delay", |ui| number(ui, k, id, Num::Delay(i), unit("ms"))),
        Some(On::Long) => beside(ui, "Hold", |ui| number(ui, k, id, Num::Delay(i), unit("ms"))),
        Some(On::Swipe) => choice(ui, k, Pick::Swipe(i), t(r.trigger.way.label()), || one_of(Way::ALL, Some(r.trigger.way), Way::label, |w| Change::Swipe(i, w))),
        Some(On::Changed) => {
            let all = &k.proto.vars;
            choice(ui, k, Pick::Changed(i), all.get(&r.trigger.variable).map_or(t("None"), |v| &v.name), || {
                all.all().map(|(c, v)| Item::new(v.name.clone(), msg(Change::Changed(i, v.id.clone()))).keys(c.name.clone()).on(v.id == r.trigger.variable)).collect()
            })
        }
        Some(On::MediaHit) => beside(ui, "At", |ui| number(ui, k, id, Num::MediaHit(i), unit("s"))),
        Some(On::Key) => {
            let waits = k.proto.keying == Some(i);
            let keys = &r.trigger.keys;
            ui.row("keys", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER).border(if waits { ACCENT } else { Ink::CLEAR }), |ui| {
                let empty = waits || keys.is_empty();
                ui.text(if empty { t("Press a key").to_string() } else { words_of(keys) }, txt(13.0).color(if empty { INK_FAINT } else { INK }));
            })
            .on_click(crate::Msg::Proto(Msg::Keying(i)));
        }
        _ => {}
    }
    actions(k, ui, id, &r.actions, At::reaction(i), r.actions.len() > 1);
    button(ui, Icon::Plus, "Add action", false, false, true, msg(Change::Add(At::reaction(i))))
}
fn actions(k: &Kalka, ui: &mut U, id: Id, all: &[Action], at: At, can_remove: bool) {
    for (i, a) in all.iter().enumerate() {
        ui.col(("action", i), bx().fill_w().gap(6.0).enter(Enter::From(0.0, -8.0, 0.0)), |ui| action(k, ui, id, a, at.then(i), can_remove));
    }
}
fn action(k: &Kalka, ui: &mut U, id: Id, a: &Action, at: At, can_remove: bool) {
    line(ui, "do", |ui| {
        let one = |x: &Do| Item::new(t(x.label()), msg(Change::Do(at, *x))).icon(does(*x)).on(a.is(*x));
        grouped(ui, k, Pick::Do(at), a.kind.map_or(t("Unknown"), |x| t(x.label())), || DOES.map(|c| c.iter().flat_map(|(name, all)| of_group(name, all.iter().map(one))).collect()));
        if can_remove {
            small(ui, Icon::Minus, "Remove action", Change::Remove(at))
        }
    });
    match a.kind {
        Some(Do::Url) => {
            words(ui, "url", &a.url, "https://", move |s| Change::Url(at, s));
            check(ui, "Open in new tab", a.new_tab, Change::NewTab(at))
        }
        Some(Do::If) => branches(k, ui, id, a, at),
        Some(kind) if kind.goes() => goes(k, ui, id, a, kind, at),
        Some(Do::SetVariable) => {
            let all = &k.proto.vars;
            choice(ui, k, Pick::Variable(at), all.get(&a.to).map_or(t("None"), |v| &v.name), || {
                all.all().map(|(c, v)| Item::new(v.name.clone(), msg(Change::Variable(at, v.id.clone()))).keys(c.name.clone()).on(v.id == a.to)).collect()
            });
            formula(ui, k, id, at, a.value.as_ref(), "Value, such as count + 1")
        }
        Some(Do::SetMode) => {
            let all = &k.proto.vars.collections;
            let now = all.iter().find(|c| c.id == a.to);
            choice(ui, k, Pick::Collection(at), now.map_or(t("None"), |c| &c.name), || {
                all.iter().filter(|c| c.modes.len() > 1).map(|c| Item::new(c.name.clone(), msg(Change::Collection(at, c.id.clone()))).on(c.id == a.to)).collect()
            });
            let modes = || now.into_iter().flat_map(|c| &c.modes);
            choice(ui, k, Pick::Mode(at), modes().find(|m| m.id == a.mode).map_or(t("None"), |m| &m.name), || {
                modes().map(|m| Item::new(m.name.clone(), msg(Change::Mode(at, m.id.clone()))).on(m.id == a.mode)).collect()
            })
        }
        Some(Do::Animate) => {
            line(ui, "about", |ui| {
                about(k, ui, id, a, at);
                let d = &k.now().edit.doc;
                let films = kalka_canvas::movie_of(d, d.by_kalka_id(&a.to).unwrap_or(id)).is_some();
                let how = |p: Play| if p == Play::Toggle { t("Back and forth") } else { t(p.label()) };
                choice(ui, k, Pick::Play(at), how(a.play), || Play::ALL.iter().filter(|p| **p != Play::Loop || films).map(|p| Item::new(how(*p), msg(Change::Play(at, *p))).on(a.play == *p)).collect());
                // Straight to its keys, which it may not have yet.
                let to = k.now().edit.doc.by_kalka_id(&a.to).unwrap_or(id);
                bits::ends(ui, 1, |ui| bits::small(ui, Icon::Diamonds, "Animate on a timeline", false, crate::Msg::Proto(Msg::Line(super::timeline::Msg::OpenOn(to)))));
            });
        }
        Some(Do::Follow) => line(ui, "about", |ui| {
            about(k, ui, id, a, at);
            ui.row("by", bx().w(84.0), |ui| number(ui, k, id, Num::By(at), unit("%")));
        }),
        Some(Do::Wait) => number(ui, k, id, Num::Wait(at), unit("ms")),
        Some(Do::Style) => {
            about(k, ui, id, a, at);
            look(k, ui, id, a, at);
            eases(k, ui, id, a, at);
            check(ui, "Undo it the next time", a.play == Play::Toggle, Change::Play(at, if a.play == Play::Toggle { Play::Forward } else { Play::Toggle }))
        }
        Some(Do::Media) => {
            about(k, ui, id, a, at);
            line(ui, "media", |ui| {
                choice(ui, k, Pick::Media(at), MEDIA.iter().find(|m| m.0 == a.media).map_or(t("Unknown"), |m| t(m.1)), || {
                    MEDIA.iter().map(|m| Item::new(t(m.1), msg(Change::Media(at, m.0))).on(m.0 == a.media)).collect()
                });
                if a.media.starts_with("SKIP_") {
                    ui.row("by", bx().w(84.0), |ui| number(ui, k, id, Num::Skip(at), unit("s")));
                }
            })
        }
        None => note(ui, "Made with a newer version. Kept as it is in the file."),
        _ => {}
    }
}
/// The layer an action is about: this one, or another of its screen.
fn about(k: &Kalka, ui: &mut U, id: Id, a: &Action, at: At) {
    let e = &k.now().edit;
    let d = &e.doc;
    let to = d.by_kalka_id(&a.to);
    choice(ui, k, Pick::Layer(at), &to.map_or(t("This layer").into(), |i| d.layer_name(i)), || {
        let all: Vec<Id> = if a.is(Do::Media) {
            screens(d, e.page).into_iter().flat_map(|s| d.walk(s)).filter(|i| *i != id && Painted::of(d, *i).is_some()).collect()
        } else {
            targets(d, e.page, id, Do::ScrollTo).into_iter().filter(|i| *i != id).collect()
        };
        let own = Item::new(t("This layer"), msg(Change::Layer(at, None))).on(to.is_none());
        [own].into_iter().chain(names(d, &all).into_iter().zip(&all).map(|(n, i)| Item::new(n, msg(Change::Layer(at, Some(*i)))).on(to == Some(*i)))).collect()
    })
}
/// What a change of style can set.
const LOOKS: [&str; 10] = ["background-color", "color", "border-color", "opacity", "transform", "box-shadow", "border-radius", "width", "height", "font-size"];
fn look(k: &Kalka, ui: &mut U, id: Id, a: &Action, at: At) {
    let d = &k.now().edit.doc;
    if let Some(s) = k.design.picked() {
        let first = s.state.as_ref().and_then(|s| s.actions.iter().position(|x| *x == at)).unwrap_or(0);
        for (i, (name, v)) in a.look.iter().enumerate() {
            let own = name.clone();
            let say = move |e| crate::Msg::Proto(Msg::Look(at, own.clone(), e));
            states::one_value(ui, Cards::new(k, s), id, first + i, (name, v), say, Some(msg(Change::Look(at, name.clone(), None))))
        }
    }
    let pop = Pop::Proto(Pick::Look(at));
    let open = k.pop == Some(pop);
    ui.stack("more", bx().h(28.0).settles(), |ui| {
        ui.row("open", bx().h(28.0).mid().gap(6.0), |ui| {
            ui.icon(Icon::Plus, 12.0, INK_MUTED);
            ui.text(t("Add a property"), txt(12.0).color(if ui.hot() { INK } else { INK_MUTED }));
        })
        .on_click(crate::Msg::Pop((!open).then_some(pop)));
        if open {
            let to = d.by_kalka_id(&a.to).unwrap_or(id);
            let left = LOOKS.iter().filter(|n| !a.look.iter().any(|l| l.0 == **n));
            let all = left.map(|n| Item::new(states::property(n), msg(Change::Look(at, n.to_string(), Some(states::first_value(d, to, n)))))).collect();
            ui.menu("menu", Float::Under(4.0), 180.0, all, CLOSE)
        }
    });
}
fn goes(k: &Kalka, ui: &mut U, id: Id, a: &Action, kind: Do, at: At) {
    let e = &k.now().edit;
    let d = &e.doc;
    let to = d.by_kalka_id(&a.to);
    choice(ui, k, Pick::To(at), &to.map_or(t(if a.to.is_empty() { "None" } else { "Leads nowhere" }).into(), |i| d.layer_name(i)), || {
        let ids = targets(d, e.page, id, kind);
        names(d, &ids).into_iter().zip(&ids).map(|(n, i)| Item::new(n, msg(Change::To(at, *i))).on(to == Some(*i))).collect()
    });
    if kind == Do::Overlay && to.is_some_and(|i| frame::place(d, i) == Place::ByHand) {
        line(ui, "offset", |ui| {
            number(ui, k, id, Num::Offset(at, true), letter("X"));
            number(ui, k, id, Num::Offset(at, false), letter("Y"))
        })
    }
    if kind == Do::Navigate {
        check(ui, "Preserve scroll position", a.keep_scroll, Change::KeepScroll(at))
    }
    let now = a.transition;
    choice(ui, k, Pick::Move(at), now.map_or(t("Instant"), |x| t(x.kind.label())), || {
        let none = Item::new(t("Instant"), msg(Change::Move(at, None))).on(now.is_none());
        [none].into_iter().chain(one_of(Move::ALL, now.map(|x| x.kind), Move::label, |m| Change::Move(at, Some(m)))).collect()
    });
    let Some(tr) = now else { return };
    if tr.kind.has_way() {
        choice(ui, k, Pick::Way(at), t(tr.way.label()), || one_of(Way::ALL, Some(tr.way), Way::label, |w| Change::Way(at, w)));
        check(ui, "Smart animate matching layers", tr.matching, Change::Matching(at))
    }
    eases(k, ui, id, a, at)
}
/// How fast it goes.
fn eases(k: &Kalka, ui: &mut U, id: Id, a: &Action, at: At) {
    let Some(tr) = a.transition else { return };
    line(ui, "ease", |ui| {
        choice(ui, k, Pick::Ease(at), t(tr.ease.kind.label()), || one_of(&edits::EASES, Some(tr.ease.kind), Kind::label, |x| Change::Ease(at, x)));
        // A spring lasts as long as it needs.
        if !tr.ease.is_spring() {
            ui.row("time", bx().w(84.0), |ui| number(ui, k, id, Num::Duration(at), unit("ms")));
        }
    });
    if matches!(tr.ease.kind, Kind::Curve | Kind::Spring) {
        by_hand(k, ui, id, tr, at)
    }
}
/// The curve or the spring made by hand: its way, and its numbers.
fn by_hand(k: &Kalka, ui: &mut U, id: Id, tr: Transition, at: At) {
    ui.paint("way", bx().fill_w().h(120.0).round(6.0).bg(FIELD), move |p, r| {
        // Time across, progress up, with room for what goes past.
        let on = |x: f32, y: f32| (r.x + 20.0 + x * (r.w - 40.0), (r.y + 90.0 - y * 60.0).clamp(r.y + 3.0, r.bottom() - 3.0));
        p.line(on(0.0, 0.0), on(1.0, 0.0), 1.0, EDGE);
        p.line(on(0.0, 1.0), on(1.0, 1.0), 1.0, EDGE);
        let run = Run::new(tr.ease, 1.0);
        let mut last = on(0.0, 0.0);
        for i in 1..=80 {
            let x = i as f32 / 80.0;
            let next = on(x, run.at(x * run.seconds));
            p.line(last, next, 2.0, ACCENT_TEXT);
            last = next
        }
        if !tr.ease.is_spring() {
            let [a, b, c, d] = tr.ease.by_hand;
            for (from, to) in [((0.0, 0.0), (a, b)), ((1.0, 1.0), (c, d))] {
                let to = on(to.0, to.1);
                p.line(on(from.0, from.1), to, 1.0, INK_FAINT);
                p.round(Rect::new(to.0 - 4.0, to.1 - 4.0, 8.0, 8.0), 4.0, ACCENT_TEXT)
            }
        }
    })
    .cursor(if tr.ease.is_spring() { Cursor::default() } else { Cursor::Grab })
    .on_pointer(move |p| {
        let to = ((p.x - 20.0) / (p.rect.w - 40.0), (90.0 - p.y) / 60.0);
        (!tr.ease.is_spring() && matches!(p.act, Act::Down | Act::Drag | Act::Up)).then(|| crate::Msg::Proto(Msg::Bend(at, p.act, to)))
    });
    let labels: &[&[&'static str]] = if tr.ease.is_spring() { &[&["Mass", "Stiffness"], &["Damping"]] } else { &[&["X1", "Y1"], &["X2", "Y2"]] };
    let mut i = 0;
    for (n, row) in labels.iter().enumerate() {
        line(ui, ("numbers", n), |ui| {
            for name in *row {
                if tr.ease.is_spring() {
                    beside(ui, name, |ui| number(ui, k, id, Num::Ease(at, i), unit("")))
                } else {
                    number(ui, k, id, Num::Ease(at, i), letter(name))
                }
                i += 1
            }
        })
    }
}
fn branches(k: &Kalka, ui: &mut U, id: Id, a: &Action, at: At) {
    for (i, b) in a.blocks.iter().enumerate() {
        let otherwise = i > 0 && b.condition.is_none();
        ui.row(("branch", i), bx().fill_w().gap(8.0).enter(Enter::From(0.0, -8.0, 0.0)), |ui| {
            ui.rect("bar", bx().w(1.0).fill_h().bg(EDGE));
            ui.col("in", bx().fill_w().gap(6.0), |ui| {
                line(ui, "name", |ui| {
                    ui.text(t(if i == 0 { "If" } else if otherwise { "Else" } else { "Else if" }), txt(12.0).medium().color(INK_MUTED).fill());
                    if i > 0 {
                        small(ui, Icon::Minus, "Remove branch", Change::RemoveBranch(at.then(i)))
                    }
                });
                if !otherwise {
                    formula(ui, k, id, at.then(i), b.condition.as_ref(), "Condition, such as count >= 3")
                }
                actions(k, ui, id, &b.actions, at.then(i), true);
                if at.can_branch() {
                    button(ui, Icon::Plus, "Add action", false, false, true, msg(Change::Add(at.then(i))))
                }
            });
        });
    }
    line(ui, "more", |ui| {
        button(ui, Icon::Plus, "Add else if", false, false, true, msg(Change::ElseIf(at)));
        if a.blocks.len() < 2 || a.blocks.last().is_some_and(|b| b.condition.is_some()) {
            button(ui, Icon::Plus, "Add else", false, false, true, msg(Change::Else(at)))
        }
    });
}
/// A field for an expression. What is typed is kept once it makes sense; until then a line says why not.
fn formula(ui: &mut U, k: &Kalka, id: Id, at: At, now: Option<&Value>, hint: &'static str) {
    let vars = &k.proto.vars;
    let said = now.and_then(|e| formula::show(vars, e));
    let draft = k.proto.draft.as_ref().filter(|x| x.id == id && x.at == at);
    let shown = draft.and_then(|x| x.left.as_deref()).or(said.as_deref()).unwrap_or("");
    ui.value(("formula", at), shown, Look { prose: true, hint: t(hint), ..Look::default() }, move |e| crate::Msg::Proto(Msg::Formula(at, e)));
    match draft.filter(|x| !x.typed.trim().is_empty()).map(|x| formula::read(vars, &x.typed)) {
        Some(Err(Bad::Unknown(n))) => {
            ui.text(say("No variable is called {0}.", &[&n]), txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
        }
        Some(Err(Bad::Form)) => note(ui, "Something is missing, or is not understood."),
        None if now.is_some() && said.is_none() => note(ui, "Kept as it is in the file."),
        _ => {}
    }
}

// ---- its own animation

/// The animations ready made, of one layer or of several at once.
fn animation<'a>(k: &'a Kalka, ui: &mut U<'a>, ids: &[Id]) {
    let d = &k.now().edit.doc;
    let one = if let [id] = ids { Some(*id) } else { None };
    let moves = |i: &Id| kalka_proto::css::is_there(d, *i) || motion::read(d, *i).is_some();
    let rows: Vec<Row> = ids.iter().map(|i| Row::read(d, *i, None)).collect();
    let all = |f: &dyn Fn(&Row) -> bool| !rows.is_empty() && rows.iter().all(f);
    let offers = k.proto.offers.unwrap_or_else(|| if all(&|r| Ready::LOOPS.iter().any(|x| x.is_on(&r.tracks)) && motion::read(d, r.id).is_none()) { Part::Loop } else { Part::Entrance });
    section(ui, "Animation", |ui| if ids.iter().any(moves) { small(ui, Icon::Minus, "Remove animation", Change::Motion(None)) }, |ui| {
        ui.segments("kinds", |ui| {
            for (p, name) in [(Part::Entrance, "Entrance"), (Part::Loop, "Loop"), (Part::Exit, "Exit")] {
                ui.segment(p, t(name), offers == p, crate::Msg::Proto(Msg::Offers(p)));
            }
        });
        ui.about(offers, |ui| match offers {
            Part::Entrance => tiles(ui, &Preset::ALL, |ui, p| {
                let by_keys = all(&|r| r.preset.is_none() && kalka_proto::ready::coming(&r.tracks) == Some(p));
                tile(ui, p, by_keys || all(&|r| r.preset.is_some_and(|m| m.preset == p)), by_keys)
            }),
            Part::Loop => tiles(ui, &Ready::LOOPS, |ui, p| ready_tile(ui, p, all(&|r| p.is_on(&r.tracks)))),
            Part::Exit => tiles(ui, &Ready::EXITS, |ui, p| ready_tile(ui, p, all(&|r| p.is_on(&r.tracks)))),
        });
        if let Some(id) = one.filter(|i| moves(i) && !rows[0].whole && pieces::can_be(d, *i)) {
            let now = pieces::read(d, id);
            ui.segments("pieces", |ui| {
                for (by, name) in [(None, "Whole text"), (Some(By::Word), "Words"), (Some(By::Letter), "Letters")] {
                    ui.segment(name, t(name), now.map(|p| p.by) == by, msg(Change::Pieces(by)));
                }
            });
            if let Some(p) = now {
                beside(ui, "Stagger", |ui| {
                    ui.value("v", &p.step.to_string(), unit("ms"), |e| crate::Msg::Proto(Msg::Stagger(e)));
                })
            }
        }
        // Those that move start one after the other.
        let moving: Vec<Row> = if one.is_none() { super::edits::moving(k) } else { vec![] };
        if moving.len() > 1 {
            beside(ui, "Stagger", |ui| {
                ui.value("v", &kalka_proto::ready::stagger(&moving).to_string(), unit("ms"), |e| crate::Msg::Proto(Msg::Stagger(e)));
            })
        }
        if let Some(turns) = rows.first().filter(|r| r.preset.is_none() && !r.whole && !r.tracks.is_empty()).map(|r| r.tracks[0].turns).filter(|t| rows.iter().all(|r| r.tracks.iter().all(|x| x.turns == *t))) {
            const TURNS: [(&str, Turns); 3] = [("Once", Turns::ONCE), ("Again and again", Turns { count: f32::INFINITY, back: false }), ("Back and forth", Turns { count: f32::INFINITY, back: true })];
            let shown = TURNS.iter().find(|x| x.1 == turns).map_or_else(|| format!("×{}", turns.count), |x| t(x.0).into());
            beside(ui, "Repeat", |ui| choice(ui, k, Pick::Repeat, &shown, || TURNS.iter().map(|(n, x)| Item::new(t(n), msg(Change::Repeat(*x))).on(*x == turns)).collect()))
        }
        let Some(id) = one else { return };
        button(ui, Icon::Diamonds, if k.timeline().is_some() { "Close the timeline" } else { "Animate on a timeline" }, true, true, true, crate::Msg::Proto(Msg::Line(super::timeline::Msg::Open)));
        let Some(m) = motion::read(d, id).filter(|_| offers == Part::Entrance) else { return };
        let p = m.preset;
        let field = |ui: &mut U, name, n, u| beside(ui, name, |ui| number(ui, k, id, Num::Motion(n), unit(u)));
        if p != Preset::Parallax {
            field(ui, "Duration", OfMotion::Duration, "ms")
        }
        if p.rests() {
            field(ui, "Delay", OfMotion::Delay, "ms")
        }
        if p.slides() {
            beside(ui, "Direction", |ui| {
                ui.segments("ways", |ui| {
                    for (w, icon) in [(Way::Top, Icon::ArrowUp), (Way::Bottom, Icon::ArrowDown), (Way::Left, Icon::ArrowLeft), (Way::Right, Icon::ArrowRight)] {
                        ui.icon_segment(w, icon, m.way == w, msg(Change::MotionWay(w))).tip(t(w.label()), "");
                    }
                });
            });
            field(ui, "Distance", OfMotion::Distance, "px")
        }
        if p.rests() {
            field(ui, "Bounce", OfMotion::Bounce, "%");
            if m.bounce == 0.0 {
                field(ui, "Smoothness", OfMotion::Smooth, "%")
            }
        }
    })
}
pub(super) fn tiles<T: Copy>(ui: &mut U, all: &[T], one: impl Fn(&mut U, T)) {
    for (y, row) in all.chunks(3).enumerate() {
        ui.row(("tiles", y), bx().fill_w().gap(4.0), |ui| {
            for p in row {
                one(ui, *p)
            }
            for i in row.len()..3 {
                ui.rect(i, bx().fill_w());
            }
        });
    }
}
/// One that keys say, drawn by its own keys.
fn ready_tile(ui: &mut U, p: Ready, on: bool) {
    let ink = if on { ACCENT_TEXT } else { INK_MUTED };
    ui.col(p, bx().fill_w().h(56.0).center().gap(5.0).round(6.0).bg(if on { ACCENT_SOFT } else { FIELD }).hover(if on { ACCENT_SOFT } else { FIELD_HOVER }), |ui| {
        // At rest it shows the moment that says most; under the pointer it plays once.
        let v = if ui.hot() { Some(ui.comes("plays", 0.9)) } else { None };
        ui.paint("small", bx().size(48.0, 26.0), move |c, r| ready_picture(c, r, p, ink, v));
        ui.text(t(p.label()), txt(11.0).color(ink));
    })
    .on_click(msg(Change::Ready(p)));
}
/// A square that does it. Where it stands is faint behind it.
fn ready_picture(c: &mut kalka_ui::Painter, r: Rect, p: Ready, ink: Ink, v: Option<f32>) {
    let (cx, cy) = r.center();
    let wave = |v: f32| (v * std::f32::consts::TAU).sin();
    let goes = Ready::LOOPS.contains(&p);
    // How far it is from its rest: along a loop, or on its way out.
    let far = match (v, goes) {
        (Some(v), true) => wave(v),
        (None, true) => 1.0,
        (Some(v), false) => v,
        (None, false) => 0.6,
    };
    let (mut x, mut y, mut side, mut turn, mut a) = (0.0, 0.0, 13.0, 0.0f32, 1.0);
    match p {
        Ready::Float => y = -5.0 * far,
        Ready::Shake => x = if v.is_some() { 5.0 * wave(v.unwrap_or(0.0) * 3.0) } else { 4.0 },
        Ready::Pulse => side += 5.0 * far,
        Ready::Spin => turn = v.unwrap_or(0.1) * 360.0,
        Ready::Swing => turn = 18.0 * far,
        Ready::Blink => a = 0.65 - 0.35 * far,
        Ready::FadeOut => a = 1.0 - far,
        Ready::SlideOut => (y, a) = (-9.0 * far, 1.0 - 0.6 * far),
        Ready::Shrink => (side, a) = (13.0 - 9.0 * far, 1.0 - 0.4 * far),
        Ready::BlurOut => a = 1.0 - 0.8 * far,
        Ready::TurnOut => (turn, a) = (30.0 * far, 1.0 - 0.6 * far),
    }
    let square = |c: &mut kalka_ui::Painter, x: f32, y: f32, side: f32, turn: f32, ink: Ink| {
        let (h, k) = (side / 2.0, turn.to_radians());
        // A line as wide as it is long is a square, turned any way.
        c.line((cx + x - h * k.cos(), cy + y - h * k.sin()), (cx + x + h * k.cos(), cy + y + h * k.sin()), side, ink)
    };
    if a < 1.0 || x != 0.0 || y != 0.0 || side != 13.0 || turn != 0.0 {
        square(c, 0.0, 0.0, 13.0, 0.0, ink.fade(0.22))
    }
    if p == Ready::BlurOut {
        for i in 1..4 {
            square(c, 0.0, 0.0, 13.0 + i as f32 * 3.0 * far, 0.0, ink.fade(0.18))
        }
    }
    square(c, x, y, side, turn, ink.fade(a))
}
fn tile(ui: &mut U, p: Preset, on: bool, by_keys: bool) {
    let ink = if on { ACCENT_TEXT } else { INK_MUTED };
    let ground = if on { ACCENT_SOFT } else { FIELD };
    let tip = match p {
        Preset::Parallax => t("Moves as the page scrolls, in the preview and on the exported page."),
        Preset::Marquee => t("Loops forever. Repeat the content once inside the layer so the loop has no gap."),
        _ => "",
    };
    let tile = ui.col(p, bx().fill_w().h(56.0).center().gap(5.0).round(6.0).bg(ground).hover(if on { ACCENT_SOFT } else { FIELD_HOVER }), |ui| {
        // Under the pointer it plays once: what a word says badly.
        let v = if ui.hot() { ui.comes("plays", 0.7) } else { 1.0 };
        ui.paint("small", bx().size(48.0, 26.0), move |c, r| picture(c, r, p, ink, v));
        ui.text(t(p.label()), txt(11.0).color(ink));
    })
    .on_click(msg(Change::Motion((!on || by_keys).then_some(p))));
    if !tip.is_empty() {
        tile.tip(tip, "");
    }
}
/// The animation in small: the shape where it rests and, faint, where it comes from. `v` is how far it has played.
fn picture(c: &mut kalka_ui::Painter, r: Rect, p: Preset, ink: Ink, v: f32) {
    let left = 1.0 - v;
    let mut block = |x, y, w, h, a: f32| c.round(Rect::new(r.x + x, r.y + y, w, h), 1.5, ink.fade(a));
    match p {
        Preset::Cascade => [3.0, 10.0, 17.0].into_iter().enumerate().for_each(|(i, y)| {
            let v = (v * 2.0 - i as f32 * 0.5).clamp(0.0, 1.0);
            block(8.0, y + 5.0 * (1.0 - v), 32.0, 5.0, v)
        }),
        Preset::Marquee => [0.0, 13.0, 26.0, 39.0].into_iter().for_each(|x| {
            // One goes out as the next comes in: it ends as it began.
            let x = (x + 13.0 * left) % 52.0;
            block(x, 7.0, 9.0f32.min(48.0 - x).max(0.0), 12.0, 1.0)
        }),
        _ => {
            let (side, dy, turn) = match p {
                Preset::Slide => (16.0f32, 4.0, 0.0f32),
                Preset::Zoom => (26.0, 0.0, 0.0),
                Preset::Appear => (20.0, 0.0, 0.0),
                Preset::Blur => (23.0, 0.0, 0.0),
                Preset::Parallax => (18.0, -4.0, 0.0),
                _ => (17.0, 0.0, 0.35 + std::f32::consts::FRAC_PI_2 * v),
            };
            // From where the faint one is to its rest.
            let grows = if matches!(p, Preset::Zoom | Preset::Blur) { side + (14.0 - side) * v } else { 14.0 };
            let faint = if matches!(p, Preset::Slide | Preset::Appear | Preset::Blur | Preset::Zoom) { v } else { 1.0 };
            block(24.0 - grows / 2.0, 13.0 - grows / 2.0 + dy * 1.5 * left, grows, grows, faint);
            let (x, y) = (r.x + 24.0, r.y + 13.0 + dy);
            let corner = |a: f32| {
                let (s, k) = (a + turn).sin_cos();
                (x + k * side * 0.707, y + s * side * 0.707)
            };
            for i in 0..4 {
                let a = std::f32::consts::FRAC_PI_4 + i as f32 * std::f32::consts::FRAC_PI_2;
                c.line(corner(a), corner(a + std::f32::consts::FRAC_PI_2), 1.0, ink.fade(0.4))
            }
        }
    }
}

/// The page's screens, for the map.
pub(super) fn width_of(k: &Kalka, screen: Id) -> String {
    let e = &k.now().edit;
    let own = k.now().canvas.as_ref().and_then(|c| c.rect_of(&e.doc, screen)).map(|r| r.w);
    let all = own.into_iter().chain(kalka_proto::map::other_widths(&e.doc, e.page, screen));
    all.map(|w| show(w, 0)).collect::<Vec<_>>().join(" / ")
}
