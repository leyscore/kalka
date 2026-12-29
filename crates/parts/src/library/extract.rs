// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components taken out of a document with all they need, to stand in another.
use crate::fields::{self, SHOWS};
use crate::overrides::LIST;
use crate::property::{ASSIGNED, DEFINED};
use crate::styles::hidden_page;
use crate::tree::{component_of, is_component, is_instance, kalka_id, set_of};
use crate::variables::css;
use kalka_doc::{Doc, Id, NONE, Name, decls, name};
use kalka_style::props;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// The props that say more than their layer's CSS does in another document.
pub(super) const LINKS: [&str; 5] = ["fillStyleId", "strokeStyleId", "textStyleId", "effectStyleId", "gridStyleId"];

/// The screen that one drawn for another width follows.
pub(super) const FOLLOWS: &str = "responsiveSource";

/// A component or a set, then those its instances show, however deep; a variant brings its set.
pub(super) fn with_used(d: &Doc, roots: &[Id]) -> Vec<Id> {
    let mut out: Vec<Id> = vec![];
    let mut seen: HashSet<Id> = roots.iter().copied().collect();
    let mut todo: std::collections::VecDeque<Id> = roots.iter().copied().collect();
    while let Some(top) = todo.pop_front() {
        // One inside another already comes with it.
        if !out.iter().any(|o| d.is_inside(top, *o)) {
            out.retain(|o| !d.is_inside(*o, top));
            out.push(top)
        }
        for i in d.walk(top).filter(|i| is_instance(d, *i)) {
            if let Some(c) = component_of(d, i).filter(|c| is_component(d, *c)) {
                let c = set_of(d, c).unwrap_or(c);
                if seen.insert(c) {
                    todo.push_back(c)
                }
            }
        }
    }
    out
}

/// A document with these components on a hidden page, and what they use. Their layers keep their ids,
/// and say by themselves what classes, styles and variables said for them.
pub(super) fn extract(d: &Doc, roots: &[Id]) -> Doc {
    let mut to = Doc::new();
    for s in d.sheets() {
        to.read_sheet(&s.file, &s.css)
    }
    let html: String = with_used(d, roots).into_iter().map(|r| d.outer_html(r)).collect();
    let page = hidden_page(&mut to, "Library definitions", "pages/library-definitions.html");
    to.read_nodes(&html, page);
    // The shapes of a drawing and the words of a text say colours too.
    let all: Vec<Id> = to.walk(page).filter(|i| *i != page && !to.node(*i).tag().is_empty()).collect();
    // All is read before anything is written: a layer takes from those around it.
    let plain: Vec<Vec<(Name, Option<String>)>> = all.iter().map(|i| plain(&to, *i)).collect();
    to.begin("Extract");
    for (id, attrs) in all.into_iter().zip(plain) {
        for (n, v) in attrs {
            match v {
                Some(v) => to.set_attr(id, n, &v),
                None => to.remove_attr(id, n),
            }
        }
        if to.attr(id, name::KALKA_PROPS).contains("StyleId") {
            props::set(&mut to, id, LINKS.map(|k| (k, None)))
        }
        if to.parent(id) == Some(page) {
            let css = fields::without(to.attr(id, name::STYLE), fields::is_place);
            // What it places inside itself is measured from it.
            to.set_attr(id, name::STYLE, &kalka_doc::set_decl(&css, "position", "relative"));
            to.remove_attr(id, name::HIDDEN)
        }
    }
    let faces = faces_used(&to, page);
    for f in to.sheets().iter().map(|s| s.file.clone()).collect::<Vec<_>>() {
        to.set_sheet(&f, "")
    }
    if !faces.is_empty() {
        to.set_sheet(FACES, &faces)
    }
    to.commit();
    to.start_history();
    to
}

/// Where a document says the files of its fonts.
const FACES: &str = "fonts/fonts.css";

