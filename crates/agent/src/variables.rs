// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Variables and classes, in the two sheets every page of a document reads. The names and the modes that
//! people give variables are the business of the variables' own part, which reads the same sheet.
use crate::css;
use crate::desk::Args;
use kalka_doc::{Doc, decls, name};
use kalka_parts::variables::{Collection, VariableKind, Variables};
use kalka_style::Rgba;
use std::collections::HashMap;

pub const TOKENS: &str = "design-system/tokens.css";
pub const CLASSES: &str = "styles.css";

/// The plain rules of the document: `:root`, `.card`, each with its declarations.
pub fn rules_of(d: &Doc) -> Vec<(String, String)> {
    d.sheets().iter().flat_map(|s| css::rules(&s.css)).collect()
}
/// Every variable and its value in the default mode.
pub fn all(d: &Doc) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    for (_, body) in rules_of(d).iter().filter(|r| r.0 == ":root") {
        for (n, v) in decls(body).filter(|x| x.0.starts_with("--")) {
            out.retain(|o| o.0 != n);
            out.push((n.into(), v.into()))
        }
    }
    out
}
pub fn value(d: &Doc, n: &str) -> Option<String> {
    all(d).into_iter().find(|v| v.0 == n).map(|v| v.1)
}

/// Writes variables where they are kept: one that a class file has stays there, the others are those of the
/// document, which its panel shows too.
pub fn add(d: &mut Doc, vars: &[(String, String)]) {
    let _ = keep(d, vars, None);
}
/// The same, in a mode of theirs. Gives what to say of it.
fn keep(d: &mut Doc, vars: &[(String, String)], mode: Option<&str>) -> Result<String, String> {
    if vars.is_empty() {
        return Ok(String::new());
    }
    let root = |d: &Doc, file: &str| -> Vec<(String, String)> {
        let sheet = d.sheets().iter().find(|s| s.file == file).map(|s| s.css.to_string()).unwrap_or_default();
        css::rules(&sheet).iter().filter(|r| r.0 == ":root").flat_map(|r| decls(&r.1).filter(|x| x.0.starts_with("--")).map(|x| (x.0.to_string(), x.1.to_string())).collect::<Vec<_>>()).collect()
    };
    let mut known = Variables::of(d);
    let in_classes = root(d, CLASSES);
    // Those of a class file have one value, whatever the mode; so do all when the document's cannot be read.
    let (there, mine): (Vec<_>, Vec<_>) = vars.iter().partition(|v| known.broken || known.by_prop(&v.0).is_none() && in_classes.iter().any(|x| x.0 == v.0));
    if !there.is_empty() {
        if mode.is_some() {
            return Err(format!("{} has no modes: it is written in the document's classes.", there[0].0));
        }
        let file = if known.broken { TOKENS } else { CLASSES };
        let sheet = d.sheets().iter().find(|s| s.file == file).map(|s| s.css.to_string()).unwrap_or_default();
        let mut body: String = css::rules(&sheet).into_iter().filter(|r| r.0 == ":root").map(|r| r.1).collect::<Vec<_>>().join("; ");
        for (n, v) in there {
            body = kalka_doc::set_decl(&body, n, v)
        }
        d.set_sheet(file, &css::with_rule(&sheet, ":root", &body))
    }
    if mine.is_empty() {
        return Ok(String::new());
    }
    let home = if known.collections.is_empty() { known.add_collection(d, "Tokens") } else { 0 };
    let one = |known: &mut Variables, d: &mut Doc, n: &str, v: &str| {
        // A name CSS does not know, such as a shadow's, is kept as written.
        let kind = if Rgba::parse(v).is_some() { VariableKind::Color } else { VariableKind::Number };
        let id = known.add(d, home, n.trim_start_matches('-'), kind, v);
        if let Some(x) = known.get_mut(&id) {
            (x.wanted, x.prop) = (n.into(), n.into())
        }
        id
    };
    // A sheet written before the document had variables of its own is about to be written again: nothing is lost.
    for (n, v) in root(d, TOKENS) {
        if known.by_prop(&n).is_none() && !mine.iter().any(|m| m.0 == n) {
            one(&mut known, d, &n, &v);
        }
    }
    let mut said = String::new();
    for (n, v) in mine {
        let id = match known.by_prop(n) {
            Some(x) => x.id.clone(),
            None => one(&mut known, d, n, v),
        };
        let (c, _) = known.find(&id).ok_or("This variable is gone.")?;
        let k = &known.collections[c];
        let at = match mode {
            None => k.default_mode,
            Some(m) => match k.modes.iter().position(|x| x.name.eq_ignore_ascii_case(m)) {
                Some(i) => i,
                None => {
                    let from = k.default_mode;
                    known.add_mode(d, c, m, from)
                }
            },
        };
        if !known.set(&id, at, v) {
            return Err(format!("{n} would be worth itself."));
        }
        if mode.is_some() {
            said = switch_of(&known.collections[c], at)
        }
    }
    known.save(d, "Change variables");
    Ok(said)
}
/// How a frame takes a mode.
fn switch_of(c: &Collection, mode: usize) -> String {
    match c.modes.get(mode) {
        Some(m) if m.condition.is_empty() => format!("A frame shows {} once batch_update gives it the attributes {{{:?}: {:?}}}.", m.name, c.switch(), c.words().get(mode).map_or("", |w| w)),
        Some(m) => format!("{} is for {}.", m.name, m.condition),
        None => String::new(),
    }
}

