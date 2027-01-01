// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The text of design JSX as a tree: the part of JavaScript people and models write in it, which is
//! constants, functions, conditions and expressions, with elements among them.
use std::rc::Rc;

/// What is wrong with the code, where, and on which line, from 1.
#[derive(Clone, Debug, PartialEq)]
pub struct Problem {
    pub why: String,
    pub at: usize,
    pub line: usize,
}
impl Problem {
    pub(crate) fn new(code: &str, at: usize, why: impl Into<String>) -> Problem {
        Problem { why: why.into(), at, line: line_of(code, at) }
    }
}
/// The line of a place in some code, from 1.
pub fn line_of(code: &str, at: usize) -> usize {
    1 + code.as_bytes()[..at.min(code.len())].iter().filter(|b| **b == b'\n').count()
}

/// Something with a value, and where it starts.
#[derive(Debug)]
pub(crate) struct Node {
    pub at: usize,
    pub is: Expr,
}
#[derive(Debug)]
pub(crate) enum Expr {
    Undefined,
    Null,
    Bool(bool),
    Num(f64),
    Str(Rc<str>),
    Name(Rc<str>),
    /// Texts and values in turn.
    Template(Vec<Node>),
    List(Vec<Item>),
    Object(Vec<(Key, Node)>),
    Member { of: Box<Node>, name: Rc<str>, maybe: bool },
    Index { of: Box<Node>, by: Box<Node>, maybe: bool },
    Call { of: Box<Node>, args: Vec<Item>, maybe: bool },
    Function(Rc<Function>),
    Not(Box<Node>),
    Minus(Box<Node>),
    Plus(Box<Node>),
    TypeOf(Box<Node>),
    Two(Op, Box<Node>, Box<Node>),
    If(Box<Node>, Box<Node>, Box<Node>),
    Element(Box<Element>),
}
#[derive(Debug)]
pub(crate) struct Item {
    pub spread: bool,
    pub node: Node,
}
#[derive(Debug)]
pub(crate) enum Key {
    Name(Rc<str>),
    Computed(Node),
    Spread,
}
/// `tag` is empty for a fragment.
#[derive(Debug)]
pub(crate) struct Element {
    pub tag: Rc<str>,
    pub props: Vec<(Key, Node)>,
    pub kids: Vec<Item>,
}
#[derive(Debug)]
pub(crate) struct Function {
    pub params: Vec<Param>,
    /// What TypeScript says the first of them is.
    pub takes: Option<Sort>,
    pub body: Body,
}
/// A type of TypeScript, as far as it says what a component can be given.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Sort {
    Text,
    Number,
    Flag,
    /// One of some words.
    One(Vec<String>),
    /// Layers.
    Layers,
    Members(Vec<(Rc<str>, Sort)>),
    Named(Rc<str>),
    /// A function.
    Work,
    Other,
}
#[derive(Debug)]
pub(crate) enum Body {
    Value(Node),
    Block(Vec<Step>),
}
/// What a value is taken apart into.
#[derive(Debug)]
pub(crate) enum Pattern {
    Name(Rc<str>),
    Object(Vec<(Rc<str>, Param)>, Option<Rc<str>>),
    List(Vec<Option<Param>>, Option<Rc<str>>),
}
#[derive(Debug)]
pub(crate) struct Param {
    pub to: Pattern,
    pub or: Option<Node>,
    pub rest: bool,
    /// Where the code has the value of `or`.
    pub or_at: (usize, usize),
}
#[derive(Debug)]
pub(crate) enum Step {
    Let(Pattern, Node),
    Value(Node),
    Return(Option<Node>),
    If(Node, Vec<Step>, Vec<Step>),
    Block(Vec<Step>),
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Op {
    Or,
    And,
    Else,
    Same,
    Differs,
    Less,
    More,
    AtMost,
    AtLeast,
    Add,
    Sub,
    Mul,
    Div,
    Rest,
    Power,
}

/// The name of an element or of a property, where the code has it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Named {
    pub from: usize,
    pub to: usize,
    pub is_prop: bool,
}

/// Where the parts of an element are in the code.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Tag {
    pub from: usize,
    pub to: usize,
    /// Where its name ends.
    pub named: usize,
    /// Its props: where each begins, where its name ends, and where it ends.
    pub props: Vec<(usize, usize, usize)>,
    /// Between `<A>` and `</A>`; none for `<A />`.
    pub inside: Option<(usize, usize)>,
    /// Each thing it holds, braces included.
    pub kids: Vec<(usize, usize)>,
}

/// Code nested deeper than this, or a chain longer than `LONGEST`, is refused rather than followed.
const DEEPEST: u32 = 150;
const LONGEST: usize = 400;

pub(crate) struct Reader<'a> {
    pub code: &'a str,
    b: &'a [u8],
    pub at: usize,
    /// Where the last word or sign ended.
    end: usize,
    deep: u32,
    pub named: Vec<Named>,
    /// Where each element begins and ends.
    pub spans: Vec<(usize, usize)>,
    pub tags: Vec<Tag>,
    /// The types the code names.
    pub sorts: Vec<(Rc<str>, Sort)>,
}
type Read<T> = Result<T, Problem>;

pub(crate) fn is_name(c: u8, first: bool) -> bool {
    c.is_ascii_alphabetic() || c == b'_' || c == b'$' || c >= 128 || !first && c.is_ascii_digit()
}

