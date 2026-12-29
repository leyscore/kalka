// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What Pebble asks: the name in the sky, then, on an island over the window itself, how the person wants to
//! work, with which AI, and what to draw first.
use super::{Msg, Step, about, cursor, is_asked, is_with_ai, msg, opening, sample, sky, ways};
use crate::settings;
use crate::voice::local::{self, Local};
use crate::{Kalka, home, person, t};
use kalka_prefs::WithAi;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Face, Field, Float, Icon, Ink, Key, Mods, On, Rect, Ui, bx, txt};

/// Sizes in points, and times in seconds.
mod look {
    pub const NAME: f32 = 440.0;
    /// Around what is on the island, and its least distance to the edges of the window.
    pub const PAD: f32 = 20.0;
    pub const EDGE: f32 = 16.0;
    /// Under the island: the tools stay in sight.
    pub const FOOT: f32 = 84.0;
    /// The sky lifts, and the island takes another size.
    pub const LIFTS: f32 = 1.0;
    pub const TURNS: f32 = 0.24;
    /// The island comes once the window is seen.
    pub const WAITS: f32 = 0.7;
}

/// The library that asks for no account.
pub const FREE: &str = "Inspo";

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let w = &k.welcome;
    let now = ui.time();
    w.time.set(now);
    w.opening.tick(now);
    // The field would take the key that passes the opening.
    let alone = w.opening.is_alone();
    let calm = k.settings.is_calm(&k.own.prefs);
    let (wide, high) = ui.window();
    // What is behind is only seen: this takes every press.
    ui.stack("welcome", bx().fill().float(Float::Middle).level(1), |ui| {
        ui.rect("still", bx().size(wide, high).float(Float::At(0.0, 0.0))).on_pointer(|_| None);
        ui.rect("bar", bx().size(wide, crate::layout::TOP_H).float(Float::At(0.0, 0.0))).holds_window(crate::layout::TOP_H);
        let up = ui.ease("sky", if w.step == Step::Name { 0.0 } else { 1.0 }, look::LIFTS);
        // Slow at both ends, as something heavy.
        let part = 1.0 - (1.0 - up).cbrt();
        let up = part * part * (3.0 - 2.0 * part);
        let room = sample::room(k, (wide, high));
        if up < 1.0 {
            if !calm {
                ui.again_in(0.03)
            }
            sky::view(ui, up, if calm { 0.0 } else { now as f32 }, w.opening.air(wide, high))
        }
        if w.opening.is_on() && (alone || w.opening.is_turning()) {
            let of = ui.id_of("name");
            let field = ui.id_under(of, "field");
            let [pebble, field, send] = [ui.id_under(of, "pebble"), field, ui.id_under(field, "send")].map(|id| {
                ui.watch(id);
                ui.was_at(id).filter(|_| !alone)
            });
            let to = opening::Places { pebble, field, send };
            opening::view(&w.opening, ui, to)
        }
        if alone {
            ui.rect("pass", bx().size(wide, high).float(Float::At(0.0, 0.0))).on_click(msg(Msg::Pass));
            return;
        }
        if !w.opening.is_turning() {
            people(k, ui, room, calm)
        }
        if w.step == Step::Name {
            ui.col("name", bx().size(wide, high).center().float(Float::At(0.0, 0.0)), |ui| name(k, ui, wide));
        } else {
            island(k, ui, room)
        }
    });
}

