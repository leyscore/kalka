// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! No Kalka made with Electron was ever in a browser.
use crate::keys::Error;
use std::path::{Path, PathBuf};

pub fn folder() -> Option<PathBuf> {
    None
}
pub fn note_for_agents() -> Option<PathBuf> {
    None
}
pub struct Opener;
impl Opener {
    pub fn ask(_: &Path, _: &[&[u8]]) -> Result<Opener, Error> {
        Err(Error::NoStore)
    }
    pub fn open(&self, _: &[u8]) -> Option<String> {
        None
    }
}
