// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A video in the picker: the clip chosen, the frame that stands for it, and the part of it that plays.
//! The document keeps the whole clip, which stays open in `kalka-page` while its picker is.
use crate::bell::Tone;
use super::bits::*;
use super::pictures::{self, Open};
use super::write::{Act, Spot};
use super::{Msg as Panel, Pop};
use crate::{Kalka, shell, t};
use image::{DynamicImage, ImageFormat, RgbaImage, codecs::jpeg::JpegEncoder};
use kalka_clip::{Frame, LARGEST, News, Projector};
use kalka_gfx::{Gpu, Picture};
use kalka_style::value::show;
use kalka_style::video::clip_files;
use kalka_style::{Fill, Kind, Playback};
use kalka_ui::theme::*;
use kalka_ui::{Act as Hand, Icon, Rect, bx, txt};
use std::path::Path;
use std::sync::mpsc::{Receiver, channel};

/// The longest side of the preview.
const SIDE: u32 = 448;
/// Times go by tenths of a second.
const STEP: f32 = 0.1;
const MOST_BYTES: u64 = 500 << 20;

#[derive(Clone, Debug)]
pub enum Msg {
    Choose(Spot),
    /// Looks through the clip, from 0 to 1.
    Look(f32),
    /// Makes the frame looked at the one that stands for the clip.
    Keep(Spot),
    /// Moves the nearer end of the part that plays, from 0 to 1.
    Trim(f32, Hand),
    Play(Playback),
}

/// What the preview of the picker shows.
#[derive(Clone, PartialEq, Debug)]
enum Sight {
    /// The picture at this address.
    Still(u64, String),
    /// The frame of the clip that this was the number of.
    Frame(u32),
}
/// A clip open to be looked through.
struct Looked {
    tab: u64,
    clip: String,
    run: Projector,
    news: Receiver<News>,
    /// In seconds: 0 when it cannot be read, nothing until that is known.
    long: Option<f32>,
    came: Option<Frame>,
    /// The frame asked for to stand for the clip, and the paint it is for.
    keep: Option<(u32, Spot)>,
}
type File = (String, Vec<u8>);
/// A video read from a file, and its first frame.
pub(crate) struct Brought {
    pub clip: File,
    pub poster: File,
    pub size: (u32, u32),
}
/// A clip, unless it stays the same, and its poster.
type Taken = Result<(Option<File>, File), &'static str>;

#[derive(Default)]
pub struct Reel {
    on: Option<Looked>,
    /// A clip or a poster on its way, for this paint of these layers.
    taking: Option<(u64, Spot, Vec<kalka_doc::Id>, Receiver<Taken>)>,
    /// The time looked at.
    at: Option<f32>,
    /// While an end is held: whether it is the last one, and where both are.
    held: Option<(bool, f32, f32)>,
    asked: Option<Sight>,
    shown: Option<(Sight, Picture)>,
    still: Option<(String, Open)>,
}

const UNREAD: &str = "This video cannot be read";

/// A frame as a file of the document: a PNG when it lets something through.
fn poster(f: Frame) -> Result<File, &'static str> {
    let clear = f.pixels.as_chunks::<4>().0.iter().any(|p| p[3] < 255);
    let i = DynamicImage::from(RgbaImage::from_raw(f.width, f.height, f.pixels).ok_or(UNREAD)?);
    let mut out = std::io::Cursor::new(vec![]);
    if clear { i.write_to(&mut out, ImageFormat::Png) } else { i.into_rgb8().write_with_encoder(JpegEncoder::new_with_quality(&mut out, 90)) }.map_err(|_| UNREAD)?;
    pictures::named(out.into_inner())
}
/// Reads a video: not for the window's thread.
pub(crate) fn bring(p: &Path) -> Result<Brought, &'static str> {
    const NOT: &str = "This file cannot be read";
    if kalka_here::fs::metadata(p).map_err(|_| NOT)?.len() > MOST_BYTES {
        return Err("This video is too large");
    }
    let b = kalka_here::fs::read(p).map_err(|_| NOT)?;
    let (_, end) = kalka_clip::kind_of(&b).ok_or("This file is not a video Kalka can play")?;
    let program = kalka_clip::program().ok_or("This computer has nothing that plays videos")?;
    let name = format!("assets/images/{}.{end}", pictures::name_of(&[&b]));
    let (_, first) = kalka_clip::first(Some(program), b.clone()).ok_or(UNREAD)?;
    Ok(Brought { clip: (name, b), size: (first.width, first.height), poster: poster(first)? })
}
/// The name a paint knows a clip by, from its file.
pub(crate) fn clip_name(file: &str) -> Option<&str> {
    Path::new(file).file_stem()?.to_str()
}

