// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer says, handed to the same layer one width down where that one still said the same.
use crate::{SOURCE, is_own};
use kalka_doc::{Before, Doc, Id, Kind, NONE, Name, decls, name, set_decl};
use kalka_parts::{is_component, is_instance};
use kalka_style::props::{self, Members};
use serde_json::Value;

/// Members that only mean something where they are: links, what a component defines, what an instance
/// changed, which its layers say too.
const OWN: [&str; 6] = [SOURCE, "instanceOverrides", "componentPropertyDefinitions", "componentPropertyReferences", "componentKey", "librarySource"];
const COMPONENT: &str = "componentId";
pub const ASSIGNED: &str = "componentPropertyAssignments";

/// Whether a member says nothing of how a layer looks at one width.
pub fn is_apart(k: &str) -> bool {
    OWN.contains(&k) || matches!(k, COMPONENT | ASSIGNED)
}

/// Whether what a layer holds is one value, as its colour is: words, a drawing. A joined shape is made of
/// layers.
pub fn is_value(d: &Doc, id: Id) -> bool {
    d.is_text_layer(id) || d.node(id).tag_name() == name::SVG && !d.is_joined(id)
}
/// The words or the drawing a node is, or is a piece of.
pub fn value_around(d: &Doc, id: Id) -> Option<Id> {
    d.up(id).filter(|p| is_value(d, *p)).last()
}

/// All a layer holds, but for the ids: equal for two that hold the same.
pub fn inside(d: &Doc, b: &Before, id: Id) -> String {
    let mut out = String::new();
    for k in b.children(d, id) {
        write(d, b, k, &mut out)
    }
    out
}
fn write(d: &Doc, b: &Before, id: Id, out: &mut String) {
    if d.node(id).kind() != Kind::Element {
        out.push('\u{1}');
        out.push_str(b.text(d, id));
        return;
    }
    out.push('\u{2}');
    out.push_str(b.tag(d, id).text());
    for (n, v) in b.attrs(d, id).into_iter().filter(|a| a.0 != name::KALKA_ID) {
        out.push('\u{3}');
        out.push_str(n.text());
        out.push('=');
        if n == name::KALKA_PROPS && v.contains(SOURCE) {
            let mut m: Members = serde_json::from_str(v).unwrap_or_default();
            m.remove(SOURCE);
            if !m.is_empty() {
                out.push_str(&props::text(m))
            }
        } else {
            out.push_str(v)
        }
    }
    for k in b.children(d, id) {
        write(d, b, k, out)
    }
    out.push('\u{4}')
}

/// Has a layer hold copies of what another holds.
pub fn refill(d: &mut Doc, from: Id, to: Id) {
    for k in d.children(to).collect::<Vec<_>>() {
        d.remove(k)
    }
    for k in d.children(from).collect::<Vec<_>>() {
        let new = d.copy(k);
        d.insert(new, to, NONE)
    }
}

pub fn put(d: &mut Doc, id: Id, n: Name, to: Option<&str>) {
    match to {
        Some(v) => d.set_attr(id, n, v),
        None => d.remove_attr(id, n),
    }
}

/// Hands on to `to` a change from `old` to `new` of an attribute of the layer it follows.
pub fn attr(d: &mut Doc, to: Id, n: Name, old: Option<&str>, new: Option<&str>) {
    let same = d.node(to).attr(n) == old;
    match n {
        name::KALKA_ID => {}
        name::KALKA_PROPS => members(d, to, old, new),
        name::STYLE => {
            let css = style(d, to, old.unwrap_or(""), new.unwrap_or(""));
            if css != d.attr(to, n) {
                d.set_css(to, &css)
            }
        }
        // There is one component, and its copy at another width is no other.
        name::KALKA_TYPE if new == Some("component") || is_instance(d, to) => {}
        name::KALKA_NAME if d.is_artboard(to) => {}
        _ => {
            if same {
                put(d, to, n, new)
            }
        }
    }
}

fn last<'a>(css: &'a str, p: &str) -> &'a str {
    decls(css).filter(|x| x.0 == p).last().map_or("", |x| x.1)
}
fn style(d: &Doc, to: Id, old: &str, new: &str) -> String {
    let own = d.attr(to, name::STYLE);
    let mut css = own.to_string();
    let gone = decls(old).filter(|x| last(new, x.0).is_empty()).map(|x| (x.0, ""));
    // What goes first: `padding` before the four that come in its place.
    // A property said twice is what it says last.
    for (p, v) in gone.chain(decls(new).map(|x| (x.0, last(new, x.0)))) {
        let was = last(old, p);
        if was != v && last(own, p) == was && !is_own(d, to, p) {
            css = set_decl(&css, p, v)
        }
    }
    css
}

fn members(d: &mut Doc, to: Id, old: Option<&str>, new: Option<&str>) {
    let [a, b]: [Members; 2] = [old, new].map(|s| s.and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default());
    let mine = props::read(d, to);
    let mut set: Vec<(&str, Option<Value>)> = vec![];
    let mut show = None;
    for k in a.keys().chain(b.keys().filter(|k| !a.contains_key(*k))) {
        let (was, now) = (a.get(k), b.get(k));
        if was == now || OWN.contains(&k.as_str()) {
            continue;
        }
        if k == COMPONENT {
            let c = now.and_then(Value::as_str).and_then(|c| d.by_kalka_id(c));
            show = c.filter(|c| was.is_some() && mine.get(k) == was && is_instance(d, to) && is_component(d, *c))
        } else if k == ASSIGNED {
            let part = |v: Option<&Value>| v.and_then(Value::as_object).cloned().unwrap_or_default();
            let (x, y, mut own) = (part(was), part(now), part(mine.get(k)));
            for (p, v) in &y {
                // `""` says that a slot is filled: what fills it says so for each width.
                if v != "" && x.get(p) == own.get(p) {
                    own.insert(p.clone(), v.clone());
                }
            }
            for p in x.iter().filter(|(p, v)| *v != "" && !y.contains_key(*p)).map(|x| x.0) {
                if own.get(p) == x.get(p) {
                    own.remove(p);
                }
            }
            set.push((k, (!own.is_empty()).then_some(Value::Object(own))))
        } else if mine.get(k) == was {
            set.push((k, now.cloned()))
        }
    }
    set.retain(|(k, v)| mine.get(*k) != v.as_ref());
    if !set.is_empty() {
        props::set(d, to, set)
    }
    if let Some(c) = show {
        kalka_parts::swap(d, to, c);
    }
}
