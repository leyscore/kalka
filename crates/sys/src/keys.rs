// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The person's keys and passwords, in the system's own store: the Keychain on a Mac, the Credential
//! Manager on Windows, the Secret Service (GNOME Keyring, KWallet) on Linux. When there is none, the
//! error says so and nothing is kept: a key is never written in a file.
//!
//! The system may ask the person to unlock its store, so these wait: never on the window's thread.
use keyring::{Entry, Error as Theirs};
use std::fmt;

const SERVICE: &str = "Kalka";

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Error {
    /// This computer has no store for keys, or it does not run.
    NoStore,
    /// The person or the system said no.
    Locked,
    /// Longer than the system keeps.
    TooLong,
    Failed(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Error::NoStore if cfg!(target_os = "linux") => write!(f, "This computer has no keyring to keep keys in. Install GNOME Keyring or KWallet, then start Kalka again."),
            Error::NoStore => write!(f, "The system’s store for keys does not answer."),
            Error::Locked => write!(f, "The system’s store for keys is locked."),
            Error::TooLong => write!(f, "This key is too long for the system’s store."),
            Error::Failed(why) => write!(f, "The system’s store for keys failed: {why}"),
        }
    }
}
impl std::error::Error for Error {}

fn of(e: Theirs) -> Error {
    match e {
        Theirs::NoDefaultStore => Error::NoStore,
        Theirs::NoStorageAccess(_) => Error::Locked,
        Theirs::TooLong(..) => Error::TooLong,
        // These two hold what was kept: their words must not go further.
        Theirs::BadEncoding(_) | Theirs::BadDataFormat(..) => Error::Failed("what is kept cannot be read".into()),
        e => Error::Failed(e.to_string()),
    }
}

/// Windows keeps 2,560 bytes under a name, two for a letter: what a sign-in leaves is often longer. It
/// is then in parts, and the first says how many there are.
const MOST: usize = if cfg!(windows) { 1200 } else { usize::MAX };
/// No key starts like that.
const PARTS: &str = "\u{1}parts ";

fn parts(key: &str, most: usize) -> Vec<&str> {
    let (mut all, mut rest) = (vec![], key);
    while rest.len() > most {
        let (part, more) = rest.split_at(rest.floor_char_boundary(most));
        all.push(part);
        rest = more
    }
    all.push(rest);
    all
}
fn count(first: &str) -> usize {
    first.strip_prefix(PARTS).and_then(|n| n.parse().ok()).unwrap_or(0)
}

fn get(name: &str) -> Result<Option<String>, Error> {
    match Entry::new(SERVICE, name).and_then(|e| e.get_password()) {
        Ok(k) => Ok(Some(k)),
        Err(Theirs::NoEntry) => Ok(None),
        Err(e) => Err(of(e)),
    }
}
fn set(name: &str, key: &str) -> Result<(), Error> {
    Entry::new(SERVICE, name).and_then(|e| e.set_password(key)).map_err(of)
}
fn clear(name: &str) -> Result<(), Error> {
    match Entry::new(SERVICE, name).and_then(|e| e.delete_credential()) {
        Ok(()) | Err(Theirs::NoEntry) => Ok(()),
        Err(e) => Err(of(e)),
    }
}

/// The key of this name, if there is one. Names are ours, such as `openai`.
pub fn read(name: &str) -> Result<Option<String>, Error> {
    let Some(first) = get(name)? else { return Ok(None) };
    match count(&first) {
        0 => Ok(Some(first)),
        // One that lost a part is no key.
        n => (0..n).map(|i| get(&format!("{name}/{i}"))).collect(),
    }
}
pub fn write(name: &str, key: &str) -> Result<(), Error> {
    remove(name)?;
    match parts(key, MOST)[..] {
        [one] => set(name, one),
        ref all => {
            // The first last: until then there is no key, rather than a broken one.
            for (i, part) in all.iter().enumerate() {
                set(&format!("{name}/{i}"), part)?
            }
            set(name, &format!("{PARTS}{}", all.len()))
        }
    }
}
/// It is fine when there was none.
pub fn remove(name: &str) -> Result<(), Error> {
    if cfg!(windows) {
        for i in 0..get(name)?.map_or(0, |first| count(&first)) {
            clear(&format!("{name}/{i}"))?
        }
    }
    clear(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `KALKA_KEYS=1 cargo test -p kalka-sys keys`, where a store runs: it writes in the person's own.
    #[test]
    fn a_key_is_kept_and_forgotten() {
        if std::env::var("KALKA_KEYS").is_err() {
            return;
        }
        let name = format!("test-{}", std::process::id());
        assert_eq!(read(&name), Ok(None));
        write(&name, "ké-1").unwrap();
        write(&name, "ké-2").unwrap();
        assert_eq!(read(&name).unwrap().as_deref(), Some("ké-2"));
        remove(&name).unwrap();
        remove(&name).unwrap();
        assert_eq!(read(&name), Ok(None))
    }

    #[test]
    fn a_long_key_is_kept_in_parts() {
        assert_eq!(parts("abcdé", 2), ["ab", "cd", "é"]);
        assert_eq!((parts("", 2), parts("ab", 2)), (vec![""], vec!["ab"]));
        assert_eq!((count("\u{1}parts 3"), count("sk-1")), (3, 0))
    }

    #[test]
    fn what_was_kept_is_not_in_an_error() {
        assert!(!of(Theirs::BadEncoding(b"sk-123".into())).to_string().contains("sk"));
        assert!(!format!("{:?}", of(Theirs::BadEncoding(b"sk-123".into()))).contains("115"))
    }
}
