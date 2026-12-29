// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Writing variables back, and what their names and modes changing does to the rest of the document.
use super::{Collection, IDS, Mode, SHEET, SHOWN, TOKENS, Variables, css, names, tokens};
use crate::step;
use kalka_doc::{Doc, Id, Name, name};
use kalka_style::props;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

impl Variables {
    /// Writes them in the document, as a step of undo or a part of the one that is open. False when the
    /// file they come from could not be read: it is left as it is.
    pub fn save(&mut self, d: &mut Doc, label: &str) -> bool {
        if self.broken {
            return false;
        }
        self.name_all();
        let gone = self.replaced();
        if !gone.is_empty() {
            let by: HashMap<&str, String> = gone.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
            for v in self.collections.iter_mut().flat_map(|c| &mut c.variables).flat_map(|v| &mut v.values) {
                if let std::borrow::Cow::Owned(new) = css::replace(v, &by) {
                    *v = new
                }
            }
        }
        step(d, label, |d| {
            if !gone.is_empty() {
                let by = gone.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
                rewrite_uses(d, &by)
            }
            for c in &self.collections {
                if let Some(old) = self.was.iter().find(|o| o.id == c.id) {
                    follow_modes(d, old, c)
                }
            }
            d.set_text_file(TOKENS, &tokens::write(&self.collections));
            d.set_text_file(IDS, &tokens::write_ids(&self.collections));
            d.set_sheet(SHEET, &self.sheet(false));
        });
        self.save_shown(d);
        self.was = self.collections.clone();
        self.from = [TOKENS, IDS, SHOWN].map(|f| d.text_file(f));
        true
    }
    /// Shows a mode on the canvas. It is no edit: there is nothing to undo.
    pub fn show_mode(&mut self, d: &mut Doc, collection: usize, mode: usize) {
        if let Some(c) = self.collections.get_mut(collection).filter(|c| mode < c.modes.len()) {
            c.shown = mode;
            self.save_shown(d);
            if let Some(w) = self.was.get_mut(collection).filter(|w| w.modes.len() > mode) {
                w.shown = mode
            }
            self.from[2] = d.text_file(SHOWN)
        }
    }
    fn save_shown(&self, d: &mut Doc) {
        let s = tokens::write_shown(&self.collections, &d.text_file(SHOWN));
        if *d.text_file(SHOWN) != s {
            d.read_text_file(SHOWN, &s)
        }
    }

    /// Gives every variable its custom property: names asked for first, each to the first that asks; the
    /// others get a number when theirs is taken.
    pub(super) fn name_all(&mut self) {
        let mut taken: HashSet<String> = HashSet::new();
        for v in self.collections.iter_mut().flat_map(|c| &mut c.variables) {
            v.prop.clear();
            if v.wanted.len() > 2 && taken.insert(v.wanted.clone()) {
                v.prop = v.wanted.clone()
            }
        }
        for v in self.collections.iter_mut().flat_map(|c| &mut c.variables).filter(|v| v.prop.is_empty()) {
            let name = format!("--{}", names::css_name(&v.name, v.kind));
            v.prop = names::free(&name, "-", |n| taken.contains(n));
            taken.insert(v.prop.clone());
        }
    }

    /// What takes the place of the `var()` of variables that changed their name, or went: those leave
    /// the value they showed.
    fn replaced(&self) -> HashMap<String, String> {
        let now: HashMap<&str, &str> = self.all().map(|v| (v.1.id.as_str(), v.1.prop.as_str())).collect();
        let was = Variables { collections: self.was.clone(), ..Variables::default() };
        let shown = was.shown();
        let mut out = HashMap::new();
        for (c, v) in was.all() {
            match now.get(v.id.as_str()) {
                Some(p) if *p == v.prop => {}
                Some(p) => drop(out.insert(v.prop.clone(), format!("var({p})"))),
                None => {
                    // It may refer to one that stays: that much of it is kept.
                    let mut value = c.value(v, c.shown).to_string();
                    for _ in 0..16 {
                        let lost: HashMap<&str, String> = css::uses(&value).filter_map(|p| Some((p, was.by_prop(p)?))).filter(|p| !now.contains_key(p.1.id.as_str())).map(|p| (p.0, shown.get(p.0).unwrap_or(&"").to_string())).collect();
                        if lost.is_empty() {
                            break;
                        }
                        value = css::replace(&value, &lost).into_owned()
                    }
                    let renamed = css::uses(&value).filter_map(|p| Some((p, format!("var({})", now.get(was.by_prop(p)?.id.as_str())?)))).collect();
                    out.insert(v.prop.clone(), css::replace(&value, &renamed).into_owned());
                }
            }
        }
        out
    }

