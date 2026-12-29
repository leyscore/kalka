// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What design JSX asks of a document's components and variables, which another part of the app keeps.
use crate::Token;
use crate::control::{CONTROLS, Does, element_of};
use kalka_doc::{Doc, Id, decls, name};
use kalka_parts::{PropertyKind, variables::Variables};
use serde_json::Value as Json;

/// How a layer of a control is written: the name of its element, `None` when only what it holds is, and the
/// component that an item of a group is an instance of.
#[derive(Clone, Debug, PartialEq)]
pub struct ControlName {
    pub node: Id,
    pub tag: Option<&'static str>,
    pub of: String,
}
/// Layers that play a role in a control, each with the role.
pub type Roles = Vec<(&'static str, Id)>;

/// Everything has an answer without components: `Alone` gives those.
pub trait Parts {
    /// The variables that code can name.
    fn variables(&self, d: &Doc) -> Vec<Token> {
        let sheets = d.sheets().iter().flat_map(|s| kalka_export::look::rules_of(&s.css, ":root"));
        let mut out: Vec<Token> = vec![];
        for css in sheets {
            for (n, _) in decls(&css).filter(|x| x.0.starts_with("--")) {
                if out.iter().all(|t| t.css != n) {
                    out.push(Token { id: n.into(), name: n[2..].into(), css: n.into() })
                }
            }
        }
        out
    }
    /// The component with this id or this name; of a set, the variant that stands for it.
    fn component(&self, d: &Doc, of: &str) -> Option<Id> {
        let is = |id: &Id| d.attr(*id, name::KALKA_TYPE) == "component";
        let found = d.by_kalka_id(of).or_else(|| {
            let mut all = d.pages().iter().flat_map(|p| d.walk(p.body)).filter(|i| matches!(d.attr(*i, name::KALKA_TYPE), "component" | "component-set"));
            all.find(|i| d.attr(*i, name::KALKA_NAME) == of)
        })?;
        if is(&found) { Some(found) } else { d.layers(found).find(is) }
    }
    /// A new instance, nowhere yet, with some values of its properties by their names.
    fn instance(&self, _d: &mut Doc, _of: Id, _given: &[(String, String)]) -> Option<Id> {
        None
    }
    /// Has a set answer to what the names of its variants say.
    fn name_variants(&self, _d: &mut Doc, _set: Id) {}
    /// Makes a component behave as `spec` says, with the layers that play its roles and those that show its
    /// values. What is there already is kept.
    fn build_control(&self, _d: &mut Doc, _owner: Id, _spec: &Json, _slots: &Roles, _texts: &Roles) -> Result<(), String> {
        Err("Controls cannot be made here.".into())
    }
    /// How a component behaves, as `build_control` takes it.
    fn control_spec(&self, _d: &Doc, _owner: Id) -> Option<Json> {
        None
    }
    /// How the layers of a component that behaves as a control are written, its own first.
    fn control_names(&self, _d: &Doc, _owner: Id) -> Vec<ControlName> {
        vec![]
    }
}
/// A document without components.
pub struct Alone;
impl Parts for Alone {}

/// The components and the variables of a document of Kalka.
pub struct Document;
impl Parts for Document {
    fn variables(&self, d: &Doc) -> Vec<Token> {
        let all = Variables::of(d);
        if all.is_empty() {
            return Alone.variables(d);
        }
        all.all().map(|(_, v)| Token { id: v.id.clone(), name: v.name.clone(), css: v.prop.clone() }).collect()
    }
    fn component(&self, d: &Doc, of: &str) -> Option<Id> {
        let named = || kalka_parts::components(d).into_iter().find(|c| kalka_parts::component_name(d, *c) == of || d.layer_name(*c) == of);
        kalka_parts::default_variant(d, d.by_kalka_id(of).or_else(named)?)
    }
    fn instance(&self, d: &mut Doc, of: Id, given: &[(String, String)]) -> Option<Id> {
        let new = kalka_parts::make_instance(d, of)?;
        for (name, value) in given {
            let Some(c) = kalka_parts::component_of(d, new) else { break };
            let Some(p) = kalka_parts::properties(d, c).into_iter().find(|p| p.name == *name || p.id == *name) else { continue };
            // A component is named as it is anywhere else in the code.
            let value = if p.kind == PropertyKind::Swap { self.component(d, value).map(|c| d.attr(c, name::KALKA_ID).to_string()) } else { Some(value.clone()) };
            if let Some(v) = value {
                kalka_parts::set_property(d, new, &p.id, &v);
            }
        }
        Some(new)
    }
    fn build_control(&self, d: &mut Doc, owner: Id, spec: &Json, slots: &Roles, texts: &Roles) -> Result<(), String> {
        kalka_parts::build_control(d, owner, spec, &[&slots[..], texts].concat())
    }
    fn control_spec(&self, d: &Doc, owner: Id) -> Option<Json> {
        Some(kalka_parts::Control::of(d, owner)?.spec(d, owner))
    }
    fn control_names(&self, d: &Doc, owner: Id) -> Vec<ControlName> {
        let is_its = kalka_parts::control_owner(d, owner) == Some(owner);
        let Some(c) = is_its.then(|| kalka_parts::Control::of(d, owner)).flatten() else {
            return vec![];
        };
        let Some(root) = element_of("", Does::Root, c.kind.id) else {
            return vec![];
        };
        let family = root.split('.').next().unwrap_or("");
        let plain = |node, tag| ControlName { node, tag, of: String::new() };
        let mut out = vec![plain(owner, Some(root))];
        for r in c.kind.roles {
            let shows = element_of(family, Does::Shows, r.id);
            let (tag, inside) = (element_of(family, Does::Slot, r.id).or(shows), element_of(family, Does::Inside, r.id));
            for layer in c.layers(d, owner, r.id) {
                let mut items = vec![];
                for k in d.layers(layer) {
                    if inside.is_some() && !d.is_text_layer(k) && d.node(k).tag() != "svg" {
                        items.push(plain(k, inside))
                    } else if r.id == "items" && kalka_parts::is_instance(d, k) {
                        let of = kalka_parts::component_of(d, k).and_then(|c| kalka_parts::control_owner(d, c));
                        let item = CONTROLS.iter().find(|c| c.0.strip_prefix(family) == Some(".Item"));
                        if let (Some(of), Some(item)) = (of, item) {
                            items.push(ControlName { node: k, tag: Some(item.0), of: d.attr(of, name::KALKA_ID).into() })
                        }
                    }
                }
                // A frame no element is for is made again around its items, so it can hold nothing else.
                if tag.is_some() || !items.is_empty() && items.len() == d.layers(layer).count() {
                    out.push(plain(layer, tag));
                    out.append(&mut items)
                }
            }
        }
        out
    }
    fn name_variants(&self, d: &mut Doc, set: Id) {
        // The set keeps the name the code gave it.
        let name = d.attr(set, name::KALKA_NAME).to_string();
        if kalka_parts::combine(d, set) && !name.is_empty() && d.attr(set, name::KALKA_NAME) != name {
            d.set_attr(set, name::KALKA_NAME, &name)
        }
    }
}

/// The value a prop of a control's root says: `value` is `modelValue`.
pub(crate) fn prop_of(value: &str) -> &str {
    if value == "value" { "modelValue" } else { value }
}
