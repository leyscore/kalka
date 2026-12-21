//! Where a layer came from (`extractSourceMetadata`): its record's id and place among its
//! siblings, and the record's own fields that Kalka keeps as they were, so a save gives Figma
//! back what it wrote.

use super::blob_index;
use super::record::{guid_string, Record};
use crate::json::Json;
use crate::kiwi::{Shape, Value};

/// `FIGMA_RAW_NODE_FIELD_KEYS`: the record fields kept as they came.
const RAW_NODE_FIELDS: [&str; 102] = [
    "styleIdForFill",
    "styleIdForStrokeFill",
    "styleIdForText",
    "styleIdForEffect",
    "styleIdForGrid",
    "styleType",
    "componentPropAssignments",
    "backgroundPaints",
    "layoutGrids",
    "exportSettings",
    "componentPropDefs",
    "componentPropRefs",
    "variantPropSpecs",
    "stateGroupPropertyValueOrders",
    "isStateGroup",
    "version",
    "sourceLibraryKey",
    "userFacingVersion",
    "description",
    "key",
    "sortPosition",
    "detachedSymbolId",
    "documentColorProfile",
    "variableConsumptionMap",
    "variableModeBySetMap",
    "parameterConsumptionMap",
    "editInfo",
    "backgroundColor",
    "blendMode",
    "pageType",
    "isPageDivider",
    "guides",
    "handoffStatusMap",
    "annotationCategories",
    "miterLimit",
    "mask",
    "maskType",
    "maskIsOutline",
    "strokeWeight",
    "strokeJoin",
    "borderStrokeWeightsIndependent",
    "borderTopWeight",
    "borderRightWeight",
    "borderBottomWeight",
    "borderLeftWeight",
    "minSize",
    "maxSize",
    "targetAspectRatio",
    "gridRows",
    "gridColumns",
    "gridRowAnchor",
    "gridColumnAnchor",
    "gridRowSpan",
    "gridColumnSpan",
    "gridColumnsSizing",
    "gridRowsSizing",
    "gridChildVerticalAlign",
    "gridChildHorizontalAlign",
    "textAutoResize",
    "textAlignHorizontal",
    "textAlignVertical",
    "textData",
    "lineHeight",
    "fontName",
    "fontSize",
    "letterSpacing",
    "textTracking",
    "fontVersion",
    "textUserLayoutVersion",
    "textExplicitLayoutVersion",
    "fontVariations",
    "fontVariantCommonLigatures",
    "fontVariantContextualLigatures",
    "toggledOnOTFeatures",
    "toggledOffOTFeatures",
    "leadingTrim",
    "textDecorationFillPaints",
    "textUnderlineOffset",
    "textDecorationThickness",
    "textDecorationStyle",
    "semanticWeight",
    "semanticItalic",
    "maxLines",
    "textPathStart",
    "derivedTextData",
    "fillPaints",
    "strokePaints",
    "effects",
    "sectionStatusInfo",
    "prototypeStartNodeID",
    "prototypeInteractions",
    "transitionInfo",
    "codeSyntax",
    "lockMode",
    "slideThemeMap",
    "isSoftDeleted",
    "brushType",
    "scatterStrokeSettings",
    "vectorOperationVersion",
    "vectorData",
    "fillGeometry",
    "strokeGeometry",
];

/// `extractFigmaLayoutMetadata`: the auto-layout fields as Figma saved them.
const LAYOUT_FIELDS: [&str; 20] = [
    "stackMode",
    "stackSpacing",
    "stackPadding",
    "stackPaddingRight",
    "stackPaddingBottom",
    "stackCounterAlign",
    "stackJustify",
    "stackCounterAlignItems",
    "stackPrimaryAlignItems",
    "stackPrimarySizing",
    "stackCounterSizing",
    "stackVerticalPadding",
    "stackHorizontalPadding",
    "stackWrap",
    "stackPositioning",
    "stackChildPrimaryGrow",
    "stackChildAlignSelf",
    "stackCounterSpacing",
    "bordersTakeSpace",
    "stackReverseZIndex",
];

