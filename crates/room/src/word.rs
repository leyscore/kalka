// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Words that say where a layer is among its neighbours: there is always one between two others, so that
//! putting a layer somewhere never changes the place of another.
const DIGITS: &[u8; 62] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

fn digit(w: &[u8], i: usize) -> Option<usize> {
    DIGITS.iter().position(|d| Some(d) == w.get(i))
}

/// A word after `lo` and before `hi`. `near` stays close to `lo`, for what is added at the end again and
/// again. None ends with a `0`, before which there would be no room.
fn between(lo: &str, hi: Option<&str>, near: bool) -> String {
    let (lo, mut hi) = (lo.as_bytes(), hi.map(str::as_bytes));
    let mut out = String::new();
    for i in 0.. {
        let a = digit(lo, i).unwrap_or(0);
        let b = hi.map_or(DIGITS.len(), |h| digit(h, i).unwrap_or(0));
        if b > a + 1 {
            let d = if near && hi.is_none() { a + 1 } else { (a + b) / 2 };
            out.push(DIGITS[d] as char);
            break;
        }
        out.push(DIGITS[a] as char);
        if b > a {
            hi = None
        }
        // `hi` is not after `lo`: the end is as good as any other place.
        if i > lo.len().max(hi.map_or(0, <[u8]>::len)) {
            hi = None
        }
    }
    out
}

/// `n` words in a row between two others. `salt` makes them unlike those of someone else who puts
/// something in the same place at the same time.
pub fn row(lo: &str, hi: Option<&str>, n: usize, salt: u32) -> Vec<String> {
    let end: String = if salt == 0 { String::new() } else { [salt as usize % 62, salt as usize / 62 % 61 + 1].iter().map(|d| DIGITS[*d] as char).collect() };
    if n == 1 {
        return vec![between(lo, hi, true) + &end];
    }
    let mut out = vec![String::new(); n];
    fill(lo, hi, &end, &mut out);
    out
}
/// `end` is part of each word before the next is made: put after, `1V` with it could come before `1` with it.
fn fill(lo: &str, hi: Option<&str>, end: &str, out: &mut [String]) {
    if out.is_empty() {
        return;
    }
    let mid = out.len() / 2;
    let word = between(lo, hi, false) + end;
    let (left, right) = out.split_at_mut(mid);
    fill(lo, Some(&word), end, left);
    fill(&word, hi, end, &mut right[1..]);
    right[0] = word
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn there_is_always_room() {
        let mut all = row("", None, 1000, 0);
        assert!(all.iter().all(|w| w.len() <= 3));
        for i in 0..4000 {
            let at = i * 7919 % all.len();
            let lo = if at == 0 { "" } else { all[at - 1].as_str() };
            let w = row(lo, Some(&all[at]), 1, i as u32 * 77 + 1).remove(0);
            assert!(lo < w.as_str() && w < all[at], "{lo} {w} {}", all[at]);
            all.insert(at, w)
        }
        for i in 0..3000u32 {
            let n = 2 + i as usize % 40;
            let w = row("", Some("2x7").filter(|_| i % 2 == 0), n, i * 9973 + 1);
            assert!(w.is_sorted_by(|a, b| a < b) && (i % 2 == 1 || w[n - 1].as_str() < "2x7"), "{w:?}")
        }
        // Always at the same place.
        let (a, mut b) = ("V".to_string(), "W".to_string());
        for i in 0..300 {
            let w = row(&a, Some(&b), 1, i + 1).remove(0);
            assert!(a < w && w < b);
            b = w
        }
        let mut end = String::new();
        for i in 0..2000 {
            let w = row(&end, None, 1, i + 1).remove(0);
            assert!(end < w);
            end = w
        }
        assert!(end.len() < 120, "{}", end.len());
        assert!(!row("b", Some("a"), 3, 1).is_empty());
    }
}
