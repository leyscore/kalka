//! The scene graph's layers, kept in the engine's memory rather than as JavaScript objects.
//!
//! A store holds one document's layers. Each layer has a slot: a small number that stays the
//! same while the layer lives, and that JavaScript holds instead of the layer's fields. The
//! tree (parent and children) and the numbers read most (place, size, rotation, opacity) sit in
//! columns, one entry per slot. Every other field is a value in the compact form of `value`,
//! kept per layer in one buffer and left out while it equals the field's default, so a layer
//! costs about what it says rather than what every field would. The longer values are kept once
//! for all the layers that hold them (`shared`).

mod batch;
mod shared;
pub mod value;

use std::collections::HashMap;

use crate::names::{NameHash, RecentNames};
use shared::TextSearch;
pub use shared::{Own, SharedValues};

/// No slot: a layer without a parent, or an id the store does not hold.
pub const NONE: u32 = u32::MAX;

/// Field names, and object keys inside values, by number. Shared by every store, so a key's
/// number means the same in every document and JavaScript learns each one once.
#[derive(Default)]
pub struct Keys {
    by_name: HashMap<Box<str>, u32, NameHash>,
    names: Vec<Box<str>>,
    recent: RecentNames,
}

impl Keys {
    pub fn id(&mut self, name: &str) -> u32 {
        if let Some(id) = self.recent.guess(name, 0) {
            if self.name(id) == Some(name) {
                return id;
            }
        }
        let id = self.number(name);
        self.recent.note(name, 0, id);
        id
    }

    fn number(&mut self, name: &str) -> u32 {
        if let Some(&id) = self.by_name.get(name) {
            return id;
        }
        let id = self.names.len() as u32;
        self.names.push(name.into());
        self.by_name.insert(name.into(), id);
        id
    }

    pub fn find(&self, name: &str) -> Option<u32> {
        self.by_name.get(name).copied()
    }

    pub fn name(&self, id: u32) -> Option<&str> {
        self.names.get(id as usize).map(|name| &**name)
    }

    pub fn len(&self) -> usize {
        self.names.len()
    }

    pub fn is_empty(&self) -> bool {
        self.names.is_empty()
    }
}

/// The fields kept in number columns, in column order.
pub const NUMBER_FIELDS: [&str; 6] = ["x", "y", "width", "height", "rotation", "opacity"];

/// The fields most searches and partial reads are after. Their keys are the lowest, so they sit
/// first in each layer's buffer and are found without stepping over the rest.
const FIRST_FIELDS: [&str; 10] = [
    "type",
    "parentId",
    "childIds",
    "name",
    "pluginData",
    "fontFamily",
    "fontWeight",
    "italic",
    "styleRuns",
    "text",
];

/// One document's layers.
pub struct Store {
    /// The key of each column of `NUMBER_FIELDS`.
    number_keys: [u32; NUMBER_FIELDS.len()],
    by_id: HashMap<Box<str>, u32, NameHash>,
    ids: Vec<Option<Box<str>>>,
    free: Vec<u32>,
    parent: Vec<u32>,
    children: Vec<Vec<u32>>,
    numbers: [Vec<f64>; NUMBER_FIELDS.len()],
    /// Per layer, its other fields as `[varint key][varint length][value]…`, keys ascending. The
    /// length lets a read step over the fields before the one it wants.
    fields: Vec<Vec<u8>>,
    /// Per key, one bit per slot: whether the layer's buffer has the field. What makes finding
    /// layers by field a matter of reading bits rather than every buffer.
    setters: Vec<Vec<u64>>,
    /// By key, the value a layer has when its buffer leaves the field out.
    defaults: Vec<Option<Box<[u8]>>>,
    /// The values the buffers and defaults name rather than hold.
    shared: SharedValues,
}

impl Store {
    pub fn new(keys: &mut Keys) -> Self {
        let number_keys = NUMBER_FIELDS.map(|name| keys.id(name));
        for name in FIRST_FIELDS {
            keys.id(name);
        }
        Store {
            number_keys,
            by_id: HashMap::default(),
            ids: Vec::new(),
            free: Vec::new(),
            parent: Vec::new(),
            children: Vec::new(),
            numbers: Default::default(),
            fields: Vec::new(),
            setters: Vec::new(),
            defaults: Vec::new(),
            shared: SharedValues::default(),
        }
    }