/// The paint the picker shows, when it is a picture or a video.
fn picked(k: &Kalka) -> Option<(Spot, Fill)> {
    let Some(shell::Pop::Design(Pop::Paint(x))) = k.pop else { return None };
    let f = k.design.hand().seen.as_ref()?.paint(x)?;
    f.kind.is_media().then_some((x, f))
}
fn looked<'a>(k: &'a Kalka, f: &Fill) -> Option<&'a Looked> {
    k.design.reel.on.as_ref().filter(|l| l.tab == k.now().care.id && Some(&*l.clip) == f.clip())
}
/// Shows another moment of the clip.
fn look(k: &mut Kalka, at: f32) {
    let r = &mut k.design.reel;
    r.at = Some(at);
    if let Some(l) = &mut r.on {
        // What was asked before may never come.
        l.keep = None;
        l.run.look(at, SIDE);
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Choose(x) => k.ask_video(x),
        Msg::Look(to) => {
            let long = k.design.reel.on.as_ref().and_then(|l| l.long).unwrap_or(0.0);
            look(k, tenth(to * long))
        }
        Msg::Keep(x) => {
            let Some(at) = k.design.reel.at else { return };
            if let Some(l) = &mut k.design.reel.on {
                l.keep = Some((l.run.look(at, LARGEST), x))
            }
        }
        Msg::Trim(to, act) => trim(k, to, act),
        Msg::Play(p) => play(k, "Change video playback", p),
    }
}
fn play(k: &mut Kalka, label: &str, to: Playback) {
    k.redesign(label, false, |p| {
        for id in p.ids.clone() {
            to.give(&mut p.e.doc, id)
        }
    })
}
fn taking(k: &mut Kalka, x: Spot, told: Receiver<Taken>) {
    k.design.reel.taking = Some((k.now().care.id, x, k.in_hand(), told))
}
fn tenth(x: f32) -> f32 {
    (x / STEP).round() * STEP
}
fn playback(k: &Kalka) -> Playback {
    k.in_hand().first().map_or(Playback::default(), |i| Playback::of(&k.now().edit.doc, *i))
}
fn trim(k: &mut Kalka, to: f32, act: Hand) {
    let Some(long) = k.design.reel.on.as_ref().and_then(|l| l.long).filter(|l| *l > 0.0) else { return };
    let at = to * long;
    if act == Hand::Down {
        let p = playback(k);
        let (from, to) = p.part(long);
        // Of two ends in one place, the one that can go there.
        let last = (at - to).abs() < (at - from).abs() || (at > to && from == to);
        k.design.reel.held = Some((last, from, to))
    }
    let Some((last, from, to)) = &mut k.design.reel.held else { return };
    if *last {
        *to = tenth(at).clamp((*from + STEP).min(long), long)
    } else {
        *from = tenth(at).clamp(0.0, (*to - STEP).max(0.0))
    }
    let at = if *last { *to } else { *from };
    if k.design.reel.at != Some(at) {
        look(k, at)
    }
    if act == Hand::Up
        && let Some((_, from, to)) = k.design.reel.held.take()
    {
        // An end at the clip's own plays to it.
        let to = (to < long - STEP / 2.0).then_some(to);
        let p = playback(k);
        if (p.from, p.to) != (from, to) {
            play(k, "Trim video", Playback { from, to, ..p })
        }
    }
}

