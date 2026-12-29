// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What code finds ready: JavaScript's functions for lists, texts and numbers, and those of design JSX for
//! paints, effects and variables.
use crate::run::{Members, Run, Runner, Value, member, put, same, shown};
use std::rc::Rc;

/// The helpers of design JSX, which the editor offers.
pub(crate) const HELPERS: [&str; 15] = [
    "linearGradient", "radialGradient", "angularGradient", "diamondGradient", "solid", "dropShadow", "innerShadow", "layerBlur", "backgroundBlur", "foregroundBlur", "noise", "texture", "glass", "designVar", "defineVars",
];
pub(crate) const GLOBALS: [&str; 24] = [
    "Math", "Array", "Object", "String", "Number", "Boolean", "parseInt", "parseFloat", "isNaN", HELPERS[0], HELPERS[1], HELPERS[2], HELPERS[3], HELPERS[4], HELPERS[5], HELPERS[6], HELPERS[7], HELPERS[8], HELPERS[9], HELPERS[10],
    HELPERS[11], HELPERS[12], HELPERS[13], HELPERS[14],
];
/// A list made from nothing can be this long.
const LONGEST: f64 = 20_000.0;

/// What a helper makes: CSS, under what it is for.
#[derive(Clone, Copy)]
pub(crate) enum For {
    Paint,
    Shadow,
    Blur,
    Behind,
}
impl For {
    fn key(self) -> &'static str {
        match self {
            For::Paint => "css:paint",
            For::Shadow => "css:shadow",
            For::Blur => "css:blur",
            For::Behind => "css:behind",
        }
    }
    /// The CSS a value is for this, if a helper made it.
    pub fn of(self, v: &Value) -> Option<&str> {
        v.get(self.key()).as_str()
    }
}

const NOTHING: Value = Value::Undefined;

fn arg(args: &[Value], i: usize) -> &Value {
    args.get(i).unwrap_or(&NOTHING)
}
fn num(args: &[Value], i: usize, or: f64) -> f64 {
    let v = arg(args, i);
    if v.is_gone() { or } else { v.number() }
}
/// A place from the start, or from the end when it is less than nothing.
fn place(n: f64, len: usize) -> usize {
    (if n < 0.0 { n + len as f64 } else { n }).clamp(0.0, len as f64) as usize
}
fn range(args: &[Value], len: usize) -> (usize, usize) {
    let (a, b) = (place(num(args, 0, 0.0), len), place(num(args, 1, len as f64), len));
    (a, b.max(a))
}
/// The number a text starts with.
pub(crate) fn leading(s: &str) -> f64 {
    let s = s.trim();
    let n = s.bytes().enumerate().take_while(|(i, c)| c.is_ascii_digit() || *c == b'.' || *i == 0 && matches!(c, b'-' | b'+')).count();
    s[..n].parse().unwrap_or(f64::NAN)
}

