// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What code is worth. Everything it can ask for is made here: no file, no network, no clock, and only so
//! many steps, so that code from anywhere can be drawn while it is typed.
use crate::Token;
use crate::syntax::{Body, Element, Expr, Function, Item, Key, Node, Op, Param, Pattern, Problem, Step};
use std::rc::Rc;

#[derive(Clone, Debug)]
pub(crate) enum Value {
    Undefined,
    Null,
    Bool(bool),
    Num(f64),
    Str(Rc<str>),
    List(Rc<Held<Vec<Value>>>),
    Object(Rc<Held<Members>>),
    /// A function of the code, and where it was made.
    Function(Rc<Function>, usize),
    /// One that is always there: `Math.max`.
    Known(Rc<str>),
    Element(Rc<Held<Made>>),
}
pub(crate) type Members = Vec<(Rc<str>, Value)>;
/// What holds other values, and how deep they go: nothing deeper than `DEEPEST` is made, so that going
/// through one never runs out of stack.
#[derive(Debug)]
pub(crate) struct Held<T> {
    deep: u32,
    pub is: T,
}
#[derive(Debug)]
pub(crate) struct Made {
    pub tag: Rc<str>,
    pub props: Members,
    pub kids: Vec<Value>,
    /// Where the code has it.
    pub at: usize,
}
const DEEPEST: u32 = 150;
/// How many steps code can take, and how many calls can wait for one another.
const STEPS: usize = 400_000;
const CALLS: usize = 1_500;
const LONGEST: usize = 1 << 20;

pub(crate) type Run<T> = Result<T, Problem>;

struct Scope {
    names: Members,
    up: usize,
}
const TOP: usize = usize::MAX;

pub(crate) struct Runner<'a> {
    pub code: &'a str,
    pub tokens: &'a [Token],
    scopes: Vec<Scope>,
    steps: usize,
    calls: usize,
    /// Where the code is now, for what goes wrong.
    pub at: usize,
}

impl Value {
    pub fn str(s: &str) -> Value {
        Value::Str(s.into())
    }
    pub fn is_gone(&self) -> bool {
        matches!(self, Value::Undefined | Value::Null)
    }
    pub fn truth(&self) -> bool {
        match self {
            Value::Undefined | Value::Null => false,
            Value::Bool(b) => *b,
            Value::Num(n) => *n != 0.0 && !n.is_nan(),
            Value::Str(s) => !s.is_empty(),
            _ => true,
        }
    }
    pub fn text(&self) -> String {
        match self {
            Value::Undefined => "undefined".into(),
            Value::Null => "null".into(),
            Value::Bool(b) => b.to_string(),
            Value::Num(n) => shown(*n),
            Value::Str(s) => s.to_string(),
            Value::List(l) => l.is.iter().map(|v| if v.is_gone() { String::new() } else { v.text() }).collect::<Vec<_>>().join(","),
            Value::Function(..) | Value::Known(_) => "function".into(),
            Value::Object(_) | Value::Element(_) => "[object Object]".into(),
        }
    }
    pub fn number(&self) -> f64 {
        match self {
            Value::Null | Value::Bool(false) => 0.0,
            Value::Bool(true) => 1.0,
            Value::Num(n) => *n,
            Value::Str(s) if s.trim().is_empty() => 0.0,
            Value::Str(s) => s.trim().parse().unwrap_or(f64::NAN),
            _ => f64::NAN,
        }
    }
    /// A number written as one.
    pub fn num(&self) -> Option<f64> {
        if let Value::Num(n) = self { Some(*n).filter(|n| n.is_finite()) } else { None }
    }
    pub fn as_str(&self) -> Option<&str> {
        if let Value::Str(s) = self { Some(s) } else { None }
    }
    pub fn list(&self) -> Option<&[Value]> {
        if let Value::List(l) = self { Some(&l.is) } else { None }
    }
    pub fn object(&self) -> Option<&Members> {
        if let Value::Object(o) = self { Some(&o.is) } else { None }
    }
    /// A member of an object, `Undefined` for none.
    pub fn get(&self, name: &str) -> &Value {
        self.object().map_or(&Value::Undefined, |o| member(o, name))
    }
    fn deep(&self) -> u32 {
        match self {
            Value::List(l) => l.deep,
            Value::Object(o) => o.deep,
            Value::Element(e) => e.deep,
            _ => 0,
        }
    }
}
pub(crate) fn member<'v>(m: &'v Members, name: &str) -> &'v Value {
    m.iter().rev().find(|x| &*x.0 == name).map_or(&Value::Undefined, |x| &x.1)
}
pub(crate) fn put(m: &mut Members, name: Rc<str>, v: Value) {
    match m.iter_mut().find(|x| x.0 == name) {
        Some(x) => x.1 = v,
        None => m.push((name, v)),
    }
}
/// `===`; lists, objects and functions are the same when they are one.
pub(crate) fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Undefined, Value::Undefined) | (Value::Null, Value::Null) => true,
        (Value::Bool(a), Value::Bool(b)) => a == b,
        (Value::Num(a), Value::Num(b)) => a == b,
        (Value::Str(a), Value::Str(b)) => a == b,
        (Value::List(a), Value::List(b)) => Rc::ptr_eq(a, b),
        (Value::Object(a), Value::Object(b)) => Rc::ptr_eq(a, b),
        (Value::Element(a), Value::Element(b)) => Rc::ptr_eq(a, b),
        (Value::Function(a, x), Value::Function(b, y)) => Rc::ptr_eq(a, b) && x == y,
        (Value::Known(a), Value::Known(b)) => a == b,
        _ => false,
    }
}

