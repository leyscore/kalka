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
pub mod sections;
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
use sections::Sections;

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
    let node_type = basics::node_type(&record);
    let sections = Sections::every();
    write_sections(json, &record, node_type, blobs, source, sections)
}

/// The type of layer a record is converted to.
pub fn node_type(record: &Record) -> &'static str {
    basics::node_type(record)
}

/// Writes a record's layer fields, of a layer of type `node_type`, as `sections` runs them.
pub fn write_sections<'a>(
    json: &mut Json,
    record: &Record<'a>,
    node_type: &str,
    blobs: &[&'a [u8]],
    source: bool,
    mut sections: Sections,
) -> Result<(), String> {
    let vector = vector::VectorData::of(record, blobs);
    let mut place = basics::place(record);
    let layout = derived_text::saved_layout(record);
    let mut glyphs = derived_text::glyphs(layout.as_ref(), blobs.len(), text::characters(record));
    let path_text_box = text_path::expand(record, node_type, blobs, &mut place, &mut glyphs);
    // Text on a path moves its outlines as far as its box grew left and up.
    let shift = path_text_box
        .as_ref()
        .map_or([0.0, 0.0], |text_box| text_box.shift);
    let join = stroke::stroke_join(record, &vector);
    let mitered = join == stroke::DEFAULT_JOIN;

    json.begin_object();
    json.key("nodeType").string(node_type);
    basics::write(json, record, node_type, &place);
    sections.write(json, record, |json| basics::write_look(json, record));
    sections.write(json, record, |json| {
        json.key("fills");
        paint::write_fills(json, record.get("fillPaints"));
    });
    sections.write_with(json, record, mitered, |json| {
        paint::write_strokes(json, record, Some(join));
        stroke::write(json, record, join);
    });
    sections.write(json, record, |json| paint::write_effects(json, record));
    sections.write(json, record, |json| styles::write(json, record));
    sections.write_with(json, record, layout.is_none(), |json| {
        text::write(json, record, layout.as_ref());
    });
    sections.write(json, record, |json| text::write_decoration(json, record));
    sections.write(json, record, |json| text::write_direction(json, record));
    sections.write(json, record, |json| style_runs::write(json, record));
    sections.write(json, record, |json| font::write(json, record));
    sections.write(json, record, |json| {
        font::write_variations(json, &font::variations(record));
    });
    sections.write(json, record, |json| {
        font::write_features(json, &font::features(record));
    });
    derived_text::write_glyphs(json, &glyphs);
    if let Some(path_text_box) = &path_text_box {
        path_text_box.write(json);
        vector::write_text_path_data(json, record, &vector);
    }
    sections.write(json, record, |json| layout::write_container(json, record));
    sections.write(json, record, |json| layout::write_child(json, record));
    sections.write(json, record, |json| layout::write_direction(json, record));
    sections.write(json, record, |json| layout::write_saved_box(json, record));
    sections.write(json, record, |json| {
        grid::write_layout_grids(json, record);
        guides::write(json, record);
    });
    sections.write_with(json, record, vector.is_empty(), |json| {
        vector::write_network(json, record, &vector);
        vector::write_geometry(json, record, &vector, blobs, shift);
    });
    sections.write(json, record, |json| {
        component::write(json, record, node_type);
    });
    let mut bound = Ok(());
    sections.write(json, record, |json| bound = variables::write(json, record));
    bound?;
    sections.write(json, record, |json| prototype::write(json, record));
    sections.write(json, record, |json| {
        plugin_data::write_entries(json, record)
    });
    sections.write(json, record, |json| {
        plugin_data::write_relaunch_data(json, record);
    });
    sections.write(json, record, |json| {
        plugin_data::write_html_element(json, record);
    });
    sections.write(json, record, |json| plugin_data::write_kept(json, record));
    sections.write(json, record, |json| {
        export::write(json, record);
        handoff::write(json, record);
    });
    if source {
        source::write(json, record, blobs);
    }
    json.end_object();
    Ok(())
}
