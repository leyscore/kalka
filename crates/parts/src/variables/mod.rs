// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Variables: collections of values, one per mode. In a layer's CSS a variable is a custom property,
//! `var(--name)`; that reference is the binding, there is no other.
//!
//! [`Variables::of`] reads them all, they are changed as plain values, and [`Variables::save`] writes
//! them back in one step of undo. Whatever that takes elsewhere is worked out then, from what they were:
//! a variable that changed its name is renamed wherever CSS uses it, one that is gone leaves the value it
//! showed, a layer that picks a mode goes on doing so.
pub(crate) mod css;
mod export;
mod names;
pub(crate) mod save;
pub mod sets;
mod tokens;

pub use css::{replace, resolve, uses};
pub use names::{css_name, slug};
pub use tokens::{is_font, quoted, unquoted};

use kalka_doc::Doc;
use kalka_style::props::Members;
use kalka_style::value;
use std::collections::{BTreeMap, HashMap, HashSet};

/// Where the document keeps them: their values, in a file of its own; their ids and order, a member of
/// `project.json`; the mode each collection shows on the canvas, one of its settings.
const TOKENS: &str = "design-system/tokens.json";
const IDS: &str = "project.json#variables";
const SHOWN: &str = "project.json#activeModes";
/// The custom properties they make, for pages.
pub const SHEET: &str = "design-system/tokens.css";

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Default)]
pub enum VariableKind {
    #[default]
    Color,
    Number,
    Text,
    /// True or false. CSS has no use for it, properties of instances do.
    Flag,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Mode {
    pub id: String,
    pub name: String,
    /// When CSS switches to it, a selector or an at-rule; `""` is the usual attribute.
    pub condition: String,
    /// What the file says of it beyond that.
    rest: Members,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Variable {
    pub id: String,
    /// Its name with its groups, such as `brand/primary`.
    pub name: String,
    pub kind: VariableKind,
    /// A CSS value per mode of its collection; `""` takes the default mode's. Another variable is
    /// `var(--its-property)`.
    pub values: Vec<String>,
    pub description: String,
    /// The custom property asked for, dashes included; `""` makes one from the name.
    pub wanted: String,
    /// The custom property it has, dashes included. Nothing else in the document has it.
    pub prop: String,
    /// The fields it is offered for, by their official names; none is all of them.
    pub scopes: Vec<String>,
    /// Files that use this one as a library do not see it.
    pub hidden: bool,
    /// Numbers that values only CSS can work out came to, for the apps that need one.
    pub came_to: BTreeMap<String, f64>,
    /// How other platforms call it, as the file says.
    code: Members,
    /// What `project.json` says of it beyond its name.
    rest: Members,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub modes: Vec<Mode>,
    /// The mode a page starts in, and the one the canvas shows.
    pub default_mode: usize,
    pub shown: usize,
    /// The attribute that picks a mode on an element; `""` makes one from the name.
    pub attribute: String,
    pub variables: Vec<Variable>,
    rest: Members,
}

impl Collection {
    /// What a variable is worth in a mode, as written: the default mode's value where it has none.
    pub fn value<'a>(&self, v: &'a Variable, mode: usize) -> &'a str {
        let at = |m: usize| v.values.get(m).map(|s| s.as_str()).filter(|s| !s.is_empty());
        at(mode).or_else(|| at(self.default_mode)).unwrap_or("")
    }
    /// The attribute that picks a mode on an element.
    pub fn switch(&self) -> String {
        let s = slug(&self.name);
        if !self.attribute.is_empty() {
            self.attribute.clone()
        } else if s.is_empty() {
            "data-mode".into()
        } else {
            format!("data-{s}")
        }
    }
    /// What the attribute says for each mode, each its own.
    pub fn words(&self) -> Vec<String> {
        let mut taken: Vec<String> = vec![];
        for m in &self.modes {
            let s = slug(&m.name);
            let stem = if s.is_empty() { format!("mode-{}", slug(&m.id)) } else { s };
            taken.push(names::free(&stem, "-", |n| taken.iter().any(|t| t == n)))
        }
        taken
    }
    /// What CSS writes a mode under: its condition, or the attribute that picks it.
    pub fn selector(&self, mode: usize) -> String {
        match self.modes.get(mode) {
            Some(m) if !m.condition.is_empty() => m.condition.clone(),
            _ => format!("[{}=\"{}\"]", self.switch(), self.words().get(mode).map_or("", |s| s)),
        }
    }
    /// `name`, or the first of `name 2`, `name 3` that no variable has.
    pub fn free_name(&self, name: &str) -> String {
        names::free(name, " ", |n| self.variables.iter().any(|v| v.name == n))
    }
    pub fn free_mode_name(&self, name: &str) -> String {
        names::free(name, " ", |n| self.modes.iter().any(|m| m.name == n))
    }

