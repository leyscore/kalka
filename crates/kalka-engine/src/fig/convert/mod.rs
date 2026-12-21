//! A Figma record (`NodeChange`) as a Kalka layer's fields, as `nodeChangeToProps` in
//! `packages/fig/src/node-change/convert.ts` makes them.
//!
//! Each module writes the fields of one area. A field the record leaves unset gets the same
//! default the JavaScript code gives it; a field no module owns yet is left out of the answer.

mod basics;
mod grid;
mod guides;
mod layout;
pub mod paint;
pub mod plugin_data;
pub mod record;
mod styles;

use crate::json::Json;
use crate::kiwi::Object;
use record::Record;

/// Writes the layer fields of one record as a JSON object.
pub fn write_record(json: &mut Json, object: Object) {
    let record = Record::new(object);
    let node_type = basics::node_type(&record);
    json.begin_object();
    json.key("nodeType").string(node_type);
    basics::write(json, &record, node_type);
    paint::write(json, &record, None);
    styles::write(json, &record);
    layout::write(json, &record);
    grid::write_layout_grids(json, &record);
    guides::write(json, &record);
    json.end_object();
}
