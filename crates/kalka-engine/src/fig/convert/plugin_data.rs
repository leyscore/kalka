//! Plugin data on a record: every plugin's entries as the layer keeps them, and the values
//! Kalka keeps there for what Figma's format has no field for (`plugin-data.ts`).

use super::record::{KalkaEntries, Record};
use crate::json::Json;
use crate::json_parse::{self, JsonValue};
use crate::kiwi::Value;

/// The plugin id Kalka keeps its state under.
const KALKA_PLUGIN_ID: &str = "kalka";

/// `HTML_TAGS`: the tags a layer can be written as.
const HTML_TAGS: [&str; 40] = [
    "div",
    "span",
    "section",
    "header",
    "footer",
    "main",
    "nav",
    "article",
    "aside",
    "figure",
    "figcaption",
    "form",
    "fieldset",
    "address",
    "hgroup",
    "ul",
    "ol",
    "li",
    "dl",
    "dt",
    "dd",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "p",
    "blockquote",
    "pre",
    "a",
    "button",
    "label",
    "legend",
    "strong",
    "em",
    "small",
    "code",
    "mark",
    "time",
];

/// `SHADER_PRESETS`.
const SHADER_PRESETS: [&str; 13] = [
    "mesh-gradient",
    "grain-gradient",
    "warp",
    "swirl",
    "simplex-noise",
    "metaballs",
    "god-rays",
    "smoke-ring",
    "pulsing-border",
    "neuro-noise",
    "waves",
    "spiral",
    "dithering",
];

/// `canonicalPluginId`: ids written before the app was renamed Kalka read as today's.
fn canonical_plugin_id(id: &str) -> &str {
    match id {
        "open-pencil" => KALKA_PLUGIN_ID,
        "open-pencil-dom-css" => "kalka-dom-css",
        other => other,
    }
}

fn text_of<'a>(entry: &crate::kiwi::Object<'a>, name: &'static str) -> Option<&'a str> {
    entry.get(name).and_then(|value| value.text())
}

/// The value of the first Kalka plugin-data entry with `key`, as `readNodeChangePluginData`
/// finds it before decoding.
pub fn kalka_value<'a>(record: &Record<'a>, key: &str) -> Option<&'a str> {
    let entries = record.kalka_entries(kalka_entries);
    // The first matching entry answers, even without a value.
    entries.iter().find(|(name, _)| *name == key)?.1
}

/// The key and value of each of Kalka's entries.
fn kalka_entries<'a>(record: &Record<'a>) -> KalkaEntries<'a> {
    let entries = record.get("pluginData").and_then(|data| data.objects());
    let entries = entries.into_iter().flatten().flatten();
    entries
        .filter(|entry| {
            text_of(entry, "pluginID").is_some_and(|id| canonical_plugin_id(id) == KALKA_PLUGIN_ID)
        })
        .filter_map(|entry| Some((text_of(&entry, "key")?, text_of(&entry, "value"))))
        .collect()
}

/// A plugin-data value kept only when it is one of `values`, as `textPluginDataField` reads it.
pub fn kalka_text<'a>(record: &Record<'a>, key: &str, values: &[&str]) -> Option<&'a str> {
    kalka_value(record, key).filter(|value| values.contains(value))
}

/// A plugin-data value parsed as JSON and read by `decode`, as `jsonPluginDataField` reads it:
/// invalid JSON and a wrong shape both read as missing.
pub fn kalka_json<T>(
    record: &Record,
    key: &str,
    decode: impl FnOnce(&JsonValue) -> Option<T>,
) -> Option<T> {
    decode(&json_parse::parse(kalka_value(record, key)?)?)
}

/// A field of an entry as JavaScript's template literal writes it, for telling entries apart.
fn template_text(value: Option<Value>) -> String {
    match value {
        None => "undefined".to_string(),
        Some(value) => match value.text() {
            Some(text) => text.to_string(),
            None => match value.boolean() {
                Some(flag) => flag.to_string(),
                None => "undefined".to_string(),
            },
        },
    }
}

/// An array field's entries with exact repeats left out, the first of each kept, as
/// `deduplicateNodeChangePluginData` keeps them.
fn distinct_entries<'a>(
    record: &Record<'a>,
    field: &'static str,
    keys: &[&'static str],
) -> Vec<Value<'a>> {
    let Some(items) = record.get(field).and_then(|value| value.items()) else {
        return Vec::new();
    };
    let mut seen: Vec<String> = Vec::new();
    items
        .filter(|item| {
            let Some(object) = item.object() else {
                return true;
            };
            let identity = keys
                .iter()
                .map(|key| template_text(object.get(key)))
                .collect::<Vec<_>>()
                .join("\0");
            if seen.contains(&identity) {
                return false;
            }
            seen.push(identity);
            true
        })
        .collect()
}