impl Node {
    /// Shows `see` this and all it is made of; it answers whether to go in.
    pub fn walk<'n>(&'n self, see: &mut dyn FnMut(&'n Node) -> bool) {
        if !see(self) {
            return;
        }
        let keys = |all: &'n [(Key, Node)], see: &mut dyn FnMut(&'n Node) -> bool| {
            for (k, n) in all {
                if let Key::Computed(k) = k {
                    k.walk(see)
                }
                n.walk(see)
            }
        };
        match &self.is {
            Expr::Undefined | Expr::Null | Expr::Bool(_) | Expr::Num(_) | Expr::Str(_) | Expr::Name(_) => {}
            Expr::Template(all) => all.iter().for_each(|n| n.walk(see)),
            Expr::List(all) => all.iter().for_each(|i| i.node.walk(see)),
            Expr::Object(all) => keys(all, see),
            Expr::Member { of, .. } | Expr::Not(of) | Expr::Minus(of) | Expr::Plus(of) | Expr::TypeOf(of) => of.walk(see),
            Expr::Index { of: a, by: b, .. } | Expr::Two(_, a, b) => {
                a.walk(see);
                b.walk(see)
            }
            Expr::Call { of, args, .. } => {
                of.walk(see);
                args.iter().for_each(|i| i.node.walk(see))
            }
            Expr::Function(f) => f.walk(see),
            Expr::If(a, b, c) => [a, b, c].iter().for_each(|n| n.walk(see)),
            Expr::Element(e) => {
                keys(&e.props, see);
                e.kids.iter().for_each(|i| i.node.walk(see))
            }
        }
    }
}
impl Function {
    pub fn walk<'n>(&'n self, see: &mut dyn FnMut(&'n Node) -> bool) {
        for p in &self.params {
            if let Some(n) = &p.or {
                n.walk(see)
            }
        }
        match &self.body {
            Body::Value(n) => n.walk(see),
            Body::Block(all) => all.iter().for_each(|s| s.walk(see)),
        }
    }
}
impl Step {
    pub fn walk<'n>(&'n self, see: &mut dyn FnMut(&'n Node) -> bool) {
        match self {
            Step::Let(_, n) | Step::Value(n) | Step::Return(Some(n)) => n.walk(see),
            Step::Return(None) => {}
            Step::If(n, a, b) => {
                n.walk(see);
                a.iter().chain(b).for_each(|s| s.walk(see))
            }
            Step::Block(all) => all.iter().for_each(|s| s.walk(see)),
        }
    }
}

impl<'a> Reader<'a> {
    pub fn new(code: &'a str) -> Reader<'a> {
        Reader { code, b: code.as_bytes(), at: 0, end: 0, deep: 0, named: vec![], spans: vec![], tags: vec![], sorts: vec![] }
    }
    pub fn program(&mut self) -> Read<Vec<Step>> {
        let out = self.steps(false)?;
        self.space()?;
        if self.at < self.b.len() { Err(self.lost()) } else { Ok(out) }
    }

    fn wrong<T>(&self, why: impl Into<String>) -> Read<T> {
        Err(Problem::new(self.code, self.at, why))
    }
    fn lost(&self) -> Problem {
        let why = match self.code[self.at.min(self.code.len())..].chars().next() {
            Some(c) => format!("`{c}` is not expected here."),
            None => "The code stops too early.".into(),
        };
        Problem::new(self.code, self.at, why)
    }
    fn deeper<T>(&mut self, f: impl FnOnce(&mut Self) -> Read<T>) -> Read<T> {
        if self.deep >= DEEPEST {
            return self.wrong("The code is nested too deep.");
        }
        self.deep += 1;
        let out = f(self);
        self.deep -= 1;
        out
    }

    // ---- words and signs

    fn byte(&self, ahead: usize) -> u8 {
        self.b.get(self.at + ahead).copied().unwrap_or(0)
    }
    /// Passes blanks and comments.
    fn space(&mut self) -> Read<()> {
        loop {
            match (self.byte(0), self.byte(1)) {
                (b' ' | b'\n' | b'\t' | b'\r', _) => self.at += 1,
                (b'/', b'/') => self.at += self.b[self.at..].iter().position(|c| *c == b'\n').unwrap_or(self.b.len() - self.at),
                (b'/', b'*') => match self.code[self.at + 2..].find("*/") {
                    Some(n) => self.at += n + 4,
                    None => return self.wrong("A comment does not end."),
                },
                _ => return Ok(()),
            }
        }
    }
    /// Passes a sign if it is next.
    fn eat(&mut self, sign: &str) -> Read<bool> {
        self.space()?;
        let is = self.b[self.at.min(self.b.len())..].starts_with(sign.as_bytes());
        if is {
            self.at += sign.len();
            self.end = self.at
        }
        Ok(is)
    }
    fn need(&mut self, sign: &str) -> Read<()> {
        if self.eat(sign)? {
            return Ok(());
        }
        self.wrong(if self.at >= self.b.len() { format!("The code stops before `{sign}`.") } else { format!("`{sign}` is missing here.") })
    }
    /// The word that is next, not passed.
    fn word(&self) -> &'a str {
        let rest = &self.b[self.at.min(self.b.len())..];
        let n = rest.iter().enumerate().take_while(|(i, c)| is_name(**c, *i == 0)).count();
        &self.code[self.at.min(self.b.len())..][..n]
    }
    fn eat_word(&mut self, word: &str) -> Read<bool> {
        self.space()?;
        let is = self.word() == word;
        if is {
            self.at += word.len();
            self.end = self.at
        }
        Ok(is)
    }
    fn name(&mut self) -> Read<Rc<str>> {
        self.space()?;
        let w = self.word();
        if w.is_empty() {
            return Err(self.lost());
        }
        self.at += w.len();
        self.end = self.at;
        Ok(w.into())
    }
    /// Whether what is next is on another line than what was before.
    fn on_new_line(&self) -> bool {
        self.b[self.end.min(self.at)..self.at.min(self.b.len())].contains(&b'\n')
    }
    /// Whether an element starts here, not a comparison.
    fn starts_element(&self) -> bool {
        self.byte(0) == b'<' && (is_name(self.byte(1), true) || self.byte(1) == b'>')
    }

