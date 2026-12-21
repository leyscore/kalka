//! Reading parsed plugin-data JSON as `JSON.parse` and Valibot see it.

use crate::json_read::JsonValue;

impl JsonValue {
    /// A member of an object, its last value when the key repeats, as `JSON.parse` keeps it;
    /// `None` for another value or a missing key.
    pub fn get(&self, key: &str) -> Option<&JsonValue> {
        match self {
            JsonValue::Object(entries) => entries
                .iter()
                .rev()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            JsonValue::String(text) => Some(text),
            _ => None,
        }
    }

    /// A finite number, as `v.pipe(v.number(), v.finite())` accepts.
    pub fn as_finite(&self) -> Option<f64> {
        match self {
            JsonValue::Number(number) if number.is_finite() => Some(*number),
            _ => None,
        }
    }

    pub fn as_array(&self) -> Option<&[JsonValue]> {
        match self {
            JsonValue::Array(items) => Some(items),
            _ => None,
        }
    }

    /// Whether `typeof value === 'object' && value !== null`: arrays count.
    pub fn is_object_like(&self) -> bool {
        matches!(self, JsonValue::Object(_) | JsonValue::Array(_))
    }

    /// The entries Valibot's `record` reads with `for...in`: an array's items by index, an
    /// object's members once each with their last value, other values none. `__proto__`,
    /// `prototype` and `constructor` are skipped, as Valibot skips them.
    pub fn record_entries(&self) -> Vec<(String, &JsonValue)> {
        match self {
            JsonValue::Array(items) => items
                .iter()
                .enumerate()
                .map(|(index, item)| (index.to_string(), item))
                .collect(),
            JsonValue::Object(entries) => {
                let mut kept: Vec<(String, &JsonValue)> = Vec::new();
                for (key, value) in entries {
                    if matches!(key.as_str(), "__proto__" | "prototype" | "constructor") {
                        continue;
                    }
                    match kept.iter_mut().find(|(name, _)| name == key) {
                        Some(entry) => entry.1 = value,
                        None => kept.push((key.clone(), value)),
                    }
                }
                kept
            }
            _ => Vec::new(),
        }
    }
}
