// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The kinds of values Shopify has, between how it writes each one and how anyone reads it.
use super::rich;
use crate::book::About;
use crate::model::{Field, There, Value};
use crate::{one_line, s};
use serde_json::{Value as Json, json};
use std::collections::BTreeMap;

/// How a value is written there. Those of added fields are always words, whatever they mean.
#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Text,
    Html,
    /// Words separated by commas.
    Tags,
    /// Barcodes, which mean something each, in the order they have.
    Codes,
    Yes,
    Number,
    /// A number of a theme, from this one by steps of that one.
    Measure(f64, f64),
    /// A price of a product, in the currency of the shop.
    Price(String),
    Choice(Vec<(String, String)>),
    /// A picture of the library, by its number there.
    Media,
    Medias,
    /// A picture with an address and no number.
    Image,
    /// The formatted text of added fields.
    Doc,
    /// A list of words, one a line.
    Lines,
    Digits,
    Truth,
    Money,
    Several(Vec<(String, String)>),
    Date,
    Color,
    Link,
    Ref,
    Refs,
    MediaList,
    /// A picture of the library in a theme, by its name.
    File,
    /// Contents a theme names by their address, of this kind.
    Handles(String),
    /// Something Kalka does not write.
    Shown,
}
pub type Abouts = BTreeMap<String, About>;

