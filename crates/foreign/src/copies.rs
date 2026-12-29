// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a copy has that the layer of the component it copies has not, for files that keep all the layers
//! of their copies and do not say so in our words.
use crate::Css;
use kalka_doc::{Doc, Id, NONE, Name, decls, name};
use kalka_parts::styles::{StyleUse, add_style};
use kalka_parts::{is_component, is_place};
use kalka_style::props::same_as;
use std::collections::HashSet;

/// The fields in which a copy differs from its source: its instance keeps those when the component
/// changes. `stands`: the layer of the place it is in, when it shows another component there than the
/// one it was made with. `drawn`: how the names begin that its drawing gives to what it draws with.
pub fn changes(d: &Doc, at: Id, source: Id, stands: Option<Id>, drawn: &str) -> Vec<String> {
    let mut fields: Vec<String> = vec![];
    let mut add = |f: &str| {
        if !fields.iter().any(|x| x == f) {
            fields.push(f.into())
        }
    };
    for (a, field) in [(name::HIDDEN, "visible"), (name::KALKA_LOCKED, "locked"), (name::SRC, "attribute/src")] {
        if d.node(at).attr(a) != d.node(source).attr(a) {
            add(field)
        }
    }
    // Where it stands is compared with the layer of its place: a component has none to give.
    let stands = stands.or_else(|| Some(source).filter(|s| !is_component(d, *s)));
    let (mine, theirs) = (d.attr(at, name::STYLE), d.attr(source, name::STYLE));
    let last = |s: &'_ str, k: &str| decls(s).filter(|x| x.0 == k).last().map(|x| x.1.to_string());
    let place = stands.map_or("", |s| d.attr(s, name::STYLE));
    let names: HashSet<&str> = decls(mine).chain(decls(theirs)).chain(decls(place)).map(|x| x.0).filter(|k| stands.is_some() || !is_place(k)).collect();
    for k in names {
        let (a, b) = (last(mine, k), last(if is_place(k) { place } else { theirs }, k));
        if !is_near(a.as_deref().unwrap_or(""), b.as_deref().unwrap_or("")) {
            match same_as(k) {
                [] => add(&format!("css/{k}")),
                all => all.iter().for_each(|f| add(f)),
            }
        }
    }
    // The words of a text and the lines of a drawing have no layers of their own.
    if (d.node(at).tag() == "svg" || d.is_text_layer(at)) && !is_near(&inside(d, at, drawn), &inside(d, source, drawn)) {
        add("text")
    }
    fields
}

/// What a text or a drawing holds, without the names given to what it draws with.
fn inside(d: &Doc, at: Id, drawn: &str) -> String {
    let view = Name::of("viewBox");
    let mut out = d.node(at).attr(view).unwrap_or("").to_string();
    for k in d.children(at) {
        out.push_str(&d.outer_html(k))
    }
    let mut parts = out.split(drawn);
    let first = parts.next().unwrap_or("").to_string();
    parts.fold(first, |all, p| all + p.trim_start_matches(|c: char| c.is_ascii_digit()))
}
/// Whether two values are the same but for how their numbers were rounded.
fn is_near(a: &str, b: &str) -> bool {
    if a == b {
        return true;
    }
    let part = |c: char| c.is_ascii_digit() || c == '.';
    let split = |s: &str| -> (String, Vec<f64>) {
        let words = s.split(part).filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\u{0}");
        (words, s.split(|c| !part(c)).filter(|p| !p.is_empty()).map(|p| p.parse().unwrap_or(0.0)).collect())
    };
    let ((wa, na), (wb, nb)) = (split(a), split(b));
    // A length is rounded; a part of one, as an opacity, is what it says. `var(--gray-100)` and `var(--gray-200)` are far apart.
    let far = if ["px", "deg", "%", "<"].iter().any(|u| a.contains(u)) { 0.03 } else { 0.004 };
    wa == wb && na.len() == nb.len() && na.iter().zip(&nb).all(|(x, y)| (x - y).abs() < far)
}

/// A shared style that says this. It takes it from a layer that is there for that alone.
pub fn make_style(d: &mut Doc, u: StyleUse, named: &str, says: &str) -> Id {
    let words = u == StyleUse::Text;
    let from = d.create(if words { "span" } else { "div" });
    d.set_attr(from, name::STYLE, says);
    if words {
        let sample = d.create_text("Ag");
        d.insert(sample, from, NONE)
    }
    let body = d.pages()[0].body;
    d.insert(from, body, NONE);
    let style = add_style(d, u, if named.is_empty() { "Style" } else { named }, Some(from));
    d.remove(from);
    style
}
/// The part of a text's look that a style of texts is about.
pub fn is_of_letters(prop: &str) -> bool {
    prop.starts_with("font-") || matches!(prop, "line-height" | "letter-spacing" | "text-decoration-line" | "text-transform")
}
/// The declarations whose names are wanted.
pub fn only(css: &str, wanted: impl Fn(&str) -> bool) -> String {
    let mut out = Css::default();
    for (k, v) in decls(css).filter(|d| wanted(d.0)) {
        out.put(k, v)
    }
    out.0
}