    // ---- statements

    fn steps(&mut self, inside: bool) -> Read<Vec<Step>> {
        let mut out = vec![];
        loop {
            while self.eat(";")? {}
            if self.at >= self.b.len() || inside && self.byte(0) == b'}' {
                return Ok(out);
            }
            self.deeper(|r| r.step(&mut out))?;
            self.space()?;
            let parted = matches!(self.byte(0), 0 | b';' | b'}') || self.on_new_line() || self.starts_element() || matches!(out.last(), Some(Step::If(..) | Step::Block(_)));
            if !parted {
                return Err(self.lost());
            }
        }
    }
    fn block(&mut self) -> Read<Vec<Step>> {
        self.need("{")?;
        let out = self.steps(true)?;
        self.need("}")?;
        Ok(out)
    }
    fn step(&mut self, out: &mut Vec<Step>) -> Read<()> {
        match self.word() {
            "import" => {
                // Everything a file could bring in is here already.
                let rest = &self.b[self.at..];
                // What it takes may be named over several lines, until the file, which alone is between quotes.
                let quoted = rest.iter().position(|c| matches!(c, b'"' | b'\'' | b';')).filter(|i| rest[*i] != b';');
                let file = quoted.and_then(|i| Some(i + 1 + rest[i + 1..].iter().position(|c| *c == rest[i])?)).unwrap_or(0);
                self.at += rest[file..].iter().position(|c| matches!(c, b';' | b'\n')).map_or(rest.len(), |i| file + i);
                return Ok(());
            }
            "export" => {
                self.eat_word("export")?;
                self.eat_word("default")?;
                self.space()?;
                return self.deeper(|r| r.step(out));
            }
            w @ ("type" | "interface") if self.names_a_sort(w.len()) => {
                self.eat_word(w)?;
                let name = self.name()?;
                self.eat("=")?;
                let is = self.sort()?;
                self.sorts.push((name, is))
            }
            w @ ("const" | "let" | "var") => {
                self.eat_word(w)?;
                loop {
                    let to = self.pattern()?;
                    if self.eat(":")? {
                        self.sort()?;
                    }
                    self.need("=")?;
                    out.push(Step::Let(to, self.value()?));
                    if !self.eat(",")? {
                        return Ok(());
                    }
                }
            }
            "function" => {
                let at = self.at;
                self.eat_word("function")?;
                let name = self.name()?;
                let is = self.function()?;
                out.push(Step::Let(Pattern::Name(name), Node { at, is }))
            }
            "return" => {
                self.eat_word("return")?;
                self.space()?;
                let nothing = matches!(self.byte(0), 0 | b';' | b'}') || self.on_new_line();
                out.push(Step::Return(if nothing { None } else { Some(self.value()?) }))
            }
            "if" => {
                self.eat_word("if")?;
                self.need("(")?;
                let when = self.value()?;
                self.need(")")?;
                let then = self.branch()?;
                let or = if self.eat_word("else")? { self.branch()? } else { vec![] };
                out.push(Step::If(when, then, or))
            }
            w @ ("for" | "while" | "do" | "switch" | "class" | "async" | "try" | "throw") => return self.wrong(format!("`{w}` cannot be used in design JSX.")),
            _ if self.byte(0) == b'{' => out.push(Step::Block(self.block()?)),
            _ => out.push(Step::Value(self.value()?)),
        }
        Ok(())
    }
    /// What an `if` does: a block, or one statement.
    fn branch(&mut self) -> Read<Vec<Step>> {
        self.space()?;
        if self.byte(0) == b'{' {
            return self.block();
        }
        let mut out = vec![];
        self.deeper(|r| r.step(&mut out))?;
        self.eat(";")?;
        Ok(out)
    }

    // ---- functions and what they take

    /// `(a, b) { … }`, after the name.
    fn function(&mut self) -> Read<Expr> {
        let Some((params, takes)) = self.params()? else { return Err(self.lost()) };
        if self.eat(":")? {
            self.sort()?;
        }
        Ok(Expr::Function(Rc::new(Function { params, takes, body: Body::Block(self.block()?) })))
    }

    // ---- types: read, and nothing checks them

