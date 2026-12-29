// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The parts of a text two people may change at once: the declarations of a style, the keys of a JSON
//! text, the rules of a stylesheet. A part has a path; what the text looks like between them is kept.
use kalka_doc::{Said, name};
use serde_json::Value;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Cut {
    /// It has none: the last one who writes it is right.
    Whole,
    Style,
    Json,
    Css,
}

pub fn cut_of(what: Said) -> Cut {
    match what {
        Said::Attr(name::STYLE) => Cut::Style,
        Said::Attr(name::KALKA_PROPS) | Said::Text(_) => Cut::Json,
        Said::Attr(_) => Cut::Whole,
        Said::Sheet => Cut::Css,
    }
}

/// Between two steps of a path. No text a person writes has it.
const STEP: char = '\u{1f}';

pub type Part = (String, Option<String>);

/// Whether `path` is of something inside the part at `above`.
pub fn is_in(path: &str, above: &str) -> bool {
    path.strip_prefix(above).is_some_and(|r| r.starts_with(STEP))
}

/// What to set, in order, to make `old` into `new`, to the letter; `None` when only the whole will do.
pub fn diff(cut: Cut, old: &str, new: &str) -> Option<Vec<Part>> {
    let mut out = vec![];
    match cut {
        Cut::Whole => return None,
        Cut::Style => diff_style(old, new, "", &mut out)?,
        Cut::Json => diff_json(&serde_json::from_str(old).ok()?, &serde_json::from_str(new).ok()?, "", &mut out)?,
        Cut::Css => {
            let (a, b) = (blocks(old).0, blocks(new).0);
            let (ka, kb) = (keys(&a), keys(&b));
            for k in ka.iter().filter(|k| !kb.contains(k)) {
                out.push((k.clone(), None))
            }
            for (k, now) in kb.iter().zip(&b) {
                match ka.iter().position(|x| x == k).map(|i| &a[i]) {
                    Some(was) if was.raw == now.raw => {}
                    Some(was) if was.is_flat() && now.is_flat() && was.head == now.head => {
                        let at = out.len();
                        if diff_style(was.body, now.body, &format!("{k}{STEP}"), &mut out).is_none() {
                            out.truncate(at);
                            out.push((k.clone(), Some(now.raw.into())))
                        }
                    }
                    _ => out.push((k.clone(), Some(now.raw.into()))),
                }
            }
        }
    }
    // Something moved, or is written otherwise.
    (patch(cut, old, &out) == new).then_some(out)
}

pub fn patch(cut: Cut, text: &str, parts: &[Part]) -> String {
    if parts.is_empty() {
        return text.into();
    }
    match cut {
        Cut::Whole => text.into(),
        Cut::Style => parts.iter().fold(text.into(), |t: String, (p, v)| set_style(&t, p, v.as_deref())),
        Cut::Json => {
            let Ok(mut json) = serde_json::from_str::<Value>(text) else { return text.into() };
            for (p, v) in parts {
                let v = match v.as_deref().map(serde_json::from_str) {
                    Some(Ok(v)) => Some(v),
                    Some(Err(_)) => continue,
                    None => None,
                };
                set_json(&mut json, &p.split(STEP).collect::<Vec<_>>(), v)
            }
            let end = if text.ends_with('\n') { "\n" } else { "" };
            (if text.trim_end().contains('\n') { serde_json::to_string_pretty(&json).unwrap_or_default() } else { json.to_string() }) + end
        }
        Cut::Css => parts.iter().fold(text.into(), |t: String, (p, v)| set_css(&t, p, v.as_deref())),
    }
}

/// A part as the text has it.
pub fn get(cut: Cut, text: &str, path: &str) -> Option<String> {
    match cut {
        Cut::Whole => None,
        Cut::Style => pieces(text).iter().rfind(|p| p.name == path).map(|p| p.value.into()),
        Cut::Json => {
            let json: Value = serde_json::from_str(text).ok()?;
            path.split(STEP).try_fold(&json, step).map(Value::to_string)
        }
        Cut::Css => {
            let (key, name) = path.split_once(STEP).map_or((path, None), |(k, n)| (k, Some(n)));
            let all = blocks(text).0;
            let b = &all[keys(&all).iter().position(|k| k == key)?];
            match name {
                Some(n) => get(Cut::Style, b.body, n),
                None => Some(b.raw.into()),
            }
        }
    }
}

/// How a step of undo follows what others did: see [`kalka_doc::Carry`].
pub fn carry(what: Said, was: &str, now: &str, old: &str, new: &str) -> Option<(String, String)> {
    let cut = cut_of(what);
    let mut parts = diff(cut, was, now)?;
    parts.retain(|(p, _)| get(cut, old, p) == get(cut, new, p));
    Some((patch(cut, old, &parts), patch(cut, new, &parts)))
}

