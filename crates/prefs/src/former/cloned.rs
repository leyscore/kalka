// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The values pages keep in a database, as V8 writes them down, read as JSON. Bytes have no word there: they are
//! kept aside, and their place says `{"$bytes": 3}`. Read from the description of the format, value by value.
use super::shelf::{cut, number};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

/// Deeper than any document, and far from the end of a thread's stack.
const DEEPEST: usize = 200;
/// What one value may come to: something said once can be named many times. Each takes some hundred bytes once read.
const MOST: usize = 4_000_000;

pub(super) const BYTES: &str = "$bytes";

/// What was read, for when it is named again. Never a copy of what holds others: kept at each depth, those of one
/// long value took all the memory of a computer.
enum Known {
    /// It is read again from there.
    At(usize),
    Bytes(Value),
}
struct Reader<'a> {
    all: &'a [u8],
    /// By the number each is named by later.
    known: Vec<Known>,
    bytes: Vec<Vec<u8>>,
    /// Where each of them came from: those read again are the same.
    from: BTreeMap<(usize, usize), usize>,
    /// Where the values begin that are not over yet.
    within: Vec<usize>,
    /// Something named again is being read: it has its number already.
    again: bool,
    count: usize,
}

/// `None` for what holds something no database of Kalka's has.
pub(super) fn read(mut b: &[u8]) -> Option<(Value, Vec<Vec<u8>>)> {
    // Chromium's version, where its own part begins, then V8's version.
    while b.first() == Some(&0xff) {
        b = &b[1..];
        number(&mut b)?;
        if b.first() == Some(&0xfe) {
            cut(&mut b, 13)?;
        }
    }
    let mut r = Reader { all: b, known: vec![], bytes: vec![], from: BTreeMap::new(), within: vec![], again: false, count: 0 };
    let v = r.value(&mut b)?;
    Some((v, r.bytes))
}

fn double(b: &mut &[u8]) -> Option<f64> {
    Some(f64::from_le_bytes(cut(b, 8)?.try_into().ok()?))
}
/// Whole numbers stay whole, as they do in JSON.
fn plain(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 { json!(n as i64) } else { json!(n) }
}
fn wide(b: &[u8]) -> String {
    String::from_utf16_lossy(&b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>())
}

