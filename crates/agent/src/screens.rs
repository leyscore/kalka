// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The arrows between screens, for agents: the map of a site or of an app.
use crate::desk::{Args, Desk, find_layer};
use kalka_notes::arrows;
use serde_json::Value;

/// `link_screens`: all or nothing.
pub fn link(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let list = a.0.get("links").and_then(Value::as_array).filter(|l| !l.is_empty()).ok_or("links is missing: a list of { from, to, label? }.")?;
    let d = desk.doc();
    let mut all = vec![];
    for l in list {
        let screen = |k: &str| {
            let said = l.get(k).and_then(Value::as_str).unwrap_or("");
            arrows::screen_of(d, find_layer(d, said)?).ok_or_else(|| format!("{said} is not a screen: arrows link what stands on the canvas."))
        };
        let (from, to) = (screen("from")?, screen("to")?);
        let page = d.page_of(from).filter(|p| d.page_of(to) == Some(*p)).ok_or("An arrow links two screens of one page.")?;
        if from == to {
            return Err(format!("{} cannot lead to itself.", d.layer_name(from)));
        }
        all.push((page, from, to, l.get("label").and_then(Value::as_str).unwrap_or("").to_string()))
    }
    let d = desk.doc_mut();
    if a.yes("replace") {
        let mut pages: Vec<usize> = all.iter().map(|l| l.0).collect();
        pages.dedup();
        pages.into_iter().for_each(|p| arrows::clear(d, p))
    }
    for (page, from, to, label) in &all {
        arrows::link(d, *page, *from, *to, label);
    }
    Ok(told(desk, all[0].0))
}
/// `get_screen_links`.
pub fn links(desk: &dyn Desk) -> String {
    told(desk, desk.page())
}
fn told(desk: &dyn Desk, page: usize) -> String {
    let d = desk.doc();
    let all = arrows::arrows(d, page);
    if all.is_empty() {
        return "No arrows between the screens of this page. link_screens draws them.".into();
    }
    let one = |id| format!("{} ({})", d.layer_name(id), crate::id_of(d, id));
    let lines = all.iter().map(|(a, from, to)| if a.label.is_empty() { format!("{} → {}", one(*from), one(*to)) } else { format!("{} → {}: {}", one(*from), one(*to), a.label) });
    lines.collect::<Vec<_>>().join("\n")
}
