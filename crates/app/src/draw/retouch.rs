// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a drawing service can do to a picture of the document, with the person's own key. A service only makes
//! the pixels: what was not painted is put back here from the picture itself, whatever comes.
use super::service;
use crate::bell::{self, Tone};
use crate::design::retouch::{Area, Picture, put};
use crate::words::say;
use crate::{Kalka, settings, t};
use image::imageops::{FilterType, fast_blur, resize};
use image::{DynamicImage, GrayImage, ImageFormat, Luma, RgbaImage};
use kalka_net::Net;
use std::sync::mpsc::{Receiver, TryRecvError};

#[derive(Clone, Debug)]
pub enum Ask {
    /// Only its subject is left.
    Cut,
    /// More pixels, this many times wider and higher.
    Larger(u8),
    /// What is painted becomes what the words say; with none, what is around it.
    Change(Area, String),
    /// Another picture is drawn after it.
    From,
}
/// About what it costs, and at whom.
pub struct Offer {
    pub price: String,
    pub service: &'static str,
}
pub(super) struct Job {
    doc: u64,
    of: Picture,
    what: &'static str,
    net: Net,
    got: Receiver<super::Drawn>,
}

/// The largest side and the most pixels a picture is enlarged to: beyond, it weighs more than it shows.
const LARGEST: (u32, u32) = (8192, 36_000_000);

/// Who can do it to a picture of this size, the first asked first.
fn who_can(a: &Ask, (w, h): (u32, u32)) -> &'static [&'static str] {
    match a {
        // Recraft takes no smaller and no larger one.
        Ask::Cut if w.min(h) >= 256 && w.max(h) <= 4096 && w * h <= 16_000_000 => &["fal", "recraft"],
        Ask::Cut => &["fal"],
        Ask::Larger(n) => {
            let (w, h) = (w.saturating_mul(*n as u32), h.saturating_mul(*n as u32));
            if w.max(h) <= LARGEST.0 && w.saturating_mul(h) <= LARGEST.1 { &["fal"] } else { &[] }
        }
        Ask::Change(..) => &["fal", "openrouter"],
        Ask::From => &[],
    }
}
/// One the person has a key for; without any, the first, for them to know that it can be done.
fn who(k: &Kalka, of: &Picture, a: &Ask) -> Option<&'static str> {
    if let Ask::From = a {
        return service::who_after(&k.own.prefs.draw_image, |s| k.has_drawer(s)).map_or(Some("openrouter"), |o| Some(o.by));
    }
    let can = who_can(a, of.size);
    can.iter().find(|s| k.has_key(s)).or(can.first()).copied()
}
/// In dollars, from the lists of prices of 26 December 2026: they are only said to be about right.
fn price(k: &Kalka, of: &Picture, a: &Ask, by: &str) -> f32 {
    match a {
        Ask::Cut if by == "recraft" => 0.01,
        Ask::Cut => 0.018,
        Ask::Larger(n) => of.size.0 as f32 * of.size.1 as f32 * (*n as f32).powi(2) * 1e-9,
        Ask::Change(..) => 0.05,
        Ask::From => match service::who_after(&k.own.prefs.draw_image, |s| k.has_drawer(s)).map_or("", |o| o.id) {
            "flux-3-klein" => 0.02,
            "gpt-image-2.6-sunburst" | "seedream-5.5" => 0.065,
            _ => 0.05,
        },
    }
}
/// `None` for what no service can do to this picture.
pub fn offer(k: &Kalka, of: &Picture, a: &Ask) -> Option<Offer> {
    let by = who(k, of, a)?;
    // Up to the next cent: nobody is asked for more than was said.
    let cents = (price(k, of, a, by) * 100.0 - 0.001).ceil().max(1.0);
    Some(Offer { price: format!("${:.2}", cents / 100.0), service: service::service_name(by) })
}

/// The document on screen has a picture at a service: one at a time.
pub fn is_busy(k: &Kalka) -> bool {
    k.draw.retouches.iter().any(|j| j.doc == k.now().care.id)
}

