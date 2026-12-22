//! A layer's variables: what its fields are bound to (`extractBoundVariables`), the scale of
//! each numeric binding (`sourceVariableBindingScales`), the mode it picks in each collection
//! (`extractVariableModes`), and the `VariableData` its interactions compute with
//! (`importVariableData`).
//!
//! Bindings are read where the record keeps them, without copying the maps first: a record's
//! consumption maps hold at most a few dozen entries, of which only the last per field counts.

use super::plugin_data::kalka_value;
use super::record::{guid_string, Record};
use crate::json::Json;
use crate::json_parse::{self, JsonValue};
use crate::kiwi::{Object, Value};

/// `VARIABLE_BINDING_FIELDS_INVERSE`: Figma's `VariableField` as the layer field it binds.
fn binding_field(variable_field: &str) -> Option<&'static str> {
    Some(match variable_field {
        "CORNER_RADIUS" => "cornerRadius",
        "RECTANGLE_TOP_LEFT_CORNER_RADIUS" => "topLeftRadius",
        "RECTANGLE_TOP_RIGHT_CORNER_RADIUS" => "topRightRadius",
        "RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS" => "bottomLeftRadius",
        "RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS" => "bottomRightRadius",
        "STROKE_WEIGHT" => "strokeWeight",
        "BORDER_TOP_WEIGHT" => "borderTopWeight",
        "BORDER_BOTTOM_WEIGHT" => "borderBottomWeight",
        "BORDER_LEFT_WEIGHT" => "borderLeftWeight",
        "BORDER_RIGHT_WEIGHT" => "borderRightWeight",
        "STACK_SPACING" => "itemSpacing",
        "STACK_PADDING_LEFT" => "paddingLeft",
        "STACK_PADDING_TOP" => "paddingTop",
        "STACK_PADDING_RIGHT" => "paddingRight",
        "STACK_PADDING_BOTTOM" => "paddingBottom",
        "STACK_COUNTER_SPACING" => "counterAxisSpacing",
        "GRID_ROW_GAP" => "gridRowGap",
        "GRID_COLUMN_GAP" => "gridColumnGap",
        "TEXT_DATA" => "text",
        "VISIBLE" => "visible",
        "OPACITY" => "opacity",
        "WIDTH" => "width",
        "HEIGHT" => "height",
        "MIN_WIDTH" => "minWidth",
        "MAX_WIDTH" => "maxWidth",
        "MIN_HEIGHT" => "minHeight",
        "MAX_HEIGHT" => "maxHeight",
        "X_POSITION" => "x",
        "Y_POSITION" => "y",
        "ROTATION" => "rotation",
        "FONT_SIZE" => "fontSize",
        "LETTER_SPACING" => "letterSpacing",
        "LINE_HEIGHT" => "lineHeight",
        "FONT_FAMILY" => "fontFamily",
        _ => return None,
    })
}

/// `isNumericVariableBindingField`: every bound field but text, font family and visibility.
fn is_numeric_field(field: &str) -> bool {
    !matches!(field, "text" | "fontFamily" | "visible")
}

/// A bound opacity is authored as a percentage and stored as a unit fraction.
const OPACITY_UNIT_PER_PERCENT: f64 = 0.01;

/// Figma's expressions nest at most this deep before the conversion gives up.
const MAX_DEPTH: usize = 64;

/// Where an effect keeps each bound part, as `EFFECT_VARIABLE_KEYS`, in
/// `EFFECT_BINDING_PROPERTIES` order.
const EFFECT_VARIABLE_KEYS: [(&str, &str); 5] = [
    ("color", "colorVar"),
    ("radius", "radiusVar"),
    ("spread", "spreadVar"),
    ("offsetX", "xVar"),
    ("offsetY", "yVar"),
];

/// A field of a struct or message, read as an object.
fn child<'a>(object: &Object<'a>, name: &'static str) -> Option<Object<'a>> {
    object.get(name)?.object()
}

/// A JavaScript object built key by key: a key set again keeps its place and takes the new
/// value, as assigning to an object does.
#[derive(Default)]
struct Entries<T> {
    entries: Vec<(String, T)>,
}