/// Fields whose number names one of the message's blobs.
fn is_blob_field(name: &str) -> bool {
    name == "commandsBlob" || name == "vectorNetworkBlob"
}

/// A value with every blob it names carried along, as `preserveFigmaPayloadBlobs` keeps it:
/// a `commandsBlob` or `vectorNetworkBlob` index becomes `{ __kalkaFigmaBlob: bytes }` when the
/// message has that blob.
fn write_preserved(json: &mut Json, value: &Value, blobs: &[&[u8]]) {
    match value.shape() {
        Shape::Array => {
            json.begin_array();
            for item in value.items().into_iter().flatten() {
                write_preserved(json, &item, blobs);
            }
            json.end_array();
        }
        Shape::Object => {
            json.begin_object();
            for (name, item) in value.object().iter().flat_map(|object| object.entries()) {
                if item.is_unknown_enum() {
                    continue;
                }
                json.key(name);
                match item
                    .number()
                    .filter(|_| is_blob_field(name))
                    .and_then(|number| blob_index(blobs, number))
                {
                    Some(index) => {
                        json.begin_object().key("__kalkaFigmaBlob").blob(index);
                        json.end_object();
                    }
                    _ => write_preserved(json, &item, blobs),
                }
            }
            json.end_object();
        }
        _ => {
            json.value(value);
        }
    }
}

/// A field written as preserved, or the empty array `?? []` gives.
fn write_preserved_or_empty(json: &mut Json, value: Option<Value>, blobs: &[&[u8]]) {
    match value {
        Some(value) => write_preserved(json, &value, blobs),
        None => {
            json.begin_array().end_array();
        }
    }
}

/// A struct copied as it is, or `null`.
fn write_copy_or_null(json: &mut Json, value: Option<Value>) {
    match value {
        Some(value) => json.value(&value),
        None => json.null(),
    };
}

pub fn write(json: &mut Json, record: &Record, blobs: &[&[u8]]) {
    json.key("source").begin_object();
    json.key("format").string("fig");
    match record
        .get("guid")
        .and_then(|guid| guid.object())
        .and_then(|guid| guid_string(&guid))
    {
        Some(id) => json.key("id").string(&id),
        None => json.key("id").null(),
    };
    match record
        .get("parentIndex")
        .and_then(|index| index.get("position"))
        .and_then(|position| position.text())
    {
        Some(position) => json.key("orderKey").string(position),
        None => json.key("orderKey").null(),
    };
    json.key("editedFields").begin_array().end_array();
    json.key("fig").begin_object();

    json.key("rawSize");
    write_copy_or_null(json, record.get("size"));
    json.key("rawTransform");
    write_copy_or_null(json, record.get("transform"));
    json.key("rawNodeFields").begin_object();
    for name in RAW_NODE_FIELDS {
        if let Some(value) = record.get(name).filter(|value| !value.is_unknown_enum()) {
            json.key(name);
            write_preserved(json, &value, blobs);
        }
    }
    json.end_object();

    let symbol_data = record.get("symbolData");
    json.key("symbolOverrides");
    write_preserved_or_empty(
        json,
        symbol_data.and_then(|data| data.get("symbolOverrides")),
        blobs,
    );
    json.key("componentPropAssignments");
    write_preserved_or_empty(json, record.get("componentPropAssignments"), blobs);
    json.key("derivedSymbolData");
    write_preserved_or_empty(json, record.get("derivedSymbolData"), blobs);
    json.key("derivedSymbolDataLayoutVersion")
        .number_or_null(record.number("derivedSymbolDataLayoutVersion"));
    json.key("uniformScaleFactor").number_or_null(
        symbol_data
            .and_then(|data| data.get("uniformScaleFactor"))
            .and_then(|factor| factor.number()),
    );

    json.key("layout").begin_object();
    for name in LAYOUT_FIELDS {
        if let Some(value) = record.get(name).filter(|value| !value.is_unknown_enum()) {
            json.key(name).value(&value);
        }
    }
    json.end_object();

    json.end_object().end_object();
}
