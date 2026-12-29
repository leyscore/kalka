//! Reading CSS: tokens, blocks, rules, selectors.
use std::rc::Rc;

#[derive(Clone, Debug, PartialEq)]
pub enum T {
    Ident(Rc<str>),
    /// Function and its arguments
    Func(Rc<str>, Rc<Vec<T>>),
    At(Rc<str>),
    Hash(Rc<str>, bool),
    Str(Rc<str>),
    Url(Rc<str>),
    /// Number, and its exact value when it is written as an integer
    Num(f32, Option<i32>),
    Pct(f32),
    Dim(f32, Rc<str>),
    Delim(char),
    Ws,
    Colon,
    Semi,
    Comma,
    Block(char, Rc<Vec<T>>),
    Bad,
    Cdx,
}

impl T {
    pub fn ident(&self) -> Option<&str> {
        match self {
            T::Ident(s) => Some(s),
            _ => None,
        }
    }
    pub fn is(&self, s: &str) -> bool {
        matches!(self, T::Ident(x) if x.eq_ignore_ascii_case(s))
    }
}

pub struct Tokenizer<'a> {
    s: Vec<char>,
    i: usize,
    _p: std::marker::PhantomData<&'a ()>,
}

fn name_start(c: char) -> bool {
    c.is_ascii_alphabetic() || c == '_' || c as u32 >= 0x80
}
fn name_char(c: char) -> bool {
    name_start(c) || c.is_ascii_digit() || c == '-'
}
fn is_ws(c: char) -> bool {
    matches!(c, ' ' | '\n' | '\t')
}

/// A name already read keeps the same memory: "color" or "var" come back thousands of times.
fn word(s: &[char]) -> Rc<str> {
    const N: usize = 4096;
    thread_local! {
        static KNOWN: std::cell::RefCell<Vec<Option<Rc<str>>>> = const { std::cell::RefCell::new(vec![]) };
    }
    if s.len() > 40 {
        return s.iter().collect::<String>().into();
    }
    let h = s.iter().fold(s.len() as u64, |h, c| (h.rotate_left(5) ^ *c as u64).wrapping_mul(0x517c_c1b7_2722_0a95));
    KNOWN.with_borrow_mut(|l| {
        l.resize(N, None);
        let x = &mut l[(h >> 52) as usize];
        match x {
            Some(w) if w.len() == s.len() && w.bytes().zip(s).all(|(a, b)| a as u32 == *b as u32) => w.clone(),
            _ => {
                let w: Rc<str> = s.iter().collect::<String>().into();
                *x = Some(w.clone());
                w
            }
        }
    })
}
fn low(s: Rc<str>) -> Rc<str> {
    if s.bytes().any(|b| b.is_ascii_uppercase()) { s.to_ascii_lowercase().into() } else { s }
}

impl<'a> Tokenizer<'a> {
    pub fn new(s: &'a str) -> Self {
        let mut v = Vec::with_capacity(s.len());
        if s.bytes().any(|b| matches!(b, b'\r' | 12 | 0)) {
            v.extend(s.replace("\r\n", "\n").replace(['\r', '\x0c'], "\n").replace('\0', "\u{fffd}").chars())
        } else if s.is_ascii() {
            v.extend(s.bytes().map(|b| b as char))
        } else {
            v.extend(s.chars())
        }
        Tokenizer { s: v, i: 0, _p: Default::default() }
    }
    fn at(&self, k: usize) -> char {
        *self.s.get(self.i + k).unwrap_or(&'\0')
    }
    fn valid_escape(&self, k: usize) -> bool {
        self.at(k) == '\\' && self.at(k + 1) != '\n' && self.i + k + 1 < self.s.len()
    }
    fn starts_ident(&self, k: usize) -> bool {
        let c = self.at(k);
        if c == '-' {
            name_start(self.at(k + 1)) || self.at(k + 1) == '-' || self.valid_escape(k + 1)
        } else {
            name_start(c) || self.valid_escape(k)
        }
    }
    fn starts_num(&self, k: usize) -> bool {
        let c = self.at(k);
        if c == '+' || c == '-' {
            self.at(k + 1).is_ascii_digit() || (self.at(k + 1) == '.' && self.at(k + 2).is_ascii_digit())
        } else {
            c.is_ascii_digit() || (c == '.' && self.at(k + 1).is_ascii_digit())
        }
    }
    fn escape(&mut self) -> char {
        // i is just after the backslash
        if self.i >= self.s.len() {
            return '\u{fffd}';
        }
        let c = self.at(0);
        if c.is_ascii_hexdigit() {
            let mut v = 0u32;
            let mut n = 0;
            while n < 6 && self.at(0).is_ascii_hexdigit() {
                v = v * 16 + self.at(0).to_digit(16).unwrap();
                self.i += 1;
                n += 1
            }
            if is_ws(self.at(0)) {
                self.i += 1
            }
            if v == 0 { '\u{fffd}' } else { char::from_u32(v).unwrap_or('\u{fffd}') }
        } else {
            self.i += 1;
            c
        }
    }
    fn name(&mut self) -> Rc<str> {
        let n = self.s[self.i..].iter().take_while(|c| name_char(**c)).count();
        if self.s.get(self.i + n) != Some(&'\\') {
            self.i += n;
            return word(&self.s[self.i - n..self.i]);
        }
        let mut o = String::new();
        loop {
            let c = self.at(0);
            if self.i < self.s.len() && name_char(c) {
                o.push(c);
                self.i += 1
            } else if self.valid_escape(0) {
                self.i += 1;
                o.push(self.escape())
            } else {
                return o.into();
            }
        }
    }
    /// Is the current declaration unicode-range?
    fn in_range_decl(&self) -> bool {
        let st = self.s[..self.i].iter().rposition(|c| matches!(c, ';' | '{' | '}')).map(|x| x + 1).unwrap_or(0);
        self.s[st..self.i].iter().collect::<String>().to_ascii_lowercase().contains("unicode-range")
    }
    fn number(&mut self) -> (f32, Option<i32>) {
        let st = self.i;
        let mut int = true;
        if matches!(self.at(0), '+' | '-') {
            self.i += 1
        }
        while self.at(0).is_ascii_digit() {
            self.i += 1
        }
        if self.at(0) == '.' && self.at(1).is_ascii_digit() {
            int = false;
            self.i += 1;
            while self.at(0).is_ascii_digit() {
                self.i += 1
            }
        }
        if matches!(self.at(0), 'e' | 'E') && (self.at(1).is_ascii_digit() || (matches!(self.at(1), '+' | '-') && self.at(2).is_ascii_digit())) {
            int = false;
            self.i += 2;
            while self.at(0).is_ascii_digit() {
                self.i += 1
            }
        }
        let s: String = self.s[st..self.i].iter().collect();
        let v = s.parse::<f64>().unwrap_or(0.0);
        (v.clamp(-3.4e38, 3.4e38) as f32, int.then_some(v as i32))
    }
    fn string(&mut self, q: char) -> T {
        let mut o = String::new();
        loop {
            if self.i >= self.s.len() {
                break;
            }
            let c = self.at(0);
            if c == q {
                self.i += 1;
                break;
            }
            if c == '\n' {
                return T::Bad;
            }
            if c == '\\' {
                self.i += 1;
                if self.i >= self.s.len() {
                    break;
                }
                if self.at(0) == '\n' {
                    self.i += 1
                } else {
                    o.push(self.escape())
                }
                continue;
            }
            o.push(c);
            self.i += 1;
        }
        T::Str(o.into())
    }
    fn url(&mut self) -> T {
        while is_ws(self.at(0)) {
            self.i += 1
        }
        let mut o = String::new();
        loop {
            if self.i >= self.s.len() {
                return T::Url(o.into());
            }
            let c = self.at(0);
            match c {
                ')' => {
                    self.i += 1;
                    return T::Url(o.into());
                }
                _ if is_ws(c) => {
                    while is_ws(self.at(0)) {
                        self.i += 1
                    }
                    if self.at(0) == ')' || self.i >= self.s.len() {
                        self.i += 1;
                        return T::Url(o.into());
                    }
                    break;
                }
                '"' | '\'' | '(' => break,
                '\\' if self.valid_escape(0) => {
                    self.i += 1;
                    o.push(self.escape())
                }
                _ => {
                    o.push(c);
                    self.i += 1
                }
            }
        }
        while self.i < self.s.len() && self.at(0) != ')' {
            if self.valid_escape(0) {
                self.i += 1
            }
            self.i += 1
        }
        self.i += 1;
        T::Bad
    }
    /// Reads a sequence of values up to the closing character (or the end).
    pub fn values(&mut self, close: char) -> Vec<T> {
        let mut out = vec![];
        while self.i < self.s.len() {
            let c = self.at(0);
            if c == close {
                self.i += 1;
                return out;
            }
            if let Some(t) = self.one() {
                out.push(t)
            }
        }
        out
    }
    fn one(&mut self) -> Option<T> {
        let c = self.at(0);
        Some(match c {
            '/' if self.at(1) == '*' => {
                self.i += 2;
                while self.i < self.s.len() && !(self.at(0) == '*' && self.at(1) == '/') {
                    self.i += 1
                }
                self.i += 2;
                return None;
            }
            _ if is_ws(c) => {
                while is_ws(self.at(0)) {
                    self.i += 1
                }
                T::Ws
            }
            '"' | '\'' => {
                self.i += 1;
                self.string(c)
            }
            '#' => {
                self.i += 1;
                if name_char(self.at(0)) || self.valid_escape(0) {
                    let id = self.starts_ident(0);
                    T::Hash(self.name().into(), id)
                } else {
                    T::Delim('#')
                }
            }
            '(' | '[' | '{' => {
                self.i += 1;
                let v = self.values(match c {
                    '(' => ')',
                    '[' => ']',
                    _ => '}',
                });
                T::Block(c, Rc::new(v))
            }
            ')' | ']' | '}' => {
                self.i += 1;
                T::Delim(c)
            }
            ',' => {
                self.i += 1;
                T::Comma
            }
            ':' => {
                self.i += 1;
                T::Colon
            }
            ';' => {
                self.i += 1;
                T::Semi
            }
            '<' if self.at(1) == '!' && self.at(2) == '-' && self.at(3) == '-' => {
                self.i += 4;
                T::Cdx
            }
            '-' if self.at(1) == '-' && self.at(2) == '>' => {
                self.i += 3;
                T::Cdx
            }
            '@' if self.starts_ident(1) => {
                self.i += 1;
                T::At(self.name().into())
            }
            _ if self.starts_num(0) => {
                let (v, int) = self.number();
                if self.starts_ident(0) {
                    T::Dim(v, low(self.name()))
                } else if self.at(0) == '%' {
                    self.i += 1;
                    T::Pct(v)
                } else {
                    T::Num(v, int)
                }
            }
            'U' | 'u' if self.at(1) == '+' && (self.at(2).is_ascii_hexdigit() || self.at(2) == '?') && self.in_range_decl() => {
                let mut n = String::from("U+");
                self.i += 2;
                while self.at(0).is_ascii_hexdigit() || matches!(self.at(0), '?' | '-') {
                    n.push(self.at(0));
                    self.i += 1
                }
                T::Ident(n.into())
            }
            _ if self.starts_ident(0) => {
                let n = self.name();
                if self.at(0) == '(' {
                    self.i += 1;
                    if n.eq_ignore_ascii_case("url") {
                        let mut k = 0;
                        while is_ws(self.at(k)) {
                            k += 1
                        }
                        if matches!(self.at(k), '"' | '\'') {
                            let v = self.values(')');
                            let s = v.iter().find_map(|t| if let T::Str(s) = t { Some(s.clone()) } else { None });
                            return Some(s.map(T::Url).unwrap_or(T::Bad));
                        }
                        return Some(self.url());
                    }
                    let v = self.values(')');
                    T::Func(n.to_ascii_lowercase().into(), Rc::new(v))
                } else {
                    T::Ident(n.into())
                }
            }
            _ => {
                self.i += 1;
                T::Delim(c)
            }
        })
    }
}

