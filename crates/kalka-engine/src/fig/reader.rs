//! An open `.fig` message, whose layers are converted a few at a time.
//!
//! Only layers that need nothing beyond their own record: no component, instance, shared style
//! or variable, which the caller tells apart by the fields a record holds. Those are converted
//! here straight into a batch (`graph::batch`), as JavaScript's conversion and `packLayers`
//! would make it, without an object being made for any of them.

use std::collections::HashMap;

use super::convert;
use super::convert::record::Record;
use super::convert::sections::{Blanks, Sections};
use crate::graph::{value, Keys, Own, SharedValues, Store, NONE, NUMBER_FIELDS};
use crate::json::Json;
use crate::kiwi::{take_part, Object, Schema, Type, Value};

/// A layer's fields as compact values, at their keys.
type Fields = Vec<Option<Box<[u8]>>>;

pub struct Reader {
    schema: Schema,
    /// The records' definition in the schema.
    record: usize,
    message: Vec<u8>,
    /// The message's blobs one after the other, and where each ends.
    blobs: Vec<u8>,
    blob_ends: Vec<usize>,
    keys: Keys,
    /// Per layer type, the value a new layer has in each field a batch leaves out when it is the
    /// same.
    usual: HashMap<String, Fields>,
    /// Per layer type, what the conversion gives a record for the fields it lacks, less what is
    /// as in `usual`.
    blanks: HashMap<String, Blanks>,
}

/// Whether a new layer has the same in this field, so that a batch leaves it out.
fn is_usual(usual: &Fields, key: u32, value: &[u8]) -> bool {
    let known = usual.get(key as usize).and_then(|known| known.as_deref());
    known.is_some_and(|known| value::same(known, value))
}

/// `Reader::blanks`.
fn blanks(
    schema: &Schema,
    record: usize,
    usual: &HashMap<String, Fields>,
    keys: Keys,
) -> Result<(HashMap<String, Blanks>, Keys), String> {
    let mut json = Json::values(keys);
    let always = Known::new(&mut json).always;
    let mut blanks = HashMap::new();
    for (kind, usual) in usual {
        let mut noted = Blanks::default();
        let sections = Sections::note(&mut noted);
        let record = Record::empty(schema, record);
        convert::write_sections(&mut json, &record, kind, &[], true, sections)?;
        json.clear();
        noted.retain(|key, value| always.contains(&key) || !is_usual(usual, key, value));
        blanks.insert(kind.clone(), noted);
    }
    Ok((blanks, json.finish_values().1))
}

fn numbers(bytes: &[u8]) -> impl Iterator<Item = u32> + '_ {
    bytes
        .chunks_exact(4)
        .map(|chunk| u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
}

/// The fields of a batch's layers by the layers' ids, keys numbered by `keys`.
fn batch_fields(
    names: &[u8],
    layers: &[u8],
    keys: &mut Keys,
) -> Result<HashMap<String, Fields>, String> {
    let names = std::str::from_utf8(names).map_err(|_| "A field's name is not UTF-8")?;
    let names: Vec<u32> = names.split('\0').map(|name| keys.id(name)).collect();
    let mut batch = (names.len() as u32).to_le_bytes().to_vec();
    // The blobs a batch names come after these, and new layers hold none.
    for number in names.iter().chain([&0]) {
        batch.extend_from_slice(&number.to_le_bytes());
    }
    batch.extend_from_slice(layers);
    let mut store = Store::new(keys);
    let slots = store.load_batch(&batch)?;
    let mut fields = HashMap::new();
    for slot in slots {
        let id = store.id(slot).unwrap_or_default().to_string();
        let own = store.own_fields(slot)?;
        let mut values = vec![None; keys.len()];
        let mut at = 0;
        while at < own.len() {
            let (key, start) = value::read_varint(&own, at).ok_or("A field ends early")?;
            let end = value::skip(&own, start).ok_or("A field ends early")?;
            values[key as usize] = Some(own[start..end].into());
            at = end;
        }
        fields.insert(id, values);
    }
    Ok(fields)
}