    /// How many layers the store holds.
    pub fn len(&self) -> usize {
        self.by_id.len()
    }

    pub fn is_empty(&self) -> bool {
        self.by_id.is_empty()
    }

    /// Sets the value a field has on a layer that does not set it. Layers keep the values they
    /// set: a field set to its default stays out of their buffers from then on.
    pub fn set_default(&mut self, key: u32, value: &[u8]) -> Result<(), String> {
        if !value::is_value(value) {
            return Err("The default is not a value".into());
        }
        if self.number_column(key).is_some() {
            return Err("A number column has no default".into());
        }
        let index = key as usize;
        if self.defaults.len() <= index {
            self.defaults.resize_with(index + 1, || None);
        }
        let kept = self.kept(value)?;
        if let Some(old) = self.defaults[index].replace(kept.into()) {
            self.shared.release(&old);
        }
        Ok(())
    }

    /// A value from outside as the store keeps it.
    fn kept(&mut self, value: &[u8]) -> Result<Vec<u8>, String> {
        let mut kept = Vec::with_capacity(value.len().min(64));
        match self.shared.keep(value, 0, &Own, &mut kept) {
            Some(end) if end == value.len() => Ok(kept),
            _ => Err("The field's value is not a value".into()),
        }
    }

    fn default_of(&self, key: u32) -> Option<&[u8]> {
        self.defaults.get(key as usize)?.as_deref()
    }

    fn number_column(&self, key: u32) -> Option<usize> {
        self.number_keys.iter().position(|&column| column == key)
    }

    /// Adds a layer with every field at its default, no parent and no children.
    pub fn create(&mut self, id: &str) -> Result<u32, String> {
        if self.by_id.contains_key(id) {
            return Err(format!("A layer already has the id {id}"));
        }
        let slot = match self.free.pop() {
            Some(slot) => {
                let index = slot as usize;
                self.ids[index] = Some(id.into());
                self.parent[index] = NONE;
                self.children[index].clear();
                for column in &mut self.numbers {
                    column[index] = 0.0;
                }
                self.fields[index].clear();
                slot
            }
            None => {
                let slot = u32::try_from(self.ids.len()).map_err(|_| "Too many layers")?;
                self.ids.push(Some(id.into()));
                self.parent.push(NONE);
                self.children.push(Vec::new());
                for column in &mut self.numbers {
                    column.push(0.0);
                }
                self.fields.push(Vec::new());
                slot
            }
        };
        self.numbers[5][slot as usize] = 1.0;
        self.by_id.insert(id.into(), slot);
        Ok(slot)
    }

    pub fn slot(&self, id: &str) -> Option<u32> {
        self.by_id.get(id).copied()
    }

    pub fn id(&self, slot: u32) -> Option<&str> {
        self.ids.get(slot as usize)?.as_deref()
    }

    fn live(&self, slot: u32) -> Result<usize, String> {
        match self.ids.get(slot as usize) {
            Some(Some(_)) => Ok(slot as usize),
            _ => Err(format!("No layer in slot {slot}")),
        }
    }

