// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What two people wrote in the same file since it was read, put together, or known not to go together.

/// `ours` and `theirs` both come from `was`. Nothing when they changed the same lines otherwise than each other, or
/// lines that touch when one of them puts or takes some: the order would be a guess.
pub fn merged(was: &str, ours: &str, theirs: &str) -> Option<String> {
    if was == theirs || ours == theirs {
        return Some(ours.into());
    }
    if was == ours {
        return Some(theirs.into());
    }
    let (a, b, c): (Vec<&str>, Vec<&str>, Vec<&str>) = (lines(was), lines(ours), lines(theirs));
    let (mut mine, mut other) = (changed(&a, &b)?.into_iter().peekable(), changed(&a, &c)?.into_iter().peekable());
    let (mut out, mut at) = (String::with_capacity(ours.len().max(theirs.len())), 0);
    loop {
        let (hunk, from) = match (mine.peek(), other.peek()) {
            (None, None) => break,
            (Some(m), Some(o)) if m == o && b[m.new.clone()] == c[o.new.clone()] => {
                other.next();
                (mine.next()?, &b)
            }
            (Some(m), Some(o)) => {
                if m.old.start <= o.old.end && o.old.start <= m.old.end {
                    // The same change, one of them among others.
                    if m.old == o.old && b[m.new.clone()] == c[o.new.clone()] {
                        other.next();
                        (mine.next()?, &b)
                    } else if m.in_place() && o.in_place() && (m.old.end == o.old.start || o.old.end == m.old.start) {
                        if m.old.start < o.old.start { (mine.next()?, &b) } else { (other.next()?, &c) }
                    } else {
                        return None;
                    }
                } else if m.old.start < o.old.start {
                    (mine.next()?, &b)
                } else {
                    (other.next()?, &c)
                }
            }
            (Some(_), None) => (mine.next()?, &b),
            (None, Some(_)) => (other.next()?, &c),
        };
        out.extend(a[at..hunk.old.start].iter().copied());
        out.extend(from[hunk.new.clone()].iter().copied());
        at = hunk.old.end
    }
    out.extend(a[at..].iter().copied());
    Some(out)
}
fn lines(t: &str) -> Vec<&str> {
    t.split_inclusive('\n').collect()
}
#[derive(Debug, PartialEq)]
struct Hunk {
    old: std::ops::Range<usize>,
    new: std::ops::Range<usize>,
}
impl Hunk {
    /// Lines became as many others.
    fn in_place(&self) -> bool {
        !self.old.is_empty() && self.old.len() == self.new.len()
    }
}
/// The lines that differ, by the shortest way from one to the other. Two files with nothing in common are not followed
/// to the end.
fn changed(a: &[&str], b: &[&str]) -> Option<Vec<Hunk>> {
    let lead = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let tail = a[lead..].iter().rev().zip(b[lead..].iter().rev()).take_while(|(x, y)| x == y).count();
    let (x, y) = (&a[lead..a.len() - tail], &b[lead..b.len() - tail]);
    let (n, m) = (x.len() as isize, y.len() as isize);
    let most = ((n + m) as usize).min(4000);
    let mid = most as isize + 1;
    let mut far = vec![0isize; 2 * most + 3];
    let mut ways = vec![];
    let mut found = None;
    'all: for d in 0..=most as isize {
        ways.push(far[(mid - d - 1) as usize..=(mid + d + 1) as usize].to_vec());
        let mut k = -d;
        while k <= d {
            let at = |i: isize| far[(mid + i) as usize];
            let mut i = if k == -d || k != d && at(k - 1) < at(k + 1) { at(k + 1) } else { at(k - 1) + 1 };
            while i < n && i - k < m && i - k >= 0 && x[i as usize] == y[(i - k) as usize] {
                i += 1
            }
            far[(mid + k) as usize] = i;
            if i >= n && i - k >= m {
                found = Some(d);
                break 'all;
            }
            k += 2
        }
    }
    // Back from the end, one line put or taken at each step.
    let (mut i, mut j, mut out) = (n, m, Vec::<Hunk>::new());
    for d in (1..=found?).rev() {
        let way = &ways[d as usize];
        let at = |k: isize| way[(k + d + 1) as usize];
        let k = i - j;
        let from = if k == -d || k != d && at(k - 1) < at(k + 1) { k + 1 } else { k - 1 };
        let (pi, pj) = (at(from), at(from) - from);
        let (ei, ej) = if from == k + 1 { (pi, pj + 1) } else { (pi + 1, pj) };
        let (old, new) = ((lead + pi as usize)..(lead + ei as usize), (lead + pj as usize)..(lead + ej as usize));
        match out.last_mut() {
            Some(h) if h.old.start == old.end && h.new.start == new.end => (h.old.start, h.new.start) = (old.start, new.start),
            _ => out.push(Hunk { old, new }),
        }
        (i, j) = (pi, pj)
    }
    out.reverse();
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_changes_go_together_or_say_they_do_not() {
        let was = "a\nb\nc\nd\ne\nf\n";
        assert_eq!(merged(was, "a\nB\nc\nd\ne\nf\n", "a\nb\nc\nd\nE\nf\nnew\n").as_deref(), Some("a\nB\nc\nd\nE\nf\nnew\n"));
        assert_eq!(merged(was, "a\nb\nd\ne\nf\n", "0\na\nb\nc\nd\ne\nf\n").as_deref(), Some("0\na\nb\nd\ne\nf\n"));
        assert_eq!(merged(was, "a\nB\nc\nd\ne\nf\n", "a\nX\nc\nd\ne\nf\n"), None);
        // Lines that touch: a title and the date under it.
        assert_eq!(merged(was, "a\nB\nc\nd\ne\nf\n", "a\nb\nC\nd\ne\nf\n").as_deref(), Some("a\nB\nC\nd\ne\nf\n"));
        assert_eq!(merged(was, "a\nb\nC\nd\ne\nf\n", "a\nB\nc\nd\ne\nf\n").as_deref(), Some("a\nB\nC\nd\ne\nf\n"));
        // One took the line the other changed.
        assert_eq!(merged(was, "a\nB\nc\nd\ne\nf\n", "a\nc\nd\ne\nf\n"), None);
        // Both did the same, and one of them more.
        assert_eq!(merged(was, "a\nB\nc\nd\ne\nf\n", "a\nB\nc\nd\ne\nF\n").as_deref(), Some("a\nB\nc\nd\ne\nF\n"));
        assert_eq!(merged("", "a", "b"), None);
        assert_eq!(merged("a", "", "a").as_deref(), Some(""));
    }
    #[test]
    fn a_change_undone_gives_the_file_back() {
        // Whatever changes there are, the lines and the way back give the other file exactly.
        let mut seed = 7u32;
        let mut any = move |n: u32| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            (seed >> 16) % n
        };
        for _ in 0..400 {
            let was: Vec<String> = (0..any(12)).map(|_| format!("{}\n", any(5))).collect();
            let mut new = was.clone();
            for _ in 0..any(5) {
                let at = any(new.len() as u32 + 1) as usize;
                if any(2) == 0 || at >= new.len() { new.insert(at.min(new.len()), format!("{}\n", any(5))) } else { new.remove(at); }
            }
            let (a, b): (Vec<&str>, Vec<&str>) = (was.iter().map(String::as_str).collect(), new.iter().map(String::as_str).collect());
            let (mut out, mut at) = (vec![], 0);
            for h in changed(&a, &b).unwrap() {
                out.extend_from_slice(&a[at..h.old.start]);
                out.extend_from_slice(&b[h.new]);
                at = h.old.end
            }
            out.extend_from_slice(&a[at..]);
            assert_eq!(out, b, "{a:?}");
        }
    }
}