impl Reader {
    /// Opens a message. The request is five parts, each after its u32 length, then the message:
    /// the names of the keys the next part uses, separated by NULs; per layer type, a new layer's
    /// fields as `graph::batch` lays layers out, the type as the id; the binary schema; the
    /// blobs' lengths, as u32s; and the blobs. Every number is little-endian.
    pub fn open(input: &[u8]) -> Result<Self, String> {
        let (names, rest) = take_part(input)?;
        let (layers, rest) = take_part(rest)?;
        let (schema, rest) = take_part(rest)?;
        let (blob_lengths, rest) = take_part(rest)?;
        let (blobs, message) = take_part(rest)?;
        let mut keys = Keys::default();
        let usual = batch_fields(names, layers, &mut keys)?;
        let schema = Schema::decode(schema)?;
        let record = schema
            .find("Message")
            .and_then(|root| {
                let root = &schema.definitions[root];
                let records = *root.by_name.get("nodeChanges")?;
                match root.fields[records].ty {
                    Type::Definition(record) => Some(record),
                    _ => None,
                }
            })
            .ok_or("The schema has no records")?;
        let mut end = 0;
        let blob_ends: Vec<usize> = numbers(blob_lengths)
            .map(|length| {
                end += length as usize;
                end
            })
            .collect();
        if end != blobs.len() {
            return Err("The blobs are not as long as they say".into());
        }
        let (blanks, keys) = blanks(&schema, record, &usual, keys)?;
        Ok(Reader {
            schema,
            record,
            message: message.to_vec(),
            blobs: blobs.to_vec(),
            blob_ends,
            keys,
            usual,
            blanks,
        })
    }

    /// Converts the layers a request lists, parents before their children and siblings in order:
    /// the id of the layer the first ones go in after its u32 length, then per layer two u32s,
    /// where its record starts in the message and the index of its parent in the list, `NONE`
    /// for a layer that goes in the one named first, whose own layers come right after it.
    ///
    /// The answer is a text array of the key names the layers use, a number array of the message
    /// blobs they name, a number array of the layers that go in the one named first and that
    /// cannot be converted here or hold one that cannot, all as values, and then the layers as
    /// `graph::batch` lays them out, those and what they hold left out.
    pub fn layers(&mut self, request: &[u8]) -> Result<Vec<u8>, String> {
        let (parent, list) = take_part(request)?;
        let parent = std::str::from_utf8(parent).map_err(|_| "A layer's id is not UTF-8")?;
        let list: Vec<u32> = numbers(list).collect();
        let mut json = Json::values(std::mem::take(&mut self.keys));
        json.number_blobs();
        let layers = self.convert(&mut json, parent, &list);
        let blobs = json.numbered_blobs();
        self.keys = json.finish_values().1;
        let (layers, failed) = layers?;

        let mut out = Vec::with_capacity(layers.len() + 0x4000);
        out.push(value::ARRAY);
        value::write_varint(&mut out, self.keys.len() as u64);
        for key in 0..self.keys.len() as u32 {
            value::write_string(&mut out, self.keys.name(key).unwrap_or_default());
        }
        for numbers in [blobs, failed] {
            out.push(value::ARRAY);
            value::write_varint(&mut out, numbers.len() as u64);
            for number in numbers {
                value::write_number(&mut out, number as f64);
            }
        }
        out.extend_from_slice(&layers);
        Ok(out)
    }

