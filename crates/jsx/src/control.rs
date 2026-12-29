// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The controls of design JSX: `<Switch.Root>` and its parts, by the names Reka UI gives them, and what
//! each adds to a layer.
use crate::look::Props;
use crate::run::{Made, Run, Runner, Value};
use serde_json::{Map, Value as Json, json};

/// What an element does in a control.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Does {
    /// The control itself.
    Root,
    /// The frame that plays a role: the thumb of a switch.
    Slot,
    /// One of several in the frame of a role: a tab in its list.
    Inside,
    /// The text that shows a value.
    Shows,
    /// Nothing but hold what is in it.
    Wrap,
}
/// The kind of control of a root, and the role of any other.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Part {
    pub does: Does,
    pub id: &'static str,
}

/// A kind is written as the first root that has it.
pub(crate) const CONTROLS: [(&str, Does, &str); 40] = [
    ("Button.Root", Does::Root, "button"),
    ("Toggle.Root", Does::Root, "toggle"),
    ("Switch.Root", Does::Root, "switch"),
    ("Switch.Thumb", Does::Slot, "thumb"),
    ("Checkbox.Root", Does::Root, "checkbox"),
    ("Checkbox.Indicator", Does::Slot, "indicator"),
    ("RadioGroup.Root", Does::Root, "radioGroup"),
    ("RadioGroup.Item", Does::Root, "radio"),
    ("RadioGroup.Indicator", Does::Slot, "indicator"),
    ("ToggleGroup.Root", Does::Root, "toggleGroup"),
    ("ToggleGroup.Item", Does::Root, "toggle"),
    ("Slider.Root", Does::Root, "slider"),
    ("Slider.Track", Does::Slot, "track"),
    ("Slider.Range", Does::Slot, "range"),
    ("Slider.Thumb", Does::Slot, "thumb"),
    ("Progress.Root", Does::Root, "progress"),
    ("Progress.Track", Does::Slot, "track"),
    ("Progress.Indicator", Does::Slot, "indicator"),
    ("Tabs.Root", Does::Root, "tabs"),
    ("Tabs.List", Does::Slot, "list"),
    ("Tabs.Trigger", Does::Inside, "list"),
    ("Tabs.Content", Does::Inside, "panels"),
    ("Collapsible.Root", Does::Root, "collapsible"),
    ("Collapsible.Trigger", Does::Slot, "trigger"),
    ("Collapsible.Content", Does::Slot, "content"),
    ("Accordion.Root", Does::Root, "accordion"),
    ("Accordion.Item", Does::Root, "collapsible"),
    ("Accordion.Header", Does::Wrap, ""),
    ("Accordion.Trigger", Does::Slot, "trigger"),
    ("Accordion.Content", Does::Slot, "content"),
    ("NumberField.Root", Does::Root, "numberField"),
    ("NumberField.Input", Does::Shows, "text"),
    ("NumberField.Increment", Does::Slot, "increment"),
    ("NumberField.Decrement", Does::Slot, "decrement"),
    ("TextField.Root", Does::Root, "textField"),
    ("TextField.Input", Does::Shows, "value"),
    ("Textarea.Root", Does::Root, "textarea"),
    ("Textarea.Input", Does::Shows, "value"),
    // Without a name anyone can write: made around what stands loose in a root.
    (LIST, Does::Slot, "list"),
    (PANELS, Does::Slot, "panels"),
];
const LIST: &str = "+list";
pub(crate) const PANELS: &str = "+panels";
const ITEMS: &str = "+items";

pub fn part(tag: &str) -> Option<Part> {
    if tag == ITEMS {
        return Some(Part { does: Does::Slot, id: "items" });
    }
    CONTROLS.iter().find(|c| c.0 == tag).map(|c| Part { does: c.1, id: c.2 })
}
/// The names an author can write.
pub(crate) fn elements() -> impl Iterator<Item = &'static str> {
    CONTROLS.iter().map(|c| c.0).filter(|n| !n.starts_with('+'))
}
/// The element of a family, `Switch`, that does something. Any family with `""`.
pub fn element_of(family: &str, does: Does, id: &str) -> Option<&'static str> {
    CONTROLS.iter().find(|c| !c.0.starts_with('+') && c.1 == does && c.2 == id && (family.is_empty() || c.0.split('.').next() == Some(family))).map(|c| c.0)
}

/// What a component says of itself with these is how it behaves, not how it looks.
pub(crate) const BEHAVIOUR: [&str; 9] = ["min", "max", "step", "defaultValue", "modelValue", "open", "disabled", "filled", "states"];

/// Whether an element says which component it is an instance of.
pub(crate) fn names_component(p: Props) -> bool {
    ["of", "component", "componentId"].iter().any(|n| !p.own(n).is_gone())
}

