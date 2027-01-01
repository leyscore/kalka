// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Puts a file in the one form the reader knows. pen.dev has changed its format several times: its layers
//! are in pages now, strokes say their width beside them, a component may have variants, and a file may
//! use those of another. Also has every component be a layer that can hold others, which is what they are
//! in Kalka: one made out of another component becomes a whole layer.
use crate::shape::is_drawn;
use crate::{DEEPEST, Get, MOST_LAYERS, css::is_words, each, or, word};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

pub struct Ready {
    /// Each page's name and layers.
    pub pages: Vec<(String, Vec<Value>)>,
    pub variables: Map<String, Value>,
    pub themes: Map<String, Value>,
    /// The ids of the layers that hold the variants of a component.
    pub sets: Vec<String>,
    /// The frames components offer to fill, and the components each is for.
    pub slots: Vec<(String, Vec<String>)>,
}

/// What stands between the id of a layer made out of another component and the one it has there.
const OF: char = '~';
/// Whether an id is the one a path has for a layer, itself or as another component's copy has it.
pub fn is_step(id: &str, step: &str) -> bool {
    id.strip_suffix(step).is_some_and(|before| before.is_empty() || before.ends_with(OF))
}

/// Files of the former Kalka may say what an instance changes as a list of pairs, under `$$map`.
fn unpaired(v: &mut Value) {
    if let Some(pairs) = v.get_mut("$$map").map(Value::take) {
        let Value::Array(pairs) = pairs else { return };
        *v = Value::Object(pairs.into_iter().filter_map(|mut p| Some((p.get(0)?.as_str()?.to_string(), p.get_mut(1)?.take()))).collect())
    }
    match v {
        Value::Object(o) => o.values_mut().for_each(unpaired),
        Value::Array(l) => l.iter_mut().for_each(unpaired),
        _ => {}
    }
}

/// None for a file with no list of layers.
pub fn ready(mut all: Value, get: Get) -> Option<Ready> {
    unpaired(&mut all);
    let map = |v: &mut Value| if let Value::Object(m) = v.take() { m } else { Map::new() };
    let mut pages = pages_of(all["children"].take())?;
    let (mut variables, mut themes) = (map(&mut all["variables"]), map(&mut all["themes"]));
    for (alias, file) in all["imports"].as_object().into_iter().flatten() {
        let Some(mut other) = file.as_str().and_then(get).and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
        let known: HashSet<String> = other["variables"].as_object().into_iter().flatten().map(|v| v.0.clone()).collect();
        let folder = file.as_str().and_then(|f| f.rsplit_once('/')).map_or("", |f| f.0);
        call(&mut other["children"], alias, folder, &known);
        call(&mut other["variables"], alias, folder, &known);
        variables.extend(map(&mut other["variables"]).into_iter().map(|(k, v)| (format!("{alias}:{k}"), v)));
        for (k, v) in map(&mut other["themes"]) {
            themes.entry(k).or_insert(v);
        }
        let its = pages_of(other["children"].take()).unwrap_or_default();
        let one = its.len() == 1;
        pages.extend(its.into_iter().map(|(name, kids)| (if one { alias.clone() } else { format!("{alias} {name}") }, kids)))
    }
    let mut m = Maker { by: HashMap::new(), left: MOST_LAYERS, sets: vec![], slots: vec![] };
    let mut todo: Vec<&Value> = pages.iter().flat_map(|p| &p.1).collect();
    while let Some(n) = todo.pop() {
        if !word(n, "id").is_empty() && !word(n, "type").is_empty() {
            m.by.insert(word(n, "id"), n);
        }
        todo.extend(each(&n["children"]));
        // What an instance puts in its component is a layer like the others.
        todo.extend(n["descendants"].as_object().into_iter().flatten().map(|d| d.1))
    }
    let made = pages.iter().map(|(name, kids)| (name.clone(), kids.iter().map(|k| m.make(k, 0)).collect())).collect();
    Some(Ready { pages: made, variables, themes, sets: m.sets, slots: m.slots })
}

