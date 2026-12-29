// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components, as agents make and use them: one piece of code each, whose parameters are its settings.
use crate::desk::{Args, Desk, Worker, find_by_name, find_layer};
use crate::{id_of, write};
use kalka_doc::{Doc, Id, name};
use kalka_jsx::component::{self, about, told};
use kalka_parts as parts;
use kalka_parts::code::{code_of, is_coded};
use kalka_parts::{Property, PropertyKind};
use serde_json::{Map, Value, json};

/// A component by its id, by the id of an instance, or by its name.
fn component(d: &Doc, said: &str) -> Result<Id, String> {
    if let Ok(id) = find_layer(d, said) {
        if parts::is_component(d, id) || parts::is_set(d, id) {
            return Ok(id);
        }
        if let Some(c) = parts::component_of(d, id) {
            return Ok(c);
        }
    }
    let all: Vec<Id> = parts::own_components(d).into_iter().filter(|c| parts::component_name(d, *c) == said).collect();
    match all[..] {
        [one] => Ok(one),
        [] => Err(format!("There is no component {said:?}. get_components lists them.")),
        _ => Err(format!("{} components are named {said:?}. Give an id: {}.", all.len(), all.iter().map(|i| id_of(d, *i)).collect::<Vec<_>>().join(", "))),
    }
}
fn settings(d: &Doc, c: Id) -> Vec<Property> {
    parts::properties(d, c)
}
fn setting(p: &Property) -> Value {
    let kind = match &p.kind {
        PropertyKind::Text => "text",
        PropertyKind::Boolean => "boolean",
        PropertyKind::Number => "number",
        PropertyKind::Color => "color",
        PropertyKind::Choice | PropertyKind::Variant => "choice",
        PropertyKind::Slot => "slot",
        PropertyKind::Swap => "component",
        PropertyKind::Other(k) => k,
    };
    let mut m = Map::new();
    m.insert("name".into(), p.name.clone().into());
    m.insert("type".into(), kind.into());
    if !p.default.is_empty() {
        m.insert("default".into(), p.default.clone().into());
    }
    if !p.options.is_empty() {
        m.insert("options".into(), p.options.clone().into());
    }
    m.into()
}

/// `get_components`.
pub fn read(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    let d = desk.doc();
    if a.has("id") {
        let c = component(d, a.text("id")?)?;
        let mut m = Map::new();
        m.insert("id".into(), id_of(d, c).into());
        m.insert("name".into(), parts::component_name(d, c).into());
        m.insert("settings".into(), settings(d, c).iter().map(setting).collect());
        let note = parts::note(d, c);
        if !note.is_empty() {
            m.insert("note".into(), note.into());
        }
        let said = Value::Object(m).to_string();
        return Ok(match code_of(d, c) {
            Some(code) => format!("{said}\n\n{}", code.trim_end()),
            None => format!("{said}\nIt is made of layers, without code: get_html reads them, write_component with only its id turns them into code."),
        });
    }
    let all = parts::own_components(d);
    if all.is_empty() {
        return Ok("The document has no component yet.".into());
    }
    let one = |c: &Id| {
        let names: Vec<String> = settings(d, *c).into_iter().map(|p| p.name).collect();
        format!("- {} {:?}{}{}", id_of(d, *c), parts::component_name(d, *c), if names.is_empty() { String::new() } else { format!(": {}", names.join(", ")) }, if is_coded(d, *c) { " (code)" } else { "" })
    };
    let mut out: Vec<String> = all.iter().take(100).map(one).collect();
    if all.len() > 100 {
        out.push(format!("… and {} more", all.len() - 100))
    }
    Ok(out.join("\n"))
}

/// `write_component`.
pub fn write(desk: &mut dyn Desk, w: &mut Worker, a: &Args) -> Result<String, String> {
    let of = if a.has("id") { Some(find_by_name(desk, a.text("id")?).or_else(|why| component(desk.doc(), a.text_or("id")).map_err(|_| why))?) } else { None };
    // The component that a layer or an instance is about.
    let of = of.map(|id| component(desk.doc(), &id_of(desk.doc(), id)).ok().or_else(|| parts::component_around(desk.doc(), id)).unwrap_or(id));
    if of.is_some_and(|c| parts::is_borrowed(desk.doc(), c)) {
        return Err("This component comes from a library: it is changed there.".into());
    }
    let page = desk.doc().pages()[desk.page()].body;
    let at = write::beside(desk);
    let code = match (a.has("code"), a.has("find")) {
        (true, _) => Some(a.text("code")?.to_string()),
        (_, true) => {
            let c = of.ok_or("id is missing: the component whose code to change.")?;
            let is = code_of(desk.doc(), c).ok_or("This component has no code yet: give it with code, or give only its id to turn its layers into code.")?;
            let (find, to) = (a.text("find")?, a.text("replace")?);
            if find.is_empty() || is.matches(find).count() != 1 {
                return Err(format!("find is there {} times in the code: copy a passage that is there once, from get_components.", if find.is_empty() { 0 } else { is.matches(find).count() }));
            }
            Some(is.replacen(find, to, 1))
        }
        _ => None,
    };
    let d = desk.doc_mut();
    let id = match (of, &code) {
        (None, None) => return Err("code is missing: export default function Name({ label = \"Hello\" }) { return <Frame>…</Frame> }".into()),
        (None, Some(code)) => {
            lacks_icons(d, None, code)?;
            let id = component::make(d, page, code, &kalka_jsx::icons_in(d, [page])).map_err(|p| told(&p))?;
            d.set_place(id, a.number("x").unwrap_or(at.0), a.number("y").unwrap_or(at.1));
            id
        }
        (Some(id), code) => {
            if !parts::is_component(d, id) && !parts::make_component(d, id) {
                return Err("This layer cannot be a component.".into());
            }
            match code {
                Some(code) => {
                    lacks_icons(d, Some(id), code)?;
                    component::set_code(d, id, code, &kalka_jsx::icons_in(d, [page])).map_err(|p| told(&p))?;
                }
                None if is_coded(d, id) => {}
                None => component::from_layers(d, id).map_err(|p| p.why)?,
            }
            id
        }
    };
    w.at_work_on(id);
    let d = desk.doc();
    let said = json!({ "id": id_of(d, id), "name": parts::component_name(d, id), "settings": settings(d, id).iter().map(setting).collect::<Vec<_>>() }).to_string();
    Ok(if code.is_none() { format!("{said}\n\n{}", code_of(d, id).unwrap_or_default().trim_end()) } else { said })
}
/// Says which icons the document has no drawing of: they would be holes.
fn lacks_icons(d: &Doc, of: Option<Id>, code: &str) -> Result<(), String> {
    let all = about(code).map_err(|p| told(&p))?.icons;
    if all.is_empty() {
        return Ok(());
    }
    let have = kalka_jsx::icons_in(d, d.pages().iter().map(|p| p.body).chain(of));
    let less: Vec<&String> = all.iter().filter(|n| !have.iter().any(|h| h.0 == **n)).collect();
    if less.is_empty() { Ok(()) } else { Err(format!("The document has no drawing of these icons: {less:?}. find_icons gives them: write each as its <svg> in the code.")) }
}

