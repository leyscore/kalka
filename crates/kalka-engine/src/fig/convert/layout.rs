//! Auto layout and grid layout: `convertLayoutProps`.

use super::grid;
use super::plugin_data::kalka_text;
use super::record::Record;
use crate::json::Json;
use crate::kiwi::Value;

/// `mapStackMode`.
fn layout_mode(value: Option<&str>) -> &'static str {
    match value {
        Some("HORIZONTAL") => "HORIZONTAL",
        Some("VERTICAL") => "VERTICAL",
        Some("GRID") => "GRID",
        _ => "NONE",
    }
}

/// `mapStackSizing`.
fn sizing(value: Option<&str>) -> &'static str {
    match value {
        Some("RESIZE_TO_FIT") | Some("RESIZE_TO_FIT_WITH_IMPLICIT_SIZE") => "HUG",
        _ => "FIXED",
    }
}

/// `mapStackJustify`.
fn justify(value: Option<&str>) -> &'static str {
    match value {
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("SPACE_BETWEEN") | Some("SPACE_EVENLY") => "SPACE_BETWEEN",
        _ => "MIN",
    }
}

/// `mapStackCounterAlign`.
fn counter_align(value: Option<&str>) -> &'static str {
    match value {
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("STRETCH") => "STRETCH",
        Some("BASELINE") => "BASELINE",
        _ => "MIN",
    }
}

/// `mapAlignSelf`.
fn align_self(value: Option<&str>) -> &'static str {
    match value {
        Some("MIN") => "MIN",
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("STRETCH") => "STRETCH",
        Some("BASELINE") => "BASELINE",
        _ => "AUTO",
    }
}

const DIRECTIONS: [&str; 3] = ["AUTO", "LTR", "RTL"];

/// Whether any paint of a list shows.
fn any_visible(paints: Option<Value>) -> bool {
    paints
        .and_then(|paints| paints.items())
        .is_some_and(|mut paints| {
            paints.any(|paint| paint.get("visible").and_then(|v| v.boolean()) != Some(false))
        })
}

/// A frame's auto-layout mode and how it sizes along its two axes.
fn mode_and_sizing(record: &Record) -> [&'static str; 3] {
    let mode = layout_mode(record.text("stackMode"));
    let primary_sizing = if record.get("stackPrimarySizing").is_none()
        && matches!(mode, "HORIZONTAL" | "VERTICAL")
    {
        "HUG"
    } else {
        sizing(record.text("stackPrimarySizing"))
    };
    let counter_sizing = sizing(record.text("stackCounterSizing"));
    [mode, primary_sizing, counter_sizing]
}

/// How a frame lays its children out.
pub fn write_container(json: &mut Json, record: &Record) {
    let [mode, primary_sizing, counter_sizing] = mode_and_sizing(record);
    let spacing = record.number("stackSpacing");

    json.key("layoutMode").string(mode);
    json.key("itemSpacing").number(spacing.unwrap_or(0.0));
    // `convertLayoutPadding`.
    let base = record.number("stackPadding").unwrap_or(0.0);
    for (key, field) in [
        ("paddingTop", "stackVerticalPadding"),
        ("paddingBottom", "stackPaddingBottom"),
        ("paddingLeft", "stackHorizontalPadding"),
        ("paddingRight", "stackPaddingRight"),
    ] {
        json.key(key).number(record.number(field).unwrap_or(base));
    }
    json.key("primaryAxisSizing").string(primary_sizing);
    json.key("counterAxisSizing").string(counter_sizing);
    json.key("primaryAxisAlign").string(justify(
        record
            .text("stackPrimaryAlignItems")
            .or_else(|| record.text("stackJustify")),
    ));
    json.key("counterAxisAlign").string(counter_align(
        record
            .text("stackCounterAlignItems")
            .or_else(|| record.text("stackCounterAlign")),
    ));
    json.key("layoutWrap")
        .string(if record.text("stackWrap") == Some("WRAP") {
            "WRAP"
        } else {
            "NO_WRAP"
        });
    // Figma saves NaN while the space between wrapped lines follows the item spacing.
    let counter_spacing = record.number("stackCounterSpacing");
    json.key("counterAxisSpacing")
        .number(match counter_spacing {
            Some(value) if value.is_nan() => spacing.unwrap_or(0.0),
            other => other.unwrap_or(0.0),
        });
    if mode == "GRID" {
        grid::write_container(json, record);
    }
    json.key("counterAxisAlignContent").string(
        if record.text("stackCounterAlignContent") == Some("SPACE_BETWEEN") {
            "SPACE_BETWEEN"
        } else {
            "AUTO"
        },
    );
    json.key("itemReverseZIndex")
        .bool(record.boolean("stackReverseZIndex").unwrap_or(false));
    json.key("strokesIncludedInLayout")
        .bool(record.boolean("bordersTakeSpace").unwrap_or(false));
}

