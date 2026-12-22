//! A record as the conversion reads it.

use std::cell::{OnceCell, RefCell};

use super::plugin_data::kalka_entries;
use crate::kiwi::{Object, Schema, Value};

/// Fields whose saved NaN means something: wrapped lines spaced as the items are.
const MEANINGFUL_NAN_FIELDS: [&str; 1] = ["stackCounterSpacing"];

/// A `NodeChange` with its top-level non-finite numbers left out, as `withFiniteNumbers` does:
/// some writers save NaN stroke weights, and one non-finite size breaks a whole page's bounds.
/// Nested values keep theirs, such as the Infinity of an axis with no maximum size.
pub struct Record<'a> {
    object: Object<'a>,
    finite: bool,
    kalka: OnceCell<KalkaEntries<'a>>,
    /// What was asked for since `take_asked`, for a record made to find that out.
    asked: Option<RefCell<Asked>>,
}

/// What a record was asked for.
#[derive(Default)]
pub struct Asked {
    /// The fields, by their places in the schema; those it lacks can never be set.
    pub fields: Vec<usize>,
    pub plugin_keys: Vec<&'static str>,
}

/// The plugin data Kalka keeps on a record: keys with their values.
pub type KalkaEntries<'a> = Vec<(&'a str, Option<&'a str>)>;

impl<'a> Record<'a> {
    pub fn new(object: Object<'a>) -> Self {
        Record {
            object,
            finite: true,
            kalka: OnceCell::new(),
            asked: None,
        }
    }

    /// A record that says nothing, and keeps what it is asked for.
    pub fn empty(schema: &'a Schema, definition: usize) -> Self {
        Record {
            asked: Some(RefCell::default()),
            ..Record::new(Object::empty(schema, definition))
        }
    }

    /// What an empty record was asked for since the last call.
    pub fn take_asked(&self) -> Asked {
        self.asked.as_ref().map(RefCell::take).unwrap_or_default()
    }

    /// The places in the schema of the fields the record sets.
    pub fn present(&self) -> impl Iterator<Item = usize> + '_ {
        self.object.present()
    }

    /// A record inside another, such as the style of some of a text's characters, which keeps
    /// its non-finite numbers.
    pub fn nested(object: Object<'a>) -> Self {
        Record {
            object,
            finite: false,
            kalka: OnceCell::new(),
            asked: None,
        }
    }

    /// A top-level field, or `None` when it is unset or a dropped non-finite number.
    pub fn get(&self, name: &'static str) -> Option<Value<'a>> {
        if let Some(asked) = &self.asked {
            asked.borrow_mut().fields.extend(self.object.place(name));
        }
        let value = self.object.get(name)?;
        match value.number() {
            Some(number)
                if self.finite
                    && !number.is_finite()
                    && !(number.is_nan() && MEANINGFUL_NAN_FIELDS.contains(&name)) =>
            {
                None
            }
            _ => Some(value),
        }
    }

    /// Kalka's plugin data, read once: a layer is asked for a dozen of its keys.
    fn kalka_entries(&self) -> &KalkaEntries<'a> {
        self.kalka.get_or_init(|| {
            let entries = self.object.get("pluginData");
            entries.map(kalka_entries).unwrap_or_default()
        })
    }

    /// The keys of Kalka's plugin data.
    pub fn plugin_keys(&self) -> impl Iterator<Item = &'a str> + '_ {
        self.kalka_entries().iter().map(|&(key, _)| key)
    }

    /// The value of the first Kalka plugin-data entry with `key`, as `readNodeChangePluginData`
    /// finds it before decoding.
    pub fn plugin_value(&self, key: &'static str) -> Option<&'a str> {
        if let Some(asked) = &self.asked {
            asked.borrow_mut().plugin_keys.push(key);
        }
        // The first matching entry answers, even without a value.
        let mut entries = self.kalka_entries().iter();
        entries.find(|(name, _)| *name == key)?.1
    }

    pub fn number(&self, name: &'static str) -> Option<f64> {
        self.get(name)?.number()
    }

    pub fn boolean(&self, name: &'static str) -> Option<bool> {
        self.get(name)?.boolean()
    }

    pub fn text(&self, name: &'static str) -> Option<&'a str> {
        self.get(name)?.text()
    }

    /// A field of a nested struct, such as `size.x`.
    pub fn nested_number(&self, name: &'static str, field: &'static str) -> Option<f64> {
        self.get(name)?.get(field)?.number()
    }
}

/// `${sessionID}:${localID}`, as `guidToString` writes a GUID.
pub fn guid_string(guid: &Object) -> Option<String> {
    let session = guid.get("sessionID")?.number()?;
    let local = guid.get("localID")?.number()?;
    Some(format!("{}:{}", js_number(session), js_number(local)))
}

/// A number as JavaScript turns it into a string, for the integers and plain decimals that ids
/// and saved values hold.
pub fn js_number(value: f64) -> String {
    if value.is_nan() {
        "NaN".to_string()
    } else if value.is_infinite() {
        if value > 0.0 { "Infinity" } else { "-Infinity" }.to_string()
    } else if value == 0.0 {
        "0".to_string()
    } else {
        format!("{value}")
    }
}