/// The person and Pebble, as the canvas shows who is in a document. They go from the sky to the window.
fn people<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, room: Rect, calm: bool) {
    let (wide, high) = ui.window();
    let now = ui.time();
    let typed = k.welcome.name.trim();
    let name = if typed.is_empty() { if k.welcome.step == Step::Name { String::new() } else { k.guest_name() } } else { typed.chars().take(24).collect() };
    let ai = is_with_ai(k);
    // Someone at rest still moves a little.
    let turn = |a: (f32, f32), b: (f32, f32), every: f64| if calm || (now / every) as u64 % 2 == 0 { a } else { b };
    let on = |x: f32, y: f32| (room.x + room.w * x, room.y + room.h * y);
    let (me, pebble) = match k.welcome.step {
        Step::Name => (turn((wide * 0.5 + 236.0, high * 0.5 + 96.0), (wide * 0.5 + 252.0, high * 0.5 + 78.0), 2.6), None),
        // With the AI, Pebble is on the design and the person beside; by hand, the other way round.
        _ if ai => (turn(on(0.86, 0.36), on(0.84, 0.4), 2.6), Some(turn(on(0.2, 0.18), on(0.36, 0.26), 2.0))),
        _ if !k.has_ai() => (turn(on(0.24, 0.2), on(0.4, 0.28), 2.6), None),
        _ => (turn(on(0.24, 0.2), on(0.4, 0.28), 2.6), Some(turn(on(0.88, 0.4), on(0.86, 0.43), 3.1))),
    };
    let ink = person::readable(k.my_color());
    if !calm {
        ui.again_in(0.2)
    }
    for (key, name, ink, at, agent) in [("me", name, ink, Some(me), false), ("pebble", crate::agent::panel::FACE.to_string(), super::PEBBLE, pebble, true)] {
        let Some(at) = at else { continue };
        let (x, y) = (ui.ease((key, "x"), at.0, 1.0), ui.ease((key, "y"), at.1, 1.0));
        ui.paint(key, bx().size(280.0, 48.0).float(Float::At(x, y)).enter(Enter::Fade), move |p, r| cursor(p, (r.x, r.y), ink, &name, agent, 1.0));
    }
}

fn name<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let w = &k.welcome;
    let size = (wide * 0.04).clamp(34.0, 58.0).round();
    let has = !w.name.trim().is_empty();
    // The shapes of the mark become the field and its button: until then those are only a place.
    let turning = w.opening.is_turning();
    let wait = if w.opening.is_on() { 0.4 } else { 0.0 };
    ui.paint("pebble", bx().size(56.0, 56.0).enter(Enter::From(0.0, 10.0, wait)), |p, r| person::paint_creature(p, r, crate::agent::panel::FACE, Ink::WHITE));
    ui.space(22.0);
    ui.col("ask", bx().w(wide - 48.0).mid().enter(Enter::From(0.0, 14.0, wait + 0.06)), |ui| {
        ui.text(t("Hi, I’m Pebble. And you?"), txt(size).face(Face::Display).spacing(size * -0.03).line((size * 1.08).round()).color(Ink::WHITE).balanced().center().fill());
    });
    ui.space(30.0);
    let b = bx().w(look::NAME.min(wide - 48.0)).h(60.0).mid().gap(8.0).round(16.0).pads(20.0, 0.0, 8.0, 0.0);
    let b = if turning { b } else { b.bg(Ink::same(0xffffffff)).shadow(16.0, 44.0, 0.26) };
    ui.row("field", if w.opening.is_on() { b } else { b.enter(Enter::From(0.0, 14.0, 0.14)) }, |ui| {
        let f = Field::new(txt(19.0).line(28.0).color(Ink::same(0x1b1b1dff))).hint(t("Your first name")).auto().at(bx().fill_w());
        if turning {
            // Its caret would be seen beside the mark.
            ui.rect("later", bx().fill_w());
        } else {
            ui.field("field", &w.name, f).on_text(|s| msg(Msg::Name(s.chars().take(40).collect()))).on_key(Key::Enter, Mods::NONE, msg(Msg::Next));
        }
        let round = bx().size(44.0, 44.0).center().round(11.0);
        ui.row("send", if turning { round } else { round.bg(if has { ACCENT } else { Ink::same(0x1b1b1d14) }).hover(if has { ACCENT_HOVER } else { Ink::same(0x1b1b1d22) }) }, |ui| {
            if turning {
                return;
            }
            ui.icon(Icon::ArrowUp, 20.0, if has { Ink::WHITE } else { Ink::same(0x5d5d62ff) });
        })
        .on_click(msg(Msg::Next))
        .tip(t("Continue"), "↩");
    });
    ui.space(18.0);
    ui.row("skip", bx().h(36.0).center().pad_xy(14.0, 0.0).round(9.0).hover(Ink::same(0xffffff24)).enter(Enter::From(0.0, 14.0, wait + 0.3)), |ui| {
        ui.text(t("Skip"), txt(14.0).medium().color(Ink::same(0xffffffe0)));
    })
    .on_click(msg(Msg::Done));
}

