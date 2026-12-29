// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A stylesheet as a list of rules, so that an export keeps those its layers can use and no other.
use kalka_doc::decls;
use kalka_style::value;
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

pub(crate) type Decl = (String, String);

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Item {
    /// Selectors, and what is between the brackets.
    Rule { selector: String, body: String },
    /// `@media`, `@supports`, `@container`, `@layer` with the rules inside.
    Group { head: String, items: Vec<Item> },
    /// Any other `@` rule, whole: `@keyframes`, `@font-face`, `@property`.
    At { head: String, body: String },
}

/// Reads a stylesheet. What is not closed ends with it.
pub(crate) fn read(css: &str) -> Vec<Item> {
    items(&without_comments(css), 0)
}

fn items(css: &str, depth: u32) -> Vec<Item> {
    let mut out = vec![];
    let mut rest = css;
    while let Some((stop, mark)) = next(rest, &[b'{', b';']) {
        let head = rest[..stop].trim();
        rest = &rest[stop + 1..];
        if mark == b';' {
            // `@import`, `@charset`: what they bring is not in the document.
            continue;
        }
        let end = closing(rest);
        let body = &rest[..end];
        rest = rest.get(end + 1..).unwrap_or("");
        let word = head.split(|c: char| c.is_whitespace() || c == '(').next().unwrap_or("");
        out.push(match word {
            "@media" | "@supports" | "@container" | "@layer" | "@scope" if depth < 32 => Item::Group { head: head.into(), items: items(body, depth + 1) },
            w if w.starts_with('@') => Item::At { head: head.into(), body: body.trim().into() },
            _ => Item::Rule { selector: head.into(), body: body.trim().into() },
        })
    }
    out
}

/// The first of some characters outside quotes and brackets.
fn next(s: &str, marks: &[u8]) -> Option<(usize, u8)> {
    let (mut quote, mut depth, mut skip) = (0u8, 0i32, false);
    for (i, &c) in s.as_bytes().iter().enumerate() {
        match c {
            _ if skip => skip = false,
            b'\\' => skip = true,
            _ if quote != 0 => {
                if c == quote {
                    quote = 0
                }
            }
            b'"' | b'\'' => quote = c,
            b'(' => depth += 1,
            b')' => depth -= 1,
            _ if depth <= 0 && marks.contains(&c) => return Some((i, c)),
            _ => {}
        }
    }
    None
}
/// Where the bracket opened just before closes.
fn closing(s: &str) -> usize {
    let (mut at, mut open) = (0, 1);
    while let Some((i, c)) = next(&s[at..], &[b'{', b'}']) {
        open += if c == b'{' { 1 } else { -1 };
        if open == 0 {
            return at + i;
        }
        at += i + 1
    }
    s.len()
}

fn without_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(i) = rest.find("/*") {
        out.push_str(&rest[..i]);
        rest = rest[i + 2..].split_once("*/").map_or("", |p| p.1)
    }
    out.push_str(rest);
    out
}

/// What one compound of a selector asks of an element: `a.link[href]:hover` is a tag, a class and an attribute.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Asks {
    pub tag: String,
    pub id: String,
    pub classes: Vec<String>,
    /// Names, with the value when the selector gives one whole.
    pub attrs: Vec<(String, Option<String>)>,
    /// `:hover`, `::before`, as written.
    pub pseudo: Vec<String>,
    /// What is between it and the compound before: `' '`, `>`, `+` or `~`.
    pub after: char,
}
impl Default for Asks {
    fn default() -> Asks {
        Asks { tag: String::new(), id: String::new(), classes: vec![], attrs: vec![], pseudo: vec![], after: ' ' }
    }
}
impl Asks {
    fn is_empty(&self) -> bool {
        self.tag.is_empty() && self.id.is_empty() && self.classes.is_empty() && self.attrs.is_empty() && self.pseudo.is_empty()
    }
    /// A class and nothing else: what the app writes, and what a class of ours is as strong as.
    pub fn only_class(&self) -> Option<&str> {
        (self.classes.len() == 1 && self.tag.is_empty() && self.id.is_empty() && self.attrs.is_empty()).then(|| self.classes[0].as_str())
    }
}

