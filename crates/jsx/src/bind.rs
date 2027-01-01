// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What ties a layer to something else in the document: the variables its look follows (`bind`), the
//! properties of the component around it (`properties`, `propertyRefs`), and the brush of its stroke.
use crate::look::{Css, Props, color, json_num, length};
use crate::run::{Run, Runner, Value, shown};
use serde_json::{Map, Value as Json, json};

/// A CSS property that follows a variable.
#[derive(Clone, Debug, PartialEq)]
pub struct Bound {
    pub css: &'static str,
    /// `var(--name)`
    pub to: String,
    /// What the code says beside it: the value it has if it follows nothing.
    pub plain: String,
}

/// The fields of the official app that a variable can drive, the props of design JSX that say the value of
/// each, and its CSS. Where several fields are one CSS value the wider one comes first.
pub(crate) const FIELDS: [(&str, &[&str], &str); 26] = [
    ("fills/0/color", &["bg"], "background"),
    ("strokes/0/color", &["stroke"], "border-color"),
    ("strokeWeight", &["strokeWidth"], "border-width"),
    ("width", &["w"], "width"),
    ("height", &["h"], "height"),
    ("minWidth", &["minW"], "min-width"),
    ("maxWidth", &["maxW"], "max-width"),
    ("minHeight", &["minH"], "min-height"),
    ("maxHeight", &["maxH"], "max-height"),
    ("paddingTop", &["pt", "py", "p"], "padding-top"),
    ("paddingRight", &["pr", "px", "p"], "padding-right"),
    ("paddingBottom", &["pb", "py", "p"], "padding-bottom"),
    ("paddingLeft", &["pl", "px", "p"], "padding-left"),
    ("itemSpacing", &["gap"], "gap"),
    ("gridColumnGap", &["columnGap", "gap"], "column-gap"),
    ("gridRowGap", &["rowGap", "gap"], "row-gap"),
    ("counterAxisSpacing", &["rowGap"], "row-gap"),
    ("cornerRadius", &["rounded"], "border-radius"),
    ("topLeftRadius", &["roundedTL", "rounded"], "border-top-left-radius"),
    ("topRightRadius", &["roundedTR", "rounded"], "border-top-right-radius"),
    ("bottomRightRadius", &["roundedBR", "rounded"], "border-bottom-right-radius"),
    ("bottomLeftRadius", &["roundedBL", "rounded"], "border-bottom-left-radius"),
    ("opacity", &["opacity"], "opacity"),
    ("fontSize", &["size"], "font-size"),
    ("lineHeight", &["lineHeight"], "line-height"),
    ("letterSpacing", &["letterSpacing"], "letter-spacing"),
];

/// The kinds of a component's properties.
const KINDS: [&str; 5] = ["VARIANT", "TEXT", "BOOLEAN", "INSTANCE_SWAP", "SLOT"];

