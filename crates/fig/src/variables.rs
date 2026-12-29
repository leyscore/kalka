// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The variables of a file: custom properties in `tokens.css`, their values in `tokens.json` as the
//! official app and Tokens Studio read them, and their ids in `project.json`.
use crate::css::{Color, n};
use crate::kiwi::{Guid, key};
use crate::record::{Fields, Fig, Prop};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};
use std::fmt::Write;

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Color,
    Number,
    Text,
    Flag,
}

enum Worth {
    Color(Color),
    Number(f64),
    Text(String),
    Flag(bool),
    /// Another variable.
    Same(Guid),
}

struct Mode {
    id: Guid,
    name: String,
    /// What picks it in the attribute of its collection.
    word: String,
    place: String,
}
struct Variable {
    id: Guid,
    name: String,
    kind: Kind,
    note: String,
    /// `px` most often, empty for a number alone.
    unit: String,
    scopes: Vec<String>,
    /// By mode.
    worth: Vec<Option<Worth>>,
    prop: String,
}
struct Collection {
    id: Guid,
    name: String,
    /// Set on an element, it picks a mode for what is in it. Empty for the usual one.
    attribute: String,
    modes: Vec<Mode>,
    vars: Vec<Variable>,
}

/// What Kalka keeps about a token or a set.
const KALKA: &str = "design.kalka";

/// All the variables, and where each is.
pub struct Variables {
    all: Vec<Collection>,
    at: HashMap<Guid, (usize, usize)>,
}

impl Fig {
    /// Reads the variables, and says from now on which custom property stands for each.
    pub fn read_variables(&mut self) -> Variables {
        let mut v = Variables { all: vec![], at: HashMap::new() };
        let mut places = HashMap::new();
        for (r, s) in self.all().filter(|x| x.1.word(key::r#type) == "VARIABLE_SET") {
            let modes = s.get(key::variableSetModes).items();
            let mut modes: Vec<Mode> = modes.map(|m| Mode { id: m.get(key::id).guid(), name: m.get(key::name).text().into(), word: String::new(), place: m.get(key::sortPosition).text().into() }).collect();
            if modes.is_empty() {
                continue;
            }
            // Those from before Figma sorted them come last.
            modes.sort_by(|a, b| (a.place.is_empty(), &a.place).cmp(&(b.place.is_empty(), &b.place)));
            let mut words = Names::default();
            for m in &mut modes {
                let word = slug(&m.name);
                m.word = words.free(if word.is_empty() { format!("mode-{}", slug(&m.id.to_string())) } else { word }, "-")
            }
            places.insert(self.id_of(r), v.all.len());
            v.all.push(Collection { id: self.id_of(r), name: s.text(key::name).into(), attribute: s.ours().text("modeAttribute").into(), modes, vars: vec![] })
        }
        for (r, s) in self.all().filter(|x| x.1.word(key::r#type) == "VARIABLE") {
            let set = s.get(key::variableSetID).get(key::guid).guid();
            let Some(&c) = places.get(&if set.is() { set } else { self.recs[r as usize].parent }) else { continue };
            let one = s.variable(self.id_of(r), &v.all[c].modes);
            v.at.insert(one.id, (c, v.all[c].vars.len()));
            v.all[c].vars.push(one)
        }
        let mut names = Names::default();
        for x in v.all.iter_mut().flat_map(|c| &mut c.vars) {
            x.prop = names.free(format!("--{}", css_name(&x.name, x.kind)), "-")
        }
        self.props = v.at.keys().map(|id| (*id, Prop { name: v.get(*id).prop.clone(), length: v.is_length(*id) })).collect();
        v
    }
}

impl Fields<'_> {
    fn variable(self, id: Guid, modes: &[Mode]) -> Variable {
        let kind = match self.word(key::variableResolvedType) {
            "COLOR" => Kind::Color,
            "FLOAT" => Kind::Number,
            "BOOLEAN" => Kind::Flag,
            _ => Kind::Text,
        };
        let mut worth: Vec<Option<Worth>> = modes.iter().map(|_| None).collect();
        for x in self.get(key::variableDataValues).get(key::entries).items() {
            let mode = x.get(key::modeID).guid();
            let Some(m) = modes.iter().position(|m| m.id == mode) else { continue };
            let data = x.get(key::variableData);
            let (to, v) = (Fig::alias(data), data.get(key::value));
            worth[m] = Some(match kind {
                _ if to.is() => Worth::Same(to),
                Kind::Color => Worth::Color(Color::of(v.get(key::colorValue))),
                Kind::Number => Worth::Number(v.get(key::floatValue).num(0.0)),
                Kind::Flag => Worth::Flag(v.get(key::boolValue).yes(false)),
                Kind::Text => Worth::Text(v.get(key::textValue).text().into()),
            })
        }
        let scopes: Vec<String> = self.get(key::variableScopes).items().map(|x| x.word().to_string()).collect();
        Variable { id, name: self.text(key::name).into(), kind, note: self.text(key::description).into(), unit: self.unit(&scopes), scopes, worth, prop: String::new() }
    }

    /// The unit CSS needs for a number. Kalka keeps it; Figma's numbers are pixels, unless every use they
    /// are made for has none.
    fn unit(self, scopes: &[String]) -> String {
        let kept: Value = serde_json::from_str(&self.ours().text("token")).unwrap_or_default();
        match kept["unit"].as_str() {
            Some("none") => return String::new(),
            Some(u @ ("px" | "rem" | "em" | "ms" | "s" | "%" | "deg")) => return u.into(),
            _ => {}
        }
        let bare = !scopes.is_empty() && scopes.iter().all(|s| matches!(&**s, "OPACITY" | "FONT_WEIGHT" | "LINE_HEIGHT"));
        if bare { String::new() } else { "px".into() }
    }
}

impl Variable {
    /// The unit a reader takes for its number when nothing says it.
    fn usual_unit(&self) -> &'static str {
        let bare = !self.scopes.is_empty() && self.scopes.iter().all(|s| matches!(&**s, "OPACITY" | "FONT_STYLE" | "FONT_VARIATIONS"));
        if bare || css_name(&self.name, Kind::Number).starts_with("font-weight") { "" } else { "px" }
    }
}

