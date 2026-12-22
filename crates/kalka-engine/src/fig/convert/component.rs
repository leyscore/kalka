//! Components, component sets and instances: the main component an instance shows, the
//! properties a component defines and an instance sets, and a component's library metadata,
//! as `nodeChangeToProps` writes them (`extractSymbolId`, `extractComponentProperty*` and
//! `extractComponentMetadata`).
//!
//! Each list is read once from the record and written as it is read. The property definitions
//! are the one list two fields need: an instance's variant values name their properties by the
//! definitions' names, so those are looked up in the same list rather than gathered first.

use super::record::{guid_string, Record};
use crate::json::Json;
use crate::kiwi::{Object, Value};

/// Figma's id for "no layer", which many layers share: it names nothing.
const UNSET_GUID: f64 = 4_294_967_295.0;

pub fn write(json: &mut Json, record: &Record, node_type: &str) {
    write_component_id(json, record);
    let defs = record.get("componentPropDefs");
    json.key("componentPropertyDefinitions").begin_array();
    // An instance shows its component's properties; it defines none of its own.
    if node_type != "INSTANCE" {
        for def in property_defs(defs) {
            write_definition(json, record, &def);
        }
    }
    json.end_array();
    write_references(json, record);
    write_assignments(json, record);
    write_values(json, record, defs);
    write_metadata(json, record);
}

/// `extractSymbolId`: the main component an instance shows, or an empty string.
fn write_component_id(json: &mut Json, record: &Record) {
    let id = record
        .get("symbolData")
        .and_then(|data| data.get("symbolID"))
        .and_then(|guid| guid.object())
        .and_then(|guid| guid_string(&guid));
    json.key("componentId").string(id.as_deref().unwrap_or(""));
}

/// A GUID value as `guidToString` writes it.
fn guid_text(value: Option<Value>) -> Option<String> {
    guid_string(&value?.object()?)
}

/// A property definition kept by `extractComponentPropertyDefs`: one with an id and a name.
struct Definition<'a> {
    object: Object<'a>,
    id: String,
    name: &'a str,
}

/// The record's property definitions that have an id and a non-empty name, in order.
fn property_defs<'a>(defs: Option<Value<'a>>) -> impl Iterator<Item = Definition<'a>> {
    defs.and_then(|defs| defs.objects())
        .into_iter()
        .flatten()
        .map_while(Result::ok)
        .filter_map(|object| {
            let id = guid_text(object.get("id"))?;
            let name = object.get("name")?.text().filter(|name| !name.is_empty())?;
            Some(Definition { object, id, name })
        })
}

/// `COMPONENT_PROP_TYPE_MAP`: Figma's property types as Kalka's; any other is a variant.
fn property_type(name: Option<&str>) -> &'static str {
    match name {
        Some("TEXT") => "TEXT",
        Some("BOOL") | Some("BOOLEAN") => "BOOLEAN",
        Some("INSTANCE_SWAP") => "INSTANCE_SWAP",
        Some("SLOT") => "SLOT",
        _ => "VARIANT",
    }
}

/// One entry of `extractComponentPropertyDefs`.
fn write_definition(json: &mut Json, record: &Record, def: &Definition) {
    let object = &def.object;
    let ty = property_type(object.get("type").and_then(|ty| ty.text()));
    json.begin_object();
    json.key("id").string(&def.id);
    json.key("name").string(def.name);
    json.key("type").string(ty);
    json.key("defaultValue").string(&prop_value_text(
        object.get("initialValue").and_then(|v| v.object()),
    ));
    let preferred = object.get("preferredValues").and_then(|v| v.object());
    if ty == "VARIANT" {
        // A set saved without its values keeps their order apart, which Figma reads them in.
        let options = preferred
            .as_ref()
            .and_then(|preferred| preferred.get("stringValues"))
            .or_else(|| value_order(record, def.name));
        if let Some(options) = options {
            write_strings(json.key("variantOptions"), options);
        }
    }
    if ty == "INSTANCE_SWAP" || ty == "SLOT" {
        if let Some(values) = preferred.and_then(|p| p.get("instanceSwapValues")) {
            json.key("preferredValues").begin_array();
            for value in values.objects().into_iter().flatten().map_while(Result::ok) {
                if let Some(key) = value.get("key").and_then(|key| key.text()) {
                    json.string(key);
                }
            }
            json.end_array();
        }
    }
    if let Some(description) = object
        .get("description")
        .and_then(|d| d.text())
        .filter(|d| !d.is_empty())
    {
        json.key("description").string(description);
    }
    if ty == "SLOT" {
        if let Some(config) = object.get("slotPropConfig").and_then(|c| c.object()) {
            write_slot_settings(json, &config);
        }
    }
    json.end_object();
}