    /// The converted layers, and the first ones left out.
    fn convert(
        &self,
        json: &mut Json,
        parent: &str,
        list: &[u32],
    ) -> Result<(Vec<u8>, Vec<usize>), String> {
        let mut start = 0;
        let blobs: Vec<&[u8]> = self
            .blob_ends
            .iter()
            .map(|&end| &self.blobs[std::mem::replace(&mut start, end)..end])
            .collect();
        let layers: Vec<(usize, u32)> = list
            .chunks_exact(2)
            .map(|pair| (pair[0] as usize, pair[1]))
            .collect();
        let mut records = Vec::with_capacity(layers.len());
        let mut ids = Vec::with_capacity(layers.len());
        let mut children: Vec<Vec<usize>> = vec![Vec::new(); layers.len()];
        for (index, &(start, parent)) in layers.iter().enumerate() {
            let record = Value::at(&self.schema, self.record, &self.message, start)
                .object()
                .ok_or("A record cannot be read")?;
            let id = record
                .get("guid")
                .and_then(|guid| guid.object())
                .and_then(|guid| convert::record::guid_string(&guid))
                .ok_or("A layer's record has no GUID")?;
            if parent != NONE {
                if parent as usize >= index {
                    return Err("A layer comes before its parent".into());
                }
                children[parent as usize].push(index);
            }
            ids.push(id);
            records.push(record);
        }

        let known = Known::new(json);
        let mut shared = SharedValues::default();
        let mut out = Vec::new();
        let mut failed = Vec::new();
        // The first layer this one is in or is, and where it starts in `out`.
        let (mut group, mut group_start) = (0, 0);
        for (index, record) in records.into_iter().enumerate() {
            if layers[index].1 == NONE {
                (group, group_start) = (index, out.len());
            } else if failed.last() == Some(&group) {
                continue;
            }
            let parent = match layers[index].1 {
                NONE => parent,
                parent => &ids[parent as usize],
            };
            let children = children[index].iter().map(|&child| ids[child].as_str());
            let written = self.convert_record(json, record, &blobs);
            let written = written.and_then(|()| {
                value::write_string(&mut out, &ids[index]);
                self.write_fields(&mut out, &mut shared, &known, json, parent, children)
            });
            json.clear();
            if written.is_err() {
                out.truncate(group_start);
                failed.push(group);
            }
        }
        // Those only a layer left out held are in the list too: no layer names them.
        let mut layers = shared.list();
        layers.append(&mut out);
        Ok((layers, failed))
    }

    /// Writes a layer's fields into `json`, some of those a new layer has the same left out.
    fn convert_record(
        &self,
        json: &mut Json,
        record: Object,
        blobs: &[&[u8]],
    ) -> Result<(), String> {
        let record = Record::new(record);
        let kind = convert::node_type(&record);
        let blanks = self
            .blanks
            .get(kind)
            .ok_or("A record is no layer of a page")?;
        let sections = Sections::of(&record, blanks);
        convert::write_sections(json, &record, kind, blobs, true, sections)
    }

    /// Writes a layer's count of fields and its fields, from the object the conversion wrote
    /// in `json`, those of its values that others may have too kept in `shared`.
    fn write_fields<'a>(
        &self,
        out: &mut Vec<u8>,
        shared: &mut SharedValues,
        known: &Known,
        json: &Json,
        parent: &str,
        children: impl ExactSizeIterator<Item = &'a str>,
    ) -> Result<(), String> {
        let kind = json.entries().find(|&(key, _)| key == known.node_type);
        let kind = kind
            .and_then(|(_, kind)| std::str::from_utf8(value::string_bytes(kind)?).ok())
            .and_then(|kind| self.usual.get(kind));
        let usual = kind.ok_or("A record is no layer of a page")?;
        let own: Vec<_> = json
            .entries()
            .filter(|&(key, value)| known.always.contains(&key) || !is_usual(usual, key, value))
            .collect();
        let with_children = children.len() > 0;
        value::write_varint(out, own.len() as u64 + 1 + u64::from(with_children));
        for &(key, value) in &own {
            let key = if key == known.node_type {
                known.kind
            } else {
                key
            };
            value::write_varint(out, u64::from(key));
            shared
                .keep(value, 0, &Own, out)
                .ok_or("A converted field is not a value")?;
        }
        value::write_varint(out, u64::from(known.parent));
        value::write_string(out, parent);
        if with_children {
            value::write_varint(out, u64::from(known.children));
            out.push(value::ARRAY);
            value::write_varint(out, children.len() as u64);
            for child in children {
                value::write_string(out, child);
            }
        }
        Ok(())
    }
}

/// The keys of the fields written in a way of their own.
struct Known {
    /// The conversion's name for the layer's type, and the layer's own.
    node_type: u32,
    kind: u32,
    parent: u32,
    children: u32,
    /// Fields written even where a new layer has the same: how layers are found, and the numbers.
    always: Vec<u32>,
}

impl Known {
    fn new(json: &mut Json) -> Self {
        let mut key = |name: &str| json.key_number(name);
        let node_type = key("nodeType");
        let mut always = vec![node_type, key("name")];
        always.extend(NUMBER_FIELDS.map(&mut key));
        Known {
            node_type,
            kind: key("type"),
            parent: key("parentId"),
            children: key("childIds"),
            always,
        }
    }
}
