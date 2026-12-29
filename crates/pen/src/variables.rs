// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The variables of a file, and its themes. Each theme is a collection with a mode for each choice; a
//! variable goes in that of the theme its values ask about, else in the first.
use crate::css::{n4, num, px, safe};
use crate::{Pen, each, word};
use kalka_doc::Doc;
use kalka_parts::variables::{VariableKind, Variables};
use serde_json::{Map, Value};
use std::borrow::Cow;

/// What a `$name` stands for.
pub struct Known {
    /// Its custom property, dashes included.
    prop: String,
    /// What it is worth when nothing chooses.
    first: Value,
}

/// A theme: its name, the attribute that picks a choice, and the choices with what that says for each.
pub struct Axis {
    name: String,
    attribute: String,
    choices: Vec<(String, String)>,
}

fn kind_of(v: &Value) -> VariableKind {
    match word(v, "type") {
        "color" => VariableKind::Color,
        "number" => VariableKind::Number,
        "boolean" => VariableKind::Flag,
        _ => VariableKind::Text,
    }
}

/// The values of a variable, each with the themes and the choices it is for.
fn values(v: &Value) -> impl Iterator<Item = (&Value, Option<&Map<String, Value>>)> {
    each(&v["value"]).iter().map(|x| match x {
        Value::Object(o) => (&x["value"], o.get("theme").and_then(Value::as_object)),
        x => (x, None),
    })
}

type Themes = Vec<(String, Vec<String>)>;
/// What a variable is worth for a choice in each theme: the last value that fits counts.
fn worth<'v>(v: &'v Value, themes: &Themes, choice: &[usize]) -> Option<&'v Value> {
    let fits = |t: &Map<String, Value>| t.iter().all(|(k, c)| themes.iter().zip(choice).any(|((name, all), i)| name == k && all[*i] == *c));
    values(v).filter(|x| x.1.is_none_or(fits)).last().map(|x| x.0)
}

/// A variable of Kalka to be, and what it is worth in each mode of its collection.
struct Plan {
    id: String,
    kind: VariableKind,
    worth: Vec<Cell>,
}
enum Cell {
    Is(Value),
    /// What another variable is worth, by its place among the plans.
    As(usize),
}
/// The most choices that are looked at to see what a variable depends on.
const MOST_CHOICES: usize = 2000;

struct Planner<'t> {
    themes: &'t Themes,
    v: Variables,
    plans: Vec<Plan>,
}
impl Planner<'_> {
    /// Adds a variable to the collection of the first theme of `asked`. A variable of Kalka is in one
    /// collection: for one that goes by several themes, each mode leads to another variable, in the
    /// collection of the next.
    fn add(&mut self, d: &mut Doc, name: &str, x: &Value, asked: &[usize], choice: &mut Vec<usize>, hidden: bool) -> usize {
        let (at, rest) = asked.split_first().map_or((0, &[][..]), |a| (*a.0, a.1));
        let kind = kind_of(x);
        let id = self.v.add(d, at, name, kind, &css_value(&Value::Null, kind));
        if let Some(v) = self.v.get_mut(&id) {
            v.hidden = hidden
        }
        let modes = self.themes.get(at).map_or(1, |t| t.1.len());
        let mut cells = vec![];
        for m in 0..modes {
            if let Some(c) = choice.get_mut(at) {
                *c = m
            }
            let here = worth(x, self.themes, choice).cloned().unwrap_or_default();
            cells.push(if self.changes(x, rest, choice) {
                let name = format!("{name} {}", self.themes[at].1[m]);
                Cell::As(self.add(d, &name, x, rest, choice, true))
            } else {
                Cell::Is(here)
            })
        }
        if let Some(c) = choice.get_mut(at) {
            *c = 0
        }
        self.plans.push(Plan { id, kind, worth: cells });
        self.plans.len() - 1
    }
    /// Whether what a variable is worth still depends on some themes.
    fn changes(&self, x: &Value, themes: &[usize], choice: &[usize]) -> bool {
        let mut all = vec![choice.to_vec()];
        for t in themes {
            let n = self.themes[*t].1.len();
            if all.len() * n > MOST_CHOICES {
                break;
            }
            all = all.into_iter().flat_map(|c| (0..n).map(move |m| c.iter().enumerate().map(|(i, k)| if i == *t { m } else { *k }).collect())).collect()
        }
        let first = worth(x, self.themes, choice);
        all.iter().any(|c| worth(x, self.themes, c) != first)
    }
}

