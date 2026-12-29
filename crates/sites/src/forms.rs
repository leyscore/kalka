// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a form asks of who visits a site. Kalka only changes how a form looks: where it goes, what is checked and what
//! is sent stay in the code of the site, that may wait for each of its fields. Before one goes away, the person is told.
use crate::model::{ENTRY, FIELD, FROM, Origin};
use crate::tree::Tree;

/// Those a browser does not send, or that only send the others.
const SILENT: &[&str] = &["submit", "button", "reset", "image"];
/// What many libraries draw in place of a field.
const ROLES: &[&str] = &["textbox", "combobox", "listbox", "checkbox", "switch", "radiogroup", "slider", "spinbutton", "searchbox"];

/// The fields that go away with an element, as the code of the site knows them (`email`), or as one reads them when
/// it says no name. `html` is the page as it is drawn, with the origin of each element. Nothing to say when it is empty.
pub fn lost(html: &str, on: &Origin) -> Vec<String> {
    let t = Tree::read(html);
    let is = |n: usize| {
        let from = t.attr(n, FROM);
        [FROM, FIELD, ENTRY].iter().any(|k| if *k == FROM { Origin::of(from.as_deref(), None) == *on } else { t.attr(n, k).is_some_and(|v| Origin::of(from.as_deref(), Some(&v)) == *on) })
    };
    let mut out: Vec<String> = vec![];
    let mut end = 0;
    for n in 1..t.all.len() {
        if t.all[n].open.start >= end {
            if *on == Origin::Unknown || !is(n) {
                continue;
            }
            end = t.all[n].end.max(t.all[n].open.end)
        }
        let get = |k: &str| t.attr(n, k).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        let field = match t.all[n].tag.as_str() {
            "input" => !get("type").is_some_and(|k| SILENT.contains(&k.to_ascii_lowercase().as_str())),
            "select" | "textarea" => true,
            _ => get("role").is_some_and(|r| ROLES.contains(&r.as_str())),
        };
        if field {
            let name = ["name", "id", "aria-label", "placeholder"].iter().find_map(|k| get(k)).unwrap_or(t.all[n].tag.clone());
            if !out.contains(&name) {
                out.push(name)
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fields_that_go_away_are_told() {
        let html = "<form data-kalka-from=\"a@0\"><label data-kalka-from=\"a@0.0\">Mail <input data-kalka-from=\"a@0.0.0\" name=\"email\" type=\"email\"></label>\
            <p data-kalka-from=\"a@0.1\">Hi</p><div data-kalka-from=\"b@0\" data-kalka-entry=\"b#all.1\"><input type=\"radio\" name=\"plan\"><input type=\"radio\" name=\"plan\"><textarea placeholder=\"Say <hi>\"></textarea></div>\
            <button data-kalka-from=\"a@0.2\" role=\"switch\" id=\"news\">On</button><input data-kalka-from=\"a@0.3\" type=\"submit\" name=\"go\"></form><input name=\"other\">";
        let of = |from: &str, field: Option<&str>| lost(html, &Origin::of(Some(from), field));
        assert_eq!(of("a@0", None), ["email", "plan", "Say <hi>", "news"]);
        assert_eq!(of("a@0.0", None), ["email"]);
        assert_eq!(of("a@0.0.0", None), ["email"]);
        assert!(of("a@0.1", None).is_empty() && of("a@0.3", None).is_empty() && lost(html, &Origin::Unknown).is_empty());
        assert_eq!(of("b@0", Some("b#all.1")), ["plan", "Say <hi>"]);
        assert_eq!(of("a@0.2", None), ["news"]);
    }
}