/// The compounds of one selector, first to last. What is in `:is()`, `:not()` or `:has()` is not looked into:
/// a rule kept for nothing costs a line, a rule lost costs the look.
pub(crate) fn compounds(selector: &str) -> Vec<Asks> {
    let mut out = vec![];
    let mut now = Asks::default();
    let c: Vec<char> = selector.chars().collect();
    let mut i = 0;
    // A name, its backslashes read.
    let name = |i: &mut usize| {
        let mut s = String::new();
        while let Some(&k) = c.get(*i) {
            if k == '\\' {
                *i += 1;
                let hex: String = c[*i..].iter().take(6).take_while(|h| h.is_ascii_hexdigit()).collect();
                if hex.is_empty() {
                    s.extend(c.get(*i));
                    *i += 1
                } else {
                    *i += hex.len();
                    s.extend(u32::from_str_radix(&hex, 16).ok().and_then(char::from_u32));
                    *i += usize::from(c.get(*i).is_some_and(|c| c.is_whitespace()))
                }
            } else if k.is_alphanumeric() || k == '-' || k == '_' || !k.is_ascii() {
                s.push(k);
                *i += 1
            } else {
                break;
            }
        }
        s
    };
    while i < c.len() {
        match c[i] {
            '.' => {
                i += 1;
                now.classes.push(name(&mut i))
            }
            '#' => {
                i += 1;
                now.id = name(&mut i)
            }
            '[' => {
                i += 1;
                let from = i;
                while i < c.len() && c[i] != ']' {
                    i += 1
                }
                let inside: String = c[from..i].iter().collect();
                i += 1;
                let (n, v) = match inside.split_once('=') {
                    Some((n, v)) if !n.ends_with(['~', '|', '^', '$', '*']) => (n, Some(v.trim().trim_matches(['"', '\'']).to_string())),
                    Some((n, _)) => (n.trim_end_matches(['~', '|', '^', '$', '*']), None),
                    None => (inside.as_str(), None),
                };
                now.attrs.push((n.trim().to_ascii_lowercase(), v))
            }
            ':' => {
                let from = i;
                while c.get(i) == Some(&':') {
                    i += 1
                }
                name(&mut i);
                if c.get(i) == Some(&'(') {
                    let mut open = 0;
                    while i < c.len() {
                        open += i32::from(c[i] == '(') - i32::from(c[i] == ')');
                        i += 1;
                        if open == 0 {
                            break;
                        }
                    }
                }
                now.pseudo.push(c[from..i].iter().collect())
            }
            // Any element, which is one all the same.
            '*' => {
                now.tag = "*".into();
                i += 1
            }
            k if k.is_alphabetic() || k == '\\' || k == '_' => now.tag = name(&mut i).to_ascii_lowercase(),
            k => {
                if (k.is_whitespace() || matches!(k, '>' | '+' | '~')) && !now.is_empty() {
                    out.push(std::mem::take(&mut now))
                }
                if matches!(k, '>' | '+' | '~') {
                    now.after = k
                }
                i += 1
            }
        }
    }
    if !now.is_empty() {
        out.push(now)
    }
    out
}

/// What the elements of an export have, to know which rules can be of use.
#[derive(Default)]
pub(crate) struct Seen {
    pub tags: HashSet<&'static str>,
    pub ids: HashSet<String>,
    pub classes: HashSet<String>,
    pub attrs: HashMap<&'static str, HashSet<String>>,
}
impl Seen {
    fn has(&self, a: &Asks) -> bool {
        (matches!(a.tag.as_str(), "" | "*" | "html" | "body") || self.tags.contains(a.tag.as_str()))
            && (a.id.is_empty() || self.ids.contains(&a.id))
            && a.classes.iter().all(|c| self.classes.contains(c))
            && a.attrs.iter().all(|(n, v)| self.attrs.get(n.as_str()).is_some_and(|all| v.as_ref().is_none_or(|v| all.contains(v))))
    }
}

/// Whether a rule only gives variables their values.
fn only_vars(body: &str) -> bool {
    !body.contains('{') && decls(body).all(|d| d.0.starts_with("--"))
}

/// The attributes and classes that rules of variables ask for: a layer written alone has to say itself the
/// ones that are around it, such as `data-theme="dark"`.
pub(crate) fn modes(all: &[Item]) -> (HashSet<String>, HashSet<String>) {
    let (mut attrs, mut classes) = (HashSet::new(), HashSet::new());
    each_rule(all, &mut |selector, body| {
        if only_vars(body) {
            for one in value::list(selector) {
                for a in compounds(one) {
                    attrs.extend(a.attrs.into_iter().map(|a| a.0));
                    classes.extend(a.classes)
                }
            }
        }
    });
    (attrs, classes)
}
pub(crate) fn each_rule<'a>(all: &'a [Item], f: &mut dyn FnMut(&'a str, &'a str)) {
    for i in all {
        match i {
            Item::Rule { selector, body } => f(selector, body),
            Item::Group { items, .. } => each_rule(items, f),
            Item::At { .. } => {}
        }
    }
}