impl Runner<'_> {
    pub fn known(&mut self, name: &str, args: &[Value]) -> Run<Value> {
        let a = arg(args, 0);
        if let Some(n) = name.strip_prefix("Math.").and_then(|n| math(n, args)) {
            return Ok(Value::Num(n));
        }
        Ok(match name {
            "String" => Value::str(&if args.is_empty() { String::new() } else { a.text() }),
            "Number" => Value::Num(if args.is_empty() { 0.0 } else { a.number() }),
            "Boolean" => Value::Bool(a.truth()),
            "parseInt" | "Number.parseInt" => Value::Num(leading(&a.text()).trunc()),
            "parseFloat" | "Number.parseFloat" => Value::Num(leading(&a.text())),
            "isNaN" | "Number.isNaN" => Value::Bool(a.number().is_nan()),
            "Number.isInteger" => Value::Bool(a.num().is_some_and(|n| n.fract() == 0.0)),
            "Number.isFinite" => Value::Bool(a.num().is_some()),
            "Array.isArray" => Value::Bool(a.list().is_some()),
            "Array.of" => self.list(args.to_vec())?,
            "Array" => match a {
                Value::Num(n) if args.len() == 1 => self.blanks(*n)?,
                _ => self.list(args.to_vec())?,
            },
            "Array.from" => {
                let all = match a {
                    Value::List(_) => a.clone(),
                    Value::Str(_) => {
                        let l = self.spread(a)?;
                        self.list(l)?
                    }
                    _ => {
                        let n = a.get("length").number();
                        self.blanks(n)?
                    }
                };
                if args.len() > 1 { self.method(&all, "map", &args[1..2])? } else { all }
            }
            "Object.keys" | "Object.values" | "Object.entries" => {
                let mut out = vec![];
                for (k, v) in a.object().into_iter().flatten() {
                    out.push(match name {
                        "Object.keys" => Value::Str(k.clone()),
                        "Object.values" => v.clone(),
                        _ => self.list(vec![Value::Str(k.clone()), v.clone()])?,
                    })
                }
                self.list(out)?
            }
            "Object.fromEntries" => {
                let mut out: Members = vec![];
                for x in a.list().unwrap_or(&[]) {
                    self.count(1 + out.len() / 16)?;
                    if let Some([k, v]) = x.list() {
                        put(&mut out, k.text().into(), v.clone())
                    }
                }
                self.object(out)?
            }
            "Object.assign" => {
                let mut out: Members = vec![];
                for (k, v) in args.iter().filter_map(|x| x.object()).flatten() {
                    self.count(1)?;
                    put(&mut out, k.clone(), v.clone())
                }
                self.object(out)?
            }
            "Object.freeze" => a.clone(),
            "linearGradient" | "radialGradient" | "angularGradient" | "diamondGradient" => self.css(For::Paint, gradient(name, a, arg(args, 1)))?,
            "solid" => {
                let c = crate::look::color(if a.get("color").is_gone() { a } else { a.get("color") });
                self.css(For::Paint, c.unwrap_or_default())?
            }
            "dropShadow" | "innerShadow" => self.css(For::Shadow, shadow(name == "innerShadow", a))?,
            "layerBlur" | "foregroundBlur" => self.css(For::Blur, blur(a))?,
            "backgroundBlur" | "glass" => self.css(For::Behind, blur(a))?,
            // Grain has no CSS of its own.
            "noise" | "texture" => self.object(vec![])?,
            "designVar" => {
                let of = if a.get("id").is_gone() { a.text() } else { a.get("id").text() };
                Value::str(&self.token(&of)?)
            }
            "defineVars" => {
                let mut out: Members = vec![];
                for (k, v) in a.object().into_iter().flatten() {
                    out.push((k.clone(), Value::str(&self.token(&v.text())?)))
                }
                self.object(out)?
            }
            _ => return self.wrong(format!("`{name}` is not known.")),
        })
    }
    fn blanks(&mut self, n: f64) -> Run<Value> {
        if n > LONGEST {
            return self.wrong(format!("A list of {} is too long.", shown(n)));
        }
        let n = n.max(0.0) as usize;
        self.count(n / 8)?;
        self.list(vec![Value::Undefined; n])
    }
    fn css(&mut self, of: For, css: String) -> Run<Value> {
        self.object(vec![(of.key().into(), Value::Str(css.into()))])
    }
    /// The variable of the document with this name, as CSS.
    pub fn token(&mut self, name: &str) -> Run<String> {
        match self.tokens.iter().find(|t| t.id == name || t.name == name || t.css == name) {
            Some(t) => Ok(format!("var({})", t.css)),
            None => self.wrong(format!("The document has no variable `{name}`.")),
        }
    }

    pub fn method(&mut self, v: &Value, name: &str, args: &[Value]) -> Run<Value> {
        match v {
            Value::List(l) => self.of_list(v, &l.is, name, args),
            Value::Str(s) => self.of_text(s, name, args),
            Value::Num(n) => Ok(Value::str(&match name {
                "toFixed" => format!("{:.*}", num(args, 0, 0.0).clamp(0.0, 20.0) as usize, near(*n)),
                "toString" => shown(*n),
                "toLocaleString" => thousands(*n),
                _ => return self.wrong(format!("A number has no `{name}`.")),
            })),
            _ if name == "toString" => Ok(Value::str(&v.text())),
            _ => self.wrong(format!("`{name}` is not a function.")),
        }
    }
    fn of_text(&mut self, s: &Rc<str>, name: &str, args: &[Value]) -> Run<Value> {
        let a = arg(args, 0);
        let word = if a.is_gone() { String::new() } else { a.text() };
        self.count(s.len() / 32)?;
        let cut = |from: usize, to: usize| Value::Str(s.chars().skip(from).take(to - from).collect::<String>().into());
        let len = s.chars().count();
        Ok(match name {
            "toString" => Value::Str(s.clone()),
            "toUpperCase" | "toLocaleUpperCase" => self.text(s.to_uppercase())?,
            "toLowerCase" | "toLocaleLowerCase" => self.text(s.to_lowercase())?,
            "trim" => Value::str(s.trim()),
            "trimStart" => Value::str(s.trim_start()),
            "trimEnd" => Value::str(s.trim_end()),
            "includes" => Value::Bool(s.contains(&*word)),
            "startsWith" => Value::Bool(s.starts_with(&*word)),
            "endsWith" => Value::Bool(s.ends_with(&*word)),
            "concat" => self.text(args.iter().fold(s.to_string(), |s, x| s + &x.text()))?,
            "repeat" => {
                let n = num(args, 0, 0.0).max(0.0);
                if n * s.len() as f64 > 100_000.0 {
                    return self.wrong("This text is too long.");
                }
                self.text(s.repeat(n as usize))?
            }
            "slice" | "substring" => {
                let (from, to) = range(args, len);
                cut(from, to)
            }
            "charAt" | "at" => {
                let n = num(args, 0, 0.0);
                let from = if n < 0.0 { n + len as f64 } else { n };
                if from >= 0.0 && from < len as f64 {
                    cut(from as usize, from as usize + 1)
                } else if name == "at" {
                    Value::Undefined
                } else {
                    Value::str("")
                }
            }
            "indexOf" => Value::Num(s.find(&*word).map_or(-1.0, |i| s[..i].chars().count() as f64)),
            "split" => {
                let all = if a.is_gone() {
                    vec![Value::Str(s.clone())]
                } else if word.is_empty() {
                    self.spread(&Value::Str(s.clone()))?
                } else {
                    s.split(&*word).map(Value::str).collect()
                };
                self.count(all.len() / 4)?;
                self.list(all)?
            }
            "replaceAll" | "replace" => {
                let to = arg(args, 1).text();
                if word.is_empty() || to.len().saturating_mul(s.len()) > 1 << 24 {
                    return Ok(Value::Str(s.clone()));
                }
                self.text(if name == "replace" { s.replacen(&*word, &to, 1) } else { s.replace(&*word, &to) })?
            }
            "padStart" | "padEnd" => {
                let fill = if args.len() > 1 { args[1].text() } else { " ".into() };
                let need = (num(args, 0, 0.0).clamp(0.0, 1000.0) as usize).saturating_sub(len);
                let pad: String = fill.chars().cycle().take(need).collect();
                Value::Str(if name == "padStart" { pad + s } else { s.to_string() + &pad }.into())
            }
            _ => return self.wrong(format!("A text has no `{name}`.")),
        })
    }
    fn of_list(&mut self, v: &Value, l: &[Value], name: &str, args: &[Value]) -> Run<Value> {
        let f = arg(args, 0);
        self.count(l.len() / 8)?;
        Ok(match name {
            "map" | "filter" | "forEach" | "some" | "every" | "find" | "findIndex" | "flatMap" => {
                let mut out = vec![];
                for (i, x) in l.iter().enumerate() {
                    let is = self.call(f, vec![x.clone(), Value::Num(i as f64), v.clone()])?;
                    match name {
                        "map" => out.push(is),
                        "flatMap" => match is.list() {
                            Some(l) => out.extend(l.iter().cloned()),
                            None => out.push(is),
                        },
                        "filter" if is.truth() => out.push(x.clone()),
                        "some" if is.truth() => return Ok(Value::Bool(true)),
                        "every" if !is.truth() => return Ok(Value::Bool(false)),
                        "find" if is.truth() => return Ok(x.clone()),
                        "findIndex" if is.truth() => return Ok(Value::Num(i as f64)),
                        _ => {}
                    }
                    self.count(1)?
                }
                match name {
                    "some" => Value::Bool(false),
                    "every" => Value::Bool(true),
                    "find" | "forEach" => Value::Undefined,
                    "findIndex" => Value::Num(-1.0),
                    _ => self.list(out)?,
                }
            }
            "reduce" => {
                let mut all = l.iter().enumerate();
                let mut sum = match args.get(1).cloned().or_else(|| all.next().map(|x| x.1.clone())) {
                    Some(s) => s,
                    None => return self.wrong("There is nothing to reduce."),
                };
                for (i, x) in all {
                    sum = self.call(f, vec![sum, x.clone(), Value::Num(i as f64)])?
                }
                sum
            }
            "sort" | "toSorted" => {
                let mut out = l.to_vec();
                let mut failed = None;
                let mut order = |a: &Value, b: &Value| {
                    if failed.is_some() {
                        return std::cmp::Ordering::Equal;
                    }
                    if f.is_gone() {
                        return a.text().cmp(&b.text());
                    }
                    match self.call(f, vec![a.clone(), b.clone()]) {
                        Ok(v) => v.number().partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal),
                        Err(e) => {
                            failed = Some(e);
                            std::cmp::Ordering::Equal
                        }
                    }
                };
                // By hand: the standard sort may stop at an order that contradicts itself.
                merge(&mut out, &mut order);
                match failed {
                    Some(e) => return Err(e),
                    None => self.list(out)?,
                }
            }
            "join" => {
                let by = if args.is_empty() { ",".into() } else { f.text() };
                let words: Vec<String> = l.iter().map(|x| if x.is_gone() { String::new() } else { x.text() }).collect();
                self.text(words.join(&by))?
            }
            "slice" => {
                let (from, to) = range(args, l.len());
                self.list(l[from..to].to_vec())?
            }
            "concat" => {
                let mut out = l.to_vec();
                for x in args {
                    match x.list() {
                        Some(l) => out.extend(l.iter().cloned()),
                        None => out.push(x.clone()),
                    }
                }
                self.count(out.len() / 8)?;
                self.list(out)?
            }
            "reverse" | "toReversed" => self.list(l.iter().rev().cloned().collect())?,
            "includes" => Value::Bool(l.iter().any(|x| same(x, f))),
            "indexOf" => Value::Num(l.iter().position(|x| same(x, f)).map_or(-1.0, |i| i as f64)),
            "at" => {
                let n = f.number();
                let i = if n < 0.0 { n + l.len() as f64 } else { n };
                if i >= 0.0 { l.get(i as usize).cloned() } else { None }.unwrap_or(Value::Undefined)
            }
            "fill" => self.list(vec![f.clone(); l.len()])?,
            "keys" => self.list((0..l.len()).map(|i| Value::Num(i as f64)).collect())?,
            "values" => v.clone(),
            "entries" => {
                let mut out = vec![];
                for (i, x) in l.iter().enumerate() {
                    out.push(self.list(vec![Value::Num(i as f64), x.clone()])?)
                }
                self.list(out)?
            }
            "flat" => {
                let mut out = vec![];
                for x in l {
                    match x.list() {
                        Some(l) => out.extend(l.iter().cloned()),
                        None => out.push(x.clone()),
                    }
                }
                self.count(out.len() / 8)?;
                self.list(out)?
            }
            "toString" => Value::str(&v.text()),
            "push" | "pop" | "shift" | "unshift" | "splice" => return self.wrong(format!("`{name}` would change a list: make a new one, `[...list, item]`.")),
            _ => return self.wrong(format!("A list has no `{name}`.")),
        })
    }
}

