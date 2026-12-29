// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The classes a layer takes its look from. Those a person makes are plain rules of [`SHEET`],
//! `.card { … }`; what else the sheets hold is read and left as it is.
use crate::value;
use kalka_doc::{Doc, Id, decls, name, set_decl};
use std::ops::Range;

/// Where Kalka keeps the classes of a document.
pub const SHEET: &str = "styles.css";

/// What stays a layer's own: where it stands and how large it is. A class sets the rest.
const OWN: &[&str] = &[
    "position", "inset", "left", "top", "right", "bottom", "z-index", "width", "height", "aspect-ratio", "margin", "transform", "rotate", "translate", "flex", "flex-grow", "flex-shrink",
    "flex-basis", "align-self", "justify-self", "place-self", "order", "grid-area", "grid-row", "grid-column", "visibility",
];
fn is_look(name: &str) -> bool {
    let family = ["--", "min-", "max-", "margin-", "inset-", "grid-row-", "grid-column-"];
    !OWN.contains(&name) && !family.iter().any(|f| name.starts_with(f))
}

/// The names in what someone typed, each once.
pub fn names(text: &str) -> Vec<&str> {
    let mut out: Vec<&str> = vec![];
    for w in text.split_whitespace() {
        // A dot is how a style sheet writes it.
        let w = w.strip_prefix('.').unwrap_or(w);
        if !w.is_empty() && w.len() <= 128 && !w.contains(['"', '\'', '<', '>', '=', '`', '\\']) && !out.contains(&w) {
            out.push(w)
        }
    }
    out
}

/// A rule at the top of a sheet: what is before its `{`, and what is between the braces.
struct Block {
    head: Range<usize>,
    body: Range<usize>,
}
fn blocks(css: &str) -> Vec<Block> {
    let b = css.as_bytes();
    let (mut out, mut from, mut open, mut depth, mut quote, mut i) = (vec![], 0, 0, 0, 0u8, 0);
    while i < b.len() {
        match b[i] {
            b'\\' => i += 1,
            c if quote != 0 => {
                if c == quote {
                    quote = 0
                }
            }
            c @ (b'"' | b'\'') => quote = c,
            b'/' if b.get(i + 1) == Some(&b'*') => {
                let end = css[i + 2..].find("*/").map_or(b.len(), |e| i + 2 + e + 2);
                if depth == 0 && css[from..i].trim().is_empty() {
                    from = end
                }
                i = end;
                continue;
            }
            b';' if depth == 0 => from = i + 1,
            b'{' => {
                if depth == 0 {
                    open = i
                }
                depth += 1
            }
            b'}' if depth > 0 => {
                depth -= 1;
                if depth == 0 {
                    out.push(Block { head: from..open, body: open + 1..i });
                    from = i + 1
                }
            }
            _ => {}
        }
        i += 1
    }
    out
}
/// How a style sheet writes a class; nothing for a name it would have to spell in numbers.
fn selector(name: &str) -> Option<String> {
    if name.trim_start_matches('-').starts_with(|c: char| c.is_ascii_digit()) || name.chars().all(|c| c == '-') {
        return None;
    }
    let mut out = String::from(".");
    for c in name.chars() {
        if !(c.is_alphanumeric() || matches!(c, '-' | '_')) && c.is_ascii() {
            out.push('\\')
        }
        out.push(c)
    }
    Some(out)
}
/// Whether a sheet speaks of a class, alone or in a longer selector.
fn speaks_of(css: &str, class: &str) -> bool {
    blocks(css).iter().any(|b| {
        let head = css[b.head.clone()].trim();
        if head.starts_with('@') {
            return speaks_of(&css[b.body.clone()], class);
        }
        names_class(head, class)
    })
}
fn names_class(head: &str, class: &str) -> bool {
    head.match_indices(class).any(|(i, _)| !head[i + class.len()..].starts_with(|c: char| c.is_alphanumeric() || matches!(c, '-' | '_' | '\\')))
}
/// The rules of a sheet that speak of some classes, with the queries they are in and the movements they name.
pub fn rules_of(css: &str, classes: &[&str]) -> String {
    let classes: Vec<String> = classes.iter().filter_map(|c| selector(c)).collect();
    let mut out = String::new();
    picked_rules(css, &classes, &mut out);
    if out.contains("animation") {
        let moves: String = blocks(css).iter().filter(|b| css[b.head.clone()].trim().split_once("keyframes").is_some_and(|k| k.0.starts_with('@') && value::words(&out).any(|w| w.trim_end_matches([';', ',']) == k.1.trim()))).map(|b| written(css, b)).collect();
        out.push_str(&moves)
    }
    out
}
fn written(css: &str, b: &Block) -> String {
    format!("{} {{{}}}\n", css[b.head.clone()].trim(), &css[b.body.clone()])
}
fn picked_rules(css: &str, classes: &[String], out: &mut String) {
    for b in blocks(css) {
        let head = css[b.head.clone()].trim();
        if ["@media", "@supports", "@container", "@layer"].iter().any(|a| head.starts_with(a)) {
            let mut inside = String::new();
            picked_rules(&css[b.body.clone()], classes, &mut inside);
            if !inside.is_empty() {
                out.push_str(&format!("{head} {{\n{inside}}}\n"))
            }
        } else if !head.starts_with('@') && classes.iter().any(|c| names_class(head, c)) {
            out.push_str(&written(css, &b))
        }
    }
}
/// Whether a document's sheets speak of a class.
pub fn is_known(d: &Doc, name: &str) -> bool {
    selector(name).is_some_and(|c| d.sheets().iter().any(|s| speaks_of(&s.css, &c)))
}
fn sheet(d: &Doc) -> String {
    d.sheets().iter().find(|s| s.file == SHEET).map(|s| s.css.to_string()).unwrap_or_default()
}
/// The rule that is this class and nothing more; the last one when it is written twice.
fn rule(css: &str, name: &str) -> Option<Block> {
    let class = selector(name)?;
    blocks(css).into_iter().rfind(|b| css[b.head.clone()].trim() == class)
}
fn body(style: &str) -> String {
    let lines: String = decls(style).map(|(n, v)| format!("  {n}: {v};\n")).collect();
    format!("\n{lines}")
}