/// The question is in the middle of what the panels leave, over the tools; its size follows what is on it.
fn island<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, room: Rect) {
    let step = k.welcome.step;
    // Not in front of the sky that lifts.
    let first = ui.since("island").is_some_and(|t| t < look::WAITS);
    if first {
        return ui.again_in(0.0);
    }
    let (wide, high) = ui.window();
    let want: f32 = match step {
        Step::First => 600.0,
        Step::Ai | Step::Voice => 580.0,
        Step::About => 620.0,
        // Three ways, side by side.
        _ => 800.0,
    };
    let w = ui.ease("wide", want.min(wide - look::EDGE * 2.0), look::TURNS);
    let inner = ui.id_under(ui.id_under(ui.id_of("isle"), "whole"), "measured");
    let tall = ui.was_at(inner).map_or(0.0, |r| r.h);
    ui.watch(inner);
    // Before it is known, it takes the size of what is on it.
    let h = if tall > 0.0 { ui.ease("high", tall, look::TURNS) } else { 0.0 };
    let foot = if high > 700.0 { look::FOOT } else { look::EDGE };
    let mid = ui.ease("mid", room.x + room.w / 2.0, 0.45);
    let x = (mid - w / 2.0).min(wide - w - look::EDGE).max(look::EDGE);
    let y = (high - foot - h).max(look::EDGE);
    let b = bx().w(w).h(h.max(1.0)).round(20.0).bg(PANEL).border(EDGE).shadow(22.0, 64.0, 0.34).clip().float(Float::At(x.round(), y.round()));
    ui.stack("isle", if tall > 0.0 { b.enter(Enter::Rise) } else { b.shadow(0.0, 0.0, 0.0).bg(Ink::CLEAR).border(Ink::CLEAR) }, |ui| {
        // As high as it wants, whatever is seen of it meanwhile.
        ui.col("whole", bx().w(want.min(wide - look::EDGE * 2.0)).float(Float::At(0.0, 0.0)), |ui| {
            ui.col("measured", bx().fill_w(), |ui| {
                ui.col(("step", step as u8), bx().fill_w().pad(look::PAD).gap(18.0).enter(Enter::Fade), |ui| {
                    asked(k, ui);
                    match step {
                        Step::Ai => ai(k, ui),
                        Step::Voice => voice(k, ui),
                        Step::About => about::view(k, ui),
                        Step::First => first_design(k, ui),
                        _ => how(k, ui),
                    }
                    buttons(k, ui)
                });
            });
        });
    });
}

fn asked<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let words = match k.welcome.step {
        Step::Ai => "Which AI do I draw with?",
        Step::Voice => "Would you rather talk to me?",
        Step::About => "Shall we get to know each other?",
        Step::First => "What do we draw first?",
        _ => "How do you want to work?",
    };
    ui.row("asks", bx().fill_w().mid().gap(12.0).pads(2.0, 2.0, 0.0, 0.0), |ui| {
        // The agent leaves with the AI. Not under the pointer of who chooses: the words would jump.
        if k.has_ai() || k.welcome.step == Step::How {
            ui.paint("pebble", bx().size(26.0, 26.0), |p, r| person::paint_creature(p, r, crate::agent::panel::FACE, ways::CLAY));
        }
        ui.text(t(words), txt(25.0).face(Face::Display).spacing(-0.7).line(30.0).fill());
        // How far they are.
        ui.row("far", bx().gap(4.0), |ui| {
            for s in [Step::How, Step::Ai, Step::Voice, Step::About, Step::First] {
                if !is_asked(k, s) {
                    continue;
                }
                let on = k.welcome.step == s;
                let w = ui.ease(("far", s as u8), if on { 16.0 } else { 5.0 }, look::TURNS);
                ui.rect(s as u8, bx().size(w, 5.0).round(2.5).bg(if on { ACCENT } else { PILL }));
            }
        });
    });
}

fn how<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let me = person::readable(k.my_color());
    ui.row("ways", bx().fill_w().gap(12.0), |ui| {
        for (way, name, about) in [
            (WithAi::Without, "Without AI", "You draw. No AI anywhere."),
            (WithAi::Balanced, "Mostly by hand", "You draw. Pebble can help."),
            (WithAi::First, "Mostly with AI", "You describe. Pebble draws."),
        ] {
            let on = k.own.prefs.with_ai == way;
            ui.stack(name, bx().fill_w().round(13.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.col("way", bx().fill_w(), |ui| {
                    ways::view(ui, way, me);
                    ui.col("words", bx().fill_w().gap(2.0).pads(14.0, 11.0, 14.0, 13.0), |ui| {
                        ui.text(t(name), txt(15.0).semibold().line(21.0).fill());
                        ui.text(t(about), txt(13.0).color(INK_MUTED).line(19.0).fill());
                    });
                });
                // Over the picture, which goes to the edges.
                ui.rect("edge", bx().fill().round(13.0).border(if on { ACCENT } else { EDGE }).border_w(if on { 2.0 } else { 1.0 }));
            })
            .on_click(msg(Msg::Way(way)));
        }
    });
}

