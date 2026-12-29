// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Reads a page of Webflow and writes to it what a change says. Each step is found done or not in what the page holds,
//! so a writing that was cut goes on where it stopped.
use super::door::{build, touch, touch_all};
use super::page::{El, Key, Now, inline, same, short};
use crate::code::digest::xxh64;
use crate::{Mcp, Trouble, s};
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};

/// What an element made here carries until it is in its place, to be found again.
pub const MARK: &str = "data-kalka-new";

/// A key, what it was and what it becomes.
pub type Step = (Key, Json, Json);
type Aside = BTreeMap<String, String>;

/// Whoever writes to a page, or to the component whose number is given.
pub struct Hand<'h> {
    pub mcp: &'h mut Mcp,
    pub site: String,
    /// The tools want one even for a component or a class.
    pub page: String,
    pub component: Option<String>,
}
impl Hand<'_> {
    fn id(&self, element: &str) -> Json {
        json!({ "component": self.component.as_ref().unwrap_or(&self.page), "element": element })
    }
    fn with(&self, more: Vec<(&'static str, Json)>) -> Vec<(&'static str, Json)> {
        let mut out = vec![("site_id", json!(self.site)), ("page_id", json!(self.page))];
        out.extend(self.component.iter().map(|c| ("scope_component_id", json!(c))));
        out.extend(more);
        out
    }
    fn act(&mut self, action: &str, more: Vec<(&'static str, Json)>) -> Result<Json, Trouble> {
        let with = self.with(more);
        touch(self.mcp, action, &with)
    }
    fn act_all(&mut self, action: &str, each: Vec<Vec<(&'static str, Json)>>) -> Result<Vec<Json>, Trouble> {
        let each: Vec<_> = each.into_iter().map(|m| self.with(m)).collect();
        touch_all(self.mcp, action, &each).into_iter().collect()
    }
    pub fn tree(&mut self) -> Result<El, Trouble> {
        let v = self.act("get_all_elements", vec![("depth", json!(-1))])?;
        if v["id"]["element"].is_string() { Ok(El::read(&v)) } else { Err(Trouble::Refused("gone".into(), String::new())) }
    }
    /// What the tree does not say of these elements: where their words come from, how their links open.
    pub fn learn(&mut self, tree: &mut El, ids: &[String]) -> Result<(), Trouble> {
        let ids: Vec<&String> = ids.iter().filter(|i| !i.starts_with(super::page::NEW) && tree.find(i).is_some_and(|e| !inline(&e.kind) && e.shows.is_none() && e.kind != "Slot")).collect();
        let each = ids.iter().map(|i| vec![("type", json!("all_raw_settings")), ("element_id", self.id(i))]).collect();
        for (id, v) in ids.iter().zip(self.act_all("get_settings", each)?) {
            let Some(e) = tree.find_mut(id) else { continue };
            for one in v["matches"].as_array().into_iter().flatten() {
                let v = &one["value"];
                let key = s(&one["key"]);
                if v["sourceType"].is_string() {
                    e.bound.insert(key.clone(), v.clone());
                }
                match key.as_str() {
                    // One without an end cannot be given another: Webflow refuses it from then on.
                    "link" => e.link = if v["mode"] == "url" && v["to"].is_null() { Json::Null } else { v.clone() },
                    "assetId" if !v.is_object() => e.asset = s(v),
                    "altText" => e.alt = v.as_str().filter(|a| *a != "inherit").map(Into::into),
                    "source" => e.list["list"] = v["collectionId"].clone(),
                    "limit" | "sort" | "offset" | "filters" | "pagination" if e.kind == "DynamoWrapper" => e.list[key] = v.clone(),
                    _ => {}
                }
            }
        }
        Ok(())
    }
    fn set(&mut self, id: &str, settings: Vec<Json>) -> Result<(), Trouble> {
        let el = self.id(id);
        let mut one = json!({ "label": "set", "element_id": el, "settings": settings });
        if let Some(c) = &self.component {
            one["scope_component_id"] = json!(c)
        }
        self.act("set_settings", vec![("operations", json!([one]))]).map(drop)
    }
    fn link(&mut self, id: &str, v: &Json) -> Result<(), Trouble> {
        let mut l = json!({ "mode": v["mode"] });
        match v["mode"].as_str() {
            Some("page") => l["to"] = v["to"]["pageId"].clone(),
            Some("pageSection" | "popover" | "modal") => {
                let at = &v["to"]["fullElementId"];
                let of = at["component"].as_str().filter(|c| !c.is_empty()).map_or_else(|| self.id(""), |c| json!({ "component": c }));
                l["to_element_id"] = json!({ "component": of["component"], "element": at["element"] })
            }
            _ => l["to"] = v["to"].clone(),
        }
        for (theirs, ours) in [("emailSubject", "email_subject"), ("openInNewTab", "open_in_new_tab"), ("rel", "rel")] {
            if !v[theirs].is_null() {
                l[ours] = v[theirs].clone()
            }
        }
        self.set(id, vec![json!({ "key": "link", "static_link": l })])
    }
    fn picture(&mut self, id: &str, v: &Json) -> Result<(), Trouble> {
        let text = |key: &str, v: &str| if v.is_empty() && key == "assetId" { json!({ "key": key, "clear": true }) } else { json!({ "key": key, "static_text": { "value": v } }) };
        let alt = v[1].as_str().map_or_else(|| json!({ "key": "altText", "clear": true }), |a| text("altText", a));
        self.set(id, vec![text("assetId", &s(&v[0])), alt])
    }
    fn remove(&mut self, id: &str) -> Result<(), Trouble> {
        let el = self.id(id);
        match self.act("remove_element", vec![("id", el)]) {
            Err(Trouble::Refused(c, _)) if c == "gone" => Ok(()),
            r => r.map(drop),
        }
    }
    fn go(&mut self, id: &str, near: &str, how: &str) -> Result<(), Trouble> {
        let (id, near) = (self.id(id), self.id(near));
        self.act("move_element", vec![("id", id), ("anchor_element_id", near), ("creation_position", json!(how))]).map(drop)
    }
    fn styles(&mut self, id: &str, names: &Json) -> Result<(), Trouble> {
        let el = self.id(id);
        self.act("set_style", vec![("id", el), ("style_names", names.clone())]).map(drop)
    }
    fn texts(&mut self, all: Vec<(String, Option<String>)>) -> Result<(), Trouble> {
        let each = all.iter().filter_map(|(i, t)| Some(vec![("id", self.id(i)), ("text", json!(t.as_ref()?))])).collect();
        self.act_all("set_text", each)?;
        all.iter().filter(|a| a.1.is_none()).try_for_each(|(i, _)| self.remove(i))
    }
    /// Makes elements at the end of the page, and finds them there.
    fn build(&mut self, tree: &mut El, mark: &str, html: &str) -> Result<String, Trouble> {
        let mut one = json!({ "build_label": mark, "parent_element_id": self.id(&tree.id), "creation_position": "append", "html": html });
        if let Some(c) = &self.component {
            one["scope_component_id"] = json!(c)
        }
        let with = self.with(vec![]);
        build(self.mcp, &with, one)?;
        *tree = self.tree()?;
        marked(tree, mark).map(|e| e.id.clone()).ok_or_else(|| Trouble::Said("Webflow did not make the element".into()))
    }
    /// New words in an element, with new marks beside the old ones, which then go.
    fn words(&mut self, tree: &mut El, id: &str, to: &Json) -> Result<(), Trouble> {
        let mark = format!("words-{}", short(id));
        // One left by a writing that was cut.
        if let Some(old) = marked(tree, &mark).map(|e| e.id.clone()) {
            self.remove(&old)?
        }
        let mut html = format!("<p {MARK}=\"{mark}\">");
        held(&mut html, to);
        html.push_str("</p>");
        let made = self.build(tree, &mark, &html)?;
        let new = tree.find(&made).cloned().unwrap_or_default();
        self.said(&new, to)?;
        let old: Vec<String> = tree.find(id).map(|e| e.below.iter().map(|b| b.id.clone()).collect()).unwrap_or_default();
        for b in &new.below {
            self.go(&b.id, id, "append")?
        }
        for o in old {
            self.remove(&o)?
        }
        self.remove(&made)
    }
    /// Puts the texts and the links of words in elements made for them.
    fn said(&mut self, e: &El, to: &Json) -> Result<(), Trouble> {
        let Some(all) = fitted(&e.below, to) else { return Err(Trouble::Said("Webflow made other words than those asked".into())) };
        self.texts(all)?;
        let mut links = vec![];
        linked(&e.below, to, &mut links);
        for (id, l, classes) in links {
            if !l.is_null() {
                self.link(&id, &l)?
            }
            if classes != json!([]) {
                self.styles(&id, &classes)?
            }
        }
        Ok(())
    }
    /// An element as it was said, from the one just made with its markup.
    fn finish(&mut self, made: &El, to: &El) -> Result<(), Trouble> {
        if !to.classes.is_empty() {
            self.styles(&made.id, &json!(to.classes))?
        }
        if !to.link.is_null() {
            self.link(&made.id, &to.link)?
        }
        if to.kind == "Image" {
            self.picture(&made.id, &json!([to.asset, to.alt]))?
        }
        if to.hidden {
            let id = self.id(&made.id);
            self.act("set_visibility", vec![("element_id", id), ("static_value", json!(false))])?;
        }
        if to.is_words() {
            return self.said(made, &to.words());
        }
        if made.below.len() != to.below.len() {
            return Err(Trouble::Said("Webflow made another element than the one asked".into()));
        }
        made.below.iter().zip(&to.below).try_for_each(|(m, t)| self.finish(m, t))
    }
    /// Puts what an element holds in this order, moving as few as can be.
    fn order(&mut self, tree: &mut El, id: &str, to: &[String]) -> Result<(), Trouble> {
        let to: Vec<&String> = to.iter().filter(|i| tree.find(i).is_some()).collect();
        let Some(parent) = tree.find(id) else { return Ok(()) };
        let here: Vec<&String> = parent.below.iter().map(|b| &b.id).collect();
        let places: Vec<Option<usize>> = to.iter().map(|t| here.iter().position(|h| h == t)).collect();
        // The longest run that is in order already stays.
        let mut best: Vec<(usize, Option<usize>)> = vec![];
        for (i, p) in places.iter().enumerate() {
            let last = p.and_then(|p| (0..i).filter(|j| places[*j].is_some_and(|q| q < p)).max_by_key(|j| best[*j].0));
            best.push((if p.is_some() { last.map_or(1, |j| best[j].0 + 1) } else { 0 }, last))
        }
        let mut stays = BTreeSet::new();
        let mut at = (0..best.len()).filter(|i| best[*i].0 > 0).max_by_key(|i| best[*i].0);
        while let Some(i) = at {
            stays.insert(i);
            at = best[i].1
        }
        let mut before: Option<String> = None;
        for (i, t) in to.iter().map(|t| t.to_string()).collect::<Vec<_>>().into_iter().enumerate() {
            if !stays.contains(&i) {
                match &before {
                    Some(b) => self.go(&t, b, "after")?,
                    None => self.go(&t, id, "prepend")?,
                }
                if let Some(e) = tree.take(&t)
                    && let Some(p) = tree.find_mut(id)
                {
                    let n = before.as_ref().and_then(|b| p.below.iter().position(|x| x.id == *b)).map_or(0, |n| n + 1);
                    p.below.insert(n, e)
                }
            }
            before = Some(t)
        }
        Ok(())
    }

    /// Writes these, in an order where each finds what it needs. `keep` is called when something is learnt that a
    /// writing cut after it would need.
    pub fn write(&mut self, now: &mut Now, item: &str, steps: &[Step], aside: &mut Aside, keep: &mut dyn FnMut(&Aside) -> Result<(), Trouble>) -> Result<(), Trouble> {
        let blank = El::default();
        let mut tree = now.trees.get(item).cloned().unwrap_or(blank);
        let mut steps: Vec<&Step> = steps.iter().collect();
        // What is no longer wanted goes last: elements still use it.
        let ends = |s: &Step| match &s.0 {
            Key::New(_) if s.2.is_null() => 1,
            Key::Look(..) if s.2.is_null() => 2,
            Key::Class(_) if s.2 != true => 3,
            _ => 0,
        };
        steps.sort_by_key(|s| (ends(s), s.0.clone()));
        let gone: BTreeSet<&Vec<String>> = steps.iter().filter_map(|s| if let (Key::Class(p), false) = (&s.0, s.2 == true) { Some(p) } else { None }).collect();
        // The properties of a class for one width and one state are written together.
        let mut looks: Vec<(&Vec<String>, &String, &String, Vec<Json>, Vec<Json>)> = vec![];
        for (k, _, to) in &steps {
            if let Key::Look(path, (w, p, n)) = k
                && !gone.contains(path)
            {
                let i = looks.iter().position(|l| (l.0, l.1, l.2) == (path, w, p)).unwrap_or_else(|| {
                    looks.push((path, w, p, vec![], vec![]));
                    looks.len() - 1
                });
                match to.as_str() {
                    Some(v) => looks[i].3.push(json!({ "property_name": n, "property_value": v })),
                    None => looks[i].4.push(json!(n)),
                }
            }
        }
        let up = |path: &[String]| json!(path[..path.len().saturating_sub(1)]);
        let mut looked = false;
        // Those that only change texts are written together: Webflow counts the questions.
        let mut texts = vec![];
        for (k, _, to) in steps {
            if !matches!(k, Key::Words(_)) && !texts.is_empty() {
                self.texts(std::mem::take(&mut texts))?
            }
            // All the classes are there once another kind of step comes.
            if !looked && !matches!(k, Key::Color(_) | Key::Class(_)) {
                looked = true;
                let each = looks
                    .iter()
                    .map(|(path, w, p, set, unset)| {
                        let mut a = vec![("style_name", json!(path.last())), ("breakpoint_id", json!(if *w == "base" { "main" } else { w })), ("pseudo", json!(p))];
                        if path.len() > 1 {
                            a.push(("parent_style_names", up(path)))
                        }
                        if !set.is_empty() {
                            a.push(("properties", json!(set)))
                        }
                        if !unset.is_empty() {
                            a.push(("remove_properties", json!(unset)))
                        }
                        a
                    })
                    .collect();
                self.act_all("update_style", each)?;
            }
            let el = k.element().map(|i| real(aside, i)).unwrap_or_default();
            match k {
                Key::Color(id) => {
                    let of = now.vars.iter().find(|v| v.id == *id).map(|v| v.of.clone()).unwrap_or_default();
                    self.act("update_color_variable", vec![("variable_collection_id", json!(of)), ("variable_id", json!(id)), ("value", json!({ "static_value": to }))])?;
                }
                Key::Class(path) if to == true => {
                    let mut a = vec![("name", json!(path.last())), ("properties", json!([]))];
                    if path.len() > 1 {
                        a.push(("parent_style_names", up(path)))
                    }
                    self.act("create_style", a)?;
                }
                Key::Class(path) => {
                    // Someone gave it to another element since.
                    if now.trees.iter().any(|(i, t)| (if i == item { &tree } else { t }).all().iter().any(|e| e.classes.starts_with(path))) {
                        continue;
                    }
                    let mut a = vec![("style_name", json!(path.last()))];
                    if path.len() > 1 {
                        a.push(("parent_style_names", up(path)))
                    }
                    self.act("remove_style", a)?;
                }
                Key::Look(..) => {}
                Key::New(id) if to.is_null() => {
                    // Made, and nobody heard of it.
                    let el = if tree.find(&el).is_some() { el } else { marked(&tree, id).map_or(el, |e| e.id.clone()) };
                    self.remove(&el)?;
                    tree.take(&el);
                    aside.remove(&named(id));
                }
                Key::New(id) => {
                    let spec = El::from_kept(to);
                    let made = match marked(&tree, id) {
                        Some(e) => e.id.clone(),
                        None => {
                            let mut html = String::new();
                            markup(&mut html, now, &spec, Some(id));
                            self.build(&mut tree, id, &html)?
                        }
                    };
                    let made = tree.find(&made).cloned().unwrap_or_default();
                    numbers(&made, &spec, aside);
                    keep(aside)?;
                    self.finish(&made, &spec)?;
                }
                Key::Inside(_) => {
                    let all: Vec<String> = to.as_array().into_iter().flatten().map(|i| real(aside, &s(i))).collect();
                    self.order(&mut tree, &el, &all)?
                }
                Key::Classes(_) => {
                    self.styles(&el, to)?;
                    if let Some(e) = tree.find_mut(&el) {
                        e.classes = to.as_array().into_iter().flatten().map(s).collect()
                    }
                }
                Key::Words(_) => match tree.find(&el).map(|e| fitted(&e.below, to)) {
                    Some(Some(all)) => texts.extend(all),
                    Some(None) => self.words(&mut tree, &el, to)?,
                    None => {}
                },
                Key::Shows(_) => {
                    let one = if to["list"].is_string() { json!({ "key": "text", "binding": { "source_type": "cms", "collection_id": to["list"], "field_id": to["field"] } }) } else { json!({ "key": "text", "static_text": { "value": to["text"] } }) };
                    self.set(&el, vec![one])?
                }
                Key::Link(_) => {
                    if !to.is_null() {
                        self.link(&el, to)?
                    }
                }
                Key::Picture(_) => self.picture(&el, to)?,
                Key::Many(_) => self.set(&el, vec![json!({ "key": "limit", "static_number": { "value": to } })])?,
                Key::Hidden(_) => {
                    let id = self.id(&el);
                    self.act("set_visibility", vec![("element_id", id), ("static_value", json!(to != true))])?;
                }
            }
        }
        self.texts(texts)
    }
    /// Takes the marks away from the elements that are now in their places, and what a writing that was cut left.
    pub fn tidy(&mut self, tree: &El, all: &[&str], touched: &BTreeSet<String>) -> Result<(), Trouble> {
        for i in touched {
            if let Some(old) = marked(tree, &format!("words-{}", short(i))) {
                self.remove(&old.id)?
            }
        }
        let ids: Vec<String> = all.iter().filter_map(|m| marked(tree, m)).map(|e| e.id.clone()).collect();
        let each = ids.iter().map(|i| vec![("id", self.id(i)), ("attribute_names", json!([MARK]))]).collect();
        self.act_all("remove_attribute", each).map(drop)
    }
}
pub fn marked<'e>(tree: &'e El, mark: &str) -> Option<&'e El> {
    tree.all().into_iter().find(|e| e.attrs.iter().any(|a| a.0 == MARK && a.1 == mark))
}
fn named(id: &str) -> String {
    format!("id:{id}")
}
/// The number Webflow gave an element made here, or its own.
pub fn real(aside: &Aside, id: &str) -> String {
    aside.get(&named(id)).cloned().unwrap_or_else(|| id.into())
}
fn numbers(made: &El, spec: &El, aside: &mut Aside) {
    aside.insert(named(&spec.id), made.id.clone());
    if !spec.is_words() {
        made.below.iter().zip(&spec.below).for_each(|(m, s)| numbers(m, s, aside))
    }
}
/// Where each text of these words goes among the texts there are, when the marks are the same; nothing for those that
/// are too many.
fn fitted(there: &[El], to: &Json) -> Option<Vec<(String, Option<String>)>> {
    fn of(there: &[El], to: &Json, out: &mut Vec<(String, Option<String>)>) -> Option<()> {
        let mut to = to.as_array()?.iter().peekable();
        let mut i = 0;
        while i < there.len() || to.peek().is_some() {
            let run = there[i..].iter().take_while(|e| e.kind == "String").count();
            let text = to.next_if(|t| t.is_string()).map(s).unwrap_or_default();
            if run == 0 && !text.is_empty() {
                return None;
            }
            // Webflow can hold a text in several: the first takes it all. One that says nothing beside others goes, for it
            // can be what a writing that was cut left; alone it stays, to take words again.
            let bare = text.is_empty() && there.len() > run;
            for (n, e) in there[i..i + run].iter().enumerate() {
                if n > 0 || bare {
                    out.push((e.id.clone(), None))
                } else if e.text != text {
                    out.push((e.id.clone(), Some(text.clone())))
                }
            }
            i += run;
            let Some(e) = there.get(i) else {
                if to.peek().is_some() {
                    return None;
                }
                break;
            };
            let t = to.next()?;
            if t[0] != *e.kind || t[1] != json!(e.classes) && !e.classes.is_empty() {
                return None;
            }
            of(&e.below, &t[3], out)?;
            i += 1
        }
        Some(())
    }
    let mut out = vec![];
    of(there, to, &mut out).map(|()| out)
}
fn linked(there: &[El], to: &Json, out: &mut Vec<(String, Json, Json)>) {
    let marks = to.as_array().into_iter().flatten().filter(|t| t.is_array());
    for (e, t) in there.iter().filter(|e| e.kind != "String").zip(marks) {
        out.push((e.id.clone(), t[2].clone(), t[1].clone()));
        linked(&e.below, &t[3], out)
    }
}
/// The marks of some words, each text held by one letter: Webflow trims what it reads.
fn held(out: &mut String, w: &Json) {
    for one in w.as_array().into_iter().flatten() {
        let tag = match one[0].as_str() {
            None => {
                out.push('x');
                continue;
            }
            Some("") => {
                out.push_str("<br>");
                continue;
            }
            Some("Strong") => "strong",
            Some("Emphasized") => "em",
            Some("Superscript") => "sup",
            Some("Subscript") => "sub",
            Some("Link") => "a",
            _ => "span",
        };
        out.push_str(&if tag == "a" { "<a href=\"#\">".to_string() } else { format!("<{tag}>") });
        held(out, &one[3]);
        out.push_str(&format!("</{tag}>"))
    }
}
fn markup(out: &mut String, now: &Now, e: &El, mark: Option<&str>) {
    let tag = match e.kind.as_str() {
        "Paragraph" => "p",
        "Link" => "a",
        "Image" => "img",
        "ListItem" => "li",
        "Blockquote" => "blockquote",
        "List" if e.tag.is_empty() => "ul",
        _ if e.tag.is_empty() => "div",
        _ => e.tag.as_str(),
    };
    out.push_str(&format!("<{tag}"));
    let mut say = |n: &str, v: &str| {
        out.push_str(&format!(" {n}=\""));
        kalka_doc::escape_attr(out, v);
        out.push('"')
    };
    if let Some(m) = mark {
        say(MARK, m)
    }
    for (n, v) in e.attrs.iter().filter(|a| !matches!(a.0.as_str(), "id" | "href" | "class" | "src" | "alt" | "style") && a.0 != MARK) {
        say(n, v)
    }
    match tag {
        "a" => say("href", "#"),
        "img" => {
            say("src", now.assets.get(&e.asset).map_or("", String::as_str));
            say("alt", e.alt.as_deref().unwrap_or_default())
        }
        _ => {}
    }
    out.push('>');
    if tag == "img" {
        return;
    }
    if e.is_words() { held(out, &e.words()) } else { e.below.iter().for_each(|b| markup(out, now, b, None)) }
    out.push_str(&format!("</{tag}>"))
}

