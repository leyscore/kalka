//! Layer values in a compact binary form, as the graph store keeps them.
//!
//! A value is one tag byte, then its body:
//!
//! | Tag | Value | Body |
//! | --- | --- | --- |
//! | 0 | `null` | none |
//! | 1 | `false` | none |
//! | 2 | `true` | none |
//! | 3 | number | f64, little-endian |
//! | 4 | whole number in the i32 range | zigzag varint |
//! | 5 | string | varint byte length, UTF-8 |
//! | 6 | array | varint count, then each item |
//! | 7 | object | varint count, then per entry a varint key and the value |
//! | 8 | bytes (`Uint8Array`) | varint length, the bytes |
//! | 9 | big integer | varint byte length, its decimal digits |
//! | 10 | `undefined` | none |
//! | 11 | one of the file's blobs, by index | varint index |
//!
//! Object keys are numbers from the store's key table, the same numbers that name a layer's
//! fields, so a key's text is kept once however many values use it.

pub const NULL: u8 = 0;
pub const FALSE: u8 = 1;
pub const TRUE: u8 = 2;
pub const NUMBER: u8 = 3;
pub const INT: u8 = 4;
pub const STRING: u8 = 5;
pub const ARRAY: u8 = 6;
pub const OBJECT: u8 = 7;
pub const BYTES: u8 = 8;
pub const BIGINT: u8 = 9;
pub const UNDEFINED: u8 = 10;
pub const BLOB: u8 = 11;
/// Not a value: stands for a missing one where several are read together.
pub const UNSET: u8 = 255;

/// Nesting deeper than this is refused rather than risk the stack.
pub const MAX_DEPTH: usize = 256;