/// `use_component`.
pub fn place(desk: &mut dyn Desk, w: &mut Worker, a: &Args) -> Result<String, String> {
    let list = a.0.get("instances").and_then(Value::as_array).filter(|l| !l.is_empty()).ok_or("instances is missing: a list of { id, values, parent_id }.")?;
    if list.len() > 200 {
        return Err("200 instances at most in one call.".into());
    }
    let mut out = vec![];
    for (n, one) in list.iter().enumerate() {
        let none = Map::new();
        let one = Args(one.as_object().unwrap_or(&none));
        out.push(place_one(desk, w, &one).map_err(|why| format!("Instance {}: {why}", n + 1))?)
    }
    Ok(json!({ "instances": out }).to_string())
}
fn place_one(desk: &mut dyn Desk, w: &mut Worker, a: &Args) -> Result<Value, String> {
    let said = a.text("id")?;
    let is = find_layer(desk.doc(), said).ok().filter(|i| parts::is_instance(desk.doc(), *i));
    let id = match is {
        // One that is there already, unless a place for another is given.
        Some(i) if !a.has("parent_id") => i,
        _ => {
            let c = component(desk.doc(), said)?;
            let parent = if a.has("parent_id") { Some(find_by_name(desk, a.text("parent_id")?)?) } else { None };
            let at = write::at(desk, a, parent)?;
            let d = desk.doc_mut();
            let i = parts::insert_instance(d, c, at.above, at.before).ok_or("This component cannot go there: it would hold itself, or the place takes no layer.")?;
            if at.is_page {
                d.set_place(i, at.place.0, at.place.1)
            }
            i
        }
    };
    let d = desk.doc_mut();
    if a.has("name") {
        d.set_attr(id, name::KALKA_NAME, a.text("name")?)
    }
    let c = parts::component_of(d, id).ok_or("The component of this instance is gone.")?;
    for (k, v) in a.0.get("values").and_then(Value::as_object).into_iter().flatten() {
        let all = settings(d, c);
        let names = || all.iter().map(|p| p.name.as_str()).collect::<Vec<_>>().join(", ");
        let p = all.iter().find(|p| p.name == *k).or_else(|| all.iter().find(|p| p.name.eq_ignore_ascii_case(k))).ok_or_else(|| format!("There is no setting {k:?}. There are: {}.", names()))?;
        let to = match v {
            Value::String(s) => s.clone(),
            Value::Number(_) | Value::Bool(_) => v.to_string(),
            _ => return Err(format!("{k}: a text, a number or true or false.")),
        };
        let fits = match p.kind {
            PropertyKind::Choice | PropertyKind::Variant if !p.options.contains(&to) => return Err(format!("{k} is one of: {}.", p.options.join(", "))),
            PropertyKind::Number => to.parse::<f64>().is_ok_and(f64::is_finite),
            PropertyKind::Boolean => to == "true" || to == "false",
            PropertyKind::Slot => return Err(format!("{k} is a slot: write layers in it with write_html and its id as parent_id.")),
            _ => true,
        };
        let to = if p.kind == PropertyKind::Swap { id_of(d, component(d, &to)?) } else { to };
        // A variant can be the one it is already.
        if !fits || !parts::set_property(d, id, &p.id, &to) && p.kind != PropertyKind::Variant {
            return Err(format!("{k} cannot be {to:?}."));
        }
    }
    if let Some(p) = component::why_not(d, id) {
        return Err(format!("With these values the code fails. {}", told(&p)));
    }
    w.at_work_on(id);
    let d = desk.doc();
    let mut m = Map::new();
    m.insert("id".into(), id_of(d, id).into());
    let all = settings(d, c);
    let slots: Map<String, Value> = parts::slots_in(d, id).into_iter().map(|(s, p)| (all.iter().find(|x| x.id == p).map_or(p, |x| x.name.clone()), id_of(d, s).into())).collect();
    if !slots.is_empty() {
        m.insert("slots".into(), slots.into());
    }
    Ok(m.into())
}