pub fn tokenize(s: &str) -> Vec<T> {
    let mut t = Tokenizer::new(s);
    let mut v = t.values('\0');
    while t.i < t.s.len() {
        t.i += 1;
        v.extend(t.values('\0'));
    }
    v
}

/// Writes tokens back as text (for comparisons and attr()).
pub fn to_text(t: &[T]) -> String {
    let mut o = String::new();
    for x in t {
        match x {
            T::Ident(s) => o.push_str(s),
            T::Func(n, a) => {
                o.push_str(n);
                o.push('(');
                o.push_str(&to_text(a));
                o.push(')')
            }
            T::At(s) => {
                o.push('@');
                o.push_str(s)
            }
            T::Hash(s, _) => {
                o.push('#');
                o.push_str(s)
            }
            T::Str(s) => {
                o.push('"');
                o.push_str(s);
                o.push('"')
            }
            T::Url(s) => {
                o.push_str("url(");
                o.push_str(s);
                o.push(')')
            }
            T::Num(_, Some(n)) if n.abs_diff(0) < i32::MAX as u32 => o.push_str(&n.to_string()),
            T::Num(v, _) => o.push_str(&v.to_string()),
            T::Pct(v) => {
                o.push_str(&v.to_string());
                o.push('%')
            }
            T::Dim(v, u) => {
                o.push_str(&v.to_string());
                o.push_str(u)
            }
            T::Delim(c) => o.push(*c),
            T::Ws => o.push(' '),
            T::Colon => o.push(':'),
            T::Semi => o.push(';'),
            T::Comma => o.push(','),
            T::Block(c, a) => {
                o.push(*c);
                o.push_str(&to_text(a));
                o.push(match c {
                    '(' => ')',
                    '[' => ']',
                    _ => '}',
                })
            }
            T::Bad | T::Cdx => {}
        }
    }
    o
}

pub fn trim(mut t: &[T]) -> &[T] {
    while let [T::Ws, r @ ..] = t {
        t = r
    }
    while let [r @ .., T::Ws] = t {
        t = r
    }
    t
}
pub fn no_ws(t: &[T]) -> Vec<T> {
    t.iter().filter(|x| !matches!(x, T::Ws)).cloned().collect()
}
pub fn split_comma(t: &[T]) -> Vec<&[T]> {
    t.split(|x| matches!(x, T::Comma)).map(trim).collect()
}

#[derive(Clone, Debug)]
pub struct Decl {
    pub name: Rc<str>,
    pub value: Rc<Vec<T>>,
    pub important: bool,
    pub has_var: bool,
}

pub fn has_var(t: &[T]) -> bool {
    t.iter().any(|x| match x {
        T::Func(n, a) => matches!(&**n, "var" | "env" | "attr" | "if") || n.starts_with("--") || has_var(a),
        T::Block(_, a) => has_var(a),
        _ => false,
    })
}
/// sibling-index() and sibling-count(): the place of the element among its siblings.
pub fn has_place(t: &[T]) -> bool {
    t.iter().any(|x| match x {
        T::Func(n, a) => matches!(&**n, "sibling-index" | "sibling-count") || has_place(a),
        T::Block(_, a) => has_place(a),
        _ => false,
    })
}

fn valid_custom(v: &[T], top: bool) -> bool {
    v.iter().all(|t| match t {
        T::Bad => false,
        T::Semi | T::Delim('!') => !top,
        T::Delim(')') | T::Delim(']') | T::Delim('}') => false,
        T::Block(_, a) => valid_custom(a, false),
        T::Func(n, a) if &**n == "var" => {
            let k = a.iter().position(|x| matches!(x, T::Comma));
            let head = trim(&a[..k.unwrap_or(a.len())]);
            // The fallback value follows the rules of the first level
            matches!(head, [T::Ident(i)] if i.starts_with("--") && i.len() > 2) && k.is_none_or(|k| valid_custom(&a[k + 1..], true))
        }
        T::Func(_, a) => valid_custom(a, false),
        _ => true,
    })
}

pub fn parse_decl(t: &[T]) -> Option<Decl> {
    let t = trim(t);
    let T::Ident(n) = t.first()? else { return None };
    let mut k = 1;
    while matches!(t.get(k), Some(T::Ws)) {
        k += 1
    }
    if !matches!(t.get(k), Some(T::Colon)) {
        return None;
    }
    let mut v = trim(&t[k + 1..]);
    let mut imp = false;
    let nw: Vec<usize> = (0..v.len()).rev().filter(|&i| !matches!(v[i], T::Ws)).take(2).collect();
    if nw.len() == 2 && v[nw[0]].is("important") && v[nw[1]] == T::Delim('!') {
        imp = true;
        v = trim(&v[..nw[1]]);
    }
    let custom = n.starts_with("--");
    let name: Rc<str> = if custom { n.clone() } else { n.to_ascii_lowercase().into() };
    if !valid_custom(v, true) || (v.is_empty() && !custom) || &**n == "--" {
        return None;
    }
    if !custom && v.iter().any(|x| matches!(x, T::Block('{', _))) && !(v.len() == 1 && has_var(v)) {
        return None;
    }
    Some(Decl { name, has_var: has_var(v) || has_place(v), value: Rc::new(v.to_vec()), important: imp })
}

