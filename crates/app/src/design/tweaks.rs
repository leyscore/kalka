// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Tweaks, the quick settings of an artboard: bars that restyle all of it, the positions kept under a
//! name, and the button that makes them. `kalka_parts::tweaks` does the work.
use super::bits::*;
use super::{Pop, fonts, swatch};
use crate::words::say;
use crate::{Kalka, shell, t};
use kalka_doc::{Doc, Id};
use kalka_edit::Editor;
use kalka_parts::tweaks::{self, PAIRS, Preset, SWATCHES, Slider, Tweak, Tweaks};
use kalka_parts::variables::Variables;
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Act, Button, Field, Float, Icon, Ink, Item, Key, Mods, Rect, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    Create,
    /// A bar pressed or dragged: how far along it, and whether it is let go.
    Slide(Tweak, f32, bool),
    /// Puts one where it was at first.
    Rest(Tweak),
    Pick(Tweak, f32),
    /// Several are often chosen in a row: the menu stays.
    Hide(Tweak, bool),
    Reset,
    Remove,
    Use(String),
    /// What can be done with a preset, where it was pressed.
    Ask(String, (f32, f32)),
    /// Types the name of a preset, `None` for a new one.
    Name(Option<String>, String),
    Named,
    Share(String, bool),
    Drop(String),
}

/// The tweaks of the artboard picked, kept from one frame to the next.
#[derive(Default)]
pub struct State {
    pub board: Option<Id>,
    now: Option<Tweaks>,
    of: (u64, usize),
    /// The artboard where nothing could be tweaked.
    nothing: Option<Id>,
    /// The preset being named, `None` for a new one, and what is typed.
    naming: Option<(Option<String>, String)>,
    /// The preset whose menu is open, and where.
    asked: (String, (f32, f32)),
}
impl State {
    pub fn follow(&mut self, tab: usize, e: &Editor, vars: &Variables) {
        let board = if let [id] = e.picked() { Some(*id).filter(|i| e.doc.is_artboard(*i)) } else { None };
        if self.board == board && self.of == (e.doc.rev(), tab) {
            return;
        }
        if self.board != board || self.of.1 != tab {
            (self.nothing, self.naming) = (None, None)
        }
        self.now = board.and_then(|b| tweaks::tweaks_of(&e.doc, vars, b));
        (self.board, self.of) = (board, (e.doc.rev(), tab))
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    k.follow_design();
    let Some(board) = k.design.tweaks.board else { return };
    let edit = |k: &mut Kalka, label: &str, held: bool, f: &dyn Fn(&mut Doc)| k.redesign(label, held, |p| f(&mut p.e.doc));
    match m {
        Msg::Create => {
            k.pop = None;
            if k.design.modes.vars.broken {
                k.notice = Some(t("The file of the variables cannot be read: nothing is written over it.").into());
                return;
            }
            let mut made = false;
            k.redesign("Create tweaks", false, |p| made = tweaks::create(&mut p.e.doc, board));
            k.design.tweaks.nothing = (!made).then_some(board)
        }
        Msg::Slide(kind, at, last) => {
            let r = kind.range();
            edit(k, "Tweak", !last, &|d| {
                tweaks::set(d, board, kind, r.least + at * (r.most - r.least));
            })
        }
        Msg::Rest(kind) => edit(k, "Tweak", false, &|d| {
            tweaks::set(d, board, kind, kind.range().rest);
        }),
        Msg::Pick(kind, v) => {
            k.pop = None;
            if let (Tweak::Font, Some(p)) = (kind, PAIRS.get((v as usize).wrapping_sub(1))) {
                bring(k, &[p.0, p.1])
            }
            edit(k, "Tweak", false, &|d| {
                tweaks::set(d, board, kind, v);
            })
        }
        Msg::Hide(kind, hidden) => edit(k, "Tweak", false, &|d| {
            tweaks::hide(d, board, kind, hidden);
        }),
        Msg::Reset => {
            k.pop = None;
            edit(k, "Reset tweaks", false, &|d| {
                tweaks::reset(d, board);
            })
        }
        Msg::Remove => {
            k.pop = None;
            edit(k, "Remove tweaks", false, &|d| {
                tweaks::remove(d, board);
            })
        }
        Msg::Use(id) => edit(k, "Apply tweak preset", false, &|d| {
            tweaks::use_preset(d, board, &id);
        }),
        Msg::Ask(id, at) => {
            k.design.tweaks.asked = (id, at);
            k.pop = Some(shell::Pop::Design(Pop::TweakPreset))
        }
        Msg::Name(id, words) => {
            k.pop = None;
            k.design.tweaks.naming = Some((id, words))
        }
        Msg::Named => {
            let Some((id, name)) = k.design.tweaks.naming.take() else { return };
            edit(k, "Save tweak preset", false, &|d| {
                match &id {
                    Some(id) => tweaks::rename_preset(d, board, id, &name),
                    None => tweaks::save_preset(d, board, &name),
                };
            })
        }
        Msg::Share(id, on) => {
            k.pop = None;
            edit(k, "Share tweak preset", false, &|d| {
                tweaks::share_preset(d, board, &id, on);
            })
        }
        Msg::Drop(id) => {
            k.pop = None;
            edit(k, "Delete tweak preset", false, &|d| {
                tweaks::remove_preset(d, board, &id);
            })
        }
    }
}
/// Has the document bring the fonts that neither it nor the computer has.
fn bring(k: &mut Kalka, families: &[&str]) {
    let own = fonts::brought(k.now().edit.doc.sheets());
    for f in families {
        if own.iter().any(|o| o == f) || k.design.fonts.of(f).is_some() {
            continue;
        }
        if let Some(id) = k.design.fonts.web.named(f).map(|f| f.id.clone()) {
            k.add_free(&id, false)
        }
    }
}

// ---- the section

fn m(m: Msg) -> crate::Msg {
    msg(super::Msg::Tweaks(m))
}
fn name_of(k: Tweak) -> &'static str {
    t(match k {
        Tweak::Spacing => "Spacing",
        Tweak::Radius => "Corners",
        Tweak::Headings => "Headings",
        Tweak::Text => "Text size",
        Tweak::Font => "Font",
        Tweak::Contrast => "Contrast",
        Tweak::Shadow => "Shadow",
        Tweak::Color => "Color",
        Tweak::Accent => "Accent",
        Tweak::Dark => "Dark mode",
    })
}
fn pair_name(at: f32) -> String {
    match PAIRS.get((at as usize).wrapping_sub(1)) {
        None => t("Original").into(),
        Some((a, b)) if a == b => a.to_string(),
        Some((a, b)) => format!("{a} + {b}"),
    }
}

