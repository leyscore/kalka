//! Values many layers hold, kept once.
//!
//! Layers repeat each other: a page of a hundred thousand has a few hundred different fills and
//! as many different shapes of glyphs. A value of `SHARED_FROM` bytes or more sits here, and
//! where it was goes `SHARED` and its number. That holds inside values too, from the innermost
//! out, so equal values are written with equal bytes however they came, and comparing two is
//! comparing those bytes.
//!
//! `SHARED` is a tag of the store's own: values from outside never hold it, and values going out
//! have what it stands for in its place. Each use is counted, and a value goes with its last.

use super::value;

/// The tag of a value kept here; its body is a varint, the value's number.
pub const SHARED: u8 = 12;

/// Values of fewer bytes stay where they are: naming one takes up to five bytes and keeping it
/// some thirty, and looking up the many short ones took most of the time a page loads in.
const SHARED_FROM: usize = 24;

const NONE: u32 = u32::MAX;

struct Kept {
    /// The value, those inside it that are shared named by number.
    bytes: Box<[u8]>,
    hash: u32,
    uses: u32,
    /// The next value whose hash falls in the same bucket.
    next: u32,
    /// Whether the value names no other.
    plain: bool,
}

/// What the numbers in a value from elsewhere stand for here.
pub trait Numbers {
    fn key(&self, key: u64) -> Option<u64>;
    fn blob(&self, blob: u64) -> Option<u64>;
    /// The value `SHARED` and this number stand for, as this store writes it.
    fn shared(&self, number: u64) -> Option<&[u8]>;
}

/// The numbers are this store's already.
pub struct Own;

impl Numbers for Own {
    fn key(&self, key: u64) -> Option<u64> {
        Some(key)
    }

    fn blob(&self, blob: u64) -> Option<u64> {
        Some(blob)
    }

    fn shared(&self, _number: u64) -> Option<&[u8]> {
        None
    }
}

#[derive(Default)]
pub struct SharedValues {
    values: Vec<Kept>,
    free: Vec<u32>,
    /// The first value of each hash bucket; a power of two of them.
    buckets: Vec<u32>,
}

fn hash(bytes: &[u8]) -> u32 {
    const MIX: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut hash = bytes.len() as u64;
    let mut chunks = bytes.chunks_exact(8);
    for chunk in &mut chunks {
        let word = u64::from_le_bytes(chunk.try_into().unwrap_or_default());
        hash = (hash.rotate_left(23) ^ word).wrapping_mul(MIX);
    }
    for &byte in chunks.remainder() {
        hash = (hash.rotate_left(9) ^ u64::from(byte)).wrapping_mul(MIX);
    }
    (hash >> 32) as u32
}

/// Calls `found` with where each shared value `bytes` names directly starts and ends, and its
/// number; `bytes` hold a value as `keep` writes it, at `at`. Gives where the value ends.
fn each_shared(bytes: &[u8], at: usize, found: &mut impl FnMut(usize, usize, u32)) -> usize {
    let end = bytes.len();
    let Some(&tag) = bytes.get(at) else {
        return end;
    };
    match tag {
        SHARED => {
            let Some((number, next)) = value::read_varint(bytes, at + 1) else {
                return end;
            };
            found(at, next, number as u32);
            next
        }
        value::ARRAY | value::OBJECT => {
            let Some((count, mut next)) = value::read_varint(bytes, at + 1) else {
                return end;
            };
            for _ in 0..count {
                if tag == value::OBJECT {
                    next = value::read_varint(bytes, next).map_or(end, |(_, start)| start);
                }
                next = each_shared(bytes, next, found);
            }
            next
        }
        _ => value::skip_scalar(bytes, at).unwrap_or(end),
    }
}

impl SharedValues {
    /// Writes the value at `at` to `out` as the store keeps it, and gives where it ends; `None`
    /// when it is not a value.
    pub fn keep(
        &mut self,
        bytes: &[u8],
        at: usize,
        numbers: &impl Numbers,
        out: &mut Vec<u8>,
    ) -> Option<usize> {
        self.keep_at(bytes, at, numbers, out, 0)
    }