#[derive(Clone, Debug)]
pub enum Item {
    Style { sel: Rc<Vec<Selector>>, decls: Rc<Vec<Decl>>, cond: Vec<Cond>, layer: Vec<Rc<str>>, scope: Option<Rc<Scope>> },
    FontFace(Vec<Decl>),
    Keyframes { name: Rc<str>, frames: Vec<(Vec<f32>, Rc<Vec<Decl>>)> },
    CounterStyle { name: Rc<str>, decls: Vec<Decl> },
    Property { name: Rc<str>, decls: Vec<Decl> },
    LayerOrder(Vec<Rc<str>>),
    /// Named values of a font: (kind, name, numbers)
    FontFeature { fams: Vec<String>, vals: Vec<(Rc<str>, Rc<str>, Vec<u32>)>, layer: Vec<Rc<str>> },
    FontPalette { name: Rc<str>, decls: Vec<Decl> },
    PositionTry { name: Rc<str>, decls: Vec<Decl> },
    Import { url: Rc<str>, layer: Option<Vec<Rc<str>>>, cond: Vec<Cond> },
}

#[derive(Debug)]
pub struct Scope {
    pub start: Vec<Selector>,
    pub end: Vec<Selector>,
}

/// Requested containers (name, condition), one of which is enough; evaluated for each element. The others are settled when reading.
#[derive(Clone, Debug)]
pub struct Cond(pub Vec<(Option<Rc<str>>, Rc<Vec<T>>)>);

pub struct Env<'a> {
    pub width: f32,
    pub height: f32,
    pub dark: bool,
    pub supports: &'a dyn Fn(&str, &[T]) -> bool,
}

pub struct Parser<'a> {
    pub env: Env<'a>,
    pub out: Vec<Item>,
    pub anon: u32,
    pub ns: Vec<(String, String)>,
    pub base: String,
}

#[derive(Clone, Default)]
struct Ctx {
    parent: Option<Rc<Vec<Selector>>>,
    cond: Vec<Cond>,
    layer: Vec<Rc<str>>,
    scope: Option<Rc<Scope>>,
}

impl<'a> Parser<'a> {
    pub fn sheet(&mut self, css: &str, layer: Vec<Rc<str>>, cond: Vec<Cond>) {
        let mut t = tokenize(css);
        if !self.base.is_empty() {
            crate::cascade::absolutize(&mut t, &self.base);
        }
        self.rules(&t, &Ctx { layer, cond, ..Default::default() }, true);
    }
    fn rules(&mut self, t: &[T], cx: &Ctx, top: bool) {
        let mut i = 0;
        // @import, then @namespace, only before the other rules
        let (mut imports, mut spaces) = (top, top);
        while i < t.len() {
            match &t[i] {
                T::Ws | T::Cdx => i += 1,
                T::At(n) => {
                    let mut j = i + 1;
                    while j < t.len() && !matches!(t[j], T::Semi | T::Block('{', _)) {
                        j += 1
                    }
                    let block = match t.get(j) {
                        Some(T::Block(_, b)) => Some(b.clone()),
                        _ => None,
                    };
                    let nl = n.to_ascii_lowercase();
                    if matches!(nl.as_str(), "media" | "supports" | "font-face" | "namespace" | "keyframes" | "-webkit-keyframes" | "page" | "counter-style" | "property" | "container" | "scope" | "starting-style" | "font-feature-values" | "font-palette-values" | "position-try" | "view-transition") || nl == "layer" && block.is_some() {
                        imports = false;
                        spaces &= nl == "namespace"
                    }
                    if nl != "import" && nl != "namespace" || nl == "import" && imports || nl == "namespace" && spaces {
                        self.at_rule(&nl, trim(&t[i + 1..j]), block, cx);
                    }
                    i = j + 1;
                }
                _ => {
                    let mut j = i;
                    while j < t.len() && !matches!(t[j], T::Block('{', _)) {
                        j += 1
                    }
                    if let Some(T::Block(_, b)) = t.get(j) {
                        if self.style_rule(trim(&t[i..j]), b, cx) {
                            (imports, spaces) = (false, false)
                        }
                    }
                    i = j + 1;
                }
            }
        }
    }
    /// False if the rule is ignored.
    fn style_rule(&mut self, prelude: &[T], body: &[T], cx: &Ctx) -> bool {
        let sp = SelParser { ns: &self.ns, parent: cx.parent.as_ref(), forgiving: false, scope: cx.scope.is_some(), strict: false };
        let Some(sel) = sp.list(prelude, cx.parent.is_some()) else { return false };
        let sel = Rc::new(sel);
        let c2 = Ctx { parent: Some(sel.clone()), ..cx.clone() };
        self.body(body, &c2);
        true
    }
    /// Content of a rule: declarations and nested rules, in order.
    fn body(&mut self, t: &[T], cx: &Ctx) {
        let mut decls = vec![];
        let mut i = 0;
        while i < t.len() {
            match &t[i] {
                T::Ws | T::Semi => i += 1,
                T::At(n) => {
                    let mut j = i + 1;
                    while j < t.len() && !matches!(t[j], T::Semi | T::Block('{', _)) {
                        j += 1
                    }
                    if let Some(T::Block(_, b)) = t.get(j) {
                        self.flush(&mut decls, cx);
                        self.at_rule(&n.to_ascii_lowercase(), trim(&t[i + 1..j]), Some(b.clone()), cx);
                    }
                    i = j + 1;
                }
                _ => {
                    let mut j = i;
                    while j < t.len() && !matches!(t[j], T::Semi) {
                        j += 1
                    }
                    if let Some(d) = parse_decl(&t[i..j]) {
                        decls.push(d);
                        i = j + 1;
                        continue;
                    }
                    let mut k = i;
                    while k < j && !matches!(t[k], T::Block('{', _)) {
                        k += 1
                    }
                    if k < j {
                        if let T::Block(_, b) = &t[k] {
                            self.flush(&mut decls, cx);
                            self.style_rule(trim(&t[i..k]), b, cx);
                        }
                        i = k + 1;
                    } else {
                        i = j + 1;
                    }
                }
            }
        }
        self.flush(&mut decls, cx);
    }
    fn flush(&mut self, d: &mut Vec<Decl>, cx: &Ctx) {
        if d.is_empty() {
            return;
        }
        let sel = cx.parent.clone().unwrap_or_else(|| {
            Rc::new(vec![Selector::one(Simple::Where(Rc::new(vec![Selector::one(Simple::Scope)])))])
        });
        self.out.push(Item::Style { sel, decls: Rc::new(std::mem::take(d)), cond: cx.cond.clone(), layer: cx.layer.clone(), scope: cx.scope.clone() });
    }
    fn at_rule(&mut self, n: &str, pre: &[T], block: Option<Rc<Vec<T>>>, cx: &Ctx) {
        let group = |s: &mut Self, b: &[T], cx: &Ctx| {
            if cx.parent.is_some() || cx.scope.is_some() { s.body(b, cx) } else { s.rules(b, cx, false) }
        };
        match (n, block) {
            ("media", Some(b)) => {
                if media(pre, &self.env) {
                    group(self, &b, cx)
                }
            }
            ("supports", Some(b)) => {
                if supports(pre, &self.env, &self.ns) {
                    group(self, &b, cx)
                }
            }
            ("starting-style", _) => {}
            ("container", Some(b)) => {
                let l = split_comma(pre).into_iter().map(|p| match trim(p) {
                    [T::Ident(i), rest @ ..] if !i.eq_ignore_ascii_case("not") => (Some(i.clone()), Rc::new(trim(rest).to_vec())),
                    p => (None, Rc::new(p.to_vec())),
                });
                let mut c = cx.clone();
                c.cond.push(Cond(l.collect()));
                group(self, &b, &c)
            }
            ("layer", Some(b)) => {
                let mut c = cx.clone();
                match pre.is_empty() {
                    true => {
                        self.anon += 1;
                        c.layer.push(format!("\0{}", self.anon).into())
                    }
                    false => c.layer.extend(layer_name(pre)),
                }
                self.out.push(Item::LayerOrder(c.layer.clone()));
                group(self, &b, &c)
            }
            ("layer", None) => {
                for l in split_comma(pre) {
                    let mut p = cx.layer.clone();
                    p.extend(layer_name(l));
                    self.out.push(Item::LayerOrder(p))
                }
            }
            ("scope", Some(b)) => {
                let nw = no_ws(pre);
                let sp = SelParser { ns: &self.ns, parent: cx.parent.as_ref(), forgiving: true, scope: false, strict: false };
                let mut sc = Scope { start: vec![], end: vec![] };
                let mut k = 0;
                if let Some(T::Block('(', a)) = nw.first() {
                    sc.start = sp.list(a, false).unwrap_or_default();
                    k = 1;
                }
                if nw.get(k).is_some_and(|t| t.is("to")) {
                    if let Some(T::Block('(', a)) = nw.get(k + 1) {
                        let sp = SelParser { ns: &self.ns, parent: None, forgiving: true, scope: true, strict: false };
                        sc.end = sp.list(a, false).unwrap_or_default();
                    }
                }
                let c = Ctx { parent: None, scope: Some(Rc::new(sc)), ..cx.clone() };
                self.scoped(&b, &c);
            }
            ("font-face", Some(b)) => self.out.push(Item::FontFace(decls(&b))),
            ("counter-style", Some(b)) => {
                if let Some(T::Ident(i)) = pre.first() {
                    self.out.push(Item::CounterStyle { name: i.clone(), decls: decls(&b) })
                }
            }
            ("property", Some(b)) => {
                if let Some(T::Ident(i)) = pre.first() {
                    self.out.push(Item::Property { name: i.clone(), decls: decls(&b) })
                }
            }
            ("font-palette-values", Some(b)) => {
                if let Some(T::Ident(i)) = pre.first() {
                    self.out.push(Item::FontPalette { name: i.clone(), decls: decls(&b) })
                }
            }
            ("font-feature-values", Some(b)) => {
                let fams = crate::props::parse_family(pre).unwrap_or_default().into_iter().filter_map(|x| if let crate::style::Family::Name(n) = x { Some(n.to_lowercase()) } else { None }).collect();
                let mut vals = vec![];
                let nw = no_ws(&b);
                for w in nw.windows(2) {
                    if let [T::At(k), T::Block('{', d)] = w {
                        let k: Rc<str> = k.to_ascii_lowercase().into();
                        for d in d.split(|x| matches!(x, T::Semi)) {
                            if let [T::Ident(n), T::Colon, r @ ..] = &no_ws(d)[..] {
                                let v: Option<Vec<u32>> = r.iter().map(|t| if let T::Num(v, Some(_)) = t { (*v >= 0.0).then_some(*v as u32) } else { None }).collect();
                                if let Some(v) = v.filter(|v| !v.is_empty()) {
                                    vals.push((k.clone(), n.clone(), v))
                                }
                            }
                        }
                    }
                }
                self.out.push(Item::FontFeature { fams, vals, layer: cx.layer.clone() })
            }
            ("position-try", Some(b)) => {
                if let Some(T::Ident(i)) = pre.first() {
                    self.out.push(Item::PositionTry { name: i.clone(), decls: decls(&b) })
                }
            }
            ("keyframes" | "-webkit-keyframes", Some(b)) => {
                let name = match pre.first() {
                    Some(T::Ident(i)) if !matches!(&*i.to_ascii_lowercase(), "none" | "default" | "initial" | "inherit" | "unset" | "revert" | "revert-layer" | "revert-rule") => i.clone(),
                    Some(T::Str(i)) if !i.is_empty() => i.clone(),
                    _ => return,
                };
                let mut frames = vec![];
                let mut st = 0;
                for (k, x) in b.iter().enumerate() {
                    if let T::Block('{', d) = x {
                        let mut off = vec![];
                        for s in split_comma(&b[st..k]) {
                            match s.first() {
                                Some(T::Pct(p)) => off.push(p / 100.0),
                                Some(t) if t.is("from") => off.push(0.0),
                                Some(t) if t.is("to") => off.push(1.0),
                                _ => {}
                            }
                        }
                        frames.push((off, Rc::new(decls(d))));
                        st = k + 1;
                    }
                }
                self.out.push(Item::Keyframes { name, frames })
            }
            ("namespace", None) => {
                let nw = no_ws(pre);
                let (p, u) = match nw.as_slice() {
                    [T::Ident(p), T::Url(u) | T::Str(u)] => (p.to_string(), u),
                    [T::Url(u) | T::Str(u)] => (String::new(), u),
                    _ => return,
                };
                self.ns.push((p, u.to_string()))
            }
            ("import", None) => {
                let Some(T::Url(u) | T::Str(u)) = pre.first() else { return };
                let mut rest = trim(&pre[1..]);
                let mut layer = None;
                match rest.first() {
                    Some(t) if t.is("layer") => {
                        self.anon += 1;
                        layer = Some(vec![format!("\0{}", self.anon).into()]);
                        rest = trim(&rest[1..])
                    }
                    Some(T::Func(f, a)) if &**f == "layer" => {
                        layer = Some(layer_name(a));
                        rest = trim(&rest[1..])
                    }
                    _ => {}
                }
                if let Some(T::Func(f, a)) = rest.first() {
                    if &**f == "supports" {
                        if !(supports(a, &self.env, &self.ns) || parse_decl(a).is_some_and(|d| (self.env.supports)(&d.name, &d.value))) {
                            return;
                        }
                        rest = trim(&rest[1..]);
                    }
                }
                if media(rest, &self.env) {
                    self.out.push(Item::Import { url: u.clone(), layer, cond: cx.cond.clone() })
                }
            }
            _ => {}
        }
    }
    fn scoped(&mut self, b: &[T], c: &Ctx) {
        self.body(b, c)
    }
}