/// The rules `seen` can use, `leave` telling the ones the caller writes in another way.
pub(crate) fn kept(all: &[Item], seen: &Seen, leave: &dyn Fn(&Asks) -> bool) -> Vec<Item> {
    let mut out = vec![];
    for i in all {
        match i {
            Item::Rule { selector, body } => {
                let some: Vec<&str> = value::list(selector)
                    .filter(|s| {
                        let c = compounds(s);
                        c.iter().all(|a| seen.has(a)) && !matches!(&c[..], [one] if leave(one) && !body.contains('{'))
                    })
                    .collect();
                if !some.is_empty() && !body.is_empty() {
                    out.push(Item::Rule { selector: some.join(", "), body: body.clone() })
                }
            }
            Item::Group { head, items } => {
                // Under a condition a rule has to stay a rule.
                let items = kept(items, seen, &|_| false);
                if !items.is_empty() {
                    out.push(Item::Group { head: head.clone(), items })
                }
            }
            // The fonts are chosen by family, the animations once the rest is known.
            Item::At { head, .. } if head.starts_with("@font-face") => {}
            i => out.push(i.clone()),
        }
    }
    out
}

/// The names `var()` asks for in some text.
pub(crate) fn var_names(css: &str, into: &mut HashSet<String>) {
    for part in css.split("var(").skip(1) {
        let n = part.trim_start();
        let n = &n[..n.find(|c: char| c == ')' || c == ',' || c.is_whitespace()).unwrap_or(n.len())];
        if n.starts_with("--") && !into.contains(n) {
            into.insert(n.into());
        }
    }
}

/// Takes away the variables and the animations nothing in `text` or in the rules asks for.
pub(crate) fn prune(all: &mut Vec<Item>, text: &str) {
    let mut worth: HashMap<String, Vec<String>> = HashMap::new();
    let mut used = HashSet::new();
    var_names(text, &mut used);
    let mut said = String::new();
    each_rule(all, &mut |_, body| {
        if body.contains('{') {
            var_names(body, &mut used);
            said.push_str(body);
            return;
        }
        for (n, v) in decls(body) {
            if n.starts_with("--") {
                worth.entry(n.into()).or_default().push(v.into())
            } else {
                var_names(v, &mut used);
                if n.starts_with("animation") {
                    said.push_str(v);
                    said.push(' ')
                }
            }
        }
    });
    for i in all.iter() {
        if let Item::At { body, .. } = i {
            var_names(body, &mut used)
        }
    }
    let mut new: Vec<String> = used.iter().cloned().collect();
    while let Some(n) = new.pop() {
        let mut more = HashSet::new();
        worth.get(&n).into_iter().flatten().for_each(|v| var_names(v, &mut more));
        new.extend(more.into_iter().filter(|m| used.insert(m.clone())))
    }
    let moves = |name: &str| text.contains(name) || said.contains(name);
    drop_unused(all, &used, &moves)
}
fn drop_unused(all: &mut Vec<Item>, used: &HashSet<String>, moves: &dyn Fn(&str) -> bool) {
    all.retain_mut(|i| match i {
        Item::Rule { body, .. } => {
            if !body.contains('{') && decls(body).any(|d| d.0.starts_with("--")) {
                *body = decls(body).filter(|d| !d.0.starts_with("--") || used.contains(d.0)).map(|(n, v)| format!("{n}: {v}")).collect::<Vec<_>>().join("; ")
            }
            !body.is_empty()
        }
        Item::Group { items, .. } => {
            drop_unused(items, used, moves);
            !items.is_empty()
        }
        Item::At { head, .. } => match head.split_once(char::is_whitespace) {
            Some((k, name)) if k.ends_with("keyframes") => moves(name.trim()),
            Some(("@property", name)) => used.contains(name.trim()),
            _ => true,
        },
    })
}