pub fn ask(k: &mut Kalka, of: Picture, a: Ask) {
    let Some(by) = who(k, &of, &a).filter(|_| !is_busy(k)) else { return };
    let name = service::service_name(by);
    let what = match &a {
        Ask::From => "Start from this image",
        Ask::Cut => "Remove background",
        Ask::Larger(_) => "Enlarge",
        Ask::Change(_, words) if words.is_empty() => "Erase",
        Ask::Change(..) => "Change",
    };
    if !k.has_drawer(by) {
        let can = if let Ask::From = a { &["openrouter", "fal"] } else { who_can(&a, of.size) };
        return settings::ask_for_key(k, what, can, false, crate::Msg::Draw(super::Msg::Retouch(Box::new((of, a)))));
    }
    if let Ask::From = a {
        return super::open_after(k, &of.address, of.size);
    }
    let (files, file, at) = (k.now().files.clone(), of.address.trim_start_matches("../").to_string(), k.draw.stand_in.clone());
    let (net, got) = k.drawn(by, move |net, key| {
        let raw = files.read(&file).ok_or_else(bad)?;
        let b = match a {
            Ask::Cut => service::cut(net, by, key, &light(raw)?, &at),
            Ask::Larger(n) => larger(raw, |b, png| service::enlarge(net, key, b, n, png, &at)),
            Ask::Change(area, words) => change(&raw, &area.mask(), by == "openrouter", |p, m, ratio| service::repaint(net, by, key, p, m, ratio, &words, &at)),
            Ask::From => Err(bad()),
        };
        Ok((b?, String::new()))
    });
    k.draw.retouches.push(Job { doc: k.now().care.id, of, what, net, got });
    k.notice = Some(say("{0} is working on the image. It changes in place by itself.", &[&name]))
}

/// Puts what came in the place of the picture.
pub(super) fn follow(k: &mut Kalka) {
    let mut n = 0;
    while n < k.draw.retouches.len() {
        let j = &k.draw.retouches[n];
        let Some(i) = k.tabs.iter().position(|t| t.care.id == j.doc) else {
            k.draw.retouches.remove(n).net.stop();
            continue;
        };
        // Not in the middle of what the person does.
        if k.tabs[i].edit.doc.is_editing() {
            n += 1;
            continue;
        }
        let came = match j.got.try_recv() {
            Err(TryRecvError::Empty) => {
                n += 1;
                continue;
            }
            Err(_) => Err(t("The drawing did not come.").to_string()),
            Ok(r) => r,
        };
        let j = k.draw.retouches.remove(n);
        match came {
            Err(why) => k.say_and_keep(Tone::Wrong, why),
            Ok((bytes, _)) => land(k, i, j, bytes),
        }
    }
}
fn land(k: &mut Kalka, i: usize, j: Job, bytes: Vec<u8>) {
    if put(k, j.doc, &j.of, bytes.clone(), j.what) {
        let done = t(match j.what {
            "Remove background" => "Background removed",
            "Enlarge" => "Image enlarged",
            "Erase" => "Erased from the image",
            _ => "Image changed",
        });
        // Elsewhere, there is nothing on screen to undo.
        return if i == k.tab { bell::done(k, done.into()) } else { k.say_so(Tone::Done, done.into()) };
    }
    // It was paid: it is not lost because the picture went meanwhile.
    let Some((w, h)) = image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format().ok().and_then(|r| r.into_dimensions().ok()) else {
        return k.say_and_keep(Tone::Wrong, t("This file is not an image Kalka can show").into());
    };
    let tab = &mut k.tabs[i];
    let page = tab.edit.doc.pages()[tab.edit.page].id.to_string();
    let a = super::put(tab, &mut kalka_agent::Worker::default(), &page, super::Place::Page, service::Kind::Image, "Image", ("", w, h), bytes);
    tab.edit.tidy();
    if a.failed { k.say_and_keep(Tone::Wrong, a.text) } else { k.say_so(Tone::Hint, t("The image had changed meanwhile. What came is beside it, on the page.").into()) }
}

