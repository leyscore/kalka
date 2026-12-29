// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The export panel when a film is all there is to make: where it goes, what it is, what it will weigh; then the film
//! that was made, to watch or to paste.
use super::film::Guess;
use super::panel::times;
use super::{Done, Msg, film, msg, page_scenes, too_large};
use crate::design::bits::{U, beside, ends, head, label, small, under};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_export::{Format, Quality, Setting};
use kalka_style::value;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Look, bx, txt};

const FORMATS: [Format; 3] = [Format::Mp4, Format::Webm, Format::Gif];
const SCALES: [f32; 4] = [1.0, 2.0, 3.0, 4.0];

pub(super) fn settings(ui: &mut U, k: &Kalka, i: usize, s: Setting, all: &[Id]) {
    let seen = k.seen_size(all, s);
    let scenes = page_scenes(k, all).map(|p| p.1);
    let long = long(k, all, s);
    if let Some(d) = &k.export.done {
        ui.col("made", bx().fill_w().pads(14.0, 8.0, 14.0, 0.0).gap(6.0), |ui| {
            sums(ui, s, seen, long, weight(d.weight as f32), None);
            ui.space(2.0);
            ui.button("again", t("Change the settings"), kalka_ui::Voice::Quiet, msg(Msg::Again));
        });
        return;
    }
    ui.col("film", bx().fill_w().gap(6.0).pads(14.0, 8.0, 14.0, 0.0), |ui| {
        head(ui, "Video", |ui| {
            small(ui, Icon::Plus, "Add an export", false, msg(Msg::Add));
            small(ui, Icon::Minus, "Remove", false, msg(Msg::Remove(i)))
        });
        ui.segments("to", |ui| {
            for (w, on) in [("File", false), ("Clipboard", true)] {
                ui.segment(w, t(w), k.export.board == on, msg(Msg::Board(on)));
            }
        });
        beside(ui, "Format", |ui| {
            ui.segments("format", |ui| {
                for f in FORMATS {
                    ui.segment(f.label(), f.label(), f == s.format, msg(Msg::Format(i, f)));
                }
            });
        });
        beside(ui, "Size", |ui| {
            // Those no film has are not offered; the one that was typed is.
            let mut scales: Vec<f32> = SCALES.into_iter().filter(|z| !too_large(Setting { scale: *z, ..s }, seen)).collect();
            if !scales.contains(&s.scale) {
                scales.push(s.scale);
                scales.sort_by(f32::total_cmp)
            }
            ui.segments("size", |ui| {
                for (n, z) in scales.into_iter().enumerate() {
                    ui.segment(n, &times(z), z == s.scale, msg(Msg::Scale(i, z)));
                }
            });
        });
        beside(ui, "Frames/s", |ui| {
            ui.segments("pace", |ui| {
                for p in s.format.paces() {
                    ui.segment(p, &p.to_string(), p == s.fps, msg(Msg::Pace(i, p)));
                }
            })
            .tip(t("Pictures in a second"), "");
        });
        ui.space(2.0);
        under(ui, "Quality", |ui| {
            ui.segments("quality", |ui| {
                // A GIF has no more colours to give than the second one takes.
                let best = (s.format != Format::Gif).then_some(("Highest", Quality::Best));
                for (w, q) in [("Light file", Quality::Light), ("Sharp", Quality::Good)].into_iter().chain(best) {
                    let on = q == s.quality || q == Quality::Good && s.quality == Quality::Best && best.is_none();
                    ui.segment(w, t(w), on, msg(Msg::Quality(i, q)));
                }
            });
        });
        ui.space(2.0);
        ui.row("fold", bx().fill_w().h(28.0).mid().gap(4.0), |ui| {
            let ink = if ui.hot() { INK } else { INK_MUTED };
            ui.text(t("Advanced"), txt(13.0).color(ink));
            ui.icon(if k.export.unfolded { Icon::ChevronUp } else { Icon::ChevronDown }, 12.0, ink);
        })
        .on_click(msg(Msg::Fold));
        if k.export.unfolded {
            advanced(ui, i, s, long, scenes.as_ref().map(|w| !w.sounds.is_empty()))
        }
    });
}

