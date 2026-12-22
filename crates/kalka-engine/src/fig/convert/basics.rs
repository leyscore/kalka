//! A layer's type, name, place, corners, constraints, size limits and mask: the fields of
//! `nodeChangeToProps` that read one or two record fields each.

use std::f64::consts::PI;

use super::plugin_data::kalka_text;
use super::record::Record;
use crate::json::Json;

/// `NODE_TYPE_MAP`: Figma's type names as Kalka's; anything else becomes a rectangle.
fn map_node_type(name: Option<&str>) -> &'static str {
    match name {
        Some("DOCUMENT") => "DOCUMENT",
        Some("VARIABLE") => "VARIABLE",
        Some("CANVAS") => "CANVAS",
        Some("FRAME") => "FRAME",
        Some("ROUNDED_RECTANGLE") => "ROUNDED_RECTANGLE",
        Some("ELLIPSE") => "ELLIPSE",
        // A text on a path stays text, with a path of its own.
        Some("TEXT") | Some("TEXT_PATH") => "TEXT",
        Some("LINE") => "LINE",
        Some("STAR") => "STAR",
        Some("REGULAR_POLYGON") => "POLYGON",
        Some("VECTOR") => "VECTOR",
        Some("BOOLEAN_OPERATION") => "BOOLEAN_OPERATION",
        Some("GROUP") => "GROUP",
        Some("SECTION") => "SECTION",
        Some("COMPONENT") | Some("SYMBOL") => "COMPONENT",
        Some("COMPONENT_SET") => "COMPONENT_SET",
        Some("INSTANCE") => "INSTANCE",
        Some("CONNECTOR") => "CONNECTOR",
        Some("SHAPE_WITH_TEXT") => "SHAPE_WITH_TEXT",
        _ => "RECTANGLE",
    }
}

/// A frame with a variant property is a component set, as Figma saves those.
fn is_component_set(record: &Record) -> bool {
    record
        .get("componentPropDefs")
        .and_then(|defs| defs.items())
        .is_some_and(|mut defs| {
            defs.any(|def| def.get("type").and_then(|ty| ty.text()) == Some("VARIANT"))
        })
}

/// `resolveNodeType`.
pub fn node_type(record: &Record) -> &'static str {
    let node_type = map_node_type(record.text("type"));
    if (node_type == "FRAME" && is_component_set(record))
        || kalka_text(record, "nodeType", &["COMPONENT_SET"]).is_some()
    {
        return "COMPONENT_SET";
    }
    // Figma saves plain groups as frames that resize to fit and have no auto layout.
    if node_type == "FRAME"
        && record.boolean("resizeToFit") == Some(true)
        && matches!(record.text("stackMode"), None | Some("NONE"))
    {
        return "GROUP";
    }
    node_type
}

/// `sharedStyleType`: the kind of shared style a record defines, if any.
pub fn shared_style_type<'a>(record: &Record<'a>) -> Option<&'a str> {
    record
        .text("styleType")
        .filter(|ty| matches!(*ty, "FILL" | "TEXT" | "EFFECT" | "GRID"))
}

pub fn write(json: &mut Json, record: &Record, node_type: &str, place: &Place) {
    match record.text("name") {
        Some(name) => json.key("name").string(name),
        None => json.key("name").string(node_type),
    };
    place.write(json);
    json.key("opacity")
        .number(record.number("opacity").unwrap_or(1.0));
    json.key("visible")
        .bool(record.boolean("visible").unwrap_or(true));
    json.key("locked")
        .bool(record.boolean("locked").unwrap_or(false));
    json.key("internalOnly")
        .bool(record.boolean("internalOnly") == Some(true) || shared_style_type(record).is_some());
    if let Some(operation) = boolean_operation(record) {
        json.key("booleanOperation").string(operation);
    }
    json.key("clipsContent").bool(
        record.boolean("frameMaskDisabled") == Some(false)
            && record.boolean("resizeToFit") != Some(true),
    );
}

/// How a layer blends, is held in its parent and masks what is over it, and its corners.
pub fn write_look(json: &mut Json, record: &Record) {
    json.key("blendMode")
        .string(record.text("blendMode").unwrap_or("PASS_THROUGH"));
    write_corners(json, record);
    json.key("horizontalConstraint")
        .string(constraint(record.text("horizontalConstraint")));
    json.key("verticalConstraint")
        .string(constraint(record.text("verticalConstraint")));
    write_size_limits(json, record);
    json.key("isMask")
        .bool(record.boolean("mask").unwrap_or(false));
    json.key("maskType").string(match record.text("maskType") {
        // A .fig file saves a vector mask as OUTLINE.
        Some("OUTLINE") => "VECTOR",
        Some(other) => other,
        None => "ALPHA",
    });
    json.key("maskIsOutline")
        .bool(record.boolean("maskIsOutline").unwrap_or(false));
    json.key("expanded").bool(true);
    json.key("autoRename")
        .bool(record.boolean("autoRename").unwrap_or(true));
}

