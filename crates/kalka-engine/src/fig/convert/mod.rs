//! A Figma record (`NodeChange`) as a Kalka layer's fields, as `nodeChangeToProps` in
//! `packages/fig/src/node-change/convert.ts` makes them.
//!
//! Each module writes the fields of one area. A field the record leaves unset gets the same
//! default the JavaScript code gives it; a field no module owns yet is left out of the answer.

mod basics;
mod derived_text;
mod font;
mod grid;
mod guides;
mod layout;
pub mod paint;
pub mod plugin_data;
pub mod record;
mod styles;
mod text;
mod text_path;

use crate::json::Json;
use crate::kiwi::Object;
use record::Record;

/// Writes the layer fields of one record as a JSON object. `blobs` are the message's, which
/// records name by index.
pub fn write_record(json: &mut Json, object: Object, blobs: &[&[u8]]) {
    let record = Record::new(object);
    let node_type = basics::node_type(&record);
    let mut place = basics::place(&record);
    let layout = derived_text::saved_layout(&record);
    let mut glyphs = derived_text::glyphs(layout.as_ref(), blobs.len(), text::characters(&record));
    let path_text_box = text_path::expand(&record, node_type, blobs, &mut place, &mut glyphs);
    json.begin_object();
    json.key("nodeType").string(node_type);
    basics::write(json, &record, node_type, &place);
    paint::write(json, &record, None);
    styles::write(json, &record);
    text::write(json, &record, layout.as_ref());
    font::write(json, &record);
    derived_text::write_glyphs(json, &glyphs);
    if let Some(path_text_box) = path_text_box {
        path_text_box.write(json);
    }
    layout::write(json, &record);
    grid::write_layout_grids(json, &record);
    guides::write(json, &record);
    json.end_object();
}