    /// Removes a mode and its values. A collection keeps its last one.
    pub fn remove_mode(&mut self, mode: usize) -> bool {
        if self.modes.len() < 2 || mode >= self.modes.len() {
            return false;
        }
        if self.default_mode == mode {
            self.set_default_mode(if mode == 0 { 1 } else { 0 })
        }
        self.modes.remove(mode);
        for v in self.variables.iter_mut().filter(|v| mode < v.values.len()) {
            v.values.remove(mode);
        }
        if self.shown == mode {
            self.shown = self.default_mode
        } else if self.shown > mode {
            self.shown -= 1
        }
        if self.default_mode > mode {
            self.default_mode -= 1
        }
        // It was counted with the mode that went.
        self.shown = self.shown.min(self.modes.len() - 1);
        true
    }
    /// Makes a mode the one a page starts in.
    pub fn set_default_mode(&mut self, mode: usize) {
        if mode >= self.modes.len() || mode == self.default_mode {
            return;
        }
        // Values left empty meant the old default's: they are written before it stops being that.
        for i in 0..self.variables.len() {
            self.variables[i].values = (0..self.modes.len()).map(|m| self.value(&self.variables[i], m).to_string()).collect()
        }
        self.default_mode = mode
    }
    /// Puts a variable in another place of the list.
    pub fn move_variable(&mut self, from: usize, to: usize) {
        if from < self.variables.len() {
            let v = self.variables.remove(from);
            self.variables.insert(to.min(self.variables.len()), v)
        }
    }
    /// What Kalka keeps with it under a key, `""` for nothing.
    pub fn note(&self, key: &str) -> &str {
        let list = self.rest.get("pluginData").and_then(|v| v.as_array()).into_iter().flatten();
        list.filter(|n| n["pluginId"] == "kalka" && n["key"] == key).find_map(|n| n["value"].as_str()).unwrap_or("")
    }
    pub fn set_note(&mut self, key: &str, text: &str) {
        let mut list = match self.rest.remove("pluginData") {
            Some(serde_json::Value::Array(a)) => a,
            _ => vec![],
        };
        list.retain(|n| n["pluginId"] != "kalka" || n["key"] != key);
        if !text.is_empty() {
            list.push(serde_json::json!({ "pluginId": "kalka", "key": key, "value": text }))
        }
        if !list.is_empty() {
            self.rest.insert("pluginData".into(), list.into());
        }
    }
}

/// Every collection of a document.
#[derive(Clone, Default)]
pub struct Variables {
    pub collections: Vec<Collection>,
    /// As the document had them.
    was: Vec<Collection>,
    /// The texts they were read from.
    from: [std::sync::Arc<str>; 3],
    /// The file cannot be read: nothing is written over it.
    pub broken: bool,
}

impl Variables {
    pub fn of(d: &Doc) -> Variables {
        let from = [TOKENS, IDS, SHOWN].map(|f| d.text_file(f));
        let read = tokens::read(d, &from[0], &from[1], &from[2]);
        let broken = read.is_none();
        let collections = read.unwrap_or_default();
        Variables { was: collections.clone(), collections, from, broken }
    }
    /// Whether the document still says the same as when they were read.
    pub fn is_of(&self, d: &Doc) -> bool {
        [TOKENS, IDS, SHOWN].iter().zip(&self.from).all(|(f, s)| std::sync::Arc::ptr_eq(&d.text_file(f), s) || d.text_file(f) == *s)
    }
    /// The collections of a file of tokens on its own, such as another tool gives.
    pub fn read_file(text: &str) -> Option<Vec<Collection>> {
        let told = sets::of_file(serde_json::from_str(text).ok()?).to_string();
        let mut all = tokens::read(&Doc::new(), &told, "", "")?;
        all.retain(|c| !c.variables.is_empty());
        Some(all)
    }