impl Collection {
    /// What a variable is worth in a mode: as in the first one when that says nothing.
    fn worth<'a>(&self, v: &'a Variable, mode: usize) -> Option<&'a Worth> {
        v.worth[mode].as_ref().or(v.worth[0].as_ref())
    }
}

impl Variables {
    pub fn is_empty(&self) -> bool {
        self.all.is_empty()
    }
    fn get(&self, id: Guid) -> &Variable {
        let (c, v) = self.at[&id];
        &self.all[c].vars[v]
    }
    /// It can be used where CSS wants a length, or words.
    fn is_length(&self, mut id: Guid) -> bool {
        // Two that name each other never end.
        for _ in 0..16 {
            let v = self.get(id);
            let to = v.worth.iter().flatten().find_map(|w| if let Worth::Same(to) = w { Some(*to) } else { None });
            match to.filter(|t| self.at.contains_key(t)) {
                Some(t) => id = t,
                None => return v.kind == Kind::Text || v.kind == Kind::Number && matches!(&*v.unit, "px" | "rem" | "em"),
            }
        }
        false
    }
    fn css(&self, v: &Variable, w: &Worth) -> String {
        match w {
            Worth::Color(c) => c.css(1.0),
            Worth::Number(x) => n(*x) + &v.unit,
            Worth::Flag(x) => x.to_string(),
            Worth::Text(s) => format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\a ")),
            Worth::Same(to) => if self.at.contains_key(to) { format!("var({})", self.get(*to).prop) } else { String::new() },
        }
    }

    // ---- tokens.css

