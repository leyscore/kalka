//! A small JSON writer for answers JavaScript reads with `JSON.parse`.
//!
//! Numbers JSON cannot hold are written as strings that start with a NUL character, which no
//! Kiwi string can hold: `"\u0000NaN"`, `"\u0000Infinity"` and `"\u0000-Infinity"` for floats,
//! and big integers as `"\u0000123"`. Bytes are written as `"\u0000b64:"` and their Base64, and a
//! `.fig` blob as `"\u0000blob:3"`, its index in the file's blobs. The reader revives them
//! (`reviveEngineJSON`, `engineJSONReviver`).
//!
//! `Json::values` makes the same calls write the graph store's binary values instead
//! (`graph::value`), so the converters fill a store without going through text.

use std::fmt::Write;

use crate::json_parse::JsonValue;
use crate::kiwi::{Shape, Value};

#[derive(Default)]
pub struct Json {
    out: String,
    /// Whether the open object or array has an entry yet, innermost last.
    started: Vec<bool>,
    /// Whether a key was just written, so its value needs no comma.
    after_key: bool,
    /// Set when the writer writes graph values instead of JSON text.
    values: Option<ValueOut>,
}

/// The graph-value form of `graph::value`, written as the converters call the same methods.
struct ValueOut {
    bytes: Vec<u8>,
    keys: crate::graph::Keys,
    /// Per open array or object: where its count goes and how many items it has so far.
    open: Vec<(usize, u64)>,
    /// The entries of the outermost object: their keys and where their values start.
    entries: Vec<(u32, usize)>,
    /// The blobs named so far, when each is to be written by its place among them.
    blobs: Option<BlobNumbers>,
}

/// The message blobs written, each once, and the number of each.
#[derive(Default)]
struct BlobNumbers {
    list: Vec<usize>,
    numbers: std::collections::HashMap<usize, usize>,
}

impl Json {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn finish(self) -> String {
        self.out
    }

    /// A writer of graph values, numbering object keys with `keys`.
    pub fn values(keys: crate::graph::Keys) -> Self {
        Json {
            values: Some(ValueOut {
                bytes: Vec::new(),
                keys,
                open: Vec::new(),
                entries: Vec::new(),
                blobs: None,
            }),
            ..Self::default()
        }
    }

    /// The values written, and the key table back; empty for a text writer.
    pub fn finish_values(self) -> (Vec<u8>, crate::graph::Keys) {
        match self.values {
            Some(values) => (values.bytes, values.keys),
            None => (Vec::new(), crate::graph::Keys::default()),
        }
    }

    /// Writes each blob by its place among those written, rather than its index in the message.
    pub fn number_blobs(&mut self) {
        if let Some(values) = self.values.as_mut() {
            values.blobs = Some(BlobNumbers::default());
        }
    }

    /// The message blobs written since `number_blobs`, in the order of their numbers.
    pub fn numbered_blobs(&mut self) -> Vec<usize> {
        let blobs = self.values.as_mut().and_then(|values| values.blobs.take());
        blobs.unwrap_or_default().list
    }

    /// The entries of the one object written, each its key and its value.
    pub fn entries(&self) -> impl Iterator<Item = (u32, &[u8])> {
        let values = self.values.iter();
        values.flat_map(|values| {
            let ends =
                values.entries.iter().skip(1).map(|&(key, start)| {
                    start - crate::graph::value::varint_length(u64::from(key))
                });
            let ends = ends.chain([values.bytes.len()]);
            let entries = values.entries.iter().zip(ends);
            entries.map(|(&(key, start), end)| (key, &values.bytes[start..end]))
        })
    }

    /// Writes an entry of the outermost object whose value is already in the store's form.
    pub fn entry(&mut self, key: u32, value: &[u8]) {
        let Some(values) = self.values.as_mut() else {
            return;
        };
        if let Some((_, count)) = values.open.last_mut() {
            *count += 1;
        }
        crate::graph::value::write_varint(&mut values.bytes, u64::from(key));
        values.entries.push((key, values.bytes.len()));
        values.bytes.extend_from_slice(value);
    }

    /// Empties the writer of values for more.
    pub fn clear(&mut self) {
        if let Some(values) = self.values.as_mut() {
            values.bytes.clear();
            values.open.clear();
            values.entries.clear();
        }
        self.after_key = false;
    }

    /// The number of an object key; 0 for a text writer, which has none.
    pub fn key_number(&mut self, key: &str) -> u32 {
        self.values.as_mut().map_or(0, |values| values.keys.id(key))
    }

    /// Starts a value in value mode: counts it in its container. True when writing values.
    fn value_start(&mut self) -> bool {
        let after_key = std::mem::take(&mut self.after_key);
        let Some(values) = self.values.as_mut() else {
            self.after_key = after_key;
            return false;
        };
        if !after_key {
            if let Some((_, count)) = values.open.last_mut() {
                *count += 1;
            }
        }
        true
    }

    fn push_value(&mut self, write: impl FnOnce(&mut Vec<u8>)) -> bool {
        if !self.value_start() {
            return false;
        }
        if let Some(values) = self.values.as_mut() {
            write(&mut values.bytes);
        }
        true
    }