fn bad() -> String {
    t("This file cannot be read").into()
}
fn written(i: &DynamicImage, as_: ImageFormat) -> Result<Vec<u8>, String> {
    let mut out = std::io::Cursor::new(vec![]);
    match as_ {
        ImageFormat::Jpeg => i.to_rgb8().write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 95)),
        _ => i.write_to(&mut out, as_),
    }
    .map_err(|_| bad())?;
    Ok(out.into_inner())
}
/// The file itself when a service reads it and it is not too heavy.
fn light(raw: Vec<u8>) -> Result<Vec<u8>, String> {
    let known = matches!(image::guess_format(&raw), Ok(ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP));
    if known && raw.len() <= service::MOST_WORKED {
        return Ok(raw);
    }
    let i = image::load_from_memory(&raw).map_err(|_| bad())?;
    let lets_through = is_clear(&i);
    let b = written(&i, if raw.len() > service::MOST_WORKED && !lets_through { ImageFormat::Jpeg } else { ImageFormat::Png })?;
    if b.len() > service::MOST_WORKED { Err(t("This image is too large").into()) } else { Ok(b) }
}
/// Something is seen through it.
fn is_clear(i: &DynamicImage) -> bool {
    i.color().has_alpha() && i.to_rgba8().pixels().any(|p| p.0[3] < 255)
}

/// What enlarges knows nothing of what lets through: that part is enlarged here.
fn larger(raw: Vec<u8>, make: impl FnOnce(&[u8], bool) -> Result<Vec<u8>, String>) -> Result<Vec<u8>, String> {
    let was = image::load_from_memory(&raw).map_err(|_| bad())?;
    let clear = is_clear(&was);
    // A photograph as PNG would weigh tens of megabytes.
    let b = make(&light(raw)?, clear || was.width() * was.height() <= 1 << 18)?;
    if !clear {
        return Ok(b);
    }
    let mut i = image::load_from_memory(&b).map_err(|_| bad())?.into_rgba8();
    let was = was.into_rgba8();
    let alpha = GrayImage::from_fn(was.width(), was.height(), |x, y| Luma([was.get_pixel(x, y).0[3]]));
    let alpha = resize(&alpha, i.width(), i.height(), FilterType::CatmullRom);
    i.pixels_mut().zip(alpha.pixels()).for_each(|(p, a)| p.0[3] = a.0[0]);
    written(&i.into(), ImageFormat::Png)
}

/// The shapes a model is asked for that draws the whole picture again.
const RATIOS: [(&str, f32); 9] = [("1:1", 1.0), ("3:2", 1.5), ("2:3", 2.0 / 3.0), ("4:3", 4.0 / 3.0), ("3:4", 0.75), ("16:9", 16.0 / 9.0), ("9:16", 9.0 / 16.0), ("5:4", 1.25), ("4:5", 0.8)];
/// How long the part that is sent is, at least and at most.
const SENT: (f32, f32) = (768.0, 1536.0);

