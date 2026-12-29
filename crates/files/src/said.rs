// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What people say about a document, in the `props` of the root of `project.json`: comments, notes for
//! developers, and where frames stand. The document has each as a text of its own, so that a comment
//! never writes the rest again, nor gets in the way of its undo.
//!
//! The file has one list of `comments`, the document two: what people say, which undo leaves alone, and
//! the notes and measures for developers, each a step of undo.
use crate::{ROOT_PROPS, Raw};
use kalka_doc::Doc;
use serde_json::{Value, json};
use std::sync::Arc;

pub const COMMENTS: &str = "project.json#comments";
pub const DEV_NOTES: &str = "project.json#comments for developers";
pub const REVIEWS: &str = "project.json#frameReviews";
pub const CATEGORIES: &str = "project.json#annotationCategories";
/// What the document says of the site it draws, which the root has as an entry of its `pluginData`.
pub const SITE: &str = "project.json#siteDetails";
const ENTRIES: &str = "pluginData";

const APART: [(&str, &str); 2] = [("frameReviews", REVIEWS), ("annotationCategories", CATEGORIES)];

/// The texts of a document that make the `props` of its root.
#[derive(Clone)]
pub(crate) struct Said([Arc<str>; 6]);

impl Said {
    pub fn of(d: &Doc) -> Said {
        Said([ROOT_PROPS, COMMENTS, DEV_NOTES, REVIEWS, CATEGORIES, SITE].map(|n| d.text_file(n)))
    }
    /// The `props`, put together again.
    pub fn props(&self) -> Raw {
        let [root, said, notes, reviews, categories, site] = &self.0;
        let mut out: Raw = serde_json::from_str(root).unwrap_or_default();
        let list = |t: &str| serde_json::from_str::<Vec<Value>>(t).unwrap_or_default();
        let all: Vec<Value> = list(said).into_iter().chain(list(notes)).collect();
        if !all.is_empty() {
            out.insert("comments".into(), all.into());
        }
        for ((key, _), t) in APART.iter().zip([reviews, categories]) {
            if let Ok(v) = serde_json::from_str::<Value>(t) {
                out.insert((*key).into(), v);
            }
        }
        if !site.is_empty() {
            let one = json!({ "key": "siteDetails", "pluginId": "kalka", "value": &**site });
            match out.get_mut(ENTRIES).and_then(Value::as_array_mut) {
                Some(all) => all.push(one),
                None => {
                    out.insert(ENTRIES.into(), json!([one]));
                }
            }
        }
        out
    }
}

/// What the root of the document has, as `project.json` says it.
pub fn root_props(d: &Doc) -> Raw {
    Said::of(d).props()
}

pub(crate) fn read(d: &mut Doc, props: &Value) {
    let Value::Object(mut rest) = props.clone() else { return };
    if rest.get("comments").is_some_and(Value::is_array)
        && let Some(Value::Array(all)) = rest.shift_remove("comments")
    {
        let (notes, said): (Vec<Value>, Vec<Value>) = all.into_iter().partition(is_note);
        for (name, list) in [(COMMENTS, said), (DEV_NOTES, notes)] {
            if !list.is_empty() {
                d.read_text_file(name, &Value::Array(list).to_string())
            }
        }
    }
    for (key, name) in APART {
        if let Some(v) = rest.shift_remove(key) {
            d.read_text_file(name, &v.to_string())
        }
    }
    if let Some(all) = rest.get_mut(ENTRIES).and_then(Value::as_array_mut)
        && let Some(at) = all.iter().position(|v| v["pluginId"] == "kalka" && v["key"] == "siteDetails" && v["value"].is_string())
    {
        d.read_text_file(SITE, all.remove(at)["value"].as_str().unwrap_or(""));
        if all.is_empty() {
            rest.shift_remove(ENTRIES);
        }
    }
    d.read_text_file(ROOT_PROPS, &Value::Object(rest).to_string())
}
fn is_note(t: &Value) -> bool {
    ["annotation", "measurement"].iter().any(|k| t.get(k).is_some_and(|v| !v.is_null()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comments_and_notes_are_apart_in_the_document_and_together_in_the_file() {
        let mut d = Doc::new();
        read(&mut d, &json!({"z":{"$map":[]},"comments":[{"id":"a"},{"id":"n","annotation":{}},{"id":"b","annotation":null}],"frameReviews":[1]}));
        assert!(d.text_file(COMMENTS).contains("\"b\"") && !d.text_file(COMMENTS).contains("\"n\"") && d.text_file(DEV_NOTES).contains("\"n\""));
        d.start_history();
        d.set_text_file(DEV_NOTES, "");
        d.read_text_file(COMMENTS, r#"[{"id":"c"}]"#);
        assert_eq!(Value::Object(Said::of(&d).props()), json!({"z":{"$map":[]},"comments":[{"id":"c"}],"frameReviews":[1]}));
        d.undo();
        assert_eq!(Said::of(&d).props()["comments"], json!([{"id":"c"},{"id":"n","annotation":{}}]))
    }
}