impl<T> Entries<T> {
    fn set(&mut self, key: &str, value: T) {
        match self.entries.iter_mut().find(|(name, _)| name == key) {
            Some(entry) => entry.1 = value,
            None => self.entries.push((key.to_string(), value)),
        }
    }

    fn remove(&mut self, key: &str) {
        self.entries.retain(|(name, _)| name != key);
    }
}

/// `linearVariableExpression`'s answer: a constant multiplier and the alias it scales.
struct Linear<'a> {
    multiplier: f64,
    reference: Option<Object<'a>>,
}

/// `linearVariableExpression`: a binding decoded only when it is exactly a constant times one
/// alias, or an alias Figma turns into text or tests for visibility. Anything else fails the
/// whole conversion, as it does in JavaScript, with the same message.
fn linear<'a>(data: Option<&Object<'a>>, depth: usize) -> Result<Option<Linear<'a>>, String> {
    if depth > MAX_DEPTH {
        return Err("Variable expression exceeds maximum depth".into());
    }
    let value = data.and_then(|data| child(data, "value"));
    let expression = value
        .as_ref()
        .and_then(|value| child(value, "expressionValue"));
    let data_type = data.and_then(|data| data.get("dataType")?.text());
    if data_type == Some("EXPRESSION") && expression.is_none() {
        return Err("Missing variable expression value".into());
    }
    let Some(value) = value else {
        return Ok(None);
    };
    if let Some(alias) = child(&value, "alias") {
        return Ok(Some(Linear {
            multiplier: 1.0,
            reference: Some(alias),
        }));
    }
    if let Some(float) = value
        .get("floatValue")
        .and_then(|float| float.number())
        .filter(|float| float.is_finite())
    {
        return Ok(Some(Linear {
            multiplier: float,
            reference: None,
        }));
    }
    let Some(expression) = expression else {
        return Ok(None);
    };
    let function = expression
        .get("expressionFunction")
        .and_then(|function| function.text());
    let arguments: Vec<Object> = expression
        .get("expressionArguments")
        .and_then(|arguments| arguments.objects())
        .into_iter()
        .flatten()
        .collect::<Result<_, _>>()
        .map_err(|_| "Malformed variable expression".to_string())?;
    if let Some(operation @ ("STRINGIFY" | "IS_TRUTHY")) = function {
        let reference = match arguments.as_slice() {
            [only] => child(only, "value").and_then(|value| child(&value, "alias")),
            _ => None,
        };
        return match reference {
            Some(reference) => Ok(Some(Linear {
                multiplier: 1.0,
                reference: Some(reference),
            })),
            None => Err(format!(
                "Variable expression {operation} must wrap one alias"
            )),
        };
    }
    if function != Some("MULTIPLY") || arguments.is_empty() {
        return Err(format!(
            "Unsupported variable expression {}",
            function.unwrap_or("undefined")
        ));
    }
    let mut result = Linear {
        multiplier: 1.0,
        reference: None,
    };
    for argument in &arguments {
        let term = linear(Some(argument), depth + 1)?;
        let Some(term) =
            term.filter(|term| !(result.reference.is_some() && term.reference.is_some()))
        else {
            return Err("Variable expression is not a constant multiplied by one alias".into());
        };
        result.multiplier *= term.multiplier;
        if term.reference.is_some() {
            result.reference = term.reference;
        }
    }
    if !result.multiplier.is_finite() {
        return Err("Variable expression has a non-finite multiplier".into());
    }
    Ok(Some(result))
}

/// One entry of a record's consumption maps, as `resolveVariableConsumptionEntry` reads it.
struct Consumption {
    field: &'static str,
    /// The variable's GUID and the binding's multiplier, when the entry binds one.
    binding: Option<(String, f64)>,
    /// Whether the entry's data is an alias or an expression (`referencesVariable`).
    references: bool,
}

