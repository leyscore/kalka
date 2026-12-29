// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! `data-kalka-props`: what the official app keeps of a layer that CSS has no word for, as JSON with its
//! keys in order. What is not known here stays as it came.
use crate::Rgba;
use kalka_doc::{Doc, Id, name};
use serde_json::{Map, Value};

pub type Members = Map<String, Value>;

pub fn read(d: &Doc, id: Id) -> Members {
    let s = d.attr(id, name::KALKA_PROPS);
    if s.is_empty() { Members::new() } else { serde_json::from_str(s).unwrap_or_default() }
}
pub fn member(d: &Doc, id: Id, key: &str) -> Option<Value> {
    // Most layers have none, and most of those that do have not this one.
    if !d.attr(id, name::KALKA_PROPS).contains(key) {
        return None;
    }
    read(d, id).remove(key)
}

/// Sets members, or takes them away with `None`.
pub fn set<'k>(d: &mut Doc, id: Id, to: impl IntoIterator<Item = (&'k str, Option<Value>)>) {
    let mut m = read(d, id);
    for (k, v) in to {
        match v {
            Some(v) => m.insert(k.into(), v),
            None => m.remove(k),
        };
    }
    write(d, id, m)
}

fn write(d: &mut Doc, id: Id, m: Members) {
    if m.is_empty() {
        if d.has_attr(id, name::KALKA_PROPS) {
            d.remove_attr(id, name::KALKA_PROPS)
        }
        return;
    }
    let s = text(m);
    if d.attr(id, name::KALKA_PROPS) != s {
        d.set_attr(id, name::KALKA_PROPS, &s)
    }
}
/// Members as a file holds them, their names in order.
pub fn text(m: Members) -> String {
    Value::Object(sorted(m)).to_string()
}
fn sorted(m: Members) -> Members {
    let mut all: Vec<(String, Value)> = m.into_iter().collect();
    all.sort_by(|a, b| a.0.cmp(&b.0));
    all.into_iter()
        .map(|(k, v)| match v {
            Value::Object(o) => (k, Value::Object(sorted(o))),
            v => (k, v),
        })
        .collect()
}

/// Writes CSS on a layer, `""` to take a property away, and forgets what its props said of the same: the
/// official app would believe them first.
pub fn restyle<V: AsRef<str>>(d: &mut Doc, id: Id, css: &[(&str, V)]) {
    let mut style = d.attr(id, name::STYLE).to_string();
    for (n, v) in css {
        if !v.as_ref().is_empty() || kalka_doc::decls(&style).any(|d| d.0 == *n) {
            style = kalka_doc::set_decl(&style, n, v.as_ref())
        }
    }
    if style != d.attr(id, name::STYLE) {
        if style.is_empty() { d.remove_attr(id, name::STYLE) } else { d.set_attr(id, name::STYLE, &style) }
    }
    // The official app plays the animation that is among the props, and no other.
    let moves = css.iter().rfind(|c| c.0 == "animation").map(|c| c.1.as_ref()).filter(|v| !v.is_empty());
    if moves.is_none() && !d.has_attr(id, name::KALKA_PROPS) {
        return;
    }
    let mut m = read(d, id);
    let before = m.len();
    let mut changed = false;
    for (n, _) in css {
        for k in same_as(n) {
            m.remove(*k);
        }
        if let Some(Value::Object(authored)) = m.get_mut("style") {
            let n0 = authored.len();
            // `padding` covers `padding-top`, and the other way round.
            authored.retain(|k, _| !(k == n || covers(k, n) || covers(n, k)));
            changed |= n0 != authored.len()
        }
    }
    if let Some(v) = moves
        && let Some(authored) = m.entry("style").or_insert_with(|| Members::new().into()).as_object_mut()
    {
        authored.insert("animation".into(), v.into());
        changed = true
    }
    if changed && m.get("style").and_then(Value::as_object).is_some_and(Members::is_empty) {
        m.remove("style");
    }
    if changed || before != m.len() {
        write(d, id, m)
    }
}
fn covers(short: &str, long: &str) -> bool {
    long.strip_prefix(short).is_some_and(|r| r.starts_with('-'))
}

