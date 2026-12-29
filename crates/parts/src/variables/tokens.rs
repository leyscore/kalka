// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Variables as files say them. `design-system/tokens.json` has the values, in the W3C format: a set per
//! mode, a token per variable, found by its name. `project.json` has the ids, the order, and what tokens
//! have no place for.
use super::{Collection, Mode, Variable, VariableKind, alias, names, number_of};
use kalka_doc::Doc;
use kalka_style::color::Rgba;
use kalka_style::props::{Members, text_of};
use kalka_style::value;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

/// What Kalka adds to a token or a set.
pub(super) const KALKA: &str = "design.kalka";
/// How deep the groups of a file go. JSON nested further than 128 is refused by those that read it.
const DEEP: usize = 32;

/// The collections of a document. Nothing when there are values and they are no JSON.
pub(super) fn read(d: &Doc, tokens: &str, ids: &str, shown: &str) -> Option<Vec<Collection>> {
    let tokens = if tokens.trim().is_empty() { Members::new() } else { serde_json::from_str(tokens).ok()? };
    let saved: Vec<Value> = serde_json::from_str(ids).unwrap_or_default();
    let shown: Members = serde_json::from_str(shown).unwrap_or_default();
    let mut r = Reader { all: vec![], folders: HashMap::new(), filled: vec![false; saved.len()], places: HashMap::new(), aliases: vec![], ids: Ids { d, said: said(&saved), taken: HashSet::new(), n: 0 } };
    for s in &saved {
        r.all.push(saved_collection(s, &mut r.ids))
    }
    let known: Vec<HashMap<&str, &str>> = saved.iter().map(|s| list(s, "variables").rev().map(|v| (str_of(v, "name"), str_of(v, "id"))).collect()).collect();
    for (name, set) in sets(&tokens) {
        r.set(name, set, &known)
    }
    for (c, s) in r.all.iter_mut().zip(&saved) {
        settle(c, s)
    }
    for c in &mut r.all {
        // What a file leaves out, or says wrong.
        if c.modes.is_empty() {
            c.modes.push(Mode { id: r.ids.fresh(), name: "Mode 1".into(), ..Mode::default() })
        }
        c.default_mode = c.default_mode.min(c.modes.len() - 1);
        c.shown = c.modes.iter().position(|m| m.id == text_of(&shown, &c.id)).unwrap_or(c.default_mode);
        for v in &mut c.variables {
            v.values.resize(c.modes.len(), String::new())
        }
    }
    let Reader { all, places, aliases, .. } = r;
    let mut out = super::Variables { collections: all, ..Default::default() };
    // A sheet written by hand may call them otherwise: the pages use the names it gives.
    let sheet = d.sheets().iter().find(|s| s.file == super::SHEET).map_or("", |s| &s.css);
    let gives = |p: &str| sheet.match_indices(p).any(|(i, _)| sheet[i + p.len()..].trim_start().starts_with(':') && !sheet[..i].ends_with(|c: char| c.is_alphanumeric() || c == '-'));
    for v in out.collections.iter_mut().flat_map(|c| &mut c.variables).filter(|v| v.wanted.is_empty()) {
        let plain = format!("--{}", v.name.split('/').map(names::slug).filter(|s| !s.is_empty()).collect::<Vec<_>>().join("-"));
        let usual = format!("--{}", names::css_name(&v.name, v.kind));
        if plain.len() > 2 && plain != usual && gives(&plain) && !gives(&usual) {
            v.wanted = plain
        }
    }
    // Names first: a reference is written with its target's.
    out.name_all();
    for a in aliases {
        a.settle(&mut out, &places)
    }
    if out.all().any(|v| v.1.prop.is_empty()) {
        out.name_all()
    }
    Some(out.collections)
}

fn str_of<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}
fn list<'a>(v: &'a Value, key: &str) -> impl DoubleEndedIterator<Item = &'a Value> {
    v.get(key).and_then(Value::as_array).into_iter().flatten()
}
fn members(v: &Value, key: &str) -> Members {
    v.get(key).and_then(Value::as_object).cloned().unwrap_or_default()
}

fn said(saved: &[Value]) -> HashSet<String> {
    let each = saved.iter().flat_map(|c| [c].into_iter().chain(list(c, "modes")).chain(list(c, "variables")));
    each.map(|v| str_of(v, "id").to_string()).collect()
}

