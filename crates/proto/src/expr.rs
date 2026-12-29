// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a condition and the new value of a variable say, as files keep them: JSON trees of values,
//! variables and operators. What each is worth depends on the layer that asks: its modes are its own.
use kalka_doc::{Doc, Id};
use kalka_parts::variables::{Collection, VariableKind, Variables, number_of, quoted, resolve, unquoted};
use kalka_style::Rgba;
use serde_json::Value;

/// What an expression is worth.
#[derive(Clone, PartialEq, Debug)]
pub enum Worth {
    Number(f64),
    Text(String),
    Flag(bool),
    Color(Rgba),
}
use Worth::*;

impl Worth {
    fn is_true(&self) -> bool {
        match self {
            Number(n) => *n != 0.0,
            Text(s) => !s.is_empty(),
            Flag(b) => *b,
            Color(_) => true,
        }
    }
    fn number(&self) -> Option<f64> {
        match self {
            Number(n) => Some(*n),
            Flag(b) => Some(f64::from(u8::from(*b))),
            Text(s) => s.trim().parse().ok().filter(|n: &f64| n.is_finite()),
            Color(_) => None,
        }
    }
    /// As it reads beside other words.
    fn words(&self) -> String {
        match self {
            Number(n) => said(*n),
            Text(s) => s.clone(),
            Flag(b) => b.to_string(),
            Color(c) => c.css(),
        }
    }
    /// The CSS a variable takes for it, in the unit it `was` in; none when it cannot hold it.
    fn fits(&self, kind: VariableKind, was: &str) -> Option<String> {
        match (kind, self) {
            (VariableKind::Number, v) => Some(said(v.number()?) + number_of(was).map_or("", |n| n.1)),
            (VariableKind::Flag, Flag(b)) => Some(b.to_string()),
            (VariableKind::Color, Color(c)) => Some(c.css()),
            (VariableKind::Text, Number(_) | Text(_) | Flag(_)) => Some(if was.trim().starts_with('"') { quoted(&self.words()) } else { self.words() }),
            _ => None,
        }
    }
}
/// Without what adding tenths leaves behind.
pub(crate) fn said(n: f64) -> String {
    let short = (n * 1e10).round() / 1e10;
    // Not "-0".
    (if short.is_finite() { short } else { n } + 0.0).to_string()
}

/// What an expression is worth on a layer; nothing when it cannot be read, or adds what cannot be.
pub fn worth(d: &Doc, v: &Variables, e: &Value, on: Id) -> Option<Worth> {
    let word = |k: &str| e[k].as_str().unwrap_or("");
    match word("type") {
        "VALUE" => match &e["value"] {
            Value::Number(n) => n.as_f64().map(Number),
            Value::Bool(b) => Some(Flag(*b)),
            Value::String(s) => Some(Text(s.clone())),
            c => color(c).map(Color),
        },
        "VARIABLE" => of_variable(d, v, word("variableId"), word("modeId"), on),
        "EXPRESSION" => {
            let all: Vec<Option<Worth>> = e["operands"].as_array()?.iter().map(|x| worth(d, v, x, on)).collect();
            let holds = |w: &Option<Worth>| w.as_ref().is_some_and(Worth::is_true);
            match word("operator") {
                "AND" => return Some(Flag(!all.is_empty() && all.iter().all(holds))),
                "OR" => return Some(Flag(all.iter().any(holds))),
                "NOT" => return Some(Flag(!holds(all.first()?))),
                "IS_TRUTHY" => return Some(Flag(holds(all.first()?))),
                _ => {}
            }
            let a = all.first()?.as_ref()?;
            match word("operator") {
                "STRINGIFY" => return Some(Text(a.words())),
                "NEGATE" => return Some(Number(-a.number()?)),
                _ => {}
            }
            let b = all.get(1)?.as_ref()?;
            Some(match word("operator") {
                "EQUALS" => Flag(same(a, b)),
                "NOT_EQUAL" => Flag(!same(a, b)),
                // One word makes the rest words.
                "ADDITION" if matches!(a, Text(_)) || matches!(b, Text(_)) => Text(a.words() + &b.words()),
                sign => {
                    let (a, b) = (a.number()?, b.number()?);
                    match sign {
                        "ADDITION" => Number(a + b),
                        "SUBTRACTION" => Number(a - b),
                        "MULTIPLY" => Number(a * b),
                        "DIVIDE" if b != 0.0 => Number(a / b),
                        "LESS_THAN" => Flag(a < b),
                        "LESS_THAN_OR_EQUAL" => Flag(a <= b),
                        "GREATER_THAN" => Flag(a > b),
                        "GREATER_THAN_OR_EQUAL" => Flag(a >= b),
                        _ => return None,
                    }
                }
            })
        }
        _ => None,
    }
}
/// A colour as files keep one in an expression.
pub fn color(c: &Value) -> Option<Rgba> {
    let part = |k: &str| c.get(k).and_then(Value::as_f64).unwrap_or(1.0).clamp(0.0, 1.0) as f32;
    c.is_object().then(|| Rgba { r: part("r"), g: part("g"), b: part("b"), a: part("a") })
}
fn same(a: &Worth, b: &Worth) -> bool {
    match (a, b) {
        (Color(a), Color(b)) => a.bits() == b.bits(),
        (Number(a), Number(b)) => said(*a) == said(*b),
        _ => a == b,
    }
}
fn of_variable(d: &Doc, all: &Variables, id: &str, mode: &str, on: Id) -> Option<Worth> {
    let (c, i) = all.find(id)?;
    let c = &all.collections[c];
    let v = &c.variables[i];
    let mode = c.modes.iter().position(|m| m.id == mode).or_else(|| all.mode_on(d, on, c)).unwrap_or(c.shown);
    let css = resolve(c.value(v, mode), &all.shown_on(d, on));
    let css = css.trim();
    match v.kind {
        VariableKind::Number => number_of(css).map(|n| Number(n.0)),
        VariableKind::Flag => Some(Flag(matches!(css, "true" | "1"))),
        VariableKind::Color => Rgba::parse(css).map(Color),
        VariableKind::Text => Some(Text(unquoted(css))),
    }
}
/// Whether a condition holds on a layer. What cannot be read does not.
pub fn holds(d: &Doc, condition: &Value, on: Id) -> bool {
    worth(d, &Variables::of(d), condition, on).is_some_and(|w| w.is_true())
}
/// Gives a variable what an expression is worth on a layer, in every mode: a value set while playing
/// holds whatever the mode. Says whether it changed.
pub(crate) fn set(d: &mut Doc, variable: &str, to: &Value, on: Id) -> bool {
    let mut all = Variables::of(d);
    let Some((c, i)) = all.find(variable) else { return false };
    let c: &Collection = &all.collections[c];
    let (kind, was, modes) = (c.variables[i].kind, c.value(&c.variables[i], c.default_mode), c.modes.len());
    let Some(css) = worth(d, &all, to, on).and_then(|w| w.fits(kind, was)) else { return false };
    for m in 0..modes {
        all.set(variable, m, &css);
    }
    all.save(d, "Play")
}
