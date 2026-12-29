// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures one after the other as a film: MP4 (H.264), WebM (VP8) and GIF. Sound goes with the first two, already
//! packed. Everything is said here, with no program or library of the computer, so that a film is the same everywhere
//! and there is always one.
//! What does not move costs almost nothing.
mod boxes;
mod cavlc;
mod h264;
mod moving;
mod planes;
mod vp8;
mod vp8_tables;

pub use boxes::Sound;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Mp4,
    Webm,
    Gif,
}
/// How near a film is to its pictures, against how much it weighs.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Quality {
    Light,
    /// Nothing is seen of what is lost.
    #[default]
    Good,
    /// For who works on the film again. A GIF has no more than the one before.
    Best,
}
/// A picture that needs no other comes this often in MP4 and WebM, in seconds.
const WHOLE: u32 = 4;
/// The longest side of a picture.
pub const LARGEST: u32 = 4096;

enum Pictures {
    Mp4(h264::Pictures),
    Webm(vp8::Pictures),
    Gif(Box<moving::Pictures>),
}
pub struct Film {
    said: boxes::Said,
    to: Pictures,
    pictures: Vec<u8>,
    ends: boxes::Ends,
    sound: Option<Sound>,
}
impl Film {
    /// `None` for a size or a pace that no film has. In MP4 and WebM both sides must be even, as [`Film::even`] says.
    pub fn new(kind: Kind, w: u32, h: u32, fps: u32, q: Quality) -> Option<Film> {
        if !(2..=LARGEST).contains(&w) || !(2..=LARGEST).contains(&h) || !(1..=if kind == Kind::Gif { 50 } else { 60 }).contains(&fps) || kind != Kind::Gif && (w | h) & 1 != 0 {
            return None;
        }
        let (x, y) = (w as usize, h as usize);
        let to = match kind {
            Kind::Mp4 => Pictures::Mp4(h264::Pictures::new(x, y, fps, q)),
            Kind::Webm => Pictures::Webm(vp8::Pictures::new(x, y, fps, q)),
            Kind::Gif => Pictures::Gif(Box::new(moving::Pictures::new(x, y, fps, q))),
        };
        Some(Film { said: boxes::Said { w, h, fps }, to, pictures: vec![], ends: vec![], sound: None })
    }
    /// A GIF that plays one time, rather than over and over. Before its first picture.
    pub fn once(&mut self) {
        if let Pictures::Gif(p) = &mut self.to {
            p.once = true
        }
    }
    /// How many pictures of a film need no other: those weigh far more.
    pub fn wholes(kind: Kind, fps: u32, count: u32) -> u32 {
        if kind == Kind::Gif { count.min(1) } else { count.div_ceil(WHOLE * fps.max(1)) }
    }
    /// The size a film can have that is nearest to one, below.
    pub fn even(kind: Kind, side: u32) -> u32 {
        if kind == Kind::Gif { side } else { side & !1 }
    }
    /// The next picture, four bytes a pixel. What it lets through is not looked at.
    pub fn add(&mut self, rgba: &[u8]) {
        if rgba.len() != self.said.w as usize * self.said.h as usize * 4 {
            return;
        }
        let (bytes, whole) = match &mut self.to {
            Pictures::Mp4(p) => p.add(rgba),
            Pictures::Webm(p) => p.add(rgba),
            Pictures::Gif(p) => return p.add(rgba),
        };
        self.pictures.extend(bytes);
        self.ends.push((self.pictures.len(), whole))
    }
    /// What is heard with the pictures, from the first one. A GIF has none.
    pub fn hear(&mut self, s: Sound) {
        self.sound = Some(s).filter(|s| !s.packets.is_empty())
    }
    /// The file, or none when it has no picture.
    pub fn end(self) -> Option<Vec<u8>> {
        match self.to {
            Pictures::Gif(p) => p.end(),
            _ if self.ends.is_empty() => None,
            Pictures::Mp4(p) => Some(boxes::mp4(&self.said, &p.about(), &self.pictures, &self.ends, self.sound.as_ref())),
            Pictures::Webm(_) => Some(boxes::webm(&self.said, &self.pictures, &self.ends, self.sound.as_ref())),
        }
    }
}
pub(crate) fn threads() -> usize {
    kalka_here::thread::available_parallelism().map_or(1, |n| n.get()).min(8)
}