/// Ids for what a file gives none. They are the same each time it is read, until it is saved with them.
struct Ids<'a> {
    d: &'a Doc,
    /// Those the file gives, further on too.
    said: HashSet<String>,
    taken: HashSet<String>,
    n: usize,
}
impl Ids<'_> {
    fn fresh(&mut self) -> String {
        loop {
            self.n += 1;
            let id = format!("v:{}", self.n);
            if self.d.by_kalka_id(&id).is_none() && !self.said.contains(&id) && self.taken.insert(id.clone()) {
                return id;
            }
        }
    }
    /// This id, when nothing had it.
    fn keep(&mut self, id: &str) -> String {
        if !id.is_empty() && self.taken.insert(id.into()) { id.into() } else { self.fresh() }
    }
}

fn saved_collection(s: &Value, ids: &mut Ids) -> Collection {
    let mut c = Collection { id: ids.keep(str_of(s, "id")), name: str_of(s, "name").into(), attribute: attribute(str_of(s, "modeAttribute")), rest: members(s, "props"), ..Collection::default() };
    for m in list(s, "modes") {
        if str_of(m, "id") == str_of(s, "defaultMode") {
            c.default_mode = c.modes.len()
        }
        let mut rest = m.as_object().cloned().unwrap_or_default();
        rest.retain(|k, _| !matches!(k.as_str(), "id" | "name" | "condition"));
        c.modes.push(Mode { id: ids.keep(str_of(m, "id")), name: str_of(m, "name").into(), condition: condition(str_of(m, "condition")), rest })
    }
    c
}
/// An attribute goes in selectors as it is.
fn attribute(s: &str) -> String {
    let fine = s.starts_with(|c: char| c.is_ascii_alphabetic()) && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'));
    if fine { s.into() } else { String::new() }
}
/// So does a condition: it cannot close its rule, nor open another.
fn condition(s: &str) -> String {
    if s.contains(['{', '}', ';']) || s.contains("/*") { String::new() } else { s.trim().into() }
}

/// The sets of a file: those Kalka or Tokens Studio writes, or a plain file as one.
fn sets(root: &Members) -> Vec<(&str, &Members)> {
    if root.is_empty() {
        return vec![];
    }
    if !root.contains_key("$themes") && !root.contains_key("$metadata") {
        return vec![("Tokens/Mode 1", root)];
    }
    root.iter().filter(|(k, _)| !k.starts_with('$')).filter_map(|(k, v)| Some((k.as_str(), v.as_object()?))).filter(|s| !is_styles(s.1)).collect()
}
/// The styles go along for other tools: no variable is made of them.
fn is_styles(m: &Members) -> bool {
    kept(m).is_some_and(|k| k.get("styles") == Some(&true.into()))
}
fn kept(m: &Members) -> Option<&Value> {
    m.get("$extensions")?.get(KALKA)
}

struct Reader<'a> {
    all: Vec<Collection>,
    /// Sets in one folder fill one collection: two of them can have the same name.
    folders: HashMap<String, usize>,
    /// Which of the saved collections have found their sets.
    filled: Vec<bool>,
    /// The variable each path of a collection became.
    places: HashMap<(usize, String), String>,
    aliases: Vec<Alias>,
    ids: Ids<'a>,
}
struct Alias {
    variable: String,
    mode: usize,
    collection: usize,
    path: String,
    to_collection: String,
    to_name: String,
    /// It takes its type from what it refers to.
    untyped: bool,
}