    /// Whether `type` or `interface` begins one here: they can be names too.
    fn names_a_sort(&self, len: usize) -> bool {
        let rest = self.b[self.at + len..].trim_ascii_start();
        rest.len() < self.b.len() - self.at - len && rest.first().is_some_and(|c| is_name(*c, true))
    }
    fn sort(&mut self) -> Read<Sort> {
        self.deeper(|r| {
            r.eat("|")?;
            let mut all = vec![r.one_sort()?];
            while r.eat("|")? {
                all.push(r.one_sort()?)
            }
            all.retain(|s| *s != Sort::Other);
            if all.len() > 1 && all.iter().all(|s| matches!(s, Sort::One(_))) {
                return Ok(Sort::One(all.into_iter().flat_map(|s| if let Sort::One(w) = s { w } else { vec![] }).collect()));
            }
            Ok(if all.len() == 1 { all.remove(0) } else if all.contains(&Sort::Layers) { Sort::Layers } else { Sort::Other })
        })
    }
    fn one_sort(&mut self) -> Read<Sort> {
        self.space()?;
        let mut out = match self.byte(0) {
            b'{' => {
                self.at += 1;
                let mut all = vec![];
                while !self.eat("}")? {
                    let name = self.name()?;
                    self.eat("?")?;
                    self.need(":")?;
                    all.push((name, self.sort()?));
                    let _ = self.eat(";")? || self.eat(",")?;
                }
                Sort::Members(all)
            }
            q @ (b'"' | b'\'') => {
                let from = self.at + 1;
                let Some(n) = self.b[from..].iter().position(|c| *c == q || *c == b'\n').filter(|n| self.b[from + n] == q) else { return self.wrong("A text does not end.") };
                self.at = from + n + 1;
                Sort::One(vec![self.code[from..from + n].into()])
            }
            b'(' => {
                let from = self.at;
                let mut open = 0;
                for (i, c) in self.b[from..].iter().enumerate() {
                    open += i32::from(*c == b'(') - i32::from(*c == b')');
                    if open == 0 {
                        self.at = from + i + 1;
                        break;
                    }
                }
                if self.eat("=>")? {
                    self.sort()?;
                    // What to do on a click is for the app, not for the drawing.
                    Sort::Work
                } else {
                    self.at = from + 1;
                    let is = self.sort()?;
                    self.need(")")?;
                    is
                }
            }
            c if c.is_ascii_digit() => {
                self.at += self.b[self.at..].iter().take_while(|c| c.is_ascii_digit() || **c == b'.').count();
                Sort::Number
            }
            _ => {
                let mut name = self.name()?;
                while self.eat(".")? {
                    name = self.name()?
                }
                if self.byte(0) == b'<' {
                    self.at += 1;
                    self.sort()?;
                    while self.eat(",")? {
                        self.sort()?;
                    }
                    self.need(">")?
                }
                match &*name {
                    "string" => Sort::Text,
                    "number" => Sort::Number,
                    "boolean" | "true" | "false" => Sort::Flag,
                    "ReactNode" | "ReactElement" | "Element" | "Node" => Sort::Layers,
                    "undefined" | "null" | "any" | "unknown" | "Array" => Sort::Other,
                    _ => Sort::Named(name),
                }
            }
        };
        while self.byte(0) == b'[' && self.byte(1) == b']' {
            self.at += 2;
            out = Sort::Other
        }
        self.end = self.at;
        Ok(out)
    }
    /// The parameters of a function; `None`, and nothing passed, for something else in brackets.
    fn params(&mut self) -> Read<Option<(Vec<Param>, Option<Sort>)>> {
        let from = (self.at, self.end);
        self.need("(")?;
        let mut out = vec![];
        let mut takes = None;
        loop {
            if self.eat(")")? {
                return Ok(Some((out, takes)));
            }
            let rest = self.eat("...")?;
            let found = match self.try_param(true)? {
                Some((p, is)) => {
                    if out.is_empty() {
                        takes = is
                    }
                    out.push(Param { rest, ..p });
                    self.eat(",")? || self.next_is(b')')?
                }
                None => false,
            };
            if !found {
                (self.at, self.end) = from;
                return Ok(None);
            }
        }
    }
    fn next_is(&mut self, c: u8) -> Read<bool> {
        self.space()?;
        Ok(self.byte(0) == c)
    }
    /// A pattern with the value it has when nothing is given. Only parameters are written with one, so
    /// what is wrong after the `=` is wrong for good: nothing is read twice.
    fn try_param(&mut self, typed: bool) -> Read<Option<(Param, Option<Sort>)>> {
        let Some(to) = self.deeper(|r| r.try_pattern())? else { return Ok(None) };
        self.space()?;
        let is = if typed && self.eat(":")? { Some(self.sort()?) } else { None };
        self.space()?;
        let is_default = self.byte(0) == b'=' && !matches!(self.byte(1), b'=' | b'>');
        if !is_default {
            return Ok(Some((Param { to, or: None, rest: false, or_at: (0, 0) }, is)));
        }
        self.eat("=")?;
        self.space()?;
        let from = self.at;
        let or = self.value()?;
        Ok(Some((Param { to, or: Some(or), rest: false, or_at: (from, self.end) }, is)))
    }
    fn pattern(&mut self) -> Read<Pattern> {
        match self.deeper(|r| r.try_pattern())? {
            Some(p) => Ok(p),
            None => Err(self.lost()),
        }
    }
    fn try_pattern(&mut self) -> Read<Option<Pattern>> {
        self.space()?;
        let close = match self.byte(0) {
            b'{' => "}",
            b'[' => "]",
            c if is_name(c, true) => return Ok(Some(Pattern::Name(self.name()?))),
            _ => return Ok(None),
        };
        self.at += 1;
        let (mut keyed, mut listed) = (vec![], vec![]);
        let mut rest = None;
        while !self.eat(close)? {
            if self.eat("...")? {
                rest = Some(self.name()?);
            } else if close == "]" {
                if self.next_is(b',')? {
                    listed.push(None)
                } else {
                    match self.try_param(false)? {
                        Some((p, _)) => listed.push(Some(p)),
                        None => return Ok(None),
                    }
                }
            } else {
                self.space()?;
                if !is_name(self.byte(0), true) {
                    return Ok(None);
                }
                let from = self.at;
                let key = self.name()?;
                if self.eat(":")? {
                    match self.try_param(false)? {
                        Some((p, _)) => keyed.push((key, p)),
                        None => return Ok(None),
                    }
                } else {
                    self.at = from;
                    match self.try_param(false)? {
                        Some((p, _)) => keyed.push((key, p)),
                        None => return Ok(None),
                    }
                }
            }
            if !self.eat(",")? && !self.next_is(close.as_bytes()[0])? {
                return Ok(None);
            }
        }
        Ok(Some(if close == "}" { Pattern::Object(keyed, rest) } else { Pattern::List(listed, rest) }))
    }
    fn arrow(&mut self, params: Vec<Param>) -> Read<Expr> {
        self.need("=>")?;
        self.space()?;
        let body = if self.byte(0) == b'{' { Body::Block(self.block()?) } else { Body::Value(self.value()?) };
        Ok(Expr::Function(Rc::new(Function { params, takes: None, body })))
    }