    /// Every live slot, in slot order.
    pub fn slots(&self) -> impl Iterator<Item = u32> + '_ {
        (0..self.ids.len() as u32).filter(|&slot| self.ids[slot as usize].is_some())
    }

    /// Removes a layer: it leaves its parent, and its children lose theirs. Its slot may be
    /// given to a later layer.
    pub fn delete(&mut self, slot: u32) -> Result<(), String> {
        let index = self.live(slot)?;
        self.detach(slot)?;
        for child in std::mem::take(&mut self.children[index]) {
            self.parent[child as usize] = NONE;
        }
        if let Some(id) = self.ids[index].take() {
            self.by_id.remove(&id);
        }
        let buffer = std::mem::take(&mut self.fields[index]);
        for entry in Entries::of(&buffer) {
            Self::mark(&mut self.setters, entry.key, index, false);
            self.shared.release(&buffer[entry.value..entry.end]);
        }
        self.free.push(slot);
        Ok(())
    }

    pub fn number(&self, slot: u32, column: usize) -> Result<f64, String> {
        let index = self.live(slot)?;
        self.numbers
            .get(column)
            .map(|values| values[index])
            .ok_or_else(|| format!("No number column {column}"))
    }

    pub fn set_number(&mut self, slot: u32, column: usize, number: f64) -> Result<(), String> {
        let index = self.live(slot)?;
        let values = self
            .numbers
            .get_mut(column)
            .ok_or_else(|| format!("No number column {column}"))?;
        values[index] = number;
        Ok(())
    }

    /// Where field `key` sits in a layer's buffer, or where its entry would be inserted.
    fn locate(buffer: &[u8], key: u32) -> Result<Entry, usize> {
        for entry in Entries::of(buffer) {
            match entry.key.cmp(&key) {
                std::cmp::Ordering::Less => {}
                std::cmp::Ordering::Equal => return Ok(entry),
                std::cmp::Ordering::Greater => return Err(entry.start),
            }
        }
        Err(buffer.len())
    }

    /// A field's value: what the layer sets, its default, or `None` for a field with neither.
    /// Number columns read as encoded numbers.
    pub fn get(&self, slot: u32, key: u32, out: &mut Vec<u8>) -> Result<bool, String> {
        let index = self.live(slot)?;
        if let Some(column) = self.number_column(key) {
            value::write_number(out, self.numbers[column][index]);
            return Ok(true);
        }
        let buffer = &self.fields[index];
        if let Ok(entry) = Self::locate(buffer, key) {
            self.shared.write(&buffer[entry.value..entry.end], out);
            return Ok(true);
        }
        match self.default_of(key) {
            Some(default) => {
                self.shared.write(default, out);
                Ok(true)
            }
            None => Ok(false),
        }
    }

    /// The values of `keys` on a layer, one after the other in that order, with `UNSET` in place
    /// of one that is neither set nor has a default.
    pub fn read(&self, slot: u32, keys: &[u32], out: &mut Vec<u8>) -> Result<(), String> {
        let index = self.live(slot)?;
        let buffer = &self.fields[index];
        for &key in keys {
            if let Some(column) = self.number_column(key) {
                value::write_number(out, self.numbers[column][index]);
            } else if let Ok(entry) = Self::locate(buffer, key) {
                self.shared.write(&buffer[entry.value..entry.end], out);
            } else if let Some(default) = self.default_of(key) {
                self.shared.write(default, out);
            } else {
                out.push(value::UNSET);
            }
        }
        Ok(())
    }

    /// Whether the layer sets the field itself, rather than taking its default.
    pub fn has_own(&self, slot: u32, key: u32) -> Result<bool, String> {
        let index = self.live(slot)?;
        Ok(self.number_column(key).is_some() || Self::locate(&self.fields[index], key).is_ok())
    }

    /// The layers, in slot order, whose field `key` is set to a text that starts with `prefix`.
    pub fn slots_starting(&self, key: u32, prefix: &str) -> Vec<u32> {
        let mut slots = self.slots_setting(&[key]);
        slots.retain(|&slot| {
            let buffer = &self.fields[slot as usize];
            Self::locate(buffer, key).is_ok_and(|entry| {
                value::string_bytes(self.shared.resolve(&buffer[entry.value..entry.end]))
                    .is_some_and(|text| text.starts_with(prefix.as_bytes()))
            })
        });
        slots
    }

    /// The layers, in slot order, with the text `text` somewhere in field `key`, at any depth.
    pub fn slots_holding(&self, key: u32, text: &str) -> Vec<u32> {
        let mut search = TextSearch::new(&self.shared, text);
        let mut slots = self.slots_setting(&[key]);
        slots.retain(|&slot| {
            let buffer = &self.fields[slot as usize];
            Self::locate(buffer, key)
                .is_ok_and(|entry| search.is_in(&buffer[entry.value..entry.end]))
        });
        slots
    }

    /// Notes whether a layer's buffer has the field `key`.
    fn mark(setters: &mut Vec<Vec<u64>>, key: u32, slot: usize, set: bool) {
        let key = key as usize;
        if !set {
            if let Some(word) = setters
                .get_mut(key)
                .and_then(|bits| bits.get_mut(slot / 64))
            {
                *word &= !(1 << (slot % 64));
            }
            return;
        }
        if setters.len() <= key {
            setters.resize_with(key + 1, Vec::new);
        }
        let bits = &mut setters[key];
        if bits.len() <= slot / 64 {
            bits.resize(slot / 64 + 1, 0);
        }
        bits[slot / 64] |= 1 << (slot % 64);
    }

    /// The layers, in slot order, whose buffer has one of `keys`.
    pub fn slots_setting(&self, keys: &[u32]) -> Vec<u32> {
        let mut any: Vec<u64> = Vec::new();
        for bits in keys
            .iter()
            .filter_map(|&key| self.setters.get(key as usize))
        {
            if any.len() < bits.len() {
                any.resize(bits.len(), 0);
            }
            for (word, more) in any.iter_mut().zip(bits) {
                *word |= more;
            }
        }
        let mut slots = Vec::new();
        for (index, mut word) in any.into_iter().enumerate() {
            while word != 0 {
                slots.push(index as u32 * 64 + word.trailing_zeros());
                word &= word - 1;
            }
        }
        slots
    }

    /// The layers, in slot order, whose field `key` is set to one of `values`.
    pub fn slots_equal(&mut self, key: u32, values: &[&[u8]]) -> Result<Vec<u32>, String> {
        let values = values
            .iter()
            .map(|value| self.kept(value))
            .collect::<Result<Vec<_>, _>>()?;
        let mut slots = self.slots_setting(&[key]);
        slots.retain(|&slot| {
            let buffer = &self.fields[slot as usize];
            Self::locate(buffer, key).is_ok_and(|entry| {
                values
                    .iter()
                    .any(|it| **it == buffer[entry.value..entry.end])
            })
        });
        for value in &values {
            self.shared.release(value);
        }
        Ok(slots)
    }

    /// Sets a field. A value equal to the field's default is not kept, so reading it gives the
    /// default back.
    pub fn set(&mut self, slot: u32, key: u32, bytes: &[u8]) -> Result<(), String> {
        let index = self.live(slot)?;
        if !value::is_value(bytes) {
            return Err("The field's value is not a value".into());
        }
        if let Some(column) = self.number_column(key) {
            let number =
                value::read_number(bytes).ok_or_else(|| format!("Field {key} takes a number"))?;
            self.numbers[column][index] = number;
            return Ok(());
        }
        let kept = self.kept(bytes)?;
        if self.default_of(key) == Some(&kept) {
            self.shared.release(&kept);
            return self.clear(slot, key);
        }
        let buffer = &mut self.fields[index];
        let place = match Self::locate(buffer, key) {
            Ok(entry) => {
                self.shared.release(&buffer[entry.value..entry.end]);
                entry.start..entry.end
            }
            Err(at) => {
                Self::mark(&mut self.setters, key, index, true);
                at..at
            }
        };
        buffer.splice(place, written_entry(key, &kept));
        Ok(())
    }

    /// Sets several fields at once from `[varint key][value]…`, as `set` sets each, rebuilding
    /// the layer's buffer once. Nothing is set when the bytes do not hold whole entries.
    pub fn set_many(&mut self, slot: u32, bytes: &[u8]) -> Result<(), String> {
        let index = self.live(slot)?;
        let mut changes = given_entries(bytes)?;
        // Stable, so a key given twice keeps its last value.
        changes.sort_by_key(|&(key, _)| key);
        let mut numbers = Vec::new();
        for &(key, value) in &changes {
            if let Some(column) = self.number_column(key) {
                let number = value::read_number(value)
                    .ok_or_else(|| format!("Field {key} takes a number"))?;
                numbers.push((column, number));
            }
        }
        let old = std::mem::take(&mut self.fields[index]);
        let current: Vec<_> = Entries::of(&old)
            .map(|entry| (entry.key, &old[entry.value..entry.end]))
            .collect();
        let mut buffer = Vec::with_capacity(old.len());
        let (mut a, mut b) = (0, 0);
        while a < current.len() || b < changes.len() {
            let take_change =
                b < changes.len() && (a >= current.len() || changes[b].0 <= current[a].0);
            if !take_change {
                let (key, value) = current[a];
                write_entry(&mut buffer, key, value);
                a += 1;
                continue;
            }
            while b + 1 < changes.len() && changes[b + 1].0 == changes[b].0 {
                b += 1;
            }
            let (key, value) = changes[b];
            b += 1;
            if a < current.len() && current[a].0 == key {
                self.shared.release(current[a].1);
                a += 1;
            }
            if self.number_column(key).is_some() {
                continue;
            }
            // Looked at whole by `given_entries`, so it is a value.
            let kept = self.kept(value)?;
            let is_default = self.default_of(key) == Some(&kept);
            if is_default {
                self.shared.release(&kept);
            } else {
                write_entry(&mut buffer, key, &kept);
            }
            Self::mark(&mut self.setters, key, index, !is_default);
        }
        self.fields[index] = buffer;
        for (column, number) in numbers {
            self.numbers[column][index] = number;
        }
        Ok(())
    }

    /// Makes the field take its default again.
    pub fn clear(&mut self, slot: u32, key: u32) -> Result<(), String> {
        let index = self.live(slot)?;
        let buffer = &mut self.fields[index];
        if let Ok(entry) = Self::locate(buffer, key) {
            self.shared.release(&buffer[entry.value..entry.end]);
            buffer.drain(entry.start..entry.end);
            Self::mark(&mut self.setters, key, index, false);
        }
        Ok(())
    }

    /// Every field the layer sets itself, as `[varint key][value]…` in key order.
    pub fn own_fields(&self, slot: u32) -> Result<Vec<u8>, String> {
        let buffer = &self.fields[self.live(slot)?];
        let mut out = Vec::with_capacity(buffer.len());
        for entry in Entries::of(buffer) {
            value::write_varint(&mut out, u64::from(entry.key));
            self.shared.write(&buffer[entry.value..entry.end], &mut out);
        }
        Ok(out)
    }

    pub fn parent(&self, slot: u32) -> Result<u32, String> {
        Ok(self.parent[self.live(slot)?])
    }

    pub fn children(&self, slot: u32) -> Result<&[u32], String> {
        Ok(&self.children[self.live(slot)?])
    }

    /// Takes a layer out of its parent's children; it keeps its own.
    pub fn detach(&mut self, slot: u32) -> Result<(), String> {
        let index = self.live(slot)?;
        let parent = self.parent[index];
        if parent != NONE {
            self.children[parent as usize].retain(|&child| child != slot);
            self.parent[index] = NONE;
        }
        Ok(())
    }

    /// Puts a layer among `parent`'s children at `position`, or last when `position` is past
    /// the end, taking it out of its old parent first. Refuses a move into itself or one of
    /// its descendants.
    pub fn insert_child(&mut self, parent: u32, slot: u32, position: usize) -> Result<(), String> {
        self.live(parent)?;
        self.live(slot)?;
        let mut ancestor = parent;
        while ancestor != NONE {
            if ancestor == slot {
                return Err("A layer cannot go inside itself".into());
            }
            ancestor = self.parent[ancestor as usize];
        }
        self.detach(slot)?;
        let siblings = &mut self.children[parent as usize];
        siblings.insert(position.min(siblings.len()), slot);
        self.parent[slot as usize] = parent;
        Ok(())
    }

    /// Bytes the store holds for its layers, not counting spare capacity: what a document
    /// costs here, to compare with the same layers as JavaScript objects.
    pub fn byte_size(&self) -> usize {
        let per_slot = std::mem::size_of::<u32>() * 2
            + std::mem::size_of::<Vec<u32>>()
            + std::mem::size_of::<Vec<u8>>()
            + std::mem::size_of::<Option<Box<str>>>()
            + NUMBER_FIELDS.len() * std::mem::size_of::<f64>();
        let ids: usize = self.by_id.keys().map(|id| id.len() * 2 + 16).sum();
        let children: usize = self.children.iter().map(|list| list.len() * 4).sum();
        let fields: usize = self.fields.iter().map(Vec::len).sum();
        let setters: usize = self.setters.iter().map(|bits| bits.len() * 8).sum();
        self.ids.len() * per_slot + ids + children + fields + setters + self.shared.byte_size()
    }
}