fn buttons<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("buttons", bx().fill_w().h(38.0).mid().gap(8.0), |ui| {
        quiet(ui, "Back", Some(Icon::ChevronLeft), Msg::Back);
        match k.welcome.step {
            Step::First => {
                ui.push();
                quiet(ui, "Go to Home", None, Msg::Done);
                // By hand, this is what they came for.
                button(ui, "Blank page", !is_with_ai(k), Msg::Blank)
            }
            Step::Voice => {
                ui.push();
                if ears(k).any(|e| e.1) || matches!(local::state(k), Local::Ready | Local::Coming(_)) { button(ui, "Continue", true, Msg::Next) } else { button(ui, "Later", false, Msg::Next) }
            }
            Step::About => {
                ui.push();
                quiet(ui, "Skip", None, Msg::Next);
                if about::says_something(k) {
                    button(ui, "Send my answers", true, Msg::Tell)
                }
            }
            Step::Ai => {
                ui.push();
                if k.has_model() { button(ui, "Continue", true, Msg::Next) } else { button(ui, "Later", false, Msg::Next) }
            }
            _ => {
                ui.push();
                ui.text(t("You can change it in Preferences"), txt(13.0).color(INK_FAINT));
                ui.space(4.0);
                button(ui, "Continue", true, Msg::Next)
            }
        }
    });
}

/// Words that are pressed, with a ground under the pointer only.
fn quiet<'u, 'a>(ui: &'u mut Ui<'a, crate::Msg>, words: &'static str, icon: Option<Icon>, m: Msg) -> On<'u, 'a, crate::Msg> {
    ui.row(words, bx().h(36.0).center().gap(5.0).pads(if icon.is_some() { 6.0 } else { 12.0 }, 0.0, 12.0, 0.0).round(9.0).hover(FIELD), |ui| {
        let ink = if ui.hot() { INK } else { INK_MUTED };
        if let Some(i) = icon {
            ui.icon(i, 16.0, ink);
        }
        ui.text(t(words), txt(14.0).medium().color(ink));
    })
    .on_click(msg(m))
}
fn button(ui: &mut Ui<'_, crate::Msg>, words: &'static str, strong: bool, m: Msg) {
    let b = bx().h(38.0).center().round(10.0).pad_xy(18.0, 0.0);
    ui.row(words, if strong { b.bg(ACCENT).hover(ACCENT_HOVER) } else { b.bg(PILL).hover(FIELD_HOVER) }, |ui| {
        ui.text(t(words), txt(14.0).medium().color(if strong { Ink::WHITE } else { INK }));
    })
    .on_click(msg(m));
}

