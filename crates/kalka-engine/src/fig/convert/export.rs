//! A layer's export settings (`extractExportSettings`): Kalka's own when it saved them as
//! plugin data, otherwise the formats and scales Figma's record lists.

use super::plugin_data::kalka_json;
use super::record::Record;
use crate::json::Json;
use crate::json_parse::JsonValue;

/// `EXPORT_FORMAT_IDS`.
const EXPORT_FORMATS: [&str; 7] = ["png", "jpg", "webp", "svg", "pdf", "pptx", "html"];

/// `clampExportScale`: a huge multiplier would allocate an enormous canvas.
fn clamp_scale(scale: f64) -> f64 {
    scale.clamp(0.01, 1024.0)
}

/// The plugin-data settings: every entry valid, or none of them.
fn kalka_settings(value: &JsonValue) -> Option<Vec<(f64, String)>> {
    value
        .as_array()?
        .iter()
        .map(|entry| {
            if !matches!(entry, JsonValue::Object(_)) {
                return None;
            }
            let scale = entry.get("scale")?.as_finite()?;
            let format = entry.get("format")?.as_str()?;
            EXPORT_FORMATS
                .contains(&format)
                .then(|| (clamp_scale(scale), format.to_string()))
        })
        .collect()
}

/// `mapNativeImageType`: the formats Kalka exports of Figma's image types.
fn native_format(image_type: &str) -> Option<&'static str> {
    match image_type {
        "PNG" => Some("png"),
        "JPEG" => Some("jpg"),
        "SVG" => Some("svg"),
        "PDF" => Some("pdf"),
        _ => None,
    }
}

/// Figma's settings: those of a format Kalka exports, at their content scale or 1.
fn native_settings(record: &Record) -> Vec<(f64, String)> {
    let Some(entries) = record.get("exportSettings").and_then(|value| value.items()) else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| {
            let entry = entry.object()?;
            let format = native_format(entry.get("imageType")?.text()?)?;
            let constraint = entry.get("constraint").and_then(|value| value.object());
            let scale = constraint
                .filter(|constraint| {
                    constraint.get("type").and_then(|ty| ty.text()) == Some("CONTENT_SCALE")
                })
                .and_then(|constraint| constraint.get("value")?.number())
                .filter(|value| value.is_finite())
                .map_or(1.0, clamp_scale);
            Some((scale, format.to_string()))
        })
        .collect()
}

pub fn write(json: &mut Json, record: &Record) {
    let settings = kalka_json(record, "exportSettings", kalka_settings)
        .unwrap_or_else(|| native_settings(record));
    json.key("exportSettings").begin_array();
    for (scale, format) in settings {
        json.begin_object()
            .key("scale")
            .number(scale)
            .key("format")
            .string(&format)
            .end_object();
    }
    json.end_array();
}
