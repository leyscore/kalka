// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What instances changed, as their `instanceOverrides` list it.
use crate::fields::{STANDS_FOR, TEXT, VISIBLE};
use kalka_doc::{Doc, Id, name};
use kalka_style::props;
use serde_json::{Value, json};

/// One field of one layer that an instance no longer takes from its component.
#[derive(Clone, PartialEq, Debug)]
pub struct Override {
    /// The `data-kalka-id` of the layer: the instance itself, or one in it.
    pub node: String,
    pub field: String,
    /// `true`, but for the fields that say more.
    pub value: Value,
}

pub(crate) const LIST: &str = "instanceOverrides";
/// The official app saves its maps as `{"$map": [[key, value], …]}`, and so do files that come from Figma.
const MAP: &str = "$map";
/// What this app wrote at first.
const OLD_MAP: &str = "$$map";

pub fn overrides(d: &Doc, instance: Id) -> Vec<Override> {
    props::member(d, instance, LIST).map_or(vec![], |v| read(&v, d.attr(instance, name::KALKA_ID)))
}

fn entries(v: Option<&Value>) -> impl Iterator<Item = (&str, &Value)> {
    let list = v.and_then(|v| v.get(MAP).or_else(|| v.get(OLD_MAP))).and_then(Value::as_array);
    list.into_iter().flatten().filter_map(|p| Some((p.get(0)?.as_str()?, p.get(1)?)))
}

fn read(v: &Value, own: &str) -> Vec<Override> {
    let one = |node: &str, (field, value): (&str, &Value)| Override { node: node.into(), field: field.into(), value: value.clone() };
    let mine = entries(v.get("self")).map(|e| one(own, e));
    let inside = entries(v.get("descendants")).flat_map(|(node, of)| entries(Some(of)).map(move |e| one(node, e)));
    mine.chain(inside).collect()
}

/// The member that lists them; `None` for nothing.
pub(crate) fn written(list: &[Override], own: &str) -> Option<Value> {
    if list.is_empty() {
        return None;
    }
    let of = |node: &str| json!({ MAP: list.iter().filter(|o| o.node == node).map(|o| json!([o.field, o.value])).collect::<Vec<_>>() });
    let mut nodes: Vec<&str> = vec![];
    let mut seen = std::collections::HashSet::from([own]);
    for o in list {
        if seen.insert(&o.node) {
            nodes.push(&o.node)
        }
    }
    Some(json!({ "descendants": { MAP: nodes.iter().map(|n| json!([n, of(n)])).collect::<Vec<_>>() }, "self": of(own) }))
}

pub(crate) fn add(list: &mut Vec<Override>, node: &str, field: &str, value: Value) -> bool {
    let new = list.iter().all(|o| o.node != node || o.field != field);
    if new {
        list.push(Override { node: node.into(), field: field.into(), value })
    }
    new
}

/// Says anew what an instance changed. Its layers are the caller's to agree with it.
pub fn set_overrides(d: &mut Doc, instance: Id, list: &[Override]) {
    crate::keeper::put_list(d, instance, list)
}
/// Whether an instance differs from its component.
pub fn has_changes(d: &Doc, instance: Id) -> bool {
    overrides(d, instance).iter().any(|o| o.field != STANDS_FOR)
}

/// Whether a change is of how the instance looks: its name, whether it is there, and how it fills the frame it is
/// in are what sets one instance apart from the others, and never the component's affair.
pub fn is_look(d: &Doc, instance: Id, o: &Override) -> bool {
    if o.field == STANDS_FOR {
        return false;
    }
    if o.node != d.attr(instance, name::KALKA_ID) {
        return true;
    }
    match &*o.field {
        "name" | VISIBLE | "locked" | "layoutGrow" | "layoutAlignSelf" => false,
        "width" | "height" => kalka_doc::px(d.style(instance, &o.field)).is_some(),
        f => !f.strip_prefix("css/").is_some_and(crate::fields::is_place),
    }
}
/// Whether an instance looks unlike its component by a change made on it alone.
pub fn looks_changed(d: &Doc, instance: Id) -> bool {
    overrides(d, instance).iter().any(|o| is_look(d, instance, o))
}

/// The kinds of change one can take back, in the order a menu lists them.
pub const CHANGE_KINDS: [&str; 14] = ["text", "textStyle", "fill", "stroke", "effect", "appearance", "corner", "size", "layout", "visibility", "name", "swap", "variables", "other"];

pub(crate) fn kind_of(field: &str) -> &'static str {
    match field {
        TEXT | "styleRuns" | "listLines" | "textParagraphs" => "text",
        "fontFamily" | "fontSize" | "fontWeight" | "italic" | "lineHeight" | "letterSpacing" | "textAlignHorizontal" | "textAlignVertical" | "textDecoration" | "textCase" | "textStyleId" | "maxLines" => "textStyle",
        "fills" | "fillStyleId" => "fill",
        "strokes" | "strokeWeight" | "strokeStyleId" | "independentStrokeWeights" | "borderTopWeight" | "borderRightWeight" | "borderBottomWeight" | "borderLeftWeight" => "stroke",
        "effects" | "effectStyleId" => "effect",
        "opacity" | "blendMode" | "shader" => "appearance",
        "cornerRadius" | "topLeftRadius" | "topRightRadius" | "bottomRightRadius" | "bottomLeftRadius" | "independentCorners" => "corner",
        "width" | "height" | "minWidth" | "maxWidth" | "minHeight" | "maxHeight" => "size",
        "layoutMode" | "layoutWrap" | "itemSpacing" | "counterAxisSpacing" | "gridColumnGap" | "gridRowGap" | "primaryAxisAlign" | "counterAxisAlign" | "paddingTop" | "paddingRight" | "paddingBottom" | "paddingLeft" | "gridTemplateColumns" | "gridTemplateRows"
        | "clipsContent" | "layoutGrow" | "layoutAlignSelf" => "layout",
        VISIBLE | "locked" => "visibility",
        "name" => "name",
        crate::fields::SHOWS | STANDS_FOR => "swap",
        "boundVariables" | "variableModes" => "variables",
        _ => "other",
    }
}

/// The kinds of change an instance has.
pub fn change_kinds(d: &Doc, instance: Id) -> Vec<&'static str> {
    let have: Vec<&str> = overrides(d, instance).iter().filter(|o| o.field != STANDS_FOR).map(|o| kind_of(&o.field)).collect();
    CHANGE_KINDS.into_iter().filter(|k| have.contains(k)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_list_is_written_as_it_was_read() {
        let s = r#"{"descendants":{"$map":[["b",{"$map":[["text",true],["sourceComponentId","x"]]}]]},"self":{"$map":[["fills",true]]}}"#;
        let of = |s: &str| read(&serde_json::from_str(s).unwrap(), "a");
        let list = of(s);
        assert_eq!(of(&s.replace("$map", "$$map")), list);
        assert_eq!(list.len(), 3);
        assert_eq!((list[0].node.as_str(), list[2].value.as_str()), ("a", Some("x")));
        assert_eq!(written(&list, "a").unwrap().to_string(), s);
        assert_eq!(written(&[], "a"), None);
    }
}