/// What the film will be, held over the button.
pub(super) fn becomes(ui: &mut U, k: &Kalka, s: Setting, all: &[Id]) {
    let seen = k.seen_size(all, s);
    if too_large(s, seen) {
        ui.text(t(kalka_export::TOO_LARGE), txt(12.0).line(18.0).color(DANGER).fill().wrap());
        return;
    }
    let trying = k.export.guessing.is_some() || k.export.guess_of.is_none();
    let about = |f: fn(Guess) -> String| k.export.guess.map_or_else(|| if trying { "…" } else { "?" }.into(), |g| say("about {0}", &[&f(g)]));
    sums(ui, s, seen, long(k, all, s), about(|g| weight(g.weight)), Some(about(|g| time(g.seconds.max(1.0).round()))))
}
/// How long it is, in seconds.
fn long(k: &Kalka, all: &[Id], s: Setting) -> f32 {
    page_scenes(k, all).map_or_else(|| film::length(&k.now().edit.doc, all[0], s), |(_, w)| w.ends() as f32 / 1000.0)
}

/// What is seldom changed. `sounds`: of a film of scenes, whether something is heard over them.
fn advanced(ui: &mut U, i: usize, s: Setting, long: f32, sounds: Option<bool>) {
    let plain = Look { prose: true, ..Look::default() };
    // A film of scenes is as long as they are.
    if sounds.is_none() {
        beside(ui, "Duration", |ui| {
            ui.value("v", &time(long), plain, move |e| msg(Msg::Length(i, e))).tip(t("Length. Empty it to follow the animations."), "");
        });
    }
    beside(ui, "Scale", |ui| {
        ui.value("v", &times(s.scale), plain, move |e| msg(Msg::Type(i, e)));
    });
    if s.format == Format::Gif {
        beside(ui, "Loop", |ui| ends(ui, 0, |ui| _ = ui.toggle("v", !s.once, msg(Msg::Once(i)))));
    } else if sounds == Some(true) {
        beside(ui, "Sound", |ui| ends(ui, 0, |ui| _ = ui.toggle("v", !s.mute, msg(Msg::Mute(i)))));
    }
}

/// The film in a few lines: a name and what it is, one under the other.
fn sums(ui: &mut U, s: Setting, seen: [f32; 2], long: f32, weighs: String, takes: Option<String>) {
    let size = film::size(seen, s).map_or(String::new(), |(w, h)| format!("{w} × {h}"));
    ui.col("sums", bx().fill_w().gap(2.0), |ui| {
        for (name, words) in [("Duration", Some(time(long))), ("Pixels", Some(size)), ("File weight", Some(weighs)), ("Time to export", takes)] {
            let Some(words) = words else { continue };
            ui.row(name, bx().fill_w().h(20.0).mid(), |ui| {
                label(ui, name);
                ui.text(words, txt(12.0).line(18.0).fill().right());
            });
        }
    });
}

/// The film is made: watched, or taken somewhere else.
pub(super) fn foot(ui: &mut U, k: &Kalka, d: &Done) {
    ui.col("foot", bx().fill_w().pads(14.0, 12.0, 14.0, 14.0).gap(10.0), |ui| {
        super::panel::said(ui, k, String::new());
        for (key, words, m, strong) in [("watch", "Open the file", Msg::Watch, true), ("take", if d.taken { "Copied" } else { "Copy" }, Msg::Take, false)] {
            let (bg, hover, ink) = if strong { (ACCENT, ACCENT_HOVER, Ink::WHITE) } else { (PILL, FIELD_HOVER, INK) };
            ui.row(key, bx().fill_w().h(36.0).center().round(8.0).bg(bg).hover(hover), |ui| {
                ui.text(t(words), txt(13.0).medium().color(ink));
            })
            .on_click(msg(m));
        }
    });
}

fn time(seconds: f32) -> String {
    let whole = seconds.round() as u32;
    if whole >= 60 { say("{0} min {1} s", &[&(whole / 60), &(whole % 60)]) } else { say("{0} s", &[&value::show(seconds, 2)]) }
}
/// In thousands, as the systems count now. Two figures are enough.
fn weight(bytes: f32) -> String {
    let (kilo, mega) = (bytes / 1000.0, bytes / 1e6);
    match () {
        _ if mega >= 10.0 => say("{0} MB", &[&mega.round()]),
        _ if mega >= 1.0 => say("{0} MB", &[&value::show(mega, 1)]),
        _ if kilo >= 100.0 => say("{0} KB", &[&((kilo / 10.0).round() * 10.0)]),
        _ => say("{0} KB", &[&kilo.ceil().max(1.0)]),
    }
}