    pub fn sheet(&self) -> String {
        let mut out = String::new();
        let put = |out: &mut String, c: &Collection, v: &Variable, mode: usize| {
            // CSS has no use for a yes or a no.
            let css = if v.kind == Kind::Flag { String::new() } else { c.worth(v, mode).map(|w| self.css(v, w)).unwrap_or_default() };
            if !css.is_empty() {
                let _ = writeln!(out, "  {}: {css};", v.prop);
            }
        };
        out.push_str(":root {\n");
        for c in &self.all {
            c.vars.iter().for_each(|v| put(&mut out, c, v, 0))
        }
        out.push_str("}\n");
        for (i, c) in self.all.iter().enumerate() {
            let attribute = match (&*c.attribute, slug(&c.name)) {
                ("", s) if s.is_empty() => "data-mode".into(),
                ("", s) => format!("data-{s}"),
                (a, _) => a.to_string(),
            };
            for (m, mode) in c.modes.iter().enumerate().skip(1) {
                let changed = self.changed(i, m);
                if changed.is_empty() {
                    continue;
                }
                let _ = write!(out, "\n/* {}: {} */\n[{attribute}=\"{}\"] {{\n", c.name.replace("*/", ""), mode.name.replace("*/", ""), mode.word);
                for (j, c) in self.all.iter().enumerate() {
                    c.vars.iter().filter(|v| changed.contains(&v.id)).for_each(|v| put(&mut out, c, v, if i == j { m } else { 0 }))
                }
                out.push_str("}\n")
            }
        }
        out
    }
    /// The variables a mode gives another value, and those of any collection that refer to one: a custom
    /// property is inherited already worked out, so they have to be written again.
    fn changed(&self, at: usize, mode: usize) -> HashSet<Guid> {
        let c = &self.all[at];
        let css = |v: &Variable, m: usize| c.worth(v, m).map(|w| self.css(v, w));
        let mut todo: Vec<Guid> = c.vars.iter().filter(|v| css(v, mode) != css(v, 0)).map(|v| v.id).collect();
        let mut users: HashMap<Guid, Vec<Guid>> = HashMap::new();
        for (j, c) in self.all.iter().enumerate() {
            for v in &c.vars {
                if let Some(Worth::Same(to)) = c.worth(v, if j == at { mode } else { 0 }) {
                    users.entry(*to).or_default().push(v.id)
                }
            }
        }
        let mut out = HashSet::new();
        while let Some(id) = todo.pop() {
            if out.insert(id) {
                todo.extend(users.get(&id).into_iter().flatten())
            }
        }
        out
    }

    // ---- tokens.json

    pub fn tokens(&self) -> Value {
        let paths: Vec<Vec<String>> = self.all.iter().map(|c| token_paths(&c.vars)).collect();
        let (mut out, mut themes, mut order) = (Map::new(), vec![], vec![]);
        let mut folders = Names::default();
        for (i, c) in self.all.iter().enumerate() {
            let folder = folders.free(file_name(&c.name), " ");
            let mut files = Names::default();
            for (m, mode) in c.modes.iter().enumerate() {
                let set = format!("{folder}/{}", files.free(file_name(&mode.name), " "));
                let mut group = Map::new();
                for (v, path) in c.vars.iter().zip(&paths[i]) {
                    if let Some(t) = self.token(i, v, m, path, &paths) {
                        put_in(&mut group, path, t)
                    }
                }
                let mut info = json!({ "collection": c.name, "mode": mode.name, "default": m == 0 });
                if !c.attribute.is_empty() {
                    info["modeAttribute"] = json!(c.attribute)
                }
                group.insert("$extensions".into(), json!({ KALKA: info }));
                themes.push(json!({ "name": mode.name, "group": c.name, "selectedTokenSets": { &set: "enabled" } }));
                order.push(json!(set));
                out.insert(set, group.into());
            }
        }
        out.insert("$themes".into(), themes.into());
        out.insert("$metadata".into(), json!({ "tokenSetOrder": order }));
        out.into()
    }

