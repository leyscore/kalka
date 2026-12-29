// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer's style is once its classes are counted: what the editor reads to know how a frame lays
//! out what it holds. It knows the selectors Kalka writes, a tag, classes and
//! attributes together, and variables.
//! The engine has the whole cascade; asking it means waiting for a page.
use crate::model::{Doc, Id, Node};
use crate::name::{self, Name};
use crate::style::decls;
use std::borrow::Cow;
use std::collections::HashMap;

/// What `font` covers, among what is read here.
const FONT: [&str; 5] = ["font-style", "font-weight", "font-size", "line-height", "font-family"];

/// What `font` says of each of `FONT`. `None` for a font of the computer (`caption`), and where variables hide which is which.
pub fn font(css: &str) -> Option<[&str; 5]> {
    let css = css.trim();
    if matches!(css, "inherit" | "initial" | "unset" | "revert" | "revert-layer") {
        return Some([css; 5]);
    }
    let mut said = ["normal"; 5];
    let mut rest = css;
    loop {
        // A word ends at a space or a slash out of parentheses.
        let mut deep = 0;
        let end = rest.find(|c: char| {
            deep += (c == '(') as i32 - (c == ')') as i32;
            deep == 0 && (c.is_whitespace() || c == '/')
        })?;
        let (word, after) = (&rest[..end], rest[end..].trim_start());
        let number = word.trim_start_matches(['+', '.']).starts_with(|c: char| c.is_ascii_digit());
        let size = number && word.ends_with(|c: char| c.is_alphabetic() || c == '%') && !word.ends_with("deg") || matches!(word, "xx-small" | "x-small" | "small" | "medium" | "large" | "x-large" | "xx-large" | "xxx-large" | "smaller" | "larger");
        let sum = ["calc(", "clamp(", "min(", "max("].iter().any(|f| word.starts_with(f));
        if size || sum || after.starts_with('/') {
            said[2] = word;
            rest = after;
            break;
        }
        match word {
            "italic" | "oblique" => said[0] = word,
            "bold" | "bolder" | "lighter" => said[1] = word,
            _ if number && !word.ends_with("deg") => said[1] = word,
            _ if word.starts_with("var(") => return None,
            _ => {}
        }
        rest = after
    }
    if let Some(line) = rest.strip_prefix('/') {
        let line = line.trim_start();
        let mut deep = 0;
        let end = line.find(|c: char| {
            deep += (c == '(') as i32 - (c == ')') as i32;
            deep == 0 && c.is_whitespace()
        })?;
        (said[3], rest) = (&line[..end], line[end..].trim_start())
    }
    said[4] = rest;
    (!rest.is_empty()).then_some(said)
}

struct Rule {
    tag: String,
    classes: Vec<String>,
    /// What attributes are, as `data-theme` for the modes of variables.
    attrs: Vec<(Name, String)>,
    decls: Vec<(String, String)>,
}

/// Who a rule may be for; the page itself is no layer.
#[derive(Clone, Copy)]
struct Who<'a> {
    tag: &'a str,
    class: &'a str,
    node: Option<&'a Node>,
}
const PAGE: Who = Who { tag: "html", class: "", node: None };

#[derive(Default)]
pub(crate) struct Rules {
    /// The last written at the end.
    all: Vec<Rule>,
    /// Where the rules of a class are, by its first class.
    by_class: HashMap<String, Vec<usize>>,
    by_tag: HashMap<String, Vec<usize>>,
    /// Those that ask for an attribute and no class.
    by_attr: Vec<usize>,
}

