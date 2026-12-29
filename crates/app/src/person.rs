// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A person as the app shows them: a photo, or the pixel creature of their seed; a colour; and a name.
//! The same seed gives the same creature, colour and name in every Kalka.
use crate::Kalka;
use kalka_gfx::Gpu;
use kalka_prefs::Disk;
use kalka_ui::{Color, Ink, Painter, Picture, Rect, Ui, bx};
use std::hash::{BuildHasher, Hasher};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

/// What a person's cursor and creature take.
const COLORS: [u32; 8] = [0xf54236ff, 0x2196f2ff, 0x4db04fff, 0xffc208ff, 0x9c26b0ff, 0xff5721ff, 0x00bdd4ff, 0xe81f63ff];
const SHADES: [&str; 16] = ["Amber", "Azure", "Coral", "Cobalt", "Copper", "Crimson", "Indigo", "Ivory", "Jade", "Lilac", "Olive", "Ruby", "Saffron", "Scarlet", "Teal", "Violet"];
const ANIMALS: [&str; 16] = ["Badger", "Crane", "Dolphin", "Falcon", "Fox", "Gecko", "Heron", "Ibis", "Koala", "Lynx", "Marten", "Otter", "Panda", "Puffin", "Raven", "Wombat"];

/// FNV-1a.
fn hash(parts: &[&str]) -> u32 {
    parts.iter().flat_map(|s| s.bytes()).fold(0x811c9dc5, |h, b| (h ^ b as u32).wrapping_mul(0x01000193))
}