impl Reader<'_> {
    fn set(&mut self, set: &str, content: &Members, known: &[HashMap<&str, &str>]) {
        let none = Value::Null;
        let info = kept(content).unwrap_or(&none);
        let (folder, last) = set.rsplit_once('/').filter(|s| !s.0.is_empty()).unwrap_or(("Tokens", set));
        let or = |s: &str, other: &str| if s.is_empty() { other.to_string() } else { s.to_string() };
        let (name, mode) = (or(str_of(info, "collection"), folder), or(str_of(info, "mode"), last));
        let saved = |r: &Self| (0..r.filled.len()).find(|i| !r.filled[*i] && r.all[*i].name == name);
        let c = match self.folders.get(folder).copied().or_else(|| saved(self)) {
            Some(c) => c,
            None => {
                self.all.push(Collection { id: self.ids.fresh(), name: name.clone(), attribute: attribute(str_of(info, "modeAttribute")), ..Collection::default() });
                self.all.len() - 1
            }
        };
        if let Some(f) = self.filled.get_mut(c) {
            *f = true
        }
        self.folders.insert(folder.into(), c);
        let to = &mut self.all[c];
        let m = to.modes.iter().position(|m| m.name == mode).unwrap_or_else(|| {
            if info.get("default").and_then(Value::as_bool).unwrap_or(false) {
                to.default_mode = to.modes.len()
            }
            to.modes.push(Mode { id: self.ids.fresh(), name: mode, condition: condition(str_of(info, "condition")), ..Mode::default() });
            to.modes.len() - 1
        });
        self.group(content, "", "", c, m, known.get(c))
    }
    fn group(&mut self, g: &Members, path: &str, kind: &str, c: usize, m: usize, known: Option<&HashMap<&str, &str>>) {
        let own = Some(text_of(g, "$type")).filter(|t| !t.is_empty()).unwrap_or(kind);
        for (k, v) in g.iter().filter(|(k, _)| !k.starts_with('$') || *k == "$root") {
            let Some(o) = v.as_object() else { continue };
            let at = if path.is_empty() { k.clone() } else { format!("{path}.{k}") };
            match o.get("$value") {
                Some(value) => self.token(o, value, &at, own, c, m, known),
                None => self.group(o, &at, own, c, m, known),
            }
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn token(&mut self, t: &Members, value: &Value, path: &str, kind: &str, c: usize, m: usize, known: Option<&HashMap<&str, &str>>) {
        let none = Value::Null;
        let (kept, ext) = (kept(t).unwrap_or(&none), t.get("$extensions").unwrap_or(&none));
        let type_name = Some(text_of(t, "$type")).filter(|t| !t.is_empty()).unwrap_or(kind);
        let kind = match type_name {
            "color" => VariableKind::Color,
            "boolean" => VariableKind::Flag,
            "number" if str_of(ext, "com.figma.type") == "boolean" => VariableKind::Flag,
            "number" | "dimension" | "duration" | "fontWeight" => VariableKind::Number,
            "string" | "fontFamily" | "" => VariableKind::Text,
            // Shadows, borders and the like are styles.
            _ => return,
        };
        let key = (c, path.to_string());
        let id = match self.places.get(&key) {
            Some(id) => id.clone(),
            None => {
                let name = Some(str_of(kept, "name")).filter(|n| !n.is_empty()).map_or_else(|| path.replace(".$root", "").replace('.', "/"), |n| n.into());
                let id = self.ids.keep(known.and_then(|k| k.get(name.as_str())).copied().unwrap_or(""));
                self.places.insert(key, id.clone());
                let code = members(kept, "codeSyntax");
                self.all[c].variables.push(Variable {
                    id: id.clone(),
                    name,
                    kind,
                    description: text_of(t, "$description").into(),
                    wanted: custom_property(text_of(&code, "WEB")),
                    scopes: list(kept, "scopes").filter_map(Value::as_str).map(|s| s.into()).collect(),
                    hidden: kept.get("hiddenFromPublishing").and_then(Value::as_bool).unwrap_or(false),
                    code,
                    ..Variable::default()
                });
                id
            }
        };
        // Just added, or added by an earlier mode in about the same order.
        let Some(v) = self.all[c].variables.iter_mut().rev().find(|v| v.id == id) else { return };
        let text = value.as_str().unwrap_or("");
        let css = if let Some(to) = text.strip_prefix('{').and_then(|t| t.strip_suffix('}')) {
            let figma = ext.get("com.figma.aliasData").unwrap_or(&none);
            self.aliases.push(Alias {
                variable: id,
                mode: m,
                collection: c,
                path: to.into(),
                to_collection: str_of(figma, "targetVariableSetName").into(),
                to_name: str_of(figma, "targetVariableName").into(),
                untyped: type_name.is_empty(),
            });
            String::new()
        } else if !str_of(kept, "expression").is_empty() {
            let css = str_of(kept, "expression").to_string();
            if let Some(n) = value.get("value").unwrap_or(value).as_f64() {
                v.came_to.insert(css.clone(), n);
            }
            css
        } else {
            literal(v, type_name, value, str_of(kept, "unit"))
        };
        if v.values.len() <= m {
            v.values.resize(m + 1, String::new())
        }
        v.values[m] = css
    }
}

/// Orders a collection as `project.json` does, and adds the variables tokens could not hold.
fn settle(c: &mut Collection, saved: &Value) {
    let mut old: Vec<Option<Variable>> = std::mem::take(&mut c.variables).into_iter().map(Some).collect();
    let at: HashMap<String, usize> = old.iter().enumerate().filter_map(|(i, v)| Some((v.as_ref()?.id.clone(), i))).collect();
    let mut met = HashSet::new();
    for s in list(saved, "variables") {
        let id = str_of(s, "id");
        let rest = members(s, "props");
        let mut v = match at.get(id).and_then(|i| old[*i].take()) {
            Some(v) => v,
            None if !rest.is_empty() && !id.is_empty() && !at.contains_key(id) && met.insert(id) => {
                let kind = match text_of(&rest, "type") {
                    "COLOR" => VariableKind::Color,
                    "FLOAT" => VariableKind::Number,
                    "BOOLEAN" => VariableKind::Flag,
                    _ => VariableKind::Text,
                };
                Variable { id: id.into(), name: str_of(s, "name").into(), kind, ..Variable::default() }
            }
            None => continue,
        };
        v.rest = rest;
        c.variables.push(v)
    }
    c.variables.extend(old.into_iter().flatten())
}

impl Alias {
    fn settle(self, all: &mut super::Variables, places: &HashMap<(usize, String), String>) {
        let named = all.all().find(|(c, v)| !self.to_name.is_empty() && v.name == self.to_name && c.name == self.to_collection).map(|v| v.1.id.clone());
        let at = |c: usize| places.get(&(c, self.path.clone())).cloned();
        let Some(to) = named.or_else(|| at(self.collection)).or_else(|| (0..all.collections.len()).find_map(at)) else { return };
        let Some((prop, kind)) = all.get(&to).map(|v| (v.prop.clone(), v.kind)) else { return };
        let Some(v) = all.get_mut(&self.variable) else { return };
        if self.untyped && v.kind != kind {
            // Its custom property may come from its kind.
            (v.kind, v.prop) = (kind, String::new())
        }
        if let Some(x) = v.values.get_mut(self.mode) {
            *x = format!("var({prop})")
        }
    }
}

/// `--x` for `--x` or `var(--x)`.
fn custom_property(code: &str) -> String {
    let s = value::variable(code.trim()).unwrap_or(code.trim());
    let fine = s.len() > 2 && s.starts_with("--") && s.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'));
    if fine { s.into() } else { String::new() }
}

/// The unit of a number whose file says none: pixels, but for shares, weights and axes.
pub(super) fn usual_unit(v: &Variable) -> &'static str {
    let plain = !v.scopes.is_empty() && v.scopes.iter().all(|s| matches!(s.as_str(), "OPACITY" | "FONT_STYLE" | "FONT_VARIATIONS"));
    if plain || names::css_name(&v.name, VariableKind::Number).starts_with("font-weight") { "" } else { "px" }
}
/// Families are written the way CSS lists them, other texts between quotes.
pub fn is_font(v: &Variable) -> bool {
    let name = names::css_name(&v.name, VariableKind::Text);
    v.scopes == ["FONT_FAMILY"] || name == "font" || name.starts_with("font-") && !name.starts_with("font-weight")
}

