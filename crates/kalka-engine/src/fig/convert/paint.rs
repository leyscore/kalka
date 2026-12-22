//! Fills, strokes and effects: `convertFills`, `convertStrokes` and `convertEffects` in
//! `packages/fig/src/node-change/paint.ts`.
//!
//! Each paint is scanned once and its fields read where they sit in the message; colors,
//! vectors and matrices are Kiwi structs, so they are copied as the decoder gives them.

use std::fmt::Write;

use super::record::{guid_string, Record};
use crate::json::Json;
use crate::kiwi::{Object, Value};

/// A number JavaScript reads as true: neither 0 nor NaN.
fn truthy(value: Option<f64>) -> Option<f64> {
    value.filter(|n| *n != 0.0 && !n.is_nan())
}

fn number(object: &Object, name: &'static str) -> Option<f64> {
    object.get(name)?.number()
}

fn text<'a>(object: &Object<'a>, name: &'static str) -> Option<&'a str> {
    object.get(name)?.text()
}

fn boolean(object: &Object, name: &'static str) -> Option<bool> {
    object.get(name)?.boolean()
}

/// `convertColor`: the saved color, or opaque black.
fn write_color(json: &mut Json, color: Option<Value>) {
    match color.filter(Value::is_object) {
        Some(color) => json.value(&color),
        None => json
            .begin_object()
            .key("r")
            .number(0.0)
            .key("g")
            .number(0.0)
            .key("b")
            .number(0.0)
            .key("a")
            .number(1.0)
            .end_object(),
    };
}

/// `sceneScaleMode`: Figma's Crop is `STRETCH` in the file.
fn scale_mode(mode: Option<&str>) -> &'static str {
    match mode {
        Some("STRETCH") => "CROP",
        Some("FIT") => "FIT",
        Some("TILE") => "TILE",
        _ => "FILL",
    }
}

/// `mediaHash`: an image or video's hash as hex, when it has a non-empty one.
fn media_hash(source: Option<Value>) -> Option<String> {
    let bytes = source?.get("hash")?.bytes()?;
    if bytes.is_empty() {
        return None;
    }
    let mut hex = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(hex, "{byte:02x}");
    }
    Some(hex)
}

/// `imageFilterValue` reads a non-finite adjustment as none.
const FILTERS: [(&str, &str); 7] = [
    ("exposure", "exposure"),
    ("contrast", "contrast"),
    ("saturation", "vibrance"),
    ("temperature", "temperature"),
    ("tint", "tint"),
    ("highlights", "highlights"),
    ("shadows", "shadows"),
];

/// `sceneImageFilters`: `paintFilter`, or the older `filterColorAdjust` that has no contrast.
fn write_filters(json: &mut Json, paint: &Object) {
    let filter = paint.get("paintFilter").and_then(|f| f.object());
    let source = match &filter {
        Some(_) => None,
        None => paint.get("filterColorAdjust").and_then(|f| f.object()),
    };
    let Some(source) = filter.as_ref().or(source.as_ref()) else {
        return;
    };
    let values = FILTERS.map(|(key, field)| {
        let value = if key == "contrast" {
            filter.as_ref().and_then(|f| number(f, field))
        } else {
            number(source, field)
        };
        (key, truthy(value))
    });
    // Kept values are non-zero; the adjustments count only when one of them is finite.
    if !values
        .iter()
        .any(|(_, value)| value.is_some_and(f64::is_finite))
    {
        return;
    }
    json.key("filters").begin_object();
    for (key, value) in values {
        if let Some(value) = value {
            json.key(key).number(value);
        }
    }
    json.end_object();
}