/// What is still to be written for these, on what the page holds now. `going`: a writing of this change was cut.
pub fn left(now: &Now, item: &str, steps: &[Step], aside: &Aside, going: bool, over: bool) -> Result<Vec<Step>, Trouble> {
    let no = |w: &str| Err(Trouble::Refused(w.into(), String::new()));
    let mut out = vec![];
    for (k, from, to) in steps {
        if let Key::New(id) = k {
            let there = now.trees.get(item).and_then(|t| t.find(&real(aside, id)));
            let mark = now.trees.get(item).and_then(|t| marked(t, id));
            let done = if to.is_null() { there.is_none() && mark.is_none() } else { there.is_some() && mark.is_none() };
            if done {
                continue;
            }
            // Taking away one that someone worked on since would lose it.
            if to.is_null() && !over && !going && there.is_some_and(|e| aside.get(&format!("shape:{id}")).is_some_and(|s| *s != e.shape())) {
                return no("conflict");
            }
            out.push((k.clone(), from.clone(), to.clone()));
            continue;
        }
        let Some(cur) = now.get(item, &swapped(k, aside)) else {
            // What it is about was taken away at Webflow.
            if over {
                continue;
            }
            return no("conflict");
        };
        let same = |a: &Json, b: &Json| match k {
            Key::Inside(_) => {
                let known: Vec<String> = [from, to].iter().flat_map(|v| v.as_array().into_iter().flatten()).map(|i| real(aside, &s(i))).collect();
                let of = |v: &Json| v.as_array().into_iter().flatten().map(|i| real(aside, &s(i))).filter(|i| known.contains(i)).collect::<Vec<_>>();
                of(a) == of(b)
            }
            _ => same(k, a, b),
        };
        if same(&cur, to) {
            continue;
        }
        // Words are written in several steps, and what is moved leaves its place before the rest is done.
        let part = going && matches!(k, Key::Words(_) | Key::Inside(_));
        if !over && !part && !same(&cur, from) {
            return no("conflict");
        }
        out.push((k.clone(), from.clone(), to.clone()))
    }
    Ok(out)
}
/// The same key for an element by its number at Webflow.
fn swapped(k: &Key, aside: &Aside) -> Key {
    match k {
        Key::Inside(e) => Key::Inside(real(aside, e)),
        k => k.clone(),
    }
}
/// The state of all that these steps do not touch: whether someone else wrote there meanwhile.
pub fn rest(now: &Now, item: &str, steps: &[Step], aside: &Aside) -> String {
    let mut out = String::new();
    let mut looks = BTreeSet::new();
    let mut made = BTreeSet::new();
    let mut touched: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut news: BTreeSet<String> = BTreeSet::new();
    for (k, ..) in steps {
        match k {
            Key::Look(p, at) => {
                looks.insert((p, at));
            }
            Key::Class(p) => {
                made.insert(p);
            }
            Key::New(id) => {
                news.insert(id.clone());
                news.insert(real(aside, id));
            }
            Key::Color(id) => {
                touched.entry(id.clone()).or_default().push(0);
            }
            k => {
                let n = match k {
                    Key::Inside(_) => 1,
                    Key::Classes(_) => 2,
                    Key::Words(_) | Key::Shows(_) => 3,
                    Key::Link(_) => 4,
                    Key::Picture(_) => 5,
                    Key::Many(_) => 6,
                    _ => 7,
                };
                touched.entry(real(aside, k.element().unwrap_or_default())).or_default().push(n)
            }
        }
    }
    for c in now.classes.iter().filter(|c| !made.contains(&c.path)) {
        for (at, v) in c.says.iter().filter(|s| !looks.contains(&(&c.path, s.0))) {
            out.push_str(&format!("{:?}{at:?}{v}\n", c.path))
        }
    }
    for v in now.vars.iter().filter(|v| !touched.contains_key(&v.id)) {
        out.push_str(&format!("{}={}\n", v.id, v.value))
    }
    fn walk(e: &El, touched: &BTreeMap<String, Vec<u8>>, news: &BTreeSet<String>, out: &mut Vec<String>) {
        // What is made here, or is being made, is ours.
        if news.contains(&e.id) || e.attrs.iter().any(|a| a.0 == MARK) {
            return;
        }
        let none = vec![];
        let t = touched.get(&e.id).unwrap_or(&none);
        let has = |n: u8| t.contains(&n);
        let classes = if has(2) { &vec![] } else { &e.classes };
        let link = if has(4) { &Json::Null } else { &e.link };
        out.push(format!("{} {} {classes:?} {:?} {} {} {:?} {}", e.id, e.tag, e.text, super::page::shown_link(link), if has(5) { "" } else { &e.asset }, if has(5) { &None } else { &e.alt }, if has(7) { false } else { e.hidden }));
        if !has(3) {
            e.below.iter().for_each(|b| walk(b, touched, news, out))
        }
    }
    if let Some(t) = now.trees.get(item) {
        let mut all = vec![];
        walk(t, &touched, &news, &mut all);
        // Their order is not said: some were moved here.
        all.sort();
        out.push_str(&all.join("\n"))
    }
    xxh64(out.as_bytes())
}
