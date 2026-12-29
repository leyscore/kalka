// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers that go from a document to another, by a copy and a paste, with what they need to look the same: the
//! components their instances show, variables, classes and pictures.
//!
//! What the other document has already is used there: a file with the same library keeps one of each, and a variable
//! of the same collection and name has the value it has there.
use super::borrow::{SOURCE, library_page, shelf_page};
use super::extract::{FOLLOWS, LINKS, bring_these, layers_in, pictures_in, relink, with_used};
use super::{borrowed, origin};
use crate::instance::name_layer;
use crate::styles::{hidden_page, style_named};
use crate::tree::{component_around, is_component, kalka_id, link, linked, own_components, set_of, type_of, word};
use crate::variables::{Collection, Variables, css, save::rewritten};
use crate::step;
use kalka_doc::{Doc, Id, Name, Sheet, decls, name};
use kalka_style::{classes, props};
use serde_json::json;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Arc;

/// What copied layers need elsewhere.
#[derive(Clone, Debug, Default)]
pub struct Luggage {
    sheets: Vec<Sheet>,
    /// Those of the variables.
    texts: Vec<(String, Arc<str>)>,
    /// The components that are used and not themselves copied, as HTML.
    used: Vec<String>,
    /// The files that all of it shows, as the document names them.
    pub files: Vec<String>,
}

/// A layer ready to be read in the document it goes to.
#[derive(Debug)]
pub struct Arrived {
    pub html: String,
    /// The component of that document it is a copy of.
    pub same: Option<Id>,
}

/// `copied` is the HTML of these layers.
pub fn pack(d: &Doc, roots: &[Id], copied: &[String]) -> Luggage {
    let mut around: Vec<Id> = vec![];
    for i in roots.iter().flat_map(|r| d.walk(*r)) {
        // The copy of an instance in a component follows that one, not the component it shows.
        if let Some(c) = linked(d, i).and_then(|s| component_around(d, s)) {
            let top = set_of(d, c).unwrap_or(c);
            if !around.contains(&top) {
                around.push(top)
            }
        }
    }
    let used: Vec<String> = with_used(d, &around).into_iter().filter(|c| !roots.iter().any(|r| d.is_inside(*c, *r))).map(|c| d.outer_html(c)).collect();
    let mut files = vec![];
    for html in used.iter().chain(copied) {
        pictures_in(html, &mut files)
    }
    Luggage { sheets: d.sheets().to_vec(), texts: d.text_files().map(|(n, t)| (n.to_string(), t.clone())).collect(), used, files }
}

impl Luggage {
    /// Calls files by other names, where theirs are those of other files.
    pub fn call(&mut self, names: &HashMap<String, String>) {
        for html in &mut self.used {
            *html = renamed(html, names)
        }
        for s in &mut self.sheets {
            s.css = renamed(&s.css, names).into()
        }
    }

    /// Brings what a document lacks of what these layers need, and gives them as they are to be read there.
    pub fn unpack(&self, to: &mut Doc, all: &[&str]) -> Vec<Arrived> {
        step(to, "Paste", |to| {
            let mut from = Doc::new();
            for s in &self.sheets {
                from.read_sheet(&s.file, &s.css)
            }
            for (n, t) in &self.texts {
                from.read_text_file(n, t)
            }
            let page = hidden_page(&mut from, "Components", "pages/components.html");
            for html in &self.used {
                from.read_nodes(html, page)
            }
            let tops: Vec<Id> = from.layers(page).collect();
            let copied: Vec<Vec<Id>> = all
                .iter()
                .enumerate()
                .map(|(i, html)| {
                    let page = hidden_page(&mut from, "Copied", &format!("pages/copied-{i}.html"));
                    from.read_nodes(html, page);
                    from.layers(page).collect()
                })
                .collect();
            from.begin("Copy");
            dress(&mut from, to);

            let mut ids: HashMap<String, String> = HashMap::new();
            let mut lacking = vec![];
            for top in tops {
                if let Some(there) = same_in(&from, top, to) {
                    pair(&from, top, to, there, &mut ids)
                } else {
                    lacking.push(top)
                }
            }
            let same: Vec<Option<Id>> = copied.iter().map(|c| c.first().filter(|r| is_component(&from, **r)).and_then(|r| same_in(&from, *r, to))).collect();
            for (roots, there) in copied.iter().zip(&same) {
                for root in roots {
                    if let Some(there) = there {
                        pair(&from, *root, to, *there, &mut ids);
                        continue;
                    }
                    // An id is only good in its own document.
                    for i in layers_in(&from, *root).into_iter().filter(|i| !kalka_id(&from, *i).is_empty()) {
                        ids.insert(kalka_id(&from, i).to_string(), to.fresh_id());
                    }
                }
            }
            // What followed a layer that is no more must not follow another of the same number.
            let lost: Vec<String> = from.pages().iter().flat_map(|p| from.walk(p.body)).filter(|i| linked(&from, *i).is_none()).filter_map(|i| Some(link(&from, i)?.into_owned())).collect();
            for l in lost {
                ids.entry(l).or_insert_with(|| to.fresh_id());
            }
            if !lacking.is_empty() {
                let page = shelf_page(to);
                for (new, old) in bring_these(to, &from, &lacking, page, &mut ids).into_iter().zip(&lacking) {
                    if origin(&from, *old).is_none() {
                        props::set(to, new, [(SOURCE, Some(json!({ "readOnly": true })))])
                    }
                }
            }
            let mut out = vec![];
            for (roots, same) in copied.iter().zip(same) {
                for i in roots.iter().flat_map(|r| from.walk(*r)).collect::<Vec<_>>() {
                    if word(&from, i, FOLLOWS).is_some_and(|f| !ids.contains_key(&*f)) {
                        props::set(&mut from, i, [(FOLLOWS, None)])
                    }
                    relink(&mut from, i, &ids);
                    if from.is_layer(i) && let Some(id) = ids.get(kalka_id(&from, i)) {
                        from.set_attr(i, name::KALKA_ID, id)
                    }
                }
                out.push(Arrived { html: roots.iter().map(|r| from.outer_html(*r)).collect(), same })
            }
            out
        })
    }
}