impl Pen {
    pub fn read_variables(&mut self, list: &Map<String, Value>, themes: &Map<String, Value>) {
        if list.is_empty() {
            return;
        }
        let themes: Themes = themes.iter().map(|(k, c)| (k.clone(), each(c).iter().filter_map(Value::as_str).map(String::from).collect())).filter(|t: &(_, Vec<_>)| !t.1.is_empty()).collect();
        let mut v = Variables::of(&self.d);
        v.add_collection(&mut self.d, "Variables");
        for (i, (name, choices)) in themes.iter().enumerate() {
            if i > 0 {
                v.add_collection(&mut self.d, name);
            }
            v.collections[i].modes[0].name = choices[0].clone();
            v.collections[i].attribute = format!("data-{}", css_word(name));
            for c in &choices[1..] {
                v.add_mode(&mut self.d, i, c, 0);
            }
        }
        let mut p = Planner { themes: &themes, v, plans: vec![] };
        let mut ids = vec![];
        for (name, x) in list {
            let asked: Vec<usize> = (0..themes.len()).filter(|i| values(x).any(|y| y.1.is_some_and(|t| t.contains_key(&themes[*i].0)))).collect();
            // Groups are said with a slash.
            let at = p.add(&mut self.d, &name.replace(':', "/"), x, &asked, &mut vec![0; themes.len()], false);
            ids.push(p.plans[at].id.clone())
        }
        let Planner { mut v, plans, .. } = p;
        v.collections.retain(|c| c.modes.len() > 1 || !c.variables.is_empty());
        // From here on each has its custom property, which a value may name.
        v.save(&mut self.d, "Open");
        for ((name, x), id) in list.iter().zip(&ids) {
            if let Some(it) = v.get(id) {
                let first = worth(x, &themes, &vec![0; themes.len()]).or(values(x).next().map(|y| y.0));
                self.known.insert(name.clone(), Known { prop: it.prop.clone(), first: first.cloned().unwrap_or_default() });
            }
        }
        for p in &plans {
            for (m, cell) in p.worth.iter().enumerate() {
                let css = match cell {
                    Cell::Is(y) => y.as_str().and_then(|s| self.named(s)).unwrap_or_else(|| css_value(y, p.kind)),
                    Cell::As(i) => v.get(&plans[*i].id).map(|x| format!("var({})", x.prop)).unwrap_or_default(),
                };
                v.set(&p.id, m, &css);
            }
        }
        v.save(&mut self.d, "Open");
        for (name, choices) in &themes {
            let Some(c) = v.collections.iter().find(|c| c.attribute == format!("data-{}", css_word(name))) else { continue };
            let words = c.words();
            if words.len() == choices.len() {
                self.axes.push(Axis { name: name.clone(), attribute: c.switch(), choices: choices.iter().cloned().zip(words).collect() })
            }
        }
    }

    /// The attributes that have a layer shown in the choices its node makes.
    pub fn modes_of(&self, n: &Value) -> Vec<(String, String)> {
        let one = |(name, choice): (&String, &Value)| {
            let a = self.axes.iter().find(|a| a.name == *name)?;
            let (_, word) = a.choices.iter().find(|c| choice == c.0.as_str())?;
            Some((a.attribute.clone(), word.clone()))
        };
        n["theme"].as_object().into_iter().flatten().filter_map(one).collect()
    }

    /// `$name` as CSS; nothing when it names no variable.
    pub fn named(&self, s: &str) -> Option<String> {
        self.known.get(s.strip_prefix('$')?).map(|k| format!("var({})", k.prop))
    }
    /// A value, or that of the variable it names, for what no `var()` can say.
    pub fn plain<'v>(&'v self, v: &'v Value) -> &'v Value {
        let mut v = v;
        // They can name one another in a circle.
        for _ in 0..16 {
            match v.as_str().and_then(|s| self.known.get(s.strip_prefix('$')?)) {
                Some(k) => v = &k.first,
                None => break,
            }
        }
        v
    }
    /// Words as they show: a text may be a variable.
    pub fn said<'s>(&'s self, s: &'s str) -> Cow<'s, str> {
        match s.strip_prefix('$').and_then(|n| self.known.get(n)).map(|k| self.plain(&k.first)) {
            Some(Value::String(s)) => s.as_str().into(),
            Some(Value::Number(n)) => n4(n.as_f64().unwrap_or(0.0)).into(),
            _ => s.into(),
        }
    }
}

fn css_word(name: &str) -> String {
    let s = kalka_parts::variables::slug(name);
    if s.is_empty() { "mode".into() } else { s }
}

fn css_value(v: &Value, kind: VariableKind) -> String {
    let text = v.as_str().unwrap_or("");
    match kind {
        VariableKind::Color if text.is_empty() || text.starts_with('$') => "#000000".into(),
        VariableKind::Color => safe(text),
        VariableKind::Number => px(num(v).unwrap_or(0.0)),
        VariableKind::Flag => (*v == true).to_string(),
        VariableKind::Text => format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\a ")),
    }
}