/// `variableConsumptionEntries` then `resolveVariableConsumptionEntry`: the last entry for each
/// field Kalka binds, the parameter map after the legacy one, in the order the fields first
/// appear. Entries without a field, or with one Kalka does not bind, change nothing.
fn consumptions(record: &Record) -> Result<Vec<Consumption>, String> {
    let mut latest: Vec<(&str, Object)> = Vec::new();
    for map in ["variableConsumptionMap", "parameterConsumptionMap"] {
        let entries = record
            .get(map)
            .and_then(|map| map.get("entries"))
            .and_then(|entries| entries.objects());
        for entry in entries.into_iter().flatten() {
            let entry = entry.map_err(|_| "Malformed variable consumption map".to_string())?;
            let Some(variable_field) = entry.get("variableField").and_then(|field| field.text())
            else {
                continue;
            };
            match latest.iter_mut().find(|(name, _)| *name == variable_field) {
                Some(slot) => slot.1 = entry,
                None => latest.push((variable_field, entry)),
            }
        }
    }
    let mut resolved = Vec::new();
    for (variable_field, entry) in latest {
        let Some(field) = binding_field(variable_field) else {
            continue;
        };
        let data = child(&entry, "variableData");
        let expression = linear(data.as_ref(), 0)?;
        let has_expression = data
            .as_ref()
            .and_then(|data| child(data, "value"))
            .is_some_and(|value| value.get("expressionValue").is_some());
        let reference = expression
            .as_ref()
            .and_then(|expression| expression.reference.as_ref());
        if has_expression && reference.is_none() {
            return Err("Variable expression must contain one alias".into());
        }
        let binding = reference
            .and_then(|reference| child(reference, "guid"))
            .and_then(|guid| guid_string(&guid))
            .zip(expression.map(|expression| expression.multiplier));
        let references = matches!(
            data.as_ref().and_then(|data| data.get("dataType")?.text()),
            Some("ALIAS" | "EXPRESSION")
        );
        resolved.push(Consumption {
            field,
            binding,
            references,
        });
    }
    Ok(resolved)
}

/// The bindings saved as Kalka plugin data: a JSON object's string entries.
fn plugin_bindings(record: &Record) -> Entries<String> {
    let mut bindings = Entries::default();
    let Some(JsonValue::Object(entries)) =
        kalka_value(record, "boundVariables").and_then(json_parse::parse)
    else {
        return bindings;
    };
    // JSON.parse keeps a repeated key's last value, which may not be a string.
    let mut parsed: Entries<Option<String>> = Entries::default();
    for (key, value) in entries {
        let text = match value {
            JsonValue::String(text) => Some(text),
            _ => None,
        };
        parsed.set(&key, text);
    }
    for (key, value) in parsed.entries {
        if let Some(value) = value {
            bindings.entries.push((key, value));
        }
    }
    bindings
}

/// The variable a paint or effect part is bound to: `data.value.alias.guid`.
fn alias_guid(data: Option<Value>) -> Option<String> {
    let data = data?.object()?;
    let alias = child(&child(&data, "value")?, "alias")?;
    guid_string(&child(&alias, "guid")?)
}

/// The colors of a paint list bound to variables, as `fills/0/color`.
fn paint_bindings(
    bindings: &mut Entries<String>,
    record: &Record,
    field: &'static str,
    prefix: &str,
) {
    let paints = record.get(field).and_then(|paints| paints.items());
    for (index, paint) in paints.into_iter().flatten().enumerate() {
        if let Some(guid) = alias_guid(paint.get("colorVar")) {
            bindings.set(&format!("{prefix}/{index}/color"), guid);
        }
    }
}

/// Writes `boundVariables`, `variableAssignmentScales`, `variableBindingScales` and
/// `variableModes`.
pub fn write(json: &mut Json, record: &Record) -> Result<(), String> {
    let consumptions = consumptions(record)?;

    let mut bindings = plugin_bindings(record);
    for consumption in &consumptions {
        match &consumption.binding {
            Some((guid, _)) => bindings.set(consumption.field, guid.clone()),
            None if !consumption.references => bindings.remove(consumption.field),
            None => {}
        }
    }
    paint_bindings(&mut bindings, record, "fillPaints", "fills");
    paint_bindings(&mut bindings, record, "strokePaints", "strokes");
    let effects = record.get("effects").and_then(|effects| effects.items());
    for (index, effect) in effects.into_iter().flatten().enumerate() {
        for (property, key) in EFFECT_VARIABLE_KEYS {
            if let Some(guid) = alias_guid(effect.get(key)) {
                bindings.set(&format!("effects/{index}/{property}"), guid);
            }
        }
    }
    json.key("boundVariables").begin_object();
    for (field, guid) in &bindings.entries {
        json.key(field).string(guid);
    }
    json.end_object();

    // Unscaled documents need no conversion between a variable's value and the field.
    json.key("variableAssignmentScales")
        .begin_object()
        .end_object();

    json.key("variableBindingScales").begin_object();
    let mut scales: Entries<f64> = Entries::default();
    for consumption in &consumptions {
        if let Some((_, multiplier)) = consumption.binding {
            if is_numeric_field(consumption.field) {
                let unit = if consumption.field == "opacity" {
                    OPACITY_UNIT_PER_PERCENT
                } else {
                    1.0
                };
                scales.set(consumption.field, multiplier * unit);
            }
        }
    }
    for (field, scale) in &scales.entries {
        json.key(field).number(*scale);
    }
    json.end_object();

    write_modes(json, record);
    Ok(())
}