/// `mapBooleanOperation`: only boolean operations have one.
fn boolean_operation(record: &Record) -> Option<&'static str> {
    if record.text("type") != Some("BOOLEAN_OPERATION") {
        return None;
    }
    Some(match record.text("booleanOperation") {
        Some("SUBTRACT") => "SUBTRACT",
        Some("INTERSECT") => "INTERSECT",
        Some("EXCLUDE") | Some("XOR") => "EXCLUDE",
        _ => "UNION",
    })
}

/// `mapConstraint`.
fn constraint(value: Option<&str>) -> &'static str {
    match value {
        Some("CENTER") => "CENTER",
        Some("MAX") => "MAX",
        Some("STRETCH") => "STRETCH",
        Some("SCALE") => "SCALE",
        _ => "MIN",
    }
}

/// A layer's place: its box in its parent and how it is turned.
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    rotation: f64,
    flip_x: bool,
}

impl Place {
    fn write(&self, json: &mut Json) {
        json.key("x").number(self.x);
        json.key("y").number(self.y);
        json.key("width").number(self.width);
        json.key("height").number(self.height);
        json.key("rotation").number(self.rotation);
        json.key("flipX").bool(self.flip_x);
        json.key("flipY").bool(false);
    }
}

/// `convertFigmaTransformProps`: Figma's matrix as a place, a rotation around the layer's
/// center and a horizontal flip.
pub fn place(record: &Record) -> Place {
    let width = record.nested_number("size", "x").unwrap_or(100.0);
    let height = record.nested_number("size", "y").unwrap_or(100.0);
    let matrix = record
        .get("transform")
        .and_then(|t| t.object())
        .map(|transform| {
            let field = |name: &'static str| transform.get(name).and_then(|value| value.number());
            [
                field("m00"),
                field("m01"),
                field("m02"),
                field("m10"),
                field("m11"),
                field("m12"),
            ]
        });
    let mut x = matrix.and_then(|m| m[2]).unwrap_or(0.0);
    let mut y = matrix.and_then(|m| m[5]).unwrap_or(0.0);
    let mut rotation = 0.0;
    let mut flip_x = false;
    if let Some([Some(t00), Some(t01), Some(t02), Some(t10), Some(t11), Some(t12)]) = matrix {
        let det = t00 * t11 - t01 * t10;
        if det < 0.0 {
            flip_x = true;
        }
        rotation = t10.atan2(if flip_x { t11 } else { t00 }) * (180.0 / PI);
        // Scene layers reflect and rotate around their center: recover the translation that,
        // composed with that linear part, gives back Figma's matrix.
        let radians = (rotation * PI) / 180.0;
        let cos = radians.cos();
        let sin = radians.sin();
        let center_x = width / 2.0;
        let center_y = height / 2.0;
        let m00 = if flip_x { -cos } else { cos };
        let m01 = if flip_x { sin } else { -sin };
        let m10 = sin;
        let m11 = cos;
        if record.text("type") == Some("LINE") {
            // A line rotates around where it starts.
            x = t02 - if flip_x { width } else { 0.0 };
            y = t12;
        } else {
            x = t02 - center_x + m00 * center_x + m01 * center_y;
            y = t12 - center_y + m10 * center_x + m11 * center_y;
        }
    }
    Place {
        x,
        y,
        width,
        height,
        rotation,
        flip_x,
    }
}

/// `convertCornerProps`.
fn write_corners(json: &mut Json, record: &Record) {
    let radius = record.number("cornerRadius");
    json.key("cornerRadius").number(radius.unwrap_or(0.0));
    for (key, field) in [
        ("topLeftRadius", "rectangleTopLeftCornerRadius"),
        ("topRightRadius", "rectangleTopRightCornerRadius"),
        ("bottomRightRadius", "rectangleBottomRightCornerRadius"),
        ("bottomLeftRadius", "rectangleBottomLeftCornerRadius"),
    ] {
        json.key(key)
            .number(record.number(field).or(radius).unwrap_or(0.0));
    }
    json.key("independentCorners").bool(
        record
            .boolean("rectangleCornerRadiiIndependent")
            .unwrap_or(false),
    );
    json.key("cornerSmoothing")
        .number(record.number("cornerSmoothing").unwrap_or(0.0));
}

/// `minimumSizeDimension` and `maximumSizeDimension`: a positive minimum, a finite maximum.
fn write_size_limits(json: &mut Json, record: &Record) {
    let dimension = |field: &'static str, axis: &'static str| {
        record
            .get(field)?
            .get("value")?
            .get(axis)?
            .number()
            .filter(|value| value.is_finite())
    };
    json.key("minWidth")
        .number_or_null(dimension("minSize", "x").filter(|v| *v > 0.0));
    json.key("maxWidth")
        .number_or_null(dimension("maxSize", "x").filter(|v| *v >= 0.0));
    json.key("minHeight")
        .number_or_null(dimension("minSize", "y").filter(|v| *v > 0.0));
    json.key("maxHeight")
        .number_or_null(dimension("maxSize", "y").filter(|v| *v >= 0.0));
}
