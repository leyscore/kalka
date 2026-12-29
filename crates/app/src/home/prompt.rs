// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the person asks the AI for, and under it one line of ways to begin without it.
use super::{Msg, Pop, look, msg, pictures};
use crate::shell::Pop as Over;
use crate::agent::minds;
use crate::voice::{self, To};
use crate::{Command, Kalka, feel, files, people, t};
use kalka_gfx::Line;
use kalka_ui::theme::*;
use kalka_ui::{Align, Face, Field, Float, Icon, Item, Key, Mods, On, Ui, bx, txt};

/// A size to begin a design with.
#[derive(Debug)]
pub struct Size {
    words: &'static str,
    w: f32,
    h: f32,
}
const SIZES: [Size; 5] = [
    Size { words: "Desktop", w: 1440.0, h: 1024.0 },
    Size { words: "Laptop", w: 1280.0, h: 800.0 },
    Size { words: "Tablet", w: 834.0, h: 1194.0 },
    Size { words: "Phone", w: 390.0, h: 844.0 },
    Size { words: "Social post", w: 1080.0, h: 1350.0 },
];

impl Kalka {
    /// The person wants to see the AI.
    pub(super) fn asks_ai(&self) -> bool {
        self.own.prefs.with_ai != kalka_prefs::WithAi::Without
    }
}

/// A new document with one frame of this size, chosen.
pub(crate) fn begin(k: &mut Kalka, s: &Size) {
    let mut d = kalka_files::blank();
    let id = kalka_files::add_artboard(&mut d, 0, t(s.words), (0.0, 0.0, s.w, s.h));
    // Closed as it is, it leaves nothing behind.
    d.mark_saved();
    k.add(crate::Tab::new(d, None));
    k.now_mut().edit.pick([id])
}

/// Gives the words to the AI, in a new document. Without one, the person connects it first, and the words
/// wait here.
pub(crate) fn send(k: &mut Kalka) {
    // A picture still being read goes too: it is sent once it is there.
    k.home.pictures.then_send = k.home.pictures.are_coming();
    if k.home.words.trim().is_empty() || k.home.pictures.then_send {
        return;
    }
    if !k.has_model() {
        return crate::settings::open_at(k, crate::settings::Page::Models);
    }
    let words = std::mem::take(&mut k.home.words);
    let pictures = k.home.pictures.take();
    k.add(crate::Tab::new(kalka_files::blank(), None));
    k.ask_agent(words.trim().into(), pictures)
}

pub(super) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let asks = k.asks_ai();
    // Smaller in a small window: it stays on one line.
    let size = (wide / look::WIDE * look::TITLE).clamp(30.0, look::TITLE);
    ui.row("title", bx().h(look::TITLE_LINE).mid(), |ui| {
        ui.text(t("What do you want to create?"), txt(size).face(Face::Display).spacing(size * -0.03).line(look::TITLE_LINE));
    });
    ui.space(look::UNDER_TITLE);
    if asks {
        field(k, ui, None, 0)
    } else {
        sizes(ui, wide)
    }
    ui.space(24.0);
    line(k, ui, wide, asks)
}