fn merge(l: &mut Vec<Value>, order: &mut dyn FnMut(&Value, &Value) -> std::cmp::Ordering) {
    if l.len() < 2 {
        return;
    }
    let mut right = l.split_off(l.len() / 2);
    merge(l, order);
    merge(&mut right, order);
    let (mut a, mut b) = (std::mem::take(l).into_iter().peekable(), right.into_iter().peekable());
    while let (Some(x), Some(y)) = (a.peek(), b.peek()) {
        let from = if order(x, y).is_gt() { &mut b } else { &mut a };
        l.extend(from.next())
    }
    l.extend(a);
    l.extend(b)
}

fn math(name: &str, args: &[Value]) -> Option<f64> {
    let (a, b) = (num(args, 0, f64::NAN), num(args, 1, f64::NAN));
    Some(match name {
        "min" => args.iter().map(Value::number).fold(f64::INFINITY, f64::min),
        "max" => args.iter().map(Value::number).fold(f64::NEG_INFINITY, f64::max),
        "round" => (a + 0.5).floor(),
        "floor" => a.floor(),
        "ceil" => a.ceil(),
        "trunc" => a.trunc(),
        "abs" => a.abs(),
        "sign" => if a == 0.0 { 0.0 } else { a.signum() },
        "sqrt" => a.sqrt(),
        "cbrt" => a.cbrt(),
        "sin" => a.sin(),
        "cos" => a.cos(),
        "tan" => a.tan(),
        "asin" => a.asin(),
        "acos" => a.acos(),
        "atan" => a.atan(),
        "atan2" => a.atan2(b),
        "pow" => a.powf(b),
        "hypot" => args.iter().map(|v| v.number().powi(2)).sum::<f64>().sqrt(),
        "exp" => a.exp(),
        "log" => a.ln(),
        "log2" => a.log2(),
        "log10" => a.log10(),
        // The same code draws the same thing each time.
        "random" => 0.5,
        _ => return None,
    })
}

