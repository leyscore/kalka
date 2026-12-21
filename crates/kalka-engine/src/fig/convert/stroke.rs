//! A layer's stroke shape and arc: the fields of `convertVectorAndStrokeProps` besides its
//! network and outlines, with `importStrokeWidthProfile` and the Kalka stroke brush.

use std::f64::consts::PI;

use super::plugin_data::kalka_value;
use super::record::Record;
use super::vector::VectorData;
use crate::json::Json;
use crate::json_parse::{self, JsonValue};
use crate::kiwi::Value;

/// `DEFAULT_STROKE_MITER_LIMIT`.
const DEFAULT_MITER_LIMIT: f64 = 4.0;

/// The layer's join, else the first a vertex of its network sets, else a miter. The paint
/// conversion gives each stroke the same one.
pub fn stroke_join<'a>(record: &Record<'a>, vector: &VectorData<'a>) -> &'a str {
    record
        .text("strokeJoin")
        .or_else(|| {
            vector
                .network
                .as_ref()
                .and_then(|network| network.first_vertex_join(&vector.styles))
        })
        .unwrap_or("MITER")
}

pub fn write(json: &mut Json, record: &Record, join: &str) {
    write_arc(json, record);
    // Per-vertex caps stay on the network: one on the layer would head both ends of an arrow.
    json.key("strokeCap")
        .string(record.text("strokeCap").unwrap_or("NONE"));
    json.key("strokeJoin").string(join);
    json.key("dashPattern");
    match record.get("dashPattern").filter(Value::is_array) {
        Some(pattern) => json.value(&pattern),
        None => json.begin_array().end_array(),
    };
    for (key, field) in [
        ("borderTopWeight", "borderTopWeight"),
        ("borderRightWeight", "borderRightWeight"),
        ("borderBottomWeight", "borderBottomWeight"),
        ("borderLeftWeight", "borderLeftWeight"),
        ("strokeMiterLimit", "miterLimit"),
    ] {
        let fallback = if field == "miterLimit" {
            DEFAULT_MITER_LIMIT
        } else {
            0.0
        };
        json.key(key)
            .number(record.number(field).unwrap_or(fallback));
    }
    json.key("independentStrokeWeights").bool(
        record
            .boolean("borderStrokeWeightsIndependent")
            .unwrap_or(false),
    );
    write_width_profile(json, record);
    json.key("strokeBrush");
    match kalka_value(record, "strokeBrush").and_then(StrokeBrush::parse) {
        Some(brush) => brush.write(json),
        None => {
            json.null();
        }
    }
}

/// `mapArcData`: an ellipse's arc, whole and solid unless it says otherwise.
fn write_arc(json: &mut Json, record: &Record) {
    json.key("arcData");
    let Some(arc) = record.get("arcData").filter(Value::is_object) else {
        json.null();
        return;
    };
    let field = |name: &str, fallback: f64| {
        arc.get(name)
            .map_or(fallback, |value| value.number().unwrap_or(f64::NAN))
    };
    json.begin_object();
    json.key("startingAngle")
        .number(field("startingAngle", 0.0));
    json.key("endingAngle")
        .number(field("endingAngle", 2.0 * PI));
    json.key("innerRadius").number(field("innerRadius", 0.0));
    json.end_object();
}

/// `importStrokeWidthProfile`: each point's place along the path and reach on either side, as
/// fractions of the weight; a point with a non-finite number is left out.
fn write_width_profile(json: &mut Json, record: &Record) {
    json.key("strokeWidthProfile").begin_array();
    let points = record.get("variableWidthPoints").and_then(|p| p.items());
    for point in points.into_iter().flatten() {
        let Some(point) = point.object() else {
            continue;
        };
        let field = |name: &str, fallback: f64| match point.get(name) {
            None => Some(fallback),
            Some(value) => value.number().filter(|number| number.is_finite()),
        };
        let (Some(position), Some(ascent), Some(descent)) = (
            field("position", 0.0),
            field("ascent", 0.5),
            field("descent", 0.5),
        ) else {
            continue;
        };
        json.begin_object();
        json.key("position").number(position);
        json.key("ascent").number(ascent);
        json.key("descent").number(descent);
        json.end_object();
    }
    json.end_array();
}

/// A Kalka stroke brush as its plugin data keeps it: JSON with every field of the right type,
/// or no brush at all.
struct StrokeBrush {
    kind: &'static str,
    id: String,
    numbers: [f64; 6],
    reverse: bool,
}

const BRUSH_NUMBERS: [&str; 6] = [
    "gap",
    "wiggle",
    "sizeJitter",
    "angularJitter",
    "rotation",
    "seed",
];

impl StrokeBrush {
    fn parse(text: &str) -> Option<Self> {
        let value = json_parse::parse(text)?;
        if !matches!(value, JsonValue::Object(_)) {
            return None;
        }
        let kind = match value.get("type")? {
            JsonValue::String(kind) if kind == "STRETCH" => "STRETCH",
            JsonValue::String(kind) if kind == "SCATTER" => "SCATTER",
            _ => return None,
        };
        let JsonValue::String(id) = value.get("id")? else {
            return None;
        };
        let mut numbers = [0.0; 6];
        for (slot, name) in numbers.iter_mut().zip(BRUSH_NUMBERS) {
            *slot = value
                .get(name)?
                .number()
                .filter(|number| number.is_finite())?;
        }
        let JsonValue::Bool(reverse) = *value.get("reverse")? else {
            return None;
        };
        let id = id.clone();
        Some(StrokeBrush {
            kind,
            id,
            numbers,
            reverse,
        })
    }

    fn write(&self, json: &mut Json) {
        json.begin_object();
        json.key("type").string(self.kind);
        json.key("id").string(&self.id);
        for (name, number) in BRUSH_NUMBERS.iter().zip(self.numbers) {
            json.key(name).number(number);
        }
        json.key("reverse").bool(self.reverse);
        json.end_object();
    }
}