/// What a layer says of its look over what its classes say; nothing for one without a class the
/// document has.
pub fn own_look(d: &Doc, id: Id) -> Vec<(String, String)> {
    let class = d.attr(id, name::CLASS);
    if !names(class).iter().any(|n| is_known(d, n)) {
        return vec![];
    }
    let given = d.given(d.node(id).tag(), class);
    decls(d.attr(id, name::STYLE)).filter(|x| is_look(x.0) && !given.contains(x)).map(|(n, v)| (n.into(), v.into())).collect()
}

/// Gives a layer its classes. One it did not have brings its look; one the document has not is made
/// with the look the layer has now. Taking one away leaves the layer as it looks.
pub fn set_classes(d: &mut Doc, id: Id, text: &str) {
    let (old, tag) = (d.attr(id, name::CLASS).to_string(), d.node(id).tag());
    let (was, now) = (names(&old), names(text));
    if was == now {
        return;
    }
    let pairs = |all: Vec<(&str, &str)>| all.into_iter().filter(|x| is_look(x.0)).map(|(n, v)| (n.to_string(), v.to_string())).collect::<Vec<_>>();
    let before = pairs(d.given(tag, &old));
    let own = d.attr(id, name::STYLE).to_string();
    let says = |n: &str| decls(&own).any(|x| x.0 == n);
    let mut look = String::new();
    for (n, v) in before.iter().filter(|x| !says(&x.0)).map(|x| (x.0.as_str(), x.1.as_str())).chain(decls(&own).filter(|x| is_look(x.0))) {
        look = set_decl(&look, n, v)
    }
    let added: Vec<&str> = now.iter().copied().filter(|n| !was.contains(n)).collect();
    let mut css = sheet(d);
    for n in &added {
        if let Some(class) = selector(n).filter(|_| !is_known(d, n)) {
            let gap = if css.trim().is_empty() { "" } else if css.ends_with('\n') { "\n" } else { "\n\n" };
            css.push_str(&format!("{gap}{class} {{{}}}\n", body(&look)))
        }
    }
    if css != sheet(d) {
        d.set_sheet(SHEET, &css)
    }
    let class = now.join(" ");
    if class.is_empty() { d.remove_attr(id, name::CLASS) } else { d.set_attr(id, name::CLASS, &class) }
    let plain = pairs(d.given(tag, ""));
    let brought: Vec<(String, String)> = pairs(d.given(tag, &added.join(" "))).into_iter().filter(|x| !plain.contains(x)).collect();
    let after = pairs(d.given(tag, &class));
    let mut change: Vec<(&str, &str)> = vec![];
    for (n, v) in &before {
        let is = after.iter().find(|x| x.0 == *n).map(|x| &x.1);
        if !says(n) && is != Some(v) && !brought.iter().any(|x| covers(&x.0, n)) {
            change.push((n, v))
        }
    }
    let covered = |n: &str| is_look(n) && brought.iter().any(|x| covers(&x.0, n));
    change.extend(decls(&own).map(|x| x.0).filter(|n| covered(n)).map(|n| (n, "")));
    d.set_styles(id, &change)
}
/// Whether saying one property says another: `padding` is `padding-left` too.
fn covers(one: &str, other: &str) -> bool {
    other.strip_prefix(one).is_some_and(|r| r.is_empty() || r.starts_with('-'))
}