/// A number a hair above the one that a computer keeps for `1.005`, so that it rounds as people expect.
fn near(n: f64) -> f64 {
    n + n * f64::EPSILON
}
/// `1,240.5`
fn thousands(n: f64) -> String {
    let all = shown((n.abs() * 1000.0).round() / 1000.0);
    let (whole, rest) = all.split_at(all.find('.').unwrap_or(all.len()));
    let mut out = String::from(if n < 0.0 { "-" } else { "" });
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            out.push(',')
        }
        out.push(c)
    }
    out + rest
}

fn radius(v: &Value) -> f64 {
    v.num().or(v.get("radius").num()).or(v.get("blur").num()).unwrap_or(8.0)
}
fn blur(v: &Value) -> String {
    format!("blur({}px)", shown(radius(v)))
}
/// A shadow of Figma's words as one of `box-shadow`.
fn shadow(inner: bool, o: &Value) -> String {
    let from = if o.get("offset").object().is_some() { o.get("offset") } else { o };
    let n = |v: &Value, or: f64| format!("{}px", shown(v.num().unwrap_or(or)));
    let tint = crate::look::color(o.get("color")).unwrap_or_else(|| "rgba(0, 0, 0, 0.25)".into());
    format!("{}{} {} {}px {} {tint}", if inner { "inset " } else { "" }, n(from.get("x"), 0.0), n(from.get("y"), 4.0), shown(radius(o)), n(o.get("spread"), 0.0))
}

/// Stops and options as a gradient of CSS.
fn gradient(name: &str, stops: &Value, options: &Value) -> String {
    let mut list = String::new();
    for s in stops.list().unwrap_or(&[]) {
        let (tint, at) = match s.list() {
            Some(two) => (arg(two, 0), arg(two, 1)),
            None => (s.get("color"), s.get("position")),
        };
        list += &format!(", {}", crate::look::color(tint).unwrap_or_else(|| tint.text()));
        if let Some(n) = at.num() {
            list += &format!(" {}%", shown((n * 100_000.0).round() / 1000.0))
        }
    }
    let list = list.strip_prefix(", ").unwrap_or("");
    match name {
        "radialGradient" | "diamondGradient" => format!("radial-gradient({list})"),
        "angularGradient" => format!("conic-gradient(from 90deg, {list})"),
        _ => {
            // Without a transform it runs from left to right.
            let angle = match options.get("transform").object() {
                Some(t) => member(t, "m00").number().atan2(-member(t, "m01").number()).to_degrees().rem_euclid(360.0),
                None => options.get("angle").num().unwrap_or(90.0),
            };
            format!("linear-gradient({}deg, {list})", shown((angle * 100.0).round() / 100.0))
        }
    }
}