/// A stylesheet laid out a declaration a line.
pub(crate) fn write(all: &[Item], level: usize, out: &mut String) {
    for i in all {
        pad(out, level);
        match i {
            Item::Rule { selector, body } => {
                out.push_str(selector);
                out.push_str(" {\n");
                write_body(body, level + 1, out)
            }
            Item::Group { head, items } => {
                out.push_str(head);
                out.push_str(" {\n");
                write(items, level + 1, out)
            }
            Item::At { head, body } => {
                out.push_str(head);
                out.push_str(" {\n");
                write_body(body, level + 1, out)
            }
        }
        pad(out, level);
        out.push_str("}\n")
    }
}
fn write_body(body: &str, level: usize, out: &mut String) {
    // Declarations, and the rules some have inside: steps of an animation, `&:hover`.
    let mut rest = body;
    while !rest.trim().is_empty() {
        let (stop, mark) = next(rest, &[b';', b'{']).unwrap_or((rest.len(), b';'));
        let said = rest[..stop].trim();
        rest = rest.get(stop + 1..).unwrap_or("");
        if mark == b'{' {
            let end = closing(rest);
            pad(out, level);
            out.push_str(said);
            out.push_str(" {\n");
            if level < 40 { write_body(&rest[..end], level + 1, out) } else { out.push_str(&rest[..end]) }
            pad(out, level);
            out.push_str("}\n");
            rest = rest.get(end + 1..).unwrap_or("")
        } else if let Some((n, v)) = said.split_once(':') {
            pad(out, level);
            out.push_str(n.trim());
            out.push_str(": ");
            out.push_str(v.trim());
            out.push_str(";\n")
        }
    }
}
/// A body without the rules inside it.
pub(crate) fn flat(body: &str) -> Cow<'_, str> {
    if !body.contains('{') {
        return body.into();
    }
    let mut out = String::new();
    let mut rest = body;
    while let Some((stop, mark)) = next(rest, &[b';', b'{']) {
        if mark == b';' {
            out.push_str(&rest[..=stop]);
            rest = &rest[stop + 1..]
        } else {
            rest = &rest[stop + 1..];
            rest = rest.get(closing(rest) + 1..).unwrap_or("")
        }
    }
    out.push_str(rest);
    out.into()
}
pub(crate) fn pad(out: &mut String, level: usize) {
    out.extend(std::iter::repeat_n("  ", level))
}

pub(crate) fn rule(selector: impl Into<String>, all: &[Decl]) -> Item {
    Item::Rule { selector: selector.into(), body: text(all) }
}
/// Declarations as a `style` attribute has them.
pub(crate) fn text(all: &[Decl]) -> String {
    all.iter().map(|(n, v)| format!("{n}: {v}")).collect::<Vec<_>>().join("; ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(classes: &[&str]) -> Seen {
        Seen { classes: classes.iter().map(|c| c.to_string()).collect(), tags: ["div", "a"].into(), ..Seen::default() }
    }

    #[test]
    fn rules_groups_and_the_rest_are_told_apart() {
        let s = read("@import url(\"a;b.css\"); /* {x} */ .a, .b:hover { color: red; background: url('}') } @media (min-width: 4px) { .a { x: y } } @keyframes spin { to { rotate: 1turn } } .open { a: b");
        assert_eq!(s.len(), 4);
        assert!(matches!(&s[1], Item::Group { head, items } if head == "@media (min-width: 4px)" && items.len() == 1));
        assert!(matches!(&s[3], Item::Rule { body, .. } if body == "a: b"));
    }

    #[test]
    fn a_selector_says_what_it_asks() {
        let c = compounds("nav > a.big\\:x[data-t=\"1\"]:not(.y):hover");
        assert_eq!(c.len(), 2);
        assert_eq!((c[1].tag.as_str(), c[1].classes[0].as_str(), c[1].attrs[0].clone()), ("a", "big:x", ("data-t".into(), Some("1".into()))));
        assert_eq!(c[1].pseudo, [":not(.y)", ":hover"]);
        assert_eq!(compounds(".\\31 0")[0].only_class(), Some("10"));
    }

    #[test]
    fn only_what_is_used_is_kept() {
        let all = read(":root { --a: var(--b); --b: 1px; --c: 2px } .x { width: var(--a); animation: spin 1s } .no { x: y } p { x: y } @keyframes spin { to { x: y } } @keyframes other { to { x: y } } @media print { .no { x: y } }");
        let mut k = kept(&all, &seen(&["x"]), &|_| false);
        prune(&mut k, "");
        let mut out = String::new();
        write(&k, 0, &mut out);
        assert_eq!(out, ":root {\n  --a: var(--b);\n  --b: 1px;\n}\n.x {\n  width: var(--a);\n  animation: spin 1s;\n}\n@keyframes spin {\n  to {\n    x: y;\n  }\n}\n")
    }
}