pub fn section<'a>(ui: &mut U<'a>, c: Cards<'a>) {
    let s = &c.k.design.tweaks;
    if s.board.is_none() || !c.here() {
        return;
    }
    let Some(all) = &s.now else {
        if s.nothing != s.board {
            return empty(ui, "Tweaks", |ui| small(ui, Icon::Plus, "Create tweaks", false, m(Msg::Create)));
        }
        ui.col("tweaks", bx().fill_w().pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
            head(ui, "Tweaks", |_| {});
            super::modes::hint(ui, "Nothing on this screen can be tweaked: add spacing, corners, text or colors first.")
        });
        return;
    };
    ui.col("tweaks", bx().fill_w().gap(4.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Tweaks", |ui| {
            ui.stack("more", bx(), |ui| {
                let on = c.is_open(Pop::Tweaks);
                small(ui, Icon::More, "Slider settings", on, open(c, Pop::Tweaks));
                if on {
                    ui.menu("menu", Float::UnderRight(4.0), 220.0, more(all), CLOSE)
                }
            });
        });
        let accent = all.slider(Tweak::Color).and_then(|s| tweaks::swatch(s.value).or(s.anchor)).unwrap_or(Rgba::BLACK);
        for one in all.sliders.iter().filter(|s| !s.hidden) {
            match one.kind {
                Tweak::Color => colors(ui, one),
                Tweak::Dark => dark(ui, one),
                Tweak::Font => pairs(ui, c, one),
                _ => bar(ui, one, accent),
            }
        }
        presets(ui, c, all)
    });
}
fn more(all: &Tweaks) -> Vec<Item<crate::Msg>> {
    let mut items = vec![
        Item::new(t("Reset all sliders"), m(Msg::Reset)).off(!all.is_moved()),
        Item::new(t("Include new layers"), m(Msg::Create)),
        Item::LINE,
        Item::title(t("Choose which sliders appear")),
    ];
    items.extend(all.sliders.iter().map(|s| Item::new(name_of(s.kind), m(Msg::Hide(s.kind, !s.hidden))).tick(!s.hidden)));
    items.extend([Item::LINE, Item::new(t("Remove tweaks"), m(Msg::Remove)).danger()]);
    items
}