// ---- declarations

struct Piece<'a> {
    /// All there is up to the `;`.
    raw: &'a str,
    name: &'a str,
    value: &'a str,
}

/// Where one of `stops` is first, out of quotes, parentheses and comments.
fn find(s: &str, stops: &[u8]) -> Option<usize> {
    let b = s.as_bytes();
    let (mut quote, mut depth, mut i) = (0u8, 0i32, 0);
    while i < b.len() {
        match b[i] {
            b'\\' => i += 1,
            c if quote != 0 => {
                if c == quote {
                    quote = 0
                }
            }
            b'/' if b.get(i + 1) == Some(&b'*') => i = s[i + 2..].find("*/").map_or(b.len(), |e| i + 2 + e + 1),
            c if depth <= 0 && stops.contains(&c) => return Some(i),
            c @ (b'"' | b'\'') => quote = c,
            b'(' => depth += 1,
            b')' => depth -= 1,
            _ => {}
        }
        i += 1
    }
    None
}

fn pieces(text: &str) -> Vec<Piece<'_>> {
    let mut out = vec![];
    let mut rest = Some(text);
    while let Some(s) = rest {
        let end = find(s, b";");
        let raw = &s[..end.unwrap_or(s.len())];
        rest = end.map(|e| &s[e + 1..]);
        let (name, value) = raw.split_once(':').unwrap_or((raw, ""));
        out.push(Piece { raw, name: name.trim(), value: value.trim() })
    }
    out
}

fn diff_style(old: &str, new: &str, above: &str, out: &mut Vec<Part>) -> Option<()> {
    let (a, b) = (pieces(old), pieces(new));
    let is_twice = |all: &[Piece]| all.iter().enumerate().any(|(i, p)| !p.name.is_empty() && all[..i].iter().any(|o| o.name == p.name));
    if is_twice(&a) || is_twice(&b) || new.contains(STEP) {
        return None;
    }
    let find = |all: &[Piece], n: &str| all.iter().position(|p| p.name == n);
    for p in a.iter().filter(|p| !p.name.is_empty() && find(&b, p.name).is_none()) {
        out.push((format!("{above}{}", p.name), None))
    }
    for p in b.iter().filter(|p| !p.name.is_empty()) {
        if find(&a, p.name).is_none_or(|i| a[i].value != p.value) {
            out.push((format!("{above}{}", p.name), Some(p.value.into())))
        }
    }
    Some(())
}

fn set_style(text: &str, name: &str, value: Option<&str>) -> String {
    let all = pieces(text);
    let blank = |s: &str| s[..s.len() - s.trim_start().len()].to_string();
    let mut raw: Vec<String> = all.iter().map(|p| p.raw.into()).collect();
    let at = all.iter().rposition(|p| p.name == name);
    match (at, value) {
        (Some(i), Some(v)) => {
            let p = &all[i];
            let start = p.raw.find(':').map_or(p.raw.len(), |c| c + 1);
            let after = &p.raw[start..];
            raw[i] = format!("{}{}{v}{}", &p.raw[..start], blank(after), &after[after.trim_end().len().max(blank(after).len())..])
        }
        (Some(i), None) => {
            if i == 0 && raw.len() > 1 && !raw[1].trim().is_empty() {
                raw[1] = format!("{}{}", blank(&raw[0]), raw[1].trim_start())
            }
            raw.remove(i);
        }
        (None, Some(v)) => {
            let written: Vec<&String> = raw.iter().filter(|r| !r.trim().is_empty()).collect();
            let lead = match written[..] {
                [] => String::new(),
                [one] if blank(one).is_empty() => " ".into(),
                [.., last] => blank(last),
            };
            let end = if raw.last().is_some_and(|r| r.trim().is_empty()) { raw.len() - 1 } else { raw.len() };
            // The only declaration there was may have been the last thing written.
            let is_first = written.is_empty() && raw.len() == 1 && raw[0].is_empty();
            if is_first { raw[0] = format!("{name}: {v}") } else { raw.insert(end, format!("{lead}{name}: {v}")) }
        }
        (None, None) => {}
    }
    raw.join(";")
}

// ---- stylesheets

struct Block<'a> {
    raw: &'a str,
    /// What is before the `{`.
    head: &'a str,
    /// What is between the braces, `""` for a line such as `@import`.
    body: &'a str,
}
impl Block<'_> {
    fn is_flat(&self) -> bool {
        self.raw.ends_with('}') && !self.body.contains('{')
    }
}

