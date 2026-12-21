//! A Figma record (`NodeChange`) as a Kalka layer's fields, as `nodeChangeToProps` in
//! `packages/fig/src/node-change/convert.ts` makes them.
//!
//! Each module writes the fields of one area. A field the record leaves unset gets the same
//! default the JavaScript code gives it; a field no module owns yet is left out of the answer.

mod basics;
mod export;
mod grid;
mod guides;
mod handoff;
mod json_value;
mod layout;
pub mod plugin_data;
pub mod record;
mod source;

use crate::json::Json;
use crate::kiwi::{Object, Value};
use record::Record;

/// The blobs of a `.fig` message, which records name by index: read from the message the first
/// time a record names one, and written whole only the first time an answer holds each.
pub struct Blobs<'a> {
    message: Value<'a>,
    bytes: Option<Vec<&'a [u8]>>,
    written: Vec<bool>,
}

impl<'a> Blobs<'a> {
    pub fn new(message: Value<'a>) -> Self {
        Blobs {
            message,
            bytes: None,
            written: Vec::new(),
        }
    }

    fn list(&mut self) -> &[&'a [u8]] {
        let message = self.message;
        self.bytes.get_or_insert_with(|| {
            let blobs = message.find("blobs").and_then(|blobs| blobs.items());
            blobs
                .into_iter()
                .flatten()
                .map(|blob| {
                    blob.get("bytes")
                        .and_then(|bytes| bytes.bytes())
                        .unwrap_or_default()
                })
                .collect()
        })
    }

    /// The blob a field's number names, as `blobs[number]` finds it in JavaScript.
    fn index(&mut self, number: f64) -> Option<usize> {
        let count = self.list().len();
        (number >= 0.0 && number.fract() == 0.0 && number < count as f64).then_some(number as usize)
    }

    pub fn has(&mut self, number: f64) -> bool {
        self.index(number).is_some()
    }

    /// Writes the blob `number` names, which `has` said the message holds.
    pub fn write(&mut self, json: &mut Json, number: f64) {
        let Some(index) = self.index(number) else {
            json.number(number);
            return;
        };
        if self.written.len() <= index {
            self.written.resize(index + 1, false);
        }
        let first = !self.written[index];
        self.written[index] = true;
        let bytes = self.list()[index];
        json.blob(index, first.then_some(bytes));
    }
}

/// Writes the layer fields of one record as a JSON object.
pub fn write_record(json: &mut Json, object: Object, blobs: &mut Blobs) {
    let record = Record::new(object);
    let node_type = basics::node_type(&record);
    json.begin_object();
    json.key("nodeType").string(node_type);
    basics::write(json, &record, node_type);
    layout::write(json, &record);
    grid::write_layout_grids(json, &record);
    guides::write(json, &record);
    plugin_data::write(json, &record);
    export::write(json, &record);
    handoff::write(json, &record);
    source::write(json, &record, blobs);
    json.end_object();
}