    /// A variable's token in one mode, none when it says nothing there or its place is taken.
    fn token(&self, set: usize, v: &Variable, mode: usize, path: &str, paths: &[Vec<String>]) -> Option<Value> {
        let w = v.worth[mode].as_ref().filter(|_| !path.is_empty())?;
        let (mut kept, mut ext) = (Map::new(), Map::new());
        if path.trim_end_matches(".$root").replace('.', "/") != v.name {
            kept.insert("name".into(), json!(v.name));
        }
        let kind = match v.kind {
            Kind::Color => "color",
            Kind::Text if v.scopes == ["FONT_FAMILY"] => "fontFamily",
            Kind::Text => "string",
            Kind::Number => match &*v.unit {
                "px" | "rem" => "dimension",
                "ms" | "s" => "duration",
                _ => "number",
            },
            Kind::Flag => {
                ext.insert("com.figma.type".into(), json!("boolean"));
                "number"
            }
        };
        if v.kind == Kind::Number && v.unit != v.usual_unit() {
            kept.insert("unit".into(), json!(if v.unit.is_empty() { "none" } else { &v.unit }));
        }
        if !v.scopes.is_empty() {
            kept.insert("scopes".into(), json!(v.scopes));
        }
        let value = match w {
            Worth::Color(c) => color_token(*c),
            Worth::Text(s) => json!(s),
            Worth::Flag(x) => json!(*x as u8),
            Worth::Number(x) => match &*v.unit {
                "px" => json!({ "value": number(*x), "unit": "px" }),
                // The format has canvas pixels and seconds, and nothing else.
                "rem" => json!({ "value": number(x * 16.0), "unit": "px" }),
                "s" => json!({ "value": number(*x), "unit": "s" }),
                "ms" => json!({ "value": number(x / 1000.0), "unit": "s" }),
                _ => number(*x),
            },
            Worth::Same(to) => {
                let (c, i) = *self.at.get(to)?;
                let to = paths[c].get(i).filter(|p| !p.is_empty())?;
                if c != set {
                    ext.insert("com.figma.aliasData".into(), json!({ "targetVariableName": self.all[c].vars[i].name, "targetVariableSetName": self.all[c].name }));
                }
                json!(format!("{{{to}}}"))
            }
        };
        if !kept.is_empty() {
            ext.insert(KALKA.into(), kept.into());
        }
        let mut out = json!({ "$type": kind, "$value": value });
        if !v.note.is_empty() {
            out["$description"] = json!(v.note)
        }
        if !ext.is_empty() {
            out["$extensions"] = ext.into()
        }
        Some(out)
    }

    /// What `project.json` says of them: their ids and their order.
    pub fn listed(&self) -> Value {
        let mode = |m: &Mode| {
            let mut out = json!({ "id": m.id.to_string(), "name": m.name });
            if !m.place.is_empty() {
                out["sortPosition"] = json!(m.place)
            }
            out
        };
        let of = |c: &Collection| {
            let vars: Vec<Value> = c.vars.iter().map(|v| json!({ "id": v.id.to_string(), "name": v.name })).collect();
            let mut out = json!({ "id": c.id.to_string(), "name": c.name, "defaultMode": c.modes[0].id.to_string(), "modes": c.modes.iter().map(mode).collect::<Vec<_>>(), "variables": vars });
            if !c.attribute.is_empty() {
                out["modeAttribute"] = json!(c.attribute)
            }
            out
        };
        self.all.iter().map(of).collect()
    }
}

/// To a millionth, whole numbers without a point.
fn number(x: f64) -> Value {
    let x = (x * 1e6).round() / 1e6;
    if x.fract() == 0.0 && x.abs() < 1e15 { json!(x as i64) } else { json!(x) }
}
fn color_token(c: Color) -> Value {
    let part = |x: f64| number((x.clamp(0.0, 1.0) * 255.0).round() / 255.0);
    json!({ "colorSpace": "srgb", "components": ([c.r, c.g, c.b].map(part)), "alpha": number(c.a), "hex": c.hex() })
}

/// Puts a token in its groups.
fn put_in(group: &mut Map<String, Value>, path: &str, token: Value) {
    match path.split_once('.') {
        None => {
            group.insert(path.into(), token);
        }
        Some((first, rest)) => {
            if let Value::Object(inner) = group.entry(first).or_insert_with(|| json!({})) {
                put_in(inner, rest, token)
            }
        }
    }
}