fn layer_name(t: &[T]) -> Vec<Rc<str>> {
    t.iter().filter_map(|x| if let T::Ident(i) = x { Some(i.clone()) } else { None }).collect()
}
/// Declarations of a style attribute. Each one is read only once: "position:absolute" or "#fff" come back
/// from one element and one page to the next, and share their memory. `base` completes the addresses.
pub fn style_attr(s: &str, base: &str) -> Vec<Decl> {
    thread_local! {
        static KNOWN: std::cell::RefCell<crate::hash::HashMap<Box<str>, Option<Decl>>> = std::cell::RefCell::default();
    }
    let read = |s: &str| {
        let mut t = tokenize(s);
        crate::cascade::absolutize(&mut t, base);
        t
    };
    let Some(cuts) = pieces(s) else { return decls(&read(s)) };
    let mut out = Vec::with_capacity(cuts.len());
    for p in cuts {
        let old = KNOWN.with_borrow(|k| k.get(p).cloned());
        out.extend(old.unwrap_or_else(|| {
            let d = parse_decl(&read(p));
            // An address depends on the page
            if p.len() > 200 || p.to_ascii_lowercase().contains("url(") || p.contains("image-set") {
                return d;
            }
            KNOWN.with_borrow_mut(|k| {
                if k.len() >= 20000 {
                    k.clear()
                }
                k.insert(p.into(), d.clone());
            });
            d
        }))
    }
    out
}
/// Cuts a style attribute at its semicolons, or nothing if it must be read as a block.
fn pieces(s: &str) -> Option<Vec<&str>> {
    let b = s.as_bytes();
    let (mut v, mut from, mut deep, mut i) = (Vec::with_capacity(8), 0, 0, 0);
    while i < b.len() {
        match b[i] {
            b'\\' | b'{' | b'}' | b'[' | b']' | b'@' | b'<' | b'\r' | 12 | 0 => return None,
            b'/' if b.get(i + 1) == Some(&b'*') => return None,
            q @ (b'"' | b'\'') => {
                i += 1 + b[i + 1..].iter().position(|c| *c == q || *c == b'\n' || *c == b'\\')?;
                if b[i] != q {
                    return None;
                }
            }
            b'(' => deep += 1,
            b')' if deep == 0 => return None,
            b')' => deep -= 1,
            b';' if deep == 0 => {
                v.push(s[from..i].trim_ascii());
                from = i + 1
            }
            _ => {}
        }
        i += 1
    }
    if deep > 0 {
        return None;
    }
    v.push(s[from..].trim_ascii());
    v.retain(|p| !p.is_empty());
    Some(v)
}
pub fn decls(b: &[T]) -> Vec<Decl> {
    b.split(|x| matches!(x, T::Semi)).filter_map(parse_decl).collect()
}

// ---------------------------------------------------------------- Media queries

/// Combines not / and / or; `leaf` settles a condition in parentheses.
/// Without parentheses, `not` stands alone, and `and` does not mix with `or`.
pub fn cond_expr(t: &[T], leaf: &mut dyn FnMut(&T) -> Option<bool>) -> Option<bool> {
    let nw = no_ws(t);
    if nw.first()?.is("not") {
        return if nw.len() == 2 { cond_leaf(&nw[1], leaf).map(|x| !x) } else { None };
    }
    let word = nw.get(1);
    let or = word.is_some_and(|w| w.is("or"));
    if nw.len() % 2 == 0 || !nw.iter().skip(1).step_by(2).all(|w| w.is(if or { "or" } else { "and" })) || nw.iter().step_by(2).any(|x| x.ident().is_some()) {
        return None;
    }
    // The certain result of a member (true for "or", false for "and") wins over the unknown
    let mut acc = Some(!or);
    for x in nw.iter().step_by(2) {
        match cond_leaf(x, leaf) {
            Some(v) if v == or => return Some(or),
            None => acc = None,
            _ => {}
        }
    }
    acc
}
fn cond_leaf(t: &T, leaf: &mut dyn FnMut(&T) -> Option<bool>) -> Option<bool> {
    if let T::Block('(', a) = t {
        let b = trim(a);
        let nested = matches!(b.first(), Some(T::Block('(', _))) || b.first().is_some_and(|x| x.is("not"))
            || (matches!(b.first(), Some(T::Func(..))) && !b.iter().any(|x| matches!(x, T::Colon | T::Delim('<') | T::Delim('>') | T::Delim('='))));
        if nested {
            return cond_expr(b, leaf);
        }
    }
    leaf(t)
}