    // ---- values

    pub fn value(&mut self) -> Read<Node> {
        self.deeper(|r| {
            let when = r.two(0)?;
            r.space()?;
            if r.byte(0) != b'?' || r.byte(1) == b'?' || r.byte(1) == b'.' && !r.byte(2).is_ascii_digit() {
                return Ok(when);
            }
            r.eat("?")?;
            let then = r.value()?;
            r.need(":")?;
            let or = r.value()?;
            Ok(Node { at: when.at, is: Expr::If(when.into(), then.into(), or.into()) })
        })
    }
    /// The sign between two values that is next, how tightly it binds, and its length.
    fn sign(&self, after: &Node) -> Option<(Op, u8, usize)> {
        let rest = &self.b[self.at.min(self.b.len())..];
        // An element after another, or at the start of a line, is no comparison.
        if self.starts_element() && (matches!(after.is, Expr::Element(_)) || self.on_new_line()) {
            return None;
        }
        let all: [(&[u8], Op, u8); 20] = [
            (b"===", Op::Same, 3),
            (b"!==", Op::Differs, 3),
            (b"==", Op::Same, 3),
            (b"!=", Op::Differs, 3),
            (b"??", Op::Else, 1),
            (b"||", Op::Or, 1),
            (b"&&", Op::And, 2),
            (b"<=", Op::AtMost, 4),
            (b">=", Op::AtLeast, 4),
            (b"**", Op::Power, 7),
            (b"++", Op::Add, 0),
            (b"--", Op::Sub, 0),
            (b"<", Op::Less, 4),
            (b">", Op::More, 4),
            (b"+", Op::Add, 5),
            (b"-", Op::Sub, 5),
            (b"*", Op::Mul, 6),
            (b"/", Op::Div, 6),
            (b"%", Op::Rest, 6),
            (b"=>", Op::Same, 0),
        ];
        all.into_iter().find(|s| rest.starts_with(s.0)).filter(|s| s.2 > 0).map(|(s, op, tight)| (op, tight, s.len()))
    }
    fn two(&mut self, least: u8) -> Read<Node> {
        let mut left = self.one()?;
        for n in 0.. {
            self.space()?;
            let Some((op, tight, len)) = self.sign(&left).filter(|s| s.1 >= least) else { break };
            if n == LONGEST {
                return self.wrong("This sum is too long.");
            }
            self.at += len;
            self.end = self.at;
            // Powers group from the right.
            let right = self.deeper(|r| r.two(if op == Op::Power { tight } else { tight + 1 }))?;
            left = Node { at: left.at, is: Expr::Two(op, left.into(), right.into()) }
        }
        Ok(left)
    }
    fn one(&mut self) -> Read<Node> {
        self.space()?;
        let at = self.at;
        let make: fn(Box<Node>) -> Expr = match self.byte(0) {
            b'!' => Expr::Not,
            b'-' => Expr::Minus,
            b'+' => Expr::Plus,
            _ if self.word() == "typeof" => {
                self.eat_word("typeof")?;
                return Ok(Node { at, is: Expr::TypeOf(self.deeper(|r| r.one())?.into()) });
            }
            _ => return self.chain(),
        };
        self.at += 1;
        Ok(Node { at, is: make(self.deeper(|r| r.one())?.into()) })
    }
    /// A value and what is asked of it: `a.b`, `a[0]`, `a(1)`.
    fn chain(&mut self) -> Read<Node> {
        let mut out = self.simple()?;
        for n in 0.. {
            if matches!(out.is, Expr::Element(_) | Expr::Function(_)) {
                break;
            }
            self.space()?;
            if n == LONGEST {
                return self.wrong("This chain is too long.");
            }
            let maybe = self.byte(0) == b'?' && self.byte(1) == b'.' && !self.byte(2).is_ascii_digit();
            if maybe {
                self.eat("?.")?;
                self.space()?;
            }
            let at = out.at;
            let is = match self.byte(0) {
                b'(' if maybe || !self.on_new_line() => {
                    self.at += 1;
                    Expr::Call { of: out.into(), args: self.items(")")?, maybe }
                }
                b'[' if maybe || !self.on_new_line() => {
                    self.at += 1;
                    let by = self.value()?;
                    self.need("]")?;
                    Expr::Index { of: out.into(), by: by.into(), maybe }
                }
                b'.' if !maybe && self.byte(1) != b'.' => {
                    self.at += 1;
                    Expr::Member { of: out.into(), name: self.name()?, maybe }
                }
                _ if maybe => Expr::Member { of: out.into(), name: self.name()?, maybe },
                _ => break,
            };
            out = Node { at, is }
        }
        Ok(out)
    }
    fn items(&mut self, close: &str) -> Read<Vec<Item>> {
        let mut out = vec![];
        while !self.eat(close)? {
            let spread = self.eat("...")?;
            out.push(Item { spread, node: self.value()? });
            if !self.eat(",")? {
                self.need(close)?;
                break;
            }
        }
        Ok(out)
    }
    fn simple(&mut self) -> Read<Node> {
        self.space()?;
        let at = self.at;
        let is = match self.byte(0) {
            b'"' | b'\'' => Expr::Str(self.quoted()?),
            b'`' => self.template()?,
            b'0'..=b'9' => Expr::Num(self.number()?),
            b'.' if self.byte(1).is_ascii_digit() => Expr::Num(self.number()?),
            b'[' => {
                self.at += 1;
                Expr::List(self.items("]")?)
            }
            b'{' => self.object()?,
            b'<' if self.starts_element() => return self.element(),
            b'(' => match self.params()? {
                Some((p, takes)) if self.next_is(b'=')? && self.byte(1) == b'>' => match self.arrow(p)? {
                    Expr::Function(f) => Expr::Function(Rc::new(Function { takes, ..Rc::into_inner(f).expect("it was just made") })),
                    other => other,
                },
                _ => {
                    (self.at, self.end) = (at + 1, at + 1);
                    let v = self.value()?;
                    self.need(")")?;
                    // Its own brackets keep an element from the one after it.
                    return Ok(v);
                }
            },
            c if is_name(c, true) => {
                let w = self.name()?;
                match &*w {
                    "undefined" => Expr::Undefined,
                    "null" => Expr::Null,
                    "true" => Expr::Bool(true),
                    "false" => Expr::Bool(false),
                    "NaN" => Expr::Num(f64::NAN),
                    "Infinity" => Expr::Num(f64::INFINITY),
                    "function" => {
                        if !self.next_is(b'(')? {
                            self.name()?;
                        }
                        self.function()?
                    }
                    "new" => return self.wrong("`new` cannot be used in design JSX."),
                    _ if self.next_is(b'=')? && self.byte(1) == b'>' => self.arrow(vec![Param { to: Pattern::Name(w), or: None, rest: false, or_at: (0, 0) }])?,
                    _ => Expr::Name(w),
                }
            }
            _ => return Err(self.lost()),
        };
        // Names and functions looked past their end for a `=>` or a sign.
        if matches!(self.b[at], b'"' | b'\'' | b'`' | b'[' | b'{') {
            self.end = self.at
        }
        Ok(Node { at, is })
    }
    fn number(&mut self) -> Read<f64> {
        let rest = &self.b[self.at..];
        let radix = match rest.get(1) {
            Some(b'x' | b'X') if rest[0] == b'0' => 16,
            Some(b'b' | b'B') if rest[0] == b'0' => 2,
            _ => 10,
        };
        let digits = |from: usize| rest[from.min(rest.len())..].iter().take_while(|c| c.is_ascii_digit() || **c == b'_').count();
        let n = if radix == 10 {
            let mut n = digits(0);
            // `1.5` and `1.`, but `1.toFixed` has no dot of its own.
            if rest.get(n) == Some(&b'.') && !rest.get(n + 1).is_some_and(|c| is_name(*c, true)) {
                n += 1 + digits(n + 1)
            }
            let sign = usize::from(matches!(rest.get(n + 1), Some(b'+' | b'-')));
            if matches!(rest.get(n), Some(b'e' | b'E')) && digits(n + 1 + sign) > 0 {
                n += 1 + sign + digits(n + 1 + sign)
            }
            n
        } else {
            2 + rest[2..].iter().take_while(|c| c.is_ascii_alphanumeric()).count()
        };
        let said = self.code[self.at..][..n].replace('_', "");
        let v = if radix == 10 { said.parse().ok() } else { u64::from_str_radix(&said[2..], radix).ok().map(|n| n as f64) };
        let Some(v) = v else { return self.wrong(format!("`{said}` is not a number.")) };
        self.at += n;
        self.end = self.at;
        Ok(v)
    }
    /// The sign after a `\`.
    fn escaped(&mut self, out: &mut String) -> Read<()> {
        self.at += 1;
        let Some(c) = self.code[self.at.min(self.code.len())..].chars().next() else { return self.wrong("A quote does not end.") };
        self.at += c.len_utf8();
        let hex = |r: &mut Self, n: usize| {
            let v = r.code.get(r.at..r.at + n).and_then(|s| u32::from_str_radix(s, 16).ok());
            r.at += if v.is_some() { n } else { 0 };
            v
        };
        match c {
            'n' => out.push('\n'),
            't' => out.push('\t'),
            'r' => out.push('\r'),
            '\n' => {}
            'x' => out.extend(hex(self, 2).and_then(char::from_u32)),
            'u' if self.byte(0) == b'{' => {
                let end = self.code[self.at..].find('}').unwrap_or(0);
                out.extend(self.code.get(self.at + 1..self.at + end.max(1)).and_then(|s| u32::from_str_radix(s, 16).ok()).and_then(char::from_u32));
                self.at += end + 1
            }
            'u' => {
                let first = hex(self, 4).unwrap_or(0xFFFD);
                // An emoji is written as two halves.
                let pair = (0xD800..0xDC00).contains(&first) && self.code[self.at..].starts_with("\\u");
                let c = if pair {
                    self.at += 2;
                    0x10000 + ((first - 0xD800) << 10) + (hex(self, 4).unwrap_or(0xDC00).wrapping_sub(0xDC00) & 0x3FF)
                } else {
                    first
                };
                out.push(char::from_u32(c).unwrap_or('\u{FFFD}'))
            }
            c => out.push(c),
        }
        Ok(())
    }
    fn quoted(&mut self) -> Read<Rc<str>> {
        let (from, quote) = (self.at, self.byte(0));
        let mut out = String::new();
        self.at += 1;
        loop {
            let run = self.b[self.at.min(self.b.len())..].iter().take_while(|c| !matches!(**c, b'\\' | b'\n') && **c != quote).count();
            out.push_str(&self.code[self.at..][..run]);
            self.at += run;
            match self.byte(0) {
                b'\\' => self.escaped(&mut out)?,
                c if c == quote => break,
                _ => {
                    self.at = from;
                    return self.wrong("A quote does not end.");
                }
            }
        }
        self.at += 1;
        Ok(out.into())
    }
    fn template(&mut self) -> Read<Expr> {
        let from = self.at;
        let mut out = vec![];
        let mut now = String::new();
        self.at += 1;
        loop {
            let run = self.b[self.at.min(self.b.len())..].iter().take_while(|c| !matches!(**c, b'\\' | b'`' | b'$')).count();
            now.push_str(&self.code[self.at..][..run]);
            self.at += run;
            match (self.byte(0), self.byte(1)) {
                (b'\\', _) => self.escaped(&mut now)?,
                (b'$', b'{') => {
                    out.push(Node { at: self.at, is: Expr::Str(std::mem::take(&mut now).into()) });
                    self.at += 2;
                    out.push(self.value()?);
                    self.space()?;
                    if self.byte(0) != b'}' {
                        return Err(self.lost());
                    }
                    self.at += 1
                }
                (b'$', _) => {
                    now.push('$');
                    self.at += 1
                }
                (b'`', _) => break,
                _ => {
                    self.at = from;
                    return self.wrong("A quote does not end.");
                }
            }
        }
        self.at += 1;
        out.push(Node { at: self.at, is: Expr::Str(now.into()) });
        Ok(Expr::Template(out))
    }
    fn object(&mut self) -> Read<Expr> {
        self.at += 1;
        let mut out = vec![];
        while !self.eat("}")? {
            if self.eat("...")? {
                out.push((Key::Spread, self.value()?))
            } else {
                let at = self.at;
                let key = match self.byte(0) {
                    b'"' | b'\'' => Key::Name(self.quoted()?),
                    b'0'..=b'9' => Key::Name(crate::run::shown(self.number()?).into()),
                    b'[' => {
                        self.at += 1;
                        let k = self.value()?;
                        self.need("]")?;
                        Key::Computed(k)
                    }
                    _ => Key::Name(self.name()?),
                };
                if self.eat(":")? {
                    out.push((key, self.value()?))
                } else if let Key::Name(n) = key {
                    // `{ a }`, or `{ a() { … } }`.
                    let is = if self.next_is(b'(')? { self.function()? } else { Expr::Name(n.clone()) };
                    out.push((Key::Name(n), Node { at, is }))
                } else {
                    return Err(self.lost());
                }
            }
            if !self.eat(",")? {
                self.need("}")?;
                break;
            }
        }
        Ok(Expr::Object(out))
    }