/// `convertPaint`: the fields of a paint, whether it ends up a fill or a stroke. Leaves the
/// object open for a stroke's own fields.
fn write_paint_fields(json: &mut Json, paint: &Object) {
    let ty = text(paint, "type");
    if let Some(ty) = ty {
        json.key("type").string(ty);
    }
    json.key("color");
    write_color(json, paint.get("color"));
    json.key("opacity")
        .number(number(paint, "opacity").unwrap_or(1.0));
    json.key("visible")
        .bool(boolean(paint, "visible").unwrap_or(true));
    json.key("blendMode")
        .string(text(paint, "blendMode").unwrap_or("NORMAL"));
    let transform = paint.get("transform").filter(Value::is_object);
    if ty.is_some_and(|ty| ty.starts_with("GRADIENT")) {
        if let Some(stops) = paint.get("stops").and_then(|stops| stops.objects()) {
            json.key("gradientStops").begin_array();
            for stop in stops.flatten() {
                json.begin_object().key("color");
                write_color(json, stop.get("color"));
                match stop.get("position").and_then(|p| p.number()) {
                    Some(position) => json.key("position").number(position),
                    None => json,
                };
                json.end_object();
            }
            json.end_array();
            if let Some(transform) = &transform {
                json.key("gradientTransform").value(transform);
            }
        }
    }
    if matches!(ty, Some("IMAGE" | "VIDEO")) {
        if let Some(image) = media_hash(paint.get("image")) {
            json.key("imageHash").string(&image);
        }
        if ty == Some("VIDEO") {
            if let Some(video) = media_hash(paint.get("video")) {
                json.key("videoHash").string(&video);
            }
        }
        json.key("imageScaleMode")
            .string(scale_mode(text(paint, "imageScaleMode")));
        if let Some(transform) = &transform {
            json.key("imageTransform").value(transform);
        }
        write_filters(json, paint);
    }
    write_schema_fields(json, paint);
}

/// `applySchemaPaintFields`: pattern, noise and custom-effect settings, when set.
fn write_schema_fields(json: &mut Json, paint: &Object) {
    if let Some(id) = paint
        .get("sourceNodeId")
        .and_then(|guid| guid.object())
        .and_then(|guid| guid_string(&guid))
    {
        json.key("sourceNodeId").string(&id);
    }
    for key in ["scale", "spacing"] {
        if let Some(value) = truthy(number(paint, key)) {
            json.key(key).number(value);
        }
    }
    if let Some(spacing) = paint.get("patternSpacing").filter(Value::is_object) {
        json.key("patternSpacing").value(&spacing);
    }
    for key in [
        "patternTileType",
        "verticalAlignment",
        "horizontalAlignment",
        "noiseType",
    ] {
        if let Some(value) = text(paint, key).filter(|value| !value.is_empty()) {
            json.key(key).string(value);
        }
    }
    if let Some(density) = number(paint, "density") {
        json.key("density").number(density);
    }
    if let Some(size) = paint.get("noiseSize").filter(Value::is_object) {
        json.key("noiseSize").value(&size);
    }
    if let Some(id) = paint
        .get("customEffectId")
        .and_then(|id| id.get("guid"))
        .and_then(|guid| guid.object())
        .and_then(|guid| guid_string(&guid))
    {
        json.key("customEffectId").string(&id);
    }
}

/// `convertFills`: a list of Kiwi paints as an array of fills, empty when there is none.
pub fn write_fills(json: &mut Json, paints: Option<Value>) {
    json.begin_array();
    if let Some(paints) = paints.and_then(|paints| paints.objects()) {
        for paint in paints.flatten() {
            json.begin_object();
            write_paint_fields(json, &paint);
            json.end_object();
        }
    }
    json.end_array();
}

/// `convertStrokeAlign`: Figma leaves out the centered default.
fn stroke_align(align: Option<&str>) -> &'static str {
    match align {
        Some("INSIDE") => "INSIDE",
        Some("OUTSIDE") => "OUTSIDE",
        _ => "CENTER",
    }
}

/// A layer's paints and effects, its stroke weight and alignment. `vector_join` is the join of
/// the first vertex of its vector network that sets one, for a record that sets none itself.
pub fn write(json: &mut Json, record: &Record, vector_join: Option<&str>) {
    json.key("fills");
    write_fills(json, record.get("fillPaints"));

    let weight = record.number("strokeWeight");
    let align = stroke_align(record.text("strokeAlign"));
    let cap = record.text("strokeCap").unwrap_or("NONE");
    let join = record.text("strokeJoin").or(vector_join).unwrap_or("MITER");
    let dashes = record.get("dashPattern").filter(Value::is_array);
    json.key("strokes").begin_array();
    if let Some(paints) = record.get("strokePaints").and_then(|p| p.objects()) {
        for paint in paints.flatten() {
            json.begin_object();
            write_paint_fields(json, &paint);
            json.key("weight").number(weight.unwrap_or(1.0));
            json.key("align").string(align);
            json.key("cap").string(cap);
            json.key("join").string(join);
            json.key("dashPattern");
            match &dashes {
                Some(dashes) => json.value(dashes),
                None => json.begin_array().end_array(),
            };
            json.end_object();
        }
    }
    json.end_array();
    json.key("strokeWeight").number(weight.unwrap_or(1.0));
    json.key("strokeAlign").string(align);

    json.key("effects").begin_array();
    if let Some(effects) = record.get("effects").and_then(|e| e.objects()) {
        for effect in effects.flatten() {
            write_effect(json, &effect);
        }
    }
    json.end_array();
}

