// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The words of H.264: numbers as bits, and what is left of a block once its place has been guessed (CAVLC). The
//! tables are those of the standard, ITU-T H.264, 9.2.

#[derive(Default)]
pub struct Bits {
    out: Vec<u8>,
    held: u64,
    n: u32,
}
impl Bits {
    pub fn put(&mut self, value: u32, n: u32) {
        debug_assert!(n <= 32 && (n == 32 || value >> n == 0));
        self.held = self.held << n | value as u64;
        self.n += n;
        while self.n >= 8 {
            self.n -= 8;
            self.out.push((self.held >> self.n) as u8)
        }
    }
    /// A number that is most often small.
    pub fn ue(&mut self, v: u32) {
        let long = 32 - (v + 1).leading_zeros();
        self.put(0, long - 1);
        self.put(v + 1, long)
    }
    pub fn se(&mut self, v: i32) {
        self.ue(if v > 0 { v as u32 * 2 - 1 } else { v.unsigned_abs() * 2 })
    }
    /// The last bit is a 1, then zeros to the end of the byte.
    pub fn end(mut self) -> Vec<u8> {
        self.put(1, 1);
        self.put(0, (8 - self.n % 8) % 8);
        self.out
    }
}

/// How many numbers are not zero and how many of the last ones are 1 or -1: length and bits, by how full the
/// neighbours are.
const FULL: [[(u8, u8); 68]; 3] = {
    const LONG: [[u8; 68]; 3] = [
        [
            1, 0, 0, 0, 6, 2, 0, 0, 8, 6, 3, 0, 9, 8, 7, 5, 10, 9, 8, 6, 11, 10, 9, 7, 13, 11, 10, 8, 13, 13, 11, 9, 13, 13, 13, 10, 14, 14, 13, 11, 14, 14, 14, 13, 15, 15, 14, 14, 15, 15, 15, 14, 16, 15, 15, 15, 16,
            16, 16, 15, 16, 16, 16, 16, 16, 16, 16, 16,
        ],
        [
            2, 0, 0, 0, 6, 2, 0, 0, 6, 5, 3, 0, 7, 6, 6, 4, 8, 6, 6, 4, 8, 7, 7, 5, 9, 8, 8, 6, 11, 9, 9, 6, 11, 11, 11, 7, 12, 11, 11, 9, 12, 12, 12, 11, 12, 12, 12, 11, 13, 13, 13, 12, 13, 13, 13, 13, 13, 14, 13, 13,
            14, 14, 14, 13, 14, 14, 14, 14,
        ],
        [
            4, 0, 0, 0, 6, 4, 0, 0, 6, 5, 4, 0, 6, 5, 5, 4, 7, 5, 5, 4, 7, 5, 5, 4, 7, 6, 6, 4, 7, 6, 6, 4, 8, 7, 7, 5, 8, 8, 7, 6, 9, 8, 8, 7, 9, 9, 8, 8, 9, 9, 9, 8, 10, 9, 9, 9, 10, 10, 10, 10, 10, 10, 10, 10, 10,
            10, 10, 10,
        ],
    ];
    const WORD: [[u8; 68]; 3] = [
        [
            1, 0, 0, 0, 5, 1, 0, 0, 7, 4, 1, 0, 7, 6, 5, 3, 7, 6, 5, 3, 7, 6, 5, 4, 15, 6, 5, 4, 11, 14, 5, 4, 8, 10, 13, 4, 15, 14, 9, 4, 11, 10, 13, 12, 15, 14, 9, 12, 11, 10, 13, 8, 15, 1, 9, 12, 11, 14, 13, 8, 7,
            10, 9, 12, 4, 6, 5, 8,
        ],
        [
            3, 0, 0, 0, 11, 2, 0, 0, 7, 7, 3, 0, 7, 10, 9, 5, 7, 6, 5, 4, 4, 6, 5, 6, 7, 6, 5, 8, 15, 6, 5, 4, 11, 14, 13, 4, 15, 10, 9, 4, 11, 14, 13, 12, 8, 10, 9, 8, 15, 14, 13, 12, 11, 10, 9, 12, 7, 11, 6, 8, 9, 8,
            10, 1, 7, 6, 5, 4,
        ],
        [
            15, 0, 0, 0, 15, 14, 0, 0, 11, 15, 13, 0, 8, 12, 14, 12, 15, 10, 11, 11, 11, 8, 9, 10, 9, 14, 13, 9, 8, 10, 9, 8, 15, 14, 13, 13, 11, 14, 10, 12, 15, 10, 13, 12, 11, 14, 9, 12, 8, 10, 13, 8, 13, 7, 9, 12, 9,
            12, 11, 10, 5, 8, 7, 6, 1, 4, 3, 2,
        ],
    ];
    let mut out = [[(0, 0); 68]; 3];
    let mut i = 0;
    while i < 68 * 3 {
        out[i / 68][i % 68] = (LONG[i / 68][i % 68], WORD[i / 68][i % 68]);
        i += 1
    }
    out
};
const FULL_COLOR: [(u8, u8); 20] = [(2, 1), (0, 0), (0, 0), (0, 0), (6, 7), (1, 1), (0, 0), (0, 0), (6, 4), (6, 6), (3, 1), (0, 0), (6, 3), (7, 3), (7, 2), (6, 5), (6, 2), (8, 3), (8, 2), (7, 0)];
/// Zeros before the last number, by how many numbers there are.
const ZEROS: [&[(u8, u8)]; 15] = [
    &[(1, 1), (3, 3), (3, 2), (4, 3), (4, 2), (5, 3), (5, 2), (6, 3), (6, 2), (7, 3), (7, 2), (8, 3), (8, 2), (9, 3), (9, 2), (9, 1)],
    &[(3, 7), (3, 6), (3, 5), (3, 4), (3, 3), (4, 5), (4, 4), (4, 3), (4, 2), (5, 3), (5, 2), (6, 3), (6, 2), (6, 1), (6, 0)],
    &[(4, 5), (3, 7), (3, 6), (3, 5), (4, 4), (4, 3), (3, 4), (3, 3), (4, 2), (5, 3), (5, 2), (6, 1), (5, 1), (6, 0)],
    &[(5, 3), (3, 7), (4, 5), (4, 4), (3, 6), (3, 5), (3, 4), (4, 3), (3, 3), (4, 2), (5, 2), (5, 1), (5, 0)],
    &[(4, 5), (4, 4), (4, 3), (3, 7), (3, 6), (3, 5), (3, 4), (3, 3), (4, 2), (5, 1), (4, 1), (5, 0)],
    &[(6, 1), (5, 1), (3, 7), (3, 6), (3, 5), (3, 4), (3, 3), (3, 2), (4, 1), (3, 1), (6, 0)],
    &[(6, 1), (5, 1), (3, 5), (3, 4), (3, 3), (2, 3), (3, 2), (4, 1), (3, 1), (6, 0)],
    &[(6, 1), (4, 1), (5, 1), (3, 3), (2, 3), (2, 2), (3, 2), (3, 1), (6, 0)],
    &[(6, 1), (6, 0), (4, 1), (2, 3), (2, 2), (3, 1), (2, 1), (5, 1)],
    &[(5, 1), (5, 0), (3, 1), (2, 3), (2, 2), (2, 1), (4, 1)],
    &[(4, 0), (4, 1), (3, 1), (3, 2), (1, 1), (3, 3)],
    &[(4, 0), (4, 1), (2, 1), (1, 1), (3, 1)],
    &[(3, 0), (3, 1), (1, 1), (2, 1)],
    &[(2, 0), (2, 1), (1, 1)],
    &[(1, 0), (1, 1)],
];
const ZEROS_COLOR: [&[(u8, u8)]; 3] = [&[(1, 1), (2, 1), (3, 1), (3, 0)], &[(1, 1), (2, 1), (2, 0)], &[(1, 1), (1, 0)]];
/// Zeros before each other number, by how many are left.
const RUNS: [&[(u8, u8)]; 7] = [
    &[(1, 1), (1, 0)],
    &[(1, 1), (2, 1), (2, 0)],
    &[(2, 3), (2, 2), (2, 1), (2, 0)],
    &[(2, 3), (2, 2), (2, 1), (3, 1), (3, 0)],
    &[(2, 3), (2, 2), (3, 3), (3, 2), (3, 1), (3, 0)],
    &[(2, 3), (3, 0), (3, 1), (3, 3), (3, 2), (3, 5), (3, 4)],
    &[(3, 7), (3, 6), (3, 5), (3, 4), (3, 3), (3, 2), (3, 1), (4, 1), (5, 1), (6, 1), (7, 1), (8, 1), (9, 1), (10, 1), (11, 1)],
];

