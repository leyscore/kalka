//! A text's characters, alignment, decoration, spacing, paragraphs and lists: `convertTextProps`
//! with `text/values.ts` and `text/lines.ts`. Every record gets these fields, text or not.

use super::derived_text::SavedLayout;
use super::paint;
use super::plugin_data::kalka_text;
use super::record::Record;
use crate::json::Json;
use crate::kiwi::Value;

/// `DIRECTIONS`: the directions a text's plugin data may set.
const DIRECTIONS: [&str; 3] = ["AUTO", "LTR", "RTL"];

/// A `Number` struct as Figma saves sizes in units: a value and its units.
pub struct Measure<'a> {
    pub value: Option<f64>,
    units: Option<&'a str>,
}

pub fn measure<'a>(record: &Record<'a>, field: &'static str) -> Option<Measure<'a>> {
    let number = record.get(field)?;
    Some(Measure {
        value: number.get("value").and_then(|value| value.number()),
        units: number.get("units").and_then(|units| units.text()),
    })
}

/// A field's value, or NaN where JavaScript would compute with `undefined`.
pub fn value_or_nan(measure: &Measure) -> f64 {
    measure.value.unwrap_or(f64::NAN)
}

pub fn write(json: &mut Json, record: &Record, layout: Option<&SavedLayout>) {
    let characters = characters(record);
    json.key("text").string(characters);
    let font_size = record.number("fontSize");
    json.key("fontSize").number(font_size.unwrap_or(14.0));
    let text_or =
        |field: &'static str, default: &'static str| record.text(field).unwrap_or(default);
    json.key("textAlignHorizontal")
        .string(text_or("textAlignHorizontal", "LEFT"));
    json.key("textAlignVertical")
        .string(text_or("textAlignVertical", "TOP"));
    json.key("textAutoResize")
        .string(text_or("textAutoResize", "NONE"));
    json.key("textCase").string(text_or("textCase", "ORIGINAL"));
    json.key("leadingTrim")
        .string(text_or("leadingTrim", "NONE"));

    let line_height = measure(record, "lineHeight");
    json.key("lineHeight").number_or_null(imported_line_height(
        record,
        line_height.as_ref(),
        layout,
    ));
    let letter_spacing = measure(record, "letterSpacing");
    json.key("letterSpacing").number(
        letter_spacing
            .as_ref()
            .map_or(0.0, |spacing| letter_spacing_pixels(spacing, font_size)),
    );
    // Figma's Auto is 100% of the font's own height; a percentage typed in is a multiple, RAW.
    json.key("lineHeightUnit").string(
        if line_height.as_ref().and_then(|height| height.units) == Some("RAW") {
            "PERCENT"
        } else {
            "PIXELS"
        },
    );
    json.key("letterSpacingUnit").string(match letter_spacing {
        Some(Measure {
            units: Some("PERCENT"),
            value,
        }) if value != Some(0.0) => "PERCENT",
        _ => "PIXELS",
    });
    for field in ["paragraphSpacing", "paragraphIndent", "listSpacing"] {
        json.key(field).number(record.number(field).unwrap_or(0.0));
    }
    write_list_lines(json, record);
    json.key("maxLines")
        .number_or_null(record.number("maxLines"));
    json.key("textTruncation")
        .string(if record.text("textTruncation") == Some("ENDING") {
            "ENDING"
        } else {
            "DISABLED"
        });
}

pub fn write_direction(json: &mut Json, record: &Record) {
    json.key("textDirection")
        .string(kalka_text(record, "textDirection", &DIRECTIONS).unwrap_or("AUTO"));
}

/// `nc.textData?.characters ?? ''`.
pub fn characters<'a>(record: &Record<'a>) -> &'a str {
    record
        .get("textData")
        .and_then(|data| data.get("characters")?.text())
        .unwrap_or_default()
}

/// `convertLetterSpacing`: a letter spacing in pixels.
pub fn letter_spacing_pixels(spacing: &Measure, font_size: Option<f64>) -> f64 {
    let value = value_or_nan(spacing);
    match spacing.units {
        Some("PERCENT") => (value / 100.0) * font_size.unwrap_or(14.0),
        _ => value,
    }
}

/// `mapTextDecoration`.
pub fn decoration(saved: Option<&str>) -> &'static str {
    match saved {
        Some("UNDERLINE") => "UNDERLINE",
        Some("STRIKETHROUGH") => "STRIKETHROUGH",
        _ => "NONE",
    }
}