impl Rules {
    pub fn read(sheets: impl Iterator<Item = impl AsRef<str>>) -> Rules {
        let mut r = Rules::default();
        for s in sheets {
            r.block(&without_comments(s.as_ref()))
        }
        r
    }
    fn block(&mut self, css: &str) {
        let mut rest = css;
        while let Some(open) = rest.find(['{', ';']) {
            if rest.as_bytes()[open] == b';' {
                // `@import …;`
                rest = &rest[open + 1..];
                continue;
            }
            let head = rest[..open].trim();
            let body = &rest[open + 1..];
            let end = closing(body);
            let inner = &body[..end];
            rest = body.get(end + 1..).unwrap_or("");
            if head.starts_with("@layer") || head.starts_with("@supports") {
                self.block(inner)
            } else if !head.starts_with('@') {
                self.rule(head, inner)
            }
        }
    }
    fn rule(&mut self, head: &str, body: &str) {
        let said: Vec<(String, String)> = decls(body).map(|(n, v)| (n.into(), v.trim_end_matches("!important").trim_end().into())).collect();
        for (tag, classes, attrs) in head.split(',').filter_map(|s| compound(s.trim())) {
            let at = self.all.len();
            match classes.first() {
                Some(c) => self.by_class.entry(c.clone()).or_default().push(at),
                None if !attrs.is_empty() => self.by_attr.push(at),
                None => self.by_tag.entry(tag.clone()).or_default().push(at),
            }
            self.all.push(Rule { tag, classes, attrs, decls: said.clone() })
        }
    }
    /// The properties the rules of a layer speak of.
    fn names<'a>(&'a self, who: Who<'a>) -> impl Iterator<Item = &'a str> {
        self.of(who).flat_map(|i| self.all[i].decls.iter().map(|d| d.0.as_str()))
    }
    fn of<'a>(&'a self, who: Who<'a>) -> impl Iterator<Item = usize> + 'a {
        let Who { tag, class, node } = who;
        let has = |c: &str| class.split_ascii_whitespace().any(|w| w == c);
        let of_classes = class.split_ascii_whitespace().filter_map(|c| self.by_class.get(c)).flatten();
        let of_tag = self.by_tag.get(tag).into_iter().chain(self.by_tag.get("*")).flatten();
        of_classes.chain(of_tag).chain(&self.by_attr).copied().filter(move |i| {
            let r = &self.all[*i];
            (r.tag.is_empty() || r.tag == "*" || r.tag == tag) && r.classes.iter().all(|c| has(c)) && r.attrs.iter().all(|(n, v)| node.is_some_and(|x| x.attr(*n) == Some(v)))
        })
    }
    fn find(&self, who: Who, props: &[&str]) -> Option<(&str, &str)> {
        self.of(who)
            .filter_map(|i| {
                let r = &self.all[i];
                let v = r.decls.iter().rev().find(|d| props.contains(&d.0.as_str()))?;
                Some(((r.classes.len() + r.attrs.len(), !r.tag.is_empty() && r.tag != "*", i), (v.0.as_str(), v.1.as_str())))
            })
            .max_by_key(|f| f.0)
            .map(|f| f.1)
    }
}

/// `button.big[data-size="s"]`: its tag, its classes and its attributes. Nothing for a selector that says more, as `a:hover`.
fn compound(s: &str) -> Option<(String, Vec<String>, Vec<(Name, String)>)> {
    if s == ":root" {
        return Some(("html".into(), vec![], vec![]));
    }
    let (mut parts, mut now, mut attrs) = (vec![], String::new(), vec![]);
    let mut letters = s.chars();
    while let Some(c) = letters.next() {
        match c {
            '\\' => now.push(letters.next()?),
            '[' => {
                let (inner, rest) = letters.as_str().split_once(']')?;
                let (name, value) = inner.split_once('=')?;
                let value = value.trim();
                let quoted = ['"', '\''].iter().find_map(|q| value.strip_prefix(*q)?.strip_suffix(*q))?;
                let plain = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'));
                attrs.push((Name::of(Some(name.trim()).filter(|n| plain(n))?), quoted.to_string()));
                letters = rest.chars()
            }
            '.' => parts.push(std::mem::take(&mut now)),
            c if c.is_alphanumeric() || matches!(c, '-' | '_' | '*') || !c.is_ascii() => now.push(c),
            _ => return None,
        }
    }
    parts.push(now);
    let tag = parts.remove(0).to_ascii_lowercase();
    (!s.is_empty() && parts.iter().all(|p| !p.is_empty())).then_some((tag, parts, attrs))
}

