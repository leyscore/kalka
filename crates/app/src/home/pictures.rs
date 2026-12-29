// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pictures that go to the AI with what the person asks: chosen, or let go on the field.
use crate::bell::Tone;
use crate::{Kalka, feel, t};
use kalka_gfx::Gpu;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Float, Icon, Picture, Ui, bx};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, TryRecvError};
use kalka_here::Instant;
use std::time::Duration;

/// More than this at once is no help to a model.
const MOST: usize = 8;
/// What the services take: no longer side, no heavier file. Anything beyond is made smaller.
const SIDE: u32 = 2000;
const WEIGHT: usize = 3_500_000;
/// The side of a small one, in the field, and in pixels.
const SMALL: f32 = 56.0;
const SMALL_PX: u32 = 112;
/// Between two of them.
const GAP: f32 = 8.0;
/// One that was taken off is still seen while it fades.
const FADES: Duration = Duration::from_millis(500);

struct Read {
    bytes: Vec<u8>,
    small: Vec<u8>,
}
struct One {
    /// What tells it from the others, from the moment it was asked for.
    number: u64,
    bytes: Vec<u8>,
    small: Vec<u8>,
    shown: Option<Picture>,
}

#[derive(Default)]
pub struct Pictures {
    all: Vec<One>,
    coming: Vec<(u64, Receiver<Result<Read, &'static str>>)>,
    asked: u64,
    /// The person sent their words before the last one was read.
    pub then_send: bool,
    /// The card can forget these.
    gone: Vec<(Instant, Picture)>,
}

impl Pictures {
    pub fn is_empty(&self) -> bool {
        self.all.is_empty()
    }
    pub fn len(&self) -> usize {
        self.all.len()
    }
    /// They are on their way to the field.
    pub fn are_coming(&self) -> bool {
        !self.coming.is_empty()
    }
    fn wait_for(&mut self, told: Receiver<Result<Read, &'static str>>) {
        self.asked += 1;
        self.coming.push((self.asked, told))
    }
    pub fn remove(&mut self, i: usize) {
        if i < self.all.len() {
            self.gone.extend(self.all.remove(i).shown.map(|p| (Instant::now(), p)))
        }
    }
    /// All of them, for the one who sends them.
    pub fn take(&mut self) -> Vec<Vec<u8>> {
        let all = std::mem::take(&mut self.all);
        self.gone.extend(all.iter().filter_map(|o| Some((Instant::now(), o.shown?))));
        all.into_iter().map(|o| o.bytes).collect()
    }
    pub fn give(&mut self, gpu: &mut Gpu) {
        self.gone.retain(|(since, p)| {
            let seen = since.elapsed() < FADES;
            if !seen {
                gpu.free(*p)
            }
            seen
        });
        for o in self.all.iter_mut().filter(|o| o.shown.is_none() && !o.small.is_empty()) {
            o.shown = gpu.add(SMALL_PX, SMALL_PX, &std::mem::take(&mut o.small))
        }
    }
}

/// The pictures of the field that is on screen: that of Home, or that of the chat.
fn here(k: &mut Kalka) -> &mut Pictures {
    if k.is_home() { &mut k.home.pictures } else { &mut k.agents.pictures }
}
/// Whether a file is a picture a model can look at, by its name.
pub(crate) fn is_one(p: &Path) -> bool {
    p.extension().is_some_and(|e| crate::files::PICTURES.iter().any(|k| e.eq_ignore_ascii_case(k)))
}

pub(crate) fn add(k: &mut Kalka, paths: Vec<PathBuf>) {
    for p in paths {
        if is_full(k) {
            return;
        }
        let told = k.apart(move || kalka_here::fs::read(p).map_err(|_| "Kalka cannot open this picture.").and_then(read));
        here(k).wait_for(told)
    }
}
/// What was pasted in the field when it is no words: files, given to `files`, or a picture.
pub(crate) fn paste(k: &mut Kalka, cx: &mut kalka_ui::Cx, files: impl FnOnce(Vec<PathBuf>) -> crate::Msg) {
    let copied = cx.pasted_files();
    if !copied.is_empty() {
        return kalka_ui::App::update(k, files(copied), cx);
    }
    let Some((w, h, pixels)) = cx.pasted_picture() else { return };
    if is_full(k) {
        return;
    }
    let told = k.apart(move || image::RgbaImage::from_raw(w, h, pixels).ok_or("This picture is damaged or too large.").and_then(|i| fit(i.into(), None)));
    here(k).wait_for(told)
}
/// There is no room for one more, and the person is told.
fn is_full(k: &mut Kalka) -> bool {
    let there = here(k);
    let full = there.all.len() + there.coming.len() >= MOST;
    if full {
        k.notice = Some(t("Up to 8 pictures at a time.").into())
    }
    full
}
pub(super) fn woken(k: &mut Kalka) {
    arrived(k, |k| &mut k.home.pictures, super::prompt::send);
    arrived(k, |k| &mut k.agents.pictures, crate::agent::chat::send_typed)
}
fn arrived(k: &mut Kalka, of: fn(&mut Kalka) -> &mut Pictures, send: fn(&mut Kalka)) {
    let p = of(k);
    let mut problem = None;
    p.coming.retain(|(number, c)| match c.try_recv() {
        Ok(Ok(r)) => {
            p.all.push(One { number: *number, bytes: r.bytes, small: r.small, shown: None });
            false
        }
        Ok(Err(e)) => {
            problem = Some(e);
            false
        }
        Err(TryRecvError::Empty) => true,
        Err(TryRecvError::Disconnected) => {
            problem = Some("This picture is damaged or too large.");
            false
        }
    });
    if let Some(e) = problem {
        // They may not want to ask without it.
        of(k).then_send = false;
        k.say_so(Tone::Wrong, t(e).into())
    }
    if of(k).then_send && !of(k).are_coming() {
        send(k)
    }
}

/// A picture as a service takes it. Slow: not on the window's thread.
pub(crate) fn fitted(bytes: Vec<u8>) -> Option<Vec<u8>> {
    read(bytes).ok().map(|r| r.bytes)
}
fn read(bytes: Vec<u8>) -> Result<Read, &'static str> {
    fit(crate::person::decode(&bytes)?, Some(bytes))
}
/// A picture as a service takes it, and small for the field. `bytes`: the file it comes from, when it has one.
fn fit(i: image::DynamicImage, bytes: Option<Vec<u8>>) -> Result<Read, &'static str> {
    let small = i.resize_to_fill(SMALL_PX, SMALL_PX, image::imageops::FilterType::Triangle).into_rgba8().into_raw();
    if let Some(bytes) = bytes.filter(|b| i.width().max(i.height()) <= SIDE && b.len() <= WEIGHT) {
        return Ok(Read { bytes, small });
    }
    let i = if i.width().max(i.height()) > SIDE { i.resize(SIDE, SIDE, image::imageops::FilterType::Triangle) } else { i };
    let mut out = vec![];
    if i.color().has_alpha() {
        let _ = i.write_to(&mut Cursor::new(&mut out), image::ImageFormat::Png);
    }
    // A photo is far lighter this way.
    if out.is_empty() || out.len() > WEIGHT {
        out.clear();
        let to = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85);
        i.to_rgb8().write_with_encoder(to).map_err(|_| "This picture is damaged or too large.")?
    }
    Ok(Read { bytes: out, small })
}

