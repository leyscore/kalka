//! Text set on a path: the box its lettering needs, as `expandPathTextLayoutBox` in
//! `path/text-layout.ts` grows it.
//!
//! Figma often sizes a text path's box tighter than its painted outlines. Frames clip their
//! children to their boxes, so the box grows to cover the outlines and the glyphs, and the layer
//! moves the other way so the design does not jump.

use super::basics::Place;
use super::derived_text::Glyph;
use super::plugin_data::kalka_value;
use super::record::Record;
use crate::json::Json;
use crate::json_parse::{self, JsonValue};

/// `textPathBox`: where the box Figma laid the path out in sits in the grown one. When the box
/// grew left or up, what is drawn in the layer's space (glyphs, fill and stroke geometry) moves
/// right and down by as much, so it stays where it was.
pub struct PathTextBox {
    text_path_box: [f64; 4],
}

impl PathTextBox {
    pub fn write(&self, json: &mut Json) {
        let [x, y, width, height] = self.text_path_box;
        json.key("textPathBox").begin_object();
        json.key("x").number(x);
        json.key("y").number(y);
        json.key("width").number(width);
        json.key("height").number(height);
        json.end_object();
    }
}

/// `Math.min`: NaN wins.
fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.min(b)
    }
}

/// `Math.max`: NaN wins.
fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.max(b)
    }
}

fn read_u32(blob: &[u8], offset: usize) -> Option<u32> {
    let bytes = blob.get(offset..offset.checked_add(4)?)?;
    Some(u32::from_le_bytes(bytes.try_into().ok()?))
}

/// Whether `decodeVectorNetworkBlob` reads the blob without running past its end: its
/// vertices, segments and regions with their loops.
fn decodes_as_network(blob: &[u8]) -> bool {
    let read = || -> Option<()> {
        let vertices = read_u32(blob, 0)? as usize;
        let segments = read_u32(blob, 4)? as usize;
        let regions = read_u32(blob, 8)?;
        let mut offset = 12usize
            .checked_add(vertices.checked_mul(12)?)?
            .checked_add(segments.checked_mul(28)?)?;
        if offset > blob.len() {
            return None;
        }
        for _ in 0..regions {
            read_u32(blob, offset)?;
            let loops = read_u32(blob, offset + 4)?;
            offset += 8;
            for _ in 0..loops {
                let count = read_u32(blob, offset)? as usize;
                offset = offset.checked_add(4)?.checked_add(count.checked_mul(4)?)?;
                if offset > blob.len() {
                    return None;
                }
            }
        }
        Some(())
    };
    read().is_some()
}

/// Whether the record has a path its text follows, as `convertTextPathData` finds one.
fn has_text_path(record: &Record, blobs: &[&[u8]]) -> bool {
    if record.text("type") != Some("TEXT_PATH") {
        return false;
    }
    let Some(data) = record.get("vectorData") else {
        return false;
    };
    let size = |axis: &str| data.get("normalizedSize")?.get(axis)?.number();
    let positive = |value: Option<f64>| value.is_some_and(|value| value > 0.0);
    let blob = data
        .get("vectorNetworkBlob")
        .and_then(|index| index.number())
        .and_then(|index| blobs.get(index as usize));
    positive(size("x")) && positive(size("y")) && blob.is_some_and(|blob| decodes_as_network(blob))
}