/// The font faces of a document's sheets: what each says, its family and its file from the top of the document.
fn faces(d: &Doc) -> Vec<(String, String, String)> {
    let mut out = vec![];
    for s in d.sheets() {
        for part in s.css.split("@font-face").skip(1) {
            let Some(says) = part.split_once('{').and_then(|p| Some(p.1.split_once('}')?.0)) else { continue };
            let said = |n: &str| decls(says).find(|p| p.0 == n).map_or("", |p| p.1);
            let Some((before, rest)) = said("src").split_once("url(") else { continue };
            let Some((url, after)) = rest.split_once(')') else { continue };
            let url = url.trim_matches(['"', '\'', ' ']);
            if url.contains(':') {
                continue;
            }
            let file = beside(&s.file, url);
            let src = format!("{before}url(\"../{file}\"){after}");
            let lines: String = decls(says).map(|(n, v)| format!("  {n}: {};\n", if n == "src" { &src } else { v })).collect();
            out.push((format!("@font-face {{\n{lines}}}\n"), kalka_style::letters::unquoted(said("font-family")).to_lowercase(), file))
        }
    }
    out
}
/// A file named from a sheet, by its place in the document.
fn beside(sheet: &str, url: &str) -> String {
    let mut at: Vec<&str> = sheet.split('/').collect();
    at.pop();
    for part in url.split(['?', '#']).next().unwrap_or("").split('/') {
        match part {
            ".." => _ = at.pop(),
            "." | "" => {}
            p => at.push(p),
        }
    }
    at.join("/")
}
/// The faces of the families that something under `top` is written in.
fn faces_used(d: &Doc, top: Id) -> String {
    let all = faces(d);
    if all.is_empty() {
        return String::new();
    }
    let used: String = d.walk(top).filter(|i| !d.node(*i).tag().is_empty()).flat_map(|i| [d.style(i, "font-family"), d.style(i, "font"), d.attr(i, Name::of("font-family"))]).map(|f| f.to_lowercase() + "\n").collect();
    all.into_iter().filter(|f| used.contains(&f.1)).map(|f| f.0).collect()
}
/// Gives a document the faces of another that it does not have.
pub(super) fn bring_faces(to: &mut Doc, from: &Doc) {
    let there: HashSet<String> = faces(to).into_iter().map(|f| f.2).collect();
    let new: String = faces(from).into_iter().filter(|f| !there.contains(&f.2)).map(|f| f.0).collect();
    if !new.is_empty() {
        let css = to.sheets().iter().find(|s| s.file == FACES).map(|s| s.css.to_string()).unwrap_or_default();
        to.set_sheet(FACES, &(css + &new))
    }
}

/// What a layer's attributes become when no sheet is there to help.
fn plain(d: &Doc, id: Id) -> Vec<(Name, Option<String>)> {
    let own: HashSet<&str> = decls(d.attr(id, name::STYLE)).map(|p| p.0).collect();
    let mut says: Vec<String> = d.looks(id).into_iter().map(|p| p.0).collect();
    // What the layer says itself comes after its classes, as it wins over them.
    says.sort_by_key(|n| own.contains(&**n));
    let style: Vec<String> = says.iter().filter_map(|n| Some(format!("{n}: {}", solved(d, id, d.last_look(id, &[n])?.1)))).collect();
    let style = style.join("; ");
    let mut out = vec![];
    if style != d.attr(id, name::STYLE) {
        out.push((name::STYLE, (!style.is_empty()).then_some(style)))
    }
    for a in d.node(id).attrs() {
        match a.name {
            name::CLASS => out.push((a.name, None)),
            name::STYLE | name::KALKA_PROPS => {}
            // A drawing's colours are attributes.
            n if a.value.contains("var(") => out.push((n, Some(solved(d, id, &a.value)))),
            _ => {}
        }
    }
    out
}
/// A value with the variables the document has written out. One it lacks waits for the next document.
fn solved(d: &Doc, id: Id, v: &str) -> String {
    if !v.contains("var(") {
        return v.into();
    }
    let known: HashMap<&str, String> = css::uses(v).map(|n| (n, d.variable(id, n))).filter(|p| !p.1.is_empty()).collect();
    css::replace(v, &known).into_owned()
}

/// Copies a component of a document onto a page of another with what it uses, with ids of their own.
/// The component asked for comes first. For the middle of a step, or a document just made.
pub(super) fn bring(to: &mut Doc, from: &Doc, root: Id, page: Id) -> Vec<Id> {
    bring_these(to, from, &with_used(from, &[root]), page, &mut HashMap::new())
}
/// The same for some components and no others. `ids` says what is there already, and is told the rest.
pub(super) fn bring_these(to: &mut Doc, from: &Doc, tops: &[Id], page: Id, ids: &mut HashMap<String, String>) -> Vec<Id> {
    let mut out = vec![];
    for top in tops {
        let Some(new) = to.read_layers(&from.outer_html(*top)).first().copied() else { continue };
        for (a, b) in layers_in(from, *top).into_iter().zip(layers_in(to, new)) {
            let old = kalka_id(from, a);
            if old.is_empty() {
                to.remove_attr(b, name::KALKA_ID)
            } else {
                let id = to.fresh_id();
                to.set_attr(b, name::KALKA_ID, &id);
                ids.insert(old.to_string(), id);
            }
            // As written there: reading gave ids that go no further.
            let props = from.attr(a, name::KALKA_PROPS);
            if to.attr(b, name::KALKA_PROPS) != props {
                to.set_attr(b, name::KALKA_PROPS, props)
            }
        }
        out.push(new)
    }
    for new in &out {
        for id in to.walk(*new).collect::<Vec<_>>() {
            relink(to, id, ids)
        }
    }
    for new in &out {
        to.insert(*new, page, NONE)
    }
    out
}
pub(super) fn layers_in(d: &Doc, id: Id) -> Vec<Id> {
    d.walk(id).filter(|i| d.is_layer(*i)).collect()
}