pub fn quoted(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\a "))
}
pub fn unquoted(css: &str) -> String {
    let Some(inside) = css.strip_prefix('"').and_then(|s| s.strip_suffix('"')) else { return css.into() };
    // A list of families begins and ends with quotes that are not of one text.
    let mut escaped = false;
    let ends = |c: char| {
        let is = c == '"' && !escaped;
        escaped = c == '\\' && !escaped;
        is
    };
    if inside.contains(ends) {
        return css.into();
    }
    let mut out = String::with_capacity(inside.len());
    let mut rest = inside;
    while let Some(i) = rest.find('\\') {
        out.push_str(&rest[..i]);
        rest = &rest[i + 1..];
        if let Some(r) = rest.strip_prefix("a ") {
            out.push('\n');
            rest = r
        } else if let Some(c) = rest.chars().next() {
            out.push(c);
            rest = &rest[c.len_utf8()..]
        }
    }
    out + rest
}

/// A number the shortest way, to a millionth.
pub(super) fn show(n: f64) -> String {
    let n = (n * 1e6).round() / 1e6;
    if n == 0.0 { "0".into() } else { n.to_string() }
}
pub(super) fn number(n: f64) -> Value {
    let n = (n * 1e6).round() / 1e6;
    if n.fract() == 0.0 && n.abs() < 9e15 { json!(n as i64) } else { json!(n) }
}

