//! Many layers added to a store in one call, as another thread wrote them.
//!
//! The writer has a key table and a list of blobs of its own, so the numbers its values use are
//! not this engine's: each value is copied with its keys and blobs renumbered.
//!
//! A batch is a u32 length and, for each of the writer's keys, its number here as a u32; the
//! u32 number the writer's first blob has here; then per layer its id as a string value, a
//! varint count of fields, and that many `[varint key][value]`. Every u32 is little-endian.

use std::ops::Range;

use super::{value, Store};

/// What the numbers inside a batch's values stand for here.
struct Renumbering {
    keys: Vec<u32>,
    first_blob: u64,
}

impl Renumbering {
    fn key(&self, key: u64) -> Option<u32> {
        self.keys.get(usize::try_from(key).ok()?).copied()
    }
}

fn read_u32(bytes: &[u8], at: usize) -> Option<(u32, usize)> {
    let end = at.checked_add(4)?;
    let number = u32::from_le_bytes(bytes.get(at..end)?.try_into().ok()?);
    Some((number, end))
}

/// Copies the value at `at` to `out`, renumbered; where it ends, or `None` when it is not one.
fn copy_value(
    bytes: &[u8],
    at: usize,
    numbers: &Renumbering,
    out: &mut Vec<u8>,
    depth: usize,
) -> Option<usize> {
    if depth > value::MAX_DEPTH {
        return None;
    }
    let tag = *bytes.get(at)?;
    match tag {
        value::ARRAY | value::OBJECT => {
            let (count, mut next) = value::read_varint(bytes, at + 1)?;
            out.push(tag);
            value::write_varint(out, count);
            for _ in 0..count {
                if tag == value::OBJECT {
                    let (key, start) = value::read_varint(bytes, next)?;
                    value::write_varint(out, u64::from(numbers.key(key)?));
                    next = start;
                }
                next = copy_value(bytes, next, numbers, out, depth + 1)?;
            }
            Some(next)
        }
        value::BLOB => {
            let (index, end) = value::read_varint(bytes, at + 1)?;
            out.push(tag);
            value::write_varint(out, index.checked_add(numbers.first_blob)?);
            Some(end)
        }
        _ => {
            let end = value::skip(bytes, at)?;
            out.extend_from_slice(&bytes[at..end]);
            Some(end)
        }
    }
}

impl Store {
    /// Adds a batch's layers, each without a parent, and gives their slots in batch order. A
    /// batch that is not whole, or that names a layer the store has, adds none.
    pub fn load_batch(&mut self, batch: &[u8]) -> Result<Vec<u32>, String> {
        let mut slots = Vec::new();
        let loaded = self.load_layers(batch, &mut slots);
        if let Err(message) = loaded {
            for slot in slots {
                self.delete(slot)?;
            }
            return Err(message);
        }
        Ok(slots)
    }

    fn load_layers(&mut self, batch: &[u8], slots: &mut Vec<u32>) -> Result<(), String> {
        const CUT: &str = "A batch of layers ends early";
        let (count, mut at) = read_u32(batch, 0).ok_or(CUT)?;
        let mut keys = Vec::new();
        for _ in 0..count {
            let (key, next) = read_u32(batch, at).ok_or(CUT)?;
            keys.push(key);
            at = next;
        }
        let (first_blob, mut at) = read_u32(batch, at).ok_or(CUT)?;
        let numbers = Renumbering {
            keys,
            first_blob: u64::from(first_blob),
        };
        let (mut copied, mut entries) = (Vec::new(), Vec::new());
        while at < batch.len() {
            let end = value::skip(batch, at).ok_or(CUT)?;
            let id = value::string_bytes(&batch[at..end])
                .and_then(|id| std::str::from_utf8(id).ok())
                .ok_or("A layer's id is not a text")?;
            let slot = self.create(id)?;
            slots.push(slot);
            let (count, mut next) = value::read_varint(batch, end).ok_or(CUT)?;
            copied.clear();
            entries.clear();
            for _ in 0..count {
                let (key, start) = value::read_varint(batch, next).ok_or(CUT)?;
                let key = numbers.key(key).ok_or("A field's key has no name")?;
                let from = copied.len();
                next = copy_value(batch, start, &numbers, &mut copied, 0).ok_or(CUT)?;
                entries.push((key, from..copied.len()));
            }
            self.fill(slot, &mut entries, &copied)?;
            at = next;
        }
        Ok(())
    }