/// The behaviour that the props of a root ask for, as documents keep one: `kind`, the property that each of
/// `values` is, the `numbers` a value goes through, and the property of the `states`.
pub(crate) fn spec(kind: &str, p: Props) -> Json {
    let mut values = Map::new();
    let main = if kind == "collapsible" { ("open", "open") } else { ("modelValue", "value") };
    for (from, to) in [main, ("disabled", "disabled"), ("filled", "filled")] {
        let v = p.own(from);
        if let Some(s) = v.as_str() {
            values.insert(to.into(), s.into());
        } else if let Some(property) = v.get("property").as_str() {
            let mut one = Map::from_iter([("property".into(), Json::from(property))]);
            for k in ["on", "off"] {
                if let Some(s) = v.get(k).as_str() {
                    one.insert(k.into(), s.into());
                }
            }
            values.insert(to.into(), one.into());
        }
    }
    let mut range = Map::new();
    for (from, to) in [("min", "min"), ("max", "max"), ("step", "step"), ("defaultValue", "default")] {
        if let Some(n) = p.own(from).num() {
            range.insert(to.into(), crate::look::json_num(n));
        }
    }
    let mut out = json!({ "kind": kind });
    if !values.is_empty() {
        out["values"] = values.into()
    }
    if !range.is_empty() {
        out["numbers"] = json!({ "value": range })
    }
    if let Some(s) = p.own("states").as_str() {
        out["states"] = s.into()
    }
    out
}

/// The props of a part with what may be left out: its name, and a column for what it holds, which would
/// pile up in a fixed box.
pub(crate) fn completed(made: &Made, tag: &str) -> crate::run::Members {
    let mut out = made.props.clone();
    let p = Props(&made.props);
    if p.own("name").is_gone() {
        out.push(("name".into(), Value::str(tag.rsplit('.').next().unwrap_or(tag))))
    }
    let holds = made.kids.iter().any(|k| matches!(k, Value::Element(_)));
    if holds && !p.any(&["flex", "flow", "w", "h", "width", "height", "display"]) {
        out.push(("flex".into(), Value::str("col")))
    }
    out
}

impl Runner<'_> {
    /// What a root holds, with every run of triggers, panels or items that stands loose in a frame of its
    /// own.
    pub(crate) fn gathered(&mut self, kids: &[Value], kind: &str) -> Run<Vec<Value>> {
        let mut out = vec![];
        let mut run: Vec<Value> = vec![];
        let mut role = "";
        for k in flat(kids) {
            let now = role_of(&k, kind);
            if now != role {
                self.gather(&mut out, &mut run, role, kind)?;
                role = now
            }
            if now.is_empty() { out.push(k) } else { run.push(k) }
        }
        self.gather(&mut out, &mut run, role, kind)?;
        Ok(out)
    }
    fn gather(&mut self, out: &mut Vec<Value>, run: &mut Vec<Value>, role: &str, kind: &str) -> Run<()> {
        let (tag, name) = match role {
            "list" => (LIST, "List"),
            "panels" => (PANELS, "Panels"),
            "items" => (ITEMS, "Items"),
            _ => return Ok(()),
        };
        let (flex, gap) = if kind == "toggleGroup" { ("row", 4.0) } else { ("col", 8.0) };
        let props = vec![("name".into(), Value::str(name)), ("flex".into(), Value::str(flex)), ("gap".into(), Value::Num(gap))];
        let made = self.made(Made { tag: tag.into(), props, kids: std::mem::take(run), at: self.at })?;
        out.push(made);
        Ok(())
    }
}
/// What holds nothing but others is as if they stood there: a fragment, a list.
fn flat(kids: &[Value]) -> Vec<Value> {
    let mut out = vec![];
    for k in kids {
        match k {
            Value::Element(e) if e.is.tag.is_empty() => out.extend(flat(&e.is.kids)),
            Value::List(l) => out.extend(flat(&l.is)),
            Value::Str(s) if s.trim().is_empty() => {}
            Value::Undefined | Value::Null | Value::Bool(_) => {}
            k => out.push(k.clone()),
        }
    }
    out
}
/// The role of the frame that a child of a root has to be in to be found; empty for one that can be anywhere.
fn role_of(kid: &Value, kind: &str) -> &'static str {
    let Value::Element(e) = kid else { return "" };
    match part(&e.is.tag) {
        Some(Part { does: Does::Inside, id }) => id,
        Some(Part { does: Does::Root, .. }) if names_component(Props(&e.is.props)) && matches!(kind, "radioGroup" | "toggleGroup" | "accordion") => "items",
        _ => "",
    }
}
