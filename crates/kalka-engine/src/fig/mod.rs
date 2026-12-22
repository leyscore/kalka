//! Reading `.fig` documents: Figma's records turned into Kalka's layers.

pub mod convert;
pub mod reader;

use crate::graph::{Keys, Store, NONE};
use crate::json::Json;
use crate::kiwi::{Object, Schema, Value};

/// Runs `each` on the records of a decompressed `.fig` message from `first`, at most `count` of
/// them, with the message's blobs. The request is
/// `[u32 schema length][binary schema][u32 8][u32 first][u32 count][message]`, every number
/// little-endian.
fn for_each_record(
    input: &[u8],
    mut each: impl FnMut(Object, &[&[u8]]) -> Result<(), String>,
) -> Result<(), String> {
    let (schema_bytes, rest) = crate::kiwi::take_part(input)?;
    let (range, message) = crate::kiwi::take_part(rest)?;
    let number = |at: usize| {
        range
            .get(at..at + 4)
            .and_then(|bytes| bytes.try_into().ok())
            .map(|bytes| u32::from_le_bytes(bytes) as usize)
            .ok_or_else(|| "The record range is not two numbers".to_string())
    };
    let (first, count) = (number(0)?, number(4)?);
    let schema = Schema::decode(schema_bytes)?;
    let root = schema
        .find("Message")
        .ok_or_else(|| "The schema has no Message".to_string())?;
    let message = Value::root(&schema, root, message);
    let blobs = blobs(&message);
    let mut records = message
        .find("nodeChanges")
        .and_then(|records| records.objects());
    if let Some(records) = records.as_mut() {
        records.skip_unread(first);
    }
    for record in records.into_iter().flatten().take(count) {
        each(record?, &blobs)?;
    }
    Ok(())
}

/// Converts the records `for_each_record` reads, a large file's in parts since one answer
/// would not fit in a string: the answer is a JSON array with each record's layer fields, in
/// record order, as `convert::write_record` writes them.
pub fn convert_packed(input: &[u8]) -> Result<Vec<u8>, String> {
    let mut json = Json::new();
    json.begin_array();
    for_each_record(input, |record, blobs| {
        convert::write_record(&mut json, record, blobs)
    })?;
    json.end_array();
    Ok(json.finish().into_bytes())
}

/// Converts the records `for_each_record` reads straight into `store`: one layer per record,
/// its id the record's GUID, its fields as `convert::write_record` writes them but `source`,
/// and no parent. The answer holds each record's slot as a little-endian u32, `graph::NONE` for
/// a record without a GUID or whose GUID an earlier layer took.
pub fn convert_into_store(
    input: &[u8],
    store: &mut Store,
    keys: &mut Keys,
) -> Result<Vec<u8>, String> {
    let mut slots = Vec::new();
    for_each_record(input, |record, blobs| {
        let id = record
            .get("guid")
            .and_then(|guid| guid.object())
            .and_then(|guid| convert::record::guid_string(&guid));
        let mut json = Json::values(std::mem::take(keys));
        let written = convert::write_record_fields(&mut json, record, blobs, false);
        let (bytes, back) = json.finish_values();
        *keys = back;
        written?;
        let slot = match id {
            Some(id) if store.slot(&id).is_none() => {
                let slot = store.create(&id)?;
                store.set_many(slot, object_entries(&bytes)?)?;
                slot
            }
            _ => NONE,
        };
        slots.extend_from_slice(&slot.to_le_bytes());
        Ok(())
    })?;
    Ok(slots)
}

/// The entries of an object value, without its tag and count: the form `Store::set_many` takes.
fn object_entries(bytes: &[u8]) -> Result<&[u8], String> {
    if bytes.first() != Some(&crate::graph::value::OBJECT) {
        return Err("A record did not convert to an object".into());
    }
    let (_, start) =
        crate::graph::value::read_varint(bytes, 1).ok_or("A record's fields end early")?;
    Ok(&bytes[start..])
}

/// The message's blobs, by index: the bytes records name by number, such as glyph outlines.
fn blobs<'a>(message: &Value<'a>) -> Vec<&'a [u8]> {
    message
        .find("blobs")
        .and_then(|blobs| blobs.items())
        .into_iter()
        .flatten()
        .map(|blob| {
            blob.get("bytes")
                .and_then(|bytes| bytes.bytes())
                .unwrap_or_default()
        })
        .collect()
}