/// Writes a string field of an entry under `name`, left out when unset.
fn write_text(json: &mut Json, name: &str, value: Option<&str>) {
    if let Some(value) = value {
        json.key(name).string(value);
    }
}

pub fn write(json: &mut Json, record: &Record) {
    write_entries(json, record);
    write_relaunch_data(json, record);
    write_html_element(json, record);
    json.key("style");
    match kalka_json(record, "style", string_record) {
        Some(style) => write_string_record(json, &style),
        None => {
            json.begin_object().end_object();
        }
    }
    json.key("shader");
    match kalka_json(record, "shader", shader) {
        Some(shader) => json.json(&shader),
        None => json.null(),
    };
    json.key("librarySource");
    match kalka_json(record, "librarySource", library_source) {
        Some(source) => json.json(&source),
        None => json.null(),
    };
}

/// `extractPluginData`.
fn write_entries(json: &mut Json, record: &Record) {
    json.key("pluginData").begin_array();
    for entry in distinct_entries(record, "pluginData", &["pluginID", "key", "value"]) {
        let Some(entry) = entry.object() else {
            continue;
        };
        json.begin_object();
        write_text(
            json,
            "pluginId",
            text_of(&entry, "pluginID").map(canonical_plugin_id),
        );
        write_text(json, "key", text_of(&entry, "key"));
        write_text(json, "value", text_of(&entry, "value"));
        json.end_object();
    }
    json.end_array();
}

/// `extractPluginRelaunchData`.
fn write_relaunch_data(json: &mut Json, record: &Record) {
    json.key("pluginRelaunchData").begin_array();
    let keys = ["pluginID", "command", "message", "isDeleted"];
    for entry in distinct_entries(record, "pluginRelaunchData", &keys) {
        let Some(entry) = entry.object() else {
            continue;
        };
        json.begin_object();
        write_text(
            json,
            "pluginId",
            text_of(&entry, "pluginID").map(canonical_plugin_id),
        );
        write_text(json, "command", text_of(&entry, "command"));
        write_text(json, "message", text_of(&entry, "message"));
        if let Some(deleted) = entry.get("isDeleted").and_then(|value| value.boolean()) {
            json.key("isDeleted").bool(deleted);
        }
        json.end_object();
    }
    json.end_array();
}

/// `extractHTMLElement`: the tag and classes a layer is exported with, and the markup it keeps.
fn write_html_element(json: &mut Json, record: &Record) {
    match kalka_text(record, "htmlTag", &HTML_TAGS) {
        Some(tag) => json.key("htmlTag").string(tag),
        None => json.key("htmlTag").null(),
    };
    json.key("htmlClasses").begin_array();
    for class in kalka_json(record, "htmlClasses", html_classes).unwrap_or_default() {
        json.string(class.as_str());
    }
    json.end_array();
    json.key("keptHTML");
    match kalka_json(record, "keptHTML", kept_html) {
        Some(kept) => json.json(&kept),
        None => json.begin_array().end_array(),
    };
}

/// JavaScript's `\s`: the characters a class list is split on.
fn is_js_space(ch: char) -> bool {
    matches!(
        ch,
        '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202f}'
                | '\u{205f}'
                | '\u{3000}'
                | '\u{feff}'
    )
}

/// `isHTMLClassName`: at most 128 UTF-16 units, none of them space, quote, `<`, `>`, `=` or a
/// backtick.
fn is_html_class_name(name: &str) -> bool {
    name.encode_utf16().count() <= 128
        && !name.contains(|ch: char| is_js_space(ch) || "\"'<>=`".contains(ch))
}

/// `htmlClassesSchema`: a list of strings, split on spaces, valid names each once, at most 64.
fn html_classes(value: &JsonValue) -> Option<Vec<String>> {
    let mut classes: Vec<String> = Vec::new();
    for item in value.as_array()? {
        for token in item.as_str()?.split(is_js_space) {
            if !token.is_empty() && is_html_class_name(token) && !classes.iter().any(|c| c == token)
            {
                classes.push(token.to_string());
            }
        }
    }
    classes.truncate(64);
    Some(classes)
}