/// The saved order of a variant property's values: the first order entry for `property`.
fn value_order<'a>(record: &Record<'a>, property: &str) -> Option<Value<'a>> {
    record
        .get("stateGroupPropertyValueOrders")?
        .objects()?
        .map_while(Result::ok)
        .find(|order| order.get("property").and_then(|p| p.text()) == Some(property))?
        .get("values")
}

/// A `string[]` as a JSON array.
fn write_strings(json: &mut Json, values: Value) {
    json.begin_array();
    for value in values.items().into_iter().flatten() {
        if let Some(text) = value.text() {
            json.string(text);
        }
    }
    json.end_array();
}

/// `slotSettings`.
fn write_slot_settings(json: &mut Json, config: &Object) {
    let flag = |name: &'static str| config.get(name).and_then(|v| v.boolean()).unwrap_or(false);
    json.key("slotSettings").begin_object();
    json.key("allowPreferredValuesOnly")
        .bool(flag("allowPreferredValuesOnly"));
    json.key("displayEmptyByDefault")
        .bool(flag("displayByDefault"));
    json.key("stretchChildOnInsert")
        .bool(flag("stretchChildOnInsert"));
    for (key, field) in [
        ("minChildren", "minChildren"),
        ("maxChildren", "maxChildren"),
    ] {
        if let Some(count) = config.get(field).and_then(|v| v.number()) {
            json.key(key).number(count);
        }
    }
    json.end_object();
}

/// `componentPropValueToString`: a boolean, a text's characters or a GUID, else empty.
fn prop_value_text(value: Option<Object>) -> String {
    let Some(value) = value else {
        return String::new();
    };
    if let Some(flag) = value.get("boolValue").and_then(|v| v.boolean()) {
        return flag.to_string();
    }
    if let Some(text) = value.get("textValue") {
        return text
            .get("characters")
            .and_then(|c| c.text())
            .unwrap_or("")
            .to_string();
    }
    guid_text(value.get("guidValue")).unwrap_or_default()
}

/// `extractComponentPropertyRefs`: which of a layer's fields follow which property.
fn write_references(json: &mut Json, record: &Record) {
    json.key("componentPropertyReferences").begin_array();
    let refs = record
        .get("componentPropRefs")
        .and_then(|refs| refs.objects());
    for reference in refs.into_iter().flatten().map_while(Result::ok) {
        let field = match reference
            .get("componentPropNodeField")
            .and_then(|f| f.text())
        {
            Some("VISIBLE") => "VISIBLE",
            Some("TEXT_DATA") => "TEXT",
            Some("OVERRIDDEN_SYMBOL_ID") => "INSTANCE_SWAP",
            Some("SLOT_CONTENT_ID") => "SLOT_CONTENT",
            _ => continue,
        };
        if reference.get("isDeleted").and_then(|d| d.boolean()) == Some(true) {
            continue;
        }
        let Some(id) = guid_text(reference.get("defID")) else {
            continue;
        };
        json.begin_object();
        json.key("propertyId").string(&id);
        json.key("field").string(field);
        json.end_object();
    }
    json.end_array();
}

/// `extractComponentPropertyAssignments`: the values an instance sets, by property id. A
/// repeated id is written again and its last value wins, as with `Object.fromEntries`.
fn write_assignments(json: &mut Json, record: &Record) {
    json.key("componentPropertyAssignments").begin_object();
    let assignments = record
        .get("componentPropAssignments")
        .and_then(|list| list.objects());
    for assignment in assignments.into_iter().flatten().map_while(Result::ok) {
        let Some(id) = guid_text(assignment.get("defID")) else {
            continue;
        };
        json.key(&id).string(&assignment_text(&assignment));
    }
    json.end_object();
}

/// `componentPropertyAssignmentValue`: the set value, or the value of the variable it is bound to.
fn assignment_text(assignment: &Object) -> String {
    if let Some(value) = assignment.get("value").and_then(|v| v.object()) {
        if ["boolValue", "textValue", "guidValue"]
            .iter()
            .any(|field| value.get(field).is_some())
        {
            return prop_value_text(Some(value));
        }
    }
    let Some(value) = assignment
        .get("varValue")
        .and_then(|data| data.get("value"))
        .and_then(|v| v.object())
    else {
        return String::new();
    };
    if let Some(guid) = guid_text(value.get("symbolIdValue").and_then(|id| id.get("guid"))) {
        return guid;
    }
    if let Some(flag) = value.get("boolValue").and_then(|v| v.boolean()) {
        return flag.to_string();
    }
    if let Some(text) = value.get("textValue") {
        return text.text().unwrap_or("").to_string();
    }
    value
        .get("textDataValue")
        .and_then(|data| data.get("characters"))
        .and_then(|c| c.text())
        .unwrap_or("")
        .to_string()
}