/// `brand/primary` is `--brand-primary`.
fn prop(said: &str) -> Result<String, String> {
    let s = said.trim().trim_start_matches("var(").trim_end_matches(')').trim_start_matches('-');
    let out: String = s.chars().map(|c| if c.is_alphanumeric() || c == '_' { c.to_ascii_lowercase() } else { '-' }).collect();
    let out = out.split('-').filter(|w| !w.is_empty()).collect::<Vec<_>>().join("-");
    if out.is_empty() { Err("name is empty.".into()) } else { Ok(format!("--{out}")) }
}
/// `set_variable`: one, or several at once.
pub fn set(d: &mut Doc, a: &Args) -> Result<String, String> {
    let one = |n: &str, v: &serde_json::Value| {
        let v = match v {
            serde_json::Value::String(s) => s.trim().to_string(),
            serde_json::Value::Number(n) => n.to_string(),
            _ => return Err(format!("{n} needs a value: a text or a number.")),
        };
        if v.is_empty() || decls(&format!("a: {v}")).next() != Some(("a", v.as_str())) || v.contains(['{', '}']) {
            return Err(format!("{v:?} is not the value of a variable."));
        }
        Ok((prop(n)?, v))
    };
    let vars = match a.0.get("variables").and_then(|v| v.as_object()) {
        Some(m) => m.iter().map(|(n, v)| one(n, v)).collect::<Result<Vec<_>, _>>()?,
        None => vec![one(a.text("name")?, a.0.get("value").unwrap_or(&serde_json::Value::Null))?],
    };
    if vars.is_empty() {
        return Err("variables is empty.".into());
    }
    let mode = a.text_or("mode").trim();
    let more = keep(d, &vars, (!mode.is_empty()).then_some(mode))?;
    Ok(format!("Set. In CSS: {}{}{more}", vars.iter().map(|v| format!("var({})", v.0)).collect::<Vec<_>>().join(", "), if more.is_empty() { "" } else { ". " }))
}
/// `list_variables`: with the modes they have, or as a file of tokens.
pub fn list(d: &Doc, a: &Args) -> Result<String, String> {
    let known = Variables::of(d);
    if a.yes("as_tokens") {
        return known.export(d).ok_or_else(|| "The document has no variable of its own to give.".into());
    }
    let all = all(d);
    if all.is_empty() {
        return Ok("The document has no variable.".into());
    }
    let mut out = vec![];
    for c in known.collections.iter().filter(|c| c.modes.len() > 1) {
        out.push(format!("{:?} has the modes {}. {}", c.name, c.modes.iter().map(|m| m.name.as_str()).collect::<Vec<_>>().join(", "), switch_of(c, if c.default_mode == 0 { 1 } else { 0 })))
    }
    for (n, v) in all {
        let others = known.all().find(|x| x.1.prop == n).map_or(String::new(), |(c, x)| (0..c.modes.len()).filter(|m| *m != c.default_mode).map(|m| format!(", {}: {}", c.modes[m].name, c.value(x, m))).collect());
        out.push(format!("{n}: {v}{others}"))
    }
    Ok(out.join("\n"))
}
/// `delete_variables`.
pub fn delete(d: &mut Doc, a: &Args) -> Result<String, String> {
    let names: Vec<String> = match a.0.get("names") {
        Some(serde_json::Value::Array(l)) => l.iter().map(|n| prop(n.as_str().unwrap_or(""))).collect::<Result<_, _>>()?,
        Some(serde_json::Value::String(s)) => vec![prop(s)?],
        _ => return Err("names is missing: a list of variables.".into()),
    };
    // Those written before the document kept its own come in first.
    let first = names.iter().find_map(|n| Some((n.clone(), value(d, n)?)));
    let mut known = Variables::of(d);
    if names.iter().any(|n| known.by_prop(n).is_none())
        && let Some(v) = first
    {
        add(d, &[v]);
        known = Variables::of(d)
    }
    let ids = names.iter().map(|n| known.by_prop(n).map(|v| v.id.clone()).ok_or_else(|| format!("{n} is not a variable of the document, or its classes hold it."))).collect::<Result<Vec<_>, _>>()?;
    known.remove(&ids.iter().map(String::as_str).collect::<Vec<_>>());
    if !known.save(d, "Delete variables") {
        return Err("The document's file of variables cannot be read: nothing was changed.".into());
    }
    Ok(format!("{} deleted. What used them keeps the value it showed.", names.join(", ")))
}
/// `import_tokens`.
pub fn import(d: &mut Doc, a: &Args) -> Result<String, String> {
    let all = Variables::read_file(a.text("tokens")?).filter(|c| !c.is_empty()).ok_or("There is no token here. It is the JSON of a tokens file: {\"brand\": {\"accent\": {\"$type\": \"color\", \"$value\": \"#1f5eff\"}}}.")?;
    let mut known = Variables::of(d);
    let n = known.take_in(d, &all, a.yes("keep"));
    if !known.save(d, "Import variables") {
        return Err("The document's file of variables cannot be read: nothing was changed.".into());
    }
    Ok(format!("{n} variables came in. In CSS: {}", all.iter().flat_map(|c| &c.variables).filter_map(|v| known.all().find(|x| x.1.name == v.name).map(|x| format!("var({})", x.1.prop))).take(60).collect::<Vec<_>>().join(", ")))
}