impl Reader<'_> {
    fn tag(&self, b: &mut &[u8]) -> Option<u8> {
        loop {
            match cut(b, 1)?[0] {
                0 => {}
                t => return Some(t),
            }
        }
    }
    fn next(b: &[u8]) -> Option<u8> {
        b.iter().copied().find(|c| *c != 0)
    }
    /// The letters of a word. One read again counts for its length: it is written once, and could be named at will.
    fn letters<'b>(&mut self, b: &mut &'b [u8]) -> Option<&'b [u8]> {
        let n = number(b)?;
        if self.again {
            self.count += n / 16
        }
        cut(b, n).filter(|_| self.count <= MOST)
    }
    fn know(&mut self, k: Known) {
        if !self.again {
            self.known.push(k)
        }
    }
    fn value(&mut self, b: &mut &[u8]) -> Option<Value> {
        self.count += 1;
        if self.within.len() >= DEEPEST || self.count > MOST {
            return None;
        }
        let tag = self.tag(b)?;
        let start = self.all.len() - b.len() - 1;
        self.within.push(start);
        if matches!(tag, b'o' | b'A' | b'a' | b'D' | b'n' | b'y' | b'x' | b's' | b';' | b'\'' | b'\\') {
            self.know(Known::At(start))
        }
        let v = self.of(tag, b);
        self.within.pop();
        v
    }
    /// Names and values up to the mark that ends them.
    fn members(&mut self, b: &mut &[u8], end: u8) -> Option<Map<String, Value>> {
        let mut all = Map::new();
        while Self::next(b)? != end {
            let name = match self.value(b)? {
                Value::String(s) => s,
                Value::Number(n) => n.to_string(),
                _ => return None,
            };
            let v = self.value(b)?;
            all.insert(name, v);
        }
        self.tag(b)?;
        number(b)?;
        Some(all)
    }
    fn of(&mut self, tag: u8, b: &mut &[u8]) -> Option<Value> {
        Some(match tag {
            b'_' | b'0' | b'-' => Value::Null,
            b'T' => true.into(),
            b'F' => false.into(),
            b'I' => {
                let n = number(b)? as u64;
                json!((n >> 1) as i64 ^ -((n & 1) as i64))
            }
            b'U' => json!(number(b)?),
            b'N' => plain(double(b)?),
            // Too large for JSON, and nothing here counts so far.
            b'Z' => {
                let n = number(b)? >> 1;
                cut(b, n)?;
                Value::Null
            }
            b'"' => self.letters(b)?.iter().map(|b| *b as char).collect::<String>().into(),
            b'c' => wide(self.letters(b)?).into(),
            b'S' => String::from_utf8_lossy(self.letters(b)?).into(),
            b'^' => {
                let n = number(b)?;
                let start = match self.known.get(n)? {
                    Known::Bytes(v) => return Some(v.clone()),
                    Known::At(start) => *start,
                };
                // One inside itself has no end.
                if self.within.contains(&start) {
                    return Some(Value::Null);
                }
                let all = self.all;
                let before = std::mem::replace(&mut self.again, true);
                let v = self.value(&mut &all[start..]);
                self.again = before;
                v?
            }
            b'o' => {
                let all = self.members(b, b'{')?;
                all.into()
            }
            b'A' => {
                let n = number(b)?;
                let mut all = vec![];
                for _ in 0..n {
                    all.push(self.value(b)?)
                }
                self.members(b, b'$')?;
                number(b)?;
                all.into()
            }
            b'a' => {
                number(b)?;
                let all = self.members(b, b'@')?;
                number(b)?;
                let all: Vec<Value> = all.into_iter().filter(|p| p.0.parse::<u32>().is_ok()).map(|p| p.1).collect();
                all.into()
            }
            b'D' | b'n' => {
                let v = plain(double(b)?);
                v
            }
            b'y' | b'x' => {
                (tag == b'y').into()
            }
            b's' => {
                let v = self.value(b)?;
                v
            }
            // A map is a list of pairs, a set a list.
            b';' | b'\'' => {
                let (last, mut all) = (if tag == b';' { b':' } else { b',' }, vec![]);
                while Self::next(b)? != last {
                    all.push(self.value(b)?)
                }
                self.tag(b)?;
                number(b)?;
                let all = if tag == b';' { all.chunks_exact(2).map(|p| json!(p)).collect() } else { all };
                all.into()
            }
            b'B' | b'~' => {
                let n = number(b)?;
                if tag == b'~' {
                    number(b)?;
                }
                let bytes = cut(b, n)?;
                let start = self.all.len() - b.len() - n;
                let v = self.aside(start, n)?;
                self.know(Known::Bytes(v.clone()));
                if Self::next(b) == Some(b'V') {
                    self.tag(b)?;
                        cut(b, 1)?;
                    let (skip, some) = (number(b)?, number(b)?);
                    number(b)?;
                    bytes.get(skip..skip.checked_add(some)?)?;
                    let view = self.aside(start + skip, some)?;
                    self.know(Known::Bytes(view.clone()));
                    return Some(view);
                }
                v
            }
            // Chromium's own: a file kept beside, as pictures were before their bytes were written here.
            b'\\' => {
                if cut(b, 1)?[0] != b'i' {
                    return None;
                }
                number(b)?;
                Value::Null
            }
            _ => return None,
        })
    }
    fn aside(&mut self, start: usize, n: usize) -> Option<Value> {
        let next = self.bytes.len();
        let at = *self.from.entry((start, n)).or_insert(next);
        if at == next {
            self.bytes.push(self.all.get(start..start + n)?.into())
        }
        Some(json!({ BYTES: at }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn count(mut n: usize, out: &mut Vec<u8>) {
        while n > 127 {
            out.push(n as u8 | 128);
            n >>= 7
        }
        out.push(n as u8)
    }
    /// As V8 writes them: `v` in objects and lists.
    fn write(v: &Value, out: &mut Vec<u8>) {
        match v {
            Value::String(s) => {
                out.push(b'"');
                count(s.len(), out);
                out.extend(s.bytes())
            }
            Value::Array(all) => {
                out.push(b'A');
                count(all.len(), out);
                all.iter().for_each(|v| write(v, out));
                out.push(b'$');
                count(0, out);
                count(all.len(), out)
            }
            Value::Object(all) => {
                out.push(b'o');
                for (k, v) in all {
                    write(&json!(k), out);
                    write(v, out)
                }
                out.push(b'{');
                count(all.len(), out)
            }
            _ => {
                out.push(b'I');
                count(v.as_u64().unwrap_or(0) as usize * 2, out)
            }
        }
    }
    /// A long value costs what it holds, not that once for each depth.
    #[test]
    fn a_long_value_is_not_kept_at_each_depth() {
        let v = json!({"graph": {"nodes": (0..100_000).map(|i| json!([format!("n{i}"), {"id": i, "name": "Frame", "fills": [{"type": "SOLID", "color": {"r": 1, "g": 1}}]}])).collect::<Vec<_>>()}});
        let mut b = vec![];
        write(&v, &mut b);
        let mut r = Reader { all: &b, known: vec![], bytes: vec![], from: BTreeMap::new(), within: vec![], again: false, count: 0 };
        assert!(r.value(&mut &b[..]) == Some(v));
        assert!(r.known.len() > 500_000 && r.known.iter().all(|k| matches!(k, Known::At(_))))
    }
    #[test]
    fn what_is_named_again_is_read_again() {
        // [{a: 1}, the same, the list itself]
        let b = [b'A', 3, b'o', b'"', 1, b'a', b'I', 2, b'{', 1, b'^', 1, b'^', 0, b'$', 0, 3];
        assert_eq!(read(&b).unwrap().0, json!([{ "a": 1 }, { "a": 1 }, null]));
        // The same bytes twice are one: {p: bytes} and the same.
        let b = [b'A', 2, b'o', b'"', 1, b'p', b'B', 2, 7, 8, b'V', b'B', 0, 2, 0, b'{', 1, b'^', 1, b'$', 0, 2];
        assert_eq!(read(&b).unwrap(), (json!([{ "p": { BYTES: 0 } }, { "p": { BYTES: 0 } }]), vec![vec![7, 8]]));
        // Each names the one before twice: it has an end.
        let mut b = vec![b'A', 40, b'A', 0, b'$', 0, 0];
        for i in 1..40 {
            b.extend([b'A', 2, b'^', i, b'^', i, b'$', 0, 2])
        }
        b.extend([b'$', 0, 40]);
        assert!(read(&b).is_none());
        // So has a long word named thousands of times, which a short file could hold.
        let long = |times: usize| {
            let mut b = vec![b'A'];
            count(times + 1, &mut b);
            b.extend([b'o', b'"', 1, b'p']);
            write(&json!("x".repeat(1 << 20)), &mut b);
            b.extend([b'{', 1]);
            (0..times).for_each(|_| b.extend([b'^', 1]));
            b.extend([b'$', 0]);
            count(times + 1, &mut b);
            read(&b)
        };
        assert!(long(3).is_some() && long(10_000).is_none())
    }
}
