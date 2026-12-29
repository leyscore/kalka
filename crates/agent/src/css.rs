// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an agent writes in `<style>`, sorted by where it belongs.
//!
//! A rule for one class is a class of the document, and `:root` holds its variables: people change them
//! in the panels. The rest (`:hover`, `@media`, `.card p`) stays as written, in a `<style>` inside the
//! layer it came with, and only sees that layer.
use kalka_doc::decls;

#[derive(Default, Debug, PartialEq)]
pub struct Sorted {
    /// `--name` and its value.
    pub vars: Vec<(String, String)>,
    /// A class and its declarations, each class once.
    pub classes: Vec<(String, String)>,
    /// Rules that only see the layer they came with.
    pub inside: String,
    /// `@keyframes`, `@font-face`: they have no place in a layer.
    pub around: String,
    /// `@import`s, which nothing loads.
    pub imports: Vec<String>,
}

impl Sorted {
    pub fn read(&mut self, css: &str) {
        let css = without_comments(css);
        for (head, body) in Rules(&css) {
            let Some(body) = body else {
                if head.starts_with("@import") {
                    self.imports.push(head.into())
                }
                continue;
            };
            let plain = !body.contains('{');
            if head.starts_with('@') {
                match head[1..].split(|c: char| !c.is_ascii_alphanumeric() && c != '-').next().unwrap_or("") {
                    "media" | "supports" | "container" | "layer" => self.inside.push_str(&format!("{head} {{\n{}}}\n", rooted(body))),
                    _ => self.around.push_str(&format!("{head} {{{body}}}\n")),
                }
            } else if plain && matches!(head, ":root" | "html" | ":root, html" | "html, :root") {
                let mut rest = String::new();
                for (n, v) in decls(body) {
                    if n.starts_with("--") {
                        self.vars.retain(|o| o.0 != n);
                        self.vars.push((n.into(), v.into()))
                    } else {
                        rest.push_str(&format!("{n}: {v}; "))
                    }
                }
                if !rest.is_empty() {
                    self.inside.push_str(&format!(":scope {{ {rest}}}\n"))
                }
            } else if let Some(class) = head.strip_prefix('.').filter(|c| plain && is_word(c)) {
                let body = tidy(body);
                match self.classes.iter_mut().find(|c| c.0 == class) {
                    Some(c) => {
                        c.1.push_str("; ");
                        c.1.push_str(&body)
                    }
                    None => self.classes.push((class.into(), body)),
                }
            } else {
                self.inside.push_str(&format!("{} {{{body}}}\n", root_of(head)))
            }
        }
    }
    /// The `<style>` that goes in a layer, `""` when there is nothing to say. `id` is its `data-kalka-id`.
    pub fn style_for(&self, id: &str) -> String {
        let mut out = self.around.clone();
        if !self.inside.is_empty() {
            out.push_str(&format!("@scope ([data-kalka-id=\"{id}\"]) {{\n{}}}\n", self.inside))
        }
        if out.is_empty() { out } else { format!("<style>\n{}</style>", out.replace("</", "<\\/")) }
    }
    /// Gives a class another name everywhere here.
    pub fn rename(&mut self, from: &str, to: &str) {
        for c in &mut self.classes {
            if c.0 == from {
                c.0 = to.into()
            }
        }
        self.inside = with_class(&self.inside, from, to)
    }
}

pub fn is_word(s: &str) -> bool {
    !s.is_empty() && !s.starts_with(|c: char| c.is_ascii_digit()) && s.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_')
}

/// Declarations as the document writes them: `a: b; c: d`.
pub fn tidy(body: &str) -> String {
    decls(body).map(|(n, v)| format!("{n}: {v}")).collect::<Vec<_>>().join("; ")
}

/// The variables and the classes of one of the document's sheets, each with its declarations.
pub fn rules(css: &str) -> Vec<(String, String)> {
    let css = without_comments(css);
    Rules(&css).filter_map(|(h, b)| Some((h.to_string(), tidy(b.filter(|b| !b.contains('{'))?)))).collect()
}

