// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Names for the lines of a list of paints, that go with them: when one is taken away or put elsewhere,
//! the others are known for the same and settle. The document knows them by their place alone.
use super::write::List;

const LISTS: [List; 5] = [List::Fills, List::Behind, List::Strokes, List::Effects, List::Guides];

#[derive(Default)]
pub struct Rows {
    of: [Vec<u32>; LISTS.len()],
    last: u32,
}
impl Rows {
    fn at(list: List) -> Option<usize> {
        LISTS.iter().position(|l| *l == list)
    }
    pub fn key(&self, list: List, i: usize) -> u32 {
        // One the list does not have yet is named as nothing else is.
        Rows::at(list).and_then(|l| self.of[l].get(i).copied()).unwrap_or(u32::MAX - i as u32)
    }
    /// As many names as there are lines.
    pub fn follow(&mut self, many: impl Fn(List) -> usize) {
        for (l, of) in LISTS.iter().zip(&mut self.of) {
            let n = many(*l);
            of.truncate(n);
            while of.len() < n {
                self.last += 1;
                of.push(self.last)
            }
        }
    }
    pub fn cut(&mut self, list: List, i: usize) {
        if let Some(of) = Rows::at(list).map(|l| &mut self.of[l]).filter(|of| i < of.len()) {
            of.remove(i);
        }
    }
    pub fn go(&mut self, list: List, from: usize, to: usize) {
        if let Some(of) = Rows::at(list).map(|l| &mut self.of[l]).filter(|of| from < of.len() && to < of.len()) {
            let one = of.remove(from);
            of.insert(to, one)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_goes_with_its_line() {
        let mut r = Rows::default();
        r.follow(|l| if l == List::Fills { 3 } else { 0 });
        let all = |r: &Rows, n| (0..n).map(|i| r.key(List::Fills, i)).collect::<Vec<_>>();
        let was = all(&r, 3);
        r.go(List::Fills, 0, 2);
        assert_eq!(all(&r, 3), [was[1], was[2], was[0]]);
        r.cut(List::Fills, 1);
        r.follow(|l| if l == List::Fills { 3 } else { 0 });
        let now = all(&r, 3);
        assert_eq!(now[..2], [was[1], was[0]]);
        assert!(!was.contains(&now[2]))
    }
}