/// Has only the part around what is painted drawn again: it is sent in a moment, and drawn with all the pixels
/// the model has. Nothing outside of what is painted changes. `shaped`: only some shapes are taken.
fn change(raw: &[u8], mask: &[u8], shaped: bool, make: impl FnOnce(&[u8], &[u8], &str) -> Result<Vec<u8>, String>) -> Result<Vec<u8>, String> {
    let kind = image::guess_format(raw).map_err(|_| bad())?;
    let mut all = image::load_from_memory(raw).map_err(|_| bad())?.into_rgba8();
    let mask = image::load_from_memory(mask).map_err(|_| bad())?.into_luma8();
    if mask.dimensions() != all.dimensions() {
        return Err(bad());
    }
    let (mut from, mut to) = ((u32::MAX, u32::MAX), (0, 0));
    for (x, y, _) in mask.enumerate_pixels().filter(|p| p.2.0[0] > 0) {
        from = (from.0.min(x), from.1.min(y));
        to = (to.0.max(x + 1), to.1.max(y + 1))
    }
    if to.0 == 0 {
        return Err(t("Paint over the image").into());
    }
    let around = ((to.0 - from.0).max(to.1 - from.1) / 2).max(128);
    let (x, y) = (from.0.saturating_sub(around), from.1.saturating_sub(around));
    let (mut w, mut h) = ((to.0 + around).min(all.width()) - x, (to.1 + around).min(all.height()) - y);
    let (mut x, mut y) = (x as i64, y as i64);
    let mut ratio = "";
    if shaped {
        let is = (w as f32 / h as f32).ln();
        let far = |r: &(&str, f32)| (r.1.ln() - is).abs();
        let Some(r) = RATIOS.iter().min_by(|a, b| far(a).total_cmp(&far(b))) else { return Err(bad()) };
        ratio = r.0;
        // Wider or higher on both sides, over the edge of the picture if need be.
        if (w as f32) < h as f32 * r.1 {
            let wider = (h as f32 * r.1).round() as u32;
            (x, w) = (x - ((wider - w) / 2) as i64, wider)
        } else {
            let higher = (w as f32 / r.1).round() as u32;
            (y, h) = (y - ((higher - h) / 2) as i64, higher)
        }
        // Rather true pixels than the last ones again.
        let moved = |v: i64, long: u32, most: u32| if long <= most { v.clamp(0, (most - long) as i64) } else { v };
        (x, y) = (moved(x, w, all.width()), moved(y, h, all.height()))
    }
    let inside = |v: i64, most: u32| v.clamp(0, most as i64 - 1) as u32;
    // Over white: a model that is given nothing draws black there.
    let part = RgbaImage::from_fn(w, h, |i, j| {
        let [r, g, b, a] = all.get_pixel(inside(x + i as i64, all.width()), inside(y + j as i64, all.height())).0;
        let on = |v: u8| ((v as u32 * a as u32 + 255 * (255 - a as u32)) / 255) as u8;
        image::Rgba([on(r), on(g), on(b), 255])
    });
    let painted = GrayImage::from_fn(w, h, |i, j| {
        let (x, y) = (x + i as i64, y + j as i64);
        let is_in = (0..all.width() as i64).contains(&x) && (0..all.height() as i64).contains(&y);
        if is_in { *mask.get_pixel(x as u32, y as u32) } else { Luma([0]) }
    });
    let long = w.max(h) as f32;
    let by = long.clamp(SENT.0, SENT.1) / long;
    let size = |v: u32| ((v as f32 * by).round() as u32).max(1);
    let (sw, sh) = (size(w), size(h));
    let sent = DynamicImage::from(resize(&part, sw, sh, FilterType::CatmullRom)).into_rgb8();
    // Services want it black or white.
    let mut sent_mask = resize(&painted, sw, sh, FilterType::Triangle);
    sent_mask.pixels_mut().for_each(|p| p.0[0] = if p.0[0] > 8 { 255 } else { 0 });
    let new = make(&written(&sent.into(), ImageFormat::Png)?, &written(&sent_mask.into(), ImageFormat::Png)?, ratio)?;
    let new = resize(&image::load_from_memory(&new).map_err(|_| bad())?.into_rgba8(), w, h, FilterType::CatmullRom);
    let edge = faded(&painted);
    for (i, j, p) in new.enumerate_pixels() {
        let v = edge.get_pixel(i, j).0[0] as u32;
        if v == 0 {
            continue;
        }
        // What is painted is inside of the picture.
        let old = all.get_pixel_mut((x + i as i64) as u32, (y + j as i64) as u32);
        for n in 0..3 {
            old.0[n] = ((p.0[n] as u32 * v + old.0[n] as u32 * (255 - v) + 127) / 255) as u8
        }
    }
    // Without loss, for what was not painted to stay as it was; but a large photograph would weigh ten times more.
    let heavy = kind == ImageFormat::Jpeg && all.width() * all.height() > 8_000_000;
    written(&all.into(), if heavy { ImageFormat::Jpeg } else { ImageFormat::Png })
}
/// What is painted, softer towards its edge but never beyond, for the new part not to look cut out.
fn faded(painted: &GrayImage) -> GrayImage {
    let sum = |i: &GrayImage| i.pixels().map(|p| p.0[0] as u64).sum::<u64>();
    let mut soft = fast_blur(painted, 2.0);
    for (s, p) in soft.pixels_mut().zip(painted.pixels()) {
        s.0[0] = (s.0[0].saturating_sub(127) as u32 * 2).min(p.0[0] as u32).min(255) as u8
    }
    // There would be nothing left of a thin line.
    if sum(&soft) * 2 < sum(painted) { painted.clone() } else { soft }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, y| image::Rgba([(x * 7 % 251) as u8, (y * 13 % 241) as u8, ((x ^ y) % 256) as u8, 255]))
    }
    fn png(i: impl Into<DynamicImage>) -> Vec<u8> {
        written(&i.into(), ImageFormat::Png).unwrap()
    }
    fn red(b: &[u8]) -> Vec<u8> {
        let i = image::load_from_memory(b).unwrap();
        png(RgbaImage::from_pixel(i.width() / 2, i.height() / 2, image::Rgba([255, 0, 0, 255])))
    }

    #[test]
    fn only_what_is_painted_changes() {
        // In a corner, so that a shape goes over the edge; and shapes that are taken or not.
        for (size, spot, shaped) in [((900, 300), (700..860, 200..300), true), ((300, 900), (0..40, 0..90), true), ((2000, 1400), (900..1000, 600..700), false)] {
            let was = noise(size.0, size.1);
            let mask = GrayImage::from_fn(size.0, size.1, |x, y| Luma([if spot.0.contains(&x) && spot.1.contains(&y) { 255 } else { 0 }]));
            let made = change(&png(was.clone()), &png(mask.clone()), shaped, |p, m, ratio| {
                let (p, m) = (image::load_from_memory(p).unwrap(), image::load_from_memory(m).unwrap().into_luma8());
                assert_eq!((p.width(), p.height()), m.dimensions());
                assert!(p.width().max(p.height()) as f32 <= SENT.1 && m.pixels().all(|p| [0, 255].contains(&p.0[0])));
                assert_eq!(ratio.is_empty(), !shaped);
                if let Some(r) = RATIOS.iter().find(|r| r.0 == ratio) {
                    assert!((p.width() as f32 / p.height() as f32 - r.1).abs() < 0.01)
                }
                Ok(red(&png(p)))
            });
            let made = image::load_from_memory(&made.unwrap()).unwrap().into_rgba8();
            assert_eq!(made.dimensions(), was.dimensions());
            for (x, y, m) in mask.enumerate_pixels() {
                if m.0[0] == 0 {
                    assert_eq!(made.get_pixel(x, y), was.get_pixel(x, y), "{x} {y}")
                }
            }
            let mid = ((spot.0.start + spot.0.end) / 2, (spot.1.start + spot.1.end) / 2);
            assert_eq!(made.get_pixel(mid.0, mid.1).0, [255, 0, 0, 255])
        }
        // A line of two pixels is not lost at its soft edge.
        let thin = GrayImage::from_fn(200, 200, |_, y| Luma([if (100..102).contains(&y) { 255 } else { 0 }]));
        assert_eq!(faded(&thin), thin)
    }

    #[test]
    fn what_lets_through_still_does_when_larger() {
        let was = RgbaImage::from_fn(60, 40, |x, _| image::Rgba([0, 0, 255, if x < 30 { 0 } else { 255 }]));
        let made = larger(png(was), |b, is_png| {
            assert!(is_png);
            let i = image::load_from_memory(b).unwrap();
            Ok(png(DynamicImage::from(resize(&i.to_rgb8(), 120, 80, FilterType::Triangle))))
        });
        let i = image::load_from_memory(&made.unwrap()).unwrap().into_rgba8();
        assert_eq!((i.dimensions(), i.get_pixel(20, 40).0[3], i.get_pixel(100, 40).0[3]), ((120, 80), 0, 255));
        assert_eq!(who_can(&Ask::Larger(4), (3000, 2000)).len() + who_can(&Ask::Larger(2), (3000, 2000)).len(), 1);
        assert_eq!((who_can(&Ask::Cut, (200, 900)), who_can(&Ask::Cut, (900, 900)).len()), (&["fal"][..], 2))
    }
}