/// The rules of a sheet, and what is after the last.
fn blocks(css: &str) -> (Vec<Block<'_>>, &str) {
    let mut out = vec![];
    let mut rest = css;
    while let Some(at) = find(rest, b"{;") {
        if rest.as_bytes()[at] == b';' {
            out.push(Block { raw: &rest[..=at], head: &rest[..at], body: "" });
            rest = &rest[at + 1..];
            continue;
        }
        let (mut i, mut depth) = (at + 1, 1);
        while depth > 0 {
            let Some(e) = find(&rest[i..], b"{}") else { return (out, rest) };
            depth += if rest.as_bytes()[i + e] == b'{' { 1 } else { -1 };
            i += e + 1
        }
        out.push(Block { raw: &rest[..i], head: &rest[..at], body: &rest[at + 1..i - 1] });
        rest = &rest[i..]
    }
    (out, rest)
}

/// What each rule is called: its selector, with a number when it is not the first of that name.
fn keys(all: &[Block]) -> Vec<String> {
    let mut seen = std::collections::HashMap::new();
    all.iter()
        .map(|b| {
            let n = seen.entry(b.head.trim()).and_modify(|n| *n += 1).or_insert(0);
            if *n == 0 { b.head.trim().into() } else { format!("{}\u{1e}{n}", b.head.trim()) }
        })
        .collect()
}

fn set_css(css: &str, path: &str, value: Option<&str>) -> String {
    let (all, tail) = blocks(css);
    let (key, name) = path.split_once(STEP).map_or((path, None), |(k, n)| (k, Some(n)));
    let at = keys(&all).iter().position(|k| k == key);
    let mut out = String::with_capacity(css.len() + value.map_or(0, str::len));
    for (i, b) in all.iter().enumerate() {
        match (Some(i) == at, name, value) {
            (false, ..) => out.push_str(b.raw),
            (true, Some(n), v) => {
                out.push_str(b.head);
                out.push('{');
                out.push_str(&set_style(b.body, n, v));
                out.push('}')
            }
            (true, None, Some(v)) => out.push_str(v),
            (true, None, None) => {}
        }
    }
    if let (None, None, Some(v)) = (at, name, value) {
        out.push_str(v)
    }
    out + tail
}

// ---- JSON

fn id_of(v: &Value) -> Option<&str> {
    v.get("id")?.as_str()
}
/// Whether each thing in a list has an id of its own.
fn has_ids(all: &[Value]) -> bool {
    let mut seen = std::collections::HashSet::new();
    all.iter().all(|v| id_of(v).is_some_and(|i| seen.insert(i)))
}
fn step<'a>(v: &'a Value, key: &str) -> Option<&'a Value> {
    match v {
        Value::Object(o) => o.get(key),
        Value::Array(a) => a.iter().find(|v| id_of(v) == Some(key)),
        _ => None,
    }
}

/// `None` at the top when both are not of the same kind.
fn diff_json(a: &Value, b: &Value, path: &str, out: &mut Vec<Part>) -> Option<()> {
    let below = |k: &str| if path.is_empty() { k.to_string() } else { format!("{path}{STEP}{k}") };
    let (old, new): (Vec<(&str, &Value)>, Vec<(&str, &Value)>) = match (a, b) {
        (Value::Object(x), Value::Object(y)) => (x.iter().map(|(k, v)| (k.as_str(), v)).collect(), y.iter().map(|(k, v)| (k.as_str(), v)).collect()),
        (Value::Array(x), Value::Array(y)) if has_ids(x) && has_ids(y) => (x.iter().map(|v| (id_of(v).unwrap_or(""), v)).collect(), y.iter().map(|v| (id_of(v).unwrap_or(""), v)).collect()),
        _ if path.is_empty() => return None,
        _ => {
            out.push((path.into(), Some(b.to_string())));
            return Some(());
        }
    };
    if new.iter().any(|(k, _)| k.is_empty() || k.contains(STEP)) {
        return None;
    }
    let was: std::collections::HashMap<&str, &Value> = old.iter().copied().collect();
    let now: std::collections::HashSet<&str> = new.iter().map(|n| n.0).collect();
    for (k, _) in old.iter().filter(|(k, _)| !now.contains(k)) {
        out.push((below(k), None))
    }
    for (k, v) in new {
        match was.get(k) {
            None => out.push((below(k), Some(v.to_string()))),
            Some(o) if *o == v => {}
            Some(o) => diff_json(o, v, &below(k), out)?,
        }
    }
    Some(())
}

