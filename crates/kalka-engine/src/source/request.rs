//! Edits asked for as JSON, `{ op, id, … }`, the form they come in from JavaScript.

use super::{Refusal, Source};
use crate::json_parse::{self, JsonValue};

impl Refusal {
    pub fn name(self) -> &'static str {
        match self {
            Refusal::NotFound => "not-found",
            Refusal::NotWritten => "not-written",
            Refusal::Misread => "misread",
        }
    }
}

fn text<'a>(request: &'a JsonValue, key: &str) -> Result<&'a str, String> {
    match request.get(key) {
        Some(JsonValue::String(text)) => Ok(text),
        _ => Err(format!("An edit of a page has no text for `{key}`")),
    }
}

/// A value to set, or none to take it away.
fn value(request: &JsonValue) -> Result<Option<&str>, String> {
    match request.get("value") {
        Some(JsonValue::Null) => Ok(None),
        _ => text(request, "value").map(Some),
    }
}

fn index(request: &JsonValue, key: &str) -> Result<u32, String> {
    request
        .get(key)
        .and_then(JsonValue::number)
        .filter(|number| number.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(number))
        .map(|number| number as u32)
        .ok_or_else(|| format!("An edit of a page has no number for `{key}`"))
}

impl Source {
    /// Makes the edit `request` asks for. The outer error is a request that says nothing; the
    /// inner one, an edit the page refused.
    pub fn edit(&mut self, request: &str) -> Result<Result<(), Refusal>, String> {
        let request = json_parse::parse(request).ok_or("An edit of a page is not JSON")?;
        let request = &request;
        let id = index(request, "id")?;
        Ok(match text(request, "op")? {
            "attribute" => self.set_attribute(id, text(request, "name")?, value(request)?),
            "style" => self.set_style(id, text(request, "name")?, value(request)?),
            "text" => self.set_text(id, text(request, "value")?),
            "insert" => self.insert(
                id,
                index(request, "position")? as usize,
                text(request, "html")?,
            ),
            "remove" => self.remove(id),
            other => return Err(format!("A page has no edit `{other}`")),
        })
    }
}