fn without_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(i) = rest.find("/*") {
        out.push_str(&rest[..i]);
        rest = rest[i + 2..].find("*/").map_or("", |e| &rest[i + 2 + e + 2..])
    }
    out.push_str(rest);
    out
}
/// The `}` that ends a block, those of what it holds passed over.
fn closing(s: &str) -> usize {
    let (mut depth, mut quote) = (0, 0u8);
    for (i, c) in s.bytes().enumerate() {
        match c {
            _ if quote != 0 => {
                if c == quote {
                    quote = 0
                }
            }
            b'"' | b'\'' => quote = c,
            b'{' => depth += 1,
            b'}' if depth == 0 => return i,
            b'}' => depth -= 1,
            _ => {}
        }
    }
    s.len()
}

impl Doc {
    fn who(&self, id: Id) -> Who<'_> {
        let n = self.node(id);
        Who { tag: n.tag(), class: self.attr(id, name::CLASS), node: Some(n) }
    }
    fn rules(&self) -> &Rules {
        self.rules.get_or_init(|| Rules::read(self.shown_sheets().iter().map(|s| s.css.clone())))
    }
    /// What a layer says of a property, by its own style, else by its classes; `""` when neither does.
    /// Variables are followed.
    pub fn look(&self, id: Id, prop: &str) -> Cow<'_, str> {
        self.solve(id, self.raw_look(id, prop))
    }
    /// All that a layer says, by its own style and by its classes, variables followed.
    pub fn looks(&self, id: Id) -> Vec<(String, String)> {
        let mut names: Vec<&str> = decls(self.attr(id, name::STYLE)).map(|d| d.0).chain(self.rules().names(self.who(id))).filter(|n| !n.starts_with("--")).collect();
        // In the order they are said: what covers others stays before them.
        let mut met = std::collections::HashSet::new();
        names.retain(|n| met.insert(*n));
        names.into_iter().map(|n| (n.to_string(), self.look(id, n).into_owned())).collect()
    }
    /// What a tag with these classes is given by the sheets, as written, with nothing of its own.
    pub fn given(&self, tag: &str, class: &str) -> Vec<(&str, &str)> {
        let who = Who { tag, class, node: None };
        let mut met = std::collections::HashSet::new();
        self.rules().of(who).flat_map(|i| &self.rules().all[i].decls).filter(|d| met.insert(d.0.as_str())).filter_map(|d| self.rules().find(who, &[&d.0])).collect()
    }
    fn raw_look(&self, id: Id, prop: &str) -> &str {
        self.last_look(id, &[prop]).map_or("", |l| l.1)
    }
    /// The last of some properties that a layer says, or else its classes, with its value as written: a
    /// shorthand and what it covers are asked together.
    pub fn last_look(&self, id: Id, props: &[&str]) -> Option<(&str, &str)> {
        // What `font` says of the letters, all in one, is what each of them is.
        if let [one] = *props
            && let Some(i) = FONT.iter().position(|f| *f == one)
        {
            let (n, v) = self.last_look(id, &["font", one])?;
            return if n == "font" { Some((FONT[i], font(v)?[i])) } else { Some((n, v)) };
        }
        let own = decls(self.attr(id, name::STYLE)).filter(|d| props.contains(&d.0)).last();
        let own = own.map(|(n, v)| (n, v.strip_suffix("!important").map_or(v, str::trim_end)));
        let drawn = || self.drawn.get(&id).map(|all| all.iter().rev().find(|d| props.contains(&d.0)).map(|d| (d.0, &*d.1)));
        if own.is_none()
            && props.iter().any(|p| self.drawn_first.contains(p))
            && let Some(said) = drawn()
        {
            return said;
        }
        own.or_else(|| self.rules().find(self.who(id), props)).or_else(|| drawn()?)
    }
    /// The value of a variable where a layer is.
    pub fn variable(&self, id: Id, name: &str) -> String {
        self.solve(id, &format!("var({name})")).into_owned()
    }
    /// What a variable is said to be the nearest above a layer, and who says it: nobody for the page.
    fn said_above(&self, id: Option<Id>, name: &str) -> (Option<Id>, &str) {
        let above = id.and_then(|id| self.up(id).map(|i| (Some(i), self.raw_look(i, name))).find(|v| !v.1.is_empty()));
        above.unwrap_or_else(|| (None, self.rules().find(PAGE, &[name]).map_or("", |f| f.1)))
    }
    /// A value with its variables replaced by what they are where a layer is.
    pub fn solve<'v>(&self, id: Id, v: &'v str) -> Cow<'v, str> {
        if v.contains("var(") { Cow::Owned(self.follow_vars(Some(id), v, 0, &mut 500)) } else { Cow::Borrowed(v) }
    }
    /// Variables can name one another in a circle, or double at each step: `left` is how many more are
    /// replaced.
    fn follow_vars(&self, id: Option<Id>, v: &str, depth: u8, left: &mut u32) -> String {
        let (mut out, mut rest) = (String::new(), v);
        while let Some(at) = rest.find("var(").filter(|_| depth < 16 && *left > 0 && out.len() < 100_000) {
            let inner = &rest[at + 4..];
            let mut open = 0;
            let end = inner.bytes().position(|c| {
                open += i32::from(c == b'(') - i32::from(c == b')');
                open < 0
            });
            let Some(end) = end else { break };
            *left -= 1;
            let (name, or) = inner[..end].split_once(',').map_or((&inner[..end], ""), |(n, o)| (n, o.trim()));
            // A variable made of others takes theirs from where it is said.
            let (who, is) = self.said_above(id, name.trim());
            let is = if is.is_empty() { self.follow_vars(id, or, depth + 1, left) } else { self.follow_vars(who, is, depth + 1, left) };
            out.push_str(&rest[..at]);
            out.push_str(&is);
            rest = &inner[end + 1..]
        }
        out + rest
    }
}