/// The ones of this computer, or all that Kalka knows when there is none.
fn ai<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    // Those of this computer first; the others say what Kalka works with.
    let mut all = settings::offered(k);
    // Two that many people have are enough to say it.
    all.retain(|o| o.id.is_some() || ["claude", "codex"].contains(&o.mark.as_str()));
    all.sort_by_key(|o| o.id.is_none());
    let half = (ui.window().0 - look::EDGE * 2.0).min(580.0) / 2.0 - look::PAD - 4.0;
    crate::former::offer(k, ui, true);
    ui.row("options", bx().fill_w().wrap(8.0).gap(8.0), |ui| {
        for o in all {
            let there = o.id.is_some();
            let about = o.maker.unwrap_or_else(|| t(if there { "Found on this computer" } else { "Not installed" }));
            let b = bx().w(half).h(60.0).mid().gap(12.0).round(13.0).pads(12.0, 0.0, 14.0, 0.0).bg(if there { FIELD } else { Ink::CLEAR }).border(if o.on { ACCENT } else { Ink::CLEAR }).border_w(2.0);
            let r = ui.row(&o.name, if o.on { b } else { b.border(if there { Ink::CLEAR } else { EDGE }).border_w(if there { 2.0 } else { 1.0 }).hover(FIELD_HOVER) }, |ui| {
                settings::tile(ui, &o.mark);
                ui.col("words", bx().fill_w().gap(1.0), |ui| {
                    ui.text(&o.name, txt(15.0).medium().color(if there { INK } else { INK_MUTED }).line(20.0).fill());
                    ui.text(about, txt(13.0).color(INK_MUTED).line(18.0).fill());
                });
                if !there {
                    ui.icon(Icon::External, 16.0, INK_FAINT);
                }
                if o.on {
                    ui.row("on", bx().enter(Enter::Pop), |ui| _ = ui.icon(Icon::Tick, 18.0, ACCENT_TEXT));
                }
            });
            match (o.id, o.page) {
                (Some(id), _) if !o.on => _ = r.on_click(msg(Msg::Ai(id))),
                (None, Some(page)) => _ = r.on_click(settings::page_of(page)),
                _ => {}
            }
        }
        // Another one, as large as the others.
        ui.row("key", bx().w(half).h(60.0).mid().gap(12.0).round(13.0).pads(12.0, 0.0, 14.0, 0.0).border(EDGE).hover(FIELD), |ui| {
            ui.row("plus", bx().size(40.0, 40.0).center(), |ui| _ = ui.icon(Icon::Plus, 20.0, INK_MUTED));
            ui.text(t("Use an API key"), txt(15.0).medium().fill());
        })
        .on_click(settings::add_a_model());
    });
}

/// The services that write down what is said, and whether each has its key.
fn ears(k: &Kalka) -> impl Iterator<Item = (&'static settings::Known, bool)> {
    settings::ears().map(|s| (s, k.has_key(s.service.id)))
}
fn voice<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    ui.stack("heard", bx().fill_w().round(13.0).clip().border(EDGE), |ui| ways::speaks(ui, t("A home page for my bakery, warm and simple")));
    ui.text(t("Press the microphone, speak, and your words are written."), txt(14.0).color(INK_MUTED).line(20.0).wrap().fill());
    settings::this_computer(k, ui, (ui.window().0 - look::EDGE * 2.0).min(580.0) - look::PAD * 2.0);
    ui.row("ears", bx().fill_w().gap(8.0), |ui| {
        for (s, there) in ears(k) {
            let b = bx().fill_w().h(52.0).mid().gap(10.0).round(12.0).pads(10.0, 0.0, 12.0, 0.0).bg(FIELD).border(if there { ACCENT } else { Ink::CLEAR }).border_w(2.0);
            ui.row(s.service.id, b.hover(FIELD_HOVER), |ui| {
                settings::face(ui, s, 22.0);
                ui.text(s.service.name, txt(14.0).medium().fill());
                if there {
                    ui.icon(Icon::Tick, 16.0, ACCENT_TEXT);
                } else {
                    ui.icon(Icon::Plus, 16.0, INK_MUTED);
                }
                settings::key_under(k, ui, s.service.id, Float::Above(6.0))
            })
            .on_click(settings::key_of(s));
        }
    });
}

fn first_design<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    if !k.has_ai() {
        return home::frames(ui, 560.0f32.min(ui.window().0 - (look::EDGE + look::PAD) * 2.0), |s| msg(Msg::Size(s)));
    }
    let w = &k.welcome;
    ui.col("prompt", bx().fill_w(), |ui| home::field(k, ui, Some(if w.site { "Paste the link of the site" } else { "Describe your idea" }), w.turn));
    ui.row("ideas", bx().fill_w().wrap(8.0).gap(8.0), |ui| {
        for (words, on, m) in [("A home page", false, Msg::Idea("A home page for")), ("An app screen", false, Msg::Idea("An app screen to")), ("Start from a site", w.site, Msg::Site)] {
            let b = bx().h(34.0).center().round(17.0).pad_xy(14.0, 0.0);
            ui.row(words, if on { b.bg(ACCENT_SOFT) } else { b.bg(FIELD).hover(FIELD_HOVER) }, |ui| {
                ui.text(t(words), txt(14.0).medium().color(if on { ACCENT_TEXT } else { INK_LABEL }));
            })
            .on_click(msg(m));
        }
    });
    if !k.own.prefs.links.iter().any(|l| l.library().is_some_and(|b| b.name == FREE)) {
        ui.check("free", t("Look at real screens before drawing, with Inspo (free)"), w.free, msg(Msg::Free));
    }
}