const HIGH: f32 = 28.0;
/// The name of a setting on its ground, and what sets it at the other end.
fn row<'a, 'u>(ui: &'u mut U<'a>, s: &Slider, body: impl FnOnce(&mut U<'a>)) -> kalka_ui::On<'u, 'a, crate::Msg> {
    ui.row(name_of(s.kind), bx().fill_w().h(HIGH).mid().gap(6.0).pads(10.0, 0.0, 6.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.text(name_of(s.kind), txt(13.0).fill());
        body(ui)
    })
}
/// A bar filled up to its value, with a mark where the design was.
fn bar(ui: &mut U, s: &Slider, accent: Rgba) {
    let (kind, r) = (s.kind, s.kind.range());
    let along = |v: f32| ((v - r.least) / (r.most - r.least)).clamp(0.0, 1.0);
    let (at, rest, moved, hue) = (along(s.value), along(r.rest), s.value != r.rest, kind == Tweak::Accent);
    let shown = if hue { format!("{}{:.0}°", if s.value > 0.0 { "+" } else { "" }, s.value) } else { format!("{:.0}%", s.value * 100.0) };
    let name = name_of(kind);
    ui.stack(name, bx().fill_w().h(HIGH).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.paint("fill", bx().fill(), move |p, r| {
            let x = r.x + at * r.w;
            if hue {
                swatch::bar(p, r, 6.0, false, |k| tweaks::turned(accent, k * 360.0 - 180.0).with_alpha(0.55));
                let k = Rect::new((x - 2.0).clamp(r.x + 2.0, r.right() - 6.0), r.y + 5.0, 4.0, HIGH - 10.0);
                p.round(Rect::new(k.x - 1.0, k.y - 1.0, k.w + 2.0, k.h + 2.0), 3.0, Ink::same(0x00000040));
                return p.round(k, 2.0, Ink::WHITE);
            }
            let (fill, edge) = if moved { (ACCENT.fade(0.4), ACCENT_TEXT) } else { (INK.fade(0.07), INK_OFF) };
            if x > r.x + 1.0 {
                p.round(Rect::new(r.x, r.y, x - r.x, r.h), 6.0_f32.min((x - r.x) / 2.0), fill);
                p.round(Rect::new((x - 2.0).max(r.x), r.y + 6.0, 2.0, r.h - 12.0), 1.0, edge)
            }
            if moved {
                p.fill(Rect::new(r.x + rest * r.w - 0.5, r.y + 9.0, 1.0, r.h - 18.0), INK_OFF)
            }
        });
        ui.row("words", bx().fill().mid().pad_xy(10.0, 0.0), |ui| {
            ui.text(name, txt(13.0).fill());
            ui.text(shown, txt(13.0).color(if moved || hue { INK } else { INK_MUTED }));
        });
    })
    .on_pointer(move |p| {
        let at = (p.x / p.rect.w).clamp(0.0, 1.0);
        match p.act {
            Act::Down if p.button == Button::Left && p.clicks == 2 => Some(m(Msg::Rest(kind))),
            // What follows a double click is still the hand that made it.
            Act::Down | Act::Drag | Act::Up if p.button == Button::Left && p.clicks != 2 => Some(m(Msg::Slide(kind, at, p.act == Act::Up))),
            _ => None,
        }
    });
}
/// The accent of the design, then those on offer.
fn colors(ui: &mut U, s: &Slider) {
    let own = s.anchor.unwrap_or(Rgba::BLACK);
    row(ui, s, |ui| {
        ui.row("all", bx().mid(), |ui| {
            for i in 0..=SWATCHES.len() {
                let at = i as f32;
                let (c, on) = (tweaks::swatch(at).unwrap_or(own), s.value == at);
                ui.paint(i, bx().size(16.0, 20.0), move |p, r| {
                    let round = |p: &mut kalka_ui::Painter, d: f32, c: Ink| p.round(Rect::new(r.x + (r.w - d) / 2.0, r.y + (r.h - d) / 2.0, d, d), d / 2.0, c);
                    if on {
                        round(p, 18.0, INK);
                        round(p, 15.0, PANEL)
                    }
                    round(p, 12.0, Ink::same(c.bits()))
                })
                .on_click(m(Msg::Pick(Tweak::Color, at)));
            }
        });
    });
}
fn dark(ui: &mut U, s: &Slider) {
    let on = s.value == 1.0;
    let say = m(Msg::Pick(Tweak::Dark, if on { 0.0 } else { 1.0 }));
    row(ui, s, |ui| {
        ui.toggle("on", on, say.clone());
    })
    .on_click(say);
}
fn pairs(ui: &mut U, c: Cards, s: &Slider) {
    let press = open(c, Pop::TweakFont);
    ui.stack("font", bx().fill_w().h(HIGH), |ui| {
        row(ui, s, |ui| {
            ui.text(pair_name(s.value), txt(13.0).color(if s.value == 0.0 { INK_MUTED } else { INK }));
            ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
            ui.rect("end", bx().w(0.0));
        })
        .on_press(move |_| press.clone());
        if c.is_open(Pop::TweakFont) {
            let items = (0..=PAIRS.len()).map(|i| Item::new(pair_name(i as f32), m(Msg::Pick(Tweak::Font, i as f32))).on(s.value == i as f32));
            ui.menu("menu", Float::UnderRight(4.0), 200.0, items.collect(), CLOSE)
        }
    });
}