/// `geometryBlobBounds` of the fill and stroke geometry, as `resolveGeometryPaths` keeps it:
/// the corners of what its outlines reach, `[minX, minY, maxX, maxY]`.
fn geometry_bounds(record: &Record, blobs: &[&[u8]]) -> Option<[f64; 4]> {
    let mut bounds = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    for field in ["fillGeometry", "strokeGeometry"] {
        for path in record
            .get(field)
            .and_then(|paths| paths.objects())
            .into_iter()
            .flatten()
            .flatten()
        {
            let Some(blob) = path
                .get("commandsBlob")
                .and_then(|index| index.number())
                .and_then(|index| blobs.get(index as usize))
            else {
                continue;
            };
            let mut offset = 0;
            while offset < blob.len() {
                let command = blob[offset];
                offset += 1;
                let coordinates = match command {
                    0 => 0,
                    1 | 2 => 1,
                    3 => 2,
                    4 => 3,
                    _ => break,
                };
                for _ in 0..coordinates {
                    if offset + 8 > blob.len() {
                        break;
                    }
                    let float = |at: usize| {
                        f64::from(f32::from_le_bytes([
                            blob[at],
                            blob[at + 1],
                            blob[at + 2],
                            blob[at + 3],
                        ]))
                    };
                    let (x, y) = (float(offset), float(offset + 4));
                    bounds = [
                        js_min(bounds[0], x),
                        js_min(bounds[1], y),
                        js_max(bounds[2], x),
                        js_max(bounds[3], y),
                    ];
                    offset += 8;
                }
            }
        }
    }
    (bounds[0] != f64::INFINITY).then_some(bounds)
}

/// `extractTextPathBox`: the box a Kalka document saved, which reflow may have scaled.
fn saved_box(record: &Record) -> Option<[f64; 4]> {
    let value = json_parse::parse(kalka_value(record, "textPathBox")?)?;
    if !matches!(value, JsonValue::Object(_)) {
        return None;
    }
    let field = |name: &str| value.get(name)?.number();
    let [x, y, width, height] = [field("x")?, field("y")?, field("width")?, field("height")?];
    ((x + y + width + height).is_finite() && width > 0.0 && height > 0.0)
        .then_some([x, y, width, height])
}

/// Grows a text path's box to its lettering, moving `place` and the glyphs to match, and says
/// how far it grew. `None` for a layer that is not text on a path.
pub fn expand(
    record: &Record,
    node_type: &str,
    blobs: &[&[u8]],
    place: &mut Place,
    glyphs: &mut [Glyph],
) -> Option<PathTextBox> {
    if node_type != "TEXT" || !has_text_path(record, blobs) {
        return None;
    }
    let (width, height) = (place.width, place.height);
    let [mut min_x, mut min_y, mut max_x, mut max_y] =
        geometry_bounds(record, blobs).unwrap_or([0.0, 0.0, width, height]);
    // Glyphs are placed by their baselines: pad by the font size to cover ascent and bearings.
    for glyph in glyphs.iter() {
        let pad = glyph.font_size.filter(|size| !size.is_nan()).unwrap_or(0.0);
        min_x = js_min(min_x, glyph.x - pad * 0.25);
        min_y = js_min(min_y, glyph.y - pad);
        max_x = js_max(max_x, glyph.x + pad);
        max_y = js_max(max_y, glyph.y + pad * 0.35);
    }
    let pad = |past: bool| if past { 1.0 } else { 0.0 };
    let left = js_max(0.0, -min_x + pad(min_x < 0.0));
    let top = js_max(0.0, -min_y + pad(min_y < 0.0));
    let right = js_max(0.0, max_x - width + pad(max_x > width));
    let bottom = js_max(0.0, max_y - height + pad(max_y > height));

    let mut text_path_box = [0.0, 0.0, width, height];
    if !(left == 0.0 && top == 0.0 && right == 0.0 && bottom == 0.0) {
        place.x -= left;
        place.y -= top;
        place.width = width + left + right;
        place.height = height + top + bottom;
        if left != 0.0 || top != 0.0 {
            text_path_box = [left, top, width, height];
            for glyph in glyphs.iter_mut() {
                glyph.x += left;
                glyph.y += top;
            }
        }
    }
    // A saved Kalka document keeps the true box, in the layer's space before it grew.
    if let Some([x, y, width, height]) = saved_box(record) {
        text_path_box = [x + text_path_box[0], y + text_path_box[1], width, height];
    }
    Some(PathTextBox { text_path_box })
}
