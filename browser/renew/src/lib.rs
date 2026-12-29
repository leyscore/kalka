// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What stands for `kalka-renew` in a browser: the page is always the last version, and nothing is ever put in its place.
use kalka_net::Net;
use std::fmt;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;

pub const FEED: &str = "";
pub const KEY: &str = "";
pub const PAGE: &str = "https://kalka.design/download";

#[derive(Debug)]
pub enum Why {
    Net(kalka_net::Error),
    Seal,
    Locked,
    Busy,
    Disk(io::Error),
}
impl fmt::Display for Why {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "Kalka cannot be replaced where it is.")
    }
}
impl std::error::Error for Why {}

#[derive(Clone, Debug, PartialEq)]
pub struct Package {
    pub url: String,
    pub size: u64,
    pub sum: String,
}
#[derive(Clone, Debug, PartialEq)]
pub struct New {
    pub version: String,
    pub package: Option<Package>,
}

/// Never made.
#[derive(Clone, Debug, PartialEq)]
pub enum Place {}
impl Place {
    pub fn of_this_app() -> Option<Place> {
        None
    }
    pub fn waits(&self) -> Option<String> {
        match *self {}
    }
    pub fn tidy(&self, _: &str) -> Option<String> {
        match *self {}
    }
    pub fn put(&self) -> Result<(), Why> {
        match *self {}
    }
    pub fn open(&self) -> io::Result<()> {
        match *self {}
    }
}

pub fn kind() -> String {
    "browser".into()
}
pub fn program() -> Option<PathBuf> {
    None
}
pub fn is_newer(_: &str, _: &str) -> bool {
    false
}
pub fn look(_: &Net, _: &str, _: &str, _: &str) -> Result<Option<New>, Why> {
    Ok(None)
}
pub fn fetch(_: &Net, _: &New, _: &Place, _: &AtomicU64) -> Result<(), Why> {
    Err(Why::Locked)
}
