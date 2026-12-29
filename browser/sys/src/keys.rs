// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A demo keeps no key.
use std::fmt;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Error {
    NoStore,
    Locked,
    TooLong,
    Failed(String),
}
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "A browser has no store for keys.")
    }
}
impl std::error::Error for Error {}

pub fn read(_: &str) -> Result<Option<String>, Error> {
    Ok(None)
}
pub fn write(_: &str, _: &str) -> Result<(), Error> {
    Err(Error::NoStore)
}
pub fn remove(_: &str) -> Result<(), Error> {
    Ok(())
}