/// Older files have their layers in no page.
fn pages_of(children: Value) -> Option<Vec<(String, Vec<Value>)>> {
    let Value::Array(all) = children else { return None };
    let (mut pages, mut loose) = (vec![], vec![]);
    for mut n in all {
        if word(&n, "type") != "page" {
            loose.push(n);
            continue;
        }
        let kids = if let Value::Array(a) = n["children"].take() { a } else { vec![] };
        pages.push((or(word(&n, "name"), &format!("Page {}", pages.len() + 1)).to_string(), kids))
    }
    if !loose.is_empty() || pages.is_empty() {
        pages.insert(0, ("Page 1".into(), loose))
    }
    Some(pages)
}

/// Has what a used file says go by the name it is used under.
fn call(v: &mut Value, alias: &str, folder: &str, known: &HashSet<String>) {
    match v {
        Value::Array(a) => a.iter_mut().for_each(|x| call(x, alias, folder, known)),
        Value::String(s) if s.strip_prefix('$').is_some_and(|n| known.contains(n)) => s.insert_str(1, &format!("{alias}:")),
        Value::Object(o) => {
            for key in ["id", "ref"] {
                if let Some(Value::String(s)) = o.get_mut(key) {
                    s.insert_str(0, &format!("{alias}:"))
                }
            }
            if o.get("type").is_some_and(|t| t == "image")
                && !folder.is_empty()
                && let Some(Value::String(s)) = o.get_mut("url")
            {
                *s = format!("{folder}/{s}")
            }
            if let Some(Value::Object(d)) = o.get_mut("descendants") {
                let paths = std::mem::take(d).into_iter();
                d.extend(paths.map(|(p, x)| (p.split('/').map(|s| format!("{alias}:{s}")).collect::<Vec<_>>().join("/"), x)))
            }
            o.values_mut().for_each(|x| call(x, alias, folder, known))
        }
        _ => {}
    }
}

const LINE: [&str; 6] = ["stroke", "strokeWidth", "strokeAlignment", "strokeLinejoin", "strokeLinecap", "strokeDash"];

struct Maker<'a> {
    by: HashMap<&'a str, &'a Value>,
    /// How many layers may still be copied.
    left: usize,
    sets: Vec<String>,
    slots: Vec<(String, Vec<String>)>,
}