const AT_RULES: &[&str] = &[
    "charset", "container", "counter-style", "font-face", "font-feature-values", "font-palette-values", "function", "import", "keyframes", "-webkit-keyframes", "layer", "media", "namespace",
    "navigation", "page", "position-try", "property", "scope", "starting-style", "supports", "view-transition", "stylistic", "styleset", "character-variant", "swash", "ornaments", "annotation",
    "top-left-corner", "top-left", "top-center", "top-right", "top-right-corner", "bottom-left-corner", "bottom-left", "bottom-center", "bottom-right", "bottom-right-corner",
    "left-top", "left-middle", "left-bottom", "right-top", "right-middle", "right-bottom",
];
const FONT_FORMATS: &[&str] = &["collection", "opentype", "truetype", "woff", "woff2"];
const FONT_TECHS: &[&str] = &[
    "features-opentype", "features-aat", "color-colrv0", "color-colrv1", "color-sbix", "color-cbdt", "variations", "palettes",
];

pub fn supports(t: &[T], env: &Env, ns: &[(String, String)]) -> bool {
    let known = |a: &[T], l: &[&str]| matches!(no_ws(a).as_slice(), [T::Ident(n)] if l.contains(&n.to_ascii_lowercase().as_str()));
    cond_expr(t, &mut |x| match x {
        T::Block('(', a) => Some(parse_decl(a).is_some_and(|d| d.name.starts_with("--") || d.has_var || (env.supports)(&d.name, &d.value))),
        T::Func(n, a) => Some(match &**n {
            "selector" => split_comma(a).len() == 1 && SelParser { ns, parent: None, forgiving: false, scope: false, strict: true }.list(a, false).is_some(),
            "font-tech" => known(a, FONT_TECHS),
            "font-format" => known(a, FONT_FORMATS),
            "at-rule" => matches!(no_ws(a).as_slice(), [T::At(n)] if AT_RULES.contains(&n.to_ascii_lowercase().as_str())),
            _ => false,
        }),
        _ => Some(false),
    })
    .unwrap_or(false)
}

pub fn media_query(t: &[T], env: &Env) -> bool {
    media(t, env)
}
fn media(t: &[T], env: &Env) -> bool {
    let t = trim(t);
    if t.is_empty() {
        return true;
    }
    split_comma(t).iter().any(|q| media_one(q, env))
}
fn media_one(q: &[T], env: &Env) -> bool {
    let nw = no_ws(q);
    let mut i = 0;
    let mut neg = false;
    let ty = |x: &T| x.ident().map(|s| s.to_ascii_lowercase());
    if nw.len() > 1 && (nw[0].is("not") || nw[0].is("only")) && matches!(nw[1], T::Ident(_)) {
        neg = nw[0].is("not");
        i = 1;
    }
    if let Some(m) = nw.get(i).and_then(ty) {
        if m != "not" {
            if matches!(m.as_str(), "and" | "or" | "only" | "layer") {
                return false;
            }
            let mut r = m == "all" || m == "screen";
            i += 1;
            if i < nw.len() {
                if !nw[i].is("and") || nw[i + 1..].iter().any(|t| t.is("or")) {
                    return false;
                }
                match cond_expr(&nw[i + 1..], &mut |x| media_feature(x, env)) {
                    Some(v) => r = r && v,
                    None => return false,
                }
            }
            return r != neg;
        }
    }
    cond_expr(&nw[i..], &mut |x| media_feature(x, env)).unwrap_or(false)
}
fn media_feature(t: &T, env: &Env) -> Option<bool> {
    let T::Block('(', a) = t else { return None };
    feature(a, &mut |n| {
        Some(match n {
            "width" | "device-width" => Fv::Len(env.width),
            "height" | "device-height" => Fv::Len(env.height),
            "aspect-ratio" | "device-aspect-ratio" => Fv::Ratio(env.width / env.height),
            "orientation" => Fv::Id(if env.height >= env.width { "portrait" } else { "landscape" }),
            "resolution" => Fv::Res(1.0),
            "-webkit-device-pixel-ratio" | "device-pixel-ratio" => Fv::Num(1.0),
            "color" => Fv::Num(8.0),
            "color-index" | "monochrome" => Fv::Num(0.0),
            "grid" => Fv::Num(0.0),
            "color-gamut" => Fv::Id("srgb"),
            "hover" | "any-hover" => Fv::Id("hover"),
            "pointer" | "any-pointer" => Fv::Id("fine"),
            "prefers-color-scheme" => Fv::Id(if env.dark { "dark" } else { "light" }),
            "prefers-reduced-motion" | "prefers-reduced-transparency" | "prefers-reduced-data" | "prefers-contrast" => Fv::Id("no-preference"),
            "forced-colors" | "inverted-colors" => Fv::Id("none"),
            "scripting" => Fv::Id("enabled"),
            "update" => Fv::Id("fast"),
            "scan" => Fv::Id("progressive"),
            "overflow-block" => Fv::Id("scroll"),
            "overflow-inline" => Fv::Id("scroll"),
            "display-mode" => Fv::Id("browser"),
            "dynamic-range" | "video-dynamic-range" => Fv::Id("standard"),
            "-webkit-transform-3d" => Fv::Num(1.0),
            _ => return None,
        })
    }, &|v, u| {
        Some(match u {
            "px" => v,
            "em" | "rem" => v * 16.0,
            "ex" | "ch" | "rex" | "rch" => v * 8.0,
            "vw" | "svw" | "lvw" | "dvw" | "vi" => v * env.width / 100.0,
            "vh" | "svh" | "lvh" | "dvh" | "vb" => v * env.height / 100.0,
            "vmin" => v * env.width.min(env.height) / 100.0,
            "vmax" => v * env.width.max(env.height) / 100.0,
            "cm" => v * 96.0 / 2.54,
            "mm" => v * 96.0 / 25.4,
            "q" => v * 96.0 / 101.6,
            "in" => v * 96.0,
            "pt" => v * 96.0 / 72.0,
            "pc" => v * 16.0,
            _ => return None,
        })
    })
}

