// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The code of a room: who has it can come in, and nobody else can tell what is said to meet there.
use aws_lc_rs::{aead, digest, rand};
use std::fmt;

/// Letters and figures that are not taken for one another when read aloud.
const LETTERS: &[u8; 32] = b"abcdefghjkmnpqrstuvwxyz023456789";
const LONG: usize = 24;

/// 120 bits by chance: nobody finds one by trying.
#[derive(Clone, PartialEq, Eq)]
pub struct Code(String);

impl Code {
    pub fn new() -> Code {
        Code(some::<LONG>().iter().map(|b| char::from(LETTERS[usize::from(b % 32)])).collect())
    }
    /// The code in what someone pasted: alone, or at the end of a `kalka://join?room=` address.
    pub fn read(typed: &str) -> Option<Code> {
        let s = typed.trim();
        let s = s.split_once("room=").map_or(s, |p| p.1);
        let s: String = s.split(['&', '#']).next()?.chars().filter(|c| *c != '-').map(|c| c.to_ascii_lowercase()).collect();
        (s.len() == LONG && s.bytes().all(|b| LETTERS.contains(&b))).then_some(Code(s))
    }
    fn sum(&self, what: &str) -> digest::Digest {
        digest::digest(&digest::SHA256, format!("kalka room {what} {}", self.0).as_bytes())
    }
    /// Where those who have the code meet. It does not tell the code.
    pub(crate) fn place(&self) -> String {
        self.sum("place").as_ref()[..16].iter().map(|b| format!("{b:02x}")).collect()
    }
    pub(crate) fn key(&self) -> Key {
        // The sum is as long as a key: this cannot fail.
        Key(aead::LessSafeKey::new(aead::UnboundKey::new(&aead::CHACHA20_POLY1305, self.sum("key").as_ref()).expect("a key of 32 bytes")))
    }
}
impl Default for Code {
    fn default() -> Code {
        Code::new()
    }
}
/// In groups, to be read aloud.
impl fmt::Display for Code {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for (i, c) in self.0.chars().enumerate() {
            if i > 0 && i % 6 == 0 {
                f.write_str("-")?
            }
            write!(f, "{c}")?
        }
        Ok(())
    }
}
/// It opens the room: never whole in a log.
impl fmt::Debug for Code {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Code(…)")
    }
}

pub(crate) struct Key(aead::LessSafeKey);
impl Key {
    pub fn close(&self, what: &[u8]) -> Vec<u8> {
        let nonce = some::<12>();
        let mut b = what.to_vec();
        if self.0.seal_in_place_append_tag(aead::Nonce::assume_unique_for_key(nonce), aead::Aad::empty(), &mut b).is_err() {
            return vec![];
        }
        [&nonce[..], &b].concat()
    }
    /// `None` for what someone without the code sent.
    pub fn open(&self, b: &[u8]) -> Option<Vec<u8>> {
        let (nonce, b) = b.split_first_chunk::<12>()?;
        let mut b = b.to_vec();
        let n = self.0.open_in_place(aead::Nonce::assume_unique_for_key(*nonce), aead::Aad::empty(), &mut b).ok()?.len();
        b.truncate(n);
        Some(b)
    }
}

/// Bytes by chance, from the system.
pub(crate) fn some<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    // A computer without any chance cannot be safe: better to stop than to have a code others can tell.
    rand::fill(&mut b).expect("the system gives bytes by chance");
    b
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_is_read_as_it_was_given() {
        let c = Code::new();
        for typed in [c.to_string(), format!(" kalka://join?room={c}&x=1 "), c.to_string().to_uppercase(), c.0.clone()] {
            assert!(Code::read(&typed) == Some(c.clone()), "{typed}")
        }
        // A document of a server has 32.
        for typed in ["", "hello", &c.0[1..], "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6", "llllllllllllllllllllllll"] {
            assert!(Code::read(typed).is_none(), "{typed}")
        }
        assert!(!format!("{c:?}").contains(&c.0) && !c.place().contains(&c.0))
    }
    #[test]
    fn only_who_has_the_code_reads() {
        let c = Code::new();
        let said = c.key().close(b"here");
        assert_eq!(Code::read(&c.0).unwrap().key().open(&said).as_deref(), Some(&b"here"[..]));
        assert!(Code::new().key().open(&said).is_none() && c.key().open(&said[1..]).is_none() && c.key().open(b"x").is_none());
        assert_ne!(c.key().close(b"here"), said)
    }
}