fn set_json(json: &mut Value, path: &[&str], value: Option<Value>) {
    let [key, rest @ ..] = path else { return };
    match json {
        Value::Object(o) if rest.is_empty() => match value {
            Some(v) => {
                o.insert((*key).into(), v);
            }
            None => {
                o.shift_remove(*key);
            }
        },
        Value::Object(o) => {
            if let Some(v) = o.get_mut(*key) {
                set_json(v, rest, value)
            }
        }
        Value::Array(a) => match (a.iter().position(|v| id_of(v) == Some(key)), value) {
            (Some(i), v) if !rest.is_empty() => set_json(&mut a[i], rest, v),
            (Some(i), Some(v)) => a[i] = v,
            (Some(i), None) => {
                a.remove(i);
            }
            (None, Some(v)) if rest.is_empty() && id_of(&v) == Some(key) => a.push(v),
            _ => {}
        },
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(cut: Cut, a: &str, b: &str) -> Vec<String> {
        let d = diff(cut, a, b).unwrap_or_else(|| panic!("{a} -> {b}"));
        assert_eq!(patch(cut, a, &d), b);
        d.into_iter().map(|(p, v)| format!("{}{}", p.replace(STEP, "/"), v.map_or(String::new(), |v| format!("={v}")))).collect()
    }

    #[test]
    fn a_style_is_cut_in_declarations() {
        let a = "left: 1px; background: url(data:a;b); color: red";
        assert_eq!(paths(Cut::Style, a, "left: 2px; background: url(data:a;b); color: red; top: 0"), ["left=2px", "top=0"]);
        assert_eq!(paths(Cut::Style, a, "background: url(data:a;b)"), ["left", "color"]);
        assert_eq!(paths(Cut::Style, "", "left: 1px"), ["left=1px"]);
        assert_eq!(paths(Cut::Style, "left: 1px", "left: 1px; top: 2px"), ["top=2px"]);
        assert_eq!(paths(Cut::Style, "left: 1px;", "left: 1px; top: 2px;"), ["top=2px"]);
        assert_eq!(diff(Cut::Style, "a: 1; b: 2", "b: 2; a: 1"), None);
        assert_eq!(diff(Cut::Style, "a: 1; a: 2", "a: 1; a: 3"), None);
    }

    #[test]
    fn a_sheet_is_cut_in_rules_and_declarations() {
        let a = "/* a { } */\n:root {\n  --a: 1px;\n  --b: 2px;\n}\n\n.x {\n  color: red;\n}\n@media (max-width: 9px) {\n  .x { color: blue; }\n}\n";
        assert_eq!(paths(Cut::Css, a, &a.replace("--b: 2px;", "--b: 3px;\n  --c: 4px;")), ["/* a { } */\n:root/--b=3px", "/* a { } */\n:root/--c=4px"]);
        assert_eq!(paths(Cut::Css, a, &a.replace("\n\n.x {\n  color: red;\n}", "")), [".x"]);
        assert_eq!(paths(Cut::Css, a, &a.replace("blue", "pink")).len(), 1);
        assert_eq!(paths(Cut::Css, a, &format!("{}\n.y {{\n  top: 0;\n}}\n", a.trim_end())), [".y=\n.y {\n  top: 0;\n}"]);
        assert_eq!(paths(Cut::Css, "", ".a { b: c }"), [".a=.a { b: c }"]);
    }

    #[test]
    fn a_json_text_is_cut_in_keys_and_things_with_ids() {
        let a = r#"{"list":[{"id":"a","n":1},{"id":"b","n":2}],"k":{"x":[1,2]}}"#;
        assert_eq!(paths(Cut::Json, a, r#"{"list":[{"id":"b","n":3},{"id":"c"}],"k":{"x":[1]}}"#), ["list/a", "list/b/n=3", r#"list/c={"id":"c"}"#, "k/x=[1]"]);
        assert_eq!(diff(Cut::Json, a, "[]"), None);
        assert_eq!(diff(Cut::Json, "", "{}"), None);
        let pretty = "{\n  \"a\": {\n    \"b\": 1\n  }\n}\n";
        assert_eq!(paths(Cut::Json, pretty, &pretty.replace('1', "2")), ["a/b=2"]);
        assert_eq!(paths(Cut::Json, r#"[{"id":"a","n":1}]"#, r#"[{"id":"a","n":2}]"#), ["a/n=2"]);
    }

    #[test]
    fn a_step_follows_what_others_did() {
        let c = |was, now, old, new| carry(Said::Attr(name::STYLE), was, now, old, new).unwrap();
        // The step moved the layer, the others gave it a colour.
        assert_eq!(c("left: 2px", "left: 2px; color: red", "left: 1px", "left: 2px"), ("left: 1px; color: red".into(), "left: 2px; color: red".into()));
        // Both moved it: undo goes back to where it was for this person.
        assert_eq!(c("left: 2px", "left: 9px", "left: 1px", "left: 2px"), ("left: 1px".into(), "left: 2px".into()));
    }
}