fn literal(v: &Variable, kind: &str, value: &Value, unit: &str) -> String {
    let flag = |yes: bool| if yes { "true" } else { "false" }.to_string();
    match v.kind {
        VariableKind::Color => return color(value),
        VariableKind::Flag => return flag(value.as_bool().unwrap_or_else(|| value.as_f64().is_some_and(|n| n != 0.0))),
        VariableKind::Text if kind == "fontFamily" => {
            // One, or a list to fall back through.
            let all: Vec<&str> = value.as_array().into_iter().flatten().chain([value]).filter_map(Value::as_str).collect();
            return all.join(", ");
        }
        VariableKind::Text => {
            let s = value.as_str().unwrap_or("");
            return if is_font(v) { s.into() } else { quoted(s) };
        }
        VariableKind::Number => {}
    }
    // Earlier drafts of the format wrote `"4px"`.
    let (mut n, own) = match value.as_str() {
        Some(s) => number_of(s).unwrap_or((0.0, "")),
        None => (value.get("value").unwrap_or(value).as_f64().unwrap_or(0.0), str_of(value, "unit")),
    };
    let to = if unit == "none" {
        ""
    } else if !unit.is_empty() {
        unit
    } else if !own.is_empty() {
        own
    } else {
        usual_unit(v)
    };
    // Files say pixels even for rem, and seconds even for ms.
    match (own, to) {
        ("rem", "rem") => {}
        (_, "rem") => n /= 16.0,
        ("rem", "px") => n *= 16.0,
        ("s", "ms") => n *= 1000.0,
        ("ms", "s") => n /= 1000.0,
        _ => {}
    }
    format!("{}{to}", show(n))
}

/// The spaces with a function of their own; the others go through `color()`.
const SPACES: [&str; 6] = ["hsl", "hwb", "lab", "lch", "oklab", "oklch"];

fn color(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        return s.into();
    }
    let space = str_of(v, "colorSpace");
    let mut x = list(v, "components").map(|n| n.as_f64().unwrap_or(0.0)).chain([0.0; 3]);
    let x = [x.next(), x.next(), x.next()].map(|n| n.unwrap_or(0.0));
    let a = v.get("alpha").and_then(Value::as_f64).unwrap_or(1.0).clamp(0.0, 1.0);
    if space == "srgb" || space.is_empty() {
        let [r, g, b] = x.map(|n| (n.clamp(0.0, 1.0) * 255.0).round() as u8);
        return if a >= 1.0 { format!("#{r:02x}{g:02x}{b:02x}") } else { format!("rgba({r}, {g}, {b}, {})", show((a * 1000.0).round() / 1000.0)) };
    }
    if !space.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return String::new();
    }
    let percent = if matches!(space, "hsl" | "hwb") { "%" } else { "" };
    let alpha = if a < 1.0 { format!(" / {}", show(a)) } else { String::new() };
    let parts = format!("{} {}{percent} {}{percent}{alpha}", show(x[0]), show(x[1]), show(x[2]));
    if SPACES.contains(&space) { format!("{space}({parts})") } else { format!("color({space} {parts})") }
}

/// A colour's token. Its own space is kept: sRGB cannot show all that others can.
pub(super) fn color_token(css: &str) -> Option<Value> {
    if let Some((name, inside)) = value::call(css).filter(|c| SPACES.contains(&c.0) || c.0 == "color") {
        let mut words: Vec<&str> = inside.split([' ', ',', '/']).filter(|w| !w.is_empty()).collect();
        let space = if name == "color" && !words.is_empty() { words.remove(0) } else { name };
        let part = |w: &str| w.trim_end_matches("deg").trim_end_matches('%').parse::<f64>().ok().filter(|n| n.is_finite());
        let mut n: Vec<f64> = words.iter().map(|w| part(w)).collect::<Option<_>>()?;
        if !(3..=4).contains(&n.len()) {
            return None;
        }
        if space.starts_with("ok") && words[0].ends_with('%') {
            n[0] /= 100.0
        }
        let alpha = n.get(3).map_or(1.0, |a| if words[3].ends_with('%') { a / 100.0 } else { *a });
        return Some(json!({ "colorSpace": space, "components": n[..3].iter().map(|n| number(*n)).collect::<Vec<_>>(), "alpha": number(alpha) }));
    }
    let c = Rgba::parse(css)?;
    // Bytes, as `#rrggbbaa` has them; the alpha as it is written.
    let [r, g, b, a] = [c.r, c.g, c.b, c.a].map(|x| (x.clamp(0.0, 1.0) * 255.0).round() as u8);
    let written = value::call(css).filter(|f| f.0 == "rgba").and_then(|f| f.1.rsplit(',').next()?.trim().parse::<f64>().ok());
    let alpha = written.unwrap_or(f64::from(a) / 255.0);
    let hex = if a < 255 { format!("#{r:02x}{g:02x}{b:02x}{a:02x}") } else { format!("#{r:02x}{g:02x}{b:02x}") };
    let parts = [r, g, b].map(|x| number(f64::from(x) / 255.0));
    Some(json!({ "colorSpace": "srgb", "components": parts, "alpha": number(alpha), "hex": hex }))
}

