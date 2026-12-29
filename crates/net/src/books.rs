// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The libraries of components a team keeps in its bucket: a folder each, with a file for each version, which
//! never changes once it is there. They are `.kalka` files, which the official app does not read.
use crate::store::{SILENCE, good};
use crate::{Bucket, Net, Refused, Verb};

const FOLDER: &str = "kalka_storage/libraries/";
const KALKA: &str = ".kalka";
/// The largest version that is read.
const MOST: usize = 128 << 20;

impl Bucket {
    /// The versions there are: the id of a library, and that of the version.
    pub fn books(&self, net: &Net) -> Result<Vec<(String, String)>, Refused> {
        Ok(self.files(net, FOLDER)?.iter().filter_map(|f| read(&f.key)).collect())
    }
    /// The file of a version.
    pub fn book(&self, net: &Net, library: &str, version: &str) -> Result<Vec<u8>, Refused> {
        good(net.send(self.ask(Verb::GET, &key(library, version)?, &[], vec![]))?)?.bytes(MOST).map_err(Into::into)
    }
    /// Keeps a version. One that is there already stays as it is.
    pub fn keep_book(&self, net: &Net, library: &str, version: &str, file: Vec<u8>) -> Result<(), Refused> {
        let key = key(library, version)?;
        let mut a = net.send(self.ask(Verb::PUT, &key, &[], file.clone()).header("if-none-match", "*"))?;
        // Some services do not know how to be careful.
        if matches!(a.status(), 400 | 501) {
            if net.send(self.ask(Verb::HEAD, &key, &[], vec![]).silence(SILENCE))?.status() == 200 {
                return Ok(());
            }
            a = net.send(self.ask(Verb::PUT, &key, &[], file))?
        }
        if a.status() == 412 { Ok(()) } else { good(a).map(drop) }
    }
}

/// Letters, digits, dots and dashes: a name that is a file's anywhere.
fn is_name(s: &str) -> bool {
    s.len() <= 128 && s.starts_with(|c: char| c.is_ascii_alphanumeric()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
}
fn key(library: &str, version: &str) -> Result<String, Refused> {
    if is_name(library) && is_name(version) { Ok(format!("{FOLDER}{library}/{version}{KALKA}")) } else { Err(Refused::NotThere) }
}
fn read(key: &str) -> Option<(String, String)> {
    let (library, version) = key.strip_prefix(FOLDER)?.strip_suffix(KALKA)?.split_once('/')?;
    (is_name(library) && is_name(version)).then(|| (library.into(), version.into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_versions_of_libraries_have_a_place() {
        let k = key("our-buttons", "2026.1").unwrap();
        assert_eq!(read(&k), Some(("our-buttons".into(), "2026.1".into())));
        for bad in ["", "..", ".x", "a/b", "a b", "é", "a\\b", "a:b"] {
            assert!(key(bad, "1").is_err() && key("a", bad).is_err() && read(&format!("{FOLDER}a/{bad}{KALKA}")).is_none(), "{bad}")
        }
        assert!(read("kalka_storage/canvases/a/b.kalka").is_none())
    }
}
