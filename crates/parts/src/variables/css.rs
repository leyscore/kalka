// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! `var()` in CSS, and the sheet the variables make.
use super::{Collection, Variable, VariableKind, Variables, names};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

/// A `var()` in a text: where it starts and ends, the property it names, what it falls back to.
struct Use<'a> {
    start: usize,
    end: usize,
    prop: &'a str,
    other: Option<&'a str>,
}

/// The `var()` that starts at or after `from`. One in another's fallback is part of that one.
fn next_use(css: &str, from: usize) -> Option<Use<'_>> {
    let mut start = from + css[from..].find("var(")?;
    // `myvar(` is something else.
    while css[..start].ends_with(|c: char| c.is_alphanumeric() || c == '-' || c == '_') {
        start += 4 + css[start + 4..].find("var(")?
    }
    let inside = start + 4;
    let (mut depth, mut comma) = (0, None);
    for (i, c) in css[inside..].char_indices() {
        match c {
            '(' => depth += 1,
            ',' if depth == 0 && comma.is_none() => comma = Some(inside + i),
            ')' if depth > 0 => depth -= 1,
            ')' => {
                let end = inside + i;
                return Some(Use { start, end: end + 1, prop: css[inside..comma.unwrap_or(end)].trim(), other: comma.map(|c| css[c + 1..end].trim()) });
            }
            _ => {}
        }
    }
    None
}

/// The custom properties a value uses, those of its fallbacks too.
pub fn uses(css: &str) -> impl Iterator<Item = &str> {
    let mut at = 0;
    std::iter::from_fn(move || {
        let u = next_use(css, at)?;
        // Then what is inside.
        at = u.start + 4;
        Some(u.prop)
    })
}

/// Puts other texts in the place of some `var()`, whole.
pub fn replace<'a>(css: &'a str, by: &HashMap<&str, String>) -> Cow<'a, str> {
    let (mut out, mut done, mut at) = (String::new(), 0, 0);
    while let Some(u) = next_use(css, at) {
        match by.get(u.prop) {
            Some(to) => {
                out.push_str(&css[done..u.start]);
                out.push_str(to);
                (done, at) = (u.end, u.end)
            }
            None => at = u.start + 4,
        }
    }
    if done == 0 {
        return css.into();
    }
    out.push_str(&css[done..]);
    out.into()
}

/// A value with its variables replaced by what they are worth.
pub fn resolve(css: &str, worth: &HashMap<&str, &str>) -> String {
    let mut s = css.to_string();
    // They can name one another in a circle, or double at each step.
    for _ in 0..64 {
        let Some(u) = next_use(&s, 0) else { break };
        let to = worth.get(u.prop).copied().filter(|v| !v.is_empty()).or(u.other).unwrap_or("");
        if s.len() + to.len() > 100_000 {
            break;
        }
        s = format!("{}{to}{}", &s[..u.start], &s[u.end..])
    }
    s
}

impl Variables {
    /// The variables as custom properties: `:root` in the default modes, then a rule per mode with what
    /// it changes. The default one has a rule too: a frame may ask for it inside one in another mode. As `shown`, `:root` has what the canvas shows instead: a page is drawn with that.
    pub fn sheet(&self, shown: bool) -> String {
        let rest = |c: &Collection| if shown { c.shown } else { c.default_mode };
        // A page may hold the sheet in a `<style>`: a text cannot end it.
        let line = |v: &Variable, value: &str| {
            let says = v.kind != VariableKind::Flag && !value.is_empty() && !value.contains(['{', '}', ';']);
            if says { format!("  {}: {};\n", v.prop, value.replace("</", "<\\/")) } else { String::new() }
        };
        let mut out = String::new();
        let root: String = self.all().map(|(c, v)| line(v, c.value(v, rest(c)))).collect();
        if !root.is_empty() {
            out = format!(":root {{\n{root}}}\n")
        }
        for (i, c) in self.collections.iter().enumerate() {
            for (m, mode) in c.modes.iter().enumerate().filter(|(m, x)| shown || *m != c.default_mode || x.condition.is_empty()) {
                let of = |k: usize| if k == i { m } else { rest(&self.collections[k]) };
                let lines: String = self.changed(i, m, rest(c), &of).into_iter().map(|(k, v)| line(v, self.collections[k].value(v, of(k)))).collect();
                if lines.is_empty() {
                    continue;
                }
                let title = format!("{}/* {}: {} */\n", if out.is_empty() { "" } else { "\n" }, c.name, mode.name).replace("*/ */", "* */");
                out.push_str(&title);
                let at_rule = mode.condition.starts_with('@');
                // The canvas chooses: there is no screen to ask.
                let head = if at_rule && shown { format!("[{}=\"{}\"]", c.switch(), c.words()[m]) } else { c.selector(m) };
                out.push_str(&if at_rule && !shown { format!("{head} {{\n:root {{\n{lines}}}\n}}\n") } else { format!("{head} {{\n{lines}}}\n") })
            }
        }
        out
    }