    fn keep_at(
        &mut self,
        bytes: &[u8],
        at: usize,
        numbers: &impl Numbers,
        out: &mut Vec<u8>,
        depth: usize,
    ) -> Option<usize> {
        if depth > value::MAX_DEPTH {
            return None;
        }
        let tag = *bytes.get(at)?;
        let start = out.len();
        let end = match tag {
            value::ARRAY | value::OBJECT => {
                let (count, mut next) = value::read_varint(bytes, at + 1)?;
                out.push(tag);
                value::write_varint(out, count);
                for _ in 0..count {
                    if tag == value::OBJECT {
                        let (key, start) = value::read_varint(bytes, next)?;
                        value::write_varint(out, numbers.key(key)?);
                        next = start;
                    }
                    next = self.keep_at(bytes, next, numbers, out, depth + 1)?;
                }
                next
            }
            value::BLOB => {
                let (blob, end) = value::read_varint(bytes, at + 1)?;
                out.push(tag);
                value::write_varint(out, numbers.blob(blob)?);
                end
            }
            SHARED => {
                let (number, end) = value::read_varint(bytes, at + 1)?;
                let known = numbers.shared(number)?;
                self.hold(known);
                out.extend_from_slice(known);
                return Some(end);
            }
            _ => {
                let end = value::skip_scalar(bytes, at)?;
                out.extend_from_slice(&bytes[at..end]);
                end
            }
        };
        if out.len() - start >= SHARED_FROM {
            let number = self.number(&out[start..]);
            out.truncate(start);
            out.push(SHARED);
            value::write_varint(out, u64::from(number));
        }
        Some(end)
    }

    /// The number of a value whose own shared values are kept already, for one more use of it.
    fn number(&mut self, bytes: &[u8]) -> u32 {
        let hash = hash(bytes);
        if !self.buckets.is_empty() {
            let mut number = self.buckets[hash as usize & (self.buckets.len() - 1)];
            while number != NONE {
                let kept = &mut self.values[number as usize];
                if kept.hash == hash && *kept.bytes == *bytes {
                    kept.uses += 1;
                    // The one kept uses them, not this copy of it.
                    self.release(bytes);
                    return number;
                }
                number = kept.next;
            }
        }
        if self.values.len() - self.free.len() >= self.buckets.len() {
            self.grow();
        }
        let mut plain = true;
        each_shared(bytes, 0, &mut |_, _, _| plain = false);
        let bucket = hash as usize & (self.buckets.len() - 1);
        let kept = Kept {
            bytes: bytes.into(),
            hash,
            uses: 1,
            next: self.buckets[bucket],
            plain,
        };
        let number = match self.free.pop() {
            Some(number) => {
                self.values[number as usize] = kept;
                number
            }
            None => {
                self.values.push(kept);
                self.values.len() as u32 - 1
            }
        };
        self.buckets[bucket] = number;
        number
    }

    fn grow(&mut self) {
        let length = (self.buckets.len() * 2).max(64);
        self.buckets = vec![NONE; length];
        for (number, kept) in self.values.iter_mut().enumerate() {
            if kept.uses > 0 {
                let first = &mut self.buckets[kept.hash as usize & (length - 1)];
                kept.next = std::mem::replace(first, number as u32);
            }
        }
    }

    /// Counts one more use of the values `bytes`, as `keep` writes them, name.
    pub fn hold(&mut self, bytes: &[u8]) {
        each_shared(bytes, 0, &mut |_, _, number| {
            self.values[number as usize].uses += 1;
        });
    }

    /// Counts one use less of the values `bytes`, as `keep` writes them, name.
    pub fn release(&mut self, bytes: &[u8]) {
        let mut unused = Vec::new();
        let values = &mut self.values;
        each_shared(bytes, 0, &mut |_, _, number| {
            let kept = &mut values[number as usize];
            kept.uses -= 1;
            if kept.uses == 0 {
                unused.push(number);
            }
        });
        for number in unused {
            self.forget(number);
        }
    }