/// `SCENE_EFFECT_TYPES`: repeat, symmetry and custom effects have no scene effect.
fn effect_type(name: Option<&str>) -> Option<&'static str> {
    Some(match name? {
        "DROP_SHADOW" => "DROP_SHADOW",
        "INNER_SHADOW" => "INNER_SHADOW",
        "LAYER_BLUR" => "LAYER_BLUR",
        "FOREGROUND_BLUR" => "FOREGROUND_BLUR",
        "BACKGROUND_BLUR" => "BACKGROUND_BLUR",
        "NOISE" => "NOISE",
        "GRAIN" => "TEXTURE",
        "GLASS" => "GLASS",
        _ => return None,
    })
}

/// A glass's parts, from the names `.fig` files give them to the plugin API's.
const GLASS_FIELDS: [(&str, &str); 7] = [
    ("refraction", "refractionIntensity"),
    ("depth", "refractionRadius"),
    ("lightAngle", "specularAngle"),
    ("lightIntensity", "specularIntensity"),
    ("dispersion", "chromaticAberration"),
    ("bevelSize", "bevelSize"),
    ("reflectionDistance", "reflectionDistance"),
];

/// One effect of `convertEffects`, with `effectKindFields`.
fn write_effect(json: &mut Json, effect: &Object) {
    let Some(ty) = effect_type(text(effect, "type")) else {
        return;
    };
    json.begin_object();
    json.key("type").string(ty);
    json.key("color");
    write_color(json, effect.get("color"));
    json.key("offset");
    match effect.get("offset").filter(Value::is_object) {
        Some(offset) => json.value(&offset),
        None => json
            .begin_object()
            .key("x")
            .number(0.0)
            .key("y")
            .number(0.0)
            .end_object(),
    };
    json.key("radius")
        .number(number(effect, "radius").unwrap_or(0.0));
    json.key("spread")
        .number(number(effect, "spread").unwrap_or(0.0));
    json.key("visible")
        .bool(boolean(effect, "visible").unwrap_or(true));
    json.key("blendMode")
        .string(text(effect, "blendMode").unwrap_or("NORMAL"));
    json.key("showShadowBehindNode")
        .bool(boolean(effect, "showShadowBehindNode").unwrap_or(true));

    let noise_size = || {
        effect
            .get("noiseSize")
            .and_then(|size| size.get("x"))
            .and_then(|x| x.number())
    };
    if ty.ends_with("_BLUR") {
        if text(effect, "blurOpType") == Some("PROGRESSIVE") {
            json.key("blurType").string("PROGRESSIVE");
            json.key("startRadius")
                .number(number(effect, "startRadius").unwrap_or(0.0));
            for key in ["startOffset", "endOffset"] {
                if let Some(offset) = effect.get(key).filter(Value::is_object) {
                    json.key(key).value(&offset);
                }
            }
        }
    } else if ty == "NOISE" {
        if let Some(size) = noise_size() {
            json.key("noiseSize").number(size);
        }
        let noise = text(effect, "noiseType")
            .filter(|t| matches!(*t, "MONOTONE" | "DUOTONE" | "MULTITONE"))
            .unwrap_or("MONOTONE");
        json.key("noiseType").string(noise);
        if let Some(density) = number(effect, "density") {
            json.key("density").number(density);
        }
        if let Some(color) = effect.get("secondaryColor").filter(Value::is_object) {
            json.key("secondaryColor").value(&color);
        }
        if let Some(opacity) = number(effect, "opacity") {
            json.key("opacity").number(opacity);
        }
    } else if ty == "TEXTURE" {
        if let Some(size) = noise_size() {
            json.key("noiseSize").number(size);
        }
        json.key("clipToShape")
            .bool(boolean(effect, "clipToShape").unwrap_or(true));
    } else if ty == "GLASS" {
        for (key, field) in GLASS_FIELDS {
            if let Some(value) = number(effect, field) {
                json.key(key).number(value);
            }
        }
    }
    json.end_object();
}