    fn open_value(&mut self, tag: u8) -> bool {
        if !self.value_start() {
            return false;
        }
        if let Some(values) = self.values.as_mut() {
            values.bytes.push(tag);
            // One byte for the count, which nearly always fits in it.
            values.open.push((values.bytes.len(), 0));
            values.bytes.push(0);
        }
        true
    }

    fn close_value(&mut self) -> bool {
        let Some(values) = self.values.as_mut() else {
            return false;
        };
        if let Some((at, count)) = values.open.pop() {
            if count < 0x80 {
                values.bytes[at] = count as u8;
            } else {
                let mut varint = Vec::new();
                crate::graph::value::write_varint(&mut varint, count);
                let longer = varint.len() - 1;
                values.bytes.splice(at..=at, varint);
                if values.open.is_empty() {
                    for (_, start) in &mut values.entries {
                        *start += longer;
                    }
                }
            }
        }
        true
    }

    fn separate(&mut self) {
        if self.after_key {
            self.after_key = false;
            return;
        }
        if let Some(started) = self.started.last_mut() {
            if *started {
                self.out.push(',');
            }
            *started = true;
        }
    }

    pub fn begin_object(&mut self) -> &mut Self {
        if self.open_value(crate::graph::value::OBJECT) {
            return self;
        }
        self.separate();
        self.out.push('{');
        self.started.push(false);
        self
    }

    pub fn end_object(&mut self) -> &mut Self {
        if self.close_value() {
            return self;
        }
        self.started.pop();
        self.out.push('}');
        self
    }

    pub fn begin_array(&mut self) -> &mut Self {
        if self.open_value(crate::graph::value::ARRAY) {
            return self;
        }
        self.separate();
        self.out.push('[');
        self.started.push(false);
        self
    }

    pub fn end_array(&mut self) -> &mut Self {
        if self.close_value() {
            return self;
        }
        self.started.pop();
        self.out.push(']');
        self
    }

    /// Writes an object key; the value written next belongs to it.
    pub fn key(&mut self, key: &str) -> &mut Self {
        if let Some(values) = self.values.as_mut() {
            if let Some((_, count)) = values.open.last_mut() {
                *count += 1;
            }
            let id = values.keys.id(key);
            crate::graph::value::write_varint(&mut values.bytes, u64::from(id));
            if values.open.len() == 1 {
                values.entries.push((id, values.bytes.len()));
            }
            self.after_key = true;
            return self;
        }
        self.separate();
        write_string(&mut self.out, key);
        self.out.push(':');
        self.after_key = true;
        self
    }

    pub fn null(&mut self) -> &mut Self {
        if self.push_value(|out| out.push(crate::graph::value::NULL)) {
            return self;
        }
        self.separate();
        self.out.push_str("null");
        self
    }

    pub fn bool(&mut self, value: bool) -> &mut Self {
        if self.push_value(|out| {
            out.push(if value {
                crate::graph::value::TRUE
            } else {
                crate::graph::value::FALSE
            })
        }) {
            return self;
        }
        self.separate();
        self.out.push_str(if value { "true" } else { "false" });
        self
    }

    pub fn number(&mut self, value: f64) -> &mut Self {
        if self.push_value(|out| crate::graph::value::write_number(out, value)) {
            return self;
        }
        self.separate();
        write_number(&mut self.out, value);
        self
    }

    /// A number, or `null` for none.
    pub fn number_or_null(&mut self, value: Option<f64>) -> &mut Self {
        match value {
            Some(value) => self.number(value),
            None => self.null(),
        }
    }

    /// Writes text that is already valid JSON, such as a value checked with `json_parse::parse`.
    pub fn raw(&mut self, json: &str) -> &mut Self {
        self.separate();
        self.out.push_str(json);
        self
    }

    pub fn string(&mut self, value: &str) -> &mut Self {
        if self.push_value(|out| crate::graph::value::write_string(out, value)) {
            return self;
        }
        self.separate();
        write_string(&mut self.out, value);
        self
    }

    /// A blob of the message, by its index: `"\u0000blob:3"`, which the reader turns back into
    /// the same bytes it decoded, so the answer never copies them.
    pub fn blob(&mut self, index: usize) -> &mut Self {
        let numbered = self
            .values
            .as_mut()
            .and_then(|values| values.blobs.as_mut());
        let index = match numbered {
            Some(BlobNumbers { list, numbers }) => *numbers.entry(index).or_insert_with(|| {
                list.push(index);
                list.len() - 1
            }),
            None => index,
        };
        if self.push_value(|out| crate::graph::value::write_blob(out, index)) {
            return self;
        }
        self.separate();
        let _ = write!(self.out, "\"\\u0000blob:{index}\"");
        self
    }

