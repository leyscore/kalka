//! Reading `.fig` documents: Figma's records turned into Kalka's layers.

pub mod convert;

use crate::json::Json;
use crate::kiwi::{Schema, Value};

/// Converts every record of a decompressed `.fig` message. The request is
/// `[u32 schema length][binary schema][message]`, the length little-endian; the answer is a JSON
/// array with each record's layer fields, in record order, as `convert::write_record` writes
/// them. Bytes the answer names, such as an outline's commands, are the message's blobs by
/// index (`Json::blob`).
pub fn convert_packed(input: &[u8]) -> Result<Vec<u8>, String> {
    let (schema_bytes, message) = crate::kiwi::take_part(input)?;
    let schema = Schema::decode(schema_bytes)?;
    let root = schema
        .find("Message")
        .ok_or_else(|| "The schema has no Message".to_string())?;
    // One scan of the message finds both its records and its blobs, which come after them.
    let message = Value::root(&schema, root, message)
        .object()
        .ok_or_else(|| "The message does not match its schema".to_string())?;
    let blobs: Vec<&[u8]> = message
        .get("blobs")
        .and_then(|blobs| blobs.items())
        .into_iter()
        .flatten()
        .map(|blob| {
            blob.get("bytes")
                .and_then(|bytes| bytes.bytes())
                .unwrap_or_default()
        })
        .collect();
    let records = message
        .get("nodeChanges")
        .and_then(|records| records.objects());
    let mut json = Json::new();
    json.begin_array();
    for record in records.into_iter().flatten() {
        convert::write_record(&mut json, record?, &blobs);
    }
    json.end_array();
    Ok(json.finish().into_bytes())
}