/// Where it is written. `hint` stands in the place of the usual one; another `turn` is another field, with its
/// caret at the end.
pub(crate) fn field<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, hint: Option<&'static str>, turn: u32) {
    let ready = k.has_model();
    let full = !k.home.words.trim().is_empty();
    let (lit, pale) = (voice::lights(k, ui, To::Home), voice::pale(k, ui, To::Home));
    ui.col("ask", feel::lit(bx().fill_w().round(look::ASK_ROUND), lit), |ui| {
        let (x, y) = look::ASK_PAD;
        pictures::view(&k.home.pictures, ui, 18.0, |i| msg(Msg::TakeOff(i)));
        ui.col("words", bx().fill_w().max_h(look::ASK_MOST).scroll().pads(x, y, x, 0.0), |ui| {
            let hint = hint.unwrap_or(if ready { "Describe a page to draw" } else { "Connect an AI, then describe a page to draw" });
            let f = Field::new(txt(look::ASK_SIZE).line(26.0)).hint(t(hint)).multi().auto().coming(pale).at(bx().fill_w().min_h(look::ASK_WORDS - y));
            let (enter, esc) = voice::keys(k, To::Home).unwrap_or((msg(Msg::Ask), crate::Msg::Pop(None)));
            // Another field once words were said: it would keep what was typed in it.
            ui.field(("field", turn, k.voice.wrote), &k.home.words, f).on_text(|s| msg(Msg::Words(s))).on_paste(msg(Msg::Paste)).on_held(crate::Msg::Voice(voice::Msg::Listen(To::Home)), crate::Msg::Voice(voice::Msg::Done)).on_key(Key::Enter, Mods::NONE, enter).on_key(Key::Esc, Mods::NONE, esc);
        });
        ui.col("tongue", bx().fill_w().pads(x, 0.0, 10.0, 0.0), |ui| voice::other(k, ui, To::Home, 0.0));
        ui.row("foot", bx().fill_w().h(look::ASK_FOOT).mid().pads(8.0, 0.0, 8.0, 8.0), |ui| {
            if voice::bar(k, ui, To::Home, look::ASK_FOOT - 8.0) {
                return;
            }
            feel::plus(ui, 28.0, msg(Msg::Attach)).tip(t("Add pictures"), "");
            ui.space(4.0);
            let words = if ready { k.model_name() } else { t("Connect an AI").into() };
            ui.row("model", bx().h(28.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).hover(FIELD), |ui| {
                ui.icon(Icon::Brain, 14.0, INK);
                ui.text(words, txt(14.0).medium());
                if ready {
                    ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
                    minds::view(k, ui, Float::Under(8.0), minds::at_home, vec![Item::new(t("Models…"), msg(Msg::Models))])
                }
            })
            .on_click(if ready { minds::turn(k) } else { msg(Msg::Models) });
            ui.push();
            voice::button(ui, To::Home);
            if full {
                feel::send(ui, true, 14.0, msg(Msg::Ask)).tip(t("Send"), "↩");
            }
        });
    })
    .on_files(|f| msg(Msg::Let(f)));
}

/// One line: a new document, a folder, and what opens the other ways.
fn line<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32, asks: bool) {
    let open = k.pop == Some(Over::Home(Pop::Ways));
    fn way<'u, 'a>(ui: &'u mut Ui<'a, crate::Msg>, key: &str, icon: Option<Icon>, words: &'static str, strong: bool, open: Option<bool>) -> On<'u, 'a, crate::Msg> {
        ui.row(key, bx().h(look::LINE).mid().gap(8.0).pad_xy(12.0, 0.0).round(8.0).bg(if open == Some(true) { FIELD } else { Ink::CLEAR }).hover(FIELD), |ui| {
            let ink = if strong || ui.hot() || open == Some(true) { INK } else { INK_MUTED };
            if let Some(i) = icon {
                ui.icon(i, 16.0, ink);
            }
            let style = txt(14.0).color(ink);
            ui.text(t(words), if strong { style.semibold() } else { style.medium() });
            if let Some(o) = open {
                ui.icon(if o { Icon::ChevronUp } else { Icon::ChevronDown }, 14.0, ink);
            }
        })
    }
    // As wide as the panel, which opens under it.
    ui.row("ways", bx().w(wide.min(look::WAYS)).justify(Align::Center).gap(8.0), |ui| {
        way(ui, "new", Some(Icon::FolderPlus), "New project", true, None).on_click(crate::Msg::Do(Command::New));
        let (words, does) = if kalka_here::BROWSER { ("Open a document", Command::Open) } else { ("Open a folder", Command::OpenFolder) };
        way(ui, "folder", Some(Icon::FolderOpen), words, false, None).on_click(crate::Msg::Do(does));
        way(ui, "more", None, "Other ways to begin", false, Some(open)).on_click(crate::Msg::Pop((!open).then_some(Over::Home(Pop::Ways))));
        if open {
            let w = wide.min(look::WAYS);
            ui.popover("panel", Float::Under(8.0), bx().w(w).pads(12.0, 14.0, 12.0, 8.0), crate::Msg::Pop(None), |ui| {
                if files::is_web_asked(k) {
                    return files::web_view(k, ui, w - 26.0);
                }
                if people::is_joining(k) {
                    return people::join(k, ui, w - 26.0);
                }
                if asks {
                    sizes(ui, w - 26.0);
                    ui.space(14.0);
                    ui.hline();
                    ui.space(8.0)
                }
                others(ui, w - 26.0)
            });
        }
    });
}