impl Runner<'_> {
    /// The variables that `bind` names.
    pub(crate) fn bindings(&mut self, p: Props, words: bool, kind: &str, css: &Css) -> Run<Vec<Bound>> {
        let bind = p.own("bind").clone();
        let Some(all) = bind.object() else { return Ok(vec![]) };
        if let Some((n, _)) = all.iter().find(|m| FIELDS.iter().all(|f| f.0 != &*m.0)) {
            return self.wrong(format!("`bind` cannot tie `{n}` to a variable."));
        }
        let mut out = vec![];
        for (field, props, at) in FIELDS {
            let to = bind.get(field);
            if to.is_gone() {
                continue;
            }
            let to = to.text();
            let to = if to.starts_with("var(") { to } else { self.token(&to)? };
            let said = props.iter().map(|n| p.get(if words && *n == "bg" { "color" } else { n })).find(|v| !v.is_gone()).unwrap_or(Value::Undefined);
            let plain = if field.contains('/') { color(&said).unwrap_or_default() } else if at == "opacity" { if said.is_gone() { String::new() } else { said.text() } } else { length(&said).unwrap_or_default() };
            let at = match at {
                "background" if words => "color",
                "border-color" if kind == "line" => "background",
                "border-width" if kind == "line" => "height",
                "border-color" if css.has("outline") => "outline-color",
                "border-width" if css.has("outline") => "outline-width",
                at => at,
            };
            out.push(Bound { css: at, to, plain })
        }
        Ok(out)
    }

    /// The properties a component defines, as its layer keeps them.
    pub(crate) fn definitions(&mut self, v: &Value, kind: &str) -> Run<Json> {
        if !matches!(kind, "component" | "component-set") {
            return self.wrong("Only components, component sets and instances take `properties`.");
        }
        let Some(list) = v.list() else { return self.wrong("`properties` of a component is a list of { id, name, type, defaultValue }.") };
        let mut out: Vec<Json> = vec![];
        for x in list {
            let sort = x.get("type").text();
            let first = match x.get("defaultValue") {
                Value::Str(s) if sort == "BOOLEAN" => json!(&**s != "false"),
                Value::Str(s) => json!(&**s),
                Value::Bool(b) if sort == "BOOLEAN" => json!(b),
                Value::Bool(b) => json!(b.to_string()),
                _ => Json::Null,
            };
            let (Some(id), Some(name), true, false) = (x.get("id").as_str(), x.get("name").as_str(), KINDS.contains(&&*sort), first.is_null()) else {
                return self.wrong("A property is { id, name, type, defaultValue }, its type VARIANT, TEXT, BOOLEAN, INSTANCE_SWAP or SLOT.");
            };
            if out.iter().any(|o| o["id"] == id) {
                return self.wrong(format!("Two properties have the id `{id}`."));
            }
            if sort == "VARIANT" && out.iter().any(|o| o["type"] == "VARIANT" && o["name"] == name) {
                return self.wrong(format!("Two variant properties are named `{name}`."));
            }
            let mut one = json!({ "defaultValue": first, "id": id, "name": name, "type": sort });
            for n in ["preferredValues", "variantOptions"] {
                if let Some(l) = x.get(n).list() {
                    one[n] = l.iter().map(Value::text).collect()
                }
            }
            if let Some(said) = x.get("slotSettings").object().filter(|_| sort == "SLOT") {
                let one_of = |v: &Value| if let Value::Bool(b) = v { Some(json!(b)) } else { v.num().map(json_num) };
                one["slotSettings"] = said.iter().filter_map(|(k, v)| Some((k.to_string(), one_of(v)?))).collect::<Map<_, _>>().into()
            }
            out.push(one)
        }
        Ok(out.into())
    }

    /// What a layer takes from the properties of the component around it. Inside one that the code draws, the
    /// property has to be there and of the right kind.
    pub(crate) fn references(&mut self, v: &Value, words: bool, kind: &str, around: Option<&Vec<(String, String)>>) -> Run<Json> {
        let Some(list) = v.list() else { return self.wrong("`propertyRefs` is a list of { propertyId, field }.") };
        let mut out: Vec<Json> = vec![];
        for x in list {
            let (Some(id), field) = (x.get("propertyId").as_str(), x.get("field").text()) else { return self.wrong("A reference is { propertyId, field }.") };
            match &*field {
                "VISIBLE" => {}
                "TEXT" if words => {}
                "TEXT" => return self.wrong("A TEXT property goes to a text."),
                "INSTANCE_SWAP" if kind == "instance" => {}
                "INSTANCE_SWAP" => return self.wrong("An INSTANCE_SWAP property goes to an instance."),
                "SLOT_CONTENT" if !words && kind.is_empty() => {}
                "SLOT_CONTENT" => return self.wrong("A SLOT property goes to a frame."),
                _ => return self.wrong("A reference is { propertyId, field }, its field VISIBLE, TEXT, INSTANCE_SWAP or SLOT_CONTENT."),
            }
            if let Some(known) = around {
                let Some(k) = known.iter().find(|k| k.0 == id) else { return self.wrong(format!("The component has no property `{id}`.")) };
                let sets = match &*k.1 {
                    "BOOLEAN" => "VISIBLE",
                    "SLOT" => "SLOT_CONTENT",
                    k => k,
                };
                if sets != field {
                    return self.wrong(format!("The property `{id}` cannot set {field}."));
                }
            }
            out.push(json!({ "field": field, "propertyId": id }))
        }
        Ok(out.into())
    }
}

/// The widths, the brush and the side of a stroke, as a layer keeps them; nothing for a plain pen.
pub(crate) fn dress(p: Props) -> Vec<(&'static str, Json)> {
    let mut out = vec![];
    let mut widths: Vec<(f64, Json)> = vec![];
    for x in p.own("strokeWidthProfile").list().unwrap_or(&[]) {
        let half = x.get("width").num().map(|n| n / 2.0);
        if let (Some(at), Some(a), Some(b)) = (x.get("position").num(), half.or(x.get("ascent").num()), half.or(x.get("descent").num())) {
            widths.push((at, json!({ "ascent": json_num(a), "descent": json_num(b), "position": json_num(at) })))
        }
    }
    if !widths.is_empty() {
        widths.sort_by(|a, b| a.0.total_cmp(&b.0));
        out.push(("strokeWidthProfile", widths.into_iter().map(|w| w.1).collect()))
    }
    if let side @ ("INSIDE" | "OUTSIDE") = &*p.own("strokeAlign").text().to_ascii_uppercase() {
        out.push(("strokeAlign", side.into()))
    }
    let b = p.own("strokeBrush");
    let sort = b.get("type").text();
    if let ("STRETCH" | "SCATTER", Some(id)) = (&*sort, b.get("id").as_str()) {
        let mut m = Map::from_iter([("id".to_string(), Json::from(id)), ("reverse".into(), b.get("reverse").truth().into()), ("type".into(), sort.as_str().into())]);
        for (n, or) in [("angularJitter", 0.0), ("gap", if sort == "SCATTER" { 1.5 } else { 0.0 }), ("rotation", 0.0), ("seed", 1.0), ("sizeJitter", 0.0), ("wiggle", 0.0)] {
            m.insert(n.into(), json_num(b.get(n).num().unwrap_or(or)));
        }
        out.push(("strokeBrush", m.into()))
    }
    out
}

/// A value of JSON as code: `{ gap: 1.5, id: "x" }`.
pub(crate) fn as_code(v: &Json) -> String {
    match v {
        Json::Object(m) => format!("{{ {} }}", m.iter().map(|(k, v)| format!("{k}: {}", as_code(v))).collect::<Vec<_>>().join(", ")),
        Json::Array(l) => format!("[{}]", l.iter().map(as_code).collect::<Vec<_>>().join(", ")),
        Json::Number(n) => shown(n.as_f64().unwrap_or(0.0)),
        v => v.to_string(),
    }
}
