//! A Figma record (`NodeChange`) as a Kalka layer's fields, as `nodeChangeToProps` in
//! `packages/fig/src/node-change/convert.ts` makes them.
//!
//! Each module writes the fields of one area. A field the record leaves unset gets the same
//! default the JavaScript code gives it; a field no module owns yet is left out of the answer.

mod basics;
mod grid;
mod guides;
mod layout;
pub mod plugin_data;
mod prototype;
pub mod record;
mod variables;

use crate::json::Json;
use crate::kiwi::Object;
use record::Record;

/// Writes the layer fields of one record as a JSON object. Fails where the JavaScript
/// conversion throws, with its message.
pub fn write_record(json: &mut Json, object: Object) -> Result<(), String> {
    let record = Record::new(object);
    let node_type = basics::node_type(&record);
    json.begin_object();
    json.key("nodeType").string(node_type);
    basics::write(json, &record, node_type);
    layout::write(json, &record);
    grid::write_layout_grids(json, &record);
    guides::write(json, &record);
    variables::write(json, &record)?;
    prototype::write(json, &record);
    json.end_object();
    Ok(())
}
