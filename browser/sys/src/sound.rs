// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The demo is silent.
use std::time::Duration;

pub struct Sound;
impl Sound {
    pub fn play(_: &'static [u8], _: u32) -> Sound {
        Sound
    }
}
pub struct Player;
impl Player {
    pub fn start(_: impl FnMut(&mut [[f32; 2]], u32, Duration) + Send + 'static) -> Player {
        Player
    }
}