/// The record's variant specs with a property id, as `extractVariantPropSpecs` keeps them.
fn variant_specs<'a>(record: &Record<'a>) -> impl Iterator<Item = (String, &'a str)> {
    record
        .get("variantPropSpecs")
        .and_then(|specs| specs.objects())
        .into_iter()
        .flatten()
        .map_while(Result::ok)
        .filter_map(|spec| {
            let id = guid_text(spec.get("propDefId"))?;
            let value = spec.get("value").and_then(|v| v.text()).unwrap_or("");
            Some((id, value))
        })
}

/// `extractComponentPropertyValues`: a variant's value for each property, named by the
/// property's definition where the record has one, else read from a `Size=Large, …` name.
fn write_values(json: &mut Json, record: &Record, defs: Option<Value>) {
    json.key("componentPropertyValues").begin_object();
    let mut specs = variant_specs(record).peekable();
    if specs.peek().is_some() && property_defs(defs).next().is_some() {
        for (id, value) in specs {
            // A repeated definition id names its property as the last one does.
            let name = property_defs(defs)
                .filter(|def| def.id == id)
                .last()
                .map(|def| def.name);
            write_value(json, name.unwrap_or(&id), value);
        }
    } else if let Some(name) = record.text("name") {
        // `parseVariantName`.
        for part in name.split(',') {
            if let Some((key, value)) = js_trim(part).split_once('=') {
                write_value(json, js_trim(key), js_trim(value));
            }
        }
    }
    json.end_object();
}

/// One entry of an object JavaScript fills by assignment, where a `__proto__` key sets nothing.
fn write_value(json: &mut Json, key: &str, value: &str) {
    if key != "__proto__" {
        json.key(key).string(value);
    }
}

/// `String.prototype.trim`: JavaScript's white space and line ends, the byte order mark
/// included and U+0085 left alone.
fn js_trim(text: &str) -> &str {
    text.trim_matches(|c: char| c != '\u{85}' && (c.is_whitespace() || c == '\u{feff}'))
}

/// `extractComponentMetadata`: a component's library keys, versions, description and links.
fn write_metadata(json: &mut Json, record: &Record) {
    for (key, field) in [
        ("componentKey", "componentKey"),
        ("sourceLibraryKey", "sourceLibraryKey"),
    ] {
        write_text_or_null(json, key, record.get(field));
    }
    write_guid_or_null(json, "publishId", record.get("publishID"));
    write_guid_or_null(json, "overrideKey", record.get("overrideKey"));
    write_text_or_null(
        json,
        "sharedSymbolVersion",
        record.get("sharedSymbolVersion"),
    );
    write_text_or_null(json, "publishedVersion", record.get("publishedVersion"));
    for (key, field) in [
        ("isPublishable", "isPublishable"),
        ("isSymbolPublishable", "isSymbolPublishable"),
        ("isExposedInstance", "propsAreBubbled"),
    ] {
        json.key(key).bool(record.boolean(field).unwrap_or(false));
    }
    // A style keeps its description as `description` only; a component keeps it in both.
    let description = record
        .get("symbolDescription")
        .or_else(|| record.get("description"));
    json.key("symbolDescription")
        .string(description.and_then(|d| d.text()).unwrap_or(""));
    json.key("symbolLinks").begin_array();
    let links = record.get("symbolLinks").and_then(|links| links.objects());
    for link in links.into_iter().flatten().map_while(Result::ok) {
        let Some(uri) = link.get("uri").and_then(|uri| uri.text()) else {
            continue;
        };
        json.begin_object();
        json.key("uri").string(uri);
        for field in ["displayName", "displayText"] {
            if let Some(text) = link.get(field).and_then(|t| t.text()) {
                json.key(field).string(text);
            }
        }
        json.end_object();
    }
    json.end_array();
    json.key("variantPropSpecs").begin_array();
    for (id, value) in variant_specs(record) {
        json.begin_object();
        json.key("propDefId").string(&id);
        json.key("value").string(value);
        json.end_object();
    }
    json.end_array();
}

fn write_text_or_null(json: &mut Json, key: &str, value: Option<Value>) {
    match value.and_then(|v| v.text()) {
        Some(text) => json.key(key).string(text),
        None => json.key(key).null(),
    };
}

/// `guidToStringOrNull`: null for a missing GUID and for the unset one.
fn write_guid_or_null(json: &mut Json, key: &str, value: Option<Value>) {
    let guid = value.and_then(|v| v.object()).and_then(|guid| {
        let session = guid.get("sessionID")?.number()?;
        let local = guid.get("localID")?.number()?;
        if session == UNSET_GUID && local == UNSET_GUID {
            return None;
        }
        guid_string(&guid)
    });
    match guid {
        Some(guid) => json.key(key).string(&guid),
        None => json.key(key).null(),
    };
}

#[cfg(test)]
mod tests {
    use super::js_trim;

    #[test]
    fn trims_as_javascript_does() {
        assert_eq!(js_trim("\u{feff} Size \u{a0}"), "Size");
        assert_eq!(js_trim("\u{85}Size"), "\u{85}Size");
    }
}