/// The positions kept: a press uses them, the other button says what else can be done, and the last one
/// keeps where the bars are.
fn presets(ui: &mut U, c: Cards, all: &Tweaks) {
    let s = &c.k.design.tweaks;
    let shown = all.preset_shown().map(|p| p.id.as_str());
    ui.row("presets", bx().fill_w().mid().gap(4.0).wrap(4.0).pads(0.0, 4.0, 0.0, 0.0), |ui| {
        for p in &all.presets {
            match &s.naming {
                Some((Some(id), words)) if *id == p.id => name_field(ui, Some(id.clone()), words),
                _ => chip(ui, p, shown == Some(&p.id)),
            }
        }
        match &s.naming {
            Some((None, words)) => name_field(ui, None, words),
            _ => {
                let first = say("Preset {0}", &[&(all.presets.len() + 1).to_string()]);
                ui.row("save", bx().h(24.0).mid().gap(4.0).pads(8.0, 0.0, 10.0, 0.0).round(6.0).hover(FIELD), |ui| {
                    ui.icon(Icon::Plus, 12.0, INK_MUTED);
                    ui.text(t("Save as preset"), txt(12.0).color(INK_MUTED));
                })
                .on_click(m(Msg::Name(None, first)));
            }
        }
    });
    if c.is_open(Pop::TweakPreset)
        && let Some(p) = all.presets.iter().find(|p| p.id == s.asked.0)
    {
        let id = || p.id.clone();
        let items = vec![
            Item::new(t("Rename"), m(Msg::Name(Some(id()), p.name.clone()))),
            Item::new(t("Share with client"), m(Msg::Share(id(), !p.shared))).on(p.shared),
            Item::LINE,
            Item::new(t("Delete"), m(Msg::Drop(id()))).danger(),
        ];
        ui.menu("asked", Float::Window(s.asked.1.0, s.asked.1.1), 180.0, items, CLOSE)
    }
}
fn chip(ui: &mut U, p: &Preset, on: bool) {
    let (bg, hover, ink) = if on { (ACCENT, ACCENT_HOVER, Ink::WHITE) } else { (FIELD, FIELD_HOVER, INK) };
    let id = p.id.clone();
    ui.row(&p.id, bx().h(24.0).max_w(180.0).mid().gap(4.0).pad_xy(10.0, 0.0).round(6.0).bg(bg).hover(hover).clip(), |ui| {
        if p.shared {
            ui.icon(Icon::Share08, 12.0, ink);
        }
        ui.text(&p.name, txt(12.0).color(ink));
    })
    .on_click(m(Msg::Use(p.id.clone())))
    .on_right(move |at| m(Msg::Ask(id.clone(), at)));
}
fn name_field(ui: &mut U, id: Option<String>, words: &str) {
    ui.row("naming", bx().size(120.0, 24.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(FIELD), |ui| {
        ui.field("name", words, Field::new(txt(12.0)).hint(t("Preset name")).auto().select_all().at(bx().fill()))
            .on_text(move |s| m(Msg::Name(id.clone(), s)))
            .on_commit(|_| m(Msg::Named))
            .on_key(Key::Enter, Mods::NONE, m(Msg::Named));
    });
}