fn renamed(text: &str, names: &HashMap<String, String>) -> String {
    let mut out = text.to_string();
    for (old, new) in names {
        out = out.replace(old.as_str(), new)
    }
    out
}

/// Has the layers of `from` look the same with the sheets and the variables of `to`, which gets those it lacks.
fn dress(from: &mut Doc, to: &mut Doc) {
    let all: Vec<Id> = from.pages().iter().flat_map(|p| from.walk(p.body)).filter(|i| !from.node(*i).attrs().is_empty()).collect();
    // The rules of classes that nothing speaks of there.
    let mut worn: Vec<&str> = vec![];
    let mut met = HashSet::new();
    for c in all.iter().flat_map(|i| from.attr(*i, name::CLASS).split_ascii_whitespace()) {
        if met.insert(c) && !classes::is_known(to, c) {
            worn.push(c)
        }
    }
    let rules: String = if worn.is_empty() { String::new() } else { from.sheets().iter().filter(|s| s.file != crate::variables::SHEET).map(|s| classes::rules_of(&s.css, &worn)).collect() };

    // The variables that all this uses, and those that these are made of.
    let of = Variables::of(from);
    let mut used: HashSet<String> = HashSet::new();
    let mut todo: VecDeque<String> = css::uses(&rules).map(String::from).collect();
    for i in &all {
        for a in from.node(*i).attrs().iter().filter(|a| a.value.contains("var(")) {
            todo.extend(css::uses(&a.value).map(String::from))
        }
        let class = from.attr(*i, name::CLASS);
        todo.extend(from.given(from.node(*i).tag(), class).iter().flat_map(|g| css::uses(g.1)).map(String::from))
    }
    while let Some(p) = todo.pop_front() {
        if used.contains(&p) {
            continue;
        }
        if let Some(v) = of.by_prop(&p) {
            todo.extend(v.values.iter().flat_map(|v| css::uses(v)).map(String::from))
        }
        used.insert(p);
    }
    let mut wanted: Vec<Collection> = of.collections.clone();
    wanted.iter_mut().for_each(|c| c.variables.retain(|v| used.contains(&v.prop)));
    wanted.retain(|c| !c.variables.is_empty());
    let mut names: HashMap<String, String> = HashMap::new();
    if !wanted.is_empty() {
        let mut there = Variables::of(to);
        if !there.broken {
            let (came, now) = there.take_in_named(to, &wanted, true);
            if came > 0 {
                there.save(to, "Add variables");
            }
            names = now
        }
    }
    let by: HashMap<&str, String> = names.iter().map(|(k, v)| (k.as_str(), v.clone())).filter(|(k, v)| *v != format!("var({k})")).collect();
    if !rules.is_empty() {
        let was = to.sheets().iter().find(|s| s.file == classes::SHEET).map(|s| s.css.to_string()).unwrap_or_default();
        let gap = if was.is_empty() || was.ends_with('\n') { "" } else { "\n" };
        to.set_sheet(classes::SHEET, &format!("{was}{gap}{}", css::replace(&rules, &by)))
    }

    // All is read before anything is written: a layer takes from those around it.
    let mut given: HashMap<(&str, &str), Vec<(String, String)>> = HashMap::new();
    let mut new: Vec<(Id, Name, String)> = vec![];
    let page = to.pages().first().map(|p| p.body);
    for i in &all {
        let (i, tag, class) = (*i, from.node(*i).tag(), from.attr(*i, name::CLASS));
        let differs = given.entry((tag, class)).or_insert_with(|| {
            let there = to.given(tag, class);
            let here = from.given(tag, class).into_iter().map(|(n, v)| (n, css::replace(v, &by).into_owned()));
            here.filter(|(n, v)| !there.contains(&(n, v))).map(|(n, v)| (n.to_string(), v)).collect()
        });
        let style = from.attr(i, name::STYLE);
        let own: HashSet<&str> = decls(style).map(|x| x.0).collect();
        let more: String = differs.iter().filter(|x| !own.contains(&*x.0)).map(|(n, v)| format!("{n}: {v}; ")).collect();
        for a in from.node(i).attrs() {
            let more = if a.name == name::STYLE { &*more } else { "" };
            if more.is_empty() && !a.value.contains("var(") {
                continue;
            }
            // Those that are no variable of the panel are written out, unless they are the same there.
            let mut by = by.clone();
            for p in css::uses(&a.value).filter(|p| !names.contains_key(*p)) {
                let is = from.variable(i, p);
                if !is.is_empty() && page.is_none_or(|b| to.variable(b, p) != is) && !from.up(i).any(|u| !from.style(u, p).is_empty()) {
                    by.insert(p, is);
                }
            }
            let now = rewritten(a.name, &a.value, &by).unwrap_or_else(|| a.value.to_string());
            if !more.is_empty() || *now != *a.value {
                new.push((i, a.name, format!("{more}{now}")))
            }
        }
        if !more.is_empty() && !from.has_attr(i, name::STYLE) {
            new.push((i, name::STYLE, more.trim_end().trim_end_matches(';').into()))
        }
    }
    for (i, n, v) in new {
        from.set_attr(i, n, &v)
    }
    for i in all {
        if from.attr(i, name::KALKA_PROPS).contains("StyleId") {
            let m = props::read(from, i);
            let gone = LINKS.into_iter().filter(|k| m.get(*k).and_then(|v| v.as_str()).is_some_and(|s| style_named(to, s).is_none()));
            props::set(from, i, gone.map(|k| (k, None)).collect::<Vec<_>>())
        }
    }
}

