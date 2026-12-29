// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! No microphone.
use std::sync::Arc;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Trouble {
    NoMic,
    Refused,
}
pub struct Mic;
impl Mic {
    pub fn listen(wake: Arc<dyn Fn() + Send + Sync>) -> Mic {
        wake();
        Mic
    }
    pub fn of(_: &[f32], _: u32) -> Mic {
        Mic
    }
    pub fn trouble(&self) -> Option<Trouble> {
        Some(Trouble::NoMic)
    }
    pub fn is_on(&self) -> bool {
        false
    }
    pub fn level(&self) -> f32 {
        0.0
    }
    pub fn is_full(&self) -> bool {
        false
    }
    pub fn far(&self) -> usize {
        0
    }
    pub fn since(&self, _: usize) -> (Vec<i16>, u32) {
        (vec![], 16_000)
    }
    pub fn seconds(&self, _: usize) -> f32 {
        0.0
    }
    pub fn hear(&self, _: &[f32], _: u32) {}
    pub fn end(self) -> Result<Vec<u8>, Trouble> {
        Err(Trouble::NoMic)
    }
    pub fn end_in(self, _: &[usize]) -> Result<Vec<Option<Vec<u8>>>, Trouble> {
        Err(Trouble::NoMic)
    }
}