/// `extractVariableModes`: the mode the layer picks in each collection, the last entry winning.
fn write_modes(json: &mut Json, record: &Record) {
    let mut modes: Entries<String> = Entries::default();
    let entries = record
        .get("variableModeBySetMap")
        .and_then(|map| map.get("entries"))
        .and_then(|entries| entries.items());
    for entry in entries.into_iter().flatten() {
        let Some(entry) = entry.object() else {
            continue;
        };
        let collection = child(&entry, "variableSetID")
            .and_then(|set| child(&set, "guid"))
            .and_then(|guid| guid_string(&guid));
        let mode = child(&entry, "variableModeID").and_then(|guid| guid_string(&guid));
        if let (Some(collection), Some(mode)) = (collection, mode) {
            modes.set(&collection, mode);
        }
    }
    json.key("variableModes").begin_object();
    for (collection, mode) in &modes.entries {
        json.key(collection).string(mode);
    }
    json.end_object();
}

/// A value or condition of an interaction (`PrototypeExpression`).
pub enum Expression<'a> {
    Bool(bool),
    Number(f64),
    Text(&'a str),
    Color([f64; 4]),
    Variable {
        id: String,
        mode: Option<&'a str>,
    },
    Operation {
        operator: &'a str,
        operands: Vec<Expression<'a>>,
    },
}

impl Expression<'_> {
    pub fn write(&self, json: &mut Json) {
        json.begin_object();
        match self {
            Expression::Bool(value) => {
                json.key("type").string("VALUE").key("value").bool(*value);
            }
            Expression::Number(value) => {
                json.key("type").string("VALUE").key("value").number(*value);
            }
            Expression::Text(value) => {
                json.key("type").string("VALUE").key("value").string(value);
            }
            Expression::Color([r, g, b, a]) => {
                json.key("type").string("VALUE").key("value").begin_object();
                json.key("r").number(*r).key("g").number(*g);
                json.key("b").number(*b).key("a").number(*a);
                json.end_object();
            }
            Expression::Variable { id, mode } => {
                json.key("type")
                    .string("VARIABLE")
                    .key("variableId")
                    .string(id);
                if let Some(mode) = mode {
                    json.key("modeId").string(mode);
                }
            }
            Expression::Operation { operator, operands } => {
                json.key("type").string("EXPRESSION");
                json.key("operator").string(operator);
                json.key("operands").begin_array();
                for operand in operands {
                    operand.write(json);
                }
                json.end_array();
            }
        }
        json.end_object();
    }
}

/// `PROTOTYPE_OPERATORS`.
fn is_operator(name: &str) -> bool {
    matches!(
        name,
        "ADDITION"
            | "SUBTRACTION"
            | "MULTIPLY"
            | "DIVIDE"
            | "EQUALS"
            | "NOT_EQUAL"
            | "LESS_THAN"
            | "LESS_THAN_OR_EQUAL"
            | "GREATER_THAN"
            | "GREATER_THAN_OR_EQUAL"
            | "AND"
            | "OR"
            | "NOT"
            | "NEGATE"
            | "STRINGIFY"
            | "IS_TRUTHY"
    )
}

/// A GUID that names something: Figma's all-ones GUID names nothing.
pub fn named_guid(value: Option<Value>) -> Option<String> {
    let guid = value?.object()?;
    let session = guid.get("sessionID")?.number()?;
    let local = guid.get("localID")?.number()?;
    if session == 4_294_967_295.0 && local == 4_294_967_295.0 {
        return None;
    }
    guid_string(&guid)
}