    pub fn all(&self) -> impl Iterator<Item = (&Collection, &Variable)> {
        self.collections.iter().flat_map(|c| c.variables.iter().map(move |v| (c, v)))
    }
    pub fn len(&self) -> usize {
        self.collections.iter().map(|c| c.variables.len()).sum()
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    /// Where the variable with this id is: its collection, and its place there.
    pub fn find(&self, id: &str) -> Option<(usize, usize)> {
        self.collections.iter().enumerate().find_map(|(c, k)| Some((c, k.variables.iter().position(|v| v.id == id)?)))
    }
    pub fn get(&self, id: &str) -> Option<&Variable> {
        self.find(id).map(|(c, v)| &self.collections[c].variables[v])
    }
    pub fn get_mut(&mut self, id: &str) -> Option<&mut Variable> {
        self.find(id).map(|(c, v)| &mut self.collections[c].variables[v])
    }
    /// The variable a custom property is, dashes included.
    pub fn by_prop(&self, prop: &str) -> Option<&Variable> {
        self.all().find(|v| v.1.prop == prop).map(|v| v.1)
    }

    /// Adds a collection with one mode; gives its place.
    pub fn add_collection(&mut self, d: &mut Doc, name: &str) -> usize {
        let name = names::free(name, " ", |n| self.collections.iter().any(|c| c.name == n));
        let mode = Mode { id: self.fresh(d), name: "Mode 1".into(), ..Mode::default() };
        self.collections.push(Collection { id: self.fresh(d), name, modes: vec![mode], ..Collection::default() });
        self.collections.len() - 1
    }
    /// Adds a mode with the values of `from`; gives its place.
    pub fn add_mode(&mut self, d: &mut Doc, collection: usize, name: &str, from: usize) -> usize {
        let id = self.fresh(d);
        let c = &mut self.collections[collection];
        let n = c.modes.len();
        for i in 0..c.variables.len() {
            let v = c.value(&c.variables[i], from).to_string();
            c.variables[i].values.resize(n, String::new());
            c.variables[i].values.push(v)
        }
        c.modes.push(Mode { id, name: c.free_mode_name(name), ..Mode::default() });
        n
    }
    /// Adds a variable worth the same in every mode; gives its id.
    pub fn add(&mut self, d: &mut Doc, collection: usize, name: &str, kind: VariableKind, value: &str) -> String {
        let id = self.fresh(d);
        let c = &mut self.collections[collection];
        c.variables.push(Variable { id: id.clone(), name: c.free_name(name), kind, values: vec![value.into(); c.modes.len()], ..Variable::default() });
        id
    }
    pub fn remove(&mut self, ids: &[&str]) {
        for c in &mut self.collections {
            c.variables.retain(|v| !ids.contains(&v.id.as_str()))
        }
    }
    /// Adds a twin right after a variable; gives its id.
    pub fn duplicate(&mut self, d: &mut Doc, id: &str) -> Option<String> {
        let (c, i) = self.find(id)?;
        let new = self.fresh(d);
        let c = &mut self.collections[c];
        let v = &c.variables[i];
        let twin = Variable { id: new.clone(), name: c.free_name(&v.name), wanted: String::new(), prop: String::new(), ..v.clone() };
        c.variables.insert(i + 1, twin);
        Some(new)
    }
    /// Sets a variable's value in a mode. False when it would refer to itself, however far.
    pub fn set(&mut self, id: &str, mode: usize, value: &str) -> bool {
        let Some((c, i)) = self.find(id).filter(|(c, _)| mode < self.collections[*c].modes.len()) else { return false };
        if value.contains("var(") && self.reaches(value, &self.collections[c].variables[i].prop) {
            return false;
        }
        let v = &mut self.collections[c].variables[i];
        if v.values.len() <= mode {
            v.values.resize(mode + 1, String::new())
        }
        v.values[mode] = value.trim().into();
        true
    }
    /// Whether a variable refers to another, through others too and in any mode: that one cannot take it.
    pub fn leads_to(&self, from: &str, to: &str) -> bool {
        let (Some(a), Some(b)) = (self.get(from), self.get(to)) else { return false };
        a.id == b.id || a.values.iter().any(|v| self.reaches(v, &b.prop))
    }
    fn reaches(&self, value: &str, prop: &str) -> bool {
        let by: HashMap<&str, &Variable> = self.all().map(|v| (v.1.prop.as_str(), v.1)).collect();
        let mut seen = HashSet::new();
        let mut todo: Vec<&str> = uses(value).collect();
        while let Some(p) = todo.pop() {
            if p == prop {
                return true;
            }
            if let Some(v) = by.get(p).filter(|_| seen.insert(p)) {
                todo.extend(v.values.iter().flat_map(|v| uses(v)))
            }
        }
        false
    }
    /// The variables that use this one.
    pub fn users<'a>(&'a self, id: &str) -> Vec<&'a Variable> {
        let Some(p) = self.get(id).map(|v| v.prop.as_str()) else { return vec![] };
        self.all().map(|v| v.1).filter(|v| v.values.iter().any(|x| uses(x).any(|u| u == p))).collect()
    }

    /// An id for one of these things that nothing has.
    fn fresh(&self, d: &mut Doc) -> String {
        loop {
            let id = d.fresh_id();
            let taken = |c: &Collection| c.id == id || c.modes.iter().any(|m| m.id == id) || c.variables.iter().any(|v| v.id == id);
            if !self.collections.iter().chain(&self.was).any(taken) {
                return id;
            }
        }
    }

    /// What each variable is worth as the canvas shows it, by its custom property.
    pub fn shown(&self) -> HashMap<&str, &str> {
        self.all().map(|(c, v)| (v.prop.as_str(), c.value(v, c.shown))).collect()
    }
    /// The same for a layer, whose modes it or what holds it may pick.
    pub fn shown_on(&self, d: &Doc, id: kalka_doc::Id) -> HashMap<&str, &str> {
        let mode = |c: &Collection| self.mode_on(d, id, c).unwrap_or(c.shown);
        self.collections.iter().map(|c| (c, mode(c))).flat_map(|(c, m)| c.variables.iter().map(move |v| (v.prop.as_str(), c.value(v, m)))).collect()
    }
    /// The variables at the end of the `var()` a layer's value uses, each with the mode that says what it is there.
    pub fn behind(&self, d: &Doc, id: kalka_doc::Id, css: &str) -> Vec<(String, usize)> {
        let mut out: Vec<(String, usize)> = vec![];
        let mut left: Vec<String> = css::uses(css).map(str::to_string).collect();
        let mut met = std::collections::HashSet::new();
        while let Some(p) = left.pop() {
            let Some((c, v)) = self.all().find(|x| x.1.prop == p).filter(|_| met.insert(p.clone())) else { continue };
            let mode = self.mode_on(d, id, c).unwrap_or(c.shown);
            let mode = if v.values.get(mode).is_some_and(|x| !x.is_empty()) { mode } else { c.default_mode };
            let value = c.value(v, mode);
            if value.contains("var(") {
                left.extend(css::uses(value).map(str::to_string))
            } else {
                out.push((v.id.clone(), mode))
            }
        }
        out
    }
    /// The mode a layer or what holds it asks for.
    pub fn mode_on(&self, d: &Doc, id: kalka_doc::Id, c: &Collection) -> Option<usize> {
        if c.modes.len() < 2 {
            return None;
        }
        let (switch, words) = (kalka_doc::Name::of(&c.switch()), c.words());
        d.up(id).find_map(|i| words.iter().position(|w| d.node(i).attr(switch) == Some(w)))
    }
}

/// The document's sheets, with the variables in the modes the canvas shows.
pub(crate) fn shown_sheets(d: &Doc) -> Vec<kalka_doc::Sheet> {
    let mut all = d.sheets().to_vec();
    if !d.text_file(SHOWN).is_empty()
        && let Some(s) = all.iter_mut().find(|s| s.file == SHEET)
    {
        let v = Variables::of(d);
        if v.collections.iter().any(|c| c.shown != c.default_mode) {
            s.css = v.sheet(true).into()
        }
    }
    all
}

/// `12.5px` as 12.5 and `px`; nothing for what only CSS can work out.
pub fn number_of(css: &str) -> Option<(f64, &str)> {
    let s = css.trim();
    let unit = ["px", "rem", "em", "ms", "s", "%", "deg"].into_iter().find(|u| s.ends_with(u)).unwrap_or("");
    let n: f64 = s[..s.len() - unit.len()].parse().ok()?;
    (n.is_finite() && s.starts_with(|c: char| c.is_ascii_digit() || matches!(c, '-' | '+' | '.'))).then_some((n, unit))
}

/// The variable a value is, alone.
fn alias(css: &str) -> Option<&str> {
    value::variable(css.trim())
}
