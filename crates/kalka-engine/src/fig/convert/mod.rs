//! A Figma record (`NodeChange`) as a Kalka layer's fields, as `nodeChangeToProps` in
//! `packages/fig/src/node-change/convert.ts` makes them.
//!
//! Each module writes the fields of one area. A field the record leaves unset gets the same
//! default the JavaScript code gives it; a field no module owns yet is left out of the answer.

mod basics;
mod component;
mod derived_text;
mod export;
mod font;
mod grid;
mod guides;
mod handoff;
mod json_value;
mod layout;
pub mod paint;
pub mod plugin_data;
mod prototype;
pub mod record;
mod source;
mod stroke;
mod style_runs;
mod styles;
mod text;
mod text_path;
mod variables;
mod vector;

use crate::json::Json;
use crate::kiwi::Object;
use record::Record;

/// The blob a field's number names, as `blobs[number]` finds it in JavaScript.
fn blob_index(blobs: &[&[u8]], number: f64) -> Option<usize> {
    (number >= 0.0 && number.fract() == 0.0 && number < blobs.len() as f64)
        .then_some(number as usize)
}

/// Writes the layer fields of one record as a JSON object. `blobs` are the message's blobs,
/// which vector networks, outlines and glyphs name by index. Fails where the JavaScript
/// conversion throws, with its message.
pub fn write_record(json: &mut Json, object: Object, blobs: &[&[u8]]) -> Result<(), String> {
    write_record_fields(json, object, blobs, true)
}

/// `write_record`, leaving out `source` when `source` is false: a store keeps a reference to
/// the record instead of copies of its raw fields.
pub fn write_record_fields(
    json: &mut Json,
    object: Object,
    blobs: &[&[u8]],
    source: bool,
) -> Result<(), String> {
    let record = Record::new(object);
    let vector = vector::VectorData::of(&record, blobs);
    let node_type = basics::node_type(&record);
    let mut place = basics::place(&record);
    let layout = derived_text::saved_layout(&record);
    let mut glyphs = derived_text::glyphs(layout.as_ref(), blobs.len(), text::characters(&record));
    let path_text_box = text_path::expand(&record, node_type, blobs, &mut place, &mut glyphs);
    json.begin_object();
    json.key("nodeType").string(node_type);
    basics::write(json, &record, node_type, &place);
    let join = stroke::stroke_join(&record, &vector);
    paint::write(json, &record, Some(join));
    styles::write(json, &record);
    text::write(json, &record, layout.as_ref());
    style_runs::write(json, &record);
    font::write(json, &record);
    derived_text::write_glyphs(json, &glyphs);
    if let Some(path_text_box) = &path_text_box {
        path_text_box.write(json);
        vector::write_text_path_data(json, &record, &vector);
    }
    layout::write(json, &record);
    grid::write_layout_grids(json, &record);
    guides::write(json, &record);
    vector::write_network(json, &record, &vector);
    // Text on a path moves its outlines as far as its box grew left and up.
    let shift = path_text_box
        .as_ref()
        .map_or([0.0, 0.0], |text_box| text_box.shift);
    vector::write_geometry(json, &record, &vector, blobs, shift);
    stroke::write(json, &record, join);
    component::write(json, &record, node_type);
    variables::write(json, &record)?;
    prototype::write(json, &record);
    plugin_data::write(json, &record);
    export::write(json, &record);
    handoff::write(json, &record);
    if source {
        source::write(json, &record, blobs);
    }
    json.end_object();
    Ok(())
}