/// `tokens.json`: the values, a set per mode, as the official app and Tokens Studio read them. Nothing
/// when there are no variables.
pub(super) fn write(all: &[Collection]) -> String {
    if all.is_empty() {
        return String::new();
    }
    pretty(&Writer::new(all).sets(None).into())
}
pub(super) fn pretty(v: &Value) -> String {
    serde_json::to_string_pretty(v).unwrap_or_default() + "\n"
}
/// A name a file can have, with a number after it when it is taken.
fn file_name(taken: &mut Vec<String>, name: &str) -> String {
    let s: String = name.chars().map(|c| if c < ' ' || r#"/\:*?"<>|"#.contains(c) { '-' } else { c }).collect();
    let s = s.trim_start_matches(['.', ' ']).trim();
    let out = names::free(if s.is_empty() { "Untitled" } else { s }, " ", |n| taken.iter().any(|t| t == n));
    taken.push(out.clone());
    out
}

/// Where each variable's token goes. One that shares its path with a group becomes the group's `$root`;
/// one whose path is taken gets a number, and keeps its name beside.
pub(super) fn paths(c: &Collection) -> Vec<Vec<String>> {
    let split = |name: &str| {
        let part = |p: &str| {
            let p = p.trim().replace(['{', '}', '.'], "-");
            let p = p.trim_start_matches('$');
            if p.is_empty() { "token".to_string() } else { p.into() }
        };
        let mut parts: Vec<String> = name.split('/').filter(|p| !p.trim().is_empty()).map(part).collect();
        if parts.len() > DEEP {
            let last = parts.split_off(DEEP - 1).join("-");
            parts.push(last)
        }
        if parts.is_empty() { vec!["token".to_string()] } else { parts }
    };
    let all: Vec<Vec<String>> = c.variables.iter().map(|v| split(&v.name)).collect();
    let groups: HashSet<Vec<String>> = all.iter().flat_map(|p| (1..p.len()).map(|n| p[..n].to_vec())).collect();
    let mut taken: HashSet<Vec<String>> = HashSet::new();
    let place = |mut p: Vec<String>| {
        let stem = p.pop().unwrap_or_default();
        for n in 1.. {
            p.push(if n == 1 { stem.clone() } else { format!("{stem}-{n}") });
            let at = if groups.contains(&p) { [p.as_slice(), &["$root".to_string()]].concat() } else { p.clone() };
            if taken.insert(at.clone()) {
                return at;
            }
            p.pop();
        }
        p
    };
    all.into_iter().map(place).collect()
}

pub(super) struct Writer<'a> {
    all: &'a [Collection],
    paths: Vec<Vec<Vec<String>>>,
    props: HashMap<&'a str, (usize, usize)>,
}
impl<'a> Writer<'a> {
    pub fn new(all: &'a [Collection]) -> Writer<'a> {
        let props = all.iter().enumerate().flat_map(|(c, k)| k.variables.iter().enumerate().map(move |(i, v)| (v.prop.as_str(), (c, i)))).collect();
        Writer { all, paths: all.iter().map(paths).collect(), props }
    }
    /// What stands for the token of a variable.
    pub fn reference(&self, prop: &str) -> Option<String> {
        self.props.get(prop).map(|&(c, i)| format!("{{{}}}", self.paths[c][i].join(".")))
    }
    /// A set for each mode, and one of styles.
    pub fn sets(&self, styles: Option<Members>) -> Members {
        let mut sets = Members::new();
        let (mut themes, mut order) = (vec![], vec![]);
        let mut folders = vec![];
        for (i, c) in self.all.iter().enumerate() {
            let folder = file_name(&mut folders, &c.name);
            let mut files = vec![];
            for (m, mode) in c.modes.iter().enumerate() {
                let set = format!("{folder}/{}", file_name(&mut files, &mode.name));
                themes.push(json!({ "name": mode.name, "group": c.name, "selectedTokenSets": { &set: "enabled" } }));
                order.push(set.clone());
                sets.insert(set, self.mode(i, m).into());
            }
        }
        if let Some(s) = styles {
            let set = file_name(&mut folders, "Styles");
            order.push(set.clone());
            sets.insert(set, s.into());
        }
        sets.insert("$themes".into(), themes.into());
        sets.insert("$metadata".into(), json!({ "tokenSetOrder": order }));
        sets
    }
    fn mode(&self, at: usize, m: usize) -> Members {
        let c = &self.all[at];
        let mut out = Members::new();
        for i in 0..c.variables.len() {
            if let Some(t) = self.token(at, i, m) {
                put(&mut out, &self.paths[at][i], t)
            }
        }
        numbers_first(&mut out);
        let mut info = json!({ "collection": c.name, "mode": c.modes[m].name, "default": m == c.default_mode });
        for (k, v) in [("condition", &c.modes[m].condition), ("modeAttribute", &c.attribute)] {
            if !v.is_empty() {
                info[k] = v.as_str().into()
            }
        }
        out.insert("$extensions".into(), json!({ KALKA: info }));
        out
    }

    /// A variable's token in a mode, when it has a value there.
    fn token(&self, c: usize, i: usize, mode: usize) -> Option<Value> {
        let v = &self.all[c].variables[i];
        let css = v.values.get(mode).map(|s| s.trim()).filter(|s| !s.is_empty())?;
        let path = &self.paths[c][i];
        let (mut kept, mut ext) = (Members::new(), Members::new());
        if path.iter().filter(|p| *p != "$root").map(|s| s.as_str()).collect::<Vec<_>>().join("/") != v.name {
            kept.insert("name".into(), v.name.as_str().into());
        }
        let to = alias(css).and_then(|p| self.props.get(p)).copied();
        let mut kind = match v.kind {
            VariableKind::Color => "color",
            VariableKind::Text if v.scopes == ["FONT_FAMILY"] => "fontFamily",
            VariableKind::Text => "string",
            VariableKind::Number | VariableKind::Flag => "number",
        };
        let mut value = Value::Null;
        if v.kind == VariableKind::Number {
            let n = number_of(css);
            // A reference has no unit of its own: that of the modes where it is a number.
            let of_any = || v.values.iter().find_map(|x| number_of(x)).map_or(usual_unit(v), |n| n.1);
            let unit = if to.is_some() { of_any() } else { n.map_or(usual_unit(v), |n| n.1) };
            kind = match unit {
                "px" | "rem" => "dimension",
                "ms" | "s" => "duration",
                _ => "number",
            };
            if n.is_none() && to.is_none() {
                kind = "number";
                kept.insert("expression".into(), css.into());
            } else if unit != usual_unit(v) {
                kept.insert("unit".into(), if unit.is_empty() { "none" } else { unit }.into());
            }
            let n = n.map_or_else(|| v.came_to.get(css).copied().unwrap_or(0.0), |n| n.0);
            value = match (kind, unit) {
                ("dimension", "rem") => json!({ "value": number(n * 16.0), "unit": "px" }),
                ("dimension", _) => json!({ "value": number(n), "unit": "px" }),
                ("duration", "ms") => json!({ "value": number(n / 1000.0), "unit": "s" }),
                ("duration", _) => json!({ "value": number(n), "unit": "s" }),
                _ => number(n),
            }
        }
        if !v.scopes.is_empty() {
            kept.insert("scopes".into(), v.scopes.clone().into());
        }
        if v.hidden {
            kept.insert("hiddenFromPublishing".into(), true.into());
        }
        let code = code_syntax(v);
        if !code.is_empty() {
            kept.insert("codeSyntax".into(), code.into());
        }
        match (to, v.kind) {
            (Some((tc, ti)), _) => {
                value = format!("{{{}}}", self.paths[tc][ti].join(".")).into();
                if tc != c {
                    let (set, target) = (&self.all[tc], &self.all[tc].variables[ti]);
                    ext.insert("com.figma.aliasData".into(), json!({ "targetVariableName": target.name, "targetVariableSetName": set.name }));
                }
            }
            (None, VariableKind::Color) => {
                value = color_token(css).unwrap_or_else(|| {
                    // Such as `color-mix()`: only CSS knows. The others have a colour to show.
                    kept.insert("expression".into(), css.into());
                    json!({ "colorSpace": "srgb", "components": [0, 0, 0], "alpha": 1 })
                })
            }
            (None, VariableKind::Text) => value = unquoted(css).into(),
            (None, VariableKind::Flag) => value = i32::from(matches!(css, "true" | "1")).into(),
            (None, VariableKind::Number) => {}
        }
        if v.kind == VariableKind::Flag {
            ext.insert("com.figma.type".into(), "boolean".into());
        }
        if !kept.is_empty() {
            ext.insert(KALKA.into(), kept.into());
        }
        let mut out = json!({ "$type": kind, "$value": value });
        if !v.description.is_empty() {
            out["$description"] = v.description.as_str().into()
        }
        if !ext.is_empty() {
            out["$extensions"] = ext.into()
        }
        Some(out)
    }
}

pub(super) fn put(m: &mut Members, path: &[String], t: Value) {
    match path {
        [] => {}
        [last] => drop(m.insert(last.clone(), t)),
        [group, rest @ ..] => {
            if let Value::Object(g) = m.entry(group.clone()).or_insert_with(|| Members::new().into()) {
                put(g, rest, t)
            }
        }
    }
}

/// JavaScript lists the numbers of an object first, and the official app's files with them.
fn numbers_first(m: &mut Members) {
    let index = |k: &str| k.parse::<u32>().ok().filter(|n| n.to_string() == k && *n < u32::MAX);
    if m.keys().any(|k| index(k).is_some()) {
        let mut all: Vec<(String, Value)> = std::mem::take(m).into_iter().collect();
        all.sort_by_key(|(k, _)| index(k).unwrap_or(u32::MAX));
        m.extend(all)
    }
    // What a token holds has no such names.
    m.values_mut().filter_map(Value::as_object_mut).filter(|o| !o.contains_key("$value")).for_each(numbers_first)
}

/// Its names in code: as they came, but the web's when it was changed since.
fn code_syntax(v: &Variable) -> Members {
    let mut out = v.code.clone();
    if custom_property(text_of(&out, "WEB")) != v.wanted {
        let old = std::mem::take(&mut out);
        if !v.wanted.is_empty() {
            out.insert("WEB".into(), format!("var({})", v.wanted).into());
        }
        out.extend(old.into_iter().filter(|(k, _)| k != "WEB"))
    }
    out
}

/// The `variables` of `project.json`.
pub(super) fn write_ids(all: &[Collection]) -> String {
    if all.is_empty() {
        return String::new();
    }
    let one = |c: &Collection| {
        let modes = c.modes.iter().map(|m| {
            let mut o = json!({ "id": m.id, "name": m.name });
            if !m.condition.is_empty() {
                o["condition"] = m.condition.as_str().into()
            }
            m.rest.iter().for_each(|(k, v)| o[k] = v.clone());
            o
        });
        // Without `props`, one with no value anywhere would be lost.
        let lost = |v: &Variable| v.rest.is_empty() && v.values.iter().all(|x| x.is_empty());
        let kind = |v: &Variable| match v.kind {
            VariableKind::Color => "COLOR",
            VariableKind::Number => "FLOAT",
            VariableKind::Text => "STRING",
            VariableKind::Flag => "BOOLEAN",
        };
        let variables = c.variables.iter().map(|v| {
            let mut o = json!({ "id": v.id, "name": v.name });
            if !v.rest.is_empty() {
                o["props"] = v.rest.clone().into()
            } else if lost(v) {
                o["props"] = json!({ "type": kind(v) })
            }
            o
        });
        let mut o = json!({ "id": c.id, "name": c.name, "defaultMode": c.modes[c.default_mode].id, "modes": modes.collect::<Vec<_>>(), "variables": variables.collect::<Vec<_>>() });
        if !c.attribute.is_empty() {
            o["modeAttribute"] = c.attribute.as_str().into()
        }
        if !c.rest.is_empty() {
            o["props"] = c.rest.clone().into()
        }
        o
    };
    Value::from(all.iter().map(one).collect::<Vec<_>>()).to_string()
}

/// The modes the canvas shows, where they are not the usual one or a file said so.
pub(super) fn write_shown(all: &[Collection], old: &str) -> String {
    let old: Members = serde_json::from_str(old).unwrap_or_default();
    let said = all.iter().filter(|c| c.shown != c.default_mode || old.contains_key(&c.id));
    let out: Members = said.filter_map(|c| Some((c.id.clone(), c.modes.get(c.shown)?.id.as_str().into()))).collect();
    if out.is_empty() { String::new() } else { Value::from(out).to_string() }
}