/// The pictures that go with the words, each with a way to take it off. `side`: how far they are from the edge.
/// The field makes room for them; each lands in the place kept for it while it was read.
pub(crate) fn view(p: &Pictures, ui: &mut Ui<'_, crate::Msg>, side: f32, off: fn(usize) -> crate::Msg) {
    let id = ui.id();
    ui.watch(id);
    let across = ui.was_at(id).map_or(1.0, |r| ((r.w - 2.0 * side + GAP) / (SMALL + GAP)).floor().max(1.0));
    let (n, top) = (p.all.len() + p.coming.len(), side.min(14.0));
    let rows = (n as f32 / across).ceil();
    feel::room(ui, "pictures", if n == 0 { 0.0 } else { top + rows * (SMALL + GAP) - GAP }, |ui| {
        ui.row("all", bx().fill_w().gap(GAP).wrap(GAP).pads(side, top, side, 0.0), |ui| {
            for (i, o) in p.all.iter().enumerate() {
                ui.stack(o.number, place(), |ui| {
                    let hot = ui.hot();
                    if let Some(p) = o.shown {
                        let w = SMALL * (0.55 + 0.45 * feel::soft(feel::comes(ui, "lands", 0.0, 0.28)));
                        ui.image("picture", bx().size(w, w).float(Float::At((SMALL - w) / 2.0, (SMALL - w) / 2.0)), p, 8.0);
                    }
                    if hot {
                        let at = Float::At(SMALL - 24.0, 4.0);
                        ui.row("off", bx().size(20.0, 20.0).center().round(10.0).bg(Ink::same(0x000000b0)).float(at).enter(Enter::Pop), |ui| {
                            ui.icon(Icon::Close, 12.0, Ink::WHITE);
                        })
                        .on_click(off(i))
                        .tip(t("Remove"), "");
                    }
                });
            }
            for (number, _) in &p.coming {
                ui.stack(*number, place(), |ui| {
                    // It breathes until the picture is there.
                    let s = ui.since("waits");
                    if s.is_some() {
                        ui.again_in(1.0 / 60.0)
                    }
                    let s = s.map_or(0.5, |s| 0.5 - 0.5 * (s * 5.0).cos());
                    ui.rect("breath", bx().size(SMALL, SMALL).round(8.0).bg(FIELD_HOVER.toward(ACCENT_TEXT, 0.18 * s)));
                });
            }
        });
    })
}
fn place() -> kalka_ui::Bx {
    bx().size(SMALL, SMALL).round(8.0).bg(FIELD_HOVER).enter(Enter::Pop).settles()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_large_picture_is_made_smaller() {
        let png = |w, h| {
            let i = image::RgbImage::from_fn(w, h, |x, y| image::Rgb([(x * 7 ^ y * 13) as u8, (x * y) as u8, 9]));
            let mut out = vec![];
            i.write_to(&mut Cursor::new(&mut out), image::ImageFormat::Png).unwrap();
            out
        };
        let small = png(300, 200);
        assert_eq!(read(small.clone()).unwrap().bytes, small, "as it was");
        let r = read(png(4000, 1000)).unwrap();
        let i = image::load_from_memory(&r.bytes).unwrap();
        assert_eq!((i.width(), i.height(), r.small.len()), (2000, 500, (SMALL_PX * SMALL_PX * 4) as usize));
        assert!(r.bytes.len() < WEIGHT && read(b"not one".to_vec()).is_err())
    }

    /// What was copied in another app: words, or a picture.
    struct Copied(Option<&'static str>);
    impl kalka_ui::Clipboard for Copied {
        fn read(&mut self) -> Option<String> {
            self.0.map(String::from)
        }
        fn write(&mut self, _: &str) {}
        fn picture(&mut self) -> Option<(u32, u32, Vec<u8>)> {
            Some((2, 2, [200, 30, 40, 255].repeat(4)))
        }
    }

    #[test]
    fn a_picture_is_pasted_with_what_is_asked() {
        use kalka_ui::{Harness, Key, Mods};
        let mut h = Harness::new(Kalka::new(std::sync::Arc::new(|| {})), 1280.0, 900.0);
        // The field has the keyboard as Home opens. Words stay words, whatever comes with them.
        h.host.set_clipboard(Box::new(Copied(Some("like this"))));
        h.key(Key::Char('v'), Mods::CMD);
        assert!(h.sees("like this") && !h.app.home.pictures.are_coming());
        h.host.set_clipboard(Box::new(Copied(None)));
        h.key(Key::Char('v'), Mods::CMD);
        h.until(|k| k.home.pictures.len() == 1);
        assert!(h.sees("like this"));
        let sent = h.app.home.pictures.take().remove(0);
        assert_eq!(image::load_from_memory(&sent).unwrap().to_rgba8().get_pixel(1, 1).0, [200, 30, 40, 255])
    }
}