impl<'a> Maker<'a> {
    /// The component a `ref` shows: of one with variants, that whose values it asks for.
    fn shown(&self, n: &Value) -> Option<&'a Value> {
        let t = *self.by.get(word(n, "ref"))?;
        if word(t, "type") != "variants" {
            return Some(t);
        }
        let all = variants_of(t);
        let asked: Vec<(&String, &Value)> = t["reusable"].as_object()?.iter().map(|(axis, values)| (axis, if n["variant"][axis].is_string() { &n["variant"][axis] } else { &values[0] })).collect();
        let fits = |v: &&&Value| asked.iter().all(|(axis, value)| v["reusable"][*axis].is_null() || v["reusable"][*axis] == **value);
        all.iter().find(fits).or(all.first()).copied()
    }

    /// Whether Kalka can have this as a component: not words, nor a drawing.
    fn holds(&self, t: &Value) -> bool {
        let mut t = t;
        for _ in 0..DEEPEST {
            if word(t, "type") != "ref" {
                return !is_words(word(t, "type")) && word(t, "type") != "icon" && !is_drawn(t);
            }
            match self.shown(t) {
                Some(of) => t = of,
                None => break,
            }
        }
        false
    }

    /// Whether a `ref` puts something else in the place of a layer of its component. An instance of Kalka
    /// has the layers of its component: only an instance in it can show another component instead.
    fn is_rebuilt(&self, n: &Value) -> bool {
        n["descendants"].as_object().into_iter().flatten().any(|(path, to)| {
            let Some(was) = path.rsplit('/').next().and_then(|id| self.by.get(id)).filter(|was| !std::ptr::eq(**was, to) && !word(to, "type").is_empty()) else { return false };
            let swaps = [was, to].iter().all(|x| word(x, "type") == "ref" && self.shown(x).is_some_and(|t| self.holds(t)));
            !swaps || to["descendants"].as_object().into_iter().flatten().any(|c| c.1["children"].is_array() || !word(c.1, "type").is_empty())
        })
    }

    fn make(&mut self, n: &Value, depth: usize) -> Value {
        if depth > DEEPEST {
            return Value::Null;
        }
        let kind = word(n, "type");
        if kind == "ref"
            && let Some(t) = self.shown(n)
            && (is_reusable(n) || !self.holds(t) || self.is_rebuilt(n) || !each(&n["children"]).is_empty())
            && let Some(whole) = self.whole(n, 0)
        {
            return self.make(&whole, depth);
        }
        let Some(from) = n.as_object() else { return n.clone() };
        let mut o: Map<String, Value> = from.iter().filter(|(k, _)| !matches!(k.as_str(), "children" | "descendants")).map(|(k, v)| (k.clone(), v.clone())).collect();
        if let Some(kids) = n["children"].as_array() {
            o.insert("children".into(), kids.iter().map(|k| self.make(k, depth + 1)).collect());
        }
        if o.get("reusable").is_some_and(Value::is_object) {
            o.insert("reusable".into(), true.into());
        }
        if let Some(preferred) = n["slot"].as_array() {
            self.slots.push((word(n, "id").into(), preferred.iter().filter_map(Value::as_str).map(String::from).collect()))
        }
        match kind {
            "ref" => {
                if let Some(t) = self.shown(n) {
                    o.insert("ref".into(), t["id"].clone());
                }
                let changes = n["descendants"].as_object().into_iter().flatten().map(|(path, to)| (path.clone(), self.change(path, to, depth))).collect();
                o.insert("descendants".into(), Value::Object(changes));
            }
            "variants" => {
                self.sets.push(word(n, "id").into());
                o.insert("type".into(), "frame".into());
                o.remove("reusable");
                for (k, was) in o.get_mut("children").and_then(Value::as_array_mut).into_iter().flatten().zip(each(&n["children"])) {
                    if let Some(name) = spelled(&n["reusable"], &was["reusable"]) {
                        k["name"] = name.into()
                    }
                }
            }
            _ => {}
        }
        self.settle(&mut o, if kind == "ref" { self.shown(n) } else { None });
        Value::Object(o)
    }

    /// What a `ref` changes in a layer of its component, or puts in its place.
    fn change(&mut self, path: &str, to: &Value, depth: usize) -> Value {
        if !word(to, "type").is_empty() {
            return self.make(to, depth + 1);
        }
        let Some(from) = to.as_object() else { return to.clone() };
        let mut o = from.clone();
        if let Some(kids) = to["children"].as_array() {
            o.insert("children".into(), kids.iter().map(|k| self.make(k, depth + 1)).collect());
        }
        let last = path.rsplit('/').next().and_then(|id| self.by.get(id)).copied();
        self.settle(&mut o, last);
        Value::Object(o)
    }

    /// Says strokes and icons the way they were first said. What changes only a part of a stroke has the
    /// rest from `base`, the layer it changes.
    fn settle(&self, o: &mut Map<String, Value>, base: Option<&Value>) {
        for (now, then) in [("library", "iconFontFamily"), ("icon", "iconFontName")] {
            if let Some(v) = o.remove(now) {
                o.insert(then.into(), v);
            }
        }
        if o.get("type").is_some_and(|t| t == "icon") {
            o.insert("type".into(), "icon_font".into());
            o.entry("iconFontFamily").or_insert("Material Symbols Rounded".into());
        }
        // An icon has its name in a set: what changes one of them says both.
        let halves = ["iconFontFamily", "iconFontName"].map(|k| o.contains_key(k));
        if halves[0] != halves[1] {
            let (now, then) = if halves[0] { ("icon", "iconFontName") } else { ("library", "iconFontFamily") };
            if let Some(v) = base.and_then(|b| self.said(b, now).or_else(|| self.said(b, then))) {
                o.insert(then.into(), v);
            }
        }
        let old = o.get("stroke").is_some_and(|s| s.is_object() && s["type"].is_null());
        if old || !LINE.iter().any(|k| o.contains_key(*k)) {
            return;
        }
        let part = |k: &str| o.get(k).cloned().or_else(|| self.said(base?, k)).unwrap_or(Value::Null);
        let [fill, thickness, side, join, cap, dash] = LINE.map(part);
        for k in LINE {
            o.remove(k);
        }
        if !fill.is_null() && !thickness.is_null() {
            let align = match side.as_str() {
                Some("inner") => "inside",
                Some("outer") => "outside",
                _ => "center",
            };
            o.insert("stroke".into(), serde_json::json!({ "fill": fill, "thickness": thickness, "align": align, "join": join, "cap": cap, "dashPattern": dash }));
        }
    }
    /// What a layer says, itself or through the components it shows.
    fn said(&self, n: &Value, key: &str) -> Option<Value> {
        let mut n = n;
        for _ in 0..DEEPEST {
            if !n[key].is_null() {
                return Some(n[key].clone());
            }
            n = self.shown(n)?
        }
        None
    }

    /// A `ref` as the layers it shows, with all it changes.
    fn whole(&mut self, n: &Value, depth: usize) -> Option<Value> {
        let t = self.shown(n)?;
        let mut new = if word(t, "type") == "ref" {
            if depth >= DEEPEST {
                return None;
            }
            self.whole(t, depth + 1)?
        } else {
            t.clone()
        };
        let me = word(n, "id");
        if !self.name(&mut new, me) {
            return None;
        }
        let o = new.as_object_mut()?;
        for k in ["reusable", "context", "x", "y"] {
            o.remove(k);
        }
        o.extend(n.as_object()?.iter().filter(|(k, _)| !matches!(k.as_str(), "type" | "ref" | "variant" | "descendants")).map(|(k, v)| (k.clone(), v.clone())));
        for (path, to) in n["descendants"].as_object().into_iter().flatten() {
            if !apply(&mut new, path, to)
                && !path.contains('/')
                && !word(to, "type").is_empty()
                && let Some(kids) = new["children"].as_array_mut()
            {
                kids.push(to.clone())
            }
        }
        Some(new)
    }
    /// Gives copied layers ids of their own; false when there are too many.
    fn name(&mut self, new: &mut Value, me: &str) -> bool {
        let Some(kids) = new.get_mut("children").and_then(Value::as_array_mut) else { return true };
        if self.left < kids.len() {
            return false;
        }
        self.left -= kids.len();
        kids.iter_mut().all(|k| {
            if let Some(Value::String(id)) = k.get_mut("id") {
                id.insert_str(0, &format!("{me}{OF}"))
            }
            self.name(k, me)
        })
    }
}