impl Kalka {
    /// A file was chosen for a paint.
    pub(crate) fn read_video(&mut self, x: Spot, p: &Path) {
        let p = p.to_path_buf();
        let told = self.apart(move || bring(&p).map(|b| (Some(b.clip), b.poster)));
        taking(self, x, told)
    }
    /// Takes what the threads have read.
    pub(super) fn take_video(&mut self) {
        self.hear_clip();
        let Some(got) = self.design.reel.taking.as_ref().and_then(|t| t.3.try_recv().ok()) else { return };
        let Some((tab, x, ids, _)) = self.design.reel.taking.take() else { return };
        match got {
            Err(words) => self.say_so(Tone::Wrong, t(words).into()),
            // Something else was picked in between: it has no place any more.
            Ok(_) if self.now().care.id != tab || self.in_hand() != ids => {}
            Ok((clip, (poster, still))) => {
                let files = &self.now().files;
                files.add(&poster, &still);
                if let Some((name, b)) = &clip {
                    files.add(name, b)
                }
                let name = clip.as_ref().and_then(|c| clip_name(&c.0)).map(str::to_string);
                let label = if name.is_some() { "Choose video" } else { "Poster frame" };
                self.redesign(label, false, |p| p.act(Act::Video(x, name, format!("../{poster}"))));
                self.design.reel.at = None
            }
        }
    }
    fn hear_clip(&mut self) {
        let Some(l) = &mut self.design.reel.on else { return };
        let mut kept = None;
        for n in l.news.try_iter() {
            match n {
                News::Ready { seconds, .. } => l.long = Some(seconds),
                News::Frame(f) if l.keep.is_some_and(|k| k.0 == f.ask) => kept = l.keep.take().zip(Some(f)),
                News::Frame(f) => l.came = Some(f),
                News::End(_) => {}
                News::Bad => (l.long, l.keep) = (Some(0.0), None),
            }
        }
        if let Some(((_, x), f)) = kept {
            let told = self.apart(move || Ok((None, poster(f)?)));
            taking(self, x, told)
        }
    }
    pub(super) fn opened_still(&mut self, address: &str, open: Option<Open>) {
        if let Some(o) = open {
            self.design.reel.still = Some((address.into(), o))
        }
    }
    /// Before each frame: the preview of the picker, and the frames of its clip.
    pub(crate) fn follow_reel(&mut self, gpu: &mut Gpu) {
        let of = picked(self).map(|p| p.1);
        let Some(f) = of else {
            let r = &mut self.design.reel;
            if let Some((_, p)) = r.shown.take() {
                gpu.free(p)
            }
            (r.on, r.asked, r.at, r.held, r.still) = (None, None, None, None, None);
            return;
        };
        let tab = self.now().care.id;
        if looked(self, &f).is_none() {
            self.design.reel.at = None;
            self.design.reel.on = f.clip().map(str::to_string).map(|clip| {
                let (files, wake, name) = (self.now().files.clone(), self.waker(), clip.clone());
                let (tell, news) = channel();
                let run = Projector::open(kalka_clip::program(), move || clip_files(&name).find_map(|n| files.read(&n)), move |n| {
                    // Nobody listens once the picker is closed.
                    if tell.send(n).is_ok() {
                        wake()
                    }
                });
                Looked { tab, clip, run, news, long: None, came: None, keep: None }
            })
        }
        let r = &mut self.design.reel;
        if r.at.is_some() {
            // The last frame stays until the next one is there.
            if let Some(c) = r.on.as_mut().and_then(|l| l.came.take())
                && let Some(p) = gpu.add(c.width, c.height, &c.pixels)
                && let Some((_, old)) = r.shown.replace((Sight::Frame(c.ask), p))
            {
                gpu.free(old)
            }
            return;
        }
        let want = (!f.image.is_empty()).then(|| Sight::Still(tab, f.image.clone()));
        let r = &mut self.design.reel;
        let is = r.shown.as_ref().map(|s| &s.0);
        if want.as_ref() == is {
            return;
        }
        let ready = match &want {
            Some(Sight::Still(_, a)) => r.still.as_ref().filter(|s| s.0 == *a).map(|s| (s.1.pixels.width(), s.1.pixels.height(), s.1.pixels.as_raw())),
            _ => None,
        };
        if want.is_none() || ready.is_some() {
            let new = ready.and_then(|(w, h, b)| gpu.add(w, h, b));
            if let Some((_, p)) = std::mem::replace(&mut r.shown, want.zip(new)) {
                gpu.free(p)
            }
        } else if r.asked != want {
            if let Some(Sight::Still(_, a)) = &want {
                let a = a.clone();
                self.open_picture(&a, SIDE)
            }
            self.design.reel.asked = want
        }
    }
}

/// The picture of the paint, or the frame looked at.
pub fn preview(ui: &mut U, c: Cards) {
    let Some((_, p)) = &c.k.design.reel.shown else { return };
    let p = *p;
    ui.paint("preview", bx().fill_w().h(126.0).round(6.0).bg(FIELD).clip(), move |s, r| {
        let k = (r.w / p.w as f32).min(r.h / p.h as f32);
        let (w, h) = (p.w as f32 * k, p.h as f32 * k);
        s.scene.image(Rect::new(r.x + (r.w - w) / 2.0, r.y + (r.h - h) / 2.0, w, h), p, 0.0, 1.0)
    });
}
fn say(m: Msg) -> crate::Msg {
    msg(Panel::Reel(m))
}