/// A sheet with the rule of this selector set: in its place when it is there, else at the end. With no
/// declaration the rule goes.
pub fn with_rule(css: &str, selector: &str, body: &str) -> String {
    let text = if body.is_empty() { String::new() } else { format!("{selector} {{\n{}}}", decls(body).map(|(n, v)| format!("  {n}: {v};\n")).collect::<String>()) };
    let mut last = None;
    let mut at = Rules(css);
    loop {
        let start = css.len() - at.0.len();
        let Some((head, body)) = at.next() else { break };
        if body.is_some() && strip(head) == selector {
            let end = css.len() - at.0.len();
            let head_at = start + css[start..end].find(strip(head)).unwrap_or(0);
            last = Some((head_at, end))
        }
    }
    match last {
        Some((a, b)) => format!("{}{text}{}", &css[..a], if text.is_empty() { css[b..].trim_start() } else { &css[b..] }),
        None if text.is_empty() => css.into(),
        None => format!("{css}{}{text}\n", if css.is_empty() || css.ends_with('\n') { "" } else { "\n" }),
    }
}
/// A selector without the comments before it.
fn strip(head: &str) -> &str {
    head.rsplit("*/").next().unwrap_or(head).trim()
}

/// `body` and `html` are the layer itself.
fn root_of(selectors: &str) -> String {
    let one = |s: &str| {
        let s = s.trim();
        let name = s.find(|c: char| !c.is_alphanumeric() && c != ':' && c != '-').unwrap_or(s.len());
        let (first, rest) = s.split_at(name);
        match first {
            "html" | ":root" if rest.trim_start().starts_with("body") => format!(":scope{}", &rest.trim_start()[4..]),
            "html" | ":root" | "body" => format!(":scope{rest}"),
            _ => s.into(),
        }
    };
    split_list(selectors).into_iter().map(one).collect::<Vec<_>>().join(", ")
}
fn rooted(css: &str) -> String {
    let mut out = String::new();
    for (head, body) in Rules(css) {
        let Some(body) = body else { continue };
        if head.starts_with('@') { out.push_str(&format!("{head} {{\n{}}}\n", rooted(body))) } else { out.push_str(&format!("{} {{{body}}}\n", root_of(head))) }
    }
    out
}
/// Selectors separated by commas, those within brackets left alone.
fn split_list(s: &str) -> Vec<&str> {
    let (mut out, mut depth, mut from) = (vec![], 0, 0);
    for (i, c) in s.char_indices() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            ',' if depth == 0 => {
                out.push(&s[from..i]);
                from = i + 1
            }
            _ => {}
        }
    }
    out.push(&s[from..]);
    out
}
fn with_class(css: &str, from: &str, to: &str) -> String {
    let what = format!(".{from}");
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(i) = rest.find(&what) {
        let end = i + what.len();
        let whole = !rest[end..].starts_with(|c: char| c.is_alphanumeric() || c == '-' || c == '_');
        out.push_str(&rest[..i]);
        out.push('.');
        out.push_str(if whole { to } else { from });
        rest = &rest[end..]
    }
    out.push_str(rest);
    out
}

/// Comments out, those that look like one within quotes left.
fn without_comments(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut quote = None;
    let mut it = css.char_indices().peekable();
    while let Some((i, c)) = it.next() {
        match quote {
            Some(q) => {
                if c == '\\' {
                    out.push(c);
                    out.extend(it.next().map(|n| n.1));
                    continue;
                }
                if c == q {
                    quote = None
                }
            }
            None if c == '"' || c == '\'' => quote = Some(c),
            None if css[i..].starts_with("/*") => {
                let end = css[i + 2..].find("*/").map_or(css.len(), |e| i + 2 + e + 2);
                while it.peek().is_some_and(|n| n.0 < end) {
                    it.next();
                }
                continue;
            }
            None => {}
        }
        out.push(c)
    }
    out
}

