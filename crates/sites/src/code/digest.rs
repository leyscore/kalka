// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The number Astro knows the state of a content by, XXH64 with nothing before it, written from the public description
//! of the algorithm: https://github.com/Cyan4973/xxHash/blob/dev/doc/xxhash_spec.md
use std::hash::{DefaultHasher, Hash, Hasher};
const P: [u64; 5] = [0x9E37_79B1_85EB_CA87, 0xC2B2_AE3D_27D4_EB4F, 0x1656_67B1_9E37_79F9, 0x85EB_CA77_C2B2_AE63, 0x27D4_EB2F_1656_67C5];

fn round(acc: u64, lane: u64) -> u64 {
    acc.wrapping_add(lane.wrapping_mul(P[1])).rotate_left(31).wrapping_mul(P[0])
}
fn eight(b: &[u8]) -> u64 {
    b.iter().take(8).rev().fold(0, |n, b| n << 8 | *b as u64)
}
/// Sixteen signs, from 0 to f.
pub fn xxh64(b: &[u8]) -> String {
    let mut h;
    let (stripes, mut rest) = b.as_chunks::<32>();
    if b.len() >= 32 {
        let mut acc = [P[0].wrapping_add(P[1]), P[1], 0, 0u64.wrapping_sub(P[0])];
        for s in stripes {
            for (a, lane) in acc.iter_mut().zip(s.as_chunks::<8>().0) {
                *a = round(*a, eight(lane))
            }
        }
        h = acc.iter().zip([1, 7, 12, 18]).fold(0u64, |h, (a, by)| h.wrapping_add(a.rotate_left(by)));
        for a in acc {
            h = (h ^ round(0, a)).wrapping_mul(P[0]).wrapping_add(P[3])
        }
    } else {
        h = P[4]
    }
    h = h.wrapping_add(b.len() as u64);
    while rest.len() >= 8 {
        h = (h ^ round(0, eight(rest))).rotate_left(27).wrapping_mul(P[0]).wrapping_add(P[3]);
        rest = &rest[8..]
    }
    if rest.len() >= 4 {
        h = (h ^ eight(&rest[..4]).wrapping_mul(P[0])).rotate_left(23).wrapping_mul(P[1]).wrapping_add(P[2]);
        rest = &rest[4..]
    }
    for c in rest {
        h = (h ^ (*c as u64).wrapping_mul(P[4])).rotate_left(11).wrapping_mul(P[0])
    }
    h = (h ^ h >> 33).wrapping_mul(P[1]);
    h = (h ^ h >> 29).wrapping_mul(P[2]);
    format!("{:016x}", h ^ h >> 32)
}

/// The state of a file, for us alone.
pub fn digest(name: &str, text: &str) -> String {
    let mut h = DefaultHasher::new();
    (name, text).hash(&mut h);
    format!("{:016x}", h.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_is_the_known_number() {
        assert_eq!(xxh64(b""), "ef46db3751d8e999");
        assert_eq!(xxh64(b"abc"), "44bc2cf5ad770999");
        // As Astro has it, for a text of each length.
        for (n, d) in LENGTHS {
            let t: String = (0..*n).map(|i| (b'a' + (i % 26) as u8) as char).collect();
            assert_eq!(xxh64(t.as_bytes()), *d, "{n}")
        }
    }
    const LENGTHS: &[(usize, &str)] = &[(5, "07e3670c0c8dc7eb"), (12, "4b09b7d3a233d4b3"), (31, "f7d421c242541ac9"), (32, "4da6cbe536cf55c7"), (45, "91571c6130743f83"), (100, "79c9fa152bb53c71")];
}