/// The component of a document that one of another is there: the same of the same library, the same layer of a copy
/// of the file, or one that came before.
fn same_in(from: &Doc, top: Id, to: &Doc) -> Option<Id> {
    if let Some(o) = origin(from, top) {
        return borrowed(to).into_iter().find(|b| b.1 == o).map(|b| b.0);
    }
    let kind = type_of(from, top);
    let known = |a: Id, b: Id| type_of(to, b) == kind && to.layer_name(b) == from.layer_name(a);
    if let Some(there) = to.by_kalka_id(kalka_id(from, top)).filter(|b| known(top, *b)) {
        // Numbers go from one in every document: the layers have to be the same too.
        let mine = layers_in(from, top);
        let kept = mine.iter().filter(|i| **i == top || to.by_kalka_id(kalka_id(from, **i)).is_some_and(|b| to.is_inside(b, there) && to.layer_name(b) == from.layer_name(**i))).count();
        if kept * 2 >= mine.len() {
            return Some(there);
        }
    }
    let on_shelf = library_page(to).into_iter().flat_map(|p| to.layers(p)).filter(|i| origin(to, *i).is_none());
    let print = print_of(from, top);
    on_shelf.chain(own_components(to)).filter(|b| known(top, *b)).find(|b| print_of(to, *b) == print)
}
/// What a component looks like, whatever its layers are numbered.
fn print_of(d: &Doc, top: Id) -> Vec<(usize, String)> {
    let shown = |n: Name, v: &str| if n == name::STYLE { kalka_doc::set_decl(v, "position", "") } else { v.to_string() };
    d.walk(top)
        .map(|i| {
            let n = d.node(i);
            let mut attrs: Vec<String> = n.attrs().iter().filter(|a| !matches!(a.name, name::KALKA_ID | name::KALKA_PROPS)).map(|a| format!("{}={}", a.name.text(), shown(a.name, &a.value))).collect();
            attrs.sort();
            (d.up(i).take_while(|u| *u != top).count(), format!("{} {} {}", n.tag(), n.text(), attrs.join(" ")))
        })
        .collect()
}
/// Says which layer of a component each layer of the same one is.
fn pair(from: &Doc, top: Id, to: &mut Doc, there: Id, ids: &mut HashMap<String, String>) {
    let (mine, theirs) = (layers_in(from, top), layers_in(to, there));
    let alike = mine.len() == theirs.len() && mine.iter().zip(&theirs).all(|(a, b)| from.layer_name(*a) == to.layer_name(*b));
    for (k, i) in mine.iter().enumerate() {
        let id = kalka_id(from, *i);
        if id.is_empty() {
            continue;
        }
        let b = if alike { theirs.get(k).copied() } else { to.by_kalka_id(id).filter(|b| to.is_inside(*b, there)) };
        // A layer gets its number when something first follows it.
        if let Some(b) = b {
            name_layer(to, b)
        }
        // A layer it has no more: what followed it follows nothing.
        ids.insert(id.into(), b.map_or_else(|| format!("gone-{id}"), |b| kalka_id(to, b).to_string()));
    }
}