    fn forget(&mut self, number: u32) {
        let kept = &mut self.values[number as usize];
        let (bytes, next) = (std::mem::take(&mut kept.bytes), kept.next);
        let bucket = kept.hash as usize & (self.buckets.len() - 1);
        if self.buckets[bucket] == number {
            self.buckets[bucket] = next;
        } else {
            let mut before = self.buckets[bucket];
            while before != NONE {
                let kept = &mut self.values[before as usize];
                if kept.next == number {
                    kept.next = next;
                    break;
                }
                before = kept.next;
            }
        }
        self.free.push(number);
        self.release(&bytes);
    }

    /// Writes a value the store keeps as it reads elsewhere, with every shared value in place.
    pub fn write(&self, bytes: &[u8], out: &mut Vec<u8>) {
        let mut copied = 0;
        each_shared(bytes, 0, &mut |start, end, number| {
            out.extend_from_slice(&bytes[copied..start]);
            copied = end;
            let kept = &self.values[number as usize];
            if kept.plain {
                out.extend_from_slice(&kept.bytes);
            } else {
                self.write(&kept.bytes, out);
            }
        });
        out.extend_from_slice(&bytes[copied..]);
    }

    /// A value the store keeps, itself where another is named in its place.
    pub fn resolve<'a>(&'a self, bytes: &'a [u8]) -> &'a [u8] {
        match value::read_varint(bytes, 1) {
            Some((number, _)) if bytes[0] == SHARED => &self.values[number as usize].bytes,
            _ => bytes,
        }
    }

    /// The values kept, a varint count of them and then each, those a value names before it:
    /// what a batch of layers starts with. Only where none was released.
    pub fn list(&self) -> Vec<u8> {
        let mut out = Vec::new();
        value::write_varint(&mut out, self.values.len() as u64);
        for kept in &self.values {
            out.extend_from_slice(&kept.bytes);
        }
        out
    }

    /// Bytes the values take.
    pub fn byte_size(&self) -> usize {
        let bytes: usize = self.values.iter().map(|kept| kept.bytes.len()).sum();
        bytes + self.values.len() * std::mem::size_of::<Kept>() + self.buckets.len() * 4
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.values.len() - self.free.len()
    }
}

/// Looks for a text in many values, once in each shared one.
pub struct TextSearch<'a> {
    shared: &'a SharedValues,
    /// The text as a value.
    sought: Vec<u8>,
    /// By number, whether the shared value holds the text, once known.
    known: Vec<Option<bool>>,
}

impl<'a> TextSearch<'a> {
    pub fn new(shared: &'a SharedValues, text: &str) -> Self {
        let mut sought = Vec::new();
        value::write_string(&mut sought, text);
        TextSearch {
            shared,
            sought,
            known: vec![None; shared.values.len()],
        }
    }

    /// Whether the text is the value, as the store keeps it, or somewhere in it.
    pub fn is_in(&mut self, bytes: &[u8]) -> bool {
        self.look(bytes, 0).1
    }

