// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The word: its seal on the first line, and after it what is sealed, in JSON.
//!
//! ```json
//! { "version": "0.4.1", "packages": { "mac-arm64": { "url": "https://…", "size": 1234, "sha256": "…" } } }
//! ```
use aws_lc_rs::signature::{ED25519, Ed25519KeyPair, KeyPair, UnparsedPublicKey};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use std::cmp::Ordering;

#[derive(Clone, Debug, PartialEq)]
pub struct Package {
    pub url: String,
    pub size: u64,
    /// SHA-256, in small letters.
    pub sum: String,
}
/// A version newer than this one.
#[derive(Clone, Debug, PartialEq)]
pub struct New {
    pub version: String,
    /// None when there is nothing for this kind of computer.
    pub package: Option<Package>,
}
/// What the makers said last.
pub struct Word {
    pub version: String,
    all: Value,
}

impl Word {
    /// None when it is not theirs, or cannot be read.
    pub fn open(bytes: &[u8], key: &str) -> Option<Word> {
        let cut = bytes.iter().position(|b| *b == b'\n')?;
        let seal = STANDARD.decode(bytes[..cut].trim_ascii()).ok()?;
        let key = STANDARD.decode(key.trim()).ok()?;
        let said = &bytes[cut + 1..];
        UnparsedPublicKey::new(&ED25519, key).verify(said, &seal).ok()?;
        let all: Value = serde_json::from_slice(said).ok()?;
        let version = all["version"].as_str().filter(|v| parts(v).is_some())?.to_string();
        Some(Word { version, all })
    }
    pub fn of(&self, kind: &str) -> New {
        let p = &self.all["packages"][kind];
        let package = (|| Some(Package { url: p["url"].as_str()?.into(), size: p["size"].as_u64()?, sum: p["sha256"].as_str()?.to_lowercase() }))();
        New { version: self.version.clone(), package }
    }
}

/// A key to seal with, to be kept out of any repository, and the one that checks, which goes in `release.pub`.
pub fn new_key() -> Option<(String, String)> {
    let key = Ed25519KeyPair::generate().ok()?;
    let own = key.to_pkcs8().ok()?;
    Some((STANDARD.encode(own.as_ref()), STANDARD.encode(key.public_key().as_ref())))
}
pub fn seal(said: &Value, own: &str) -> Option<Vec<u8>> {
    let key = Ed25519KeyPair::from_pkcs8(&STANDARD.decode(own.trim()).ok()?).ok()?;
    let said = said.to_string();
    Some(format!("{}\n{said}", STANDARD.encode(key.sign(said.as_bytes()).as_ref())).into_bytes())
}
pub(crate) fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}

/// `0.4.0-rc.2` is its three numbers, and what comes before the version itself. It becomes the name of a file: nothing
/// else is one.
fn parts(v: &str) -> Option<([u64; 3], Option<&str>)> {
    let (numbers, before) = v.split_once('-').map_or((v, None), |(n, b)| (n, Some(b)));
    if before.is_some_and(|b| b.is_empty() || b.len() > 40 || !b.chars().all(|c| c.is_ascii_alphanumeric() || c == '.')) {
        return None;
    }
    let mut n = numbers.split('.').map(|n| n.parse().ok().filter(|_| n.bytes().all(|b| b.is_ascii_digit())));
    let all = [n.next()??, n.next()??, n.next()??];
    n.next().is_none().then_some((all, before))
}
/// Whether the version `a` comes after `b`.
pub fn is_newer(a: &str, b: &str) -> bool {
    let (Some(a), Some(b)) = (parts(a), parts(b)) else { return false };
    let order = a.0.cmp(&b.0).then_with(|| match (a.1, b.1) {
        (None, None) => Ordering::Equal,
        (None, _) => Ordering::Greater,
        (_, None) => Ordering::Less,
        (Some(a), Some(b)) => {
            // `rc.10` comes after `rc.9`.
            let word = |w: &str| w.parse::<u64>().map_or_else(|_| (1, 0, w.to_string()), |n| (0, n, String::new()));
            a.split('.').map(word).cmp(b.split('.').map(word))
        }
    });
    order == Ordering::Greater
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn versions_have_an_order() {
        for (a, b) in [("0.4.1", "0.4.0"), ("0.10.0", "0.9.9"), ("1.0.0", "1.0.0-rc.3"), ("1.0.0-rc.10", "1.0.0-rc.9"), ("1.0.0-rc.1", "1.0.0-beta.4")] {
            assert!(is_newer(a, b) && !is_newer(b, a) && !is_newer(a, a), "{a} {b}")
        }
        for v in ["", "1", "1.2", "1.2.3.4", "../../1.2.3", "1.2.3-../x", "1.2.3-", "+1.2.3", "v1.2.3"] {
            assert!(!is_newer(v, "0.0.1"), "{v}")
        }
    }

    #[test]
    fn only_what_is_sealed_is_heard() {
        let (own, key) = new_key().unwrap();
        let said = json!({ "version": "0.5.0", "packages": { "mac-arm64": { "url": "https://a/b.zip", "size": 5, "sha256": "AB" } } });
        let word = seal(&said, &own).unwrap();
        let w = Word::open(&word, &key).unwrap();
        assert_eq!(w.of("mac-arm64").package, Some(Package { url: "https://a/b.zip".into(), size: 5, sum: "ab".into() }));
        assert_eq!(w.of("plan9-x64"), New { version: "0.5.0".into(), package: None });
        let other = String::from_utf8(word.clone()).unwrap().replace("0.5.0", "0.6.0");
        assert!(Word::open(other.as_bytes(), &key).is_none(), "changed after");
        assert!(Word::open(&word, &new_key().unwrap().1).is_none(), "another key");
        assert!(Word::open(&word, "").is_none() && Word::open(b"", &key).is_none() && Word::open(b"<html>\n", &key).is_none())
    }
}