/// Has a layer's props name the new layers in place of the old, by their ids.
pub fn relink(d: &mut Doc, id: Id, ids: &HashMap<String, String>) {
    if d.attr(id, name::KALKA_PROPS).is_empty() {
        return;
    }
    let mut m = props::read(d, id);
    for (k, v) in m.iter_mut() {
        match k.as_str() {
            SHOWS | LIST | FOLLOWS => rename(v, ids, k == LIST),
            // The components a property offers. Its own id is another kind of thing.
            DEFINED => {
                for p in v.as_array_mut().into_iter().flatten() {
                    for k in ["defaultValue", "preferredValues"] {
                        if let Some(v) = p.get_mut(k) {
                            rename(v, ids, false)
                        }
                    }
                }
            }
            ASSIGNED => {
                for v in v.as_object_mut().into_iter().flat_map(|m| m.values_mut()) {
                    rename(v, ids, false)
                }
            }
            _ => {}
        }
    }
    d.set_attr(id, name::KALKA_PROPS, &props::text(m))
}
fn rename(v: &mut Value, ids: &HashMap<String, String>, keys: bool) {
    match v {
        Value::String(s) => {
            if let Some(new) = ids.get(s.as_str()) {
                s.clone_from(new)
            }
        }
        Value::Array(a) => a.iter_mut().for_each(|v| rename(v, ids, keys)),
        Value::Object(m) => {
            if keys {
                *m = std::mem::take(m).into_iter().map(|(k, v)| (ids.get(&k).cloned().unwrap_or(k), v)).collect()
            }
            m.values_mut().for_each(|v| rename(v, ids, keys))
        }
        _ => {}
    }
}

/// Stands for all that a component shows and offers, with those it uses, but what they are
/// called.
pub(super) fn hash_of(d: &Doc, root: Id) -> String {
    let mut out = String::new();
    for top in with_used(d, &[root]) {
        for id in d.walk(top) {
            let n = d.node(id);
            // How deep it is tells one tree from another with the same layers.
            out.push_str(&format!("\n{} {} {}", d.up(id).take_while(|i| *i != top).count(), n.tag(), n.text()));
            let mut attrs: Vec<(&str, String)> = n.attrs().iter().filter(|a| id != top || a.name != name::KALKA_NAME).map(|a| (a.name.text(), a.value.to_string())).collect();
            for a in attrs.iter_mut().filter(|a| id == top && a.0 == name::KALKA_PROPS.text()) {
                let mut m = props::read(d, id);
                m.retain(|k, _| k != crate::tree::NOTE && !super::KEYS.contains(&k.as_str()));
                a.1 = if m.is_empty() { String::new() } else { props::text(m) }
            }
            attrs.retain(|a| !a.1.is_empty() || a.0 != name::KALKA_PROPS.text());
            attrs.sort();
            for (k, v) in attrs {
                out.push_str(&format!(" {k}={v:?}"))
            }
        }
    }
    kalka_files::sha1_hex(out.as_bytes())
}

/// The files a document needs beside it: its pictures and clips, and those of its fonts.
pub fn files(d: &Doc) -> Vec<String> {
    let mut out = pictures(d);
    for (_, _, f) in faces(d) {
        if !out.contains(&f) {
            out.push(f)
        }
    }
    out
}
/// The pictures and clips a document names.
pub fn pictures(d: &Doc) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for a in d.pages().iter().flat_map(|p| d.walk(p.body)).flat_map(|i| d.node(i).attrs()) {
        pictures_in(&a.value, &mut out)
    }
    out
}
/// The same for CSS or HTML.
pub(super) fn pictures_in(text: &str, out: &mut Vec<String>) {
    for (i, _) in text.match_indices("assets/") {
        let end = text[i..].find(['"', '\'', '(', ')', ' ', ',', ';', '?', '#', '\\', '&', '<']).map_or(text.len(), |e| i + e);
        if out.iter().all(|o| *o != text[i..end]) {
            out.push(text[i..end].into())
        }
    }
}