/// Where each variable's token goes. One that shares its path with a group becomes the group's `$root`;
/// one whose place is taken has none, and is known by `project.json` alone.
fn token_paths(vars: &[Variable]) -> Vec<String> {
    let mut groups = HashSet::new();
    let mut out: Vec<String> = vec![];
    for v in vars {
        let mut path = String::new();
        for part in v.name.split('/').map(str::trim).filter(|p| !p.is_empty()) {
            if !path.is_empty() {
                groups.insert(path.clone());
                path.push('.')
            }
            let part = part.trim_start_matches('$').replace(['{', '}', '.'], "-");
            path.push_str(if part.is_empty() { "token" } else { &part })
        }
        out.push(if path.is_empty() { "token".into() } else { path })
    }
    let mut taken = HashSet::new();
    for p in &mut out {
        if groups.contains(p) {
            p.push_str(".$root")
        }
        if !taken.insert(p.clone()) {
            p.clear()
        }
    }
    out
}

/// Names given out, each once.
#[derive(Default)]
struct Names(HashSet<String>);
impl Names {
    /// The name, or it with a number after it when it is taken.
    fn free(&mut self, name: String, gap: &str) -> String {
        let mut one = name.clone();
        let mut i = 2;
        while !self.0.insert(one.clone()) {
            one = format!("{name}{gap}{i}");
            i += 1
        }
        one
    }
}
/// A name a file can have on any system.
fn file_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c < ' ' || "/\\:*?\"<>|".contains(c) { '-' } else { c }).collect();
    let s = s.trim_start_matches(['.', ' ']).trim_end();
    if s.is_empty() { "Untitled".into() } else { s.into() }
}

/// Lower case words with dashes between: `brandPrimary` is `brand-primary`, `H1` stays `h1`.
fn slug(s: &str) -> String {
    let mut out = String::new();
    let (mut after_small, mut gap) = (false, false);
    for c in s.chars() {
        if !(c.is_ascii_alphanumeric() || !c.is_ascii()) {
            (gap, after_small) = (true, false);
            continue;
        }
        if (gap || c.is_ascii_uppercase() && after_small) && !out.is_empty() {
            out.push('-')
        }
        (gap, after_small) = (false, c.is_ascii_lowercase());
        out.push(c.to_ascii_lowercase())
    }
    out
}

/// The word Tailwind has for what a group's name stands for, empty for none.
fn space_of(group: &str) -> &str {
    match group {
        "color" | "colors" | "colour" | "colours" => "color",
        "spacing" | "space" => "spacing",
        "radius" | "radii" | "rounded" | "corner" | "corners" => "radius",
        "text" | "font-size" => "text",
        "leading" | "line-height" => "leading",
        "tracking" | "letter-spacing" => "tracking",
        "font" | "fonts" | "font-family" => "font",
        "font-weight" | "weight" => "font-weight",
        "shadow" | "shadows" => "shadow",
        "blur" | "container" | "breakpoint" | "ease" | "animate" | "aspect" | "perspective" => group,
        _ => "",
    }
}

/// The name a variable's custom property gets: `Gray/50` is `color-gray-50` for a colour. A group that
/// repeats the word before it is dropped.
fn css_name(name: &str, kind: Kind) -> String {
    let mut parts: Vec<String> = name.split('/').map(slug).filter(|s| !s.is_empty()).collect();
    if parts.is_empty() {
        parts.push("token".into())
    }
    let space = if kind == Kind::Color { "color" } else { space_of(&parts[0]) }.to_string();
    if !space.is_empty() && parts.len() > 1 && space_of(&parts[0]) == space {
        parts.remove(0);
    }
    let extends = |name: &str, start: &str| name.strip_prefix(start).is_some_and(|r| r.is_empty() || r.starts_with('-'));
    let kept: Vec<&str> = parts.iter().enumerate().filter(|(i, p)| parts.get(i + 1).is_none_or(|next| !extends(next, p))).map(|x| &**x.1).collect();
    let out = kept.join("-");
    if space.is_empty() || extends(&out, &space) { out } else { format!("{space}-{out}") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_those_css_and_tailwind_expect() {
        for (name, kind, css) in [
            ("Gray/50", Kind::Color, "color-gray-50"),
            ("Colors/Brand/brandPrimary", Kind::Color, "color-brand-primary"),
            ("Space/4", Kind::Number, "spacing-4"),
            ("H1 size", Kind::Number, "h1-size"),
            ("//", Kind::Text, "token"),
        ] {
            assert_eq!(css_name(name, kind), css)
        }
    }
}