pub fn write_varint(out: &mut Vec<u8>, mut value: u64) {
    while value >= 0x80 {
        out.push((value as u8) | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

/// A varint at `at`, and where it ends.
#[inline]
pub fn read_varint(bytes: &[u8], at: usize) -> Option<(u64, usize)> {
    // Most are a key or a short length, of one byte.
    match *bytes.get(at)? {
        byte if byte & 0x80 == 0 => Some((u64::from(byte), at + 1)),
        _ => read_long_varint(bytes, at),
    }
}

fn read_long_varint(bytes: &[u8], mut at: usize) -> Option<(u64, usize)> {
    let mut value = 0u64;
    let mut shift = 0;
    loop {
        let byte = *bytes.get(at)?;
        at += 1;
        if shift >= 64 {
            return None;
        }
        value |= u64::from(byte & 0x7f) << shift;
        if byte & 0x80 == 0 {
            return Some((value, at));
        }
        shift += 7;
    }
}

fn read_len(bytes: &[u8], at: usize) -> Option<(usize, usize)> {
    let (len, at) = read_varint(bytes, at)?;
    let len = usize::try_from(len).ok()?;
    (at.checked_add(len)? <= bytes.len()).then_some((len, at))
}

/// Where the value starting at `at` ends, or `None` when the bytes do not hold a whole value.
pub fn skip(bytes: &[u8], at: usize) -> Option<usize> {
    skip_at(bytes, at, 0)
}

fn skip_at(bytes: &[u8], at: usize, depth: usize) -> Option<usize> {
    if depth > MAX_DEPTH {
        return None;
    }
    let tag = *bytes.get(at)?;
    if tag != ARRAY && tag != OBJECT {
        return skip_scalar(bytes, at);
    }
    let (count, mut at) = read_varint(bytes, at + 1)?;
    for _ in 0..count {
        if tag == OBJECT {
            at = read_varint(bytes, at)?.1;
        }
        at = skip_at(bytes, at, depth + 1)?;
    }
    Some(at)
}

/// `skip` for a value that holds no other; `None` for an array or an object.
#[inline]
pub fn skip_scalar(bytes: &[u8], at: usize) -> Option<usize> {
    let tag = *bytes.get(at)?;
    let at = at + 1;
    match tag {
        NULL | FALSE | TRUE | UNDEFINED => Some(at),
        NUMBER => (at + 8 <= bytes.len()).then_some(at + 8),
        INT | BLOB => read_varint(bytes, at).map(|(_, end)| end),
        STRING | BYTES | BIGINT => {
            let (len, at) = read_len(bytes, at)?;
            if tag == STRING {
                std::str::from_utf8(&bytes[at..at + len]).ok()?;
            }
            Some(at + len)
        }
        _ => None,
    }
}

/// Whether `bytes` hold exactly one value.
pub fn is_value(bytes: &[u8]) -> bool {
    skip(bytes, 0) == Some(bytes.len())
}

/// How many bytes `write_varint` writes for a number.
pub fn varint_length(value: u64) -> usize {
    (64 - (value | 1).leading_zeros() as usize).div_ceil(7)
}

/// Whether two values hold the same, whatever order an object's entries come in.
pub fn same(left: &[u8], right: &[u8]) -> bool {
    left == right || same_parts(left, right).unwrap_or(false)
}

fn same_parts(left: &[u8], right: &[u8]) -> Option<bool> {
    let tag = *left.first()?;
    if tag != *right.first()? || (tag != ARRAY && tag != OBJECT) {
        return Some(false);
    }
    let left = parts(left, tag)?;
    let right = parts(right, tag)?;
    if left.len() != right.len() {
        return Some(false);
    }
    Some(left.iter().enumerate().all(|(index, (key, value))| {
        let other = match tag {
            ARRAY => right.get(index),
            _ => right.iter().find(|(other, _)| other == key),
        };
        other.is_some_and(|(_, other)| same(value, other))
    }))
}

/// An array's items, each with key 0, or an object's entries.
fn parts(bytes: &[u8], tag: u8) -> Option<Vec<(u64, &[u8])>> {
    let (count, mut at) = read_varint(bytes, 1)?;
    let mut parts = Vec::new();
    for _ in 0..count {
        let mut key = 0;
        if tag == OBJECT {
            (key, at) = read_varint(bytes, at)?;
        }
        let end = skip(bytes, at)?;
        parts.push((key, &bytes[at..end]));
        at = end;
    }
    Some(parts)
}

/// A number value: the compact form when the number is a whole i32 and not -0.
pub fn write_number(out: &mut Vec<u8>, number: f64) {
    if number.fract() == 0.0
        && number >= f64::from(i32::MIN)
        && number <= f64::from(i32::MAX)
        && !(number == 0.0 && number.is_sign_negative())
    {
        out.push(INT);
        let int = number as i32;
        write_varint(out, ((int << 1) ^ (int >> 31)) as u32 as u64);
    } else {
        out.push(NUMBER);
        out.extend_from_slice(&number.to_le_bytes());
    }
}

/// The number a value holds, if it is one.
pub fn read_number(bytes: &[u8]) -> Option<f64> {
    match *bytes.first()? {
        NUMBER => Some(f64::from_le_bytes(bytes.get(1..9)?.try_into().ok()?)),
        INT => {
            let (zigzag, _) = read_varint(bytes, 1)?;
            let zigzag = u32::try_from(zigzag).ok()?;
            Some(f64::from(((zigzag >> 1) as i32) ^ -((zigzag & 1) as i32)))
        }
        _ => None,
    }
}

/// The UTF-8 bytes of an encoded text; `None` for any other value.
pub fn string_bytes(bytes: &[u8]) -> Option<&[u8]> {
    if *bytes.first()? != STRING {
        return None;
    }
    let (length, start) = read_varint(bytes, 1)?;
    bytes.get(start..start.checked_add(usize::try_from(length).ok()?)?)
}

pub fn write_string(out: &mut Vec<u8>, text: &str) {
    out.push(STRING);
    write_varint(out, text.len() as u64);
    out.extend_from_slice(text.as_bytes());
}

pub fn write_bytes(out: &mut Vec<u8>, bytes: &[u8]) {
    out.push(BYTES);
    write_varint(out, bytes.len() as u64);
    out.extend_from_slice(bytes);
}

pub fn write_bigint(out: &mut Vec<u8>, digits: &str) {
    out.push(BIGINT);
    write_varint(out, digits.len() as u64);
    out.extend_from_slice(digits.as_bytes());
}

pub fn write_blob(out: &mut Vec<u8>, index: usize) {
    out.push(BLOB);
    write_varint(out, index as u64);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_values_may_order_their_entries_differently() {
        let one = [OBJECT, 2, 1, TRUE, 2, ARRAY, 1, INT, 4];
        let other = [OBJECT, 2, 2, ARRAY, 1, INT, 4, 1, TRUE];
        assert!(same(&one, &other));
        assert!(!same(&one, &[OBJECT, 2, 2, ARRAY, 1, INT, 6, 1, TRUE]));
        assert!(!same(&one, &[OBJECT, 1, 1, TRUE]));
        assert!(!same(&[ARRAY, 2, TRUE, FALSE], &[ARRAY, 2, FALSE, TRUE]));
    }

    #[test]
    fn numbers_round_trip_in_their_shortest_form() {
        for number in [
            0.0,
            -0.0,
            1.0,
            -1.0,
            2.5,
            1e300,
            f64::NAN,
            i32::MAX as f64,
            -2e9,
        ] {
            let mut out = Vec::new();
            write_number(&mut out, number);
            let back = read_number(&out).unwrap();
            assert!(back == number || (back.is_nan() && number.is_nan()));
            assert_eq!(back.is_sign_negative(), number.is_sign_negative());
            assert!(is_value(&out));
        }
        let mut small = Vec::new();
        write_number(&mut small, 12.0);
        assert_eq!(small, [INT, 24]);
    }

    #[test]
    fn skips_nested_values_and_refuses_broken_ones() {
        // { 3: [ "ab", null ], 4: bytes [1] }
        let value = [
            OBJECT, 2, 3, ARRAY, 2, STRING, 2, b'a', b'b', NULL, 4, BYTES, 1, 1,
        ];
        assert!(is_value(&value));
        assert!(!is_value(&value[..value.len() - 1]));
        assert!(!is_value(&[STRING, 1, 0xff]));
        assert!(!is_value(&[42]));
        let deep: Vec<u8> = std::iter::repeat_n([ARRAY, 1], 300)
            .flatten()
            .chain([NULL])
            .collect();
        assert!(!is_value(&deep));
    }
}
