// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Expressions as a person types them, `count + 1` or `not {Is open} and total >= 3`, to and from the way
//! files keep them. What they are worth is in `expr`.
use kalka_parts::variables::Variables;
use kalka_style::Rgba;
use serde_json::{Value, json};

/// How deep an expression may go. A file can hold anything.
const DEEP: usize = 40;

/// Each sign between two sides: how tightly it holds them, how it is typed, its name in files. The first
/// spelling is the one shown.
const SIGNS: [(u8, &[&str], &str); 12] = [
    (1, &["or", "||"], "OR"),
    (2, &["and", "&&"], "AND"),
    (4, &["==", "="], "EQUALS"),
    (4, &["!="], "NOT_EQUAL"),
    (4, &["<="], "LESS_THAN_OR_EQUAL"),
    (4, &["<"], "LESS_THAN"),
    (4, &[">="], "GREATER_THAN_OR_EQUAL"),
    (4, &[">"], "GREATER_THAN"),
    (5, &["+"], "ADDITION"),
    (5, &["-"], "SUBTRACTION"),
    (6, &["*"], "MULTIPLY"),
    (6, &["/"], "DIVIDE"),
];
const NOT: u8 = 3;
const COMPARES: u8 = 4;
const MINUS: u8 = 7;

/// Why what is typed is no expression.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Bad {
    /// Something is missing, or has nothing to do there.
    Form,
    /// No variable has this name, or no mode of it.
    Unknown(String),
}

fn is_name(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '/' | '.')
}
fn is_taken(word: &str) -> bool {
    ["and", "or", "not", "true", "false"].iter().any(|w| word.eq_ignore_ascii_case(w))
}

// ---- from words

struct Reader<'a> {
    vars: &'a Variables,
    rest: &'a str,
    deep: usize,
}
/// Reads what is typed.
pub fn read(vars: &Variables, typed: &str) -> Result<Value, Bad> {
    let mut r = Reader { vars, rest: typed.trim(), deep: 0 };
    let out = r.above(0)?;
    if r.rest.trim_start().is_empty() { Ok(out) } else { Err(Bad::Form) }
}
fn joined(sign: &str, of: Vec<Value>) -> Value {
    json!({"type": "EXPRESSION", "operator": sign, "operands": of})
}
fn plain(v: impl Into<Value>) -> Value {
    json!({"type": "VALUE", "value": v.into()})
}
impl<'a> Reader<'a> {
    /// Takes a sign or a word, whole, if it comes next.
    fn takes(&mut self, sign: &str) -> bool {
        self.rest = self.rest.trim_start();
        let Some(head) = self.rest.get(..sign.len()).filter(|h| h.eq_ignore_ascii_case(sign)) else { return false };
        let after = &self.rest[head.len()..];
        if head.ends_with(char::is_alphabetic) && after.starts_with(is_name) {
            return false;
        }
        self.rest = after;
        true
    }
    /// What comes, with the signs that hold tighter than `rank`.
    fn above(&mut self, rank: u8) -> Result<Value, Bad> {
        self.deep += 1;
        if self.deep > DEEP {
            return Err(Bad::Form);
        }
        // Not "!=": nothing comes before it.
        let mut left = if rank <= NOT && (self.takes("not") || self.takes("!")) { joined("NOT", vec![self.above(NOT - 1)?]) } else { self.one()? };
        let mut most = u8::MAX;
        loop {
            let before = self.rest;
            let Some((r, _, name)) = SIGNS.iter().find(|s| s.0 > rank && s.0 <= most && s.1.iter().any(|w| self.takes(w))) else { break };
            // `a < b < c` is not what it seems.
            if *r == COMPARES && most == COMPARES {
                self.rest = before;
                return Err(Bad::Form);
            }
            left = joined(name, vec![left, self.above(*r)?]);
            most = *r
        }
        self.deep -= 1;
        Ok(left)
    }
    fn one(&mut self) -> Result<Value, Bad> {
        if self.takes("-") {
            self.deep += 1;
            if self.deep > DEEP {
                return Err(Bad::Form);
            }
            let of = self.one()?;
            self.deep -= 1;
            return Ok(match of["value"].as_f64() {
                Some(n) if of["type"] == "VALUE" => plain(number(-n)),
                _ => joined("NEGATE", vec![of]),
            });
        }
        if self.takes("(") {
            let of = self.above(0)?;
            return if self.takes(")") { Ok(of) } else { Err(Bad::Form) };
        }
        self.rest = self.rest.trim_start();
        let rest = self.rest;
        match rest.chars().next().ok_or(Bad::Form)? {
            c @ ('"' | '\'') => self.text(c),
            '#' => {
                let end = rest[1..].find(|c: char| !c.is_ascii_hexdigit()).map_or(rest.len(), |i| i + 1);
                self.rest = &rest[end..];
                let c = Rgba::parse(&rest[..end]).ok_or(Bad::Form)?;
                Ok(plain(json!({"r": c.r, "g": c.g, "b": c.b, "a": c.a})))
            }
            '{' => {
                let end = rest.find('}').ok_or(Bad::Form)?;
                self.rest = &rest[end + 1..];
                self.variable(rest[1..end].trim())
            }
            c if c.is_ascii_digit() || c == '.' => {
                let end = rest.find(|c: char| !c.is_ascii_digit() && c != '.').unwrap_or(rest.len());
                self.rest = &rest[end..];
                // `3rd` is a name that needs its braces.
                let n = rest[..end].parse::<f64>().ok().filter(|n| n.is_finite() && !self.rest.starts_with(is_name));
                n.map(|n| plain(number(n))).ok_or(Bad::Form)
            }
            c if is_name(c) => {
                let mut end = rest.find(|c| !is_name(c)).unwrap_or(rest.len());
                // Names have slashes: `count/2` is one only if a variable is called so.
                if named(self.vars, &rest[..end]).is_none()
                    && let Some((i, _)) = rest[..end].match_indices('/').rfind(|(i, _)| named(self.vars, &rest[..*i]).is_some())
                {
                    end = i
                }
                self.rest = &rest[end..];
                match &rest[..end] {
                    w if w.eq_ignore_ascii_case("true") => Ok(plain(true)),
                    w if w.eq_ignore_ascii_case("false") => Ok(plain(false)),
                    w if is_taken(w) => Err(Bad::Form),
                    w => self.variable(w),
                }
            }
            _ => Err(Bad::Form),
        }
    }
    /// Words between quotes, where `\` gives the next letter as it is.
    fn text(&mut self, quote: char) -> Result<Value, Bad> {
        let mut out = String::new();
        let mut all = self.rest.char_indices().skip(1);
        while let Some((i, c)) = all.next() {
            if c == quote {
                self.rest = &self.rest[i + 1..];
                return Ok(plain(out));
            }
            out.push(if c == '\\' { all.next().ok_or(Bad::Form)?.1 } else { c })
        }
        Err(Bad::Form)
    }
    fn variable(&mut self, name: &str) -> Result<Value, Bad> {
        let (c, v) = named(self.vars, name).ok_or_else(|| Bad::Unknown(name.into()))?;
        let mut out = json!({"type": "VARIABLE", "variableId": v});
        if self.rest.starts_with('[') {
            let end = self.rest.find(']').ok_or(Bad::Form)?;
            let mode = self.rest[1..end].trim();
            let m = self.vars.collections[c].modes.iter().find(|m| m.name == mode).ok_or_else(|| Bad::Unknown(format!("{name}[{mode}]")))?;
            out["modeId"] = m.id.as_str().into();
            self.rest = &self.rest[end + 1..]
        }
        Ok(out)
    }
}
/// The collection and the id of the variable a name means. One that two collections have goes by the
/// first, the other is told apart by its collection: `Theme/ground`.
fn named<'a>(vars: &'a Variables, name: &str) -> Option<(usize, &'a str)> {
    let all = || vars.collections.iter().enumerate().flat_map(|(i, c)| c.variables.iter().map(move |v| (i, c, v)));
    let full = |c: &str, v: &str| name.strip_prefix(c).and_then(|r| r.strip_prefix('/')) == Some(v);
    all().find(|x| x.2.name == name).or_else(|| all().find(|x| full(&x.1.name, &x.2.name))).map(|x| (x.0, x.2.id.as_str()))
}
/// A whole number is written without its point.
fn number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 { (n as i64).into() } else { n.into() }
}