    /// A Kiwi value as the JavaScript codec decodes it.
    pub fn value(&mut self, value: &Value) -> &mut Self {
        match value.shape() {
            Shape::Bool(flag) => self.bool(flag),
            Shape::Number(number) => self.number(number),
            Shape::BigInt(number) => {
                let digits = number.to_string();
                if self.push_value(|out| crate::graph::value::write_bigint(out, &digits)) {
                    return self;
                }
                self.separate();
                let _ = write!(self.out, "\"\\u0000{number}\"");
                self
            }
            Shape::String(text) => self.string(text),
            Shape::Enum(Some(name)) => self.string(name),
            Shape::Enum(None) => self.null(),
            Shape::Bytes(bytes) => self.bytes(bytes),
            Shape::Array => {
                self.begin_array();
                for item in value.items().into_iter().flatten() {
                    self.value(&item);
                }
                self.end_array()
            }
            Shape::Object => {
                self.begin_object();
                if let Some(object) = value.object() {
                    for (name, item) in object.entries() {
                        // JavaScript's decoder leaves an enum it cannot name unset.
                        if !item.is_unknown_enum() {
                            self.key(name).value(&item);
                        }
                    }
                }
                self.end_object()
            }
        }
    }
}

impl Json {
    /// Bytes, read back as a `Uint8Array`.
    pub fn bytes(&mut self, bytes: &[u8]) -> &mut Self {
        if self.push_value(|out| crate::graph::value::write_bytes(out, bytes)) {
            return self;
        }
        self.separate();
        self.out.push_str("\"\\u0000b64:");
        write_base64(&mut self.out, bytes);
        self.out.push('"');
        self
    }

    /// A parsed JSON value, written back as it was.
    pub fn json(&mut self, value: &JsonValue) -> &mut Self {
        match value {
            JsonValue::Null => self.null(),
            JsonValue::Bool(flag) => self.bool(*flag),
            JsonValue::Number(number) => self.number(*number),
            JsonValue::String(text) => self.string(text),
            JsonValue::Array(items) => {
                self.begin_array();
                for item in items {
                    self.json(item);
                }
                self.end_array()
            }
            JsonValue::Object(entries) => {
                self.begin_object();
                for (key, item) in entries {
                    self.key(key).json(item);
                }
                self.end_object()
            }
        }
    }
}

const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn write_base64(out: &mut String, bytes: &[u8]) {
    out.reserve(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let triple = (u32::from(chunk[0]) << 16)
            | (u32::from(chunk.get(1).copied().unwrap_or(0)) << 8)
            | u32::from(chunk.get(2).copied().unwrap_or(0));
        for index in 0..4 {
            if index <= chunk.len() {
                out.push(BASE64[(triple >> (18 - 6 * index) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
}

fn write_number(out: &mut String, value: f64) {
    if value.is_nan() {
        out.push_str("\"\\u0000NaN\"");
    } else if value.is_infinite() {
        out.push_str(if value > 0.0 {
            "\"\\u0000Infinity\""
        } else {
            "\"\\u0000-Infinity\""
        });
    } else if value == 0.0 && value.is_sign_negative() {
        // JSON.parse("-0") gives -0, which JavaScript's own decoder can give too.
        out.push_str("-0");
    } else if value.fract() == 0.0 && value.abs() < 9_007_199_254_740_992.0 {
        // Most saved numbers are whole: written as integers, they skip float formatting.
        let _ = write!(out, "{}", value as i64);
    } else {
        // Rust writes the shortest digits that read back as the same double.
        let _ = write!(out, "{value}");
    }
}

fn write_string(out: &mut String, value: &str) {
    out.push('"');
    // Text between escapes is copied whole: names and most saved strings need none.
    let bytes = value.as_bytes();
    let mut start = 0;
    for (index, &byte) in bytes.iter().enumerate() {
        let escape = match byte {
            b'"' => "\\\"",
            b'\\' => "\\\\",
            b'\n' => "\\n",
            b'\r' => "\\r",
            b'\t' => "\\t",
            0..=0x1f => "",
            _ => continue,
        };
        // Every escaped byte is ASCII, so `start..index` always falls on character boundaries.
        out.push_str(&value[start..index]);
        if escape.is_empty() {
            let _ = write!(out, "\\u{:04x}", byte);
        } else {
            out.push_str(escape);
        }
        start = index + 1;
    }
    out.push_str(&value[start..]);
    out.push('"');
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_nested_values() {
        let mut json = Json::new();
        json.begin_object()
            .key("a")
            .number(1.5)
            .key("b")
            .begin_array()
            .bool(true)
            .null()
            .string("x\"y")
            .end_array()
            .key("c")
            .number(f64::NAN)
            .end_object();
        assert_eq!(
            json.finish(),
            r#"{"a":1.5,"b":[true,null,"x\"y"],"c":"\u0000NaN"}"#
        );
    }

    #[test]
    fn writes_bytes_as_base64() {
        let mut json = Json::new();
        json.begin_array()
            .bytes(b"")
            .bytes(b"f")
            .bytes(b"fo")
            .bytes(b"foo")
            .blob(2)
            .end_array();
        assert_eq!(
            json.finish(),
            r#"["\u0000b64:","\u0000b64:Zg==","\u0000b64:Zm8=","\u0000b64:Zm9v","\u0000blob:2"]"#
        );
    }
}