    // ---- elements

    /// The name of an element or a property: `Switch.Root`, `stroke-width`. Empty when there is none.
    fn label(&mut self, is_prop: bool) -> Rc<str> {
        let from = self.at;
        while is_name(self.byte(0), self.at == from) || self.at > from && matches!(self.byte(0), b'-' | b'.' | b':') {
            self.at += 1
        }
        if self.at > from {
            self.named.push(Named { from, to: self.at, is_prop })
        }
        self.code[from..self.at].into()
    }
    fn element(&mut self) -> Read<Node> {
        self.deeper(|r| r.element_here())
    }
    fn element_here(&mut self) -> Read<Node> {
        let at = self.at;
        let span = self.spans.len();
        self.spans.push((at, at));
        self.at += 1;
        let tag = self.label(false);
        let mut told = Tag { from: at, named: self.at, ..Tag::default() };
        let mut out = Element { tag, props: vec![], kids: vec![] };
        loop {
            self.space()?;
            match self.byte(0) {
                b'/' => {
                    self.at += 1;
                    self.need(">")?;
                    break;
                }
                b'>' => {
                    self.at += 1;
                    let from = self.at;
                    let to = self.kids(&mut out, &mut told.kids)?;
                    told.inside = Some((from, to));
                    break;
                }
                b'{' => {
                    self.at += 1;
                    self.need("...")?;
                    out.props.push((Key::Spread, self.value()?));
                    self.need("}")?
                }
                c if is_name(c, true) => {
                    let begins = self.at;
                    let name = self.label(true);
                    let from = self.at;
                    let value = if self.eat("=")? { self.prop()? } else { Node { at: from, is: Expr::Bool(true) } };
                    let to = if matches!(value.is, Expr::Bool(true)) && value.at == from { from } else { self.at };
                    told.props.push((begins, from, to));
                    out.props.push((Key::Name(name), value))
                }
                0 if self.at >= self.b.len() => return self.wrong(format!("`<{}` does not end.", out.tag)),
                _ => return Err(self.lost()),
            }
        }
        self.end = self.at;
        self.spans[span].1 = self.at;
        told.to = self.at;
        self.tags.push(told);
        Ok(Node { at, is: Expr::Element(out.into()) })
    }
    fn prop(&mut self) -> Read<Node> {
        self.space()?;
        let at = self.at;
        match self.byte(0) {
            // Unlike in JavaScript, a `\` is a `\` there and `&amp;` is an `&`.
            q @ (b'"' | b'\'') => {
                let Some(n) = self.b[at + 1..].iter().position(|c| *c == q) else { return self.wrong("A quote does not end.") };
                self.at += n + 2;
                Ok(Node { at, is: Expr::Str(plain(&self.code[at + 1..at + 1 + n]).into()) })
            }
            b'{' => {
                self.at += 1;
                self.space()?;
                if self.byte(0) == b'}' {
                    return self.wrong("There is no value between the braces.");
                }
                let v = self.value()?;
                self.need("}")?;
                Ok(v)
            }
            b'<' => self.element(),
            _ => self.wrong("A value is written in quotes or in braces."),
        }
    }
    /// Where `</` begins is the answer; `at` is told where each thing it holds is.
    fn kids(&mut self, e: &mut Element, at: &mut Vec<(usize, usize)>) -> Read<usize> {
        loop {
            let from = self.at;
            self.at += self.b[from..].iter().take_while(|c| !matches!(**c, b'<' | b'{')).count();
            let words = in_line(&self.code[from..self.at]);
            if !words.is_empty() {
                at.push((from, self.at));
                e.kids.push(Item { spread: false, node: Node { at: from, is: Expr::Str(words.into()) } })
            }
            match (self.byte(0), self.byte(1)) {
                (b'{', _) => {
                    let from = self.at;
                    self.at += 1;
                    self.space()?;
                    if self.byte(0) != b'}' {
                        let spread = self.eat("...")?;
                        e.kids.push(Item { spread, node: self.value()? })
                    }
                    self.need("}")?;
                    at.push((from, self.at))
                }
                (b'<', b'/') => {
                    let at = self.at;
                    self.at += 2;
                    self.space()?;
                    let name = self.label(false);
                    if name != e.tag {
                        self.at = at;
                        return self.wrong(format!("`<{}>` is closed by `</{name}>`.", e.tag));
                    }
                    self.need(">")?;
                    return Ok(at);
                }
                (b'<', _) if self.starts_element() => {
                    let from = self.at;
                    let node = self.element()?;
                    at.push((from, self.at));
                    e.kids.push(Item { spread: false, node })
                }
                (0, _) if self.at >= self.b.len() => return self.wrong(format!("`<{}>` is not closed.", e.tag)),
                _ => return Err(self.lost()),
            }
        }
    }
}