pub fn classes(d: &Doc) -> String {
    let mut used: HashMap<&str, usize> = HashMap::new();
    for i in d.pages().iter().flat_map(|p| d.walk(p.body)) {
        for c in d.attr(i, name::CLASS).split_ascii_whitespace() {
            *used.entry(c).or_default() += 1
        }
    }
    let all: Vec<String> = rules_of(d).iter().filter_map(|r| Some(format!(".{} {{ {} }} {} layers", r.0.strip_prefix('.')?, r.1, used.get(&r.0[1..]).unwrap_or(&0)))).collect();
    if all.is_empty() { "The document has no class.".into() } else { all.join("\n") }
}
/// `update_css_class`.
pub fn set_class(d: &mut Doc, a: &Args) -> Result<String, String> {
    let class = a.text("name")?.trim().trim_start_matches('.');
    if !css::is_word(class) {
        return Err(format!("{class:?} is not the name of a class."));
    }
    let selector = format!(".{class}");
    let sheet = d.sheets().iter().find(|s| s.file == CLASSES).map(|s| s.css.to_string()).unwrap_or_default();
    let mut body = css::rules(&sheet).into_iter().filter(|r| r.0 == selector).map(|r| r.1).collect::<Vec<_>>().join("; ");
    for (n, v) in crate::write::declarations(a.0.get("styles").unwrap_or(&serde_json::Value::Null))? {
        if v.contains(['{', '}']) {
            return Err(format!("{v:?} is not the value of a declaration."));
        }
        body = kalka_doc::set_decl(&body, &n, &v)
    }
    d.set_sheet(CLASSES, &css::with_rule(&sheet, &selector, &body));
    Ok(format!("{selector} {{ {body} }}"))
}
