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
pub use compact::{compact, CompactRequest, Compacted};
pub use schema::{Kind, Schema, Type};
pub use value::{Object, Objects, Shape, Value};

/// Reads a packed request: `[u32 config length][config][u32 schema length][schema][message]`,
/// all lengths little-endian. The config is NUL-separated names: root type, records field,
/// watched groups (names parted by commas, groups by semicolons; empty for none), then each kept
/// field.
///
/// The answer is `[u32 count][count × u32 starts][count watched bytes][padding to 4][message]`,
/// a record's watched byte holding one bit per group, the first group's lowest.
pub fn compact_packed(input: &[u8]) -> Result<Vec<u8>, String> {
    let (config, rest) = take_part(input)?;
    let (schema_bytes, message) = take_part(rest)?;
    let config = std::str::from_utf8(config).map_err(|_| "Config is not UTF-8".to_string())?;
    let mut names = config.split('\0');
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
    let schema = Schema::decode(schema_bytes)?;
    let compacted = compact(
        &schema,
        message,
        &CompactRequest {
            root,
            records,
            keep: &keep,
            watch: &watch,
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
