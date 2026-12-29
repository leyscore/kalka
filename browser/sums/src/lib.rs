// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The few functions of `aws-lc-rs` that `kalka-net` calls, with the same names: a browser has none of its C. Nothing that
//! keeps a secret is here.
pub mod digest {
    use sha1::Digest as _;

    pub enum Algorithm {
        Sha1,
        Sha256,
    }
    pub static SHA256: Algorithm = Algorithm::Sha256;
    pub static SHA1_FOR_LEGACY_USE_ONLY: Algorithm = Algorithm::Sha1;

    pub struct Digest(Vec<u8>);
    impl AsRef<[u8]> for Digest {
        fn as_ref(&self) -> &[u8] {
            &self.0
        }
    }
    pub fn digest(how: &Algorithm, of: &[u8]) -> Digest {
        Digest(match how {
            Algorithm::Sha1 => sha1::Sha1::digest(of).to_vec(),
            Algorithm::Sha256 => {
                use sha2::Digest as _;
                sha2::Sha256::digest(of).to_vec()
            }
        })
    }
}

pub mod hmac {
    use crate::digest::{Digest, SHA256, digest};

    pub struct Algorithm;
    pub const HMAC_SHA256: Algorithm = Algorithm;

    /// The key, filled up to a block of SHA-256.
    pub struct Key([u8; 64]);
    impl Key {
        pub fn new(_: Algorithm, key: &[u8]) -> Key {
            let mut k = [0; 64];
            if key.len() > 64 { k[..32].copy_from_slice(digest(&SHA256, key).as_ref()) } else { k[..key.len()].copy_from_slice(key) }
            Key(k)
        }
    }
    pub fn sign(key: &Key, words: &[u8]) -> Digest {
        let pad = |with: u8| key.0.iter().map(move |b| b ^ with);
        let inner = digest(&SHA256, &pad(0x36).chain(words.iter().copied()).collect::<Vec<u8>>());
        digest(&SHA256, &pad(0x5c).chain(inner.as_ref().iter().copied()).collect::<Vec<u8>>())
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn it_signs_as_the_standard_says() {
            // RFC 4231, the second and the sixth.
            let hex = |b: &[u8]| b.iter().map(|b| format!("{b:02x}")).collect::<String>();
            let of = |key: &[u8], words: &[u8]| hex(super::sign(&super::Key::new(super::HMAC_SHA256, key), words).as_ref());
            assert_eq!(of(b"Jefe", b"what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
            assert_eq!(of(&[0xaa; 131], b"Test Using Larger Than Block-Size Key - Hash Key First"), "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54");
        }
    }
}

pub mod rand {
    pub struct Unspecified;
    /// Bytes by chance, from the browser.
    pub fn fill(to: &mut [u8]) -> Result<(), Unspecified> {
        getrandom::fill(to).map_err(|_| Unspecified)
    }
}
