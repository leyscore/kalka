// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The sounds of a film. They are read whole, whatever their file is, and are then all alike: 48 000 moments a
//! second, a left and a right. `aac` and `opus` pack what is heard for the videos.
pub mod aac;
mod aac_tables;
pub mod opus;
mod read;

pub use read::{Failed, read};

/// How many moments a second has.
pub const RATE: u32 = 48_000;
/// What goes on longer is cut there, in seconds.
pub const LONGEST: u32 = 20 * 60;
/// How many heights of a wave a second has.
pub const WAVES: u32 = 100;

pub struct Pcm {
    pub all: Vec<[i16; 2]>,
}
impl Pcm {
    /// In milliseconds.
    pub fn long(&self) -> u32 {
        (self.all.len() as u64 * 1000 / u64::from(RATE)) as u32
    }
    /// Both sides at a moment, between two when it is not whole. Nothing outside of it.
    pub fn at(&self, moment: f64) -> [f32; 2] {
        if moment < 0.0 {
            return [0.0; 2];
        }
        let (i, part) = (moment as usize, moment.fract() as f32);
        let one = |i: usize| self.all.get(i).map_or([0.0; 2], |s| s.map(|v| f32::from(v) / 32768.0));
        let (a, b) = (one(i), one(i + 1));
        [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]
    }
    /// How loud each hundredth of a second is, for a drawing of it: 255 is as loud as it can be.
    pub fn wave(&self) -> Vec<u8> {
        self.all.chunks((RATE / WAVES) as usize).map(|c| (c.iter().flatten().map(|v| v.unsigned_abs()).max().unwrap_or(0) >> 7).min(255) as u8).collect()
    }
}