fn list(raw: &Json) -> Vec<String> {
    match raw {
        Json::Array(a) => a.iter().map(s).collect(),
        Json::String(t) => serde_json::from_str::<Json>(t).ok().and_then(|v| Some(v.as_array()?.iter().map(s).collect())).unwrap_or_default(),
        _ => vec![],
    }
}
fn there(id: &str, about: &Abouts) -> Option<There> {
    about.get(id).filter(|a| !a.address.is_empty()).map(|a| There { id: id.into(), address: a.address.clone(), alt: a.alt.clone() })
}
/// The other contents and pictures it speaks of.
pub fn names(kind: &Kind, raw: &Json) -> Vec<String> {
    match kind {
        // With its kind: a product and a collection can have the same address.
        Kind::Handles(of) => if raw.is_string() { vec![s(raw)] } else { list(raw) }.into_iter().filter(|i| !i.is_empty()).map(|i| format!("{of}/{i}")).collect(),
        Kind::Media | Kind::Ref | Kind::File => vec![s(raw)].into_iter().filter(|i| !i.is_empty()).collect(),
        Kind::Medias | Kind::MediaList | Kind::Refs => list(raw),
        _ => vec![],
    }
}
/// What it holds, and how many of its contents are gone: those are dropped when it is written again.
pub fn value(kind: &Kind, raw: &Json, about: &Abouts) -> (Value, usize) {
    let words = s(raw);
    let known = names(kind, raw);
    let pictures = || known.iter().filter_map(|i| there(i, about)).collect::<Vec<_>>();
    let v = match kind {
        Kind::Text => Value::Text(words),
        Kind::Html => Value::Rich(words),
        Kind::Tags | Kind::Codes | Kind::Lines => Value::Text(list(raw).join(if *kind != Kind::Lines { ", " } else { "\n" })),
        Kind::Yes => Value::Yes(*raw == true),
        Kind::Truth => Value::Yes(words == "true"),
        Kind::Number | Kind::Digits | Kind::Measure(..) => Value::Number(words.parse().ok()),
        Kind::Price(c) => Value::Price(words, c.clone()),
        Kind::Money => {
            let m: Json = serde_json::from_str(&words).unwrap_or_default();
            Value::Price(s(&m["amount"]), s(&m["currency_code"]))
        }
        Kind::Choice(all) => Value::Choice(words, all.clone()),
        Kind::Several(all) => Value::Several(list(raw), all.clone()),
        Kind::Date => Value::Date(words),
        Kind::Color => Value::Color(words),
        Kind::Link => Value::Link(words),
        Kind::Doc => match rich::html(&words) {
            Some(h) => Value::Rich(h),
            None if words.is_empty() => Value::Rich(String::new()),
            None => Value::Other(words),
        },
        Kind::Media | Kind::File => Value::Picture(pictures().pop()),
        // Called by their number, as everywhere else: the address is only how the theme says it.
        Kind::Handles(_) => Value::Items(known.iter().filter_map(|i| about.get(i)).map(|a| (a.address.clone(), a.title.clone())).collect()),
        Kind::Medias | Kind::MediaList => Value::Pictures(pictures()),
        Kind::Image => Value::Picture(raw["url"].as_str().map(|u| There { id: String::new(), address: u.into(), alt: s(&raw["altText"]) })),
        Kind::Ref | Kind::Refs => Value::Items(known.iter().filter_map(|i| Some((i.clone(), about.get(i)?.title.clone()))).collect()),
        Kind::Shown => Value::Other(words),
    };
    let seen = match &v {
        Value::Items(a) => a.len(),
        Value::Pictures(a) => a.len(),
        Value::Picture(p) if matches!(kind, Kind::Media | Kind::File) => p.iter().count(),
        _ => known.len(),
    };
    (v, known.len() - seen)
}
/// As Shopify writes it; nothing when it cannot be there.
pub fn raw(kind: &Kind, v: &Value) -> Option<Json> {
    // An added field without a value is not there at all.
    let or_none = |t: String| if t.is_empty() { Json::Null } else { json!(t) };
    Some(match (kind, v) {
        (Kind::Text, Value::Text(t)) | (Kind::Html, Value::Rich(t)) | (Kind::Choice(_), Value::Choice(t, _)) => json!(t),
        (Kind::Tags | Kind::Codes, Value::Text(t)) => json!(t.split(',').map(str::trim).filter(|t| !t.is_empty()).collect::<Vec<_>>()),
        (Kind::Lines, Value::Text(t)) => many(t.lines().map(str::trim).filter(|t| !t.is_empty()).map(Into::into).collect()),
        (Kind::Yes, Value::Yes(y)) => json!(y),
        (Kind::Truth, Value::Yes(y)) => json!(y.to_string()),
        (Kind::Number, Value::Number(Some(n))) if n.fract() == 0.0 => json!(*n as i64),
        (Kind::Measure(..), Value::Number(None)) => Json::Null,
        (Kind::Measure(from, step), Value::Number(Some(n))) => {
            // Shopify refuses what is between two steps.
            let n = if *step > 0.0 { ((from + ((n - from) / step).round() * step) * 1e4).round() / 1e4 } else { *n };
            if n.fract() == 0.0 { json!(n as i64) } else { json!(n) }
        }
        (Kind::File, Value::Picture(p)) => or_none(p.as_ref().map(super::theme::filed).unwrap_or_default()),
        // By their number here: only the shop knows the address of each.
        (Kind::Handles(_), Value::Items(all)) => json!(all.iter().map(|i| &i.0).collect::<Vec<_>>()),
        (Kind::Digits, Value::Number(n)) => n.map_or(Json::Null, |n| json!(n.to_string())),
        (Kind::Price(_), Value::Price(p, _)) => or_none(p.clone()),
        (Kind::Money, Value::Price(p, _)) if p.is_empty() => Json::Null,
        (Kind::Money, Value::Price(p, c)) => json!(json!({ "amount": p, "currency_code": c }).to_string()),
        (Kind::Several(_), Value::Several(some, _)) => many(some.clone()),
        (Kind::Date, Value::Date(t)) | (Kind::Color, Value::Color(t)) | (Kind::Link, Value::Link(t)) => or_none(t.clone()),
        // Read before it is found empty: a lone picture is not no text, and must not clear the field.
        (Kind::Doc, Value::Rich(t)) => match rich::tree(t)? {
            _ if one_line(&crate::plain(t)).is_empty() => Json::Null,
            tree => json!(tree),
        },
        (Kind::Media, Value::Picture(p)) => or_none(p.as_ref().map(|p| p.id.clone()).unwrap_or_default()),
        (Kind::Medias, Value::Pictures(all)) => json!(all.iter().map(|p| &p.id).collect::<Vec<_>>()),
        (Kind::MediaList, Value::Pictures(all)) => many(all.iter().map(|p| p.id.clone()).collect()),
        (Kind::Image, Value::Picture(p)) => p.as_ref().map_or(Json::Null, |p| json!({ "url": p.address, "altText": p.alt })),
        (Kind::Ref, Value::Items(all)) if all.len() < 2 => or_none(all.first().map(|i| i.0.clone()).unwrap_or_default()),
        (Kind::Refs, Value::Items(all)) => many(all.iter().map(|i| i.0.clone()).collect()),
        _ => return None,
    })
}
fn many(all: Vec<String>) -> Json {
    if all.is_empty() { Json::Null } else { json!(json!(all).to_string()) }
}
/// Whether the shop holds the same, however it writes it: `85` and `85.00`, nothing and no words.
pub fn same(kind: &Kind, a: &Json, b: &Json) -> bool {
    let none = |v: &Json| v.is_null() || *v == "" || v.as_array().is_some_and(Vec::is_empty);
    let number = |v: &Json| s(v).parse::<f64>().ok();
    if a == b || none(a) && none(b) {
        return true;
    }
    match kind {
        Kind::Price(_) | Kind::Digits | Kind::Number => number(a).is_some() && number(a) == number(b),
        Kind::Html => s(a).trim() == s(b).trim(),
        // Shopify puts them in order, and keeps one of those that only differ by their capitals.
        Kind::Tags => {
            let tidy = |v: &Json| {
                let mut all = BTreeMap::new();
                for t in list(v) {
                    all.entry(t.trim().to_lowercase()).or_insert(t.trim().to_string());
                }
                all
            };
            tidy(a) == tidy(b)
        }
        Kind::Image => {
            let bare = |v: &Json| s(&v["url"]).split('?').next().unwrap_or_default().to_string();
            bare(a) == bare(b) && s(&a["altText"]) == s(&b["altText"])
        }
        Kind::Money | Kind::Doc | Kind::Lines | Kind::Refs | Kind::Several(_) | Kind::MediaList => {
            let read = |v: &Json| serde_json::from_str::<Json>(&s(v)).ok();
            let (a, b) = (read(a), read(b));
            match (&a, &b) {
                (Some(a), Some(b)) if *kind == Kind::Money => a["currency_code"] == b["currency_code"] && number(&a["amount"]) == number(&b["amount"]),
                _ => a.is_some() && a == b,
            }
        }
        _ => false,
    }
}