/// How a layer sits in a frame that lays its children out.
pub fn write_child(json: &mut Json, record: &Record) {
    json.key("layoutPositioning")
        .string(if record.text("stackPositioning") == Some("ABSOLUTE") {
            "ABSOLUTE"
        } else {
            "AUTO"
        });
    json.key("layoutGrow")
        .number(record.number("stackChildPrimaryGrow").unwrap_or(0.0));
    // A grid child's place down its cell is its `align-self`.
    let vertical = grid::child_align(record.get("gridChildVerticalAlign"));
    json.key("layoutAlignSelf").string(if vertical == "AUTO" {
        align_self(record.text("stackChildAlignSelf"))
    } else {
        vertical
    });
    json.key("gridChildHorizontalAlign")
        .string(grid::child_align(record.get("gridChildHorizontalAlign")));
}

pub fn write_direction(json: &mut Json, record: &Record) {
    json.key("layoutDirection")
        .string(kalka_text(record, "layoutDirection", &DIRECTIONS).unwrap_or("AUTO"));
}

/// The box a layer keeps until it is laid out.
pub fn write_saved_box(json: &mut Json, record: &Record) {
    let [mode, primary_sizing, counter_sizing] = mode_and_sizing(record);
    // `visibleContainerDerivedLayout`: a hugging auto-layout frame with visible paint keeps its
    // saved box until it is laid out, so its background does not flash at the wrong size.
    // Otherwise a text keeps the size Figma laid it out at (`convertDerivedText`).
    let hugs = primary_sizing == "HUG" || counter_sizing == "HUG";
    let painted =
        || any_visible(record.get("fillPaints")) || any_visible(record.get("strokePaints"));
    if mode != "NONE" && hugs && painted() {
        let transform = record.get("transform").and_then(|t| t.object());
        let field = |name: &'static str| transform.as_ref()?.get(name)?.number();
        json.key("derivedLayout").begin_object();
        json.key("x").number(field("m02").unwrap_or(0.0));
        json.key("y").number(field("m12").unwrap_or(0.0));
        json.key("width")
            .number(record.nested_number("size", "x").unwrap_or(100.0));
        json.key("height")
            .number(record.nested_number("size", "y").unwrap_or(100.0));
        json.end_object();
    } else {
        match saved_text_size(record) {
            Some((width, height)) => {
                json.key("derivedLayout").begin_object();
                json.key("width").number(width);
                json.key("height").number(height);
                json.end_object();
            }
            None => {
                json.key("derivedLayout").null();
            }
        }
    }
}

/// The size Figma laid a text out at: `savedTextLayout(nc)?.layoutSize`. Files from before
/// `derivedTextData` keep it in `textData`.
fn saved_text_size(record: &Record) -> Option<(f64, f64)> {
    let size = match record.get("derivedTextData") {
        Some(data) => data.get("layoutSize")?,
        None => record.get("textData")?.get("layoutSize")?,
    }
    .object()?;
    Some((size.get("x")?.number()?, size.get("y")?.number()?))
}
