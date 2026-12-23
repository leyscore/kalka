//! Edits asked for as JSON, `{ op, id, … }`, the form they come in from JavaScript.

use super::outrank::Room;
use super::states::NewState;
use super::{LetterStyle, Refusal, Source};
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

fn optional<'a>(request: &'a JsonValue, key: &str) -> Result<Option<&'a str>, String> {
    match request.get(key) {
        None | Some(JsonValue::Null) => Ok(None),
        _ => text(request, key).map(Some),
    }
}

fn width(request: &JsonValue) -> Result<f64, String> {
    request
        .get("width")
        .and_then(JsonValue::number)
        .ok_or_else(|| "An edit of a page has no `width`".into())
}

/// The element to write before, or none to write after the last one.
fn next(request: &JsonValue) -> Result<Option<u32>, String> {
    match request.get("before") {
        Some(JsonValue::Null) => Ok(None),
        _ => index(request, "before").map(Some),
    }
}

/// The widths inside elements, `[[id, width]]`.
fn boxes(request: &JsonValue) -> Vec<(u32, f64)> {
    let Some(JsonValue::Array(boxes)) = request.get("boxes") else {
        return Vec::new();
    };
    boxes
        .iter()
        .filter_map(|entry| match entry {
            JsonValue::Array(pair) => match pair.as_slice() {
                [id, width] => Some((id.number()? as u32, width.number()?)),
                _ => None,
            },
            _ => None,
        })
        .collect()
}

/// The styles to give letters, `[{ name, value, own }]`.
fn styles(request: &JsonValue) -> Result<Vec<LetterStyle<'_>>, String> {
    let Some(JsonValue::Array(styles)) = request.get("styles") else {
        return Err("An edit of letters has no `styles`".into());
    };
    styles
        .iter()
        .map(|style| {
            Ok(LetterStyle {
                name: text(style, "name")?,
                value: text(style, "value")?,
                own: matches!(style.get("own"), Some(JsonValue::Bool(true))),
            })
        })
        .collect()
}

impl Source {
    /// [`Self::at_rest`] as `request` asks for it: `{ id, names, width, boxes }`.
    pub fn rest(&self, request: &str) -> Result<String, String> {
        let request = json_parse::parse(request).ok_or("What is asked of a page is not JSON")?;
        let id = index(&request, "id")?;
        let Some(JsonValue::Array(names)) = request.get("names") else {
            return Err("Nothing is asked of a page".into());
        };
        let names: Vec<&str> = names
            .iter()
            .filter_map(|name| match name {
                JsonValue::String(name) => Some(name.as_ref()),
                _ => None,
            })
            .collect();
        let room = Room {
            width: width(&request)?,
            boxes: &boxes(&request),
        };
        self.at_rest(id, &names, &room)
            .ok_or_else(|| format!("The page has no element {id}"))
    }

    /// Makes the edit `request` asks for. The outer error is a request that says nothing; the
    /// inner one, an edit the page refused.
    pub fn edit(&mut self, request: &str) -> Result<Result<(), Refusal>, String> {
        let request = json_parse::parse(request).ok_or("An edit of a page is not JSON")?;
        let request = &request;
        let id = index(request, "id")?;
        let operation = text(request, "op")?;
        Ok(match operation {
            "attribute" => self.set_attribute(id, text(request, "name")?, value(request)?),
            "style" => self.set_style(id, text(request, "name")?, value(request)?),
            "text" => self.set_text(id, text(request, "value")?),
            "retype" => self.retype(id, text(request, "was")?, text(request, "value")?),
            "dress" => self.dress(
                id,
                text(request, "was")?,
                index(request, "start")? as usize..index(request, "end")? as usize,
                &styles(request)?,
            ),
            "content" => self.set_content(id, text(request, "html")?),
            "wrap" => self.wrap(id),
            "insert" => self.insert_before(id, next(request)?, text(request, "html")?),
            "move" => self.relocate(id, index(request, "parent")?, next(request)?),
            "copy" => self.copy(id, index(request, "parent")?, next(request)?),
            "replace" => self.replace(id, text(request, "html")?),
            "remove" => self.remove(id),
            "rule" => self.set_rule(id, text(request, "name")?, value(request)?),
            "add-rule" => self.add_rule(
                id,
                text(request, "selector")?,
                text(request, "name")?,
                text(request, "value")?,
            ),
            "state" => self.say(
                id,
                index(request, "rule")? as usize,
                text(request, "name")?,
                value(request)?,
            ),
            "add-state" => self.add_state(
                id,
                &NewState {
                    media: optional(request, "media")?,
                    state: optional(request, "state")?,
                    pseudo: optional(request, "pseudo")?,
                    of: match request.get("of") {
                        None | Some(JsonValue::Null) => None,
                        _ => Some(index(request, "of")?),
                    },
                },
                text(request, "name")?,
                text(request, "value")?,
            ),
            "remove-rule" => self.remove_rule(id as usize, index(request, "part")? as usize),
            "outrank" | "resize" => {
                let room = Room {
                    width: width(request)?,
                    boxes: &boxes(request),
                };
                if operation == "resize" {
                    let side = |key| request.get(key).and_then(JsonValue::number);
                    let sides: Vec<(&str, f64)> = [
                        ("width", side("layerWidth")),
                        ("height", side("layerHeight")),
                    ]
                    .into_iter()
                    .filter_map(|(name, length)| Some((name, length?)))
                    .collect();
                    self.resize(id, &sides, &room)
                } else {
                    self.outrank(id, text(request, "name")?, &room)
                }
            }
            other => return Err(format!("A page has no edit `{other}`")),
        })
    }
}
