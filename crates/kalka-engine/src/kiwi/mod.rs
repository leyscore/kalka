//! Kiwi, the binary format of `.fig` files, read without building its values.
//!
//! A `.fig` message holds every record of a document. Opening one needs only a few fields of
//! each record at first, so [`compact`] copies those fields' bytes into a much smaller message
//! of the same schema, which JavaScript decodes in a fraction of the time, and notes where each
//! record starts in the original so a record can still be read whole later.

mod buffer;
mod compact;
mod schema;
pub mod value;

pub use buffer::Reader;
pub use compact::{compact, CompactRequest, Compacted, Only};
pub use schema::{Kind, Schema, Type};
pub use value::{Object, Objects, Shape, Value};

/// Reads a packed request: config, picked records and schema, each after its little-endian `u32`
/// length, then the message. The config is NUL-separated names: root type, records field,
/// watched groups (names parted by commas, groups by semicolons; empty for none), then each kept
/// field. The picked records are the enum field to pick by, then each member to pick, also
/// NUL-separated; empty for every record.
///
/// The answer is `[u32 count][count × u32 starts][count watched bytes][padding to 4][message]`,
/// a record's watched byte holding one bit per group, the first group's lowest.
pub fn compact_packed(input: &[u8]) -> Result<Vec<u8>, String> {
    let (config, rest) = take_part(input)?;
    let (only, rest) = take_part(rest)?;
    let (schema_bytes, message) = take_part(rest)?;
    let mut names = text(config)?.split('\0');
    let root = names.next().unwrap_or_default();
    let records = names.next().unwrap_or_default();
    let watch: Vec<Vec<&str>> = names
        .next()
        .filter(|groups| !groups.is_empty())
        .map(|groups| {
            groups
                .split(';')
                .map(|group| group.split(',').collect())
                .collect()
        })
        .unwrap_or_default();
    if watch.len() > 8 {
        return Err("More than eight watched groups".into());
    }
    let keep: Vec<&str> = names.filter(|name| !name.is_empty()).collect();
    let mut only = text(only)?.split('\0');
    let only_field = only.next().filter(|field| !field.is_empty());
    let only_values: Vec<&str> = only.collect();
    let schema = Schema::decode(schema_bytes)?;
    let compacted = compact(
        &schema,
        message,
        &CompactRequest {
            root,
            records,
            keep: &keep,
            watch: &watch,
            only: only_field.map(|field| Only {
                field,
                values: &only_values,
            }),
        },
    )?;
    let count = compacted.starts.len();
    let header = 4 + count * 4 + count;
    let padded = header.next_multiple_of(4);
    let mut out = Vec::with_capacity(padded + compacted.message.len());
    out.extend_from_slice(&(count as u32).to_le_bytes());
    for start in &compacted.starts {
        out.extend_from_slice(&start.to_le_bytes());
    }
    out.extend_from_slice(&compacted.watched);
    out.resize(padded, 0);
    out.extend_from_slice(&compacted.message);
    Ok(out)
}

fn text(part: &[u8]) -> Result<&str, String> {
    std::str::from_utf8(part).map_err(|_| "Config is not UTF-8".to_string())
}

pub(crate) fn take_part(input: &[u8]) -> Result<(&[u8], &[u8]), String> {
    let length_bytes: [u8; 4] = input
        .get(..4)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or_else(|| "Request ends before a length".to_string())?;
    let length = u32::from_le_bytes(length_bytes) as usize;
    let end = 4usize
        .checked_add(length)
        .filter(|&end| end <= input.len())
        .ok_or_else(|| "Request part runs past its end".to_string())?;
    Ok((&input[4..end], &input[end..]))
}