/// The rules at the top of a sheet: what is before the brace, and what is in it. A statement has no body.
struct Rules<'a>(&'a str);
impl<'a> Iterator for Rules<'a> {
    type Item = (&'a str, Option<&'a str>);
    fn next(&mut self) -> Option<Self::Item> {
        let (mut quote, mut depth, mut open) = (None, 0, None);
        let s = self.0;
        let mut skip = false;
        for (i, c) in s.char_indices() {
            if skip {
                skip = false;
                continue;
            }
            match (c, quote) {
                ('\\', _) => skip = true,
                (c, Some(q)) if c == q => quote = None,
                (_, Some(_)) => {}
                ('"' | '\'', _) => quote = Some(c),
                (';', _) if depth == 0 => {
                    self.0 = &s[i + 1..];
                    return Some((s[..i].trim(), None));
                }
                ('(', _) if open.is_none() => depth += 1,
                (')', _) if open.is_none() => depth -= 1,
                ('{', _) => {
                    if open.is_none() {
                        open = Some(i);
                        depth = 0
                    }
                    depth += 1
                }
                ('}', _) => {
                    let Some(o) = open else { continue };
                    depth -= 1;
                    if depth == 0 {
                        self.0 = &s[i + 1..];
                        return Some((s[..o].trim_start_matches('}').trim(), Some(&s[o + 1..i])));
                    }
                }
                _ => {}
            }
        }
        // The last brace is missing: what is there still counts, as in a browser.
        self.0 = "";
        open.map(|o| (s[..o].trim(), Some(&s[o + 1..])))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_rule_goes_where_it_belongs() {
        let mut s = Sorted::default();
        s.read(
            "@import url('a;b.css'); /* { */ :root { --ink: #111; --a: 1px; --ink: #222; font-size: 10px }
            body { margin: 0 } .card { padding: 4px; color: var(--ink) } .card { color: red }
            .card:hover, body > p { color: blue } @media (max-width: 600px) { body { width: 1px } .card { padding: 0 } }
            @keyframes in { from { opacity: 0 } to { opacity: 1 } } .last { content: '}'",
        );
        assert_eq!(s.vars, [("--a".into(), "1px".into()), ("--ink".into(), "#222".into())]);
        assert_eq!(s.classes, [("card".into(), "padding: 4px; color: var(--ink); color: red".into()), ("last".into(), "content: '}'".into())]);
        assert_eq!(s.imports.len(), 1);
        assert!(s.around.starts_with("@keyframes in {"));
        assert!(s.inside.contains(":scope { margin: 0 }") && s.inside.contains(".card:hover, :scope > p {") && s.inside.contains(":scope { width: 1px }"), "{}", s.inside);
        s.rename("card", "card-2");
        assert!(s.inside.contains(".card-2:hover") && s.inside.contains(".card-2 { padding: 0 }"));
        assert!(s.style_for("k:1").contains("@scope ([data-kalka-id=\"k:1\"]) {"));
    }

    #[test]
    fn a_rule_of_a_sheet_is_changed_in_its_place() {
        let css = "/* one */\n.a {\n  color: red;\n}\n.b { color: blue }\n";
        assert_eq!(with_rule(css, ".a", "color: green"), "/* one */\n.a {\n  color: green;\n}\n.b { color: blue }\n");
        assert_eq!(with_rule(css, ".c", "top: 0"), format!("{css}.c {{\n  top: 0;\n}}\n"));
        assert_eq!(with_rule(css, ".a", ""), "/* one */\n.b { color: blue }\n");
        assert_eq!(rules(css), [(".a".into(), "color: red".into()), (".b".into(), "color: blue".into())]);
        for s in ["{", "}", "a{b", "@media{", "'", "\\", "}}}.a{}", "/*", "a;"] {
            with_rule(s, ".a", "b: c");
            Sorted::default().read(s);
        }
    }
}
