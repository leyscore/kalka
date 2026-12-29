// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! No dictation.
use std::sync::mpsc::Receiver;

#[derive(Clone, PartialEq, Debug)]
pub enum Why {
    Refused,
    Missing,
    Broken(String),
}
pub type Sound = (Vec<i16>, u32);

pub fn offers(_: &str) -> bool {
    false
}
pub fn hear(_: &str, _: &Receiver<Sound>, _: &mut dyn FnMut(&str) -> bool) -> Result<(), Why> {
    Err(Why::Missing)
}