/// A `VariableID` or `VariableSetID` by its GUID; a library one, named by its key, is `None`.
pub fn reference(value: Option<Value>) -> Option<String> {
    named_guid(value?.get("guid"))
}

/// `Math.round`: halves go up, toward positive infinity, and a negative result near zero
/// stays negative zero.
pub fn js_round(value: f64) -> f64 {
    let floor = value.floor();
    let rounded = if value - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    };
    if rounded == 0.0 && value < 0.0 {
        -0.0
    } else {
        rounded
    }
}

/// `importVariableData`: a `VariableData` as an expression; `None` for one Kalka does not
/// evaluate.
pub fn import_data<'a>(data: Option<Value<'a>>, depth: usize) -> Option<Expression<'a>> {
    let data = data?.object()?;
    if depth > MAX_DEPTH {
        return None;
    }
    let value = child(&data, "value");
    let field = |name: &'static str| value.as_ref().and_then(|value| value.get(name));
    let data_type = data
        .get("dataType")
        .and_then(|ty| ty.text())
        .or_else(|| data.get("resolvedDataType")?.text());
    match data_type? {
        "BOOLEAN" => field("boolValue")?.boolean().map(Expression::Bool),
        "FLOAT" => field("floatValue")?
            .number()
            .map(|float| Expression::Number(js_round(float * 1e6) / 1e6)),
        "STRING" => {
            let text = field("textValue")?;
            text.is_string()
                .then(|| Expression::Text(text.text().unwrap_or_default()))
        }
        "COLOR" => {
            let color = field("colorValue")?.object()?;
            let channel = |name: &'static str, fallback: f64| {
                color
                    .get(name)
                    .and_then(|channel| channel.number())
                    .unwrap_or(fallback)
            };
            Some(Expression::Color([
                channel("r", 0.0),
                channel("g", 0.0),
                channel("b", 0.0),
                channel("a", 1.0),
            ]))
        }
        "ALIAS" => reference(field("alias")).map(|id| Expression::Variable { id, mode: None }),
        "EXPRESSION" => import_expression(field("expressionValue"), depth),
        _ => None,
    }
}

/// `importExpression`: an operator over operands, or a variable read in one mode.
fn import_expression<'a>(value: Option<Value<'a>>, depth: usize) -> Option<Expression<'a>> {
    let expression = value.and_then(|value| value.object());
    let function = expression
        .as_ref()
        .and_then(|expression| expression.get("expressionFunction")?.text());
    let arguments = expression
        .as_ref()
        .and_then(|expression| expression.get("expressionArguments")?.items());
    if function == Some("VAR_MODE_LOOKUP") {
        return import_mode_lookup(arguments.into_iter().flatten().collect());
    }
    let operator = function.filter(|function| is_operator(function))?;
    let operands = arguments
        .into_iter()
        .flatten()
        .map(|argument| import_data(Some(argument), depth + 1))
        .collect::<Option<Vec<_>>>()?;
    Some(Expression::Operation { operator, operands })
}

/// Figma's `VAR_MODE_LOOKUP` over a variable and the id of one of its collection's modes as
/// text: the variable read in that mode.
fn import_mode_lookup(arguments: Vec<Value>) -> Option<Expression> {
    let [variable, mode] = arguments.as_slice() else {
        return None;
    };
    let (variable, mode) = (variable.object()?, mode.object()?);
    let id = reference(child(&variable, "value")?.get("alias"))?;
    let mode = child(&mode, "value")?
        .get("textValue")?
        .text()
        .filter(|mode| !mode.is_empty())?;
    Some(Expression::Variable {
        id,
        mode: Some(mode),
    })
}

#[cfg(test)]
mod tests {
    use super::js_round;

    #[test]
    fn rounds_as_math_round() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(-0.4).to_bits(), (-0.0f64).to_bits());
        assert_eq!(js_round(1234.4999), 1234.0);
        assert!(js_round(f64::NAN).is_nan());
        assert_eq!(js_round(f64::INFINITY), f64::INFINITY);
    }
}
