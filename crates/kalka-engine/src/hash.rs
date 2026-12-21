//! Content hashes for assets and variables.

/// The SHA-1 digest of `input`, 20 bytes.
pub fn sha1(input: &[u8]) -> [u8; 20] {
    sha1_smol::Sha1::from(input).digest().bytes()
}

#[cfg(test)]
mod tests {
    #[test]
    fn known_digest() {
        let hex: String = super::sha1(b"abc")
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        assert_eq!(hex, "a9993e364706816aba3e25717850c26c9cd0d89d");
    }
}
