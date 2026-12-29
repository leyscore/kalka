// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures of paints, on a thread of their own: a file chosen for one, and the copy CSS shows of a
//! picture that is faded or adjusted. The document keeps the first picture with its numbers.
use crate::bell::Tone;
use super::write::{Act, Spot};
use crate::Kalka;
use crate::files::Files;
use image::{DynamicImage, ImageEncoder, ImageFormat, codecs::png};
use kalka_doc::Id;
use kalka_style::Fill;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

/// The longest side of the copy shown while a slider moves.
const QUICK: u32 = 900;
/// The same for the one shown while it is cropped.
pub(super) const WHOLE: u32 = 1600;
const MOST_BYTES: u64 = 200 << 20;

/// A copy to make.
#[derive(Clone, Debug)]
pub struct Copy {
    name: String,
    of: String,
    adjust: [f32; 7],
    opacity: f32,
    quick: bool,
}
enum Job {
    Read(Spot, Vec<Id>, PathBuf),
    Make(Copy, Arc<Files>),
    /// A picture of the document, to be shown over the canvas.
    Open(String, u32, Arc<Files>),
    Measure(String, Arc<Files>),
}
enum Made {
    Read(Spot, Vec<Id>, Result<(String, Vec<u8>, Option<(f32, f32)>), &'static str>),
    Copy(Copy, Option<Vec<u8>>),
    Open(String, u32, Option<Open>),
    Measured(String, Option<(u32, u32)>),
}
/// The pixels of a picture, maybe smaller than it is, and its own size.
pub struct Open {
    pub pixels: image::RgbaImage,
    pub size: (f32, f32),
}

#[derive(Default)]
pub struct Pictures {
    line: Option<(Sender<Job>, Receiver<Made>)>,
    /// A copy is being made: the step of undo stays open for it.
    pub waiting: bool,
    /// A slider is held.
    pub held: bool,
    last_quick: Option<String>,
}

/// The name of a file by what is in it, 40 letters long as those of the official app.
pub(super) fn name_of(parts: &[&[u8]]) -> String {
    let one = |seed: u8| {
        let mut h = DefaultHasher::new();
        (seed, parts).hash(&mut h);
        h.finish()
    };
    format!("{:016x}{:016x}{:08x}", one(0), one(1), one(2) as u32)
}

/// Finds the file of a picture known by its name alone, as when its copy is what shows.
pub fn find(f: &mut Fill, files: &Files) {
    if f.is_bare()
        && let Some(file) = ["png", "jpg", "webp", "gif", "svg", "jpeg", "avif"].iter().map(|end| format!("assets/images/{}.{end}", f.image)).find(|n| files.has(n))
    {
        f.image = format!("../{file}")
    }
}

/// What CSS shows of a picture: itself, or its copy once it is made. What is missing is asked for.
pub fn shown(f: &Fill, files: &Files, quick: bool, ask: &mut Vec<Copy>) -> String {
    let numbers: Vec<u8> = f.adjust.iter().chain([&f.opacity]).flat_map(|n| n.to_bits().to_le_bytes()).collect();
    let name = format!("assets/images/{}.png", name_of(&[f.image.as_bytes(), &numbers, &[quick as u8]]));
    if files.has(&name) {
        return format!("../{name}");
    }
    if !ask.iter().any(|c| c.name == name) && !f.image.is_empty() {
        ask.push(Copy { name, of: f.image.trim_start_matches("../").into(), adjust: f.adjust, opacity: f.opacity, quick })
    }
    f.image.clone()
}

impl Kalka {
    fn pictures(&mut self) -> &Sender<Job> {
        let wake = self.wake.clone();
        &self
            .design
            .pictures
            .line
            .get_or_insert_with(|| {
                let (tell, jobs) = channel();
                let (done, got) = channel();
                kalka_here::line::each(kalka_here::thread::Builder::new(), jobs, move || work(done, wake)).ok();
                (tell, got)
            })
            .0
    }
    /// A file was chosen for a paint.
    pub(crate) fn read_picture(&mut self, x: Spot, p: &Path) {
        let ids = self.in_hand();
        self.pictures().send(Job::Read(x, ids, p.into())).ok();
    }
    /// Makes the copies that a change asked for. The step of undo ends with the last one.
    pub(super) fn make_copies(&mut self, all: Vec<Copy>) {
        let files = self.now().files.clone();
        for c in all {
            self.pictures().send(Job::Make(c, files.clone())).ok();
        }
    }
    pub(super) fn open_picture(&mut self, address: &str, side: u32) {
        let files = self.now().files.clone();
        self.pictures().send(Job::Open(address.into(), side, files)).ok();
    }
    pub(super) fn measure_picture(&mut self, address: &str) {
        let files = self.now().files.clone();
        self.pictures().send(Job::Measure(address.into(), files)).ok();
    }
    pub(crate) fn take_pictures(&mut self) {
        self.take_video();
        let made: Vec<Made> = self.design.pictures.line.as_ref().map(|l| l.1.try_iter().collect()).unwrap_or_default();
        for m in made {
            match m {
                // The document they were for was closed.
                Made::Read(_, _, Ok(_)) | Made::Copy(..) if self.tabs.is_empty() => {}
                Made::Read(_, _, Err(words)) => self.say_so(Tone::Wrong, crate::t(words).into()),
                Made::Read(x, ids, Ok((name, bytes, size))) => {
                    // Something else was picked in between: the picture has no place any more.
                    if self.in_hand() == ids {
                        self.now().files.add(&name, &bytes);
                        self.redesign("Choose image", false, |p| p.act(Act::Image(x, format!("../{name}"), size)))
                    }
                }
                Made::Measured(address, size) if !self.tabs.is_empty() => self.picture_measured(address, size),
                Made::Measured(..) => {}
                Made::Open(address, WHOLE, open) => super::crop::opened(self, &address, open),
                Made::Open(address, _, open) => self.opened_still(&address, open),
                Made::Copy(c, bytes) => {
                    if !self.design.pictures.waiting {
                        continue;
                    }
                    let Some(bytes) = bytes else {
                        // It cannot be adjusted, a drawing for one: it stays as it is.
                        self.design.pictures.waiting = false;
                        self.now_mut().edit.doc.commit();
                        continue;
                    };
                    if c.quick && !self.design.pictures.held {
                        continue;
                    }
                    self.now().files.add(&c.name, &bytes);
                    let held = self.design.pictures.held;
                    if self.now().edit.doc.is_editing() {
                        self.redesign("Adjust image", held, |p| {
                            // The same paints, that find their copy now.
                            p.fills(|_| {})
                        })
                    }
                    if let Some(old) = c.quick.then(|| self.design.pictures.last_quick.replace(c.name.clone())).unwrap_or_else(|| self.design.pictures.last_quick.take()).filter(|o| *o != c.name) {
                        self.now().files.forget(&old)
                    }
                }
            }
        }
    }
}

fn work(done: Sender<Made>, wake: kalka_canvas::Wake) -> impl FnMut(Job, &Receiver<Job>) -> bool {
    // The last picture taken apart: a slider asks for it many times.
    let mut open: Option<(String, bool, image::RgbaImage)> = None;
    move |first, jobs| {
        let mut next = vec![first];
        next.extend(jobs.try_iter());
        // Of the copies made while a slider moves, only the last one matters.
        let last = next.iter().rposition(|j| matches!(j, Job::Make(..))).unwrap_or(0);
        for (i, j) in next.into_iter().enumerate() {
            let made = match j {
                Job::Open(address, side, files) => {
                    let i = files.read(address.trim_start_matches("../")).and_then(|b| image::load_from_memory(&b).ok());
                    let open = i.map(|i| {
                        let size = (i.width() as f32, i.height() as f32);
                        Open { size, pixels: if i.width().max(i.height()) > side { i.thumbnail(side, side) } else { i }.into_rgba8() }
                    });
                    Made::Open(address, side, open)
                }
                Job::Measure(address, files) => {
                    let size = files.read(address.trim_start_matches("../")).and_then(|b| size_of(&b));
                    Made::Measured(address, size)
                }
                Job::Read(x, ids, p) => Made::Read(x, ids, read(&p)),
                Job::Make(c, _) if c.quick && i != last => continue,
                Job::Make(c, files) => {
                    if open.as_ref().is_none_or(|o| (&o.0, o.1) != (&c.of, c.quick)) {
                        open = files.read(&c.of).and_then(|b| image::load_from_memory(&b).ok()).map(|i| {
                            let i = if c.quick && i.width().max(i.height()) > QUICK { i.thumbnail(QUICK, QUICK) } else { i };
                            (c.of.clone(), c.quick, DynamicImage::into_rgba8(i))
                        })
                    }
                    let bytes = open.as_ref().and_then(|o| adjusted(&o.2, &c));
                    if !c.quick {
                        open = None
                    }
                    Made::Copy(c, bytes)
                }
            };
            if done.send(made).is_err() {
                return false;
            }
            wake()
        }
        true
    }
}

/// Reads a picture and gives it the name it has in the document.
fn read(p: &Path) -> Result<(String, Vec<u8>, Option<(f32, f32)>), &'static str> {
    if kalka_here::fs::metadata(p).map_err(|_| "This file cannot be read")?.len() > MOST_BYTES {
        return Err("This image is too large");
    }
    let (name, b) = named(kalka_here::fs::read(p).map_err(|_| "This file cannot be read")?)?;
    let size = size_of(&b);
    Ok((name, b, size.map(|(w, h)| (w as f32, h as f32))))
}
/// How many pixels a picture has, from its first bytes.
pub(super) fn size_of(b: &[u8]) -> Option<(u32, u32)> {
    image::ImageReader::new(std::io::Cursor::new(b)).with_guessed_format().ok()?.into_dimensions().ok()
}
/// The same for a picture that is not in a file.
pub(crate) fn named(b: Vec<u8>) -> Result<(String, Vec<u8>), &'static str> {
    const NOT: &str = "This file is not an image Kalka can show";
    let end = match image::guess_format(&b) {
        Ok(ImageFormat::Png) => "png",
        Ok(ImageFormat::Jpeg) => "jpg",
        Ok(ImageFormat::Gif) => "gif",
        Ok(ImageFormat::WebP) => "webp",
        _ if is_drawing(&b) => "svg",
        _ => return Err(NOT),
    };
    Ok((format!("assets/images/{}.{end}", name_of(&[&b])), b))
}
fn is_drawing(b: &[u8]) -> bool {
    std::str::from_utf8(&b[..b.len().min(4096)]).map_or_else(|e| std::str::from_utf8(&b[..e.valid_up_to()]).unwrap_or(""), |s| s).contains("<svg")
}