/// A number as JavaScript writes it, without the last digits that sums leave wrong.
pub(crate) fn shown(n: f64) -> String {
    if n.is_nan() {
        return "NaN".into();
    }
    if n.is_infinite() {
        return if n > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if n.abs() >= 1e15 {
        return format!("{n}");
    }
    let s = format!("{n:.10}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.into() }
}

/// The function that is the component of a module: what it exports, or its last one.
pub(crate) fn component_in(steps: &[Step]) -> Option<(Option<&Rc<str>>, &Rc<Function>)> {
    let named = |name: &str| {
        steps.iter().rev().find_map(|s| match s {
            Step::Let(Pattern::Name(n), Node { is: Expr::Function(f), .. }) if name.is_empty() || &**n == name => Some((Some(n), f)),
            _ => None,
        })
    };
    let last = steps.iter().rev().find_map(|s| match s {
        Step::Value(Node { is: Expr::Function(f), .. }) => Some((None, f)),
        Step::Value(Node { is: Expr::Name(n), .. }) => named(n),
        _ => None,
    });
    last.or_else(|| if steps.iter().any(|s| matches!(s, Step::Value(_) | Step::Return(_) | Step::If(..))) { None } else { named("") })
}

impl<'a> Runner<'a> {
    pub fn new(code: &'a str, tokens: &'a [Token]) -> Runner<'a> {
        Runner { code, tokens, scopes: vec![Scope { names: vec![], up: TOP }], steps: 0, calls: 0, at: 0 }
    }
    pub fn wrong<T>(&self, why: impl Into<String>) -> Run<T> {
        Err(Problem::new(self.code, self.at, why))
    }
    /// Counts work: a step for each value, and more for a long one.
    pub fn count(&mut self, steps: usize) -> Run<()> {
        self.steps += steps;
        if self.steps > STEPS { self.wrong("The code goes on without end.") } else { Ok(()) }
    }

    // ---- making values

    fn held<T>(&mut self, is: T, len: usize, deep: u32) -> Run<Rc<Held<T>>> {
        self.count(len / 8)?;
        if deep >= DEEPEST { self.wrong("This is nested without end.") } else { Ok(Rc::new(Held { deep: deep + 1, is })) }
    }
    pub fn list(&mut self, l: Vec<Value>) -> Run<Value> {
        let deep = l.iter().map(Value::deep).max().unwrap_or(0);
        Ok(Value::List(self.held(l, 0, deep)?))
    }
    pub fn object(&mut self, m: Members) -> Run<Value> {
        let deep = m.iter().map(|x| x.1.deep()).max().unwrap_or(0);
        Ok(Value::Object(self.held(m, 0, deep)?))
    }
    pub fn made(&mut self, m: Made) -> Run<Value> {
        let deep = m.props.iter().map(|x| &x.1).chain(&m.kids).map(Value::deep).max().unwrap_or(0);
        Ok(Value::Element(self.held(m, 0, deep)?))
    }
    pub fn text(&mut self, s: String) -> Run<Value> {
        self.count(s.len() / 32)?;
        if s.len() > LONGEST { self.wrong("This text is too long.") } else { Ok(Value::Str(s.into())) }
    }

    // ---- names

    fn open(&mut self, up: usize) -> usize {
        self.scopes.push(Scope { names: vec![], up });
        self.scopes.len() - 1
    }
    fn say(&mut self, scope: usize, name: &Rc<str>, v: Value) {
        put(&mut self.scopes[scope].names, name.clone(), v)
    }
    fn find(&self, name: &str, mut scope: usize) -> Option<Value> {
        while let Some(s) = self.scopes.get(scope) {
            if let Some(x) = s.names.iter().rev().find(|x| &*x.0 == name) {
                return Some(x.1.clone());
            }
            scope = s.up
        }
        crate::known::GLOBALS.contains(&name).then(|| Value::Known(name.into()))
    }
    fn take_apart(&mut self, to: &Pattern, v: Value, scope: usize) -> Run<()> {
        match to {
            Pattern::Name(n) => self.say(scope, n, v),
            Pattern::Object(members, rest) => {
                if v.is_gone() {
                    return self.wrong(format!("Nothing can be taken from {}.", v.text()));
                }
                for (k, p) in members {
                    let one = self.asked(&v, k)?;
                    self.param(p, one, scope)?
                }
                if let Some(r) = rest {
                    let left = v.object().map(|o| o.iter().filter(|x| !members.iter().any(|m| m.0 == x.0)).cloned().collect()).unwrap_or_default();
                    let left = self.object(left)?;
                    self.say(scope, r, left)
                }
            }
            Pattern::List(items, rest) => {
                let all = self.spread(&v)?;
                for (i, p) in items.iter().enumerate() {
                    if let Some(p) = p {
                        self.param(p, all.get(i).cloned().unwrap_or(Value::Undefined), scope)?
                    }
                }
                if let Some(r) = rest {
                    let left = self.list(all.get(items.len()..).unwrap_or(&[]).to_vec())?;
                    self.say(scope, r, left)
                }
            }
        }
        Ok(())
    }
    fn param(&mut self, p: &Param, v: Value, scope: usize) -> Run<()> {
        let v = match &p.or {
            Some(or) if matches!(v, Value::Undefined) => self.value(or, scope)?,
            _ => v,
        };
        self.take_apart(&p.to, v, scope)
    }

    // ---- statements

    /// Does what a program says, and gives what each of its values is.
    pub fn program(&mut self, steps: &[Step]) -> Run<Vec<Value>> {
        let mut shown = vec![];
        self.show(steps, 0, &mut shown)?;
        // A component by itself, as a module exports it, is drawn once.
        if !shown.iter().any(|v| holds_element(v, 0)) {
            let last = steps.iter().rev().find_map(|s| match s {
                Step::Let(Pattern::Name(n), _) => Some(self.find(n, 0)),
                Step::Value(_) | Step::Return(_) => Some(shown.last().cloned()),
                _ => None,
            });
            if let Some(Some(f @ Value::Function(..))) = last {
                let nothing = self.object(vec![])?;
                return Ok(vec![self.call(&f, vec![nothing])?]);
            }
        }
        Ok(shown)
    }
    /// What the component of a module draws when it is given `props`; a program without one is drawn as it is.
    pub fn component(&mut self, steps: &[Step], props: Members) -> Run<Vec<Value>> {
        let mut shown = vec![];
        self.show(steps, 0, &mut shown)?;
        let Some((name, _)) = component_in(steps) else { return Ok(shown) };
        let f = match name {
            Some(n) => self.find(n, 0),
            None => shown.into_iter().rev().find(|v| matches!(v, Value::Function(..))),
        };
        let props = self.object(props)?;
        Ok(vec![self.call(&f.unwrap_or(Value::Undefined), vec![props])?])
    }
    /// The statements of the page itself, where every value is drawn. `true` once one returns.
    fn show(&mut self, steps: &[Step], scope: usize, out: &mut Vec<Value>) -> Run<bool> {
        self.names_of_functions(steps, scope);
        for s in steps {
            match s {
                Step::Value(n) => out.push(self.value(n, scope)?),
                Step::Return(n) => {
                    if let Some(n) = n {
                        out.push(self.value(n, scope)?)
                    }
                    return Ok(true);
                }
                Step::If(when, then, or) => {
                    let inner = self.open(scope);
                    let steps = if self.value(when, scope)?.truth() { then } else { or };
                    if self.show(steps, inner, out)? {
                        return Ok(true);
                    }
                }
                Step::Block(b) => {
                    let inner = self.open(scope);
                    if self.show(b, inner, out)? {
                        return Ok(true);
                    }
                }
                Step::Let(to, n) => {
                    let v = self.value(n, scope)?;
                    self.take_apart(to, v, scope)?
                }
            }
        }
        Ok(false)
    }
    /// Functions can be called above where they are written.
    fn names_of_functions(&mut self, steps: &[Step], scope: usize) {
        for s in steps {
            if let Step::Let(Pattern::Name(n), Node { is: Expr::Function(f), .. }) = s {
                self.say(scope, n, Value::Function(f.clone(), scope))
            }
        }
    }
    /// The statements of a function; what it returns, once it does.
    fn steps(&mut self, steps: &[Step], scope: usize) -> Run<Option<Value>> {
        self.names_of_functions(steps, scope);
        for s in steps {
            let done = match s {
                Step::Let(to, n) => {
                    let v = self.value(n, scope)?;
                    self.take_apart(to, v, scope)?;
                    None
                }
                Step::Value(n) => {
                    self.value(n, scope)?;
                    None
                }
                Step::Return(None) => Some(Value::Undefined),
                Step::Return(Some(n)) => Some(self.value(n, scope)?),
                Step::If(when, then, or) => {
                    let steps = if self.value(when, scope)?.truth() { then } else { or };
                    let inner = self.open(scope);
                    self.steps(steps, inner)?
                }
                Step::Block(b) => {
                    let inner = self.open(scope);
                    self.steps(b, inner)?
                }
            };
            if done.is_some() {
                return Ok(done);
            }
        }
        Ok(None)
    }

    // ---- values

    pub fn call(&mut self, f: &Value, args: Vec<Value>) -> Run<Value> {
        let (f, made) = match f {
            Value::Known(name) => return self.known(name, &args),
            Value::Function(f, made) => (f, *made),
            _ => return self.wrong(format!("{} is not a function.", f.text())),
        };
        self.nested(|r| {
            let scope = r.open(made);
            let mut args = args.into_iter();
            for p in &f.params {
                if p.rest {
                    let rest = r.list(args.by_ref().collect())?;
                    r.take_apart(&p.to, rest, scope)?
                } else {
                    r.param(p, args.next().unwrap_or(Value::Undefined), scope)?
                }
            }
            match &f.body {
                Body::Value(n) => r.value(n, scope),
                Body::Block(b) => Ok(r.steps(b, scope)?.unwrap_or(Value::Undefined)),
            }
        })
    }
    fn nested<T>(&mut self, f: impl FnOnce(&mut Self) -> Run<T>) -> Run<T> {
        if self.calls >= CALLS {
            return self.wrong("The code calls itself without end.");
        }
        self.calls += 1;
        let out = f(self);
        self.calls -= 1;
        out
    }
    pub fn value(&mut self, n: &Node, scope: usize) -> Run<Value> {
        self.count(1)?;
        self.at = n.at;
        self.nested(|r| r.worth(n, scope))
    }
    fn worth(&mut self, n: &Node, scope: usize) -> Run<Value> {
        Ok(match &n.is {
            Expr::Undefined => Value::Undefined,
            Expr::Null => Value::Null,
            Expr::Bool(b) => Value::Bool(*b),
            Expr::Num(n) => Value::Num(*n),
            Expr::Str(s) => Value::Str(s.clone()),
            Expr::Name(name) => match self.find(name, scope) {
                Some(v) => v,
                None => return self.wrong(format!("`{name}` is not known.")),
            },
            Expr::Template(parts) => {
                let mut out = String::new();
                for p in parts {
                    out.push_str(&self.value(p, scope)?.text())
                }
                self.text(out)?
            }
            Expr::List(items) => {
                let all = self.items(items, scope)?;
                self.list(all)?
            }
            Expr::Object(members) => {
                let all = self.members(members, scope)?;
                self.object(all)?
            }
            Expr::Function(f) => Value::Function(f.clone(), scope),
            Expr::Member { of, name, maybe } => {
                let v = self.value(of, scope)?;
                if v.is_gone() && (*maybe || stops(of)) {
                    return Ok(Value::Undefined);
                }
                self.at = n.at;
                self.asked(&v, name)?
            }
            Expr::Index { of, by, maybe } => {
                let v = self.value(of, scope)?;
                if v.is_gone() && (*maybe || stops(of)) {
                    return Ok(Value::Undefined);
                }
                let by = self.value(by, scope)?;
                self.at = n.at;
                match (&v, &by) {
                    (Value::List(l), Value::Num(n)) => if *n >= 0.0 && n.fract() == 0.0 { l.is.get(*n as usize).cloned() } else { None }.unwrap_or(Value::Undefined),
                    (Value::Str(s), Value::Num(n)) => if *n >= 0.0 { s.chars().nth(*n as usize) } else { None }.map_or(Value::Undefined, |c| Value::str(c.encode_utf8(&mut [0; 4]))),
                    _ => self.asked(&v, &by.text())?,
                }
            }
            Expr::Call { of, args, maybe } => {
                // `list.map(…)`: what is asked, and of what.
                if let Expr::Member { of: on, name, maybe: maybe_on } = &of.is {
                    let v = self.value(on, scope)?;
                    if v.is_gone() && (*maybe_on || stops(on)) {
                        return Ok(Value::Undefined);
                    }
                    self.at = of.at;
                    let own = match &v {
                        Value::Object(o) => Some(member(&o.is, name).clone()).filter(|f| !f.is_gone()),
                        Value::Known(_) => Some(self.asked(&v, name)?),
                        _ => None,
                    };
                    let args = self.items(args, scope)?;
                    self.at = of.at;
                    return match own {
                        Some(f) => self.call(&f, args),
                        None if v.is_gone() => self.wrong(format!("Nothing has a `{name}`: it is {}.", v.text())),
                        None if *maybe => Ok(Value::Undefined),
                        None => self.method(&v, name, &args),
                    };
                }
                let f = self.value(of, scope)?;
                if f.is_gone() && (*maybe || stops(of)) {
                    return Ok(Value::Undefined);
                }
                let args = self.items(args, scope)?;
                self.at = n.at;
                self.call(&f, args)?
            }
            Expr::Not(v) => Value::Bool(!self.value(v, scope)?.truth()),
            Expr::Minus(v) => Value::Num(-self.value(v, scope)?.number()),
            Expr::Plus(v) => Value::Num(self.value(v, scope)?.number()),
            Expr::TypeOf(v) => Value::str(match self.value(v, scope)? {
                Value::Undefined => "undefined",
                Value::Bool(_) => "boolean",
                Value::Num(_) => "number",
                Value::Str(_) => "string",
                Value::Function(..) | Value::Known(_) => "function",
                _ => "object",
            }),
            Expr::If(when, then, or) => {
                let which = if self.value(when, scope)?.truth() { then } else { or };
                self.value(which, scope)?
            }
            Expr::Two(op, a, b) => self.two(*op, a, b, scope)?,
            Expr::Element(e) => self.element(e, n.at, scope)?,
        })
    }
    fn two(&mut self, op: Op, a: &Node, b: &Node, scope: usize) -> Run<Value> {
        let x = self.value(a, scope)?;
        // These may leave the second one alone.
        match op {
            Op::Or if x.truth() => return Ok(x),
            Op::And if !x.truth() => return Ok(x),
            Op::Else if !x.is_gone() => return Ok(x),
            _ => {}
        }
        let y = self.value(b, scope)?;
        let is_text = |v: &Value| !matches!(v, Value::Undefined | Value::Null | Value::Bool(_) | Value::Num(_));
        let as_text = matches!((&x, &y), (Value::Str(_), Value::Str(_)));
        Ok(match op {
            Op::Or | Op::And | Op::Else => y,
            Op::Same | Op::Differs => {
                // `==` and `===`: only nothing is the same as nothing of another kind, as people mean it.
                let is = same(&x, &y) || x.is_gone() && y.is_gone();
                Value::Bool(is == (op == Op::Same))
            }
            Op::Less if as_text => Value::Bool(x.text() < y.text()),
            Op::More if as_text => Value::Bool(x.text() > y.text()),
            Op::Less => Value::Bool(x.number() < y.number()),
            Op::More => Value::Bool(x.number() > y.number()),
            Op::AtMost => Value::Bool(x.number() <= y.number()),
            Op::AtLeast => Value::Bool(x.number() >= y.number()),
            Op::Add if is_text(&x) || is_text(&y) => return self.text(x.text() + &y.text()),
            Op::Add => Value::Num(x.number() + y.number()),
            Op::Sub => Value::Num(x.number() - y.number()),
            Op::Mul => Value::Num(x.number() * y.number()),
            Op::Div => Value::Num(x.number() / y.number()),
            Op::Rest => Value::Num(x.number() % y.number()),
            Op::Power => Value::Num(x.number().powf(y.number())),
        })
    }
    fn items(&mut self, items: &[Item], scope: usize) -> Run<Vec<Value>> {
        let mut out = vec![];
        for i in items {
            let v = self.value(&i.node, scope)?;
            if i.spread { out.extend(self.spread(&v)?) } else { out.push(v) }
        }
        Ok(out)
    }
    /// What `...` gives: the items of a list, the letters of a text.
    pub fn spread(&mut self, v: &Value) -> Run<Vec<Value>> {
        let out: Vec<Value> = match v {
            Value::List(l) => l.is.clone(),
            Value::Str(s) => s.chars().map(|c| Value::str(c.encode_utf8(&mut [0; 4]))).collect(),
            _ => return self.wrong(format!("{} is not a list.", v.text())),
        };
        self.count(out.len() / 4)?;
        Ok(out)
    }
    fn members(&mut self, members: &[(Key, Node)], scope: usize) -> Run<Members> {
        let mut out: Members = vec![];
        for (k, n) in members {
            match k {
                Key::Name(k) => {
                    let v = self.value(n, scope)?;
                    put(&mut out, k.clone(), v)
                }
                Key::Computed(k) => {
                    let k = self.value(k, scope)?.text();
                    let v = self.value(n, scope)?;
                    put(&mut out, k.into(), v)
                }
                Key::Spread => {
                    if let Value::Object(o) = self.value(n, scope)? {
                        self.count(o.is.len())?;
                        for (k, v) in &o.is {
                            put(&mut out, k.clone(), v.clone())
                        }
                    }
                }
            }
        }
        Ok(out)
    }
    fn element(&mut self, e: &Element, at: usize, scope: usize) -> Run<Value> {
        let mut props = self.members(&e.props, scope)?;
        let kids = self.items(&e.kids, scope)?;
        self.at = at;
        // A component of the code is what its function draws.
        let made = if e.tag.contains('.') { None } else { self.find(&e.tag, scope).filter(|v| matches!(v, Value::Function(..))) };
        let Some(f) = made else { return self.made(Made { tag: e.tag.clone(), props, kids, at }) };
        if !kids.is_empty() {
            let all = if kids.len() == 1 { kids.into_iter().next().expect("there is one") } else { self.list(kids)? };
            put(&mut props, "children".into(), all)
        }
        let given = self.object(props)?;
        let drawn = self.call(&f, vec![given])?;
        Ok(drawn)
    }
    /// A member of a value, as `v.name`.
    fn asked(&mut self, v: &Value, name: &str) -> Run<Value> {
        Ok(match v {
            Value::Object(o) => member(&o.is, name).clone(),
            Value::List(l) if name == "length" => Value::Num(l.is.len() as f64),
            Value::Str(s) if name == "length" => Value::Num(s.encode_utf16().count() as f64),
            Value::List(l) => name.parse::<usize>().ok().and_then(|i| l.is.get(i).cloned()).unwrap_or(Value::Undefined),
            Value::Known(k) => match (&**k, name) {
                ("Math", "PI") => Value::Num(std::f64::consts::PI),
                ("Math", "E") => Value::Num(std::f64::consts::E),
                ("Math", "SQRT2") => Value::Num(std::f64::consts::SQRT_2),
                ("Math" | "Object" | "Array" | "Number" | "String" | "JSON", _) => Value::Known(format!("{k}.{name}").into()),
                _ => Value::Undefined,
            },
            Value::Undefined | Value::Null => return self.wrong(format!("Nothing has a `{name}`: it is {}.", v.text())),
            _ => Value::Undefined,
        })
    }
}

/// Whether a chain stopped at a `?.` before this: nothing more is asked of it.
fn stops(n: &Node) -> bool {
    match &n.is {
        Expr::Member { of, maybe, .. } | Expr::Index { of, maybe, .. } | Expr::Call { of, maybe, .. } => *maybe || stops(of),
        _ => false,
    }
}
fn holds_element(v: &Value, deep: u32) -> bool {
    match v {
        Value::Element(_) => true,
        Value::List(l) => deep < DEEPEST && l.is.iter().any(|v| holds_element(v, deep + 1)),
        _ => false,
    }
}