#[cfg(test)]
mod tests {
    use crate::Doc;

    #[test]
    fn a_font_said_in_one_is_read_as_each_of_its_parts() {
        use super::font;
        assert_eq!(font("600 28px/34px Geist, sans-serif"), Some(["normal", "600", "28px", "34px", "Geist, sans-serif"]));
        assert_eq!(font("italic bold 1.5em / 1.2 \"Open Sans\""), Some(["italic", "bold", "1.5em", "1.2", "\"Open Sans\""]));
        assert_eq!(font("oblique 10deg small-caps calc(1rem + 2px) var(--sans)"), Some(["oblique", "normal", "calc(1rem + 2px)", "normal", "var(--sans)"]));
        assert_eq!(font("var(--weight) 12px X"), None);
        assert_eq!((font("caption"), font("12px"), font("inherit")), (None, None, Some(["inherit"; 5])));
        let mut d = Doc::new();
        d.read_sheet("styles.css", ".t { font: 600 28px/34px Geist } .u { font: 12px Inter; font-size: 14px }");
        d.add_page("Page 1");
        let body = d.pages()[0].body;
        d.read_nodes("<p class=\"t\"></p><p class=\"u\"></p><p class=\"t\" style=\"font-size: 3px\"></p><p style=\"font-size: 3px; font: 9px X\"></p>", body);
        let v: Vec<_> = d.children(body).map(|p| (d.look(p, "font-size").into_owned(), d.look(p, "font-weight").into_owned(), d.look(p, "font-family").into_owned())).collect();
        let is = |a: &str, b: &str, c: &str| (a.to_string(), b.to_string(), c.to_string());
        assert_eq!(v, [is("28px", "600", "Geist"), is("14px", "normal", "Inter"), is("3px", "600", "Geist"), is("9px", "normal", "X")]);
    }