/// `convertTextDecorationProps`.
pub fn write_decoration(json: &mut Json, record: &Record) {
    json.key("textDecoration")
        .string(decoration(record.text("textDecoration")));
    json.key("textDecorationStyle")
        .string(record.text("textDecorationStyle").unwrap_or("SOLID"));
    json.key("textDecorationThickness")
        .number_or_null(measure(record, "textDecorationThickness").map(|m| value_or_nan(&m)));
    json.key("textDecorationFills");
    paint::write_fills(json, record.get("textDecorationFillPaints"));
    json.key("textDecorationSkipInk")
        .bool(record.boolean("textDecorationSkipInk").unwrap_or(true));
    json.key("textUnderlineOffset")
        .number_or_null(measure(record, "textUnderlineOffset").map(|m| value_or_nan(&m)));
}

/// `convertLineHeight`: a line height in pixels, or `None` for units it does not know.
pub fn declared_line_height(height: &Measure, font_size: Option<f64>) -> Option<f64> {
    let value = value_or_nan(height);
    let size = font_size.unwrap_or(14.0);
    match height.units? {
        "PIXELS" => Some(value),
        "PERCENT" => Some((value / 100.0) * size),
        "RAW" => Some(value * size),
        _ => None,
    }
}

/// `Math.round`: halves round up, toward positive infinity.
fn js_round(value: f64) -> f64 {
    let floor = value.floor();
    if value - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

/// `importedTextLineHeight`: the line height Figma laid the text out with.
fn imported_line_height(
    record: &Record,
    height: Option<&Measure>,
    layout: Option<&SavedLayout>,
) -> Option<f64> {
    let units = height.map_or("PERCENT", |height| height.units.unwrap_or("PERCENT"));
    let is_auto = height.is_none_or(|height| units == "PERCENT" && value_or_nan(height) == 100.0);
    let declared = height
        .filter(|_| !is_auto)
        .and_then(|height| declared_line_height(height, record.number("fontSize")));
    if kalka_text(record, "lineHeight", &["AS_SET"]).is_some() {
        return declared;
    }
    let baselines: Vec<Value> = layout
        .and_then(|layout| layout.get("baselines")?.items())
        .into_iter()
        .flatten()
        .collect();
    let line_field = |line: Option<&Value>, name: &'static str| line?.get(name)?.number();
    let derived = line_field(baselines.first(), "lineHeight").filter(|value| value.is_finite());
    // A percentage, Figma's Auto included, is of the font's own height, which the saved lines
    // report already applied; seen on text in a box, where text on a path keeps its line's.
    let font_relative = record.text("type") == Some("TEXT") && units == "PERCENT";
    if let (true, Some(derived)) = (font_relative, derived) {
        return Some(js_round(derived));
    }
    if let Some(declared) = declared {
        // `laidOutWithLineHeight`: lines that far apart, or one line that tall.
        let close = |value: Option<f64>| value.is_some_and(|value| (value - declared).abs() < 0.5);
        let laid_out = match baselines.len() {
            0 => false,
            1 => close(layout.and_then(|layout| layout.get("layoutSize")?.get("y")?.number())),
            _ => close(Some(
                line_field(baselines.get(1), "lineY").unwrap_or(0.0)
                    - line_field(baselines.first(), "lineY").unwrap_or(0.0),
            )),
        };
        if laid_out {
            return Some(declared);
        }
    }
    derived.or(declared)
}

/// `importListLines`: each paragraph's list, or none at all when no paragraph is in one.
fn write_list_lines(json: &mut Json, record: &Record) {
    let lines: Vec<(&str, f64)> = record
        .get("textData")
        .and_then(|data| data.get("lines")?.objects())
        .into_iter()
        .flatten()
        .flatten()
        .map(|line| {
            let kind = match line.get("lineType").and_then(|ty| ty.text()) {
                Some("ORDERED_LIST") => "ORDERED",
                Some("UNORDERED_LIST") => "UNORDERED",
                _ => "NONE",
            };
            let level = if kind == "NONE" {
                0.0
            } else {
                let indentation = line
                    .get("indentationLevel")
                    .and_then(|level| level.number())
                    .unwrap_or(1.0);
                (indentation - 1.0).max(0.0)
            };
            (kind, level)
        })
        .collect();
    json.key("listLines").begin_array();
    if lines.iter().any(|(kind, _)| *kind != "NONE") {
        for (kind, level) in lines {
            json.begin_object();
            json.key("type").string(kind);
            json.key("level").number(level);
            json.end_object();
        }
    }
    json.end_array();
}
