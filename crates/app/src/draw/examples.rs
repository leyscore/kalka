// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures a drawing starts from, in the window that asks for it: a few, seen small, that a service looks at.
use super::Msg;
use crate::{Kalka, person, t};
use kalka_gfx::Gpu;
use kalka_ui::theme::*;
use kalka_ui::{Color, Enter, Icon, Picture, Rect, Ui, bx, txt};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, TryRecvError};

pub(super) const MOST: usize = 4;
/// As it is shown, and how many pixels it has for each of these.
const SIDE: f32 = 48.0;
const DENSE: f32 = 2.0;
/// A model sees no more of one: its longest side.
const SEEN: u32 = 1280;
const HEAVY: u64 = 200 << 20;

pub(super) struct Example {
    /// None once it was read.
    coming: Option<Receiver<Option<Read>>>,
    pub data: Vec<u8>,
    pixels: Vec<u8>,
    shown: Option<Picture>,
}
struct Read {
    data: Vec<u8>,
    pixels: Vec<u8>,
}
/// As a service is given one.
pub(super) fn small(raw: &[u8]) -> Option<Vec<u8>> {
    Some(read(raw)?.data)
}
fn read(raw: &[u8]) -> Option<Read> {
    let i = person::decode(raw).ok()?;
    let side = (SIDE * DENSE) as u32;
    let pixels = i.resize_to_fill(side, side, image::imageops::FilterType::Triangle).into_rgba8().into_raw();
    let i = if i.width().max(i.height()) > SEEN { i.resize(SEEN, SEEN, image::imageops::FilterType::CatmullRom) } else { i };
    let mut out = std::io::Cursor::new(vec![]);
    if i.color().has_alpha() { i.write_to(&mut out, image::ImageFormat::Png) } else { i.to_rgb8().write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90)) }.ok()?;
    Some(Read { data: out.into_inner(), pixels })
}

/// The picture of a layer, by what the document says of it.
pub(super) fn of_document(k: &Kalka, address: &str) -> Example {
    let (files, file) = (k.now().files.clone(), address.trim_start_matches("../").to_string());
    began(k, move || files.read(&file))
}
/// Files the person chose; those past the most are left.
pub(crate) fn add(k: &mut Kalka, all: Vec<PathBuf>) {
    let room = MOST - k.draw.open.as_ref().map_or(MOST, |f| f.after.len().min(MOST));
    let new: Vec<Example> = all.into_iter().take(room).map(|p| began(k, move || (kalka_here::fs::metadata(&p).ok()?.len() <= HEAVY).then(|| kalka_here::fs::read(&p).ok())?)).collect();
    if let Some(f) = &mut k.draw.open {
        f.after.extend(new)
    }
}
fn began(k: &Kalka, raw: impl FnOnce() -> Option<Vec<u8>> + Send + 'static) -> Example {
    Example { coming: Some(k.apart(move || read(&raw()?))), data: vec![], pixels: vec![], shown: None }
}
pub(super) fn follow(k: &mut Kalka) {
    let Some(f) = &mut k.draw.open else { return };
    let mut failed = false;
    f.after.retain_mut(|e| {
        let Some(r) = &e.coming else { return true };
        match r.try_recv() {
            Err(TryRecvError::Empty) => return true,
            Ok(Some(r)) => (e.data, e.pixels) = (r.data, r.pixels),
            _ => {
                failed = true;
                return false;
            }
        }
        e.coming = None;
        true
    });
    if failed {
        k.notice = Some(t("This file is not an image Kalka can show").into())
    }
}
pub(super) fn are_coming(all: &[Example]) -> bool {
    all.iter().any(|e| e.coming.is_some())
}
/// Gives them to the graphics card, and takes back those no longer shown.
pub(crate) fn give(k: &mut Kalka, gpu: &mut Gpu) {
    let (after, given) = (k.draw.open.as_mut().map(|f| &mut f.after), &mut k.draw.given);
    let mut after = after;
    given.retain(|p| {
        let is_kept = after.iter().flat_map(|a| a.iter()).any(|e| e.shown == Some(*p));
        if !is_kept {
            gpu.free(*p)
        }
        is_kept
    });
    for e in after.iter_mut().flat_map(|a| a.iter_mut()).filter(|e| e.shown.is_none() && !e.pixels.is_empty()) {
        let side = (SIDE * DENSE) as u32;
        e.shown = gpu.add(side, side, &std::mem::take(&mut e.pixels));
        given.extend(e.shown)
    }
}

pub(super) fn view(ui: &mut Ui<'_, crate::Msg>, all: &[Example]) {
    let msg = crate::Msg::Draw;
    if all.is_empty() {
        ui.row("examples", bx().h(28.0).mid().gap(6.0).pad_xy(7.0, 0.0).round(6.0).hover(FIELD), |ui| {
            ui.icon(Icon::ImageAdd, 14.0, INK_MUTED);
            ui.text(t("Example images"), txt(12.0).color(INK_MUTED));
        })
        .tip(t("Up to four images it is drawn after"), "")
        .on_click(msg(Msg::Example));
        return;
    }
    ui.row("examples", bx().fill_w().mid().gap(8.0), |ui| {
        for (i, e) in all.iter().enumerate() {
            let p = e.shown;
            ui.stack(("one", i), bx().size(SIDE, SIDE).enter(Enter::From(0.0, 6.0, 0.0)), |ui| {
                let hot = ui.hot();
                ui.paint("picture", bx().size(SIDE, SIDE), move |c, r| {
                    c.scene.rounded(r, [8.0; 4], FIELD.of(c.light), 0.0, Color::CLEAR);
                    if let Some(p) = p {
                        c.scene.image(r, p, 8.0, 1.0)
                    }
                    c.scene.rounded(r, [8.0; 4], Color::CLEAR, 1.0, LINE.of(c.light));
                    if hot {
                        let b = Rect::new(r.right() - 21.0, r.y + 3.0, 18.0, 18.0);
                        c.scene.rounded(b, [9.0; 4], PANEL.of(c.light), 1.0, EDGE.of(c.light));
                        c.icon(Icon::Close, Rect::new(b.x + 4.0, b.y + 4.0, 10.0, 10.0), INK)
                    }
                });
            })
            .tip(t("Remove this example"), "")
            .on_click(msg(Msg::NoExample(i)));
        }
        if all.len() < MOST {
            ui.row("more", bx().size(SIDE, SIDE).center().round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| _ = ui.icon(Icon::Plus, 14.0, INK_MUTED)).tip(t("Add an example image"), "").on_click(msg(Msg::Example));
        }
    });
}