fn is_reusable(n: &Value) -> bool {
    n["reusable"] == true || n["reusable"].is_object()
}

/// The variants a layer holds, however deep, but not those of what they hold.
fn variants_of(n: &Value) -> Vec<&Value> {
    let (mut out, mut todo): (Vec<&Value>, Vec<&Value>) = (vec![], each(&n["children"]).iter().rev().collect());
    while let Some(k) = todo.pop() {
        if is_reusable(k) { out.push(k) } else { todo.extend(each(&k["children"]).iter().rev()) }
    }
    out
}
/// The name Kalka reads the values of a variant from: `Size=Large, State=On`.
fn spelled(axes: &Value, values: &Value) -> Option<String> {
    let clean = |s: &str| s.replace([',', '='], " ");
    let values = values.as_object()?;
    let one = |(axis, all): (&String, &Value)| Some(format!("{}={}", clean(axis), clean(values.get(axis).unwrap_or(&all[0]).as_str()?)));
    let all: Vec<String> = axes.as_object()?.iter().filter_map(one).collect();
    (!all.is_empty()).then(|| all.join(", "))
}

/// Changes the layer a path leads to, or puts another in its place. False when there is none.
fn apply(top: &mut Value, path: &str, to: &Value) -> bool {
    let (step, rest) = path.split_once('/').map_or((path, None), |p| (p.0, Some(p.1)));
    let Some(k) = find(top, step) else { return false };
    let is_ref = word(k, "type") == "ref";
    match rest {
        Some(rest) if !is_ref => return apply(k, rest, to),
        Some(rest) => {
            if !k["descendants"].is_object() {
                k["descendants"] = Value::Object(Map::new())
            }
            merge(&mut k["descendants"][rest], to)
        }
        None if !word(to, "type").is_empty() => *k = to.clone(),
        None => merge(k, to),
    }
    true
}
fn find<'v>(top: &'v mut Value, step: &str) -> Option<&'v mut Value> {
    let kids = top.get_mut("children")?.as_array_mut()?;
    if let Some(i) = kids.iter().position(|k| is_step(word(k, "id"), step)) {
        return Some(&mut kids[i]);
    }
    kids.iter_mut().find_map(|k| find(k, step))
}
fn merge(v: &mut Value, to: &Value) {
    match (v.as_object_mut(), to.as_object()) {
        (Some(o), Some(t)) if word(to, "type").is_empty() => o.extend(t.iter().map(|(k, x)| (k.clone(), x.clone()))),
        _ => *v = to.clone(),
    }
}