/// `keptHTMLSchema`: each item's `html`, `after` and, when set, `inHead`.
fn kept_html(value: &JsonValue) -> Option<JsonValue> {
    let items = value.as_array()?.iter().map(|item| {
        if !matches!(item, JsonValue::Object(_)) {
            return None;
        }
        let html = item.get("html")?.as_str()?;
        let after = match item.get("after")? {
            JsonValue::Null => JsonValue::Null,
            JsonValue::String(text) => JsonValue::String(text.clone()),
            _ => return None,
        };
        let mut entries = vec![
            ("html".to_string(), JsonValue::String(html.to_string())),
            ("after".to_string(), after),
        ];
        if let Some(in_head) = item.get("inHead") {
            let JsonValue::Bool(flag) = in_head else {
                return None;
            };
            entries.push(("inHead".to_string(), JsonValue::Bool(*flag)));
        }
        Some(JsonValue::Object(entries))
    });
    items.collect::<Option<Vec<_>>>().map(JsonValue::Array)
}

/// `v.record(v.string(), v.string())`.
fn string_record(value: &JsonValue) -> Option<Vec<(String, String)>> {
    if !value.is_object_like() {
        return None;
    }
    value
        .record_entries()
        .into_iter()
        .map(|(key, item)| Some((key, item.as_str()?.to_string())))
        .collect()
}

fn write_string_record(json: &mut Json, entries: &[(String, String)]) {
    json.begin_object();
    for (key, value) in entries {
        json.key(key).string(value);
    }
    json.end_object();
}

/// `shaderLayerSchema`: a preset, at most ten finite colors, a finite speed and finite
/// parameters by name.
fn shader(value: &JsonValue) -> Option<JsonValue> {
    if !matches!(value, JsonValue::Object(_)) {
        return None;
    }
    let preset = value.get("preset")?.as_str()?;
    if !SHADER_PRESETS.contains(&preset) {
        return None;
    }
    let colors = value.get("colors")?.as_array()?;
    if colors.len() > 10 {
        return None;
    }
    let colors = colors
        .iter()
        .map(|color| {
            if !matches!(color, JsonValue::Object(_)) {
                return None;
            }
            let channels = ["r", "g", "b", "a"].map(|channel| {
                let value = color.get(channel)?.as_finite()?;
                Some((channel.to_string(), JsonValue::Number(value)))
            });
            channels
                .into_iter()
                .collect::<Option<Vec<_>>>()
                .map(JsonValue::Object)
        })
        .collect::<Option<Vec<_>>>()?;
    let speed = value.get("speed")?.as_finite()?;
    let params = value.get("params")?;
    if !params.is_object_like() {
        return None;
    }
    let params = params
        .record_entries()
        .into_iter()
        .map(|(name, param)| Some((name, JsonValue::Number(param.as_finite()?))))
        .collect::<Option<Vec<_>>>()?;
    Some(JsonValue::Object(vec![
        ("preset".to_string(), JsonValue::String(preset.to_string())),
        ("colors".to_string(), JsonValue::Array(colors)),
        ("speed".to_string(), JsonValue::Number(speed)),
        ("params".to_string(), JsonValue::Object(params)),
    ]))
}

/// `librarySource`: the library asset a layer came from, its source node id only when a string
/// and read-only only when `true`.
fn library_source(value: &JsonValue) -> Option<JsonValue> {
    if !matches!(value, JsonValue::Object(_)) {
        return None;
    }
    let identity = value.get("identity")?;
    if !matches!(identity, JsonValue::Object(_)) {
        return None;
    }
    let mut kept = Vec::new();
    for key in ["libraryId", "assetKey", "revisionId"] {
        kept.push((
            key.to_string(),
            JsonValue::String(identity.get(key)?.as_str()?.to_string()),
        ));
    }
    let source_node = match value.get("sourceNodeId") {
        Some(JsonValue::String(id)) => JsonValue::String(id.clone()),
        _ => JsonValue::Null,
    };
    let read_only = matches!(value.get("readOnly"), Some(JsonValue::Bool(true)));
    Some(JsonValue::Object(vec![
        ("identity".to_string(), JsonValue::Object(kept)),
        ("sourceNodeId".to_string(), source_node),
        ("readOnly".to_string(), JsonValue::Bool(read_only)),
    ]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_classes_as_the_schema_does() {
        let value = json_parse::parse(r#"["a  b", "a", "c\u00a0d", "bad\"one", ""]"#).unwrap();
        assert_eq!(html_classes(&value).unwrap(), ["a", "b", "c", "d"]);
        assert!(html_classes(&json_parse::parse(r#"["a", 1]"#).unwrap()).is_none());
    }

    #[test]
    fn reads_a_record_from_an_array_too() {
        let value = json_parse::parse(r#"["x"]"#).unwrap();
        assert_eq!(
            string_record(&value).unwrap(),
            [("0".to_string(), "x".to_string())]
        );
    }
}
