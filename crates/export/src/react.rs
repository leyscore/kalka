// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers as React elements with Tailwind utilities.
use crate::links::Links;
use crate::look::Paper;
use crate::markup::*;
use crate::sheet::pad;
use crate::tailwind::utilities_of;
use crate::{Options, Root};
use kalka_doc::{Id, Kind, decls, is_void, name};

pub(crate) fn write(p: &Paper, roots: &[Root], o: &Options, page_file: &str) -> (String, Vec<crate::File>) {
    let mut links = Links::new(p.read, &crate::safe_name(&o.name), o.embed, page_file);
    // One after the other, each on its own: the reader takes the one they want.
    let all: Vec<String> = roots
        .iter()
        .map(|r| {
            let mut out = String::new();
            element(p, r.id, std::slice::from_ref(r), 0, false, &mut out, &mut links);
            out.push('\n');
            out
        })
        .collect();
    (all.join("\n"), links.files)
}

fn element(p: &Paper, id: Id, roots: &[Root], level: usize, flat: bool, out: &mut String, links: &mut Links) {
    let d = p.doc;
    let n = d.node(id);
    let drawn = p.is_in_svg(id);
    let tag = if drawn { svg_tag(n.tag()) } else { n.tag() };
    out.push('<');
    out.push_str(tag);
    let class = if drawn {
        d.attr(id, name::CLASS).into()
    } else {
        let all: Vec<String> = utilities_of(p, id, roots, true).into_iter().map(|u| u.name).collect();
        let from = links.base.clone();
        links.css(&all.join(" "), &from, "images")
    };
    if !class.is_empty() {
        push_jsx_attr(out, "className", &class)
    }
    for a in n.attrs() {
        let key = a.name.text();
        // A handler written as text is code React would not run.
        if is_ours(key) || a.name == name::CLASS || key.starts_with("on") {
            continue;
        }
        if a.name == name::STYLE {
            if drawn {
                out.push_str(&format!(" style={{{}}}", style_object(&p.worth(id, &a.value))))
            }
            continue;
        }
        let value = links.attr(n.tag(), key, &a.value);
        let key = react_name(n.tag(), plain_name(key));
        if value.is_empty() && is_flag(a.name.text()) {
            out.push(' ');
            out.push_str(&key)
        } else {
            push_jsx_attr(out, &key, &if drawn { p.worth(id, &value).into_owned() } else { value })
        }
    }
    let kids: Vec<Id> = d.children(id).filter(|c| d.node(*c).kind() != Kind::Raw && !p.is_left_out(*c)).collect();
    if n.tag() == "textarea" {
        let said = d.text_of(id);
        if !said.is_empty() {
            push_jsx_attr(out, "defaultValue", &said)
        }
    }
    if kids.is_empty() || n.tag() == "textarea" || is_void(tag) {
        return out.push_str(" />");
    }
    out.push('>');
    let lines = !flat && breaks_lines(p, id);
    for c in kids {
        if lines {
            out.push('\n');
            pad(out, level + 1)
        }
        if d.node(c).kind() == Kind::Text { push_jsx_text(out, d.node(c).text()) } else { element(p, c, roots, level + 1, !lines, out, links) }
    }
    if lines {
        out.push('\n');
        pad(out, level)
    }
    out.push_str(&format!("</{tag}>"))
}

/// Declarations as the object React takes. An object has a name once: of one said twice, such as a value and what
/// takes its place where it is understood, the last counts, as in a sheet.
pub fn style_object(css: &str) -> String {
    let one = |(n, v): (&str, &str)| format!("{}: {}", if n.starts_with("--") { js_string(n) } else { camel(n) }, js_string(v));
    let all: Vec<(&str, &str)> = decls(css).collect();
    let last = all.iter().enumerate().filter(|(n, d)| !all[n + 1..].iter().any(|o| o.0 == d.0));
    format!("{{ {} }}", last.map(|(_, d)| one(*d)).collect::<Vec<_>>().join(", "))
}

/// `fill-rule` as `fillRule`, `-webkit-x` as `WebkitX`.
pub fn camel(name: &str) -> String {
    let mut up = false;
    let mut out = String::new();
    for c in name.chars() {
        if matches!(c, '-' | ':') {
            up = true
        } else {
            out.push(if up { c.to_ascii_uppercase() } else { c });
            up = false
        }
    }
    out
}

/// The attributes of HTML made of several words, which React writes in camel case.
const CAMEL: &str = "accessKey allowFullScreen autoCapitalize autoComplete autoFocus autoPlay cellPadding cellSpacing charSet colSpan contentEditable crossOrigin dateTime encType enterKeyHint fetchPriority formAction formEncType formMethod formNoValidate formTarget frameBorder hrefLang inputMode itemProp itemScope itemType marginHeight marginWidth maxLength minLength noValidate playsInline popoverTarget popoverTargetAction readOnly referrerPolicy rowSpan spellCheck srcDoc srcLang srcSet tabIndex useMap";

/// An attribute as React spells it.
pub fn react_name(tag: &str, name: &str) -> String {
    match name {
        "for" => "htmlFor".into(),
        // What a control starts with: under its own name, React would never let it change.
        "checked" => "defaultChecked".into(),
        "value" if matches!(tag, "input" | "select") => "defaultValue".into(),
        n if n.starts_with("data-") || n.starts_with("aria-") => n.into(),
        n => CAMEL.split(' ').find(|c| c.eq_ignore_ascii_case(n)).map_or_else(|| camel(n), String::from),
    }
}