/// The class that [`update_class`] changes: of those that are plain rules, the last written.
pub fn class_to_update(d: &Doc, id: Id) -> Option<String> {
    let css = sheet(d);
    let all = names(d.attr(id, name::CLASS));
    all.into_iter().filter_map(|n| Some((rule(&css, n)?.head.start, n))).max().map(|x| x.1.to_string())
}
/// Makes what a layer says of its look what its class says, for every layer that has it.
pub fn update_class(d: &mut Doc, id: Id) {
    let Some(class) = class_to_update(d, id) else { return };
    let (own, css) = (own_look(d, id), sheet(d));
    let Some(r) = rule(&css, &class).filter(|_| !own.is_empty()) else { return };
    let mut all = css[r.body.clone()].to_string();
    for (n, v) in &own {
        all = set_decl(&all, n, v)
    }
    d.set_sheet(SHEET, &format!("{}{}{}", &css[..r.body.start], body(&all), &css[r.body.end..]));
    // What another rule still has the last word on stays said by the layer.
    let given = d.given(d.node(id).tag(), d.attr(id, name::CLASS));
    let done: Vec<(&str, &str)> = own.iter().filter(|(n, v)| given.contains(&(n, v))).map(|x| (x.0.as_str(), "")).collect();
    d.set_styles(id, &done)
}
/// Changes a property where a class of the layer says it, for every layer that has that class. `false` when it is
/// said by a rule that is more than a class: that one is left as it is written.
pub fn set_in_class(d: &mut Doc, id: Id, name: &str, value: &str) -> bool {
    let css = sheet(d);
    let says = |r: &Block| decls(&css[r.body.clone()]).any(|x| x.0 == name);
    let all = names(d.attr(id, name::CLASS));
    let Some(r) = all.iter().filter_map(|n| rule(&css, n)).filter(says).max_by_key(|r| r.head.start) else { return false };
    let all = set_decl(&css[r.body.clone()], name, value);
    let new = format!("{}{}{}", &css[..r.body.start], body(&all), &css[r.body.end..]);
    d.set_sheet(SHEET, &new);
    d.given(d.node(id).tag(), d.attr(id, name::CLASS)).contains(&(name, value))
}
/// Drops what a layer says of its look, for what its classes say.
pub fn reset_look(d: &mut Doc, id: Id) {
    let own = own_look(d, id);
    d.set_styles(id, &own.iter().map(|x| (x.0.as_str(), "")).collect::<Vec<_>>())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(css: &str, html: &str) -> (Doc, Vec<Id>) {
        let mut d = Doc::new();
        d.read_sheet(SHEET, css);
        d.add_page("Page 1");
        let body = d.pages()[0].body;
        d.read_nodes(html, body);
        let all = d.layers(body).collect();
        (d, all)
    }
    fn style(d: &Doc, id: Id) -> &str {
        d.attr(id, name::STYLE)
    }

    #[test]
    fn a_new_class_has_the_look_of_its_layer() {
        let (mut d, ids) = doc("/* mine */\n.old { color: red }", "<div style=\"left: 4px; width: 10px; background-color: #fff; padding-left: 2px\"></div><p>x</p>");
        set_classes(&mut d, ids[0], ".card  md:big card");
        assert_eq!(d.attr(ids[0], name::CLASS), "card md:big");
        assert_eq!(style(&d, ids[0]), "left: 4px; width: 10px");
        assert_eq!(sheet(&d), "/* mine */\n.old { color: red }\n\n.card {\n  background-color: #fff;\n  padding-left: 2px;\n}\n\n.md\\:big {\n  background-color: #fff;\n  padding-left: 2px;\n}\n");
        set_classes(&mut d, ids[1], "card 2x");
        assert_eq!((&*d.look(ids[1], "background-color"), style(&d, ids[1])), ("#fff", ""));
        assert_eq!(d.attr(ids[1], name::CLASS), "card 2x");
        // Without it, the layer looks the same.
        set_classes(&mut d, ids[1], "");
        assert_eq!(style(&d, ids[1]), "background-color: #fff; padding-left: 2px");
        assert!(!d.has_attr(ids[1], name::CLASS));
    }

    #[test]
    fn a_class_that_is_there_brings_its_look() {
        let (mut d, ids) = doc("@media print { .far { color: red } } .big { padding: 9px; width: 5px } .big:hover { color: blue }", "<div style=\"width: 3px; padding-left: 1px; color: red\"></div>");
        let css = sheet(&d);
        set_classes(&mut d, ids[0], "big far");
        assert_eq!((sheet(&d), style(&d, ids[0])), (css, "width: 3px; color: red"));
        assert_eq!(own_look(&d, ids[0]), [("color".to_string(), "red".to_string())]);
    }

    #[test]
    fn a_class_takes_what_its_layer_says() {
        let (mut d, ids) = doc(".a { color: red; gap: 1px }\n.b { gap: 2px }\np.a { color: green }\n", "<div class=\"a b\" style=\"color: blue; gap: 3px; left: 1px\"></div><p class=\"b a\" style=\"color: blue\">x</p>");
        assert_eq!(class_to_update(&d, ids[0]).as_deref(), Some("b"));
        update_class(&mut d, ids[0]);
        assert_eq!(style(&d, ids[0]), "left: 1px");
        assert_eq!(sheet(&d), ".a { color: red; gap: 1px }\n.b {\n  gap: 3px;\n  color: blue;\n}\np.a { color: green }\n");
        update_class(&mut d, ids[1]);
        // `p.a` still says green.
        assert_eq!(style(&d, ids[1]), "color: blue");
        reset_look(&mut d, ids[1]);
        assert_eq!(&*d.look(ids[1], "color"), "green");
        d.undo();
        assert_eq!(&*d.look(ids[1], "color"), "blue");
    }

    #[test]
    fn a_property_changes_in_the_class_that_says_it() {
        let (mut d, ids) = doc(".a { color: red }\n.b { gap: 2px }\np.c { color: green }\n", "<div class=\"b a\"></div><div class=\"a\"></div><p class=\"c\">x</p>");
        assert!(set_in_class(&mut d, ids[0], "color", "#00f"));
        assert_eq!(&*d.look(ids[1], "color"), "#00f");
        assert!(!set_in_class(&mut d, ids[2], "color", "#00f"));
        assert_eq!(&*d.look(ids[2], "color"), "green");
    }

    #[test]
    fn odd_sheets_and_names_do_no_harm() {
        assert_eq!(names("a .b  a \"c\" . x=1"), ["a", "b"]);
        for css in ["", "{", "}", ".a", ".a {", ".a { b: \"}", "/* .a {", "@media { .a {", ".a{}}}.b{}", "\\"] {
            blocks(css);
            let (mut d, ids) = doc(css, "<div style=\"color: red\">é</div>");
            set_classes(&mut d, ids[0], "a é 9 -- z");
            update_class(&mut d, ids[0]);
            own_look(&d, ids[0]);
        }
    }
}
