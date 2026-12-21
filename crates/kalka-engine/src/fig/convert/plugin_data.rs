//! Kalka's own plugin data on a record.

use super::record::Record;

/// The plugin id Kalka keeps its state under.
const KALKA_PLUGIN_ID: &str = "kalka";

/// `canonicalPluginId`: ids written before the app was renamed Kalka read as today's.
fn canonical_plugin_id(id: &str) -> &str {
    match id {
        "open-pencil" => KALKA_PLUGIN_ID,
        "open-pencil-dom-css" => "kalka-dom-css",
        other => other,
    }
}

/// The value of the first Kalka plugin-data entry with `key`, as `readNodeChangePluginData`
/// finds it before decoding.
pub fn kalka_value<'a>(record: &Record<'a>, key: &str) -> Option<&'a str> {
    record.get("pluginData")?.items()?.find_map(|entry| {
        let entry = entry.object()?;
        let ours = entry
            .get("pluginID")
            .and_then(|id| id.text())
            .is_some_and(|id| canonical_plugin_id(id) == KALKA_PLUGIN_ID);
        if !ours || entry.get("key").and_then(|key| key.text()) != Some(key) {
            return None;
        }
        // The first matching entry answers, even without a value.
        Some(entry.get("value").and_then(|value| value.text()))
    })?
}

/// A plugin-data value kept only when it is one of `values`, as `textPluginDataField` reads it.
pub fn kalka_text<'a>(record: &Record<'a>, key: &str, values: &[&str]) -> Option<&'a str> {
    kalka_value(record, key).filter(|value| values.contains(value))
}