#[derive(Debug, Clone, Copy)]
pub enum Fv {
    Len(f32),
    Num(f32),
    Ratio(f32),
    Res(f32),
    Id(&'static str),
}

/// Words allowed for each feature; another word makes the query unknown.
const MEDIA_WORDS: &[(&str, &str)] = &[
    ("orientation", "portrait landscape"), ("color-gamut", "srgb p3 rec2020"), ("hover any-hover", "none hover"), ("pointer any-pointer", "none coarse fine"),
    ("prefers-color-scheme", "light dark"), ("prefers-reduced-motion prefers-reduced-transparency prefers-reduced-data", "no-preference reduce"),
    ("prefers-contrast", "no-preference more less custom"), ("forced-colors", "none active"), ("inverted-colors", "none inverted"), ("scripting", "none initial-only enabled"),
    ("update", "none slow fast"), ("scan", "interlace progressive"), ("overflow-block", "none scroll paged"), ("overflow-inline", "none scroll"),
    ("display-mode", "browser minimal-ui standalone fullscreen window-controls-overlay borderless tabbed picture-in-picture"), ("dynamic-range video-dynamic-range", "standard high"),
];
#[derive(Clone, Copy, PartialEq)]
enum Unit {
    Num,
    Len,
    Res,
}
/// Number, length or resolution, with the math functions.
fn math(t: &T, len: &dyn Fn(f32, &str) -> Option<f32>) -> Option<(f32, Unit)> {
    fn sum(t: &[T], len: &dyn Fn(f32, &str) -> Option<f32>) -> Option<(f32, Unit)> {
        let t = no_ws(t);
        let mut r: Option<(f32, Unit)> = None;
        for part in t.split_inclusive(|x| matches!(x, T::Delim('+' | '-'))).scan(1.0, |sg, p| {
            let s = *sg;
            *sg = if matches!(p.last(), Some(T::Delim('-'))) { -1.0 } else { 1.0 };
            Some((s, p))
        }) {
            let (sg, p) = part;
            let p = if matches!(p.last(), Some(T::Delim('+' | '-'))) { &p[..p.len() - 1] } else { p };
            let mut v = math(p.first()?, len)?;
            for x in p[1..].chunks(2) {
                let [T::Delim(o), b] = x else { return None };
                let b = math(b, len)?;
                v = match (o, v.1, b.1) {
                    ('*', u, Unit::Num) | ('*', Unit::Num, u) => (v.0 * b.0, u),
                    ('/', u, Unit::Num) => (v.0 / b.0, u),
                    ('/', a, c) if a == c => (v.0 / b.0, Unit::Num),
                    _ => return None,
                }
            }
            r = Some(match r {
                None => (sg * v.0, v.1),
                Some(a) if a.1 == v.1 => (a.0 + sg * v.0, a.1),
                _ => return None,
            })
        }
        r
    }
    match t {
        T::Num(v, _) => Some((*v, Unit::Num)),
        T::Dim(v, u) => match &**u {
            "dppx" | "x" => Some((*v, Unit::Res)),
            "dpi" => Some((v / 96.0, Unit::Res)),
            "dpcm" => Some((v * 2.54 / 96.0, Unit::Res)),
            _ => Some((len(*v, u)?, Unit::Len)),
        },
        T::Block('(', a) => sum(a, len),
        T::Func(n, a) => {
            let l: Vec<(f32, Unit)> = split_comma(a).into_iter().map(|x| sum(x, len)).collect::<Option<_>>()?;
            if l.iter().any(|x| x.1 != l[0].1) {
                return None;
            }
            let u = l.first()?.1;
            Some(match (&**n, l.as_slice()) {
                ("calc", [a]) => *a,
                ("sign", [a]) => (if a.0 == 0.0 { 0.0 } else { a.0.signum() }, Unit::Num),
                ("abs", [a]) => (a.0.abs(), u),
                ("min", l) => (l.iter().map(|x| x.0).fold(f32::INFINITY, f32::min), u),
                ("max", l) => (l.iter().map(|x| x.0).fold(f32::NEG_INFINITY, f32::max), u),
                ("clamp", [a, b, c]) => (b.0.min(c.0).max(a.0), u),
                _ => return None,
            })
        }
        _ => None,
    }
}

/// Evaluates `(min-width: 3px)`, `(400px <= width < 900px)`, `(hover)`…
pub fn feature(a: &[T], get: &mut dyn FnMut(&str) -> Option<Fv>, len: &dyn Fn(f32, &str) -> Option<f32>) -> Option<bool> {
    let nw = no_ws(a);
    let one = |t: &T| math(t, len);
    let val = |t: &[T], like: &Fv| -> Option<f32> {
        match (t, like) {
            // 0/0 and n/0: infinite
            ([a, T::Delim('/'), b], Fv::Ratio(_)) => match (one(a)?, one(b)?) {
                ((a, Unit::Num), (b, Unit::Num)) => Some(if b <= 0.0 { f32::INFINITY } else { a / b }),
                _ => None,
            },
            ([t], _) => match (one(t)?, like) {
                ((v, Unit::Num), Fv::Ratio(_) | Fv::Num(_)) | ((v, Unit::Len), Fv::Len(_)) | ((v, Unit::Res), Fv::Res(_)) => Some(v),
                ((_, Unit::Num), Fv::Len(_)) if matches!(t, T::Num(v, _) if *v == 0.0) => Some(0.0),
                _ => None,
            },
            _ => None,
        }
    };
    let num = |f: &Fv| match f {
        Fv::Len(v) | Fv::Num(v) | Fv::Ratio(v) | Fv::Res(v) => Some(*v),
        _ => None,
    };
    match nw.as_slice() {
        [T::Ident(n)] => {
            let f = get(&n.to_ascii_lowercase())?;
            Some(match f {
                Fv::Id(s) => s != "none" && s != "no-preference",
                _ => num(&f)? != 0.0,
            })
        }
        [T::Ident(n), T::Colon, v @ ..] => {
            let n = n.to_ascii_lowercase();
            let (base, op) = if let Some(r) = n.strip_prefix("min-") {
                (r.to_string(), 1)
            } else if let Some(r) = n.strip_prefix("max-") {
                (r.to_string(), -1)
            } else if let Some(r) = n.strip_prefix("-webkit-min-") {
                (format!("-webkit-{r}"), 1)
            } else if let Some(r) = n.strip_prefix("-webkit-max-") {
                (format!("-webkit-{r}"), -1)
            } else {
                (n, 0)
            };
            let f = get(&base)?;
            if let (Fv::Id(s), [T::Ident(x)]) = (&f, v) {
                let x = x.to_ascii_lowercase();
                let known = MEDIA_WORDS.iter().find(|w| w.0.split(' ').any(|n| n == base)).is_none_or(|w| w.1.split(' ').any(|v| v == x));
                return if op != 0 || !known { None } else { Some(x == *s) };
            }
            let x = val(v, &f)?;
            let y = num(&f)?;
            Some(match op {
                1 => y >= x,
                -1 => y <= x,
                _ => (y - x).abs() < 0.001,
            })
        }
        _ => {
            // Form with comparisons
            let mut parts: Vec<Vec<T>> = vec![vec![]];
            let mut ops: Vec<(char, bool)> = vec![];
            let mut i = 0;
            while i < nw.len() {
                if let T::Delim(c @ ('<' | '>' | '=')) = nw[i] {
                    let eq = c != '=' && nw.get(i + 1) == Some(&T::Delim('='));
                    ops.push((c, eq));
                    parts.push(vec![]);
                    i += 1 + eq as usize;
                    continue;
                }
                parts.last_mut().unwrap().push(nw[i].clone());
                i += 1;
            }
            if ops.is_empty() || ops.len() > 2 {
                return None;
            }
            let mut fi = None;
            for (k, p) in parts.iter().enumerate() {
                if let [T::Ident(n)] = p.as_slice() {
                    if let Some(f) = get(&n.to_ascii_lowercase()) {
                        fi = Some((k, f))
                    }
                }
            }
            let (_, f) = fi?;
            let vals: Option<Vec<f32>> =
                parts.iter().enumerate().map(|(k, p)| if Some(k) == fi.map(|x| x.0) { num(&f) } else { val(p, &f) }).collect();
            let vals = vals?;
            Some(ops.iter().enumerate().all(|(k, o)| {
                let (a, b) = (vals[k], vals[k + 1]);
                match o {
                    ('<', false) => a < b,
                    ('<', true) => a <= b,
                    ('>', false) => a > b,
                    ('>', true) => a >= b,
                    _ => (a - b).abs() < 0.001,
                }
            }))
        }
    }
}

// ---------------------------------------------------------------- Selectors

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Comb {
    Desc,
    Child,
    Next,
    Later,
}

#[derive(Clone, Debug)]
pub enum Simple {
    Any,
    Tag(Rc<str>, Rc<str>),
    Ns(Option<Rc<str>>),
    Id(Rc<str>),
    Class(Rc<str>),
    Attr { name: Rc<str>, op: char, val: Rc<str>, ci: Option<bool> },
    Is(Rc<Vec<Selector>>),
    Where(Rc<Vec<Selector>>),
    Not(Rc<Vec<Selector>>),
    Has(Rc<Vec<(Comb, Selector)>>),
    Nth { a: i32, b: i32, last: bool, of_type: bool, of: Option<Rc<Vec<Selector>>> },
    Pseudo(Rc<str>),
    Lang(Vec<Rc<str>>),
    Dir(bool),
    Scope,
    Host(Option<Rc<Vec<Selector>>>),
    Slotted(Rc<Vec<Selector>>),
    Part(Vec<Rc<str>>),
    Never,
}

/// Compounds from right to left: `parts[0]` is the subject, each following one carries the combinator that links it.
#[derive(Clone, Debug)]
pub struct Selector {
    pub parts: Vec<(Comb, Vec<Simple>)>,
    pub pseudo: Option<Rc<str>>,
    /// Pseudo-classes placed after the pseudo-element (e.g. ::before:hover): never true here.
    pub spec: (u32, u32, u32),
}

impl Selector {
    pub fn one(s: Simple) -> Selector {
        let mut x = Selector { parts: vec![(Comb::Desc, vec![s])], pseudo: None, spec: (0, 0, 0) };
        x.spec = x.calc();
        x
    }
    fn calc(&self) -> (u32, u32, u32) {
        let mut r = (0, 0, 0);
        fn best(l: &[Selector]) -> (u32, u32, u32) {
            // A pseudo-element has no place in :is() or behind &
            l.iter().filter(|s| s.pseudo.is_none()).map(|s| s.spec).max().unwrap_or((0, 0, 0))
        }
        for (_, c) in &self.parts {
            for s in c {
                let a = match s {
                    Simple::Id(_) => (1, 0, 0),
                    Simple::Class(_) | Simple::Attr { .. } | Simple::Pseudo(_) | Simple::Lang(_) | Simple::Dir(_) | Simple::Scope | Simple::Never => (0, 1, 0),
                    Simple::Tag(..) => (0, 0, 1),
                    Simple::Is(l) | Simple::Not(l) => best(l),
                    Simple::Has(l) => l.iter().map(|x| x.1.spec).max().unwrap_or((0, 0, 0)),
                    Simple::Nth { of, .. } => {
                        let b = of.as_ref().map(|l| best(l)).unwrap_or((0, 0, 0));
                        (b.0, b.1 + 1, b.2)
                    }
                    Simple::Host(l) => {
                        let b = l.as_ref().map(|l| best(l)).unwrap_or((0, 0, 0));
                        (b.0, b.1 + 1, b.2)
                    }
                    Simple::Slotted(l) => best(l),
                    _ => (0, 0, 0),
                };
                r = (r.0 + a.0, r.1 + a.1, r.2 + a.2)
            }
        }
        if let Some(p) = &self.pseudo {
            r.2 += 1;
            r.1 += p.contains(':') as u32 - p.contains("::") as u32
        }
        r
    }
}

/// List of selectors written apart; empty if it is wrong.
pub fn selectors(s: &str) -> Vec<Selector> {
    SelParser { ns: &[], parent: None, forgiving: false, scope: false, strict: false }.list(&tokenize(s), false).unwrap_or_default()
}
pub struct SelParser<'a> {
    pub ns: &'a [(String, String)],
    pub parent: Option<&'a Rc<Vec<Selector>>>,
    pub forgiving: bool,
    pub scope: bool,
    /// In @supports: a forgiving list no longer excuses an unknown selector.
    pub strict: bool,
}