    /// Takes in the collections of another document: a collection, a mode or a variable of the same name
    /// takes the new values, the others are added. With `keep`, a variable
    /// that is here stays as it is. Gives how many variables came.
    pub fn take_in(&mut self, d: &mut Doc, from: &[Collection], keep: bool) -> usize {
        self.take_in_named(d, from, keep).0
    }
    /// The same, with the `var()` that each custom property they had is now.
    pub(crate) fn take_in_named(&mut self, d: &mut Doc, from: &[Collection], keep: bool) -> (usize, HashMap<String, String>) {
        // Where each went, by the custom property it had where it comes from.
        let mut went: Vec<(&str, usize, usize, bool)> = vec![];
        let mut modes: Vec<Vec<usize>> = vec![];
        let taken: HashSet<String> = self.all().map(|v| v.1.prop.clone()).collect();
        for c in from {
            let at = match self.collections.iter().position(|x| x.name == c.name) {
                Some(i) => i,
                None => {
                    let id = self.fresh(d);
                    self.collections.push(Collection { id, name: c.name.clone(), default_mode: c.default_mode, shown: c.default_mode, attribute: c.attribute.clone(), ..Collection::default() });
                    self.collections.len() - 1
                }
            };
            modes.push(vec![]);
            for m in &c.modes {
                let known = self.collections[at].modes.iter().position(|x| x.name == m.name);
                let i = known.unwrap_or_else(|| {
                    let id = self.fresh(d);
                    self.collections[at].modes.push(Mode { id, name: m.name.clone(), condition: m.condition.clone(), ..Mode::default() });
                    self.collections[at].modes.len() - 1
                });
                modes.last_mut().into_iter().for_each(|l| l.push(i))
            }
            for v in &c.variables {
                let known = self.collections[at].variables.iter().position(|x| x.name == v.name && x.kind == v.kind);
                let i = known.unwrap_or_else(|| {
                    let id = self.fresh(d);
                    let to = &mut self.collections[at];
                    let name = to.free_name(&v.name);
                    // A property in use stays with the variable that has it.
                    let wanted = if taken.contains(&v.wanted) { String::new() } else { v.wanted.clone() };
                    to.variables.push(super::Variable { id, name, wanted, prop: String::new(), values: vec![], ..v.clone() });
                    to.variables.len() - 1
                });
                let kept = keep && known.is_some();
                if !v.description.is_empty() && !kept {
                    self.collections[at].variables[i].description = v.description.clone()
                }
                went.push((&v.prop, at, i, kept))
            }
        }
        self.name_all();
        let names: HashMap<&str, String> = went.iter().map(|w| (w.0, format!("var({})", self.collections[w.1].variables[w.2].prop))).collect();
        let mut each = went.iter();
        for (c, modes) in from.iter().zip(&modes) {
            for v in &c.variables {
                let Some(&(_, at, i, kept)) = each.next() else { break };
                if kept {
                    continue;
                }
                let n = self.collections[at].modes.len();
                let to = &mut self.collections[at].variables[i];
                to.values.resize(n.max(to.values.len()), String::new());
                for (m, k) in modes.iter().enumerate() {
                    to.values[*k] = css::replace(c.value(v, m), &names).into_owned()
                }
            }
        }
        let came = went.iter().filter(|w| !w.3).count();
        (came, names.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
    }
}

/// Replaces some `var()` wherever CSS is: layers, and the other sheets.
fn rewrite_uses(d: &mut Doc, by: &HashMap<&str, String>) {
    let sheets: Vec<(String, String)> = d.sheets().iter().filter(|s| s.file != SHEET && s.css.contains("var(")).filter_map(|s| Some((s.file.clone(), owned(css::replace(&s.css, by))?))).collect();
    for (file, css) in sheets {
        d.set_sheet(&file, &css)
    }
    let nodes = d.pages().iter().flat_map(|p| d.walk(p.body));
    // A layer in another mode keeps what it shows there.
    let as_shown = |id: Id, v: &str| -> HashMap<&str, String> {
        let mut by = by.clone();
        for (prop, to) in &mut by {
            let (is, would) = if v.contains(*prop) { (d.variable(id, prop), d.solve(id, to)) } else { continue };
            if !is.is_empty() && !would.is_empty() && is != would {
                *to = is
            }
        }
        by
    };
    let new = |id: Id| d.node(id).attrs().iter().filter(|a| a.value.contains("var(")).filter_map(move |a| Some((id, a.name, rewritten(a.name, &a.value, &as_shown(id, &a.value))?)));
    let all = nodes.flat_map(new).collect();
    write_all(d, all)
}
/// Writes attributes, `""` for none. Copies follow what they copy: only what is left after that is their
/// own, and is written on them.
fn write_all(d: &mut Doc, all: Vec<(Id, Name, String)>) {
    let (copies, own): (Vec<_>, Vec<_>) = all.into_iter().partition(|w| crate::tree::link(d, w.0).is_some());
    for some in [own, copies] {
        for (id, n, v) in some {
            if v.is_empty() {
                d.remove_attr(id, n)
            } else {
                d.set_attr(id, n, &v)
            }
        }
        d.follow()
    }
}
fn owned(s: std::borrow::Cow<'_, str>) -> Option<String> {
    if let std::borrow::Cow::Owned(s) = s { Some(s) } else { None }
}
pub(crate) fn rewritten(n: Name, v: &str, by: &HashMap<&str, String>) -> Option<String> {
    if n != name::KALKA_PROPS {
        return owned(css::replace(v, by));
    }
    // A value may hold quotes: it goes in the strings, not in the JSON.
    let mut json: Value = serde_json::from_str(v).ok()?;
    fn go(v: &mut Value, by: &HashMap<&str, String>) -> bool {
        match v {
            Value::String(s) => match owned(css::replace(s, by)) {
                Some(new) => {
                    *s = new;
                    true
                }
                None => false,
            },
            Value::Array(a) => a.iter_mut().filter_map(|v| go(v, by).then_some(())).count() > 0,
            Value::Object(m) => m.values_mut().filter_map(|v| go(v, by).then_some(())).count() > 0,
            _ => false,
        }
    }
    let did = go(&mut json, by);
    match json {
        Value::Object(m) if did => Some(props::text(m)),
        _ => None,
    }
}

/// Layers that pick a mode go on doing so when its name, or that of the attribute, changes. One that is
/// gone is picked no more.
fn follow_modes(d: &mut Doc, old: &Collection, new: &Collection) {
    let (was, now) = (old.switch(), new.switch());
    let (old_words, words) = (old.words(), new.words());
    let to: HashMap<&str, Option<&str>> = old.modes.iter().zip(&old_words).map(|(m, w)| (w.as_str(), new.modes.iter().position(|n| n.id == m.id).map(|i| words[i].as_str()))).collect();
    if was == now && to.iter().all(|(a, b)| *b == Some(a)) {
        return;
    }
    let (was, now) = (Name::of(&was), Name::of(&now));
    let mut all = vec![];
    for id in d.pages().iter().flat_map(|p| d.walk(p.body)).filter(|i| d.has_attr(*i, was)) {
        let Some(to) = to.get(d.attr(id, was)) else { continue };
        if was != now || to.is_none() {
            all.push((id, was, String::new()))
        }
        all.extend(to.map(|w| (id, now, w.to_string())))
    }
    write_all(d, all)
}