    /// Gives a new layer its fields, each a key and where its value sits in `values`.
    fn fill(
        &mut self,
        slot: u32,
        entries: &mut [(u32, Range<usize>)],
        values: &[u8],
    ) -> Result<(), String> {
        let index = slot as usize;
        entries.sort_unstable_by_key(|entry| entry.0);
        if entries.windows(2).any(|pair| pair[0].0 == pair[1].0) {
            return Err("A layer sets a field twice".into());
        }
        // Keys take one or two bytes in practice.
        let mut buffer = Vec::with_capacity(values.len() + entries.len() * 2);
        for (key, range) in entries {
            let value = &values[range.clone()];
            if let Some(column) = self.number_column(*key) {
                self.numbers[column][index] = value::read_number(value)
                    .ok_or_else(|| format!("Field {key} takes a number"))?;
            } else if self
                .defaults
                .get(key)
                .is_none_or(|default| **default != *value)
            {
                value::write_varint(&mut buffer, u64::from(*key));
                buffer.extend_from_slice(value);
                Self::mark(&mut self.setters, *key, index, true);
            }
        }
        // Kept for as long as the layer is left alone, so without the room to spare.
        buffer.shrink_to_fit();
        self.fields[index] = buffer;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::super::Keys;
    use super::value::*;
    use super::*;

    /// A batch whose key 0 is `keys[0]` here, and so on, and whose first blob is `first_blob`.
    /// A layer's id and its fields, by key number, written as values.
    type Layer<'a> = (&'a str, &'a [(u64, Vec<u8>)]);

    fn batch(keys: &[u32], first_blob: u32, layers: &[Layer]) -> Vec<u8> {
        let mut out = (keys.len() as u32).to_le_bytes().to_vec();
        for key in keys.iter().chain([&first_blob]) {
            out.extend(key.to_le_bytes());
        }
        for (id, fields) in layers {
            write_string(&mut out, id);
            write_varint(&mut out, fields.len() as u64);
            for (key, value) in *fields {
                write_varint(&mut out, *key);
                out.extend(value);
            }
        }
        out
    }

    #[test]
    fn renumbers_keys_and_blobs() {
        let mut keys = Keys::default();
        let mut store = Store::new(&mut keys);
        let (fills, blob, x) = (keys.id("fills"), keys.id("blob"), keys.id("x"));
        // In the batch: 0 is `x`, 1 is `blob`, 2 is `fills`.
        let paint = [ARRAY, 1, OBJECT, 1, 1, BLOB, 2].to_vec();
        let bytes = batch(
            &[x, blob, fills],
            300,
            &[("1:1", &[(2, paint), (0, vec![INT, 20])]), ("1:2", &[])],
        );
        let slots = store.load_batch(&bytes).unwrap();
        assert_eq!(slots.len(), 2);
        assert_eq!(store.slot("1:2"), Some(slots[1]));
        assert_eq!(store.number(slots[0], 0).unwrap(), 10.0);
        let mut expected = vec![ARRAY, 1, OBJECT, 1, blob as u8, BLOB];
        write_varint(&mut expected, 302);
        let mut read = Vec::new();
        assert!(store.get(slots[0], fills, &mut read).unwrap());
        assert_eq!(read, expected);
        assert_eq!(store.slots_setting(&[fills]), [slots[0]]);
    }

    #[test]
    fn adds_nothing_from_a_batch_it_cannot_take() {
        let mut keys = Keys::default();
        let mut store = Store::new(&mut keys);
        let name = keys.id("name");
        store.create("1:2").unwrap();
        let taken = batch(&[name], 0, &[("1:1", &[]), ("1:2", &[])]);
        assert!(store.load_batch(&taken).is_err());
        let whole = batch(&[name], 0, &[("1:3", &[(0, vec![TRUE])])]);
        assert!(store.load_batch(&whole[..whole.len() - 1]).is_err());
        let unnamed = batch(&[name], 0, &[("1:3", &[(1, vec![TRUE])])]);
        assert!(store.load_batch(&unnamed).is_err());
        assert_eq!(store.len(), 1);
        assert_eq!(store.load_batch(&whole).unwrap().len(), 1);
    }
}