/// Where one field sits in a layer's buffer.
struct Entry {
    key: u32,
    start: usize,
    value: usize,
    end: usize,
}

/// The fields of a layer's buffer, which the store wrote, in key order.
struct Entries<'a> {
    buffer: &'a [u8],
    at: usize,
}

impl<'a> Entries<'a> {
    fn of(buffer: &'a [u8]) -> Self {
        Entries { buffer, at: 0 }
    }
}

impl Iterator for Entries<'_> {
    type Item = Entry;

    #[inline]
    fn next(&mut self) -> Option<Entry> {
        let start = self.at;
        let (key, at) = value::read_varint(self.buffer, start)?;
        let (length, value) = value::read_varint(self.buffer, at)?;
        let end = value + length as usize;
        self.at = end;
        Some(Entry {
            key: key as u32,
            start,
            value,
            end,
        })
    }
}

fn write_entry(buffer: &mut Vec<u8>, key: u32, value: &[u8]) {
    value::write_varint(buffer, u64::from(key));
    value::write_varint(buffer, value.len() as u64);
    buffer.extend_from_slice(value);
}

fn written_entry(key: u32, value: &[u8]) -> Vec<u8> {
    let mut entry = Vec::with_capacity(value.len() + 6);
    write_entry(&mut entry, key, value);
    entry
}