/// The members that say what a CSS property says.
pub fn same_as(css: &str) -> &'static [&'static str] {
    match css {
        "width" => &["width"],
        "height" => &["height"],
        "min-width" => &["minWidth"],
        "max-width" => &["maxWidth"],
        "min-height" => &["minHeight"],
        "max-height" => &["maxHeight"],
        "opacity" => &["opacity"],
        "mix-blend-mode" => &["blendMode"],
        "color" | "background" | "background-color" | "background-image" | "background-size" | "background-position" | "background-repeat" | "object-fit" | "fill" => &["fills"],
        "border" | "border-top" | "border-right" | "border-bottom" | "border-left" | "border-color" | "border-style" | "outline" | "outline-offset" | "stroke" | "border-width" | "stroke-width" => &["strokes", "strokeWeight"],
        "border-top-width" => &["borderTopWeight", "independentStrokeWeights", "strokes"],
        "border-right-width" => &["borderRightWeight", "independentStrokeWeights", "strokes"],
        "border-bottom-width" => &["borderBottomWeight", "independentStrokeWeights", "strokes"],
        "border-left-width" => &["borderLeftWeight", "independentStrokeWeights", "strokes"],
        "border-radius" => &["cornerRadius", "topLeftRadius", "topRightRadius", "bottomRightRadius", "bottomLeftRadius", "independentCorners"],
        "border-top-left-radius" => &["topLeftRadius", "independentCorners"],
        "border-top-right-radius" => &["topRightRadius", "independentCorners"],
        "border-bottom-right-radius" => &["bottomRightRadius", "independentCorners"],
        "border-bottom-left-radius" => &["bottomLeftRadius", "independentCorners"],
        "box-shadow" | "text-shadow" | "filter" | "backdrop-filter" => &["effects"],
        "display" | "flex-direction" => &["layoutMode"],
        "flex-wrap" => &["layoutWrap"],
        "gap" => &["itemSpacing", "counterAxisSpacing", "gridColumnGap", "gridRowGap"],
        "row-gap" => &["counterAxisSpacing", "gridRowGap"],
        "column-gap" => &["itemSpacing", "gridColumnGap"],
        "justify-content" => &["primaryAxisAlign"],
        "align-items" => &["counterAxisAlign"],
        "padding" => &["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"],
        "padding-top" => &["paddingTop"],
        "padding-right" => &["paddingRight"],
        "padding-bottom" => &["paddingBottom"],
        "padding-left" => &["paddingLeft"],
        "grid-template-columns" => &["gridTemplateColumns"],
        "grid-template-rows" => &["gridTemplateRows"],
        "overflow" | "overflow-x" | "overflow-y" => &["clipsContent"],
        "flex" | "flex-grow" => &["layoutGrow"],
        "align-self" => &["layoutAlignSelf"],
        "font-family" => &["fontFamily"],
        "font-size" => &["fontSize"],
        "font-weight" => &["fontWeight"],
        "font-style" => &["italic"],
        "line-height" => &["lineHeight"],
        "letter-spacing" => &["letterSpacing"],
        "text-align" => &["textAlignHorizontal"],
        "text-decoration" | "text-decoration-line" => &["textDecoration"],
        "text-transform" => &["textCase"],
        _ => &[],
    }
}

// ---- pieces of JSON

/// A number as the files write it: four decimals, a whole one without a point.
pub fn num(n: f32) -> Value {
    let r = (n as f64 * 1e4).round() / 1e4;
    if r.fract() == 0.0 && r.abs() < 1e9 { Value::from(r as i64) } else { Value::from(r) }
}
pub fn num_of(v: Option<&Value>, other: f32) -> f32 {
    v.and_then(Value::as_f64).map(|n| n as f32).filter(|n| n.is_finite()).unwrap_or(other)
}
pub fn text_of<'a>(m: &'a Members, key: &str) -> &'a str {
    m.get(key).and_then(Value::as_str).unwrap_or("")
}
pub fn color(c: Rgba) -> Value {
    Value::Object([("r", c.r), ("g", c.g), ("b", c.b), ("a", c.a)].into_iter().map(|(k, v)| (k.to_string(), num(v))).collect())
}
pub fn color_of(v: Option<&Value>, other: Rgba) -> Rgba {
    let Some(m) = v.and_then(Value::as_object) else { return other };
    let part = |k: &str| num_of(m.get(k), 1.0).clamp(0.0, 1.0);
    Rgba { r: part("r"), g: part("g"), b: part("b"), a: part("a") }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn css_and_props_never_disagree() {
        let mut d = Doc::new();
        let (page, _) = d.read_page(r#"<body><div style="color: red; padding: 1px" data-kalka-props='{"fills":[1],"mine":{"b":1,"a":[2]},"style":{"padding-top":"3px","width":"2px"},"height":4}'></div></body>"#);
        let id = d.layers(page).next().unwrap();
        d.begin("");
        restyle(&mut d, id, &[("color", ""), ("padding", "2px")]);
        d.commit();
        assert_eq!(d.attr(id, name::STYLE), "padding: 2px");
        assert_eq!(d.attr(id, name::KALKA_PROPS), r#"{"height":4,"mine":{"a":[2],"b":1},"style":{"width":"2px"}}"#);
        d.undo();
        assert!(d.attr(id, name::KALKA_PROPS).contains("fills"));
        set(&mut d, id, [("mine", None), ("fills", None), ("style", None), ("height", None)]);
        assert!(!d.has_attr(id, name::KALKA_PROPS));
        assert_eq!((num(0.25499), num(4.0)), (json!(0.255), json!(4)));
    }
}