/// The words between two elements: a line break and the blanks around it are one space, and none at the
/// ends.
fn in_line(s: &str) -> String {
    if !s.contains('\n') {
        return plain(s);
    }
    let n = s.lines().count();
    let of = |(i, l): (usize, &str)| {
        let l = if i > 0 { l.trim_start() } else { l };
        (if i + 1 < n || s.ends_with('\n') { l.trim_end() } else { l }).to_string()
    };
    let lines: Vec<String> = s.lines().enumerate().map(of).filter(|l| !l.is_empty()).collect();
    plain(&lines.join(" "))
}

/// Text with its `&amp;` and the like read.
fn plain(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest.bytes().take(12).position(|c| c == b';');
        let c = end.and_then(|e| match &rest[1..e] {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some('\u{A0}'),
            "copy" => Some('©'),
            "middot" => Some('·'),
            "bull" => Some('•'),
            "hellip" => Some('…'),
            "ndash" => Some('–'),
            "mdash" => Some('—'),
            "rarr" => Some('→'),
            "larr" => Some('←'),
            "times" => Some('×'),
            n => match n.strip_prefix('#')? {
                x if x.starts_with(['x', 'X']) => u32::from_str_radix(&x[1..], 16).ok(),
                x => x.parse().ok(),
            }
            .and_then(char::from_u32),
        });
        match (c, end) {
            (Some(c), Some(e)) => {
                out.push(c);
                rest = &rest[e + 1..]
            }
            _ => {
                out.push('&');
                rest = &rest[1..]
            }
        }
    }
    out + rest
}