/// The `(key, value)` entries of `[varint key][value]…` bytes from outside the store.
fn given_entries(bytes: &[u8]) -> Result<Vec<(u32, &[u8])>, String> {
    let mut entries = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let (key, start) =
            value::read_varint(bytes, at).ok_or("The fields end in the middle of a key")?;
        let key = u32::try_from(key).map_err(|_| "A field key is too large")?;
        let end = value::skip(bytes, start).ok_or("A field's value is not a value")?;
        entries.push((key, &bytes[start..end]));
        at = end;
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::value::*;
    use super::*;

    fn string(text: &str) -> Vec<u8> {
        let mut out = Vec::new();
        write_string(&mut out, text);
        out
    }

    fn read(store: &Store, slot: u32, key: u32) -> Option<Vec<u8>> {
        let mut out = Vec::new();
        store.get(slot, key, &mut out).unwrap().then_some(out)
    }

    #[test]
    fn keeps_fields_and_leaves_defaults_out() {
        let mut keys = Keys::default();
        let mut store = Store::new(&mut keys);
        let (name, kind, x) = (keys.id("name"), keys.id("type"), keys.id("x"));
        store.set_default(name, &string("Layer")).unwrap();
        let slot = store.create("1:2").unwrap();
        assert_eq!(read(&store, slot, name), Some(string("Layer")));
        assert_eq!(read(&store, slot, kind), None);
        store.set(slot, kind, &string("FRAME")).unwrap();
        store.set(slot, name, &string("Card")).unwrap();
        assert_eq!(read(&store, slot, name), Some(string("Card")));
        assert_eq!(read(&store, slot, kind), Some(string("FRAME")));
        // Back to the default: the buffer no longer holds the name.
        store.set(slot, name, &string("Layer")).unwrap();
        assert!(!store.has_own(slot, name).unwrap());
        assert_eq!(
            store.own_fields(slot).unwrap().len(),
            1 + string("FRAME").len()
        );
        store.set(slot, x, &[INT, 20]).unwrap();
        assert_eq!(store.number(slot, 0).unwrap(), 10.0);
        assert!(store.set(slot, x, &string("10")).is_err());
        assert_eq!(store.number(slot, 5).unwrap(), 1.0);
        let mut some = Vec::new();
        store
            .read(slot, &[x, keys.id("text"), name], &mut some)
            .unwrap();
        assert_eq!(some, [&[INT, 20, UNSET][..], &string("Layer")].concat());
        store.clear(slot, kind).unwrap();
        assert_eq!(read(&store, slot, kind), None);
    }

    #[test]
    fn finds_layers_by_what_they_set() {
        let mut keys = Keys::default();
        let mut store = Store::new(&mut keys);
        let (kind, name, shader) = (keys.id("type"), keys.id("name"), keys.id("shader"));
        let [page, frame, text] = ["0:1", "1:1", "1:2"].map(|id| store.create(id).unwrap());
        for (slot, value) in [(page, "CANVAS"), (frame, "FRAME"), (text, "TEXT")] {
            store.set(slot, kind, &string(value)).unwrap();
        }
        store.set(frame, name, &string("TEXT")).unwrap();
        store.set(text, shader, &[TRUE]).unwrap();
        let mut equal = |key, values: &[&[u8]]| store.slots_equal(key, values).unwrap();
        assert_eq!(
            equal(kind, &[&string("TEXT"), &string("CANVAS")]),
            [page, text]
        );
        assert_eq!(equal(name, &[&string("TEXT")]), [frame]);
        assert!(equal(kind, &[]).is_empty());
        assert_eq!(store.slots_starting(name, "TE"), [frame]);
        assert!(store.slots_starting(name, "TEXTS").is_empty());
        assert!(store.slots_starting(shader, "").is_empty());
        assert_eq!(store.slots_holding(name, "TEXT"), [frame]);
        assert!(store.slots_holding(name, "TE").is_empty());
        assert_eq!(store.slots_setting(&[shader]), [text]);
        assert_eq!(store.slots_setting(&[shader, name]), [frame, text]);
        assert!(store.slots_setting(&[]).is_empty());
        // Setting several, clearing, going back to the default and deleting all keep up.
        let mut both = Vec::new();
        for (key, value) in [(name, string("Hero")), (shader, vec![TRUE])] {
            write_varint(&mut both, u64::from(key));
            both.extend(value);
        }
        store.set_many(page, &both).unwrap();
        assert_eq!(store.slots_setting(&[shader]), [page, text]);
        store.set_default(name, &string("Hero")).unwrap();
        store.set(page, name, &string("Hero")).unwrap();
        assert_eq!(store.slots_setting(&[name]), [frame]);
        store.clear(page, shader).unwrap();
        store.delete(text).unwrap();
        assert!(store.slots_setting(&[shader]).is_empty());
        assert_eq!(store.slots_setting(&[kind]), [page, frame]);
    }

    #[test]
    fn keeps_the_tree_and_refuses_cycles() {
        let mut keys = Keys::default();
        let mut store = Store::new(&mut keys);
        let [page, frame, text] = ["0:1", "1:1", "1:2"].map(|id| store.create(id).unwrap());
        store.insert_child(page, frame, 0).unwrap();
        store.insert_child(frame, text, 9).unwrap();
        assert_eq!(store.children(page).unwrap(), [frame]);
        assert_eq!(store.parent(text).unwrap(), frame);
        assert!(store.insert_child(text, page, 0).is_err());
        assert!(store.insert_child(text, frame, 0).is_err());
        store.insert_child(page, text, 0).unwrap();
        assert_eq!(store.children(page).unwrap(), [text, frame]);
        assert!(store.children(frame).unwrap().is_empty());
        store.delete(page).unwrap();
        assert_eq!(store.parent(text).unwrap(), NONE);
        assert_eq!(store.slot("0:1"), None);
        assert!(store.number(page, 0).is_err());
        // The slot is reused, clean.
        let again = store.create("2:1").unwrap();
        assert_eq!(again, page);
        assert!(store.children(again).unwrap().is_empty());
        assert_eq!(store.len(), 3);
    }
}