// ---- to words

/// An expression as it would be typed; none when no words say all of it.
pub fn show(vars: &Variables, e: &Value) -> Option<String> {
    under(vars, e, 0, 0)
}
fn under(vars: &Variables, e: &Value, rank: u8, deep: usize) -> Option<String> {
    if deep > DEEP {
        return None;
    }
    match e["type"].as_str()? {
        "VALUE" => match &e["value"] {
            Value::Number(n) => Some(super::expr::said(n.as_f64()?)),
            Value::Bool(b) => Some(b.to_string()),
            Value::String(s) => Some(format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))),
            c @ Value::Object(_) => super::expr::color(c).map(Rgba::css),
            _ => None,
        },
        "VARIABLE" => {
            let id = e["variableId"].as_str()?;
            let (c, i) = vars.find(id)?;
            let c = &vars.collections[c];
            let v = &c.variables[i];
            let means = |name: &str| named(vars, name).is_some_and(|n| n.1 == id) && !name.contains('}');
            let name = Some(v.name.clone()).filter(|n| means(n)).or_else(|| Some(format!("{}/{}", c.name, v.name)).filter(|n| means(n)))?;
            let bare = name.starts_with(|c: char| c.is_alphabetic() || c == '_') && name.chars().all(is_name) && !is_taken(&name);
            let name = if bare { name } else { format!("{{{name}}}") };
            match e["modeId"].as_str().filter(|m| !m.is_empty()) {
                Some(m) => c.modes.iter().find(|x| x.id == m && !x.name.contains(']')).map(|m| format!("{name}[{}]", m.name)),
                None => Some(name),
            }
        }
        "EXPRESSION" => {
            let of = e["operands"].as_array()?;
            let say = |i: usize, rank: u8| under(vars, of.get(i)?, rank, deep + 1);
            let (own, out) = match (e["operator"].as_str()?, of.len()) {
                ("NOT", 1) => (NOT, format!("not {}", say(0, NOT)?)),
                ("NEGATE", 1) => (MINUS, format!("-{}", say(0, MINUS)?)),
                // Another app says these of what is used as words or as a yes: here it goes by itself.
                ("STRINGIFY" | "IS_TRUTHY", 1) => return say(0, rank),
                (name, 2) => {
                    let s = SIGNS.iter().find(|s| s.2 == name)?;
                    let left = if s.0 == COMPARES { s.0 + 1 } else { s.0 };
                    (s.0, format!("{} {} {}", say(0, left)?, s.1[0], say(1, s.0 + 1)?))
                }
                // Several in one, as `a and b and c`.
                (name @ ("AND" | "OR"), 3..) => {
                    let s = SIGNS.iter().find(|s| s.2 == name)?;
                    (s.0, (0..of.len()).map(|i| say(i, s.0 + 1)).collect::<Option<Vec<_>>>()?.join(&format!(" {} ", s.1[0])))
                }
                _ => return None,
            };
            Some(if own < rank { format!("({out})") } else { out })
        }
        _ => None,
    }
}