fn adjusted(i: &image::RgbaImage, c: &Copy) -> Option<Vec<u8>> {
    let m = table(c.adjust);
    let mut i = i.clone();
    for p in i.pixels_mut() {
        let [r, g, b, a] = p.0.map(f32::from);
        for (k, row) in m.iter().enumerate() {
            p.0[k] = (row[0] * r + row[1] * g + row[2] * b + row[3] * 255.0 + 0.5) as u8
        }
        p.0[3] = (a * c.opacity + 0.5) as u8
    }
    let mut out = vec![];
    png::PngEncoder::new_with_quality(&mut out, png::CompressionType::Fast, png::FilterType::Sub).write_image(&i, i.width(), i.height(), image::ExtendedColorType::Rgba8).ok()?;
    Some(out)
}
/// The seven adjustments as one table: red, green, blue, each from the three and an offset.
fn table(v: [f32; 7]) -> [[f32; 4]; 3] {
    let [exposure, contrast, saturation, temperature, tint, highlights, shadows] = v;
    let light = 2f32.powf(exposure);
    let (warm, pink, dark) = (temperature * 0.2, tint * 0.2, shadows * 0.25);
    let warmth = [1.0 + warm + pink / 4.0, 1.0 - pink, 1.0 - warm + pink / 4.0];
    let bright = 1.0 + highlights * 0.25;
    let spread = 1.0 + contrast;
    let mut m = [[0.0; 4]; 3];
    for (k, row) in m.iter_mut().enumerate() {
        row[k] = light * warmth[k] * (1.0 - dark) * bright * spread;
        row[3] = dark * bright * spread + 0.5 * (1.0 - spread)
    }
    let keep = 1.0 + saturation;
    let grey: [f32; 4] = std::array::from_fn(|c| (0.2126 * m[0][c] + 0.7152 * m[1][c] + 0.0722 * m[2][c]) * (1.0 - keep));
    m.map(|row| std::array::from_fn(|c| grey[c] + row[c] * keep))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adjustments_do_what_they_say() {
        let one = image::RgbaImage::from_pixel(1, 1, image::Rgba([100, 60, 20, 255]));
        let of = |i: usize, v: f32, opacity: f32| {
            let mut adjust = [0.0; 7];
            adjust[i] = v;
            let b = adjusted(&one, &Copy { name: String::new(), of: String::new(), adjust, opacity, quick: false }).unwrap();
            image::load_from_memory(&b).unwrap().into_rgba8().get_pixel(0, 0).0
        };
        assert_eq!(of(0, 0.0, 0.5), [100, 60, 20, 128]);
        assert_eq!(of(0, 1.0, 1.0), [200, 120, 40, 255]);
        let grey = of(2, -1.0, 1.0);
        assert!(grey[0] == grey[1] && grey[1] == grey[2]);
        let warm = of(3, 1.0, 1.0);
        assert!(warm[0] > 100 && warm[2] < 20);
        assert!(is_drawing(b"<?xml version='1.0'?><svg/>") && !is_drawing(b"hello \xff"));
    }
}