const PSEUDO_ELEMS: &[&str] = &[
    "before", "after", "marker", "first-line", "first-letter", "placeholder", "selection", "backdrop", "file-selector-button", "details-content",
    "cue", "grammar-error", "spelling-error", "target-text", "highlight", "part", "slotted", "view-transition", "scroll-marker",
    "scroll-marker-group", "scroll-button", "column", "checkmark", "picker-icon", "search-text", "-webkit-scrollbar", "-webkit-scrollbar-thumb",
    "-webkit-scrollbar-track", "-webkit-scrollbar-corner", "-webkit-scrollbar-button", "-webkit-scrollbar-track-piece", "-webkit-resizer",
    "-webkit-search-cancel-button", "-webkit-search-decoration", "-webkit-inner-spin-button", "-webkit-outer-spin-button",
    "-webkit-slider-thumb", "-webkit-slider-runnable-track", "-webkit-slider-container", "-webkit-input-placeholder", "-webkit-details-marker",
    "-webkit-progress-bar", "-webkit-progress-value", "-webkit-progress-inner-element", "-webkit-meter-bar", "-webkit-meter-optimum-value",
    "-webkit-meter-suboptimum-value", "-webkit-meter-even-less-good-value", "-webkit-meter-inner-element", "-webkit-file-upload-button",
    "-webkit-color-swatch", "-webkit-color-swatch-wrapper", "-webkit-datetime-edit", "-webkit-calendar-picker-indicator",
    "-webkit-textfield-decoration-container", "-webkit-search-results-button", "-webkit-date-and-time-value",
];
const PSEUDO_CLASSES: &[&str] = &[
    "hover", "active", "focus", "focus-visible", "focus-within", "target", "target-within", "visited", "link", "any-link", "enabled", "disabled",
    "checked", "indeterminate", "default", "required", "optional", "valid", "invalid", "user-valid", "user-invalid", "in-range", "out-of-range",
    "read-only", "read-write", "placeholder-shown", "autofill", "empty", "root", "first-child", "last-child", "only-child", "first-of-type",
    "last-of-type", "only-of-type", "defined", "fullscreen", "modal", "popover-open", "open", "playing", "paused", "seeking", "buffering",
    "stalled", "muted", "volume-locked", "picture-in-picture", "local-link", "current", "past", "future", "-webkit-autofill",
    "-webkit-any-link", "-webkit-full-screen", "host", "scope", "target-current", "window-inactive", "horizontal", "vertical", "start", "end",
    "increment", "decrement", "single-button", "double-button", "no-button", "corner-present",
];