/// An added field, by the type and the rules its definition gives it.
pub fn added(name: &str, rules: &Json) -> (Kind, Field) {
    let rule = |k: &str| rules.as_array().into_iter().flatten().find(|r| r["name"] == k).and_then(|r| r["value"].as_str());
    let count = |k: &str| rule(k).and_then(|v| v.parse::<f64>().ok());
    let choices: Vec<(String, String)> = rule("choices").and_then(|c| serde_json::from_str::<Vec<String>>(c).ok()).unwrap_or_default().into_iter().map(|c| (c.clone(), c)).collect();
    let (many, one) = name.strip_prefix("list.").map_or((false, name), |n| (true, n));
    let pictures = rule("file_type_options").is_none_or(|o| o.contains("Image"));
    let mut f = Field { least: count("min"), greatest: count("max"), ..Field::default() };
    let kind = match (one, many) {
        ("single_line_text_field" | "multi_line_text_field", false) if !choices.is_empty() => Kind::Choice(choices),
        ("single_line_text_field", true) if !choices.is_empty() => Kind::Several(choices),
        ("single_line_text_field" | "multi_line_text_field" | "string", false) => {
            f.most = count("max").map(|m| m as usize);
            Kind::Text
        }
        ("single_line_text_field", true) => Kind::Lines,
        ("rich_text_field", false) => Kind::Doc,
        ("number_integer" | "number_decimal" | "integer", false) => Kind::Digits,
        ("boolean", false) => Kind::Truth,
        ("date", false) => Kind::Date,
        ("color", false) => Kind::Color,
        ("url", false) => Kind::Link,
        ("money", false) => Kind::Money,
        // One that takes any file can hold a PDF.
        ("file_reference", _) if pictures && rule("file_type_options").is_some_and(|o| !o.contains("Video")) => {
            f.most = Some(count("list.max").map_or(if many { 128 } else { 1 }, |m| m as usize));
            if many { Kind::MediaList } else { Kind::Media }
        }
        ("product_reference" | "variant_reference" | "collection_reference" | "page_reference" | "article_reference" | "metaobject_reference", _) => {
            f.most = Some(count("list.max").map_or(if many { 128 } else { 1 }, |m| m as usize));
            f.from = match one {
                "product_reference" => vec!["product".into()],
                "collection_reference" => vec!["collection".into()],
                "page_reference" => vec!["page".into()],
                "metaobject_reference" => rule("metaobject_definition_type").map(|t| format!("metaobject:{t}")).into_iter().collect(),
                _ => vec![],
            };
            if many { Kind::Refs } else { Kind::Ref }
        }
        _ => Kind::Shown,
    };
    if matches!(kind, Kind::Text | Kind::Lines | Kind::Doc) {
        (f.least, f.greatest) = (None, None)
    }
    if kind == Kind::Money && f.least.is_none() {
        f.least = Some(0.0)
    }
    f.fixed = kind == Kind::Shown;
    (kind, f)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tags_are_the_same_in_any_order_and_barcodes_are_not() {
        let (sent, held) = (json!(["wool", "New", "new "]), json!(["New", "wool"]));
        assert!(same(&Kind::Tags, &sent, &held) && !same(&Kind::Tags, &sent, &json!(["new", "wool"])) && !same(&Kind::Tags, &sent, &json!(["New"])));
        assert!(!same(&Kind::Codes, &json!(["1", "2"]), &json!(["2", "1"])))
    }
    #[test]
    fn each_value_goes_and_comes_back() {
        let about: Abouts = [("gid://shopify/Product/1", "Cap", ""), ("gid://shopify/MediaImage/2", "", "https://a.b/c.png")].map(|(i, t, a)| (i.to_string(), About { title: t.into(), address: a.into(), alt: String::new() })).into();
        for (name, held) in [
            ("single_line_text_field", "Wool"),
            ("list.single_line_text_field", r#"["Red","Blue"]"#),
            ("rich_text_field", r#"{"type":"root","children":[{"type":"paragraph","children":[{"type":"text","value":"Hi"}]}]}"#),
            ("number_decimal", "1.5"),
            ("boolean", "true"),
            ("date", "2026-12-31"),
            ("color", "#ff0000"),
            ("url", "https://a.b"),
            ("money", r#"{"amount":"5.00","currency_code":"EUR"}"#),
            ("product_reference", "gid://shopify/Product/1"),
            ("list.product_reference", r#"["gid://shopify/Product/1"]"#),
        ] {
            let kind = added(name, &json!([])).0;
            let (v, lost) = value(&kind, &json!(held), &about);
            assert_eq!((raw(&kind, &v), lost), (Some(json!(held)), 0), "{name}")
        }
        let photo = added("file_reference", &json!([{ "name": "file_type_options", "value": "[\"Image\"]" }])).0;
        assert_eq!(kind_and(&photo, "gid://shopify/MediaImage/2", &about), json!("gid://shopify/MediaImage/2"));
        assert!(added("file_reference", &json!([])).1.fixed && added("rating", &json!([])).1.fixed);
    }
    fn kind_and(k: &Kind, held: &str, about: &Abouts) -> Json {
        raw(k, &value(k, &json!(held), about).0).unwrap()
    }
    #[test]
    fn the_same_value_is_known_however_it_is_written() {
        let price = Kind::Price("EUR".into());
        assert!(same(&price, &json!("85"), &json!("85.00")) && !same(&price, &json!("85"), &json!("85.5")) && !same(&price, &json!("0"), &Json::Null));
        assert!(same(&Kind::Text, &Json::Null, &json!("")) && same(&Kind::Image, &json!({ "url": "https://a/b.png?v=1" }), &json!({ "url": "https://a/b.png?v=2" })));
        assert!(same(&Kind::Lines, &json!("[\"a\", \"b\"]"), &json!("[\"a\",\"b\"]")));
    }
}
