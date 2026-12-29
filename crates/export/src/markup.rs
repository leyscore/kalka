// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The parts of HTML, SVG and React syntax the writers share.
use crate::look::Paper;
use kalka_doc::{Doc, Id, Kind, name};

pub(crate) use kalka_doc::escape_text;

/// Kalka's own bookkeeping, which no exported file needs.
pub fn is_ours(name: &str) -> bool {
    name.starts_with("data-kalka-") && name != "data-kalka-shader"
}

/// The name an attribute has in an exported file: a live background keeps what draws it again.
pub fn plain_name(name: &str) -> &str {
    if name == "data-kalka-shader" { "data-shader" } else { name }
}

/// Whether the name of a layer is only what is written in it, whole or cut.
pub(crate) fn is_its_words(d: &Doc, id: Id, name: &str) -> bool {
    let name = slug(name);
    !name.is_empty() && d.walk(id).filter(|i| d.node(*i).kind() == Kind::Text).map(|i| slug(d.node(i).text())).any(|t| t == name || name.len() > 12 && t.starts_with(&name))
}

/// Attributes that say something without a value.
pub(crate) fn is_flag(name: &str) -> bool {
    matches!(
        name,
        "open" | "hidden" | "disabled" | "checked" | "selected" | "readonly" | "required" | "multiple" | "inert" | "controls" | "autoplay" | "loop" | "muted" | "playsinline" | "autofocus" | "novalidate" | "formnovalidate" | "allowfullscreen" | "reversed" | "default" | "itemscope" | "download"
    )
}

/// The names of SVG with capitals: HTML reads them in any case, SVG and React do not.
const CAPITALS: &[&str] = &[
    "linearGradient", "radialGradient", "clipPath", "textPath", "foreignObject", "animateMotion", "animateTransform", "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting",
    "feDisplacementMap", "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR", "feGaussianBlur", "feImage", "feMerge", "feMergeNode", "feMorphology", "feOffset", "fePointLight",
    "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence",
];
pub fn svg_tag(tag: &str) -> &str {
    CAPITALS.iter().find(|t| t.eq_ignore_ascii_case(tag)).unwrap_or(&tag)
}

/// Whether a line break may go between the children of a layer: only between boxes, where it shows nothing.
pub(crate) fn breaks_lines(p: &Paper, id: Id) -> bool {
    let d = p.doc;
    if d.is_text_layer(id) || matches!(d.node(id).tag(), "pre" | "textarea" | "svg") {
        return false;
    }
    let mut kids = d.children(id).peekable();
    kids.peek().is_some() && kids.all(|c| d.node(c).kind() != Kind::Text) && {
        let display = p.look(id);
        let laid = display.get("display");
        // Boxes in a line have a space between them where the file has a break.
        laid.contains("flex") || laid.contains("grid") || !d.layers(id).any(|c| in_line(p, c))
    }
}
fn in_line(p: &Paper, id: Id) -> bool {
    let l = p.look(id);
    match l.get("display") {
        "" => matches!(p.doc.node(id).tag(), "a" | "span" | "b" | "i" | "em" | "strong" | "code" | "small" | "u" | "s" | "sub" | "sup" | "mark" | "label" | "button" | "input" | "select" | "textarea" | "svg" | "abbr" | "time" | "kbd") && !matches!(l.get("position"), "absolute" | "fixed"),
        d => d.starts_with("inline"),
    }
}

/// A name as a class or an id: lower case, words joined by `-`; `""` when nothing is left.
pub(crate) fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        // No more than a class people would read.
        if out.len() >= 40 {
            break;
        }
        let c = plain_letter(c);
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase())
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-')
        }
    }
    let out = out.trim_end_matches('-');
    if out.starts_with(|c: char| c.is_ascii_digit()) { format!("n{out}") } else { out.into() }
}
/// A letter without its accent.
fn plain_letter(c: char) -> char {
    match c {
        'à'..='å' | 'À'..='Å' => 'a',
        'è'..='ë' | 'È'..='Ë' => 'e',
        'ì'..='ï' | 'Ì'..='Ï' => 'i',
        'ò'..='ö' | 'Ò'..='Ö' => 'o',
        'ù'..='ü' | 'Ù'..='Ü' => 'u',
        'ç' | 'Ç' => 'c',
        'ñ' | 'Ñ' => 'n',
        c => c,
    }
}

/// A class as a selector writes it.
pub(crate) fn escape_class(name: &str) -> String {
    let mut out = String::new();
    for (i, c) in name.chars().enumerate() {
        if c.is_ascii_digit() && i == 0 {
            out.push_str(&format!("\\3{c} "))
        } else {
            if !(c.is_ascii_alphanumeric() || c == '-' || c == '_' || !c.is_ascii()) {
                out.push('\\')
            }
            out.push(c)
        }
    }
    out
}

/// Text between React tags: bare when JSX keeps every character of it, else a string in braces.
pub fn push_jsx_text(out: &mut String, s: &str) {
    if !s.contains(['{', '}', '<', '>', '&', '\n']) && s.trim() == s {
        return out.push_str(s);
    }
    out.push('{');
    out.push_str(&js_string(s));
    out.push('}')
}
/// A JavaScript string between double quotes.
pub fn js_string(s: &str) -> String {
    serde_json::Value::from(s).to_string()
}
/// `name="value"`, or `name={"value"}` when JSX would read the value otherwise between quotes.
pub fn push_jsx_attr(out: &mut String, name: &str, value: &str) {
    out.push(' ');
    out.push_str(name);
    if value.contains(['"', '&', '\n']) || value.contains('\\') && name != "className" {
        out.push_str(&format!("={{{}}}", js_string(value)))
    } else {
        out.push_str(&format!("=\"{value}\""))
    }
}

/// Every layer of an export, those left out with all they hold apart.
pub(crate) fn walk(p: &Paper, id: Id, f: &mut dyn FnMut(Id)) {
    if p.is_left_out(id) {
        return;
    }
    f(id);
    for c in p.doc.children(id) {
        walk(p, c, f)
    }
}
/// Whether a page's own sheet is under a layer.
pub(crate) fn has_own_sheet(p: &Paper, id: Id) -> bool {
    p.doc.walk(id).any(|i| p.doc.node(i).kind() == Kind::Raw && (p.doc.node(i).text().starts_with("<style") || p.doc.node(i).text().starts_with("<link")))
}
pub(crate) fn id_of<'a>(p: &Paper<'a>, id: Id) -> &'a str {
    p.doc.attr(id, name::KALKA_ID)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_become_classes() {
        assert_eq!((slug("Été / Card 2 "), slug("404"), slug("→")), ("ete-card-2".into(), "n404".into(), "".into()));
        assert_eq!((escape_class("w-1/2"), escape_class("2xl:a")), ("w-1\\/2".into(), "\\32 xl\\:a".into()));
    }
    #[test]
    fn react_keeps_every_character() {
        let mut s = String::new();
        push_jsx_text(&mut s, "a {b}");
        push_jsx_attr(&mut s, "alt", "say \"hi\"");
        assert_eq!(s, r#"{"a {b}"} alt={"say \"hi\""}"#)
    }
}