impl<'a> SelParser<'a> {
    pub fn list(&self, t: &[T], nested: bool) -> Option<Vec<Selector>> {
        let t = trim(t);
        if t.is_empty() {
            return if self.forgiving { Some(vec![]) } else { None };
        }
        let mut out = vec![];
        for p in split_comma(t) {
            match self.complex(p, nested) {
                Some((c, _)) if c.is_some() && !nested && !self.scope => {
                    if !self.forgiving {
                        return None;
                    }
                }
                Some((_, s)) => out.push(s),
                None if self.forgiving => {}
                None => return None,
            }
        }
        Some(out)
    }
    fn sub(&self, forgiving: bool) -> SelParser<'a> {
        SelParser { ns: self.ns, parent: self.parent, forgiving: forgiving && !self.strict, scope: self.scope, strict: self.strict }
    }
    /// Also returns the initial combinator (for :has and nesting).
    fn complex(&self, t: &[T], nested: bool) -> Option<(Option<Comb>, Selector)> {
        let mut parts: Vec<(Comb, Vec<Simple>)> = vec![];
        let mut comb: Option<Comb> = None;
        let mut lead: Option<Comb> = None;
        let mut pseudo: Option<Rc<str>> = None;
        let mut i = 0;
        // An & even deep inside a function, or in a refused piece of :is(), counts
        fn amp(t: &[T]) -> bool {
            t.iter().any(|x| match x {
                T::Delim('&') => true,
                T::Func(_, a) | T::Block(_, a) => amp(a),
                _ => false,
            })
        }
        let has_amp = nested && amp(t);
        let t = trim(t);
        if t.is_empty() {
            return None;
        }
        while i < t.len() {
            // Combinator
            let mut ws = false;
            let mut c = None;
            while i < t.len() {
                match &t[i] {
                    T::Ws => ws = true,
                    T::Delim('>') if c.is_none() => c = Some(Comb::Child),
                    T::Delim('+') if c.is_none() => c = Some(Comb::Next),
                    T::Delim('~') if c.is_none() => c = Some(Comb::Later),
                    _ => break,
                }
                i += 1;
            }
            if i >= t.len() {
                return None;
            }
            if parts.is_empty() {
                lead = c;
            } else {
                if pseudo.is_some() {
                    return None;
                }
                comb = Some(c.or(if ws { Some(Comb::Desc) } else { None })?);
            }
            let st = i;
            let mut v: Vec<Simple> = vec![];
            while i < t.len() {
                match &t[i] {
                    T::Ws | T::Delim('>') | T::Delim('+') | T::Delim('~') => break,
                    T::Delim('&') => {
                        match self.parent {
                            Some(p) => v.push(Simple::Is(p.clone())),
                            None => v.push(Simple::Where(Rc::new(vec![Selector::one(Simple::Scope)]))),
                        }
                        i += 1;
                    }
                    T::Delim('*') | T::Ident(_) | T::Delim('|') => {
                        if i != st && !matches!(t[i - 1], T::Delim('&')) {
                            return None;
                        }
                        let name = |i: &mut usize| -> Option<Option<Rc<str>>> {
                            let r = match t.get(*i)? {
                                T::Delim('*') => None,
                                T::Ident(s) => Some(s.clone()),
                                _ => return None,
                            };
                            *i += 1;
                            Some(r)
                        };
                        let bar = |k: usize| matches!(t.get(k), Some(T::Delim('|'))) && !matches!(t.get(k + 1), Some(T::Delim('|')));
                        if bar(i) {
                            i += 1;
                            v.push(Simple::Ns(Some("".into())));
                            if let Some(n) = name(&mut i)? {
                                v.push(Simple::Tag(n.to_ascii_lowercase().into(), n))
                            } else {
                                v.push(Simple::Any)
                            }
                            continue;
                        }
                        let first = name(&mut i)?;
                        if bar(i) && matches!(t.get(i + 1), Some(T::Ident(_) | T::Delim('*'))) {
                            i += 1;
                            if let Some(p) = first {
                                let u = self.ns.iter().rev().find(|x| x.0 == *p)?;
                                v.push(Simple::Ns(Some(u.1.as_str().into())));
                            }
                            match name(&mut i)? {
                                Some(n) => v.push(Simple::Tag(n.to_ascii_lowercase().into(), n)),
                                None => v.push(Simple::Any),
                            }
                        } else {
                            if let Some(u) = self.ns.iter().rev().find(|x| x.0.is_empty()) {
                                v.push(Simple::Ns(Some(u.1.as_str().into())));
                            }
                            match first {
                                Some(n) => v.push(Simple::Tag(n.to_ascii_lowercase().into(), n)),
                                None => v.push(Simple::Any),
                            }
                        }
                    }
                    T::Hash(h, true) => {
                        v.push(Simple::Id(h.clone()));
                        i += 1
                    }
                    T::Delim('.') => {
                        let Some(T::Ident(c)) = t.get(i + 1).filter(|_| pseudo.is_none()) else { return None };
                        v.push(Simple::Class(c.clone()));
                        i += 2
                    }
                    T::Block('[', a) if pseudo.is_none() => {
                        v.push(self.attr(a)?);
                        i += 1
                    }
                    T::Colon => {
                        let el = matches!(t.get(i + 1), Some(T::Colon));
                        let k = i + 1 + el as usize;
                        let x = t.get(k)?;
                        i = k + 1;
                        match x {
                            T::Ident(n) => {
                                let n = n.to_ascii_lowercase();
                                if el || matches!(n.as_str(), "before" | "after" | "first-line" | "first-letter") {
                                    if !PSEUDO_ELEMS.contains(&n.as_str()) && (self.strict || !n.starts_with("-webkit-")) {
                                        return None;
                                    }
                                    let nn = match n.as_str() {
                                        "-webkit-input-placeholder" => "placeholder".into(),
                                        "-webkit-file-upload-button" => "file-selector-button".into(),
                                        _ => n,
                                    };
                                    pseudo = Some(match &pseudo {
                                        Some(p) => format!("{p}::{nn}").into(),
                                        None => nn.into(),
                                    });
                                } else {
                                    if !PSEUDO_CLASSES.contains(&n.as_str()) {
                                        return None;
                                    }
                                    // State of a scroll marker or button
                                    if let Some(p) = &pseudo {
                                        if n == "target-current" && p.ends_with("scroll-marker") || matches!(n.as_str(), "enabled" | "disabled") && p.starts_with("scroll-button(") {
                                            pseudo = Some(format!("{p}:{n}").into());
                                            continue;
                                        }
                                    }
                                    let x = if pseudo.is_some() && n != "empty" {
                                        Simple::Never
                                    } else {
                                        match n.as_str() {
                                            "scope" => Simple::Scope,
                                            "host" => Simple::Host(None),
                                            "first-child" => nth(0, 1, false, false),
                                            "last-child" => nth(0, 1, true, false),
                                            "first-of-type" => nth(0, 1, false, true),
                                            "last-of-type" => nth(0, 1, true, true),
                                            "only-child" => {
                                                v.push(nth(0, 1, false, false));
                                                nth(0, 1, true, false)
                                            }
                                            "only-of-type" => {
                                                v.push(nth(0, 1, false, true));
                                                nth(0, 1, true, true)
                                            }
                                            _ => Simple::Pseudo(n.into()),
                                        }
                                    };
                                    v.push(x);
                                }
                            }
                            T::Func(n, a) => match (&**n, el) {
                                ("is" | "-webkit-any" | "matches", false) => v.push(Simple::Is(Rc::new(self.sub(true).list(a, false)?))),
                                ("where", false) => v.push(Simple::Where(Rc::new(self.sub(true).list(a, false)?))),
                                ("not", false) => v.push(Simple::Not(Rc::new(self.sub(false).list(a, false)?))),
                                ("has", false) => {
                                    let mut l = vec![];
                                    let sp = self.sub(false);
                                    for p in split_comma(a) {
                                        let (c, s) = sp.complex(p, false)?;
                                        l.push((c.unwrap_or(Comb::Desc), s))
                                    }
                                    v.push(Simple::Has(Rc::new(l)))
                                }
                                ("nth-child" | "nth-last-child" | "nth-of-type" | "nth-last-of-type", false) => {
                                    let k = a.iter().position(|x| x.is("of")).filter(|_| n.ends_with("child"));
                                    let (x, of) = match k {
                                        Some(k) => (&a[..k], Some(Rc::new(self.sub(false).list(&a[k + 1..], false)?))),
                                        None => (&a[..], None),
                                    };
                                    let (p, q) = an_b(x)?;
                                    v.push(Simple::Nth { a: p, b: q, last: n.contains("last"), of_type: n.contains("type"), of })
                                }
                                ("lang", false) => v.push(Simple::Lang(
                                    split_comma(a)
                                        .iter()
                                        .map(|x| match x.first() {
                                            Some(T::Ident(s) | T::Str(s)) => Some(s.clone()),
                                            Some(T::Delim('*')) => Some(to_text(x).into()),
                                            _ => None,
                                        })
                                        .collect::<Option<_>>()?,
                                )),
                                ("dir", false) => {
                                    let [T::Ident(d)] = trim(a) else { return None };
                                    v.push(match d.to_ascii_lowercase().as_str() {
                                        "ltr" => Simple::Dir(false),
                                        "rtl" => Simple::Dir(true),
                                        _ => Simple::Never,
                                    })
                                }
                                ("host" | "host-context", false) => v.push(Simple::Host(Some(Rc::new(self.sub(false).list(a, false)?)))),
                                ("state", false) => v.push(Simple::Never),
                                ("slotted", true) => v.push(Simple::Slotted(Rc::new(self.sub(false).list(a, false)?))),
                                ("part", true) => v.push(Simple::Part(layer_name(a))),
                                ("scroll-button", true) => {
                                    let a = no_ws(a);
                                    pseudo = Some(match &a[..] {
                                        [T::Ident(s)] => format!("scroll-button({})", s.to_ascii_lowercase()).into(),
                                        [T::Delim('*')] => "scroll-button(*)".into(),
                                        _ => return None,
                                    })
                                }
                                ("highlight" | "cue" | "picker" | "view-transition-group", true) => pseudo = Some("\0none".into()),
                                _ => return None,
                            },
                            _ => return None,
                        }
                    }
                    _ => return None,
                }
            }
            if v.is_empty() && pseudo.is_none() {
                return None;
            }
            parts.push((comb.unwrap_or(Comb::Desc), v));
        }
        if nested && (!has_amp || lead.is_some()) {
            let amp = match self.parent {
                Some(p) => Simple::Is(p.clone()),
                None => Simple::Scope,
            };
            let l = lead.take();
            parts[0].0 = l.unwrap_or(Comb::Desc);
            parts.insert(0, (Comb::Desc, vec![amp]));
        } else if !nested && lead.is_some() && self.scope {
            let l = lead.take().unwrap();
            parts[0].0 = l;
            parts.insert(0, (Comb::Desc, vec![Simple::Scope]));
        }
        // parts goes from left to right, the combinator comes before; the list is reversed.
        let n = parts.len();
        let mut rev = vec![];
        for k in (0..n).rev() {
            let c = if k + 1 < n { parts[k + 1].0 } else { Comb::Desc };
            rev.push((c, std::mem::take(&mut parts[k].1)));
        }
        let mut s = Selector { parts: rev, pseudo, spec: (0, 0, 0) };
        s.spec = s.calc();
        Some((lead, s))
    }
    fn attr(&self, a: &[T]) -> Option<Simple> {
        // The prefix and the name touch each other
        if a.windows(2).any(|w| matches!(w, [T::Delim('|'), T::Ws])) || a.windows(3).any(|w| matches!(w, [T::Ident(_), T::Ws, T::Delim('|')]) && !matches!(w[2], T::Delim('='))) && !a.iter().any(|x| matches!(x, T::Delim('='))) {
            return None;
        }
        let a = no_ws(a);
        let mut i = 0;
        // Namespace prefix ignored
        if matches!(a.get(1), Some(T::Delim('|'))) && matches!(a.get(2), Some(T::Ident(_))) {
            i = 2
        } else if matches!(a.first(), Some(T::Delim('|'))) {
            i = 1
        }
        let T::Ident(n) = a.get(i)? else { return None };
        i += 1;
        if i >= a.len() {
            return Some(Simple::Attr { name: n.clone(), op: ' ', val: "".into(), ci: None });
        }
        let op = match a.get(i)? {
            T::Delim('=') => '=',
            T::Delim(c @ ('~' | '|' | '^' | '$' | '*')) => {
                i += 1;
                if a.get(i)? != &T::Delim('=') {
                    return None;
                }
                *c
            }
            _ => return None,
        };
        i += 1;
        let (T::Ident(v) | T::Str(v)) = a.get(i)? else { return None };
        i += 1;
        let ci = match a.get(i) {
            Some(t) if t.is("i") => Some(true),
            Some(t) if t.is("s") => Some(false),
            None => None,
            _ => return None,
        };
        Some(Simple::Attr { name: n.clone(), op, val: v.clone(), ci })
    }
}

fn nth(a: i32, b: i32, last: bool, of_type: bool) -> Simple {
    Simple::Nth { a, b, last, of_type, of: None }
}

pub fn an_b(t: &[T]) -> Option<(i32, i32)> {
    let s: String = to_text(trim(t)).to_ascii_lowercase();
    let s: String = {
        // Space is only allowed around the sign
        let mut o = String::new();
        let c: Vec<char> = s.chars().collect();
        for (i, &x) in c.iter().enumerate() {
            if x == ' ' {
                let p = o.chars().last().unwrap_or(' ');
                let n = c.get(i + 1).copied().unwrap_or(' ');
                if !(p == '+' || p == '-' || n == '+' || n == '-') {
                    return None;
                }
                continue;
            }
            o.push(x)
        }
        o
    };
    if s == "odd" {
        return Some((2, 1));
    }
    if s == "even" {
        return Some((2, 0));
    }
    // to_text loses the + sign of "+3"; "2n+1" arrives as 2n then 1
    if let Some(k) = s.find('n') {
        let a = match &s[..k] {
            "" | "+" => 1,
            "-" => -1,
            x => x.trim_start_matches('+').parse().ok()?,
        };
        let r = &s[k + 1..];
        let b = if r.is_empty() { 0 } else { r.trim_start_matches('+').parse().ok()? };
        Some((a, b))
    } else {
        Some((0, s.trim_start_matches('+').parse().ok()?))
    }
}