    /// The variables a mode gives another value than the page's mode, `rest`, or for that mode those another one changes; then those of any collection that refer to one: a
    /// custom property is inherited already worked out, so they have to be said again.
    fn changed(&self, at: usize, mode: usize, rest: usize, of: &dyn Fn(usize) -> usize) -> Vec<(usize, &Variable)> {
        let c = &self.collections[at];
        let differs = |v: &Variable| if mode == rest { (0..c.modes.len()).any(|m| c.value(v, m) != c.value(v, rest)) } else { c.value(v, mode) != c.value(v, rest) };
        let mut props: HashSet<&str> = c.variables.iter().filter(|v| differs(v)).map(|v| v.prop.as_str()).collect();
        if props.is_empty() {
            return vec![];
        }
        let all: Vec<(usize, &Variable)> = self.collections.iter().enumerate().flat_map(|(k, c)| c.variables.iter().map(move |v| (k, v))).collect();
        loop {
            let n = props.len();
            for (k, v) in &all {
                if !props.contains(v.prop.as_str()) && uses(self.collections[*k].value(v, of(*k))).any(|p| props.contains(p)) {
                    props.insert(&v.prop);
                }
            }
            if props.len() == n {
                return all.into_iter().filter(|v| props.contains(v.1.prop.as_str())).collect();
            }
        }
    }

    /// The same for Tailwind: those of its spaces in `@theme`, where they make utilities, the others in
    /// `:root`, and a variant per mode so that markup can say `dark:`.
    pub fn theme(&self) -> String {
        let css = self.sheet(false);
        let Some((root, rest)) = css.strip_prefix(":root {\n").and_then(|s| s.split_once("}\n")) else { return css };
        let (theme, other): (Vec<&str>, Vec<&str>) = root.lines().partition(|l| names::is_theme(l.trim().split(':').next().unwrap_or("")));
        let block = |head: &str, lines: Vec<&str>| if lines.is_empty() { String::new() } else { format!("{head} {{\n{}\n}}\n", lines.join("\n")) };
        let blocks = [block("@theme", theme), block(":root", other)];
        let mut out = blocks.into_iter().filter(|b| !b.is_empty()).collect::<Vec<_>>().join("\n") + rest;
        let mut variants = String::new();
        for (i, c) in self.collections.iter().enumerate() {
            let words = c.words();
            for m in (0..c.modes.len()).filter(|m| *m != c.default_mode) {
                let of = |k: usize| if k == i { m } else { self.collections[k].default_mode };
                if self.changed(i, m, c.default_mode, &of).is_empty() {
                    continue;
                }
                let twice = self.collections.iter().enumerate().any(|(k, o)| k != i && o.words().iter().enumerate().any(|(j, w)| j != o.default_mode && *w == words[m]));
                let word = if twice { format!("{}-{}", names::slug(&c.name), words[m]) } else { words[m].clone() };
                let when = c.selector(m);
                variants.push_str(&if when.starts_with('@') { format!("@custom-variant {word} ({when});\n") } else { format!("@custom-variant {word} (&:where({when}, {when} *));\n") })
            }
        }
        if !variants.is_empty() {
            out.push('\n');
            out.push_str(&variants)
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_are_found_and_replaced_whole() {
        let css = "calc(var(--a) * 2) myvar(--a) var( --b , var(--c, 1px))";
        assert_eq!(uses(css).collect::<Vec<_>>(), ["--a", "--b", "--c"]);
        let by = HashMap::from([("--a", "var(--z)".to_string()), ("--c", "3px".into())]);
        assert_eq!(replace(css, &by), "calc(var(--z) * 2) myvar(--a) var( --b , 3px)");
        assert_eq!(resolve(css, &HashMap::from([("--a", "4px")])), "calc(4px * 2) myvar(--a) 1px");
        let round = HashMap::from([("--a", "var(--b)"), ("--b", "var(--a)")]);
        assert!(resolve("var(--a)", &round).contains("var("));
        assert_eq!(uses("var(--a").count(), 0)
    }
}