/// Milliseconds since 1970.
pub(crate) fn clock() -> i64 {
    kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// A seed nobody has, and its colour.
pub fn fresh() -> (String, u32) {
    // Each launch gives the standard library other random keys.
    let seed = format!("{:016x}", std::hash::RandomState::new().build_hasher().finish());
    let color = hash(&[&seed]) % 8;
    (seed, color)
}

/// Those of someone with an account, the same in every browser.
pub fn of_account(id: &str) -> (String, u32) {
    (id.into(), hash(&[id]) % 8)
}

/// One of the colours people have.
pub fn color(n: u32) -> Ink {
    Ink::same(COLORS[n as usize % 8])
}

/// The colour of someone known by their name only.
pub fn color_of(name: &str) -> Ink {
    Ink::same(COLORS[hash(&[name]) as usize % 8])
}

/// What someone goes by until they say their name: "Teal Fox".
fn guest_name(seed: &str) -> String {
    let h = hash(&["name", seed]) as usize;
    format!("{} {}", SHADES[h % 16], ANIMALS[h / 16 % 16])
}

/// The 8 rows of a creature, one bit a pixel, the left one highest. Its right side mirrors the left one.
fn creature(seed: &str) -> [u8; 8] {
    let mut state = hash(&[seed]);
    // Mulberry32: a number from 0 to 1.
    let mut next = || {
        state = state.wrapping_add(0x6d2b79f5);
        let mut n = (state ^ state >> 15).wrapping_mul(state | 1);
        n ^= n.wrapping_add((n ^ n >> 7).wrapping_mul(n | 61));
        (n ^ n >> 14) as f64 / 4294967296.0
    };
    std::array::from_fn(|row| {
        let half = (0..4).fold(0u8, |bits, col| {
            let on = match (row, col) {
                // The eyes are always open, in a face that is always there.
                (3, 2) => false,
                (2..=4, 1..) => true,
                _ => next() < 0.55,
            };
            bits << 1 | on as u8
        });
        half << 4 | half.reverse_bits() >> 4
    })
}

pub fn paint_creature(p: &mut Painter, r: Rect, seed: &str, color: Ink) {
    // On whole pixels, so that no line shows between two of them.
    let scale = p.scene.scale;
    let at = |v: f32| (v * scale).round() / scale;
    for (y, bits) in creature(seed).into_iter().enumerate() {
        let (top, bottom) = (at(r.y + r.h * y as f32 / 8.0), at(r.y + r.h * (y + 1) as f32 / 8.0));
        let mut x = 0;
        while x < 8 {
            let run = (bits << x).leading_ones() as usize;
            if run > 0 {
                let (left, right) = (at(r.x + r.w * x as f32 / 8.0), at(r.x + r.w * (x + run) as f32 / 8.0));
                p.fill(Rect::new(left, top, right - left, bottom - top), color)
            }
            x += run.max(1)
        }
    }
}

/// Someone's round picture: their creature on a tint of its colour.
pub fn face<M>(ui: &mut Ui<'_, M>, seed: &str, color: Ink, side: f32) {
    let seed = seed.to_string();
    ui.paint("face", bx().size(side, side), move |p, r| {
        p.round(r, side / 2.0, color.fade(0.16));
        paint_creature(p, r.grown(-side / 10.0), &seed, color)
    });
}

/// A colour dark enough for white words on it.
pub fn readable(c: Ink) -> Ink {
    let mut c = c.dark;
    let light = |c: Color| {
        let part = |shift: u32| {
            let v = (c.0 >> shift & 255) as f32 / 255.0;
            if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
        };
        0.2126 * part(24) + 0.7152 * part(16) + 0.0722 * part(8)
    };
    while 1.05 / (light(c) + 0.05) < 4.5 {
        let darker = |shift: u32| ((c.0 >> shift & 255) * 19 / 20) << shift;
        c = Color(darker(24) | darker(16) | darker(8) | 255)
    }
    c.into()
}

impl Kalka {
    /// What they go by until they choose a name: the one of their account, else one made up.
    pub(crate) fn guest_name(&self) -> String {
        let known = self.own.prefs.account.name.trim();
        if known.is_empty() { guest_name(&self.own.prefs.seed) } else { known.into() }
    }
    /// The name of the person using the app.
    pub fn my_name(&self) -> String {
        let n = self.own.prefs.name.trim();
        if n.is_empty() { self.guest_name() } else { n.into() }
    }
    pub fn my_color(&self) -> Ink {
        color(self.own.prefs.color)
    }
    /// Their picture.
    pub(crate) fn my_face<M>(&self, ui: &mut Ui<'_, M>, side: f32) {
        match self.photo.shown {
            Some(p) => {
                ui.image("face", bx().size(side, side), p, side / 2.0);
            }
            None => face(ui, &self.own.prefs.seed, self.my_color(), side),
        }
    }
}

const FILE: &str = "photo.png";
/// The side of the picture that is kept.
const SIDE: u32 = 256;

type Pixels = Result<Vec<u8>, &'static str>;

/// The person's own picture, read and cut on another thread.
pub struct Photo {
    shown: Option<Picture>,
    /// What replaces it at the next frame: pixels, or nothing at all.
    next: Option<Option<Vec<u8>>>,
    /// Why the last picture could not be used, in English.
    pub problem: Option<&'static str>,
    tell: Sender<Pixels>,
    done: Receiver<Pixels>,
    wake: Arc<dyn Fn() + Send + Sync>,
}

impl Photo {
    pub fn new(wake: Arc<dyn Fn() + Send + Sync>) -> Photo {
        let (tell, done) = channel();
        Photo { shown: None, next: None, problem: None, tell, done, wake }
    }
    fn work(&self, f: impl FnOnce() -> Option<Pixels> + Send + 'static) {
        let (tell, wake) = (self.tell.clone(), self.wake.clone());
        kalka_here::thread::spawn(move || {
            if let Some(p) = f() {
                let _ = tell.send(p);
                wake()
            }
        });
    }
    /// Reads the one that was kept.
    pub fn load(&self, disk: &Disk) {
        let disk = disk.clone();
        self.work(move || square(&disk.read(FILE)?, SIDE).ok().map(Ok))
    }
    /// Takes the middle of a picture, and keeps it.
    pub fn take(&mut self, path: PathBuf, disk: Disk) {
        self.take_from(move || kalka_here::fs::read(path).map_err(|_| "Kalka cannot open this picture."), disk)
    }
    /// The same with what this gives.
    pub fn take_from(&mut self, bytes: impl FnOnce() -> Pixels + Send + 'static, disk: Disk) {
        self.problem = None;
        self.work(move || {
            Some(bytes().and_then(|b| square(&b, SIDE)).inspect(|p| {
                let mut png = vec![];
                if image::write_buffer_with_format(&mut std::io::Cursor::new(&mut png), p, SIDE, SIDE, image::ColorType::Rgba8, image::ImageFormat::Png).is_ok() {
                    disk.write(FILE, png)
                }
            }))
        })
    }
    pub fn forget(&mut self, disk: &Disk) {
        self.problem = None;
        self.next = Some(None);
        disk.remove(FILE)
    }
    pub fn is_some(&self) -> bool {
        self.shown.is_some()
    }
    /// Reads what the thread did.
    pub fn follow(&mut self) {
        for p in self.done.try_iter() {
            match p {
                Ok(p) => self.next = Some(Some(p)),
                Err(e) => self.problem = Some(e),
            }
        }
    }
    /// Gives the card what changed.
    pub fn give(&mut self, gpu: &mut Gpu) {
        self.follow();
        if let Some(n) = self.next.take() {
            if let Some(old) = self.shown.take() {
                gpu.free(old)
            }
            self.shown = n.and_then(|p| gpu.add(SIDE, SIDE, &p))
        }
    }
}

/// A picture, upright.
pub(crate) fn decode(bytes: &[u8]) -> Result<image::DynamicImage, &'static str> {
    let no = "Choose a PNG, JPEG, GIF or WebP picture.";
    let mut r = image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().map_err(|_| no)?;
    let mut most = image::Limits::default();
    (most.max_image_width, most.max_image_height) = (Some(20_000), Some(20_000));
    r.limits(most);
    let mut d = r.into_decoder().map_err(|_| no)?;
    // A phone's picture lies on its side, and says so.
    let turned = image::ImageDecoder::orientation(&mut d).unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut i = image::DynamicImage::from_decoder(d).map_err(|_| "This picture is damaged or too large.")?;
    i.apply_orientation(turned);
    Ok(i)
}
/// The middle of a picture, this wide and high.
pub(crate) fn square(bytes: &[u8], side: u32) -> Pixels {
    Ok(decode(bytes)?.resize_to_fill(side, side, image::imageops::FilterType::Triangle).into_rgba8().into_raw())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_creature_has_a_face_and_two_same_sides() {
        for n in 0..200 {
            let c = creature(&n.to_string());
            assert!(c.iter().all(|r| *r == r.reverse_bits()));
            assert_eq!((c[2] & 0x7e, c[3] & 0x7e, c[4] & 0x7e), (0x7e, 0b0101_1010, 0x7e))
        }
        assert_ne!(creature("a"), creature("b"));
        assert_ne!(fresh().0, fresh().0);
    }

    #[test]
    fn names_are_two_words() {
        assert!((0..500).all(|n| guest_name(&n.to_string()).split(' ').count() == 2))
    }

    #[test]
    fn white_words_are_read_on_every_colour() {
        assert_ne!(readable(Ink::same(0xffc208ff)), Ink::same(0xffc208ff));
        assert_eq!(readable(Ink::same(0x9c26b0ff)), Ink::same(0x9c26b0ff));
    }

    #[test]
    fn a_photo_is_cut_in_its_middle() {
        let wide = image::RgbaImage::from_fn(600, 200, |x, _| image::Rgba(if (200..400).contains(&x) { [255, 0, 0, 255] } else { [0, 0, 255, 255] }));
        let mut png = vec![];
        wide.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let p = square(&png, SIDE).unwrap();
        assert_eq!(p.len(), (SIDE * SIDE * 4) as usize);
        assert_eq!(&p[p.len() / 2 + 512..][..4], [255, 0, 0, 255]);
        assert!(square(b"not a picture", SIDE).is_err());
    }
}