/// The numbers of a block, from the smoothest to the finest. `near` is how full its neighbours are, none for the
/// four first numbers of a colour. Gives how many are not zero.
pub fn block(b: &mut Bits, all: &[i32], near: Option<u32>) -> u32 {
    let word = |b: &mut Bits, w: (u8, u8)| b.put(w.1 as u32, w.0 as u32);
    let mut at = [0usize; 16];
    let mut n = 0;
    for (i, _) in all.iter().enumerate().filter(|x| *x.1 != 0) {
        at[n] = i;
        n += 1
    }
    let ones = at[..n].iter().rev().take(3).take_while(|i| all[**i].abs() == 1).count();
    let place = n * 4 + ones;
    match near {
        None => word(b, FULL_COLOR[place]),
        Some(x) if x < 8 => word(b, FULL[(x / 2).min(2) as usize][place]),
        Some(_) => b.put(if n == 0 { 3 } else { ((n - 1) * 4 + ones) as u32 }, 6),
    }
    if n == 0 {
        return 0;
    }
    for i in at[..n].iter().rev().take(ones) {
        b.put((all[*i] < 0) as u32, 1)
    }
    let mut tail = (n > 10 && ones < 3) as u32;
    for (k, i) in at[..n].iter().rev().skip(ones).enumerate() {
        let v = all[*i];
        let mut code = v.unsigned_abs() * 2 - 2 + (v < 0) as u32;
        // Were it 1 or -1, it would have been among the last ones.
        if k == 0 && ones < 3 {
            code -= 2
        }
        level(b, code, tail);
        if tail == 0 {
            tail = 1
        }
        if v.unsigned_abs() > 3 << (tail - 1) && tail < 6 {
            tail += 1
        }
    }
    let mut left = at[n - 1] + 1 - n;
    if n < all.len() {
        word(b, if near.is_none() { ZEROS_COLOR[n - 1][left] } else { ZEROS[n - 1][left] })
    }
    for k in (1..n).rev() {
        if left == 0 {
            break;
        }
        let run = at[k] - at[k - 1] - 1;
        word(b, RUNS[left.min(7) - 1][run]);
        left -= run
    }
    n as u32
}
fn level(b: &mut Bits, code: u32, tail: u32) {
    let zeros = |b: &mut Bits, n: u32| {
        b.put(0, n);
        b.put(1, 1)
    };
    if tail == 0 && code < 14 {
        zeros(b, code)
    } else if tail == 0 && code < 30 {
        zeros(b, 14);
        b.put(code - 14, 4)
    } else if tail > 0 && code < 15 << tail {
        zeros(b, code >> tail);
        b.put(code & ((1 << tail) - 1), tail)
    } else {
        let rest = code - (15 << tail) - if tail == 0 { 15 } else { 0 };
        // Longer than 12 bits only for a step finer than any used here.
        zeros(b, 15);
        b.put(rest.min(4095), 12)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// No word starts another: together they fill all there is, or less.
    #[test]
    fn words_can_be_told_apart() {
        let all = FULL.iter().map(|t| &t[..]).chain([&FULL_COLOR[..]]).chain(ZEROS).chain(ZEROS_COLOR).chain(RUNS);
        for t in all {
            let t: Vec<_> = t.iter().filter(|w| w.0 > 0).collect();
            for (i, a) in t.iter().enumerate() {
                for b in &t[i + 1..] {
                    let n = a.0.min(b.0);
                    assert_ne!(a.1 as u32 >> (a.0 - n), b.1 as u32 >> (b.0 - n), "{a:?} {b:?}")
                }
            }
        }
    }
}