    #[test]
    fn classes_and_variables_count() {
        let mut d = Doc::new();
        d.read_sheet("tokens.css", ":root { --gap: 8px; --big: calc(var(--gap) * 2) }");
        d.read_sheet("styles.css", "/* .row { gap: 1px } */ @import url(x); .row { display: flex; gap: var(--gap) } .row.wide { gap: var(--big) } p { color: red } .row:hover { gap: 0 } @media print { .row { display: none } } @layer a { .in { left: var(--no, 3px) } } .w\\.5 { width: 2px }");
        d.add_page("Page 1");
        let body = d.pages()[0].body;
        d.read_nodes("<div class=\"row\"><p class=\"wide row w.5\" style=\"--gap: 5px\">x</p></div><i class=\"in\" style=\"top: 1px !important\"></i>", body);
        let [a, i] = d.children(body).collect::<Vec<_>>()[..] else { panic!() };
        let p = d.children(a).next().unwrap();
        assert_eq!((&*d.look(a, "display"), &*d.look(a, "gap")), ("flex", "8px"));
        assert_eq!((&*d.look(p, "gap"), &*d.look(p, "color"), &*d.look(p, "width")), ("calc(8px * 2)", "red", "2px"));
        assert_eq!((&*d.look(i, "left"), &*d.look(i, "top"), &*d.look(i, "right")), ("3px", "1px", ""));
        d.set_sheet("styles.css", ".row { gap: 2px }");
        assert_eq!((&*d.look(a, "display"), &*d.look(a, "gap")), ("", "2px"));
        d.undo();
        assert_eq!(d.look(a, "display"), "flex");
    }

    #[test]
    fn a_layer_can_ask_for_a_mode_of_the_variables() {
        let mut d = Doc::new();
        d.read_sheet("tokens.css", ":root { --ink: #111; --link: var(--ink) } [data-theme=\"dark\"] { --ink: #eee; --link: var(--ink) } .x[data-size='s'] { left: 1px } [open] { left: 2px }");
        d.add_page("Page 1");
        let body = d.pages()[0].body;
        d.read_nodes("<div data-theme=\"dark\"><p class=\"x\" data-size=\"s\" style=\"color: var(--link)\">x</p></div><p open=\"\" style=\"color: var(--link)\">x</p>", body);
        let [a, b] = d.children(body).collect::<Vec<_>>()[..] else { panic!() };
        let p = d.children(a).next().unwrap();
        assert_eq!((&*d.look(p, "color"), &*d.look(p, "left")), ("#eee", "1px"));
        assert_eq!((&*d.look(b, "color"), &*d.look(b, "left")), ("#111", ""));
    }

    #[test]
    fn variables_that_go_round_end() {
        let mut d = Doc::new();
        d.read_sheet("a.css", ":root { --a: var(--b); --b: var(--a) } .x { left: var(--a); top: var(");
        d.add_page("Page 1");
        let body = d.pages()[0].body;
        d.read_nodes("<div class=\"x\"></div>", body);
        let x = d.children(body).next().unwrap();
        d.look(x, "left");
        d.look(x, "top");
        // More than a few in a value, and one that would double sixty times.
        let many = "var(--n, 1px) ".repeat(30);
        assert_eq!(d.solve(x, &many), "1px ".repeat(30));
        let twice: String = (0..60).map(|i| format!("--v{i}: var(--v{0}) var(--v{0});", i + 1)).collect();
        d.set_sheet("a.css", &format!(":root {{ {twice} }}"));
        assert!(d.solve(x, "var(--v0)").len() < 200_000);
    }
}