/// The sizes, and a free one.
fn sizes(ui: &mut Ui<crate::Msg>, wide: f32) {
    ui.col("sizes", bx().w(wide).align(Align::Center).gap(10.0), |ui| {
        ui.text(t("Begin with a size"), txt(14.0).color(INK_MUTED));
        sheets(ui, wide, |s| msg(Msg::Begin(s)), Some(msg(Msg::Way(Box::new(crate::Msg::Do(Command::New))))))
    });
}
/// Only the sizes.
pub(crate) fn frames(ui: &mut Ui<crate::Msg>, wide: f32, begin: impl Fn(&'static Size) -> crate::Msg) {
    sheets(ui, wide, begin, None)
}
/// Blank sheets in their proportions, on one line.
fn sheets(ui: &mut Ui<crate::Msg>, wide: f32, begin: impl Fn(&'static Size) -> crate::Msg, custom: Option<crate::Msg>) {
    let each = (wide / if custom.is_some() { 6.0 } else { 5.0 }).floor();
    ui.row("all", bx().fill_w(), |ui| {
        let one = |ui: &mut Ui<crate::Msg>, key: usize, size: (f32, f32), free: bool, name: &'static str, more: String, m: crate::Msg| {
            ui.col(key, bx().w(each).align(Align::Center), |ui| {
                let up = if ui.hot() { 1.0 } else { 0.0 };
                let up = ui.ease("up", up, 0.2) * 4.0;
                ui.stack("stand", bx().size(each, 58.0), |ui| {
                    let at = Float::At(((each - size.0) / 2.0).round(), 56.0 - size.1 - up);
                    if free {
                        ui.stack("sheet", bx().size(size.0, size.1).center().float(at), |ui| {
                            ui.paint("edge", bx().size(size.0, size.1).float(Float::At(0.0, 0.0)), |p, r| {
                                let color = INK_FAINT.of(p.light);
                                p.scene.outline(r.grown(-0.5), Line { width: 1.0, color, dash: (3.0, 3.0) })
                            });
                            ui.icon(Icon::Plus, 16.0, INK_MUTED);
                        });
                    } else {
                        ui.rect("sheet", bx().size(size.0, size.1).round(4.0).bg(SHEET).border(LINE).shadow(1.0, 2.0, 0.3).float(at));
                    }
                });
                ui.space(6.0);
                ui.text(name, txt(14.0).medium().line(20.0));
                ui.text(more, txt(12.0).color(INK_MUTED).line(18.0));
            })
            .on_click(m);
        };
        for (i, s) in SIZES.iter().enumerate() {
            let k = look::SHEET.0 / s.w.max(s.h);
            let side = |v: f32| (v * k).round().max(look::SHEET.1);
            one(ui, i, (side(s.w), side(s.h)), false, t(s.words), format!("{} × {}", s.w, s.h), begin(s))
        }
        if let Some(m) = custom {
            one(ui, SIZES.len(), (44.0, 44.0), true, t("Custom"), t("Any size").into(), m)
        }
    });
}

/// What brings something in, in two columns.
fn others(ui: &mut Ui<crate::Msg>, wide: f32) {
    let web = |m| crate::Msg::Files(files::Msg::Web(m));
    let all = [
        (Icon::People, "Open a shared file…", people::ask_to_join()),
        (Icon::FileImport, "Open…", crate::Msg::Do(Command::Open)),
        (Icon::Figma, "Import from Figma…", crate::Msg::Do(Command::Open)),
        (Icon::File, "Import from Paper…", web(files::Web::Paper)),
        (Icon::SourceCode, "Paste HTML", web(files::Web::Html)),
        (Icon::Link, "Open from a URL", web(files::Web::Address)),
    ];
    // Another person, the Paper app and a site cannot be reached from a page.
    let far = |i: Icon| kalka_here::BROWSER && matches!(i, Icon::People | Icon::File | Icon::Link);
    let each = (wide / 2.0).floor();
    ui.row("others", bx().w(wide).wrap(0.0), |ui| {
        for (icon, words, m) in all.into_iter().filter(|a| !far(a.0)) {
            ui.row(words, bx().size(each, look::LINE).mid().gap(10.0).pad_xy(10.0, 0.0).round(8.0).hover(MENU_HOVER), |ui| {
                ui.icon(icon, 16.0, INK_MUTED);
                ui.text(t(words), txt(14.0).fill());
            })
            .on_click(msg(Msg::Way(Box::new(m))));
        }
    });
}
