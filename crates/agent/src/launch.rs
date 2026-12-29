// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a site says of itself in search results and shared links, for agents to read and to write.
use crate::desk::{Args, Desk, find_layer};
use crate::id_of;
use kalka_doc::{Doc, Id, name};
use kalka_notes::about::{self, Sheet};
use kalka_style::props::member;
use serde_json::{Map, Value};

/// The screens of the page at hand that a site is made of: not their versions for smaller windows.
fn screens(desk: &dyn Desk) -> Vec<Id> {
    let d = desk.doc();
    d.layers(d.pages()[desk.page()].body).filter(|i| d.is_artboard(*i) && !d.has_attr(*i, name::HIDDEN) && d.attr(*i, name::KALKA_TYPE).is_empty() && member(d, *i, "responsiveSource").is_none()).collect()
}

/// `get_launch_details`.
pub fn told(desk: &dyn Desk) -> String {
    let d = desk.doc();
    let s = about::site(d);
    let layer = |id: &str| if id.is_empty() { String::new() } else { d.by_kalka_id(id).map_or("a layer that is gone".into(), |l| format!("{} ({id})", d.layer_name(l))) };
    let line = |all: &[(&str, &str)]| all.iter().map(|(k, v)| if v.is_empty() { format!("{k}: not said") } else { format!("{k}: {v}") }).collect::<Vec<_>>().join("\n  ");
    let mut out = format!("Site\n  {}", line(&[("name", &s.name), ("address", &s.address), ("language", &s.language), ("icon", &layer(&s.icon))]));
    for i in screens(desk) {
        let s = about::sheet(d, i);
        out.push_str(&format!("\n{} ({})\n  {}", d.layer_name(i), id_of(d, i), line(&[("title", &s.title), ("description", &s.description), ("image", &layer(&s.image))])))
    }
    out
}

/// Puts what was given of a text: what was not stays.
fn put(from: &Map<String, Value>, key: &str, to: &mut String) -> Result<bool, String> {
    match from.get(key) {
        None | Some(Value::Null) => Ok(false),
        Some(Value::String(s)) if s.chars().count() <= about::LONGEST => {
            *to = s.trim().into();
            Ok(true)
        }
        _ => Err(format!("{key} is a text of at most {} characters.", about::LONGEST)),
    }
}
/// The same for a layer, kept by its id.
fn put_layer(d: &Doc, from: &Map<String, Value>, key: &str, to: &mut String) -> Result<bool, String> {
    let done = put(from, key, to)?;
    if done && !to.is_empty() {
        let l = find_layer(d, to)?;
        *to = id_of(d, l)
    }
    Ok(done)
}

/// `set_launch_details`: all or nothing.
pub fn set(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let d = desk.doc();
    let mut site = about::site(d);
    let mut any = false;
    if let Some(v) = a.0.get("site").filter(|v| !v.is_null()) {
        let v = v.as_object().ok_or("site is an object: { name, address, language, icon }.")?;
        for (k, to) in [("name", &mut site.name), ("address", &mut site.address), ("language", &mut site.language)] {
            any |= put(v, k, to)?
        }
        any |= put_layer(d, v, "icon", &mut site.icon)?
    }
    let mut sheets: Vec<(Id, Sheet)> = vec![];
    for v in a.0.get("pages").and_then(Value::as_array).into_iter().flatten() {
        let v = v.as_object().ok_or("Each page is an object: { id, title, description, image }.")?;
        let said = v.get("id").and_then(Value::as_str).unwrap_or("");
        let l = find_layer(d, said)?;
        let screen = d.artboard_of(l).ok_or_else(|| format!("{said} is not a screen."))?;
        let mut s = about::sheet(d, screen);
        any |= put(v, "title", &mut s.title)? | put(v, "description", &mut s.description)? | put_layer(d, v, "image", &mut s.image)?;
        sheets.push((screen, s))
    }
    if !any {
        return Err("Nothing to write: give site, pages or both. get_launch_details has what there is.".into());
    }
    let d = desk.doc_mut();
    about::set_site(d, &site);
    sheets.iter().for_each(|(i, s)| about::set_sheet(d, *i, s));
    Ok(told(desk))
}
