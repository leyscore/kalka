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
mod stroke;
mod styles;
mod vector;

use crate::json::Json;
use crate::kiwi::Object;
use record::Record;

/// Writes the layer fields of one record as a JSON object. `blobs` are the message's blobs,
/// which vector networks and outlines name by index.
pub fn write_record(json: &mut Json, object: Object, blobs: &[&[u8]]) {
    let record = Record::new(object);
    let vector = vector::VectorData::of(&record, blobs);
    let node_type = basics::node_type(&record);
    json.begin_object();
    json.key("nodeType").string(node_type);
    basics::write(json, &record, node_type);
    let join = stroke::stroke_join(&record, &vector);
    paint::write(json, &record, Some(join));
    styles::write(json, &record);
    layout::write(json, &record);
    grid::write_layout_grids(json, &record);
    guides::write(json, &record);
    vector::write_network(json, &record, &vector);
    vector::write_geometry(json, &record, &vector, blobs);
    stroke::write(json, &record, join);
    json.end_object();
}
