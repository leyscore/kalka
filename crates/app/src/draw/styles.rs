// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the window that asks for a picture offers beside the words of the person: ways it can be made, and an
//! idea of what an empty place is for, read off the design around it.
use super::Msg;
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Ink, Ui, bx, txt};

/// The name of each, and what a model is told, which understands English best.
const STYLES: [(&str, &str); 12] = [
    ("Photo", "a natural photograph, available light, true colours, fine detail"),
    ("Studio", "a studio product photograph on a plain seamless background, soft even light, gentle shadow"),
    ("Cinema", "a film still, wide lens, low directional light, rich contrast, slight grain"),
    ("Flat", "a flat vector illustration, simple shapes, few solid colours, no gradients, no outlines"),
    ("Line drawing", "a line drawing in one colour, even thin strokes, plain background, no fill"),
    ("Watercolour", "a watercolour painting on textured paper, soft edges, visible washes"),
    ("Oil", "an oil painting, thick visible brush strokes, deep colours"),
    ("3D", "a clean 3D render, smooth rounded forms, soft global light, matte materials"),
    ("Clay", "a scene modelled in clay, handmade, soft fingerprints, warm studio light"),
    ("Isometric", "an isometric illustration, precise parallel lines, no perspective, tidy small details"),
    ("Pixels", "pixel art, a small palette, crisp square pixels, no smoothing"),
    ("Collage", "a paper collage, cut and torn edges, printed textures, slight shadows between the layers"),
];

/// What is asked for, in this style.
pub(super) fn dressed(prompt: &str, style: Option<usize>) -> String {
    match style.and_then(|s| STYLES.get(s)) {
        Some(s) => format!("{prompt}\n\nStyle: {}.", s.1),
        None => prompt.into(),
    }
}

/// The line that opens the styles, with the one that is chosen.
pub(super) fn button(ui: &mut Ui<'_, crate::Msg>, chosen: Option<usize>, open: bool) {
    let msg = crate::Msg::Draw;
    ui.row("style", bx().h(28.0).mid().gap(6.0).pad_xy(7.0, 0.0).round(6.0).bg(if open { PILL } else { Ink::CLEAR }).hover(FIELD), |ui| {
        ui.icon(Icon::Palette, 14.0, INK_MUTED);
        let name = chosen.and_then(|s| STYLES.get(s)).map_or("Style", |s| s.0);
        ui.text(t(name), txt(12.0).color(if chosen.is_some() { INK } else { INK_MUTED }));
        if open {
            ui.popover("styles", Float::Under(6.0), bx().w(330.0).pad(10.0), msg(Msg::Styles(false)), |ui| all(ui, chosen));
        }
    })
    .tip(t("How the image is made"), "")
    .on_click(msg(Msg::Styles(!open)));
}
fn all(ui: &mut Ui<'_, crate::Msg>, chosen: Option<usize>) {
    ui.row("all", bx().fill_w().wrap(4.0).gap(4.0), |ui| {
        for (i, s) in STYLES.iter().enumerate() {
            let on = chosen == Some(i);
            ui.row(i, bx().h(26.0).mid().pad_xy(9.0, 0.0).round(6.0).bg(if on { PILL } else { FIELD }).hover(FIELD_HOVER), |ui| {
                ui.text(t(s.0), txt(12.0).color(if on { INK } else { INK_LABEL }));
            })
            .on_click(crate::Msg::Draw(Msg::Style((!on).then_some(i))));
        }
    });
}

/// Names that say nothing of what is to be seen.
const PLAIN: &str = " frame rectangle rect image img div section group container box placeholder photo picture figure ellipse shape wrapper media thumbnail thumb layer card cover article span background bg visual ";
const LONG: usize = 80;

/// What the place that is selected could show. `None` when nothing around says it.
pub(super) fn idea(k: &Kalka) -> Option<String> {
    let super::Place::Over(id) = super::place_of(k) else { return None };
    let d = &k.now().edit.doc;
    let name = own_name(d, id);
    match (name, title_near(d, id)) {
        (Some(n), Some(near)) if !near.eq_ignore_ascii_case(&n) => Some(say("{0}, for “{1}”", &[&n, &near])),
        (Some(n), _) => Some(n),
        (None, Some(near)) => Some(say("An image for “{0}”", &[&near])),
        _ => None,
    }
}
fn own_name(d: &Doc, id: Id) -> Option<String> {
    // Not a class, which says how it looks rather than what it is.
    let name = [kalka_doc::Name::of("alt"), kalka_doc::name::KALKA_NAME].into_iter().map(|n| d.attr(id, n)).find(|n| !n.trim().is_empty())?;
    let words = name.replace(['-', '_', '.', '#', '/'], " ");
    let says = words.to_lowercase().split_whitespace().any(|w| !PLAIN.contains(&format!(" {} ", w.trim_matches(|c: char| c.is_ascii_digit()))) && w.chars().any(char::is_alphabetic));
    says.then(|| cut(&words))
}
/// The title of the smallest thing around a place that has words: a heading, else its first text.
fn title_near(d: &Doc, id: Id) -> Option<String> {
    let board = d.artboard_of(id)?;
    for above in d.up(id).skip(1) {
        let texts = || d.walk(above).filter(|i| d.is_text_layer(*i) && !d.text_of(*i).trim().is_empty());
        if let Some(i) = texts().find(|i| matches!(d.node(*i).tag(), "h1" | "h2" | "h3" | "h4" | "h5" | "h6")).or_else(|| texts().next()) {
            return Some(cut(&d.text_of(i)));
        }
        if above == board {
            break;
        }
    }
    None
}
fn cut(s: &str) -> String {
    let line = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= LONG { line } else { format!("{}…", line.chars().take(LONG).collect::<String>().trim_end()) }
}

/// The idea, for one press.
pub(super) fn offer(ui: &mut Ui<'_, crate::Msg>, idea: &str) {
    ui.row("idea", bx().fill_w().h(28.0).mid().gap(6.0).pad_xy(7.0, 0.0).round(6.0).hover(FIELD), |ui| {
        ui.icon(Icon::Wand, 14.0, INK_MUTED);
        ui.text(idea.to_string(), txt(12.0).color(INK_LABEL).fill());
    })
    .tip(t("Begin with these words, from the design around it"), "")
    .on_click(crate::Msg::Draw(Msg::Prompt(idea.into())));
}