    /// Where the value at `at` ends, and whether it holds the text; the end is not to be used
    /// when it does.
    fn look(&mut self, bytes: &[u8], at: usize) -> (usize, bool) {
        let end = bytes.len();
        let Some(&tag) = bytes.get(at) else {
            return (end, false);
        };
        match tag {
            value::STRING => {
                let end = value::skip_scalar(bytes, at).unwrap_or(end);
                (end, bytes[at..end] == *self.sought)
            }
            SHARED => {
                let Some((number, end)) = value::read_varint(bytes, at + 1) else {
                    return (end, false);
                };
                let number = number as usize;
                let holds = self.known[number].unwrap_or_else(|| {
                    let shared = self.shared;
                    self.is_in(&shared.values[number].bytes)
                });
                self.known[number] = Some(holds);
                (end, holds)
            }
            value::ARRAY | value::OBJECT => {
                let Some((count, mut next)) = value::read_varint(bytes, at + 1) else {
                    return (end, false);
                };
                for _ in 0..count {
                    if tag == value::OBJECT {
                        next = value::read_varint(bytes, next).map_or(end, |(_, start)| start);
                    }
                    let (after, holds) = self.look(bytes, next);
                    if holds {
                        return (after, true);
                    }
                    next = after;
                }
                (next, false)
            }
            _ => (value::skip_scalar(bytes, at).unwrap_or(end), false),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::value::*;
    use super::*;

    fn text(text: &str) -> Vec<u8> {
        let mut out = Vec::new();
        write_string(&mut out, text);
        out
    }

    fn keep(values: &mut SharedValues, bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        assert_eq!(values.keep(bytes, 0, &Own, &mut out), Some(bytes.len()));
        out
    }

    #[test]
    fn keeps_a_long_value_once_and_gives_it_back() {
        let mut values = SharedValues::default();
        let long = text("a text long enough to share");
        let inside = [&[ARRAY, 2][..], &long, &[OBJECT, 1, 3], &long].concat();
        let kept = [&long, &inside, &inside, &text("short")].map(|value| keep(&mut values, value));
        assert_eq!(kept[0], [SHARED, 0]);
        // Of a few bytes once the long text is named rather than written.
        assert_eq!(kept[1], [ARRAY, 2, SHARED, 0, OBJECT, 1, 3, SHARED, 0]);
        assert_eq!(kept[1], kept[2]);
        assert_eq!(kept[3], text("short"));
        assert_eq!(values.len(), 1);
        let mut out = Vec::new();
        values.write(&kept[1], &mut out);
        assert_eq!(out, inside);
        assert_eq!(values.resolve(&kept[0]), long);
    }

    #[test]
    fn lets_a_value_go_with_its_last_use() {
        let mut values = SharedValues::default();
        let long = text("a text long enough to share");
        let list = [&[ARRAY, 12][..], &long.repeat(12)].concat();
        let first = keep(&mut values, &list);
        let again = keep(&mut values, &list);
        assert_eq!(first, again);
        assert_eq!(values.len(), 2);
        values.release(&first);
        assert_eq!(values.len(), 2);
        values.release(&again);
        assert_eq!(values.len(), 0);
        // Many come, share buckets and go, in another order.
        let kept: Vec<_> = (0..500)
            .map(|index| {
                keep(
                    &mut values,
                    &text(&format!("a text long enough to share, number {index}")),
                )
            })
            .collect();
        for value in kept.iter().step_by(2).chain(kept.iter().skip(1).step_by(2)) {
            let mut out = Vec::new();
            values.write(value, &mut out);
            assert_eq!(keep(&mut values, &out), *value);
            values.release(value);
            values.release(value);
        }
        assert_eq!(values.len(), 0);
    }

    #[test]
    fn finds_a_text_at_any_depth() {
        let mut values = SharedValues::default();
        let long = text("a text long enough to share");
        let list = [&[ARRAY, 9][..], &long.repeat(8), &text("icon")].concat();
        let nested = [&[OBJECT, 1, 4][..], &list].concat();
        let kept = [&nested, &long, &text("icon")].map(|value| keep(&mut values, value));
        let found = |sought: &str| {
            let mut search = TextSearch::new(&values, sought);
            kept.each_ref().map(|value| search.is_in(value))
        };
        assert_eq!(found("icon"), [true, false, true]);
        assert_eq!(found("a text long enough to share"), [true, true, false]);
        assert_eq!(found("ico"), [false; 3]);
    }

    #[test]
    fn refuses_what_is_not_a_value() {
        let mut values = SharedValues::default();
        for broken in [&[ARRAY, 2, TRUE][..], &[SHARED, 0], &[42], &[]] {
            assert_eq!(values.keep(broken, 0, &Own, &mut Vec::new()), None);
        }
    }
}