pub fn clip(ui: &mut U, c: Cards, x: Spot, f: &Fill) {
    let r = &c.k.design.reel;
    let busy = r.taking.is_some() || r.on.as_ref().is_some_and(|l| l.keep.is_some());
    let play = playback(c.k);
    match looked(c.k, f).map(|l| l.long) {
        Some(Some(long)) if long > 0.0 => {
            let (from, to) = r.held.map_or(play.part(long), |h| (h.1, h.2));
            track(ui, "Trim", vec![from / long, to / long], format!("{} – {} s", show(from, 1), show(to, 1)), |at, act| Some(Msg::Trim(at, act)));
            let at = r.at.unwrap_or(0.0);
            track(ui, "Poster frame", vec![at / long], format!("{} s", show(at, 1)), |at, _| Some(Msg::Look(at)));
            if r.at.is_some() && !busy {
                long_button(ui, "keep", None, "Use this frame", say(Msg::Keep(x)))
            }
        }
        None | Some(None) if f.clip().is_some() => {
            ui.text(t("Reading the video…"), txt(13.0).color(INK_MUTED));
        }
        Some(Some(_)) => {
            ui.text(t(UNREAD), txt(13.0).color(INK_MUTED));
        }
        _ => {}
    }
    if busy {
        ui.row("busy", bx().fill_w().h(28.0).center(), |ui| {
            ui.text(t("Reading the video…"), txt(13.0).color(INK_MUTED));
        });
    } else {
        long_button(ui, "choose", Some(Icon::Video), if f.clip().is_some() { "Replace video" } else { "Choose video" }, say(Msg::Choose(x)))
    }
}
pub fn playing(ui: &mut U, c: Cards) {
    let p = playback(c.k);
    ui.text(t("Playback"), txt(13.0).color(INK_MUTED));
    let all = [("Autoplay", p.autoplay, Playback { autoplay: !p.autoplay, ..p }), ("Loop", p.again, Playback { again: !p.again, ..p }), ("Muted", p.muted, Playback { muted: !p.muted, ..p }), ("Show controls", p.controls, Playback { controls: !p.controls, ..p })];
    ui.col("playing", bx().fill_w(), |ui| {
        for (name, on, to) in all {
            ui.check(name, t(name), on, say(Msg::Play(to)));
        }
    });
}
pub fn long_button(ui: &mut U, key: &'static str, icon: Option<Icon>, words: &'static str, does: crate::Msg) {
    ui.row(key, bx().fill_w().h(28.0).center().gap(6.0).round(6.0).border(EDGE).hover(FIELD), |ui| {
        if let Some(i) = icon {
            ui.icon(i, 14.0, INK_MUTED);
        }
        ui.text(t(words), txt(13.0));
    })
    .on_click(does);
}
/// A name, a bar with one knob or two, and what they say.
fn track(ui: &mut U, name: &'static str, at: Vec<f32>, says: String, tell: impl Fn(f32, Hand) -> Option<Msg> + 'static) {
    ui.row(name, bx().fill_w().h(28.0).mid(), |ui| {
        ui.row("name", bx().w(92.0), |ui| {
            ui.text(t(name), txt(13.0).color(INK_MUTED));
        });
        ui.paint("bar", bx().w(76.0).h(28.0), move |p, r| {
            let y = r.y + 14.0;
            let to = |v: f32| r.x + 6.0 + v.clamp(0.0, 1.0) * (r.w - 12.0);
            p.round(Rect::new(r.x, y - 2.0, r.w, 4.0), 2.0, FIELD_HOVER);
            let first = if at.len() > 1 { to(at[0]) } else { r.x };
            p.fill(Rect::between((first, y - 2.0), (to(at[at.len() - 1]), y + 2.0)), ACCENT);
            for v in &at {
                p.round(Rect::new(to(*v) - 6.0, y - 6.0, 12.0, 12.0), 6.0, kalka_ui::Ink::WHITE)
            }
        })
        .on_pointer(move |p| matches!(p.act, Hand::Down | Hand::Drag | Hand::Up).then(|| tell(((p.x - 6.0) / (p.rect.w - 12.0).max(1.0)).clamp(0.0, 1.0), p.act)).flatten().map(say));
        ui.text(says, txt(13.0).right().fill());
    });
}

/// Whether the picker offers a video for this paint.
pub fn offers(x: Spot, f: &Fill) -> bool {
    x.list == super::write::List::Fills || f.kind == Kind::Video
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_video_is_taken() {
        let p = std::env::temp_dir().join(format!("kalka-not-a-video-{}", kalka_here::run_number()));
        kalka_here::fs::write(&p, b"GIF89a").unwrap();
        assert_eq!(bring(&p).err(), Some("This file is not a video Kalka can play"));
        kalka_here::fs::remove_file(&p).unwrap();
        assert!(bring(&p).is_err())
    }

    #[test]
    fn a_poster_keeps_what_shows_through() {
        let f = |a| Frame { ask: 0, at: 0.0, width: 2, height: 1, pixels: vec![9, 9, 9, 255, 9, 9, 9, a] };
        assert!(poster(f(255)).unwrap().0.ends_with(".jpg") && poster(f(100)).unwrap().0.ends_with(".png"))
    }
}
