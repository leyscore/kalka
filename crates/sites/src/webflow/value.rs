// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The kinds of values a list of Webflow has, between how it writes each one and how anyone reads it.
use crate::book::About;
use crate::model::{Field, There, Value};
use crate::{Money, s};
use jiff::Timestamp;
use jiff::civil::DateTime;
use jiff::tz::TimeZone;
use serde_json::{Value as Json, json};
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// Whether it is on one line, and the fewest letters it takes.
    Text(bool, usize),
    /// The end of the address of a content.
    Slug,
    Email,
    Html,
    /// Whether it is counted in ones: Webflow would round what is not, without a word.
    Number(bool),
    Yes,
    Day,
    /// An instant, read in the time of the site.
    Moment(TimeZone),
    Color,
    Link,
    /// The address of a film, which Webflow gives back with how to play it.
    Film,
    Choice(Vec<(String, String)>),
    Picture,
    Pictures,
    /// A content of this list, or several.
    Ref(String),
    Refs(String),
    Price,
    /// Something Kalka does not write.
    Shown,
}
pub type Abouts = BTreeMap<String, About>;

fn ids(raw: &Json) -> Vec<String> {
    match raw {
        Json::Array(a) => a.iter().map(s).collect(),
        Json::String(t) if !t.is_empty() => vec![t.clone()],
        _ => vec![],
    }
}
/// The other contents it speaks of, as [`super::Webflow`] calls them.
pub fn names(kind: &Kind, raw: &Json) -> Vec<String> {
    match kind {
        Kind::Ref(list) | Kind::Refs(list) => ids(raw).iter().map(|i| format!("{list}/{i}")).collect(),
        _ => vec![],
    }
}
fn there(v: &Json) -> Option<There> {
    let address = v["url"].as_str().or(v.as_str()).filter(|u| !u.is_empty())?;
    Some(There { id: s(&v["fileId"]), address: address.into(), alt: s(&v["alt"]) })
}
fn placed(p: &There) -> Json {
    let alt = if p.alt.is_empty() { Json::Null } else { json!(p.alt) };
    if p.id.is_empty() { json!({ "url": p.address, "alt": alt }) } else { json!({ "fileId": p.id, "url": p.address, "alt": alt }) }
}
fn moment(raw: &str, zone: &TimeZone) -> Option<String> {
    let at: Timestamp = raw.parse().ok()?;
    Some(zone.to_datetime(at).strftime("%Y-%m-%d %H:%M:%S").to_string())
}
/// What it holds, and how many of its contents are gone: those are dropped when it is written again.
pub fn value(kind: &Kind, raw: &Json, about: &Abouts) -> (Value, usize) {
    let words = s(raw);
    let known = names(kind, raw);
    let v = match kind {
        Kind::Text(..) | Kind::Slug | Kind::Email => Value::Text(words),
        Kind::Html => Value::Rich(words),
        Kind::Number(_) => Value::Number(raw.as_f64().or_else(|| words.parse().ok())),
        Kind::Yes => Value::Yes(*raw == true),
        Kind::Day => Value::Date(words.get(..10).unwrap_or_default().into()),
        Kind::Moment(_) if words.is_empty() => Value::Moment(String::new()),
        Kind::Moment(zone) => moment(&words, zone).map_or(Value::Other(words), Value::Moment),
        Kind::Color => Value::Color(words),
        Kind::Link => Value::Link(words),
        Kind::Film => Value::Link(raw["url"].as_str().map_or(if raw.is_string() { words } else { String::new() }, Into::into)),
        Kind::Choice(all) => Value::Choice(words, all.clone()),
        Kind::Picture => Value::Picture(there(raw)),
        Kind::Pictures => Value::Pictures(raw.as_array().into_iter().flatten().filter_map(there).collect()),
        Kind::Ref(_) | Kind::Refs(_) => Value::Items(known.iter().filter_map(|i| Some((i.clone(), about.get(i)?.title.clone()))).collect()),
        Kind::Price => {
            let unit = s(&raw["unit"]);
            let m = raw["value"].as_i64().map(|c| Money::of_coins(c, super::usual(&unit), &unit));
            m.map_or(Value::Other(words), |m| {
                let one = 10i64.pow(m.decimals as u32);
                let whole = if one == 1 { m.coins.to_string() } else { format!("{}.{:0w$}", m.coins / one, m.coins % one, w = m.decimals as usize) };
                Value::Price(whole, unit)
            })
        }
        Kind::Shown => Value::Other(raw["url"].as_str().map_or(words, Into::into)),
    };
    let seen = if let Value::Items(a) = &v { a.len() } else { known.len() };
    (v, known.len() - seen)
}
/// As Webflow writes it; nothing when it cannot be there.
pub fn raw(kind: &Kind, v: &Value) -> Option<Json> {
    let or_none = |t: &str| if t.is_empty() { Json::Null } else { json!(t) };
    let bare = |i: &(String, String), list: &str| i.0.strip_prefix(list)?.strip_prefix('/').map(|i| i.split(':').next().unwrap_or(i).to_string());
    Some(match (kind, v) {
        (Kind::Text(line, least), Value::Text(t)) => {
            if *line && t.contains(['\n', '\r']) || !t.is_empty() && t.chars().count() < *least {
                return None;
            }
            or_none(t)
        }
        (Kind::Slug, Value::Text(t)) => {
            // Webflow's own rule.
            let good = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
            if t.is_empty() || t.starts_with('-') || !t.chars().all(good) {
                return None;
            }
            json!(t)
        }
        (Kind::Email, Value::Text(t)) => {
            if !t.is_empty() && !t.split_once('@').is_some_and(|(a, b)| !a.is_empty() && b.contains('.') && !t.contains(char::is_whitespace)) {
                return None;
            }
            or_none(t)
        }
        (Kind::Html, Value::Rich(t)) => or_none(t),
        (Kind::Number(ones), Value::Number(n)) => match n {
            Some(n) if n.fract() == 0.0 && n.abs() < 9e15 => json!(*n as i64),
            Some(_) if *ones => return None,
            Some(n) => json!(n),
            None => Json::Null,
        },
        (Kind::Yes, Value::Yes(y)) => json!(y),
        (Kind::Day, Value::Date(d)) if d.is_empty() => Json::Null,
        (Kind::Day, Value::Date(d)) => {
            d.parse::<jiff::civil::Date>().ok()?;
            json!(format!("{d}T00:00:00.000Z"))
        }
        (Kind::Moment(_), Value::Moment(m)) if m.is_empty() => Json::Null,
        (Kind::Moment(zone), Value::Moment(m)) => {
            let at = zone.to_timestamp(m.replace(' ', "T").parse::<DateTime>().ok()?).ok()?;
            json!(format!("{at:.3}"))
        }
        (Kind::Color, Value::Color(t)) | (Kind::Link | Kind::Film, Value::Link(t)) => or_none(t),
        (Kind::Choice(_), Value::Choice(t, _)) => or_none(t),
        (Kind::Picture, Value::Picture(p)) => p.as_ref().map_or(Json::Null, placed),
        (Kind::Pictures, Value::Pictures(all)) => all.iter().map(placed).collect(),
        (Kind::Ref(list), Value::Items(all)) if all.len() < 2 => match all.first() {
            Some(i) => json!(bare(i, list)?),
            None => Json::Null,
        },
        (Kind::Refs(list), Value::Items(all)) => json!(all.iter().map(|i| bare(i, list)).collect::<Option<Vec<_>>>()?),
        _ => return None,
    })
}
/// The same picture: Webflow copies one that comes to a list, and keeps its first name at the end of the new one.
fn same_file(a: &str, b: &str) -> bool {
    let name = |u: &str| u.split('?').next().unwrap_or_default().rsplit('/').next().unwrap_or_default().to_string();
    let (a, b) = (name(a), name(b));
    a == b || !a.is_empty() && !b.is_empty() && (a.ends_with(&format!("_{b}")) || b.ends_with(&format!("_{a}")))
}
fn same_picture(a: &Json, b: &Json) -> bool {
    match (there(a), there(b)) {
        (Some(a), Some(b)) => a.alt == b.alt && (!a.id.is_empty() && a.id == b.id || same_file(&a.address, &b.address)),
        (a, b) => a == b,
    }
}
/// The words with markup, and the pictures in it apart.
fn cut(html: &str) -> (Vec<&str>, Vec<&str>) {
    let (mut words, mut pictures) = (vec![], vec![]);
    let mut rest = html.trim();
    while let Some(at) = rest.find("src=\"").map(|i| i + 5) {
        let end = rest[at..].find('"').map_or(rest.len(), |e| at + e);
        words.push(&rest[..at]);
        pictures.push(&rest[at..end]);
        rest = &rest[end..];
    }
    words.push(rest);
    (words, pictures)
}
/// Whether the site holds the same, however it writes it.
pub fn same(kind: &Kind, a: &Json, b: &Json) -> bool {
    let none = |v: &Json| v.is_null() || *v == "" || v.as_array().is_some_and(Vec::is_empty);
    if a == b || none(a) && none(b) {
        return true;
    }
    if none(a) || none(b) {
        return *kind == Kind::Yes && s(a) != "true" && s(b) != "true";
    }
    match kind {
        Kind::Number(_) => a.as_f64().is_some() && a.as_f64() == b.as_f64(),
        Kind::Color => s(a).eq_ignore_ascii_case(&s(b)),
        // To the second, as it is shown.
        Kind::Moment(_) => s(a).get(..19) == s(b).get(..19),
        Kind::Day => s(a).get(..10) == s(b).get(..10),
        Kind::Film => value(kind, a, &Abouts::new()) == value(kind, b, &Abouts::new()),
        Kind::Picture => same_picture(a, b),
        Kind::Pictures => match (a.as_array(), b.as_array()) {
            (Some(a), Some(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same_picture(a, b)),
            _ => false,
        },
        Kind::Html => {
            let (a, b) = (s(a), s(b));
            let ((a, pa), (b, pb)) = (cut(&a), cut(&b));
            a == b && pa.len() == pb.len() && pa.iter().zip(pb).all(|(a, b)| same_file(a, b))
        }
        _ => false,
    }
}
/// What was put among these words at Webflow and only lives there, a component or some code, is still in the new ones.
pub fn keeps(old: &str, new: &str) -> bool {
    ["<wf-component", "data-rt-embed-type", "<iframe"].iter().all(|t| new.matches(t).count() >= old.matches(t).count())
}

/// A field as the description of its list gives it.
pub fn described(f: &Json, zone: &TimeZone) -> (Kind, Field) {
    let rules = &f["validations"];
    let count = |k: &str| rules[k].as_f64();
    let to = || rules["collectionId"].as_str().unwrap_or_default().to_string();
    let slug = s(&f["slug"]);
    let mut out = Field { name: s(&f["displayName"]), needed: f["isRequired"] == true, ..Field::default() };
    let kind = match f["type"].as_str().unwrap_or_default() {
        "PlainText" if slug == "slug" => Kind::Slug,
        "PlainText" => Kind::Text(rules["singleLine"] == true || slug == "name", count("minLength").unwrap_or(0.0) as usize),
        "Phone" => Kind::Text(true, 0),
        "Email" => Kind::Email,
        "RichText" => Kind::Html,
        "Number" => {
            (out.least, out.greatest) = (count("minimum").or(count("minValue")), count("maximum").or(count("maxValue")));
            if rules["allowNegative"] == false {
                out.least = Some(out.least.unwrap_or(0.0).max(0.0))
            }
            Kind::Number(rules["format"] == "integer")
        }
        "Switch" => Kind::Yes,
        "DateTime" if rules["format"] == "date" => Kind::Day,
        "DateTime" => Kind::Moment(zone.clone()),
        "Color" => Kind::Color,
        "Link" => Kind::Link,
        "VideoLink" => Kind::Film,
        "Option" => Kind::Choice(rules["options"].as_array().into_iter().flatten().map(|o| (s(&o["id"]), s(&o["name"]))).collect()),
        "Image" => Kind::Picture,
        "MultiImage" => Kind::Pictures,
        "Reference" if !to().is_empty() => Kind::Ref(to()),
        "MultiReference" if !to().is_empty() => Kind::Refs(to()),
        "Price" => Kind::Price,
        _ => Kind::Shown,
    };
    match &kind {
        Kind::Text(..) | Kind::Slug => out.most = count("maxLength").map(|m| m as usize),
        Kind::Ref(list) => (out.from, out.most) = (vec![list.clone()], Some(1)),
        Kind::Refs(list) => out.from = vec![list.clone()],
        _ => {}
    }
    out.fixed = f["isEditable"] == false || matches!(kind, Kind::Shown | Kind::Price);
    out.id = slug;
    (kind, out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(kind: &str, rules: Json) -> Kind {
        described(&json!({ "type": kind, "slug": "x", "validations": rules }), &TimeZone::get("Europe/Paris").unwrap()).0
    }
    #[test]
    fn each_value_goes_and_comes_back() {
        let about: Abouts = [("l/1".to_string(), About { title: "Ada".into(), ..About::default() })].into();
        for (kind, rules, held, read) in [
            ("PlainText", json!({}), json!("A\nb"), Value::Text("A\nb".into())),
            ("RichText", json!(null), json!("<p>Hi</p>"), Value::Rich("<p>Hi</p>".into())),
            ("Number", json!({ "format": "integer" }), json!(7), Value::Number(Some(7.0))),
            ("Number", json!({ "format": "decimal" }), json!(7.5), Value::Number(Some(7.5))),
            ("Switch", json!(null), json!(false), Value::Yes(false)),
            ("DateTime", json!({ "format": "date-time" }), json!("2026-07-01T16:30:00.000Z"), Value::Moment("2026-07-01 18:30:00".into())),
            ("DateTime", json!({ "format": "date" }), json!("2026-07-01T00:00:00.000Z"), Value::Date("2026-07-01".into())),
            ("Color", json!(null), json!("#FF8800"), Value::Color("#FF8800".into())),
            ("Link", json!(null), json!("/about"), Value::Link("/about".into())),
            ("Image", json!(null), json!({ "fileId": "f", "url": "https://a.b/c.png", "alt": null }), Value::Picture(Some(There { id: "f".into(), address: "https://a.b/c.png".into(), alt: String::new() }))),
            ("Reference", json!({ "collectionId": "l" }), json!("1"), Value::Items(vec![("l/1".into(), "Ada".into())])),
            ("MultiReference", json!({ "collectionId": "l" }), json!(["1"]), Value::Items(vec![("l/1".into(), "Ada".into())])),
        ] {
            let k = of(kind, rules);
            assert_eq!(value(&k, &held, &about), (read.clone(), 0), "{kind}");
            assert_eq!(raw(&k, &read), Some(held), "{kind}");
            // Nothing in it is nothing, not an error.
            assert!(value(&k, &Json::Null, &about).1 == 0 && !matches!(value(&k, &Json::Null, &about).0, Value::Other(_)), "{kind}")
        }
        let film = json!({ "url": "https://v.o/1", "metadata": { "html": "<iframe>" } });
        assert_eq!(value(&Kind::Film, &film, &about).0, Value::Link("https://v.o/1".into()));
        assert!(same(&Kind::Film, &film, &json!("https://v.o/1")) && !same(&Kind::Film, &film, &json!("https://v.o/2")));
        assert_eq!(value(&Kind::Refs("l".into()), &json!(["1", "2"]), &about).1, 1);
        assert_eq!(value(&Kind::Price, &json!({ "value": 1905, "unit": "EUR" }), &about).0, Value::Price("19.05".into(), "EUR".into()));
        assert!(described(&json!({ "type": "File" }), &TimeZone::UTC).1.fixed);
    }
    #[test]
    fn what_webflow_would_refuse_or_change_is_not_sent() {
        let text = |k: &Kind, t: &str| raw(k, &Value::Text(t.into()));
        assert!(text(&Kind::Slug, "a_b-2").is_some() && ["", "-a", "a b", "é"].iter().all(|t| text(&Kind::Slug, t).is_none()));
        assert!(text(&Kind::Email, "a@b.c").is_some() && text(&Kind::Email, "").is_some() && text(&Kind::Email, "nope").is_none());
        assert!(text(&Kind::Text(true, 3), "a\nbc").is_none() && text(&Kind::Text(true, 3), "ab").is_none() && text(&Kind::Text(true, 3), "").is_some());
        assert!(raw(&Kind::Number(true), &Value::Number(Some(7.5))).is_none());
        assert!(raw(&Kind::Ref("l".into()), &Value::Items(vec![("m/1".into(), String::new())])).is_none());
        assert!(raw(&Kind::Day, &Value::Date("2026-02-30".into())).is_none());
    }
    #[test]
    fn a_picture_webflow_copied_is_the_same() {
        // As it gives it before and after, on a real site.
        let (sent, held) = ("https://s3.amazonaws.com/webflow-prod-assets/s/16ae_rust.png", "https://cdn.prod.website-files.com/l/292a_16ae_rust.png");
        let p = |id: &str, url: &str, alt: &str| json!({ "fileId": id, "url": url, "alt": alt });
        assert!(same(&Kind::Picture, &p("1", sent, "A"), &p("2", held, "A")) && !same(&Kind::Picture, &p("1", sent, "A"), &p("2", held, "B")));
        let rich = |u: &str| json!(format!("<p>a</p><img src=\"{u}\" alt=\"\">"));
        assert!(same(&Kind::Html, &rich(sent), &rich(held)) && !same(&Kind::Html, &rich(sent), &rich("https://a.b/other.png")));
        assert!(keeps("<p>a</p><wf-component x>", "<wf-component x><p>b</p>") && !keeps("<wf-component x>", "<p>b</p>"));
    }
}
