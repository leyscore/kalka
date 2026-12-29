// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A newer Kalka: found, fetched, checked, and put in the place of the one that runs.
//!
//! One small file, the word, says which version is the last and where its packages are. It is sealed with a key only
//! the makers of Kalka have, and says the sum of each package: whoever holds the place it comes from can give nothing
//! else. An older version is never taken, sealed or not.
//!
//! The new app is unpacked beside the old one, on the same disk, so that putting it in place is only renaming. What
//! goes wrong leaves the old one where it was.
//!
//! Everything here waits: call it from a thread of your own.
mod place;
mod word;

pub use place::Place;
pub use word::{New, Word, is_newer, new_key, seal};

use kalka_net::{Ask, Net};
use sha2::{Digest, Sha256};
use std::fmt;
use std::io::{Read, Seek, SeekFrom, Write};
use std::sync::atomic::{AtomicU64, Ordering};

/// Where the word is, for the Kalka that is given to people: with the packages, in the latest version of all.
pub const FEED: &str = "https://github.com/leyscore/kalka/releases/latest/download/kalka-update.txt";
/// What checks its seal. Empty in a copy built by anyone else, and in a trial: those do not look.
pub const KEY: &str = if option_env!("KALKA_TRIAL").is_some() { "" } else { include_str!("../release.pub") };
/// The page where a version is had by hand.
pub const PAGE: &str = "https://kalka.design/download";

const WORD_MOST: usize = 64 * 1024;
/// More than any package of ours, so that a full disk is not the way a mistake is found.
const PACKAGE_MOST: u64 = 1 << 30;

/// Why there is no new version in place.
#[derive(Debug)]
pub enum Why {
    Net(kalka_net::Error),
    /// The word, or a package, is not what was sealed.
    Seal,
    /// The app is where this person cannot write, or where the system runs a copy of it.
    Locked,
    /// Another window is at it.
    Busy,
    Disk(std::io::Error),
}
impl fmt::Display for Why {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Why::Net(e) => write!(f, "{e}"),
            Why::Seal => write!(f, "The new version is not the one its makers sealed."),
            Why::Locked => write!(f, "Kalka cannot be replaced where it is."),
            Why::Busy => write!(f, "Another window of Kalka is fetching it."),
            Why::Disk(e) => write!(f, "{e}"),
        }
    }
}
impl std::error::Error for Why {}
impl From<std::io::Error> for Why {
    fn from(e: std::io::Error) -> Why {
        match e.downcast::<kalka_net::Error>() {
            Ok(e) => Why::Net(e),
            Err(e) => Why::Disk(e),
        }
    }
}

/// The package of this computer, as the word names it: `mac-arm64`. An app in one file has its own: `linux-x64-image`.
pub fn kind() -> String {
    let system = match std::env::consts::OS {
        "macos" => "mac",
        o => o,
    };
    let chip = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        o => o,
    };
    format!("{system}-{chip}{}", if place::image().is_some() { "-image" } else { "" })
}

/// What starts this app again: the program, or the one file it is in, whose inside goes away with the app.
pub fn program() -> Option<std::path::PathBuf> {
    place::image().or_else(|| std::env::current_exe().ok())
}

/// Asks what the last version is. None when it is this one, an older one, or when nothing was ever said there.
pub fn look(net: &Net, feed: &str, key: &str, now: &str) -> Result<Option<New>, Why> {
    let answer = net.send(Ask::get(feed)).map_err(Why::Net)?;
    if answer.status() == 404 {
        return Ok(None);
    }
    let bytes = answer.good().and_then(|a| a.bytes(WORD_MOST)).map_err(Why::Net)?;
    let word = Word::open(&bytes, key).ok_or(Why::Seal)?;
    Ok(is_newer(&word.version, now).then(|| word.of(&kind())))
}

/// Brings the package beside the app and unpacks it there. `done` says how many bytes came.
pub fn fetch(net: &Net, new: &New, place: &Place, done: &AtomicU64) -> Result<(), Why> {
    let p = new.package.as_ref().ok_or(Why::Locked)?;
    if p.size > PACKAGE_MOST {
        return Err(Why::Seal);
    }
    let room = place.room()?;
    if place.waits().as_deref() == Some(&*new.version) {
        return Ok(());
    }
    room.empty()?;
    let mut to = room.package()?;
    let mut from = net.send(Ask::get(&p.url)).and_then(|a| a.good()).map_err(Why::Net)?;
    let (mut sum, mut came, mut some) = (Sha256::new(), 0, vec![0; 256 * 1024]);
    loop {
        let n = from.read(&mut some)?;
        if n == 0 {
            break;
        }
        came += n as u64;
        if came > p.size {
            return Err(Why::Seal);
        }
        sum.update(&some[..n]);
        to.write_all(&some[..n])?;
        done.store(came, Ordering::Relaxed)
    }
    if came != p.size || word::hex(&sum.finalize()) != p.sum {
        return Err(Why::Seal);
    }
    to.seek(SeekFrom::Start(0))?;
    if let Place::Image(_) = place { room.keep(&mut to, &new.version) } else { room.unpack(&mut to, &new.version) }
}
